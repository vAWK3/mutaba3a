import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { defaultBusinessBrand } from '../business-brand/defaults.js';
import { brandImageOf } from '../business-brand/partner.js';
import { readBusinessBrand } from '../business-brand/read.js';
import { BusinessBrandSchema, BusinessNamesAndLogoSchema, HoldContactsRequestSchema, UpdateBusinessBrandRequestSchema } from '../business-brand/schemas.js';
import { applyBrandPatch } from '../business-brand/update.js';
import { validationError } from '../agreements/compose.js';
import { ApiError } from '../errors.js';
import { brandImportPending, managedByOf } from '../issuing/managed-by.js';
import { isBusinessProfile, notOwner, ownsProfile } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { versionMismatch } from './shared.js';

/**
 * MUT-1883 (ADR-542): the business profile as one record, for the portal's brand editor (layout B: Identity, Documents,
 * Mail, Invoicing). Profile-scoped (X-Mutaba3a-Profile) like the issuer routes, on every business profile, invoicing set
 * up or not (mail needs the brand too).
 *
 *   GET /v1/business-brand   anyone on the profile who reads its issuing (accountants included)
 *   PUT /v1/business-brand   the profile's owners (a Malafat firm's Partners); If-Match = `version`
 *   GET /v1/business-brand/names, /logo   every member, a Submitter too; nothing else of the record (MUT-2891)
 *
 * What other routes own is read here and written there: Business details (identity), PUT /v1/issuer (contacts),
 * PUT /v1/issuer/defaults (letterhead), the image routes. PUT writes only the brand's own fields, the page layout among
 * them while PAGE_LAYOUT is on (MUT-2298, ADR-700). PUT /contacts holds the contacts until the issuer details exist
 * (MUT-2791). Malafat's delegated token is not accepted (PRINCIPAL_NOT_ACCEPTED): branding is edited
 * in MTB3A.
 */
export const BUSINESS_BRAND_PATH = '/v1/business-brand';

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

/**
 * `beneath` is the store under the role guard, for the two member reads only (MUT-2891): a Submitter's role takes the
 * `issuing` domain, where the brand and the logo are kept, and these two answer nothing else of it.
 */
export function businessBrandRoutes(store: LedgerStore, beneath: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** The selected profile, if it is a business profile (a Personal profile has no business brand: 404). */
  function profileOf(c: Context<AppEnv>): Organization {
    const { organization } = sessionAuth(c);
    if (!isBusinessProfile(organization)) throw new ApiError('NOT_FOUND', 'Not found');
    return organization;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: BUSINESS_BRAND_PATH,
      tags: ['Issuing'],
      summary: 'The business profile as one record (MUT-1883)',
      description:
        'Business details (read-only here), the contacts, the images, the letterhead and the brand (colour, document languages with the name, address and tagline per language, social links, reply-to, disclaimer, page layout), with `tiers`: what is still missing to issue (essential) and what is recommended, and the one `next` suggestion. On a business profile only (404 otherwise). Since 1.457.0-mut1883.',
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: { description: 'The business profile', content: { 'application/json': { schema: BusinessBrandSchema } } }, 404: errorResponse('Not a business profile'), 403: errorResponse('INSUFFICIENT_SCOPE') },
    }),
    async (c) => c.json(await readBusinessBrand(store, profileOf(c), c.get('oneBusinessIdentity'), sessionAuth(c).access !== 'accountant'), 200),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BUSINESS_BRAND_PATH}/names`,
      tags: ['Issuing'],
      summary: 'The business’s names and whether it has a logo, for every member (MUT-2891)',
      description: 'Every member of the business profile, whatever their role, and nothing else of the brand record. On a business profile only (404 otherwise). Since 1.706.0-mut2891.',
      security: PERSON,
      middleware: [requireScope('entitlements:read')] as const,
      responses: { 200: { description: 'The names', content: { 'application/json': { schema: BusinessNamesAndLogoSchema } } }, 404: errorResponse('Not a business profile'), 403: errorResponse('INSUFFICIENT_SCOPE') },
    }),
    async (c) => {
      const organization = profileOf(c);
      const [brand, setup] = await Promise.all([beneath.businessBrand.get(organization.id), beneath.issuing.getSetup(organization.id)]);
      const nameIn = (locale: 'ar' | 'en' | 'he') => brand?.locales.find((l) => l.locale === locale)?.firmName ?? null;
      return c.json({ name: organization.name, names: { ar: nameIn('ar'), en: nameIn('en'), he: nameIn('he') }, logo: Boolean(setup?.logoId) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BUSINESS_BRAND_PATH}/logo`,
      tags: ['Issuing'],
      summary: 'The business’s logo, for every member (MUT-2891)',
      description: 'The logo printed on new documents, for every member of the business profile, whatever their role. 404 without one, and on a profile that is not a business. Since 1.706.0-mut2891.',
      security: PERSON,
      middleware: [requireScope('entitlements:read')] as const,
      responses: { 200: { description: 'The image', content: { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } } }, 404: errorResponse('No logo, or not a business profile'), 403: errorResponse('INSUFFICIENT_SCOPE') },
    }),
    async (c) => {
      const logo = await brandImageOf(beneath, profileOf(c).id, 'logo');
      if (!logo) throw new ApiError('NOT_FOUND', 'No logo');
      return c.body(logo.bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': logo.contentType, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' });
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: BUSINESS_BRAND_PATH,
      tags: ['Issuing'],
      summary: 'Change the business profile’s brand (MUT-1883)',
      description:
        'A partial update of the brand’s own fields (a field left out keeps its value; null clears it): `brandColor`, `documentLanguages`, `locales`, `socialLinks`, `replyToEmail`, `disclaimer`, `pageLayout` (MUT-2298: the whole layout marks it customised; null resets it to the defaults; 422 PAGE_LAYOUT_OFF while the page layout is off). Contacts, letterhead and images have their own routes. If-Match is the `version` read (0 before the first save): a stale one is 409 VERSION_MISMATCH. The profile’s owners only (a Malafat firm’s Partners): anyone else is 403 READ_ONLY_PROFILE. While a brand pack from Malafat’s retired push is kept: 409 BRAND_IMPORT_PENDING. Audited (`business_brand.saved`); every connected partner app gets `business_identity.changed`. Since 1.457.0-mut1883.',
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: UpdateBusinessBrandRequestSchema } } } },
      responses: {
        200: { description: 'Saved; the whole record', content: { 'application/json': { schema: BusinessBrandSchema } } },
        403: errorResponse('READ_ONLY_PROFILE (NOT_OWNER), INSUFFICIENT_SCOPE'),
        404: errorResponse('Not a business profile'),
        409: errorResponse('VERSION_MISMATCH (details.currentVersion), BRAND_IMPORT_PENDING'),
        422: errorResponse('VALIDATION_FAILED: If-Match, or a field (details.field); PAGE_LAYOUT_OFF'),
      },
    }),
    async (c) => {
      const organization = profileOf(c);
      const { user, membershipRole } = sessionAuth(c);
      if (!ownsProfile(organization, user.id, membershipRole)) throw notOwner();
      const body = c.req.valid('json');
      if (body.pageLayout !== undefined && !c.get('pageLayout')) throw validationError('PAGE_LAYOUT_OFF', 'The page layout is not available yet', { field: 'pageLayout' });
      const raw = c.req.header('if-match') ?? '';
      const expectedVersion = Number(raw.trim().replace(/^"|"$/g, ''));
      if (raw.trim() === '' || !Number.isInteger(expectedVersion) || expectedVersion < 0) throw new ApiError('VALIDATION_FAILED', 'If-Match must be the version you read', { field: 'If-Match' });
      if (managedByOf(organization, c.get('malafatFirmIssuing')) && (await store.brandPacks.get(organization.id))) throw brandImportPending();
      const [stored, issuer] = await Promise.all([store.businessBrand.get(organization.id), store.issuing.getIssuer(organization.id)]);
      const current = stored ?? defaultBusinessBrand(organization.id, issuer?.defaultLanguage ?? null);
      if (current.version !== expectedVersion) throw versionMismatch(current.version);
      const { brand, changed } = applyBrandPatch(current, body);
      const now = c.get('now')();
      const audit = [{ organizationId: organization.id, actorType: 'USER' as const, actorId: user.id, action: 'business_brand.saved', entityType: 'business_brand', entityId: organization.id, metadata: { fields: changed }, requestId: c.get('requestId') }];
      const result = await store.businessBrand.save({ brand, expectedVersion, at: now, audit });
      if (result.kind === 'stale') throw versionMismatch(result.version);
      return c.json(await readBusinessBrand(store, organization, c.get('oneBusinessIdentity')), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: `${BUSINESS_BRAND_PATH}/contacts`,
      tags: ['Issuing'],
      summary: 'Save the contacts before the invoicing details exist (MUT-2791)',
      description:
        'Phone, email and website of a business that has no invoicing details yet (those need a legal name, a type and a number). They are held on the profile, read back by GET /v1/business-brand, the business setup page and partner apps, and taken by the details when PUT /v1/issuer first creates them. Once the details exist this is 409 VERSION_MISMATCH: change them with PUT /v1/issuer. The profile’s owners only. Since 1.666.0-mut2791. Audited (`business_brand.saved`); every connected partner app gets `business_identity.changed`.',
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: HoldContactsRequestSchema } } } },
      responses: {
        200: { description: 'Saved; the whole record', content: { 'application/json': { schema: BusinessBrandSchema } } },
        403: errorResponse('READ_ONLY_PROFILE (NOT_OWNER), INSUFFICIENT_SCOPE'),
        404: errorResponse('Not a business profile'),
        409: errorResponse('VERSION_MISMATCH (the details exist, details.currentVersion), BRAND_IMPORT_PENDING'),
        422: errorResponse('VALIDATION_FAILED'),
      },
    }),
    async (c) => {
      const organization = profileOf(c);
      const { user, membershipRole } = sessionAuth(c);
      if (!ownsProfile(organization, user.id, membershipRole)) throw notOwner();
      if (managedByOf(organization, c.get('malafatFirmIssuing')) && (await store.brandPacks.get(organization.id))) throw brandImportPending();
      const now = c.get('now')();
      const result = await store.issuing.holdContacts(organization.id, c.req.valid('json'), now);
      if (result.kind === 'issuer_exists') throw versionMismatch(result.version);
      if (result.changed.length > 0) await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'business_brand.saved', entityType: 'business_brand', entityId: organization.id, metadata: { fields: result.changed }, requestId: c.get('requestId') });
      return c.json(await readBusinessBrand(store, organization, c.get('oneBusinessIdentity')), 200);
    },
  );

  return app;
}
