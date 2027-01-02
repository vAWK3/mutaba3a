import { z } from '@hono/zod-openapi';
import { BusinessTypeSchema, IssuerDetailsRequestSchema } from '../schemas.js';
import { ACCENT_KEYS, DOCUMENT_STYLES, INK_COLOURS } from '../issuing/types.js';
import { BrandPageLayoutInputSchema } from './page-layout.js';
import { ESSENTIAL_ITEMS, RECOMMENDED_ITEMS } from './read.js';

/** MUT-1883 (ADR-542): the business profile as one record, its brand update, and the partner door's `brand` block. */
const SINCE = ' MUT-1883 (ADR-542). Since 1.457.0-mut1883.';

export const BrandLocaleSchema = z.enum(['ar', 'he', 'en']);
const HEX_COLOUR = /^#[0-9a-fA-F]{6}$/;
export const DISCLAIMER_MAX = 5000;

const httpsUrl = z
  .string()
  .trim()
  .max(500)
  .url()
  .refine((v) => v.startsWith('https://'), { message: 'An https link' });

export const BrandSocialLinksSchema = z
  .object({ linkedin: z.string().nullable(), instagram: z.string().nullable(), facebook: z.string().nullable(), x: z.string().nullable() })
  .openapi('BrandSocialLinks', { description: `https links, or null.${SINCE}` });

export const BrandPageLayoutSchema = z
  .object({
    pageSize: z.enum(['A4', 'LETTER']),
    marginTop: z.number().openapi({ description: 'cm' }),
    marginBottom: z.number().openapi({ description: 'cm' }),
    marginLeft: z.number().openapi({ description: 'cm' }),
    marginRight: z.number().openapi({ description: 'cm' }),
    bodyFont: z.string(),
    headingFont: z.string(),
    baseFontSize: z.number().openapi({ description: 'pt' }),
    lineHeight: z.number(),
    headingScale: z.enum(['COMPACT', 'STANDARD', 'FORMAL']),
  })
  .openapi('BrandPageLayout', {
    description: `The page layout: Malafat’s defaults until an owner saves one (PUT /v1/business-brand, MUT-2298). Fonts are MTB3A’s family ids (Sans, Serif, Plex) once saved in MTB3A; a layout from Malafat may hold its own font names.${SINCE}`,
  });

const PageLayoutBoundSchema = z.object({ min: z.number(), max: z.number(), step: z.number() });

/** MUT-2107: the ranges the editor follows (never hard-coded in a client); the PUT refuses a value outside them. */
export const BrandPageLayoutBoundsSchema = z
  .object({
    marginTop: PageLayoutBoundSchema,
    marginBottom: PageLayoutBoundSchema,
    marginLeft: PageLayoutBoundSchema,
    marginRight: PageLayoutBoundSchema,
    baseFontSize: PageLayoutBoundSchema,
    lineHeight: PageLayoutBoundSchema,
  })
  .openapi('BrandPageLayoutBounds', {
    description: `The range and step of each page-layout number: margins in cm (a minimum per side), the base size in pt, the line height. A written value is rounded to its step.${SINCE}`,
  });

const PAGE_LAYOUT_CUSTOMISED = z.boolean().openapi({ description: 'MUT-2298 (ADR-700): an owner saved the page layout. false (never saved, or reset) = MTB3A prints each document style’s own layout. Since 1.496.0-mut2105.' });

export const BusinessBrandLocaleSchema = z
  .object({ locale: BrandLocaleSchema, firmName: z.string().nullable(), address: z.string().nullable(), tagline: z.string().nullable() })
  .openapi('BusinessBrandLocale');

export const BrandLetterheadSchema = z
  .object({
    documentStyle: z.enum(DOCUMENT_STYLES),
    ink: z.enum(INK_COLOURS),
    accent: z.enum(ACCENT_KEYS).nullable(),
    signerName: z.string().nullable(),
    signLine: z.boolean(),
    footerNote: z.string().nullable(),
  })
  .openapi('BrandLetterhead', { description: 'The issuer details’ letterhead (PUT /v1/issuer/defaults sets it).' });

const BrandContactsSchema = z.object({ phone: z.string().nullable(), email: z.string().nullable(), website: z.string().nullable() }).openapi('BrandContacts', { description: 'The issuer details’ contacts (PUT /v1/issuer sets them). D4: a phone or an email is required to issue.' });

/** MUT-2891: what every member reads of the brand. */
export const BusinessNamesAndLogoSchema = z
  .object({
    name: z.string(),
    names: z.object({ ar: z.string().nullable(), en: z.string().nullable(), he: z.string().nullable() }).openapi({ description: 'The name per language, null where none is set.' }),
    logo: z.boolean().openapi({ description: 'GET /v1/business-brand/logo has the file.' }),
  })
  .openapi('BusinessNamesAndLogo');

export const BusinessBrandSchema = z
  .object({
    profileId: z.string().uuid(),
    version: z.number().int().min(0).openapi({ description: 'Send it as If-Match on PUT /v1/business-brand. 0 until the first save.' }),
    identity: z
      .object({
        legalName: z.string().nullable(),
        tradeName: z.string().nullable(),
        businessType: BusinessTypeSchema.nullable(),
        number: z.object({ kind: z.enum(['companyNumber', 'vatFileNumber', 'idNumber']), last4: z.string() }).nullable(),
        address: z.object({ line1: z.string(), city: z.string() }).nullable(),
      })
      .openapi({ description: 'Business details (ADR-554), read-only here: edited on the profile’s Business details page.' }),
    contacts: BrandContactsSchema,
    images: z.object({ logo: z.boolean(), signature: z.boolean(), stamp: z.boolean() }).openapi({ description: 'Which images are set (PUT /v1/issuer/logo, /signature, /stamp).' }),
    letterhead: BrandLetterheadSchema.nullable().openapi({ description: 'Null until the business details are saved.' }),
    brandColor: z.string().nullable().openapi({ description: '`#rrggbb`; null = the letterhead’s accent.' }),
    documentLanguages: z.array(BrandLocaleSchema).openapi({ description: 'The languages documents are issued in; before the first save, the default document language (else ar).' }),
    locales: z.array(BusinessBrandLocaleSchema).openapi({ description: 'The name, address and tagline per language.' }),
    socialLinks: BrandSocialLinksSchema,
    replyToEmail: z.string().nullable().openapi({ description: 'Where replies to the business’s mail go.' }),
    disclaimer: z.string().nullable().openapi({ description: `At most ${DISCLAIMER_MAX} characters.` }),
    pageLayout: BrandPageLayoutSchema,
    pageLayoutCustomised: PAGE_LAYOUT_CUSTOMISED,
    effectivePageLayout: BrandPageLayoutSchema.openapi({ description: 'MUT-2298 (ADR-700): what MTB3A prints on the next document: `pageLayout` when customised, else the letterhead style’s own layout (margins in cm rounded to 0.1, 9.5 pt, line height 1.3, the style’s families). Since 1.496.0-mut2105.' }),
    pageLayoutBounds: BrandPageLayoutBoundsSchema,
    issuerVersion: z.number().int().nullable().openapi({ description: 'The issuer details’ version, for If-Match on PUT /v1/issuer and /v1/issuer/defaults; null before they exist.' }),
    importPending: z.boolean().openapi({ description: 'A brand pack from Malafat’s retired push is still kept: branding writes are 409 BRAND_IMPORT_PENDING until the import moves it (minutes).' }),
    tiers: z
      .object({
        essential: z.array(z.enum(ESSENTIAL_ITEMS)).openapi({ description: 'Required to issue, still missing, in order. `contact` = neither a phone nor an email (a website alone does not count, MUT-1617).' }),
        recommended: z.array(z.enum(RECOMMENDED_ITEMS)).openapi({ description: 'Recommended, still missing, in order: logo, brandColor, languages (name and address in each document language), signature (image and signer), stamp, letterhead (style chosen).' }),
        next: z.enum(RECOMMENDED_ITEMS).nullable().openapi({ description: 'The one suggestion to show: the first recommended item missing.' }),
      })
      .openapi('BusinessBrandTiers'),
  })
  .openapi('BusinessBrand', { description: `The business profile as one record: Business details, the issuer details’ contacts and letterhead, the images, and the brand.${SINCE}` });

const LocaleInputSchema = z
  .object({ firmName: z.string().trim().max(200).nullable().optional(), address: z.string().trim().max(300).nullable().optional(), tagline: z.string().trim().max(200).nullable().optional() })
  .strict();

export const UpdateBusinessBrandRequestSchema = z
  .object({
    brandColor: z.string().regex(HEX_COLOUR, 'A colour as #rrggbb').nullable().optional(),
    documentLanguages: z
      .array(BrandLocaleSchema)
      .min(1)
      .refine((l) => new Set(l).size === l.length, { message: 'Each language once' })
      .optional(),
    locales: z
      .object({ ar: LocaleInputSchema.nullable().optional(), he: LocaleInputSchema.nullable().optional(), en: LocaleInputSchema.nullable().optional() })
      .strict()
      .optional()
      .openapi({ description: 'Per language: a field left out keeps its value, null clears it; the language as null removes all three.' }),
    socialLinks: z
      .object({ linkedin: httpsUrl.nullable().optional(), instagram: httpsUrl.nullable().optional(), facebook: httpsUrl.nullable().optional(), x: httpsUrl.nullable().optional() })
      .strict()
      .optional(),
    replyToEmail: z.string().trim().email().max(254).nullable().optional(),
    disclaimer: z.string().trim().max(DISCLAIMER_MAX).nullable().optional(),
    pageLayout: BrandPageLayoutInputSchema.nullable()
      .optional()
      .openapi({ description: 'MUT-2298: the whole layout (saved, `pageLayoutCustomised` true), or null to reset (Malafat’s defaults, `pageLayoutCustomised` false). 422 PAGE_LAYOUT_OFF while the page layout is off.' }),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field' })
  .openapi('UpdateBusinessBrandRequest', { description: `A field left out keeps its value; null clears it (\`pageLayout\`: null resets it).${SINCE}` });

export type UpdateBusinessBrandRequest = z.infer<typeof UpdateBusinessBrandRequestSchema>;

/** MUT-2791: PUT /v1/business-brand/contacts, the contacts before the invoicing details exist. */
export const HoldContactsRequestSchema = z
  .object({
    phone: IssuerDetailsRequestSchema.shape.phone,
    // A blank box clears, as null does.
    email: z.union([z.literal(''), IssuerDetailsRequestSchema.shape.email.unwrap()]).optional(),
    website: IssuerDetailsRequestSchema.shape.website,
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field' })
  .openapi('HoldContactsRequest', { description: 'A field left out keeps its value; null or blank clears it.' });

export const BrandImageRefSchema = z
  .object({
    sha256: z.string().openapi({ description: 'Hex SHA-256 of the image: re-fetch only when it changes.' }),
    contentType: z.enum(['image/png', 'image/jpeg']),
    url: z.string().openapi({ description: 'The image route on this server (GET, the same credentials and `business:read` as the business identity read).' }),
  })
  .openapi('BrandImageRef');

/** MUT-1883: the partner door's `brand` block: what an app prints and mails with, as MTB3A holds it. */
export const PartnerBrandSchema = z
  .object({
    contacts: BrandContactsSchema,
    letterhead: BrandLetterheadSchema.nullable(),
    brandColor: z.string().nullable(),
    documentLanguages: z.array(BrandLocaleSchema),
    locales: z.array(BusinessBrandLocaleSchema),
    socialLinks: BrandSocialLinksSchema,
    replyToEmail: z.string().nullable(),
    disclaimer: z.string().nullable(),
    pageLayout: BrandPageLayoutSchema,
    pageLayoutCustomised: PAGE_LAYOUT_CUSTOMISED,
    images: z.object({ logo: BrandImageRefSchema.nullable(), signature: BrandImageRefSchema.nullable(), stamp: BrandImageRefSchema.nullable() }),
  })
  .openapi('PartnerBrand', { description: `The business’s branding, edited in MTB3A only (ADR-542): contacts, letterhead, colour, document languages with the name, address and tagline per language, social links, mail reply-to, disclaimer, page layout and the images. A change moves the business identity \`version\` and sends \`business_identity.changed\`.${SINCE}` });
