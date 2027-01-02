import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, ORG_A, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-1564 and MUT-2439 (layout A): the question on the record itself. The accountant asks from the client book's receipt
 * pane, adds a reason, closes; the owner answers from the expense's drawer. Off, nothing shows and nothing is asked of the server.
 */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => undefined) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));
const { putWithProgress } = vi.hoisted(() => ({ putWithProgress: vi.fn(async () => undefined) }));
vi.mock('../../data/receiptUpload', async (original) => ({ ...(await original<typeof import('../../data/receiptUpload')>()), putWithProgress }));

const BOOK = '55555555-5555-4555-8555-555555555555';
const EXPENSE = 'e0000000-0000-4000-8000-000000000001';
const THREAD = '77777777-7777-4777-8777-777777777777';
const tracked = (name: string) => (trackPortal.mock.calls as unknown as [string, unknown][]).filter(([n]) => n === name).map(([, p]) => p);

const message = (over: Record<string, unknown> = {}) => ({ id: 'm1', from: 'accountant', mine: false, authorName: 'Rana Haddad', body: 'The tax invoice please', createdAt: '2026-12-23T19:40:00.000Z', file: null, reasons: ['missing_receipt'], ...over });
const question = (over: Record<string, unknown> = {}, inquiry: Record<string, unknown> = {}, messages = [message()]) => ({
  id: THREAD, kind: 'document_inquiry', profileId: ORG_A, accountantUserId: 'a1', accountantName: 'Rana Haddad', state: 'open', lastMessageAt: '2026-12-23T19:40:00.000Z', unread: true,
  inquiry: { state: 'open', reasons: ['missing_receipt'], subject: { type: 'expense', id: EXPENSE, exists: true, kind: 'expense', date: '2026-12-12', party: 'Delek', number: null }, createdAt: '2026-12-23T19:40:00.000Z', closedAt: null, ...inquiry },
  messages, ...over,
});
const expense = (over: Record<string, unknown> = {}) => ({ id: EXPENSE, occurredOn: '2026-12-12', amount: '340.00', currency: 'ILS', title: null, vendor: 'Delek', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: 'u1', receipts: [], version: 1, createdAt: '2026-12-12T09:00:00.000Z', updatedAt: '2026-12-12T09:00:00.000Z', approval: 'APPROVED', ...over });
const bodyOf = (api: { calls: StubRequest[] }, method: string, path: string) => api.calls.filter((c) => c.method === method && c.url.pathname === path).map((c) => c.body);

function owner(path: string, thread: Record<string, unknown> | null, routes: Record<string, Handler> = {}, features = ['accountant_threads', 'document_inquiries'], billing?: 'READ_ONLY') {
  const account = me([profile({ owned: true, ...(billing ? { billing: { state: billing } as never } : {}) })]);
  if (billing) account.billingStanding = {} as never;
  const api = stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, features } }),
    ...emptyProfileRoutes(),
    'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    [`GET /v1/expenses/${EXPENSE}`]: () => ok(expense()),
    'GET /v1/inquiries': () => ok({ inquiries: thread ? [thread] : [] }),
    [`POST /v1/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

function accountant(path: string, threads: Record<string, unknown>[], routes: Record<string, Handler> = {}, features = ['accountant_threads', 'document_inquiries']) {
  const client = { grantId: 'g1', profileId: BOOK, name: 'Abu Salem', ownerName: 'Salem', profileType: 'business', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', sharedSince: '2026-10-01T00:00:00.000Z', status: 'active', endedReason: null, endedAt: null };
  const account = me([profile({ owned: true, isPersonalDefault: true, type: 'personal' })]);
  const api = stubApi({
    'GET /v1/me': () => ok({ ...account, user: { ...account.user, roles: { business: false, accountant: true }, features }, clients: [client] }),
    ...emptyProfileRoutes(),
    'GET /v1/billing': () => ok({ configured: false }),
    'GET /v1/clients': () => ok({ items: [client] }),
    'GET /v1/clients/threads': () => ok({ threads: [], nextCursor: null }),
    'GET /v1/profile-entries': () => ok({ items: [], nextCursor: null }),
    'GET /v1/summaries/activity': () => ok({ from: '2026-12-01', to: '2026-12-31', bucket: 'month', asOf: '2026-12-23', dataSince: null, earlierData: false, buckets: [], currencies: [] }),
    'GET /v1/expense-categories': () => ok({ items: [] }),
    [`GET /v1/expenses/${EXPENSE}`]: () => ok(expense()),
    [`GET /v1/clients/${BOOK}/inquiries`]: () => ok({ inquiries: threads }),
    [`POST /v1/clients/${BOOK}/threads/${THREAD}/seen`]: () => new Response(null, { status: 204 }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  trackPortal.mockClear();
  putWithProgress.mockClear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the accountant, on the client book’s receipt pane', () => {
  const open = `/client-books/${BOOK}?entry=${EXPENSE}`;

  it('asks with a reason and a line, once, and the question takes the composer’s place', async () => {
    const threads: Record<string, unknown>[] = [];
    const { user, api } = accountant(open, threads, {
      [`POST /v1/clients/${BOOK}/inquiries`]: () => {
        threads.push(question({ unread: false }, {}, [message({ mine: true })]));
        return ok({ message: message({ mine: true }), deferredUntil: null, thread: threads[0] }, 201);
      },
    });
    await user.click(await screen.findByTestId('ask-client'));
    const composer = screen.getByTestId('inquiry-composer');
    expect(within(composer).getByRole('button', { name: 'Send' })).toBeDisabled();
    expect(within(composer).getByRole('button', { name: 'Is the category right?' })).toBeInTheDocument();
    await user.click(within(composer).getByRole('button', { name: 'Receipt missing' }));
    await user.type(within(composer).getByLabelText('Add a line'), 'The tax invoice please');
    await user.click(within(composer).getByRole('button', { name: 'Send' }));
    expect(await screen.findByTestId('inquiry-thread')).toHaveTextContent('Receipt missing');
    expect(bodyOf(api, 'POST', `/v1/clients/${BOOK}/inquiries`)).toEqual([{ subjectType: 'expense', subjectId: EXPENSE, reasons: ['missing_receipt'], text: 'The tax invoice please' }]);
    expect(tracked('document_inquiry_composer_opened')).toEqual([{ place: 'record' }]);
    expect(tracked('document_inquiry_sent')).toEqual([{ reason: 'missing_receipt', has_line: true, place: 'record' }]);
  });

  it('Escape puts the composer away and keeps the pane', async () => {
    const { user } = accountant(open, []);
    await user.click(await screen.findByTestId('ask-client'));
    await user.type(screen.getByLabelText('Add a line'), 'x{Escape}');
    expect(screen.queryByTestId('inquiry-composer')).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('at the month’s limit the composer stays filled and says the count', async () => {
    const { user } = accountant(open, [], { [`POST /v1/clients/${BOOK}/inquiries`]: () => fail(409, 'PLAN_LIMIT', { limit: 'accountantMessages', used: 300, cap: 300 }) });
    await user.click(await screen.findByTestId('ask-client'));
    await user.type(screen.getByLabelText('Add a line'), 'Who is it?');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText("This month's message limit reached: 300 of 300")).toBeInTheDocument();
    expect(screen.getByLabelText('Add a line')).toHaveValue('Who is it?');
  });

  it('an answered question shows the answer, and Close folds it to one line with a new ask under it', async () => {
    const threads = [question({}, { state: 'answered' }, [message({ mine: true }), message({ id: 'm2', from: 'client', authorName: null, body: '', reasons: undefined, answerCode: 'no_receipt' })])];
    const { user } = accountant(open, threads, {
      [`POST /v1/clients/${BOOK}/inquiries/${THREAD}/close`]: () => {
        threads[0] = question({ unread: false }, { state: 'closed', closedAt: '2026-12-24T07:00:00.000Z' });
        return ok(threads[0]);
      },
    });
    expect(await screen.findByText("I don't have it")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close question' }));
    expect(await screen.findByTestId('inquiry-folded')).toHaveTextContent(/Question · closed/);
    expect(screen.getByTestId('ask-client')).toBeInTheDocument();
    expect(tracked('document_inquiry_closed')).toEqual([{ answered: true }]);
  });

  it('off: no button, and the server is not asked', async () => {
    const { api } = accountant(open, [], {}, ['accountant_threads']);
    await screen.findByText('Delek', { exact: false });
    expect(screen.queryByTestId('ask-client')).toBeNull();
    expect(api.calls.some((c) => c.url.pathname.endsWith('/inquiries'))).toBe(false);
  });
});

describe('the owner, on the expense', () => {
  const open = `/p/${ORG_A}/expenses?expense=${EXPENSE}`;

  it('sees who asks and why, is marked as having read it, and answers with a line', async () => {
    const { user, api } = owner(open, question(), { [`POST /v1/threads/${THREAD}/messages`]: () => ok({ message: message({ id: 'm2', from: 'client', mine: true, body: 'Paid in cash', reasons: undefined }), deferredUntil: null }, 201) });
    const section = await screen.findByTestId('record-question');
    expect(section).toHaveTextContent('Rana Haddad');
    expect(section).toHaveTextContent('Receipt missing');
    await waitFor(() => expect(api.count(`POST /v1/threads/${THREAD}/seen`)).toBe(1));
    await user.type(within(section).getByLabelText('Reply'), 'Paid in cash');
    await user.click(within(section).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodyOf(api, 'POST', `/v1/threads/${THREAD}/messages`)).toEqual([{ body: 'Paid in cash' }]));
    expect(tracked('document_inquiry_replied')).toEqual([{ side: 'client', has_file: false, filed_as_receipt: false, quick: 'none' }]);
  });

  it('«I don’t have it» sends at once', async () => {
    const { user, api } = owner(open, question(), { [`POST /v1/threads/${THREAD}/messages`]: () => ok({ message: message({ id: 'm2', mine: true, answerCode: 'no_receipt', body: '' }), deferredUntil: null }, 201) });
    await user.click(await screen.findByRole('button', { name: "I don't have it" }));
    await waitFor(() => expect(bodyOf(api, 'POST', `/v1/threads/${THREAD}/messages`)).toEqual([{ body: '', answerCode: 'no_receipt' }]));
  });

  const upload: Record<string, Handler> = {
    [`POST /v1/threads/${THREAD}/files`]: () => ok({ file: { id: 'f1', filename: 'r.png', mimeType: 'image/png', sizeBytes: 3, state: 'checking' }, upload: { url: 'https://bucket.test/x', method: 'PUT', headers: {}, expiresAt: '' } }, 201),
    [`POST /v1/threads/${THREAD}/files/f1/complete`]: () => ok({ id: 'f1', filename: 'r.png', mimeType: 'image/png', sizeBytes: 3, state: 'checking' }),
    [`POST /v1/threads/${THREAD}/messages`]: () => ok({ message: message({ id: 'm2', mine: true, body: '', filedAsReceipt: true }), deferredUntil: null }, 201),
  };
  const png = new File(['png'], 'r.png', { type: 'image/png' });

  it('a photo is added as the receipt by default, and stays in the thread only when switched off', async () => {
    const { user, api } = owner(open, question(), upload);
    await user.upload(await screen.findByTestId('inquiry-file'), png);
    expect(screen.getByRole('switch', { name: 'Add as receipt' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodyOf(api, 'POST', `/v1/threads/${THREAD}/messages`)).toEqual([{ body: '', fileId: 'f1', fileAsReceipt: true }]));
    await user.upload(screen.getByTestId('inquiry-file'), png);
    await user.click(screen.getByRole('switch', { name: 'Add as receipt' }));
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodyOf(api, 'POST', `/v1/threads/${THREAD}/messages`).at(-1)).toEqual({ body: '', fileId: 'f1', fileAsReceipt: false }));
  });

  it('a business with an unpaid bill sends the photo and is not offered to add it as the receipt (MUT-2869)', async () => {
    const { user, api } = owner(open, question(), upload, undefined, 'READ_ONLY');
    await user.upload(await screen.findByTestId('inquiry-file'), png);
    expect(screen.queryByRole('switch', { name: 'Add as receipt' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(bodyOf(api, 'POST', `/v1/threads/${THREAD}/messages`)).toEqual([{ body: '', fileId: 'f1' }]));
  });

  it('another reason offers neither the switch nor the quick answer', async () => {
    const { user } = owner(open, question({}, { reasons: ['unclear_amount'] }, [message({ reasons: ['unclear_amount'] })]), upload);
    await user.upload(await screen.findByTestId('inquiry-file'), png);
    expect(screen.queryByRole('switch', { name: 'Add as receipt' })).toBeNull();
    expect(screen.queryByRole('button', { name: "I don't have it" })).toBeNull();
  });

  it('closed while replying: the draft stays and it says so', async () => {
    const { user } = owner(open, question(), { [`POST /v1/threads/${THREAD}/messages`]: () => fail(409, 'INQUIRY_CLOSED') });
    await user.type(await screen.findByLabelText('Reply'), 'Here');
    await user.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('This question is closed')).toBeInTheDocument();
    expect(screen.getByLabelText('Reply')).toHaveValue('Here');
  });

  it('answered, it is one line until shown; ended, it is read-only', async () => {
    const { user } = owner(open, question({ state: 'ended', unread: false }, { state: 'answered' }));
    await user.click(await screen.findByRole('button', { name: 'Show' }));
    expect(screen.getByText('Access ended')).toBeInTheDocument();
    expect(screen.queryByTestId('inquiry-reply')).toBeNull();
  });
});

describe('the address of a question (?inquiry=)', () => {
  it('goes on to the record', async () => {
    const { router } = owner(`/p/${ORG_A}?inquiry=${THREAD}`, question(), { [`GET /v1/threads/${THREAD}`]: () => ok(question()) });
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?expense=${EXPENSE}`));
  });

  it('a deleted record opens the question alone, with what it was', async () => {
    const gone = question({}, { subject: { type: 'expense', id: EXPENSE, exists: false, kind: 'expense', date: '2026-12-12', party: 'Delek', number: null } });
    owner(`/p/${ORG_A}?inquiry=${THREAD}`, gone, { [`GET /v1/threads/${THREAD}`]: () => ok(gone) });
    expect(await screen.findByTestId('inquiry-record')).toHaveTextContent(/Expense · Delek · .* · Deleted/);
    expect(await screen.findByTestId('inquiry-reply')).toBeInTheDocument();
  });
});
