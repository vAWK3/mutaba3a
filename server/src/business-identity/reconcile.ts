import type { OrganizationAddressColumns } from '../organization-address.js';
import type { IssuerIdentityRow } from '../repositories/ports.js';
import { dealerTypeOf, type RegistrationField } from '../tax-identity/business-type.js';
import type { TaxIdentityPatch } from '../tax-identity/plan-write.js';
import { printedNumberOf } from './compose.js';
import { identityPatchFromIssuer, type IssuerIdentityFields } from './write-through.js';

/**
 * MUT-1963 (MUT-1949, ADR-554 d7, Basel D4): the one-off reconcile of profiles set up before one business identity. Per
 * field (legal name, business type, printed number, address), comparing the owners (Business details, the profile
 * address) with the issuer details:
 *
 *   owner empty, issuer set       the owner takes the issuer's value (`filled`)
 *   equal                         nothing
 *   differ, documents issued      the value the latest document printed wins: the owner's (`toOwner`, the issuer gets the
 *                                 copy) when it matches the owner, else the issuer's (`toIssuer`, the owner takes it);
 *                                 an owner field the ACCOUNTANT changed after that document is left for Basel (`review`)
 *   differ, no documents          the later write wins (the identity's `fieldChanges.at` against the issuer's
 *                                 `updatedAt`); the address: the issuer (signup's address is always the older)
 *
 * Pure: the caller opens the ID number and writes. Issued documents are only read, never written.
 */
export const RECONCILE_FIELDS = ['legalName', 'businessType', 'number', 'address'] as const;
export type ReconcileField = (typeof RECONCILE_FIELDS)[number];

export interface ReconcilePlan {
  /** What the owners take from the issuer (empty: nothing). */
  patch: TaxIdentityPatch;
  address: OrganizationAddressColumns | null;
  filled: ReconcileField[];
  toIssuer: ReconcileField[];
  toOwner: ReconcileField[];
  review: ReconcileField[];
}

/** The identity fields whose last change decides each reconcile field. */
const CHANGE_FIELDS: Record<Exclude<ReconcileField, 'address'>, RegistrationField[]> = {
  legalName: ['legalName'],
  businessType: ['businessType'],
  number: ['companyNumber', 'idNumber', 'vatFileNumber'],
};

const trimmed = (v: string | null | undefined): string | null => (v?.trim() ? v.trim() : null);
const place = (line1: string | null | undefined, city: string | null | undefined): string | null => (trimmed(line1) && trimmed(city) ? `${trimmed(line1)}\n${trimmed(city)}` : null);
const text = (v: unknown): string | null => (typeof v === 'string' ? trimmed(v) : null);

export function planReconcile(row: IssuerIdentityRow, idNumber: string | null): ReconcilePlan {
  const { issuer, identity, address, latest } = row;
  const owner: Record<ReconcileField, string | null> = {
    legalName: trimmed(identity?.legalName),
    businessType: identity?.businessType ? dealerTypeOf(identity.businessType) : null,
    number: printedNumberOf(identity, idNumber)?.value ?? null,
    address: place(address.addressLine1, address.city),
  };
  const printer: Record<ReconcileField, string | null> = {
    legalName: trimmed(issuer.legalName),
    businessType: issuer.dealerType,
    number: trimmed(issuer.vatId),
    address: place(issuer.address, issuer.city),
  };
  const printed = latest ? { legalName: text(latest.printed.legalName), businessType: text(latest.printed.dealerType), number: text(latest.printed.vatId), address: place(text(latest.printed.address), text(latest.printed.city)) } : null;

  const changedAt = (field: ReconcileField, by?: 'ACCOUNTANT'): number => {
    if (field === 'address' || !identity) return -Infinity;
    return Math.max(-Infinity, ...CHANGE_FIELDS[field].map((f) => identity.fieldChanges[f]).filter((c) => c && (!by || c.by === by)).map((c) => Date.parse(c!.at)));
  };

  const plan: ReconcilePlan = { patch: {}, address: null, filled: [], toIssuer: [], toOwner: [], review: [] };
  for (const field of RECONCILE_FIELDS) {
    const [mine, theirs] = [owner[field], printer[field]];
    if (mine === theirs || theirs === null) {
      if (mine !== theirs) plan.toOwner.push(field);
      continue;
    }
    if (mine === null) plan.filled.push(field);
    else if (printed && latest) {
      if (printed[field] === mine) plan.toOwner.push(field);
      else if (changedAt(field, 'ACCOUNTANT') > latest.issuedAt.getTime()) plan.review.push(field);
      else plan.toIssuer.push(field);
    } else if (changedAt(field) > issuer.updatedAt.getTime()) plan.toOwner.push(field);
    else plan.toIssuer.push(field);
  }

  const take = new Set<ReconcileField>([...plan.filled, ...plan.toIssuer]);
  const body: IssuerIdentityFields = {
    ...(take.has('legalName') ? { legalName: issuer.legalName } : {}),
    ...(take.has('businessType') ? { dealerType: issuer.dealerType } : {}),
    ...(take.has('number') ? { vatId: issuer.vatId } : {}),
  };
  // The type first decides where the number goes: a type that stays the owner's still frames the issuer's number.
  plan.patch = identityPatchFromIssuer(body, identity, idNumber);
  if (take.has('address')) plan.address = { addressLine1: trimmed(issuer.address), city: trimmed(issuer.city), postalCode: address.postalCode, addressCountry: address.addressCountry ?? issuer.country };
  return plan;
}
