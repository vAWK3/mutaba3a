import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { accountingExportDoor } from '../accounting-export/door.js';
import type { ExportFormat } from '../accounting-export/card-map.js';
import { CardMapPutSchema, CardMapSchema, MissingCardsQuerySchema, MissingCardsSchema } from '../accounting-export/schemas.js';
import { missingFor, readCardMap, writeCardMap } from '../accounting-export/service.js';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';
import { expectedVersionOf } from './tax-identity.js';

/**
 * MUT-1164 (epic MUT-1162): a business profile's accounting-software card map, kept once and reused by every export. The profile is
 * named in the path; owners, co-owners and an accountant with an ACTIVE grant read and write (accounting-export/door.ts).
 *
 *     GET /v1/profiles/{profileId}/accounting-export/card-map   every account the profile can post to, with its card
 *     PUT /v1/profiles/{profileId}/accounting-export/card-map   cards, template override, movement types (If-Match: version)
 *     GET /v1/profiles/{profileId}/accounting-export/missing    what a period still needs before a file can be made
 *
 * Sessions only. ACCOUNTING_EXPORT off: every route answers 404 before authentication (app.ts). Card codes are the accountant's
 * data: never logged, never in an audit row or analytics.
 */
const BASE = '/v1/profiles/{profileId}/accounting-export';
const HONO_BASE = '/v1/profiles/:profileId/accounting-export';
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1164 (epic MUT-1162). Additive since 1.458.0-mut1164.';
const DOOR_ERRORS = {
  402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
  403: errorResponse('READ_ONLY_PROFILE: a firm’s bookkeeper or submitter (reason NOT_OWNER), or an accountant whose access ended (reason ACCESS_ENDED)'),
  404: errorResponse('A personal profile, not a profile of yours, or this is off on this server (ACCOUNTING_EXPORT)'),
};

export const ACCOUNTING_EXPORT_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([`GET ${HONO_BASE}/card-map`, `PUT ${HONO_BASE}/card-map`, `GET ${HONO_BASE}/missing`]);
/** Every endpoint this file adds: ACCOUNTING_EXPORT off answers 404 for each, before authentication. */
export const ACCOUNTING_EXPORT_ENDPOINTS: ReadonlySet<string> = ACCOUNTING_EXPORT_ORGANIZATION_INDEPENDENT_ROUTES;

export interface AccountingExportRouteOptions {
  store: LedgerStore;
  /** The store beneath every guard: the Accountant plan check reads it (as the client tax identity's door). */
  baseStore: LedgerStore;
  accountantPlan?: AccountantPlanConfig;
}

export function accountingExportRoutes(options: AccountingExportRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const plan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Accounting export'];

  const door = (c: Context<AppEnv>, profileId: string) => accountingExportDoor(store, baseStore, plan, c.get('identity').user.id, profileId, c.get('now')(), c.get('accountantOffice'));

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BASE}/card-map`,
      tags,
      summary: 'The business profile’s card map',
      description: `Every account the profile can post to, each with its card code or null, its names (ar, en, he) and its group (income, vat, money, customers, suppliers, expenses), plus the template override, the template in force (the business type’s, unless overridden) and the movement-type codes. A new expense category or customer shows as unmapped without any write.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The card map', content: { 'application/json': { schema: CardMapSchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { organization } = await door(c, c.req.valid('param').profileId);
      return c.json(await readCardMap(store, organization), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: `${BASE}/card-map`,
      tags,
      summary: 'Set cards, the template override and movement types',
      description: `Any subset. Cards are trimmed; an empty or null card is unmapped; a card is at most 15 characters. If-Match: the version read (absent, or 0, when nothing is saved yet); a stale one is 412 PRECONDITION_FAILED (details.currentVersion). A save that changes nothing keeps the version. Audited accounting_export.card_map_changed with the account keys and settings changed, never the codes.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: CardMapPutSchema } } } },
      responses: {
        200: { description: 'Saved; the whole map', content: { 'application/json': { schema: CardMapSchema } } },
        ...DOOR_ERRORS,
        412: errorResponse('PRECONDITION_FAILED, details.reason VERSION_MISMATCH (details.currentVersion): the map changed meanwhile; read again'),
        422: errorResponse('VALIDATION_FAILED, details.reason CARD_CODE_TOO_LONG | UNKNOWN_ACCOUNT_KEY, details.field'),
      },
    }),
    async (c) => {
      const { organization, userId, as } = await door(c, c.req.valid('param').profileId);
      const result = await writeCardMap(store, organization, userId, c.req.valid('json'), expectedVersionOf(c), c.get('now')());
      if (!result.ok) throw new ApiError('PRECONDITION_FAILED', 'The card map changed since you read it; read it again', { reason: 'VERSION_MISMATCH', currentVersion: result.currentVersion });
      if (result.changedKeys.length > 0 || result.settings.length > 0) {
        await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: userId, action: 'accounting_export.card_map_changed', entityType: 'accounting_card_map', entityId: organization.id, metadata: { keys: result.changedKeys, settings: result.settings, as }, requestId: c.get('requestId') });
      }
      return c.json(await readCardMap(store, organization, result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: `${BASE}/missing`,
      tags,
      summary: 'What a period still needs before an export can be made',
      description: `The account keys the period’s journal lines use that have no card, plus \`MOVEMENT_TYPE:<kind>\` for a movement type the format needs and the period has no code for. An empty list means ready. One read for the export, the period download and the portal.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, query: MissingCardsQuerySchema },
      responses: { 200: { description: 'What is missing', content: { 'application/json': { schema: MissingCardsSchema } } }, ...DOOR_ERRORS, 422: errorResponse('VALIDATION_FAILED, details.reason PERIOD_RANGE') },
    }),
    async (c) => {
      const { organization } = await door(c, c.req.valid('param').profileId);
      const { from, to, format } = c.req.valid('query');
      if (from > to) throw new ApiError('VALIDATION_FAILED', 'to comes before from', { reason: 'PERIOD_RANGE', field: 'to' });
      return c.json({ from, to, format, missing: await missingFor(store, organization, { from, to }, format as ExportFormat) }, 200);
    },
  );

  return app;
}
