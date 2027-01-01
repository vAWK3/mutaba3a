import { suggest, type RowResult, type SuggestContext } from './suggest.js';
import type { StatementReading, StatementTransaction } from './types.js';

/**
 * Money out that is already in another of the person's profiles (MUT-1391, and since MUT-2768 an uploaded statement's
 * rows too). Pure: the caller hands in each profile's candidates. Only expenses are matched, never a waiting receipt.
 */
export const inBooks = (r: RowResult): boolean => (r.suggestion.choice === 'LINK' && r.suggestion.link?.kind === 'expense') || r.suggestion.reason === 'dup';

export interface ElsewhereProfile {
  id: string;
  context: SuggestContext;
}

export interface FoundElsewhere {
  profileId: string;
  result: RowResult;
}

const expensesOnly = (c: SuggestContext): SuggestContext => ({ ...c, candidates: c.candidates.filter((x) => x.kind !== 'receipt') });
const only = (reading: StatementReading, rows: StatementTransaction[]): StatementReading => ({ ...reading, transactions: rows, undecided: [] });

/** An agent's lines (MUT-1391): the first profile that holds the purchase takes the row. `home` is where each is now. */
export function firstElsewhere(reading: StatementReading, rows: readonly StatementTransaction[], profiles: readonly ElsewhereProfile[], home: ReadonlyMap<string, string | null>): Map<string, FoundElsewhere> {
  const found = new Map<string, FoundElsewhere>();
  for (const profile of profiles) {
    const open = rows.filter((t) => !found.has(t.rowKey) && home.get(t.rowKey) !== profile.id);
    if (open.length === 0) continue;
    for (const result of suggest(only(reading, open), expensesOnly(profile.context)).transactions) {
      if (inBooks(result)) found.set(result.rowKey, { profileId: profile.id, result });
    }
  }
  return found;
}

/**
 * MUT-2768: an uploaded statement's rows. The match must be the same vendor (or the row's own key taken before), in one
 * other profile only: found in two, nothing is chosen for the person. One expense is one row's.
 */
export function onlyElsewhere(reading: StatementReading, rows: readonly StatementTransaction[], profiles: readonly ElsewhereProfile[], sameVendor: (row: StatementTransaction, vendor: string | null) => boolean): Map<string, FoundElsewhere> {
  const hits = new Map<string, FoundElsewhere[]>();
  for (const profile of profiles) {
    const taken = new Set<string>();
    const context = expensesOnly(profile.context);
    for (const row of rows) {
      const [result] = suggest(only(reading, [row]), { ...context, candidates: context.candidates.filter((c) => !taken.has(c.id)) }).transactions;
      if (!result || !inBooks(result)) continue;
      if (result.suggestion.reason !== 'dup') {
        const match = result.matches.find((m) => sameVendor(row, m.vendor) || m.sameNumber);
        if (!match) continue;
        taken.add(match.id);
        result.suggestion = { ...result.suggestion, link: { kind: 'expense', id: match.id } };
      }
      hits.set(row.rowKey, [...(hits.get(row.rowKey) ?? []), { profileId: profile.id, result }]);
    }
  }
  return new Map([...hits].flatMap(([rowKey, all]) => (all.length === 1 ? [[rowKey, all[0]!] as const] : [])));
}
