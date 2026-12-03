import { addMonths, daysInMonth, monthOf, todayIn, type IsoDate } from '../dates.js';

/**
 * MUT-994 (epic MUT-989): the payroll month, 'YYYY-MM'. Pure. A month is a calendar month of the profile's own days
 * (the employee's `startOn` and `endOn` are days, so the comparison is a string comparison on ISO days).
 */

export const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/** The desk's own calendar (the accountant's, not the client's): Israel's. */
export const DESK_TIMEZONE = 'Asia/Jerusalem';

/** After this day of the month the desk looks at the current month; until it, at the one before (payslips are filed after month end). */
export const DESK_SWITCH_DAY = 15;

export const isMonth = (value: string): boolean => MONTH_PATTERN.test(value);

export function monthRange(month: string): { start: IsoDate; end: IsoDate } {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  return { start: `${month}-01`, end: `${month}-${String(daysInMonth(year, m)).padStart(2, '0')}` };
}

/** The month the desk shows when none is asked for: the previous one until the 15th (Asia/Jerusalem), then the current. */
export function defaultDeskMonth(now: Date): string {
  const today = todayIn(DESK_TIMEZONE, now);
  return Number(today.slice(8, 10)) < DESK_SWITCH_DAY ? addMonths(monthOf(today), -1) : monthOf(today);
}

/** Whether the employee was on the books at any day of `month`: started by its end, and not ended before its start. */
export function activeInMonth(employee: { startOn: IsoDate; endOn: IsoDate | null }, month: string): boolean {
  const { start, end } = monthRange(month);
  return employee.startOn <= end && (employee.endOn === null || employee.endOn >= start);
}
