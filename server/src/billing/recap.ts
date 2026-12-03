/**
 * MUT-1103 (epic MUT-1101, ADR-388, plan T11/T12): the pilot recap. Pure: what a tester did in their pilot, counted
 * once, and an honest estimate of the time it saved. The store counts (`pilotRecapCounts`), `recap-read.ts` gathers,
 * GET /v1/billing (PILOT_END on) returns it for the portal (MUT-1106), the phone (MUT-1107), the mails (MUT-1104)
 * and the operator's list (MUT-1108).
 *
 * The estimate (ADR-388): minutesSaved = floor( Σ over the eleven rows of count × savedSeconds / 60 ), where the
 * counts are records created on the person's profiles during the pilot and savedSeconds comes from
 * manual-minutes.json, Basel's estimate of the manual work each action replaces. No uplift, no rework discount, no
 * currency value; rounded down. Clients say "about N hours" (whole hours from 60 minutes up) or minutes.
 */
import { monthPlus, usageMonthOf } from '../usage/month.js';
import { MANUAL_MINUTES, RECAP_ROW_KEYS, type ManualMinutes, type RecapRowKey } from './manual-minutes.js';
import { pilotEndedOf, pilotOf, type PilotFacts } from './pilot.js';
import type { PlanLimits } from './plans.js';

export { RECAP_ROW_KEYS, type RecapRowKey };

/** How many of each thing, per row; what the store counts. Every key is present, zero when there is none. */
export type RecapCounts = Readonly<Record<RecapRowKey, number>>;

export const NO_RECAP_COUNTS: RecapCounts = Object.freeze(Object.fromEntries(RECAP_ROW_KEYS.map((k) => [k, 0])) as Record<RecapRowKey, number>);

export interface RecapRow {
  key: RecapRowKey;
  count: number;
  /** The estimate behind the row, so a client can show its basis: seconds saved each time. */
  savedSeconds: number;
}

export type StarterDropKey = 'businesses' | 'partners' | 'documents' | 'scans' | 'ai_reads' | 'allocation_api';

/** Something the tester used beyond what Starter allows: `used` is the most they used (in a month, or at once). */
export interface StarterDrop {
  key: StarterDropKey;
  used: number;
  starterCap: number;
}

export interface PilotRecap {
  from: Date;
  to: Date;
  /** Rows 1, 5, 6, 8, 9: receipts filed, documents issued, entries logged, payments matched, conversions. */
  transactions: number;
  /** Rows 3 and 4: allocation numbers MTB3A requested, and supplier numbers read from receipts. */
  allocationNumbers: number;
  /** Whole minutes, rounded down; 0 when the pilot did nothing countable. */
  minutesSaved: number;
  rows: RecapRow[];
  starterDrops: StarterDrop[];
}

/** The pilot the recap covers: from the person's first pilot grant to now (running) or to its end (ended). */
export interface PilotWindow {
  cohort: string;
  from: Date;
  to: Date;
}

/**
 * The window of the person's own pilot, or null: a running pilot (to = now), or one that ended in the last 30 days
 * (to = its end, a revoke included). Only the pilot period counts: nothing after the end, grace days included. The
 * same facts GET /v1/billing uses, so the recap is there exactly when `pilot` or `pilotEnded` is.
 */
export function pilotWindowOf(facts: PilotFacts, now: Date): PilotWindow | null {
  const running = pilotOf(facts, now);
  if (running) return { cohort: running.cohort, from: running.startedAt, to: now };
  const ended = pilotEndedOf(facts, now);
  if (!ended) return null;
  const starts = facts.grants.filter((g) => g.userId === facts.userId && g.tier !== 'ACCOUNTANT' && g.cohort !== null).map((g) => g.createdAt.getTime());
  // `to` never before `from` (a grant revoked in the minute it was made counts nothing).
  const from = new Date(Math.min(...starts));
  return { cohort: ended.cohort, from, to: ended.endedAt < from ? from : ended.endedAt };
}

/** The recap's numbers from the counts and the minutes table. */
export function recapOf(counts: RecapCounts, window: Pick<PilotWindow, 'from' | 'to'>, starterDrops: StarterDrop[], minutes: ManualMinutes = MANUAL_MINUTES): PilotRecap {
  const rows = RECAP_ROW_KEYS.map((key): RecapRow => ({ key, count: Math.max(0, Math.trunc(counts[key] ?? 0)), savedSeconds: minutes[key].savedSeconds }));
  const count = (key: RecapRowKey) => rows.find((r) => r.key === key)!.count;
  const seconds = rows.reduce((sum, r) => sum + r.count * r.savedSeconds, 0);
  return {
    from: window.from,
    to: window.to,
    transactions: count('receipts') + count('documents') + count('entries') + count('payment_matches') + count('conversions'),
    allocationNumbers: count('allocation_api') + count('supplier_allocation'),
    minutesSaved: Math.floor(seconds / 60),
    rows,
    starterDrops,
  };
}

/** The Asia/Jerusalem usage months a window touches, oldest first. */
export function recapMonths(from: Date, to: Date): string[] {
  const first = usageMonthOf(from);
  const last = usageMonthOf(to);
  const months: string[] = [];
  for (let month = first; month <= last && months.length < 24; month = monthPlus(month, 1)) months.push(month);
  return months;
}

export interface StarterDropInput {
  /** The monthly meters of each month in the window (the payer's counters). */
  months: ReadonlyArray<{ documents: number; scans: number; aiReads: number }>;
  /** Business profiles the person owns, and the other people who co-own them. */
  businesses: number;
  partners: number;
  /** Row 3's count: allocation numbers MTB3A requested from the Tax Authority. */
  allocationApi: number;
  /** Starter's limits as the plan-limits store holds them now, and whether Starter includes the Tax Authority connection. */
  starter: Readonly<PlanLimits>;
  starterTaxAuthority: boolean;
}

/**
 * What Starter would drop for this person: only what they used beyond Starter's limit, in order. Monthly meters use the
 * busiest month of the window; businesses and partners are what they have. Nothing used, nothing listed.
 */
export function starterDropsOf(input: StarterDropInput): StarterDrop[] {
  const busiest = (pick: (m: StarterDropInput['months'][number]) => number) => input.months.reduce((max, m) => Math.max(max, pick(m)), 0);
  const candidates: StarterDrop[] = [
    { key: 'businesses', used: input.businesses, starterCap: input.starter.businesses },
    { key: 'partners', used: input.partners, starterCap: input.starter.partners },
    { key: 'documents', used: busiest((m) => m.documents), starterCap: input.starter.documentsPerMonth },
    { key: 'scans', used: busiest((m) => m.scans), starterCap: input.starter.scansPerMonth },
    { key: 'ai_reads', used: busiest((m) => m.aiReads), starterCap: input.starter.aiReadsPerMonth },
    { key: 'allocation_api', used: input.starterTaxAuthority ? 0 : input.allocationApi, starterCap: 0 },
  ];
  return candidates.filter((c) => c.used > c.starterCap);
}

/** The recap as GET /v1/billing returns it. */
export function recapView(recap: PilotRecap) {
  return {
    from: recap.from.toISOString(),
    to: recap.to.toISOString(),
    transactions: recap.transactions,
    allocationNumbers: recap.allocationNumbers,
    minutesSaved: recap.minutesSaved,
    rows: recap.rows,
    starterDrops: recap.starterDrops,
  };
}
