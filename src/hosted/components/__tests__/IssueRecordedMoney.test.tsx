import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2829 (ADR-828): what is asked after Issue, on an owed tax invoice's page, and Undo. */
vi.mock('../PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));
const INV = '9c000000-0000-4000-8000-000000000001';
const CLIENT = 'c1111111-1111-4111-8111-111111111111';
const PAY = 'a1111111-1111-4111-8111-111111111111';
const OWN = profile({ id: ORG_A, writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: false } });
const invoice = (o: Record<string, unknown> = {}) => ({
  id: INV, docType: 'TAX_INVOICE', number: 12, displayNumber: '12', documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'ILS', customerId: CLIENT, customer: { name: 'Acme' },
  lines: [{ description: 'Design', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', discount: '0.00', pricesIncludeVat: true, vatExempt: false }], gross: '500.00', subtotal: '500.00', vat: '0.00', net: '500.00', discount: '0.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true, settled: '0.00', settlement: 'OPEN', outstanding: '500.00', dueDate: '2026-12-05', overdue: false,
  delivery: { state: 'NOT_SENT', at: null, channel: null, to: null }, ...o,
});
const payment = (samePayment: string, o: Record<string, unknown> = {}) => ({ id: PAY, version: 3, number: 'PAY-7', amount: '500.00', unapplied: '500.00', currency: 'ILS', receivedOn: '2026-11-10', method: 'BANK', receipt: samePayment === 'PUT_ON_INVOICE' ? { documentId: 'r1', number: 4 } : null, samePayment, ...o });
const NOTHING = { payments: [], invoices: [], onInvoice: [] };
const OWED = { documentId: INV, number: 12, documentDate: '2026-11-05', dueDate: '2026-12-05', outstanding: '500.00', currency: 'ILS' };

/** The drawer from the page's Similar button: an invoice-receipt of 500 for the client, on its own. */
function portal(recorded: (query: URLSearchParams) => object, routes: Record<string, Handler> = {}, doc = invoice({ docType: 'TAX_INVOICE_RECEIPT', settled: '500.00', settlement: 'PAID', outstanding: '0.00' })) {
  const m = me([OWN]);
  m.user.features = [...m.user.features, 'invoicing'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ steps: {}, missing: [], canIssue: true, introSeen: true, country: 'IL' }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '516123452', dealerType: 'LICENSED', pricesIncludeVat: true, defaultLanguage: 'en', paymentTermsDays: 30, version: 1 }),
    'GET /v1/customers': () => ok({ items: [{ id: CLIENT, name: 'Acme', version: 1 }], nextCursor: null }),
    [`GET /v1/customers/${CLIENT}`]: () => ok({ id: CLIENT, name: 'Acme', version: 1 }),
    [`GET /v1/issued-documents/${INV}`]: () => ok(doc),
    'GET /v1/issuing/recorded-money': (r) => ok(recorded(r.url.searchParams)),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], gross: '500.00', subtotal: '500.00', discount: '0.00', net: '423.73', vat: '76.27', vatRateBasisPoints: 1800, vatTreatment: 'STANDARD', allocation: null, allocationSkipped: null, fx: null }),
    'POST /v1/issued-documents': (r) => ok({ ...invoice(), id: 'new', ...(r.body as object), allocationSource: null }, 201),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/documents/issued/${INV}`), api };
}
type Api = ReturnType<typeof portal>['api'];
const bodies = (api: Api, path: string) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname === path).map((c) => c.body as Record<string, unknown>);
const issue = async (user: ReturnType<typeof portal>['user']) => {
  await user.click(await screen.findByRole('button', { name: /similar/i }));
  const drawer = within(await screen.findByRole('dialog'));
  await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
  await user.click(drawer.getByTestId('issue-submit'));
  return drawer;
};

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('an invoice-receipt beside an owed tax invoice (MUT-2829)', () => {
  it('"This invoice" issues the receipt that pays it, not a second tax document', async () => {
    const { user, api } = portal((q) => (q.get('documentId') ? NOTHING : { ...NOTHING, invoices: [OWED] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('heading', { name: 'Is this payment for this invoice?' })).toHaveFocus();
    expect(drawer.getByTestId('owed-invoice-row')).toHaveTextContent('Tax invoice 12');
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
    await user.click(drawer.getByRole('button', { name: 'This invoice' }));
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    expect(bodies(api, '/v1/issued-documents')[0]).toMatchObject({ docType: 'RECEIPT', appliesToDocumentId: INV, lines: [{ description: 'Payment for Tax invoice 12', unitPrice: '500.00', pricesIncludeVat: true }] });
  });

  it('"Something else" issues what the person chose, asking once', async () => {
    const { user, api } = portal(() => ({ ...NOTHING, invoices: [OWED, { ...OWED, documentId: 'i2', number: 13 }] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('heading', { name: 'Is this payment for one of these invoices?' })).toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Something else' }));
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    expect(bodies(api, '/v1/issued-documents')[0]).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT' });
    expect(bodies(api, '/v1/issued-documents')[0]).not.toHaveProperty('appliesToDocumentId');
  });

  it('then asks about a payment that has its receipt: "Same payment" issues nothing, and Undo takes it off', async () => {
    const { user, api } = portal((q) => (q.get('documentId') ? { ...NOTHING, payments: [payment('PUT_ON_INVOICE')] } : { ...NOTHING, invoices: [OWED] }), {
      [`POST /v1/issued-documents/${INV}/recorded-payment`]: () => ok(invoice({ settled: '500.00' })),
      [`DELETE /v1/issued-documents/${INV}/recorded-payment/${PAY}`]: () => ok(invoice()),
    });
    const drawer = await issue(user);
    await user.click(await drawer.findByRole('button', { name: 'This invoice' }));
    expect(await drawer.findByRole('heading', { name: 'Already recorded?' })).toHaveFocus();
    await user.click(drawer.getByRole('button', { name: 'Same payment' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies(api, `/v1/issued-documents/${INV}/recorded-payment`)).toEqual([{ paymentId: PAY, version: 3 }]);
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'DELETE' && c.url.pathname.endsWith(`/recorded-payment/${PAY}`))).toBe(true));
  });

  it('a payment with no receipt yet gives the document its money; "Different payment" records another', async () => {
    const { user, api } = portal(() => ({ ...NOTHING, payments: [payment('ISSUE_FROM_PAYMENT')] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('button', { name: 'Different payment' })).toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Same payment' }));
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    expect(bodies(api, '/v1/issued-documents')[0]).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'received', id: PAY } });
    expect(bodies(api, '/v1/issued-documents')[0]).not.toHaveProperty('payment');
  });

  it('issues as before with nothing to ask, and when it can’t ask', async () => {
    const quiet = portal(() => NOTHING);
    await issue(quiet.user);
    await waitFor(() => expect(bodies(quiet.api, '/v1/issued-documents')).toHaveLength(1));
    quiet.unmount();
    const failing = portal(() => NOTHING, { 'GET /v1/issuing/recorded-money': () => fail(503, 'UNAVAILABLE') });
    await issue(failing.user);
    await waitFor(() => expect(bodies(failing.api, '/v1/issued-documents')).toHaveLength(1));
  });

  it('a refused "Same payment" says why and asks again on the next press', async () => {
    const { user, api } = portal((q) => (q.get('documentId') ? { ...NOTHING, payments: [payment('PUT_ON_INVOICE')] } : { ...NOTHING, invoices: [OWED] }), {
      [`POST /v1/issued-documents/${INV}/recorded-payment`]: () => fail(409, 'PERIOD_CLOSED', { month: '2026-10' }),
    });
    const drawer = await issue(user);
    await user.click(await drawer.findByRole('button', { name: 'This invoice' }));
    await user.click(await drawer.findByRole('button', { name: 'Same payment' }));
    expect(await screen.findByText(/October 2026/)).toBeInTheDocument();
    expect(drawer.queryByTestId('recorded-payment-question')).toBeNull();
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
  });
});

describe('the invoice page (MUT-2829)', () => {
  it('lists a payment "Same payment" put on it, with Undo; an unpaid invoice asks nothing', async () => {
    const on = portal(() => ({ ...NOTHING, onInvoice: [{ paymentId: PAY, number: 'PAY-7', amount: '500.00', currency: 'ILS', receivedOn: '2026-11-10' }] }), { [`DELETE /v1/issued-documents/${INV}/recorded-payment/${PAY}`]: () => ok(invoice()) }, invoice({ settled: '500.00', outstanding: '0.00', settlement: 'PAID' }));
    const list = within(await screen.findByTestId('payments-on-invoice'));
    await on.user.click(list.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(on.api.calls.some((c) => c.method === 'DELETE')).toBe(true));
    on.unmount();
    const unpaid = portal(() => NOTHING, {}, invoice());
    expect(await screen.findByTestId('issued-doc-title')).toBeInTheDocument();
    expect(unpaid.api.calls.some((c) => c.url.pathname === '/v1/issuing/recorded-money')).toBe(false);
  });
});
