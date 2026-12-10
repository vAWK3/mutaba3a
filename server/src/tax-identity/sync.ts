import type { DealerType } from '../issuing/types.js';
import { DEFAULT_ACTIVITY, dealerTypeOf, type BusinessType, type FieldChanges, type IncomeTaxTrack, type RegistrationField } from './business-type.js';
import type { TaxIdentityPlainValues } from './plan-write.js';
import type { TaxIdentityRecord } from './records.js';

/**
 * MUT-1406 (ADR-474 d2): issuer details were saved (PUT /v1/issuer, the invoicing setup's Details step, the defaults):
 * the tax identity takes their legal name and business type in the same transaction. A partnership whose issuer says
 * LICENSED stays a partnership (that is how it issues). The income-tax track follows the type as a write does (a company's
 * is COMPANY; leaving a company clears it; a nonprofit has none). Changes are the owner's (issuer settings are, ADR-473).
 * Null when nothing would change.
 */
export interface IssuerSync {
  values: TaxIdentityPlainValues;
  fieldChanges: FieldChanges;
  answeredAt: Date | null;
}

function trackAfter(type: BusinessType, current: IncomeTaxTrack | null): IncomeTaxTrack | null {
  if (type === 'COMPANY') return 'COMPANY';
  if (type === 'NONPROFIT') return null;
  return current === 'COMPANY' ? null : current;
}

const EMPTY: TaxIdentityPlainValues = { legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: DEFAULT_ACTIVITY, companyNumber: null, withholdingFileNumber: null, vatFileNumber: null };

export function identityFromIssuer(current: TaxIdentityRecord | null, issuer: { legalName: string; dealerType: DealerType }, at: Date): IssuerSync | null {
  const base = current ?? EMPTY;
  const businessType: BusinessType = base.businessType !== null && dealerTypeOf(base.businessType) === issuer.dealerType ? base.businessType : issuer.dealerType;
  const values: TaxIdentityPlainValues = { ...base, legalName: issuer.legalName.slice(0, 200), businessType, incomeTaxTrack: trackAfter(businessType, base.incomeTaxTrack) };
  const changed = (['legalName', 'businessType', 'incomeTaxTrack'] as const).filter((f) => values[f] !== base[f]);
  if (current && changed.length === 0) return null;
  const fieldChanges: FieldChanges = { ...(current?.fieldChanges ?? {}) };
  for (const field of changed as RegistrationField[]) fieldChanges[field] = { at: at.toISOString(), by: 'OWNER' };
  return { values, fieldChanges, answeredAt: current?.answeredAt ?? at };
}
