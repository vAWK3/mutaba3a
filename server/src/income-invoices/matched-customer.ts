import type { JurisdictionPack } from '../jurisdictions/index.js';
import type { IncomeInvoiceApprovalClients, IncomeInvoiceRecord, LedgerStore } from '../repositories/ports.js';
import { effectiveFieldsOf } from './fields.js';
import { clientByName } from './match.js';

/** MUT-509: the client an item would be approved under with no client given; null when approve would create one. */
export type MatchedCustomer = { id: string; name: string } | null;

/** What an item's approval looks a client up by: the billed-to registration number (normalized) and name. */
interface ClientAsk {
  taxId: string | null;
  name: string;
}

/**
 * Approval's ask (approve.ts `clientFor`, no client in the request): only a To-review item that is not a supplier's
 * bill, and only with a billed-to name or a registration number. A number that isn't one finds nothing, as there.
 */
function askOf(record: IncomeInvoiceRecord, pack: JurisdictionPack): ClientAsk | null {
  if (record.status !== 'TO_REVIEW' || record.billToYou) return null;
  const f = effectiveFieldsOf(record);
  const taxId = f.billedToRegistrationNo ? pack.taxId.normalize(f.billedToRegistrationNo) : null;
  const name = f.billedToName?.trim() ?? '';
  return taxId || name ? { taxId, name } : null;
}

/** The store's lookup (`InboxApprovalCustomer` `find_or_create`): the oldest active client with the number, else the one active client of that folded name. */
function resolve(ask: ClientAsk, clients: IncomeInvoiceApprovalClients): MatchedCustomer {
  const byTaxId = ask.taxId ? clients.withTaxId.find((c) => c.taxId === ask.taxId) : undefined;
  if (byTaxId) return { id: byTaxId.id, name: byTaxId.name };
  if (!ask.name) return null;
  const id = clientByName(clients.active, ask.name, ask.taxId);
  const found = id ? clients.active.find((c) => c.id === id) : undefined;
  return found ? { id: found.id, name: found.name } : null;
}

/**
 * MUT-509: each item's matched client, for a page at a time: one `approvalClients` read for all of them (two queries
 * at most), and none at all when no item asks (nothing read yet, walk-in sales, supplier's bills, other statuses).
 */
export async function matchedCustomersOf(store: LedgerStore, organizationId: string, records: readonly IncomeInvoiceRecord[], packOf: () => Promise<JurisdictionPack>): Promise<Map<string, MatchedCustomer>> {
  const answers = new Map<string, MatchedCustomer>(records.map((r) => [r.id, null]));
  if (!records.some((r) => r.status === 'TO_REVIEW' && !r.billToYou)) return answers;
  const pack = await packOf();
  const asks = records.flatMap((r) => {
    const ask = askOf(r, pack);
    return ask ? [{ id: r.id, ask }] : [];
  });
  if (asks.length === 0) return answers;
  const taxIds = [...new Set(asks.flatMap(({ ask }) => (ask.taxId ? [ask.taxId] : [])))];
  const clients = await store.incomeInvoices.approvalClients(organizationId, { taxIds, byName: asks.some(({ ask }) => ask.name !== '') });
  for (const { id, ask } of asks) answers.set(id, resolve(ask, clients));
  return answers;
}
