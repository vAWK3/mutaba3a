import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv, type InvoiceInboxDoor } from '../auth/middleware.js';
import { hasFeature } from '../features.js';
import { decodeReviewCursor } from '../review/cursor.js';
import { countReview, listReview } from '../review/merge.js';
import type { ReviewScope } from '../review/types.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ListReviewQuerySchema, ReviewCountsSchema, ReviewPageSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { reviewFindingsByReceipt } from '../books-check/review-findings.js';
import { errorResponses, validationResponse } from './shared.js';

/**
 * MUT-1489 (epic MUT-1402, MUT-1444 plan decisions 1-4, 8): the To review list and its one count.
 *
 *   GET /v1/review          rows from every open intake source, newest first, keyset-paged
 *   GET /v1/review/counts   {total, unknownDirection, byDirection {IN, OUT}}: one count per source
 *
 * Behind REVIEW_INBOX (404 before auth while off, the dark-launch table in app.ts). Accountants are excluded
 * (ACCOUNTANT_EXCLUDED_ROUTES): they never see an item before a person confirms it. Signed out (the portal's local mode)
 * every source is closed, so the list is empty and the counts are zero, and the clients need no branch.
 */
export const REVIEW_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/review', 'GET /v1/review/counts']);

/** What this deployment has on, resolved once at mount: the sources it can reach. All off = the signed-out portal. */
export interface ReviewRouteOptions {
  /** The receipts library (RECEIPTS_LIBRARY). */
  receipts?: boolean;
  /** Statements are read here (BANK_STATEMENTS). */
  statements?: boolean;
  /** Who the invoice inbox opens for. */
  invoiceInbox?: InvoiceInboxDoor;
  /** MUT-1804 (BOOKS_RECONCILE_ENABLED): receipt items carry the reconciliation findings of the newest Books check run. */
  reconcile?: boolean;
  /** MUT-1391 (AGENT_REVIEWS, where statements are read): what the caller's own agent sent for review. */
  agentReviews?: boolean;
}

const TAG = ['To review'];

/**
 * Whether the invoice inbox is open for this person: the deployment's door, the operator's `invoice_inbox` grant while it is
 * not for everyone, and never for someone the operator switched off (MUT-1339). Read on every request, as the inbox's own gates.
 */
export async function invoiceInboxOpenFor(store: Pick<LedgerStore, 'features'>, userId: string, door: InvoiceInboxDoor): Promise<boolean> {
  if (door === 'off') return false;
  if (await hasFeature(store, userId, 'invoice_inbox_off')) return false;
  return door === 'all' || hasFeature(store, userId, 'invoice_inbox');
}

/** The scope every adapter reads: who asks, on which profile, with what this deployment has on. */
export async function reviewScopeOf(c: Context<AppEnv>, store: LedgerStore, options: ReviewRouteOptions): Promise<ReviewScope> {
  const { organization, user, membershipRole, firmRole, scopes, via } = sessionAuth(c);
  return {
    store,
    organization,
    userId: user.id,
    membershipRole,
    firmRole: firmRole ?? null,
    scopes,
    now: c.get('now')(),
    invoiceInboxOpen: await invoiceInboxOpenFor(store, user.id, options.invoiceInbox ?? 'off'),
    statementsOpen: options.statements ?? false,
    receiptsOpen: options.receipts ?? false,
    agentReviewsOpen: options.agentReviews === true && !via,
  };
}

export function reviewRoutes(store: LedgerStore, options: ReviewRouteOptions = {}): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/review',
      tags: TAG,
      summary: 'Everything waiting before the books, money in and out, newest first',
      description:
        'One list over every intake source (receipts, invoice copies, statement reads, your own unsorted entries, what your own agent sent for review), each a row with what was read, what it still lacks (`missing`) and which existing review opens it. Nothing here is money until a person confirms it. `direction=UNKNOWN` lists rows that lack their direction. A source the caller or the deployment has closed contributes nothing. 404 while REVIEW_INBOX is off and for an accountant.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListReviewQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: ReviewPageSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const q = c.req.valid('query');
      const scope = await reviewScopeOf(c, store, options);
      const page = await listReview(scope, { filter: { ...(q.direction ? { direction: q.direction } : {}), ...(q.kind ? { kind: q.kind } : {}) }, limit: q.limit, cursor: q.cursor ? decodeReviewCursor(q.cursor) : null });
      // MUT-1804 (AC9): the reconciliation's findings on each receipt's item, from the newest run; none while off.
      const receiptIds = page.items.filter((i) => i.opens.kind === 'RECEIPT').map((i) => i.opens.id);
      const latest = options.reconcile && receiptIds.length > 0 ? await store.booksCheck.latest(sessionAuth(c).organization.id) : null;
      const byReceipt = reviewFindingsByReceipt(receiptIds, latest?.findings ?? []);
      return c.json({ ...page, items: page.items.map((i) => ({ ...i, findings: i.opens.kind === 'RECEIPT' ? (byReceipt.get(i.opens.id) ?? []) : [] })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/review/counts',
      tags: TAG,
      summary: 'How many items wait To review, in total and by direction',
      description: 'One count per source, added: `total`, `unknownDirection` (rows lacking their direction) and `byDirection`. Statement reads and an agent’s reviews count in `total` only: they hold both directions.',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      responses: { 200: { description: 'The counts', content: { 'application/json': { schema: ReviewCountsSchema } } }, ...errorResponses },
    }),
    async (c) => c.json(await countReview(await reviewScopeOf(c, store, options)), 200),
  );

  return app;
}
