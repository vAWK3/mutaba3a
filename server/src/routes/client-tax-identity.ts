import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import type { Mailer, TaxIdentityMailField } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { AccountantGrantRecord, LedgerStore } from '../repositories/ports.js';
import { deskOfGrant } from '../client-records/service.js';
import type { DeskKey } from '../client-records/records.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';
import { accountantTaxIdentityDoor, serializeClientTaxIdentity } from '../tax-identity/accountant.js';
import { notifyOwnersTaxIdentityChanged } from '../tax-identity/changed-mail.js';
import { ClientTaxIdentitySchema, TaxIdentityIdNumberSchema, UpdateTaxIdentityRequestSchema } from '../tax-identity/schemas.js';
import { openIdNumber, writeTaxIdentity } from '../tax-identity/service.js';
import { expectedVersionOf } from './tax-identity.js';

/**
 * MUT-1410 (epic MUT-1400, ADR-474 d5): a client's tax identity through the accountant's door. Session only, no
 * X-Mutaba3a-Profile; the client is named in the path and must be an ACTIVE grant of the caller, readable under the
 * Accountant plan (else one 404; 402 past the free client books), and a business profile:
 *
 *     GET  /v1/clients/{profileId}/tax-identity             the identity, with `changedByClient`
 *     PUT  /v1/clients/{profileId}/tax-identity             edit (If-Match), recorded as the accountant's; the owners are mailed
 *     GET  /v1/clients/{profileId}/tax-identity/id-number   the full ID number (audited tax_identity.id_revealed, as accountant)
 *     POST /v1/clients/{profileId}/tax-identity/seen        the accountant opened the client (clears changedByClient, for them only)
 *
 * No approve step (Basel, 2026-12-08). An accountant credential on the owner's door (/v1/profiles/{id}/tax-identity) stays
 * 404, and the profile guard still refuses every profile write by an accountant (ADR-245). CLIENT_IDENTITY off: every
 * route answers 404 before authentication (app.ts). Request bodies are never logged (logger.ts redacts `idNumber`).
 */
const BASE = '/v1/clients/{profileId}/tax-identity';
const HONO_BASE = '/v1/clients/:profileId/tax-identity';
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1410 (ADR-474). Additive since 1.331.0-mut1410.';
const DOOR_ERRORS = {
  402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
  404: errorResponse('Not one of your clients, not a business profile, or this is off on this server (CLIENT_IDENTITY)'),
};

export const CLIENT_TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([`GET ${HONO_BASE}`, `PUT ${HONO_BASE}`, `GET ${HONO_BASE}/id-number`, `POST ${HONO_BASE}/seen`]);
/** Every endpoint this file adds: CLIENT_IDENTITY off answers 404 for each, before authentication. */
export const CLIENT_TAX_IDENTITY_ENDPOINTS: ReadonlySet<string> = CLIENT_TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES;

export interface ClientTaxIdentityRouteOptions {
  store: LedgerStore;
  /** The store beneath every guard: the plan check and the owner mail read it (as the VAT periods' routes). */
  baseStore: LedgerStore;
  vault: SealedIdVault;
  accountantPlan?: AccountantPlanConfig;
  mail?: { mailer: Mailer; logger: Logger; settings: SessionSettings };
}

export function clientTaxIdentityRoutes(options: ClientTaxIdentityRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, vault } = options;
  const plan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Client tax identity'];

  const door = (c: Context<AppEnv>, profileId: string) => accountantTaxIdentityDoor(store, baseStore, plan, c.get('identity').user.id, profileId, c.get('now')(), c.get('accountantOffice'));
  // MUT-1547: the stamp lives on the desk's record (the grant's office while ACCOUNTANT_OFFICE is on).
  const deskOf = (c: Context<AppEnv>, actor: { userId: string; grant: AccountantGrantRecord }) => deskOfGrant(actor.userId, actor.grant, c.get('accountantOffice'));
  const seenAtOf = async (key: DeskKey, profileId: string) => (await store.clientRecords.get(key, profileId))?.identitySeenAt ?? null;
  const audit = (c: Context<AppEnv>, organizationId: string, userId: string, action: string, metadata: Record<string, string | string[]>) =>
    store.audit.append({ organizationId, actorType: 'USER', actorId: userId, action, entityType: 'tax_identity', entityId: organizationId, metadata: { ...metadata, as: 'accountant' }, requestId: c.get('requestId') });

  app.openapi(
    createRoute({
      method: 'get',
      path: BASE,
      tags,
      summary: 'A client’s tax identity',
      description: `The identity as the owner sees it (the ID number as its last 4; all null with version 0 until something is saved), plus \`changedByClient\`: the registration fields the client changed since you last opened this client.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The tax identity', content: { 'application/json': { schema: ClientTaxIdentitySchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const actor = await door(c, c.req.valid('param').profileId);
      const { organization, grant } = actor;
      const [record, seenAt] = await Promise.all([store.taxIdentities.get(organization.id), seenAtOf(deskOf(c, actor), organization.id)]);
      return c.json(serializeClientTaxIdentity(record, seenAt, grant), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: BASE,
      tags,
      summary: 'Edit a client’s tax identity',
      description: `The owner’s rules (If-Match: the version read, absent when it is 0; a field left out keeps its value, null clears it; the same 422 reasons). Each registration field changed is recorded as yours (\`fieldChanges\` by ACCOUNTANT): the owner sees it marked until they open Business details, and every owner gets one mail naming the fields changed (never a value), unless they turned accountant notices off. A save that changes nothing sends nothing. Audited tax_identity.updated with the field names only.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateTaxIdentityRequestSchema } } } },
      responses: {
        200: { description: 'Saved; `warnings` may name WITHHOLDING_FILE_UNUSUAL', content: { 'application/json': { schema: ClientTaxIdentitySchema } } },
        ...DOOR_ERRORS,
        409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH (details.currentVersion): the client saved meanwhile; read again'),
        422: errorResponse('VALIDATION_FAILED, details.reason TAX_ID_INVALID | ID_NUMBER_INVALID | WITHHOLDING_FILE_INVALID | FIELD_NOT_FOR_TYPE | ISSUER_FIELD_REQUIRED, details.field'),
      },
    }),
    async (c) => {
      const { organization, grant, userId } = await door(c, c.req.valid('param').profileId);
      const now = c.get('now')();
      const written = await writeTaxIdentity(store, vault, { organization, userId, by: 'ACCOUNTANT', patch: c.req.valid('json'), expectedVersion: expectedVersionOf(c), now, ...(c.get('oneBusinessIdentity') ? { copy: {} } : {}) });
      if (written.changedFields.length > 0) {
        await audit(c, organization.id, userId, 'tax_identity.updated', { fields: written.changedFields });
        await mailOwners(c, organization, userId, written.changedFields as TaxIdentityMailField[], written.record.version);
      }
      return c.json(serializeClientTaxIdentity(written.record, await seenAtOf(deskOf(c, { userId, grant }), organization.id), grant, written.warnings), 200);
    },
  );

  async function mailOwners(c: Context<AppEnv>, organization: Parameters<typeof notifyOwnersTaxIdentityChanged>[1]['organization'], userId: string, fields: TaxIdentityMailField[], version: number) {
    if (!options.mail) return;
    const accountant = await baseStore.users.getById(userId);
    if (!accountant) return;
    const { mailer, logger, settings } = options.mail;
    await notifyOwnersTaxIdentityChanged({ store: baseStore, mailer, logger, pepper: settings.pepper, portalOrigin: setupLinkOrigin(settings.portalOrigin, c.req.url) }, { organization, accountant, fields, version });
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BASE}/id-number`,
      tags,
      summary: 'A client’s full ID number',
      description: `Every read of a number is audited (tax_identity.id_revealed as the accountant, without the number).${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The number, or null', content: { 'application/json': { schema: TaxIdentityIdNumberSchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization, userId } = await door(c, c.req.valid('param').profileId);
      const idNumber = openIdNumber(vault, await store.taxIdentities.get(organization.id));
      if (idNumber !== null) await audit(c, organization.id, userId, 'tax_identity.id_revealed', {});
      return c.json({ idNumber }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: `${BASE}/seen`,
      tags,
      summary: 'You opened this client',
      description: `Call it when the client’s drawer or Full details open. Clears \`changedByClient\` (here and on the client books row) for you only, until the client changes a registration field again.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 204: { description: 'Stamped' }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const actor = await door(c, c.req.valid('param').profileId);
      await store.clientRecords.markIdentitySeen(deskOf(c, actor), actor.organization.id, c.get('now')());
      return c.body(null, 204);
    },
  );

  return app;
}
