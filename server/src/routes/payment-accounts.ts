import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { idempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import { checkedBankCode, checkedLabel, checkedTail } from '../payment-accounts/rules.js';
import { UniqueViolation } from '../repositories/memory.js';
import type { JsonObject, LedgerStore, PaymentAccountRecord, UpdatePaymentAccountPatch } from '../repositories/ports.js';
import {
  CreatePaymentAccountRequestSchema,
  IfMatchHeaderSchema,
  ListPaymentAccountsQuerySchema,
  PaymentAccountIdParamSchema,
  PaymentAccountListSchema,
  PaymentAccountSchema,
  UpdatePaymentAccountRequestSchema,
  VendorIdPathSchema,
  VendorLastPaymentSchema,
} from '../schemas.js';
import { paymentAccountSummaryOf, serializePaymentAccount } from '../serializers.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';
import { PERSON_OR_MALAFAT } from './security.js';

const noContentResponse = { 204: { description: 'Archived' } } as const;
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const accountJson = { content: { 'application/json': { schema: PaymentAccountSchema } } };
const WHO = 'Owners and bookkeepers add, change and remove accounts; accountants and firm submitters read them (403 ROLE_NOT_PERMITTED or READ_ONLY_PROFILE on a write).';

/**
 * MUT-1472 (epic MUT-1402, ADR-482): /v1/payment-accounts, a profile's cards and bank accounts, known only by their last
 * 4 digits. Domain `expenses`. Tails and labels never reach a log, an audit event, Sentry or PostHog: audits carry the
 * kind and the fields that changed, never their values.
 */
export function paymentAccountRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  function audit(c: Context<AppEnv>, action: string, account: PaymentAccountRecord, metadata: JsonObject = {}) {
    const auth = sessionAuth(c);
    return store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action, entityType: 'payment_account', entityId: account.id, metadata: { kind: account.kind, version: account.version, ...metadata }, requestId: c.get('requestId') });
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/payment-accounts',
      tags: ['Expenses'],
      summary: 'The profile’s cards and bank accounts',
      description: `Cards first, then bank accounts, each in the order they were added. Archived ones only with includeArchived=true. ${WHO} Since 1.337.0-mut1472.`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { query: ListPaymentAccountsQuerySchema },
      responses: { 200: { description: 'Accounts', content: { 'application/json': { schema: PaymentAccountListSchema } } }, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const query = c.req.valid('query');
      const items = await store.paymentAccounts.list(organization.id, { includeArchived: query.includeArchived === 'true' });
      return c.json({ items: items.filter((a) => !query.kind || a.kind === query.kind).map(serializePaymentAccount) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/payment-accounts/{paymentAccountId}',
      tags: ['Expenses'],
      summary: 'One card or bank account (archived ones too)',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: PaymentAccountIdParamSchema },
      responses: { 200: { description: 'The account', ...accountJson }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const account = await store.paymentAccounts.getById(organization.id, c.req.valid('param').paymentAccountId);
      if (!account) throw new ApiError('NOT_FOUND', 'No such card or bank account');
      return c.json(serializePaymentAccount(account), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/payment-accounts',
      tags: ['Expenses'],
      summary: 'Add a card or bank account',
      description: `Only the last 4 digits are kept. 409 CONFLICT reason DUPLICATE_ACCOUNT when a live account of the kind has the same bank code and last 4 digits. The kind’s first account becomes its default unless isDefault is false. ${WHO}`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), idempotent(store, 'payment-accounts.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreatePaymentAccountRequestSchema) },
      responses: { 201: { description: 'Added', ...accountJson }, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization, user } = sessionAuth(c);
      const body = c.req.valid('json');
      const tail = checkedTail(body.tail);
      const label = checkedLabel(body.label);
      const bankCode = checkedBankCode(body.kind, body.bankCode);
      const isDefault = body.isDefault ?? (await store.paymentAccounts.defaultFor(organization.id, body.kind)) === null;
      const account = await duplicateAccount(() =>
        store.paymentAccounts.create({ organizationId: organization.id, kind: body.kind, tail, label, bankCode, currency: body.currency ?? null, isDefault, createdByUserId: user.id }, c.get('now')()),
      );
      await audit(c, 'payment_account.created', account, { isDefault: account.isDefault });
      return c.json(serializePaymentAccount(account), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/payment-accounts/{paymentAccountId}',
      tags: ['Expenses'],
      summary: 'Rename, make default, archive or restore a card or bank account (optimistic, If-Match)',
      description: `Kind and last 4 digits never change. ${WHO}`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write'), ifMatch()] as const,
      request: { params: PaymentAccountIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdatePaymentAccountRequestSchema) },
      responses: { 200: { description: 'Changed', ...accountJson }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const id = c.req.valid('param').paymentAccountId;
      const body = c.req.valid('json');
      const existing = await store.paymentAccounts.getById(organization.id, id);
      if (!existing) throw new ApiError('NOT_FOUND', 'No such card or bank account');
      const patch: UpdatePaymentAccountPatch = {};
      if (body.label !== undefined) patch.label = checkedLabel(body.label);
      if (body.bankCode !== undefined) patch.bankCode = checkedBankCode(existing.kind, body.bankCode);
      if (body.currency !== undefined) patch.currency = body.currency;
      if (body.isDefault !== undefined) patch.isDefault = body.isDefault;
      if (body.archived !== undefined) patch.archived = body.archived;
      if (patch.isDefault === true && (patch.archived ?? existing.archivedAt !== null)) {
        throw new ApiError('VALIDATION_FAILED', 'An archived account cannot be the default', { reason: 'ACCOUNT_ARCHIVED', field: 'isDefault' });
      }
      const result = await duplicateAccount(() => store.paymentAccounts.update(organization.id, id, c.get('expectedVersion'), patch, c.get('now')()));
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such card or bank account');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      await audit(c, 'payment_account.updated', result.record, { fields: Object.keys(patch) });
      return c.json(serializePaymentAccount(result.record), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/payment-accounts/{paymentAccountId}',
      tags: ['Expenses'],
      summary: 'Remove a card or bank account (archives it)',
      description: `It leaves the picker and stops being the default; expenses, payments and statements that name it keep reading it. 204 again for one already archived. ${WHO}`,
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:write')] as const,
      request: { params: PaymentAccountIdParamSchema },
      responses: { ...noContentResponse, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const id = c.req.valid('param').paymentAccountId;
      // One retry: another write may move the version between the read and the archive.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const existing = await store.paymentAccounts.getById(organization.id, id);
        if (!existing) throw new ApiError('NOT_FOUND', 'No such card or bank account');
        if (existing.archivedAt !== null) return c.body(null, 204);
        const result = await store.paymentAccounts.update(organization.id, id, existing.version, { archived: true }, c.get('now')());
        if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'No such card or bank account');
        if (result.kind === 'updated') {
          await audit(c, 'payment_account.archived', result.record);
          return c.body(null, 204);
        }
      }
      throw new ApiError('CONFLICT', 'The account changed while it was being removed; try again', { reason: 'VERSION_MISMATCH' });
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/vendors/{vendorId}/last-payment',
      tags: ['Expenses'],
      summary: 'How this vendor was paid last (“As last time”)',
      description: 'The newest expense of this vendor with a payment answer (a bill payment posts one), by date then entry. A firm submitter reads their own expenses only. Since 1.337.0-mut1472.',
      security: PERSON_OR_MALAFAT,
      middleware: [requireScope('expenses:read')] as const,
      request: { params: VendorIdPathSchema },
      responses: { 200: { description: 'The last answer, or nulls', content: { 'application/json': { schema: VendorLastPaymentSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { organization } = sessionAuth(c);
      const vendorId = c.req.valid('param').vendorId;
      if (!(await store.vendors.getById(organization.id, vendorId))) throw new ApiError('NOT_FOUND', 'No such vendor');
      const last = await store.expenses.lastPaymentForVendor(organization.id, vendorId);
      const account = last?.paymentAccountId ? await store.paymentAccounts.getById(organization.id, last.paymentAccountId) : null;
      const live = account && account.archivedAt === null ? account : null;
      return c.json({ paidWith: last?.paidWith ?? null, paymentAccountId: live?.id ?? null, paymentAccount: live ? paymentAccountSummaryOf(live) : null }, 200);
    },
  );

  return app;
}

async function duplicateAccount<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (err instanceof UniqueViolation) throw new ApiError('CONFLICT', 'This profile already has that card or bank account', { reason: 'DUPLICATE_ACCOUNT' });
    throw err;
  }
}
