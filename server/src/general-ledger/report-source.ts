import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { formatMoney, type Currency } from '../money.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { booksNotOpen } from './chart.js';
import { cashReportSource } from './reader.js';
import { periodRange, type accountCard, type CardCursor, type ReportAccount, type ReportDimension, type ReportLine, type trialBalance } from './reports.js';

/** MUT-1287, MUT-2406: what every report starts from, and the two views the accountant's routes and the partner apps' share, so their figures are one. */
export interface ReportQuery {
  period?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  basis?: 'accrual' | 'cash' | undefined;
  dimension?: string | undefined;
  dimensionId?: string | undefined;
}
export interface ReportHead {
  basis: 'accrual' | 'cash';
  from: string;
  to: string;
  homeCurrency: string;
}

const DIMENSIONS: Record<string, ReportDimension> = { customer: 'customerId', vendor: 'vendorId', project: 'projectId', paymentAccount: 'paymentAccountId', branch: 'branchKey' };
const invalid = (field: string, reason?: string) => new ApiError('VALIDATION_FAILED', 'This report cannot be made as asked', { field, ...(reason ? { reason } : {}) });

/** The books, the period and the lines. */
export async function reportSource(store: LedgerStore, organization: Pick<Organization, 'id' | 'timezone'>, now: Date, query: ReportQuery): Promise<{ head: ReportHead; accounts: ReportAccount[]; lines: ReportLine[] }> {
  const { books, accounts } = await store.generalLedger.read(organization.id);
  if (!books) throw booksNotOpen();
  const basis = query.basis ?? 'accrual';
  const period = query.period ? periodRange(query.period) : null;
  if (query.period && !period) throw invalid('period');
  const to = period?.to ?? query.to ?? todayIn(organization.timezone, now);
  const from = period?.from ?? query.from ?? `${to.slice(0, 4)}-01-01`;
  if (from > to) throw invalid('from');
  if (!query.dimension !== !query.dimensionId) throw invalid('dimensionId');
  const dimension = query.dimension ? { key: DIMENSIONS[query.dimension]!, value: query.dimensionId! } : undefined;
  const head = { basis, from, to, homeCurrency: books.homeCurrency };
  if (basis === 'cash') {
    if (books.homeCurrency !== 'ILS') throw invalid('basis', 'CASH_ILS_ONLY');
    if (dimension) throw invalid('dimension', 'CASH_NO_DIMENSION');
    return { head, ...(await cashReportSource(store, organization.id, to)) };
  }
  const reportAccounts: ReportAccount[] = accounts.map((a) => ({ id: a.id, code: a.code, names: { ar: a.nameAr, en: a.nameEn, he: a.nameHe }, type: a.type, systemRole: a.systemRole }));
  return { head, accounts: reportAccounts, lines: await store.generalLedger.reportLines(organization.id, { to, dimension }) };
}

export const headMoney = (head: Pick<ReportHead, 'homeCurrency'>) => (minor: bigint) => formatMoney({ minor, currency: head.homeCurrency as Currency });
export const reportAccountView = ({ id, code, names, type }: ReportAccount) => ({ accountId: id, code, names, type });

export function trialBalanceView(head: ReportHead, { rows, totals }: ReturnType<typeof trialBalance>) {
  const m = headMoney(head);
  const amounts = (r: { opening: bigint; debit: bigint; credit: bigint; closing: bigint }) => ({ opening: m(r.opening), debit: m(r.debit), credit: m(r.credit), closing: m(r.closing) });
  return { ...head, rows: rows.map((r) => ({ ...reportAccountView(r.account), ...amounts(r) })), totals: amounts(totals) };
}

export function accountCardView(head: ReportHead, account: ReportAccount, card: ReturnType<typeof accountCard>) {
  const m = headMoney(head);
  return {
    ...head,
    account: reportAccountView(account),
    opening: m(card.opening),
    closing: m(card.closing),
    items: card.items.map(({ line, balance }) => ({ entryId: line.entryId, number: line.number, date: line.entryDate, memo: line.memo, source: line.source, debit: m(line.debitMinor), credit: m(line.creditMinor), balance: m(balance) })),
    nextCursor: card.next ? Buffer.from(`${card.next.entryDate}:${card.next.number}:${card.next.lineNo}`).toString('base64url') : null,
  };
}

export function decodeCardCursor(cursor: string): CardCursor {
  const match = /^(\d{4}-\d{2}-\d{2}):(\d+):(\d+)$/.exec(Buffer.from(cursor, 'base64url').toString());
  if (!match) throw invalid('cursor');
  return { entryDate: match[1]!, number: Number(match[2]), lineNo: Number(match[3]) };
}
