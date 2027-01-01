import { performance } from 'node:perf_hooks';
import { normalizeEmail } from '../auth/users.js';
import type { MailOffer, Mailer, SendResult } from '../email/ports.js';
import type { Logger } from '../logger.js';
import { profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { entitlementsFor, memberProfilesForBillingMany, type MemberProfile } from './coverage.js';
import { grantSource, trialTimelineOf, TRIAL_DAYS, TRIAL_LOCK_DAYS, type Entitlement } from './entitlement.js';

/**
 * MUT-419 (ADR-160 D3, ADR-184): the trial reminders. Once a day (Cloud Scheduler, `POST /jobs/v1/billing/trial-mail`,
 * or the operator's `npm --prefix server run billing:trial-mail`) every person in days 11–30 of an unpaid trial gets
 * the mail for the stage they are in now:
 *
 *   ending-soon   endsAt − 3 d ≤ now < endsAt        "Your free trial ends within N days"   Add a card
 *   ended         endsAt ≤ now < lockAt − 3 d        "Your account is read-only"            Subscribe, Download my records
 *   locking-soon  lockAt − 3 d ≤ now < lockAt        "Your account locks within N days"     Subscribe, Download my records
 *
 * A stage is a window (D1): a missed day catches up on the next run, and only the current stage is ever sent. The
 * mailer's send log keeps each `trial:<userId>:<stage>` once, so a second run that day sends nothing (A2).
 *
 * Who (R4): only someone every one of whose profiles is their own and resolves source TRIAL. Then the trial alone
 * decides their standing (gate.ts `personStanding`), so "your account is read-only" and "your account locks" are
 * exactly what the lapse gate does. A card on file is a Stripe subscription (`paying`); Malafat and operator grants
 * are `covered`; any other profile they belong to is `other-profiles`. With the gate off (R5) nothing goes read-only,
 * so nothing is mailed (`gate-off`).
 */
export const TRIAL_MAIL_STAGES = ['ending-soon', 'ended', 'locking-soon'] as const;
export type TrialMailStage = (typeof TRIAL_MAIL_STAGES)[number];
/** The ticket's lead time: three days before the trial ends, and three before the lock. */
export const TRIAL_REMINDER_DAYS = 3;
/** R1: stop starting sends after this long; the Scheduler's attempt deadline is 280 s (main.tf), like the reconcile's. */
export const TRIAL_MAIL_TIME_BUDGET_MS = 200_000;
/** MUT-861: candidates read together (profiles, organizations, integrations, billing facts) per page. */
export const TRIAL_MAIL_PAGE_SIZE = 100;
/** MUT-861: how many people's suppression check and send run at once; the mailer still serializes per key. */
export const TRIAL_MAIL_SEND_CONCURRENCY = 4;
/**
 * Why someone isn't mailed. `paying`: a Stripe subscription resolves one of their own profiles, whether they pay now
 * or paid and lapsed (a failed payment is MUT-533's own mail, card-failed-mail.ts). `covered`: Malafat or an operator grant.
 */
export type TrialMailSkip = 'paying' | 'covered' | 'other-profiles' | 'suppressed' | 'gate-off';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The send log's key for one stage. The trial's start is deliberately not in it (MUT-865, TD-223): a person has one trial
 * per account (MUT-731), a restart can't happen, and a key that moved with the start would mail a stage twice.
 */
const trialKeyOf = (userId: string, stage: TrialMailStage): string => `trial:${userId}:${stage}`;

export interface TrialMailStageNow {
  stage: TrialMailStage;
  /** Whole days left before the deadline the mail names, rounded up (1–3); null for `ended`, which names none (D2). */
  daysLeft: number | null;
}

/**
 * The stage a trial that started at `trialStartedAt` is in at `now`, or null when no reminder is due. Pure. MUT-731
 * (ADR-284, supersedes ADR-184's day-27 stage while Starter is on): nothing locks, so `locking-soon` is never due.
 */
export function trialMailStageOf(trialStartedAt: Date, now: Date, options: { starter: boolean } = { starter: false }): TrialMailStageNow | null {
  const { endsAt, lockAt } = trialTimelineOf(trialStartedAt);
  const lead = TRIAL_REMINDER_DAYS * DAY_MS;
  const t = now.getTime();
  const daysUntil = (deadline: Date) => Math.ceil((deadline.getTime() - t) / DAY_MS);
  if (t < endsAt.getTime() - lead || t >= lockAt.getTime()) return null;
  if (t < endsAt.getTime()) return { stage: 'ending-soon', daysLeft: daysUntil(endsAt) };
  if (t < lockAt.getTime() - lead) return { stage: 'ended', daysLeft: null };
  if (options.starter) return null;
  return { stage: 'locking-soon', daysLeft: daysUntil(lockAt) };
}

/** Where the mail's buttons go: Billing's Subscribe step, and Your data (the records export). `/` keeps both keys (MUT-418 D14). */
export function trialMailLinks(portalOrigin: string): { subscribe: string; export: string } {
  const origin = portalOrigin.replace(/\/+$/, '');
  return { subscribe: `${origin}/?billing=true&step=subscribe`, export: `${origin}/?yourData=true` };
}

export interface TrialMailRow extends TrialMailStageNow {
  userId: string;
  email: string;
  locale: UserLocale;
  action: 'send' | 'skip';
  skip: TrialMailSkip | null;
  /** The mailer's answer; null on a skip or a dry run. */
  outcome: SendResult['status'] | null;
}

export interface TrialMailSummary {
  dryRun: boolean;
  /** People the run looked at in a reminder window. */
  checked: number;
  /** Rows that were (or, in a dry run, would be) mailed. */
  due: number;
  sent: number;
  duplicate: number;
  /** Due but not sent: mail off, capped, provider failure, or an address refused or suppressed since the plan. */
  notSent: number;
  skipped: { paying: number; covered: number; otherProfiles: number; suppressed: number; gateOff: number };
  /** R1: the time budget ran out; the next run picks up the rest (every window lasts at least three days). */
  incomplete: boolean;
}

export interface TrialMailRunOptions {
  /** The unguarded store: a job, not a principal's request. */
  store: Pick<LedgerStore, 'billing' | 'memberships' | 'organizations' | 'integrations' | 'email'>;
  mailer: Mailer;
  logger: Logger;
  /** One instant for the whole run: every stage and entitlement is judged at it. */
  now: Date;
  /** BILLING_GATE: off, nobody goes read-only or locks, so nothing is mailed (R5). */
  gateOn: boolean;
  links: { subscribe: string; export: string };
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: the run looks at nobody. */
  paymentsOpen?: boolean;
  dryRun: boolean;
  /** MUT-525 (R9b): the launch offer while it runs, read once for the run; every mail sent then names it. */
  offer?: MailOffer | null;
  /** R1 (R9): elapsed milliseconds on the run's own clock, separate from `now`. Defaults to a monotonic timer. */
  elapsedMs?: () => number;
  budgetMs?: number;
}

/** One pass over everyone in a reminder window, oldest trial first, a page at a time (MUT-861); rows keep that order. */
export async function runTrialMail(options: TrialMailRunOptions): Promise<{ summary: TrialMailSummary; rows: TrialMailRow[] }> {
  const { store, now, dryRun } = options;
  const started = performance.now();
  const elapsed = options.elapsedMs ?? (() => performance.now() - started);
  const budget = options.budgetMs ?? TRIAL_MAIL_TIME_BUDGET_MS;
  // Started after `now − 30 d` (not yet locked) and at most `now − 11 d` (the first window has opened).
  const candidates = !options.paymentsOpen ? [] : await store.billing.trialMailCandidates({
    startedAfter: new Date(now.getTime() - TRIAL_LOCK_DAYS * DAY_MS),
    startedUpTo: new Date(now.getTime() - (TRIAL_DAYS - TRIAL_REMINDER_DAYS) * DAY_MS),
  });

  const starter = store.billing.starterPlan === true;
  const due = candidates.flatMap((candidate) => {
    const stage = trialMailStageOf(candidate.trialStartedAt, now, { starter });
    return stage ? [{ candidate, stage }] : [];
  });

  const rows: TrialMailRow[] = [];
  let incomplete = false;
  for (let from = 0; from < due.length && !incomplete; from += TRIAL_MAIL_PAGE_SIZE) {
    const page = due.slice(from, from + TRIAL_MAIL_PAGE_SIZE);
    // MUT-865 (R3): the keys the send log already holds as sent, possibly sent (UNCERTAIN) or finally rejected are not
    // claimed again: the mailer would re-claim an UNCERTAIN one the next day. They answer `duplicate` with no reads.
    const mailed = await store.email.sentKeys(page.map((d) => trialKeyOf(d.candidate.userId, d.stage.stage)));
    const pageFacts = await factsOfPage(options, page.filter((d) => !mailed.has(trialKeyOf(d.candidate.userId, d.stage.stage))).map((d) => d.candidate.userId));
    const pageRows: (TrialMailRow | null)[] = page.map(() => null);
    let next = 0;
    const worker = async () => {
      while (next < page.length) {
        const index = next++;
        if (elapsed() > budget) {
          incomplete = true;
          return;
        }
        const { candidate, stage } = page[index]!;
        const row: TrialMailRow = { userId: candidate.userId, email: candidate.email, locale: candidate.locale, ...stage, action: 'send', skip: null, outcome: null };
        if (mailed.has(trialKeyOf(candidate.userId, stage.stage))) {
          if (!dryRun) row.outcome = 'duplicate';
          pageRows[index] = row;
          continue;
        }
        pageRows[index] = await processOne(options, pageFacts, row);
      }
    };
    await Promise.all(Array.from({ length: Math.min(TRIAL_MAIL_SEND_CONCURRENCY, page.length) }, worker));
    rows.push(...pageRows.filter((r): r is TrialMailRow => r !== null));
  }

  const summary = summarize(rows, dryRun, incomplete);
  options.logger.info({ trialMail: summary }, dryRun ? 'trial mail dry run' : 'trial mail run');
  // MUT-865: an incomplete run pages the operator (monitoring.tf matches this message at ERROR).
  if (incomplete && !dryRun) options.logger.error({ trialMail: summary }, 'trial mail run incomplete');
  return { summary, rows };
}

/** What one page of candidates' skip decisions read: their profiles and those profiles' entitlements, each read once. */
interface PageFacts {
  profilesOf: Map<string, MemberProfile[]>;
  entitlements: Map<string, Entitlement>;
  /** The page's batched read failed; each person of it is then read alone, so one failure costs only that person's mail. */
  failed: boolean;
}

async function factsOfPage(options: TrialMailRunOptions, userIds: readonly string[]): Promise<PageFacts> {
  try {
    const profilesOf = await memberProfilesForBillingMany(options.store, userIds);
    const union = new Map<string, MemberProfile>();
    for (const profiles of profilesOf.values()) for (const p of profiles) union.set(p.organization.id, p);
    const entitlements = union.size > 0 ? await entitlementsFor(options.store, [...union.values()], options.now) : new Map<string, Entitlement>();
    return { profilesOf, entitlements, failed: false };
  } catch (err) {
    options.logger.warn({ err }, 'trial mail page read failed; reading each person alone');
    return { profilesOf: new Map(), entitlements: new Map(), failed: true };
  }
}

async function processOne(options: TrialMailRunOptions, pageFacts: PageFacts, row: TrialMailRow): Promise<TrialMailRow> {
  try {
    const facts = pageFacts.failed ? await aloneFacts(options, row.userId) : pageFacts;
    row.skip = await skipReason(options, facts, row.userId, row.email);
    if (row.skip) row.action = 'skip';
    else if (!options.dryRun) row.outcome = (await send(options, row)).status;
  } catch (err) {
    // One person's failure costs only their mail (review): the rest still go, and tomorrow's run retries them.
    options.logger.error({ err, stage: row.stage }, 'trial mail failed for one person; the next run tries again');
    row.action = 'send';
    row.skip = null;
    row.outcome = 'failed';
  }
  return row;
}

async function aloneFacts(options: TrialMailRunOptions, userId: string): Promise<PageFacts> {
  const profilesOf = await memberProfilesForBillingMany(options.store, [userId]);
  const profiles = profilesOf.get(userId) ?? [];
  const entitlements = profiles.length > 0 ? await entitlementsFor(options.store, profiles, options.now) : new Map<string, Entitlement>();
  return { profilesOf, entitlements, failed: false };
}

async function skipReason(options: TrialMailRunOptions, facts: PageFacts, userId: string, email: string): Promise<TrialMailSkip | null> {
  const { store } = options;
  // MUT-2855: a business that waits to be bought says nothing about its owner's trial.
  const profiles = (facts.profilesOf.get(userId) ?? []).filter((p) => !facts.entitlements.get(p.organization.id)?.waits);
  const own = profiles.filter((p) => profileOwnerOf(p.organization) === userId).map((p) => facts.entitlements.get(p.organization.id)!);
  if (own.some((e) => e.source === 'STRIPE' || e.source === 'ORGANIZATION')) return 'paying';
  // MUT-1102: a pilot in its grace is covered like the grant it came from.
  if (own.some((e) => e.source === 'MALAFAT' || grantSource(e.source))) return 'covered';
  // MUT-731 (eng review #12): an ended trial resolves to Starter, still decided by the trial alone.
  const trialAlone = (e: Entitlement) => e.source === 'TRIAL' || (store.billing.starterPlan === true && e.source === 'STARTER');
  if (profiles.length === 0 || own.length !== profiles.length || !own.every(trialAlone)) return 'other-profiles';
  if (!options.gateOn) return 'gate-off';
  if (await store.email.isSuppressed(normalizeEmail(email))) return 'suppressed';
  return null;
}

function send(options: TrialMailRunOptions, row: TrialMailRow): Promise<SendResult> {
  const { links } = options;
  const offer = options.offer ?? null;
  const to = row.email;
  const base = { to, locale: row.locale, idempotencyKey: trialKeyOf(row.userId, row.stage) };
  const starterAfter = options.store.billing.starterPlan === true;
  const daysLeft = row.daysLeft ?? TRIAL_REMINDER_DAYS;
  switch (row.stage) {
    case 'ending-soon':
      return options.mailer.send({ ...base, template: 'trial-ending-soon', vars: { daysLeft, subscribeLink: links.subscribe, offer, starterAfter } });
    case 'ended':
      return options.mailer.send({ ...base, template: 'trial-ended', vars: { subscribeLink: links.subscribe, exportLink: links.export, offer, starterAfter } });
    case 'locking-soon':
      return options.mailer.send({ ...base, template: 'trial-locking-soon', vars: { daysLeft, subscribeLink: links.subscribe, exportLink: links.export, offer } });
  }
}

function summarize(rows: readonly TrialMailRow[], dryRun: boolean, incomplete: boolean): TrialMailSummary {
  const count = (pick: (r: TrialMailRow) => boolean) => rows.filter(pick).length;
  const skipped = (reason: TrialMailSkip) => count((r) => r.skip === reason);
  return {
    dryRun,
    checked: rows.length,
    due: count((r) => r.action === 'send'),
    sent: count((r) => r.outcome === 'sent'),
    duplicate: count((r) => r.outcome === 'duplicate'),
    notSent: count((r) => r.outcome !== null && r.outcome !== 'sent' && r.outcome !== 'duplicate'),
    skipped: { paying: skipped('paying'), covered: skipped('covered'), otherProfiles: skipped('other-profiles'), suppressed: skipped('suppressed'), gateOff: skipped('gate-off') },
    incomplete,
  };
}
