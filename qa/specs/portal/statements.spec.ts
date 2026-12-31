import { test, expect } from '../../support/qa';
import { ARCHIVED_ID, OTHER_PROFILE, PAYMENT_B, PROFILE, READ_ID, RECEIPT_ID, StatementsApi } from '../../support/statementsApi';
import { pickCategory } from '../../support/categoryPicker';

/**
 * Spent › Statements (MUT-793, layout A "Review table in Spent, one Confirm") and Needs receipt (MUT-794), over MUT-791,
 * MUT-792 and MUT-1135's routes in an in-memory API (qa/support/statementsApi.ts).
 */

const SPENT = `/p/${PROFILE}/expenses`;

test('Review a statement in one table and Confirm once, then Undo and Confirm again', { tag: '@portal.statements.review-confirm' }, async ({ page, step }) => {
  const api = new StatementsApi();

  await step('Open the statement waiting for review', async () => {
    await api.open(page, `${SPENT}/statements`);
    // MUT-1496: the archive is a table; a statement's review opens from its row's date link
    await page.getByRole('row', { name: /Card ••4821/ }).getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/statements/${READ_ID}$`));
  });

  await step('The sections lead with To decide; the footer counts what will be written', async () => {
    const sections = page.getByRole('region');
    await expect(sections).toHaveCount(5);
    await expect(page.getByRole('region', { name: 'To decide' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Already in your books' })).toBeVisible();
    await expect(page.getByRole('region', { name: "Couldn't read" })).toBeVisible();
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Choose Income for the unsure row and change a category: saved per row, nothing written yet', async () => {
    await page.getByRole('region', { name: 'To decide' }).getByRole('combobox', { name: 'Choice' }).selectOption('INCOME');
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 1 income · 1 linked · 1 skipped');
    await pickCategory(page.getByRole('region', { name: 'To add' }).getByRole('combobox', { name: 'Category' }), 'Travel');
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(2);
    expect(api.calls('POST', /\/confirm$/)).toHaveLength(0);
  });

  await step('Confirm once: the summary shows counts only, with Undo', async () => {
    await page.getByTestId('statement-confirm').click();
    const summary = page.getByTestId('statement-summary');
    await expect(summary).toContainText('1 expenses · 1 income · 1 linked · 2 skipped');
    await expect(summary).toContainText('The statement file is deleted.');
    await expect(page.getByTestId('statement-needs-receipt')).toBeVisible();
  });

  await step('Undo brings the review back with the choices kept; Confirm works again', async () => {
    await page.getByTestId('statement-undo').click();
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 1 income · 1 linked · 1 skipped');
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByTestId('statement-summary')).toBeVisible();
    expect(api.calls('POST', /\/confirm$/)).toHaveLength(2);
  });
});

test('Upload a statement: a non-PDF is refused by name, a PDF is read and opens, the same file opens the same read', { tag: '@portal.statements.upload' }, async ({ page, step }) => {
  const api = new StatementsApi();
  await api.open(page, `${SPENT}/statements`);
  const input = page.getByTestId('statement-input');

  await step('Press Add statement: the drawer takes the file', async () => {
    await page.getByTestId('statement-add').click();
    await expect(page.getByRole('dialog', { name: 'Add statement' })).toBeVisible();
  });

  await step('A JPEG is refused with its name and nothing is sent', async () => {
    await input.setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('x') });
    await expect(page.getByText("photo.jpg isn't a PDF")).toBeVisible();
    expect(api.calls('POST', /\/reads$/)).toHaveLength(0);
  });

  await step('A PDF is read, then the review opens', async () => {
    await input.setInputFiles({ name: 'isracard-nov.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page.getByText('Reading…')).toBeVisible();
    await expect(page.getByRole('region', { name: 'To decide' })).toBeVisible({ timeout: 15_000 });
  });

  await step('The same file again opens the same statement', async () => {
    await page.goto(`${SPENT}/statements`);
    await page.getByTestId('statement-add').click();
    await page.getByTestId('statement-input').setInputFiles({ name: 'isracard-nov.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(page).toHaveURL(/\/statements\/a0000000-0000-4000-8000-000000000002$/);
  });
});

test('Needs receipt lists entries from a statement; No receipt takes one off with Undo; Home shows the group without amounts', { tag: '@portal.statements.needs-receipt' }, async ({ page, step }) => {
  const api = new StatementsApi({ needs: 2 });

  await step('Home names what waits and its count, never an amount', async () => {
    await api.open(page, `/p/${PROFILE}`);
    const group = page.getByRole('region', { name: 'Needs you' });
    const line = group.getByRole('link', { name: /Needs receipt/ });
    await expect(line).toContainText('2');
    await expect(group).not.toContainText('45');
    await line.click();
    await expect(page).toHaveURL(/\/waiting\?filter=documents&section=needs_receipt$/);
  });

  await step('The Documents filter names the entries, and its heading opens the whole list', async () => {
    const group = page.getByRole('region', { name: /Needs receipt/ });
    await expect(group).toContainText('SUPER-PHARM');
    await group.getByRole('link', { name: /Needs receipt/ }).first().click();
    await expect(page).toHaveURL(/\/expenses\?view=needs$/);
  });

  await step('No receipt removes the entry and Undo brings it back', async () => {
    const rows = page.getByTestId('needs-receipt-row');
    await expect(rows).toHaveCount(2);
    await rows.first().getByRole('button', { name: 'Without receipt', exact: true }).click();
    await expect(rows).toHaveCount(1);
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect(rows).toHaveCount(2);
  });
});

test('An accountant on a client\'s Needs receipt picks the VAT period and the list narrows to it', { tag: '@portal.statements.needs-vat-period' }, async ({ page, step }) => {
  // MUT-1646 (MUT-1486's preset): the server answers the client's VAT period to an accountant with a grant.
  const api = new StatementsApi({ needs: 2, shared: true, vatPeriod: { periodKey: '2026-11', kind: 'BIMONTHLY', startDate: '2026-11-01', endDate: '2026-12-31' } });

  await step('Open the client\'s Needs receipt', async () => {
    await api.open(page, `${SPENT}?view=needs`);
    await expect(page.getByTestId('needs-receipt-row')).toHaveCount(2);
    // The dev server mounts twice (StrictMode) and aborts the first read, as it does the lists' own
    expect(api.calls('GET', /^\/v1\/expenses\/vat-period$/).length).toBeGreaterThan(0);
  });

  await step('Period offers VAT period; picking it asks for that range', async () => {
    const period = page.getByLabel('Period');
    await expect(period.locator('option', { hasText: 'VAT period' })).toHaveCount(1);
    await period.selectOption({ label: 'VAT period' });
    await expect(page.getByRole('textbox', { name: /^From\b/ })).toHaveValue('01/11/2026');
    await expect(page.getByRole('textbox', { name: /^To\b/ })).toHaveValue('31/12/2026');
  });
});

test('With statements off on the server, Spent has no Statements tab', { tag: '@portal.statements.off' }, async ({ page, step }) => {
  const api = new StatementsApi({ off: true });
  await step('Open Spent', async () => {
    await api.open(page, SPENT);
    await expect(page.getByRole('navigation', { name: 'Expenses pages' }).getByRole('link', { name: 'Documents' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Statements' })).toHaveCount(0);
  });
});

test("A statement's rows go to the profile they belong to: suggested profile, bulk move, per-profile counts", { tag: '@portal.statements.split-profiles' }, async ({ page, step }) => {
  const api = new StatementsApi({ split: true });
  const toAdd = () => page.getByRole('region', { name: 'To add' });
  const linked = () => page.getByRole('region', { name: 'Already in your books' });

  await step('Open the statement: every row has a Profile picker set to the upload\'s profile', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(toAdd().getByRole('combobox', { name: 'Profile' })).toHaveValue(PROFILE);
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Move to Nour Home on SUPER-PHARM: saved with the profile alone; the footer counts per profile', async () => {
    await toAdd().getByTestId('statement-suggested-profile').click();
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(1);
    expect(api.calls('PUT', /\/choices$/)[0]!.body).toEqual({ choices: [{ rowKey: 'row1', targetProfileId: OTHER_PROFILE }] });
    await expect(page.getByTestId('statement-profile-counts')).toHaveCount(2);
    await expect(page.getByTestId('statement-counts')).toContainText('Nour Home 1 expenses · 0 income · 0 linked · 0 skipped');
  });

  await step('Select PAPER SHOP, Move to profile Nour Home, then pick Nour Studio for it again', async () => {
    await linked().getByRole('checkbox').first().check();
    await page.getByRole('combobox', { name: 'Move to profile' }).selectOption(OTHER_PROFILE);
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(2);
    await linked().getByRole('combobox', { name: 'Profile' }).selectOption(PROFILE);
    await expect.poll(() => api.calls('PUT', /\/choices$/).length).toBe(3);
    await expect(page.getByTestId('statement-counts')).toContainText('Nour Studio 0 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Confirm: the summary counts per profile and links Needs receipt for Nour Home', async () => {
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByTestId('statement-summary-profile')).toHaveCount(2);
    await expect(page.getByTestId('statement-summary')).toContainText('Nour Home · 1 expenses · 0 income · 0 linked · 0 skipped');
    await expect(page.getByTestId('statement-needs-receipt')).toHaveCount(1);
  });
});

test('With one profile to write in, the statement review has no Profile picker', { tag: '@portal.statements.split-profiles' }, async ({ page, step }) => {
  const api = new StatementsApi();
  await step('Open the statement: no Profile column', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(page.getByTestId('statement-counts')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Profile' })).toHaveCount(0);
  });
});

test('The statements archive: a table with no Status column, a mark only when something is wrong, Open file, Delete, the grid', { tag: '@portal.statements.archive' }, async ({ page, context, step }) => {
  const api = new StatementsApi({ archive: true });
  await context.route('http://localhost/qa-statement.pdf', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: '%PDF-1.4 qa' }));
  await api.open(page, `${SPENT}/statements`);

  await step('The table has Issued, Period, Account and Total and no Status column', async () => {
    const table = page.getByRole('table', { name: 'Statements' });
    await expect(table.getByRole('columnheader', { name: 'Issued' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Total' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: 'Status' })).toHaveCount(0);
  });

  await step('The statement with rows to decide says how many are to match; the confirmed one says Matched', async () => {
    await expect(page.getByRole('table', { name: 'Statements' })).toContainText('4 to match');
    const kept = page.getByRole('row').filter({ hasText: 'Account ••0377' });
    await expect(kept).toContainText('$1,840.00');
    await expect(kept).toContainText('Matched');
    await expect(kept).not.toContainText('to match');
  });

  await step('Open file opens the original in a new tab', async () => {
    // The tab opens at once (no popup blocker) and asks for the file once its link is fetched; headless Chromium
    // takes a PDF as a download, so the tab's own URL never settles on it. Both are awaited from before the click.
    const popup = page.waitForEvent('popup');
    const fileRequest = context.waitForEvent('request', (request) => /qa-statement\.pdf/.test(request.url()));
    await page.getByRole('row').filter({ hasText: 'Account ••0377' }).getByRole('button', { name: 'Open file' }).click();
    await popup;
    await fileRequest;
    expect(api.calls('GET', /\/file$/)).toHaveLength(1);
  });

  await step('The thumbnail opens a preview drawer with Open statement', async () => {
    await page.getByRole('row').filter({ hasText: 'Account ••0377' }).getByRole('button', { name: 'Preview' }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByRole('link', { name: 'Open statement' })).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).click();
  });

  await step('The grid shows a card per statement and is kept for this device', async () => {
    await page.getByRole('radio', { name: 'Grid' }).click();
    await expect(page.getByRole('list', { name: 'Statements' }).getByRole('listitem')).toHaveCount(2);
    await page.reload();
    await expect(page.getByRole('list', { name: 'Statements' })).toBeVisible();
    await page.getByRole('radio', { name: 'Table' }).click();
  });

  await step('Delete asks in the row, then removes the statement; its entries are not touched', async () => {
    const kept = page.getByRole('row').filter({ hasText: 'Account ••0377' });
    await kept.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Delete this statement and its file? The entries made from it stay.')).toBeVisible();
    await page.getByRole('group').getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('Account ••0377')).toHaveCount(0);
    expect(api.calls('DELETE', new RegExp(`/reads/${ARCHIVED_ID}$`))).toHaveLength(1);
  });
});

test('A statement the AI read shows its vendor, and a Check mark on each value it chose, until the person changes it', { tag: '@portal.statements.ai-suggestions' }, async ({ page, step }) => {
  const api = new StatementsApi({ ai: true });
  const toAdd = () => page.getByRole('region', { name: 'To add' });

  await step('Open the statement: the vendor shows under the bank text with Check, and so do the category and the linked entry', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(page.getByTestId('statement-vendor')).toContainText('Adobe');
    await expect(page.getByTestId('statement-vendor').getByText('Check')).toBeVisible();
    await expect(toAdd().getByText('Check')).toHaveCount(2);
    await expect(page.getByRole('region', { name: 'Already in your books' }).getByText('Check')).toHaveCount(1);
  });

  await step('Change the category: its Check goes, the vendor keeps its Check', async () => {
    await pickCategory(toAdd().getByRole('combobox', { name: 'Category' }), 'Travel');
    await expect(toAdd().getByText('Check')).toHaveCount(1);
    await expect(page.getByTestId('statement-vendor').getByText('Check')).toBeVisible();
  });
});

test('A statement row links to a To-review receipt: "Receipt · date" in the Entry list, saved and confirmed as a receipt link', { tag: '@portal.statements.receipt-link' }, async ({ page, step }) => {
  const api = new StatementsApi({ receipt: true });
  const inBooks = () => page.getByRole('region', { name: 'Already in your books' });

  await step('Open the statement: the PAPER SHOP row lists the receipt as Receipt with its date', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(inBooks().getByRole('combobox', { name: 'Entry' }).locator('option', { hasText: /^Receipt · / })).toHaveCount(1);
  });

  await step('Pick the receipt: the row is saved with a receipt link', async () => {
    await inBooks().getByRole('combobox', { name: 'Entry' }).selectOption(RECEIPT_ID);
    await expect.poll(() => api.calls('PUT', /\/choices$/).at(-1)?.body).toMatchObject({ choices: [{ rowKey: 'row2', choice: 'LINK', linkTo: { kind: 'receipt', id: RECEIPT_ID } }] });
  });

  await step('Confirm: it goes through once and the row counts as linked', async () => {
    await page.getByRole('button', { name: 'Confirm' }).first().click();
    await expect.poll(() => api.calls('POST', /\/confirm$/).length).toBe(1);
  });
});

test('Statements as a place: rows to match, and a matched statement with what each row became', { tag: '@portal.statements.place' }, async ({ page, step }) => {
  const api = new StatementsApi({ archive: true, nav: true });
  const list = page.getByRole('table', { name: 'Statements' });

  await step('Open Statements: the waiting one says how many rows are to match', async () => {
    await api.open(page, `/p/${PROFILE}/statements`);
    await expect(list).toContainText('to match');
    await expect(list).toContainText('Matched');
  });

  await step('Choose Matched and open the matched statement', async () => {
    await page.getByRole('tab', { name: 'Matched' }).click();
    await list.getByRole('row').nth(1).getByRole('link').first().click();
    await expect(page).toHaveURL(new RegExp(`/statements/${ARCHIVED_ID}$`));
    const rows = page.getByRole('table', { name: 'Statement rows' });
    await expect(rows).toContainText('Super-Pharm');
    await expect(rows).toContainText('Skip');
    await expect(page.getByRole('button', { name: 'Open the original' })).toBeVisible();
  });
});

test('Money in that was already recorded is linked, not added again: one clear match, one the person chooses', { tag: '@portal.statements.payment-link' }, async ({ page, step }) => {
  const api = new StatementsApi({ payments: true });
  const decide = () => page.getByRole('region', { name: 'To decide' });

  await step('Open the statement: the deposit already recorded is in the books, and the rows with a question lead', async () => {
    await api.open(page, `${SPENT}/statements/${READ_ID}`);
    await expect(page.getByRole('region', { name: 'Already in your books' }).getByRole('combobox', { name: 'Entry' }).locator('option:checked')).toHaveText(/^Cedar Studio · /);
    await expect(decide().getByText('Which payment?')).toBeVisible();
    await expect(decide().getByText("Probably added from October's statement")).toBeVisible();
    await expect(page.getByTestId('statement-refunded-expense')).toContainText('Lamps & More');
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 0 income · 1 linked · 2 skipped');
  });

  await step('Choose which payment the second deposit is: it is saved as a link', async () => {
    await decide().getByRole('combobox', { name: 'Entry' }).selectOption(PAYMENT_B);
    await expect.poll(() => api.calls('PUT', /\/choices$/).at(-1)?.body).toMatchObject({ choices: [{ rowKey: 'row2', choice: 'LINK', linkTo: { kind: 'payment', id: PAYMENT_B } }] });
    await expect(page.getByTestId('statement-counts')).toHaveText('1 expenses · 0 income · 2 linked · 1 skipped');
  });

  await step('Confirm: no income is added, and the statement names the payment of each deposit', async () => {
    await page.getByTestId('statement-confirm').click();
    await expect(page.getByTestId('statement-summary')).toContainText('1 expenses · 0 income · 2 linked · 1 skipped');
    await expect(page.getByTestId('statement-row-payment')).toHaveText([/^Cedar Studio · /, /^Olive House · /]);
  });
});
