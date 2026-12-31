import { matchScore } from '../../expenses/similarity.js';
import { invoiceAndReceipt, normalizeDocumentNumber, type DocumentNumber } from '../../expenses/identifiers.js';
import { ownExpenseNumbers } from './r6-duplicate-expenses.js';
import type { SnapExpense, SnapReceipt, SnapSibling } from '../types.js';
import { findCopies } from './r1-copies.js';
import type { DraftFinding } from './draft.js';

/**
 * R8 (MUT-1364, epic MUT-1362, ADR-502): one file or one purchase saved in two of the person's own profiles. Each
 * profile's run emits the same pair under the same key (the two ids sorted), so the finding shows in both reports.
 *
 * - Same `contentSha256`: EXACT. Neither receipt filed to a bill; neither an R1 copy inside its own profile (R1 goes first).
 * - Same purchase (R6's test: same currency and amount, at most 3 days apart, a similar vendor): SUGGESTED. Neither expense
 *   posted by a bill, not both carrying receipts, and dropped when the two are the expenses an R8 file pair is filed onto.
 *   MUT-2764: a pair whose documents carry one number is raised whatever its amounts and dates, both carrying receipts
 *   or not; one whose numbers of a kind differ, or a credit note and its invoice, is not.
 *
 * `refs` name only this profile's record; the other side is in `actionArgs` (ids only), and the engine's fingerprint
 * covers both. Never applied by Fix all: the person picks the side to keep.
 */

const hashedLive = (r: SnapReceipt, copies: ReadonlySet<string>): r is SnapReceipt & { contentSha256: string } => r.contentSha256 !== null && r.billId === null && !copies.has(r.id);
const pairKey = (kind: 'r' | 'e', a: string, b: string) => {
  const [low, high] = [a, b].sort();
  return `R8:${kind}:${low}:${kind}:${high}`;
};
const bucketOf = (e: SnapExpense) => `${e.currency}|${e.amountMinor}`;

function bucketed(expenses: readonly SnapExpense[]): Map<string, SnapExpense[]> {
  const out = new Map<string, SnapExpense[]>();
  for (const e of [...expenses].sort((a, b) => a.id.localeCompare(b.id))) {
    if (e.billPosted) continue;
    out.set(bucketOf(e), [...(out.get(bucketOf(e)) ?? []), e]);
  }
  return out;
}

/** The file pairs with one sibling; `covered` collects the expense pairs they are filed onto. */
function receiptPairs(mine: ReadonlyMap<string, SnapReceipt[]>, sibling: SnapSibling, covered: Set<string>): DraftFinding[] {
  const theirCopies = findCopies([...sibling.receipts].sort((a, b) => a.id.localeCompare(b.id))).copyIds;
  const out: DraftFinding[] = [];
  for (const other of [...sibling.receipts].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!hashedLive(other, theirCopies)) continue;
    for (const here of mine.get(other.contentSha256) ?? []) {
      if (here.expenseId && other.expenseId) covered.add(`${here.expenseId}|${other.expenseId}`);
      out.push({
        rule: 'R8',
        confidence: 'EXACT',
        subjectKey: pairKey('r', here.id, other.id),
        subjectOn: here.date ?? here.receivedOn,
        refs: { receiptIds: [here.id], expenseIds: [], candidates: [] },
        action: 'KEEP_ONE_OF_PAIR',
        actionArgs: { otherProfileId: sibling.profileId, thisReceiptId: here.id, otherReceiptId: other.id },
      });
    }
  }
  return out;
}

type Numbers = ReadonlyMap<string, readonly DocumentNumber[]>;
const keysOf = (numbers: readonly DocumentNumber[]) => new Set(numbers.flatMap((n) => normalizeDocumentNumber(n.value) ?? []));

/** The purchase pairs with one sibling, bucket by bucket and number by number (never every expense against every other). */
function expensePairs(mine: ReadonlyMap<string, SnapExpense[]>, sibling: SnapSibling, covered: ReadonlySet<string>, numbers: Numbers): DraftFinding[] {
  const here_ = [...mine.values()].flat();
  const theirs = [...bucketed(sibling.expenses).values()].flat();
  const theirNumbers = new Map<string, DocumentNumber[]>();
  for (const r of [...sibling.receipts, ...(sibling.papers ?? [])]) if (r.expenseId) theirNumbers.set(r.expenseId, [...(theirNumbers.get(r.expenseId) ?? []), ...(r.numbers ?? [])]);
  const numbersFor = ownExpenseNumbers([...here_, ...theirs], new Map([...numbers, ...theirNumbers]));

  const pairs = new Map<string, readonly [SnapExpense, SnapExpense]>();
  const byNumber = new Map<string, SnapExpense[]>();
  for (const e of here_) for (const key of keysOf(numbersFor(e))) byNumber.set(key, [...(byNumber.get(key) ?? []), e]);
  for (const other of theirs) {
    for (const here of mine.get(bucketOf(other)) ?? []) pairs.set(`${here.id}|${other.id}`, [here, other]);
    for (const key of keysOf(numbersFor(other))) for (const here of byNumber.get(key) ?? []) pairs.set(`${here.id}|${other.id}`, [here, other]);
  }

  const out: DraftFinding[] = [];
  const probe = (e: SnapExpense) => ({ amountMinor: e.amountMinor, currency: e.currency, occurredOn: e.occurredOn, vendor: e.vendor, numbers: numbersFor(e) });
  for (const [key, [here, other]] of pairs) {
    if (covered.has(key)) continue;
    const m = matchScore(probe(here), probe(other));
    if (!m.matches || m.vendorMatch !== 'similar') continue;
    // By amount and date alone, two purchases that each have their own receipt are two purchases.
    if (!m.sameNumber && here.receiptIds.length > 0 && other.receiptIds.length > 0) continue;
    out.push({
      rule: 'R8',
      confidence: 'SUGGESTED',
      subjectKey: pairKey('e', here.id, other.id),
      subjectOn: here.occurredOn,
      refs: { receiptIds: [], expenseIds: [here.id], candidates: [] },
      action: 'KEEP_ONE_OF_PAIR',
      actionArgs: { otherProfileId: sibling.profileId, thisExpenseId: here.id, otherExpenseId: other.id, ...(m.sameNumber ? { sameNumber: m.sameNumber.value, sameNumberKind: m.sameNumber.kind } : {}), ...(invoiceAndReceipt(numbersFor(here), numbersFor(other)) ? { relation: 'invoice_receipt' } : {}) },
    });
  }
  return out;
}

export function r8Findings(receipts: readonly SnapReceipt[], expenses: readonly SnapExpense[], copyIds: ReadonlySet<string>, siblings: readonly SnapSibling[], numbers: Numbers = new Map()): DraftFinding[] {
  if (siblings.length === 0) return [];
  const mineBySha = new Map<string, SnapReceipt[]>();
  for (const r of receipts) if (hashedLive(r, copyIds)) mineBySha.set(r.contentSha256, [...(mineBySha.get(r.contentSha256) ?? []), r]);
  const mineByBucket = bucketed(expenses);
  const out: DraftFinding[] = [];
  for (const sibling of [...siblings].sort((a, b) => a.profileId.localeCompare(b.profileId))) {
    const covered = new Set<string>();
    out.push(...receiptPairs(mineBySha, sibling, covered), ...expensePairs(mineByBucket, sibling, covered, numbers));
  }
  return out;
}
