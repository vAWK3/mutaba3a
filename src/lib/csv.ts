/**
 * MUT-9 (D4): the portal's copy of `server/src/period-pack/csv.ts` (MUT-314), because `src/hosted` may not import
 * server code. Keep the two in step: `src/lib/__tests__/csv.test.ts` carries the server test's vectors (TECH_DEBT
 * TD-MUT-9 tracks making the server import this file instead).
 *
 * UTF-8 with a BOM (so Excel reads Arabic), RFC 4180 quoting, CRLF line ends, and the OWASP formula guard on text
 * cells. Amounts are passed `raw`: a negative amount must stay a number.
 */
export type CsvCell = string | { text: string } | { raw: string };

const BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;

/** A text cell a spreadsheet would run as a formula gets a leading apostrophe. */
export function guardFormula(text: string): string {
  return FORMULA_START.test(text) ? `'${text}` : text;
}

function field(cell: CsvCell): string {
  const value = typeof cell === 'string' ? guardFormula(cell) : 'text' in cell ? guardFormula(cell.text) : cell.raw;
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export function csvDocument(rows: ReadonlyArray<ReadonlyArray<CsvCell>>): string {
  return BOM + rows.map((row) => row.map(field).join(',') + '\r\n').join('');
}
