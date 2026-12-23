import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { personSession, type AppEnv } from '../auth/middleware.js';
import { operatorStepUpUntil } from '../auth/step-up.js';
import { ApiError } from '../errors.js';
import { featureOn } from '../feature-grants.js';
import { decodeCursor, encodeCursor } from '../pagination.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { ReviewDecisionRecord, ReviewerProfileRecord, ReviewItemRecord, ReviewItemState, ReviewRefusal, ReviewStatus } from '../reviews/records.js';
import { contextHostsOf, type ReviewActor } from '../reviews/rules.js';
import {
  ApprovedReviewListSchema,
  MeetingAnswerSchema,
  NewReviewSchema,
  NewReviewVersionSchema,
  OperatorReviewListSchema,
  OperatorReviewSchema,
  ReviewDecisionRequestSchema,
  ReviewDecisionSchema,
  ReviewDetailSchema,
  ReviewerProfileRequestSchema,
  ReviewerProfileSchema,
  ReviewerRosterSchema,
  ReviewListSchema,
  ReviewNoteRequestSchema,
  ReviewNoteSchema,
  ReviewStatusSchema,
} from '../reviews/schemas.js';
import {
  addNote,
  addVersion,
  closeReview,
  createReview,
  decideAsReviewer,
  markSeen,
  putReviewerProfile,
  recordMeetingAnswer,
  sendDraft,
  setReviewerRole,
  withdrawDecision,
  type ReviewDeps,
  type ReviewResult,
} from '../reviews/service.js';
import { latestSentVersion, OPEN_FOR_REVIEWER } from '../reviews/status.js';
import { REVIEW_POLICY } from '../support/kinds/review.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { PERSON } from './security.js';

/**
 * MUT-2258 (epic MUT-2250, ADR-661): the review desk's three ways in.
 *
 * Reviewer (his own session; 404 unless `review_desk` is on for him, REVIEW_DESK or his grant, and he holds the role):
 *   GET    /v1/reviews?status=open|done        his items, latest change first
 *   GET    /v1/reviews/{id}                    one item: versions, decisions, notes (never the ticket key)
 *   POST   /v1/reviews/{id}/decisions          answer, approve, ask for changes, confirm or correct a meeting answer
 *   DELETE /v1/reviews/{id}/decisions/{did}    Undo, within 10 s of his own decision
 *   POST   /v1/reviews/{id}/notes              a note under the item
 *   POST   /v1/reviews/{id}/seen               his read (an `opened` event the first time)
 *   GET    /v1/reviews/me/profile              his name and professional title on reviewed pages
 *   PUT    /v1/reviews/me/profile              set them; saving is the consent to show them
 * Operator (/v1/operator/*, operatorGate; writes need the passkey step-up as other operator writes):
 *   GET/POST /v1/operator/reviews, GET /v1/operator/reviews/{id}, POST .../{id}/versions, .../send, .../meeting-answer,
 *   .../close, .../notes; GET /v1/operator/reviewers, PUT and DELETE /v1/operator/reviewers/{userId}
 * Agents (/admin/*, the admin token): GET/POST /admin/v1/reviews, GET /admin/v1/reviews/{id}, POST .../{id}/versions,
 *   GET /admin/v1/reviews/approved?since=
 */
export const REVIEW_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'GET /v1/reviews',
  'GET /v1/reviews/me/profile',
  'PUT /v1/reviews/me/profile',
  'GET /v1/reviews/:id',
  'POST /v1/reviews/:id/decisions',
  'DELETE /v1/reviews/:id/decisions/:decisionId',
  'POST /v1/reviews/:id/notes',
  'POST /v1/reviews/:id/seen',
  'GET /v1/operator/reviews',
  'POST /v1/operator/reviews',
  'GET /v1/operator/reviews/:id',
  'POST /v1/operator/reviews/:id/versions',
  'POST /v1/operator/reviews/:id/send',
  'POST /v1/operator/reviews/:id/meeting-answer',
  'POST /v1/operator/reviews/:id/close',
  'POST /v1/operator/reviews/:id/notes',
  'GET /v1/operator/reviewers',
  'PUT /v1/operator/reviewers/:userId',
  'DELETE /v1/operator/reviewers/:userId',
]);

const OPERATOR = [{ session: [] }];
const ADMIN = [{ adminToken: [] }];
const LIST_DEFAULT = 50;
const err = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const json = <T extends z.ZodTypeAny>(schema: T, description = 'OK') => ({ description, content: { 'application/json': { schema } } });
const body = <T extends z.ZodTypeAny>(schema: T) => ({ required: true, content: { 'application/json': { schema } } });
const IdParam = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });
const DecisionParam = IdParam.extend({ decisionId: z.string().uuid().openapi({ param: { name: 'decisionId', in: 'path' } }) });
const UserParam = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });
const ListQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).optional(), cursor: z.string().optional() });
const COMMON = { 401: err('Not signed in'), 404: err('Not found: no such item, not yours, or the desk is off for you'), 422: err('VALIDATION_FAILED: `details.field`, `details.reason`') };
/** Every operator write needs the passkey step-up (ADR-661 §6); operatorGate enforces it, the spec says so. */
const STEP_UP = { 403: err('RECENT_SIGN_IN_REQUIRED: confirm with the passkey (POST /v1/operator/step-up), or CROSS_SITE_REQUEST') };
const stepUpUntil = (c: Context<AppEnv>) => operatorStepUpUntil(personSession(c).session, c.get('now')())?.toISOString() ?? null;

const CONFLICTS = {
  409: err(
    'REVIEW_CLOSED, REVIEW_VERSION_STALE (not the latest sent version), REVIEW_NOT_MEETING (confirm or correct without a meeting answer), REVIEW_ALREADY_DECIDED, REVIEWER_NAME_REQUIRED (approve before the name is set), REVIEW_PERSONAL_DATA (`details.field`, `details.kind`: email, phone, israeli_id, iban, card), REVIEW_WITHDRAW_EXPIRED, or CONFLICT with `details.reason` REVIEW_DRAFT_PENDING, REVIEW_NOTHING_TO_SEND, REVIEWER_REQUIRED',
  ),
};

const REFUSAL_CODES: Record<string, 'REVIEW_CLOSED' | 'REVIEW_VERSION_STALE' | 'REVIEW_NOT_MEETING' | 'REVIEW_ALREADY_DECIDED' | 'REVIEWER_NAME_REQUIRED' | 'REVIEW_PERSONAL_DATA' | 'REVIEW_WITHDRAW_EXPIRED'> = {
  REVIEW_CLOSED: 'REVIEW_CLOSED',
  REVIEW_VERSION_STALE: 'REVIEW_VERSION_STALE',
  REVIEW_NOT_MEETING: 'REVIEW_NOT_MEETING',
  REVIEW_ALREADY_DECIDED: 'REVIEW_ALREADY_DECIDED',
  REVIEWER_NAME_REQUIRED: 'REVIEWER_NAME_REQUIRED',
  REVIEW_PERSONAL_DATA: 'REVIEW_PERSONAL_DATA',
  REVIEW_WITHDRAW_EXPIRED: 'REVIEW_WITHDRAW_EXPIRED',
};

/** A rule's refusal as the API answers it. */
export function refusalError(refusal: ReviewRefusal): ApiError {
  if (refusal.refused === 'REVIEW_NOT_FOUND' || refusal.refused === 'REVIEW_DECISION_NOT_FOUND') return new ApiError('NOT_FOUND', 'Not found');
  if (refusal.refused === 'REVIEW_INVALID') return new ApiError('VALIDATION_FAILED', 'Review input is not valid', refusal.details);
  const code = REFUSAL_CODES[refusal.refused];
  if (code) return new ApiError(code, refusal.refused, refusal.details);
  return new ApiError('CONFLICT', refusal.refused, { reason: refusal.refused, ...(refusal.details ?? {}) });
}

function unwrap<T>(r: ReviewResult<T>): { value: T; state: ReviewItemState } {
  if (!r.ok) throw refusalError(r.refusal);
  return { value: r.value, state: r.state };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function summaryOf(item: ReviewItemRecord, state?: ReviewItemState) {
  const latest = state ? latestSentVersion(state.versions) : null;
  return { id: item.id, kind: item.kind, contentKind: item.contentKind, title: item.title, status: item.status, versionN: state ? (latest?.n ?? null) : null, waitingSince: item.updatedAt.toISOString() };
}

function decisionView(d: ReviewDecisionRecord, state: ReviewItemState) {
  return {
    id: d.id,
    versionId: d.versionId,
    versionN: state.versions.find((v) => v.id === d.versionId)?.n ?? 0,
    outcome: d.outcome,
    source: d.source,
    optionKey: d.optionKey,
    text: d.text,
    saidOn: d.saidOn,
    reviewer: d.reviewerPublic,
    at: d.createdAt.toISOString(),
    withdrawn: d.withdrawnAt !== null,
  };
}

/** The item as one person sees it: the reviewer sees only sent versions and never the ticket key. */
export function reviewDetail(state: ReviewItemState, viewerUserId: string | null, opts: { drafts: boolean }) {
  const versions = state.versions.filter((v) => opts.drafts || v.sentAt !== null);
  return {
    ...summaryOf(state.item, state),
    contextUrl: state.item.contextUrl,
    options: state.item.options,
    versions: versions.map((v) => ({ id: v.id, n: v.n, body: v.body, whatChanged: v.whatChanged, files: v.files.map(({ name, mimeType, sizeBytes, sha256 }) => ({ name, mimeType, sizeBytes, sha256 })), contentHash: v.contentHash, sentAt: iso(v.sentAt) })),
    decisions: state.decisions.map((d) => decisionView(d, state)),
    notes: state.notes.map((n) => ({ id: n.id, from: n.authorKind, authorName: n.authorName, mine: viewerUserId !== null && n.authorUserId === viewerUserId, body: n.body, at: n.createdAt.toISOString() })),
  };
}

function operatorDetail(state: ReviewItemState, viewerUserId: string | null) {
  return { ...reviewDetail(state, viewerUserId, { drafts: true }), ticketKey: state.item.ticketKey, reviewerUserId: state.item.reviewerUserId, createdVia: state.item.createdVia, closedAt: iso(state.item.closedAt) };
}

const profileView = (p: ReviewerProfileRecord | null) => (p ? { names: p.names, titles: p.titles, consentedAt: iso(p.nameShownConsentedAt) } : null);

function pageOf(items: ReviewItemRecord[], limit: number) {
  const page = items.slice(0, limit);
  const last = page.at(-1);
  return { page, nextCursor: items.length > limit && last ? encodeCursor({ createdAt: last.updatedAt, id: last.id }) : null };
}

const afterOf = (cursor: string | undefined) => {
  if (!cursor) return null;
  const c = decodeCursor(cursor);
  return { updatedAt: c.createdAt, id: c.id };
};

const DONE: readonly ReviewStatus[] = ['answered', 'approved', 'changes_asked', 'closed'];
const daysOpen = (item: ReviewItemRecord, now: Date) => Math.max(0, Math.floor((now.getTime() - item.createdAt.getTime()) / 86_400_000));

export interface ReviewRouteOptions {
  /** The caller's guarded store (reviewer routes). */
  store: LedgerStore;
  /** The unguarded base store (operator and admin routes, the roster). */
  baseStore: LedgerStore;
  /** The website's origin (WEBSITE_ORIGIN): a context link may only point there. */
  websiteOrigin?: string | null;
}

/** Server events (docs/analytics/events.json): codes and counts only, never a title, a text or a name. */
function emitCreated(c: Context<AppEnv>, kind: string, via: 'operator' | 'agent') {
  c.get('serverEvents').info({ event: 'review_item_created', kind, via }, 'review_item_created');
}
function emitDecided(c: Context<AppEnv>, d: ReviewDecisionRecord, item: ReviewItemRecord, now: Date) {
  c.get('serverEvents').info({ event: 'review_decided', outcome: d.outcome, source: d.source, days_open: daysOpen(item, now) }, 'review_decided');
}

export function reviewRoutes(options: ReviewRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const reviewerDeps = (c: Context<AppEnv>): ReviewDeps => ({ store: options.store, now: c.get('now') });
  const contextHosts = contextHostsOf(options.websiteOrigin);
  const baseDeps = (c: Context<AppEnv>): ReviewDeps => ({ store: options.baseStore, now: c.get('now'), contextHosts });

  /** The signed-in reviewer: 404 unless the desk is on for him and he holds the role. */
  async function reviewer(c: Context<AppEnv>): Promise<string> {
    if (!(await featureOn(c, options.store, 'review_desk'))) throw new ApiError('NOT_FOUND', 'Not found');
    const userId = c.get('identity').user.id;
    if ((await options.store.reviewDesk.reviewerAt(userId)) === null) throw new ApiError('NOT_FOUND', 'Not found');
    return userId;
  }

  /** His item, or 404 (another reviewer's, or none). */
  async function mine(c: Context<AppEnv>, id: string): Promise<{ userId: string; state: ReviewItemState }> {
    const userId = await reviewer(c);
    const state = await options.store.reviewDesk.getItem(id);
    if (!state || !(await REVIEW_POLICY.access(options.store, state.item, userId, c.get('now')()))) throw new ApiError('NOT_FOUND', 'Not found');
    if (!state.versions.some((v) => v.sentAt !== null)) throw new ApiError('NOT_FOUND', 'Not found');
    return { userId, state };
  }

  // ---- reviewer ----

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/reviews/me/profile',
      tags: ['Review desk'],
      summary: 'The reviewer’s name and professional title on reviewed pages (MUT-2258)',
      security: PERSON,
      responses: { 200: json(z.object({ profile: ReviewerProfileSchema.nullable() })), ...COMMON },
    }),
    async (c) => c.json({ profile: profileView(await options.store.reviewDesk.getProfile(await reviewer(c))) }, 200),
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/reviews/me/profile',
      tags: ['Review desk'],
      summary: 'Set the name and professional title shown on pages he approves; saving is the consent (MUT-2258)',
      description: 'The first save stamps `consentedAt`, kept after. A change applies to later approvals only: each approval keeps the name it was made under.',
      security: PERSON,
      request: { body: body(ReviewerProfileRequestSchema) },
      responses: { 200: json(z.object({ profile: ReviewerProfileSchema })), ...COMMON, ...CONFLICTS },
    }),
    async (c) => {
      const userId = await reviewer(c);
      const r = await putReviewerProfile(reviewerDeps(c), userId, c.req.valid('json'));
      if (!r.ok) throw refusalError(r.refusal);
      return c.json({ profile: profileView(r.profile)! }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/reviews',
      tags: ['Review desk'],
      summary: 'The reviewer’s items, latest change first (MUT-2258)',
      description: '`open` (default): open and to_confirm. `done`: answered, approved, changes asked, closed.',
      security: PERSON,
      request: { query: ListQuery.extend({ status: z.enum(['open', 'done']).optional() }) },
      responses: { 200: json(ReviewListSchema), ...COMMON },
    }),
    async (c) => {
      const userId = await reviewer(c);
      const q = c.req.valid('query');
      const limit = q.limit ?? LIST_DEFAULT;
      const items = await options.store.reviewDesk.listItems({ reviewerUserId: userId, statuses: q.status === 'done' ? DONE : OPEN_FOR_REVIEWER, limit: limit + 1, after: afterOf(q.cursor) });
      const { page, nextCursor } = pageOf(items, limit);
      const states = await Promise.all(page.map((i) => options.store.reviewDesk.getItem(i.id)));
      return c.json({ items: states.filter((s): s is ReviewItemState => s !== null && s.versions.some((v) => v.sentAt !== null)).map((s) => summaryOf(s.item, s)), nextCursor }, 200);
    },
  );

  app.openapi(
    createRoute({ method: 'get', path: '/v1/reviews/{id}', tags: ['Review desk'], summary: 'One item as the reviewer sees it (MUT-2258)', security: PERSON, request: { params: IdParam }, responses: { 200: json(ReviewDetailSchema), ...COMMON } }),
    async (c) => {
      const { userId, state } = await mine(c, c.req.valid('param').id);
      return c.json(reviewDetail(state, userId, { drafts: false }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/reviews/{id}/decisions',
      tags: ['Review desk'],
      summary: 'Answer, approve, ask for changes, or confirm or correct a meeting answer (MUT-2258)',
      description: 'Binds to `versionId`, which must be the latest sent version. A question takes answered (an offered `optionKey` and/or `text`), confirmed or corrected; a page takes approved (needs the name set first) or changes_asked (`text`).',
      security: PERSON,
      request: { params: IdParam, body: body(ReviewDecisionRequestSchema) },
      responses: { 201: json(z.object({ decision: ReviewDecisionSchema, item: ReviewDetailSchema })), ...COMMON, ...CONFLICTS },
    }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { userId } = await mine(c, id);
      const { value, state } = unwrap(await decideAsReviewer(reviewerDeps(c), id, c.req.valid('json'), userId));
      emitDecided(c, value, state.item, c.get('now')());
      return c.json({ decision: decisionView(value, state), item: reviewDetail(state, userId, { drafts: false }) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/reviews/{id}/decisions/{decisionId}',
      tags: ['Review desk'],
      summary: 'Undo the reviewer’s own decision within 10 seconds (MUT-2258)',
      description: 'The decision stays on record, marked withdrawn; the status goes back. 409 REVIEW_WITHDRAW_EXPIRED after the window.',
      security: PERSON,
      request: { params: DecisionParam },
      responses: { 200: json(ReviewDetailSchema), ...COMMON, ...CONFLICTS },
    }),
    async (c) => {
      const { id, decisionId } = c.req.valid('param');
      const { userId } = await mine(c, id);
      const { state } = unwrap(await withdrawDecision(reviewerDeps(c), id, decisionId, userId));
      return c.json(reviewDetail(state, userId, { drafts: false }), 200);
    },
  );

  app.openapi(
    createRoute({ method: 'post', path: '/v1/reviews/{id}/notes', tags: ['Review desk'], summary: 'A note under the item (MUT-2258)', security: PERSON, request: { params: IdParam, body: body(ReviewNoteRequestSchema) }, responses: { 201: json(ReviewNoteSchema), ...COMMON, ...CONFLICTS } }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { userId } = await mine(c, id);
      const { value } = unwrap(await addNote(reviewerDeps(c), id, { body: c.req.valid('json').body, authorKind: 'reviewer', authorName: c.get('identity').user.displayName ?? null }, { kind: 'user', userId }));
      return c.json({ id: value.id, from: value.authorKind, authorName: value.authorName, mine: true, body: value.body, at: value.createdAt.toISOString() }, 201);
    },
  );

  app.openapi(
    createRoute({ method: 'post', path: '/v1/reviews/{id}/seen', tags: ['Review desk'], summary: 'The reviewer opened the item (MUT-2258)', security: PERSON, request: { params: IdParam }, responses: { 204: { description: 'Recorded' }, ...COMMON } }),
    async (c) => {
      const { id } = c.req.valid('param');
      const { userId } = await mine(c, id);
      await markSeen(reviewerDeps(c), id, userId);
      return c.body(null, 204);
    },
  );

  // ---- operator and agents: the same actions on the base store ----

  const actorOf = (c: Context<AppEnv>, admin: boolean): ReviewActor => (admin ? { kind: 'admin_token', userId: null } : { kind: 'operator', userId: c.get('identity').user.id });

  async function defaultReviewer(store: LedgerStore): Promise<string> {
    const roster = await store.reviewDesk.listReviewers();
    if (roster.length !== 1) throw new ApiError('CONFLICT', 'REVIEWER_REQUIRED', { reason: 'REVIEWER_REQUIRED' });
    return roster[0]!.userId;
  }

  async function stateOr404(id: string): Promise<ReviewItemState> {
    const state = await options.baseStore.reviewDesk.getItem(id);
    if (!state) throw new ApiError('NOT_FOUND', 'Not found');
    return state;
  }

  // Before /admin/v1/reviews/{id}, so `approved` is not read as an id.
  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/reviews/approved',
      tags: ['Admin'],
      summary: 'Approved content reviews since a time, oldest first: the website’s bylines read these (MUT-2258)',
      description: 'Withdrawn approvals are left out. `reviewer` only when the reviewer consented to show his name. Each export is an `exported` event.',
      security: ADMIN,
      request: { query: z.object({ since: z.string().datetime(), limit: z.coerce.number().int().min(1).max(500).optional() }) },
      responses: { 200: json(ApprovedReviewListSchema), ...COMMON },
    }),
    async (c) => {
      const q = c.req.valid('query');
      const rows = await options.baseStore.reviewDesk.approvedSince({ since: new Date(q.since), limit: q.limit ?? 200 });
      const now = c.get('now')();
      await options.baseStore.reviewDesk.appendEvents(rows.map((r) => ({ id: randomUUID(), itemId: r.item.id, action: 'exported', actorKind: 'admin_token', actorId: null, metadata: { decisionId: r.decision.id }, createdAt: now })));
      return c.json(
        {
          items: rows.map((r) => ({
            itemId: r.item.id,
            kind: r.item.kind,
            contentKind: r.item.contentKind,
            title: r.item.title,
            contextUrl: r.item.contextUrl,
            ticketKey: r.item.ticketKey,
            versionN: r.version.n,
            versionHash: r.version.contentHash,
            decisionId: r.decision.id,
            approvedAt: r.decision.createdAt.toISOString(),
            reviewer: r.decision.reviewerPublic,
          })),
        },
        200,
      );
    },
  );

  for (const admin of [false, true]) {
    const base = admin ? '/admin/v1/reviews' : '/v1/operator/reviews';
    const tags = [admin ? 'Admin' : 'Operator'];
    const security = admin ? ADMIN : OPERATOR;
    const viewer = (c: Context<AppEnv>) => (admin ? null : c.get('identity').user.id);

    app.openapi(
      createRoute({
        method: 'get',
        path: base,
        tags,
        summary: 'Review items, latest change first (MUT-2258)',
        security,
        request: { query: ListQuery.extend({ status: ReviewStatusSchema.optional(), reviewerUserId: z.string().uuid().optional(), ticketKey: z.string().max(20).optional() }) },
        responses: { 200: json(OperatorReviewListSchema), ...COMMON },
      }),
      async (c) => {
        const q = c.req.valid('query');
        const limit = q.limit ?? LIST_DEFAULT;
        const items = await options.baseStore.reviewDesk.listItems({ ...(q.reviewerUserId ? { reviewerUserId: q.reviewerUserId } : {}), ...(q.status ? { statuses: [q.status] } : {}), ...(q.ticketKey ? { ticketKey: q.ticketKey } : {}), limit: limit + 1, after: afterOf(q.cursor) });
        const { page, nextCursor } = pageOf(items, limit);
        return c.json({ items: page.map((i) => ({ ...summaryOf(i), ticketKey: i.ticketKey, reviewerUserId: i.reviewerUserId })), nextCursor, ...(admin ? {} : { stepUpUntil: stepUpUntil(c) }) }, 200);
      },
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: base,
        tags,
        summary: 'File a question or a page for review (MUT-2258)',
        description: 'Refused with 409 REVIEW_PERSONAL_DATA when any text or file name carries an e-mail, phone, Israeli ID, IBAN or card number. `contextUrl` only on the website (WEBSITE_ORIGIN). The reviewer is mailed by the daily notice (MUT-2259).',
        security,
        request: { body: body(NewReviewSchema) },
        responses: { 201: json(OperatorReviewSchema), ...COMMON, ...CONFLICTS, ...(admin ? {} : STEP_UP) },
      }),
      async (c) => {
        const input = c.req.valid('json');
        const reviewerUserId = input.reviewerUserId ?? (await defaultReviewer(options.baseStore));
        const via = admin ? ('agent' as const) : ('operator' as const);
        const locale = (await options.baseStore.users.getById(reviewerUserId))?.locale ?? 'he';
        const r = await createReview(baseDeps(c), { ...input, reviewerUserId, via, locale }, actorOf(c, admin));
        if (!r.ok) {
          if (r.refusal.refused === 'REVIEWER_NOT_FOUND') throw new ApiError('CONFLICT', 'REVIEWER_REQUIRED', { reason: 'REVIEWER_REQUIRED' });
          throw refusalError(r.refusal);
        }
        emitCreated(c, r.state.item.kind, via);
        return c.json(operatorDetail(r.state, viewer(c)), 201);
      },
    );

    app.openapi(
      createRoute({ method: 'get', path: `${base}/{id}`, tags, summary: 'One review item with its record (MUT-2258)', security, request: { params: IdParam }, responses: { 200: json(OperatorReviewSchema), ...COMMON } }),
      async (c) => c.json(operatorDetail(await stateOr404(c.req.valid('param').id), viewer(c)), 200),
    );

    app.openapi(
      createRoute({
        method: 'post',
        path: `${base}/{id}/versions`,
        tags,
        summary: 'A new version (reopens the item; an approval of an earlier one never carries over) (MUT-2258)',
        security,
        request: { params: IdParam, body: body(NewReviewVersionSchema) },
        responses: { 201: json(OperatorReviewSchema), ...COMMON, ...CONFLICTS, ...(admin ? {} : STEP_UP) },
      }),
      async (c) => {
        const { state } = unwrap(await addVersion(baseDeps(c), c.req.valid('param').id, c.req.valid('json'), actorOf(c, admin)));
        return c.json(operatorDetail(state, viewer(c)), 201);
      },
    );
  }

  const op = (c: Context<AppEnv>) => c.get('identity').user.id;
  const opDetail = (c: Context<AppEnv>, state: ReviewItemState) => c.json(operatorDetail(state, op(c)), 200);
  const opResponses = { 200: json(OperatorReviewSchema), ...COMMON, ...CONFLICTS };
  const opWriteResponses = { ...opResponses, ...STEP_UP };

  app.openapi(
    createRoute({ method: 'post', path: '/v1/operator/reviews/{id}/send', tags: ['Operator'], summary: 'Send the item’s draft version (MUT-2258)', security: OPERATOR, request: { params: IdParam }, responses: opWriteResponses }),
    async (c) => opDetail(c, unwrap(await sendDraft(baseDeps(c), c.req.valid('param').id, actorOf(c, false))).state),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/operator/reviews/{id}/meeting-answer',
      tags: ['Operator'],
      summary: 'Record what the reviewer said in a meeting; it waits for his Confirm or Correct (MUT-2258)',
      security: OPERATOR,
      request: { params: IdParam, body: body(MeetingAnswerSchema) },
      responses: opWriteResponses,
    }),
    async (c) => {
      const { value, state } = unwrap(await recordMeetingAnswer(baseDeps(c), c.req.valid('param').id, c.req.valid('json'), op(c)));
      emitDecided(c, value, state.item, c.get('now')());
      return opDetail(c, state);
    },
  );

  app.openapi(
    createRoute({ method: 'post', path: '/v1/operator/reviews/{id}/close', tags: ['Operator'], summary: 'Close the item; its record stays readable (MUT-2258)', security: OPERATOR, request: { params: IdParam }, responses: opWriteResponses }),
    async (c) => opDetail(c, unwrap(await closeReview(baseDeps(c), c.req.valid('param').id, actorOf(c, false))).state),
  );

  app.openapi(
    createRoute({ method: 'post', path: '/v1/operator/reviews/{id}/notes', tags: ['Operator'], summary: 'A note under the item, as MTB3A (MUT-2258)', security: OPERATOR, request: { params: IdParam, body: body(ReviewNoteRequestSchema) }, responses: opWriteResponses }),
    async (c) => opDetail(c, unwrap(await addNote(baseDeps(c), c.req.valid('param').id, { body: c.req.valid('json').body, authorKind: 'operator', authorName: null }, actorOf(c, false))).state),
  );

  app.openapi(
    createRoute({ method: 'get', path: '/v1/operator/reviewers', tags: ['Operator'], summary: 'The reviewers, with their public name and open items (MUT-2258)', security: OPERATOR, responses: { 200: json(ReviewerRosterSchema), ...COMMON } }),
    async (c) => {
      const roster = await options.baseStore.reviewDesk.listReviewers();
      const reviewers = await Promise.all(
        roster.map(async (r) => {
          const [user, profile, counts] = await Promise.all([options.baseStore.users.getById(r.userId), options.baseStore.reviewDesk.getProfile(r.userId), options.baseStore.reviewDesk.countByStatus(r.userId)]);
          return { userId: r.userId, name: user?.displayName ?? null, email: user?.email ?? null, reviewerAt: r.reviewerAt.toISOString(), profile: profileView(profile), open: (counts.open ?? 0) + (counts.to_confirm ?? 0) };
        }),
      );
      return c.json({ reviewers, stepUpUntil: stepUpUntil(c) }, 200);
    },
  );

  for (const on of [true, false]) {
    app.openapi(
      createRoute({
        method: on ? 'put' : 'delete',
        path: '/v1/operator/reviewers/{userId}',
        tags: ['Operator'],
        summary: on ? 'Make a person a reviewer: the role and the review_desk feature (MUT-2258)' : 'Remove the reviewer role and the review_desk feature; his items stay, unseen by him (MUT-2258)',
        security: OPERATOR,
        request: { params: UserParam },
        responses: { 204: { description: 'Done' }, ...COMMON, ...STEP_UP },
      }),
      async (c) => {
          if (!(await setReviewerRole(baseDeps(c), { userId: c.req.valid('param').userId, on, operatorUserId: op(c) }))) throw new ApiError('NOT_FOUND', 'Not found');
        return c.body(null, 204);
      },
    );
  }

  return app;
}

/** /v1/me: the reviewer's open count while the desk is on for him; undefined otherwise. */
export async function reviewerOfMe(c: Context<AppEnv>, store: LedgerStore, userId: string): Promise<{ open: number } | undefined> {
  if (!(await featureOn(c, store, 'review_desk'))) return undefined;
  if ((await store.reviewDesk.reviewerAt(userId)) === null) return undefined;
  const counts = await store.reviewDesk.countByStatus(userId);
  return { open: (counts.open ?? 0) + (counts.to_confirm ?? 0) };
}

