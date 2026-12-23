import { calendarDaysBetween } from './rules.js';
import { HOME_CARD_TYPES, HOME_NUDGE_TYPES, type HomeAnyCardType, type HomeCandidate, type HomeCard, type HomeUrgency } from './types.js';

/**
 * MUT-2043 (ADR-630), re-ordered by MUT-2405: the business Home's Needs you order, pure. An overdue tax filing first,
 * then the other deadlines (overdue, then due), then the late clients (most days late first), then what is only open,
 * then nudges. Within a group the earlier due day first; ties by the fixed type order, then the subject's name, then the
 * card id (so the same facts always give the same list).
 *
 * At most MAX_PER_TYPE cards of a type and MAX_CARDS in all, whatever is cut counted in `overflow[type]`, except the late
 * clients (`overdue_owed`): every one is listed (each is reachable and reminded from "All") and takes no slot from the
 * rest. A customer already on a collection card has no `overdue_owed` card beside it (listed once). Nudges only when no
 * other card is waiting.
 */
export const MAX_PER_TYPE = 3;
export const MAX_CARDS = 8;

const URGENCY_ORDER: Record<HomeUrgency, number> = { overdue: 0, due: 1, open: 2, nudge: 3 };
const TYPE_ORDER = new Map<HomeAnyCardType, number>([...HOME_CARD_TYPES, ...HOME_NUDGE_TYPES].map((t, i) => [t, i]));
const CLIENT_TYPES: ReadonlySet<HomeAnyCardType> = new Set(['overdue_owed', 'collection_steps_due']);

export interface RankedHome {
  cards: HomeCard[];
  /** Keyed by card type. */
  overflow: Record<string, number>;
}

/** 0 overdue tax filing, 1 other deadlines, 2 late clients, 3 open, 4 nudge. */
function groupOf(c: HomeCandidate): number {
  if (c.urgency === 'open') return 3;
  if (c.urgency === 'nudge') return 4;
  if (c.type === 'vat_period_due' && c.urgency === 'overdue') return 0;
  return CLIENT_TYPES.has(c.type) ? 2 : 1;
}

function compare(today: string) {
  return (a: HomeCandidate, b: HomeCandidate): number => {
    const byGroup = groupOf(a) - groupOf(b);
    if (byGroup !== 0) return byGroup;
    // Late clients go by days alone; a step due today sorts after every late one.
    const byUrgency = CLIENT_TYPES.has(a.type) ? 0 : URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency];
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

/** The customers a collection card already names: their late card would list them twice. */
function onCollectionCards(candidates: readonly HomeCandidate[]): ReadonlySet<string> {
  return new Set(
    candidates.flatMap((c) => (c.type === 'collection_steps_due' ? (c.items ?? []).map((i) => i.customerId) : c.type === 'collection_case_ready' && c.subject?.id ? [c.subject.id] : [])),
  );
}

export function rankHome(candidates: readonly HomeCandidate[], today: string): RankedHome {
  const listed = onCollectionCards(candidates);
  const real = candidates.filter((c) => c.urgency !== 'nudge' && !(c.type === 'overdue_owed' && c.subject?.id && listed.has(c.subject.id)));
  const pool = real.length > 0 ? real : candidates.filter((c) => c.urgency === 'nudge');
  const sorted = [...pool].sort(compare(today));
  const perType = new Map<HomeAnyCardType, number>();
  const overflow: RankedHome['overflow'] = {};
  const kept: HomeCandidate[] = [];
  let capped = 0;
  for (const c of sorted) {
    if (c.type === 'overdue_owed') {
      kept.push(c);
      continue;
    }
    const seen = perType.get(c.type) ?? 0;
    perType.set(c.type, seen + 1);
    if (seen >= MAX_PER_TYPE || capped >= MAX_CARDS) overflow[c.type] = (overflow[c.type] ?? 0) + 1;
    else {
      kept.push(c);
      capped++;
    }
  }
  return { cards: kept.map((c, i) => ({ ...c, rank: i + 1 })), overflow };
}
