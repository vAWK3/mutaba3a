import { isCountryCode } from '../countries.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';
import { CreateVendorRequestSchema, ListVendorsQuerySchema, UpdateVendorRequestSchema, VendorDetailSchema, VendorIdParamSchema, VendorSuggestionListSchema } from '../schemas.js';
import { ApiError } from '../errors.js';
import { serializeVendorSuggestion } from '../serializers.js';
import { suggestVendors } from '../vendors/suggest.js';
import { validationError } from '../agreements/compose.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { PERSON, PERSON_OR_MALAFAT } from './security.js';
import { roleNotPermitted } from '../auth/firm-roles.js';


/**
 * /v1/vendors (MUT-254, ADR-183): the profile's vendors, saved automatically from every typed vendor. A vendor is created or linked
 * by the expense writes themselves, and since MUT-2551 added by hand (POST). Session-only, in the expenses domain: Malafat's key
 * reaches none of it.
 */
/** MUT-2890: a country takes a supplier out of the VAT file, so only a real one is stored. */
function assertCountry(country: string | null | undefined): void {
  if (country && !isCountryCode(country)) throw new ApiError('VALIDATION_FAILED', 'Not a country code (ISO 3166-1, two letters)', { field: 'country', reason: 'COUNTRY_INVALID' });
}

export function vendorRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/vendors',
      tags: ['Expenses'],
      summary: 'Vendor suggestions for what was typed (the typeahead)',
      description:
        'Names (a vendor’s own or an alias) that start with the query rank first, then names that contain it, then near-misses (similar spelling, at least 60%); one row per vendor, best name first. Matching ignores case, spacing, punctuation, Arabic letter forms and diacritics, and a trailing legal suffix (Ltd, Inc, בע״מ, ش.م.م …). Empty q: the most recently used; with any of `on`, `amountMinor`, `currency` (MUT-1029) ranked for the entry’s date, hour (today only), weekday and amount once the profile has 8+ vendor expenses in the last year (`ranking: context`). Typed q with context: matching first, the context score breaks ties. Each vendor carries its suggested category and usual amount. Suggestions only: saving an expense matches its vendor exactly.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListVendorsQuerySchema },
      responses: { 200: { description: 'Suggestions', content: { 'application/json': { schema: VendorSuggestionListSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const { q, limit, on, amountMinor, currency } = c.req.valid('query');
      const hasContext = on !== undefined || amountMinor !== undefined || currency !== undefined;
      const context = hasContext ? { ...(on !== undefined ? { on } : {}), ...(amountMinor !== undefined ? { amountMinor: BigInt(amountMinor) } : {}), ...(currency !== undefined ? { currency } : {}) } : null;
      const result = await suggestVendors(store, organization.id, { q: q ?? '', limit, context, timezone: organization.timezone, now: c.get('now')() });
      const firm = isBusinessProfile(organization);
      return c.json({ items: result.items.map((hit) => serializeVendorSuggestion(hit, firm)), ranking: result.ranking }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/vendors/{vendorId}',
      tags: ['Expenses'],
      summary: 'One vendor: its name, tax ID, contact and default category (MUT-2251)',
      description: 'The vendor page\'s details. Its expenses are `GET /v1/expenses?vendorId=`. 404 for a vendor this profile does not have. Since 1.495.0-mut2252.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: VendorIdParamSchema },
      responses: { 200: { description: 'The vendor', content: { 'application/json': { schema: VendorDetailSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const vendor = await store.vendors.getById(organization.id, c.req.valid('param').vendorId);
      if (!vendor) throw new ApiError('NOT_FOUND', 'No such vendor');
      return c.json({ id: vendor.id, name: vendor.canonicalName, registrationNo: vendor.registrationNo, phone: vendor.phone, email: vendor.email, country: vendor.country, lastCategoryId: vendor.lastCategoryId, version: vendor.version }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/vendors/{vendorId}',
      tags: ['Expenses'],
      summary: 'Set a supplier\'s country',
      description: 'MUT-2890: the person says where the supplier is; null takes it back. A supplier outside IL is left out of the input lines of the detailed VAT file. A submitter is refused (403).',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: VendorIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateVendorRequestSchema } } } },
      responses: { 200: { description: 'Saved', content: { 'application/json': { schema: VendorDetailSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, firmRole } = sessionAuth(c);
      if (firmRole === 'SUBMITTER') throw roleNotPermitted(firmRole, { action: 'suppliers.create' });
      const { country } = c.req.valid('json');
      assertCountry(country);
      const vendor = await store.vendors.setCountry(organization.id, c.req.valid('param').vendorId, country, c.get('now')());
      if (!vendor) throw new ApiError('NOT_FOUND', 'No such vendor');
      return c.json({ id: vendor.id, name: vendor.canonicalName, registrationNo: vendor.registrationNo, phone: vendor.phone, email: vendor.email, country: vendor.country, lastCategoryId: vendor.lastCategoryId, version: vendor.version }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/vendors',
      tags: ['Expenses'],
      summary: 'Add a supplier',
      description:
        'MUT-2551: a supplier added by hand. Matched as a typed vendor is on an expense: its registration number, then its name. An existing one is returned (200) with only its missing details filled; a new one is 201. A submitter is refused (403). 422 VENDOR_NAME_EMPTY when the name is only punctuation. Since 1.581.0-mut2551.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: CreateVendorRequestSchema } } } },
      responses: {
        200: { description: 'It was already there', content: { 'application/json': { schema: VendorDetailSchema } } },
        201: { description: 'Added', content: { 'application/json': { schema: VendorDetailSchema } } },
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, firmRole } = sessionAuth(c);
      if (firmRole === 'SUBMITTER') throw roleNotPermitted(firmRole, { action: 'suppliers.create' });
      const body = c.req.valid('json');
      assertCountry(body.country);
      const before = (body.registrationNo ? await store.vendors.findByRegistration(organization.id, body.registrationNo) : null) ?? (await store.vendors.findByName(organization.id, body.name));
      const vendor = await store.vendors.resolve({ organizationId: organization.id, name: body.name, registrationNo: body.registrationNo ?? null, phone: body.phone ?? null, email: body.email ?? null, country: body.country ?? null }, c.get('now')());
      if (!vendor) throw validationError('VENDOR_NAME_EMPTY', 'The name has no letters or digits', { field: 'name' });
      const view = { id: vendor.id, name: vendor.canonicalName, registrationNo: vendor.registrationNo, phone: vendor.phone, email: vendor.email, country: vendor.country, lastCategoryId: vendor.lastCategoryId, version: vendor.version };
      return before ? c.json(view, 200) : c.json(view, 201);
    },
  );

  return app;
}
