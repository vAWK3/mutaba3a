import type { Page } from '@playwright/test';
import { test, expect } from '../../support/qa';
import { OFFICE_A, customer, office } from '../../support/portal';
import { FakeApi, uid } from '../../support/portalApi';

/**
 * MUT-1975 (ADR-627, option A, approved 2026-12-14): a quote in the portal. Quote is one more type in the issue drawer;
 * Issue from quote opens the same drawer from convert-start; the quote's page lists its issued documents. The fake API plays the
 * server's quote rules (shares, the start lines, amended, returned shares, the Starter cap that never counts a quote).
 * Written with the build, not run yet: the next QA step runs them.
 */
const C1 = customer(0).id;
const QUOTE = uid(0xd0, 500);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const documents = `/p/${OFFICE_A}/owed?view=documents`;
const quotePage = `/p/${OFFICE_A}/documents/issued/${QUOTE}`;

const world = (options: { seeded?: boolean; starterAt?: number } = {}) =>
  new FakeApi({
    profiles: [office(OFFICE_A, 'Nour Studio')],
    invoicing: 'ready',
    clients: 1,
    clientNames: ['Al-Nour Development'],
    extraFeatures: ['quotes'],
    documentFeatures: { actions: true },
    ...(options.starterAt !== undefined ? { starter: { documents: options.starterAt } } : {}),
    issuedDocs: options.seeded === false ? {} : { [OFFICE_A]: [{ docType: 'QUOTE', number: 7, customerId: C1, customerName: 'Al-Nour Development', gross: '0.00', documentDate: daysAgo(4), lines: [{ description: 'Brand identity', unitPrice: '4000.00' }, { description: 'Five-page website', unitPrice: '6500.00' }] }] },
  });

const issued = (api: FakeApi) => api.log.filter((l) => l.method === 'POST' && l.path === '/v1/issued-documents').map((l) => l.body as Record<string, unknown>);

// MUT-2217: after issuing, newly typed lines are offered for the price list; these flows are about the document, so Not now.
test.beforeEach(async ({ page }) => {
  await page.addLocatorHandler(page.getByTestId('save-for-next-skip'), (skip) => skip.click());
});

/** MUT-1590: Issue from quote, in the quote page's Actions menu while its main button is Send. */
async function chooseFromQuote(page: Page) {
  await page.getByRole('button', { name: 'Actions' }).click();
  await page.getByRole('menuitem', { name: 'Issue from quote' }).click();
}

test('Issue a quote with two lines, valid for 30 days', { tag: '@portal.issuing.quote-issue' }, async ({ page, step }) => {
  const api = world({ seeded: false });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open Income › Documents and choose Issue a document', async () => {
    await api.open(page, documents);
    await page.getByTestId('issue-open').click();
    await expect(drawer).toBeVisible();
  });

  await step('Choose Quote and the client, add two lines (4,000 and 6,500) and keep Valid until', async () => {
    await drawer.getByRole('radio', { name: 'Quote' }).click();
    await expect(drawer.getByText('Not a tax document.')).toHaveCount(0);
    await expect(drawer.getByLabel('Valid until')).toBeVisible();
    await expect(drawer.getByLabel('Due date')).toHaveCount(0);
    await drawer.getByLabel('Client').fill('Al-Nour');
    await drawer.getByRole('option', { name: /Al-Nour Development/ }).click();
    await drawer.getByLabel('Description').fill('Brand identity');
    await drawer.getByRole('textbox', { name: 'Price' }).fill('4000');
    await drawer.getByRole('button', { name: '+ Add a line' }).click();
    await drawer.getByLabel('Description').nth(1).fill('Five-page website');
    await drawer.getByRole('textbox', { name: 'Price' }).nth(1).fill('6500');
    await expect(drawer.getByTestId('issue-usage')).toHaveCount(0);
  });

  await step('Choose Issue the quote', async () => {
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Quote QT-0001');
    const sent = issued(api).at(-1)!;
    expect(sent).toMatchObject({ docType: 'QUOTE', customerId: C1 });
    expect(sent.validUntil).toBe(new Date(Date.parse(`${String(sent.documentDate)}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10));
    await expect(page.getByTestId('issued-status-line')).toContainText('Until');
    await expect(page.getByTestId('issued-main-action')).toHaveText('Send');
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Issue from quote' })).toBeVisible();
    await page.keyboard.press('Escape');
    expect(api.log.some((l) => l.method === 'POST' && l.path.startsWith('/v1/receivables'))).toBe(false);
  });
});

test('On Starter at 3 of 3, quotes are still issued and never counted', { tag: '@portal.issuing.quote-unlimited-starter' }, async ({ page, step }) => {
  const api = world({ seeded: false, starterAt: 3 });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });
  const issueQuote = async (what: string) => {
    await page.getByTestId('issue-open').click();
    await drawer.getByRole('radio', { name: 'Quote' }).click();
    await expect(drawer.getByTestId('plan-limit-notice')).toHaveCount(0);
    await drawer.getByLabel('Client').fill('Al-Nour');
    await drawer.getByRole('option', { name: /Al-Nour Development/ }).click();
    await drawer.getByLabel('Description').fill(what);
    await drawer.getByRole('textbox', { name: 'Price' }).fill('1000');
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-doc-title')).toContainText('Quote QT-');
  };

  await step('On a Starter profile with 3 documents this month, open Issue a document', async () => {
    await api.open(page, documents);
    await page.getByTestId('issue-open').click();
    await expect(drawer.getByTestId('plan-limit-notice')).toBeVisible();
    await drawer.getByRole('button', { name: 'Close' }).first().click();
  });

  await step('Choose Quote, the client and a line, then Issue the quote', async () => {
    await api.open(page, documents);
    await issueQuote('Logo');
  });

  await step('Issue a second quote the same way', async () => {
    await api.open(page, documents);
    await issueQuote('Website');
    expect(issued(api).filter((b) => b.docType === 'QUOTE')).toHaveLength(2);
    await api.open(page, documents);
    await page.getByTestId('issue-open').click();
    await drawer.getByRole('radio', { name: 'Tax invoice', exact: true }).click();
    await expect(drawer.getByTestId('plan-limit-notice')).toContainText('3');
  });
});

test('Issue a whole quote as a tax invoice, as quoted', { tag: '@portal.issuing.quote-convert-full' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open quote QT-0007 and choose Issue from quote', async () => {
    await api.open(page, quotePage);
    await chooseFromQuote(page);
    await expect(drawer.getByTestId('issue-quote-source')).toContainText('Issued from quote QT-0007');
    await expect(drawer.getByLabel('Description').first()).toHaveValue('Brand identity');
    await expect(drawer.getByTestId('issue-quote-remaining-after')).toContainText('₪0.00');
    await expect(drawer.getByLabel('Client')).toBeDisabled();
  });

  await step('Keep All and Tax invoice, then Issue the tax invoice', async () => {
    await expect(drawer.getByTestId('issue-quote-why')).toHaveCount(0);
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-from-quote')).toContainText('Issued from quote QT-0007');
    expect(issued(api).at(-1)).toMatchObject({ docType: 'TAX_INVOICE', fromQuote: { share: { mode: 'FULL' } } });
    await page.getByTestId('issued-from-quote').getByRole('link').click();
    await expect(page.getByTestId('issued-status')).toHaveText('Issued');
    await expect(page.getByTestId('quote-conversions')).toContainText('100% · As quoted');
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'View the PDF' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Issue from quote' })).toHaveCount(0);
    await page.keyboard.press('Escape');
  });
});

test('Issue 50% as a payment request, then the rest as a tax invoice', { tag: '@portal.issuing.quote-convert-partial' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open quote QT-0007, choose Issue from quote, Payment request, Percent 50, and Issue the payment request', async () => {
    await api.open(page, quotePage);
    await chooseFromQuote(page);
    await drawer.getByRole('radio', { name: 'Transaction invoice' }).click();
    await drawer.getByRole('radio', { name: 'Percent' }).click();
    await drawer.getByTestId('issue-quote-share-value').fill('50');
    await expect(drawer.getByLabel('Description')).toHaveValue('50% of quote QT-0007');
    await expect(drawer.getByTestId('issue-quote-remaining-after')).toContainText('₪6,195.00');
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-from-quote')).toContainText('Issued from quote QT-0007 · 50%');
    await page.getByTestId('issued-from-quote').getByRole('link').click();
    await expect(page.getByTestId('issued-status')).toHaveText('50% issued');
    await expect(page.getByTestId('issued-quote-remaining')).toContainText('₪6,195.00');
  });

  await step('Open the quote again, choose Issue from quote, keep All and Tax invoice, and Issue the tax invoice', async () => {
    await chooseFromQuote(page);
    await expect(drawer.getByLabel('Description')).toHaveValue('Remaining balance of quote QT-0007');
    await drawer.getByTestId('issue-submit').click();
    await page.getByTestId('issued-from-quote').getByRole('link').click();
    await expect(page.getByTestId('issued-status')).toHaveText('Issued');
    await expect(page.getByTestId('quote-conversions').getByRole('button')).toHaveCount(2);
  });
});

test('A lowered price asks why; Negotiated and a note are kept on the issued document', { tag: '@portal.issuing.quote-convert-negotiated' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Open quote QT-0007 and choose Issue from quote', async () => {
    await api.open(page, quotePage);
    await chooseFromQuote(page);
    await expect(drawer.getByRole('textbox', { name: 'Price' }).first()).toHaveValue('4000.00');
    await expect(drawer.getByTestId('issue-quote-why')).toHaveCount(0);
  });

  await step('Lower the first line’s price, choose Negotiated and write "Discount for early payment"', async () => {
    await drawer.getByRole('textbox', { name: 'Price' }).first().fill('3600');
    await expect(drawer.getByTestId('issue-quote-why')).toContainText('Why did it change?');
    await drawer.getByTestId('issue-submit').click();
    await expect(drawer.getByText('Choose why it changed.')).toBeVisible();
    expect(issued(api)).toHaveLength(0);
    await drawer.getByRole('radio', { name: 'Negotiated' }).click();
    await drawer.getByLabel('Note (optional)').fill('Discount for early payment');
  });

  await step('Issue the tax invoice and open the quote', async () => {
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-from-quote')).toBeVisible();
    expect(issued(api).at(-1)).toMatchObject({ fromQuote: { outcome: 'NEGOTIATED', note: 'Discount for early payment' } });
    await page.getByTestId('issued-from-quote').getByRole('link').click();
    const conversions = page.getByTestId('quote-conversions');
    await expect(conversions).toContainText('Negotiated');
    await expect(conversions).toContainText('%');
    await expect(conversions).toContainText('Discount for early payment');
    await expect(page.getByTestId('issued-status')).toHaveText('Issued');
  });
});

test('Cancelling a 50% payment request returns its share to the quote', { tag: '@portal.issuing.quote-share-returned' }, async ({ page, step }) => {
  const api = world();
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('Issue 50% of quote QT-0007 into a payment request', async () => {
    await api.open(page, quotePage);
    await chooseFromQuote(page);
    await drawer.getByRole('radio', { name: 'Transaction invoice' }).click();
    await drawer.getByRole('radio', { name: 'Percent' }).click();
    await drawer.getByTestId('issue-quote-share-value').fill('50');
    await expect(drawer.getByLabel('Description')).toHaveValue('50% of quote QT-0007');
    await drawer.getByTestId('issue-submit').click();
    await expect(page.getByTestId('issued-from-quote')).toBeVisible();
  });

  await step('Cancel the payment request, then open the quote', async () => {
    await page.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: 'Cancel transaction invoice…' }).click();
    await page.getByTestId('payment-request-cancel-confirm').click();
    await expect(page.getByTestId('payment-request-cancel-panel')).toHaveCount(0);
    await page.getByTestId('issued-from-quote').getByRole('link').click();
    const row = page.getByTestId('quote-conversions').getByRole('button');
    await expect(row).toHaveClass(/hp-quote-conversion--returned/);
    await expect(row).toContainText('Returned');
    await expect(page.getByTestId('issued-status-line')).toContainText('Until');
    await expect(page.getByTestId('issued-main-action')).toHaveText('Send');
    await page.getByRole('button', { name: 'Actions' }).click();
    await expect(page.getByRole('menuitem', { name: 'Issue from quote' })).toBeVisible();
    await page.keyboard.press('Escape');
  });
});

test('On Starter at 3 of 3, issuing from a quote meets the usual cap notice and leaves the quote as it was', { tag: '@portal.issuing.quote-starter-cap-convert' }, async ({ page, step }) => {
  const api = world({ starterAt: 3 });
  const drawer = page.getByRole('dialog', { name: 'Issue a document' });

  await step('On a Starter profile with 3 documents this month, open quote QT-0007 and choose Issue from quote', async () => {
    await api.open(page, quotePage);
    await chooseFromQuote(page);
    await expect(drawer.getByTestId('plan-limit-notice')).toBeVisible();
    await expect(drawer.getByTestId('issue-submit')).toHaveCount(0);
    expect(issued(api)).toHaveLength(0);
    await drawer.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByTestId('issued-status-line')).toContainText('Until');
    await expect(page.getByTestId('quote-conversions')).toHaveCount(0);
  });
});
