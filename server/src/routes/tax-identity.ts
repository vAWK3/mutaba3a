import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { SealedIdVault } from '../pii/sealed-id.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';
import { TaxDetailsReminderSchema, TaxIdentityBackfillSummarySchema, TaxIdentityIdNumberSchema, TaxIdentitySchema, UpdateTaxIdentityRequestSchema } from '../tax-identity/schemas.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { assertTwoFactor } from '../auth/two-factor-flow.js';
import type { SessionSettings } from '../auth/middleware.js';
import type { Mailer } from '../email/ports.js';
import { rulesOf } from '../jurisdictions/index.js';
import { mainOwnerOf } from '../co-owners.js';
import { managedByOf, managedInMalafat } from '../issuing/managed-by.js';
import type { RegistrationField } from '../tax-identity/business-type.js';
import { isBusinessProfile, ownsProfile } from '../personal-profile.js';
import type { PushService } from '../push/service.js';
import { OWNER_REMINDER_WINDOW_MS, remindOwnersOfTaxDetails } from '../tax-identity/remind.js';
import { taxIdentityGaps } from '../tax-identity/required.js';
import { backfillColumns, openIdNumber, ownerTaxIdentityDoor, PRINTED_FIELDS, serializeTaxIdentity, writeTaxIdentity } from '../tax-identity/service.js';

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
  `POST ${HONO_BASE}/remind`,
]);
export const TAX_IDENTITY_BACKFILL_JOB_PATH = '/jobs/v1/tax-identity/backfill-ids';
/** Every endpoint this file adds: CLIENT_IDENTITY off answers 404 for each, before authentication. */
export const TAX_IDENTITY_ENDPOINTS: ReadonlySet<string> = TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES;

/** If-Match for a write that may create: absent = create (null), else the version read. MUT-1410's accountant door uses it too. */
export function expectedVersionOf(c: Context<AppEnv>): number | null {
  const header = c.req.header('if-match');
  if (header === undefined) return null;
  const version = Number(header.trim().replace(/^"|"$/g, ''));
  if (!Number.isInteger(version) || version < 0) throw new ApiError('VALIDATION_FAILED', 'If-Match must be a version number', { field: 'If-Match' });
  return version;
}

/** MUT-1853 (Q4): what the bookkeeper's reminder sends through; absent (tests, signed-out) = the stamp only, nothing sent. */
export interface TaxDetailsReminderSending {
  /** The store beneath every guard: the owners and their mail preferences are read there (as the accountant's change mail). */
  baseStore: LedgerStore;
  mailer: Mailer;
  push: PushService;
  logger: Logger;
  settings: SessionSettings;
}

export function taxIdentityRoutes(options: { store: LedgerStore; vault: SealedIdVault; remind?: TaxDetailsReminderSending }): OpenAPIHono<AppEnv> {
  const { store, vault } = options;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Tax identity'];

  async function door(c: Context<AppEnv>, profileId: string) {
    const { user } = c.get('identity');
    return { organization: await ownerTaxIdentityDoor(store, user.id, profileId), userId: user.id };
  }

  /** MUT-2647: what a Malafat firm's documents print is the creator's to change from a session. */
  const printedIsLocked = (c: Context<AppEnv>, organization: Organization, userId: string) => managedByOf(organization, c.get('malafatFirmIssuing')) !== null && userId !== mainOwnerOf(organization);
  /** MUT-2913: the owner's answer names the fields this person can't change here, so the screen doesn't offer them. */
  const ownerAnswer = (c: Context<AppEnv>, organization: Organization, userId: string, record: Parameters<typeof serializeTaxIdentity>[0], warnings?: Parameters<typeof serializeTaxIdentity>[1]['warnings']) => ({
    ...serializeTaxIdentity(record, { door: 'owner', ...(warnings ? { warnings } : {}) }),
    ...(printedIsLocked(c, organization, userId) ? { setInMalafat: [...PRINTED_FIELDS] } : {}),
  });

  const audit = (c: Context<AppEnv>, organizationId: string, userId: string, action: string, metadata: Record<string, string | string[]>) =>
    store.audit.append({ organizationId, actorType: 'USER', actorId: userId, action, entityType: 'tax_identity', entityId: organizationId, metadata, requestId: c.get('requestId') });

  app.openapi(
    createRoute({
      method: 'get',
      path: BASE,
      tags,
      summary: 'The business profile’s tax identity',
      description: `Owners and co-owners. All null with version 0 until something is saved. The ID number appears as its last 4; \`changedByAccountant\` names the registration fields the accountant changed since the owner last opened Business details.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The tax identity', content: { 'application/json': { schema: TaxIdentitySchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization, userId } = await door(c, c.req.valid('param').profileId);
      const record = await store.taxIdentities.get(organization.id);
      return c.json(ownerAnswer(c, organization, userId, record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: BASE,
      tags,
      summary: 'Edit the business profile’s tax identity',
      description: `Owners and co-owners. If-Match: the version read (absent, or 0, when nothing is saved yet). A field left out keeps its value; null clears it. A company’s income-tax track is COMPANY. When invoicing is set up, the legal name and business type are also written to the business details printed on documents, in the same write (a partnership prints as a licensed dealer). Each registration field changed is recorded with who changed it and when (\`fieldChanges\`). Audited tax_identity.updated with the field names only. MUT-1962 (ADR-554, with \`one_business_identity\`): the issuer details take the whole copy (legal name, dealer type, the printed number: the company number, else the VAT file, else the ID; and the profile address), and once invoicing is set up a write that changes what documents print needs the second sign-in step (403 TWO_FACTOR_SETUP_REQUIRED, as PUT /v1/issuer). MUT-2647: on a firm Malafat manages, only its creator (on a firm nobody created, its named owner) changes the legal name, business type or a printed number here; another owner is 409 MANAGED_IN_MALAFAT naming the field, as on PUT /v1/issuer.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateTaxIdentityRequestSchema } } } },
      responses: {
        200: { description: 'Saved; `warnings` may name WITHHOLDING_FILE_UNUSUAL', content: { 'application/json': { schema: TaxIdentitySchema } } },
        ...DOOR_ERRORS,
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER (a firm’s bookkeeper or submitter); TWO_FACTOR_SETUP_REQUIRED (MUT-1962: a change to what documents print needs the second sign-in step)'),
        409: errorResponse('CONFLICT, details.reason VERSION_MISMATCH (details.currentVersion); MANAGED_IN_MALAFAT, details.field (MUT-2647)'),
        422: errorResponse('VALIDATION_FAILED, details.reason TAX_ID_INVALID | ID_NUMBER_INVALID | WITHHOLDING_FILE_INVALID | FIELD_NOT_FOR_TYPE | ISSUER_FIELD_REQUIRED, details.field'),
      },
    }),
    async (c) => {
      const { organization, userId } = await door(c, c.req.valid('param').profileId);
      const now = c.get('now')();
      const locked = printedIsLocked(c, organization, userId);
      const guard = (changed: readonly RegistrationField[]) => {
        const field = changed.find((f) => PRINTED_FIELDS.has(f));
        if (field) throw managedInMalafat(field);
      };
      const written = await writeTaxIdentity(store, vault, { organization, userId, by: 'OWNER', patch: c.req.valid('json'), expectedVersion: expectedVersionOf(c), now, ...(locked ? { guard } : {}), ...(c.get('oneBusinessIdentity') ? { copy: { secondStep: () => assertTwoFactor(c, store) } } : {}) });
      if (written.changedFields.length > 0) await audit(c, organization.id, userId, 'tax_identity.updated', { fields: written.changedFields, as: 'owner' });
      return c.json(ownerAnswer(c, organization, userId, written.record, written.warnings), 200);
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
      const { organization, userId } = await door(c, c.req.valid('param').profileId);
      const now = c.get('now')();
      const record = await store.taxIdentities.markLater(organization.id, now);
      return c.json(ownerAnswer(c, organization, userId, record), 200);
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

  app.openapi(
    createRoute({
      method: 'post',
      path: `${BASE}/remind`,
      tags,
      summary: 'Remind the owners to complete the tax details issuing needs',
      description: `MUT-1853 (ADR-541, Q4). A firm's bookkeeper only (owners and co-owners fill the details themselves: 403 READ_ONLY_PROFILE, details.reason ROLE; so does a submitter), on a business profile whose tax identity lacks what issuing needs (else 409 CONFLICT, details.reason NOTHING_MISSING). Every owner who keeps accountant notices on gets one push and one mail naming the missing fields, never a value. At most once per profile in 24 hours: a call inside the window answers 200 with the earlier \`remindedAt\` and \`sent\` false. Audited tax_identity.owner_reminded (field names only). 404 while TAX_DETAILS_REQUIRED or CLIENT_IDENTITY is off. Since 1.419.0-mut1853.`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: {
        200: { description: 'Reminded (now or earlier today)', content: { 'application/json': { schema: TaxDetailsReminderSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason ROLE (an owner, co-owner or submitter)'),
        404: errorResponse('No such business profile for you, or this is off on this server (TAX_DETAILS_REQUIRED, CLIENT_IDENTITY)'),
        409: errorResponse('CONFLICT, details.reason NOTHING_MISSING'),
      },
    }),
    async (c) => {
      if (!c.get('taxDetailsRequired')) throw new ApiError('NOT_FOUND', 'Not found');
      const { user } = c.get('identity');
      const profileId = c.req.valid('param').profileId;
      const organization = await store.organizations.getById(profileId);
      const membership = organization ? await store.memberships.find(user.id, profileId) : null;
      if (!organization || !membership || !isBusinessProfile(organization)) throw new ApiError('NOT_FOUND', 'Profile not found');
      if (ownsProfile(organization, user.id, membership.role) || membership.role !== 'BOOKKEEPER') {
        throw new ApiError('READ_ONLY_PROFILE', 'Only a bookkeeper reminds the owners; owners fill the details themselves', { reason: 'ROLE', domain: 'tax_identity', role: membership.role });
      }
      const [facts, rules] = await Promise.all([store.taxIdentities.issuingFactsOf(organization.id), rulesOf(store, organization.id)]);
      const fields = taxIdentityGaps(facts, rules.taxIdentity.requiredForIssuing);
      if (fields.length === 0) throw new ApiError('CONFLICT', 'The tax details are complete', { reason: 'NOTHING_MISSING' });
      const now = c.get('now')();
      const claim = await store.taxIdentities.claimOwnerReminder(organization.id, now, new Date(now.getTime() - OWNER_REMINDER_WINDOW_MS));
      if (claim.claimed) {
        await audit(c, organization.id, user.id, 'tax_identity.owner_reminded', { fields });
        const sending = options.remind;
        if (sending) {
          const { baseStore, mailer, push, logger, settings } = sending;
          await remindOwnersOfTaxDetails({ store: baseStore, mailer, push, logger, pepper: settings.pepper, portalOrigin: setupLinkOrigin(settings.portalOrigin, c.req.url) }, { organization, bookkeeper: user, fields, at: now });
        }
      }
      return c.json({ remindedAt: claim.remindedAt.toISOString(), sent: claim.claimed }, 200);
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
