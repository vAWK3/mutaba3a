import { ApiError, apiErrorReason, type Currency, type Schemas } from '../../api/client';
import { minorStringToDecimal, decimalToMinorString } from '../../format/minor';

/**
 * MUT-1730 (epic MUT-1368, design §17.6, ux F3): the Fees table and the fee drawer's rules. Money stays a decimal
 * string with its currency, never summed across rows or currencies.
 */
export type FeeCadence = Schemas['ClientFeeCadence'];
export type ClientFeeView = NonNullable<Schemas['ClientFeeView']['fee']>;
export type BillingClient = Schemas['ClientBilling']['clients'][number];
export const CADENCES: readonly FeeCadence[] = ['MONTHLY', 'BIMONTHLY', 'YEARLY'];
export const MAX_BILLING_DAY = 28;
/** Months offered for Starts: the one before this month, this month and the next eleven. */
const MONTHS_AHEAD = 11;

export interface FeeForm {
  cadence: FeeCadence | 'NONE';
  amount: string;
  startMonth: string;
  billingDay: string;
}
export interface ChargeForm {
  label: string;
  amount: string;
}

const monthOf = (today: string) => today.slice(0, 7);
/* eslint-disable no-restricted-syntax -- calendar month and billing-day numbers, not money */
function shiftMonth(month: string, by: number): string {
  const total = parseInt(month.slice(0, 4), 10) * 12 + (parseInt(month.slice(5, 7), 10) - 1) + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/* eslint-enable no-restricted-syntax */

export function monthOptions(today: string): string[] {
  const first = shiftMonth(monthOf(today), -1);
  return Array.from({ length: MONTHS_AHEAD + 2 }, (_, i) => shiftMonth(first, i));
}

export function feeFormOf(fee: ClientFeeView | null, today: string): FeeForm {
  if (!fee) return { cadence: 'NONE', amount: '', startMonth: monthOf(today), billingDay: '1' };
  return { cadence: fee.cadence, amount: fee.amount, startMonth: fee.startMonth, billingDay: String(fee.billingDay) };
}

/** A typed amount as the API's canonical decimal in the currency; null when it isn't a positive amount. */
function canonicalAmount(value: string, currency: Currency): string | null {
  const minor = decimalToMinorString(value, currency);
  if (minor === null || /^0+$/.test(minor)) return null;
  return minorStringToDecimal(minor, currency);
}

/** The PUT body: `{fee: null}` ends the fee; null when the form isn't valid. */
export function feeBody(form: FeeForm, currency: Currency): { fee: NonNullable<Schemas['SetClientFeeRequest']['fee']> | null } | null {
  if (form.cadence === 'NONE') return { fee: null };
  const amount = canonicalAmount(form.amount, currency);
  // eslint-disable-next-line no-restricted-syntax -- a day of the month, not money
  const day = /^\d{1,2}$/.test(form.billingDay.trim()) ? parseInt(form.billingDay, 10) : NaN;
  if (amount === null || !Number.isInteger(day) || day < 1 || day > MAX_BILLING_DAY || !/^\d{4}-\d{2}$/.test(form.startMonth)) return null;
  return { fee: { amount, currency, cadence: form.cadence, startMonth: form.startMonth, billingDay: day } };
}

/** Save needs a linked customer first (the link section stays rose until it is). */
export function feeFormValid(form: FeeForm, currency: Currency, linked: boolean): boolean {
  return linked && feeBody(form, currency) !== null;
}

export function chargeBody(form: ChargeForm, currency: Currency): Schemas['AddClientChargeRequest'] | null {
  const label = form.label.trim();
  const amount = canonicalAmount(form.amount, currency);
  return label && amount !== null ? { label, amount, currency } : null;
}
export const chargeFormValid = (form: ChargeForm, currency: Currency, linked: boolean): boolean => linked && chargeBody(form, currency) !== null;

export interface BillingRow {
  profileId: string;
  name: string;
  customerId: string | null;
  linked: boolean;
  fee: ClientFeeView | null;
  /** What the client owes the office, one line per currency with a balance; never a total. */
  owed: Array<{ currency: Currency; balance: string }>;
}

export function billingRows(clients: readonly BillingClient[]): BillingRow[] {
  return clients.map((c) => ({
    profileId: c.profileId,
    name: c.name,
    customerId: c.customerId,
    linked: c.customerId !== null,
    fee: c.fee,
    owed: (c.owed ?? []).filter((o) => !/^-?0+(\.0+)?$/.test(o.balance)),
  }));
}

export interface FeeRefusal {
  key: string;
  month?: string;
}
const KEY = 'hosted.fees.errors.';

/** A refusal from the fee, charge or link routes, as the drawer's banner. */
export function feeRefusal(thrown: unknown): FeeRefusal {
  if (!(thrown instanceof ApiError)) return { key: `${KEY}failed` };
  const reason = apiErrorReason(thrown);
  if (reason === 'VAT_RATE_MISSING') return { key: `${KEY}vatRateMissing` };
  if (reason === 'CLIENT_NOT_LINKED') return { key: `${KEY}notLinked` };
  if (reason === 'START_MONTH_COVERED') {
    const from = (thrown.details as { from?: unknown } | null)?.from;
    return typeof from === 'string' ? { key: `${KEY}startCovered`, month: from } : { key: `${KEY}failed` };
  }
  if (reason === 'CUSTOMER_LINKED') return { key: `${KEY}customerLinked` };
  if (reason === 'AMOUNT_INVALID') return { key: `${KEY}amount` };
  if (reason === 'CURRENCY_MISMATCH') return { key: `${KEY}currency` };
  if (reason === 'CUSTOMER_NOT_FOUND') return { key: `${KEY}customerGone` };
  return { key: `${KEY}failed` };
}

/** The office's customers for the link picker: the client's exact tax ID and exact name first, then what is typed. */
export function matchCustomers<C extends { id: string; name: string; taxId: string | null }>(customers: readonly C[], typed: string, client: { name: string; taxId: string | null } | null): C[] {
  const text = typed.trim().toLowerCase();
  const rank = (c: C) => (client?.taxId && c.taxId === client.taxId ? 0 : client && c.name === client.name ? 0 : 1);
  const exact = (c: C) => (client && c.name === client.name ? 0 : 1);
  return customers
    .filter((c) => !text || c.name.toLowerCase().includes(text) || (c.taxId ?? '').includes(text))
    .map((c, i) => ({ c, i }))
    .sort((a, b) => rank(a.c) - rank(b.c) || exact(a.c) - exact(b.c) || a.i - b.i)
    .map((x) => x.c);
}
