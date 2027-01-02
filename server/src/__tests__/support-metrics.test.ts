import { describe, expect, it } from 'vitest';
import type { SupportCategory } from '../support/priority.js';
import type { SupportChannel } from '../support/records.js';
import { get, harness, json, NEWS_JOB_TOKEN, operator, passwordSignIn, person, read, withSession, type Harness } from './helpers/operator-harness.js';

/**
 * MUT-1246 (epic MUT-1238, ADR-478): the support numbers end to end on the memory store: the operator endpoint and Monday's
 * mail. The harness clock is moved to Monday 2026-12-07 08:00 in Jerusalem (06:00Z); the week that just ended is
 * 2026-11-30 to 2026-12-06 and the one before 2026-11-23 to 2026-11-29. Defaults: Monday to Friday 09:00-17:00, UTC+2.
 */
const JOB = { 'x-job-token': NEWS_JOB_TOKEN };
const WEEKLY = '/jobs/v1/support/weekly';
const MONDAY_08 = new Date('2026-12-07T06:00:00Z');
const at = (iso: string) => new Date(iso);

async function seed(h: Harness, input: { opened: string; category?: SupportCategory; channel?: SupportChannel; replyBy?: string; firstReplyAt?: string; body?: string; closed?: { at: string; outcome: 'product_fix' | 'guide' | 'answer' }; replies?: number }) {
  const openedAt = at(input.opened);
  const { thread } = await h.store.support.createThread({
    thread: { userId: null, organizationId: null, requesterEmail: 'someone@example.test', locale: 'en', category: input.category ?? 'how_to', priority: input.category === 'signin' || input.category === 'money' ? 'P1' : 'P2', channel: input.channel ?? 'web', context: null, replyBy: at(input.replyBy ?? '2036-01-01T00:00:00Z'), lastMessageAt: openedAt, incidentLink: null, createdAt: openedAt },
    message: { authorKind: 'person', authorUserId: null, kind: 'message', body: input.body ?? 'A question', draftUsed: false, createdAt: openedAt },
  });
  for (let i = 0; i < (input.replies ?? 0); i++) {
    await h.store.support.appendMessage({ threadId: thread.id, message: { authorKind: 'staff', authorUserId: null, kind: 'reply', body: 'An answer', draftUsed: false, createdAt: at(input.firstReplyAt ?? input.opened) }, patch: {} });
  }
  await h.store.support.appendMessage({ threadId: thread.id, message: { authorKind: 'staff', authorUserId: null, kind: 'note', body: 'An internal note', draftUsed: false, createdAt: at(input.firstReplyAt ?? input.opened) }, patch: {} });
  if (input.firstReplyAt) await h.store.support.updateThread(thread.id, { firstReplyAt: at(input.firstReplyAt) }, openedAt);
  if (input.closed) await h.store.support.updateThread(thread.id, { status: 'closed', outcome: input.closed.outcome, closedAt: at(input.closed.at) }, at(input.closed.at));
  return thread;
}

async function activeCustomers(h: Harness, month: string, n: number) {
  for (let i = 0; i < n; i++) {
    await h.store.usage.record({ subjectKey: `user:active-${month}-${i}`, plan: 'solo', door: 'PORTAL', actorUserId: null, occurredAt: MONDAY_08, month, organizationId: null, kind: 'DOCUMENT_ISSUED', detail: 'TAX_INVOICE', entityKey: `e-${month}-${i}` }, null);
  }
}

/** An English-speaking operator signed in at Monday 08:00 (the clock moves first: a session does not outlive six weeks). */
async function desk(h: Harness) {
  h.clock.now = MONDAY_08;
  const op = await operator(h);
  await h.store.users.setLocale(op.id, 'en', MONDAY_08);
  return op;
}
const metrics = async (h: Harness, token: string, query: string) => get(h, `/v1/operator/support/metrics${query}`, token);

describe('GET /v1/operator/support/metrics (AC 1, 4)', () => {
  it('returns the numbers of the days asked for, and nothing of any message', async () => {
    const h = harness();
    const op = await desk(h);
    // Last week (2026-11-30 to 12-06).
    await seed(h, { opened: '2026-12-01T07:00:00Z', category: 'signin', firstReplyAt: '2026-12-01T08:00:00Z', replyBy: '2026-12-01T11:00:00Z', replies: 1, body: 'SECRET invoice 4417', closed: { at: '2026-12-02T08:00:00Z', outcome: 'answer' } });
    await seed(h, { opened: '2026-12-02T07:00:00Z', category: 'money', channel: 'ios', firstReplyAt: '2026-12-02T13:00:00Z', replyBy: '2026-12-02T11:00:00Z', replies: 2 });
    await seed(h, { opened: '2026-12-03T07:00:00Z', category: 'idea', channel: 'email', replyBy: '2026-12-04T07:00:00Z', closed: { at: '2026-12-04T09:00:00Z', outcome: 'guide' } });
    // Outside the week: before it, and after it (opened Monday 12-07 00:30 local = Sunday 22:30Z).
    await seed(h, { opened: '2026-11-29T07:00:00Z', category: 'idea', replies: 5 });
    await seed(h, { opened: '2026-12-06T22:30:00Z', category: 'idea', replies: 5 });
    await activeCustomers(h, '2026-12', 31);

    const res = await metrics(h, op.token, '?from=2026-11-30&to=2026-12-06');
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({
      from: '2026-11-30',
      to: '2026-12-06',
      timezone: 'Asia/Jerusalem',
      opened: { total: 3, byChannel: { web: 1, ios: 1, android: 0, email: 1 }, byCategory: { signin: 1, money: 1, idea: 1, how_to: 0 } },
      firstReply: { measured: 3, withinPromise: 1, withinPromisePercent: 33 },
      outcomes: { product_fix: 0, guide: 1, answer: 1 },
      p1Answered: 2,
      activeCustomerMonths: 6, // 31 active in December x 6 of its 31 days; none seeded for the one November day
      threadsPerActiveCustomerPerMonth: 0.5,
      staff: { replies: 3, minutesPerReply: 10, minutes: 30, basis: 'fixed_per_reply', hourlyCostMinor: 6000, costPerActiveCustomerMinor: 500 },
    });
    // P1 first replies: 09:00 to 10:00 local on Tuesday = 60; Wednesday 09:00 to 15:00 local = 360 (480-minute day, replied late).
    expect(body.p1MedianFirstReplyWorkingMinutes).toBe(210);
    expect(body.topCategories).toHaveLength(3);
    expect(JSON.stringify(body)).not.toMatch(/SECRET|(?<![\w-])4417(?![\w-])|someone@example|An answer|internal note/);
  });

  it('defaults to the last 28 days ending today', async () => {
    const h = harness();
    const op = await desk(h);
    const body = await read(await metrics(h, op.token, ''));
    expect(body).toMatchObject({ from: '2026-11-10', to: '2026-12-07' });
    expect(body.opened.total).toBe(0);
    expect(body.firstReply.withinPromisePercent).toBeNull();
    expect(body.threadsPerActiveCustomerPerMonth).toBeNull();
  });

  it('follows the hourly cost setting, which the settings endpoint edits (AC 3)', async () => {
    const h = harness();
    const op = await desk(h);
    expect((await read(await get(h, '/v1/operator/support/settings', op.token))).hourlyCostMinor).toBe(6000);
    await seed(h, { opened: '2026-12-01T07:00:00Z', firstReplyAt: '2026-12-01T08:00:00Z', replies: 6 });
    await activeCustomers(h, '2026-12', 31);
    const settings = await read(await get(h, '/v1/operator/support/settings', op.token));
    expect((await h.app.request('/v1/operator/support/settings', json({ ...settings, hourlyCostMinor: 12_000 }, withSession(op.token), 'PUT'))).status).toBe(200);
    const body = await read(await metrics(h, op.token, '?from=2026-11-30&to=2026-12-06'));
    expect(body.staff).toMatchObject({ hourlyCostMinor: 12_000, minutes: 60, costPerActiveCustomerMinor: 2000 });
  });

  it('refuses a bad range, and answers 404 to a person who is not an operator and 401 to nobody', async () => {
    const h = harness();
    const op = await desk(h);
    for (const q of ['?from=2026-12-07&to=2026-12-01', '?from=2026-02-30', '?from=2025-01-01&to=2026-12-07', '?to=soon']) expect((await metrics(h, op.token, q)).status).toBe(422);
    const p = await person(h);
    expect((await metrics(h, await passwordSignIn(h, p.email, p.password), '')).status).toBe(404);
    expect((await metrics(h, '', '')).status).toBe(401);
  });
});

describe('POST /jobs/v1/support/weekly (AC 2, 4)', () => {
  const ON = { supportDesk: true } as const;
  const weekly = (h: Harness) => h.app.request(WEEKLY, { method: 'POST', headers: JOB });
  const mailsOf = (h: Harness, to: string) => h.outbox.list({ to }).filter((m) => m.template === 'support-weekly');

  it('is a job route: 401 without the token, 404 while the desk is off', async () => {
    const on = harness(ON);
    expect((await on.app.request(WEEKLY, { method: 'POST' })).status).toBe(401);
    expect((await weekly(on)).status).toBe(200);
    expect((await weekly(harness({ productNews: { enabled: false, hebrew: false } }))).status).toBe(404);
  });

  it('mails each operator last week against the week before, once, with the numbers and nothing else', async () => {
    const h = harness(ON);
    const a = await desk(h);
    const b = await desk(h);
    await seed(h, { opened: '2026-12-01T07:00:00Z', category: 'signin', firstReplyAt: '2026-12-01T08:00:00Z', replyBy: '2026-12-01T11:00:00Z', replies: 1, body: 'SECRET invoice 4417', closed: { at: '2026-12-02T08:00:00Z', outcome: 'answer' } });
    await seed(h, { opened: '2026-12-02T07:00:00Z', replyBy: '2026-12-03T07:00:00Z' });
    await seed(h, { opened: '2026-11-25T07:00:00Z', firstReplyAt: '2026-11-25T08:00:00Z', replyBy: '2026-11-26T07:00:00Z', replies: 2 });
    await activeCustomers(h, '2026-12', 31);
    await activeCustomers(h, '2026-11', 30);
    h.outbox.clear();

    expect(await read(await weekly(h))).toEqual({ from: '2026-11-30', to: '2026-12-06', operators: 2, sent: 2 });
    for (const op of [a, b]) {
      const [mail] = mailsOf(h, op.email);
      expect(mail).toBeDefined();
      // MUT-2849: the shared mail design isolates each value's direction with invisible marks.
      const text = mail!.text.replace(/[\u2066-\u2069]/g, '');
      expect(text).toContain('Opened: 2 · was 1');
      expect(text).toContain('Within promise: 50% · was 100%');
      expect(text).toContain('P1 median first reply: 60 min · was –');
      expect(text).toContain('Fix · guide · answer: 0 · 0 · 1 · was 0 · 0 · 0');
      expect(mail!.subject).toMatch(/^Support numbers · /);
      expect(text + mail!.html + mail!.subject).not.toMatch(/SECRET|(?<![\w-])4417(?![\w-])|someone@example|Basel Sader/);
    }
    expect(await read(await weekly(h))).toMatchObject({ operators: 2, sent: 0 });
    expect(mailsOf(h, a.email)).toHaveLength(1);
  });

  it('a week later it sends again, for the new week', async () => {
    const h = harness(ON);
    const a = await desk(h);
    await weekly(h);
    h.clock.now = new Date(MONDAY_08.getTime() + 7 * 24 * 3_600_000);
    expect(await read(await weekly(h))).toMatchObject({ from: '2026-12-07', to: '2026-12-13', sent: 1 });
    expect(mailsOf(h, a.email)).toHaveLength(2);
  });

  it('writes to each operator in their own locale', async () => {
    const h = harness(ON);
    const a = await desk(h);
    await h.store.users.setLocale(a.id, 'ar', MONDAY_08);
    await weekly(h);
    const [mail] = mailsOf(h, a.email);
    expect(mail).toMatchObject({ locale: 'ar' });
    expect(mail!.html).toContain('dir="rtl"');
    expect(mail!.subject).toContain('أرقام الدعم');
  });
});
