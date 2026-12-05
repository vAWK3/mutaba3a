import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-507 (ADR-446 decision 3): the invoice inbox is hosted only. The signed-out portal runs the server's PORTAL_ROUTES
 * in the browser (src/hosted/local/createLocalApp.ts), and there it has no files and no OCR: neither that route list
 * nor the local app may name the inbox, so a signed-out portal never holds an inbox item.
 */
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(resolve(here, path), 'utf8');

describe('the invoice inbox is never part of the signed-out portal', () => {
  it('PORTAL_ROUTES and the local app never import or mount it', () => {
    for (const file of ['../../routes/portal-routes.ts', '../../../../src/hosted/local/createLocalApp.ts']) {
      expect(source(file), file).not.toMatch(/income-invoices|incomeInvoice|invoiceInbox|income_invoice/i);
    }
  });

  it('app.ts mounts it outside PORTAL_ROUTES, behind its switch', () => {
    const app = source('../../app.ts');
    expect(app).toMatch(/if \(deps\.invoiceInbox && deps\.receiptReading && deps\.attachments\)/);
    expect(app.indexOf('incomeInvoiceRoutes(store')).toBeGreaterThan(app.indexOf('for (const route of PORTAL_ROUTES)'));
  });
});
