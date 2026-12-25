import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { requireScope, sessionAuth, type AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { grantedOnProfile } from '../feature-grants.js';
import { ifMatch } from '../if-match.js';
import { payFactsOf, publicPayMethodOf, resolvePayMethods, type PayFacts } from '../pay-methods/resolve.js';
import { CHEQUE_PAYEE_MAX, checkedLine, checkedPayLink, OFFICE_HOURS_MAX, PAY_LINK_ALLOWED, PAY_LINK_MAX } from '../pay-methods/rules.js';
import { PayMethodPublicSchema } from '../pay-methods/schemas.js';
import { isOwner, readsFullBankDetails } from '../payment-accounts/transfer.js';
import { isBusinessProfile } from '../personal-profile.js';
import { PAY_METHOD_KINDS, type LedgerStore, type PayMethodInput, type PayMethodRecord, type PayMethodSet } from '../repositories/ports.js';
import { CustomerIdParamSchema, IfMatchHeaderSchema } from '../schemas.js';
import { conflictResponse, errorResponses, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * MUT-2274 (epic MUT-2005): a business's ways to pay (bank transfer, its own payment link, phone, office, cheque, cash),
 * as one ordered set per profile, and a customer's own choice among them. What a customer sees is resolved per send
 * (pay-methods/resolve.ts) and shown on the statement link's page. HOW_TO_PAY, or the owner's `how_to_pay` grant;
 * otherwise 404. Business profiles only. Bank fields never reach a log, an audit row or an event.
 */

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const KindSchema = z.enum(PAY_METHOD_KINDS).openapi('PayMethodKind');

const WHO =
  'Owners and co-owners write; bookkeepers, accountants and staff read (403 ROLE_NOT_PERMITTED on a write). Owners, co-owners and bookkeepers read the full bank details; others read the account number and IBAN as their last 4. 404 while HOW_TO_PAY is off and the owner holds no `how_to_pay` grant; 404 NOT_A_BUSINESS_PROFILE on a personal profile.';

const PayMethodSchema = z
  .object({
    id: z.string().uuid(),
    kind: KindSchema,
    onByDefault: z.boolean().openapi({ description: 'Offered to every customer unless their own choice or the send says otherwise.' }),
    paymentAccountId: z.string().uuid().nullable().openapi({ description: 'BANK_TRANSFER: the printed account the owner turned on.' }),
    url: z.string().nullable().openapi({ description: 'PAY_LINK: the business’s own https payment page.' }),
    chequePayee: z.string().nullable().openapi({ description: 'CHEQUE: null prints the legal name.' }),
    officeHours: z.string().nullable(),
    bankSharedAt: z.string().datetime().nullable().openapi({ description: 'BANK_TRANSFER: when the owner turned this account on for customers.' }),
    complete: z.boolean().openapi({ description: 'False when something it shows is missing now (no phone or address in Business details, or the account printed on invoices changed): customers don’t see it until it is.' }),
    shows: PayMethodPublicSchema.nullable().openapi({ description: 'What a customer sees (masked for readers without the full bank details); null while incomplete.' }),
  })
  .openapi('PayMethod');

const PayMethodListSchema = z
  .object({
    version: z.number().int().openapi({ description: 'Send it back as If-Match with the next PUT.' }),
    printedAccount: z
      .object({ id: z.string().uuid(), tail: z.string(), bankCode: z.string().nullable(), bankName: z.string().nullable() })
      .nullable()
      .openapi({ description: 'The bank account printed on invoices, the one BANK_TRANSFER shows; null when there is none.' }),
    methods: z.array(PayMethodSchema),
  })
  .openapi('PayMethodList');

const PayMethodInputSchema = z
  .object({
    kind: KindSchema,
    onByDefault: z.boolean(),
    paymentAccountId: z.string().uuid().nullable().optional().openapi({ description: 'BANK_TRANSFER only, required: the printed account shown to the owner (`printedAccount.id`). Sending it turns that account on for customers.' }),
    url: z.string().max(PAY_LINK_MAX * 2).nullable().optional().openapi({ description: `PAY_LINK only, required: https, at most ${PAY_LINK_MAX} characters.` }),
    chequePayee: z.string().max(CHEQUE_PAYEE_MAX * 2).nullable().optional(),
    officeHours: z.string().max(OFFICE_HOURS_MAX * 2).nullable().optional(),
  })
  .openapi('PayMethodInput');

const PutPayMethodsSchema = z.object({ methods: z.array(PayMethodInputSchema).max(PAY_METHOD_KINDS.length) }).openapi('PutPayMethodsRequest');

const CustomerPayMethodsSchema = z
  .object({
    custom: z.boolean().openapi({ description: 'True when the customer has their own choice; false = they follow the business.' }),
    payMethodIds: z.array(z.string().uuid()).openapi({ description: 'The ways chosen for this customer (their own, else the business’s on-by-default ones), live ones only.' }),
    shows: z.array(PayMethodPublicSchema).openapi({ description: 'What a send to this customer shows now, in order (bank details and the payment link for 60 days after the send).' }),
  })
  .openapi('CustomerPayMethods');

const PutCustomerPayMethodsSchema = z.object({ payMethodIds: z.array(z.string().uuid()).max(PAY_METHOD_KINDS.length) }).openapi('PutCustomerPayMethodsRequest');

export const PAY_METHODS_ACTION = 'payMethods.write';

const refused = (reason: string, field: string, message: string) => new ApiError('VALIDATION_FAILED', message, { reason, field });

export function payMethodRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /** The flag (env or the owner's grant), then the profile: business only. */
  async function gate(c: Context<AppEnv>) {
    const auth = sessionAuth(c);
    if (!(await grantedOnProfile(store, auth.organization, c.get('howToPay'), 'how_to_pay'))) throw new ApiError('NOT_FOUND', 'Not found');
    if (!isBusinessProfile(auth.organization)) throw new ApiError('NOT_FOUND', 'Ways to pay are for business profiles', { reason: 'NOT_A_BUSINESS_PROFILE' });
    return auth;
  }

  /**
   * Owners and co-owners (T9, the same people who write the printed account, ADR-488); everyone else is refused.
   * MUT-2605: a client's choice is MTB3A's, not Malafat's client record, so it asks `issuing:write` like the business's
   * ways and a Malafat firm's partners write it too.
   */
  function assertWriter(auth: ReturnType<typeof sessionAuth>) {
    if (isOwner(auth)) return;
    throw new ApiError('ROLE_NOT_PERMITTED', 'Only the profile’s owners choose how customers pay', { action: PAY_METHODS_ACTION, role: auth.firmRole ?? auth.membershipRole ?? 'ACCOUNTANT' });
  }

  /** Full bank details for owners, co-owners and bookkeepers; the last 4 for everyone else (accountants, submitters). */
  const masked = (auth: ReturnType<typeof sessionAuth>) => !readsFullBankDetails(auth);

  function serializeMethod(m: PayMethodRecord, facts: PayFacts, mask: boolean) {
    const shows = publicPayMethodOf(m, facts, mask);
    return { id: m.id, kind: m.kind, onByDefault: m.onByDefault, paymentAccountId: m.paymentAccountId, url: m.url, chequePayee: m.chequePayee, officeHours: m.officeHours, bankSharedAt: m.bankSharedConfirmedAt?.toISOString() ?? null, complete: shows !== null, shows };
  }

  function serializeSet(set: PayMethodSet, facts: PayFacts, mask: boolean) {
    const a = facts.printedAccount;
    return { version: set.version, printedAccount: a ? { id: a.id, tail: a.tail, bankCode: a.bankCode, bankName: a.bankName } : null, methods: set.methods.map((m) => serializeMethod(m, facts, mask)) };
  }

  /** The checked rows of a PUT, in order. */
  function checkedInputs(body: z.infer<typeof PutPayMethodsSchema>, current: PayMethodSet, facts: PayFacts): PayMethodInput[] {
    const seen = new Set<string>();
    return body.methods.map((m, i) => {
      if (seen.has(m.kind)) throw refused('DUPLICATE_KIND', `methods[${i}].kind`, 'Each way to pay appears once');
      seen.add(m.kind);
      if (m.url != null && m.kind !== 'PAY_LINK') throw refused('FIELD_NOT_ALLOWED', `methods[${i}].url`, 'Only a payment link has an address');
      if (m.chequePayee != null && m.kind !== 'CHEQUE') throw refused('FIELD_NOT_ALLOWED', `methods[${i}].chequePayee`, 'Only a cheque has a payee');
      if (m.officeHours != null && m.kind !== 'OFFICE') throw refused('FIELD_NOT_ALLOWED', `methods[${i}].officeHours`, 'Only the office has hours');
      if (m.paymentAccountId != null && m.kind !== 'BANK_TRANSFER') throw refused('FIELD_NOT_ALLOWED', `methods[${i}].paymentAccountId`, 'Only a bank transfer names an account');
      if (m.kind === 'PAY_LINK' && !PAY_LINK_ALLOWED) throw refused('PAY_LINK_INVALID', `methods[${i}].url`, 'Payment links are not available yet');
      return {
        kind: m.kind,
        onByDefault: m.onByDefault,
        paymentAccountId: m.kind === 'BANK_TRANSFER' ? checkedBankAccount(m.paymentAccountId ?? null, current, facts) : null,
        url: m.kind === 'PAY_LINK' ? checkedPayLink(m.url) : null,
        chequePayee: m.kind === 'CHEQUE' ? checkedLine(m.chequePayee, `methods[${i}].chequePayee`, CHEQUE_PAYEE_MAX) : null,
        officeHours: m.kind === 'OFFICE' ? checkedLine(m.officeHours, `methods[${i}].officeHours`, OFFICE_HOURS_MAX) : null,
      };
    });
  }

  /**
   * BANK_TRANSFER names the account the owner saw: the printed one turns it on (Basel, 2026-12-18: the owner's switch is
   * the consent); the one it already named keeps it as it was (an autosave of other ways). Anything else is a stale preview.
   */
  function checkedBankAccount(id: string | null, current: PayMethodSet, facts: PayFacts): string {
    if (!facts.printedAccount) throw new ApiError('CONFLICT', 'Add the bank account printed on invoices first', { reason: 'NO_PRINTED_ACCOUNT' });
    const kept = current.methods.find((m) => m.kind === 'BANK_TRANSFER')?.paymentAccountId ?? null;
    if (id === null) throw refused('REQUIRED', 'paymentAccountId', 'Name the bank account you turn on');
    if (id !== facts.printedAccount.id && id !== kept) throw new ApiError('CONFLICT', 'The account printed on invoices changed; turn it on again', { reason: 'BANK_SHARE_NOT_CONFIRMED' });
    return id;
  }

  async function customerOf(organizationId: string, customerId: string) {
    const customer = await store.customers.getById(organizationId, customerId);
    if (!customer || customer.status !== 'ACTIVE') throw new ApiError('NOT_FOUND', 'No such customer');
    return customer;
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/pay-methods',
      tags: ['Ways to pay'],
      summary: 'The business’s ways to pay, in order (MUT-2274)',
      description: `Live ways only, each with what a customer sees. ${WHO}`,
      security: SESSION_ONLY,
      middleware: [requireScope('issuing:read')] as const,
      responses: { 200: { description: 'The ways to pay', content: { 'application/json': { schema: PayMethodListSchema } } }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = await gate(c);
      const [set, facts] = await Promise.all([store.payMethods.get(auth.organization.id), payFactsOf(store, auth.organization)]);
      return c.json(serializeSet(set, facts, masked(auth)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/pay-methods',
      tags: ['Ways to pay'],
      summary: 'Replace the business’s ways to pay (MUT-2274, If-Match)',
      description: `The whole ordered set (Undo = PUT of the previous one). A way left out is turned off on every link at once; one added reaches a customer with the next send. BANK_TRANSFER shows the account printed on invoices: naming it (\`paymentAccountId\` = \`printedAccount.id\`) turns it on for customers; 409 NO_PRINTED_ACCOUNT without one, 409 BANK_SHARE_NOT_CONFIRMED when the printed account changed since it was read. PAY_LINK: 422 PAY_LINK_INVALID unless https, no user name or password, at most ${PAY_LINK_MAX} characters. 422 DUPLICATE_KIND, FIELD_NOT_ALLOWED. 409 VERSION_MISMATCH when the set moved. ${WHO}`,
      security: SESSION_ONLY,
      middleware: [requireScope('issuing:write'), ifMatch()] as const,
      request: { headers: IfMatchHeaderSchema, body: jsonBody(PutPayMethodsSchema) },
      responses: { 200: { description: 'The ways to pay now', content: { 'application/json': { schema: PayMethodListSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = await gate(c);
      assertWriter(auth);
      const [current, facts] = await Promise.all([store.payMethods.get(auth.organization.id), payFactsOf(store, auth.organization)]);
      const inputs = checkedInputs(c.req.valid('json'), current, facts);
      const now = c.get('now')();
      const result = await store.payMethods.replace({ organizationId: auth.organization.id, methods: inputs, expectedVersion: c.get('expectedVersion'), userId: auth.user.id, at: now });
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Not found');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      const set = result.record;
      const audit = (action: string, metadata: Record<string, string | number | boolean | string[]>) =>
        store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action, entityType: 'pay_methods', entityId: auth.organization.id, metadata, requestId: c.get('requestId') });
      // Kinds and the version only, never a value (no account, link, payee or hours).
      await audit('pay_method.changed', { version: set.version, kinds: set.methods.map((m) => m.kind), onByDefault: set.methods.filter((m) => m.onByDefault).map((m) => m.kind) });
      const bankBefore = current.methods.find((m) => m.kind === 'BANK_TRANSFER')?.bankSharedConfirmedAt?.getTime() ?? null;
      const bankAfter = set.methods.find((m) => m.kind === 'BANK_TRANSFER')?.bankSharedConfirmedAt?.getTime() ?? null;
      if (bankAfter !== null && bankAfter !== bankBefore) await audit('pay_method.bank_share_confirmed', { version: set.version });
      return c.json(serializeSet(set, facts, masked(auth)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/customers/{customerId}/pay-methods',
      tags: ['Ways to pay'],
      summary: 'The ways to pay chosen for one customer (MUT-2274)',
      description: `Their own choice, or the business’s on-by-default ways, and what a send shows them now. ${WHO}`,
      security: SESSION_ONLY,
      middleware: [requireScope('customers:read')] as const,
      request: { params: CustomerIdParamSchema },
      responses: { 200: { description: 'The customer’s ways to pay', content: { 'application/json': { schema: CustomerPayMethodsSchema } } }, ...notFoundResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = await gate(c);
      const customer = await customerOf(auth.organization.id, c.req.valid('param').customerId);
      return c.json(await customerView(auth, customer.id), 200);
    },
  );

  async function customerView(auth: ReturnType<typeof sessionAuth>, customerId: string) {
    const [set, facts, own] = await Promise.all([store.payMethods.get(auth.organization.id), payFactsOf(store, auth.organization), store.customerPayMethods.get(auth.organization.id, customerId)]);
    const liveIds = new Set(set.methods.map((m) => m.id));
    const chosen = own ? own.payMethodIds.filter((id) => liveIds.has(id)) : set.methods.filter((m) => m.onByDefault).map((m) => m.id);
    const resolved = new Set(resolvePayMethods({ customer: own?.payMethodIds ?? null, methods: set.methods, facts }));
    const mask = masked(auth);
    const shows = set.methods.filter((m) => resolved.has(m.id)).flatMap((m) => publicPayMethodOf(m, facts, mask) ?? []);
    return { custom: own !== null, payMethodIds: chosen, shows };
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/customers/{customerId}/pay-methods',
      tags: ['Ways to pay'],
      summary: 'Choose the ways to pay for one customer (MUT-2274)',
      description: `Ids of the business’s live ways (422 UNKNOWN_PAY_METHOD otherwise); an empty list shows this customer none. 409 BANK_SHARE_NOT_CONFIRMED when the bank transfer’s account is no longer the one printed on invoices. ${WHO}`,
      security: SESSION_ONLY,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: CustomerIdParamSchema, body: jsonBody(PutCustomerPayMethodsSchema) },
      responses: { 200: { description: 'The customer’s ways to pay', content: { 'application/json': { schema: CustomerPayMethodsSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = await gate(c);
      assertWriter(auth);
      const customer = await customerOf(auth.organization.id, c.req.valid('param').customerId);
      const ids = [...new Set(c.req.valid('json').payMethodIds)];
      const [set, facts] = await Promise.all([store.payMethods.get(auth.organization.id), payFactsOf(store, auth.organization)]);
      const byId = new Map(set.methods.map((m) => [m.id, m]));
      for (const [i, id] of ids.entries()) {
        const method = byId.get(id);
        if (!method) throw refused('UNKNOWN_PAY_METHOD', `payMethodIds[${i}]`, 'That way to pay is not on');
        if (method.kind === 'BANK_TRANSFER' && publicPayMethodOf(method, facts) === null) throw new ApiError('CONFLICT', 'Turn the bank transfer on again first', { reason: 'BANK_SHARE_NOT_CONFIRMED' });
      }
      const saved = await store.customerPayMethods.set({ organizationId: auth.organization.id, customerId: customer.id, payMethodIds: ids, userId: auth.user.id, at: c.get('now')() });
      if (!saved) throw new ApiError('NOT_FOUND', 'No such customer');
      await store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action: 'customer.pay_methods_changed', entityType: 'customer', entityId: customer.id, metadata: { count: ids.length, custom: true }, requestId: c.get('requestId') });
      return c.json(await customerView(auth, customer.id), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/customers/{customerId}/pay-methods',
      tags: ['Ways to pay'],
      summary: 'The customer follows the business’s ways to pay again (MUT-2274)',
      description: `Clears the customer’s own choice; 204 either way. ${WHO}`,
      security: SESSION_ONLY,
      middleware: [requireScope('issuing:write')] as const,
      request: { params: CustomerIdParamSchema },
      responses: { 204: { description: 'Cleared' }, ...notFoundResponse, ...errorResponses },
    }),
    async (c) => {
      const auth = await gate(c);
      assertWriter(auth);
      const customer = await customerOf(auth.organization.id, c.req.valid('param').customerId);
      if (await store.customerPayMethods.clear(auth.organization.id, customer.id)) {
        await store.audit.append({ organizationId: auth.organization.id, actorType: 'USER', actorId: auth.user.id, action: 'customer.pay_methods_changed', entityType: 'customer', entityId: customer.id, metadata: { custom: false }, requestId: c.get('requestId') });
      }
      return c.body(null, 204);
    },
  );

  return app;
}
