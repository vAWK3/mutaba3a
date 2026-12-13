import { ALLOCATION_NUMBER_DIGITS } from '../allocation-number.js';
import type { InvoiceDetailsAnswer, ReportedInvoice } from './client.js';
import { accessTokenFor, type TaxAuthorityDeps } from './service.js';

/**
 * MUT-574 (ADR-553): check a received allocation number with the Tax Authority's Invoice Information service, and the
 * fill it answers. The profile is the customer (its own consent reads only invoices issued to it). Nothing here writes:
 * a mismatch is answered next to the reported values, never applied.
 */

export type AllocationField = 'issuer' | 'amount' | 'vat' | 'date';
export type CheckStatus = 'checked' | 'mismatch' | 'couldnt_check';
export type CouldntCheckReason = 'unknown' | 'unavailable' | 'reconnect' | 'needs_supplier';

/** What the person has; an absent field is not compared. Amounts in minor units of `currency`. */
export interface ExpectedInvoice {
  supplierTaxId?: string | null;
  occurredOn?: string | null;
  currency?: string | null;
  amountMinor?: bigint | null;
  netMinor?: bigint | null;
  vatMinor?: bigint | null;
}

export interface Mismatch {
  field: AllocationField;
  expected: string;
  reported: string;
}

/** The fill: what the Tax Authority reported, in our terms (agorot, the 9 digits an expense stores). */
export interface AllocationFill {
  allocationNumber: string;
  supplierTaxId: string | null;
  invoiceType: number | null;
  referenceNumber: string | null;
  invoiceDate: string | null;
  currency: 'ILS';
  amountMinor: bigint | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
}

export interface AllocationCheckResult {
  status: CheckStatus;
  reason: CouldntCheckReason | null;
  mismatches: Mismatch[];
  invoice: AllocationFill | null;
}

/** The service takes the full number (up to 30) or its 9 rightmost digits. */
const LOOKUP_MAX_DIGITS = 30;
/** The same separators MUT-557's reader drops: spaces, any dash, a Hebrew PDF's direction marks. */
const SEPARATORS = /[\s\-‐-―−﹣－‎‏‪-‮⁦-⁩]/g;
/** Shekel amounts come as decimals; one agora either way is rounding, not a different invoice. */
const ROUNDING_TOLERANCE_MINOR = 1n;

/** 9 to 30 ASCII digits after the separators are dropped; null otherwise. */
export function normalizeLookupNumber(raw: string): string | null {
  const digits = raw.replace(SEPARATORS, '');
  return new RegExp(`^[0-9]{${ALLOCATION_NUMBER_DIGITS},${LOOKUP_MAX_DIGITS}}$`).test(digits) ? digits : null;
}

const toMinor = (shekels: number | null): bigint | null => (shekels === null ? null : BigInt(Math.round(shekels * 100)));
const differs = (a: bigint, b: bigint) => (a > b ? a - b : b - a) > ROUNDING_TOLERANCE_MINOR;
const digitsOf = (value: string) => value.replace(/\D/g, '').replace(/^0+/, '');

/** Each field the person's invoice and the reported one disagree on, in a fixed order. */
export function compareAllocation(expected: ExpectedInvoice, reported: ReportedInvoice): Mismatch[] {
  const out: Mismatch[] = [];
  if (expected.supplierTaxId && reported.vatNumber !== null && digitsOf(expected.supplierTaxId) !== String(reported.vatNumber)) {
    out.push({ field: 'issuer', expected: expected.supplierTaxId, reported: String(reported.vatNumber) });
  }
  // The Tax Authority reports shekels: an amount in another currency is not compared.
  if (expected.currency === 'ILS') {
    const gross = toMinor(reported.paymentAmountIncludingVat);
    const net = toMinor(reported.paymentAmount);
    if (expected.amountMinor != null && gross !== null) {
      if (differs(expected.amountMinor, gross)) out.push({ field: 'amount', expected: String(expected.amountMinor), reported: String(gross) });
    } else if (expected.netMinor != null && net !== null && differs(expected.netMinor, net)) {
      out.push({ field: 'amount', expected: String(expected.netMinor), reported: String(net) });
    }
    const vat = toMinor(reported.vatAmount);
    if (expected.vatMinor != null && vat !== null && differs(expected.vatMinor, vat)) out.push({ field: 'vat', expected: String(expected.vatMinor), reported: String(vat) });
  }
  if (expected.occurredOn && reported.invoiceDate && expected.occurredOn !== reported.invoiceDate) out.push({ field: 'date', expected: expected.occurredOn, reported: reported.invoiceDate });
  return out;
}

export function fillOf(lookupNumber: string, reported: ReportedInvoice): AllocationFill {
  return {
    allocationNumber: lookupNumber.slice(-ALLOCATION_NUMBER_DIGITS),
    supplierTaxId: reported.vatNumber === null ? null : String(reported.vatNumber),
    invoiceType: reported.invoiceType,
    referenceNumber: reported.referenceNumber,
    invoiceDate: reported.invoiceDate,
    currency: 'ILS',
    amountMinor: toMinor(reported.paymentAmountIncludingVat),
    netMinor: toMinor(reported.paymentAmount),
    vatMinor: toMinor(reported.vatAmount),
  };
}

const couldntCheck = (reason: CouldntCheckReason): AllocationCheckResult => ({ status: 'couldnt_check', reason, mismatches: [], invoice: null });

/**
 * One check: a token (none → `not_connected`, and nothing is sent), the details, and once more with the supplier's
 * number when v1 asks for it. `allocationNumber` is already normalised (`normalizeLookupNumber`).
 */
export async function checkAllocation(
  deps: TaxAuthorityDeps,
  input: { organizationId: string; customerVatNumber: number; allocationNumber: string; expected: ExpectedInvoice; now: Date },
): Promise<AllocationCheckResult | 'not_connected'> {
  const token = await accessTokenFor(deps, input.organizationId, input.now);
  if (!token) return 'not_connected';
  const supplier = input.expected.supplierTaxId ? Number(digitsOf(input.expected.supplierTaxId)) : null;
  const ask = async (vatNumber: number | null): Promise<InvoiceDetailsAnswer> => {
    try {
      return await deps.client.invoiceDetails(token, { customerVatNumber: input.customerVatNumber, confirmationNumber: input.allocationNumber, ...(vatNumber !== null ? { vatNumber } : {}) });
    } catch {
      return { kind: 'unavailable', status: null, message: null };
    }
  };
  let answer = await ask(null);
  if (answer.kind === 'needs_supplier' && supplier !== null && Number.isSafeInteger(supplier) && supplier > 0) answer = await ask(supplier);
  switch (answer.kind) {
    case 'found': {
      const mismatches = compareAllocation(input.expected, answer.invoice);
      return { status: mismatches.length > 0 ? 'mismatch' : 'checked', reason: null, mismatches, invoice: fillOf(input.allocationNumber, answer.invoice) };
    }
    case 'needs_supplier':
      return couldntCheck('needs_supplier');
    case 'not_found':
      return couldntCheck('unknown');
    case 'unauthorized':
      return couldntCheck('reconnect');
    case 'unavailable':
      return couldntCheck('unavailable');
  }
}
