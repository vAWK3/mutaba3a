import { ApiError } from '../errors.js';
import type { PaymentAccountKind, PaymentAccountRecord, PaymentMethod } from '../repositories/ports.js';

/**
 * MUT-1472 (epic MUT-1402, ADR-482): a profile's payment accounts, the pure rules.
 *
 * Only the last 4 digits of a card or a bank account are ever stored (as MUT-791 does for statements): never a full
 * number, an expiry date or a CVV, so the product stays out of PCI DSS scope. A label that holds 5 or more digits in a
 * row (spaces and dashes ignored) is refused: it looks like a pasted account number. Tails and labels are customer
 * data: never in an error message, a log line, Sentry or PostHog.
 */

export const PAYMENT_ACCOUNT_KINDS = ['CARD', 'BANK'] as const satisfies readonly PaymentAccountKind[];
export const LABEL_MAX = 40;
const TAIL = /^\d{4}$/;
const BANK_CODE = /^\d{1,3}$/;

/** Where a payment account is named: an expense, a bill payment, or an income payment (money received). */
export type AccountUse = 'expense' | 'billPayment' | 'income';

function refused(reason: string, message: string, field: string): ApiError {
  return new ApiError('VALIDATION_FAILED', message, { reason, field });
}

/** 5 or more digits in a row once spaces, dashes and dots are dropped: a pasted card or account number. */
export function looksLikeAccountNumber(text: string): boolean {
  return /\d{5,}/.test(text.replace(/[\s.-]/g, ''));
}

/** The last 4 digits, exactly. Anything longer that is all digits answers LOOKS_LIKE_ACCOUNT_NUMBER. Never echoes the value. */
export function checkedTail(tail: string): string {
  const trimmed = tail.trim();
  if (TAIL.test(trimmed)) return trimmed;
  if (looksLikeAccountNumber(trimmed)) throw refused('LOOKS_LIKE_ACCOUNT_NUMBER', 'Only the last 4 digits are kept', 'tail');
  throw refused('TAIL_INVALID', 'tail must be the last 4 digits', 'tail');
}

/** Trimmed; empty is none. A label with 5+ digits in a row is refused (never echoed). */
export function checkedLabel(label: string | null | undefined): string | null {
  const trimmed = label?.trim() ?? '';
  if (trimmed === '') return null;
  if (looksLikeAccountNumber(trimmed)) throw refused('LOOKS_LIKE_ACCOUNT_NUMBER', 'A label cannot hold an account number', 'label');
  if (trimmed.length > LABEL_MAX) throw refused('LABEL_TOO_LONG', `label is at most ${LABEL_MAX} characters`, 'label');
  return trimmed;
}

export const ISSUER_MAX = 40;

/**
 * MUT-1639 (ADR-499): who issued a card (e.g. "Isracard", "Visa Cal"), CARD accounts only. Trimmed; empty is none; never
 * an account number (5+ digits in a row is refused, never echoed).
 */
export function checkedIssuer(kind: PaymentAccountKind, issuer: string | null | undefined): string | null {
  const trimmed = issuer?.trim() ?? '';
  if (trimmed === '') return null;
  if (kind !== 'CARD') throw refused('ISSUER_ONLY_FOR_CARD', 'issuer belongs to a card', 'issuer');
  if (looksLikeAccountNumber(trimmed)) throw refused('LOOKS_LIKE_ACCOUNT_NUMBER', 'An issuer cannot hold an account number', 'issuer');
  if (trimmed.length > ISSUER_MAX) throw refused('ISSUER_TOO_LONG', `issuer is at most ${ISSUER_MAX} characters`, 'issuer');
  return trimmed;
}

/** The Israeli bank code (1 to 3 digits, e.g. 10 Leumi, 12 Hapoalim), BANK accounts only. */
export function checkedBankCode(kind: PaymentAccountKind, bankCode: string | null | undefined): string | null {
  const trimmed = bankCode?.trim() ?? '';
  if (trimmed === '') return null;
  if (kind !== 'BANK') throw refused('BANK_CODE_ONLY_FOR_BANK', 'bankCode belongs to a bank account', 'bankCode');
  if (!BANK_CODE.test(trimmed)) throw refused('BANK_CODE_INVALID', 'bankCode is the bank’s 1 to 3 digit code', 'bankCode');
  return trimmed;
}

/**
 * The kind of account a payment method takes by default in this use, or null when the method takes none (CASH; CHEQUE,
 * which has no default: the account it is drawn on is named, see `namedAccountKindFor`, MUT-1827). Expenses and bill
 * payments: a card payment names a card, a transfer names the bank account it left from. Income (Basel, 2026-12-08): card income settles into a bank account, so CARD and BANK
 * both name a BANK account.
 */
export function accountKindFor(use: AccountUse, method: PaymentMethod | null | undefined): PaymentAccountKind | null {
  if (method === 'BANK') return 'BANK';
  if (method === 'CARD') return use === 'income' ? 'BANK' : 'CARD';
  return null;
}

/**
 * The kind of account a payment may NAME. As `accountKindFor`, plus (MUT-1827) a CHEQUE the business pays with: it
 * names the BANK account it is drawn on. A cheque never takes the BANK default (that is `accountKindFor`'s null).
 */
export function namedAccountKindFor(use: AccountUse, method: PaymentMethod | null | undefined): PaymentAccountKind | null {
  return method === 'CHEQUE' && use !== 'income' ? 'BANK' : accountKindFor(use, method);
}

/** The account named for a payment fits its method, and is live (an archived account stays on old rows only). */
export function assertAccountFits(use: AccountUse, method: PaymentMethod | null | undefined, account: Pick<PaymentAccountRecord, 'kind' | 'archivedAt'>): void {
  const kind = namedAccountKindFor(use, method);
  if (kind === null || kind !== account.kind) {
    throw refused('ACCOUNT_KIND_MISMATCH', kind === null ? 'This payment method takes no card or bank account' : `This payment method takes a ${kind === 'CARD' ? 'card' : 'bank account'}`, 'paymentAccountId');
  }
  if (account.archivedAt !== null) throw refused('ACCOUNT_ARCHIVED', 'That card or bank account was removed', 'paymentAccountId');
}

/** A statement reading's kind as an account kind: a card statement is a card's, a bank statement a bank account's. */
export function statementAccountKind(kind: 'card' | 'bank' | 'unknown'): PaymentAccountKind | null {
  return kind === 'card' ? 'CARD' : kind === 'bank' ? 'BANK' : null;
}

/** How a statement's expense rows were paid: a card statement's rows by CARD, a bank statement's by BANK. */
export function paidWithForAccount(kind: PaymentAccountKind): PaymentMethod {
  return kind;
}
