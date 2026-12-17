import type { IsoDate } from '../../dates.js';
import { addMonths, chequeWindow, coveredMonths, monthsBetween, type Reconciliation } from '../reconcile.js';
import { BANK_DATE_TOLERANCE_DAYS, CARD_POSTING_MONTHS_AFTER } from '../reconcile-config.js';
import { addDays } from '../../dates.js';
import type { SnapCheque, SnapCoverage, SnapExpense, SnapStatementRow } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * MUT-1804 (ADR-636): the reconciliation rules over one `reconcile()` result. All SUGGESTED; nothing is flagged for a
 * month no confirmed statement of the account covers (AC5). Findings carry ids and field values only: never an account
 * number, tail or label, an amount or a description (AC8).
 *
 *   R18  a money-out row of a confirmed statement that no expense or cheque stands for (a card's monthly total on a
 *        bank statement and a transfer between own accounts are never expected to)
 *   R19  a CARD or BANK expense naming an account whose statements cover its month, with no row
 *   R20  a matched pair whose method or account disagrees with the statement: SET_FIELD to the statement's value
 *   R21  a CLEARED cheque (or a DEPOSITED one past its window) with no bank row, where bank statements cover its window
 */

export function r18Findings(rows: readonly SnapStatementRow[], rec: Reconciliation): DraftFinding[] {
  return rows
    .filter((r) => r.expected && r.direction === 'OUT' && !rec.rowExpense.has(r.id) && !rec.rowCheque.has(r.id))
    .map((r) => ({
      rule: 'R18',
      confidence: 'SUGGESTED',
      subjectKey: `R18:s:${r.readId}:${r.rowKey}`,
      subjectOn: r.date,
      refs: { receiptIds: [], expenseIds: [], candidates: [] },
      action: 'REVIEW_STATEMENT_ROW',
      actionArgs: { readId: r.readId, rowKey: r.rowKey, kind: r.kind },
      fingerprintParts: [`row:${r.id}`, `entry:${r.entryKind}`],
    }));
}

/** Whether the account's confirmed statements cover every month an expense dated `on` could post in. */
function covers(months: ReadonlySet<string> | undefined, kind: string, on: IsoDate): boolean {
  if (!months) return false;
  const first = on.slice(0, 7);
  const last = kind === 'CARD' ? addMonths(first, CARD_POSTING_MONTHS_AFTER) : addDays(on, BANK_DATE_TOLERANCE_DAYS).slice(0, 7);
  return monthsBetween(`${first}-01`, `${last}-01`).every((m) => months.has(m));
}

export function r19Findings(expenses: readonly SnapExpense[], coverage: readonly SnapCoverage[], rec: Reconciliation): DraftFinding[] {
  const { byAccount } = coveredMonths(coverage);
  return expenses
    .filter((e) => (e.paidWith === 'CARD' || e.paidWith === 'BANK') && e.paymentAccountId && !rec.expenseRow.has(e.id) && covers(byAccount.get(e.paymentAccountId), e.paidWith, e.occurredOn))
    .map((e) => ({
      rule: 'R19',
      confidence: 'SUGGESTED',
      subjectKey: `R19:e:${e.id}`,
      subjectOn: e.occurredOn,
      refs: { receiptIds: [], expenseIds: [e.id], candidates: [] },
      action: 'REVIEW_EXPENSE_STATEMENT',
      actionArgs: { expenseId: e.id },
    }));
}

export function r20Findings(expenses: readonly SnapExpense[], rec: Reconciliation): DraftFinding[] {
  const out: DraftFinding[] = [];
  for (const e of expenses) {
    const row = rec.expenseRow.get(e.id);
    if (!row || e.billPosted) continue;
    const method = row.kind;
    // A bank row may be a cheque clearing; an unanswered method is R10's to ask.
    const methodOff = e.paidWith !== null && e.paidWith !== method && !(method === 'BANK' && e.paidWith === 'CHEQUE');
    const accountOff = !methodOff && row.accountId !== null && (e.paymentAccountId ?? null) !== null && e.paymentAccountId !== row.accountId;
    if (!methodOff && !accountOff) continue;
    out.push({
      rule: 'R20',
      confidence: 'SUGGESTED',
      subjectKey: `R20:e:${e.id}`,
      subjectOn: e.occurredOn,
      refs: { receiptIds: [], expenseIds: [e.id], candidates: [] },
      action: 'SET_FIELD',
      // The default fingerprint (the expense's version): apply re-reads it (assertFresh); the row never changes.
      actionArgs: methodOff ? { expenseId: e.id, field: 'paidWith', value: method, paymentAccountId: row.accountId } : { expenseId: e.id, field: 'paymentAccountId', value: row.accountId },
    });
  }
  return out;
}

export function r21Findings(cheques: readonly SnapCheque[], coverage: readonly SnapCoverage[], rec: Reconciliation, today: IsoDate): DraftFinding[] {
  const { bank } = coveredMonths(coverage);
  return [...cheques]
    .sort((a, b) => a.id.localeCompare(b.id))
    .filter((c) => {
      if (rec.chequeRow.has(c.id)) return false;
      const w = chequeWindow(c);
      const due = c.state === 'CLEARED' || (c.direction === 'RECEIVED' && c.state === 'DEPOSITED' && w.to < today);
      return due && monthsBetween(w.from, w.to).every((m) => bank.has(m));
    })
    .map((c) => ({
      rule: 'R21',
      confidence: 'SUGGESTED',
      subjectKey: `R21:c:${c.id}`,
      subjectOn: c.direction === 'ISSUED' ? c.maturityOn : c.handedOn,
      refs: { receiptIds: [], expenseIds: [], candidates: [] },
      action: 'REVIEW_CHEQUE',
      actionArgs: { chequeId: c.id },
      fingerprintParts: [`cheque:${c.id}:${String(c.version)}`],
    }));
}
