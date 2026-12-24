import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { chequeFromBody, serializeCheque } from '../cheques/service.js';
import { wireOf } from '../cheques/read/reader.js';
import { ApiError } from '../errors.js';
import { ifMatch } from '../if-match.js';
import { pastMoneyDate } from '../income/compose.js';
import type { Currency } from '../money.js';
import { InsufficientCapacity, LockConflict, UniqueViolation } from '../repositories/memory.js';
import type { ChequeIntakeClass, ChequeIntakeRecord, CreatePaymentInput, LedgerStore } from '../repositories/ports.js';
import {
  ChequeIntakeIdParamSchema,
  ChequeIntakeOutcomeSchema,
  ChequeIntakePageSchema,
  ConfirmChequeIntakeRequestSchema,
  IfMatchHeaderSchema,
  ListChequeIntakesQuerySchema,
} from '../schemas.js';
import { outstandingMinor } from '../serializers.js';
import { auditCheque } from '../cheques/service.js';
import { errorResponses, notFoundResponse, conflictResponse, validationResponse, versionMismatch } from './shared.js';
import { PERSON } from './security.js';

/**
 * MUT-1483 (epic MUT-1401, cheques.md C10): the To confirm list of cheques that arrived by email, and what the person does
 * with one.
 *
 *   GET  /v1/cheques/to-confirm                    ?direction=RECEIVED|ISSUED|UNSORTED (absent: RECEIVED and UNSORTED)
 *   POST /v1/cheques/to-confirm/{id}/confirm       records the payment and its cheque through MUT-1443's write path
 *   POST /v1/cheques/to-confirm/{id}/dismiss       drops it; nothing is recorded
 *
 * CHEQUES off: 404 before authentication (the dark-launch table). Nothing creates money before the confirm. Signed out
 * (local mode) there is no email: the list is empty. Mounted before the cheque routes, whose `/v1/cheques/{chequeId}`
 * would otherwise take `to-confirm`.
 */
export const CHEQUE_INTAKE_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/cheques/to-confirm', 'POST /v1/cheques/to-confirm/:intakeId/confirm', 'POST /v1/cheques/to-confirm/:intakeId/dismiss']);

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const SINCE = 'Since 1.402.0-mut1483; 404 while CHEQUES is off.';
export const LIST_LIMIT = 100;
/** What To confirm lists: received ones and those the reader could not sort. */
export const IN_SIDE: readonly ChequeIntakeClass[] = ['CHEQUE_RECEIVED', 'UNSORTED'];
const CLASS_OF_DIRECTION = { RECEIVED: 'CHEQUE_RECEIVED', ISSUED: 'CHEQUE_ISSUED', UNSORTED: 'UNSORTED' } as const;

export function serializeChequeIntake(r: ChequeIntakeRecord) {
  const { values, confidence } = wireOf(r.fields);
  return {
    id: r.id,
    classifiedAs: r.classifiedAs,
    source: 'email' as const,
    fields: values,
    confidence,
    directionConfidence: r.directionScore,
    paymentAccountId: r.paymentAccountId,
    match: { customerId: r.customerId, receivableId: r.receivableId },
    imageFileId: r.imageFileId,
    readId: r.readId,
    receivedOn: r.receivedOn,
    version: r.version,
    createdAt: r.createdAt.toISOString(),
  };
}

export function chequeIntakeRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const assertOn = (c: Context<AppEnv>) => {
    if (!c.get('cheques')) throw new ApiError('NOT_FOUND', 'Not found');
  };
  const mustGet = async (organizationId: string, id: string): Promise<ChequeIntakeRecord> => {
    const intake = await store.chequeIntakes.getById(organizationId, id);
    if (!intake) throw new ApiError('NOT_FOUND', 'No such cheque to confirm');
    return intake;
  };
  /** A resolved or moved one: the same 409 a stale version gets, naming where it stands. */
  const staleOf = (record: ChequeIntakeRecord) => (record.status === 'PENDING' ? versionMismatch(record.version) : new ApiError('CONFLICT', `That cheque was already ${record.status.toLowerCase()}`, { reason: 'CHEQUE_INTAKE_RESOLVED', status: record.status }));

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/cheques/to-confirm',
      tags: ['Cheques'],
      summary: 'Cheques that arrived by email and wait for the person',
      description: `The read fields, the direction the server gave (RECEIVED, ISSUED, or UNSORTED when unsure) and the customer and Owed it suggests. Newest first, at most ${LIST_LIMIT}. ISSUED ones are kept for the Out side (MUT-1424); until the triage inbox ships (MUT-1444) an UNSORTED one shows in In › To confirm with an In or Out choice. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { query: ListChequeIntakesQuerySchema },
      responses: { 200: json('The waiting cheques', ChequeIntakePageSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization } = sessionAuth(c);
      const { direction } = c.req.valid('query');
      const items = await store.chequeIntakes.listPending(organization.id, { classifiedAs: direction ? [CLASS_OF_DIRECTION[direction]] : IN_SIDE }, LIST_LIMIT);
      return c.json({ items: items.map(serializeChequeIntake) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/cheques/to-confirm/{intakeId}/confirm',
      tags: ['Cheques'],
      summary: 'Confirm an emailed cheque: record its payment and cheque',
      description: `Records one CHEQUE payment (the client's, paying the Owed named up to what is left of it) and its cheque in one write, with the edited fields over the read ones; the document becomes the cheque's photo. Once only: a repeat answers 409 CHEQUE_INTAKE_RESOLVED. An UNSORTED one needs \`direction\`: ISSUED files it on the Out side and records nothing; an ISSUED one is not confirmable here (422 CHEQUE_ISSUED_NOT_HERE, MUT-1424). 422 CUSTOMER_REQUIRED without a client; the cheque's field errors as on recording. If-Match. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('capture:write'), ifMatch()] as const,
      request: { params: ChequeIntakeIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(ConfirmChequeIntakeRequestSchema) },
      responses: { 200: json('What it did', ChequeIntakeOutcomeSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization, user } = sessionAuth(c);
      const { intakeId } = c.req.valid('param');
      const body = c.req.valid('json');
      const expected = c.get('expectedVersion');
      const now = c.get('now')();
      const intake = await mustGet(organization.id, intakeId);
      if (intake.status !== 'PENDING' || intake.version !== expected) throw staleOf(intake);

      const direction = intake.classifiedAs === 'UNSORTED' ? body.direction : intake.classifiedAs === 'CHEQUE_RECEIVED' ? 'RECEIVED' : 'ISSUED';
      if (direction === undefined) throw validationError('CHEQUE_DIRECTION_REQUIRED', 'Choose In or Out for this cheque', { field: 'direction' });
      if (intake.classifiedAs === 'CHEQUE_ISSUED') throw validationError('CHEQUE_ISSUED_NOT_HERE', 'A cheque you wrote is recorded on the Out side', { field: 'direction' });
      if (direction === 'ISSUED') {
        // The person's Out choice on an unsorted one: filed for the Out side, nothing recorded.
        const moved = await store.chequeIntakes.resolve(organization.id, intake.id, expected, { classifiedAs: 'CHEQUE_ISSUED' }, now);
        if (moved.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque to confirm');
        if (moved.kind === 'stale') throw staleOf(moved.record);
        return c.json({ id: intake.id, classifiedAs: moved.record.classifiedAs, status: moved.record.status, paymentId: null, cheque: null }, 200);
      }

      const today = todayFor(organization, now);
      const customerId = body.customerId ?? intake.customerId;
      if (!customerId || !(await store.customers.getById(organization.id, customerId))) throw validationError('CUSTOMER_REQUIRED', 'Choose whose cheque it is', { field: 'customerId' });
      const currency = (body.currency ?? intake.fields.currency?.value ?? 'ILS') as Currency;
      const amountMinor = body.amount !== undefined ? parseAmount(body.amount, currency) : intake.fields.amountMinor ? BigInt(intake.fields.amountMinor.value) : 0n;
      if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'The cheque needs an amount', { field: 'amount' });
      const receivedOn = body.receivedOn ? pastMoneyDate(body.receivedOn, today, 'receivedOn') : today;
      const read = intake.fields;
      const cheque = (await chequeFromBody(
        c,
        store,
        organization.id,
        'CHEQUE',
        {
          number: body.number ?? read.number?.value ?? '',
          bankCode: body.bankCode ?? read.bankCode?.value ?? '',
          bankName: body.bankName,
          branch: body.branch ?? read.branch?.value ?? '',
          account: body.account ?? read.account?.value ?? '',
          maturityOn: body.maturityOn ?? read.date?.value ?? receivedOn,
          drawerName: body.drawerName !== undefined ? body.drawerName : (read.drawerName?.value ?? null),
          payeeName: body.payeeName !== undefined ? body.payeeName : (read.payeeName?.value ?? null),
          imageFileId: intake.imageFileId,
          readId: intake.readId,
        },
        receivedOn,
        today,
      ))!;

      const receivableId = body.receivableId === undefined ? intake.receivableId : body.receivableId;
      const allocations: Array<{ receivableId: string; amountMinor: bigint }> = [];
      let projectId: string | null = null;
      if (receivableId) {
        const [owed] = await store.receivables.getByIds(organization.id, [receivableId]);
        if (!owed || owed.deletedAt || owed.customerId !== customerId) throw new ApiError('NOT_FOUND', 'No such receivable', { receivableId });
        if (owed.currency !== currency) throw validationError('CURRENCY_MISMATCH', 'That entry is in another currency', { field: 'receivableId' });
        const open = outstandingMinor(owed);
        if (open > 0n) {
          allocations.push({ receivableId, amountMinor: open < amountMinor ? open : amountMinor });
          projectId = owed.projectId;
        }
      }

      // One payment per intake, whatever races: the request key is the intake's own and unique per profile.
      const clientRequestKey = `cheque-intake:${intake.id}`;
      const input: CreatePaymentInput = {
        organizationId: organization.id, customerId, projectId, currency, amountMinor, receivedOn, method: 'CHEQUE', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null,
        requestId: c.get('requestId'), createdByUserId: user.id, origin: 'CAPTURE', captureSource: 'app', allocations, clientRequestKey, cheque,
      };
      let paymentId: string;
      const earlier = await store.payments.findByClientRequestKey(organization.id, clientRequestKey);
      if (earlier) paymentId = earlier.id;
      else {
        try {
          const [created] = await store.payments.createMany([input], now);
          paymentId = created!.payment.id;
          await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.recorded', entityType: 'payment', entityId: paymentId, metadata: { number: created!.payment.number, currency, intakeId: intake.id }, requestId: c.get('requestId') });
          const recorded = (await store.cheques.forPayments(organization.id, [paymentId])).get(paymentId);
          if (recorded) await auditCheque(store, c, organization.id, user.id, 'cheque.recorded', recorded);
        } catch (err) {
          if (err instanceof InsufficientCapacity || err instanceof LockConflict || err instanceof UniqueViolation) throw new ApiError('CONFLICT', 'An entry changed while recording; re-read and retry', { reason: 'VERSION_MISMATCH' });
          throw err;
        }
      }
      const recorded = (await store.cheques.forPayments(organization.id, [paymentId])).get(paymentId) ?? null;
      const resolved = await store.chequeIntakes.resolve(organization.id, intake.id, expected, { status: 'CONFIRMED', chequeId: recorded?.id ?? null }, now);
      if (resolved.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque to confirm');
      // A racing confirm won the resolve: its payment is the one (the request key allows no second).
      const record = resolved.kind === 'updated' || resolved.kind === 'stale' ? resolved.record : intake;
      return c.json({ id: intake.id, classifiedAs: record.classifiedAs, status: record.status, paymentId, cheque: recorded ? serializeCheque(recorded) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/cheques/to-confirm/{intakeId}/dismiss',
      tags: ['Cheques'],
      summary: 'Dismiss an emailed cheque',
      description: `Drops it from the list; nothing is recorded. If-Match. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('capture:write'), ifMatch()] as const,
      request: { params: ChequeIntakeIdParamSchema, headers: IfMatchHeaderSchema },
      responses: { 200: json('Dismissed', ChequeIntakeOutcomeSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization, user } = sessionAuth(c);
      const { intakeId } = c.req.valid('param');
      const result = await store.chequeIntakes.resolve(organization.id, intakeId, c.get('expectedVersion'), { status: 'DISMISSED' }, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque to confirm');
      if (result.kind === 'stale') throw staleOf(result.record);
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'cheque_intake.dismissed', entityType: 'cheque_intake', entityId: intakeId, metadata: { classifiedAs: result.record.classifiedAs }, requestId: c.get('requestId') });
      return c.json({ id: intakeId, classifiedAs: result.record.classifiedAs, status: result.record.status, paymentId: null, cheque: null }, 200);
    },
  );

  return app;
}
