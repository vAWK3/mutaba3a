import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantClient, AccountantClientWithStats, DocumentRequest, RequestedDocument } from '../../../../api/client';
import { emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../../i18n/HostedLanguageProvider';

/**
 * MUT-1850: the accountant's side of document requests, on the client's page and the desk, against stubbed routes
 * (MUT-2398's own tests run the server against a stand-in for Makhzan).
 */
const STUDIO = '55555555-5555-4555-8555-555555555555';
const REQUEST = '99999999-0000-4999-8999-999999999999';
const BASE = `/v1/clients/${STUDIO}/document-requests`;
const LINK = 'https://makhzan.example.test/r#SECRET-LINK';

function client(over: Partial<AccountantClientWithStats> = {}): AccountantClientWithStats {
  return {
    profileId: STUDIO, name: 'Olive Cafe', ownerName: 'Rami Khoury', sharedSince: '2026-10-12T09:00:00.000Z', profileType: 'business', status: 'active', endedReason: null, endedAt: null,
    entriesThisMonth: 3, lastActivityAt: '2026-11-05T09:00:00.000Z', ownerEmail: 'rami@olive.example', ownerPhone: null, contactPhone: null, lastFiled: null, invoicesSince: 0, receiptsSince: 0, receiptsCantClaim: 0, canWrite: true,
    ...over,
  } as AccountantClientWithStats;
}

const document = (over: Partial<RequestedDocument> = {}): RequestedDocument => ({
  id: 'd0000000-0000-4000-8000-000000000001', documentType: 'id_card', name: null, status: 'SUBMITTED', submission: 1, rejectReason: null, problem: null, receivedAt: '2026-12-24T10:00:00.000Z',
  file: { state: 'READY', mimeType: 'application/pdf', sizeBytes: 100 }, paper: { kind: 'owner_id', current: null, added: false }, ...over,
});
const companyDoc = (over: Partial<RequestedDocument> = {}) =>
  document({ id: 'd0000000-0000-4000-8000-000000000002', documentType: 'company_registration', paper: { kind: 'incorporation_certificate', current: { id: 'c0000000-0000-4000-8000-000000000009', savedAt: '2025-03-14T08:00:00.000Z' }, added: false }, ...over });
const bankDoc = (over: Partial<RequestedDocument> = {}) => document({ id: 'd0000000-0000-4000-8000-000000000003', documentType: 'bank_confirmation', paper: { kind: 'bank_account_approval', current: null, added: false }, ...over });

const request = (over: Partial<DocumentRequest> = {}): DocumentRequest => ({
  id: REQUEST, status: 'IN_PROGRESS', overdue: false, dueOn: '2026-12-31', delivery: 'EMAIL', notDelivered: false, emailWaiting: false, createdAt: '2026-12-20T09:00:00.000Z', sentAt: null, remindedAt: null,
  linkExpiresAt: null, declineReason: null, declineNote: null, documents: [document(), companyDoc(), bankDoc()], canWrite: true, fresh: true, ...over,
});
const summary = (r: DocumentRequest) => ({ ...r, documents: r.documents.map(({ id, documentType, name, status }) => ({ id, documentType, name, status })) });

const OPTIONS = {
  canSend: true,
  recipient: { name: 'Rami Khoury', email: 'rami@olive.example', phone: '+972 52-123-4567' },
  language: 'ar',
  documents: [
    { documentType: 'id_card', labels: { ar: 'هوية', en: 'Owner’s ID', he: 'תז' } },
    { documentType: 'company_registration', labels: { ar: 'تسجيل', en: 'Certificate of incorporation', he: 'התאגדות' } },
  ],
  types: [{ id: '22222222-0000-4000-8000-000000000001', name: 'Lease' }],
  manageUrl: null,
};

const asAccountant = (m: ReturnType<typeof me>) => ({ ...m, user: { ...m.user, roles: { business: false, accountant: true } } });

function portal(path: string, routes: Record<string, Handler> = {}, one: AccountantClientWithStats = client()) {
  const meClient: Partial<AccountantClientWithStats> = { ...one };
  delete meClient.entriesThisMonth;
  delete meClient.lastActivityAt;
  const stub = stubApi({
    'GET /v1/me': () => ok({ ...asAccountant(me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })])), clients: [meClient as AccountantClient] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [one] }),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-11-01', to: '2026-11-30', bucket: 'month', asOf: '2026-11-06', dataSince: null, earlierData: false, buckets: [], currencies: [], history: [], daysToPaid: { overall: null, byCustomer: [], samples: [] } }),
    'GET /v1/clients/document-requests': () => ok({ clients: [] }),
    [`GET ${BASE}`]: () => ok({ requests: [] }),
    [`GET ${BASE}/options`]: () => ok(OPTIONS),
    ...routes,
  });
  return { ...renderPortal(path), stub };
}
const bodyOf = (stub: ReturnType<typeof stubApi>, method: string, path: string) => stub.calls.filter((c) => c.method === method && c.url.pathname === path).map((c) => c.body);

const openSpy = vi.fn(() => null);
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('open', openSpy);
  openSpy.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the Documents tab', () => {
  it('is not there where Makhzan is not connected', async () => {
    const { stub } = portal(`/client-books/${STUDIO}`, { [`GET ${BASE}`]: () => fail(404, 'NOT_FOUND'), 'GET /v1/clients/document-requests': () => fail(404, 'NOT_FOUND') });
    await screen.findByTestId('client-book-band');
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === BASE)).toBe(true));
    expect(screen.queryByRole('radio', { name: 'Documents' })).not.toBeInTheDocument();
    expect(stub.calls.some((c) => c.url.pathname === `${BASE}/options`)).toBe(false);
  });

  it('an answer without a list means no tab, never a broken page', async () => {
    portal(`/client-books/${STUDIO}`, { [`GET ${BASE}`]: () => ok({}) });
    expect(await screen.findAllByText(/Olive Cafe/)).not.toHaveLength(0);
    expect(screen.queryByText('This page stopped working')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Documents' })).toBeNull();
  });

  it('is not there where the office may not send and never asked', async () => {
    const { stub } = portal(`/client-books/${STUDIO}`, { [`GET ${BASE}/options`]: () => ok({ ...OPTIONS, canSend: false }) });
    await screen.findByTestId('client-book-band');
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === `${BASE}/options`)).toBe(true));
    expect(screen.queryByRole('radio', { name: 'Documents' })).not.toBeInTheDocument();
  });

  it('keeps an earlier request readable where the office may no longer send, with no way to ask', async () => {
    portal(`/client-books/${STUDIO}?view=documents`, { [`GET ${BASE}`]: () => ok({ requests: [summary(request())] }), [`GET ${BASE}/options`]: () => ok({ ...OPTIONS, canSend: false }) });
    expect(await screen.findByTestId('request-row')).toHaveTextContent('3 of 3 received');
    expect(screen.queryByTestId('request-ask')).not.toBeInTheDocument();
  });
});

describe('asking', () => {
  it('ticks, adds a name once, ticks the saved one for the same name, and sends by email', async () => {
    const { user, stub, router } = portal(`/client-books/${STUDIO}?view=documents&docRequest=new`, {
      [`POST ${BASE}`]: () => ok(request(), 201),
      [`GET ${BASE}/${REQUEST}`]: () => ok(request()),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Request documents' });
    const send = within(drawer).getByTestId('request-send');
    expect(send).toBeDisabled();
    await user.click(await within(drawer).findByRole('checkbox', { name: 'Owner’s ID' }));
    const other = within(drawer).getByTestId('request-other');
    await user.type(other, 'lease{Enter}');
    expect(within(drawer).getByRole('checkbox', { name: 'Lease' })).toBeChecked();
    await user.type(other, 'Power of attorney{Enter}');
    await user.type(other, 'power of attorney{Enter}');
    expect(within(drawer).getAllByRole('checkbox', { name: /power of attorney/i })).toHaveLength(1);
    expect(within(drawer).queryByRole('link')).not.toBeInTheDocument();
    await user.click(send);
    await waitFor(() => expect(locationOf(router)).toContain(`docRequest=${REQUEST}`));
    expect(bodyOf(stub, 'POST', BASE)).toEqual([
      { documents: [{ documentType: 'id_card' }, { typeId: '22222222-0000-4000-8000-000000000001' }, { name: 'Power of attorney' }], recipient: { name: 'Rami Khoury', email: 'rami@olive.example' }, language: 'ar' },
    ]);
  });

  it('shows the link and code once, keeps them out of the address and storage, and never puts the code on WhatsApp', async () => {
    const linked = request({ delivery: 'LINK' });
    const { user, stub, router } = portal(`/client-books/${STUDIO}?view=documents&docRequest=new`, {
      [`POST ${BASE}`]: () => ok(linked, 201),
      [`POST ${BASE}/${REQUEST}/link`]: () => ok({ url: LINK, code: '482913', expiresAt: '2027-01-24T10:00:00.000Z' }),
      [`GET ${BASE}/${REQUEST}`]: () => ok(linked),
    });
    const drawer = await screen.findByRole('dialog', { name: 'Request documents' });
    await user.click(await within(drawer).findByRole('checkbox', { name: 'Owner’s ID' }));
    await user.click(within(drawer).getByRole('radio', { name: 'Link and code' }));
    expect(within(drawer).queryByTestId('request-email')).not.toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Create link' }));
    expect(await screen.findByTestId('request-code')).toHaveTextContent('482 913');
    expect(screen.getByTestId('request-url')).toHaveTextContent(LINK);
    expect(bodyOf(stub, 'POST', `${BASE}/${REQUEST}/link`)).toEqual([{ renew: false }]);
    await user.click(screen.getByRole('button', { name: 'Send on WhatsApp' }));
    const opened = new URL(String((openSpy.mock.calls[0] as unknown[])[0]));
    expect(opened.pathname).toBe('/972521234567');
    expect(opened.searchParams.get('text')).toContain(LINK);
    expect(opened.searchParams.get('text')).not.toContain('482913');
    const kept = JSON.stringify([locationOf(router), { ...localStorage }, { ...sessionStorage }]);
    expect(kept).not.toContain('482913');
    expect(kept).not.toContain('SECRET-LINK');
    await user.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(locationOf(router)).toContain(`docRequest=${REQUEST}`));
    expect(screen.queryByTestId('request-code')).not.toBeInTheDocument();
  });
});

describe('following a request', () => {
  const open = (r: DocumentRequest, routes: Record<string, Handler> = {}) =>
    portal(`/client-books/${STUDIO}?view=documents&docRequest=${REQUEST}`, { [`GET ${BASE}`]: () => ok({ requests: [summary(r)] }), [`GET ${BASE}/${REQUEST}`]: () => ok(r), ...routes });
  const rows = () => screen.findAllByTestId('requested-document');

  it('warns with both papers and dates before replacing, then names the one it replaces', async () => {
    const add = `${BASE}/${REQUEST}/documents/${companyDoc().id}/add-to-papers`;
    const { user, stub } = open(request(), { [`POST ${add}`]: () => ok({ paperId: 'p', kind: 'incorporation_certificate', replaced: true }, 201) });
    const [, company] = await rows();
    await user.click(within(company!).getByRole('button', { name: 'Add to business papers' }));
    expect(screen.getByRole('dialog', { name: 'Replace Certificate of incorporation?' })).toBeInTheDocument();
    expect(screen.getByTestId('replace-current')).toHaveTextContent('2025');
    expect(screen.getByTestId('replace-next')).toHaveTextContent('2026');
    expect(bodyOf(stub, 'POST', add)).toEqual([]);
    await user.click(screen.getByTestId('replace-confirm'));
    await waitFor(() => expect(bodyOf(stub, 'POST', add)).toEqual([{ submission: 1, replaces: 'c0000000-0000-4000-8000-000000000009' }]));
  });

  it('offers Add all for two or more empty places only', async () => {
    const all = `${BASE}/${REQUEST}/add-to-papers`;
    const { user, stub } = open(request(), { [`POST ${all}`]: () => ok({ added: [], skipped: [] }) });
    const button = await screen.findByTestId('request-add-all');
    expect(button).toHaveTextContent('Add all (2)');
    await user.click(button);
    await waitFor(() => expect(bodyOf(stub, 'POST', all)).toHaveLength(1));
  });

  it('has no Add all for one, and no adding where the server names no place', async () => {
    open(request({ documents: [document(), document({ id: 'd0000000-0000-4000-8000-000000000004', documentType: 'custom', name: 'Letter', paper: null })] }));
    const [, letter] = await rows();
    expect(screen.queryByTestId('request-add-all')).not.toBeInTheDocument();
    expect(within(letter!).queryByRole('button', { name: 'Add to business papers' })).not.toBeInTheDocument();
    expect(within(letter!).getByRole('button', { name: 'View' })).toBeInTheDocument();
  });

  it('sends one back with a reason, and says so when the client sent it again meanwhile', async () => {
    const back = `${BASE}/${REQUEST}/documents/${document().id}/send-back`;
    const { user, stub } = open(request(), { [`POST ${back}`]: () => fail(409, 'CONFLICT', { reason: 'DOCUMENT_CHANGED' }) });
    const [first] = await rows();
    await user.click(within(first!).getByRole('button', { name: 'Send back' }));
    await user.type(within(first!).getByTestId('return-reason'), 'Not readable{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent('The client sent it again. Check it.');
    expect(bodyOf(stub, 'POST', back)).toEqual([{ submission: 1, reason: 'Not readable' }]);
    await waitFor(() => expect(stub.calls.filter((c) => c.url.pathname === `${BASE}/${REQUEST}` && c.method === 'GET').length).toBeGreaterThan(1));
  });

  it('reminds by email only, and cancels only after a confirm', async () => {
    const cancel = `${BASE}/${REQUEST}/cancel`;
    const { user, stub } = open(request(), { [`POST ${cancel}`]: () => ok(request({ status: 'CANCELLED' })) });
    expect(await screen.findByRole('button', { name: 'Remind' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New link and code' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel request' }));
    expect(bodyOf(stub, 'POST', cancel)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Cancel request' }));
    await waitFor(() => expect(bodyOf(stub, 'POST', cancel)).toHaveLength(1));
  });

  it('ends the old link and code only after a confirm', async () => {
    const link = `${BASE}/${REQUEST}/link`;
    const { user, stub } = open(request({ delivery: 'LINK' }), { [`POST ${link}`]: () => ok({ url: LINK, code: '111222', expiresAt: '2027-01-24T10:00:00.000Z' }) });
    await user.click(await screen.findByRole('button', { name: 'New link and code' }));
    expect(screen.queryByRole('button', { name: 'Remind' })).not.toBeInTheDocument();
    expect(bodyOf(stub, 'POST', link)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'New link and code' }));
    expect(await screen.findByTestId('request-code')).toHaveTextContent('111 222');
    expect(bodyOf(stub, 'POST', link)).toEqual([{ renew: true }]);
  });

  it('lets a read-only accountant look and open, not change', async () => {
    open(request({ canWrite: false, fresh: false }));
    const [first] = await rows();
    expect(within(first!).getByRole('button', { name: 'View' })).toBeInTheDocument();
    for (const name of ['Add to business papers', 'Send back', 'Remind', 'Cancel request']) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    expect(screen.getByText('Last known state')).toBeInTheDocument();
  });
});

describe('the desk', () => {
  it('counts each client’s requests, colours only what is wrong, and asks from the row', async () => {
    portal('/client-books', { 'GET /v1/clients/document-requests': () => ok({ clients: [{ profileId: STUDIO, open: 2, overdue: 1, completed: 3, declined: 0, notDelivered: 0 }] }) });
    const counts = await screen.findByTestId('desk-requests');
    expect(counts).toHaveTextContent('Open: 2 · Completed: 3');
    expect(within(counts).getByText('Late: 1')).toHaveClass('badge-overdue');
    expect(counts).not.toHaveTextContent('Declined');
    expect(await screen.findByRole('link', { name: 'Request documents from Olive Cafe' })).toHaveAttribute('href', expect.stringContaining('docRequest=new'));
  });

  it('shows nothing where Makhzan is not connected', async () => {
    const { stub } = portal('/client-books', { 'GET /v1/clients/document-requests': () => fail(404, 'NOT_FOUND') });
    await waitFor(() => expect(stub.calls.some((c) => c.url.pathname === '/v1/clients/document-requests')).toBe(true));
    await screen.findAllByText('Olive Cafe');
    expect(screen.queryByTestId('desk-requests')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Request documents/ })).not.toBeInTheDocument();
    expect(stub.calls.some((c) => c.url.pathname === `${BASE}/options`)).toBe(false);
  });
});
