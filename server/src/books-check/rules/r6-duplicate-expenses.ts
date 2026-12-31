import { daysBetween } from '../../dates.js';
import { invoiceAndReceipt, normalizeDocumentNumber, vendorOwnNumbers, type DocumentNumber } from '../../expenses/identifiers.js';
import { MATCH_DATE_WINDOW_DAYS, matchScore } from '../../expenses/similarity.js';
import { vendorNameKey } from '../../vendors/keys.js';
import type { SnapExpense } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';

/**
 * R6 (plan D4): two expenses that look like one purchase: `similarity.matchScore` (same currency and amount, ≤ 3 days
 * apart) with a similar vendor. Keep the one matched to a statement, else the one with a receipt, else the older. Always
 * SUGGESTED. Never an expense a bill posted. MUT-2819: a pair that both carry a picture is raised too, for the person to
 * compare side by side.
 * MUT-2764: a pair whose documents carry one number is raised whatever its amounts and dates; one whose numbers of a
 * kind differ, or a credit note and its invoice, is not.
 * Bucketed by (currency, amount) and swept by date, and by number, so a profile is never compared pair by pair.
 */
/** The one of the two that has it, when exactly one does. */
function preferred(pair: readonly [SnapExpense, SnapExpense], has: (e: SnapExpense) => boolean): SnapExpense | null {
  const with_ = pair.filter(has);
  return with_.length === 1 ? with_[0]! : null;
}

const vendorOf = (e: SnapExpense) => (e.vendor ? vendorNameKey(e.vendor) : '');

/** Each expense's numbers without its vendor's own (MUT-2093), told by all the expenses handed in. */
export function ownExpenseNumbers(expenses: readonly SnapExpense[], numbers: ReadonlyMap<string, readonly DocumentNumber[]>): (e: SnapExpense) => readonly DocumentNumber[] {
  const own = vendorOwnNumbers(expenses.map((e) => ({ vendor: vendorOf(e), currency: e.currency, amountMinor: e.amountMinor, numbers: numbers.get(e.id) ?? [] })));
  return (e) => (numbers.get(e.id) ?? []).filter((n) => !own.has(`${vendorOf(e)}|${normalizeDocumentNumber(n.value)}`));
}

export function r6Findings(expenses: readonly SnapExpense[], numbers: ReadonlyMap<string, readonly DocumentNumber[]> = new Map()): DraftFinding[] {
  const open = expenses.filter((e) => !e.billPosted);
  const numbersFor = ownExpenseNumbers(open, numbers);
  const probe = (e: SnapExpense) => ({ amountMinor: e.amountMinor, currency: e.currency, occurredOn: e.occurredOn, vendor: e.vendor, numbers: numbersFor(e) });

  const out = new Map<string, DraftFinding>();
  const consider = (a: SnapExpense, b: SnapExpense) => {
    const m = matchScore(probe(a), probe(b));
    if (!m.matches || m.vendorMatch !== 'similar') return;
    const keep = preferred([a, b], (e) => (e.statementConfirmIds?.length ?? 0) > 0) ?? preferred([a, b], (e) => e.receiptIds.length > 0) ?? [a, b].sort(byAge)[0]!;
    const extra = keep === a ? b : a;
    const [x, y] = [a.id, b.id].sort();
    out.set(`R6:e:${x}:e:${y}`, {
      rule: 'R6',
      confidence: 'SUGGESTED',
      subjectKey: `R6:e:${x}:e:${y}`,
      subjectOn: extra.occurredOn,
      refs: { receiptIds: [], expenseIds: [keep.id, extra.id], candidates: [] },
      action: 'DELETE_EXTRA',
      actionArgs: { keepExpenseId: keep.id, deleteExpenseId: extra.id, ...(m.sameNumber ? { sameNumber: m.sameNumber.value, sameNumberKind: m.sameNumber.kind } : {}), ...(invoiceAndReceipt(numbersFor(a), numbersFor(b)) ? { relation: 'invoice_receipt' } : {}) },
    });
  };

  const buckets = new Map<string, SnapExpense[]>();
  const byNumber = new Map<string, SnapExpense[]>();
  for (const e of open) {
    const key = `${e.currency}|${e.amountMinor}`;
    buckets.set(key, [...(buckets.get(key) ?? []), e]);
    for (const n of new Set(numbersFor(e).map((n) => normalizeDocumentNumber(n.value)))) {
      if (n) byNumber.set(n, [...(byNumber.get(n) ?? []), e]);
    }
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.id.localeCompare(b.id));
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length && daysBetween(list[i]!.occurredOn, list[j]!.occurredOn) <= MATCH_DATE_WINDOW_DAYS; j += 1) consider(list[i]!, list[j]!);
    }
  }
  for (const list of byNumber.values()) {
    for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) consider(list[i]!, list[j]!);
  }
  return [...out.values()];
}
