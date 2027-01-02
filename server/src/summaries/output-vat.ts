import type { IsoDate } from '../dates.js';
import { legalAmountsOf } from '../issuing/legal-amounts.js';
import { docTypeTitle, DOCUMENT_LANGUAGES, type DocumentLanguage } from '../issuing/labels.js';
import type { AllocationHistoryRow, IssuedDocumentRecord, ReceivableRecord } from '../repositories/ports.js';
import { freedByCreditNoteAt } from '../repositories/allocation-history.js';
import type { VatRow } from './vat-summary.js';

/**
 * MUT-2076 (Basel, 2026-12-15): output VAT counts only from the tax invoice (a 305, or a 320 when it is the tax invoice
 * and receipt in one), or from the receipt (a 400) when the payment comes first. A transaction invoice (a 300) has no
 * tax event and never counts. One rule, read by the VAT summary, its rows and the desk's books band through
 * `vat-load.ts`. Pure.
 *
 * An Owed with no issued document at all (a profile that does not issue here, or invoices elsewhere) keeps the old rule:
 * its VAT counts on its posting date. Only an Owed a document stands behind follows the documents.
 */

/**
 * MUT-2871 (Basel, 2027-01-02): a foreign-currency document's own figures and the shekels frozen on it. An Israeli
 * business counts its VAT at these, as the PCN874 does; no rate is read again.
 */
export interface Shekels {
  grossMinor: bigint;
  vatMinor: bigint;
  baseGrossMinor: bigint;
  baseVatMinor: bigint;
}

/** The frozen shekels of a document in another currency; undefined for a shekel one, which is counted as it is. */
export function shekelsOf(d: Parameters<typeof legalAmountsOf>[0]): Shekels | undefined {
  const legal = legalAmountsOf(d);
  if (legal.currency !== 'ILS' || d.currency === 'ILS') return undefined;
  return { grossMinor: d.grossMinor, vatMinor: d.vatMinor, baseGrossMinor: legal.grossMinor, baseVatMinor: legal.vatMinor };
}

/** `value` of a document's own money, in its shekels: half up, and the whole of it is exactly the frozen figure. */
function scaled(value: bigint, own: bigint, base: bigint): bigint {
  if (own === 0n) return 0n;
  const sign = value < 0n !== own < 0n ? -1n : 1n;
  const abs = (n: bigint) => (n < 0n ? -n : n);
  return sign * ((abs(value) * abs(base) * 2n + abs(own)) / (abs(own) * 2n));
}

/** An amount of gross and its VAT, in the shekels of the document it belongs to (a receipt carries no VAT: its gross's rate). */
function inShekelsOf(s: Shekels, grossMinor: bigint, vatMinor: bigint): { grossMinor: bigint; vatMinor: bigint } {
  const vat = s.vatMinor === 0n ? scaled(vatMinor, s.grossMinor, s.baseGrossMinor) : scaled(vatMinor, s.vatMinor, s.baseVatMinor);
  return { grossMinor: scaled(grossMinor, s.grossMinor, s.baseGrossMinor), vatMinor: vat };
}

/**
 * MUT-2871: what is counted in shekels after an event that moved the Owed's own money by `gross` and `vat`. A document
 * counted whole is exactly its frozen figures, never a share of the Owed converted: a credit note takes off its own, a tax
 * invoice for a request's open share adds its own, and a credited one takes them back.
 */
function shekelsCounted(
  before: { grossMinor: bigint; vatMinor: bigint },
  e: { gross: bigint; vat: bigint; next: bigint; standing: number; note: Shekels | undefined; source: Shekels },
): { grossMinor: bigint; vatMinor: bigint } {
  const source = e.note ?? e.source;
  const add = (gross: bigint, vat: bigint) => ({ grossMinor: before.grossMinor + gross, vatMinor: before.vatMinor + vat });
  if (e.note && e.gross === -source.grossMinor) return add(-source.baseGrossMinor, -source.baseVatMinor);
  if (e.next === 0n) return { grossMinor: 0n, vatMinor: 0n };
  if (e.gross === 0n && e.vat === 0n) return before;
  if (e.gross === source.grossMinor) return add(source.baseGrossMinor, source.baseVatMinor);
  if (e.gross === -source.grossMinor) return add(-source.baseGrossMinor, -source.baseVatMinor);
  // A tax invoice for the whole Owed after receipts: the Owed is that document's figures, whatever rate the receipts took.
  if (e.standing > 0 && e.next === source.grossMinor) return { grossMinor: source.baseGrossMinor, vatMinor: source.baseVatMinor };
  const moved = inShekelsOf(source, e.gross, e.vat);
  return add(moved.grossMinor, moved.vatMinor);
}

export interface OutputDocument {
  /** MUT-2871: set on a foreign-currency document. */
  shekels?: Shekels;
  /** TAX_INVOICE, TAX_INVOICE_RECEIPT, RECEIPT or PAYMENT_REQUEST; a cancelled request is left out by the caller. */
  docType: string;
  documentDate: IsoDate;
  issuedAt?: Date;
  /** The payments a receipt proves (its payment and later payment lines). */
  paymentIds: readonly string[];
  /**
   * The document bills this whole Owed: a 305 on it, or a 320 that posted it. A 320 that only paid a transaction invoice's
   * Owed (it applies to the request) is a payment document: it covers what it was paid, like a receipt.
   */
  billsOwed: boolean;
  /**
   * MUT-2837: the money has a tax document of its own since then (`countedByItself`: this tax invoice/receipt, or the tax
   * invoice issued for this receipt), so only this much of each payment's money counts here (`countsThroughOwed`).
   */
  counts?: ReadonlyMap<PaidMoney, bigint>;
  /**
   * MUT-2194 (ADR-642 point 7): a 305 that billed this Owed's share (a transaction invoice's open amount) and that a credit
   * note took back whole. What it counted stays on its date and comes off on the credit note's; the Owed's later tax
   * documents then count as if it had never been issued.
   */
  credited?: { invoiceId: string; noteId: string; date: IsoDate };
}

/** Money a document proves on this Owed, in the order it happened (`paidMoneyOf`). */
export interface PaidMoney {
  paymentId: string;
  minor: bigint;
  /** When it was put on this Owed. */
  putAt?: Date;
  /** What credit notes took off it, and when. */
  freed?: readonly { at: Date; minor: bigint }[];
  /** The day it was put on this Owed, when a credit note had freed it first: its receipt already counted elsewhere. */
  from: IsoDate | null;
  /** With `from`: when that credit note freed it. */
  freedAt?: Date;
  /** The day its cheque was returned. */
  bouncedOn: IsoDate | null;
}

export interface OutputFacts {
  /** The live documents behind the Owed (`amountBackingOfReceivable`'s own selection). */
  documents: readonly OutputDocument[];
  money: readonly PaidMoney[];
  credits?: readonly OwedCredit[];
}

/** A credit on the Owed, a credit note's or a plain one. It takes off the VAT that was counted on what it credits, and nothing for what was not (MUT-2837). */
export interface OwedCredit {
  /** MUT-2871: a foreign-currency credit note's frozen shekels. */
  shekels?: Shekels;
  id: string;
  on: IsoDate;
  minor: bigint;
  vatMinor: bigint;
}

/**
 * MUT-2836 (ADR-829): what each payment put on each Owed, as the VAT report counts it, from the allocations' history.
 * Money a credit note took off stays: the note takes its own VAT off, on its own date. A partial release leaves a smaller
 * row with the released row's `createdAt`, so only the part released is added to it. What an Undo took off never counted,
 * and a terms correction moved the money to the corrected charge, where it counts.
 */
export function paidMoneyOf(rows: readonly AllocationHistoryRow[], dayOf: (at: Date) => IsoDate): Map<string, PaidMoney[]> {
  const ofPayment = new Map<string, AllocationHistoryRow[]>();
  for (const a of rows) ofPayment.set(a.paymentId, [...(ofPayment.get(a.paymentId) ?? []), a]);
  const freedAt = new Map([...ofPayment].map(([id, all]) => [id, freedByCreditNoteAt(all) ?? Infinity]));
  /** When the money was first put to this use: a terms correction ends a row and writes its successor at one instant. */
  const since = (paymentId: string, createdAt: Date): Date => {
    const moved = ofPayment.get(paymentId)!.find((a) => !a.byCreditNote && a.releasedAt?.getTime() === createdAt.getTime() && a.createdAt < createdAt);
    return moved ? since(paymentId, moved.createdAt) : createdAt;
  };
  const chains = new Map<string, AllocationHistoryRow[]>();
  for (const a of rows) {
    const key = `${a.receivableId} ${a.paymentId} ${a.createdAt.getTime()}`;
    chains.set(key, [...(chains.get(key) ?? []), a]);
  }
  const out = new Map<string, PaidMoney[]>();
  for (const unsorted of chains.values()) {
    const chain = [...unsorted].sort((a, b) => (a.amountMinor > b.amountMinor ? -1 : a.amountMinor < b.amountMinor ? 1 : 0));
    const minor = chain.reduce((sum, a, i) => sum + (!a.releasedAt ? a.amountMinor : a.byCreditNote ? a.amountMinor - (chain[i + 1]?.amountMinor ?? 0n) : 0n), 0n);
    if (minor <= 0n) continue;
    const { receivableId, paymentId, createdAt, bouncedOn } = chain[0]!;
    const put = since(paymentId, createdAt);
    const from = put.getTime() > freedAt.get(paymentId)! ? dayOf(put) : null;
    const freed = chain.flatMap((a, i) => (a.releasedAt && a.byCreditNote ? [{ at: a.releasedAt, minor: a.amountMinor - (chain[i + 1]?.amountMinor ?? 0n) }] : []));
    out.set(receivableId, [...(out.get(receivableId) ?? []), { paymentId, minor, putAt: put, freed, from, ...(from === null ? {} : { freedAt: new Date(freedAt.get(paymentId)!) }), bouncedOn }]);
  }
  return out;
}

/**
 * MUT-2837: a payment's money whose tax document counts by itself (issued `at`): how much of each use of it counts through
 * the Owed. What was on an Owed by then does, and so does the same money again once a credit note frees it. The rest the
 * document counted itself, wherever it is put and however often a credit note frees it.
 */
export function countsThroughOwed(money: readonly PaidMoney[], at: Date): Map<PaidMoney, bigint> {
  const later = (m: PaidMoney) => !!m.putAt && m.putAt > at;
  const counts = new Map(money.map((m) => [m, later(m) ? 0n : m.minor]));
  const there = new Map(counts);
  const steps = money.flatMap((m) => [
    ...(m.freed ?? []).filter((f) => f.at > at).map((f) => ({ at: f.at, frees: true, m, minor: f.minor })),
    ...(later(m) ? [{ at: m.putAt!, frees: false, m, minor: m.minor }] : []),
  ]);
  let free = 0n;
  for (const s of steps.sort((a, b) => a.at.getTime() - b.at.getTime() || Number(b.frees) - Number(a.frees))) {
    const moved = min(s.minor, s.frees ? there.get(s.m)! : free);
    free += s.frees ? moved : -moved;
    there.set(s.m, there.get(s.m)! + (s.frees ? -moved : moved));
    if (!s.frees) counts.set(s.m, moved);
  }
  return counts;
}

export type OutputOwed = Pick<ReceivableRecord, 'id' | 'currency' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'title' | 'customerId' | 'projectId' | 'postingDate'>;

const min = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sum = (values: Iterable<bigint>): bigint => [...values].reduce((total, v) => total + v, 0n);

/** The order of events on one day: a receipt on the tax invoice's day adds nothing, and one returned or credited the same day nets out. */
const EVENT_ORDER = { INVOICED: 0, PAID: 1, BOUNCED: 2, REDUCED: 3, CREDITED: 4 } as const;
interface VatEvent {
  on: IsoDate;
  kind: keyof typeof EVENT_ORDER;
  /** PAID, BOUNCED and REDUCED: how much. */
  minor: bigint;
  /** PAID: by a tax invoice/receipt, whose VAT stands until a credit note whatever becomes of the money. */
  invoices: boolean;
  /** The document to name on the row, when it is not the Owed. */
  documentId?: string;
  /** REDUCED: the credit, which the row names. */
  credit?: OwedCredit;
  /** PAID and BOUNCED: the money. */
  money?: PaidMoney;
  /** MUT-2871: the shekels of the document behind the event, when it is in another currency. */
  shekels?: Shekels | undefined;
}

function eventsOf({ documents, money, credits = [] }: OutputFacts): VatEvent[] {
  const events: VatEvent[] = credits.map((c) => ({ on: c.on, kind: 'REDUCED', minor: c.minor, invoices: false, credit: c }));
  for (const d of documents) {
    if (d.billsOwed && (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT')) {
      events.push({ on: d.documentDate, kind: 'INVOICED', minor: 0n, invoices: true, shekels: d.shekels, ...(d.credited ? { documentId: d.credited.invoiceId } : {}) });
      if (d.credited) events.push({ on: d.credited.date, kind: 'CREDITED', minor: 0n, invoices: true, documentId: d.credited.noteId, shekels: d.shekels });
    } else if (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT') {
      for (const m of money.filter((x) => d.paymentIds.includes(x.paymentId))) {
        const minor = d.counts ? (d.counts.get(m) ?? 0n) : m.minor;
        if (minor <= 0n) continue;
        // Money a credit note freed is no longer the tax invoice/receipt's that it credited: one issued since stands.
        const invoices = d.docType === 'TAX_INVOICE_RECEIPT' && (!m.freedAt || (!!d.issuedAt && d.issuedAt > m.freedAt));
        const on = m.from !== null && m.from > d.documentDate ? m.from : d.documentDate;
        events.push({ on, kind: 'PAID', minor, invoices, money: m, shekels: d.shekels });
        if (m.bouncedOn !== null) events.push({ on: m.bouncedOn > on ? m.bouncedOn : on, kind: 'BOUNCED', minor, invoices, money: m, shekels: d.shekels });
      }
    }
  }
  return events.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : EVENT_ORDER[a.kind] - EVENT_ORDER[b.kind]));
}

/**
 * The Owed's VAT as dated tax events; null when no document stands behind it (`facts` absent: the posting-date rule
 * applies). A transaction invoice alone gives none.
 *
 * MUT-2836 (ADR-829): what a document counted stays on its date, and a later change counts on its own. So the events are
 * walked in date order, and each adds the difference it makes: the whole Owed while a tax invoice stands, otherwise what
 * was paid on a receipt, and never more than the credits leave of it (MUT-2837). A returned cheque takes its receipt's VAT
 * off on the day of the return, unless a tax invoice stands for the debt: then it is owed all the same. A tax
 * invoice/receipt's stands too, and the money that replaces it adds nothing while it is there.
 */
export function outputVatRowsOf(r: OutputOwed, facts: OutputFacts | undefined): VatRow[] | null {
  if (!facts) return null;
  const vat = r.vatMinor ?? 0n;
  const rows: VatRow[] = [];
  let counted = 0n;
  let countedVat = 0n;
  let standing = 0;
  let paid = 0n;
  let credited = 0n;
  let creditedVat = 0n;
  // What tax invoices/receipts stand for whose cheque was returned, and the money that replaced it, by payment.
  let returned = 0n;
  const replaces = new Map<PaidMoney, bigint>();
  // MUT-2871: an Owed in another currency with a document here counts in shekels: what has been counted in them, and the
  // last document seen, for an event that names none.
  const foreign = r.currency !== 'ILS' ? (facts.documents.find((d) => d.shekels)?.shekels ?? null) : null;
  let counting = { grossMinor: 0n, vatMinor: 0n };
  let last = foreign;
  for (const e of eventsOf(facts)) {
    if (e.shekels) last = e.shekels;
    const first = e.kind === 'INVOICED' && standing === 0;
    if (e.kind === 'INVOICED') standing += 1;
    else if (e.kind === 'CREDITED') standing -= 1;
    else if (e.kind === 'REDUCED') {
      credited += e.minor;
      creditedVat += e.credit!.vatMinor;
    } else if (e.kind === 'BOUNCED') {
      paid -= e.minor;
      // One that replaced another returned cheque adds no second debt: the first one's stands again.
      if (e.invoices) returned += e.minor - (replaces.get(e.money!) ?? 0n);
      replaces.delete(e.money!);
    } else {
      paid += e.minor;
      const replaced = min(e.minor, returned - sum(replaces.values()));
      if (replaced > 0n) replaces.set(e.money!, replaced);
    }
    const owed = r.grossMinor > credited ? r.grossMinor - credited : 0n;
    const next = standing > 0 ? owed : min(owed, paid + returned - sum(replaces.values()));
    const grossMinor = next - counted;
    if (grossMinor === 0n && !first && !e.documentId) continue;
    // The VAT the credits leave, for the part that counts: a credit with no VAT of its own takes none off.
    const vatMinor = (owed > 0n ? ((vat > creditedVat ? vat - creditedVat : 0n) * next) / owed : 0n) - countedVat;
    counted = next;
    countedVat += vatMinor;
    let own = { currency: r.currency, grossMinor, vatMinor };
    if (foreign) {
      const before = counting;
      counting = shekelsCounted(before, { gross: grossMinor, vat: vatMinor, next, standing, note: e.credit?.shekels, source: e.shekels ?? last! });
      own = { currency: 'ILS', grossMinor: counting.grossMinor - before.grossMinor, vatMinor: counting.vatMinor - before.vatMinor };
    }
    const names = e.credit ? { kind: 'credit' as const, id: e.credit.id } : e.documentId ? { kind: 'document' as const, id: e.documentId } : { kind: 'receivable' as const, id: r.id };
    rows.push({
      ...names, side: 'output', date: e.on, currency: own.currency, netMinor: own.grossMinor - own.vatMinor, vatMinor: own.vatMinor, grossMinor: own.grossMinor, title: r.title ?? null, vendor: null, customerId: r.customerId, projectId: r.projectId, taxInvoice: false,
    });
  }
  return rows;
}

export type UnbackedDocument = Pick<IssuedDocumentRecord, 'id' | 'docType' | 'number' | 'documentDate' | 'currency' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'language' | 'jurisdictionPackVersion' | 'customerId' | 'projectId' | 'receivableId' | 'shareReceivableId' | 'paymentId' | 'paymentLines' | 'subtotalMinor' | 'discountMinor' | 'baseCurrency' | 'netBaseMinor' | 'vatBaseMinor' | 'grossBaseMinor'>;

/** The Received a document was issued with (its payment and its payment lines'). */
export function paymentIdsOf(d: Pick<IssuedDocumentRecord, 'paymentId' | 'paymentLines'>): string[] {
  return [...new Set([...(d.paymentId ? [d.paymentId] : []), ...d.paymentLines.flatMap((l) => (l.paymentId ? [l.paymentId] : []))])];
}

/**
 * MUT-1278: a tax invoice or tax invoice/receipt with no Owed of its own or shared: money received with no client takes
 * such a 320 (MUT-660 N1: linked, nothing posted), and MUT-2167 (ADR-644) a 305 issued for a receipt's amount (linked to
 * the receipt's Received, nothing posted; the receipt itself carries no VAT), counted on the 305's date: the VAT period the
 * accountant is still to confirm. It counts by itself, for what its money had not paid an Owed by then (`paidOwedBy`);
 * that part counts through the Owed (`outputVatRowsOf`). So neither counts twice, and money put on an Owed later moves no
 * VAT (MUT-2837).
 */
export function countedByItself(d: Pick<UnbackedDocument, 'docType' | 'receivableId' | 'shareReceivableId'>): boolean {
  return (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT') && d.receivableId === null && d.shareReceivableId === null;
}

/**
 * How much of these payments counts through an Owed (`money`, from `paidMoneyOf`) because it was there at `at`; on one
 * without VAT (`hasVat`), nothing does (MUT-2841). It is read from the use the Owed itself counts, so the two always add up
 * to the document: after a terms correction that is the corrected charge, with its VAT and its amount.
 */
export function paidOwedBy(money: ReadonlyMap<string, readonly PaidMoney[]>, paymentIds: readonly string[], at: Date, hasVat: (receivableId: string) => boolean = () => true): bigint {
  const there = [...money].flatMap(([id, uses]) => (hasVat(id) ? uses : [])).filter((m) => paymentIds.includes(m.paymentId) && !(m.putAt && m.putAt > at));
  return sum(there.map((m) => m.minor - sum((m.freed ?? []).filter((f) => f.at <= at).map((f) => f.minor))));
}

/** MUT-1278: such a document's output VAT: the document's own net, VAT and gross, on its date, less `elsewhereMinor` of it that counts through an Owed. Its title is how it was printed ("Tax invoice/receipt 12"). */
export function outputVatRowOfDocument(d: UnbackedDocument, elsewhereMinor = 0n): VatRow {
  const language: DocumentLanguage = (DOCUMENT_LANGUAGES as readonly string[]).includes(d.language) ? (d.language as DocumentLanguage) : 'ar';
  const shekels = shekelsOf(d);
  const total = shekels ? shekels.baseGrossMinor : d.grossMinor;
  const vatTotal = shekels ? shekels.baseVatMinor : d.vatMinor;
  const elsewhere = shekels ? scaled(elsewhereMinor, d.grossMinor, total) : elsewhereMinor;
  const grossMinor = total - min(elsewhere, total);
  const vatMinor = grossMinor === total ? vatTotal : (vatTotal * grossMinor) / total;
  return {
    kind: 'document', id: d.id, side: 'output', date: d.documentDate, currency: shekels ? 'ILS' : d.currency, netMinor: grossMinor - vatMinor, vatMinor, grossMinor, title: `${docTypeTitle(language, d.docType, d.jurisdictionPackVersion)} ${d.number}`, vendor: null, customerId: d.customerId, projectId: d.projectId, taxInvoice: false,
  };
}

/** MUT-2194: a credit note that posted nothing to the ledger (its 305 documents a receipt): it takes its own VAT off, on its date. */
export function outputVatRowOfCreditNote(d: UnbackedDocument): VatRow {
  const row = outputVatRowOfDocument(d);
  return { ...row, netMinor: -row.netMinor!, vatMinor: -row.vatMinor!, grossMinor: -row.grossMinor };
}
