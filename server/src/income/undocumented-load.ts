import { duePackOf } from '../issuing/issuer-pack.js';
import type { IsoDate } from '../dates.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { undocumentedAmounts, type AmountsPayment, type UndocumentedAmount } from './undocumented-amounts.js';

/**
 * MUT-2386: every undocumented amount of a profile, newest first, in a fixed number of reads. The entries are read whole,
 * as the To issue list does. On top of the due inputs: a payment documented by a later payment line (`incomeContext`,
 * MUT-1481) and, for the rare lump sum with per-entry documents, what each of those stands for.
 */
export async function undocumentedAmountsOf(store: Pick<LedgerStore, 'issuing' | 'features'>, organization: Organization, today: IsoDate): Promise<UndocumentedAmount[]> {
  const [inputs, pack] = await Promise.all([store.issuing.dueInputs(organization.id), duePackOf(store, organization)]);
  const ids = inputs.payments.map((p) => p.id);
  const context = ids.length ? await store.issuing.incomeContext(organization.id, ids) : null;
  const shares = await shareDocuments(store, organization.id, inputs.payments.filter((p) => p.documentedShares?.length).map((p) => p.id));
  const payments: AmountsPayment[] = inputs.payments.map((p) => {
    const shareDocumentMinor = shares.get(p.id);
    return { ...p, documented: p.documented || context?.payments.get(p.id)?.documented === true, ...(shareDocumentMinor ? { shareDocumentMinor } : {}) };
  });
  return undocumentedAmounts({ ...inputs, payments }, pack, today);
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
