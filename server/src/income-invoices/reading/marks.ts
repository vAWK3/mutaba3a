import type { Row } from '../../receipts/extract/types.js';

/**
 * MUT-2210: two marks a printed document can carry that decide whether it is income to register. A draft (טיוטה, مسودة,
 * DRAFT) is not a document yet; a "copy true to original" (העתק נאמן למקור, نسخة طبق الأصل) repeats one already issued.
 * Matched on folded text, as whole words. A draft is a title: a short row near the top, so a line item that says "draft
 * beer" is not one. A copy mark may sit anywhere (a footer stamp). Pure.
 */

const DRAFT = /(?<![\p{L}\p{N}])(?:טיוטה|טיוטא|مسودة|مسوده|draft)(?![\p{L}])/u;
const COPY = /(?<![\p{L}\p{N}])(?:העתק\s+נאמן\s+למקור|העתק\s+מקור|نسخة\s+طبق\s+الاصل|نسخه\s+طبق\s+الاصل|true\s+copy|certified\s+copy|copy\s+of\s+(?:the\s+)?original)(?![\p{L}])/u;

/** Rows considered for a draft title, and the longest such a title row is. */
const DRAFT_TITLE_ROWS = 10;
const DRAFT_TITLE_MAX_CHARS = 30;

export interface DocumentMarks {
  draft: boolean;
  copy: boolean;
}

export function readMarks(rows: readonly Row[]): DocumentMarks {
  const draft = rows.slice(0, DRAFT_TITLE_ROWS).some((row) => row.folded.length <= DRAFT_TITLE_MAX_CHARS && DRAFT.test(row.folded));
  const copy = rows.some((row) => COPY.test(row.folded));
  return { draft, copy };
}
