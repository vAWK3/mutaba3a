import pino from 'pino';
import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';
import { createMailer } from '../../email/mailer.js';
import { MailTransportError, type MailTransport } from '../../email/ports.js';
import { MemoryMailTransport } from '../../email/transports/memory.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { UserLocale } from '../../repositories/ports.js';
import {
  cardTrialDaysOf,
  cardTrialStageOf,
  runCardTrialMail,
  sendCardTrialCharged,
  type CardTrialFacts,
  type CardTrialMailRunOptions,
} from '../card-trial-mail.js';
import type { CardTrialMailSentEvent } from '../trial-events.js';
import { readable } from '../../test/mail-text.js';

/**
 * MUT-1356 (epic MUT-466, ADR-528): a card trial's mails. Three reminders before the charge (7 and 3 days before the
 * trial's last day, and on it) from the daily job, and one after the first charge from `invoice.paid`. Each once per
 * subscription and stage; Stripe's own subscription decides (trialing, not cancelling, a card on file).
 */
const logger = pino({ level: 'silent' });
const DAY = 24 * 60 * 60 * 1000;
const ORIGIN = 'https://portal.example.test';
/** The daily job runs at 10:00 Asia/Jerusalem: 08:00Z in winter (UTC+2). */
const runOn = (month: number, day: number, year = 2026) => new Date(Date.UTC(year, month - 1, day, 8, 0, 0));
/** Trial ends Tuesday 2026-12-22 at 09:00 Jerusalem (07:00Z): the last day is Monday the 21st, the charge day the 22nd. */
const TRIAL_END = new Date('2026-12-22T07:00:00Z');
let seq = 0;

describe('cardTrialDaysOf / cardTrialStageOf (pure)', () => {
  it('the charge day is trial_end’s day in Jerusalem, the last day the day before, whatever the hour', () => {
    expect(cardTrialDaysOf(TRIAL_END)).toEqual({ endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 } });
    // 23:00 Jerusalem the same day.
    expect(cardTrialDaysOf(new Date('2026-12-22T21:00:00Z'))).toEqual({ endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 } });
    // 00:30 Jerusalem on the 22nd is still the 21st in UTC: Jerusalem decides.
    expect(cardTrialDaysOf(new Date('2026-12-21T22:30:00Z'))).toEqual({ endDate: { year: 2026, month: 12, day: 21 }, chargeDate: { year: 2026, month: 12, day: 22 } });
  });

  it.each([
    ['09:00 Jerusalem', TRIAL_END],
    ['23:00 Jerusalem', new Date('2026-12-22T21:00:00Z')],
  ])('trial_end at %s: 7-days on the 14th and 15th, 3-days on the 18th and 19th, last-day on the 21st, nothing else', (_, end) => {
    const stages = Array.from({ length: 12 }, (__, i) => [12 + i, cardTrialStageOf(end, runOn(12, 12 + i))] as const).filter(([, s]) => s !== null);
    expect(stages).toEqual([
      [14, '7-days'],
      [15, '7-days'],
      [18, '3-days'],
      [19, '3-days'],
      [21, 'last-day'],
    ]);
  });

  it('nothing once the trial has ended, nor on the charge day before the charge (no "cancel today" that would be false)', () => {
    expect(cardTrialStageOf(TRIAL_END, new Date('2026-12-22T06:00:00Z'))).toBeNull();
    expect(cardTrialStageOf(TRIAL_END, TRIAL_END)).toBeNull();
    expect(cardTrialStageOf(TRIAL_END, new Date(TRIAL_END.getTime() + DAY))).toBeNull();
  });

  it('across the spring clock change (Israel moves to UTC+3 on 2027-03-26): days are Jerusalem days', () => {
    // 00:30 Jerusalem (summer time) on Sunday 2027-03-28 is 21:30Z on the 27th.
    const end = new Date('2027-03-27T21:30:00Z');
    expect(cardTrialDaysOf(end)).toEqual({ endDate: { year: 2027, month: 3, day: 27 }, chargeDate: { year: 2027, month: 3, day: 28 } });
    // The 10:00 run is 07:00Z in summer time.
    expect(cardTrialStageOf(end, new Date('2027-03-27T07:00:00Z'))).toBe('last-day');
    expect(cardTrialStageOf(end, new Date('2027-03-24T08:00:00Z'))).toBe('3-days');
    expect(cardTrialStageOf(end, new Date('2027-03-20T08:00:00Z'))).toBe('7-days');
  });
});

function harness() {
  const store = new MemoryLedgerStore();
  const clock = { now: runOn(12, 14) };
  let transport: MailTransport = new MemoryMailTransport(() => clock.now);
  const outbox = transport as MemoryMailTransport;
  const mailerOf = () => createMailer({ transport, store, logger, now: () => clock.now, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
  let mailer = mailerOf();
  const stripe = new Map<string, CardTrialFacts | Error | null>();
  const asked: string[] = [];
  const events: CardTrialMailSentEvent[] = [];
  const cardTrialOf = async (id: string) => {
    asked.push(id);
    const facts = stripe.get(id);
    if (facts instanceof Error) throw facts;
    return facts ?? null;
  };

  async function subscriber(opts: { locale?: UserLocale; trialEnd?: Date; linked?: boolean; cancelAtPeriodEnd?: boolean } = {}) {
    const { user } = await store.users.create({
      email: `card${++seq}@studio.example`,
      displayName: 'Rana Saleh',
      passwordHash: 'x',
      locale: opts.locale ?? 'en',
      personal: { name: 'Personal', slug: `personal-c${seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: clock.now,
    });
    const customer = `cus_c${seq}`;
    const subscriptionId = `sub_c${seq}`;
    const trialEnd = opts.trialEnd ?? TRIAL_END;
    await store.billing.saveAccount({ stripeCustomerId: customer, userId: opts.linked === false ? null : user.id, country: 'IL', currency: 'ILS', at: clock.now, linkAudit: [] });
    await store.billing.saveSubscription({
      stripeCustomerId: customer,
      stripeSubscriptionId: subscriptionId,
      tier: 'SOLO',
      organizationId: null,
      status: 'trialing',
      currentPeriodEnd: trialEnd,
      cancelAtPeriodEnd: opts.cancelAtPeriodEnd ?? false,
      priceLookupKey: 'solo_list_monthly_ils',
      founderUntil: null,
      offerId: null,
      stripeUpdatedAt: clock.now,
      at: clock.now,
      audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
    });
    stripe.set(subscriptionId, { status: 'trialing', cancelAtPeriodEnd: false, trialEnd, card4: '4242', unitAmount: 2900, currency: 'ILS', interval: 'month', lookupKey: 'solo_list_monthly_ils' });
    return { user, customer, subscriptionId, trialEnd };
  }

  const options = (over: Partial<CardTrialMailRunOptions> = {}): CardTrialMailRunOptions => ({
    store,
    mailer,
    logger,
    now: clock.now,
    stripe: { cardTrialOf },
    manageLink: `${ORIGIN}/?billing=true`,
    dryRun: false,
    events: { cardTrialMailSent: (e) => void events.push(e) },
    ...over,
  });

  /** The first paid invoice after the trial, as `invoice.paid` carries it. */
  const invoice = (customer: string, subscriptionId: string, over: Record<string, unknown> = {}) =>
    ({
      id: `in_c${++seq}`,
      object: 'invoice',
      customer,
      billing_reason: 'subscription_cycle',
      amount_paid: 3393,
      currency: 'ils',
      created: TRIAL_END.getTime() / 1000,
      status_transitions: { paid_at: TRIAL_END.getTime() / 1000 + 3600 },
      hosted_invoice_url: 'https://invoice.stripe.com/i/acct_1/test_inv',
      parent: { type: 'subscription_details', subscription_details: { subscription: subscriptionId } },
      lines: { data: [{ period: { start: TRIAL_END.getTime() / 1000, end: new Date('2027-01-22T07:00:00Z').getTime() / 1000 } }] },
      ...over,
    }) as unknown as Stripe.Invoice;

  const charged = (inv: Stripe.Invoice) => sendCardTrialCharged({ store, mailer, logger, stripe: { cardTrialOf }, manageLink: `${ORIGIN}/?billing=true`, events: { cardTrialMailSent: (e) => void events.push(e) } }, inv);

  return {
    store,
    outbox,
    stripe,
    asked,
    events,
    clock,
    subscriber,
    invoice,
    charged,
    useTransport(next: MailTransport) {
      transport = next;
      mailer = mailerOf();
    },
    run: (over: Partial<CardTrialMailRunOptions> = {}) => runCardTrialMail(options(over)),
    at(date: Date) {
      clock.now = date;
    },
  };
}

describe('runCardTrialMail (MUT-1356 reminders)', () => {
  it('7 days before the last day: plan, price before VAT, charge day with its weekday, card, Manage billing; once', async () => {
    const h = harness();
    const { user, subscriptionId } = await h.subscriber();
    const first = await h.run();
    expect(first.summary).toMatchObject({ checked: 1, due: 1, sent: 1, duplicate: 0, incomplete: false });
    const [mail] = h.outbox.list({ to: user.email });
    expect(mail!.template).toBe('card-trial-7-days');
    expect(mail!.subject).toBe('Your MTB3A free trial ends on Monday, December 21, 2026');
    expect(mail!.text).toContain('Your free trial ends in 7 days');
    expect(readable(mail!.text)).toContain('Plan: Pro, monthly');
    expect(readable(mail!.text)).toContain('Charged on: Tuesday, December 22, 2026');
    expect(readable(mail!.text)).toContain('Price: ₪29 a month, plus VAT where it applies');
    expect(readable(mail!.text)).toContain('Card: Ending in 4242');
    expect(mail!.text).toContain('Cancel by the end of Monday, December 21, 2026 and nothing is charged.');
    expect(mail!.text).toContain(`${ORIGIN}/?billing=true`);
    expect(h.events).toEqual([{ stage: 'seven_days', locale: 'en' }]);
    // A second run that day: the send log answers without asking Stripe again.
    const second = await h.run();
    expect(second.summary).toMatchObject({ sent: 0, duplicate: 1 });
    expect(h.asked).toEqual([subscriptionId]);
    expect(h.outbox.list({ to: user.email })).toHaveLength(1);
  });

  it('across the whole trial, day by day: exactly the 7-day, 3-day and last-day mails, in that order', async () => {
    const h = harness();
    const { user } = await h.subscriber();
    for (let day = 8; day <= 23; day++) {
      h.at(runOn(12, day));
      await h.run({ now: runOn(12, day) });
    }
    expect(h.outbox.list({ to: user.email }).map((m) => m.template)).toEqual(['card-trial-7-days', 'card-trial-3-days', 'card-trial-last-day']);
    const last = h.outbox.list({ to: user.email })[2]!;
    expect(last.subject).toBe('Your MTB3A free trial ends today');
    expect(last.text).toContain('Cancel today and nothing is charged.');
    expect(h.events.map((e) => e.stage)).toEqual(['seven_days', 'three_days', 'last_day']);
  });

  it('a missed day catches up the next day, never twice', async () => {
    const h = harness();
    const { user } = await h.subscriber();
    h.at(runOn(12, 15));
    await h.run({ now: runOn(12, 15) });
    h.at(runOn(12, 19));
    await h.run({ now: runOn(12, 19) });
    await h.run({ now: runOn(12, 19) });
    expect(h.outbox.list({ to: user.email }).map((m) => m.template)).toEqual(['card-trial-7-days', 'card-trial-3-days']);
  });

  it('Arabic by default (ADR-077): the deck’s words, Levantine months and weekdays', async () => {
    const h = harness();
    const { user } = await h.subscriber({ locale: 'ar' });
    await h.run();
    const [mail] = h.outbox.list({ to: user.email });
    expect(mail!.subject).toBe('تنتهي تجربتك المجانية في متابعة يوم الاثنين، 21 كانون الأول 2026');
    expect(readable(mail!.text)).toContain('يوم الخصم: الثلاثاء، 22 كانون الأول 2026');
    expect(readable(mail!.text)).toContain('برنامج الاشتراك: «احترافي»، شهريًا');
    expect(readable(mail!.text)).toContain('البطاقة: تنتهي بالأرقام 4242');
    expect(h.events).toEqual([{ stage: 'seven_days', locale: 'ar' }]);
  });

  it('a yearly plan names the year', async () => {
    const h = harness();
    const { user, subscriptionId } = await h.subscriber();
    h.stripe.set(subscriptionId, { ...(h.stripe.get(subscriptionId) as CardTrialFacts), interval: 'year', unitAmount: 29000, lookupKey: 'solo_list_yearly_ils' });
    await h.run();
    const [mail] = h.outbox.list({ to: user.email });
    expect(readable(mail!.text)).toContain('Plan: Pro, yearly');
    expect(readable(mail!.text)).toContain('Price: ₪290 a year, plus VAT where it applies');
  });

  it('Stripe decides: cancelled, no longer trialing, no card, or gone, and nothing is mailed', async () => {
    const h = harness();
    const cancelling = await h.subscriber();
    const active = await h.subscriber();
    const cardless = await h.subscriber();
    const gone = await h.subscriber();
    h.stripe.set(cancelling.subscriptionId, { ...(h.stripe.get(cancelling.subscriptionId) as CardTrialFacts), cancelAtPeriodEnd: true });
    h.stripe.set(active.subscriptionId, { ...(h.stripe.get(active.subscriptionId) as CardTrialFacts), status: 'active' });
    h.stripe.set(cardless.subscriptionId, { ...(h.stripe.get(cardless.subscriptionId) as CardTrialFacts), card4: null });
    h.stripe.set(gone.subscriptionId, null);
    const { summary } = await h.run();
    expect(summary).toMatchObject({ checked: 4, due: 0, sent: 0, skipped: { cancelling: 1, notTrialing: 1, noCard: 1, gone: 1 } });
    expect(h.outbox.list({})).toHaveLength(0);
  });

  it('a trial cancelled in the mirror, or a payer not linked, is not a candidate', async () => {
    const h = harness();
    await h.subscriber({ cancelAtPeriodEnd: true });
    await h.subscriber({ linked: false });
    const { summary } = await h.run();
    expect(summary).toMatchObject({ checked: 0, sent: 0 });
    expect(h.asked).toEqual([]);
  });

  it('a dry run asks Stripe and mails nothing', async () => {
    const h = harness();
    await h.subscriber();
    const { summary, rows } = await h.run({ dryRun: true });
    expect(summary).toMatchObject({ checked: 1, due: 1, sent: 0 });
    expect(rows[0]).toMatchObject({ stage: '7-days', action: 'send', outcome: null });
    expect(h.outbox.list({})).toHaveLength(0);
    expect(h.events).toEqual([]);
  });

  it('MUT-865: a rejected send is final: the next day inside the same window does not try again', async () => {
    const h = harness();
    const bad = { kind: 'resend' as const, calls: 0, deliver: async () => { bad.calls++; throw new MailTransportError('rejected', 'invalid to address', 422); } };
    h.useTransport(bad);
    await h.subscriber();
    expect((await h.run()).rows[0]!.outcome).toBe('failed');
    h.at(runOn(12, 15));
    expect((await h.run({ now: runOn(12, 15) })).rows[0]!.outcome).toBe('duplicate');
    expect(bad.calls).toBe(1);
    expect(h.events).toEqual([]);
  });

  it('one Stripe failure costs only that mail; the rest still go', async () => {
    const h = harness();
    const broken = await h.subscriber();
    const fine = await h.subscriber();
    h.stripe.set(broken.subscriptionId, new Error('stripe down'));
    const { summary } = await h.run();
    expect(summary).toMatchObject({ checked: 2, sent: 1, notSent: 1 });
    expect(h.outbox.list({ to: fine.user.email })).toHaveLength(1);
  });

  it('stops at its budget share and says so', async () => {
    const h = harness();
    await h.subscriber();
    const { summary } = await h.run({ budgetMs: 0, elapsedMs: () => 1 });
    expect(summary).toMatchObject({ checked: 0, incomplete: true });
  });
});

describe('sendCardTrialCharged (MUT-1356, invoice.paid)', () => {
  it('the first paid invoice after the trial: amount charged with VAT, day, card, next payment, Manage billing and the invoice; once', async () => {
    const h = harness();
    const { user, customer, subscriptionId } = await h.subscriber();
    h.at(new Date(TRIAL_END.getTime() + 3600_000));
    const inv = h.invoice(customer, subscriptionId);
    expect(await h.charged(inv)).toBe('sent');
    const [mail] = h.outbox.list({ to: user.email });
    expect(mail!.template).toBe('card-trial-charged');
    expect(mail!.subject).toBe('Your MTB3A Pro plan has started');
    expect(mail!.html).toContain('We charged ₪33.93 to your card ending in 4242.');
    expect(readable(mail!.text)).toContain('Amount: ₪33.93');
    expect(readable(mail!.text)).toContain('Date: Tuesday, December 22, 2026');
    expect(readable(mail!.text)).toContain('Next payment: Friday, January 22, 2027');
    expect(mail!.text).toContain('https://invoice.stripe.com/i/acct_1/test_inv');
    expect(h.events).toEqual([{ stage: 'charged', locale: 'en' }]);
    // A webhook replay: the send log answers before any Stripe read.
    h.asked.length = 0;
    expect(await h.charged(inv)).toBe('already-sent');
    expect(h.asked).toEqual([]);
    expect(h.outbox.list({ to: user.email })).toHaveLength(1);
  });

  it('later renewals, the first invoice of a subscription, a $0 invoice or one without a subscription send nothing', async () => {
    const h = harness();
    const { customer, subscriptionId } = await h.subscriber();
    const nextPeriod = { start: new Date('2027-01-22T07:00:00Z').getTime() / 1000, end: new Date('2027-02-22T07:00:00Z').getTime() / 1000 };
    expect(await h.charged(h.invoice(customer, subscriptionId, { lines: { data: [{ period: nextPeriod }] } }))).toBe('not-first-charge');
    expect(await h.charged(h.invoice(customer, subscriptionId, { billing_reason: 'subscription_create' }))).toBe('not-first-charge');
    expect(await h.charged(h.invoice(customer, subscriptionId, { amount_paid: 0 }))).toBe('not-first-charge');
    expect(await h.charged(h.invoice(customer, subscriptionId, { parent: null }))).toBe('not-first-charge');
    expect(h.outbox.list({})).toHaveLength(0);
  });

  it('a subscription that never had a trial sends nothing', async () => {
    const h = harness();
    const { customer, subscriptionId } = await h.subscriber();
    h.stripe.set(subscriptionId, { ...(h.stripe.get(subscriptionId) as CardTrialFacts), status: 'active', trialEnd: null });
    expect(await h.charged(h.invoice(customer, subscriptionId))).toBe('not-first-charge');
  });

  it('no invoice link when Stripe gave none; Arabic by the person’s language', async () => {
    const h = harness();
    const { user, customer, subscriptionId } = await h.subscriber({ locale: 'ar' });
    expect(await h.charged(h.invoice(customer, subscriptionId, { hosted_invoice_url: null }))).toBe('sent');
    const [mail] = h.outbox.list({ to: user.email });
    expect(mail!.subject).toBe('بدأ اشتراكك في برنامج «احترافي» في متابعة');
    expect(readable(mail!.text)).toContain('الدفعة التالية: الجمعة، 22 كانون الثاني 2027');
    expect(mail!.text).not.toContain('invoice.stripe.com');
    expect(mail!.text).not.toContain('الفاتورة');
  });

  it('a payer not linked to a person is not mailed', async () => {
    const h = harness();
    const { customer, subscriptionId } = await h.subscriber({ linked: false });
    expect(await h.charged(h.invoice(customer, subscriptionId))).toBe('no-payer');
    expect(h.outbox.list({})).toHaveLength(0);
  });
});
