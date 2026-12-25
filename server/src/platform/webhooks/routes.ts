import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { AppEnv } from '../../auth/middleware.js';
import type { TokenBox } from '../../jurisdictions/il/tax-authority/token-box.js';
import { ApiError } from '../../errors.js';
import type { Logger } from '../../logger.js';
import type { LedgerStore } from '../../repositories/ports.js';
import { ErrorEnvelopeSchema, IntegrationProviderSchema } from '../../schemas.js';
import { isPublicHttpsUrl } from '../../security/outbound.js';
import type { EntitlementService } from '../entitlements/service.js';
import { WEBHOOK_POLICY, type WebhookDelivery } from './deliver.js';
import { generateWebhookSecret } from './sign.js';

/**
 * MUT-1783 (ADR-519 d7): the operator registers where a connected app hears of changes, and sees what did not arrive; the
 * per-minute job sends. The feed (GET /partner/v1/{provider}/events) keeps every event whatever happens here.
 */
export const PARTNER_WEBHOOK_JOB_PATH = '/jobs/v1/partner-events/deliver';
/** The job answers within its minute (the Scheduler's deadline is 55 s). */
const JOB_BUDGET_MS = 45_000;
const SWEEP_PARALLEL = 5;

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const IntegrationParam = z.object({ integrationId: z.string().uuid().openapi({ param: { name: 'integrationId', in: 'path' } }) });
const RegisterSchema = z.object({ url: z.string().url().max(2048) }).strict().openapi('RegisterPartnerWebhookRequest');
const RegisteredSchema = z
  .object({ integrationId: z.string().uuid(), url: z.string(), secret: z.string().openapi({ description: 'whs_…: signs every notice. Shown only here.' }), previousSecretValidUntil: z.string().datetime().nullable().openapi({ description: 'Until when the secret this one replaces signs too; null for the first' }) })
  .openapi('PartnerWebhook');
const PushedEventSchema = z
  .object({
    id: z.string().openapi({ description: 'The event’s `seq` in the app’s feed' }),
    provider: IntegrationProviderSchema,
    type: z.string(),
    profileId: z.string().uuid(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    attempts: z.number().int(),
    nextAttemptAt: z.string().datetime().nullable(),
    deadAt: z.string().datetime().nullable(),
    lastStatus: z.number().int().nullable(),
    lastError: z.string().nullable(),
  })
  .openapi('PartnerWebhookEvent');
const JobSchema = z.object({ profilesRead: z.number().int(), profilesChanged: z.number().int(), delivered: z.number().int(), failed: z.number().int(), dead: z.number().int() }).openapi('PartnerEventsDelivery');

export interface PartnerWebhookOptions {
  /** Beneath the guard: the operator's and the job's. */
  store: LedgerStore;
  box: TokenBox;
  delivery: WebhookDelivery;
  /** PARTNER_WEBHOOKS. Off: nothing is registered or sent; the outbox is written as ever. */
  on: boolean;
  /** ENTITLEMENTS_API's service: each run reads every connected profile, so a change nobody wrote (a trial that ended) is told too. Null while off. */
  entitlements: EntitlementService | null;
  /** MUT-2431: records what changed on filed months (an expense, a scan) since the last run. Absent while PAYROLL_HOURS is off. */
  payrollHours?: ((at: Date, goOn: () => boolean) => Promise<unknown>) | undefined;
  logger: Pick<Logger, 'info' | 'warn'>;
}

export function partnerWebhookRoutes(options: PartnerWebhookOptions): OpenAPIHono<AppEnv> {
  const { store, box, delivery, entitlements, logger } = options;
  const app = new OpenAPIHono<AppEnv>();
  const assertOn = () => {
    if (!options.on) throw new ApiError('NOT_FOUND', 'Not found');
  };
  const adminErrors = { 401: errorResponse('Missing or wrong admin token'), 404: errorResponse('No such connection, or PARTNER_WEBHOOKS is off') };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/integrations/{integrationId}/webhook',
      tags: ['Admin'],
      summary: 'Register where a connected app hears of changes, with a new secret (MUT-1783)',
      description: 'https, a public domain name, the default port. Registering again, with the same address or another, makes a new secret; the one before it signs beside it for 24 hours. Events from now on are sent; earlier ones are in the feed.',
      security: [{ adminToken: [] }],
      request: { params: IntegrationParam, body: { required: true, content: { 'application/json': { schema: RegisterSchema } } } },
      responses: { 200: { description: 'Registered; hand the secret to the app over a secure channel', content: { 'application/json': { schema: RegisteredSchema } } }, 409: errorResponse('CONFLICT reason NOT_CONNECTED'), 422: errorResponse('Validation failed: details.reason URL_NOT_ALLOWED'), ...adminErrors },
    }),
    async (c) => {
      assertOn();
      const { integrationId } = c.req.valid('param');
      const { url } = c.req.valid('json');
      if (!isPublicHttpsUrl(url)) throw new ApiError('VALIDATION_FAILED', 'Send an https address with a public domain name and no port, login or #', { field: 'url', reason: 'URL_NOT_ALLOWED' });
      const at = c.get('now')();
      const secret = generateWebhookSecret();
      const previousUntil = new Date(at.getTime() + WEBHOOK_POLICY.overlapMs);
      const result = await store.partnerEvents.registerWebhook({ integrationId, url, secret: box.seal(secret), previousUntil, at, audit: [{ actorType: 'ADMIN', actorId: null, action: 'integration.webhook_registered', entityType: 'integration', entityId: integrationId, metadata: { host: new URL(url).hostname }, requestId: c.get('requestId') }] });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such connection');
      if (result.kind === 'not_connected') throw new ApiError('CONFLICT', 'This connection has ended', { reason: 'NOT_CONNECTED' });
      return c.json({ integrationId, url, secret, previousSecretValidUntil: result.replaced ? previousUntil.toISOString() : null }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/admin/v1/integrations/{integrationId}/webhook',
      tags: ['Admin'],
      summary: 'Stop sending changes to a connected app (MUT-1783)',
      description: 'Its secrets are deleted and what was waiting is not sent; the feed keeps everything. Idempotent.',
      security: [{ adminToken: [] }],
      request: { params: IntegrationParam },
      responses: { 204: { description: 'Stopped' }, 422: errorResponse('Validation failed'), ...adminErrors },
    }),
    async (c) => {
      assertOn();
      const { integrationId } = c.req.valid('param');
      if (!(await store.partnerEvents.removeWebhook({ integrationId, at: c.get('now')(), audit: [{ actorType: 'ADMIN', actorId: null, action: 'integration.webhook_removed', entityType: 'integration', entityId: integrationId, metadata: {}, requestId: c.get('requestId') }] }))) throw new ApiError('NOT_FOUND', 'No such connection');
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/admin/v1/integrations/{integrationId}/events',
      tags: ['Admin'],
      summary: 'What is waiting to be sent to a connected app, or was given up (MUT-1783)',
      description: 'The newest 100. `dead`: refused for 72 hours, or the connection ended.',
      security: [{ adminToken: [] }],
      request: { params: IntegrationParam, query: z.object({ state: z.enum(['pending', 'dead']) }) },
      responses: { 200: { description: 'The events', content: { 'application/json': { schema: z.object({ items: z.array(PushedEventSchema) }).openapi('PartnerWebhookEventList') } } }, 422: errorResponse('Validation failed'), ...adminErrors },
    }),
    async (c) => {
      assertOn();
      const rows = await store.partnerEvents.pushList(c.req.valid('param').integrationId, c.req.valid('query').state, 100);
      return c.json({ items: rows.map((r) => ({ id: String(r.seq), provider: r.provider, type: r.type, profileId: r.organizationId, version: r.version, createdAt: r.createdAt.toISOString(), attempts: r.attempts, nextAttemptAt: r.nextAttemptAt?.toISOString() ?? null, deadAt: r.deadAt?.toISOString() ?? null, lastStatus: r.lastStatus, lastError: r.lastError })) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/admin/v1/integrations/{integrationId}/events/{eventId}/retry',
      tags: ['Admin'],
      summary: 'Send one event again, a given-up one included (MUT-1783)',
      description: 'Queued for the next run, with a fresh 72 hours.',
      security: [{ adminToken: [] }],
      request: { params: IntegrationParam.extend({ eventId: z.string().regex(/^\d{1,15}$/).openapi({ param: { name: 'eventId', in: 'path' } }) }) },
      responses: { 202: { description: 'Queued' }, 409: errorResponse('CONFLICT reason ALREADY_DELIVERED or NO_WEBHOOK'), 422: errorResponse('Validation failed'), ...adminErrors },
    }),
    async (c) => {
      assertOn();
      const { integrationId, eventId } = c.req.valid('param');
      const result = await store.partnerEvents.pushAgain({ integrationId, seq: Number(eventId), at: c.get('now')() });
      if (result === 'not_found') throw new ApiError('NOT_FOUND', 'No such event');
      if (result !== 'queued') throw new ApiError('CONFLICT', result === 'delivered' ? 'This event was delivered' : 'The connection has no address registered', { reason: result === 'delivered' ? 'ALREADY_DELIVERED' : 'NO_WEBHOOK' });
      return c.body(null, 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: PARTNER_WEBHOOK_JOB_PATH,
      tags: ['Jobs'],
      summary: 'Tell connected apps what changed (MUT-1783, every minute)',
      description: 'Reads every connected profile’s entitlements, so a change nobody wrote is recorded, and compares every filed month of hours with what its app was told (MUT-2431), then sends what is due. Two runs at once send each event once. PARTNER_WEBHOOKS off: does nothing and answers zeros.',
      security: [{ jobToken: [] }],
      responses: { 200: { description: 'What the run did', content: { 'application/json': { schema: JobSchema } } }, 401: errorResponse('JOB_UNAUTHORIZED') },
    }),
    async (c) => {
      const counts = { profilesRead: 0, profilesChanged: 0, delivered: 0, failed: 0, dead: 0 };
      if (!options.on) return c.json(counts, 200);
      const now = c.get('now');
      const until = new Date(now().getTime() + JOB_BUDGET_MS);
      if (entitlements) {
        const ids = await store.partnerEvents.connectedProfiles();
        for (let i = 0; i < ids.length && now() < until; i += SWEEP_PARALLEL) {
          for (const read of await Promise.all(ids.slice(i, i + SWEEP_PARALLEL).map((id) => readProfile(id, now())))) {
            if (read === null) continue;
            counts.profilesRead += 1;
            if (read) counts.profilesChanged += 1;
          }
        }
      }
      try {
        await options.payrollHours?.(now(), () => now() < until);
      } catch (err) {
        logger.warn({ err, job: 'partner-events-deliver' }, 'partner webhooks: filed hours could not be compared; the next run tries again');
      }
      Object.assign(counts, await delivery.run({ until }));
      if (counts.failed > 0 || counts.dead > 0) logger.warn({ job: 'partner-events-deliver', ...counts }, 'partner webhooks: some events did not arrive');
      return c.json(counts, 200);
    },
  );

  /** Whether the profile's answer changed; null when it could not be read (the next run tries again). */
  async function readProfile(id: string, at: Date): Promise<boolean | null> {
    try {
      const organization = await store.organizations.getById(id);
      return organization ? (await entitlements!.of(organization, at)).changed : null;
    } catch (err) {
      logger.warn({ err, organizationId: id }, 'partner webhooks: a profile’s entitlements could not be read');
      return null;
    }
  }

  return app;
}
