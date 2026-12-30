import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { normalizeEmail } from '../auth/users.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { CalendarDay, MailOffer, Mailer, PilotEndMailVars, SendResult } from '../email/ports.js';
import { unsubscribeHeaders, mailWanted } from '../email/unsubscribe.js';
import { isQuietHours } from '../reminders/quiet-hours.js';
import type { PushService } from '../push/service.js';
import { daysBetween, todayIn } from '../dates.js';
import type { Logger } from '../logger.js';
import { ownedProfilesOf } from '../personal-profile.js';
import type { MailPrefs, EntitlementGrantRecord, LedgerStore, PilotEndCandidate, PilotEndNoticeInput, PilotEndNoticeOutcome, PilotEndNoticeStage, UserLocale } from '../repositories/ports.js';
import { PILOT_TIMEZONE, PILOT_GRACE_DAYS, PILOT_GRACE_OVER_SHOWN_DAYS, pilotGraceEndsAtOf, pilotLastDayOf, pilotStageOf, type PilotStage } from './pilot-end.js';
import { pilotRecipientsOf, type PilotRecipient } from './pilot-recipients.js';
import { payingNow } from './pilot.js';
import { pilotRecapFor } from './recap-read.js';
import { planOfTier } from './plans.js';

/**
 * MUT-1104 (epic MUT-1101, ADR-388, plan T5-T10): the pilot-end mail series. Once a day (Cloud Scheduler 09:30 Asia/Jerusalem,
 * `POST /jobs/v1/billing/pilot-end`, or the operator's `npm --prefix server run billing:pilot-end-mail`) every person told
 * about a creator's pilot ending gets the mail for the stage the pilot is in now: d30, d14, d7, d1, the last day (`end`), and
 * when the grace runs out (`grace_over`). The creator and every owner of the creator's businesses are told (plan T6).
 *
 *   - A stage is a window (billing/pilot-end.ts): a missed day catches up with the latest due stage only; earlier unsent
 *     stages are written `skipped/superseded`. One pilot mail per person per day, across grants (T8).
 *   - Each stage once per person and grant: `pilot_end_notices` (T5) keeps a `sent` row final, so a second run sends nothing.
 *     A capped, failed or suppressed row is replaced by the next run's.
 *   - Stop rules (T7), judged at send time: the creator pays, the pilot was revoked (no series after a revoke), another live
 *     grant covers them, the series' own mail-off (`pilot-end`), a suppressed address.
 *   - Budget inside MAIL_DAILY_CAP (T9): priority grace_over, end, d1, d7, d14, d30; at most `budget` mails per run, and it
 *     stops early when the room left under the global cap falls under `headroom`, so sign-up and recovery mail keep theirs.
 *
 * The series is behind PILOT_END (the store's `billing.pilotEnd`): off, the job runs and mails nothing (`flag-off`).
 */
export const PILOT_END_MAIL_TIME_BUDGET_MS = 200_000;
/** Priority when the budget or headroom is short: the most urgent first (plan T9). */
export const PILOT_END_MAIL_PRIORITY: readonly PilotEndNoticeStage[] = ['grace_over', 'end', 'd1', 'd7', 'd14', 'd30'];
/** Stage order, earliest first: what `superseded` means. */
const STAGE_ORDER: readonly PilotEndNoticeStage[] = ['d30', 'd14', 'd7', 'd1', 'end', 'grace_over'];
const DAY_MS = 24 * 60 * 60 * 1000;
/** A countdown stage opens at most 30 days before the end; `grace_over` is shown 30 days after the grace. */
const WINDOW_AHEAD_MS = 32 * DAY_MS;
const WINDOW_BEHIND_MS = (PILOT_GRACE_DAYS + PILOT_GRACE_OVER_SHOWN_DAYS + 2) * DAY_MS;
const OFFER_STAGES: ReadonlySet<PilotEndNoticeStage> = new Set(['d7', 'd1', 'end']);
/** MUT-1215 (ADR-440): the stages that also push, most urgent first. */
export const PILOT_END_PUSH_PRIORITY: readonly PilotEndNoticeStage[] = ['d1', 'd7'];

export type PilotEndSkip =
  | 'flag-off'
  | 'paid'
  | 'revoked'
  | 'covered'
  | 'not-in-stage'
  | 'already-sent'
  | 'one-per-day'
  | 'topic-off'
  | 'suppressed'
  | 'budget'
  | 'headroom';

export interface PilotEndMailRow {
  userId: string;
  /** The creator whose pilot it is (the recipient's own id for a creator). */
  creatorUserId: string;
  email: string;
  locale: UserLocale;
  role: 'creator' | 'co-owner';
  grantId: string;
  stage: PilotEndNoticeStage | null;
  action: 'send' | 'skip';
  skip: PilotEndSkip | null;
  /** The mailer's answer; null on a skip or a dry run. */
  outcome: SendResult['status'] | null;
}

export type PilotEndPushSkip = 'already-sent' | 'one-per-day' | 'topic-off' | 'quiet-hours';

/** MUT-1215: the pilot_end push beside the mail (stages d7 and d1). Counts only. */
export interface PilotEndPushSummary {
  /** Pushed, or in a dry run would be. */
  due: number;
  sent: number;
  /** Due, but no live phone (or only dead tokens): recorded `skipped/no-device`, tried again by the next run. */
  noDevice: number;
  failed: number;
  skipped: Record<PilotEndPushSkip, number>;
}

export interface PilotEndMailSummary {
  dryRun: boolean;
  /** Creators looked at (a pilot ending in the window). */
  checked: number;
  due: number;
  sent: number;
  duplicate: number;
  /** Due but not sent: capped, provider failure, an address refused or suppressed since the plan. */
  notSent: number;
  skipped: Record<PilotEndSkip, number>;
  /** The time budget ran out; the next run continues. */
  incomplete: boolean;
  /** MUT-1215: present when the run had a push service. */
  push?: PilotEndPushSummary;
}

export interface PilotEndMailRunOptions {
  /** The unguarded store: a job, not a principal's request. */
  store: LedgerStore;
  mailer: Mailer;
  logger: Logger;
  /** One instant for the whole run: every stage and entitlement is judged at it. */
  now: Date;
  /** The portal origin the buttons and the one-click unsubscribe point at. */
  origin: string;
  /** SESSION_PEPPER: signs the unsubscribe URL (ADR-279). */
  pepper: string;
  /** MAIL_DAILY_CAP and MAIL_SECURITY_RESERVE: the global window's size for non-recovery mail. */
  mailCap: { daily: number; securityReserve: number };
  /** PILOT_END_MAIL_DAILY_BUDGET and PILOT_END_MAIL_HEADROOM. */
  budget: number;
  headroom: number;
  dryRun: boolean;
  /** MUT-1215: the phone push for d7 and d1; absent or disabled = no push, the mail run is unchanged. */
  push?: PushService;
  /** MUT-1105: the per-tester offer as a mail names it (percent and last day), or null; read from the coupon by the route. */
  offerFor?: (plan: 'solo' | 'business' | 'firm', pilotEndsAt: Date) => Promise<MailOffer | null>;
  /** ADR-811 (PAYMENTS_OPEN): absent = closed: no offer, no Subscribe step, and the button only opens Billing. */
  paymentsOpen?: boolean;
  elapsedMs?: () => number;
  timeBudgetMs?: number;
}

/** The grant a creator's series follows: the not-revoked pilot grant that ends last (an extension is a revoke and a new grant). */
export function seriesGrantOf(grants: readonly EntitlementGrantRecord[]): EntitlementGrantRecord | null {
  const live = grants.filter((g) => g.revokedAt === null && g.expiresAt !== null);
  return [...live].sort((a, b) => b.expiresAt!.getTime() - a.expiresAt!.getTime() || b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null;
}

interface PushItem {
  recipient: PilotRecipient;
  grant: EntitlementGrantRecord;
  stage: PilotEndNoticeStage;
  mailPrefs: MailPrefs | undefined;
}

interface Item {
  recipient: PilotRecipient;
  creator: PilotEndCandidate;
  grant: EntitlementGrantRecord;
  stage: PilotEndNoticeStage;
  email: string;
  locale: UserLocale;
  displayName: string;
  row: PilotEndMailRow;
}

export async function runPilotEnd(options: PilotEndMailRunOptions): Promise<{ summary: PilotEndMailSummary; rows: PilotEndMailRow[] }> {
  const { store, now, dryRun } = options;
  const started = performance.now();
  const elapsed = options.elapsedMs ?? (() => performance.now() - started);
  const timeBudget = options.timeBudgetMs ?? PILOT_END_MAIL_TIME_BUDGET_MS;
  const rows: PilotEndMailRow[] = [];
  let incomplete = false;

  if (!store.billing.pilotEnd) return finish(options, [], 0, false);
  const candidates = await store.billing.pilotEndCandidates({ endsAfter: new Date(now.getTime() - WINDOW_BEHIND_MS), endsUpTo: new Date(now.getTime() + WINDOW_AHEAD_MS) });

  // 1. Who gets what: one item per (recipient, creator's series), with the stop rules applied.
  const items: Item[] = [];
  const pushItems: PushItem[] = [];
  const pending = new Map<string, Item[]>();
  for (const creator of candidates) {
    if (elapsed() > timeBudget) {
      incomplete = true;
      break;
    }
    const decided = await planSeries(options, creator, rows, pushItems);
    for (const item of decided) {
      const list = pending.get(item.recipient.userId) ?? [];
      list.push(item);
      pending.set(item.recipient.userId, list);
      items.push(item);
    }
  }

  // 2. One pilot mail per person per day (T8): the most urgent stage; the others wait for tomorrow.
  const sends: Item[] = [];
  for (const list of pending.values()) {
    const ranked = [...list].sort((a, b) => PILOT_END_MAIL_PRIORITY.indexOf(a.stage) - PILOT_END_MAIL_PRIORITY.indexOf(b.stage) || a.grant.id.localeCompare(b.grant.id));
    sends.push(ranked[0]!);
    for (const loser of ranked.slice(1)) skip(loser.row, 'one-per-day');
  }
  sends.sort((a, b) => PILOT_END_MAIL_PRIORITY.indexOf(a.stage) - PILOT_END_MAIL_PRIORITY.indexOf(b.stage) || a.recipient.userId.localeCompare(b.recipient.userId));

  // 3. Budget and headroom (T9), then the sends in priority order.
  const total = Math.max(0, options.mailCap.daily - options.mailCap.securityReserve);
  let room = total - (await store.email.countDeliveries({ since: new Date(now.getTime() - DAY_MS), until: now }));
  let attempted = 0;
  const recaps = new Map<string, PilotEndMailVars['recap']>();
  for (const item of sends) {
    const why: PilotEndSkip | null = attempted >= options.budget ? 'budget' : room < options.headroom ? 'headroom' : null;
    if (elapsed() > timeBudget) {
      incomplete = true;
      break;
    }
    if (why) {
      skip(item.row, why);
      if (!dryRun) await record(options, item, 'capped', why);
      continue;
    }
    attempted++;
    room--;
    if (dryRun) continue;
    try {
      const result = await sendOne(options, item, recaps);
      item.row.outcome = result.status;
      await record(options, item, outcomeOf(result), reasonOf(result));
    } catch (err) {
      // One person's failure costs only their mail: the rest still go, and tomorrow's run tries again.
      options.logger.error({ err, stage: item.stage }, 'pilot-end mail failed for one person; the next run tries again');
      item.row.outcome = 'failed';
      await record(options, item, 'failed', 'error').catch(() => undefined);
    }
  }
  const push = options.push?.enabled ? await runPushes(options, options.push, pushItems) : undefined;
  return finish(options, rows, candidates.length, incomplete, push);
}

/** One creator's series: the rows for everyone it tells, with the stop rules; the items still due are returned. */
async function planSeries(options: PilotEndMailRunOptions, creator: PilotEndCandidate, rows: PilotEndMailRow[], pushItems: PushItem[]): Promise<Item[]> {
  const { store, now } = options;
  const grant = seriesGrantOf(creator.grants);
  const base = { creatorUserId: creator.userId, email: creator.email, locale: creator.locale, action: 'skip' as const, outcome: null };
  if (!grant) {
    rows.push({ ...base, userId: creator.userId, role: 'creator', grantId: creator.grants[0]?.id ?? '', stage: null, skip: 'revoked' });
    return [];
  }
  const stage = pilotStageOf({ createdAt: grant.createdAt, endsAt: grant.expiresAt! }, now);
  const mailStage = stage === null || stage === 'grace' ? null : (stage as PilotEndNoticeStage);
  const stop = await stopReason(store, creator, grant, now);
  if (mailStage === null || stop) {
    rows.push({ ...base, userId: creator.userId, role: 'creator', grantId: grant.id, stage: mailStage, skip: stop ?? 'not-in-stage' });
    return [];
  }
  const recipients = await pilotRecipientsOf(store, creator.userId);
  const notices = await store.billing.pilotEndNoticesOf(recipients.map((r) => r.userId));
  const items: Item[] = [];
  for (const recipient of recipients) {
    const user = (await store.users.getById(recipient.userId))!;
    const row: PilotEndMailRow = { userId: recipient.userId, creatorUserId: creator.userId, email: user.email, locale: user.locale, role: recipient.role, grantId: grant.id, stage: mailStage, action: 'send', skip: null, outcome: null };
    rows.push(row);
    if (PILOT_END_PUSH_PRIORITY.includes(mailStage)) pushItems.push({ recipient, grant, stage: mailStage, mailPrefs: user.mailPrefs });
    const mine = notices.filter((n) => n.userId === recipient.userId && n.grantId === grant.id && n.channel === 'MAIL');
    if (mine.some((n) => n.stage === mailStage && n.outcome === 'sent')) {
      skip(row, 'already-sent');
      continue;
    }
    if (!mailWanted(user.mailPrefs, 'pilotEnd')) {
      skip(row, 'topic-off');
      if (!options.dryRun) await recordRaw(options, recipient.userId, grant.id, mailStage, 'suppressed', 'topic-off');
      continue;
    }
    if (await store.email.isSuppressed(normalizeEmail(user.email))) {
      skip(row, 'suppressed');
      if (!options.dryRun) await recordRaw(options, recipient.userId, grant.id, mailStage, 'suppressed', 'address');
      continue;
    }
    if (!options.dryRun) await supersede(options, recipient.userId, grant.id, mailStage, mine.map((n) => n.stage));
    items.push({ recipient, creator, grant, stage: mailStage, email: user.email, locale: user.locale, displayName: user.displayName, row });
  }
  return items;
}

/** T7: why the creator's series is over. A revoke ends the pilot at once; paying or another live grant makes the end moot. */
async function stopReason(store: LedgerStore, creator: PilotEndCandidate, series: EntitlementGrantRecord, now: Date): Promise<PilotEndSkip | null> {
  const facts = await store.billing.factsFor({ ownerUserIds: [creator.userId], organizationIds: [] });
  if (payingNow(facts.subscriptions.filter((s) => s.userId === creator.userId), now)) return 'paid';
  const otherLive = facts.grants.some((g) => g.userId === creator.userId && g.id !== series.id && g.tier !== 'ACCOUNTANT' && g.cohort === null && g.revokedAt === null && (g.expiresAt === null || g.expiresAt > now));
  return otherLive ? 'covered' : null;
}

/** T8: the stages before the one due now that were never sent are written `skipped/superseded`, once. */
async function supersede(options: PilotEndMailRunOptions, userId: string, grantId: string, current: PilotEndNoticeStage, seen: readonly PilotEndNoticeStage[]): Promise<void> {
  for (const stage of STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(current))) {
    if (!seen.includes(stage)) await recordRaw(options, userId, grantId, stage, 'skipped', 'superseded');
  }
}

async function sendOne(options: PilotEndMailRunOptions, item: Item, recaps: Map<string, PilotEndMailVars['recap']>): Promise<SendResult> {
  const { creator, grant, recipient } = item;
  const endsAt = grant.expiresAt!;
  const plan = planNameOf(grant);
  const origin = options.origin.replace(/\/+$/, '');
  const creatorView = recipient.role === 'creator';
  let recap = recaps.get(creator.userId);
  if (recap === undefined) {
    recap = await pilotRecapHeadline(options.store, options.now, creator, grant);
    recaps.set(creator.userId, recap);
  }
  const offer = creatorView && options.paymentsOpen && OFFER_STAGES.has(item.stage) && options.offerFor ? await options.offerFor(plan, endsAt) : null;
  const subscribe = options.paymentsOpen && creatorView && (item.stage === 'd7' || item.stage === 'd1' || item.stage === 'end') ? '&step=subscribe' : '';
  const graceEndsAt = pilotGraceEndsAtOf(endsAt);
  const vars: PilotEndMailVars = {
    role: recipient.role,
    managerName: creatorView ? null : creator.displayName,
    plan,
    endsOn: dayOf(pilotLastDayOf(endsAt)),
    graceEndsOn: jerusalemDay(graceEndsAt),
    starterOn: jerusalemDay(new Date(graceEndsAt.getTime() + 1000)),
    recap,
    offer,
    canChoose: options.paymentsOpen === true,
    link: `${origin}/?billing=true&pilot_mail=${item.stage}${subscribe}`,
    offLink: `${origin}/mail-off?mail=pilot-end#${offToken(options, item.recipient.userId)}`,
  };
  const template = `pilot-end-${item.stage === 'grace_over' ? 'grace-over' : item.stage}` as const;
  return options.mailer.send({
    to: item.email,
    locale: item.locale,
    template,
    vars,
    idempotencyKey: `pilot-end:${recipient.userId}:${grant.id}:${item.stage}`,
    headers: unsubscribeHeaders(origin, 'pilot-end', options.pepper, recipient.userId),
  });
}

/**
 * The recap's three numbers for a creator's pilot (MUT-1103's counts: from their first pilot grant to now, or to the end),
 * or null when nothing was countable. The mails and the operator's Pilot ending list read the same numbers.
 */
export async function pilotRecapHeadline(store: LedgerStore, now: Date, creator: PilotEndCandidate, grant: EntitlementGrantRecord): Promise<PilotEndMailVars['recap']> {
  const starts = creator.grants.map((g) => g.createdAt.getTime());
  const from = new Date(Math.min(...starts));
  const endsAt = grant.expiresAt!;
  const to = now < endsAt ? now : endsAt;
  const profiles = await ownedProfilesOf(store, creator.userId);
  const recap = await pilotRecapFor(store, creator.userId, profiles, { cohort: grant.cohort ?? '', from, to: to < from ? from : to }, now);
  if (recap.transactions === 0 && recap.allocationNumbers === 0 && recap.minutesSaved === 0) return null;
  return { transactions: recap.transactions, allocationNumbers: recap.allocationNumbers, minutesSaved: recap.minutesSaved };
}

function planNameOf(grant: EntitlementGrantRecord): 'solo' | 'business' | 'firm' {
  const plan = planOfTier(grant.tier === 'ACCOUNTANT' ? 'STARTER' : grant.tier);
  return plan === 'business' || plan === 'firm' ? plan : 'solo';
}

const dayOf = (iso: string): CalendarDay => ({ year: Number(iso.slice(0, 4)), month: Number(iso.slice(5, 7)), day: Number(iso.slice(8, 10)) });
function jerusalemDay(at: Date): CalendarDay {
  return dayOf(pilotLastDayOf(new Date(at.getTime() + 1)));
}

const offToken = (options: PilotEndMailRunOptions, userId: string) => mailOffToken(options.pepper, userId);

function outcomeOf(result: SendResult): PilotEndNoticeOutcome {
  return result.status === 'sent' || result.status === 'duplicate' ? 'sent' : result.status === 'capped' ? 'capped' : result.status === 'suppressed' ? 'suppressed' : 'failed';
}
function reasonOf(result: SendResult): string | null {
  if (result.status === 'sent' || result.status === 'duplicate') return null;
  if (result.status === 'capped') return `cap-${result.scope}`;
  if (result.status === 'failed' || result.status === 'refused') return result.reason;
  return result.status;
}

function skip(row: PilotEndMailRow, reason: PilotEndSkip): void {
  row.action = 'skip';
  row.skip = reason;
}

async function record(options: PilotEndMailRunOptions, item: Item, outcome: PilotEndNoticeOutcome, reason: string | null): Promise<void> {
  await recordRaw(options, item.recipient.userId, item.grant.id, item.stage, outcome, reason);
}

async function recordRaw(options: PilotEndMailRunOptions, userId: string, grantId: string, stage: PilotEndNoticeStage, outcome: PilotEndNoticeOutcome, reason: string | null): Promise<void> {
  const input: PilotEndNoticeInput = { id: randomUUID(), userId, grantId, stage, channel: 'MAIL', outcome, reason, at: options.now };
  await options.store.billing.recordPilotEndNotice(input);
}

/**
 * MUT-1215 (ADR-440): the phone push for d7 and d1, to the creator and every co-owner, from the same plan as the mail
 * (same stop rules: paid, revoked, covered). One push per person per day (d1 over d7), each stage once per person and
 * grant (`pilot_end_notices`, channel PUSH, `sent` final). The series' own switch (`pilot-end`) also stops its push;
 * a person with no live phone is not pushed (`skipped/no-device`, retried the next day while the stage lasts); never
 * in 21:00-08:30 Jerusalem. Counts and the days left only; the app opens Billing on a tap.
 */
async function runPushes(options: PilotEndMailRunOptions, push: PushService, items: readonly PushItem[]): Promise<PilotEndPushSummary> {
  const summary: PilotEndPushSummary = { due: 0, sent: 0, noDevice: 0, failed: 0, skipped: { 'already-sent': 0, 'one-per-day': 0, 'topic-off': 0, 'quiet-hours': 0 } };
  const byUser = new Map<string, PushItem[]>();
  for (const item of items) byUser.set(item.recipient.userId, [...(byUser.get(item.recipient.userId) ?? []), item]);
  const notices = await options.store.billing.pilotEndNoticesOf([...byUser.keys()]);
  for (const list of byUser.values()) {
    const ranked = [...list].sort((a, b) => PILOT_END_PUSH_PRIORITY.indexOf(a.stage) - PILOT_END_PUSH_PRIORITY.indexOf(b.stage) || a.grant.id.localeCompare(b.grant.id));
    const item = ranked[0]!;
    summary.skipped['one-per-day'] += ranked.length - 1;
    const userId = item.recipient.userId;
    if (notices.some((n) => n.userId === userId && n.grantId === item.grant.id && n.channel === 'PUSH' && n.stage === item.stage && n.outcome === 'sent')) {
      summary.skipped['already-sent']++;
      continue;
    }
    if (!mailWanted(item.mailPrefs, 'pilotEnd')) {
      summary.skipped['topic-off']++;
      continue;
    }
    if (isQuietHours(PILOT_TIMEZONE, options.now)) {
      summary.skipped['quiet-hours']++;
      continue;
    }
    summary.due++;
    if (options.dryRun) continue;
    try {
      const days = daysBetween(todayIn(PILOT_TIMEZONE, options.now), pilotLastDayOf(item.grant.expiresAt!));
      const pushed = await push.notifyUser(userId, { kind: 'pilot_end', vars: { days }, data: { stage: item.stage } }, options.now);
      const outcome: PilotEndNoticeOutcome = pushed.sent > 0 ? 'sent' : pushed.failed > 0 ? 'failed' : 'skipped';
      if (outcome === 'sent') summary.sent++;
      else if (outcome === 'failed') summary.failed++;
      else summary.noDevice++;
      await options.store.billing.recordPilotEndNotice({
        id: randomUUID(), userId, grantId: item.grant.id, stage: item.stage, channel: 'PUSH', outcome, reason: outcome === 'skipped' ? 'no-device' : outcome === 'failed' ? 'push-failed' : null, at: options.now,
      });
    } catch (err) {
      // One person's failure costs only their push; tomorrow's run tries again.
      summary.failed++;
      options.logger.error({ err, stage: item.stage }, 'pilot-end push failed for one person; the next run tries again');
    }
  }
  return summary;
}

function finish(options: PilotEndMailRunOptions, rows: PilotEndMailRow[], checked: number, incomplete: boolean, push?: PilotEndPushSummary): { summary: PilotEndMailSummary; rows: PilotEndMailRow[] } {
  const reasons: PilotEndSkip[] = ['flag-off', 'paid', 'revoked', 'covered', 'not-in-stage', 'already-sent', 'one-per-day', 'topic-off', 'suppressed', 'budget', 'headroom'];
  const skipped = Object.fromEntries(reasons.map((r) => [r, rows.filter((row) => row.skip === r).length])) as Record<PilotEndSkip, number>;
  if (!options.store.billing.pilotEnd) skipped['flag-off'] = 1;
  const summary: PilotEndMailSummary = {
    dryRun: options.dryRun,
    checked,
    due: rows.filter((r) => r.action === 'send').length,
    sent: rows.filter((r) => r.outcome === 'sent').length,
    duplicate: rows.filter((r) => r.outcome === 'duplicate').length,
    notSent: rows.filter((r) => r.outcome !== null && r.outcome !== 'sent' && r.outcome !== 'duplicate').length,
    skipped,
    incomplete,
    ...(push ? { push } : {}),
  };
  options.logger.info({ pilotEndMail: summary }, options.dryRun ? 'pilot-end mail dry run' : 'pilot-end mail run');
  return { summary, rows };
}

export type { PilotStage };
