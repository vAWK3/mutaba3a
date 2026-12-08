import { moneyIn } from '../../receipts/extract/amounts.js';
import { hasKeyword, INCLUSIVE, NOT_TOTAL, REGISTRATION, SUBTOTAL, TOTAL, VAT } from '../../receipts/extract/keywords.js';
import type { Row } from '../../receipts/extract/types.js';
import type { SuggestedField, SuggestionSource } from '../../repositories/ports.js';
import { currencyExponent, isSupportedCurrency } from '../../money.js';

/**
 * MUT-507: an invoice's net, VAT and gross, and its VAT rate. The receipts reader gives the gross and, when something
 * confirms it, the VAT (ADR-199, QR first, MUT-490). It confirms a VAT only at a known rate, and an invoice at another
 * rate is exactly what must be flagged, so the net and the VAT rows are also read here; when two of the three amounts
 * are printed, the third is derived. All in bigint minor units: never a floating amount. Pure.
 */

/** A labelled amount on its row is a strong sign, a little under the receipts reader's confirmed VAT. */
const RULE_PRINTED = 0.85;
/** A VAT above this share of the net (percent) is another amount, not the VAT (as the receipts reader's 30% cap). */
const MAX_VAT_PERCENT = 30n;
const PERCENT = 100n;
const BASIS = 10_000n;
/** One minor unit of rounding either way still agrees with a rate. */
const ROUNDING = 1n;

export interface Amount {
  minor: bigint;
  source: SuggestionSource;
  confidence: number;
}

export interface MoneyFieldsInput {
  rows: readonly Row[];
  source: SuggestionSource;
  currency: SuggestedField<string> | null;
  gross: SuggestedField<string> | null;
  vat: SuggestedField<string> | null;
  vatRate: SuggestedField<number> | null;
  /** The standard rates (basis points) the document may charge: the document date's, or every rate the jurisdiction had. */
  standardRates: readonly number[];
}

export interface MoneyFields {
  net: Amount | null;
  vat: Amount | null;
  gross: Amount | null;
  vatRate: { basisPoints: number; source: SuggestionSource; confidence: number } | null;
  rateUnusual: boolean;
}

const INVOICE_WORD = /invoice|חשבונית|فاتورة/;
const ZERO_RATE = /(?<![\d.])0(?:\.0+)?\s*%/;
const RATE = /(\d{1,2}(?:\.\d{1,2})?)\s*%|%\s*(\d{1,2}(?:\.\d{1,2})?)/;

const isNetRow = (row: Row) => hasKeyword(row.folded, SUBTOTAL) && !ZERO_RATE.test(row.text);
const isVatRow = (row: Row) =>
  hasKeyword(row.folded, VAT) && !hasKeyword(row.folded, INCLUSIVE) && !hasKeyword(row.folded, NOT_TOTAL) && !hasKeyword(row.folded, REGISTRATION) && !hasKeyword(row.folded, TOTAL) && !INVOICE_WORD.test(row.folded) && !ZERO_RATE.test(row.text);

const fromField = (field: SuggestedField<string> | null): Amount | null => (field ? { minor: BigInt(field.value), source: field.source, confidence: field.confidence } : null);
const derived = (minor: bigint, ...from: Amount[]): Amount => ({ minor, source: from[0]!.source, confidence: Math.min(...from.map((a) => a.confidence)) });
const plausibleVat = (vat: bigint, net: bigint) => vat >= 0n && net > 0n && vat * PERCENT <= net * MAX_VAT_PERCENT;

function exponentOf(currency: SuggestedField<string> | null): number | null {
  return currency && isSupportedCurrency(currency.value) ? currencyExponent(currency.value) : null;
}

/** The first row `matches` that prints money (with decimals), its largest (`pick` = max) or smallest amount. */
function printedOn(rows: readonly Row[], matches: (row: Row) => boolean, exponent: number | null, pick: 'max' | 'min', source: SuggestionSource): { amount: Amount; row: Row } | null {
  for (const row of rows) {
    if (!matches(row)) continue;
    const amounts = moneyIn(row.text, exponent, false);
    if (!amounts.length) continue;
    const minor = amounts.reduce((a, b) => ((pick === 'max' ? b > a : b < a) ? b : a));
    return { amount: { minor, source, confidence: RULE_PRINTED * row.conf }, row };
  }
  return null;
}

function printedRateOn(row: Row | undefined): number | null {
  const match = row ? RATE.exec(row.text) : null;
  if (!match) return null;
  const percent = Number(match[1] ?? match[2]);
  return percent > 0 && percent <= Number(MAX_VAT_PERCENT) ? Math.round(percent * 100) : null;
}

/** Whether `vat` is `rate` of `net`, to a minor unit's rounding. */
const isRateOf = (vat: bigint, net: bigint, rate: number) => {
  const difference = net * BigInt(rate) - vat * BASIS;
  return (difference < 0n ? -difference : difference) <= ROUNDING * BASIS;
};

/** `vat / net` in basis points, rounded half up. */
const rateOf = (vat: bigint, net: bigint) => Number((2n * vat * BASIS + net) / (2n * net));

/** The VAT when the receipts reader confirmed none: from the printed net and VAT rows, against the gross. */
function vatFromPrinted(gross: Amount | null, net: Amount | null, vat: Amount | null): { gross: Amount | null; vat: Amount | null } {
  if (gross && net && vat && net.minor + vat.minor === gross.minor) return { gross, vat };
  if (gross && net && net.minor <= gross.minor && plausibleVat(gross.minor - net.minor, net.minor)) return { gross, vat: derived(gross.minor - net.minor, gross, net) };
  if (gross && vat && vat.minor < gross.minor && plausibleVat(vat.minor, gross.minor - vat.minor)) return { gross, vat: derived(vat.minor, gross, vat) };
  if (!gross && net && vat && plausibleVat(vat.minor, net.minor)) return { gross: derived(net.minor + vat.minor, net, vat), vat: derived(vat.minor, net, vat) };
  return { gross, vat: null };
}

function rateFor(net: Amount, vat: Amount, input: MoneyFieldsInput, printed: number | null): MoneyFields['vatRate'] {
  const confidence = Math.min(net.confidence, vat.confidence);
  if (input.vatRate) return { basisPoints: input.vatRate.value, source: input.vatRate.source, confidence: input.vatRate.confidence };
  if (vat.minor === 0n) return { basisPoints: 0, source: vat.source, confidence };
  if (net.minor <= 0n) return null;
  const known = [...input.standardRates, ...(printed !== null ? [printed] : [])].find((rate) => isRateOf(vat.minor, net.minor, rate));
  return { basisPoints: known ?? rateOf(vat.minor, net.minor), source: vat.source, confidence };
}

export function readMoneyFields(input: MoneyFieldsInput): MoneyFields {
  let gross = fromField(input.gross);
  let vat = fromField(input.vat);
  // MUT-490: a QR's money is read whole; no printed row stands beside it.
  const fromQr = [input.gross, input.vat, input.currency].some((field) => field?.source === 'qr');
  const exponent = exponentOf(input.currency);
  const printedVat = fromQr ? null : printedOn(input.rows, isVatRow, exponent, 'min', input.source);
  if (!vat && !fromQr) {
    const printedNet = printedOn(input.rows, isNetRow, exponent, 'max', input.source);
    ({ gross, vat } = vatFromPrinted(gross, printedNet?.amount ?? null, printedVat?.amount ?? null));
  }
  const net = gross && vat && vat.minor <= gross.minor ? derived(gross.minor - vat.minor, gross, vat) : null;
  const vatRate = net && vat ? rateFor(net, vat, input, printedRateOn(printedVat?.row)) : null;
  const rateUnusual = vatRate !== null && vatRate.basisPoints !== 0 && !input.standardRates.includes(vatRate.basisPoints);
  return { net, vat: net ? vat : null, gross, vatRate, rateUnusual };
}
