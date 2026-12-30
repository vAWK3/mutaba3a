import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../../email/mailer.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import { FakePushSender } from '../../push/fake-sender.js';
import { createPushService, DISABLED_PUSH } from '../../push/service.js';
import { renderPush } from '../../push/messages.js';
import { json, harness, person, read, withSession, passwordSignIn, type Harness } from '../../__tests__/helpers/operator-harness.js';
import { runPilotEnd, type PilotEndMailRunOptions } from '../pilot-end-job.js';

/**
 * MUT-1215 (epic MUT-1101, ADR-440): the pilot_end push beside the mail run, on the memory store. The pilot ends on Sat 26 Dec
 * 2026 (23:59:59 Jerusalem): d7 from Sat 19 Dec, d1 on Fri 25 Dec, the last day on 26 Dec. Runs are at 09:30 Jerusalem (07:30Z).
 */
const ENDS = new Date('2026-12-26T21:59:59.000Z');
const DAYS = { d14: '2026-12-12T07:30:00Z', d7: '2026-12-19T07:30:00Z', d5: '2026-12-21T07:30:00Z', d1: '2026-12-25T07:30:00Z', end: '2026-12-26T07:30:00Z', night: '2026-12-25T21:30:00Z' } as const;
const GRANT = { organizationId: null, tier: 'BUSINESS' as const, reason: 'pilot', grantedBy: 'admin', audit: [] };

function setup() {
  const h = harness();
  h.store.setPilotEnd(true);
  const logger = pino({ level: 'silent' });
  const transport = new MemoryMailTransport(() => h.clock.now);
  const limits = { daily: 500, securityReserve: 50, perRecipient: 50 };
  const mailer = createMailer({ transport, store: h.store, logger, now: () => h.clock.now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits });
  const sender = new FakePushSender();
  const push = createPushService({ store: h.store, sender, logger });
  const run = (at: string, over: Partial<PilotEndMailRunOptions> = {}) => {
    h.clock.now = new Date(at);
    return runPilotEnd({ store: h.store, mailer, logger, now: h.clock.now, origin: 'https://app.example.test', pepper: 'session-pepper-with-at-least-32-chars!!', mailCap: { daily: 500, securityReserve: 50 }, budget: 30, headroom: 20, dryRun: false, paymentsOpen: true, push, ...over });
  };
  return { h, transport, sender, run };
}

async function withPhone(h: Harness, userId: string, token = randomUUID().replace(/-/g, '')) {
  const at = new Date('2026-10-27T09:00:00Z');
  const session = await h.store.sessions.create({
    userId, tokenDigest: randomUUID().replace(/-/g, '').padEnd(64, '0'), kind: 'device', at, idleExpiresAt: new Date('2027-06-01T00:00:00Z'), absoluteExpiresAt: new Date('2027-06-01T00:00:00Z'), userAgent: null,
  });
  await h.store.pushDevices.register({ userId, sessionId: session.id, platform: 'ios', token, environment: 'production', at });
}

async function creatorWith(h: Harness, over: { coOwner?: boolean; locale?: 'en' | 'ar' | 'he' } = {}) {
  const creator = await person(h);
  await h.store.users.setLocale(creator.id, over.locale ?? 'en', h.clock.now);
  const token = await passwordSignIn(h, creator.email, creator.password);
  const grant = await h.store.billing.createGrant({ id: randomUUID(), userId: creator.id, ...GRANT, expiresAt: ENDS, cohort: 'dec-2026', at: new Date('2026-10-27T09:00:00Z') });
  let coOwner: { id: string; email: string } | null = null;
  if (over.coOwner) {
    const res = await h.app.request('/v1/profiles', json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...withSession(token), 'idempotency-key': randomUUID() }));
    const organizationId = (await read(res)).id as string;
    coOwner = await person(h);
    await h.store.users.setLocale(coOwner.id, 'en', h.clock.now);
    const audit = { organizationId, actorType: 'ADMIN' as const, actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: coOwner.id, requestId: 'test' };
    await h.store.memberships.grantOwner(coOwner.id, organizationId, h.clock.now, 3, audit);
  }
  return { creator, grant, coOwner };
}

describe('pilot_end push copy (MUT-1215)', () => {
  it('words tomorrow and N days left in Arabic, English and Hebrew, with no amount and no name', () => {
    expect(renderPush('pilot_end', { days: 1 }, 'en')).toEqual({ title: 'MTB3A', body: 'Your pilot ends tomorrow' });
    expect(renderPush('pilot_end', { days: 7 }, 'en').body).toBe('Your pilot ends in 7 days');
    expect(renderPush('pilot_end', { days: 1 }, 'ar')).toEqual({ title: 'متابعة', body: 'تنتهي تجربتك غدًا' });
    expect(renderPush('pilot_end', { days: 2 }, 'ar').body).toBe('تنتهي تجربتك بعد يومين');
    expect(renderPush('pilot_end', { days: 5 }, 'ar').body).toBe('تنتهي تجربتك بعد 5 أيام');
    expect(renderPush('pilot_end', { days: 1 }, 'he').body).toBe('הפיילוט שלך מסתיים מחר');
    expect(renderPush('pilot_end', { days: 2 }, 'he').body).toBe('הפיילוט שלך מסתיים בעוד יומיים');
    expect(renderPush('pilot_end', { days: 6 }, 'he').body).toBe('הפיילוט שלך מסתיים בעוד 6 ימים');
  });
});

describe('MUT-1215 pilot_end push', () => {
  it('pushes the creator and the co-owner at 7 days and at 1 day, once each, carrying the stage; nothing on other stages', async () => {
    const s = setup();
    const { creator, coOwner } = await creatorWith(s.h, { coOwner: true });
    await withPhone(s.h, creator.id, 'creator-phone');
    await withPhone(s.h, coOwner!.id, 'coowner-phone');

    expect((await s.run(DAYS.d14)).summary.push).toMatchObject({ due: 0, sent: 0 });
    const d7 = await s.run(DAYS.d7);
    expect(d7.summary.push).toMatchObject({ due: 2, sent: 2, noDevice: 0, failed: 0 });
    expect(s.sender.deliveries.map((d) => `${d.token}:${d.body}:${d.data.kind}:${d.data.stage}`).sort()).toEqual([
      'coowner-phone:Your pilot ends in 7 days:pilot_end:d7',
      'creator-phone:Your pilot ends in 7 days:pilot_end:d7',
    ]);
    const notices = await s.h.store.billing.pilotEndNoticesOf([creator.id, coOwner!.id]);
    expect(notices.filter((n) => n.channel === 'PUSH' && n.stage === 'd7').map((n) => n.outcome)).toEqual(['sent', 'sent']);

    // A second run the same day sends nothing new.
    const again = await s.run('2026-12-19T09:00:00Z');
    expect(again.summary.push).toMatchObject({ due: 0, sent: 0 });
    expect(again.summary.push?.skipped['already-sent']).toBe(2);
    expect(s.sender.deliveries).toHaveLength(2);

    expect((await s.run(DAYS.d1)).summary.push).toMatchObject({ due: 2, sent: 2 });
    expect(s.sender.deliveries.at(-1)).toMatchObject({ body: 'Your pilot ends tomorrow', data: { stage: 'd1', kind: 'pilot_end' } });
    // The last day has a mail but no push.
    expect((await s.run(DAYS.end)).summary.push).toMatchObject({ due: 0 });
    expect(s.sender.deliveries).toHaveLength(4);
  });

  it('says the days actually left when the first run in the 7-day stage is late', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    await withPhone(s.h, creator.id);
    await s.run(DAYS.d5);
    expect(s.sender.deliveries.map((d) => d.body)).toEqual(['Your pilot ends in 5 days']);
  });

  it('words the push in the person’s language', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h, { locale: 'ar' });
    await withPhone(s.h, creator.id);
    await s.run(DAYS.d1);
    expect(s.sender.deliveries[0]).toMatchObject({ title: 'متابعة', body: 'تنتهي تجربتك غدًا' });
  });

  it('no live phone: nothing is sent, recorded skipped/no-device, and a phone registered later gets it on the next run', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    const first = await s.run(DAYS.d7);
    expect(first.summary.push).toMatchObject({ due: 1, sent: 0, noDevice: 1 });
    expect((await s.h.store.billing.pilotEndNoticesOf([creator.id])).find((n) => n.channel === 'PUSH')).toMatchObject({ stage: 'd7', outcome: 'skipped', reason: 'no-device' });
    await withPhone(s.h, creator.id);
    const next = await s.run('2026-12-20T07:30:00Z');
    expect(next.summary.push).toMatchObject({ sent: 1 });
    expect((await s.h.store.billing.pilotEndNoticesOf([creator.id])).find((n) => n.channel === 'PUSH')).toMatchObject({ outcome: 'sent', reason: null });
  });

  it('respects opt-outs: the series switched off stops its push too, and quiet hours (21:00-08:30 Jerusalem) hold it', async () => {
    const s = setup();
    const { creator, coOwner } = await creatorWith(s.h, { coOwner: true });
    await withPhone(s.h, creator.id);
    await withPhone(s.h, coOwner!.id);
    await s.h.store.users.setMailCategory(coOwner!.id, 'pilotEnd', true, s.h.clock.now);
    const out = await s.run(DAYS.d1);
    expect(out.summary.push).toMatchObject({ due: 1, sent: 1 });
    expect(out.summary.push?.skipped['topic-off']).toBe(1);
    expect(s.sender.deliveries.map((d) => d.token)).toHaveLength(1);

    const quiet = setup();
    const q = await creatorWith(quiet.h);
    await withPhone(quiet.h, q.creator.id);
    const night = await quiet.run(DAYS.night);
    expect(night.summary.push).toMatchObject({ due: 0, sent: 0 });
    expect(night.summary.push?.skipped['quiet-hours']).toBe(1);
    expect(quiet.sender.deliveries).toHaveLength(0);
  });

  it('follows the mail’s stop rules (a revoked pilot, a creator who pays) and sends nothing with PILOT_END off, in a dry run, or without push', async () => {
    const stopped = setup();
    const r = await creatorWith(stopped.h);
    await withPhone(stopped.h, r.creator.id);
    await stopped.h.store.billing.revokeGrant(r.grant.id, new Date('2026-12-10T00:00:00Z'), []);
    expect((await stopped.run(DAYS.d7)).summary.push).toMatchObject({ due: 0, sent: 0 });

    const off = setup();
    off.h.store.setPilotEnd(false);
    const o = await creatorWith(off.h);
    await withPhone(off.h, o.creator.id);
    expect((await off.run(DAYS.d7)).summary.push).toBeUndefined();
    expect(off.sender.deliveries).toHaveLength(0);

    const dry = setup();
    const d = await creatorWith(dry.h);
    await withPhone(dry.h, d.creator.id);
    expect((await dry.run(DAYS.d7, { dryRun: true })).summary.push).toMatchObject({ due: 1, sent: 0 });
    expect(dry.sender.deliveries).toHaveLength(0);
    expect(await dry.h.store.billing.pilotEndNoticesOf([d.creator.id])).toEqual([]);

    const none = setup();
    const n = await creatorWith(none.h);
    await withPhone(none.h, n.creator.id);
    const plain = await none.run(DAYS.d7, { push: DISABLED_PUSH });
    expect(plain.summary.push).toBeUndefined();
    expect(none.sender.deliveries).toHaveLength(0);
    expect(plain.summary.sent).toBe(1);
  });
});
