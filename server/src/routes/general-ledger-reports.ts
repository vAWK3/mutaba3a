import { createRoute, type OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import type { LedgerActor } from '../general-ledger/access.js';
import { booksNotOpen } from '../general-ledger/chart.js';
import { cashReportSource } from '../general-ledger/reader.js';
import { reportCsv, reportLabel, reportPdf, type ReportLabel, type ReportTable } from '../general-ledger/report-files.js';
import { accountCard, balanceSheet, periodRange, profitAndLoss, trialBalance, type AmountRow, type CardCursor, type ReportAccount, type ReportDimension } from '../general-ledger/reports.js';
import {
  LedgerAccountCardQuerySchema, LedgerAccountCardSchema, LedgerBalanceSheetSchema, LedgerProfitAndLossQuerySchema, LedgerProfitAndLossSchema, LedgerReportQuerySchema, LedgerTrialBalanceSchema,
} from '../general-ledger/schemas.js';
import { readChart } from '../general-ledger/service.js';
import { shortDate } from '../statements/pdf/model.js';
import { formatMoney, type Currency } from '../money.js';
import { parseLimit } from '../pagination.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';

/** MUT-1287: trial balance, account card, profit and loss and balance sheet, under both ledger doors (general-ledger.ts). */
export const LEDGER_REPORT_PATHS = [
  ['get', '/reports/trial-balance'], ['get', '/reports/account-card'], ['get', '/reports/profit-and-loss'], ['get', '/reports/balance-sheet'],
] as const;

const SINCE = ' MUT-1287 (epic MUT-1277). Additive since 1.531.0-mut1287.';
const DIMENSIONS: Record<string, ReportDimension> = { customer: 'customerId', vendor: 'vendorId', project: 'projectId', paymentAccount: 'paymentAccountId', branch: 'branchKey' };
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const ERRORS = {
  402: errorResponse('ACCOUNTANT_PLAN_REQUIRED'),
  403: errorResponse('LEDGER_ACCOUNTANT_ONLY'),
  404: errorResponse('Not one of your clients, no such account, or this is off on this server (GENERAL_LEDGER)'),
  409: errorResponse('LEDGER_BUSINESS_ONLY, or CONFLICT with details.reason BOOKS_NOT_OPEN'),
  422: errorResponse('VALIDATION_FAILED: details.reason CASH_ILS_ONLY | CASH_NO_DIMENSION, or a bad period'),
};

type Query = z.infer<typeof LedgerReportQuerySchema>;

export interface ReportRouteDeps {
  store: LedgerStore;
  base: string;
  tags: string[];
  actor(c: Context<AppEnv>): Promise<LedgerActor>;
  request<Q extends z.ZodObject<z.ZodRawShape>>(query: Q): { params: z.ZodObject<z.ZodRawShape>; query: Q };
  security: Array<Record<string, string[]>>;
}

const invalid = (field: string, reason?: string) => new ApiError('VALIDATION_FAILED', 'This report cannot be made as asked', { field, ...(reason ? { reason } : {}) });

export function mountLedgerReports(router: OpenAPIHono<AppEnv>, deps: ReportRouteDeps): void {
  const { store, base, tags, security, request } = deps;

  /** The door, the books, the period and the lines every report starts from. */
  async function source(c: Context<AppEnv>, query: Query) {
    const who = await deps.actor(c);
    const { books, accounts } = await readChart(store, who.organization.id);
    if (!books) throw booksNotOpen();
    const basis = query.basis ?? 'accrual';
    const period = query.period ? periodRange(query.period) : null;
    if (query.period && !period) throw invalid('period');
    const to = period?.to ?? query.to ?? todayIn(who.organization.timezone, c.get('now')());
    const from = period?.from ?? query.from ?? `${to.slice(0, 4)}-01-01`;
    if (from > to) throw invalid('from');
    if (!query.dimension !== !query.dimensionId) throw invalid('dimensionId');
    const dimension = query.dimension ? { key: DIMENSIONS[query.dimension]!, value: query.dimensionId! } : undefined;
    const head = { basis, from, to, homeCurrency: books.homeCurrency };
    if (basis === 'cash') {
      if (books.homeCurrency !== 'ILS') throw invalid('basis', 'CASH_ILS_ONLY');
      if (dimension) throw invalid('dimension', 'CASH_NO_DIMENSION');
      return { who, head, ...(await cashReportSource(store, who.organization.id, to)) };
    }
    const reportAccounts: ReportAccount[] = accounts.map((a) => ({ id: a.id, code: a.code, names: { ar: a.nameAr, en: a.nameEn, he: a.nameHe }, type: a.type, systemRole: a.systemRole }));
    return { who, head, accounts: reportAccounts, lines: await store.generalLedger.reportLines(who.organization.id, { to, dimension }) };
  }

  type Head = Awaited<ReturnType<typeof source>>['head'];
  const money = (head: Head) => (minor: bigint) => formatMoney({ minor, currency: head.homeCurrency as Currency });
  const accountView = ({ id, code, names, type }: ReportAccount) => ({ accountId: id, code, names, type });

  /** The same report as a file, when asked for one. */
  async function file(c: Context<AppEnv>, who: LedgerActor, head: Head, query: Query, name: string, table: Pick<ReportTable, 'title' | 'columns' | 'rows'> & { from?: string | null }) {
    const format = query.format ?? 'json';
    if (format === 'json') return null;
    const language = query.lang ?? 'ar';
    const full: ReportTable = { from: head.from, ...table, to: head.to, currency: head.homeCurrency };
    const body = format === 'csv' ? reportCsv(full, language) : new Uint8Array(await reportPdf(full, language, who.organization.name));
    c.get('serverEventSink').emit('gl_report_exported', { report: name.replaceAll('-', '_'), format, basis: head.basis, as: who.as });
    return c.body(body, 200, {
      'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'application/pdf',
      'content-disposition': `attachment; filename="${name}-${head.to}.${format}"`,
      'cache-control': 'private, no-store',
    });
  }

  const nameIn = (account: ReportAccount, query: Query) => account.names[query.lang ?? 'ar'];
  const route = <Q extends z.ZodObject<z.ZodRawShape>, S extends z.ZodTypeAny>(path: string, summary: string, description: string, query: Q, schema: S) =>
    createRoute({
      method: 'get', path: `${base}/reports/${path}`, tags, summary, description: `${description} \`format=csv|pdf\` answers the file.${SINCE}`, security, request: request(query),
      responses: { 200: { description: summary, content: { 'application/json': { schema } } }, ...ERRORS },
    });

  router.openapi(route('trial-balance', 'Trial balance', 'Opening, debit, credit and closing per account, with totals.', LedgerReportQuerySchema, LedgerTrialBalanceSchema), (async (c: Context<AppEnv>) => {
    const query = c.req.valid('query' as never) as Query;
    const { who, head, accounts, lines } = await source(c, query);
    const { rows, totals } = trialBalance(accounts, lines, head.from);
    const sent = await file(c, who, head, query, 'trial-balance', {
      title: 'trialBalance',
      columns: ['code', 'account', 'opening', 'debit', 'credit', 'closing'],
      rows: [...rows.map((r) => [r.account.code ?? '', nameIn(r.account, query), r.opening, r.debit, r.credit, r.closing]), ['', reportLabel('total', query.lang ?? 'ar'), totals.opening, totals.debit, totals.credit, totals.closing]],
    });
    if (sent) return sent;
    const m = money(head);
    const amounts = (r: { opening: bigint; debit: bigint; credit: bigint; closing: bigint }) => ({ opening: m(r.opening), debit: m(r.debit), credit: m(r.credit), closing: m(r.closing) });
    return c.json({ ...head, rows: rows.map((r) => ({ ...accountView(r.account), ...amounts(r) })), totals: amounts(totals) }, 200);
  }) as never);

  router.openapi(route('profit-and-loss', 'Profit and loss', 'Income less expenses in the period. A year close is left out unless asked.', LedgerProfitAndLossQuerySchema, LedgerProfitAndLossSchema), (async (c: Context<AppEnv>) => {
    const query = c.req.valid('query' as never) as z.infer<typeof LedgerProfitAndLossQuerySchema>;
    const { who, head, accounts, lines } = await source(c, query);
    const report = profitAndLoss(accounts, lines, head.from, query.includeYearClose === 'true');
    const language = query.lang ?? 'ar';
    const sectionRows = (label: ReportLabel, section: { rows: AmountRow[]; total: bigint }) => [
      ...section.rows.map((r) => [r.account.code ?? '', nameIn(r.account, query), r.amount]),
      ['', `${reportLabel('total', language)} – ${reportLabel(label, language)}`, section.total],
    ];
    const sent = await file(c, who, head, query, 'profit-and-loss', {
      title: 'profitAndLoss',
      columns: ['code', 'account', 'amount'],
      rows: [...sectionRows('income', report.income), ...sectionRows('expenses', report.expenses), ['', reportLabel('net', language), report.net]],
    });
    if (sent) return sent;
    const m = money(head);
    const view = (rows: AmountRow[]) => rows.map((r) => ({ ...accountView(r.account), amount: m(r.amount) }));
    return c.json({ ...head, income: view(report.income.rows), expenses: view(report.expenses.rows), totalIncome: m(report.income.total), totalExpenses: m(report.expenses.total), net: m(report.net) }, 200);
  }) as never);

  router.openapi(route('balance-sheet', 'Balance sheet', 'Assets, liabilities and equity as of `to`.', LedgerReportQuerySchema, LedgerBalanceSheetSchema), (async (c: Context<AppEnv>) => {
    const query = c.req.valid('query' as never) as Query;
    const { who, head, accounts, lines } = await source(c, query);
    const report = balanceSheet(accounts, lines);
    const asOf = { ...head, from: null };
    const language = query.lang ?? 'ar';
    const sectionRows = (label: ReportLabel, rows: AmountRow[], total: bigint, extra: Array<Array<string | bigint>> = []) => [
      ...rows.map((r) => [r.account.code ?? '', nameIn(r.account, query), r.amount]),
      ...extra,
      ['', `${reportLabel('total', language)} – ${reportLabel(label, language)}`, total],
    ];
    const sent = await file(c, who, head, query, 'balance-sheet', {
      title: 'balanceSheet',
      from: null,
      columns: ['code', 'account', 'amount'],
      rows: [
        ...sectionRows('assets', report.assets.rows, report.assets.total),
        ...sectionRows('liabilities', report.liabilities.rows, report.liabilities.total),
        ...sectionRows('equity', report.equity.rows, report.totalEquity, [['', reportLabel('earnings', language), report.earnings]]),
      ],
    });
    if (sent) return sent;
    const m = money(head);
    const view = (rows: AmountRow[]) => rows.map((r) => ({ ...accountView(r.account), amount: m(r.amount) }));
    return c.json(
      { ...asOf, assets: view(report.assets.rows), liabilities: view(report.liabilities.rows), equity: view(report.equity.rows), earnings: m(report.earnings), totalAssets: m(report.assets.total), totalLiabilities: m(report.liabilities.total), totalEquity: m(report.totalEquity) },
      200,
    );
  }) as never);

  router.openapi(route('account-card', 'Account card', 'One account’s lines, oldest first, with a running balance. Keyset paged; a file holds the whole period.', LedgerAccountCardQuerySchema, LedgerAccountCardSchema), (async (c: Context<AppEnv>) => {
    const query = c.req.valid('query' as never) as z.infer<typeof LedgerAccountCardQuerySchema>;
    const { who, head, accounts, lines } = await source(c, query);
    const account = accounts.find((a) => a.id === query.accountId);
    if (!account) throw new ApiError('NOT_FOUND', 'Account not found');
    const asFile = (query.format ?? 'json') !== 'json';
    const card = accountCard(lines, account.id, head.from, { limit: asFile ? Number.MAX_SAFE_INTEGER : parseLimit(query.limit), after: !asFile && query.cursor ? decodeCursor(query.cursor) : null });
    const language = query.lang ?? 'ar';
    const sent = await file(c, who, head, query, 'account-card', {
      title: 'accountCard',
      columns: ['date', 'number', 'memo', 'debit', 'credit', 'balance'],
      rows: [
        ['', '', `${account.code ?? ''} ${nameIn(account, query)}`.trim(), '', '', ''],
        ['', '', reportLabel('opening', language), '', '', card.opening],
        ...card.items.map(({ line, balance }) => [shortDate(line.entryDate), String(line.number), line.memo ?? '', line.debitMinor, line.creditMinor, balance]),
      ],
    });
    if (sent) return sent;
    const m = money(head);
    return c.json(
      {
        ...head,
        account: accountView(account),
        opening: m(card.opening),
        closing: m(card.closing),
        items: card.items.map(({ line, balance }) => ({ entryId: line.entryId, number: line.number, date: line.entryDate, memo: line.memo, source: line.source, debit: m(line.debitMinor), credit: m(line.creditMinor), balance: m(balance) })),
        nextCursor: card.next ? Buffer.from(`${card.next.entryDate}:${card.next.number}:${card.next.lineNo}`).toString('base64url') : null,
      },
      200,
    );
  }) as never);
}

function decodeCursor(cursor: string): CardCursor {
  const match = /^(\d{4}-\d{2}-\d{2}):(\d+):(\d+)$/.exec(Buffer.from(cursor, 'base64url').toString());
  if (!match) throw invalid('cursor');
  return { entryDate: match[1]!, number: Number(match[2]), lineNo: Number(match[3]) };
}
