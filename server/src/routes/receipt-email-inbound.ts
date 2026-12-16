import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { AppEnv } from '../auth/middleware.js';
import { requestClientIp } from '../auth/sessions.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { checkEnvelope, envelopeFromHeaders, INBOUND_MAX_BYTES } from '../email/inbound/envelope.js';
import { inboundEnvelopeKey, inboundQuarantineKey, receivedLine } from '../email/inbound/outcomes.js';
import { copiesRecipient, copyReceivedLine, processInvoiceCopy, type InvoiceCopiesDeps } from '../email/inbound/invoice-copies.js';
import { inboundMaintenance, processInbound, readAll, type InboundPipelineDeps } from '../email/inbound/pipeline.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { RateLimiter } from '../rate-limit.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import { RECEIPTS_ADDRESS } from '../receipt-email/senders.js';
import { copiesLocalPartOf } from '../income-invoices/copies-address.js';
import { processSupportMail, supportAddressTakesMail, type SupportInboundDeps } from '../support/inbound.js';
import { supportRecipientOf } from '../support/inbound-address.js';
import { ErrorEnvelopeSchema, InboundEmailAcceptedSchema } from '../schemas.js';

/**
 * MUT-1073 (epic MUT-1067, ADR-390): where receipts@mtb3a.cloud's mail comes in.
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
 * Every route answers 404 while both EMAIL_RECEIPTS and INVOICE_COPIES are off (app.ts's dark-launch table). Logs carry
 * codes and counts only.
 *
 * MUT-1297 (ADR-458 decisions 2, 5): the same door takes mail for the profiles' copies addresses (`inv-…@mtb3a.cloud`).
 * The webhook refuses a copies address that is unknown, off or replaced (410 ADDRESS_NOT_ACCEPTING, nothing stored; the
 * Worker turns it into SMTP 550); the job sends copies mail to `processInvoiceCopy` and everything else to
 * `processInbound`, unchanged.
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
  /** MUT-1297: invoice copies' intake, except storage. Null: every copies address is refused (410). */
  copies?: Omit<InvoiceCopiesDeps, 'storage'> | null;
  /** MUT-1242 (ADR-477): the support desk's mail (`support@`, `reply+<token>@`). Null: both addresses are refused (410). */
  support?: SupportInboundDeps | null;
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
  const copiesDeps = (): InvoiceCopiesDeps | null => (options.copies && storage ? { ...options.copies, storage } : null);
  /** MUT-1297: whether the RCPT TO is a copies address, and whether it takes mail (the webhook's and dev-inbound's check). */
  const recipientOf = async (to: string): Promise<'not_copies' | 'accept' | 'refuse'> => {
    // MUT-1242: the desk's addresses take mail only while SUPPORT_DESK_ENABLED.
    const desk = supportAddressTakesMail(to, options.support?.enabled ?? false);
    if (desk !== 'not_support') return desk;
    if (!copiesLocalPartOf(to)) return 'not_copies';
    return options.copies ? copiesRecipient(options.copies.store, options.copies.on, to, options.copies.forAll) : 'refuse';
  };
  const notAccepting = () => {
    logger.info(copyReceivedLine('ADDRESS_OFF', { reason: 'webhook' }), 'invoice_copy_received');
    return new ApiError('ADDRESS_NOT_ACCEPTING', 'This address does not accept mail');
  };

  /** The job's function, shared by the Cloud Task route, the inline dispatcher and dev-inbound. */
  async function runStored(inboundId: string, trustFrom = false): Promise<{ status: 'done' | 'none' | 'off'; outcome?: string }> {
    if (!storage) return { status: 'off' };
    const envBytes = await readAll(await storage.read(inboundEnvelopeKey(inboundId)));
    const env = envBytes ? (JSON.parse(envBytes.toString('utf8')) as { from: string; to: string; messageIdHash?: string }) : null;
    // MUT-1242: the desk's addresses go to the desk, never to the receipts or copies code.
    if (env && supportRecipientOf(env.to)) {
      const raw = await readAll(await storage.read(inboundQuarantineKey(inboundId)));
      if (!raw) return { status: 'none' };
      const support = options.support;
      const outcome = support ? await processSupportMail(support, { envelope: { from: env.from, to: env.to }, ...(env.messageIdHash ? { messageIdHash: env.messageIdHash } : {}), raw, trustFrom }) : 'OFF';
      await storage.remove(inboundQuarantineKey(inboundId)).catch(() => undefined);
      await storage.remove(inboundEnvelopeKey(inboundId)).catch(() => undefined);
      return { status: 'done', outcome: outcome.toLowerCase() };
    }
    // MUT-1297: RCPT TO routes the mail; receipts@ mail never reaches the copies code, and the reverse.
    const copies = env && copiesLocalPartOf(env.to) ? copiesDeps() : null;
    const deps = copies ?? pipelineDeps();
    if (!deps) return { status: 'off' };
    const raw = await readAll(await storage.read(inboundQuarantineKey(inboundId)));
    if (!raw || !env) return { status: 'none' };
    const task = { id: inboundId, envelope: { from: env.from, to: env.to }, ...(env.messageIdHash ? { messageIdHash: env.messageIdHash } : {}), raw, trustFrom };
    if (copies) {
      const outcome = await processInvoiceCopy(copies, task);
      await storage.remove(inboundEnvelopeKey(inboundId)).catch(() => undefined);
      return { status: 'done', outcome: outcome.toLowerCase() };
    }
    if (copiesLocalPartOf(env.to)) {
      // Copies off on this server (the webhook refused such mail; this one was stored before): dropped, counted.
      await storage.remove(inboundQuarantineKey(inboundId)).catch(() => undefined);
      await storage.remove(inboundEnvelopeKey(inboundId)).catch(() => undefined);
      logger.info(copyReceivedLine('ADDRESS_OFF', { reason: 'off' }), 'invoice_copy_received');
      return { status: 'done', outcome: 'address_off' };
    }
    const outcome = await processInbound(pipelineDeps()!, task);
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
      summary: 'Inbound mail for receipts@mtb3a.cloud, from the Cloudflare Email Worker (MUT-1073)',
      description:
        'Called by our Cloudflare Email Worker only. The body is the raw message (message/rfc822, at most 25 MiB). The `x-mtb3a-*` headers carry the envelope ' +
        '(timestamp, MAIL FROM, RCPT TO, size, the Message-ID\'s SHA-256) and its HMAC-SHA-256 with the shared secret; a wrong signature, a timestamp more than 5 minutes off ' +
        `or a body whose size differs from the signed one is 401 and nothing is stored. Failed signatures are limited to ${INBOUND_WEBHOOK_POLICY.ipPerMinute} a minute per address. ` +
        '202: stored and queued; who sent it and what it adds are decided later, and never answered here. Additive since 1.262.0-mut1073. ' +
        'MUT-1297: mail to a profile\'s copies address (`inv-…@mtb3a.cloud`) that is unknown, off or replaced is 410 ADDRESS_NOT_ACCEPTING and nothing is stored (the Worker refuses it at SMTP). Additive since 1.317.0-mut1297. ' +
        'MUT-1242: the same for `support@` and `reply+<token>@mtb3a.cloud` while the support desk is off. Additive since 1.330.0-mut1242.',
      security: [],
      responses: {
        202: { description: 'Stored and queued', content: { 'application/json': { schema: InboundEmailAcceptedSchema } } },
        401: errorResponse('INVALID_WEBHOOK_SIGNATURE'),
        404: errorResponse('Receipts by email is off on this server'),
        410: errorResponse('ADDRESS_NOT_ACCEPTING: a copies address that does not take mail (MUT-1297)'),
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
      // MUT-1297 (decision 5): a copies address that doesn't take mail is refused here, nothing stored.
      if ((await recipientOf(signed.envelope.to)) === 'refuse') throw notAccepting();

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
        'Who sent it (DMARC and Cloudflare\'s verdict both pass; a verified address whose owner can still write to its profile; To or Cc names receipts@mtb3a.cloud under the sender\'s signature), ' +
        'then its PDF, JPEG and PNG attachments become To-review receipts under the month\'s cap; over the cap the email is held. Google OIDC only. Additive since 1.262.0-mut1073. ' +
        'MUT-1297: mail to a copies address becomes To-review items of that profile\'s invoice inbox instead (`outcome` gains the copies codes). ' +
        'MUT-1242: mail to `support@` or `reply+<token>@` joins or opens a support thread instead (`outcome` gains the desk codes). Additive since 1.330.0-mut1242.',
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
      // MUT-1297: `?to=` a copies address runs the webhook's address check first, then the copies job.
      const to = c.req.query('to') ?? RECEIPTS_ADDRESS;
      if ((await recipientOf(to)) === 'refuse') throw notAccepting();
      const id = crypto.randomUUID();
      await storage.write(inboundQuarantineKey(id), raw, 'message/rfc822');
      await storage.write(inboundEnvelopeKey(id), Buffer.from(JSON.stringify({ from: c.req.query('from') ?? '', to })), 'application/json');
      return c.json({ id, ...(await runStored(id, true)) }, 200);
    });
  }

  return app;
}
