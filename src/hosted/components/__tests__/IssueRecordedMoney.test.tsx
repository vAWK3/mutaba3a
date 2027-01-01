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
/** The question takes no answer for its first half second. */
const answer = async (user: ReturnType<typeof portal>['user'], drawer: ReturnType<typeof within>, name: string) => {
  const button = await drawer.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
};
/** An answer the test gives when it wants to. */
const later = () => {
  let give: (r: Response) => void = () => undefined;
  const answered = new Promise<Response>((resolve) => (give = resolve));
  return { answered, give };
};
const bodies = (api: Api, path: string) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname === path).map((c) => c.body as Record<string, unknown>);
const issue = async (user: ReturnType<typeof portal>['user']) => {
  await user.click(await screen.findByRole('button', { name: /similar/i }));
  const drawer = within(await screen.findByRole('dialog'));
  await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
  await user.click(drawer.getByTestId('issue-submit'));
  return drawer;
};

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('an invoice-receipt beside an owed tax invoice (MUT-2829)', () => {
  it('"This invoice" issues the receipt that pays it, not a second tax document', async () => {
    const { user, api } = portal((q) => (q.get('documentId') ? NOTHING : { ...NOTHING, invoices: [OWED] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('heading', { name: 'Is this payment for this invoice?' })).toHaveFocus();
    expect(drawer.getByTestId('owed-invoice-row')).toHaveTextContent('Tax invoice 12');
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
    await answer(user, drawer, 'This invoice');
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    expect(bodies(api, '/v1/issued-documents')[0]).toMatchObject({ docType: 'RECEIPT', appliesToDocumentId: INV, lines: [{ description: 'Payment for Tax invoice 12', unitPrice: '500.00', pricesIncludeVat: true }] });
  });

  it('"Something else" issues what the person chose, asking once', async () => {
    const { user, api } = portal(() => ({ ...NOTHING, invoices: [OWED, { ...OWED, documentId: 'i2', number: 13 }] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('heading', { name: 'Is this payment for one of these invoices?' })).toBeInTheDocument();
    await answer(user, drawer, 'Something else');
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
    await answer(user, drawer, 'This invoice');
    expect(await drawer.findByRole('heading', { name: 'Already recorded?' })).toHaveFocus();
    await answer(user, drawer, 'Same payment');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(bodies(api, `/v1/issued-documents/${INV}/recorded-payment`)).toEqual([{ paymentId: PAY, version: 3 }]);
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'DELETE' && c.url.pathname.endsWith(`/recorded-payment/${PAY}`))).toBe(true));
  });

  it('"Same payment" answered after the form was closed leaves the one opened since alone', async () => {
    const slow = later();
    const { user, api } = portal((q) => (q.get('documentId') ? { ...NOTHING, payments: [payment('PUT_ON_INVOICE')] } : { ...NOTHING, invoices: [OWED] }), {
      [`POST /v1/issued-documents/${INV}/recorded-payment`]: () => slow.answered as never,
    });
    const drawer = await issue(user);
    await answer(user, drawer, 'This invoice');
    await answer(user, drawer, 'Same payment');
    await waitFor(() => expect(bodies(api, `/v1/issued-documents/${INV}/recorded-payment`)).toHaveLength(1));
    await user.click(drawer.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(await screen.findByRole('button', { name: /similar/i }));
    await screen.findByRole('dialog');
    slow.give(ok(invoice({ settled: '500.00' })));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a payment with no receipt yet gives the document its money; "Different payment" records another', async () => {
    const { user, api } = portal(() => ({ ...NOTHING, payments: [payment('ISSUE_FROM_PAYMENT')] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('button', { name: 'Different payment' })).toBeInTheDocument();
    await answer(user, drawer, 'Same payment');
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
    await answer(user, drawer, 'This invoice');
    await answer(user, drawer, 'Same payment');
    expect(await screen.findByText(/October 2026/)).toBeInTheDocument();
    expect(drawer.queryByTestId('recorded-payment-question')).toBeNull();
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
  });

  it('a second press while it looks, or while it issues, sends nothing more', async () => {
    const looked = later();
    const sent = later();
    const { user, api } = portal(() => NOTHING, { 'GET /v1/issuing/recorded-money': () => looked.answered, 'POST /v1/issued-documents': () => sent.answered });
    const drawer = await issue(user);
    await user.click(drawer.getByTestId('issue-submit'));
    looked.give(ok(NOTHING));
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    await user.click(drawer.getByTestId('issue-submit'));
    sent.give(ok({ ...invoice(), id: 'new', allocationSource: null }, 201));
    await waitFor(() => expect(screen.queryByTestId('issue-submit')).toBeNull());
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(1);
    expect(api.calls.filter((c) => c.url.pathname === '/v1/issuing/recorded-money')).toHaveLength(1);
  });

  it('closed while it looks, it issues nothing', async () => {
    const looked = later();
    const { user, api } = portal(() => NOTHING, { 'GET /v1/issuing/recorded-money': () => looked.answered });
    const drawer = await issue(user);
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/issuing/recorded-money')).toBe(true));
    await user.click(drawer.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByTestId('issue-submit')).toBeNull());
    looked.give(ok(NOTHING));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
  });

  it('a double click on Issue does not answer the question', async () => {
    const { user, api } = portal(() => ({ ...NOTHING, invoices: [OWED] }));
    const drawer = await issue(user);
    const none = await drawer.findByRole('button', { name: 'Something else' });
    expect(none).toBeDisabled();
    await user.click(none);
    expect(drawer.getByTestId('owed-invoice-question')).toBeInTheDocument();
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
  });

  it('"Same payment" for another amount fills the form from it and issues only on Issue, asking nothing again', async () => {
    const { user, api } = portal(() => ({ ...NOTHING, payments: [payment('ISSUE_FROM_PAYMENT', { amount: '300.00', unapplied: '300.00' })] }));
    const drawer = await issue(user);
    await answer(user, drawer, 'Same payment');
    await waitFor(() => expect(screen.getByDisplayValue('300.00')).toBeInTheDocument());
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
    await waitFor(() => expect(screen.getByTestId('issue-submit')).toBeEnabled());
    await user.click(screen.getByTestId('issue-submit'));
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    expect(bodies(api, '/v1/issued-documents')[0]).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', fromEntry: { kind: 'received', id: PAY }, lines: [{ description: 'Design', quantity: '1', unitPrice: '300.00' }] });
    expect(bodies(api, '/v1/issued-documents')[0]).not.toHaveProperty('payment');
  });

  it('"Same payment" with no answer keeps the question, and the retry is the same request', async () => {
    let tries = 0;
    const { user, api } = portal((q) => (q.get('documentId') ? { ...NOTHING, payments: [payment('PUT_ON_INVOICE')] } : { ...NOTHING, invoices: [OWED] }), {
      [`POST /v1/issued-documents/${INV}/recorded-payment`]: () => (++tries === 1 ? fail(503, 'UNAVAILABLE') : ok(invoice({ settled: '500.00' }))),
    });
    const drawer = await issue(user);
    await answer(user, drawer, 'This invoice');
    await answer(user, drawer, 'Same payment');
    await waitFor(() => expect(tries).toBe(1));
    expect(drawer.getByTestId('recorded-payment-question')).toBeInTheDocument();
    await answer(user, drawer, 'Same payment');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const keys = api.calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/recorded-payment')).map((c) => c.headers.get('idempotency-key'));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(bodies(api, '/v1/issued-documents')).toHaveLength(0);
  });

  it('a receipt with no answer, then "still working": only the same request can go again, never an invoice-receipt', async () => {
    const sent: Array<{ key: string | null; docType: unknown }> = [];
    let owed = true;
    const { user } = portal((q) => (q.get('documentId') || !owed ? NOTHING : { ...NOTHING, invoices: [OWED] }), {
      'POST /v1/issued-documents': (r) => {
        sent.push({ key: r.headers.get('idempotency-key'), docType: (r.body as { docType: unknown }).docType });
        owed = false;
        return sent.length === 1 ? fail(503, 'UNAVAILABLE') : sent.length === 2 ? fail(409, 'OPERATION_IN_PROGRESS') : ok({ ...invoice(), id: 'new', docType: 'RECEIPT', allocationSource: null }, 201);
      },
    });
    const drawer = await issue(user);
    await answer(user, drawer, 'This invoice');
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() => expect(drawer.getByRole('button', { name: 'This invoice' })).toBeEnabled());
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    await answer(user, drawer, 'This invoice');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    await answer(user, drawer, 'This invoice');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.every((s) => s.docType === 'RECEIPT' && s.key === sent[0]!.key)).toBe(true);
  });

  it('issued unasked with no answer: the next press sends that again, asking nothing', async () => {
    const sent: Array<string | null> = [];
    let asks = 0;
    const { user } = portal(() => ({ ...NOTHING, invoices: [OWED] }), {
      'GET /v1/issuing/recorded-money': () => (++asks === 1 ? fail(503, 'UNAVAILABLE') : ok({ ...NOTHING, invoices: [OWED] })),
      'POST /v1/issued-documents': (r) => (sent.push(r.headers.get('idempotency-key')) === 1 ? fail(503, 'UNAVAILABLE') : ok({ ...invoice(), id: 'new', allocationSource: null }, 201)),
    });
    const drawer = await issue(user);
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toBe(sent[0]);
    expect(asks).toBe(1);
  });

  it('paying a payment request asks about a payment of the same amount recorded already, and only that', async () => {
    const OWES = 'b1111111-1111-4111-8111-111111111111';
    const request = invoice({ docType: 'PAYMENT_REQUEST', receivableId: OWES, number: 1, displayNumber: 'PR-0001', paymentRequest: { status: 'UNPAID', covered: '0.00', linked: [], cancellation: null } });
    const other = payment('ISSUE_FROM_PAYMENT', { id: 'a2222222-2222-4222-8222-222222222222', amount: '300.00', unapplied: '300.00' });
    const { user, api } = portal(() => ({ ...NOTHING, invoices: [OWED], payments: [other, payment('ISSUE_FROM_PAYMENT')] }), {
      'GET /v1/issuing/recorded-money': (r) => (r.url.searchParams.get('documentId') ? fail(404, 'NOT_FOUND') : ok({ ...NOTHING, invoices: [OWED], payments: [other, payment('ISSUE_FROM_PAYMENT')] })),
      [`GET /v1/receivables/${OWES}`]: () => ok({ id: OWES, customerId: CLIENT, origin: 'ADJUSTMENT', originId: null, currency: 'ILS', gross: '500.00', outstanding: '500.00', credited: '0.00', status: 'OPEN', dueDate: '2026-12-05', version: 1 }),
    }, request);
    await user.click(await screen.findByTestId('payment-request-pay'));
    const drawer = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findAllByTestId('recorded-payment-row')).toHaveLength(1);
    await answer(user, drawer, 'Same payment');
    await waitFor(() => expect(bodies(api, '/v1/issued-documents')).toHaveLength(1));
    expect(bodies(api, '/v1/issued-documents')[0]).toMatchObject({ docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: INV, fromEntry: { kind: 'received', id: PAY } });
  });

  it('a partly used payment shows what is left of it, and each button names its row', async () => {
    const { user } = portal((q) => (q.get('documentId') ? { ...NOTHING, payments: [payment('PUT_ON_INVOICE', { amount: '1000.00', unapplied: '300.00' })] } : { ...NOTHING, invoices: [OWED] }));
    const drawer = await issue(user);
    expect(await drawer.findByRole('button', { name: 'This invoice' })).toHaveAccessibleDescription(/Tax invoice 12/);
    await answer(user, drawer, 'This invoice');
    const row = await drawer.findByTestId('recorded-payment-row');
    expect(row).toHaveTextContent('300.00');
    expect(row).not.toHaveTextContent('1,000.00');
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
