import type { Schemas } from '../../../api/client';
import type { Waiting, WaitingItem, WaitingSource } from '../../../data/waitingQueries';
import { isZeroDecimal } from '../../../format/DecimalAmount';
import type { FigureSlot } from '../business/FiguresReveal';
import { OWN_PART, doorOf, filterKeyOf, type Door } from '../../waiting/waitingRules';

/** MUT-2455: the pure part of You's Home. */
export const HOME_ROWS = 4;

export interface HomeRow {
  source: WaitingSource;
  item: WaitingItem;
  door: Door;
}

const page = (profileId: string, search: Record<string, string>): Door => ({ at: 'page', to: `/p/${profileId}/waiting`, search });

/** The first rows of Waiting for you in its own order. Each leads where the page would: to its own page, or to Waiting for you with it open. */
export function homeRows(data: Waiting, profileId: string): HomeRow[] {
  return data.groups
    .flatMap((group) => group.items.map((item) => ({ source: group.source, item, filter: filterKeyOf(group.filter) })))
    .slice(0, HOME_ROWS)
    .map(({ source, item, filter }) => {
      if (OWN_PART.has(source)) return { source, item, door: page(profileId, { filter, ...(source === 'review' || source === 'expense_approval' ? { item: item.id.replace(/^review:/, '') } : {}) }) };
      const door = doorOf(source, item, profileId);
      if (door.at === 'page') return { source, item, door };
      return { source, item, door: door.at === 'here' ? page(profileId, { item: item.id }) : { at: 'page', to: `/p/${profileId}`, search: door.search } };
    });
}

type SoFar = Schemas['SavingsMonthSoFar'];
export type MonthFigure = 'cameIn' | 'spent' | 'setAside' | 'left';
const FIGURES: readonly MonthFigure[] = ['cameIn', 'spent', 'setAside', 'left'];

/** Each figure lists its currencies, never added together; one with nothing in it is a zero in You's own currency, the first row. */
export function monthSlots(soFar: readonly SoFar[] | null, label: (key: MonthFigure) => string): FigureSlot[] {
  return FIGURES.map((key) => {
    const lines = soFar?.filter((row) => !isZeroDecimal(row[key])).map((row) => ({ currency: row.currency, value: row[key] })) ?? null;
    const zero = soFar?.[0] && { currency: soFar[0].currency, value: '0' };
    return { label: label(key), lines: lines?.length === 0 && zero ? [zero] : lines };
  });
}
