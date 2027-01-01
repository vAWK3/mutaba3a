import { test, expect } from '../../support/qa';
import { expectNoHorizontalOverflow } from '../../support/brand';
import { OFFICE_A } from '../../support/portal';
import { BAKERY, ClientBooksApi, OFFICE_PROFILE, RANA, RENT, STUDIO, openClientBooks, type StubClient, type StubInvoice } from '../../support/clientBooksApi';
import { OfficeWritesStub } from '../../support/officeWritesStub';
import { RequestsStub, inviteRow } from '../../support/requestsStub';
import { pickCategory } from '../../support/categoryPicker';

/**
 * MUT-562 (layout C): the accountant's Client books desk on MUT-575's routes, over an in-memory API. The list, the
 * empty state, a client's book (read-only, whole-month periods, type filter, totals per currency), a row's receipt,
 * and a client whose owner stopped sharing. Downloads wait for MUT-314.
 */

const PHONE = { width: 375, height: 812 };

test('Client books lists every client book, and an ended one fades until removed', { tag: '@portal.client-books.list' }, async ({ page, step }) => {
  const api = new ClientBooksApi();

  await step('Open Client books from the profile switcher', async () => {
    await api.open(page, `/p/${OFFICE_A}`);
    await openClientBooks(page);
    await expect(page).toHaveURL(/\/client-books$/);
    const rows = page.getByRole('table', { name: 'Client books' }).getByRole('row');
    await expect(rows.nth(1)).toContainText('Rana Haddad');
    await expect(rows.nth(1)).toContainText('Studio');
    // MUT-1631: the identity desk shows no counts; the row carries the VAT period and the row's download
    await expect(rows.nth(1).getByTestId('client-open-drawer')).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Clients' })).toHaveAttribute('aria-current', 'page');
  });

  await step('See an ended client, Remove it and confirm', async () => {
    const ended = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Bakery' });
    await expect(ended).toHaveClass(/hp-row-ended/);
    await expect(ended).toContainText('No longer shared');
    await ended.getByRole('button', { name: 'Remove Bakery from your client books' }).click();
    await ended.getByRole('group').getByRole('button', { name: 'Remove' }).click();
    await expect(page.getByRole('table', { name: 'Client books' }).getByText('Bakery')).toHaveCount(0);
    expect(api.calls('DELETE', `/v1/clients/${BAKERY}`)).toHaveLength(1);
  });

  await step('Open it in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = new ClientBooksApi();
    await arabic.open(page, '/client-books', 'ar');
    await expect(page.getByRole('heading', { level: 1, name: 'دفاتر العملاء' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expectNoHorizontalOverflow(page, 'Client books, Arabic, 375');
  });
});

test('With no client books, the desk says how a client invites you', { tag: '@portal.client-books.empty' }, async ({ page, step }) => {
  await step('Open Client books with no clients', async () => {
    const api = new ClientBooksApi({ clients: [] });
    await api.open(page, '/client-books');
    await expect(page.getByRole('heading', { name: 'No client books yet' })).toBeVisible();
    await expect(page.getByText(/invite you from their Sharing page/)).toBeVisible();
  });
});

test('A client book reads one client, read-only, by whole months and type', { tag: '@portal.client-books.client' }, async ({ page, step }) => {
  const api = new ClientBooksApi();

  await step('Open Rana Haddad · Studio', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    await expect(page.getByTestId('client-book-read-only')).toHaveText('Read-only');
    await expect(page.getByTestId('client-book-read-only')).toHaveAttribute('title', /^Read-only · since /);
    const totals = page.getByRole('region', { name: /Totals for/ });
    await expect(totals.getByText('Spent')).toHaveCount(2);
    await expect(page.getByRole('table', { name: 'Entries' }).getByText('Office rent')).toBeVisible();
    const feed = api.calls('GET', '/v1/profile-entries').at(-1)!;
    expect(feed.headers['x-mutaba3a-profile']).toBe(STUDIO);
    expect(feed.query.getAll('kinds')).toEqual(['expense', 'received']);
  });

  await step('Pick this quarter', async () => {
    await page.getByRole('radio', { name: 'This quarter' }).click();
    await expect(page).toHaveURL(/preset=quarter/);
    const feed = api.calls('GET', '/v1/profile-entries').at(-1)!;
    expect(feed.query.get('occurredFrom')).toMatch(/-01$/);
  });

  await step('Show income only', async () => {
    await page.getByRole('checkbox', { name: 'Expenses' }).uncheck();
    await expect(page).toHaveURL(/kind=income/);
    await expect(page.getByRole('table', { name: 'Entries' }).getByText('Brand identity')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Entries' }).getByText('Office rent')).toHaveCount(0);
    await page.getByRole('checkbox', { name: 'Expenses' }).check();
  });

  await step('Only with a receipt', async () => {
    await page.getByRole('checkbox', { name: 'Only with a receipt' }).check();
    await expect(page).toHaveURL(/receipts=only/);
    await expect(page.getByRole('table', { name: 'Entries' }).getByText('Office rent')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Entries' }).getByText('Brand identity')).toHaveCount(0);
  });

  await step('Look for write controls, and try a drawer key in the address', async () => {
    await expect(page.getByRole('button', { name: /add|new|edit|delete/i })).toHaveCount(0);
    await page.goto(`/client-books/${STUDIO}?newExpense=1&newIncome=true`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.log.filter((call) => call.method !== 'GET' && call.headers['x-mutaba3a-profile'] === STUDIO)).toEqual([]);
  });
});

test("A row's receipt opens in a pane, previewed inline", { tag: '@portal.client-books.receipt' }, async ({ page, step }) => {
  const api = new ClientBooksApi();

  await step("Open a row's receipt", async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await page.getByRole('table', { name: 'Entries' }).getByRole('button', { name: 'Office rent' }).click();
    const pane = page.getByRole('dialog', { name: 'Receipt' });
    await expect(pane.getByRole('img', { name: /rent.png/ })).toBeVisible();
    expect(api.calls('GET', `/v1/expenses/${RENT}/receipts/88888888-8888-4888-8888-888888888888/download`)[0]!.query.get('disposition')).toBe('inline');
  });

  await step('Download the receipt', async () => {
    await page.getByRole('dialog', { name: 'Receipt' }).getByRole('button', { name: 'Download receipt' }).click();
    await expect.poll(() => api.calls('GET', `/v1/expenses/${RENT}/receipts/88888888-8888-4888-8888-888888888888/download`).some((c) => c.query.get('disposition') === null)).toBe(true);
  });

  await step('The pane is a sheet at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await api.open(page, `/client-books/${STUDIO}?entry=${RENT}`);
    await expect(page.getByRole('dialog', { name: 'Receipt' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Receipt pane, 375');
  });
});

test('When the owner stops sharing, the book says so and the list shows the faded row', { tag: '@portal.client-books.revoked' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [{ ...RANA }] });

  await step('Read after the owner stops', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    api.revoked = true;
    await page.getByRole('radio', { name: 'This year' }).click();
    await expect(page.getByRole('heading', { name: 'No longer shared' })).toBeVisible();
    await expect(page.getByText('Rana Haddad stopped sharing Studio with you.', { exact: false })).toBeVisible();
  });

  await step('Back to Client books', async () => {
    await page.getByRole('link', { name: 'Back to Client books' }).click();
    const row = page.getByRole('table', { name: 'Client books' }).getByRole('row').filter({ hasText: 'Studio' });
    await expect(row).toContainText('No longer shared');
  });
});

test('A client book downloads its period: the Excel report and the receipts, and a row its last month', { tag: '@portal.client-books.download' }, async ({ page, step }) => {
  const api = new ClientBooksApi();

  await step('Open Download on a client book for months July to September', async () => {
    await api.open(page, `/client-books/${STUDIO}?preset=custom&from=2026-07&to=2026-09`);
    await page.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByText('12 entries')).toBeVisible();
    await expect(page.getByText('11 receipts · 0 issued documents · about 4 MB')).toBeVisible();
    const mints = api.calls('GET', '/v1/period-downloads/ticket');
    expect(mints.map((m) => [m.query.get('type'), m.query.get('from'), m.query.get('to')])).toEqual([
      ['report', '2026-07', '2026-09'],
      ['documents', '2026-07', '2026-09'],
    ]);
    expect(new Set(mints.map((m) => m.query.get('asOf'))).size).toBe(1);
  });

  await step('Download the Excel report', async () => {
    await page.getByRole('button', { name: 'Excel report' }).click();
    await expect.poll(() => api.streamed.length).toBe(1);
    expect(api.streamed[0]!.ticket).toMatch(/^report-ticket/);
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
  });

  await step('Over the zip cap, Documents is off with a hint', async () => {
    const capped = new ClientBooksApi({ zipTooLarge: true });
    await capped.open(page, `/client-books/${STUDIO}`);
    await page.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByText('Too large for one download. Pick a shorter period.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Documents (zip)' })).toBeDisabled();
  });

  await step("Download a row's last month from the list", async () => {
    const list = new ClientBooksApi();
    await list.open(page, '/client-books');
    await page.getByRole('button', { name: /^Download the Excel report for .*, Studio$/ }).click();
    await expect.poll(() => list.streamed.length).toBe(1);
    const mint = list.calls('GET', '/v1/period-downloads/ticket')[0]!;
    expect(mint.query.get('type')).toBe('report');
    expect(mint.query.get('from')).toBe(mint.query.get('to'));
  });
});


const INVOICE: StubInvoice = { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', number: 7, customer: 'Layla Design', documentDate: new Date().toISOString().slice(0, 10), currency: 'ILS', net: '1000.00', vat: '180.00', gross: '1180.00', line: 'Logo design' };

test('A client\'s issued invoices are read in an Invoices part, read-only', { tag: '@portal.client-books.invoices' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [{ ...RANA, invoices: [INVOICE] }, { ...RANA, profileId: BAKERY, name: 'Bakery', ownerName: 'Lina Sabbagh' }] });

  await step('Open a client whose owner can issue invoices', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await expect(page.getByRole('radio', { name: 'Invoices' })).toBeVisible();
  });

  await step('Choose Invoices beside Entries', async () => {
    await page.getByRole('radio', { name: 'Invoices' }).click();
    const table = page.getByRole('table', { name: 'Invoices' });
    await expect(table).toContainText('Tax invoice 7');
    await expect(table).toContainText('Layla Design');
  });

  await step('Open an invoice', async () => {
    await page.getByRole('button', { name: 'Tax invoice 7' }).click();
    const pane = page.getByRole('dialog', { name: 'Tax invoice 7' });
    await expect(pane).toContainText('Logo design');
    await expect(pane.getByRole('button', { name: 'View PDF' })).toBeVisible();
    for (const word of [/issue/i, /cancel/i, /credit/i, /edit/i]) await expect(pane.getByRole('button', { name: word })).toHaveCount(0);
    expect(api.calls('POST', '/v1/issued-documents')).toHaveLength(0);
  });

  await step('Open a client whose owner cannot', async () => {
    await api.open(page, `/client-books/${BAKERY}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Invoices' })).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

test('A refused download comes back to the client book with the message', { tag: '@portal.client-books.download-refused' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ refuseStream: true });

  await step('Open Download on a client book and press Excel report while the stream refuses the post', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await page.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByText('12 entries')).toBeVisible();
    await page.getByRole('button', { name: 'Excel report' }).click();
    await expect.poll(() => api.streamed.length).toBe(1);
    expect(api.streamed[0]!.returnTo).toBe(`/client-books/${STUDIO}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: "Downloads aren't available right now." })).toBeVisible();
    expect(page.url()).not.toContain('download-error');
  });
});

test('A firm client\'s We owe is read in the book, per currency, read-only', { tag: '@portal.client-books.payables' }, async ({ page, step }) => {
  const balance = (currency: string, payables: string) => ({ currency, receivables: '0.00', billedWithoutTaxInvoice: '0.00', payables, outputVat: '0.00', inputVat: '0.00', inputVatWithTaxInvoice: '0.00' });
  const api = new ClientBooksApi({ clients: [{ ...RANA, books: { currencies: [balance('ILS', '117.00'), balance('JOD', '20.500')] }, payables: [{ currency: 'ILS', outstanding: '117.00', overdue: '50.00' }, { currency: 'JOD', outstanding: '20.500', overdue: '0.000' }] }, { ...RANA, profileId: BAKERY, name: 'Bakery', ownerName: 'Lina Sabbagh' }] });

  await step('Open a client that is a firm with bills in two currencies', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    const owe = page.getByTestId('client-payables');
    // MUT-2071: the payables are on the books band, per currency; the section keeps what is overdue
    const band = page.getByTestId('client-books-balance');
    await expect(band.locator('dl')).toHaveCount(2);
    await expect(band).toContainText('117.00');
    await expect(band).toContainText('20.500');
    await expect(owe.locator('dl')).toHaveCount(1);
    await expect(owe).toContainText('50.00');
    const read = api.calls('GET', '/v1/summaries/payables').at(-1)!;
    expect(read.headers['x-mutaba3a-profile']).toBe(STUDIO);
    expect(api.calls('POST', '/v1/bills')).toHaveLength(0);
  });

  await step('Open a client that is not a firm', async () => {
    await api.open(page, `/client-books/${BAKERY}`);
    await expect(page.getByTestId('client-payables')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  });
});

/** MUT-2071 (epic MUT-2025): a business client with one tax invoice (1,180.00) and one transaction invoice (590.00) open. */
const BOOKS_CLIENT: StubClient = {
  ...RANA,
  payables: [{ currency: 'ILS', outstanding: '234.00', overdue: '0.00' }],
  books: { currencies: [{ currency: 'ILS', receivables: '1180.00', billedWithoutTaxInvoice: '590.00', payables: '234.00', outputVat: '180.00', inputVat: '34.00', inputVatWithTaxInvoice: '17.00' }] },
};

test('A business client\'s book reads the accountant\'s terms, in Arabic and in Hebrew', { tag: '@portal.client-books.accountant-terms' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [BOOKS_CLIENT], features: ['business_terms'] });

  await step('Open a business client\'s book in Arabic', async () => {
    await api.open(page, `/client-books/${STUDIO}`, 'ar');
    const band = page.getByTestId('client-books-balance');
    for (const word of ['ذمم مدينة', 'ذمم دائنة', 'ضريبة الصفقات', 'ضريبة المدخلات']) await expect(band).toContainText(word);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    expect(api.calls('GET', '/v1/summaries/books').at(-1)!.headers['x-mutaba3a-profile']).toBe(STUDIO);
  });

  await step('Open it in Hebrew', async () => {
    const hebrew = new ClientBooksApi({ clients: [BOOKS_CLIENT], features: ['business_terms'] });
    await hebrew.open(page, `/client-books/${STUDIO}`, 'he');
    const band = page.getByTestId('client-books-balance');
    for (const word of ['חייבים', 'זכאים', 'מע״מ עסקאות', 'מע״מ תשומות']) await expect(band).toContainText(word);
  });

  await step('With nothing overdue, the payables are on the band alone', async () => {
    const english = new ClientBooksApi({ clients: [BOOKS_CLIENT], features: ['business_terms'] });
    await english.open(page, `/client-books/${STUDIO}`);
    await expect(page.getByTestId('client-books-balance')).toContainText('234.00');
    await expect(page.getByTestId('client-payables')).toHaveCount(0);
  });
});

test('Receivables follow the books: a transaction invoice shows on its own line', { tag: '@portal.client-books.receivables-follow-books' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [BOOKS_CLIENT], features: ['business_terms'] });

  await step('Open a client with one tax invoice and one transaction invoice', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    const receivables = page.locator('[data-line="receivables"]');
    await expect(receivables).toContainText('Receivables');
    await expect(receivables).toContainText('1,180.00');
    const apart = page.locator('[data-line="billedWithoutTaxInvoice"]');
    await expect(apart).toContainText('Billed without a tax invoice');
    await expect(apart).toContainText('590.00');
  });

  await step('Open it at 375 px', async () => {
    await page.setViewportSize(PHONE);
    await expect(page.getByTestId('client-books-balance')).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Client book books band, 375');
  });
});

/** MUT-1451: a client with two dated receipts, one undated and unfiled, one invoice issued here and one elsewhere. */
const DOC_CLIENT: StubClient = {
  ...RANA,
  invoices: [INVOICE],
  documents: {
    receipts: [
      { id: '11111111-1111-4111-8111-1111111111a1', filename: 'fuel.png', mimeType: 'image/png', day: 2 },
      { id: '11111111-1111-4111-8111-1111111111a2', filename: 'paper.pdf', mimeType: 'application/pdf', day: 1 },
      { id: '11111111-1111-4111-8111-1111111111a3', filename: 'loose.png', mimeType: 'image/png', day: 1, undated: true, unfiled: true },
    ],
    elsewhere: [{ id: '22222222-2222-4222-8222-2222222222b1', number: 'A-12', day: 1 }],
  },
};
const GALLERY = `/client-books/${STUDIO}?layout=gallery&preset=month`;

test('Entries switch to a gallery of the client\'s documents, kept in the URL', { tag: '@portal.client-books.documents-gallery' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [DOC_CLIENT] });

  await step('Open a client book and choose Gallery', async () => {
    await api.open(page, `/client-books/${STUDIO}?preset=month`);
    await page.getByRole('radio', { name: 'Gallery' }).click();
    await expect(page).toHaveURL(/layout=gallery/);
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(5);
    await expect(page.getByText('5 documents · 2 income · 3 expenses')).toBeVisible();
    await expect(page.getByText('Issued elsewhere')).toBeVisible();
  });

  await step('Reload the page', async () => {
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Gallery' })).toBeChecked();
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(5);
  });
});

test('The gallery filters All / Income / Expenses with the table\'s kind param', { tag: '@portal.client-books.documents-filter' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [DOC_CLIENT, { ...RANA, profileId: BAKERY, name: 'Bakery', ownerName: 'Lina Sabbagh', invoices: [], documents: { receipts: [] } }] });

  await step('In the gallery choose Income, then Expenses', async () => {
    await api.open(page, GALLERY);
    await page.getByRole('radio', { name: 'Income' }).click();
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(2);
    await expect(page.getByText('2 documents')).toBeVisible();
    await expect(page).toHaveURL(/kind=income/);
    await page.getByRole('radio', { name: 'Expenses' }).click();
    await expect(page.getByRole('list', { name: 'Documents' }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByText('3 documents')).toBeVisible();
  });

  await step('Open a client with no income documents and choose Income', async () => {
    await api.open(page, `/client-books/${BAKERY}?layout=gallery&preset=month`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });
});

test('A document opens in a preview that steps with the arrow keys', { tag: '@portal.client-books.documents-preview-step' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [DOC_CLIENT] });

  await step('In the gallery choose Expenses and open the first receipt', async () => {
    await api.open(page, `/client-books/${STUDIO}?layout=gallery&preset=month&kind=expense`);
    await page.getByRole('list', { name: 'Documents' }).getByRole('link').first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('1 of 3')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await expect(page).toHaveURL(/doc=receipt/);
  });

  await step('Press the right arrow, then Escape', async () => {
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('dialog').getByText('2 of 3')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).not.toHaveURL(/doc=/);
  });
});

test('A file the browser cannot draw shows its name and Download only', { tag: '@portal.client-books.documents-not-previewable' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [{ ...RANA, documents: { receipts: [{ id: '11111111-1111-4111-8111-1111111111c1', filename: 'scan.heic', mimeType: 'image/heic', day: 1 }] } }] });

  await step('Open a receipt that is a HEIC photo', async () => {
    await api.open(page, `/client-books/${STUDIO}?layout=gallery&preset=month&kind=expense`);
    await page.getByRole('list', { name: 'Documents' }).getByRole('link').first().click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByText('scan.heic')).toBeVisible();
    await expect(drawer.getByRole('button', { name: 'Download' })).toBeVisible();
    await expect(drawer.getByRole('img')).toHaveCount(0);
  });
});

test('When the owner stops sharing while the gallery is open, the book says so', { tag: '@portal.client-books.documents-revoked' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [DOC_CLIENT] });

  await step('Open the gallery, the owner stops sharing, change the period', async () => {
    await api.open(page, GALLERY);
    await expect(page.getByRole('list', { name: 'Documents' })).toBeVisible();
    api.revoked = true;
    await page.getByRole('radio', { name: 'This year' }).click();
    await expect(page.getByRole('heading', { name: 'No longer shared' })).toBeVisible();
    expect(api.calls('POST', '/v1/receipts')).toHaveLength(0);
  });
});

/**
 * MUT-1552 (epic MUT-1368, ADR-512 d4, wireframe A): an office's desk names an account manager per client. A partner
 * sees the Manager column, changes it from the client's drawer and moves a member's clients in one go; staff open on
 * My clients and see only theirs. The server's rules are proven in server/src/__tests__/routes-accountant-office.test.ts.
 */
const OMAR = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CAFE_BOOK = '99999999-0000-4000-8000-999999999990';
const identityOf = (legalName: string) => ({ legalName, tradeName: null, businessType: 'COMPANY', companyNumber: '515234567', idLast4: null, withholdingFileNumber: null });
const STUDIO_BOOK: StubClient = { ...RANA, clientNumber: 101, identity: identityOf('Rana Ltd') };
const CAFE_CLIENT: StubClient = { ...RANA, profileId: CAFE_BOOK, name: 'Café Nour', ownerName: 'Samer Haddad', ownerEmail: 'samer@cafenour.ps', clientNumber: 102, identity: identityOf('Nour Ltd') };
const TEAM = [
  { userId: OMAR, name: 'Omar Staff', role: 'BOOKKEEPER' as const },
  { userId: '99999999-9999-4999-8999-999999999999', name: 'Nour Haddad', role: 'OWNER' as const },
];

test('An office partner sees who manages each client, changes it from the drawer and moves a member’s clients', { tag: '@portal.client-books.office-desk-managers' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [STUDIO_BOOK, CAFE_CLIENT], features: ['client_identity'], office: { role: 'OWNER', members: TEAM, managers: { [STUDIO]: OMAR, [CAFE_BOOK]: null } } });
  const table = page.getByRole('table', { name: 'Client books' });

  await step('Open Client books as an office partner', async () => {
    await api.open(page, '/client-books');
    await expect(table.getByRole('columnheader', { name: 'Manager' })).toBeVisible();
    await expect(page.locator(`[data-client-row="${STUDIO}"]`).getByTestId('desk-manager')).toHaveText('Omar Staff');
    await expect(page.locator(`[data-client-row="${CAFE_BOOK}"]`).getByTestId('desk-manager')).toHaveText('Partners');
    await expect(page.getByRole('button', { name: 'All clients' })).toHaveAttribute('aria-pressed', 'true');
  });

  await step('Give Café Nour to Omar from the client drawer', async () => {
    await page.locator(`[data-client-row="${CAFE_BOOK}"]`).getByTestId('client-open-drawer').click();
    await page.getByTestId('client-manager').getByRole('combobox').selectOption({ label: 'Omar Staff' });
    await expect.poll(() => api.calls('PUT', `/v1/clients/${CAFE_BOOK}/manager`)[0]?.body).toEqual({ managerUserId: OMAR });
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator(`[data-client-row="${CAFE_BOOK}"]`).getByTestId('desk-manager')).toHaveText('Omar Staff');
  });

  await step('Move all of Omar’s clients back to the partners', async () => {
    await page.getByTestId('manager-reassign-open').click();
    await page.getByTestId('manager-reassign').getByRole('combobox', { name: 'From' }).selectOption({ label: 'Omar Staff' });
    await page.getByTestId('manager-reassign').getByRole('button', { name: 'Move' }).click();
    await expect(page.getByText('2 moved')).toBeVisible();
    expect(api.calls('POST', '/v1/clients/manager-reassign')[0]?.body).toEqual({ fromUserId: OMAR, toUserId: null });
    await expect(page.locator(`[data-client-row="${STUDIO}"]`).getByTestId('desk-manager')).toHaveText('Partners');
  });
});

test('Office staff open on My clients and cannot reassign', { tag: '@portal.client-books.office-desk-staff' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [STUDIO_BOOK, CAFE_CLIENT], features: ['client_identity'], office: { role: 'BOOKKEEPER', members: TEAM, managers: { [STUDIO]: '99999999-9999-4999-8999-999999999999', [CAFE_BOOK]: OMAR } } });

  await step('Open Client books as staff', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByRole('button', { name: 'My clients' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(`[data-client-row="${STUDIO}"]`)).toBeVisible();
    await expect(page.locator(`[data-client-row="${CAFE_BOOK}"]`)).toHaveCount(0);
  });

  await step('Look for reassign and a manager picker', async () => {
    await expect(page.getByTestId('manager-reassign-open')).toHaveCount(0);
    await page.locator(`[data-client-row="${STUDIO}"]`).getByTestId('client-open-drawer').click();
    await expect(page.getByTestId('client-manager').getByRole('combobox')).toHaveCount(0);
    await expect(page.getByTestId('client-manager')).toContainText('Nour Haddad');
  });
});

/**
 * MUT-1730 (epic MUT-1368, wireframe A): Bill clients. The office's Fees tab, the fee drawer (link, fee, one-off) and
 * "Client book ›" on the office customer. MUT-1726's link and MUT-1727's fee and charge routes are served by a small
 * in-spec stub over the desk's; the server's rules are proven in server/src/__tests__/routes-client-fees.test.ts.
 */
const ZEITOUN = '77777777-0000-4000-8000-777777777770';
const AMAL = '77777777-0000-4000-8000-777777777771';
const CUST_ZEITOUN = 'c1111111-1111-4111-8111-111111111111';
const CUST_AMAL = 'c2222222-2222-4222-8222-222222222222';
const stubCustomer = (id: string, name: string) => ({ id, name, email: null, phone: null, notes: null, vatTreatment: 'STANDARD_RATED', taxId: null, address: null, documentsPreference: null, kind: 'BUSINESS', contactName: null, status: 'ACTIVE', archivedAt: null, externalReference: null, version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' });
const FEE = { agreementId: 'ag1', amount: '1500.00', currency: 'ILS', cadence: 'BIMONTHLY', startMonth: '2026-11', billingDay: 5, pricingBasis: 'VAT_EXCLUSIVE', nextBillingDate: '2027-01-05' };

function feesApi(over: { vatRateMissing?: boolean } = {}) {
  const links: Record<string, string | null> = { [ZEITOUN]: CUST_ZEITOUN, [AMAL]: null };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const refuse = (reason: string) => json({ error: { code: 'VALIDATION_FAILED', message: reason, details: { reason }, requestId: 'qa' } }, 422);
  const clients: StubClient[] = [
    { ...RANA, profileId: ZEITOUN, name: 'Zeitoun Restaurant', ownerName: 'Rami Zeitoun', ownerEmail: null, customerId: CUST_ZEITOUN, officeOwed: [{ currency: 'ILS', balance: '3000.00' }, { currency: 'USD', balance: '40.00' }] },
    { ...RANA, profileId: AMAL, name: 'Amal Charity', ownerName: 'Amal Board', ownerEmail: null, customerId: null, officeOwed: null },
  ];
  const api = new ClientBooksApi({
    clients,
    office: { role: 'OWNER', members: TEAM, managers: {} },
    extend: (method, path, _url, body) => {
      const key = `${method} ${path}`;
      if (key === 'GET /v1/clients/billing') {
        return json({ clients: [
          { profileId: ZEITOUN, name: 'Zeitoun Restaurant', customerId: links[ZEITOUN], fee: links[ZEITOUN] ? FEE : null, owed: [{ currency: 'ILS', balance: '3000.00' }, { currency: 'USD', balance: '40.00' }] },
          { profileId: AMAL, name: 'Amal Charity', customerId: links[AMAL], fee: null, owed: links[AMAL] ? [] : null },
        ] });
      }
      if (key === 'GET /v1/customers') return json({ items: [stubCustomer(CUST_ZEITOUN, 'Zeitoun Restaurant'), stubCustomer(CUST_AMAL, 'Amal')], nextCursor: null });
      const id = /^\/v1\/clients\/([0-9a-f-]{36})\/(fee|charges|customer-link)$/.exec(path);
      if (id && id[2] === 'customer-link' && method === 'PUT') {
        links[id[1]!] = (body?.customerId as string | null) ?? null;
        return json({ profileId: id[1], customerId: links[id[1]!] });
      }
      if (id && id[2] === 'fee' && method === 'PUT') return over.vatRateMissing ? refuse('VAT_RATE_MISSING') : json({ profileId: id[1], fee: FEE });
      if (id && id[2] === 'charges' && method === 'POST') return json({ receivableId: 'r1', profileId: id[1], amount: body?.amount, currency: 'ILS', label: body?.label, date: '2026-12-12' }, 201);
      const customerPage = new RegExp(`^/v1/customers/${CUST_ZEITOUN}$`).test(path);
      if (customerPage && method === 'GET') return json({ ...stubCustomer(CUST_ZEITOUN, 'Zeitoun Restaurant'), clientBook: { profileId: ZEITOUN } });
      return null;
    },
  });
  return api;
}

test('The office links a client to a customer, unlinks it, and opens the client book from the customer', { tag: '@portal.client-books.customer-link' }, async ({ page, step }) => {
  const api = feesApi();

  await step('Open Client books and read the office’s owed amount on a linked client', async () => {
    await api.open(page, '/client-books');
    const row = page.locator(`[data-client-row="${ZEITOUN}"]`);
    await expect(row.getByTestId('desk-office-owed')).toContainText('3,000.00');
    await expect(row.getByTestId('desk-office-owed')).toContainText('40.00');
  });

  await step('Open Fees: only the unlinked client is marked', async () => {
    await page.getByTestId('fees-tab-button').click();
    const table = page.getByRole('table', { name: 'Fees' });
    await expect(table.getByTestId('fee-unlinked')).toHaveCount(1);
    await expect(table.getByRole('row').filter({ hasText: 'Amal Charity' }).getByTestId('fee-unlinked')).toHaveText('Not linked');
  });

  await step('Link Amal Charity to a customer of the office', async () => {
    await page.locator(`[data-fee-row="${AMAL}"]`).getByRole('button', { name: 'Amal Charity' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByTestId('fee-link-link').click();
    await drawer.getByRole('button', { name: 'Amal', exact: true }).click();
    await expect.poll(() => api.calls('PUT', `/v1/clients/${AMAL}/customer-link`)[0]?.body).toEqual({ customerId: CUST_AMAL });
    await expect(drawer.getByTestId('fee-linked-name')).toHaveText('Amal');
  });

  await step('Unlink it again', async () => {
    const drawer = page.getByRole('dialog');
    await drawer.getByTestId('fee-link-unlink').click();
    await expect.poll(() => api.calls('PUT', `/v1/clients/${AMAL}/customer-link`)[1]?.body).toEqual({ customerId: null });
    await expect(drawer.getByTestId('fee-link-link')).toBeVisible();
  });

  await step('Open the office’s customer page and go to the client book', async () => {
    await page.goto(`/p/${OFFICE_PROFILE}/clients/${CUST_ZEITOUN}`);
    await page.getByTestId('client-book-link').click();
    await expect(page).toHaveURL(new RegExp(`/client-books/${ZEITOUN}`));
  });
});

test('The office sets a client’s fee, is told to set a VAT rate first, and adds a one-off charge', { tag: '@portal.client-books.client-fees' }, async ({ page, step }) => {
  const api = feesApi({ vatRateMissing: true });

  await step('Open Fees and read the fee, the next date and the owed amounts per currency', async () => {
    await api.open(page, '/client-books?view=fees');
    const row = page.locator(`[data-fee-row="${ZEITOUN}"]`);
    await expect(row.getByTestId('fee-cell')).toContainText('1,500.00');
    await expect(row.getByTestId('fee-cell')).toContainText('Every 2 months');
    await expect(row).toContainText('Jan 5, 2027');
    await expect(row.getByTestId('fee-owed')).toContainText('40.00');
    await expect(page.getByRole('table', { name: 'Fees' })).not.toContainText(/total/i);
  });

  await step('Choose Every 2 months, type the amount and Save while the office has no VAT rate', async () => {
    await page.locator(`[data-fee-row="${ZEITOUN}"]`).getByRole('button', { name: 'Zeitoun Restaurant' }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByRole('radio', { name: 'Every 2 months' }).click();
    await drawer.getByTestId('fee-amount').fill('1,800.50');
    await drawer.getByTestId('fee-save').click();
    await expect.poll(() => api.calls('PUT', `/v1/clients/${ZEITOUN}/fee`)[0]?.body).toEqual({ fee: { amount: '1800.50', currency: 'ILS', cadence: 'BIMONTHLY', startMonth: '2026-11', billingDay: 5 } });
    await expect(drawer.getByRole('alert')).toContainText('Set a VAT rate first');
  });

  await step('Add a one-off charge', async () => {
    const drawer = page.getByRole('dialog');
    await drawer.getByTestId('charge-label').fill('Annual report');
    await drawer.getByTestId('charge-amount').fill('300');
    await drawer.getByTestId('charge-add').click();
    await expect.poll(() => api.calls('POST', `/v1/clients/${ZEITOUN}/charges`)[0]?.body).toEqual({ label: 'Annual report', amount: '300.00', currency: 'ILS' });
    await expect(drawer.getByTestId('charge-label')).toHaveValue('');
  });

  await step('Open Fees in Arabic at 375 px', async () => {
    await page.setViewportSize(PHONE);
    const arabic = feesApi();
    await arabic.open(page, '/client-books?view=fees', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('table', { name: 'الأتعاب' })).toBeVisible();
    await expectNoHorizontalOverflow(page, 'Fees, Arabic, 375');
  });
});

/**
 * MUT-1728 (ADR-512 d5; scenarios 4–6): working in a client's book. The acting-for band, the normal expense drawer on the
 * client's profile, a closed month refused with Reopen, and the owner's writing switched off. The client's side (the
 * "Added by" mark, the Sharing switch) is proven by the component tests; these follow the office.
 */
const WRITING_STUDIO = { ...RANA, canWrite: true };

test('The office records an expense in a client book and amends it', { tag: '@portal.client-books.office-writes' }, async ({ page, step }) => {
  const writes = new OfficeWritesStub();
  const api = new ClientBooksApi({ clients: [WRITING_STUDIO], extend: writes.extend });

  await step('Open the client book and see the acting-for band', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    const band = page.getByTestId('client-book-band');
    await expect(band.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
    await expect(band.getByRole('link', { name: 'Clients, as you left them' })).toBeVisible();
    await expect(page.getByTestId('client-book-record')).toBeVisible();
  });

  await step('Record an expense', async () => {
    await page.getByTestId('client-book-record').click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^Amount/).fill('120');
    await drawer.getByLabel(/^Title/).fill('Printer paper');
    await pickCategory(drawer.getByLabel(/^Category/), 'Rent');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const row = page.getByRole('table', { name: 'Entries' }).getByRole('row').filter({ hasText: 'Printer paper' });
    await expect(row.getByRole('img', { name: 'Added by Dar Accounting' })).toBeVisible();
    expect(api.calls('POST', '/v1/expenses').at(-1)!.headers['x-mutaba3a-profile']).toBe(STUDIO);
  });

  await step('Change its amount', async () => {
    await page.getByRole('table', { name: 'Entries' }).getByRole('button', { name: /Printer paper/ }).click();
    const drawer = page.getByRole('dialog');
    await expect(drawer.getByTestId('office-wrote-line')).toContainText('Added by Dar Accounting');
    await drawer.getByLabel(/^Amount/).fill('135');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes.patched.at(-1)).toMatchObject({ amount: '135' });
  });
});

test('Inside a client book there is no issue, Sharing or settings, and a closed month refuses until reopened', { tag: '@portal.client-books.office-write-limits' }, async ({ page, step }) => {
  const writes = new OfficeWritesStub();
  writes.closed = new Date().toISOString().slice(0, 7);
  const api = new ClientBooksApi({ clients: [WRITING_STUDIO], extend: writes.extend });

  await step('Open the book and look for what an office may not do', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    const book = page.locator('.hp-client-book');
    await expect(book.getByTestId('client-book-band')).toBeVisible();
    for (const name of [/issue/i, /sharing/i, /settings/i]) await expect(book.getByRole('link', { name })).toHaveCount(0);
  });

  await step('Amend a row in the closed month and read the refusal', async () => {
    await page.getByRole('table', { name: 'Entries' }).getByRole('button', { name: /Office rent/ }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^Amount/).fill('360');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer.getByTestId('closed-month-notice')).toBeVisible();
  });

  await step('Reopen the month with a reason and save again', async () => {
    const drawer = page.getByRole('dialog');
    await drawer.getByTestId('closed-month-notice').getByRole('button', { name: /^Reopen / }).click();
    await drawer.getByLabel('Reason').fill('Fixing rent');
    await drawer.getByTestId('closed-month-notice').getByRole('button', { name: /^Reopen / }).click();
    await expect(drawer.getByTestId('closed-month-notice')).toHaveCount(0);
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes.reopened).toHaveLength(1);
    expect(writes.patched.at(-1)).toMatchObject({ amount: '360' });
  });
});

test('When the owner turns writing off, the office still reads and its record button is gone', { tag: '@portal.client-books.office-write-off' }, async ({ page, step }) => {
  const writes = new OfficeWritesStub();
  const api = new ClientBooksApi({ clients: [{ ...RANA, canWrite: false }], extend: writes.extend });

  await step('Open the client book', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await expect(page.getByTestId('client-book-read-only')).toHaveText('Read-only');
    await expect(page.getByRole('table', { name: 'Entries' }).getByText('Office rent')).toBeVisible();
  });

  await step('Look for a way to add', async () => {
    await expect(page.getByTestId('client-book-record')).toHaveCount(0);
    await expect(page.getByTestId('client-book-toolbar')).toBeVisible();
  });
});

test('The office records income in a client book and changes the date of a received row', { tag: '@portal.client-books.office-income' }, async ({ page, step }) => {
  const writes = new OfficeWritesStub();
  const api = new ClientBooksApi({ clients: [WRITING_STUDIO], extend: writes.extend });

  await step('Open the client book and record income', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await page.getByTestId('client-book-record-income').click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^Amount/).fill('300');
    await drawer.getByRole('button', { name: 'Save income' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.calls('POST', '/v1/income').at(-1)!.headers['x-mutaba3a-profile']).toBe(STUDIO);
    expect(writes.incomeCreated.at(-1)).toMatchObject({ kind: 'received', amount: '300.00' });
  });

  await step('See the new row with the office mark and open it', async () => {
    const row = page.getByRole('table', { name: 'Entries' }).getByRole('row').filter({ hasText: '₪300.00' });
    await expect(row.getByRole('img', { name: 'Added by Dar Accounting' })).toBeVisible();
    await row.getByRole('button').first().click();
    await expect(page.getByRole('dialog').getByTestId('office-wrote-line')).toContainText('Added by Dar Accounting');
  });

  await step('Change the date and save', async () => {
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^(Date|Received on)$/).fill(new Date(Date.now() - 86_400_000).toISOString().slice(0, 10));
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes.paymentPatched).toHaveLength(1);
  });
});

test('The office adds and edits a customer in a client book', { tag: '@portal.client-books.office-customers' }, async ({ page, step }) => {
  const writes = new OfficeWritesStub();
  const api = new ClientBooksApi({ clients: [WRITING_STUDIO], extend: writes.extend });

  await step('Open the Customers part', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
    await page.getByRole('radio', { name: 'Customers' }).click();
    await expect(page.getByRole('table', { name: 'Customers' }).getByText('Nasser Trading')).toBeVisible();
  });

  await step('Add a customer', async () => {
    await page.getByTestId('client-book-add-customer').click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^Name/).fill('Salma Bakery');
    await drawer.getByRole('button', { name: 'Add' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const row = page.getByRole('table', { name: 'Customers' }).getByRole('row').filter({ hasText: 'Salma Bakery' });
    await expect(row.getByRole('img', { name: 'Added by Dar Accounting' })).toBeVisible();
    expect(api.calls('POST', '/v1/customers').at(-1)!.headers['x-mutaba3a-profile']).toBe(STUDIO);
  });

  await step('Edit a customer', async () => {
    await page.getByRole('table', { name: 'Customers' }).getByRole('button', { name: /Nasser Trading/ }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel(/^Name/).fill('Nasser & Sons');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes.customerPatched.at(-1)).toMatchObject({ name: 'Nasser & Sons' });
  });
});

/** MUT-1323: the detailed VAT report (PCN874) of the client's ended VAT period, a third row of the book's Download. */
test("An accountant downloads a client's detailed VAT report for its ended VAT period", { tag: '@portal.client-books.accountant-vat-detailed' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ vat: { [STUDIO]: { chosenKind: 'MONTHLY', period: null, vatDetailed: { key: '2026-M10', from: '2026-10', to: '2026-10' } } } });

  await step("Open a client book whose client is offered October's detailed VAT report, and open Download", async () => {
    await api.open(page, `/client-books/${STUDIO}?preset=custom&from=2026-07&to=2026-09`);
    await page.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByRole('button', { name: 'Detailed VAT report (PCN874)' })).toBeEnabled();
    await expect(page.getByText('Oct 2026 · 1 expense left out: no supplier number')).toBeVisible();
    const mints = api.calls('GET', '/v1/period-downloads/ticket').map((m) => [m.query.get('type'), m.query.get('from'), m.query.get('to')]);
    expect(mints).toContainEqual(['vat-detailed', '2026-10', '2026-10']);
    expect(mints).toContainEqual(['report', '2026-07', '2026-09']);
  });

  await step('Press Detailed VAT report (PCN874)', async () => {
    await page.getByRole('button', { name: 'Detailed VAT report (PCN874)' }).click();
    await expect.poll(() => api.streamed.length).toBe(1);
    expect(api.streamed[0]!.ticket).toMatch(/^vat-detailed-ticket/);
    await expect(page.getByRole('heading', { level: 1, name: 'Rana Haddad · Studio' })).toBeVisible();
  });

  await step('A client the desk does not offer it for has only the two files', async () => {
    const plain = new ClientBooksApi();
    await plain.open(page, `/client-books/${STUDIO}`);
    await page.getByRole('button', { name: 'Download' }).click();
    await expect(page.getByRole('button', { name: 'Excel report' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Detailed VAT report (PCN874)' })).toHaveCount(0);
  });
});

/**
 * MUT-2002 (MUT-1425 R2, wireframe B): the Invites tab and Invite a client over MUT-2001's routes
 * (qa/support/requestsStub.ts). The approval gate and the limits' rules are server tests.
 */
const requestsDesk = (stub: RequestsStub) => new ClientBooksApi({ clients: [], customers: [], features: ['accountant_requests'], requests: stub });

test('An approved accountant invites any address, sees where it went, and takes a typo back', { tag: '@portal.client-books.request-existing-client' }, async ({ page, step }) => {
  const stub = new RequestsStub();
  const api = requestsDesk(stub);

  await step('Open Client books: Invite a client sits beside Add client', async () => {
    await api.open(page, '/client-books');
    await expect(page.getByRole('button', { name: 'Add client' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Invite a client' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Invite a client' });
    await expect(dialog.getByLabel('Email')).toBeVisible();
    await expect(dialog.getByLabel('Message (optional)')).toBeVisible();
  });

  await step('Type an address and a note and press Send: the pane says where it went', async () => {
    const dialog = page.getByRole('dialog', { name: 'Invite a client' });
    await dialog.getByLabel('Email').fill('amal@example.ps');
    await dialog.getByLabel('Message (optional)').fill('Hello Amal');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.getByRole('heading', { name: /Sent to/ })).toContainText('amal@example.ps');
    expect(stub.sent).toEqual([{ email: 'amal@example.ps', note: 'Hello Amal' }]);
  });

  await step('Press Cancel invite on the pane: the invite is cancelled and the drawer closes', async () => {
    await page.getByRole('dialog', { name: 'Invite a client' }).getByRole('button', { name: 'Cancel invite' }).click();
    await expect(page.getByRole('dialog', { name: 'Invite a client' })).toHaveCount(0);
    expect(stub.invites[0]!.status).toBe('cancelled');
  });

  await step('Send again while the limit is reached: a banner names when to try again and the address stays', async () => {
    stub.limitAfter = 1;
    await page.getByRole('button', { name: 'Invite a client' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Invite a client' });
    await dialog.getByLabel('Email').fill('sami@example.ps');
    await dialog.getByRole('button', { name: 'Send' }).click();
    await expect(dialog.getByRole('alert')).toContainText('Try again after');
    await expect(dialog.getByLabel('Email')).toHaveValue('sami@example.ps');
  });
});

test('The Invites tab shows both directions, filters them, and answers or cancels from the row', { tag: '@portal.client-books.invites-list' }, async ({ page, step }) => {
  const waiting = inviteRow({ direction: 'incoming', name: 'Noa Levi', email: 'noa@studio.il', profileNames: ['Noa Studio'] }, 2);
  const sent = inviteRow({ name: 'hiba@example.ps', email: 'hiba@example.ps' }, 1);
  const expired = inviteRow({ name: 'sami@example.ps', email: 'sami@example.ps', status: 'expired' }, 20);
  const stub = new RequestsStub({ invites: [waiting, sent, expired] });
  const api = requestsDesk(stub);
  const table = () => page.getByRole('table', { name: 'Invites' });
  const rowOf = (text: string) => table().getByRole('row').filter({ hasText: text });

  await step('Open Client books › Invites: the tab counts what waits and one table lists both directions, the invite to answer first', async () => {
    await api.open(page, '/client-books?view=invites');
    await expect(page.getByRole('tab', { name: /Invites/ })).toContainText('Invites · 2');
    await expect(table().getByRole('row').nth(1)).toContainText('Noa Levi');
    await expect(table()).toContainText('hiba@example.ps');
  });

  await step('Choose For you, then All', async () => {
    await page.getByRole('button', { name: /For you/ }).click();
    await expect(table().getByRole('row')).toHaveCount(2);
    await page.getByRole('button', { name: /^All/ }).click();
    await expect(table().getByRole('row')).toHaveCount(4);
  });

  await step('Press Accept on the invite that waits: its row reads Accepted', async () => {
    await rowOf('Noa Levi').getByRole('button', { name: /Accept/ }).click();
    await expect(rowOf('Noa Levi')).toContainText('Accepted');
  });

  await step('Press Cancel invite on the request that was sent: it leaves the list', async () => {
    await rowOf('hiba@example.ps').getByRole('button', { name: /Cancel invite/ }).click();
    await expect(rowOf('hiba@example.ps')).toHaveCount(0);
  });

  await step('Press Send again on the expired one: it reads Pending', async () => {
    await rowOf('sami@example.ps').getByRole('button', { name: /Send again/ }).click();
    await expect(rowOf('sami@example.ps')).toContainText('Pending');
  });
});

test('A client’s book shows Without receipt totals and categories, never the rows', { tag: '@portal.client-books.without-receipt' }, async ({ page, step }) => {
  // The id the stub's category read answers as «Rent».
  const rentCategory = 'c0000001-0000-4000-8000-000000000000';
  const client: StubClient = {
    ...RANA,
    needsReceiptCount: 2,
    withoutReceipt: [
      { currency: 'ILS', total: '400.00', count: 3, categories: [{ categoryId: rentCategory, totalMinor: '30000', count: 2, share: 75 }, { categoryId: null, totalMinor: '10000', count: 1, share: 25 }] },
      { currency: 'USD', total: '50.00', count: 1, categories: [{ categoryId: null, totalMinor: '5000', count: 1, share: 100 }] },
    ],
  };
  const api = new ClientBooksApi({ clients: [client] });
  const section = page.getByTestId('client-without-receipt');

  await step('As an accountant, open a client’s book whose owner marked expenses No receipt', async () => {
    await api.open(page, `/client-books/${STUDIO}`);
  });
  await step('The side shows Needs receipt with its count', async () => {
    await expect(section.getByText('Needs receipt · 2')).toBeVisible();
  });
  await step('Without receipt shows each currency’s total and its category bars with %, and no expense row', async () => {
    await expect(section.getByRole('heading', { name: 'Without receipt' })).toBeVisible();
    await expect(section).toContainText('400.00');
    await expect(section).toContainText('50.00');
    await expect(section).toContainText('Rent');
    await expect(section).toContainText('75%');
    await expect(section).toContainText('25%');
    await expect(section).toContainText('100%');
    await expect(section.getByRole('table')).toHaveCount(0);
    await expect(section.getByRole('button')).toHaveCount(0);
    expect(api.calls('GET', '/v1/expenses/without-receipt')).toHaveLength(0);
  });
});

test("The desk's search also finds the clients' documents", { tag: '@portal.client-books.document-search' }, async ({ page, step }) => {
  const DOC = '99999999-0000-4000-8000-9999999999d1';
  const document = { profileId: STUDIO, clientName: 'Studio', documentId: DOC, docType: 'TAX_INVOICE', number: 1042, displayNumber: '1042', documentDate: '2026-10-05', customerName: 'Haddad Bakery', total: '1170.00', currency: 'ILS', state: 'PAID', dueDate: null };
  const matchOf: Record<string, string> = { Haddad: 'customer', '1042': 'number', '1170': 'total' };
  const asked: URLSearchParams[] = [];
  const api = new ClientBooksApi({
    clients: [STUDIO_BOOK, CAFE_CLIENT],
    features: ['client_identity'],
    office: { role: 'BOOKKEEPER', members: TEAM, managers: { [STUDIO]: '99999999-9999-4999-8999-999999999999', [CAFE_BOOK]: OMAR } },
    extend: (method, path, url) => {
      if (method !== 'GET' || path !== '/v1/clients/documents') return null;
      asked.push(url.searchParams);
      const matched = matchOf[url.searchParams.get('q') ?? ''];
      return { status: 200, contentType: 'application/json', body: JSON.stringify({ items: matched ? [{ ...document, matched }] : [], more: false }) };
    },
  });
  const box = page.getByRole('combobox');
  const results = page.getByTestId('desk-search-results');

  await step("Search a customer's name on Client books", async () => {
    await api.open(page, '/client-books');
    await box.fill('Haddad');
    await expect(results.getByRole('group', { name: 'Documents' }).getByRole('option')).toContainText('Haddad Bakery · Studio');
  });

  await step('Search a document number, then a total', async () => {
    await box.fill('1042');
    await expect(results.locator('mark')).toContainText('1042');
    await box.fill('1170');
    await expect(results.locator('mark')).toContainText('1,170');
  });

  await step('Open a document with the arrows and Enter, then go back', async () => {
    await box.press('ArrowDown');
    await box.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/client-books/${STUDIO}\\?.*invoice=${DOC}`));
    await page.goBack();
    await expect(box).toHaveValue('1170');
    await expect(results).toHaveCount(0);
  });

  await step('Search something no document matches', async () => {
    await box.fill('nothing here');
    await expect(results.getByText('No documents')).toBeVisible();
  });

  await step('As office staff on My clients, search', async () => {
    expect(asked.every((q) => q.get('mine') === 'true')).toBe(true);
  });
});

test('Office staff who only submit expenses open a profile, not the desk', { tag: '@portal.client-books.office-submitter-no-desk' }, async ({ page, step }) => {
  const api = new ClientBooksApi({ clients: [], features: ['portal_nav'], roles: { business: false, accountant: false }, office: { role: 'SUBMITTER', members: TEAM, managers: {} } });
  await step('Open the portal', async () => {
    await api.open(page, '/');
    await expect(page).toHaveURL(/\/p\/[^/]+\/expenses/);
  });
  await step('The desk’s address leads back to a profile', async () => {
    await page.goto('/client-books');
    await expect(page).toHaveURL(/\/p\/[^/]+\/expenses/);
  });
  await step('Open their Personal profile from the profile switcher', async () => {
    await page.locator('#hp-profile-chip').click();
    await page.getByRole('dialog').getByRole('button', { name: /Sami Khoury/ }).first().click();
    // Switching keeps the page, so the profile in the address is what changes
    await expect(page).toHaveURL(new RegExp(`/p/${OFFICE_A}(/|$)`));
  });
});
