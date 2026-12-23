import { addDays, todayIn } from '../dates.js';

/** The clock the weekly guide keeps, wherever the server runs. */
export const GUIDE_TIMEZONE = 'Asia/Jerusalem';

/**
 * The ISO 8601 week (`2026-W52`) of the day it is in Israel at `at`. ISO weeks run Monday to Sunday, so a Sunday's runs
 * share a week and the next Sunday is another. (`usage/week.ts` is the Sunday-to-Saturday week of the usage limits.)
 */
export function isoWeekOf(at: Date): string {
  const today = todayIn(GUIDE_TIMEZONE, at);
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay() || 7;
  // The week belongs to the year its Thursday is in.
  const thursday = addDays(today, 4 - weekday);
  const year = thursday.slice(0, 4);
  const dayOfYear = (Date.parse(`${thursday}T00:00:00Z`) - Date.parse(`${year}-01-01T00:00:00Z`)) / 86_400_000;
  return `${year}-W${String(Math.floor(dayOfYear / 7) + 1).padStart(2, '0')}`;
}
