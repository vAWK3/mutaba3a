import type { Currency } from '../money.js';
import type { Cell, StatementLine } from './layout.js';
import { currenciesNamed } from './tokens.js';

/**
 * MUT-791: a statement table's header, as columns with a role each, so a number on a row is read as what its column
 * says it is (a debit, a credit, the balance, the charge). Headers often wrap onto two or three lines (`סכום` over
 * `החיוב`): the header line and the label-only lines under it are merged column by column. Pure.
 */

export type ColumnRole = 'date' | 'description' | 'category' | 'charged' | 'original' | 'debit' | 'credit' | 'balance' | 'amount' | 'other';

export interface Column {
  role: ColumnRole;
  x0: number;
  x1: number;
  /** The currency the column's label names (`סכום החיוב ב₪`), when exactly one. */
  currency: Currency | null;
}

const word = (...words: string[]) => new RegExp(`(?<![\\p{L}])(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\"]/g, '\\$&')).join('|')})(?![\\p{L}])`, 'u');

/** Checked in this order: the first that matches names the column. Folded text (lower case). */
const ROLES: ReadonlyArray<[ColumnRole, RegExp]> = [
  // Hebrew headers often carry the article or `ב` (היתרה, בחובה, בזכות).
  ['balance', word('יתרה', 'היתרה', 'balance', 'الرصيد', 'رصيد')],
  ['debit', word('חובה', 'בחובה', 'debit', 'withdrawal', 'withdrawals', 'مدين', 'سحب', 'مسحوبات')],
  ['credit', word('זכות', 'בזכות', 'credit', 'deposit', 'deposits', 'دائن', 'إيداع', 'ايداع', 'ايداعات')],
  // An Israeli card's charge column: `סכום החיוב`, `סכום חיוב בש"ח`, `סכום לחיוב`.
  ['charged', word('החיוב', 'חיוב', 'לחיוב', 'charged', 'charge amount', 'billing amount', 'المبلغ المحمل', 'مبلغ الخصم')],
  ['original', word('מקורי', 'עסקה', 'העסקה', 'original', 'transaction amount', 'المبلغ الأصلي', 'مبلغ العملية')],
  ['category', word('ענף', 'category', 'الفئة', 'القطاع')],
  ['amount', word('סכום', 'הסכום', 'amount', 'المبلغ', 'مبلغ')],
  ['date', word('תאריך', 'date', 'التاريخ', 'تاريخ')],
  ['description', word('בית העסק', 'בית עסק', 'תיאור', 'פרטים', 'הפעולה', 'description', 'details', 'merchant', 'البيان', 'التفاصيل', 'الوصف')],
];

/** A header line: names a date column and a money column. */
export function isHeader(line: StatementLine): boolean {
  const roles = new Set(ROLES.filter(([, pattern]) => pattern.test(line.folded)).map(([role]) => role));
  return roles.has('date') && ['amount', 'charged', 'debit', 'credit', 'balance'].some((r) => roles.has(r as ColumnRole));
}

/** A fee or rate column is neither the charge nor the price (`סכום עמלה`, `שער המרה`). */
const FEE = word('עמלה', 'fee', 'fees', 'commission', 'عمولة', 'رسوم');
const DATE = ROLES.find(([role]) => role === 'date')![1];
const MONEY_WORD = word('סכום', 'הסכום', 'amount', 'المبلغ', 'مبلغ');

/**
 * A date column names a date and no amount (`תאריך עסקה` is the purchase date, though `עסקה` alone would name the
 * price); a fee column is `other`; the rest take the first role that matches.
 */
function roleOf(folded: string): ColumnRole {
  if (DATE.test(folded) && !MONEY_WORD.test(folded)) return 'date';
  if (FEE.test(folded)) return 'other';
  return ROLES.find(([role, pattern]) => role !== 'date' && pattern.test(folded))?.[0] ?? 'other';
}

function overlap(a: { x0: number; x1: number }, b: { x0: number; x1: number }): number {
  return Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
}

/**
 * The header's columns: each cell of the header line, widened by the label cells under it that it overlaps. A column
 * named only "amount" next to a "charged" one is the transaction amount (an instalment's price). Null without positions.
 */
export function columnsOf(header: StatementLine, labelLines: readonly StatementLine[]): Column[] | null {
  if (!header.cells) return null;
  const merged = header.cells.map((c) => ({ x0: c.x0, x1: c.x1, folded: c.folded }));
  for (const line of labelLines) {
    for (const cell of line.cells ?? []) {
      const best = merged.reduce<{ col: (typeof merged)[number] | null; o: number }>((acc, col) => {
        const o = overlap(col, cell);
        return o > acc.o ? { col, o } : acc;
      }, { col: null, o: 0 });
      if (best.col) {
        best.col.folded = `${best.col.folded} ${cell.folded}`;
        best.col.x0 = Math.min(best.col.x0, cell.x0);
        best.col.x1 = Math.max(best.col.x1, cell.x1);
      } else {
        // A one-line label centred against a wrapped neighbour sits a line lower: a column of its own.
        merged.push({ x0: cell.x0, x1: cell.x1, folded: cell.folded });
      }
    }
  }
  const columns: Column[] = merged.map((m) => {
    const named = currenciesNamed(m.folded);
    return { role: roleOf(m.folded), x0: m.x0, x1: m.x1, currency: named.length === 1 && named[0] !== 'other' ? named[0]! : null };
  });
  if (columns.some((c) => c.role === 'charged')) for (const c of columns) if (c.role === 'amount') c.role = 'original';
  return columns;
}

/** The column a cell sits under: the one it overlaps most, else the nearest by centre. */
export function columnOf(cell: Pick<Cell, 'x0' | 'x1'>, columns: readonly Column[]): Column | null {
  let best: Column | null = null;
  let bestOverlap = 0;
  for (const c of columns) {
    const o = overlap(c, cell);
    if (o > bestOverlap) [best, bestOverlap] = [c, o];
  }
  if (best) return best;
  const centre = (cell.x0 + cell.x1) / 2;
  let nearest: Column | null = null;
  let distance = Infinity;
  for (const c of columns) {
    const d = Math.abs((c.x0 + c.x1) / 2 - centre);
    if (d < distance) [nearest, distance] = [c, d];
  }
  return nearest;
}
