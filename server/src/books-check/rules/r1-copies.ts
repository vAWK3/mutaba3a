import type { SnapReceipt } from '../types.js';
import { byAge, type DraftFinding } from './draft.js';

export interface CopiesResult {
  findings: DraftFinding[];
  /** The receipts a finding would delete: never probes, never R2 members, never R3. */
  copyIds: Set<string>;
}

/**
 * R1 (plan D4): the same file uploaded twice, by `contentSha256` (MUT-1092) among the profile's live receipts. Keep the
 * FILED one, else the oldest; delete the others. EXACT while every copy to delete waits To review; a FILED copy (two
 * expenses carry the same file) is SUGGESTED, because deleting it changes a filed expense.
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
    const keep = sorted.find((r) => r.filingStatus === 'FILED') ?? sorted[0]!;
    const copies = sorted.filter((r) => r.id !== keep.id);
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
