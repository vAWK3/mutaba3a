import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { requireTwoFactor } from '../auth/two-factor-flow.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { clientDoor } from '../client-records/service.js';
import { ApiError } from '../errors.js';
import { assertClearance, taxAuthorityOff } from '../jurisdictions/offered.js';
import { allocationHoldView, HOLD_CHOICE_FROM, HOLD_CHOICE_TO } from '../issuing/allocation-hold.js';
import { planLimitError, taxAuthorityPlanOf } from '../issuing/tax-authority-plan.js';
import type { TaxAuthorityDeps } from '../jurisdictions/il/tax-authority/service.js';
import { type LedgerStore, OPEN_ALLOCATION_HOLD_STATUSES } from '../repositories/ports.js';
import { AccountantHoldDecisionRequestSchema, AllocationHoldSchema, ClientAllocationHoldListSchema, ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';
import { notifyOwnerOfHoldDecision } from '../support/hold-decision-notice.js';
import type { ThreadDeps } from '../support/threads.js';
import { reportDecision } from './tax-authority.js';

/**
 * MUT-1952 (ADR-560): the accountant acts on an issue the Tax Authority is holding for its allocation number. The owner's
 * client can only cancel; issuing without a number and asking the Tax Authority for a review are the accountant's. A narrow
 * write under /v1/clients (ADR-343 d1: the profile guard keeps refusing every profile write by an accountant credential).
 * Session only, no X-Mutaba3a-Profile; the client is named in the path and must be an ACTIVE grant of the caller, readable
 * under the Accountant plan (else one 404, 402 past the free client books). Deciding also needs a writing grant while
 * ACCOUNTANT_WRITE is on (else 403 READ_ONLY_PROFILE, reason ACCOUNTANT_READ_ONLY); reading does not.
 *
 *   GET  /v1/clients/{profileId}/allocation-holds                      the client's open holds, and whether this grant decides
 *   POST /v1/clients/{profileId}/allocation-holds/{heldKey}/decision   CONTINUE (approve), CANCEL, FURTHER_OBJECTION
 *
 * CONTINUE approves: the Tax Authority hears it when the owner's client re-sends the issue with `withoutAllocation.heldKey`.
 * CANCEL and FURTHER_OBJECTION are reported to the Tax Authority at once, under the accountant's name. Audited
 * `issued_document.allocation_decision` on the profile with `via: accountant`. The Tax Authority's own text is never logged.
 */
export const CLIENT_ALLOCATION_HOLD_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/clients/:profileId/allocation-holds',
  'POST /v1/clients/:profileId/allocation-holds/:heldKey/decision',
]);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const HoldParamSchema = ProfileIdParamSchema.extend({ heldKey: z.string().min(8).max(128).openapi({ param: { name: 'heldKey', in: 'path' } }) });
const HOLDS_PAGE = 50;

export interface ClientAllocationHoldRouteOptions {
  /** The store beneath every guard: the grant check, the hold and the Tax Authority's token (a refresh writes it) are all read and written here. */
  baseStore: LedgerStore;
  /** Null on a server with no Tax Authority connection configured: both routes answer 404. */
  taxAuthority: TaxAuthorityDeps | null;
  accountantPlan?: AccountantPlanConfig;
  /** A paid plan can be bought here: the Upgrade on a PLAN_LIMIT refusal. */
  canUpgrade: boolean;
  /** The conversation machinery (ACCOUNTANT_THREADS on): the owner is told of a decision in the accountant's thread, with a push. Absent: no message. */
  notify?: { deps: ThreadDeps; dispatchSoon: (now: Date) => void };
}

export function clientAllocationHoldRoutes(options: ClientAllocationHoldRouteOptions): OpenAPIHono<AppEnv> {
  const { baseStore } = options;
  const plan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();
  const notFound = () => new ApiError('NOT_FOUND', 'Not found');
  const configured = (): TaxAuthorityDeps => {
    if (!options.taxAuthority) throw taxAuthorityOff();
    return { ...options.taxAuthority, store: baseStore };
  };

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/{profileId}/allocation-holds',
      tags: ['Issuing'],
      summary: 'A client\'s issues the Tax Authority is holding for an allocation number',
      description:
        'MUT-1952 (ADR-560): the open holds (HELD, REVIEW_REQUESTED, CONTINUE_APPROVED), newest first, at most 50: each with the document\'s type, date, total, the client\'s customer and the Tax Authority\'s own message (untranslated). `canWrite` says whether this grant may decide (else the decision call answers 403 ACCOUNTANT_READ_ONLY). An ACTIVE grant on the profile, else 404. Since 1.432.0-mut1952.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: {
        200: { description: 'The holds', content: { 'application/json': { schema: ClientAllocationHoldListSchema } } },
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
        404: errorResponse('Not one of your clients, or this server has no Tax Authority connection'),
      },
    }),
    async (c) => {
      configured();
      const { profileId } = c.req.valid('param');
      const grant = await clientDoor(baseStore, baseStore, plan, c.get('identity').user.id, profileId, c.get('now')(), c.get('accountantOffice'));
      await assertClearance(baseStore, profileId);
      const holds = await baseStore.issuing.allocationHolds(profileId, OPEN_ALLOCATION_HOLD_STATUSES, HOLDS_PAGE);
      return c.json({ holds: holds.map(allocationHoldView), canWrite: c.get('accountantWrite') === true && grant.canWrite }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/{profileId}/allocation-holds/{heldKey}/decision',
      tags: ['Issuing'],
      summary: 'Decide on a held allocation number: issue without one, cancel, or ask for a review',
      description:
        'MUT-1952 (ADR-560): CONTINUE (from HELD or REVIEW_REQUESTED) approves issuing without a number: the hold becomes CONTINUE_APPROVED and the owner\'s client re-sends the issue (new key, `withoutAllocation.heldKey`), which tells the Tax Authority. CANCEL (from any open status) abandons the invoice at the Tax Authority. FURTHER_OBJECTION (from HELD) asks the Tax Authority for a review. CANCEL and FURTHER_OBJECTION are reported to the Tax Authority now, under the accountant\'s name: 422 ALLOCATION_DECISION_REFUSED with its text, 502 TAX_AUTHORITY_UNAVAILABLE (nothing changed; try again). 409 ALLOCATION_HOLD_STATE when the hold is not in a status the choice starts from (`status`); 409 PLAN_LIMIT on a plan without the connection. 403 READ_ONLY_PROFILE reason ACCOUNTANT_READ_ONLY without a writing grant. Needs the two-step sign-in where the issuing gate is on. Since 1.432.0-mut1952.',
      security: SESSION_ONLY,
      middleware: [requireTwoFactor(baseStore)] as const,
      request: { params: HoldParamSchema, body: { required: true, content: { 'application/json': { schema: AccountantHoldDecisionRequestSchema } } } },
      responses: {
        200: { description: 'The hold now', content: { 'application/json': { schema: AllocationHoldSchema } } },
        402: errorResponse('ACCOUNTANT_PLAN_REQUIRED: this client is past the free client books'),
        403: errorResponse('READ_ONLY_PROFILE, reason ACCOUNTANT_READ_ONLY'),
        404: errorResponse('Not one of your clients, no such hold, or this server has no Tax Authority connection'),
        409: errorResponse('ALLOCATION_HOLD_STATE, PLAN_LIMIT or TAX_AUTHORITY_NOT_CONNECTED'),
        422: errorResponse('ALLOCATION_DECISION_REFUSED: the Tax Authority did not accept the choice'),
        502: errorResponse('TAX_AUTHORITY_UNAVAILABLE'),
      },
    }),
    async (c) => {
      const ta = configured();
      const { profileId, heldKey } = c.req.valid('param');
      const { choice } = c.req.valid('json');
      const { user } = c.get('identity');
      const now = c.get('now')();
      const grant = await clientDoor(baseStore, baseStore, plan, user.id, profileId, now, c.get('accountantOffice'));
      await assertClearance(baseStore, profileId);
      if (!(c.get('accountantWrite') === true && grant.canWrite)) throw new ApiError('READ_ONLY_PROFILE', 'Your access to this client is read-only', { reason: 'ACCOUNTANT_READ_ONLY' });
      const organization = await baseStore.organizations.getById(profileId);
      const hold = organization ? await baseStore.issuing.allocationHold(profileId, heldKey) : null;
      if (!organization || !hold) throw notFound();
      if (!HOLD_CHOICE_FROM[choice].includes(hold.status)) throw new ApiError('CONFLICT', 'This held invoice was already decided', { reason: 'ALLOCATION_HOLD_STATE', status: hold.status });
      const taxPlan = await taxAuthorityPlanOf(baseStore, organization, now);
      if (!taxPlan.allowed) throw planLimitError({ limit: 'taxAuthority', plan: taxPlan.plan, nextPlan: taxPlan.nextPlan, canUpgrade: options.canUpgrade });
      // The approval is told to the Tax Authority when the owner's issue goes through; the other two are told now.
      if (choice !== 'CONTINUE') {
        const issuer = await baseStore.issuing.getIssuer(profileId);
        await reportDecision(ta, { vatNumberOf: async () => (issuer ? Number(issuer.vatId) : null) }, profileId, heldKey, choice, user.displayName?.trim() || user.email, now);
      }
      const decided = await baseStore.issuing.decideAllocationHold({ organizationId: profileId, requestKey: heldKey, from: HOLD_CHOICE_FROM[choice], to: HOLD_CHOICE_TO[choice], decision: { byUserId: user.id, via: 'ACCOUNTANT' }, at: now });
      if (!decided) {
        // Someone decided first (the owner cancelled in the meantime): say what it is now.
        const current = await baseStore.issuing.allocationHold(profileId, heldKey);
        throw new ApiError('CONFLICT', 'This held invoice was already decided', { reason: 'ALLOCATION_HOLD_STATE', status: current?.status ?? null });
      }
      await baseStore.audit.append({ organizationId: profileId, actorType: 'USER', actorId: user.id, action: 'issued_document.allocation_decision', entityType: 'issuer_details', entityId: profileId, metadata: { choice, via: 'accountant' }, requestId: c.get('requestId') });
      // MUT-1952: the owner hears it in the accountant's conversation (a message and its push); a failure here never undoes the decision.
      const notify = options.notify;
      if (notify) {
        await notifyOwnerOfHoldDecision(notify.deps, { accountantUserId: user.id, organizationId: profileId, choice, now, requestId: c.get('requestId'), dispatchSoon: notify.dispatchSoon }).catch((err: unknown) =>
          notify.deps.logger.info({ event: 'allocation_hold_notice_failed', error: err instanceof Error ? err.name : 'unknown' }, 'allocation hold notice failed'),
        );
      }
      return c.json(allocationHoldView(decided), 200);
    },
  );

  return app;
}
