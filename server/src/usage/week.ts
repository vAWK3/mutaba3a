import { addDays, todayIn, type IsoDate } from '../dates.js';
import { USAGE_TIMEZONE } from './month.js';

/**
 * MUT-1647 (Basel 2026-12-14): the weekly window of a usage meter is a calendar week that starts on Sunday 00:00
 * Asia/Jerusalem, wherever the server runs. This is the only place the week of a usage row is decided. Pure. A week is
 * named by the date of its Sunday (`YYYY-MM-DD`).
 */
export type IsoWeek = IsoDate;

/** The Sunday that starts the Asia/Jerusalem week `at` falls in. */
export function usageWeekOf(at: Date): IsoWeek {
  const today = todayIn(USAGE_TIMEZONE, at);
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(today, -weekday);
}

/** The day the week's meters start again: the next Sunday. */
export function weekResetsOn(week: IsoWeek): IsoDate {
  return addDays(week, 7);
}
