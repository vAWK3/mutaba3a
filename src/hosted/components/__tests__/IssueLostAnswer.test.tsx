import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2829: the form opened again after a request whose answer never came asks what became of it, and never issues it twice. */
vi.mock('../PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} /> }));
const INV = '9c000000-0000-4000-8000-000000000001';
const NEW = '9c000000-0000-4000-8000-000000000002';
const CLIENT = 'c1111111-1111-4111-8111-111111111111';
const PAY = 'a1111111-1111-4111-8111-111111111111';
const KEY = 'sent-before-0001';
const STORE = `mtb3a.sentIssues.${ORG_A}.99999999-9999-4999-8999-999999999999`;
const kept = () => JSON.parse(localStorage.getItem(STORE) ?? '[]') as { key: string; at: number }[];
const OWN = profile({ id: ORG_A, writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
const doc = (o: Record<string, unknown> = {}) => ({
  id: INV, docType: 'TAX_INVOICE', number: 12, displayNumber: '12', documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'ILS', customerId: CLIENT, customer: { name: 'Acme' },
  lines: [{ description: 'Design', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', discount: '0.00', pricesIncludeVat: true, vatExempt: false }], gross: '500.00', subtotal: '500.00', vat: '0.00', net: '500.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true, settled: '0.00', settlement: 'OPEN', outstanding: '500.00', dueDate: '2026-12-05', overdue: false,
  delivery: { state: 'NOT_SENT', at: null, channel: null, to: null }, ...o,
});
const ISSUED = { status: 'ISSUED', document: doc({ id: NEW, number: 13, displayNumber: '13' }) };
const NOTHING = { status: 'NONE' };
const RUNNING = { status: 'RUNNING' };

function portal(routes: Record<string, Handler> = {}, path = `/p/${ORG_A}/documents/issued/${INV}`) {
  const m = me([OWN]);
  m.user.features = [...m.user.features, 'invoicing', ...(path.includes('create=') ? ['portal_nav'] : [])];
  const api = stubApi(Object.assign(routes, {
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
  }));
  return { ...renderPortal(path), api };
}
const open = async (user: ReturnType<typeof portal>['user']) => {
  await user.click(await screen.findByRole('button', { name: /similar/i }));
  return within(await screen.findByRole('dialog'));
};
const sends = (api: ReturnType<typeof portal>['api']) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents');
/** An answer the test gives when it wants to. */
const later = () => {
  let give: (r: Response) => void = () => undefined;
  const answered = new Promise<Response>((resolve) => (give = resolve));
  return { answered, give };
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
    await waitFor(() => expect(kept()).toHaveLength(1));
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents');
    expect(kept()[0]!.key).toBe(sent!.headers.get('idempotency-key'));
    // Only the key is kept, nothing about the document.
    expect(Object.keys(kept()[0]!).sort()).toEqual(['at', 'key']);
  });

  it('issued: names the document, opens it, and the form is free for another', async () => {
    sentBefore();
    const { user, api } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(ISSUED) });
    const drawer = await open(user);
    const notice = await drawer.findByTestId('sent-before-landed');
    expect(notice).toHaveTextContent('Tax invoice 13 was issued');
    expect(within(notice).getByRole('link', { name: 'Open' })).toHaveAttribute('href', `/p/${ORG_A}/documents/issued/${NEW}`);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    expect(kept()).toEqual([]);
    expect(sends(api)).toHaveLength(0);
  });

  it('nothing was issued: says nothing and frees the form', async () => {
    sentBefore();
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(NOTHING) });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    expect(drawer.queryByTestId('sent-before-landed')).toBeNull();
    expect(kept()).toEqual([]);
  });

  it('still running: Issue waits, then the document is named', async () => {
    sentBefore();
    let answer: object = RUNNING;
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(answer) });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-running')).toHaveTextContent("It won't be issued twice");
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    expect(kept()).toHaveLength(1);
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
    expect(kept()).toHaveLength(1);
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
    expect(kept()).toEqual([]);
  });

  it('closed while it is being issued, then opened again: the form names it and issues no other', async () => {
    const slow = later();
    const routes: Record<string, Handler> = { 'POST /v1/issued-documents': () => slow.answered as never };
    const { user, api } = portal(routes);
    let drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sends(api)).toHaveLength(1));
    routes[`GET /v1/issuing/requests/${kept()[0]!.key}`] = () => ok(RUNNING);
    await user.click(drawer.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-running')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    routes[`GET /v1/issuing/requests/${kept()[0]!.key}`] = () => ok(ISSUED);
    slow.give(ok(ISSUED.document, 201));
    expect(await drawer.findByTestId('sent-before-landed', undefined, { timeout: 5000 })).toHaveTextContent('Tax invoice 13 was issued');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(sends(api)).toHaveLength(1);
    expect(kept()).toEqual([]);
  }, 10_000);

  it('sent from another tab since the form opened: Issue asks first and sends nothing', async () => {
    const { user, api } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(ISSUED) });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    sentBefore();
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('sent-before-landed')).toHaveTextContent('Tax invoice 13 was issued');
    expect(sends(api)).toHaveLength(0);
    // Told about it, the person may still issue this one.
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sends(api)).toHaveLength(1));
  });

  it('the other tab\u2019s request sent again and lost again is asked about again, never a dead button', async () => {
    let asked = 0;
    const { user, api } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(++asked === 1 ? NOTHING : ISSUED) });
    sentBefore();
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    expect(kept()).toEqual([]);
    sentBefore();
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByTestId('sent-before-landed')).toBeInTheDocument();
    expect(sends(api)).toHaveLength(0);
  });

  it('what is said is brought into view', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.textContent); };
    try {
      const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(ISSUED) });
      const drawer = await open(user);
      await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
      sentBefore();
      await user.click(drawer.getByTestId('issue-submit'));
      await waitFor(() => expect(scrolled).toHaveBeenCalledWith(expect.stringContaining('Tax invoice 13 was issued')));
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it('a proxy\u2019s own refusal is no answer: Issue stays off', async () => {
    sentBefore();
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => new Response('<html>', { status: 403 }) });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-unreachable')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    expect(kept()).toHaveLength(1);
  });

  it('on its way no longer: the form is free again by itself', async () => {
    sentBefore({ at: Date.now() - 8_500 });
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(NOTHING) });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-running')).toBeInTheDocument();
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled(), { timeout: 5000 });
  }, 10_000);

  it('sent again while the server still counts it as running: its document is the answer', async () => {
    let tries = 0;
    const routes: Record<string, Handler> = { 'POST /v1/issued-documents': () => (++tries === 1 ? fail(503, 'UNAVAILABLE') : fail(409, 'OPERATION_IN_PROGRESS')) };
    const { user, router } = portal(routes);
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(kept()).toHaveLength(1));
    routes[`GET /v1/issuing/requests/${kept()[0]!.key}`] = () => ok(ISSUED);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/p/${ORG_A}/documents/issued/${NEW}`));
    expect(tries).toBe(2);
    expect(kept()).toEqual([]);
  });

  it.each([403, 404])('a server that will never say (%i) does not hold the form', async (status) => {
    sentBefore();
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => fail(status, status === 404 ? 'NOT_FOUND' : 'FORBIDDEN') });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    expect(kept()).toEqual([]);
  });

  it('a time ahead of this clock is not "a moment ago"', async () => {
    sentBefore({ at: Date.now() + 3_600_000 });
    const { user } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(NOTHING) });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
  });

  it('"Same payment" that had landed is found also while its request still reads as running', async () => {
    sentBefore({ put: { invoiceId: INV, paymentId: PAY } });
    const { user } = portal({
      [`GET /v1/issuing/requests/${KEY}`]: () => ok(RUNNING),
      'GET /v1/issuing/recorded-money': () => ok({ payments: [], invoices: [], onInvoice: [{ paymentId: PAY, number: 'PAY-7', amount: '500.00', currency: 'ILS', receivedOn: '2026-11-10' }] }),
    });
    const drawer = await open(user);
    expect(await drawer.findByTestId('sent-before-landed')).toHaveTextContent('Recorded as one payment · Tax invoice 12');
  });

  it('Open goes to the document, also from the form of the + button', async () => {
    sentBefore();
    const { user, router } = portal({ [`GET /v1/issuing/requests/${KEY}`]: () => ok(ISSUED), [`GET /v1/issued-documents/${NEW}`]: () => ok(ISSUED.document) }, `/p/${ORG_A}/owed?create=issue_document`);
    await user.click(within(await screen.findByTestId('sent-before-landed')).getByRole('link', { name: 'Open' }));
    await waitFor(() => expect(router.state.location.href).toBe(`/p/${ORG_A}/documents/issued/${NEW}`));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a refusal is an answer: nothing is kept', async () => {
    const { user, api } = portal({ 'POST /v1/issued-documents': () => fail(409, 'PERIOD_CLOSED', { month: '2026-10' }) });
    const drawer = await open(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toBe(true));
    await waitFor(() => expect(kept()).toEqual([]));
  });
});
