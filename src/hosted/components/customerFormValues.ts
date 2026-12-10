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
}

export const emptyCustomerForm = (): CustomerFormValues => ({ kind: 'PERSON', name: '', contactName: '', taxId: '', email: '', phone: '', address: '' });

export const customerFormOf = (c: Customer): CustomerFormValues => ({
  kind: c.kind ?? 'PERSON',
  name: c.name,
  contactName: c.contactName ?? '',
  taxId: c.taxId ?? '',
  email: c.email ?? '',
  phone: c.phone ?? '',
  address: c.address ?? '',
});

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
  };
}

