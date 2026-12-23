import { randomUUID } from 'node:crypto';
import { ApiError } from '../errors.js';
import { booksNotOpen } from './chart.js';
import { reversalOf } from './engine.js';
import type { GlEntry, GlLine } from './journal.js';
import type { ManualAuthor, ManualJournalTx } from './manual.js';
import { YEAR_CLOSE_SOURCE, type GlFiscalYear } from './records.js';

/**
 * MUT-1285 (epic MUT-1277, ADR-564 d10): the year's result goes to retained earnings on 31 December, and the next year's
 * income and expenses start at zero. The year's months are closed first, so nothing else lands in it afterwards. Years close
 * in order and reopen from the last; reopening a year reverses its closing entry on the same day.
 */
const lastDay = (year: number) => `${year}-12-31`;

/** The next year that can close: the one after the last closed, else the first the books hold. Null: they hold nothing. */
export async function nextYear(tx: ManualJournalTx, organizationId: string): Promise<number | null> {
  const last = (await tx.closedYears(organizationId)).at(-1);
  return last ? last.year + 1 : tx.firstYear(organizationId);
}

export async function closeYear(tx: ManualJournalTx, organizationId: string, year: number, author: ManualAuthor, at: Date): Promise<{ year: GlFiscalYear; entry: GlEntry | null }> {
  const books = await tx.books(organizationId);
  if (!books) throw booksNotOpen();
  if (books.status !== 'ACTIVE') throw new ApiError('CONFLICT', 'The books are still being opened', { reason: 'BOOKS_REPLAYING' });
  const { closedThroughMonth } = await tx.lock(organizationId);
  if ((await tx.closedYears(organizationId)).some((y) => y.year === year)) throw new ApiError('YEAR_CLOSED', 'That year is already closed', { year });
  const next = await nextYear(tx, organizationId);
  if (year !== next) throw new ApiError('CONFLICT', 'Years close in order', { reason: 'YEAR_NOT_NEXT', next });
  if (!closedThroughMonth || closedThroughMonth < `${year}-12`) throw new ApiError('YEAR_OPEN_MONTHS', 'Close every month of the year first', { closedThrough: closedThroughMonth });

  const { accounts } = await tx.chart(organizationId);
  const result = new Set(accounts.filter((a) => a.type === 'INCOME' || a.type === 'EXPENSE').map((a) => a.id));
  const code = new Map(accounts.map((a) => [a.id, a.code]));
  const lines: GlLine[] = [];
  /** `balance`: debits less credits; the line takes it to zero (or, on retained earnings, there). */
  const push = (accountId: string, balance: bigint) => {
    const minor = balance < 0n ? -balance : balance;
    lines.push({
      lineNo: lines.length + 1, accountId, debitMinor: balance < 0n ? minor : 0n, creditMinor: balance > 0n ? minor : 0n, originalMinor: minor, originalCurrency: books.homeCurrency, rate: '1.00000000', rateSource: null, rateDate: null,
      customerId: null, vendorId: null, projectId: null, employeeId: null, paymentAccountId: null, branchKey: null, deviceKey: null, memo: null,
    });
  };
  const balances = (await tx.balances(organizationId, lastDay(year))).filter((b) => result.has(b.accountId) && b.balance !== 0n).sort((a, b) => code.get(a.accountId)!.localeCompare(code.get(b.accountId)!));
  for (const { accountId, balance } of balances) push(accountId, balance);
  const net = balances.reduce((sum, b) => sum + b.balance, 0n);
  if (net !== 0n) push(accounts.find((a) => a.systemRole === 'RETAINED_EARNINGS')!.id, -net);

  let entry: GlEntry | null = null;
  if (lines.length > 0) {
    const id = randomUUID();
    entry = await tx.insert({
      id, organizationId, entryDate: lastDay(year), kind: 'YEAR_CLOSE', sourceType: YEAR_CLOSE_SOURCE, sourceId: id, sourceVersion: null, sourceKey: null, fingerprint: null,
      reversalOfId: null, documentRef: null, memo: null, ...author, partnerEventId: null, postedAt: at, lines,
    });
  }
  const closed: GlFiscalYear = { organizationId, year, closedAt: at, closingEntryId: entry?.id ?? null };
  await tx.putYear(closed);
  return { year: closed, entry };
}

export async function reopenYear(tx: ManualJournalTx, organizationId: string, year: number, author: ManualAuthor, at: Date): Promise<GlEntry | null> {
  if (!(await tx.books(organizationId))) throw booksNotOpen();
  await tx.lock(organizationId);
  const last = (await tx.closedYears(organizationId)).at(-1);
  if (last?.year !== year) throw new ApiError('CONFLICT', 'Only the latest closed year reopens', { reason: 'NOT_LATEST', closedThrough: last?.year ?? null });
  const closing = last.closingEntryId ? await tx.entry(organizationId, last.closingEntryId) : null;
  const reversal = closing ? await tx.insert(reversalOf(closing, closing.entryDate, at, author)) : null;
  await tx.dropYear(organizationId, year);
  return reversal;
}
