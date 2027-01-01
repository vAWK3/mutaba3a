import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { sentIssues } from '../../data/sentIssues';

/** MUT-2829: the form opened again after a request whose answer never came asks what became of it, and never issues it twice. */
vi.mock('../PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));
const INV = '9c000000-0000-4000-8000-000000000001';
const NEW = '9c000000-0000-4000-8000-000000000002';
const CLIENT = 'c1111111-1111-4111-8111-111111111111';
const PAY = 'a1111111-1111-4111-8111-111111111111';
const KEY = 'sent-before-0001';
const STORE = `mtb3a.sentIssues.${ORG_A}`;
const OWN = profile({ id: ORG_A, writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
const doc = (o: Record<string, unknown> = {}) => ({
  id: INV, docType: 'TAX_INVOICE', number: 12, displayNumber: '12', documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'ILS', customerId: CLIENT, customer: { name: 'Acme' },
  lines: [{ description: 'Design', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', discount: '0.00', pricesIncludeVat: true, vatExempt: false }], gross: '500.00', subtotal: '500.00', vat: '0.00', net: '500.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true, settled: '0.00', settlement: 'OPEN', outstanding: '500.00', dueDate: '2026-12-05', overdue: false,
  delivery: { state: 'NOT_SENT', at: null, channel: null, to: null }, ...o,
});
const ISSUED = { status: 'ISSUED', document: doc({ id: NEW, number: 13, displayNumber: '13' }) };
const NOTHING = { status: 'NONE', document: null };
const RUNNING = { status: 'RUNNING', document: null };

function portal(routes: Record<string, Handler> = {}) {
  const m = me([OWN]);
  m.user.features = [...m.user.features, 'invoicing'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ steps: {}, missing: [], canIssue: true, introSeen: true, country: 'IL' }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '516123452', dealerType: 'LICENSED', pricesIncludeVat: true, defaultLanguage: 'en', paymentTermsDays: 30, version: 1 }),
    'GET /v1/customers': () => ok({ items: [{ id: CLIENT, name: 'Acme', version: 1 }], nextCursor: null }),
    [`GET /v1/customers/${CLIENT}`]: () => ok({ id: CLIENT, name: 'Acme', version: 1 }),
    [`GET /v1/issued-documents/${INV}`]: () => ok(doc()),
    'GET /v1/issuing/recorded-money': () => ok({ payments: [], invoices: [], onInvoice: [] }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], gross: '500.00', subtotal: '500.00', discount: '0.00', net: '423.73', vat: '76.27', vatRateBasisPoints: 1800, vatTreatment: 'STANDARD', allocation: null, allocationSkipped: null, fx: null }),
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/documents/issued/${INV}`), api };
}
const open = async (user: ReturnType<typeof portal>['user']) => {
  await user.click(await screen.findByRole('button', { name: /similar/i }));
  return within(await screen.findByRole('dialog'));
};
const sentBefore = (o: Record<string, unknown> = {}) => localStorage.setItem(STORE, JSON.stringify([{ key: KEY, at: Date.now() - 60_000, ...o }]));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the issue form opened again after a lost answer (MUT-2829)', () => {
  it('keeps the very key the lost request went out with, and nothing else', async () => {
    const { user, api } = portal({ 'POST /v1/issued-documents': () => fail(503, 'UNAVAILABLE') });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sentIssues(ORG_A)).toHaveLength(1));
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents');
    expect(sentIssues(ORG_A)[0]!.key).toBe(sent!.headers.get('idempotency-key'));
    // Only the key is kept, nothing about the document.
    expect(Object.keys(sentIssues(ORG_A)[0]!).sort()).toEqual(['at', 'key']);
  });

  it('issued: names the document, opens it, and the form is free for another', async () => {
    sentBefore();
    const { user, api } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(ISSUED) });
    const drawer = await open(user);
    const notice = await drawer.findByTestId('sent-before-landed');
    expect(notice).toHaveTextContent('Tax invoice 13 was issued');
    expect(notice).toHaveFocus();
    expect(within(notice).getByRole('link', { name: 'Open' })).toHaveAttribute('href', `/p/${ORG_A}/documents/issued/${NEW}`);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    expect(sentIssues(ORG_A)).toEqual([]);
    expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toHaveLength(0);
  });

  it('nothing was issued: says nothing and frees the form', async () => {
    sentBefore();
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(NOTHING) });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    expect(drawer.queryByTestId('sent-before-landed')).toBeNull();
    expect(sentIssues(ORG_A)).toEqual([]);
  });

  it('still running: Issue waits, then the document is named', async () => {
    sentBefore();
    let answer: object = RUNNING;
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(answer) });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-running')).toHaveTextContent("It won't be issued twice");
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    expect(sentIssues(ORG_A)).toHaveLength(1);
    answer = ISSUED;
    expect(await drawer.findByTestId('sent-before-landed', undefined, { timeout: 5000 })).toBeInTheDocument();
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
  }, 10_000);

  it('one sent a moment ago may still be on its way: "nothing" is not believed yet', async () => {
    sentBefore({ at: Date.now() });
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(NOTHING) });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-running')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
  });

  it('no answer about it: Issue stays off until Try again gets one', async () => {
    sentBefore();
    let down = true;
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => (down ? fail(503, 'UNAVAILABLE') : ok(NOTHING)) });
    const drawer = await open(user);
    const notice = await drawer.findByTestId('sent-before-unreachable');
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    expect(sentIssues(ORG_A)).toHaveLength(1);
    down = false;
    await user.click(within(notice).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
  });

  it('"Same payment" that had landed: says so and names the invoice', async () => {
    sentBefore({ put: { invoiceId: INV, paymentId: PAY } });
    const { user } = portal({
      [`GET /v1/issuing/requests/${KEY}`]: () => ok(NOTHING),
      'GET /v1/issuing/recorded-money': () => ok({ payments: [], invoices: [], onInvoice: [{ paymentId: PAY, number: 'PAY-7', amount: '500.00', currency: 'ILS', receivedOn: '2026-11-10' }] }),
    });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-landed')).toHaveTextContent('Recorded as one payment · Tax invoice 12');
    expect(sentIssues(ORG_A)).toEqual([]);
  });

  it('a refusal is an answer: nothing is kept', async () => {
    const { user, api } = portal({ 'POST /v1/issued-documents': () => fail(409, 'PERIOD_CLOSED', { month: '2026-10' }) });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toBe(true));
    await waitFor(() => expect(sentIssues(ORG_A)).toEqual([]));
  });
});
