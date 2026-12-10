import type { SupportSettingsRecord } from './settings.js';

/**
 * MUT-1240 (epic MUT-1238, plan D7): the support promise in working time. Pure: no store, no clock of its own.
 *
 *   replyBy(openedAt, priority, settings)  when a thread opened at `openedAt` must have its first staff reply
 *   workingMinutesBetween(a, b, settings)  the working minutes in [a, b)
 *   dueStateOf(...)                        on_time | due_soon (< 25 % of the budget left) | late
 *
 * Working time is the settings' days and hours in its time zone, minus its holidays (local dates). Days are walked in
 * local time and each day's window is converted to an instant with the zone's offset on that day, so a DST change
 * moves the window with the wall clock (09:00 stays 09:00). Settings with no working time at all (no working days, or
 * an empty window) never loop: the budget then runs on the wall clock, and the settings route refuses them anyway.
 */
export type SupportPriorityLevel = 'P1' | 'P2' | 'P3';
export type SupportDueState = 'on_time' | 'due_soon' | 'late';

type ClockSettings = Pick<SupportSettingsRecord, 'timezone' | 'workingDays' | 'startMinute' | 'endMinute' | 'holidays'>;

const MINUTE_MS = 60_000;
/** A year of days is more than any budget needs; the walk stops there whatever the settings say. */
const MAX_DAYS = 370;
/** P1: four working hours. */
export const P1_BUDGET_MINUTES = 240;
/** "Due soon" when less than this share of the budget is left. */
export const DUE_SOON_SHARE = 0.25;

/** The working minutes a priority is promised: P1 = 4 working hours, P2 and P3 = one working day. */
export function budgetMinutes(priority: SupportPriorityLevel, settings: ClockSettings): number {
  const day = Math.max(0, settings.endMinute - settings.startMinute);
  return priority === 'P1' ? Math.min(P1_BUDGET_MINUTES, day || P1_BUDGET_MINUTES) : day || 8 * 60;
}

export function replyBy(openedAt: Date, priority: SupportPriorityLevel, settings: ClockSettings): Date {
  return addWorkingMinutes(openedAt, budgetMinutes(priority, settings), settings);
}

export function addWorkingMinutes(from: Date, minutes: number, settings: ClockSettings): Date {
  if (!hasWorkingTime(settings)) return new Date(from.getTime() + minutes * MINUTE_MS);
  let remaining = minutes;
  let day = localDateOf(from, settings.timezone);
  for (let i = 0; i < MAX_DAYS; i++, day = nextDate(day)) {
    const window = windowOf(day, settings);
    if (!window) continue;
    const start = Math.max(from.getTime(), window.start);
    if (start >= window.end) continue;
    const available = (window.end - start) / MINUTE_MS;
    if (remaining <= available) return new Date(start + remaining * MINUTE_MS);
    remaining -= available;
  }
  return new Date(from.getTime() + minutes * MINUTE_MS);
}

export function workingMinutesBetween(a: Date, b: Date, settings: ClockSettings): number {
  if (b.getTime() <= a.getTime()) return 0;
  if (!hasWorkingTime(settings)) return (b.getTime() - a.getTime()) / MINUTE_MS;
  let total = 0;
  let day = localDateOf(a, settings.timezone);
  const last = localDateOf(b, settings.timezone);
  for (let i = 0; i < MAX_DAYS && day <= last; i++, day = nextDate(day)) {
    const window = windowOf(day, settings);
    if (!window) continue;
    const start = Math.max(a.getTime(), window.start);
    const end = Math.min(b.getTime(), window.end);
    if (end > start) total += (end - start) / MINUTE_MS;
  }
  return Math.round(total);
}

/** Where an unanswered thread stands against its promise at `now`. */
export function dueStateOf(input: { replyBy: Date; priority: SupportPriorityLevel; now: Date }, settings: ClockSettings): SupportDueState {
  if (input.now.getTime() >= input.replyBy.getTime()) return 'late';
  const left = workingMinutesBetween(input.now, input.replyBy, settings);
  return left < budgetMinutes(input.priority, settings) * DUE_SOON_SHARE ? 'due_soon' : 'on_time';
}

function hasWorkingTime(settings: ClockSettings): boolean {
  return settings.endMinute > settings.startMinute && settings.workingDays.some((d) => d >= 0 && d <= 6);
}

/** The day's working window as instants, or null on a day off. */
function windowOf(day: string, settings: ClockSettings): { start: number; end: number } | null {
  if (!settings.workingDays.includes(weekdayOf(day)) || settings.holidays.includes(day)) return null;
  return { start: zonedInstant(day, settings.startMinute, settings.timezone), end: zonedInstant(day, settings.endMinute, settings.timezone) };
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    formatters.set(timeZone, f);
  }
  return f;
}

function partsOf(instant: number, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const out: Record<string, number> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(instant))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return { year: out.year!, month: out.month!, day: out.day!, hour: out.hour! % 24, minute: out.minute!, second: out.second! };
}

/** The zone's offset from UTC at `instant`, in ms (Jerusalem: +2 h in winter, +3 h in summer). */
function offsetAt(instant: number, timeZone: string): number {
  const p = partsOf(instant, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(instant / 1000) * 1000;
}

/** The instant of local `day` + `minute` in the zone (the offset re-checked once, for the DST day). */
export function zonedInstant(day: string, minute: number, timeZone: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, minute);
  const first = wall - offsetAt(wall, timeZone);
  const second = wall - offsetAt(first, timeZone);
  return second;
}

export function localDateOf(instant: Date, timeZone: string): string {
  const p = partsOf(instant.getTime(), timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** MUT-1374: the calendar day and the 24-hour "HH:MM" of an instant in the zone (what a mail names as a reply-by). */
export function localClockOf(instant: Date, timeZone: string): { day: { year: number; month: number; day: number }; time: string } {
  const p = partsOf(instant.getTime(), timeZone);
  return { day: { year: p.year, month: p.month, day: p.day }, time: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` };
}

/** 0 = Sunday … 6 = Saturday, of a local `YYYY-MM-DD`. */
export function weekdayOf(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function nextDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}
