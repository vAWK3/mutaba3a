import { ApiError, apiErrorReason, type BusinessType, type HostedProfile, type IncomeTaxTrack, type ProfileActivity, type Me, type TaxIdentity, type UpdateTaxIdentityRequest } from '../api/client';

/**
 * MUT-1409 (epic MUT-1400, ADR-474): what the portal may ask and show of a business profile's tax identity. Pure, so
 * every rule is a unit test. The server validates (check digit, which field fits which type); the checks here only
 * keep Save from sending what is certain to be refused.
 */

export const BUSINESS_TYPES: readonly BusinessType[] = ['LICENSED', 'EXEMPT', 'COMPANY', 'PARTNERSHIP', 'NONPROFIT'];
export const TRACK_CHOICES = ['REGULAR', 'SMALL_BUSINESS'] as const satisfies readonly IncomeTaxTrack[];
export type TrackChoice = (typeof TRACK_CHOICES)[number];

/** MUT-1416: the lines of business Business details offers; Services is the default and is never asked at setup. */
export const ACTIVITY_CHOICES = ['SERVICES', 'LIBERAL_PROFESSION'] as const satisfies readonly ProfileActivity[];

/** Where the answer came from, for `tax_identity_answered.at`. */
export type AnswerPlace = 'setup' | 'prompt' | 'settings';

/** The income-tax track is the person's to choose for a licensed or exempt dealer only; a company's is its own, a partnership and a nonprofit have none. */
export const asksTrack = (type: BusinessType | '' | null | undefined): boolean => type === 'LICENSED' || type === 'EXEMPT';

/** Whether /v1/me says the server holds the tax identity routes (CLIENT_IDENTITY on). */
export const clientIdentityOn = (me: Pick<Me, 'user'>): boolean => me.user.features.includes('client_identity');

/** MUT-1962 (ADR-554): `/v1/me` says Invoicing reads the business details (ONE_BUSINESS_IDENTITY): the address lives in Business details and step 1 shows done rows. */
export const oneBusinessIdentityOn = (me: Pick<Me, 'user'>): boolean => me.user.features.includes('one_business_identity');

/**
 * A business as the server counts it (`business: true`): a profile typed Business, or a firm Malafat syncs. That firm has
 * no owner, and the type column is tied to the owner (CHECK), so its type is null while the server still says business.
 * Every Business details gate reads this, never `type === 'BUSINESS'` alone (a Malafat firm could not open them).
 */
export const isBusinessProfile = (profile: Pick<HostedProfile, 'type' | 'business'> | null | undefined): boolean =>
  profile?.type === 'BUSINESS' || (profile?.type == null && profile?.business === true);

/** MUT-1964: the business address is the owner's to edit, on a business profile, with the flag on (the PATCH takes owners and co-owners). */
export const businessAddressOpen = (me: Me, profile: Pick<HostedProfile, 'type' | 'business' | 'owned'> | null | undefined): boolean => oneBusinessIdentityOn(me) && isBusinessProfile(profile) && profile?.owned === true;

/** The country a new business address is saved with while the profile has none (Israel is the only live jurisdiction). */
export const DEFAULT_ADDRESS_COUNTRY = 'IL';

/** A business profile the person owns and may answer for, on a server with the flag on. */
export function taxIdentityApplies(me: Me, profile: Pick<HostedProfile, 'type' | 'business' | 'owned'> | null | undefined): boolean {
  return clientIdentityOn(me) && isBusinessProfile(profile) && profile?.owned === true;
}

/** `/v1/me`'s answer-state of one profile: MISSING until asked, LATER after Later, ANSWERED when it is whole. */
export function taxIdentityStateOf(profile: HostedProfile): 'MISSING' | 'LATER' | 'ANSWERED' | null {
  return (profile as { taxIdentityState?: 'MISSING' | 'LATER' | 'ANSWERED' }).taxIdentityState ?? null;
}

/** What the new-profile form sends for its Business type: nothing for Later or no choice (the track then stays unset). */
export function setupAnswerOf(type: BusinessType | '', track: TrackChoice | ''): { businessType: BusinessType; incomeTaxTrack?: IncomeTaxTrack } | null {
  if (type === '') return null;
  return asksTrack(type) && track !== '' ? { businessType: type, incomeTaxTrack: track } : { businessType: type };
}

/** Create needs a type or Later; a licensed or exempt dealer's type also needs its track (the step that follows). */
export function setupComplete(type: BusinessType | '', track: TrackChoice | '', later: boolean): boolean {
  if (later) return true;
  if (type === '') return false;
  return !asksTrack(type) || track !== '';
}

/** The fields Business details edits, as the text the inputs hold. */
export interface IdentityDraft {
  legalName: string;
  tradeName: string;
  businessType: BusinessType | '';
  incomeTaxTrack: TrackChoice | '';
  activity: ProfileActivity;
  companyNumber: string;
  idNumber: string;
  withholdingFileNumber: string;
  vatFileNumber: string;
}

export const draftOf = (identity: TaxIdentity, idNumber: string | null): IdentityDraft => ({
  legalName: identity.legalName ?? '',
  tradeName: identity.tradeName ?? '',
  businessType: identity.businessType ?? '',
  incomeTaxTrack: identity.incomeTaxTrack === 'REGULAR' || identity.incomeTaxTrack === 'SMALL_BUSINESS' ? identity.incomeTaxTrack : '',
  activity: identity.activity,
  companyNumber: identity.companyNumber ?? '',
  idNumber: idNumber ?? '',
  withholdingFileNumber: identity.withholdingFileNumber ?? '',
  vatFileNumber: identity.vatFileNumber ?? '',
});

const clean = (value: string): string | null => (value.trim() === '' ? null : value.trim());

/**
 * The PUT body: only what differs from what was read (absent keeps, null clears). The ID number is sent only when the
 * person revealed and edited it: the form holds the last 4 masked, never the number, until Show.
 */
export function patchOf(before: IdentityDraft, after: IdentityDraft, options: { idRevealed: boolean }): UpdateTaxIdentityRequest {
  const patch: UpdateTaxIdentityRequest = {};
  if (after.legalName !== before.legalName) patch.legalName = clean(after.legalName);
  if (after.tradeName !== before.tradeName) patch.tradeName = clean(after.tradeName);
  if (after.businessType !== before.businessType && after.businessType !== '') patch.businessType = after.businessType;
  if (after.incomeTaxTrack !== before.incomeTaxTrack && after.incomeTaxTrack !== '') patch.incomeTaxTrack = after.incomeTaxTrack;
  if (after.activity !== before.activity) patch.activity = after.activity;
  if (after.companyNumber !== before.companyNumber) patch.companyNumber = clean(after.companyNumber);
  if (options.idRevealed && after.idNumber !== before.idNumber) patch.idNumber = clean(after.idNumber);
  if (after.withholdingFileNumber !== before.withholdingFileNumber) patch.withholdingFileNumber = clean(after.withholdingFileNumber);
  if (after.vatFileNumber !== before.vatFileNumber) patch.vatFileNumber = clean(after.vatFileNumber);
  return patch;
}

/** MUT-1948: values typed under another type are kept in the draft but never sent: the patch carries only what the final type takes. */
export function patchTakenBy(patch: UpdateTaxIdentityRequest, type: BusinessType | ''): UpdateTaxIdentityRequest {
  const next = { ...patch };
  if (!takesCompanyNumber(type)) delete next.companyNumber;
  if (!takesIdNumber(type)) delete next.idNumber;
  return next;
}

/** The business type changed to one that has no track of its own: a stale choice must not ride along. */
export function trackAfterTypeChange(type: BusinessType | '', current: TrackChoice | ''): TrackChoice | '' {
  return asksTrack(type) ? current : '';
}

/** Digits only, the way the server reads a number: dashes and spaces dropped. */
export const digitsOf = (raw: string): string => raw.replace(/[\s-]/g, '');

const ZERO = '0'.charCodeAt(0);

/** The Israeli check digit (the server's `normalizeTaxId`): 9 digits, weights 1 and 2, digit sums, divisible by 10. A shorter number is left-padded. */
export function hasValidCheckDigit(raw: string): boolean {
  const digits = digitsOf(raw);
  if (!/^\d{1,9}$/.test(digits)) return false;
  const padded = digits.padStart(9, '0');
  if (/^0+$/.test(padded)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    const product = (padded.charCodeAt(i) - ZERO) * ((i % 2) + 1);
    sum += product > 9 ? product - 9 : product;
  }
  return sum % 10 === 0;
}

export type NumberField = 'companyNumber' | 'idNumber' | 'withholdingFileNumber' | 'vatFileNumber';

/** An inline error key for a number field, or null while it is empty, still being typed (under 9 digits) or fine. The withholding file has no check digit. */
export function numberErrorKey(field: NumberField, raw: string): string | null {
  const digits = digitsOf(raw);
  if (digits === '') return null;
  if (!/^\d+$/.test(digits)) return field === 'withholdingFileNumber' ? 'hosted.taxIdentity.errors.WITHHOLDING_FILE_INVALID' : errorKeyOf(field);
  if (digits.length < 9) return null;
  if (digits.length > 9) return field === 'withholdingFileNumber' ? 'hosted.taxIdentity.errors.WITHHOLDING_FILE_INVALID' : errorKeyOf(field);
  if (field === 'withholdingFileNumber') return null;
  return hasValidCheckDigit(digits) ? null : errorKeyOf(field);
}

const errorKeyOf = (field: NumberField): string => (field === 'idNumber' ? 'hosted.taxIdentity.errors.ID_NUMBER_INVALID' : 'hosted.taxIdentity.errors.TAX_ID_INVALID');

/** A withholding file that does not start with 9 saves, with a gentle note: it is never a refusal. */
export const withholdingUnusual = (raw: string): boolean => /^\d{9}$/.test(digitsOf(raw)) && !digitsOf(raw).startsWith('9');

/** The last four digits of an ID as the owner's form shows it before Show. */
export const maskedId = (last4: string | null): string => (last4 ? `•••••${last4}` : '');

export type SaveProblem =
  | { kind: 'field'; field: string; key: string }
  | { kind: 'conflict' }
  | { kind: 'banner' };

const SERVER_FIELDS: Record<string, NumberField | 'legalName' | 'businessType' | 'incomeTaxTrack'> = {
  companyNumber: 'companyNumber',
  idNumber: 'idNumber',
  withholdingFileNumber: 'withholdingFileNumber',
  vatFileNumber: 'vatFileNumber',
  legalName: 'legalName',
  businessType: 'businessType',
  incomeTaxTrack: 'incomeTaxTrack',
};

/** What a refused save looks like on the form: an inline message under the field the server named, a conflict, or the plain banner. */
export function saveProblemOf(error: unknown): SaveProblem {
  if (!(error instanceof ApiError)) return { kind: 'banner' };
  const reason = apiErrorReason(error);
  if (error.status === 409 && reason === 'VERSION_MISMATCH') return { kind: 'conflict' };
  if (error.status === 422 && reason && ['TAX_ID_INVALID', 'ID_NUMBER_INVALID', 'WITHHOLDING_FILE_INVALID', 'FIELD_NOT_FOR_TYPE', 'ISSUER_FIELD_REQUIRED'].includes(reason)) {
    const named = (error.details as { field?: unknown } | null)?.field;
    const field = typeof named === 'string' ? (SERVER_FIELDS[named] ?? named) : defaultFieldOf(reason);
    return { kind: 'field', field, key: `hosted.taxIdentity.errors.${reason}` };
  }
  return { kind: 'banner' };
}

const defaultFieldOf = (reason: string): string =>
  reason === 'ID_NUMBER_INVALID' ? 'idNumber' : reason === 'WITHHOLDING_FILE_INVALID' ? 'withholdingFileNumber' : reason === 'ISSUER_FIELD_REQUIRED' ? 'legalName' : reason === 'FIELD_NOT_FOR_TYPE' ? 'incomeTaxTrack' : 'companyNumber';

/** Registration fields the accountant changed since the owner last opened Business details, as the form's field names. */
export const changedByAccountantOf = (identity: Pick<TaxIdentity, 'changedByAccountant'>): ReadonlySet<string> => new Set(identity.changedByAccountant);

/** Business details opens a profile that is a business the person owns, where the server answers the routes. */
/** MUT-1657 (Basel 2026-12-10): the profile page's Business details section is for any role on a business profile (owner, bookkeeper, accountant), on a server with the flag on. */
export const businessDetailsOpen = (me: Me, profile: Pick<HostedProfile, 'type' | 'business'> | null | undefined): boolean => clientIdentityOn(me) && isBusinessProfile(profile);

export const detailsOpenable = (me: Me, profile: HostedProfile | null | undefined): profile is HostedProfile => taxIdentityApplies(me, profile);

/** The Home prompt (MUT-1409 AC 3): an owned business profile on a server with the flag, still MISSING. Later and Dismiss set LATER, which ends it. */
export function typePromptDue(me: Me, profile: HostedProfile | null | undefined): boolean {
  return taxIdentityApplies(me, profile) && profile !== null && profile !== undefined && taxIdentityStateOf(profile) === 'MISSING';
}

/** The dealer type the invoicing setup keeps for a business type: a partnership issues and files as a licensed dealer (the server's `dealerTypeOf`). */
export const dealerTypeOf = (type: BusinessType): 'LICENSED' | 'EXEMPT' | 'COMPANY' | 'NONPROFIT' => (type === 'PARTNERSHIP' ? 'LICENSED' : type);

/** Which identifiers a type carries (the server's TAKES_*): a type not yet chosen shows both, so nothing is hidden from the person who has to fill it in. */
export const takesCompanyNumber = (type: BusinessType | ''): boolean => type === '' || type === 'COMPANY' || type === 'NONPROFIT' || type === 'PARTNERSHIP';
export const takesIdNumber = (type: BusinessType | ''): boolean => type === '' || type === 'LICENSED' || type === 'EXEMPT' || type === 'PARTNERSHIP';
