import type { SuggestedProfile } from '../expenses/profile-suggestion.js';
import type { Currency } from '../money.js';
import type { OcrLine } from '../receipts/extract/types.js';

/**
 * MUT-791: what a bank or card statement says, read row by row. Pure types. Money is in minor units of its own
 * currency (ADR-004), signed from the account holder's side: negative is money out (a purchase, a debit), positive is
 * money in (a refund, a deposit). Nothing here is ever logged: a statement is sensitive (epic MUT-790).
 */

/** One window of the file as the OCR service read it (two PDF pages at a time). */
export interface StatementWindow {
  /** The page the window starts on (1-based). */
  firstPage: number;
  lines: readonly (OcrLine & { page?: number | undefined })[];
  pdfText?: string | null | undefined;
}

export type StatementKind = 'card' | 'bank' | 'unknown';

export interface StatementTransaction {
  /** The page the row was read on (1-based). */
  page: number;
  /** YYYY-MM-DD: the day of the purchase or the movement. */
  date: string;
  description: string;
  /** The statement's own category column (an Israeli card's ענף), when it prints one. */
  category: string | null;
  /** Signed, in minor units of `currency`, as a decimal string (bigint on the wire). */
  amountMinor: string;
  currency: Currency;
  /** A purchase in another currency, or an instalment purchase's full price: what was spent, before it was charged. */
  original: { amountMinor: string; currency: Currency } | null;
  /** An instalment purchase: which payment this row is, of how many. */
  installment: { number: number; of: number } | null;
  /** The running balance printed on the row (bank statements), signed, in `currency`. */
  balanceMinor: string | null;
  /**
   * Stable across uploads of the same statement: the account's last digits, the date, the amount, the currency, the
   * description and how many identical rows came before this one in the file. MUT-792 dedupes on it.
   */
  rowKey: string;
  /** MUT-1391 (an agent's lines only): the profile suggested for the row when it was sent; null: the person chooses. */
  suggestedProfileId?: string | null;
  /** MUT-2768, an agent's review: why that profile was suggested. */
  suggestedProfile?: SuggestedProfile;
  /** MUT-1391: the To-review receipt the agent uploaded for this line. */
  receiptId?: string | null;
  /** MUT-1391: what the agent wrote beside the vendor; Confirm keeps it as the entry's note. */
  note?: string | null;
}

export type UnreadableReason =
  /** A row that prints money but no date the reader could read. */
  | 'date_unreadable'
  /** A row that prints a date but no amount the reader could read. */
  | 'amount_unreadable'
  /** The amount names a currency the API doesn't take, or none, and the statement names none either (ADR-004). */
  | 'currency_unknown'
  /**
   * Money in or money out can't be told: no sign, no debit/credit column, and the balance doesn't settle it. Since MUT-792
   * such a row (its date and amount read) is returned in `undecided`, no longer here; the reason stays for older results.
   */
  | 'sign_unknown'
  /** The OCR service was unsure of the date or the amount (under 0.6). */
  | 'low_confidence';

/** A row the reader saw but could not read. Returned, never dropped (MUT-791 AC2). */
export interface UnreadableRow {
  page: number;
  /** The row as printed, so the person can type it in (MUT-793). Stored with the rows, never logged. */
  text: string;
  reason: UnreadableReason;
}

/**
 * MUT-792 (review finding R1, amends ADR-362 d5): a row whose date and amount were read but whose sign wasn't. It comes
 * back with its unsigned amount so the person can say money in or out; the suggestion is SKIP `sign` until they do.
 */
export interface UndecidedRow {
  page: number;
  date: string;
  description: string;
  /** Unsigned, in minor units of `currency`, as a decimal string. */
  amountMinor: string;
  currency: Currency;
  /** The same row key scheme as a transaction (the amount marked unsigned), so choices and duplicates address it. */
  rowKey: string;
}

/** A total the statement prints for a section, against the sum of the rows read in it. */
export interface SectionCheck {
  page: number;
  /** The total printed, in minor units of the statement's currency (unsigned, as printed). */
  printedMinor: string;
  /** The rows read in the section, summed the same way (unsigned). */
  readMinor: string;
  matches: boolean;
  /** MUT-1391: the total's currency, when the lines are in several; absent: the reading's own. */
  currency?: Currency;
}

export interface StatementReading {
  kind: StatementKind;
  /** The last four digits of the card or account, when the statement prints them; never more. */
  accountTail: string | null;
  /** YYYY-MM-DD: the statement's own date (a card's billing date), when it prints one. */
  statementDate: string | null;
  /** The account's currency: what an amount printed without a mark is in. */
  currency: Currency | null;
  transactions: StatementTransaction[];
  unreadable: UnreadableRow[];
  /** MUT-792: rows read except for their sign. Absent on a result stored before MUT-792 (read as empty). */
  undecided?: UndecidedRow[];
  checks: SectionCheck[];
}
