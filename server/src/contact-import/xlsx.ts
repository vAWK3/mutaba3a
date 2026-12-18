import ExcelJS from 'exceljs';

/**
 * MUT-2009: the first sheet (or the one asked for, by name or 1-based number) of an .xlsx as rows of text. Dates become
 * YYYY-MM-DD, numbers and booleans their plain text, a formula its stored result (never evaluated), a hyperlink its text.
 * A merged header cell reads the same in every column it covers (ExcelJS gives each covered cell the master's value).
 */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'object') {
    if ('richText' in value) return value.richText.map((part) => part.text).join('');
    if ('text' in value && typeof value.text === 'string') return value.text;
    if ('result' in value) return cellText((value as { result?: ExcelJS.CellValue }).result ?? null);
    if ('error' in value) return '';
    return '';
  }
  return String(value);
}

export async function parseXlsxBytes(bytes: Uint8Array, sheet?: string): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as ExcelJS.Buffer);
  const byNumber = sheet && /^\d+$/.test(sheet) ? workbook.worksheets[Number(sheet) - 1] : undefined;
  const target = (sheet ? (byNumber ?? workbook.getWorksheet(sheet)) : workbook.worksheets[0]) ?? null;
  if (!target) return [];
  const rows: string[][] = [];
  const width = target.actualColumnCount;
  target.eachRow({ includeEmpty: false }, (row) => {
    const cells: string[] = [];
    for (let c = 1; c <= width; c += 1) cells.push(cellText(row.getCell(c).value).trim());
    if (cells.some((cell) => cell !== '')) rows.push(cells);
  });
  return rows;
}

/** An .xlsx is a zip: "PK" at the start. A CSV never is. */
export function looksLikeXlsx(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}
