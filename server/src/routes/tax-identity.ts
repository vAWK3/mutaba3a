import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';
import { TaxIdentityBackfillSummarySchema, TaxIdentityIdNumberSchema, TaxIdentitySchema, UpdateTaxIdentityRequestSchema } from '../tax-identity/schemas.js';
import { backfillColumns, openIdNumber, ownerTaxIdentityDoor, serializeTaxIdentity, smallBusinessFor, writeTaxIdentity } from '../tax-identity/service.js';

/**
 * MUT-1406 (epic MUT-1400, ADR-474): a business profile's tax identity through the owner's door (owners and co-owners;
 * a firm's bookkeeper or submitter is 403 NOT_OWNER; anyone else, an accountant included, 404 as payroll's door):
 *
 *     GET  /v1/profiles/{profileId}/tax-identity             the identity (the ID number as its last 4)
 *     PUT  /v1/profiles/{profileId}/tax-identity             edit (If-Match: the version; absent creates)
 *     GET  /v1/profiles/{profileId}/tax-identity/id-number   the full ID number (audited tax_identity.id_revealed)
 *     POST /v1/profiles/{profileId}/tax-identity/later       the owner chose Later on the business-type question
 *     POST /v1/profiles/{profileId}/tax-identity/seen        the owner opened Business details (clears changedByAccountant)
 *
 * Sessions only: an API key, an MCP agent and Malafat's key never reach it (and the store's `sessionOnly` class refuses
 * them again). CLIENT_IDENTITY off: every route answers 404 before authentication (the dark-launch gate, app.ts).
 * Request bodies are never logged (logger.ts redacts `idNumber`; the access log keeps no body).
 */
const BASE = '/v1/profiles/{profileId}/tax-identity';
const HONO_BASE = '/v1/profiles/:profileId/tax-identity';
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1406 (ADR-474). Additive since 1.327.0-mut1406.';
const DOOR_ERRORS = {
  403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER (a firm’s bookkeeper or submitter)'),
  404: errorResponse('No such business profile for you, or this is off on this server (CLIENT_IDENTITY)'),
};

export const TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  `GET ${HONO_BASE}`,
  `PUT ${HONO_BASE}`,
  `GET ${HONO_BASE}/id-number`,
  `POST ${HONO_BASE}/later`,
  `POST ${HONO_BASE}/seen`,
]);
export const TAX_IDENTITY_BACKFILL_JOB_PATH = '/jobs/v1/tax-identity/backfill-ids';
/** Every endpoint this file adds: CLIENT_IDENTITY off answers 404 for each, before authentication. */
export const TAX_IDENTITY_ENDPOINTS: ReadonlySet<string> = TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES;

function expectedVersionOf(c: Context<AppEnv>): number | null {
  const header = c.req.header('if-match');
  if (header === undefined) return null;
  const version = Number(header.trim().replace(/^"|"$/g, ''));
  if (!Number.isInteger(version) || version < 0) throw new ApiError('VALIDATION_FAILED', 'If-Match must be a version number', { field: 'If-Match' });
  return version;
}

export function taxIdentityRoutes(options: { store: LedgerStore; vault: SealedIdVault }): OpenAPIHono<AppEnv> {
  const { store, vault } = options;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Tax identity'];

  async function door(c: Context<AppEnv>, profileId: string) {
    const { user } = c.get('identity');
    return { organization: await ownerTaxIdentityDoor(store, user.id, profileId), userId: user.id };
  }

  const audit = (c: Context<AppEnv>, organizationId: string, userId: string, action: string, metadata: Record<string, string | string[]>) =>
    store.audit.append({ organizationId, actorType: 'USER', actorId: userId, action, entityType: 'tax_identity', entityId: organizationId, metadata, requestId: c.get('requestId') });

  app.openapi(
    createRoute({
      method: 'get',
      path: BASE,
      tags,
      summary: 'The business profile’s tax identity',
      description: `Owners and co-owners. All null with version 0 until something is saved. The ID number appears as its last 4; \`changedByAccountant\` names the registration fields the accountant changed since the owner last opened Business details. \`smallBusiness\` carries today's small-business track figures (cap and taxable share) from the jurisdiction pack, for the track's copy.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The tax identity', content: { 'application/json': { schema: TaxIdentitySchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization } = await door(c, c.req.valid('param').profileId);
      const [record, smallBusiness] = await Promise.all([store.taxIdentities.get(organization.id), smallBusinessFor(store, organization.id, c.get('now')())]);
      return c.json(serializeTaxIdentity(record, { door: 'owner', smallBusiness }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: BASE,
      tags,
      summary: 'Edit the business profile’s tax identity',
      description: `Owners and co-owners. If-Match: the version read (absent, or 0, when nothing is saved yet). A field left out keeps its value; null clears it. A company’s income-tax track is COMPANY. When invoicing is set up, the legal name and business type are also written to the business details printed on documents, in the same write (a partnership prints as a licensed dealer). Each registration field changed is recorded with who changed it and when (\`fieldChanges\`). Audited tax_identity.updated with the field names only.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateTaxIdentityRequestSchema } } } },
      responses: {
        200: { description: 'Saved; `warnings` may name WITHHOLDING_FILE_UNUSUAL', content: { 'application/json': { schema: TaxIdentitySchema } } },
        ...DOOR_ERRORS,
        409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH (details.currentVersion)'),
        422: errorResponse('VALIDATION_FAILED, details.reason TAX_ID_INVALID | ID_NUMBER_INVALID | WITHHOLDING_FILE_INVALID | FIELD_NOT_FOR_TYPE | ISSUER_FIELD_REQUIRED, details.field'),
      },
    }),
    async (c) => {
      const { organization, userId } = await door(c, c.req.valid('param').profileId);
      const now = c.get('now')();
      const written = await writeTaxIdentity(store, vault, { organization, userId, by: 'OWNER', patch: c.req.valid('json'), expectedVersion: expectedVersionOf(c), now });
      if (written.changedFields.length > 0) await audit(c, organization.id, userId, 'tax_identity.updated', { fields: written.changedFields, as: 'owner' });
      return c.json(serializeTaxIdentity(written.record, { door: 'owner', warnings: written.warnings, smallBusiness: await smallBusinessFor(store, organization.id, now) }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BASE}/id-number`,
      tags,
      summary: 'The full ID number',
      description: `Owners and co-owners. Every read is audited (tax_identity.id_revealed, without the number).${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The number, or null', content: { 'application/json': { schema: TaxIdentityIdNumberSchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization, userId } = await door(c, c.req.valid('param').profileId);
      const idNumber = openIdNumber(vault, await store.taxIdentities.get(organization.id));
      if (idNumber !== null) await audit(c, organization.id, userId, 'tax_identity.id_revealed', { as: 'owner' });
      return c.json({ idNumber }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${BASE}/later`,
      tags,
      summary: 'Answer the business-type question later',
      description: `Owners and co-owners. /v1/me shows the profile LATER until the business type (and, for a licensed or exempt dealer, the income-tax track) is given.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The tax identity', content: { 'application/json': { schema: TaxIdentitySchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization } = await door(c, c.req.valid('param').profileId);
      const now = c.get('now')();
      const [record, smallBusiness] = await Promise.all([store.taxIdentities.markLater(organization.id, now), smallBusinessFor(store, organization.id, now)]);
      return c.json(serializeTaxIdentity(record, { door: 'owner', smallBusiness }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${BASE}/seen`,
      tags,
      summary: 'The owner opened Business details',
      description: `Owners and co-owners. Clears \`changedByAccountant\` until the accountant changes something again.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 204: { description: 'Stamped' }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization } = await door(c, c.req.valid('param').profileId);
      await store.taxIdentities.markOwnerSeen(organization.id, c.get('now')());
      return c.body(null, 204);
    },
  );

  return app;
}

/**
 * MUT-1406 AC 2: the one-off job that seals a person's business number (the issuer number of a licensed or exempt
 * dealer, not 51, 52 or 58) as the profile's ID number, on the store beneath the guard. Safe to repeat: a row that has an
 * ID or a company number is left alone. Counts only in its answer and the log. CLIENT_IDENTITY off → 404 (after the token).
 */
const BACKFILL_BATCH = 200;

export function taxIdentityJobRoutes(options: { store: LedgerStore; vault: SealedIdVault; logger: Logger; enabled: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: TAX_IDENTITY_BACKFILL_JOB_PATH,
      tags: ['Tax identity'],
      summary: 'Seal the backfilled ID numbers (one-off, after the MUT-1406 migration)',
      description: `Run once after the migration; safe to repeat. Counts only, never a number.${SINCE}`,
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'The run’s counts', content: { 'application/json': { schema: TaxIdentityBackfillSummarySchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        404: errorResponse('This is off on this server (CLIENT_IDENTITY)'),
      },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const now = c.get('now')();
      let sealed = 0;
      let skipped = 0;
      let after: string | null = null;
      for (;;) {
        const rows = await options.store.taxIdentities.listIdBackfill(after, BACKFILL_BATCH);
        for (const row of rows) {
          after = row.organizationId;
          const columns = backfillColumns(options.vault, row.vatId);
          if (columns && (await options.store.taxIdentities.setBackfilledId(row.organizationId, columns, now))) sealed++;
          else skipped++;
        }
        if (rows.length < BACKFILL_BATCH) break;
      }
      options.logger.info({ job: 'tax-identity-backfill-ids', sealed, skipped }, 'tax identity ID numbers backfilled');
      return c.json({ sealed, skipped }, 200);
    },
  );
  return app;
}
