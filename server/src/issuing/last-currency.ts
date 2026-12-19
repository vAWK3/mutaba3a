import type { LedgerStore } from '../repositories/ports.js';

/** How many of the customer's newest documents are looked through for one that carries money. */
const LOOKED_AT = 10;

/**
 * MUT-1955 (S2, Basel's pick B+C): the currency of the customer's newest issued document that carries money (a delivery
 * note never counts: it is not a money document), or null when it has none. The issue drawer offers it as the document's
 * currency when it differs from the default; it never changes a document by itself. Derived from the issued documents,
 * so there is no column to keep.
 */
export async function lastCurrencyOf(store: LedgerStore, organizationId: string, customerId: string): Promise<string | null> {
  const page = await store.issuing.list(organizationId, { customerId, sort: 'date_desc' }, { limit: LOOKED_AT, cursor: null });
  return page.items.find((doc) => doc.docType !== 'DELIVERY_NOTE')?.currency ?? null;
}
