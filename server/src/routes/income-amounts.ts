import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { todayFor } from '../agreements/compose.js';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { compareAmounts, matchesAmount, UNDOCUMENTED_MARKS, UNDOCUMENTED_STATES, type AmountFilter, type AmountKey, type UndocumentedAmount } from '../income/undocumented-amounts.js';
import { undocumentedAmountsOf } from '../income/undocumented-load.js';
import { parseSearch } from '../issuing/list-filter.js';
import { formatMoney, type Currency } from '../money.js';
import type { IssuedDocumentFilter, IssuedDocumentRecord, LedgerStore, PageCursor } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, IsoDateSchema, IssuedDocumentListItemSchema, ListIssuedDocumentsQuerySchema, OpenInquirySchema } from '../schemas.js';
import { amountRangeOf, cappedCount } from '../search/list-search.js';
import { withOpenInquiries } from './inquiries.js';
import { issuedListItems } from './issued-list-items.js';
import { issuingProfileOf } from './issuing.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { assertProfileMatches } from './without-bucket.js';

/**
 * MUT-2386 (epic MUT-2025, ADR-730): the Income list with "Show without document" on: the documents of
 * `GET /v1/issued-documents?billing=true` and the Owed and Received money no document stands for, in one date order.
 * Before the income routes, so `amounts` is never read as an income id. Gated like every issuing read: 404 unless
 * invoicing is on; an accountant reads it under the grant. Nothing is summed (ADR-004).
 */
const SINCE = 'Since 1.521.0-mut2386.';

const issued = ListIssuedDocumentsQuerySchema.shape;
const QuerySchema = z.object({
  profileId: z.string().uuid().optional().openapi({ description: 'The profile the request is on; 422 PROFILE_MISMATCH when it names another.' }),
  state: z.enum(['unpaid', 'overdue', 'paid']).optional().openapi({ description: 'As on the documents list: unpaid (to collect, partly or wholly, overdue or not), overdue, paid.' }),
  customerId: issued.customerId,
  currency: issued.currency,
  from: issued.from.openapi({ description: 'Dated on or after: a document’s date, an Owed’s posting day, the day money was received.' }),
  to: issued.to.openapi({ description: 'Dated on or before (as `from`).' }),
  q: issued.q.openapi({ description: 'As on the documents list: the client’s name, the number as shown, or an amount equal to the total or to what is still to collect.' }),
  amountMin: issued.amountMin,
  amountMax: issued.amountMax,
  count: issued.count,
  include: issued.include,
  limit: issued.limit,
  cursor: z.string().max(1024).optional(),
});

const EntrySchema = z
  .object({
    source: z.enum(['owed', 'received']),
    id: z.string().uuid(),
    number: z.string(),
    title: z.string().nullable(),
    customerId: z.string().uuid().nullable(),
    client: z.string().nullable().openapi({ description: 'The client’s name.' }),
    date: IsoDateSchema.openapi({ description: 'An Owed’s posting day, or the day the money was received.' }),
    dueDate: IsoDateSchema.nullable(),
    overdue: z.boolean(),
    amount: AmountSchema.openapi({ description: 'What no document stands for: an Owed’s open rest plus what undocumented payments paid of it; a Received’s unallocated money. Written-off and credited money is never in it.' }),
    left: AmountSchema.openapi({ description: 'Still to collect.' }),
    currency: CurrencySchema,
    state: z.enum(UNDOCUMENTED_STATES),
    mark: z.enum(UNDOCUMENTED_MARKS).openapi({ description: 'TO_ISSUE (TO_ATTACH while the profile issues its invoices elsewhere) when the entry, or a payment on it, has a document due; else WITHOUT_DOCUMENT.' }),
    openInquiry: OpenInquirySchema.optional(),
  })
  .openapi('UndocumentedAmount');

const ItemSchema = z
  .union([z.object({ source: z.literal('document'), document: IssuedDocumentListItemSchema }), EntrySchema])
  .openapi('IncomeAmountItem');

const ResponseSchema = z
  .object({
    items: z.array(ItemSchema).openapi({ description: 'Newest day first; on one day the documents, then the Owed, then the Received.' }),
    nextCursor: z.string().nullable(),
    count: z.number().int().min(0).max(9999).optional().openapi({ description: 'Only with `count=only`: how many rows the filters keep, capped at 9999.' }),
  })
  .openapi('IncomeAmounts');

export function incomeAmountRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/income/amounts',
      tags: ['Issuing'],
      summary: 'Income with the amounts no document stands for (MUT-2386)',
      description: `The documents list with \`billing=true\` (the same items, \`paidBy\` included) merged by date with the Owed and Received that have no document, each amount once. Filters mean what they mean on the documents list; newest first only; the cursor is opaque. 404 unless invoicing is on. ${SINCE}`,
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('issuing:read')] as const,
      request: { query: QuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: ResponseSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfileOf(store, c, 'read');
      const q = c.req.valid('query');
      assertProfileMatches(q.profileId, organization.id);
      const today = todayFor(organization, c.get('now')());
      const range = q.amountMin !== undefined || q.amountMax !== undefined ? amountRangeOf(q) : undefined;
      const shared = { ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.currency ? { currency: q.currency } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(range ? { amountRange: range } : {}) };
      const documentFilter: IssuedDocumentFilter = { ...shared, ...(q.q ? { q: q.q } : {}), billing: true };
      const entryFilter: AmountFilter = { ...shared, ...(q.state ? { state: q.state } : {}), search: parseSearch(q.q) };
      const entries = (await undocumentedAmountsOf(store, organization, today)).filter((row) => matchesAmount(row, entryFilter));

      if (q.count === 'only') {
        const counts = await store.issuing.counts(organization.id, documentFilter, { today, notSent: false, withNotSent: false });
        return c.json({ items: [], nextCursor: null, count: cappedCount((q.state ? counts[q.state] : counts.all) + entries.length) }, 200);
      }

      const at = q.cursor ? decodeCursor(q.cursor) : { document: null, entry: null };
      const documents = await store.issuing.list(organization.id, { ...documentFilter, sort: 'date_desc', ...(q.state ? { status: { today, state: q.state } } : {}) }, { limit: q.limit + 1, cursor: at.document });
      const after = at.entry ? entries.filter((row) => compareAmounts(row, at.entry!) > 0) : entries;
      const { kept, more } = merge(documents.items, after.slice(0, q.limit + 1), q.limit);

      const keptDocuments = kept.flatMap((k) => (k.document ? [k.document] : []));
      const items = await withOpenInquiries(
        c, store, organization.id,
        await issuedListItems(store, c, organization, keptDocuments, { customerId: q.customerId, flow: q.include === 'flow', billing: true }),
        (d) => ({ type: 'issued_document', id: d.id }),
      );
      // A question about income is about the money received (ADR-747): an Owed has none.
      const entryRows = await withOpenInquiries(
        c, store, organization.id,
        kept.flatMap((k) => (k.entry ? [serialize(k.entry)] : [])),
        (e) => (e.source === 'received' ? { type: 'income_entry', id: e.id } : null),
      );
      const entryOf = new Map(entryRows.map((e) => [`${e.source}:${e.id}`, e]));
      const itemOf = new Map(items.map((item) => [item.id, item]));
      const lastDocument = keptDocuments[keptDocuments.length - 1];
      const lastEntry = [...kept].reverse().find((k) => k.entry)?.entry;
      const next: Cursor = {
        document: lastDocument ? { createdAt: lastDocument.issuedAt, id: lastDocument.id, key: lastDocument.documentDate } : at.document,
        entry: lastEntry ? { date: lastEntry.date, source: lastEntry.source, id: lastEntry.id } : at.entry,
      };
      return c.json(
        {
          items: kept.map((k) => (k.document ? { source: 'document' as const, document: itemOf.get(k.document.id)! } : entryOf.get(`${k.entry!.source}:${k.entry!.id}`)!)),
          nextCursor: more ? encodeCursor(next) : null,
        },
        200,
      );
    },
  );

  return app;
}

type Kept = { document: IssuedDocumentRecord; entry?: undefined } | { entry: UndocumentedAmount; document?: undefined };

/** Both sources are newest first: the later day goes first, and on one day the documents do. */
function merge(documents: readonly IssuedDocumentRecord[], entries: readonly UndocumentedAmount[], limit: number): { kept: Kept[]; more: boolean } {
  const kept: Kept[] = [];
  let d = 0;
  let e = 0;
  while (kept.length < limit && (d < documents.length || e < entries.length)) {
    const document = documents[d];
    const entry = entries[e];
    if (document && (!entry || document.documentDate >= entry.date)) {
      kept.push({ document });
      d += 1;
    } else {
      kept.push({ entry: entry! });
      e += 1;
    }
  }
  return { kept, more: d < documents.length || e < entries.length };
}

function serialize(row: UndocumentedAmount) {
  const money = (minor: bigint) => formatMoney({ minor, currency: row.currency as Currency });
  return {
    source: row.source, id: row.id, number: row.number, title: row.title, customerId: row.customerId, client: row.customerName,
    date: row.date, dueDate: row.dueDate, overdue: row.overdue, amount: money(row.amountMinor), left: money(row.leftMinor),
    currency: row.currency as Currency, state: row.state, mark: row.mark,
  };
}

/** Where each source continues. */
interface Cursor {
  document: PageCursor | null;
  entry: AmountKey | null;
}

const CursorSchema = z.object({
  d: z.object({ t: z.number().int().min(0).max(8_640_000_000_000_000), id: z.string().uuid(), k: IsoDateSchema }).nullable(),
  e: z.object({ date: IsoDateSchema, source: z.enum(['owed', 'received']), id: z.string().uuid() }).nullable(),
});

function encodeCursor({ document, entry }: Cursor): string {
  const d = document ? { t: document.createdAt.getTime(), id: document.id, k: document.key } : null;
  return Buffer.from(JSON.stringify({ d, e: entry }), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): Cursor {
  let json: unknown = null;
  try {
    json = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    // Refused below with every other shape.
  }
  const parsed = CursorSchema.safeParse(json);
  if (!parsed.success) throw new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
  const { d, e } = parsed.data;
  return { document: d ? { createdAt: new Date(d.t), id: d.id, key: d.k } : null, entry: e };
}
