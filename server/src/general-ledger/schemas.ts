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
  })
  .openapi('LedgerBooks');

export const LedgerBooksStateSchema = z.object({ books: LedgerBooksSchema.nullable().openapi({ description: 'Null: the books were never opened.' }) }).openapi('LedgerBooksState');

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
