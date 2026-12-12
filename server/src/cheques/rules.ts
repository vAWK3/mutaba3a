import { ApiError } from '../errors.js';
import { assertIsoDate } from '../agreements/compose.js';
import { daysBetween, type IsoDate } from '../dates.js';

/**
 * MUT-1443 (epic MUT-1401, ADR-493): a cheque's details, the pure rules. The fields are what the cheque prints (number,
 * bank, branch, account, the date written on it) and who it names (drawer, payee). The account number is kept whole
 * (the receipt and the uniform file's field 1309 print it) and is customer data: no message here ever echoes a value,
 * and nothing logs, audits or sends it to analytics.
 */

/** The uniform file's widths (D120 1310 N10, 1309 N15): nothing longer can be reported. */
export const CHEQUE_NUMBER_MAX = 10;
export const BRANCH_MAX = 5;
export const ACCOUNT_MAX = 15;
export const NAME_MAX = 80;
/** MUT-1825: the typed name of a bank outside the Israeli list. */
export const BANK_NAME_MAX = 60;
/** A cheque dated this long before its payment can no longer be deposited (Israeli practice: six months). */
export const MATURITY_PAST_DAYS = 183;
/** Post-dated cheques are handed over for up to three years of instalments. */
export const MATURITY_FUTURE_DAYS = 3 * 366;

/** The fields a person types or a reading fills; everything else on a cheque comes from its payment. */
export interface ChequeFieldsInput {
  number: string;
  bankCode: string;
  branch: string;
  account: string;
  maturityOn: string;
  /** MUT-1825: the bank's name as typed, for a bank outside the Israeli list. */
  bankName?: string | null | undefined;
  drawerName?: string | null | undefined;
  payeeName?: string | null | undefined;
}

export interface ChequeFields {
  number: string;
  bankCode: string;
  branch: string;
  account: string;
  maturityOn: IsoDate;
  bankName: string | null;
  drawerName: string | null;
  payeeName: string | null;
}

function refused(reason: string, message: string, field: string): ApiError {
  return new ApiError('VALIDATION_FAILED', message, { reason, field });
}

/** Digits only (spaces and dashes a person types are dropped), 1 to `max` of them; refused with `reason` otherwise. */
function digits(value: string, max: number, reason: string, message: string, field: string): string {
  const plain = value.replace(/[\s-]/g, '');
  if (!new RegExp(`^\\d{1,${max}}$`).test(plain)) throw refused(reason, message, field);
  return plain;
}

export function checkedChequeNumber(value: string): string {
  return digits(value, CHEQUE_NUMBER_MAX, 'CHEQUE_NUMBER_INVALID', `The cheque number is 1 to ${CHEQUE_NUMBER_MAX} digits`, 'cheque.number');
}

/** The bank's code as the cheque prints it (1 to 3 digits). A code outside the Israeli list is accepted (ADR-488). */
export function checkedChequeBankCode(value: string): string {
  return digits(value, 3, 'BANK_CODE_INVALID', 'The bank code is 1 to 3 digits', 'cheque.bankCode');
}

export function checkedBranch(value: string): string {
  return digits(value, BRANCH_MAX, 'BRANCH_INVALID', `The branch is 1 to ${BRANCH_MAX} digits`, 'cheque.branch');
}

export function checkedAccount(value: string): string {
  return digits(value, ACCOUNT_MAX, 'ACCOUNT_INVALID', `The account is 1 to ${ACCOUNT_MAX} digits`, 'cheque.account');
}

/**
 * The date written on the cheque, against the day its payment is dated: not more than six months before it (too old
 * to deposit) and not more than three years after it.
 */
export function checkedMaturity(value: string, paymentOn: IsoDate): IsoDate {
  let date: IsoDate;
  try {
    date = assertIsoDate(value, 'cheque.maturityOn');
  } catch {
    throw refused('MATURITY_INVALID', 'maturityOn is a date (YYYY-MM-DD)', 'cheque.maturityOn');
  }
  const days = daysBetween(paymentOn, date);
  if (days < -MATURITY_PAST_DAYS) throw refused('MATURITY_INVALID', 'The cheque is dated more than six months before its payment', 'cheque.maturityOn');
  if (days > MATURITY_FUTURE_DAYS) throw refused('MATURITY_INVALID', 'The cheque is dated more than three years after its payment', 'cheque.maturityOn');
  return date;
}

/** Trimmed; empty is none; at most 80 characters. */
export function checkedName(value: string | null | undefined, field: 'drawerName' | 'payeeName'): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') return null;
  if (trimmed.length > NAME_MAX) throw refused('NAME_TOO_LONG', `${field} is at most ${NAME_MAX} characters`, `cheque.${field}`);
  return trimmed;
}

/** MUT-1825: trimmed; empty is none; at most 60 characters. */
export function checkedBankName(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed === '') return null;
  if (trimmed.length > BANK_NAME_MAX) throw refused('NAME_TOO_LONG', `bankName is at most ${BANK_NAME_MAX} characters`, 'cheque.bankName');
  return trimmed;
}

/** Every field checked, in the order a form shows them, so the first wrong one is the one answered. */
export function checkedChequeFields(input: ChequeFieldsInput, paymentOn: IsoDate): ChequeFields {
  return {
    number: checkedChequeNumber(input.number),
    bankCode: checkedChequeBankCode(input.bankCode),
    branch: checkedBranch(input.branch),
    account: checkedAccount(input.account),
    maturityOn: checkedMaturity(input.maturityOn, paymentOn),
    bankName: checkedBankName(input.bankName),
    drawerName: checkedName(input.drawerName, 'drawerName'),
    payeeName: checkedName(input.payeeName, 'payeeName'),
  };
}

/** Post-dated: the cheque is dated after the day it was handed over (or paid with). */
export function isPostDated(maturityOn: IsoDate, paymentOn: IsoDate): boolean {
  return maturityOn > paymentOn;
}
