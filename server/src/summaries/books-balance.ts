import { billOutstanding, type BillMoney } from '../bills/state.js';
import { rolesOf } from '../income/amount-backing.js';
import type { PaymentRequestFacts } from '../issuing/payment-request.js';
import type { ReceivableRecord } from '../repositories/ports.js';
import { outstandingOf } from './compute.js';
import type { VatBlock } from './vat-summary.js';

/**
 * MUT-2071 (epic MUT-2025; Basel 2026-12-15, option A): a business client's balances on the accountant's desk, per
 * currency, as the books read them. Pure.
 *
 *  - **receivables**: what is left on the Owed a tax invoice or tax invoice/receipt bills (after paid, credits and
 *    write-offs, `outstandingOf`). An Owed billed only by a transaction invoice is not a receivable;
 *  - **billedWithoutTaxInvoice**: what is left on each live transaction invoice that is unpaid or partly paid (its
 *    gross less what its 320s and 400s cover, MUT-662). Once a tax invoice/receipt covers it, it leaves this line;
 *  - **payables**: what is left on open bills (`billOutstanding`);
 *  - the period's **outputVat**, **inputVat** and **inputVatWithTaxInvoice**: the VAT summary's own blocks.
 *
 * Never summed across currencies (ADR-004). A currency shows when any of its figures is not zero.
 */
export interface BooksBalanceSources {
  /** The Owed that a 305 or 320 bills (the loader reads them by those documents' `receivableId`). */
  taxInvoicedOwed: ReadonlyArray<Pick<ReceivableRecord, 'id' | 'currency' | 'grossMinor' | 'paidMinor' | 'creditedMinor' | 'writtenOffMinor'>>;
  /** Live transaction invoices with their MUT-662 facts. */
  requests: ReadonlyArray<{ currency: string; grossMinor: bigint; facts: Pick<PaymentRequestFacts, 'status' | 'coveredMinor'> }>;
  bills: ReadonlyArray<BillMoney & { currency: string }>;
  vat: readonly VatBlock[];
}

export interface BooksBalanceBlock {
  currency: string;
  receivablesMinor: bigint;
  billedWithoutTaxInvoiceMinor: bigint;
  payablesMinor: bigint;
  outputVatMinor: bigint;
  inputVatMinor: bigint;
  inputVatWithTaxInvoiceMinor: bigint;
}

/** A document whose Owed counts as a receivable: it bills, and it is a tax document (a 305 or a 320, never a 300). */
export function billsAsTaxDocument(docType: string): boolean {
  return rolesOf(docType).includes('BILLS') && docType !== 'PAYMENT_REQUEST';
}

/** What a transaction invoice still asks for while it stands open or partly paid; 0 otherwise. */
export function requestLeftMinor(r: { grossMinor: bigint; facts: Pick<PaymentRequestFacts, 'status' | 'coveredMinor'> }): bigint {
  if (r.facts.status !== 'UNPAID' && r.facts.status !== 'PARTLY_PAID') return 0n;
  const left = r.grossMinor - r.facts.coveredMinor;
  return left > 0n ? left : 0n;
}

export function booksBalance(sources: BooksBalanceSources): BooksBalanceBlock[] {
  const blocks = new Map<string, BooksBalanceBlock>();
  const block = (currency: string) => {
    let b = blocks.get(currency);
    if (!b) blocks.set(currency, (b = { currency, receivablesMinor: 0n, billedWithoutTaxInvoiceMinor: 0n, payablesMinor: 0n, outputVatMinor: 0n, inputVatMinor: 0n, inputVatWithTaxInvoiceMinor: 0n }));
    return b;
  };
  const seen = new Set<string>();
  for (const r of sources.taxInvoicedOwed) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const left = outstandingOf(r);
    if (left > 0n) block(r.currency).receivablesMinor += left;
  }
  for (const r of sources.requests) {
    const left = requestLeftMinor(r);
    if (left > 0n) block(r.currency).billedWithoutTaxInvoiceMinor += left;
  }
  for (const b of sources.bills) {
    const left = billOutstanding(b);
    if (left > 0n) block(b.currency).payablesMinor += left;
  }
  for (const v of sources.vat) {
    if (v.outputVatMinor === 0n && v.inputVatMinor === 0n) continue;
    Object.assign(block(v.currency), { outputVatMinor: v.outputVatMinor, inputVatMinor: v.inputVatMinor, inputVatWithTaxInvoiceMinor: v.inputVatWithTaxInvoiceMinor });
  }
  return [...blocks.values()].sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
}
