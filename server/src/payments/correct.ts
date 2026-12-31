import { assertIsoDate, assertNotAbsurdDate, assertNotTooOld, parseAmount, validationError } from '../agreements/compose.js';
import { compareIsoDates, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { Currency } from '../money.js';
import { previewToken } from '../preview-token.js';
import type { LedgerStore, PaymentMethod, PaymentRecord, ReceivableRecord } from '../repositories/ports.js';
import { eligibleFor, releaseAllocations, resultingBalances, suggestAllocations, validateAllocations, type AllocationRequest, type AllocationStrategy, type ResultingBalances, type ValidatedAllocations } from './allocate.js';
import { allocationFailure } from './allocation-error.js';
import { paymentCorrectTokenParts } from './preview-token.js';
import { carriedReceiptNumber } from './receipt-number.js';
import { assertNoInvoicedEntry, assertNoMoneyDocument } from './document-guard.js';
import { withholdingFromBody, withholdingInvalid, type Withholding, type WithholdingBody } from '../issuing/withholding.js';

/**
 * MUT-443 (ADR-225): correcting a recorded payment in one call. This composes what both routes need (the preview and
 * the correct): the original's reversal, the replacement's allocations validated against the receivables as they would
 * read once the original is reversed, the balances from the ledger now to the ledger after, and the token.
 */

/** The wire body, after the route normalized the receipt number (`undefined` = left out). */
export interface CorrectionBody {
  amount: string;
  receivedOn: string;
  method: PaymentMethod;
  reference?: string | null | undefined;
  notes?: string | null | undefined;
  receiptNumber?: string | null | undefined;
  allocations?: ReadonlyArray<{ receivableId: string; amount: string }> | undefined;
  strategy?: AllocationStrategy | undefined;
  /** MUT-2763: `undefined` keeps what the original withheld; null removes it. */
  withholding?: WithholdingBody | null | undefined;
}

type Allocatable = ReceivableRecord & { projectId: string };

export interface ComposedCorrection {
  customerId: string;
  currency: Currency;
  amountMinor: bigint;
  receivedOn: IsoDate;
  reference: string | null;
  notes: string | null;
  withholding: Withholding | null;
  receipt: { value: string | null; carried: boolean };
  /** What the original's reversal gives back, per allocation row. */
  released: AllocationRequest[];
  /** The receivables the replacement may pay, as they would read once the original is reversed, oldest due first. */
  eligible: Allocatable[];
  /** Eligible now ∪ what the original paid, as they are now (R2): the balances' scope. */
  scope: Allocatable[];
  value: ValidatedAllocations;
  balances: ResultingBalances;
  tokenParts: unknown[];
  token: string;
}

/**
 * MUT-2787: a payment recorded in MTB3A that its replacement can stand for in full. One with a cheque or a "not for
 * invoice" mark carries more than a correction sends, so it is reversed and recorded again instead.
 */
export async function captureCorrectable(store: LedgerStore, organizationId: string, payment: PaymentRecord): Promise<boolean> {
  if (payment.origin !== 'CAPTURE' || payment.notForInvoice) return false;
  return (await store.cheques.forPayments(organizationId, [payment.id])).size === 0;
}

/**
 * D4, D2 (R3): only a POSTED payment the key recorded can be corrected; MUT-2787: and, with `captures` (a person on a
 * firm whose money MTB3A owns), one recorded in MTB3A.
 */
export async function assertCorrectable(store: LedgerStore, organizationId: string, payment: PaymentRecord, { captures = false }: { captures?: boolean } = {}): Promise<void> {
  if (payment.customerId === null || (payment.origin !== 'INTEGRATION' && !(captures && (await captureCorrectable(store, organizationId, payment))))) throw validationError('PAYMENT_NOT_CORRECTABLE', 'Only a payment recorded through the API key can be corrected here', { paymentId: payment.id });
  if (payment.status !== 'POSTED') throw await paymentNotPosted(store, organizationId, payment);
  // MUT-709: a correction reverses the original, so never one an issued receipt or invoice-receipt stands on.
  await assertNoMoneyDocument(store, organizationId, payment.id);
  if (payment.origin === 'CAPTURE') {
    const paid = await store.payments.listAllocations(organizationId, payment.id);
    assertNoInvoicedEntry(await store.receivables.getByIds(organizationId, [...new Set(paid.map((a) => a.receivableId))]));
  }
}

/** 409 PAYMENT_NOT_POSTED, with where the money went, so a caller that lost the response can recover under any key (R3). */
export async function paymentNotPosted(store: LedgerStore, organizationId: string, payment: PaymentRecord): Promise<ApiError> {
  const replacedBy = await store.payments.findReplacedBy(organizationId, payment.id);
  return new ApiError('CONFLICT', 'This payment is already reversed; read it again before correcting', { reason: 'PAYMENT_NOT_POSTED', reversedAt: payment.reversedAt?.toISOString() ?? null, replacedByPaymentId: replacedBy?.id ?? null });
}

export async function composeCorrection(store: LedgerStore, organizationId: string, payment: PaymentRecord, body: CorrectionBody, today: IsoDate): Promise<ComposedCorrection> {
  const customerId = payment.customerId!;
  const currency = payment.currency as Currency;
  const receivedOn = correctionDate(body.receivedOn, payment.receivedOn, today);
  const customer = await store.customers.getById(organizationId, customerId);
  if (customer?.status === 'ARCHIVED') throw validationError('CUSTOMER_ARCHIVED', 'The customer is archived', { field: 'customerId' });
  const amountMinor = parseAmount(body.amount, currency);
  if (amountMinor <= 0n) throw validationError('AMOUNT_INVALID', 'amount must be positive', { field: 'amount' });

  const released = (await store.payments.listAllocations(organizationId, payment.id)).map((a) => ({ receivableId: a.receivableId, amountMinor: a.amountMinor }));
  const now = allocatable(await store.receivables.listEligible(organizationId, customerId, currency));
  const scope = [...now, ...(await loadMissing(store, organizationId, now, released.map((a) => a.receivableId)))];
  const explicit = body.allocations?.map((a, i) => ({ receivableId: a.receivableId, amountMinor: parseAmount(a.amount, currency, `allocations[${i}].amount`) }));
  const named = [...scope, ...(explicit ? await loadMissing(store, organizationId, scope, explicit.map((a) => a.receivableId)) : [])];
  const pool = releaseAllocations(named, released);
  const eligible = eligibleFor(pool, customerId, currency) as Allocatable[];
  const requested = explicit ?? (body.strategy ? suggestAllocations(body.strategy, amountMinor, eligible) : []);
  const result = validateAllocations({ customerId, currency, amountMinor, allocations: requested, receivables: pool });
  if (!result.ok) throw allocationFailure(result.error, currency);

  const reference = carried(body.reference, payment.reference);
  const notes = carried(body.notes, payment.notes);
  const receipt = carriedReceiptNumber({ given: body.receiptNumber, replaced: payment });
  const withholding = carriedWithholding(body.withholding, payment, amountMinor, (text) => parseAmount(text, currency, 'withholding.amount'));
  const unchanged = sameWithholding(withholding, payment) && amountMinor === payment.amountMinor && receivedOn === payment.receivedOn && body.method === payment.method && reference === payment.reference && notes === payment.notes && receipt.value === payment.receiptNumber && sameSums(result.value.allocations, released);
  if (unchanged) throw validationError('NOTHING_TO_CORRECT', 'This correction changes nothing on the payment', { paymentId: payment.id });

  const tokenBody = { amount: amountMinor, receivedOn, method: body.method, reference, notes, receiptNumber: receipt.value, allocations: sorted(result.value.allocations), ...(withholding ? { withheld: [withholding.withheldMinor, withholding.rateBasisPoints] } : {}) };
  const tokenParts = paymentCorrectTokenParts(organizationId, payment, tokenBody, named);
  return { customerId, currency, amountMinor, receivedOn, reference, notes, withholding, receipt, released, eligible, scope, value: result.value, balances: resultingBalances(result.value.allocations, scope, today, released), tokenParts, token: previewToken(tokenParts) };
}

/**
 * The MUT-227 rules, with ADR-225's correction exemption (D3, R11): the corrected payment may keep the original's date
 * or move it later even below the ten-year floor, since it replaces the original's own record rather than adding a
 * back-dated one. Earlier than the original and below the floor is refused.
 */
function correctionDate(value: string, originalOn: IsoDate, today: IsoDate): IsoDate {
  const date = assertIsoDate(value, 'receivedOn');
  assertNotAbsurdDate(date, today, 'receivedOn');
  if (compareIsoDates(date, originalOn) < 0) assertNotTooOld(date, today, 'receivedOn');
  return date;
}

/** R10: left out keeps the original's value; null clears it; a value replaces it (the receipt-number rule). */
function carried(given: string | null | undefined, original: string | null): string | null {
  return given === undefined ? original : given;
}

/**
 * MUT-2763: the withheld part of the corrected payment. Left out, the amount withheld stays, and the percent with it
 * only while the payment's amount does; a new amount it no longer fits in is refused, never dropped.
 */
export function carriedWithholding(given: WithholdingBody | null | undefined, original: Pick<PaymentRecord, 'amountMinor' | 'withheldMinor' | 'withholdingRateBp'>, amountMinor: bigint, parse: (text: string) => bigint): Withholding | null {
  if (given === null) return null;
  if (given !== undefined) return withholdingFromBody(given, amountMinor, parse, withholdingInvalid);
  const withheldMinor = original.withheldMinor ?? 0n;
  if (withheldMinor === 0n) return null;
  if (withheldMinor >= amountMinor) throw withholdingInvalid();
  return { withheldMinor, rateBasisPoints: amountMinor === original.amountMinor ? (original.withholdingRateBp ?? null) : null };
}

export function sameWithholding(w: Withholding | null, payment: Pick<PaymentRecord, 'withheldMinor' | 'withholdingRateBp'>): boolean {
  return (w?.withheldMinor ?? 0n) === (payment.withheldMinor ?? 0n) && (w?.rateBasisPoints ?? null) === (payment.withholdingRateBp ?? null);
}

/**
 * MUT-2763: where a payment's money goes when only its amount changes: on the entries it already pays, in that order,
 * each up to what it owes once the original is reversed. Only the money added tops them up, so what was left on account
 * stays there; less money leaves the last one short.
 */
export function sameEntries(amountMinor: bigint, originalMinor: bigint, released: readonly AllocationRequest[], capacity: ReadonlyMap<string, bigint>): AllocationRequest[] {
  let left = amountMinor;
  const placed = new Map<string, bigint>();
  const put = (id: string, most: bigint) => {
    const had = placed.get(id) ?? 0n;
    const room = (capacity.get(id) ?? 0n) - had;
    const take = [most, room, left].reduce((a, b) => (b < a ? b : a));
    if (take <= 0n) return;
    placed.set(id, had + take);
    left -= take;
  };
  for (const a of released) put(a.receivableId, a.amountMinor);
  let added = amountMinor > originalMinor ? amountMinor - originalMinor : 0n;
  for (const a of released) {
    const before = left;
    put(a.receivableId, added);
    added -= before - left;
  }
  return [...placed].map(([receivableId, amount]) => ({ receivableId, amountMinor: amount }));
}

/** Allocation ever only concerns a receivable with a project (the allocation preview's rule). */
function allocatable(records: readonly ReceivableRecord[]): Allocatable[] {
  return records.filter((r): r is Allocatable => r.projectId !== null);
}

/** The named receivables not already in `have`, read by id (as they are now). */
async function loadMissing(store: LedgerStore, organizationId: string, have: readonly ReceivableRecord[], ids: readonly string[]): Promise<Allocatable[]> {
  const missing = [...new Set(ids)].filter((id) => !have.some((r) => r.id === id));
  return missing.length > 0 ? allocatable(await store.receivables.getByIds(organizationId, missing)) : [];
}

function sorted(allocations: readonly AllocationRequest[]): Array<[string, bigint]> {
  return [...allocations].sort((a, b) => (a.receivableId < b.receivableId ? -1 : a.receivableId > b.receivableId ? 1 : 0)).map((a) => [a.receivableId, a.amountMinor]);
}

/** The same amount on each receivable, however the rows are split. */
function sameSums(a: readonly AllocationRequest[], b: readonly AllocationRequest[]): boolean {
  const sums = (rows: readonly AllocationRequest[]) => {
    const m = new Map<string, bigint>();
    for (const r of rows) m.set(r.receivableId, (m.get(r.receivableId) ?? 0n) + r.amountMinor);
    return m;
  };
  const x = sums(a);
  const y = sums(b);
  return x.size === y.size && [...x].every(([id, amount]) => y.get(id) === amount);
}
