import { createRoute, OpenAPIHono, type z } from '@hono/zod-openapi';
import { assertWithholdingOn } from '../jurisdictions/offered.js';
import { withholdingFields, withholdingFromBody, withholdingInvalid, type Withholding } from '../issuing/withholding.js';
import { featureOn } from '../feature-grants.js';
import { remindedFieldOf } from '../reminders/customer-reminder.js';
import { incomeBackingFor, principalOf } from '../income/amount-backing-load.js';
import type { Context } from 'hono';
import { actorOf, lazyPostingOf, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { boundedDate, parseAmount, todayFor, validationError } from '../agreements/compose.js';
import type { IsoDate } from '../dates.js';
import { postDueItems } from '../agreements/posting.js';
import { ApiError } from '../errors.js';
import { accountSummaries, resolvePaymentAccount } from '../payment-accounts/compose.js';
import { applyRequestKey, assertSameRequest, idempotent, paymentRequestKey } from '../idempotency.js';
import { writeRefusal } from '../auth/writability.js';
import { assertNoInvoiceDocument } from '../payments/document-guard.js';
import { isMalafatsOwnCredit, isOwnCapture, isOwnProfile, mayCorrectMoney, isWorkableCharge, mayRecordReceived, pastMoneyDate, roleDecidesMoney, type FirmMoney } from '../income/compose.js';
import { notOwner } from '../personal-profile.js';
import { formatMoney, type Currency } from '../money.js';
import { checkCredit, splitCredit } from '../payments/credit.js';
import { InsufficientCapacity, LockConflict } from '../repositories/memory.js';
import type { AllocationRecord, CreditRecord, LedgerStore, NewCheque, PaymentAccountSummary, PaymentMethod, PaymentRecord, ReceivableFilter, ReceivableRecord } from '../repositories/ports.js';
import { amountRangeOf, COUNT_ONLY_CAP, listSearchOf } from '../search/list-search.js';
import { chequeFromBody, type ChequeBody } from '../cheques/service.js';
import { validateAllocations } from '../payments/allocate.js';
import { splitsByEntry } from '../issuing/documents-due.js';
import { nextStepFor } from '../issuing/next-step-store.js';
import { allocationFailure } from '../payments/allocation-error.js';
import {
  CreditRequestSchema,
  CreditResponseSchema,
  CreditsResponseSchema,
  ListReceivablesQuerySchema,
  ReceivablePageSchema,
  ReceivableIdParamSchema,
  ReceivableSchema,
  SettleReceivableRequestSchema,
  SettleReceivableResponseSchema,
  UndoWriteOffResponseSchema,
  WriteOffRequestSchema,
  WriteOffResponseSchema,
  WrittenOffBucketSchema,
  WrittenOffQuerySchema,
} from '../schemas.js';
import { decodeDateCursor, encodeDateCursor, serializeWithoutCurrencies } from './without-bucket.js';
import type { WithoutReceiptCurrency } from '../repositories/ports.js';
import { officeWriterField, officeWritersOf } from '../office-writes/writers.js';
import { outstandingMinor, serializeAllocation, serializeCredit, serializePayment, serializeReceivable } from '../serializers.js';
import { conflictResponse, encodeNextCursor, errorResponses, IdempotencyHeaderSchema, notFoundResponse, toPageRequest, validationResponse } from './shared.js';

/** MUT-1662 (ADR-537): Won't be paid's three routes; app.ts answers them 404 before authentication when WRITE_OFF is off. */
export const WRITE_OFF_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/receivables/written-off',
  'POST /v1/receivables/:receivableId/write-off',
  'POST /v1/receivables/:receivableId/undo-write-off',
]);

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });

/** MUT-709: the payment an earlier attempt of this same request recorded, or null. The same key with other details is refused. */
export async function settledBefore(store: LedgerStore, c: Context<AppEnv>): Promise<PaymentRecord | null> {
  const request = paymentRequestKey(c);
  const earlier = request ? await store.payments.findByClientRequestKey(sessionAuth(c).organization.id, { prefix: request.prefix }) : null;
  assertSameRequest(request, earlier?.clientRequestKey);
  return earlier;
}

/**
 * MUT-65 / MUT-709 / MUT-661: one payment against a captured Owed, with its one allocation. The settle route and the
 * settle-and-issue route (ADR-280) both run exactly this; `earlier` is true when the Idempotency-Key had already
 * recorded the payment (a retry after a 5xx), so nothing new was recorded.
 */
export async function settleOwed(
  store: LedgerStore,
  c: Context<AppEnv>,
  asked: ReceivableRecord,
  body: z.infer<typeof SettleReceivableRequestSchema>,
): Promise<{ receivable: ReturnType<typeof serializeReceivable>; payment: ReturnType<typeof serializePayment>; earlier: boolean }> {
  let receivable = asked;
  const { organization, user } = sessionAuth(c);
  const now = c.get('now')();
  const today = todayFor(organization, now);
  const currency = receivable.currency as Currency;
      // MUT-709: an earlier attempt of this request recorded the payment and then failed (a 5xx releases the key): answer
      // with that payment, before the outstanding check it would now fail, and record nothing.
      const clientRequestKey = paymentRequestKey(c)?.value ?? null;
      const earlier = await settledBefore(store, c);
      if (earlier) {
        const allocations = (await store.payments.listAllocations(organization.id, earlier.id)).map((a) => serializeAllocation(a, receivable, currency, today));
        return { receivable: serializeReceivable(receivable, today), payment: serializePayment(earlier, allocations, null, { userId: user.id, displayName: user.displayName }, 0n, undefined, await accountsOf(store, organization.id, earlier)), earlier: true };
      }
      // MUT-1662: money paid on a written-off Owed brings back what it pays (and no more): the write-off goes first, the
      // payment then settles it again. A payment that then fails writes the same amount off again, as it was.
      const reopen = await reopenForPayment(store, c, receivable, body.amount ? parseAmount(body.amount, currency) : null);
      if (reopen) receivable = reopen.receivable;
      try {
      const outstanding = receivable.deletedAt ? 0n : outstandingMinor(receivable);
      if (outstanding <= 0n) throw validationError('RECEIVABLE_NOT_OPEN', 'Nothing is outstanding on this receivable');
      const amountMinor = body.amount ? parseAmount(body.amount, currency) : outstanding;
      if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
      if (amountMinor > outstanding) {
        throw validationError('ALLOCATION_EXCEEDS_OUTSTANDING', 'The amount exceeds what is outstanding on this receivable', { outstanding: formatMoney({ minor: outstanding, currency }) });
      }
      const paidAt = body.paidAt ? pastMoneyDate(body.paidAt, today, 'paidAt') : today;
      const method = body.method ?? 'CASH';
      // MUT-1322 (ADR-705): the part the client withheld at source; the whole amount still settles.
      await assertWithholdingOn(store, organization.id, c.get('withholdingTax'), body.withholding);
      const withholding = withholdingFromBody(body.withholding, amountMinor, (text) => parseAmount(text, currency, 'withholding.amount'), withholdingInvalid);
      // MUT-1476 (ADR-482): the bank account it went into; absent takes the BANK default for a card or bank payment.
      const paymentAccountId = (await resolvePaymentAccount(store, organization.id, 'income', method, body.paymentAccountId, { defaultWhenAbsent: true })) ?? null;
      // MUT-1443: the cheque's details, saved with the payment in one write.
      const cheque = (await chequeFromBody(c, store, organization.id, method, body.cheque, paidAt, today)) ?? null;
      const created = await recordSettle(store, c, {
        customerId: receivable.customerId,
        projectId: receivable.projectId,
        currency,
        receivedOn: paidAt,
        method,
        captureSource: body.captureSource ?? null,
        allocations: [{ receivableId: receivable.id, amountMinor }],
        clientRequestKey,
        paymentAccountId,
        cheque,
        withholding,
      }, { receivableId: receivable.id });
      const settled = created.receivables[0];
      if (!settled) throw new ApiError('INTERNAL', 'The receivable vanished mid-settle');
      const allocationViews = created.allocations.map((a) => serializeAllocation(a, settled, currency, today));
      return { receivable: serializeReceivable(settled, today), payment: serializePayment(created.payment, allocationViews, null, { userId: user.id, displayName: user.displayName }, 0n, undefined, await accountsOf(store, organization.id, created.payment)), earlier: false };
      } catch (err) {
        // Whatever fails after the reopen (a date, an account, a race), the write-off goes back as it was.
        await restoreWriteOffs(store, c, reopen ? [reopen] : []);
        throw err;
      }
}

/**
 * MUT-1662: a payment on a written-off Owed takes the write-off back by what it pays: the part of the amount the Owed's
 * own outstanding does not cover (all of the write-off when no amount is given). Audited as an undo with source
 * `payment`. Null when nothing is written off or the amount fits what is outstanding.
 */
interface ReopenedWriteOff {
  receivable: ReceivableRecord;
  date: IsoDate;
  reason: string | null;
}

async function reopenForPayment(store: LedgerStore, c: Context<AppEnv>, receivable: ReceivableRecord, amountMinor: bigint | null, path: 'single' | 'lump_sum' | 'apply' = 'single'): Promise<ReopenedWriteOff | null> {
  const held = receivable.writtenOffMinor ?? 0n;
  if (held <= 0n || receivable.deletedAt) return null;
  const open = outstandingMinor(receivable);
  const need = amountMinor === null ? held : amountMinor - open;
  if (need <= 0n) return null;
  const { organization, user } = sessionAuth(c);
  const now = c.get('now')();
  const result = await store.receivables.undoWriteOff(organization.id, receivable.id, { amountMinor: need }, now, {
    auditFor: (r) => [{ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'receivable.write_off_undone', entityType: 'receivable', entityId: receivable.id, metadata: { source: 'payment', amount: formatMoney({ minor: r.reopenedMinor, currency: receivable.currency as Currency }) }, requestId: c.get('requestId') }],
  });
  if (result.kind !== 'done') return null;
  // docs/analytics/events.json `serverEvents.receivable_write_off_reopened` (contract 2.134.0): the way the payment arrived, nothing else.
  c.get('serverEvents').info({ event: 'receivable_write_off_reopened', path }, 'receivable_write_off_reopened');
  return { receivable: result.receivable, date: receivable.writtenOffOn ?? todayFor(organization, now), reason: receivable.writeOffReason ?? null };
}

/**
 * MUT-1662: the lump sum and the apply path: each entry of the request that is written off takes back what its allocation
 * needs, before the allocations are checked (a written-off entry reads as nothing outstanding). Returns the entries as
 * they read now, in the request's order, and what was reopened, for `restoreWriteOffs` when the write fails.
 */
async function reopenForPayments(store: LedgerStore, c: Context<AppEnv>, owed: readonly ReceivableRecord[], amountsMinor: ReadonlyArray<bigint>, path: 'lump_sum' | 'apply'): Promise<{ owed: ReceivableRecord[]; reopened: ReopenedWriteOff[] }> {
  const reopened: ReopenedWriteOff[] = [];
  const now: ReceivableRecord[] = [];
  try {
    for (const [i, r] of owed.entries()) {
      const reopen = await reopenForPayment(store, c, r, amountsMinor[i] ?? null, path);
      if (reopen) reopened.push(reopen);
      now.push(reopen?.receivable ?? r);
    }
  } catch (err) {
    await restoreWriteOffs(store, c, reopened);
    throw err;
  }
  return { owed: now, reopened };
}

/** MUT-1662: writes off again, dated and reasoned as before, what a payment that then failed had reopened. */
async function restoreWriteOffs(store: LedgerStore, c: Context<AppEnv>, reopened: readonly ReopenedWriteOff[]): Promise<void> {
  const { organization } = sessionAuth(c);
  const now = c.get('now')();
  for (const r of reopened) await store.receivables.writeOff(organization.id, r.receivable.id, { date: r.date, reason: r.reason }, now);
}

/**
 * MUT-65 / MUT-85 (D1): what the single settle and the lump sum share: ONE captured payment with its allocations, written
 * in one transaction with the receivables locked (all or nothing), a race answered 409, and the person's audits
 * (`payment.recorded`, then `receivable.settled` for each entry it settled). Returns the receivables as they read after
 * it, in the allocations' order.
 */
async function recordSettle(
  store: LedgerStore,
  c: Context<AppEnv>,
  input: { customerId: string; projectId: string | null; currency: Currency; receivedOn: string; method: PaymentMethod; captureSource: string | null; allocations: Array<{ receivableId: string; amountMinor: bigint }>; clientRequestKey: string | null; paymentAccountId: string | null; cheque: NewCheque | null; withholding?: Withholding | null; notes?: string | undefined },
  auditMetadata: { receivableId: string } | { receivableIds: string[]; entries: number },
): Promise<{ payment: PaymentRecord; allocations: AllocationRecord[]; receivables: ReceivableRecord[] }> {
  const { organization, user } = sessionAuth(c);
  const now = c.get('now')();
  const requestId = c.get('requestId');
  const amountMinor = input.allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
  let created;
  try {
    created = await store.payments.create(
      {
        organizationId: organization.id,
        customerId: input.customerId,
        projectId: input.projectId,
        currency: input.currency,
        amountMinor,
        receivedOn: input.receivedOn,
        method: input.method,
        reference: null,
        receiptNumber: null,
        notes: input.notes?.trim() || null,
        replacesPaymentId: null,
        requestId,
        createdByUserId: user.id,
        // MUT-61: a person settling their own Owed is a capture too (matches the migration's backfill rule).
        origin: 'CAPTURE',
        captureSource: input.captureSource,
        allocations: input.allocations,
        ...(input.paymentAccountId ? { paymentAccountId: input.paymentAccountId } : {}),
        ...(input.cheque ? { cheque: input.cheque } : {}),
        ...withholdingFields(input.withholding ?? null),
        clientRequestKey: input.clientRequestKey,
      },
      now,
    );
  } catch (err) {
    // The FOR UPDATE re-read found the capacity gone: another settle landed between our read and this write.
    if (err instanceof InsufficientCapacity || err instanceof LockConflict) throw new ApiError('CONFLICT', 'The receivable changed while settling; re-read and retry', { reason: 'VERSION_MISMATCH' });
    throw err;
  }
  const after = await store.receivables.getByIds(organization.id, input.allocations.map((a) => a.receivableId));
  const byId = new Map(after.map((r) => [r.id, r]));
  const receivables = input.allocations.flatMap((a) => byId.get(a.receivableId) ?? []);
  if (receivables.length !== input.allocations.length) throw new ApiError('INTERNAL', 'A receivable vanished mid-settle');

  const metadata = { number: created.payment.number, ...auditMetadata, amount: formatMoney({ minor: amountMinor, currency: input.currency }), currency: input.currency, ...(input.captureSource ? { captureSource: input.captureSource } : {}) };
  await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.recorded', entityType: 'payment', entityId: created.payment.id, metadata, requestId });
  await auditSettled(store, c, created.payment.id, receivables);
  return { ...created, receivables };
}

const NO_ACCOUNTS: ReadonlyMap<string, PaymentAccountSummary> = new Map();

/** MUT-1476: the profile's accounts, read only when the payment names one, so its answer carries the account summary. */
async function accountsOf(store: LedgerStore, organizationId: string, payment: PaymentRecord): Promise<ReadonlyMap<string, PaymentAccountSummary>> {
  return payment.paymentAccountId ? accountSummaries(store, organizationId) : NO_ACCOUNTS;
}

/** The person's `receivable.settled` for each entry a payment of theirs paid in full (settle, lump sum, apply). */
async function auditSettled(store: LedgerStore, c: Context<AppEnv>, paymentId: string, receivables: readonly ReceivableRecord[]): Promise<void> {
  const { organization, user } = sessionAuth(c);
  for (const r of receivables) {
    if (r.status === 'SETTLED') await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'receivable.settled', entityType: 'receivable', entityId: r.id, metadata: { paymentId }, requestId: c.get('requestId') });
  }
}

/** The receivables named, in that order; 404 unless each is a charge of this client a person may pay here (`isWorkableCharge`). */
async function recordedOwedOf(store: LedgerStore, auth: FirmMoney, organizationId: string, customerId: string, ids: readonly string[]): Promise<ReceivableRecord[]> {
  const found = new Map((await store.receivables.getByIds(organizationId, ids)).map((r) => [r.id, r]));
  return ids.map((id) => {
    const r = found.get(id);
    // A missing one, one Malafat still works itself, a tax invoice's (paid by its receipt, ADR-280.4) or another client's: 404, nothing written.
    if (!r || r.deletedAt || !isWorkableCharge(auth, r) || r.customerId !== customerId) throw new ApiError('NOT_FOUND', 'No such receivable', { receivableId: id });
    return r;
  });
}

/**
 * MUT-1015 (ADR-373): a person applies money they logged as Received (their own POSTED capture, on a profile they own,
 * not a Malafat firm's: anything else is 404) to their client's recorded Owed entries: an allocation of that same
 * payment, never a second one, in one transaction. The sum may be less than what is unallocated; the rest stays so.
 * No client: 422 CUSTOMER_REQUIRED. Entries as the lump sum (404, 422 reasons). Money that already has its document may
 * be applied; only an entry with an issued payment request then refuses it (409 HAS_DOCUMENT: that request's
 * invoice-receipt would document the same money twice). A race is 409. `earlier`: a retry with the same key after a 5xx
 * answers with the rows the first attempt wrote (`applyRequestKey`), never applying the money twice.
 */
export async function applyReceived(
  store: LedgerStore,
  c: Context<AppEnv>,
  paymentId: string,
  body: { allocations: Array<{ receivableId: string; amount: string }>; paymentAccountId?: string | null | undefined },
): Promise<{ payment: ReturnType<typeof serializePayment>; receivables: ReceivableRecord[]; documented: boolean; inShares: boolean; earlier: boolean }> {
  const auth = sessionAuth(c);
  const { organization, user } = auth;
  const now = c.get('now')();
  const today = todayFor(organization, now);
  const notFound = () => new ApiError('NOT_FOUND', 'No such payment');
  // While Malafat owns its firm's money it keeps its own preview and allocate flow. MUT-2786: once MTB3A owns it, whoever
  // records payments applies them, whichever app recorded the payment.
  if (!mayRecordReceived(auth)) throw notFound();
  const payment = await store.payments.getById(organization.id, paymentId);
  if (!payment || (roleDecidesMoney(auth) ? payment.status !== 'POSTED' : !isOwnCapture(payment, user.id))) throw notFound();
  const currency = payment.currency as Currency;
  // The payment as it reads now, and whether it is a lump sum (ADR-372: its documents are one per entry).
  const view = async (current: PaymentRecord, receivables: readonly ReceivableRecord[]) => {
    const byId = new Map(receivables.map((r) => [r.id, r]));
    const live = await store.payments.listAllocations(organization.id, current.id);
    const views = live.map((a) => serializeAllocation(a, byId.get(a.receivableId) ?? null, currency, today));
    return { payment: serializePayment(current, views, null, { userId: user.id, displayName: user.displayName }, 0n, undefined, await accountsOf(store, organization.id, current)), inShares: splitsByEntry({ origin: current.origin, amountMinor: current.amountMinor, allocations: live }) };
  };

  // MUT-1476 (ADR-482): the account the money went into; absent keeps what it has.
  const resolveNamedAccount = async () => (body.paymentAccountId === undefined ? undefined : ((await resolvePaymentAccount(store, organization.id, 'income', payment.method, body.paymentAccountId, { defaultWhenAbsent: false })) ?? null));
  const withAccount = async (current: PaymentRecord, named: string | null | undefined): Promise<PaymentRecord> => {
    if (named === undefined || named === (current.paymentAccountId ?? null)) return current;
    const set = await store.payments.setPaymentAccount(organization.id, current.id, user.id, current.version, named, now, roleDecidesMoney(auth));
    if (set.kind === 'not_found') throw notFound();
    if (set.kind === 'stale') throw new ApiError('CONFLICT', 'The payment changed while applying; re-read and retry', { reason: 'VERSION_MISMATCH' });
    await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'payment.account_set', entityType: 'payment', entityId: current.id, metadata: { named: named !== null, version: set.record.version }, requestId: c.get('requestId') });
    return set.record;
  };

  const request = applyRequestKey(c);
  const clientRequestKey = request?.value ?? null;
  const earlier = request ? await store.payments.allocationsByRequestKey(organization.id, { prefix: request.prefix }) : [];
  assertSameRequest(request, earlier[0]?.clientRequestKey);
  if (earlier.length > 0 && earlier.every((a) => a.paymentId === payment.id)) {
    const ids = earlier.map((a) => a.receivableId);
    const byId = new Map((await store.receivables.getByIds(organization.id, ids)).map((r) => [r.id, r]));
    const receivables = ids.flatMap((id) => byId.get(id) ?? []);
    // The documents are the route's to find again (it answers with those issued before, or issues what is missing).
    // MUT-2832: the earlier attempt may have stopped at the account (the payment's month was closed): this one sets it.
    return { ...(await view(await withAccount(payment, await resolveNamedAccount()), receivables)), receivables, documented: false, earlier: true };
  }

  if (!payment.customerId) throw validationError('CUSTOMER_REQUIRED', 'Link this payment to a client first (PUT /v1/payments/{id}/client)', { paymentId: payment.id });
  const ids = body.allocations.map((a) => a.receivableId);
  const found = await recordedOwedOf(store, auth, organization.id, payment.customerId, ids);
  const allocations = body.allocations.map((a, i) => ({ receivableId: a.receivableId, amountMinor: parseAmount(a.amount, currency, `allocations[${i}].amount`) }));
  const unallocated = payment.amountMinor - payment.allocatedMinor;
  const requested = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
  if (unallocated <= 0n) throw allocationFailure({ reason: 'ALLOCATION_EXCEEDS_PAYMENT', excessMinor: requested }, currency);
  // MUT-1662: an entry that is written off takes back what its allocation pays, before the allocations are checked.
  const { owed, reopened } = await reopenForPayments(store, c, found, allocations.map((a) => a.amountMinor), 'apply');
  try {
  const checked = validateAllocations({ customerId: payment.customerId, currency, amountMinor: unallocated, allocations, receivables: owed });
  if (!checked.ok) throw allocationFailure(checked.error, currency);

  // AC5: money with its own document may be applied (documents-due asks for no second one), except to an entry whose
  // payment request would be due an invoice-receipt for the same money.
  const document = await store.issuing.moneyDocumentOn(organization.id, payment.id);
  if (document) {
    const withRequest = (await store.issuing.dueInputs(organization.id)).receivables.find((r) => ids.includes(r.id) && r.paymentRequestId);
    if (withRequest) throw new ApiError('CONFLICT', 'This money already has its document, and this entry has a payment request', { reason: 'HAS_DOCUMENT', documentId: document.id, docType: document.docType, number: document.number, receivableId: withRequest.id });
  }

  // Checked before anything is written.
  const namedAccount = await resolveNamedAccount();

  let applied;
  try {
    applied = await store.payments.allocate(organization.id, payment.id, checked.value.allocations, now, clientRequestKey);
  } catch (err) {
    // The FOR UPDATE re-read found the capacity gone: another settle, apply or undo landed between our read and this write.
    if (err instanceof InsufficientCapacity || err instanceof LockConflict) throw new ApiError('CONFLICT', 'The payment or an entry changed while applying; re-read and retry', { reason: 'VERSION_MISMATCH' });
    throw err;
  }
  if (!applied) throw notFound();
  applied = { ...applied, payment: await withAccount(applied.payment, namedAccount) };
  const after = await store.receivables.getByIds(organization.id, ids);
  const byId = new Map(after.map((r) => [r.id, r]));
  const receivables = ids.flatMap((id) => byId.get(id) ?? []);
  const unallocatedAfter = applied.payment.amountMinor - applied.payment.allocatedMinor;
  await store.audit.append({
    organizationId: organization.id,
    actorType: 'USER',
    actorId: user.id,
    action: 'payment.applied',
    entityType: 'payment',
    entityId: payment.id,
    metadata: { allocations: checked.value.allocations.map((a) => ({ receivableId: a.receivableId, amount: formatMoney({ minor: a.amountMinor, currency }) })), unallocatedAfter: formatMoney({ minor: unallocatedAfter, currency }) },
    requestId: c.get('requestId'),
  });
  await auditSettled(store, c, payment.id, receivables);
  return { ...(await view(applied.payment, receivables)), receivables, documented: document !== null, earlier: false };
  } catch (err) {
    await restoreWriteOffs(store, c, reopened);
    throw err;
  }
}

/**
 * MUT-85 (ADR-372): one payment that pays several of a client's Owed entries, one allocation each, in one transaction.
 * The request names every allocation (the client works out oldest first; the server validates, never re-allocates):
 * each an Owed a person recorded (origin ADJUSTMENT; any other, another client's or a missing one is 404, as the single
 * settle), in the request's currency, no more than it still owes, no entry twice (422 with the allocation reasons). The
 * payment's amount is their sum and its matter the one they share (else none). A race with another settle is 409.
 * `earlier` as settleOwed (MUT-709): a retry after a 5xx answers with the payment recorded before, as it reads now.
 */
export async function settleOwedBatch(
  store: LedgerStore,
  c: Context<AppEnv>,
  body: { customerId: string; currency: Currency; allocations: Array<{ receivableId: string; amount: string }>; paidAt?: string | undefined; method?: PaymentMethod | undefined; captureSource?: string | undefined; paymentAccountId?: string | null | undefined; cheque?: ChequeBody | undefined; notes?: string | undefined },
): Promise<{ payment: ReturnType<typeof serializePayment>; receivables: ReceivableRecord[]; earlier: boolean }> {
  const { organization, user } = sessionAuth(c);
  const today = todayFor(organization, c.get('now')());
  const { currency } = body;
  const ids = body.allocations.map((a) => a.receivableId);
  const view = async (payment: PaymentRecord, allocations: readonly AllocationRecord[], receivables: readonly ReceivableRecord[]) => {
    const byId = new Map(receivables.map((r) => [r.id, r]));
    const views = allocations.map((a) => serializeAllocation(a, byId.get(a.receivableId) ?? null, currency, today));
    return serializePayment(payment, views, null, { userId: user.id, displayName: user.displayName }, 0n, undefined, await accountsOf(store, organization.id, payment));
  };

  const request = paymentRequestKey(c);
  const clientRequestKey = request?.value ?? null;
  const earlier = request ? await store.payments.findByClientRequestKey(organization.id, { prefix: request.prefix }) : null;
  assertSameRequest(request, earlier?.clientRequestKey);
  if (earlier) {
    const allocations = await store.payments.listAllocations(organization.id, earlier.id);
    const receivables = await store.receivables.getByIds(organization.id, allocations.map((a) => a.receivableId));
    const byId = new Map(receivables.map((r) => [r.id, r]));
    return { payment: await view(earlier, allocations, receivables), receivables: allocations.flatMap((a) => byId.get(a.receivableId) ?? []), earlier: true };
  }

  const found = await recordedOwedOf(store, sessionAuth(c), organization.id, body.customerId, ids);
  const allocations = body.allocations.map((a, i) => ({ receivableId: a.receivableId, amountMinor: parseAmount(a.amount, currency, `allocations[${i}].amount`) }));
  const amountMinor = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
  // MUT-1662: an entry that is written off takes back what its allocation pays, before the allocations are checked.
  const { owed, reopened } = await reopenForPayments(store, c, found, allocations.map((a) => a.amountMinor), 'lump_sum');
  try {
  const checked = validateAllocations({ customerId: body.customerId, currency, amountMinor, allocations, receivables: owed });
  if (!checked.ok) throw allocationFailure(checked.error, currency);
  const paidAt = body.paidAt ? pastMoneyDate(body.paidAt, today, 'paidAt') : today;
  const matters = new Set(owed.map((r) => r.projectId));
  const [only] = matters;
  const method = body.method ?? 'CASH';
  // MUT-1476 (ADR-482): the bank account it went into; absent takes the BANK default for a card or bank payment.
  const paymentAccountId = (await resolvePaymentAccount(store, organization.id, 'income', method, body.paymentAccountId, { defaultWhenAbsent: true })) ?? null;
  // MUT-1443: the cheque's details, saved with the payment in one write.
  const cheque = (await chequeFromBody(c, store, organization.id, method, body.cheque, paidAt, today)) ?? null;
  const created = await recordSettle(
    store,
    c,
    { customerId: body.customerId, projectId: matters.size === 1 ? (only ?? null) : null, currency, receivedOn: paidAt, method, captureSource: body.captureSource ?? null, allocations: checked.value.allocations, clientRequestKey, paymentAccountId, cheque, notes: body.notes },
    { receivableIds: ids, entries: ids.length },
  );
  return { payment: await view(created.payment, created.allocations, created.receivables), receivables: created.receivables, earlier: false };
  } catch (err) {
    await restoreWriteOffs(store, c, reopened);
    throw err;
  }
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
      const filter: ReceivableFilter = {
        ...(q.customerId ? { customerId: q.customerId } : {}),
        ...(q.projectId ? { projectId: q.projectId } : {}),
        ...(q.currency ? { currency: q.currency } : {}),
        ...(q.status ? { status: q.status } : {}),
        ...(q.origin ? { origin: q.origin } : {}),
        ...(q.dueBefore ? { dueBefore: q.dueBefore } : {}),
        ...(q.dueAfter ? { dueAfter: q.dueAfter } : {}),
        // MUT-1988: search, the posting-date window and the gross range.
        ...(listSearchOf(q.q) ? { search: listSearchOf(q.q)! } : {}),
        ...(q.from ? { postedFrom: q.from } : {}),
        ...(q.to ? { postedTo: q.to } : {}),
        ...(q.amountMin !== undefined || q.amountMax !== undefined ? { amountRange: amountRangeOf(q) } : {}),
      };
      if (q.count === 'only') return c.json({ items: [], nextCursor: null, count: await store.receivables.count(organization.id, filter, COUNT_ONLY_CAP) }, 200);
      const page = await store.receivables.list(organization.id, filter, toPageRequest(q));
      // MUT-1777: "Added by ‹office›" on the Owed an accountant's office recorded or amended.
      const writers = await officeWritersOf(store, organization.id, 'receivable', page.items.map((r) => r.id));
      // MUT-2027: each row's backing document and state (business profiles only).
      const backing = await incomeBackingFor(store, organization, today, { receivables: page.items }, principalOf(c));
      const reminded = await remindedFieldOf(store, organization.id, await featureOn(c, store, 'customer_reminders'), page.items.map((r) => r.customerId));
      return c.json({ items: page.items.map((r) => ({ ...serializeReceivable(r, today), ...backing.receivable(r), ...officeWriterField(writers, r.id), ...reminded(r.customerId) })), nextCursor: encodeNextCursor(page.nextCursor) }, 200);
    },
  );

  // ---- MUT-1662: the Written off view, before `/{receivableId}` so the word is never read as an id ----
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/receivables/written-off',
      tags: ['Receivables'],
      summary: 'The Written off bucket: owed income the person will not collect (MUT-1662)',
      description: 'Per currency the total written off and the count (never summed across currencies), plus a page of the items, newest write-off first. Session only. Since 1.413.0-mut1662.',
      security: [{ session: [] }, { deviceSession: [] }],
      middleware: [requireScope('payments:read')] as const,
      request: { query: WrittenOffQuerySchema },
      responses: { 200: { description: 'The bucket', content: { 'application/json': { schema: WrittenOffBucketSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const rows = await store.receivables.listWrittenOff(organization.id);
      const cursor = q.cursor ? decodeDateCursor(q.cursor) : null;
      const dateOf = (r: ReceivableRecord) => r.writtenOffOn ?? '';
      const after = cursor ? rows.filter((r) => dateOf(r) < cursor.occurredOn || (dateOf(r) === cursor.occurredOn && r.id < cursor.id)) : rows;
      const limit = q.limit ?? 50;
      const page = after.slice(0, limit);
      const last = page[page.length - 1];
      const byCurrency = new Map<string, WithoutReceiptCurrency>();
      for (const r of rows) {
        const row = byCurrency.get(r.currency) ?? { currency: r.currency, totalMinor: 0n, count: 0, categories: [] };
        byCurrency.set(r.currency, { ...row, totalMinor: row.totalMinor + (r.writtenOffMinor ?? 0n), count: row.count + 1 });
      }
      const currencies = [...byCurrency.values()].sort((a, b) => b.count - a.count || (a.currency < b.currency ? -1 : 1));
      const items = await Promise.all(
        page.map(async (r) => ({
          id: r.id,
          number: r.number,
          customerId: r.customerId,
          amount: formatMoney({ minor: r.writtenOffMinor ?? 0n, currency: r.currency as Currency }),
          currency: r.currency as Currency,
          date: r.writtenOffOn ?? null,
          reason: r.writeOffReason ?? null,
          taxInvoiceNumber: (await store.issuing.invoiceDocumentOn(organization.id, r.id))?.number ?? null,
          version: r.version,
        })),
      );
      return c.json({ currencies: serializeWithoutCurrencies(currencies), items, nextCursor: after.length > limit && last ? encodeDateCursor({ occurredOn: dateOf(last), id: last.id }) : null }, 200);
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
      const writers = await officeWritersOf(store, organization.id, 'receivable', [receivable.id]);
      // MUT-1662: Won't be paid names the tax invoice the write-off leaves standing, before it is confirmed.
      const taxInvoice = await store.issuing.invoiceDocumentOn(organization.id, receivable.id);
      const backing = await incomeBackingFor(store, organization, today, { receivables: [receivable] }, principalOf(c));
      const reminded = await remindedFieldOf(store, organization.id, await featureOn(c, store, 'customer_reminders'), [receivable.customerId]);
      return c.json({ ...serializeReceivable(receivable, today), taxInvoiceNumber: taxInvoice?.number ?? null, ...backing.receivable(receivable), ...officeWriterField(writers, receivable.id), ...reminded(receivable.customerId) }, 200);
    },
  );

  // ---- credits (M4 brief decision 5) ----
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/{receivableId}/credits',
      tags: ['Receivables'],
      summary: 'Credit a posted receivable without changing its posted figures',
      description: 'Append-only. outstanding = gross − paid − credited; the credit’s VAT share is split at the receivable’s frozen rate and treatment. A credit beyond the outstanding is refused with 422 CREDIT_EXCEEDS_OUTSTANDING (what was paid is not refunded by a credit). This is the explicit adjustment the supplement safeguard, a waived-but-posted retainer month and the archive guard point to. MUT-453: a session or device session may credit on a profile the person owns (its creator or a co-owner; otherwise 403 READ_ONLY_PROFILE, reason NOT_OWNER), and only an amount owed a person recorded (origin ADJUSTMENT); any other is 404. A person’s effectiveDate is not after today nor more than ten years back; an API key’s is within ten years either way (MUT-232) (422 DATE_INVALID, details.bound). MUT-712: on a Malafat firm the role decides (a Partner credits Owed, 403 READ_ONLY_PROFILE with details.role otherwise), whichever app recorded it, and an Owed an invoice stands on is 409 HAS_DOCUMENT; Malafat reaches it as the person with its delegated token.',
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
        const auth = sessionAuth(c);
        const { user, membershipRole, writerOfRecord } = auth;
        // MUT-712: on a Malafat firm the role decides (Owed is a Partner's); elsewhere the owner rule.
        if (roleDecidesMoney(auth)) {
          if (!mayCorrectMoney(organization, user.id, membershipRole, auth, 'owed')) throw writerOfRecord === 'MALAFAT' ? writeRefusal('payments', writerOfRecord, membershipRole) : notOwner();
        } else if (!isOwnProfile(organization, user.id, membershipRole)) throw notOwner();
      }
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const receivable = await store.receivables.getById(organization.id, c.req.valid('param').receivableId);
      // MUT-453 (review D5): a person credits only what a person recorded; a disconnected Malafat firm's installments and
      // retainer charges stay Malafat's (the same rule settle keeps below). MUT-2684: a Partner credits them once MTB3A owns the
      // money, and before that from Malafat, which wrote them.
      if (!receivable || (actor.actorType === 'USER' && !isWorkableCharge(sessionAuth(c), receivable) && !isMalafatsOwnCredit(sessionAuth(c), receivable))) throw new ApiError('NOT_FOUND', 'No such receivable');
      // MUT-712: a person's credit never touches an Owed an invoice stands on; the partner's credit note is the way.
      if (actor.actorType === 'USER') await assertNoInvoiceDocument(store, organization.id, receivable.id);
      const currency = receivable.currency as Currency;
      const amountMinor = parseAmount(body.amount, currency);
      // MUT-453 (review fix): a person's credit is dated like any money they record (not after today, ten-year floor,
      // ADR-086); Malafat's key is bounded to ten years either way (MUT-232).
      const effectiveDate = !body.effectiveDate ? today : actor.actorType === 'USER' ? pastMoneyDate(body.effectiveDate, today, 'effectiveDate') : boundedDate(body.effectiveDate, today, 'effectiveDate');
      const check = checkCredit({ amountMinor, outstandingMinor: outstandingMinor(receivable), status: receivable.status });
      if (!check.ok) {
        throw validationError(check.reason, check.reason === 'CREDIT_EXCEEDS_OUTSTANDING' ? 'The credit exceeds what is outstanding on this receivable' : check.reason === 'RECEIVABLE_NOT_OPEN' ? 'Nothing is outstanding on this receivable' : 'amount must be positive', {
          ...(check.outstandingMinor !== undefined ? { outstanding: formatMoney({ minor: check.outstandingMinor, currency }) } : {}),
        });
      }
      const split = splitCredit({ amountMinor, treatment: receivable.vatTreatment, rateBasisPoints: receivable.vatRateBasisPoints });
      let result;
      try {
        // MUT-456: the audit row commits with the credit, or neither does.
        const auditFor = (r: { receivable: ReceivableRecord; credit: CreditRecord }) => [
          { organizationId: organization.id, ...actor, action: 'receivable.credited', entityType: 'receivable', entityId: receivable.id, metadata: { creditId: r.credit.id, amount: body.amount, reason: body.reason, ...(body.reasonCode ? { reasonCode: body.reasonCode } : {}), settled: r.receivable.status === 'SETTLED' }, requestId: c.get('requestId') },
        ];
        result = await store.receivables.credit(organization.id, receivable.id, { amountMinor: split.amountMinor, netMinor: split.netMinor, vatMinor: split.vatMinor, reason: body.reason, reasonCode: body.reasonCode ?? null, effectiveDate, requestId: c.get('requestId') }, now, { auditFor });
      } catch (err) {
        if (err instanceof InsufficientCapacity) throw new ApiError('CONFLICT', 'The receivable changed while crediting; re-read and retry', { reason: 'VERSION_MISMATCH' });
        throw err;
      }
      if (!result) throw new ApiError('NOT_FOUND', 'No such receivable');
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

  // ---- MUT-1662: won't be paid ----
  /** The credit rule's gate (the owner's, or a Malafat firm's role), checked before any lookup. */
  function assertMayWriteOff(c: Context<AppEnv>): void {
    const auth = sessionAuth(c);
    const { organization, user, membershipRole, writerOfRecord } = auth;
    if (roleDecidesMoney(auth)) {
      if (!mayCorrectMoney(organization, user.id, membershipRole, auth, 'owed')) throw writerOfRecord === 'MALAFAT' ? writeRefusal('payments', writerOfRecord, membershipRole) : notOwner();
    } else if (!isOwnProfile(organization, user.id, membershipRole)) throw notOwner();
  }

  /** A person writes off only an Owed a person recorded or an issued document made; an installment or retainer charge only once MTB3A owns the firm's money (MUT-2787). */
  async function writableOwed(c: Context<AppEnv>, receivableId: string): Promise<ReceivableRecord> {
    const { organization } = sessionAuth(c);
    const receivable = await store.receivables.getById(organization.id, receivableId);
    if (!receivable || (!isWorkableCharge(sessionAuth(c), receivable) && receivable.origin !== 'ISSUED_DOCUMENT')) throw new ApiError('NOT_FOUND', 'No such receivable');
    return receivable;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/{receivableId}/write-off',
      tags: ['Receivables'],
      summary: 'Write off the unpaid rest of an owed item: it will not be paid (MUT-1662)',
      description:
        'The unpaid rest (gross − paid − credited) is written off on `date` (default today, never after it) with an optional reason. The item leaves Owed, overdue and the reminders, and joins the Written off view; it counts as no money received. Whatever was already paid stays paid. A tax invoice already issued for it is not touched: no credit note is made, and `taxInvoice` names it so the client can flag it for the accountant. Since 1.667.0-mut2560, on a firm connected to Malafat whose money MTB3A owns, this also covers what Malafat recorded, by the person’s role (ADR-815). 409 NOTHING_OUTSTANDING when nothing is left to write off. Session only, on a profile the person owns (or a Malafat firm by role). Since 1.413.0-mut1662.',
      security: [{ session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'receivables.write-off')] as const,
      request: { params: ReceivableIdParamSchema, headers: IdempotencyHeaderSchema, body: jsonBody(WriteOffRequestSchema) },
      responses: { 200: { description: 'Written off', content: { 'application/json': { schema: WriteOffResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      assertMayWriteOff(c);
      const { organization, user } = sessionAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const receivable = await writableOwed(c, c.req.valid('param').receivableId);
      const date = body.date ? pastMoneyDate(body.date, today, 'date') : today;
      const taxInvoice = await store.issuing.invoiceDocumentOn(organization.id, receivable.id);
      const currency = receivable.currency as Currency;
      const result = await store.receivables.writeOff(organization.id, receivable.id, { date, reason: body.reason ?? null }, now, {
        auditFor: (r) => [
          { organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'receivable.written_off', entityType: 'receivable', entityId: receivable.id, metadata: { amount: formatMoney({ minor: r.writtenOffMinor, currency }), currency, date, ...(body.reason ? { reason: body.reason } : {}), partial: r.receivable.paidMinor > 0n || r.receivable.creditedMinor > 0n, ...(taxInvoice ? { taxInvoiceNumber: taxInvoice.number } : {}) }, requestId: c.get('requestId') },
        ],
      });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receivable');
      if (result.kind === 'nothing_outstanding') throw new ApiError('CONFLICT', 'Nothing is outstanding on this receivable', { reason: 'NOTHING_OUTSTANDING' });
      return c.json({ receivable: serializeReceivable(result.receivable, today), taxInvoice: taxInvoice ? { number: taxInvoice.number } : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/receivables/{receivableId}/undo-write-off',
      tags: ['Receivables'],
      summary: 'Take a write-off back: the written-off amount is owed again (MUT-1662)',
      description: 'All of what was written off is owed again, with its original due date. 409 NOT_WRITTEN_OFF when nothing is written off. A payment recorded on a written-off item reopens only what it pays, on its own. Since 1.413.0-mut1662.',
      security: [{ session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireScope('payments:write'), idempotent(store, 'receivables.undo-write-off')] as const,
      request: { params: ReceivableIdParamSchema, headers: IdempotencyHeaderSchema },
      responses: { 200: { description: 'Owed again', content: { 'application/json': { schema: UndoWriteOffResponseSchema } } }, ...notFoundResponse, ...conflictResponse, ...errorResponses },
    }),
    async (c) => {
      assertMayWriteOff(c);
      const { organization, user } = sessionAuth(c);
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const receivable = await writableOwed(c, c.req.valid('param').receivableId);
      const currency = receivable.currency as Currency;
      const result = await store.receivables.undoWriteOff(organization.id, receivable.id, { amountMinor: null }, now, {
        auditFor: (r) => [{ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'receivable.write_off_undone', entityType: 'receivable', entityId: receivable.id, metadata: { source: 'undo', amount: formatMoney({ minor: r.reopenedMinor, currency }) }, requestId: c.get('requestId') }],
      });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such receivable');
      if (result.kind === 'not_written_off') throw new ApiError('CONFLICT', 'Nothing is written off on this receivable', { reason: 'NOT_WRITTEN_OFF' });
      return c.json({ receivable: serializeReceivable(result.receivable, today), reopened: formatMoney({ minor: result.reopenedMinor, currency }) }, 200);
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
        'For a session\'s own captures, not Malafat\'s multi-receivable allocation UI: amount defaults to the full outstanding amount; paidAt defaults to today and may not be later than today and not more than ten years before it (MUT-227), matching the rule ADR-038 ports to the server for this new surface — paidAt is never set directly, it comes from the payment this creates. Only an entry captured through POST /v1/income (origin ADJUSTMENT) can be settled here; any other receivable answers 404. An Owed an issued tax invoice owns is paid by issuing a receipt (POST /v1/receivables/{id}/settle-and-issue, MUT-661). An entry dated after today (MUT-392) may be settled: from that payment it counts in every figure (D2, counts once money moves). MUT-709: a retry with the same Idempotency-Key after a 5xx answers with the payment the earlier attempt recorded, never a second one. Since 1.667.0-mut2560, on a firm connected to Malafat whose money MTB3A owns, this also covers what Malafat recorded, by the person’s role (ADR-815).',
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
      // DELETE /v1/income/{id} (routes/income.ts). MUT-2786: on a connected firm whose money MTB3A owns they are paid here too.
      // MUT-2824: an invoice may have taken the entry since an earlier attempt paid it; the retry still finds that payment.
      if (!receivable || (!isWorkableCharge(sessionAuth(c), receivable) && !(await settledBefore(store, c)))) throw new ApiError('NOT_FOUND', 'No such receivable');
      const { payment, receivable: settled } = await settleOwed(store, c, receivable, body);
      // MUT-1957: this route never issues, so the document is offered, or the place it waits is named.
      const next = await nextStepFor(store, c, { paymentId: payment.id, customerId: receivable.customerId, attempt: { status: 'none' }, ...(body.offerAfterSaving === false ? { offerAfterSaving: false } : {}) });
      return c.json({ receivable: settled, payment, next }, 201);
    },
  );

  return app;
}
