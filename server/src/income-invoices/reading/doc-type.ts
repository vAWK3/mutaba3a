import type { Reading } from '../../receipts/extract/fields.js';
import type { Row } from '../../receipts/extract/types.js';
import type { IssuedDocType } from './types.js';

/**
 * MUT-507: the kind of document, from the title words Israeli and Palestinian invoices print in Hebrew, Arabic and
 * English. Matched on folded text (`foldForMatch`: lower case, alef variants as ا, so إيصال is ايصال), as whole words.
 * On a row, the title that starts first wins, and of two starting at the same place the longer (`חשבונית מס/קבלה`
 * over `חשבונית מס`), so a receipt that names the invoice it pays (`קבלה … עבור חשבונית מס 3381`) stays a receipt.
 * The first row with a title wins: the title is printed above any reference to another document. Pure.
 */

/** A separator inside a compound title: `/`, `-`, or nothing but space. */
const SEP = String.raw`\s*[/\\\-–]?\s*`;
/** `חשבונית מס`, never `חשבונית מס'` (number) or a longer word. */
const HE_TAX_INVOICE = String.raw`חשבונית\s+מס(?!['"\p{L}])`;

const TITLES: ReadonlyArray<[IssuedDocType, string]> = [
  ['INVOICE_RECEIPT', String.raw`חשבונית(?:\s+מס(?!['"\p{L}]))?${SEP}ו?קבלה`],
  ['INVOICE_RECEIPT', String.raw`فاتورة(?:\s+ضريبية)?${SEP}و?ايصال`],
  ['INVOICE_RECEIPT', String.raw`(?:tax\s+)?invoice${SEP}receipt`],
  ['CREDIT_NOTE', String.raw`חשבונית(?:\s+מס(?!['"\p{L}]))?\s+זיכוי`],
  ['CREDIT_NOTE', String.raw`اشعار\s+دائن`],
  ['CREDIT_NOTE', String.raw`credit\s+(?:note|memo)`],
  ['DAILY_SUMMARY', String.raw`דו"?ח\s*-?\s*[zx]`],
  ['DAILY_SUMMARY', String.raw`סיכום\s+יומי`],
  ['DAILY_SUMMARY', String.raw`تقرير\s*-?\s*[zx]`],
  ['DAILY_SUMMARY', String.raw`ملخص\s+يومي`],
  ['DAILY_SUMMARY', String.raw`[zx][\s-]?report`],
  ['DAILY_SUMMARY', String.raw`daily\s+summary`],
  ['TAX_INVOICE', HE_TAX_INVOICE],
  ['TAX_INVOICE', String.raw`فاتورة\s+ضريبية`],
  ['TAX_INVOICE', String.raw`tax\s+invoice`],
  ['RECEIPT', String.raw`קבלה`],
  ['RECEIPT', String.raw`ايصال(?:\s+قبض)?`],
  ['RECEIPT', String.raw`سند\s+قبض`],
  ['RECEIPT', String.raw`receipt`],
];

const PATTERNS: ReadonlyArray<[IssuedDocType, RegExp]> = TITLES.map(([type, source]) => [type, new RegExp(`(?<![\\p{L}\\p{N}])(?:${source})(?![\\p{L}])`, 'u')]);

/** A title is a strong sign: what is printed is what the document is. */
const RULE_TITLE = 0.9;

interface Found {
  type: IssuedDocType;
  index: number;
  length: number;
}

function titleOn(row: Row): IssuedDocType | null {
  let best: Found | null = null;
  for (const [type, pattern] of PATTERNS) {
    const match = pattern.exec(row.folded);
    if (!match) continue;
    const found = { type, index: match.index, length: match[0].length };
    if (!best || found.index < best.index || (found.index === best.index && found.length > best.length)) best = found;
  }
  return best?.type ?? null;
}

/** The document's type from the first row that prints a title, or null when none does. */
export function readDocType(rows: readonly Row[]): Reading<IssuedDocType> | null {
  for (const row of rows) {
    const type = titleOn(row);
    if (type) return { value: type, rule: RULE_TITLE, conf: row.conf };
  }
  return null;
}
