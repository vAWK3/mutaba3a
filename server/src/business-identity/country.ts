import type { BillingDetailsInput, BillingDetailsRecord } from '../billing-details/records.js';
import { ApiError } from '../errors.js';
import type { Organization } from '../repositories/ports.js';
import type { BusinessIdentityPatch } from './write.js';

/**
 * MUT-2438: the billing details a country set in a partner app is saved with (ADR-785: the country is the billing
 * address's). The address sent wins, then the details already there, then the profile's address; with none it is refused.
 */
export function billingWithCountry(country: string, from: { current: BillingDetailsRecord | null; legalName: string; address: BusinessIdentityPatch['address']; organization: Pick<Organization, 'addressLine1' | 'city' | 'postalCode'> | null }): BillingDetailsInput {
  const { current, address, organization } = from;
  const place = address
    ? { addressLine1: address.line1, city: address.city, postalCode: address.postalCode ?? null }
    : current?.addressLine1 && current.city
      ? { addressLine1: current.addressLine1, city: current.city, postalCode: current.postalCode }
      : organization?.addressLine1 && organization.city
        ? { addressLine1: organization.addressLine1, city: organization.city, postalCode: organization.postalCode ?? null }
        : null;
  if (!place) throw new ApiError('VALIDATION_FAILED', 'The country goes on the business address: send the address too', { field: 'address', reason: 'ADDRESS_REQUIRED' });
  return { ...place, legalName: current?.legalName ?? from.legalName, country, taxNumber: current?.taxNumber ?? null };
}

export const countryLocked = () => new ApiError('CONFLICT', 'The country cannot be changed after the first document', { reason: 'COUNTRY_LOCKED', field: 'country' });
