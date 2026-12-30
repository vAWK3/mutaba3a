import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../../email/mailer.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import { json, harness, passwordSignIn, person, read, withSession, type Harness } from '../../__tests__/helpers/operator-harness.js';
import { runPilotEnd, seriesGrantOf, type PilotEndMailRunOptions } from '../pilot-end-job.js';

/**
 * MUT-1104 (epic MUT-1101, ADR-388): the pilot-end mail run on the memory store. The pilot below ends on Sat 26 Dec 2026
 * (23:59:59 Jerusalem), so its grace runs to 2 Jan 2027, and the stages fall on:
 *   d30 27 Nov · d14 12 Dec · d7 19 Dec · d1 25 Dec · end 26 Dec · grace 27 Dec–2 Jan · grace_over from 3 Jan.
 */
const ENDS = new Date('2026-12-26T21:59:59.000Z');
const DAYS = { d30: '2026-11-27T08:00:00Z', d14: '2026-12-12T08:00:00Z', d7: '2026-12-19T08:00:00Z', d1: '2026-12-25T08:00:00Z', end: '2026-12-26T08:00:00Z', grace: '2026-12-29T08:00:00Z', graceOver: '2027-01-04T08:00:00Z' } as const;
const GRANT = { organizationId: null, tier: 'BUSINESS' as const, reason: 'pilot', grantedBy: 'admin', audit: [] };

function setup(options: { daily?: number; securityReserve?: number } = {}) {
  const h = harness();
  h.store.setPilotEnd(true);
  const logger = pino({ level: 'silent' });
  const transport = new MemoryMailTransport(() => h.clock.now);
  const limits = { daily: options.daily ?? 500, securityReserve: options.securityReserve ?? 50, perRecipient: 50 };
  const mailer = createMailer({ transport, store: h.store, logger, now: () => h.clock.now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits });
  const run = (at: string, over: Partial<PilotEndMailRunOptions> = {}) => {
    h.clock.now = new Date(at);
    return runPilotEnd({ store: h.store, mailer, logger, now: h.clock.now, origin: 'https://app.example.test', pepper: 'session-pepper-with-at-least-32-chars!!', mailCap: { daily: limits.daily, securityReserve: limits.securityReserve }, budget: 30, headroom: 20, dryRun: false, paymentsOpen: true, ...over });
  };
  return { h, transport, run };
}

async function creatorWith(h: Harness, over: { endsAt?: Date; coOwner?: boolean } = {}) {
  const creator = await person(h);
  await h.store.users.setLocale(creator.id, 'en', h.clock.now);
  const token = await passwordSignIn(h, creator.email, creator.password);
  const grant = await h.store.billing.createGrant({ id: randomUUID(), userId: creator.id, ...GRANT, expiresAt: over.endsAt ?? ENDS, cohort: 'dec-2026', at: new Date('2026-10-27T09:00:00Z') });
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

describe('MUT-1104 pilot-end mail run', () => {
  it.each(['d30', 'd14', 'd7', 'd1', 'end', 'graceOver'] as const)('ADR-811: with payments closed the %s mail says when the pilot ends and sells nothing', async (stage) => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    const asked: unknown[] = [];
    await s.run(DAYS[stage], { paymentsOpen: false, offerFor: async (...args: unknown[]) => (asked.push(args), null) } as never);
    const mails = s.transport.list({ to: creator.email });
    expect(mails).toHaveLength(1);
    expect(asked).toEqual([]);
    for (const text of [mails[0]!.text, mails[0]!.html]) {
      expect(text).not.toMatch(/Choose a plan|subscribe|₪|\$\d/i);
      expect(text).toContain('View the plan');
    }
  });

  it('mails the creator and the co-owner their stage once; a second run sends nothing new', async () => {
    const s = setup();
    const { creator, grant, coOwner } = await creatorWith(s.h, { coOwner: true });
    const first = await s.run(DAYS.d30);
    expect(first.summary).toMatchObject({ checked: 1, due: 2, sent: 2, notSent: 0 });
    expect(first.rows.map((r) => `${r.role}:${r.stage}:${r.outcome}`).sort()).toEqual(['co-owner:d30:sent', 'creator:d30:sent']);
    const mails = s.transport.list();
    expect(mails).toHaveLength(2);
    const toCreator = mails.find((m) => m.to === creator.email)!;
    const toCoOwner = mails.find((m) => m.to === coOwner!.email)!;
    expect(toCreator.subject).toContain('Your pilot ends');
    expect(toCreator.text).toContain('Choose a plan');
    expect(toCoOwner.text).toContain('Managed by Basel Sader.');
    expect(toCoOwner.text).toContain('View the plan');
    expect(toCreator.headers?.['List-Unsubscribe']).toContain('/v1/mail-preferences/unsubscribe?mail=pilot-end');
    const notices = await s.h.store.billing.pilotEndNoticesOf([creator.id, coOwner!.id]);
    expect(notices.filter((n) => n.stage === 'd30').map((n) => n.outcome)).toEqual(['sent', 'sent']);
    expect(notices.every((n) => n.grantId === grant.id)).toBe(true);

    const again = await s.run('2026-11-27T12:00:00Z');
    expect(again.summary).toMatchObject({ sent: 0, due: 0 });
    expect(again.summary.skipped['already-sent']).toBe(2);
    expect(s.transport.list()).toHaveLength(2);
  });

  it('--dry-run lists who would get what and why others are skipped, and writes and sends nothing', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    const ended = await creatorWith(s.h, { endsAt: new Date('2026-12-20T21:59:59Z') });
    const out = await s.run(DAYS.d7, { dryRun: true });
    expect(out.summary).toMatchObject({ dryRun: true, checked: 2, due: 2, sent: 0 });
    expect(out.rows.find((r) => r.userId === creator.id)).toMatchObject({ action: 'send', stage: 'd7' });
    expect(out.rows.find((r) => r.userId === ended.creator.id)).toMatchObject({ action: 'send', stage: 'd1' });
    expect(s.transport.list()).toHaveLength(0);
    expect(await s.h.store.billing.pilotEndNoticesOf([creator.id])).toEqual([]);
  });

  it('a missed day catches up with the latest due stage only; earlier unsent stages are superseded', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    await s.run(DAYS.d7);
    const rows = await s.h.store.billing.pilotEndNoticesOf([creator.id]);
    expect(rows.find((n) => n.stage === 'd7')).toMatchObject({ outcome: 'sent' });
    expect(rows.filter((n) => n.outcome === 'skipped').map((n) => `${n.stage}:${n.reason}`).sort()).toEqual(['d14:superseded', 'd30:superseded']);
    expect(s.transport.list()).toHaveLength(1);
  });

  it('the series goes on: d14, d7, d1, end and, after the grace, grace_over; the grace days themselves send nothing', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    for (const key of ['d30', 'd14', 'd7', 'd1', 'end'] as const) await s.run(DAYS[key]);
    expect((await s.run(DAYS.grace)).summary.due).toBe(0);
    expect((await s.run(DAYS.graceOver)).summary.sent).toBe(1);
    const sent = (await s.h.store.billing.pilotEndNoticesOf([creator.id])).filter((n) => n.outcome === 'sent').map((n) => n.stage);
    expect(sent).toEqual(['d30', 'd14', 'd7', 'd1', 'end', 'grace_over']);
    const mails = s.transport.list();
    expect(mails.at(-1)!.subject).toBe("You're now on Starter");
    // The offer is on the creator's button from day 7 only when the run is given one.
    expect(mails.every((m) => !m.text.includes('50%'))).toBe(true);
  });

  it('names the offer on the creator button from day 7 when the run has one', async () => {
    const s = setup();
    await creatorWith(s.h);
    await s.run(DAYS.d7, { offerFor: async () => ({ percentOff: 50, endsOn: { year: 2026, month: 12, day: 26 } }) });
    const [mail] = s.transport.list();
    expect(mail!.text).toContain('Business yearly · 50% off the first year');
    expect(mail!.text).toContain('&step=subscribe');
  });

  it('sends nothing after the pilot is revoked, or when another live grant covers the person', async () => {
    const s = setup();
    const revoked = await creatorWith(s.h);
    await s.h.store.billing.revokeGrant(revoked.grant.id, new Date('2026-11-01T00:00:00Z'), []);
    const covered = await creatorWith(s.h);
    await s.h.store.billing.createGrant({ id: randomUUID(), userId: covered.creator.id, ...GRANT, expiresAt: null, at: new Date('2026-11-02T00:00:00Z') });
    const out = await s.run(DAYS.d30);
    expect(out.summary).toMatchObject({ sent: 0, due: 0 });
    expect(out.summary.skipped.revoked).toBe(1);
    expect(out.summary.skipped.covered).toBe(1);
    expect(s.transport.list()).toHaveLength(0);
  });

  it('sends nothing once the creator pays', async () => {
    const s = setup();
    const { creator } = await creatorWith(s.h);
    const customer = `cus_${randomUUID()}`;
    await s.h.store.billing.saveAccount({ stripeCustomerId: customer, userId: creator.id, country: null, currency: 'ILS', at: new Date('2026-11-01T00:00:00Z'), linkAudit: [] });
    await s.h.store.billing.saveSubscription({ stripeCustomerId: customer, stripeSubscriptionId: `sub_${randomUUID()}`, tier: 'BUSINESS', organizationId: null, status: 'active', currentPeriodEnd: new Date('2027-11-01T00:00:00Z'), cancelAtPeriodEnd: false, priceLookupKey: 'x', founderUntil: null, stripeUpdatedAt: new Date('2026-11-01T00:00:00Z'), at: new Date('2026-11-01T00:00:00Z'), audit: { profileIds: [], source: 'webhook', eventId: 'e', requestId: 'r' } });
    const out = await s.run(DAYS.d7);
    expect(out.summary.skipped.paid).toBe(1);
    expect(s.transport.list()).toHaveLength(0);
  });

  it('an extension (revoke and a new grant) restarts the series on the new end date', async () => {
    const s = setup();
    const { creator, grant } = await creatorWith(s.h);
    await s.run(DAYS.d7);
    await s.h.store.billing.revokeGrant(grant.id, new Date('2026-12-19T09:00:00Z'), []);
    const longer = await s.h.store.billing.createGrant({ id: randomUUID(), userId: creator.id, ...GRANT, expiresAt: new Date('2027-01-31T21:59:59Z'), cohort: 'dec-2026', at: new Date('2026-12-19T09:00:00Z') });
    // 43 days left, but the new grant had 43 days when made: no d30 for the days gone; the next stage is d30 on 2 Jan.
    expect((await s.run('2026-12-20T08:00:00Z')).summary.due).toBe(0);
    const out = await s.run('2027-01-05T08:00:00Z');
    expect(out.rows[0]).toMatchObject({ stage: 'd30', grantId: longer.id, action: 'send' });
  });

  it('skips a person who turned the series off or whose address is suppressed, and records why', async () => {
    const s = setup();
    const off = await creatorWith(s.h);
    await s.h.store.users.setMailCategory(off.creator.id, 'pilotEnd', true, s.h.clock.now);
    const bounced = await creatorWith(s.h);
    await s.h.store.email.suppress({ email: bounced.creator.email, reason: 'bounce', at: s.h.clock.now } as never);
    const out = await s.run(DAYS.d30);
    expect(out.summary.skipped['topic-off']).toBe(1);
    expect(out.summary.skipped.suppressed).toBe(1);
    expect(s.transport.list()).toHaveLength(0);
    expect((await s.h.store.billing.pilotEndNoticesOf([off.creator.id]))[0]).toMatchObject({ outcome: 'suppressed', reason: 'topic-off' });
  });

  it('one pilot mail per person per day: a co-owner with a pilot of their own gets the more urgent stage', async () => {
    const s = setup();
    const a = await creatorWith(s.h, { coOwner: true });
    // The co-owner's own pilot ends the day after: d1 against A's end... both due today.
    await s.h.store.billing.createGrant({ id: randomUUID(), userId: a.coOwner!.id, ...GRANT, expiresAt: new Date('2026-12-27T21:59:59Z'), cohort: 'dec-2026', at: new Date('2026-10-27T09:00:00Z') });
    const out = await s.run(DAYS.end);
    const toCoOwner = out.rows.filter((r) => r.userId === a.coOwner!.id);
    expect(toCoOwner.filter((r) => r.action === 'send')).toHaveLength(1);
    expect(toCoOwner.find((r) => r.action === 'send')!.stage).toBe('end');
    expect(toCoOwner.find((r) => r.skip === 'one-per-day')).toBeTruthy();
  });

  it('stays inside its budget: the most urgent stages first, the rest capped for tomorrow', async () => {
    const s = setup();
    const urgent = await creatorWith(s.h);
    const later = await creatorWith(s.h, { endsAt: new Date('2027-01-20T21:59:59Z') });
    // On 26 Dec: the first is on its last day (`end`), the second has 25 days (d30).
    const out = await s.run(DAYS.end, { budget: 1 });
    expect(out.summary).toMatchObject({ sent: 1, due: 1 });
    expect(out.summary.skipped.budget).toBe(1);
    expect(out.rows.find((r) => r.userId === urgent.creator.id)!.outcome).toBe('sent');
    expect(out.rows.find((r) => r.userId === later.creator.id)).toMatchObject({ skip: 'budget', outcome: null });
    expect((await s.h.store.billing.pilotEndNoticesOf([later.creator.id])).find((n) => n.stage === 'd30')).toMatchObject({ outcome: 'capped', reason: 'budget' });
    // Tomorrow's run sends it (a capped row is replaced).
    const next = await s.run('2026-12-27T08:00:00Z', { budget: 1 });
    expect(next.rows.find((r) => r.userId === later.creator.id)!.outcome).toBe('sent');
  });

  it('stops when the global cap’s room falls under the headroom, so sign-up and recovery keep theirs', async () => {
    const s = setup({ daily: 30, securityReserve: 5 });
    await creatorWith(s.h);
    // Room = 25; with headroom 26 the first send is already refused.
    const out = await s.run(DAYS.d30, { headroom: 26 });
    expect(out.summary).toMatchObject({ sent: 0 });
    expect(out.summary.skipped.headroom).toBe(1);
    expect(s.transport.list()).toHaveLength(0);
  });

  it('with PILOT_END off the run mails nothing', async () => {
    const s = setup();
    await creatorWith(s.h);
    s.h.store.setPilotEnd(false);
    const out = await s.run(DAYS.d30);
    expect(out.summary).toMatchObject({ sent: 0, due: 0, checked: 0 });
    expect(out.summary.skipped['flag-off']).toBe(1);
  });

  it('seriesGrantOf follows the not-revoked grant that ends last', () => {
    const g = (id: string, expiresAt: string, revoked = false) => ({ id, expiresAt: new Date(expiresAt), revokedAt: revoked ? new Date('2026-12-01') : null, createdAt: new Date('2026-10-27') }) as never;
    expect(seriesGrantOf([g('a', '2026-12-26'), g('b', '2027-02-01', true), g('c', '2027-01-10')])).toMatchObject({ id: 'c' });
    expect(seriesGrantOf([g('a', '2026-12-26', true)])).toBeNull();
  });
});
