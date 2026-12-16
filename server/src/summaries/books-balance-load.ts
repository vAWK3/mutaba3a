import { ISSUED_DOC_TYPES } from '../issuing/types.js';
import { listAll } from '../repositories/list-all.js';
import type { IssuedDocumentRecord, LedgerStore, PageCursor } from '../repositories/ports.js';
import { billsAsTaxDocument, booksBalance, type BooksBalanceBlock } from './books-balance.js';
import { vatSourcesOf } from './vat-load.js';
import { vatBlocks } from './vat-summary.js';

/**
 * MUT-2071: the sources `booksBalance` reads, through the stores' own guarded reads: the tax documents and transaction
 * invoices dated through `to`, the Owed the tax documents bill, the open bills issued through `to`, and the period's
 * VAT (`vatSourcesOf`, the VAT summary's own rows). Balances are the ledger as it stands now for entries dated through
 * `to`, as every summary reads it.
 */
export async function booksBalanceOf(store: LedgerStore, organizationId: string, from: string, to: string): Promise<BooksBalanceBlock[]> {
  const documentsOf = (docType: IssuedDocumentRecord['docType']) => listAll((cursor: PageCursor | null) => store.issuing.list(organizationId, { docType, to }, { limit: 200, cursor }));
  const [taxDocuments, requests, openBills, vat] = await Promise.all([
    Promise.all(ISSUED_DOC_TYPES.filter(billsAsTaxDocument).map(documentsOf)).then((pages) => pages.flat()),
    documentsOf('PAYMENT_REQUEST'),
    store.bills.openBills(organizationId),
    vatSourcesOf(store, organizationId, from, to),
  ]);
  const owedIds = [...new Set(taxDocuments.flatMap((d) => (d.receivableId ? [d.receivableId] : [])))];
  const [owed, facts] = await Promise.all([owedIds.length ? store.receivables.getByIds(organizationId, owedIds) : [], store.issuing.paymentRequestFacts(organizationId, requests.map((r) => r.id))]);
  return booksBalance({
    taxInvoicedOwed: owed.filter((r) => !r.deletedAt),
    requests: requests.flatMap((r) => {
      const f = facts.get(r.id);
      return f ? [{ currency: r.currency, grossMinor: r.grossMinor, facts: f }] : [];
    }),
    bills: openBills.filter((b) => b.issueDate <= to),
    vat: vatBlocks(vat.rows),
  });
}
