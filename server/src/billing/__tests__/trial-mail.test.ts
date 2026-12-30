import { randomUUID } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../../email/mailer.js';
import type { MailTransport } from '../../email/ports.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import { NOOP_TRANSPORT } from '../../email/transports/noop.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { UserLocale } from '../../repositories/ports.js';
import { MailTransportError } from '../../email/ports.js';
import { runTrialMail, trialMailLinks, trialMailStageOf, TRIAL_MAIL_TIME_BUDGET_MS, type TrialMailRunOptions } from '../trial-mail.js';

/**
 * MUT-419 (ADR-160 D3): the trial reminders. A1: with the memory mailer and a fixed clock each stage sends exactly
 * once, never to a covered, paying or suppressed account. A2: running twice on one day sends nothing new. Stages come
 * from `trialTimelineOf`; who is mailed from the same resolver the lapse gate uses (MUT-361).
 */
const DAY = 86_400_000;
const HOUR = 3_600_000;
const logger = pino({ level: 'silent' });
/** The trial started at 10:30 UTC; the daily job runs at 10:00 UTC. */
const START = new Date('2026-11-01T10:30:00Z');
const jobAt = (day: number) => new Date(Date.UTC(2026, 10, 1 + day, 10, 0, 0));
const ORIGIN = 'https://portal.example.test';

let seq = 0;

function harness(transport: MailTransport | null = null) {
  const store = new MemoryLedgerStore();
  let clock = jobAt(0);
  const outbox = new MemoryMailTransport(() => clock);
  const makeMailer = (t: MailTransport) =>
    createMailer({ transport: t, store, logger, now: () => clock, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
  let mailer = makeMailer(transport ?? outbox);

  async function person(opts: { locale?: UserLocale; trialStart?: Date | null; organizationId?: string } = {}) {
    const { user, personalOrganization } = await store.users.create({
      email: `trial${++seq}@studio.example`,
      displayName: 'Rana Saleh',
      passwordHash: 'x',
      locale: opts.locale ?? 'en',
      ...(opts.organizationId ? { organizationId: opts.organizationId } : {}),
      personal: { name: 'Personal', slug: `personal-${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: START,
    });
    if (opts.trialStart !== null) await store.billing.setTrialStart(user.id, opts.trialStart ?? START);
    return { user, personal: personalOrganization };
  }

  async function subscribe(userId: string, status: string) {
    const customer = `cus_${++seq}`;
    await store.billing.saveAccount({ stripeCustomerId: customer, userId, country: 'IL', currency: 'ILS', at: START, linkAudit: [] });
    await store.billing.saveSubscription({
      stripeCustomerId: customer,
      stripeSubscriptionId: `sub_${seq}`,
      tier: 'FREELANCER',
      organizationId: null,
      status,
      currentPeriodEnd: new Date(START.getTime() + 60 * DAY),
      cancelAtPeriodEnd: false,
      priceLookupKey: 'freelancer_list_monthly_ils',
      founderUntil: null,
      stripeUpdatedAt: START,
      at: START,
      audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
    });
  }

  async function grant(target: { userId: string } | { organizationId: string }) {
    await store.billing.createGrant({
      id: randomUUID(),
      userId: 'userId' in target ? target.userId : null,
      organizationId: 'organizationId' in target ? target.organizationId : null,
      tier: 'FREELANCER',
      reason: 'pilot',
      expiresAt: null,
      grantedBy: 'admin',
      at: START,
      audit: [],
    });
  }

  const options = (overrides: Partial<TrialMailRunOptions> = {}): TrialMailRunOptions => ({
    store,
    mailer,
    logger,
    now: clock,
    gateOn: true,
    links: trialMailLinks(ORIGIN),
    dryRun: false,
    paymentsOpen: true,
    ...overrides,
  });

  return {
    store,
    outbox,
    person,
    subscribe,
    grant,
    setClock: (at: Date) => {
      clock = at;
    },
    useTransport: (t: MailTransport) => {
      mailer = makeMailer(t);
    },
    run: (overrides: Partial<TrialMailRunOptions> = {}) => runTrialMail(options(overrides)),
  };
}

describe('trialMailStageOf (MUT-419 D1, D2)', () => {
  const at = (days: number, hours = 0) => new Date(START.getTime() + days * DAY + hours * HOUR);
  it.each([
    ['day 26.9', at(26, 22), null],
    ['day 27 exactly', at(27), { stage: 'ending-soon', daysLeft: 3 }],
    ['day 27.5', at(27, 12), { stage: 'ending-soon', daysLeft: 3 }],
    ['day 28', at(28), { stage: 'ending-soon', daysLeft: 2 }],
    ['day 29.5', at(29, 12), { stage: 'ending-soon', daysLeft: 1 }],
    ['the trial’s end', at(30), { stage: 'ended', daysLeft: null }],
    ['day 42.9', at(42, 22), { stage: 'ended', daysLeft: null }],
    ['day 43', at(43), { stage: 'locking-soon', daysLeft: 3 }],
    ['day 45.9', at(45, 22), { stage: 'locking-soon', daysLeft: 1 }],
    ['the lock', at(46), null],
    ['before the trial', at(-1), null],
  ])('%s', (_label, now, expected) => {
    expect(trialMailStageOf(START, now)).toEqual(expected);
  });

  it('MUT-731: with Starter on, the day-43 "locking soon" stage is never due (nothing locks); the earlier ones are', () => {
    expect(trialMailStageOf(START, at(43), { starter: true })).toBeNull();
    expect(trialMailStageOf(START, at(45, 22), { starter: true })).toBeNull();
    expect(trialMailStageOf(START, at(30), { starter: true })).toEqual({ stage: 'ended', daysLeft: null });
    expect(trialMailStageOf(START, at(28), { starter: true })).toEqual({ stage: 'ending-soon', daysLeft: 2 });
  });

  it('R3: a daily run never says more days than are left (job at 10:00, trial started at 10:30)', () => {
    // Day 27's run is half an hour before the window opens; day 28's has 2 days and 30 minutes left: "within 3 days".
    expect(trialMailStageOf(START, jobAt(27))).toBeNull();
    expect(trialMailStageOf(START, jobAt(28))).toEqual({ stage: 'ending-soon', daysLeft: 3 });
    expect(trialMailStageOf(START, jobAt(44))).toEqual({ stage: 'locking-soon', daysLeft: 3 });
  });
});

describe('runTrialMail (MUT-419)', () => {
  it('ADR-811: with payments closed no stage is sent', async () => {
    const h = harness();
    const { user } = await h.person();
    for (let day = 0; day <= 48; day++) {
      h.setClock(jobAt(day));
      await h.run({ now: jobAt(day), paymentsOpen: false });
    }
    expect(h.outbox.list({ to: user.email })).toHaveLength(0);
  });

  it('A1: a trial person with no card gets each stage exactly once, in order, when the job runs every day', async () => {
    const h = harness();
    const { user } = await h.person();
    for (let day = 0; day <= 48; day++) {
      h.setClock(jobAt(day));
      await h.run({ now: jobAt(day) });
    }
    const mails = h.outbox.list({ to: user.email });
    expect(mails.map((m) => [m.template, m.at.slice(0, 10)])).toEqual([
      ['trial-ending-soon', '2026-11-29'],
      ['trial-ended', '2026-12-02'],
      ['trial-locking-soon', '2026-12-15'],
    ]);
    expect(mails[0]!.subject).toBe('Your MTB3A free trial ends within 3 days');
    expect(mails[0]!.text).toContain(`${ORIGIN}/?billing=true&step=subscribe`);
    expect(mails[1]!.text).toContain(`${ORIGIN}/?yourData=true`);
    expect(mails[2]!.subject).toBe('Your MTB3A account locks within 3 days');
  });

  it('MUT-525 (R9b, D8): while the launch offer runs, every mail the run sends carries its line; without it, none does', async () => {
    const h = harness();
    const { user } = await h.person({ locale: 'ar' });
    const other = await h.person();
    h.setClock(jobAt(28));
    await h.run({ now: jobAt(28), offer: { percentOff: 50, endsOn: { year: 2027, month: 2, day: 1 } } });
    const [arMail] = h.outbox.list({ to: user.email });
    expect(arMail!.text).toContain('عرض الإطلاق: خصم 50% على سنتك الأولى في الاشتراك السنوي');
    expect(arMail!.text).toContain('احصل على خصم 50%');
    expect(h.outbox.list({ to: other.user.email })[0]!.text).toContain('Launch offer: 50% off your first year on a yearly plan, until February 1, 2027.');
    h.setClock(jobAt(31));
    await h.run({ now: jobAt(31), offer: null });
    const ended = h.outbox.list({ to: other.user.email }).at(-1)!;
    expect(ended.template).toBe('trial-ended');
    expect(ended.text).not.toContain('Launch offer');
  });

  it('A2: running twice on the same day sends nothing new', async () => {
    const h = harness();
    const { user } = await h.person();
    h.setClock(jobAt(31));
    const first = await h.run({ now: jobAt(31) });
    const second = await h.run({ now: jobAt(31) });
    expect(first.summary).toMatchObject({ due: 1, sent: 1, duplicate: 0 });
    expect(second.summary).toMatchObject({ due: 1, sent: 0, duplicate: 1 });
    expect(second.rows).toEqual([expect.objectContaining({ userId: user.id, stage: 'ended', action: 'send', outcome: 'duplicate' })]);
    expect(h.outbox.list({ to: user.email })).toHaveLength(1);
  });

  it('keys each mail trial:<userId>:<stage>, so a later run in another stage still sends', async () => {
    const h = harness();
    const { user } = await h.person();
    h.setClock(jobAt(28));
    await h.run({ now: jobAt(28) });
    h.setClock(jobAt(29));
    expect((await h.run({ now: jobAt(29) })).summary).toMatchObject({ sent: 0, duplicate: 1 });
    h.setClock(jobAt(30));
    // Day 30 at 10:00 is half an hour before the end: still ending-soon, still the same key.
    expect((await h.run({ now: jobAt(30) })).rows[0]).toMatchObject({ stage: 'ending-soon', daysLeft: 1, outcome: 'duplicate' });
    h.setClock(jobAt(31));
    expect((await h.run({ now: jobAt(31) })).rows[0]).toMatchObject({ stage: 'ended', outcome: 'sent' });
    expect(h.outbox.list({ to: user.email }).map((m) => m.template)).toEqual(['trial-ending-soon', 'trial-ended']);
  });

  it('A1: never mails someone paying, covered, suppressed, pending review or disabled', async () => {
    const h = harness();
    const trialing = await h.person(); // Checkout with a trial: a card on file
    await h.subscribe(trialing.user.id, 'trialing');
    const active = await h.person();
    await h.subscribe(active.user.id, 'active');
    const lapsed = await h.person(); // paid, then cancelled: paid-lapse mail is Stripe's (scope out)
    await h.subscribe(lapsed.user.id, 'canceled');
    const granted = await h.person();
    await h.grant({ userId: granted.user.id });
    const suppressed = await h.person();
    await h.store.email.suppress({ email: suppressed.user.email, reason: 'HARD_BOUNCE', eventId: 'msg_1', at: START });
    const pending = await h.person();
    await h.store.users.setStatus(pending.user.id, 'PENDING_REVIEW', START);
    const disabled = await h.person();
    await h.store.users.setStatus(disabled.user.id, 'DISABLED', START);
    const noTrial = await h.person({ trialStart: null });
    const plain = await h.person();

    h.setClock(jobAt(36));
    const { rows, summary } = await h.run({ now: jobAt(36) });
    const why = new Map(rows.map((r) => [r.userId, r.action === 'skip' ? r.skip : r.outcome]));
    expect(why.get(trialing.user.id)).toBe('paying');
    expect(why.get(active.user.id)).toBe('paying');
    expect(why.get(lapsed.user.id)).toBe('paying');
    expect(why.get(granted.user.id)).toBe('covered');
    expect(why.get(suppressed.user.id)).toBe('suppressed');
    expect(why.get(plain.user.id)).toBe('sent');
    for (const absent of [pending, disabled, noTrial]) expect(why.has(absent.user.id)).toBe(false);
    expect(summary).toMatchObject({ due: 1, sent: 1, skipped: { paying: 3, covered: 1, suppressed: 1, otherProfiles: 0, gateOff: 0 } });
    expect(h.outbox.list().map((m) => m.to)).toEqual([plain.user.email]);
  });

  it('R4: skips anyone whose standing the trial alone doesn’t decide, so "your account" is never wrong', async () => {
    const h = harness();
    // A member of an operator firm with no plan (NONE: read-only for ever, never locked).
    const firm = await h.store.organizations.create({ name: 'Firm', slug: `firm-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const firmMember = await h.person({ organizationId: firm.id });
    // A member of a firm with a plan: they keep writing there after their trial.
    const coveredFirm = await h.store.organizations.create({ name: 'Covered', slug: `firm-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await h.grant({ organizationId: coveredFirm.id });
    const coveredMember = await h.person({ organizationId: coveredFirm.id });
    // Their own second profile is covered on its own (an org grant), and one is fed by Malafat.
    const mixed = await h.person();
    const business = await h.store.organizations.createOwned(mixed.user.id, { name: 'Studio', slug: `studio-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: START }, 6, { actorId: mixed.user.id, requestId: null });
    if (business.kind !== 'created') throw new Error('no business profile');
    await h.grant({ organizationId: business.organization.id });
    const malafat = await h.person();
    const fed = await h.store.organizations.createOwned(malafat.user.id, { name: 'Fed', slug: `fed-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: START }, 6, { actorId: malafat.user.id, requestId: null });
    if (fed.kind !== 'created') throw new Error('no business profile');
    await h.store.integrations.connect({ organizationId: fed.organization.id, provider: 'MALAFAT', externalTenantId: `tenant-${seq}`, displayName: 'Fed', connectedByApiKeyId: randomUUID(), at: START });
    // Two profiles of their own, both on the trial: the trial decides everything, so they are mailed.
    const twoOwn = await h.person();
    await h.store.organizations.createOwned(twoOwn.user.id, { name: 'Shop', slug: `shop-${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: START }, 6, { actorId: twoOwn.user.id, requestId: null });

    h.setClock(jobAt(44));
    const { rows } = await h.run({ now: jobAt(44) });
    const why = new Map(rows.map((r) => [r.userId, r.action === 'skip' ? r.skip : r.outcome]));
    expect(why.get(firmMember.user.id)).toBe('other-profiles');
    expect(why.get(coveredMember.user.id)).toBe('other-profiles');
    expect(why.get(mixed.user.id)).toBe('covered');
    expect(why.get(malafat.user.id)).toBe('covered');
    expect(why.get(twoOwn.user.id)).toBe('sent');
    expect(h.outbox.list().map((m) => [m.to, m.template])).toEqual([[twoOwn.user.email, 'trial-locking-soon']]);
  });

  it('A3: writes in the person’s language (Arabic by default)', async () => {
    const h = harness();
    const ar = await h.person({ locale: 'ar' });
    const en = await h.person({ locale: 'en' });
    h.setClock(jobAt(28));
    await h.run({ now: jobAt(28) });
    const [arMail] = h.outbox.list({ to: ar.user.email });
    const [enMail] = h.outbox.list({ to: en.user.email });
    expect(arMail).toMatchObject({ locale: 'ar', subject: 'تنتهي تجربتك المجانية في متابعة خلال 3 أيام' });
    expect(arMail!.html).toContain('<html lang="ar" dir="rtl">');
    expect(enMail).toMatchObject({ locale: 'en', subject: 'Your MTB3A free trial ends within 3 days' });
  });

  it('a dry run lists who would get what and mails nothing; the real run afterwards still sends', async () => {
    const h = harness();
    const due = await h.person();
    const paying = await h.person();
    await h.subscribe(paying.user.id, 'active');
    h.setClock(jobAt(44));
    const dry = await h.run({ now: jobAt(44), dryRun: true });
    expect(dry.summary).toMatchObject({ dryRun: true, due: 1, sent: 0, skipped: { paying: 1 } });
    expect(dry.rows).toEqual(
      expect.arrayContaining([
        { userId: due.user.id, email: due.user.email, locale: 'en', stage: 'locking-soon', daysLeft: 3, action: 'send', skip: null, outcome: null },
        expect.objectContaining({ userId: paying.user.id, action: 'skip', skip: 'paying' }),
      ]),
    );
    expect(h.outbox.list()).toHaveLength(0);
    expect((await h.run({ now: jobAt(44) })).summary).toMatchObject({ sent: 1 });
  });

  it('with mail off nothing is claimed, so turning mail on later still sends', async () => {
    const h = harness(NOOP_TRANSPORT);
    const { user } = await h.person();
    h.setClock(jobAt(36));
    const off = await h.run({ now: jobAt(36) });
    expect(off.summary).toMatchObject({ due: 1, sent: 0, notSent: 1 });
    expect(off.rows[0]!.outcome).toBe('disabled');
    h.useTransport(h.outbox);
    await h.run({ now: jobAt(36) });
    expect(h.outbox.list({ to: user.email }).map((m) => m.template)).toEqual(['trial-ended']);
  });

  describe('MUT-865: what the send log already knows', () => {
    /** A transport that fails every delivery with this error, counting the attempts. */
    const failing = (error: MailTransportError) => {
      const transport = { kind: 'resend' as const, calls: 0, deliver: async () => { transport.calls++; throw error; } };
      return transport;
    };

    it('R2: a rejected send is final: tomorrow’s run does not try the address again', async () => {
      const h = harness();
      const bad = failing(new MailTransportError('rejected', 'invalid to address', 422));
      h.useTransport(bad);
      await h.person();
      h.setClock(jobAt(36));
      expect((await h.run({ now: jobAt(36) })).rows[0]!.outcome).toBe('failed');
      expect(bad.calls).toBe(1);
      h.setClock(jobAt(37));
      const next = await h.run({ now: jobAt(37) });
      expect(next.rows[0]!.outcome).toBe('duplicate');
      expect(bad.calls).toBe(1);
    });

    it.each([
      ['a rate limit', new MailTransportError('rate_limited', 'slow down', 429)],
      ['a provider outage', new MailTransportError('unavailable', 'down', 503)],
      ['a refused account key', new MailTransportError('rejected', 'API key is invalid', 401)],
      ['a domain not verified', new MailTransportError('rejected', 'domain is not verified', 403)],
    ])('R2: %s stays retryable', async (_label, error) => {
      const h = harness();
      const bad = failing(error);
      h.useTransport(bad);
      await h.person();
      h.setClock(jobAt(36));
      await h.run({ now: jobAt(36) });
      h.setClock(jobAt(37));
      expect((await h.run({ now: jobAt(37) })).rows[0]!.outcome).toBe('failed');
      expect(bad.calls).toBe(2);
    });

    it('R3: an UNCERTAIN send is counted as sent: the next run does not send it again', async () => {
      const h = harness();
      const slow = failing(new MailTransportError('timeout', 'timed out'));
      h.useTransport(slow);
      await h.person();
      h.setClock(jobAt(36));
      await h.run({ now: jobAt(36) });
      h.useTransport(h.outbox);
      h.setClock(jobAt(37));
      const next = await h.run({ now: jobAt(37) });
      expect(next.rows[0]!.outcome).toBe('duplicate');
      expect(h.outbox.list()).toHaveLength(0);
    });

    it('R4: the oldest trial, the nearest to its end, is walked first', async () => {
      const h = harness();
      const newer = await h.person({ trialStart: new Date(START.getTime() + 2 * DAY) });
      const oldest = await h.person({ trialStart: new Date(START.getTime() - 3 * DAY) });
      h.setClock(jobAt(37));
      const { rows } = await h.run({ now: jobAt(37) });
      expect(rows.map((r) => r.userId)).toEqual([oldest.user.id, newer.user.id]);
    });

    it('R1: an incomplete run logs at error, which the alert matches', async () => {
      const entries: Array<{ level: number; msg: string }> = [];
      const spy = pino({ level: 'info' }, { write: (line: string) => { const e = JSON.parse(line) as { level: number; msg: string }; entries.push(e); } });
      const h = harness();
      await h.person();
      h.setClock(jobAt(36));
      await h.run({ now: jobAt(36), logger: spy, elapsedMs: () => TRIAL_MAIL_TIME_BUDGET_MS + 1 });
      expect(entries.find((e) => e.msg === 'trial mail run incomplete')?.level).toBe(50);
    });
  });

  it('R5: with the lapse gate off nobody goes read-only or locks, so nothing is mailed', async () => {
    const h = harness();
    await h.person();
    h.setClock(jobAt(36));
    const { summary, rows } = await h.run({ now: jobAt(36), gateOn: false });
    expect(summary).toMatchObject({ due: 0, sent: 0, skipped: { gateOff: 1 } });
    expect(rows[0]).toMatchObject({ action: 'skip', skip: 'gate-off' });
    expect(h.outbox.list()).toHaveLength(0);
  });

  it('R1: stops starting sends once its time budget is spent, and the next run sends the rest once', async () => {
    const h = harness();
    const first = await h.person({ trialStart: new Date(START.getTime() - HOUR) });
    const second = await h.person();
    h.setClock(jobAt(36));
    // The budget is measured on its own clock, not the business one: the run's `now` stays fixed.
    const ticks = [0, TRIAL_MAIL_TIME_BUDGET_MS + 1];
    const cut = await h.run({ now: jobAt(36), elapsedMs: () => ticks.shift() ?? Number.POSITIVE_INFINITY });
    expect(cut.summary).toMatchObject({ incomplete: true, sent: 1 });
    expect(cut.rows.map((r) => r.userId)).toEqual([first.user.id]);
    const rest = await h.run({ now: jobAt(36) });
    expect(rest.summary).toMatchObject({ incomplete: false, sent: 1, duplicate: 1 });
    expect(h.outbox.list().map((m) => m.to)).toEqual([first.user.email, second.user.email]);
  });

  it('MUT-861: 1000 candidates read in pages, not per person, and the run completes inside its budget', async () => {
    const h = harness();
    for (let i = 0; i < 1000; i++) await h.person();
    h.setClock(jobAt(36));
    // Every store read costs 20 ms of simulated latency, on the run's own clock.
    let reads = 0;
    let profileReads = 0;
    const LATENCY_MS = 20;
    const counted = <T extends object>(repo: T, methods: (keyof T)[], profile = true) => {
      for (const m of methods) {
        const original = (repo[m] as unknown as (...a: unknown[]) => unknown).bind(repo);
        (repo as Record<keyof T, unknown>)[m] = (...a: unknown[]) => {
          reads++;
          if (profile) profileReads++;
          return original(...a);
        };
      }
    };
    counted(h.store.memberships, ['listByUser', 'listByUsers']);
    counted(h.store.organizations, ['getById', 'getByIds']);
    counted(h.store.integrations, ['findByOrganizationAndProvider', 'listByOrganizationsAndProvider']);
    counted(h.store.billing, ['factsFor']);
    counted(h.store.email, ['isSuppressed'], false);
    const { summary } = await h.run({ now: jobAt(36), elapsedMs: () => reads * LATENCY_MS });
    expect(summary).toMatchObject({ checked: 1000, due: 1000, incomplete: false });
    // Ten pages of 100: a handful of reads each for profiles and billing facts, none per person.
    expect(profileReads).toBeLessThanOrEqual(10 * 5);
    expect(reads * LATENCY_MS).toBeLessThan(TRIAL_MAIL_TIME_BUDGET_MS);
  });

  it('one person whose reads fail costs only their own mail: the run goes on and counts it not sent', async () => {
    const h = harness();
    const broken = await h.person({ trialStart: new Date(START.getTime() - HOUR) });
    const fine = await h.person();
    const memberships = h.store.memberships;
    const listByUsers = memberships.listByUsers.bind(memberships);
    // The page read fails, so each person is read alone: only the broken one fails, as before the batching.
    memberships.listByUsers = async (userIds: readonly string[]) => {
      if (userIds.length === 1 && userIds[0] !== broken.user.id) return listByUsers(userIds);
      if (userIds.includes(broken.user.id)) throw new Error('connection reset');
      throw new Error('page read failed');
    };
    h.setClock(jobAt(36));
    const { rows, summary } = await h.run({ now: jobAt(36) });
    expect(rows.map((r) => [r.userId, r.outcome])).toEqual([
      [broken.user.id, 'failed'],
      [fine.user.id, 'sent'],
    ]);
    expect(summary).toMatchObject({ due: 2, sent: 1, notSent: 1 });
    expect(h.outbox.list().map((m) => m.to)).toEqual([fine.user.email]);
  });
});

