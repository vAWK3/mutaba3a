import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { makeBillRefusal, makeBillRefused, prepareBillFromExpense } from '../bills/from-expense.js';
import { auditCheque, chequeFromBody, serializeCheque } from '../cheques/service.js';
import { checkedChequeBankCode, checkedBranch, checkedChequeFields, checkedChequeNumber } from '../cheques/rules.js';
import { checkedBounceReturn, offeredReasons, saveFeeExpense } from '../cheques/return.js';
import { issuerPackOf } from '../issuing/issuer-pack.js';
import type { z as zod } from '@hono/zod-openapi';
import { CHEQUE_ACTIONS, isEditable, nextState, type ChequeAction } from '../cheques/states.js';
import { isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { assertSameRequest, idempotent, paymentRequestKey } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { isWorkableCharge, pastMoneyDate, type FirmMoney } from '../income/compose.js';
import type { Currency } from '../money.js';
import { InsufficientCapacity, LockConflict, StateConflict } from '../repositories/memory.js';
import { CHEQUE_RETURNED_REASON, type ChequeCursor, type ChequePatch, type ChequeRecord, type ChequeRow, type CreatePaymentInput, type LedgerStore, type PaymentRecord, type ReceivableRecord } from '../repositories/ports.js';
import {
  AttachChequeRequestSchema,
  ChequeBundleRequestSchema,
  ChequeBundleResponseSchema,
  ChequeChangeResponseSchema,
  ChequeIdParamSchema,
  ChequePageSchema,
  ChequeSchema,
  ChequeReturnReasonsSchema,
  ChequeTransitionQuerySchema,
  BounceChequeRequestSchema,
  IfMatchHeaderSchema,
  ListChequesQuerySchema,
  UpdateChequeRequestSchema,
} from '../schemas.js';
import { nextStepFor } from '../issuing/next-step-store.js';
import { outstandingMinor, serializeAllocation, serializePayment } from '../serializers.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { PERSON } from './security.js';

/**
 * MUT-1443 (epic MUT-1401, ADR-493): cheques received and paid with.
 *
 *   GET   /v1/cheques                       by maturity date; ?direction= &toClear=true &maturityBefore= &customerId=
 *   GET   /v1/cheques/{id}
 *   POST  /v1/cheques                       "Add cheque details" to a CHEQUE payment, bill payment or expense saved without them
 *   PATCH /v1/cheques/{id}                  the fields, while not cleared, bounced or returned
 *   POST  /v1/cheques/{id}/{action}         deposit, undo-deposit, clear, undo-clear, bounce, undo-bounce, return, undo-return
 *   POST  /v1/cheque-bundles                several cheques from one client: one payment each, one transaction
 *
 * CHEQUES off: every route answers 404 before authentication (the dark-launch table; local mode checks the same switch
 * here). A person's session only; accountants read (the store guard refuses their writes), never write. If-Match on
 * every write. Deposit and clear move the state only (cash basis: the money was received or paid at handover); bounce
 * and return reverse the payment, and their undo, the same day only, restores it.
 */
export const CHEQUE_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/cheques',
  'GET /v1/cheques/return-reasons',
  'GET /v1/cheques/:chequeId',
  'POST /v1/cheques',
  'PATCH /v1/cheques/:chequeId',
  'POST /v1/cheques/:chequeId/:action',
  'POST /v1/cheque-bundles',
]);

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const SINCE = 'Since 1.353.0-mut1443; 404 while CHEQUES is off.';
const CURSOR = /^(\d{4}-\d{2}-\d{2})_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const encodeCursor = (c: ChequeCursor): string => `${c.maturityOn}_${c.id}`;
function decodeCursor(value: string): ChequeCursor {
  const m = CURSOR.exec(value);
  if (!m || !isIsoDate(m[1]!)) throw new ApiError('VALIDATION_FAILED', 'cursor is not a cursor this API issued', { field: 'cursor' });
  return { maturityOn: m[1]!, id: m[2]!.toLowerCase() };
}

/** MUT-1623 G7: bank, branch and number together, digits as stored; none of them = no lookup. */
function sameChequeOf(q: { bankCode?: string | undefined; branch?: string | undefined; number?: string | undefined }): { bankCode: string; branch: string; number: string } | null {
  const given = [q.bankCode, q.branch, q.number].filter((v) => v !== undefined).length;
  if (given === 0) return null;
  if (given !== 3) throw validationError('CHEQUE_LOOKUP_INCOMPLETE', 'Send bankCode, branch and number together', { field: q.bankCode === undefined ? 'bankCode' : q.branch === undefined ? 'branch' : 'number' });
  return { bankCode: checkedChequeBankCode(q.bankCode!), branch: checkedBranch(q.branch!), number: checkedChequeNumber(q.number!) };
}

/** MUT-1623 G3: a list row: the cheque, its other side and what it opens. */
function serializeChequeRow(row: ChequeRow) {
  return { ...serializeCheque(row), counterparty: row.counterparty, opens: row.opens };
}

type BounceChequeBody = zod.infer<typeof BounceChequeRequestSchema>;

const ActionParamSchema = ChequeIdParamSchema.extend({ action: z.enum(CHEQUE_ACTIONS).openapi({ param: { name: 'action', in: 'path' } }) });

export function chequeRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** Local mode has no dark-launch table: the same switch, answered here. */
  const assertOn = (c: Context<AppEnv>) => {
    if (!c.get('cheques')) throw new ApiError('NOT_FOUND', 'Not found');
  };

  async function mustGet(organizationId: string, id: string): Promise<ChequeRecord> {
    const cheque = await store.cheques.getById(organizationId, id);
    if (!cheque) throw new ApiError('NOT_FOUND', 'No such cheque');
    return cheque;
  }

  const stateConflict = (cheque: ChequeRecord, action: string) => new ApiError('CONFLICT', `A ${cheque.state.toLowerCase()} cheque can't take ${action}`, { reason: 'CHEQUE_STATE', state: cheque.state, action });

  /** A stale write: the version moved (VERSION_MISMATCH) or, on the same version, the state did not allow it. */
  const staleOf = (expected: number, record: ChequeRecord, action: string) => (record.version !== expected ? versionMismatch(record.version) : stateConflict(record, action));

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/cheques',
      tags: ['Cheques'],
      summary: 'Cheques received and paid with, by maturity date',
      description: `toClear=true: RECEIVED in hand or deposited, ISSUED not yet cleared or returned (derived, never stored). Each row carries \`counterparty\` (the vendor of a cheque you paid with, the client of one received) and \`opens\` (the bill, expense or payment it belongs to), read with the page (since 1.397.0-mut1623). bankCode + branch + number (all three, else 422 CHEQUE_LOOKUP_INCOMPLETE) find the same cheque recorded before, for the duplicate warning; it never blocks a save, and the account is compared by the client (never in a URL). ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { query: ListChequesQuerySchema },
      responses: { 200: json('A page', ChequePageSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const same = sameChequeOf(q);
      const page = await store.cheques.list(
        organization.id,
        { ...(q.direction ? { direction: q.direction } : {}), ...(q.toClear === 'true' ? { toClear: true } : {}), ...(q.maturityBefore ? { maturityBefore: q.maturityBefore } : {}), ...(q.customerId ? { customerId: q.customerId } : {}), ...(same ? { same } : {}) },
        { limit: q.limit, cursor: q.cursor ? decodeCursor(q.cursor) : null },
      );
      return c.json({ items: page.items.map(serializeChequeRow), nextCursor: page.nextCursor ? encodeCursor(page.nextCursor) : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/cheques/return-reasons',
      tags: ['Cheques'],
      summary: 'The bank’s reasons for returning a cheque, as data',
      description: `MUT-2057: the list of the profile’s country (Israel: Bank of Israel appendix 305 section A) with its source and version date; empty \`items\` where a country has none (a reason is then \`OTHER\` with a note). Since 1.477.0-mut2005, contract 2.204.0; 404 while CHEQUES is off.`,
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      responses: { 200: json('The list', ChequeReturnReasonsSchema), ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization } = sessionAuth(c);
      const list = (await issuerPackOf(store, organization.id)).chequeReturnReasons;
      return c.json({ source: list?.source ?? '', versionDate: list?.versionDate ?? '', items: offeredReasons(list).map((r) => ({ code: r.code, labels: { ar: r.ar, en: r.en, he: r.he }, common: r.common, hidden: r.hidden })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/cheques/{chequeId}',
      tags: ['Cheques'],
      summary: 'One cheque',
      description: SINCE,
      security: PERSON,
      middleware: [requireScope('payments:read')] as const,
      request: { params: ChequeIdParamSchema },
      responses: { 200: json('The cheque', ChequeSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization } = sessionAuth(c);
      return c.json(serializeCheque(await mustGet(organization.id, c.req.valid('param').chequeId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/cheques',
      tags: ['Cheques'],
      summary: 'Add cheque details to a CHEQUE payment saved without them',
      description: `Exactly one of paymentId (income, RECEIVED), billPaymentId or expenseId (paid with, ISSUED) (422 CHEQUE_OWNER_REQUIRED). The money must be POSTED (404) and paid by CHEQUE (422 CHEQUE_METHOD_MISMATCH); a second cheque on it is 409 CHEQUE_EXISTS. Its amount and currency are the money's. If-Match: the version of that payment, bill payment or expense (409 VERSION_MISMATCH when it moved; since 1.397.0-mut1623). ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('capture:write'), ifMatch(), idempotent(store, 'cheques.attach')] as const,
      request: { headers: IfMatchHeaderSchema.merge(IdempotencyHeaderSchema), body: jsonBody(AttachChequeRequestSchema) },
      responses: { 201: json('Recorded', ChequeSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization, user } = sessionAuth(c);
      const { paymentId, billPaymentId, expenseId, ...fields } = c.req.valid('json');
      const named = [paymentId, billPaymentId, expenseId].filter((v) => v !== undefined);
      if (named.length !== 1) throw validationError('CHEQUE_OWNER_REQUIRED', 'Name exactly one of paymentId, billPaymentId or expenseId', { field: 'paymentId' });
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const owner = paymentId ? { paymentId } : billPaymentId ? { billPaymentId } : { expenseId: expenseId! };
      const paidOn = await ownerDate(organization.id, owner);
      if (!paidOn) throw new ApiError('NOT_FOUND', 'No such payment');
      const cheque = (await chequeFromBody(c, store, organization.id, 'CHEQUE', fields, paidOn, today))!;
      const attached = await store.cheques.attach(organization.id, owner, cheque, user.id, now, c.get('expectedVersion'));
      if (attached.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such payment');
      if (attached.kind === 'stale') throw versionMismatch(attached.currentVersion);
      if (attached.kind === 'not_cheque') throw validationError('CHEQUE_METHOD_MISMATCH', 'That money was not paid by cheque', { field: 'paymentId' });
      if (attached.kind === 'exists') throw new ApiError('CONFLICT', 'That money already has its cheque', { reason: 'CHEQUE_EXISTS', chequeId: attached.record.id });
      await auditCheque(store, c, organization.id, user.id, 'cheque.recorded', attached.record);
      return c.json(serializeCheque(attached.record), 201);
    },
  );

  /** The date of the money a cheque goes on (the maturity rule reads it); null when there is no such money here. */
  async function ownerDate(organizationId: string, owner: { paymentId: string } | { billPaymentId: string } | { expenseId: string }): Promise<IsoDate | null> {
    if ('paymentId' in owner) return (await store.payments.getById(organizationId, owner.paymentId))?.receivedOn ?? null;
    if ('billPaymentId' in owner) return (await store.bills.getPayment(organizationId, owner.billPaymentId))?.payment.paidOn ?? null;
    return (await store.expenses.getById(organizationId, owner.expenseId))?.occurredOn ?? null;
  }

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/cheques/{chequeId}',
      tags: ['Cheques'],
      summary: 'Correct a cheque’s details',
      description: `The fields only, never its amount or state. While it is in hand, deposited or issued (409 CHEQUE_STATE once cleared, bounced or returned); the photo and its reading (imageFileId, readId) in any state, since 1.397.0-mut1623: the photo is proof, not money. Validation as on recording (422 CHEQUE_NUMBER_INVALID, BANK_CODE_INVALID, BRANCH_INVALID, ACCOUNT_INVALID, MATURITY_INVALID). If-Match. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('capture:write'), ifMatch()] as const,
      request: { params: ChequeIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateChequeRequestSchema) },
      responses: { 200: json('Changed', ChequeSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization, user } = sessionAuth(c);
      const body = c.req.valid('json');
      const existing = await mustGet(organization.id, c.req.valid('param').chequeId);
      const expected = c.get('expectedVersion');
      if (existing.version !== expected) throw versionMismatch(existing.version);
      if (body.imageFileId && !(await store.attachments.getById(organization.id, body.imageFileId))) throw validationError('CHEQUE_IMAGE_NOT_FOUND', 'No such file in this profile', { field: 'imageFileId' });
      const proof: ChequePatch = { ...(body.imageFileId !== undefined ? { imageFileId: body.imageFileId } : {}), ...(body.readId !== undefined ? { readId: body.readId } : {}) };
      // MUT-1623 G5: the photo and its reading only: any state.
      const photoOnly = Object.keys(body).every((k) => k === 'imageFileId' || k === 'readId');
      if (!photoOnly && !isEditable(existing.state)) throw stateConflict(existing, 'edit');
      // The merged fields are checked whole, against the money's date, as on recording.
      const merged = photoOnly ? {} : checkedChequeFields(
        {
          number: body.number ?? existing.number,
          bankCode: body.bankCode ?? existing.bankCode,
          bankName: body.bankName === undefined ? existing.bankName : body.bankName,
          branch: body.branch ?? existing.branch,
          account: body.account ?? existing.account,
          maturityOn: body.maturityOn ?? existing.maturityOn,
          drawerName: body.drawerName === undefined ? existing.drawerName : body.drawerName,
          payeeName: body.payeeName === undefined ? existing.payeeName : body.payeeName,
        },
        existing.handedOn,
      );
      const patch: ChequePatch = { ...merged, ...proof };
      const result = await store.cheques.update(organization.id, existing.id, expected, patch, c.get('now')());
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await auditCheque(store, c, organization.id, user.id, 'cheque.updated', result.record, { fields: Object.keys(body) });
      return c.json(serializeCheque(result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/cheques/{chequeId}/{action}',
      tags: ['Cheques'],
      summary: 'Deposit, clear, bounce or return a cheque, or undo a bounce or return the same day',
      description:
        'RECEIVED: deposit (IN_HAND → DEPOSITED), clear (→ CLEARED), bounce (→ BOUNCED: the payment is reversed with reversalReasonCode CHEQUE_BOUNCED, the Owed entries it paid reopen, and what it had not paid becomes a new Owed of its client, `owedId`; the issued receipt stays), undo-bounce (the same day: the payment and its allocations back, that Owed removed; 409 OWED_ALREADY_PAID once anything paid it). ISSUED: clear (→ CLEARED), return (→ RETURNED: a bill payment is reversed and its bills reopen; a direct expense becomes a bill due on `?dueDate=`, default the return day, ADR-481), undo-return (a bill payment’s, the same day). Deposit and clear move no money, and undo-deposit (DEPOSITED → IN_HAND) and undo-clear (CLEARED → where it was) move none back: any day (undo-clear since 1.409.0-mut1825). 409 CHEQUE_STATE when the state does not allow the action; 409 VERSION_MISMATCH on a stale If-Match; 409 PAYMENT_NOT_POSTED or PAYMENT_HAS_REFUND when the payment moved otherwise. ' +
        SINCE,
      security: PERSON,
      middleware: [requireScope('capture:write'), ifMatch()] as const,
      request: { params: ActionParamSchema, headers: IfMatchHeaderSchema, query: ChequeTransitionQuerySchema, body: { required: false, content: { 'application/json': { schema: BounceChequeRequestSchema } } } },
      responses: { 200: json('Changed', ChequeChangeResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization, user } = sessionAuth(c);
      const { chequeId, action } = c.req.valid('param');
      const existing = await mustGet(organization.id, chequeId);
      const expected = c.get('expectedVersion');
      if (existing.version !== expected) throw versionMismatch(existing.version);
      const to = nextState(existing.direction, existing.state, action, existing.previousState);
      if (to === null) throw stateConflict(existing, action);
      const returnBody = action === 'bounce' ? await readBounceBody(c) : null;
      if ((action === 'undo-bounce' || action === 'undo-return') && existing.stateOn !== todayFor(organization, c.get('now')())) throw new ApiError('CONFLICT', 'Only the same day', { reason: 'CHEQUE_STATE', state: existing.state, action });
      try {
        const change = await transition(c, existing, action, expected, c.req.valid('query').dueDate, returnBody);
        await auditCheque(store, c, organization.id, user.id, 'cheque.state_changed', change.cheque, { from: existing.state, owedId: change.owedId });
        // docs/analytics/events.json `serverEvents.cheque_bounced` (contract 2.204.0): the code and whether a fee came, nothing else.
        if (action === 'bounce') c.get('serverEvents').info({ event: 'cheque_bounced', ...(change.cheque.returnReasonCode ? { reason_code: /^\d+$/.test(change.cheque.returnReasonCode) ? Number(change.cheque.returnReasonCode) : 0 } : {}), bank_charged: change.cheque.bankFeeMinor !== null, charge_saved: change.cheque.feeExpenseId !== null }, 'cheque_bounced');
        return c.json({ ...change, cheque: serializeCheque(change.cheque) }, 200);
      } catch (err) {
        if (err instanceof StateConflict) throw new ApiError('CONFLICT', 'The payment changed meanwhile; re-read it', { reason: err.reason });
        if (err instanceof InsufficientCapacity || err instanceof LockConflict) throw new ApiError('CONFLICT', 'An entry it paid changed meanwhile; re-read and retry', { reason: 'VERSION_MISMATCH' });
        throw err;
      }
    },
  );

  interface Change {
    cheque: ChequeRecord;
    paymentStatus: 'POSTED' | 'REVERSED' | null;
    reopenedReceivableIds: string[];
    owedId: string | null;
    billId: string | null;
  }

  /** MUT-2057: the optional return body of a bounce; no body (or an empty one) is the old bounce. */
  async function readBounceBody(c: Context<AppEnv>): Promise<BounceChequeBody | null> {
    const text = await c.req.text();
    if (text.trim() === '') return null;
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw validationError('BODY_INVALID', 'The body is not JSON');
    }
    const parsed = BounceChequeRequestSchema.safeParse(raw);
    if (!parsed.success) throw validationError('BODY_INVALID', 'The return details are not valid', { field: String(parsed.error.issues[0]?.path.join('.') ?? '') });
    return parsed.data;
  }

  async function transition(c: Context<AppEnv>, cheque: ChequeRecord, action: ChequeAction, expected: number, dueDate: string | undefined, returnBody: BounceChequeBody | null = null): Promise<Change> {
    const { organization, user } = sessionAuth(c);
    const now = c.get('now')();
    const today = todayFor(organization, now);
    const none = { reopenedReceivableIds: [], owedId: null, billId: null };
    const paymentStatusOf = async (): Promise<'POSTED' | 'REVERSED' | null> =>
      cheque.paymentId ? ((await store.payments.getById(organization.id, cheque.paymentId))?.status ?? null) : cheque.billPaymentId ? ((await store.bills.getPayment(organization.id, cheque.billPaymentId))?.payment.status ?? null) : null;

    if (action === 'deposit' || action === 'clear' || action === 'undo-deposit' || action === 'undo-clear') {
      // Only the state moves (no money, so no same-day limit on the undos); the table says where it goes and from where.
      const to = nextState(cheque.direction, cheque.state, action, cheque.previousState);
      if (to === null) throw stateConflict(cheque, action);
      const result = await store.cheques.setState(organization.id, cheque.id, expected, [cheque.state], to, today, now);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque');
      if (result.kind === 'stale') throw staleOf(expected, result.record, action);
      return { cheque: result.record, paymentStatus: await paymentStatusOf(), ...none };
    }

    if (action === 'bounce') {
      const payment = await store.payments.getById(organization.id, cheque.paymentId!);
      // The amount is owed again: what the payment had not paid becomes an Owed of its client (none without a client).
      const owed = payment?.customerId ? { customerId: payment.customerId, projectId: payment.projectId, postingDate: today, dueDate: today, postedAt: now, createdByUserId: user.id, requestId: c.get('requestId') } : null;
      const returned = returnBody ? checkedBounceReturn(returnBody, { today, handedOn: cheque.handedOn, list: (await issuerPackOf(store, organization.id)).chequeReturnReasons }) : null;
      const result = await store.cheques.bounce(organization.id, cheque.id, expected, today, now, owed, returned?.input ?? null);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque');
      if (result.kind === 'stale') throw staleOf(expected, result.record, action);
      if (returned?.saveFeeAsExpense) {
        // The bounce stands whatever happens to the fee: the person can add the expense by hand.
        const expenseId = await saveFeeExpense(store, organization.id, user.id, today, returned.input).catch(() => null);
        if (expenseId) result.record = (await store.cheques.setFeeExpense(organization.id, cheque.id, expenseId)) ?? result.record;
      }
      return { cheque: result.record, paymentStatus: result.payment.status, reopenedReceivableIds: result.reopenedIds, owedId: result.owed?.id ?? null, billId: null };
    }

    if (action === 'undo-bounce') {
      const result = await store.cheques.undoBounce(organization.id, cheque.id, expected, today, now);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque');
      if (result.kind === 'stale') throw staleOf(expected, result.record, action);
      // MUT-2057: the fee expense goes with the bounce unless the person has changed it since.
      if (cheque.feeExpenseId) {
        const fee = await store.expenses.getById(organization.id, cheque.feeExpenseId);
        if (fee && fee.version === 1) await store.expenses.softDelete(organization.id, fee.id, now, 'remove').catch(() => null);
      }
      return { cheque: result.record, paymentStatus: result.payment.status, ...none };
    }

    if (action === 'return') {
      let billId: string | null = null;
      if (cheque.expenseId) billId = await expenseToBill(c, cheque.expenseId, dueDate ?? today);
      const result = await store.cheques.markReturned(organization.id, cheque.id, expected, today, now, CHEQUE_RETURNED_REASON);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque');
      if (result.kind === 'stale') throw staleOf(expected, result.record, action);
      return { cheque: result.record, paymentStatus: await paymentStatusOf(), reopenedReceivableIds: [], owedId: null, billId };
    }

    // undo-return: a bill payment's only (a direct expense's return made a bill; delete or pay that bill instead).
    if (!cheque.billPaymentId) throw new ApiError('CONFLICT', 'A direct expense’s return made a bill; change the bill instead', { reason: 'CHEQUE_STATE', state: cheque.state, action });
    const result = await store.cheques.undoReturn(organization.id, cheque.id, expected, today, now);
    if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such cheque');
    if (result.kind === 'stale') throw staleOf(expected, result.record, action);
    return { cheque: result.record, paymentStatus: await paymentStatusOf(), ...none };
  }

  /** ADR-481's make-bill for a returned cheque that paid an expense directly: the money is owed to the supplier again. */
  async function expenseToBill(c: Context<AppEnv>, expenseId: string, dueDate: string): Promise<string> {
    const { organization, user } = sessionAuth(c);
    const now = c.get('now')();
    const expense = await store.expenses.getById(organization.id, expenseId);
    if (!expense) throw new ApiError('NOT_FOUND', 'No such expense');
    const input = await prepareBillFromExpense(store, organization, user.id, todayFor(organization, now), expense, { dueDate }, now);
    const requestId = c.get('requestId');
    const result = await store.bills.createFromExpense(input, now, (e) => makeBillRefusal(e) === null, (bill) => [
      { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'bill.created', entityType: 'bill', entityId: bill.id, metadata: { currency: bill.currency, dueDate: bill.dueDate, fromExpenseId: expense.id }, requestId },
      { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.made_bill', entityType: 'expense', entityId: expense.id, metadata: { billId: bill.id }, requestId },
    ]);
    if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such expense');
    if (result.kind === 'stale') throw versionMismatch(result.currentVersion);
    if (result.kind === 'refused') throw makeBillRefused(makeBillRefusal(result.expense) ?? 'POSTED_BY_BILL');
    if (result.kind === 'receipt_not_ready') throw new ApiError('CONFLICT', 'A receipt on this expense is still uploading', { reason: 'RECEIPT_NOT_READY' });
    return result.bill.id;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/cheque-bundles',
      tags: ['Cheques'],
      summary: 'Several cheques from one client at once: one payment each, in one write',
      description: `Each cheque is its own CHEQUE payment of the client (own maturity, own bounce), sharing one bundleId, all written in one transaction (all or nothing). receivableIds names the client's Owed entries they pay (each one a person recorded, origin ADJUSTMENT, in this currency; 404 otherwise): the cheques fill them oldest first, in the order sent; what is left stays unallocated. The Idempotency-Key covers the whole bundle; a retry after a 5xx answers with the bundle recorded before. 422 as on each cheque (cheques[i].…). One receipt for the bundle is MUT-1481. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('payments:write'), idempotent(store, 'cheques.bundle')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(ChequeBundleRequestSchema) },
      responses: { 201: json('Recorded', ChequeBundleResponseSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertOn(c);
      const { organization, user } = sessionAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const currency = body.currency as Currency;
      // MUT-709's rule: the first cheque's payment carries the request key, so a retry after a 5xx finds the bundle.
      const request = paymentRequestKey(c);
      const clientRequestKey = request?.value ?? null;
      const earlier = request ? await store.payments.findByClientRequestKey(organization.id, { prefix: request.prefix }) : null;
      assertSameRequest(request, earlier?.clientRequestKey);
      if (earlier) return c.json({ ...(await bundleView(organization.id, earlier)), next: await nextStepFor(store, c, { paymentId: earlier.id, customerId: body.customerId, attempt: { status: 'none' } }) }, 201);

      const customer = await store.customers.getById(organization.id, body.customerId);
      if (!customer) throw new ApiError('NOT_FOUND', 'No such client');
      const receivedOn = body.receivedOn ? pastMoneyDate(body.receivedOn, today, 'receivedOn') : today;
      const owed = await oldestFirst(sessionAuth(c), organization.id, body.customerId, currency, body.receivableIds ?? []);
      const bundleId = randomUUID();
      const inputs: CreatePaymentInput[] = [];
      const left = new Map(owed.map((r) => [r.id, outstandingMinor(r)]));
      for (const [i, item] of body.cheques.entries()) {
        const amountMinor = parseAmount(item.amount, currency, `cheques[${i}].amount`);
        if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: `cheques[${i}].amount` });
        const { amount: _amount, ...fields } = item;
        void _amount;
        const cheque = (await chequeFromBody(c, store, organization.id, 'CHEQUE', fields, receivedOn, today, bundleId))!;
        let rest = amountMinor;
        const allocations: Array<{ receivableId: string; amountMinor: bigint }> = [];
        for (const r of owed) {
          const open = left.get(r.id)!;
          if (rest === 0n || open === 0n) continue;
          const take = open < rest ? open : rest;
          allocations.push({ receivableId: r.id, amountMinor: take });
          left.set(r.id, open - take);
          rest -= take;
        }
        const projects = new Set(allocations.map((a) => owed.find((r) => r.id === a.receivableId)!.projectId));
        inputs.push({
          organizationId: organization.id, customerId: body.customerId, projectId: projects.size === 1 ? ([...projects][0] ?? null) : null, currency, amountMinor, receivedOn, method: 'CHEQUE',
          reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: c.get('requestId'), createdByUserId: user.id, origin: 'CAPTURE',
          captureSource: body.captureSource ?? null, allocations, clientRequestKey: i === 0 ? clientRequestKey : null, cheque,
        });
      }
      let created;
      try {
        created = await store.payments.createMany(inputs, now);
      } catch (err) {
        if (err instanceof InsufficientCapacity || err instanceof LockConflict) throw new ApiError('CONFLICT', 'An entry changed while recording; re-read and retry', { reason: 'VERSION_MISMATCH' });
        throw err;
      }
      for (const { payment } of created) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.recorded', entityType: 'payment', entityId: payment.id, metadata: { number: payment.number, currency, bundleId }, requestId: c.get('requestId') });
      }
      const cheques = await store.cheques.forPayments(organization.id, created.map((x) => x.payment.id));
      for (const cheque of cheques.values()) await auditCheque(store, c, organization.id, user.id, 'cheque.recorded', cheque);
      // MUT-1957: one step for the bundle, read from its first payment (the receipt is one for the client's cheques).
      return c.json({ ...(await bundleView(organization.id, created[0]!.payment)), next: await nextStepFor(store, c, { paymentId: created[0]!.payment.id, customerId: body.customerId, attempt: { status: 'none' } }) }, 201);
    },
  );

  /** The client's recorded Owed entries named, oldest first by date (then number); 404 when one isn't such an entry. */
  async function oldestFirst(auth: FirmMoney, organizationId: string, customerId: string, currency: Currency, ids: readonly string[]): Promise<ReceivableRecord[]> {
    if (ids.length === 0) return [];
    if (new Set(ids).size !== ids.length) throw validationError('ALLOCATION_DUPLICATE', 'An entry is named twice', { field: 'receivableIds' });
    const found = new Map((await store.receivables.getByIds(organizationId, ids)).map((r) => [r.id, r]));
    const owed = ids.map((id) => {
      const r = found.get(id);
      if (!r || r.deletedAt || !isWorkableCharge(auth, r) || r.customerId !== customerId) throw new ApiError('NOT_FOUND', 'No such receivable', { receivableId: id });
      if (r.currency !== currency) throw validationError('CURRENCY_MISMATCH', 'An entry is in another currency', { receivableId: id });
      return r;
    });
    return owed.sort((a, b) => (a.postingDate !== b.postingDate ? (a.postingDate < b.postingDate ? -1 : 1) : a.number < b.number ? -1 : 1));
  }

  /** The whole bundle as it reads now, from any one of its payments, in the order recorded. */
  async function bundleView(organizationId: string, first: PaymentRecord) {
    const own = (await store.cheques.forPayments(organizationId, [first.id])).get(first.id);
    const bundleId = own?.bundleId ?? null;
    const cheques = bundleId ? (await store.cheques.list(organizationId, { bundleId }, { limit: 200, cursor: null })).items : own ? [own] : [];
    const byPayment = new Map(cheques.map((ch) => [ch.paymentId, ch]));
    const byPaymentView = (paymentId: string) => {
      const ch = byPayment.get(paymentId);
      return ch ? serializeCheque(ch) : null;
    };
    const payments = (await Promise.all(cheques.map((ch) => store.payments.getById(organizationId, ch.paymentId!)))).filter((p): p is PaymentRecord => p !== null).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const allocations = await store.payments.listAllocationsFor(organizationId, payments.map((p) => p.id));
    const receivables = new Map((await store.receivables.getByIds(organizationId, [...new Set(allocations.map((a) => a.receivableId))])).map((r) => [r.id, r]));
    const today = first.receivedOn;
    const views = payments.map((p) => ({
      ...serializePayment(p, allocations.filter((a) => a.paymentId === p.id).map((a) => serializeAllocation(a, receivables.get(a.receivableId) ?? null, p.currency, today)), null, null),
      cheque: byPaymentView(p.id),
    }));
    return { bundleId: bundleId ?? first.id, payments: views, cheques: payments.map((p) => serializeCheque(byPayment.get(p.id)!)) };
  }

  return app;
}
