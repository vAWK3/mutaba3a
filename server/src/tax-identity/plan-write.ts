import { ApiError } from '../errors.js';
import { normalizeTaxId } from '../jurisdictions/il/tax-id.js';
import { parseWithholdingFile } from '../jurisdictions/il/withholding-file.js';
import { parseIdNumber, type IdNumber } from '../pii/sealed-id.js';
import { DEFAULT_ACTIVITY, REGISTRATION_FIELDS, TAKES_COMPANY_NUMBER, TAKES_ID_NUMBER, type BusinessType, type IncomeTaxTrack, type ProfileActivity, type RegistrationField } from './business-type.js';

/**
 * MUT-1406 (ADR-474 d1, d4): what one write to a tax identity does, decided without the store: the values it leaves, the
 * registration fields it changed, and its warnings, or a 422 VALIDATION_FAILED naming the field and why
 * (`details.reason`): TAX_ID_INVALID, ID_NUMBER_INVALID, WITHHOLDING_FILE_INVALID, FIELD_NOT_FOR_TYPE, and
 * ISSUER_FIELD_REQUIRED (the legal name and business type are printed on documents once invoicing is set up, so they
 * can't be cleared then), FIELD_NOT_FOR_COUNTRY (Israel's numbers and tax track, for a business of another country). A field absent from the patch keeps its value; null clears it.
 */
export const TEXT_MAX = 200;

export interface TaxIdentityPlainValues {
  legalName: string | null;
  tradeName: string | null;
  businessType: BusinessType | null;
  incomeTaxTrack: IncomeTaxTrack | null;
  activity: ProfileActivity;
  companyNumber: string | null;
  withholdingFileNumber: string | null;
  vatFileNumber: string | null;
}

export interface TaxIdentityCurrent extends TaxIdentityPlainValues {
  idNumberDigest: string | null;
}

export interface TaxIdentityPatch {
  legalName?: string | null | undefined;
  tradeName?: string | null | undefined;
  businessType?: BusinessType | null | undefined;
  incomeTaxTrack?: IncomeTaxTrack | null | undefined;
  activity?: ProfileActivity | undefined;
  companyNumber?: string | null | undefined;
  idNumber?: string | null | undefined;
  withholdingFileNumber?: string | null | undefined;
  vatFileNumber?: string | null | undefined;
}

export type TaxIdentityWarning = 'WITHHOLDING_FILE_UNUSUAL';

export interface PlannedTaxIdentityWrite {
  values: TaxIdentityPlainValues;
  /** undefined = keep the stored number; null = clear it. */
  idNumber: IdNumber | null | undefined;
  changed: RegistrationField[];
  tradeNameChanged: boolean;
  warnings: TaxIdentityWarning[];
}

export const EMPTY_TAX_IDENTITY: TaxIdentityCurrent = { legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: DEFAULT_ACTIVITY, companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, idNumberDigest: null };

const refuse = (reason: string, field: string, message: string) => new ApiError('VALIDATION_FAILED', message, { reason, field });

/** Israel's registration (MUT-2639): under the core rules they can be cleared, never set. */
const COUNTRY_FIELDS = ['companyNumber', 'vatFileNumber', 'idNumber', 'withholdingFileNumber', 'incomeTaxTrack'] as const;

function text(value: string | null | undefined, field: string): string | null | undefined {
  if (value === undefined || value === null) return value;
  const trimmed = value.trim();
  if (trimmed.length > TEXT_MAX) throw new ApiError('VALIDATION_FAILED', `${field} is at most ${TEXT_MAX} characters`, { field });
  return trimmed === '' ? null : trimmed;
}

function taxNumber(value: string | null | undefined, field: string): string | null | undefined {
  if (value === undefined || value === null || value.trim() === '') return value === undefined ? undefined : null;
  const normalized = normalizeTaxId(value);
  if (normalized === null) throw refuse('TAX_ID_INVALID', field, 'This is not a valid number (9 digits with a check digit)');
  return normalized;
}

/** The income-tax track a business type allows: a company's is COMPANY, a nonprofit has none, the others REGULAR or SMALL_BUSINESS. */
function trackFor(type: BusinessType | null, asked: IncomeTaxTrack | null | undefined, stored: IncomeTaxTrack | null): IncomeTaxTrack | null {
  const wrong = () => refuse('FIELD_NOT_FOR_TYPE', 'incomeTaxTrack', 'This income-tax track does not fit the business type');
  if (type === 'COMPANY') {
    if (asked !== undefined && asked !== null && asked !== 'COMPANY') throw wrong();
    return 'COMPANY';
  }
  if (type === 'NONPROFIT') {
    if (asked !== undefined && asked !== null) throw wrong();
    return null;
  }
  if (asked === 'COMPANY') throw wrong();
  const track = asked === undefined ? stored : asked;
  return track === 'COMPANY' ? null : track;
}

export function planTaxIdentityWrite(current: TaxIdentityCurrent, patch: TaxIdentityPatch, options: { digest: (id: IdNumber) => string; issuerExists: boolean; registrationNumbers: boolean }): PlannedTaxIdentityWrite {
  if (!options.registrationNumbers) {
    const israeli = COUNTRY_FIELDS.find((field) => typeof patch[field] === 'string' && patch[field]!.trim() !== '');
    if (israeli) throw refuse('FIELD_NOT_FOR_COUNTRY', israeli, 'This field is not used in the country of the business');
  }
  const warnings: TaxIdentityWarning[] = [];
  const legalName = text(patch.legalName, 'legalName');
  const tradeName = text(patch.tradeName, 'tradeName');
  const companyNumber = taxNumber(patch.companyNumber, 'companyNumber');
  const vatFileNumber = taxNumber(patch.vatFileNumber, 'vatFileNumber');

  let withholdingFileNumber: string | null | undefined = patch.withholdingFileNumber === undefined ? undefined : null;
  if (patch.withholdingFileNumber !== undefined && patch.withholdingFileNumber !== null && patch.withholdingFileNumber.trim() !== '') {
    const parsed = parseWithholdingFile(patch.withholdingFileNumber);
    if (!parsed.ok) throw refuse('WITHHOLDING_FILE_INVALID', 'withholdingFileNumber', 'A withholding file number is 9 digits');
    withholdingFileNumber = parsed.value;
  }

  let idNumber: IdNumber | null | undefined = patch.idNumber === undefined ? undefined : null;
  if (patch.idNumber !== undefined && patch.idNumber !== null && patch.idNumber.trim() !== '') {
    const parsed = parseIdNumber(patch.idNumber, 'IL_ID');
    if (!parsed.ok) throw refuse('ID_NUMBER_INVALID', 'idNumber', 'This is not a valid ID number (9 digits with a check digit)');
    idNumber = parsed.id;
  }

  const businessType = patch.businessType === undefined ? current.businessType : patch.businessType;
  if (businessType !== null) {
    if (companyNumber && !TAKES_COMPANY_NUMBER.has(businessType)) throw refuse('FIELD_NOT_FOR_TYPE', 'companyNumber', 'This business type has no company number');
    if (idNumber && !TAKES_ID_NUMBER.has(businessType)) throw refuse('FIELD_NOT_FOR_TYPE', 'idNumber', 'This business type has no personal ID number');
  }
  const incomeTaxTrack = options.registrationNumbers ? trackFor(businessType, patch.incomeTaxTrack, current.incomeTaxTrack) : patch.incomeTaxTrack === null ? null : current.incomeTaxTrack;

  const values: TaxIdentityPlainValues = {
    legalName: legalName === undefined ? current.legalName : legalName,
    tradeName: tradeName === undefined ? current.tradeName : tradeName,
    businessType,
    incomeTaxTrack,
    activity: patch.activity ?? current.activity,
    companyNumber: companyNumber === undefined ? current.companyNumber : companyNumber,
    withholdingFileNumber: withholdingFileNumber === undefined ? current.withholdingFileNumber : withholdingFileNumber,
    vatFileNumber: vatFileNumber === undefined ? current.vatFileNumber : vatFileNumber,
  };
  if (options.issuerExists) {
    if (values.legalName === null) throw refuse('ISSUER_FIELD_REQUIRED', 'legalName', 'The legal name is printed on your documents; it can be changed, not removed');
    if (values.businessType === null) throw refuse('ISSUER_FIELD_REQUIRED', 'businessType', 'The business type decides your documents; it can be changed, not removed');
  }
  if (values.withholdingFileNumber !== null && withholdingFileNumber !== undefined && !values.withholdingFileNumber.startsWith('9')) warnings.push('WITHHOLDING_FILE_UNUSUAL');

  const nextDigest = idNumber === undefined ? current.idNumberDigest : idNumber === null ? null : options.digest(idNumber);
  const changed = REGISTRATION_FIELDS.filter((field) => (field === 'idNumber' ? nextDigest !== current.idNumberDigest : values[field] !== current[field]));
  return { values, idNumber: idNumber !== undefined && nextDigest === current.idNumberDigest ? undefined : idNumber, changed, tradeNameChanged: values.tradeName !== current.tradeName, warnings };
}
