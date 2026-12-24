import type { BusinessType } from '../tax-identity/business-type.js';

/**
 * MUT-2452 (ADR-750 d5): the routes of Pay yourself. The profile in the header is the side it is read from: the business
 * the money left, or the person's own You.
 */
export const OWN_WITHDRAWAL_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/own-withdrawals',
  'POST /v1/own-withdrawals',
  'GET /v1/own-withdrawals/:withdrawalId',
  'PATCH /v1/own-withdrawals/:withdrawalId',
  'DELETE /v1/own-withdrawals/:withdrawalId',
]);

/** A sole trader takes the business's money as their own. A company pays a salary, a dividend or a loan, which this is not. */
const SOLE_TRADER: ReadonlySet<BusinessType> = new Set(['LICENSED', 'EXEMPT']);

export type SoleTraderRefusal = 'BUSINESS_TYPE_MISSING' | 'NOT_SOLE_TRADER';

/** Why the owner of a business of this type can't pay themselves here (Basel, 2026-12-24: sole traders only); null when they can. */
export function soleTraderRefusal(businessType: BusinessType | null): SoleTraderRefusal | null {
  if (businessType === null) return 'BUSINESS_TYPE_MISSING';
  return SOLE_TRADER.has(businessType) ? null : 'NOT_SOLE_TRADER';
}
