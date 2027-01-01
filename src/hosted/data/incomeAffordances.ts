import { parseAmountInput } from '../../lib/utils';
import { isMalafatFirm, isMalafatMoney, ownsItsRecords, roleCorrects, worksItsMoneyInMtb3a, writesItsMoney } from './profileRules';
import { offers } from './jurisdiction';
import type { HostedProfile, Payment, Receivable, Schemas } from '../api/client';

/**
 * What income writes the portal offers on a profile (MUT-133, D-gate). One
 * function, read by every view: none of them branch on `owned` themselves.
 *
 * Only a profile the signed-in user owns gets write affordances — their
 * personal one, or one they created (MUT-182, either type). The published
 * `income` rules alone are not enough: a Malafat-fed profile also has
 * `received: true` since MUT-61, and the ticket keeps it read-only; a
 * writer-null firm is nobody's own either (ADR-066). Within an owned profile
 * the rules then shape the form. Add stands on the `capture` row
 * (POST /v1/income needs `capture:write`); settling stands on `payments`
 * (`payments:write`), and only Owed creates something to settle.
 */

export type IncomeKind = Schemas['IncomeKind'];

export interface IncomeAffordances {
  /** The kinds the Add drawer offers; empty means no Add button. */
  kinds: IncomeKind[];
  /** Whether Received may name no client ('optional'), needs one ('linked-required'), or may name none or a Malafat-linked one ('linked-or-none'). */
  customer: Schemas['IncomeCaptureRules']['customer'];
  /** MUT-712: Owed must name a matter (a Malafat firm). */
  owedNeedsMatter: boolean;
  /** Whether rows offer Record payment. */
  canSettle: boolean;
}

const CLOSED_STATUSES: ReadonlySet<Receivable['status']> = new Set(['PAID', 'VOID']);

/**
 * MUT-361: `writable` is the lapse gate for this profile (`useWriteGate().writable`); a READ_ONLY or LOCKED profile
 * offers no write at all. Every view passes it; the default is only for callers that ask what the profile allows in
 * principle (ReadOnlyNotice, whose reason the lapse banner already gives).
 */
export function incomeAffordancesFor(profile: HostedProfile, writable = true): IncomeAffordances {
  const rules = profile.income;
  const owned = writesItsMoney(profile) && writable;
  const kinds: IncomeKind[] =
    owned && profile.access.capture === 'read-write'
      ? (['received', 'owed'] as const).filter((kind) => rules[kind])
      : [];
  // MUT-712: on a Malafat firm a Bookkeeper settles (a Received against an Owed) though they record no Owed.
  const canSettle = owned && profile.access.payments === 'read-write' && (rules.owed || (isMalafatMoney(profile) && rules.received));
  return { kinds, customer: rules.customer, owedNeedsMatter: rules.owedNeedsMatter ?? false, canSettle };
}

/**
 * MUT-286: whether the client picker offers Add «name»; MUT-318: the matter picker too, since `projects` is
 * profile-dependent exactly like `customers` (server/src/auth/writability.ts). The same ownership gate as every other
 * portal write: the server lets a session write customers and matters on any writer-null profile (MUT-65), but a
 * writer-null firm is nobody's own (ADR-066), and Malafat writes the clients and matters of the profiles it feeds.
 * Every local profile is owned.
 */
export function canAddClient(profile: HostedProfile, writable = true): boolean {
  return writable && (ownsItsRecords(profile) || worksItsMoneyInMtb3a(profile)) && profile.writerOfRecord === null;
}

/**
 * A row the settle routes accept: captured through POST /v1/income (origin
 * ADJUSTMENT; anything Malafat posted answers 404), or a tax invoice's own Owed
 * (MUT-661), and still open. Where MTB3A owns a Malafat firm's money, an installment or a retainer charge too (MUT-2786).
 */
export function isSettleable(receivable: Receivable, profile?: Pick<HostedProfile, 'jurisdiction'> & Partial<Pick<HostedProfile, 'moneyInMtb3a'>>): boolean {
  // MUT-661: an Owed a tax invoice posted is paid too, by the receipt that records the payment (ADR-280). MUT-2420: in any currency where no country names one.
  return (isWorkableCharge(receivable, profile) || (receivable.origin === 'ISSUED_DOCUMENT' && (receivable.currency === 'ILS' || !offers(profile, 'STATUTORY_VAT')))) && !CLOSED_STATUSES.has(receivable.status);
}

/** MUT-2786 (ADR-815 d4): an Owed a person recorded; where MTB3A owns a Malafat firm's money, also what Malafat posted. */
export function workableOrigins(profile?: Partial<Pick<HostedProfile, 'moneyInMtb3a'>>): readonly Receivable['origin'][] {
  return profile?.moneyInMtb3a === true ? FIRM_CHARGES : OWN_CHARGES;
}

const OWN_CHARGES: readonly Receivable['origin'][] = ['ADJUSTMENT'];
const FIRM_CHARGES: readonly Receivable['origin'][] = ['ADJUSTMENT', 'INSTALLMENT', 'RETAINER_CHARGE'];

function isWorkableCharge(receivable: Receivable, profile?: Partial<Pick<HostedProfile, 'moneyInMtb3a'>>): boolean {
  return workableOrigins(profile).includes(receivable.origin);
}

/** ADR-815 d2: writing off is a partner's on a Malafat firm, as crediting is. */
export function canWriteOff(profile: HostedProfile): boolean {
  return roleCorrects(profile, 'owed');
}

/**
 * MUT-224: whether an Owed entry's date can be changed (PATCH /v1/income/{id}). Only on a profile the user owns
 * (the server answers 404 anywhere else), only an entry they captured through POST /v1/income — on a shared profile
 * (MUT-373) a partner's entry is theirs to re-date, as with payments — and not a voided one. A settled entry can
 * still be re-dated: the server keeps its due date and its payments.
 */
export function canRedateOwed(profile: HostedProfile, receivable: Receivable, userId: string, writable = true): boolean {
  // MUT-712: on a Malafat firm any Owed entry is the role's to re-date, whichever app made it.
  // Where MTB3A owns the money a Bookkeeper re-dates their own only.
  const maker = (isMalafatFirm(profile) && roleCorrects(profile, 'owed')) || receivable.capturedByUserId === userId;
  return redateAffordancesFor(profile, writable).owed && receivable.origin === 'ADJUSTMENT' && receivable.status !== 'VOID' && maker;
}

/**
 * MUT-224: which re-date drawers a profile offers at all: what pages wire a row click to, and what a deep link may
 * open. Owned profiles only; PATCH /v1/income stands on `capture`, PATCH /v1/payments on `payments`.
 */
export function redateAffordancesFor(profile: HostedProfile, writable = true): { owed: boolean; payments: boolean } {
  const money = writable && writesItsMoney(profile);
  const firm = isMalafatMoney(profile);
  return {
    // MUT-712: a Malafat firm's rows follow the role: Owed is a Partner's, payments a Partner's or Bookkeeper's.
    owed: money && profile.access.capture === 'read-write' && (!firm || profile.income.owed),
    payments: money && profile.access.payments === 'read-write' && (!firm || profile.income.received),
  };
}

/**
 * MUT-224: whether a payment's date can be changed (PATCH /v1/payments/{id}): the user's own capture (a Received
 * entry or a settle payment), still posted, on a profile they own. A Malafat-fed profile never passes `owned`, so it
 * looks exactly as before; the server would answer 403 there anyway.
 */
export function canRedatePayment(profile: HostedProfile, payment: Payment, userId: string, writable = true): boolean {
  const maker = isMalafatFirm(profile) || (payment.origin === 'capture' && payment.capturedBy?.userId === userId);
  return redateAffordancesFor(profile, writable).payments && maker && payment.status === 'POSTED';
}

/**
 * MUT-453: corrections stand on `payments` (POST /v1/payments/{id}/reverse and POST /v1/receivables/{id}/credits are
 * `payments:write`), on a profile the person owns (ADR-066, as every portal write), and only on rows a person recorded:
 * the server answers 404 to a person for Malafat's own payments and installments (review D5). Unlike re-dating, a
 * partner's row on a shared profile counts too (D2): the history and the audit say who corrected it.
 */
function correctable(profile: HostedProfile, writable: boolean, kind: 'owed' | 'received' = 'received'): boolean {
  return writable && writesItsMoney(profile) && profile.access.payments === 'read-write' && roleCorrects(profile, kind);
}

/** Whether a payment offers Reverse payment: one a person recorded, still posted (a reversal is whole and final). */
export function canReversePayment(profile: HostedProfile, payment: Payment, writable = true): boolean {
  // MUT-712: on a Malafat firm any posted payment, whichever app made it; elsewhere one a person recorded.
  return correctable(profile, writable) && (isMalafatFirm(profile) || payment.origin === 'capture') && payment.status === 'POSTED';
}

/**
 * MUT-2763: whether what was withheld at source can be set on a recorded payment: one the person may reverse, with no
 * receipt standing on it. A cheque, a "not for invoice" mark and a payment with no client are reversed and recorded
 * again instead (the server's `captureCorrectable`).
 */
export function canSetWithholding(profile: HostedProfile, payment: Payment, writable = true): boolean {
  return canReversePayment(profile, payment, writable) && payment.origin === 'capture' && !payment.hasDocument && !payment.cheque && !payment.notForInvoice && payment.customerId !== null;
}

/** Whether an Owed entry offers Reduce amount owed and Cancel: one a person recorded with something still left. */
export function canCreditOwed(profile: HostedProfile, receivable: Receivable, writable = true): boolean {
  return correctable(profile, writable, 'owed') && isWorkableCharge(receivable, profile) && !CLOSED_STATUSES.has(receivable.status) && minorOf(receivable.outstanding, receivable) > 0;
}

/** The reason a person's own Undo records (server CAPTURE_UNDO_REASON): an undone capture is gone, not "reversed". */
export const CAPTURE_UNDO_REASON = 'capture_undo';

/**
 * MUT-453: whether a payment row opens its drawer: to change its date, to reverse it, or to show its reversal. A
 * reversed payment a person recorded still opens, read-only, so its reason can be read; one they undid does not.
 */
export function canOpenPayment(profile: HostedProfile, payment: Payment, userId: string, writable = true): boolean {
  return canRedatePayment(profile, payment, userId, writable) || (correctable(profile, writable) && (isMalafatFirm(profile) || payment.origin === 'capture') && payment.reversalReason !== CAPTURE_UNDO_REASON);
}

/** MUT-453: whether an Owed row opens its drawer: to change its date, to credit it, or to show its payments and credits. */
export function canOpenOwed(profile: HostedProfile, receivable: Receivable, userId: string, writable = true): boolean {
  // A Bookkeeper on a firm whose money MTB3A owns corrects no one else's Owed, but still records its payment here.
  const paysHere = profile.moneyInMtb3a === true && incomeAffordancesFor(profile, writable).canSettle && isSettleable(receivable, profile);
  return paysHere || canRedateOwed(profile, receivable, userId, writable) || (correctable(profile, writable, 'owed') && isWorkableCharge(receivable, profile) && receivable.status !== 'VOID');
}

/** MUT-453: an Owed credited in full with nothing paid reads "Cancelled" (the server keeps it SETTLED). */
export function isCancelledOwed(receivable: Receivable): boolean {
  const credited = minorOf(receivable.credited, receivable);
  return minorOf(receivable.paid, receivable) === 0 && credited > 0 && credited === minorOf(receivable.gross, receivable);
}

/** MUT-455: what was cancelled off an entry that was paid in part and has nothing left, or null. It still reads Paid. */
export function cancelledRest(receivable: Receivable): string | null {
  if (receivable.writtenOff || minorOf(receivable.paid, receivable) === 0 || minorOf(receivable.outstanding, receivable) !== 0) return null;
  return hasCredits(receivable) ? receivable.credited : null;
}

/** MUT-453: whether anything was credited off an entry (its drawer then lists the credits). */
export function hasCredits(receivable: Receivable): boolean {
  return minorOf(receivable.credited, receivable) > 0;
}

/** A decimal amount of the receivable's currency in minor units (0 if unreadable): compared exactly, never as a float. */
function minorOf(value: string, receivable: Receivable): number {
  return parseAmountInput(value, { currency: receivable.currency }) ?? 0;
}
