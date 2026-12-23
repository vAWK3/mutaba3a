import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { siteSignupsPulseLine, summarizeSiteSignups } from '../analytics/site-acquisition.js';
import type { AppEnv } from '../auth/middleware.js';
import { addDays, isIsoDate, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, SiteSignupSummaryQuerySchema, SiteSignupSummarySchema } from '../schemas.js';
import { userSubjectKey } from '../usage/subject.js';

/**
 * MUT-2268 (epic MUT-2248, ADR-703): the leads in front of Basel. Accounts created since a day with a site acquisition
 * (MUT-2266), counted by page, tool, language, source and assistant, with how many issued a first document and how
 * many pay. Counts only: never an id, a name or an address.
 *
 *   GET /v1/operator/acquisition/summary?since=   the operator console (operator gate; a read, no step-up)
 *   GET /admin/v1/acquisition/summary?since=      the admin token: `npm run leads:week` prints the weekly Pulse line
 *
 * On the unguarded base store, like the rest of the operator's reads (`users.siteSignupsSince` is an operator method).
 */
export const OPERATOR_ACQUISITION_ROUTES: ReadonlySet<string> = new Set(['GET /v1/operator/acquisition/summary']);

/** The days a summary covers when `since` is left out: the week, today included. */
export const ACQUISITION_DEFAULT_DAYS = 7;

export async function siteSignupSummaryFor(store: LedgerStore, since: IsoDate) {
  const rows = await store.users.siteSignupsSince(new Date(`${since}T00:00:00Z`));
  const documented = new Set((await store.usage.firstEventsOf(rows.map((r) => userSubjectKey(r.userId)), ['DOCUMENT_ISSUED'])).map((f) => f.subjectKey));
  const summary = summarizeSiteSignups(
    rows.map((r) => ({ acquisition: r.acquisition, paying: r.paying, documented: documented.has(userSubjectKey(r.userId)) })),
    since,
  );
  return { ...summary, line: siteSignupsPulseLine(summary) };
}

function sinceOf(raw: string | undefined, now: Date): IsoDate {
  if (raw === undefined) return addDays(now.toISOString().slice(0, 10) as IsoDate, -(ACQUISITION_DEFAULT_DAYS - 1));
  if (!isIsoDate(raw)) throw new ApiError('VALIDATION_FAILED', '`since` is not a date', { field: 'since' });
  return raw as IsoDate;
}

const errors = (unauthorized: string) => ({
  401: { description: unauthorized, content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
  422: { description: 'VALIDATION_FAILED (`since` is not YYYY-MM-DD)', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
});

const DESCRIPTION =
  'Accounts created on or after `since` (UTC, default the last 7 days) whose sign-up came from a site page (MUT-2266), counted by `from`, `tool`, `lang`, `ref_kind` and `ai_source`, ' +
  'and per page (kind + tool + language); with how many issued a first document and how many pay (Stripe active or past due). `line` is the weekly Pulse line. Counts only. Additive since 1.498.0-mut2266.';

export function operatorAcquisitionRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/operator/acquisition/summary',
      tags: ['Operator'],
      summary: 'Site-attributed sign-ups since a day, by page, language and source (MUT-2268)',
      description: DESCRIPTION,
      security: [{ session: [] }],
      request: { query: SiteSignupSummaryQuerySchema },
      responses: {
        200: { description: 'The counts', content: { 'application/json': { schema: SiteSignupSummarySchema } } },
        ...errors('Not signed in'),
        404: { description: 'Not an operator', content: { 'application/json': { schema: ErrorEnvelopeSchema } } },
      },
    }),
    async (c) => c.json(await siteSignupSummaryFor(store, sinceOf(c.req.valid('query').since, c.get('now')())), 200),
  );
  return app;
}

export function adminAcquisitionRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/acquisition/summary',
      tags: ['Admin'],
      summary: 'Site-attributed sign-ups since a day, for the weekly Pulse line (MUT-2268)',
      description: DESCRIPTION,
      security: [{ adminToken: [] }],
      request: { query: SiteSignupSummaryQuerySchema },
      responses: {
        200: { description: 'The counts', content: { 'application/json': { schema: SiteSignupSummarySchema } } },
        ...errors('Missing or invalid admin token'),
      },
    }),
    async (c) => c.json(await siteSignupSummaryFor(store, sinceOf(c.req.valid('query').since, c.get('now')())), 200),
  );
  return app;
}
