import type { LedgerStore } from '../repositories/ports.js';
import type { SearchedProfile, SearchMethod } from './access.js';
import { SEARCH_KINDS, type SearchBalance, type SearchHit, type SearchKind, type SearchTerm } from './global-search.js';

/** Rows of each group, and of one group asked for alone. */
export const SEARCH_GROUP_ITEMS = 5;
export const SEARCH_ONE_KIND_ITEMS = 25;

export interface FoundItem {
  hit: SearchHit;
  profile: SearchedProfile;
  /** A quote not sent yet. */
  draft: boolean;
  /** What a customer owes, or what is to pay a supplier, per currency; empty for the other kinds. */
  balances: SearchBalance[];
}

export interface FoundGroup {
  kind: SearchKind;
  items: FoundItem[];
  more: boolean;
}

/**
 * MUT-2546: the groups with something in them, in SEARCH_KINDS' order. Each kind is one read over every profile that
 * may be searched for it. `only`: that group alone, longer.
 */
export async function runSearch(store: LedgerStore, profiles: readonly SearchedProfile[], term: SearchTerm, only: SearchKind | null): Promise<FoundGroup[]> {
  const byId = new Map(profiles.map((p) => [p.organization.id, p]));
  const limit = only ? SEARCH_ONE_KIND_ITEMS : SEARCH_GROUP_ITEMS;
  const read = async (method: SearchMethod): Promise<SearchHit[]> => {
    const scopes = profiles.filter((p) => p.methods.has(method)).map((p) => p.scope(method));
    return scopes.length > 0 ? store.search[method](scopes, term, limit + 1) : [];
  };
  const groups = await Promise.all(
    (only ? [only] : SEARCH_KINDS).map(async (kind): Promise<FoundGroup> => {
      const [drafts, hits] = await Promise.all([kind === 'quotes' ? read('quoteDrafts') : [], read(kind)]);
      const all = [...drafts.map((hit) => ({ hit, draft: true })), ...hits.map((hit) => ({ hit, draft: false }))];
      const shown = all.slice(0, limit);
      const balances = await balancesOf(store, kind, shown.map((s) => s.hit), byId);
      return {
        kind,
        more: all.length > limit,
        items: shown.map(({ hit, draft }) => ({ hit, draft, profile: byId.get(hit.organizationId)!, balances: balances.filter((b) => b.id === hit.id) })),
      };
    }),
  );
  return groups.filter((g) => g.items.length > 0);
}

function balancesOf(store: LedgerStore, kind: SearchKind, hits: readonly SearchHit[], byId: ReadonlyMap<string, SearchedProfile>): Promise<SearchBalance[]> {
  if (hits.length === 0) return Promise.resolve([]);
  if (kind === 'customers') return store.search.owedBy(hits.map((h) => ({ organizationId: h.organizationId, id: h.id, asOf: byId.get(h.organizationId)!.today })));
  if (kind === 'suppliers') return store.search.toPayTo(hits);
  return Promise.resolve([]);
}
