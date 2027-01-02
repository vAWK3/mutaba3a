import { z } from '@hono/zod-openapi';
import { BusinessTypeSchema, IncomeTaxTrackSchema, ProfileActivitySchema } from '../schemas.js';
import { REGISTRATION_FIELDS } from './business-type.js';

/** MUT-1406 (ADR-474): the tax identity routes' bodies and answers. */
const nullableText = z.string().max(400).nullable().optional();

export const UpdateTaxIdentityRequestSchema = z
  .object({
    legalName: nullableText.openapi({ description: 'The registered name (at most 200 characters after trimming). Can’t be cleared once invoicing is set up.' }),
    tradeName: nullableText.openapi({ description: 'The name customers know (at most 200 characters).' }),
    businessType: BusinessTypeSchema.nullable().optional(),
    incomeTaxTrack: IncomeTaxTrackSchema.nullable().optional().openapi({ description: 'A company’s is COMPANY (set for it); a nonprofit has none; others REGULAR or SMALL_BUSINESS.' }),
    activity: ProfileActivitySchema.optional().openapi({ description: 'MUT-1416: the line of business (Services, Liberal profession). Absent keeps it; it cannot be cleared. Changes no document set.' }),
    companyNumber: nullableText.openapi({ description: 'ח.פ. (a company’s, nonprofit’s or partnership’s number): 9 digits with the check digit; shorter is left-padded, dashes ignored.' }),
    idNumber: nullableText.openapi({ description: 'ת.ז.: 9 digits with the check digit. Sealed at rest; answered back only as its last 4.' }),
    withholdingFileNumber: nullableText.openapi({ description: 'תיק ניכויים: 9 digits. One that doesn’t start with 9 saves with the warning WITHHOLDING_FILE_UNUSUAL.' }),
    vatFileNumber: nullableText.openapi({ description: 'The VAT file number, when it differs from the company or ID number: 9 digits with the check digit.' }),
  })
  .strict()
  .openapi('UpdateTaxIdentityRequest');

const FieldChangeSchema = z.object({ at: z.string().datetime(), by: z.enum(['OWNER', 'ACCOUNTANT']) });
export const RegistrationFieldSchema = z.enum(REGISTRATION_FIELDS).openapi('TaxIdentityField');

export const TaxIdentitySchema = z
  .object({
    legalName: z.string().nullable(),
    tradeName: z.string().nullable(),
    businessType: BusinessTypeSchema.nullable(),
    incomeTaxTrack: IncomeTaxTrackSchema.nullable(),
    activity: ProfileActivitySchema,
    companyNumber: z.string().nullable(),
    /** The ID number's last 4 only; the full number is GET …/tax-identity/id-number (audited). */
    idNumber: z.object({ last4: z.string() }).nullable(),
    withholdingFileNumber: z.string().nullable(),
    vatFileNumber: z.string().nullable(),
    answeredAt: z.string().datetime().nullable(),
    laterAt: z.string().datetime().nullable(),
    /** Per registration field, its last change and who made it (the trade name is not tracked). */
    fieldChanges: z.record(z.string(), FieldChangeSchema).openapi({ description: 'Keyed by TaxIdentityField.' }),
    /** Registration fields the accountant changed since the owner last opened Business details (POST …/seen clears them). */
    changedByAccountant: z.array(RegistrationFieldSchema),
    /** If-Match for PUT. 0 = nothing saved yet: send the PUT without If-Match. */
    version: z.number().int().min(0),
    warnings: z.array(z.enum(['WITHHOLDING_FILE_UNUSUAL'])),
    setInMalafat: z.array(RegistrationFieldSchema).optional().openapi({ description: 'MUT-2913: on a Malafat firm, the fields this owner can’t change here (not its creator). Show them read-only. Absent otherwise.' }),
  })
  .openapi('TaxIdentity');

/** MUT-1410: the identity through the accountant's door (`/v1/clients/{profileId}/tax-identity`). */
export const ClientTaxIdentitySchema = TaxIdentitySchema.extend({
  changedByClient: z.array(RegistrationFieldSchema).openapi({
    description: 'Registration fields the client changed since you last opened this client (POST …/seen clears them), else since you took the client on. The trade name never marks; your own edits never do.',
  }),
}).openapi('ClientTaxIdentity');

export const TaxIdentityIdNumberSchema = z.object({ idNumber: z.string().nullable().openapi({ description: 'The full ID number, or null when none is kept.' }) }).openapi('TaxIdentityIdNumber');

export const TaxIdentityBackfillSummarySchema = z
  .object({
    sealed: z.number().int().openapi({ description: 'Rows whose issuer number was sealed as the ID number this run.' }),
    skipped: z.number().int().openapi({ description: 'Rows left as they were (the number is not a valid ID, or the row changed meanwhile).' }),
  })
  .openapi('TaxIdentityBackfillSummary');

/** MUT-1853 (ADR-541, Q4): the answer of a bookkeeper's reminder to the owners. */
export const TaxDetailsReminderSchema = z
  .object({
    remindedAt: z.string().datetime().openapi({ description: 'When the owners were reminded: now, or the earlier reminder of the last 24 hours (then nothing new was sent).' }),
    sent: z.boolean().openapi({ description: 'true = this call sent the reminder; false = one had gone out in the last 24 hours, nothing sent.' }),
  })
  .openapi('TaxDetailsReminder', { description: 'MUT-1853 (ADR-541). Since 1.419.0-mut1853.' });
