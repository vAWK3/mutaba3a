/**
 * MUT-1804 (ADR-636): the reconciliation's constants, as Basel answered brief §11 (decision D2 = A, 2026-12-17). One
 * place, so a later answer is a one-line change here.
 */

/** (1) A cheque matches one bank row; rows of one deposit day are never summed. */
export const CHEQUE_MATCHES_ONE_ROW = true;

/** (2) Card instalments: one expense per charge, as statements read today (each charge row matches one expense). */
export const INSTALMENT_ONE_EXPENSE_PER_CHARGE = true;

/** (3) R21: an ISSUED cheque is expected on the bank statement within this many days after the date on it. */
export const ISSUED_CHEQUE_WINDOW_DAYS = 30;
/** (3) R21: a RECEIVED cheque is expected within this many days after it was handed over. */
export const RECEIVED_CHEQUE_WINDOW_DAYS = 10;
/** A cheque may reach the bank a few days before its date (the bank's own posting). */
export const CHEQUE_EARLY_DAYS = 3;

/** (4) A bank row matches an expense dated within this many days either side (`expenses/similarity.ts`'s window). */
export const BANK_DATE_TOLERANCE_DAYS = 3;
/** (4) A card purchase may post in its own statement month or the next one (months after the purchase's month). */
export const CARD_POSTING_MONTHS_AFTER = 1;

/** (5) R18–R21 and the scoped run on filing stay off until Basel has read one month of dry-run counts (BOOKS_RECONCILE_ENABLED). */
export const RECONCILE_DEFAULT_ON = false;
