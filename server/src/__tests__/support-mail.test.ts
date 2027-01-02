import { describe, expect, it } from 'vitest';
import type { PushRequest } from '../push/ports.js';
import type { PushService } from '../push/service.js';
import { SUPPORT_CATEGORIES } from '../support/priority.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { get, harness, json, minutes, NEWS_JOB_TOKEN, operator, passwordSignIn, person, post, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';
import { readable } from '../test/mail-text.js';

/**
 * MUT-1374 (epic MUT-1238, ADR-476): the support desk's mail, P1 alerts and reply-clock sweep, end to end on the memory
 * store. The harness clock is Tuesday 2026-10-27 09:00 UTC (11:00 in Jerusalem): a P2 opened then is due Wednesday 11:00
 * (09:00Z) and is "due soon" under 120 working minutes left (from Wednesday 09:01 local); a P1 is due at 15:00 (13:00Z).
 */
let keySeq = 0;
const key = () => ({ 'idempotency-key': `support-mail-${++keySeq}` });
const ON = { supportDesk: true } as const;
const JOB = { 'x-job-token': NEWS_JOB_TOKEN };
const SWEEP = '/jobs/v1/support/sweep';

function recordingPush() {
  const calls: { userId: string; request: PushRequest }[] = [];
  const push: PushService = { enabled: true, notifyUser: async (userId, request) => (calls.push({ userId, request }), { sent: 1, failed: 0, removed: 0 }), sendTest: async () => [] };
  return { calls, push };
}

async function signedIn(h: Harness) {
  const p = await person(h);
  return { ...p, token: await passwordSignIn(h, p.email, p.password) };
}
const ask = (h: Harness, token: string, body: Loose) => h.app.request('/v1/support/threads', json(body, withSession(token, { ...SAME_ORIGIN, ...key() })));
const askPublic = (h: Harness, body: Loose) => h.app.request('/v1/support/public', json({ turnstileToken: 'ok', ...body }, SAME_ORIGIN));
const staff = (h: Harness, token: string, id: string, body: Loose) => post(h, `/v1/operator/support/threads/${id}/messages`, token, body);
const personWrites = (h: Harness, token: string, id: string, body: string) => h.app.request(`/v1/support/threads/${id}/messages`, json({ body }, withSession(token, { ...SAME_ORIGIN, ...key() })));
const sweep = (h: Harness) => h.app.request(SWEEP, { method: 'POST', headers: JOB });
const mails = (h: Harness, to: string, template: string) => h.outbox.list({ to }).filter((m) => m.template === template);

describe('the acknowledgement (AC 1, 9)', () => {
  it('a signed-in person gets support-received with the reply-by time and none of their text', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    expect((await ask(h, p.token, { category: 'how_to', body: 'My secret question about invoice 4417' })).status).toBe(201);
    const [mail] = mails(h, p.email, 'support-received');
    expect(mail).toBeDefined();
    expect(mail!.text).toContain('11:00');
    expect(mail!.text).not.toContain('4417');
    expect(mail!.subject).not.toContain('4417');
  });

  it('a signed-out ask is answered at the address given, in the locale given, without its text', async () => {
    const h = harness(ON);
    expect((await askPublic(h, { email: 'Someone@Example.test', category: 'signin', body: 'Cannot sign in, ticket 9981', locale: 'he' })).status).toBe(202);
    const [mail] = mails(h, 'someone@example.test', 'support-received');
    expect(mail).toMatchObject({ locale: 'he' });
    expect(mail!.html).toContain('dir="rtl"');
    expect(mail!.text).toContain('15:00');
    expect(mail!.text).not.toContain('9981');
  });

  it('sends at most three acknowledgements to one address an hour', async () => {
    const h = harness({ ...ON, supportPublicLimiter: new SlidingWindowRateLimiter(100, 3_600_000) });
    for (let i = 0; i < 5; i++) expect((await askPublic(h, { email: 'victim@example.test', category: 'other', body: `spam ${i}` })).status).toBe(202);
    expect(mails(h, 'victim@example.test', 'support-received')).toHaveLength(3);
    minutes(h, 61);
    await askPublic(h, { email: 'victim@example.test', category: 'other', body: 'later' });
    expect(mails(h, 'victim@example.test', 'support-received')).toHaveLength(4);
  });
});

describe('the reply mail (AC 2)', () => {
  it('a staff reply mails the signed-in person with the text and a link to the thread; a note and a close send nothing', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    h.outbox.clear();
    expect((await staff(h, op.token, id, { kind: 'note', body: 'Internal: looks like a stale session' })).status).toBe(201);
    expect(h.outbox.list({ to: p.email })).toHaveLength(0);
    expect((await staff(h, op.token, id, { kind: 'reply', body: 'Open Settings.\nThen tap Save.' })).status).toBe(201);
    const [mail] = mails(h, p.email, 'support-reply');
    expect(mail!.text).toContain('Open Settings.');
    expect(mail!.text).toContain('Then tap Save.');
    expect(mail!.text).toContain(`http://localhost/support/${id}`);
    expect(mail!.subject).toBe(mail!.locale === 'ar' ? 'رد من دعم MTB3A' : mail!.locale === 'he' ? 'תשובה מהתמיכה של MTB3A' : 'Reply from MTB3A support');
    expect(mail!.text).not.toContain('Internal');
    h.outbox.clear();
    expect((await post(h, `/v1/operator/support/threads/${id}/status`, op.token, { status: 'closed', outcome: 'answer' })).status).toBe(200);
    expect(h.outbox.list({ to: p.email })).toHaveLength(0);
  });

  it('a signed-out person gets the text and no link', async () => {
    const h = harness(ON);
    const op = await operator(h);
    await askPublic(h, { email: 'out@example.test', category: 'how_to', body: 'Question' });
    const [thread] = (await read(await get(h, '/v1/operator/support/threads', op.token))).threads;
    expect((await staff(h, op.token, thread.id, { kind: 'reply', body: 'Here is the answer.' })).status).toBe(201);
    const [mail] = mails(h, 'out@example.test', 'support-reply');
    expect(mail!.text).toContain('Here is the answer.');
    expect(mail!.text).not.toMatch(/https?:/);
  });

  it('under replyName first_name the reply names the staff member', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    const op = await operator(h);
    expect((await h.app.request('/v1/operator/support/settings', { ...json({ ...(await read(await get(h, '/v1/operator/support/settings', op.token))), replyName: 'first_name' }, withSession(op.token), 'PUT') })).status).toBe(200);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    await staff(h, op.token, id, { kind: 'reply', body: 'Done.' });
    const [mail] = mails(h, p.email, 'support-reply');
    expect(mail!.subject).toMatch(/Basel/);
  });

  it('nothing is sent while the desk is off', async () => {
    const h = harness();
    const op = await operator(h);
    const p = await person(h);
    const thread = await h.store.support.createThread({
      thread: { userId: p.id, organizationId: null, requesterEmail: null, locale: 'en', category: 'other', priority: 'P2', channel: 'web', context: null, replyBy: new Date('2026-10-28T09:00:00Z'), lastMessageAt: h.clock.now, incidentLink: null, createdAt: h.clock.now },
      message: { authorKind: 'person', authorUserId: p.id, kind: 'message', body: 'x', draftUsed: false, createdAt: h.clock.now },
    });
    h.outbox.clear();
    expect((await staff(h, op.token, thread.thread.id, { kind: 'reply', body: 'Hi' })).status).toBe(201);
    expect(h.outbox.list()).toHaveLength(0);
  });
});

describe('the reply push (MUT-1463, ADR-476)', () => {
  it('a staff reply pushes the signed-in person once: kind support_reply, the category index, the thread id and no text', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    calls.length = 0;
    expect((await staff(h, op.token, id, { kind: 'reply', body: 'Secret answer 5521' })).status).toBe(201);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ userId: p.id, request: { kind: 'support_reply', vars: { category: SUPPORT_CATEGORIES.indexOf('how_to') }, data: { threadId: id } } });
    expect(JSON.stringify(calls)).not.toContain('5521');
  });

  it('a note, a close and a signed-out thread push nothing', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    calls.length = 0;
    await staff(h, op.token, id, { kind: 'note', body: 'Internal' });
    await post(h, `/v1/operator/support/threads/${id}/status`, op.token, { status: 'closed', outcome: 'answer' });
    await askPublic(h, { email: 'out@example.test', category: 'how_to', body: 'Question' });
    const threads = (await read(await get(h, '/v1/operator/support/threads', op.token))).threads;
    const outThread = threads.find((t: Loose) => t.id !== id);
    await staff(h, op.token, outThread.id, { kind: 'reply', body: 'Answer' });
    expect(calls.filter((c) => c.request.kind === 'support_reply')).toHaveLength(0);
  });

  it('a push that throws does not fail the reply, and the mail still goes', async () => {
    const push: PushService = { enabled: true, notifyUser: async () => { throw new Error('fcm down'); }, sendTest: async () => [] };
    const h = harness({ ...ON, push });
    const p = await signedIn(h);
    const op = await operator(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    expect((await staff(h, op.token, id, { kind: 'reply', body: 'Done.' })).status).toBe(201);
    expect(mails(h, p.email, 'support-reply')).toHaveLength(1);
  });

  it('nothing is pushed while the desk is off', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ push });
    const op = await operator(h);
    const p = await person(h);
    const thread = await h.store.support.createThread({
      thread: { userId: p.id, organizationId: null, requesterEmail: null, locale: 'en', category: 'other', priority: 'P2', channel: 'web', context: null, replyBy: new Date('2026-10-28T09:00:00Z'), lastMessageAt: h.clock.now, incidentLink: null, createdAt: h.clock.now },
      message: { authorKind: 'person', authorUserId: p.id, kind: 'message', body: 'x', draftUsed: false, createdAt: h.clock.now },
    });
    calls.length = 0;
    await staff(h, op.token, thread.thread.id, { kind: 'reply', body: 'Hi' });
    expect(calls).toHaveLength(0);
  });
});

describe('P1 alerts (AC 3, 10)', () => {
  it('a P1 thread mails and pushes every operator at once, with no message text; a P2 thread alerts nobody', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const a = await operator(h);
    const b = await operator(h);
    const p = await signedIn(h);
    calls.length = 0;
    await ask(h, p.token, { category: 'security', body: 'Someone else signed in, order 7712' });
    for (const op of [a, b]) {
      const [mail] = mails(h, op.email, 'support-alert-p1');
      expect(mail).toBeDefined();
      expect(mail!.text).toContain('docs/operations/incident-procedure.md');
      expect(mail!.text).not.toContain('7712');
      expect(mail!.text).toMatch(/\/operator\/support\//);
    }
    const alerts = calls.filter((c) => c.request.kind === 'support_alert');
    expect(alerts.map((c) => c.userId).sort()).toEqual([a.id, b.id].sort());
    expect(alerts[0]!.request).toMatchObject({ vars: { stage: 0 }, data: { threadId: expect.any(String) } });
    expect(JSON.stringify(alerts)).not.toContain('7712');
    h.outbox.clear();
    calls.length = 0;
    await ask(h, p.token, { category: 'how_to', body: 'How do I?' });
    // A thread that isn't P1 sends the operators no mail (the push is the next describe).
    expect(h.outbox.list({ to: a.email }).filter((m) => m.template !== 'support-received')).toHaveLength(0);
  });
});

describe('the push on a new thread that isn\'t P1', () => {
  it('pushes every operator at once with the category and the thread id, and no mail and no text', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const a = await operator(h);
    const b = await operator(h);
    const p = await signedIn(h);
    calls.length = 0;
    h.outbox.clear();
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'Where is invoice 8830?' }));
    const alerts = calls.filter((c) => c.request.kind === 'support_alert');
    expect(alerts.map((c) => c.userId).sort()).toEqual([a.id, b.id].sort());
    expect(alerts[0]!.request).toMatchObject({ vars: { stage: 5, category: SUPPORT_CATEGORIES.indexOf('how_to') }, data: { threadId: id } });
    expect(JSON.stringify(alerts)).not.toContain('8830');
    expect(h.outbox.list({ to: a.email })).toHaveLength(0);
  });

  it('is once an hour per requester; a later thread still opens, and an hour on it pushes again', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const op = await operator(h);
    const p = await signedIn(h);
    const q = await signedIn(h);
    calls.length = 0;
    for (const body of ['one', 'two', 'three']) expect((await ask(h, p.token, { category: 'how_to', body })).status).toBe(201);
    expect(calls.filter((c) => c.request.kind === 'support_alert' && c.userId === op.id)).toHaveLength(1);
    await ask(h, q.token, { category: 'idea', body: 'another person' });
    expect(calls.filter((c) => c.request.kind === 'support_alert' && c.userId === op.id)).toHaveLength(2);
    minutes(h, 61);
    await ask(h, p.token, { category: 'billing', body: 'later' });
    expect(calls.filter((c) => c.request.kind === 'support_alert' && c.userId === op.id)).toHaveLength(3);
  });

  it('a signed-out ask pushes the operators too', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const op = await operator(h);
    calls.length = 0;
    expect((await askPublic(h, { email: 'out@example.test', category: 'other', body: 'Hello' })).status).toBe(202);
    expect(calls.filter((c) => c.request.kind === 'support_alert' && c.userId === op.id)).toHaveLength(1);
  });

  it('is silent while the desk is off', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ push });
    await operator(h);
    expect(calls).toHaveLength(0);
  });
});

describe('the morning digest (rides the sweep)', () => {
  const MORNING = new Date('2026-10-28T07:05:00Z'); // Wednesday 09:05 in Jerusalem: inside the first hour
  const digests = (h: Harness, to: string) => mails(h, to, 'support-digest');

  it('mails every operator the counts and the console link once in the first hour of a working day, and not again', async () => {
    const h = harness(ON);
    const a = await operator(h);
    const b = await operator(h);
    const p = await signedIn(h);
    await ask(h, p.token, { category: 'security', body: 'Private text 6643' });
    await ask(h, p.token, { category: 'how_to', body: 'A question' });
    h.clock.now = MORNING;
    expect((await sweep(h)).status).toBe(200);
    for (const op of [a, b]) {
      const [mail] = digests(h, op.email);
      expect(mail).toBeDefined();
      expect(readable(mail!.text)).toMatch(/(Waiting|بانتظار الرد): 2/);
      expect(readable(mail!.text)).toContain('P1: 1');
      expect(mail!.text).toMatch(/\/operator\/support/);
      expect(mail!.text).not.toContain('6643');
    }
    minutes(h, 10);
    await sweep(h);
    for (const op of [a, b]) expect(digests(h, op.email)).toHaveLength(1);
  });

  it('counts only threads waiting for us: a thread waiting on the person is left out, and nothing waiting sends nothing', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const p = await signedIn(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    await staff(h, op.token, id, { kind: 'reply', body: 'Done.' });
    h.clock.now = MORNING;
    await sweep(h);
    expect(digests(h, op.email)).toHaveLength(0);
  });

  it('sends nothing outside the first hour, on a day off, or on a holiday', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const p = await signedIn(h);
    await ask(h, p.token, { category: 'how_to', body: 'How?' });
    await sweep(h); // Tuesday 11:00 local
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, holidays: ['2026-10-28'] }, withSession(op.token), 'PUT'))).status).toBe(200);
    h.clock.now = MORNING; // Wednesday 09:05 local, a holiday now
    await sweep(h);
    h.clock.now = new Date('2026-10-31T07:05:00Z'); // Saturday 09:05 local
    await sweep(h);
    expect(digests(h, op.email)).toHaveLength(0);
  });

  it('is off while the desk is off', async () => {
    const h = harness({ productNews: { enabled: false, hebrew: false } });
    const op = await operator(h);
    h.clock.now = MORNING;
    expect((await sweep(h)).status).toBe(404);
    expect(digests(h, op.email)).toHaveLength(0);
  });
});

describe('intake caps (MUT-1511, security review H2)', () => {
  it('a person opens at most five threads an hour: the sixth is 429 RATE_LIMITED with Retry-After, an hour later it goes', async () => {
    const h = harness(ON);
    const p = await signedIn(h);
    for (let i = 0; i < 5; i++) expect((await ask(h, p.token, { category: 'how_to', body: `q ${i}` })).status).toBe(201);
    const refused = await ask(h, p.token, { category: 'how_to', body: 'one more' });
    expect(refused.status).toBe(429);
    expect((await read(refused)).error.code).toBe('RATE_LIMITED');
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    minutes(h, 61);
    expect((await ask(h, p.token, { category: 'how_to', body: 'later' })).status).toBe(201);
  });

  it('and at most twenty a day', async () => {
    const h = harness({ ...ON, supportLimits: { threadsPerPersonPerHour: 100 } });
    const p = await signedIn(h);
    for (let i = 0; i < 20; i++) expect((await ask(h, p.token, { category: 'how_to', body: `q ${i}` })).status).toBe(201);
    expect((await ask(h, p.token, { category: 'how_to', body: 'one more' })).status).toBe(429);
    minutes(h, 24 * 60 + 1);
    const again = await passwordSignIn(h, p.email, p.password);
    expect((await ask(h, again, { category: 'how_to', body: 'tomorrow' })).status).toBe(201);
  });

  it('the cap is per person: another account still asks', async () => {
    const h = harness({ ...ON, supportLimits: { threadsPerPersonPerHour: 1 } });
    const p = await signedIn(h);
    const q = await signedIn(h);
    expect((await ask(h, p.token, { category: 'how_to', body: 'a' })).status).toBe(201);
    expect((await ask(h, p.token, { category: 'how_to', body: 'b' })).status).toBe(429);
    expect((await ask(h, q.token, { category: 'how_to', body: 'c' })).status).toBe(201);
  });

  it('a requester\'s P1 threads alert the operators once an hour; the later ones still open, as P1', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const op = await operator(h);
    const p = await signedIn(h);
    calls.length = 0;
    for (const category of ['security', 'money', 'signin']) expect((await ask(h, p.token, { category, body: 'urgent' })).status).toBe(201);
    expect(mails(h, op.email, 'support-alert-p1')).toHaveLength(1);
    expect(calls.filter((c) => c.request.kind === 'support_alert')).toHaveLength(1);
    const queue = (await read(await get(h, '/v1/operator/support/threads?filter=p1', op.token))).threads as Loose[];
    expect(queue).toHaveLength(3);
    minutes(h, 61);
    await ask(h, p.token, { category: 'security', body: 'again' });
    expect(mails(h, op.email, 'support-alert-p1')).toHaveLength(2);
  });

  it('another requester\'s P1 still alerts within the hour', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const p = await signedIn(h);
    const q = await signedIn(h);
    await ask(h, p.token, { category: 'security', body: 'one' });
    await ask(h, q.token, { category: 'security', body: 'two' });
    expect(mails(h, op.email, 'support-alert-p1')).toHaveLength(2);
  });

  it('acknowledgements stop at the desk-wide ceiling an hour', async () => {
    const h = harness({ ...ON, supportPublicLimiter: new SlidingWindowRateLimiter(100, 3_600_000), supportLimits: { acksPerHour: 2 } });
    for (let i = 0; i < 4; i++) expect((await askPublic(h, { email: `p${i}@example.test`, category: 'other', body: 'hi' })).status).toBe(202);
    const acks = h.outbox.list().filter((m) => m.template === 'support-received');
    expect(acks).toHaveLength(2);
  });
});

describe('the sweep (AC 4, 5, 6)', () => {
  it('is a job route: 401 without the token, 404 while the desk is off', async () => {
    const on = harness(ON);
    expect((await on.app.request(SWEEP, { method: 'POST' })).status).toBe(401);
    expect((await sweep(on)).status).toBe(200);
    expect((await sweep(harness({ productNews: { enabled: false, hebrew: false } }))).status).toBe(404);
  });

  it('nudges all operators once at due soon and once at late, and a second run sends nothing more', async () => {
    const { calls, push } = recordingPush();
    const h = harness({ ...ON, push });
    const a = await operator(h);
    const b = await operator(h);
    const p = await signedIn(h);
    await ask(h, p.token, { category: 'how_to', body: 'How?' });
    h.outbox.clear();
    calls.length = 0;
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 0, purged: 0, callReminders: 0 });
    minutes(h, 22 * 60 + 30); // Wednesday 09:30 Jerusalem: 90 working minutes left
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 1, nudgedLate: 0, purged: 0, callReminders: 0 });
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 0, purged: 0, callReminders: 0 });
    for (const op of [a, b]) expect(mails(h, op.email, 'support-nudge')).toHaveLength(1);
    expect(mails(h, a.email, 'support-nudge')[0]!.subject).toMatch(/Reply due soon|الرد يقترب|המענה מתקרב/);
    expect(calls.filter((c) => c.request.kind === 'support_alert' && c.request.vars.stage === 1)).toHaveLength(2);
    minutes(h, 120); // past the reply-by
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 1, purged: 0, callReminders: 0 });
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 0, purged: 0, callReminders: 0 });
    for (const op of [a, b]) expect(mails(h, op.email, 'support-nudge')).toHaveLength(2);
  });

  it('nudges the owner alone when the thread has one', async () => {
    const h = harness(ON);
    const a = await operator(h);
    const b = await operator(h);
    const p = await signedIn(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    expect((await post(h, `/v1/operator/support/threads/${id}/assign`, a.token, { ownerId: b.id })).status).toBe(200);
    minutes(h, 22 * 60 + 30);
    await sweep(h);
    expect(mails(h, b.email, 'support-nudge')).toHaveLength(1);
    expect(mails(h, a.email, 'support-nudge')).toHaveLength(0);
  });

  it('a thread already late is nudged late only, never due soon after', async () => {
    const h = harness(ON);
    const a = await operator(h);
    const p = await signedIn(h);
    await ask(h, p.token, { category: 'how_to', body: 'How?' });
    minutes(h, 25 * 60);
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 1, purged: 0, callReminders: 0 });
    expect(mails(h, a.email, 'support-nudge')).toHaveLength(1);
  });

  it('leaves a thread waiting on the person alone, and nudges again after the person reopens it', async () => {
    const h = harness(ON);
    const a = await operator(h);
    const p = await signedIn(h);
    const { id } = await read(await ask(h, p.token, { category: 'how_to', body: 'How?' }));
    await staff(h, a.token, id, { kind: 'reply', body: 'Try this.' });
    minutes(h, 25 * 60);
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 0, purged: 0, callReminders: 0 });
    const again = await passwordSignIn(h, p.email, p.password);
    expect((await personWrites(h, again, id, 'It still fails')).status).toBe(201);
    minutes(h, 25 * 60);
    expect(await read(await sweep(h))).toEqual({ nudgedDueSoon: 0, nudgedLate: 1, purged: 0, callReminders: 0 });
  });

  it('purges threads whose last message is older than the retention, and keeps one exactly at the boundary', async () => {
    const h = harness(ON);
    const p = await person(h);
    const cutoff = new Date('2024-10-27T09:00:00.000Z'); // 24 months before the harness clock
    const make = (lastMessageAt: Date) =>
      h.store.support.createThread({
        thread: { userId: p.id, organizationId: null, requesterEmail: null, locale: 'en', category: 'other', priority: 'P2', channel: 'web', context: null, replyBy: lastMessageAt, lastMessageAt, incidentLink: null, createdAt: lastMessageAt },
        message: { authorKind: 'person', authorUserId: p.id, kind: 'message', body: 'old', draftUsed: false, createdAt: lastMessageAt },
      });
    const edge = await make(cutoff);
    const older = await make(new Date(cutoff.getTime() - 1));
    const fresh = await make(new Date('2026-10-01T00:00:00Z'));
    expect(await read(await sweep(h))).toMatchObject({ purged: 1 });
    expect(await h.store.support.getThread(older.thread.id)).toBeNull();
    expect(await h.store.support.messages(older.thread.id, { includeNotes: true })).toEqual([]);
    expect(await h.store.support.getThread(edge.thread.id)).not.toBeNull();
    expect(await h.store.support.getThread(fresh.thread.id)).not.toBeNull();
  });

  it('M1: never purges sooner than six months, even with a lower retention in the row', async () => {
    const h = harness(ON);
    const p = await person(h);
    await h.store.support.saveSettings({ ...(await h.store.support.settings()), retentionMonths: 1 }, h.clock.now);
    const at = new Date('2026-07-01T00:00:00Z'); // about four months before the harness clock
    const t = await h.store.support.createThread({
      thread: { userId: p.id, organizationId: null, requesterEmail: null, locale: 'en', category: 'other', priority: 'P2', channel: 'web', context: null, replyBy: at, lastMessageAt: at, incidentLink: null, createdAt: at },
      message: { authorKind: 'person', authorUserId: p.id, kind: 'message', body: 'kept', draftUsed: false, createdAt: at },
    });
    expect(await read(await sweep(h))).toMatchObject({ purged: 0, callReminders: 0 });
    expect(await h.store.support.getThread(t.thread.id)).not.toBeNull();
  });

  it('keeps threads longer when the retention setting is longer', async () => {
    const h = harness(ON);
    const op = await operator(h);
    const p = await person(h);
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, retentionMonths: 36 }, withSession(op.token), 'PUT'))).status).toBe(200);
    const old = new Date('2024-06-01T00:00:00Z');
    const t = await h.store.support.createThread({
      thread: { userId: p.id, organizationId: null, requesterEmail: null, locale: 'en', category: 'other', priority: 'P2', channel: 'web', context: null, replyBy: old, lastMessageAt: old, incidentLink: null, createdAt: old },
      message: { authorKind: 'person', authorUserId: p.id, kind: 'message', body: 'old', draftUsed: false, createdAt: old },
    });
    expect(await read(await sweep(h))).toMatchObject({ purged: 0, callReminders: 0 });
    expect(await h.store.support.getThread(t.thread.id)).not.toBeNull();
  });
});
