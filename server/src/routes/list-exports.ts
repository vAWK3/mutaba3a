import { randomUUID } from 'node:crypto';
import { featureOn, requireFeature } from '../feature-grants.js';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AttachmentStorage } from '../attachments/storage.js';
import { sessionAuth, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { buildCsv, buildXlsx, CSV_MIME } from '../list-exports/file.js';
import { rulesOf } from '../jurisdictions/index.js';
import { inWordsOf, LIST_SOURCES, FULL_INCOME_SOURCE, UNDOCUMENTED_SOURCES, type ListName, type Lookups } from '../list-exports/sources.js';
import { mintListExportTicket, verifyListExportTicket } from '../list-exports/ticket.js';
import { XLSX_MIME, type Lang } from '../period-pack/index.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ListExportRequestSchema, ListExportStartedSchema, ListExportStreamRequestSchema } from '../schemas.js';
import { errorResponses, validationResponse } from './shared.js';
import { PERSON } from './security.js';

/**
 * MUT-2211 (epic MUT-2005, ADR-672): export a list as it is on screen. `POST /v1/list-exports` reads the list through its own
 * route (this session, these filters, one page at a time), writes the file and answers a 120-second ticket; the stream gives the
 * file once. Signed in only; LIST_EXPORT off: 404. No row reaches a log, an audit row or an event: only counts.
 */
export const LIST_EXPORT_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/list-exports', 'POST /v1/list-exports/stream', 'GET /v1/list-exports/stream']);

export const EXPORT_MAX_ROWS = 20_000;
/** Headers a sub-request carries so the list route sees the same person, profile and origin. */
const FORWARD = ['cookie', 'authorization', 'x-mutaba3a-profile', 'origin', 'user-agent', 'x-forwarded-for', 'accept-language'] as const;
const EXPORT_KEY_PREFIX = 'list-exports';
const DROPPED_FILTERS = new Set(['limit', 'cursor', 'count', 'undocumented', 'totals']);
/** MUT-2386: the documents list's filters `/v1/income/amounts` does not take; a file must never hold more than the screen. */
const NOT_ON_AMOUNTS = ['docType', 'projectId', 'externalProjectId', 'externalCustomerId', 'notSent', 'quoteState', 'accepted'];

export function bucketOf(n: number): 'none' | 'up_to_10' | 'up_to_50' | 'up_to_200' | 'up_to_1000' | 'up_to_20000' {
  if (n <= 0) return 'none';
  if (n <= 10) return 'up_to_10';
  if (n <= 50) return 'up_to_50';
  if (n <= 200) return 'up_to_200';
  if (n <= 1000) return 'up_to_1000';
  return 'up_to_20000';
}

export interface ListExportOptions {
  storage: AttachmentStorage | null;
  settings: SessionSettings;
  /** The whole app, for the list routes. */
  fetchSelf: (request: Request) => Promise<Response>;
  /** Tests: a smaller cap than EXPORT_MAX_ROWS. */
  maxRows?: number;
}

type Json = Record<string, unknown>;

export function listExportRoutes(store: LedgerStore, options: ListExportOptions): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  // Epic MUT-2005: off for the person (LIST_EXPORT and no grant), the export answers 404 before its body is read; the
  // stream (public) is gated by its ticket.
  app.use('/v1/list-exports', requireFeature(store, 'list_export'));
  const assertOn = async (c: Context<AppEnv>) => {
    if (!(await featureOn(c, store, 'list_export'))) throw new ApiError('NOT_FOUND', 'Not found');
  };
  const storage = (): AttachmentStorage => {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Files are not configured on this deployment');
    return options.storage;
  };

  /** One GET of a list route, as this person. A refusal comes back as it was (the route's own 403, 404 or 422). */
  async function read(c: Context<AppEnv>, path: string, query: URLSearchParams): Promise<Json> {
    const headers = new Headers();
    for (const name of FORWARD) {
      const value = c.req.header(name);
      if (value) headers.set(name, value);
    }
    const response = await options.fetchSelf(new Request(`http://internal.invalid${path}?${query.toString()}`, { method: 'GET', headers }));
    const body = (await response.json().catch(() => ({}))) as Json;
    if (!response.ok) {
      const error = (body['error'] ?? {}) as { code?: string; message?: string; details?: unknown };
      throw new ApiError((error.code ?? 'VALIDATION_FAILED') as ConstructorParameters<typeof ApiError>[0], error.message ?? 'The list could not be read', (error.details ?? undefined) as never);
    }
    return body;
  }

  async function allPages(c: Context<AppEnv>, path: string, filters: URLSearchParams, pageSize: number, max: number): Promise<Json[]> {
    const items: Json[] = [];
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams(filters);
      query.set('limit', String(pageSize));
      if (cursor) query.set('cursor', cursor);
      const page = await read(c, path, query);
      items.push(...((page['items'] as Json[] | undefined) ?? []));
      cursor = (page['nextCursor'] as string | null | undefined) ?? null;
    } while (cursor && items.length <= max);
    return items;
  }

  async function lookupsFor(c: Context<AppEnv>, needs: readonly ('customers' | 'categories')[]): Promise<Lookups> {
    const customers = new Map<string, string>();
    const categories = new Map<string, string>();
    if (needs.includes('customers')) for (const i of await allPages(c, '/v1/customers', new URLSearchParams(), 200, 50_000)) customers.set(String(i['id']), String(i['name'] ?? ''));
    if (needs.includes('categories')) {
      const page = await read(c, '/v1/expense-categories', new URLSearchParams());
      for (const i of ((page['items'] as Json[] | undefined) ?? [])) categories.set(String(i['id']), String(i['name'] ?? ''));
    }
    return { customers, categories };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/list-exports',
      tags: ['Your data'],
      summary: 'Export a list as CSV or Excel, as filtered on screen',
      description: `The list's own route is read with \`filters\` (the same query it takes, so 422 and 403 are its own), page by page, so the rows are the list's rows. Up to ${EXPORT_MAX_ROWS} rows (422 EXPORT_TOO_LARGE with \`count\`, at least that many: narrow the filter). CSV: UTF-8 with a BOM and the formula guard; XLSX: right to left for ar and he. Each amount in its own currency with a currency column. Answers a 120-second ticket for the stream. income = the Income list (\`/v1/receivables\`). Since 1.477.0-mut2005, contract 2.204.0; 404 while LIST_EXPORT is off. MUT-2386 (1.521.0-mut2386): \`filters.undocumented=with\` on \`documents\` reads \`/v1/income/amounts\` (newest first; the filters that list takes) and on \`expenses\` drops \`receipt\`; both gain a Document column that marks the rows with none.`,
      security: PERSON,
      request: { body: { required: true, content: { 'application/json': { schema: ListExportRequestSchema } } } },
      responses: { 200: { description: 'The file is ready', content: { 'application/json': { schema: ListExportStartedSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      await assertOn(c);
      const { organization } = sessionAuth(c);
      const body = c.req.valid('json');
      const list = body.list as ListName;
      // MUT-2539: the whole Income list, read as the page reads it (its route takes every filter the page has).
      const full = list === 'documents' && body.filters?.['list'] === 'full' ? FULL_INCOME_SOURCE : undefined;
      const on = full ? undefined : body.filters?.['undocumented'] === 'with' ? UNDOCUMENTED_SOURCES[list] : undefined;
      const source = inWordsOf(await rulesOf(store, organization.id), full ?? on ?? LIST_SOURCES[list]);
      if (on && list === 'documents') {
        const refused = NOT_ON_AMOUNTS.find((key) => body.filters?.[key] !== undefined) ?? (body.filters?.['sort'] !== undefined && body.filters['sort'] !== 'date_desc' ? 'sort' : undefined);
        if (refused) throw new ApiError('VALIDATION_FAILED', `${refused} does not go with undocumented`, { field: refused });
      }
      // MUT-2386: switched on, the expense list is every expense, not only the ones with a receipt.
      const dropped = on && list === 'expenses' ? 'receipt' : null;
      const filters = new URLSearchParams();
      for (const [key, value] of Object.entries(body.filters ?? {})) {
        if (DROPPED_FILTERS.has(key) || key === dropped) continue;
        for (const v of Array.isArray(value) ? value : [value]) filters.append(key, String(v));
      }
      const maxRows = options.maxRows ?? EXPORT_MAX_ROWS;
      const items = await allPages(c, source.path, filters, source.pageSize, maxRows);
      if (items.length > maxRows) throw new ApiError('VALIDATION_FAILED', 'Too many rows to export: narrow the filter', { reason: 'EXPORT_TOO_LARGE', count: items.length, max: maxRows });
      const lang = body.language as Lang;
      const lookups = await lookupsFor(c, source.needs);
      const rows = items.map((i) => source.row(i, lookups, lang));
      const now = c.get('now')();
      const day = now.toISOString().slice(0, 10);
      const name = `${list}-${day}.${body.format}`;
      const id = randomUUID();
      const bytes = body.format === 'csv' ? new TextEncoder().encode(buildCsv(source, rows, lang)) : buildXlsx(list, source, rows, lang);
      await storage().write(`${EXPORT_KEY_PREFIX}/${organization.id}/${id}`, bytes, body.format === 'csv' ? CSV_MIME : XLSX_MIME);
      const { ticket, expiresAt } = mintListExportTicket(options.settings.pepper, { org: organization.id, id, format: body.format, name }, now);
      // docs/analytics/events.json `serverEvents.list_exported` (contract 2.204.0): the list, the format and counts, never a row.
      c.get('serverEvents').info({ event: 'list_exported', list, format: body.format, rows_bucket: bucketOf(rows.length), filtered: filters.size > 0 }, 'list_exported');
      return c.json({ ticket, expiresAt: expiresAt.toISOString(), rows: rows.length, filename: name }, 200);
    },
  );

  // Epic MUT-2005 grants: the ticket is the gate here (public, no person): one is minted only while the feature is on
  // for the person who asked (flag or grant), and it lives 120 seconds.
  async function stream(c: Context<AppEnv>, ticket: string): Promise<Response> {
    const claims = verifyListExportTicket(options.settings.pepper, ticket, c.get('now')());
    const gone = () => new ApiError('NOT_FOUND', 'The download is no longer available', { reason: 'DOWNLOAD_UNAVAILABLE' });
    if (!claims) throw gone();
    const key = `${EXPORT_KEY_PREFIX}/${claims.org}/${claims.id}`;
    const object = await storage().read(key);
    if (!object) throw gone();
    const bytes = new Uint8Array(await new Response(object).arrayBuffer());
    // One read: the file goes as it is served.
    await storage().remove(key).catch(() => undefined);
    c.header('Cache-Control', 'no-store');
    c.header('Content-Disposition', `attachment; filename="${claims.name}"`);
    c.header('Content-Type', claims.format === 'csv' ? CSV_MIME : XLSX_MIME);
    c.header('Content-Length', String(bytes.length));
    return c.body(bytes as unknown as ArrayBuffer, 200);
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/list-exports/stream',
      tags: ['Your data'],
      summary: 'The file a list export ticket names, once',
      description: 'The ticket in the body, within 120 seconds. The file is removed as it is served: a second call, an expired or a forged ticket is one answer, 404 DOWNLOAD_UNAVAILABLE. Since 1.477.0-mut2005.',
      security: [],
      request: { body: { required: true, content: { 'application/json': { schema: ListExportStreamRequestSchema } } } },
      responses: { 200: { description: 'The file, as an attachment', content: { [XLSX_MIME]: { schema: { type: 'string', format: 'binary' } }, 'text/csv': { schema: { type: 'string', format: 'binary' } } } }, ...errorResponses },
    }),
    (c) => stream(c, c.req.valid('json').ticket),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/list-exports/stream',
      tags: ['Your data'],
      summary: 'The same, by link: ?ticket=',
      description: 'For a browser download. As the POST.',
      security: [],
      request: { query: z.object({ ticket: z.string().min(1).max(2000) }) },
      responses: { 200: { description: 'The file, as an attachment', content: { [XLSX_MIME]: { schema: { type: 'string', format: 'binary' } }, 'text/csv': { schema: { type: 'string', format: 'binary' } } } }, ...errorResponses },
    }),
    (c) => stream(c, c.req.valid('query').ticket),
  );

  return app;
}
