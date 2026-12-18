import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { validationError } from '../agreements/compose.js';
import type { IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { formatMoney, type Currency } from '../money.js';
import type { ChequeRecord, ChequeState, IssuedCheque, JsonObject, LedgerStore, NewCheque, PaymentMethod } from '../repositories/ports.js';
import { checkedChequeFields, isPostDated, type ChequeFieldsInput } from './rules.js';
import { reasonLabels } from './return.js';
import { isToClear } from './states.js';

/**
 * MUT-1443 (epic MUT-1401, ADR-493): what every route that takes or shows a cheque shares: the flag, the method rule,
 * the field checks, the photo's profile, the wire shape and the audit row (ids and states only, never a number).
 */

export interface ChequeBody extends ChequeFieldsInput {
  imageFileId?: string | null | undefined;
  readId?: string | null | undefined;
}

/** 422 FEATURE_OFF while CHEQUES is off and the request carries a cheque. */
export function assertChequesOn(c: Context<AppEnv>): void {
  if (!c.get('cheques')) throw new ApiError('VALIDATION_FAILED', 'Cheques are not available yet', { reason: 'FEATURE_OFF', field: 'cheque' });
}

/**
 * The cheque a money write carries, checked; undefined when it carries none. Refused while CHEQUES is off (FEATURE_OFF)
 * and on any method but CHEQUE (CHEQUE_METHOD_MISMATCH). `paidOn` is the payment's date; `today` the profile's day.
 */
export async function chequeFromBody(
  c: Context<AppEnv>,
  store: LedgerStore,
  organizationId: string,
  method: PaymentMethod | null | undefined,
  body: ChequeBody | undefined,
  paidOn: IsoDate,
  today: IsoDate,
  bundleId: string | null = null,
): Promise<NewCheque | undefined> {
  if (body === undefined) return undefined;
  assertChequesOn(c);
  if (method !== 'CHEQUE') throw validationError('CHEQUE_METHOD_MISMATCH', 'Cheque details go with the CHEQUE method', { field: 'cheque' });
  const fields = checkedChequeFields(body, paidOn);
  const imageFileId = body.imageFileId ?? null;
  if (imageFileId && !(await store.attachments.getById(organizationId, imageFileId))) throw validationError('CHEQUE_IMAGE_NOT_FOUND', 'No such file in this profile', { field: 'cheque.imageFileId' });
  return { ...fields, imageFileId, readId: body.readId ?? null, handedOn: paidOn, recordedOn: today, bundleId };
}

export function serializeCheque(record: ChequeRecord) {
  return {
    id: record.id,
    direction: record.direction,
    paymentId: record.paymentId,
    billPaymentId: record.billPaymentId,
    expenseId: record.expenseId,
    number: record.number,
    bankCode: record.bankCode,
    bankName: record.bankName ?? null,
    branch: record.branch,
    account: record.account,
    amount: formatMoney({ minor: record.amountMinor, currency: record.currency as Currency }),
    currency: record.currency as Currency,
    maturityOn: record.maturityOn,
    postDated: isPostDated(record.maturityOn, record.handedOn),
    drawerName: record.drawerName,
    payeeName: record.payeeName,
    state: record.state,
    stateOn: record.stateOn,
    toClear: isToClear(record.direction, record.state),
    bundleId: record.bundleId,
    imageFileId: record.imageFileId,
    readId: record.readId,
    returnedOn: record.returnedOn,
    returnReasonCode: record.returnReasonCode,
    returnReason: reasonLabels(record.returnReasonCode),
    returnReasonNote: record.returnReasonNote,
    bankFee: record.bankFeeMinor === null || record.bankFeeCurrency === null ? null : { amount: formatMoney({ minor: record.bankFeeMinor, currency: record.bankFeeCurrency as Currency }), currency: record.bankFeeCurrency as Currency, expenseId: record.feeExpenseId },
    version: record.version,
    createdAt: record.createdAt.toISOString(),
  };
}

/** `cheque` on an embedded payment, bill payment or expense: the cheque, or null. */
export function chequeOf(cheques: ReadonlyMap<string, ChequeRecord>, ownerId: string): ReturnType<typeof serializeCheque> | null {
  const c = cheques.get(ownerId);
  return c ? serializeCheque(c) : null;
}

/**
 * `cheque.recorded` / `cheque.state_changed`: ids, direction and states only. The number, bank, branch, account and
 * names are customer data and never reach an audit row (the account-number test spies on every append).
 */
export async function auditCheque(
  store: LedgerStore,
  c: Context<AppEnv>,
  organizationId: string,
  userId: string,
  action: 'cheque.recorded' | 'cheque.updated' | 'cheque.state_changed',
  cheque: ChequeRecord,
  extra: { from?: ChequeState; fields?: string[]; owedId?: string | null } = {},
): Promise<void> {
  const metadata: JsonObject = { direction: cheque.direction, state: cheque.state, version: cheque.version, ...(cheque.paymentId ? { paymentId: cheque.paymentId } : {}), ...(cheque.billPaymentId ? { billPaymentId: cheque.billPaymentId } : {}), ...(cheque.expenseId ? { expenseId: cheque.expenseId } : {}) };
  if (extra.from) metadata.from = extra.from;
  if (extra.fields) metadata.fields = extra.fields;
  if (extra.owedId) metadata.owedId = extra.owedId;
  await store.audit.append({ organizationId, actorType: 'USER', actorId: userId, action, entityType: 'cheque', entityId: cheque.id, metadata, requestId: c.get('requestId') });
}

/**
 * MUT-1443 AC 6: the cheque an issued document prints. Issuing from a Received takes the cheque recorded with it; a
 * typed payment line's `cheque` is checked as on recording (FEATURE_OFF while CHEQUES is off, CHEQUE only). Undefined
 * when there is none (a CHEQUE line without one is then refused by `assertIssuablePaymentMethod`).
 */
export async function issuedChequeOf(
  c: Context<AppEnv>,
  store: LedgerStore,
  organizationId: string,
  payment: { method: PaymentMethod; receivedOn: IsoDate } | null,
  source: { fromPaymentId: string | null; typed: Omit<ChequeFieldsInput, 'drawerName' | 'payeeName'> | undefined },
): Promise<IssuedCheque | undefined> {
  if (source.fromPaymentId) {
    if (payment?.method !== 'CHEQUE') return undefined;
    const recorded = (await store.cheques.forPayments(organizationId, [source.fromPaymentId])).get(source.fromPaymentId);
    return recorded ? { number: recorded.number, bankCode: recorded.bankCode, branch: recorded.branch, account: recorded.account, maturityOn: recorded.maturityOn } : undefined;
  }
  if (!source.typed || !payment) return undefined;
  assertChequesOn(c);
  if (payment.method !== 'CHEQUE') throw validationError('CHEQUE_METHOD_MISMATCH', 'Cheque details go with the CHEQUE method', { field: 'payment.cheque' });
  const { number, bankCode, branch, account, maturityOn } = checkedChequeFields(source.typed, payment.receivedOn);
  return { number, bankCode, branch, account, maturityOn };
}
