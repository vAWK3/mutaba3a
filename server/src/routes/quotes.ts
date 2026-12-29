import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { randomUUID } from 'node:crypto';
import { parseAmount, todayFor, validationError } from '../agreements/compose.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import type { IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { featureOn } from '../feature-grants.js';
import { composeDocument, parseQuantity } from '../issuing/compose.js';
import { deriveStates } from '../issuing/derive-states.js';
import { foreignCurrencyOn, withIssuingCurrencies } from '../issuing/foreign-currency.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { normaliseText } from '../issuing/list-filter.js';
import { serializeAcceptance } from '../issuing/quote-accept.js';
import { QUOTE_DRAFTS_MAX, QUOTE_PLACE_STATES, quotePlaceStateOf, roundLineChanges } from '../issuing/quote-rounds.js';
import { organizationRules } from '../jurisdictions/index.js';
import { formatMoney, type Currency } from '../money.js';
import { decodeSortedCursor, encodeSortedCursor } from '../pagination.js';
import type { IssuedDocumentRecord, JsonObject, LedgerStore, Organization, QuoteDraftPatch, QuoteDraftRecord } from '../repositories/ports.js';
import { IssuedDocumentIdParamSchema, IsoDateSchema } from '../schemas.js';
import { QuoteDraftBodySchema, QuoteDraftIdParamSchema, QuoteDraftSchema, QuotePlaceSchema, QuoteRoundsSchema, UpdateQuoteDraftSchema } from './quotes-schemas.js';
import { issuingProfileOf } from './issuing.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { PERSON } from './security.js';

/**
 * MUT-2545 (epic MUT-2445, ADR-764): quotes as a place of their own.
 *
 *   GET    /v1/quotes                             one row per negotiation, its latest round, with every state's count
 *   GET    /v1/issued-documents/{id}/rounds       a quote's rounds, newest first, and what changed in each
 *   POST   /v1/quote-drafts                       a quote not sent yet
 *   GET | PUT | DELETE /v1/quote-drafts/{id}
 *
 * A new round is an ordinary issue (`replacesQuoteId` on POST /v1/issued-documents). No route here adds to any money
 * figure: a quote is an offer, and only the invoice made from it is income. QUOTES off: every route answers 404. Hosted only.
 */
const SINCE = 'Since 1.596.0-mut2545.';
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });

const ListQuotesQuerySchema = z.object({
  state: z.enum(QUOTE_PLACE_STATES).optional().openapi({ description: 'The counts ignore it.' }),
  customerId: z.string().uuid().optional(),
  from: IsoDateSchema.optional().openapi({ description: 'The latest round is dated on or after; a draft, last saved on or after.' }),
  to: IsoDateSchema.optional(),
  validFrom: IsoDateSchema.optional().openapi({ description: 'Valid until this day or later.' }),
  validTo: IsoDateSchema.optional().openapi({ description: 'Valid until this day or earlier.' }),
  q: z.string().trim().max(100).optional().openapi({ description: 'The customer, a line, the order number, an amount, or the number of any of its rounds.' }),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(400).optional(),
});

const nameOf = (d: Pick<IssuedDocumentRecord, 'customer'>) => (typeof d.customer.name === 'string' ? d.customer.name : null);
const titleOf = (d: Pick<IssuedDocumentRecord, 'lines'>) => d.lines[0]?.description ?? '';

export function quotesRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  async function quotesProfile(c: Context<AppEnv>, access: 'read' | 'issue'): Promise<Organization> {
    if (!c.get('quotes')) throw new ApiError('NOT_FOUND', 'Not found');
    return issuingProfileOf(store, c, access);
  }

  /** An unsent quote is the business's own: an accountant, a writing office's too, neither reads nor writes one. */
  async function draftsProfile(c: Context<AppEnv>): Promise<Organization> {
    const organization = await quotesProfile(c, 'issue');
    if (sessionAuth(c).access === 'accountant') throw new ApiError('NOT_FOUND', 'Not found');
    return organization;
  }

  /** Who may issue sees what isn't sent yet; an accountant and a member who only reads never do. */
  async function mayIssue(c: Context<AppEnv>): Promise<boolean> {
    if (sessionAuth(c).access === 'accountant') return false;
    try {
      await issuingProfileOf(store, c, 'issue');
      return true;
    } catch (err) {
      if (err instanceof ApiError) return false;
      throw err;
    }
  }

  async function draftItems(organization: Organization, drafts: readonly QuoteDraftRecord[]) {
    const customerIds = [...new Set(drafts.flatMap((d) => d.customerId ?? []))];
    const [names, chains] = await Promise.all([
      Promise.all(customerIds.map(async (id) => [id, (await store.customers.getById(organization.id, id))?.name ?? null] as const)).then((rows) => new Map(rows)),
      store.issuing.quoteRoundsOf(organization.id, drafts.flatMap((d) => d.replacesQuoteId ?? [])),
    ]);
    return drafts.map((d) => ({
      id: d.id,
      customerId: d.customerId,
      customerName: d.customerId ? (names.get(d.customerId) ?? null) : null,
      title: d.title,
      currency: d.currency,
      amount: d.grossMinor === null ? null : formatMoney({ minor: d.grossMinor, currency: d.currency as Currency }),
      validUntil: d.validUntil,
      replacesQuoteId: d.replacesQuoteId,
      round: d.replacesQuoteId ? (chains.get(d.replacesQuoteId)?.find((r) => r.id === d.replacesQuoteId)?.round ?? 1) + 1 : 1,
      version: d.version,
      updatedAt: d.updatedAt.toISOString(),
    }));
  }

  // ---- The page ----------------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/quotes',
      tags: ['Quotes'],
      summary: 'Quotes: one row per negotiation',
      description: `MUT-2545 (ADR-764). Each row is a quote's latest round, newest first; the rounds it replaced are not rows. \`counts\` covers the whole list under the other filters. Drafts come with the first page, last saved first, only to who may issue. An offer is never income: nothing here is added to any total. 404 while QUOTES is off. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { query: ListQuotesQuerySchema },
      responses: { 200: json('A page', QuotePlaceSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await quotesProfile(c, 'read');
      const { state, limit, cursor, ...query } = c.req.valid('query');
      const today = todayFor(organization, c.get('now')());
      const filter = {
        today,
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(query.from ? { from: query.from as IsoDate } : {}),
        ...(query.to ? { to: query.to as IsoDate } : {}),
        ...(query.validFrom ? { validFrom: query.validFrom as IsoDate } : {}),
        ...(query.validTo ? { validTo: query.validTo as IsoDate } : {}),
        ...(query.q ? { q: query.q } : {}),
      };
      const after = cursor ? decodeSortedCursor(cursor, 'date_desc') : null;
      const [allDrafts, counts, page] = await Promise.all([
        mayIssue(c).then(async (may) => (may ? draftItems(organization, await store.quoteDrafts.list(organization.id)) : [])),
        store.issuing.quotePlaceCounts(organization.id, filter),
        state === 'draft' ? { items: [], nextCursor: null } : store.issuing.quotePlace(organization.id, { ...filter, ...(state ? { state } : {}) }, { limit, cursor: after }),
      ]);
      const needle = query.q ? normaliseText(query.q.trim()) : '';
      const drafts = allDrafts.filter((d) => {
        const saved = todayFor(organization, new Date(d.updatedAt));
        return (
          (!query.customerId || d.customerId === query.customerId) &&
          (!query.from || saved >= query.from) &&
          (!query.to || saved <= query.to) &&
          (!query.validFrom || (d.validUntil !== null && d.validUntil >= query.validFrom)) &&
          (!query.validTo || (d.validUntil !== null && d.validUntil <= query.validTo)) &&
          (!needle || normaliseText(`${d.customerName ?? ''}\n${d.title}`).includes(needle))
        );
      });
      const ids = page.items.map((d) => d.id);
      const [derived, acceptances, requests] = await Promise.all([deriveStates(store, organization.id, page.items, today), store.quoteLinks.acceptancesOf(organization.id, ids), store.quoteLinks.changeRequestsOf(organization.id, ids)]);
      const items = derived.map(({ document: d, quote }) => ({
        id: d.id,
        displayNumber: documentNumberLabel('QUOTE', d.number),
        state: quotePlaceStateOf({ status: quote!.status, accepted: acceptances.has(d.id), asked: requests.has(d.id) }),
        expired: quote!.expired,
        customerId: d.customerId,
        customerName: nameOf(d),
        title: titleOf(d),
        currency: d.currency,
        amount: formatMoney({ minor: d.grossMinor, currency: d.currency as Currency }),
        date: d.documentDate,
        validUntil: quote!.validUntil,
        round: d.quoteRound ?? 1,
      }));
      const sent = Object.values(counts).reduce((sum, n) => sum + n, 0);
      return c.json(
        {
          items,
          drafts: !cursor && (state === undefined || state === 'draft') ? drafts : [],
          nextCursor: page.nextCursor ? encodeSortedCursor('date_desc', page.nextCursor) : null,
          counts: { all: sent + drafts.length, draft: drafts.length, ...counts },
        },
        200,
      );
    },
  );

  // ---- A quote's rounds --------------------------------------------------------------------------------------------

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/issued-documents/{documentId}/rounds',
      tags: ['Quotes'],
      summary: "A quote's rounds, newest first",
      description: `MUT-2545 (ADR-764). The whole negotiation, whichever of its rounds is asked for: each as it was sent, how its total differs from the one before, the lines it added and dropped, what the customer asked to change on it and who said yes. 422 NOT_A_QUOTE. 404 while QUOTES is off. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: IssuedDocumentIdParamSchema },
      responses: { 200: json('The rounds', QuoteRoundsSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await quotesProfile(c, 'read');
      const { documentId } = c.req.valid('param');
      const chain = (await store.issuing.quoteRoundsOf(organization.id, [documentId])).get(documentId);
      if (!chain) {
        if (await store.issuing.getById(organization.id, documentId)) throw validationError('NOT_A_QUOTE', 'This document is not a quote', { field: 'documentId' });
        throw new ApiError('NOT_FOUND', 'No such document');
      }
      const ids = chain.map((r) => r.id);
      const withFacts = await featureOn(c, store, 'quote_accept');
      const [documents, acceptances, requests] = await Promise.all([
        Promise.all(ids.map(async (id) => (await store.issuing.getById(organization.id, id))!)),
        withFacts ? store.quoteLinks.acceptancesOf(organization.id, ids) : null,
        withFacts ? store.quoteLinks.changeRequestsOf(organization.id, ids) : null,
      ]);
      const latest = documents.at(-1)!;
      const [derived] = await deriveStates(store, organization.id, [latest], todayFor(organization, c.get('now')()));
      const items = chain.map((r, i) => {
        const d = documents[i]!;
        const before = documents[i - 1];
        const money = (minor: bigint) => formatMoney({ minor, currency: d.currency as Currency });
        const acceptance = acceptances?.get(r.id);
        return {
          id: r.id,
          displayNumber: documentNumberLabel('QUOTE', r.number),
          round: r.round,
          date: r.documentDate,
          sentAt: r.issuedAt.toISOString(),
          currency: r.currency,
          amount: money(r.grossMinor),
          difference: before ? money(r.grossMinor - before.grossMinor) : null,
          ...(before ? roundLineChanges(before.lines, d.lines) : { added: [], removed: [] }),
          requests: (requests?.get(r.id) ?? []).map((q) => ({ note: q.note, at: q.createdAt.toISOString() })),
          acceptance: acceptance ? serializeAcceptance(acceptance) : null,
        };
      });
      const state = quotePlaceStateOf({ status: derived!.quote!.status, accepted: acceptances?.has(latest.id) ?? false, asked: requests?.has(latest.id) ?? false });
      return c.json({ state, latestId: latest.id, items: items.reverse() }, 200);
    },
  );

  // ---- Not sent yet ------------------------------------------------------------------------------------------------

  type DraftBody = z.infer<typeof QuoteDraftBodySchema>;

  /** What the list shows of a draft, and its ids checked against this profile. */
  async function draftOf(organization: Organization, body: DraftBody, today: IsoDate): Promise<QuoteDraftPatch> {
    if (body.customerId && !(await store.customers.getById(organization.id, body.customerId))) throw new ApiError('NOT_FOUND', 'No such customer', { field: 'customerId' });
    if (body.replacesQuoteId && !(await store.issuing.quoteRoundsOf(organization.id, [body.replacesQuoteId])).has(body.replacesQuoteId)) throw new ApiError('NOT_FOUND', 'No such quote', { field: 'replacesQuoteId' });
    return {
      customerId: body.customerId,
      replacesQuoteId: body.replacesQuoteId,
      currency: body.currency,
      title: body.lines.find((l) => l.description.trim())?.description.trim() ?? '',
      grossMinor: await draftGross(organization, body, today),
      validUntil: (body.validUntil as IsoDate | undefined) ?? null,
      body: body as unknown as JsonObject,
    };
  }

  /** The total as the quote would be composed now; null while something in it isn't finished. */
  async function draftGross(organization: Organization, body: DraftBody, today: IsoDate): Promise<bigint | null> {
    const issuer = await store.issuing.getIssuer(organization.id);
    const lines = body.lines.filter((l) => l.description.trim() || l.unitPrice.trim());
    if (!issuer || lines.length === 0) return null;
    const currency = body.currency as Currency;
    try {
      return composeDocument({
        pack: withIssuingCurrencies(organizationRules(issuer.country, organization), await foreignCurrencyOn(store, organization)),
        docType: 'QUOTE',
        currency,
        documentDate: today,
        dealerType: issuer.dealerType,
        ...(organizationRules(issuer.country, organization).vat.statutory ? {} : { vatRateBasisPoints: issuer.taxRateBasisPoints ?? 0 }),
        documentDiscountMinor: body.discount?.trim() ? parseAmount(body.discount, currency, 'discount') : 0n,
        pricesIncludeVat: body.pricesIncludeVat,
        lines: lines.map((l) => ({
          description: l.description.trim() || '-',
          kind: l.kind,
          quantityMilli: parseQuantity(l.quantity),
          unitPriceMinor: parseAmount(l.unitPrice, currency, 'unitPrice'),
          discountMinor: l.discount?.trim() ? parseAmount(l.discount, currency, 'discount') : 0n,
          ...(l.pricesIncludeVat !== undefined ? { pricesIncludeVat: l.pricesIncludeVat } : {}),
          ...(l.vatExempt ? { vatExempt: true } : {}),
          ...(l.taxRateBasisPoints !== undefined ? { taxRateBasisPoints: l.taxRateBasisPoints } : {}),
        })),
      }).grossMinor;
    } catch (err) {
      if (err instanceof ApiError) return null;
      throw err;
    }
  }

  const draftAnswer = async (organization: Organization, draft: QuoteDraftRecord) => ({ ...(await draftItems(organization, [draft]))[0]!, body: draft.body as unknown as DraftBody });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/quote-drafts',
      tags: ['Quotes'],
      summary: 'Save a quote without sending it',
      description: `MUT-2545. Keeps what the form held, finished or not. It has no number, nobody but who may issue sees it, and it goes once it is sent (\`quoteDraftId\` on POST /v1/issued-documents). 409 CONFLICT (details.reason TOO_MANY_DRAFTS) at ${QUOTE_DRAFTS_MAX}. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { body: jsonBody(QuoteDraftBodySchema) },
      responses: { 201: json('Saved', QuoteDraftSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await draftsProfile(c);
      const now = c.get('now')();
      const patch = await draftOf(organization, c.req.valid('json'), todayFor(organization, now));
      if ((await store.quoteDrafts.list(organization.id)).length >= QUOTE_DRAFTS_MAX) throw new ApiError('CONFLICT', 'Send or delete a draft first', { reason: 'TOO_MANY_DRAFTS', maximum: QUOTE_DRAFTS_MAX });
      const draft = await store.quoteDrafts.create({ ...patch, id: randomUUID(), organizationId: organization.id, createdByUserId: sessionAuth(c).user.id, createdAt: now });
      return c.json(await draftAnswer(organization, draft), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/quote-drafts/{draftId}',
      tags: ['Quotes'],
      summary: 'A quote not sent yet',
      description: `MUT-2545. Who may issue. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:read')] as const,
      request: { params: QuoteDraftIdParamSchema },
      responses: { 200: json('The draft', QuoteDraftSchema), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await draftsProfile(c);
      const draft = await store.quoteDrafts.get(organization.id, c.req.valid('param').draftId);
      if (!draft) throw new ApiError('NOT_FOUND', 'No such draft');
      return c.json(await draftAnswer(organization, draft), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/quote-drafts/{draftId}',
      tags: ['Quotes'],
      summary: 'Save a draft again',
      description: `MUT-2545. Replaces what it held. \`version\` is the one it was read at: 409 CONFLICT (details.reason DRAFT_CHANGED) when it was saved elsewhere since. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: QuoteDraftIdParamSchema, body: jsonBody(UpdateQuoteDraftSchema) },
      responses: { 200: json('Saved', QuoteDraftSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await draftsProfile(c);
      const now = c.get('now')();
      const { version, body } = c.req.valid('json');
      const result = await store.quoteDrafts.update(organization.id, c.req.valid('param').draftId, await draftOf(organization, body, todayFor(organization, now)), now, version);
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such draft');
      if (result.kind === 'version_mismatch') throw new ApiError('CONFLICT', 'This draft was saved elsewhere meanwhile', { reason: 'DRAFT_CHANGED', version: result.draft.version });
      return c.json(await draftAnswer(organization, result.draft), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/quote-drafts/{draftId}',
      tags: ['Quotes'],
      summary: 'Delete a draft',
      description: `MUT-2545. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: QuoteDraftIdParamSchema },
      responses: { 200: json('Deleted', z.object({ deleted: z.literal(true) })), ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const organization = await draftsProfile(c);
      if (!(await store.quoteDrafts.remove(organization.id, c.req.valid('param').draftId))) throw new ApiError('NOT_FOUND', 'No such draft');
      return c.json({ deleted: true as const }, 200);
    },
  );

  return app;
}
