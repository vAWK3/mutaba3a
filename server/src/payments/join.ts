import type { AllocationInput, PaymentJoin, PaymentRecord } from '../repositories/ports.js';

/** MUT-2560: what a payment that stays takes from the other entry of the same money. Shared by both stores. */

type Kept = Pick<PaymentRecord, 'customerId' | 'projectId' | 'paymentAccountId' | 'receiptNumber' | 'statementConfirmId' | 'statementLinkConfirmId' | 'privateSale'>;

export function keptValuesOf(p: Kept): PaymentJoin['before'] {
  return {
    customerId: p.customerId,
    projectId: p.projectId,
    paymentAccountId: p.paymentAccountId ?? null,
    receiptNumber: p.receiptNumber,
    statementLinkConfirmId: p.statementLinkConfirmId ?? null,
    privateSale: p.privateSale ?? false,
  };
}

/** Only what it lacks: nothing it says already is written over. */
export function takenFrom(keep: Kept, drop: Kept): PaymentJoin['before'] {
  const own = keptValuesOf(keep);
  const other = keptValuesOf(drop);
  const customerId = own.customerId ?? other.customerId;
  const onStatement = keep.statementConfirmId ?? own.statementLinkConfirmId;
  return {
    customerId,
    projectId: own.projectId ?? other.projectId,
    paymentAccountId: own.paymentAccountId ?? other.paymentAccountId,
    receiptNumber: own.receiptNumber ?? other.receiptNumber,
    statementLinkConfirmId: onStatement ? own.statementLinkConfirmId : (drop.statementConfirmId ?? other.statementLinkConfirmId),
    privateSale: customerId === null && (own.privateSale || other.privateSale),
  };
}

/** One statement row is one entry: two on a statement are two payments. */
export const bothOnStatement = (a: Kept, b: Kept): boolean => [a, b].every((p) => Boolean(p.statementConfirmId ?? p.statementLinkConfirmId));

/** What the one that stayed goes back to: a statement row linked to it since the join stays linked. */
export function givenBack(keep: Kept, drop: Kept, before: PaymentJoin['before']): PaymentJoin['before'] {
  const taken = takenFrom({ ...keep, ...before }, drop).statementLinkConfirmId;
  const now = keep.statementLinkConfirmId ?? null;
  return now === taken ? before : { ...before, statementLinkConfirmId: now };
}

/** What the other one paid, in its order, as far as the free amount of the one that stays reaches. */
export function withinFree(keep: Pick<PaymentRecord, 'amountMinor' | 'allocatedMinor'>, paid: ReadonlyArray<Pick<AllocationInput, 'receivableId' | 'amountMinor'>>): AllocationInput[] {
  let free = keep.amountMinor - keep.allocatedMinor;
  const out: AllocationInput[] = [];
  for (const { receivableId, amountMinor } of paid) {
    const take = amountMinor < free ? amountMinor : free;
    if (take <= 0n) break;
    out.push({ receivableId, amountMinor: take });
    free -= take;
  }
  return out;
}
