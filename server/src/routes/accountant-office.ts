import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { gateBusinessWrite } from '../auth/billing-gate.js';
import type { AppEnv } from '../auth/middleware.js';
import { isValidTimezone } from '../dates.js';
import { ApiError } from '../errors.js';
import { deskScopeOf, officeClientGrant } from '../accountants/office.js';
import { autoLinkOffice, type ClientLinker } from '../client-records/customer-link.js';
import { deskKey } from '../client-records/records.js';
import type { AuditEventInput, LedgerStore, UserRecord } from '../repositories/ports.js';
import { BusinessTypeSchema, CurrencySchema, ErrorEnvelopeSchema, IncomeTaxTrackSchema } from '../schemas.js';
import { answerAtSetup, planSetupAnswer } from '../tax-identity/service.js';
import { ownedProfileCap } from './profiles.js';

/**
 * MUT-1548 (epic MUT-1368, ADR-512 d3, design §14.1–14.2): an accountant sets up their office. Session only, no
 * X-Mutaba3a-Profile. Either names one of their owned Business profiles, or names a new one (created here, with its
 * tax identity, and shown in the chip like any profile). Members are managed with the profile's own member routes.
 *
 *   PUT /v1/accountant-office    { profileId } | { name, defaultCurrency, timezone, taxIdentity? } → { office }
 *   PUT /v1/clients/{profileId}/manager                 MUT-1549: a partner names the client's manager (or null)
 *   POST /v1/clients/manager-reassign                   MUT-1549: one member's clients move to another, in one write
 *   PUT /v1/accountant-office/members/{userId}/scope    MUT-1549: a partner opens every client to a staff member; MUT-2574: and clients' payroll
 *   PUT /v1/clients/{profileId}/customer-link           MUT-1726: the office links the client to a customer on its books (or unlinks)
 *
 * ACCOUNTANT_OFFICE off: 404 before authentication (the dark-launch gate, app.ts).
 */
export const ACCOUNTANT_OFFICE_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'PUT /v1/accountant-office',
  // MUT-1549: account managers and a staff member's "all clients"; MUT-2574: and their clients' payroll.
  'PUT /v1/clients/:profileId/manager',
  'POST /v1/clients/manager-reassign',
  'PUT /v1/accountant-office/members/:userId/scope',
  // MUT-1726: the client's customer on the office's books.
  'PUT /v1/clients/:profileId/customer-link',
]);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1548 (ADR-512). Additive since 1.386.0-mut1548.';
const SINCE_1549 = ' MUT-1549 (ADR-512 d4). Additive since 1.387.0-mut1549.';
const SINCE_2574 = ' MUT-2574 (ADR-395 d2). Additive since 1.617.0-mut2574.';
const SINCE_1726 = ' MUT-1726 (ADR-512, design §17.1). Additive since 1.389.0-mut1726.';

const PickOfficeSchema = z.object({ profileId: z.string().uuid() }).strict();
const NewOfficeSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    defaultCurrency: CurrencySchema,
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }),
    taxIdentity: z.object({ businessType: BusinessTypeSchema, incomeTaxTrack: IncomeTaxTrackSchema.optional() }).strict().optional(),
  })
  .strict();
export const SetUpOfficeRequestSchema = z.union([PickOfficeSchema, NewOfficeSchema]).openapi('SetUpOfficeRequest');
export const OfficeViewSchema = z
  .object({ office: z.object({ profileId: z.string().uuid(), role: z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']) }) })
  .openapi('AccountantOfficeView');

type NewOffice = z.infer<typeof NewOfficeSchema>;

export const SetClientManagerRequestSchema = z.object({ managerUserId: z.string().uuid().nullable() }).strict().openapi('SetClientManagerRequest');
export const ClientManagerSchema = z.object({ profileId: z.string().uuid(), managerUserId: z.string().uuid().nullable() }).openapi('ClientManager');
export const ReassignManagerRequestSchema = z.object({ fromUserId: z.string().uuid(), toUserId: z.string().uuid().nullable() }).strict().openapi('ReassignManagerRequest');
export const ReassignManagerResultSchema = z.object({ moved: z.number().int() }).openapi('ReassignManagerResult');
export const OfficeMemberScopeRequestSchema = z
  .object({
    allClients: z.boolean().optional(),
    payroll: z.boolean().optional().openapi({ description: 'Whether they open the payroll of the clients they work. Since 1.617.0-mut2574.' }),
  })
  .strict()
  .refine((b) => b.allClients !== undefined || b.payroll !== undefined, { message: 'name allClients or payroll' })
  .openapi('OfficeMemberScopeRequest');
export const OfficeMemberScopeSchema = z.object({ userId: z.string().uuid(), allClients: z.boolean(), payroll: z.boolean() }).openapi('OfficeMemberScope');
export const SetCustomerLinkRequestSchema = z
  .object({ customerId: z.string().uuid().nullable().openapi({ description: 'A customer on the office’s books; null unlinks (the customer stays).' }) })
  .strict()
  .openapi('SetCustomerLinkRequest');
export const CustomerLinkSchema = z.object({ profileId: z.string().uuid(), customerId: z.string().uuid().nullable() }).openapi('ClientCustomerLink');
const ProfileParam = z.object({ profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' } }) });
const UserParam = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });

export function accountantOfficeRoutes(store: LedgerStore, options: { linker?: ClientLinker | null } = {}): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();
  const linker = options.linker ?? null;

  /** An accountant: someone who accepted a client's books (any still listed) or whom the operator approved to create customers. */
  async function assertAccountant(user: UserRecord): Promise<void> {
    const [grants, approval] = await Promise.all([store.accountantGrants.listForAccountant(user.id), store.provision.approvalOf(user.id)]);
    if (grants.length === 0 && !approval?.enabled) throw new ApiError('ACCOUNTANT_NOT_APPROVED', 'Only an accountant sets up an office');
  }

  async function createOffice(c: Context<AppEnv>, user: UserRecord, body: NewOffice): Promise<string> {
    const now = c.get('now')();
    const setupAnswer = body.taxIdentity && c.get('clientIdentity') ? planSetupAnswer(body.taxIdentity) : null;
    const cap = ownedProfileCap(c);
    const result = await store.organizations.createOwned(
      user.id,
      { name: body.name, slug: `p-${randomUUID()}`, defaultCurrency: body.defaultCurrency, timezone: body.timezone, profileType: 'BUSINESS', at: now },
      cap,
      { actorId: user.id, requestId: c.get('requestId') },
    );
    if (result.kind === 'limit') throw new ApiError('CONFLICT', `You already have ${result.count} profiles, the most one person can own`, { reason: 'PROFILE_LIMIT', limit: cap });
    await store.users.markBusiness(user.id, now);
    if (setupAnswer) await answerAtSetup(store, result.organization.id, user.id, setupAnswer, now);
    return result.organization.id;
  }

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/accountant-office',
      tags: ['Accountants'],
      summary: 'Set up your office',
      description: `Name one of your own Business profiles as your office (\`profileId\`), or a new one (\`name\`, \`defaultCurrency\`, \`timezone\`, and the tax identity's \`taxIdentity\` while CLIENT_IDENTITY is on). Your client books, numbers and notes move to the office; its partners (owners) and staff (members) work the desk. Repeating it with your office is 200 and changes nothing. One office per person: another one is 409 CONFLICT, details.reason OFFICE_EXISTS. A profile that is not your own Business profile is 422 VALIDATION_FAILED, details.reason NOT_OWNED_BUSINESS. 403 ACCOUNTANT_NOT_APPROVED when you hold no client books and the operator has not approved you. A new profile counts toward your profiles (409 PROFILE_LIMIT).${SINCE}`,
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: SetUpOfficeRequestSchema } } } },
      responses: {
        200: { description: 'Your office', content: { 'application/json': { schema: OfficeViewSchema } } },
        403: errorResponse('ACCOUNTANT_NOT_APPROVED'),
        404: errorResponse('Off on this server (ACCOUNTANT_OFFICE)'),
        409: errorResponse('CONFLICT: OFFICE_EXISTS or PROFILE_LIMIT'),
        422: errorResponse('VALIDATION_FAILED: NOT_OWNED_BUSINESS'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const body = c.req.valid('json');
      await assertAccountant(user);
      const current = await store.accountantGrants.officeOf(user.id);
      const wanted = 'profileId' in body ? body.profileId : null;
      if (current !== null && wanted !== current) throw new ApiError('CONFLICT', 'You already have an office', { reason: 'OFFICE_EXISTS', profileId: current });
      if (wanted && (await store.memberships.find(user.id, wanted))) await gateBusinessWrite(c, store, wanted);
      const officeId = wanted ?? (await createOffice(c, user, body as NewOffice));
      const adopted = await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: officeId, at: c.get('now')() });
      if (!adopted) throw new ApiError('VALIDATION_FAILED', 'Pick one of your own Business profiles', { reason: 'NOT_OWNED_BUSINESS', field: 'profileId' });
      // MUT-1726: each client book the office now holds is billed as a customer on its books (idempotent).
      if (linker) await autoLinkOffice(linker, { officeId, accountantUserId: user.id, at: c.get('now')(), requestId: c.get('requestId') });
      return c.json({ office: { profileId: officeId, role: 'OWNER' as const } }, 200);
    },
  );

  /** MUT-1549: the office the caller is a partner of (an OWNER who works every client); else 404, or 403 for staff. */
  async function partnerOffice(c: Context<AppEnv>): Promise<{ officeId: string; userId: string }> {
    const { user } = c.get('identity');
    const seat = await store.accountantGrants.officeMembershipOf(user.id);
    if (!seat) throw new ApiError('NOT_FOUND', 'No office');
    if (seat.role !== 'OWNER' || (await deskScopeOf(store, user.id, seat.officeId, seat.role)) !== 'all') {
      throw new ApiError('READ_ONLY_PROFILE', 'Only the office’s owners do this', { reason: 'NOT_OWNER' });
    }
    return { officeId: seat.officeId, userId: user.id };
  }

  /** A member who can manage clients: an owner or a bookkeeper of the office (a submitter has no desk); else 422. */
  async function assertDeskMember(officeId: string, userId: string, field: string): Promise<void> {
    const membership = await store.memberships.find(userId, officeId);
    if (!membership || membership.role === 'SUBMITTER') throw new ApiError('VALIDATION_FAILED', 'Not a member of the office who works the desk', { reason: 'NOT_OFFICE_MEMBER', field });
  }

  const officeAudit = (officeId: string, actorId: string, action: string, metadata: Record<string, string | number | boolean | null>, requestId: string | null): AuditEventInput => ({
    organizationId: officeId, actorType: 'USER', actorId, action, entityType: 'office', entityId: officeId, metadata, requestId,
  });

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/{profileId}/manager',
      tags: ['Accountants'],
      summary: 'Name a client’s manager',
      description: `A partner (owner) of the office names the member who manages this client, or null to give it back to the owners. Staff open only the clients they manage (unless all clients are open to them). The client must be the office’s (else 404). A manager who is not an owner or bookkeeper of the office is 422 VALIDATION_FAILED, details.reason NOT_OFFICE_MEMBER. Staff get 403 READ_ONLY_PROFILE, details.reason NOT_OWNER.${SINCE_1549}`,
      security: SESSION_ONLY,
      request: { params: ProfileParam, body: { required: true, content: { 'application/json': { schema: SetClientManagerRequestSchema } } } },
      responses: {
        200: { description: 'The client’s manager now', content: { 'application/json': { schema: ClientManagerSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('Not one of the office’s clients, no office, or off on this server (ACCOUNTANT_OFFICE)'),
        422: errorResponse('VALIDATION_FAILED: NOT_OFFICE_MEMBER'),
      },
    }),
    async (c) => {
      const { officeId, userId } = await partnerOffice(c);
      const { profileId } = c.req.valid('param');
      const { managerUserId } = c.req.valid('json');
      const via = await store.accountantGrants.findActiveViaOffice(userId, profileId);
      if (!via || via.grant.officeOrganizationId !== officeId) throw new ApiError('NOT_FOUND', 'Not one of the office’s clients');
      if (managerUserId !== null) await assertDeskMember(officeId, managerUserId, 'managerUserId');
      const at = c.get('now')();
      const record = await store.clientRecords.setManager(deskKey(userId, officeId, true), profileId, managerUserId, at);
      await store.audit.append(officeAudit(officeId, userId, 'office.client_manager_set', { clientProfileId: profileId, managerUserId }, c.get('requestId')));
      return c.json({ profileId, managerUserId: record.managerUserId }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/clients/manager-reassign',
      tags: ['Accountants'],
      summary: 'Move one member’s clients to another',
      description: `A partner moves every client \`fromUserId\` manages to \`toUserId\` (null: back to the owners), in one write. \`toUserId\` must be an owner or bookkeeper of the office (422 VALIDATION_FAILED, details.reason NOT_OFFICE_MEMBER). Staff get 403 READ_ONLY_PROFILE, details.reason NOT_OWNER.${SINCE_1549}`,
      security: SESSION_ONLY,
      request: { body: { required: true, content: { 'application/json': { schema: ReassignManagerRequestSchema } } } },
      responses: {
        200: { description: 'How many clients moved', content: { 'application/json': { schema: ReassignManagerResultSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No office, or off on this server (ACCOUNTANT_OFFICE)'),
        422: errorResponse('VALIDATION_FAILED: NOT_OFFICE_MEMBER'),
      },
    }),
    async (c) => {
      const { officeId, userId } = await partnerOffice(c);
      const { fromUserId, toUserId } = c.req.valid('json');
      if (toUserId !== null) await assertDeskMember(officeId, toUserId, 'toUserId');
      const at = c.get('now')();
      const moved = await store.clientRecords.reassignManager(officeId, fromUserId, toUserId, at);
      if (moved > 0) await store.audit.append(officeAudit(officeId, userId, 'office.client_manager_reassigned', { fromUserId, toUserId, moved }, c.get('requestId')));
      return c.json({ moved }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/accountant-office/members/{userId}/scope',
      tags: ['Accountants'],
      summary: 'Open every client, or clients’ payroll, to a staff member',
      description: `A partner switches \`allClients\` on for a bookkeeper of the office (the auditor): they then open every client, not only the ones they manage. Off again: only theirs. \`payroll\` on lets them open the payroll of the clients they work, Form 101 included; off (as it starts), every payroll route is 404 for them from their next request. What the body leaves out stays. A change of role turns \`payroll\` off. Not a bookkeeper of the office: 422 VALIDATION_FAILED, details.reason NOT_OFFICE_STAFF. Staff get 403 READ_ONLY_PROFILE, details.reason NOT_OWNER.${SINCE_1549}${SINCE_2574}`,
      security: SESSION_ONLY,
      request: { params: UserParam, body: { required: true, content: { 'application/json': { schema: OfficeMemberScopeRequestSchema } } } },
      responses: {
        200: { description: 'The member’s scope now', content: { 'application/json': { schema: OfficeMemberScopeSchema } } },
        403: errorResponse('READ_ONLY_PROFILE, details.reason NOT_OWNER'),
        404: errorResponse('No office, or off on this server (ACCOUNTANT_OFFICE)'),
        422: errorResponse('VALIDATION_FAILED: NOT_OFFICE_STAFF'),
      },
    }),
    async (c) => {
      const { officeId, userId: actorId } = await partnerOffice(c);
      const { userId } = c.req.valid('param');
      const change = c.req.valid('json');
      const membership = await store.memberships.find(userId, officeId);
      if (membership?.role !== 'BOOKKEEPER') throw new ApiError('VALIDATION_FAILED', 'Not a bookkeeper of the office', { reason: 'NOT_OFFICE_STAFF', field: 'userId' });
      const at = c.get('now')();
      const before = { allClients: await store.clientRecords.allClientsOf(officeId, userId), payroll: await store.clientRecords.payrollAllowed(officeId, userId) };
      if (change.allClients !== undefined) {
        await store.clientRecords.setAllClients(officeId, userId, change.allClients, at);
        await store.audit.append(officeAudit(officeId, actorId, 'office.member_scope_set', { userId, allClients: change.allClients }, c.get('requestId')));
      }
      // MUT-2574: audited only when it changes; ids and on/off, nothing else.
      if (change.payroll !== undefined && change.payroll !== before.payroll) {
        await store.clientRecords.setPayrollAllowed(officeId, userId, change.payroll, at);
        await store.audit.append(officeAudit(officeId, actorId, 'office.member_payroll_changed', { userId, payroll: change.payroll }, c.get('requestId')));
      }
      return c.json({ userId, allClients: change.allClients ?? before.allClients, payroll: change.payroll ?? before.payroll }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'put',
      path: '/v1/clients/{profileId}/customer-link',
      tags: ['Accountants'],
      summary: 'Link a client to a customer on the office’s books',
      description: `The customer the office bills this client as. A member of the office who opens the client sets it; null unlinks (the customer stays, and the client is not linked by itself again). Clients are linked by themselves when the office takes them on: by registration number, else by legal name, else a new customer. A customer that is not an active one of the office’s is 422 VALIDATION_FAILED, details.reason CUSTOMER_NOT_FOUND; one already linked to another client of the office is 409 CONFLICT, details.reason CUSTOMER_LINKED with details.heldBy (that client’s profile id).${SINCE_1726}`,
      security: SESSION_ONLY,
      request: { params: ProfileParam, body: { required: true, content: { 'application/json': { schema: SetCustomerLinkRequestSchema } } } },
      responses: {
        200: { description: 'The client’s customer now', content: { 'application/json': { schema: CustomerLinkSchema } } },
        404: errorResponse('Not one of the office’s clients you open, or off on this server (ACCOUNTANT_OFFICE)'),
        409: errorResponse('CONFLICT: CUSTOMER_LINKED'),
        422: errorResponse('VALIDATION_FAILED: CUSTOMER_NOT_FOUND'),
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId } = c.req.valid('param');
      const { customerId } = c.req.valid('json');
      const grant = await officeClientGrant(store, user.id, profileId);
      const officeId = grant?.officeOrganizationId ?? null;
      if (!officeId) throw new ApiError('NOT_FOUND', 'Not one of the office’s clients');
      if (customerId !== null) {
        const customer = await store.customers.getById(officeId, customerId);
        if (!customer || customer.status !== 'ACTIVE') throw new ApiError('VALIDATION_FAILED', 'Not one of the office’s customers', { reason: 'CUSTOMER_NOT_FOUND', field: 'customerId' });
      }
      const at = c.get('now')();
      const result = await store.clientRecords.setCustomerLink(deskKey(user.id, officeId, true), profileId, customerId, at);
      if (result.kind === 'taken') throw new ApiError('CONFLICT', 'This customer is another client’s', { reason: 'CUSTOMER_LINKED', heldBy: result.heldBy });
      await store.audit.append(officeAudit(officeId, user.id, 'office.client_customer_linked', { clientProfileId: profileId, customerId, how: 'manual' }, c.get('requestId')));
      if (customerId !== null) linker?.events.linked({ how: 'manual' });
      return c.json({ profileId, customerId: result.record.customerId }, 200);
    },
  );

  return app;
}
