import { readDate } from '../../receipts/extract/dates.js';
import type { Reading } from '../../receipts/extract/fields.js';
import { DUE, hasKeyword, keywords, VALIDITY } from '../../receipts/extract/keywords.js';
import type { Row } from '../../receipts/extract/types.js';

/**
 * MUT-507: an invoice's due date, read beside its label (on the label's row, or on the row under a label that has no
 * date). The receipts reader never takes a due row's date as the document's (`dates.ts`), so the date is read here with
 * the same rules, on the row with its due words taken out. Pure.
 */
const DUE_LABEL = keywords(
  'לתשלום עד', 'תאריך פירעון', 'מועד תשלום', 'מועד פירעון',
  'تاريخ الاستحقاق', 'تاريخ استحقاق',
  'due date', 'payment due', 'due on', 'pay by',
);

const GLOBAL = (set: readonly RegExp[]) => set.map((pattern) => new RegExp(pattern.source, 'gu'));
/** The words that make the receipts reader skip a row's date. */
const SKIPPED = GLOBAL([...DUE, ...VALIDITY, ...DUE_LABEL]);

/**
 * The row from its due label on when `cut` (a row printing `Date 01/12/2026  Due date 15/12/2026` holds both), as the
 * date reader sees it without its due words. The cut is made only when folding kept the text's length.
 */
function dueSide(row: Row, cut: boolean): Row {
  const at = Math.min(...DUE_LABEL.map((pattern) => pattern.exec(row.folded)?.index ?? Number.POSITIVE_INFINITY));
  const from = cut && Number.isFinite(at) && row.folded.length === row.text.length ? at : 0;
  const folded = row.folded.slice(from);
  return { ...row, text: row.text.slice(from), folded: SKIPPED.reduce((text, pattern) => text.replace(pattern, ' '), folded) };
}

/** The due date, or null when none is printed, or when it is before `documentDate` (a misread). */
export function readDueDate(rows: readonly Row[], documentDate: string | null): Reading<string> | null {
  for (let i = 0; i < rows.length; i += 1) {
    if (!hasKeyword(rows[i]!.folded, DUE_LABEL)) continue;
    const next = rows[i + 1];
    // A right-to-left row may print its date before the label in reading order: then the whole row is read.
    const found = readDate([dueSide(rows[i]!, true)]) ?? readDate([dueSide(rows[i]!, false)]) ?? (next ? readDate([next]) : null);
    if (!found) continue;
    if (documentDate !== null && found.iso < documentDate) return null;
    return { value: found.iso, rule: found.rule, conf: found.conf };
  }
  return null;
}
