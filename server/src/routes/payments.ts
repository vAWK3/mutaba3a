import { isYou } from '../personal-profile.js';
import { moneyFields } from '../regular-items/money-in.js';
import { chequeFromBody, chequeOf } from '../cheques/service.js';
import { incomeBackingFor, principalOf } from '../income/amount-backing-load.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { actorOf, keyAuth, lazyPostingOf, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { assertIsoDate, assertNotAbsurdDate, assertNotTooOld, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { compareIsoDates, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { assertSameRequest, idempotent, paymentRequestKey } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { writeRefusal } from '../auth/writability.js';
import { incomeCaptureRulesFor, isOwnCapture, isOwnProfile, mayCorrectMoney, mtb3aOwnsFirmMoney, redateTo, roleDecidesMoney, resolveIncomeLinks } from '../income/compose.js';
import { canIssueOn, notOwner } from '../personal-profile.js';
import { formatMoney, type Currency } from '../money.js';
import { eligibleFor, outstandingOf, resultingBalances, suggestAllocations, validateAllocations, type AllocationRequest, type AllocationStrategy } from '../payments/allocate.js';
import { allocationFailure } from '../payments/allocation-error.js';
import { lookalikesOf, recordedIn, type MoneyIn } from '../payments/lookalike.js';
import { allocatable, assertCorrectable, captureCorrectable, carriedWithholding, composeCorrection, loadMissing, paymentNotPosted, sameEntries, sameWithholding, type CorrectionBody } from '../payments/correct.js';
import { withholdingFields } from '../issuing/withholding.js';
import { assertWithholdingOn } from '../jurisdictions/offered.js';
import { assertNoInvoicedEntry, assertNoMoneyDocument, assertPaysNoInvoicedEntry } from '../payments/document-guard.js';
import { allocationSnapshot, paymentPreviewToken } from '../payments/preview-token.js';
import { carriedReceiptNumber, normalizeReceiptNumber } from '../payments/receipt-number.js';
import { verifyPreviewToken } from '../preview-token.js';
import { ForeignKeyViolation, InsufficientCapacity, LockConflict, StateConflict } from '../repositories/memory.js';
import { CAPTURE_UNDO_REASON, type CreatePaymentInput, type JsonObject, type LedgerStore, type Organization, type PaymentAccountSummary, type PaymentRecord, type ReceivableRecord } from '../repositories/ports.js';
import { accountSummaries, resolvePaymentAccount } from '../payment-accounts/compose.js';
import {
  AllocatePaymentRequestSchema,
  AllocationPreviewRequestSchema,
  AllocationPreviewResponseSchema,
  CorrectPaymentPreviewRequestSchema,
  CorrectPaymentPreviewResponseSchema,
  CorrectPaymentRequestSchema,
  CorrectPaymentResponseSchema,
  CreatePaymentRequestSchema,
  ListPaymentsQuerySchema,
  LookalikesQuerySchema,
  LookalikesResponseSchema,
  PaymentIdParamSchema,
  PaymentPageSchema,
  IfMatchHeaderSchema,
  PaymentSchema,
  ReversePaymentRequestSchema,
  SetPaymentWithholdingRequestSchema,
  SetReceiptNumberRequestSchema,
  LinkPaymentClientRequestSchema,
  UpdatePaymentRequestSchema,
} from '../schemas.js';
import { officeWriterField, officeWritersOf } from '../office-writes/writers.js';
import { outstandingMinor, receivableStatus, serializeAllocation, serializePayment, type CapturedBy } from '../serializers.js';
import { PAYMENT_REDATED } from './audit.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { conflictResponse, encodeNextCursor, errorResponses, IdempotencyHeaderSchema, notFoundResponse, toPageRequest, validationResponse, versionMismatch } from './shared.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });

interface Actor {
  organizationId: string;
  actorType: 'API_KEY' | 'USER';
  actorId: string;
  requestId: string;
}

/** /v1/allocations/preview, /v1/payments — payments, allocations, reversals (M4 brief §2.3). */
/** MUT-2622: the person reading their own You with a session; never a key, never someone holding a grant on it. */
function isOwnersRead(c: Context<AppEnv>): boolean {
  const { organization } = c.get('auth');
  const identity = c.get('identity') as AppEnv['Variables']['identity'] | undefined;
  return Boolean(identity) && isYou(organization, identity!.user.id);
}

export function paymentRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** The key-only routes (create, allocate). */
  const keyActorOf = (c: Parameters<typeof keyAuth>[0]): Actor => {
    const { organization, apiKey } = keyAuth(c);
    return { organizationId: organization.id, actorType: 'API_KEY', actorId: apiKey.id, requestId: c.get('requestId') };
  };

  /**
   * MUT-718: the allocation engine takes the firm-wide key or Malafat acting as the person (delegated token, on a
   * Malafat firm); the audit says which. The role table is the scope check's (payments:write is held by a Partner or a
   * Bookkeeper only), so nothing here compares a role.
   */
  const moneyActorOf = (c: Parameters<typeof keyAuth>[0]): Actor => {
    const auth = c.get('auth');
    return auth.kind === 'apiKey' ? keyActorOf(c) : { organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, requestId: c.get('requestId') };
  };
  /** The person a payment names as its maker; a key's payment names nobody. */
  const createdByOf = (c: Parameters<typeof keyAuth>[0]): string | null => {
    const auth = c.get('auth');
    return auth.kind === 'session' ? auth.user.id : null;
  };
  /** Due items billed first: the key as itself, a person as SYSTEM on the unguarded store (the catch-up is not their write). */
  const postLazily = async (c: Context<AppEnv>, organization: Organization, today: IsoDate, now: Date) => {
    const lazy = lazyPostingOf(c, store);
    await postDueItems(lazy.store, organization, today, now, lazy.actor);
  };

  /** MUT-453: reverse takes a key or a person; the audit says which. */
  const principalActorOf = (c: Parameters<typeof keyAuth>[0]): Actor => ({ organizationId: c.get('auth').organization.id, ...actorOf(c), requestId: c.get('requestId') });

  const audit = (a: Actor, action: string, entityType: string, entityId: string, metadata: JsonObject) =>
    store.audit.append({ organizationId: a.organizationId, actorType: a.actorType, actorId: a.actorId, action, entityType, entityId, metadata, requestId: a.requestId });

  async function paymentView(organizationId: string, payment: PaymentRecord, today: IsoDate, people: ReadonlyMap<string, CapturedBy>) {
    const allocations = await store.payments.listAllocations(organizationId, payment.id);
    const receivables = new Map((await store.receivables.getByIds(organizationId, allocations.map((a) => a.receivableId))).map((r) => [r.id, r]));
    const replacedBy = await store.payments.findReplacedBy(organizationId, payment.id);
    // MUT-643: only a document's money can be refunded (a credit note releases what issuing allocated).
    const refunds = payment.origin === 'ISSUED_DOCUMENT' ? await store.refunds.list(organizationId, { paymentIds: [payment.id] }) : [];
    const refundedMinor = refunds.flatMap((f) => f.sources).filter((x) => x.paymentId === payment.id).reduce((sum, x) => sum + x.amountMinor, 0n);
    // MUT-1443: a cheque payment carries its cheque (read only for that method).
    const cheque = payment.method === 'CHEQUE' ? chequeOf(await store.cheques.forPayments(organizationId, [payment.id]), payment.id) : null;
    const view = serializePayment(
      payment,
      allocations.map((a) => serializeAllocation(a, receivables.get(a.receivableId) ?? null, payment.currency, today)),
      replacedBy?.id ?? null,
      (payment.createdByUserId && people.get(payment.createdByUserId)) || null,
      refundedMinor,
      // MUT-412: the portal's apply drawer offers no "issue documents" for money a document already stands on.
      (await store.issuing.moneyDocumentOn(organizationId, payment.id)) !== null,
      // MUT-1472: the bank account it went into (the profile's accounts are read only when one is named).
      payment.paymentAccountId ? await accountSummaries(store, organizationId) : NO_ACCOUNTS,
    );
    return { ...view, cheque };
  }

  /**
   * MUT-61: who captured these payments, one lookup per distinct person (a page's
   * payments come from a handful of people at most), not one per payment.
   */
  async function capturersOf(payments: readonly PaymentRecord[]): Promise<Map<string, CapturedBy>> {
    const ids = [...new Set(payments.map((p) => p.createdByUserId).filter((id): id is string => id !== null))];
    const users = await Promise.all(ids.map((id) => store.users.getById(id)));
    return new Map(users.filter((u) => u !== null).map((u) => [u.id, { userId: u.id, displayName: u.displayName }]));
  }

  /** MUT-643 (D8): money a credit note refunded from this payment went back to the client; it can't be undone here. */
  const paymentHasRefund = () => new ApiError('CONFLICT', 'A credit note refunded money from this payment; it can\'t be reversed or corrected', { reason: 'PAYMENT_HAS_REFUND' });

  const viewOf = async (organizationId: string, payment: PaymentRecord, today: IsoDate) => paymentView(organizationId, payment, today, await capturersOf([payment]));

  async function mustGetPayment(organizationId: string, id: string): Promise<PaymentRecord> {
    const payment = await store.payments.getById(organizationId, id);
    if (!payment) throw new ApiError('NOT_FOUND', 'No such payment');
    return payment;
  }

  /** Resolves who is paying and how much is available, from either preview source. */
  async function source(organization: Organization, body: { customerId?: string | undefined; currency?: string | undefined; amount?: string | undefined; paymentId?: string | undefined }): Promise<{ customerId: string; currency: Currency; amountMinor: bigint; payment: PaymentRecord | null }> {
    if (body.paymentId) {
      const payment = await mustGetPayment(organization.id, body.paymentId);
      if (payment.status !== 'POSTED') throw validationError('PAYMENT_NOT_POSTED', 'Only a POSTED payment can be allocated', { paymentId: payment.id });
      // A session's clientless "Received" capture (MUT-65) has no customer to allocate against; Malafat's allocation flow never reaches it in practice (session writes are session-only routes), but the type is honest about it.
      if (!payment.customerId) throw validationError('PAYMENT_HAS_NO_CUSTOMER', 'This payment has no customer to allocate against', { paymentId: payment.id });
      const available = payment.amountMinor - payment.allocatedMinor;
      if (available <= 0n) throw validationError('NO_UNALLOCATED_FUNDS', 'This payment is fully allocated', { paymentId: payment.id });
      return { customerId: payment.customerId, currency: payment.currency as Currency, amountMinor: available, payment };
    }
    if (!body.customerId || !body.currency || body.amount === undefined) {
      throw validationError('AMOUNT_INVALID', 'customerId, currency and amount are required unless paymentId is given', { field: 'amount' });
    }
    const customer = await store.customers.getById(organization.id, body.customerId);
    if (!customer) throw validationError('CUSTOMER_NOT_FOUND', 'customerId does not name a customer of this organization', { field: 'customerId' });
    if (customer.status === 'ARCHIVED') throw validationError('CUSTOMER_ARCHIVED', 'The customer is archived', { field: 'customerId' });
    const amountMinor = parseAmount(body.amount, body.currency as Currency);
    if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
    return { customerId: customer.id, currency: body.currency as Currency, amountMinor, payment: null };
  }

  /** Explicit allocations from the wire, amounts parsed in the payment currency. */
  function parseAllocations(raw: ReadonlyArray<{ receivableId: string; amount: string }> | undefined, currency: Currency): AllocationRequest[] | undefined {
    if (!raw) return undefined;
    return raw.map((a, i) => ({ receivableId: a.receivableId, amountMinor: parseAmount(a.amount, currency, `allocations[${i}].amount`) }));
  }

  /** The validated set (explicit, suggested, or empty) plus everything the response and the token need. */
  async function plan(organization: Organization, src: { customerId: string; currency: Currency; amountMinor: bigint }, explicit: AllocationRequest[] | undefined, strategy: AllocationStrategy | undefined, today: IsoDate) {
    const eligible = allocatable(await store.receivables.listEligible(organization.id, src.customerId, src.currency));
    const referenced = explicit ? explicit.map((a) => a.receivableId).filter((id) => !eligible.some((r) => r.id === id)) : [];
    const pool = [...eligible, ...(await loadMissing(store, organization.id, eligible, referenced))];
    const requested = explicit ?? (strategy ? suggestAllocations(strategy, src.amountMinor, eligibleFor(eligible, src.customerId, src.currency)) : []);
    const result = validateAllocations({ customerId: src.customerId, currency: src.currency, amountMinor: src.amountMinor, allocations: requested, receivables: pool });
    if (!result.ok) throw allocationFailure(result.error, src.currency);
    const balances = resultingBalances(result.value.allocations, eligible, today);
    const token = paymentPreviewToken(organization.id, tokenBody(src, result.value.allocations), eligible);
    return { eligible, value: result.value, balances, token };
  }

  function tokenBody(src: { customerId: string; currency: string; amountMinor: bigint }, allocations: readonly AllocationRequest[]) {
    return { customerId: src.customerId, currency: src.currency, amount: src.amountMinor, allocations: [...allocations].sort((a, b) => (a.receivableId < b.receivableId ? -1 : 1)).map((a) => [a.receivableId, a.amountMinor]) };
  }

  /** The same parts `paymentPreviewToken` hashes, for constant-time verification. */
  function tokenParts(organizationId: string, src: { customerId: string; currency: string; amountMinor: bigint }, allocations: readonly AllocationRequest[], eligible: readonly ReceivableRecord[]): unknown[] {
    return [organizationId, 'payment', tokenBody(src, allocations), allocationSnapshot(eligible)];
  }

  // ---- preview ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/allocations/preview',
      tags: ['Payments'],
      summary: 'Preview a payment’s allocations and the balances they would leave',
      description: 'Writes nothing. Give `customerId`, `currency`, `amount` for a new payment, or `paymentId` to allocate a posted payment’s unallocated funds. Explicit `allocations` win over `strategy`; neither leaves everything unallocated. The token covers the allocation set and the version of every eligible receivable, so a payment or credit posted in between is refused with 409 PREVIEW_STALE at post time.',
      security: [{ apiKey: [] }, { delegated: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { body: jsonBody(AllocationPreviewRequestSchema) },
      responses: { 200: { description: 'Preview', content: { 'application/json': { schema: AllocationPreviewResponseSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      await postLazily(c, organization, today, now);
      const src = await source(organization, body);
      const explicit = parseAllocations(body.allocations, src.currency);
      const { eligible, value, balances, token } = await plan(organization, src, explicit, body.strategy, today);
      const fmt = (m: bigint) => formatMoney({ minor: m, currency: src.currency });
      return c.json(
        {
          customerId: src.customerId,
          currency: src.currency,
          amount: fmt(src.amountMinor),
          allocations: value.allocations.map((a) => ({ receivableId: a.receivableId, amount: fmt(a.amountMinor) })),
          allocated: fmt(value.allocatedMinor),
          unallocated: fmt(value.unallocatedMinor),
          eligible: eligible.map((r) => ({ receivableId: r.id, projectId: r.projectId, agreementId: r.agreementId, origin: r.origin, dueDate: r.dueDate, gross: fmt(r.grossMinor), outstanding: fmt(outstandingMinor(r)), status: receivableStatus(r, today) })),
          balances: {
            receivables: balances.receivables.map((b) => ({ receivableId: b.receivableId, projectId: b.projectId, outstandingBefore: fmt(b.outstandingBefore), outstandingAfter: fmt(b.outstandingAfter), statusBefore: b.statusBefore, statusAfter: b.statusAfter })),
            projects: balances.projects.map((p) => ({ projectId: p.projectId, before: { outstanding: fmt(p.before.outstandingMinor), overdue: fmt(p.before.overdueMinor) }, after: { outstanding: fmt(p.after.outstandingMinor), overdue: fmt(p.after.overdueMinor) } })),
            customer: { before: { outstanding: fmt(balances.customer.before.outstandingMinor), overdue: fmt(balances.customer.before.overdueMinor) }, after: { outstanding: fmt(balances.customer.after.outstandingMinor), overdue: fmt(balances.customer.after.overdueMinor) } },
          },
          warnings: eligible.length === 0 ? ['NO_ELIGIBLE_RECEIVABLES' as const] : [],
          previewToken: token,
        },
        200,
      );
    },
  );

  // ---- create ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payments',
      tags: ['Payments'],
      summary: 'Record a payment with its allocations, from a preview',
      description: 'One transaction: the payment, its allocations, every allocated receivable’s paid amount and status, and the payment number PAY-YYYY-NNNN. The previewToken must match the allocation set and the current receivable balances (409 PREVIEW_STALE otherwise). Unallocated funds stay on the payment. MUT-709: a retry with the same Idempotency-Key after a 5xx answers with the payment the earlier attempt recorded, never a second one.',
      security: [{ apiKey: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'payments.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreatePaymentRequestSchema) },
      responses: { 201: { description: 'Recorded', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const actor = moneyActorOf(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      // MUT-709: an earlier attempt of this request recorded the payment and then failed (a 5xx releases the key): answer
      // with that payment, before the preview token it would now fail, and record nothing.
      const request = paymentRequestKey(c);
      const clientRequestKey = request?.value ?? null;
      const earlier = request ? await store.payments.findByClientRequestKey(organization.id, { prefix: request.prefix }) : null;
      assertSameRequest(request, earlier?.clientRequestKey);
      if (earlier) return c.json(await viewOf(organization.id, earlier, today), 201);
      assertIsoDate(body.receivedOn, 'receivedOn');
      assertNotAbsurdDate(body.receivedOn, today, 'receivedOn');
      const givenReceiptNumber = body.receiptNumber === undefined ? undefined : receiptNumberOf(body.receiptNumber);
      let replacedOn: IsoDate | null = null;
      let replaced: PaymentRecord | null = null;
      let withheldBefore: PaymentRecord | null = null;
      if (body.replacesPaymentId) {
        replaced = await store.payments.getById(organization.id, body.replacesPaymentId);
        if (!replaced || replaced.status !== 'REVERSED') throw validationError('REPLACES_NOT_REVERSED', 'replacesPaymentId must name a REVERSED payment', { field: 'replacesPaymentId' });
        if (replaced.customerId !== body.customerId) throw validationError('REPLACES_CUSTOMER_MISMATCH', 'The replaced payment belongs to another customer', { field: 'replacesPaymentId' });
        // Only the first replacement keeps the exemption below: it is the one correction, not a standing licence.
        if (!(await store.payments.findStandingReplacement(organization.id, replaced.id))) {
          replacedOn = replaced.receivedOn;
          if (replaced.currency === body.currency) withheldBefore = replaced;
        }
      }
      // MUT-227 floor. A correction (reverse, then record with replacesPaymentId) may keep the reversed payment's own
      // date, or move it later, even below the floor: the reversal has already committed, and refusing the second
      // step would leave the money with no payment at all (ADR-086).
      if (replacedOn === null || compareIsoDates(body.receivedOn, replacedOn) < 0) assertNotTooOld(body.receivedOn, today, 'receivedOn');
      await postLazily(c, organization, today, now);
      const src = await source(organization, { customerId: body.customerId, currency: body.currency, amount: body.amount });
      const explicit = parseAllocations(body.allocations, src.currency) ?? [];
      const { value, token } = await plan(organization, src, explicit, undefined, today);
      // Recomputed through the same path as the preview: a mismatch is the allocation set or the balances.
      if (!verifyPreviewToken(body.previewToken, tokenParts(organization.id, src, value.allocations, allocatable(await store.receivables.listEligible(organization.id, src.customerId, src.currency))))) {
        throw new ApiError('CONFLICT', 'previewToken does not match this allocation set and the current balances; preview again', { reason: 'PREVIEW_STALE' });
      }
      void token;
      // MUT-1472: an account only when one is named (an integration knows none, so no default is taken for it).
      const paymentAccountId = body.paymentAccountId === undefined ? null : await resolvePaymentAccount(store, organization.id, 'income', body.method, body.paymentAccountId, { defaultWhenAbsent: false });
      // MUT-481 (D1): a correction that leaves the field out keeps the reversed payment's number.
      const receipt = carriedReceiptNumber({ given: givenReceiptNumber, replaced });
      // MUT-1443: the cheque's details, saved with the payment in one write.
      const cheque = await chequeFromBody(c, store, organization.id, body.method, body.cheque, body.receivedOn, today);
      // MUT-2763: a correction that leaves it out keeps what the reversed payment withheld: once, and in its own currency.
      await assertWithholdingOn(store, organization.id, c.get('withholdingTax'), body.withholding);
      const withholding = carriedWithholding(body.withholding, withheldBefore ?? { amountMinor: src.amountMinor, withheldMinor: 0n, withholdingRateBp: null }, src.amountMinor, (text) => parseAmount(text, src.currency, 'withholding.amount'));
      let created;
      try {
        created = await store.payments.create(
          { organizationId: organization.id, customerId: src.customerId, projectId: null, currency: src.currency, amountMinor: src.amountMinor, receivedOn: body.receivedOn, method: body.method, reference: body.reference ?? null, receiptNumber: receipt.value, notes: body.notes ?? null, replacesPaymentId: body.replacesPaymentId ?? null, requestId: actor.requestId, createdByUserId: createdByOf(c), origin: 'INTEGRATION', captureSource: null, allocations: value.allocations, clientRequestKey, ...withholdingFields(withholding), ...(paymentAccountId ? { paymentAccountId } : {}), ...(cheque ? { cheque } : {}) },
          now,
          { onlyReplacement: body.withholding === undefined && withheldBefore !== null && withholding !== null },
        );
      } catch (err) {
        if (err instanceof StateConflict && err.reason === 'ALREADY_REPLACED') throw new ApiError('CONFLICT', 'This payment was replaced at the same moment; preview again', { reason: 'PREVIEW_STALE' });
        if (err instanceof InsufficientCapacity) throw new ApiError('CONFLICT', 'A receivable changed while the payment was being recorded; preview again', { reason: 'PREVIEW_STALE', entityId: err.entityId });
        // An invoice took one of the entries at the same moment.
        if (err instanceof ForeignKeyViolation) throw new ApiError('CONFLICT', 'A receivable changed while the payment was being recorded; preview again', { reason: 'PREVIEW_STALE' });
        if (err instanceof LockConflict) throw new ApiError('CONFLICT', 'A receivable was being changed at the same moment; nothing was recorded, preview again', { reason: 'PREVIEW_STALE' });
        throw err;
      }
      await audit(actor, 'payment.recorded', 'payment', created.payment.id, { number: created.payment.number, customerId: src.customerId, amount: formatMoney({ minor: src.amountMinor, currency: src.currency }), currency: src.currency, allocations: created.allocations.length, unallocated: formatMoney({ minor: value.unallocatedMinor, currency: src.currency }), ...(body.replacesPaymentId ? { replacesPaymentId: body.replacesPaymentId } : {}), ...(receipt.value ? { receiptNumber: receipt.value } : {}), ...(receipt.carried ? { receiptNumberCarried: true } : {}) });
      await auditSettled(actor, created.allocations.map((a) => a.receivableId), created.payment.id);
      return c.json(await viewOf(organization.id, created.payment, today), 201);
    },
  );

  async function auditSettled(actor: Actor, receivableIds: string[], paymentId: string): Promise<void> {
    for (const r of await store.receivables.getByIds(actor.organizationId, receivableIds)) {
      if (r.status === 'SETTLED') await audit(actor, 'receivable.settled', 'receivable', r.id, { paymentId });
    }
  }

  // ---- list / get ----
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/payments',
      tags: ['Payments'],
      summary: 'List payments',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { query: ListPaymentsQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: PaymentPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const q = c.req.valid('query');
      const today = todayFor(organization, c.get('now')());
      const page = await store.payments.list(
        organization.id,
        {
          ...(q.customerId ? { customerId: q.customerId } : {}),
          ...(q.noClient ? { noClient: true } : {}),
          ...(q.projectId ? { projectId: q.projectId } : {}),
          ...(q.receivableId ? { receivableId: q.receivableId } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(q.receivedBefore ? { receivedBefore: q.receivedBefore } : {}),
          ...(q.receivedAfter ? { receivedAfter: q.receivedAfter } : {}),
          ...(q.origin ? { origin: q.origin === 'capture' ? ('CAPTURE' as const) : q.origin === 'issued_document' ? ('ISSUED_DOCUMENT' as const) : ('INTEGRATION' as const) } : {}),
          ...(q.allocationState ? { allocationState: q.allocationState } : {}),
          ...(q.receiptNumber?.trim() ? { receiptNumber: q.receiptNumber.trim() } : {}),
        },
        toPageRequest(q),
      );
      const people = await capturersOf(page.items);
      const items = [];
      // MUT-1777: "Added by ‹office›" on the payments an accountant's office recorded or amended.
      const writers = await officeWritersOf(store, organization.id, 'payment', page.items.map((p) => p.id));
      // MUT-2027: each row's backing document and state (business profiles only).
      const backing = await incomeBackingFor(store, organization, today, { payments: page.items }, principalOf(c));
      const mine = isOwnersRead(c);
      for (const p of page.items) items.push({ ...(await paymentView(organization.id, p, today, people)), ...backing.payment(p), ...officeWriterField(writers, p.id), ...(mine ? moneyFields(p) : {}) });
      return c.json({ items, nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  // ---- MUT-2560: is this money recorded already? Before `/{paymentId}`, so the word is never read as an id ----
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/payments/lookalikes',
      tags: ['Payments'],
      summary: 'Payments already recorded that may be the same money',
      description:
        'MUT-2560: on a firm connected to Malafat whose money MTB3A owns, up to five live payments of the same currency and amount (before or after tax withheld) received within seven days, likeliest first. Another client, another cheque, or two bank statement rows rule one out; a missing client does not. A question for the person, never a refusal. Any other profile answers an empty list.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('payments:read')] as const,
      request: { query: LookalikesQuerySchema },
      responses: { 200: { description: 'What it may be', content: { 'application/json': { schema: LookalikesResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      if (!mtb3aOwnsFirmMoney(auth)) return c.json({ items: [] }, 200);
      const q = c.req.valid('query');
      const asked: MoneyIn = {
        currency: q.currency,
        amountMinor: parseAmount(q.amount, q.currency),
        withheldMinor: q.withheld ? parseAmount(q.withheld, q.currency, 'withheld') : 0n,
        receivedOn: assertIsoDate(q.receivedOn, 'receivedOn'),
        customerId: q.customerId ?? null,
        chequeNumber: q.chequeNumber || null,
        onStatement: q.onStatement === 'true',
      };
      const found = await lookalikesOf(store, auth.organization.id, asked, LOOKALIKES_SHOWN, { noClient: q.noClient === 'true' });
      return c.json({ items: await Promise.all(found.map((r) => lookalikeView(store, r.payment))) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/payments/{paymentId}',
      tags: ['Payments'],
      summary: 'Get a payment with its allocations',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { params: PaymentIdParamSchema },
      responses: { 200: { description: 'The payment', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const today = todayFor(organization, c.get('now')());
      const payment = await mustGetPayment(organization.id, c.req.valid('param').paymentId);
      const writers = await officeWritersOf(store, organization.id, 'payment', [payment.id]);
      const backing = await incomeBackingFor(store, organization, today, { payments: [payment] }, principalOf(c));
      return c.json({ ...(await viewOf(organization.id, payment, today)), ...backing.payment(payment), ...officeWriterField(writers, payment.id), ...(isOwnersRead(c) ? moneyFields(payment) : {}) }, 200);
    },
  );

  // ---- re-date (MUT-223): a person's own captured payment, on a profile they own ----
  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/payments/{paymentId}',
      tags: ['Payments'],
      summary: 'Change the date or the bank account of a payment you recorded (optimistic, If-Match)',
      description:
        'Date only: amount, client and allocations are never touched, and a settled entry\'s paid date follows (ADR-038). Only a POSTED payment this person captured (POST /v1/income Received, or a settle) on a profile they own; any other id answers 404. On a Malafat-fed profile the session holds no payments:write, so this answers 403 READ_ONLY_PROFILE before any lookup, as settle does. receivedOn may not be later than the organization\'s today, nor more than ten years before it (MUT-227). The payment number keeps its year. MUT-1472: `paymentAccountId` names the bank account it went into (null none); it must fit the method (422 ACCOUNT_KIND_MISMATCH) and changes no money, so it is taken on a payment a document stands on. Since 1.667.0-mut2560, on a firm connected to Malafat whose money MTB3A owns, this also covers what Malafat recorded, by the person’s role (ADR-815).',
      security: [{ session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), ifMatch()] as const,
      request: { params: PaymentIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdatePaymentRequestSchema) },
      responses: { 200: { description: 'Changed', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const { organization, user, membershipRole } = auth;
      const now = c.get('now')();
      const body = c.req.valid('json');
      const receivedOn = body.receivedOn === undefined ? undefined : redateTo(body.receivedOn, 'received', organization, now, 'receivedOn');
      const notFound = () => new ApiError('NOT_FOUND', 'No such payment');
      const payment = await store.payments.getById(organization.id, c.req.valid('param').paymentId);
      // MUT-712: on a Malafat firm the role decides and any posted payment is the person's to re-date, whichever app made it.
      const mayDate = mayCorrectMoney(organization, user.id, membershipRole, auth, 'received');
      if (!payment || !mayDate || (roleDecidesMoney(auth) ? payment.status !== 'POSTED' : !isOwnCapture(payment, user.id))) throw notFound();
      // MUT-1472: the bank account alone changes no money and no document: only the date needs the document check.
      if (receivedOn !== undefined) await assertNoMoneyDocument(store, organization.id, payment.id);
      let updated = receivedOn === undefined ? payment : await redateOwnCapture(store, c, payment, receivedOn, notFound);
      if (body.paymentAccountId !== undefined) updated = await setOwnCaptureAccount(store, c, updated, body.paymentAccountId, receivedOn === undefined ? c.get('expectedVersion') : updated.version, notFound);
      return c.json(await viewOf(organization.id, updated, todayFor(organization, now)), 200);
    },
  );

  // ---- MUT-481 (D5): the receipt number, set after recording ----
  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/payments/{paymentId}/receipt-number',
      tags: ['Payments'],
      summary: 'Set or clear the legal receipt number of a recorded payment (optimistic, If-Match)',
      description:
        'For a receipt the firm issued in its invoicing app after the payment was recorded. A label only: no money moves, the allocations and the ledger figures are untouched. API key only. POSTED payments the key recorded only (a reversed one is 409 ALREADY_REVERSED: record its correction with the number instead; one a person recorded is 422 RECEIPT_NUMBER_NOT_ALLOWED). Send the version you read in If-Match; another version is 409 VERSION_MISMATCH. Setting the value it already has answers 200 without a new version, so a retry after a lost response succeeds.',
      security: [{ apiKey: [] }],
      middleware: [requireScope('payments:write'), ifMatch()] as const,
      request: { params: PaymentIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(SetReceiptNumberRequestSchema) },
      responses: { 200: { description: 'Set', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      // A disconnected firm's session holds payments:write: this route is the integration's only (review R7).
      const actor = keyActorOf(c);
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const receiptNumber = receiptNumberOf(c.req.valid('json').receiptNumber);
      const payment = await mustGetPayment(organization.id, c.req.valid('param').paymentId);
      // D6: a payment a person recorded never carries one, and its own re-date (If-Match) must keep its version.
      if (payment.origin !== 'INTEGRATION') throw validationError('RECEIPT_NUMBER_NOT_ALLOWED', 'Only payments recorded through the API key carry a receipt number', { field: 'receiptNumber' });
      if (payment.status === 'REVERSED') throw alreadyReversed(payment);
      const today = todayFor(organization, now);
      // Before the version check: a retry after a lost response carries the version it first read (review 1).
      if (payment.receiptNumber === receiptNumber) return c.json(await viewOf(organization.id, payment, today), 200);
      const expected = c.get('expectedVersion');
      if (payment.version !== expected) throw versionMismatch(payment.version);
      const result = await store.payments.setReceiptNumber(organization.id, payment.id, expected, receiptNumber, now);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such payment');
      if (result.kind === 'stale') throw result.record.status === 'REVERSED' ? alreadyReversed(result.record) : versionMismatch(result.record.version);
      await audit(actor, 'payment.receipt_number_set', 'payment', payment.id, { from: payment.receiptNumber, to: receiptNumber, version: result.record.version });
      return c.json(await viewOf(organization.id, result.record, today), 200);
    },
  );

  // ---- MUT-712: link an unsorted payment to a client later ----
  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/payments/{paymentId}/client',
      tags: ['Payments'],
      summary: 'Link a payment saved with no client to a client (optimistic, If-Match)',
      description:
        'MUT-1956 (ADR-558): on the person\'s own profile, an owner or a Bookkeeper sets the client of a Received recorded with no client (the issue form\'s «Update the income too»; a document for the entry must name the entry\'s client, 409 ENTRY_MISMATCH otherwise); any client of the profile. For a Received saved unsorted on a Malafat firm (MUT-712): a Partner or Bookkeeper sets its client, to one Malafat has linked (422 CUSTOMER_NOT_LINKED). Only a POSTED, unallocated payment with no client: one that already has a client or an allocation is 409 CONFLICT (reason ALREADY_LINKED or ALREADY_ALLOCATED); a payment with an issued receipt is 409 HAS_DOCUMENT. Send the version you read in If-Match; another version is 409 VERSION_MISMATCH. MAL-1935: `projectId` also sets the client\'s matter, in the payment\'s currency (422 PROJECT_CUSTOMER_MISMATCH, CURRENCY_MISMATCH); left out, the payment keeps what it has. Malafat reaches it as the person with its delegated token.',
      security: [{ session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), ifMatch()] as const,
      request: { params: PaymentIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(LinkPaymentClientRequestSchema) },
      responses: { 200: { description: 'Linked', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const { organization, user, membershipRole, writerOfRecord } = auth;
      const now = c.get('now')();
      // MUT-1956 (ADR-558): on a profile of the person's own, whoever may issue (owners and a Bookkeeper) may set it, as
      // the issue form's «Update the income too» does before issuing for the entry.
      const mayLink = writerOfRecord === 'MALAFAT' ? mayCorrectMoney(organization, user.id, membershipRole, auth, 'received') : canIssueOn(organization, user.id, membershipRole);
      if (!mayLink) {
        if (writerOfRecord === 'MALAFAT') throw writeRefusal('payments', writerOfRecord, membershipRole);
        throw notOwner();
      }
      const payment = await mustGetPayment(organization.id, c.req.valid('param').paymentId);
      if (payment.status !== 'POSTED') throw alreadyReversed(payment);
      if (payment.customerId) throw new ApiError('CONFLICT', 'This payment already has a client', { reason: 'ALREADY_LINKED' });
      if (payment.allocatedMinor > 0n) throw new ApiError('CONFLICT', 'This payment is applied to an entry', { reason: 'ALREADY_ALLOCATED' });
      await assertNoMoneyDocument(store, organization.id, payment.id);
      const body = c.req.valid('json');
      const links = await resolveIncomeLinks(store, organization.id, 'received', { customerId: body.customerId, projectId: body.projectId ?? null }, payment.currency, incomeCaptureRulesFor(writerOfRecord, membershipRole));
      // MAL-1935: a matter that is named is this client's and in the payment's currency, whoever keeps the firm's money.
      const project = body.projectId ? await store.projects.getById(organization.id, body.projectId) : null;
      if (project && project.customerId !== body.customerId) throw validationError('PROJECT_CUSTOMER_MISMATCH', 'The project belongs to another client', { field: 'projectId' });
      if (project && project.currency !== null && project.currency !== payment.currency) throw validationError('CURRENCY_MISMATCH', `This matter is in ${project.currency}`, { field: 'projectId', projectCurrency: project.currency });
      const expected = c.get('expectedVersion');
      if (payment.version !== expected) throw versionMismatch(payment.version);
      const result = await store.payments.linkCustomer(organization.id, payment.id, expected, links.customerId!, now, links.projectId);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such payment');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.client_linked', entityType: 'payment', entityId: payment.id, metadata: { customerId: links.customerId, ...(links.projectId ? { projectId: links.projectId } : {}), version: result.record.version }, requestId: c.get('requestId') });
      return c.json(await viewOf(organization.id, result.record, todayFor(organization, now)), 200);
    },
  );

  // ---- allocate later ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payments/{paymentId}/allocations',
      tags: ['Payments'],
      summary: 'Allocate a posted payment’s unallocated funds, from a { paymentId } preview',
      security: [{ apiKey: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'payments.allocate')] as const,
      request: { params: PaymentIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(AllocatePaymentRequestSchema) },
      responses: { 200: { description: 'Allocated', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const actor = moneyActorOf(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      await postLazily(c, organization, today, now);
      const src = await source(organization, { paymentId: c.req.valid('param').paymentId });
      const explicit = parseAllocations(body.allocations, src.currency) ?? [];
      const { value } = await plan(organization, src, explicit, undefined, today);
      if (!verifyPreviewToken(body.previewToken, tokenParts(organization.id, src, value.allocations, allocatable(await store.receivables.listEligible(organization.id, src.customerId, src.currency))))) {
        throw new ApiError('CONFLICT', 'previewToken does not match this allocation set and the current balances; preview again', { reason: 'PREVIEW_STALE' });
      }
      let result;
      try {
        result = await store.payments.allocate(organization.id, src.payment!.id, value.allocations, now);
      } catch (err) {
        if (err instanceof InsufficientCapacity) throw new ApiError('CONFLICT', 'The payment or a receivable changed while allocating; preview again', { reason: 'PREVIEW_STALE', entityId: err.entityId });
        if (err instanceof ForeignKeyViolation) throw new ApiError('CONFLICT', 'A receivable changed while allocating; preview again', { reason: 'PREVIEW_STALE' });
        if (err instanceof LockConflict) throw new ApiError('CONFLICT', 'A receivable was being changed at the same moment; nothing was allocated, preview again', { reason: 'PREVIEW_STALE' });
        throw err;
      }
      if (!result) throw new ApiError('NOT_FOUND', 'No such payment');
      await audit(actor, 'payment.allocated', 'payment', result.payment.id, { allocations: result.allocations.length, allocated: formatMoney({ minor: value.allocatedMinor, currency: src.currency }) });
      await auditSettled(actor, result.allocations.map((a) => a.receivableId), result.payment.id);
      return c.json(await viewOf(organization.id, result.payment, today), 200);
    },
  );

  // ---- reverse ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payments/{paymentId}/reverse',
      tags: ['Payments'],
      summary: 'Reverse a payment: every allocation undone, status REVERSED',
      description: 'Whole and final (brief decision 4). A replay with the same Idempotency-Key returns the same result; any other request on an already reversed payment is refused with 409 ALREADY_REVERSED. A reversal that collides with another write on the same receivables is refused with 409 VERSION_MISMATCH and changes nothing; send it again with a new Idempotency-Key. Record a corrected payment with replacesPaymentId afterwards. MUT-709: a payment an issued receipt or invoice-receipt stands on is refused with 409 HAS_DOCUMENT (details documentId, docType, number); issue a credit note instead. MUT-453: a session or device session may reverse on a profile the person owns (its creator or a co-owner; otherwise 403 READ_ONLY_PROFILE, reason NOT_OWNER), and only a payment a person recorded (origin CAPTURE) that paid only entries a person recorded; any other is 404. MUT-712: on a Malafat firm the role decides (a Partner or Bookkeeper reverses a payment any app recorded) and Malafat reaches it as the person with its delegated token.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'payments.reverse')] as const,
      request: { params: PaymentIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(ReversePaymentRequestSchema) },
      responses: { 200: { description: 'Reversed', content: { 'application/json': { schema: PaymentSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const actor = principalActorOf(c);
      // MUT-453 (D1, owner-only, qa-reconcile): a person corrects money only on a profile they own (its creator or a
      // co-owner), before any lookup; a firm's members, a disconnected Malafat firm's included, never.
      if (actor.actorType === 'USER') {
        const auth = sessionAuth(c);
        const { organization: org, user, membershipRole, writerOfRecord } = auth;
        if (roleDecidesMoney(auth)) {
          if (!mayCorrectMoney(org, user.id, membershipRole, auth, 'received')) throw writerOfRecord === 'MALAFAT' ? writeRefusal('payments', writerOfRecord, membershipRole) : notOwner();
        } else if (!isOwnProfile(org, user.id, membershipRole)) throw notOwner();
      }
      const now = c.get('now')();
      const today = todayFor(organization, now);
      // MUT-61: the reason a person's own capture undo records is how that undo is told apart from this route's reversal.
      if (c.req.valid('json').reason === CAPTURE_UNDO_REASON) throw validationError('REASON_RESERVED', `"${CAPTURE_UNDO_REASON}" is reserved for a person undoing their own capture`, { field: 'reason' });
      const payment = await mustGetPayment(organization.id, c.req.valid('param').paymentId);
      // MUT-453 (review D5): a disconnected Malafat firm reads as writer-null, so its session holds payments:write; Malafat's
      // own payments stay its to reverse. 404, not 403, as settle answers for a receivable it may not touch.
      // MUT-712: on a Malafat firm a person reverses any payment their role covers, whichever app made it.
      const onMalafat = actor.actorType === 'USER' && roleDecidesMoney(sessionAuth(c));
      if (actor.actorType === 'USER' && !onMalafat && payment.origin !== 'CAPTURE') throw new ApiError('NOT_FOUND', 'No such payment');
      if (payment.status === 'REVERSED') throw alreadyReversed(payment);
      // MUT-709: never the money an issued receipt or invoice-receipt stands on.
      await assertNoMoneyDocument(store, organization.id, payment.id);
      const allocations = await store.payments.listAllocations(organization.id, payment.id);
      // MUT-453 (review fix): a person's reversal never reopens an entry Malafat posted (an installment or retainer
      // charge its key once applied this capture to); like undo's ALREADY_ALLOCATED, only what a person put on the books.
      if (actor.actorType === 'USER' && !onMalafat && allocations.length > 0) {
        const targets = await store.receivables.getByIds(organization.id, allocations.map((a) => a.receivableId));
        if (targets.some((r) => r.origin !== 'ADJUSTMENT')) throw new ApiError('NOT_FOUND', 'No such payment');
      }
      const reason = c.req.valid('json').reason;
      // MUT-456: the audit row is written in the reversal's own transaction, with the allocations it actually undid.
      const auditFor = ({ allocationsUndone }: { allocationsUndone: number }) => [
        { organizationId: actor.organizationId, actorType: actor.actorType, actorId: actor.actorId, action: 'payment.reversed', entityType: 'payment', entityId: payment.id, metadata: { number: payment.number, reason, allocationsUndone, amount: formatMoney({ minor: payment.amountMinor, currency: payment.currency as Currency }) }, requestId: actor.requestId },
      ];
      const result = await store.payments.reverse(organization.id, payment.id, reason, now, { auditFor }).catch((err: unknown) => {
        if (err instanceof LockConflict) throw new ApiError('CONFLICT', 'A receivable was being changed at the same moment; nothing was reversed, send the request again', { reason: 'VERSION_MISMATCH' });
        if (err instanceof StateConflict && err.reason === 'PAYMENT_HAS_REFUND') throw paymentHasRefund();
        throw err;
      });
      if (!result) throw new ApiError('NOT_FOUND', 'No such payment');
      return c.json(await viewOf(organization.id, result.payment, today), 200);
    },
  );

  // ---- MUT-443 (ADR-225): correct a recorded payment in one call ----
  const CORRECT_RULES =
    'The customer and currency are the original’s. reference, notes and receiptNumber left out keep the original’s; null clears them. Send allocations (`[]` leaves the amount unallocated) or a strategy (explicit allocations win); they may re-pay what the original paid, since its allocations are released first. Only a POSTED payment this key recorded (a person’s capture is 422 PAYMENT_NOT_CORRECTABLE; a reversed one is 409 PAYMENT_NOT_POSTED, the state reverse calls ALREADY_REVERSED and the allocation preview answers as a 422, with details.reversedAt and details.replacedByPaymentId). receivedOn may keep the original’s date or a later one below the ten-year floor (ADR-225). A correction that changes nothing is 422 NOTHING_TO_CORRECT; an archived customer is 422 CUSTOMER_ARCHIVED.';

  /** Both correction routes: the key's own posting, the original read and checked, the body composed. */
  async function correction(c: Context<AppEnv>, body: CorrectionBody) {
    const { organization } = c.get('auth');
    const now = c.get('now')();
    const today = todayFor(organization, now);
    // R10: due items are billed first, as record does (MUT-718: a person's catch-up posts as SYSTEM, the key's as itself).
    await postLazily(c, organization, today, now);
    const payment = await mustGetPayment(organization.id, c.req.param('paymentId')!);
    const auth = c.get('auth');
    await assertCorrectable(store, organization.id, payment, { captures: auth.kind === 'session' && mtb3aOwnsFirmMoney(auth) });
    // As PUT receipt-number: a payment recorded in MTB3A never carries one.
    if (payment.origin === 'CAPTURE' && body.receiptNumber) throw validationError('RECEIPT_NUMBER_NOT_ALLOWED', 'Only payments recorded through the API key carry a receipt number', { field: 'receiptNumber' });
    const given = body.receiptNumber === undefined ? undefined : receiptNumberOf(body.receiptNumber);
    await assertWithholdingOn(store, organization.id, c.get('withholdingTax'), body.withholding);
    const composed = await composeCorrection(store, organization.id, payment, { ...body, receiptNumber: given }, today);
    return { organization, now, today, payment, composed };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payments/{paymentId}/correct/preview',
      tags: ['Payments'],
      summary: 'Preview correcting a recorded payment: its reversal, the new allocations and the balances after',
      description: `Writes nothing. The allocation preview's fields, plus \`reversal\` (what the original's reversal releases) and the receiptNumber the corrected payment will carry. \`balances\` run from the ledger now to the ledger after the correction; \`eligible\` lists the receivables as they would read once the original is reversed. reasonCode and note are optional here and not part of the token. The token covers the original and its version, the body, and the version of every receivable involved, so anything that moves in between is 409 PREVIEW_STALE at correct. ${CORRECT_RULES}`,
      security: [{ apiKey: [] }, { delegated: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { params: PaymentIdParamSchema, body: jsonBody(CorrectPaymentPreviewRequestSchema) },
      responses: { 200: { description: 'Preview', content: { 'application/json': { schema: CorrectPaymentPreviewResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { payment, composed, today } = await correction(c, c.req.valid('json'));
      const fmt = (m: bigint) => formatMoney({ minor: m, currency: composed.currency });
      const { value, balances, eligible } = composed;
      return c.json(
        {
          customerId: composed.customerId,
          currency: composed.currency,
          amount: fmt(composed.amountMinor),
          allocations: value.allocations.map((a) => ({ receivableId: a.receivableId, amount: fmt(a.amountMinor) })),
          allocated: fmt(value.allocatedMinor),
          unallocated: fmt(value.unallocatedMinor),
          eligible: eligible.map((r) => ({ receivableId: r.id, projectId: r.projectId, agreementId: r.agreementId, origin: r.origin, dueDate: r.dueDate, gross: fmt(r.grossMinor), outstanding: fmt(outstandingMinor(r)), status: receivableStatus(r, today) })),
          balances: {
            receivables: balances.receivables.map((b) => ({ receivableId: b.receivableId, projectId: b.projectId, outstandingBefore: fmt(b.outstandingBefore), outstandingAfter: fmt(b.outstandingAfter), statusBefore: b.statusBefore, statusAfter: b.statusAfter })),
            projects: balances.projects.map((p) => ({ projectId: p.projectId, before: { outstanding: fmt(p.before.outstandingMinor), overdue: fmt(p.before.overdueMinor) }, after: { outstanding: fmt(p.after.outstandingMinor), overdue: fmt(p.after.overdueMinor) } })),
            customer: { before: { outstanding: fmt(balances.customer.before.outstandingMinor), overdue: fmt(balances.customer.before.overdueMinor) }, after: { outstanding: fmt(balances.customer.after.outstandingMinor), overdue: fmt(balances.customer.after.overdueMinor) } },
          },
          warnings: eligible.length === 0 ? ['NO_ELIGIBLE_RECEIVABLES' as const] : [],
          previewToken: composed.token,
          reversal: { paymentId: payment.id, number: payment.number, amount: fmt(payment.amountMinor), receivedOn: payment.receivedOn, receiptNumber: payment.receiptNumber, released: composed.released.map((a) => ({ receivableId: a.receivableId, amount: fmt(a.amountMinor) })) },
          receiptNumber: composed.receipt.value,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payments/{paymentId}/correct',
      tags: ['Payments'],
      summary: 'Correct a recorded payment in one call: the original reversed and the corrected payment recorded, together',
      description: `One transaction: the original is REVERSED (reversalReason the note, or the code; reversalReasonCode the code) and the corrected payment is recorded with replacesPaymentId, a new number and its allocations; or nothing is written. reasonCode is required, and OTHER needs a note (422 REASON_REQUIRED). The previewToken must match (409 PREVIEW_STALE otherwise, also when the original or a receivable changed while writing). A replay with the same Idempotency-Key returns the stored answer, a refusal included, so after a 409 send a new key. Answers both payments. Audits payment.corrected on the original, payment.recorded on the new one, and receivable.settled for each receivable it settles. ${CORRECT_RULES}`,
      security: [{ apiKey: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'payments.correct')] as const,
      request: { params: PaymentIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(CorrectPaymentRequestSchema) },
      responses: { 200: { description: 'Corrected', content: { 'application/json': { schema: CorrectPaymentResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const actor = moneyActorOf(c);
      const body = c.req.valid('json');
      // R5: checked before composing, so a missing reason is never a generic schema failure.
      const note = body.note?.trim() || null;
      if (!body.reasonCode || (body.reasonCode === 'OTHER' && !note)) throw validationError('REASON_REQUIRED', 'Say why: a reasonCode, and a note when it is OTHER', { field: body.reasonCode ? 'note' : 'reasonCode' });
      // Review 2: the statement and activity read this reason as a person's own undo and hide the payment.
      if (note === CAPTURE_UNDO_REASON) throw validationError('REASON_RESERVED', `"${CAPTURE_UNDO_REASON}" is reserved for a person undoing their own capture`, { field: 'note' });
      const reasonCode = body.reasonCode;
      const { organization, now, today, payment, composed } = await correction(c, body);
      if (!verifyPreviewToken(body.previewToken, composed.tokenParts)) throw stale('previewToken does not match this correction and the current balances; preview again');
      const before = new Map(composed.scope.map((r) => [r.id, r.status]));
      let result;
      try {
        result = await store.payments.correct(
          organization.id,
          payment.id,
          {
            expectedVersion: payment.version,
            reason: note ?? reasonCode,
            reasonCode,
            replacement: { ...keptFrom(payment, body.method), organizationId: organization.id, customerId: composed.customerId, currency: composed.currency, amountMinor: composed.amountMinor, receivedOn: composed.receivedOn, method: body.method, reference: composed.reference, receiptNumber: composed.receipt.value, notes: composed.notes, ...withholdingFields(composed.withholding), requestId: actor.requestId, createdByUserId: createdByOf(c), allocations: composed.value.allocations },
          },
          now,
        );
      } catch (err) {
        // R4: reversed in between → PAYMENT_NOT_POSTED; still POSTED at another version → PREVIEW_STALE.
        if (err instanceof StateConflict && err.reason === 'PAYMENT_NOT_POSTED') throw await paymentNotPosted(store, organization.id, await mustGetPayment(organization.id, payment.id));
        if (err instanceof StateConflict && err.reason === 'PAYMENT_HAS_REFUND') throw paymentHasRefund();
        // An invoice took what it paid at the same moment.
        if (err instanceof ForeignKeyViolation) await assertPaysNoInvoicedEntry(store, organization.id, payment.id);
        if (err instanceof StateConflict || err instanceof ForeignKeyViolation) throw stale('The payment changed since the preview; preview again');
        if (err instanceof InsufficientCapacity) throw new ApiError('CONFLICT', 'A receivable changed while the correction was being recorded; nothing was written, preview again', { reason: 'PREVIEW_STALE', entityId: err.entityId });
        if (err instanceof LockConflict) throw stale('A receivable was being changed at the same moment; nothing was written, preview again');
        throw err;
      }
      if (!result) throw new ApiError('NOT_FOUND', 'No such payment');
      const money = (minor: bigint) => formatMoney({ minor, currency: composed.currency });
      const replacement = result.payment;
      await audit(actor, 'payment.corrected', 'payment', payment.id, {
        replacementPaymentId: replacement.id,
        number: payment.number,
        replacementNumber: replacement.number,
        reasonCode,
        note,
        amount: { from: money(payment.amountMinor), to: money(replacement.amountMinor) },
        ...withheldMoved(payment, replacement, money),
        receivedOn: { from: payment.receivedOn, to: replacement.receivedOn },
        method: { from: payment.method, to: replacement.method },
        receiptNumber: replacement.receiptNumber,
        receiptNumberCarried: composed.receipt.carried,
        allocationsReleased: composed.released.length,
        allocations: result.allocations.length,
        unallocated: money(composed.value.unallocatedMinor),
      });
      // R9: the replacement has its own history, as POST /v1/payments writes it.
      await audit(actor, 'payment.recorded', 'payment', replacement.id, { number: replacement.number, customerId: composed.customerId, amount: money(replacement.amountMinor), currency: composed.currency, allocations: result.allocations.length, unallocated: money(composed.value.unallocatedMinor), replacesPaymentId: payment.id, ...(replacement.receiptNumber ? { receiptNumber: replacement.receiptNumber } : {}), ...(composed.receipt.carried ? { receiptNumberCarried: true } : {}) });
      // R9: only a receivable this correction settles (one the original had settled and the replacement pays again stays quiet).
      for (const r of await store.receivables.getByIds(organization.id, result.allocations.map((a) => a.receivableId))) {
        if (r.status === 'SETTLED' && before.get(r.id) !== 'SETTLED') await audit(actor, 'receivable.settled', 'receivable', r.id, { paymentId: replacement.id });
      }
      return c.json({ reversed: await viewOf(organization.id, result.reversed, today), payment: await viewOf(organization.id, replacement, today) }, 200);
    },
  );

  // ---- MUT-2763: what the client withheld at source, set on a payment already recorded ----
  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/payments/{paymentId}/withholding',
      tags: ['Payments'],
      summary: 'Set, change or remove the tax withheld at source on a payment recorded in MTB3A',
      description:
        'For a person correcting a payment they may reverse: on a profile they own, one recorded here that pays only entries recorded here; on a firm whose money MTB3A owns, by role. In one transaction the original is REVERSED and the same payment is recorded again (replacesPaymentId, a new number) with the whole `amount` and its withheld part. It pays the same entries: more money tops them up to what they owe, less leaves the last one short. Everything else stays, its bank statement row included. 409 HAS_DOCUMENT when an issued receipt or invoice-receipt stands on it, or an invoice took an entry it paid; 422 PAYMENT_NOT_CORRECTABLE for one by cheque, marked not for invoice, or with no client; 422 NOTHING_TO_CORRECT when nothing changes. Malafat corrects its own through POST /v1/payments/{paymentId}/correct. Since 1.669.0-mut2763.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('payments:write'), ifMatch(), idempotent(store, 'payments.withholding')] as const,
      request: { params: PaymentIdParamSchema, headers: IfMatchHeaderSchema.merge(IdempotencyHeaderSchema), body: jsonBody(SetPaymentWithholdingRequestSchema) },
      responses: { 200: { description: 'Both payments', content: { 'application/json': { schema: CorrectPaymentResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const { organization, user, membershipRole, writerOfRecord } = auth;
      const byRole = roleDecidesMoney(auth);
      if (byRole ? !(mtb3aOwnsFirmMoney(auth) && mayCorrectMoney(organization, user.id, membershipRole, auth, 'received')) : !isOwnProfile(organization, user.id, membershipRole)) {
        throw byRole && writerOfRecord === 'MALAFAT' ? writeRefusal('payments', writerOfRecord, membershipRole) : notOwner();
      }
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const payment = await mustGetPayment(organization.id, c.req.valid('param').paymentId);
      if (payment.origin === 'ISSUED_DOCUMENT') await assertNoMoneyDocument(store, organization.id, payment.id);
      if (payment.origin !== 'CAPTURE') throw new ApiError('NOT_FOUND', 'No such payment');
      const released = (await store.payments.listAllocations(organization.id, payment.id)).map((a) => ({ receivableId: a.receivableId, amountMinor: a.amountMinor }));
      const entries = await store.receivables.getByIds(organization.id, [...new Set(released.map((a) => a.receivableId))]);
      assertNoInvoicedEntry(entries);
      if (!byRole && entries.some((r) => r.origin !== 'ADJUSTMENT')) throw new ApiError('NOT_FOUND', 'No such payment');
      if (payment.status !== 'POSTED') throw await paymentNotPosted(store, organization.id, payment);
      if (payment.version !== c.get('expectedVersion')) throw versionMismatch(payment.version);
      await assertNoMoneyDocument(store, organization.id, payment.id);
      if (payment.customerId === null || !(await captureCorrectable(store, organization.id, payment))) throw validationError('PAYMENT_NOT_CORRECTABLE', 'Reverse this payment and record it again instead', { paymentId: payment.id });

      const body = c.req.valid('json');
      await assertWithholdingOn(store, organization.id, c.get('withholdingTax'), body.withholding);
      const currency = payment.currency as Currency;
      const amountMinor = body.amount === undefined ? payment.amountMinor : parseAmount(body.amount, currency);
      if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
      const withholding = carriedWithholding(body.withholding, payment, amountMinor, (text) => parseAmount(text, currency, 'withholding.amount'));
      if (amountMinor === payment.amountMinor && sameWithholding(withholding, payment)) throw validationError('NOTHING_TO_CORRECT', 'This correction changes nothing on the payment', { paymentId: payment.id });

      const capacity = new Map(entries.map((r) => [r.id, outstandingOf(r)]));
      for (const a of released) capacity.set(a.receivableId, (capacity.get(a.receivableId) ?? 0n) + a.amountMinor);
      const allocations = sameEntries(amountMinor, payment.amountMinor, released, capacity);
      let result;
      try {
        result = await store.payments.correct(
          organization.id,
          payment.id,
          {
            expectedVersion: payment.version,
            reason: 'ENTERED_BY_MISTAKE',
            reasonCode: 'ENTERED_BY_MISTAKE',
            replacement: { ...keptFrom(payment, payment.method), organizationId: organization.id, customerId: payment.customerId, currency, amountMinor, receivedOn: payment.receivedOn, method: payment.method, reference: payment.reference, receiptNumber: payment.receiptNumber, notes: payment.notes, ...withholdingFields(withholding), requestId: c.get('requestId'), createdByUserId: payment.createdByUserId, allocations },
          },
          now,
        );
      } catch (err) {
        if (err instanceof StateConflict && err.reason === 'PAYMENT_NOT_POSTED') throw await paymentNotPosted(store, organization.id, await mustGetPayment(organization.id, payment.id));
        if (err instanceof StateConflict && err.reason === 'PAYMENT_HAS_REFUND') throw paymentHasRefund();
        // An invoice took what it paid at the same moment.
        if (err instanceof ForeignKeyViolation) await assertPaysNoInvoicedEntry(store, organization.id, payment.id);
        if (err instanceof StateConflict || err instanceof InsufficientCapacity || err instanceof LockConflict) throw versionMismatch((await mustGetPayment(organization.id, payment.id)).version);
        throw err;
      }
      if (!result) throw new ApiError('NOT_FOUND', 'No such payment');
      const { payment: replacement } = result;
      const actor = principalActorOf(c);
      const money = (minor: bigint) => formatMoney({ minor, currency });
      await audit(actor, 'payment.corrected', 'payment', payment.id, { replacementPaymentId: replacement.id, number: payment.number, replacementNumber: replacement.number, reasonCode: 'ENTERED_BY_MISTAKE', amount: { from: money(payment.amountMinor), to: money(replacement.amountMinor) }, ...withheldMoved(payment, replacement, money) });
      await audit(actor, 'payment.recorded', 'payment', replacement.id, { number: replacement.number, customerId: payment.customerId, amount: money(replacement.amountMinor), currency, allocations: result.allocations.length, replacesPaymentId: payment.id });
      const wasSettled = new Set(entries.filter((r) => r.status === 'SETTLED').map((r) => r.id));
      for (const r of await store.receivables.getByIds(organization.id, result.allocations.map((a) => a.receivableId))) {
        if (r.status === 'SETTLED' && !wasSettled.has(r.id)) await audit(actor, 'receivable.settled', 'receivable', r.id, { paymentId: replacement.id });
      }
      return c.json({ reversed: await viewOf(organization.id, result.reversed, today), payment: await viewOf(organization.id, replacement, today) }, 200);
    },
  );

  return app;
}

/**
 * MUT-223: the payment half of both re-date routes — PATCH /v1/payments/{id}, and PATCH /v1/income/{id} on a Received
 * entry. The caller has already checked the profile (`isOwnProfile`) and the payment (`isOwnCapture`); the version is
 * checked against that read, so its `receivedOn` is exactly the date the audit row says was replaced. `notFound` is the
 * caller's own 404, so a row undone mid-request answers in that route's words.
 */
export async function redateOwnCapture(store: LedgerStore, c: Context<AppEnv>, payment: PaymentRecord, receivedOn: IsoDate, notFound: () => ApiError): Promise<PaymentRecord> {
  const auth = sessionAuth(c);
  const { organization, user } = auth;
  const expected = c.get('expectedVersion');
  if (payment.version !== expected) throw versionMismatch(payment.version);
  const result = await store.payments.redateCapture(organization.id, payment.id, user.id, expected, receivedOn, c.get('now')(), roleDecidesMoney(auth));
  if (result.kind === 'not_found') throw notFound();
  if (result.kind === 'stale') throw versionMismatch(result.record.version);
  await store.audit.append({
    organizationId: organization.id,
    actorType: 'USER',
    actorId: user.id,
    action: PAYMENT_REDATED,
    entityType: 'payment',
    entityId: payment.id,
    metadata: { from: payment.receivedOn, to: receivedOn, version: result.record.version },
    requestId: c.get('requestId'),
  });
  return result.record;
}

/** MUT-1472 (ADR-482): which bank account a POSTED payment went into, under redateOwnCapture's who-may rule. */
export async function setOwnCaptureAccount(store: LedgerStore, c: Context<AppEnv>, payment: PaymentRecord, requested: string | null, expected: number, notFound: () => ApiError): Promise<PaymentRecord> {
  const auth = sessionAuth(c);
  const { organization, user } = auth;
  if (payment.version !== expected) throw versionMismatch(payment.version);
  const paymentAccountId = (await resolvePaymentAccount(store, organization.id, 'income', payment.method, requested, { defaultWhenAbsent: false })) ?? null;
  const result = await store.payments.setPaymentAccount(organization.id, payment.id, user.id, expected, paymentAccountId, c.get('now')(), roleDecidesMoney(auth));
  if (result.kind === 'not_found') throw notFound();
  if (result.kind === 'stale') throw versionMismatch(result.record.version);
  await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.account_set', entityType: 'payment', entityId: payment.id, metadata: { named: paymentAccountId !== null, version: result.record.version }, requestId: c.get('requestId') });
  return result.record;
}

const LOOKALIKES_SHOWN = 5;

/** MUT-2560: a recorded payment as the question shows it. */
async function lookalikeView(store: LedgerStore, p: PaymentRecord) {
  const [customer, project, document] = await Promise.all([
    p.customerId ? store.customers.getById(p.organizationId, p.customerId) : null,
    p.projectId ? store.projects.getById(p.organizationId, p.projectId) : null,
    store.issuing.moneyDocumentOn(p.organizationId, p.id),
  ]);
  const money = (minor: bigint) => formatMoney({ minor, currency: p.currency as Currency });
  return {
    id: p.id,
    number: p.number,
    amount: money(p.amountMinor),
    withheld: money(p.withheldMinor ?? 0n),
    unallocated: money(p.amountMinor - p.allocatedMinor),
    currency: p.currency as Currency,
    receivedOn: p.receivedOn,
    method: p.method,
    customer: customer ? { id: customer.id, name: customer.name } : null,
    project: project ? { id: project.id, name: project.name } : null,
    recordedIn: recordedIn(p),
    onStatement: Boolean(p.statementConfirmId ?? p.statementLinkConfirmId),
    document: document ? { number: document.number, docType: document.docType } : null,
    version: p.version,
  };
}

/**
 * MUT-2787: what a corrected payment keeps of the original's own. One recorded in MTB3A stays one, with its matter, where
 * it was captured and, while the method is the same, the bank account it went into. Malafat's carries none of these.
 */
function keptFrom(payment: PaymentRecord, method: PaymentRecord['method']): Pick<CreatePaymentInput, 'projectId' | 'origin' | 'captureSource' | 'paymentAccountId'> {
  if (payment.origin !== 'CAPTURE') return { projectId: null, origin: 'INTEGRATION', captureSource: null };
  return { projectId: payment.projectId, origin: 'CAPTURE', captureSource: payment.captureSource, paymentAccountId: method === payment.method ? (payment.paymentAccountId ?? null) : null };
}

/** MUT-2763: the withheld part in a correction's audit row, when it moved. */
function withheldMoved(from: PaymentRecord, to: PaymentRecord, money: (minor: bigint) => string) {
  const [a, b] = [from.withheldMinor ?? 0n, to.withheldMinor ?? 0n];
  return a === b ? {} : { withheld: { from: money(a), to: money(b) } };
}

const NO_ACCOUNTS: ReadonlyMap<string, PaymentAccountSummary> = new Map();

function stale(message: string): ApiError {
  return new ApiError('CONFLICT', message, { reason: 'PREVIEW_STALE' });
}

function alreadyReversed(payment: PaymentRecord): ApiError {
  return new ApiError('CONFLICT', 'This payment is already reversed', { reason: 'ALREADY_REVERSED', reversedAt: payment.reversedAt?.toISOString() ?? null });
}

/** MUT-481 (D3, review R6): normalized in the handler, so a bad value is RECEIPT_NUMBER_INVALID, not a schema failure. */
function receiptNumberOf(raw: string | null): string | null {
  const result = normalizeReceiptNumber(raw);
  if (!result.ok) throw validationError('RECEIPT_NUMBER_INVALID', 'receiptNumber must be 1–64 characters with no control characters; send null for none', { field: 'receiptNumber' });
  return result.value;
}
