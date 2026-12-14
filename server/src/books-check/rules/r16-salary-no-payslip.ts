import type { SnapExpense } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R16 (MUT-1575, epic MUT-989, ADR-559): a Salaries expense no payslip proves. There is no rule body here: the snapshot
 * carries `salaryNoPayslipIds`, the ids the payroll store's own query answered for the window (a live, approved
 * expense in the Salaries category that no live payslip is linked to). One SUGGESTED finding per expense; its fix opens
 * the payslip filing with the expense's month. R4 stands aside for these (R16 is their one reminder, as R12 is for bills).
 */
export function r16Findings(expenses: readonly SnapExpense[], salaryNoPayslipIds: ReadonlySet<string>): DraftFinding[] {
  return expenses
    .filter((e) => salaryNoPayslipIds.has(e.id) && !e.billPosted)
    .map((e) => ({
      rule: 'R16',
      confidence: 'SUGGESTED',
      subjectKey: `R16:e:${e.id}`,
      subjectOn: e.occurredOn,
      refs: { receiptIds: [], expenseIds: [e.id], candidates: [] },
      action: 'ADD_PAYSLIP',
      actionArgs: { expenseId: e.id, month: e.occurredOn.slice(0, 7) },
    }));
}
