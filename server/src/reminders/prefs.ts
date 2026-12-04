import { REMINDER_KINDS, type ReminderKind } from '../prompts/policy.js';

/**
 * MUT-603 (plan TD-5): the person's reminder preferences, kept on the server (`users.reminderPrefs`) so the portal
 * mirrors every phone switch. Open rates and the learned slot stay on the phone (MUT-606).
 */
export const BEST_TIMES = ['learn', 'morning', 'afternoon', 'evening'] as const;
export type BestTime = (typeof BEST_TIMES)[number];
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export interface ReminderPrefs {
  kinds: Record<ReminderKind, boolean>;
  bestTime: BestTime;
  daysOff: Weekday[];
  /** MUT-611: the Tips switch: the one well-timed feature prompt (`prompts/feature-catalog.ts`). On until the person turns it off. */
  tips: boolean;
}

export interface ReminderPrefsPatch {
  kinds?: { [K in ReminderKind]?: boolean | undefined } | undefined;
  bestTime?: BestTime | undefined;
  daysOff?: Weekday[] | undefined;
  tips?: boolean | undefined;
}

export function defaultReminderPrefs(): ReminderPrefs {
  // MUT-608: the streak reminder is opt-in (off by default, for new people and for stored rows without the key); the other kinds are on.
  return { kinds: Object.fromEntries(REMINDER_KINDS.map((k) => [k, k !== 'streak'])) as Record<ReminderKind, boolean>, bestTime: 'learn', daysOff: [], tips: true };
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** The stored JSON read back over the defaults; anything malformed reads as the default. Keys other than these are kept by `mergeReminderPrefs` (MUT-1002's `dailyCheckin`). */
export function resolveReminderPrefs(stored: unknown): ReminderPrefs {
  const value = record(stored);
  const out = defaultReminderPrefs();
  const kinds = record(value.kinds);
  for (const kind of REMINDER_KINDS) if (typeof kinds[kind] === 'boolean') out.kinds[kind] = kinds[kind];
  if (typeof value.bestTime === 'string' && (BEST_TIMES as readonly string[]).includes(value.bestTime)) out.bestTime = value.bestTime as BestTime;
  if (typeof value.tips === 'boolean') out.tips = value.tips;
  if (Array.isArray(value.daysOff)) out.daysOff = WEEKDAYS.filter((d) => (value.daysOff as unknown[]).includes(d));
  return out;
}

/** The stored JSON after `patch`: fields not named keep their value, other top-level keys are left alone. */
export function mergeReminderPrefs(stored: unknown, patch: ReminderPrefsPatch): Record<string, unknown> {
  const current = resolveReminderPrefs(stored);
  const next: ReminderPrefs = {
    kinds: { ...current.kinds, ...Object.fromEntries(Object.entries(patch.kinds ?? {}).filter(([, v]) => typeof v === 'boolean')) },
    bestTime: patch.bestTime ?? current.bestTime,
    daysOff: patch.daysOff ? WEEKDAYS.filter((d) => patch.daysOff!.includes(d)) : current.daysOff,
    tips: typeof patch.tips === 'boolean' ? patch.tips : current.tips,
  };
  return { ...record(stored), ...next };
}
