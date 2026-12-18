import { randomUUID } from 'node:crypto';
import { featureOn, requireFeature } from '../feature-grants.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { MalwareScanner } from '../attachments/scan/scanner-client.js';
import type { AttachmentStorage } from '../attachments/storage.js';
import { requireFirmRecordsWriter, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { validationError } from '../agreements/compose.js';
import { sweepContactImports } from '../contact-import/sweep.js';
import { commitRows, classifyRows, type PlanDeps } from '../contact-import/plan.js';
import { suggestColumns } from '../contact-import/headers.js';
import { ImportFileError, readTable, type Table } from '../contact-import/table.js';
import { COMMITTED_TTL_MS, fieldsOf, MAX_IMPORT_BYTES, UPLOADED_TTL_MS, type ContactImportRecord, type Decision, type ImportKind, type ImportMapping, type ImportResult } from '../contact-import/types.js';
import { ApiError } from '../errors.js';
import { issuerPackOf } from '../issuing/issuer-pack.js';
import type { Logger } from '../logger.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ContactImportCommitRequestSchema, ContactImportCreatedSchema, ContactImportPreviewRequestSchema, ContactImportPreviewSchema, ContactImportResultSchema, ContactImportUploadSchema } from '../schemas.js';
import { PERSON } from './security.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-2009 (epic MUT-2005, ADR-671): import customers or suppliers from a CSV or Excel file. Upload (scan, store, read the
 * columns), preview (what each row would do; nothing written), commit (what the person confirmed, per row, once). Signed-in
 * only: the file is scanned by the server, so signed-out people keep Your data > Download and Restore. CONTACT_IMPORT off: 404.
 *
 * The file and its row go 24 hours after a commit or 7 days after the upload (`contactImportSweepRoutes`). No row, name,
 * number or address reaches a log, an audit row, Sentry or PostHog: only counts and fixed codes.
 */
export interface NotAdded {
  header: string[];
  rows: { rowIndex: number; result: 'skipped' | 'refused'; reason?: string; cells: string[] }[];
}

/** The rows a commit did not add (skipped or refused) with the cells they had in the file, and the file's header. */
export function notAddedFrom(table: Table, result: ImportResult): { notAdded?: NotAdded } {
  const rows = result.rows.flatMap((r) => {
    if (r.result !== 'skipped' && r.result !== 'refused') return [];
    const cells = table.rows[r.rowIndex - 1];
    return cells ? [{ rowIndex: r.rowIndex, result: r.result, ...(r.reason ? { reason: r.reason } : {}), cells }] : [];
  });
  return rows.length > 0 ? { notAdded: { header: table.header, rows } } : {};
}

export const CONTACT_IMPORT_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/contact-imports', 'POST /v1/contact-imports/:importId/preview', 'POST /v1/contact-imports/:importId/commit']);

const ImportIdParamSchema = z.object({ importId: z.string().uuid().openapi({ param: { name: 'importId', in: 'path' } }) });
const SCAN_TIMEOUT_MS = 30_000;
const COMMIT_STALE_MS = 10 * 60_000;
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
/** The multipart envelope on top of the file: boundaries and the two small fields. */
const MULTIPART_SLACK = 64 * 1024;

const storageKeyOf = (organizationId: string, id: string): string => `org/${organizationId}/contact-imports/${id}`;

/** A count as the analytics contract's bucket. */
export function bucketOf(n: number): 'none' | 'up_to_10' | 'up_to_50' | 'up_to_200' | 'up_to_1000' | 'up_to_2000' {
  if (n <= 0) return 'none';
  if (n <= 10) return 'up_to_10';
  if (n <= 50) return 'up_to_50';
  if (n <= 200) return 'up_to_200';
  if (n <= 1000) return 'up_to_1000';
  return 'up_to_2000';
}

export function contactImportRoutes(store: LedgerStore, options: { storage: AttachmentStorage | null; scanner: MalwareScanner | null; logger: Logger }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // Epic MUT-2005: off for the person (CONTACT_IMPORT and no grant), every route answers 404 before its body is read.
  app.use('/v1/contact-imports', requireFeature(store, 'contact_import'));
  app.use('/v1/contact-imports/*', requireFeature(store, 'contact_import'));
  const assertOn = async (c: Context<AppEnv>) => {
    if (!(await featureOn(c, store, 'contact_import'))) throw new ApiError('NOT_FOUND', 'Not found');
  };
  const storage = (): AttachmentStorage => {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment');
    return options.storage;
  };

  /** Customers need the customers write; suppliers (the profile's vendors) the expenses write. */
  async function assertMayWrite(c: Context<AppEnv>, kind: ImportKind): Promise<void> {
    if (kind === 'suppliers') await requireScope('expenses:write')(c, async () => undefined);
  }

  async function mustGet(c: Context<AppEnv>, id: string): Promise<ContactImportRecord> {
    const { organization } = sessionAuth(c);
    const record = await store.contactImports.get(organization.id, id);
    if (!record || record.expiresAt <= c.get('now')()) throw new ApiError('NOT_FOUND', 'No such import');
    return record;
  }

  /** MUT-2222 gap: the file's own cells of the rows not added, read from the file still kept; never stored, never logged. Absent once the file is gone. */
  async function notAddedOf(record: ContactImportRecord, result: ImportResult): Promise<{ notAdded?: NotAdded }> {
    try {
      return notAddedFrom(await tableOf(record), result);
    } catch {
      return {};
    }
  }

  async function tableOf(record: ContactImportRecord): Promise<Table> {
    if (!record.storageKey) throw new ApiError('NOT_FOUND', 'No such import');
    const body = await storage().read(record.storageKey);
    if (!body) throw new ApiError('NOT_FOUND', 'No such import');
    try {
      return await readTable(new Uint8Array(await new Response(body).arrayBuffer()));
    } catch (err) {
      throw fileError(err);
    }
  }

  function fileError(err: unknown): ApiError {
    if (err instanceof ImportFileError) return validationError(err.reason, err.reason === 'TOO_MANY_ROWS' ? 'A file has at most 2,000 rows' : err.reason === 'FILE_EMPTY' ? 'The file has no rows' : 'The file could not be read', { field: 'file' });
    return validationError('FILE_UNREADABLE', 'The file could not be read', { field: 'file' });
  }

  async function planDeps(c: Context<AppEnv>, kind: ImportKind): Promise<PlanDeps> {
    const { organization } = sessionAuth(c);
    const pack = await issuerPackOf(store, organization.id);
    return { store, organizationId: organization.id, kind, normalizeTaxId: (raw) => pack.taxId.normalize(raw), homeCountry: pack.country };
  }

  function checkedMapping(kind: ImportKind, mapping: Partial<Record<string, number>>, width: number): ImportMapping {
    const allowed = new Set<string>(fieldsOf(kind));
    const out: ImportMapping = {};
    for (const [field, index] of Object.entries(mapping)) {
      if (index === undefined) continue;
      if (!allowed.has(field)) throw validationError('MAPPING_FIELD_INVALID', `${field} is not a field of ${kind}`, { field: 'mapping' });
      if (index >= width) throw validationError('MAPPING_COLUMN_INVALID', 'A column is not in the file', { field: 'mapping' });
      (out as Record<string, number>)[field] = index;
    }
    if (out.name === undefined) throw validationError('MAPPING_NAME_REQUIRED', 'Match a column to name', { field: 'mapping' });
    return out;
  }

  app.use('/v1/contact-imports', bodyLimit({ maxSize: MAX_IMPORT_BYTES + MULTIPART_SLACK, onError: (c) => c.json(new ApiError('PAYLOAD_TOO_LARGE', 'A file is at most 5 MB').toEnvelope(c.get('requestId')), 413) }));

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/contact-imports',
      tags: ['Contact imports'],
      summary: 'Upload a CSV or Excel file of customers or suppliers',
      description: `The file is scanned (INFECTED or a scanner outage: 422 FILE_REJECTED, 503 SCAN_UNAVAILABLE) and stored; only a clean one is read. CSV: UTF-8 with or without a BOM, UTF-16, Windows-1255 or 1256; comma, semicolon or tab. XLSX: the first sheet, or \`sheet\`. Up to 5 MB (413) and 2,000 rows (422 TOO_MANY_ROWS). Answers the columns with the suggested matching. The file is deleted 7 days after the upload. ${'Since 1.477.0-mut2005, contract 2.204.0; 404 while CONTACT_IMPORT is off.'}`,
      security: PERSON,
      middleware: [requireScope('customers:write'), requireFirmRecordsWriter('customers')] as const,
      request: { body: { required: true, content: { 'multipart/form-data': { schema: ContactImportUploadSchema } } } },
      responses: { 201: json('Read', ContactImportCreatedSchema), ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      await assertOn(c);
      const { organization, user } = sessionAuth(c);
      const form = await c.req.parseBody();
      const kindRaw = form['kind'];
      if (kindRaw !== 'customers' && kindRaw !== 'suppliers') throw validationError('KIND_INVALID', 'kind is customers or suppliers', { field: 'kind' });
      const kind: ImportKind = kindRaw;
      await assertMayWrite(c, kind);
      const file = form['file'];
      if (!(file instanceof File)) throw validationError('FILE_REQUIRED', 'Send the file as `file`', { field: 'file' });
      if (file.size > MAX_IMPORT_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 'A file is at most 5 MB');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const sheet = typeof form['sheet'] === 'string' && form['sheet'] !== '' ? form['sheet'] : undefined;

      // Scanned before it is stored or read; with no scanner (dev) nothing is scanned, as everywhere else.
      if (options.scanner) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), SCAN_TIMEOUT_MS);
        try {
          const verdict = await options.scanner.scan(new Blob([bytes]).stream() as ReadableStream<Uint8Array>, controller.signal);
          if (verdict.verdict !== 'CLEAN') throw validationError('FILE_REJECTED', 'The file was rejected', { field: 'file' });
        } catch (err) {
          if (err instanceof ApiError) throw err;
          throw new ApiError('SCAN_UNAVAILABLE', 'The file could not be checked now; try again');
        } finally {
          clearTimeout(timer);
        }
      }

      let table: Table;
      try {
        table = await readTable(bytes, sheet);
      } catch (err) {
        throw fileError(err);
      }
      const now = c.get('now')();
      const id = randomUUID();
      const key = storageKeyOf(organization.id, id);
      await storage().write(key, bytes, table.format === 'XLSX' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv');
      try {
        await store.contactImports.create({ id, organizationId: organization.id, createdByUserId: user.id, kind, format: table.format, storageKey: key, sizeBytes: bytes.length, rowCount: table.rows.length, expiresAt: new Date(now.getTime() + UPLOADED_TTL_MS), createdAt: now }, now);
      } catch (err) {
        await storage().remove(key).catch(() => undefined);
        throw err;
      }
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'contact_import.uploaded', entityType: 'contact_import', entityId: id, metadata: { kind, format: table.format, rows: table.rows.length }, requestId: c.get('requestId') });
      // docs/analytics/events.json `serverEvents.contacts_import_started` (contract 2.204.0): counts and kinds only.
      c.get('serverEvents').info({ event: 'contacts_import_started', kind, format: table.format.toLowerCase(), rows_bucket: bucketOf(table.rows.length) }, 'contacts_import_started');
      return c.json({ importId: id, rowCount: table.rows.length, columns: suggestColumns(table.header, table.rows, kind) }, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/contact-imports/{importId}/preview',
      tags: ['Contact imports'],
      summary: 'What each row would do, with the column matching chosen; nothing is written',
      description: 'Per row: `create`, `duplicate` (the record and why: the same tax or registration number, or the same normalised name), `duplicate_in_file` or `invalid` (the field and a fixed reason). 422 MAPPING_NAME_REQUIRED, MAPPING_FIELD_INVALID, MAPPING_COLUMN_INVALID. Since 1.477.0-mut2005, contract 2.204.0; 404 while CONTACT_IMPORT is off.',
      security: PERSON,
      middleware: [requireScope('customers:write'), requireFirmRecordsWriter('customers')] as const,
      request: { params: ImportIdParamSchema, body: { required: true, content: { 'application/json': { schema: ContactImportPreviewRequestSchema } } } },
      responses: { 200: json('The preview', ContactImportPreviewSchema), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      await assertOn(c);
      const { organization } = sessionAuth(c);
      const record = await mustGet(c, c.req.valid('param').importId);
      await assertMayWrite(c, record.kind);
      const table = await tableOf(record);
      const mapping = checkedMapping(record.kind, c.req.valid('json').mapping, table.header.length);
      const rows = (await classifyRows(await planDeps(c, record.kind), table.rows, mapping)).map((r) => r.preview);
      await store.contactImports.markPreviewed(organization.id, record.id, c.get('now')());
      const counts = { create: 0, duplicate: 0, duplicate_in_file: 0, invalid: 0 };
      for (const r of rows) counts[r.outcome] += 1;
      return c.json({ rows, counts }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/contact-imports/{importId}/commit',
      tags: ['Contact imports'],
      summary: 'Write what the person confirmed',
      description: 'Rows are written 200 at a time. A duplicate is never created without `create` in `decisions` (by rowIndex); `skip` leaves a row out; `merge_empty_fields` fills a customer\'s empty fields from the file. Once per import: a second commit answers the first result. 409 IMPORT_IN_PROGRESS while another commit of it runs. Since 1.477.0-mut2005, contract 2.204.0; 404 while CONTACT_IMPORT is off.',
      security: PERSON,
      middleware: [requireScope('customers:write'), requireFirmRecordsWriter('customers')] as const,
      request: { params: ImportIdParamSchema, body: { required: true, content: { 'application/json': { schema: ContactImportCommitRequestSchema } } } },
      responses: { 200: json('The result', ContactImportResultSchema), ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      await assertOn(c);
      const { organization, user } = sessionAuth(c);
      const record = await mustGet(c, c.req.valid('param').importId);
      await assertMayWrite(c, record.kind);
      if (record.status === 'COMMITTED' && record.result) return c.json({ importId: record.id, ...record.result, ...(await notAddedOf(record, record.result)) }, 200);
      const table = await tableOf(record);
      const body = c.req.valid('json');
      const mapping = checkedMapping(record.kind, body.mapping, table.header.length);
      const now = c.get('now')();
      const claimed = await store.contactImports.claimCommit(organization.id, record.id, mapping, now, COMMIT_STALE_MS);
      if (!claimed) {
        const again = await store.contactImports.get(organization.id, record.id);
        if (again?.status === 'COMMITTED' && again.result) return c.json({ importId: again.id, ...again.result, ...(await notAddedOf(again, again.result)) }, 200);
        throw new ApiError('CONFLICT', 'This import is being written', { reason: 'IMPORT_IN_PROGRESS' });
      }
      const result: ImportResult = await commitRows(await planDeps(c, record.kind), table.rows, mapping, (body.decisions ?? {}) as Record<string, Decision>, now);
      await store.contactImports.finishCommit(organization.id, record.id, result, c.get('now')(), COMMITTED_TTL_MS);
      const duplicates = result.rows.filter((r) => r.reason === 'DUPLICATE' || r.reason === 'DUPLICATE_IN_FILE').length;
      await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'contact_import.committed', entityType: 'contact_import', entityId: record.id, metadata: { kind: record.kind, ...result.counts }, requestId: c.get('requestId') });
      // docs/analytics/events.json `serverEvents.contacts_import_finished` (contract 2.204.0): counts in buckets only.
      c.get('serverEvents').info({ event: 'contacts_import_finished', kind: record.kind, created_bucket: bucketOf(result.counts.created), skipped_bucket: bucketOf(result.counts.skipped), refused_bucket: bucketOf(result.counts.refused), duplicates_bucket: bucketOf(duplicates) }, 'contacts_import_finished');
      return c.json({ importId: record.id, ...result, ...notAddedFrom(table, result) }, 200);
    },
  );

  return app;
}

export const CONTACT_IMPORT_SWEEP_JOB_PATH = '/jobs/v1/contact-imports/sweep';

const SweepSummarySchema = z.object({ removed: z.number().int(), failed: z.number().int() }).openapi('ContactImportSweepSummary');

/** MUT-2009 (AC 6): Cloud Scheduler, daily, with the job token. Counts only. CONTACT_IMPORT off: 404 (after the job token). */
export function contactImportSweepRoutes(options: { store: LedgerStore; storage: AttachmentStorage | null; logger: Logger; enabled: boolean }): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  app.openapi(
    createRoute({
      method: 'post',
      path: CONTACT_IMPORT_SWEEP_JOB_PATH,
      tags: ['Contact imports'],
      summary: 'Delete the files and rows of expired imports (Cloud Scheduler, daily)',
      description: 'MUT-2009. An import is kept 24 hours after its commit, or 7 days after its upload. Safe to repeat. Counts only. Since 1.477.0-mut2005.',
      security: [{ jobToken: [] }],
      responses: { 200: json('The run’s counts', SweepSummarySchema), 404: json('CONTACT_IMPORT is off', z.object({}).passthrough()) },
    }),
    async (c) => {
      if (!options.enabled) throw new ApiError('NOT_FOUND', 'Not found');
      const summary = await sweepContactImports({ store: options.store, storage: options.storage }, c.get('now')());
      options.logger.info({ job: 'contact-import-sweep', ...summary }, 'contact imports swept');
      return c.json(summary, 200);
    },
  );
  return app;
}
