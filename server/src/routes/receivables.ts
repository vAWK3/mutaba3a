import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { actorOf, lazyPostingOf, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { assertIsoDate, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { ApiError } from '../errors.js';
import { idempotent, paymentRequestKey } from '../idempotency.js';
import { writeRefusal } from '../auth/writability.js';
import { assertNoInvoiceDocument } from '../payments/document-guard.js';
import { isOwnProfile, mayCorrectMoney, pastMoneyDate } from '../income/compose.js';
import { notOwner } from '../personal-profile.js';
import { formatMoney, type Currency } from '../money.js';
import { checkCredit, splitCredit } from '../payments/credit.js';
import { InsufficientCapacity, LockConflict } from '../repositories/memory.js';
import type { LedgerStore, ReceivableRecord } from '../repositories/ports.js';
import {
  CreditRequestSchema,
  CreditResponseSchema,
  CreditsResponseSchema,
  ListReceivablesQuerySchema,
  ReceivableIdParamSchema,
  ReceivablePageSchema,
  ReceivableSchema,
  SettleReceivableRequestSchema,
  SettleReceivableResponseSchema,
} from '../schemas.js';
import { outstandingMinor, serializeAllocation, serializeCredit, serializePayment, serializeReceivable } from '../serializers.js';
import { conflictResponse, encodeNextCursor, errorResponses, IdempotencyHeaderSchema, notFoundResponse, toPageRequest, validationResponse } from './shared.js';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });

/**
 * MUT-65 / MUT-709 / MUT-661: one payment against a captured Owed, with its one allocation. The settle route and the
 * settle-and-issue route (ADR-280) both run exactly this; `earlier` is true when the Idempotency-Key had already
 * recorded the payment (a retry after a 5xx), so nothing new was recorded.
 */
export async function settleOwed(
  store: LedgerStore,
  c: Context<AppEnv>,
  receivable: ReceivableRecord,
  body: z.infer<typeof SettleReceivableRequestSchema>,
): Promise<{ receivable: ReturnType<typeof serializeReceivable>; payment: ReturnType<typeof serializePayment>; earlier: boolean }> {
  const { organization, user } = sessionAuth(c);
  const now = c.get('now')();
  const today = todayFor(organization, now);
  const currency = receivable.currency as Currency;
      // MUT-709: an earlier attempt of this request recorded the payment and then failed (a 5xx releases the key): answer
      // with that payment, before the outstanding check it would now fail, and record nothing.
      const clientRequestKey = paymentRequestKey(c);
      const earlier = clientRequestKey ? await store.payments.findByClientRequestKey(organization.id, clientRequestKey) : null;
      if (earlier) {
        const allocations = (await store.payments.listAllocations(organization.id, earlier.id)).map((a) => serializeAllocation(a, receivable, currency, today));
        return { receivable: serializeReceivable(receivable, today), payment: serializePayment(earlier, allocations, null, { userId: user.id, displayName: user.displayName }), earlier: true };
      }
      const outstanding = receivable.deletedAt ? 0n : outstandingMinor(receivable);
      if (outstanding <= 0n) throw validationError('RECEIVABLE_NOT_OPEN', 'Nothing is outstanding on this receivable');
      const amountMinor = body.amount ? parseAmount(body.amount, currency) : outstanding;
      if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
      if (amountMinor > outstanding) {
        throw validationError('ALLOCATION_EXCEEDS_OUTSTANDING', 'The amount exceeds what is outstanding on this receivable', { outstanding: formatMoney({ minor: outstanding, currency }) });
      }
      const paidAt = body.paidAt ? pastMoneyDate(body.paidAt, today, 'paidAt') : today;
      const requestId = c.get('requestId');

      let created;
      try {
        created = await store.payments.create(
          {
            organizationId: organization.id,
            customerId: receivable.customerId,
            projectId: receivable.projectId,
            currency,
            amountMinor,
            receivedOn: paidAt,
            method: body.method ?? 'CASH',
            reference: null,
            receiptNumber: null,
            notes: null,
            replacesPaymentId: null,
            requestId,
            createdByUserId: user.id,
            // MUT-61: a person settling their own Owed is a capture too (matches the migration's backfill rule).
            origin: 'CAPTURE',
            captureSource: body.captureSource ?? null,
            allocations: [{ receivableId: receivable.id, amountMinor }],
            clientRequestKey,
          },
          now,
        );
      } catch (err) {
        // The FOR UPDATE re-read found the capacity gone: another settle landed between our read and this write.
        if (err instanceof InsufficientCapacity || err instanceof LockConflict) throw new ApiError('CONFLICT', 'The receivable changed while settling; re-read and retry', { reason: 'VERSION_MISMATCH' });
        throw err;
      }
      const settled = await store.receivables.getById(organization.id, receivable.id);
      if (!settled) throw new ApiError('INTERNAL', 'The receivable vanished mid-settle');

      const metadata = { number: created.payment.number, receivableId: receivable.id, amount: formatMoney({ minor: amountMinor, currency }), currency, ...(body.captureSource ? { captureSource: body.captureSource } : {}) };
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.recorded', entityType: 'payment', entityId: created.payment.id, metadata, requestId });
      if (settled.status === 'SETTLED') {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'receivable.settled', entityType: 'receivable', entityId: receivable.id, metadata: { paymentId: created.payment.id }, requestId });
      }

      const allocationViews = created.allocations.map((a) => serializeAllocation(a, settled, currency, today));
      return { receivable: serializeReceivable(settled, today), payment: serializePayment(created.payment, allocationViews, null, { userId: user.id, displayName: user.displayName }), earlier: false };
}

/** /v1/receivables — what is owed, with statuses computed in the organization timezone (M3 brief §2.3). */
export function receivableRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receivables',
      tags: ['Receivables'],
      summary: 'List receivables',
      description: 'Posted items only. Dated installments and retainer charges whose date has arrived are posted before the list is read.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { query: ListReceivablesQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: ReceivablePageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const q = c.req.valid('query');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      const page = await store.receivables.list(
        organization.id,
        {
          ...(q.customerId ? { customerId: q.customerId } : {}),
          ...(q.projectId ? { projectId: q.projectId } : {}),
          ...(q.currency ? { currency: q.currency } : {}),
          ...(q.status ? { status: q.status } : {}),
          ...(q.dueBefore ? { dueBefore: q.dueBefore } : {}),
          ...(q.dueAfter ? { dueAfter: q.dueAfter } : {}),
        },
        toPageRequest(q),
      );
      return c.json({ items: page.items.map((r) => serializeReceivable(r, today)), nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receivables/{receivableId}',
      tags: ['Receivables'],
      summary: 'Get a receivable',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { params: ReceivableIdParamSchema },
      responses: { 200: { description: 'The receivable', content: { 'application/json': { schema: ReceivableSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const today = todayFor(organization, c.get('now')());
      const receivable = await store.receivables.getById(organization.id, c.req.valid('param').receivableId);
      if (!receivable) throw new ApiError('NOT_FOUND', 'No such receivable');
      return c.json(serializeReceivable(receivable, today), 200);
    },
  );

  // ---- credits (M4 brief decision 5) ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/{receivableId}/credits',
      tags: ['Receivables'],
      summary: 'Credit a posted receivable without changing its posted figures',
      description: 'Append-only. outstanding = gross − paid − credited; the credit’s VAT share is split at the receivable’s frozen rate and treatment. A credit beyond the outstanding is refused with 422 CREDIT_EXCEEDS_OUTSTANDING (what was paid is not refunded by a credit). This is the explicit adjustment the supplement safeguard, a waived-but-posted retainer month and the archive guard point to. MUT-453: a session or device session may credit on a profile the person owns (its creator or a co-owner; otherwise 403 READ_ONLY_PROFILE, reason NOT_OWNER), and only an amount owed a person recorded (origin ADJUSTMENT); any other is 404. A person’s effectiveDate is not after today nor more than ten years back (422 DATE_INVALID). MUT-712: on a Malafat firm the role decides (a Partner credits Owed, 403 READ_ONLY_PROFILE with details.role otherwise), whichever app recorded it, and an Owed an invoice stands on is 409 HAS_DOCUMENT; Malafat reaches it as the person with its delegated token.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'receivables.credit')] as const,
      request: { params: ReceivableIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(CreditRequestSchema) },
      responses: { 201: { description: 'Credited', content: { 'application/json': { schema: CreditResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const actor = actorOf(c);
      // MUT-453 (D1, owner-only, qa-reconcile): as reverse; checked before any lookup.
      if (actor.actorType === 'USER') {
        const { user, membershipRole, writerOfRecord } = sessionAuth(c);
        // MUT-712: on a Malafat firm the role decides (Owed is a Partner's); elsewhere the owner rule.
        if (writerOfRecord === 'MALAFAT') {
          if (!mayCorrectMoney(organization, user.id, membershipRole, writerOfRecord, 'owed')) throw writeRefusal('payments', writerOfRecord, membershipRole);
        } else if (!isOwnProfile(organization, user.id, membershipRole)) throw notOwner();
      }
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const receivable = await store.receivables.getById(organization.id, c.req.valid('param').receivableId);
      // MUT-453 (review D5): a person credits only what a person recorded; a disconnected Malafat firm's installments and
      // retainer charges stay Malafat's (the same rule settle keeps below).
      if (!receivable || (actor.actorType === 'USER' && receivable.origin !== 'ADJUSTMENT')) throw new ApiError('NOT_FOUND', 'No such receivable');
      // MUT-712: a person's credit never touches an Owed an invoice stands on; the partner's credit note is the way.
      if (actor.actorType === 'USER') await assertNoInvoiceDocument(store, organization.id, receivable.id);
      const currency = receivable.currency as Currency;
      const amountMinor = parseAmount(body.amount, currency);
      // MUT-453 (review fix): a person's credit is dated like any money they record (not after today, ten-year floor,
      // ADR-086); Malafat's key keeps its own dating.
      const effectiveDate = !body.effectiveDate ? today : actor.actorType === 'USER' ? pastMoneyDate(body.effectiveDate, today, 'effectiveDate') : assertIsoDate(body.effectiveDate, 'effectiveDate');
      const check = checkCredit({ amountMinor, outstandingMinor: outstandingMinor(receivable), status: receivable.status });
      if (!check.ok) {
        throw validationError(check.reason, check.reason === 'CREDIT_EXCEEDS_OUTSTANDING' ? 'The credit exceeds what is outstanding on this receivable' : check.reason === 'RECEIVABLE_NOT_OPEN' ? 'Nothing is outstanding on this receivable' : 'amount must be positive', {
          ...(check.outstandingMinor !== undefined ? { outstanding: formatMoney({ minor: check.outstandingMinor, currency }) } : {}),
        });
      }
      const split = splitCredit({ amountMinor, treatment: receivable.vatTreatment, rateBasisPoints: receivable.vatRateBasisPoints });
      let result;
      try {
        result = await store.receivables.credit(organization.id, receivable.id, { amountMinor: split.amountMinor, netMinor: split.netMinor, vatMinor: split.vatMinor, reason: body.reason, reasonCode: body.reasonCode ?? null, effectiveDate, requestId: c.get('requestId') }, now);
      } catch (err) {
        if (err instanceof InsufficientCapacity) throw new ApiError('CONFLICT', 'The receivable changed while crediting; re-read and retry', { reason: 'VERSION_MISMATCH' });
        throw err;
      }
      if (!result) throw new ApiError('NOT_FOUND', 'No such receivable');
      await store.audit.append({ organizationId: organization.id, ...actor, action: 'receivable.credited', entityType: 'receivable', entityId: receivable.id, metadata: { creditId: result.credit.id, amount: body.amount, reason: body.reason, ...(body.reasonCode ? { reasonCode: body.reasonCode } : {}), settled: result.receivable.status === 'SETTLED' }, requestId: c.get('requestId') });
      return c.json({ receivable: serializeReceivable(result.receivable, today), credit: serializeCredit(result.credit, currency) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receivables/{receivableId}/credits',
      tags: ['Receivables'],
      summary: 'The credits on a receivable, newest first',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { params: ReceivableIdParamSchema },
      responses: { 200: { description: 'Credits', content: { 'application/json': { schema: CreditsResponseSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const today = todayFor(organization, c.get('now')());
      const receivable = await store.receivables.getById(organization.id, c.req.valid('param').receivableId);
      if (!receivable) throw new ApiError('NOT_FOUND', 'No such receivable');
      const credits = await store.receivables.listCredits(organization.id, receivable.id);
      return c.json({ receivable: serializeReceivable(receivable, today), credits: credits.map((x) => serializeCredit(x, receivable.currency)) }, 200);
    },
  );

  // ---- settle (MUT-65): a personal profile's own receivable, no preview/allocation dance ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/{receivableId}/settle',
      tags: ['Receivables'],
      summary: 'Settle a receivable directly, with one payment and one allocation',
      description:
        'For a session\'s own captures, not Malafat\'s multi-receivable allocation UI: amount defaults to the full outstanding amount; paidAt defaults to today and may not be later than today and not more than ten years before it (MUT-227), matching the rule ADR-038 ports to the server for this new surface — paidAt is never set directly, it comes from the payment this creates. Only an entry captured through POST /v1/income (origin ADJUSTMENT) can be settled here; any other receivable answers 404. An Owed an issued tax invoice owns is paid by issuing a receipt (POST /v1/receivables/{id}/settle-and-issue, MUT-661). An entry dated after today (MUT-392) may be settled: from that payment it counts in every figure (D2, counts once money moves). MUT-709: a retry with the same Idempotency-Key after a 5xx answers with the payment the earlier attempt recorded, never a second one.',
      security: [{ session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'receivables.settle')] as const,
      request: { params: ReceivableIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(SettleReceivableRequestSchema) },
      responses: { 201: { description: 'Settled (or partially)', content: { 'application/json': { schema: SettleReceivableResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const body = c.req.valid('json');
      const receivable = await store.receivables.getById(organization.id, c.req.valid('param').receivableId);
      // Only ever an app-captured "Owed" (origin ADJUSTMENT). An INSTALLMENT or RETAINER_CHARGE belongs to
      // Malafat's allocation engine, and a disconnected integration would otherwise hand this session
      // payments:write over that whole historical ledger. 404, not 403 — same non-leaking discipline as
      // DELETE /v1/income/{id} (routes/income.ts).
      if (!receivable || receivable.origin !== 'ADJUSTMENT') throw new ApiError('NOT_FOUND', 'No such receivable');
      const { payment, receivable: settled } = await settleOwed(store, c, receivable, body);
      return c.json({ receivable: settled, payment }, 201);
    },
  );

  return app;
}
