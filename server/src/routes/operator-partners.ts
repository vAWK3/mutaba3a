import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { personalOrganizationIdOf } from '../accountants/provision.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { activePartner, joinUrl, partnerKeyOf, rotateLink, type PartnerProgramConfig } from '../partners/program.js';
import { PARTNER_POLICY } from '../partners/attribution.js';
import type { AuditEventInput, JsonObject, LedgerStore, ReferralDraft, ReferralRecord } from '../repositories/ports.js';
import {
  ErrorEnvelopeSchema,
  OperatorAccountPartnerSchema,
  OperatorAssignReferralRequestSchema,
  OperatorReferralSchema,
  OperatorRemoveReferralRequestSchema,
  PartnerLinkSchema,
} from '../schemas.js';
import { partnerTermsAccepted } from '../partners/terms.js';
import { referralCountsView } from './partner.js';

/**
 * MUT-580 (epic MUT-579, ADR-374): the operator console's side of the partner program. Behind the /v1 authenticate()
 * and the operator gate (a non-operator gets 404; every write needs the passkey step-up), on the unguarded base store
 * like the rest of the console; 404 while PARTNER_PROGRAM is off (the dark-launch table). Turning `partner_program` on
 * and off is the generic feature route (audited `user.feature_granted` / `user.feature_revoked`).
 *
 *   GET  /v1/operator/accounts/{userId}/partner              who referred the person; for a partner, his link and counts
 *   POST /v1/operator/accounts/{userId}/partner-link/rotate  a new code; the old one opens nothing (audited)
 *   PUT  /v1/operator/accounts/{userId}/referral             assign the person to a partner, with a reason (audited)
 *   POST /v1/operator/accounts/{userId}/referral/remove      void the person's referral, with a reason (audited)
 */
export const OPERATOR_PARTNER_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/operator/accounts/:userId/partner',
  'POST /v1/operator/accounts/:userId/partner-link/rotate',
  'PUT /v1/operator/accounts/:userId/referral',
  'POST /v1/operator/accounts/:userId/referral/remove',
]);

const SESSION = [{ session: [] }];
const DAY_MS = 86_400_000;
const UserIdParam = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const operatorErrors = {
  401: errorResponse('Not signed in'),
  403: errorResponse('CROSS_SITE_REQUEST, or RECENT_SIGN_IN_REQUIRED on a write (the passkey step-up)'),
  404: errorResponse('Not an operator, the partner program is off, or no such person (or, on rotate, not a partner)'),
} as const;

export interface OperatorPartnerRouteOptions {
  store: LedgerStore;
  settings: Pick<SessionSettings, 'portalOrigin' | 'pepper'>;
  config: PartnerProgramConfig;
}

export function operatorPartnerRoutes({ store, settings, config }: OperatorPartnerRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  const mustUser = async (userId: string) => {
    const user = await store.users.getById(userId);
    if (!user) throw new ApiError('NOT_FOUND', 'User not found', { reason: 'ACCOUNT_NOT_FOUND' });
    return user;
  };

  /** One audit row on the person's own profile; ids and the reason, never an address. */
  async function auditRow(c: Context<AppEnv>, userId: string, action: 'partner.code_rotated' | 'referral.assigned' | 'referral.removed', metadata: JsonObject): Promise<AuditEventInput> {
    return {
      organizationId: await personalOrganizationIdOf(store, userId),
      actorType: 'ADMIN',
      actorId: c.get('identity').user.id,
      action,
      entityType: 'user',
      entityId: userId,
      metadata,
      requestId: c.get('requestId'),
    };
  }

  async function referralView(row: ReferralRecord | null): Promise<z.infer<typeof OperatorReferralSchema> | null> {
    if (!row) return null;
    const partner = row.partnerUserId ? await store.users.getById(row.partnerUserId) : null;
    return {
      partnerUserId: row.partnerUserId,
      partnerEmail: partner?.email ?? null,
      source: row.source,
      status: row.status,
      voidReason: row.voidReason,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      paidAt: row.paidAt?.toISOString() ?? null,
    };
  }

  const origin = (c: Context<AppEnv>) => setupLinkOrigin(settings.portalOrigin, c.req.url);

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/accounts/{userId}/partner',
      tags: ['Operator'],
      summary: 'The account in the partner program: who referred them (source, status), and for a partner his link and counts (MUT-580)',
      security: SESSION,
      request: { params: UserIdParam },
      responses: { 200: { description: 'The account’s partner facts', content: { 'application/json': { schema: OperatorAccountPartnerSchema } } }, ...operatorErrors },
    }),
    async (c) => {
      const user = await mustUser(c.req.valid('param').userId);
      const [referral, active, counts, latestTerms] = await Promise.all([store.partners.referralOf(user.id), activePartner(store, config, user.id), store.partners.countsFor(user.id), store.partners.latestTerms(user.id)]);
      // Read only: the link is made by the partner's first visit or a rotation, never by the operator looking.
      const link = active ? await store.partners.activeLinkOf(user.id) : null;
      return c.json(
        {
          referral: await referralView(referral),
          partner: {
            active: active !== null,
            link: link ? { code: link.code, url: joinUrl(origin(c), link.code) } : null,
            counts: referralCountsView(counts),
            terms: latestTerms ? { version: latestTerms.termsVersion, acceptedAt: latestTerms.acceptedAt.toISOString(), current: partnerTermsAccepted(latestTerms.termsVersion) } : null,
          },
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/accounts/{userId}/partner-link/rotate',
      tags: ['Operator'],
      summary: 'Give a partner a new code: the old link opens nothing from now on (audited) (MUT-580)',
      security: SESSION,
      request: { params: UserIdParam },
      responses: { 200: { description: 'The new link', content: { 'application/json': { schema: PartnerLinkSchema } } }, ...operatorErrors },
    }),
    async (c) => {
      const user = await mustUser(c.req.valid('param').userId);
      if (!(await activePartner(store, config, user.id))) throw new ApiError('NOT_FOUND', 'Not a partner', { reason: 'NOT_A_PARTNER' });
      const at = c.get('now')();
      const { link } = await rotateLink(store, user.id, at, [await auditRow(c, user.id, 'partner.code_rotated', {})]);
      return c.json({ code: link.code, url: joinUrl(origin(c), link.code) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/accounts/{userId}/referral',
      tags: ['Operator'],
      summary: 'Assign the person to a partner, replacing any referral they have (source OPERATOR; audited with the reason) (MUT-580)',
      description: 'The 90-day window runs from the account’s creation; a person who already paid stays PAYING. 422 VALIDATION_FAILED (`details.reason` NOT_A_PARTNER) when the named person is not an active partner, or SELF_REFERRAL when they are the same person.',
      security: SESSION,
      request: { params: UserIdParam, body: { required: true, content: { 'application/json': { schema: OperatorAssignReferralRequestSchema } } } },
      responses: {
        200: { description: 'The referral now', content: { 'application/json': { schema: OperatorReferralSchema } } },
        422: errorResponse('Validation failed; NOT_A_PARTNER or SELF_REFERRAL'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const user = await mustUser(c.req.valid('param').userId);
      const body = c.req.valid('json');
      if (body.partnerUserId === user.id) throw new ApiError('VALIDATION_FAILED', 'A person cannot be their own referral', { field: 'partnerUserId', reason: 'SELF_REFERRAL' });
      if (!(await activePartner(store, config, body.partnerUserId))) throw new ApiError('VALIDATION_FAILED', 'That person is not an active partner', { field: 'partnerUserId', reason: 'NOT_A_PARTNER' });
      const at = c.get('now')();
      const existing = await store.partners.referralOf(user.id);
      const paidAt = existing?.paidAt ?? null;
      const draft: ReferralDraft = {
        partnerUserId: body.partnerUserId,
        partnerKey: partnerKeyOf(settings.pepper, body.partnerUserId),
        partnerLinkId: null,
        source: 'OPERATOR',
        status: paidAt ? 'PAYING' : 'SIGNED_UP',
        voidReason: null,
        expiresAt: new Date(user.createdAt.getTime() + PARTNER_POLICY.windowDays * DAY_MS),
        paidAt,
      };
      const audit = await auditRow(c, user.id, 'referral.assigned', { partnerUserId: body.partnerUserId, previousPartnerUserId: existing?.partnerUserId ?? null, reason: body.reason });
      const saved = await store.partners.override({ referredUserId: user.id, draft, at, audit: [audit] });
      return c.json((await referralView(saved))!, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/accounts/{userId}/referral/remove',
      tags: ['Operator'],
      summary: 'Void the person’s referral (reason OPERATOR; audited with the reason). The row stays, so no later link takes them (MUT-580)',
      security: SESSION,
      request: { params: UserIdParam, body: { required: true, content: { 'application/json': { schema: OperatorRemoveReferralRequestSchema } } } },
      responses: {
        200: { description: 'The referral now', content: { 'application/json': { schema: OperatorReferralSchema } } },
        ...operatorErrors,
      },
    }),
    async (c) => {
      const user = await mustUser(c.req.valid('param').userId);
      const body = c.req.valid('json');
      const existing = await store.partners.referralOf(user.id);
      if (!existing) throw new ApiError('NOT_FOUND', 'The person has no referral', { reason: 'NO_REFERRAL' });
      const audit = await auditRow(c, user.id, 'referral.removed', { partnerUserId: existing.partnerUserId, reason: body.reason });
      const saved = await store.partners.override({ referredUserId: user.id, draft: null, at: c.get('now')(), audit: [audit] });
      if (!saved) throw new ApiError('NOT_FOUND', 'The person has no referral', { reason: 'NO_REFERRAL' });
      return c.json((await referralView(saved))!, 200);
    },
  );

  return app;
}
