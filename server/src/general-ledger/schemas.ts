import { z } from '@hono/zod-openapi';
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
