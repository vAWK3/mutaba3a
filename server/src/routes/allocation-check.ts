import { createRoute, type OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { assertClearance, taxAuthorityOff } from '../jurisdictions/offered.js';
import { checkAllocation, normalizeLookupNumber, type AllocationCheckResult, type ExpectedInvoice } from '../jurisdictions/il/tax-authority/invoice-check.js';
import type { TaxAuthorityDeps } from '../jurisdictions/il/tax-authority/service.js';
import type { TaxAuthorityPlan } from '../issuing/tax-authority-plan.js';
import type { ExpenseRecord, JsonObject, LedgerStore, Organization } from '../repositories/ports.js';
import { AllocationCheckExpenseRequestSchema, AllocationCheckRequestSchema, AllocationCheckSchema, ExpenseIdParamSchema } from '../schemas.js';
import { PERSON_OR_MALAFAT } from './security.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse } from './shared.js';

/**
 * MUT-574 (ADR-553): check an allocation number with the Tax Authority and answer the fill. Two doors over one check:
 * a draft (the standalone tool in More, the expense drawer before saving, To review) and a saved expense. The draft
 * writes nothing; the saved expense keeps the outcome (phase 2, ADR-629) and nothing else. Each
 * writes one audit line with the outcome and never the number. A profile that isn't connected
 * (none, expired, or suspended on a plan without the connection) sends nothing: 409 TAX_AUTHORITY_NOT_CONNECTED.
 */
export interface AllocationCheckRouteDeps {
  store: LedgerStore;
  taxAuthority: TaxAuthorityDeps | null;
  planOf: (organization: Organization, now: Date) => Promise<TaxAuthorityPlan>;
}

type Entry = 'more' | 'expense' | 'review';

const notConnected = () => new ApiError('CONFLICT', 'Connect this profile to the Tax Authority first', { reason: 'TAX_AUTHORITY_NOT_CONNECTED' });
const json = <T>(description: string, schema: T) => ({ description, content: { 'application/json': { schema } } });
const minor = (value: string | null | undefined) => (value === null || value === undefined ? null : BigInt(value));

function view(result: AllocationCheckResult, supplier: { name: string; id: string } | null) {
  const i = result.invoice;
  return {
    status: result.status,
    reason: result.reason,
    mismatches: result.mismatches,
    invoice: i
      ? {
          allocationNumber: i.allocationNumber,
          supplierTaxId: i.supplierTaxId,
          supplierName: supplier?.name ?? null,
          vendorId: supplier?.id ?? null,
          invoiceType: i.invoiceType,
          referenceNumber: i.referenceNumber,
          invoiceDate: i.invoiceDate,
          currency: i.currency,
          amountMinor: i.amountMinor === null ? null : String(i.amountMinor),
          netMinor: i.netMinor === null ? null : String(i.netMinor),
          vatMinor: i.vatMinor === null ? null : String(i.vatMinor),
        }
      : null,
  };
}

export function registerAllocationCheckRoutes(app: OpenAPIHono<AppEnv>, deps: AllocationCheckRouteDeps): void {
  const configured = (): TaxAuthorityDeps => {
    if (!deps.taxAuthority) throw taxAuthorityOff();
    return deps.taxAuthority;
  };

  /** The check itself, shared by both doors: plan, our own VAT number, the call, the supplier's name, the audit line. */
  async function run(c: Context<AppEnv>, raw: string, expected: ExpectedInvoice, entry: Entry, expenseId: string | null) {
    const ta = configured();
    const { organization, user } = sessionAuth(c);
    await assertClearance(deps.store, organization.id);
    const now = c.get('now')();
    const number = normalizeLookupNumber(raw);
    if (!number) throw new ApiError('VALIDATION_FAILED', 'An allocation number is 9 to 30 digits', { field: 'allocationNumber', reason: 'ALLOCATION_NUMBER_INVALID' });
    // MUT-736: a kept connection on a plan without it is suspended: it checks nothing, as if not connected.
    if (!(await deps.planOf(organization, now)).allowed) throw notConnected();
    const issuer = await deps.store.issuing.getIssuer(organization.id);
    const customerVatNumber = issuer && /^\d{1,9}$/.test(issuer.vatId) ? Number(issuer.vatId) : null;
    if (customerVatNumber === null) {
      // Not connected wins: with no connection nothing would be sent anyway.
      if (!(await deps.store.issuing.getTaxConnection(organization.id))) throw notConnected();
      throw new ApiError('VALIDATION_FAILED', 'Add the business details printed on documents first', { reason: 'ISSUER_DETAILS_REQUIRED' });
    }
    const result = await checkAllocation(ta, { organizationId: organization.id, customerVatNumber, allocationNumber: number, expected, now });
    if (result === 'not_connected') throw notConnected();
    const vendor = result.invoice?.supplierTaxId ? await deps.store.vendors.findByRegistration(organization.id, result.invoice.supplierTaxId) : null;
    const metadata: JsonObject = { status: result.status, entry, ...(result.reason ? { reason: result.reason } : {}), ...(result.mismatches.length ? { fields: result.mismatches.map((m) => m.field) } : {}) };
    await deps.store.audit.append({ organizationId: organization.id, actorType: 'USER', actorId: user.id, action: 'expense.allocation_checked', entityType: 'expense', entityId: expenseId ?? organization.id, metadata, requestId: c.get('requestId') });
    return view(result, vendor ? { name: vendor.canonicalName, id: vendor.id } : null);
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/allocation-numbers/check',
      tags: ['Expenses'],
      summary: 'Check an allocation number with the Tax Authority, and read the invoice it belongs to',
      description:
        'MUT-574: for a profile connected to the Tax Authority (MUT-571). Answers `checked`, `mismatch` (each field that differs from `expected`: issuer, amount, vat, date) or `couldnt_check` with its reason, and `invoice`: what the Tax Authority reported, to fill an expense with. Writes nothing. 409 TAX_AUTHORITY_NOT_CONNECTED (nothing is sent), 422 ALLOCATION_NUMBER_INVALID, 422 ISSUER_DETAILS_REQUIRED, 404 TAX_AUTHORITY_OFF where the server has no connection configured. Since 1.425.0-mut574.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { body: { required: true, content: { 'application/json': { schema: AllocationCheckRequestSchema } } } },
      responses: { 200: json('The check', AllocationCheckSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const body = c.req.valid('json');
      const e = body.expected ?? {};
      const expected: ExpectedInvoice = { supplierTaxId: e.supplierTaxId ?? null, occurredOn: e.occurredOn ?? null, currency: e.currency ?? null, amountMinor: minor(e.amountMinor), netMinor: minor(e.netMinor), vatMinor: minor(e.vatMinor) };
      return c.json(await run(c, body.allocationNumber, expected, body.entry ?? 'more', null), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/expenses/{expenseId}/allocation-check',
      tags: ['Expenses'],
      summary: 'Check a saved expense’s allocation number with the Tax Authority',
      description:
        'MUT-574: the same check as POST /v1/allocation-numbers/check, comparing the expense’s supplier VAT number (its vendor’s registration number), date, amount and VAT. Since 1.454.0-mut574 (ADR-629) the expense keeps the outcome as `allocationCheck` (status, reason, the fields that differ; never the number or an amount), without a version change; nothing else is written, and a mismatch never blocks approving. 422 ALLOCATION_NUMBER_MISSING when the expense has none. Since 1.425.0-mut574.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: ExpenseIdParamSchema, body: { required: false, content: { 'application/json': { schema: AllocationCheckExpenseRequestSchema } } } },
      responses: { 200: json('The check', AllocationCheckSchema), ...conflictResponse, ...validationResponse, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      configured();
      const { organization } = sessionAuth(c);
      await assertClearance(deps.store, organization.id);
      const expense = await deps.store.expenses.getById(organization.id, c.req.valid('param').expenseId);
      if (!expense) throw new ApiError('NOT_FOUND', 'No such expense');
      if (!expense.allocationNumber) throw new ApiError('VALIDATION_FAILED', 'This expense has no allocation number', { field: 'allocationNumber', reason: 'ALLOCATION_NUMBER_MISSING' });
      const body = (await c.req.json().catch(() => ({}))) as { entry?: unknown };
      const entry = AllocationCheckExpenseRequestSchema.shape.entry.safeParse(body.entry).data ?? 'expense';
      const answer = await run(c, expense.allocationNumber, await expectedOf(deps.store, expense), entry, expense.id);
      // MUT-574 phase 2 (ADR-629): the expense keeps the outcome, so lists and the accountant see a problem line.
      await deps.store.expenses.recordAllocationCheck(organization.id, expense.id, { status: answer.status, reason: answer.reason, fields: answer.mismatches.map((m) => m.field), at: c.get('now')() });
      return c.json(answer, 200);
    },
  );
}

/** What a saved expense says about its invoice: its vendor's number, date, currency and amounts. */
async function expectedOf(store: LedgerStore, expense: ExpenseRecord): Promise<ExpectedInvoice> {
  const vendor = expense.vendorId ? await store.vendors.getById(expense.organizationId, expense.vendorId) : null;
  return { supplierTaxId: vendor?.registrationNo ?? null, occurredOn: expense.occurredOn, currency: expense.currency, amountMinor: expense.amountMinor, netMinor: expense.netMinor, vatMinor: expense.vatMinor };
}

