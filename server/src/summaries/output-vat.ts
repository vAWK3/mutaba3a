import type { IsoDate } from '../dates.js';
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

export interface OutputDocument {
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
}

function eventsOf({ documents, money, credits = [] }: OutputFacts): VatEvent[] {
  const events: VatEvent[] = credits.map((c) => ({ on: c.on, kind: 'REDUCED', minor: c.minor, invoices: false, credit: c }));
  for (const d of documents) {
    if (d.billsOwed && (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT')) {
      events.push({ on: d.documentDate, kind: 'INVOICED', minor: 0n, invoices: true, ...(d.credited ? { documentId: d.credited.invoiceId } : {}) });
      if (d.credited) events.push({ on: d.credited.date, kind: 'CREDITED', minor: 0n, invoices: true, documentId: d.credited.noteId });
    } else if (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT') {
      for (const m of money.filter((x) => d.paymentIds.includes(x.paymentId))) {
        const minor = d.counts ? (d.counts.get(m) ?? 0n) : m.minor;
        if (minor <= 0n) continue;
        // Money a credit note freed is no longer the tax invoice/receipt's that it credited: one issued since stands.
        const invoices = d.docType === 'TAX_INVOICE_RECEIPT' && (!m.freedAt || (!!d.issuedAt && d.issuedAt > m.freedAt));
        const on = m.from !== null && m.from > d.documentDate ? m.from : d.documentDate;
        events.push({ on, kind: 'PAID', minor, invoices, money: m });
        if (m.bouncedOn !== null) events.push({ on: m.bouncedOn > on ? m.bouncedOn : on, kind: 'BOUNCED', minor, invoices, money: m });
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
  for (const e of eventsOf(facts)) {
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
    const names = e.credit ? { kind: 'credit' as const, id: e.credit.id } : e.documentId ? { kind: 'document' as const, id: e.documentId } : { kind: 'receivable' as const, id: r.id };
    rows.push({
      ...names, side: 'output', date: e.on, currency: r.currency, netMinor: grossMinor - vatMinor, vatMinor, grossMinor, title: r.title ?? null, vendor: null, customerId: r.customerId, projectId: r.projectId, taxInvoice: false,
    });
  }
  return rows;
}

export type UnbackedDocument = Pick<IssuedDocumentRecord, 'id' | 'docType' | 'number' | 'documentDate' | 'currency' | 'netMinor' | 'vatMinor' | 'grossMinor' | 'language' | 'jurisdictionPackVersion' | 'customerId' | 'projectId' | 'receivableId' | 'shareReceivableId' | 'paymentId' | 'paymentLines'>;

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

/** How much of these payments was on an Owed with VAT (`hasVat`) at `at`; on one without, nothing counts there (MUT-2841). What an Undo took off never was; a terms correction moved it and it still is. */
export function paidOwedBy(rows: readonly AllocationHistoryRow[], paymentIds: readonly string[], at: Date, hasVat: (receivableId: string) => boolean = () => true): bigint {
  // A partial release leaves a smaller row with the same `createdAt`: the larger one is what was there.
  const live = new Map<string, bigint>();
  for (const a of rows) {
    if (!paymentIds.includes(a.paymentId) || !hasVat(a.receivableId) || a.createdAt > at || (a.releasedAt && a.releasedAt <= at)) continue;
    const undone = a.releasedAt && !a.byCreditNote && !rows.some((b) => b.paymentId === a.paymentId && b.createdAt.getTime() === a.releasedAt!.getTime());
    if (undone) continue;
    const key = `${a.receivableId} ${a.paymentId} ${a.createdAt.getTime()}`;
    if (a.amountMinor > (live.get(key) ?? 0n)) live.set(key, a.amountMinor);
  }
  return [...live.values()].reduce((sum, m) => sum + m, 0n);
}

/** MUT-1278: such a document's output VAT: the document's own net, VAT and gross, on its date, less `elsewhereMinor` of it that counts through an Owed. Its title is how it was printed ("Tax invoice/receipt 12"). */
export function outputVatRowOfDocument(d: UnbackedDocument, elsewhereMinor = 0n): VatRow {
  const language: DocumentLanguage = (DOCUMENT_LANGUAGES as readonly string[]).includes(d.language) ? (d.language as DocumentLanguage) : 'ar';
  const grossMinor = d.grossMinor - min(elsewhereMinor, d.grossMinor);
  const vatMinor = grossMinor === d.grossMinor ? d.vatMinor : (d.vatMinor * grossMinor) / d.grossMinor;
  return {
    kind: 'document', id: d.id, side: 'output', date: d.documentDate, currency: d.currency, netMinor: grossMinor - vatMinor, vatMinor, grossMinor, title: `${docTypeTitle(language, d.docType, d.jurisdictionPackVersion)} ${d.number}`, vendor: null, customerId: d.customerId, projectId: d.projectId, taxInvoice: false,
  };
}

/** MUT-2194: a credit note that posted nothing to the ledger (its 305 documents a receipt): it takes its own VAT off, on its date. */
export function outputVatRowOfCreditNote(d: UnbackedDocument): VatRow {
  const row = outputVatRowOfDocument(d);
  return { ...row, netMinor: -d.netMinor, vatMinor: -d.vatMinor, grossMinor: -d.grossMinor };
}
