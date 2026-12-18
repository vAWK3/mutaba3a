import { addDays, type IsoDate } from '../dates.js';
import type { IncomeInvoiceRecord, IncomeInvoiceSuggestion, LedgerStore, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { AMOUNT_TOLERANCE_MINOR, anchorOf, invoiceFactsOf, matchInvoice, matchKindOf, namesClient, PAYMENT_WINDOW_DAYS, type InvoiceFacts, type MatchKind } from './match.js';

/**
 * MUT-507: what to do with an inbox item, and up to 5 entries it could be attached to or settle (plan: Matching).
 * Computed when a read finishes and stored on the item; `GET /v1/income-invoices/{id}` computes it again.
 */
export type SuggestionFor = (store: LedgerStore, item: IncomeInvoiceRecord, today: string) => Promise<IncomeInvoiceSuggestion | null>;

/** The most Owed entries, and the most payments, one item's matching reads (each list is one bounded query). */
export const CANDIDATE_QUERY_LIMIT = 50;

/**
 * The store-backed matcher: the client by registration number (`customers.findByTaxId`), then at most one query per
 * kind (open Owed, posted payments), bounded by currency, amount, the date window and a limit; then, for those
 * candidates only, their live links (`issuing.liveExternal`) and `incomeInvoices.matchFacts` (the duplicate number,
 * MTB3A's documents, the clients' names). `matchInvoice` decides. Null when the item has nothing read yet.
 */
export const suggestionFor: SuggestionFor = async (store, item, today) => {
  const facts = invoiceFactsOf(item);
  if (!facts) return null;
  const kind = matchKindOf(facts);
  if (kind === 'move_to_receipts') return matchInvoice(facts, { today, clientByTaxId: null, customers: [], owed: [], received: [], linked: EMPTY_SETS, documented: EMPTY_SETS, sameNumber: null });

  const organizationId = item.organizationId;
  const wants = wantsOf(kind, facts);
  const registration = facts.billedTo.registrationNo;
  const clientByTaxId = wants.client && registration ? ((await store.customers.findByTaxId(organizationId, registration))?.id ?? null) : null;
  const [owed, received] = await Promise.all([
    wants.owed ? owedCandidates(store, organizationId, kind, facts, clientByTaxId) : [],
    wants.received ? receivedCandidates(store, organizationId, facts, today) : [],
  ]);
  const receivableIds = owed.map((r) => r.id);
  const paymentIds = received.map((p) => p.id);
  const customerIds = [...new Set([...owed.map((r) => r.customerId), ...received.flatMap((p) => (p.customerId ? [p.customerId] : []))])];
  const [linkedOwed, linkedReceived, known] = await Promise.all([
    receivableIds.length ? store.issuing.liveExternal(organizationId, 'OWED', receivableIds) : [],
    paymentIds.length ? store.issuing.liveExternal(organizationId, 'RECEIVED', paymentIds) : [],
    facts.number !== null || receivableIds.length || paymentIds.length
      ? store.incomeInvoices.matchFacts(organizationId, { number: facts.number, receivableIds, paymentIds, customerIds })
      : null,
  ]);
  return matchInvoice(facts, {
    today,
    clientByTaxId,
    customers: known?.customers ?? [],
    owed,
    received,
    linked: { owed: new Set(linkedOwed.map((x) => x.entryId)), received: new Set(linkedReceived.map((x) => x.entryId)) },
    documented: { owed: new Set(known?.documentedReceivableIds ?? []), received: new Set(known?.documentedPaymentIds ?? []) },
    sameNumber: known?.sameNumber ? { entryKind: known.sameNumber.entryKind, entryId: known.sameNumber.entryId } : null,
  });
};

const EMPTY_SETS = { owed: new Set<string>(), received: new Set<string>() };

/** Which lists the document's kind reads. Settling and crediting need a client, so they read nothing without one. */
function wantsOf(kind: MatchKind, facts: InvoiceFacts): { client: boolean; owed: boolean; received: boolean } {
  const money = facts.currency !== null && facts.grossMinor !== null;
  const client = namesClient(facts);
  return {
    client: money && (kind === 'tax_invoice' || kind === 'paid' || kind === 'receipt' || kind === 'credit'),
    owed: money && (kind === 'tax_invoice' || ((kind === 'receipt' || kind === 'credit') && client)),
    received: money && (kind === 'paid' || kind === 'receipt'),
  };
}

/**
 * One query: a tax invoice's open Owed of its gross; a receipt's open Owed to settle (or a credit note's to credit) of
 * its currency, the client's only when the registration number found it (else the name is matched among them).
 */
async function owedCandidates(store: LedgerStore, organizationId: string, kind: MatchKind, facts: InvoiceFacts, clientByTaxId: string | null): Promise<ReceivableRecord[]> {
  const currency = facts.currency as string;
  const page = { limit: CANDIDATE_QUERY_LIMIT, cursor: null };
  if (kind === 'tax_invoice') return (await store.receivables.list(organizationId, { status: 'OPEN', origin: 'ADJUSTMENT', currency, amountRange: toleranceOf(facts.grossMinor as bigint) }, page)).items;
  return (await store.receivables.list(organizationId, { status: 'OPEN', currency, ...(kind === 'receipt' ? { origin: 'ADJUSTMENT' as const } : {}), ...(clientByTaxId ? { customerId: clientByTaxId } : {}) }, page)).items;
}

/** One query: posted payments of the amount and currency within ±PAYMENT_WINDOW_DAYS of the document date (or today). */
async function receivedCandidates(store: LedgerStore, organizationId: string, facts: InvoiceFacts, today: IsoDate): Promise<PaymentRecord[]> {
  const anchor = anchorOf(facts, today);
  const filter = {
    status: 'POSTED' as const,
    currency: facts.currency as string,
    amountRange: toleranceOf(facts.grossMinor as bigint),
    receivedAfter: addDays(anchor, -PAYMENT_WINDOW_DAYS),
    receivedBefore: addDays(anchor, PAYMENT_WINDOW_DAYS),
  };
  return (await store.payments.list(organizationId, filter, { limit: CANDIDATE_QUERY_LIMIT, cursor: null })).items;
}

/** MUT-2210: the amounts a near match may have: the document's gross, give or take the tolerance. */
const toleranceOf = (gross: bigint) => ({ minMinor: gross - AMOUNT_TOLERANCE_MINOR, maxMinor: gross + AMOUNT_TOLERANCE_MINOR });
