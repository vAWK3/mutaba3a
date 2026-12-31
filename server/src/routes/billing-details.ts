import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import type { BillingDetailsInput, BillingDetailsRecord } from '../billing-details/records.js';
import { countryLocked } from '../business-identity/country.js';
import { isCountryCode } from '../countries.js';
import { ApiError } from '../errors.js';
import { assertLive, CORE_LIVE } from '../issuing/jurisdictions.js';
import { hasPack } from '../jurisdictions/index.js';
import { isBusinessProfile, ownedProfileOf } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema, SaveBillingDetailsRequestSchema } from '../schemas.js';
import { expectedVersionOf } from './tax-identity.js';

/**
 * MUT-2418 (ADR-785): a business's own billing address. Its country is the business's jurisdiction, asked and never
 * defaulted. Nothing reads it yet: issuing still follows the issuer details until MUT-2419. Owners and co-owners only.
 */
const BASE = '/v1/profiles/{profileId}/billing-details';
const HONO_BASE = '/v1/profiles/:profileId/billing-details';
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
export const BILLING_DETAILS_ENDPOINTS: ReadonlySet<string> = new Set([`GET ${HONO_BASE}`, `PUT ${HONO_BASE}`]);
const SINCE = ' MUT-2418 (ADR-785). Additive since 1.653.0-mut2418.';

const BillingDetailsSchema = z
  .object({
    legalName: z.string().nullable(),
    line1: z.string().nullable(),
    city: z.string().nullable(),
    postalCode: z.string().nullable(),
    country: z.string().nullable().openapi({ description: 'Null = not known; never read it as a default country' }),
    taxNumber: z.string().nullable(),
    confirmedAt: z.string().datetime().nullable().openapi({ description: 'Null = prepared for the owner to confirm, or nothing saved' }),
    countryLocked: z.boolean().openapi({ description: 'True from the first issued document: the country no longer changes' }),
    version: z.number().int(),
  })
  .openapi('BillingDetails');

const serialize = (r: BillingDetailsRecord | null): z.infer<typeof BillingDetailsSchema> => ({
  legalName: r?.legalName ?? null,
  line1: r?.addressLine1 ?? null,
  city: r?.city ?? null,
  postalCode: r?.postalCode ?? null,
  country: r?.country ?? null,
  taxNumber: r?.taxNumber ?? null,
  confirmedAt: r?.confirmedAt?.toISOString() ?? null,
  countryLocked: Boolean(r?.countryLockedAt),
  version: r?.version ?? 0,
});

/**
 * What a client sent, as it is stored; the country is checked here, never defaulted. While core issuing is off (`live`
 * lacks CORE), a country with no rules of its own is refused: a business confirmed there could issue nothing.
 */
export function assertCountryUsable(country: string, live: readonly string[]): void {
  if (!isCountryCode(country)) throw new ApiError('VALIDATION_FAILED', 'Not a country code (ISO 3166-1, two letters)', { field: 'country', reason: 'COUNTRY_INVALID' });
  if (!live.includes(CORE_LIVE) && !hasPack(country)) assertLive(live, country);
}

export function billingDetailsOf(body: z.infer<typeof SaveBillingDetailsRequestSchema>, live: readonly string[]): BillingDetailsInput {
  assertCountryUsable(body.country, live);
  return { legalName: body.legalName, addressLine1: body.line1, city: body.city, postalCode: body.postalCode ?? null, country: body.country, taxNumber: body.taxNumber ?? null };
}

const FIELDS = ['legalName', 'addressLine1', 'city', 'postalCode', 'country', 'taxNumber'] as const satisfies readonly (keyof BillingDetailsInput)[];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const DOOR_ERRORS = { 403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'), 404: errorResponse('No such business profile for you (a personal profile has no billing details)') };
const ok = (description: string) => ({ description, content: { 'application/json': { schema: BillingDetailsSchema } } });

export function billingDetailsRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Billing details'];

  async function door(userId: string, profileId: string) {
    const organization = await ownedProfileOf(store, userId, profileId);
    if (!isBusinessProfile(organization)) throw new ApiError('NOT_FOUND', 'Profile not found');
    return organization;
  }

  app.openapi(
    createRoute({
      method: 'get', path: BASE, tags, security: SESSION_ONLY,
      summary: 'The business’s billing details',
      description: `Owners and co-owners. All null with version 0 until something is prepared or saved.${SINCE}`,
      request: { params: ProfileIdParamSchema },
      responses: { 200: ok('The billing details'), ...DOOR_ERRORS },
    }),
    async (c) => {
      const organization = await door(c.get('identity').user.id, c.req.valid('param').profileId);
      return c.json(serialize(await store.billingDetails.get(organization.id)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put', path: BASE, tags, security: SESSION_ONLY,
      summary: 'Save and confirm the business’s billing details',
      description: `Owners and co-owners. If-Match: the version read (absent, or 0, when it was 0). The country can't change after the first issued document.${SINCE}`,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: SaveBillingDetailsRequestSchema } } } },
      responses: {
        200: ok('Saved and confirmed'),
        ...DOOR_ERRORS,
        409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH (details.currentVersion) | COUNTRY_LOCKED (details.field country)'),
        422: errorResponse('VALIDATION_FAILED, details.reason COUNTRY_INVALID | JURISDICTION_NOT_LIVE (a country with no rules of its own, while core issuing is off), details.field'),
      },
    }),
    async (c) => {
      const userId = c.get('identity').user.id;
      const organization = await door(userId, c.req.valid('param').profileId);
      const body = c.req.valid('json');
      const details = billingDetailsOf(body, c.get('invoicingJurisdictions'));
      const before = await store.billingDetails.get(organization.id);
      const result = await store.billingDetails.save({ organizationId: organization.id, details, expectedVersion: expectedVersionOf(c) ?? 0, userId, at: c.get('now')() });
      if (result.kind === 'stale') throw new ApiError('CONFLICT', 'The billing details changed since they were read', { reason: 'VERSION_MISMATCH', currentVersion: result.record?.version ?? 0 });
      if (result.kind === 'country_locked') throw countryLocked();
      const fields = FIELDS.filter((f) => (before?.[f] ?? null) !== details[f]);
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: userId, action: 'billing_details.confirmed', entityType: 'billing_details', entityId: organization.id, metadata: { fields, country: details.country }, requestId: c.get('requestId') });
      return c.json(serialize(result.record), 200);
    },
  );

  return app;
}
