import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { owedVatRateOf } from '../income/owed-vat.js';
import { moneyRoleOf, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { mayRecordMoney } from '../auth/money-roles.js';
import { writeRefusal } from '../auth/writability.js';
import { assertIsoDate, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { dueDateAfterRedate, incomeCaptureRulesFor, incomeMoneyDate, isOwnCapture, isOwnProfile, mayCorrectMoney, mtb3aOwnsFirmMoney, owedDueDate, owedVatFields, redateTo, resolveIncomeLinks, roleDecidesMoney } from '../income/compose.js';
import { ifMatch } from '../if-match.js';
import { OWED_REDATED } from './audit.js';
import { redateOwnCapture, setOwnCaptureAccount } from './payments.js';
import { resolvePaymentAccount } from '../payment-accounts/compose.js';
import { ApiError } from '../errors.js';
import { formatMoney, type Currency } from '../money.js';
import { loggedAtOf } from '../expenses/streak.js';
import { assertSameRequest, idempotent, paymentRequestKey } from '../idempotency.js';
import { assertNoInvoiceDocument, assertNoMoneyDocument } from '../payments/document-guard.js';
import { CAPTURE_UNDO_REASON, type LedgerStore, type PaymentRecord } from '../repositories/ports.js';
import { isYou } from '../personal-profile.js';
import { moneyFields } from '../regular-items/money-in.js';
import { CreateIncomeRequestSchema, IfMatchHeaderSchema, IncomeCaptureResponseSchema, IncomeIdParamSchema, IncomeResponseSchema, UpdateIncomeRequestSchema } from '../schemas.js';
import { serializeIncomeEntry } from '../serializers.js';
import { chequeFromBody, chequeOf } from '../cheques/service.js';
import { nextStepFor } from '../issuing/next-step-store.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { DELEGATED_CAPTURE_SOURCE } from '../auth/delegation.js';

// MUT-64: a device session is the same 'session' principal, so it reaches every route a cookie session does.
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const noContent = { 204: { description: 'Done' } } as const;

/**
 * /v1/income — Received or Owed, captured directly by the signed-in person
 * (MUT-65). Session-only: Malafat has its own, richer payment/allocation
 * routes and never needs this simplified contract. Both routes stand on the
 * `capture` row (MUT-61), held on every hosted profile; what a profile then
 * allows is `incomeCaptureRulesFor` — on a Malafat-fed one, Received for a
 * linked client only, and Owed is refused as the payments row's write.
 */
const notHere = () => validationError('MONEY_KIND_NOT_HERE', 'What the money is and who it came from are said about money received on your own You', { field: 'moneyKind' });

export function incomeRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/income',
      tags: ['Income'],
      summary: 'Capture money received or owed, directly — no agreement, no allocation dance',
      description:
        'What a profile allows is published per profile as `income` on GET /v1/me. On a personal profile Received can stand alone with no client; Owed requires one (explicit or resolved from projectId), else 422 CUSTOMER_REQUIRED_FOR_OWED. On a Malafat-fed profile (MUT-61) Received needs a client Malafat has linked — 422 CUSTOMER_REQUIRED / CUSTOMER_NOT_LINKED otherwise — and is stored unallocated (origin CAPTURE) for Malafat to allocate; Owed is 403 READ_ONLY_PROFILE there. Owed is written as a Receivable (origin ADJUSTMENT), always OUT_OF_SCOPE VAT; its dueDate defaults to EOM_15 of occurredOn; an explicit one may not be before occurredOn nor more than ten years ahead (422 DATE_INVALID, field dueDate). occurredOn is not more than ten years before today (MUT-227); a Received one may not be later than today, an Owed one may be up to ten years after it (MUT-392), 422 DATE_INVALID with details.bound past or future. MUT-709: a Received capture retried with the same Idempotency-Key after a 5xx answers with the payment the earlier attempt recorded (without receivedCount), never a second one.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('capture:write'), idempotent(store, 'income.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateIncomeRequestSchema) },
      responses: { 201: { description: 'Captured', content: { 'application/json': { schema: IncomeCaptureResponseSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const { organization, user, writerOfRecord, via } = auth;
      const membershipRole = moneyRoleOf(auth);
      const body = c.req.valid('json');
      // MUT-2622 (ADR-796): a kind and a payer are a person's own money in; a business keeps its words.
      if ((body.moneyKind !== undefined || body.payer !== undefined) && (!c.get('moneyIn') || body.kind !== 'received' || !isYou(organization, user.id))) throw notHere();
      const rules = incomeCaptureRulesFor(writerOfRecord, membershipRole);
      // Owed is the payments row's write (a Receivable); on a Malafat firm the role decides (MUT-712), refused before anything else.
      if (body.kind === 'owed' && !rules.owed) throw writeRefusal('payments', writerOfRecord, membershipRole);
      if (body.kind === 'received' && !rules.received) throw writeRefusal('capture', writerOfRecord, membershipRole);
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const occurredOn = incomeMoneyDate(body.occurredOn, body.kind, today, 'occurredOn');
      const amountMinor = parseAmount(body.amount, body.currency);
      if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
      const links = await resolveIncomeLinks(store, organization.id, body.kind, { customerId: body.customerId ?? null, projectId: body.projectId ?? null }, body.currency, rules);

      // MUT-1957 (ADR-558): Skip (a private sale) names money received with no customer; with a customer, or on Owed, it means nothing.
      if (body.skipCustomer && (body.kind !== 'received' || links.customerId)) throw validationError('SKIP_WITH_CUSTOMER', 'Skip applies only to money received with no customer', { field: 'skipCustomer' });
      const nextOf = (paymentId: string) => nextStepFor(store, c, { paymentId, customerId: links.customerId, skipCustomer: body.skipCustomer === true, attempt: { status: 'none' }, ...(body.offerAfterSaving === false ? { offerAfterSaving: false } : {}) });
      const metadata = { amount: body.amount, currency: body.currency, customerId: links.customerId, projectId: links.projectId, ...(body.kind === 'received' ? { origin: 'CAPTURE' } : {}), ...(body.captureSource ? { captureSource: body.captureSource } : {}) };

      if (body.kind === 'received' && body.pricesIncludeVat !== undefined) throw validationError('VAT_MODE_ON_RECEIVED', 'pricesIncludeVat applies to Owed only', { field: 'pricesIncludeVat' });
      if (body.kind === 'received') {
        // MUT-709: an earlier attempt of this request recorded it and then failed (a 5xx releases the key): answer with
        // that payment and record nothing. receivedCount is left out: it is the count right after a new capture.
        const request = paymentRequestKey(c);
        const clientRequestKey = request?.value ?? null;
        const earlier = request ? await store.payments.findByClientRequestKey(organization.id, { prefix: request.prefix }) : null;
        assertSameRequest(request, earlier?.clientRequestKey);
        if (earlier) return c.json({ ...serializeIncomeEntry({ kind: 'received', payment: earlier }), ...(isYou(organization, user.id) ? moneyFields(earlier) : {}), ...(await chequeField(store, organization.id, earlier.id, body.cheque !== undefined)), next: await nextOf(earlier.id) }, 201);
        const method = body.method ?? 'CASH';
        // MUT-1443: a cheque's details, saved with the payment in one write.
        const cheque = await chequeFromBody(c, store, organization.id, method, body.cheque, occurredOn, today);
        // MUT-1472: the bank account it went into; absent takes the BANK default for a card or bank payment.
        const paymentAccountId = await resolvePaymentAccount(store, organization.id, 'income', method, body.paymentAccountId, { defaultWhenAbsent: true });
        const { payment, postedCount } = await store.payments.capture(
          {
            organizationId: organization.id,
            customerId: links.customerId,
            projectId: links.projectId,
            currency: body.currency,
            amountMinor,
            receivedOn: occurredOn,
            method,
            notes: body.notes ?? null,
            ...(paymentAccountId ? { paymentAccountId } : {}),
            ...(cheque ? { cheque } : {}),
            requestId: c.get('requestId'),
            createdByUserId: user.id,
            // MUT-596: Malafat acting as the person reads "(via Malafat)".
            captureSource: via ? DELEGATED_CAPTURE_SOURCE : (body.captureSource ?? null),
            clientRequestKey,
            ...(body.moneyKind ? { moneyKind: body.moneyKind } : {}),
            ...(body.payer ? { payer: body.payer } : {}),
          },
          // MUT-339 (S4): kept as when it was logged on the phone, within 48 hours.
          loggedAtOf(body.capturedAt, now),
        );
        // MUT-1956 (S3b, ADR-705): Skip is remembered, so the private sale waits in To issue and Issue all may issue it.
        if (body.skipCustomer) await store.payments.markPrivateSale(organization.id, payment.id, now);
        // MUT-1957: what the person is told next, kept in the audit so it answers "what was this person told".
        const next = await nextOf(payment.id);
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'income.received', entityType: 'payment', entityId: payment.id, metadata: { ...metadata, nextState: next.state }, requestId: c.get('requestId') });
        return c.json({ ...serializeIncomeEntry({ kind: 'received', payment }), ...moneyFields(payment), ...(await chequeField(store, organization.id, payment.id, cheque !== undefined)), receivedCount: postedCount, next }, 201);
      }

      if (body.cheque !== undefined) throw validationError('CHEQUE_METHOD_MISMATCH', 'Owed money has no cheque yet', { field: 'cheque' });

      if (body.paymentAccountId) throw validationError('ACCOUNT_KIND_MISMATCH', 'Owed money has no bank account yet', { field: 'paymentAccountId' });
      if (!links.customerId) throw new ApiError('INTERNAL', 'resolveIncomeLinks guarantees a customerId for owed');
      const dueDate = owedDueDate(body.dueDate, occurredOn, today);
      // MUT-2028 (ADR-621): VAT included or Plus VAT, on a profile that charges VAT; otherwise today's Owed (no VAT).
      const vatRate = body.pricesIncludeVat === undefined ? null : await owedVatRateOf(store, organization, occurredOn);
      const vat = owedVatFields(amountMinor, { vatRateBasisPoints: vatRate, ...(body.pricesIncludeVat !== undefined ? { pricesIncludeVat: body.pricesIncludeVat } : {}) });
      const created = await store.receivables.createAdjustment(
        {
          organizationId: organization.id,
          customerId: links.customerId,
          projectId: links.projectId,
          currency: body.currency,
          netMinor: vat.netMinor,
          vatMinor: vat.vatMinor,
          grossMinor: vat.grossMinor,
          vatTreatment: vat.vatTreatment,
          vatRateBasisPoints: vat.vatRateBasisPoints,
          pricesIncludeVat: vat.pricesIncludeVat,
          title: body.title ?? null,
          dueDate,
          postingDate: occurredOn,
          postedAt: now,
          createdByUserId: user.id,
          requestId: c.get('requestId'),
        },
        loggedAtOf(body.capturedAt, now),
      );
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'income.owed', entityType: 'receivable', entityId: created.id, metadata, requestId: c.get('requestId') });
      return c.json(serializeIncomeEntry({ kind: 'owed', receivable: created }), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/income/{incomeId}',
      tags: ['Income'],
      summary: 'Undo an income entry this session created',
      description:
        '204 again for an id already undone; 404 for an id this profile never had, that belongs to another user, or that is not this session’s to touch. A settled Owed entry or a Received payment with any allocation (MUT-61: Malafat allocates phone payments) is refused with 409, since undoing one with real money applied is an edit, not an undo. MUT-709: a Received payment an issued receipt or invoice-receipt stands on is refused with 409 HAS_DOCUMENT; issue a credit note instead. The Received check and the reversal are one write, so an allocation landing at the same moment is never unwound.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('capture:write')] as const,
      request: { params: IncomeIdParamSchema },
      responses: { ...noContent, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const now = c.get('now')();
      const { incomeId } = c.req.valid('param');

      // Includes an already-voided row, so a repeat call can re-confirm ownership and answer 204 again instead of 404.
      const receivable = await store.receivables.getByIdIncludingDeleted(organization.id, incomeId);
      if (receivable) {
        if (receivable.origin !== 'ADJUSTMENT' || receivable.createdByUserId !== user.id) throw new ApiError('NOT_FOUND', 'No such income entry');
        if (receivable.deletedAt) return c.body(null, 204);
        if (receivable.paidMinor > 0n || receivable.creditedMinor > 0n) throw new ApiError('CONFLICT', 'This entry has already been paid or credited', { reason: 'ALREADY_SETTLED' });
        // The store re-asserts that guard atomically; a row that comes back still undeleted means a settle
        // won the race since the check above, and this is the same refusal, not a silent 204.
        const voided = await store.receivables.softDeleteAdjustment(organization.id, receivable.id, now);
        if (voided && !voided.deletedAt) throw new ApiError('CONFLICT', 'This entry has already been settled', { reason: 'ALREADY_SETTLED' });
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'income.owed.voided', entityType: 'receivable', entityId: receivable.id, requestId: c.get('requestId') });
        return c.body(null, 204);
      }

      // MUT-709: never the money an issued receipt or invoice-receipt stands on. Checked only on this person's own capture,
      // so the refusal says nothing about anyone else's payment (which stays a 404 below).
      const own = await store.payments.getById(organization.id, incomeId);
      if (own && own.status === 'POSTED' && isOwnCapture(own, user.id)) await assertNoMoneyDocument(store, organization.id, own.id);
      // MUT-61: one conditional write — the old read-then-reverse could unwind an allocation Malafat made in between.
      const undone = await store.payments.undoCapture(organization.id, incomeId, user.id, now);
      if (undone.result === 'not-found') throw new ApiError('NOT_FOUND', 'No such income entry');
      if (undone.result === 'allocated') throw new ApiError('CONFLICT', 'This entry has already been allocated', { reason: 'ALREADY_ALLOCATED' });
      if (undone.result === 'reversed-elsewhere') {
        // MUT-453 (review D6): a person may reverse a capture too, so who did is read from the reversal's own audit row, not
        // from the profile: a disconnected firm reads as writer-null, yet Malafat may have reversed there before it went.
        // MUT-456: every reversal row of the payment, not the first in whatever order the store returns them.
        const { items } = await store.audit.list(organization.id, { entityType: 'payment', entityId: incomeId, action: 'payment.reversed' }, { limit: 100, cursor: null });
        if (items.some((row) => row.actorType === 'USER')) throw new ApiError('CONFLICT', 'This entry has already been reversed', { reason: 'ALREADY_REVERSED' });
        throw new ApiError('CONFLICT', 'Malafat reversed this entry; it is no longer yours to undo', { reason: 'REVERSED_BY_MALAFAT' });
      }
      if (undone.result === 'reversed' && undone.payment) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.reversed', entityType: 'payment', entityId: undone.payment.id, metadata: { number: undone.payment.number, reason: CAPTURE_UNDO_REASON, allocationsUndone: 0, amount: formatMoney({ minor: undone.payment.amountMinor, currency: undone.payment.currency as Currency }) }, requestId: c.get('requestId') });
      }
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/income/{incomeId}',
      tags: ['Income'],
      summary: 'Change the date of an income entry you captured (optimistic, If-Match)',
      description:
        'Date only (MUT-223). An Owed entry moves its date and keeps its stored dueDate, unless the new date is after it: then dueDate becomes EOM_15 of the new date (MUT-392); a Received entry moves its payment\'s receivedOn. Only on a profile this person owns, and only an entry they captured: any other id, a voided Owed entry or an undone Received answers 404. A Received payment already applied to an entry (a settle) is 409 ALREADY_ALLOCATED — change it through PATCH /v1/payments/{id}. An Owed entry may move ahead even with money applied to it (MUT-392 D2): it then counts from its first payment or credit, nothing is refused. occurredOn is not more than ten years before the organization\'s today (MUT-227); for a Received entry not later than today, for an Owed one not more than ten years after it (MUT-392). A malformed date is 422 before the entry is looked up; the bounds are checked once its kind is known.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('capture:write'), ifMatch()] as const,
      request: { params: IncomeIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateIncomeRequestSchema) },
      responses: { 200: { description: 'Changed', content: { 'application/json': { schema: IncomeResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const { organization, user, membershipRole } = auth;
      const body = c.req.valid('json');
      const raw = body.occurredOn === undefined ? undefined : assertIsoDate(body.occurredOn, 'occurredOn');
      const onMalafat = roleDecidesMoney(auth);
      const now = c.get('now')();
      const { incomeId } = c.req.valid('param');
      const notFound = () => new ApiError('NOT_FOUND', 'No such income entry');
      if (!onMalafat && !isOwnProfile(organization, user.id, membershipRole)) throw notFound();

      const describes = body.moneyKind !== undefined || body.payer !== undefined;
      if (describes && (!c.get('moneyIn') || !isYou(organization, user.id))) throw notHere();
      const receivable = await store.receivables.getById(organization.id, incomeId);
      if (receivable) {
        if (describes) throw notHere();
        if (body.paymentAccountId !== undefined) throw validationError('ACCOUNT_KIND_MISMATCH', 'Owed money has no bank account yet', { field: 'paymentAccountId' });
        if (raw === undefined) throw validationError('DATE_INVALID', 'occurredOn is required', { field: 'occurredOn' });
        // MUT-2787: once MTB3A owns the firm's money a Bookkeeper records Owed too, so the date of their own is theirs to fix.
        const mayRedateOwnOwed = receivable.createdByUserId === user.id && (!onMalafat || (mtb3aOwnsFirmMoney(auth) && mayRecordMoney(membershipRole, 'received')));
        // MUT-712: on a Malafat firm any Owed entry is a Partner's to re-date, whichever app made it.
        if (receivable.origin !== 'ADJUSTMENT' || (!(onMalafat && mayCorrectMoney(organization, user.id, membershipRole, auth, 'owed')) && !mayRedateOwnOwed)) throw notFound();
        await assertNoInvoiceDocument(store, organization.id, receivable.id);
        const occurredOn = redateTo(raw, 'owed', organization, now, 'occurredOn');
        const expected = c.get('expectedVersion');
        if (receivable.version !== expected) throw versionMismatch(receivable.version);
        // Decided on this read; the write is conditional on its version, so the row it was decided from is the row it changes.
        const dueDate = dueDateAfterRedate(receivable.dueDate, occurredOn);
        const result = await store.receivables.redateAdjustment(organization.id, receivable.id, user.id, expected, occurredOn, dueDate, onMalafat);
        if (result.kind === 'not_found') throw notFound();
        if (result.kind === 'stale') throw versionMismatch(result.record.version);
        const moved = dueDate ? { dueFrom: receivable.dueDate, dueTo: dueDate } : {};
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: OWED_REDATED, entityType: 'receivable', entityId: receivable.id, metadata: { from: receivable.postingDate, to: occurredOn, ...moved, version: result.record.version }, requestId: c.get('requestId') });
        return c.json(serializeIncomeEntry({ kind: 'owed', receivable: result.record }), 200);
      }

      const payment = await store.payments.getById(organization.id, incomeId);
      if (!payment || (onMalafat ? payment.status !== 'POSTED' || !mayCorrectMoney(organization, user.id, membershipRole, auth, 'received') : !isOwnCapture(payment, user.id))) throw notFound();
      /** MUT-2622: neither changes money. Written after whatever else the request changes, at the version that left. */
      const describe = async (from: PaymentRecord) => {
        if (!describes) return from;
        const set = await store.payments.describe(organization.id, from.id, { ...(body.moneyKind !== undefined ? { moneyKind: body.moneyKind } : {}), ...(body.payer !== undefined ? { payer: body.payer } : {}) }, now);
        if (!set) throw notFound();
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'income.described', entityType: 'payment', entityId: from.id, requestId: c.get('requestId') });
        return set;
      };
      const answer = (p: PaymentRecord) => ({ ...serializeIncomeEntry({ kind: 'received' as const, payment: p }), ...(isYou(organization, user.id) ? moneyFields(p) : {}) });
      // MUT-1472: the bank account alone changes no money: no document or allocation check, just the version.
      if (raw === undefined) {
        if (body.paymentAccountId === undefined) {
          if (payment.version !== c.get('expectedVersion')) throw versionMismatch(payment.version);
          return c.json(answer(await describe(payment)), 200);
        }
        const set = await setOwnCaptureAccount(store, c, payment, body.paymentAccountId ?? null, c.get('expectedVersion'), notFound);
        return c.json(answer(await describe(set)), 200);
      }
      await assertNoMoneyDocument(store, organization.id, payment.id);
      const occurredOn = redateTo(raw, 'received', organization, now, 'occurredOn');
      // Checked on this read. MUT-1015 (ADR-373): a person may now apply this payment (POST /v1/payments/{id}/apply), so
      // allocatedMinor can change after the read; the write is what holds: the re-date is conditional on the version read
      // (If-Match), and every allocation moves the payment's version, so a re-date racing an apply answers 409. Undo is
      // conditional on allocatedMinor 0 in its own write (payments.undoCapture).
      if (payment.allocatedMinor > 0n) throw new ApiError('CONFLICT', 'This payment is applied to an entry; change its date through PATCH /v1/payments/{id}', { reason: 'ALREADY_ALLOCATED' });
      const redated = await redateOwnCapture(store, c, payment, occurredOn, notFound);
      const final = body.paymentAccountId === undefined ? redated : await setOwnCaptureAccount(store, c, redated, body.paymentAccountId, redated.version, notFound);
      return c.json(answer(await describe(final)), 200);
    },
  );

  return app;
}

/** MUT-1443: `cheque` on the answer, only when the request carried one (other answers keep their shape). */
async function chequeField(store: LedgerStore, organizationId: string, paymentId: string, asked: boolean): Promise<{ cheque?: ReturnType<typeof chequeOf> }> {
  if (!asked) return {};
  return { cheque: chequeOf(await store.cheques.forPayments(organizationId, [paymentId]), paymentId) };
}
