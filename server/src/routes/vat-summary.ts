import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { isTaxInvoiceKind } from '../expenses/backing.js';
import { assertIsoDate, validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { COUNTED } from '../expenses/approval.js';
import { daysBetween } from '../dates.js';
import { formatMoney, type Currency } from '../money.js';
import { listAll } from '../repositories/list-all.js';
import type { BillCursor, ExpenseCursor, LedgerStore, PageCursor } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { compareVatRows, pageVatRows, periodClosed, vatBlocks, vatRowsOf, type VatRow, type VatSources } from '../summaries/vat-summary.js';
import { PERSON } from './security.js';

/**
 * MUT-313 (firm-books §7, D9, D11; ADR-099 amendment "VAT summary"): the VAT summary for the accountant, per currency and
 * period, on the invoice basis, with the rows behind each figure.
 *
 *   GET /v1/summaries/vat       { outputVat, inputVat, difference, unrecordedCount } per currency, whether the period is closed
 *   GET /v1/summaries/vat/rows  the rows behind a side (output, input, unrecorded) in one currency, newest first, paged
 *
 * Read only, and reads through the stores' own guarded reads (an accountant sees the receipted expenses they always see).
 * Labelled for the accountant: nothing here is a return or a filing (compliance copy guard, brief §14).
 */

/** A yearly VAT period is the longest the summary spans. */
const MAX_SPAN_DAYS = 366;

const VatQuerySchema = z.object({
  from: IsoDateSchema.openapi({ param: { description: 'First day of the period, inclusive' } }),
  to: IsoDateSchema.openapi({ param: { description: 'Last day of the period, inclusive; at most 366 days after from' } }),
});
const VatRowsQuerySchema = VatQuerySchema.extend({
  currency: CurrencySchema,
  side: z.enum(['output', 'input', 'unrecorded']),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().max(200).optional(),
});

const VatBlockSchema = z
  .object({
    currency: CurrencySchema,
    outputVat: AmountSchema.openapi({ description: 'VAT on sales: the VAT of the receivables posted in the period, less the VAT of the receivable credit notes issued in it (MUT-1199)' }),
    inputVat: AmountSchema.openapi({ description: 'VAT on purchases: bills by issue date plus approved expenses that no bill payment posted' }),
    inputVatWithTaxInvoice: AmountSchema.openapi({ description: 'MUT-2029: the part of inputVat on bills and expenses with a tax invoice (or tax invoice/receipt) filed to them, the VAT a business may deduct. Since 1.442.0-mut2029.' }),
    inputVatWithoutTaxInvoice: AmountSchema.openapi({ description: 'MUT-2029: the rest of inputVat (no tax invoice filed); with inputVatWithTaxInvoice it adds up to inputVat. Which VAT is claimed stays the accountant\'s call. Since 1.442.0-mut2029.' }),
    difference: AmountSchema.openapi({ description: 'outputVat minus inputVat; negative when purchases carry more VAT than sales' }),
    unrecordedCount: z.number().int().nonnegative().openapi({ description: 'Bills and expenses counted in the period that have no VAT recorded' }),
  })
  .openapi('VatSummaryBlock');

const VatSummarySchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    closed: z.boolean().openapi({ description: 'Every month of the period is closed; otherwise it may still change (D11: never "final")' }),
    waitingApprovalCount: z.number().int().nonnegative().openapi({ description: 'Expenses waiting for approval in the period; not counted in any figure' }),
    currencies: z.array(VatBlockSchema).openapi({ description: 'One block per currency with a row in the period, by code; never summed across currencies' }),
  })
  .openapi('VatSummary');

const VatRowSchema = z
  .object({
    kind: z.enum(['receivable', 'credit', 'bill', 'expense']).openapi({ description: '`credit` (MUT-1199): a receivable credit note issued in the period, with negative net, vat and gross. Additive since 1.295.0-mut1199.' }),
    id: z.string().uuid(),
    date: IsoDateSchema,
    currency: CurrencySchema,
    net: AmountSchema.nullable(),
    vat: AmountSchema.nullable(),
    gross: AmountSchema.openapi({ description: 'The full amount of the item, VAT included' }),
    title: z.string().nullable(),
    vendor: z.string().nullable(),
    customerId: z.string().uuid().nullable(),
    projectId: z.string().uuid().nullable(),
    taxInvoice: z.boolean().openapi({ description: 'MUT-2029: an input row whose bill or expense has a tax invoice filed to it; false on every other row. Since 1.442.0-mut2029.' }),
  })
  .openapi('VatSummaryRow');

const VatRowsSchema = z.object({ items: z.array(VatRowSchema), nextCursor: z.string().nullable() }).openapi('VatSummaryRows');

const errors = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function vatSummaryRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function period(query: { from: string; to: string }) {
    const from = assertIsoDate(query.from, 'from');
    const to = assertIsoDate(query.to, 'to');
    if (from > to) throw validationError('END_BEFORE_START', '`to` is before `from`', { field: 'to' });
    if (daysBetween(from, to) >= MAX_SPAN_DAYS) throw validationError('RANGE_TOO_LONG', 'A VAT summary spans at most a year', { field: 'to' });
    return { from, to };
  }

  /** The period's rows on the invoice basis; the stores' filters keep deleted, PENDING and REJECTED rows out. */
  async function sources(organizationId: string, from: string, to: string): Promise<{ rows: VatRow[]; sources: VatSources }> {
    const [receivables, credits, bills, expenses] = await Promise.all([
      listAll((cursor: PageCursor | null) => store.receivables.list(organizationId, { postedFrom: from, postedTo: to }, { limit: 200, cursor })),
      store.receivables.creditsIn(organizationId, from, to),
      listAll((cursor: BillCursor | null) => store.bills.list(organizationId, { issuedFrom: from, issuedTo: to }, { limit: 200, cursor })),
      listAll((cursor: ExpenseCursor | null) => store.expenses.list(organizationId, { from, to, ...COUNTED }, { limit: 200, cursor })),
    ]);
    // MUT-2029: which bills and expenses carry a tax invoice, one read for the period.
    const kinds = await store.expenseReceipts.kindsOf(organizationId, { expenseIds: expenses.map((e) => e.id), billIds: bills.map((b) => b.id) });
    const taxInvoiceIds = new Set(kinds.filter((k) => isTaxInvoiceKind(k.kind)).flatMap((k) => [k.expenseId, k.billId].filter((id): id is string => id !== null)));
    const all: VatSources = { receivables, credits, bills, expenses, taxInvoiceIds };
    return { rows: vatRowsOf(all), sources: all };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/vat',
      tags: ['Summaries'],
      summary: 'VAT for your accountant: on sales, on purchases and the difference, per currency (MUT-313)',
      description:
        'Invoice basis (D9). On sales: the VAT of receivables posted in the period, less the VAT of receivable credit notes issued (effective) in the period (MUT-1199). On purchases: the VAT of bills by issue date plus approved expenses that no bill payment posted, so a paid bill counts once. Bills and expenses with no VAT recorded are counted apart (`unrecordedCount`). Deleted, reversed, waiting and rejected items are left out. One block per currency, never summed. A summary for the accountant, not a return.',
      security: PERSON,
      middleware: [requireScope('summaries:read'), requireScope('bills:read')] as const,
      request: { query: VatQuerySchema },
      responses: { 200: { description: 'The summary', content: { 'application/json': { schema: VatSummarySchema } } }, 422: errors('Invalid period') },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const { from, to } = period(c.req.valid('query'));
      const { rows } = await sources(organization.id, from, to);
      const waiting = await listAll((cursor: ExpenseCursor | null) => store.expenses.list(organization.id, { from, to, approval: 'PENDING' }, { limit: 200, cursor }));
      return c.json(
        {
          from,
          to,
          closed: periodClosed(organization.closedThroughMonth, to),
          waitingApprovalCount: waiting.length,
          currencies: vatBlocks(rows).map((b) => ({
            currency: b.currency as z.infer<typeof CurrencySchema>,
            outputVat: formatMoney({ currency: b.currency as Currency, minor: b.outputVatMinor }),
            inputVat: formatMoney({ currency: b.currency as Currency, minor: b.inputVatMinor }),
            inputVatWithTaxInvoice: formatMoney({ currency: b.currency as Currency, minor: b.inputVatWithTaxInvoiceMinor }),
            inputVatWithoutTaxInvoice: formatMoney({ currency: b.currency as Currency, minor: b.inputVatWithoutTaxInvoiceMinor }),
            difference: formatMoney({ currency: b.currency as Currency, minor: b.differenceMinor }),
            unrecordedCount: b.unrecordedCount,
          })),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/vat/rows',
      tags: ['Summaries'],
      summary: 'The rows behind one side of the VAT summary, in one currency (MUT-313)',
      description: 'Newest first, keyset-paged. `side` output lists receivables and, as their own rows with negative net, vat and gross, the credit notes issued in the period (MUT-1199); input lists bills and expenses with VAT recorded, unrecorded lists those without. Their VAT adds up to the summary\'s figure for the side.',
      security: PERSON,
      middleware: [requireScope('summaries:read'), requireScope('bills:read')] as const,
      request: { query: VatRowsQuerySchema },
      responses: { 200: { description: 'The rows', content: { 'application/json': { schema: VatRowsSchema } } }, 422: errors('Invalid period') },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const { from, to } = period(q);
      const { rows } = await sources(organization.id, from, to);
      const wanted = rows.filter((r) => r.currency === q.currency && r.side === q.side).sort(compareVatRows);
      const page = pageVatRows(wanted, q.cursor, q.limit);
      return c.json(
        {
          items: page.items.map((r) => ({
            kind: r.kind,
            id: r.id,
            date: r.date,
            currency: r.currency as z.infer<typeof CurrencySchema>,
            net: r.netMinor === null ? null : formatMoney({ currency: r.currency as Currency, minor: r.netMinor }),
            vat: r.vatMinor === null ? null : formatMoney({ currency: r.currency as Currency, minor: r.vatMinor }),
            gross: formatMoney({ currency: r.currency as Currency, minor: r.grossMinor }),
            title: r.title,
            vendor: r.vendor,
            customerId: r.customerId,
            projectId: r.projectId,
            taxInvoice: r.taxInvoice,
          })),
          nextCursor: page.nextCursor,
        },
        200,
      );
    },
  );

  return app;
}
