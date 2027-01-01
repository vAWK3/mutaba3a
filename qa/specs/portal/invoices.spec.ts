import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { waitingBody, waitingItem } from '../../support/waitingStub';
import { CLIENT_NAME, COPIES_ADDRESS, COPIES_NEW_ADDRESS, INVOICES, IncomeInvoicesApi, PROFILE } from '../../support/incomeInvoicesApi';

/**
 * Income › Invoices (MUT-509, epic MUT-1294): drop invoices issued elsewhere, review them in the sheet or beside the
 * original, approve them into Owed or Received. Over MUT-507's routes in an in-memory API
 * (qa/support/incomeInvoicesApi.ts).
 */

const pdf = (name: string) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 qa') });
const drawer = (page: Page, name = 'Invoice issued elsewhere') => page.getByRole('dialog', { name });
const approveBodies = (api: IncomeInvoicesApi) => api.calls('POST', /\/income-invoices\/approve$/).map((c) => c.body as { items?: Record<string, unknown>[]; dailyTotals?: { ids: string[] }[] });
/** MUT-1941: New › From another program is where files are dropped. */
const addInvoices = async (page: Page, api: IncomeInvoicesApi) => {
  await api.open(page, `/p/${PROFILE}`);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menu', { name: 'New' }).getByRole('menuitem', { name: 'From another program', exact: true }).click();
  return page.getByRole('dialog', { name: 'Invoice', exact: true });
};
/** The address a waiting invoice's Open leads to (data/reviewRows.ts), with the inbox's sheet under the drawer. */
const at = (id: string) => `${INVOICES}?invoice=${id}`;
const ID = { '3381': 'a0000000-0000-4000-8000-000000003381', '3382': 'a0000000-0000-4000-8000-000000003382', '3383': 'a0000000-0000-4000-8000-000000003383', '3375': 'd0000000-0000-4000-8000-000000003375', 'B-77': 'e0000000-0000-4000-8000-0000000000b7' } as const;
/** MUT-2542: where the invoices wait today, their section and one invoice copy's row (its title opens the row's drawer). */
const WAITING = `/p/${PROFILE}/waiting`;
const waitingInvoices = (page: Page, name: RegExp = /Invoices/) => page.getByRole('region', { name });
const copyRows = (page: Page, party: string) => waitingInvoices(page).getByRole('button', { name: `Invoice copy ${party}` });
const confirmBodies = (api: IncomeInvoicesApi) => api.calls('POST', /\/review\/confirm$/).map((c) => (c.body as { items: { id: string }[] }).items.map((i) => i.id));
const openInvoice = async (page: Page, number: string) => page.getByRole('button', { name: new RegExp(`^(Tax invoice|Tax invoice/receipt|Receipt|Document) ${number}`) }).click();

test('Drop a tax invoice, watch it read, open it beside the original and approve it as Owed', { tag: '@portal.invoices.upload-approve-owed' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ seed: 'empty' });

  let add!: ReturnType<Page['getByRole']>;

  await step('Press New, then From another program', async () => {
    add = await addInvoices(page, api);
    await expect(add.getByRole('button', { name: 'Review' })).toBeDisabled();
  });

  await step('Choose a tax invoice PDF: it uploads, then reads', async () => {
    await add.getByTestId('invoice-input').setInputFiles(pdf('3401.pdf'));
    await expect(add.getByRole('status', { name: 'Uploads' }).getByText('1 invoice added')).toBeVisible({ timeout: 20_000 });
    expect(api.calls('PUT', /.*/).length + api.calls('POST', /uploads\/complete$/).length).toBeGreaterThan(0);
  });

  await step('Review it: the original beside the fields as read, To collect chosen', async () => {
    await add.getByRole('button', { name: 'Review' }).click();
    const review = drawer(page);
    await expect(review.getByRole('figure')).toBeVisible();
    await expect(review.getByLabel('Invoice number')).toHaveValue('3401');
    await expect(review.getByText('From the invoice').first()).toBeVisible();
    await expect(review.getByRole('tab', { name: 'To collect' })).toHaveAttribute('aria-selected', 'true');
  });

  await step('Approve and next: added to To collect', async () => {
    await drawer(page).getByRole('button', { name: 'Approve and next' }).click();
    await expect(page.getByTestId('toast-live').getByText('Added to To collect')).toBeVisible();
    expect(approveBodies(api)[0]?.items?.[0]).toMatchObject({ action: 'add' });
  });
});

test('A tax invoice/receipt is confirmed from Waiting for you and leaves the list', { tag: '@portal.invoices.approve-invoice-receipt' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();

  await step('Open Waiting for you and open the tax invoice/receipt 3382', async () => {
    await api.open(page, WAITING);
    await expect(copyRows(page, CLIENT_NAME)).toHaveCount(4);
    await copyRows(page, CLIENT_NAME).nth(1).click();
    await expect(page.getByRole('dialog', { name: CLIENT_NAME })).toBeVisible();
  });

  await step('Confirm: it leaves the list', async () => {
    await page.getByRole('dialog', { name: CLIENT_NAME }).getByRole('button', { name: 'Confirm', exact: true }).click();
    await expect(page.getByTestId('toast-live').getByText('1 confirmed')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(copyRows(page, CLIENT_NAME)).toHaveCount(3);
    expect(confirmBodies(api)).toEqual([[`invoice:${ID['3382']}`]]);
  });
});

test('An invoice billed to a new client keeps the read name, created with the approval', { tag: '@portal.invoices.new-client' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();

  await step('Open invoice 3383, billed to Sahar Bakery', async () => {
    await api.open(page, at(ID['3383']));
    await expect(drawer(page).getByLabel('Client')).toHaveValue('Sahar Bakery');
    await expect(drawer(page).getByText('New', { exact: true })).toBeVisible();
  });

  await step('Approve as read: no customer is sent', async () => {
    await drawer(page).getByRole('button', { name: 'Approve and next' }).click();
    await expect(page.getByTestId('toast-live').getByText('Added to To collect')).toBeVisible();
    expect(approveBodies(api)[0]?.items?.[0]).toEqual({ id: expect.stringContaining('3383'), action: 'add' });
  });
});

test('An invoice that matches an open Owed is attached to it', { tag: '@portal.invoices.attach-match' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();

  await step('Open invoice 3381: the match is chosen', async () => {
    await api.open(page, at(ID['3381']));
    await expect(drawer(page).getByRole('radio', { name: `To collect · ${CLIENT_NAME} · ₪1,180.00` })).toBeChecked();
  });

  await step('Attach and next: attached to that entry, the next invoice opens', async () => {
    await drawer(page).getByRole('button', { name: 'Attach and next' }).click();
    await expect(page.getByText('Attached', { exact: true })).toBeVisible();
    expect(approveBodies(api)[0]?.items?.[0]).toMatchObject({ action: 'attach', entryKind: 'OWED' });
    await expect(drawer(page).getByLabel('Invoice number')).toHaveValue('3382');
  });
});

test('The invoices ready to confirm are ticked together and confirmed in one request', { tag: '@portal.invoices.bulk-approve' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();
  const section = waitingInvoices(page);

  await step('Open Waiting for you: the invoices have their section', async () => {
    await api.open(page, WAITING);
    await expect(section.getByRole('listitem')).toHaveCount(9);
  });

  await step('Tick Select all: only the ones ready to confirm are taken', async () => {
    await section.getByRole('checkbox', { name: 'Select all · 3' }).check();
    await expect(section.getByRole('checkbox', { name: `Select Invoice copy Sahar Bakery` })).toBeChecked();
  });

  await step('Confirm them: one request, one summary', async () => {
    await section.getByRole('button', { name: 'Confirm 3' }).click();
    await expect(page.getByTestId('toast-live').getByText('3 confirmed')).toBeVisible();
    await expect(section.getByRole('listitem')).toHaveCount(6);
    expect(confirmBodies(api)).toEqual([[`invoice:${ID['3381']}`, `invoice:${ID['3382']}`, `invoice:${ID['3383']}`]]);
  });
});

// MUT-2793: with To review on, nothing in the portal leads to the sheet that combines a day's receipts. Fails until Basel's pick.
test("A day's walk-in receipts become one daily total, without the receipt left out", { tag: '@portal.invoices.daily-total' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();

  await step("The day's total row and the Z report's", async () => {
    await api.open(page);
    const table = page.getByRole('table', { name: 'To review' });
    const day = table.getByRole('row').filter({ hasText: '3 receipts' });
    await expect(day.getByText('₪445.50')).toBeVisible();
    await expect(table.getByText('Z report', { exact: true })).toBeVisible();
  });

  await step('Open the day and leave one receipt out', async () => {
    await page.getByRole('button', { name: /^Receipts of / }).first().click();
    await page.getByRole('combobox', { name: /^Action for w0000000-0000-4000-8000-000000000002$/ }).selectOption({ label: 'Leave out' });
  });

  await step('Approve selected: the day goes without it', async () => {
    await page.getByRole('button', { name: /^Approve selected · / }).click();
    await expect.poll(() => approveBodies(api).length).toBe(1);
    const days = approveBodies(api)[0]!.dailyTotals!;
    expect(days[0]!.ids).toEqual(['w0000000-0000-4000-8000-000000000001', 'w0000000-0000-4000-8000-000000000003']);
  });
});

test('An invoice already on an entry warns, and Register anyway sends it as a duplicate', { tag: '@portal.invoices.duplicate' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();

  await step('In the table it is unchecked, its action Skip', async () => {
    await api.open(page, `${INVOICES}?filter=duplicates`);
    await expect(page.getByRole('checkbox', { name: 'Select 3375' })).not.toBeChecked();
    await expect(page.getByRole('combobox', { name: 'Action for 3375' })).toHaveValue('skip');
  });

  await step('Open it: the warning, then Register anyway', async () => {
    await openInvoice(page, '3375');
    await expect(drawer(page).getByText('Invoice 3375 is already here')).toBeVisible();
    await drawer(page).getByRole('button', { name: 'Register anyway' }).click();
    await expect.poll(() => approveBodies(api).length).toBe(1);
    expect(approveBodies(api)[0]!.items![0]).toMatchObject({ action: 'add', allowDuplicate: true });
  });
});

test("A supplier's bill offers only Move to Receipts", { tag: '@portal.invoices.bill-to-you' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();

  await step('Open the bill B-77', async () => {
    await api.open(page, at(ID['B-77']));
    const bill = drawer(page, 'Supplier bill');
    await expect(bill.getByText('A bill to you from Bezeq')).toBeVisible();
    await expect(bill.getByLabel('Invoice number')).toHaveCount(0);
  });

  await step('Move to Receipts', async () => {
    await drawer(page, 'Supplier bill').getByRole('button', { name: 'Move to Receipts' }).click();
    await expect(page.getByText('Moved to Receipts')).toBeVisible();
    expect(api.calls('POST', /move-to-receipts$/)).toHaveLength(1);
  });
});

test('At the scans cap, a drop shows the limit and sends nothing', { tag: '@portal.invoices.plan-limit' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ seed: 'empty', planLimit: true });

  await step('Choose two files on Starter at its cap', async () => {
    const add = await addInvoices(page, api);
    await add.getByTestId('invoice-input').setInputFiles([pdf('a.pdf'), pdf('b.pdf')]);
    await expect(page.getByTestId('plan-limit-notice')).toBeVisible();
    expect(api.calls('PUT', /.*/)).toHaveLength(0);
  });
});

test('Without the inbox there is no Invoices tab, and its link goes back to Owed', { tag: '@portal.invoices.not-offered' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ off: true });

  await step('Open Income with the inbox off: no tabs', async () => {
    await api.open(page, `/p/${PROFILE}/owed`);
    await expect(page.getByRole('heading', { name: 'Income' })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Income sections' })).toHaveCount(0);
  });

  await step("Open Income › Invoices' link: it lands on Waiting for you with nothing to check", async () => {
    await page.goto(INVOICES);
    await expect(page).toHaveURL(new RegExp(`/p/${PROFILE}/waiting\\?(?=.*filter=check)(?=.*view=income)`));
    await expect(page.getByRole('heading', { name: 'Nothing to review' })).toBeVisible();
  });
});

test('The waiting invoices in Arabic, right to left', { tag: '@portal.invoices.arabic' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi();
  const section = waitingInvoices(page, /الفواتير/);

  await step('Open Waiting for you in Arabic', async () => {
    await api.open(page, WAITING, 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(section.getByRole('listitem').first()).toContainText('₪');
  });

  await step('Open the review of one invoice', async () => {
    await section.getByRole('link', { name: 'مراجعة' }).first().click();
    await expect(page.getByRole('dialog').getByRole('figure')).toBeVisible();
  });
});

test('Registered invoices open read-only with what became of them', { tag: '@portal.invoices.registered' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ seed: 'registered' });

  await step('Open Registered', async () => {
    await api.open(page, `${INVOICES}?view=registered`);
    await expect(page.getByRole('table', { name: 'Registered' }).getByText('Added to To collect')).toBeVisible();
  });

  await step('Open invoice 4001: the outcome and Open entry, no Approve', async () => {
    await openInvoice(page, '4001');
    await expect(drawer(page).getByText('Added to To collect')).toBeVisible();
    await expect(drawer(page).getByRole('link', { name: 'Open entry' })).toBeVisible();
    await expect(drawer(page).getByRole('button', { name: 'Approve and next' })).toHaveCount(0);
  });
});

test("A file that couldn't be read is filled in by hand and approved", { tag: '@portal.invoices.reading-failed' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ seed: 'empty', readFails: true });

  let add!: ReturnType<Page['getByRole']>;

  await step("Choose a file that can't be read", async () => {
    add = await addInvoices(page, api);
    await add.getByTestId('invoice-input').setInputFiles(pdf('blurry.pdf'));
    await expect(add.getByRole('button', { name: 'Review' })).toBeEnabled({ timeout: 20_000 });
  });

  await step('Open it, fill in the number and approve', async () => {
    await add.getByRole('button', { name: 'Review' }).click();
    await drawer(page).getByLabel('Invoice number').fill('3500');
    await drawer(page).getByRole('button', { name: 'Approve and next' }).click();
    await expect(page.getByTestId('toast-live').getByText('Added to To collect')).toBeVisible();
    expect(approveBodies(api)[0]!.items![0]).toMatchObject({ fields: { number: '3500' } });
  });
});

test('While the business issues its invoices elsewhere, its invoice copies wait in Waiting for you', { tag: '@portal.invoices.issues-elsewhere-first-tab' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ issuesElsewhere: true, nav: true });
  const copy = (n: number, party: string) => {
    const id = `00000000-0000-4000-8000-00000000000${n}`;
    return waitingItem('invoice_copy', id, { action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: `invoice:${id}`, params: { source: 'POS', kind: 'INVOICE_COPY', direction: 'IN' } }, party, amountMinor: '118000', currency: 'ILS' });
  };
  const waiting = waitingBody([{ source: 'invoice_copy', filter: 'CHECK', items: [copy(1, 'Cedar Print'), copy(2, 'Nablus Print House')] }]);
  const invoices = page.getByRole('region', { name: /Invoices/ });

  await step('With the inbox granted and «I issue my invoices in another program» on, open Home: the sidebar counts the two waiting invoices and Home asks nothing to issue', async () => {
    await api.open(page, `/p/${PROFILE}`);
    await page.route(/\/v1\/waiting(\?|$)/, (route) => route.fulfill({ json: waiting }));
    await page.reload();
    await expect(page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Waiting for you, 2' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'To issue' })).toHaveCount(0);
  });

  await step('Open Waiting for you: both invoices are counted in their section', async () => {
    await page.getByRole('navigation', { name: 'Sections', exact: true }).getByRole('link', { name: 'Waiting for you, 2' }).click();
    await expect(invoices.getByRole('heading', { level: 2 }).first()).toHaveText(/Invoices\s*2/);
  });
});

// ---- MUT-1297: invoice copies by email --------------------------------------------------------------------------------

const copiesDrawer = (page: Page) => page.getByRole('dialog', { name: 'Copies address' });

/** MUT-2539: the address is a card of Business; Copy and On are in its drawer. */
test('The copies address is on Business; Copy puts it on the clipboard; off, Business shows no address', { tag: '@portal.invoices.copies-row' }, async ({ page, context, step }) => {
  const api = new IncomeInvoicesApi({ copies: 'on', nav: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const card = page.getByRole('link', { name: /Copies from another program/ });

  await step('With invoice copies on, open Business', async () => {
    await api.open(page, `/p/${PROFILE}/business`);
    await expect(card.getByText(COPIES_ADDRESS)).toHaveAttribute('dir', 'ltr');
  });

  await step('Open the card and press Copy beside the copies address', async () => {
    await card.click();
    await copiesDrawer(page).getByRole('button', { name: 'Copy' }).click();
    await expect(copiesDrawer(page).getByText('Copied')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(COPIES_ADDRESS);
  });

  await step('Turn the address off: the card shows no address', async () => {
    await copiesDrawer(page).getByRole('switch', { name: 'On' }).click();
    await expect(copiesDrawer(page).getByRole('switch', { name: 'On' })).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await expect(card).not.toContainText(COPIES_ADDRESS);
  });
});

test('The copies drawer turns the address on and off and replaces it after a confirm', { tag: '@portal.invoices.copies-drawer' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ copies: 'on' });

  await step('Open the copies address', async () => {
    await api.open(page, `${INVOICES}?copies=1`);
    const drawer = copiesDrawer(page);
    await expect(drawer.getByRole('textbox', { name: 'Copies address' })).toHaveValue(COPIES_ADDRESS);
    await expect(drawer.getByRole('switch', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    await expect(drawer.getByText('No emails yet')).toBeVisible();
  });

  await step('Turn On off and on again', async () => {
    const toggle = copiesDrawer(page).getByRole('switch', { name: 'On' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(api.calls('PUT', /\/invoice-copies\/enabled$/).map((c) => c.body)).toEqual([{ enabled: false }, { enabled: true }]);
  });

  await step('Press Replace address, then Cancel: nothing is sent', async () => {
    await copiesDrawer(page).getByRole('button', { name: 'Replace address' }).click();
    await expect(copiesDrawer(page).getByText('The current address stops accepting mail.')).toBeVisible();
    await copiesDrawer(page).getByRole('button', { name: 'Cancel' }).click();
    expect(api.calls('POST', /\/invoice-copies\/replace$/)).toHaveLength(0);
  });

  await step('Press it again and Replace: the new address shows', async () => {
    await copiesDrawer(page).getByRole('button', { name: 'Replace address' }).click();
    await copiesDrawer(page).getByRole('button', { name: 'Replace', exact: true }).click();
    await expect(copiesDrawer(page).getByRole('textbox', { name: 'Copies address' })).toHaveValue(COPIES_NEW_ADDRESS);
    const posts = api.calls('POST', /\/invoice-copies\/replace$/);
    expect(posts).toHaveLength(1);
    expect(posts[0]!.headers['idempotency-key']).toBeTruthy();
  });
});

test('Emailed invoice copies arrive To review with the email mark, and Recent emails says what each became', { tag: '@portal.invoices.copies-arrive' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ copies: 'emailed' });

  await step('With an emailed copy waiting, open Business and the copies card: Recent emails says what each became', async () => {
    await api.open(page, `/p/${PROFILE}/business`);
    await page.getByRole('link', { name: /Copies from another program/ }).click();
    const items = copiesDrawer(page).getByRole('listitem');
    await expect(items.nth(0)).toContainText('Invoice 3390 · Nujoum Trading');
    await expect(items.nth(0)).toContainText('To review');
    await expect(items.nth(1)).toContainText('Not accepted');
  });

  await step('Open the To review email: invoice 3390 opens in the review drawer', async () => {
    await copiesDrawer(page).getByRole('listitem').nth(0).getByRole('button').click();
    await expect(drawer(page).getByLabel('Invoice number')).toHaveValue('3390');
  });

  await step('Close it: it waits in Waiting for you, marked as email', async () => {
    await page.keyboard.press('Escape');
    await expect(waitingInvoices(page).getByRole('listitem').filter({ hasText: 'Nujoum Trading' })).toContainText('Email');
  });
});

/** MUT-2539 (written with the build, not run yet). */
test('With the new navigation the copies address is a card of Business, and its old address opens it there', { tag: '@portal.invoices.copies-on-business' }, async ({ page, step }) => {
  const api = new IncomeInvoicesApi({ copies: 'on', nav: true });
  await step('Open Business and press Copies from another program', async () => {
    await api.open(page, INVOICES.replace(/\/owed\/invoices$/, '/business'));
    const card = page.getByRole('link', { name: /Copies from another program/ });
    await expect(card).toContainText(COPIES_ADDRESS);
    await card.click();
    await expect(copiesDrawer(page).getByRole('textbox', { name: 'Copies address' })).toHaveValue(COPIES_ADDRESS);
  });
  await step('Open the old copies address', async () => {
    await api.open(page, `${INVOICES}?copies=1`);
    await expect(page).toHaveURL(/\/business\?copies=1$/);
    await expect(copiesDrawer(page)).toBeVisible();
  });
});
