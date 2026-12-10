import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import { formatMoney, type Currency } from '../money.js';
import type { LedgerStore, WithoutReceiptCurrency } from '../repositories/ports.js';
import { CurrencySchema, IsoDateSchema } from '../schemas.js';
import { issuingProfileOf } from './issuing.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { assertProfileMatches, assertRange, decodeDateCursor, encodeDateCursor, serializeWithoutCurrencies, WithoutBucketCurrencySchema } from './without-bucket.js';

/**
 * MUT-1651 (ADR-495, D9): Income's Without document bucket, the mirror of Expenses' Without receipt. The money received
 * that was marked "not for invoice" (MUT-660) and still has no document: no issued document linked, no invoice issued
 * elsewhere attached (MUT-647/MUT-1294). Per currency the total and the count, never summed across currencies (ADR-004).
 * Income has no categories, so each currency's `categories` is empty. Before the income routes, so `without-document` is
 * never read as an income id. Gated like every issuing read: 404 unless invoicing is on; an accountant reads it under the grant.
 *
 * Only money received counts: an Owed marked not for invoice joins the bucket once it is paid, so a total never holds an
 * Owed and the Received that settles it.
 */

const MAX_PAGE = 100;

const QuerySchema = z.object({
  profileId: z.string().uuid().optional().openapi({ description: 'The profile the request is on; 422 PROFILE_MISMATCH when it names another.' }),
  from: z.string().optional().openapi({ description: 'Only money received on or after this day (YYYY-MM-DD, inclusive).' }),
  to: z.string().optional().openapi({ description: 'Only money received on or before this day (YYYY-MM-DD, inclusive).' }),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).optional(),
  cursor: z.string().max(512).optional(),
});

const ItemSchema = z
  .object({
    kind: z.literal('received'),
    id: z.string().uuid(),
    number: z.string(),
    customerId: z.string().uuid().nullable(),
    amount: z.string(),
    currency: CurrencySchema,
    date: IsoDateSchema.openapi({ description: 'The day the money was received.' }),
  })
  .openapi('WithoutDocumentItem');

const ResponseSchema = z
  .object({
    currencies: z.array(WithoutBucketCurrencySchema).openapi({ description: 'Per currency, most rows first; never summed across currencies. Empty when nothing is marked. Identical on every page.' }),
    items: z.array(ItemSchema).openapi({ description: 'Newest day first, then id. A page of them.' }),
    nextCursor: z.string().nullable(),
  })
  .openapi('WithoutDocumentBucket');

export function incomeWithoutDocumentRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income/without-document',
      tags: ['Issuing'],
      summary: 'The Without document bucket: income marked not for invoice (MUT-1651)',
      description:
        'Money received marked not for invoice that has no issued document and no invoice from another system attached, per currency (total and count, never summed across currencies), plus a page of the rows, newest day first. `from` and `to` bound the day received. Attaching an outside invoice (MUT-647) takes a row off. 404 unless invoicing is on. Since 1.361.0-mut1651.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:read')] as const,
      request: { query: QuerySchema },
      responses: { 200: { description: 'The bucket', content: { 'application/json': { schema: ResponseSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfileOf(store, c, 'read');
      const q = c.req.valid('query');
      assertProfileMatches(q.profileId, organization.id);
      const range = assertRange(q);
      const cursor = q.cursor ? decodeDateCursor(q.cursor) : null;
      const inputs = await store.issuing.dueInputs(organization.id);
      const rows = inputs.payments
        .filter((p) => p.notForInvoice && !p.externalInvoice && (!range.from || p.receivedOn >= range.from) && (!range.to || p.receivedOn <= range.to))
        .sort((a, b) => (a.receivedOn !== b.receivedOn ? (a.receivedOn < b.receivedOn ? 1 : -1) : a.id < b.id ? 1 : -1));
      const limit = q.limit ?? 50;
      const after = cursor ? rows.filter((p) => p.receivedOn < cursor.occurredOn || (p.receivedOn === cursor.occurredOn && p.id < cursor.id)) : rows;
      const page = after.slice(0, limit);
      const last = page[page.length - 1];
      const byCurrency = new Map<string, WithoutReceiptCurrency>();
      for (const p of rows) {
        const row = byCurrency.get(p.currency) ?? { currency: p.currency, totalMinor: 0n, count: 0, categories: [] };
        byCurrency.set(p.currency, { ...row, totalMinor: row.totalMinor + p.amountMinor, count: row.count + 1 });
      }
      const currencies = [...byCurrency.values()].sort((a, b) => b.count - a.count || (a.currency < b.currency ? -1 : 1));
      return c.json(
        {
          currencies: serializeWithoutCurrencies(currencies),
          items: page.map((p) => ({ kind: 'received' as const, id: p.id, number: p.number, customerId: p.customerId, amount: formatMoney({ minor: p.amountMinor, currency: p.currency as Currency }), currency: p.currency as Currency, date: p.receivedOn })),
          nextCursor: after.length > limit && last ? encodeDateCursor({ occurredOn: last.receivedOn, id: last.id }) : null,
        },
        200,
      );
    },
  );

  return app;
}
