import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { defaultPack } from '../jurisdictions/index.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';
import type { NumberingRanges } from '../client-records/numbering.js';
import { ClientNumberingSchema, ClientNumberProposalSchema, ClientRecordSchema, UpdateClientNumberingRequestSchema, UpdateClientRecordRequestSchema } from '../client-records/schemas.js';
import { clientDoor, deskOfGrant, deskOfPerson, fieldsOf, proposeNumber, rangesOf, saveRanges, saveRecord } from '../client-records/service.js';

/**
 * MUT-1407 (epic MUT-1400, ADR-474): an accountant's own numbering of their clients and private notes. Session only, no
 * X-Mutaba3a-Profile; the client is named in the path and must be an ACTIVE grant of the caller (else one 404; 402 past
 * the free client books). The profile's owners never see a number or a note (nothing here is reachable through a profile).
 *
 *   GET /v1/clients/numbering                the ranges in force and the defaults (profile setup shows them, prefilled and editable)
 *   PUT /v1/clients/numbering                change some categories' ranges (422 RANGE_OVERLAP / RANGE_INVALID)
 *   GET /v1/clients/{profileId}/next-number  the proposal for this client's category
 *   PUT /v1/clients/{profileId}/record       set the number and notes (If-Match; 409 CLIENT_NUMBER_TAKEN)
 *
 * CLIENT_IDENTITY off: every route answers 404 before authentication (the dark-launch gate, app.ts).
 */
export const CLIENT_RECORD_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/clients/numbering',
  'PUT /v1/clients/numbering',
  'GET /v1/clients/:profileId/next-number',
  'PUT /v1/clients/:profileId/record',
]);
export const CLIENT_RECORD_ENDPOINTS: ReadonlySet<string> = CLIENT_RECORD_ORGANIZATION_INDEPENDENT_ROUTES;

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1407 (ADR-474). Additive since 1.328.0-mut1407.';
const DOOR_ERRORS = {
  402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
  404: errorResponse('Not one of your clients, or this is off on this server (CLIENT_IDENTITY)'),
};

function expectedVersionOf(c: Context<AppEnv>): number | null {
  const header = c.req.header('if-match');
  if (header === undefined) return null;
  const version = Number(header.trim().replace(/^"|"$/g, ''));
  if (!Number.isInteger(version) || version < 0) throw new ApiError('VALIDATION_FAILED', 'If-Match must be a version number', { field: 'If-Match' });
  return version;
}

export function clientRecordRoutes(options: { store: LedgerStore; baseStore: LedgerStore; accountantPlan?: AccountantPlanConfig }): OpenAPIHono<AppEnv> {
  const { store, baseStore } = options;
  const plan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();
  const tags = ['Client records'];
  const numbering = (ranges: NumberingRanges, saved: boolean) => ({ ranges, saved, defaults: defaultPack().clientNumbering.defaults });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/numbering',
      tags,
      summary: 'Your client numbering ranges',
      description: `Every accountant starts with the defaults; \`ranges\` is what is in force for you.${SINCE}`,
      security: SESSION_ONLY,
      responses: { 200: { description: 'The ranges', content: { 'application/json': { schema: ClientNumberingSchema } } }, 404: DOOR_ERRORS[404] },
    }),
    async (c) => {
      const key = await deskOfPerson(store, c.get('identity').user.id, c.get('accountantOffice'));
      return c.json(numbering(await rangesOf(store, key), (await store.clientRecords.rangesOf(key)).size > 0), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/numbering',
      tags,
      summary: 'Change your client numbering ranges',
      description: `The categories named replace theirs; the others keep what they have. A bound below 1, an end before its start, or two categories sharing a number is 422 VALIDATION_FAILED, details.reason RANGE_INVALID or RANGE_OVERLAP. Numbers already given stay as they are.${SINCE}`,
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: UpdateClientNumberingRequestSchema } } } },
      responses: { 200: { description: 'The ranges now', content: { 'application/json': { schema: ClientNumberingSchema } } }, 404: DOOR_ERRORS[404], 422: errorResponse('VALIDATION_FAILED: RANGE_INVALID or RANGE_OVERLAP') },
    }),
    async (c) => {
      const { ranges } = c.req.valid('json');
      const key = await deskOfPerson(store, c.get('identity').user.id, c.get('accountantOffice'));
      return c.json(numbering(await saveRanges(store, key, ranges as Partial<NumberingRanges>, c.get('now')()), true), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/next-number',
      tags,
      summary: 'The number to propose for this client',
      description: `The client’s category follows its business type (OTHER while it has none). Nothing is saved: the card offers it, and PUT …/record saves what the accountant accepts or types.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: { 200: { description: 'The proposal', content: { 'application/json': { schema: ClientNumberProposalSchema } } }, ...DOOR_ERRORS },
    }),
    async (c) => {
      const { profileId } = c.req.valid('param');
      const { user } = c.get('identity');
      const grant = await clientDoor(store, baseStore, plan, user.id, profileId, c.get('now')(), c.get('accountantOffice'));
      return c.json(await proposeNumber(store, deskOfGrant(user.id, grant, c.get('accountantOffice')), profileId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/{profileId}/record',
      tags,
      summary: 'Set your number and notes for this client',
      description: `Only you see them. If-Match: the record’s version (\`version\` 0 or absent record: send no If-Match). A number you already use for another client is 409 CONFLICT, details.reason CLIENT_NUMBER_TAKEN with details.heldBy (that client’s profile id); a stale version is 409 VERSION_MISMATCH with currentVersion. A business-type change never renumbers.${SINCE}`,
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { required: true, content: { 'application/json': { schema: UpdateClientRecordRequestSchema } } } },
      responses: {
        200: { description: 'The record now', content: { 'application/json': { schema: ClientRecordSchema } } },
        409: errorResponse('CONFLICT: CLIENT_NUMBER_TAKEN or VERSION_MISMATCH'),
        ...DOOR_ERRORS,
      },
    }),
    async (c) => {
      const { profileId } = c.req.valid('param');
      const body = c.req.valid('json');
      const { user } = c.get('identity');
      const at = c.get('now')();
      const grant = await clientDoor(store, baseStore, plan, user.id, profileId, at, c.get('accountantOffice'));
      const notes = body.notes === undefined ? undefined : (body.notes?.trim() || null);
      const write = { ...(body.clientNumber !== undefined ? { clientNumber: body.clientNumber } : {}), ...(notes !== undefined ? { notes } : {}) };
      const record = await saveRecord(store, deskOfGrant(user.id, grant, c.get('accountantOffice')), profileId, write, expectedVersionOf(c), at);
      // The fields only: never a number's holder, never a note.
      await store.audit.append({ organizationId: profileId, actorType: 'USER', actorId: user.id, action: 'client_record.updated', entityType: 'client_record', entityId: profileId, metadata: { fields: fieldsOf(write) }, requestId: c.get('requestId') });
      return c.json({ clientNumber: record.clientNumber, notes: record.notes, version: record.version }, 200);
    },
  );

  return app;
}
