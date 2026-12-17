import type { BooksCheckFindingRecord } from '../repositories/ports.js';

/**
 * MUT-1804 (entry point 1, AC9): what the reconciliation found about a To review receipt, read from the profile's newest
 * run (the same findings, keys and dismissals as Books check: AC10, AC11; never a second copy). A receipt's expenses are
 * the ones a finding naming it points at (R5's candidates, R2's expense); the item carries the R18–R21 findings that
 * name one of them. None: an empty list, and the client shows nothing.
 */

export const RECONCILE_RULES: ReadonlySet<string> = new Set(['R18', 'R19', 'R20', 'R21']);

export interface ReviewFinding {
  id: string;
  rule: BooksCheckFindingRecord['rule'];
  action: BooksCheckFindingRecord['action'];
  actionArgs: BooksCheckFindingRecord['actionArgs'];
}

export function reviewFindingsByReceipt(receiptIds: readonly string[], findings: readonly BooksCheckFindingRecord[]): Map<string, ReviewFinding[]> {
  const wanted = new Set(receiptIds);
  const expensesOf = new Map<string, Set<string>>();
  for (const f of findings) {
    if (RECONCILE_RULES.has(f.rule)) continue;
    for (const r of f.refs.receiptIds) {
      if (!wanted.has(r)) continue;
      const set = expensesOf.get(r) ?? new Set<string>();
      for (const e of [...f.refs.expenseIds, ...f.refs.candidates.map((c) => c.expenseId)]) set.add(e);
      expensesOf.set(r, set);
    }
  }
  const reconciling = findings.filter((f) => RECONCILE_RULES.has(f.rule) && f.status === 'OPEN');
  const out = new Map<string, ReviewFinding[]>();
  for (const id of receiptIds) {
    const expenses = expensesOf.get(id);
    const list = expenses ? reconciling.filter((f) => f.refs.expenseIds.some((e) => expenses.has(e))) : [];
    out.set(id, list.map((f) => ({ id: f.id, rule: f.rule, action: f.action, actionArgs: f.actionArgs })));
  }
  return out;
}
