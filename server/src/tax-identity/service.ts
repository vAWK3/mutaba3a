import { copyChanges, issuerCopyOf, type IssuerIdentityCopy } from '../business-identity/compose.js';
import { ApiError } from '../errors.js';
import { isBusinessProfile, ownedProfileOf } from '../personal-profile.js';
import { parseIdNumber, type SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { REGISTRATION_FIELDS, type BusinessType, type IncomeTaxTrack, type FieldChange, type FieldChangeBy, type FieldChanges, type RegistrationField } from './business-type.js';
import { EMPTY_TAX_IDENTITY, planTaxIdentityWrite, type PlannedTaxIdentityWrite, type TaxIdentityPatch, type TaxIdentityWarning } from './plan-write.js';
import type { TaxIdentityRecord, TaxIdentityState } from './records.js';
import { countryRules, rulesOf } from '../jurisdictions/index.js';

/**
 * MUT-1406 (epic MUT-1400, ADR-474): reading and writing a business profile's tax identity. The owner's door here; the
 * accountant's (MUT-1410) uses the same write with `by: ACCOUNTANT`. Every write records, per registration field it
 * changed, who and when (`fieldChanges`); there is no approve step (Basel, 2026-12-08).
 */
const notFound = () => new ApiError('NOT_FOUND', 'Not found');

/** A business profile: the one definition is `personal-profile.ts` (MUT-2031, ADR-644). */
export { isBusinessProfile };

/** Owners and co-owners of a business profile (else 404; a firm's bookkeeper or submitter 403 NOT_OWNER). */
export async function ownerTaxIdentityDoor(store: LedgerStore, userId: string, profileId: string): Promise<Organization> {
  const organization = await ownedProfileOf(store, userId, profileId);
  if (!isBusinessProfile(organization)) throw notFound();
  return organization;
}

/** The business types whose income-tax track is the owner's choice (REGULAR or SMALL_BUSINESS) and so must be asked. */
const TRACK_ASKED: ReadonlySet<BusinessType> = new Set(['LICENSED', 'EXEMPT']);

/**
 * /v1/me's `taxIdentityState`: ANSWERED once the business type is given and, for a licensed or exempt dealer, the
 * income-tax track too (MUT-1406 follow-up: a backfilled dealer with no track gets the prompt, which asks the track);
 * otherwise LATER after the owner chose Later, else MISSING.
 */
export function taxIdentityStateOf(state: TaxIdentityState | undefined): 'MISSING' | 'LATER' | 'ANSWERED' {
  if (state?.businessType && (!TRACK_ASKED.has(state.businessType) || state.incomeTaxTrack !== null)) return 'ANSWERED';
  return state?.laterAt ? 'LATER' : 'MISSING';
}

/** Registration fields the accountant changed after the owner last opened Business details. */
export function changedByAccountantOf(record: Pick<TaxIdentityRecord, 'fieldChanges' | 'ownerSeenAt'> | null): RegistrationField[] {
  if (!record) return [];
  const seen = record.ownerSeenAt?.getTime() ?? -Infinity;
  return REGISTRATION_FIELDS.filter((f) => {
    const change = record.fieldChanges[f];
    return change?.by === 'ACCOUNTANT' && Date.parse(change.at) > seen;
  });
}

export function serializeTaxIdentity(record: TaxIdentityRecord | null, options: { door: 'owner' | 'accountant'; warnings?: TaxIdentityWarning[] }) {
  const r = record ?? { ...EMPTY_TAX_IDENTITY, idNumberLast4: null, fieldChanges: {} as FieldChanges, answeredAt: null, laterAt: null, ownerSeenAt: null, ownerRemindedAt: null, version: 0 };
  return {
    legalName: r.legalName,
    tradeName: r.tradeName,
    businessType: r.businessType,
    incomeTaxTrack: r.incomeTaxTrack,
    activity: r.activity,
    companyNumber: r.companyNumber,
    idNumber: r.idNumberLast4 ? { last4: r.idNumberLast4 } : null,
    withholdingFileNumber: r.withholdingFileNumber,
    vatFileNumber: r.vatFileNumber,
    answeredAt: r.answeredAt?.toISOString() ?? null,
    laterAt: r.laterAt?.toISOString() ?? null,
    fieldChanges: Object.fromEntries(Object.entries(r.fieldChanges).filter((e): e is [string, FieldChange] => e[1] !== undefined)),
    changedByAccountant: options.door === 'owner' ? changedByAccountantOf(record) : [],
    version: r.version,
    warnings: options.warnings ?? [],
  };
}

export interface TaxIdentityWriteInput {
  organization: Organization;
  userId: string;
  by: FieldChangeBy;
  patch: TaxIdentityPatch;
  expectedVersion: number | null;
  now: Date;
  /**
   * MUT-1962 (ADR-554, ONE_BUSINESS_IDENTITY on): the issuer details take the owners' whole copy (name, type, printed
   * number, address) in the same transaction, instead of ADR-474's name-and-type mirror. `secondStep` runs before the
   * write when the copy would change what documents print (the owner's door; the accountant's has none, D7).
   */
  copy?: { secondStep?: () => Promise<void> };
  /** MUT-2647: may refuse the registration fields this write would change, before anything is written. */
  guard?: (changed: readonly RegistrationField[]) => void;
}

/** MUT-2647: the registration fields that reach what documents print: the name, the type and the number. */
export const PRINTED_FIELDS: ReadonlySet<RegistrationField> = new Set(['legalName', 'businessType', 'companyNumber', 'idNumber', 'vatFileNumber']);

export interface TaxIdentityWritten {
  record: TaxIdentityRecord;
  warnings: TaxIdentityWarning[];
  /** The fields this write changed, registration fields and the trade name (names only: what the audit row keeps). */
  changedFields: string[];
}

function versionMismatch(currentVersion: number): ApiError {
  return new ApiError('CONFLICT', 'The entity changed since you read it; re-read and retry with the current version', { reason: 'VERSION_MISMATCH', currentVersion });
}

export async function writeTaxIdentity(store: LedgerStore, vault: SealedIdVault, input: TaxIdentityWriteInput): Promise<TaxIdentityWritten> {
  const { organization, now } = input;
  const [current, issuer, rules] = await Promise.all([store.taxIdentities.get(organization.id), store.issuing.getIssuer(organization.id), rulesOf(store, organization.id)]);
  if (input.expectedVersion === null && current) throw versionMismatch(current.version);
  if (input.expectedVersion !== null && (current?.version ?? 0) !== input.expectedVersion) throw versionMismatch(current?.version ?? 0);
  const plan = planTaxIdentityWrite(current ?? EMPTY_TAX_IDENTITY, input.patch, { digest: (id) => vault.digest(id), issuerExists: issuer !== null, registrationNumbers: rules.taxIdentity.registrationNumbers });
  input.guard?.(plan.changed);
  const fieldChanges: FieldChanges = { ...(current?.fieldChanges ?? {}) };
  for (const field of plan.changed) fieldChanges[field] = { at: now.toISOString(), by: input.by };
  let issuerCopy: IssuerIdentityCopy | undefined;
  if (input.copy) {
    const idNumber = plan.idNumber === undefined ? openIdNumber(vault, current) : (plan.idNumber?.value ?? null);
    issuerCopy = issuerCopyOf(plan.values, idNumber, organization, issuer?.country ?? rules.country);
    if (copyChanges(issuer, issuerCopy).length > 0) await input.copy.secondStep?.();
  }
  const result = await store.taxIdentities.put(
    organization.id,
    {
      ...plan.values,
      ...(plan.idNumber !== undefined ? { sealed: vault.columns(plan.idNumber) } : {}),
      fieldChanges,
      answered: plan.values.businessType !== null ? { at: now, userId: input.userId } : null,
    },
    current ? current.version : null,
    now,
    issuerCopy,
  );
  if (result.kind === 'not_found') throw notFound();
  if (result.kind === 'stale') throw versionMismatch(result.record.version);
  return { record: result.record, warnings: plan.warnings, changedFields: [...plan.changed, ...(plan.tradeNameChanged ? ['tradeName'] : [])] };
}

/** The full ID number (the caller audits the read). */
export function openIdNumber(vault: SealedIdVault, record: TaxIdentityRecord | null): string | null {
  return vault.open(record?.idNumberSealed ?? null)?.value ?? null;
}

/** MUT-1406 AC 2: the issuer number of a person's business, sealed as the profile's ID (null when it isn't a valid ID). */
export function backfillColumns(vault: SealedIdVault, vatId: string) {
  const parsed = parseIdNumber(vatId, 'IL_ID');
  return parsed.ok ? vault.columns(parsed.id) : null;
}

/**
 * MUT-1406 AC 6: setup's answer, the business type and (follow-up) the income-tax track when chosen there, checked by
 * the same rules as a PUT. Called before the profile is created, so a track that does not fit is refused (422
 * FIELD_NOT_FOR_TYPE) with nothing made. A company's track is COMPANY; an unasked track stays null.
 */
export function planSetupAnswer(answer: { businessType: BusinessType; incomeTaxTrack?: IncomeTaxTrack | undefined }): PlannedTaxIdentityWrite {
  return planTaxIdentityWrite(EMPTY_TAX_IDENTITY, { businessType: answer.businessType, incomeTaxTrack: answer.incomeTaxTrack }, { digest: () => '', issuerExists: false, registrationNumbers: countryRules(null).taxIdentity.registrationNumbers });
}

/** Writes setup's planned answer right after the profile is created. Nothing when a row exists already (a retried create). */
export async function answerAtSetup(store: LedgerStore, organizationId: string, userId: string, plan: PlannedTaxIdentityWrite, now: Date): Promise<void> {
  const fieldChanges: FieldChanges = {};
  for (const field of plan.changed) fieldChanges[field] = { at: now.toISOString(), by: 'OWNER' };
  await store.taxIdentities.put(organizationId, { ...plan.values, fieldChanges, answered: { at: now, userId } }, null, now);
}
