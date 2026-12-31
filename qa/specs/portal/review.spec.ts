import { test, expect } from '../../support/qa';
import { AGENT_PARTIES, CLAUDE_PARTY, CREDIT_PARTY, PARTIES, PROFILE, ReviewApi, CLAUDE_ROWS, CLAUDE_ROW_TO_DECIDE } from '../../support/reviewApi';

/** To review (MUT-1491, MUT-1630, epic MUT-1402): the wide drawer and its walk, the route strip, the Home dot, the Invoices redirect. */

test('Open an item in the wide drawer, walk with › and J, confirm with Enter', { tag: '@portal.review.drawer-walk' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true });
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
  const api = new ReviewApi({ nav: true });
  await step('Open the receipt that asks Income or expense', async () => {
    await api.open(page);
    await page.getByRole('button', { name: `Receipt ${PARTIES[3]}` }).click();
  });
  await step('Press Income in the route strip', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'Income' }).click();
    await expect.poll(() => api.calls('POST', /\/route$/)[0]?.body).toMatchObject({ direction: 'IN' });
  });
});

test('The sidebar counts what waits on Waiting for you', { tag: '@portal.review.home-dot' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true });
  const sections = page.getByRole('navigation', { name: 'Sections', exact: true });
  await step('Open To review: it is Waiting for you, counted in the sidebar', async () => {
    await api.open(page);
    await expect(sections.getByRole('link', { name: 'Waiting for you, 4' })).toBeVisible();
  });
  await step('Open Expenses: the count stays', async () => {
    await page.goto(`/p/${PROFILE}/expenses`);
    await expect(sections.getByRole('link', { name: 'Waiting for you, 4' })).toBeVisible();
  });
});

test('The old Invoices address opens To review filtered to Income', { tag: '@portal.review.income-invoices-redirect' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true });
  await step('Open /owed/invoices', async () => {
    await api.open(page, `/p/${PROFILE}/owed/invoices`);
    await expect(page).toHaveURL(/\/waiting\?(?=.*filter=check)(?=.*view=income)/);
    await expect(page.getByRole('tab', { name: /^Invoices/ })).toHaveCount(0);
  });
});

test('What Claude logged is reviewed in the To review drawer like any other source, never on a page of its own', { tag: '@portal.review.from-claude' }, async ({ page, step }) => {
  // MUT-1648: no separate "From Claude" review (MUT-1392 folded in).
  const api = new ReviewApi({ nav: true, claude: true });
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
    await expect(page).toHaveURL(new RegExp(`/p/${PROFILE}/waiting\\?filter=check`));
  });
  await step('File here files it and it leaves the list', async () => {
    await page.getByRole('dialog').getByRole('button', { name: 'File here' }).click();
    await expect.poll(() => api.calls('POST', /\/v1\/inbox\/[^/]+\/file-as-expense$/).length).toBe(1);
    await expect(page.getByRole('button', { name: `Entry ${CLAUDE_PARTY}` })).toHaveCount(0);
  });
});

test('A receipt already in another profile says Also in Personal; Open, then Keep here files it once', { tag: '@portal.review.also-in-profile' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, alsoIn: true });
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
  const api = new ReviewApi({ nav: true, creditNote: true });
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

/** MUT-2117 (epic MUT-1402, Basel's pick A): the Books check's findings on a To review item (BOOKS_RECONCILE_ENABLED on). */
const CARD = 'Card ··4821';

test('A suggestion sits under Paid with: the statement says the card', { tag: '@portal.review.suggestion-method' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, reconcile: true });
  await step('Open To review and the item whose expense the statement shows on a card', async () => {
    await api.open(page);
    await expect(page.getByTestId('review-findings-mark')).toHaveCount(2);
    await page.getByRole('button', { name: `Receipt ${PARTIES[1]}` }).click();
  });
  await step('Under Paid with: the statement line with its fix', async () => {
    const line = page.getByRole('dialog').getByTestId('review-finding-r20');
    await expect(line).toContainText(`The statement says ${CARD}`);
    await expect(line.getByRole('button', { name: `Set to ${CARD}` })).toBeVisible();
  });
});

test('Set to the card applies at once with Undo, and Undo brings the line back', { tag: '@portal.review.suggestion-fix-undo' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, reconcile: true });
  await step('Open the item and press Set to Card ··4821', async () => {
    await api.open(page);
    await page.getByRole('button', { name: `Receipt ${PARTIES[1]}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: `Set to ${CARD}` }).click();
    await expect.poll(() => api.calls('POST', /\/books-check\/findings\/[^/]+\/apply$/).length).toBe(1);
  });
  await step('The line is gone and the toast says Updated', async () => {
    await expect(page.getByTestId('review-finding-r20')).toBeHidden();
    await expect(page.getByTestId('toast-live')).toHaveText(/Updated/);
  });
  await step('Undo brings the line back', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', /\/books-check\/findings\/[^/]+\/undo$/).length).toBe(1);
    await expect(page.getByTestId('review-finding-r20')).toBeVisible();
  });
});

test('An item with nothing found shows no line and no mark', { tag: '@portal.review.suggestion-none' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, reconcile: true });
  await step('Open the item the statement agrees with', async () => {
    await api.open(page);
    await page.getByRole('button', { name: `Receipt ${PARTIES[0]}` }).click();
  });
  await step('No suggestion line in the drawer', async () => {
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('review-finding-r20')).toHaveCount(0);
    await expect(page.getByRole('dialog').getByRole('note')).toHaveCount(0);
  });
  await step('Its row has no mark', async () => {
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: PARTIES[0] }).getByTestId('review-findings-mark')).toHaveCount(0);
  });
});

test('A cheque item shows two lines under the cheque block: no photo and not on the bank statement', { tag: '@portal.review.suggestion-cheque' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, reconcile: true });
  await step('Open the cheque item', async () => {
    await api.open(page);
    await page.getByRole('button', { name: `Receipt ${PARTIES[2]}` }).click();
  });
  await step('Two lines: Add photo and Open statement', async () => {
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('review-finding-r13')).toContainText('Cheque · no photo');
    await expect(dialog.getByTestId('review-finding-r13').getByRole('button', { name: 'Add photo' })).toBeVisible();
    await expect(dialog.getByTestId('review-finding-r21')).toContainText('not on the bank statement');
    await expect(dialog.getByTestId('review-finding-r21').getByRole('button', { name: 'Open statement' })).toBeVisible();
  });
});

test('Ignore dismisses the finding the Books check holds too, with Undo', { tag: '@portal.review.suggestion-ignore-shared' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, reconcile: true });
  await step('Open the item and press Ignore', async () => {
    await api.open(page);
    await page.getByRole('button', { name: `Receipt ${PARTIES[1]}` }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Ignore' }).click();
  });
  await step('The Books check dismissal is called for the same finding and the line collapses', async () => {
    await expect.poll(() => api.calls('POST', /\/books-check\/findings\/[^/]+\/dismiss$/).length).toBe(1);
    await expect(page.getByTestId('review-finding-r20')).toBeHidden();
    await expect(page.getByTestId('toast-live')).toHaveText(/Ignored/);
  });
});

// MUT-2236 (epic MUT-2232, ADR-708, wireframe A): written in sprint mode, not yet run (one QA pass runs before the release).
test('Expenses Claude added wait as their own group; Confirm one, then Confirm all', { tag: '@portal.review.agent-expenses-confirm' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, agent: true });
  const group = page.getByRole('region', { name: 'Expenses from Claude' });
  await step('Open To review with three expenses Claude added', async () => {
    await api.open(page);
    await expect(group.getByRole('heading', { name: 'Expenses from Claude · 3' })).toBeVisible();
    await expect(group.getByText(AGENT_PARTIES[0])).toBeVisible();
    await expect(group.getByRole('checkbox')).toHaveCount(0);
    await expect(group.getByText(/Added by|Recorded/)).toHaveCount(0);
  });
  await step('Press Confirm on the first row', async () => {
    await group.getByRole('button', { name: 'Confirm', exact: true }).first().click();
    await expect.poll(() => api.calls('POST', /\/review\/confirm$/).length).toBe(1);
    expect((api.calls('POST', /\/review\/confirm$/)[0]!.body as { items: unknown[] }).items).toHaveLength(1);
    await expect(page.getByText('1 expense confirmed')).toBeVisible();
    await expect(group.getByRole('heading', { name: 'Expenses from Claude · 2' })).toBeVisible();
  });
  await step('Press Confirm all', async () => {
    await group.getByRole('button', { name: 'Confirm all' }).click();
    await expect.poll(() => api.calls('POST', /\/review\/confirm$/).length).toBe(2);
    expect((api.calls('POST', /\/review\/confirm$/)[1]!.body as { items: unknown[] }).items).toHaveLength(2);
    await expect(page.getByText('2 expenses confirmed')).toBeVisible();
    await expect(group).toHaveCount(0);
  });
});

test('Delete on an expense Claude added asks first, then removes it', { tag: '@portal.review.agent-expenses-delete' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, agent: true });
  const group = page.getByRole('region', { name: 'Expenses from Claude' });
  await step('Open To review with three expenses Claude added', async () => {
    await api.open(page);
    await expect(group.getByRole('heading', { name: 'Expenses from Claude · 3' })).toBeVisible();
  });
  await step('Press Delete on the first row, then Delete in «Delete this expense?»', async () => {
    await group.getByRole('button', { name: 'Delete' }).first().click();
    const ask = page.getByRole('group', { name: 'Delete this expense?' });
    await expect(ask).toBeVisible();
    expect(api.calls('DELETE', /^\/v1\/expenses\//)).toHaveLength(0);
    await ask.getByRole('button', { name: 'Delete' }).click();
    await expect.poll(() => api.calls('DELETE', /^\/v1\/expenses\//).length).toBe(1);
    await expect(group.getByRole('heading', { name: 'Expenses from Claude · 2' })).toBeVisible();
  });
});

test('Home’s Needs you shows «Expenses from Claude» with its count and opens To review', { tag: '@portal.review.agent-expenses-home' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, agent: true });
  await step('Open Home with three expenses Claude added and four other items', async () => {
    await api.open(page, `/p/${PROFILE}`);
    const agent = page.getByRole('region', { name: 'Expenses from Claude' });
    await expect(agent).toBeVisible();
    await expect(agent).toContainText('3');
  });
  await step('Press Show all beside «Expenses from Claude»', async () => {
    await page.getByRole('region', { name: 'Expenses from Claude' }).getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/p/${PROFILE}/waiting\\?filter=check`));
    await expect(page.getByRole('heading', { name: 'Expenses from Claude · 3' })).toBeVisible();
  });
});

/** MUT-1391 (epic MUT-432): a card statement Claude sent, confirmed as one group with a profile per row. */
test('Home says how many rows Claude sent; I choose the missing profile, confirm them all, and the line is gone', { tag: '@portal.review.from-claude-rows' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, claudeRows: 'open' });
  await step('Open Home with a statement Claude sent', async () => {
    await api.open(page, `/p/${PROFILE}`);
    await expect(page.getByRole('region', { name: 'From Claude' })).toContainText('3 rows to review');
  });
  await step('Open its rows from Home', async () => {
    await page.getByRole('region', { name: 'From Claude' }).getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/statements/${CLAUDE_ROWS}$`));
    // The description is editable in the review table, so it reads as the field's value.
    await expect(page.getByRole('region', { name: 'To decide' }).getByRole('textbox', { name: 'Description' })).toHaveValue(CLAUDE_ROW_TO_DECIDE);
    await expect(page.getByTestId('statement-confirm')).toBeDisabled();
  });
  await step('Choose a profile for the row that has none', async () => {
    await page.getByRole('region', { name: 'To decide' }).getByRole('combobox', { name: 'Profile' }).selectOption({ label: 'Nour Studio' });
    await expect(page.getByTestId('statement-confirm')).toBeEnabled();
  });
  await step('Press Confirm', async () => {
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByTestId('statement-summary')).toContainText('Nour Studio');
    await expect(page.getByTestId('statement-undo')).toBeVisible();
  });
  await step('Go back to Home', async () => {
    await page.goto(`/p/${PROFILE}`);
    await expect(page.getByRole('region', { name: 'Expenses to review' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'From Claude' })).toHaveCount(0);
  });
});

test('Rows Claude sent into a closed month are refused, and nothing is added', { tag: '@portal.review.from-claude-closed-month' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, claudeRows: 'closed-month' });
  await step('Open the rows from To review and choose the missing profile', async () => {
    await api.open(page);
    await page.getByRole('link', { name: 'From Claude · 3 rows' }).click();
    await page.getByRole('region', { name: 'To decide' }).getByRole('combobox', { name: 'Profile' }).selectOption({ label: 'Nour Studio' });
  });
  await step('Press Confirm', async () => {
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByText(/November/).first()).toBeVisible();
    await expect(page.getByTestId('statement-summary')).toHaveCount(0);
    await expect(page.getByTestId('statement-confirm')).toBeVisible();
  });
});

test('Rows Claude sent that are gone say so', { tag: '@portal.review.from-claude-gone' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, claudeRows: 'gone' });
  await step('Open the link of rows that were deleted after 7 days', async () => {
    await api.open(page, `/p/${PROFILE}/expenses/statements/${CLAUDE_ROWS}`);
    await expect(page.getByText("Statement not found")).toBeVisible();
  });
});

test("A day's receipts are one row: leave one out, confirm the day, Undo", { tag: '@portal.review.day-total' }, async ({ page, step }) => {
  const api = new ReviewApi({ nav: true, day: true });
  const day = page.getByTestId('review-day');
  await step('Open To review: the day is one row with its count and total', async () => {
    await api.open(page);
    await expect(day).toContainText('2 receipts');
    await expect(day).toContainText('300');
  });
  await step('Open the day and leave one receipt out', async () => {
    await day.getByRole('button', { name: /total/ }).click();
    await page.getByRole('button', { name: 'Leave out' }).first().click();
    await expect(day).toContainText('1 of 2');
  });
  await step('Confirm the day', async () => {
    await day.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByText('Daily total added')).toBeVisible();
  });
  await step('Press Undo: the receipt is back in To review', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => api.calls('POST', /\/undo$/).length).toBe(1);
  });
});
