import type { DocumentNumber } from '../expenses/identifiers.js';
import type { ReceiptDocumentKind } from '../repositories/ports.js';
import type { IsoDate } from '../dates.js';
import type { LedgerFacts } from '../general-ledger/audit.js';
import type { VatAtRisk } from '../expenses/vat-at-risk.js';

/**
 * MUT-1060 (epic MUT-1055, ADR-432): the books check's shapes. The engine reads a `Snapshot` (plain data, no Prisma) and
 * returns `Finding`s; the run layer (run.ts) stores them. Plan: `.claude/designs/mut-1055/plan.md` D1–D5.
 */

/** Bump when a rule changes what it finds: a new version re-emits findings; dismissals hold while the fingerprint does. */
export const ENGINE_VERSION = 12;

/** R8 is MUT-1364's (copies across the person's own profiles, ADR-502); R9 is MUT-1409's (the business type is missing). */
export const RULES = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27'] as const;
export type Rule = (typeof RULES)[number];

/** Plan D3: EXACT only when nothing else could be meant; everything else is SUGGESTED, one at a time. */
export type Confidence = 'EXACT' | 'SUGGESTED';

export type FindingAction =
  /** R1: delete the other copies of one file (`keepReceiptId`, `deleteReceiptIds`). */
  | 'DELETE_COPY'
  /** R2: file the receipts of one payment onto one expense (`expenseId` null: file both when one is approved). */
  | 'FILE_TOGETHER'
  /** R3: open the receipt's review. */
  | 'REVIEW'
  /** R4: attach a receipt to the expense. */
  | 'ADD_RECEIPT'
  /** R5: file the receipt onto the expense. */
  | 'FILE_ONTO'
  /** R6: delete the extra expense of a pair (`keepExpenseId`, `deleteExpenseId`). */
  | 'DELETE_EXTRA'
  /** R7: set one field of an expense (`field`, `value`). */
  | 'SET_FIELD'
  /** R7: open the expense (nothing to suggest for the field). */
  | 'OPEN_EXPENSE'
  /** R9: open the profile's Business details (the portal and the phone open it; nothing to apply here). */
  | 'OPEN_BUSINESS_DETAILS'
  /** R10 (MUT-1422): answer "How was it paid?" for the expense (the same choice as the expense's; nothing to apply here). */
  | 'ANSWER_PAID_WITH'
  /** R11: open Pay bill for the bill (`billId`). */
  | 'PAY_BILL'
  /** R12: add the קבלה on the bill's payment (`billId`). */
  | 'ADD_BILL_RECEIPT'
  /** R13: add the cheque's photo (dark until the cheque model). */
  | 'ADD_CHEQUE_IMAGE'
  /** R14 (MUT-1662): open the written-off item (the Written off list); nothing to apply here. */
  | 'OPEN_WRITTEN_OFF'
  /** R15 (MUT-1903): open the employee's Form 101 (the employee drawer's Form 101 part); nothing to apply here. */
  | 'OPEN_FORM_101'
  /** R16 (MUT-1575): add the payslip for a Salaries expense (`expenseId`, `month`); the client opens the payslip filing; nothing to apply here. */
  | 'ADD_PAYSLIP'
  /** R17 (MUT-1795): open Needs receipt narrowed to the VAT period (`from`, `to`, `periodKey`); nothing to apply here. */
  | 'OPEN_NEEDS_RECEIPT'
  /** R18 (MUT-1804): open the statement read at the row (`readId`, `rowKey`); nothing to apply here. */
  | 'REVIEW_STATEMENT_ROW'
  /** R19 (MUT-1804): open the expense to check its card or bank account (`expenseId`); nothing to apply here. */
  | 'REVIEW_EXPENSE_STATEMENT'
  /** R21 (MUT-1804): open the cheque (`chequeId`); nothing to apply here. */
  | 'REVIEW_CHEQUE'
  /** R23 (MUT-1284): post the record to the books again (`sourceType`, `sourceId`). Applied; not undoable. */
  | 'RESYNC_SOURCE'
  /**
   * R27 (MUT-2560): two entries of one payment become one (`keepPaymentId`, `dropPaymentId`). `blocked` names why they
   * can't: both have a document, a cheque is on the one that would go, or the amounts before tax withheld differ.
   */
  | 'JOIN_PAYMENTS'
  /** R22, R24–R26 (MUT-1284): look at the books; nothing to apply here. */
  | 'OPEN_LEDGER'
  /**
   * R8 (MUT-1364): one copy of a pair across two of the person's profiles goes; the person picks the side to keep
   * (`keepIn: here | other`). Args: `otherProfileId` and `thisReceiptId`/`otherReceiptId` or `thisExpenseId`/`otherExpenseId`.
   */
  | 'KEEP_ONE_OF_PAIR';

export const FINDING_STATUSES = ['OPEN', 'APPLIED', 'DISMISSED', 'STALE', 'UNDONE'] as const;
export type FindingStatus = (typeof FINDING_STATUSES)[number];

/** MUT-1804: ON_FILING = a receipt filed to To review alone, BOOKS_RECONCILE_ENABLED on. */
export const RUN_TRIGGERS = ['BATCH', 'ON_DEMAND', 'MONTH_CLOSE', 'ON_FILING'] as const;
export type RunTrigger = (typeof RUN_TRIGGERS)[number];
export type RunStatus = 'RUNNING' | 'DONE' | 'FAILED';

/** How an amount matched (plan D3): the first three can be EXACT, the last two never. */
export type AmountMatch = 'exact' | 'conversion' | 'notes' | 'slip' | 'fx';

export interface Candidate {
  expenseId: string;
  /** Higher is better (amount kind, then date distance, then vendor). Rounded to 3 places so runs compare equal. */
  score: number;
  amountMatch: AmountMatch;
}

export interface FindingRefs {
  receiptIds: string[];
  expenseIds: string[];
  candidates: Candidate[];
}

export interface Finding {
  rule: Rule;
  confidence: Confidence;
  /** Stable across runs: `R5:r:<receiptId>:e:<expenseId>`, `R1:<sha>`… */
  subjectKey: string;
  /** sha256 of the involved records' `id:version` list (fingerprint.ts). */
  dataFingerprint: string;
  /** The day the finding is about (the receipt's date, else its upload day; the expense's date), for the month counts. */
  subjectOn: IsoDate | null;
  refs: FindingRefs;
  action: FindingAction;
  /** Ids and field values only; read by apply (MUT-1094). Never logged. */
  actionArgs: Record<string, string | number | string[] | null>;
}

/** What the engine reads of a receipt: `approved ?? suggested`, a blank field is unknown, never a mismatch (plan D2). */
export interface SnapReceipt {
  id: string;
  version: number;
  filingStatus: 'TO_REVIEW' | 'FILED';
  expenseId: string | null;
  /** Filed to a bill (MUT-308): never a probe, never a candidate's receipt. */
  billId: string | null;
  receivedOn: IsoDate;
  /** ISO timestamp, for "keep the oldest". */
  createdAt: string;
  contentSha256: string | null;
  date: IsoDate | null;
  time: string | null;
  totalMinor: bigint | null;
  currency: string | null;
  vendorName: string | null;
  registrationNo: string | null;
  documentNumber: string | null;
  /** MUT-2764: every number the reading holds, by kind. */
  numbers?: readonly DocumentNumber[];
  vatMinor: bigint | null;
  vatRateBasisPoints: number | null;
  /** MUT-1421: the stored kind (reader or person); null = never read. */
  documentKind: ReceiptDocumentKind | null;
  /** MUT-1576: read as a bank transfer confirmation. */
  transfer?: boolean;
}

export interface SnapExpense {
  id: string;
  version: number;
  occurredOn: IsoDate;
  occurredTime: string | null;
  amountMinor: bigint;
  currency: string;
  vendor: string | null;
  vendorId: string | null;
  categoryId: string | null;
  notes: string | null;
  vatTreatment: string | null;
  /** MUT-308: posted by a bill payment, read-only (excluded from R4–R7). */
  billPosted: boolean;
  /** MUT-1135: marked "No receipt" (excluded from R4). */
  receiptWaived: boolean;
  /** Live READY receipts on it. */
  receiptIds: string[];
  createdAt: string;
  /** MUT-1468: how it was paid (CASH, BANK, CARD, CHEQUE); null = not answered. */
  paidWith: string | null;
  /** MUT-1804 (ADR-482): the card or bank account that paid; null = none named. Optional: fixtures before MUT-1804. */
  paymentAccountId?: string | null;
  /** MUT-1804: the statement Confirms that made it or linked it to a row (`statementConfirmId`, `statementLinkConfirmId`). */
  statementConfirmIds?: readonly string[];
}

/**
 * MUT-1804 (R18–R20): one row of a CONFIRMED statement read that belongs to this profile. Never logged; `vendor` (the
 * row's description) only ranks a match and never reaches a finding.
 */
export interface SnapStatementRow {
  /** `<readId>:<rowKey>`. */
  id: string;
  readId: string;
  rowKey: string;
  /** The read's account (ADR-482); null when the statement was linked to none. */
  accountId: string | null;
  kind: 'CARD' | 'BANK';
  date: IsoDate;
  /** Unsigned, minor units of `currency`: what was charged. */
  amountMinor: bigint;
  currency: string;
  /** A foreign or instalment purchase's own amount, before it was charged. */
  original: { amountMinor: bigint; currency: string } | null;
  direction: 'OUT' | 'IN';
  /** What Confirm did with the row (`bank_statement_row_keys.entryKind`). */
  entryKind: 'expense' | 'income' | 'link' | 'skip';
  /** The Confirm that took it: its expenses carry it as `statementConfirmIds`. */
  confirmId: string | null;
  /** False for a row no books record is expected for: a card's monthly total on a bank statement, a transfer between own accounts. */
  expected: boolean;
  vendor: string | null;
}

/** MUT-1804: the months (YYYY-MM) a confirmed statement covers for an account; `accountId` null = an account not linked. */
export interface SnapCoverage {
  accountId: string | null;
  kind: 'CARD' | 'BANK';
  months: readonly string[];
}

/** MUT-1804 (R13, R21): a live cheque. Never its number, bank or account in a finding. */
export interface SnapCheque {
  id: string;
  version: number;
  direction: 'RECEIVED' | 'ISSUED';
  amountMinor: bigint;
  currency: string;
  state: string;
  maturityOn: IsoDate;
  handedOn: IsoDate;
  hasImage: boolean;
}

/** MUT-2560 (R27): an entry of a pair, as the row draws it. */
export interface SnapPairSide {
  id: string;
  version: number;
  number: string;
  receivedOn: IsoDate;
  amountMinor: bigint;
  customerName: string | null;
  projectName: string | null;
  recordedIn: 'MTB3A' | 'MALAFAT';
}

export type JoinBlock = 'BOTH_DOCUMENTS' | 'CHEQUE' | 'AMOUNTS_DIFFER';

/** MUT-2560 (R27): two live payments that may be the same money, the one that stays first. */
export interface SnapPaymentPair {
  keep: SnapPairSide;
  drop: SnapPairSide;
  currency: string;
  blocked: JoinBlock | null;
}

/** MUT-1422: a bill as R11 and R12 read it. */
export interface SnapBill {
  id: string;
  vendor: string;
  currency: string;
  grossMinor: bigint;
  dueOn: IsoDate;
  status: 'OPEN' | 'SETTLED';
  /** The last day a posted payment paid it; null when none. */
  paidOn: IsoDate | null;
  /** A document that proves the payment is on it (R12). */
  hasProof: boolean;
}

/** MUT-1903 (R15, FORM_101 on): an employee working in the current tax year with no accepted Form 101 for it. */
export interface SnapForm101Missing {
  employeeId: string;
  firstName: string;
  lastName: string;
  taxYear: number;
  /** The later of the tax year's first day and the employee's start day. */
  from: IsoDate;
}

/** MUT-1662 (R14): an owed item the person wrote off while an issued tax invoice still stands for it. */
export interface SnapWrittenOff {
  id: string;
  version: number;
  currency: string;
  /** The unpaid rest that was written off, minor units. */
  amountMinor: bigint;
  /** The day the write-off is dated. */
  writtenOffOn: IsoDate;
  /** The number of the tax invoice issued for the item. */
  taxInvoiceNumber: number;
  customerName: string | null;
}

export interface SnapConversion {
  id: string;
  version: number;
  occurredOn: IsoDate;
  amountMinor: bigint;
  currency: string;
  toAmountMinor: bigint;
  toCurrency: string;
}

export interface SnapVendor {
  id: string;
  registrationKey: string | null;
  /** `vendorNameKey` of the canonical name and every alias. */
  nameKeys: string[];
  lastCategoryId: string | null;
}

/**
 * MUT-1364 (ADR-502): what R8 reads of one of the person's other profiles (siblings.ts): only its receipts whose file hash
 * is one of this profile's and its expenses in this profile's (currency, amount) buckets. Never its name: the report
 * names it only to a caller who owns it.
 */
export interface SnapSibling {
  profileId: string;
  receipts: SnapReceipt[];
  expenses: SnapExpense[];
  /** MUT-2764: what is printed on the papers of those expenses. */
  papers?: Array<Pick<SnapReceipt, 'expenseId' | 'numbers'>>;
}

export interface Snapshot {
  organizationId: string;
  /** R4 and R7's VAT check run on business profiles only. */
  business: boolean;
  /** MUT-1409 (CLIENT_IDENTITY on): a business profile whose business type is Later or still unasked (R9). False everywhere else. */
  taxIdentityOpen: boolean;
  /** Today in the profile's timezone. */
  today: IsoDate;
  receipts: SnapReceipt[];
  expenses: SnapExpense[];
  conversions: SnapConversion[];
  vendors: SnapVendor[];
  /** MUT-1422: the profile's live bills (business profiles only; empty elsewhere). */
  bills: SnapBill[];
  /** MUT-1662 (R14, WRITE_OFF on): written-off owed items that carry an issued tax invoice. Empty when the flag is off. */
  writtenOff: SnapWrittenOff[];
  /** MUT-1903 (R15, FORM_101 on): employees with no accepted Form 101 for the current tax year. Empty when off. */
  form101Missing?: SnapForm101Missing[];
  /** MUT-1575 (R16, PAYROLL on): the live approved Salaries expenses in the window that no live payslip proves. Empty when off. */
  salaryNoPayslipIds?: ReadonlySet<string>;
  /** MUT-1576: the expenses in a Salaries category, read only while a transfer confirmation waits. */
  salaryExpenseIds?: ReadonlySet<string>;
  /** MUT-1795 (R17, VAT_AT_RISK_ENABLED on): the VAT at risk in the period whose return is next due. Absent or null when off. */
  vatAtRisk?: VatAtRisk | null;
  /** MUT-1804 (R13): the profile's live cheques in the window. Read whatever BOOKS_RECONCILE_ENABLED says. */
  cheques?: readonly SnapCheque[];
  /** MUT-1804 (BOOKS_RECONCILE_ENABLED on): R18–R21 run. Absent or false: they find nothing. */
  reconcile?: boolean;
  /** MUT-1804: the rows of the profile's confirmed statements in the window, and what they cover. Empty when off. */
  statementRows?: readonly SnapStatementRow[];
  coverage?: readonly SnapCoverage[];
  /** MUT-1651 (ADR-497, D2): the ids Needs receipt lists in the R4 window (`expenses.needsReceiptIds`); R4 reads nothing else. Empty on a personal profile. */
  needsReceiptIds: ReadonlySet<string>;
  /** MUT-1284 (R22–R26, GENERAL_LEDGER on and books open): what the books' dry run found. Absent or null otherwise. */
  ledger?: LedgerFacts | null;
  /** MUT-2560 (R27): on a Malafat firm whose money MTB3A owns, the pairs of payments that may be one. Absent or empty elsewhere. */
  paymentPairs?: readonly SnapPaymentPair[];
  /** MUT-1422 (BOOKS_CHECK_PAID_WITH_SINCE): R10 looks at expenses entered on or after this day; null = R10 is off. */
  paidWithSince: IsoDate | null;
  /** Units of `to` per 1 `from` on a day, keyed `date|from|to` (fx-history.ts `fxPairKey`), fetched before the run. */
  fxRates: ReadonlyMap<string, number>;
  /** Dismissed subjects with the fingerprint they were dismissed at. */
  dismissals: ReadonlyMap<string, string>;
  /** MUT-1364 (R8): the rows of the person's other profiles that can match; empty for a firm or a profile with no sibling. */
  siblings: readonly SnapSibling[];
}

export interface EngineResult {
  findings: Finding[];
  /** Findings a dismissal suppressed (same subject, same fingerprint). */
  suppressed: number;
}

export interface RunCounts {
  byRule: Record<Rule, number>;
  exact: number;
  suggested: number;
  /** FX pairs with no rate in hand (fetch failed or the budget ran out): their FX candidates were skipped. */
  fxSkipped: number;
}
