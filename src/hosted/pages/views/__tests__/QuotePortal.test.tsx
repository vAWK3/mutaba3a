import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} data-testid="pdf-pages" /> }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-1975 (ADR-627, option A): the quote in the portal: its page (state, remaining, conversions, Cancel), Convert in the
 * issue drawer from convert-start (targets from the rules, How much, editable lines, Why did it change?), a converted
 * document's Issued from quote, and issuing a quote (Valid until +30, Not a tax document, no meter).
 */
const QUOTE = '9c000000-0000-4000-8000-000000000007';
const PR = '9c000000-0000-4000-8000-000000000013';
const CLIENT = 'c1111111-1111-4111-8111-111111111111';
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, issuesInvoicesElsewhere: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
const meWith = (features: string[]) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', 'document_actions', ...features] } }))(me([OWN]));
const SETUP = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const rulesWith = (issues: string[], quoteTargets: string[]) => ({
  country: 'IL',
  live: true,
  rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' },
    languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true },
    documentTypes: [
      { type: 'TAX_INVOICE', vatBearing: true, takesPayment: false, hasDueDate: true, hasValidUntil: false, needsCustomer: true },
      { type: 'QUOTE', vatBearing: true, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true },
    ],
    dealerTypes: [{ value: 'LICENSED', labelKey: 'IL.LICENSED', issues, exemptFromVat: false, defaultType: 'TAX_INVOICE', entryTypes: { owed: [], received: [] }, quoteTargets }],
    clearance: null,
    vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
});
const RULES = rulesWith(['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'QUOTE'], ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT']);

type Conversion = Record<string, unknown>;
const conversion = (o: Conversion = {}): Conversion => ({ documentId: PR, docType: 'PAYMENT_REQUEST', number: 13, displayNumber: 'PR-0013', mode: 'PERCENT', percent: '50', covers: '6195.00', issued: '6195.00', amended: false, outcome: 'AS_QUOTED', note: null, live: true, at: '2026-12-14T16:40:00Z', ...o });
const quoteDoc = (facts: Record<string, unknown> = {}, o: Record<string, unknown> = {}) => ({
  id: QUOTE, docType: 'QUOTE', number: 7, displayNumber: 'QT-0007', documentDate: '2026-12-10', issuedAt: '2026-12-10T10:00:00Z', currency: 'ILS',
  customer: { name: 'Al-Nour Development' }, customerId: CLIENT, lines: [{ index: 0, description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00', discount: '0.00', net: '4000.00', pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '720.00' }],
  gross: '12390.00', subtotal: '10500.00', vat: '1890.00', net: '10500.00', discount: '0.00', pricesIncludeVat: false,
  receivableId: null, allocationNumber: null, paymentRequest: null, settled: null, settlement: null, outstanding: null, dueDate: null, overdue: false,
  delivery: { state: 'SHARED', at: '2026-12-10T14:40:00Z', channel: 'SHARE', to: null }, validUntil: '2027-01-09', fromQuote: null,
  quote: { status: 'OPEN', expired: false, validUntil: '2027-01-09', quoted: '12390.00', converted: '0.00', remaining: '12390.00', conversions: [], cancellation: null, ...facts },
  ...o,
});
const START = { lines: [{ description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00', discount: '0.00', pricesIncludeVat: false, vatExempt: false }], discount: '0.00', pricesIncludeVat: false };
const SHARE_START = { lines: [{ description: '50% of quote QT-0007', kind: 'SERVICE', quantity: '1', unitPrice: '6195.00', discount: '0.00', pricesIncludeVat: true, vatExempt: false }], discount: '0.00', pricesIncludeVat: true };

function portal(doc: Record<string, unknown>, extra: Record<string, Handler> = {}, features: string[] = ['quotes']) {
  const previews: Array<Record<string, unknown>> = [];
  const issued: Array<Record<string, unknown>> = [];
  const starts: URLSearchParams[] = [];
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(meWith(features)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/rules': () => ok(RULES),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: [{ id: CLIENT, name: 'Al-Nour Development', version: 1, country: 'IL', taxId: '516000000', kind: 'BUSINESS', vatTreatment: null }], nextCursor: null }),
    [`GET /v1/customers/${CLIENT}`]: () => ok({ id: CLIENT, name: 'Al-Nour Development', version: 1, country: 'IL', taxId: '516000000', kind: 'BUSINESS', vatTreatment: null }),
    [`GET /v1/issued-documents/${QUOTE}`]: () => ok(doc),
    [`GET /v1/issued-documents/${QUOTE}/convert-start`]: (r) => {
      starts.push(r.url.searchParams);
      return ok(r.url.searchParams.get('mode') === 'FULL' ? { covers: '12390.00', remainingAfter: '0.00', start: START } : { covers: '6195.00', remainingAfter: '6195.00', start: SHARE_START });
    },
    'POST /v1/issued-documents/preview': (r) => {
      const body = r.body as { lines: Array<{ unitPrice: string }>; fromQuote?: unknown; docType: string };
      previews.push(body as never);
      const amended = !!body.fromQuote && body.lines[0]!.unitPrice !== '4000.00' && body.lines[0]!.unitPrice !== '6195.00';
      return ok({ lines: [{ net: '1.00', vat: '0.00', gross: '1.00' }], net: '1.00', vat: '0.00', gross: '1.00', vatRateBasisPoints: 1800, fx: null, vatTreatment: 'STANDARD', allocation: null, creditNote: null, warnings: [], validUntil: null, fromQuote: body.fromQuote ? { covers: '12390.00', remainingAfter: '0.00', amended, deltaPercent: amended ? '-3.2' : '0.0' } : null });
    },
    'POST /v1/issued-documents': (r) => {
      issued.push(r.body as never);
      return ok({ ...quoteDoc(), id: PR, docType: (r.body as { docType: string }).docType, documentDate: (r.body as { documentDate: string }).documentDate, displayNumber: '1048', quote: null, validUntil: (r.body as { validUntil?: string }).validUntil ?? null, fromQuote: null });
    },
    [`GET /v1/issued-documents/${PR}`]: () => ok({ ...quoteDoc(), id: PR, docType: 'TAX_INVOICE', displayNumber: '1048', quote: null, validUntil: null, settlement: 'OPEN', outstanding: '12390.00', fromQuote: { id: QUOTE, number: 7, displayNumber: 'QT-0007', mode: 'PERCENT', percent: '50', covers: '6195.00', outcome: 'AS_QUOTED', note: null } }),
    ...extra,
  };
  stubApi(routes);
  return { ...renderPortal(`/p/${ORG_A}/documents/issued/${QUOTE}`), previews, issued, starts };
}
const openConvert = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByTestId('issued-main-action'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => localStorage.clear());

describe('a quote’s page (MUT-1975)', () => {
  it('open: "Until" in plain words, the valid-until fact, and Convert as the main button', async () => {
    portal(quoteDoc());
    const line = await screen.findByTestId('issued-status-line');
    expect(line).toHaveTextContent(/Until (9 January|January 9)/);
    expect(line.querySelector('.badge')).toBeNull();
    expect(screen.getByTestId('issued-valid-until')).toHaveTextContent('Valid until');
    expect(screen.getByTestId('issued-main-action')).toHaveTextContent('Issue from quote');
  });

  it('partly converted: the chip, what remains, and the conversions with the share, outcome, note; a returned share is struck through', async () => {
    portal(
      quoteDoc({
        status: 'PARTLY_CONVERTED', converted: '6195.00', remaining: '6195.00',
        conversions: [
          conversion({ documentId: 'aa000000-0000-4000-8000-000000000012', number: 12, displayNumber: 'PR-0012', live: false }),
          conversion({ amended: true, outcome: 'NEGOTIATED', issued: '6000.00', note: 'Discount for early payment' }),
        ],
      }),
    );
    const line = await screen.findByTestId('issued-status-line');
    expect(within(line).getByTestId('issued-status')).toHaveTextContent('50% issued');
    expect(within(line).getByTestId('issued-quote-remaining')).toHaveTextContent('Remaining ₪6,195.00');
    const group = within(screen.getByTestId('quote-conversions'));
    const returned = group.getByRole('button', { name: /PR-0012/ });
    expect(returned).toHaveClass('hp-quote-conversion--returned');
    expect(returned).toHaveTextContent('Returned');
    const live = group.getByRole('button', { name: /PR-0013/ });
    expect(live).toHaveTextContent('50% · Negotiated · ‎−3%');
    expect(live).toHaveTextContent('Discount for early payment');
    expect(live).toHaveTextContent('₪6,000.00');
  });

  it('converted: Download is the main button and Convert is gone', async () => {
    const { user } = portal(quoteDoc({ status: 'CONVERTED', converted: '12390.00', remaining: '0.00', conversions: [conversion({ mode: 'FULL', percent: null, covers: '12390.00', issued: '12390.00' })] }));
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Download');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const names = within(screen.getByRole('menu')).getAllByRole('menuitem').map((i) => i.textContent);
    expect(names).not.toContain('Issue from quote');
    expect(names).not.toContain('Cancel quote…');
    expect(screen.getByTestId('quote-conversions')).toHaveTextContent('100% · As quoted');
  });

  it('Cancel quote confirms in place and sends the cancel', async () => {
    let cancelled: unknown = null;
    const { user } = portal(quoteDoc(), { [`POST /v1/issued-documents/${QUOTE}/cancel`]: (r) => { cancelled = r.body; return ok(quoteDoc({ status: 'CANCELLED' })); } });
    await screen.findByTestId('issued-main-action');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Cancel quote…' }));
    expect(await screen.findByTestId('quote-cancel-panel')).toHaveTextContent("Quote QT-0007 is cancelled; the rest won't be issued.");
    await user.click(screen.getByTestId('quote-cancel-confirm'));
    await waitFor(() => expect(cancelled).toEqual({ reason: null }));
  });
});

describe('Convert (MUT-1975)', () => {
  it('offers only the rules’ targets, locks the client, starts from the quote’s lines and issues as quoted', async () => {
    const { user, issued, starts } = portal(quoteDoc());
    const drawer = await openConvert(user);
    expect(drawer.getByTestId('issue-quote-source')).toHaveTextContent('Issued from quote QT-0007 · Remaining ₪12,390.00');
    const types = within(drawer.getByRole('radiogroup', { name: 'Document type' })).getAllByRole('radio').map((r) => r.textContent);
    expect(types).toEqual(['Tax invoice', 'Transaction invoice', 'Tax invoice/receipt']);
    await waitFor(() => expect(drawer.getByLabelText('Price')).toHaveValue('4000.00'));
    expect(starts[0]!.get('mode')).toBe('FULL');
    expect(drawer.getByTestId('issue-quote-remaining-after')).toHaveTextContent('Remaining after issue ₪0.00');
    expect(drawer.queryByTestId('issue-quote-why')).toBeNull();
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(issued).toHaveLength(1));
    expect(issued[0]).toMatchObject({ docType: 'TAX_INVOICE', customerId: CLIENT, currency: 'ILS', fromQuote: { id: QUOTE, share: { mode: 'FULL' } } });
    expect(issued[0]!.fromQuote).not.toHaveProperty('outcome');
    expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ from_quote: true, quote_share: 'full', quote_outcome: 'as_quoted', quote_conversion_index: 'first' }));
  });

  it('50% reads the share line from convert-start', async () => {
    const { user, starts } = portal(quoteDoc());
    const drawer = await openConvert(user);
    await waitFor(() => expect(drawer.getByLabelText('Price')).toHaveValue('4000.00'));
    await user.click(drawer.getByRole('radio', { name: 'Percent' }));
    await user.type(drawer.getByTestId('issue-quote-share-value'), '50');
    await waitFor(() => expect(drawer.getByLabelText('Description')).toHaveValue('50% of quote QT-0007'));
    expect(starts.at(-1)!.get('percent')).toBe('50');
    expect(drawer.getByTestId('issue-quote-remaining-after')).toHaveTextContent('₪6,195.00');
  });

  it('a changed price asks why; Issue waits for the outcome, then sends it with the note', async () => {
    const { user, issued } = portal(quoteDoc());
    const drawer = await openConvert(user);
    const price = drawer.getByLabelText('Price');
    await waitFor(() => expect(price).toHaveValue('4000.00'));
    await user.clear(price);
    await user.type(price, '3800');
    expect(await drawer.findByTestId('issue-quote-why')).toHaveTextContent('Why did it change?');
    expect(drawer.getByTestId('issue-line-edited-0')).toBeInTheDocument();
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByText('Choose why it changed.')).toBeInTheDocument();
    expect(issued).toHaveLength(0);
    await user.click(drawer.getByRole('radio', { name: 'Negotiated' }));
    await user.type(drawer.getByLabelText('Note (optional)'), 'Discount for early payment');
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(issued).toHaveLength(1));
    expect(issued[0]!.fromQuote).toEqual({ id: QUOTE, share: { mode: 'FULL' }, outcome: 'NEGOTIATED', note: 'Discount for early payment' });
    const props = trackPortal.mock.calls.find((c) => (c as unknown[])[0] === 'document_issued')![1 as never] as Record<string, unknown>;
    expect(props).toMatchObject({ quote_amended: true, quote_outcome: 'negotiated', quote_delta_pct: -3 });
    expect(JSON.stringify(props)).not.toContain('early payment');
  });

  it('409 QUOTE_CHANGED reads the start again and says so', async () => {
    const { user, starts } = portal(quoteDoc(), { 'POST /v1/issued-documents': () => fail(409, 'CONFLICT', { reason: 'QUOTE_CHANGED' }) });
    const drawer = await openConvert(user);
    await waitFor(() => expect(drawer.getByLabelText('Price')).toHaveValue('4000.00'));
    const before = starts.length;
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('issue-quote-reloaded')).toHaveTextContent('The quote changed. The lines are updated.');
    await waitFor(() => expect(starts.length).toBeGreaterThan(before));
  });

  it('a share over what remains shows under the field, not in the banner', async () => {
    const { user } = portal(quoteDoc(), { [`GET /v1/issued-documents/${QUOTE}/convert-start`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'SHARE_EXCEEDS_REMAINING', remaining: '6195.00' }) });
    const drawer = await openConvert(user);
    expect(await drawer.findByText('More than remains (₪6,195.00).')).toBeInTheDocument();
    expect(drawer.queryByRole('alert')).toBeNull();
  });
});

describe('a document issued from a quote (MUT-1975)', () => {
  it('names its quote and share, and opens it', async () => {
    stubApi({
      'GET /v1/me': () => ok(meWith(['quotes'])),
      ...emptyProfileRoutes(),
      'GET /v1/issuing/setup': () => ok(SETUP),
      'GET /v1/issuer': () => ok(ISSUER),
      [`GET /v1/issued-documents/${PR}`]: () => ok({ ...quoteDoc(), id: PR, docType: 'PAYMENT_REQUEST', displayNumber: 'PR-0013', quote: null, validUntil: null, settlement: 'OPEN', outstanding: '6195.00', fromQuote: { id: QUOTE, number: 7, displayNumber: 'QT-0007', mode: 'PERCENT', percent: '50', covers: '6195.00', outcome: 'AS_QUOTED', note: null } }),
    });
    renderPortal(`/p/${ORG_A}/documents/issued/${PR}`);
    const fact = await screen.findByTestId('issued-from-quote');
    expect(fact).toHaveTextContent('Issued from quote QT-0007 · 50%');
    expect(within(fact).getByRole('link')).toHaveAttribute('href', `/p/${ORG_A}/documents/issued/${QUOTE}`);
  });
});

describe('issuing a quote (MUT-1975)', () => {
  it('Quote is a type while quotes are on: Valid until defaults to +30 days, "Not a tax document", and it is sent', async () => {
    const { user, issued } = portal(quoteDoc({}, { docType: 'QUOTE' }));
    await screen.findByTestId('issued-main-action');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    await user.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Issue a similar document' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    expect(drawer.getByRole('radio', { name: 'Quote' })).toBeChecked();
    expect(drawer.getByTestId('issue-quote-note')).toHaveTextContent('Not a tax document.');
    expect(drawer.getByLabelText('Valid until')).toBeInTheDocument();
    expect(drawer.queryByLabelText('Due date')).toBeNull();
    expect(drawer.queryByTestId('issue-usage')).toBeNull();
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(issued).toHaveLength(1));
    const sent = issued[0] as { docType: string; documentDate: string; validUntil: string };
    expect(sent.docType).toBe('QUOTE');
    expect(sent.validUntil).toBe(new Date(Date.parse(`${sent.documentDate}T00:00:00Z`) + 30 * 86_400_000).toISOString().slice(0, 10));
    expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ doc_type: 'quote', valid_days: 'from_15_to_30' }));
  });
});
