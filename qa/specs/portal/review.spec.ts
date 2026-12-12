import { test, expect } from '../../support/qa';
import { CLAUDE_PARTY, CREDIT_PARTY, PARTIES, PROFILE, REVIEW, ReviewApi } from '../../support/reviewApi';

/** To review (MUT-1491, MUT-1630, epic MUT-1402): the wide drawer and its walk, the route strip, the Home dot, the Invoices redirect. */

test('Open an item in the wide drawer, walk with › and J, confirm with Enter', { tag: '@portal.review.drawer-walk' }, async ({ page, step }) => {
  const api = new ReviewApi();
  await step('Open To review and the stationery receipt, second in the grouped list', async () => {
    await api.open(page);
    // MUT-1491, MUT-1630: the list is grouped by its question, so the receipt asking Income or expense comes first
    await page.getByRole('button', { name: `Receipt ${PARTIES[0]}` }).click();
    await expect(page.getByText('2 of 4')).toBeVisible();
  });
  await step('Press › then K', async () => {
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('3 of 4')).toBeVisible();
    await page.keyboard.press('k');
    await expect(page.getByText('2 of 4')).toBeVisible();
  });
  await step('Press Enter: confirmed, the next item shows', async () => {
    await page.keyboard.press('Enter');
    await expect.poll(() => api.calls('POST', /\/review\/confirm$/).length).toBe(1);
    await expect(page.getByRole('dialog').getByText(/of 3$/)).toBeVisible();
  });
  await step('Close returns to the list', async () => {
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
  });
});

test('Answer Income or expense in the route strip', { tag: '@portal.review.route-strip' }, async ({ page, step }) => {
  const api = new ReviewApi();
  await step('Open the receipt that asks Income or expense', async () => {
    await api.open(page);
    await page.getByRole('button', { name: `Receipt ${PARTIES[3]}` }).click();
  });
  await step('Press Income in the route strip', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Income' }).click();
    await expect.poll(() => api.calls('POST', /\/route$/)[0]?.body).toMatchObject({ direction: 'IN' });
  });
});

test('The Home pill shows a dot while items wait', { tag: '@portal.review.home-dot' }, async ({ page, step }) => {
  const api = new ReviewApi();
  await step('Open To review: no dot', async () => {
    await api.open(page);
    await expect(page.locator('.hp-home-dot')).toHaveAttribute('data-on', 'false');
  });
  await step('Open Expenses: the dot is on', async () => {
    await page.goto(`/p/${PROFILE}/expenses`);
    await expect(page.locator('.hp-home-dot')).toHaveAttribute('data-on', 'true');
    await expect(page.getByRole('link', { name: 'Home, 4 to review' })).toBeVisible();
  });
});

test('The old Invoices address opens To review filtered to Income', { tag: '@portal.review.income-invoices-redirect' }, async ({ page, step }) => {
  const api = new ReviewApi();
  await step('Open /owed/invoices', async () => {
    await api.open(page, `/p/${PROFILE}/owed/invoices`);
    await expect(page).toHaveURL(new RegExp(`${REVIEW}\\?view=income`));
    await expect(page.getByRole('tab', { name: /^Invoices/ })).toHaveCount(0);
  });
});

test('What Claude logged is reviewed in the To review drawer like any other source, never on a page of its own', { tag: '@portal.review.from-claude' }, async ({ page, step }) => {
  // MUT-1648: no separate "From Claude" review (MUT-1392 folded in).
  const api = new ReviewApi({ claude: true });
  await step('Open To review: the row says From Claude', async () => {
    await api.open(page);
    const title = page.getByRole('button', { name: `Entry ${CLAUDE_PARTY}` });
    await expect(title).toBeVisible();
    await expect(page.getByText(/From Claude/).first()).toBeVisible();
    await title.click();
  });
  await step('It opens in the drawer, on To review', async () => {
    const drawer = page.getByRole('dialog');
    await expect(drawer).toContainText(CLAUDE_PARTY);
    await expect(drawer).toContainText('From Claude');
    await expect(page).toHaveURL(new RegExp(`/p/${PROFILE}/review`));
  });
  await step('File here files it and it leaves the list', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'File here' }).click();
    await expect.poll(() => api.calls('POST', /\/v1\/inbox\/[^/]+\/file-as-expense$/).length).toBe(1);
    await expect(page.getByRole('button', { name: `Entry ${CLAUDE_PARTY}` })).toHaveCount(0);
  });
});

test('A receipt already in another profile says Also in Personal; Open, then Keep here files it once', { tag: '@portal.review.also-in-profile' }, async ({ page, step }) => {
  const api = new ReviewApi({ alsoIn: true });
  await step('Open To review: the row carries the chip and Open, not Confirm', async () => {
    await api.open(page);
    const row = page.getByRole('listitem').filter({ hasText: PARTIES[1] });
    await expect(row).toContainText('Also in Personal');
    await expect(row.getByRole('button', { name: 'Open' })).toBeVisible();
    await expect(row.getByRole('button', { name: 'Confirm' })).toHaveCount(0);
  });
  await step('Press Open: the drawer says Also in Personal', async () => {
    await page.getByRole('listitem').filter({ hasText: PARTIES[1] }).getByRole('button', { name: 'Open' }).click();
    await expect(page.getByRole('dialog').getByRole('note')).toContainText('Also in Personal');
  });
  await step('Press Keep here: filed once, the row leaves', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Keep here' }).click();
    await expect.poll(() => api.calls('POST', /\/review\/confirm$/).length).toBe(1);
    await expect(page.getByRole('button', { name: `Receipt ${PARTIES[1]}` })).toHaveCount(0);
  });
});

test('A supplier credit note shows its chip, opens instead of confirming, and the chip corrects it', { tag: '@portal.review.credit-note-kind' }, async ({ page, step }) => {
  // MUT-1799: never a purchase. Receipt makes it confirmable again; Credit note takes Confirm away.
  const api = new ReviewApi({ creditNote: true });
  const row = () => page.getByRole('listitem').filter({ hasText: CREDIT_PARTY });
  await step('Open To review: the credit note row says Credit note and offers Review, not Confirm', async () => {
    await api.open(page);
    await expect(row()).toBeVisible();
    await expect(row().getByRole('combobox', { name: 'Kind' })).toHaveValue('CREDIT_NOTE');
    await expect(row().getByRole('link', { name: 'Review' })).toBeVisible();
    await expect(row().getByRole('button', { name: 'Confirm' })).toHaveCount(0);
  });
  await step('Pick Receipt in the chip: Confirm is offered', async () => {
    await row().getByRole('combobox', { name: 'Kind' }).selectOption('RECEIPT');
    await expect.poll(() => api.calls('PATCH', /\/receipts\//).length).toBe(1);
    await expect(row().getByRole('button', { name: 'Confirm' })).toBeVisible();
  });
  await step('Pick Credit note again: Confirm is gone', async () => {
    await row().getByRole('combobox', { name: 'Kind' }).selectOption('CREDIT_NOTE');
    await expect(row().getByRole('button', { name: 'Confirm' })).toHaveCount(0);
    await expect(row().getByRole('link', { name: 'Review' })).toBeVisible();
  });
});
