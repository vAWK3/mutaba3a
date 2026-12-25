/**
 * Billing days and months. A day is `YYYY-MM-DD`, a month `YYYY-MM`, both in the billing zone. Only `dayOf` and
 * `startOfDay` know about clocks and zones; everything else is arithmetic on the text, so DST can't move a day.
 */
export const BILLING_ZONE = 'Asia/Jerusalem';
export type Day = string;
export type Month = string;

export const dayOf = (at: Date, zone = BILLING_ZONE): Day => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/** The instant a day begins in the zone. */
export function startOfDay(day: Day, zone = BILLING_ZONE): Date {
  // The last whole hour whose previous hour is still the day before: zones here have whole-hour offsets.
  const noon = Date.parse(`${day}T12:00:00Z`);
  for (let h = 0; h < 36; h++) if (dayOf(new Date(noon - h * 3_600_000 - 1), zone) < day) return new Date(noon - h * 3_600_000);
  throw new Error(`no start for ${day}`);
}

const utc = (day: Day) => new Date(`${day}T00:00:00Z`);
const text = (d: Date): Day => d.toISOString().slice(0, 10);

export const addDays = (day: Day, n: number): Day => text(new Date(utc(day).getTime() + n * 86_400_000));
export const daysBetween = (from: Day, to: Day): number => Math.round((utc(to).getTime() - utc(from).getTime()) / 86_400_000);
export const monthOf = (day: Day): Month => day.slice(0, 7);
export const addMonths = (month: Month, n: number): Month => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const firstOf = (month: Month): Day => `${month}-01`;
export const lastOf = (month: Month): Day => addDays(firstOf(addMonths(month, 1)), -1);
export const firstOfNextMonth = (day: Day): Day => firstOf(addMonths(monthOf(day), 1));

export interface Period { from: Day; to: Day }
/**
 * The period a day falls in. `calendar` is the rule built on (pending Basel, BAR-123 rule 4); an anchor day such as 15
 * means periods that start on that day. This function is the one place that decides.
 */
export function periodOf(day: Day, anchor: 'calendar' | number = 'calendar'): Period {
  if (anchor === 'calendar') return { from: firstOf(monthOf(day)), to: lastOf(monthOf(day)) };
  const start = (m: Month): Day => { const d = addDays(firstOf(m), anchor - 1); return monthOf(d) === m ? d : lastOf(m); };
  const m = monthOf(day);
  const from = start(m) <= day ? m : addMonths(m, -1);
  return { from: start(from), to: addDays(start(addMonths(from, 1)), -1) };
}
