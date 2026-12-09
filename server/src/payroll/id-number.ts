import { digestIdIn, ID_NUMBER_TYPES, isValidIlId, last4, parseIdNumber, SealedIdVault, type IdNumber, type IdNumberType, type ParseIdResult } from '../pii/sealed-id.js';

export { ID_NUMBER_TYPES, isValidIlId, last4, parseIdNumber, type IdNumber, type IdNumberType, type ParseIdResult };

/**
 * MUT-992 (ADR-396 d2): an employee's ID or passport number. Sealed with TokenBox before it reaches the database
 * (PAYROLL_PII_KEY, context `mutaba3a/payroll-pii/v1`), with a keyed digest (HMAC-SHA256 under the session pepper,
 * context `payroll-id`) for uniqueness per profile and bulk matching, and the last 4 for lists. Never logged.
 * Pure, apart from the crypto. MUT-1406: the sealing itself is `pii/sealed-id.ts`, shared with the profile's tax identity.
 */

export const PAYROLL_PII_CONTEXT = 'mutaba3a/payroll-pii/v1';
const DIGEST_CONTEXT = 'payroll-id';

/** The digest a profile's uniqueness and the bulk match (MUT-997) compare: never reversible without the pepper. */
export function digestId(pepper: string, id: IdNumber): string {
  return digestIdIn(DIGEST_CONTEXT, pepper, id);
}

/** Seals and opens employees' ID numbers (payroll's contexts). One instance per server (the key comes from config). */
export class IdNumberVault extends SealedIdVault {
  constructor(secret: string, pepper: string) {
    super(secret, pepper, { box: PAYROLL_PII_CONTEXT, digest: DIGEST_CONTEXT });
  }
}
