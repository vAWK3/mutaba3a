import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { lapsedError } from '../billing/gate.js';
import { ownOnlyProfilesOf } from '../auth/firm-roles.js';
import { heldMoneyRight } from '../auth/money-rights.js';
import { feedPage, feedPageWithOwnPay } from '../entries/feed-page.js';
import { decodeFeedCursor } from '../entries/merge.js';
import { visibleProfileIds } from '../profile-visibility.js';
import { isYou } from '../personal-profile.js';
import type { FeedPageRequest, LedgerStore } from '../repositories/ports.js';
import { PersonEntryPageSchema, ListEntriesQuerySchema } from '../schemas.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

/** MUT-390 review: how far back `loggedSince` may reach. The phone asks for 7 days; 31 leaves room without a whole-history walk. */
export const LOGGED_SINCE_MAX_DAYS = 31;
const DAY_MS = 86_400_000;

// MUT-64: a device session is the same 'session' principal, so it reaches every route a cookie session does.
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];

/**
 * Names no profile: it reads across the person's memberships, so it carries no `X-Mutaba3a-Profile`, like
 * `GET /v1/inbox`. Merged into `app.ts`'s organization-independent set.
 */
export const ENTRIES_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/entries']);

/**
 * /v1/entries (MUT-270): one newest-first feed of what a person's profiles hold — expenses, received payments,
 * Owed entries and conversions — so the phone's Recent mirrors the portal. Scheduled installments and retainer
 * charges are not entries (D2), and reading never lazy-posts. MUT-390: `order=occurredOn` lists by money date, so
 * Recent groups by the day money moved, with day and logged-since filters for its window and its backdated card.
 */
export function entriesRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/entries',
      tags: ['Entries'],
      summary: 'Your entries across profiles, newest logged or newest money day first',
      description:
        'Expenses, received payments, Owed entries and conversions on every profile you belong to (or the profiles you name), ordered by when each was logged (default) or, with order=occurredOn, by its money date. ' +
        'Everything on a profile, whoever logged it, Malafat\'s payments included; scheduled installments and retainer charges are not entries. ' +
        'On a firm where you are a SUBMITTER (MUT-305), only the expenses you recorded. ' +
        'No X-Mutaba3a-Profile. Unsorted entries are listed by GET /v1/inbox. ' +
        'Filters: occurredFrom with order=occurredOn; occurredBefore with order=occurredOn, or with loggedSince; loggedSince with the default order, at most 31 days back. Any other combination answers 422, since it could not be served from an index. ' +
        'A page is a snapshot: an entry edited or deleted later changes only when that page is read again (a deleted one is simply absent), so cache only the pages you re-read. ' +
        'With order=occurredOn an entry whose date changes between page reads can show twice or be missed until page one is read again: dedupe by id, and re-read page one after an edit. ' +
        'A settle shows as a received payment with settlesOwedId (its Owed is settled once paid in full, open before); a Malafat correction as a received payment with replacesPaymentId. In the default order each usually sits next to its partner; by money date they can be days apart.',
      security: SESSION_ONLY,
      request: { query: ListEntriesQuerySchema },
      responses: { 200: { description: 'A page', content: { 'application/json': { schema: PersonEntryPageSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const q = c.req.valid('query');
      // MUT-390 D5: each filter only with the order whose index bounds it, so no page walks a firm's whole history.
      if (q.occurredFrom !== undefined && q.order !== 'occurredOn') throw new ApiError('VALIDATION_FAILED', 'occurredFrom needs order=occurredOn', { field: 'occurredFrom' });
      if (q.loggedSince !== undefined && q.order !== 'createdAt') throw new ApiError('VALIDATION_FAILED', 'loggedSince needs the default order', { field: 'loggedSince' });
      if (q.occurredBefore !== undefined && q.order === 'createdAt' && q.loggedSince === undefined) throw new ApiError('VALIDATION_FAILED', 'occurredBefore needs order=occurredOn or loggedSince', { field: 'occurredBefore' });
      // loggedSince bounds the index range, so it may not reach back past LOGGED_SINCE_MAX_DAYS either.
      if (q.loggedSince !== undefined && new Date(q.loggedSince).getTime() < c.get('now')().getTime() - LOGGED_SINCE_MAX_DAYS * DAY_MS) {
        throw new ApiError('VALIDATION_FAILED', `loggedSince may be at most ${LOGGED_SINCE_MAX_DAYS} days back`, { field: 'loggedSince' });
      }
      const cursor = q.cursor ? decodeFeedCursor(q.cursor, q.order) : null;
      const memberships = await store.memberships.listByUser(c.get('identity').user.id);
      const mine = memberships.map((m) => m.organizationId);
      const requested = [...new Set(q.profileId ?? [])];
      // Same answer for a profile that exists elsewhere and one that never did (selectProfile's rule).
      if (requested.some((id) => !mine.includes(id))) throw new ApiError('NOT_FOUND', 'Profile not found');
      // MUT-361 (ADR-181): a LOCKED profile answers only its records export, so the feed leaves it out (the gate set
      // the list); naming one asks for exactly what is refused.
      const entitlements = c.get('personEntitlements');
      const locked = new Set([...(entitlements ?? [])].filter(([, e]) => e.state === 'LOCKED').map(([id]) => id));
      const lockedAsked = requested.find((id) => locked.has(id));
      if (lockedAsked) throw lapsedError(lockedAsked, entitlements!.get(lockedAsked)!);
      // MUT-2122: with no profile named, the feed spans the person's visible profiles (not a hidden Personal); naming one asks for it.
      const organizationIds = (requested.length > 0 ? requested : await visibleProfileIds(store, c.get('identity').user, mine)).filter((id) => !locked.has(id));
      // MUT-305 (§2.5): on a firm where the person is a SUBMITTER, only their own expenses (MUT-2856: not where they see its money).
      const ownOnly = await ownOnlyProfilesOf(store, memberships.filter((m) => organizationIds.includes(m.organizationId) && !(c.get('malafatMoneyRights') && heldMoneyRight(m) === 'SEE')));

      const request: FeedPageRequest = {
        limit: q.limit,
        order: q.order,
        cursor,
        ...(ownOnly.length > 0 && { ownExpensesOnly: { organizationIds: ownOnly, userId: c.get('identity').user.id } }),
        ...(q.occurredFrom !== undefined && { occurredFrom: q.occurredFrom }),
        ...(q.occurredBefore !== undefined && { occurredBefore: q.occurredBefore }),
        ...(q.loggedSince !== undefined && { loggedSince: new Date(q.loggedSince) }),
      };
      const now = c.get('now')();
      const { user } = c.get('identity');
      const you = q.include === 'own_withdrawals' && c.get('ownWithdrawals') ? (await store.organizations.getByIds(organizationIds)).find((o) => isYou(o, user.id)) : undefined;
      if (you) return c.json(await feedPageWithOwnPay(store, organizationIds, request, now, { profileId: you.id, userId: user.id }), 200);
      return c.json(await feedPage(store, organizationIds, request, now, user.id), 200);
    },
  );

  return app;
}
