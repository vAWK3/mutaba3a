import { isWalkInSalesCustomer } from '../customers/walk-in.js';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import { spendCreditsBetween, withSpendCredits } from '../summaries/spend-credits.js';
import { invoiceSplitOf, serializeInvoiceSplit } from '../income/invoice-split.js';
import { lazyPostingOf, requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { crossRates, type CachedFxRates, type FxRate } from '../fx-rates.js';
import { visibleVerdictProfilesOf } from '../profile-visibility.js';
import { baseProfileOf, composeVerdict, type VerdictProfileInput } from '../summaries/verdict.js';
import { SENTRY_RULES } from '../observability/sentry-rules.js';
import type { VerdictUnavailableCode } from '../schemas.js';
import { assertIsoDate, DAYS_IN_FUTURE_LIMIT, DAYS_IN_PAST_LIMIT, todayFor, validationError, type DateBound } from '../agreements/compose.js';
import { postDueItems } from '../agreements/posting.js';
import { addDays, addMonths, compareIsoDates, daysBetween, endOfMonth, monthOf, type IsoDate } from '../dates.js';
import { ApiError } from '../errors.js';
import { formatMoney, type Currency } from '../money.js';
import { currentProposal } from '../proposals/transitions.js';
import type { AgreementRecord, ExpenseCursor, ExpensePage, ExpenseRecord, FeeProposalRecord, InstallmentRecord, LedgerStore, Organization, ProjectRecord, ReceivableRecord } from '../repositories/ports.js';
import { latestTerms, termsTimeline } from '../retainers/terms.js';
import { ACTIVITY_RANGE_MAX_MONTHS, ActivitySummaryQuerySchema, ActivitySummarySchema, VerdictQuerySchema, VerdictSchema, CustomerIdParamSchema, CustomerSummarySchema, OrganizationSummarySchema, PeriodSummaryQuerySchema, PeriodSummarySchema, ProjectIdParamSchema, ProjectSummaryResponseSchema, SummaryCurrencyQuerySchema, WithholdingSummaryQuerySchema, WithholdingSummarySchema } from '../schemas.js';
import { offersWithholding } from '../jurisdictions/offered.js';
import { withholdingByClient, withholdingTotals } from '../summaries/withholding.js';
import type { Logger } from '../logger.js';
import { ledgerEntries } from '../statements/lines.js';
import { summarizePeriod } from '../statements/period.js';
import { listAll } from '../repositories/list-all.js';
import { readActivityWindow, readProfileFigures } from '../summaries/profile-figures.js';
import { paidToYouIn } from '../own-withdrawals/income.js';
import { serializePeriodSummary } from '../statements/serialize.js';
import { serializeFeeProposalSummary } from '../serializers.js';
import { summarizeActivity, writtenOffIn } from '../summaries/activity.js';
import { addBuckets, bucketize, countsOn, customerStatus, emptyBuckets, lastPaymentOn, oldestOverdueDueDate, projectFigures, unallocatedOf, type Buckets, type ProjectFigures } from '../summaries/compute.js';
import { errorResponses, notFoundResponse, validationResponse } from './shared.js';
import { COUNTED } from '../expenses/approval.js';
import { projectFiguresByCurrency, serializeProjectCurrencyFigures } from '../projects/figures.js';
import { legacyCurrencyOf } from '../projects/rules.js';
import { PERSON_OR_MALAFAT } from './security.js';

/** MUT-175: Reports reads a hosted profile's expenses too, so like /v1/summaries/expenses it is session-only. */
const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];

/**
 * MUT-447: the verdict reads across the person's profiles, so it carries no `X-Mutaba3a-Profile`, like
 * `GET /v1/entries`. Merged into `app.ts`'s and the local app's organization-independent sets.
 */
/** MUT-535: moved to repositories/list-all.ts; re-exported for the statement tests that import it from here. */
export { listAll };

export const SUMMARY_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['GET /v1/summaries/verdict']);

/**
 * MUT-483 (ADR-227, D5, R4): the rule that closed months can move, said once for the contract and the ADR. A month-close
 * snapshot is a separate decision (D5 B), not this route.
 */
const PERIOD_DESCRIPTION =
  'MUT-483 (ADR-227). Per currency, the customer statement\'s lines (GET /v1/customers/{customerId}/statement) summed across every client, plus payments with no client. ' +
  'billed = gross of the CHARGE lines dated in the period (postingDate); credited = CREDIT lines by effectiveDate; payments = PAYMENT lines by receivedOn; reversals = PAYMENT_REVERSAL lines by the reversal\'s day in the organization timezone, including the original of a corrected payment; refunds = REFUND lines by refundedOn (MUT-643); received = payments − reversals − refunds. A person\'s own undone capture counts nowhere; a payment with no client counts. ' +
  'openingBalance / closingBalance = what clients owe net of money received and not yet applied, at the start of `from` and the end of `to`: the statement balance summed across clients, plus payments with no client. change = closingBalance − openingBalance = billed − received − credited. ' +
  '`to` defaults to the last day of this month, not today, so closingBalance then includes lines dated later this month. With `to` on or after the last line, closingBalance equals GET /v1/summaries/organization outstanding − unallocated. Due items are posted before the figures are read. ' +
  'Figures are the ledger as it stands at asOf: anything dated into a period — a back-dated entry, a correction, a redate, a credit — changes that period. A corrected period matches the books in net, not line for line: a corrected fee shows the replaced charge, a credit for it and the repost, all on the original posting date. ' +
  'With ?currency= one block, all zeros if nothing exists; without it, a block per currency with a line in the period or a balance at either end, sorted by code. Never summed across currencies.';

/** /v1/summaries — the figures Malafat renders (M6 brief §2). Computed on read; nothing is materialized. */
export function summaryRoutes(store: LedgerStore, fxRates: CachedFxRates | null = null, logger: Logger | null = null): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/organization',
      tags: ['Summaries'],
      summary: 'Outstanding, overdue, due today, not yet due, unallocated and proposed per currency, with a row, a status and the open proposals per customer',
      description: 'outstanding = overdue + dueToday + notYetDue over OPEN receivables, where an Owed dated ahead counts from its own date and until then adds no customer row or currency block (MUT-392); unallocated over POSTED payments; proposed over PROPOSED fee proposals (M8) except retainer (RECURRING) ones, whose monthly amount is left out of the sum (MUT-479); every open proposal also appears on its customer\'s row and in counts.openProposals. Due items are posted before the figures are read. ?currency= narrows to one block. Each customer row\'s oldestOverdueDueDate is the earliest due date among the receivables counted in its `overdue`, null exactly when that is 0, and daysOverdue counts from it to `asOf` (MUT-482).',
      security: [{ apiKey: [] }, ...PERSON_OR_MALAFAT],
      middleware: [requireScope('summaries:read')] as const,
      request: { query: SummaryCurrencyQuerySchema },
      responses: { 200: { description: 'Summary', content: { 'application/json': { schema: OrganizationSummarySchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      // MUT-392 review: an Owed dated ahead is left out here, not just from the buckets, so a client or currency with
      // nothing else gets no row of zeros (and no Settled status) until its day.
      const receivables = (await listAll((cursor) => store.receivables.list(organization.id, { status: 'OPEN' }, { limit: 200, cursor }))).filter((r) => countsOn(r, today));
      const payments = await listAll((cursor) => store.payments.list(organization.id, { status: 'POSTED' }, { limit: 200, cursor }));
      // M8 (D17): open proposals ride the summary, so the overview's figure and its pills share one source; a currency with proposals only still gets a block.
      const proposals = await listAll((cursor) => store.feeProposals.list(organization.id, { open: true }, { limit: 200, cursor }));
      const wanted = c.req.valid('query').currency;
      const currencies = [...new Set([...receivables.map((r) => r.currency), ...payments.map((p) => p.currency), ...proposals.map((p) => p.currency)])].sort().filter((cur) => !wanted || cur === wanted);
      const blocks = currencies.map((currency) => {
        const recs = receivables.filter((r) => r.currency === currency);
        const pays = payments.filter((p) => p.currency === currency);
        const props = proposals.filter((p) => p.currency === currency);
        // A session's clientless "Received" capture (MUT-65) has no customer to key a row by; it still counts in this
        // block's own totals above (`total`/`u`, computed over every receivable/payment regardless of customer).
        const byCustomer = new Set([...recs.map((r) => r.customerId), ...pays.map((p) => p.customerId), ...props.map((p) => p.customerId)].filter((id): id is string => id !== null && !isWalkInSalesCustomer(organization.id, id)));
        const fmt = (m: bigint) => formatMoney({ minor: m, currency: currency as Currency });
        const rows = [...byCustomer].sort().map((customerId) => {
          const ownRecs = recs.filter((r) => r.customerId === customerId);
          const b = bucketize(ownRecs, today);
          const own = pays.filter((p) => p.customerId === customerId);
          const u = unallocatedOf(own);
          const ownProposals = props
            .filter((p) => p.customerId === customerId)
            .map((p) => ({ proposalId: p.id, projectId: p.projectId, amount: fmt(p.proposedAmountMinor), proposedOn: p.proposedOn, contingency: p.commissionRateBasisPoints === null ? null : { commissionRateBasisPoints: p.commissionRateBasisPoints, upfrontTreatment: p.upfrontTreatment }, agreementType: p.agreementType }));
          return { customerId, ...bucketsWire(b, fmt), ...overdueSinceWire(oldestOverdueDueDate(ownRecs, today), today), unallocated: fmt(u.amount), lastPaymentOn: lastPaymentOn(own), status: customerStatus(b), proposals: ownProposals };
        });
        const total = bucketize(recs, today);
        const u = unallocatedOf(pays);
        return {
          currency: currency as Currency,
          ...bucketsWire(total, fmt),
          unallocated: fmt(u.amount),
          // MUT-479 (D3): a retainer's monthly amount added to one-off fees would be a figure that means nothing.
          proposed: fmt(props.filter((p) => p.agreementType !== 'RECURRING').reduce((sum, p) => sum + p.proposedAmountMinor, 0n)),
          counts: { customers: rows.length, overdueCustomers: rows.filter((r) => r.status === 'OVERDUE').length, unallocatedPayments: u.count, openProposals: props.length },
          customers: rows,
        };
      });
      return c.json({ asOf: today, currencies: blocks }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/period',
      tags: ['Summaries'],
      summary: 'Billed, received and credited over a period per currency, with the balance at its start and end',
      description: PERIOD_DESCRIPTION,
      security: [{ apiKey: [] }, ...PERSON_OR_MALAFAT],
      middleware: [requireScope('summaries:read')] as const,
      request: { query: PeriodSummaryQuerySchema },
      responses: { 200: { description: 'Period figures', content: { 'application/json': { schema: PeriodSummarySchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const q = c.req.valid('query');
      // Validated before anything is posted, so a refused request writes nothing.
      const { from, to } = reportRange(q, today);
      const currency = q.currency ?? null;
      const started = performance.now();
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      const posted = performance.now();
      const rows = await store.receivables.periodSources(organization.id, currency);
      const read = performance.now();
      const totals = summarizePeriod(ledgerEntries(rows, { asOf: today, timezone: organization.timezone }), { from, to }, currency);
      const summed = performance.now();
      // R5: TD-291's trigger is read off this line (rows per organization, read and sum time). No amounts, no other ids.
      logger?.info(
        { requestId: c.get('requestId'), organizationId: organization.id, rows: { receivables: rows.receivables.length, credits: rows.credits.length, payments: rows.payments.length }, currencies: totals.length, postingMs: ms(posted - started), readMs: ms(read - posted), sumMs: ms(summed - read) },
        'summaries.period',
      );
      return c.json(serializePeriodSummary({ from, to, asOf: today, timezone: organization.timezone, totals }), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/withholding',
      tags: ['Summaries'],
      summary: 'Withholding tax (ניכוי במקור) per client over a period',
      description: 'MUT-1322 (ADR-705): what each client withheld at source from its payments, per currency (never summed across currencies), with the gross those payments settled, the payments behind each row and a total per currency; POSTED payments dated in the range. Defaults to this calendar year. For the annual return: withheld tax is a credit against income tax. Needs `payments:read` beside `summaries:read` since it lists single payments (MUT-2763).',
      security: [{ apiKey: [] }, ...PERSON_OR_MALAFAT],
      middleware: [requireScope('summaries:read'), requireScope('payments:read')] as const,
      request: { query: WithholdingSummaryQuerySchema },
      responses: { 200: { description: 'Withholding per client', content: { 'application/json': { schema: WithholdingSummarySchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      // MUT-2754: as the uniform file, the summary isn't there where the country has no withholding.
      if (!(await offersWithholding(store, organization.id))) throw new ApiError('NOT_FOUND', 'This country has no withholding tax');
      const today = todayFor(organization, c.get('now')());
      const q = c.req.valid('query');
      const year = (q.from ?? today).slice(0, 4);
      const { from, to } = reportRange({ from: q.from ?? `${year}-01-01`, to: q.to ?? `${year}-12-31` }, today);
      const payments = await listAll((cursor) => store.payments.list(organization.id, { status: 'POSTED', receivedAfter: from, receivedBefore: to }, { limit: 200, cursor }));
      const rows = withholdingByClient(payments, { from, to });
      const ids = [...new Set(rows.flatMap((r) => (r.customerId ? [r.customerId] : [])))];
      const names = new Map((await Promise.all(ids.map((id) => store.customers.getById(organization.id, id)))).flatMap((c) => (c ? [[c.id, c.name] as const] : [])));
      return c.json(
        {
          from,
          to,
          rows: rows.map((r) => {
            const fmt = (minor: bigint) => formatMoney({ minor, currency: r.currency as Currency });
            return { customerId: r.customerId, customerName: r.customerId ? (names.get(r.customerId) ?? null) : null, currency: r.currency as Currency, withheld: fmt(r.withheldMinor), settled: fmt(r.settledMinor), payments: r.payments, items: r.items.map((p) => ({ paymentId: p.id, number: p.number, receivedOn: p.receivedOn, method: p.method, amount: fmt(p.amountMinor), withheld: fmt(p.withheldMinor ?? 0n) })) };
          }),
          totals: withholdingTotals(rows).map((t) => ({ currency: t.currency as Currency, withheld: formatMoney({ minor: t.withheldMinor, currency: t.currency as Currency }), settled: formatMoney({ minor: t.settledMinor, currency: t.currency as Currency }) })),
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/customers/{customerId}',
      tags: ['Summaries'],
      summary: 'One customer: buckets, unallocated and status per currency, with a summary per project',
      description: 'Each currency block totals only receivables and payments in that currency (ADR-004). A project row lists under its own currency and counts only its receivables in that currency; an Owed on the project in another currency counts in that currency\'s block, as an Owed with no project does, with no project row there (MUT-488). An Owed dated ahead opens no block until its day (MUT-392). A block\'s oldestOverdueDueDate and daysOverdue come from the same receivables as its `overdue` (MUT-482).',
      security: [{ apiKey: [] }, ...PERSON_OR_MALAFAT],
      middleware: [requireScope('summaries:read')] as const,
      request: { params: CustomerIdParamSchema },
      responses: { 200: { description: 'Summary', content: { 'application/json': { schema: CustomerSummarySchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const customerId = c.req.valid('param').customerId;
      const customer = await store.customers.getById(organization.id, customerId);
      if (!customer) throw new ApiError('NOT_FOUND', 'No such customer');
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      // MUT-2612: Malafat's key lists matters only; an Owed on a project still counts, as one with no matter does.
      const auth = c.get('auth');
      const mattersOnly = auth.kind === 'apiKey' && auth.apiKey.provider === 'MALAFAT';
      const projects = await listAll((cursor) => store.projects.list(organization.id, { customerId, kind: 'all', ...(mattersOnly ? { mattersOnly } : {}) }, { limit: 200, cursor }));
      const receivables = await listAll((cursor) => store.receivables.list(organization.id, { customerId }, { limit: 200, cursor }));
      const payments = await listAll((cursor) => store.payments.list(organization.id, { customerId, status: 'POSTED' }, { limit: 200, cursor }));
      const figures = new Map<string, ProjectView>();
      for (const p of projects) figures.set(p.id, await projectSummary(organization, p, receivables.filter((r) => r.projectId === p.id), today));
      // "Owed with a client, no matter" is MUT-65's default capture shape and belongs to no project, so it
      // would otherwise reach no bucket here while the organization summary counts it — the same client,
      // two different answers. Bucketed through the very helper that summary uses (ADR-033: one definition).
      // MUT-488: so is an Owed on a matter in another currency — the matter's row counts only its own currency
      // (projectSummary), so the Owed counts here, in its own currency's block (ADR-004).
      // MUT-392 review: as on the organization summary, such an Owed dated ahead opens no block until its day.
      // MUT-1456: a project with no fee currency lists under the profile's default currency, as its own summary does.
      const projectCurrency = new Map(projects.map((p) => [p.id, legacyCurrencyOf(p, organization)]));
      const outsideRows = receivables.filter((r) => (r.projectId === null || r.currency !== projectCurrency.get(r.projectId)) && countsOn(r, today));
      const currencies = [...new Set([...projectCurrency.values(), ...payments.map((p) => p.currency), ...outsideRows.map((r) => r.currency)])].sort();
      const blocks = currencies.map((currency) => {
        const fmt = (m: bigint) => formatMoney({ minor: m, currency: currency as Currency });
        const own = projects.filter((p) => projectCurrency.get(p.id) === currency);
        const b = addBuckets(
          own.reduce((acc, p) => addBuckets(acc, figures.get(p.id)!.figures.buckets), emptyBuckets()),
          bucketize(outsideRows.filter((r) => r.currency === currency), today),
        );
        const u = unallocatedOf(payments.filter((p) => p.currency === currency));
        // MUT-482: the block's buckets come from its matters' receivables in this currency plus outsideRows in it,
        // which together are every receivable of the customer in this currency, so the date reads them directly.
        const oldest = oldestOverdueDueDate(receivables.filter((r) => r.currency === currency), today);
        return { currency: currency as Currency, ...bucketsWire(b, fmt), ...overdueSinceWire(oldest, today), unallocated: fmt(u.amount), status: customerStatus(b), projects: own.map((p) => projectWire(p, currency, figures.get(p.id)!)) };
      });
      return c.json({ customerId, asOf: today, lastPaymentOn: lastPaymentOn(payments), currencies: blocks }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/projects/{projectId}',
      tags: ['Summaries'],
      summary: 'One project: its figures per currency, and (deprecated) agreed / monthly, posted, paid, credited, buckets, pending installments and status in one currency',
      description:
        'MUT-1456 (ADR-475): `byCurrency` holds one block per currency the project\'s entries use, never summed: income (billed Owed net of credits, plus the part of its Received no Owed holds; null where the currency has neither), expenses (approved), left (income − expenses; null with income) and owed (outstanding). ' +
        'The other fields are deprecated and stay as they were for Malafat and phone builds before projects: in the project\'s currency only (the profile\'s default currency for a project with none); an Owed on the project in another currency is left out there and counts in that currency\'s block of GET /v1/summaries/customers/{customerId} (MUT-488).',
      security: [{ apiKey: [] }, ...PERSON_OR_MALAFAT],
      middleware: [requireScope('summaries:read')] as const,
      request: { params: ProjectIdParamSchema },
      responses: { 200: { description: 'Summary', content: { 'application/json': { schema: ProjectSummaryResponseSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = c.get('auth');
      const now = c.get('now')();
      const today = todayFor(organization, now);
      const project = await store.projects.getById(organization.id, c.req.valid('param').projectId);
      if (!project) throw new ApiError('NOT_FOUND', 'No such project');
      const posting = lazyPostingOf(c, store);
      await postDueItems(posting.store, organization, today, now, posting.actor);
      const receivables = await listAll((cursor) => store.receivables.list(organization.id, { projectId: project.id }, { limit: 200, cursor }));
      const figures = await projectSummary(organization, project, receivables, today);
      const legacy = { ...projectWire(project, legacyCurrencyOf(project, organization), figures), asOf: today };
      // MUT-1456 (ADR-475): byCurrency counts expenses, which Malafat's key never reads (MUT-42), and only with PROJECTS_V2.
      if (!c.get('projectsV2') || c.get('auth').kind === 'apiKey') return c.json(legacy, 200);
      const [payments, expenses] = await Promise.all([
        listAll((cursor) => store.payments.list(organization.id, { projectId: project.id, status: 'POSTED' }, { limit: 200, cursor })),
        projectExpenses(store, organization.id, project.id),
      ]);
      const byCurrency = projectFiguresByCurrency({ receivables, payments, expenses, superseded: figures.superseded }, today).map(serializeProjectCurrencyFigures);
      return c.json({ ...legacy, byCurrency }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/activity',
      tags: ['Summaries'],
      summary: 'Received and spent per day or month over a range, per currency, with a 12-month history and days to get paid (portal Reports)',
      description:
        'MUT-175. Received = POSTED payments by receivedOn; spent = expenses by occurredOn. One block per currency — never summed across currencies. The read window runs from `from` (or the first of the 12 calendar months ending with `to`’s month, if earlier) through the last day of `to`’s month, so `history` holds whole months and `dataSince` comes from the same rows; the period figures and buckets cover `from`–`to` only. `daysToPaid` is over Owed entries paid in full, measured to their last payment read in the window; null below 3. MUT-1810 (since 1.405.0-mut1810): a supplier credit applied to an expense comes off spent on the credit note\'s date, under the expense\'s category; a month or category can read negative. MUT-2452: on your own You, received holds what you paid yourself (GET /v1/own-withdrawals), with no client; the verdict never does.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('summaries:read'), requireScope('expenses:read')] as const,
      request: { query: ActivitySummaryQuerySchema },
      responses: { 200: { description: 'Summary', content: { 'application/json': { schema: ActivitySummarySchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const q = c.req.valid('query');
      const today = todayFor(organization, c.get('now')());
      const { from, to } = reportRange(q, today);
      const bucket = q.bucket;
      const { payments, expenses, refunds, expenseCredits, earlierData } = await readActivityWindow(store, organization.id, from, to);
      const allocations = await store.payments.listAllocationsFor(organization.id, payments.map((p) => p.id));
      const receivables = await store.receivables.getByIds(organization.id, [...new Set(allocations.map((a) => a.receivableId))]);
      // MUT-2452 (ADR-750 d5): on a person's You, what they paid themselves came in. Here only, never in readActivityWindow:
      // the verdict and the monthly summary add profiles together, and the business's income already holds this money.
      const ownPay = c.get('ownWithdrawals') ? await paidToYouIn(store, organization, from, to) : { rows: [], earlier: false };
      const summary = summarizeActivity({ payments: [...payments, ...ownPay.rows], expenses, expenseCredits, allocations, receivables, refunds, from, to, bucket });
      // MUT-660: invoicing profiles only; every other profile's answer is unchanged.
      const split = await invoiceSplitOf(store, organization, payments, refunds, { from, to }, c.get('invoicingForAll'), c.get('malafatFirmIssuing'));
      const writtenOff = writtenOffIn(await store.receivables.listWrittenOff(organization.id), from, to);
      return c.json({ from, to, bucket, asOf: today, earlierData: earlierData || ownPay.earlier, ...summary, ...(writtenOff.length > 0 ? { writtenOff } : {}), ...(split ? { invoiceSplit: serializeInvoiceSplit(split) } : {}) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/summaries/verdict',
      tags: ['Summaries'],
      summary: 'What you kept across your profiles over a range: per profile, per currency and converted, with your usual and what you are owed (portal + phone Reports)',
      description:
        'MUT-447 (ADR-204). Names no profile (no X-Mutaba3a-Profile): it reads the profiles you own or co-own, plus operator firms where your membership is OWNER, never a firm you staff. A profile LOCKED by billing is left out and listed in `unavailable`. ' +
        'Per profile, as GET /v1/summaries/activity: received = POSTED payments by receivedOn, spent = expenses by occurredOn, history = the 12 months ending with to’s month. Due installments are posted first, so owed matches GET /v1/summaries/organization (each profile in its own timezone). ' +
        'Totals are per currency (never summed across currencies) plus one figure converted to `base` at today’s ECB rates; when rates are unavailable the converted figures that need them are null and the read still answers 200. ' +
        'from/to default to this month in the base profile’s timezone; usual is set only for a whole calendar month. A profile that fails to read is listed in `unavailable` and the rest answers.',
      security: SESSION_ONLY,
      request: { query: VerdictQuerySchema },
      responses: { 200: { description: 'Verdict', content: { 'application/json': { schema: VerdictSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const now = c.get('now')();
      // MUT-361 (ADR-181): a LOCKED profile answers only its records export, so the verdict leaves it out (the person-level gate set the map).
      const entitlements = c.get('personEntitlements');
      const locked = new Set([...(entitlements ?? [])].filter(([, e]) => e.state === 'LOCKED').map(([id]) => id));
      // MUT-2122: a hidden Personal is left out of the verdict (one predicate, profile-visibility.ts).
      const all = await visibleVerdictProfilesOf(store, c.get('identity').user);
      const held = all.filter((p) => !locked.has(p.organization.id));
      // Review: base and calendar come from a profile that is shown, unless every one is locked.
      const baseRef = baseProfileOf((held.length > 0 ? held : all).map((p) => ({ ...p, createdAt: p.organization.createdAt })));
      if (!baseRef) throw new ApiError('NOT_FOUND', 'No profiles to report on');
      const base = baseRef.organization.defaultCurrency as Currency;
      const asOf = todayFor(baseRef.organization, now);
      const { from, to } = reportRange(c.req.valid('query'), asOf);
      const unavailable: Array<{ profileId: string; name: string; code: VerdictUnavailableCode }> = all
        .filter((p) => locked.has(p.organization.id))
        .map((p) => ({ profileId: p.organization.id, name: p.organization.name, code: 'SUBSCRIPTION_LAPSED' }));
      // Rates read nothing from the profiles, so they load while the profiles do (review).
      const ratesRead = ratesFor(base, c.get('reportError'));
      // LOCKED profiles are dropped above, before any posting (eng review A1); posting is SYSTEM through the one door (D3/D7).
      const posting = lazyPostingOf(c, store);
      const read = await settledWithLimit(held, VERDICT_PROFILE_CONCURRENCY, async ({ organization, kind, shared }): Promise<VerdictProfileInput> => {
        // MUT-535 (D5): the monthly summary mail reads each profile through this same function.
        const figures = await readProfileFigures(store, organization, { from, to }, now, posting, c.get('invoicingForAll'), c.get('malafatFirmIssuing'));
        return {
          profileId: organization.id,
          name: organization.name,
          kind,
          shared,
          createdAt: organization.createdAt,
          defaultCurrency: organization.defaultCurrency as Currency,
          timezone: organization.timezone,
          earlierData: figures.earlierData,
          activity: figures.activity,
          owed: figures.owed,
        };
      });
      const profiles: VerdictProfileInput[] = [];
      read.forEach((result, i) => {
        if (result.status === 'fulfilled') return void profiles.push(result.value);
        const { organization } = held[i]!;
        const err: unknown = result.reason;
        // As the shell would for an unhandled error (ADR-091): our bugs and server errors are reported; the client sees INTERNAL either way.
        if (!(err instanceof ApiError) || err.status >= SENTRY_RULES.serverReportsStatusAtLeast) c.get('reportError')(err);
        unavailable.push({ profileId: organization.id, name: organization.name, code: 'INTERNAL' });
      });
      const { rates, meta } = await ratesRead;
      const verdict = composeVerdict({ from, to, base, rates, profiles, partial: unavailable.length > 0, heldKinds: all.map((p) => p.kind) });
      return c.json({ from, to, asOf, rates: meta, ...verdict, unavailable }, 200);
    },
  );

  /**
   * X3 (D4): rates when the cache has them; null — never a 503 or a 500 — when it doesn't, on a server with no rate
   * source, or when reading them fails unexpectedly (reported, review): the verdict's writes have already happened.
   */
  async function ratesFor(base: Currency, reportError: (err: unknown) => void): Promise<{ rates: FxRate[] | null; meta: { date: string; source: 'live' | 'stale' } | null }> {
    if (!fxRates) return { rates: null, meta: null };
    try {
      const reading = await fxRates.get();
      return { rates: crossRates(reading.snapshot, base), meta: { date: reading.snapshot.rateDate, source: reading.source } };
    } catch (err) {
      if (!(err instanceof ApiError && err.code === 'FX_RATES_UNAVAILABLE')) reportError(err);
      return { rates: null, meta: null };
    }
  }

  async function projectSummary(organization: Organization, project: ProjectRecord, receivables: ReceivableRecord[], today: string): Promise<ProjectView> {
    const proposals: FeeProposalRecord[] = await listAll((cursor) => store.feeProposals.list(organization.id, { projectId: project.id }, { limit: 200, cursor }));
    const agreements: AgreementRecord[] = await listAll((cursor) => store.agreements.list(organization.id, { projectId: project.id }, { limit: 200, cursor }));
    const installments: InstallmentRecord[] = [];
    let monthlyMinor: bigint | null = null;
    for (const a of agreements) {
      if ((a.type === 'FIXED' || a.type === 'CONTINGENCY') && a.status === 'ACTIVE') installments.push(...(await store.agreements.listInstallments(organization.id, a.id)));
      if (a.type === 'RECURRING' && a.status === 'ACTIVE') monthlyMinor = latestTerms(termsTimeline(a, await store.agreements.listVersions(organization.id, a.id))).grossMinor;
    }
    // MUT-488: a project's figures are formatted in its currency, so they count only its receivables in that currency;
    // an Owed on it in another currency counts in the customer summary's block for that currency instead.
    const legacyCurrency = legacyCurrencyOf(project, organization);
    const inCurrency = receivables.filter((r) => r.currency === legacyCurrency);
    // MUT-444: Owed rows a correction replaced carry no figure, in the per-currency blocks either (MUT-1456).
    const superseded = new Set(installments.filter((i) => i.voidedAt !== null && i.receivableId !== null).map((i) => i.receivableId!));
    return { figures: projectFigures({ agreements, installments, receivables: inCurrency, monthlyMinor, today }), proposal: currentProposal(proposals), superseded };
  }

  return app;
}

/** MUT-1456: a project's approved expenses, every page (the expenses list keeps its own cursor). */
async function projectExpenses(store: LedgerStore, organizationId: string, projectId: string): Promise<Array<Pick<ExpenseRecord, 'currency' | 'amountMinor'>>> {
  const rows: ExpenseRecord[] = [];
  let cursor: ExpenseCursor | null = null;
  do {
    const page: ExpensePage = await store.expenses.list(organizationId, { projectId, ...COUNTED }, { limit: 200, cursor });
    rows.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  // MUT-1810: supplier credits on the project's expenses come off its spend (the figures only sum amounts by currency).
  return withSpendCredits(rows, await spendCreditsBetween(store, organizationId, null, '9999-12-31'), { projectId });
}

/** A duration for a log line: milliseconds to the tenth. */
const ms = (value: number) => Math.round(value * 10) / 10;

function bucketsWire(b: Buckets, fmt: (m: bigint) => string) {
  return { outstanding: fmt(b.outstanding), overdue: fmt(b.overdue), dueToday: fmt(b.dueToday), notYetDue: fmt(b.notYetDue) };
}

/** MUT-482: since when a customer has been late, and for how many days on `today` (the summary's asOf). */
function overdueSinceWire(oldest: IsoDate | null, today: IsoDate) {
  return { oldestOverdueDueDate: oldest, daysOverdue: oldest === null ? null : daysBetween(oldest, today) };
}

/** A project's figures plus its current fee proposal (M7). */
interface ProjectView {
  figures: ProjectFigures;
  proposal: FeeProposalRecord | null;
  superseded: ReadonlySet<string>;
}

/** ADR-218's one-currency wire, in `currency` (the project's, or the profile's default for a project with none, MUT-1456). */
function projectWire(project: ProjectRecord, currency: string, view: ProjectView) {
  const f = view.figures;
  const fmt = (m: bigint) => formatMoney({ minor: m, currency: currency as Currency });
  return {
    projectId: project.id,
    currency: currency as Currency,
    kind: f.kind,
    agreed: f.agreedMinor === null ? null : fmt(f.agreedMinor),
    monthly: f.monthlyMinor === null ? null : fmt(f.monthlyMinor),
    posted: fmt(f.postedMinor),
    paid: fmt(f.paidMinor),
    credited: fmt(f.creditedMinor),
    ...bucketsWire(f.buckets, fmt),
    pending: { count: f.pending.count, amount: fmt(f.pending.amountMinor) },
    status: f.status,
    proposal: serializeFeeProposalSummary(view.proposal),
    contingency: f.contingency
      ? { agreementId: f.contingency.agreementId, commissionRateBasisPoints: f.contingency.commissionRateBasisPoints, upfrontTreatment: f.contingency.upfrontTreatment, outcome: f.contingency.outcome, awarded: f.contingency.awardedMinor === null ? null : fmt(f.contingency.awardedMinor) }
      : null,
  };
}

/**
 * MUT-175: a Reports date — a real calendar date (422 DATE_INVALID), no further back than the money-date floor plus
 * one year (a Year view may start before the floor day) and no further ahead than the money-date ceiling.
 */
function activityDate(value: string, today: string, field: 'from' | 'to'): string {
  const date = assertIsoDate(value, field);
  if (compareIsoDates(date, addDays(today, -DAYS_IN_PAST_LIMIT - DAYS_IN_YEAR)) < 0) throw validationError('DATE_INVALID', `${field} is too far in the past`, { field, bound: 'past' satisfies DateBound });
  if (compareIsoDates(date, addDays(today, DAYS_IN_FUTURE_LIMIT)) > 0) throw validationError('DATE_INVALID', `${field} is too far ahead`, { field, bound: 'future' satisfies DateBound });
  return date;
}

const DAYS_IN_YEAR = 366;

/** MUT-447 (review): how many of a person's profiles the verdict reads at once, so one request can't take the whole connection pool. */
const VERDICT_PROFILE_CONCURRENCY = 3;

/** Promise.allSettled over `items`, running at most `limit` of `run` at a time; results keep the input order. */
async function settledWithLimit<T, R>(items: readonly T[], limit: number, run: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < items.length; i = next++) {
      try {
        results[i] = { status: 'fulfilled', value: await run(items[i]!) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** MUT-175 (shared with MUT-447, eng review D5): a Reports range — real dates, from ≤ to, at most 13 calendar months; defaults to `today`'s month. */
function reportRange(q: { from?: string | undefined; to?: string | undefined }, today: IsoDate): { from: IsoDate; to: IsoDate } {
  // Review: the shape regex lets 2026-02-30 or 9999-12-31 through; refuse them before any date arithmetic
  const from = q.from ? activityDate(q.from, today, 'from') : `${monthOf(today)}-01`;
  const to = q.to ? activityDate(q.to, today, 'to') : endOfMonth(today);
  if (compareIsoDates(from, to) > 0) throw validationError('END_BEFORE_START', '`to` is before `from`', { field: 'to' });
  if (compareIsoDates(to, addDays(`${addMonths(monthOf(from), ACTIVITY_RANGE_MAX_MONTHS)}-01`, -1)) > 0) {
    throw validationError('RANGE_TOO_LONG', `A range covers at most the ${ACTIVITY_RANGE_MAX_MONTHS} calendar months starting with from's month`, { field: 'to', maxMonths: ACTIVITY_RANGE_MAX_MONTHS });
  }
  return { from, to };
}


