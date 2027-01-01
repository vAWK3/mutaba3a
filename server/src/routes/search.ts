import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { readableClients, searchableClients } from '../accountants/document-search-access.js';
import { parseDocumentSearch, searchedDocument } from '../accountants/document-search.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { documentNumberLabel } from '../issuing/labels.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore } from '../repositories/ports.js';
import { CurrencySchema, ErrorEnvelopeSchema, IsoDateSchema, IssuedDocTypeSchema } from '../schemas.js';
import { ownBusinesses, searchedProfile, type SearchedProfile, type SearchFlags } from '../search/access.js';
import { nameRank, parseSearchTerm, SEARCH_KINDS, SEARCH_MAX_QUERY, shownNumber, textFound, type SearchTerm } from '../search/global-search.js';
import { runSearch, SEARCH_GROUP_ITEMS, SEARCH_ONE_KIND_ITEMS, type FoundItem } from '../search/run.js';
import { foldText } from '../text/search-fold.js';
import { PERSON } from './security.js';
import { errorResponses, validationResponse } from './shared.js';

/**
 * MUT-2546 (epic MUT-2445, ADR-765): one search over everything a person may open.
 *
 *   POST /v1/search            one profile (X-Mutaba3a-Profile), for its members and its accountant
 *   POST /v1/me/search         every business the person is a member of (session only, no profile header)
 *   POST /v1/clients/search    an accountant's clients and their issued documents (session only)
 *
 * Reads, sent as a POST: what is typed is a customer's name or phone, and a request log keeps an address. Never logged
 * here either. What is searched: search/access.ts. What matches: search/global-search.ts.
 */
export const SEARCH_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['POST /v1/me/search', 'POST /v1/clients/search']);
export const CLIENTS_SEARCH_ENDPOINTS: ReadonlySet<string> = new Set(['POST /v1/clients/search']);
export const SEARCHES_PER_MINUTE = 120;

const SINCE = 'Since 1.601.0-mut2546.';
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const tooMany = { 429: errorResponse(`RATE_LIMITED: more than ${SEARCHES_PER_MINUTE} searches a minute, the three routes together`) };

const typed = z.string().trim().min(1).max(SEARCH_MAX_QUERY).openapi({ description: 'A name, a number, an amount or a phone, in any script. Under 2 letters or 2 digits answers nothing.' });
const SearchRequestSchema = z
  .object({ q: typed, kind: z.enum(SEARCH_KINDS).optional().openapi({ description: `That group alone, up to ${SEARCH_ONE_KIND_ITEMS} rows.` }) })
  .openapi('SearchRequest');
const ClientsSearchRequestSchema = z.object({ q: typed }).openapi('ClientsSearchRequest');

const amountMinor = z.string().openapi({ description: 'Minor units of `currency` (ADR-004). Never add two currencies.' });
const SearchItemSchema = z
  .object({
    id: z.string().uuid(),
    profileId: z.string().uuid(),
    profileName: z.string().openapi({ description: 'Whose record it is' }),
    name: z.string().nullable().openapi({ description: 'The customer, supplier or project; a record’s other side.' }),
    detail: z.string().nullable().openapi({ description: 'An expense’s or a bill’s title, a quote’s first line, a project’s customer.' }),
    number: z.string().nullable().openapi({ description: 'As shown (PR-0007).' }),
    amountMinor: amountMinor.nullable(),
    currency: CurrencySchema.nullable(),
    on: IsoDateSchema.nullable().openapi({ description: 'The record’s day; a bill’s and a cheque’s due date.' }),
    docType: IssuedDocTypeSchema.nullable(),
    round: z.number().int().positive().nullable().openapi({ description: 'A quote’s latest round.' }),
    direction: z.enum(['RECEIVED', 'ISSUED']).nullable().openapi({ description: 'A cheque’s.' }),
    draft: z.boolean().openapi({ description: 'A quote not sent yet; only for who may issue.' }),
    balances: z.array(z.object({ currency: CurrencySchema, amountMinor })).openapi({ description: 'What a customer owes; what is left to pay a supplier.' }),
  })
  .openapi('SearchItem');
export const SearchResultsSchema = z
  .object({ groups: z.array(z.object({ kind: z.enum(SEARCH_KINDS), items: z.array(SearchItemSchema), more: z.boolean() }).openapi('SearchGroup')) })
  .openapi('SearchResults');
const ClientsSearchResultsSchema = z
  .object({
    clients: z.array(z.object({ profileId: z.string().uuid(), name: z.string(), ownerName: z.string().nullable() }).openapi('ClientSearchMatch')),
    documents: z.array(SearchItemSchema),
    more: z.object({ clients: z.boolean(), documents: z.boolean() }),
  })
  .openapi('ClientsSearchResults');

type Item = z.infer<typeof SearchItemSchema>;
type Results = z.infer<typeof SearchResultsSchema>;

function serializeItem({ hit, profile, draft, balances }: FoundItem): Item {
  return {
    id: hit.id,
    profileId: hit.organizationId,
    profileName: profile.organization.name,
    name: hit.name,
    detail: hit.detail,
    number: shownNumber(hit),
    amountMinor: hit.amountMinor?.toString() ?? null,
    currency: hit.currency as Item['currency'],
    on: hit.on,
    docType: hit.docType ?? null,
    round: hit.round ?? null,
    direction: hit.direction ?? null,
    draft,
    balances: balances.map((b) => ({ currency: b.currency as NonNullable<Item['currency']>, amountMinor: b.minor.toString() })),
  };
}

export function searchRoutes(options: { store: LedgerStore; limiter: RateLimiter; accountantPlan?: AccountantPlanConfig }): OpenAPIHono<AppEnv> {
  const { store, limiter } = options;
  const accountantPlan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  /** The one budget of the three routes, spent only by a search that reads. */
  async function spend(c: Context<AppEnv>, userId: string): Promise<void> {
    const budget = await limiter.check(`search:${userId}`, c.get('now')());
    if (budget.allowed) return;
    c.header('Retry-After', String(budget.retryAfterSeconds));
    throw new ApiError('RATE_LIMITED', 'Too many searches; try again in a moment', { retryAfterSeconds: budget.retryAfterSeconds });
  }
  const flagsOf = (c: Context<AppEnv>): SearchFlags => ({
    quotes: c.get('quotes') === true,
    cheques: c.get('cheques') === true,
    projectsV2: c.get('projectsV2') === true,
    invoicingForAll: c.get('invoicingForAll'),
    malafatFirmIssuing: c.get('malafatFirmIssuing'),
    malafatMoneyRights: c.get('malafatMoneyRights') === true,
  });
  const answer = async (profiles: readonly SearchedProfile[], term: SearchTerm, kind: z.infer<typeof SearchRequestSchema>['kind']): Promise<Results> => ({
    groups: (await runSearch(store, profiles, term, kind ?? null)).map((g) => ({ ...g, items: g.items.map(serializeItem) })),
  });

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/search',
      tags: ['Search'],
      summary: 'Search everything on this profile (MUT-2546)',
      description: `Customers, suppliers, quotes, issued documents, expenses, bills, cheques and projects, by name, number, amount or phone; at most ${SEARCH_GROUP_ITEMS} of each, and only the groups with a match. Only what the person's role would list: a submitter their own expenses; an accountant never a quote not sent yet, nor an expense without a receipt. Changes nothing; a read-only profile answers. \`Cache-Control: no-store\`. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: SearchRequestSchema } } } },
      responses: { 200: { description: 'The matches', content: { 'application/json': { schema: SearchResultsSchema } } }, ...validationResponse, ...errorResponses, ...tooMany },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { q, kind } = c.req.valid('json');
      const term = parseSearchTerm(q);
      if (!term) return c.json({ groups: [] }, 200);
      const { organization, user, membershipRole, writerOfRecord } = sessionAuth(c);
      await spend(c, user.id);
      const profile = await searchedProfile(store, { organization, userId: user.id, membershipRole, malafatWrites: writerOfRecord === 'MALAFAT', guard: c.get('storeGuard')! }, flagsOf(c), c.get('now')());
      return c.json(await answer([profile], term, kind), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/me/search',
      tags: ['Search'],
      summary: 'Search every business of yours (MUT-2546)',
      description: `POST /v1/search over every business you are a member of, each by your role there; the list is your memberships', never the request's. Personal and locked profiles, and client books, are left out. Each match names its \`profileName\`. ${SINCE}`,
      security: PERSON,
      request: { body: { required: true, content: { 'application/json': { schema: SearchRequestSchema } } } },
      responses: { 200: { description: 'The matches', content: { 'application/json': { schema: SearchResultsSchema } } }, ...validationResponse, 401: errorResponse('UNAUTHENTICATED'), ...tooMany },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { q, kind } = c.req.valid('json');
      const term = parseSearchTerm(q);
      if (!term) return c.json({ groups: [] }, 200);
      const userId = c.get('identity').user.id;
      await spend(c, userId);
      const profiles = await ownBusinesses(store, userId, flagsOf(c), c.get('now')(), c.get('billingGate') === true);
      return c.json(await answer(profiles, term, kind), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/search',
      tags: ['Search'],
      summary: 'Search your clients and their issued documents (MUT-2546)',
      description: `For an accountant: the client books GET /v1/clients lists as active and readable (staff: the clients they manage), by name, and their issued documents as GET /v1/clients/documents finds them. Empty for a person with no client books. 404 while accountant access is off. ${SINCE}`,
      security: PERSON,
      request: { body: { required: true, content: { 'application/json': { schema: ClientsSearchRequestSchema } } } },
      responses: { 200: { description: 'The matches', content: { 'application/json': { schema: ClientsSearchResultsSchema } } }, ...validationResponse, 401: errorResponse('UNAUTHENTICATED'), 404: errorResponse('Accountant access is off on this server'), ...tooMany },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { q } = c.req.valid('json');
      const term = parseSearchTerm(q);
      if (!term) return c.json({ clients: [], documents: [], more: { clients: false, documents: false } }, 200);
      const userId = c.get('identity').user.id;
      await spend(c, userId);
      const access = { store, userId, now: c.get('now')(), accountantPlan, accountantOffice: c.get('accountantOffice'), invoicingForAll: c.get('invoicingForAll'), malafatFirmIssuing: c.get('malafatFirmIssuing'), mine: false };
      const rows = await readableClients(access);
      const clients = rows
        .filter((r) => textFound(term, [r.name, r.ownerName]))
        .sort((a, b) => nameRank(term, a.name) - nameRank(term, b.name) || (foldText(a.name) < foldText(b.name) ? -1 : 1));
      const search = parseDocumentSearch(q);
      const books = search ? await searchableClients(access, rows) : [];
      const found = search && books.length > 0 ? await store.issuing.searchAcross(books.map((b) => b.organization.id), search, SEARCH_GROUP_ITEMS) : { items: [], more: false };
      const nameOf = new Map(books.map((b) => [b.organization.id, b.clientName]));
      return c.json(
        {
          clients: clients.slice(0, SEARCH_GROUP_ITEMS).map((r) => ({ profileId: r.profileId, name: r.name, ownerName: r.ownerName })),
          documents: found.items.map((d): Item => ({
            id: d.id,
            profileId: d.organizationId,
            profileName: nameOf.get(d.organizationId)!,
            name: searchedDocument(d).customerName,
            detail: null,
            number: documentNumberLabel(d.docType, d.number),
            amountMinor: d.grossMinor.toString(),
            currency: d.currency as Item['currency'],
            on: d.documentDate,
            docType: d.docType,
            round: null,
            direction: null,
            draft: false,
            balances: [],
          })),
          more: { clients: clients.length > SEARCH_GROUP_ITEMS, documents: found.more },
        },
        200,
      );
    },
  );

  return app;
}
