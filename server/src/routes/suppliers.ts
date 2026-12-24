import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { decodeSupplierCursor, encodeSupplierCursor } from '../expenses/cursor.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ListSuppliersQuerySchema, SupplierOverviewPageSchema, SupplierOverviewQuerySchema, SupplierPageSchema } from '../schemas.js';
import { todayFor } from '../agreements/compose.js';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { isBusinessProfile } from '../personal-profile.js';
import { supplierMoney, supplierRows } from '../vendors/overview.js';
import { vendorNameKey } from '../vendors/keys.js';
import { errorResponses, validationResponse } from './shared.js';
import { PERSON, PERSON_OR_MALAFAT } from './security.js';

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

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/suppliers/overview',
      tags: ['Expenses'],
      summary: 'Every supplier with what is to pay and what was spent this year, most spent first',
      description:
        'MUT-2551: every supplier of the profile, one without expenses included. Money is per currency, never summed across; the order compares the profile’s currency first. `toPay` is what is left on open bills (business profiles). A submitter is refused (403); an accountant gets the suppliers with a receipted expense or an open bill. Since 1.581.0-mut2551.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: SupplierOverviewQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: SupplierOverviewPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, firmRole, access } = sessionAuth(c);
      if (firmRole === 'SUBMITTER') throw roleNotPermitted(firmRole, { action: 'suppliers.overview' });
      const q = c.req.valid('query');
      const year = todayFor(organization, c.get('now')()).slice(0, 4);
      const [everyVendor, spent, bills, evidenced] = await Promise.all([
        store.vendors.listWithNames(organization.id),
        store.expenses.spentByVendor(organization.id, { from: `${year}-01-01`, to: `${year}-12-31` }),
        isBusinessProfile(organization) ? store.bills.openBills(organization.id) : Promise.resolve([]),
        // The store narrows an accountant's expenses to the receipted ones, whatever the year.
        access === 'accountant' ? store.expenses.spentByVendor(organization.id, {}) : null,
      ]);
      // An accountant sees a supplier only through a receipted expense or an open bill, as in GET /v1/suppliers.
      const seen = evidenced && new Set([...evidenced, ...bills].map((r) => r.vendorId));
      const vendors = seen ? everyVendor.filter((v) => seen.has(v.id)) : everyVendor;
      const key = q.q ? vendorNameKey(q.q) : '';
      const typed = q.q?.toLocaleLowerCase() ?? '';
      const rows = supplierRows(vendors, spent, bills, organization.defaultCurrency).filter(
        (row) =>
          (!typed || row.vendor.canonicalName.toLocaleLowerCase().includes(typed) || (!!key && row.vendor.nameKeys.some((n) => n.includes(key))) || !!row.vendor.registrationNo?.includes(typed)) &&
          (q.filter !== 'to-pay' || row.toPay.size > 0) &&
          (!q.categoryId || row.vendor.lastCategoryId === q.categoryId),
      );
      const start = q.cursor ? Number(q.cursor) : 0;
      const items = rows.slice(start, start + q.limit).map((row) => ({ vendorId: row.vendor.id, name: row.vendor.canonicalName, categoryId: row.vendor.lastCategoryId, expenseCount: row.expenseCount, spentThisYear: supplierMoney(row.spent), toPay: supplierMoney(row.toPay) }));
      return c.json({ items, nextCursor: start + q.limit < rows.length ? String(start + q.limit) : null, total: vendors.length }, 200);
    },
  );

  return app;
}
