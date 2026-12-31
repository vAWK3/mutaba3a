import { mailWanted } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import { budgetLeft, LEDGER_LOOKBACK_DAYS, type BudgetEvent } from '../moments/budget.js';
import { momentEntry } from '../moments/catalog.js';
import { usableProfile } from '../moments/learn.js';
import { learnedOf } from '../moments/learned.js';
import type { MomentsServerSettings } from '../moments/settings.js';
import type { MomentSwitchCache } from '../moments/switches.js';
import { DEFAULT_CHECKIN_TIMEZONE, resolveDailyCheckin } from '../reminders/daily-checkin.js';
import { localClock } from '../reminders/local-time.js';
import { resolveReminderPrefs, type ReminderPrefs } from '../reminders/prefs.js';
import { isQuietMinutes } from '../reminders/quiet-hours.js';
import { REMINDERS_OFF } from '../reminders/settings.js';
import type { ReminderKind } from '../prompts/policy.js';
import { NOTIFICATION_REMINDER_KINDS, type LedgerStore, type MailCategory, type MomentEventRecord, type NotificationReminderKind } from '../repositories/ports.js';
import type { PushKind } from './ports.js';
import type { PushService } from './service.js';

/**
 * MUT-617 (ADR-531): the server events the phone cannot know offline, sent as pushes under the same rules as the phone's own
 * reminders and the moments budget. One door, `EventPush.send`, in front of `PushService.notifyUser`:
 *
 *   push off, or the moment's operator switch off ──────────────────────────► skipped
 *   person gone / not ACTIVE ───────────────────────────────────────────────► skipped
 *   the person's own switch: receipts → Reminders › Receipts; the accountant's notices → the accountant-notices mail
 *     category (the one switch the person has for that series) ───────────────► skipped
 *   quiet hours (21:00–08:30 in the person's zone) ─────────────────────────► skipped
 *   a nudge (receipts_ready only): a day off, or outside a fixed best time ──► skipped
 *   the push budget's per-day cap spent (local and server pushes alike) ────► skipped
 *   else: every live phone (`notifyUser`), one `sent` ledger row per event ──► sent / no_device / failed
 *
 * A held push would need a queue; there is none (no migration). A skipped event is not sent later: the phone's local
 * reminder, which the person still has, carries it. The phone drops its own reminder for the same thing only when this
 * push really went out (`data.replaces`, and `recentPushes` on GET /v1/me/reminders). Never throws; counts only in the logs.
 *
 * MUT-2083 (ADR-631): before the decision, the four reminder kinds (`NOTIFICATION_REMINDER_KINDS`) are also stored as the
 * person's bell events, whatever the push's outcome: the bell lists what happened, and a skipped or dark push is still news.
 */
export type EventPushKind = Extract<PushKind, 'receipts_ready' | 'accountant_accepted' | 'accountant_request' | 'accountant_request_accepted' | 'receipts_asked' | 'period_ready' | 'form101_sent' | 'quote_accepted' | 'quote_changes_asked' | 'business_paper_expiring' | 'claude_review' | 'approvals_waiting' | 'expense_decided' | 'member_joined' | 'period_taken' | 'invoices_arrived' | 'document_request' | 'document_sent_back' | 'payroll_hours_filed' | 'document_request_answered'>;

export type EventPushSkip = 'off' | 'moment_off' | 'no_person' | 'switch_off' | 'quiet_hours' | 'day_off' | 'outside_slot' | 'budget' | 'no_device' | 'repeat';
export type EventPushResult = { status: 'sent' } | { status: 'failed' } | { status: 'skipped'; reason: EventPushSkip };

interface EventSpec {
  momentId: string;
  /** The phone's local reminder kind (`ReminderKind.wire`) this push replaces; null = the phone has no local reminder for it. */
  replaces: string | null;
  /** A system nudge (follows the person's days off and best time) rather than a person's action they are waiting on. */
  nudge: boolean;
  /** MUT-2010: the person's switch for this push; absent = the accountant-notices category (the receipts kind has its own). */
  mail?: MailCategory;
  /** MUT-1391: the reminder kind whose switch silences this push, instead of a mail category. */
  reminder?: ReminderKind;
  /** MUT-2525: a colleague is waiting: not stopped by the push count and not counted in it. */
  work?: boolean;
  /** MUT-2523: one that replaces itself as more arrives: not stopped by the push count (the new count must land), still counted in it. */
  unblocked?: true;
  /** MUT-1391: counted under the whole reminder cap, the week's too (REMINDER_CAP_PER_*, or MOMENTS_PUSH_PER_* with the engine on). */
  capped?: true;
}

/**
 * MUT-2525 (ADR-767, amends ADR-531; Basel said yes, 2026-12-24): approval notices go outside the
 * one-a-day push limit. THE ONE SWITCH: false puts both kinds back under the limit, and counted in it.
 */
export const APPROVAL_NOTICES_OUTSIDE_DAILY_LIMIT = true;

export const EVENT_PUSH: Readonly<Record<EventPushKind, EventSpec>> = {
  receipts_ready: { momentId: 'push.receipts_ready', replaces: 'receipts_read', nudge: true, reminder: 'receipts' },
  accountant_accepted: { momentId: 'push.accountant_accepted', replaces: null, nudge: false },
  accountant_request: { momentId: 'push.accountant_request', replaces: null, nudge: false },
  accountant_request_accepted: { momentId: 'push.accountant_request_accepted', replaces: null, nudge: false },
  receipts_asked: { momentId: 'push.receipts_asked', replaces: null, nudge: false },
  period_ready: { momentId: 'push.period_ready', replaces: 'period', nudge: false },
  form101_sent: { momentId: 'push.form101_sent', replaces: null, nudge: false },
  quote_accepted: { momentId: 'push.quote_accepted', replaces: null, nudge: false, mail: 'documentNotices' },
  quote_changes_asked: { momentId: 'push.quote_changes_asked', replaces: null, nudge: false, mail: 'documentNotices' },
  business_paper_expiring: { momentId: 'push.business_paper_expiring', replaces: null, nudge: false, mail: 'documentNotices' },
  claude_review: { momentId: 'push.claude_review', replaces: null, nudge: false, reminder: 'receipts', capped: true },
  approvals_waiting: { momentId: 'push.approvals_waiting', replaces: null, nudge: false, mail: 'teamNotices', work: APPROVAL_NOTICES_OUTSIDE_DAILY_LIMIT },
  expense_decided: { momentId: 'push.expense_decided', replaces: null, nudge: false, mail: 'teamNotices', work: APPROVAL_NOTICES_OUTSIDE_DAILY_LIMIT },
  // MUT-2528: news, so it counts in the daily limit.
  member_joined: { momentId: 'push.member_joined', replaces: null, nudge: false, mail: 'teamNotices' },
  // MUT-2519: the accountant took the period the owner handed over; news, under the accountant notices' switch.
  period_taken: { momentId: 'push.period_taken', replaces: null, nudge: false },
  // MUT-2523: as a question about a document (MUT-1563): a batch is one notification with its count, silent.
  invoices_arrived: { momentId: 'push.invoices_arrived', replaces: null, nudge: false, mail: 'documentNotices', unblocked: true },
  // MUT-2687: the accountant's office asks; under the accountant notices' switch.
  document_request: { momentId: 'push.document_request', replaces: null, nudge: false },
  document_sent_back: { momentId: 'push.document_sent_back', replaces: null, nudge: false },
  // MUT-2575: a client's month of hours arrived; news to the accountant, under the accountant notices' switch.
  payroll_hours_filed: { momentId: 'push.payroll_hours_filed', replaces: null, nudge: false },
  // MUT-2696: a client answered what the accountant asked for; under the same switch.
  document_request_answered: { momentId: 'push.document_request_answered', replaces: null, nudge: false },
};

export interface EventPushInput {
  /** What makes this event unique for the person (a receipt id, a grant id, an ask number): a re-run lands once. */
  eventKey: string;
  /** Ids the tap needs (strings only). Never a name, an amount or text. */
  data?: Readonly<Record<string, string>>;
  /** The names the copy may print (ADR-563: `form101_sent` prints the employee's first name). Never part of `data`. */
  names?: Readonly<Record<string, string>>;
  /** MUT-2010: numbers the copy prints (`quote_accepted`: the quote's number). Never an amount. */
  vars?: Readonly<Record<string, number>>;
  /** MUT-2010: the bell row's subject (a document number), when the kind keeps one; never a name or an amount. */
  subjectRef?: string;
  /** MUT-2525: see PushRequest.collapseKey (left out: the kind and profile). */
  collapseKey?: string;
  /** MUT-2525: the bell row of this `eventKey` takes this `subjectRef` and reads unread again. */
  replaceBell?: boolean;
  /** MUT-2575: the bell row of this `eventKey` is the claim: already stored, nothing is sent (`repeat`), also for two sends at once. */
  once?: boolean;
}

export interface EventPush {
  send(userId: string, kind: EventPushKind, input: EventPushInput, now: Date): Promise<EventPushResult>;
}

export interface EventPushDeps {
  store: LedgerStore;
  push: PushService;
  settings: MomentsServerSettings;
  switches: MomentSwitchCache;
  logger: Pick<Logger, 'info' | 'warn'>;
  /** MUT-1391: the caps while the moments engine is off (MUT-601: 1 a day, 2 a week). */
  reminderCaps?: { perDay: number; perWeek: number };
}

/** The phone's three slots (MUT-606), minutes since local midnight; `days` null = any day. */
const SLOTS = {
  morning: { start: 9 * 60, end: 10 * 60, days: ['sun', 'mon', 'tue', 'wed', 'thu'] },
  afternoon: { start: 15 * 60, end: 17 * 60, days: ['fri', 'sat'] },
  evening: { start: 19 * 60, end: 20 * 60, days: null },
} as const;

/** Whether `minutes` on `weekday` is inside the best time the person fixed; always true for `learn` without a learned hour. */
export function insideBestTime(prefs: Pick<ReminderPrefs, 'bestTime'>, learnedHour: number | null, weekday: string, minutes: number): boolean {
  if (prefs.bestTime === 'learn') return learnedHour === null || (minutes >= learnedHour * 60 && minutes < (learnedHour + 1) * 60);
  const slot = SLOTS[prefs.bestTime];
  if (slot.days && !(slot.days as readonly string[]).includes(weekday)) return false;
  return minutes >= slot.start && minutes < slot.end;
}

const toBudgetEvent = (r: MomentEventRecord): BudgetEvent => ({ momentId: r.momentId, class: r.class, kind: r.kind, channel: r.channel, interrupting: r.interrupting, at: r.at, meta: r.meta, answer: r.answer });

export function createEventPush(deps: EventPushDeps): EventPush {
  const { store, push, settings, switches, logger } = deps;

  async function decide(userId: string, kind: EventPushKind, now: Date): Promise<EventPushSkip | null> {
    const spec = EVENT_PUSH[kind];
    if (!push.enabled) return 'off';
    if ((await switches.off(store, now)).has(spec.momentId)) return 'moment_off';
    const [user, storedPrefs] = await Promise.all([store.users.getById(userId), store.reminders.prefsOf(userId)]);
    if (!user || user.status !== 'ACTIVE') return 'no_person';
    const prefs = resolveReminderPrefs(storedPrefs);
    if (spec.reminder ? !prefs.kinds[spec.reminder] : !mailWanted(user.mailPrefs, spec.mail ?? 'accountantNotices')) return 'switch_off';
    const clock = localClock(resolveDailyCheckin(storedPrefs, DEFAULT_CHECKIN_TIMEZONE).timezone, now);
    if (isQuietMinutes(clock.minutes)) return 'quiet_hours';
    if (spec.work || spec.unblocked) return null;
    const learned = await learnedOf(store, settings, userId, now);
    if (spec.nudge) {
      if (prefs.daysOff.includes(clock.weekday)) return 'day_off';
      const profile = settings.learning === true ? await store.momentProfiles.of(userId) : null;
      const hour = profile ? (usableProfile(profile.profile, true, now)?.pushHour ?? null) : null;
      if (!insideBestTime(prefs, hour, clock.weekday, clock.minutes)) return 'outside_slot';
    }
    const rows = await store.moments.eventsOf(userId, new Date(now.getTime() - LEDGER_LOOKBACK_DAYS * 86_400_000));
    const budget = budgetLeft(rows.map(toBudgetEvent), settings.budget, now, learned.multiplier);
    if (spec.capped) {
      const caps = settings.engine ? budget.push : (deps.reminderCaps ?? REMINDERS_OFF.caps);
      return budget.push.day >= caps.perDay || budget.push.week >= caps.perWeek ? 'budget' : null;
    }
    return budget.push.day >= budget.push.perDay ? 'budget' : null;
  }

  /** The bell's row for a reminder event: the profile and period from the push's ids, never a name or an amount. Best effort: whether it was new, null when it could not be stored. */
  async function recordBell(userId: string, kind: EventPushKind, input: EventPushInput, now: Date): Promise<boolean | null> {
    if (!(NOTIFICATION_REMINDER_KINDS as readonly string[]).includes(kind)) return true;
    try {
      const profileId = input.data?.profileId ?? null;
      const subjectRef = input.subjectRef ?? input.data?.periodKey ?? null;
      return await store.notifications.record({ userId, profileId, kind: kind as NotificationReminderKind, eventKey: input.eventKey, subjectRef, at: now, ...(input.replaceBell ? { replace: true } : {}) });
    } catch (err) {
      logger.warn({ err, event: 'notification_event_failed', kind }, 'bell event not stored');
      return null;
    }
  }

  return {
    async send(userId, kind, input, now) {
      const recorded = await recordBell(userId, kind, input, now);
      if (input.once && recorded !== true) return recorded === null ? { status: 'failed' } : { status: 'skipped', reason: 'repeat' };
      try {
        const reason = await decide(userId, kind, now);
        if (reason) {
          logger.info({ event: 'event_push_skipped', kind, reason }, 'event push skipped');
          return { status: 'skipped', reason };
        }
        const spec = EVENT_PUSH[kind];
        if (!momentEntry(spec.momentId)) return { status: 'skipped', reason: 'moment_off' };
        const data: Record<string, string> = { ...(input.data ?? {}), ...(spec.replaces ? { replaces: spec.replaces } : {}) };
        const summary = await push.notifyUser(userId, { kind, vars: input.vars ?? {}, data, ...(input.names ? { names: input.names } : {}), momentId: spec.momentId, eventKey: input.eventKey, ...(input.collapseKey ? { collapseKey: input.collapseKey } : {}), ...(spec.work ? { work: true } : {}) }, now);
        if (summary.sent > 0) {
          logger.info({ event: 'event_push_sent', kind }, 'event push sent');
          return { status: 'sent' };
        }
        if (summary.failed > 0) return { status: 'failed' };
        return { status: 'skipped', reason: 'no_device' };
      } catch (err) {
        logger.warn({ err, event: 'event_push_failed', kind }, 'event push failed');
        return { status: 'failed' };
      }
    },
  };
}

/** Push is dark (or a test passes none): nothing is sent. */
export const NO_EVENT_PUSH: EventPush = { send: async () => ({ status: 'skipped', reason: 'off' }) };

/** Every owner of the profile (the creator and each co-owner) hears the event on their phone, once each. Never throws. */
export async function pushOwnersOf(deps: { store: Pick<LedgerStore, 'memberships'>; eventPush: EventPush }, organizationId: string, kind: EventPushKind, input: EventPushInput, now: Date): Promise<void> {
  try {
    const owners = await deps.store.memberships.listOwnersOf([organizationId]);
    for (const owner of owners) await deps.eventPush.send(owner.userId, kind, { ...input, eventKey: `${input.eventKey}:${owner.userId}` }, now);
  } catch {
    // A push is a nudge: the mail and the in-app card carry the event.
  }
}

/** Each of these people once (duplicates dropped), under their own event key. Never throws. */
export async function pushUsers(eventPush: EventPush, userIds: Iterable<string>, kind: EventPushKind, input: EventPushInput, now: Date): Promise<void> {
  try {
    for (const userId of new Set(userIds)) await eventPush.send(userId, kind, { ...input, eventKey: `${input.eventKey}:${userId}` }, now);
  } catch {
    // A push is a nudge.
  }
}

/** Every accountant with an ACTIVE grant on the profile hears the event on their phone, once each. Never throws. */
export async function pushAccountantsOf(deps: { store: Pick<LedgerStore, 'accountantGrants'>; eventPush: EventPush }, organizationId: string, kind: EventPushKind, input: EventPushInput, now: Date): Promise<void> {
  try {
    const grants = (await deps.store.accountantGrants.listByOrganization(organizationId)).filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null);
    for (const grant of grants) await deps.eventPush.send(grant.accountantUserId!, kind, { ...input, eventKey: `${input.eventKey}:${grant.accountantUserId}` }, now);
  } catch {
    // A push is a nudge: the mail and the in-app card carry the event.
  }
}
