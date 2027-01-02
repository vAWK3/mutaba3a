import { chosenCurrencies } from '../money.js';
import { answerAtSetup, planSetupAnswer } from '../tax-identity/service.js';
import { assertTwoFactor } from '../auth/two-factor-flow.js';
import { copyChanges, type IssuerIdentityCopy } from '../business-identity/compose.js';
import { addressColumnsFor } from '../organization-address.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { FREE_PLAN } from '../billing/plans.js';
import { billedPerBusiness, keepBusinessesOpen, maySellAnother, oneWaits } from '../billing/per-business.js';
import type { RegisterBusinessTeam } from '../identity/team-register.js';
import { randomUUID } from 'node:crypto';
import { createRoute, OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import { billingDetailsOf } from './billing-details.js';
import { presetFor } from '../expenses/presets.js';
import { canCoOwn, notOwner, ownsProfile, profileOwnerOf, profileTypeOf, isMalafatFirm } from '../personal-profile.js';
import { identityIdempotent } from '../idempotency.js';
import { ifMatch } from '../if-match.js';
import type { LedgerStore, MembershipRecord, Organization, UserRecord } from '../repositories/ports.js';
import {
  CreateProfileRequestSchema,
  HostedProfileSchema,
  IfMatchHeaderSchema,
  ProfileIdParamSchema,
  ProfileOwnerParamSchema,
  RemoveProfileOwnerResponseSchema,
  ProfileTypeChangeQuerySchema,
  ProfileTypeChangeSchema,
  UpdateProfileRequestSchema,
  UpdateProfileResponseSchema,
} from '../schemas.js';
import { mattersViews } from '../matters/view.js';
import { customersPayByTransferOf, hostedProfileFor } from '../serializers.js';
import { withOwnerTeamAccessOne } from '../firm.js';
import { checkedBankCode, checkedLabel } from '../payment-accounts/rules.js';
import { assertBusinessDetailsOn, checkedNewTransfer } from '../payment-accounts/transfer.js';
import { planBusinessCountOf, profileOwnerCap, type PlanBusinessCount } from '../billing/owner-cap.js';
import { conflictResponse, errorResponses, IdempotencyHeaderSchema, notFoundResponse, validationResponse, versionMismatch } from './shared.js';

/**
 * How many profiles one person may own, their built-in personal profile
 * included (MUT-182, owner ruling). A product limit, not deploy configuration.
 */
export const MAX_OWNED_PROFILES = 6;

/** The cap this server applies: the product limit, or a dev server's QA_MAX_OWNED_PROFILES (MUT-474). */
export const ownedProfileCap = (c: Context<AppEnv>): number => c.get('maxOwnedProfiles') ?? MAX_OWNED_PROFILES;

/** These act on the person, like GET /v1/me: no X-Mutaba3a-Profile. The profile they change is in the path. */
export const PROFILE_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([
  'POST /v1/profiles',
  'PATCH /v1/profiles/:profileId',
  'GET /v1/profiles/:profileId/type-change',
  'DELETE /v1/profiles/:profileId/owners/:userId',
]);

/** MUT-2301: what a Malafat firm's Partner cannot change on the profile from MTB3A; everything else in PATCH is the business's own. */
const MALAFAT_OWNED_PROFILE_FIELDS = ['name', 'type', 'defaultCurrency', 'currencies', 'issuesInvoicesElsewhere'] as const;

const SESSION_ONLY = [{ session: [] }, { deviceSession: [] }];
const jsonBody = <T>(schema: T) => ({ required: true as const, content: { 'application/json': { schema } } });
const forbiddenResponse = { 403: { description: 'READ_ONLY_PROFILE with details.reason NOT_OWNER: a profile the caller belongs to but does not own', content: errorResponses[403].content } } as const;

/**
 * /v1/profiles — a person's own standalone profiles (MUT-182, ADR-037
 * MUT-182 amendment). A profile created here is an organization hosted
 * entirely on Mutaba3a's servers, owned by its creator: never keyed, bound to
 * Malafat or shared (ownedProfileConflict keeps every such door shut). Its
 * type only picks its expense categories; changing it replaces them.
 */
export function profileRoutes(store: LedgerStore, options: { registerTeam?: RegisterBusinessTeam | null } = {}): OpenAPIHono<AppEnv> {
  const app = new OpenAPIHono<AppEnv>();

  /**
   * The profile at `profileId`, if the caller owns it — created it or co-owns it (MUT-373, ownsProfile): 404 when
   * they cannot see it at all, 403 when it is a firm they only belong to.
   */
  async function ownedBy(user: UserRecord, profileId: string): Promise<Organization> {
    const organization = await ownedWithManaged(user, profileId);
    // MUT-594 (ADR-254 D2): a Malafat firm's partners own it, but its name, type and members are Malafat's.
    if (isMalafatFirm(organization)) throw managedInMalafat();
    return organization;
  }

  /** The profile the caller owns, a Malafat firm included: for the writes a firm's Partner makes in MTB3A (Business details). */
  async function ownedWithManaged(user: UserRecord, profileId: string): Promise<Organization> {
    const organization = await store.organizations.getById(profileId);
    const membership = organization ? await store.memberships.find(user.id, profileId) : null;
    if (!organization || !membership) throw new ApiError('NOT_FOUND', 'Profile not found');
    if (!ownsProfile(organization, user.id, membership.role)) throw notOwner();
    return organization;
  }

  /** One profile as the profile routes return it (MUT-182 D1: the /v1/me builder), its owners included (outside voice OV4). */
  async function profileView(organization: Organization, user: UserRecord, membership: MembershipRecord | null, invitesAt: Date | null, businessDetails: boolean) {
    const [owners, logoIds, invites, names] = await Promise.all([
      store.memberships.listOwnersOf([organization.id]),
      store.issuing.logoOrganizationIds([organization.id]),
      // MUT-1098: the profile's owner invites, only while OWNER_INVITES is on (`invitesAt` null = off).
      invitesAt ? store.ownerInvites.listFor([organization.id]) : null,
      store.businessBrand.names([organization.id]),
    ]);
    // MUT-704: the creator's plan decides how many owners the business may have (the legacy cap off the flag).
    const planOwnerCap = profileOwnerOf(organization) === user.id ? (await profileOwnerCap(store, organization, user.id, invitesAt ?? new Date())).cap : null;
    // MUT-959: the owner's `team_access` (the profile's `team`).
    const view = hostedProfileFor(await withOwnerTeamAccessOne(store, organization), null, user.id, membership, owners, logoIds.has(organization.id), invites && invitesAt ? { rows: invites, at: invitesAt } : null, planOwnerCap, null, names.get(organization.id));
    const matters = (await mattersViews(store, [{ organization, membershipRole: membership?.role ?? null }], new Date())).get(organization.id) ?? null;
    const profile = { ...view, matters };
    // MUT-1606 (ADR-488): the transfer answer, while BUSINESS_DETAILS is on.
    return businessDetails ? { ...profile, customersPayByTransfer: customersPayByTransferOf(organization) } : profile;
  }

  /** How many people own the profile (the preview's early answer; PATCH decides under the row lock). */
  async function ownerCount(organization: Organization): Promise<number> {
    return (await store.memberships.listOwnersOf([organization.id])).filter((e) => canCoOwn(organization) || e.userId === profileOwnerOf(organization)).length;
  }

  /**
   * MUT-1962 (ADR-554): the address is the profile's (Business details); the issuer details take it in the same write.
   * 422 FEATURE_OFF while ONE_BUSINESS_IDENTITY is off. Once invoicing is set up, a change to the printed address needs
   * the second sign-in step, as PUT /v1/issuer does.
   */
  async function addressCopy(c: Context<AppEnv>, organization: Organization, address: { line1: string; city: string } | undefined): Promise<IssuerIdentityCopy | undefined> {
    if (address === undefined) return undefined;
    if (!c.get('oneBusinessIdentity')) throw new ApiError('VALIDATION_FAILED', 'The business address is not available yet', { reason: 'FEATURE_OFF', field: 'address' });
    const copy: IssuerIdentityCopy = { address: address.line1, city: address.city };
    if (copyChanges(await store.issuing.getIssuer(organization.id), copy).length > 0) await assertTwoFactor(c, store);
    return copy;
  }

  /** The built-in personal profile is always PERSONAL (eng review D2): PATCH refuses to retype it, and the preview of that change says the same. */
  function assertRetypable(organization: Organization, type: 'PERSONAL' | 'BUSINESS' | undefined) {
    if (type && type !== 'PERSONAL' && organization.personalOwnerUserId) {
      throw new ApiError('CONFLICT', 'Your built-in personal profile is always Personal; create another profile for a business', { reason: 'DEFAULT_PERSONAL_PROFILE' });
    }
  }

  app.openapi(
    createRoute({
      method: 'post',
      path: '/v1/profiles',
      tags: ['Profiles'],
      summary: 'Create a standalone profile you own',
      description: `Hosted entirely on MTB3A: never a Malafat organization, never keyed or shared. Fully writable by its owner, like the personal profile. Up to ${MAX_OWNED_PROFILES} owned profiles per person, the personal one included (409 CONFLICT, details.reason PROFILE_LIMIT), where no plan caps the person. BAR-76: where one does (Starter; Solo, Business and Firm with PAID_BUSINESS_CAPS on), the plan's business count decides instead (409 PLAN_LIMIT, details.limit businesses, \`used\` the businesses owned and \`cap\`): only businesses you created count, never a co-owned one, the personal profile or a Malafat-covered business; someone past it keeps them all and adds none. The type picks the expense categories. MUT-1406: \`taxIdentity.businessType\` (and optionally \`taxIdentity.incomeTaxTrack\`) answers setup's question for a BUSINESS profile (CLIENT_IDENTITY on); a track that does not fit the type is 422 VALIDATION_FAILED, details.reason FIELD_NOT_FOR_TYPE. MUT-731: on Starter, one business beside the personal profile (409 PLAN_LIMIT, details.limit businesses), unless \`carriedOver\`. MUT-787: a BUSINESS profile gives you the business role (/v1/me \`user.roles.business\`) when you don't have it. MUT-1606 (ADR-488, BUSINESS_DETAILS; 422 FEATURE_OFF while off): a BUSINESS profile may answer \`customersPayByTransfer\` and give its \`transferAccount\`, made its BANK account printed on invoices in the same transaction (the checks of POST /v1/payment-accounts).`,
      security: SESSION_ONLY,
      middleware: [identityIdempotent(store, 'profiles.create')] as const,
      request: { headers: IdempotencyHeaderSchema, body: jsonBody(CreateProfileRequestSchema) },
      responses: { 201: { description: 'Created', content: { 'application/json': { schema: HostedProfileSchema } } }, ...conflictResponse, ...validationResponse, ...errorResponses },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const body = c.req.valid('json');
      const now = c.get('now')();
      // MUT-1406 (ADR-474): setup's answer is checked before anything is made (a track that doesn't fit the type is 422).
      const setupAnswer = body.taxIdentity && c.get('clientIdentity') ? planSetupAnswer(body.taxIdentity) : null;
      // MUT-1606 (ADR-488): the transfer answer and the printed account, checked before anything is made.
      assertBusinessDetailsOn(c, body.customersPayByTransfer !== undefined, 'customersPayByTransfer');
      assertBusinessDetailsOn(c, body.transferAccount !== undefined, 'transferAccount');
      // MUT-2420 (ADR-785): the country is checked before anything is made.
      const billingDetails = body.billingDetails ? billingDetailsOf(body.billingDetails, c.get('invoicingJurisdictions')) : null;
      const transferAccount = body.transferAccount ? printedAccountAtSetup(body.transferAccount, user.id) : null;
      // MUT-731 (ADR-284): Starter includes one business beside the personal profile; a carried-over business is never
      // refused for it (Basel Q9: the extras arrive read-only and the person picks).
      // MUT-734: the paid plans' counts too, with PAID_BUSINESS_CAPS on (MUT-834: one helper, shared with the handover).
      // BAR-76: the plan's count replaces the flat cap for a person a plan caps (co-owned, personal and Malafat-covered
      // profiles never count); someone over it keeps every business and adds none. The flat ceiling stays only for
      // profiles no plan caps (PAID_BUSINESS_CAPS off on a paid plan, no plan, a carried-over business).
      const planCount = body.carriedOver ? null : await planBusinessCountOf(store, user.id, now);
      const refusePlan = (used: number, count: PlanBusinessCount) =>
        planLimitError({ limit: 'businesses', plan: count.plan, nextPlan: nextPlanFor(count.plan), canUpgrade: c.get('planCheckout'), used, cap: count.cap });
      // MUT-2630, MUT-2855: past the count, a business can be made to be bought on its own bill page.
      const buyer = c.get('paymentsOpen') && body.billedSeparately && body.type === 'BUSINESS' && planCount && planCount.owned >= planCount.cap && maySellAnother(planCount, planCount.plan !== FREE_PLAN && (await oneWaits(store, user.id, now))) ? await billedPerBusiness(store, user.id) : null;
      if (planCount && planCount.owned >= planCount.cap && !buyer) throw refusePlan(planCount.owned, planCount);
      if (buyer) await keepBusinessesOpen(store, user.id, (await limitsOf(store, now)).starter.businesses, c.get('requestId'), now);
      // MUT-2855: one more than they have now, which on a plan may already be past the count.
      const cap = planCount ? planCount.storeCap + (buyer ? planCount.owned - planCount.cap + 1 : 0) : ownedProfileCap(c);
      const result = await store.organizations.createOwned(
        user.id,
        {
          name: body.name,
          slug: `p-${randomUUID()}`,
          defaultCurrency: body.defaultCurrency,
          ...(body.currencies ? { currencies: chosenCurrencies(body.currencies, body.defaultCurrency) } : {}),
          timezone: body.timezone,
          profileType: body.type,
          address: body.address ? { ...body.address, postalCode: body.address.postalCode ?? null } : null,
          // MUT-1296: chosen at signup; the schema refuses it off a BUSINESS profile.
          ...(body.issuesInvoicesElsewhere === true ? { issuesInvoicesElsewhere: true } : {}),
          ...(body.customersPayByTransfer !== undefined ? { customersPayByTransfer: body.customersPayByTransfer } : {}),
          ...(transferAccount ? { transferAccount } : {}),
          ...(billingDetails ? { billingDetails } : {}),
          ...(buyer ? { billedSeparately: true } : {}),
          at: c.get('now')(),
        },
        cap,
        // Written inside the create's transaction (qa-reconcile D3): no profile without its record, no duplicate on retry.
        { actorId: user.id, requestId: c.get('requestId') },
      );
      if (result.kind === 'limit') {
        // A create that raced this one to the plan's count under the row lock: the same refusal as above.
        if (planCount) throw refusePlan(result.count - (planCount.storeCap - planCount.cap), planCount);
        throw new ApiError('CONFLICT', `You already have ${result.count} profiles, the most one person can own`, { reason: 'PROFILE_LIMIT', limit: cap });
      }
      // MUT-787 (ADR-363): a business profile gives its creator the business role (the first time is kept).
      if (body.type === 'BUSINESS') await store.users.markBusiness(user.id, now);
      if (billingDetails) await store.audit.append({ organizationId: result.organization.id, actorType: 'USER', actorId: user.id, action: 'billing_details.confirmed', entityType: 'billing_details', entityId: result.organization.id, metadata: { country: billingDetails.country }, requestId: c.get('requestId') });
      // The bill page lets in the Team service's owner, so it has the business before the person gets there.
      if (buyer) await options.registerTeam?.({ organizationId: result.organization.id, uid: buyer.uid, name: result.organization.name });
      // MUT-1406 (ADR-474): setup's business type and, when chosen there, the income-tax track; ignored while CLIENT_IDENTITY is off.
      if (setupAnswer) await answerAtSetup(store, result.organization.id, user.id, setupAnswer, now);
      return c.json(await profileView(result.organization, user, result.membership, c.get('ownerInvites') ? c.get('now')() : null, c.get('businessDetails')), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/v1/profiles/{profileId}',
      tags: ['Profiles'],
      summary: 'Rename a profile you own, change its default currency or its type',
      description:
        'One atomic write under If-Match. The default currency only seeds new records; existing ones keep theirs. A changed type replaces the profile’s expense categories with the new type’s preset, in your language, and leaves every expense that had one uncategorized — preview it with GET /v1/profiles/{profileId}/type-change. The built-in personal profile can be renamed but is always PERSONAL (409 CONFLICT, details.reason DEFAULT_PERSONAL_PROFILE). A profile with more than one owner stays BUSINESS (409 CONFLICT, details.reason CO_OWNED; MUT-373). MUT-1296: `issuesInvoicesElsewhere` ("We issue invoices in another system") is for a Business profile only (409 CONFLICT, details.reason NOT_BUSINESS); changing the type to PERSONAL turns it off. MUT-1468: `billTermDays` (a new bill’s default due days, 0..365) is for a Business profile only too (409 CONFLICT, details.reason NOT_BUSINESS). MUT-787: changing the type to BUSINESS gives you the business role (/v1/me `user.roles.business`) when you don\'t have it. MUT-1606 (ADR-488, BUSINESS_DETAILS; 422 FEATURE_OFF while off): `customersPayByTransfer` (true, false, or null for not asked) is for a Business profile only (409 CONFLICT, details.reason NOT_BUSINESS); changing the type to PERSONAL clears it.',
      security: SESSION_ONLY,
      middleware: [ifMatch()] as const,
      request: { params: ProfileIdParamSchema, headers: IfMatchHeaderSchema, body: jsonBody(UpdateProfileRequestSchema) },
      responses: {
        200: { description: 'Updated', content: { 'application/json': { schema: UpdateProfileResponseSchema } } },
        ...notFoundResponse,
        ...conflictResponse,
        ...validationResponse,
        ...errorResponses,
        // Last, so it replaces errorResponses' API-key 403 text: these routes refuse keys before any scope check.
        ...forbiddenResponse,
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const body = c.req.valid('json');
      assertBusinessDetailsOn(c, body.customersPayByTransfer !== undefined, 'customersPayByTransfer');
      // MUT-2301 (ADR-542, ADR-557): on a Malafat firm the Partner saves the Business details (the address, the business's
      // own money settings) here; the name, type, currency and the issues-elsewhere switch stay Malafat's (MUT-594 D2).
      const current = await ownedWithManaged(user, c.req.valid('param').profileId);
      if (isMalafatFirm(current) && MALAFAT_OWNED_PROFILE_FIELDS.some((field) => body[field] !== undefined)) throw managedInMalafat();
      assertRetypable(current, body.type);
      const issuerCopy = await addressCopy(c, current, body.address);
      const target = body.type ? presetFor({ malafatFirm: false, profileType: body.type }, user.locale) : null;
      const now = c.get('now')();
      const result = await store.organizations.updateOwned(
        current.id,
        user.id,
        c.get('expectedVersion'),
        {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.defaultCurrency !== undefined ? { defaultCurrency: body.defaultCurrency } : {}),
          ...(body.currencies !== undefined ? { currencies: body.currencies } : {}),
          ...(body.type !== undefined ? { profileType: body.type } : {}),
          ...(body.issuesInvoicesElsewhere !== undefined ? { issuesInvoicesElsewhere: body.issuesInvoicesElsewhere } : {}),
          ...(body.billTermDays !== undefined ? { billTermDays: body.billTermDays } : {}),
          ...(body.customersPayByTransfer !== undefined ? { customersPayByTransfer: body.customersPayByTransfer } : {}),
          ...(body.owedPricesIncludeVat !== undefined ? { owedPricesIncludeVat: body.owedPricesIncludeVat } : {}),
          ...(body.address !== undefined ? { address: addressColumnsFor({ ...body.address, postalCode: body.address.postalCode ?? null }) } : {}),
        },
        target?.categories ?? null,
        now,
        // Audited inside the same transaction (qa-reconcile D3), the type change with what it removed (D4).
        { actorId: user.id, requestId: c.get('requestId'), fields: Object.keys(body), preset: target ? { name: target.preset, locale: user.locale } : null },
        issuerCopy,
      );
      if (result.kind === 'not_found') throw new ApiError('NOT_FOUND', 'Profile not found');
      if (result.kind === 'stale') throw versionMismatch(result.record.version);
      if (result.kind === 'co_owned') throw coOwned();
      if (result.kind === 'ledger_locked' && result.field === 'profileType') throw new ApiError('LEDGER_BUSINESS_ONLY', 'This profile keeps books, so it stays a business', { field: 'profileType' });
      if (result.kind === 'ledger_locked') throw new ApiError('LEDGER_CURRENCY_LOCKED', 'This profile’s books are kept in its default currency; it can’t change', { field: 'defaultCurrency' });
      if (result.kind === 'not_business') throw body.issuesInvoicesElsewhere === true ? notBusinessForElsewhere() : body.billTermDays !== undefined ? notBusinessForBills() : body.currencies !== undefined ? new ApiError('CONFLICT', 'Only a Business profile chooses its currencies', { reason: 'NOT_BUSINESS' }) : body.owedPricesIncludeVat !== undefined ? new ApiError('CONFLICT', 'Only a Business profile has a VAT choice', { reason: 'NOT_BUSINESS' }) : body.address !== undefined ? new ApiError('CONFLICT', 'Only a Business profile has a business address', { reason: 'NOT_BUSINESS' }) : new ApiError('CONFLICT', 'Only a Business profile answers how its customers pay', { reason: 'NOT_BUSINESS' });
      // MUT-787 (ADR-363): turning a profile into a business gives its owner the business role, as creating one does.
      if (body.type === 'BUSINESS') await store.users.markBusiness(user.id, now);
      const typeChange = result.typeChange && target ? { ...result.typeChange, preset: target.preset } : null;
      // MUT-300: an owned profile can have firm features on (eng review D4); its owner's role comes with it.
      const membership = await store.memberships.find(user.id, result.record.id);
      return c.json({ profile: await profileView(result.record, user, membership, c.get('ownerInvites') ? c.get('now')() : null, c.get('businessDetails')), typeChange }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/v1/profiles/{profileId}/type-change',
      tags: ['Profiles'],
      summary: 'Preview what changing a profile’s type would do',
      description: 'The counts PATCH /v1/profiles/{profileId} would report for the same `to`, right now: expenses left uncategorized and categories replaced. All zero when `to` is already the profile’s type. Refused exactly where PATCH is (409 DEFAULT_PERSONAL_PROFILE on the built-in personal profile, 409 CO_OWNED on a shared one).',
      security: SESSION_ONLY,
      request: { params: ProfileIdParamSchema, query: ProfileTypeChangeQuerySchema },
      responses: { 200: { description: 'Preview', content: { 'application/json': { schema: ProfileTypeChangeSchema } } }, ...notFoundResponse, ...conflictResponse, ...validationResponse, ...errorResponses, ...forbiddenResponse },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const current = await ownedBy(user, c.req.valid('param').profileId);
      const to = c.req.valid('query').to;
      assertRetypable(current, to);
      if (to === 'PERSONAL' && profileTypeOf(current) !== 'PERSONAL' && (await ownerCount(current)) > 1) throw coOwned();
      const { preset } = presetFor({ malafatFirm: false, profileType: to }, user.locale);
      const impact = to === profileTypeOf(current) ? { uncategorizedExpenses: 0, deletedCategories: 0 } : await store.organizations.typeChangeImpact(current.id);
      return c.json({ ...impact, preset }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/v1/profiles/{profileId}/owners/{userId}',
      tags: ['Profiles'],
      summary: 'Leave a profile you co-own, or remove a co-owner from one you created',
      description:
        'MUT-373 (ADR-163). Naming yourself leaves the profile; naming someone else removes them, and only the profile’s creator may (403 READ_ONLY_PROFILE, details.reason NOT_CREATOR). Their membership ends; everything they recorded stays, attributed to them. The main owner can’t leave (409 CONFLICT, details.reason CREATOR_CANNOT_LEAVE): MUT-834, they hand the profile over to a co-owner first (POST /v1/profiles/{profileId}/handover), then leave like any co-owner. Removing a co-owner, or a co-owner leaving, ends a pending handover to them. 404 when the caller can’t see the profile or the person isn’t one of its co-owners. A retry with the same Idempotency-Key replays the first answer; a new key after success answers 404.',
      security: SESSION_ONLY,
      middleware: [identityIdempotent(store, 'profiles.removeOwner')] as const,
      request: { params: ProfileOwnerParamSchema, headers: IdempotencyHeaderSchema },
      responses: {
        200: { description: 'Left, or removed', content: { 'application/json': { schema: RemoveProfileOwnerResponseSchema } } },
        ...notFoundResponse,
        ...conflictResponse,
        ...errorResponses,
        403: { description: 'READ_ONLY_PROFILE: details.reason NOT_OWNER (a firm you only belong to) or NOT_CREATOR (only the creator removes someone else)', content: errorResponses[403].content },
      },
    }),
    async (c) => {
      const { user } = c.get('identity');
      const { profileId, userId } = c.req.valid('param');
      // Adversarial review 3: a stranger is answered before the store takes the profile's row lock.
      if (!(await store.memberships.find(user.id, profileId))) throw new ApiError('NOT_FOUND', 'Profile not found');
      const target = await store.organizations.getById(profileId);
      if (target && isMalafatFirm(target) && (await store.memberships.find(user.id, profileId))) throw managedInMalafat();
      const result = await store.memberships.removeOwner({ organizationId: profileId, userId, actorId: user.id, at: c.get('now')(), requestId: c.get('requestId') });
      switch (result.kind) {
        case 'removed':
          return c.json({ result: result.reason }, 200);
        case 'not_found':
          throw new ApiError('NOT_FOUND', 'Profile not found');
        case 'not_owner':
          throw notOwner();
        case 'not_creator':
          throw new ApiError('READ_ONLY_PROFILE', 'Only the person who created this profile can remove someone from it', { reason: 'NOT_CREATOR' });
        case 'creator_cannot_leave':
          // gstack-shortcut(dec-cd1b5570): creator can't leave, upgrade when MUT-306 lands or a pilot creator asks.
          throw new ApiError('CONFLICT', 'You are this profile’s main owner; hand it over to a co-owner first', { reason: 'CREATOR_CANNOT_LEAVE' });
      }
    },
  );

  return app;
}

/** MUT-373 (outside voice OV3): a profile with more than one owner stays BUSINESS; PATCH checks this under its row lock too. */
function coOwned(): ApiError {
  return new ApiError('CONFLICT', 'A profile you share with other owners stays Business', { reason: 'CO_OWNED' });
}

/** MUT-1296 (ADR-457): "We issue invoices in another system" belongs to a Business profile. */
/** MUT-1468: bills, and so their default due days, are a Business profile's. */
function notBusinessForBills(): ApiError {
  return new ApiError('CONFLICT', 'Only a Business profile has bills', { reason: 'NOT_BUSINESS' });
}

function notBusinessForElsewhere(): ApiError {
  return new ApiError('CONFLICT', 'Only a Business profile issues its invoices in another system', { reason: 'NOT_BUSINESS' });
}

/** MUT-594 (ADR-254 D2, AC6): what MTB3A says on a Malafat firm's settings and members. */
function managedInMalafat(): ApiError {
  return new ApiError('READ_ONLY_PROFILE', 'This firm’s settings and members are managed in Malafat', { reason: 'MANAGED_IN_MALAFAT' });
}

/**
 * MUT-1606 (ADR-488 d6): the receiving account given at signup or on a new business profile becomes the profile's
 * printed BANK account (and its BANK default), with the same checks as POST /v1/payment-accounts.
 */
function printedAccountAtSetup(
  input: { bankCode?: string | null | undefined; label?: string | null | undefined; currency?: string | null | undefined; bankName?: string | null | undefined; branchCode?: string | null | undefined; accountNumber?: string | null | undefined; holderName?: string | null | undefined; iban?: string | null | undefined },
  userId: string,
) {
  const bankCode = checkedBankCode('BANK', input.bankCode);
  const { tail, transfer } = checkedNewTransfer('BANK', bankCode, undefined, { ...input, onDocuments: true });
  return { kind: 'BANK' as const, tail, label: checkedLabel(input.label), bankCode, currency: input.currency ?? null, isDefault: true, createdByUserId: userId, ...(transfer ? { transfer } : {}), onDocuments: true };
}
