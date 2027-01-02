import { createHash } from 'node:crypto';
import { rulesOf } from '../jurisdictions/index.js';
import type { MembershipRole } from '../repositories/ports.js';
import { canIssueOn } from '../personal-profile.js';
import { afterIssueOf } from '../issuing/after-issue.js';
import { copyWord } from '../issuing/pdf/labels.js';
import type { CopyMark } from '../issuing/pdf/model.js';
import { renderIssuedCopy } from './issued-copy.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import type { Context } from 'hono';
import type { AttachmentStorage } from '../attachments/storage.js';
import { requireScope, sessionAuth, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { hasScope } from '../auth/scopes.js';
import { profileWriterOf } from '../auth/writability.js';
import { periodDownloadStoreGuard } from '../auth/store-guard.js';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import { pullStream } from '../http/pull-stream.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import type { Logger } from '../logger.js';
import {
  PERIOD_DOWNLOAD_POLICY,
  type StreamSlots,
  type UsedTickets,
  XLSX_MIME,
  ZIP_MIME,
  buildReport,
  collectIssued,
  collectRows,
  documentsZip,
  contentDisposition,
  downloadFilename,
  downloadUnavailable,
  mintDownload,
  monthRange,
  receiptsZip,
  selectionZip,
  selectionFilename,
  selectionIndexCells,
  selectionIndexHeaders,
  selectionPaths,
  selectionRows,
  planSelection,
  SELECTION_MAX_FILES,
  SELECTION_TYPE,
  ISSUED_SELECTION_TYPE,
  VAT_DETAILED_TYPE,
  issuedSelectionLines,
  issuedSelectionZip,
  mintTicket,
  recheckAccess,
  refusalFragment,
  resolveAsOf,
  safeReturnTo,
  verifyTicket,
  type DownloadLimits,
  type IssuedLine,
  type DownloadType,
  type IssuedPdfFile,
  type TicketClaims,
} from '../period-pack/index.js';
import type { RateLimiter } from '../rate-limit.js';
import type { IssuedDocumentRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { resolveIssuedFilter, type IssuedSelectionFilter } from '../issuing/selection.js';
import { ErrorEnvelopeSchema, IssuedZipTicketRequestSchema, IssuedZipTicketSchema, PeriodDownloadStreamRequestSchema, PeriodDownloadTicketQuerySchema, PeriodDownloadTicketSchema } from '../schemas.js';
import { issuingProfileOf, type IssuedPdf } from './issuing.js';
import { SigningFailed, issuedCopier, needsBackgroundZip, registerDocumentsZipJob } from './documents-zip-job.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { buildVatDetailed, vatDetailedOffer, vatDetailedProfileOf, vatPeriodOfMonths } from '../vat-periods/detailed-report.js';
import { droppedSinceDownload, VAT_DOWNLOAD_LINES, VAT_DOWNLOADED, type AbroadExpense, type DownloadedPeriod } from '../vat-periods/redownload.js';

/**
 * MUT-314 (ADR-248): download a period of one profile, in two steps (D3).
 *
 *   GET  /v1/period-downloads/ticket   owner, co-owner, member or accountant (session or device bearer + profile header):
 *                                      the estimate, the cap checked up front, and a 120-second ticket
 *   POST /v1/share-links/download-ticket  the same for a share link's visitor (routes/share-links.ts)
 *   POST /v1/period-downloads/stream   public: the ticket (and a link's viewer token) in a JSON or form body; access
 *                                      checked again, then the Excel report (Content-Length) or a zip (chunked):
 *                                      the receipts, or (MUT-1170) the documents: receipts plus issued documents
 *
 * The stream runs under a read-only store guard for every kind (D13 of MUT-559's layers); its audit row goes through
 * the base store. A download is a read: it never lazy-posts (D15). Tokens travel in bodies only.
 */
export const PERIOD_DOWNLOAD_MINT_ENDPOINT = 'GET /v1/period-downloads/ticket';
export const PERIOD_DOWNLOAD_STREAM_ENDPOINT = 'POST /v1/period-downloads/stream';
export const PERIOD_DOWNLOAD_LINK_MINT_ENDPOINT = 'POST /v1/share-links/download-ticket';
/** MUT-1336: the receipts library's selection mint (routes/receipts.ts); its stream is this file's. */
export const RECEIPTS_ZIP_MINT_ENDPOINT = 'POST /v1/receipts/zip-ticket';
/** MUT-1636: the issued documents' selection mint (this file's); its stream is this file's too. */
export const ISSUED_ZIP_MINT_ENDPOINT = 'POST /v1/issued-documents/zip-ticket';
/** The most documents one selection zip holds directly; bigger ones go through MUT-1640's runner. */
export const ISSUED_ZIP_MAX_FILES = 200;
/** Every endpoint the feature adds: PERIOD_DOWNLOADS off answers 404 for each, before authentication. */
export const PERIOD_DOWNLOAD_ENDPOINTS: ReadonlySet<string> = new Set([PERIOD_DOWNLOAD_MINT_ENDPOINT, PERIOD_DOWNLOAD_STREAM_ENDPOINT, PERIOD_DOWNLOAD_LINK_MINT_ENDPOINT, RECEIPTS_ZIP_MINT_ENDPOINT, ISSUED_ZIP_MINT_ENDPOINT]);

/** What the mint routes (this file's and the share link's) and the stream share. */
export interface PeriodDownloadServices {
  limits: DownloadLimits;
  /** PERIOD_DOWNLOAD_POLICY.mintsPerSubjectPerHour, keyed per person or viewer. */
  mintLimiter: RateLimiter;
  slots: StreamSlots;
  /** Each ticket streams once (review, MUT-314). */
  usedTickets: UsedTickets;
}

export interface PeriodDownloadRouteOptions {
  /** The guarded store the rows are read through. */
  store: LedgerStore;
  /** The store beneath the guard: the stream's access re-check and its audit row. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  services: PeriodDownloadServices;
  storage: AttachmentStorage | null;
  /** MUT-56: false while ATTACHMENT_SCAN is off. */
  scanning?: boolean;
  accountantAccess: boolean;
  /** MUT-565 (ACCOUNTANT_PLAN): the stream re-check applies the plan's client-books cap. Absent = off. */
  accountantPlan?: AccountantPlanConfig;
  shareLinks: boolean;
  /** MUT-1170: the issued documents' renderer and signer (hosted only); null where there is none (no copies then). */
  issuedPdf?: IssuedPdf | null;
  /** MUT-1323 (VAT_DETAILED_REPORT): the detailed VAT report (PCN874) as `type=vat-detailed`. Absent = off: the type is refused. */
  vatDetailed?: boolean;
  logger: Pick<Logger, 'error' | 'info'>;
  /** MUT-1640 (DOCUMENTS_ZIP_JOB): large documents zips are built by the background queue. Absent = off. */
  documentsJob?: boolean;
  /** MUT-2434 (DOCUMENTS_ZIP_DIRECT_MAX_SECONDS): the estimate above which the documents zip is built in the background. Absent = 600. */
  documentsDirectMaxSeconds?: number | undefined;
}

/** A ticket for a period (not a selection). */
type PeriodClaims = TicketClaims & { type: DownloadType };

/** MUT-1323: the detailed VAT report is plain ASCII, CRLF lines (docs/operations/tax-authority/pcn874/spec.md). */
const PCN874_MIME = 'text/plain; charset=us-ascii';

const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const stripUndefined = (o: object): object => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function rateLimited(c: Context<AppEnv>, retryAfterSeconds: number, message: string): ApiError {
  c.header('Retry-After', String(retryAfterSeconds));
  return new ApiError('RATE_LIMITED', message, { retryAfterSeconds });
}

/** 30 mints per subject per hour (D13). */
export async function checkMintBudget(c: Context<AppEnv>, limiter: RateLimiter, subject: string): Promise<void> {
  const budget = await limiter.check(`period-mint:${subject}`, c.get('now')());
  if (!budget.allowed) throw rateLimited(c, budget.retryAfterSeconds, 'Too many downloads; try again later');
}

export function periodDownloadRoutes(options: PeriodDownloadRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, settings, services, logger } = options;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/period-downloads/ticket',
      tags: ['Your data'],
      summary: 'Start a period download: its size, and a ticket for the stream',
      description: `MUT-314 (ADR-248). Whole calendar months (\`from\`…\`to\`, YYYY-MM, at most 24, never past the profile's current month) of the profile named by X-Mutaba3a-Profile. \`type=report\` is the Excel report (Expenses, Income and a per-currency Summary, always both sheets); \`type=receipts\` the receipt files, named by Ref, with index.csv. Since 1.284.0 (MUT-1170) \`type=documents\`: one zip with \`receipts/\` (what the receipts zip holds), \`issued/\` (every document issued in the months, cancelled payment requests too: the signed original as kept, else a signed copy) and one index.csv with a Kind column; \`issued/\` only for someone who can read the profile's issued documents, and \`estimate.issued\` counts them (0 otherwise). Over ${PERIOD_DOWNLOAD_POLICY.mintsPerSubjectPerHour} starts an hour: 429. Over the row cap, the zip's byte cap or (documents) ${PERIOD_DOWNLOAD_POLICY.maxIssuedDocuments} issued documents: 422 VALIDATION_FAILED, details.reason PERIOD_TOO_LARGE with { type, limit, estimate }: pick a shorter period. Owners, members and accountants alike; a lapsed profile still downloads. Since 1.417.0 (MUT-1323, VAT_DETAILED_REPORT) \`type=vat-detailed\`: the detailed VAT report (PCN874) of the one VAT period of the profile whose months are \`from\`…\`to\` (one month, two for a bimonthly filer), once it has ended, for an Israeli licensed dealer or company that issues in MTB3A, to someone who reads its issued documents (owners, bookkeepers, accountants; never a submitter or a link). 422 NOT_AVAILABLE with details.reason NOT_LICENSED_DEALER, ISSUES_ELSEWHERE, PERIOD_OPEN or NOT_A_VAT_PERIOD otherwise; \`vatDetailed\` says what the file holds.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read'), requireScope('payments:read'), requireScope('attachments:read')] as const,
      request: { query: PeriodDownloadTicketQuerySchema },
      responses: {
        200: { description: 'The ticket', content: { 'application/json': { schema: PeriodDownloadTicketSchema } } },
        404: errorResponse('No such profile for you, or period downloads are off on this server'),
        422: errorResponse('VALIDATION_FAILED: details.reason PERIOD_RANGE, AS_OF or PERIOD_TOO_LARGE; NOT_AVAILABLE (vat-detailed)'),
        429: errorResponse('RATE_LIMITED'),
      },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const query = c.req.valid('query');
      const now = c.get('now')();
      if (query.type === VAT_DETAILED_TYPE && !options.vatDetailed) throw new ApiError('VALIDATION_FAILED', 'Unknown download type', { field: 'type' });
      await checkMintBudget(c, services.mintLimiter, `user:${auth.user.id}`);
      const range = monthRange(query, todayIn(auth.organization.timezone, now));
      if (query.type === VAT_DETAILED_TYPE) return c.json(await mintVatDetailed(c, query.from, query.to, query.lang ?? auth.user.locale, now), 200);
      const asOf = resolveAsOf(query.asOf, now);
      const minted = await mintDownload(store, {
        pepper: settings.pepper,
        type: query.type,
        kind: auth.access === 'accountant' ? 'accountant' : 'member',
        organization: auth.organization,
        sub: auth.user.id,
        sid: auth.session?.id ?? null,
        gid: auth.via?.grantId ?? null,
        range,
        asOf,
        lang: query.lang ?? auth.user.locale,
        now,
        limits: services.limits,
        issuedReadable: await issuedReadable(c),
      });
      const background = options.documentsJob && query.type === 'documents' && needsBackgroundZip(minted.estimate, options.documentsDirectMaxSeconds);
      return c.json(background ? { ...minted, background: true as const } : minted, 200);
    },
  );

  // MUT-1636: a zip of chosen issued documents, or of every document matching the list's filter.
  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/zip-ticket',
      tags: ['Issuing'],
      summary: 'Start a zip of chosen issued documents, or of every document matching the list\'s filter',
      description:
        'MUT-1636. `{ ids }` (1 to 200, no repeats) or `{ filter }` (the list\'s: state, notSent, q, from, to): a 120-second ticket for POST /v1/period-downloads/stream, which streams `<Documents> <date>.zip` with each document as "<type> <number>.pdf" in `locale`: the signed original as kept, else a freshly signed copy. The ticket writes nothing; the stream records each copy, and gives an original that never went out once, to somebody who may issue (MUT-2800), also on a read-only business. Over 200 is 422 TOO_MANY {count, max: 200}; an id the profile does not have is 404. Owners, members and accountants with a read grant; never a link. Since 1.367.0-mut1636.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('issuing:read')] as const,
      request: { body: jsonBody(IssuedZipTicketRequestSchema) },
      responses: { 200: { description: 'The ticket', content: { 'application/json': { schema: IssuedZipTicketSchema } } }, 404: errorResponse('No such document, or none readable here'), 422: errorResponse('TOO_MANY or validation'), 429: errorResponse('RATE_LIMITED') },
    }),
    async (c) => {
      const auth = sessionAuth(c);
      const body = c.req.valid('json');
      const now = c.get('now')();
      if (!(await issuedReadable(c))) throw new ApiError('NOT_FOUND', 'Not found');
      await checkMintBudget(c, services.mintLimiter, `user:${auth.user.id}`);
      const count = await (async () => {
        if (body.ids) {
          const found = await Promise.all(body.ids.map((id) => store.issuing.getById(auth.organization.id, id)));
          if (found.some((d) => !d)) throw new ApiError('NOT_FOUND', 'No such document');
          return found.length;
        }
        const resolved = await resolveIssuedFilter(store, auth.organization, body.filter!, todayIn(auth.organization.timezone, now), ISSUED_ZIP_MAX_FILES);
        if (resolved.capped) throw new ApiError('TOO_MANY', 'Too many documents for one zip', { count: resolved.count, max: ISSUED_ZIP_MAX_FILES });
        return resolved.documents.length;
      })();
      if (count === 0) throw new ApiError('VALIDATION_FAILED', 'No documents match', { reason: 'NOTHING_TO_DOWNLOAD' });
      if (body.mark === 'CERTIFIED_COPY' && !afterIssueOf((await rulesOf(store, auth.organization.id)).country)) throw new ApiError('VALIDATION_FAILED', 'A certified copy is not available here', { reason: 'CERTIFIED_COPY_UNAVAILABLE', field: 'mark' });
      const { ticket, expiresAt } = mintTicket(
        settings.pepper,
        {
          type: ISSUED_SELECTION_TYPE,
          kind: auth.access === 'accountant' ? 'accountant' : 'member',
          org: auth.organization.id,
          sub: auth.user.id,
          from: null,
          to: todayIn(auth.organization.timezone, now),
          asOf: now.toISOString(),
          lang: body.locale ?? auth.user.locale,
          sid: auth.session?.id ?? null,
          gid: auth.via?.grantId ?? null,
          ...(body.ids ? { ids: [...body.ids] } : { issuedFilter: stripUndefined(body.filter!) as never }),
          ...(body.mark ? { mark: body.mark } : {}),
        },
        now,
      );
      return c.json({ ticket, expiresAt: expiresAt.toISOString(), count }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/period-downloads/stream',
      tags: ['Your data'],
      summary: 'Download a period: the file a ticket names',
      description: `MUT-314 (ADR-248). The ticket from GET /v1/period-downloads/ticket or POST /v1/share-links/download-ticket, in the body (a form post works: the browser's own downloader saves the file), within 120 seconds; a share link's also carries its viewer token. Access is checked again here, so a revoke after the ticket wins. The report: ${XLSX_MIME} with Content-Length. The receipts: application/zip, streamed; a receipt the bucket can't give is listed \`missing\` in index.csv. The detailed VAT report (MUT-1323): ${PCN874_MIME} with Content-Length and X-Excluded-Expenses, audited as period.vat_detailed_downloaded. 404 (one answer for every cause) for a bad, expired or no longer authorised ticket; 429 with Retry-After when this server is busy. Audited as period.downloaded.`,
      security: [],
      request: {
        // Not `required`: each validator then runs only for its own content type (a JSON call, or the portal's form).
        body: {
          required: false,
          content: { 'application/json': { schema: PeriodDownloadStreamRequestSchema }, 'application/x-www-form-urlencoded': { schema: PeriodDownloadStreamRequestSchema } },
        },
      },
      responses: {
        200: {
          description: 'The file, as an attachment',
          content: { [XLSX_MIME]: { schema: { type: 'string', format: 'binary' } }, [ZIP_MIME]: { schema: { type: 'string', format: 'binary' } }, [PCN874_MIME]: { schema: { type: 'string', format: 'binary' } } },
        },
        303: { description: 'A form post with a valid returnTo that was refused: back to that page with #download-error=UNAVAILABLE, BUSY&retry=<minutes> or FAILED (MUT-578)' },
        404: errorResponse('NOT_FOUND, details.reason DOWNLOAD_UNAVAILABLE'),
        422: errorResponse('Validation failed'),
        429: errorResponse('RATE_LIMITED: this server is serving its most downloads; retry shortly'),
        503: errorResponse('ATTACHMENTS_NOT_CONFIGURED (receipts only)'),
      },
    }),
    async (c) => {
      const form = /^application\/x-www-form-urlencoded/i.test(c.req.header('content-type') ?? '');
      const parsed = PeriodDownloadStreamRequestSchema.safeParse(form ? c.req.valid('form') : c.req.valid('json'));
      if (!parsed.success) throw new ApiError('VALIDATION_FAILED', 'Send the ticket in a JSON or form body', { field: 'ticket' });
      const body = parsed.data;
      // MUT-578: a form post that is refused goes back to the portal page it came from; JSON callers keep the error.
      const back = form ? safeReturnTo(body.returnTo) : null;
      try {
        return await stream(c, body);
      } catch (error) {
        if (back && error instanceof ApiError) {
          c.header('Cache-Control', 'no-store');
          return c.redirect(`${back}#${refusalFragment(error)}`, 303);
        }
        throw error;
      }
    },
  );

  // MUT-1640: the large documents zip, built in the background.
  // Always mounted: the app's gate answers 404 while DOCUMENTS_ZIP_JOB is off.
  registerDocumentsZipJob(app, {
    store,
    baseStore,
    storage: options.storage,
    pepper: settings.pepper,
    limits: services.limits,
    checkBudget: (c, userId) => checkMintBudget(c, services.mintLimiter, `user:${userId}`),
    issuedReadable,
  });

  /**
   * MUT-1170: whether this session may read the profile's issued documents: the issuing routes' own gate (issuing on
   * for the profile, not Malafat's, not delegated) and the issuing:read scope they require.
   */
  async function issuedReadable(c: Context<AppEnv>): Promise<boolean> {
    if (!hasScope(sessionAuth(c).scopes, 'issuing:read')) return false;
    try {
      await issuingProfileOf(store, c, 'read');
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOT_FOUND') return false;
      throw error;
    }
  }

  /**
   * MUT-1170: at stream time the issued documents are read again only for a ticket whose minter could read them, minted by
   * a session (never a link or a delegated grant), on a profile that still issues and that Malafat doesn't write.
   */
  async function issuedStillReadable(c: Context<AppEnv>, claims: TicketClaims, organization: Organization): Promise<boolean> {
    if (claims.type !== 'documents' || claims.iss !== true) return false;
    return issuingStillOpen(c, claims, organization);
  }

  /** MUT-1170 / MUT-1323: a person's ticket (never a link's or a delegated grant's) on a profile that still issues here. */
  async function issuingStillOpen(c: Context<AppEnv>, claims: TicketClaims, organization: Organization): Promise<boolean> {
    if (claims.kind === 'link' || claims.gid) return false;
    if (!(await invoicingOn(baseStore, organization, c.get('invoicingForAll'), c.get('malafatFirmIssuing')))) return false;
    // MUT-725: with MALAFAT_FIRM_ISSUING on, a Malafat firm's documents are its own (invoicingOn passed above).
    return c.get('malafatFirmIssuing') || (await profileWriterOf(baseStore, organization.id)) !== 'MALAFAT';
  }

  /** MUT-2890: the count is a warning only; when it can't be read the ticket is given without it. */
  async function droppedOrNothing(c: Context<AppEnv>, organizationId: string, period: DownloadedPeriod, abroad: readonly AbroadExpense[]): Promise<number | undefined> {
    try {
      return await droppedSinceDownload(options.baseStore, organizationId, period, abroad);
    } catch (error) {
      logger.error({ err: error, requestId: c.get('requestId') }, 'vat-detailed: earlier downloads could not be compared');
      return undefined;
    }
  }

  /**
   * MUT-1323: the detailed VAT report's ticket. The months must be one VAT period of the profile that the file is offered
   * for (vat-periods/detailed-report.ts); the caller must read the profile's issued documents (a submitter doesn't). The
   * file is built here once for its counts, and again by the stream.
   */
  async function mintVatDetailed(c: Context<AppEnv>, from: string, to: string, lang: TicketClaims['lang'], now: Date) {
    const auth = sessionAuth(c);
    const profile = await vatDetailedProfileOf(store, auth.organization);
    const offer = vatDetailedOffer(profile, vatPeriodOfMonths(profile.kind, profile.issuer?.country ?? null, from, to), todayIn(auth.organization.timezone, now));
    if (!offer.ok) throw new ApiError('NOT_AVAILABLE', 'The detailed VAT report is not available for these months', { reason: offer.reason });
    if (!(await issuedReadable(c))) throw new ApiError('NOT_FOUND', 'Not found');
    const file = await buildVatDetailed(store, profile, offer.period, now);
    const { ticket, expiresAt } = mintTicket(
      settings.pepper,
      {
        type: VAT_DETAILED_TYPE,
        kind: auth.access === 'accountant' ? 'accountant' : 'member',
        org: auth.organization.id,
        sub: auth.user.id,
        from: offer.period.startDate,
        to: offer.period.endDate,
        asOf: now.toISOString(),
        lang,
        sid: auth.session?.id ?? null,
        gid: auth.via?.grantId ?? null,
        vatPeriod: offer.period.key,
      },
      now,
    );
    return {
      type: 'vat-detailed' as const,
      ticket,
      expiresAt: expiresAt.toISOString(),
      filename: file.filename,
      estimate: { expenses: file.inputs, income: 0, receipts: 0, receiptBytes: 0, issued: file.sales },
      vatDetailed: { period: offer.period.key, sales: file.sales, inputs: file.inputs, excluded: file.excluded, droppedAbroad: await droppedOrNothing(c, auth.organization.id, offer.period, file.abroad) },
    };
  }

  /**
   * MUT-1323: the detailed VAT report itself. Offered again (the flag, the dealer, issuing here, the profile's period kind)
   * and read under the caller's own access: never a link, a submitter or a role without expenses. Plain ASCII with
   * Content-Length; the expenses left out are counted in X-Excluded-Expenses and the audit row.
   */
  async function respondVatDetailed(c: Context<AppEnv>, claims: TicketClaims, organization: Organization, release: () => void): Promise<Response> {
    if (!(await issuingStillOpen(c, claims, organization))) throw downloadUnavailable();
    const now = c.get('now')();
    const profile = await vatDetailedProfileOf(store, organization);
    const period = vatPeriodOfMonths(profile.kind, profile.issuer?.country ?? null, claims.from?.slice(0, 7) ?? '', claims.to.slice(0, 7));
    const offer = vatDetailedOffer(profile, period?.key === claims.vatPeriod ? period : null, todayIn(organization.timezone, now));
    if (!offer.ok) throw downloadUnavailable();
    const file = await buildVatDetailed(store, profile, offer.period, now);
    // MUT-2890: what this file put on its input lines, written before the download row that says it is there.
    await baseStore.audit.append({
      organizationId: organization.id,
      // No person on it: deleting an account empties the metadata of that person's rows, and the row below says who.
      actorType: 'SYSTEM',
      actorId: null,
      action: VAT_DOWNLOAD_LINES,
      entityType: 'organization',
      entityId: organization.id,
      metadata: { period: offer.period.key, startDate: offer.period.startDate, endDate: offer.period.endDate, inputExpenseIds: file.inputExpenseIds },
      requestId: c.get('requestId'),
    });
    await baseStore.audit.append({
      organizationId: organization.id,
      actorType: 'USER',
      actorId: claims.sub,
      action: VAT_DOWNLOADED,
      entityType: 'organization',
      entityId: organization.id,
      metadata: { type: claims.type, kind: claims.kind, period: offer.period.key, sales: file.sales, inputs: file.inputs, excluded: file.excluded, lines: true },
      requestId: c.get('requestId'),
    });
    c.header('Content-Disposition', contentDisposition(file.filename));
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Excluded-Expenses', String(file.excluded));
    c.header('Content-Type', PCN874_MIME);
    c.header('Content-Length', String(file.bytes.byteLength));
    release();
    return c.body(file.bytes as Uint8Array<ArrayBuffer>, 200);
  }

  /**
   * MUT-1170 (ADR-277's archive rule): the signed original as kept, else a copy (העתק) rendered and signed for the zip,
   * one at a time. After one signing failure no more are tried (an outage would stall every document): the rest without
   * an original are listed missing. Without a signer, the same.
   */
  function issuedFiles(c: Context<AppEnv>, organization: Organization, issued: readonly IssuedLine[]): (line: IssuedLine) => Promise<IssuedPdfFile | null> {
    const pdf = options.issuedPdf;
    const copy = pdf?.sign ? issuedCopier(store, { ...pdf, sign: pdf.sign }, organization.id, issued) : null;
    let signing = copy !== null;
    return async ({ document: doc }) => {
      const original = await store.issuing.getOriginalPdf(organization.id, doc.id);
      if (original) return { bytes: original.bytes, print: 'original' };
      if (!signing || !copy) return null;
      try {
        return { bytes: await copy(doc, c.get('now')()), print: 'copy' };
      } catch (error) {
        // A failure to render is this document's alone; only the signer's stops the others.
        if (!(error instanceof SigningFailed)) throw error;
        signing = false;
        pdf?.signingFailed?.({ organizationId: organization.id, documentId: doc.id, error: error.cause });
        return null;
      }
    };
  }

  /**
   * MUT-2800: the files of one selection zip, as produced copies. Someone who may issue gives an original that never went
   * out as the original (made and kept here if it never was); everything else is a copy, certified if asked. An accountant
   * gets copies only and leaves originals to the business. Written on the unguarded store (the stream's is read-only).
   */
  function selectionHandout(c: Context<AppEnv>, organization: Organization, who: { userId: string; mayIssue: boolean; mark: 'COPY' | 'CERTIFIED_COPY'; lang: 'ar' | 'en' | 'he' }) {
    const pdf = options.issuedPdf;
    let signing = Boolean(pdf?.sign);
    /** Documents whose original this zip is the one carrying. */
    const taken: string[] = [];
    const record = async (doc: IssuedDocumentRecord) => {
      const made = await baseStore.issuing.recordCopy(organization.id, doc.id, { producedByUserId: who.userId, channel: 'DOWNLOAD', mark: who.mark, keepOwed: !who.mayIssue }, c.get('now')());
      return made?.copyIndex ?? null;
    };
    /** Rendered and signed; null once the signer has failed (an outage would stall every document). */
    const make = async (doc: IssuedDocumentRecord, mark: CopyMark): Promise<Uint8Array | null> => {
      if (!signing || !pdf?.sign) return null;
      const rendered = await renderIssuedCopy(store, pdf, pdf.render, doc, mark, c.get('now')());
      try {
        return await pdf.sign(doc, rendered, c.get('now')(), { original: mark === 'ORIGINAL' });
      } catch (error) {
        signing = false;
        pdf.signingFailed?.({ organizationId: organization.id, documentId: doc.id, error });
        return null;
      }
    };
    const file = async ({ document: doc, path }: IssuedLine): Promise<IssuedPdfFile | null> => {
      const certified = who.mark === 'CERTIFIED_COPY' && afterIssueOf(doc.jurisdiction)?.certifiedCopy.mayProduce(doc.docType) === true;
      const mark = certified && who.mayIssue ? 'CERTIFIED_COPY' : 'COPY';
      // MUT-2800: where there is a choice, the file's name says which it is.
      const named = (kind: 'ORIGINAL' | 'COPY' | 'CERTIFIED_COPY') => {
        const rules = afterIssueOf(doc.jurisdiction);
        return rules ? { path: path.replace(/\.pdf$/, ` - ${kind === 'CERTIFIED_COPY' ? rules.certifiedCopy.words[who.lang] : copyWord(who.lang, kind)}.pdf`) } : {};
      };
      const original = (bytes: Uint8Array): IssuedPdfFile => ({ bytes, print: 'original', ...named('ORIGINAL') });
      const state = (await store.issuing.originalsOf(organization.id, [doc.id])).get(doc.id);
      if (state && !(state.undelivered && who.mayIssue)) {
        const bytes = await make(doc, mark);
        if (!bytes) return null;
        const index = await record(doc);
        return index === null ? null : { bytes, print: 'copy', ...named(mark) };
      }
      if (state) {
        const index = await record(doc);
        if (index === null) return null;
        if ((await store.issuing.copyMarkOf(organization.id, doc.id, index)) === 'ORIGINAL') {
          taken.push(doc.id);
          return original((await store.issuing.getOriginalPdf(organization.id, doc.id))!.bytes);
        }
        // Another download took it first.
        const bytes = await make(doc, mark);
        return bytes ? { bytes, print: 'copy', ...named(mark) } : null;
      }
      const bytes = await make(doc, who.mayIssue ? 'ORIGINAL' : mark);
      if (!bytes) return null;
      const index = await record(doc);
      if (index === null) return null;
      if (!who.mayIssue) return { bytes, print: 'copy', ...named(mark) };
      const kept = await baseStore.issuing.keepOriginalPdf(organization.id, doc.id, { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), copyIndex: index }, c.get('now')());
      if (!kept) return null;
      if (kept.copyIndex === index) {
        taken.push(doc.id);
        return original(kept.bytes);
      }
      const copy = await make(doc, mark);
      return copy ? { bytes: copy, print: 'copy', ...named(mark) } : null;
    };
    return {
      file,
      broke: async () => {
        if (taken.length > 0) await baseStore.issuing.markOriginalsUndelivered(organization.id, taken, c.get('now')());
      },
    };
  }

  async function stream(c: Context<AppEnv>, body: { ticket: string; viewerToken?: string | undefined }): Promise<Response> {
    const now = c.get('now')();
    const claims = verifyTicket(settings.pepper, body.ticket, now);
    if (!claims || (claims.kind === 'link' && !options.shareLinks)) throw downloadUnavailable();
    if (!services.usedTickets.claim(claims.n, claims.exp, now)) throw downloadUnavailable();
    // Before any read: nothing below may write, whoever asked.
    c.set('storeGuard', periodDownloadStoreGuard(claims.kind));
    const { organization, shareLinkId, uploadsOnlyBy, noExpenses, role } = await recheckAccess(claims, { store: baseStore, pepper: settings.pepper, accountantAccess: options.accountantAccess, accountantOffice: c.get('accountantOffice') ?? false, ...(options.accountantPlan ? { accountantPlan: options.accountantPlan } : {}), viewerToken: body.viewerToken ?? null, moneyRights: c.get('malafatMoneyRights') === true, now });
    // MUT-1336: a selection is a person's, never a link's, and a role with no access to the profile's expenses has none.
    if (claims.type === SELECTION_TYPE && (claims.kind === 'link' || noExpenses)) throw downloadUnavailable();
    // MUT-1323: the detailed VAT report is a person's who sees all the profile's expenses, while the flag is on.
    if (claims.type === VAT_DETAILED_TYPE && (!options.vatDetailed || claims.kind === 'link' || noExpenses || uploadsOnlyBy !== null)) throw downloadUnavailable();
    if (claims.type !== 'report' && claims.type !== ISSUED_SELECTION_TYPE && claims.type !== VAT_DETAILED_TYPE && !options.storage) throw new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'Attachments are not configured on this deployment (ATTACHMENTS_BUCKET)');
    const release = services.slots.tryAcquire();
    if (!release) throw rateLimited(c, PERIOD_DOWNLOAD_POLICY.busyRetryAfterSeconds, 'Too many downloads on this server right now; retry shortly');
    try {
      if (claims.type === ISSUED_SELECTION_TYPE) return await respondIssuedSelection(c, claims, organization, role, release);
      if (claims.type === VAT_DETAILED_TYPE) return await respondVatDetailed(c, claims, organization, release);
      if (claims.type === SELECTION_TYPE) return await respondSelection(c, claims, organization, uploadsOnlyBy, release);
      return await respond(c, claims as PeriodClaims, organization, shareLinkId, release);
    } catch (error) {
      release();
      throw error;
    }
  }

  /**
   * MUT-1336 (ADR-248 addendum): a selection of the receipts library. The rows are read again, under the caller's own
   * view (a submitter's only their uploads), and the caps again, so a race can't grow the zip; a receipt deleted since the
   * mint is simply not there. A file not scanned clean is never read: the index lists it `missing`, as the period zip does.
   */
  async function respondSelection(c: Context<AppEnv>, claims: TicketClaims, organization: Organization, uploadsOnlyBy: string | null, release: () => void): Promise<Response> {
    const { rows, matching } = await selectionRows(store, organization.id, { ids: claims.ids, filter: claims.filter }, { uploadedByUserId: uploadsOnlyBy ?? undefined });
    const scanning = options.scanning !== false;
    const plan = (() => {
      try {
        return planSelection(rows, matching, scanning, { maxFiles: SELECTION_MAX_FILES, maxBytes: services.limits.maxReceiptBytes });
      } catch (error) {
        if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') throw downloadUnavailable();
        throw error;
      }
    })();
    const ordered = [...plan.files, ...rows.filter((r) => !plan.files.includes(r))];
    const paths = selectionPaths(ordered);
    const files = ordered.map((row) => {
      const path = paths.get(row.id)!;
      return {
        receipt: { id: row.id, expenseId: row.expenseId ?? '', mimeType: row.mimeType, sizeBytes: row.sizeBytes, storageKey: row.storageKey, createdAt: row.createdAt, ...(row.scanStatus ? { scanStatus: row.scanStatus } : {}), ...(row.objectGeneration !== undefined ? { objectGeneration: row.objectGeneration } : {}), name: path.slice('receipts/'.length), path },
        cells: selectionIndexCells(row, path, claims.lang),
      };
    });
    const requestId = c.get('requestId');
    await baseStore.audit.append({
      organizationId: organization.id,
      actorType: 'USER',
      actorId: claims.sub,
      action: 'period.downloaded',
      entityType: 'organization',
      entityId: organization.id,
      metadata: { type: claims.type, kind: claims.kind, mode: claims.ids ? 'ids' : 'filter', receiptFiles: plan.files.length, skipped: rows.length - plan.files.length },
      requestId,
    });
    c.header('Content-Disposition', contentDisposition(selectionFilename(claims.filter, todayIn(organization.timezone, c.get('now')()), files.length)));
    c.header('X-Content-Type-Options', 'nosniff');
    const zip = selectionZip(files, selectionIndexHeaders(claims.lang), {
      storage: options.storage!,
      scanning,
      onMissing: (missing) => logger.error({ requestId, organizationId: organization.id, missing }, 'receipts selection: receipts missing from the bucket'),
    });
    const body = pullStream(zip, {
      onError: (error) => logger.error({ err: error, requestId }, 'receipts selection failed mid-stream'),
      onCancel: () => logger.info({ requestId }, 'receipts selection cancelled'),
      onSettled: release,
    });
    c.header('Content-Type', ZIP_MIME);
    return c.body(body, 200);
  }

  /**
   * MUT-1636: a selection of issued documents. Read again under the caller's own access (a person's, never a link's or a
   * delegated grant's, on a profile that still issues), then streamed. MUT-2800: each file is a produced copy, recorded
   * like the single download's (issued-selection.ts); an original that went out is never handed out again, unless this
   * zip breaks off, when the originals it took are owed again. A document deleted since the mint is simply not there.
   */
  async function respondIssuedSelection(c: Context<AppEnv>, claims: TicketClaims, organization: Organization, role: MembershipRole | null, release: () => void): Promise<Response> {
    if (claims.kind === 'link' || claims.gid || !(await invoicingOn(baseStore, organization, c.get('invoicingForAll'), c.get('malafatFirmIssuing'))) || (!c.get('malafatFirmIssuing') && (await profileWriterOf(baseStore, organization.id)) === 'MALAFAT')) throw downloadUnavailable();
    const now = c.get('now')();
    const documents = await (async () => {
      if (claims.ids) return (await Promise.all(claims.ids.map((id) => store.issuing.getById(organization.id, id)))).filter((d): d is IssuedDocumentRecord => d !== null);
      const resolved = await resolveIssuedFilter(store, organization, (claims.issuedFilter ?? {}) as IssuedSelectionFilter, todayIn(organization.timezone, now), ISSUED_ZIP_MAX_FILES);
      if (resolved.capped) throw downloadUnavailable();
      return resolved.documents;
    })();
    if (documents.length === 0) throw downloadUnavailable();
    const lines = issuedSelectionLines(documents, claims.lang);
    const requestId = c.get('requestId');
    await baseStore.audit.append({
      organizationId: organization.id,
      actorType: 'USER',
      actorId: claims.sub,
      action: 'period.downloaded',
      entityType: 'organization',
      entityId: organization.id,
      metadata: { type: claims.type, kind: claims.kind, mode: claims.ids ? 'ids' : 'filter', issuedFiles: lines.length },
      requestId,
    });
    const word = { ar: 'مستندات', he: 'מסמכים', en: 'Documents' }[claims.lang];
    c.header('Content-Disposition', contentDisposition(`${word} ${todayIn(organization.timezone, now)}.zip`));
    c.header('X-Content-Type-Options', 'nosniff');
    const handout = selectionHandout(c, organization, { userId: claims.sub, mayIssue: claims.kind === 'member' && canIssueOn(organization, claims.sub, role), mark: claims.mark ?? 'COPY', lang: claims.lang });
    const zip = issuedSelectionZip(lines, {
      issuedPdf: handout.file,
      onMissing: (missing) => logger.error({ requestId, organizationId: organization.id, missing }, 'documents selection: documents could not be produced'),
    });
    const owedAgain = () => void handout.broke().catch((err: unknown) => logger.error({ err, requestId, organizationId: organization.id }, 'documents selection: originals could not be marked as not delivered'));
    const body = pullStream(zip, {
      onError: (error) => {
        logger.error({ err: error, requestId }, 'documents selection failed mid-stream');
        owedAgain();
      },
      onCancel: () => {
        logger.info({ requestId }, 'documents selection cancelled');
        owedAgain();
      },
      onSettled: release,
    });
    c.header('Content-Type', ZIP_MIME);
    return c.body(body, 200);
  }

  async function respond(c: Context<AppEnv>, claims: PeriodClaims, organization: Organization, shareLinkId: string | null, release: () => void): Promise<Response> {
    const range = { from: claims.from, to: claims.to };
    const rows = await collectRows(store, organization, range, new Date(claims.asOf), claims.lang, { scope: claims.type, forLink: claims.kind === 'link', invoicingForAll: c.get('invoicingForAll'), malafatFirmIssuing: c.get('malafatFirmIssuing'), clientIdentity: c.get('clientIdentity') });
    const issued = (await issuedStillReadable(c, claims, organization)) ? await collectIssued(store, organization.id, range, new Date(claims.asOf), claims.lang) : [];
    const requestId = c.get('requestId');
    const receiptFiles = rows.expenses.reduce((n, line) => n + line.receipts.length, 0);
    await baseStore.audit.append({
      organizationId: organization.id,
      actorType: claims.kind === 'link' ? 'SYSTEM' : 'USER',
      actorId: claims.kind === 'link' ? null : claims.sub,
      action: 'period.downloaded',
      entityType: 'organization',
      entityId: organization.id,
      metadata: {
        type: claims.type,
        kind: claims.kind,
        from: claims.from,
        to: claims.to,
        rows: rows.expenses.length + rows.income.length,
        ...(claims.type !== 'report' && { receiptFiles }),
        ...(claims.type === 'documents' && { issuedFiles: issued.length }),
        ...(shareLinkId && { shareLinkId }),
      },
      requestId,
    });
    c.header('Content-Disposition', contentDisposition(downloadFilename(claims.type, organization.name, range)));
    c.header('X-Content-Type-Options', 'nosniff');
    if (claims.type === 'report') {
      const bytes = buildReport(rows);
      release();
      c.header('Content-Type', XLSX_MIME);
      c.header('Content-Length', String(bytes.byteLength));
      return c.body(bytes as Uint8Array<ArrayBuffer>, 200);
    }
    const zip =
      claims.type === 'documents'
        ? documentsZip(rows, issued, {
            storage: options.storage!,
            scanning: options.scanning !== false,
            issuedPdf: issuedFiles(c, organization, issued),
            onMissing: (missing) => logger.error({ requestId, organizationId: organization.id, missing: missing.receipts, missingIssued: missing.issued }, 'period download: files missing from the documents zip'),
          })
        : receiptsZip(rows, {
            storage: options.storage!,
            scanning: options.scanning !== false,
            onMissing: (missing) => logger.error({ requestId, organizationId: organization.id, missing }, 'period download: receipts missing from the bucket'),
          });
    const stream = pullStream(zip, {
      onError: (error) => logger.error({ err: error, requestId }, 'period download failed mid-stream'),
      onCancel: () => logger.info({ requestId }, 'period download cancelled'),
      onSettled: release,
    });
    c.header('Content-Type', ZIP_MIME);
    return c.body(stream, 200);
  }

  return app;
}
