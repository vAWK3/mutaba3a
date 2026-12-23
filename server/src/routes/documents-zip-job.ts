import { createRoute, type OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AttachmentStorage } from '../attachments/storage.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import type { BackgroundJob } from '../background/records.js';
import { FINISHED_TTL_MS, type JobHandler } from '../background/runner.js';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { documentNumberLabel } from '../issuing/labels.js';
import type { Logger } from '../logger.js';
import { ZIP_MIME, collectIssued, collectRows, documentsZip, downloadFilename, mintDownload, monthRange, type DownloadLimits, type IssuedLine } from '../period-pack/index.js';
import type { IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { ErrorEnvelopeSchema } from '../schemas.js';
import { renderIssuedWithLogo, type IssuedPdf } from './issuing.js';
import { PERSON_OR_MALAFAT } from './security.js';

/**
 * MUT-1640 (ADR-742, DOCUMENTS_ZIP_JOB), MUT-1194: the documents zip of a period too large to stream inside one request
 * (every issued document with no kept original is rendered and signed, about a second each). Built by the background
 * queue into the bucket, then downloaded by a signed link.
 *
 *   POST /v1/period-downloads/documents-job   start it (or find the one already being built)
 *   GET  /v1/period-downloads/documents-job   preparing, failed, or ready with its link
 *
 * The files live under `zip-exports/`, which the bucket empties after a day (terraform).
 */
export const DOCUMENTS_JOB_MINT_ENDPOINT = 'POST /v1/period-downloads/documents-job';
export const DOCUMENTS_JOB_STATUS_ENDPOINT = 'GET /v1/period-downloads/documents-job';
export const DOCUMENTS_JOB_ENDPOINTS: ReadonlySet<string> = new Set([DOCUMENTS_JOB_MINT_ENDPOINT, DOCUMENTS_JOB_STATUS_ENDPOINT]);

/** Signed copies one step makes (about a second each, well inside a lease). */
export const COPIES_PER_STEP = 40;
const LINK_TTL_SECONDS = 900;
/** A finished zip is handed out again this long; after it, asking builds a new one with what the period holds now. */
const REUSE_MS = 15 * 60_000;
/** Under the bucket's one day. */
const FILE_LIFE_MS = 23 * 3_600_000;
/** Above this estimate the direct stream may not finish inside Cloud Run's 900 s (MUT-1194). MUT-2434: QA lowers it. */
export const DIRECT_MAX_SECONDS = 600;
const SECONDS_PER_COPY = 1.5;
const RECEIPT_BYTES_PER_SECOND = 600_000;

export const needsBackgroundZip = (estimate: { issued: number; receiptBytes: number }, maxSeconds: number = DIRECT_MAX_SECONDS): boolean =>
  estimate.issued * SECONDS_PER_COPY + estimate.receiptBytes / RECEIPT_BYTES_PER_SECOND > maxSeconds;

/** Ids, days, a language and switches: never a name or an amount (ADR-742). */
interface DocumentsZipInput {
  sub: string;
  from: string;
  to: string;
  asOf: string;
  lang: 'ar' | 'he' | 'en';
  iss: boolean;
  invoicingForAll: boolean;
  malafatFirmIssuing: boolean;
  clientIdentity: boolean;
}

/** One job per person, months, language and whether the issued documents are theirs to read. */
const jobKey = (i: Pick<DocumentsZipInput, 'sub' | 'from' | 'to' | 'lang' | 'iss'>): string => `${i.sub}:${i.from}:${i.to}:${i.lang}:${i.iss ? 1 : 0}`;
const folderOf = (job: Pick<BackgroundJob, 'id' | 'organizationId'>): string => `zip-exports/${job.organizationId}/${job.id}`;
const zipKeyOf = (job: Pick<BackgroundJob, 'id' | 'organizationId'>): string => `${folderOf(job)}/documents.zip`;

/** The signer (not the renderer) refused: an outage, which would stall every document after it. */
export class SigningFailed extends Error {
  override readonly name = 'SigningFailed';
}

/** A signed copy of an issued document (ADR-277's archive rule), for a zip. Nothing is written; a failure throws. */
export function issuedCopier(store: LedgerStore, pdf: IssuedPdf & { sign: NonNullable<IssuedPdf['sign']> }, organizationId: string, issued: readonly IssuedLine[]): (doc: IssuedDocumentRecord, at: Date) => Promise<Uint8Array> {
  const byId = new Map(issued.map((l) => [l.document.id, l.document]));
  let cancellations: Promise<Map<string, number | null>> | null = null;
  const cancelledAs = async (doc: IssuedDocumentRecord): Promise<number | null> => {
    if (doc.docType !== 'PAYMENT_REQUEST') return null;
    cancellations ??= store.issuing
      .paymentRequestFacts(
        organizationId,
        issued.filter((l) => l.document.docType === 'PAYMENT_REQUEST').map((l) => l.document.id),
      )
      .then((facts) => new Map([...facts].map(([id, f]) => [id, f.cancellation?.number ?? null] as const)));
    return (await cancellations).get(doc.id) ?? null;
  };
  return async (doc, at) => {
    const credited = doc.originalId ? (byId.get(doc.originalId) ?? (await store.issuing.getById(organizationId, doc.originalId))) : null;
    const rendered = await renderIssuedWithLogo(store, pdf, pdf.render, doc, { mark: 'COPY', originalNumber: credited ? documentNumberLabel(credited.docType, credited.number) : null, cancelledAs: await cancelledAs(doc) });
    return pdf.sign(doc, rendered, at).catch((cause: unknown) => {
      throw new SigningFailed('signing a copy failed', { cause });
    });
  };
}

export interface DocumentsZipHandlerDeps {
  store: LedgerStore;
  storage: AttachmentStorage;
  issuedPdf: IssuedPdf | null;
  scanning: boolean;
  logger: Pick<Logger, 'error'>;
}

async function* drain(source: AsyncIterator<Uint8Array>): AsyncGenerator<Uint8Array> {
  try {
    for (;;) {
      const next = await source.next();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    await source.return?.();
  }
}

async function bytesOf(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * The job: signed copies first, `COPIES_PER_STEP` at a time, each kept beside the zip; then one step streams the zip
 * into the bucket. A step run twice overwrites what it wrote.
 */
export function documentsZipHandler({ store, storage, issuedPdf, scanning, logger }: DocumentsZipHandlerDeps): JobHandler {
  const signer = issuedPdf?.sign ? { ...issuedPdf, sign: issuedPdf.sign } : null;
  return {
    concurrency: 2,
    async step(job, at) {
      const input = job.input as DocumentsZipInput;
      const organization = await store.organizations.getById(job.organizationId);
      if (!organization) return { done: true, cursor: job.cursor, progress: job.progress };
      const range = { from: input.from, to: input.to };
      const asOf = new Date(input.asOf);
      const issued = input.iss ? await collectIssued(store, organization.id, range, asOf, input.lang) : [];
      const copy = signer ? issuedCopier(store, signer, organization.id, issued) : null;
      const copyKey = (id: string) => `${folderOf(job)}/copies/${id}.pdf`;
      const next = (job.cursor as { next: number } | null)?.next ?? 0;
      if (next < issued.length) {
        const batch = issued.slice(next, next + COPIES_PER_STEP);
        for (const { document } of batch) {
          if (!copy || (await store.issuing.getOriginalPdf(organization.id, document.id))) continue;
          await storage.write(copyKey(document.id), await copy(document, at), 'application/pdf');
        }
        const done = next + batch.length;
        return { done: false, cursor: { next: done }, progress: { done, total: issued.length } };
      }
      const rows = await collectRows(store, organization, range, asOf, input.lang, { scope: 'documents', forLink: false, invoicingForAll: input.invoicingForAll, malafatFirmIssuing: input.malafatFirmIssuing, clientIdentity: input.clientIdentity });
      const zip = documentsZip(rows, issued, {
        storage,
        scanning,
        issuedPdf: async ({ document }) => {
          const original = await store.issuing.getOriginalPdf(organization.id, document.id);
          if (original) return { bytes: original.bytes, print: 'original' };
          const staged = await storage.read(copyKey(document.id));
          if (staged) return { bytes: await bytesOf(staged), print: 'copy' };
          return copy ? { bytes: await copy(document, at), print: 'copy' } : null;
        },
        onMissing: (missing) => logger.error({ jobId: job.id, organizationId: organization.id, missing: missing.receipts, missingIssued: missing.issued }, 'documents zip job: files missing from the zip'),
      });
      await storage.writeStream(zipKeyOf(job), drain(zip), ZIP_MIME);
      await Promise.all(issued.map(({ document }) => storage.remove(copyKey(document.id))));
      return { done: true, cursor: { next }, progress: { done: issued.length, total: issued.length } };
    },
  };
}

export interface DocumentsZipRouteOptions {
  /** The guarded store the rows are read through. */
  store: LedgerStore;
  /** The store beneath the guard: the queue (bookkeeping, as the audit is) and the audit row. */
  baseStore: LedgerStore;
  storage: AttachmentStorage | null;
  pepper: string;
  limits: DownloadLimits;
  checkBudget(c: Context<AppEnv>, userId: string): Promise<void>;
  issuedReadable(c: Context<AppEnv>): Promise<boolean>;
}

const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const Month = z.string().regex(/^\d{4}-\d{2}$/);
const AskSchema = z.object({ from: Month, to: Month, lang: z.enum(['ar', 'he', 'en']).optional() });
const count = z.number().int();
export const DocumentsZipJobSchema = z
  .object({
    status: z.enum(['preparing', 'ready', 'failed']),
    progress: z.object({ done: count, total: count }).optional().openapi({ description: 'Issued documents prepared so far, once the first batch is done.' }),
    file: z.object({ url: z.string(), expiresAt: z.string().datetime(), filename: z.string() }).optional().openapi({ description: '`ready` only: a signed link to the zip.' }),
  })
  .openapi('DocumentsZipJob');

export function registerDocumentsZipJob(app: OpenAPIHono<AppEnv>, options: DocumentsZipRouteOptions): void {
  const { store, baseStore } = options;
  const bucket = (): AttachmentStorage => {
    if (!options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    return options.storage;
  };

  async function asked(c: Context<AppEnv>, query: z.infer<typeof AskSchema>) {
    const auth = sessionAuth(c);
    const now = c.get('now')();
    const range = monthRange(query, todayIn(auth.organization.timezone, now));
    const who = { sub: auth.user.id, from: range.from!, to: range.to, lang: query.lang ?? auth.user.locale, iss: await options.issuedReadable(c) };
    return { auth, now, range, who, job: await baseStore.backgroundJobs.find(auth.organization.id, 'documents_zip', jobKey(who)) };
  }

  /** What the job says now; null when there is nothing to show (never asked, or its file is gone). */
  async function viewOf(job: BackgroundJob | null, now: Date) {
    if (!job) return null;
    const progress = job.progress ? { progress: job.progress as { done: number; total: number } } : {};
    if (job.status === 'QUEUED' || job.status === 'RUNNING') return { status: 'preparing' as const, ...progress };
    const age = now.getTime() - (job.finishedAt?.getTime() ?? 0);
    if (job.status === 'FAILED') return age < FINISHED_TTL_MS ? { status: 'failed' as const, ...progress } : null;
    if (age >= FILE_LIFE_MS || !(await bucket().head(zipKeyOf(job)))) return null;
    return { status: 'ready' as const, ...progress };
  }

  async function withFile(job: BackgroundJob, organization: Organization, range: { from: string | null; to: string }, now: Date, c: Context<AppEnv>) {
    const filename = downloadFilename('documents', organization.name, range);
    const link = await bucket().signDownload(zipKeyOf(job), { filename, mimeType: ZIP_MIME, ttlSeconds: LINK_TTL_SECONDS, now });
    const auth = sessionAuth(c);
    await baseStore.audit.append({
      organizationId: organization.id,
      actorType: 'USER',
      actorId: auth.user.id,
      action: 'period.downloaded',
      entityType: 'organization',
      entityId: organization.id,
      metadata: { type: 'documents', kind: auth.access === 'accountant' ? 'accountant' : 'member', from: range.from, to: range.to, background: true },
      requestId: c.get('requestId'),
    });
    return { url: link.url, expiresAt: link.expiresAt.toISOString(), filename };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/period-downloads/documents-job',
      tags: ['Your data'],
      summary: 'Prepare a large period’s documents zip in the background',
      description: 'MUT-1640 (ADR-742, DOCUMENTS_ZIP_JOB). The same months, access and caps as GET /v1/period-downloads/ticket?type=documents, for a zip too large to stream (the ticket then says `background: true`). Asking again finds the zip being prepared, or one finished in the last 15 minutes; then poll the GET. Counts against the same hourly limit of download starts.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read'), requireScope('payments:read'), requireScope('attachments:read')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: AskSchema } } } },
      responses: { 200: { description: 'Preparing, or already ready', content: { 'application/json': { schema: DocumentsZipJobSchema } } }, 404: errorResponse('Off on this server, or no such profile for you'), 422: errorResponse('PERIOD_RANGE or PERIOD_TOO_LARGE'), 429: errorResponse('RATE_LIMITED') },
    }),
    async (c) => {
      const query = c.req.valid('json');
      await options.checkBudget(c, sessionAuth(c).user.id);
      const { auth, now, range, who, job } = await asked(c, query);
      const view = await viewOf(job, now);
      if (view?.status === 'preparing') return c.json(view, 200);
      if (view?.status === 'ready' && now.getTime() - job!.finishedAt!.getTime() < REUSE_MS) return c.json({ ...view, file: await withFile(job!, auth.organization, range, now, c) }, 200);
      // The mint's own checks (the caps, PERIOD_TOO_LARGE); its ticket is not used.
      await mintDownload(store, { pepper: options.pepper, type: 'documents', kind: auth.access === 'accountant' ? 'accountant' : 'member', organization: auth.organization, sub: auth.user.id, sid: auth.session?.id ?? null, gid: auth.via?.grantId ?? null, range, asOf: now, lang: who.lang, now, limits: options.limits, issuedReadable: who.iss });
      const input: DocumentsZipInput = { ...who, asOf: now.toISOString(), invoicingForAll: c.get('invoicingForAll'), malafatFirmIssuing: c.get('malafatFirmIssuing'), clientIdentity: c.get('clientIdentity') };
      await baseStore.backgroundJobs.enqueue({ id: crypto.randomUUID(), kind: 'documents_zip', organizationId: auth.organization.id, key: jobKey(who), input, at: now });
      return c.json({ status: 'preparing' as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/period-downloads/documents-job',
      tags: ['Your data'],
      summary: 'Is the documents zip ready',
      description: `MUT-1640. \`preparing\`, \`failed\` (start it again) or \`ready\` with a link that works for ${LINK_TTL_SECONDS / 60} minutes; ask again for a new one, for about a day. 404 when none was started, or its file is gone. A ready answer is audited as period.downloaded.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read'), requireScope('payments:read'), requireScope('attachments:read')] as const,
      request: { query: AskSchema },
      responses: { 200: { description: 'The zip', content: { 'application/json': { schema: DocumentsZipJobSchema } } }, 404: errorResponse('NOT_FOUND, details.reason DOWNLOAD_UNAVAILABLE'), 422: errorResponse('PERIOD_RANGE') },
    }),
    async (c) => {
      const { auth, now, range, job } = await asked(c, c.req.valid('query'));
      const view = await viewOf(job, now);
      if (!view) throw new ApiError('NOT_FOUND', 'This download is not available; start it again', { reason: 'DOWNLOAD_UNAVAILABLE' });
      c.header('Cache-Control', 'no-store');
      return c.json(view.status === 'ready' ? { ...view, file: await withFile(job!, auth.organization, range, now, c) } : view, 200);
    },
  );
}

