import type { IssuedDocumentFilter, IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import type { IssuedStateFilter } from './document-states.js';

/**
 * MUT-1636: the documents list's filter as a bulk send or a zip takes it in place of ids (and MUT-1640's runner will):
 * the same keys as the list's query, resolved through the same store `list` and `counts`.
 */
export interface IssuedSelectionFilter {
  state?: IssuedStateFilter | undefined;
  notSent?: boolean | undefined;
  q?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  docType?: IssuedDocumentFilter['docType'] | undefined;
  customerId?: string | undefined;
  currency?: string | undefined;
}

export interface ResolvedSelection {
  /** At most `max` documents, newest first. */
  documents: IssuedDocumentRecord[];
  /** More matched than `max`. */
  capped: boolean;
  /** How many match in all (read only when capped). */
  count: number;
}

export async function resolveIssuedFilter(store: LedgerStore, organization: Organization, filter: IssuedSelectionFilter, today: string, max: number): Promise<ResolvedSelection> {
  const base: IssuedDocumentFilter = {
    ...(filter.q ? { q: filter.q } : {}),
    ...(filter.docType ? { docType: filter.docType } : {}),
    ...(filter.customerId ? { customerId: filter.customerId } : {}),
    ...(filter.currency ? { currency: filter.currency } : {}),
    ...(filter.from ? { from: filter.from } : {}),
    ...(filter.to ? { to: filter.to } : {}),
  };
  const status = filter.state || filter.notSent ? { today, ...(filter.state ? { state: filter.state } : {}), ...(filter.notSent ? { notSent: true } : {}) } : null;
  const page = await store.issuing.list(organization.id, { ...base, ...(status ? { status } : {}), sort: 'date_desc' }, { limit: max + 1, cursor: null });
  const capped = page.items.length > max;
  if (!capped) return { documents: page.items, capped, count: page.items.length };
  const counts = await store.issuing.counts(organization.id, base, { today, notSent: filter.notSent === true, withNotSent: true });
  return { documents: page.items.slice(0, max), capped, count: counts[filter.state ?? 'all'] };
}
