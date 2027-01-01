import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { parseAmount, validationError } from '../agreements/compose.js';
import { requireScope, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { idempotent } from '../idempotency.js';
import { billsRequestShare, owedOf } from '../issuing/receipt-invoice.js';
import { freeMinor, onInvoiceMark, receiptOf, samePaymentOf, withCreditNotes, type SamePayment } from '../issuing/recorded-money.js';
import { formatMoney, type Currency } from '../money.js';
import type { IssuedDocumentRecord, JsonObject, LedgerStore, LinkedDocumentRow, Organization, PageRequest, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { LockConflict } from '../repositories/memory.js';
import { IssuedDocumentIdParamSchema, IssuedDocumentSchema, PaymentOnInvoiceParamSchema, PutPaymentOnInvoiceSchema, RecordedMoneyQuerySchema, RecordedMoneySchema } from '../schemas.js';
import type { IssuingAccess } from './issuing.js';
import { documentsWithState } from './issued-list-items.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse } from './shared.js';

const PERSON_OR_MALAFAT = [{ session: [] }, { deviceSession: [] }, { delegated: [] }];
/** What the question lists, how many free payments are looked at together for it, and a page of them. */
const SHOWN = 5;
const LOOKED_AT = 100;
const PAGE = 200;
const SINCE = 'Since 1.692.0-mut2829.';

type Audit = (c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata?: JsonObject) => Promise<unknown>;

const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

/**
 * MUT-2829 (ADR-828): money for an invoice that is still owed is counted once. What to ask before a receipt or a tax
 * invoice receipt is issued, and "Same payment" for a payment that has its receipt, with its Undo.
 */
export function registerRecordedMoneyRoutes(app: OpenAPIHono<AppEnv>, store: LedgerStore, issuingProfile: (c: Context<AppEnv>, access: IssuingAccess) => Promise<Organization>, audit: Audit): void {
  /** A tax invoice of this profile with the Owed its money lands on; 404 for anything else. */
  async function invoiceOf(organizationId: string, documentId: string): Promise<{ invoice: IssuedDocumentRecord & { customerId: string }; owed: ReceivableRecord }> {
    const invoice = await store.issuing.getById(organizationId, documentId);
    const owedId = invoice?.docType === 'TAX_INVOICE' ? owedOf(invoice) : null;
    const owed = owedId ? (await store.receivables.getByIds(organizationId, [owedId]))[0] : undefined;
    if (!invoice?.customerId || !owed || owed.deletedAt) throw new ApiError('NOT_FOUND', 'No such tax invoice');
    return { invoice: { ...invoice, customerId: invoice.customerId }, owed };
  }

  /** MUT-2194: a credit note gave a request's invoice back in full, so its money goes to the request, not to it. */
  async function takesMoney(organizationId: string, invoice: IssuedDocumentRecord, owed: ReceivableRecord): Promise<boolean> {
    if (owed.status !== 'OPEN') return false;
    if (!billsRequestShare(invoice)) return true;
    const linked = await store.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [], documentIds: [invoice.id] });
    return linked.reduce((sum, d) => sum + (d.docType === 'CREDIT_NOTE' && d.originalId === invoice.id ? d.grossMinor : 0n), 0n) < invoice.grossMinor;
  }

  /** Every posted payment of the client's with free money: lists are oldest first, and the one being asked about is the newest. */
  async function allFree(organizationId: string, customerId: string, currency: string, allocationState: 'unallocated' | 'partial'): Promise<PaymentRecord[]> {
    const out: PaymentRecord[] = [];
    let cursor: PageRequest['cursor'] = null;
    do {
      const page = await store.payments.list(organizationId, { customerId, currency, allocationState, status: 'POSTED' }, { limit: PAGE, cursor });
      out.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return out;
  }

  async function freePayments(organizationId: string, customerId: string, currency: string, amountMinor: bigint | null, invoiceId: string | null, owedMinor: bigint | null) {
    const equal = (p: PaymentRecord) => amountMinor !== null && (p.amountMinor === amountMinor || freeMinor(p) === amountMinor);
    const free = (await Promise.all((['unallocated', 'partial'] as const).map((state) => allFree(organizationId, customerId, currency, state)))).flat()
      .sort((a, b) => Number(equal(b)) - Number(equal(a)) || b.receivedOn.localeCompare(a.receivedOn) || b.id.localeCompare(a.id));
    const found: Array<{ payment: PaymentRecord; samePayment: SamePayment; receipt: LinkedDocumentRow | null }> = [];
    // A receipt with its own tax invoice stays unapplied for good, so a busy client has many: looked at a batch at a time until five can be asked about.
    for (let from = 0; from < free.length && found.length < SHOWN; from += LOOKED_AT) {
      const batch = free.slice(from, from + LOOKED_AT);
      const ids = batch.map((p) => p.id);
      const [external, documents] = await Promise.all([store.issuing.liveExternal(organizationId, 'RECEIVED', ids), withCreditNotes((links) => store.issuing.linkedDocuments(organizationId, links), ids)]);
      const elsewhere = new Set(external.map((x) => x.entryId));
      for (const payment of batch) {
        const samePayment = elsewhere.has(payment.id) ? null : samePaymentOf(payment, documents, invoiceId);
        // Its receipt is for the whole payment, so it can't be issued on an invoice that owes less; with no invoice named there is none to put it on.
        if (!samePayment || (samePayment === 'PUT_ON_INVOICE' ? owedMinor === null : owedMinor !== null && payment.amountMinor > owedMinor)) continue;
        found.push({ payment, samePayment, receipt: receiptOf(payment.id, documents) });
      }
    }
    return found.slice(0, SHOWN);
  }

  async function owedInvoices(organizationId: string, customerId: string, currency: string, amountMinor: bigint | null) {
    const left = (r: { grossMinor: bigint; paidMinor: bigint; creditedMinor: bigint }) => r.grossMinor - r.paidMinor - r.creditedMinor;
    const rows = (await store.issuing.dueInputs(organizationId)).receivables
      .filter((r) => r.taxInvoiceId && !r.deleted && r.customerId === customerId && r.currency === currency && (r.writtenOffMinor ?? 0n) === 0n && left(r) > 0n && left(r) >= (amountMinor ?? 0n))
      .sort((a, b) => Number(left(b) === amountMinor) - Number(left(a) === amountMinor) || a.postingDate.localeCompare(b.postingDate))
      .slice(0, SHOWN);
    return Promise.all(rows.map(async (r) => ({ invoice: (await store.issuing.getById(organizationId, r.taxInvoiceId!))!, dueDate: r.dueDate, outstandingMinor: left(r) })));
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/recorded-money',
      tags: ['Issuing'],
      summary: 'What to ask before a receipt or a tax invoice receipt is issued (MUT-2829)',
      description: `The client's recorded payments the document may be for, and the owed tax invoices it may pay: same client and currency, at most five of each, equal amounts first. A question for the person, never a refusal: issuing without asking works as before. ${SINCE}`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read'), requireScope('payments:read')] as const,
      request: { query: RecordedMoneyQuerySchema },
      responses: { 200: json('What to ask', RecordedMoneySchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'read');
      const q = c.req.valid('query');
      if (!q.documentId && !(q.customerId && q.currency)) throw validationError('DOCUMENT_OR_CUSTOMER_REQUIRED', 'Name documentId, or customerId and currency');
      const named = q.documentId ? await invoiceOf(organization.id, q.documentId) : null;
      const customerId = named?.invoice.customerId ?? q.customerId!;
      const currency = (named?.invoice.currency ?? q.currency!) as Currency;
      if (!named && !(await store.customers.getById(organization.id, customerId))) throw new ApiError('NOT_FOUND', 'Not found');
      const amountMinor = q.amount ? parseAmount(q.amount, currency) : null;
      const money = (minor: bigint) => formatMoney({ minor, currency });
      const owedMinor = named ? named.owed.grossMinor - named.owed.paidMinor - named.owed.creditedMinor - (named.owed.writtenOffMinor ?? 0n) : null;
      const asks = !named || (await takesMoney(organization.id, named.invoice, named.owed));
      const [payments, invoices, marked] = await Promise.all([
        asks ? freePayments(organization.id, customerId, currency, amountMinor, named?.invoice.id ?? null, owedMinor) : [],
        named ? [] : owedInvoices(organization.id, customerId, currency, amountMinor),
        named ? store.payments.allocationsByRequestKey(organization.id, onInvoiceMark(named.invoice.id)) : [],
      ]);
      const onInvoice = await Promise.all(marked.filter((a) => !a.releasedAt).map(async (a) => ({ row: a, payment: await store.payments.getById(organization.id, a.paymentId) })));
      return c.json(
        {
          payments: payments.map(({ payment: p, samePayment, receipt }) => ({
            id: p.id,
            version: p.version,
            number: p.number,
            amount: money(p.amountMinor),
            unapplied: money(freeMinor(p)),
            currency,
            receivedOn: p.receivedOn,
            method: p.method,
            receipt: receipt ? { documentId: receipt.id, number: receipt.number } : null,
            samePayment,
          })),
          invoices: invoices.map(({ invoice, dueDate, outstandingMinor }) => ({ documentId: invoice.id, number: invoice.number, documentDate: invoice.documentDate, dueDate, outstanding: money(outstandingMinor), currency })),
          onInvoice: onInvoice.flatMap(({ row, payment }) => (payment?.status === 'POSTED' ? [{ paymentId: payment.id, number: payment.number, amount: money(row.amountMinor), currency, receivedOn: payment.receivedOn }] : [])),
        },
        200,
      );
    },
  );

  const changed = () => new ApiError('CONFLICT', 'The payment or the invoice changed; re-read and retry', { reason: 'VERSION_MISMATCH' });
  const unlocked = async <T>(write: Promise<T>): Promise<T> => {
    try {
      return await write;
    } catch (err) {
      if (err instanceof LockConflict) throw changed();
      throw err;
    }
  };

  const asItReads = async (c: Context<AppEnv>, organization: Organization, documentId: string) =>
    (await documentsWithState(store, c, organization, [(await store.issuing.getById(organization.id, documentId))!]))[0]!;

  async function written(c: Context<AppEnv>, organization: Organization, action: string, documentId: string, payment: PaymentRecord, receivable: ReceivableRecord, amountMinor: bigint) {
    await audit(c, action, 'payment', payment.id, { documentId, receivableId: receivable.id, amount: formatMoney({ minor: amountMinor, currency: payment.currency as Currency }) });
    if (action === 'payment.applied' && receivable.status === 'SETTLED') await audit(c, 'receivable.settled', 'receivable', receivable.id, { paymentId: payment.id });
    return asItReads(c, organization, documentId);
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/recorded-payment',
      tags: ['Issuing'],
      summary: 'Put a payment that has its receipt on the tax invoice it was for (MUT-2829)',
      description: `"Same payment", when GET /v1/issuing/recorded-money says PUT_ON_INVOICE: the payment's free money pays the invoice, up to what it owes. Nothing is issued or recorded. 409 VERSION_MISMATCH when the payment changed since it was read; 422 PAYMENT_NOT_USABLE (it has no receipt yet, or a tax document stands on it) and INVOICE_NOT_OWED; 409 PERIOD_CLOSED when its receipt is dated in a month before the invoice's, so the VAT would move between their months, and one of those is closed. Owner or bookkeeper. ${SINCE}`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), idempotent(store, 'issued_document.put_payment', { takesOver: true })] as const,
      request: { headers: IdempotencyHeaderSchema, params: IssuedDocumentIdParamSchema, body: { required: true as const, content: { 'application/json': { schema: PutPaymentOnInvoiceSchema } } } },
      responses: { 200: json('The invoice as it reads now', IssuedDocumentSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const { paymentId, version } = c.req.valid('json');
      const { invoice, owed } = await invoiceOf(organization.id, c.req.valid('param').documentId);
      const notUsable = () => new ApiError('VALIDATION_FAILED', 'This payment can not be put on an invoice', { reason: 'PAYMENT_NOT_USABLE' });
      const notOwed = () => new ApiError('VALIDATION_FAILED', 'This invoice is not owed', { reason: 'INVOICE_NOT_OWED' });
      // Put there already, and the answer was lost: what it changed would refuse it now.
      const mine = (await store.payments.allocationsByRequestKey(organization.id, onInvoiceMark(invoice.id))).find((a) => a.paymentId === paymentId && !a.releasedAt);
      if (mine) return c.json(await asItReads(c, organization, invoice.id), 200);
      if (!(await takesMoney(organization.id, invoice, owed))) throw notOwed();
      if ((await store.issuing.liveExternal(organization.id, 'RECEIVED', [paymentId])).length > 0) throw notUsable();
      const result = await unlocked(store.issuing.putPaymentOnInvoice(organization.id, { documentId: invoice.id, receivableId: owed.id, paymentId, expectedVersion: version }, c.get('now')()));
      switch (result.kind) {
        case 'not_found':
          throw new ApiError('NOT_FOUND', 'No such payment');
        case 'stale':
          throw changed();
        case 'not_usable':
          throw notUsable();
        case 'not_owed':
          throw notOwed();
        case 'done':
          return c.json(await written(c, organization, 'payment.applied', invoice.id, result.payment, result.receivable, result.amountMinor), 200);
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issued-documents/{documentId}/recorded-payment/{paymentId}',
      tags: ['Issuing'],
      summary: 'Take a payment "Same payment" put on a tax invoice off it again (MUT-2829)',
      description: `Undo: the invoice owes that money again and the payment is free, with its receipt. Only what POST .../recorded-payment put there and nothing changed since (\`onInvoice\`); anything else is 404. Sent again it answers the same. 409 PERIOD_CLOSED as above. Owner or bookkeeper. ${SINCE}`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: PaymentOnInvoiceParamSchema },
      responses: { 200: json('The invoice as it reads now', IssuedDocumentSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await issuingProfile(c, 'issue');
      const { documentId, paymentId } = c.req.valid('param');
      const { invoice, owed } = await invoiceOf(organization.id, documentId);
      const result = await unlocked(store.issuing.takePaymentOffInvoice(organization.id, { documentId: invoice.id, receivableId: owed.id, paymentId }, c.get('now')()));
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Nothing to take off this invoice');
      return c.json(await (result.changed ? written(c, organization, 'payment.unapplied', invoice.id, result.payment, result.receivable, result.amountMinor) : asItReads(c, organization, invoice.id)), 200);
    },
  );
}
