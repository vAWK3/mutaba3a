import { isIsoDate } from '../dates.js';
import { ApiError } from '../errors.js';

/** A currency code. Not the supported list: rows in a removed currency stay readable and editable (MUT-388). */
const CURRENCY_CODE = /^[A-Z]{3}$/;

/**
 * MUT-2089: the last word on an expense row, in both stores (Postgres and the memory store the portal's local mode runs
 * on), whatever path writes it: the routes, inbox filing, receipt approval, statement rows, bill postings and MCP. Every
 * path already parses its own amount; this keeps an empty expense (no amount, zero, no currency, no date) out of the
 * books even when a path forgets. A negative amount is only a statement row's money back (`STATEMENT_CAPTURE_SOURCE`),
 * which `allowNegative` says.
 */
export function assertExpenseRowWritable(row: { amountMinor: bigint | null | undefined; currency: string | null | undefined; occurredOn: string | null | undefined }, options: { allowNegative?: boolean } = {}): void {
  const amount = row.amountMinor;
  if (typeof amount !== 'bigint' || amount === 0n || (amount < 0n && !options.allowNegative)) {
    throw new ApiError('VALIDATION_FAILED', 'An expense amount must be greater than zero', { reason: 'AMOUNT_INVALID', field: 'amount' });
  }
  if (typeof row.currency !== 'string' || !CURRENCY_CODE.test(row.currency)) {
    throw new ApiError('VALIDATION_FAILED', 'An expense needs a currency', { reason: 'CURRENCY_INVALID', field: 'currency' });
  }
  if (typeof row.occurredOn !== 'string' || !isIsoDate(row.occurredOn)) {
    throw new ApiError('VALIDATION_FAILED', 'An expense needs a valid date', { reason: 'DATE_INVALID', field: 'occurredOn' });
  }
}

/** MUT-2409: a cheque is written with an expense only when the expense was paid by cheque; the routes answer the same reason first. */
export function assertChequeExpense(row: { paidWith?: string | null | undefined }, cheque: object | null | undefined): void {
  if (cheque && row.paidWith !== 'CHEQUE') throw new ApiError('VALIDATION_FAILED', 'Only an expense paid directly by cheque takes a cheque', { reason: 'CHEQUE_METHOD_MISMATCH', field: 'cheque' });
}

/**
 * An update patch keeps the row non-empty: an amount it sets is never zero (a statement's money back keeps its sign
 * through an Undo, so the sign is not judged here), and a currency or date it sets is valid.
 */
export function assertExpensePatchWritable(patch: { amountMinor?: bigint | null; currency?: string | null; occurredOn?: string | null }): void {
  if ('amountMinor' in patch && patch.amountMinor !== undefined && (typeof patch.amountMinor !== 'bigint' || patch.amountMinor === 0n)) {
    throw new ApiError('VALIDATION_FAILED', 'An expense amount must be greater than zero', { reason: 'AMOUNT_INVALID', field: 'amount' });
  }
  if ('currency' in patch && patch.currency !== undefined && (typeof patch.currency !== 'string' || !CURRENCY_CODE.test(patch.currency))) {
    throw new ApiError('VALIDATION_FAILED', 'An expense needs a currency', { reason: 'CURRENCY_INVALID', field: 'currency' });
  }
  if ('occurredOn' in patch && patch.occurredOn !== undefined && (typeof patch.occurredOn !== 'string' || !isIsoDate(patch.occurredOn))) {
    throw new ApiError('VALIDATION_FAILED', 'An expense needs a valid date', { reason: 'DATE_INVALID', field: 'occurredOn' });
  }
}
