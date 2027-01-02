import { z } from '@hono/zod-openapi';
import { CUSTOM_KIND_PATTERN } from '../../business-papers/custom-types.js';
import { PAPER_KIND_IDS } from '../../business-papers/papers.js';
import { SIGN_IMAGE_KINDS } from '../../issuing/types.js';
import { BusinessTypeSchema, ErrorEnvelopeSchema } from '../../schemas.js';
import { INTEGRATION_PROVIDERS } from '../partner-apps.js';
import { CONFIRM_GROUPS, CONFIRM_METHODS, CONFIRM_WINDOW_SECONDS } from './confirm.js';
import { SETUP_PAGE_PROVIDER } from './rights.js';

/**
 * MUT-2505 / MUT-2506: the contract of `/partner/v1/{provider}/profiles/{profileId}/setup…`. A change answers field
 * names and a version, never a value; a field left out of a read is one this caller may not see, `null` is not filled in.
 */
export const SetupProviderSchema = z
  .enum([SETUP_PAGE_PROVIDER, ...INTEGRATION_PROVIDERS])
  .openapi('SetupProvider', { description: 'Who is asking on a setup route: `SETUP` (the business setup page on brmajiyat.com, which reaches nothing else) or a connected app.' });

export const SetupParamsSchema = z.object({
  provider: SetupProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }),
  profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' }, description: 'The MTB3A business. It is the Team service’s `orgId` for the same business.' }),
});
const id = (name: string) => z.string().uuid().openapi({ param: { name, in: 'path' } });
export const SetupEmployeeParamsSchema = SetupParamsSchema.extend({ employeeId: id('employeeId') });
export const SetupGrantParamsSchema = SetupParamsSchema.extend({ grantId: id('grantId') });
export const SetupImageParamsSchema = SetupParamsSchema.extend({ slot: z.enum(['logo', 'signature', 'stamp']).openapi({ param: { name: 'slot', in: 'path' } }) });
export const SetupSignImageParamsSchema = SetupParamsSchema.extend({ slot: z.enum(SIGN_IMAGE_KINDS).openapi({ param: { name: 'slot', in: 'path' } }) });
export const SetupPaperParamsSchema = SetupParamsSchema.extend({
  kind: z.union([z.enum(PAPER_KIND_IDS), z.string().regex(CUSTOM_KIND_PATTERN)]).openapi({ type: 'string', param: { name: 'kind', in: 'path' }, description: 'A `kind` of the papers read.' }),
});
export const SetupEditorParamsSchema = SetupParamsSchema.extend({ uid: z.string().min(1).max(128).openapi({ param: { name: 'uid', in: 'path' }, description: 'The person’s Barmajiyat Identity uid (`sub`).' }) });

const idempotencyKey = z.string().min(8).max(128).openapi({ description: 'One per press. The same key with the same request answers as the first time; a 401 or a 409 does not hold the key.' });
const ifMatch = z.string().min(1).max(200).openapi({ description: 'The `version` of this group as you read it. A stale one is 409 with the values as they are now.' });
export const SetupKeyHeaderSchema = z.object({ 'idempotency-key': idempotencyKey });
export const SetupChangeHeaderSchema = z.object({ 'idempotency-key': idempotencyKey, 'if-match': ifMatch });

export const SetupVersionSchema = z.string().openapi({ description: 'Opaque. It changes when the group’s values change.' });
export const SetupRightsSchema = z
  .object({
    business: z.object({
      read: z.boolean(),
      edit: z.boolean(),
      editNames: z.boolean().openapi({ description: 'Change the names per language and the logo. With `edit` false (a Team Admin who is no owner in MTB3A, on the setup page) those alone: PATCH …/business/name takes `names` only. Since 1.711.0-mut2891.' }),
      taxNumbers: z.boolean().openapi({ description: 'Company, VAT file and withholding file numbers.' }),
      papers: z.boolean(),
      ownerId: z.boolean().openapi({ description: 'The owner’s own ID number: the main owner alone.' }),
    }),
    people: z.object({ read: z.boolean(), edit: z.boolean(), revealIdNumber: z.boolean() }),
    money: z.object({ read: z.boolean(), edit: z.boolean(), bankDetails: z.enum(['full', 'last4', 'none']), signatureAndStamp: z.boolean() }),
  })
  .openapi('SetupRights');

export const SetupRightsAnswerSchema = SetupRightsSchema.extend({
  profileId: z.string().uuid(),
  confirm: z
    .object({
      windowSeconds: z.number().int().openapi({ example: CONFIRM_WINDOW_SECONDS }),
      methods: z.array(z.enum(CONFIRM_METHODS)).openapi({ description: 'What confirms: a Barmajiyat passkey or an emailed code. A password, Google, Apple or an authenticator app does not.' }),
      groups: z.array(z.enum(CONFIRM_GROUPS)),
    })
    .openapi({ description: 'The changes (and the full employee ID read) that need a confirmation this recent.' }),
}).openapi('SetupRightsAnswer');

// ---- People --------------------------------------------------------------------------------------------------------

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const personName = z.string().trim().min(1).max(80);
export const SetupEmployeeSchema = z
  .object({
    id: z.string().uuid(),
    firstName: z.string(),
    lastName: z.string(),
    idNumberLast4: z.string().nullable(),
    startOn: isoDay,
    endOn: isoDay.nullable(),
    status: z.enum(['ACTIVE', 'ENDED']),
    version: SetupVersionSchema,
  })
  .openapi('SetupEmployee');
export const SetupEmployeeListSchema = z
  .object({ items: z.array(SetupEmployeeSchema), nextCursor: z.string().nullable(), rights: SetupRightsSchema.shape.people, mayRevealIdNumber: z.boolean() })
  .openapi('SetupEmployeeList');
export const SetupEmployeeListQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), cursor: z.string().uuid().optional() });
export const SetupAddEmployeeSchema = z.object({ firstName: personName, lastName: personName, startOn: isoDay, endOn: isoDay.nullable().optional() }).strict().openapi('SetupAddEmployee');
export const SetupChangeEmployeeSchema = z
  .object({ firstName: personName.optional(), lastName: personName.optional(), startOn: isoDay.optional(), endOn: isoDay.nullable().optional().openapi({ description: 'A day ends the employment; null reopens it.' }) })
  .strict()
  .openapi('SetupChangeEmployee');
export const SetupIdNumberSchema = z.object({ idNumber: z.string().nullable() }).openapi('SetupEmployeeIdNumber');

// ---- Business ------------------------------------------------------------------------------------------------------

const image = z.object({ sha256: z.string(), contentType: z.enum(['image/png', 'image/jpeg']) }).openapi('SetupImage', { description: 'Fetch the bytes from `…/setup/images/{slot}`; compare `sha256` first.' });
const optionalText = z.string().nullable();
export const SetupSocialSchema = z.object({ linkedin: optionalText, instagram: optionalText, facebook: optionalText, x: optionalText }).openapi('SetupSocialLinks');
export const SetupNamesSchema = z.object({ ar: optionalText, en: optionalText, he: optionalText }).openapi('SetupNames', { description: 'The name per language, where the business has one.' });

export const SetupBusinessSchema = z
  .object({
    name: z.string(),
    names: SetupNamesSchema,
    nameManagedInMalafat: z.boolean().optional().openapi({ description: 'A Malafat firm: its main `name` is changed in Malafat, so show it read-only. The names per language, colour and links still change here. Left out otherwise (BAR-364).' }),
    colour: optionalText.openapi({ description: '`#rrggbb`' }),
    social: SetupSocialSchema,
    legalName: optionalText,
    tradeName: optionalText,
    businessType: BusinessTypeSchema.nullable(),
    companyNumber: optionalText.optional(),
    vatFileNumber: optionalText.optional(),
    withholdingFileNumber: optionalText.optional(),
    address: z.object({ line1: z.string(), city: z.string(), postalCode: optionalText, country: optionalText }).nullable(),
    phone: optionalText,
    email: optionalText,
    website: optionalText,
    logo: image.nullable(),
    ownerId: z.object({ last4: optionalText }).optional().openapi({ description: 'Only for the main owner. Never the number.' }),
    papers: z.array(z.object({ id: z.string(), name: z.string(), validUntil: isoDay.nullable() })).optional().openapi({ description: 'What is kept, in the person’s language. `…/setup/papers` has every kind, and changes them (MUT-2790).' }),
    rights: SetupRightsSchema.shape.business,
    versions: z.object({ name: SetupVersionSchema, legal: SetupVersionSchema, address: SetupVersionSchema, contact: SetupVersionSchema, logo: SetupVersionSchema, ownerId: SetupVersionSchema.optional() }),
  })
  .openapi('SetupBusiness');

const filled = (max: number) => z.string().trim().min(1).max(max);
const maybe = (max: number) => z.string().trim().max(max).nullable().optional();
export const SetupChangeNameSchema = z
  .object({
    name: filled(200).optional(),
    names: z.object({ ar: maybe(200), en: maybe(200), he: maybe(200) }).strict().optional(),
    colour: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable().optional(),
    social: z.object({ linkedin: maybe(500), instagram: maybe(500), facebook: maybe(500), x: maybe(500) }).strict().optional().openapi({ description: 'https links; null or empty clears one.' }),
  })
  .strict()
  .openapi('SetupChangeName');
export const SetupChangeLegalSchema = z
  .object({ legalName: maybe(200), tradeName: maybe(200), businessType: BusinessTypeSchema.nullable().optional(), companyNumber: maybe(40), vatFileNumber: maybe(40), withholdingFileNumber: maybe(40) })
  .strict()
  .openapi('SetupChangeLegal');
export const SetupChangeAddressSchema = z.object({ line1: filled(200), city: filled(100), postalCode: maybe(20) }).strict().openapi('SetupChangeAddress');
export const SetupChangeContactSchema = z.object({ phone: maybe(40), email: maybe(254), website: maybe(300) }).strict().openapi('SetupChangeContact');
export const SetupChangeOwnerIdSchema = z.object({ idNumber: z.string().trim().max(20).nullable() }).strict().openapi('SetupChangeOwnerId');

// ---- Money ---------------------------------------------------------------------------------------------------------

const bankAccount = z
  .object({
    id: z.string().uuid(),
    bankCode: optionalText,
    bankName: optionalText,
    accountLast4: z.string(),
    accountNumber: optionalText.optional().openapi({ description: 'Only with `bankDetails: full`, and only for the printed account.' }),
    branch: optionalText.optional().openapi({ description: 'Only with `bankDetails: full`.' }),
    holder: optionalText.optional().openapi({ description: 'Only with `bankDetails: full`.' }),
  })
  .openapi('SetupBankAccount');
export const SetupAccountantSchema = z
  .object({ id: z.string().uuid(), name: optionalText, email: z.string(), status: z.enum(['pending', 'expired', 'active', 'left', 'declined']), canWrite: z.boolean().optional() })
  .openapi('SetupAccountant');
export const SetupMoneySchema = z
  .object({
    bankAccount: bankAccount.nullable().openapi({ description: 'The account printed on invoices. Left null with `bankDetails: none`.' }),
    otherBankAccounts: z.array(bankAccount),
    paymentTermsDays: z.number().int().nullable(),
    pricesIncludeVat: z.boolean().nullable(),
    footer: optionalText,
    invoicingReady: z.boolean(),
    taxAuthorityConnected: z.boolean().optional(),
    signature: image.nullable().optional().openapi({ description: 'The owners’ alone.' }),
    stamp: image.nullable().optional().openapi({ description: 'The owners’ alone.' }),
    accountants: z.array(SetupAccountantSchema).optional().openapi({ description: 'For people who may change Money, and connected apps.' }),
    rights: SetupRightsSchema.shape.money,
    versions: z.object({ bank: SetupVersionSchema, terms: SetupVersionSchema, accountants: SetupVersionSchema, signature: SetupVersionSchema.optional(), stamp: SetupVersionSchema.optional() }),
  })
  .openapi('SetupMoney');

export const SetupChangeBankSchema = z
  .object({ holder: maybe(200), bankCode: maybe(8), bankName: maybe(200), branch: maybe(16), accountNumber: filled(64) })
  .strict()
  .openapi('SetupChangeBank', { description: 'The account to print on invoices. Another number is another account: the earlier one stays, no longer printed.' });
export const SetupChangeTermsSchema = z
  .object({ paymentTermsDays: z.number().int().min(0).max(365).nullable().optional(), pricesIncludeVat: z.boolean().optional(), footer: maybe(300) })
  .strict()
  .openapi('SetupChangeTerms');
export const SetupAddAccountantSchema = z.object({ email: z.string().trim().max(254).email(), canWrite: z.boolean().optional(), locale: z.enum(['ar', 'he', 'en']).optional() }).strict().openapi('SetupAddAccountant');
export const SetupAccountantAccessSchema = z.object({ canWrite: z.boolean() }).strict().openapi('SetupAccountantAccess');

// ---- Papers (MUT-2790) ----------------------------------------------------------------------------------------------

/** A day that exists: the store keeps dates, not text. */
const realDay = isoDay.refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), 'Not a day');
const SetupPaperFileSchema = z
  .object({
    id: z.string().uuid(),
    issuedOn: isoDay.nullable(),
    expiresOn: isoDay.nullable(),
    savedAt: z.string().datetime(),
    file: z.object({ name: z.string(), mimeType: z.string(), sizeBytes: z.number().int(), ready: z.boolean().openapi({ description: 'Scanned and clean: it can be opened.' }) }).nullable(),
  })
  .openapi('SetupPaperFile');
export const SetupPaperSchema = z
  .object({
    kind: z.string(),
    labels: z.object({ he: z.string(), ar: z.string(), en: z.string() }),
    expires: z.enum(['typical', 'never']).openapi({ description: 'typical: it usually carries an expiry, so ask for the date.' }),
    state: z.enum(['ok', 'expiring', 'expired', 'missing']).openapi({ description: 'expiring: within 30 days of its expiry; expired: from the day after it; missing: no file.' }),
    paper: SetupPaperFileSchema.nullable(),
    version: SetupVersionSchema,
  })
  .openapi('SetupPaper');
export const SetupPapersSchema = z.object({ items: z.array(SetupPaperSchema), edit: z.boolean().openapi({ description: 'Whether this person may change them through this caller.' }) }).openapi('SetupPapers');
export const SetupPaperUploadSchema = z
  .object({ file: z.any().optional().openapi({ type: 'string', format: 'binary' }), issuedOn: realDay.optional(), expiresOn: realDay.optional() })
  .openapi('SetupPaperUpload', { required: ['file'] });
export const SetupPaperLinkSchema = z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('SetupPaperLink');

// ---- People editors (connected apps) -------------------------------------------------------------------------------

export const SetupEditorListSchema = z.object({ uids: z.array(z.string()) }).openapi('SetupPeopleEditors');

// ---- Changes and refusals ------------------------------------------------------------------------------------------

export const SetupChangedSchema = z.object({ version: SetupVersionSchema, changed: z.array(z.string()) }).openapi('SetupChanged');
export const SetupCreatedSchema = SetupChangedSchema.extend({ id: z.string().uuid() }).openapi('SetupCreated');
export const SetupOwnerIdChangedSchema = SetupChangedSchema.extend({ last4: optionalText }).openapi('SetupOwnerIdChanged');

export const refusal = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
export const readRefusals = {
  401: refusal('SERVICE_UNAUTHORIZED; or UNAUTHENTICATED, details.reason TOKEN_INVALID (none sent, or not verifiable). A read takes any current token, however old the sign-in.'),
  403: refusal('ROLE_NOT_PERMITTED, details { section, need }: this person may not; INSUFFICIENT_SCOPE: this app may not'),
  404: refusal('NOT_FOUND, details.reason NO_RECORD (no such business) or NOT_A_MEMBER (this person has no part in it); plain for a feature that is off, or an app not connected to the business'),
  409: refusal('CONFLICT, details.reason ACCOUNT_NOT_CONNECTED (their MTB3A account has this address but is not connected to Barmajiyat: they sign in to MTB3A with Barmajiyat first) or ACCOUNT_UNAVAILABLE'),
  429: refusal('RATE_LIMITED'),
  503: refusal('PARTNER_SERVICE_NOT_CONFIGURED; SERVICE_UNAVAILABLE: the token or the team could not be checked, try again'),
};
const CONFIRM_TEXT = 'UNAUTHENTICATED, details { reason: CONFIRM_REQUIRED, windowSeconds, methods }: confirm with a passkey or an emailed code and send again with the same Idempotency-Key';
/** A change. `confirm`: it also asks for the confirmation; `conflicts`: its own 409 reasons. */
export function changeRefusals({ confirm = false, conflicts = '' }: { confirm?: boolean; conflicts?: string } = {}) {
  return {
    ...readRefusals,
    401: refusal(`SERVICE_UNAUTHORIZED; or UNAUTHENTICATED TOKEN_INVALID${confirm ? `; or ${CONFIRM_TEXT}` : ''}`),
    402: refusal('SUBSCRIPTION_LAPSED or ACCOUNTANT_PLAN_REQUIRED: the plan does not allow the change'),
    409: refusal(`CONFLICT, details.reason VERSION_MISMATCH with details.current { version, values } (IDs and employee numbers as last 4 only), ACCOUNT_NOT_CONNECTED or ACCOUNT_UNAVAILABLE${conflicts ? `; ${conflicts}` : ''}; OPERATION_IN_PROGRESS for a key still running`),
    422: refusal('VALIDATION_FAILED, details { fields, reasons }; IDEMPOTENCY_KEY_REUSED'),
  };
}
