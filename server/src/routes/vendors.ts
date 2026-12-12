import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ListVendorsQuerySchema, VendorSuggestionListSchema } from '../schemas.js';
import { serializeVendorSuggestion } from '../serializers.js';
import { suggestVendors } from '../vendors/suggest.js';
import { errorResponses, validationResponse } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';


/**
 * /v1/vendors (MUT-254, ADR-183): the profile's vendors, saved automatically from every typed vendor. Read-only here:
 * a vendor is created or linked by the expense writes themselves. Session-only, in the expenses domain: Malafat's key
 * reaches none of it.
 */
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

  return app;
}
