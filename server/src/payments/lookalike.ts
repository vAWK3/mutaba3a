import { DELEGATED_CAPTURE_SOURCE } from '../auth/delegation.js';
import { addDays, daysBetween, type IsoDate } from '../dates.js';
import type { LedgerStore, PageCursor, PaymentRecord } from '../repositories/ports.js';

/**
 * MUT-2560: two entries that may be the same money, recorded once in each app or by two people. It is only ever a
 * question for a person: nothing here changes, joins or refuses an entry.
 */

/** Same money is often dated by the transfer in one app and by its arrival in the other. */
export const LOOKALIKE_DAYS = 7;
const PAGE = 200;

export interface MoneyIn {
  currency: string;
  amountMinor: bigint;
  /** The part withheld at source: one app may hold the amount before it, the other what arrived. */
  withheldMinor: bigint;
  receivedOn: IsoDate;
  customerId: string | null;
  chequeNumber: string | null;
  /** A row of a bank statement is already this entry. */
  onStatement: boolean;
}

export function isLookalike(a: MoneyIn, b: MoneyIn): boolean {
  if (a.currency !== b.currency || Math.abs(daysBetween(a.receivedOn, b.receivedOn)) > LOOKALIKE_DAYS) return false;
  if (a.customerId && b.customerId && a.customerId !== b.customerId) return false;
  // One statement row is one entry, so two rows are two payments; so are two cheques.
  if (a.onStatement && b.onStatement) return false;
  if (a.chequeNumber && b.chequeNumber && a.chequeNumber !== b.chequeNumber) return false;
  return sameAmount(a, b);
}

function sameAmount(a: MoneyIn, b: MoneyIn): boolean {
  const amountsOf = (m: MoneyIn) => [m.amountMinor, m.amountMinor - m.withheldMinor];
  return amountsOf(a).some((x) => amountsOf(b).includes(x));
}

/** The likeliest first: the same client, then the nearest day, then the newest entry. */
export function byLikeness(asked: MoneyIn): (a: Recorded, b: Recorded) => number {
  const client = (r: Recorded) => (asked.customerId !== null && r.money.customerId === asked.customerId ? 0 : 1);
  const days = (r: Recorded) => Math.abs(daysBetween(asked.receivedOn, r.money.receivedOn));
  return (a, b) => client(a) - client(b) || days(a) - days(b) || b.payment.createdAt.getTime() - a.payment.createdAt.getTime() || (a.payment.id < b.payment.id ? -1 : 1);
}

export interface Recorded {
  payment: PaymentRecord;
  money: MoneyIn;
}

/** Which app a payment came through: Malafat's key, or a person working in Malafat, is Malafat. */
export function recordedIn(p: Pick<PaymentRecord, 'origin' | 'captureSource'>): 'MTB3A' | 'MALAFAT' {
  return p.origin === 'INTEGRATION' || p.captureSource === DELEGATED_CAPTURE_SOURCE ? 'MALAFAT' : 'MTB3A';
}

type LookalikeStore = Pick<LedgerStore, 'payments' | 'cheques'>;

/** The live payments received in a range of days, each as the rule reads it. */
export async function recordedBetween(store: LookalikeStore, organizationId: string, range: { from: IsoDate; to: IsoDate; currency?: string }): Promise<Recorded[]> {
  const filter = { status: 'POSTED' as const, receivedAfter: range.from, receivedBefore: range.to, ...(range.currency ? { currency: range.currency } : {}) };
  const payments: PaymentRecord[] = [];
  let cursor: PageCursor | null = null;
  do {
    const page: { items: PaymentRecord[]; nextCursor: PageCursor | null } = await store.payments.list(organizationId, filter, { limit: PAGE, cursor });
    payments.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  const cheques = await store.cheques.forPayments(organizationId, payments.map((p) => p.id));
  return payments.map((payment) => ({ payment, money: moneyOf(payment, cheques.get(payment.id)?.number ?? null) }));
}

export function moneyOf(p: PaymentRecord, chequeNumber: string | null): MoneyIn {
  return {
    currency: p.currency,
    amountMinor: p.amountMinor,
    withheldMinor: p.withheldMinor ?? 0n,
    receivedOn: p.receivedOn,
    customerId: p.customerId,
    chequeNumber,
    onStatement: Boolean(p.statementConfirmId ?? p.statementLinkConfirmId),
  };
}

/** The payments already recorded that `asked` may be, likeliest first. */
export async function lookalikesOf(store: LookalikeStore, organizationId: string, asked: MoneyIn, limit: number, only: { noClient?: boolean } = {}): Promise<Recorded[]> {
  const range = { from: addDays(asked.receivedOn, -LOOKALIKE_DAYS), to: addDays(asked.receivedOn, LOOKALIKE_DAYS), currency: asked.currency };
  const recorded = await recordedBetween(store, organizationId, range);
  return recorded.filter((r) => (!only.noClient || r.money.customerId === null) && isLookalike(asked, r.money)).sort(byLikeness(asked)).slice(0, limit);
}
