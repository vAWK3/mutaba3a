import { describe, expect, it } from 'vitest';
import { OPERATOR_STEP_UP_WINDOW_MS } from '../auth/step-up.js';
import { ownedProfilesOf } from '../personal-profile.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import type { SupportEvents } from '../support/service.js';
import { get, harness, json, minutes, operator, passwordSignIn, person, post, read, SAME_ORIGIN, stepUp, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): the support desk's API. The harness clock is Tuesday 2026-10-27 09:00 UTC, 11:00
 * in Jerusalem (winter time since 25 October): a P2 opened then is due Wednesday 11:00 (09:00Z), a P1 the same day
 * at 15:00 (13:00Z).
 */
let keySeq = 0;
const key = () => ({ 'idempotency-key': `support-test-${++keySeq}` });
const ON = { supportDesk: true } as const;

async function signedIn(h: Harness) {
  const p = await person(h);
  return { ...p, token: await passwordSignIn(h, p.email, p.password) };
}

const ask = (h: Harness, token: string, body: Loose) => h.app.request('/v1/support/threads', json(body, withSession(token, { ...SAME_ORIGIN, ...key() })));
const personMessage = (h: Harness, token: string, id: string, body: string) => h.app.request(`/v1/support/threads/${id}/messages`, json({ body }, withSession(token, { ...SAME_ORIGIN, ...key() })));
const askPublic = (h: Harness, body: Loose, headers: Record<string, string> = SAME_ORIGIN) => h.app.request('/v1/support/public', json(body, headers));
const staff = (h: Harness, token: string, id: string, body: Loose) => post(h, `/v1/operator/support/threads/${id}/messages`, token, body);
const status = (h: Harness, token: string, id: string, body: Loose) => post(h, `/v1/operator/support/threads/${id}/status`, token, body);
const PUBLIC = { email: 'Someone@Example.test', category: 'signin', body: 'I cannot sign in', turnstileToken: 'ok' };

function recordingEvents() {
  const seen: { name: string; payload: Record<string, unknown> }[] = [];
  const events: SupportEvents = {
    threadOpened: (payload) => seen.push({ name: 'support_thread_opened', payload }),
    firstReply: (payload) => seen.push({ name: 'support_first_reply', payload }),
    threadClosed: (payload) => seen.push({ name: 'support_thread_closed', payload }),
    draftRequested: (payload) => seen.push({ name: 'support_draft_requested', payload }),
    draftUsed: (payload) => seen.push({ name: 'support_draft_used', payload }),
    callOffered: (payload) => seen.push({ name: 'support_call_offered', payload }),
    callPicked: (payload) => seen.push({ name: 'support_call_picked', payload }),
    callOutcome: (payload) => seen.push({ name: 'support_call_outcome', payload }),
  };
  return { seen, events };
}

describe('Support desk: the switch (MUT-1240 AC 11)', () => {
  it('off by default: the person and public routes answer 404; the operator desk still works', async () => {
    const h = harness();
    const p = await signedIn(h);
    expect((await ask(h, p.token, { category: 'how_to', body: 'Hi' })).status).toBe(404);
    expect((await get(h, '/v1/support/threads', p.token)).status).toBe(404);
    expect((await askPublic(h, PUBLIC)).status).toBe(404);
    const me = await read(await get(h, '/v1/me', p.token));
    expect(me.user.features).not.toContain('support');
    const op = await operator(h);
    expect((await get(h, '/v1/operator/support/threads', op.token)).status).toBe(200);
  });

  it('on: /v1/me names `support` in features', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    expect((await read(await get(h, '/v1/me', p.token))).user.features).toContain('support');
  });
});

describe('Support desk: supportUnread on /v1/me (MUT-1464, ADR-479)', () => {
  const meOf = async (h: Harness, token: string) => read(await get(h, '/v1/me', token));
  const countCalls = (h: Harness) => {
    const calls = { n: 0 };
    const real = h.store.support.hasUnreadReply;
    h.store.support.hasUnreadReply = async (...args) => {
      calls.n += 1;
      return real(...args);
    };
    return calls;
  };

  it('off: the field is absent and no query runs', async () => {
    const h = harness();
    const p = await signedIn(h);
    const calls = countCalls(h);
    expect(await meOf(h, p.token)).not.toHaveProperty('supportUnread');
    expect(calls.n).toBe(0);
  });

  it('on: false with no threads, true after a staff reply, false after seen; one query per /v1/me', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const calls = countCalls(h);
    expect((await meOf(h, p.token)).supportUnread).toBe(false);
    expect(calls.n).toBe(1);
    const a = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    const b = await read(await ask(h, p.token, { category: 'money', body: 'Total?' }));
    expect((await meOf(h, p.token)).supportUnread).toBe(false);
    minutes(h, 5);
    await staff(h, op.token, a.id, { kind: 'reply', body: 'Tap Add.' });
    minutes(h, 5);
    await staff(h, op.token, b.id, { kind: 'reply', body: 'Checking.' });
    expect((await meOf(h, p.token)).supportUnread).toBe(true);
    await post(h, `/v1/support/threads/${a.id}/seen`, p.token);
    expect((await meOf(h, p.token)).supportUnread).toBe(true);
    await post(h, `/v1/support/threads/${b.id}/seen`, p.token);
    expect((await meOf(h, p.token)).supportUnread).toBe(false);
    minutes(h, 5);
    await staff(h, op.token, a.id, { kind: 'reply', body: 'More.' });
    expect((await meOf(h, p.token)).supportUnread).toBe(true);
  });

  it('a staff note never makes it true, and another person’s reply never counts', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const other = await signedIn(h);
    const op = await operator(h);
    const mine = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    const theirs = await read(await ask(h, other.token, { category: 'how_to', body: 'Hi' }));
    minutes(h, 5);
    await staff(h, op.token, mine.id, { kind: 'note', body: 'internal' });
    await staff(h, op.token, theirs.id, { kind: 'reply', body: 'Hello' });
    expect((await meOf(h, p.token)).supportUnread).toBe(false);
    expect((await meOf(h, other.token)).supportUnread).toBe(true);
  });
});

describe('Support desk: a person’s threads (MUT-1240 AC 2, 4, 5, 6)', () => {
  it('opens a thread with a priority from its category and a reply-by in working hours', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const res = await ask(h, p.token, { category: 'how_to', body: 'How do I add an expense?' });
    expect(res.status).toBe(201);
    const thread = await read(res);
    expect(thread).toMatchObject({ category: 'how_to', status: 'open', replyBy: '2026-10-28T09:00:00.000Z', firstReplyAt: null, unread: false });
    expect(thread.messages).toEqual([expect.objectContaining({ from: 'you', body: 'How do I add an expense?', staffName: null, fromTeam: false })]);
    expect(thread).not.toHaveProperty('priority');
    const p1 = await read(await ask(h, p.token, { category: 'money', body: 'A total looks wrong' }));
    expect(p1.replyBy).toBe('2026-10-27T13:00:00.000Z');
  });

  it('needs an Idempotency-Key, and a retry replays the first thread', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    expect((await h.app.request('/v1/support/threads', json({ category: 'other', body: 'x' }, withSession(p.token)))).status).toBe(422);
    const headers = withSession(p.token, { ...SAME_ORIGIN, 'idempotency-key': 'same-key-123' });
    const first = await read(await h.app.request('/v1/support/threads', json({ category: 'other', body: 'x' }, headers)));
    const again = await read(await h.app.request('/v1/support/threads', json({ category: 'other', body: 'x' }, headers)));
    expect(again.id).toBe(first.id);
    expect((await read(await get(h, '/v1/support/threads', p.token))).threads).toHaveLength(1);
  });

  it('caps the body at 5,000 characters and refuses an empty one', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    expect((await ask(h, p.token, { category: 'other', body: 'x'.repeat(5001) })).status).toBe(422);
    expect((await ask(h, p.token, { category: 'other', body: '   ' })).status).toBe(422);
    expect((await ask(h, p.token, { category: 'other', body: 'x'.repeat(5000) })).status).toBe(201);
  });

  it('a profile that is not the person’s answers 404', async () => {
    const h = harness(ON);
    const a = await signedIn(h);
    const b = await signedIn(h);
    const [bProfile] = await ownedProfilesOf(h.store, b.id);
    expect((await ask(h, a.token, { category: 'other', body: 'x', profileId: bProfile!.id })).status).toBe(404);
    const [own] = await ownedProfilesOf(h.store, a.id);
    expect((await ask(h, a.token, { category: 'other', body: 'x', profileId: own!.id })).status).toBe(201);
  });

  it('someone else’s thread answers 404 for every person route', async () => {
    const h = harness(ON);
    const a = await signedIn(h);
    const b = await signedIn(h);
    const { id } = await read(await ask(h, a.token, { category: 'other', body: 'mine' }));
    expect((await get(h, `/v1/support/threads/${id}`, b.token)).status).toBe(404);
    expect((await personMessage(h, b.token, id, 'hi')).status).toBe(404);
    expect((await post(h, `/v1/support/threads/${id}/seen`, b.token)).status).toBe(404);
    expect((await read(await get(h, '/v1/support/threads', b.token))).threads).toEqual([]);
    expect((await get(h, '/v1/support/threads/00000000-0000-4000-8000-000000000000', a.token)).status).toBe(404);
  });

  it('keeps only the allowed context keys; plan and locale come from the server; null stays null', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const withContext = await read(await ask(h, p.token, { category: 'other', body: 'x', context: { route: '/p/1/expenses', platform: 'web', plan: 'firm', amount: 900, customerName: 'Acme' } }));
    const removed = await read(await ask(h, p.token, { category: 'other', body: 'y', context: null }));
    const a = await read(await get(h, `/v1/operator/support/threads/${withContext.id}`, op.token));
    expect(a.context).toEqual({ route: '/p/1/expenses', platform: 'web', plan: expect.any(String), locale: expect.any(String) });
    expect(a.context.plan).not.toBe('firm');
    expect((await read(await get(h, `/v1/operator/support/threads/${removed.id}`, op.token))).context).toBeNull();
  });

  it('a security thread carries the incident procedure link', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'security', body: 'Someone else signed in' }));
    expect(await read(await get(h, `/v1/operator/support/threads/${id}`, op.token))).toMatchObject({ priority: 'P1', incidentLink: 'docs/operations/incident-procedure.md' });
  });
});

describe('Support desk: the signed-out Ask (MUT-1240 AC 3)', () => {
  it('creates a thread with the address only after a valid Turnstile token, and says nothing of it back', async () => {
    const h = harness(ON);
    expect((await askPublic(h, { ...PUBLIC, turnstileToken: 'bad' })).status).toBe(403);
    const res = await askPublic(h, PUBLIC);
    expect(res.status).toBe(202);
    expect(await read(res)).toEqual({ received: true, replyBy: '2026-10-27T13:00:00.000Z' });
    const op = await operator(h);
    const queue = await read(await get(h, '/v1/operator/support/threads', op.token));
    expect(queue.threads).toHaveLength(1);
    expect(queue.threads[0]).toMatchObject({ requester: { kind: 'email', email: 'someone@example.test', userId: null }, channel: 'web', priority: 'P1' });
  });

  it('needs the portal’s own origin', async () => {
    const h = harness(ON);
    expect((await askPublic(h, PUBLIC, { origin: 'https://evil.example' })).status).toBe(403);
  });

  it('is ip-limited: 429 with Retry-After past the limit', async () => {
    const h = harness({ ...ON, supportPublicLimiter: new SlidingWindowRateLimiter(2, 3_600_000) });
    expect((await askPublic(h, PUBLIC)).status).toBe(202);
    expect((await askPublic(h, PUBLIC)).status).toBe(202);
    const limited = await askPublic(h, PUBLIC);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
  });

  it('caps the body at 5,000 characters', async () => {
    const h = harness(ON);
    expect((await askPublic(h, { ...PUBLIC, body: 'x'.repeat(5001) })).status).toBe(422);
  });
});

describe('Support desk: the operator’s desk (MUT-1240 AC 7, 10)', () => {
  it('lists the queue earliest reply-by first, with the mine, unassigned and p1 filters', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const idea = await read(await ask(h, p.token, { category: 'idea', body: 'An idea' }));
    minutes(h, 5);
    const signin = await read(await ask(h, p.token, { category: 'signin', body: 'Locked out' }));
    const all = await read(await get(h, '/v1/operator/support/threads', op.token));
    expect(all.threads.map((t: Loose) => t.id)).toEqual([signin.id, idea.id]);
    expect(all.threads[0]).toMatchObject({ priority: 'P1', dueState: 'on_time', ownerId: null, requester: { kind: 'account', email: p.email } });
    expect((await read(await get(h, '/v1/operator/support/threads?filter=p1', op.token))).threads.map((t: Loose) => t.id)).toEqual([signin.id]);
    expect((await post(h, `/v1/operator/support/threads/${idea.id}/assign`, op.token, { ownerId: op.id })).status).toBe(200);
    expect((await read(await get(h, '/v1/operator/support/threads?filter=mine', op.token))).threads.map((t: Loose) => t.id)).toEqual([idea.id]);
    expect((await read(await get(h, '/v1/operator/support/threads?filter=unassigned', op.token))).threads.map((t: Loose) => t.id)).toEqual([signin.id]);
    const page = await read(await get(h, '/v1/operator/support/threads?limit=1', op.token));
    expect(page.threads).toHaveLength(1);
    expect((await read(await get(h, `/v1/operator/support/threads?limit=1&cursor=${page.nextCursor}`, op.token))).threads.map((t: Loose) => t.id)).toEqual([idea.id]);
  });

  it('only an operator can own a thread', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'other', body: 'x' }));
    expect((await post(h, `/v1/operator/support/threads/${id}/assign`, op.token, { ownerId: p.id })).status).toBe(422);
  });

  it('the thread holds its context and the account in brief: no money, no customer names', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'billing', body: 'Invoice question' }));
    const detail = await read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
    expect(detail.account).toEqual({ plan: expect.any(String), createdAt: expect.any(String), profileCount: 1 });
    expect(detail.messages).toEqual([expect.objectContaining({ authorKind: 'person', authorName: 'Basel Sader', kind: 'message' })]);
  });

  it('a reply sets the first reply and waits on the person; a note stays staff-only', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    minutes(h, 30);
    expect((await staff(h, op.token, id, { kind: 'note', body: 'Check their plan first' })).status).toBe(201);
    let mine = await read(await get(h, `/v1/support/threads/${id}`, p.token));
    expect(mine.messages).toHaveLength(1);
    expect(mine.status).toBe('open');
    const replied = await read(await staff(h, op.token, id, { kind: 'reply', body: 'Open Expenses and tap Add.' }));
    expect(replied).toMatchObject({ status: 'waiting_on_person', firstReplyAt: '2026-10-27T09:30:00.000Z' });
    mine = await read(await get(h, `/v1/support/threads/${id}`, p.token));
    expect(mine.messages.map((m: Loose) => m.from)).toEqual(['you', 'staff']);
    expect(mine.messages[1]).toMatchObject({ staffName: null, fromTeam: true }); // the team, never the staff member
    expect(JSON.stringify(mine)).not.toContain('Basel');
    expect(mine.unread).toBe(true);
    expect(JSON.stringify(mine)).not.toContain('Check their plan first');
    expect((await post(h, `/v1/support/threads/${id}/seen`, p.token)).status).toBe(204);
    expect((await read(await get(h, '/v1/support/threads', p.token))).threads[0]).toMatchObject({ unread: false, preview: 'Open Expenses and tap Add.' });
    minutes(h, 10);
    await staff(h, op.token, id, { kind: 'reply', body: 'And one more thing.' });
    expect((await read(await get(h, `/v1/operator/support/threads/${id}`, op.token))).firstReplyAt).toBe('2026-10-27T09:30:00.000Z');
  });

  it('closing needs an outcome (409); a person’s message reopens a closed thread with a new reply-by', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    await staff(h, op.token, id, { kind: 'reply', body: 'Like this.' });
    const refused = await status(h, op.token, id, { status: 'closed' });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error.code).toBe('SUPPORT_OUTCOME_REQUIRED');
    expect(await read(await status(h, op.token, id, { status: 'closed', outcome: 'answer' }))).toMatchObject({ status: 'closed', outcome: 'answer' });
    minutes(h, 60 * 24); // Wednesday 11:00 local; both sessions have idled out
    const fresh = await passwordSignIn(h, p.email, p.password);
    const reopened = await read(await personMessage(h, fresh, id, 'It happened again'));
    expect(reopened).toMatchObject({ status: 'open', replyBy: '2026-10-29T09:00:00.000Z' });
    expect((await read(await get(h, '/v1/support/threads', fresh))).threads[0]).toMatchObject({ status: 'open' });
  });

  it('a priority change moves the reply-by', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'other', body: 'x' }));
    expect(await read(await post(h, `/v1/operator/support/threads/${id}/priority`, op.token, { priority: 'P1' }))).toMatchObject({ priority: 'P1', replyBy: '2026-10-27T13:00:00.000Z' });
  });

  it('saved replies: add, list, remove', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const created = await read(await post(h, '/v1/operator/support/saved-replies', op.token, { title: 'Reset password', body: { ar: 'افتح الرابط', en: 'Open the link', he: '' } }));
    expect(created.body).toEqual({ ar: 'افتح الرابط', en: 'Open the link' });
    expect((await read(await get(h, '/v1/operator/support/saved-replies', op.token))).replies).toHaveLength(1);
    expect((await post(h, '/v1/operator/support/saved-replies', op.token, { title: 'Empty', body: { en: ' ' } })).status).toBe(422);
    expect((await h.app.request(`/v1/operator/support/saved-replies/${created.id}`, { method: 'DELETE', headers: withSession(op.token) })).status).toBe(204);
    expect((await h.app.request(`/v1/operator/support/saved-replies/${created.id}`, { method: 'DELETE', headers: withSession(op.token) })).status).toBe(404);
  });

  it('settings: the defaults, a change that applies to new threads, and refusals', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const defaults = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect(defaults).toEqual({ timezone: 'Asia/Jerusalem', workingDays: [1, 2, 3, 4, 5], startMinute: 540, endMinute: 1020, holidays: [], replyName: 'team', retentionMonths: 24, screenshotRetentionMonths: 12, hourlyCostMinor: 6000, callAllowance: { starter: 0, solo: null, business: 1, firm: 4 }, updatedAt: null });
    const put = (body: Loose) => h.app.request('/v1/operator/support/settings', json(body, withSession(op.token), 'PUT'));
    expect((await put({ ...defaults, updatedAt: undefined, workingDays: [] })).status).toBe(422);
    expect((await put({ ...defaults, updatedAt: undefined, endMinute: 500 })).status).toBe(422);
    expect((await put({ ...defaults, updatedAt: undefined, timezone: 'Mars/Olympus' })).status).toBe(422);
    expect((await put({ ...defaults, updatedAt: undefined, holidays: ['2026-10-27'] })).status).toBe(200);
    const { replyBy } = await read(await ask(h, p.token, { category: 'money', body: 'x' }));
    expect(replyBy).toBe('2026-10-28T11:00:00.000Z'); // today is a holiday: Wednesday 09:00 + 4 h
  });

  it('the name on replies: the team by default (people see no staff name); a support name or first name by setting', async () => {
    const h = harness(ON);
    const op = await operator(h);
    expect(await read(await get(h, '/v1/operator/support/name', op.token))).toEqual({ supportName: null, shownAs: null });
    expect(await read(await h.app.request('/v1/operator/support/name', json({ supportName: 'Rami' }, withSession(op.token), 'PUT')))).toEqual({ supportName: 'Rami', shownAs: null });
    const defaults = await read(await get(h, '/v1/operator/support/settings', op.token));
    const put = (body: Loose) => h.app.request('/v1/operator/support/settings', json(body, withSession(op.token), 'PUT'));
    expect((await put({ ...defaults, updatedAt: undefined, replyName: 'first_name' })).status).toBe(200);
    expect(await read(await get(h, '/v1/operator/support/name', op.token))).toEqual({ supportName: 'Rami', shownAs: 'Rami' });
    const p = await signedIn(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    await staff(h, op.token, id, { kind: 'reply', body: 'Like this.' });
    expect((await read(await get(h, `/v1/support/threads/${id}`, p.token))).messages[1]).toMatchObject({ staffName: 'Rami', fromTeam: false });
    expect((await put({ ...defaults, updatedAt: undefined, replyName: 'nickname' })).status).toBe(422);
  });

  it('the console still shows which staff member replied under the team name', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    await staff(h, op.token, id, { kind: 'reply', body: 'Like this.' });
    const detail = await read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
    expect(detail.messages[1]).toMatchObject({ authorKind: 'staff', authorName: 'Basel' });
  });
});

describe('Support desk: step-up, audit, events (MUT-1240 AC 8, 9, 12)', () => {
  it('support writes need no step-up; every other operator write still does', async () => {
    const h = harness({ ...ON, productNews: { enabled: false, hebrew: false } });
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'other', body: 'x' }));
    h.clock.now = new Date(h.clock.now.getTime() + OPERATOR_STEP_UP_WINDOW_MS + 60_000);
    expect((await staff(h, op.token, id, { kind: 'reply', body: 'Hello' })).status).toBe(201);
    expect((await status(h, op.token, id, { status: 'closed', outcome: 'answer' })).status).toBe(200);
    expect((await post(h, '/v1/operator/support/saved-replies', op.token, { title: 't', body: { en: 'x' } })).status).toBe(201);
    const news = await h.app.request('/v1/operator/product-news/2026-12', json({ subject: { ar: '', en: '', he: '' }, body: { ar: '', en: '', he: '' }, features: [] }, withSession(op.token), 'PUT'));
    expect(news.status).toBe(403);
    expect((await read(news)).error.code).toBe('RECENT_SIGN_IN_REQUIRED');
  });

  it('a person gets 404 on the operator’s desk; nobody signed in gets 401', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    expect((await get(h, '/v1/operator/support/threads', p.token)).status).toBe(404);
    expect((await post(h, '/v1/operator/support/saved-replies', p.token, { title: 't', body: { en: 'x' } })).status).toBe(404);
    expect((await get(h, '/v1/operator/support/threads')).status).toBe(401);
  });

  it('audits writes, and an operator’s read at most once an hour', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'other', body: 'x' }));
    await get(h, `/v1/operator/support/threads/${id}`, op.token);
    await get(h, `/v1/operator/support/threads/${id}`, op.token);
    await staff(h, op.token, id, { kind: 'reply', body: 'Hi' });
    await staff(h, op.token, id, { kind: 'note', body: 'n' });
    await post(h, `/v1/operator/support/threads/${id}/assign`, op.token, { ownerId: op.id });
    await status(h, op.token, id, { status: 'closed', outcome: 'guide' });
    minutes(h, 61);
    await get(h, `/v1/operator/support/threads/${id}`, op.token);
    const [personal] = await ownedProfilesOf(h.store, p.id);
    const rows = (await h.store.audit.listByOrganization(personal!.id, 100)).filter((e) => e.entityType === 'support_thread');
    expect(rows.map((e) => e.action).sort()).toEqual(['support.assign', 'support.note', 'support.reply', 'support.status', 'support.thread.viewed', 'support.thread.viewed']);
    expect(rows.every((e) => e.entityId === id && e.actorId === op.id)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('Hi');
  });

  it('M2: an operator\'s read and writes on a thread with no profile are audited on the operator\'s own personal profile', async () => {
    const h = harness(ON);
    const op = await operator(h);
    expect((await askPublic(h, PUBLIC)).status).toBe(202);
    const [thread] = (await read(await get(h, '/v1/operator/support/threads', op.token))).threads as Loose[];
    await get(h, `/v1/operator/support/threads/${thread.id}`, op.token);
    await staff(h, op.token, thread.id, { kind: 'reply', body: 'Secret reply text' });
    const [own] = (await ownedProfilesOf(h.store, op.id)).filter((o) => o.personalOwnerUserId === op.id);
    const rows = (await h.store.audit.listByOrganization(own!.id, 100)).filter((e) => e.entityType === 'support_thread');
    expect(rows.map((e) => e.action).sort()).toEqual(['support.reply', 'support.thread.viewed']);
    expect(rows.every((e) => e.entityId === thread.id && e.actorId === op.id)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('Secret reply text');
  });

  it('M2: saved replies, the desk\'s settings and the name on replies are audited, with no text', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const created = await read(await post(h, '/v1/operator/support/saved-replies', op.token, { title: 'Reset', body: { en: 'Open Settings, then Reset' } }));
    await h.app.request(`/v1/operator/support/saved-replies/${created.id}`, { method: 'DELETE', headers: withSession(op.token) });
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, startMinute: 480 }, withSession(op.token), 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/operator/support/name', json({ supportName: 'Sam' }, withSession(op.token), 'PUT'))).status).toBe(200);
    const [own] = (await ownedProfilesOf(h.store, op.id)).filter((o) => o.personalOwnerUserId === op.id);
    const rows = (await h.store.audit.listByOrganization(own!.id, 100)).filter((e) => e.entityType.startsWith('support_'));
    expect(rows.map((e) => e.action).sort()).toEqual(['support.name.changed', 'support.saved_reply.created', 'support.saved_reply.deleted', 'support.settings.changed']);
    expect(rows.find((e) => e.action === 'support.settings.changed')!.metadata).toMatchObject({ changed: 'startMinute' });
    expect(JSON.stringify(rows)).not.toContain('Open Settings');
    expect(JSON.stringify(rows)).not.toContain('Sam');
  });

  it('M1: retention under six months is refused (422)', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, retentionMonths: 5 }, withSession(op.token), 'PUT'))).status).toBe(422);
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, retentionMonths: 6 }, withSession(op.token), 'PUT'))).status).toBe(200);
  });

  it('M1: changing retention needs a fresh step-up; other settings do not; the change is audited from and to', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    minutes(h, OPERATOR_STEP_UP_WINDOW_MS / 60_000 + 1);
    const refused = await h.app.request('/v1/operator/support/settings', json({ ...settings, retentionMonths: 6 }, withSession(op.token), 'PUT'));
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('RECENT_SIGN_IN_REQUIRED');
    expect((await read(await get(h, '/v1/operator/support/settings', op.token))).retentionMonths).toBe(24);
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, endMinute: 1080 }, withSession(op.token), 'PUT'))).status).toBe(200);
    expect((await stepUp(h, op.token, op.auth)).status).toBe(200);
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, endMinute: 1080, retentionMonths: 12 }, withSession(op.token), 'PUT'))).status).toBe(200);
    const [own] = (await ownedProfilesOf(h.store, op.id)).filter((o) => o.personalOwnerUserId === op.id);
    const rows = (await h.store.audit.listByOrganization(own!.id, 100)).filter((e) => e.action === 'support.settings.changed');
    expect(rows.map((e) => e.metadata)).toContainEqual(expect.objectContaining({ changed: 'retentionMonths', retentionMonthsFrom: 24, retentionMonthsTo: 12 }));
  });

  it('events carry codes and counts, never the text or an address', async () => {
    const { seen, events } = recordingEvents();
    const h = harness({ ...ON, supportEvents: events });
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'secret words', context: { route: '/x' } }));
    await askPublic(h, PUBLIC);
    minutes(h, 30);
    await staff(h, op.token, id, { kind: 'reply', body: 'reply words' });
    await status(h, op.token, id, { status: 'closed', outcome: 'guide' });
    expect(seen).toEqual([
      { name: 'support_thread_opened', payload: { channel: 'web', category: 'how_to', has_context: true } },
      { name: 'support_thread_opened', payload: { channel: 'web', category: 'signin', has_context: false } },
      { name: 'support_first_reply', payload: { working_minutes: 30, within_promise: true, priority: 'P2' } },
      { name: 'support_thread_closed', payload: { outcome: 'guide' } },
    ]);
    const text = JSON.stringify(seen);
    for (const secret of ['secret words', 'reply words', 'example.test', p.email]) expect(text).not.toContain(secret);
  });

  it('reach the server’s own event sink, codes and counts only (MUT-1396)', async () => {
    const sink = memoryServerEvents();
    const h = harness({ ...ON, serverEvents: sink });
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'secret words', context: { route: '/x' } }));
    minutes(h, 30);
    await staff(h, op.token, id, { kind: 'reply', body: 'reply words' });
    await status(h, op.token, id, { status: 'closed', outcome: 'guide' });
    const support = sink.events.filter((e) => e.name.startsWith('support_'));
    expect(support).toEqual([
      { name: 'support_thread_opened', properties: { channel: 'web', category: 'how_to', has_context: true } },
      { name: 'support_first_reply', properties: { working_minutes: 30, within_promise: true, priority: 'p2' } },
      { name: 'support_thread_closed', properties: { outcome: 'guide' } },
    ]);
    const text = JSON.stringify(support);
    for (const secret of ['secret words', 'reply words', p.email]) expect(text).not.toContain(secret);
  });
});

describe('Support desk: conversations are not the desk’s (MUT-1711, ADR-508, AC2)', () => {
  it('an accountant thread, an inquiry and an access request on the same tables: the queue lists none, and every operator route on one is 404', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const owned = await ownedProfilesOf(h.store, p.id);
    const org = owned[0]!.id;
    const at = h.clock.now;
    const kinds = [
      (await h.store.support.pairThread({ organizationId: org, counterpartyUserId: p.id, locale: 'ar', channel: 'web', at })).thread,
      await h.store.support.createConversation({ kind: 'document_inquiry', organizationId: org, counterpartyUserId: p.id, locale: 'ar', channel: 'web', at }),
      await h.store.support.createConversation({ kind: 'access_request', organizationId: org, counterpartyUserId: p.id, locale: 'ar', channel: 'web', at }),
    ];
    for (const t of kinds) await h.store.support.appendConversationMessage({ threadId: t.id, message: { authorKind: 'accountant', authorUserId: p.id, kind: 'message', body: 'Hi', draftUsed: false, createdAt: at }, writerUserId: null });
    const op = await operator(h);
    expect((await read(await get(h, '/v1/operator/support/threads', op.token))).threads).toHaveLength(0);
    for (const t of kinds) {
      expect((await get(h, `/v1/operator/support/threads/${t.id}`, op.token)).status).toBe(404);
      expect((await staff(h, op.token, t.id, { kind: 'reply', body: 'x' })).status).toBe(404);
      expect((await status(h, op.token, t.id, { status: 'closed', outcome: 'answer' })).status).toBe(404);
      // Nor the person's own Help door.
      expect((await get(h, `/v1/support/threads/${t.id}`, p.token)).status).toBe(404);
    }
    expect((await read(await get(h, '/v1/support/threads', p.token))).threads).toHaveLength(0);
  });
});
