import { daysBetween, type IsoDate } from '../dates.js';
import { foldForMatch } from '../receipts/extract/normalize.js';
import type {
  CustomerRecord,
  ExternalEntryKind,
  IncomeInvoiceDocType,
  IncomeInvoiceRecord,
  IncomeInvoiceSuggestedAction,
  IncomeInvoiceSuggestion,
  PaymentRecord,
  ReceivableRecord,
} from '../repositories/ports.js';
import { copyOf, draftOf, effectiveFieldsOf } from './fields.js';

/**
 * MUT-507 (plan: Matching): which income already recorded an invoice issued elsewhere could be, and what to do with it.
 * Its own ranker: `rankMatches` (expenses/similarity.ts) fixes ±3 days and drops the rest. Pure: the store-backed
 * `suggestionFor` (suggest.ts) gathers the candidates with bounded queries and calls `matchInvoice`.
 */

/** A payment within this many days of the document date (either side, inclusive) may be the money it records. */
export const PAYMENT_WINDOW_DAYS = 14;
/** The most candidates a suggestion carries. */
export const MAX_CANDIDATES = 5;
/** MUT-2210: a candidate whose amount is within this many minor units of the document's is a near match (exact ones rank first). */
export const AMOUNT_TOLERANCE_MINOR = 100n;

/** Whether `a` is within the tolerance of `b`; `exact` when equal. */
export const withinTolerance = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) <= AMOUNT_TOLERANCE_MINOR;

/** The item's effective fields (`edited ?? read`), as the matcher reads them. */
export interface InvoiceFacts {
  docType: IncomeInvoiceDocType | null;
  billToYou: boolean;
  /** MUT-2210: the reader found a draft mark / a «copy true to original» mark. Absent reads false. */
  draft?: boolean;
  copy?: boolean;
  number: string | null;
  currency: string | null;
  grossMinor: bigint | null;
  documentDate: IsoDate | null;
  billedTo: { name: string | null; registrationNo: string | null };
}

export type OwedCandidate = Pick<ReceivableRecord, 'id' | 'customerId' | 'origin' | 'currency' | 'grossMinor' | 'paidMinor' | 'creditedMinor' | 'status' | 'postingDate' | 'deletedAt'>;
export type ReceivedCandidate = Pick<PaymentRecord, 'id' | 'customerId' | 'origin' | 'currency' | 'amountMinor' | 'status' | 'receivedOn' | 'captureSource'>;

export interface MatchInput {
  today: IsoDate;
  /** The client the read registration number names (`customers.findByTaxId`), or null. */
  clientByTaxId: string | null;
  /** The candidates' clients, for the folded-name match. */
  customers: ReadonlyArray<Pick<CustomerRecord, 'id' | 'name' | 'taxId'>>;
  owed: readonly OwedCandidate[];
  received: readonly ReceivedCandidate[];
  /** Entries with a live external invoice (MUT-647 link). */
  linked: { owed: ReadonlySet<string>; received: ReadonlySet<string> };
  /** Entries MTB3A issued a document for (`invoiceDocumentOn` / `moneyDocumentOn`). */
  documented: { owed: ReadonlySet<string>; received: ReadonlySet<string> };
  /** A live external invoice of the profile with the same document number. */
  sameNumber: { entryKind: ExternalEntryKind; entryId: string } | null;
}

/**
 * Which candidates a document needs: `tax_invoice` an Owed of its gross, `paid` (an invoice-receipt) a payment,
 * `receipt` a payment or an Owed to settle, `credit` an Owed to credit. None for the other three.
 */
export type MatchKind = 'move_to_receipts' | 'daily' | 'tax_invoice' | 'paid' | 'receipt' | 'credit' | 'none';

/** A walk-in sale: one of these with nobody billed (the same rule as `dailyGroupOf`, fields.ts). */
const WALK_IN_TYPES: ReadonlySet<IncomeInvoiceDocType> = new Set(['RECEIPT', 'INVOICE_RECEIPT', 'DAILY_SUMMARY']);

export function matchKindOf(facts: InvoiceFacts): MatchKind {
  if (facts.billToYou) return 'move_to_receipts';
  if (facts.docType && WALK_IN_TYPES.has(facts.docType) && !namesClient(facts)) return 'daily';
  switch (facts.docType) {
    case 'TAX_INVOICE':
      return 'tax_invoice';
    case 'INVOICE_RECEIPT':
      return 'paid';
    case 'RECEIPT':
      return 'receipt';
    case 'CREDIT_NOTE':
      return 'credit';
    default:
      return 'none';
  }
}

export function namesClient(facts: InvoiceFacts): boolean {
  return Boolean(facts.billedTo.name || facts.billedTo.registrationNo);
}

/** The day the candidates' dates are measured from: the document's, or today when none was read. */
export function anchorOf(facts: InvoiceFacts, today: IsoDate): IsoDate {
  return facts.documentDate ?? today;
}

/** The suggested action and up to five candidates: the action's own first, by client, then by date distance. */
export function matchInvoice(facts: InvoiceFacts, input: MatchInput): IncomeInvoiceSuggestion {
  const kind = matchKindOf(facts);
  if (kind === 'move_to_receipts') return suggestion('move_to_receipts', []);
  // MUT-2210: a draft is not income yet: flagged, skipped by default.
  if (facts.draft) return suggestion('draft', []);
  if (input.sameNumber) return suggestion('duplicate', [input.sameNumber]);
  if (kind === 'daily') return suggestion('daily', []);
  if (kind === 'none' || !facts.currency || facts.grossMinor === null) return suggestion(kind === 'credit' ? 'credit' : 'add', []);

  const money = { currency: facts.currency, amount: facts.grossMinor, anchor: anchorOf(facts, input.today) };
  const client = clientOf(facts, input);
  const rank = ranker(client, money.anchor, money.amount);
  // MUT-2210: «copy true to original» of an entry that already holds an invoice (same client when known, same amount): a duplicate.
  if (facts.copy) {
    const same = [
      ...input.owed.filter((r) => r.currency === money.currency && r.grossMinor === money.amount && input.linked.owed.has(r.id)).map(owedRow),
      ...input.received.filter((p) => p.currency === money.currency && p.amountMinor === money.amount && input.linked.received.has(p.id)).map(paymentRow),
    ];
    const ranked = rank(same).filter((r) => r.clientRank < 2);
    if (ranked.length) return suggestion('duplicate', ranked);
  }
  switch (kind) {
    case 'tax_invoice': {
      const owed = rank(input.owed.filter((r) => attachableOwed(r, money, input)).map(owedRow));
      return suggestion(plausible(owed[0]) ? 'attach' : 'add', owed);
    }
    case 'paid': {
      const paid = rank(input.received.filter((p) => attachablePayment(p, money, input)).map(paymentRow));
      return suggestion(plausible(paid[0]) ? 'attach' : 'add', paid);
    }
    case 'receipt': {
      const paid = rank(input.received.filter((p) => attachablePayment(p, money, input)).map(paymentRow));
      const settle = client ? rank(input.owed.filter((r) => r.customerId === client && r.origin === 'ADJUSTMENT' && open(r, money) && outstanding(r) >= money.amount).map(owedRow)) : [];
      if (plausible(paid[0])) return suggestion('attach', [...paid, ...settle]);
      if (settle.length) return suggestion('settle', [...settle, ...paid]);
      return suggestion('add', paid);
    }
    case 'credit': {
      const credit = client ? rank(input.owed.filter((r) => r.customerId === client && open(r, money) && outstanding(r) >= money.amount && !input.documented.owed.has(r.id)).map(owedRow)) : [];
      return suggestion('credit', credit);
    }
  }
}

interface Money {
  currency: string;
  amount: bigint;
  anchor: IsoDate;
}

interface Row {
  entryKind: ExternalEntryKind;
  entryId: string;
  customerId: string | null;
  date: IsoDate;
  /** The entry's amount (gross or paid), to rank an exact match before a near one. */
  amount: bigint;
}

/** 0 the client's, 1 no client to compare (none resolved, or a payment with none), 2 another client's. */
type ClientRank = 0 | 1 | 2;
interface RankedRow extends Row {
  clientRank: ClientRank;
}

const suggestion = (action: IncomeInvoiceSuggestedAction, rows: ReadonlyArray<{ entryKind: ExternalEntryKind; entryId: string }>): IncomeInvoiceSuggestion => ({
  action,
  candidates: rows.slice(0, MAX_CANDIDATES).map(({ entryKind, entryId }) => ({ entryKind, entryId })),
});

const owedRow = (r: OwedCandidate): Row => ({ entryKind: 'OWED', entryId: r.id, customerId: r.customerId, date: r.postingDate, amount: r.grossMinor });
const paymentRow = (p: ReceivedCandidate): Row => ({ entryKind: 'RECEIVED', entryId: p.id, customerId: p.customerId, date: p.receivedOn, amount: p.amountMinor });

const outstanding = (r: OwedCandidate): bigint => r.grossMinor - r.paidMinor - r.creditedMinor;
const open = (r: OwedCandidate, money: Money): boolean => r.status === 'OPEN' && r.deletedAt === null && r.currency === money.currency;

/** Another client's entry is listed for the person to pick, but never suggested. */
const plausible = (top: RankedRow | undefined): boolean => top !== undefined && top.clientRank < 2;

function attachableOwed(r: OwedCandidate, money: Money, input: MatchInput): boolean {
  return r.origin === 'ADJUSTMENT' && open(r, money) && withinTolerance(r.grossMinor, money.amount) && !input.linked.owed.has(r.id) && !input.documented.owed.has(r.id);
}

/** Statement-recorded payments (MUT-790) are included: attaching one clears it from MUT-1135's needs-invoice list. */
function attachablePayment(p: ReceivedCandidate, money: Money, input: MatchInput): boolean {
  return (
    p.status === 'POSTED' &&
    p.origin !== 'ISSUED_DOCUMENT' &&
    p.currency === money.currency &&
    withinTolerance(p.amountMinor, money.amount) &&
    Math.abs(daysBetween(money.anchor, p.receivedOn)) <= PAYMENT_WINDOW_DAYS &&
    !input.linked.received.has(p.id) &&
    !input.documented.received.has(p.id)
  );
}

function ranker(client: string | null, anchor: IsoDate, amount: bigint) {
  const clientRank = (customerId: string | null): ClientRank => (client === null || customerId === null ? 1 : customerId === client ? 0 : 2);
  return (rows: Row[]): RankedRow[] =>
    rows
      .map((row) => ({ row: { ...row, clientRank: clientRank(row.customerId) }, distance: Math.abs(daysBetween(anchor, row.date)), off: row.amount === amount ? 0 : 1 }))
      .sort((a, b) => a.row.clientRank - b.row.clientRank || a.off - b.off || a.distance - b.distance || (a.row.entryId < b.row.entryId ? -1 : a.row.entryId > b.row.entryId ? 1 : 0))
      .map(({ row }) => row);
}

/**
 * The client the document was billed to: the one its registration number names, otherwise the one candidate client
 * whose folded name is the read name (a client with another registration number on file is not it). Null when none,
 * or when two share the name.
 */
function clientOf(facts: InvoiceFacts, input: MatchInput): string | null {
  if (input.clientByTaxId) return input.clientByTaxId;
  const name = facts.billedTo.name ? foldName(facts.billedTo.name) : '';
  if (!name) return null;
  const registration = facts.billedTo.registrationNo;
  const hits = input.customers.filter((c) => foldName(c.name) === name && !(registration && c.taxId && c.taxId !== registration));
  return hits.length === 1 ? hits[0]!.id : null;
}

/** Case, diacritics and alef forms folded; punctuation and runs of spaces as one space. */
export function foldName(name: string): string {
  return foldForMatch(name)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** How many active clients approval's name match reads (a profile's clients are few; bounded all the same). */
export const CLIENT_NAME_SCAN_MAX = 2_000;

/**
 * Plan (Approve, client resolution), the name step: the one client whose folded name is `name` and whose registration
 * number, when both have one, is `taxId`. None, or more than one: null (a new client is made). Both stores call it inside
 * the approval's transaction (MUT-507 review).
 */
export function clientByName(clients: ReadonlyArray<{ id: string; name: string; taxId: string | null }>, name: string, taxId: string | null): string | null {
  const folded = foldName(name);
  const hits = clients.filter((c) => foldName(c.name) === folded && !(taxId && c.taxId && c.taxId !== taxId));
  return hits.length === 1 ? hits[0]!.id : null;
}

// ---- The effective fields: edited ?? read ------------------------------------------------------------------------

/**
 * The item's effective fields (`effectiveFieldsOf`: a person's correction over the read, field by field) as the matcher
 * reads them. Null when there is nothing to match yet: not read, or a read that found nothing and nobody filled in.
 */
export function invoiceFactsOf(item: Pick<IncomeInvoiceRecord, 'readStatus' | 'read' | 'edited' | 'docType' | 'billToYou'>): InvoiceFacts | null {
  if (item.readStatus === 'NONE' || item.readStatus === 'PENDING') return null;
  if (item.read === null && item.edited === null) return null;
  const f = effectiveFieldsOf(item);
  return {
    docType: f.docType,
    billToYou: item.billToYou,
    draft: draftOf(item),
    copy: copyOf(item),
    number: f.number,
    currency: f.currency,
    grossMinor: f.grossMinor !== null && /^\d+$/.test(f.grossMinor) ? BigInt(f.grossMinor) : null,
    documentDate: f.documentDate,
    billedTo: { name: f.billedToName, registrationNo: f.billedToRegistrationNo },
  };
}
