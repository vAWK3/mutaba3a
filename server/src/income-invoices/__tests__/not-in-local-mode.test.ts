import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-507 (ADR-448 decision 3): the invoice inbox is hosted only. PORTAL_ROUTES was the list the signed-out portal ran in
 * the browser (gone, MUT-2548); it still mounts whatever the switches say, so it may not name the inbox.
 */
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(resolve(here, path), 'utf8');

describe('the invoice inbox is never part of PORTAL_ROUTES', () => {
  it('the route list never imports or mounts it', () => {
    expect(source('../../routes/portal-routes.ts')).not.toMatch(/income-invoices|incomeInvoice|invoiceInbox|income_invoice/i);
  });

  it('app.ts mounts it outside PORTAL_ROUTES, behind its switch', () => {
    const app = source('../../app.ts');
    expect(app).toMatch(/if \(deps\.invoiceInbox && deps\.receiptReading && deps\.attachments\)/);
    expect(app.indexOf('incomeInvoiceRoutes(store')).toBeGreaterThan(app.indexOf('for (const route of PORTAL_ROUTES)'));
  });
});
