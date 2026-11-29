import type { MembershipRole } from '../repositories/ports.js';

/**
 * MUT-712 (ADR-367): who may record money on a Malafat firm. The single source for the store guard, the routes,
 * `GET /v1/me` and the apps; nothing else branches on a role for money.
 *
 *   OWNER (Partner)                          Owed, received payments, expenses
 *   BOOKKEEPER (Malafat Bookkeeper)          received payments, expenses
 *   SUBMITTER (Office admin, Associate, Intern)  expenses only
 */
export type MoneyKind = 'owed' | 'received';

/** What a person's role lets them record on a Malafat firm; null (an accountant, no membership) records nothing. */
export interface MoneyRules {
  owed: boolean;
  received: boolean;
  expenses: boolean;
}

export function moneyRulesOf(role: MembershipRole | null): MoneyRules {
  if (role === 'OWNER') return { owed: true, received: true, expenses: true };
  if (role === 'BOOKKEEPER') return { owed: false, received: true, expenses: true };
  if (role === 'SUBMITTER') return { owed: false, received: false, expenses: true };
  return { owed: false, received: false, expenses: false };
}

export function mayRecordMoney(role: MembershipRole | null, kind: MoneyKind): boolean {
  return moneyRulesOf(role)[kind];
}

/**
 * MUT-718 (ADR-369): who may write a fee agreement or retainer, and only through Malafat acting as them (the delegated
 * token). A Partner's act, as Owed is; the Bookkeeper is money-only and the rest submit. The one place to change it.
 */
export function mayWriteAgreements(role: MembershipRole | null): boolean {
  return role === 'OWNER';
}

/** Whether the role can touch the `payments` domain at all (the store guard's question; routes refine per kind). */
export function mayWritePayments(role: MembershipRole | null): boolean {
  const rules = moneyRulesOf(role);
  return rules.owed || rules.received;
}
