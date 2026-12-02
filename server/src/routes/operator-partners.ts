import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { personalOrganizationIdOf } from '../accountants/provision.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { personSession, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { assertOperatorStepUp } from '../auth/step-up.js';
import { ApiError } from '../errors.js';
import { activePartner, joinUrl, partnerKeyOf, rotateLink, type PartnerProgramConfig } from '../partners/program.js';
import { PARTNER_POLICY } from '../partners/attribution.js';
import type { AuditEventInput, JsonObject, LedgerStore, ReferralDraft, ReferralRecord } from '../repositories/ports.js';
import { anonymousClientIdOf, milestonesOf, partnerReportOf, referralsCsv, referralsOfSource } from '../partners/report.js';
import {
  PartnerReferralListSchema,
  PartnerReportQuerySchema,
  PartnerReportSchema,
  ErrorEnvelopeSchema,
  OperatorAccountPartnerSchema,
  OperatorAssignReferralRequestSchema,
  OperatorPartnerTermsSchema,
  OperatorPartnerTermsStatusRequestSchema,
  OperatorReferralSchema,
  OperatorRemoveReferralRequestSchema,
  PartnerLinkSchema,
} from '../schemas.js';
import { partnerTermsAccepted } from '../partners/terms.js';
import { referralCountsView } from './partner.js';
import { partnerTermsActions, type PartnerTermsOperatorView } from '../operator/actions/partnerTerms.js';
import type { Logger } from '../logger.js';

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
 *
 * MUT-581 (ADR-375): the funnel report, derived from billing truth at read time (partners/report.ts).
 *
 *   GET  /v1/operator/partners?from&to                        per-partner rows, the totals and the organic baseline
 *   GET  /v1/operator/partners/{partnerId}/referrals?from&to  one partner's referrals, clients by anonymous id
 *   GET  /v1/operator/partners/export.csv?from&to             every referral, one row each, no name or address (audited)
 *
 * MUT-1065: the partner terms' status, so the operator makes them final after the adviser's approval with no deploy.
 *
 *   GET  /v1/operator/partner-terms         the current version, DRAFT or FINAL, its fingerprints, acceptances, history
 *   PUT  /v1/operator/partner-terms/status  { state: FINAL | DRAFT } (audited); DRAFT refused once anyone accepted
 */
export const OPERATOR_PARTNER_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/operator/accounts/:userId/partner',
  'POST /v1/operator/accounts/:userId/partner-link/rotate',
  'PUT /v1/operator/accounts/:userId/referral',
  'POST /v1/operator/accounts/:userId/referral/remove',
  'GET /v1/operator/partners',
  'GET /v1/operator/partners/:partnerId/referrals',
  'GET /v1/operator/partners/export.csv',
  'GET /v1/operator/partner-terms',
  'PUT /v1/operator/partner-terms/status',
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
  logger: Logger;
}

/** MUT-1065: the API's view of the terms' status (the operator console and the admin twin). */
export function partnerTermsOperatorJson(view: PartnerTermsOperatorView): z.infer<typeof OperatorPartnerTermsSchema> {
  return {
    version: view.version,
    state: view.state,
    finalAt: view.finalAt?.toISOString() ?? null,
    sha256: { ...view.sha256 },
    acceptances: view.acceptances,
    history: view.history.map((row) => ({ state: row.state, sha256: row.textSha256, createdBy: row.createdBy, createdAt: row.createdAt.toISOString() })),
  };
}

export function operatorPartnerRoutes({ store, settings, config, logger }: OperatorPartnerRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const terms = partnerTermsActions({ store, logger });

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

  // ---- MUT-1065: the partner terms' status ----------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/partner-terms',
      tags: ['Operator'],
      summary: 'The current partner terms: DRAFT or FINAL, the fingerprints, how many partners accepted, every status change (MUT-1065)',
      security: SESSION,
      responses: { 200: { description: 'The terms’ status', content: { 'application/json': { schema: OperatorPartnerTermsSchema } } }, ...operatorErrors },
    }),
    async (c) => c.json(partnerTermsOperatorJson(await terms.view()), 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/operator/partner-terms/status',
      tags: ['Operator'],
      summary: 'Make the current partner terms final (in force), or back to draft (audited; no deploy) (MUT-1065)',
      description:
        'FINAL records who, when, the version and its sha256 per locale; from then on partners can accept and /partner-terms shows "In force from". The same state again changes nothing. DRAFT is refused with 409 CONFLICT `details.reason` TERMS_ACCEPTED once any partner accepted the version. A changed wording is a new version in a release, never this switch.',
      security: SESSION,
      request: { body: { required: true, content: { 'application/json': { schema: OperatorPartnerTermsStatusRequestSchema } } } },
      responses: {
        200: { description: 'The terms’ status now', content: { 'application/json': { schema: OperatorPartnerTermsSchema } } },
        409: errorResponse('CONFLICT reason TERMS_ACCEPTED: partners accepted this version, so it stays in force'),
        ...operatorErrors,
      },
    }),
    async (c) => {
      const ctx = { actor: { kind: 'operator' as const, userId: c.get('identity').user.id }, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url };
      return c.json(partnerTermsOperatorJson(await terms.setState(ctx, c.req.valid('json').state)), 200);
    },
  );

  // ---- MUT-581 (ADR-375): the funnel report ----------------------------------------------------------------------

  /** [from, to + 1 day) in UTC; by default the year up to today. 422 when `from` is after `to`. */
  function rangeOf(c: Context<AppEnv>, query: { from?: string | undefined; to?: string | undefined }) {
    const today = c.get('now')().toISOString().slice(0, 10);
    const toDay = query.to ?? today;
    const fromDay = query.from ?? new Date(Date.parse(`${toDay}T00:00:00Z`) - 364 * DAY_MS).toISOString().slice(0, 10);
    const from = new Date(`${fromDay}T00:00:00Z`);
    const to = new Date(Date.parse(`${toDay}T00:00:00Z`) + DAY_MS);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from >= to) throw new ApiError('VALIDATION_FAILED', '`from` must be a day on or before `to`', { field: 'from' });
    return { from, to, fromDay, toDay };
  }

  const reportErrors = { ...operatorErrors, 422: errorResponse('Validation failed: a date that is not YYYY-MM-DD, or `from` after `to`') } as const;

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/partners',
      tags: ['Operator'],
      summary: 'The partner funnel: one row per partner, the totals and the organic baseline, for people who began in the range (MUT-581)',
      description:
        'Derived at read time from referrals, paid invoices and subscriptions (billing truth). Revenue is net of tax and refunds, per currency. Every referral counts once (VOID apart). Flags are counted, never acted on. Organic = accounts created in the range with no referral at all.',
      security: SESSION,
      request: { query: PartnerReportQuerySchema },
      responses: { 200: { description: 'The report', content: { 'application/json': { schema: PartnerReportSchema } } }, ...reportErrors },
    }),
    async (c) => {
      const range = rangeOf(c, c.req.valid('query'));
      const report = partnerReportOf(await store.partners.reportFacts(range), c.get('now')(), c.req.valid('query').source);
      const emails = new Map(
        await Promise.all(report.partners.filter((p) => p.partnerUserId).map(async (p) => [p.partnerUserId!, (await store.users.getById(p.partnerUserId!))?.email ?? null] as const)),
      );
      return c.json(
        {
          from: range.fromDay,
          to: range.toDay,
          partners: report.partners.map((row) => {
            // The key is the report's own grouping; the operator sees the partner by id and address.
            const { partnerKey, ...shown } = row;
            void partnerKey;
            return { ...shown, partnerEmail: shown.partnerUserId ? (emails.get(shown.partnerUserId) ?? null) : null };
          }),
          totals: report.totals,
          organic: report.organic,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/partners/{partnerId}/referrals',
      tags: ['Operator'],
      summary: 'One partner’s referrals in the range: source, status, milestones and flags; clients by anonymous id only (MUT-581)',
      security: SESSION,
      request: { params: z.object({ partnerId: z.string().uuid().openapi({ param: { name: 'partnerId', in: 'path' } }) }), query: PartnerReportQuerySchema },
      responses: { 200: { description: 'The referrals', content: { 'application/json': { schema: PartnerReferralListSchema } } }, ...reportErrors },
    }),
    async (c) => {
      const { partnerId } = c.req.valid('param');
      await mustUser(partnerId);
      const range = rangeOf(c, c.req.valid('query'));
      const now = c.get('now')();
      const facts = referralsOfSource((await store.partners.reportFacts(range)).referrals, c.req.valid('query').source).filter((r) => r.partnerUserId === partnerId);
      const iso = (d: Date | null) => d?.toISOString() ?? null;
      return c.json(
        {
          from: range.fromDay,
          to: range.toDay,
          partnerUserId: partnerId,
          referrals: facts.map((r) => {
            const m = milestonesOf(r, now);
            return {
              clientId: anonymousClientIdOf(settings.pepper, r.userId),
              source: r.source,
              status: r.status,
              voidReason: r.voidReason,
              signedUpAt: r.startedAt.toISOString(),
              firstPaidAt: iso(m.firstPaidAt),
              secondPaidAt: iso(m.secondPaidAt),
              retained30: m.retained[30],
              retained60: m.retained[60],
              retained90: m.retained[90],
              churnedAt: iso(m.churnedAt),
              refunded: m.refunded,
              revenue: r.revenue,
              flags: r.flags,
            };
          }),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/partners/export.csv',
      tags: ['Operator'],
      summary: 'Every referral in the range as CSV, one row each: anonymous client id, source, status, milestone dates, revenue, flags; no name or address (audited) (MUT-581)',
      security: SESSION,
      request: { query: PartnerReportQuerySchema },
      responses: {
        200: { description: 'UTF-8 CSV with a BOM', content: { 'text/csv': { schema: z.string() } } },
        ...reportErrors,
        403: errorResponse('CROSS_SITE_REQUEST, or RECENT_SIGN_IN_REQUIRED `{ method: "passkey", windowMinutes }`: step up with the passkey first'),
      },
    }),
    async (c) => {
      // The data leaves the system: the same fresh step-up as a write (MUT-735's usage export rule).
      assertOperatorStepUp(personSession(c).session, c.get('now')());
      const range = rangeOf(c, c.req.valid('query'));
      const now = c.get('now')();
      const source = c.req.valid('query').source;
      const referrals = referralsOfSource((await store.partners.reportFacts(range)).referrals, source);
      const operatorId = c.get('identity').user.id;
      await store.audit.append({
        organizationId: await personalOrganizationIdOf(store, operatorId),
        actorType: 'USER',
        actorId: operatorId,
        action: 'partner_report.exported',
        entityType: 'user',
        entityId: operatorId,
        metadata: source ? { from: range.fromDay, to: range.toDay, source, rows: referrals.length } : { from: range.fromDay, to: range.toDay, rows: referrals.length },
        requestId: c.get('requestId'),
      });
      return c.body(referralsCsv(referrals, now, settings.pepper), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="partners-${range.fromDay}-${range.toDay}.csv"` });
    },
  );

  return app;
}
