import { createRoute, z, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { requireTwoFactor } from '../auth/two-factor-flow.js';
import { ApiError } from '../errors.js';
import { assertClearance, hasClearance, taxAuthorityOff } from '../jurisdictions/offered.js';
import { TaxAuthorityError, type DecisionAnswer, type DecisionChoice } from '../jurisdictions/il/tax-authority/client.js';
import { accessTokenFor, allocationInvoiceId, connectionFrom, logTaxAuthority, newState, readState, statusOf, TAX_AUTHORITY_APP_RETURN, type TaxAuthorityDeps } from '../jurisdictions/il/tax-authority/service.js';
import { planLimitError, type TaxAuthorityPlan } from '../issuing/tax-authority-plan.js';
import type { JsonObject, LedgerStore, Organization } from '../repositories/ports.js';
import { managedByOf } from '../issuing/managed-by.js';
import type { UsagePlan } from '../usage/kinds.js';
import { ALLOCATION_HOLD_STATUSES, OPEN_ALLOCATION_HOLD_STATUSES } from '../repositories/ports.js';
import { allocationHoldView, authorityMessageOf } from '../issuing/allocation-hold.js';
import { AllocationDecisionRequestSchema, AllocationHoldListSchema, TaxAuthorityConnectRequestSchema, TaxAuthorityConnectSchema, TaxAuthorityStatusSchema, UniformFileTransmissionListSchema, UniformFileTransmissionRequestSchema, UniformFileTransmissionSchema } from '../schemas.js';
import { refreshTransmission, transmitUniformFile, type TransmitOutcome } from '../jurisdictions/il/tax-authority/transmit.js';
import type { UniformFileTransmissionRecord } from '../repositories/ports.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-571 (ADR-264): connecting a profile to the Tax Authority. The owner asks for the authorize URL (a signed,
 * ten-minute `state` names the profile and the person), signs in at the Tax Authority, and its browser comes back to
 * the unauthenticated callback, which checks the state, swaps the code for tokens and stores them sealed. Then it sends
 * the browser back to the portal's invoicing setup: the portal the person pressed Connect on (signed into the state),
 * else this server's own portal when it serves one; with neither (an API-only server, a forged or late state) it
 * answers a short page of its own, never an address with no page behind it.
 * MUT-2413: a connect the phone app started (`client: "app"`) goes back to the app's own fixed address instead.
 * MUT-572: the owner reports a held allocation's choice (cancel, or a hearing; "continue" is the issue itself).
 * MUT-736 (ADR-282): the connection is a paid-plan feature. On Starter, connect and decisions refuse with 409
 * PLAN_LIMIT, a callback stores nothing (`taxAuthority=plan`), and a kept connection reads `suspended`: never deleted,
 * so it is connected again on a paid plan with no new setup. Disconnect always works.
 */
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

export interface TaxAuthorityRouteDeps {
  store: TaxAuthorityDeps['store'];
  taxAuthority: TaxAuthorityDeps | null;
  issuingProfile: (c: Context<AppEnv>, write: boolean) => Promise<Organization>;
  /** MUT-726 (ADR-513 d5): connecting and disconnecting are setup: on a Malafat firm, its Partner from Malafat only. Absent = `issuingProfile(c, true)`. */
  setupProfile?: (c: Context<AppEnv>) => Promise<Organization>;
  audit: (c: Context<AppEnv>, action: string, entityType: string, entityId: string, metadata?: JsonObject) => Promise<unknown>;
  portalOrigin: string | null;
  /** This server serves the portal itself (PORTAL_DIST_DIR): its pages exist at PORTAL_ORIGIN, or its own origin. */
  servesPortal: boolean;
  vatNumberOf: (organizationId: string) => Promise<number | null>;
  /** MUT-736: whether the payer's plan includes the connection (`taxAuthorityPlanOf`). */
  planOf: (organization: Organization, now: Date) => Promise<TaxAuthorityPlan & { plan: UsagePlan }>;
  /** MUT-736: a paid plan can be bought on this server now (Checkout configured): the refusal's `canUpgrade`. */
  canUpgrade: boolean;
  /** MUT-1321: the range's rules (a real day, not past today); throws a 422 like the download's. */
  assertUniformRange?: (organization: Organization, now: Date, from: string, to: string) => void;
  /** MUT-1321: the period's INI and BKM bytes (the same build as the download) and the issuer's case number. */
  uniformFilesOf?: (organization: Organization, range: { from: string; to: string }, now: Date) => Promise<{ caseNumber: number; ini: Uint8Array; bkm: Uint8Array }>;
}

/** MUT-1321: the portal's view of a send. */
const transmissionView = (r: UniformFileTransmissionRecord) => ({
  id: r.id,
  from: r.rangeFrom,
  to: r.rangeTo,
  ini: r.iniStatus as 'Uploaded' | 'Approved' | 'Rejected' | null,
  bkm: r.bkmStatus as 'Uploaded' | 'Approved' | 'Rejected' | null,
  description: r.description,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** MUT-1321: what a refused send tells the person. The Tax Authority's own words and any signed link stay out of it. */
function refusalOf(outcome: Exclude<TransmitOutcome, { kind: 'sent' }>): ApiError {
  switch (outcome.kind) {
    case 'not_connected': return new ApiError('CONFLICT', 'Connect this profile to the Tax Authority first', { reason: 'TAX_AUTHORITY_NOT_CONNECTED' });
    case 'unauthorized': return new ApiError('CONFLICT', 'The Tax Authority connection ended; connect again', { reason: 'TAX_AUTHORITY_RECONNECT' });
    case 'too_large': return new ApiError('VALIDATION_FAILED', 'The file is too large to send', { reason: 'UNIFORM_FILE_TOO_LARGE' });
    case 'no_requirement': return new ApiError('VALIDATION_FAILED', 'No file is required for this business', { reason: 'UNIFORM_FILE_NO_REQUIREMENT' });
    case 'no_permission': return new ApiError('VALIDATION_FAILED', 'No permission for this business', { reason: 'UNIFORM_FILE_NO_PERMISSION' });
    case 'refused': return new ApiError('VALIDATION_FAILED', 'The Tax Authority did not accept the request', { reason: 'UNIFORM_FILE_REJECTED' });
    default: return new ApiError('TAX_AUTHORITY_UNAVAILABLE', 'The Tax Authority did not answer; try again shortly');
  }
}

/** MUT-736: a kept connection on a plan without it reads `suspended` (nothing is deleted). */
const serialize = (status: ReturnType<typeof statusOf>, plan: TaxAuthorityPlan) => {
  const planView = { allowed: plan.allowed, nextPlan: plan.nextPlan };
  if (status.state === 'none') return { state: status.state, connectedAt: null, until: null, environment: null, plan: planView };
  return { state: plan.allowed ? status.state : ('suspended' as const), connectedAt: status.connectedAt.toISOString(), until: status.until?.toISOString() ?? null, environment: status.environment, plan: planView };
};

export function registerTaxAuthorityRoutes(app: OpenAPIHono<AppEnv>, deps: TaxAuthorityRouteDeps): void {
  const off = taxAuthorityOff;
  /** MUT-2754: the profile, only where its country has a Tax Authority to connect to. Disconnecting never asks. */
  const clearedProfile = async (c: Context<AppEnv>, write: boolean) => {
    const organization = await deps.issuingProfile(c, write);
    await assertClearance(deps.store, organization.id);
    return organization;
  };
  const configured = (): TaxAuthorityDeps => {
    if (!deps.taxAuthority) throw off();
    return deps.taxAuthority;
  };
  /** MUT-736: refuses unless the payer's plan includes the connection. */
  const requirePlan = async (organization: Organization, now: Date) => {
    const plan = await deps.planOf(organization, now);
    if (!plan.allowed) throw planLimitError({ limit: 'taxAuthority', plan: plan.plan, nextPlan: plan.nextPlan, canUpgrade: deps.canUpgrade });
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/tax-authority',
      tags: ['Issuing'],
      summary: 'Whether this profile is connected to the Tax Authority',
      description:
        'MUT-571: `connected` until the consent ends (90 days), then `expired` (connect again); `none` before the first connect. MUT-736: `suspended` while the payer’s plan has no connection (Starter), and `plan` says whether it does. 404 when this server has no Tax Authority connection configured.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The connection', TaxAuthorityStatusSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const ta = configured();
      const organization = await clearedProfile(c, false);
      const now = c.get('now')();
      const [connection, plan] = await Promise.all([deps.store.issuing.getTaxConnection(organization.id), deps.planOf(organization, now)]);
      const managed = managedByOf(organization, c.get('malafatFirmIssuing'));
      return c.json({ ...serialize(statusOf(connection, ta.client.environment, now), plan), ...(managed ? { managedBy: managed } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing/tax-authority/connect',
      tags: ['Issuing'],
      summary: 'Start connecting this profile to the Tax Authority',
      description:
        'MUT-571: answers the Tax Authority sign-in address to open in the browser. Its `state` is good for 10 minutes and names this profile and person. Owner only. MUT-736: 409 PLAN_LIMIT (`details`: limit taxAuthority, plan, nextPlan, canUpgrade) when the payer’s plan has no connection (Starter). MUT-2413: `client: "app"` brings the browser back to the phone app.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), requireTwoFactor(deps.store)] as const,
      request: { body: { required: false, content: { 'application/json': { schema: TaxAuthorityConnectRequestSchema } } } },
      responses: { 200: json('Where to sign in', TaxAuthorityConnectSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const ta = configured();
      const organization = await (deps.setupProfile ? deps.setupProfile(c) : deps.issuingProfile(c, true));
      await assertClearance(deps.store, organization.id);
      await requirePlan(organization, c.get('now')());
      const { user } = sessionAuth(c);
      const body = c.req.valid('json');
      const app = body.client === 'app';
      // MUT-2413: the app's address is this server's constant; naming another one beside it is refused.
      if (app && body.returnTo !== undefined) throw returnToRefused();
      const destination = app ? { app } : { returnOrigin: returnOriginOf(c, deps.portalOrigin), returnTo: await allowedReturnTo(c, deps.store, organization) };
      return c.json({ authorizeUrl: ta.client.authorizeUrl(newState(ta.stateSecret, c.get('now')(), { profileId: organization.id, userId: user.id, ...destination })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/tax-authority/callback',
      tags: ['Issuing'],
      summary: 'Where the Tax Authority sends the browser back after sign-in',
      description:
        'MUT-571: unauthenticated; trusts only its signed `state`. Swaps the code for tokens, stores them sealed, and redirects to the invoicing setup of the portal Connect was pressed on (else this server\'s own portal) with `taxAuthority=connected`, `refused` (the owner did not consent), `failed`, or `plan` (MUT-736: the payer’s plan no longer includes the connection; nothing exchanged or stored). MUT-2413: a connect started with `client: "app"` redirects to `mutaba3a://auth/tax-authority?taxAuthority=<outcome>`, which carries only the outcome. With no portal to return to, or a forged or late state, it answers a short page saying what happened.',
      security: [],
      request: { query: z.object({ code: z.string().max(4096).optional(), state: z.string().max(2048).optional(), error: z.string().max(200).optional() }) },
      responses: { 302: { description: 'Back to the portal, the Malafat page or the phone app' }, 200: { description: 'Done (no portal configured)', content: { 'text/html': { schema: z.string() } } } },
    }),
    async (c) => {
      const ta = configured();
      const now = c.get('now')();
      const { code, state, error } = c.req.valid('query');
      const claim = state ? readState(ta.stateSecret, state, now) : null;
      if (!claim && (state || code)) await ta.alerts?.connectCallbackRejected(c);
      // The Tax Authority sends `error` (access_denied) when the owner declines; nothing is exchanged then.
      let outcome: 'connected' | 'refused' | 'failed' | 'plan' = claim && error ? 'refused' : 'failed';
      // MUT-736: the plan may have changed since Connect; on one without the connection nothing is exchanged or stored.
      const profile = claim && code && !error ? await ta.store.organizations.getById(claim.profileId) : null;
      // MUT-2754: so may the country; outside a Tax Authority's nothing is exchanged either, and it reads `failed`.
      const cleared = profile !== null && (await hasClearance(ta.store, profile.id));
      if (cleared && !(await deps.planOf(profile, now)).allowed) outcome = 'plan';
      else if (cleared && claim && code && !error) {
        try {
          const tokens = await ta.client.exchangeCode(code);
          await ta.store.issuing.putTaxConnection(connectionFrom(ta, tokens, { organizationId: claim.profileId, connectedByUserId: claim.userId, connectedAt: now, refreshExpiresAt: null }, now));
          await ta.store.audit.append({ organizationId: claim.profileId, actorType: 'USER', actorId: claim.userId, action: 'tax_authority.connected', entityType: 'issuer_details', entityId: claim.profileId, requestId: c.get('requestId') });
          logTaxAuthority(ta, 'tax_authority.connected', { userId: claim.userId, organizationId: claim.profileId, requestId: c.get('requestId') });
          outcome = 'connected';
          // MUT-1151 (ADR-420): every owner of the profile hears of a new connection at once.
          await ta.alerts?.taxAuthority(c, 'connected', claim.profileId);
        } catch (err) {
          // The reason is kept (never the code or a token); the browser just hears it failed.
          if (claim) {
            logTaxAuthority(ta, 'tax_authority.connect_failed', { userId: claim.userId, organizationId: claim.profileId, outcome: String(err instanceof TaxAuthorityError ? err.status : 'error'), requestId: c.get('requestId') });
            await ta.store.audit.append({ organizationId: claim.profileId, actorType: 'USER', actorId: claim.userId, action: 'tax_authority.connect_failed', entityType: 'issuer_details', entityId: claim.profileId, metadata: { status: err instanceof TaxAuthorityError ? err.status : null }, requestId: c.get('requestId') });
          }
        }
      }
      // MUT-2413: only the outcome leaves; the app reads the connection again with its own session.
      if (claim?.app) return c.redirect(`${TAX_AUTHORITY_APP_RETURN}?taxAuthority=${outcome}`, 302);
      // MUT-726: a connect started from Malafat goes back to the Malafat page it came from.
      if (claim?.returnTo) {
        const back = new URL(claim.returnTo);
        back.searchParams.set('taxAuthority', outcome);
        return c.redirect(back.toString(), 302);
      }
      const portal = claim?.returnOrigin ?? (deps.servesPortal ? setupLinkOrigin(deps.portalOrigin ?? undefined, c.req.url) : null);
      if (portal && claim) return c.redirect(`${portal.replace(/\/+$/, '')}/p/${claim.profileId}/you/invoicing?taxAuthority=${outcome}`, 302);
      return c.html(callbackPage(outcome), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issuing/tax-authority',
      tags: ['Issuing'],
      summary: 'Disconnect this profile from the Tax Authority',
      description: 'MUT-571: the stored tokens are deleted. Issuing above the allocation threshold then waits for a new connection. Owner only.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      responses: { 204: { description: 'Disconnected' }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const ta = configured();
      const organization = await (deps.setupProfile ? deps.setupProfile(c) : deps.issuingProfile(c, true));
      if (await deps.store.issuing.deleteTaxConnection(organization.id)) {
        await deps.audit(c, 'tax_authority.disconnected', 'issuer_details', organization.id);
        logTaxAuthority(ta, 'tax_authority.disconnected', { userId: c.get('identity')?.user.id ?? null, organizationId: organization.id, requestId: c.get('requestId') });
        await ta.alerts?.taxAuthority(c, 'disconnected', organization.id);
      }
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing/allocation-decisions',
      tags: ['Issuing'],
      summary: 'Report the choice for a held allocation number',
      description:
        'MUT-736: 409 PLAN_LIMIT on a plan without the connection (Starter). MUT-572: after a 409 ALLOCATION_HELD, CANCEL abandons the invoice at the Tax Authority, naming the held request by its Idempotency-Key (`heldKey` on the refusal). MUT-1952 (ADR-560): the owner may only CANCEL; FURTHER_OBJECTION (ask for a hearing) and issuing without a number are the profile\'s accountant\'s (403 ACCOUNTANT_DECISION_REQUIRED for the owner; POST /v1/clients/{profileId}/allocation-holds/{heldKey}/decision). Issuing without a number is the issue sent again with a new key and `withoutAllocation.heldKey` once the accountant approved (409 ACCOUNTANT_APPROVAL_REQUIRED before); that reports CONTINUE. Reverse charge is not offered yet (ADR-264).',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), requireTwoFactor(deps.store)] as const,
      request: { body: { required: true, content: { 'application/json': { schema: AllocationDecisionRequestSchema } } } },
      responses: { 204: { description: 'Reported' }, ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const ta = configured();
      const organization = await clearedProfile(c, true);
      const { heldKey, choice } = c.req.valid('json');
      // MUT-1952 (ADR-560): a hearing is the accountant's to ask for; the owner only abandons the invoice.
      if (choice !== 'CANCEL') throw new ApiError('READ_ONLY_PROFILE', 'Your accountant decides this', { reason: 'ACCOUNTANT_DECISION_REQUIRED', choice });
      await requirePlan(organization, c.get('now')());
      const now = c.get('now')();
      const { user } = sessionAuth(c);
      await reportDecision(ta, deps, organization.id, heldKey, choice, userNameOf(user), now);
      await deps.store.issuing.decideAllocationHold({ organizationId: organization.id, requestKey: heldKey, from: OPEN_ALLOCATION_HOLD_STATUSES, to: 'CANCELLED', decision: { byUserId: user.id, via: 'OWNER' }, at: now });
      await deps.audit(c, 'issued_document.allocation_decision', 'issuer_details', organization.id, { choice, via: 'owner' });
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/allocation-holds',
      tags: ['Issuing'],
      summary: 'The profile\'s issues the Tax Authority is holding for an allocation number',
      description:
        'MUT-1952 (ADR-560): the open holds (HELD, REVIEW_REQUESTED, CONTINUE_APPROVED), newest first, at most 20; `status=all` adds the decided ones. A hold appears the moment the issue answers 409 ALLOCATION_HELD (`heldKey` is its key), so a reload still finds it. `CONTINUE_APPROVED` means the accountant allowed issuing without a number: send the issue again with a new key and `withoutAllocation.heldKey`. `message` is the Tax Authority\'s own text (untranslated). 404 when this server has no Tax Authority connection configured.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: z.object({ status: z.enum(['open', 'all']).optional() }) },
      responses: { 200: json('The holds', AllocationHoldListSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      configured();
      const organization = await clearedProfile(c, false);
      const statuses = c.req.valid('query').status === 'all' ? ALLOCATION_HOLD_STATUSES : OPEN_ALLOCATION_HOLD_STATUSES;
      return c.json({ holds: (await deps.store.issuing.allocationHolds(organization.id, statuses, 20)).map(allocationHoldView) }, 200);
    },
  );

  // MUT-1321: sending the unified files (INI and BKM) to the Tax Authority, and following their status.
  const uniform = () => {
    if (!deps.uniformFilesOf || !deps.assertUniformRange) throw off();
    return { filesOf: deps.uniformFilesOf, assertRange: deps.assertUniformRange };
  };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing/uniform-file/transmissions',
      tags: ['Issuing'],
      summary: 'Send the uniform files for a date range to the Tax Authority',
      description:
        'MUT-1321: builds the same INI and BKMVDATA as the download for `from`…`to`, asks the Tax Authority for upload links for the issuer’s case number, and uploads both files. Answers 201 with the send, both files `Uploaded`; read the Tax Authority’s answer with the refresh POST. 409 TAX_AUTHORITY_NOT_CONNECTED / TAX_AUTHORITY_RECONNECT, 422 UNIFORM_FILE_TOO_LARGE / UNIFORM_FILE_NO_REQUIREMENT / UNIFORM_FILE_NO_PERMISSION / UNIFORM_FILE_REJECTED, 502 TAX_AUTHORITY_UNAVAILABLE (nothing was recorded; send again). A paid plan, as the connection. The owner only.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write'), requireTwoFactor(deps.store)] as const,
      request: { body: { required: true, content: { 'application/json': { schema: UniformFileTransmissionRequestSchema } } } },
      responses: { 201: json('The send', UniformFileTransmissionSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const ta = configured();
      const { filesOf, assertRange } = uniform();
      const organization = await clearedProfile(c, true);
      const now = c.get('now')();
      await requirePlan(organization, now);
      const { from, to } = c.req.valid('json');
      assertRange(organization, now, from, to);
      const { caseNumber, ini, bkm } = await filesOf(organization, { from, to }, now);
      const outcome = await transmitUniformFile(ta, { organizationId: organization.id, userId: sessionAuth(c).user.id, caseNumber, range: { from, to }, ini, bkm, now, id: crypto.randomUUID() });
      if (outcome.kind !== 'sent') throw refusalOf(outcome);
      await deps.audit(c, 'uniform_file.sent', 'uniform_file_transmission', outcome.record.id, { from, to, uniqueId: outcome.record.uniqueId });
      return c.json(transmissionView(outcome.record), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issuing/uniform-file/transmissions',
      tags: ['Issuing'],
      summary: 'The sends of the uniform files to the Tax Authority, newest first',
      description: 'MUT-1321: the last 20, as stored (no call to the Tax Authority; the refresh POST reads one).',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: json('The sends', UniformFileTransmissionListSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      uniform();
      const organization = await clearedProfile(c, false);
      const rows = await deps.store.issuing.listUniformFileTransmissions(organization.id, 20);
      return c.json({ transmissions: rows.map(transmissionView) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issuing/uniform-file/transmissions/{id}/refresh',
      tags: ['Issuing'],
      summary: 'Read the Tax Authority’s answer for one send now',
      description: 'MUT-1321: asks the Tax Authority for each file’s status (Uploaded, Approved or Rejected with its reason) and stores it. When it cannot be read the stored status is returned unchanged. 409 TAX_AUTHORITY_RECONNECT when the connection ended. The owner only.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: z.object({ id: z.string().uuid() }) },
      responses: { 200: json('The send', UniformFileTransmissionSchema), ...conflictResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const ta = configured();
      uniform();
      const organization = await clearedProfile(c, true);
      const record = await deps.store.issuing.getUniformFileTransmission(organization.id, c.req.valid('param').id);
      if (!record) throw new ApiError('NOT_FOUND', 'Not found', { reason: 'TRANSMISSION_NOT_FOUND' });
      const out = await refreshTransmission(ta, record, c.get('now')());
      if (out.kind === 'unauthorized') throw refusalOf({ kind: 'unauthorized' });
      return c.json(transmissionView(out.record), 200);
    },
  );
}

/** Who the Tax Authority is told decided or issued: the person's name, else their email (as on the Approval). */
const userNameOf = (user: { displayName?: string | null; email: string }) => user.displayName?.trim() || user.email;

/** Reports a held invoice's choice to the Tax Authority (InvoiceDecision); throws when it isn't heard. */
export async function reportDecision(ta: TaxAuthorityDeps, deps: Pick<TaxAuthorityRouteDeps, 'vatNumberOf'>, organizationId: string, heldKey: string, choice: DecisionChoice, userName: string, now: Date): Promise<void> {
  const token = await accessTokenFor(ta, organizationId, now);
  if (!token) throw new ApiError('CONFLICT', 'Connect this profile to the Tax Authority first', { reason: 'TAX_AUTHORITY_NOT_CONNECTED' });
  const vatNumber = await deps.vatNumberOf(organizationId);
  if (vatNumber === null) throw new ApiError('VALIDATION_FAILED', 'Add the business details printed on documents first', { reason: 'ISSUER_DETAILS_REQUIRED' });
  let answer: DecisionAnswer;
  try {
    answer = await ta.client.decide(token, choice, { invoiceId: allocationInvoiceId(organizationId, heldKey), vatNumber, accountingSoftwareNumber: ta.accountingSoftwareNumber, userName });
  } catch {
    throw new ApiError('TAX_AUTHORITY_UNAVAILABLE', 'The Tax Authority did not answer; try again shortly');
  }
  if (!answer.ok) throw new ApiError('VALIDATION_FAILED', 'The Tax Authority did not accept the choice', { reason: 'ALLOCATION_DECISION_REFUSED', message: answer.message, errors: answer.errors, authorityMessage: authorityMessageOf(answer.message, answer.errors) });
}

const returnToRefused = () => new ApiError('VALIDATION_FAILED', 'This return address is not allowed', { field: 'returnTo', reason: 'RETURN_TO_NOT_ALLOWED' });

const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/**
 * The portal the person pressed Connect on, to return to after the Tax Authority: the request's Origin, but only one
 * that is this server's portal (PORTAL_ORIGIN, or the API's own origin when it has none) or, on a local server, a
 * loopback dev portal (the Vite one on another port). Anything else (a phone's request with no Origin, a foreign site)
 * signs no origin into the state, so the callback falls back to this server's own portal or its own page.
 */
/**
 * MUT-726 (ADR-513 d5): Malafat may name where the browser returns after the Tax Authority's sign-in: an https URL on
 * an origin the operator allowed for this firm's integration (422 RETURN_TO_NOT_ALLOWED otherwise).
 */
async function allowedReturnTo(c: Context<AppEnv>, store: Pick<LedgerStore, 'integrations'>, organization: Organization): Promise<string | null> {
  if (!(c.req.header('content-type') ?? '').includes('application/json')) return null;
  const body = (await c.req.json().catch(() => ({}))) as { returnTo?: unknown };
  if (body.returnTo === undefined || body.returnTo === null) return null;
  if (typeof body.returnTo !== 'string' || body.returnTo.length > 2000) throw returnToRefused();
  let url: URL;
  try {
    url = new URL(body.returnTo);
  } catch {
    throw returnToRefused();
  }
  const integration = await store.integrations.findByOrganizationAndProvider(organization.id, 'MALAFAT');
  if (url.protocol !== 'https:' || !integration || integration.status !== 'CONNECTED' || !integration.returnHosts.includes(url.origin)) throw returnToRefused();
  return url.toString();
}

function returnOriginOf(c: Context<AppEnv>, portalOrigin: string | null): string | null {
  const origin = c.req.header('origin');
  if (!origin || origin === 'null') return null;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return null;
  }
  if (parsed.origin !== origin) return null;
  if (portalOrigin && origin === new URL(portalOrigin).origin) return origin;
  if (origin === setupLinkOrigin(portalOrigin ?? undefined, c.req.url)) return origin;
  const localServer = portalOrigin ? LOOPBACK_ORIGIN.test(new URL(portalOrigin).origin) : LOOPBACK_ORIGIN.test(new URL(c.req.url).origin);
  return localServer && LOOPBACK_ORIGIN.test(origin) ? origin : null;
}

const PAGE_WORDS = {
  connected: { en: 'Connected to the Tax Authority. You can close this window and go back to MTB3A.', ar: 'رُبط حسابك بسلطة الضرائب. يمكنك إغلاق هذه النافذة والعودة إلى متابعة.', he: 'החיבור לרשות המסים הושלם. אפשר לסגור את החלון ולחזור ל-MTB3A.' },
  refused: { en: 'The connection was not approved on the Tax Authority’s site. Close this window and choose Connect to the Tax Authority again when you are ready.', ar: 'لم تحصل الموافقة على الربط في موقع سلطة الضرائب. أغلق هذه النافذة واختر «الربط بسلطة الضرائب» مجددًا حين تكون مستعدًا.', he: 'החיבור לא אושר באתר רשות המסים. אפשר לסגור את החלון ולבחור שוב בחיבור לרשות המסים.' },
  failed: { en: 'The connection to the Tax Authority did not complete. Close this window and try again.', ar: 'لم يكتمل الربط بسلطة الضرائب. أغلق هذه النافذة وحاول مجددًا.', he: 'החיבור לרשות המסים לא הושלם. אפשר לסגור את החלון ולנסות שוב.' },
  plan: { en: 'Nothing was connected. Close this window and go back to MTB3A.', ar: 'لم يُربط شيء. أغلق هذه النافذة وعُد إلى متابعة.', he: 'לא חובר דבר. אפשר לסגור את החלון ולחזור ל-MTB3A.' },
} as const;

/** The callback's own page, when there is no portal to return to: what happened, in Arabic first, then Hebrew, then English. */
function callbackPage(outcome: keyof typeof PAGE_WORDS): string {
  const words = PAGE_WORDS[outcome];
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MTB3A</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.6"><p>${words.ar}</p><p lang="he" dir="rtl">${words.he}</p><p lang="en" dir="ltr">${words.en}</p></body></html>`;
}
