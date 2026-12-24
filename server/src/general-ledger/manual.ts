import { randomUUID } from 'node:crypto';
import { closedMonthAmong, PeriodClosed } from '../close/period.js';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { convertMinor } from '../issuing/fx.js';
import { formatMoney, MoneyParseError, parseMoney, type Currency } from '../money.js';
import { isPayrollKind } from '../repositories/memory-payroll.js';
import { assertInBooks, booksNotOpen } from './chart.js';
import { reversalOf, type JournalTx } from './engine.js';
import type { GlFiscalYear } from './records.js';
import type { GlActorType, GlEntry, GlEntryDraft, GlEntryView, GlLine } from './journal.js';

/**
 * MUT-1286 (epic MUT-1277, ADR-564; general-ledger.md T12): the entries an accountant or the Bookkeeper writes by hand.
 * Posted as they are, never edited or deleted: a correction is a reversal. Only a MANUAL entry is reversed here; a record's
 * own entry follows the record (engine.ts), so reversing it by hand would only make it post again.
 */

/** Ids a line may name. `employeeId` is payroll's: no hand-written line sets it. */
export const MANUAL_DIMENSIONS = ['customerId', 'vendorId', 'projectId', 'paymentAccountId'] as const;
export type ManualDimension = (typeof MANUAL_DIMENSIONS)[number];

export interface ManualLineInput extends Partial<Record<ManualDimension, string | null | undefined>> {
  accountId: string;
  /** Exactly one of the two, in `currency`. */
  debit?: string | undefined;
  credit?: string | undefined;
  currency: Currency;
  /** Home currency per 1 of `currency`; absent: the day's published rate. */
  rate?: string | undefined;
  memo?: string | null | undefined;
}

export interface ManualEntryInput {
  entryDate: string;
  memo?: string | null | undefined;
  lines: readonly ManualLineInput[];
  attachmentIds?: readonly string[] | undefined;
}

export interface ManualAuthor {
  actorType: Extract<GlActorType, 'USER' | 'ACCOUNTANT'>;
  actorId: string;
}

/** The journal inside one transaction, plus what only a hand-written entry reads and writes. Both stores implement it. */
export interface ManualJournalTx extends JournalTx {
  entry(organizationId: string, id: string): Promise<GlEntryView | null>;
  /** The ids among `ids` that are this profile's. */
  ownIds(organizationId: string, dimension: ManualDimension, ids: readonly string[]): Promise<ReadonlySet<string>>;
  /** The ids among `ids` that are this profile's READY, live files (never payroll's). */
  linkableAttachments(organizationId: string, ids: readonly string[]): Promise<ReadonlySet<string>>;
  linkAttachments(organizationId: string, entryId: string, ids: readonly string[]): Promise<void>;
  /** MUT-1285 (year-close.ts): the closed years, oldest first. */
  closedYears(organizationId: string): Promise<GlFiscalYear[]>;
  putYear(year: GlFiscalYear): Promise<void>;
  dropYear(organizationId: string, year: number): Promise<void>;
  /** The first year with an entry. */
  firstYear(organizationId: string): Promise<number | null>;
  /** Debits less credits per account, over entries dated up to `to`. */
  balances(organizationId: string, to: string): Promise<Array<{ accountId: string; balance: bigint }>>;
}

export const isLinkableFileKind = (kind: string): boolean => !isPayrollKind(kind) && kind !== 'BUSINESS_PAPER' && kind !== 'CASE_EVIDENCE' && kind !== 'REQUESTED_DOCUMENT';

const invalid = (message: string, details: Record<string, unknown>) => new ApiError('VALIDATION_FAILED', message, details);

async function open(tx: ManualJournalTx, organizationId: string) {
  const books = await tx.books(organizationId);
  if (!books) throw booksNotOpen();
  return { books, ...(await tx.lock(organizationId)) };
}

function assertOpenDate(closedThroughMonth: string | null, date: string): void {
  const month = closedMonthAmong(closedThroughMonth, [date]);
  if (month) throw new PeriodClosed(month, closedThroughMonth!);
}

function amountOf(line: ManualLineInput, index: number): { side: 'DEBIT' | 'CREDIT'; minor: bigint } {
  const text = line.debit ?? line.credit;
  if (text === undefined || (line.debit !== undefined && line.credit !== undefined)) throw invalid('A line has a debit or a credit', { field: 'lines', line: index });
  try {
    const { minor } = parseMoney(text, line.currency);
    if (minor > 0n) return { side: line.debit === undefined ? 'CREDIT' : 'DEBIT', minor };
  } catch (error) {
    if (!(error instanceof MoneyParseError)) throw error;
  }
  throw invalid('A line amount is above zero', { field: 'lines', line: index });
}

async function assertOwn(tx: ManualJournalTx, organizationId: string, lines: readonly ManualLineInput[]): Promise<void> {
  for (const dimension of MANUAL_DIMENSIONS) {
    const ids = [...new Set(lines.flatMap((l) => l[dimension] ?? []))];
    if (ids.length === 0) continue;
    const own = await tx.ownIds(organizationId, dimension, ids);
    const line = lines.findIndex((l) => l[dimension] && !own.has(l[dimension]));
    if (line >= 0) throw invalid('Not on this profile', { field: dimension, line });
  }
}

export async function postManualEntry(tx: ManualJournalTx, organizationId: string, input: ManualEntryInput, author: ManualAuthor, at: Date): Promise<GlEntry> {
  const { books, closedThroughMonth } = await open(tx, organizationId);
  assertInBooks(books, input.entryDate, 'entryDate');
  assertOpenDate(closedThroughMonth, input.entryDate);
  const home = books.homeCurrency as Currency;
  const { accounts } = await tx.chart(organizationId);
  const parents = new Set(accounts.map((a) => a.parentId));
  await assertOwn(tx, organizationId, input.lines);
  const attachmentIds = [...new Set(input.attachmentIds ?? [])];
  if (attachmentIds.length > 0 && (await tx.linkableAttachments(organizationId, attachmentIds)).size !== attachmentIds.length) {
    throw invalid('Not a file on this profile', { field: 'attachmentIds' });
  }

  const lines: GlLine[] = [];
  let gap = 0n;
  for (const [index, line] of input.lines.entries()) {
    const account = accounts.find((a) => a.id === line.accountId);
    if (!account) throw new ApiError('ACCOUNT_NOT_POSTABLE', 'No such account', { reason: 'UNKNOWN', line: index });
    if (account.archivedAt) throw new ApiError('ACCOUNT_ARCHIVED', 'The account is archived', { line: index });
    if (parents.has(account.id)) throw new ApiError('ACCOUNT_NOT_POSTABLE', 'A group account takes no postings', { reason: 'GROUP', line: index });
    if (!account.allowManual) throw new ApiError('CONTROL_ACCOUNT', 'A control account takes no hand-written lines', { line: index });
    const { side, minor } = amountOf(line, index);
    let rate = { rate: '1.00000000', source: null as string | null, date: null as string | null };
    if (line.currency !== home) {
      if (line.rate !== undefined) rate = { rate: Number(line.rate).toFixed(8), source: 'manual', date: input.entryDate };
      else {
        const found = await tx.rate(line.currency, home, input.entryDate);
        if (!found) throw invalid('No exchange rate is stored for this currency; give one', { field: 'rate', reason: 'NO_RATE', line: index });
        rate = found;
      }
    }
    const homeMinor = line.currency === home ? minor : convertMinor(minor, rate.rate, line.currency, home);
    if (homeMinor <= 0n) throw invalid('A line amount is above zero', { field: 'lines', line: index });
    gap += side === 'DEBIT' ? homeMinor : -homeMinor;
    lines.push({
      lineNo: index + 1, accountId: account.id, debitMinor: side === 'DEBIT' ? homeMinor : 0n, creditMinor: side === 'CREDIT' ? homeMinor : 0n,
      originalMinor: minor, originalCurrency: line.currency, rate: rate.rate, rateSource: rate.source, rateDate: rate.date,
      customerId: line.customerId ?? null, vendorId: line.vendorId ?? null, projectId: line.projectId ?? null, employeeId: null, paymentAccountId: line.paymentAccountId ?? null,
      branchKey: null, deviceKey: null, memo: line.memo?.trim() || null,
    });
  }
  if (gap !== 0n) lines.push(roundingLine(input.lines, lines, gap, home, accounts.find((a) => a.systemRole === 'ROUNDING')?.id));

  const entry = await tx.insert({
    id: randomUUID(), organizationId, entryDate: input.entryDate, kind: 'MANUAL', sourceType: null, sourceId: null, sourceVersion: null, sourceKey: null, fingerprint: null,
    reversalOfId: null, documentRef: null, memo: input.memo?.trim() || null, ...author, partnerEventId: null, postedAt: at, lines,
  } satisfies GlEntryDraft);
  if (attachmentIds.length > 0) await tx.linkAttachments(organizationId, entry.id, attachmentIds);
  return entry;
}

/** The agorot converting may leave: only when one foreign currency, at one rate, balances in its own amounts. Else refused. */
function roundingLine(input: readonly ManualLineInput[], lines: readonly GlLine[], gap: bigint, home: Currency, accountId: string | undefined): GlLine {
  const [first] = lines;
  const size = gap < 0n ? -gap : gap;
  const original = lines.reduce((sum, l) => sum + (l.debitMinor > 0n ? l.originalMinor : -l.originalMinor), 0n);
  const oneRate = first!.originalCurrency !== home && lines.every((l) => l.originalCurrency === first!.originalCurrency && l.rate === first!.rate);
  if (!accountId || !oneRate || original !== 0n || size > BigInt(input.length)) {
    throw new ApiError('ENTRY_UNBALANCED', 'Debits and credits differ', { difference: formatMoney({ minor: gap, currency: home }), currency: home });
  }
  return {
    lineNo: lines.length + 1, accountId, debitMinor: gap < 0n ? size : 0n, creditMinor: gap > 0n ? size : 0n, originalMinor: size, originalCurrency: home,
    rate: '1.00000000', rateSource: null, rateDate: null, customerId: null, vendorId: null, projectId: null, employeeId: null, paymentAccountId: null, branchKey: null, deviceKey: null, memo: null,
  };
}

export async function reverseManualEntry(tx: ManualJournalTx, organizationId: string, entryId: string, date: string | undefined, author: ManualAuthor, at: Date): Promise<GlEntry> {
  const { books, closedThroughMonth, timezone } = await open(tx, organizationId);
  const entry = await tx.entry(organizationId, entryId);
  if (!entry) throw new ApiError('NOT_FOUND', 'Entry not found');
  if (entry.kind !== 'MANUAL') throw new ApiError('CONFLICT', 'Only a hand-written entry is reversed here', { reason: 'NOT_MANUAL' });
  if (entry.reversedById) throw new ApiError('ALREADY_REVERSED', 'The entry is already reversed');
  const entryDate = date ?? todayIn(timezone, at);
  assertInBooks(books, entryDate, 'date');
  assertOpenDate(closedThroughMonth, entryDate);
  return tx.insert(reversalOf(entry, entryDate, at, author));
}
