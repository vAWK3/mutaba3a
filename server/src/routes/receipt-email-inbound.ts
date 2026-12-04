import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { checkEnvelope, envelopeFromHeaders, INBOUND_MAX_BYTES } from '../email/inbound/envelope.js';
import { inboundEnvelopeKey, inboundQuarantineKey, receivedLine } from '../email/inbound/outcomes.js';
import { inboundMaintenance, processInbound, readAll, type InboundPipelineDeps } from '../email/inbound/pipeline.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { RateLimiter } from '../rate-limit.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import { RECEIPTS_ADDRESS } from '../receipt-email/senders.js';
import { ErrorEnvelopeSchema, InboundEmailAcceptedSchema } from '../schemas.js';

/**
 * MUT-1073 (epic MUT-1067, ADR-390): where receipts@inbox.mtb3a.com's mail comes in.
 *
 *   POST /v1/email/inbound                     the Cloudflare Email Worker: raw MIME + the signed envelope (envelope.ts).
 *                                              Signature, clock and size are checked before a byte is parsed; a failure
 *                                              is 401, writes nothing and spends the caller's failed-signature budget.
 *                                              On success the bytes are stored (quarantine), a Cloud Task is queued and
 *                                              the answer is 202 at once: parsing never runs in the request.
 *   POST /jobs/v1/email/inbound {inboundId}    Cloud Tasks (Google OIDC only): the pipeline for one stored email.
 *                                              200 on every end state; 503 for a failure worth retrying.
 *   POST /jobs/v1/receipt-email/maintenance    Cloud Scheduler, daily (X-Job-Token): retry stuck rows, release held
 *                                              mail (files on the 1st once the month turns), expire holds, drop old rows.
 *   POST /admin/v1/dev-inbound                 non-production only (like dev-outbox): a fixture .eml straight into the
 *                                              pipeline, From trusted, for QA (MUT-1075/1076). Never in the OpenAPI.
 *
 * Every route answers 404 while EMAIL_RECEIPTS is off (app.ts's dark-launch table). Logs carry codes and counts only.
 */

export const INBOUND_WEBHOOK_PATH = '/v1/email/inbound';
export const INBOUND_JOB_PATH = '/jobs/v1/email/inbound';
export const INBOUND_MAINTENANCE_PATH = '/jobs/v1/receipt-email/maintenance';
export const DEV_INBOUND_PATH = '/admin/v1/dev-inbound';
export const INBOUND_ENDPOINTS: ReadonlySet<string> = new Set([`POST ${INBOUND_WEBHOOK_PATH}`, `POST ${INBOUND_JOB_PATH}`, `POST ${INBOUND_MAINTENANCE_PATH}`]);
export const INBOUND_WEBHOOK_POLICY = { ipPerMinute: 30 } as const;

/** How a stored email's task is queued: Cloud Tasks in production, in-process (setImmediate) in development and QA. */
export interface InboundDispatcher {
  enqueue(inboundId: string): Promise<void>;
}

/** Development, tests and the local QA API: run the job's function in this process after the request returns. */
export class InlineInboundDispatcher implements InboundDispatcher {
  private run: ((inboundId: string) => Promise<unknown>) | null = null;
  readonly running = new Set<Promise<unknown>>();

  bind(run: (inboundId: string) => Promise<unknown>): void {
    this.run = run;
  }

  async enqueue(inboundId: string): Promise<void> {
    const run = this.run;
    if (!run) return;
    const p: Promise<unknown> = new Promise<void>((resolve) => setImmediate(resolve)).then(() => run(inboundId)).catch(() => undefined);
    this.running.add(p);
    void p.finally(() => this.running.delete(p));
  }

  /** Test seam: wait for every queued run. */
  async drain(): Promise<void> {
    while (this.running.size > 0) await Promise.all([...this.running]);
  }
}

export interface InboundRouteOptions {
  /** Null: INBOUND_HMAC_SECRET is not set; the webhook answers 503. */
  secret: string | null;
  storage: AttachmentStorage | null;
  dispatcher: InboundDispatcher | null;
  /** The task's OIDC check (the read job's verifier, same queue service account). Null: the task route answers 503. */
  verifier: ReadJobVerifier | null;
  /** Everything the pipeline needs except storage (above). Null: the job answers 200 `off`. */
  pipeline: Omit<InboundPipelineDeps, 'storage'> | null;
  ipLimiter: RateLimiter;
  trustedProxyHops: number;
  frontDoorToken?: string;
  forwarderToken?: string;
  /** NODE_ENV/APP_ENV production: dev-inbound is never mounted. */
  production: boolean;
  logger: Logger;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

const JobRequestSchema = z.object({ inboundId: z.string().uuid() }).openapi('InboundEmailJobRequest');
const JobResultSchema = z
  .object({ status: z.enum(['done', 'none', 'off', 'retry']), outcome: z.string().optional() })
  .openapi('InboundEmailJobResult', { description: 'done: the email reached an end state (`outcome`, lower-case). none: nothing stored under that id (already handled). off: the intake is not configured. retry (503): try again.' });
const MaintenanceResultSchema = z
  .object({ filed: z.number().int(), stillHeld: z.number().int(), expired: z.number().int(), duplicates: z.number().int(), retried: z.number().int(), rowsDeleted: z.number().int() })
  .openapi('InboundEmailMaintenanceResult');

function oidcAuth(verifier: ReadJobVerifier | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!verifier) throw new ApiError('JOBS_NOT_CONFIGURED', 'The inbound email job is not configured on this server');
    if (!(await verifier.verify(c.req.header('authorization')))) throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid Google OIDC token');
    await next();
  };
}

export function receiptEmailInboundRoutes(options: InboundRouteOptions): OpenAPIHono<AppEnv> {
  const { storage, logger } = options;
  const app = new OpenAPIHono<AppEnv>();
  const pipelineDeps = (): InboundPipelineDeps | null => (options.pipeline && storage ? { ...options.pipeline, storage } : null);

  /** The job's function, shared by the Cloud Task route, the inline dispatcher and dev-inbound. */
  async function runStored(inboundId: string, trustFrom = false): Promise<{ status: 'done' | 'none' | 'off'; outcome?: string }> {
    const deps = pipelineDeps();
    if (!deps) return { status: 'off' };
    const raw = await readAll(await deps.storage.read(inboundQuarantineKey(inboundId)));
    const envBytes = await readAll(await deps.storage.read(inboundEnvelopeKey(inboundId)));
    if (!raw || !envBytes) return { status: 'none' };
    const env = JSON.parse(envBytes.toString('utf8')) as { from: string; to: string; messageIdHash?: string };
    const outcome = await processInbound(deps, { id: inboundId, envelope: { from: env.from, to: env.to }, ...(env.messageIdHash ? { messageIdHash: env.messageIdHash } : {}), raw, trustFrom });
    return { status: 'done', outcome: outcome.toLowerCase() };
  }
  if (options.dispatcher instanceof InlineInboundDispatcher) options.dispatcher.bind((id) => runStored(id));

  app.use(
    INBOUND_WEBHOOK_PATH,
    bodyLimit({
      // A little over the provider's 25 MiB: the exact check is against the signed size.
      maxSize: INBOUND_MAX_BYTES + 64 * 1024,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', 'An inbound email is at most 25 MiB');
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: INBOUND_WEBHOOK_PATH,
      tags: ['Email'],
      summary: 'Inbound mail for receipts@inbox.mtb3a.com, from the Cloudflare Email Worker (MUT-1073)',
      description:
        'Called by our Cloudflare Email Worker only. The body is the raw message (message/rfc822, at most 25 MiB). The `x-mtb3a-*` headers carry the envelope ' +
        '(timestamp, MAIL FROM, RCPT TO, size, the Message-ID\'s SHA-256) and its HMAC-SHA-256 with the shared secret; a wrong signature, a timestamp more than 5 minutes off ' +
        `or a body whose size differs from the signed one is 401 and nothing is stored. Failed signatures are limited to ${INBOUND_WEBHOOK_POLICY.ipPerMinute} a minute per address. ` +
        '202: stored and queued; who sent it and what it adds are decided later, and never answered here. Additive since 1.262.0-mut1073.',
      security: [],
      responses: {
        202: { description: 'Stored and queued', content: { 'application/json': { schema: InboundEmailAcceptedSchema } } },
        401: errorResponse('INVALID_WEBHOOK_SIGNATURE'),
        404: errorResponse('Receipts by email is off on this server'),
        413: errorResponse('PAYLOAD_TOO_LARGE'),
        429: errorResponse('Too many failed signatures from this address; `Retry-After` says when to try again'),
        503: errorResponse('Not configured (secret, storage or queue); the Worker answers the sending server with a temporary failure'),
      },
    }),
    async (c) => {
      if (!options.secret || !storage || !options.dispatcher) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Inbound mail is not configured on this server');
      const now = c.get('now')();
      const refuse = async (why: string) => {
        const ip = await options.ipLimiter.check(`inbound-email:${requestClientIp((name) => c.req.header(name), options)}`, now);
        logger.warn({ ...receivedLine('REFUSED', { reason: why }), requestId: c.get('requestId') }, 'receipt_email_received');
        if (!ip.allowed) {
          c.header('Retry-After', String(ip.retryAfterSeconds));
          throw new ApiError('RATE_LIMITED', 'Too many requests; try again in a minute', { retryAfterSeconds: ip.retryAfterSeconds });
        }
        throw new ApiError('INVALID_WEBHOOK_SIGNATURE', 'The inbound envelope signature does not verify');
      };
      const signed = envelopeFromHeaders((name) => c.req.header(name));
      if (!signed) return refuse('missing');
      // Signature, clock and declared size first: an unsigned caller never gets the body read.
      const early = checkEnvelope(options.secret, signed.envelope, signed.signature, now.getTime());
      if (early !== 'ok') return refuse(early);
      const raw = new Uint8Array(await c.req.arrayBuffer());
      const sized = checkEnvelope(options.secret, signed.envelope, signed.signature, now.getTime(), raw.byteLength);
      if (sized !== 'ok') return refuse(sized);

      const id = crypto.randomUUID();
      // Stored before the answer (spike §5): the parse runs in the task, so a crash loses nothing and the Worker's
      // request is short. The envelope rides beside it; the task deletes both when it ends.
      await storage.write(inboundQuarantineKey(id), raw, 'message/rfc822');
      await storage.write(inboundEnvelopeKey(id), Buffer.from(JSON.stringify({ from: signed.envelope.from, to: signed.envelope.to, messageIdHash: signed.envelope.messageIdHash })), 'application/json');
      await options.dispatcher.enqueue(id);
      return c.json({ accepted: true as const }, 202);
    },
  );

  app.use(INBOUND_JOB_PATH, oidcAuth(options.verifier));
  app.openapi(
    createRoute({
      method: 'post',
      path: INBOUND_JOB_PATH,
      tags: ['Email'],
      summary: 'File one stored inbound email (Cloud Tasks) (MUT-1073)',
      description:
        'Who sent it (DMARC and Cloudflare\'s verdict both pass; a verified address whose owner can still write to its profile; To or Cc names receipts@inbox.mtb3a.com under the sender\'s signature), ' +
        'then its PDF, JPEG and PNG attachments become To-review receipts under the month\'s cap; over the cap the email is held. Google OIDC only. Additive since 1.262.0-mut1073.',
      security: [{ googleOidc: [] }],
      request: { body: { required: true, content: { 'application/json': { schema: JobRequestSchema } } } },
      responses: {
        200: { description: 'An end state', content: { 'application/json': { schema: JobResultSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        503: { description: 'retry: worth retrying (storage or database); or JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: JobResultSchema.or(ErrorEnvelopeSchema) } } },
      },
    }),
    async (c) => {
      try {
        return c.json(await runStored(c.req.valid('json').inboundId), 200);
      } catch (err) {
        logger.error({ err, requestId: c.get('requestId'), code: 'inbound_job_failed' }, 'inbound email job failed; Cloud Tasks retries');
        return c.json({ status: 'retry' as const }, 503);
      }
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: INBOUND_MAINTENANCE_PATH,
      tags: ['Email'],
      summary: 'Receipts by email: daily upkeep (MUT-1073)',
      description:
        'Cloud Scheduler, daily (X-Job-Token). Files held emails oldest first while the payer has room (so they file on the 1st once the month turns), expires holds older than 31 days ' +
        '(their .eml deleted), retries emails stuck for 15 minutes, and drops rows with nothing added after 30 days. Additive since 1.262.0-mut1073.',
      security: [{ jobToken: [] }],
      responses: {
        200: { description: 'What it did', content: { 'application/json': { schema: MaintenanceResultSchema } } },
        401: errorResponse('JOB_UNAUTHORIZED'),
        503: errorResponse('JOBS_NOT_CONFIGURED, or the intake is not configured'),
      },
    }),
    async (c) => {
      const deps = pipelineDeps();
      if (!deps) throw new ApiError('JOBS_NOT_CONFIGURED', 'Inbound mail is not configured on this server');
      const summary = await inboundMaintenance(deps);
      logger.info({ event: 'receipt_email_maintenance', ...summary }, 'receipt email maintenance');
      return c.json(summary, 200);
    },
  );

  if (!options.production) {
    // Plain Hono (not in the OpenAPI): behind the admin token like every /admin route, never in production.
    app.post(DEV_INBOUND_PATH, async (c) => {
      if (!storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'No storage');
      const raw = new Uint8Array(await c.req.arrayBuffer());
      if (raw.byteLength === 0 || raw.byteLength > INBOUND_MAX_BYTES) throw new ApiError('VALIDATION_FAILED', 'Send the .eml as the body, at most 25 MiB');
      const id = crypto.randomUUID();
      await storage.write(inboundQuarantineKey(id), raw, 'message/rfc822');
      await storage.write(inboundEnvelopeKey(id), Buffer.from(JSON.stringify({ from: c.req.query('from') ?? '', to: RECEIPTS_ADDRESS })), 'application/json');
      return c.json({ id, ...(await runStored(id, true)) }, 200);
    });
  }

  return app;
}
