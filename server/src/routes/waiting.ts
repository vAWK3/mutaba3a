import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { readableBooksOf } from '../accountant-messages/recipients.js';
import { clientBooksOf } from '../accountants/grants.js';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ACCOUNTANT_PLAN_OFF, clientCapOf, resolveAccountantPlan, type AccountantPlanConfig } from '../billing/accountant-plan.js';
import type { OfficeRequestsReader } from '../document-requests/office-side.js';
import { ApiError } from '../errors.js';
import { featureOn } from '../feature-grants.js';
import { booksMonths } from '../books/months.js';
import { booksCheckAccess } from '../books-check/access.js';
import { roleNotPermitted } from '../auth/firm-roles.js';
import { booksMonthsRoute } from './books-months.js';
import { invoicingOn } from '../issuing/invoicing-on.js';
import { isBusinessProfile } from '../personal-profile.js';
import { payrollClientsOf } from '../payroll/access.js';
import type { LedgerStore, VatClientView } from '../repositories/ports.js';
import { CurrencySchema, ErrorEnvelopeSchema } from '../schemas.js';
import { VAT_PERIOD_KINDS } from '../vat-periods/types.js';
import { buildWaiting } from '../waiting/build.js';
import { DESK_WAITING_SOURCES } from '../waiting/desk-sources.js';
import { PROFILE_WAITING_SOURCES, profileWaitingReads, WAITING_SECTIONS, waitingSectionOf } from '../waiting/profile-sources.js';
import { OLDER_MONTHS, SECTION_ITEMS, WAITING_ACTIONS, WAITING_FILTERS, WAITING_ITEMS, WAITING_OPENS, WAITING_SOURCES, type ProfileWaitingContext, type WaitingPayload } from '../waiting/types.js';
import { homeContextFor } from './profile-home.js';
import { reviewScopeOf, type ReviewRouteOptions } from './review.js';
import { PERSON } from './security.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-2542 (epic MUT-2445, ADR-758): Waiting for you, everything that waits on a person, with its count and first rows.
 *
 *   GET /v1/waiting            on one profile (X-Mutaba3a-Profile), for its members; an accountant is refused
 *   GET /v1/waiting/{source}   MUT-2767: one of the sections whose rows are marked together, whole
 *   GET /v1/clients/waiting    across the accountant's client books (session only, no profile header)
 *
 * `/v1/review` and `/v1/review/counts` are untouched: a client that reads those counts gets what it always got.
 */
export const WAITING_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/waiting', 'GET /v1/waiting/:source', 'GET /v1/books/months']);
export const CLIENTS_WAITING_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/clients/waiting']);

const SINCE = 'Since 1.591.0-mut2542.';
const SECTION_SINCE = 'Since 1.665.0-mut2767.';
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ format: 'date' });
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });

export const WaitingItemSchema = z
  .object({
    id: z.string().openapi({ description: '`<source>:<id>`: stable across reads, unique in the answer.' }),
    action: z.enum(WAITING_ACTIONS).openapi({ description: 'The one thing to do about it. A client that does not know the value offers Open.' }),
    opens: z.object({ kind: z.enum(WAITING_OPENS), id: z.string(), params: z.record(z.string(), z.string()).optional() }).openapi({ description: 'The record to open, with the screen the client already has for it.' }),
    party: z.string().nullable(),
    number: z.string().nullable(),
    amountMinor: z.string().nullable().openapi({ description: 'Minor units of `currency` (ADR-004). Never add two currencies.' }),
    currency: CurrencySchema.nullable(),
    dueOn: isoDate.nullable(),
    at: z.string().datetime().nullable().openapi({ description: 'When it started to wait.' }),
    note: z.string().nullable().openapi({ description: 'Someone’s own words: why an expense was sent back, what the accountant asked for.' }),
    count: z.number().int().nonnegative().nullable().openapi({ description: 'How many, where one row stands for several.' }),
    period: z.object({ key: z.string(), kind: z.enum(VAT_PERIOD_KINDS), year: z.number().int(), firstMonth: z.number().int(), lastMonth: z.number().int() }).nullable(),
    client: z.object({ profileId: z.string(), name: z.string() }).nullable().openapi({ description: 'On the desk: whose it is. Null on a profile.' }),
  })
  .openapi('WaitingItem');

export const WaitingSchema = z
  .object({
    status: z.enum(['ok', 'partial']),
    failed: z.array(z.object({ source: z.enum(WAITING_SOURCES), filter: z.enum(WAITING_FILTERS) })).openapi({ description: 'The sources that could not be read this time: say so, never "nothing waits".' }),
    total: z.number().int().nonnegative().openapi({ description: 'How many things wait: the number beside Waiting for you. Since 1.665.0-mut2767 a thing in two groups counts once, so it can be less than the groups’ counts together.' }),
    groups: z.array(
      z.object({
        source: z.enum(WAITING_SOURCES),
        filter: z.enum(WAITING_FILTERS),
        count: z.number().int().positive(),
        items: z.array(WaitingItemSchema).max(WAITING_ITEMS),
      }).openapi('WaitingGroup'),
    ),
    generatedAt: z.string().datetime(),
  })
  .openapi('Waiting');

export const WaitingSectionSchema = z
  .object({
    source: z.enum(WAITING_SECTIONS),
    count: z.number().int().nonnegative(),
    items: z.array(WaitingItemSchema).max(SECTION_ITEMS),
    older: z.object({ before: isoDate, count: z.number().int().nonnegative(), items: z.array(WaitingItemSchema).max(SECTION_ITEMS) }).openapi({ description: 'The rows dated before `before`.' }),
    notForInvoiceAllowed: z.boolean().nullable().openapi({ description: 'Whether the country’s rules let income be marked Not for invoice; null on Needs receipt.' }),
  })
  .openapi('WaitingSection');

export interface WaitingRouteOptions {
  store: LedgerStore;
  review: ReviewRouteOptions;
  reviewInbox: boolean;
  form101: boolean;
  accountantPlan?: AccountantPlanConfig | undefined;
  /** VAT periods are followed here. */
  vatPeriods: boolean;
  /** A Tax Authority connection is configured. */
  taxAuthority: boolean;
  /** MUT-2694: the office's document requests, beneath the guard; null without Makhzan. */
  officeRequests?: OfficeRequestsReader | null;
}

export function waitingRoutes(options: WaitingRouteOptions): OpenAPIHono<AppEnv> {
  const { store } = options;
  const plan = options.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const app = new OpenAPIHono<AppEnv>();
  const report = (c: { get(key: 'reportError'): (err: Error) => void }) => (source: string, reason: 'error' | 'timeout', err: unknown) =>
    c.get('reportError')(reason === 'timeout' ? new Error(`waiting source ${source} ran out of time`) : new Error(`waiting source ${source} failed`, { cause: err }));

  /** Everything a profile's sources ask about; an accountant on a client's profile is refused. */
  async function profileContext(c: Context<AppEnv>, books = false): Promise<ProfileWaitingContext> {
    const { organization, user, membershipRole } = sessionAuth(c);
    if (!membershipRole) throw new ApiError('ROLE_NOT_PERMITTED', 'Waiting for you is for the people of the profile', { action: 'waiting', role: 'ACCOUNTANT' });
    const home = await homeContextFor(c, store, organization, { role: membershipRole });
    const business = isBusinessProfile(organization);
    return {
      ...home,
      // MUT-1851: the portal has no page to open them on before MUT-2690.
      clientRequests: c.req.header('x-app-platform') ? (home.clientRequests ?? null) : null,
      userId: user.id,
      business,
      books,
      reads: profileWaitingReads(store, organization.id),
      review: options.reviewInbox ? await reviewScopeOf(c, store, options.review) : null,
      on: {
        form101: options.form101,
        budget: await featureOn(c, store, 'budget'),
        quoteAccept: await featureOn(c, store, 'quote_accept'),
        ownerInvites: c.get('ownerInvites'),
        conversations: c.get('accountantThreads'),
        needsInvoices: business && (organization.issuesInvoicesElsewhere === true || !(await invoicingOn(store, organization, c.get('invoicingForAll') ?? false, c.get('malafatFirmIssuing') ?? false))),
      },
    };
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/waiting',
      tags: ['Waiting for you'],
      summary: 'Everything waiting for you on this profile (MUT-2542)',
      description: `One group per list with something in it, in the page’s order: its count and its first ${WAITING_ITEMS} rows, from one read. Only what your role can open; a submitter gets their own expenses that came back. A source that fails or runs late is in \`failed\` and the rest are answered. 403 for an accountant (GET /v1/clients/waiting is theirs). \`Cache-Control: private, no-store\`. ${SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: z.object({ books: z.literal('1').optional().openapi({ description: 'MUT-2817, since 1.672.0-mut2817: statements in their own group (`statements`) instead of inside `review`, and `books_check` as the month pages count it (every month, without receipts to review and missing receipts). Without it, nothing changes.' }) }) },
      responses: { 200: { description: 'What waits', content: { 'application/json': { schema: WaitingSchema } } }, ...errorResponses },
    }),
    async (c) => {
      const payload = await buildWaiting(
        await profileContext(c, c.req.valid('query').books === '1'),
        PROFILE_WAITING_SOURCES,
        { onSourceFailed: report(c) },
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json(payload as WaitingPayload as z.infer<typeof WaitingSchema>, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/waiting/{source}',
      tags: ['Waiting for you'],
      summary: 'One section of Waiting for you, whole (MUT-2767)',
      description: `To issue, To attach and Needs receipt, whose rows are marked together: up to ${SECTION_ITEMS} rows of the last ${OLDER_MONTHS} months, and apart from them up to ${SECTION_ITEMS} dated before \`older.before\`. \`count\` is the section’s whole count, as GET /v1/waiting gives it. Mark expenses with POST /v1/expenses/needs-receipt/waive and income with POST /v1/documents-due/not-for-invoice (offer that only while \`notForInvoiceAllowed\`). A repeat date (\`opens.params.entry\` \`repeat\`) and statement income (\`opens.kind\` \`INCOME\`) take no mark. 404 where the section is not this person’s to open; 403 for an accountant. \`Cache-Control: private, no-store\`. ${SECTION_SINCE}`,
      security: PERSON,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: z.object({ source: z.enum(WAITING_SECTIONS) }) },
      responses: { 200: { description: 'The section', content: { 'application/json': { schema: WaitingSectionSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { source } = c.req.valid('param');
      const section = await waitingSectionOf(await profileContext(c), source);
      if (!section) throw new ApiError('NOT_FOUND', 'No such section on this profile');
      c.header('Cache-Control', 'private, no-store');
      return c.json({ source, ...section } as z.infer<typeof WaitingSectionSchema>, 200);
    },
  );

  booksMonthsRoute(app, async (c, year) => {
    const ctx = await profileContext(c);
    const { organization, firmRole } = sessionAuth(c);
    if ((await booksCheckAccess(store, organization, firmRole, ctx.now)) === 'none') throw roleNotPermitted('SUBMITTER', { action: 'books' });
    return booksMonths({ store, organization, year: year ?? Number(ctx.today.slice(0, 4)), today: ctx.today, now: ctx.now, business: ctx.business, review: ctx.review, booksCheck: ctx.flags.booksCheck, needsInvoices: ctx.on.needsInvoices });
  });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/clients/waiting',
      tags: ['Waiting for you'],
      summary: 'Everything waiting for you across your client books (MUT-2542)',
      description: `For an accountant: the client books GET /v1/clients lists as active and readable (staff: the clients they manage), and the customers they created who have not signed in. Same shape as GET /v1/waiting; each row names its \`client\`. Empty for a person with neither. MUT-2575 (since 1.644.0-mut2576): \`payroll_hours\`, one row per client and month of hours an HR app filed, while an employee in it has no payslip or one older than the hours; \`opens\` is \`PAYROLL_MONTH\` with the month (YYYY-MM) as \`id\`, \`count\` the employees. Left out for anyone who may not read those hours. MUT-2694 (since 1.673.0-mut2694): \`document_request\`, one row per request of the office that needs it; \`opens\` is \`DOCUMENT_REQUEST\` with the request’s id, \`params.reason\` is \`TO_REVIEW\` (\`count\` documents came that nobody of the office opened, added or sent back), \`DECLINED\` (nobody opened the request since) or \`NOT_DELIVERED\` (the last email did not arrive). 404 while accountant access is off. \`Cache-Control: private, no-store\`. ${SINCE}`,
      security: [{ session: [] }, { deviceSession: [] }],
      responses: { 200: { description: 'What waits', content: { 'application/json': { schema: WaitingSchema } } }, 404: errorResponse('Accountant access is off on this server') },
    }),
    async (c) => {
      const userId = c.get('identity').user.id;
      const now = c.get('now')();
      const resolved = plan.on ? resolveAccountantPlan(userId, await store.billing.factsFor({ ownerUserIds: [userId], organizationIds: [] }), now) : null;
      // The desk's own rows (GET /v1/clients): an ended grant, a closing owner, a book past the plan and a client staff don't manage are out.
      const books = await clientBooksOf(store, userId, resolved ? clientCapOf(resolved, plan) : null, undefined, undefined, false, c.get('accountantOffice'));
      const rows = books.rows.filter((r) => r.status === 'active' && !r.needsPlan);
      const ids = rows.map((r) => r.profileId);
      const conversations = c.get('accountantThreads');
      const [organizations, approval, conversationBooks, payrollClients] = await Promise.all([
        ids.length > 0 ? store.organizations.getByIds(ids) : [],
        store.provision.approvalOf(userId),
        conversations ? readableBooksOf({ store, accountantPlan: plan, pushEnabled: false }, userId, now) : [],
        // MUT-2574: whose Form 101s they may check.
        options.form101 ? payrollClientsOf(store, userId, ids, c.get('accountantOffice')) : [],
      ]);
      const byId = new Map(organizations.map((o) => [o.id, o]));
      let views: Promise<Map<string, VatClientView>> | null = null;
      const payload = await buildWaiting(
        {
          store,
          userId,
          now,
          clients: rows.flatMap((r) => {
            const o = byId.get(r.profileId);
            return o ? [{ profileId: r.profileId, name: r.name, business: o.personalOwnerUserId === null, timezone: o.timezone }] : [];
          }),
          conversationBooks,
          payrollClients,
          hoursDesk: c.get('payrollHoursDesk'),
          officeRequests: options.officeRequests ?? null,
          vatViews: () => (views ??= store.vatPeriods.viewsOf(ids)),
          on: {
            conversations,
            conversationKinds: c.get('documentInquiries') ? ['accountant', 'document_inquiry'] : ['accountant'],
            vatPeriods: options.vatPeriods,
            holds: options.taxAuthority,
            form101: options.form101,
            customers: approval?.enabled === true,
          },
        },
        DESK_WAITING_SOURCES,
        { onSourceFailed: report(c) },
      );
      c.header('Cache-Control', 'private, no-store');
      return c.json(payload as z.infer<typeof WaitingSchema>, 200);
    },
  );

  return app;
}
