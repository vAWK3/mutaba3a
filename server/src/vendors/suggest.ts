/**
 * MUT-1029 (ADR-525): the vendor typeahead with the entry's moment and amount. One function over the store port, so
 * the API and signed-out local mode (the same route over the memory store) answer alike. The ranking itself is
 * `rankVendors` (MUT-1028); this reads the history, picks the order and attaches each vendor's suggested category and
 * usual amount.
 */

import { addDays, todayIn, type IsoDate } from '../dates.js';
import type { ExpenseCategoryRepository, VendorRecord, VendorRepository, VendorSuggestion } from '../repositories/ports.js';
import { DEFAULT_RANK_OPTIONS, rankVendors, vendorExtras, type RankContext, type RankRow, type UsualAmount } from './ranking.js';

/** ADR-525 §2: the most rows of history one ranking reads. */
export const RANK_HISTORY_CAP = 2000;
/** Typed search with context: how many matches are re-ordered by the context score before the page is cut. */
export const TYPED_CANDIDATES = 50;

/** What the client says about the entry. Absent altogether: today's behaviour (recent order, `ranking: 'recent'`). */
export interface SuggestContext {
  /** The entry's date; absent = today in the profile's timezone. */
  on?: IsoDate;
  amountMinor?: bigint;
  currency?: string;
}

export interface SuggestInput {
  q: string;
  limit: number;
  context: SuggestContext | null;
  timezone: string;
  now: Date;
}

export interface RankedVendorSuggestion extends VendorSuggestion {
  suggestedCategoryId: string | null;
  usualAmount: UsualAmount | null;
}

export interface VendorSuggestionResult {
  ranking: 'context' | 'recent';
  items: RankedVendorSuggestion[];
}

interface Stores {
  vendors: VendorRepository;
  expenseCategories: ExpenseCategoryRepository;
}

function rowsByVendor(rows: readonly RankRow[]): Map<string, RankRow[]> {
  const map = new Map<string, RankRow[]>();
  for (const row of rows) {
    const list = map.get(row.vendorId);
    if (list) list.push(row);
    else map.set(row.vendorId, [row]);
  }
  return map;
}

function plain(vendor: VendorRecord): VendorSuggestion {
  return { vendor, matchedName: vendor.canonicalName, score: 1, exact: false };
}

export async function suggestVendors(stores: Stores, organizationId: string, input: SuggestInput): Promise<VendorSuggestionResult> {
  const today = todayIn(input.timezone, input.now);
  const since = addDays(today, -DEFAULT_RANK_OPTIONS.windowDays);
  const live = new Set((await stores.expenseCategories.list(organizationId, { includeArchived: false })).map((c) => c.id));
  const typed = input.q.trim() !== '';
  const currency = input.context?.currency;
  const withExtras = (hits: readonly VendorSuggestion[], byVendor: ReadonlyMap<string, RankRow[]>): RankedVendorSuggestion[] =>
    hits.map((hit) => ({ ...hit, ...vendorExtras(hit.vendor, byVendor.get(hit.vendor.id) ?? [], currency, live) }));

  if (!input.context) {
    const hits = await stores.vendors.search(organizationId, input.q, input.limit);
    const rows = await stores.vendors.history(organizationId, { since, cap: RANK_HISTORY_CAP, vendorIds: hits.map((h) => h.vendor.id) });
    return { ranking: 'recent', items: withExtras(hits, rowsByVendor(rows)) };
  }

  const rankContext: RankContext = { entryDate: input.context.on ?? today, timezone: input.timezone, ...(input.context.amountMinor !== undefined ? { amountMinor: input.context.amountMinor } : {}), ...(currency !== undefined ? { currency } : {}) };
  const rows = await stores.vendors.history(organizationId, { since, cap: RANK_HISTORY_CAP });
  const byVendor = rowsByVendor(rows);
  const options = { liveCategoryIds: live };

  if (typed) {
    const hits = await stores.vendors.search(organizationId, input.q, Math.max(input.limit, TYPED_CANDIDATES));
    const ranked = rankVendors(rows, rankContext, input.now, hits.map((h) => h.vendor), options);
    if (ranked.ranking === 'recent') return { ranking: 'recent', items: withExtras(hits.slice(0, input.limit), byVendor) };
    // Matching first (exact, then name score, ADR-183 §5); the context score replaces lastUsedAt only as the tiebreak.
    const scoreOf = new Map(ranked.items.map((r) => [r.vendorId, r.score]));
    const score = (id: string) => scoreOf.get(id) ?? Number.NEGATIVE_INFINITY;
    const ordered = [...hits].sort(
      (a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || score(b.vendor.id) - score(a.vendor.id) || b.vendor.lastUsedAt.getTime() - a.vendor.lastUsedAt.getTime() || a.vendor.id.localeCompare(b.vendor.id),
    );
    return { ranking: 'context', items: withExtras(ordered.slice(0, input.limit), byVendor) };
  }

  const candidates = await stores.vendors.listByIds(organizationId, [...byVendor.keys()]);
  const ranked = rankVendors(rows, rankContext, input.now, candidates, options);
  const recent = await stores.vendors.search(organizationId, '', input.limit);
  if (ranked.ranking === 'recent') return { ranking: 'recent', items: withExtras(recent, byVendor) };
  const byId = new Map(candidates.map((v) => [v.id, v]));
  const top = ranked.items.slice(0, input.limit).map((r) => ({ ...plain(byId.get(r.vendorId)!), suggestedCategoryId: r.suggestedCategoryId, usualAmount: r.usualAmount }));
  // A vendor with no row in the window is not a candidate (ADR-525); the recent list fills what is left of the page.
  const shown = new Set(top.map((t) => t.vendor.id));
  const fill = withExtras(recent.filter((h) => !shown.has(h.vendor.id)), byVendor).slice(0, input.limit - top.length);
  return { ranking: 'context', items: [...top, ...fill] };
}
