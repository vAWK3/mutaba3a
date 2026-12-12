import type { Reading } from './fields.js';
import { foldForMatch } from './normalize.js';
import type { Row } from './types.js';

/**
 * MUT-1799 (T3): on a credit note, the number of the invoice it corrects, as printed: «בגין חשבונית מס' 12345»,
 * «على الفاتورة رقم 12345», "ref. invoice INV-77", "against invoice 4471". Used only to suggest which bill it matches; never
 * the note's own number (`docno.ts` stops at this clause). The number must follow on the same row. Pure.
 */

const words = (...list: string[]) => list.map((w) => foldForMatch(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|');

/** The words that say "this is about that invoice". The last one, «בגין» (on account of), also stands alone before a number. */
const MARKER = `(?<![\\p{L}\\p{N}])(?:${words(
  'בגין חשבונית', 'בעבור חשבונית', 'עבור חשבונית', 'על חשבונית', 'ביחס לחשבונית', 'בהתייחס לחשבונית', 'מתייחס לחשבונית', 'זיכוי לחשבונית', 'לחשבונית',
  'على الفاتورة', 'عن الفاتورة', 'بخصوص الفاتورة', 'بشأن الفاتورة', 'لفاتورة',
  'ref. invoice', 'ref invoice', 'reference invoice', 'against invoice', 'against tax invoice', 'for invoice', 'for tax invoice', 'regarding invoice', 're: invoice', 'original invoice', 'credit for invoice', 'corrects invoice',
)})(?![\\p{L}])`;
export const REFERENCE_MARKER = new RegExp(MARKER, 'u');
/** After the marker: invoice words, a "no." word, then the number. */
const FILLER = `(?:(?:${words("מס'", 'מס', 'מספר', 'חשבונית', 'tax', 'invoice', 'no', 'number', 'nr', 'رقم', 'ضريبية', 'الضريبية')}|#)[\\s.:#'"]*)*`;
const TOKEN = String.raw`[a-z0-9][a-z0-9\-/_]{1,38}`;
const AFTER = new RegExp(String.raw`${MARKER}[\s.:#'"]*${FILLER}(?<num>${TOKEN})(?![\p{L}\d])(?![.,]\d)`, 'u');
const DATE_LIKE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/;
const RULE = 0.85;

/** The row's text before any "about invoice …" clause: what the note says about itself. */
export function withoutReference(folded: string): string {
  const at = folded.search(REFERENCE_MARKER);
  return at < 0 ? folded : folded.slice(0, at);
}

export function readReferencedNumber(rows: readonly Row[]): Reading<string> | null {
  const found = new Map<string, Reading<string>>();
  for (const row of rows) {
    const m = AFTER.exec(row.folded);
    const token = m?.groups?.num?.replace(/[-/_]+$/, '');
    if (!token || !/\d/.test(token) || token.length > 40 || DATE_LIKE.test(token) || /^\d{13,}$/.test(token)) continue;
    found.set(token.toUpperCase(), { value: token.toUpperCase(), rule: RULE, conf: row.conf });
  }
  // Two different numbers named: nothing is said (it is a suggestion aid, not a fact worth guessing).
  return found.size === 1 ? [...found.values()][0]! : null;
}
