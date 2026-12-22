/**
 * MUT-603 (ADR-383): one state shape and one policy table for every soft ask, generalising MUT-370's passkey prompt
 * (`auth/passkey-prompt.ts`) so phone and portal follow the same rules from one server record.
 *
 * Stored as JSON, `{ [key]: { timesShown, hiddenUntil, lastAnswer, stoppedAt } }`, on the person (`users.prompts`) or
 * on the profile (`organizations.prompts`). A client shows an ask only while the server says `due`; each answer spends
 * one show. `later` hides it for the key's days; past `maxShows` answers it never shows again (Settings only); a
 * stopping answer ends it for good. One ask per session (D-6) is the client's rule, not stored.
 */

export type PromptScope = 'user' | 'profile';

export const PROMPT_ANSWERS = ['later', 'accept', 'stop', 'keep', 'fewer', 'turn_off', 'ignored', 'undo'] as const;
export type PromptAnswer = (typeof PROMPT_ANSWERS)[number];

export interface PromptPolicy {
  scope: PromptScope;
  /** Days `later` hides it. */
  hideDays: number;
  /** Answers it may take in all; null = no limit (the back-off line, which the phone raises only when a kind backs off). */
  maxShows: number | null;
  /** The answers this key takes. */
  answers: readonly PromptAnswer[];
  /** Answers that end the ask for good. */
  stops: readonly PromptAnswer[];
  /**
   * MUT-609: `ignored` spends one of `maxShows` and hides it `hideDays`, like `later` (the invite-your-accountant offer:
   * three offers ever, however each ended). Absent = the generic rule (3-day hide, no show spent, a second one stops).
   */
  ignoredSpendsShow?: boolean;
  /**
   * MUT-1647: the show count belongs to a window that starts at the first show and lasts this many days; the first show
   * after it ends starts a new window with a count of 0. A windowed key spends each approach (the answer's `approach`)
   * at most once a window, and its `turn_off` (a setting turned off elsewhere) spends nothing: it records `offAt` for
   * the key's own quiet rule. Its state keeps `windowStartedAt`, `lastShownAt`, `used` and `offAt` beside the usual four.
   */
  windowDays?: number;
}

// MUT-1443 (ADR-493): `cheques`, the deposit reminder on a received cheque's date (on by default, like the others).
export const REMINDER_KINDS = ['period', 'receipts', 'bankTexts', 'quietDays', 'owed', 'streak', 'cheques'] as const;
export type ReminderKind = (typeof REMINDER_KINDS)[number];

const FIXED: Readonly<Record<string, PromptPolicy>> = {
  /** Profile: "How often does your accountant want your records?" Later 30 days, at most 3 (plan TD-4). */
  rhythm: { scope: 'profile', hideDays: 30, maxShows: 3, answers: ['later', 'accept', 'stop'], stops: ['accept', 'stop'] },
  /** Profile: the invite-your-accountant offer. 3 offers ever; "I don't have an accountant" (stop) ends it (MUT-603 AC). */
  inviteAccountant: { scope: 'profile', hideDays: 30, maxShows: 3, answers: ['later', 'accept', 'stop'], stops: ['accept', 'stop'], ignoredSpendsShow: true },
  /** Person: the in-app ask before the system notification dialog. Not now 14 days, at most 3 (Basel, 2026-12-02). */
  notifications: { scope: 'user', hideDays: 14, maxShows: 3, answers: ['later', 'accept', 'stop'], stops: ['accept', 'stop'] },
  /** Person: the daily check-in offer (MUT-1002). Not now 14 days, at most 3, then Settings only. */
  dailyCheckin: { scope: 'user', hideDays: 14, maxShows: 3, answers: ['later', 'accept', 'stop'], stops: ['accept', 'stop'] },
  /**
   * Person: the AI reading ask (MUT-1647, Basel 2026-12-14): three approaches (start, review, home), at most 3 asks in a
   * rolling 12 months from the first, nothing ever stops it for good. Which approach is due: `receipt-ai-ask.ts`.
   */
  receiptAi: { scope: 'user', hideDays: 3, maxShows: 3, windowDays: 365, answers: ['later', 'accept', 'turn_off'], stops: [] },
  /**
   * Person: the one more marketing-email ask after a self-service sign-up (MUT-2381, ADR-724 addendum). It takes no
   * answer here: a yes needs its consent record, so only POST /v1/me/marketing-email-ask writes this key
   * (`marketing-email-ask.ts`).
   */
  marketingEmail: { scope: 'user', hideDays: 0, maxShows: 1, answers: [], stops: [] },
};

/** The back-off line, per reminder kind: Keep / Fewer / Turn off; never hidden by time, the phone raises it. */
const BACKOFF: PromptPolicy = { scope: 'user', hideDays: 0, maxShows: null, answers: ['keep', 'fewer', 'turn_off'], stops: [] };
/** A feature prompt (MUT-611): Later 30 days, at most 3; dismissing (stop) or trying it (accept) ends it. */
const FEATURE: PromptPolicy = { scope: 'user', hideDays: 30, maxShows: 3, answers: ['later', 'accept', 'stop'], stops: ['accept', 'stop'] };

/**
 * MUT-1432: the empty page's quiet guide row, one key per page. Hide (or the page having had data) is `stop`, for good;
 * `undo` (the Hide toast) clears it. No `later`, no show limit: the row is passive and spends no moment.
 */
const EMPTY_GUIDE: PromptPolicy = { scope: 'user', hideDays: 0, maxShows: null, answers: ['stop', 'undo'], stops: ['stop'] };

const FEATURE_KEY = /^feature\.[a-z0-9][a-z0-9-]{0,39}$/;
const EMPTY_GUIDE_KEY = /^emptyGuide\.(income|expenses|customers|bills|reports)$/;

/** The policy of a key, or null for a key no client may write (a 404 on the routes). */
export function promptPolicy(key: string): PromptPolicy | null {
  if (Object.prototype.hasOwnProperty.call(FIXED, key)) return FIXED[key]!;
  if (key.startsWith('backoff.') && (REMINDER_KINDS as readonly string[]).includes(key.slice('backoff.'.length))) return BACKOFF;
  if (FEATURE_KEY.test(key)) return FEATURE;
  if (EMPTY_GUIDE_KEY.test(key)) return EMPTY_GUIDE;
  return null;
}

/** The profile keys `period-status` reports. */
export const PROFILE_PROMPT_KEYS = ['rhythm', 'inviteAccountant'] as const;

export interface PromptState {
  timesShown: number;
  /** ISO instant; null = not hidden. */
  hiddenUntil: string | null;
  lastAnswer: PromptAnswer | null;
  /** ISO instant the ask ended for good; null while it can still show. */
  stoppedAt: string | null;
  /** MUT-1647: a windowed key's window start (ISO); absent on every other key, so their wire shape is unchanged. */
  windowStartedAt?: string | null;
}

export interface PromptView extends PromptState {
  /** Show it now: not stopped, a show left, and not hidden. */
  due: boolean;
}

const DAY_MS = 86_400_000;
/**
 * MUT-1224 (plan §1.8, Basel 2026-12-04): `ignored` = the save moment closed without the card being touched. Any key
 * takes it, whatever its policy: the first hides it IGNORED_HIDE_DAYS without spending one of `maxShows`; a second
 * (when it showed again) acts as a stop.
 */
export const IGNORED_HIDE_DAYS = 3;
/** Whether a key takes `answer`: its policy's answers, plus `ignored` for every key that takes answers. */
export const takesAnswer = (policy: PromptPolicy, answer: PromptAnswer): boolean => policy.answers.length > 0 && (answer === 'ignored' || policy.answers.includes(answer));
const EMPTY: PromptState = { timesShown: 0, hiddenUntil: null, lastAnswer: null, stoppedAt: null };

function record(stored: unknown): Record<string, unknown> {
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
}

function instant(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/** One key's state out of the stored JSON, tolerant of NULL and of anything malformed (reads as never asked). */
export function resolvePrompt(stored: unknown, key: string): PromptState {
  const value = record(record(stored)[key]);
  const shown = value.timesShown;
  const answer = value.lastAnswer;
  return {
    timesShown: typeof shown === 'number' && Number.isInteger(shown) && shown >= 0 ? shown : 0,
    hiddenUntil: instant(value.hiddenUntil),
    lastAnswer: typeof answer === 'string' && (PROMPT_ANSWERS as readonly string[]).includes(answer) ? (answer as PromptAnswer) : null,
    stoppedAt: instant(value.stoppedAt),
    ...('windowStartedAt' in value ? { windowStartedAt: instant(value.windowStartedAt) } : {}),
  };
}

/** MUT-1647: a windowed key's window has ended by `now` (the next show starts a new one). */
export function windowEnded(windowStartedAt: string | null | undefined, policy: PromptPolicy, now: Date): boolean {
  return policy.windowDays !== undefined && !!windowStartedAt && now.getTime() >= Date.parse(windowStartedAt) + policy.windowDays * DAY_MS;
}

export function promptView(state: PromptState, policy: PromptPolicy, now: Date): PromptView {
  const current = windowEnded(state.windowStartedAt, policy, now) ? { ...state, timesShown: 0, windowStartedAt: null } : state;
  const hidden = current.hiddenUntil !== null && Date.parse(current.hiddenUntil) > now.getTime();
  const spent = policy.maxShows !== null && current.timesShown >= policy.maxShows;
  return { ...current, due: current.stoppedAt === null && !spent && !hidden };
}

export type ApplyResult = { kind: 'ok'; stored: Record<string, unknown>; state: PromptState } | { kind: 'invalid_answer' };

/**
 * The stored JSON after `answer` on `key` at `at`. An answer to an ask that is not due (hidden, spent or stopped: a
 * second device answering the same offer) changes nothing, except the back-off line, which records every answer.
 */
export function applyPromptAnswer(stored: unknown, key: string, policy: PromptPolicy, answer: PromptAnswer, at: Date, approach?: string): ApplyResult {
  if (!takesAnswer(policy, answer)) return { kind: 'invalid_answer' };
  const all = { ...record(stored) };
  if (policy.windowDays !== undefined) return applyWindowed(all, key, policy, answer, at, approach);
  const current = key in all ? resolvePrompt(all, key) : EMPTY;
  if (policy.maxShows !== null && !promptView(current, policy, at).due) return { kind: 'ok', stored: all, state: current };
  if (answer === 'ignored' && !policy.ignoredSpendsShow) {
    const second = current.lastAnswer === 'ignored';
    const ignored: PromptState = second
      ? { timesShown: current.timesShown + 1, hiddenUntil: null, lastAnswer: 'ignored', stoppedAt: at.toISOString() }
      : { timesShown: current.timesShown, hiddenUntil: new Date(at.getTime() + IGNORED_HIDE_DAYS * DAY_MS).toISOString(), lastAnswer: 'ignored', stoppedAt: current.stoppedAt };
    all[key] = ignored;
    return { kind: 'ok', stored: all, state: ignored };
  }
  if (answer === 'undo') {
    const undone: PromptState = { timesShown: current.timesShown, hiddenUntil: null, lastAnswer: 'undo', stoppedAt: null };
    all[key] = undone;
    return { kind: 'ok', stored: all, state: undone };
  }
  const next: PromptState = {
    timesShown: current.timesShown + 1,
    hiddenUntil: (answer === 'later' || answer === 'ignored') && policy.hideDays > 0 ? new Date(at.getTime() + policy.hideDays * DAY_MS).toISOString() : null,
    lastAnswer: answer,
    stoppedAt: policy.stops.includes(answer) ? at.toISOString() : null,
  };
  all[key] = next;
  return { kind: 'ok', stored: all, state: next };
}

/**
 * MUT-1647: a windowed key's answer. The window is reset first when it has ended; `turn_off` records `offAt` and spends
 * nothing (taken even with the shows spent); any other answer spends one show for its approach, once a window.
 */
function applyWindowed(all: Record<string, unknown>, key: string, policy: PromptPolicy, answer: PromptAnswer, at: Date, approach: string | undefined): ApplyResult {
  const value = record(all[key]);
  const base = resolvePrompt(all, key);
  const ended = windowEnded(base.windowStartedAt, policy, at);
  const used = ended ? [] : stringList(value.used);
  const windowed = {
    ...base,
    timesShown: ended ? 0 : base.timesShown,
    windowStartedAt: ended ? null : (base.windowStartedAt ?? null),
    lastShownAt: instant(value.lastShownAt),
    used,
    offAt: instant(value.offAt),
  };
  if (answer === 'turn_off') {
    const next = { ...windowed, lastAnswer: answer, offAt: at.toISOString() };
    all[key] = next;
    return { kind: 'ok', stored: all, state: stateOf(next) };
  }
  const spent = policy.maxShows !== null && windowed.timesShown >= policy.maxShows;
  if (spent || (approach !== undefined && used.includes(approach))) return { kind: 'ok', stored: { ...all }, state: stateOf(windowed) };
  const next = {
    ...windowed,
    timesShown: windowed.timesShown + 1,
    hiddenUntil: answer === 'later' && policy.hideDays > 0 ? new Date(at.getTime() + policy.hideDays * DAY_MS).toISOString() : null,
    lastAnswer: answer,
    stoppedAt: null,
    windowStartedAt: windowed.windowStartedAt ?? at.toISOString(),
    lastShownAt: at.toISOString(),
    used: approach !== undefined ? [...used, approach] : used,
  };
  all[key] = next;
  return { kind: 'ok', stored: all, state: stateOf(next) };
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function stateOf(value: PromptState): PromptState {
  return { timesShown: value.timesShown, hiddenUntil: value.hiddenUntil, lastAnswer: value.lastAnswer, stoppedAt: value.stoppedAt, windowStartedAt: value.windowStartedAt ?? null };
}
