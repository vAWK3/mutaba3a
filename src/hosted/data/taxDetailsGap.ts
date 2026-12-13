import { ApiError, apiErrorReason, type BusinessType, type HostedProfile, type IssuingSetup, type TaxIdentity, type TaxIdentityIssuingField, type UpdateTaxIdentityRequest } from '../api/client';
import { digitsOf, hasValidCheckDigit } from './taxIdentityRules';

/**
 * MUT-1856 (epic MUT-1401, ADR-541): what the issue drawer asks of a business profile whose tax identity lacks what issuing
 * needs. The setup answer (`missing` holds TAX_IDENTITY, `taxIdentityFields` names the gaps) decides; the server's own
 * refusal stays the gate. Pure, so every rule is a unit test.
 */

/** The setup says the tax identity is incomplete (only with `tax_details_required` on, a business profile). */
export const taxIdentityMissing = (setup: Pick<IssuingSetup, 'missing'> | undefined): boolean => !!setup?.missing.includes('TAX_IDENTITY');

/** Only the tax identity blocks: the card shows in the form. With the address, the contact or numbering missing too, the setup list shows. */
export const onlyTaxIdentityMissing = (setup: Pick<IssuingSetup, 'missing'> | undefined): boolean => taxIdentityMissing(setup) && setup!.missing.every((m) => m === 'TAX_IDENTITY');

export type TaxDetailsRole = 'owner' | 'co_owner' | 'bookkeeper';

/** Who the person is on this profile, for the card (owner and co-owner fix it, a bookkeeper asks). Null: neither (a submitter, an accountant). */
export function taxDetailsRoleOf(profile: Pick<HostedProfile, 'role' | 'owned' | 'owners'>, userId: string | null): TaxDetailsRole | null {
  if (profile.role === 'BOOKKEEPER') return 'bookkeeper';
  const owner = profile.role === 'OWNER' || (profile.role === null && profile.owned === true);
  if (!owner) return null;
  const creator = profile.owners?.find((o) => o.creator)?.userId;
  return creator !== undefined && userId !== null && creator !== userId ? 'co_owner' : 'owner';
}

/** The owners' names for the bookkeeper's line; owners without a name are left out. */
export const ownerNamesOf = (profile: Pick<HostedProfile, 'owners'>): string[] => (profile.owners ?? []).flatMap((o) => (o.name?.trim() ? [o.name.trim()] : []));

/** The number a business type carries to issue (the Israel pack's `numberByType`): a company, nonprofit or partnership its company number, a dealer its ID. */
export const issuingNumberOf = (type: BusinessType | ''): 'companyNumber' | 'idNumber' | null =>
  type === '' ? null : type === 'LICENSED' || type === 'EXEMPT' ? 'idNumber' : 'companyNumber';

/** What the fields hold. */
export interface TaxDetailsDraft {
  businessType: BusinessType | '';
  legalName: string;
  companyNumber: string;
  idNumber: string;
}

export const emptyDraftOf = (identity: Pick<TaxIdentity, 'businessType' | 'legalName'> | null): TaxDetailsDraft => ({
  businessType: identity?.businessType ?? '',
  legalName: identity?.legalName ?? '',
  companyNumber: '',
  idNumber: '',
});

/** Whether the identity already holds the number its type needs (an ID is met by the VAT file number too: a dealer's registration). */
export function holdsNumber(identity: Pick<TaxIdentity, 'companyNumber' | 'idNumber' | 'vatFileNumber'> | null, number: 'companyNumber' | 'idNumber'): boolean {
  if (!identity) return false;
  return number === 'companyNumber' ? !!identity.companyNumber?.trim() : identity.idNumber !== null || !!identity.vatFileNumber?.trim();
}

/** The fields the card shows, in the form's order: the missing ones, and the number the chosen type needs and the identity lacks. */
export function cardFieldsOf(missing: readonly TaxIdentityIssuingField[], draft: TaxDetailsDraft, identity: Parameters<typeof holdsNumber>[0]): TaxIdentityIssuingField[] {
  const fields: TaxIdentityIssuingField[] = [];
  if (missing.includes('businessType')) fields.push('businessType');
  if (missing.includes('legalName')) fields.push('legalName');
  const wanted = issuingNumberOf(draft.businessType);
  if (wanted !== null && (missing.includes(wanted) || !holdsNumber(identity, wanted))) fields.push(wanted);
  return fields;
}

/** Why a field cannot be sent yet: empty, or a number the check digit refuses. */
export function fieldProblemOf(field: TaxIdentityIssuingField, draft: TaxDetailsDraft): 'empty' | 'invalid' | null {
  if (field === 'businessType') return draft.businessType === '' ? 'empty' : null;
  if (field === 'legalName') return draft.legalName.trim() === '' ? 'empty' : null;
  const raw = draft[field];
  if (digitsOf(raw) === '') return 'empty';
  return /^\d{9}$/.test(digitsOf(raw)) && hasValidCheckDigit(raw) ? null : 'invalid';
}

/** The fields still not sendable. */
export const problemsOf = (fields: readonly TaxIdentityIssuingField[], draft: TaxDetailsDraft): TaxIdentityIssuingField[] => fields.filter((f) => fieldProblemOf(f, draft) !== null);

/** The PUT body: only the card's fields, as the person typed them. */
export function patchOfCard(fields: readonly TaxIdentityIssuingField[], draft: TaxDetailsDraft): UpdateTaxIdentityRequest {
  const patch: UpdateTaxIdentityRequest = {};
  for (const field of fields) {
    if (field === 'businessType' && draft.businessType !== '') patch.businessType = draft.businessType;
    else if (field === 'legalName') patch.legalName = draft.legalName.trim();
    else if (field === 'companyNumber') patch.companyNumber = digitsOf(draft.companyNumber);
    else if (field === 'idNumber') patch.idNumber = digitsOf(draft.idNumber);
  }
  return patch;
}

/** The i18n key of a field's name, for «Missing: …» and the flags. */
export const fieldLabelKeyOf = (field: TaxIdentityIssuingField): string =>
  field === 'businessType' ? 'hosted.taxIdentity.type' : field === 'legalName' ? 'hosted.taxIdentity.legalName' : field === 'companyNumber' ? 'hosted.taxIdentity.companyNumber' : 'hosted.taxIdentity.idNumber';

/** The reminder holds for the rest of the day (the server's window: once per profile per 24 hours). */
export const REMINDER_WINDOW_MS = 24 * 60 * 60 * 1000;
export const reminderHolds = (remindedAt: string | null | undefined, now: number): boolean => !!remindedAt && now - Date.parse(remindedAt) < REMINDER_WINDOW_MS;

/** The server's 409 ISSUING_SETUP_INCOMPLETE whose `missing` lists TAX_IDENTITY: the setup is read again and the card shows. */
export function taxIdentityRefusal(error: unknown): boolean {
  if (!(error instanceof ApiError) || apiErrorReason(error) !== 'ISSUING_SETUP_INCOMPLETE') return false;
  const missing = (error.details as { missing?: unknown } | null)?.missing;
  return Array.isArray(missing) && missing.includes('TAX_IDENTITY');
}
