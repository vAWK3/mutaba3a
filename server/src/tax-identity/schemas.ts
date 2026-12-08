import { z } from '@hono/zod-openapi';
import { BusinessTypeSchema, IncomeTaxTrackSchema } from '../schemas.js';
import { REGISTRATION_FIELDS } from './business-type.js';

/** MUT-1406 (ADR-474): the tax identity routes' bodies and answers. */
const nullableText = z.string().max(400).nullable().optional();

export const UpdateTaxIdentityRequestSchema = z
  .object({
    legalName: nullableText.openapi({ description: 'The registered name (at most 200 characters after trimming). Can’t be cleared once invoicing is set up.' }),
    tradeName: nullableText.openapi({ description: 'The name customers know (at most 200 characters).' }),
    businessType: BusinessTypeSchema.nullable().optional(),
    incomeTaxTrack: IncomeTaxTrackSchema.nullable().optional().openapi({ description: 'A company’s is COMPANY (set for it); a nonprofit has none; others REGULAR or SMALL_BUSINESS.' }),
    companyNumber: nullableText.openapi({ description: 'ח.פ. (a company’s, nonprofit’s or partnership’s number): 9 digits with the check digit; shorter is left-padded, dashes ignored.' }),
    idNumber: nullableText.openapi({ description: 'ת.ז.: 9 digits with the check digit. Sealed at rest; answered back only as its last 4.' }),
    withholdingFileNumber: nullableText.openapi({ description: 'תיק ניכויים: 9 digits. One that doesn’t start with 9 saves with the warning WITHHOLDING_FILE_UNUSUAL.' }),
    vatFileNumber: nullableText.openapi({ description: 'The VAT file number, when it differs from the company or ID number: 9 digits with the check digit.' }),
  })
  .strict()
  .openapi('UpdateTaxIdentityRequest');

/** The small-business income-tax track (Israel: בעל עסק זעיר) today: the yearly turnover cap and the share of it taxed. */
export const SmallBusinessFiguresSchema = z
  .object({
    capMinor: z.number().int().openapi({ description: 'The yearly turnover cap in minor units (agorot), e.g. 12283300 = ₪122,833 (2026).' }),
    currency: z.string().openapi({ description: 'ISO 4217 of the cap.' }),
    taxableShare: z.number().min(0).max(1).openapi({ description: 'The share of turnover that is taxed, 0..1 (0.7 = 70%).' }),
  })
  .openapi('SmallBusinessFigures');

const FieldChangeSchema = z.object({ at: z.string().datetime(), by: z.enum(['OWNER', 'ACCOUNTANT']) });
export const RegistrationFieldSchema = z.enum(REGISTRATION_FIELDS).openapi('TaxIdentityField');

export const TaxIdentitySchema = z
  .object({
    legalName: z.string().nullable(),
    tradeName: z.string().nullable(),
    businessType: BusinessTypeSchema.nullable(),
    incomeTaxTrack: IncomeTaxTrackSchema.nullable(),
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
    /** MUT-1406 follow-up: the small-business track's figures today (il.incomeTax.smallBusiness); null where the country has none. */
    smallBusiness: SmallBusinessFiguresSchema.nullable(),
  })
  .openapi('TaxIdentity');

export const TaxIdentityIdNumberSchema = z.object({ idNumber: z.string().nullable().openapi({ description: 'The full ID number, or null when none is kept.' }) }).openapi('TaxIdentityIdNumber');

export const TaxIdentityBackfillSummarySchema = z
  .object({
    sealed: z.number().int().openapi({ description: 'Rows whose issuer number was sealed as the ID number this run.' }),
    skipped: z.number().int().openapi({ description: 'Rows left as they were (the number is not a valid ID, or the row changed meanwhile).' }),
  })
  .openapi('TaxIdentityBackfillSummary');
