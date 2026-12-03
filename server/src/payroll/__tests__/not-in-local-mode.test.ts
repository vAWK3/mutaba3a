import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-992 (plan risk, ADR-097): the signed-out portal runs the server's PORTAL_ROUTES and meRoutes in the browser
 * (src/hosted/local/createLocalApp.ts). Payroll is hosted only: neither that route list nor the local app may name it,
 * so a signed-out portal never holds employees (and /v1/me's `payroll` needs the hosted server's PAYROLL).
 */
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(resolve(here, path), 'utf8');

describe('payroll is never part of the signed-out portal', () => {
  it('PORTAL_ROUTES and the local app never import or mount payroll', () => {
    expect(source('../../routes/portal-routes.ts')).not.toMatch(/payroll/i);
    expect(source('../../../../src/hosted/local/createLocalApp.ts')).not.toMatch(/payroll/i);
  });
});
