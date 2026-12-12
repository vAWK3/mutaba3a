/** MUT-1385 (S1d): the desk settings form's conversions. Pure. */
const MINUTES_PER_HOUR = 60;
const DAY_MINUTES = 24 * MINUTES_PER_HOUR;
const DECIMAL = 10;
const ZERO = '0'.charCodeAt(0);

/** ASCII digits to their value (a time of day, not an amount: the portal keeps amounts as decimal strings). */
const digitsValue = (digits: string) => [...digits].reduce((n, c) => n * DECIMAL + (c.charCodeAt(0) - ZERO), 0);

/** `540` → `09:00`. */
export const minuteToClock = (minute: number) => `${String(Math.floor(minute / MINUTES_PER_HOUR)).padStart(2, '0')}:${String(minute % MINUTES_PER_HOUR).padStart(2, '0')}`;

/** `09:00` → `540`; null for anything that isn't a time of day. */
export function clockToMinute(clock: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock.trim());
  if (!match) return null;
  const hours = digitsValue(match[1]!);
  const minutes = digitsValue(match[2]!);
  if (minutes >= MINUTES_PER_HOUR) return null;
  const minute = hours * MINUTES_PER_HOUR + minutes;
  return minute <= DAY_MINUTES ? minute : null;
}

/** Holidays as typed: dates one per line, or separated by commas or spaces; sorted, each once. */
export const holidaysOf = (text: string) => [...new Set(text.split(/[\s,]+/).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();

/**
 * MUT-1245: a plan's calls a quarter as typed: empty is "by exception" (null), a whole number is that many, anything
 * else is undefined (not saved).
 */
export function callCountOf(text: string): number | null | undefined {
  const typed = text.trim();
  if (typed === '') return null;
  return /^\d{1,3}$/.test(typed) ? digitsValue(typed) : undefined;
}
