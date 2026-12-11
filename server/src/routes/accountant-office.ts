import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { isValidTimezone } from '../dates.js';
import { ApiError } from '../errors.js';
import type { LedgerStore, UserRecord } from '../repositories/ports.js';
import { BusinessTypeSchema, CurrencySchema, ErrorEnvelopeSchema, IncomeTaxTrackSchema } from '../schemas.js';
import { answerAtSetup, planSetupAnswer } from '../tax-identity/service.js';
import { ownedProfileCap } from './profiles.js';

/**
 * MUT-1548 (epic MUT-1368, ADR-512 d3, design §14.1–14.2): an accountant sets up their office. Session only, no
 * X-Mutaba3a-Profile. Either names one of their owned Business profiles, or names a new one (created here, with its
 * tax identity, and shown in the chip like any profile). Members are managed with the profile's own member routes.
 *
 *   PUT /v1/accountant-office    { profileId } | { name, defaultCurrency, timezone, taxIdentity? } → { office }
 *
 * ACCOUNTANT_OFFICE off: 404 before authentication (the dark-launch gate, app.ts).
 */
export const ACCOUNTANT_OFFICE_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set(['PUT /v1/accountant-office']);

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const errorResponse = (description: string) => ({ description, content: { 'application/json': { schema: ErrorEnvelopeSchema } } });
const SINCE = ' MUT-1548 (ADR-512). Additive since 1.386.0-mut1548.';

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

export function accountantOfficeRoutes(store: LedgerStore): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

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
      const officeId = wanted ?? (await createOffice(c, user, body as NewOffice));
      const adopted = await store.accountantGrants.adoptOffice({ accountantUserId: user.id, organizationId: officeId, at: c.get('now')() });
      if (!adopted) throw new ApiError('VALIDATION_FAILED', 'Pick one of your own Business profiles', { reason: 'NOT_OWNED_BUSINESS', field: 'profileId' });
      return c.json({ office: { profileId: officeId, role: 'OWNER' as const } }, 200);
    },
  );

  return app;
}
