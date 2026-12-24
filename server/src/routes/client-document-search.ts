import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { searchableClients } from '../accountants/document-search-access.js';
import { documentMatch, parseDocumentSearch, searchedDocument } from '../accountants/document-search.js';
import { todayFor } from '../agreements/compose.js';
import type { AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import { ApiError } from '../errors.js';
import { deriveStates } from '../issuing/derive-states.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { formatMoney, type Currency } from '../money.js';
import type { RateLimiter } from '../rate-limit.js';
import type { IssuedDocumentRecord, LedgerStore } from '../repositories/ports.js';
import { ClientDocumentSearchQuerySchema, ClientDocumentSearchSchema, ErrorEnvelopeSchema } from '../schemas.js';

/**
 * MUT-1837 (epic MUT-1540): the desk's search box over the issued documents of every client book the accountant can
 * open. Session only, no X-Mutaba3a-Profile. Whose documents: accountants/document-search-access.ts, on every request.
 * What matches: accountants/document-search.ts. The query is never logged.
 */
export const CLIENT_DOCUMENT_SEARCH_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/clients/documents']);
export const CLIENT_DOCUMENT_SEARCH_ENDPOINTS: ReadonlySet<string> = CLIENT_DOCUMENT_SEARCH_ORGANIZATION_INDEPENDENT_ROUTES;
export const CLIENT_DOCUMENT_SEARCHES_PER_MINUTE = 120;

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export function clientDocumentSearchRoutes(options: { store: LedgerStore; limiter: RateLimiter; accountantPlan?: AccountantPlanConfig }): OpenAPIHono<AppEnv> {
  const { store, limiter } = options;
  const accountantPlan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/documents',
      tags: ['Sessions'],
      summary: 'Search the issued documents of your client books (MUT-1837)',
      description:
        'For an accountant: every client book GET /v1/clients lists as active and readable (staff: the clients they manage), except profiles with no issued documents. Matches the exact document number (as stored or as shown, PR-0007), the exact total in any currency, or the customer’s name (at least 3 characters, or 2 digits for a number; less answers an empty list). ' +
        'Newest first, at most `limit`; `more` says others were left out: there is no cursor and no total. Empty for a person with no client books. Since 1.575.0-mut1837.',
      security: SESSION_ONLY,
      request: { query: ClientDocumentSearchQuerySchema },
      responses: {
        200: { description: 'The matches', content: { 'application/json': { schema: ClientDocumentSearchSchema } } },
        404: errorResponse('Accountant access is off on this server'),
        422: errorResponse('VALIDATION_FAILED: `q` empty or past 80 characters, or `limit` past 20'),
        429: errorResponse(`RATE_LIMITED: more than ${CLIENT_DOCUMENT_SEARCHES_PER_MINUTE} searches a minute`),
      },
    }),
    async (c) => {
      c.header('Cache-Control', 'no-store');
      const { q, limit, mine } = c.req.valid('query');
      const search = parseDocumentSearch(q);
      if (!search) return c.json({ items: [], more: false }, 200);
      const userId = c.get('identity').user.id;
      const now = c.get('now')();
      const budget = await limiter.check(`client-documents:${userId}`, now);
      if (!budget.allowed) {
        c.header('Retry-After', String(budget.retryAfterSeconds));
        throw new ApiError('RATE_LIMITED', 'Too many searches; try again in a moment', { retryAfterSeconds: budget.retryAfterSeconds });
      }
      const clients = await searchableClients({ store, userId, now, accountantPlan, accountantOffice: c.get('accountantOffice'), invoicingForAll: c.get('invoicingForAll'), malafatFirmIssuing: c.get('malafatFirmIssuing'), mine: mine === 'true' });
      if (clients.length === 0) return c.json({ items: [], more: false }, 200);
      const { items, more } = await store.issuing.searchAcross(clients.map((x) => x.organization.id), search, limit);

      const byClient = new Map(clients.map((x) => [x.organization.id, x]));
      const documentsOf = new Map<string, IssuedDocumentRecord[]>();
      for (const d of items) documentsOf.set(d.organizationId, [...(documentsOf.get(d.organizationId) ?? []), d]);
      const states = await Promise.all([...documentsOf].map(([id, docs]) => deriveStates(store, id, docs, todayFor(byClient.get(id)!.organization, now))));
      const stateOf = new Map(states.flat().map((s) => [s.document.id, s.state]));
      return c.json(
        {
          items: items.map((d) => {
            const state = stateOf.get(d.id)!;
            const searched = searchedDocument(d);
            return {
              profileId: d.organizationId,
              clientName: byClient.get(d.organizationId)!.clientName,
              documentId: d.id,
              docType: d.docType,
              number: d.number,
              displayNumber: documentNumberLabel(d.docType, d.number),
              documentDate: d.documentDate,
              customerName: searched.customerName,
              total: formatMoney({ minor: d.grossMinor, currency: d.currency as Currency }),
              currency: d.currency as Currency,
              state: state.settlement,
              dueDate: state.dueDate,
              matched: documentMatch(search, searched) ?? ('customer' as const),
            };
          }),
          more,
        },
        200,
      );
    },
  );

  return app;
}
