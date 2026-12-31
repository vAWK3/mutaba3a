import { closableMonth } from '../close/period.js';
import { monthOf, type IsoMonth } from '../dates.js';
import type { BankStatementReadRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { countReview, listReview } from '../review/merge.js';
import { statementSource } from '../review/sources/bank-statements.js';
import { REVIEW_SOURCES_REGISTRY } from '../review/sources/index.js';
import type { ReviewScope } from '../review/types.js';
import { stepFindings } from './steps.js';

/**
 * MUT-2817 (option B): each month's five steps with their counts, each thing counted in one step only.
 *
 * - `review`: To review without statements (receipts, emails, shared files, invoice copies, unsorted entries).
 * - `statements`: statement reads nobody confirmed yet.
 * - `needsReceipt`: the Needs receipt list, and statement income with no invoice where the profile is asked for one.
 * - `booksCheck`: open findings, without the ones that only repeat a receipt to review or a missing receipt.
 * - `close`: the month close; not a count.
 *
 * A step that does not apply to the profile is null. A missing statement is named and never counted.
 */

const REVIEW_WITHOUT_STATEMENTS = REVIEW_SOURCES_REGISTRY.filter((s) => s !== statementSource);
const READ_LIMIT = 500;
const STATEMENT_READ_LIMIT = 200;
const WAITING_STATEMENT: ReadonlySet<BankStatementReadRecord['status']> = new Set(['PENDING', 'DONE', 'REVIEW']);
const BILLS_READ = 100;
/** The audit entities whose writes can change what the check finds. */
export const BOOKS_AUDIT_ENTITIES = ['expense', 'expense_receipt', 'bank_statement_read', 'payment', 'receivable', 'bill', 'cheque', 'income_invoice', 'review_item'] as const;

export interface BooksMonthsInput {
  store: LedgerStore;
  organization: Organization;
  year: number;
  today: string;
  now: Date;
  business: boolean;
  /** Null when To review is off on this server: that step and Statements are then null. */
  review: ReviewScope | null;
  booksCheck: boolean;
  /** The profile is asked for invoices on statement income (Needs receipt lists those rows too). */
  needsInvoices: boolean;
}

export interface MissingStatement {
  accountId: string;
  kind: string;
  label: string | null;
  tail: string | null;
}

export interface BooksMonth {
  month: IsoMonth;
  current: boolean;
  closed: boolean;
  /** Close may be taken on this month now. */
  closable: boolean;
  steps: { review: number | null; statements: number | null; needsReceipt: number | null; booksCheck: number | null; close: 'OPEN' | 'CLOSED' | null };
  /** The counted steps added. */
  left: number;
  missingStatements: MissingStatement[];
}

export interface BooksMonths {
  year: number;
  closedThrough: IsoMonth | null;
  check: { lastRunAt: string | null; changed: boolean } | null;
  months: BooksMonth[];
  /** Things with no date: in no month. */
  undated: { review: number; statements: number; booksCheck: number };
  /** Things dated in another year. */
  otherYears: number;
}

/** Dates (or months) counted per month; `null` is kept apart. */
function tally(dates: ReadonlyArray<string | null | undefined>): { months: Map<string, number>; undated: number } {
  const months = new Map<string, number>();
  let undated = 0;
  for (const date of dates) {
    if (!date) undated += 1;
    else months.set(date.slice(0, 7), (months.get(date.slice(0, 7)) ?? 0) + 1);
  }
  return { months, undated };
}

/** Every waiting item's date; past the read limit the rest are counted with no date, so the total stays To review's own. */
async function reviewDates(review: ReviewScope): Promise<Array<string | null>> {
  const [page, counts] = await Promise.all([
    listReview(review, { filter: {}, limit: READ_LIMIT, cursor: null }, REVIEW_WITHOUT_STATEMENTS),
    countReview(review, REVIEW_WITHOUT_STATEMENTS),
  ]);
  return [...page.items.map((i) => i.read.date), ...Array<null>(Math.max(0, counts.total - page.items.length)).fill(null)];
}

async function needsReceiptDates(input: BooksMonthsInput): Promise<string[]> {
  const { store, organization } = input;
  const [byMonth, income] = await Promise.all([
    store.expenses.needsReceiptByMonth(organization.id, { from: '0001-01-01', to: '9999-12-31' }),
    input.needsInvoices ? store.payments.statementIncomeWithoutInvoice(organization.id, READ_LIMIT) : [],
  ]);
  return [...[...byMonth].flatMap(([month, n]) => Array<string>(n).fill(month)), ...income.map((i) => i.payment.receivedOn)];
}

async function findingDates(input: BooksMonthsInput, findings: ReadonlyArray<{ rule: string; subjectOn: string | null; actionArgs: Record<string, unknown> }>): Promise<Array<string | null>> {
  const { store, organization, business } = input;
  const own = stepFindings(findings, { review: input.review !== null, needsReceipt: business });
  // A paid bill with no receipt (R12) whose expense is in Needs receipt is counted there.
  const bills = business ? own.filter((f) => f.rule === 'R12').slice(0, BILLS_READ) : [];
  const waiting = bills.length > 0 ? new Set(await store.expenses.needsReceiptIds(organization.id)) : new Set<string>();
  const listed = new Set<unknown>();
  for (const f of bills) {
    const allocations = await store.bills.allocationsOfBill(organization.id, String(f.actionArgs['billId']));
    if (allocations.some(({ allocation }) => allocation.expenseId !== null && waiting.has(allocation.expenseId))) listed.add(f);
  }
  return own.filter((f) => !listed.has(f)).map((f) => f.subjectOn);
}

const lastDayOf = (month: string): string => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);

/**
 * Cards and bank accounts with at least one statement, for each ended month since their first one that no statement
 * covers. An account never given a statement is not asked for one.
 */
async function missingStatements(input: BooksMonthsInput, reads: readonly BankStatementReadRecord[], months: readonly string[]): Promise<Map<string, MissingStatement[]>> {
  const covering = reads.filter((r) => r.status !== 'FAILED' && r.paymentAccountId && r.periodFrom && r.periodTo);
  if (covering.length === 0) return new Map();
  const accounts = await input.store.paymentAccounts.list(input.organization.id, { includeArchived: false });
  const out = new Map<string, MissingStatement[]>();
  for (const account of accounts) {
    const mine = covering.filter((r) => r.paymentAccountId === account.id);
    if (mine.length === 0) continue;
    const first = mine.map((r) => r.periodFrom!.slice(0, 7)).sort()[0]!;
    for (const month of months) {
      if (month < first || month >= monthOf(input.today)) continue;
      if (mine.some((r) => r.periodFrom! <= lastDayOf(month) && r.periodTo! >= `${month}-01`)) continue;
      out.set(month, [...(out.get(month) ?? []), { accountId: account.id, kind: account.kind, label: account.label, tail: account.tail }]);
    }
  }
  return out;
}

export async function booksMonths(input: BooksMonthsInput): Promise<BooksMonths> {
  const { store, organization, year, today, review, business } = input;
  const current = monthOf(today);
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}` as IsoMonth).filter((m) => m <= current);
  const statementsOn = review !== null && statementSource.available(review);
  const [toReview, reads, needs, latest] = await Promise.all([
    review ? reviewDates(review) : null,
    statementsOn ? store.bankStatementReads.listFor(organization.id, STATEMENT_READ_LIMIT) : [],
    business ? needsReceiptDates(input) : null,
    input.booksCheck ? store.booksCheck.latest(organization.id) : null,
  ]);
  const waitingReads = reads.filter((r) => WAITING_STATEMENT.has(r.status) && (r.expiresAt === null || r.expiresAt > input.now));
  const counts = {
    review: toReview ? tally(toReview) : null,
    statements: statementsOn ? tally(waitingReads.map((r) => r.periodTo ?? r.result?.statementDate ?? null)) : null,
    needsReceipt: needs ? tally(needs) : null,
    booksCheck: input.booksCheck ? tally(latest ? await findingDates(input, latest.findings) : []) : null,
  };
  const missing = await missingStatements(input, reads, months);
  const closedThrough = (organization.closedThroughMonth ?? null) as IsoMonth | null;
  const { next, lastEnded } = closableMonth(closedThrough, today);
  const rows = months.map((month): BooksMonth => {
    const of = (key: keyof typeof counts) => (counts[key] ? (counts[key]!.months.get(month) ?? 0) : null);
    const steps = { review: of('review'), statements: of('statements'), needsReceipt: of('needsReceipt'), booksCheck: of('booksCheck') };
    const closed = closedThrough !== null && month <= closedThrough;
    return {
      month,
      current: month === current,
      closed,
      // The first close may take any ended month (it closes the earlier ones too); after it, only the next one.
      closable: business && !closed && month <= lastEnded && (closedThrough === null || month === next),
      steps: { ...steps, close: business ? (closed ? 'CLOSED' : 'OPEN') : null },
      left: Object.values(steps).reduce<number>((sum, n) => sum + (n ?? 0), 0),
      missingStatements: missing.get(month) ?? [],
    };
  });
  const otherYears = Object.values(counts).reduce((sum, c) => sum + (c ? [...c.months].reduce((s, [m, n]) => s + (m.startsWith(`${year}-`) && m <= current ? 0 : n), 0) : 0), 0);
  return {
    year,
    closedThrough,
    check: input.booksCheck
      ? {
          lastRunAt: latest?.run.finishedAt?.toISOString() ?? null,
          changed: latest ? await store.audit.changedSince(organization.id, BOOKS_AUDIT_ENTITIES, latest.run.startedAt) : true,
        }
      : null,
    months: rows,
    undated: { review: counts.review?.undated ?? 0, statements: counts.statements?.undated ?? 0, booksCheck: counts.booksCheck?.undated ?? 0 },
    otherYears,
  };
}
