import type { BillRecord, CreditInPeriod, ExpenseRecord, ReceivableRecord, SupplierCreditOnTarget } from '../repositories/ports.js';
import { supplierCreditVatEffect } from '../supplier-credits/vat-effect.js';
import { isClosedDate } from '../close/period.js';
import type { IsoDate } from '../dates.js';

/**
 * MUT-313 (firm-books §7, D9, D11): the VAT summary for the accountant. Invoice basis, per currency, never summed:
 *  - output (on sales): MUT-2076: the VAT of an Owed counts on its tax event (the tax invoice's date, or a receipt's
 *    when the payment came first), never from a transaction invoice (`output-vat.ts`); an Owed with no document counts
 *    on its posting date. An Owed the person recorded with a VAT
 *    choice (MUT-2028) is no tax event until its tax invoice. Less the VAT of receivable credit notes issued in
 *    the period (MUT-1199, Basel: net them in the period they are issued; a credit is its own row with negative amounts);
 *  - input (on purchases): the VAT on bills by issue date, plus the VAT on APPROVED expenses that no bill payment posted
 *    (a bill's payment posts an expense for the same money; counting both would count a paid bill's VAT twice);
 *  - unrecorded: a bill or an expense counted in a period that has no VAT recorded (treatment unknown), listed apart;
 *  - difference: output minus input.
 *  - MUT-2029: input VAT split by its document: with a tax invoice (a TAX_INVOICE or TAX_INVOICE_RECEIPT filed to the bill
 *    or expense, `isTaxInvoiceKind`) or without one. The two always add up to input; no figure is dropped (which VAT is
 *    claimed is the accountant's call).
 * Deleted, reversed (a reversed payment deletes the expense it posted), PENDING and REJECTED rows never reach here: the
 * route reads through the stores' own filters. The summary is a figure for the accountant, never a return.
 */

export type VatSide = 'output' | 'input' | 'unrecorded';
/** MUT-1278: `document`, an issued 305/320 that no Owed stands behind (`output-vat.ts`). */
export type VatRowKind = 'receivable' | 'credit' | 'bill' | 'expense' | 'document';

export interface VatRow {
  kind: VatRowKind;
  id: string;
  side: VatSide;
  date: IsoDate;
  currency: string;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  grossMinor: bigint;
  title: string | null;
  /** The vendor as typed (a bill or an expense); null for a receivable. */
  vendor: string | null;
  customerId: string | null;
  projectId: string | null;
  /** MUT-2029: an input row whose bill or expense has a tax invoice filed to it. False on every other row. */
  taxInvoice: boolean;
}

export interface VatBlock {
  currency: string;
  outputVatMinor: bigint;
  inputVatMinor: bigint;
  /** MUT-2029: input VAT backed by a tax invoice, and the rest; they add up to `inputVatMinor`. */
  inputVatWithTaxInvoiceMinor: bigint;
  inputVatWithoutTaxInvoiceMinor: bigint;
  differenceMinor: bigint;
  unrecordedCount: number;
}

export interface VatSources {
  receivables: readonly ReceivableRecord[];
  /** MUT-1199: credits issued in the period (effective date) on live receivables, with VAT. */
  credits?: readonly CreditInPeriod[];
  bills: readonly BillRecord[];
  /** APPROVED expenses of the period (the route filters); bill-posted ones are dropped here. */
  expenses: readonly ExpenseRecord[];
  /** MUT-1800 (plan T8): supplier credits applied in the period. Their VAT effect is the seam's (MUT-1811); v1 adds nothing. */
  supplierCredits?: readonly SupplierCreditOnTarget[];
  /** MUT-2029: the bills and expenses with a tax invoice filed to them (ids). Absent = none. */
  taxInvoiceIds?: ReadonlySet<string>;
  /**
   * MUT-2076: output rows the loader dated by tax event (`outputVatRowsOf`), for the Owed a document stands behind. Added
   * to the rows of `receivables`, which are then only the Owed with no document (counted on their posting date).
   */
  outputRows?: readonly VatRow[];
}

/**
 * MUT-2028: an Owed recorded with the person's VAT choice (`pricesIncludeVat` set): its VAT is no tax event. A tax
 * invoice taking it over clears the mark (both stores), so the document's receivable counts as before.
 */
function isOwedVatSplit(r: { pricesIncludeVat?: boolean | null }): boolean {
  return r.pricesIncludeVat !== null && r.pricesIncludeVat !== undefined;
}

export function vatRowsOf({ receivables, credits = [], bills, expenses, supplierCredits = [], taxInvoiceIds = new Set(), outputRows = [] }: VatSources): VatRow[] {
  const rows: VatRow[] = [...outputRows];
  for (const r of receivables) {
    // MUT-2028 (ADR-621): an Owed the person split VAT on is no tax event; its tax invoice is (a 305 takes it over and
    // clears the mark).
    if (isOwedVatSplit(r)) continue;
    rows.push({ kind: 'receivable', id: r.id, side: 'output', date: r.postingDate, currency: r.currency, netMinor: r.netMinor, vatMinor: r.vatMinor, grossMinor: r.grossMinor, title: r.title ?? null, vendor: null, customerId: r.customerId, projectId: r.projectId, taxInvoice: false });
  }
  for (const { credit: c, receivable: r } of credits) {
    if (isOwedVatSplit(r)) continue;
    rows.push({ kind: 'credit', id: c.id, side: 'output', date: c.effectiveDate, currency: r.currency, netMinor: -c.netMinor, vatMinor: -c.vatMinor, grossMinor: -c.amountMinor, title: r.title ?? null, vendor: null, customerId: r.customerId, projectId: r.projectId, taxInvoice: false });
  }
  for (const b of bills) {
    const recorded = b.vatTreatment !== null && b.vatMinor !== null;
    rows.push({ kind: 'bill', id: b.id, side: recorded ? 'input' : 'unrecorded', date: b.issueDate, currency: b.currency, netMinor: b.netMinor, vatMinor: b.vatMinor, grossMinor: b.grossMinor, title: b.title, vendor: b.vendor, customerId: null, projectId: null, taxInvoice: recorded && taxInvoiceIds.has(b.id) });
  }
  for (const e of expenses) {
    if (e.billPaymentId) continue;
    const recorded = e.vatTreatment !== null && e.vatMinor !== null;
    rows.push({ kind: 'expense', id: e.id, side: recorded ? 'input' : 'unrecorded', date: e.occurredOn, currency: e.currency, netMinor: e.netMinor, vatMinor: e.vatMinor, grossMinor: e.amountMinor, title: e.title, vendor: e.vendor, customerId: e.customerId, projectId: e.projectId, taxInvoice: recorded && taxInvoiceIds.has(e.id) });
  }
  for (const { credit, application } of supplierCredits) {
    // D2 pending the accountant: NONE adds no row. MUT-1811 turns an effect into a negative input row here.
    const effect = supplierCreditVatEffect(credit, application);
    if (effect.kind !== 'NONE') throw new Error('supplier credit VAT effects arrive with MUT-1811');
  }
  return rows;
}

/** One block per currency that has a row, sorted by code. */
export function vatBlocks(rows: readonly VatRow[]): VatBlock[] {
  const blocks = new Map<string, VatBlock>();
  for (const row of rows) {
    const block = blocks.get(row.currency) ?? { currency: row.currency, outputVatMinor: 0n, inputVatMinor: 0n, inputVatWithTaxInvoiceMinor: 0n, inputVatWithoutTaxInvoiceMinor: 0n, differenceMinor: 0n, unrecordedCount: 0 };
    if (row.side === 'output') block.outputVatMinor += row.vatMinor ?? 0n;
    else if (row.side === 'input') {
      block.inputVatMinor += row.vatMinor ?? 0n;
      if (row.taxInvoice) block.inputVatWithTaxInvoiceMinor += row.vatMinor ?? 0n;
      else block.inputVatWithoutTaxInvoiceMinor += row.vatMinor ?? 0n;
    } else block.unrecordedCount += 1;
    blocks.set(row.currency, block);
  }
  return [...blocks.values()].map((b) => ({ ...b, differenceMinor: b.outputVatMinor - b.inputVatMinor })).sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

/** Newest first; the kind and id keep the order total, so a cursor is exact. */
export function compareVatRows(a: VatRow, b: VatRow): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.kind !== b.kind) return a.kind < b.kind ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

export const vatCursorOf = (row: Pick<VatRow, 'date' | 'kind' | 'id'>): string => Buffer.from(`${row.date}|${row.kind}|${row.id}`).toString('base64url');

/** The rows after `cursor` (a row the list ended on); an unreadable cursor starts from the top. */
export function pageVatRows(sorted: readonly VatRow[], cursor: string | undefined, limit: number): { items: VatRow[]; nextCursor: string | null } {
  let start = 0;
  if (cursor) {
    const [date, kind, id] = Buffer.from(cursor, 'base64url').toString().split('|');
    if (date && kind && id) start = sorted.findIndex((r) => compareVatRows(r, { date, kind, id } as VatRow) > 0);
    if (start < 0) start = sorted.length;
  }
  const items = sorted.slice(start, start + limit);
  const last = items[items.length - 1];
  return { items, nextCursor: last && start + limit < sorted.length ? vatCursorOf(last) : null };
}

/** D11: every month of the period is closed (the watermark reaches the period's last day). */
export function periodClosed(closedThrough: string | null | undefined, to: IsoDate): boolean {
  return isClosedDate(closedThrough, to);
}
