import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { assertIsoDate, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { assertBusinessProfile, billDate, resolveBillVendor } from '../bills/compose.js';
import { ApiError } from '../errors.js';
import { parseExpenseAmount } from '../expenses/compose.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { formatMoney, SUPPORTED_CURRENCIES, type Currency } from '../money.js';
import type { AuditEventInput, CreateSupplierCreditResult, ExpenseReceiptRecord, JsonObject, LedgerStore, Organization, SupplierCreditApplicationRecord, SupplierCreditRefusal, SupplierCreditTarget, SupplierCreditView } from '../repositories/ports.js';
import {
  ApplySupplierCreditRequestSchema,
  CreateSupplierCreditRequestSchema,
  IfMatchHeaderSchema,
  ListSupplierCreditsQuerySchema,
  SupplierCreditApplicationParamSchema,
  SupplierCreditIdParamSchema,
  SupplierCreditPageSchema,
  SupplierCreditSchema,
  SupplierCreditSuggestionsSchema,
  SupplierCreditSuggestQuerySchema,
} from '../schemas.js';
import { serializeSupplierCredit } from '../serializers.js';
import { suggestTargets, windowStart, type CreditToPlace } from '../supplier-credits/suggest.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * /v1/supplier-credits — MUT-1800 (epic MUT-1402, ADR-529): a supplier's credit note made a credit, set against the bills
 * or expenses it corrects, or kept open on the supplier for a later bill. Nothing is ever applied without the person
 * (suggestions only). Session only, business profiles only, the bills' roles (owner, co-owner, bookkeeper write; a
 * submitter and the read-only roles read). Dark unless SUPPLIER_CREDITS (404 before authentication, app.ts).
 */
export const SUPPLIER_CREDIT_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/supplier-credits/suggest',
  'GET /v1/supplier-credits',
  'POST /v1/supplier-credits',
  'GET /v1/supplier-credits/:creditId',
  'POST /v1/supplier-credits/:creditId/applications',
  'POST /v1/supplier-credits/:creditId/keep',
  'POST /v1/supplier-credits/:creditId/applications/:applicationId/reverse',
]);

const SINCE = 'Since 1.401.0-mut1800; 404 while SUPPLIER_CREDITS is off.';
const CURSOR = /^(\d{4}-\d{2}-\d{2})_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const REFUSALS = 'Refusals are 409 CONFLICT with details.reason: AMOUNT_OVER_LEFT (details.left: the most that fits, the credit\'s left or the target\'s, whichever is smaller), CURRENCY_MISMATCH (no conversion), ALREADY_APPLIED (nothing left on the credit), TARGET_NOT_LIVE (deleted, or an expense not counted), VENDOR_MISMATCH (another supplier\'s), PERIOD_CLOSED (an expense\'s credit dated in a closed month lowers that month\'s spend; a bill\'s is allowed in any month).';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const ok = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const MESSAGES: Record<SupplierCreditRefusal, string> = {
  AMOUNT_OVER_LEFT: 'More than is left to apply',
  CURRENCY_MISMATCH: 'The bill or expense is in another currency',
  ALREADY_APPLIED: 'Nothing is left on this credit',
  TARGET_NOT_LIVE: 'No such bill or expense to set it against',
  VENDOR_MISMATCH: 'The bill or expense is another supplier\'s',
};

function refusal(reason: SupplierCreditRefusal, leftMinor: bigint | undefined, currency: string): ApiError {
  return new ApiError('CONFLICT', MESSAGES[reason], { reason, ...(leftMinor !== undefined ? { left: formatMoney({ minor: leftMinor, currency: currency as Currency }) } : {}) });
}

function targetOf(body: { billId?: string | undefined; expenseId?: string | undefined }, field: string): SupplierCreditTarget {
  if ((body.billId === undefined) === (body.expenseId === undefined)) throw validationError('TARGET_REQUIRED', 'Send billId or expenseId, one of the two', { field });
  return body.billId ? { kind: 'bill', id: body.billId } : { kind: 'expense', id: body.expenseId! };
}

function positive(text: string, currency: Currency, field: string): bigint {
  const minor = parseAmount(text, currency, field);
  if (minor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be greater than zero', { field });
  return minor;
}

function receiptRefused(result: Exclude<CreateSupplierCreditResult, { kind: 'created' } | { kind: 'refused' }>, receiptId: string): ApiError {
  if (result.kind === 'receipt_not_found') return new ApiError('NOT_FOUND', 'No such receipt', { field: 'receiptId' });
  if (result.kind === 'receipt_not_ready') return new ApiError('CONFLICT', 'This receipt is still uploading', { reason: 'RECEIPT_NOT_READY', receiptId });
  if (result.kind === 'receipt_not_credit_note') return new ApiError('CONFLICT', 'This receipt is not a credit note', { reason: 'RECEIPT_NOT_CREDIT_NOTE', receiptId });
  return new ApiError('CONFLICT', 'This credit note already made a credit', { reason: 'RECEIPT_HAS_CREDIT', receiptId, creditId: result.creditId });
}

/** What a credit note's reading says, as the fields a credit takes; absent fields stay null. */
function readFields(receipt: ExpenseReceiptRecord) {
  const s = receipt.suggested;
  const currency = s?.currency?.value && (SUPPORTED_CURRENCIES as readonly string[]).includes(s.currency.value) ? (s.currency.value as Currency) : null;
  const totalMinor = s?.totalMinor?.value ? BigInt(s.totalMinor.value) : null;
  return {
    vendor: s?.vendorName?.value ?? null,
    currency,
    amountMinor: totalMinor !== null && totalMinor < 0n ? -totalMinor : totalMinor,
    issueDate: s?.date?.value ?? null,
    reference: s?.documentNumber?.value ?? null,
    referencedNumber: s?.referencedNumber?.value ?? null,
  };
}

export function supplierCreditRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** The signed-in person on a business profile, and the profile's today. The switch is answered here too (defence in depth). */
  function businessAuth(c: Context<AppEnv>) {
    if (!c.get('supplierCredits')) throw new ApiError('NOT_FOUND', 'Not found');
    const { organization, user } = sessionAuth(c);
    assertBusinessProfile(organization);
    const now = c.get('now')();
    return { organization, user, now, today: todayFor(organization, now), requestId: c.get('requestId') as string | null };
  }

  function auditRow(organization: Organization, userId: string, requestId: string | null, action: string, creditId: string, metadata: JsonObject): AuditEventInput {
    return { organizationId: organization.id, actorType: 'USER', actorId: userId, action, entityType: 'supplier_credit', entityId: creditId, metadata, requestId };
  }

  const applicationMeta = (view: SupplierCreditView, a: SupplierCreditApplicationRecord): JsonObject => ({ applicationId: a.id, currency: view.credit.currency, ...(a.billId ? { billId: a.billId } : { expenseId: a.expenseId }) });

  async function mustGet(organizationId: string, id: string): Promise<SupplierCreditView> {
    const view = await store.supplierCredits.getById(organizationId, id);
    if (!view) throw new ApiError('NOT_FOUND', 'No such supplier credit');
    return view;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/supplier-credits/suggest',
      tags: ['Bills'],
      summary: 'Where a supplier credit probably belongs (never applied by itself)',
      description: `For a CREDIT_NOTE receipt (\`receiptId\`) or a credit kept open (\`creditId\`), one of the two: up to five bills or expenses, best first: the expense the credit note is already filed on; then the bill or expense whose number is the one the credit note names (digits only, same vendor when known); then the vendor's open bills, then its expenses, in the same currency, dated in the 180 days up to the credit, that still have at least the credit left, nearest amount first. The query's vendor, currency, amount, issueDate and referencedNumber override what was read (the person corrected it). 422 SOURCE_REQUIRED without exactly one of receiptId and creditId; 409 RECEIPT_NOT_CREDIT_NOTE. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { query: SupplierCreditSuggestQuerySchema },
      responses: { 200: ok('The suggestions', SupplierCreditSuggestionsSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, today } = businessAuth(c);
      const q = c.req.valid('query');
      if ((q.receiptId === undefined) === (q.creditId === undefined)) throw validationError('SOURCE_REQUIRED', 'Send receiptId or creditId, one of the two', { field: 'receiptId' });
      let base: { vendor: string | null; vendorId: string | null; currency: Currency | null; amountMinor: bigint | null; issueDate: string | null; reference: string | null; referencedNumber: string | null };
      let filedExpenseId: string | null = null;
      let creditId: string | null = null;
      let creditVersion: number | null = null;
      if (q.creditId) {
        const { credit } = await mustGet(organization.id, q.creditId);
        creditId = credit.id;
        creditVersion = credit.version;
        base = { vendor: credit.vendor, vendorId: credit.vendorId, currency: credit.currency as Currency, amountMinor: credit.amountMinor - credit.appliedMinor, issueDate: credit.issueDate, reference: credit.reference, referencedNumber: credit.referencedNumber };
      } else {
        const receipt = await store.expenseReceipts.getById(organization.id, q.receiptId!);
        if (!receipt || receipt.deletedAt) throw new ApiError('NOT_FOUND', 'No such receipt', { field: 'receiptId' });
        if (receipt.documentKind !== 'CREDIT_NOTE') throw new ApiError('CONFLICT', 'This receipt is not a credit note', { reason: 'RECEIPT_NOT_CREDIT_NOTE', receiptId: receipt.id });
        const made = await store.supplierCredits.findByReceipt(organization.id, receipt.id);
        creditId = made?.credit.id ?? null;
        filedExpenseId = receipt.expenseId;
        // MUT-1826: a credit note applied in part keeps its credit's own facts and what is left of it; the first read no longer applies.
        if (made) {
          const { credit } = made;
          creditVersion = credit.version;
          base = { vendor: credit.vendor, vendorId: credit.vendorId, currency: credit.currency as Currency, amountMinor: credit.amountMinor - credit.appliedMinor, issueDate: credit.issueDate, reference: credit.reference, referencedNumber: credit.referencedNumber };
        } else base = { ...readFields(receipt), vendorId: null };
      }
      const currency = q.currency ?? base.currency;
      const read = {
        vendor: q.vendor?.trim() || base.vendor,
        vendorId: q.vendor !== undefined ? null : base.vendorId,
        currency,
        amountMinor: q.amount !== undefined && currency ? parseAmount(q.amount, currency) : base.amountMinor,
        issueDate: q.issueDate ? assertIsoDate(q.issueDate, 'issueDate') : base.issueDate,
        reference: base.reference,
        referencedNumber: q.referencedNumber ?? base.referencedNumber,
      };
      const wire = { vendor: read.vendor, vendorId: read.vendorId, currency: read.currency, amount: read.amountMinor !== null && read.currency ? formatMoney({ minor: read.amountMinor, currency: read.currency }) : null, issueDate: read.issueDate, reference: read.reference, referencedNumber: read.referencedNumber };
      if (!read.currency) return c.json({ read: wire, creditId, creditVersion, suggestions: [] }, 200);
      const issueDate = read.issueDate ?? today;
      const place: CreditToPlace = { vendorId: read.vendorId, vendor: read.vendor, currency: read.currency, amountMinor: read.amountMinor ?? 0n, issueDate, referencedNumber: read.referencedNumber };
      const candidates = await store.supplierCredits.candidates(organization.id, { currency: read.currency, vendorId: read.vendorId, vendor: read.vendor, from: windowStart(issueDate), to: issueDate });
      // The expense it is filed on may be outside the window or the vendor: it is still the first suggestion.
      if (filedExpenseId && !candidates.expenses.some((e) => e.expense.id === filedExpenseId)) {
        const filed = await store.expenses.getById(organization.id, filedExpenseId);
        const credited = (await store.supplierCredits.ofExpense(organization.id, filedExpenseId)).reduce((sum, x) => sum + x.application.amountMinor, 0n);
        if (filed) candidates.expenses.push({ expense: filed, creditedMinor: credited, documentNumbers: [] });
      }
      const money = (minor: bigint) => formatMoney({ minor, currency: read.currency! });
      const suggestions = suggestTargets(place, candidates.bills, candidates.expenses, filedExpenseId).map((s) =>
        s.target.kind === 'bill'
          ? { target: { kind: 'bill' as const, id: s.target.bill.id }, matchedBy: s.matchedBy, left: money(s.leftMinor), vendor: s.target.bill.vendor, reference: s.target.bill.reference, date: s.target.bill.issueDate, amount: money(s.target.bill.grossMinor), title: s.target.bill.title }
          : { target: { kind: 'expense' as const, id: s.target.expense.id }, matchedBy: s.matchedBy, left: money(s.leftMinor), vendor: s.target.expense.vendor, reference: null, date: s.target.expense.occurredOn, amount: money(s.target.expense.amountMinor), title: s.target.expense.title },
      );
      return c.json({ read: wire, creditId, creditVersion, suggestions }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/supplier-credits',
      tags: ['Bills'],
      summary: 'Supplier credits, newest first',
      description: `Filter by vendorId, status (OPEN: something left to apply) and currency. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { query: ListSupplierCreditsQuerySchema },
      responses: { 200: ok('A page', SupplierCreditPageSchema), ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = businessAuth(c);
      const q = c.req.valid('query');
      let cursor = null;
      if (q.cursor) {
        const m = CURSOR.exec(q.cursor);
        if (!m) throw validationError('CURSOR_INVALID', 'Not a cursor this list gave', { field: 'cursor' });
        cursor = { issueDate: m[1]!, id: m[2]!.toLowerCase() };
      }
      const page = await store.supplierCredits.list(organization.id, { ...(q.vendorId ? { vendorId: q.vendorId } : {}), ...(q.status ? { status: q.status } : {}), ...(q.currency ? { currency: q.currency } : {}) }, { limit: q.limit, cursor });
      return c.json({ items: page.items.map(serializeSupplierCredit), nextCursor: page.nextCursor ? `${page.nextCursor.issueDate}_${page.nextCursor.id}` : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/supplier-credits',
      tags: ['Bills'],
      summary: 'Make a supplier credit from a credit note, applied now or kept open on the supplier',
      description: `One write: the credit (positive, in its own currency, ADR-004), its CREDIT_NOTE receipt filed by it (a To-review one leaves To review, unless \`apply\` takes only part of the credit: then it waits there with what is left, until the rest is applied or kept, MUT-1826; one already on an expense stays there too), and \`apply\` when sent. A receipt makes at most one credit (409 RECEIPT_HAS_CREDIT, details.creditId); 409 RECEIPT_NOT_CREDIT_NOTE, RECEIPT_NOT_READY; 404 for no such receipt. 422 VENDOR_REQUIRED, AMOUNT_INVALID, TARGET_REQUIRED, DATE_INVALID. Audited supplier_credit.created (and supplier_credit.applied). A retry with the same Idempotency-Key answers the same credit. ${REFUSALS} ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('bills:write'), idempotent(store, 'supplier-credits.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateSupplierCreditRequestSchema) },
      responses: { 201: ok('Made', SupplierCreditSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, today, requestId } = businessAuth(c);
      const body = c.req.valid('json');
      const currency = body.currency as Currency;
      const amountMinor = parseExpenseAmount(body.amount, currency);
      const issueDate = billDate(body.issueDate, today, 'issueDate');
      const apply = body.apply ? { target: targetOf(body.apply, 'apply'), amountMinor: positive(body.apply.amount, currency, 'apply.amount') } : null;
      const netMinor = body.vat ? parseAmount(body.vat.net, currency, 'vat.net') : null;
      const vatMinor = body.vat ? parseAmount(body.vat.vat, currency, 'vat.vat') : null;
      if ((netMinor !== null && netMinor < 0n) || (vatMinor !== null && vatMinor < 0n)) throw validationError('AMOUNT_INVALID', 'VAT amounts are not negative', { field: 'vat' });
      const vendor = await resolveBillVendor(store, organization.id, body.vendor, body.vendorDetails, now);
      const text = (v: string | null | undefined) => v?.trim() || null;
      const result = await store.supplierCredits.create(
        { organizationId: organization.id, ...vendor, currency, amountMinor, issueDate, reference: text(body.reference), referencedNumber: text(body.referencedNumber), netMinor, vatMinor, createdByUserId: user.id, receiptId: body.receiptId, apply },
        now,
        (view) => [
          auditRow(organization, user.id, requestId, 'supplier_credit.created', view.credit.id, { currency: view.credit.currency, receiptId: body.receiptId, vendorId: view.credit.vendorId }),
          ...view.applications.map((a) => auditRow(organization, user.id, requestId, 'supplier_credit.applied', view.credit.id, applicationMeta(view, a))),
        ],
      );
      if (result.kind === 'refused') throw refusal(result.reason, result.leftMinor, currency);
      if (result.kind !== 'created') throw receiptRefused(result, body.receiptId);
      return c.json(serializeSupplierCredit(result.view), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/supplier-credits/{creditId}',
      tags: ['Bills'],
      summary: 'A supplier credit with its applications',
      description: SINCE,
      security: PERSON,
      middleware: [requireScope('bills:read')] as const,
      request: { params: SupplierCreditIdParamSchema },
      responses: { 200: ok('The credit', SupplierCreditSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = businessAuth(c);
      return c.json(serializeSupplierCredit(await mustGet(organization.id, c.req.valid('param').creditId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/supplier-credits/{creditId}/applications',
      tags: ['Bills'],
      summary: 'Set (part of) a supplier credit against a bill or an expense (If-Match: the credit\'s version)',
      description: `The bill's outstanding (or the expense's amount less credits already on it) goes down by the amount; a bill whose paid and credited reach its total is SETTLED. 409 VERSION_MISMATCH on a stale If-Match. Audited supplier_credit.applied. ${REFUSALS} ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('bills:write'), ifMatch(), idempotent(store, 'supplier-credits.apply')] as const,
      request: { params: SupplierCreditIdParamSchema, headers: IfMatchHeaderSchema.merge(IdempotencyHeaderSchema), body: jsonBody(ApplySupplierCreditRequestSchema) },
      responses: { 201: ok('Applied: the credit', SupplierCreditSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, requestId } = businessAuth(c);
      const body = c.req.valid('json');
      const existing = await mustGet(organization.id, c.req.valid('param').creditId);
      const currency = existing.credit.currency as Currency;
      const target = targetOf(body, 'billId');
      const amountMinor = positive(body.amount, currency, 'amount');
      const result = await store.supplierCredits.apply(organization.id, existing.credit.id, c.get('expectedVersion') as number, target, amountMinor, user.id, now, (view, a) => [auditRow(organization, user.id, requestId, 'supplier_credit.applied', view.credit.id, applicationMeta(view, a))]);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such supplier credit');
      if (result.kind === 'stale') throw versionMismatch(result.version);
      if (result.kind === 'refused') throw refusal(result.reason, result.leftMinor, currency);
      return c.json(serializeSupplierCredit(result.view), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/supplier-credits/{creditId}/keep',
      tags: ['Bills'],
      summary: 'Keep what is left of a credit on its supplier: its credit note leaves To review',
      description: `For a credit note applied in part, which waits in To review showing what is left: files it, leaving the rest as credit on the supplier. A credit note already filed answers 200 with nothing changed. Audited supplier_credit.kept. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('bills:write')] as const,
      request: { params: SupplierCreditIdParamSchema },
      responses: { 200: ok('Kept: the credit', SupplierCreditSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, requestId } = businessAuth(c);
      const { creditId } = c.req.valid('param');
      const view = await store.supplierCredits.keep(organization.id, creditId, now, (v) => [auditRow(organization, user.id, requestId, 'supplier_credit.kept', v.credit.id, { currency: v.credit.currency, receiptId: v.receiptId })]);
      if (!view) throw new ApiError('NOT_FOUND', 'No such supplier credit');
      return c.json(serializeSupplierCredit(view), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/supplier-credits/{creditId}/applications/{applicationId}/reverse',
      tags: ['Bills'],
      summary: 'Undo an application: the bill or expense owes it again, the credit has it back',
      description: `The application row is kept with reversedAt (never deleted, MUT-566); a SETTLED bill reopens. Undoing it again answers 200 with nothing changed. 409 PERIOD_CLOSED for an expense's credit dated in a closed month. Audited supplier_credit.application_reversed. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('bills:write')] as const,
      request: { params: SupplierCreditApplicationParamSchema },
      responses: { 200: ok('Undone: the credit', SupplierCreditSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user, now, requestId } = businessAuth(c);
      const { creditId, applicationId } = c.req.valid('param');
      const result = await store.supplierCredits.reverseApplication(organization.id, creditId, applicationId, user.id, now, (view, a) => [auditRow(organization, user.id, requestId, 'supplier_credit.application_reversed', view.credit.id, applicationMeta(view, a))]);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such application');
      return c.json(serializeSupplierCredit(result.view), 200);
    },
  );

  return app;
}
