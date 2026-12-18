import { isCountryCode } from '../countries.js';
import { registrationKey } from '../vendors/keys.js';
import type { ImportField, ImportKind, ImportMapping } from './types.js';

/**
 * MUT-2009: one file row made into a record's fields, or refused with a fixed reason. Pure; the pack's tax-ID rule is passed in
 * (`normalizeTaxId`: null = not a valid number). Nothing here logs.
 */
export interface CustomerFields {
  name: string;
  taxId: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  contactName: string | null;
  kind: 'PERSON' | 'BUSINESS';
  country: string | null;
}

export interface SupplierFields {
  name: string;
  registrationNo: string | null;
  email: string | null;
  phone: string | null;
}

export type RowParse<T> = { ok: true; fields: T } | { ok: false; field: ImportField; reason: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const BUSINESS_WORDS = new Set(['business', 'company', 'corporate', 'עסק', 'עסקי', 'חברה', 'شركة', 'عمل', 'تجاري', 'مؤسسة']);
const PERSON_WORDS = new Set(['person', 'individual', 'private', 'personal', 'פרטי', 'אדם', 'יחיד', 'شخص', 'فرد', 'خاص']);

const cell = (row: readonly string[], mapping: ImportMapping, field: ImportField): string => {
  const index = mapping[field];
  return index === undefined ? '' : (row[index] ?? '').replace(/\s+/g, ' ').trim();
};

function email(raw: string): string | null {
  if (raw === '') return null;
  return EMAIL.test(raw) && raw.length <= 254 ? raw.toLowerCase() : null;
}

function phone(raw: string): string | null {
  return raw === '' ? null : raw.slice(0, 64);
}

export function parseCustomerRow(row: readonly string[], mapping: ImportMapping, normalizeTaxId: (raw: string) => string | null, homeCountry: string): RowParse<CustomerFields> {
  const name = cell(row, mapping, 'name');
  if (name === '') return { ok: false, field: 'name', reason: 'NAME_EMPTY' };
  if (name.length > 200) return { ok: false, field: 'name', reason: 'NAME_TOO_LONG' };
  const countryRaw = cell(row, mapping, 'country').toUpperCase();
  if (countryRaw !== '' && !isCountryCode(countryRaw)) return { ok: false, field: 'country', reason: 'COUNTRY_INVALID' };
  const country = countryRaw === '' ? null : countryRaw;
  const taxRaw = cell(row, mapping, 'taxId');
  let taxId: string | null = null;
  if (taxRaw !== '') {
    // A client abroad keeps the number as typed; at home it is the checked one.
    if ((country ?? homeCountry) !== homeCountry) taxId = taxRaw.slice(0, 32);
    else {
      taxId = normalizeTaxId(taxRaw);
      if (taxId === null) return { ok: false, field: 'taxId', reason: 'TAX_ID_INVALID' };
    }
  }
  const emailRaw = cell(row, mapping, 'email');
  const mail = email(emailRaw);
  if (emailRaw !== '' && mail === null) return { ok: false, field: 'email', reason: 'EMAIL_INVALID' };
  const kindRaw = cell(row, mapping, 'kind').toLowerCase();
  if (kindRaw !== '' && !BUSINESS_WORDS.has(kindRaw) && !PERSON_WORDS.has(kindRaw)) return { ok: false, field: 'kind', reason: 'KIND_INVALID' };
  const contactName = cell(row, mapping, 'contactName').slice(0, 120) || null;
  // A contact name belongs to a business: one given makes the row a business unless it says it is a person.
  const kind: 'PERSON' | 'BUSINESS' = BUSINESS_WORDS.has(kindRaw) || (contactName !== null && !PERSON_WORDS.has(kindRaw)) ? 'BUSINESS' : 'PERSON';
  if (contactName !== null && kind === 'PERSON') return { ok: false, field: 'contactName', reason: 'FIELD_NOT_FOR_KIND' };
  return { ok: true, fields: { name, taxId, email: mail, phone: phone(cell(row, mapping, 'phone')), address: cell(row, mapping, 'address').slice(0, 300) || null, contactName, kind, country } };
}

export function parseSupplierRow(row: readonly string[], mapping: ImportMapping): RowParse<SupplierFields> {
  const name = cell(row, mapping, 'name');
  if (name === '') return { ok: false, field: 'name', reason: 'NAME_EMPTY' };
  if (name.length > 200) return { ok: false, field: 'name', reason: 'NAME_TOO_LONG' };
  const regRaw = cell(row, mapping, 'registrationNo');
  const emailRaw = cell(row, mapping, 'email');
  const mail = email(emailRaw);
  if (emailRaw !== '' && mail === null) return { ok: false, field: 'email', reason: 'EMAIL_INVALID' };
  // A registration number is kept as the digits a person typed (spaces and dashes dropped); under 5 digits is no number.
  const registrationNo = regRaw === '' ? null : registrationKey(regRaw) === null ? null : regRaw.replace(/[\s-]/g, '').slice(0, 32);
  if (regRaw !== '' && registrationNo === null) return { ok: false, field: 'registrationNo', reason: 'REGISTRATION_INVALID' };
  return { ok: true, fields: { name, registrationNo, email: mail, phone: phone(cell(row, mapping, 'phone')) } };
}

export function parseRow(kind: ImportKind, row: readonly string[], mapping: ImportMapping, normalizeTaxId: (raw: string) => string | null, homeCountry: string): RowParse<CustomerFields> | RowParse<SupplierFields> {
  return kind === 'customers' ? parseCustomerRow(row, mapping, normalizeTaxId, homeCountry) : parseSupplierRow(row, mapping);
}
