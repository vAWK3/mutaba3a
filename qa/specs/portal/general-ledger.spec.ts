import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { ClientBooksApi, RANA, STUDIO } from '../../support/clientBooksApi';
import { ACCOUNTS, EXPENSE_CATEGORY, LedgerApi, type LedgerOptions } from '../../support/ledgerApi';

/** MUT-1288 (epic MUT-1277, layout B): the general ledger in a client's book, over the in-memory API (qa/support/ledgerApi.ts). */

function setup(options: LedgerOptions = {}, features = ['general_ledger']) {
  const ledger = new LedgerApi(options);
  const api = new ClientBooksApi({ clients: [{ ...RANA, canWrite: true }], features, extend: ledger.answer });
  return { ledger, api };
}
const BOOK = `/client-books/${STUDIO}`;
const pick = async (page: Page, field: Locator, name: RegExp) => {
  await field.click();
  await page.getByRole('option', { name }).click();
};

test('The trial balance opens first, follows the basis, and names its period', { tag: '@portal.general-ledger.trial-balance' }, async ({ page, step }) => {
  const { api } = setup();
  await step('Open a client’s book and press Ledger: the trial balance, with its totals equal', async () => {
    await api.open(page, BOOK);
    await page.getByText('Ledger', { exact: true }).click();
    const table = page.getByRole('table', { name: /^Trial balance/ });
    await expect(table.getByRole('button', { name: 'Rent' })).toBeVisible();
    await expect(table.getByText('Difference')).toHaveCount(0);
  });
  await step('Press Cash: the same report on the cash basis', async () => {
    await page.getByText('Cash', { exact: true }).click();
    await expect(page).toHaveURL(/basis=cash/);
  });
  await step('Open Profit and loss, then Balance sheet', async () => {
    await page.getByRole('link', { name: 'Profit and loss' }).click();
    await expect(page.getByRole('table', { name: /^Profit and loss/ })).toContainText('830.00');
    await page.getByRole('link', { name: 'Balance sheet' }).click();
    await expect(page.getByRole('table', { name: /^Balance sheet/ })).toContainText('Result for the year');
  });
});

test('A figure drills to its account, its entry and back, one level at a time', { tag: '@portal.general-ledger.drill-down' }, async ({ page, step }) => {
  const { api } = setup();
  await step('Press Rent: its account card', async () => {
    await api.open(page, `${BOOK}?view=ledger`);
    await page.getByRole('button', { name: 'Rent' }).click();
    await expect(page.getByRole('dialog', { name: '5100 · Rent' })).toContainText('Office rent');
  });
  await step('Press the line: the journal entry, with the expense as its source', async () => {
    await page.getByRole('button', { name: 'Journal entry 3' }).click();
    await expect(page.getByRole('dialog', { name: 'Journal entry 3' })).toBeVisible();
    await expect(page.getByTestId('ledger-source')).toHaveText('Expense');
  });
  await step('Press Back twice: the card, then the trial balance', async () => {
    await page.goBack();
    await expect(page.getByRole('dialog', { name: '5100 · Rent' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('table', { name: /^Trial balance/ })).toBeVisible();
  });
});

test('A balanced journal entry posts and can be reversed', { tag: '@portal.general-ledger.manual-entry' }, async ({ page, step }) => {
  const { api, ledger } = setup();
  const drawer = page.getByRole('dialog', { name: 'New journal entry' });
  await step('Press New journal entry and fill one side: Post is off and the difference shows', async () => {
    await api.open(page, `${BOOK}?view=ledger&lv=journal`);
    await page.getByTestId('ledger-new-entry').click();
    await pick(page, drawer.getByRole('combobox', { name: 'Account, line 1' }), /Rent/);
    await drawer.getByRole('textbox', { name: 'Debit, line 1' }).fill('100');
    await expect(page.getByTestId('ledger-difference')).toContainText('100.00');
    await expect(page.getByTestId('ledger-post')).toBeDisabled();
  });
  await step('Fill the other side and press Post: it is in the journal', async () => {
    await pick(page, drawer.getByRole('combobox', { name: 'Account, line 2' }), /Bank/);
    await drawer.getByRole('textbox', { name: 'Credit, line 2' }).fill('100');
    await page.getByTestId('ledger-post').click();
    await expect(page.getByText('Journal entry 4 posted')).toBeVisible();
    expect(ledger.entries.at(-1)?.kind).toBe('MANUAL');
  });
  await step('Open it, press Reverse and confirm: the reversal opens and names it', async () => {
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    await page.getByTestId('ledger-reverse').click();
    await page.getByRole('button', { name: 'Reverse' }).click();
    await expect(page.getByRole('dialog', { name: 'Journal entry 5' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reverses 4' })).toBeVisible();
  });
});

test('An entry in a closed month is refused at the date, and nothing typed is lost', { tag: '@portal.general-ledger.manual-entry-refused' }, async ({ page, step }) => {
  const { api } = setup({ closedThrough: '2999-12' });
  const drawer = page.getByRole('dialog', { name: 'New journal entry' });
  await step('Pick Customers: it takes no hand-written line', async () => {
    await api.open(page, `${BOOK}?view=ledger&newEntry=true`);
    await pick(page, drawer.getByRole('combobox', { name: 'Account, line 1' }), /Customers/);
    await expect(drawer.getByText('Control account: posts from the records only')).toBeVisible();
  });
  await step('Pick Rent and Bank, 50 each side, and press Post: the month is closed', async () => {
    await drawer.getByRole('combobox', { name: 'Account, line 1' }).fill('5100');
    await page.getByRole('option', { name: /Rent/ }).click();
    await drawer.getByRole('textbox', { name: 'Debit, line 1' }).fill('50');
    await pick(page, drawer.getByRole('combobox', { name: 'Account, line 2' }), /Bank/);
    await drawer.getByRole('textbox', { name: 'Credit, line 2' }).fill('50');
    await page.getByTestId('ledger-post').click();
    await expect(drawer.getByRole('alert')).toContainText('is closed');
  });
  await step('Close and open it again: what was typed is there', async () => {
    await drawer.getByRole('button', { name: 'Close' }).click();
    await expect(drawer).toHaveCount(0);
    await page.getByTestId('ledger-new-entry').click();
    await expect(drawer.getByRole('textbox', { name: 'Debit, line 1' })).toHaveValue('50');
  });
});

test('A category is mapped with Undo, and a held event posts once its part has an account', { tag: '@portal.general-ledger.mapping' }, async ({ page, step }) => {
  const { api, ledger } = setup({ held: true });
  await step('Open Chart of accounts and send Software to Rent', async () => {
    await api.open(page, `${BOOK}?view=ledger`);
    await page.getByTestId('ledger-open-accounts').click();
    await pick(page, page.getByRole('combobox', { name: 'Posts to: Software' }), /Rent/);
    await expect.poll(() => ledger.mappings.find((m) => m.key === EXPENSE_CATEGORY)?.accountId).toBe(ACCOUNTS.rent.id);
  });
  await step('Press Undo: back to the default account', async () => {
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => ledger.mappings.length).toBe(0);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  });
  await step('Press Map on the held event and give Tips an account: nothing is held', async () => {
    await page.getByTestId('ledger-held').getByRole('button', { name: 'Map' }).click();
    await pick(page, page.getByRole('combobox', { name: 'Posts to: Tips' }), /Tips payable/);
    await expect(page.getByText('No held events')).toBeVisible();
  });
});

test('Without the ledger the book has no Ledger, by its switch or its address', { tag: '@portal.general-ledger.owner-absent' }, async ({ page, step }) => {
  const { api } = setup({}, []);
  await step('Open the ledger’s address: the book’s entries, no Ledger in the switch', async () => {
    await api.open(page, `${BOOK}?view=ledger`);
    await expect(page.getByTestId('client-book-toolbar')).toBeVisible();
    await expect(page.getByText('Ledger', { exact: true })).toHaveCount(0);
  });
});

test('A year closes after its result is shown, and reopens with a reason', { tag: '@portal.general-ledger.year-close' }, async ({ page, step }) => {
  const year = new Date().getUTCFullYear() - 1;
  const { api, ledger } = setup({ closedThrough: `${year}-12` });
  await step('Press Close, then the year: what goes to retained earnings', async () => {
    await api.open(page, `${BOOK}?view=ledger`);
    await page.getByTestId('ledger-open-close').click();
    await page.getByTestId('ledger-close-year').click();
    await expect(page.getByTestId(`year-${year}`)).toContainText('830.00');
  });
  await step('Confirm: the year is closed', async () => {
    await page.getByRole('button', { name: `Close ${year}` }).click();
    await expect(page.getByTestId(`year-${year}`)).toContainText('Closed');
  });
  await step('Press Reopen and give a reason: it is open again', async () => {
    await page.getByTestId('ledger-reopen-year').click();
    await page.getByRole('textbox', { name: 'Reason' }).fill('Late invoice');
    await page.getByRole('button', { name: 'Reopen' }).click();
    await expect.poll(() => ledger.years.length).toBe(0);
  });
});

test('Books open after their counts, and the trial balance follows', { tag: '@portal.general-ledger.open-books' }, async ({ page, step }) => {
  const { api } = setup({ books: 'none' });
  await step('Press Open books: how many records, since when', async () => {
    await api.open(page, `${BOOK}?view=ledger`);
    await page.getByTestId('ledger-open-books-check').click();
    await expect(page.getByText(/^3 records since/)).toBeVisible();
  });
  await step('Press it again: the count goes up, then the trial balance', async () => {
    await page.getByTestId('ledger-open-books').click();
    await expect(page.getByText('1 of 3')).toBeVisible();
    await expect(page.getByRole('table', { name: /^Trial balance/ })).toBeVisible({ timeout: 15_000 });
  });
});
