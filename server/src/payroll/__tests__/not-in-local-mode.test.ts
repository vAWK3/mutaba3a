import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * MUT-992 (plan risk, ADR-097): PORTAL_ROUTES was the list the signed-out portal ran in the browser (gone,
 * MUT-2548); it still mounts whatever the switches say, so it may not name payroll, which is behind PAYROLL.
 */
const here = dirname(fileURLToPath(import.meta.url));
const source = (path: string) => readFileSync(resolve(here, path), 'utf8');

describe('payroll is never part of PORTAL_ROUTES', () => {
  it('the route list never imports or mounts payroll', () => {
    expect(source('../../routes/portal-routes.ts')).not.toMatch(/payroll/i);
  });
});
