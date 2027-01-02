import { createHash } from 'node:crypto';
import { applyBrandPatch } from '../business-brand/update.js';
import { defaultBusinessBrand } from '../business-brand/defaults.js';
import { UpdateBusinessBrandRequestSchema, type UpdateBusinessBrandRequest } from '../business-brand/schemas.js';
import { removeSignImage, saveSignImage } from '../business-brand/sign-image.js';
import { printedNumberOf } from '../business-identity/compose.js';
import { billingWithCountry } from '../business-identity/country.js';
import { isCountryCode } from '../countries.js';
import { ApiError } from '../errors.js';
import { CONTACT_FIELDS, type ContactsPatch } from '../issuing/held-contacts.js';
import { DEFAULT_DOCUMENT_STYLE, DOCUMENT_STYLES, SIGN_IMAGE_SLOT, SIGNER_NAME_MAX_LENGTH, type SignImageKind } from '../issuing/types.js';
import { rulesOf } from '../jurisdictions/index.js';
import type { IssuerDetailsInput, IssuerDetailsRecord, LedgerStore, TeamDetailsCarry } from '../repositories/ports.js';
import { assertCountryUsable } from '../routes/billing-details.js';
import { IssuerDetailsRequestSchema, OrganizationAddressSchema } from '../schemas.js';
import { BUSINESS_TYPES, type FieldChanges } from '../tax-identity/business-type.js';
import { EMPTY_TAX_IDENTITY, planTaxIdentityWrite, type TaxIdentityCurrent } from '../tax-identity/plan-write.js';
import type { TeamBusinessDetails } from './team-client.js';

/**
 * MUT-2898 (ADR-846): writes a business's details from the Team service where MTB3A has none. Each step reads, decides
 * and writes one place, then notes the names of what it saved, so a stop between two steps loses nothing. A value
 * MTB3A's own checks refuse is left out here and named in the answer, so Team is not told to delete it. A new group
 * of details in Team is a new step.
 */
export interface SaveContext {
  store: LedgerStore;
  organizationId: string;
  /** Who kept the details in Team: the business's owner, who the record says changed them. */
  ownerUserId: string;
  requestId: string | null;
  now: () => Date;
  live: readonly string[];
  prints: ((bytes: Uint8Array) => Promise<boolean>) | null;
  /** True once the visit's time is up: no read or write starts after it. */
  over: () => boolean;
  progress: TeamDetailsCarry;
  /** Refused before and still as it was here: taken as untouched, so a correction in Team is written or refused again. */
  outstanding: ReadonlySet<string>;
  /** Writes `progress` down. */
  note: () => Promise<void>;
  /** The picture with this SHA-256; null when Team holds another one by now. */
  readImage: (kind: SignImageKind, sha256: string) => Promise<Uint8Array | null>;
}

const digest = (value: string | null | undefined) => (value ? createHash('sha256').update(value).digest('hex').slice(0, 16) : '');

/** What the Team service holds under each of these names, as sent; null when it has nothing there. */
function teamValue(d: TeamBusinessDetails, name: string): string | null | undefined {
  if (name === 'address') {
    const a = d.address;
    return a && (a.line1 || a.city || a.postalCode) ? JSON.stringify([a.line1, a.city, a.postalCode, a.country]) : null;
  }
  if (name === 'country') return d.address?.country;
  if ((LEGAL_FIELDS as readonly string[]).includes(name)) return d[name as (typeof LEGAL_FIELDS)[number]];
  if ((CONTACT_FIELDS as readonly string[]).includes(name)) return d[name as (typeof CONTACT_FIELDS)[number]];
  if (name === 'brandColor') return d.brand?.colour;
  if ((SOCIAL as readonly string[]).includes(name)) return d.brand?.social[name as (typeof SOCIAL)[number]];
  if (name === 'documentStyle') return d.brand?.letterhead.style;
  if (name === 'signerName') return d.brand?.letterhead.signerName;
  return d.images?.[name as SignImageKind]?.sha256;
}

/** A digest of what MTB3A has under each of these names now ('' = nothing), to see later whether somebody filled it in. */
export async function hereNow(c: Pick<SaveContext, 'store' | 'organizationId'>, names: readonly string[]): Promise<Record<string, string>> {
  const { store, organizationId } = c;
  const [organization, identity, issuer, contacts, letterhead, setup, brand, billing] = await Promise.all([
    store.organizations.getById(organizationId), store.taxIdentities.get(organizationId), store.issuing.getIssuer(organizationId),
    store.issuing.getHeldContacts(organizationId), store.issuing.getHeldLetterhead(organizationId), store.issuing.getSetup(organizationId), store.businessBrand.get(organizationId), store.billingDetails.get(organizationId),
  ]);
  const held = (issuer ?? contacts) as unknown as Record<string, string | null>;
  const print = (issuer ?? letterhead) as unknown as Record<string, string | null>;
  const legalValues = (identity ?? {}) as unknown as Record<string, string | null>;
  const valueOf = (name: string): string | null | undefined => {
    // The postal code goes with its address: another address here ends the wait for either.
    if (name === 'address' || name === 'postalCode') {
      const columns = [organization?.addressLine1, organization?.city, organization?.postalCode, organization?.addressCountry];
      return columns.some(Boolean) ? JSON.stringify(columns) : null;
    }
    if (name === 'country') return billing?.confirmedAt ? billing.country : null;
    if ((LEGAL_FIELDS as readonly string[]).includes(name)) return legalValues[name];
    if ((CONTACT_FIELDS as readonly string[]).includes(name)) return held[name];
    if (name === 'brandColor') return brand?.brandColor;
    if ((SOCIAL as readonly string[]).includes(name)) return brand?.socialLinks[name as (typeof SOCIAL)[number]];
    // The default a new invoicing record starts with is nobody's choice.
    if (name === 'documentStyle') return print.documentStyle === DEFAULT_DOCUMENT_STYLE && !setup?.defaultsSavedAt ? null : print.documentStyle;
    if (name === 'signerName') return print.signerName;
    return setup?.[SIGN_IMAGE_SLOT[name as SignImageKind]];
  };
  return Object.fromEntries(names.map((name) => [name, digest(valueOf(name))]));
}

/** `again`: Team changed while it was read. */
type Stop = 'over' | 'again';
/** `refused`: the names of what Team has, MTB3A has not, and MTB3A's checks refuse. */
interface StepResult { fields: string[]; refused?: string[]; stop?: Stop }
type Step = (details: TeamBusinessDetails, c: SaveContext) => Promise<StepResult>;

const NOTHING: StepResult = { fields: [] };
const changedMeanwhile = () => new Error('the business was changed while its details were being saved');

/**
 * What to write in one field, or undefined to leave it. MTB3A's value always stays, and so does a field somebody
 * emptied. Only a value that came from Team, while nobody has changed the business since, follows a newer one there.
 */
function valueFor(c: SaveContext, field: string, current: string | null, incoming: string | null, emptied = false): string | null | undefined {
  const ours = c.progress.fields.includes(field);
  if (c.outstanding.has(field) || (ours && c.progress.identityVersion !== null)) return incoming === current ? undefined : incoming;
  if (ours || emptied || current) return undefined;
  return incoming ?? undefined;
}

const issuerInput = (issuer: IssuerDetailsRecord): IssuerDetailsInput => {
  const input: Record<string, unknown> = { ...issuer };
  for (const key of ['organizationId', 'version', 'createdAt', 'updatedAt', 'documentTypeSwitches']) delete input[key];
  return input as unknown as IssuerDetailsInput;
};

/** The invoicing details exist: what Team has goes only where they are blank. */
async function saveOnIssuer(c: SaveContext, issuer: IssuerDetailsRecord, patch: Partial<IssuerDetailsInput>): Promise<StepResult> {
  const fields = Object.keys(patch);
  if (fields.length === 0) return NOTHING;
  const at = c.now();
  const saved = await c.store.issuing.putIssuer(c.organizationId, { ...issuerInput(issuer), ...patch }, issuer.version, at);
  if (saved.kind !== 'updated') throw changedMeanwhile();
  await c.store.businessBrand.changed(c.organizationId, at);
  return { fields };
}

const address: Step = async ({ address: sent }, c) => {
  const { line1, city, postalCode, country } = OrganizationAddressSchema.shape;
  if (!sent) return NOTHING;
  const organization = (await c.store.organizations.getById(c.organizationId))!;
  const typed = (value: string | null) => Boolean(value?.trim());
  const refused: string[] = [];
  const ours = c.progress.fields.includes('address');
  // Somebody typed or changed the address here: theirs stands, and nothing of Team's is waited for.
  const oursOrNone = (ours && c.progress.identityVersion !== null) || !(organization.addressLine1 || organization.city);
  const postalRefused = typed(sent.postalCode) && !postalCode.safeParse(sent.postalCode).success;
  if ((oursOrNone || c.outstanding.has('postalCode')) && postalRefused) refused.push('postalCode');
  if (!line1.safeParse(sent.line1).success || !city.safeParse(sent.city).success) {
    if ((oursOrNone || c.outstanding.has('address')) && (typed(sent.line1) || typed(sent.city))) refused.push('address');
    return { fields: [], refused };
  }
  const next = {
    addressLine1: sent.line1,
    city: sent.city,
    // A refused new one doesn't wipe the one saved before it.
    postalCode: postalRefused ? (ours ? organization.postalCode : null) : sent.postalCode,
    // Not chosen stays not known: never a default.
    addressCountry: sent.country && country.safeParse(sent.country).success && isCountryCode(sent.country) ? sent.country : null,
  };
  const keys = ['addressLine1', 'city', 'postalCode', 'addressCountry'] as const;
  const flat = (columns: { [K in (typeof keys)[number]]?: string | null }) => (keys.some((k) => columns[k]) ? JSON.stringify(keys.map((k) => columns[k] ?? null)) : null);
  if (valueFor(c, 'address', flat(organization), flat(next)) === undefined) {
    // The postal code refused before, corrected in Team: written beside the address that is here, if it is still Team's.
    const sameStreet = organization.addressLine1 === sent.line1 && organization.city === sent.city;
    if (!c.outstanding.has('postalCode') || postalRefused || !typed(sent.postalCode) || !sameStreet) return { fields: [], refused };
    const { addressLine1, city: town, addressCountry } = organization;
    await c.store.issuing.reconcileIdentity(c.organizationId, { identity: null, address: { addressLine1, city: town, postalCode: sent.postalCode, addressCountry }, copy: {} }, c.now());
    return { fields: ['address'], refused };
  }
  // `copy: {}`: what documents print is left alone.
  await c.store.issuing.reconcileIdentity(c.organizationId, { identity: null, address: next, copy: {} }, c.now());
  return { fields: ['address'], refused };
};

/** BAR-382: the country the owner chose for the business's own address, confirmed by them there. Never worked out from anything else. */
const country: Step = async (details, c) => {
  const chosen = details.address?.country ?? null;
  if (!chosen) return NOTHING;
  const [organization, current, identity, issuer] = await Promise.all([c.store.organizations.getById(c.organizationId), c.store.billingDetails.get(c.organizationId), c.store.taxIdentities.get(c.organizationId), c.store.issuing.getIssuer(c.organizationId)]);
  // Once invoicing is set up, the country decides what the next document is.
  if (issuer || valueFor(c, 'country', current?.confirmedAt ? current.country : null, chosen) === undefined) return NOTHING;
  let billing;
  try {
    assertCountryUsable(chosen, c.live);
    const legalName = identity?.legalName ?? details.legalName;
    billing = billingWithCountry(chosen, { current, legalName: legalName && legalName.length <= 200 ? legalName : organization!.name, address: undefined, organization });
  } catch (error) {
    if (error instanceof ApiError) return NOTHING;
    throw error;
  }
  const saved = await c.store.billingDetails.save({ organizationId: c.organizationId, details: billing, expectedVersion: current?.version ?? 0, userId: c.ownerUserId, at: c.now() });
  if (saved.kind === 'stale') throw changedMeanwhile();
  return saved.kind === 'saved' ? { fields: ['country'] } : NOTHING;
};

/** The type first: it decides which numbers fit. */
const LEGAL_FIELDS = ['businessType', 'legalName', 'tradeName', 'companyNumber', 'vatFileNumber', 'withholdingFileNumber'] as const;

const legal: Step = async (details, c) => {
  const [current, issuer, rules] = await Promise.all([c.store.taxIdentities.get(c.organizationId), c.store.issuing.getIssuer(c.organizationId), rulesOf(c.store, c.organizationId)]);
  let values: TaxIdentityCurrent = current ?? EMPTY_TAX_IDENTITY;
  const at = c.now();
  const fieldChanges: FieldChanges = { ...(current?.fieldChanges ?? {}) };
  const fields: string[] = [];
  const refused: string[] = [];
  for (const field of LEGAL_FIELDS) {
    const value = valueFor(c, field, values[field], details[field], field !== 'tradeName' && current?.fieldChanges[field] !== undefined);
    if (value === undefined) continue;
    // Printed on documents once invoicing is set up: not written, and Team keeps it.
    if (issuer && (field === 'legalName' || field === 'businessType')) {
      if (value !== null) refused.push(field);
      continue;
    }
    const refuse = () => { if (value !== null) refused.push(field); };
    if (field === 'businessType' && value !== null && !(BUSINESS_TYPES as readonly string[]).includes(value)) {
      refuse();
      continue;
    }
    try {
      const plan = planTaxIdentityWrite(values, { [field]: value }, { digest: () => '', issuerExists: false, registrationNumbers: rules.taxIdentity.registrationNumbers });
      if (plan.changed.length === 0 && !plan.tradeNameChanged) {
        if (!plan.values[field]) refuse();
        continue;
      }
      const printed = issuer && printedNumberOf(plan.values, null);
      if (printed && printed.value !== issuer.vatId) {
        refuse();
        continue;
      }
      values = { ...plan.values, idNumberDigest: values.idNumberDigest };
      for (const f of plan.changed) fieldChanges[f] = { at: at.toISOString(), by: 'OWNER' };
      fields.push(field);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      refuse();
    }
  }
  if (fields.length === 0) return { fields, refused };
  const { legalName, tradeName, businessType, incomeTaxTrack, activity, companyNumber, withholdingFileNumber, vatFileNumber } = values;
  const saved = await c.store.taxIdentities.put(c.organizationId, { legalName, tradeName, businessType, incomeTaxTrack, activity, companyNumber, withholdingFileNumber, vatFileNumber, fieldChanges, answered: null }, current?.version ?? null, at, {});
  if (saved.kind !== 'created' && saved.kind !== 'updated') throw changedMeanwhile();
  return { fields, refused };
};

const contacts: Step = async (details, c) => {
  const issuer = await c.store.issuing.getIssuer(c.organizationId);
  const held = issuer ?? (await c.store.issuing.getHeldContacts(c.organizationId));
  const patch: ContactsPatch = {};
  const refused: string[] = [];
  for (const field of CONTACT_FIELDS) {
    const value = valueFor(c, field, held[field], details[field]);
    if (value === undefined || (issuer && value === null)) continue;
    // With invoicing set up only blanks are filled: a newer one over what is printed stays in Team.
    if (issuer && held[field]) {
      refused.push(field);
      continue;
    }
    if (IssuerDetailsRequestSchema.shape[field].safeParse(value).success) patch[field] = value;
    else if (value !== null) refused.push(field);
  }
  if (issuer) return { ...(await saveOnIssuer(c, issuer, patch as Partial<IssuerDetailsInput>)), refused };
  if (Object.keys(patch).length === 0) return { fields: [], refused };
  const saved = await c.store.issuing.holdContacts(c.organizationId, patch, c.now());
  if (saved.kind !== 'held') throw changedMeanwhile();
  return { fields: saved.changed, refused };
};

const SOCIAL = ['linkedin', 'instagram', 'facebook', 'x'] as const;

const brand: Step = async ({ brand: sent }, c) => {
  if (!sent) return NOTHING;
  const [stored, issuer] = await Promise.all([c.store.businessBrand.get(c.organizationId), c.store.issuing.getIssuer(c.organizationId)]);
  const current = stored ?? defaultBusinessBrand(c.organizationId, issuer?.defaultLanguage ?? null);
  const patch: UpdateBusinessBrandRequest = {};
  const fields: string[] = [];
  const refused: string[] = [];
  const offer = (field: string, now: string | null, incoming: string | null, as: (value: string | null) => UpdateBusinessBrandRequest) => {
    const value = valueFor(c, field, now, incoming);
    if (value === undefined) return;
    if (!UpdateBusinessBrandRequestSchema.safeParse(as(value)).success) {
      if (value !== null) refused.push(field);
      return;
    }
    const { socialLinks, ...rest } = as(value);
    Object.assign(patch, rest, socialLinks ? { socialLinks: { ...patch.socialLinks, ...socialLinks } } : {});
    fields.push(field);
  };
  offer('brandColor', current.brandColor, sent.colour, (brandColor) => ({ brandColor }));
  for (const link of SOCIAL) offer(link, current.socialLinks[link], sent.social[link], (value) => ({ socialLinks: { [link]: value } }));
  if (fields.length === 0) return { fields, refused };
  const saved = await c.store.businessBrand.save({ brand: applyBrandPatch(current, patch).brand, expectedVersion: current.version, at: c.now(), audit: [] });
  if (saved.kind !== 'saved') throw changedMeanwhile();
  return { fields, refused };
};

/** Held until the invoicing details exist, as the contacts are (MUT-2791). */
const letterhead: Step = async ({ brand: sent }, c) => {
  if (!sent) return NOTHING;
  const documentStyle = (DOCUMENT_STYLES as readonly (string | null)[]).includes(sent.letterhead.style) ? sent.letterhead.style : null;
  const signerName = sent.letterhead.signerName && sent.letterhead.signerName.length <= SIGNER_NAME_MAX_LENGTH ? sent.letterhead.signerName : null;
  const issuer = await c.store.issuing.getIssuer(c.organizationId);
  const setup = issuer ? await c.store.issuing.getSetup(c.organizationId) : null;
  const refused: string[] = [];
  const ownStyle = issuer !== null && (issuer.documentStyle !== DEFAULT_DOCUMENT_STYLE || Boolean(setup?.defaultsSavedAt));
  if (sent.letterhead.style && !documentStyle && !ownStyle) refused.push('documentStyle');
  if (sent.letterhead.signerName && !signerName && !issuer?.signerName) refused.push('signerName');
  if (issuer) {
    const taken = (field: string) => c.progress.fields.includes(field);
    const saved = await saveOnIssuer(c, issuer, {
      ...(documentStyle && documentStyle !== issuer.documentStyle && issuer.documentStyle === DEFAULT_DOCUMENT_STYLE && !setup?.defaultsSavedAt && !taken('documentStyle') ? { documentStyle } : {}),
      ...(signerName && !issuer.signerName && !taken('signerName') ? { signerName } : {}),
    });
    return { ...saved, refused };
  }
  // Nobody but this writes what is held, so a newer one in Team replaces it whole.
  const held = await c.store.issuing.getHeldLetterhead(c.organizationId);
  const fields = [...(held.documentStyle !== documentStyle ? ['documentStyle'] : []), ...(held.signerName !== signerName ? ['signerName'] : [])];
  if (fields.length === 0) return { fields, refused };
  if ((await c.store.issuing.holdLetterhead(c.organizationId, { documentStyle, signerName })) !== 'held') throw changedMeanwhile();
  return { fields, refused };
};

/** A picture MTB3A has of its own stays, and Team's is not read. */
const image = (kind: SignImageKind): Step => async ({ images }, c) => {
  if (!images) return NOTHING;
  const { store, organizationId } = c;
  const id = (await store.issuing.getSetup(organizationId))?.[SIGN_IMAGE_SLOT[kind]] ?? null;
  const current = id && c.progress.fields.includes(kind) ? ((await store.issuing.getSignImage(organizationId, kind, id))?.sha256 ?? null) : id;
  const sha256 = valueFor(c, kind, current, images[kind]?.sha256 ?? null);
  if (sha256 === undefined) return NOTHING;
  if (sha256 === null) {
    await removeSignImage(store, { organizationId, kind, at: c.now() });
    return { fields: [kind] };
  }
  const bytes = await c.readImage(kind, sha256);
  if (!bytes) return { fields: [], stop: 'again' };
  if (c.over()) return { fields: [], stop: 'over' };
  // Somebody may have put their own there while Team's was being read.
  if (((await store.issuing.getSetup(organizationId))?.[SIGN_IMAGE_SLOT[kind]] ?? null) !== id) return NOTHING;
  try {
    await saveSignImage(store, { organizationId, kind, bytes, at: c.now(), prints: c.prints });
  } catch (error) {
    if (error instanceof ApiError) return { fields: [], refused: [kind] };
    throw error;
  }
  return { fields: [kind] };
};

/** The country before the legal details: it decides whether registration numbers are kept. */
const STEPS: readonly Step[] = [address, country, legal, contacts, brand, letterhead, image('signature'), image('stamp')];

export async function saveTeamDetails(details: TeamBusinessDetails, c: SaveContext): Promise<{ refused: string[] } | Stop> {
  const { store, organizationId, progress } = c;
  const version = () => store.partnerEvents.businessIdentityVersion(organizationId);
  const refused: string[] = [];
  const written = new Set<string>();
  for (const step of STEPS) {
    if (c.over()) return 'over';
    if (progress.identityVersion !== null && (await version()) !== progress.identityVersion) progress.identityVersion = null;
    const touched = progress.fields.length > 0 && progress.identityVersion === null;
    const result = await step(details, c);
    const { fields, stop } = result;
    refused.push(...(result.refused ?? []));
    if (fields.length > 0) {
      progress.fields = [...new Set([...progress.fields, ...fields])];
      progress.identityVersion = touched ? null : await version();
      const here = await hereNow(c, fields);
      for (const name of fields) {
        written.add(name);
        progress.supplied[name] = { here: here[name]!, team: digest(teamValue(details, name)) };
      }
      await c.note();
      await store.audit.append({ organizationId, actorType: 'USER', actorId: c.ownerUserId, action: 'organization.details_from_team', entityType: 'organization', entityId: organizationId, metadata: { fields }, requestId: c.requestId });
    }
    if (stop) return stop;
  }
  // Team changed a value it gave before, nobody changed it here, and it wasn't written (it is printed by now, or the
  // business was changed elsewhere): Team keeps it.
  const kept = Object.keys(progress.supplied).filter((name) => !written.has(name));
  const here = await hereNow(c, kept);
  for (const name of kept) {
    const was = progress.supplied[name]!;
    const sent = teamValue(details, name);
    if (sent && digest(sent) !== was.team && here[name] === was.here) refused.push(name);
  }
  return { refused: [...new Set(refused)] };
}
