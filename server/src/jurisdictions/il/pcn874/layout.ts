import { FieldOverflowError, isoDate, numeric } from '../uniform-file/format.js';

/**
 * MUT-1323: the PCN874 records as the Tax Authority's circular gives them (Appendix A). Field numbers (H, T, X) are
 * the rows of docs/operations/tax-authority/pcn874/spec.md. Fixed width, ASCII only, amounts in whole shekels.
 */

/** Sales and input entry types (Appendix A, table of values). Only S, L and T are produced today (spec.md). */
export type SaleEntryType = 'S' | 'L' | 'M' | 'Y' | 'I';
export type InputEntryType = 'T' | 'K' | 'R' | 'P' | 'H' | 'C';
export type EntryType = SaleEntryType | InputEntryType;

export const SALE_ENTRY_TYPES: readonly SaleEntryType[] = ['S', 'L', 'M', 'Y', 'I'];

export const HEADER_WIDTH = 131;
export const TRANSACTION_WIDTH = 60;
export const CLOSING_WIDTH = 10;

/** Agorot to whole shekels, half away from zero (Appendix A T6/T8: "rounded to the nearest shekel"). */
export function toShekels(minor: bigint): bigint {
  const negative = minor < 0n;
  const abs = negative ? -minor : minor;
  const shekels = (abs + 50n) / 100n;
  return negative ? -shekels : shekels;
}

/** A `+/-` field and its amount: `+` for zero (Appendix A remarks). */
function signedField(value: bigint, width: number): string {
  return (value < 0n ? '-' : '+') + numeric((value < 0n ? -value : value).toString(), width);
}

export interface Pcn874Line {
  type: EntryType;
  /** The other side's VAT number, nine digits; null → zeros (L, or unknown). */
  counterparty: string | null;
  /** YYYY-MM-DD */
  date: string;
  reference: number | null;
  /** Whole shekels, signed: a credit is negative in both. */
  vat: bigint;
  net: bigint;
  /** The allocation number as recorded; the field holds its last 9 digits. */
  allocation: string | null;
}

/** Nine digits from the right (T5 "first 9 positions from the right", T9 the allocation number's last 9). */
function last9(value: string | number | null): string {
  if (value === null) return '';
  const digits = String(value).replace(/\D/g, '');
  return digits.slice(-9);
}

/** T1–T9. Amounts are written unsigned; the sign field carries a credit (Appendix A T6–T8). */
export function transactionRecord(line: Pcn874Line): string {
  const negative = line.vat < 0n || line.net < 0n;
  const abs = (v: bigint) => (v < 0n ? -v : v);
  const record =
    line.type + // T1
    numeric(line.counterparty ?? '', 9) + // T2
    isoDate(line.date) + // T3
    '0000' + // T4
    numeric(last9(line.reference), 9) + // T5
    numeric(abs(line.vat).toString(), 9) + // T6
    (negative ? '-' : '+') + // T7
    numeric(abs(line.net).toString(), 10) + // T8
    numeric(last9(line.allocation), 9); // T9
  if (record.length !== TRANSACTION_WIDTH) throw new FieldOverflowError(`pcn874: transaction is ${record.length} wide`);
  return record;
}

export interface Pcn874Totals {
  taxableSales: bigint;
  salesVat: bigint;
  salesCount: number;
  exemptSales: bigint;
  otherInputsVat: bigint;
  equipmentInputsVat: bigint;
  inputsCount: number;
}

/** H1–H23. */
export function headerRecord(dealer: string, reportMonth: string, generatedOn: string, t: Pcn874Totals): string {
  const record =
    'O' + // H1
    numeric(dealer, 9) + // H2
    numeric(reportMonth, 6) + // H3
    '1' + // H4
    isoDate(generatedOn) + // H5
    signedField(t.taxableSales, 11) + // H6, H7
    signedField(t.salesVat, 9) + // H8, H9
    signedField(0n, 11) + // H10, H11
    signedField(0n, 9) + // H12, H13
    numeric(t.salesCount, 9) + // H14
    signedField(t.exemptSales, 11) + // H15, H16
    signedField(t.otherInputsVat, 9) + // H17, H18
    signedField(t.equipmentInputsVat, 9) + // H19, H20
    numeric(t.inputsCount, 9) + // H21
    signedField(t.salesVat - t.otherInputsVat - t.equipmentInputsVat, 11); // H22, H23
  if (record.length !== HEADER_WIDTH) throw new FieldOverflowError(`pcn874: header is ${record.length} wide`);
  return record;
}

/** X1–X2. */
export function closingRecord(dealer: string): string {
  return 'X' + numeric(dealer, 9);
}
