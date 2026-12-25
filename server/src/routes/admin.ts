import { timingSafeEqual } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import { generateApiKey, type ApiKeyEnvironment } from '../auth/api-key.js';
import type { AppEnv } from '../auth/middleware.js';
import { assertIsoDate } from '../agreements/compose.js';
import { ApiError, ownedProfileConflict } from '../errors.js';
import { normalizeEmail } from '../auth/users.js';
import { firmOwnerPolicy } from '../operator/firm-owner-policy.js';
import { requestClientIp, type RequestPathSettings } from '../auth/sessions.js';
import type { RateLimiter } from '../rate-limit.js';

import { profileOwnerOf } from '../personal-profile.js';
import { UniqueViolation } from '../repositories/memory.js';
import { TOKEN_ACTOR, type ActionContext } from '../operator/actor.js';
import { firmActions } from '../operator/actions/firms.js';
import { malafatDelegationActions } from '../operator/actions/malafatDelegation.js';
import type { LedgerStore } from '../repositories/ports.js';
import {
  AuditListSchema,
  OrganizationResponseSchema,
  UpdateOrganizationRequestSchema,
  CreateApiKeyRequestSchema,
  CreateApiKeyResponseSchema,
  CreateOrganizationRequestSchema,
  ErrorEnvelopeSchema,
  MembershipSchema,
  OrganizationDetailSchema,
  AdminOrganizationSchema,
  RevokeApiKeyRequestSchema,
  AdminApiKeySummarySchema,
  ReceiptEditRatesQuerySchema,
  ReceiptEditRatesSchema,
  OperatorMalafatDelegationRequestSchema,
  OperatorMalafatDelegationSchema,
} from '../schemas.js';
import type { KeyScope } from '../auth/scopes.js';
import { allowedScopes } from '../platform/partner-apps.js';
import { serializeAdminOrganization, serializeAdminApiKey, serializeAuditEvent, serializeIntegration, serializeMembership } from '../serializers.js';

/** MUT-255: the longest range one edit-rate read covers. */
const MAX_EDIT_RATE_DAYS = 366;

/**
 * Operator provisioning (plan §3.1 "organization identification, scoped API
 * credentials, credential rotation and revocation").
 *
 * Milestone 1 has no self-serve Mutaba3a account system — the desktop app
 * deliberately has none (ADR-023) — so organizations and keys are created by
 * an operator holding MUTABA3A_ADMIN_TOKEN. Every call is audited with
 * actorType ADMIN. Self-serve provisioning is a product decision recorded as
 * an open question in the M1 proposal.
 */
export interface AdminOptions {
  store: LedgerStore;
  adminToken: string;
  keyEnvironment: ApiKeyEnvironment;
  /** MUT-2651: whether a new firm needs `ownerEmail`. Absent = `firmOwnerPolicy` (required). */
  requireFirmOwner?: boolean | undefined;
}

/** MUT-2233: failed admin and job token tries one address may make per minute before it is refused with 429. */
export const BAD_ADMIN_TOKENS_PER_MINUTE = 10;

/**
 * MUT-2233 (pen-test, AC3): counts failed X-Admin-Token / X-Job-Token tries per client address, kept apart per door.
 * A client at its limit is refused before the compare, a valid token included until the window clears; only failures
 * use the budget. The address is the front door's when it vouches, else X-Forwarded-For, so the direct run.app path is
 * limited too.
 */
export interface TokenFailureGuard {
  refuseIfLimited(c: Context<AppEnv>, door: 'admin' | 'job'): Promise<ApiError | null>;
  strike(c: Context<AppEnv>, door: 'admin' | 'job'): Promise<void>;
}

export function tokenFailureGuard(limiter: RateLimiter, paths: RequestPathSettings): TokenFailureGuard {
  const keyOf = (c: Context<AppEnv>, door: string) => `${door}-bad-token:${requestClientIp((name) => c.req.header(name), paths)}`;
  return {
    async refuseIfLimited(c, door) {
      if (!limiter.peek) return null;
      const standing = await limiter.peek(keyOf(c, door), c.get('now')());
      if (standing.allowed) return null;
      c.header('Retry-After', String(standing.retryAfterSeconds));
      return new ApiError('RATE_LIMITED', 'Too many requests from this address', { retryAfterSeconds: standing.retryAfterSeconds });
    },
    async strike(c, door) {
      await limiter.check(keyOf(c, door), c.get('now')());
    },
  };
}

/**
 * MUT-360 D2: the token the nightly Cloud Scheduler job presents on /jobs/*. It opens nothing else, and the admin
 * token doesn't open /jobs. Optional, unlike the admin token: unset, every /jobs request is refused before any
 * compare (two empty buffers would pass timingSafeEqual).
 */
export function jobAuth(jobToken: string | null, guard?: TokenFailureGuard): MiddlewareHandler<AppEnv> {
  const expected = jobToken ? Buffer.from(jobToken, 'utf8') : null;
  return async (c, next) => {
    if (!expected) throw new ApiError('JOBS_NOT_CONFIGURED', 'No job token is configured on this server');
    const standing = await guard?.refuseIfLimited(c, 'job');
    if (standing) throw standing;
    const given = Buffer.from(c.req.header('x-job-token') ?? '', 'utf8');
    if (!(given.length === expected.length && timingSafeEqual(given, expected))) {
      await guard?.strike(c, 'job');
      throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid X-Job-Token');
    }
    await next();
  };
}

export function adminAuth(adminToken: string, guard?: TokenFailureGuard): MiddlewareHandler<AppEnv> {
  const expected = Buffer.from(adminToken, 'utf8');
  return async (c, next) => {
    const standing = await guard?.refuseIfLimited(c, 'admin');
    if (standing) throw standing;
    const presented = c.req.header('x-admin-token') ?? '';
    const given = Buffer.from(presented, 'utf8');
    const ok = given.length === expected.length && timingSafeEqual(given, expected);
    if (!ok) {
      await guard?.strike(c, 'admin');
      throw new ApiError('ADMIN_UNAUTHORIZED', 'Missing or invalid X-Admin-Token');
    }
    await next();
  };
}

const adminErrors = {
  401: { description: 'Missing or invalid admin token', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
} as const;

/** MUT-596: the admin twin of the operator's Malafat switch; 404 while MALAFAT_DELEGATION is off, like the operator's. */
export const MALAFAT_DELEGATION_ADMIN_ENDPOINTS: ReadonlySet<string> = new Set(['POST /admin/v1/organizations/:organizationId/malafat-delegation']);

const OrganizationIdParam = z.object({ organizationId: z.string().uuid().openapi({ param: { name: 'organizationId', in: 'path' } }) });
/** MUT-305 (§2.9): one member of one organization. */
const MemberParams = OrganizationIdParam.extend({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });
const SetMemberRoleRequestSchema = z.object({ role: z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']) }).openapi('SetMemberRoleRequest');
const ApiKeyIdParam = z.object({ apiKeyId: z.string().uuid().openapi({ param: { name: 'apiKeyId', in: 'path' } }) });

/**
 * MUT-1752: a key request that names no app is the form from before MUT-1750, when any published scope was issued.
 * Malafat's own QA sends every scope of its contract that way, the people directory's included; that still works. New
 * scopes never enter this list: they go through the app's table.
 */
const UNNAMED_APP_EXTRA_SCOPES: ReadonlySet<KeyScope> = new Set<KeyScope>(['people:read', 'people:write']);

export function adminRoutes(options: AdminOptions): OpenAPIHono<AppEnv> {
  const { store } = options;
  // MUT-462 (ADR-212 D1): the firm switch and requests live in operator/actions/firms.ts, shared with /v1/operator.
  const firms = firmActions({ store });
  const delegation = malafatDelegationActions({ store });
  /** The admin token's request facts: no identity, so the audit rows keep actorId null. */
  const ctxOf = (c: Context<AppEnv>): ActionContext => ({ actor: TOKEN_ACTOR, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url });
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/organizations',
      tags: ['Admin'],
      summary: 'Create an organization',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: CreateOrganizationRequestSchema } } } },
      responses: {
        201: { description: 'Created', content: { 'application/json': { schema: AdminOrganizationSchema } } },
        409: { description: 'Slug already in use', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const slug = body.slug ?? slugify(body.name);
      // MUT-2651 (ADR-791): no firm without an owner. Checked before anything is made.
      const owner = body.ownerEmail ? await store.users.findByEmail(normalizeEmail(body.ownerEmail)) : null;
      if (body.ownerEmail && owner?.status !== 'ACTIVE') throw new ApiError('VALIDATION_FAILED', 'No active account has this address', { reason: 'OWNER_NOT_FOUND', field: 'ownerEmail' });
      if (!owner && (options.requireFirmOwner ?? firmOwnerPolicy.required)) throw new ApiError('VALIDATION_FAILED', 'Name the person who owns this firm (ownerEmail)', { reason: 'OWNER_REQUIRED', field: 'ownerEmail' });
      try {
        const org = await store.organizations.create({ name: body.name, slug, defaultCurrency: body.defaultCurrency, timezone: body.timezone });
        await store.audit.append({
          organizationId: org.id,
          actorType: 'ADMIN',
          actorId: null,
          action: 'organization.created',
          entityType: 'organization',
          entityId: org.id,
          requestId: c.get('requestId'),
        });
        if (owner) {
          // The firm's first member is its named owner (firm-owner.ts), set as the membership commits.
          await store.memberships.grant(owner.id, org.id, c.get('now')());
          await store.audit.append({ organizationId: org.id, actorType: 'ADMIN', actorId: null, action: 'membership.granted', entityType: 'user', entityId: owner.id, metadata: { role: 'OWNER' }, requestId: c.get('requestId') });
        }
        return c.json(serializeAdminOrganization((await store.organizations.getById(org.id)) ?? org), 201);
      } catch (err) {
        if (err instanceof UniqueViolation) throw new ApiError('CONFLICT', `Slug "${slug}" is already in use`);
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/organizations/{organizationId}',
      tags: ['Admin'],
      summary: 'Inspect an organization, its keys (masked) and integrations',
      security: [{ adminToken: [] }],
      request: { params: OrganizationIdParam },
      responses: {
        200: { description: 'Organization detail', content: { 'application/json': { schema: OrganizationDetailSchema } } },
        404: { description: 'Unknown organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { organizationId } = c.req.valid('param');
      const org = await store.organizations.getById(organizationId);
      if (!org) throw new ApiError('NOT_FOUND', 'Organization not found');
      const [keys, integrations, memberships] = await Promise.all([
        store.apiKeys.listByOrganization(org.id),
        store.integrations.listByOrganization(org.id),
        store.memberships.listByOrganization(org.id),
      ]);
      // MUT-300: who the operator is naming owners from. Organizations have a handful of members; one read each.
      const members = await Promise.all(
        memberships.map(async (m) => ({ userId: m.userId, email: (await store.users.getById(m.userId))?.email ?? '', role: m.role })),
      );
      return c.json(
        { organization: serializeAdminOrganization(org), apiKeys: keys.map(serializeAdminApiKey), integrations: integrations.map(serializeIntegration), members },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/organizations/{organizationId}/api-keys',
      tags: ['Admin'],
      summary: 'Issue an API key (secret returned once)',
      security: [{ adminToken: [] }],
      request: {
        params: OrganizationIdParam,
        body: { required: true, content: { 'application/json': { schema: CreateApiKeyRequestSchema } } },
      },
      responses: {
        201: { description: 'Issued', content: { 'application/json': { schema: CreateApiKeyResponseSchema } } },
        404: { description: 'Unknown organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'A profile a person owns cannot hold an API key (CONFLICT, details.reason PERSONAL_PROFILE on the built-in personal profile, OWNED_PROFILE on one they created)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        400: { description: 'SCOPE_NOT_ALLOWED_FOR_APP: a scope this app’s keys can’t hold (details.scopes); no key is issued', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { organizationId } = c.req.valid('param');
      const body = c.req.valid('json');
      const org = await store.organizations.getById(organizationId);
      if (!org) throw new ApiError('NOT_FOUND', 'Organization not found');
      if (profileOwnerOf(org)) throw ownedProfileConflict(org, 'A profile a person owns cannot hold an API key');
      const expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
      if (expiresAt && expiresAt.getTime() <= c.get('now')().getTime()) {
        throw new ApiError('VALIDATION_FAILED', 'expiresAt must be in the future');
      }

      const provider = body.provider ?? 'MALAFAT';
      // MUT-1752: only what the app's keys may hold. A caller from before keys named an app may still ask for the directory.
      const asked = body.provider === undefined ? body.scopes.filter((s) => !UNNAMED_APP_EXTRA_SCOPES.has(s)) : body.scopes;
      const allowed = allowedScopes({ provider, kind: 'apiKey', requested: asked });
      if (!allowed.ok) throw new ApiError('SCOPE_NOT_ALLOWED_FOR_APP', `${provider} keys can’t hold: ${allowed.notAllowed.join(', ')}`, { provider, kind: 'apiKey', scopes: allowed.notAllowed });

      const generated = generateApiKey(options.keyEnvironment);
      const record = await store.apiKeys.create({
        organizationId: org.id,
        provider,
        name: body.name,
        environment: generated.environment,
        prefix: generated.prefix,
        keyHash: generated.keyHash,
        scopes: body.scopes,
        expiresAt,
      });
      await store.audit.append({
        organizationId: org.id,
        actorType: 'ADMIN',
        actorId: null,
        action: 'api_key.issued',
        entityType: 'api_key',
        entityId: record.id,
        metadata: { provider, scopes: body.scopes, prefix: record.prefix },
        requestId: c.get('requestId'),
      });
      return c.json({ apiKey: serializeAdminApiKey(record), secret: generated.secret }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/api-keys/{apiKeyId}/revoke',
      tags: ['Admin'],
      summary: 'Revoke an API key (idempotent)',
      security: [{ adminToken: [] }],
      request: {
        params: ApiKeyIdParam,
        body: { required: true, content: { 'application/json': { schema: RevokeApiKeyRequestSchema } } },
      },
      responses: {
        200: { description: 'Revoked (or already revoked)', content: { 'application/json': { schema: AdminApiKeySummarySchema } } },
        404: { description: 'Unknown key', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { apiKeyId } = c.req.valid('param');
      const { reason } = c.req.valid('json');
      const record = await store.apiKeys.revoke(apiKeyId, reason, c.get('now')());
      if (!record) throw new ApiError('NOT_FOUND', 'API key not found');
      await store.audit.append({
        organizationId: record.organizationId,
        actorType: 'ADMIN',
        actorId: null,
        action: 'api_key.revoked',
        entityType: 'api_key',
        entityId: record.id,
        metadata: { reason },
        requestId: c.get('requestId'),
      });
      return c.json(serializeAdminApiKey(record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/organizations/{organizationId}/audit',
      tags: ['Admin'],
      summary: 'Read the organization’s audit trail (newest first)',
      security: [{ adminToken: [] }],
      request: { params: OrganizationIdParam, query: z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) }) },
      responses: {
        200: { description: 'Audit events', content: { 'application/json': { schema: AuditListSchema } } },
        404: { description: 'Unknown organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { organizationId } = c.req.valid('param');
      const { limit } = c.req.valid('query');
      const org = await store.organizations.getById(organizationId);
      if (!org) throw new ApiError('NOT_FOUND', 'Organization not found');
      const events = await store.audit.listByOrganization(org.id, limit);
      return c.json({ events: events.map(serializeAuditEvent) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/admin/v1/organizations/{organizationId}',
      tags: ['Admin'],
      summary: 'Turn a profile’s team on or off, for scripts and QA seeds (MUT-300, MUT-960)',
      description:
        'MUT-960 (ADR-512) retired the firm flag; `firmEnabled` is now the team switch. On an owned Business profile it grants or revokes the owner’s `team_access` (which opens a team on every Business profile they own) and its owner and co-owners stay OWNER; an operator firm (always a team) needs `ownerUserIds` (422 without), each already a member (409 CONFLICT, details.reason NOT_A_MEMBER). Enabling makes every other member BOOKKEEPER; disabling keeps roles. The same state again changes nothing. Refused on the built-in personal profile (409 PERSONAL_PROFILE) and on an owned Personal profile (409 NOT_BUSINESS).',
      security: [{ adminToken: [] }],
      request: { params: OrganizationIdParam, body: { required: true, content: { 'application/json': { schema: UpdateOrganizationRequestSchema } } } },
      responses: {
        200: { description: 'Updated, or already in that state', content: { 'application/json': { schema: OrganizationResponseSchema } } },
        404: { description: 'Unknown organization', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'CONFLICT with details.reason PERSONAL_PROFILE, NOT_BUSINESS or NOT_A_MEMBER', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation failed, or an operator firm enabled with no owner named', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { organizationId } = c.req.valid('param');
      const body = c.req.valid('json');
      const input = body.firmEnabled ? { enabled: true as const, ownerUserIds: body.ownerUserIds ?? [] } : { enabled: false as const };
      // Audited inside the write's transaction, so a failed audit can't leave an unrecorded change.
      return c.json({ organization: serializeAdminOrganization(await firms.setTeam(organizationId, input, ctxOf(c))) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/admin/v1/organizations/{organizationId}/members/{userId}/role',
      tags: ['Admin'],
      summary: 'Set a member’s firm role (MUT-305)',
      description:
        'OWNER, BOOKKEEPER or SUBMITTER (firm-books.md §4.2), where firm features are on. Under the organization’s lock: a firm keeps at least one OWNER (409 CONFLICT, details.reason LAST_OWNER), and an owned profile’s creator stays OWNER (PROFILE_CREATOR). Refused where firm features are off (NOT_FIRM) and on a firm whose members Malafat syncs (MANAGED_IN_MALAFAT). Audited membership.role_changed with { from, to }; the same role again changes nothing.',
      security: [{ adminToken: [] }],
      request: { params: MemberParams, body: { required: true, content: { 'application/json': { schema: SetMemberRoleRequestSchema } } } },
      responses: {
        200: { description: 'Set, or already that role', content: { 'application/json': { schema: z.object({ membership: MembershipSchema }) } } },
        404: { description: 'Unknown organization, or not a member of it', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'CONFLICT with details.reason NOT_FIRM, MANAGED_IN_MALAFAT, PROFILE_CREATOR or LAST_OWNER', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { organizationId, userId } = c.req.valid('param');
      const membership = await firms.setRole(organizationId, userId, c.req.valid('json').role, ctxOf(c));
      return c.json({ membership: serializeMembership(membership) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/receipts/edit-rates',
      tags: ['Admin'],
      summary: 'How often people change what the receipt reader suggested (MUT-255, the MUT-252 success measure)',
      description: 'Receipts approved between from and to (inclusive UTC days), across every profile. Counts only: never a value, a profile or a person.',
      security: [{ adminToken: [] }],
      request: { query: ReceiptEditRatesQuerySchema },
      responses: {
        200: { description: 'Edit rates', content: { 'application/json': { schema: ReceiptEditRatesSchema } } },
        422: { description: 'Validation failed', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => {
      const { from, to } = c.req.valid('query');
      assertIsoDate(from, 'from');
      assertIsoDate(to, 'to');
      if (from > to) throw new ApiError('VALIDATION_FAILED', '`to` is before `from`', { field: 'to', reason: 'END_BEFORE_START' });
      const start = new Date(`${from}T00:00:00.000Z`);
      const end = new Date(`${to}T00:00:00.000Z`);
      end.setUTCDate(end.getUTCDate() + 1);
      // The figure is read week by week (MUT-330's Monday review); a year bounds the rows one call loads.
      if (end.getTime() - start.getTime() > MAX_EDIT_RATE_DAYS * 24 * 60 * 60 * 1000) {
        throw new ApiError('VALIDATION_FAILED', `At most ${MAX_EDIT_RATE_DAYS} days at a time`, { field: 'to', reason: 'RANGE_TOO_LONG' });
      }
      const rates = await store.expenseReceipts.editRates({ from: start, to: end });
      return c.json({ from, to, ...rates }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/organizations/{organizationId}/malafat-delegation',
      tags: ['Admin'],
      summary: 'Let Malafat act for each member of a firm it feeds, or stop it (MUT-593)',
      description: 'The operator console’s switch (POST /v1/operator/organizations/{organizationId}/malafat-delegation), for scripts and local QA (MUT-596). Off ends every member’s Malafat connection for this firm at once. Audited.',
      security: [{ adminToken: [] }],
      request: { params: OrganizationIdParam, body: { required: true, content: { 'application/json': { schema: OperatorMalafatDelegationRequestSchema } } } },
      responses: {
        200: { description: 'The switch as it now stands', content: { 'application/json': { schema: OperatorMalafatDelegationSchema } } },
        404: { description: 'Unknown organization, or Malafat delegation is off on this server', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        409: { description: 'CONFLICT with details.reason NOT_MALAFAT_FED', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
        ...adminErrors,
      },
    }),
    async (c) => c.json(await delegation.set(c.req.valid('param').organizationId, c.req.valid('json').enabled, ctxOf(c), c.req.valid('json').returnHosts), 200),
  );

  return app;
}

export function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base.length >= 2 ? base : `org-${Date.now().toString(36)}`;
}
