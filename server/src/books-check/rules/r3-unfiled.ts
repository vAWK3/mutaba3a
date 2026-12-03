import type { SnapReceipt } from '../types.js';
import type { DraftFinding } from './draft.js';

/** R3 (plan D4): a To-review receipt no copy, payment or match finding covers (read failures land here too): review it. */
export function r3Findings(receipts: readonly SnapReceipt[], covered: ReadonlySet<string>): DraftFinding[] {
  return receipts
    .filter((r) => r.filingStatus === 'TO_REVIEW' && !covered.has(r.id))
    .map((r) => ({
      rule: 'R3',
      confidence: 'SUGGESTED',
      subjectKey: `R3:r:${r.id}`,
      subjectOn: r.date ?? r.receivedOn,
      refs: { receiptIds: [r.id], expenseIds: [], candidates: [] },
      action: 'REVIEW',
      actionArgs: { receiptId: r.id },
    }));
}
