import type { Context } from 'hono';
import { parseAmount, validationError } from '../agreements/compose.js';
import type { AppEnv } from '../auth/middleware.js';
import { assertChequesOn } from '../cheques/service.js';
import { checkedChequeFields } from '../cheques/rules.js';
import { ApiError } from '../errors.js';
import { pastMoneyDate } from '../income/compose.js';
import { assertIssuablePaymentMethod } from '../issuing/payment-method.js';
import type { IssuedCheque, IssuedPaymentLineInput, LedgerStore, PaymentMethod } from '../repositories/ports.js';
import { formatMoney, type Currency } from '../money.js';

/**
 * MUT-1481 (ADR-532): the payment lines of an issue request, checked at the route edge so the issuing core takes one
 * shape (L2). `payments[]` lines are checked one by one (`field` payments[i].…); a bundle's lines are read from its
 * cheque rows (C3). The single `payment` and a captured Received keep their own path in issuing.ts.
 */

export interface PaymentLineRequest {
  method: PaymentMethod;
  amount: string;
  receivedOn: string;
  reference?: string | null | undefined;
  cheque?: IssuedCheque | undefined;
  cardLast4?: string | null | undefined;
  cardIssuer?: string | null | undefined;
  tendered?: string | null | undefined;
}

/** Errors on one line name it: `payments[i].<field>`. */
function onLine<T>(index: number, check: () => T): T {
  try {
    return check();
  } catch (err) {
    if (err instanceof ApiError && err.details && typeof err.details === 'object') {
      const details = err.details as Record<string, unknown>;
      const field = typeof details.field === 'string' ? details.field.replace(/^payment\./, '') : null;
      throw new ApiError(err.code, err.message, { ...details, field: `payments[${index}]${field ? `.${field}` : ''}` });
    }
    throw err;
  }
}

/** L2: the request's `payments[]`, each line checked; they must add up to the gross (422 PAYMENT_LINES_TOTAL). */
export function checkedPaymentLines(
  c: Context<AppEnv>,
  lines: readonly PaymentLineRequest[],
  options: { currency: Currency; grossMinor: bigint; today: string; linesOn: boolean },
): IssuedPaymentLineInput[] {
  if (lines.length > 1 && !options.linesOn) throw validationError('PAYMENT_LINES_OFF', 'Paying in several lines is not available yet', { field: 'payments' });
  const checked = lines.map((line, i) => onLine(i, () => checkedLine(c, line, options.currency, options.today)));
  const total = checked.reduce((sum, l) => sum + l.amountMinor, 0n);
  if (total !== options.grossMinor) {
    throw validationError('PAYMENT_LINES_TOTAL', 'The payment lines must add up to the document’s total', { field: 'payments', gross: formatMoney({ minor: options.grossMinor, currency: options.currency }), total: formatMoney({ minor: total, currency: options.currency }) });
  }
  return checked;
}

function checkedLine(c: Context<AppEnv>, line: PaymentLineRequest, currency: Currency, today: string): IssuedPaymentLineInput {
  const notFor = (field: string) => validationError('FIELD_NOT_ALLOWED_FOR_METHOD', `${field} does not go with ${line.method}`, { field });
  const amountMinor = parseAmount(line.amount, currency, 'amount');
  if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });
  const receivedOn = pastMoneyDate(line.receivedOn, today, 'receivedOn');
  const reference = line.reference?.trim() || null;
  if (line.method === 'OTHER' && !reference) throw validationError('REFERENCE_REQUIRED', 'Say how it was paid (e.g. Bit)', { field: 'reference' });
  if (line.method !== 'CARD' && (line.cardLast4 || line.cardIssuer)) throw notFor(line.cardLast4 ? 'cardLast4' : 'cardIssuer');
  let tenderedMinor: bigint | null = null;
  if (line.tendered !== undefined && line.tendered !== null) {
    if (line.method !== 'CASH') throw notFor('tendered');
    tenderedMinor = parseAmount(line.tendered, currency, 'tendered');
    if (tenderedMinor < amountMinor) throw validationError('TENDERED_BELOW_AMOUNT', 'What was handed over is less than the amount', { field: 'tendered' });
  }
  let cheque: IssuedCheque | null = null;
  if (line.cheque) {
    assertChequesOn(c);
    if (line.method !== 'CHEQUE') throw validationError('CHEQUE_METHOD_MISMATCH', 'Cheque details go with the CHEQUE method', { field: 'cheque' });
    const { number, bankCode, branch, account, maturityOn } = checkedChequeFields(line.cheque, receivedOn);
    cheque = { number, bankCode, branch, account, maturityOn };
  }
  // MUT-1448/1443: a CHEQUE line without its cheque is refused before anything is numbered or posted.
  try {
    assertIssuablePaymentMethod(line.method, cheque);
  } catch (err) {
    if (err instanceof ApiError) throw new ApiError(err.code, err.message, { ...(err.details as object), field: 'cheque' });
    throw err;
  }
  return { method: line.method, amountMinor, receivedOn, reference, cheque, cardLast4: line.cardLast4 ?? null, cardIssuer: line.cardIssuer?.trim() || null, tenderedMinor };
}

/**
 * C3: a bundle's lines, one per cheque in the order recorded, from the cheque rows and their Payments. 404 when the
 * bundle is unknown here. The store re-checks each Payment under its lock (live, captured, no document, same client).
 */
export async function bundleLines(store: LedgerStore, organizationId: string, bundleId: string): Promise<IssuedPaymentLineInput[]> {
  const cheques = (await store.cheques.list(organizationId, { bundleId }, { limit: 200, cursor: null })).items.filter((ch) => ch.direction === 'RECEIVED' && ch.paymentId);
  if (cheques.length === 0) throw new ApiError('NOT_FOUND', 'No such bundle', { field: 'fromEntry.bundleId' });
  const payments = await Promise.all(cheques.map((ch) => store.payments.getById(organizationId, ch.paymentId!)));
  const rows = cheques.map((ch, i) => ({ ch, p: payments[i] }));
  if (rows.some((r) => !r.p)) throw new ApiError('NOT_FOUND', 'No such bundle', { field: 'fromEntry.bundleId' });
  rows.sort((a, b) => a.p!.createdAt.getTime() - b.p!.createdAt.getTime() || (a.p!.id < b.p!.id ? -1 : 1));
  return rows.map(({ ch, p }) => ({
    method: 'CHEQUE',
    amountMinor: p!.amountMinor,
    receivedOn: p!.receivedOn,
    reference: null,
    cheque: { number: ch.number, bankCode: ch.bankCode, branch: ch.branch, account: ch.account, maturityOn: ch.maturityOn },
    cardLast4: null,
    cardIssuer: null,
    tenderedMinor: null,
    paymentId: p!.id,
    chequeId: ch.id,
  }));
}
