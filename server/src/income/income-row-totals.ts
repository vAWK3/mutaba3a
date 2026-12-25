/**
 * MUT-2616 (ADR-789): the total row of the Income list, per currency (never summed across, ADR-004). It is built from the
 * list's own document filter and matched entries, over every page, so it cannot disagree with the rows under it. Each row
 * adds the figure it leads with: what is left while the list is narrowed to money to collect, else its amount less the
 * credit notes shown under it. An amount with a document and an Owed is one row already (`income-list.ts`).
 */
import type { IsoDate } from '../dates.js';
import { deriveStates } from '../issuing/derive-states.js';
import type { IssuedDocumentFilter, IssuedDocumentRecord, LedgerStore, PageCursor } from '../repositories/ports.js';
import type { IncomeRow } from './income-list.js';

export interface RowFigure {
  currency: string;
  minor: bigint;
}

type Store = Pick<LedgerStore, 'issuing' | 'receivables'>;

/** One figure per currency, in the currency codes' order; none for no rows. */
export function sumByCurrency(figures: readonly RowFigure[]): RowFigure[] {
  const sums = new Map<string, bigint>();
  for (const f of figures) sums.set(f.currency, (sums.get(f.currency) ?? 0n) + f.minor);
  return [...sums].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, minor]) => ({ currency, minor }));
}

export const entryFigures = (rows: readonly IncomeRow[], leftOnly: boolean): RowFigure[] => rows.map((r) => ({ currency: r.currency, minor: leftOnly ? r.leftMinor : r.amountMinor }));

/** Every document the filter keeps, read with the list's own query. */
export async function documentFigures(store: Store, organizationId: string, filter: IssuedDocumentFilter, options: { today: IsoDate; leftOnly: boolean }): Promise<RowFigure[]> {
  const figures: RowFigure[] = [];
  let cursor: PageCursor | null = null;
  do {
    const page: { items: IssuedDocumentRecord[]; nextCursor: PageCursor | null } = await store.issuing.list(organizationId, filter, { limit: 200, cursor });
    figures.push(...(await (options.leftOnly ? leftFigures(store, organizationId, page.items, options.today, filter.customerId) : amountFigures(store, organizationId, page.items))));
    cursor = page.nextCursor;
  } while (cursor);
  return figures;
}

async function leftFigures(store: Store, organizationId: string, documents: readonly IssuedDocumentRecord[], today: IsoDate, customerId: string | undefined): Promise<RowFigure[]> {
  const derived = await deriveStates(store, organizationId, documents, today, customerId);
  return derived.map(({ document, state }) => ({ currency: document.currency, minor: state.outstandingMinor ?? 0n }));
}

async function amountFigures(store: Store, organizationId: string, documents: readonly IssuedDocumentRecord[]): Promise<RowFigure[]> {
  // A delivery note without prices says no amount, so it gives its currency no total.
  const priced = documents.filter((d) => d.docType !== 'DELIVERY_NOTE' || d.grossMinor !== 0n);
  if (priced.length === 0) return [];
  const ids = priced.map((d) => d.id);
  const [linked, cancelled] = await Promise.all([
    store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: ids }),
    store.issuing.cancellationsOf(organizationId, priced.filter((d) => d.docType === 'DELIVERY_NOTE').map((d) => d.id)),
  ]);
  const credited = new Map<string, bigint>();
  for (const d of linked) if (d.docType === 'CREDIT_NOTE' && d.originalId) credited.set(d.originalId, (credited.get(d.originalId) ?? 0n) + d.grossMinor);
  return priced.map((d) => ({ currency: d.currency, minor: cancelled.has(d.id) ? 0n : d.grossMinor - (credited.get(d.id) ?? 0n) }));
}
