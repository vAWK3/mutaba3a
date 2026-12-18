import { parseCsvBytes } from './csv.js';
import { looksLikeXlsx, parseXlsxBytes } from './xlsx.js';
import { MAX_IMPORT_ROWS } from './types.js';

/**
 * MUT-2009: a file as a header row and data rows of text. The first non-empty row is the header. The format comes from the
 * bytes (an .xlsx is a zip), never from the name or the type the client claims.
 */
export interface Table {
  format: 'CSV' | 'XLSX';
  header: string[];
  rows: string[][];
}

export class ImportFileError extends Error {
  constructor(readonly reason: 'FILE_UNREADABLE' | 'TOO_MANY_ROWS' | 'FILE_EMPTY') {
    super(reason);
  }
}

export async function readTable(bytes: Uint8Array, sheet?: string): Promise<Table> {
  const format = looksLikeXlsx(bytes) ? 'XLSX' : 'CSV';
  let all: string[][];
  try {
    all = format === 'XLSX' ? await parseXlsxBytes(bytes, sheet) : parseCsvBytes(bytes);
  } catch {
    throw new ImportFileError('FILE_UNREADABLE');
  }
  if (all.length === 0) throw new ImportFileError('FILE_EMPTY');
  const [header, ...rows] = all as [string[], ...string[][]];
  if (rows.length > MAX_IMPORT_ROWS) throw new ImportFileError('TOO_MANY_ROWS');
  return { format, header: header.map((h) => h.trim()), rows };
}
