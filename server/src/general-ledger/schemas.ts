import { SUPPORTED_CURRENCIES } from '../money.js';
import { z } from '@hono/zod-openapi';
import { IsoDateSchema } from '../schemas.js';
import { ACTOR_TYPES, ENTRY_KINDS, SOURCE_TYPES } from './journal.js';
import { ACCOUNT_TYPES, BOOKS_STATUSES, MAPPING_KINDS, SYSTEM_ROLES } from './records.js';

/** MUT-1280 (epic MUT-1277): the chart's shapes. */
export const LedgerBooksSchema = z
  .object({
    status: z.enum(BOOKS_STATUSES).openapi({ description: 'REPLAYING until the history replay finishes.' }),
    homeCurrency: z.string().openapi({ description: 'The profile’s default currency when the books opened; it can’t change afterwards.' }),
    template: z.string().openapi({ description: 'The dealer type whose template seeded the chart.' }),
    activatedAt: z.string().datetime().nullable(),
    openingDate: z.string().nullable().openapi({ description: 'MUT-1283: the first day the books cover; what came before is in one opening entry. Null: opened with no history. Since 1.545.0-mut1283.' }),
  })
  .openapi('LedgerBooks');

export const LedgerReplaySchema = z
  .object({
    status: z.enum(['QUEUED', 'RUNNING', 'DONE', 'FAILED']).openapi({ description: 'FAILED: it was given up; opening the books again starts it from where it stood or from the beginning, with the same result.' }),
    done: z.number().int().openapi({ description: 'Records brought in so far.' }),
    total: z.number().int(),
    withoutRate: z.number().int().openapi({ description: 'Records left out: no exchange rate was found.' }),
    refused: z.number().int().openapi({ description: 'Records left out: the books could not take them.' }),
  })
  .openapi('LedgerReplay');
export const LedgerBooksPreviewSchema = z
  .object({
    records: z.number().int().openapi({ description: 'Records that would be brought in.' }),
    since: z.string().nullable().openapi({ description: 'The oldest one’s date; null with no records.' }),
    openingDate: z.string().openapi({ description: 'The first day the books would cover.' }),
  })
  .openapi('LedgerBooksPreview');
export const LedgerBooksStateSchema = z
  .object({
    books: LedgerBooksSchema.nullable().openapi({ description: 'Null: the books were never opened.' }),
    canOpen: z.boolean().openapi({ description: 'The accountant may open them now (POST …/books). Since 1.545.0-mut1283.' }),
    replay: LedgerReplaySchema.nullable().openapi({ description: 'While the books are REPLAYING. Since 1.545.0-mut1283.' }),
  })
  .openapi('LedgerBooksState');

export const LedgerAccountSchema = z
  .object({
    id: z.string().uuid(),
    code: z.string(),
    nameAr: z.string(),
    nameEn: z.string(),
    nameHe: z.string(),
    type: z.enum(ACCOUNT_TYPES),
    parentId: z.string().uuid().nullable().openapi({ description: 'Grouping only; records post to accounts that group nothing.' }),
    form6111Code: z.string().nullable(),
    systemRole: z.enum(SYSTEM_ROLES).nullable(),
    allowManual: z.boolean().openapi({ description: 'False: a manual journal entry can’t post to it.' }),
    archivedAt: z.string().datetime().nullable(),
    version: z.number().int(),
  })
  .openapi('LedgerAccount');

export const LedgerAccountListSchema = z.object({ items: z.array(LedgerAccountSchema) }).openapi('LedgerAccountList');

export const LedgerMappingSchema = z
  .object({ kind: z.enum(MAPPING_KINDS), key: z.string(), accountId: z.string().uuid().nullable().openapi({ description: 'Null: unmapped, so it posts to its default account.' }), version: z.number().int().openapi({ description: '0 when unmapped.' }) })
  .openapi('LedgerMapping');

export const LedgerMappingListSchema = z.object({ items: z.array(LedgerMappingSchema) }).openapi('LedgerMappingList');

const name = z.string().trim().min(1).max(120);
const form6111 = z.string().regex(/^\d{3,5}$/, 'A form 6111 line is 3 to 5 digits').nullable();

export const LedgerAccountCreateSchema = z
  .object({ code: z.string().regex(/^[0-9A-Za-z.-]{1,12}$/, 'A code is up to 12 letters, digits, dots or dashes'), nameAr: name, nameEn: name, nameHe: name, type: z.enum(ACCOUNT_TYPES), parentId: z.string().uuid().nullable().optional(), form6111Code: form6111.optional() })
  .strict()
  .openapi('LedgerAccountCreate');

export const LedgerAccountPatchSchema = z.object({ nameAr: name.optional(), nameEn: name.optional(), nameHe: name.optional(), form6111Code: form6111.optional() }).strict().openapi('LedgerAccountPatch');

export const LedgerMappingPutSchema = z.object({ accountId: z.string().uuid().nullable().openapi({ description: 'Null removes the mapping.' }) }).strict().openapi('LedgerMappingPut');

export const LedgerAccountParamSchema = z.object({ accountId: z.string().uuid().openapi({ param: { name: 'accountId', in: 'path' } }) });
export const LedgerMappingParamSchema = z.object({
  kind: z.enum(MAPPING_KINDS).openapi({ param: { name: 'kind', in: 'path' } }),
  key: z.string().min(1).max(128).openapi({ param: { name: 'key', in: 'path' } }),
});

/** MUT-1285: the closed years. */
export const LedgerYearsSchema = z
  .object({
    items: z.array(z.object({ year: z.number().int(), closedAt: z.string().datetime(), closingEntryId: z.string().uuid().nullable().openapi({ description: 'Null: the year had no income and no expense.' }) }).openapi('LedgerYear')),
    next: z.number().int().nullable().openapi({ description: 'The year to close next; null while the books hold nothing.' }),
    closedThrough: z.string().nullable().openapi({ description: 'The last closed month: a year closes once its December is.' }),
  })
  .openapi('LedgerYears');
export const LedgerYearParamSchema = z.object({ year: z.string().regex(/^\d{4}$/).openapi({ param: { name: 'year', in: 'path' }, example: '2026' }) });
export const LedgerYearReopenSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict().openapi('LedgerYearReopen');

/** MUT-1281: the journal. */
const dimension = z.string().uuid().nullable();
export const LedgerEntryLineSchema = z
  .object({
    lineNo: z.number().int(),
    accountId: z.string().uuid(),
    debit: z.string().nullable().openapi({ description: 'In the home currency; null on a credit line.' }),
    credit: z.string().nullable().openapi({ description: 'In the home currency; null on a debit line.' }),
    originalAmount: z.string(),
    originalCurrency: z.string(),
    rate: z.string().openapi({ description: 'Home currency per 1 of the original currency, 8 decimals.' }),
    rateSource: z.string().nullable().openapi({ description: 'ECB, BOI, manual (given on a hand-written line), document (the issued document’s own rate), record (the value of the record it settles) or stale (no rate near the date). Null in the home currency.' }),
    rateDate: z.string().nullable(),
    customerId: dimension,
    vendorId: dimension,
    projectId: dimension,
    employeeId: dimension,
    paymentAccountId: dimension,
    memo: z.string().nullable(),
  })
  .openapi('LedgerEntryLine');

export const LedgerEntrySummarySchema = z
  .object({
    id: z.string().uuid(),
    fiscalYear: z.number().int(),
    number: z.number().int().openapi({ description: 'Gap-free within the fiscal year.' }),
    entryDate: z.string(),
    kind: z.enum(ENTRY_KINDS),
    source: z.object({ type: z.string().openapi({ description: `The record behind it: ${SOURCE_TYPES.join(', ')}.` }), id: z.string().uuid() }).nullable(),
    documentId: z.string().uuid().nullable().openapi({ description: 'The issued document behind it.' }),
    reversalOfId: z.string().uuid().nullable(),
    reversedById: z.string().uuid().nullable(),
    memo: z.string().nullable(),
    total: z.string().openapi({ description: 'Its debits (equal to its credits) in the home currency.' }),
    homeCurrency: z.string(),
    actorType: z.enum(ACTOR_TYPES),
    postedAt: z.string().datetime(),
  })
  .openapi('LedgerEntrySummary');
export const LedgerEntrySchema = LedgerEntrySummarySchema.extend({
  lines: z.array(LedgerEntryLineSchema),
  attachmentIds: z.array(z.string().uuid()).openapi({ description: 'MUT-1286: files linked to a hand-written entry.' }),
}).openapi('LedgerEntry');

/** MUT-1286: a hand-written entry. */
const manualAmount = z.string().max(24).optional();
const manualMemo = z.string().max(500).nullable().optional();
export const LedgerManualEntrySchema = z
  .object({
    entryDate: IsoDateSchema,
    memo: manualMemo,
    lines: z
      .array(
        z
          .object({
            accountId: z.string().uuid(),
            debit: manualAmount.openapi({ description: 'In `currency`. A line has `debit` or `credit`.' }),
            credit: manualAmount,
            currency: z.enum(SUPPORTED_CURRENCIES),
            rate: z.string().regex(/^(?!0+(\.0+)?$)\d{1,9}(\.\d{1,8})?$/).optional().openapi({ description: 'Home currency per 1 of `currency`; absent: the day’s published rate. Ignored in the home currency.' }),
            customerId: z.string().uuid().nullable().optional(),
            vendorId: z.string().uuid().nullable().optional(),
            projectId: z.string().uuid().nullable().optional(),
            paymentAccountId: z.string().uuid().nullable().optional(),
            memo: manualMemo,
          })
          .strict(),
      )
      .min(2)
      .max(100),
    attachmentIds: z.array(z.string().uuid()).max(10).optional(),
  })
  .strict()
  .openapi('LedgerManualEntry');
export const LedgerReversalSchema = z.object({ date: IsoDateSchema.optional().openapi({ description: 'Default: today. Must be in an open month.' }) }).strict().openapi('LedgerReversal');
export const LedgerEntryListSchema = z.object({ items: z.array(LedgerEntrySummarySchema), nextCursor: z.string().nullable() }).openapi('LedgerEntryList');

export const LedgerEntriesQuerySchema = z.object({
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  accountId: z.string().uuid().optional(),
  sourceType: z.enum(SOURCE_TYPES).optional(),
  kind: z.enum(ENTRY_KINDS).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  cursor: z.string().max(80).optional().openapi({ description: 'Opaque `nextCursor` from the previous page, with the same filters.' }),
});
export const LedgerEntryParamSchema = z.object({ entryId: z.string().uuid().openapi({ param: { name: 'entryId', in: 'path' } }) });

/** MUT-1287: the reports. Amounts are signed decimals in the home currency; a balance is debit minus credit. */
const reportNames = z.object({ ar: z.string(), en: z.string(), he: z.string() }).openapi('LedgerReportNames');
const reportAccount = {
  accountId: z.string().openapi({ description: 'The account’s id; on the cash basis, the derived account key.' }),
  code: z.string().nullable(),
  names: reportNames,
  type: z.enum(ACCOUNT_TYPES),
};
const reportHead = { basis: z.enum(['accrual', 'cash']), from: z.string().nullable(), to: z.string(), homeCurrency: z.string() };
const trialAmounts = { opening: z.string(), debit: z.string(), credit: z.string(), closing: z.string() };
export const LedgerTrialBalanceSchema = z
  .object({ ...reportHead, rows: z.array(z.object({ ...reportAccount, ...trialAmounts }).openapi('LedgerTrialBalanceRow')), totals: z.object(trialAmounts).openapi('LedgerTrialBalanceTotals') })
  .openapi('LedgerTrialBalance');
const amountRows = z.array(z.object({ ...reportAccount, amount: z.string() }).openapi('LedgerReportAmountRow'));
export const LedgerProfitAndLossSchema = z.object({ ...reportHead, income: amountRows, expenses: amountRows, totalIncome: z.string(), totalExpenses: z.string(), net: z.string() }).openapi('LedgerProfitAndLoss');
export const LedgerBalanceSheetSchema = z
  .object({ ...reportHead, assets: amountRows, liabilities: amountRows, equity: amountRows, earnings: z.string().openapi({ description: 'Income less expenses not yet closed into equity.' }), totalAssets: z.string(), totalLiabilities: z.string(), totalEquity: z.string().openapi({ description: 'Equity accounts plus `earnings`.' }) })
  .openapi('LedgerBalanceSheet');
export const LedgerAccountCardSchema = z
  .object({
    ...reportHead,
    account: z.object(reportAccount).openapi('LedgerReportAccount'),
    opening: z.string(),
    closing: z.string(),
    items: z.array(
      z.object({ entryId: z.string(), number: z.number().int(), date: z.string(), memo: z.string().nullable(), source: z.object({ type: z.string(), id: z.string() }).nullable(), debit: z.string(), credit: z.string(), balance: z.string() }).openapi('LedgerAccountCardLine'),
    ),
    nextCursor: z.string().nullable(),
  })
  .openapi('LedgerAccountCard');

export const LedgerReportQuerySchema = z.object({
  period: z.string().optional().openapi({ description: '2026, 2026-Q4 or 2026-10. Or give from and to. Default: this year to today.' }),
  from: IsoDateSchema.optional(),
  to: IsoDateSchema.optional(),
  basis: z.enum(['accrual', 'cash']).optional().openapi({ description: 'Default accrual. Cash is derived from the records (ADR-422): shekel books only, no dimension.' }),
  dimension: z.enum(['customer', 'vendor', 'project', 'paymentAccount', 'branch']).optional(),
  dimensionId: z.string().max(64).optional(),
  format: z.enum(['json', 'csv', 'pdf']).optional(),
  lang: z.enum(['ar', 'en', 'he']).optional().openapi({ description: 'The language of a CSV or PDF. Default ar.' }),
});
export const LedgerProfitAndLossQuerySchema = LedgerReportQuerySchema.extend({ includeYearClose: z.enum(['true', 'false']).optional() });
export const LedgerAccountCardQuerySchema = LedgerReportQuerySchema.extend({ accountId: z.string().min(1).max(80), cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(200).optional() });

/** MUT-2406: what a partner app reads. The accountant's figures, without anyone's free text. */
const partnerPeriod = LedgerReportQuerySchema.pick({ period: true, from: true, to: true, basis: true });
export const PartnerLedgerBalancesQuerySchema = partnerPeriod;
export const PartnerLedgerCardQuerySchema = partnerPeriod.extend({ accountId: z.string().min(1).max(80), cursor: z.string().max(200).optional(), limit: z.coerce.number().int().min(1).max(200).optional() });
export const PartnerLedgerAccountsSchema = z
  .object({
    homeCurrency: z.string(),
    accounts: z.array(LedgerAccountSchema.omit({ allowManual: true, version: true }).openapi('PartnerLedgerAccount')),
    mappings: z.array(z.object({ key: z.string(), accountId: z.string().uuid() }).openapi('PartnerLedgerMapping')).openapi({ description: 'Where the accountant sends this app’s own events: PROVIDER:type:role. A part that is not listed posts to its default account, or is held.' }),
  })
  .openapi('PartnerLedgerAccounts');
export const PartnerLedgerAccountCardSchema = LedgerAccountCardSchema.extend({ items: z.array(LedgerAccountCardSchema.shape.items.element.omit({ memo: true }).openapi('PartnerLedgerAccountCardLine')) }).openapi('PartnerLedgerAccountCard');
