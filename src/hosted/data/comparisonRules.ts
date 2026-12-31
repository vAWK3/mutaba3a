import type { BooksCheckComparison, BooksCheckExpenseSubject, ResolveBooksCheckFindingRequest } from '../api/client';
import type { Row } from './booksCheckRules';

/**
 * MUT-2819 (option A): what the side-by-side comparison lets the person choose, from the server's `compare`. Pure. The
 * server decides what may change (`locks`, `blocked`) and saves everything together (`resolve`); this file only says
 * which value stands now, which ones can be picked, and what to send.
 */

export const DETAILS = ['amount', 'date', 'supplier'] as const;
export type Detail = (typeof DETAILS)[number];
export type CompareSide = BooksCheckComparison['sides'][number];
/** The details are taken onto the expense, or the two records become one expense. */
export type CompareKind = 'expense-receipt' | 'two-expenses' | 'two-documents';

export interface Comparison {
  kind: CompareKind;
  compare: BooksCheckComparison;
  sides: readonly [CompareSide, CompareSide];
  /** The expense two documents are filed on, which is neither side; its details stay unless a side's is chosen. */
  target: Values | null;
}

export interface Values {
  amountMinor: string | null;
  currency: string | null;
  date: string | null;
  supplier: string | null;
  vatMinor: string | null;
}

/** The side picked per detail; absent = as it is now. `removed` are the unticked pictures. */
export interface Choices {
  picked: Partial<Record<Detail, string>>;
  removed: readonly string[];
}
export const NOTHING_CHOSEN: Choices = { picked: {}, removed: [] };

const KIND_OF_RULE: Partial<Record<string, CompareKind>> = { R7: 'expense-receipt', R6: 'two-expenses', R2: 'two-documents' };

/**
 * The comparison of a row, or null for the plain pane: a server before 1.667.0-mut2819, a record gone since the check,
 * a group of three or more documents (Remove from the group stays there), or documents whose amounts differ (MUT-2093).
 */
export function comparisonOf(row: Row, expenses: Readonly<Record<string, BooksCheckExpenseSubject>> = {}): Comparison | null {
  const compare = row.finding.compare;
  const kind = KIND_OF_RULE[row.finding.rule];
  if (!compare || !kind || row.gone) return null;
  const [first, second, ...more] = compare.sides;
  if (!first || !second || more.length > 0) return null;
  if (kind !== 'two-documents') return { kind, compare, sides: [first, second], target: null };
  if (first.amountMinor === null || first.amountMinor !== second.amountMinor || first.currency !== second.currency) return null;
  if (!compare.expenseId) return { kind, compare, sides: [first, second], target: null };
  const expense = expenses[compare.expenseId];
  if (!expense) return null;
  return { kind, compare, sides: [first, second], target: { amountMinor: expense.amountMinor, currency: expense.currency, date: expense.occurredOn, supplier: expense.vendorName, vatMinor: null } };
}

const valueOf = (side: Values, detail: Detail): string | null =>
  detail === 'date' ? side.date : detail === 'supplier' ? side.supplier?.trim() || null : side.amountMinor === null ? null : `${side.currency ?? ''}|${side.amountMinor}`;

/** Both records say the same: nothing to ask. */
export const isEqual = ({ sides }: Comparison, detail: Detail): boolean => valueOf(sides[0], detail) === valueOf(sides[1], detail);

/** The currency an amount must be in: the expense's own; a new expense takes the chosen one's. */
const currencyOf = ({ kind, sides, target }: Comparison): string | null => (target ? target.currency : kind === 'two-documents' ? null : sides[0].currency);

/** Whether this side's value can be taken: it has one, and an amount is a positive one in the expense's currency. */
export function canPick(comparison: Comparison, detail: Detail, side: CompareSide): boolean {
  if (valueOf(side, detail) === null) return false;
  if (detail !== 'amount') return true;
  const currency = currencyOf(comparison);
  return side.currency !== null && !/^(-|0*$)/.test(side.amountMinor!) && (currency === null || currency === side.currency);
}

/** The side whose value stands: the picked one, else the one that says what stands now; null when neither does (the expense's own). */
export function standingSide(comparison: Comparison, choices: Choices, detail: Detail): CompareSide | null {
  const { sides, target, kind } = comparison;
  const picked = sides.find((s) => s.id === choices.picked[detail]);
  if (picked) return picked;
  if (target) return sides.find((s) => valueOf(s, detail) === valueOf(target, detail)) ?? null;
  // A new expense takes the first side that has the detail, as the server does.
  if (kind === 'two-documents') return sides.find((s) => canPick(comparison, detail, s)) ?? null;
  return sides[0];
}

const changes = (comparison: Comparison, choices: Choices, detail: Detail): boolean => {
  const picked = comparison.sides.find((s) => s.id === choices.picked[detail]);
  if (!picked) return false;
  const now = standingSide(comparison, NOTHING_CHOSEN, detail);
  return valueOf(picked, detail) !== (now ? valueOf(now, detail) : comparison.target ? valueOf(comparison.target, detail) : null);
};

/** Something was changed: the button says Save instead of Keep. */
export const isChanged = (comparison: Comparison, choices: Choices): boolean => choices.removed.length > 0 || DETAILS.some((d) => changes(comparison, choices, d));

/** Why a detail cannot be chosen; the whole comparison's reason comes first. */
export const lockOf = ({ compare }: Comparison, detail: Detail) => compare.blocked ?? compare.locks[detail];

/** Pictures are ticked only when there are two or more, and never on an expense a bill payment posted. */
export const canUntick = ({ compare }: Comparison): boolean => compare.blocked === null && compare.pictures.length > 1 && !Object.values(compare.locks).includes('POSTED_BY_BILL');

/** Ticks or unticks a picture. One always stays: unticking the last ticks another. */
export function togglePicture(comparison: Comparison, choices: Choices, id: string): Choices {
  if (choices.removed.includes(id)) return { ...choices, removed: choices.removed.filter((r) => r !== id) };
  const removed = [...choices.removed, id];
  if (removed.length < comparison.compare.pictures.length) return { ...choices, removed };
  const other = comparison.compare.pictures.find((p) => p.id !== id)!.id;
  return { ...choices, removed: removed.filter((r) => r !== other) };
}

/** What the expense will say after Save. VAT only where it is certain: an amount that stays keeps its own split. */
export function resultOf(comparison: Comparison, choices: Choices): Values {
  const from = (detail: Detail): Values | null => standingSide(comparison, choices, detail) ?? comparison.target;
  const amount = from('amount');
  const stays = comparison.kind !== 'two-documents' && amount === comparison.sides[0];
  return {
    amountMinor: amount?.amountMinor ?? null,
    currency: amount?.currency ?? null,
    date: from('date')?.date ?? null,
    supplier: from('supplier')?.supplier ?? null,
    vatMinor: stays ? (amount?.vatMinor ?? null) : null,
  };
}

const FIELD = { amount: 'amountFrom', date: 'dateFrom', supplier: 'supplierFrom' } as const;

/** The one call: only the details whose value changes (a new expense names all it shows), and only the pictures unticked. */
export function resolveBodyOf(comparison: Comparison, choices: Choices): ResolveBooksCheckFindingRequest {
  const body: ResolveBooksCheckFindingRequest = {};
  const creates = comparison.compare.expenseId === null;
  for (const detail of DETAILS) {
    const side = standingSide(comparison, choices, detail);
    if (side && (creates || changes(comparison, choices, detail))) body[FIELD[detail]] = side.id;
  }
  if (choices.removed.length > 0) body.removeReceiptIds = [...choices.removed];
  return body;
}
