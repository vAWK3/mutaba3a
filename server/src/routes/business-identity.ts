import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { COPY_FIELDS, copyChanges, issuerCopyOf, type CopyField } from '../business-identity/compose.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { openIdNumber } from '../tax-identity/service.js';

/**
 * MUT-1962 (MUT-1949, ADR-554): the daily drift count. Every business profile with issuer details: does the issuer's
 * copy (legal name, dealer type, printed number, address, city) equal what the owners hold? One write path keeps them
 * equal; this proves it. Counts only, never a value or a profile id; a warning in the log when any drifted. Runs on the
 * store beneath the guard. ONE_BUSINESS_IDENTITY off → 404 (after the token).
 */
export const BUSINESS_IDENTITY_DRIFT_JOB_PATH = '/jobs/v1/business-identity/drift';
const BATCH = 200;

export const BusinessIdentityDriftSchema = z
  .object({
    checked: z.number().int().openapi({ description: 'Business profiles with issuer details.' }),
    drifted: z.number().int().openapi({ description: 'Of those, how many differ from their owners in any field.' }),
    byField: z.record(z.enum(COPY_FIELDS), z.number().int()).openapi({ description: 'Profiles that differ, per field.' }),
  })
  .openapi('BusinessIdentityDrift');

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export interface BusinessIdentityDrift {
  checked: number;
  drifted: number;
  byField: Record<CopyField, number>;
}

/** The count itself, for the job and for tests. */
export async function countBusinessIdentityDrift(store: Pick<LedgerStore, 'issuing'>, vault: SealedIdVault): Promise<BusinessIdentityDrift> {
  const byField = Object.fromEntries(COPY_FIELDS.map((f) => [f, 0])) as Record<CopyField, number>;
  let checked = 0;
  let drifted = 0;
  let after: string | null = null;
  for (;;) {
    const rows = await store.issuing.identityRows(after, BATCH);
    for (const row of rows) {
      after = row.organizationId;
      if (!row.business) continue;
      checked++;
      const changed = copyChanges(row.issuer, issuerCopyOf(row.identity, openIdNumber(vault, row.identity), row.address, row.issuer.country));
      if (changed.length === 0) continue;
      drifted++;
      for (const f of changed) byField[f]++;
    }
    if (rows.length < BATCH) break;
  }
  return { checked, drifted, byField };
}

export function businessIdentityJobRoutes(options: { store: LedgerStore; vault: SealedIdVault; logger: Logger; enabled: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: BUSINESS_IDENTITY_DRIFT_JOB_PATH,
      tags: ['Issuing'],
      summary: 'Count business profiles whose printed identity differs from Business details (daily)',
      description: 'MUT-1962 (ADR-554). Read-only; counts only. Since 1.427.0-mut1962.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The counts', content: { 'application/json': { schema: BusinessIdentityDriftSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('This is off on this server (ONE_BUSINESS_IDENTITY)'),
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const result = await countBusinessIdentityDrift(options.store, options.vault);
      if (result.drifted > 0) options.logger.warn({ job: 'business-identity-drift', ...result }, 'business identity drift: issuer details differ from Business details');
      else options.logger.info({ job: 'business-identity-drift', ...result }, 'business identity drift: none');
      return c.json(result, 200);
    },
  );
  return app;
}
