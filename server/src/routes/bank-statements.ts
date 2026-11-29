import { createHash, randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { MAX_ATTACHMENT_BYTES } from '../attachments/rules.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { STATEMENT_RETENTION_MS, statementStorageKey, type StatementReader } from '../bank-statements/job.js';
import { giftDetail, nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { ApiError } from '../errors.js';
import type { ReadJobVerifier } from '../receipts/reading/oidc.js';
import type { BankStatementReadRecord, LedgerStore, UsageStamp } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { hardCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { resetsOn, usageMonthOf } from '../usage/month.js';
import { requestUsage } from '../usage/request.js';
import { invoiceFileType } from './external-invoices.js';
import { PERSON } from './security.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-791 (epic MUT-790): a bank or card statement, read into its transactions.
 *
 *   POST   /v1/bank-statements/reads            the raw PDF or photo (at most 10 MB); 202 with the read, reading in the background
 *   GET    /v1/bank-statements/reads/{readId}   status, pages read so far, and once DONE the rows and the rows it couldn't read
 *   DELETE /v1/bank-statements/reads/{readId}   the read and its file, now (MUT-793's Confirm calls it too)
 *   POST   /jobs/v1/bank-statements/read        Cloud Tasks: read the next two pages; no body: the sweep (Scheduler)
 *
 * Nothing becomes an income or an expense here: MUT-792 suggests, MUT-793 confirms. Signed in only (hosted, outside
 * PORTAL_ROUTES: the signed-out portal has no OCR service). The same file sent again to the same profile is the same
 * read. One read counts as one scan on the plan's monthly scans (Basel, 2026-11-29). An unconfirmed read and its file
 * are deleted after 7 days. Statement text is never logged: errors carry fixed codes.
 */
export const STATEMENT_READ_JOB_PATH = '/jobs/v1/bank-statements/read';

export interface BankStatementRouteOptions {
  storage: AttachmentStorage | null;
  reader: StatementReader;
  /** Null: no audience or invoker is configured; the job route answers 503 JOBS_NOT_CONFIGURED. */
  verifier: ReadJobVerifier | null;
}

const MoneySchema = z.object({ amountMinor: z.string().regex(/^\d+$/), currency: z.enum(['ILS', 'USD', 'EUR', 'JOD']) });

const StatementTransactionSchema = z
  .object({
    page: z.number().int(),
    date: z.string().openapi({ format: 'date' }),
    description: z.string(),
    category: z.string().nullable(),
    amountMinor: z.string().regex(/^-?\d+$/).openapi({ description: 'Signed, in minor units of `currency`: negative is money out, positive money in.' }),
    currency: z.enum(['ILS', 'USD', 'EUR', 'JOD']),
    original: MoneySchema.nullable().openapi({ description: 'What was spent before it was charged: a purchase in another currency, or an instalment purchase’s full price.' }),
    installment: z.object({ number: z.number().int(), of: z.number().int() }).nullable(),
    balanceMinor: z.string().regex(/^-?\d+$/).nullable(),
    rowKey: z.string().openapi({ description: 'The same for the same row when the same statement is uploaded again (MUT-792 dedupes on it).' }),
  })
  .openapi('StatementTransaction');

const UnreadableRowSchema = z
  .object({
    page: z.number().int(),
    text: z.string().openapi({ description: 'The row as printed, for the person to type in.' }),
    reason: z.enum(['date_unreadable', 'amount_unreadable', 'currency_unknown', 'sign_unknown', 'low_confidence']),
  })
  .openapi('StatementUnreadableRow');

const StatementReadSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(['PENDING', 'DONE', 'FAILED']),
    failReason: z.string().nullable(),
    pagesTotal: z.number().int().nullable(),
    pagesDone: z.number().int(),
    expiresAt: z.string().datetime(),
    createdAt: z.string().datetime(),
    reading: z
      .object({
        kind: z.enum(['card', 'bank', 'unknown']),
        accountTail: z.string().nullable().openapi({ description: 'The last four digits of the card or account; never more.' }),
        statementDate: z.string().nullable(),
        currency: z.enum(['ILS', 'USD', 'EUR', 'JOD']).nullable(),
        transactions: z.array(StatementTransactionSchema),
        unreadable: z.array(UnreadableRowSchema),
        checks: z.array(z.object({ page: z.number().int(), printedMinor: z.string(), readMinor: z.string(), matches: z.boolean() })).openapi({
          description: 'Each section total the statement prints, against the rows read in it. A mismatch means a row was missed or misread.',
        }),
      })
      .nullable(),
  })
  .openapi('StatementRead');

const ReadIdParamSchema = z.object({ readId: z.string().uuid() });
const ReadJobRequestSchema = z.object({ readId: z.string().uuid() }).openapi('StatementReadJobRequest');
const ReadJobResultSchema = z
  .object({
    status: z.enum(['window', 'done', 'failed', 'busy', 'none', 'retry', 'swept']),
    enqueued: z.number().int().optional(),
    failed: z.number().int().optional(),
    expired: z.number().int().optional(),
    enqueueErrors: z.number().int().optional(),
  })
  .openapi('StatementReadJobResult');

const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const errorOf = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const binary = { schema: z.string().openapi({ format: 'binary' }) };
const FILE_BODY = { required: true as const, content: { 'application/pdf': binary, 'image/jpeg': binary, 'image/png': binary } };

export function serializeStatementRead(r: BankStatementReadRecord) {
  return {
    id: r.id,
    status: r.status,
    failReason: r.failReason,
    pagesTotal: r.pagesTotal,
    pagesDone: r.pagesDone,
    expiresAt: r.expiresAt.toISOString(),
    createdAt: r.createdAt.toISOString(),
    reading: r.status === 'DONE' ? r.result : null,
  };
}

function scanLimit(stamp: UsageStamp, now: Date, canUpgrade: boolean, used: number, cap: number): ApiError {
  return planLimitError({ limit: 'scans', plan: stamp.plan, nextPlan: nextPlanFor(stamp.plan), canUpgrade, used, cap, resetsOn: resetsOn(usageMonthOf(now)), ...giftDetail(stamp) });
}

function oidcAuth(verifier: ReadJobVerifier | null): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (!verifier) throw new ApiError('JOBS_NOT_CONFIGURED', 'The statement read job is not configured on this server');
    if (!(await verifier.verify(c.req.header('authorization')))) throw new ApiError('JOB_UNAUTHORIZED', 'Missing or invalid Google OIDC token');
    await next();
  };
}

export function bankStatementRoutes(store: LedgerStore, options: BankStatementRouteOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const storage = (): AttachmentStorage => {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment');
    return options.storage;
  };

  app.use(
    '/v1/bank-statements/reads',
    bodyLimit({
      maxSize: MAX_ATTACHMENT_BYTES,
      onError: (c) => {
        const err = new ApiError('PAYLOAD_TOO_LARGE', `A statement file is at most ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`);
        return c.json(err.toEnvelope(c.get('requestId')), err.status);
      },
    }),
  );
  app.use(STATEMENT_READ_JOB_PATH, oidcAuth(options.verifier));

  function audit(c: Context<AppEnv>, action: string, readId: string) {
    const { organization, user } = sessionAuth(c);
    // Ids and counts only: nothing the statement says.
    return store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'bank_statement_read', entityId: readId, requestId: c.get('requestId') });
  }

  /** One scan on the payer's monthly meter, refused at a hard cap (Starter's). Checked before the file is stored. */
  async function assertScanRoom(c: Context<AppEnv>, stamp: UsageStamp, now: Date): Promise<number | null> {
    const cap = hardCapOf(stamp.plan, 'SCANS', stamp.caps, stamp.limits);
    if (cap === null) return null;
    const used = (await store.usage.countersFor(stamp.subjectKey, [usageMonthOf(now)])).find((x) => x.meter === 'SCANS')?.count ?? 0;
    if (used >= cap) throw scanLimit(stamp, now, c.get('planCheckout') ?? false, used, cap);
    return cap;
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/bank-statements/reads',
      tags: ['Bank statements'],
      summary: 'Upload a bank or card statement to be read into its transactions (MUT-791)',
      description:
        'The raw PDF or photo (at most 10 MB, at most 20 pages). Answers 202 with the read; poll GET …/reads/{readId} until DONE or FAILED. ' +
        'The same file sent again to the same profile answers 200 with the read already there. One read counts as one scan (409 PLAN_LIMIT at the plan’s cap). ' +
        'Nothing is saved as an income or an expense. The read and its file are deleted after 7 days.',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: FILE_BODY },
      responses: {
        200: json('The same file was already being read, or read', StatementReadSchema),
        202: json('Reading', StatementReadSchema),
        409: errorOf('PLAN_LIMIT'),
        413: errorOf('PAYLOAD_TOO_LARGE'),
        503: errorOf('ATTACHMENTS_NOT_CONFIGURED'),
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const files = storage();
      const now = c.get('now')();
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (bytes.length > MAX_ATTACHMENT_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 'The file is too large');
      const mimeType = invoiceFileType(bytes);
      if (!mimeType) throw new ApiError('VALIDATION_FAILED', 'A statement is a PDF, a JPEG or a PNG', { field: 'body', reason: 'STATEMENT_FILE_TYPE' });
      const fileSha256 = createHash('sha256').update(bytes).digest('hex');
      const stamp = await requestUsage(store, c, organization)();
      const cap = await assertScanRoom(c, stamp, now);

      const id = randomUUID();
      const key = statementStorageKey(organization.id, id);
      await files.write(key, bytes, mimeType);
      const created = await store.bankStatementReads
        .create({ id, organizationId: organization.id, uploadedByUserId: user.id, storageKey: key, fileSha256, mimeType, sizeBytes: bytes.length, expiresAt: new Date(now.getTime() + STATEMENT_RETENTION_MS), at: now })
        .catch(async (error: unknown) => {
          await files.remove(key).catch(() => undefined);
          throw error;
        });
      if (created.kind === 'exists') {
        // The same statement again: its read, not a second one (and not a second scan).
        await files.remove(key);
        return c.json(serializeStatementRead(created.record), 200);
      }
      const metered = await store.usage.record(usageEvent(stamp, { kind: 'SCAN', detail: 'STATEMENT', entityKey: `statement:${id}`, organizationId: organization.id }, now), cap);
      if (metered.kind === 'cap_reached') {
        // Another upload took the last scan meanwhile: this one is undone.
        await store.bankStatementReads.remove(organization.id, id);
        await files.remove(key).catch(() => undefined);
        throw scanLimit(stamp, now, c.get('planCheckout') ?? false, metered.used, metered.cap);
      }
      await audit(c, 'bank_statement.uploaded', id);
      await options.reader.requested(created.record);
      return c.json(serializeStatementRead(created.record), 202);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/bank-statements/reads/{readId}',
      tags: ['Bank statements'],
      summary: 'A statement read: its progress, and once DONE its rows (MUT-791)',
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: ReadIdParamSchema },
      responses: { 200: json('The read', StatementReadSchema), ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const read = await store.bankStatementReads.get(organization.id, c.req.valid('param').readId);
      if (!read) throw new ApiError('NOT_FOUND', 'No such statement read');
      return c.json(serializeStatementRead(read), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/bank-statements/reads/{readId}',
      tags: ['Bank statements'],
      summary: 'Delete a statement read and its file now (MUT-791)',
      security: PERSON,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ReadIdParamSchema },
      responses: { 204: { description: 'Deleted' }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const readId = c.req.valid('param').readId;
      const removed = await store.bankStatementReads.remove(organization.id, readId);
      if (!removed) throw new ApiError('NOT_FOUND', 'No such statement read');
      if (removed.storageKey) await storage().remove(removed.storageKey);
      await audit(c, 'bank_statement.deleted', readId);
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: STATEMENT_READ_JOB_PATH,
      tags: ['Bank statements'],
      summary: 'Read the next pages of a statement (Cloud Tasks), or sweep (Cloud Scheduler) (MUT-791)',
      description:
        'With `{readId}`: claim the read for 90 s and read its next two pages; the last window ends it DONE. ' +
        'With no body: ask again for reads whose claim lapsed, give up on those past 3 tries or 30 minutes on one window, and delete expired reads with their files. ' +
        'Google OIDC only.',
      security: [{ googleOidc: [] }],
      request: { body: { required: false, content: { 'application/json': { schema: ReadJobRequestSchema } } } },
      responses: {
        200: json('An end state, a window read, or the sweep ran', ReadJobResultSchema),
        401: errorOf('JOB_UNAUTHORIZED'),
        422: errorOf('VALIDATION_FAILED'),
        503: { description: 'retry: the OCR service timed out or is unavailable; or JOBS_NOT_CONFIGURED', content: { 'application/json': { schema: ReadJobResultSchema.or(ErrorEnvelopeSchema) } } },
      },
    }),
    async (c) => {
      const raw = (await c.req.text()).trim();
      if (raw === '') return c.json({ status: 'swept' as const, ...(await options.reader.sweep()) }, 200);
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        throw new ApiError('VALIDATION_FAILED', 'The body must be {"readId": "<uuid>"} or empty');
      }
      const body = ReadJobRequestSchema.safeParse(parsed);
      if (!body.success) throw new ApiError('VALIDATION_FAILED', 'The body must be {"readId": "<uuid>"} or empty');
      const status = await options.reader.readOne(body.data.readId);
      return status === 'retry' ? c.json({ status }, 503) : c.json({ status }, 200);
    },
  );

  return app;
}
