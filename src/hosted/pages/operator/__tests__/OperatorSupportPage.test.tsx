import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me, Schemas } from '../../../api/client';
import { fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { toLocalInput } from '../../../operator/callTimes';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1385 (S1d, epic MUT-1238): the operator console's support desk. The server (MUT-1240) is stubbed with what it would
 * answer: the queue sorted by reply-by with each thread's due state, a thread with its context pack, the account in
 * brief and every message and note. Staff reply (in app and by email: the server sends it), add notes, insert saved
 * replies in the thread's language, take a thread, change its priority, close it with an outcome, and keep the desk's
 * settings and saved replies.
 */
type Row = Schemas['OperatorSupportQueue']['threads'][number];
type Thread = Schemas['OperatorSupportThread'];

const NOW = new Date('2026-12-08T10:00:00.000Z');
const ME_ID = '99999999-9999-4999-8999-999999999999';
const LATE = '11111111-aaaa-4aaa-8aaa-111111111111';
const SOON = '22222222-aaaa-4aaa-8aaa-222222222222';
const CALM = '33333333-aaaa-4aaa-8aaa-333333333333';
const PERSON = '44444444-aaaa-4aaa-8aaa-444444444444';
const SAVED = '55555555-aaaa-4aaa-8aaa-555555555555';

const operator = (): Me => {
  const account = me([profile()], 'en');
  return { ...account, user: { ...account.user, operator: true } };
};

const row = (over: Partial<Row> = {}): Row => ({
  id: CALM,
  category: 'how_to',
  priority: 'P2',
  status: 'open',
  outcome: null,
  channel: 'web',
  ownerId: null,
  ownerName: null,
  requester: { kind: 'account', userId: PERSON, email: 'sima@laundry.example', name: 'Sima Khoury' },
  locale: 'ar',
  replyBy: '2026-12-09T13:00:00.000Z',
  dueState: 'on_time',
  firstReplyAt: null,
  lastMessageAt: '2026-12-08T08:00:00.000Z',
  incidentLink: null,
  unverifiedSender: false,
  createdAt: '2026-12-08T08:00:00.000Z',
  ...over,
});

const QUEUE: Row[] = [
  row({ id: LATE, category: 'security', priority: 'P1', replyBy: '2026-12-08T09:20:00.000Z', dueState: 'late', incidentLink: 'https://docs.example/incident' }),
  row({ id: SOON, category: 'money', priority: 'P1', replyBy: '2026-12-08T11:10:00.000Z', dueState: 'due_soon', ownerId: ME_ID, ownerName: 'Nour' }),
  row(),
];

const thread = (over: Partial<Thread> = {}): Thread => ({
  ...row(),
  context: { platform: 'web', appVersion: '0.13.0', route: '/p/$profileId/owed', plan: 'business', locale: 'ar', lastRequestIds: ['req-1'] },
  account: { plan: 'business', createdAt: '2026-10-01T09:00:00.000Z', profileCount: 2 },
  messages: [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', authorKind: 'person', authorName: 'Sima Khoury', kind: 'message', body: 'How do I add an expense?', draftUsed: false, createdAt: '2026-12-08T08:00:00.000Z' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', authorKind: 'staff', authorName: 'Nour', kind: 'note', body: 'Asked twice before', draftUsed: false, createdAt: '2026-12-08T08:30:00.000Z' },
  ],
  calls: [],
  callAllowance: { plan: 'business', allowance: 1, used: 0 },
  callSlotSuggestions: ['2026-12-15T08:00:00.000Z', '2026-12-15T12:00:00.000Z', '2026-12-17T08:00:00.000Z'],
  ...over,
});

const SAVED_REPLY: Schemas['SupportSavedReply'] = {
  id: SAVED,
  title: 'Add an expense',
  body: { ar: 'من المصاريف اضغط إضافة.', en: 'From Expenses, press Add.' },
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
};

const SETTINGS: Schemas['SupportSettings'] = {
  timezone: 'Asia/Jerusalem',
  workingDays: [1, 2, 3, 4, 5],
  startMinute: 540,
  endMinute: 1020,
  holidays: [],
  replyName: 'team',
  retentionMonths: 24,
  screenshotRetentionMonths: 12,
  hourlyCostMinor: 6000,
  callAllowance: { starter: 0, solo: null, business: 1, firm: 4 },
  updatedAt: null,
};

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(operator()),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/firm-requests': () => ok({ data: [], nextCursor: null, stepUpUntil: null }),
    'GET /v1/operator/support/threads': () => ok({ threads: QUEUE, nextCursor: null }),
    [`GET /v1/operator/support/threads/${CALM}`]: () => ok(thread()),
    'GET /v1/operator/support/saved-replies': () => ok({ replies: [SAVED_REPLY] }),
    'GET /v1/operator/support/settings': () => ok(SETTINGS),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

const drawer = () => screen.findByRole('dialog', { name: 'How do I…' });

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Operator › Messages: the queue (MUT-1385)', () => {
  it('has a Messages tab with the count of every thread waiting for a reply, on time ones too', async () => {
    portal('/operator/support');
    expect(await screen.findByRole('link', { name: 'Messages · 3' })).toHaveAttribute('aria-current', 'page');
  });

  it('leaves a thread waiting on the person out of the tab count, and shows no count when nothing waits', async () => {
    const waiting = row({ id: 'dddddddd-0000-4000-8000-000000000004', status: 'waiting_on_person', dueState: null });
    portal('/operator/support', { 'GET /v1/operator/support/threads': () => ok({ threads: [row(), waiting], nextCursor: null }) });
    expect(await screen.findByRole('link', { name: 'Messages · 1' })).toBeInTheDocument();
  });

  it('shows the Messages tab without a count when only threads waiting on the person are left', async () => {
    const waiting = row({ status: 'waiting_on_person', dueState: null });
    portal('/operator/support', { 'GET /v1/operator/support/threads': () => ok({ threads: [waiting], nextCursor: null }) });
    expect(await screen.findByRole('link', { name: 'Messages' })).toBeInTheDocument();
  });

  it('lists threads in the server’s reply-by order, the clock state in words beside its colour', async () => {
    portal('/operator/support');
    const list = await screen.findByRole('list', { name: 'Messages' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveAttribute('data-due', 'late');
    expect(within(items[0]!).getByText('Late by 0 h 40 m')).toBeInTheDocument();
    expect(within(items[0]!).getByText(/P1/)).toBeInTheDocument();
    expect(within(items[0]!).getByText('Account security')).toBeInTheDocument();
    expect(items[1]).toHaveAttribute('data-due', 'due_soon');
    expect(within(items[1]!).getByText('1 h 10 m left')).toBeInTheDocument();
    expect(within(items[1]!).getByText(/Nour/)).toBeInTheDocument();
    expect(items[2]).toHaveAttribute('data-due', 'on_time');
    expect(within(items[2]!).getByText(/Unassigned/)).toBeInTheDocument();
    expect(within(items[2]!).getByText(/Sima Khoury/)).toBeInTheDocument();
  });

  it('flags a thread whose mail sender was not verified in its queue row (MUT-1510)', async () => {
    portal('/operator/support', { 'GET /v1/operator/support/threads': () => ok({ threads: [row({ unverifiedSender: true, requester: { kind: 'email', email: 'x@example.test', name: null, userId: null } })], nextCursor: null }) });
    const list = await screen.findByRole('list', { name: 'Messages' });
    expect(within(list).getByText('Sender not verified')).toBeInTheDocument();
  });

  it('shows no flag on a verified thread', async () => {
    portal('/operator/support');
    const list = await screen.findByRole('list', { name: 'Messages' });
    expect(within(list).queryByText('Sender not verified')).not.toBeInTheDocument();
  });

  it('asks the server for Mine, Unassigned, P1 and Closed', async () => {
    const { api, user, router } = portal('/operator/support');
    await screen.findByRole('list', { name: 'Messages' });
    await user.click(screen.getByRole('radio', { name: 'Mine' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.pathname === '/v1/operator/support/threads' && c.url.searchParams.get('filter') === 'mine')).toBe(true));
    expect(locationOf(router)).toBe('/operator/support?filter=mine');
    await user.click(screen.getByRole('radio', { name: 'P1' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.searchParams.get('filter') === 'p1')).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Closed' }));
    await waitFor(() => expect(api.calls.some((c) => c.url.searchParams.get('status') === 'closed')).toBe(true));
    expect(screen.getByRole('button', { name: 'Closed' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says Nothing here. when the filter has no thread, and offers Retry when the queue fails', async () => {
    let answer: Handler = () => ok({ threads: [], nextCursor: null });
    const { user } = portal('/operator/support', { 'GET /v1/operator/support/threads': (r) => answer(r) });
    expect(await screen.findByText('Nothing here.')).toBeInTheDocument();
    answer = () => fail(500, 'INTERNAL');
    await user.click(screen.getByRole('radio', { name: 'Mine' }));
    expect(await screen.findByRole('button', { name: /Retry|Try again/ })).toBeInTheDocument();
  });
});

describe('Operator › Messages: a thread (MUT-1385)', () => {
  it('opens from the queue as a drawer over it, and from the alert mail’s link', async () => {
    const { user, router } = portal('/operator/support');
    const list = await screen.findByRole('list', { name: 'Messages' });
    await user.click(within(list).getAllByRole('link')[2]!);
    expect(await drawer()).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/operator/support/${CALM}`);
    await user.click(within(await drawer()).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(locationOf(router)).toBe('/operator/support'));
  });

  it('shows the messages, a staff note apart from them, the context pack and the account in brief (no money)', async () => {
    portal(`/operator/support/${CALM}`);
    const dialog = within(await drawer());
    expect(await dialog.findByText('How do I add an expense?')).toBeInTheDocument();
    const note = dialog.getByText('Asked twice before').closest('li')!;
    expect(note).toHaveAttribute('data-kind', 'note');
    expect(within(note).getByText('Note')).toBeInTheDocument();
    const context = within(dialog.getByRole('region', { name: 'Context' }));
    expect(context.getByText('/p/$profileId/owed')).toBeInTheDocument();
    expect(context.getByText('0.13.0')).toBeInTheDocument();
    expect(context.getByText('req-1')).toBeInTheDocument();
    const account = within(dialog.getByRole('region', { name: 'Account' }));
    expect(account.getByText('2')).toBeInTheDocument();
    expect(account.getByRole('link', { name: 'Open account' })).toHaveAttribute('href', `/operator/accounts/${PERSON}`);
  });

  it('says the person removed the context, and a signed-out ask shows only the address', async () => {
    portal(`/operator/support/${CALM}`, {
      [`GET /v1/operator/support/threads/${CALM}`]: () => ok(thread({ context: null, account: null, requester: { kind: 'email', userId: null, email: 'dana@mail.example', name: null } })),
    });
    const dialog = within(await drawer());
    expect(await dialog.findByText('Removed by the person')).toBeInTheDocument();
    expect(dialog.getAllByText('dana@mail.example').length).toBeGreaterThan(0);
    expect(dialog.queryByRole('link', { name: 'Open account' })).toBeNull();
  });

  it('shows the incident procedure on a security thread', async () => {
    portal(`/operator/support/${CALM}`, {
      [`GET /v1/operator/support/threads/${CALM}`]: () => ok(thread({ category: 'security', priority: 'P1', incidentLink: 'https://docs.example/incident' })),
    });
    const dialog = within(await screen.findByRole('dialog', { name: 'Account security' }));
    expect(await dialog.findByRole('link', { name: 'Incident procedure' })).toHaveAttribute('href', 'https://docs.example/incident');
  });

  it('replies: the reply goes to the server as a reply, and says it went in app and by email', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, {
      [`POST /v1/operator/support/threads/${CALM}/messages`]: (r) =>
        ok(thread({ status: 'waiting_on_person', dueState: null, messages: [...thread().messages, { id: 'aaaaaaaa-0000-4000-8000-000000000003', authorKind: 'staff', authorName: 'Nour', kind: 'reply', body: (r.body as { body: string }).body, draftUsed: false, createdAt: NOW.toISOString() }] }), 201),
    });
    const dialog = within(await drawer());
    await user.type(await dialog.findByRole('textbox', { name: 'Message' }), 'From Expenses, press Add.');
    await user.click(dialog.getByRole('button', { name: 'Send' }));
    expect(await dialog.findByText('Sent in app and by email')).toBeInTheDocument();
    const post = api.calls.find((c) => c.method === 'POST' && c.url.pathname.endsWith('/messages'))!;
    expect(post.body).toEqual({ kind: 'reply', body: 'From Expenses, press Add.' });
    expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('');
    expect(dialog.getByText('Waiting on person')).toBeInTheDocument();
  });

  it('adds a staff note with the Note switch, and keeps the text when sending fails', async () => {
    let answer: Handler = () => fail(500, 'INTERNAL');
    const { api, user } = portal(`/operator/support/${CALM}`, { [`POST /v1/operator/support/threads/${CALM}/messages`]: (r) => answer(r) });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('radio', { name: 'Note' }));
    await user.type(dialog.getByRole('textbox', { name: 'Message' }), 'Check the import');
    await user.click(dialog.getByRole('button', { name: 'Add note' }));
    expect(await dialog.findByText('Not sent.')).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('Check the import');
    answer = () => ok(thread(), 201);
    await user.click(dialog.getByRole('button', { name: 'Add note' }));
    await waitFor(() => expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue(''));
    const posts = api.calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/messages'));
    expect(posts.at(-1)!.body).toEqual({ kind: 'note', body: 'Check the import' });
  });

  it('inserts a saved reply in the thread’s language, to edit before sending', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`);
    const dialog = within(await drawer());
    await user.selectOptions(await dialog.findByRole('combobox', { name: 'Saved replies' }), SAVED);
    expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('من المصاريف اضغط إضافة.');
    expect(api.calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('takes the thread, and unassigns it', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, {
      [`POST /v1/operator/support/threads/${CALM}/assign`]: (r) => ok(thread({ ownerId: (r.body as { ownerId: string | null }).ownerId, ownerName: (r.body as { ownerId: string | null }).ownerId ? 'Nour' : null })),
    });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('button', { name: 'Take' }));
    expect(await dialog.findByRole('button', { name: 'Unassign' })).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Unassign' }));
    expect(await dialog.findByRole('button', { name: 'Take' })).toBeInTheDocument();
    const assigns = api.calls.filter((c) => c.url.pathname.endsWith('/assign')).map((c) => c.body);
    expect(assigns).toEqual([{ ownerId: ME_ID }, { ownerId: null }]);
  });

  it('changes the priority', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, { [`POST /v1/operator/support/threads/${CALM}/priority`]: () => ok(thread({ priority: 'P1' })) });
    const dialog = within(await drawer());
    await user.selectOptions(await dialog.findByRole('combobox', { name: 'Priority' }), 'P1');
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/priority'))?.body).toEqual({ priority: 'P1' }));
  });

  it('closes only with an outcome, and a closed thread can be reopened', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, {
      [`POST /v1/operator/support/threads/${CALM}/status`]: (r) => {
        const body = r.body as { status: Thread['status']; outcome?: Thread['outcome'] };
        return ok(thread({ status: body.status, outcome: body.outcome ?? null, dueState: body.status === 'open' ? 'on_time' : null }));
      },
    });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('button', { name: 'Close thread…' }));
    const ending = within(dialog.getByRole('radiogroup', { name: 'How did it end?' }));
    expect(dialog.getByRole('button', { name: 'Close thread' })).toBeDisabled();
    await user.click(ending.getByRole('radio', { name: 'Guide written' }));
    await user.click(dialog.getByRole('button', { name: 'Close thread' }));
    expect(await dialog.findByText('Closed · Guide written')).toBeInTheDocument();
    expect(dialog.queryByRole('textbox', { name: 'Message' })).toBeNull();
    await user.click(dialog.getByRole('button', { name: 'Reopen' }));
    expect(await dialog.findByRole('textbox', { name: 'Message' })).toBeInTheDocument();
    expect(api.calls.filter((c) => c.url.pathname.endsWith('/status')).map((c) => c.body)).toEqual([{ status: 'closed', outcome: 'guide' }, { status: 'open' }]);
  });
});

describe('Operator › Messages: desk settings and saved replies (MUT-1385)', () => {
  it('saves the working hours, the name on replies and the hourly cost, keeping what it doesn’t show', async () => {
    const { api, user } = portal('/operator/support', { 'PUT /v1/operator/support/settings': (r) => ok({ ...SETTINGS, ...(r.body as object) }) });
    await user.click(await screen.findByRole('button', { name: 'Desk settings' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Desk settings' }));
    await user.click(await dialog.findByRole('checkbox', { name: 'Sunday' }));
    const end = dialog.getByLabelText('Ends');
    await user.clear(end);
    await user.type(end, '16:00');
    await user.selectOptions(dialog.getByRole('combobox', { name: 'Name on replies' }), 'first_name');
    const cost = dialog.getByRole('spinbutton', { name: 'Hourly cost (₪)' });
    await user.clear(cost);
    await user.type(cost, '75');
    await user.type(dialog.getByRole('textbox', { name: 'Holidays' }), '2026-12-25');
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect(api.calls.find((c) => c.method === 'PUT')!.body).toEqual({
      timezone: 'Asia/Jerusalem',
      workingDays: [0, 1, 2, 3, 4, 5],
      startMinute: 540,
      endMinute: 960,
      holidays: ['2026-12-25'],
      replyName: 'first_name',
      retentionMonths: 24,
      screenshotRetentionMonths: 12,
      hourlyCostMinor: 7500,
      callAllowance: { starter: 0, solo: null, business: 1, firm: 4 },
    });
    expect(await dialog.findByText('Saved')).toBeInTheDocument();
  });

  it('adds a saved reply in more than one language, and removes one', async () => {
    const { api, user } = portal('/operator/support', {
      'POST /v1/operator/support/saved-replies': (r) => ok({ ...SAVED_REPLY, id: '66666666-aaaa-4aaa-8aaa-666666666666', ...(r.body as object) }, 201),
      [`DELETE /v1/operator/support/saved-replies/${SAVED}`]: () => new Response(null, { status: 204 }),
    });
    await user.click(await screen.findByRole('button', { name: 'Desk settings' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Desk settings' }));
    const replies = within(await dialog.findByRole('region', { name: 'Saved replies' }));
    expect(await replies.findByText('Add an expense')).toBeInTheDocument();
    await user.type(replies.getByRole('textbox', { name: 'Title' }), 'Reset password');
    await user.type(replies.getByRole('textbox', { name: 'Arabic' }), 'من صفحة الدخول');
    await user.type(replies.getByRole('textbox', { name: 'English' }), 'From the sign-in page');
    await user.click(replies.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST')?.body).toEqual({ title: 'Reset password', body: { ar: 'من صفحة الدخول', en: 'From the sign-in page' } }));
    await user.click(replies.getByRole('button', { name: 'Remove Add an expense' }));
    await waitFor(() => expect(api.count(`DELETE /v1/operator/support/saved-replies/${SAVED}`)).toBe(1));
  });
});

describe('Operator › Messages: Draft a reply (MUT-1386)', () => {
  const DRAFT = `POST /v1/operator/support/threads/${CALM}/draft`;
  const draft = (over: Partial<Schemas['SupportDraft']> = {}): Schemas['SupportDraft'] => ({
    text: 'من المصاريف اضغط إضافة، ثم صوّر الإيصال.',
    sources: [{ guideId: 'add-expense', title: 'Add an expense' }],
    refused: null,
    locale: 'ar',
    ...over,
  });

  it('puts the draft in the reply box with its sources, and the reply sent from it says draftUsed', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, { [DRAFT]: () => ok(draft()), [`POST /v1/operator/support/threads/${CALM}/messages`]: () => ok(thread(), 201) });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('radio', { name: 'Note' }));
    await user.click(dialog.getByRole('button', { name: 'Draft' }));
    expect(await dialog.findByRole('textbox', { name: 'Message' })).toHaveValue('من المصاريف اضغط إضافة، ثم صوّر الإيصال.');
    expect(dialog.getByRole('radio', { name: 'Reply' })).toBeChecked();
    expect(dialog.getByRole('button', { name: 'Add an expense' })).toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname.endsWith('/messages'))).toBe(false);
    await user.click(dialog.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/messages'))?.body).toEqual({ kind: 'reply', body: 'من المصاريف اضغط إضافة، ثم صوّر الإيصال.', draftUsed: true }));
  });

  it('adds the draft under what is already written, never over it', async () => {
    const { user } = portal(`/operator/support/${CALM}`, { [DRAFT]: () => ok(draft()) });
    const dialog = within(await drawer());
    await user.type(await dialog.findByRole('textbox', { name: 'Message' }), 'Hello Sima');
    await user.click(dialog.getByRole('button', { name: 'Draft' }));
    await waitFor(() => expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('Hello Sima\n\nمن المصاريف اضغط إضافة، ثم صوّر الإيصال.'));
  });

  it('shows a refusal’s reason and leaves the box empty', async () => {
    const { user } = portal(`/operator/support/${CALM}`, { [DRAFT]: () => ok(draft({ text: null, sources: [], refused: 'tax_advice' })) });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('button', { name: 'Draft' }));
    expect(await dialog.findByText('No draft: tax advice.')).toBeInTheDocument();
    expect(dialog.getByRole('textbox', { name: 'Message' })).toHaveValue('');
  });

  it('hides the button when drafts are off (404), and says one a minute on 429', async () => {
    let answer: Handler = () => fail(429, 'RATE_LIMITED');
    const { user } = portal(`/operator/support/${CALM}`, { [DRAFT]: (r) => answer(r) });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('button', { name: 'Draft' }));
    expect(await dialog.findByText('One draft a minute.')).toBeInTheDocument();
    answer = () => fail(404, 'NOT_FOUND');
    await user.click(dialog.getByRole('button', { name: 'Draft' }));
    await waitFor(() => expect(dialog.queryByRole('button', { name: 'Draft' })).toBeNull());
  });
});

describe('Operator › Messages: calls (MUT-1245)', () => {
  const OFFER = `POST /v1/operator/support/threads/${CALM}/calls`;
  const callRow = (over: Partial<Schemas['OperatorSupportCall']> = {}): Schemas['OperatorSupportCall'] => ({
    id: '77777777-aaaa-4aaa-8aaa-777777777777',
    messageId: null,
    kind: 'callback',
    status: 'offered',
    link: null,
    slots: ['2026-12-15T08:00:00.000Z'],
    slotAt: null,
    pickedAt: null,
    phone: null,
    quoteMinor: null,
    quoteCurrency: null,
    outcomeNote: null,
    exception: false,
    createdAt: '2026-12-08T09:00:00.000Z',
    ...over,
  });

  it('says what the plan includes and offers the suggested Tuesday and Thursday times', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, { [OFFER]: () => ok(thread(), 201) });
    const dialog = within(await drawer());
    expect(await dialog.findByText('Business · 1 a quarter · used 0')).toBeInTheDocument();
    expect(dialog.getByLabelText('Time 1')).toHaveValue(toLocalInput('2026-12-15T08:00:00.000Z'));
    await user.click(dialog.getByRole('button', { name: 'Offer' }));
    await waitFor(() => expect(api.count(OFFER)).toBe(1));
    const body = api.calls.find((c) => c.url.pathname.endsWith('/calls'))!.body as { kind: string; slots: string[]; exception: boolean };
    expect(body.kind).toBe('callback');
    expect(body.slots).toHaveLength(3);
    expect(body.exception).toBe(false);
  });

  it('past the allowance the refusal shows with one tap to send the plain reply; Exception offers anyway', async () => {
    const REPLY = 'Calls aren’t included in your plan.';
    let refuse = true;
    const { api, user } = portal(`/operator/support/${CALM}`, {
      [OFFER]: () => (refuse ? fail(409, 'CALL_NOT_IN_PLAN', { plan: 'business', allowance: 1, used: 1, reply: REPLY }) : ok(thread(), 201)),
      [`POST /v1/operator/support/threads/${CALM}/messages`]: () => ok(thread(), 201),
    });
    const dialog = within(await drawer());
    await user.click(await dialog.findByRole('button', { name: 'Offer' }));
    expect(await dialog.findByText(/Not in this plan\./)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Send plain reply' }));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/messages'))?.body).toEqual({ kind: 'reply', body: REPLY }));
    refuse = false;
    await user.click(dialog.getByRole('checkbox', { name: 'Exception' }));
    await user.click(dialog.getByRole('button', { name: 'Offer' }));
    await waitFor(() => expect(api.count(OFFER)).toBe(2));
    expect((api.calls.filter((c) => c.url.pathname.endsWith('/calls')).at(-1)!.body as { exception: boolean }).exception).toBe(true);
  });

  it('an on-site quote is a note with an amount, never a booking: no times, no Exception', async () => {
    const { api, user } = portal(`/operator/support/${CALM}`, { [OFFER]: () => ok(thread(), 201) });
    const dialog = within(await drawer());
    await user.selectOptions(await dialog.findByRole('combobox', { name: 'Type' }), 'onsite');
    expect(dialog.queryByLabelText('Time 1')).toBeNull();
    expect(dialog.queryByRole('checkbox', { name: 'Exception' })).toBeNull();
    await user.type(dialog.getByRole('spinbutton', { name: 'Quote' }), '450');
    await user.click(dialog.getByRole('button', { name: 'Add quote' }));
    await waitFor(() => expect(api.count(OFFER)).toBe(1));
    expect(api.calls.find((c) => c.url.pathname.endsWith('/calls'))!.body).toEqual({ kind: 'onsite', quoteMinor: 45000, quoteCurrency: 'ILS' });
  });

  it('records the booked time of an online call and the outcome of a call', async () => {
    const online = callRow({ id: '88888888-aaaa-4aaa-8aaa-888888888888', kind: 'online', link: 'https://calendar.app.google/x', slots: [] });
    const BOOKED = `POST /v1/operator/support/calls/${online.id}/booked`;
    const OUTCOME = `POST /v1/operator/support/calls/${online.id}/outcome`;
    const { api, user } = portal(`/operator/support/${CALM}`, {
      [`GET /v1/operator/support/threads/${CALM}`]: () => ok(thread({ calls: [online] })),
      [BOOKED]: () => ok(thread({ calls: [{ ...online, status: 'booked' }] })),
      [OUTCOME]: () => ok(thread({ calls: [{ ...online, status: 'held' }] })),
    });
    const dialog = within(await drawer());
    const panel = within(await dialog.findByRole('region', { name: 'Calls' }));
    await user.type(panel.getByLabelText('Booked for'), '2026-12-16T10:30');
    await user.click(panel.getAllByRole('button', { name: 'Save' })[0]!);
    await waitFor(() => expect(api.count(BOOKED)).toBe(1));
    expect(api.calls.find((c) => c.url.pathname.endsWith('/booked'))!.body).toEqual({ slotAt: new Date('2026-12-16T10:30').toISOString() });
    await user.type(panel.getByLabelText('Note'), 'Sorted');
    await user.click(panel.getAllByRole('button', { name: 'Save' }).at(-1)!);
    await waitFor(() => expect(api.count(OUTCOME)).toBe(1));
    expect(api.calls.find((c) => c.url.pathname.endsWith('/outcome'))!.body).toEqual({ outcome: 'held', note: 'Sorted' });
  });

  it('desk settings carry the plans’ calls a quarter as editable data', async () => {
    const { api, user } = portal('/operator/support', { 'PUT /v1/operator/support/settings': (r) => ok({ ...SETTINGS, ...(r.body as object) }) });
    await user.click(await screen.findByRole('button', { name: 'Desk settings' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Desk settings' }));
    const solo = await dialog.findByRole('spinbutton', { name: 'Solo' });
    expect(solo).toHaveValue(null);
    await user.type(solo, '2');
    const business = dialog.getByRole('spinbutton', { name: 'Business' });
    await user.clear(business);
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PUT')).toBe(true));
    expect((api.calls.find((c) => c.method === 'PUT')!.body as { callAllowance: unknown }).callAllowance).toEqual({ starter: 0, solo: 2, business: null, firm: 4 });
  });
});
