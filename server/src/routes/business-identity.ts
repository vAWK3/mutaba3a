import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { COPY_FIELDS, copyChanges, issuerCopyOf, type CopyField } from '../business-identity/compose.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore } from '../repositories/ports.js';
import { INTEGRATION_PROVIDERS } from '../platform/partner-apps.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { openIdNumber } from '../tax-identity/service.js';
import { planReconcile, RECONCILE_FIELDS, type ReconcileField } from '../business-identity/reconcile.js';
import { EMPTY_TAX_IDENTITY, planTaxIdentityWrite } from '../tax-identity/plan-write.js';
import { countryRules } from '../jurisdictions/index.js';

/**
 * MUT-1962 (MUT-1949, ADR-554): the daily drift count. Every business profile with issuer details: does the issuer's
 * copy (legal name, dealer type, printed number, address, city) equal what the owners hold? One write path keeps them
 * equal; this proves it. Counts only, never a value or a profile id; a warning in the log when any drifted. Runs on the
 * store beneath the guard. ONE_BUSINESS_IDENTITY off → 404 (after the token).
 */
export const BUSINESS_IDENTITY_DRIFT_JOB_PATH = '/jobs/v1/business-identity/drift';
export const BUSINESS_IDENTITY_RECONCILE_JOB_PATH = '/jobs/v1/business-identity/reconcile';
const BATCH = 200;
/** MUT-1970: an unread partner event older than this counts its connection as lagging. */
const PARTNER_LAG_MS = 24 * 60 * 60 * 1000;

export const BusinessIdentityDriftSchema = z
  .object({
    checked: z.number().int().openapi({ description: 'Business profiles with issuer details.' }),
    drifted: z.number().int().openapi({ description: 'Of those, how many differ from their owners in any field.' }),
    byField: z.record(z.enum(COPY_FIELDS), z.number().int()).openapi({ description: 'Profiles that differ, per field.' }),
    partnersLagging: z
      .record(z.enum(INTEGRATION_PROVIDERS), z.number().int())
      .optional()
      .openapi({ description: 'MUT-1970 (ADR-557): per partner app, its connections holding a `business_identity.changed` older than a day that it has not read yet (its copy may be stale). Since 1.430.0-mut1970.' }),
  })
  .openapi('BusinessIdentityDrift');

const fieldCounts = z.record(z.enum(RECONCILE_FIELDS), z.number().int());

export const BusinessIdentityReconcileSchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'Business profiles with issuer details.' }),
    unchanged: z.number().int().openapi({ description: 'Already one identity: nothing to do.' }),
    changed: z.number().int().openapi({ description: 'Profiles written (or, in a dry run, that would be).' }),
    filled: fieldCounts.openapi({ description: 'Owner fields filled from the issuer details, per field.' }),
    toIssuer: fieldCounts.openapi({ description: 'Differences settled for the issuer’s value (what the latest document printed, or the later write).' }),
    toOwner: fieldCounts.openapi({ description: 'Differences settled for the owner’s value (the issuer details take the copy).' }),
    review: z.object({ count: z.number().int(), profileIds: z.array(z.string()) }).openapi({ description: 'Left untouched for Basel: the accountant changed the field after the latest document (D4), or the issuer’s value does not fit Business details’ rules.' }),
    stale: z.number().int().openapi({ description: 'Changed while the job ran; run it again.' }),
  })
  .openapi('BusinessIdentityReconcile');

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

export type BusinessIdentityReconcile = z.infer<typeof BusinessIdentityReconcileSchema>;

const zeroes = () => Object.fromEntries(RECONCILE_FIELDS.map((f) => [f, 0])) as Record<ReconcileField, number>;

/**
 * MUT-1963 (ADR-554 d7, D4): settle every business profile set up before one business identity (`planReconcile`), on the
 * store beneath the guard. A dry run (the default) writes nothing. A real run writes the owners and the issuer copy in one
 * transaction per profile, stamps no `fieldChanges`, sends nothing, and audits `business_identity.reconciled` with field
 * names only. Issued documents are only read. Safe to repeat: a second run finds nothing to change.
 */
export async function reconcileBusinessIdentities(store: Pick<LedgerStore, 'issuing' | 'audit'>, vault: SealedIdVault, options: { dryRun: boolean; now: Date; requestId?: string | null }): Promise<BusinessIdentityReconcile> {
  const out: BusinessIdentityReconcile = { dryRun: options.dryRun, checked: 0, unchanged: 0, changed: 0, filled: zeroes(), toIssuer: zeroes(), toOwner: zeroes(), review: { count: 0, profileIds: [] }, stale: 0 };
  const flag = (organizationId: string) => {
    out.review.count++;
    out.review.profileIds.push(organizationId);
  };
  let after: string | null = null;
  for (;;) {
    const rows = await store.issuing.identityRows(after, BATCH);
    for (const row of rows) {
      after = row.organizationId;
      if (!row.business) continue;
      out.checked++;
      const idNumber = openIdNumber(vault, row.identity);
      const plan = planReconcile(row, idNumber);
      if (plan.review.length > 0) flag(row.organizationId);
      let write;
      try {
        // The identity's own rules decide: a value that does not fit (a 51-number on a dealer) is Basel's to settle.
        write = Object.keys(plan.patch).length > 0 ? planTaxIdentityWrite(row.identity ?? EMPTY_TAX_IDENTITY, plan.patch, { digest: (id) => vault.digest(id), issuerExists: true, registrationNumbers: countryRules(row.issuer.country).taxIdentity.registrationNumbers }) : null;
      } catch {
        if (plan.review.length === 0) flag(row.organizationId);
        continue;
      }
      const values = write?.values ?? row.identity;
      const id = write && write.idNumber !== undefined ? (write.idNumber?.value ?? null) : idNumber;
      const copy = issuerCopyOf(values, id, plan.address ?? row.address, row.issuer.country);
      const touches = copyChanges(row.issuer, copy);
      if (!write && !plan.address && touches.length === 0) {
        if (plan.review.length === 0) out.unchanged++;
        continue;
      }
      out.changed++;
      for (const f of plan.filled) out.filled[f]++;
      for (const f of plan.toIssuer) out.toIssuer[f]++;
      for (const f of plan.toOwner) out.toOwner[f]++;
      if (options.dryRun) continue;
      const result = await store.issuing.reconcileIdentity(
        row.organizationId,
        { identity: write ? { values: write.values, ...(write.idNumber !== undefined ? { sealed: vault.columns(write.idNumber) } : {}), expectedVersion: row.identity?.version ?? null } : null, address: plan.address, copy },
        options.now,
      );
      if (result === 'stale') {
        out.stale++;
        continue;
      }
      const fields = [...plan.filled, ...plan.toIssuer, ...plan.toOwner];
      await store.audit.append({ organizationId: row.organizationId, actorType: 'SYSTEM', actorId: null, action: 'business_identity.reconciled', entityType: 'tax_identity', entityId: row.organizationId, metadata: { fields }, requestId: options.requestId ?? null });
    }
    if (rows.length < BATCH) break;
  }
  return out;
}

export function businessIdentityJobRoutes(options: { store: LedgerStore; vault: SealedIdVault; logger: Logger; enabled: boolean; reconcile?: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: BUSINESS_IDENTITY_RECONCILE_JOB_PATH,
      tags: ['Issuing'],
      summary: 'Settle profiles set up before one business identity (one-off; a dry run unless dryRun=false)',
      description: 'MUT-1963 (ADR-554 d7, D4). Per field, the owners (Business details, the profile address) and the issuer details are made one: an empty owner takes the issuer’s value; a difference keeps what the latest issued document printed, or without documents the later write; an owner field the accountant changed after the latest document is left for review. Counts only (and the review profiles’ ids), never a value. Issued documents are never changed. Safe to repeat. Runs before ONE_BUSINESS_IDENTITY is turned on; 404 while CLIENT_IDENTITY is off. Since 1.428.0-mut1963.',
      security: [{ jobToken: [] }],
      request: { query: z.object({ dryRun: z.enum(['true', 'false']).default('true').openapi({ description: 'false writes; anything else is a dry run.' }) }) },
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: BusinessIdentityReconcileSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('This is off on this server (CLIENT_IDENTITY)'),
      },
    }),
    async (c) => {
      if (!options.reconcile) throw new ApiError('NOT_FOUND', 'Not found');
      const result = await reconcileBusinessIdentities(options.store, options.vault, { dryRun: c.req.valid('query').dryRun !== 'false', now: c.get('now')(), requestId: c.get('requestId') });
      const { review, ...counts } = result;
      options.logger.info({ job: 'business-identity-reconcile', ...counts, review: review.count }, 'business identity reconcile');
      return c.json(result, 200);
    },
  );
  app.openapi(
    createRoute({
      method: 'post',
      path: BUSINESS_IDENTITY_DRIFT_JOB_PATH,
      tags: ['Issuing'],
      summary: 'Count business profiles whose printed identity differs from Business details (daily)',
      description: 'MUT-1962 (ADR-554). Read-only; counts only. Since 1.427.0-mut1962. MUT-1970 (ADR-557): also `partnersLagging`, per partner app the connections a day behind on `business_identity.changed`.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The counts', content: { 'application/json': { schema: BusinessIdentityDriftSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('This is off on this server (ONE_BUSINESS_IDENTITY)'),
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const counted = await countBusinessIdentityDrift(options.store, options.vault);
      // MUT-1970 (ADR-557): the apps' side, per connection: an event a day old and still unread.
      const partnersLagging = await options.store.partnerEvents.laggingConnections(new Date(c.get('now')().getTime() - PARTNER_LAG_MS));
      const result = { ...counted, partnersLagging };
      if (Object.values(partnersLagging).some((n) => n > 0)) options.logger.warn({ job: 'business-identity-drift', partnersLagging }, 'business identity drift: partner apps behind on business_identity.changed');
      if (result.drifted > 0) options.logger.warn({ job: 'business-identity-drift', ...result }, 'business identity drift: issuer details differ from Business details');
      else options.logger.info({ job: 'business-identity-drift', ...result }, 'business identity drift: none');
      return c.json(result, 200);
    },
  );
  return app;
}
