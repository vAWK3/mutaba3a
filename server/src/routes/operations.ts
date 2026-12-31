import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireKeyScope, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { sessionClaimKey } from '../idempotency.js';
import type { LedgerStore } from '../repositories/ports.js';
import { OperationKeyParamSchema, OperationSchema } from '../schemas.js';
import { serializeOperation } from '../serializers.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-201: a session's lookup is organization-independent: it needs no X-Mutaba3a-Profile, and finds only the
 * person's own keys. Listed in SESSION_ORGANIZATION_INDEPENDENT_ROUTES.
 */
export const OPERATION_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operations/:idempotencyKey']);

const PROFILE_HEADER = 'x-mutaba3a-profile';
type Operation = ReturnType<typeof serializeOperation>;

/**
 * MUT-201: what happened to a session's own key. A session's writes are claimed in the profile's namespace under
 * `sessionClaimKey(user, key)` (so only this person's claims can match), and its person-level writes (inbox, profiles,
 * consents) under its own user (MUT-131). Searched: the profiles the person is a member of today, plus those shared
 * with them as an accountant (ACTIVE grants; an office writes there under the same hashed key), or only the named one
 * when X-Mutaba3a-Profile is sent; then the person's own namespace. Anything else, a removed membership included, is
 * the same 404 as a key never claimed, so the lookup never says whose a key is.
 */
async function sessionOperation(c: Context<AppEnv>, store: LedgerStore, key: string): Promise<Operation | null> {
  const { user, via } = c.get('identity');
  const userId = user.id;
  const [memberships, grants] = await Promise.all([store.memberships.listByUser(userId), store.accountantGrants.listActiveByAccountant(userId)]);
  const reachable = new Set([...memberships.map((m) => m.organizationId), ...grants.map((g) => g.organizationId)]);
  const named = c.req.header(PROFILE_HEADER);
  // Named: that profile only (a profile switch never reads another profile's namespace); else every reachable one.
  // MUT-2685: Malafat acting as the person finds only what they saved on its own firm, never their other profiles.
  if (via && named && named !== via.organizationId) return null;
  if (via) {
    const record = reachable.has(via.organizationId) ? await store.idempotency.get(via.organizationId, sessionClaimKey(userId, key)) : null;
    return record ? serializeOperation(record, key) : null;
  }
  const searched = named ? [named].filter((id) => reachable.has(id)) : [...reachable];
  const claimKey = sessionClaimKey(userId, key);
  for (const organizationId of searched) {
    const record = await store.idempotency.get(organizationId, claimKey);
    if (record) return serializeOperation(record, key);
  }
  const own = await store.userIdempotency.get(userId, key);
  return own ? serializeOperation(own, key) : null;
}

/** /v1/operations/{key} — reconcile an unknown outcome after a lost response (plan §12.7, §14.2; M4 brief decision 7). */
export function operationRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operations/{idempotencyKey}',
      tags: ['Payments'],
      summary: 'The stored outcome of an idempotent write',
      description:
        'COMPLETED carries the response the original request received (2xx or 4xx, both final). PENDING means a request with this key is still running. 404 means the key was never claimed or was released after a server error — retrying with the same key is safe. An API key (payments:read) looks up its organization\'s keys. A session or device session (MUT-201) looks up only its own person\'s keys: those it sent on profiles it is a member of today or that are shared with it as an accountant, and its person-level writes (inbox, profiles); it needs no X-Mutaba3a-Profile (when sent, only that profile and the person-level writes are searched). Another person\'s or another profile\'s key answers the same 404, never 403. Malafat acting as the person (MUT-2685) looks up only what that person saved on its own firm.',
      security: [{ apiKey: [] }, { session: [] }, { deviceSession: [] }, { delegated: [] }],
      middleware: [requireKeyScope('payments:read')] as const,
      request: { params: OperationKeyParamSchema },
      responses: { 200: { description: 'The operation', content: { 'application/json': { schema: OperationSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const key = c.req.valid('param').idempotencyKey;
      const auth = c.get('auth');
      const found = auth?.kind === 'apiKey' ? await store.idempotency.get(auth.organization.id, key).then((r) => (r ? serializeOperation(r) : null)) : await sessionOperation(c, store, key);
      if (!found) throw new ApiError('NOT_FOUND', 'No operation with this key; retrying with the same key is safe');
      return c.json(found, 200);
    },
  );

  return app;
}
