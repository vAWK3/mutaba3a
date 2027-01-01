import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { featureOn } from '../feature-grants.js';
import { collectionsOn } from '../collections/flag.js';
import { dueStepsOf } from '../collections/due.js';
import { effectivePolicyOf } from '../collections/policy.js';
import { COLLECTION_LEVELS, COLLECTION_STAGES } from '../collections/records.js';
import { HOME_DISMISSIBLE_ITEMS, isDismissed } from '../home/dismissals.js';
import type { ServerEvents } from '../analytics/server-events.js';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { moneyStandingOf } from '../auth/money-rights.js';
import { addDays, todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { homeShared, type HomeContext } from '../home/context.js';
import { StatementScheduleItemSchema } from '../bank-statements/schedule-load.js';
import { buildHome } from '../home/payload.js';
import { HOME_CARD_TYPES, HOME_NUDGE_TYPES, HOME_SUBJECT_KINDS, HOME_TARGET_ROUTES, HOME_URGENCIES } from '../home/types.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { ISSUED_DOC_TYPES } from '../issuing/types.js';
import { canIssueOn, isBusinessProfile, ownsProfile } from '../personal-profile.js';
import { RECEIPT_DOCUMENT_KINDS, type LedgerStore, type MembershipRecord, type Organization } from '../repositories/ports.js';
import { CurrencySchema, ErrorEnvelopeSchema, ProfileIdParamSchema } from '../schemas.js';

/**
 * MUT-2043 (epic MUT-2041, ADR-630): the phone's business Home in one read, and the Remind mark its overdue card needs.
 *
 *   GET  /v1/profiles/{profileId}/home            Needs you (ranked cards), the newest documents, the Accountant section
 *   POST /v1/profiles/{profileId}/home/reminded   the person reminded a customer to pay: their overdue card hides 3 days
 *
 * BUSINESS_HOME only (404 off). Members of a business profile: owners, co-owners and staff; a firm's submitter and an
 * accountant without a membership are refused (the accountant desk stays on the web). Never an amount. Signed-out
 * local mode doesn't mount it (the keypad stays there, ADR-601).
 */
export const PROFILE_HOME_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/profiles/:profileId/home', 'POST /v1/profiles/:profileId/home/reminded', 'POST /v1/profiles/:profileId/home/dismissals', 'DELETE /v1/profiles/:profileId/home/dismissals/:item']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ format: 'date' });

const HomeCardSchema = z
  .object({
    id: z.string().openapi({ description: 'Stable for the same thing across reads (type and subject): count `home_card_shown` once a day by it.' }),
    type: z.enum([...HOME_CARD_TYPES, ...HOME_NUDGE_TYPES]),
    rank: z.number().int().min(1),
    urgency: z.enum(HOME_URGENCIES),
    dueOn: isoDate.optional().openapi({ description: 'The day it is (or was) due, in the profile’s zone.' }),
    subject: z
      .object({
        kind: z.enum(HOME_SUBJECT_KINDS),
        id: z.string().optional(),
        name: z.string().optional().openapi({ description: 'A customer’s, supplier’s or accountant’s name.' }),
        number: z.string().optional().openapi({ description: 'A document, entry or cheque number as printed.' }),
        direction: z.enum(['received', 'issued']).optional().openapi({ description: 'Cheque cards: received from a customer, or issued to a supplier.' }),
      })
      .optional(),
    count: z.number().int().min(0).optional().openapi({ description: 'How many, where the object is plural (expenses needing a receipt, findings, items asked for, Owed late, reminders to send).' }),
    items: z
      .array(
        z
          .object({
            customerId: z.string().uuid(),
            name: z.string(),
            currency: CurrencySchema,
            stage: z.enum(COLLECTION_STAGES),
            dueOn: isoDate,
            level: z.enum(COLLECTION_LEVELS),
            stages: z.array(z.enum(COLLECTION_STAGES)).openapi({ description: 'The stages the level runs: the row’s track.' }),
            sent: z.array(z.enum(COLLECTION_STAGES)).openapi({ description: 'Those already sent.' }),
          })
          .openapi('HomeCollectionStep'),
      )
      .optional()
      .openapi({ description: 'MUT-2341: `collection_steps_due` only: one row per customer and currency, oldest due first, at most the policy’s daily cap. Never an amount.' }),
    target: z.object({ route: z.enum(HOME_TARGET_ROUTES), params: z.record(z.string(), z.string()) }),
  })
  .openapi('HomeCard');

const HomeDocumentSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(ISSUED_DOC_TYPES),
    number: z.string(),
    customerName: z.string().nullable(),
    issuedOn: isoDate,
    problem: z.enum(['not_sent', 'failed', 'cancelled', 'awaiting_allocation']).nullable().openapi({ description: 'The only chip the row carries; null when nothing is wrong. awaiting_allocation is reserved (v1 never sends it).' }),
  })
  .openapi('HomeDocument');

const HomeReceivedSchema = z
  .object({
    id: z.string().uuid(),
    kind: z.enum(RECEIPT_DOCUMENT_KINDS).nullable(),
    party: z.string().nullable().openapi({ description: 'The vendor the person approved, else the one the reader suggested.' }),
    receivedOn: isoDate,
  })
  .openapi('HomeReceived');

const HomeCustomerSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    lastActivityOn: isoDate.openapi({ description: 'The day the customer was last added, invoiced or had income recorded.' }),
  })
  .openapi('HomeCustomer');

const HomeAccountantSchema = z
  .object({
    status: z.enum(['ok', 'error']),
    state: z.enum(['none', 'connected']).nullable().openapi({ description: 'Null only with status error.' }),
    unreadThreads: z.number().int().min(0),
    openInquiries: z.number().int().min(0),
    pendingRequests: z.number().int().min(0),
    latest: z
      .object({
        threadId: z.string().uuid().openapi({ description: 'The thread’s id; for kind request, the request’s.' }),
        kind: z.enum(['message', 'inquiry', 'request']),
        fromName: z.string().nullable(),
        at: z.string().datetime(),
      })
      .nullable(),
    openDocumentRequests: z
      .array(z.object({ requestId: z.string().uuid(), officeName: z.string(), dueOn: isoDate.nullable(), overdue: z.boolean(), waiting: z.number().int().min(0).openapi({ description: 'Documents still to send or sign.' }), toSign: z.boolean() }))
      .openapi({ description: 'MUT-2687: what accountants’ offices ask of the business, newest first; open one with GET /v1/document-requests/{requestId}. Never a document’s name. Empty while CLIENT_ANSWERS is off. Since 1.641.0-mut2687.' }),
  })
  .openapi('HomeAccountant');

export const HomePayloadSchema = z
  .object({
    profileId: z.string().uuid(),
    generatedAt: z.string().datetime(),
    needsYou: z.object({
      status: z.enum(['ok', 'partial']).openapi({ description: 'partial: a source failed or ran late; its cards are missing from this read.' }),
      cards: z.array(HomeCardSchema).openapi({ description: 'Ranked. Every late client (overdue_owed) is listed; the other types are at most 3 each and 8 in all. Since 1.524.0-mut2405.' }),
      overflow: z.record(z.string(), z.number().int().min(1)).openapi({ description: 'Per type, how many more there are than the cards show (the “All” link).' }),
    }),
    documents: z.object({ status: z.enum(['ok', 'error']), items: z.array(HomeDocumentSchema).max(5) }),
    received: z.object({ status: z.enum(['ok', 'error']), items: z.array(HomeReceivedSchema).max(5) }).openapi({ description: 'MUT-2163: the newest filed receipts, newest upload first. Own 1.5 s budget. Never an amount. Since 1.465.0-mut2163.' }),
    customers: z.object({ status: z.enum(['ok', 'error']), items: z.array(HomeCustomerSchema).max(5) }).openapi({ description: 'MUT-2163: up to five recent customers (newest added, invoiced or with income recorded), newest first; the name and a day only: no tax number, email, phone or amount. Documents count only where the caller can issue. Own 1.5 s budget. Since 1.465.0-mut2163.' }),
    accountant: HomeAccountantSchema.nullable().openapi({ description: 'Owners and co-owners only; null for staff.' }),
    statements: z
      .object({ status: z.enum(['ok', 'error']), accounts: z.array(StatementScheduleItemSchema) })
      .nullable()
      .openapi({ description: 'MUT-2088 (ADR-640): each live card or bank account with its expected statement day and state, ordered LATE, TO_CONFIRM, DUE, ADDED (the same rows as GET /v1/bank-statements/schedule). Null where statements are off (no statement query is made). Own 1.5 s budget: status error with no accounts. Dates only. Since 1.463.0-mut2088.' }),
  })
  .openapi('HomePayload');

const RemindedRequestSchema = z.object({ customerId: z.string().uuid() }).openapi('HomeRemindedRequest');

/** MUT-2341: how many due steps the person put away, bucketed for the event. */
const countBucket = (n: number) => (n === 0 ? 'none' : n === 1 ? 'one' : n <= 5 ? 'two_to_five' : n <= 20 ? 'six_to_twenty' : 'over_twenty');

/**
 * The caller's facts on a profile they are a member of, as every Home source reads them. Access is the route's to check first.
 * MUT-2542: Waiting for you (waiting/) reads the same facts, so a card and its waiting row never disagree.
 */
export async function homeContextFor(c: Context<AppEnv>, store: LedgerStore, organization: Organization, membership: Pick<MembershipRecord, 'role'>, /** MUT-2856: they see the money and change nothing, so nothing is offered to do. */ seesOnly = false): Promise<HomeContext> {
  const { user } = c.get('identity');
  const now = c.get('now')();
  const today = todayIn(organization.timezone, now);
  const canIssue = !seesOnly && canIssueOn(organization, user.id, membership.role) && (await invoicingOn(store, organization, c.get('invoicingForAll'), c.get('malafatFirmIssuing')));
  const base = { store, organization, canIssue, today };
  const repeatOn = await featureOn(c, store, 'repeat_documents');
  // MUT-2322: collection steps on Home for the people who send them (owners, co-owners, bookkeepers).
  const collectionsHome = !seesOnly && (await collectionsOn(c, store)) && canIssueOn(organization, user.id, membership.role);
  return {
    ...base,
    userId: user.id,
    userEmail: user.email,
    role: membership.role,
    owner: ownsProfile(organization, user.id, membership.role),
    now,
    flags: {
      cheques: c.get('cheques'),
      booksCheck: c.get('booksCheck'),
      taxIdentity: (c.get('taxDetailsRequired') || c.get('oneBusinessIdentity')) && c.get('clientIdentity'),
      accountantRequests: c.get('accountantRequests'),
      statements: c.get('statements'),
      repeatDocuments: repeatOn,
      collections: collectionsHome,
    },
    clientRequests: c.get('clientRequests') ?? null,
    shared: homeShared({ ...base, userId: user.id, repeat: repeatOn ? { now } : null, collections: collectionsHome }),
  };
}

export function profileHomeRoutes(options: { store: LedgerStore; events: ServerEvents }): OpenAPIHono<AppEnv> {
  const { store, events } = options;
  const app = new OpenAPIHono<AppEnv>();

  /** The caller's Home on the profile, or the refusal: 404 off/unknown, 409 personal, 403 submitter or accountant only. */
  async function homeContextOf(c: Context<AppEnv>, profileId: string): Promise<HomeContext> {
    if (!c.get('businessHome')) throw new ApiError('NOT_FOUND', 'Not found');
    const { user } = c.get('identity');
    const organization = await store.organizations.getById(profileId);
    const membership = organization ? await store.memberships.find(user.id, profileId) : null;
    if (!organization) throw new ApiError('NOT_FOUND', 'Profile not found');
    if (!membership) {
      if (await store.accountantGrants.findActive(user.id, profileId)) throw new ApiError('ROLE_NOT_PERMITTED', 'Home is for the people of the business; the accountant’s desk is on the web', { action: 'business_home', role: 'ACCOUNTANT' });
      throw new ApiError('NOT_FOUND', 'Profile not found');
    }
    if (!isBusinessProfile(organization)) throw new ApiError('CONFLICT', 'Home is for business profiles', { reason: 'NOT_BUSINESS_PROFILE' });
    // MUT-2856: somebody who sees the firm's money reads its Home.
    const standing = moneyStandingOf(membership, { on: c.get('malafatMoneyRights') === true, malafatConnected: false });
    if (standing.role === 'SUBMITTER') throw new ApiError('ROLE_NOT_PERMITTED', 'A submitter keeps the keypad', { action: 'business_home', role: membership.role });
    return homeContextFor(c, store, organization, { role: standing.role }, standing.readOnly);
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/home',
      tags: ['Home'],
      summary: 'The business Home: what needs the person, the newest documents and the accountant (MUT-2043)',
      description:
        'BUSINESS_HOME only (404 off). Needs you: ranked overdue vat_period_due → other deadlines (overdue, then due within 7 days) → late clients (overdue_owed and collection_steps_due, most days late first) → open → nudge; ties by a fixed type order (vat_period_due, accountant_request, business_details_missing, to_issue, overdue_owed, collection_steps_due (one card with a row per due reminder; it replaced collection_step_due, which is no longer sent; absent while the caller dismissed it, POST …/home/dismissals), collection_case_ready, needs_receipt, cheque_to_clear, cheque_received_to_clear, bill_due, books_check, then, since 1.550.0-mut2414, expenses_to_approve (`count`, up to 100; target approvals), month_not_closed (subject period YYYY-MM; target month_close `month`) and clients_no_tax_id (`count`; target customer `customerId`, `section: details`), the first two for owners and bookkeepers), at most 3 of a type and 8 in all, the rest counted in `overflow`, except overdue_owed (every late client is listed, and none for a customer already on a collection card); nudges only when nothing else is waiting. A card leaves when its source stops yielding it; an overdue customer hides 3 days after POST …/home/reminded. Each source runs under its own 1.5 s budget: one that fails or runs late drops its cards (`needsYou.status: partial`), and Documents and Accountant fail on their own (`status: error`); the answer is 200 unless access fails. Never an amount. `accountant` is null for staff. `statements` is null where statements are off. Owners, co-owners and staff; 403 ROLE_NOT_PERMITTED for a submitter or an accountant without a membership; 409 NOT_BUSINESS_PROFILE on a personal profile. `Cache-Control: private, no-store`.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema },
      responses: {
        200: { description: 'The Home', content: { 'application/json': { schema: HomePayloadSchema } } },
        403: errorResponse('ROLE_NOT_PERMITTED: a submitter, or an accountant without a membership'),
        404: errorResponse('BUSINESS_HOME off, or no such profile for you'),
        409: errorResponse('CONFLICT, details.reason NOT_BUSINESS_PROFILE'),
      },
    }),
    async (c) => {
      const ctx = await homeContextOf(c, c.req.valid('param').profileId);
      const report = c.get('reportError');
      const payload = await buildHome(ctx, {
        // Named by source only: no ids, names or amounts reach the log or Sentry.
        onSourceFailed: (source, reason, err) => report(reason === 'timeout' ? new Error(`business home source ${source} ran out of time`) : new Error(`business home source ${source} failed`, { cause: err })),
      });
      c.header('Cache-Control', 'private, no-store');
      return c.json(payload, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/home/reminded',
      tags: ['Home'],
      summary: 'The person reminded a customer to pay (MUT-2043)',
      description:
        'Records now as the customer’s last reminder: their overdue_owed card leaves Home for 3 days (the day of the reminder and the next two) and comes back if the Owed is still unpaid. The reminder itself goes out from the phone; only its time is kept. Same access as GET …/home. 404 for a customer not on the profile (or archived).',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { content: { 'application/json': { schema: RemindedRequestSchema } }, required: true } },
      responses: {
        204: { description: 'Recorded' },
        403: errorResponse('ROLE_NOT_PERMITTED: a submitter, or an accountant without a membership'),
        404: errorResponse('BUSINESS_HOME off, no such profile for you, or no such customer on it'),
        409: errorResponse('CONFLICT, details.reason NOT_BUSINESS_PROFILE'),
      },
    }),
    async (c) => {
      const ctx = await homeContextOf(c, c.req.valid('param').profileId);
      const { customerId } = c.req.valid('json');
      // MUT-2006: the older phones' Remind goes through the same record: one history row per currency overdue (the emailed
      // document), else the plain latest as before.
      const overdue = await store.receivables.list(ctx.organization.id, { customerId, status: 'OPEN', dueBefore: ctx.today }, { limit: 200, cursor: null });
      const byCurrency = new Map<string, string[]>();
      for (const r of overdue.items) if (!r.deletedAt && r.dueDate < ctx.today) byCurrency.set(r.currency, [...(byCurrency.get(r.currency) ?? []), r.id]);
      let done = false;
      for (const [currency, receivableIds] of byCurrency) {
        done = (await store.customerReminders.record({ organizationId: ctx.organization.id, customerId, userId: ctx.userId, at: ctx.now, currency, channel: 'DOCUMENT_EMAIL', messageLanguage: 'ar', receivableIds })) !== null || done;
      }
      if (byCurrency.size === 0) done = await store.customerReminders.markReminded({ organizationId: ctx.organization.id, customerId, userId: ctx.userId, at: ctx.now });
      if (!done) throw new ApiError('NOT_FOUND', 'No such customer');
      return c.body(null, 204);
    },
  );

  /** MUT-2341: the dismissal routes are Home's, only while Collections is on. */
  async function dismissalContext(c: Context<AppEnv>, profileId: string): Promise<HomeContext> {
    const ctx = await homeContextOf(c, profileId);
    if (!(await collectionsOn(c, store))) throw new ApiError('NOT_FOUND', 'Not found');
    return ctx;
  }

  const dismissalResponses = {
    403: errorResponse('ROLE_NOT_PERMITTED: a submitter, or an accountant without a membership'),
    404: errorResponse('BUSINESS_HOME or COLLECTIONS off, or no such profile for you'),
    409: errorResponse('CONFLICT, details.reason NOT_BUSINESS_PROFILE'),
  };
  const dismissedUntil = async (ctx: HomeContext) => (await ctx.shared.dismissals()).find((d) => d.item === 'collection_steps_due' && isDismissed(d.until, ctx.today))?.until ?? null;

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles/{profileId}/home/dismissals',
      tags: ['Home'],
      summary: 'Put a Home item away until tomorrow (MUT-2341)',
      description: 'For the caller on this profile, on every device: GET …/home leaves the item out until `until` (tomorrow in the profile’s zone), steps falling due meanwhile included. Others on the profile still see it. Idempotent. Same access as GET …/home.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, body: { content: { 'application/json': { schema: z.object({ item: z.enum(HOME_DISMISSIBLE_ITEMS) }).openapi('HomeDismissalRequest') } }, required: true } },
      responses: { 200: { description: 'Dismissed', content: { 'application/json': { schema: z.object({ item: z.enum(HOME_DISMISSIBLE_ITEMS), until: isoDate }).openapi('HomeDismissal') } } }, ...dismissalResponses },
    }),
    async (c) => {
      const ctx = await dismissalContext(c, c.req.valid('param').profileId);
      const { item } = c.req.valid('json');
      const until = addDays(ctx.today, 1);
      if ((await dismissedUntil(ctx)) !== until) {
        const open = await ctx.shared.openCollections();
        const policy = await effectivePolicyOf(store, ctx.organization.id);
        const count = policy ? Math.min((await dueStepsOf(store, ctx.organization, policy, open, ctx.now)).length, policy.rules.homeDailyCap) : 0;
        await store.homeDismissals.put({ organizationId: ctx.organization.id, userId: ctx.userId, item, until, at: ctx.now });
        events.emit('home_item_dismissed', { item, count_bucket: countBucket(count) });
      }
      return c.json({ item, until }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/profiles/{profileId}/home/dismissals/{item}',
      tags: ['Home'],
      summary: 'Undo a Home dismissal (MUT-2341)',
      description: 'The item is back on the next GET …/home. Idempotent. Same access as GET …/home.',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema.extend({ item: z.enum(HOME_DISMISSIBLE_ITEMS) }) },
      responses: { 204: { description: 'Undone' }, ...dismissalResponses },
    }),
    async (c) => {
      const { profileId, item } = c.req.valid('param');
      const ctx = await dismissalContext(c, profileId);
      if (await store.homeDismissals.remove(ctx.organization.id, ctx.userId, item)) events.emit('home_item_undismissed', { item });
      return c.body(null, 204);
    },
  );

  return app;
}
