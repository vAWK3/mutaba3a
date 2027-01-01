import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { TOKEN_ACTOR, type ActionContext } from '../operator/actor.js';
import { assertFutureExpiry, billingGrantActions } from '../operator/actions/billingGrants.js';
import { normalizeEmail } from '../auth/users.js';
import { ApiError } from '../errors.js';
import { billingStatusOf, entitlementsFor, serializeEntitlement } from '../billing/coverage.js';
import { consumerCountryCheck, type BillingCountries } from '../billing/checkout.js';
import type { CheckoutGateway } from '../billing/stripe/checkout-gateway.js';
import { StripeGatewayError } from '../billing/stripe/errors.js';
import { ownedProfilesOf } from '../personal-profile.js';
import { ForeignKeyViolation, StateConflict } from '../repositories/memory.js';
import type { AuditEventInput, JsonObject, LedgerStore } from '../repositories/ports.js';
import {
  BillingAccountListSchema,
  BillingStatusSchema,
  BillingUncoveredSchema,
  CreateEntitlementGrantRequestSchema, UpdateEntitlementGrantRequestSchema,
  EntitlementGrantListSchema,
  EntitlementGrantSchema,
  ErrorEnvelopeSchema,
  LinkBillingAccountRequestSchema,
  LinkBillingAccountResponseSchema,
  RevokeEntitlementGrantResponseSchema,
} from '../schemas.js';
import { serializeBillingAccount, serializeGrant } from '../serializers.js';
import type { PartnerProgramConfig } from '../partners/program.js';
import { isReviewers } from '../reviewers.js';

/**
 * MUT-358 (ADR-160, brief §2.6): the operator's billing levers. Grants cover a person's own profiles or one profile
 * (pilot comps, the pre-billing backfill's revocation); links tie a Stripe customer to a person until MUT-360's
 * webhook and checkout do it themselves. Every change is audited, on each profile it reaches. Behind /admin/*'s token.
 */
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const adminErrors = { 401: errorResponse('Missing or invalid admin token') } as const;

const GrantIdParam = z.object({ grantId: z.string().uuid().openapi({ param: { name: 'grantId', in: 'path' } }) });

export interface AdminBillingOptions {
  /** MUT-362 (eng review D9): asked for each linked customer's tax IDs in the status check; null = not configured. */
  checkout: CheckoutGateway | null;
  countries: BillingCountries;
  /** MUT-580: a pilot grant naming a partner makes the tester his referral (operator/actions/billingGrants.ts). Absent = never. */
  partners?: { config: PartnerProgramConfig; pepper: string };
  /** MUT-2318: where a pilot grant's `marketing_email_consent_changed` goes. Absent = nowhere. */
  serverEvents?: ServerEvents;
}

export function adminBillingRoutes(store: LedgerStore, options: AdminBillingOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // MUT-462 (ADR-212 D1): grants live in operator/actions/billingGrants.ts, shared with /v1/operator/accounts.
  const grants = billingGrantActions({ store, ...(options.partners ? { partners: options.partners } : {}), ...(options.serverEvents ? { serverEvents: options.serverEvents } : {}) });
  /** The admin token's request facts: no identity, so the audit rows keep actorId null and grantedBy 'admin'. */
  const ctxOf = (c: Context<AppEnv>): ActionContext => ({ actor: TOKEN_ACTOR, at: c.get('now')(), requestId: c.get('requestId'), requestUrl: c.req.url });

  /** A customer's tax IDs plus a Checkout tax number on its invoices (review D3), or null when Stripe can't be asked. */
  async function taxIdsOf(customer: string): Promise<number | null> {
    if (!options.checkout) return null;
    try {
      return await options.checkout.businessTaxIdCount(customer);
    } catch (err) {
      if (err instanceof StripeGatewayError) return null;
      throw err;
    }
  }

  /** The person named by id or email; NOT_FOUND if there is no such person. */
  async function personId(body: { userId?: string | undefined; userEmail?: string | undefined }): Promise<string> {
    const user = body.userId !== undefined ? await store.users.getById(body.userId) : await store.users.findByEmail(normalizeEmail(body.userEmail ?? ''));
    if (!user) throw new ApiError('NOT_FOUND', 'User not found');
    return user.id;
  }

  /** One audit row per profile the change reaches: the person's own profiles, or the one profile. */
  async function auditOn(target: { userId: string | null; organizationId: string | null }, row: Omit<AuditEventInput, 'organizationId'>): Promise<AuditEventInput[]> {
    const organizationIds = target.organizationId ? [target.organizationId] : (await ownedProfilesOf(store, target.userId!)).map((o) => o.id);
    return organizationIds.map((organizationId) => ({ ...row, organizationId }));
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/billing/grants',
      tags: ['Admin'],
      summary: 'Grant billing coverage to a person (their own profiles) or to one profile',
      description:
        'MUT-752 (ADR-296): with `cohort` it is a pilot grant: a person only, never ACCOUNTANT, ending on `expiresAt` or 60 days from now; `referredByUserId` names ' +
        'the referring accountant (only with `cohort`; 404 if unknown). Extending a pilot is a revoke and a new grant.',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: CreateEntitlementGrantRequestSchema } } } },
      responses: {
        201: { description: 'Granted', content: { 'application/json': { schema: EntitlementGrantSchema } } },
        404: errorResponse('No such user or organization'),
        422: errorResponse('Validation failed'),
        ...adminErrors,
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      assertFutureExpiry(body.expiresAt, c.get('now')());
      const target = body.organizationId !== undefined ? { userId: null, organizationId: body.organizationId } : { userId: await personId(body), organizationId: null };
      const grant = await grants.create({ target, tier: body.tier, reason: body.reason, expiresAt: body.expiresAt, cohort: body.cohort, referredByUserId: body.referredByUserId, watchConsent: body.watchConsent, documentsPerMonth: body.documentsPerMonth }, ctxOf(c));
      return c.json(serializeGrant(grant), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/admin/v1/billing/grants/{grantId}',
      tags: ['Admin'],
      summary: "Set or clear a pilot grant's monthly document allowance",
      description: 'MUT-1275: while the grant is live the payer’s document cap is the greater of the plan’s and this. Never shown as a plan limit.',
      security: [{ adminToken: [] }],
      request: { params: GrantIdParam, body: { required: true, content: { 'application/json': { schema: UpdateEntitlementGrantRequestSchema } } } },
      responses: {
        200: { description: 'The grant', content: { 'application/json': { schema: EntitlementGrantSchema } } },
        404: errorResponse('No such grant'),
        422: errorResponse('Not a pilot grant, or revoked'),
        ...adminErrors,
      },
    }),
    async (c) => c.json(serializeGrant(await grants.setAllowance(c.req.valid('param').grantId, c.req.valid('json').documentsPerMonth, ctxOf(c))), 200),
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/billing/grants/{grantId}',
      tags: ['Admin'],
      summary: 'Revoke a grant (it is kept, with revokedAt set); revoking twice changes nothing',
      security: [{ adminToken: [] }],
      request: { params: GrantIdParam },
      responses: {
        200: { description: 'Revoked, or already revoked', content: { 'application/json': { schema: RevokeEntitlementGrantResponseSchema } } },
        404: errorResponse('No such grant'),
        ...adminErrors,
      },
    }),
    async (c) => {
      const result = await grants.revoke(c.req.valid('param').grantId, ctxOf(c));
      return c.json({ grant: serializeGrant(result.grant), revoked: result.revoked }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/billing/grants',
      tags: ['Admin'],
      summary: 'List grants, newest first; active=true keeps only those in force now',
      security: [{ adminToken: [] }],
      request: {
        query: z.object({
          userId: z.string().uuid().optional(),
          organizationId: z.string().uuid().optional(),
          active: z.enum(['true', 'false']).optional(),
        }),
      },
      responses: {
        200: { description: 'Grants', content: { 'application/json': { schema: EntitlementGrantListSchema } } },
        422: errorResponse('Validation failed'),
        ...adminErrors,
      },
    }),
    async (c) => {
      const { userId, organizationId, active } = c.req.valid('query');
      const grants = await store.billing.listGrants({ userId, organizationId, activeAt: active === 'true' ? c.get('now')() : undefined });
      return c.json({ grants: grants.map(serializeGrant) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/billing/accounts/link',
      tags: ['Admin'],
      summary: 'Link a Stripe customer to a person (a pilot subscription made by hand in the dashboard)',
      description: 'Creates the billing account when the customer is new here; `currency` is then required. Linking the same pair again changes nothing.',
      security: [{ adminToken: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: LinkBillingAccountRequestSchema } } } },
      responses: {
        200: { description: 'Linked, or already linked to this person', content: { 'application/json': { schema: LinkBillingAccountResponseSchema } } },
        404: errorResponse('No such user'),
        409: errorResponse('CONFLICT: the customer is linked to someone else, or the person already has another customer'),
        422: errorResponse('Validation failed, or currency missing for a new customer'),
        ...adminErrors,
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const userId = await personId(body);
      const metadata: JsonObject = { stripeCustomerId: body.stripeCustomerId, userId };
      const audit = await auditOn({ userId, organizationId: null }, { actorType: 'ADMIN', actorId: null, action: 'billing.account_linked', entityType: 'user', entityId: userId, metadata, requestId: c.get('requestId') });
      try {
        const { account, linked } = await store.billing.linkAccount({ stripeCustomerId: body.stripeCustomerId, userId, currency: body.currency ?? null, at: c.get('now')(), audit });
        return c.json({ account: serializeBillingAccount(account), linked }, 200);
      } catch (err) {
        if (err instanceof ForeignKeyViolation) throw new ApiError('NOT_FOUND', 'User not found');
        if (err instanceof StateConflict && err.reason === 'CURRENCY_REQUIRED') {
          throw new ApiError('VALIDATION_FAILED', 'This customer is new here: give its currency (ILS or USD)', { field: 'currency' });
        }
        if (err instanceof StateConflict) throw new ApiError('CONFLICT', linkConflictMessage(err.reason), { reason: err.reason });
        throw err;
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/billing/accounts',
      tags: ['Admin'],
      summary: 'List Stripe customers, oldest first; linked=false lists those still to be matched to a person',
      security: [{ adminToken: [] }],
      request: { query: z.object({ linked: z.enum(['true', 'false']).optional() }) },
      responses: {
        200: { description: 'Billing accounts', content: { 'application/json': { schema: BillingAccountListSchema } } },
        422: errorResponse('Validation failed'),
        ...adminErrors,
      },
    }),
    async (c) => {
      const { linked } = c.req.valid('query');
      const accounts = await store.billing.listAccounts({ linked: linked === undefined ? undefined : linked === 'true' });
      return c.json({ accounts: accounts.map(serializeBillingAccount) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/billing/status',
      tags: ['Admin'],
      summary: 'One person’s Stripe mirror and entitlement, with and without operator grants (MUT-360)',
      description:
        'The pilot cutover check: revoke a person’s grant only once `billingWithoutGrants` shows ACTIVE / STRIPE. MUT-362: `countryCheck` flags a ' +
        'linked payer billed outside the consumer countries with no tax ID (asks Stripe for the customer’s tax IDs). Exactly one of userId and email.',
      security: [{ adminToken: [] }],
      request: { query: z.object({ userId: z.string().uuid().optional(), email: z.string().min(3).max(320).optional() }) },
      responses: {
        200: { description: 'Billing status', content: { 'application/json': { schema: BillingStatusSchema } } },
        404: errorResponse('No such person'),
        422: errorResponse('Validation failed'),
        ...adminErrors,
      },
    }),
    async (c) => {
      const query = c.req.valid('query');
      if ((query.userId === undefined) === (query.email === undefined)) throw new ApiError('VALIDATION_FAILED', 'Give exactly one of userId and email');
      const userId = await personId({ userId: query.userId, userEmail: query.email });
      const user = (await store.users.getById(userId))!;
      const owned = await ownedProfilesOf(store, userId);
      const profiles = await Promise.all(
        owned.map(async (organization) => ({
          organization,
          malafatConnected: (await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT'))?.status === 'CONNECTED',
        })),
      );
      const { subscriptions, entitlements } = await billingStatusOf(store, profiles, c.get('now')());
      const accounts = (await store.billing.listAccounts({ linked: true })).filter((a) => a.userId === userId);
      const countryCheck = await Promise.all(
        accounts.map(async (a) => {
          const taxIds = await taxIdsOf(a.stripeCustomerId);
          return { stripeCustomerId: a.stripeCustomerId, country: a.country, taxIds, ...consumerCountryCheck(a.country, taxIds, options.countries) };
        }),
      );
      return c.json(
        {
          user: { id: user.id, email: user.email },
          accounts: accounts.map(serializeBillingAccount),
          subscriptions: subscriptions.map((s) => ({
            stripeSubscriptionId: s.stripeSubscriptionId,
            tier: s.tier,
            status: s.status,
            currentPeriodEnd: s.currentPeriodEnd.toISOString(),
            cancelAtPeriodEnd: s.cancelAtPeriodEnd,
            organizationId: s.organizationId,
            priceLookupKey: s.priceLookupKey,
            payerUserId: s.userId,
          })),
          profiles: owned.map((o) => {
            const e = entitlements.get(o.id)!;
            // MUT-1102 (ADR-388): the wire says OPERATOR during the pilot grace; the operator's view names it.
            const pilotGraceUntil = e.current.source === 'PILOT_GRACE' ? (e.current.until?.toISOString() ?? null) : null;
            return { id: o.id, name: o.name, billing: serializeEntitlement(e.current), billingWithoutGrants: serializeEntitlement(e.withoutGrants), pilotGraceUntil };
          }),
          countryCheck,
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/billing/uncovered',
      tags: ['Admin'],
      summary: 'Profiles the lapse gate would hold read-only or locked, with their active people (MUT-361)',
      description:
        'Every profile that resolves READ_ONLY or LOCKED right now and has at least one ACTIVE member, with those members. Run before a release ' +
        'that turns the gate on (BILLING_GATE): a pilot person here with source NONE needs `billing:grant`. One billing read for every profile.',
      security: [{ adminToken: [] }],
      responses: { 200: { description: 'Uncovered profiles', content: { 'application/json': { schema: BillingUncoveredSchema } } }, ...adminErrors },
    }),
    async (c) => {
      // MUT-2860: the store reviewers' business is in no billing list.
      const organizations = (await store.organizations.list()).filter((o) => !isReviewers(o.id));
      const integrations = await Promise.all(organizations.map((o) => store.integrations.findByOrganizationAndProvider(o.id, 'MALAFAT')));
      const profiles = organizations.map((organization, i) => ({ organization, malafatConnected: integrations[i]?.status === 'CONNECTED' }));
      const entitlements = await entitlementsFor(store, profiles, c.get('now')());
      // MUT-731 (eng review #21): a business read-only for Starter's count is the person's choice to make, not a lapse. One on
      // its bill (MUT-2813, MUT-2855) stays listed: it is read-only until somebody pays.
      const lapsed = organizations.filter((o) => ['READ_ONLY', 'LOCKED'].includes(entitlements.get(o.id)!.state) && !entitlements.get(o.id)!.planLimit);
      const rows = await Promise.all(
        lapsed.map(async (organization) => {
          const members = await store.memberships.listByOrganization(organization.id);
          const users = await Promise.all(members.map((m) => store.users.getById(m.userId)));
          const people = users.flatMap((u) => (u && u.status === 'ACTIVE' ? [{ userId: u.id, email: u.email }] : []));
          return { organizationId: organization.id, name: organization.name, billing: serializeEntitlement(entitlements.get(organization.id)!), people };
        }),
      );
      return c.json({ profiles: rows.filter((r) => r.people.length > 0) }, 200);
    },
  );

  return app;
}

function linkConflictMessage(reason: string): string {
  return reason === 'CUSTOMER_LINKED_ELSEWHERE' ? 'This Stripe customer is already linked to someone else' : 'This person is already linked to another Stripe customer';
}
