import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { firmRoleOf, roleAllows, roleNotPermitted } from '../auth/firm-roles.js';
import { lazyPostingOf, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { todayFor } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { closableMonth, closeAvailable, closeRefusal, CLOSE_PENDING_IDS } from '../close/period.js';
import { addMonths } from '../dates.js';
import type { LedgerClose } from '../general-ledger/close-gate.js';
import { ApiError } from '../errors.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { PERSON } from './security.js';

/**
 * MUT-312 (firm-books §9, DR4, DR10; ADR-099 amendment "close"): a profile's month close: a team, or (MUT-1452) a
 * business an accountant serves.
 *
 *   GET  /v1/close          the watermark, the month a close may take next, and the waiting expenses that block it
 *   POST /v1/close          close the next month (OWNER, BOOKKEEPER)
 *   POST /v1/close/reopen   reopen the latest closed month with a reason (OWNER)
 *
 * The lock itself lives in the stores (close/period.ts): every expense write in a closed month answers 409
 * PERIOD_CLOSED, wherever it comes from.
 */

const MonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'must be YYYY-MM');
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errors = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const MonthCloseSchema = z
  .object({
    /** Every month up to and including this one is closed; null before the first close. */
    closedThrough: MonthSchema.nullable(),
    /** The month a close may take now: the one after `closedThrough` once it has ended, or before the first close the last month that ended. Null when none has ended yet. */
    next: MonthSchema.nullable(),
    /** The last month that has ended (the latest a first close may take). */
    lastEnded: MonthSchema,
    /** DR10: waiting expenses in the months a close of `next` would take; a close is refused while there are any. `ids` at most 50, oldest first. */
    pending: z.object({ count: z.number().int(), more: z.boolean(), ids: z.array(z.string().uuid()) }),
  })
  .openapi('MonthClose');

const CloseRequestSchema = z.object({ month: MonthSchema }).openapi('CloseMonthRequest');
const ReopenRequestSchema = z.object({ month: MonthSchema, reason: z.string().trim().min(1).max(500) }).openapi('ReopenMonthRequest');
const ClosedSchema = z.object({ closedThrough: MonthSchema.nullable() }).openapi('MonthClosed');

/** A team, a business an accountant serves (MUT-1452), or a profile closed before (so it can still reopen). */
async function closeOrRefuse(store: LedgerStore, organization: Organization, byAccountant: boolean): Promise<void> {
  if (closeAvailable(organization, byAccountant)) return;
  const served = (await store.accountantGrants.listByOrganization(organization.id)).some((grant) => grant.status === 'ACTIVE');
  if (!closeAvailable(organization, served)) throw new ApiError('CONFLICT', 'This profile has no month close', { reason: 'NOT_FIRM' });
}

export function monthCloseRoutes(store: LedgerStore, ledger: LedgerClose | null = null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  async function closer(c: Parameters<typeof sessionAuth>[0]) {
    const auth = sessionAuth(c);
    await closeOrRefuse(store, auth.organization, auth.access === 'accountant');
    // MUT-1725 (ADR-512 decision #8): a writing office closes and reopens its client's month, like the client's owner.
    if (auth.access === 'accountant' && auth.writingFor) return { ...auth, role: 'OWNER' as const, as: 'accountant' as const };
    // MUT-1452: a business with no team has no firm roles; its owner is its OWNER.
    const role = firmRoleOf(auth.organization, auth.membershipRole) ?? (auth.membershipRole === 'OWNER' ? 'OWNER' : null);
    if (!role || !roleAllows(role, 'close', 'write')) throw roleNotPermitted(role ?? 'SUBMITTER', { domain: 'close' });
    return { ...auth, role, as: role === 'BOOKKEEPER' ? ('bookkeeper' as const) : ('owner' as const) };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/close',
      tags: ['Month close'],
      summary: 'The firm’s month close: closed through, the next month to close, and what blocks it (MUT-312)',
      description: 'OWNER and BOOKKEEPER (403 ROLE_NOT_PERMITTED, details.domain close, otherwise; 409 CONFLICT NOT_FIRM on a profile with no team features and no accountant).',
      security: PERSON,
      responses: { 200: { description: 'The close', content: { 'application/json': { schema: MonthCloseSchema } } }, 403: errors('Role'), 409: errors('Not a firm') },
    }),
    async (c) => {
      const { organization } = await closer(c);
      const closedThrough = organization.closedThroughMonth ?? null;
      const { next, lastEnded } = closableMonth(closedThrough, todayFor(organization, c.get('now')()));
      let pending = { count: 0, more: false, ids: [] as string[] };
      if (next) {
        const page = await store.expenses.list(
          organization.id,
          { approval: 'PENDING', to: `${next}-31`, ...(closedThrough ? { from: `${addMonths(closedThrough, 1)}-01` } : {}) },
          { limit: CLOSE_PENDING_IDS, cursor: null },
        );
        // Oldest first, as the Close tab lists them.
        const ids = page.items.map((e) => e.id).reverse();
        pending = { count: ids.length, more: page.nextCursor !== null, ids };
      }
      return c.json({ closedThrough, next, lastEnded, pending }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/close',
      tags: ['Month close'],
      summary: 'Close a month (MUT-312, OWNER or BOOKKEEPER)',
      description:
        'Only the month after the last closed one, once it has ended (before the first close: any month that has ended, which closes every month before it too). 409 CONFLICT with details.reason NOT_ENDED or NOT_NEXT otherwise; PENDING_EXPENSES (details.count, details.ids ≤ 50) while an expense in those months waits for approval (DR10); CLOSE_MOVED when another close or a reopen landed meanwhile. Closing the month already closed last answers 200 again. From then on every expense, bill and income write dated in a closed month answers 409 PERIOD_CLOSED (income, credits, write-offs and reversals since MUT-1452). On a profile with open books, an accountant or bookkeeper is refused 409 LEDGER_FINDINGS_OPEN (details.rules, counts by Books check rule R22–R26) while the books and the records disagree in the months being closed, or a connected app’s event waits for an account; the owner is not (MUT-1285). Audited period.closed.',
      security: PERSON,
      request: { body: jsonBody(CloseRequestSchema) },
      responses: { 200: { description: 'Closed', content: { 'application/json': { schema: ClosedSchema } } }, 403: errors('Role'), 409: errors('Refused'), 422: errors('Invalid') },
    }),
    async (c) => {
      const { organization, user, as } = await closer(c);
      const { month } = c.req.valid('json');
      const closedThrough = organization.closedThroughMonth ?? null;
      if (closedThrough === month) return c.json({ closedThrough }, 200);
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const refusal = closeRefusal(closedThrough, month, today);
      if (refusal) throw new ApiError('CONFLICT', refusal === 'NOT_ENDED' ? 'That month has not ended yet' : 'Close the month after the last closed one', { reason: refusal, closedThrough });
      // MUT-1452: installments and charges already due are posted now; once the month is closed they no longer can be.
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      // MUT-1285: never the owner's to settle (ADR-564 G3): what is open stays there for the accountant.
      if (as !== 'owner') await ledger?.assertSettled(organization, month);
      const result = await store.organizations.closeMonth(organization.id, month, closedThrough, c.get('now')(), { actorId: user.id, requestId: c.get('requestId') });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Profile not found');
      if (result.kind === 'pending') throw new ApiError('CONFLICT', 'Expenses in that month wait for approval', { reason: 'PENDING_EXPENSES', count: result.count, ids: result.ids });
      if (result.kind === 'moved') throw new ApiError('CONFLICT', 'The close changed meanwhile; read it again', { reason: 'CLOSE_MOVED', closedThrough: result.closedThrough });
      if (await ledger?.keepsBooks(organization.id)) c.get('serverEventSink').emit('gl_period_closed', { as });
      return c.json({ closedThrough: result.organization.closedThroughMonth ?? null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/close/reopen',
      tags: ['Month close'],
      summary: 'Reopen the latest closed month with a reason (MUT-312, OWNER only)',
      description: 'Only the latest closed month (409 CONFLICT NOT_LATEST otherwise; 409 YEAR_CLOSED while the accountant’s year close stands, MUT-1285); a reason is required. 403 ROLE_NOT_PERMITTED (details.action close:reopen) for any role but OWNER. Audited period.reopened with the reason.',
      security: PERSON,
      request: { body: jsonBody(ReopenRequestSchema) },
      responses: { 200: { description: 'Reopened', content: { 'application/json': { schema: ClosedSchema } } }, 403: errors('Role'), 409: errors('Refused'), 422: errors('Invalid') },
    }),
    async (c) => {
      const { organization, user, role } = await closer(c);
      if (role !== 'OWNER') throw roleNotPermitted(role, { action: 'close:reopen' });
      const { month, reason } = c.req.valid('json');
      const result = await store.organizations.reopenMonth(organization.id, month, reason, c.get('now')(), { actorId: user.id, requestId: c.get('requestId') });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Profile not found');
      if (result.kind === 'not_latest') throw new ApiError('CONFLICT', 'Only the latest closed month reopens', { reason: 'NOT_LATEST', closedThrough: result.closedThrough });
      if (result.kind === 'year_closed') throw new ApiError('YEAR_CLOSED', 'The accountant closed that year; it reopens first', { year: result.year });
      await ledger?.reopened(organization.id, c.get('now')());
      return c.json({ closedThrough: result.organization.closedThroughMonth ?? null }, 200);
    },
  );

  return app;
}
