import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { assertIsoDate, validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { daysBetween } from '../dates.js';
import { formatMoney, type Currency } from '../money.js';
import { listAll } from '../repositories/list-all.js';
import type { ExpenseCursor, LedgerStore } from '../repositories/ports.js';
import { AmountSchema, CurrencySchema, ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { compareVatRows, pageVatRows, periodClosed, vatBlocks } from '../summaries/vat-summary.js';
import { vatSourcesOf } from '../summaries/vat-load.js';
import { booksBalanceOf } from '../summaries/books-balance-load.js';
import { isBusinessProfile } from '../personal-profile.js';
import { ApiError } from '../errors.js';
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
    kind: z.enum(['receivable', 'credit', 'bill', 'expense', 'document']).openapi({ description: '`credit` (MUT-1199): a receivable credit note issued in the period, with negative net, vat and gross. Additive since 1.295.0-mut1199. `document` (MUT-1278): a tax invoice or tax invoice/receipt that no Owed stands behind (money received with no client), on its document date with its own figures; `id` is the issued document\'s and `title` its printed name and number. Additive since 1.445.0-mut1278.' }),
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

/** MUT-2071: a business client's balances as the books read them, per currency (the desk's band). */
const BooksBalanceBlockSchema = z
  .object({
    currency: CurrencySchema,
    receivables: AmountSchema.openapi({ description: 'What is left on the Owed a tax invoice or tax invoice/receipt bills (after payments, credits and write-offs), dated through `to`. An amount billed only by a transaction invoice is never here.' }),
    billedWithoutTaxInvoice: AmountSchema.openapi({ description: 'What is left on live transaction invoices that are unpaid or partly paid, dated through `to`: their gross less what their tax invoice/receipts and receipts cover (MUT-662). Leaves once a tax invoice/receipt covers it.' }),
    payables: AmountSchema.openapi({ description: 'What is left on open bills issued through `to`.' }),
    outputVat: AmountSchema.openapi({ description: 'The period\'s VAT on sales, as GET /v1/summaries/vat.' }),
    inputVat: AmountSchema.openapi({ description: 'The period\'s VAT on purchases, as GET /v1/summaries/vat.' }),
    inputVatWithTaxInvoice: AmountSchema.openapi({ description: 'The part of inputVat with a tax invoice filed (MUT-2029), as GET /v1/summaries/vat.' }),
  })
  .openapi('BooksBalanceBlock');

const BooksBalanceSchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    vatExempt: z.boolean().openapi({ description: 'The profile is an exempt dealer (issuer details): its VAT lines are not shown.' }),
    currencies: z.array(BooksBalanceBlockSchema).openapi({ description: 'One block per currency with a figure that is not zero, by code; never summed across currencies (ADR-004).' }),
  })
  .openapi('BooksBalance');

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

  const sources = (organizationId: string, from: string, to: string) => vatSourcesOf(store, organizationId, from, to);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/vat',
      tags: ['Summaries'],
      summary: 'VAT for your accountant: on sales, on purchases and the difference, per currency (MUT-313)',
      description:
        'Invoice basis (D9). On sales (MUT-2076): the VAT of an Owed counts on its tax event, the date of the tax invoice (or of a receipt, when the payment came first), never from a transaction invoice; an Owed with no document counts on its posting date; a tax invoice or tax invoice/receipt that no Owed stands behind (MUT-1278, money received with no client) counts on its own date; less the VAT of receivable credit notes issued (effective) in the period (MUT-1199). On purchases: the VAT of bills by issue date plus approved expenses that no bill payment posted, so a paid bill counts once. Bills and expenses with no VAT recorded are counted apart (`unrecordedCount`). Deleted, reversed, waiting and rejected items are left out. One block per currency, never summed. A summary for the accountant, not a return.',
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
      description: 'Newest first, keyset-paged. `side` output lists the tax events of the Owed (a part-paid Owed may have two), the tax documents no Owed stands behind (`kind` document, MUT-1278) and, as their own rows with negative net, vat and gross, the credit notes issued in the period (MUT-1199); input lists bills and expenses with VAT recorded, unrecorded lists those without. Their VAT adds up to the summary\'s figure for the side.',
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

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/books',
      tags: ['Summaries'],
      summary: 'A business profile\'s balances as the books read them, per currency (MUT-2071)',
      description:
        'MUT-2071 (Basel 2026-12-15, option A): Receivables follow the books, from the tax invoice onward; money billed only with a transaction invoice is `billedWithoutTaxInvoice`, never a receivable. Balances are the ledger as it stands now for entries dated through `to`; the VAT lines are the period `from`–`to` of GET /v1/summaries/vat. One block per currency, never summed. Read-only; an accountant reads it under the grant (the desk band). Business profiles only: 409 CONFLICT, details.reason NOT_A_BUSINESS. Since 1.444.0-mut2071.',
      security: PERSON,
      middleware: [requireScope('summaries:read'), requireScope('bills:read')] as const,
      request: { query: VatQuerySchema },
      responses: { 200: { description: 'The balances', content: { 'application/json': { schema: BooksBalanceSchema } } }, 409: errors('Not a business profile'), 422: errors('Invalid period') },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      if (!isBusinessProfile(organization)) throw new ApiError('CONFLICT', 'Books balances are for business profiles', { reason: 'NOT_A_BUSINESS' });
      const { from, to } = period(c.req.valid('query'));
      const [blocks, issuer] = await Promise.all([booksBalanceOf(store, organization.id, from, to), store.issuing.getIssuer(organization.id)]);
      const money = (currency: string, minor: bigint) => formatMoney({ currency: currency as Currency, minor });
      return c.json(
        {
          from,
          to,
          vatExempt: issuer?.dealerType === 'EXEMPT',
          currencies: blocks.map((b) => ({
            currency: b.currency as z.infer<typeof CurrencySchema>,
            receivables: money(b.currency, b.receivablesMinor),
            billedWithoutTaxInvoice: money(b.currency, b.billedWithoutTaxInvoiceMinor),
            payables: money(b.currency, b.payablesMinor),
            outputVat: money(b.currency, b.outputVatMinor),
            inputVat: money(b.currency, b.inputVatMinor),
            inputVatWithTaxInvoice: money(b.currency, b.inputVatWithTaxInvoiceMinor),
          })),
        },
        200,
      );
    },
  );

  return app;
}
