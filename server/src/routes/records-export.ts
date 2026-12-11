import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { RECORDS_EXPORT_ROLES, roleNotPermitted, type FirmRole } from '../auth/firm-roles.js';
import { lazyPostingOf, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { todayFor, validationError } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { ApiError } from '../errors.js';
import { pullStream } from '../http/pull-stream.js';
import type { Logger } from '../logger.js';
import { HOSTED_EXPORT_ORIGIN, recordsFileChunks, type ExportedConversation } from '../records-file/codec.js';
import { profileExportPages } from '../records-file/export.js';
import { CURRENT_STORE_SNAPSHOT_VERSION } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const ReceiptIdParamSchema = z.object({ receiptId: z.string().uuid().openapi({ param: { name: 'receiptId', in: 'path' } }) });
const RecordsFileSchema = z
  .object({
    kind: z.literal('mutaba3a-local-records'),
    formatVersion: z.number().int(),
    savedAt: z.string().datetime(),
    origin: z.literal(HOSTED_EXPORT_ORIGIN),
    maps: z.record(z.string(), z.unknown()),
    conversations: z
      .array(
        z.object({
          profileId: z.string().uuid(),
          accountantName: z.string().nullable(),
          messages: z.array(z.object({ from: z.enum(['client', 'accountant']), mine: z.boolean(), authorName: z.string().nullable(), body: z.string(), createdAt: z.string().datetime() })),
        }),
      )
      .optional()
      .openapi({ description: "MUT-1732: the profile's conversations with its accountants, for an owner while ACCOUNTANT_THREADS is on; absent otherwise. Beside `maps`: a restore ignores it. Since 1.382.0-mut1732." }),
  })
  .openapi('RecordsFile');

export interface RecordsExportOptions {
  /** Null in deployments without a bucket: the receipt route answers 503, like every receipt route. */
  storage: AttachmentStorage | null;
  /** MUT-56: false while ATTACHMENT_SCAN is off. */
  scanning?: boolean;
  logger: Pick<Logger, 'error' | 'info'>;
  /** MUT-1732: ACCOUNTANT_THREADS; on, an owner's file also carries the profile's conversations with its accountants. */
  threads?: boolean;
}

/**
 * MUT-325 (ADR-156): "Download my records", signed in. The profile's records
 * as the portal's local mode holds them — the same file its own Download
 * writes — streamed a page of rows at a time, and each receipt's bytes for the
 * portal to put beside it in the zip. Signed-in only, outside `PORTAL_ROUTES`:
 * local mode has its own Download and never serves these.
 */
export function recordsExportRoutes(store: LedgerStore, options: RecordsExportOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/records-export',
      tags: ['Your data'],
      summary: "The profile's records file",
      description:
        'Everything on the profile named by X-Mutaba3a-Profile, as the records file the signed-out portal restores (kind mutaba3a-local-records, origin hosted-export): every row as stored, the caller as the one person, without Malafat\'s connection or documents. Due items are posted first. Streamed; gzip when accepted. Receipt files come from GET /v1/records-export/receipts/{receiptId}. Audited as records.exported. On a firm, not for a SUBMITTER (MUT-305): 403 ROLE_NOT_PERMITTED { action: records-export }.',
      security: SESSION_ONLY,
      responses: { 200: { description: 'The records file', content: { 'application/json': { schema: RecordsFileSchema } } }, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const membership = await store.memberships.find(user.id, organization.id);
      if (!membership) throw new ApiError('NOT_FOUND', 'Profile not found');
      assertMayExport(sessionAuth(c).firmRole ?? null);
      const now = c.get('now')();
      // ADR-037 decision 8: the file holds what any read would show, so a device never posts the same item again.
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, todayFor(organization, now), now, posting.actor);
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'records.exported', entityType: 'organization', entityId: organization.id, metadata: { formatVersion: CURRENT_STORE_SNAPSHOT_VERSION }, requestId: c.get('requestId') });

      const talks = options.threads ? () => conversationsOf(store, organization.id, user.id) : undefined;
      const chunks = recordsFileChunks({ formatVersion: CURRENT_STORE_SNAPSHOT_VERSION, savedAt: now, origin: HOSTED_EXPORT_ORIGIN }, profileExportPages(store, { person: user, organization, membership }), talks);
      const requestId = c.get('requestId');
      // MUT-501: a cancelled download is quiet (info); only a real failure before any cancel logs an error.
      const body = pullStream(encoded(chunks), {
        onError: (error) => options.logger.error({ err: error, requestId }, 'records export failed mid-stream'),
        onCancel: () => options.logger.info({ requestId }, 'records export cancelled'),
      });
      return respond(c, body, { 'Content-Type': 'application/json; charset=utf-8' });
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/records-export/receipts/{receiptId}',
      tags: ['Your data'],
      summary: "A receipt's file, for the records file",
      description: "The bytes of a READY receipt that was scanned clean (MUT-56) on the profile, as a download (ADR-028: never rendered in place). 422 ATTACHMENT_NOT_READY with details.scanStatus for a READY receipt that is not CLEAN; 404 for anything else. The one route that passes bytes on: the portal can't fetch the bucket itself.",
      security: SESSION_ONLY,
      request: { params: ReceiptIdParamSchema },
      responses: { 200: { description: 'The file', content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
      const { organization, firmRole } = sessionAuth(c);
      assertMayExport(firmRole ?? null);
      const receipt = await store.recordsExport.findExportableReceipt(organization.id, c.req.valid('param').receiptId);
      // MUT-56: a receipt not scanned clean never leaves; the 422 names its state so the export can say "not checked yet" or "blocked", apart from a missing file.
      if (receipt && options.scanning !== false && receipt.scanStatus !== 'CLEAN') throw validationError('ATTACHMENT_NOT_READY', 'The file has not been checked', { scanStatus: receipt.scanStatus ?? 'PENDING' });
      const bytes = receipt ? await options.storage.read(receipt.storageKey, receipt.objectGeneration) : null;
      if (!bytes) throw new ApiError('NOT_FOUND', 'No such receipt');
      return respond(c, bytes, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff' }, false);
    },
  );

  return app;
}

/**
 * MUT-1732 (MUT-1711 AC13): the profile's accountant conversations, as an owner reads them (a member who is not an owner
 * gets none: conversations are the owners'). Notes never; only messages.
 */
async function conversationsOf(store: LedgerStore, organizationId: string, userId: string): Promise<ExportedConversation[]> {
  const owners = await store.memberships.listOwnersOf([organizationId]);
  if (!owners.some((o) => o.organizationId === organizationId && o.userId === userId)) return [];
  const threads = (await store.support.listForProfile({ organizationId, limit: 100, after: null })).filter((t) => t.kind === 'accountant');
  const out: ExportedConversation[] = [];
  for (const thread of [...threads].reverse()) {
    const messages = (await store.support.messages(thread.id, { includeNotes: false })).filter((m) => m.kind === 'message');
    const accountantName = messages.findLast((m) => m.authorKind === 'accountant')?.authorName ?? null;
    out.push({
      profileId: organizationId,
      accountantName,
      messages: messages.map((m) => ({ from: m.authorKind === 'accountant' ? 'accountant' : 'client', mine: m.authorUserId === userId, authorName: m.authorKind === 'accountant' ? m.authorName : null, body: m.body, createdAt: m.createdAt.toISOString() })),
    });
  }
  return out;
}

/** The file's text chunks as bytes, one page at a time; `return()` stops the pages behind it. */
function encoded(chunks: AsyncGenerator<string>): AsyncIterator<Uint8Array> {
  const encoder = new TextEncoder();
  return {
    async next() {
      const next = await chunks.next();
      return next.done ? { done: true, value: undefined } : { done: false, value: encoder.encode(next.value) };
    },
    async return() {
      await chunks.return(undefined);
      return { done: true, value: undefined };
    },
  };
}

/** Gzipped when the browser accepts it (a records file is repetitive JSON); receipts are already compressed. */
function respond(c: Context<AppEnv>, body: ReadableStream<Uint8Array>, headers: Record<string, string>, compress = true) {
  const gzip = compress && /\bgzip\b/.test(c.req.header('accept-encoding') ?? '');
  const out = gzip ? body.pipeThrough(new CompressionStream('gzip') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>) : body;
  for (const [name, value] of Object.entries({ ...headers, ...(gzip ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) })) c.header(name, value);
  return c.body(out, 200) as never;
}

/**
 * MUT-305 (R6, Jira comment 12253; Basel, 2026-11-29): on a profile where roles apply, the records file (which makes the
 * profile the device's own) is an OWNER's or a BOOKKEEPER's, never a SUBMITTER's. Elsewhere any member, as ADR-156.
 */
function assertMayExport(role: FirmRole | null): void {
  if (role && !RECORDS_EXPORT_ROLES.has(role)) throw roleNotPermitted(role, { action: 'records-export' });
}
