import { ApiError } from '../errors.js';
import type { BooksCheckFindingRecord } from '../repositories/ports.js';
import { assertFresh, type ApplyContext } from './apply.js';

/**
 * MUT-1219 (AC10, plan D7): a pair where neither document is filed (R2 `FILE_TOGETHER` with `expenseId: null`) is filed
 * by the person's own Approve: `POST /v1/receipts/{id}/approve` with `fileWith`. The books check still never approves;
 * it only lets the approve file the pair's other documents onto the new expense, in the same transaction
 * (`expenseReceipts.fileAsExpenseWithPair`), with the finding APPLIED and an inverse that unfiles them. Undo of that
 * finding leaves the approve itself, which the person undoes as any approve.
 */

const notInPair = () => new ApiError('VALIDATION_FAILED', 'These receipts are not one payment’s documents in the books check', { field: 'fileWith', reason: 'NOT_IN_PAIR' });

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** The open R2 finding naming `receiptId` and exactly the other documents `fileWith` names, still as it was found; else 422 or 409 STALE. */
export async function pairForApprove(ctx: Pick<ApplyContext, 'store' | 'organizationId'>, receiptId: string, fileWith: readonly string[]): Promise<BooksCheckFindingRecord> {
  if (fileWith.length === 0 || fileWith.includes(receiptId) || new Set(fileWith).size !== fileWith.length) throw notInPair();
  const findings = await ctx.store.booksCheck.openFindingsForReceipts(ctx.organizationId, [receiptId]);
  const finding = findings.find(
    // Every other document of the payment, no fewer: an APPLIED finding never leaves one of its documents behind.
    (f) => f.rule === 'R2' && f.action === 'FILE_TOGETHER' && !f.actionArgs.expenseId && f.refs.receiptIds.includes(receiptId) && sameIds(f.refs.receiptIds.filter((id) => id !== receiptId), fileWith),
  );
  if (!finding) throw notInPair();
  await assertFresh(ctx, finding);
  return finding;
}
