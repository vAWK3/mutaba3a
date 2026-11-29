import { countMatches, foldForMatch, LATIN_LETTER, normalizeText, RTL_LETTER } from '../receipts/extract/normalize.js';
import type { OcrLine } from '../receipts/extract/types.js';
import type { StatementWindow } from './types.js';

/**
 * MUT-791: a statement's lines in reading order, each kept as its cells (the runs or OCR boxes it was printed in) so a
 * number can be matched to the column it sits under. Pure.
 */

export interface Cell {
  text: string;
  folded: string;
  conf: number;
  x0: number;
  x1: number;
}

export interface StatementLine {
  page: number;
  /** The whole line in logical order, normalised. */
  text: string;
  folded: string;
  conf: number;
  /** Its cells in logical order; null when the line came from a bare text layer (no positions). */
  cells: Cell[] | null;
}

/** Two boxes share a line when their vertical overlap is at least this share of the shorter one (as receipts, MUT-441). */
const SAME_LINE_OVERLAP = 0.5;

interface Draft {
  page: number;
  top: number;
  bottom: number;
  boxes: OcrLine[];
}

function overlapShare(a: { top: number; bottom: number }, b: { top: number; bottom: number }): number {
  const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  const shorter = Math.min(a.bottom - a.top, b.bottom - b.top);
  return shorter > 0 ? overlap / shorter : 0;
}

function rightToLeft(boxes: readonly OcrLine[]): boolean {
  let rtl = 0;
  let ltr = 0;
  for (const b of boxes) {
    rtl += countMatches(b.text, RTL_LETTER) + (b.script === 'arab' || b.script === 'hebr' ? 1 : 0);
    ltr += countMatches(b.text, LATIN_LETTER) + (b.script === 'latn' ? 1 : 0);
  }
  return rtl > ltr;
}

function lineOf(draft: Draft, rtl: boolean): StatementLine | null {
  // Logical order: a right-to-left statement reads each line from its rightmost cell.
  const ordered = [...draft.boxes].sort((a, b) => (rtl ? b.box[2] - a.box[2] : a.box[0] - b.box[0]));
  const cells = ordered.flatMap((b): Cell[] => {
    const text = normalizeText(b.text);
    return text ? [{ text, folded: foldForMatch(text), conf: b.conf, x0: b.box[0], x1: b.box[2] }] : [];
  });
  if (cells.length === 0) return null;
  const text = cells.map((c) => c.text).join(' ');
  return { page: draft.page, text, folded: foldForMatch(text), conf: Math.min(...cells.map((c) => c.conf)), cells };
}

/** The OCR service's lines (or a text layer's placed runs) as statement lines, page by page, top to bottom. */
export function linesFromBoxes(boxes: StatementWindow['lines'], firstPage: number): StatementLine[] {
  // A statement is right to left or not as a whole: one Hebrew line among English ones doesn't flip its columns.
  const rtl = rightToLeft(boxes);
  const sorted = [...boxes].sort((a, b) => (a.page ?? firstPage) - (b.page ?? firstPage) || a.box[1] - b.box[1]);
  const drafts: Draft[] = [];
  for (const box of sorted) {
    const page = box.page ?? firstPage;
    const span = { top: box.box[1], bottom: box.box[3] };
    const draft = drafts.findLast((d) => d.page === page && overlapShare(d, span) >= SAME_LINE_OVERLAP);
    if (draft) {
      draft.boxes.push(box);
      draft.top = Math.min(draft.top, span.top);
      draft.bottom = Math.max(draft.bottom, span.bottom);
    } else drafts.push({ page, ...span, boxes: [box] });
  }
  drafts.sort((a, b) => a.page - b.page || a.top - b.top);
  return drafts.flatMap((d) => lineOf(d, rtl) ?? []);
}

/** A bare text layer (an older OCR service, or one past its run cap): one line per printed line, no positions. */
export function linesFromText(text: string, page: number): StatementLine[] {
  return text.split('\n').flatMap((raw): StatementLine[] => {
    const normalized = normalizeText(raw);
    return normalized ? [{ page, text: normalized, folded: foldForMatch(normalized), conf: 1, cells: null }] : [];
  });
}

/** Every window's lines, in page order. Placed lines win; the text layer alone is the fallback. */
export function statementLines(windows: readonly StatementWindow[]): StatementLine[] {
  return [...windows]
    .sort((a, b) => a.firstPage - b.firstPage)
    .flatMap((w) => (w.lines.length > 0 ? linesFromBoxes(w.lines, w.firstPage) : w.pdfText ? linesFromText(w.pdfText, w.firstPage) : []));
}
