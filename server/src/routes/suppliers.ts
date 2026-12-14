import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { decodeSupplierCursor, encodeSupplierCursor } from '../expenses/cursor.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ListSuppliersQuerySchema, SupplierPageSchema } from '../schemas.js';
import { vendorNameKey } from '../vendors/keys.js';
import { errorResponses, validationResponse } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';

/**
 * /v1/suppliers (MUT-1990, epic MUT-1986, ADR-562): the profile's suppliers with their expense counts, for the phone's
 * Expenses > Suppliers tab. Read-only; a supplier is created or linked by the expense writes themselves (vendors.ts).
 * Session only, in the expenses domain. The role narrowing is the store guard's, as for the expense list: the counts
 * are of the expenses the caller may see.
 */
export function supplierRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/suppliers',
      tags: ['Expenses'],
      summary: 'The profile’s suppliers with expense counts, newest expense first',
      description:
        'Suppliers with at least one live expense on this profile, each with its expense count and the date of its newest expense; newest first, ties by supplier id. Counts are of the expenses the caller may see: a submitter’s own, an accountant’s with a receipt. An expense that carries only a typed vendor and no linked supplier is not listed. Read-only. Since 1.435.0-mut1990.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListSuppliersQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: SupplierPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const nameKey = q.q ? vendorNameKey(q.q) : '';
      const page = await store.expenses.supplierSummaries(organization.id, {}, { limit: q.limit, cursor: q.cursor ? decodeSupplierCursor(q.cursor) : null, nameKey: nameKey || null });
      return c.json({ items: page.items, nextCursor: page.nextCursor ? encodeSupplierCursor(page.nextCursor) : null }, 200);
    },
  );

  return app;
}
