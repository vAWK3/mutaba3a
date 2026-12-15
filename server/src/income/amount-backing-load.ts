import type { Principal } from '../auth/writability.js';
import type { IsoDate } from '../dates.js';
import { documentsDueOf } from '../issuing/issuer-pack.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore, Organization, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { amountBackingOfPayment, amountBackingOfReceivable, type IncomeBacking, type IncomeBackingFacts } from './amount-backing.js';

type BackingStore = Pick<LedgerStore, 'issuing' | 'payments' | 'features'>;
type BackingProfile = Pick<Organization, 'id' | 'personalOwnerUserId' | 'profileType' | 'issuesInvoicesElsewhere' | 'ownerUserId'>;

/** The `backing` field of one row: present on a business profile only, so a personal profile's answers never change. */
export interface IncomeBackingOf {
  receivable(r: ReceivableRecord): { backing: IncomeBacking } | Record<string, never>;
  payment(p: PaymentRecord): { backing: IncomeBacking } | Record<string, never>;
}

const NONE: IncomeBackingOf = { receivable: () => ({}), payment: () => ({}) };

/**
 * MUT-2027: loads, for one page of a profile's Owed and Received, what `amountBackingOf*` reads, in a fixed number of
 * reads (never one per row): the live allocations both ways, the linked documents (`issuing.linkedDocuments`), the
 * payment requests' cancellations, the invoices attached from elsewhere, and (only when a row has no backing document)
 * the profile's To issue list, ADR-270's one source. Issued documents are session-only (the writability matrix), so a
 * Malafat key's reads carry no backing.
 */
export async function incomeBackingFor(store: BackingStore, organization: BackingProfile, today: IsoDate, rows: { receivables?: readonly ReceivableRecord[]; payments?: readonly PaymentRecord[] }, principal: Principal = 'session'): Promise<IncomeBackingOf> {
  const receivables = rows.receivables ?? [];
  const payments = rows.payments ?? [];
  if (principal !== 'session' || !isBusinessProfile(organization) || receivables.length + payments.length === 0) return NONE;
  const orgId = organization.id;
  const receivableIds = receivables.map((r) => r.id);
  const paymentIds = payments.map((p) => p.id);
  const [on, of] = await Promise.all([
    receivableIds.length ? store.payments.listLiveAllocationsOn(orgId, receivableIds) : Promise.resolve([]),
    paymentIds.length ? store.payments.listAllocationsFor(orgId, paymentIds) : Promise.resolve([]),
  ]);
  const paymentsOf = groupBy(on.filter((a) => a.payment.status === 'POSTED').map((a) => [a.allocation.receivableId, a.allocation.paymentId]));
  const receivablesOf = groupBy(of.filter((a) => !a.releasedAt).map((a) => [a.paymentId, a.receivableId]));
  const [rowsOfDocs, external] = await Promise.all([
    store.issuing.linkedDocuments(orgId, {
      receivableIds: unique([...receivableIds, ...[...receivablesOf.values()].flat()]),
      paymentIds: unique([...paymentIds, ...[...paymentsOf.values()].flat()]),
      documentIds: unique(receivables.flatMap((r) => (r.origin === 'ISSUED_DOCUMENT' && r.originId ? [r.originId] : []))),
    }),
    Promise.all([
      receivableIds.length ? store.issuing.liveExternal(orgId, 'OWED', receivableIds) : Promise.resolve([]),
      paymentIds.length ? store.issuing.liveExternal(orgId, 'RECEIVED', paymentIds) : Promise.resolve([]),
    ]),
  ]);
  const requests = rowsOfDocs.filter((d) => d.docType === 'PAYMENT_REQUEST').map((d) => d.id);
  const requestFacts = requests.length ? await store.issuing.paymentRequestFacts(orgId, requests) : new Map();
  const documents = rowsOfDocs.map((d) => ({ ...d, cancelled: requestFacts.get(d.id)?.status === 'CANCELLED' }));
  const base: IncomeBackingFacts = {
    documents,
    paymentsOf,
    receivablesOf,
    dueEntryIds: new Set(),
    externalEntryIds: new Set(external.flat().map((x) => x.entryId)),
    issuesElsewhere: organization.issuesInvoicesElsewhere === true,
    today,
  };
  const facts = needsDueList(base, receivables, payments) ? { ...base, dueEntryIds: new Set((await documentsDueOf(store, organization)).map((i) => i.entry.id)) } : base;
  return {
    receivable: (r) => ({ backing: amountBackingOfReceivable(r, facts) }),
    payment: (p) => ({ backing: amountBackingOfPayment(p, facts) }),
  };
}

/** The To issue list is read only when some row would ask it: no bill (Owed) or proof (Received), not marked, nothing from elsewhere. */
function needsDueList(facts: IncomeBackingFacts, receivables: readonly ReceivableRecord[], payments: readonly PaymentRecord[]): boolean {
  if (facts.issuesElsewhere) return false;
  const open = (b: IncomeBacking, role: 'BILLS' | 'PROVES_PAYMENT') => b.awaiting === null && !b.documents.some((d) => d.roles.includes(role));
  return receivables.some((r) => open(amountBackingOfReceivable(r, facts), 'BILLS')) || payments.some((p) => open(amountBackingOfPayment(p, facts), 'PROVES_PAYMENT'));
}

function groupBy(pairs: ReadonlyArray<readonly [string, string]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [k, v] of pairs) out.set(k, [...(out.get(k) ?? []), v]);
  return out;
}

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** The writability principal of a request: a Malafat key, or a person (web or device session). */
export function principalOf(c: { get(key: 'auth'): { kind: string } }): Principal {
  return c.get('auth').kind === 'apiKey' ? 'apiKey' : 'session';
}
