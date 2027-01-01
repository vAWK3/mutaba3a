import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { ownerIsClosing } from '../access/owner-closing.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { lazyPostingOf, requireScope, sessionAuth, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp, sessionDigest } from '../auth/sessions.js';
import { ApiError } from '../errors.js';
import { DOCUMENT_LANGUAGES, type DocumentLanguage } from '../issuing/labels.js';
import type { Currency } from '../money.js';
import { notOwner, ownsProfile } from '../personal-profile.js';
import type { RateLimiter } from '../rate-limit.js';
import type { CustomerRecord, LedgerStore, Organization, StatementLinkRecord, BrandPageLayout } from '../repositories/ports.js';
import { CurrencySchema, CustomerIdParamSchema, ErrorEnvelopeSchema, IsoDateSchema } from '../schemas.js';
import { buildStatement, type StatementPage, type StatementView } from '../statements/build.js';
import {
  canRestore,
  ensureLiveLink,
  isStatementLinkToken,
  LIVE_PAGE_MAX_LINES,
  MAX_STATEMENT_PDF_LINES,
  statementLinkOff,
  statementLinkToken,
  statementLinkUnavailable,
  statementLinkUrl,
} from '../statements/links.js';
import { statementViewModel, STATEMENT_LAYOUTS, type StatementLayout, type StatementPdfInput } from '../statements/pdf/model.js';
import type { StatementPdfRenderer } from '../statements/pdf/render.js';
import type { StatementLineTags } from '../statements/tags.js';
import { tagsFor } from './customers.js';
import { chequeRefsFor, type StatementChequeRef } from '../statements/cheque-refs.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import type { ServerEvents } from '../analytics/server-events.js';
import { grantedOnProfile } from '../feature-grants.js';
import { isBusinessProfile } from '../personal-profile.js';
import { daysSinceSentBucket, payPageOpenThrottle, type PayPageOpenThrottle } from '../pay-methods/events.js';
import { payFactsOf, resolvePayMethods, servedPayMethods, type PublicPayMethod } from '../pay-methods/resolve.js';
import { OLD_LINKS_SHOW_NONE } from '../pay-methods/rules.js';
import { recordPayOnLink, waysToPayApply } from '../pay-methods/send.js';
import { LiveStatementPaySchema, PayEventRequestSchema } from '../pay-methods/schemas.js';
import { isReviewers, silenceThisCall } from '../reviewers.js';

/**
 * MUT-665: print, save or send a client's statement. The PDF ("for the client" or "for the accountant") is computed
 * per request from the ledger card's own build, never stored. A live statement link is a public, read-only page of one
 * client's statement in one currency (one live link per client and currency), owner-managed, opened through the token
 * in the URL's fragment. Hosted only (pdfmake isn't in the signed-out portal), so outside PORTAL_ROUTES.
 */

export interface StatementRouteOptions {
  /** The guarded store: the statement's rows, the links an owner manages, the live link for the QR. */
  store: LedgerStore;
  /** The store beneath the guard: the letterhead (printed on every statement, like an issued document) and the public page. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  render: StatementPdfRenderer;
  /** Creates per owner (STATEMENT_LINK_CREATE_POLICY). */
  createLimiter: RateLimiter;
  /** Requests per client address on the public page and its PDF (STATEMENT_LINK_VIEW_IP_POLICY). */
  viewIpLimiter: RateLimiter;
  /** MUT-2274: the page's beacon events (`pay_page_opened`, `pay_method_used`); none when absent. */
  events?: ServerEvents;
  /** MUT-2274: `pay_page_opened` once per link per 30 minutes; a fresh one per app when absent. */
  payOpenThrottle?: PayPageOpenThrottle;
}

/** The visitor's routes: public, POST only (the token travels in the body, never in a URL a log keeps). */
export const STATEMENT_LINK_PUBLIC_ROUTES: ReadonlySet<string> = new Set(['POST /v1/statement-links/view', 'POST /v1/statement-links/pdf', 'POST /v1/statement-links/pay-event']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const PRINTERS = [{ apiKey: [] }, { session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const pdfResponse = { description: 'The PDF', content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } } };

const LanguageSchema = z.enum(DOCUMENT_LANGUAGES).openapi('StatementLanguage', { description: 'he | ar | en. Hebrew prints here even though neither app has a Hebrew interface (D17).' });

const StatementPdfRequestSchema = z
  .object({
    layout: z.enum(STATEMENT_LAYOUTS).openapi({ description: 'CLIENT: A4 portrait with the letterhead, balance box and note. ACCOUNTANT: A4 landscape, every column, the QR to the live link when one exists, a checked-by line.' }),
    currency: CurrencySchema,
    from: IsoDateSchema.optional().openapi({ description: 'Lines before this date fold into the opening balance.' }),
    to: IsoDateSchema.optional().openapi({ description: 'Lines after this date are left out.' }),
    language: LanguageSchema,
    note: z.string().max(500).optional().openapi({ description: 'A note to the client, printed on the CLIENT layout only; never on the public PDF.' }),
  })
  .openapi('StatementPdfRequest');

const StatementLinkSchema = z
  .object({
    id: z.string().uuid(),
    currency: CurrencySchema,
    language: LanguageSchema,
    url: z.string().url().openapi({ description: 'The link to share; the same every time it is read (the token is derived, never stored).' }),
    createdAt: z.string().datetime(),
    openCount: z.number().int(),
    lastOpenedAt: z.string().datetime().nullable(),
  })
  .openapi('StatementLink');

const CreateStatementLinkRequestSchema = z
  .object({
    currency: CurrencySchema,
    language: LanguageSchema,
    payMethodIds: z
      .array(z.string().uuid())
      .max(6)
      .nullable()
      .optional()
      .openapi({ description: 'MUT-2275. This send’s ticked ways to pay (ids from /v1/pay-methods); `[]` shows none, null follows the customer, then the business. Naming the key makes the call a send; absent, it only makes or gets the link. Ignored while HOW_TO_PAY is off.' }),
  }).openapi('CreateStatementLinkRequest');
const StatementLinkIdParamSchema = z.object({ linkId: z.string().uuid() });
const StatementLinkTokenRequestSchema = z.object({ token: z.string().min(1).max(64) }).openapi('StatementLinkTokenRequest');

const LiveStatementSchema = z
  .object({
    language: LanguageSchema,
    business: z.object({ name: z.string(), idLine: z.string().nullable(), address: z.string().nullable(), logo: z.string().nullable().openapi({ description: 'A data: URL of the business logo, when it has one.' }) }),
    client: z.object({ name: z.string() }),
    currency: CurrencySchema,
    asOf: IsoDateSchema,
    opening: z.string(),
    closing: z.string().openapi({ description: 'The balance, always positive; `inCredit` says the direction.' }),
    inCredit: z.boolean(),
    truncatedBefore: z.boolean().openapi({ description: `Only the latest ${LIVE_PAGE_MAX_LINES} movements are listed; the opening balance carries the earlier ones.` }),
    lines: z.array(z.object({ date: z.string(), movement: z.string(), document: z.string(), debit: z.string(), credit: z.string(), balance: z.string() })),
    pay: LiveStatementPaySchema.nullable().optional().openapi({
      description:
        'MUT-2274: the ways to pay the last send of this link chose, live and complete now. Absent while HOW_TO_PAY is off (and the owner holds no `how_to_pay` grant); null when none resolve. Bank details and the payment link only within 60 days of the last send.',
    }),
  })
  .openapi('LiveStatement');

const unavailable = errorResponse('NOT_FOUND, details.reason STATEMENT_LINK_UNAVAILABLE: unknown token, archived client, or a closed or closing account');
const off = errorResponse('STATEMENT_LINK_OFF: the owner turned this link off (the visitor sees the same page as for 404)');

export function statementRoutes(options: StatementRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, settings, render, createLimiter, viewIpLimiter } = options;
  const payOpenThrottle = options.payOpenThrottle ?? payPageOpenThrottle();
  const app = new OpenAPIHono<AppEnv>();
  const linkUrl = (c: Context<AppEnv>, link: StatementLinkRecord) => statementLinkUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), statementLinkToken(settings.pepper, link.id));
  const serializeLink = (c: Context<AppEnv>, link: StatementLinkRecord) => ({
    id: link.id,
    currency: link.currency as Currency,
    language: link.language as DocumentLanguage,
    url: linkUrl(c, link),
    createdAt: link.createdAt.toISOString(),
    openCount: link.openCount,
    lastOpenedAt: link.lastOpenedAt?.toISOString() ?? null,
  });

  function pdf(c: Context<AppEnv>, bytes: Uint8Array, filename: string) {
    return c.body(new Uint8Array(bytes), 200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${filename}"`, 'cache-control': 'no-store' });
  }

  function rateLimited(c: Context<AppEnv>, retryAfterSeconds: number, message: string): ApiError {
    c.header('Retry-After', String(retryAfterSeconds));
    return new ApiError('RATE_LIMITED', message, { retryAfterSeconds });
  }

  /** An owner gate: links are the owner's choice to publish; an accountant (no membership role) is refused. */
  function ownerOf(c: Context<AppEnv>) {
    const auth = sessionAuth(c);
    if (!ownsProfile(auth.organization, auth.user.id, auth.membershipRole)) throw notOwner();
    return auth;
  }

  async function customerOf(s: LedgerStore, organizationId: string, customerId: string): Promise<CustomerRecord> {
    const customer = await s.customers.getById(organizationId, customerId);
    if (!customer) throw new ApiError('NOT_FOUND', 'No such customer');
    return customer;
  }

  /** The statement page and its document tags, the ledger card's own build; null cursor, every line up to `limit`. */
  async function statementOf(c: Context<AppEnv>, s: LedgerStore, organization: Organization, customerId: string, currency: Currency, view: StatementView, limit: number): Promise<{ page: StatementPage; tags: Map<string, StatementLineTags> | undefined; cheques: Map<string, StatementChequeRef> }> {
    const sources = await s.receivables.statementSources(organization.id, customerId, currency);
    const page = buildStatement(sources, view, { limit, cursor: null });
    const tags = await tagsFor(s, organization, customerId, currency, page.lines, c.get('invoicingForAll') ?? false, c.get('malafatFirmIssuing') ?? false);
    const cheques = await chequeRefsFor(s, organization.id, page.lines);
    return { page, tags, cheques };
  }

  /** The letterhead: the business's invoicing details and current logo when set (MUT-646), else its name as type. */
  async function letterheadOf(organizationId: string) {
    const [issuer, setup] = await Promise.all([baseStore.issuing.getIssuer(organizationId), baseStore.issuing.getSetup(organizationId)]);
    const logo = setup?.logoId ? ((await baseStore.issuing.getLogo(organizationId, setup.logoId))?.bytes ?? null) : null;
    return { issuer, logo };
  }

  /** MUT-646 (as the issued documents): a logo the engine can't draw costs the logo, never the statement. */
  async function renderWithLogo(input: StatementPdfInput, pageLayout: BrandPageLayout | null): Promise<Buffer> {
    if (!input.logo) return render(input, pageLayout);
    try {
      return await render(input, pageLayout);
    } catch {
      return render({ ...input, logo: null }, pageLayout);
    }
  }

  /** MUT-2299 (ADR-700 d1): statements are made on demand, so they read the profile's CURRENT layout (no snapshot); only while PAGE_LAYOUT is on and the profile customised it, else null (today's statement). */
  async function pageLayoutOf(c: Context<AppEnv>, organizationId: string): Promise<BrandPageLayout | null> {
    if (!c.get('pageLayout')) return null;
    const brand = await baseStore.businessBrand.get(organizationId);
    return brand?.pageLayoutCustomised ? brand.pageLayout : null;
  }

  const filenameOf = (customer: CustomerRecord, view: StatementView) => {
    const slug = customer.name.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 40) || 'client';
    return `statement-${slug}-${(view.to ?? view.asOf).slice(0, 7)}.pdf`;
  };

  // ---- the PDF -------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/statement/pdf',
      tags: ['Customers'],
      summary: "A client's statement as a PDF: for the client or for the accountant",
      description: `MUT-665. The ledger card's statement (GET /v1/customers/{customerId}/statement) for a period and currency, so its figures match by construction. Hebrew, Arabic and English, fonts embedded, page x of y, the table header repeated on every page, "not a tax document". The ACCOUNTANT layout prints the QR to the live link for this client and currency only when one exists; printing never creates a link. Over ${MAX_STATEMENT_PDF_LINES} lines: 422 STATEMENT_TOO_LONG. POST because of the note; nothing is recorded.`,
      security: PRINTERS,
      middleware: [requireScope('payments:read')] as const,
      request: { params: CustomerIdParamSchema, body: jsonBody(StatementPdfRequestSchema) },
      responses: { 200: pdfResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const body = c.req.valid('json');
      if (body.from && body.to && body.from > body.to) throw validationError('PERIOD_INVALID', 'from must not be after to', { field: 'from' });
      const now = c.get('now')();
      const asOf = todayFor(organization, now);
      const customer = await customerOf(store, organization.id, c.req.valid('param').customerId);
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, asOf, now, posting.actor);
      const view: StatementView = { asOf, timezone: organization.timezone, from: body.from ?? null, to: body.to ?? null, projectId: null };
      const { page, tags, cheques } = await statementOf(c, store, organization, customer.id, body.currency, view, MAX_STATEMENT_PDF_LINES + 1);
      if (page.lines.length > MAX_STATEMENT_PDF_LINES) throw new ApiError('STATEMENT_TOO_LONG', 'This statement is too long to print; pick a shorter period', { limit: MAX_STATEMENT_PDF_LINES });
      const layout: StatementLayout = body.layout;
      const live = layout === 'ACCOUNTANT' ? await store.statementLinks.findLive(organization.id, customer.id, body.currency) : null;
      const { issuer, logo } = await letterheadOf(organization.id);
      const bytes = await renderWithLogo({
        layout,
        language: body.language,
        currency: body.currency,
        view,
        page,
        tags,
        cheques,
        customer,
        organizationName: organization.name,
        issuer,
        logo,
        note: body.note ?? null,
        qrUrl: live ? linkUrl(c, live) : null,
        printedAt: now,
      }, await pageLayoutOf(c, organization.id));
      return pdf(c, bytes, filenameOf(customer, view));
    },
  );

  // ---- the owner's links ---------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/statement-links',
      tags: ['Customers'],
      summary: "The client's live statement links, one per currency at most",
      description: 'MUT-665. Owner only: an accountant or another member gets 403 READ_ONLY_PROFILE (NOT_OWNER), and the apps hide the section.',
      security: SESSION_ONLY,
      request: { params: CustomerIdParamSchema },
      responses: { 200: { description: 'The live links', content: { 'application/json': { schema: z.object({ links: z.array(StatementLinkSchema) }) } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      // Look up first, then ask for ownership: a missing client is 404 for everyone (the profile's other routes answer in this order).
      const customer = await customerOf(store, sessionAuth(c).organization.id, c.req.valid('param').customerId);
      const { organization } = ownerOf(c);
      const links = await store.statementLinks.listLive(organization.id, customer.id);
      return c.json({ links: links.map((l) => serializeLink(c, l)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/customers/{customerId}/statement-links',
      tags: ['Customers'],
      summary: 'Make a live statement link for the client in one currency, or get the one that exists',
      description: 'MUT-665 (D23). One live link per client and currency: 201 when made, 200 with the live one when it exists. Anyone with the link can open the statement until the owner turns it off. Owner only. MUT-2275: while HOW_TO_PAY is on (or the owner holds the grant) on a business profile, a call that carries `payMethodIds` (null follows the customer, then the business) is the send: it stores `payMethodIds` (this send’s ticks, else the customer’s, else the business’s ways), the page language and the 60-day window on the link.',
      security: SESSION_ONLY,
      request: { params: CustomerIdParamSchema, body: jsonBody(CreateStatementLinkRequestSchema) },
      responses: {
        200: { description: 'The live link that already exists', content: { 'application/json': { schema: StatementLinkSchema } } },
        201: { description: 'Made', content: { 'application/json': { schema: StatementLinkSchema } } },
        ...notFoundResponse,
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const { organization, user } = ownerOf(c);
      const body = c.req.valid('json');
      const customer = await customerOf(store, organization.id, c.req.valid('param').customerId);
      const now = c.get('now')();
      const budget = await createLimiter.check(`statement-link-create:${user.id}`, now);
      if (!budget.allowed) throw rateLimited(c, budget.retryAfterSeconds, 'Too many links; try again later');
      const result = await ensureLiveLink(store, settings.pepper, { organizationId: organization.id, customerId: customer.id, currency: body.currency, language: body.language, userId: user.id, at: now });
      // MUT-2275: a call that names `payMethodIds` (null = follow the customer, then the business) is a send: this send's ways to pay and language go onto the link (the latest send wins). Without the key it only makes or gets the link.
      if (body.payMethodIds !== undefined && (await waysToPayApply(store, organization, c.get('howToPay')))) await recordPayOnLink(store, organization, result.link, { requested: body.payMethodIds, language: body.language, now });
      return c.json(serializeLink(c, result.link), result.kind === 'created' ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/statement-links/{linkId}',
      tags: ['Customers'],
      summary: 'Turn a live statement link off',
      description: 'MUT-665. The link then answers 410 STATEMENT_LINK_OFF; its visitor sees the calm "no longer active" page. Undo within 10 minutes with POST …/restore. Owner only.',
      security: SESSION_ONLY,
      request: { params: StatementLinkIdParamSchema },
      responses: { 200: { description: 'Turned off', content: { 'application/json': { schema: StatementLinkSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const found = await store.statementLinks.getById(sessionAuth(c).organization.id, c.req.valid('param').linkId);
      if (!found) throw new ApiError('NOT_FOUND', 'No live statement link');
      const { organization } = ownerOf(c);
      const link = await store.statementLinks.revoke({ organizationId: organization.id, id: c.req.valid('param').linkId, at: c.get('now')() });
      if (!link) throw new ApiError('NOT_FOUND', 'No live statement link');
      return c.json(serializeLink(c, link), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/statement-links/{linkId}/restore',
      tags: ['Customers'],
      summary: 'Undo turning a statement link off',
      description: 'MUT-665. Within 10 minutes of turning it off, and only while no newer live link exists for that client and currency (else 409 CONFLICT, details.reason STATEMENT_LINK_REPLACED). After 10 minutes: 409, details.reason RESTORE_WINDOW_PASSED. Owner only.',
      security: SESSION_ONLY,
      request: { params: StatementLinkIdParamSchema },
      responses: {
        200: { description: 'On again, the same link', content: { 'application/json': { schema: StatementLinkSchema } } },
        409: errorResponse('CONFLICT, details.reason STATEMENT_LINK_REPLACED or RESTORE_WINDOW_PASSED'),
        ...notFoundResponse,
        ...validationResponse,
        ...errorResponses,
      },
    }),
    async (c) => {
      const id = c.req.valid('param').linkId;
      const link = await store.statementLinks.getById(sessionAuth(c).organization.id, id);
      if (!link || link.revokedAt === null) throw new ApiError('NOT_FOUND', 'No statement link to bring back');
      const { organization } = ownerOf(c);
      if (!canRestore(link, c.get('now')())) throw new ApiError('CONFLICT', 'This link was turned off more than 10 minutes ago; make a new one', { reason: 'RESTORE_WINDOW_PASSED' });
      const result = await store.statementLinks.restore({ organizationId: organization.id, id });
      if (result.kind === 'conflict') throw new ApiError('CONFLICT', 'A newer link for this client and currency is on; use that one', { reason: 'STATEMENT_LINK_REPLACED' });
      if (result.kind === 'gone') throw new ApiError('NOT_FOUND', 'No statement link to bring back');
      return c.json(serializeLink(c, result.link), 200);
    },
  );

  // ---- the visitor's page ---------------------------------------------------------------------------------------

  /**
   * Same origin (the portal's /s page is the one caller), the client address's budget before any lookup, then the
   * link: live, its client active, its owner not closing. noindex and no-store on every answer, refusals included.
   */
  async function openLink(c: Context<AppEnv>, token: string) {
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('Cache-Control', 'no-store');
    // MUT-2274: nothing about the page (its token is in the fragment anyway) leaves with a click on a payment link.
    c.header('Referrer-Policy', 'no-referrer');
    if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
    const now = c.get('now')();
    const ip = await viewIpLimiter.check(`statement-view-ip:${requestClientIp((name) => c.req.header(name), settings)}`, now);
    if (!ip.allowed) throw rateLimited(c, ip.retryAfterSeconds, 'Too many requests; wait a moment');
    if (!isStatementLinkToken(token)) throw statementLinkUnavailable();
    const link = await baseStore.statementLinks.findByTokenDigest(sessionDigest(settings.pepper, token));
    if (!link) throw statementLinkUnavailable();
    if (link.revokedAt !== null) throw statementLinkOff();
    const organization = await baseStore.organizations.getById(link.organizationId);
    if (!organization || (await ownerIsClosing(baseStore, organization))) throw statementLinkUnavailable();
    const customer = await baseStore.customers.getById(organization.id, link.customerId);
    if (!customer || customer.status !== 'ACTIVE') throw statementLinkUnavailable();
    return { link, organization, customer, now };
  }

  /**
   * MUT-2274: the ways to pay the page shows, or undefined while the flag is off for the profile (env or the owner's
   * grant). Business profiles only. The snapshot of the link's last send, kept to what is live and complete now.
   */
  async function payOf(c: Context<AppEnv>, link: StatementLinkRecord, organization: Organization, now: Date): Promise<PublicPayMethod[] | undefined> {
    if (!(await grantedOnProfile(baseStore, organization, c.get('howToPay'), 'how_to_pay'))) return undefined;
    if (!isBusinessProfile(organization)) return [];
    const [set, facts] = await Promise.all([baseStore.payMethods.get(organization.id), payFactsOf(baseStore, organization)]);
    if (set.methods.length === 0) return [];
    const customerChoice = link.payMethodIds == null && !OLD_LINKS_SHOW_NONE ? ((await baseStore.customerPayMethods.get(organization.id, link.customerId))?.payMethodIds ?? null) : null;
    return servedPayMethods({ link, methods: set.methods, facts, now, fallback: () => resolvePayMethods({ customer: customerChoice, methods: set.methods, facts }) });
  }

  /** The whole statement in the link's currency (D13), no period; the latest LIVE_PAGE_MAX_LINES with the opening carried. */
  async function liveStatementOf(c: Context<AppEnv>, organization: Organization, customer: CustomerRecord, currency: Currency, now: Date, maxLines: number) {
    const view: StatementView = { asOf: todayFor(organization, now), timezone: organization.timezone, from: null, to: null, projectId: null };
    const { page, tags, cheques } = await statementOf(c, baseStore, organization, customer.id, currency, view, MAX_STATEMENT_PDF_LINES + 1);
    if (page.lines.length <= maxLines) return { view, page, tags, cheques, truncated: false };
    const cut = page.lines.length - maxLines;
    const lines = page.lines.slice(cut);
    // The opening is the running balance just before the slice: never re-summed, so it always meets the first line shown.
    const openingMinor = page.lines[cut - 1]!.runningMinor;
    const totals = { debitMinor: lines.reduce((s, l) => s + l.debitMinor, 0n), creditMinor: lines.reduce((s, l) => s + l.creditMinor, 0n) };
    return { view, page: { ...page, openingMinor, totals, lines }, tags, cheques, truncated: true };
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/statement-links/view',
      tags: ['Statement links'],
      summary: 'The live statement a link opens',
      description: `MUT-665. Public, no sign-in. The token from the link's fragment, in the body. Every movement in the link's currency, the latest ${LIVE_PAGE_MAX_LINES} listed. Counts an open.`,
      security: [],
      request: { body: jsonBody(StatementLinkTokenRequestSchema) },
      responses: {
        200: { description: 'The statement', content: { 'application/json': { schema: LiveStatementSchema } } },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: unavailable,
        410: off,
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many requests from this address'),
      },
    }),
    async (c) => {
      const { link, organization, customer, now } = await openLink(c, c.req.valid('json').token);
      const language = link.language as DocumentLanguage;
      const currency = link.currency as Currency;
      const { view, page, tags, cheques, truncated } = await liveStatementOf(c, organization, customer, currency, now, LIVE_PAGE_MAX_LINES);
      const { issuer, logo } = await letterheadOf(organization.id);
      const vm = statementViewModel({ layout: 'CLIENT', language, currency, view, page, tags, cheques, customer, organizationName: organization.name, issuer, logo: null, note: null, qrUrl: null, printedAt: now });
      await baseStore.statementLinks.recordOpen({ id: link.id, at: now });
      const pay = await payOf(c, link, organization, now);
      const png = logo ? logo[0] === 0x89 : false;
      return c.json(
        {
          language,
          business: { name: vm.business.name, idLine: vm.business.idLine, address: vm.business.address, logo: logo ? `data:image/${png ? 'png' : 'jpeg'};base64,${Buffer.from(logo).toString('base64')}` : null },
          client: { name: customer.name },
          currency,
          asOf: view.asOf,
          opening: vm.opening,
          closing: vm.closingAmount,
          inCredit: page.closingMinor < 0n,
          truncatedBefore: truncated,
          lines: vm.lines.map((l) => ({ date: l.date, movement: l.movement, document: l.document, debit: l.debit, credit: l.credit, balance: l.balance })),
          ...(pay === undefined ? {} : { pay: pay.length > 0 ? { methods: pay } : null }),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/statement-links/pay-event',
      tags: ['Statement links'],
      summary: 'The statement page’s beacon: opened, or a way to pay used (MUT-2274)',
      description:
        'Public, no sign-in, through the page’s own guards (same origin, the address’s budget, the token). The page loads no analytics of its own: this records `pay_page_opened` (at most once per link per 30 minutes) or `pay_method_used` as server events, with no person, customer, name or amount. Never counts an open. `used` needs `method` and `action` (422). 404 where the page shows no ways to pay (HOW_TO_PAY off for the profile).',
      security: [],
      request: { body: jsonBody(PayEventRequestSchema) },
      responses: {
        204: { description: 'Recorded' },
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: unavailable,
        410: off,
        422: errorResponse('Validation failed'),
        429: errorResponse('Too many requests from this address'),
      },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const { link, organization, now } = await openLink(c, body.token);
      const pay = await payOf(c, link, organization, now);
      if (pay === undefined) throw statementLinkUnavailable();
      if (isReviewers(organization.id)) silenceThisCall();
      if (body.event === 'used') {
        if (!body.method || !body.action) throw validationError('MISSING_FIELD', 'method and action are required for a used event', { field: body.method ? 'action' : 'method' });
        options.events?.emit('pay_method_used', { method: body.method, action: body.action });
      } else if (payOpenThrottle.first(link.id, now)) {
        options.events?.emit('pay_page_opened', {
          methods_count: pay.length,
          has_bank: pay.some((m) => m.kind === 'BANK_TRANSFER'),
          has_pay_link: pay.some((m) => m.kind === 'PAY_LINK'),
          days_since_sent_bucket: daysSinceSentBucket(link.payDetailsUntil, now),
        });
      }
      return c.body(null, 204);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/statement-links/pdf',
      tags: ['Statement links'],
      summary: 'The live statement as a PDF',
      description: `MUT-665. Public, no sign-in. The CLIENT layout in the link's language, the whole statement, without any note. Over ${MAX_STATEMENT_PDF_LINES} lines: 422 STATEMENT_TOO_LONG.`,
      security: [],
      request: { body: jsonBody(StatementLinkTokenRequestSchema) },
      responses: {
        200: pdfResponse,
        403: errorResponse('CROSS_SITE_REQUEST'),
        404: unavailable,
        410: off,
        422: errorResponse('Validation failed, or STATEMENT_TOO_LONG'),
        429: errorResponse('Too many requests from this address'),
      },
    }),
    async (c) => {
      const { link, organization, customer, now } = await openLink(c, c.req.valid('json').token);
      const currency = link.currency as Currency;
      const { view, page, tags, cheques } = await liveStatementOf(c, organization, customer, currency, now, MAX_STATEMENT_PDF_LINES + 1);
      if (page.lines.length > MAX_STATEMENT_PDF_LINES) throw new ApiError('STATEMENT_TOO_LONG', 'This statement is too long to print', { limit: MAX_STATEMENT_PDF_LINES });
      const { issuer, logo } = await letterheadOf(organization.id);
      const bytes = await renderWithLogo({ layout: 'CLIENT', language: link.language as DocumentLanguage, currency, view, page, tags, cheques, customer, organizationName: organization.name, issuer, logo, note: null, qrUrl: null, printedAt: now }, await pageLayoutOf(c, organization.id));
      return pdf(c, bytes, filenameOf(customer, view));
    },
  );

  return app;
}
