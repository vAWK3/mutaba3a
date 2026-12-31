import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { todayFor } from '../agreements/compose.js';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { endOfMonth, monthOf } from '../dates.js';
import { compareRows, matchesRow, type IncomeRow, type IncomeRowFilter, type IncomeRowKey } from '../income/income-list.js';
import { documentFigures, entryFigures, sumByCurrency } from '../income/income-row-totals.js';
import { incomeTotalsOf, type IncomeTotals } from '../income/income-totals.js';
import { UNDOCUMENTED_MARKS, UNDOCUMENTED_STATES } from '../income/undocumented-amounts.js';
import { incomeRowsOf, undocumentedAmountsOf } from '../income/undocumented-load.js';
import { isLiveNoteInvoice } from '../issuing/delivery-note-invoice.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { parseSearch } from '../issuing/list-filter.js';
import { formatMoney, type Currency } from '../money.js';
import type { IssuedDocumentFilter, IssuedDocumentRecord, LedgerStore, Organization, PageCursor, ReceivableRecord } from '../repositories/ports.js';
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
/** MUT-2539 (ADR-763): what `list=full` adds; without it the answer is what it always was. */
const FULL_SINCE = 'Since 1.594.0-mut2539.';
const FULL_ONLY = ['docType', 'projectId', 'source', 'notSent', 'totals', 'rowTotals'] as const;
/** MUT-2616 (ADR-789): the total of the rows the filters keep. */
const ROWS_SINCE = 'Since 1.623.0-mut2616.';
/** The types that stand for no amount, or whose money another row shows: listed as documents when asked for by type. */
const LISTED_BY_TYPE: ReadonlySet<string> = new Set(['CREDIT_NOTE', 'RECEIPT', 'DELIVERY_NOTE']);

const issued = ListIssuedDocumentsQuerySchema.shape;
const QuerySchema = z.object({
  profileId: z.string().uuid().optional().openapi({ description: 'The profile the request is on; 422 PROFILE_MISMATCH when it names another.' }),
  state: z.enum(['unpaid', 'overdue', 'paid', 'to-issue', 'written-off']).optional().openapi({ description: `As on the documents list: unpaid (to collect, partly or wholly, overdue or not), overdue, paid. Only with \`list=full\`: to-issue (the delivery notes with no invoice) and written-off (what the person marked "Won't be paid"). ${FULL_SINCE}` }),
  list: z.enum(['full']).optional().openapi({ description: `MUT-2539: the whole Income list: also the entries whose invoice another program issued (\`external\`), the delivery notes with no invoice yet (\`toInvoice\`), the written-off amounts (\`writtenOff\`), and each invoice's credit notes (\`creditNotes\`). An invoice whose amount was written off is no longer unpaid or overdue. ${FULL_SINCE}` }),
  docType: z.enum(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'DELIVERY_NOTE']).optional().openapi({ description: `Only with \`list=full\`: one type, another program's documents of it included. ${FULL_SINCE}` }),
  projectId: issued.projectId.openapi({ description: `Only with \`list=full\`: the matter (project) the document or entry is for. ${FULL_SINCE}` }),
  source: z.enum(['external']).optional().openapi({ description: `Only with \`list=full\`: external keeps what was issued in another program. ${FULL_SINCE}` }),
  notSent: issued.notSent.openapi({ description: `Only with \`list=full\`: true keeps the documents neither sent nor shared. ${FULL_SINCE}` }),
  totals: z.enum(['true']).optional().openapi({ description: `Only with \`list=full\`: adds \`totals\`. ${FULL_SINCE}` }),
  rowTotals: z.enum(['true']).optional().openapi({ description: `Only with \`list=full\`: adds \`rowTotals\` to the first page. ${ROWS_SINCE}` }),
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

const WrittenOffSchema = z
  .object({ receivableId: z.string().uuid(), amount: AmountSchema, on: IsoDateSchema.nullable(), reason: z.string().nullable() })
  .openapi('IncomeWrittenOff', { description: `MUT-2539: what the person will not collect, and the Owed to undo it on. Only with \`list=full\`. ${FULL_SINCE}` });

const CreditNoteRefSchema = z
  .object({ id: z.string().uuid(), number: z.number().int(), displayNumber: z.string(), documentDate: IsoDateSchema, amount: AmountSchema.openapi({ description: 'Positive: what it takes off the invoice.' }) })
  .openapi('IncomeCreditNote');

const TotalsSchema = z
  .object({
    currency: CurrencySchema,
    toCollect: AmountSchema.openapi({ description: 'As `outstanding` on the organization summary: net of credit notes and written-off money; a delivery note never counts.' }),
    late: AmountSchema.openapi({ description: 'The part past its due date.' }),
    collected: AmountSchema.openapi({ description: 'Received in `collectedMonth`.' }),
  })
  .openapi('IncomeTotals');

const RowTotalSchema = z.object({ currency: CurrencySchema, amount: AmountSchema }).openapi('IncomeRowTotal');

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
    state: z.enum([...UNDOCUMENTED_STATES, 'WRITTEN_OFF']),
    mark: z.enum([...UNDOCUMENTED_MARKS, 'ISSUED_ELSEWHERE']).openapi({ description: 'TO_ISSUE (TO_ATTACH while the profile issues its invoices elsewhere) when the entry, or a payment on it, has a document due; else WITHOUT_DOCUMENT. ISSUED_ELSEWHERE (only with `list=full`): its invoice was issued in another program.' }),
    external: z.object({ number: z.string(), documentDate: IsoDateSchema, docType: z.string().nullable(), papers: z.number().int().min(2).optional().openapi({ description: 'MUT-2793 (since -mut2793): how many originals stand behind the entry, a day\'s total; absent for one.' }) }).optional().openapi({ description: `The other program's invoice. Only with \`list=full\`. ${FULL_SINCE}` }),
    writtenOff: WrittenOffSchema.optional(),
    openInquiry: OpenInquirySchema.optional(),
  })
  .openapi('UndocumentedAmount');

const ItemSchema = z
  .union([
    z.object({
      source: z.literal('document'),
      document: IssuedDocumentListItemSchema,
      creditNotes: z.array(CreditNoteRefSchema).optional().openapi({ description: `The credit notes on it, oldest first; absent when none. Only with \`list=full\`. ${FULL_SINCE}` }),
      writtenOff: WrittenOffSchema.optional(),
      toInvoice: z.boolean().optional().openapi({ description: `On a delivery note with \`list=full\`: no live invoice bills it (and, since 1.600.0-mut2568, it is not marked not for invoice). ${FULL_SINCE}` }),
      notForInvoice: z.boolean().optional().openapi({ description: 'MUT-2568 (since 1.600.0-mut2568): true on a delivery note marked not for invoice, with `list=full`.' }),
    }),
    EntrySchema,
  ])
  .openapi('IncomeAmountItem');

const ResponseSchema = z
  .object({
    items: z.array(ItemSchema).openapi({ description: 'Newest day first; on one day the documents, then the Owed, then the Received.' }),
    nextCursor: z.string().nullable(),
    count: z.number().int().min(0).max(9999).optional().openapi({ description: 'Only with `count=only`: how many rows the filters keep, capped at 9999.' }),
    totals: z.array(TotalsSchema).optional().openapi({ description: `Only with \`totals=true\`: one block per currency over the whole business, narrowed by \`customerId\`, \`projectId\` and \`currency\` alone. ${FULL_SINCE}` }),
    collectedMonth: z.string().optional().openapi({ description: 'YYYY-MM, with `totals`.' }),
    rowTotals: z.array(RowTotalSchema).optional().openapi({ description: `Only with \`rowTotals=true\` and no cursor: the total of every row the filters and the search keep, all pages, one per currency; empty with no rows. Each row adds what it leads with: what is left to collect under \`state=unpaid\` or \`overdue\`, else its amount less the credit notes on it. ${ROWS_SINCE}` }),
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
      const full = q.list === 'full';
      if (!full) {
        const extra = FULL_ONLY.find((key) => q[key] !== undefined) ?? (q.state === 'to-issue' || q.state === 'written-off' ? 'state' : undefined);
        if (extra) throw new ApiError('VALIDATION_FAILED', `${extra} needs list=full`, { field: extra });
      }
      const today = todayFor(organization, c.get('now')());
      const range = q.amountMin !== undefined || q.amountMax !== undefined ? amountRangeOf(q) : undefined;
      const shared = { ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.projectId ? { projectId: q.projectId } : {}), ...(q.docType ? { docType: q.docType } : {}), ...(q.currency ? { currency: q.currency } : {}), ...(q.from ? { from: q.from } : {}), ...(q.to ? { to: q.to } : {}), ...(range ? { amountRange: range } : {}) };
      const writtenOff = new Map(full ? (await store.receivables.listWrittenOff(organization.id)).map((r) => [r.id, r]) : []);
      const notSent = q.notSent === 'true' && c.get('documentSend');
      const documentFilter: IssuedDocumentFilter = { ...shared, ...(q.q ? { q: q.q } : {}), ...keptDocuments(q, full, [...writtenOff.keys()]) };
      const documentState = q.state === 'to-issue' || q.state === 'written-off' ? undefined : q.state;
      const rows = full ? await incomeRowsOf(store, organization, today) : (await undocumentedAmountsOf(store, organization, today)).map((row): IncomeRow => ({ ...row, kind: row.source, projectId: null, external: null }));
      const { state } = q;
      // To issue is the notes here (To issue's own list has the entries), and only a document is sent.
      const entries = state === 'to-issue' || notSent ? [] : rows.filter((row) => matchesRow(row, { ...shared, ...(state ? { state } : {}), ...(q.source ? { external: true } : {}), search: parseSearch(q.q) } satisfies IncomeRowFilter));
      const withDocuments = q.source !== 'external';

      const month = monthOf(today);
      const totals =
        q.totals === 'true'
          ? { totals: (await incomeTotalsOf(store, organization.id, { ...(q.customerId ? { customerId: q.customerId } : {}), ...(q.projectId ? { projectId: q.projectId } : {}), ...(q.currency ? { currency: q.currency } : {}) }, { from: `${month}-01`, to: endOfMonth(today) }, today)).map(serializeTotals), collectedMonth: month }
          : {};

      // One filter for the page of documents and for their total.
      const listFilter: IssuedDocumentFilter = { ...documentFilter, ...(documentState || notSent ? { status: { today, ...(documentState ? { state: documentState } : {}), ...(notSent ? { notSent: true } : {}) } } : {}) };
      const rowTotals = q.rowTotals === 'true' && !q.cursor ? { rowTotals: await rowTotalsOf(store, organization.id, withDocuments ? listFilter : null, entries, today, documentState === 'unpaid' || documentState === 'overdue') } : {};

      if (q.count === 'only') {
        const counts = withDocuments ? await store.issuing.counts(organization.id, documentFilter, { today, notSent, withNotSent: false }) : null;
        return c.json({ items: [], nextCursor: null, count: cappedCount((counts ? (documentState ? counts[documentState] : counts.all) : 0) + entries.length), ...totals, ...rowTotals }, 200);
      }

      const at = q.cursor ? decodeCursor(q.cursor) : { document: null, entry: null };
      const documents = !withDocuments ? { items: [] } : await store.issuing.list(organization.id, { ...listFilter, sort: 'date_desc' }, { limit: q.limit + 1, cursor: at.document });
      const after = at.entry ? entries.filter((row) => compareRows(row, at.entry!) > 0) : entries;
      const { kept, more } = merge(documents.items, after.slice(0, q.limit + 1), q.limit);

      const pageDocuments = kept.flatMap((k) => (k.document ? [k.document] : []));
      const items = await withOpenInquiries(
        c, store, organization.id,
        await issuedListItems(store, c, organization, pageDocuments, { customerId: q.customerId, flow: q.include === 'flow', billing: true }),
        (d) => ({ type: 'issued_document', id: d.id }),
      );
      // A question about income is about the money received (ADR-747): an Owed has none.
      const entryRows = await withOpenInquiries(
        c, store, organization.id,
        kept.flatMap((k) => (k.entry ? [{ kind: k.entry.kind, ...serialize(k.entry, full, writtenOff.get(k.entry.id)) }] : [])),
        (e) => (e.source === 'received' ? { type: 'income_entry', id: e.id } : null),
      );
      const entryOf = new Map(entryRows.map(({ kind, ...e }) => [`${kind}:${e.id}`, e]));
      const itemOf = new Map(items.map((item) => [item.id, item]));
      const extras = full ? await documentExtras(store, organization, pageDocuments, writtenOff) : null;
      const lastDocument = pageDocuments[pageDocuments.length - 1];
      const lastEntry = [...kept].reverse().find((k) => k.entry)?.entry;
      const next: Cursor = {
        document: lastDocument ? { createdAt: lastDocument.issuedAt, id: lastDocument.id, key: lastDocument.documentDate } : at.document,
        entry: lastEntry ? { date: lastEntry.date, kind: lastEntry.kind, id: lastEntry.id } : at.entry,
      };
      return c.json(
        {
          items: kept.map((k) => (k.document ? { source: 'document' as const, document: itemOf.get(k.document.id)!, ...extras?.get(k.document.id) } : entryOf.get(`${k.entry!.kind}:${k.entry!.id}`)!)),
          nextCursor: more ? encodeCursor(next) : null,
          ...totals,
          ...rowTotals,
        },
        200,
      );
    },
  );

  return app;
}

type Kept = { document: IssuedDocumentRecord; entry?: undefined } | { entry: IncomeRow; document?: undefined };

/** Both sources are newest first: the later day goes first, and on one day the documents do. */
function merge(documents: readonly IssuedDocumentRecord[], entries: readonly IncomeRow[], limit: number): { kept: Kept[]; more: boolean } {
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

type Query = z.infer<typeof QuerySchema>;

/** Which documents the list keeps: those that stand for an amount, and with `list=full` the notes to invoice and the written-off bills. */
function keptDocuments(q: Pick<Query, 'state' | 'docType' | 'notSent'>, full: boolean, writtenOffOwed: readonly string[]): Pick<IssuedDocumentFilter, 'billing' | 'notesToInvoice' | 'onOwed'> {
  if (!full) return { billing: true };
  if (q.state === 'to-issue') return { notesToInvoice: 'only' };
  if (q.state === 'written-off') return { billing: true, onOwed: { ids: writtenOffOwed, mode: 'only' } };
  // A written-off invoice still reads open (its document never changes), so it is taken out of the money to collect here.
  const collectable = (q.state === 'unpaid' || q.state === 'overdue') && writtenOffOwed.length > 0 ? { onOwed: { ids: writtenOffOwed, mode: 'without' as const } } : {};
  if (q.docType && LISTED_BY_TYPE.has(q.docType)) return collectable;
  return { billing: true, ...(q.state || q.notSent ? {} : { notesToInvoice: 'with' as const }), ...collectable };
}

/** What `list=full` says of each document on the page: its credit notes, its written-off amount, whether a note waits for its invoice. */
async function documentExtras(store: LedgerStore, organization: Organization, documents: readonly IssuedDocumentRecord[], writtenOff: ReadonlyMap<string, ReceivableRecord>) {
  if (documents.length === 0) return new Map<string, never>();
  const linked = await store.issuing.linkedDocuments(organization.id, { receivableIds: [], paymentIds: [], documentIds: documents.map((d) => d.id) });
  const notes = new Set(documents.filter((d) => d.docType === 'DELIVERY_NOTE').map((d) => d.id));
  const noteInvoices = linked.filter((d) => d.originalId !== null && notes.has(d.originalId));
  const ids = noteInvoices.map((d) => d.id);
  const [credits, cancelled, marked] = await Promise.all([
    ids.length ? store.issuing.linkedDocuments(organization.id, { receivableIds: [], paymentIds: [], documentIds: ids }) : [],
    store.issuing.cancellationsOf(organization.id, [...ids, ...notes]),
    store.issuing.noteMarksOf(organization.id, [...notes]),
  ]);
  const creditsOn = (rows: typeof linked, id: string) => rows.filter((d) => d.docType === 'CREDIT_NOTE' && d.originalId === id);
  return new Map(
    documents.map((d) => {
      const currency = d.currency as Currency;
      const creditNotes = creditsOn(linked, d.id)
        .sort((a, b) => (a.documentDate !== b.documentDate ? (a.documentDate < b.documentDate ? -1 : 1) : a.number - b.number))
        .map((n) => ({ id: n.id, number: n.number, displayNumber: documentNumberLabel(n.docType, n.number), documentDate: n.documentDate, amount: formatMoney({ minor: n.grossMinor, currency }) }));
      const owed = d.docType === 'TAX_INVOICE' || d.docType === 'PAYMENT_REQUEST' ? writtenOff.get(d.receivableId ?? d.shareReceivableId ?? '') : undefined;
      const invoices = noteInvoices.filter((i) => i.originalId === d.id);
      const invoiced = invoices.some((i) => isLiveNoteInvoice({ docType: i.docType, grossMinor: i.grossMinor, creditedMinor: creditsOn(credits, i.id).reduce((sum, n) => sum + n.grossMinor, 0n), cancelled: cancelled.has(i.id) }));
      return [
        d.id,
        {
          ...(creditNotes.length > 0 ? { creditNotes } : {}),
          ...(owed ? { writtenOff: serializeWrittenOff(owed) } : {}),
          ...(notes.has(d.id) ? { toInvoice: !cancelled.has(d.id) && !invoiced && !marked.has(d.id) } : {}),
          ...(marked.has(d.id) ? { notForInvoice: true } : {}),
        },
      ] as const;
    }),
  );
}

async function rowTotalsOf(store: LedgerStore, organizationId: string, documents: IssuedDocumentFilter | null, entries: readonly IncomeRow[], today: string, leftOnly: boolean) {
  const figures = documents ? await documentFigures(store, organizationId, { ...documents, sort: 'date_desc' }, { today, leftOnly }) : [];
  return sumByCurrency([...figures, ...entryFigures(entries, leftOnly)]).map((t) => ({ currency: t.currency as Currency, amount: formatMoney({ minor: t.minor, currency: t.currency as Currency }) }));
}

function serializeWrittenOff(r: ReceivableRecord) {
  return { receivableId: r.id, amount: formatMoney({ minor: r.writtenOffMinor ?? 0n, currency: r.currency as Currency }), on: r.writtenOffOn ?? null, reason: r.writeOffReason ?? null };
}

function serializeTotals(t: IncomeTotals) {
  const money = (minor: bigint) => formatMoney({ minor, currency: t.currency as Currency });
  return { currency: t.currency as Currency, toCollect: money(t.toCollectMinor), late: money(t.lateMinor), collected: money(t.collectedMinor) };
}

function serialize(row: IncomeRow, full: boolean, owed: ReceivableRecord | undefined) {
  const money = (minor: bigint) => formatMoney({ minor, currency: row.currency as Currency });
  return {
    source: row.source, id: row.id, number: row.number, title: row.title, customerId: row.customerId, client: row.customerName,
    date: row.date, dueDate: row.dueDate, overdue: row.overdue, amount: money(row.amountMinor), left: money(row.leftMinor),
    currency: row.currency as Currency, state: row.state, mark: row.mark,
    ...(full && row.external ? { external: row.external } : {}),
    ...(full && row.state === 'WRITTEN_OFF' && owed ? { writtenOff: serializeWrittenOff(owed) } : {}),
  };
}

/** Where each source continues. */
interface Cursor {
  document: PageCursor | null;
  entry: IncomeRowKey | null;
}

const CursorSchema = z.object({
  d: z.object({ t: z.number().int().min(0).max(8_640_000_000_000_000), id: z.string().uuid(), k: IsoDateSchema }).nullable(),
  e: z.object({ date: IsoDateSchema, source: z.enum(['owed', 'received', 'written_off']), id: z.string().uuid() }).nullable(),
});

function encodeCursor({ document, entry }: Cursor): string {
  const d = document ? { t: document.createdAt.getTime(), id: document.id, k: document.key } : null;
  return Buffer.from(JSON.stringify({ d, e: entry ? { date: entry.date, source: entry.kind, id: entry.id } : null }), 'utf8').toString('base64url');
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
  return { document: d ? { createdAt: new Date(d.t), id: d.id, key: d.k } : null, entry: e ? { date: e.date, kind: e.source, id: e.id } : null };
}
