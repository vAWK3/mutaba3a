import type { SnapReceipt } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';

export interface CopiesResult {
  findings: DraftFinding[];
  /** The receipts a finding would delete: never probes, never R2 members, never R3. */
  copyIds: Set<string>;
}

/** Where a FILED receipt is filed: its expense, else its bill; null when neither (then it proves nothing apart). */
const targetOf = (r: SnapReceipt): string | null => (r.filingStatus !== 'FILED' ? null : r.expenseId ? `e:${r.expenseId}` : r.billId ? `b:${r.billId}` : null);

/**
 * The receipts of one hash to keep: every FILED one when each is filed onto a different expense or bill (one document
 * proving several payments, a statement: MUT-1306, ADR-432 Amendment 2); otherwise the FILED one, else the oldest.
 */
function keptOf(sorted: readonly SnapReceipt[]): SnapReceipt[] {
  const filed = sorted.filter((r) => r.filingStatus === 'FILED');
  const targets = filed.map(targetOf);
  if (filed.length > 1 && targets.every((t) => t !== null) && new Set(targets).size === filed.length) return filed;
  return [filed[0] ?? sorted[0]!];
}

/**
 * R1 (plan D4): the same file uploaded twice, by `contentSha256` (MUT-1092) among the profile's live receipts. Keep the
 * FILED one, else the oldest; delete the others. EXACT while every copy to delete waits To review; a FILED copy (the same
 * file twice on one expense) is SUGGESTED, because deleting it changes a filed expense. MUT-1306: one file filed onto
 * several different expenses or bills is kept on each and raises nothing; only a To-review copy of it is a copy.
 */
export function findCopies(receipts: readonly SnapReceipt[]): CopiesResult {
  const bySha = new Map<string, SnapReceipt[]>();
  for (const r of receipts) {
    if (!r.contentSha256) continue;
    const list = bySha.get(r.contentSha256);
    if (list) list.push(r);
    else bySha.set(r.contentSha256, [r]);
  }
  const findings: DraftFinding[] = [];
  const copyIds = new Set<string>();
  for (const [sha, group] of [...bySha.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (group.length < 2) continue;
    const sorted = [...group].sort(byAge);
    const kept = keptOf(sorted);
    const keep = kept[0]!;
    const copies = sorted.filter((r) => !kept.includes(r));
    if (copies.length === 0) continue;
    for (const c of copies) copyIds.add(c.id);
    findings.push({
      rule: 'R1',
      confidence: copies.every((c) => c.filingStatus === 'TO_REVIEW') ? 'EXACT' : 'SUGGESTED',
      subjectKey: `R1:${sha}`,
      subjectOn: keep.date ?? keep.receivedOn,
      refs: { receiptIds: [keep.id, ...copies.map((c) => c.id)], expenseIds: [], candidates: [] },
      action: 'DELETE_COPY',
      actionArgs: { keepReceiptId: keep.id, deleteReceiptIds: copies.map((c) => c.id) },
    });
  }
  return { findings, copyIds };
}
