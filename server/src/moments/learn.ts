import type { MomentChannel, MomentEventKind } from './budget.js';
import type { MomentEntry } from './catalog.js';

/**
 * MUT-1230 (epic MUT-1222, ADR-445): what the server learns about one person, pure. A nightly job reads the person's
 * entries and ledger rows (`moment_events`), calls `learnProfile` and stores `{ rhythm, multiplier, pushHour, computedAt }`
 * in `users.momentProfile`. Signals come from account activity and the ledger only: no analytics, no PostHog, so a person
 * who declined analytics is adapted to exactly like one who accepted. Everything runs on the product's own clock zone.
 *
 *   rhythm       daily: entries on 12+ of the last 28 days. batcher: 60%+ of the last 60 days' entries (at least 6) fall in the
 *                last 5 days of a month. Otherwise unclear (also with fewer than 6 entries).
 *   pushHour     the most common local hour of push opens in 60 days (at least 3; a tie goes to the earlier hour), else null.
 *   multiplier   1, minus 0.1 for each fast dismissal in 28 days (answered later/stop within 3 s of being shown, or ignored;
 *                at most -0.5), plus 0.15 for each goal event (a person shown the moment who reached its goal) and 0.05 for each
 *                push open (at most +0.5), plus 0.1 for 4+ active days a week, minus 0.1 for 1 or fewer (with any activity),
 *                plus 0.1 when most of the ledger rows come from widget, quick action, share or Siri. Bounded 0.5..1.5.
 *                `scaledTotals` (budget.ts) turns it into the week's totals within the floors 1/1 and ceilings 3/4.
 *
 * Off (MOMENTS_LEARNING=false) the stored profile is never read: `multiplierOf` answers 1.
 */
export const RHYTHMS = ['daily', 'batcher', 'unclear'] as const;
export type Rhythm = (typeof RHYTHMS)[number];

export interface MomentProfile {
  rhythm: Rhythm;
  /** 0.5..1.5, two decimals. */
  multiplier: number;
  /** Local hour 0..23 when the person usually opens pushes, else null. */
  pushHour: number | null;
  /** When it was computed (ISO). */
  computedAt: string;
}

/** What the learner needs of a ledger row. */
export interface LearnLedgerRow {
  momentId: string;
  kind: MomentEventKind;
  channel: MomentChannel;
  answer: string | null;
  at: Date;
  meta?: Record<string, unknown> | null;
}

export interface LearnSignals {
  /** When the person recorded money entries (expenses and captured income). */
  entryTimes: readonly Date[];
  ledger: readonly LearnLedgerRow[];
}

export const LEARN_TIME_ZONE = 'Asia/Jerusalem';
/** How far back the job reads: the longest window below. */
export const LEARN_LOOKBACK_DAYS = 60;
const RECENT_DAYS = 28;
export const MULTIPLIER_MIN = 0.5;
export const MULTIPLIER_MAX = 1.5;
/** A dismissal this quick (ms) was not read. */
export const FAST_DISMISSAL_MS = 3000;
const SHRINK_PER_FAST_DISMISSAL = 0.1;
const SHRINK_MAX = 0.5;
const GROW_PER_GOAL = 0.15;
const GROW_PER_PUSH_OPEN = 0.05;
const GROW_MAX = 0.5;
const ACTIVITY_STEP = 0.1;
const ENTRY_MIX_STEP = 0.1;
const DAILY_MIN_DAYS = 12;
const BATCHER_SHARE = 0.6;
const RHYTHM_MIN_ENTRIES = 6;
const MONTH_END_DAYS = 5;
const PUSH_HOUR_MIN_OPENS = 3;
const ENTRY_MIX_MIN_ROWS = 4;
const ENTRY_MIX_SHARE = 0.5;
/** A stored profile older than this (the nightly run stopped) reads as no profile. */
export const PROFILE_MAX_AGE_DAYS = 7;
const DAY_MS = 86_400_000;

const PUSH_CHANNELS: ReadonlySet<MomentChannel> = new Set(['push_local', 'push_server']);
const zone = new Intl.DateTimeFormat('en-CA', { timeZone: LEARN_TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' });

function localParts(at: Date): { year: number; month: number; day: number; hour: number } {
  const parts = Object.fromEntries(zone.formatToParts(at).map((p) => [p.type, Number(p.value)]));
  return { year: parts['year']!, month: parts['month']!, day: parts['day']!, hour: parts['hour']! };
}

const localDayKey = (at: Date) => {
  const p = localParts(at);
  return `${p.year}-${p.month}-${p.day}`;
};

/** In the last 5 days of its (local) month. */
function inMonthEnd(at: Date): boolean {
  const { year, month, day } = localParts(at);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day > daysInMonth - MONTH_END_DAYS;
}

const within = (at: Date, now: Date, days: number) => at.getTime() > now.getTime() - days * DAY_MS && at.getTime() <= now.getTime();
const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number) => Math.min(MULTIPLIER_MAX, Math.max(MULTIPLIER_MIN, n));

function rhythmOf(entries60: readonly Date[], activeDays28: number): Rhythm {
  if (entries60.length < RHYTHM_MIN_ENTRIES) return 'unclear';
  if (activeDays28 >= DAILY_MIN_DAYS) return 'daily';
  const atMonthEnd = entries60.filter(inMonthEnd).length;
  return atMonthEnd / entries60.length >= BATCHER_SHARE ? 'batcher' : 'unclear';
}

function pushHourOf(opens: readonly Date[]): number | null {
  if (opens.length < PUSH_HOUR_MIN_OPENS) return null;
  const counts = new Map<number, number>();
  for (const at of opens) counts.set(localParts(at).hour, (counts.get(localParts(at).hour) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
}

/** Answered later/stop within 3 s of the moment being shown, or ignored. Rows the legacy routes write (shown and answered at one instant) carry no timing. */
function fastDismissals(ledger: readonly LearnLedgerRow[]): number {
  const sorted = [...ledger].sort((a, b) => a.at.getTime() - b.at.getTime());
  let count = 0;
  sorted.forEach((row, index) => {
    if (row.kind !== 'answered') return;
    if (row.answer === 'ignored') {
      count += 1;
      return;
    }
    if ((row.answer !== 'later' && row.answer !== 'stop') || row.meta?.['via'] === 'legacy') return;
    const shown = sorted.slice(0, index).reverse().find((r) => r.kind === 'shown' && r.momentId === row.momentId);
    if (shown && shown.meta?.['via'] !== 'legacy' && row.at.getTime() - shown.at.getTime() <= FAST_DISMISSAL_MS) count += 1;
  });
  return count;
}

/** The person's profile from their own signals. Deterministic: the same signals and `now` give the same profile. */
export function learnProfile(signals: LearnSignals, now: Date): MomentProfile {
  const entries60 = signals.entryTimes.filter((at) => within(at, now, LEARN_LOOKBACK_DAYS));
  const ledger60 = signals.ledger.filter((r) => within(r.at, now, LEARN_LOOKBACK_DAYS));
  const ledger28 = ledger60.filter((r) => within(r.at, now, RECENT_DAYS));
  const activeDays = new Set(entries60.filter((at) => within(at, now, RECENT_DAYS)).map(localDayKey)).size;

  const rhythm = rhythmOf(entries60, activeDays);
  const pushHour = pushHourOf(ledger60.filter((r) => r.kind === 'opened' && PUSH_CHANNELS.has(r.channel)).map((r) => r.at));

  const shrink = Math.min(SHRINK_MAX, fastDismissals(ledger28) * SHRINK_PER_FAST_DISMISSAL);
  const goals = ledger28.filter((r) => r.kind === 'goal' && r.meta?.['group'] !== 'holdout').length;
  const opens = ledger28.filter((r) => r.kind === 'opened' && PUSH_CHANNELS.has(r.channel)).length;
  const grow = Math.min(GROW_MAX, goals * GROW_PER_GOAL + opens * GROW_PER_PUSH_OPEN);

  const perWeek = activeDays / (RECENT_DAYS / 7);
  const activity = perWeek >= 4 ? ACTIVITY_STEP : activeDays >= 1 && perWeek <= 1 ? -ACTIVITY_STEP : 0;

  const withEntry = ledger28.filter((r) => (r.kind === 'shown' || r.kind === 'answered' || r.kind === 'opened') && typeof r.meta?.['entry'] === 'string');
  const quick = withEntry.filter((r) => r.meta!['entry'] !== 'app').length;
  const entryMix = withEntry.length >= ENTRY_MIX_MIN_ROWS && quick / withEntry.length >= ENTRY_MIX_SHARE ? ENTRY_MIX_STEP : 0;

  return { rhythm, multiplier: round2(clamp(1 - shrink + grow + activity + entryMix)), pushHour, computedAt: now.toISOString() };
}

/** Batchers get discovery moments in the last 5 days of the month, when they are doing their books; everyone else, and every other class, is not shaped. */
export function rhythmAllows(entry: Pick<MomentEntry, 'class'>, rhythm: Rhythm | null, now: Date): boolean {
  if (rhythm !== 'batcher' || entry.class !== 'discovery') return true;
  return inMonthEnd(now);
}

/** A stored value, if it is a profile this code wrote. */
export function parseProfile(raw: unknown): MomentProfile | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  const { rhythm, multiplier, pushHour, computedAt } = p;
  if (typeof rhythm !== 'string' || !(RHYTHMS as readonly string[]).includes(rhythm)) return null;
  if (typeof multiplier !== 'number' || !Number.isFinite(multiplier)) return null;
  if (pushHour !== null && !(typeof pushHour === 'number' && Number.isInteger(pushHour) && pushHour >= 0 && pushHour <= 23)) return null;
  if (typeof computedAt !== 'string' || Number.isNaN(Date.parse(computedAt))) return null;
  return { rhythm: rhythm as Rhythm, multiplier, pushHour: pushHour as number | null, computedAt };
}

/** The profile the arbiter may use: none when learning is off, malformed, or older than the nightly run should leave behind. */
export function usableProfile(raw: unknown, learningOn: boolean, now: Date): MomentProfile | null {
  if (!learningOn) return null;
  const profile = parseProfile(raw);
  if (!profile || now.getTime() - Date.parse(profile.computedAt) > PROFILE_MAX_AGE_DAYS * DAY_MS) return null;
  return { ...profile, multiplier: round2(clamp(profile.multiplier)) };
}

/** The budget multiplier: 1 when off or no usable profile. */
export function multiplierOf(raw: unknown, learningOn: boolean, now: Date): number {
  return usableProfile(raw, learningOn, now)?.multiplier ?? 1;
}
