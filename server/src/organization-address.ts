/**
 * MUT-788: a business profile's full address, entered at signup. Stored as four nullable columns on the organization
 * (addressLine1, city, postalCode, addressCountry); the API shows it as one object or null.
 */
export interface OrganizationAddress {
  line1: string;
  city: string;
  postalCode: string | null;
  /** ISO 3166-1 alpha-2. */
  country: string;
}

export interface OrganizationAddressColumns {
  addressLine1: string | null;
  city: string | null;
  postalCode: string | null;
  addressCountry: string | null;
}

/** The four columns for an address; all null when there is none. */
export function addressColumnsFor(address: OrganizationAddress | null | undefined): OrganizationAddressColumns {
  return {
    addressLine1: address?.line1 ?? null,
    city: address?.city ?? null,
    postalCode: address?.postalCode ?? null,
    addressCountry: address?.country ?? null,
  };
}

/** The address an organization carries, or null when its line, city or country is missing. */
export function addressOf(columns: OrganizationAddressColumns): OrganizationAddress | null {
  // Loose on purpose: an organization written before the columns existed reads them as undefined, not null.
  if (columns.addressLine1 == null || columns.city == null || columns.addressCountry == null) return null;
  return { line1: columns.addressLine1, city: columns.city, postalCode: columns.postalCode ?? null, country: columns.addressCountry };
}
