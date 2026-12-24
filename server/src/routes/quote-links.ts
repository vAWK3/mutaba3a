import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import { featureOn, grantedOnProfile } from '../feature-grants.js';
import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';
import { todayFor, validationError } from '../agreements/compose.js';
import { ownerIsClosing } from '../access/owner-closing.js';
import { setupLinkOrigin } from '../auth/account-setup.js';
import { requireScope, sessionAuth, type AppEnv, type SessionSettings } from '../auth/middleware.js';
import { isSamePortalOrigin, requestClientIp, sessionDigest } from '../auth/sessions.js';
import { mailOffToken } from '../email/mail-off-token.js';
import type { Mailer } from '../email/ports.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import { ApiError } from '../errors.js';
import { deriveStates } from '../issuing/derive-states.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { acceptName, daysToAcceptBucket, serializeAcceptance, quoteContentHash, quoteLinkState, uaFamilyOf, type QuoteLinkEvents, type QuoteLinkState } from '../issuing/quote-accept.js';
import { CHANGE_NOTE_MAX, CHANGE_NOTE_MIN, CHANGE_REQUESTS_PER_ROUND, changeNote, roundBucketOf, type QuoteRoundRow } from '../issuing/quote-rounds.js';
import { isLinkToken, linkToken, linkUrl } from '../links/token.js';
import type { Logger } from '../logger.js';
import { formatMoney, type Currency } from '../money.js';
import { pushOwnersOf, type EventPush } from '../push/event-push.js';
import type { RateLimiter } from '../rate-limit.js';
import type { IssuedDocumentRecord, LedgerStore, Organization, QuoteAcceptanceRecord, QuoteChangeRequestRecord, QuoteLinkRecord } from '../repositories/ports.js';
import { ErrorEnvelopeSchema, IsoDateSchema, IssuedDocumentIdParamSchema, QuoteAcceptanceSchema } from '../schemas.js';
import { issuingProfileOf, renderIssuedWithLogo, type IssuedPdf } from './issuing.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-2010 (epic MUT-2005, ADR-655): a quote's public link, where the customer reads the quote and accepts it by typing a
 * name, and the owner's "Mark as accepted" for a yes given another way. Behind QUOTE_ACCEPT (with QUOTES): off, every
 * route here answers 404. Hosted only, outside PORTAL_ROUTES: a signed-out profile issues no quotes to link.
 *
 *   POST   /v1/issued-documents/{id}/accept-link   the quote's live link (made once; the same URL again after)
 *   DELETE /v1/issued-documents/{id}/accept-link   turns it off (a new one has a new token)
 *   POST   /v1/issued-documents/{id}/acceptance    Mark as accepted {name, acceptedOn}
 *   DELETE /v1/issued-documents/{id}/acceptance    its undo, while the quote has no conversion
 *   POST   /v1/quote-links/view|accept|pdf         the customer's page: public, POST only, the token in the body
 *   POST   /v1/quote-links/request-changes         MUT-2545: the customer asks for changes, with a short note
 *
 * MUT-2545 (ADR-764): one address follows the whole negotiation. A link made for any round opens the latest one, and only
 * that one is accepted or answered: the page says which quote it showed (`seen`), and the store decides under its lock.
 */
export interface QuoteLinkRouteOptions {
  /** The guarded store: the owner's routes. */
  store: LedgerStore;
  /** The store beneath the guard: the public page. */
  baseStore: LedgerStore;
  settings: SessionSettings;
  issuedPdf: IssuedPdf | null;
  /** Views per token per minute. */
  viewLimiter: RateLimiter;
  /** Accepts per token, and per client address (a keyed hash), per hour. */
  acceptLimiter: RateLimiter;
  /** Links made per person per hour. */
  createLimiter: RateLimiter;
  eventPush: EventPush;
  mailer: Mailer | null;
  events: QuoteLinkEvents;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
}

/** The visitor's routes: public, POST only (the token travels in the body, never in a URL a log keeps). */
export const QUOTE_LINK_PUBLIC_ROUTES: ReadonlySet<string> = new Set(['POST /v1/quote-links/view', 'POST /v1/quote-links/accept', 'POST /v1/quote-links/request-changes', 'POST /v1/quote-links/pdf']);

const PURPOSE = 'quote-link';
const PAGE_PATH = '/q';
const SESSION_OR_DEVICE = [{ session: [] }, { deviceSession: [] }];
const SINCE = 'Since 1.477.0-mut2005.';
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const QuoteLinkSchema = z
  .object({
    id: z.string().uuid(),
    url: z.string().openapi({ description: 'The page `/q#<token>`; the token is in the fragment and never reaches a server log.' }),
    createdAt: z.string().datetime(),
    openCount: z.number().int(),
    lastOpenedAt: z.string().datetime().nullable(),
  })
  .openapi('QuoteLink', { description: `MUT-2010: a quote's live public link. ${SINCE}` });

const TokenRequestSchema = z.object({ token: z.string().min(1).max(64) }).openapi('QuoteLinkTokenRequest');
const SeenSchema = z
  .string()
  .max(20)
  .optional()
  .openapi({ description: 'MUT-2545: the `number` the page showed. When a newer round was sent since, or it is missing on a quote with more than one round: 409 CONFLICT (details.reason QUOTE_REPLACED); view the link again.' });
const ChangesRequestSchema = z
  .object({ token: z.string().min(1).max(64), note: z.string().max(4000).openapi({ description: `${CHANGE_NOTE_MIN} to ${CHANGE_NOTE_MAX} characters after trimming.` }), seen: SeenSchema })
  .openapi('QuoteLinkChangesRequest');
const AcceptRequestSchema = z.object({ token: z.string().min(1).max(64), seen: SeenSchema, name: z.string().max(200).openapi({ description: '2 to 80 characters after trimming.' }) }).openapi('QuoteLinkAcceptRequest');
const MarkAcceptedRequestSchema = z
  .object({ name: z.string().max(200).openapi({ description: '2 to 80 characters after trimming: who said yes.' }), acceptedOn: IsoDateSchema.openapi({ description: 'The day they said yes: not before the quote\'s date, not after today.' }) })
  .strict()
  .openapi('QuoteMarkAcceptedRequest');

const PublicQuoteSchema = z
  .object({
    state: z.enum(['open', 'accepted', 'expired', 'closed']).openapi({ description: 'open: takes an acceptance. accepted: `acceptance` says by whom. expired: past its valid-until date. closed: the business already invoiced part of it.' }),
    language: z.enum(['he', 'ar', 'en']),
    business: z.object({ name: z.string(), logo: z.string().nullable().openapi({ description: 'A data: URL of the logo the quote prints, when it has one.' }) }),
    number: z.string().openapi({ description: 'As printed: QT-0012.' }),
    round: z.number().int().openapi({ description: 'MUT-2545: which round of the negotiation this is; 1 for a first offer. The link always shows the latest.' }),
    replaces: z.string().nullable().openapi({ description: 'MUT-2545: the number of the round before it; null on round 1.' }),
    asked: z.object({ note: z.string(), at: z.string().datetime() }).nullable().openapi({ description: 'MUT-2545: the last changes asked for on this round, from this link; null when none.' }),
    canAskChanges: z.boolean().openapi({ description: 'MUT-2545: open, and the business negotiates in rounds: it has the Quotes page (`portal_nav`), or this quote already has more than one round. Otherwise asking is refused (409 CHANGES_OFF).' }),
    date: IsoDateSchema,
    validUntil: IsoDateSchema,
    customer: z.object({ name: z.string() }),
    currency: z.string(),
    lines: z.array(z.object({ description: z.string(), quantity: z.string(), unitPrice: z.string(), discount: z.string(), net: z.string() })),
    totals: z.object({ net: z.string(), vat: z.string(), gross: z.string(), discount: z.string() }).openapi({ description: 'In the quote\'s one currency (ADR-4).' }),
    acceptance: z.object({ name: z.string(), on: IsoDateSchema, source: z.enum(['CUSTOMER', 'OWNER']).openapi({ description: 'OWNER: the business marked it (`on` is the day it gave, `at` when it recorded it).' }), at: z.string().datetime().openapi({ description: 'When it was recorded (server time, UTC), so the page shows the time as well as the day.' }) }).nullable(),
    pdf: z.boolean().openapi({ description: 'POST /v1/quote-links/pdf with the same token gives the PDF (false on a server that renders none).' }),
  })
  .openapi('PublicQuote', { description: `MUT-2010: what a quote's link shows. Nothing else of the profile. ${SINCE}` });

const unavailable = errorResponse('NOT_FOUND (details.reason QUOTE_LINK_UNAVAILABLE): unknown or turned-off link, a cancelled or fully converted quote, more than 30 days past its valid-until date, a closed or closing account, or QUOTE_ACCEPT off. One answer for every cause.');

/** MUT-2545: what the page says of the negotiation: this round, the one before it, and what was asked on it. */
interface ShownRound {
  round: number;
  replaces: QuoteRoundRow | null;
  asked: QuoteChangeRequestRecord | null;
  /** The business sees what is asked: its owner has the new portal, or a round already followed another. */
  negotiates: boolean;
}

/** MUT-2545: every round of a quote's negotiation, oldest first. */
const chainOf = async (store: LedgerStore, organizationId: string, quoteId: string) => (await store.issuing.quoteRoundsOf(organizationId, [quoteId])).get(quoteId)!;

const sameLink = (l: QuoteLinkRecord, url: string) => ({ id: l.id, url, createdAt: l.createdAt.toISOString(), openCount: l.openCount, lastOpenedAt: l.lastOpenedAt?.toISOString() ?? null });

export function quoteLinkRoutes(options: QuoteLinkRouteOptions): OpenAPIHono<AppEnv> {
  const { store, baseStore, settings, issuedPdf, viewLimiter, acceptLimiter, createLimiter, eventPush, mailer, events, logger } = options;
  const app = new OpenAPIHono<AppEnv>();
  const off = () => new ApiError('NOT_FOUND', 'Not found');
  const replacedError = () => new ApiError('CONFLICT', 'A newer round of this quote was sent', { reason: 'QUOTE_REPLACED' });
  const unavailableError = () => new ApiError('NOT_FOUND', 'This link is no longer active', { reason: 'QUOTE_LINK_UNAVAILABLE' });
  const urlOf = (c: Context<AppEnv>, link: QuoteLinkRecord) => linkUrl(setupLinkOrigin(settings.portalOrigin, c.req.url), PAGE_PATH, linkToken(settings.pepper, PURPOSE, link.id));

  function rateLimited(c: Context<AppEnv>, retryAfterSeconds: number): ApiError {
    c.header('Retry-After', String(retryAfterSeconds));
    return new ApiError('RATE_LIMITED', 'Too many requests; wait a moment', { retryAfterSeconds });
  }

  async function audit(c: Context<AppEnv>, action: string, entityId: string) {
    const { organization, user } = sessionAuth(c);
    await store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action, entityType: 'issued_document', entityId, requestId: c.get('requestId') });
  }

  /** The owner's quote: QUOTE_ACCEPT on, who may issue, a quote of this profile. */
  async function ownQuote(c: Context<AppEnv>, documentId: string) {
    if (!(await featureOn(c, store, 'quote_accept'))) throw off();
    const organization = await issuingProfileOf(store, c, 'issue');
    const doc = await store.issuing.getById(organization.id, documentId);
    if (!doc) throw new ApiError('NOT_FOUND', 'No such document');
    if (doc.docType !== 'QUOTE') throw validationError('NOT_A_QUOTE', 'This document is not a quote', { field: 'documentId' });
    const today = todayFor(organization, c.get('now')());
    const [derived] = await deriveStates(store, organization.id, [doc], today);
    return { organization, doc, facts: derived!.quote!, today };
  }

  // ---- The owner's side --------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/accept-link',
      tags: ['Quote links'],
      summary: "A quote's link the customer accepts it on",
      description: `MUT-2010 (flag QUOTE_ACCEPT). One live link per quote: made on the first call (201), the same link and URL on every later one (200). Who may issue. 422 NOT_A_QUOTE; 409 CONFLICT (details.reason QUOTE_LINK_CLOSED) on a cancelled or fully converted quote or more than 30 days past its valid-until date. 60 links an hour per person. ${SINCE}`,
      security: SESSION_OR_DEVICE,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('The live link', QuoteLinkSchema), 201: json('Made', QuoteLinkSchema), ...notFoundResponse, ...validationResponse, 409: errorResponse('QUOTE_LINK_CLOSED or QUOTE_REPLACED'), ...errorResponses },
    }),
    async (c) => {
      const { organization, doc, facts, today } = await ownQuote(c, c.req.valid('param').documentId);
      if (quoteLinkState(facts, false, today) === 'gone') throw new ApiError('CONFLICT', 'This quote can no longer be accepted', { reason: 'QUOTE_LINK_CLOSED' });
      const chain = await chainOf(store, organization.id, doc.id);
      if (chain.at(-1)!.id !== doc.id) throw replacedError();
      const live = await store.quoteLinks.findLive(organization.id, chain.map((r) => r.id));
      if (live) return c.json(sameLink(live, urlOf(c, live)), 200);
      const now = c.get('now')();
      const { user } = sessionAuth(c);
      const budget = await createLimiter.check(`quote-link-create:${user.id}`, now);
      if (!budget.allowed) throw rateLimited(c, budget.retryAfterSeconds);
      const id = randomUUID();
      const result = await store.quoteLinks.create({ id, organizationId: organization.id, quoteId: doc.id, tokenDigest: sessionDigest(settings.pepper, linkToken(settings.pepper, PURPOSE, id)), createdByUserId: user.id, at: now });
      if (result.kind === 'created') await audit(c, 'quote.link_created', doc.id);
      return c.json(sameLink(result.link, urlOf(c, result.link)), result.kind === 'created' ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issued-documents/{documentId}/accept-link',
      tags: ['Quote links'],
      summary: "Turn a quote's link off",
      description: `MUT-2010. The link stops opening for good (a later POST makes a new one, with a new URL). 404 when it has no live link. ${SINCE}`,
      security: SESSION_OR_DEVICE,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('Turned off', z.object({ revoked: z.literal(true) })), ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, doc } = await ownQuote(c, c.req.valid('param').documentId);
      const revoked = await store.quoteLinks.revokeLive({ organizationId: organization.id, quoteIds: (await chainOf(store, organization.id, doc.id)).map((r) => r.id), at: c.get('now')() });
      if (revoked === 0) throw new ApiError('NOT_FOUND', 'This quote has no live link');
      await audit(c, 'quote.link_revoked', doc.id);
      return c.json({ revoked: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/issued-documents/{documentId}/acceptance',
      tags: ['Quote links'],
      summary: 'Mark a quote as accepted',
      description: `MUT-2010: for a yes given another way (phone, WhatsApp). Records the acceptance (source OWNER) once; when the quote is already accepted, answers that acceptance (200). Who may issue. 422 NOT_A_QUOTE, 422 VALIDATION_FAILED (name 2-80 characters; acceptedOn not before the quote's date nor after today); 409 CONFLICT (reason QUOTE_CANCELLED). Nobody is notified. ${SINCE}`,
      security: SESSION_OR_DEVICE,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema, body: jsonBody(MarkAcceptedRequestSchema) },
      responses: { 200: json('Already accepted', QuoteAcceptanceSchema), 201: json('Marked', QuoteAcceptanceSchema), ...notFoundResponse, ...validationResponse, 409: errorResponse('QUOTE_CANCELLED or QUOTE_REPLACED'), ...errorResponses },
    }),
    async (c) => {
      const { organization, doc, facts, today } = await ownQuote(c, c.req.valid('param').documentId);
      const body = c.req.valid('json');
      const name = acceptName(body.name);
      if (!name) throw validationError('NAME_INVALID', 'Type a name of 2 to 80 characters', { field: 'name' });
      if (body.acceptedOn < doc.documentDate || body.acceptedOn > today) throw validationError('ACCEPTED_ON_INVALID', 'The day is before the quote or in the future', { field: 'acceptedOn' });
      if (facts.status === 'CANCELLED') throw new ApiError('CONFLICT', 'This quote is cancelled', { reason: 'QUOTE_CANCELLED' });
      const { user } = sessionAuth(c);
      const result = await store.quoteLinks.accept({ quoteId: doc.id, organizationId: organization.id, source: 'OWNER', name, acceptedAt: c.get('now')(), acceptedOn: body.acceptedOn, contentHash: quoteContentHash(doc), uaFamily: null, linkId: null, recordedByUserId: user.id });
      if (result.kind === 'refused') throw result.reason === 'QUOTE_REPLACED' ? replacedError() : new ApiError('CONFLICT', 'This quote is cancelled', { reason: 'QUOTE_CANCELLED' });
      if (result.kind === 'created') await audit(c, 'quote.marked_accepted', doc.id);
      return c.json(serializeAcceptance(result.acceptance), result.kind === 'created' ? 201 : 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/issued-documents/{documentId}/acceptance',
      tags: ['Quote links'],
      summary: 'Undo Mark as accepted',
      description: `MUT-2010: removes an acceptance the business marked, while nothing was converted from the quote (409 CONFLICT reason QUOTE_CONVERTED). A customer's acceptance on the link is never removed (409 CONFLICT reason ACCEPTED_BY_CUSTOMER). 404 when it has none. ${SINCE}`,
      security: SESSION_OR_DEVICE,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('Removed', z.object({ removed: z.literal(true) })), ...notFoundResponse, ...validationResponse, 409: errorResponse('QUOTE_CONVERTED or ACCEPTED_BY_CUSTOMER'), ...errorResponses },
    }),
    async (c) => {
      const { organization, doc, facts } = await ownQuote(c, c.req.valid('param').documentId);
      const acceptance = (await store.quoteLinks.acceptancesOf(organization.id, [doc.id])).get(doc.id);
      if (!acceptance) throw new ApiError('NOT_FOUND', 'This quote is not marked accepted');
      if (acceptance.source !== 'OWNER') throw new ApiError('CONFLICT', 'The customer accepted this quote', { reason: 'ACCEPTED_BY_CUSTOMER' });
      if (facts.conversions.length > 0) throw new ApiError('CONFLICT', 'Part of this quote was already invoiced', { reason: 'QUOTE_CONVERTED' });
      if (!(await store.quoteLinks.removeOwnerAcceptance(organization.id, doc.id))) throw new ApiError('NOT_FOUND', 'This quote is not marked accepted');
      await audit(c, 'quote.acceptance_removed', doc.id);
      return c.json({ removed: true as const }, 200);
    },
  );

  // ---- The customer's page -----------------------------------------------------------------------------------------

  /**
   * Same origin (the portal's /q page is the one caller), the token's budget before any lookup, then the link: live, its
   * owner not closing, the quote still linkable. noindex and no-store on every answer, refusals included.
   */
  async function openLink(c: Context<AppEnv>, token: string) {
    c.header('X-Robots-Tag', 'noindex, nofollow');
    c.header('Cache-Control', 'no-store');
    // Epic MUT-2005 grants: off by the flag, the link still opens when its profile's owner holds `quote_accept` (QUOTES on).
    const flagOn = c.get('quoteAccept');
    if (!flagOn && !c.get('quotes')) throw unavailableError();
    if (!isSamePortalOrigin(c.req, settings)) throw new ApiError('CROSS_SITE_REQUEST', 'Open the link from the MTB3A portal itself');
    if (!isLinkToken(token)) throw unavailableError();
    const now = c.get('now')();
    const tokenKey = sessionDigest(settings.pepper, token);
    const budget = await viewLimiter.check(`quote-link-view:${tokenKey}`, now);
    if (!budget.allowed) throw rateLimited(c, budget.retryAfterSeconds);
    const link = await baseStore.quoteLinks.findByTokenDigest(tokenKey);
    if (!link || link.revokedAt !== null) throw unavailableError();
    const organization = await baseStore.organizations.getById(link.organizationId);
    if (!organization || (await ownerIsClosing(baseStore, organization))) throw unavailableError();
    if (!(await grantedOnProfile(baseStore, organization, flagOn, 'quote_accept'))) throw unavailableError();
    // MUT-2545: whichever round it was made for, the link opens the latest.
    const chain = (await baseStore.issuing.quoteRoundsOf(organization.id, [link.quoteId])).get(link.quoteId);
    const doc = chain ? await baseStore.issuing.getById(organization.id, chain.at(-1)!.id) : null;
    if (!chain || !doc) throw unavailableError();
    const today = todayFor(organization, now);
    const [derived] = await deriveStates(baseStore, organization.id, [doc], today);
    const acceptance = (await baseStore.quoteLinks.acceptancesOf(organization.id, [doc.id])).get(doc.id) ?? null;
    const state = quoteLinkState(derived!.quote!, acceptance !== null, today);
    if (state === 'gone') throw unavailableError();
    const asked = (await baseStore.quoteLinks.changeRequestsOf(organization.id, [doc.id])).get(doc.id)?.at(-1) ?? null;
    const negotiates = chain.length > 1 || (await grantedOnProfile(baseStore, organization, c.get('portalNav'), 'portal_nav'));
    return { link, organization, doc, state, acceptance, today, now, tokenKey, round: { round: chain.at(-1)!.round, replaces: chain.at(-2) ?? null, asked, negotiates } };
  }

  async function logoOf(doc: IssuedDocumentRecord): Promise<string | null> {
    const logoId = doc.issuer.logoId;
    if (typeof logoId !== 'string') return null;
    const bytes = (await baseStore.issuing.getLogo(doc.organizationId, logoId))?.bytes ?? null;
    if (!bytes) return null;
    return `data:image/${bytes[0] === 0x89 ? 'png' : 'jpeg'};base64,${Buffer.from(bytes).toString('base64')}`;
  }

  /** MUT-2545: the page showed another round than the one that would be answered now. */
  function assertSeen(doc: IssuedDocumentRecord, seen: string | undefined) {
    if (seen === undefined ? doc.quoteReplacesId : seen !== documentNumberLabel('QUOTE', doc.number)) throw replacedError();
  }

  async function answerBudget(c: Context<AppEnv>, purpose: 'quote-accept' | 'quote-ask', tokenKey: string, now: Date) {
    const ipKey = sessionDigest(settings.pepper, `${purpose}-ip:${requestClientIp((h) => c.req.header(h), settings)}`);
    for (const key of [`${purpose}:${tokenKey}`, `${purpose}-ip:${ipKey}`]) {
      const budget = await acceptLimiter.check(key, now);
      if (!budget.allowed) throw rateLimited(c, budget.retryAfterSeconds);
    }
  }

  async function publicQuote(doc: IssuedDocumentRecord, state: QuoteLinkState, acceptance: QuoteAcceptanceRecord | null, round: ShownRound) {
    const currency = doc.currency as Currency;
    const money = (minor: bigint) => formatMoney({ minor, currency });
    const quantity = (milli: bigint) => {
      const fraction = (milli % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
      return fraction ? `${milli / 1000n}.${fraction}` : String(milli / 1000n);
    };
    const language = (['he', 'ar', 'en'] as const).find((l) => l === doc.language) ?? 'he';
    return {
      state,
      language,
      business: { name: String(doc.issuer.legalName ?? ''), logo: await logoOf(doc) },
      number: documentNumberLabel('QUOTE', doc.number),
      round: round.round,
      replaces: round.replaces ? documentNumberLabel('QUOTE', round.replaces.number) : null,
      asked: round.asked ? { note: round.asked.note, at: round.asked.createdAt.toISOString() } : null,
      canAskChanges: state === 'open' && round.negotiates,
      date: doc.documentDate,
      validUntil: doc.validUntil ?? doc.documentDate,
      customer: { name: String((doc.customer as { name?: unknown }).name ?? '') },
      currency: doc.currency,
      lines: doc.lines.map((l) => ({ description: l.description, quantity: quantity(l.quantityMilli), unitPrice: money(l.unitPriceMinor), discount: money(l.discountMinor), net: money(l.netMinor) })),
      totals: { net: money(doc.netMinor), vat: money(doc.vatMinor), gross: money(doc.grossMinor), discount: money(doc.discountMinor) },
      acceptance: acceptance ? { name: acceptance.name, on: acceptance.acceptedOn, source: acceptance.source, at: acceptance.acceptedAt.toISOString() } : null,
      pdf: issuedPdf !== null,
    };
  }

  const publicErrors = { 403: errorResponse('CROSS_SITE_REQUEST'), 404: unavailable, 422: errorResponse('Validation failed'), 429: errorResponse('Too many requests (Retry-After)') };

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/quote-links/view',
      tags: ['Quote links'],
      summary: 'The quote a link opens',
      description: `MUT-2010. Public, no sign-in; the token from the link's fragment, in the body. 30 views a minute per link. Counts an open. ${SINCE}`,
      security: [],
      request: { body: jsonBody(TokenRequestSchema) },
      responses: { 200: json('The quote', PublicQuoteSchema), ...publicErrors },
    }),
    async (c) => {
      const { link, doc, state, acceptance, now, round } = await openLink(c, c.req.valid('json').token);
      await baseStore.quoteLinks.recordOpen({ id: link.id, at: now });
      events.viewed({ state });
      return c.json(await publicQuote(doc, state, acceptance, round), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/quote-links/accept',
      tags: ['Quote links'],
      summary: 'Accept the quote',
      description: `MUT-2010. Public. The typed name (2 to 80 characters). Only while the quote is open: past its valid-until date 409 CONFLICT (details.reason QUOTE_EXPIRED); partly invoiced 409 CONFLICT (QUOTE_CLOSED). Once accepted, any later call answers the first acceptance (idempotent). Records the name, the server time, a SHA-256 of the quote's content and the browser family; never the address. The owners are told (push with the quote's number only, mail, the bell). 5 accepts an hour per link and per address. ${SINCE}`,
      security: [],
      request: { body: jsonBody(AcceptRequestSchema) },
      responses: { 200: json('Accepted (now or before)', PublicQuoteSchema), 409: errorResponse('QUOTE_EXPIRED, QUOTE_CLOSED or QUOTE_REPLACED'), ...publicErrors },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const opened = await openLink(c, body.token);
      const { link, organization, doc, today, now, tokenKey, round } = opened;
      assertSeen(doc, body.seen);
      if (opened.state === 'accepted') return c.json(await publicQuote(doc, 'accepted', opened.acceptance, round), 200);
      await answerBudget(c, 'quote-accept', tokenKey, now);
      if (opened.state === 'expired') {
        events.accepted({ days_to_accept_bucket: daysToAcceptBucket(doc.documentDate, today), expired_attempt: true });
        throw new ApiError('CONFLICT', 'This quote has expired', { reason: 'QUOTE_EXPIRED' });
      }
      if (opened.state === 'closed') throw new ApiError('CONFLICT', 'This quote can no longer be accepted', { reason: 'QUOTE_CLOSED' });
      const name = acceptName(body.name);
      if (!name) throw validationError('NAME_INVALID', 'Type a name of 2 to 80 characters', { field: 'name' });
      const result = await baseStore.quoteLinks.accept({ quoteId: doc.id, organizationId: organization.id, source: 'CUSTOMER', name, acceptedAt: now, acceptedOn: today, contentHash: quoteContentHash(doc), uaFamily: uaFamilyOf(c.req.header('user-agent')), linkId: link.id, recordedByUserId: null });
      if (result.kind === 'refused') throw result.reason === 'QUOTE_REPLACED' ? replacedError() : unavailableError();
      if (result.kind === 'created') {
        events.accepted({ days_to_accept_bucket: daysToAcceptBucket(doc.documentDate, today), expired_attempt: false });
        await notifyOwners(c, organization, doc, { kind: 'accepted', acceptedName: result.acceptance.name }, now);
      }
      return c.json(await publicQuote(doc, 'accepted', result.acceptance, round), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/quote-links/request-changes',
      tags: ['Quote links'],
      summary: 'Ask for changes to the quote',
      description: `MUT-2545 (ADR-764). Public. A short note (${CHANGE_NOTE_MIN} to ${CHANGE_NOTE_MAX} characters) on the round the page shows, kept with the time and nothing about who wrote it. Since 1.604.0-mut2572 each owner gets a push, a bell row and a mail, never with the note. Only while the quote is open, limited like accepting; the same note again answers the first. 409 CONFLICT (details.reason): QUOTE_REPLACED, QUOTE_EXPIRED, QUOTE_ACCEPTED, QUOTE_CLOSED (partly invoiced), CHANGES_OFF (canAskChanges is false), TOO_MANY_REQUESTS (${CHANGE_REQUESTS_PER_ROUND} on this round already). Since 1.596.0-mut2545.`,
      security: [],
      request: { body: jsonBody(ChangesRequestSchema) },
      responses: { 200: json('Kept', PublicQuoteSchema), 409: errorResponse('QUOTE_REPLACED, QUOTE_EXPIRED, QUOTE_ACCEPTED, QUOTE_CLOSED, CHANGES_OFF or TOO_MANY_REQUESTS'), ...publicErrors },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const { link, organization, doc, state, now, tokenKey, round } = await openLink(c, body.token);
      assertSeen(doc, body.seen);
      await answerBudget(c, 'quote-ask', tokenKey, now);
      const refused = (reason: string) => new ApiError('CONFLICT', 'This quote no longer takes changes', { reason });
      if (state !== 'open') throw refused(state === 'accepted' ? 'QUOTE_ACCEPTED' : state === 'expired' ? 'QUOTE_EXPIRED' : 'QUOTE_CLOSED');
      if (!round.negotiates) throw refused('CHANGES_OFF');
      const note = changeNote(body.note);
      if (!note) throw validationError('NOTE_INVALID', `Write ${CHANGE_NOTE_MIN} to ${CHANGE_NOTE_MAX} characters`, { field: 'note' });
      const result = await baseStore.quoteLinks.requestChanges({ id: randomUUID(), organizationId: organization.id, quoteId: doc.id, note, linkId: link.id, createdAt: now });
      if (result.kind === 'refused') {
        if (result.reason === 'QUOTE_REPLACED') throw replacedError();
        if (result.reason === 'QUOTE_CANCELLED') throw unavailableError();
        throw refused(result.reason === 'QUOTE_INVOICED' ? 'QUOTE_CLOSED' : result.reason);
      }
      if (result.kind === 'created') {
        events.changesAsked({ round: roundBucketOf(round.round) });
        await notifyOwners(c, organization, doc, { kind: 'changes', requestId: result.request.id }, now);
      }
      return c.json(await publicQuote(doc, state, null, { ...round, asked: result.request }), 200);
    },
  );

  /** Push (the quote's number only, ADR-352) and the bell to every owner; the mail (the typed name inside) too. MUT-2572: also when the customer asks for changes, once per request, never with the note. Never throws. */
  async function notifyOwners(c: Context<AppEnv>, organization: Organization, doc: IssuedDocumentRecord, news: { kind: 'accepted'; acceptedName: string } | { kind: 'changes'; requestId: string }, now: Date) {
    const quoteNumber = documentNumberLabel('QUOTE', doc.number);
    const accepted = news.kind === 'accepted';
    const template = accepted ? 'quote-accepted' : 'quote-changes-asked';
    const eventKey = accepted ? `quote-accepted:${doc.id}` : `quote-changes:${doc.id}:${news.requestId}`;
    await pushOwnersOf({ store: baseStore, eventPush }, organization.id, accepted ? 'quote_accepted' : 'quote_changes_asked', { eventKey, data: { profileId: organization.id, documentId: doc.id }, vars: { number: doc.number }, subjectRef: quoteNumber }, now);
    if (!mailer) return;
    try {
      const origin = setupLinkOrigin(settings.portalOrigin, c.req.url).replace(/\/+$/, '');
      const owners = await baseStore.memberships.listOwnersOf([organization.id]);
      for (const entry of owners) {
        const owner = await baseStore.users.getById(entry.userId);
        if (!owner || owner.status !== 'ACTIVE' || !mailWanted(owner.mailPrefs, 'documentNotices')) continue;
        const vars = { quoteNumber, profileName: organization.name, link: `${origin}/p/${organization.id}/documents/issued/${doc.id}`, offLink: `${origin}/mail-off?mail=document-notices#${mailOffToken(settings.pepper, owner.id)}` };
        const sent = await mailer.send({
          to: owner.email,
          ...(news.kind === 'accepted' ? { template: 'quote-accepted' as const, vars: { ...vars, acceptedName: news.acceptedName } } : { template: 'quote-changes-asked' as const, vars }),
          locale: owner.locale,
          headers: unsubscribeHeaders(origin, 'document-notices', settings.pepper, owner.id),
          idempotencyKey: `${eventKey}:${owner.id}`,
        });
        if (sent.status !== 'sent') logger.info({ template, outcome: sent.status }, 'quote mail not sent');
      }
    } catch (err) {
      logger.error({ err, template }, 'quote mail failed');
    }
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/quote-links/pdf',
      tags: ['Quote links'],
      summary: 'The quote as a PDF',
      description: `MUT-2010. Public. The quote as printed, marked as a copy; records no copy. 404 on a server that renders no PDF. ${SINCE}`,
      security: [],
      request: { body: jsonBody(TokenRequestSchema) },
      responses: { 200: { description: 'The PDF', content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } } }, ...publicErrors },
    }),
    async (c) => {
      const { doc, state } = await openLink(c, c.req.valid('json').token);
      if (!issuedPdf) throw unavailableError();
      const bytes = await renderIssuedWithLogo(baseStore, issuedPdf, issuedPdf.render, doc, { mark: 'COPY', originalNumber: null, expired: state === 'expired' });
      return c.body(new Uint8Array(bytes), 200, { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="quote-${doc.number}.pdf"`, 'cache-control': 'no-store' });
    },
  );

  return app;
}
