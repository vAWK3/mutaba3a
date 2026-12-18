import { csvDocument, moneyCell, writeXlsx, type Cell, type CsvCell, type Lang } from '../period-pack/index.js';
import type { ListSource } from './sources.js';

/**
 * MUT-2211: the rows as a CSV (UTF-8 with a BOM, the formula guard on every text cell, an amount raw so a negative stays a
 * number) or an XLSX (an RTL sheet for ar and he, a bold frozen header row, amounts as numbers in their own format). Dates stay
 * ISO text. A cell is written as read from the list: nothing is summed or converted.
 */
export const CSV_MIME = 'text/csv; charset=utf-8';

const sheetName = (list: string): string => list.slice(0, 31);

export function buildCsv(source: ListSource, rows: ReadonlyArray<Record<string, string>>, lang: Lang): string {
  const header: CsvCell[] = source.columns.map((c) => c.label[lang]);
  const body = rows.map((r): CsvCell[] => source.columns.map((c) => (source.money.has(c.key) && /^-?\d+(\.\d+)?$/.test(r[c.key] ?? '') ? { raw: r[c.key]! } : (r[c.key] ?? ''))));
  return csvDocument([header, ...body]);
}

export function buildXlsx(list: string, source: ListSource, rows: ReadonlyArray<Record<string, string>>, lang: Lang): Uint8Array {
  const cell = (key: string, value: string): Cell => (source.money.has(key) && /^-?\d+(\.\d+)?$/.test(value) ? moneyCell(value) : value);
  return writeXlsx([
    {
      name: sheetName(list),
      rtl: lang !== 'en',
      table: true,
      widths: source.columns.map((c) => c.width),
      rows: [source.columns.map((c) => c.label[lang]), ...rows.map((r) => source.columns.map((c) => cell(c.key, r[c.key] ?? '')))],
    },
  ]);
}
