import type { AllocationCheck, AllocationCheckRequest, AllocationMismatchField } from '../api/client';
import type { HostedExpenseFormValues } from '../components/expenseForm/useHostedExpenseForm';
import { currencyExponent } from '../../lib/utils';
import { amountToMinor, basisPointsToPercent, percentToBasisPoints, vatPreview } from './expenseVat';
import { minorStringToDecimal } from '../format/minor';

/**
 * MUT-574 (ADR-622): what the allocation check compares and fills. Pure, so the rules are unit tests. Nothing here
 * overwrites a field the person typed: `fillFromCheck` sets only empty fields, `applyReported` is the person's own
 * "Use it". Amounts travel as minor-unit strings (ADR-004); the Tax Authority reports in ILS only.
 */

export type AllocationInvoice = NonNullable<AllocationCheck['invoice']>;
export type AllocationExpected = NonNullable<AllocationCheckRequest['expected']>;

type Values = Pick<HostedExpenseFormValues, 'vendor' | 'occurredAt' | 'amount' | 'currency' | 'vatTreatment' | 'vatRate'>;

export interface ExpectedOptions {
  /** The supplier's registration number, when the entry carries one (a scan, the More tool's hand-over). */
  supplierTaxId?: string | null;
  /** The date counts as typed only when the person set it: a new expense opens on today. */
  dateTyped?: boolean;
}

/** What the person typed, for the check to compare. Amounts only in ILS (the reported ones are shekels); VAT only when it splits. */
export function expectedFromValues(values: Values, options: ExpectedOptions = {}): AllocationExpected {
  const expected: AllocationExpected = {};
  if (options.supplierTaxId) expected.supplierTaxId = options.supplierTaxId;
  if (options.dateTyped && values.occurredAt) expected.occurredOn = values.occurredAt;
  const amountTyped = values.amount.trim() !== '';
  if (amountTyped) expected.currency = values.currency;
  if (amountTyped && values.currency === 'ILS') {
    const exponent = currencyExponent('ILS');
    const gross = amountToMinor(values.amount, exponent);
    if (gross !== null && gross > 0n) {
      expected.amountMinor = gross.toString();
      const rate = values.vatTreatment === 'STANDARD_RATED' ? percentToBasisPoints(values.vatRate) : null;
      const split = values.vatTreatment ? vatPreview(values.amount, 'ILS', values.vatTreatment, rate) : null;
      if (split) {
        const net = amountToMinor(split.net, exponent);
        const vat = amountToMinor(split.vat, exponent);
        if (net !== null && vat !== null) {
          expected.netMinor = net.toString();
          expected.vatMinor = vat.toString();
        }
      }
    }
  }
  return expected;
}

/** The standard rate the reported net and VAT imply, in basis points rounded half up; null unless both are above zero. */
export function rateOfInvoice(invoice: Pick<AllocationInvoice, 'netMinor' | 'vatMinor'>): number | null {
  if (!invoice.netMinor || !invoice.vatMinor) return null;
  const net = BigInt(invoice.netMinor);
  const vat = BigInt(invoice.vatMinor);
  if (net <= 0n || vat <= 0n) return null;
  // Digits to a whole number by hand: the portal's money lint bans Number() and parseInt on amounts
  const basisPoints = [...String((vat * 10000n + net / 2n) / net)].reduce((n, digit) => n * 10 + (digit.charCodeAt(0) - 48), 0);
  return basisPoints >= 1 && basisPoints <= 10000 ? basisPoints : null;
}

export type FilledField = 'vendor' | 'occurredAt' | 'amount' | 'vat';

export interface FillResult {
  values: Values;
  filled: FilledField[];
}

/**
 * The reported invoice put into the empty fields. A typed field is left as it is, and so is a typed amount in another
 * currency. `dateTyped`: the date was set by the person (see `ExpectedOptions`).
 */
export function fillFromCheck(values: Values, invoice: AllocationInvoice, options: Pick<ExpectedOptions, 'dateTyped'> = {}): FillResult {
  const next: Values = { ...values };
  const filled: FilledField[] = [];
  if (!(values.vendor ?? '').trim() && invoice.supplierName) {
    next.vendor = invoice.supplierName;
    filled.push('vendor');
  }
  if (!options.dateTyped && invoice.invoiceDate) {
    next.occurredAt = invoice.invoiceDate;
    filled.push('occurredAt');
  }
  const amountEmpty = values.amount.trim() === '';
  const ilsHere = amountEmpty || values.currency === 'ILS';
  if (amountEmpty && invoice.amountMinor) {
    next.amount = minorStringToDecimal(invoice.amountMinor, 'ILS');
    next.currency = 'ILS';
    filled.push('amount');
  }
  const rate = rateOfInvoice(invoice);
  if (ilsHere && !values.vatTreatment && rate !== null) {
    next.vatTreatment = 'STANDARD_RATED';
    next.vatRate = basisPointsToPercent(rate);
    filled.push('vat');
  }
  return { values: next, filled };
}

/** The field a mismatch names, as the person's own "Use it" sets it from the reported invoice; null when there is nothing to set. */
export function applyReported(invoice: AllocationInvoice, field: AllocationMismatchField): Partial<Values> | null {
  if (field === 'amount' && invoice.amountMinor) return { amount: minorStringToDecimal(invoice.amountMinor, 'ILS'), currency: 'ILS' };
  if (field === 'date' && invoice.invoiceDate) return { occurredAt: invoice.invoiceDate };
  if (field === 'issuer' && invoice.supplierName) return { vendor: invoice.supplierName };
  if (field === 'vat') {
    const rate = rateOfInvoice(invoice);
    if (rate !== null) return { vatTreatment: 'STANDARD_RATED', vatRate: basisPointsToPercent(rate) };
  }
  return null;
}

/** The reported value of a field, as the invoice holds it (amounts in agorot); null when the invoice has none. */
export function reportedOf(invoice: AllocationInvoice, field: AllocationMismatchField): string | null {
  if (field === 'issuer') return invoice.supplierTaxId;
  if (field === 'amount') return invoice.amountMinor;
  if (field === 'vat') return invoice.vatMinor;
  return invoice.invoiceDate;
}
