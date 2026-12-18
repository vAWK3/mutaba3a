/**
 * MUT-2009: reading a CSV as people export it: UTF-8 with or without a BOM, UTF-16 (Excel's "Unicode text"), and the legacy
 * Windows-1255 (Hebrew) and Windows-1256 (Arabic) code pages; comma, semicolon or tab; RFC 4180 quoting. A cell that looks like
 * a formula is just text here (nothing is ever evaluated). Pure.
 */

const HEBREW = /[א-ת]/g;
const ARABIC = /[ا-ي]/g;

function looksUtf16(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const n = Math.min(bytes.length, 400);
  if (n < 4) return null;
  let evenZero = 0;
  let oddZero = 0;
  for (let i = 0; i < n; i += 1) {
    if (bytes[i] === 0) {
      if (i % 2 === 0) evenZero += 1;
      else oddZero += 1;
    }
  }
  if (oddZero > n * 0.3 && evenZero < n * 0.05) return 'utf-16le';
  if (evenZero > n * 0.3 && oddZero < n * 0.05) return 'utf-16be';
  return null;
}

/** The text of a file's bytes. A BOM decides; else UTF-16 without one; else valid UTF-8; else the code page with more letters. */
export function decodeCsvBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return new TextDecoder('utf-8').decode(bytes.subarray(3));
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  const wide = looksUtf16(bytes);
  if (wide) return new TextDecoder(wide).decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    const hebrew = new TextDecoder('windows-1255').decode(bytes);
    const arabic = new TextDecoder('windows-1256').decode(bytes);
    return (arabic.match(ARABIC)?.length ?? 0) > (hebrew.match(HEBREW)?.length ?? 0) ? arabic : hebrew;
  }
}

const DELIMITERS = [',', ';', '\t'] as const;

/** The delimiter the first five lines agree on most (outside quotes); a comma when none shows. */
export function sniffDelimiter(text: string): string {
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== '').slice(0, 5);
  let best = ',';
  let bestScore = 0;
  for (const d of DELIMITERS) {
    const counts = lines.map((line) => {
      let inQuotes = false;
      let n = 0;
      for (const ch of line) {
        if (ch === '"') inQuotes = !inQuotes;
        else if (ch === d && !inQuotes) n += 1;
      }
      return n;
    });
    const first = counts[0] ?? 0;
    if (first === 0) continue;
    const consistent = counts.filter((n) => n === first).length;
    const score = consistent * 1000 + first;
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}

/** RFC 4180 rows of cells; blank lines are dropped. */
export function parseCsvText(text: string, delimiter: string = sniffDelimiter(text)): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') inQuotes = true;
    else if (ch === delimiter) endCell();
    else if (ch === '\n') endRow();
    else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      endRow();
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

export function parseCsvBytes(bytes: Uint8Array): string[][] {
  return parseCsvText(decodeCsvBytes(bytes));
}
