import type { Customer } from '../api/client';

/** MUT-1582: the customer form's values and what it saves (components/CustomerForm.tsx). */
export type CustomerKind = Customer['kind'];

export interface CustomerFormValues {
  kind: CustomerKind;
  name: string;
  contactName: string;
  taxId: string;
  email: string;
  phone: string;
  address: string;
  /** MUT-1868 (ADR-544): ISO 3166-1 alpha-2; empty = the issuer's own country (Israel). */
  country: string;
  /** The country the form opened with: the save carries `country` only when it changed (a changed country re-reads the tax rules). */
  originalCountry: string;
}

export const emptyCustomerForm = (): CustomerFormValues => ({ kind: 'PERSON', name: '', contactName: '', taxId: '', email: '', phone: '', address: '', country: '', originalCountry: '' });

/** The form shows Israel (the issuer's own country) as empty: a saved IL and none are the same. */
const formCountryOf = (country: string | null): string => (country && country !== 'IL' ? country : '');

export const customerFormOf = (c: Customer): CustomerFormValues => ({
  kind: c.kind ?? 'PERSON',
  name: c.name,
  contactName: c.contactName ?? '',
  taxId: c.taxId ?? '',
  email: c.email ?? '',
  phone: c.phone ?? '',
  address: c.address ?? '',
  country: formCountryOf(c.country),
  originalCountry: formCountryOf(c.country),
});

/**
 * MUT-1958: the form shows the home country (Israel) as the empty option. Where the country field is shown, the person
 * saw Israel, so the save says IL; sending nothing or null left the client "with no country", and the issue drawer asked.
 */
export const withHomeCountry = (values: CustomerFormValues, home: string): CustomerFormValues => (values.country === '' ? { ...values, country: home } : values);

/** What the form saves: kind, the cleaned fields (empty = cleared), and the contact only on a business. */
export function customerBodyOf(values: CustomerFormValues, number: string | null) {
  return {
    kind: values.kind,
    name: values.name.trim(),
    taxId: number ?? (values.taxId.trim() || null),
    address: values.address.trim() || null,
    email: values.email.trim() || null,
    phone: values.phone.trim() || null,
    contactName: values.kind === 'BUSINESS' ? values.contactName.trim() || null : null,
    ...(values.country !== values.originalCountry ? { country: values.country || null } : {}),
  };
}

/** MUT-1967 (MUT-1951 D3): the documents a business usually receives; the issue flow's new client starts on Business for them. */
const BUSINESS_FIRST_DOCS: readonly string[] = ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT'];

/**
 * MUT-1967: the issue flow's Add client starts from what was typed in the client field: nine digits are the number (a
 * business; the registry fills the rest), anything else the name. A tax invoice or invoice-receipt starts on Business,
 * other documents on Person (today's default).
 */
export function issueClientInitial(typed: string, docType: string): CustomerFormValues {
  const text = typed.trim();
  const digits = text.replace(/[\s-]/g, '');
  if (/^\d{9}$/.test(digits)) return { ...emptyCustomerForm(), kind: 'BUSINESS', taxId: digits };
  return { ...emptyCustomerForm(), kind: BUSINESS_FIRST_DOCS.includes(docType) ? 'BUSINESS' : 'PERSON', name: text };
}

