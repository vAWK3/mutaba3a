import { postingRefusal } from './chart.js';
import type { AccountChoice } from './journal.js';
import { PAYMENT_METHOD_KEYS, type ChartSnapshot, type GlAccount, type MappingKind, type PaymentMethodKey, type SystemRole } from './records.js';

/** MUT-1280 (general-ledger.md T4): which account a record posts to. A stored mapping wins; else the role below. */

/** A card payment lands in the bank until a settlement arrives (T7, accountant question 3); the accountant can map it to clearing. */
const METHOD_ROLES: Record<PaymentMethodKey, SystemRole> = { CASH: 'CASH', BANK: 'BANK_DEFAULT', CARD: 'BANK_DEFAULT', CHEQUE: 'CHEQUES_IN_HAND', OTHER: 'BANK_DEFAULT' };

const INCOME_RATE_RE = /^(?:EXEMPT|ZERO|[1-9]\d{0,3})$/;
const PARTNER_EVENT_RE = /^[A-Z0-9_]{2,20}:[a-z0-9_.]{2,40}:[a-z0-9_]{1,40}$/;

/** The keys whose shape needs no read; category and payment-account ids are checked against the profile (service.ts). */
export function keyShapeOk(kind: MappingKind, key: string): boolean {
  if (kind === 'PAYMENT_METHOD') return (PAYMENT_METHOD_KEYS as readonly string[]).includes(key);
  if (kind === 'INCOME_RATE') return INCOME_RATE_RE.test(key);
  if (kind === 'PARTNER_EVENT') return PARTNER_EVENT_RE.test(key);
  return key.length > 0;
}

/** The role a record falls back to when unmapped. A partner event has none yet: MUT-1290 holds it (ADR-565). */
export function defaultRole(kind: MappingKind, key: string, paymentAccountKind?: 'CARD' | 'BANK'): SystemRole | null {
  switch (kind) {
    case 'EXPENSE_CATEGORY':
      return 'EXPENSE_UNCATEGORISED';
    case 'PAYMENT_ACCOUNT':
      return paymentAccountKind === 'CARD' ? 'CARD_CLEARING_DEFAULT' : 'BANK_DEFAULT';
    case 'INCOME_RATE':
      return key === 'EXEMPT' || key === 'ZERO' ? 'INCOME_EXEMPT' : 'INCOME_DEFAULT';
    case 'PAYMENT_METHOD':
      return METHOD_ROLES[key as PaymentMethodKey] ?? null;
    case 'PARTNER_EVENT':
      return null;
  }
}

/** The account a posting goes to (MUT-1282's rules call this), or null when nothing says. */
export function resolveAccount(snapshot: Pick<ChartSnapshot, 'accounts' | 'mappings'>, kind: MappingKind, key: string, paymentAccountKind?: 'CARD' | 'BANK'): GlAccount | null {
  const mapped = snapshot.mappings.find((m) => m.kind === kind && m.key === key);
  const role = mapped ? null : defaultRole(kind, key, paymentAccountKind);
  return snapshot.accounts.find((a) => (mapped ? a.id === mapped.accountId : role !== null && a.systemRole === role)) ?? null;
}

/** The account a rule's choice means in this chart, or null when it has none. */
export function accountFor(chart: Pick<ChartSnapshot, 'accounts' | 'mappings'>, to: Exclude<AccountChoice, { accountId: string }>): GlAccount | null {
  const withRole = (role: SystemRole) => chart.accounts.find((a) => a.systemRole === role) ?? null;
  if ('role' in to) return withRole(to.role);
  if ('code' in to) return chart.accounts.find((a) => a.code === to.code && !postingRefusal(chart.accounts, a.id)) ?? withRole(to.otherwise);
  return resolveAccount(chart, to.map, to.key, to.paymentAccountKind);
}
