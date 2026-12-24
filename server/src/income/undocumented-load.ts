import { duePackOf } from '../issuing/issuer-pack.js';
import type { IsoDate } from '../dates.js';
import type { ExternalInvoiceRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { externalOf, incomeRows, type ExternalOfEntry, type IncomeRow } from './income-list.js';
import { undocumentedAmounts, type UndocumentedAmount } from './undocumented-amounts.js';

/**
 * MUT-2386: every undocumented amount of a profile, newest first, in a fixed number of reads. The entries are read whole,
 * as the To issue list does. On top of the due inputs: a payment documented by a later payment line (`incomeContext`,
 * MUT-1481) and, for the rare lump sum with per-entry documents, what each of those stands for.
 */
export async function undocumentedAmountsOf(store: Pick<LedgerStore, 'issuing' | 'features'>, organization: Organization, today: IsoDate): Promise<UndocumentedAmount[]> {
  const { inputs, pack } = await amountInputs(store, organization);
  return undocumentedAmounts(inputs, pack, today);
}

/** MUT-2539 (ADR-763): every row of the whole Income list that is not one of the profile's documents, newest first. */
export async function incomeRowsOf(store: Pick<LedgerStore, 'issuing' | 'features'>, organization: Organization, today: IsoDate): Promise<IncomeRow[]> {
  const { inputs, pack } = await amountInputs(store, organization);
  const [owed, received] = await Promise.all([
    store.issuing.liveExternal(organization.id, 'OWED', inputs.receivables.filter((r) => r.externalInvoice).map((r) => r.id)),
    store.issuing.liveExternal(organization.id, 'RECEIVED', inputs.payments.filter((p) => p.externalInvoice).map((p) => p.id)),
  ]);
  return incomeRows(inputs, { owed: shownExternals(owed), received: shownExternals(received) }, pack, today);
}

function shownExternals(records: readonly ExternalInvoiceRecord[]): Map<string, ExternalOfEntry> {
  const byEntry = new Map<string, ExternalInvoiceRecord[]>();
  for (const r of [...records].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))) byEntry.set(r.entryId, [...(byEntry.get(r.entryId) ?? []), r]);
  return new Map([...byEntry].map(([id, rows]) => [id, externalOf(rows)!]));
}

async function amountInputs(store: Pick<LedgerStore, 'issuing' | 'features'>, organization: Organization) {
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), duePackOf(store, organization)]);
  const ids = inputs.payments.map((p) => p.id);
  const context = ids.length ? await store.issuing.incomeContext(organization.id, ids) : null;
  const shares = await shareDocuments(store, organization.id, inputs.payments.filter((p) => p.documentedShares?.length).map((p) => p.id));
  const payments = inputs.payments.map((p) => {
    const shareDocumentMinor = shares.get(p.id);
    return { ...p, documented: p.documented || context?.payments.get(p.id)?.documented === true, ...(shareDocumentMinor ? { shareDocumentMinor } : {}) };
  });
  return { inputs: { ...inputs, payments }, pack };
}

/** payment → Owed → the gross of the per-entry documents standing for that share. */
async function shareDocuments(store: Pick<LedgerStore, 'issuing'>, organizationId: string, paymentIds: readonly string[]): Promise<Map<string, Map<string, bigint>>> {
  const out = new Map<string, Map<string, bigint>>();
  if (paymentIds.length === 0) return out;
  const linked = await store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds, documentIds: [] });
  const wanted = new Set(paymentIds);
  for (const link of linked) {
    if (!link.paymentId || !link.shareReceivableId || !wanted.has(link.paymentId)) continue;
    const document = await store.issuing.getById(organizationId, link.id);
    if (!document) continue;
    const byOwed = out.get(link.paymentId) ?? new Map<string, bigint>();
    byOwed.set(link.shareReceivableId, (byOwed.get(link.shareReceivableId) ?? 0n) + document.grossMinor);
    out.set(link.paymentId, byOwed);
  }
  return out;
}
