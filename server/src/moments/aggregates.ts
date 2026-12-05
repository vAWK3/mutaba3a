import type { MomentAggregateRecord } from '../repositories/ports.js';
import type { MomentEntry } from './catalog.js';
import { goalRuleOf } from './goals.js';

/**
 * MUT-1232 (ADR-444): the operator's numbers per moment from the ledger's one GROUP BY (`aggregatesSince`). A rate over
 * fewer than MIN_PEOPLE people is null: three people are not a rate, and the view says so rather than show 33%.
 */
export const MIN_PEOPLE = 5;

export interface MomentStats {
  shown: number;
  people: number;
  answered: Record<string, number>;
  goalPeople: number;
  goalRate: number | null;
  holdoutPeople: number;
  holdoutGoalPeople: number;
  holdoutGoalRate: number | null;
}

export type StatsWindow = '30' | '90';

const rate = (part: number, whole: number): number | null => (whole >= MIN_PEOPLE ? Math.round((part / whole) * 1000) / 1000 : null);

export function momentStats(entry: MomentEntry, rows: readonly MomentAggregateRecord[], window: StatsWindow): MomentStats {
  const mine = rows.filter((r) => r.momentId === entry.id);
  const events = (r: MomentAggregateRecord) => (window === '30' ? r.events30 : r.events90);
  const people = (r: MomentAggregateRecord) => (window === '30' ? r.people30 : r.people90);
  // A push moment's exposure is `sent`; every other moment's is `shown`.
  const exposure = entry.surfaces.includes('push') ? 'sent' : 'shown';
  const exposed = mine.filter((r) => r.kind === exposure);
  const answered: Record<string, number> = {};
  for (const r of mine) if (r.kind === 'answered' && events(r) > 0) answered[r.answer ?? 'none'] = (answered[r.answer ?? 'none'] ?? 0) + events(r);
  const sumPeople = (kind: string, tag: string) => mine.filter((r) => r.kind === kind && r.tag === tag).reduce((a, r) => a + people(r), 0);
  const cohort = Math.max(0, ...exposed.map(people));
  const goalPeople = sumPeople('goal', 'shown');
  const holdoutPeople = sumPeople('suppressed', 'holdout');
  const holdoutGoalPeople = sumPeople('goal', 'holdout');
  const comparable = goalRuleOf(entry)?.comparable === true;
  return {
    shown: exposed.reduce((a, r) => a + events(r), 0),
    people: cohort,
    answered,
    goalPeople,
    goalRate: rate(goalPeople, cohort),
    holdoutPeople,
    holdoutGoalPeople,
    holdoutGoalRate: comparable ? rate(holdoutGoalPeople, holdoutPeople) : null,
  };
}
