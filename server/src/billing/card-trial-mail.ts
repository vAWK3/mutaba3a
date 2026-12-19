import { performance } from 'node:perf_hooks';
import type Stripe from 'stripe';
import { normalizeEmail } from '../auth/users.js';
import type { CalendarDay, CardTrialReminderVars, Mailer, OfferMailPlan, SendResult } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { BillingTierRecord, LedgerStore, UserLocale } from '../repositories/ports.js';
import type { CardTrialMailEvents } from './trial-events.js';
import { jerusalemDayOf } from './offer-read.js';
import { listPriceOf } from './retention.js';
import { customerIdOf, subscriptionIdOfInvoice } from './stripe/mirror.js';

/**
 * MUT-1356 (epic MUT-466, ADR-528): the mails a card trial owes the person, as the terms (2026-12-07, ADR-468 d5) promise
 * and Basel decided on 2026-12-12: 7 days before the trial's last day (the Visa rule), 3 days before, on the last day
 * before the charge, and after the first charge. Separate from the card-less trial's mails (trial-mail.ts).
 *
 * The days, in Asia/Jerusalem. Stripe charges at `trial_end`; that calendar day is the charge day, and the day before it
 * is the trial's last day (`endDate`): cancelling by its end is always before the charge, whatever the hour of
 * `trial_end`. The reminders count days to that last day:
 *
 *   7-days    6–7 days before the last day   (a run missed on the 7th day catches up on the 6th)
 *   3-days    2–3 days before the last day
 *   last-day  on the last day, while the trial still runs
 *
 * The reminders run inside the daily trial-mail job (routes/trial-mail.ts) over the mirror's `trialing` subscriptions;
 * Stripe then decides, since the mirror can be late: still trialing, not cancelling, a card on file. The charged mail is
 * sent from `invoice.paid` (sync.ts) for the first paid invoice after a trial. The send log keeps each
 * `card-trial:<subscription>:<stage>` once (re-runs and webhook replays send nothing more), and a key already sent,
 * uncertain or finally rejected (MUT-865) is not even read again.
 */
export const CARD_TRIAL_STAGES = ['7-days', '3-days', 'last-day', 'charged'] as const;
export type CardTrialStage = (typeof CARD_TRIAL_STAGES)[number];
export type CardTrialReminderStage = Exclude<CardTrialStage, 'charged'>;
/** The job's share of the trial-mail run's 200 s budget; the card-less pass gets the rest. Few subscriptions are due a day. */
export const CARD_TRIAL_MAIL_TIME_BUDGET_MS = 40_000;
/** The furthest a due trial's end can be: the 7-day mail's last day is 7 days off, and the charge a day after that. */
const LOOKAHEAD_DAYS = 9;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The analytics contract's names (docs/analytics/events.json `card_trial_mail_sent`): snake_case, no leading digit. */
export const CARD_TRIAL_EVENT_STAGE: Record<CardTrialStage, string> = { '7-days': 'seven_days', '3-days': 'three_days', 'last-day': 'last_day', charged: 'charged' };

/** What Stripe says about one subscription, as these mails need it; null from the gateway when Stripe no longer has it. */
export interface CardTrialFacts {
  status: string;
  cancelAtPeriodEnd: boolean;
  trialEnd: Date | null;
  /** The last 4 digits of the card Stripe charges; null when there is no card. */
  card4: string | null;
  /** The price before VAT, minor units. */
  unitAmount: number;
  currency: string;
  interval: 'month' | 'year';
  lookupKey: string | null;
}

export const cardTrialKeyOf = (stripeSubscriptionId: string, stage: CardTrialStage): string => `card-trial:${stripeSubscriptionId}:${stage}`;

const dayIndex = (d: CalendarDay) => Date.UTC(d.year, d.month - 1, d.day) / DAY_MS;
const dayOfIndex = (index: number): CalendarDay => {
  const date = new Date(index * DAY_MS);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
};

/** The charge day (trial_end's day) and the trial's last day (the day before), in Asia/Jerusalem. Pure. */
export function cardTrialDaysOf(trialEnd: Date): { endDate: CalendarDay; chargeDate: CalendarDay } {
  const chargeDate = jerusalemDayOf(trialEnd);
  return { endDate: dayOfIndex(dayIndex(chargeDate) - 1), chargeDate };
}

/** The reminder due at `now` for a trial ending at `trialEnd`, or null. Pure. */
export function cardTrialStageOf(trialEnd: Date, now: Date): CardTrialReminderStage | null {
  if (now.getTime() >= trialEnd.getTime()) return null;
  const daysLeft = dayIndex(cardTrialDaysOf(trialEnd).endDate) - dayIndex(jerusalemDayOf(now));
  if (daysLeft === 0) return 'last-day';
  if (daysLeft === 2 || daysLeft === 3) return '3-days';
  if (daysLeft === 6 || daysLeft === 7) return '7-days';
  return null;
}

/** The plan a mail names: the price's own (a list price), else the mirrored tier; the Accountant plan never has a card trial. */
export function planOf(lookupKey: string | null, tier: BillingTierRecord | null): OfferMailPlan {
  const listed = listPriceOf(lookupKey)?.plan;
  if (listed) return listed;
  return tier === 'BUSINESS' ? 'business' : tier === 'FIRM' ? 'firm' : tier === 'FREELANCER' ? 'freelancer' : 'solo';
}

export type CardTrialMailSkip = 'gone' | 'not-trialing' | 'cancelling' | 'no-card' | 'not-due' | 'suppressed';

export interface CardTrialMailRow {
  userId: string;
  email: string;
  locale: UserLocale;
  stripeSubscriptionId: string;
  stage: CardTrialReminderStage;
  action: 'send' | 'skip';
  skip: CardTrialMailSkip | null;
  /** The mailer's answer, or `failed` when Stripe or the mailer threw; null on a skip or a dry run. */
  outcome: SendResult['status'] | null;
}

export interface CardTrialMailSummary {
  checked: number;
  due: number;
  sent: number;
  duplicate: number;
  notSent: number;
  skipped: { gone: number; notTrialing: number; cancelling: number; noCard: number; notDue: number; suppressed: number };
  incomplete: boolean;
}

export interface CardTrialMailRunOptions {
  /** The unguarded store: a job, not a principal's request. */
  store: Pick<LedgerStore, 'billing' | 'email'>;
  mailer: Mailer;
  logger: Logger;
  now: Date;
  stripe: { cardTrialOf(stripeSubscriptionId: string): Promise<CardTrialFacts | null> };
  /** Billing in the portal (`/?billing=true`), where the person cancels or changes the card. */
  manageLink: string;
  dryRun: boolean;
  events?: CardTrialMailEvents;
  elapsedMs?: () => number;
  budgetMs?: number;
}

/** One pass over the card trials ending within the lookahead, soonest first; one Stripe read per subscription due a mail. */
export async function runCardTrialMail(options: CardTrialMailRunOptions): Promise<{ summary: CardTrialMailSummary; rows: CardTrialMailRow[] }> {
  const { store, now, dryRun } = options;
  const started = performance.now();
  const elapsed = options.elapsedMs ?? (() => performance.now() - started);
  const budget = options.budgetMs ?? CARD_TRIAL_MAIL_TIME_BUDGET_MS;
  const candidates = await store.billing.cardTrialCandidates({ endsAfter: now, endsUpTo: new Date(now.getTime() + LOOKAHEAD_DAYS * DAY_MS) });
  const due = candidates.flatMap((candidate) => {
    const stage = cardTrialStageOf(candidate.currentPeriodEnd, now);
    return stage ? [{ candidate, stage }] : [];
  });
  const mailed = due.length > 0 ? await store.email.sentKeys(due.map((d) => cardTrialKeyOf(d.candidate.stripeSubscriptionId, d.stage))) : new Set<string>();

  const rows: CardTrialMailRow[] = [];
  let incomplete = false;
  for (const { candidate, stage } of due) {
    if (elapsed() > budget) {
      incomplete = true;
      break;
    }
    const { userId, email, locale, stripeSubscriptionId } = candidate;
    const row: CardTrialMailRow = { userId, email, locale, stripeSubscriptionId, stage, action: 'send', skip: null, outcome: null };
    rows.push(row);
    if (mailed.has(cardTrialKeyOf(stripeSubscriptionId, stage))) {
      if (!dryRun) row.outcome = 'duplicate';
      continue;
    }
    try {
      const facts = await options.stripe.cardTrialOf(stripeSubscriptionId);
      const decided = decide(facts, now);
      if ('skip' in decided) row.skip = decided.skip;
      else {
        row.stage = decided.stage;
        if (await store.email.isSuppressed(normalizeEmail(email))) row.skip = 'suppressed';
      }
      if (row.skip) row.action = 'skip';
      else if (!dryRun) row.outcome = (await sendReminder(options, row, facts!, candidate.tier)).status;
    } catch (err) {
      // One subscription's failure costs only its mail; its window lasts two days, so tomorrow's run retries it.
      options.logger.error({ err, stripeSubscriptionId, stage }, 'card trial mail failed for one subscription; the next run tries again');
      row.action = 'send';
      row.skip = null;
      row.outcome = 'failed';
    }
  }

  const summary = summarize(rows, incomplete);
  options.logger.info({ cardTrialMail: summary }, dryRun ? 'card trial mail dry run' : 'card trial mail run');
  // MUT-865: an incomplete run pages the operator (monitoring.tf matches this message at ERROR).
  if (incomplete && !dryRun) options.logger.error({ cardTrialMail: summary }, 'trial mail run incomplete');
  return { summary, rows };
}

/** Stripe's word decides: still trialing, not cancelling, a card on file, and a reminder due by Stripe's own trial end. */
function decide(facts: CardTrialFacts | null, now: Date): { stage: CardTrialReminderStage } | { skip: CardTrialMailSkip } {
  if (!facts) return { skip: 'gone' };
  if (facts.status !== 'trialing' || facts.trialEnd === null) return { skip: 'not-trialing' };
  if (facts.cancelAtPeriodEnd) return { skip: 'cancelling' };
  if (facts.card4 === null) return { skip: 'no-card' };
  const stage = cardTrialStageOf(facts.trialEnd, now);
  return stage ? { stage } : { skip: 'not-due' };
}

async function sendReminder(options: CardTrialMailRunOptions, row: CardTrialMailRow, facts: CardTrialFacts, tier: BillingTierRecord): Promise<SendResult> {
  const vars: CardTrialReminderVars = {
    plan: planOf(facts.lookupKey, tier),
    interval: facts.interval,
    price: facts.unitAmount,
    currency: facts.currency,
    ...cardTrialDaysOf(facts.trialEnd!),
    card4: facts.card4!,
    manageLink: options.manageLink,
  };
  const base = { to: row.email, locale: row.locale, idempotencyKey: cardTrialKeyOf(row.stripeSubscriptionId, row.stage), vars };
  const result =
    row.stage === '7-days'
      ? await options.mailer.send({ ...base, template: 'card-trial-7-days' })
      : row.stage === '3-days'
        ? await options.mailer.send({ ...base, template: 'card-trial-3-days' })
        : await options.mailer.send({ ...base, template: 'card-trial-last-day' });
  if (result.status === 'sent') options.events?.cardTrialMailSent({ stage: CARD_TRIAL_EVENT_STAGE[row.stage], locale: row.locale });
  return result;
}

function summarize(rows: readonly CardTrialMailRow[], incomplete: boolean): CardTrialMailSummary {
  const count = (pick: (r: CardTrialMailRow) => boolean) => rows.filter(pick).length;
  const skipped = (reason: CardTrialMailSkip) => count((r) => r.skip === reason);
  return {
    checked: rows.length,
    due: count((r) => r.action === 'send' && r.outcome !== 'failed'),
    sent: count((r) => r.outcome === 'sent'),
    duplicate: count((r) => r.outcome === 'duplicate'),
    notSent: count((r) => r.outcome !== null && r.outcome !== 'sent' && r.outcome !== 'duplicate'),
    skipped: { gone: skipped('gone'), notTrialing: skipped('not-trialing'), cancelling: skipped('cancelling'), noCard: skipped('no-card'), notDue: skipped('not-due'), suppressed: skipped('suppressed') },
    incomplete,
  };
}

export interface CardTrialChargedDependencies {
  /** The unguarded store: a webhook, not a principal's request. */
  store: Pick<LedgerStore, 'billing' | 'users' | 'email'>;
  mailer: Mailer;
  logger: Logger;
  stripe: { cardTrialOf(stripeSubscriptionId: string): Promise<CardTrialFacts | null> };
  manageLink: string;
  events?: CardTrialMailEvents;
}

export type CardTrialChargedOutcome = SendResult['status'] | 'not-first-charge' | 'already-sent' | 'no-payer' | 'no-card';

/**
 * `invoice.paid`: the mail after a card trial's first charge. Only a renewal invoice (`subscription_cycle`) that charged
 * something and whose period starts at the subscription's trial end, i.e. the first one after the trial; a later
 * renewal, a plan change or a $0 invoice sends nothing. A cancelled trial never invoices and a failed payment is never
 * `invoice.paid`, so neither gets it. Read after the sync has mirrored the subscription.
 */
export async function sendCardTrialCharged(deps: CardTrialChargedDependencies, invoice: Stripe.Invoice): Promise<CardTrialChargedOutcome> {
  const subscriptionId = subscriptionIdOfInvoice(invoice);
  const period = invoice.lines?.data?.find((line) => line.period)?.period;
  if (invoice.billing_reason !== 'subscription_cycle' || (invoice.amount_paid ?? 0) <= 0 || !subscriptionId || !period || !invoice.customer) return 'not-first-charge';
  const key = cardTrialKeyOf(subscriptionId, 'charged');
  if ((await deps.store.email.sentKeys([key])).has(key)) return 'already-sent';
  const facts = await deps.stripe.cardTrialOf(subscriptionId);
  if (!facts?.trialEnd || facts.trialEnd.getTime() !== period.start * 1000) return 'not-first-charge';
  const payer = (await deps.store.billing.getAccount(customerIdOf(invoice.customer)))?.userId ?? null;
  const person = payer ? await deps.store.users.getById(payer) : null;
  if (!person || person.status !== 'ACTIVE' || person.closure) return 'no-payer';
  if (facts.card4 === null) {
    deps.logger.warn({ stripeSubscriptionId: subscriptionId }, 'card trial charged without a card on the subscription; no mail');
    return 'no-card';
  }
  const tier = (await deps.store.billing.getSubscription(subscriptionId))?.tier ?? null;
  const paidAt = invoice.status_transitions?.paid_at ?? invoice.created;
  const locale = person.locale;
  const result = await deps.mailer.send({
    to: person.email,
    locale,
    template: 'card-trial-charged',
    idempotencyKey: key,
    vars: {
      plan: planOf(facts.lookupKey, tier),
      amount: invoice.amount_paid,
      currency: invoice.currency.toUpperCase(),
      chargeDate: jerusalemDayOf(new Date(paidAt * 1000)),
      card4: facts.card4,
      nextDate: jerusalemDayOf(new Date(period.end * 1000)),
      manageLink: deps.manageLink,
      invoiceLink: invoice.hosted_invoice_url ?? null,
    },
  });
  if (result.status === 'sent') deps.events?.cardTrialMailSent({ stage: CARD_TRIAL_EVENT_STAGE.charged, locale });
  return result.status;
}
