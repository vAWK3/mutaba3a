import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { bodyLimit } from 'hono/body-limit';
import type { DelegatedVia } from '../auth/delegation.js';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { assertPartnerStepUp } from '../auth/malafat-step-up-gate.js';
import { partnerBearer, type AppEnv, type PartnerBearerOptions } from '../auth/middleware.js';
import type { KeyScope } from '../auth/scopes.js';
import { partnerMayHold } from '../platform/partner-apps.js';
import { appServiceToken } from '../platform/partner-door.js';
import { partnerBusinessIdentityOf } from '../business-identity/read.js';
import { BRAND_IMAGE_SLOTS, brandImageOf, partnerBrandOf } from '../business-brand/partner.js';
import { BusinessIdentityInputSchema, PartnerBusinessIdentitySchema, PartnerBusinessIdentityWrittenSchema, PartnerEventListQuerySchema, PartnerEventPageSchema } from '../business-identity/schemas.js';
import { ISSUER_LOGO_MAX_BYTES, logoTooLarge, saveBusinessLogo } from '../business-brand/logo.js';
import { versionMismatch, writeBusinessIdentity, type BusinessIdentityPatch } from '../business-identity/write.js';
import { ApiError } from '../errors.js';
import { brandImportPending } from '../issuing/managed-by.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import { connectedProfile } from '../platform/entitlements/read.js';
import type { IntegrationProvider, LedgerStore, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../schemas.js';
import { isBusinessProfile, ownerTaxIdentityDoor, PRINTED_FIELDS } from '../tax-identity/service.js';
import { managedInMalafat, printedIsLocked } from '../issuing/managed-by.js';
import { assertCountryUsable } from './billing-details.js';
import type { PartnerServiceTokens } from './partner-provisioning.js';

/**
 * MUT-1970 (ADR-557): one business identity across the suite. A partner app reads a connected profile's Business details
 * and writes them only through here, by Business details' own write path; every change, from any app, is recorded for
 * each connected app as `business_identity.changed` (the outbox it pulls).
 *
 *   GET   /partner/v1/{provider}/profiles/{profileId}/business-identity   business:read   service token, org API key or delegated token
 *   PATCH /partner/v1/{provider}/profiles/{profileId}/business-identity   business:write  the owner's delegated token (+ If-Match)
 *   GET   /partner/v1/{provider}/events?after=                            business:read   service token
 *   PUT   …/business-identity/images/logo                                  business:write  the owner's delegated token (MUT-2304: the logo; DELETE removes it; no second step)
 *   GET   …/business-identity/images/{slot}                               business:read   as the read (MUT-1883: the brand's logo, signature, stamp)
 *
 * The profile must be CONNECTED to the app in the path (anything else is 404). ONE_BUSINESS_IDENTITY off (or no ID
 * vault): every route is 404, before any credential is read.
 */
export const PARTNER_BUSINESS_IDENTITY_PATH = '/partner/v1/{provider}/profiles/{profileId}/business-identity';
/** MUT-1883: the brand block's images, one route per slot, read with the business identity's credentials. */
export const PARTNER_BRAND_IMAGE_PATH = '/partner/v1/{provider}/profiles/{profileId}/business-identity/images/{slot}';
/** MUT-2304 (ADR-704): the logo a partner app sets and removes, as the owner. */
export const PARTNER_BRAND_LOGO_PATH = '/partner/v1/{provider}/profiles/{profileId}/business-identity/images/logo';
export const PARTNER_EVENTS_PATH = '/partner/v1/{provider}/events';
/** The paths whose credentials the routes check themselves (app.ts keeps the plain service-token door off them). */
export const PARTNER_BUSINESS_IDENTITY_PATTERN = /^\/partner\/v1\/[^/]+\/profiles\/[^/]+\/business-identity(\/images\/[a-z]+)?$/;

const Params = z.object({
  provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }),
  profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' }, description: 'The MTB3A profile the app maps its tenant to.' }),
});
const ImageParams = Params.extend({ slot: z.enum(BRAND_IMAGE_SLOTS).openapi({ param: { name: 'slot', in: 'path' } }) });
const ProviderParam = z.object({ provider: IntegrationProviderSchema.openapi({ param: { name: 'provider', in: 'path' } }) });
const IfMatch = z.object({ 'if-match': z.string().openapi({ description: 'The business identity `version` you read.' }) });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const notFound = () => new ApiError('NOT_FOUND', 'Not found');

/** Who is calling, once checked: the app itself, a profile's org key, or a person through the app. */
type Caller = { kind: 'service' } | { kind: 'apiKey'; organizationId: string; scopes: readonly string[] } | { kind: 'delegated'; userId: string; via: DelegatedVia };

export interface PartnerBusinessIdentityOptions {
  store: LedgerStore;
  vault: SealedIdVault | null;
  tokens: PartnerServiceTokens;
  bearer: PartnerBearerOptions;
  /** MUT-2737: PORTAL_ORIGIN, the public address the image links name; required on a deployed server. */
  portalOrigin?: string | undefined;
  /** Whether the PDF engine can draw a logo (checked at upload, as PUT /v1/issuer/logo does); none in tests without one. */
  logoPrints?: ((bytes: Uint8Array) => Promise<boolean>) | null;
  /** MUT-2431: records what changed on the app's filed months before the feed answers. Absent while PAYROLL_HOURS is off. */
  beforeFeed?: ((provider: IntegrationProvider, at: Date) => Promise<unknown>) | undefined;
}

export function partnerBusinessIdentityRoutes(options: PartnerBusinessIdentityOptions): OpenAPIHono<AppEnv> {
  const { store, tokens } = options;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Partner apps'];

  function assertOn(c: Context<AppEnv>): SealedIdVault {
    if (!c.get('oneBusinessIdentity') || !options.vault) throw notFound();
    return options.vault;
  }

  /** A person's delegated token wins over the app's token (a write needs the person); else the key; else the app. */
  async function callerOf(c: Context<AppEnv>, provider: IntegrationProvider): Promise<Caller> {
    const service = appServiceToken(c, tokens, provider);
    const bearer = await partnerBearer(c, options.bearer);
    if (bearer?.kind === 'delegated') {
      const via = bearer.identity.via;
      if (!via) throw notFound();
      // The token's client is this app's: its tenant is this app's connection of the profile.
      const integration = await store.integrations.findByOrganizationAndProvider(via.organizationId, provider);
      if (integration?.status !== 'CONNECTED' || integration.externalTenantId !== via.tenantId) throw notFound();
      return { kind: 'delegated', userId: bearer.identity.user.id, via };
    }
    // MUT-1290: a paired device reads and writes no business details.
    if (bearer?.kind === 'device') throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'This operation does not accept this kind of credential');
    // MUT-1750: a key opens its own app's door only.
    if (bearer?.kind === 'apiKey' && bearer.auth.apiKey.provider !== provider) throw notFound();
    if (bearer?.kind === 'apiKey') return { kind: 'apiKey', organizationId: bearer.auth.organization.id, scopes: bearer.auth.apiKey.scopes };
    if (service) return { kind: 'service' };
    throw new ApiError('UNAUTHENTICATED', 'Send the app’s X-Service-Token, an API key or the person’s delegated token');
  }

  /** The profile, connected to this app and reachable by this caller with `scope`; anything else on the profile is 404. */
  async function profileFor(caller: Caller, provider: IntegrationProvider, profileId: string, scope: KeyScope): Promise<Organization> {
    if (caller.kind === 'apiKey' && caller.organizationId !== profileId) throw notFound();
    if (caller.kind === 'delegated' && caller.via.organizationId !== profileId) throw notFound();
    if (!(await connectedProfile(store, provider, profileId))) throw notFound();
    const organization = await store.organizations.getById(profileId);
    if (!organization || !isBusinessProfile(organization)) throw notFound();
    const granted = caller.kind === 'apiKey' ? caller.scopes.includes(scope) : partnerMayHold(provider, caller.kind, scope);
    if (!granted) throw new ApiError('INSUFFICIENT_SCOPE', `This operation requires the "${scope}" scope`, { required: scope });
    return organization;
  }

  /** MUT-2737: never the request's own origin: behind the front door it is http on the upstream's host, which Malafat refuses. */
  const imageUrlOf = (c: Context<AppEnv>, provider: IntegrationProvider, profileId: string) => (slot: string) =>
    `${setupLinkOrigin(options.portalOrigin, c.req.url).replace(/\/+$/, '')}/partner/v1/${provider}/profiles/${profileId}/business-identity/images/${slot}`;

  /** MUT-2304: the owner's door, as the PATCH's: the owner's delegated token, `business:write`, the profile's owner. */
  async function ownerOf(c: Context<AppEnv>, provider: IntegrationProvider, profileId: string): Promise<{ organization: Organization; userId: string }> {
    const caller = await callerOf(c, provider);
    if (caller.kind !== 'delegated') throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'Business details change only as their owner: send the owner’s delegated token', { reason: 'OWNER_TOKEN_REQUIRED' });
    await profileFor(caller, provider, profileId, 'business:write');
    return { organization: await ownerTaxIdentityDoor(store, caller.userId, profileId), userId: caller.userId };
  }

  /** Optional If-Match: the business identity version; a stale one is 409 before anything is written. */
  async function assertIfMatch(c: Context<AppEnv>, organizationId: string): Promise<void> {
    const raw = c.req.header('if-match');
    if (raw === undefined) return;
    const expected = Number(raw.trim().replace(/^"|"$/g, ''));
    if (raw.trim() === '' || !Number.isInteger(expected) || expected < 0) throw new ApiError('VALIDATION_FAILED', 'If-Match must be the version you read', { field: 'If-Match' });
    const current = await store.partnerEvents.businessIdentityVersion(organizationId);
    if (current !== expected) throw versionMismatch(current);
  }

  async function logoRef(c: Context<AppEnv>, provider: IntegrationProvider, organizationId: string) {
    const logo = await brandImageOf(store, organizationId, 'logo');
    return logo ? { sha256: logo.sha256, contentType: logo.contentType, url: imageUrlOf(c, provider, organizationId)('logo') } : null;
  }

  /** MUT-1883: the business identity with its `brand` block and image links. */
  async function identityWithBrand(c: Context<AppEnv>, vault: SealedIdVault, provider: IntegrationProvider, organization: Organization) {
    const imageUrl = imageUrlOf(c, provider, organization.id);
    const [identity, brand] = await Promise.all([partnerBusinessIdentityOf(store, vault, organization), partnerBrandOf(store, organization, c.get('oneBusinessIdentity'), imageUrl)]);
    return { ...identity, brand };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: PARTNER_BUSINESS_IDENTITY_PATH,
      tags,
      summary: 'A connected profile’s business identity (MUT-1970, ADR-557)',
      description:
        'The same details every app shows: the setup read’s `identity` block, its `version`, the rest of Business details an app prints, the full address, and (MUT-1883) the `brand` block: contacts, letterhead, colour, document languages and their names, social links, reply-to, disclaimer, page layout and the images (each `sha256`, `contentType` and `url`). Scope `business:read`. Any of the app’s credentials: its service token (`X-Service-Token`), the profile’s org API key, or a person’s delegated token (Bearer) on this app’s tenant. The profile must be connected to this app; anything else is 404. Re-read on `business_identity.changed`. 404 while ONE_BUSINESS_IDENTITY is off.',
      security: [{ serviceToken: [] }, { apiKey: [] }, { delegated: [] }],
      request: { params: Params },
      responses: {
        200: { description: 'The business identity', content: { 'application/json': { schema: PartnerBusinessIdentitySchema } } },
        401: errorResponse('UNAUTHENTICATED, SERVICE_UNAUTHORIZED, or a key or delegated token that does not verify'),
        403: errorResponse('INSUFFICIENT_SCOPE (business:read)'),
        404: errorResponse('Not connected to this app, not a business profile, or off on this server'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      const vault = assertOn(c);
      const { provider, profileId } = c.req.valid('param');
      const organization = await profileFor(await callerOf(c, provider), provider, profileId, 'business:read');
      return c.json(await identityWithBrand(c, vault, provider, organization), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: PARTNER_BRAND_IMAGE_PATH,
      tags,
      summary: 'A connected profile’s logo, signature or stamp (MUT-1883)',
      description:
        'The image the business identity’s `brand.images[slot]` names (its `url`): what the next document prints. The same credentials and scope (`business:read`) as the business identity read, on a profile connected to this app (anything else is 404); 404 when the slot is empty. Compare `sha256` before fetching again. 404 while ONE_BUSINESS_IDENTITY is off. Since 1.457.0-mut1883.',
      security: [{ serviceToken: [] }, { apiKey: [] }, { delegated: [] }],
      request: { params: ImageParams },
      responses: {
        200: { description: 'The image', content: { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } } },
        401: errorResponse('UNAUTHENTICATED, SERVICE_UNAUTHORIZED, or a key or delegated token that does not verify'),
        403: errorResponse('INSUFFICIENT_SCOPE (business:read)'),
        404: errorResponse('No such image, not connected to this app, not a business profile, or off on this server'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      assertOn(c);
      const { provider, profileId, slot } = c.req.valid('param');
      const organization = await profileFor(await callerOf(c, provider), provider, profileId, 'business:read');
      const image = await brandImageOf(store, organization.id, slot);
      if (!image) throw notFound();
      return c.body(image.bytes as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': image.contentType, 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff', ETag: `"${image.sha256}"` });
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: PARTNER_BUSINESS_IDENTITY_PATH,
      tags,
      summary: 'Change a connected profile’s business identity, as its owner (MUT-1970, ADR-557)',
      description:
        'The only way a partner app writes business details. Scope `business:write`, and the owner’s delegated token (Bearer): the app’s service token or an org key alone is refused (403 PRINCIPAL_NOT_ACCEPTED, details.reason OWNER_TOKEN_REQUIRED). Business details’ own write path: the same validation and refusals as PUT /v1/profiles/{id}/tax-identity, the change marks per field, the audit rows (with `via`), and the copy onto the details printed on documents. Once invoicing is set up, a change to what documents print (the name, type, printed number or address) needs the owner’s second step: the app’s signed `X-Malafat-Step-Up` assertion (ADR-513 d3) from the connection’s registered key, else 403 TWO_STEP_REQUIRED. If-Match: the `version` read; a stale one is 409 VERSION_MISMATCH (details.currentVersion) before anything is written. Every connected app gets `business_identity.changed`. 404 while ONE_BUSINESS_IDENTITY is off.',
      security: [{ delegated: [] }],
      request: { params: Params, headers: IfMatch, body: { required: true, content: { 'application/json': { schema: BusinessIdentityInputSchema } } } },
      responses: {
        200: { description: 'Saved; `warnings` may name WITHHOLDING_FILE_UNUSUAL', content: { 'application/json': { schema: PartnerBusinessIdentityWrittenSchema } } },
        401: errorResponse('UNAUTHENTICATED, or a delegated token that does not verify (delegation_ended)'),
        403: errorResponse('PRINCIPAL_NOT_ACCEPTED (OWNER_TOKEN_REQUIRED); READ_ONLY_PROFILE (NOT_OWNER); INSUFFICIENT_SCOPE (business:write); TWO_STEP_REQUIRED'),
        404: errorResponse('Not connected to this app, not a business profile, or off on this server'),
        409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH (details.currentVersion) or COUNTRY_LOCKED (the first document is issued)'),
        422: errorResponse('VALIDATION_FAILED: If-Match, the country’s (COUNTRY_INVALID, JURISDICTION_NOT_LIVE, ADDRESS_REQUIRED, COUNTRY_ALONE), or Business details’ refusals (TAX_ID_INVALID, ID_NUMBER_INVALID, WITHHOLDING_FILE_INVALID, FIELD_NOT_FOR_TYPE, ISSUER_FIELD_REQUIRED), details.field'),
      },
    }),
    async (c) => {
      const vault = assertOn(c);
      const { provider, profileId } = c.req.valid('param');
      const caller = await callerOf(c, provider);
      if (caller.kind !== 'delegated') throw new ApiError('PRINCIPAL_NOT_ACCEPTED', 'Business details change only as their owner: send the owner’s delegated token', { reason: 'OWNER_TOKEN_REQUIRED' });
      await profileFor(caller, provider, profileId, 'business:write');
      const organization = await ownerTaxIdentityDoor(store, caller.userId, profileId);
      const raw = c.req.header('if-match') ?? '';
      const expectedVersion = Number(raw.trim().replace(/^"|"$/g, ''));
      if (raw.trim() === '' || !Number.isInteger(expectedVersion) || expectedVersion < 0) throw new ApiError('VALIDATION_FAILED', 'If-Match must be the version you read', { field: 'If-Match' });
      const patch = c.req.valid('json') as BusinessIdentityPatch;
      if (patch.country !== undefined) {
        // One write each: a refused field must never leave the country saved without it.
        if (Object.keys(patch).some((k) => k !== 'country' && k !== 'address')) throw new ApiError('VALIDATION_FAILED', 'Send the country alone or with the address', { field: 'country', reason: 'COUNTRY_ALONE' });
        assertCountryUsable(patch.country, c.get('invoicingJurisdictions'));
      }
      // MUT-2913 (ADR-840): another app's token is its owner's own session here, so the firm's printed details stay
      // the creator's. Malafat is where they are managed.
      const locked = provider !== 'MALAFAT' && printedIsLocked(organization, c.get('malafatFirmIssuing'), caller.userId);
      const written = await writeBusinessIdentity(store, vault, {
        ...(locked ? { guard: (changed) => { const field = changed.find((f) => PRINTED_FIELDS.has(f)); if (field) throw managedInMalafat(field); } } : {}),
        organization,
        userId: caller.userId,
        patch,
        expectedVersion,
        now: c.get('now')(),
        secondStep: () => assertPartnerStepUp(c, store, { provider, via: caller.via, userId: caller.userId }),
        via: provider,
        requestId: c.get('requestId') ?? null,
      });
      const fresh = (await store.organizations.getById(profileId)) ?? organization;
      return c.json({ ...(await identityWithBrand(c, vault, provider, fresh)), warnings: written.warnings }, 200);
    },
  );

  // MUT-2304: the size cap is the issuer logo's; a body beyond it is 413 before it is read.
  app.use('/partner/v1/:provider/profiles/:profileId/business-identity/images/logo', bodyLimit({ maxSize: ISSUER_LOGO_MAX_BYTES, onError: (c) => c.json(logoTooLarge().toEnvelope(c.get('requestId')), logoTooLarge().status) }));

  const logoErrors = {
    401: errorResponse('UNAUTHENTICATED, or a delegated token that does not verify (delegation_ended)'),
    403: errorResponse('PRINCIPAL_NOT_ACCEPTED (OWNER_TOKEN_REQUIRED); READ_ONLY_PROFILE (NOT_OWNER); INSUFFICIENT_SCOPE (business:write)'),
    404: errorResponse('Not connected to this app, not a business profile, or off on this server'),
    409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH (details.currentVersion), or BRAND_IMPORT_PENDING'),
  };
  const LogoWritten = z.object({ logo: z.object({ sha256: z.string(), contentType: z.enum(['image/png', 'image/jpeg']), url: z.string() }).nullable(), version: z.number().int() });
  const logoImageContent = { 'image/png': { schema: z.string().openapi({ format: 'binary' }) }, 'image/jpeg': { schema: z.string().openapi({ format: 'binary' }) } };

  app.openapi(
    createRoute({
      method: 'put',
      path: PARTNER_BRAND_LOGO_PATH,
      tags,
      summary: 'Set a connected profile’s logo, as its owner (MUT-2304, ADR-704)',
      description:
        'The raw PNG or JPEG file, at most 256 KB (413 beyond), the same cap and checks as PUT /v1/issuer/logo: the type is read from the file itself (422 LOGO_NOT_AN_IMAGE). Scope `business:write`, and the owner’s delegated token (Bearer): the app’s service token or an org key alone is refused (403 PRINCIPAL_NOT_ACCEPTED, details.reason OWNER_TOKEN_REQUIRED). No second step (`X-Malafat-Step-Up`) for an image. Optional If-Match: the business identity `version` you read (409 VERSION_MISMATCH). Each upload is kept unchanged, so documents already issued go on printing the logo they were issued with. 200 returns the logo as `brand.images.logo` reads, and the new `version`. Every connected app gets `business_identity.changed`. 404 while ONE_BUSINESS_IDENTITY is off. Since 1.499.0-mut2304.',
      security: [{ delegated: [] }],
      request: { params: Params, body: { required: true, content: logoImageContent } },
      responses: {
        200: { description: 'Saved', content: { 'application/json': { schema: LogoWritten } } },
        413: errorResponse('PAYLOAD_TOO_LARGE'),
        422: errorResponse('VALIDATION_FAILED: LOGO_NOT_AN_IMAGE (details.field body), or If-Match'),
        ...logoErrors,
      },
    }),
    async (c) => {
      assertOn(c);
      const { provider, profileId } = c.req.valid('param');
      const { organization, userId } = await ownerOf(c, provider, profileId);
      await assertIfMatch(c, organization.id);
      if (await store.brandPacks.get(organization.id)) throw brandImportPending('logo');
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      const at = c.get('now')();
      const logo = await saveBusinessLogo(store, { organizationId: organization.id, bytes, at, logoPrints: options.logoPrints ?? null });
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: userId, action: 'issuer_logo.saved', entityType: 'issuer_details', entityId: organization.id, metadata: { logoId: logo.id, bytes: bytes.length, via: provider }, requestId: c.get('requestId') ?? null });
      return c.json({ logo: await logoRef(c, provider, organization.id), version: await store.partnerEvents.businessIdentityVersion(organization.id) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: PARTNER_BRAND_LOGO_PATH,
      tags,
      summary: 'Remove a connected profile’s logo, as its owner (MUT-2304, ADR-704)',
      description:
        'New documents print without a logo; issued documents keep theirs. The same credentials, scope and optional If-Match as the PUT. Deleting when there is no logo is 200 too, and records no event. Every connected app gets `business_identity.changed` when a logo was removed. Since 1.499.0-mut2304.',
      security: [{ delegated: [] }],
      request: { params: Params },
      responses: { 200: { description: 'Removed (or there was none); `logo` is null', content: { 'application/json': { schema: LogoWritten } } }, ...logoErrors },
    }),
    async (c) => {
      assertOn(c);
      const { provider, profileId } = c.req.valid('param');
      const { organization, userId } = await ownerOf(c, provider, profileId);
      await assertIfMatch(c, organization.id);
      if (await store.brandPacks.get(organization.id)) throw brandImportPending('logo');
      if (await brandImageOf(store, organization.id, 'logo')) {
        const at = c.get('now')();
        await store.issuing.clearLogo(organization.id, at);
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: userId, action: 'issuer_logo.removed', entityType: 'issuer_details', entityId: organization.id, metadata: { via: provider }, requestId: c.get('requestId') ?? null });
        await store.businessBrand.changed(organization.id, at);
      }
      return c.json({ logo: null, version: await store.partnerEvents.businessIdentityVersion(organization.id) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: PARTNER_EVENTS_PATH,
      tags,
      summary: 'The app’s change feed: business_identity.changed (MUT-1970, ADR-557)',
      description:
        'Every change to a connected profile’s business identity, from any app, MTB3A’s portal and phone, the accountant or the reconcile job, oldest first, after the `seq` you last handled. Ids and a version only: re-read the business identity when the version is newer than yours. Delivery is at least once: an event stays in the feed until you pass a later `after`, which records it delivered. Scope `business:read`, the app’s service token. 404 while ONE_BUSINESS_IDENTITY is off.',
      security: [{ serviceToken: [] }],
      request: { params: ProviderParam, query: PartnerEventListQuerySchema },
      responses: {
        200: { description: 'The events', content: { 'application/json': { schema: PartnerEventPageSchema } } },
        401: errorResponse('SERVICE_UNAUTHORIZED'),
        403: errorResponse('INSUFFICIENT_SCOPE (business:read)'),
        404: errorResponse('Off on this server'),
        503: errorResponse('PARTNER_SERVICE_NOT_CONFIGURED'),
      },
    }),
    async (c) => {
      assertOn(c);
      const { provider } = c.req.valid('param');
      if (!partnerMayHold(provider, 'service', 'business:read')) throw new ApiError('INSUFFICIENT_SCOPE', 'This operation requires the "business:read" scope', { required: 'business:read' });
      const { after, limit } = c.req.valid('query');
      const at = c.get('now')();
      await options.beforeFeed?.(provider, at);
      const rows = await store.partnerEvents.feed(provider, { afterSeq: after, limit, at });
      const items = rows.map((r) => ({ seq: r.seq, type: r.type, profileId: r.organizationId, entityId: r.entityId, version: r.version, occurredAt: r.createdAt.toISOString() }));
      return c.json({ items, next: items.at(-1)?.seq ?? after }, 200);
    },
  );

  return app;
}
