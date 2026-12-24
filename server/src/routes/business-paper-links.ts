import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { grantedOnProfile } from '../feature-grants.js';
import { todayFor } from '../agreements/compose.js';
import { ownerIsClosing } from '../access/owner-closing.js';
import type { AppEnv, SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, sessionDigest } from '../auth/sessions.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { dueReminder, KEEP_OLD_VERSIONS_DAYS, PAPER_KINDS, paperKindSpec, REMINDER_THRESHOLDS, type BusinessPaperEvents } from '../business-papers/papers.js';
import { ApiError } from '../errors.js';
import { isLinkToken } from '../links/token.js';
import type { Logger } from '../logger.js';
import { pushOwnersOf, type EventPush } from '../push/event-push.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { signedFile } from './business-papers.js';

/**
 * MUT-2012 (ADR-656): the visitor's page of a shared business paper, and the daily reminders sweep. The page is public
 * (POST, the token in the body, same origin, noindex and no-store, one uniform 404) and reads on the base store; the
 * sweep runs on the job token (Cloud Scheduler, daily at 07:00 UTC, outside quiet hours).
 */
export const BUSINESS_PAPER_LINK_PUBLIC_ROUTES: ReadonlySet<string> = new Set(['POST /v1/business-paper-links/view']);

export interface BusinessPaperLinkRouteOptions {
  baseStore: LedgerStore;
  storage: AttachmentStorage | null;
  settings: SessionSettings;
  viewLimiter: RateLimiter;
  eventPush: EventPush;
  events: BusinessPaperEvents;
  logger: Pick<Logger, 'info' | 'warn'>;
  enabled: boolean;
}

const SINCE = 'Since 1.477.0-mut2005.';
const DAY_MS = 86_400_000;
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const PublicPaperSchema = z
  .object({
    business: z.object({ name: z.string() }),
    kind: z.string(),
    labels: z.object({ he: z.string(), ar: z.string(), en: z.string() }),
    fileName: z.string(),
    download: z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi({ description: 'A signed link to the file, working two minutes.' }),
  })
  .openapi('PublicBusinessPaper', { description: `MUT-2012: what a business paper's link shows. Nothing else of the profile. ${SINCE}` });

const SweepSummarySchema = z.object({ checked: z.number().int(), reminded: z.number().int(), purgedFiles: z.number().int() }).openapi('BusinessPaperSweepSummary');

export function businessPaperLinkRoutes(options: BusinessPaperLinkRouteOptions): OpenAPIHono<AppEnv> {
  const { baseStore, settings, viewLimiter, eventPush, events, logger } = options;
  const app = new OpenAPIHono<AppEnv>();
  const gone = () => new ApiError('NOT_FOUND', 'This link is no longer active', { reason: 'PAPER_LINK_UNAVAILABLE' });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/business-paper-links/view',
      tags: ['Business papers'],
      summary: 'The paper a link opens',
      description: `MUT-2012. Public, no sign-in, no PIN; the token from the link's fragment, in the body. The version that was shared, even after a replacement. 404 (one answer for every cause): unknown, turned off or ended, its file gone or not clean, a closed or closing account, or BUSINESS_PAPERS off. 30 views a minute per link. Counts an open. ${SINCE}`,
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: z.object({ token: z.string().min(1).max(64) }).openapi('BusinessPaperLinkTokenRequest') } } } },
      responses: { 200: { description: 'The paper', content: { 'application/json': { schema: PublicPaperSchema } } }, 403: errorResponse('CROSS_SITE_REQUEST'), 404: errorResponse('PAPER_LINK_UNAVAILABLE'), 422: errorResponse('Validation failed'), 429: errorResponse('Too many requests (Retry-After)') },
    }),
    async (c) => {
      c.header('X-Robots-Tag', 'noindex, nofollow');
      c.header('Cache-Control', 'no-store');
      if (!options.storage) throw gone();
      if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
      const token = c.req.valid('json').token;
      if (!isLinkToken(token)) throw gone();
      const now = c.get('now')();
      const digest = sessionDigest(settings.pepper, token);
      const budget = await viewLimiter.check(`business-paper-view:${digest}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many requests; wait a moment', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const link = await baseStore.businessPapers.findLinkByDigest(digest);
      if (!link || link.revokedAt !== null || link.expiresAt <= now) throw gone();
      const organization = await baseStore.organizations.getById(link.organizationId);
      if (!organization || (await ownerIsClosing(baseStore, organization))) throw gone();
      // Epic MUT-2005 grants: off by the flag, the link opens only when the profile's owner holds `business_papers`.
      if (!(await grantedOnProfile(baseStore, organization, options.enabled, 'business_papers'))) throw gone();
      const paper = await baseStore.businessPapers.versionOf(organization.id, link.paperId);
      const file = paper ? await baseStore.businessPapers.fileOf(organization.id, paper.attachmentId) : null;
      if (!paper || !file || file.status !== 'READY' || file.scanStatus !== 'CLEAN') throw gone();
      const download = await signedFile(options.storage, file, now);
      const issuer = await baseStore.issuing.getIssuer(organization.id);
      const spec = paperKindSpec(link.kind);
      // MUT-2400: a custom type shows the profile's copy of its name, the same in every language.
      const name = (spec ? null : (await baseStore.businessPapers.types(organization.id)).find((t) => t.kind === link.kind)?.name) ?? link.kind;
      await baseStore.businessPapers.recordLinkOpen({ id: link.id, at: now });
      events.linkViewed({ kind: link.kind });
      return c.json({ business: { name: issuer?.legalName || organization.name }, kind: link.kind, labels: spec?.labels ?? { he: name, ar: name, en: name }, fileName: file.filename, download }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/jobs/v1/business-papers/sweep',
      tags: ['Business papers'],
      summary: 'Daily: expiry reminders and the removal of old versions (Cloud Scheduler)',
      description: `MUT-2012. For each current paper with an expiry: one push and bell row to every owner 30 days and 7 days before it and the day after it lapses (each once; the person's switches and quiet hours apply). Then versions replaced or removed more than ${KEEP_OLD_VERSIONS_DAYS} days ago go with their links and files. Counts only. 404 while BUSINESS_PAPERS is off, after the job token. ${SINCE}`,
      security: [{ jobToken: [] }],
      responses: { 200: { description: "The run's counts", content: { 'application/json': { schema: SweepSummarySchema } } }, 401: errorResponse('JOB_UNAUTHORIZED'), 404: errorResponse('The feature is off on this server'), 503: errorResponse('JOBS_NOT_CONFIGURED') },
    }),
    async (c) => {
      // Epic MUT-2005 grants: runs whatever BUSINESS_PAPERS says; off, it reminds only on profiles whose owner holds the grant.
      const now = c.get('now')();
      // Every profile's today is within a day of UTC's: read a day wider and decide per profile.
      const horizon = new Date(now.getTime() + 32 * DAY_MS).toISOString().slice(0, 10);
      const papers = await baseStore.businessPapers.expiringBy(horizon);
      let reminded = 0;
      const orgs = new Map<string, Awaited<ReturnType<LedgerStore['organizations']['getById']>>>();
      for (const paper of papers) {
        if (!orgs.has(paper.organizationId)) orgs.set(paper.organizationId, await baseStore.organizations.getById(paper.organizationId));
        const organization = orgs.get(paper.organizationId);
        if (!organization) continue;
        if (!(await grantedOnProfile(baseStore, organization, options.enabled, 'business_papers'))) continue;
        const today = todayFor(organization, now);
        const threshold = dueReminder(paper.expiresOn, paper.reminderThreshold, today);
        if (threshold === null || !paper.expiresOn) continue;
        if (!(await baseStore.businessPapers.markReminded({ id: paper.id, threshold, expiresOn: paper.expiresOn }))) continue;
        const kindIndex = PAPER_KINDS.findIndex((k) => k.kind === paper.kind);
        await pushOwnersOf({ store: baseStore, eventPush }, organization.id, 'business_paper_expiring', { eventKey: `paper:${paper.id}:${paper.expiresOn}:${threshold}`, data: { profileId: organization.id, kind: paper.kind }, vars: { kind: kindIndex, days: threshold }, subjectRef: paper.kind }, now);
        events.reminderSent({ threshold });
        reminded += 1;
      }
      const keys = await baseStore.businessPapers.purgeOld(new Date(now.getTime() - KEEP_OLD_VERSIONS_DAYS * DAY_MS), now);
      if (options.storage) {
        for (const key of keys) {
          try {
            await options.storage.remove(key);
          } catch (err) {
            logger.warn({ err, job: 'business-papers-sweep' }, 'old paper file not deleted (the profile purge takes the prefix)');
          }
        }
      }
      const summary = { checked: papers.length, reminded, purgedFiles: keys.length };
      logger.info({ job: 'business-papers-sweep', ...summary, thresholds: REMINDER_THRESHOLDS.length }, 'business papers swept');
      return c.json(summary, 200);
    },
  );

  return app;
}
