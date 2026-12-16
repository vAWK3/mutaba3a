import { calendarDaysBetween } from './rules.js';
import { HOME_CARD_TYPES, HOME_NUDGE_TYPES, type HomeAnyCardType, type HomeCandidate, type HomeCard, type HomeUrgency } from './types.js';

/**
 * MUT-2043 (ADR-630): the business Home's Needs you order, pure. Urgency first (overdue → due → open → nudge); within
 * overdue the most days late first, within due the soonest first; ties by the fixed type order, then the subject's
 * name, then the card id (so the same facts always give the same list). At most MAX_PER_TYPE cards of a type and
 * MAX_CARDS in all; whatever is cut is counted in `overflow[type]` (the phone's "All" link). Nudges only when no
 * other card is waiting.
 */
export const MAX_PER_TYPE = 3;
export const MAX_CARDS = 8;

const URGENCY_ORDER: Record<HomeUrgency, number> = { overdue: 0, due: 1, open: 2, nudge: 3 };
const TYPE_ORDER = new Map<HomeAnyCardType, number>([...HOME_CARD_TYPES, ...HOME_NUDGE_TYPES].map((t, i) => [t, i]));

export interface RankedHome {
  cards: HomeCard[];
  /** Keyed by card type. */
  overflow: Record<string, number>;
}

function compare(today: string) {
  return (a: HomeCandidate, b: HomeCandidate): number => {
    const byUrgency = URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency];
    if (byUrgency !== 0) return byUrgency;
    if (a.urgency === 'overdue' || a.urgency === 'due') {
      // Overdue: the earlier due day is the more days late. Due: the earlier due day is the sooner. Both sort ascending.
      const byDay = calendarDaysBetween(today, a.dueOn ?? today) - calendarDaysBetween(today, b.dueOn ?? today);
      if (byDay !== 0) return byDay;
    }
    const byType = (TYPE_ORDER.get(a.type) ?? 99) - (TYPE_ORDER.get(b.type) ?? 99);
    if (byType !== 0) return byType;
    const byName = (a.subject?.name ?? '').localeCompare(b.subject?.name ?? '');
    if (byName !== 0) return byName;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  };
}

export function rankHome(candidates: readonly HomeCandidate[], today: string): RankedHome {
  const real = candidates.filter((c) => c.urgency !== 'nudge');
  const pool = real.length > 0 ? real : candidates.filter((c) => c.urgency === 'nudge');
  const sorted = [...pool].sort(compare(today));
  const perType = new Map<HomeAnyCardType, number>();
  const overflow: RankedHome['overflow'] = {};
  const kept: HomeCandidate[] = [];
  for (const c of sorted) {
    const seen = perType.get(c.type) ?? 0;
    perType.set(c.type, seen + 1);
    if (seen >= MAX_PER_TYPE || kept.length >= MAX_CARDS) overflow[c.type] = (overflow[c.type] ?? 0) + 1;
    else kept.push(c);
  }
  return { cards: kept.map((c, i) => ({ ...c, rank: i + 1 })), overflow };
}
