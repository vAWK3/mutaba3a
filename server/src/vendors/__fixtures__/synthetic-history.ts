/**
 * MUT-1028: a seeded generator of realistic expense rhythms for the ranking replay (no real data, no dependency).
 * Same seed, same profiles. Israeli week: work days Sunday to Thursday, supermarket on Friday.
 */

import type { RankRow } from '../ranking.js';

export const SYNTHETIC_TIMEZONE = 'Asia/Jerusalem';
/** The last day of every generated history. */
export const SYNTHETIC_END = '2026-12-01';
const SPAN_DAYS = 200;
const MS_PER_DAY = 86_400_000;

export interface SyntheticProfile {
  timezone: string;
  /** Oldest first by createdAt. */
  rows: RankRow[];
}

/** mulberry32: small, fast, seedable. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;

const between = (rand: Rand, lo: number, hi: number) => lo + rand() * (hi - lo);
const intBetween = (rand: Rand, lo: number, hi: number) => Math.floor(between(rand, lo, hi + 1));
const pick = <T>(rand: Rand, list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;

function addDays(date: string, days: number): string {
  const d = new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY);
  return d.toISOString().slice(0, 10);
}

const zoneParts = new Intl.DateTimeFormat('en-CA', { timeZone: SYNTHETIC_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** The instant at which the clock in the synthetic zone reads `date` `hour`:`minute` (DST-aware). */
export function zonedInstant(date: string, hour: number, minute: number): Date {
  const wanted = Date.parse(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  let guess = wanted;
  for (let i = 0; i < 2; i++) {
    const parts = zoneParts.formatToParts(new Date(guess));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
    guess += wanted - shown;
  }
  return new Date(guess);
}

interface Spec {
  vendorId: string;
  categoryId: string;
  currency: string;
  /** Whether the day gets an expense, and its hour and amount in major units. */
  day: (date: string, weekday: number, dayOfMonth: number, rand: Rand) => { hour: number; amount: number } | null;
}

function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function specs(rand: Rand): Spec[] {
  const officeDays = pick(rand, [[1, 3], [0, 2], [2, 4]] as const);
  const fuelDay = pick(rand, [3, 4, 5] as const);
  const cafeHour = intBetween(rand, 7, 9);
  const all: Spec[] = [
    { vendorId: 'cafe', categoryId: 'cat-food', currency: 'ILS', day: (_d, wd, _dom, r) => (wd <= 4 && r() < 0.8 ? { hour: cafeHour, amount: between(r, 12, 16) } : null) },
    { vendorId: 'parking', categoryId: 'cat-transport', currency: 'ILS', day: (_d, wd, _dom, r) => ((officeDays as readonly number[]).includes(wd) && r() < 0.85 ? { hour: intBetween(r, 9, 10), amount: 22 } : null) },
    { vendorId: 'fuel', categoryId: 'cat-transport', currency: 'ILS', day: (_d, wd, _dom, r) => (wd === fuelDay && r() < 0.9 ? { hour: intBetween(r, 17, 19), amount: between(r, 250, 320) } : null) },
    { vendorId: 'internet', categoryId: 'cat-bills', currency: 'ILS', day: (_d, _wd, dom) => (dom === 5 ? { hour: 10, amount: 99 } : null) },
    { vendorId: 'saas', categoryId: 'cat-software', currency: 'USD', day: (_d, _wd, dom) => (dom === 12 ? { hour: 11, amount: 20 } : null) },
    { vendorId: 'supermarket', categoryId: 'cat-food', currency: 'ILS', day: (_d, wd, _dom, r) => (wd === 5 && r() < 0.8 ? { hour: intBetween(r, 11, 14), amount: 80 + (r() ** 2) * 520 } : wd === 2 && r() < 0.15 ? { hour: intBetween(r, 17, 19), amount: between(r, 40, 200) } : null) },
  ];
  // Every profile has the café and the supermarket; the rest vary.
  return all.filter((s, i) => i < 1 || s.vendorId === 'supermarket' || rand() < 0.75);
}

/** One profile: the archetypes it has, 15% one-off noise, and a typo twin of the café used twice. */
function profile(rand: Rand): SyntheticProfile {
  const rows: RankRow[] = [];
  const chosen = specs(rand);
  const typoDays = new Set([intBetween(rand, 20, 90), intBetween(rand, 100, 190)]);
  let oneOff = 0;
  for (let i = 0; i < SPAN_DAYS; i++) {
    const date = addDays(SYNTHETIC_END, i - SPAN_DAYS + 1);
    const weekday = weekdayOf(date);
    const dom = Number(date.slice(8, 10));
    const events: Array<{ vendorId: string; categoryId: string | null; currency: string; hour: number; amount: number }> = [];
    for (const spec of chosen) {
      const hit = spec.day(date, weekday, dom, rand);
      if (hit) events.push({ vendorId: spec.vendorId, categoryId: rand() < 0.1 ? 'cat-other' : spec.categoryId, currency: spec.currency, ...hit });
    }
    if (typoDays.has(i) && weekday <= 4) events.push({ vendorId: 'cafe-typo', categoryId: 'cat-food', currency: 'ILS', hour: 8, amount: between(rand, 12, 16) });
    if (rand() < 0.15) events.push({ vendorId: `one-off-${oneOff++}`, categoryId: pick(rand, ['cat-food', 'cat-shopping', 'cat-other', null] as const), currency: 'ILS', hour: intBetween(rand, 9, 21), amount: between(rand, 20, 400) });
    for (const e of events) {
      const minute = intBetween(rand, 0, 59);
      const sameDay = rand() < 0.8;
      const createdAt = sameDay ? zonedInstant(date, Math.min(23, e.hour), Math.min(59, minute + 2)) : zonedInstant(addDays(date, 1), intBetween(rand, 18, 22), minute);
      rows.push({
        vendorId: e.vendorId,
        occurredOn: date,
        occurredTime: rand() < 0.3 ? `${String(e.hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : null,
        createdAt,
        amountMinor: BigInt(Math.round(e.amount * 100)),
        currency: e.currency,
        categoryId: e.categoryId,
      });
    }
  }
  rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.vendorId < b.vendorId ? -1 : 1));
  return { timezone: SYNTHETIC_TIMEZONE, rows };
}

/** `count` reproducible profiles; profile i draws from its own stream so adding profiles never changes earlier ones. */
export function syntheticProfiles(seed: number, count: number): SyntheticProfile[] {
  return Array.from({ length: count }, (_, i) => profile(seededRandom(seed * 1000 + i + 1)));
}
