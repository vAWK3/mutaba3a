import { dateRowIndexes, readDate } from './dates.js';
import type { Reading } from './fields.js';
import { DUE, hasKeyword, keywords, PHONE, VALIDITY } from './keywords.js';
import { confOf } from './rows.js';
import type { Row } from './types.js';

/**
 * MUT-1059 (D13): the time a till receipt prints beside its date, as HH:MM (24h). A clock token on the printed date's
 * row or the row right under it, never anywhere else: a duration, an opening-hours line, a validity time or a phone
 * row is not the receipt's time. 24h (`14:32`, `14:32:07`) and 12h with a marker (`2:32 PM`, `02:32 م`, `2:32 אחה"צ`).
 * Never invented: a receipt that prints only a date reads no time, and two different times on the date's rows read none.
 * Pure.
 */

const TIME_LABEL = keywords('שעה', 'الساعة', 'الوقت', 'وقت', 'time');
/** Opening hours, durations and stays: their clock tokens are spans, not moments. */
const SPAN = keywords(
  'שעות פעילות', 'שעות פתיחה', 'פתוח', 'סגור', 'משך', 'משך זמן', 'זמן שהייה', 'שהייה', 'חניה',
  'ساعات العمل', 'ساعات الدوام', 'مفتوح', 'مغلق', 'مدة', 'مدة الوقوف',
  'opening hours', 'open', 'hours', 'closed', 'duration', 'elapsed', 'parked', 'stay', 'until', 'from', 'to',
);

const MARKER = String.raw`(?:[ap]\.?m\.?|ص|م|صباحا|مساء|לפנה"צ|אחה"צ|בבוקר|בערב)`;
const CLOCK = new RegExp(String.raw`(?<![\d:.,\-/])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])(?:\s*(${MARKER})(?![\p{L}]))?`, 'gu');
const RANGE = new RegExp(String.raw`(?<![\d:.])\d{1,2}:\d{2}(?::\d{2})?\s*(?:[-–—]|עד|الى|to)\s*\d{1,2}:\d{2}`, 'u');
const PM = /^(?:p|م|مساء|אחה"צ|בערב)/u;
const RULE_LABELLED = 0.9;
const RULE_BESIDE_DATE = 0.8;
const RULE_UNDER_DATE = 0.7;

/** `14:32` for a clock token and its marker; null when the hour does not fit the marker (`14:32 AM`, `0:30 PM`). */
function toHhMm(hour: number, minute: string, marker: string | undefined): string | null {
  let h = hour;
  if (marker) {
    if (h < 1 || h > 12) return h >= 13 && PM.test(marker) ? `${String(h).padStart(2, '0')}:${minute}` : null;
    const pm = PM.test(marker);
    h = h % 12 + (pm ? 12 : 0);
  }
  return `${String(h).padStart(2, '0')}:${minute}`;
}

type Found = Reading<string>;

function timesOn(row: Row, rule: number): Found[] {
  const text = row.folded;
  if ([SPAN, VALIDITY, DUE, PHONE].some((set) => hasKeyword(text, set)) || RANGE.test(text)) return [];
  const labelled = hasKeyword(text, TIME_LABEL);
  return [...text.matchAll(CLOCK)].flatMap((m): Found[] => {
    const value = toHhMm(Number(m[1]), m[2]!, m[3]);
    if (!value) return [];
    return [{ value, rule: labelled ? RULE_LABELLED : rule, conf: confOf(row, (part) => part.folded.includes(m[0].trim())) }];
  });
}

/** The time printed beside the receipt's date `iso`; null when none, or when the date's rows print different times. */
export function readTime(rows: readonly Row[], iso: string): Found | null {
  const found: Found[] = [];
  for (const index of dateRowIndexes(rows, iso)) {
    const own = rows[index]!;
    found.push(...timesOn(own, RULE_BESIDE_DATE));
    const below = rows[index + 1];
    // A row under the date that prints another date carries that date's time, not this one's.
    const otherDate = below ? readDate([below]) : null;
    if (below && !(otherDate && otherDate.iso !== iso)) found.push(...timesOn(below, RULE_UNDER_DATE));
  }
  if (new Set(found.map((f) => f.value)).size !== 1) return null;
  return found.reduce((best, f) => (f.rule * f.conf > best.rule * best.conf ? f : best));
}
