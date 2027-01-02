import { JURISDICTION_CAPABILITIES } from './jurisdictions/capabilities.js';
import { MONEY_KINDS } from './regular-items/money-in.js';
import { LIMIT_MAX } from './billing/plan-limits.js';
import { BUSINESS_TYPES, INCOME_TAX_TRACKS, PROFILE_ACTIVITIES, REGISTRATION_FIELDS } from './tax-identity/business-type.js';
import { CARD_ACQUIRERS, CARD_DEAL_TYPES } from './repositories/ports.js';
import { MARKETING_ASK_STEPS } from './prompts/marketing-email-ask.js';
import { BACKING_ROLES, INCOME_AWAITING, INCOME_BACKING_STATES } from './income/amount-backing.js';
import { BILL_BACKING_STATES, EXPENSE_AWAITING } from './expenses/backing.js';
import { WithoutBucketCurrencySchema } from './routes/without-bucket.js';
import { MEMBER_SYNC_MAX } from './malafat-members.js';
import { PLAN_NAMES } from './billing/plans.js';
import { OPT_OUT_MAILS } from './email/unsubscribe.js';
import { NEWS_BODY_MAX, NEWS_SUBJECT_MAX } from './email/product-news.js';
import { FEATURE_PROMPT_IDS } from './prompts/feature-catalog.js';
import { readPhone } from './phone.js';
import { BrandPageLayoutInputSchema } from './business-brand/page-layout.js';
import { z } from '@hono/zod-openapi';
import { PASSKEY_PROMPT_MAX_OFFERS } from './auth/passkey-prompt.js';
import { CANCELLATION_COMMENT_MAX, CANCELLATION_REASONS } from './billing/retention.js';
import { NEW_PASSWORD_POLICY, SETUP_LINK_POLICY, SETUP_TOKEN_PATTERN } from './auth/account-setup.js';
import { COMMON_PASSWORD_REASON, isCommonPassword } from './auth/common-passwords.js';
import { SHARE_LINK_PERIODS } from './share-links/period.js';
import { SCOPES } from './auth/scopes.js';
import { INTEGRATION_PROVIDERS } from './platform/partner-apps.js';
import { TURNSTILE_TOKEN_MAX_LENGTH } from './auth/turnstile.js';
import { normalizeEmail } from './auth/users.js';
import { isPlainAddress } from './email/ports.js';
import { DOCUMENTS_PREFERENCES } from './issuing/documents-due.js';
import { ISSUED_STATE_FILTERS } from './issuing/document-states.js';
import { QUOTE_STATE_FILTERS, QUOTE_STATUSES } from './issuing/quote.js';
import { CHAIN_RELATIONS, CHAIN_STATES } from './issuing/document-flow.js';
import { NEXT_STEP_ACTIONS, NEXT_STEP_WHENS } from './jurisdictions/pack.js';
import { DEFAULT_ISSUED_SORT, ISSUED_SORTS } from './issuing/list-filter.js';
import { DOCUMENT_EVENT_KINDS } from './issuing/document-events.js';
import { ERROR_CODES } from './errors.js';
import { ACCENT_KEYS, CUSTOMER_ORDER_REF_MAX, DOCUMENT_STYLES, INK_COLOURS, MAX_UNIT_LENGTH, SIGNER_NAME_MAX_LENGTH } from './issuing/types.js';
import { CONTINGENCY_OUTCOMES, MAX_COMMISSION_RATE_BASIS_POINTS, MIN_COMMISSION_RATE_BASIS_POINTS, UPFRONT_TREATMENTS } from './agreements/contingency.js';
import { DAYS_IN_FUTURE_LIMIT, DAYS_IN_PAST_LIMIT } from './agreements/compose.js';
import { GROUP_NAME_MAX, MAX_GROUP_SPAN_DAYS } from './expenses/groups.js';
import { MAX_INSTALLMENTS } from './agreements/schedule.js';
import { isIsoDate, isValidTimezone, PAYMENT_TERMS } from './dates.js';
import { USD_PEGS } from './fx-rates.js';
import { IMPORT_MAX_ROWS } from './import/plan.js';
import { SUPPORTED_CURRENCIES } from './money.js';
import { CLIENT_RELEASE_MAX, CLIENT_RELEASE_PATTERN, TERMS_VERSION_PATTERN } from './legal.js';
import { ITEM_STATUSES } from './agreements/status.js';
import { MAX_BILLING_DAY } from './retainers/schedule.js';
import { PRICING_BASES, VAT_TREATMENTS } from './vat.js';
import { CREDIT_REASON_CODES } from './payments/credit.js';
import { VERDICT_PROFILE_KINDS, VERDICT_TOTAL_LABELS } from './summaries/verdict.js';
import { OPERATOR_LIST_DEFAULT_LIMIT, OPERATOR_LIST_MAX_LIMIT } from './operator/account-list.js';
import { CATEGORY_GROUP_KEYS } from './expenses/category-groups.js';
import { TEMPLATE_KEYS } from './expenses/templates.js';
import { GET_STARTED_STEP_IDS } from './get-started/steps.js';
import { SITE_AI_SOURCES, SITE_CAMPAIGNS, SITE_FROM, SITE_LANGS, SITE_REF_KINDS, SITE_TOOLS } from './analytics/site-acquisition.js';
import { BEFORE_COUNTRY_KNOWN } from './jurisdictions/index.js';

/**
 * Wire schemas. These are the OpenAPI components; every route references
 * them so the committed openapi.yaml is generated, never hand-edited.
 */

export const ErrorEnvelopeSchema = z
  .object({
    error: z.object({
      // An extensible enum (release-gate BC-2, Nov 18): new codes are additive and
      // clients must treat an unknown one as a generic error, so the spec lists
      // today's codes in x-extensible-enum instead of a closed `enum`.
      code: z.string().openapi({
        'x-extensible-enum': Object.keys(ERROR_CODES),
        description: 'One of x-extensible-enum. New codes are added without notice; treat an unknown code as a generic error for its HTTP status.',
      }),
      message: z.string(),
      details: z.unknown().optional(),
      requestId: z.string(),
    }),
  })
  .openapi('ErrorEnvelope');

/** MUT-2861: a business's name per language; a language it filled none in is left out. Since 1.715.0-mut2861. */
export const BusinessNamesSchema = z.object({ ar: z.string().optional(), he: z.string().optional(), en: z.string().optional() }).openapi('BusinessNames');

export const ScopeSchema = z.enum(SCOPES).openapi('Scope');
export const CurrencySchema = z.enum(SUPPORTED_CURRENCIES).openapi('Currency');

export const OrganizationSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    slug: z.string(),
    defaultCurrency: CurrencySchema,
    timezone: z.string(),
    /** MUT-120: the owning user on their built-in personal profile; null on every other organization. */
    personalOwnerUserId: z.string().uuid().nullable(),
    /** MUT-182: the user who owns this profile (their personal one or one they created); null on an operator firm. An owned profile is never keyed or bound; MUT-373: an owned Business profile may have co-owners besides this creator (OWNER members). */
    ownerUserId: z.string().uuid().nullable(),
    /** MUT-182: PERSONAL or BUSINESS on an owned profile; null on an operator-provisioned organization. */
    profileType: z.enum(['PERSONAL', 'BUSINESS']).nullable(),
    createdAt: z.string().datetime(),
  })
  .openapi('Organization');

/** MUT-300 (ADR-099): the organization as the admin routes answer it. MUT-960 removed its firm block (the flag is retired). */
export const AdminOrganizationSchema = OrganizationSchema.extend({
  /** MUT-2651 (ADR-792): the named owner of a firm nobody created; null on every profile a person created, and on a firm still without one. */
  firmOwnerUserId: z.string().uuid().nullable(),
}).openapi('AdminOrganization');

/** MUT-300 (ADR-099): a member's role in a firm. Read only while the organization's firm features are on. */
export const MembershipRoleSchema = z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']).openapi('MembershipRole');

/** MUT-300: one member as the operator sees them on the organization detail. */
export const OrganizationMemberSchema = z
  .object({ userId: z.string().uuid(), email: z.string(), role: MembershipRoleSchema })
  .openapi('OrganizationMember');

/**
 * MUT-300 (eng review D4), MUT-960: the admin team switch (scripts and QA seeds), named `firmEnabled` from the retired
 * firm flag. On an owned Business profile it grants or revokes the owner's `team_access`; `ownerUserIds` names an
 * operator firm's owners (at least one, each already a member; 422 without) and is ignored on an owned profile.
 */
export const UpdateOrganizationRequestSchema = z
  .union([
    z.object({ firmEnabled: z.literal(true), ownerUserIds: z.array(z.string().uuid()).max(50).optional() }).strict(),
    z.object({ firmEnabled: z.literal(false) }).strict(),
  ])
  .openapi('UpdateOrganizationRequest');

export const OrganizationResponseSchema = z.object({ organization: AdminOrganizationSchema }).openapi('OrganizationResponse');

/** MUT-1881, MUT-1750: the partner apps this core hosts (platform/partner-apps.ts). External references carry any provider (ProviderSchema); only Malafat has entities to link today. */
export const IntegrationProviderSchema = z.enum(INTEGRATION_PROVIDERS).openapi('IntegrationProvider', { description: 'The partner app: MALAFAT, MTHOOL (HR; since MUT-1881), SONDOK (points of sale; since 1.527.0-mut1750, 404 while PARTNER_APPS is off) or DOCS (Makhzan, document requests; since 1.578.0-mut1843).' });

/** Never includes the secret or its hash. */
export const ApiKeySummarySchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    environment: z.enum(['live', 'test']),
    /** `mut_live_a9f3…c41d` — safe to display. */
    masked: z.string(),
    scopes: z.array(ScopeSchema),
    createdAt: z.string().datetime(),
    lastUsedAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime().nullable(),
    revokedAt: z.string().datetime().nullable(),
  })
  .openapi('ApiKeySummary');

/** MUT-1750: the key as the operator sees it, with the partner app it belongs to. The app's own answers keep ApiKeySummary. */
export const AdminApiKeySummarySchema = ApiKeySummarySchema.extend({ provider: IntegrationProviderSchema }).openapi('AdminApiKeySummary');


export const IntegrationSchema = z
  .object({
    id: z.string().uuid(),
    provider: IntegrationProviderSchema,
    externalTenantId: z.string(),
    displayName: z.string(),
    status: z.enum(['CONNECTED', 'DISCONNECTED']),
    connectedAt: z.string().datetime(),
    disconnectedAt: z.string().datetime().nullable(),
  })
  .openapi('Integration');

export const IntegrationStatusResponseSchema = z
  .object({
    organization: OrganizationSchema,
    apiKey: ApiKeySummarySchema,
    /** Scopes Malafat needs for the full Money experience, and which of them this key lacks. */
    requiredScopes: z.array(ScopeSchema),
    missingScopes: z.array(ScopeSchema),
    /** MUT-717: scopes Malafat uses when held (expenses:read, to show a firm’s costs); never required. */
    optionalScopes: z.array(ScopeSchema),
    missingOptionalScopes: z.array(ScopeSchema),
    integration: IntegrationSchema.nullable(),
    /** MUT-1899 (ADR-662 d7): MTB3A owns this firm's money (the operator's switch): read and write the client's financial fields here, follow `customer.changed` / `matter.created`. Since 1.480.0-mut1899. */
    moneyInMtb3a: z.boolean(),
    server: z.object({ version: z.string(), apiVersion: z.literal('v1'), time: z.string().datetime() }),
  })
  .openapi('IntegrationStatusResponse');

export const BindIntegrationRequestSchema = z
  .object({
    provider: IntegrationProviderSchema,
    /** The calling system's own tenant identifier. Stable; never a hostname. */
    externalTenantId: z.string().min(1).max(128),
    displayName: z.string().min(1).max(200),
  })
  .openapi('BindIntegrationRequest');

export const BindIntegrationResponseSchema = z
  .object({
    integration: IntegrationSchema,
    /** false when the same tenant was already connected (idempotent re-bind). */
    created: z.boolean(),
  })
  .openapi('BindIntegrationResponse');

/** MUT-2612 (ADR-793): where one matter opens in Malafat. */
export const MatterLinkRequestSchema = z
  .object({
    template: z
      .string()
      .max(2048)
      .refine((t) => t.startsWith('https://') && t.includes('{id}'), { message: 'An https address holding {id}' })
      .nullable()
      .openapi({ description: 'https, with `{id}` where your own matter id (the project’s externalReference.externalId) goes; null removes it.' }),
  })
  .openapi('MatterLinkRequest');
export const MatterLinkResponseSchema = z.object({ template: z.string().nullable() }).openapi('MatterLinkResponse');

/** MAL-2041: a Malafat firm's main name, as the owner's rename takes it (`SetupChangeName.name`). */
export const FirmNameRequestSchema = z.object({ name: z.string().trim().min(1).max(200) }).strict().openapi('FirmNameRequest');
export const FirmNameResponseSchema = z.object({ name: z.string(), changed: z.boolean() }).openapi('FirmNameResponse');

export const DisconnectIntegrationResponseSchema = z
  .object({
    integration: IntegrationSchema,
    /** The calling key is revoked as part of disconnecting (plan §10.4). */
    apiKeyRevoked: z.literal(true),
  })
  .openapi('DisconnectIntegrationResponse');

export const HealthSchema = z
  .object({
    status: z.literal('ok'),
    version: z.string(),
    time: z.string().datetime(),
    /** MUT-148: whether this instance reports errors to Sentry (ADR-091). */
    errorReporting: z.enum(['on', 'off']),
  })
  .openapi('Health');

export const ReadySchema = z
  .object({ status: z.enum(['ready', 'not_ready']), checks: z.object({ database: z.enum(['ok', 'failed']) }) })
  .openapi('Ready');

// ---- App association (MUT-111) ---------------------------------------------

export const AppleAppSiteAssociationSchema = z
  .object({
    applinks: z.object({
      details: z.array(
        z.object({
          appID: z.string(),
          paths: z.array(z.string()),
        }),
      ),
    }),
    webcredentials: z.object({ apps: z.array(z.string()) }),
  })
  .openapi('AppleAppSiteAssociation');

export const AndroidAssetLinksSchema = z
  .array(
    z.object({
      relation: z.array(z.string()),
      target: z.object({
        namespace: z.literal('android_app'),
        package_name: z.string(),
        sha256_cert_fingerprints: z.array(z.string()),
      }),
    }),
  )
  .openapi('AndroidAssetLinks');

// ---- Admin (operator) -------------------------------------------------------

export const CreateOrganizationRequestSchema = z
  .object({
    name: z.string().min(1).max(200),
    slug: z
      .string()
      .regex(/^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])?$/, 'lowercase letters, digits and hyphens')
      .optional(),
    defaultCurrency: CurrencySchema,
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }),
    ownerEmail: z.string().email().optional().openapi({ description: 'MUT-2651 (ADR-792): the active account that owns the new firm. Required: without it 422 reason OWNER_REQUIRED, and an address with no active account is 422 reason OWNER_NOT_FOUND. The person joins as OWNER. Since 1.627.0-mut2651.' }),
  })
  .openapi('CreateOrganizationRequest');

export const CreateApiKeyRequestSchema = z
  .object({
    name: z.string().min(1).max(200),
    provider: IntegrationProviderSchema.optional().openapi({ description: 'The partner app the key is for: name it. Left out = MALAFAT, as before 1.527.0-mut1750, and only then may the key also hold `people:*`. The key binds, reads and ends only this app’s connection, and holds only scopes of the app’s `apiKey` set (`x-partner-scopes`).' }),
    scopes: z.array(ScopeSchema).min(1),
    expiresAt: z.string().datetime().nullable().optional(),
  })
  .openapi('CreateApiKeyRequest');

export const CreateApiKeyResponseSchema = z
  .object({
    apiKey: AdminApiKeySummarySchema,
    /** Shown exactly once. The service cannot reproduce it. */
    secret: z.string(),
  })
  .openapi('CreateApiKeyResponse');

export const RevokeApiKeyRequestSchema = z
  .object({ reason: z.string().min(1).max(500) })
  .openapi('RevokeApiKeyRequest');

export const OrganizationDetailSchema = z
  .object({
    organization: AdminOrganizationSchema,
    apiKeys: z.array(AdminApiKeySummarySchema),
    integrations: z.array(IntegrationSchema),
    /** MUT-300: everyone with access, oldest membership first, with their firm role. Additive since 1.41.0-mut300. */
    members: z.array(OrganizationMemberSchema),
  })
  .openapi('OrganizationDetail');

export const AuditEventSchema = z
  .object({
    id: z.string().uuid(),
    // MUT-1176: DEVICE, a partner app's paired device (actorId = the device id). Additive since 1.534.0-mut1176.
    // MUT-992/993: GUEST_LINK, an employee uploading through an upload link (actorId = the link id). Additive since 1.271.0-mut992.
    actorType: z.enum(['API_KEY', 'ADMIN', 'SYSTEM', 'USER', 'GUEST_LINK', 'DEVICE']),
    actorId: z.string().nullable(),
    action: z.string(),
    entityType: z.string(),
    entityId: z.string().nullable(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    requestId: z.string().nullable(),
    createdAt: z.string().datetime(),
  })
  .openapi('AuditEvent');

export const AuditListSchema = z.object({ events: z.array(AuditEventSchema) }).openapi('AuditList');

// ---- MUT-358 (ADR-160): operator billing ------------------------------------

/**
 * MUT-702 (ADR-275): the tiers a profile can be entitled by. SOLO, BUSINESS and FIRM are the plans on sale (Solo < Business
 * < Firm); FREELANCER is legacy (the ₪29 payers and ₪21 founders). Inline everywhere, never a ref: a ref's null is written
 * as `nullable`, which OpenAPI 3.1 ignores. Additive since 1.136.0-mut702.
 */
const ProfilePlanTierSchema = z.enum(['FREELANCER', 'SOLO', 'BUSINESS', 'FIRM']);
/**
 * MUT-1724 (ADR-512 §13.2): what can cover a profile: the profile plans plus ACCOUNTANT (the subscriber's own Business
 * profiles only). Additive since 1.385.0-mut1724.
 */
const CoveringTierSchema = z.enum([...ProfilePlanTierSchema.options, 'ACCOUNTANT']);

/**
 * MUT-731 (ADR-284): the tiers an entitlement can carry: the stored ones plus STARTER, the free fallback plan (never a
 * subscription's or a grant's). Inline everywhere, like ProfilePlanTierSchema. Additive since 1.145.0-mut731.
 */
const EntitledTierSchema = z.enum([...CoveringTierSchema.options, 'STARTER']);
/** MUT-731: what decides an entitlement; STARTER is the free plan (with STARTER_PLAN on). Additive since 1.145.0-mut731. */
const EntitlementSourceSchema = z.enum(['MALAFAT', 'OPERATOR', 'STRIPE', 'TRIAL', 'STARTER', 'NONE']);

/** MUT-565 (ADR-251): ACCOUNTANT is the person's Accountant plan (client books), only ever on a person, never a profile. */
const BillingTierSchema = z.enum(CoveringTierSchema.options).openapi('BillingTier');

/** An operator grant: covers a person's own profiles (`userId`) or one profile (`organizationId`), never both. */
export const EntitlementGrantSchema = z
  .object({
    id: z.string().uuid(),
    userId: z.string().uuid().nullable(),
    organizationId: z.string().uuid().nullable(),
    tier: BillingTierSchema,
    reason: z.string(),
    expiresAt: z.string().datetime().nullable(),
    grantedBy: z.string(),
    createdAt: z.string().datetime(),
    revokedAt: z.string().datetime().nullable(),
    /** MUT-752 (ADR-296): set on a pilot grant (it then always has `expiresAt`). Additive since 1.162.0-mut752. */
    cohort: z.string().nullable(),
    /** MUT-752: the accountant who referred the pilot tester; null otherwise. Additive since 1.162.0-mut752. */
    referredByUserId: z.string().uuid().nullable(),
    /** MUT-1352 (ADR-469): the accountant who gave this trial at set-up; null otherwise. Additive since the MUT-1352 API version. */
    givenByUserId: z.string().uuid().nullable(),
    /** MUT-1275: a pilot's monthly document cap when higher than the plan's; null = the plan's. Additive. */
    documentsPerMonth: z.number().int().nullable(),
  })
  .openapi('EntitlementGrant');

/**
 * MUT-752 (ADR-296): a pilot grant's fields on both create requests. `cohort` (a lowercase slug, it goes to analytics)
 * makes it a pilot: a person's own profiles, not ACCOUNTANT, with an expiry (60 days from now when none is given).
 * `referredByUserId` (the referring accountant) only with `cohort`. Additive since 1.162.0-mut752.
 */
const PilotGrantFields = {
  cohort: z.string().min(1).max(64).optional(),
  referredByUserId: z.string().uuid().optional(),
  /**
   * MUT-777 (ADR-333): the tester said yes, once, to being watched and recorded in later watched sessions (asked when
   * they joined). Only with `cohort`; recorded on the person with this instant (an earlier yes is kept). Additive since
   * 1.214.0-mut777.
   */
  watchConsent: z.boolean().optional(),
};

/** POST /admin/v1/billing/grants: exactly one of userId, userEmail and organizationId. */
export const CreateEntitlementGrantRequestSchema = z
  .object({
    userId: z.string().uuid().optional(),
    userEmail: z.string().min(3).max(320).optional(),
    organizationId: z.string().uuid().optional(),
    tier: BillingTierSchema,
    reason: z.string().trim().min(1).max(200),
    expiresAt: z.string().datetime().optional(),
    ...PilotGrantFields,
    /** MUT-1275: only with `cohort`. */
    documentsPerMonth: z.number().int().min(1).max(LIMIT_MAX).optional(),
  })
  .strict()
  .refine((b) => [b.userId, b.userEmail, b.organizationId].filter((v) => v !== undefined).length === 1, 'exactly one of userId, userEmail, organizationId')
  .openapi('CreateEntitlementGrantRequest');

/** PATCH /admin/v1/billing/grants/{grantId} (MUT-1275): null returns the pilot to the plan's cap. */
export const UpdateEntitlementGrantRequestSchema = z
  .object({ documentsPerMonth: z.number().int().min(1).max(LIMIT_MAX).nullable() })
  .strict()
  .openapi('UpdateEntitlementGrantRequest');

export const EntitlementGrantListSchema = z.object({ grants: z.array(EntitlementGrantSchema) }).openapi('EntitlementGrantList');
export const RevokeEntitlementGrantResponseSchema = z
  .object({ grant: EntitlementGrantSchema, /** false when it was already revoked: nothing changed. */ revoked: z.boolean() })
  .openapi('RevokeEntitlementGrantResponse');

/** One Stripe customer; `userId` is null until linked. */
export const BillingAccountSchema = z
  .object({
    id: z.string().uuid(),
    userId: z.string().uuid().nullable(),
    stripeCustomerId: z.string(),
    country: z.string().nullable(),
    currency: z.string(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('BillingAccount');

/** POST /admin/v1/billing/accounts/link: one of userId and userEmail; `currency` only when the customer is new here. */
export const LinkBillingAccountRequestSchema = z
  .object({
    stripeCustomerId: z.string().regex(/^cus_[A-Za-z0-9]+$/),
    userId: z.string().uuid().optional(),
    userEmail: z.string().min(3).max(320).optional(),
    currency: z.enum(['ILS', 'USD']).optional(),
  })
  .strict()
  .refine((b) => (b.userId === undefined) !== (b.userEmail === undefined), 'exactly one of userId, userEmail')
  .openapi('LinkBillingAccountRequest');

export const LinkBillingAccountResponseSchema = z
  .object({ account: BillingAccountSchema, /** false when this customer was already linked to this person: nothing changed. */ linked: z.boolean() })
  .openapi('LinkBillingAccountResponse');
export const BillingAccountListSchema = z.object({ accounts: z.array(BillingAccountSchema) }).openapi('BillingAccountList');

/** MUT-358's per-profile entitlement, as GET /v1/me reports it (the same fields as HostedProfile.billing). */
const BillingEntitlementSchema = z
  .object({
    state: z.enum(['ACTIVE', 'GRACE', 'READ_ONLY', 'LOCKED']),
    source: EntitlementSourceSchema,
    /** MUT-702: a running trial (and its read-only and locked ends) is BUSINESS from 1.136.0-mut702 (FREELANCER before). */
    tier: EntitledTierSchema.nullable(),
    until: z.string().datetime().nullable(),
    /** MUT-532: READ_ONLY because the person paused their plan; `until` is when it restarts on its own (null: no end set). */
    paused: z.boolean(),
    /** MUT-731: READ_ONLY because the owner is on Starter and keeps another business active. Absent is false. Additive since 1.145.0-mut731. */
    planLimit: z.boolean().optional(),
    /** MUT-2420: READ_ONLY until the owner confirms the business's billing details. On GET /v1/me; absent is false. Since 1.657.0-mut2420. */
    detailsDue: z.boolean().optional(),
    /** MUT-2813: READ_ONLY, and whoever manages the business’s plan opens it again on brmajiyat.com. Every member gets it: show them only that it is read-only. Absent is false. Since 1.683.0-mut2813. */
    onBill: z.boolean().optional(),
  })
  .openapi('BillingEntitlement');

/** MUT-360 review: GET /admin/v1/billing/status, the operator's check before revoking a pilot grant. */
/**
 * MUT-361 (Basel's comment 12278): every profile that resolves READ_ONLY or LOCKED and still has an ACTIVE member. Before
 * the gate goes live the list must be empty (or hold only lapses that are meant), else `billing:grant` each person.
 */
export const BillingUncoveredSchema = z
  .object({
    profiles: z.array(
      z.object({
        organizationId: z.string().uuid(),
        name: z.string(),
        billing: BillingEntitlementSchema,
        people: z.array(z.object({ userId: z.string().uuid(), email: z.string() })),
      }),
    ),
  })
  .openapi('BillingUncovered');

export const BillingStatusSchema = z
  .object({
    user: z.object({ id: z.string().uuid(), email: z.string() }),
    /** The Stripe customer linked to this person (at most one). */
    accounts: z.array(BillingAccountSchema),
    /** Mirrored subscriptions paid by this person or tied to one of their profiles. */
    subscriptions: z.array(
      z.object({
        stripeSubscriptionId: z.string(),
        /** MUT-565: ACCOUNTANT is the person's Accountant plan; it never covers a profile (see `profiles`). */
        tier: BillingTierSchema,
        status: z.string(),
        currentPeriodEnd: z.string().datetime(),
        cancelAtPeriodEnd: z.boolean(),
        organizationId: z.string().uuid().nullable(),
        priceLookupKey: z.string().nullable(),
        /** Null while the paying customer is unlinked. */
        payerUserId: z.string().uuid().nullable(),
      }),
    ),
    /** Each profile the person owns: `billing` as /v1/me reports it, `billingWithoutGrants` with operator grants left out. */
    /**
     * MUT-1102 (ADR-388): `pilotGraceUntil` is set while the profile is in the pilot grace (`billing.source` says OPERATOR
     * on the wire), so `billing:status` can print PILOT_GRACE with its end. Additive since 1.255.0-mut1102.
     */
    profiles: z.array(
      z.object({ id: z.string().uuid(), name: z.string(), billing: BillingEntitlementSchema, billingWithoutGrants: BillingEntitlementSchema, pilotGraceUntil: z.string().datetime().nullable().optional() }),
    ),
    /**
     * MUT-362 (eng review D9): each linked customer's billing country against billing-countries.json. `flagged`: billed
     * outside the consumer countries with no tax ID on the customer, so check it is a business. Null: can't tell
     * (no country from Stripe yet, or Stripe couldn't be asked for tax IDs).
     */
    countryCheck: z.array(
      z.object({
        stripeCustomerId: z.string(),
        country: z.string().nullable(),
        openToConsumers: z.boolean().nullable(),
        taxIds: z.number().int().nullable(),
        flagged: z.boolean().nullable(),
      }),
    ),
  })
  .openapi('BillingStatus');

const CatalogPairSchema = z
  .object({ month: z.number().int().positive(), year: z.number().int().positive() })
  .nullable()
  .openapi({ description: 'Minor units. Null: this currency has no complete pair of GA prices yet, so it is not sold.' });

/** MUT-525 (§2): the launch offer as GET /v1/billing reports it. Amounts in minor units, per currency (ADR-004). */
export const BillingOfferSchema = z
  .object({
    /** The campaign (offers.json `id`), for analytics and `expectedOffer`. */
    id: z.string(),
    percentOff: z.number().positive().max(100),
    /** The last moment a new Checkout gets it: an hour before the coupon's redeem_by (eng review R1). */
    endsAt: z.string().datetime(),
    interval: z.enum(['month', 'year']),
    /** This person gets it: they never had a subscription that took money (D2; MUT-703: an unpaid trial or Checkout doesn't count). */
    eligible: z.boolean(),
    /** The first period's price after the discount; null where that currency isn't sold. */
    firstYear: z.object({ ILS: z.number().int().nonnegative().nullable(), USD: z.number().int().nonnegative().nullable() }),
  })
  .openapi('BillingOffer');

/** MUT-531 (D3): the "switch to yearly and save" line; the saving is the catalog's twelve months less its year. */
export const BillingYearlySwitchSchema = z
  .object({
    /** MUT-703: the subscription's own plan, whose saving this is. Additive since 1.210.0-mut703. */
    plan: z.enum(['freelancer', 'solo', 'business', 'firm']).optional(),
    /** The subscription's own currency. */
    currency: z.enum(['ILS', 'USD']),
    /** Minor units; null when the year saves nothing (the switch is still open, with no line to show). */
    savings: z.number().int().positive().nullable(),
  })
  .openapi('BillingYearlySwitch');

/** MUT-531 (D1): what the switch charges today, Stripe's own proration preview. */
export const YearlySwitchPreviewSchema = z
  .object({
    /** Minor units, tax included where it applies: the year to `renewsOn`, less the unused part of this month. */
    amountDue: z.number().int().nonnegative(),
    currency: z.enum(['ILS', 'USD']),
    /** The yearly list price it renews at, minor units, VAT-exclusive. */
    yearlyAmount: z.number().int().positive(),
    /** When the first yearly period ends: Stripe keeps the person's billing day, so its next anniversary (Stripe's preview). */
    renewsOn: z.string().datetime(),
    /** Send it back with POST so Stripe prorates at the same moment the preview did. */
    prorationDate: z.string().datetime(),
  })
  .openapi('YearlySwitchPreview');

export const YearlySwitchRequestSchema = z
  .object({ prorationDate: z.string().datetime(), expectedAmountDue: z.number().int().nonnegative() })
  .strict()
  .openapi('YearlySwitchRequest');

export const YearlySwitchResultSchema = z
  .object({ renewsOn: z.string().datetime().nullable(), yearlyAmount: z.number().int().positive(), currency: z.enum(['ILS', 'USD']) })
  .openapi('YearlySwitchResult');

/** MUT-532 (D8): Stripe's `cancellation_details.feedback` values, in the order the Why? step lists them. */
const CancellationReasonSchema = z.enum(CANCELLATION_REASONS);

/** MUT-532 (D6, D10, D11): what the cancel flow may offer instead, read when the person presses Cancel plan. */
export const BillingRetentionSchema = z
  .object({
    /** When the plan would end if cancelled: the paid period's end. */
    endsOn: z.string().datetime().nullable(),
    /** Null when a pause isn't open to this plan (monthly list payers, one paid invoice, once in 12 months). */
    pause: z
      .object({
        options: z.array(
          z.object({
            months: z.number().int().min(1).max(3),
            /** The paid period's end: the pause starts then. */
            from: z.string().datetime(),
            /** The cycle boundary billing restarts on, on its own. */
            until: z.string().datetime(),
          }),
        ),
      })
      .nullable(),
    /** Null when the stay offer isn't open (once per person ever, monthly list payers with no discount, a stay coupon running). */
    stayOffer: z
      .object({
        percentOff: z.number().positive().max(100),
        months: z.number().int().positive(),
        currency: z.enum(['ILS', 'USD']),
        /** Minor units: each discounted month, Stripe's rounding. */
        monthlyAmount: z.number().int().nonnegative(),
        /** Minor units: the monthly list price it returns to. */
        listAmount: z.number().int().positive(),
      })
      .nullable(),
  })
  .openapi('BillingRetention');

export const PauseRequestSchema = z
  .object({ months: z.union([z.literal(1), z.literal(2), z.literal(3)]), reason: CancellationReasonSchema })
  .strict()
  .openapi('PauseRequest');

export const PauseResultSchema = z.object({ from: z.string().datetime(), until: z.string().datetime() }).openapi('PauseResult');

export const PauseEndResultSchema = z
  .object({
    /** `cancelled`: a pause still to come, undone; `now`: a running one ended, and a month charged today. */
    resumed: z.enum(['cancelled', 'now']),
    /** For `now`: whether today's charge went through. `failed`: Stripe retries it (the plan shows past due). */
    payment: z.enum(['charged', 'failed', 'needs-action']).nullable(),
    /** For `needs-action`: Stripe's page to approve it (3-D Secure). */
    hostedInvoiceUrl: z.string().url().nullable(),
  })
  .openapi('PauseEndResult');

export const CancellationRequestSchema = z
  .object({ reason: CancellationReasonSchema, comment: z.string().trim().max(CANCELLATION_COMMENT_MAX).optional() })
  .strict()
  .openapi('CancellationRequest');

export const CancellationResultSchema = z.object({ endsOn: z.string().datetime().nullable() }).openapi('CancellationResult');

export const StayOfferRequestSchema = z.object({ reason: CancellationReasonSchema }).strict().openapi('StayOfferRequest');

export const StayOfferResultSchema = z
  .object({ percentOff: z.number().positive().max(100), months: z.number().int().positive(), currency: z.enum(['ILS', 'USD']), monthlyAmount: z.number().int().nonnegative() })
  .openapi('StayOfferResult');

/** MUT-362: Settings › Billing in one read (GET /v1/billing). */
const PerCurrencyAmountSchema = z.object({ ILS: z.number().int().nullable(), USD: z.number().int().nullable() });

/** MUT-534 (D14): minor units per currency, Stripe's arithmetic (the list price less the coupon's amount); null where it isn't sold. */
export const BillingComebackSchema = z
  .object({
    id: z.string(),
    firstMonth: PerCurrencyAmountSchema,
    listMonth: PerCurrencyAmountSchema,
    /** MUT-703: both null when the offer is monthly only (the plans' come-back, §13 Q4). */
    firstYear: PerCurrencyAmountSchema,
    listYear: PerCurrencyAmountSchema,
    /** MUT-703: the plans' coupon's percent off; null for the legacy amount off. Additive since 1.210.0-mut703. */
    percentOff: z.number().positive().max(100).nullable().optional(),
    /** MUT-703: the plan these amounts are for: the one the mail named (the lapsed plan; Solo for a legacy Freelancer lapse), or `freelancer` for the legacy offer. Additive since 1.210.0-mut703. */
    plan: z.enum(['freelancer', 'solo', 'business', 'firm']).optional(),
  })
  .openapi('BillingComeback');

/** MUT-703: a plan's launch offer: its first year after the coupon per currency (Stripe's half-up rounding, ADR-004). */
export const BillingPlanLaunchSchema = z.object({ id: z.string(), firstYear: PerCurrencyAmountSchema }).openapi('BillingPlanLaunch');

/** MUT-1105: a pilot tester's own offer on a plan's yearly price (Checkout applies it; no code to enter). */
export const BillingPlanPilotOfferSchema = z
  .object({ id: z.string(), percentOff: z.number().positive().max(100), endsAt: z.string().datetime() })
  .openapi('BillingPlanPilotOffer');

/** MUT-703: a plan's come-back while it is open to this person; the yearly pair null while it is monthly only. */
export const BillingPlanComebackSchema = z
  .object({ id: z.string(), firstMonth: PerCurrencyAmountSchema, listMonth: PerCurrencyAmountSchema, firstYear: PerCurrencyAmountSchema.nullable(), listYear: PerCurrencyAmountSchema.nullable() })
  .openapi('BillingPlanComeback');

/** MUT-565 (ADR-251): GET /v1/billing `accountantPlan`. */
const BillingAccountantPlanSchema = z
  .object({
    state: z.enum(['NONE', 'ACTIVE', 'GRACE', 'LAPSED']),
    source: z.enum(['OPERATOR', 'STRIPE']).nullable(),
    until: z.string().datetime().nullable(),
    cancelAtPeriodEnd: z.boolean(),
    /** The plan's subscription interval (always `month` at launch); null without a subscription. */
    interval: z.enum(['month', 'year']).nullable(),
    /** The billing account's currency; null with no Stripe customer linked. */
    currency: z.string().nullable(),
    /** The monthly list price per currency, minor units; null where it isn't sellable. */
    catalog: z.object({
      ILS: z.object({ month: z.number().int() }).nullable(),
      USD: z.object({ month: z.number().int() }).nullable(),
    }),
  })
  .openapi('BillingAccountantPlan');

const UsageLimitSchema = z.number().int().nonnegative().nullable().openapi({ description: 'Null: no limit on this plan (Malafat, no plan, legacy Freelancer, or Starter until MUT-731).' });

/** MUT-1013: receipts the AI fallback may read a month (Starter 0). Additive since 1.232.0-mut1013. */
const AiReadsLimitSchema = z.number().int().optional().openapi({ description: 'MUT-1013: AI receipt reads a month, always a hard cap; Starter 18 since MUT-1647 (was 0). Additive since 1.232.0-mut1013.' });
const AiReadsWeekLimitSchema = z.number().int().optional().openapi({ description: 'MUT-1647: AI reads per calendar week (Sunday 00:00 Asia/Jerusalem), a hard cap beside the monthly one; Starter 3, a paid plan its monthly value. Additive since MUT-1647.' });

/** MUT-306: staff seats on a firm (bookkeepers, submitters and their pending invitations; owners never count). Additive since 1.261.0-mut306. */
const MembersLimitSchema = z.number().int().optional().openapi({ description: 'MUT-306: staff seats on a firm (bookkeepers, submitters and pending invitations); owners never count. Firm 5, the others 0. Additive since 1.261.0-mut306.' });

/** MUT-992: active employees per business profile (LIMIT_MAX on every plan while payroll is open to all). */
/** MUT-2007: saved items per business profile (500 on every plan). */
/** MUT-1515 (ADR-743): additive. */
const BudgetLinesLimitSchema = z.number().int().optional().openapi({ description: 'MUT-1515: lines on one budget; 1000000 = unlimited. Additive.' });
const BudgetYearsLimitSchema = z.number().int().optional().openapi({ description: 'MUT-1515: financial years a profile may budget at once: 1 = the current one, 2 = the next one too. Additive.' });
const SavedItemsLimitSchema = z.number().int().optional().openapi({ description: 'MUT-2007: saved items per business profile; 500 on every plan. Additive since 1.477.0-mut2005.' });
const EmployeesLimitSchema = z.number().int().optional().openapi({ description: 'MUT-992: active employees on one business profile (payroll). Every plan 1,000,000 for now. Additive since 1.271.0-mut992.' });

/** MUT-1072: receipts filed from forwarded emails a month (Starter 0). Additive since 1.260.0-mut1072. */
const EmailReceiptsLimitSchema = z.number().int().optional().openapi({ description: 'MUT-1072: receipts filed from forwarded emails a month, a hard cap (over it the email waits); Starter 0. Additive since 1.260.0-mut1072.' });
const AccountantMessagesLimitSchema = z.number().int().optional().openapi({ description: 'MUT-981: client books an accountant\'s messages reach a month, a hard cap. Additive since 1.266.0-mut981.' });
const DocumentSmsLimitSchema = z.number().int().optional().openapi({ description: 'MUT-1436: issued documents sent by SMS a month, a hard cap (0 = not on the plan). Additive since 1.357.0-mut1436.' });

/** MUT-950: one plan's limits (businesses and partners are counts, the others are per Asia/Jerusalem month). */
export const PlanLimitsSchema = z
  .object({ businesses: z.number().int(), partners: z.number().int(), documentsPerMonth: z.number().int(), scansPerMonth: z.number().int(), aiReadsPerMonth: AiReadsLimitSchema, aiReadsPerWeek: AiReadsWeekLimitSchema, emailReceiptsPerMonth: EmailReceiptsLimitSchema, accountantMessagesPerMonth: AccountantMessagesLimitSchema, documentSmsPerMonth: DocumentSmsLimitSchema, members: MembersLimitSchema, employees: EmployeesLimitSchema, savedItemsMax: SavedItemsLimitSchema, budgetLinesMax: BudgetLinesLimitSchema, budgetYears: BudgetYearsLimitSchema })
  .openapi('PlanLimits');

/** MUT-950: a change to the person's own plan, announced since they last saw one. An increase is a congratulations, a decrease a notice. */
export const PlanNoticeSchema = z
  .object({
    field: z.enum(['businesses', 'partners', 'documentsPerMonth', 'scansPerMonth', 'aiReadsPerMonth', 'aiReadsPerWeek', 'emailReceiptsPerMonth', 'accountantMessagesPerMonth', 'documentSmsPerMonth', 'members', 'employees', 'savedItemsMax', 'budgetLinesMax', 'budgetYears']),
    from: z.number().int(),
    to: z.number().int(),
    direction: z.enum(['increase', 'decrease']),
    effectiveFrom: z.string().datetime().openapi({ description: 'Now for an increase; the first of the next Asia/Jerusalem month for a decrease.' }),
    announcedAt: z.string().datetime().openapi({ description: 'Send the latest one back as `through` to POST /v1/billing/plan-limits-seen.' }),
  })
  .openapi('PlanNotice');

/** MUT-735 (ADR-281): this Asia/Jerusalem month's usage against the payer's plan. */
export const BillingUsageSchema = z
  .object({
    month: z.string().openapi({ example: '2026-12', description: 'The Asia/Jerusalem calendar month (YYYY-MM).' }),
    resetsOn: z.string().openapi({ example: '2027-01-01', description: 'The day the monthly meters start again.' }),
    plan: z.enum(['starter', 'solo', 'business', 'firm', 'accountant', 'freelancer', 'malafat', 'none']).openapi({ description: 'The plan the limits are read from: the payer’s (`none` when nothing covers them). `accountant` since 1.385.0-mut1724.' }),
    meters: z.array(
      z.object({
        meter: z.enum(['documents', 'scans']),
        used: z.number().int().nonnegative(),
        limit: UsageLimitSchema,
        level: z.enum(['ok', 'near', 'nudge', 'at_cap']).openapi({ description: 'near from 80% of the limit, nudge from 90%, at_cap at it; ok with no limit.' }),
        graceUntil: z.string().datetime().nullable().optional().openapi({ description: 'MUT-733: the over-cap gift lifts this meter’s cap until this instant (the 1st of the next Jerusalem month); absent otherwise. `limit` stays the plan’s.' }),
      }),
    ),
    businesses: z.object({ used: z.number().int().nonnegative(), limit: UsageLimitSchema }).openapi({ description: 'Business profiles the person created (the personal one never counts).' }),
    partners: z.object({ limit: UsageLimitSchema }).openapi({ description: 'Partners allowed on each business profile.' }),
    /** MUT-733 (ADR-293): the once-ever over-cap gift can still be taken (PAID_HARD_CAPS on, Solo or Business). Additive since 1.159.0-mut733. */
    gift: z.object({ available: z.boolean() }).optional(),
  })
  .openapi('BillingUsage');

/** MUT-702 Part B (ADR-288): the billing address, asked only when paying. Free text; the country is ISO 3166-1 alpha-2. */
export const BillingAddressSchema = z
  .object({
    country: z.string().regex(/^[A-Z]{2}$/),
    line1: z.string().trim().min(1).max(200),
    city: z.string().trim().min(1).max(200),
    postalCode: z.string().trim().min(1).max(200),
  })
  .strict()
  .openapi('BillingAddress');

/** MUT-702 Part B (ADR-288): one plan on sale, its live list prices (minor units, before tax) and its limits. */
export const BillingPlanSchema = z
  .object({
    plan: z.enum(['solo', 'business', 'firm']),
    onSale: z.boolean().openapi({ description: 'MUT-2630: false for a closed plan (Business, Firm), listed so an old holder reads it.' }),
    catalog: z.object({ ILS: CatalogPairSchema, USD: CatalogPairSchema }),
    limits: PlanLimitsSchema,
    /**
     * MUT-703: the launch offer on this plan's yearly price while its coupon runs (whether this person gets it is
     * `offer.eligible`); null otherwise. Additive since 1.210.0-mut703.
     */
    launch: BillingPlanLaunchSchema.nullable().optional(),
    /** MUT-703: the come-back on this plan while it is open to this person; null otherwise. Additive since 1.210.0-mut703. */
    comeback: BillingPlanComebackSchema.nullable().optional(),
    /**
     * MUT-1105 (ADR-388, PILOT_END on): a pilot tester's own offer on this plan's yearly price, open until their pilot's
     * end − 1 h (`endsAt`); null for anyone else or once it has closed; absent with PILOT_END off. While it is open,
     * `launch` and `offer` carry it too (one discount: the pilot's wins), so a client that shows the launch shows it.
     * Additive since 1.258.0-mut1105.
     */
    pilotOffer: BillingPlanPilotOfferSchema.nullable().optional(),
  })
  .openapi('BillingPlan');

/**
 * MUT-1102 (epic MUT-1101, ADR-388, plan T4): where a pilot stands, on Asia/Jerusalem days. d30/d14/d7/d1: days left
 * (≤ 30, ≤ 14, ≤ 7, 1); `end`: the last day; `grace`: the 7 days after it (the grant's tier is kept); `grace_over`:
 * after the grace. Clients show an unknown value as no stage.
 */
const PilotStageSchema = z.enum(['d30', 'd14', 'd7', 'd1', 'end', 'grace', 'grace_over']).openapi('PilotStage');

/**
 * MUT-752 (ADR-296): the free pilot a person is on: a live operator grant with a cohort, while they don't pay. `endsAt`
 * is the grant's expiry (then the normal order: Starter with STARTER_PLAN on, else read-only). `plans`: Solo, Business
 * and Firm with the monthly price (minor units, before VAT) and their limits. MUT-761: while plans are on sale the price
 * is the catalog's (the one `plans[]` sells) and `pricesExpected` is false; otherwise the server's prices file, marked
 * Expected (`pricesExpected` true), and empty when that file is missing or malformed. Additive since 1.162.0-mut752.
 */
export const BillingPilotSchema = z
  .object({
    cohort: z.string(),
    /** MUT-758 (ADR-298): the person's first pilot grant (an extension keeps it). Additive since 1.210.0-mut703. */
    startedAt: z.string().datetime().optional(),
    endsAt: z.string().datetime(),
    welcomeSeenAt: z.string().datetime().nullable(),
    /**
     * MUT-758: the person's first scan and first issued document (any type) as the payer, from the usage events; null =
     * not yet. Web and phone send `pilot_first_scan_saved` / `pilot_first_invoice_issued` once, when these were null.
     * Additive since 1.210.0-mut703.
     */
    firstScanAt: z.string().datetime().nullable().optional(),
    firstInvoiceAt: z.string().datetime().nullable().optional(),
    /** MUT-777 (ADR-333): the tester's yes to watched sessions, and when; null = not asked or no. Additive since 1.214.0-mut777. */
    watchConsentAt: z.string().datetime().nullable().optional(),
    pricesExpected: z.boolean(),
    /**
     * MUT-1102 (ADR-388): the countdown stage (d30, d14, d7, d1, end); null more than 30 days out, or for a stage longer
     * than the grant had when it was created (a short extension never says "30 days"). Absent while PILOT_END is off.
     * Additive since 1.255.0-mut1102.
     */
    stage: PilotStageSchema.nullable().optional(),
    plans: z.array(
      z.object({
        plan: z.enum(['solo', 'business', 'firm']),
        expectedMonthly: PerCurrencyAmountSchema,
        limits: z.object({ businesses: z.number().int(), partners: z.number().int(), documentsPerMonth: z.number().int(), scansPerMonth: z.number().int(), aiReadsPerMonth: AiReadsLimitSchema, aiReadsPerWeek: AiReadsWeekLimitSchema, emailReceiptsPerMonth: EmailReceiptsLimitSchema, accountantMessagesPerMonth: AccountantMessagesLimitSchema, documentSmsPerMonth: DocumentSmsLimitSchema, members: MembersLimitSchema, employees: EmployeesLimitSchema, savedItemsMax: SavedItemsLimitSchema, budgetLinesMax: BudgetLinesLimitSchema, budgetYears: BudgetYearsLimitSchema }),
      }),
    ),
  })
  .openapi('BillingPilot');

/**
 * MUT-753 (ADR-330): the pilot that ended (expired or revoked) within the last 30 days, while no pilot runs, no other
 * operator grant covers the person and they don't pay; else null. Billing's end state. Additive since 1.213.0-mut753.
 */
export const BillingPilotEndedSchema = z
  .object({
    cohort: z.string(),
    endedAt: z.string().datetime(),
    /**
     * MUT-1102 (ADR-388): a pilot that ended by expiry keeps its tier until this instant (23:59:59 Asia/Jerusalem, 7
     * days after the last day); `billing.source` still says OPERATOR meanwhile. Absent for a revoked pilot (no grace)
     * and while PILOT_END is off. Additive since 1.255.0-mut1102.
     */
    graceEndsAt: z.string().datetime().optional(),
    /** MUT-1102: `grace` until `graceEndsAt`, then `grace_over`. Absent like `graceEndsAt`. Additive since 1.255.0-mut1102. */
    stage: PilotStageSchema.nullable().optional(),
    /**
     * MUT-1215 (ADR-440): with PILOT_END on, once the grace is over (`stage` grace_over): when a client first saw it, else
     * null. A client that reads null sends `pilot_dropped_to_starter` and calls POST /v1/billing/pilot-dropped-seen, which
     * says whether it was the first. Absent before the grace ends, for a revoked pilot and while PILOT_END is off.
     */
    droppedSeenAt: z.string().datetime().nullable().optional(),
  })
  .openapi('BillingPilotEnded');

/**
 * MUT-1103 (epic MUT-1101, ADR-388): what the tester recorded during their pilot, counted once, and an estimate of the
 * time it saved (`minutesSaved`, rounded down; the formula and its inputs are in ADR-388). `from` is the pilot's start,
 * `to` now or the pilot's end. `rows` are the eleven counted things, zeros included, each with the seconds the estimate
 * credits per item. `starterDrops` lists only what the tester used beyond Starter's limits. Present with PILOT_END on,
 * while `pilot` or `pilotEnded` is. Additive since 1.257.0-mut1103.
 */
export const BillingPilotRecapSchema = z
  .object({
    from: z.string().datetime(),
    to: z.string().datetime(),
    transactions: z.number().int().min(0),
    allocationNumbers: z.number().int().min(0),
    minutesSaved: z.number().int().min(0),
    rows: z.array(
      z.object({
        key: z.enum(['receipts', 'ai_reads', 'allocation_api', 'supplier_allocation', 'documents', 'entries', 'quick_capture', 'payment_matches', 'conversions', 'statements_read', 'links_sent']),
        count: z.number().int().min(0),
        savedSeconds: z.number().int().min(0),
      }),
    ),
    starterDrops: z.array(
      z.object({ key: z.enum(['businesses', 'partners', 'documents', 'scans', 'ai_reads', 'allocation_api']), used: z.number().int().min(0), starterCap: z.number().int().min(0) }),
    ),
  })
  .openapi('BillingPilotRecap');

/**
 * MUT-1215 (ADR-440): a co-owner's view of the creator's pilot (they have no grant of their own): the recap over the
 * businesses the two share, the cohort, the pilot's end and its stage. No Starter drops (those are the creator's meters).
 */
export const BillingSharedPilotRecapSchema = BillingPilotRecapSchema.extend({
  cohort: z.string(),
  endsAt: z.string().datetime(),
  stage: PilotStageSchema.nullable(),
}).openapi('BillingSharedPilotRecap');

/** MUT-1215: the answer to the first sight of the grace's end: `first` is true for exactly one call. */
export const PilotDroppedSeenSchema = z.object({ droppedSeenAt: z.string().datetime().nullable(), first: z.boolean() }).openapi('PilotDroppedSeen');

export const PilotWelcomeSeenSchema = z.object({ welcomeSeenAt: z.string().datetime() }).openapi('PilotWelcomeSeen');

/** MUT-777 (ADR-333): the tester's yes to watched sessions, as recorded (the first one kept). */
export const PilotWatchConsentSchema = z.object({ watchConsentAt: z.string().datetime() }).openapi('PilotWatchConsent');

export const BillingOverviewSchema = z
  .object({
    /** False on a server without Stripe keys: the portal shows "Subscriptions open soon" (design review DR5). */
    configured: z.boolean(),
    /** ADR-811 (PAYMENTS_OPEN): false while nobody can pay: no prices, and no door here takes a card. Absent = a server from before the setting. Additive since 1.663.0-mut2630. */
    paymentsOpen: z.boolean().optional(),
    /** The subscription Billing shows: the most current open one (live first), else the latest that ended; null if none. */
    subscription: z
      .object({
        tier: ProfilePlanTierSchema,
        status: z.string(),
        interval: z.enum(['month', 'year']).nullable(),
        currency: z.string(),
        currentPeriodEnd: z.string().datetime(),
        cancelAtPeriodEnd: z.boolean(),
        /** MUT-525 DD3: on a GA list price (`freelancer_list_*`), so it renews at the catalog's amount; false for a founder price. */
        renewsAtListPrice: z.boolean(),
        /** MUT-525 DD10b: the launch offer the subscription's Checkout carried. */
        offer: z
          .object({ id: z.string(), kind: z.enum(['launch', 'comeback']).openapi({ description: 'MUT-534: which offer the Checkout carried. Additive since 1.99.0-mut534.' }) })
          .nullable(),
        /**
         * MUT-532: a pause, as the mirror holds it: from the paid period's end (`from`) until billing restarts on its own
         * (`until`; null: no end set). Before `from` it is booked; from then the records are read-only. Null: none.
         */
        pause: z.object({ from: z.string().datetime(), until: z.string().datetime().nullable() }).nullable(),
      })
      .nullable(),
    /** A Stripe customer is linked to this person, so the Customer Portal can open. */
    canManage: z.boolean(),
    /** The free trial (14 days, then read-only until day 30, then locked); null for an account that never had one. */
    trial: z.object({ startedAt: z.string().datetime(), endsAt: z.string().datetime(), lockAt: z.string().datetime() }).nullable(),
    catalog: z.object({ ILS: CatalogPairSchema, USD: CatalogPairSchema }),
    /** billing-countries.json: where a person may buy without a tax ID, and where a business types its number. */
    countries: z.object({
      consumer: z.array(z.string()),
      /** MUT-418 (D11): every country is open to a person (billing-countries.json "*"); `consumer` is then empty. */
      consumerEverywhere: z.boolean(),
      customTaxId: z.array(z.string()),
    }),
    /** The profiles a payment would cover: the ones the person created (a co-owner's shared profile is its creator's, TD-193). */
    coveredProfileIds: z.array(z.string().uuid()),
    /** MUT-525: the launch offer while its Stripe coupon runs; null otherwise (eng review finding 2: a union, never a nullable component). */
    offer: z.union([BillingOfferSchema, z.null()]),
    /** MUT-531: the switch to yearly, once the shown subscription may switch (a monthly list price, 2 paid invoices); else null. */
    yearlySwitch: z.union([BillingYearlySwitchSchema, z.null()]),
    /** MUT-534: the come-back offer once the come-back mail offered it and the person still may have it; else null. Additive since 1.99.0-mut534. */
    comeback: z.union([BillingComebackSchema, z.null()]),
    /**
     * MUT-565 (ADR-251): the person's Accountant plan and its monthly price per currency (`catalog`, from Stripe, cached
     * 10 minutes; a currency without a sellable price is null). Null where accountant access is off. `subscription`
     * above is never the Accountant plan. Additive since 1.108.0-mut565.
     */
    accountantPlan: z.union([BillingAccountantPlanSchema, z.null()]),
    /**
     * MUT-702 (ADR-275): the person's plan, from their own profiles' entitlements (an operator grant, a subscription or the
     * running trial, which is business): the highest-ranked one that covers any of them. `freelancer` is the legacy plan.
     * Null when nothing covers them (lapsed, read-only, locked, or only Malafat). Additive since 1.136.0-mut702.
     */
    currentPlan: z.enum(['starter', 'solo', 'business', 'firm', 'accountant', 'freelancer']).nullable(),
    /** MUT-735 (ADR-281). Additive since 1.142.0-mut735. */
    usage: BillingUsageSchema,
    /**
     * MUT-2630: there while a plan is bought for one business on its bill page, never for the whole person: why
     * POST /v1/billing/checkout-session is refused for this one. Absent: that Checkout sells. Additive since 1.661.0-mut2630.
     */
    planRefusal: z.enum(['CONNECT_BARMAJIYAT_FIRST', 'BUSINESS_FIRST', 'BILLED_PER_BUSINESS']).optional(),
    /** MUT-950: changes to the person's plan since they last saw one, oldest first (empty: nothing to show). Additive since 1.226.0-mut950. */
    planNotices: z.array(PlanNoticeSchema).optional(),
    /**
     * MUT-731 (ADR-284): the free plan. `chosenAt`: when the person chose "Continue free on Starter" (null: never).
     * `canContinueFree`: they are read-only after cancelling a paid plan and may move to Starter now (POST
     * /v1/billing/starter). Null where Starter is off. Additive since 1.145.0-mut731.
     */
    starter: z.union([z.object({ chosenAt: z.string().datetime().nullable(), canContinueFree: z.boolean() }), z.null()]).optional(),
    /**
     * MUT-731 (Basel Q5): on Starter with more businesses than it keeps active: the cap, the chosen one(s) and the
     * read-only rest (`mustChoose` until they pick). Null otherwise. Additive since 1.145.0-mut731.
     */
    activeBusinesses: z
      .union([z.object({ cap: z.number().int(), active: z.array(z.string().uuid()), readOnly: z.array(z.string().uuid()), mustChoose: z.boolean() }), z.null()])
      .optional(),
    /**
     * MUT-702 Part B (ADR-288): the plans on sale, cheapest first, with their live prices (a currency without both prices
     * is null) and limits. Empty while PLAN_CHECKOUT is off or Stripe can't be asked. Additive since 1.146.0-mut702b.
     */
    plans: z.array(BillingPlanSchema).optional(),
    /** MUT-702 Part B: the address saved on the person's billing account, to prefill the form; null with none. Additive since 1.146.0-mut702b. */
    billingAddress: z.union([BillingAddressSchema, z.null()]).optional(),
    /**
     * MUT-750 (ADR-290): Israel's entry of `vatRates`, or null while Israel's tax is off (Israel is then sold with no
     * VAT added). Kept for portals opened before `vatRates`. Additive since 1.156.0-mut750.
     */
    vatRate: z.union([z.object({ country: z.literal('IL'), percent: z.number() }), z.null()]).optional(),
    /**
     * MUT-2740 (ADR-809): the tax we add on top of the list price, by billing-address country, so the plan picker shows
     * price, VAT and total with no rate written in a client; Stripe rounds per line half-up in minor units (3900 at 18%
     * → 702). Empty when no country's tax is on. A country not listed: show the price alone. Additive since 1.659.0-mut2740.
     */
    vatRates: z.array(z.object({ country: z.string().length(2), percent: z.number() })).optional(),
    /**
     * MUT-734 (ADR-291): a downgrade or move to Starter waiting for the period end (Undo: DELETE /v1/billing/plan-change),
     * else null. Additive since 1.157.0-mut734.
     */
    scheduledChange: z.union([z.object({ plan: z.string(), at: z.string().datetime(), kind: z.enum(['UPGRADE', 'DOWNGRADE', 'TO_STARTER']) }), z.null()]).optional(),
    /** MUT-734: an upgrade waiting for the bank's approval (3-D Secure), else null. Additive since 1.157.0-mut734. */
    pendingChange: z.union([z.object({ plan: z.string(), since: z.string().datetime() }), z.null()]).optional(),
    /** MUT-734: where the person may move from the plan they pay for (both empty when no change is possible now). Additive since 1.157.0-mut734. */
    planChange: z.object({ canUpgradeTo: z.array(z.string()), canDowngradeTo: z.array(z.string()) }).optional(),
    /** MUT-752 (ADR-296): the free pilot, else null. Additive since 1.162.0-mut752. */
    pilot: z.union([BillingPilotSchema, z.null()]).optional(),
    /** MUT-753 (ADR-330): the pilot that ended lately, else null. Additive since 1.213.0-mut753. */
    pilotEnded: z.union([BillingPilotEndedSchema, z.null()]).optional(),
    /**
     * MUT-1352 (ADR-469): a free trial an accountant gave after the pilot (a chosen plan, no cohort) while it covers the
     * person and they don't pay; else null. A trial given in the pilot is a pilot and shows as `pilot`. `lastDay` is the
     * last covered day (Asia/Jerusalem). Additive since 1.324.0-mut1352.
     */
    accountantTrial: z
      .union([
        z.object({
          plan: z.enum(['SOLO', 'BUSINESS', 'FIRM']),
          startDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          lastDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
          endsAt: z.string().datetime(),
          givenBy: z.object({ name: z.string() }).nullable(),
        }),
        z.null(),
      ])
      .optional(),
    /** MUT-1103 (ADR-388): the pilot's recap while `pilot` or `pilotEnded` is shown (PILOT_END on); else null or absent. Additive since 1.257.0-mut1103. */
    pilotRecap: z.union([BillingPilotRecapSchema, z.null()]).optional(),
    /** MUT-1215 (ADR-440): a co-owner's recap of the creator's pilot (PILOT_END on; null for anyone else or a creator, whose `pilotRecap` is the own). Additive since 1.301.0-mut1215. */
    sharedPilotRecap: z.union([BillingSharedPilotRecapSchema, z.null()]).optional(),
  })
  .openapi('BillingOverview');

const ReturnPathSchema = z
  .string()
  .max(200)
  .openapi({ description: 'Where Stripe sends the person back: `/` or a portal profile path (`/p/{profileId}/…`). Never an origin.' });

export const CheckoutSessionRequestSchema = z
  .object({
    interval: z.enum(['month', 'year']),
    /** ISO 3166-1 alpha-2, the billing address country the person picked; it sets ILS (IL) or USD. */
    country: z.string().regex(/^[A-Z]{2}$/),
    buyer: z.enum(['person', 'business']),
    returnPath: ReturnPathSchema,
    /** MUT-525 DD4: the offer the drawer showed; if it no longer applies the server answers 409 OFFER_ENDED instead of charging the full price. */
    expectedOffer: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/).optional(),
    /**
     * MUT-565 (ADR-251): which plan. Absent is `freelancer`. `accountant` (monthly only: `interval` must be `month`)
     * covers client books, never the person's own profiles; no trial carried over and no offers. Additive since 1.108.0-mut565.
     */
    plan: z.enum(['freelancer', 'accountant', 'solo', 'business', 'firm']).optional(),
    /**
     * MUT-702 Part B (ADR-288): required for `solo`, `business` and `firm`; its country must equal `country`. Saved on the
     * person's billing account before Checkout, so the tax is computed from it. Additive since 1.146.0-mut702b.
     */
    address: BillingAddressSchema.optional(),
    /** MUT-731 / Part B: the one-time 14-day Solo trial (card up front); `plan` must be `solo`. Additive since 1.146.0-mut702b. */
    trial: z.boolean().optional(),
  })
  .strict()
  .openapi('CheckoutSessionRequest');

/**
 * MUT-766 (ADR-295): an approved accountant opens Stripe Checkout for a customer he created who has not claimed yet,
 * in the room with them. A paid plan only (Starter needs no card), its billing address required; no trial, no offer.
 */
export const ActivationCheckoutRequestSchema = z
  .object({
    plan: z.enum(['solo', 'business', 'firm']),
    interval: z.enum(['month', 'year']),
    country: z.string().regex(/^[A-Z]{2}$/),
    buyer: z.enum(['person', 'business']),
    address: BillingAddressSchema,
    /** Where Stripe sends the accountant back: the desk, `/client-books`. */
    returnPath: ReturnPathSchema,
  })
  .strict()
  .openapi('ActivationCheckoutRequest');

export const PortalSessionRequestSchema = z
  .object({
    returnPath: ReturnPathSchema,
    flow: z
      .enum(['card'])
      .optional()
      .openapi({ description: "MUT-533: `card` opens Stripe's card form directly (a past-due plan's Update card) and comes back to the drawer when done. Additive since 1.98.0-mut533." }),
  })
  .strict()
  .openapi('PortalSessionRequest');

/** MUT-533 (D5): what paying the past-due invoice on the new card did. */
export const CardRetryResponseSchema = z
  .object({
    outcome: z.enum(['paid', 'declined', 'needs-action', 'nothing-due']),
    hostedInvoiceUrl: z.string().url().nullable().openapi({ description: "Stripe's invoice page when the bank wants the person to confirm; null otherwise" }),
  })
  .openapi('CardRetryResponse');

/** A Stripe-hosted page to send the browser to. */
export const BillingRedirectSchema = z.object({ url: z.string().url() }).openapi('BillingRedirect');

/** MUT-360: what the webhook answers Stripe; `result` shows in Stripe's delivery log. */
export const StripeWebhookResponseSchema = z
  .object({ received: z.literal(true), result: z.enum(['ignored', 'duplicate', 'noop', 'processed', 'error']) })
  .openapi('StripeWebhookResponse');

/** MUT-359: what the Resend webhook did with a verified event. */
export const EmailWebhookResponseSchema = z
  .object({ received: z.literal(true), result: z.enum(['suppressed', 'ignored']) })
  .openapi('EmailWebhookResponse');

export const SmsDlrResponseSchema = z.object({ received: z.literal(true), result: z.enum(['applied', 'ignored']) }).openapi('SmsDlrResponse');

/** MUT-360: one reconcile run. Always 200; `errors` lists what needs the operator (subscriptionId null: listing failed). */
export const StripeReconcileSummarySchema = z
  .object({
    checked: z.number().int(),
    changed: z.number().int(),
    unlinked: z.number().int(),
    errors: z.array(z.object({ subscriptionId: z.string().nullable(), code: z.string() })),
    pruned: z.number().int(),
  })
  .openapi('StripeReconcileSummary');

// ---- MUT-419: the trial reminders' run ------------------------------------------

/** MUT-1356: what the card trial's reminder pass of the same run did. Counts only. */
export const CardTrialMailSummarySchema = z
  .object({
    checked: z.number().int().openapi({ description: 'Card-trial subscriptions due a reminder today by the mirror' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'Already mailed for this stage' }),
    notSent: z.number().int().openapi({ description: 'Due but not sent: mail off, capped, provider or Stripe failure, refused or suppressed' }),
    skipped: z.object({
      gone: z.number().int().openapi({ description: 'Stripe no longer has the subscription' }),
      notTrialing: z.number().int(),
      cancelling: z.number().int(),
      noCard: z.number().int().openapi({ description: 'No card on file: the trial ends without a charge' }),
      notDue: z.number().int().openapi({ description: "Stripe's trial end puts no reminder on today" }),
      suppressed: z.number().int(),
    }),
    incomplete: z.boolean().openapi({ description: 'Its budget share ran out; the next run continues' }),
  })
  .openapi('CardTrialMailSummary');

export const CardTrialMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    stripeSubscriptionId: z.string(),
    stage: z.enum(['7-days', '3-days', 'last-day']),
    action: z.enum(['send', 'skip']),
    skip: z.enum(['gone', 'not-trialing', 'cancelling', 'no-card', 'not-due', 'suppressed']).nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer; null on a skip or a dry run" }),
  })
  .openapi('CardTrialMailRow');

export const TrialMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'People in a reminder window' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'Already mailed for this stage' }),
    notSent: z.number().int().openapi({ description: 'Due but not sent: mail off, capped, provider failure, refused or suppressed' }),
    skipped: z.object({
      paying: z.number().int().openapi({ description: 'A Stripe subscription resolves one of their own profiles: paying now, or paid and lapsed' }),
      covered: z.number().int(),
      otherProfiles: z.number().int(),
      suppressed: z.number().int(),
      gateOff: z.number().int(),
    }),
    incomplete: z.boolean().openapi({ description: 'The time budget ran out; the next run continues' }),
    cardTrial: CardTrialMailSummarySchema.nullable().openapi({ description: 'MUT-1356: the card trial reminders of this run; null when Stripe Checkout is not configured' }),
  })
  .openapi('TrialMailSummary');

export const TrialMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    stage: z.enum(['ending-soon', 'ended', 'locking-soon']),
    daysLeft: z.number().int().nullable().openapi({ description: 'Whole days to the deadline the mail names, rounded up; null for `ended`' }),
    action: z.enum(['send', 'skip']),
    skip: z.enum(['paying', 'covered', 'other-profiles', 'suppressed', 'gate-off']).nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer; null on a skip or a dry run" }),
  })
  .openapi('TrialMailRow');

/** MUT-1355 (ADR-469): what the daily end-of-trial run for accountant trials did. Counts only. */
export const AccountantTrialMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int(),
    due: z.number().int(),
    sent: z.number().int(),
    duplicate: z.number().int(),
    notSent: z.number().int(),
    pushed: z.number().int(),
    skipped: z.object({ paying: z.number().int(), covered: z.number().int(), suppressed: z.number().int() }),
    incomplete: z.boolean(),
  })
  .openapi('AccountantTrialMailSummary');

export const TrialMailRunSchema = z.object({ summary: TrialMailSummarySchema, rows: z.array(TrialMailRowSchema), cardTrialRows: z.array(CardTrialMailRowSchema) }).openapi('TrialMailRun');

export const TrialMailRequestSchema = z.object({ dryRun: z.boolean() }).strict().openapi('TrialMailRequest');

// ---- MUT-1104: the pilot-end mail series' run ----------------------------------

const PilotEndSkipEnum = z.enum(['flag-off', 'paid', 'revoked', 'covered', 'not-in-stage', 'already-sent', 'one-per-day', 'topic-off', 'suppressed', 'budget', 'headroom']);
export const PilotEndMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'Creators with a pilot ending in the window' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int(),
    notSent: z.number().int().openapi({ description: 'Due but not sent: capped, provider failure, refused or suppressed' }),
    skipped: z.object({
      'flag-off': z.number().int().openapi({ description: 'PILOT_END is off: the run mails nothing' }),
      paid: z.number().int(),
      revoked: z.number().int(),
      covered: z.number().int(),
      'not-in-stage': z.number().int(),
      'already-sent': z.number().int(),
      'one-per-day': z.number().int(),
      'topic-off': z.number().int(),
      suppressed: z.number().int(),
      budget: z.number().int().openapi({ description: 'Over the run’s own budget (PILOT_END_MAIL_DAILY_BUDGET): tomorrow' }),
      headroom: z.number().int().openapi({ description: 'The global mail cap’s room fell under PILOT_END_MAIL_HEADROOM: tomorrow' }),
    }),
    incomplete: z.boolean(),
    /** MUT-1215 (ADR-440): the phone push for the 7-day and 1-day stages, counts only; present when push is configured. */
    push: z
      .object({
        due: z.number().int().openapi({ description: 'Pushed, or in a dry run would be' }),
        sent: z.number().int(),
        noDevice: z.number().int().openapi({ description: 'Due but no live phone: tried again by the next run while the stage lasts' }),
        failed: z.number().int(),
        skipped: z.object({
          'already-sent': z.number().int(),
          'one-per-day': z.number().int(),
          'topic-off': z.number().int().openapi({ description: 'The person turned the pilot-end series off (it stops its push too)' }),
          'quiet-hours': z.number().int().openapi({ description: 'The run fell in 21:00-08:30 Jerusalem' }),
        }),
      })
      .optional(),
  })
  .openapi('PilotEndMailSummary');

export const PilotEndMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    creatorUserId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    role: z.enum(['creator', 'co-owner']),
    grantId: z.string(),
    stage: z.enum(['d30', 'd14', 'd7', 'd1', 'end', 'grace_over']).nullable(),
    action: z.enum(['send', 'skip']),
    skip: PilotEndSkipEnum.nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable(),
  })
  .openapi('PilotEndMailRow');

export const PilotEndMailRunSchema = z.object({ summary: PilotEndMailSummarySchema, rows: z.array(PilotEndMailRowSchema) }).openapi('PilotEndMailRun');

/** MUT-525 (DD8): the daily launch-offer renewal notice's counts. */
export const RenewalMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'Launch-offer subscriptions renewing within 30 days' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'Already told about this renewal' }),
    notSent: z.number().int().openapi({ description: 'Due but not sent: Stripe or the mailer failed, mail off, capped, refused or suppressed' }),
    skipped: z.object({
      gone: z.number().int(),
      notActive: z.number().int(),
      cancelling: z.number().int(),
      notFirstYear: z.number().int(),
      notListPrice: z.number().int(),
      suppressed: z.number().int(),
    }),
    incomplete: z.boolean().openapi({ description: 'The time budget ran out; the next run continues' }),
  })
  .openapi('RenewalMailSummary');

export const RenewalMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    stripeSubscriptionId: z.string(),
    renewsAt: z.string().datetime(),
    action: z.enum(['send', 'skip']),
    skip: z.enum(['gone', 'not-active', 'cancelling', 'not-first-year', 'not-list-price', 'suppressed']).nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer, or failed; null on a skip or a dry run" }),
  })
  .openapi('RenewalMailRow');

export const RenewalMailRunSchema = z.object({ summary: RenewalMailSummarySchema, rows: z.array(RenewalMailRowSchema) }).openapi('RenewalMailRun');

/** MUT-533: the hourly failed-card mail's counts. */
export const CardFailedMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'past_due subscriptions with a linked active payer' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'This stage of this invoice was already mailed' }),
    notSent: z.number().int().openapi({ description: 'Due but not sent: Stripe or the mailer failed, mail off, capped, refused or suppressed' }),
    skipped: z.object({
      gone: z.number().int(),
      notPastDue: z.number().int(),
      settled: z.number().int(),
      needsAuthentication: z.number().int().openapi({ description: 'The bank wants the person to confirm; Stripe mails them' }),
      noStage: z.number().int().openapi({ description: 'Between the first mail and the reminder, or past both' }),
      suppressed: z.number().int(),
    }),
    incomplete: z.boolean().openapi({ description: 'The time budget ran out; the next run continues' }),
  })
  .openapi('CardFailedMailSummary');

export const CardFailedMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    stripeSubscriptionId: z.string(),
    stage: z.enum(['first', 'reminder']).nullable(),
    action: z.enum(['send', 'skip']),
    skip: z.enum(['gone', 'not-past-due', 'settled', 'needs-authentication', 'no-stage', 'suppressed']).nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer, or failed; null on a skip or a dry run" }),
  })
  .openapi('CardFailedMailRow');

/** MUT-534: the daily come-back mail's counts. */
export const ComebackMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'People whose latest paid plan Stripe ended in one of the windows' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'This stage was already recorded for the person' }),
    notSent: z.number().int().openapi({ description: 'Due but not sent (its record released): Stripe or the mailer failed, mail off, capped, refused or suppressed' }),
    skipped: z.object({
      paying: z.number().int(),
      noLapse: z.number().int(),
      tooSoon: z.number().int(),
      firm: z.number().int(),
      alreadyHad: z.number().int(),
      stayOfferRecent: z.number().int(),
      covered: z.number().int(),
      noProfile: z.number().int(),
      noStage: z.number().int(),
      alreadyMailed: z.number().int(),
      neverPaid: z.number().int(),
      noOffer: z.number().int().openapi({ description: 'No running come-back coupon (missing, or not shaped as an amount off once)' }),
      noPrice: z.number().int(),
      suppressed: z.number().int(),
      optedOut: z.number().int().openapi({ description: 'Since 1.140.0 (ADR-279). The person turned promotional mail off' }),
    }),
    incomplete: z.boolean().openapi({ description: 'The time budget ran out; the next run continues' }),
  })
  .openapi('ComebackMailSummary');

export const ComebackMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    stripeSubscriptionId: z.string(),
    stage: z.enum(['day-30', 'day-90']).nullable(),
    action: z.enum(['send', 'skip']),
    skip: z
      .enum(['paying', 'no-lapse', 'too-soon', 'firm', 'already-had', 'stay-offer-recent', 'covered', 'no-profile', 'no-stage', 'already-mailed', 'never-paid', 'no-offer', 'no-price', 'suppressed', 'opted-out'])
      .nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer, or failed; null on a skip or a dry run" }),
  })
  .openapi('ComebackMailRow');

export const ComebackMailRunSchema = z.object({ summary: ComebackMailSummarySchema, rows: z.array(ComebackMailRowSchema) }).openapi('ComebackMailRun');

/** MUT-535: the monthly summary run's counts. */
export const MonthlySummaryMailSummarySchema = z
  .object({
    dryRun: z.boolean(),
    month: z.string().regex(/^\d{4}-\d{2}$/).openapi({ description: 'The month reported (YYYY-MM): the one before the run’s month in Jerusalem' }),
    checked: z.number().int().openapi({ description: 'People whose own billing facts may cover a profile, looked at in this run' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'Already mailed this month (an earlier run)' }),
    notSent: z.number().int().openapi({ description: 'Due but the mailer did not send it: mail off, capped, refused or suppressed' }),
    failed: z.number().int().openapi({ description: 'A read or the mailer threw; the next run tries again' }),
    skipped: z.object({
      optedOut: z.number().int(),
      suppressed: z.number().int(),
      nothingCovered: z.number().int().openapi({ description: 'No profile their plan covers today, or only Malafat-covered ones by default' }),
      monthNotOver: z.number().int().openapi({ description: 'A profile whose own today is still in the month (west of UTC); the next run mails' }),
      nothingToShow: z.number().int().openapi({ description: 'No profile had an entry dated in the month with something to show' }),
      alreadySent: z.number().int().openapi({ description: 'Already mailed this month (sent, or possibly sent); not read again' }),
    }),
    incomplete: z.boolean().openapi({ description: 'The time or send budget ran out, or the mail cap was met; the next run continues' }),
  })
  .openapi('MonthlySummaryMailSummary');

export const MonthlySummaryMailRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    profiles: z.number().int().openapi({ description: 'Panels in the mail' }),
    action: z.enum(['send', 'skip']),
    skip: z.enum(['opted-out', 'suppressed', 'nothing-covered', 'month-not-over', 'nothing-to-show', 'already-sent']).nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer, or failed; null on a skip or a dry run" }),
  })
  .openapi('MonthlySummaryMailRow');

export const MonthlySummaryMailRunSchema = z.object({ summary: MonthlySummaryMailSummarySchema, rows: z.array(MonthlySummaryMailRowSchema) }).openapi('MonthlySummaryMailRun');

/** MUT-535 (D7): whether the monthly summary would reach this person; what You › Account's switch shows. */
export const MonthlySummaryMailSchema = z.object({ on: z.boolean() }).openapi('MonthlySummaryMail');
export const MonthlySummaryMailChangeSchema = z.object({ on: z.boolean() }).strict().openapi('MonthlySummaryMailChange');
/** MUT-535 (D8): the opt-out page's request; the token comes from the mail link's fragment. */
export const MailOffRequestSchema = z.object({ token: z.string().min(1).max(200), on: z.boolean() }).strict().openapi('MailOffRequest');
/** MUT-675 (ADR-344): the Get started card's state. Additive since 1.217.0-mut675. Steps in display order; `done` follows real facts. */
export const GetStartedStepSchema = z
  .object({ id: z.enum(GET_STARTED_STEP_IDS).openapi({ description: 'MUT-2136: `categories` (the categories review on a business profile) only while CATEGORY_SETUP is on; since 1.476.0-mut2136.' }), done: z.boolean() })
  .openapi('GetStartedStep');
export const GetStartedSchema = z.object({ steps: z.array(GetStartedStepSchema), dismissed: z.boolean() }).openapi('GetStarted');
/** ADR-279: whether promotional mail (the come-back offer) reaches the person. */
export const OfferMailSchema = z.object({ on: z.boolean() }).openapi('OfferMail');
/** ADR-279: a mail client's one-click unsubscribe (RFC 8058): which mail, and the person's mail-off token, in the URL. */
export const UnsubscribeQuerySchema = z.object({ mail: z.enum(OPT_OUT_MAILS), token: z.string().min(1).max(200) }).openapi('UnsubscribeQuery');
const MailCategoryEnum = z.enum(['accountantNotices', 'periodNotices', 'dailyCheckin', 'pilotEnd', 'productNews', 'documentNotices', 'weeklyGuide', 'teamNotices']).openapi({ description: 'MUT-2525: `teamNotices` (approval notices, push only) since 1.605.0-mut2525. MUT-2010: `documentNotices` (a quote accepted, a business paper expiring) since 1.477.0-mut2005. MUT-2053: `weeklyGuide` since 1.555.0-mut2053.' });
export const MailPrefsSchema = z.object({ accountantNotices: OfferMailSchema, periodNotices: OfferMailSchema, dailyCheckin: OfferMailSchema, pilotEnd: OfferMailSchema, productNews: OfferMailSchema, teamNotices: OfferMailSchema.optional().openapi({ description: 'MUT-2525: approval notices (to approvers and senders), push only. Absent while APPROVAL_NOTICES is off. Since 1.605.0-mut2525.' }), documentNotices: OfferMailSchema.optional().openapi({ description: 'MUT-2010: the documents notices (a quote accepted, a business paper expiring), mail and push. Since 1.477.0-mut2005.' }), weeklyGuide: OfferMailSchema.nullable().optional().openapi({ description: 'MUT-2053: the weekly guide mail’s own switch; it reaches the person only while `productNews` (marketing email) is on too. Null = show no switch: the mail is off on this server, or never goes to this person (an accountant with no business of their own). Since 1.555.0-mut2053.' }) }).openapi('MailPrefs');
export const MailPrefChangeSchema = z.object({ category: MailCategoryEnum, on: z.boolean() }).strict().openapi('MailPrefChange');
export const MailCategoryOffRequestSchema = z.object({ token: z.string().min(1).max(200), category: MailCategoryEnum, on: z.boolean() }).strict().openapi('MailCategoryOffRequest');
export const MailCategoryStateSchema = z
  .object({
    category: MailCategoryEnum,
    on: z.boolean(),
    marketingEmail: OfferMailSchema.optional().openapi({ description: 'MUT-2053: only for `weeklyGuide` from a mail’s link: whether marketing email is on, so the page knows if “Stop all marketing mail” has anything to stop. Since 1.555.0-mut2053.' }),
  })
  .openapi('MailCategoryState');
/** MUT-2053: the mail-off page's "Stop all marketing mail". */
export const MarketingOffRequestSchema = z.object({ token: z.string().min(1).max(200) }).strict().openapi('MarketingOffRequest');
export const UnsubscribedSchema = z.object({ unsubscribed: z.literal(true) }).openapi('Unsubscribed');

/** MUT-2053 (ADR-745): one run of the weekly guide mail, in counts. */
export const WeeklyGuideSummarySchema = z
  .object({
    week: z.string().openapi({ example: '2026-W52', description: 'The ISO week in Asia/Jerusalem' }),
    dryRun: z.boolean(),
    skipped: z.enum(['flag-off', 'order-not-approved', 'mailer-off']).nullable().openapi({ description: 'Why nobody is mailed; null when the mail is on' }),
    checked: z.number().int().openapi({ description: 'Active accounts looked at' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'Already mailed this week by a run that stopped before recording it' }),
    notSent: z.number().int().openapi({ description: 'Due but the mailer did not send it: capped, refused, suppressed or off' }),
    failed: z.number().int(),
    passedOver: z.number().int().openapi({ description: 'Not due; the operator’s run says why for each' }),
    incomplete: z.boolean().openapi({ description: 'The time ran out, a mail cap was met or someone failed; the next run continues' }),
  })
  .openapi('WeeklyGuideSummary');
export const WeeklyGuideRowSchema = z
  .object({
    userId: z.string().uuid(),
    locale: z.enum(['en', 'ar', 'he']).openapi({ description: 'The language the mail is written in' }),
    action: z.enum(['send', 'skip']),
    skip: z
      .enum(['closing', 'new-account', 'never-signed-in', 'no-consent', 'opted-out', 'not-an-owner', 'already-sent', 'recent-news', 'suppressed', 'nothing-left'])
      .nullable(),
    guideId: z.string().nullable(),
    outcome: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']).nullable().openapi({ description: "The mailer's answer, or failed; null on a skip or a dry run" }),
  })
  .openapi('WeeklyGuideRow');
export const WeeklyGuideRunSchema = z.object({ summary: WeeklyGuideSummarySchema, rows: z.array(WeeklyGuideRowSchema) }).openapi('WeeklyGuideRun');

export const CardFailedMailRunSchema = z.object({ summary: CardFailedMailSummarySchema, rows: z.array(CardFailedMailRowSchema) }).openapi('CardFailedMailRun');

// ---- Admin: operator-provisioned users (MUT-37, ADR-037) --------------------

export const UserLocaleSchema = z.enum(['en', 'ar', 'he']).openapi('UserLocale');

/** MUT-324: a terms version, named by its ISO date (server/src/legal.ts). */
export const TermsVersionSchema = z.string().regex(TERMS_VERSION_PATTERN, 'must be a terms version (YYYY-MM-DD)').openapi('TermsVersion', { example: '2026-10-19' });

/**
 * MUT-354: the client release that showed the terms (`web-v<x>` from the portal), stored as sent with the acceptance.
 * Optional: a client from before the field still accepts.
 */
export const ClientReleaseSchema = z
  .string()
  .min(1)
  .max(CLIENT_RELEASE_MAX)
  .regex(CLIENT_RELEASE_PATTERN, 'must be printable ASCII with no spaces')
  .openapi({ description: 'The client release that showed the terms, e.g. the portal’s `web-v<x>` tag (MUT-354). Stored as sent.', example: 'web-v0.1.16' });

/** MUT-367: PENDING_REVIEW = a self-service signup waiting for the operator; it can't sign in. Additive since 1.57.0-mut367. */
export const UserStatusSchema = z.enum(['ACTIVE', 'DISABLED', 'PENDING_REVIEW']).openapi('UserStatus');

/** Never includes the password hash. */
export const UserSummarySchema = z
  .object({
    id: z.string().uuid(),
    /** Normalised: trimmed, NFKC, lower-cased. */
    email: z.string(),
    displayName: z.string(),
    locale: UserLocaleSchema,
    status: UserStatusSchema,
    passwordChangedAt: z.string().datetime(),
    lastSignInAt: z.string().datetime().nullable(),
    createdAt: z.string().datetime(),
  })
  .openapi('UserSummary');

export const MembershipSchema = z
  .object({
    organizationId: z.string().uuid(),
    /** MUT-300: read only while the organization's firm features are on. Additive since 1.41.0-mut300. */
    role: MembershipRoleSchema,
    createdAt: z.string().datetime(),
  })
  .openapi('Membership');

/**
 * MUT-235: SETUP is a person's first password; RESET a reset of an existing one. MUT-366: SIGNUP is a self-service
 * signup; redeeming it creates the account (additive since 1.55.0-mut366, and only once SELF_SIGNUP_ENABLED is on).
 */
export const SetupLinkPurposeSchema = z.enum(['SETUP', 'RESET', 'SIGNUP']).openapi('SetupLinkPurpose');

/** MUT-235: returned to the operator once. The token lives only in the URL's fragment; the service keeps its digest. */
export const SetupLinkSchema = z
  .object({
    url: z.string().url(),
    expiresAt: z.string().datetime(),
    purpose: SetupLinkPurposeSchema,
  })
  .openapi('SetupLink');

export const CreateUserRequestSchema = z
  .object({
    email: z.string().trim().email().max(320),
    displayName: z.string().trim().min(1).max(200),
    /** MUT-209: Arabic unless the operator asks otherwise; the portal adopts it after sign-in. */
    locale: UserLocaleSchema.default('ar').openapi({ description: 'Defaults to ar (MUT-209); the portal adopts it after sign-in.' }),
    /** The firm this user belongs to, if any. More are granted with POST /admin/v1/users/{userId}/memberships. */
    organizationId: z.string().uuid().optional(),
    /** The personal profile's currency (MUT-120). Required with no organizationId; otherwise it overrides the firm's. */
    defaultCurrency: CurrencySchema.optional(),
    /** The personal profile's IANA timezone (MUT-120). Required with no organizationId; otherwise it overrides the firm's. */
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
    /** MUT-235: how long the setup link lasts; defaults to 72 hours. */
    setupLinkValidHours: z.number().int().min(SETUP_LINK_POLICY.minHours).max(SETUP_LINK_POLICY.maxHours).optional(),
    /** MUT-2375 (ADR-728): true when the person told the operator they agree to marketing email. False or absent records nothing (off). */
    marketingEmail: z.boolean().optional(),
  })
  .openapi('CreateUserRequest');

export const CreateUserResponseSchema = z
  .object({
    user: UserSummarySchema,
    /** The personal profile's membership first, then the firm's. */
    memberships: z.array(MembershipSchema),
    /** The user's one personal profile (MUT-120), created with them: Personal / شخصي by locale. */
    personalProfile: z.object({ id: z.string().uuid(), name: z.string() }),
    /** MUT-235: shown exactly once; deliver it to the person over a secure channel. They set their own password through it. */
    setupLink: SetupLinkSchema,
  })
  .openapi('CreateUserResponse');

export const UserDetailSchema = z
  .object({
    user: UserSummarySchema,
    memberships: z.array(MembershipSchema),
    /** MUT-66: how many unsorted entries this person is holding — a support figure, never their contents. */
    inboxEntryCount: z.number().int(),
  })
  .openapi('UserDetail');

export const UserListSchema = z.object({ users: z.array(UserSummarySchema) }).openapi('UserList');

export const GrantMembershipRequestSchema = z
  .object({
    organizationId: z.string().uuid(),
    /**
     * MUT-373 (ADR-163): OWNER makes the user a co-owner of an owned Business profile — the only way anyone is
     * granted a profile someone else owns. Omitted: a plain grant, refused on any owned profile as before.
     * Additive since 1.43.0-mut373.
     */
    role: z.enum(['OWNER']).optional(),
  })
  .openapi('GrantMembershipRequest');

export const GrantMembershipResponseSchema = z
  .object({
    membership: MembershipSchema,
    /** false when the user already had this membership (idempotent grant). */
    created: z.boolean(),
  })
  .openapi('GrantMembershipResponse');

export const RemoveMembershipResponseSchema = z
  .object({ removed: z.boolean() })
  .openapi('RemoveMembershipResponse');

export const UserStatusResponseSchema = z.object({ user: UserSummarySchema }).openapi('UserStatusResponse');

// ---- Sessions and the signed-in user (MUT-38, ADR-037) ---------------------

/**
 * The longest password any route will hand to the hasher: generous, so an old operator-set password always fits,
 * but bounded, so no one makes argon2 chew a multi-megabyte body (MUT-238 review).
 */
const PRESENTED_PASSWORD_MAX_LENGTH = 1024;

export const SignInRequestSchema = z
  .object({
    email: z.string().min(1).max(320),
    password: z.string().min(1).max(PRESENTED_PASSWORD_MAX_LENGTH),
  })
  .openapi('SignInRequest');

const AccessSchema = z.enum(['read-write', 'read', 'none']);

/** MUT-182: an owned profile's kind. It only picks the expense categories; BUSINESS is not a firm or a Malafat tenant. */
export const ProfileTypeSchema = z.enum(['PERSONAL', 'BUSINESS']).openapi('ProfileType');

/** MUT-1098 (ADR-387): one owner invite as the profile responses list it. */
export const OwnerInviteSchema = z
  .object({
    id: z.string().uuid(),
    /** The invited address (CO_OWNER), or the co-owner's (HANDOVER, MUT-834). */
    email: z.string(),
    kind: z.enum(['CO_OWNER', 'HANDOVER']),
    state: z.enum(['pending', 'declined', 'ended']),
    invitedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    /** HANDOVER only (MUT-834): the co-owner asked to take over. */
    targetUserId: z.string().uuid().nullable(),
  })
  .openapi('OwnerInvite');

/** MUT-834: a handover waiting on the signed-in co-owner's answer (/v1/me `handoverOffers`). */
export const HandoverOfferSchema = z
  .object({
    inviteId: z.string().uuid(),
    profileId: z.string().uuid(),
    profileName: z.string(),
    /** The main owner asking; null when they have no display name (show `fromEmail`). */
    fromName: z.string().nullable(),
    fromEmail: z.string().nullable(),
    expiresAt: z.string().datetime(),
  })
  .openapi('HandoverOffer');

/** MUT-1406 (ADR-474): what a business profile is registered as. PARTNERSHIP issues and files VAT as LICENSED. */
export const BusinessTypeSchema = z.enum(BUSINESS_TYPES).openapi('BusinessType');
/** MUT-1406: how the business's income is taxed. COMPANY only (and always) for a company; a nonprofit has none. */
export const IncomeTaxTrackSchema = z.enum(INCOME_TAX_TRACKS).openapi('IncomeTaxTrack');
/** MUT-1416 (epic MUT-1401): the line of business of a business profile. Services unless changed; it changes no document set. */
export const ProfileActivitySchema = z.enum(PROFILE_ACTIVITIES).openapi('ProfileActivity');
/** MUT-1406: where a business profile's tax identity stands: never asked or skipped, Later chosen, answered (the business type and, for a licensed or exempt dealer, the income-tax track). */
export const TaxIdentityStateSchema = z.enum(['MISSING', 'LATER', 'ANSWERED']).openapi('TaxIdentityState');

/** One organization the signed-in user may open (hosted-portal.md §6). Local profiles never reach the server. */
export const HostedProfileSchema = z
  .object({
    /** The organization id; send it as X-Mutaba3a-Profile. */
    id: z.string().uuid(),
    name: z.string(),
    /** MUT-2861: show the one in the screen's language, else the English one, else `name`. Absent: it has none. */
    names: BusinessNamesSchema.optional(),
    source: z.literal('hosted'),
    defaultCurrency: CurrencySchema,
    /** MUT-2773: the currencies this business chose, its default included; empty = never asked (offer all). Since 1.664.0-mut2773. */
    currencies: z.array(CurrencySchema),
    timezone: z.string(),
    /** MALAFAT when a connected Malafat integration records this profile's income; null when nothing does. */
    writerOfRecord: z.enum(['MALAFAT']).nullable(),
    /** The session column of the writability matrix, per domain. */
    access: z.record(z.string(), AccessSchema),
    /** MUT-61: what POST /v1/income accepts on this profile — read this, never infer it from writerOfRecord. */
    income: z
      .object({
        received: z.boolean(),
        owed: z.boolean(),
        /** For Received: `linked-required` means a client is required and must be one Malafat has linked (customer.externalReference set). */
        customer: z.enum(['optional', 'linked-required', 'linked-or-none']),
        /** MUT-712: Owed must name a matter (422 PROJECT_REQUIRED_FOR_OWED). `linked-or-none` (a Malafat firm): Received may name no client; a client it names must be Malafat-linked. */
        owedNeedsMatter: z.boolean(),
        owedVatDefault: z.boolean().nullable().optional().openapi({ description: 'MUT-2028: on GET /v1/me, the VAT choice an Owed opens on: true VAT included, false Before VAT (the profile\'s own setting: Before VAT until its owner changes it with PATCH /v1/profiles/{id} `owedPricesIncludeVat`); null = don\'t ask (the profile charges no VAT: personal, an exempt dealer, no dealer type yet). Absent where profiles are answered without it (POST/PATCH /v1/profiles). Since 1.443.0-mut2028.' }),
        owedVatRateBasisPoints: z.number().int().nullable().optional().openapi({ description: 'MUT-2028: on GET /v1/me, the VAT rate (basis points) an Owed on this profile is split at today; null where `owedVatDefault` is null. For the amount preview. Since 1.443.0-mut2028.' }),
      })
      .openapi('IncomeCaptureRules'),
    /** MUT-120: true on the signed-in user's own personal profile (exactly one), false everywhere else. Clients read this, not writerOfRecord. */
    isPersonalDefault: z.boolean(),
    /** MUT-182: true on a profile the caller owns (their personal one and any they created) — theirs to rename and retype with PATCH /v1/profiles/{id}. MUT-373: a Business profile they co-own too. */
    owned: z.boolean(),
    /**
     * MUT-373 (ADR-163): who owns this profile, the creator first, then co-owners in the order they joined; `[you]` on a
     * profile only you own. Null on a profile you don't own. `name` is null when the person has no display name: show
     * their email. Additive since 1.43.0-mut373.
     */
    owners: z
      .array(z.object({ userId: z.string().uuid(), name: z.string().nullable(), email: z.string(), creator: z.boolean() }).openapi('ProfileOwner'))
      .nullable(),
    /**
     * MUT-2651 (ADR-792): sent (true) to the owners of a firm nobody created in MTB3A, where `creator` marks its named
     * owner. Closing that owner's account never deletes it. Additive since 1.627.0-mut2651.
     */
    keptOnAccountClose: z.boolean().optional(),
    /**
     * MUT-1098 (ADR-387): the profile's owner invites, oldest first, listed to every owner; only the main owner (`creator`)
     * invites, cancels or dismisses. `pending` holds a seat; `declined` and `ended` (expired) hold none and stay until
     * dismissed. Null on a profile you don't own, one that can't be co-owned, and while the server's OWNER_INVITES is
     * off (hide Invite). Additive since 1.253.0-mut1098.
     */
    ownerInvites: z.array(OwnerInviteSchema).nullable(),
    /** MUT-1098: the most owners this profile may have, its main owner included (owners + pending invites never pass it). MUT-704: with PAID_BUSINESS_CAPS on, for a profile you created it follows your plan (Starter and Solo 1, Business and Firm 3); owners already there are never removed. */
    ownerLimit: z.number().int().min(1),
    /** MUT-182: PERSONAL or BUSINESS on an owned profile (it picks the expense categories); null on a profile you don't own. Unnamed, so the request-side ProfileType component stays non-null. */
    type: z.enum(['PERSONAL', 'BUSINESS']).nullable(),
    /** MUT-182: send as If-Match on PATCH /v1/profiles/{id}. */
    version: z.number().int().min(1),
    /** MUT-300 (ADR-099). Deprecated by MUT-960 (ADR-512): the firm flag is retired, and this repeats `team` for older clients until it is removed. */
    firm: z.boolean(),
    /**
     * MUT-959 (ADR-512): team features are on here: roles, invitations and members (the owner's `team_access`, a
     * Malafat roster, or an operator firm). Never on a personal profile. Additive since 1.383.0-mut959.
     */
    team: z.boolean(),
    /**
     * MUT-960 (ADR-512): a business profile (anything but a Personal one): the books-grade fields (VAT, the allocation
     * number, vendor VAT defaults) are its own, for every member. Replaces `firm` for those. Additive since 1.384.0-mut960.
     */
    business: z.boolean(),
    /** MUT-596: true for a firm whose members Malafat syncs (MUT-594): its name, members, clients and income are Malafat's, even for a partner who owns it. Additive since 1.113.0-mut596. */
    managedInMalafat: z.boolean(),
    /** MUT-1899 (ADR-662): a Malafat-synced profile whose money MTB3A owns (the operator's per-profile switch): the portal offers income, clients and matters reads there. Additive since 1.479.0-mut1899. */
    moneyInMtb3a: z.boolean(),
    /** MUT-2611: the connected firm's Malafat address; Partners only, on GET /v1/me. */
    malafatUrl: z.string().optional().openapi({ description: 'The firm’s own Malafat (https://{slug}.malafat.app), for its Partners while connected; on GET /v1/me only. Absent when Malafat sent no address. Since 1.719.0-mut2611.' }),
    /** MUT-2612 (ADR-793): Malafat's matters on this profile; null = none, and the client never says "matter" for them. */
    matters: z
      .object({
        state: z.enum(['CONNECTED', 'DISCONNECTED']),
        disconnectedOn: z.string().nullable().openapi({ description: 'YYYY-MM-DD, the profile’s day; null while connected. Disconnected matters stay readable and are not offered on new entries.' }),
        canCreate: z.boolean().openapi({ description: 'A new matter may be made here (POST /v1/projects with isMatter).' }),
      })
      .nullable()
      .openapi({ description: 'MUT-2612. Additive since 1.628.0-mut2612.' }),
    /** MUT-300: the caller's role while `firm` is true; null otherwise. Additive since 1.41.0-mut300. MUT-305 (R1): also on a firm whose members Malafat syncs, since roles apply there. */
    role: MembershipRoleSchema.nullable(),
    /** MUT-307: a submitter's expense waits for approval here (the owner's switch; MUT-960: a per-profile setting). Additive since 1.290.0-mut307. */
    requireApproval: z.boolean(),
    /** MUT-312: every month up to and including this one (YYYY-MM) is closed; null when none. Additive since 1.291.0-mut312. */
    closedThroughMonth: z.string().nullable(),
    /** MUT-300. Deprecated by MUT-960: the firm request is retired; always null until it is removed. */
    firmRequestedAt: z.string().datetime().nullable(),
    /** MUT-373 (design review DR13). Deprecated by MUT-960: always null until it is removed. */
    firmRequestedBy: z.object({ userId: z.string().uuid(), name: z.string().nullable() }).nullable(),
    /** MUT-788: when the profile was created; the portal's Get-started card shows for 14 days from it. */
    createdAt: z.string().datetime(),
    /** MUT-788: the business address entered at signup; null on a profile without one (personal profiles always). */
    address: z.object({ line1: z.string(), city: z.string(), postalCode: z.string().nullable(), country: z.string() }).nullable(),
    /** The profile's issuer logo is set (MUT-646, invoicing setup); fetch it with GET /v1/issuer/logo. Additive since 1.146.0. */
    hasLogo: z.boolean(),
    /** MUT-2706: present where you can open this business's bill on business.brmajiyat.com: you are its owner, your Barmajiyat account is linked and the business has a Barmajiyat organization. Only on GET /v1/me and the sign-in answers. Additive since 1.649.0-mut2706. */
    barmajiyatBill: z.literal(true).optional(),
    moneyRight: z.enum(['NONE', 'SEE', 'RECORD', 'MANAGE', 'OWNER']).optional().openapi({
      description:
        'MUT-2856 (ADR-841): what you may do with this firm\'s money, on a Malafat firm whose team the Team service owns. OWNER: everything; MANAGE: a Bookkeeper, and fee agreements and retainers (through Malafat), owed amounts and money settings; RECORD: a Bookkeeper; SEE: reads, changes nothing; NONE: your own expenses. Absent = rights are not given here and `role` alone answers. Additive since 1.701.0-mut2856.',
    }),
    /**
     * MUT-1296 (ADR-457): the business issues its invoices in another system (POS/ERP). Always false off a BUSINESS
     * profile. While true, documents due is empty (no To issue) and clients hide the Issue offers and actions; issuing
     * itself is not refused. Every member and accountant view sees the same value; owners set it with PATCH
     * /v1/profiles/{id}. Additive since 1.316.0-mut1296.
     */
    issuesInvoicesElsewhere: z.boolean(),
    /**
     * MUT-1468 (epic MUT-1402): a new bill's due date defaults to its date plus these days (0..365; 30 unless the owner
     * changed it). Owners set it with PATCH /v1/profiles/{id} on a Business profile. Additive since 1.331.0-mut1468.
     */
    billTermDays: z.number().int().min(0).max(365),
    /**
     * MUT-1606 (ADR-488): customers pay this business by bank transfer: true, false, or null (not asked yet, Later;
     * always null off a BUSINESS profile). Present only while BUSINESS_DETAILS is on (/v1/me features
     * `business_details`). Owners set it with PATCH /v1/profiles/{id}. Additive since 1.344.0-mut1606.
     */
    customersPayByTransfer: z.boolean().nullable().optional(),
    /**
     * MUT-1621: the profile's "offer to email after issuing" setting (issuer details). Present only on GET /v1/me while
     * DOCUMENT_SEND is on; false until set. Owners set it with PUT /v1/issuer/defaults.
     */
    offerSendAfterIssue: z.boolean().optional(),
    /**
     * MUT-846: on GET /v1/me, a shared profile (a Business profile the caller co-owns, not created) whose creator's
     * plan is ending: closing their account, cancelling, or lapsing. `endsAt` is the day the coverage ends. Absent while
     * it is covered. Additive since 1.383.0-mut846.
     */
    coverageEnding: z.object({ reason: z.enum(['closing', 'cancelling', 'lapsing']), endsAt: z.string() }).optional(),
    /**
     * MUT-1548 (ADR-512): whether the profile is an accountant's office. On GET /v1/me only, while ACCOUNTANT_OFFICE is on.
     * Additive since 1.386.0-mut1548.
     */
    accountantOffice: z.boolean().optional(),
    /**
     * MUT-1406 (ADR-474): a business profile's tax identity: MISSING (never answered, or nothing chosen), LATER (the owner
     * chose Later), ANSWERED (a business type was given). On GET /v1/me only, while CLIENT_IDENTITY is on; absent on
     * personal profiles and everywhere else. Additive since 1.327.0-mut1406.
     */
    taxIdentityState: TaxIdentityStateSchema.optional(),
    /**
     * MUT-2420 (ADR-785): the business's country and what its rules offer. A client shows a feature only when `capabilities`
     * has it, and never compares the country. On GET /v1/me only, on business profiles, while `core_invoicing` is in
     * `user.features`. Additive since 1.657.0-mut2420.
     */
    jurisdiction: z
      .object({
        /** ISO 3166-1 alpha-2: the confirmed billing country, else the issuer details'; null = not known. */
        country: z.string().nullable(),
        /** The owner confirmed the billing details. Until then the business works as before. */
        confirmed: z.boolean(),
        /** The last day (YYYY-MM-DD) it works unconfirmed; null = no such day. */
        confirmBy: z.string().nullable(),
        capabilities: z.array(z.enum(JURISDICTION_CAPABILITIES)),
      })
      .optional(),
    /**
     * MUT-358 (ADR-160): whether this profile is entitled, and why. On GET /v1/me (and the sign-in responses) it is
     * always present: null only where billing doesn't apply (the portal's signed-out mode). POST/PATCH /v1/profiles
     * omit it; read /v1/me. Nothing enforces it until MUT-361. Additive since 1.42.0-mut358; older servers omit it.
     */
    // Inline, not a ref: a ref's null is written as `nullable`, which OpenAPI 3.1 ignores (the `terms` lesson below).
    billing: z
      .object({
        /** ACTIVE: full use. GRACE: a payment failed and Stripe is retrying. READ_ONLY: reads and export only. LOCKED: an unpaid trial past day 30. */
        state: z.enum(['ACTIVE', 'GRACE', 'READ_ONLY', 'LOCKED']),
        /**
         * What decides the state: Malafat's add-on, an operator grant, a Stripe subscription, the trial, the free Starter
         * plan (MUT-731, since 1.145.0-mut731, with STARTER_PLAN on), or nothing.
         */
        source: EntitlementSourceSchema,
        /** MUT-702: SOLO and BUSINESS since 1.136.0-mut702; a trial is BUSINESS (FREELANCER before). MUT-731: STARTER. */
        tier: EntitledTierSchema.nullable(),
        /** When this state ends, if known: a grant's expiry, the paid period's end, the trial's end or its lock date. */
        until: z.string().datetime().nullable(),
        /**
         * MUT-532: READ_ONLY because the person paused their plan, until it restarts on its own on `until`. Always sent
         * from 1.97.0-mut532; an older server omits it (read it as false).
         */
        paused: z.boolean().optional(),
        /**
         * MUT-731 (ADR-284): READ_ONLY because the owner is on Starter with more businesses than it allows and this isn't
         * the one they keep active (`PUT /v1/billing/active-businesses`). Absent is false. Additive since 1.145.0-mut731.
         */
        planLimit: z.boolean().optional(),
        /** MUT-2420: READ_ONLY until the owner confirms the business's billing details. On GET /v1/me; absent is false. Since 1.657.0-mut2420. */
        detailsDue: z.boolean().optional(),
        /** MUT-2813: READ_ONLY, and whoever manages the business’s plan opens it again on brmajiyat.com. Every member gets it: show them only that it is read-only. Absent is false. Since 1.683.0-mut2813. */
        onBill: z.boolean().optional(),
      })
      .nullable()
      .optional(),
  })
  .openapi('HostedProfile');

/** MUT-191: a contextual Malafat suggestion a person can retire (epic MUT-189). */
export const MalafatMomentSchema = z.enum(['business-profile', 'client-threshold', 'second-business']).openapi('MalafatMoment');

export const MalafatSuggestionsSchema = z
  .object({
    /** The "Show Malafat suggestions" switch, off. */
    off: z.boolean(),
    /** Moments retired for good; only ever grows. */
    dismissed: z.array(MalafatMomentSchema),
  })
  .openapi('MalafatSuggestions');

export const MalafatSuggestionsChangeSchema = z
  .object({
    off: z.boolean().optional(),
    dismiss: z
      .array(MalafatMomentSchema)
      .min(1)
      .max(3)
      .refine((moments) => new Set(moments).size === moments.length, 'each moment once')
      .openapi({ uniqueItems: true })
      .optional(),
  })
  .strict()
  .refine((change) => change.off !== undefined || change.dismiss !== undefined, 'off or dismiss')
  // The generated spec says what the refinements enforce, so a client built from it sends nothing the server refuses
  .openapi('MalafatSuggestionsChange', { minProperties: 1 });

/** MUT-418 (D1, D2): the person's answers to the trial's card prompt. All null until the first. */
export const TrialPromptSchema = z
  .object({
    /** When the person answered the first-run "Your free trial has started" step; the first answer wins. */
    welcomedAt: z.string().datetime().nullable(),
    welcomeAnswer: z.enum(['accepted', 'skipped']).nullable(),
    /** The Home trial banner stays hidden until then (the portal ignores it in the trial's last 3 days). */
    bannerSnoozedUntil: z.string().datetime().nullable(),
  })
  .openapi('TrialPrompt');

export const TrialPromptChangeSchema = z
  .object({ action: z.enum(['welcome-accepted', 'welcome-skipped', 'banner-snoozed']) })
  .strict()
  .openapi('TrialPromptChange');

/** MUT-684 (D18): the signed-in person's language pick, kept on the account so mails and pushes follow it. */
export const UserLocaleChangeSchema = z.object({ locale: UserLocaleSchema }).strict().openapi('UserLocaleChange');

/** MUT-1654 (ADR-497 D11): the Books check period a person chose, kept on the account. */
export const BooksCheckWindowSchema = z.enum(['MONTH', 'M3', 'M12']).openapi('BooksCheckWindow', { description: 'MONTH = this month; M3 = the last three full months and this one (the default); M12 = the last twelve full months and this one. Applied to each finding\'s own day.' });
export const BooksCheckWindowChangeSchema = z.object({ window: BooksCheckWindowSchema }).strict().openapi('BooksCheckWindowChange');

/** MUT-370 (D2, D3): the "Add a passkey" suggestion, as the server decides it. */
export const PasskeyPromptSchema = z
  .object({
    /** Show the suggestion now: the person holds no passkey, has an offer left (3 in all) and hasn't hidden it. */
    due: z.boolean(),
    /** How many offers the person answered with Not now (0–3); the third retires the suggestion. */
    notNowCount: z.number().int().min(0).max(PASSKEY_PROMPT_MAX_OFFERS),
    /** Not now hides it until then (30 days); null when it isn't hidden. */
    hiddenUntil: z.string().datetime().nullable(),
  })
  .openapi('PasskeyPrompt');

export const PasskeyPromptChangeSchema = z.object({ action: z.enum(['not-now']) }).strict().openapi('PasskeyPromptChange');

/** MUT-324 T1: GET /admin/v1/terms-acceptance — every user and the terms version they last accepted. */
export const TermsReportSchema = z
  .object({
    current: TermsVersionSchema,
    users: z.array(
      z.object({
        id: z.string().uuid(),
        email: z.string(),
        status: UserStatusSchema,
        latestVersion: TermsVersionSchema.nullable(),
        /** MUT-354: the client release that showed the latest accepted version; null when none was recorded. */
        clientRelease: z.string().nullable(),
        /** The latest accepted version is the current one or newer. */
        accepted: z.boolean(),
      }),
    ),
  })
  .openapi('TermsReport');

/** MUT-324: whether the signed-in person has accepted the current terms (latest accepted version ≥ current). */
const TERMS_STATUS_SHAPE = { version: TermsVersionSchema, accepted: z.boolean() };
export const TermsStatusSchema = z.object(TERMS_STATUS_SHAPE).openapi('TermsStatus');

/** MUT-324: POST /v1/me/terms-acceptance — the version the person agreed to, the language they read it in, and (MUT-354) the client release. */
export const TermsAcceptanceRequestSchema = z
  .object({ version: TermsVersionSchema, locale: UserLocaleSchema, clientRelease: ClientReleaseSchema.optional() })
  .strict()
  .openapi('TermsAcceptanceRequest');

/** MUT-333 (ADR-188): a closing account's dates, on Me and in the close response. */
export const AccountClosureSchema = z
  .object({
    requestedAt: z.string().datetime(),
    deleteAfter: z.string().datetime().openapi({ description: 'From this instant the account no longer signs in; the hourly job deletes it within the hour' }),
  })
  .openapi('AccountClosure');

/** A profile shared with the signed-in person as an accountant: /v1/me `clients`, and what accepting answers. */
export const AccountantClientSchema = z
  .object({
    profileId: z.string().uuid(),
    name: z.string(),
    /** MUT-2861: as HostedProfile.names. */
    names: BusinessNamesSchema.optional(),
    /** The profile's owner (else whoever invited); null if neither has an account any more. */
    ownerName: z.string().nullable(),
    /** When the accountant accepted. */
    sharedSince: z.string().datetime(),
    /** MUT-575: the profile's kind, for the client list's icon; null for an operator firm. Since 1.106.0 (MUT-575; merged with MUT-557’s 1.106.0-mut557). */
    profileType: z.enum(['personal', 'business']).nullable(),
    /** MUT-575: `ended` when the owner revoked access or is closing their account; every profile-scoped call then answers 404. Since 1.106.0 (MUT-575; merged with MUT-557’s 1.106.0-mut557). */
    status: z.enum(['active', 'ended']),
    /** MUT-575: why an ended client ended (`revoked`, or `closed`: the owner is closing their account); null while active. */
    endedReason: z.enum(['revoked', 'closed']).nullable(),
    /** MUT-575: when it ended; null while active. */
    endedAt: z.string().datetime().nullable(),
    /**
     * MUT-565 (ADR-251): active, but past the client books the accountant may read without the Accountant plan (the
     * oldest `clientBooks.freeLimit` stay readable); every profile-scoped call answers 402 ACCOUNTANT_PLAN_REQUIRED.
     * Always false on an ended row and while the plan is switched off. Since 1.108.0-mut565.
     */
    needsPlan: z.boolean(),
    /** MUT-1725 (ADR-512 d5): the office records and amends in this client's books (the owner's switch in Sharing); false on an ended row. Present only while ACCOUNTANT_WRITE is on. Additive since 1.388.0-mut1725. */
    canWrite: z.boolean().optional(),
    /** MUT-2527: money received may be recorded here with no client named: `canWrite`, and Malafat is not the writer of record. Present only while ACCOUNTANT_WRITE is on. Additive since 1.615.0-mut2527. */
    canRecordIncome: z.boolean().optional(),
  })
  .openapi('AccountantClient');

/** MUT-565 (ADR-251): the person's Accountant plan, as /v1/me and GET /v1/billing report it. No price. */
const AccountantPlanStateSchema = z
  .object({
    /** NONE: never had it. ACTIVE: paid or granted. GRACE: a payment failed and Stripe is retrying (still covers). LAPSED: it ended. */
    state: z.enum(['NONE', 'ACTIVE', 'GRACE', 'LAPSED']),
    /** OPERATOR: an operator grant (a comp). STRIPE: a subscription. Null with NONE. */
    source: z.enum(['OPERATOR', 'STRIPE']).nullable(),
    /** When it ends or renews, if known: the grant's expiry or the paid period's end. */
    until: z.string().datetime().nullable(),
    /** The subscription ends at `until` (cancelled in the Customer Portal). */
    cancelAtPeriodEnd: z.boolean(),
  })
  .openapi('AccountantPlanState');

/** MUT-565: /v1/me `clientBooks`, beside `clients`. */
export const ClientBooksSummarySchema = z
  .object({
    /** ACTIVE client books (grants) the person holds. */
    count: z.number().int().nonnegative(),
    /** How many they read without the plan (3 by default). */
    freeLimit: z.number().int().positive(),
    /** How many they may hold now: `freeLimit` without the plan, the server ceiling with it; null while the plan is switched off (no cap). */
    cap: z.number().int().positive().nullable(),
    /** How many of `count` they may open now (the oldest accepted first). */
    readable: z.number().int().nonnegative(),
    plan: AccountantPlanStateSchema,
  })
  .openapi('ClientBooksSummary');

/** MUT-575: a row of GET /v1/clients: the /v1/me row plus this month's stats (null on an ended client). */
/**
 * MUT-762 (desk v2): a phone number as typed: an optional leading +, then digits with spaces, dashes or parentheses,
 * 6 to 20 digits (src/phone.ts). Trimmed on the way in.
 */
export const PhoneSchema = z
  .string()
  .max(64)
  .transform((value, ctx) => {
    const phone = readPhone(value);
    if (phone === null) ctx.addIssue({ code: 'custom', message: 'Enter a phone number: digits, with an optional leading + (6 to 20 digits)' });
    return phone ?? '';
  })
  .openapi({ type: 'string', example: '+972 50 123 4567' });

/** MUT-2121: a key left out is unchanged; `defaultProfileId: null` clears the default. */
export const UpdateProfilePreferencesRequestSchema = z
  .object({ defaultProfileId: z.string().uuid().nullable().optional(), personalHidden: z.boolean().optional() })
  .strict()
  .refine((body) => body.defaultProfileId !== undefined || body.personalHidden !== undefined, { message: 'Send defaultProfileId, personalHidden or both' })
  .openapi('UpdateProfilePreferencesRequest');
export const ProfilePreferencesSchema = z.object({ defaultProfileId: z.string().uuid().nullable(), personalHidden: z.boolean() }).openapi('ProfilePreferences');
export const SetOwnPhoneRequestSchema = z.object({ phone: PhoneSchema.nullable() }).strict().openapi('SetOwnPhoneRequest');
export const OwnPhoneSchema = z.object({ phone: z.string().nullable() }).openapi('OwnPhone');
export const SetClientContactRequestSchema = z.object({ contactPhone: PhoneSchema.nullable() }).strict().openapi('SetClientContactRequest');
export const ClientContactSchema = z.object({ contactPhone: z.string().nullable() }).openapi('ClientContact');

/** MUT-762 (desk v2): the last filed VAT period, as the desk words it (the accountant's own confirmation; the system files nothing). */
export const LastFiledPeriodSchema = z
  .object({
    periodKey: z.string().openapi({ example: '2026-B5' }),
    kind: z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY']),
    year: z.number().int(),
    firstMonth: z.number().int().min(1).max(12),
    lastMonth: z.number().int().min(1).max(12),
    endDate: z.string().openapi({ example: '2026-10-31' }),
  })
  .openapi('LastFiledPeriod');

/** MUT-1407 (epic MUT-1400): the client's tax identity as a desk row shows it. */
export const ClientIdentitySchema = z
  .object({
    legalName: z.string().nullable(),
    tradeName: z.string().nullable(),
    businessType: BusinessTypeSchema.nullable(),
    activity: ProfileActivitySchema,
    companyNumber: z.string().nullable(),
    idLast4: z.string().nullable(),
    withholdingFileNumber: z.string().nullable(),
    changedByClient: z.array(z.enum(REGISTRATION_FIELDS)).openapi({ description: 'Registration fields the client changed after you last opened the client (after you took the client on, when you never did).' }),
  })
  .openapi('ClientIdentity');

export const AccountantClientWithStatsSchema = AccountantClientSchema.extend({
  entriesThisMonth: z.number().int().nonnegative().nullable().openapi({ description: 'Live expenses and received payments dated in the current calendar month, in the profile’s timezone. Null when ended.' }),
  lastActivityAt: z.string().datetime().nullable().openapi({ description: 'When the newest live expense or received payment was logged. Null when ended or when there is none.' }),
  ownerEmail: z.string().nullable().openapi({ description: 'MUT-762 (desk v2): the owner’s account email. Null for an operator firm (no owner account), and for an ended or locked row. Additive.' }),
  ownerPhone: z.string().nullable().openapi({ description: 'MUT-762: the owner’s own phone (PUT /v1/me/phone), when set. Null otherwise and for an ended or locked row.' }),
  contactPhone: z.string().nullable().openapi({ description: 'MUT-762: your own phone note for this client (PATCH /v1/clients/{profileId}); only you see it. Null when none, and for an ended or locked row.' }),
  lastFiled: LastFiledPeriodSchema.nullable().openapi({ description: 'MUT-762: the latest VAT period you confirmed as filed (by period end); null when none, and for an ended or locked row.' }),
  invoicesSince: z.number().int().nonnegative().nullable().openapi({ description: 'MUT-762: documents in the client’s invoices since the end of `lastFiled` (from the start when none): live receivables by posting date, any origin (issued here, recorded, installment, retainer), plus received payments that settle none. Null for an ended or locked row.' }),
  receiptsSince: z.number().int().nonnegative().nullable().openapi({ description: 'MUT-762: live expenses with a ready receipt dated after the end of `lastFiled` (from the start when none). Null for an ended or locked row.' }),
  receiptsCantClaim: z.number().int().nonnegative().nullable().openapi({ description: 'MUT-762: of `receiptsSince`, the ones that need an allocation number and have none (the expense flag `allocationNumberMissing`, ADR-246); 0 on a profile without firm features. Null for an ended or locked row.' }),
  writtenOffInvoiced: z.number().int().nonnegative().nullable().openapi({ description: 'MUT-1662: owed items the client wrote off after the end of `lastFiled` (from the start when none) while an issued tax invoice stands for them: flagged for you, the write-off touches no document. Null for an ended or locked row. Since 1.415.0-mut1662.' }),
  overdueBills: z.number().int().nonnegative().nullable().openapi({ description: 'MUT-1197: the client’s live OPEN bills past their due date, as of the client’s own today (0 on a profile without bills). Null for an ended or locked row. Additive since 1.294.0-mut1197.' }),
  withoutReceipt: z.array(WithoutBucketCurrencySchema).nullable().openapi({ description: 'MUT-1651 (D10): expenses the owner marked No receipt, per currency (never summed across currencies) with the category shares; no rows (ADR-258). Empty when none; null for an ended or locked row. Additive since 1.361.0-mut1651.' }),
  needsReceiptCount: z.number().int().nonnegative().nullable().openapi({ description: 'MUT-1651 (D10): how many expenses the owner’s Needs receipt lists. Null for an ended or locked row. Additive since 1.361.0-mut1651.' }),
  clientNumber: z.number().int().nullable().optional().openapi({ description: 'MUT-1407: your number for this client (PUT /v1/clients/{profileId}/record); only you see it. Present only while CLIENT_IDENTITY is on, and for a readable row.' }),
  notes: z.string().nullable().optional().openapi({ description: 'MUT-1407: your private notes on this client. Same presence as clientNumber.' }),
  numberOutOfRange: z.boolean().optional().openapi({ description: 'MUT-1407: your number lies outside the range of the client’s current category (its business type changed, or you changed the ranges); the number stays until you save another.' }),
  recordVersion: z.number().int().min(0).optional().openapi({ description: 'MUT-1407: If-Match for PUT /v1/clients/{profileId}/record; 0 when nothing is saved yet.' }),
  identitySeenAt: z.string().datetime().nullable().optional().openapi({ description: 'MUT-1407: when you last opened this client’s identity (stamped by MUT-1410); null when never.' }),
  identity: ClientIdentitySchema.nullable().optional().openapi({ description: 'MUT-1407: the client’s tax identity; null while the profile has none. The ID number only as its last 4.' }),
  viaPartnerLink: z.boolean().openapi({ description: 'MUT-583: the profile’s owner signed up through your partner link (source PARTNER_LINK, not VOID) and you are an active partner; false otherwise (accounts you created or pilot testers get no badge). Since 1.239.0.' }),
  managerUserId: z.string().uuid().nullable().optional().openapi({ description: 'MUT-1549 (ADR-512 d4): the office member who manages this client; null = the owners. Present only while ACCOUNTANT_OFFICE is on and you work in an office. Additive since 1.387.0-mut1549.' }),
  customerId: z.string().uuid().nullable().optional().openapi({ description: 'MUT-1726 (design §17.1): the customer on the office’s books this client is billed as (PUT /v1/clients/{profileId}/customer-link); null when unlinked, and for an ended or locked row. Same presence as managerUserId. Additive since 1.389.0-mut1726.' }),
  officeOwed: z
    .array(z.object({ currency: CurrencySchema, balance: z.string().openapi({ example: '1500.00' }) }).openapi('OfficeOwed'))
    .nullable()
    .optional()
    .openapi({ description: 'MUT-1726 (design §17.2): the office’s balance with that customer per currency, as on its statement (negative = in credit); never summed across currencies; empty when nothing is owed; null when unlinked. Same presence as customerId. Additive since 1.389.0-mut1726.' }),
}).openapi('AccountantClientWithStats');

export const AccountantClientListSchema = z.object({ items: z.array(AccountantClientWithStatsSchema) }).openapi('AccountantClientList');
/** MUT-1837: GET /v1/clients/documents. */
export const ClientDocumentSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(80).openapi({ description: 'A document number, a total or a customer’s name' }),
  limit: z.coerce.number().int().min(1).max(20).default(8),
  mine: z.enum(['true', 'false']).optional().openapi({ description: '`true`: only the clients you manage in your office (the desk’s My clients); no effect without an office' }),
});
/** MUT-1408: GET /v1/clients?idNumber= (CLIENT_IDENTITY on): the readable clients whose profile holds this ID, matched on its digest. */
export const ClientBooksQuerySchema = z.object({ idNumber: z.string().regex(/^\d{8,9}$/, 'An ID number is 8 or 9 digits').optional().openapi({ description: 'MUT-1408: only the readable clients whose profile holds this ID number (digest match; 30 a minute per person). Since 1.343.0-mut1408.' }) });

/** MUT-1151 (ADR-420, SHAAM appendix §20): an attack or impersonation attempt told to the person. */
export const SecurityAlertSchema = z
  .object({
    id: z.string().uuid(),
    /** Plain string so a client never rejects a kind a newer server adds; clients show the kinds they know. */
    kind: z.string().openapi({ example: 'new_device', description: 'locked_out, two_factor_failed, new_device, two_factor_off, two_factor_reset, tax_authority_connected, tax_authority_disconnected, tax_authority_refresh_refused, identity_linked (since 1.618.0-mut1753: a Barmajiyat account was connected)' }),
    at: z.string().datetime(),
    /** new_device: the device's label ("Safari · macOS"); else null. */
    device: z.string().nullable(),
    /** A Tax Authority alert: the profile and its name; else null. */
    profileId: z.string().uuid().nullable(),
    profileName: z.string().nullable(),
  })
  .openapi('SecurityAlert');

export const SecurityAlertsSeenRequestSchema = z.object({ through: z.string().datetime() }).openapi('SecurityAlertsSeenRequest');

/** MUT-710 (D8): the person's two-step sign-in, in Me and GET /v1/me/two-factor. */
export const TwoFactorStateSchema = z
  .object({
    enabled: z.boolean(),
    method: z.enum(['totp', 'email']).nullable(),
    recoveryCodesLeft: z.number().int(),
    /** True while the person owns a profile that issues documents or is connected to the Tax Authority: it can't be turned off. */
    requiredForIssuing: z.boolean(),
  })
  .openapi('TwoFactorState');

/**
 * MUT-787 (ADR-363): the account's roles, stored on the person. `business`: the person chose "For a business" at
 * signup, created or retyped a business profile (never turned off). `accountant`: the
 * operator's flag, set and cleared with desk approval; only the operator changes it. A client-book grant gives neither.
 * `choiceMade` (since 1.225.0-mut787): the person has made the signup choice, business or private, on any client
 * (signup, POST /v1/me/signup-choice, or a business profile). The phone asks the choice only while false.
 */
export const AccountRolesSchema = z.object({ business: z.boolean(), accountant: z.boolean(), choiceMade: z.boolean() }).openapi('AccountRoles');

/** MUT-787 (ADR-363): POST /v1/me/signup-choice, since 1.225.0-mut787. "business" or "private" ("For my own expenses"). */
export const SignupChoiceRequestSchema = z.object({ choice: z.enum(['business', 'private']) }).strict().openapi('SignupChoiceRequest');

/**
 * MUT-1013 (epic MUT-1006): the person's AI receipt reading. `available`: this server reads with AI and one of the
 * person's profiles is on Starter, Solo, Business or Firm (else no switch and no offer; Starter since MUT-1647). `on`: they
 * agreed under the current consent version. `offer`: the review may show the one-line offer (available, off, "Not now"
 * not answered under this consent version, own cap not reached). `cap`: their own AI reads against their own plan's
 * cap, in the window with less room left (MUT-1647: `window`; the week for Starter); null without a plan of their own.
 */
/**
 * MUT-1112 (epic MUT-1110, ADR-386): one person-scope consent of the catalog, as the person stands with it. `version`
 * is the catalog's current version; `answer` the person's latest (any version), null when never answered; `ask` whether
 * a client asks it now (the re-ask rules: a yes is never asked again; a prompt "no" under an older version is asked
 * once more; a no from Settings or You, or under the current version, is final).
 */
export const ConsentStateSchema = z
  .object({
    id: z.string().openapi({ example: 'usage_analytics' }),
    version: z.number().int().positive(),
    answer: z
      .object({
        version: z.number().int().positive(),
        choice: z.enum(['yes', 'no']),
        answeredAt: z.string().datetime(),
      })
      .nullable(),
    ask: z.boolean(),
  })
  .openapi('ConsentState');

/** MUT-2381 (ADR-724): one step of the marketing-email ask after sign-up. */
export const MarketingEmailAskRequestSchema = z.object({ step: z.enum(MARKETING_ASK_STEPS) }).strict().openapi('MarketingEmailAskRequest');
export const MarketingEmailAskResponseSchema = z.object({ marketingEmail: z.boolean().openapi({ description: 'Whether marketing email is on now' }) }).openapi('MarketingEmailAskResponse');

export const ConsentListSchema = z.object({ consents: z.array(ConsentStateSchema) }).openapi('ConsentList');

/** MUT-1112: a device-scope answer, taken in with no person kept: whether it was counted (a prompt answer is; Settings is not). */
export const ConsentCountedSchema = z.object({ id: z.string(), counted: z.boolean() }).openapi('ConsentCounted');

/** MUT-1112: one answer to a consent ask. `legacy` is a version-1 answer a device kept from before the engine, sent once. */
export const AnswerConsentRequestSchema = z
  .object({
    version: z.number().int().positive(),
    choice: z.enum(['yes', 'no']),
    source: z.enum(['prompt', 'settings', 'legacy']),
    surface: z.enum(['ios', 'android', 'portal']),
  })
  .strict()
  .openapi('AnswerConsentRequest');

/**
 * MUT-1112: Operator › Consents. Cumulative prompt answers per consent, version and surface. A count under 5 is null
 * (shown as "<5"), and so is `yesRate` whenever either count is hidden, so no small group can be told apart.
 */
export const OperatorConsentsSchema = z
  .object({
    minShown: z.number().int().positive(),
    rows: z.array(
      z.object({
        consentId: z.string(),
        version: z.number().int().positive(),
        current: z.boolean(),
        surface: z.enum(['ios', 'android', 'portal']),
        yes: z.number().int().nonnegative().nullable(),
        no: z.number().int().nonnegative().nullable(),
        yesRate: z.number().min(0).max(1).nullable(),
      }),
    ),
  })
  .openapi('OperatorConsents');

export const ReceiptAiSchema = z
  .object({
    on: z.boolean(),
    available: z.boolean(),
    offer: z.boolean().openapi({ description: 'The review may show its one-line offer. Since 1.456.0-mut1647 exactly when `ask` is `review` (the old offer is approach (b) of the ask); kept for older clients.' }),
    ask: z
      .enum(['start', 'review', 'home'])
      .nullable()
      .openapi({
        description:
          'MUT-1647: the AI reading ask due now, one of three approaches on one counter (at most 3 asks in 12 months from the first): `start` (the last step of signup, or a one-time start screen), `review` (one line in the review of a receipt or cheque whose reader left a field empty), `home` (the agreement drawer on Home). Null while AI reading is on, not available, spent, or within 30 days of turning it off in Settings. Answer it with POST /v1/me/prompts/receiptAi/answer (later) or PUT /v1/me/receipt-ai (on, with `approach`). Additive since 1.456.0-mut1647.',
      }),
    missedCount: z.number().int().nonnegative().openapi({ description: 'MUT-1647: your own receipts of the last 30 days the reader left a date, total or vendor out of; counted only while `ask` is `home` (0 otherwise). Additive since 1.456.0-mut1647.' }),
    cap: z
      .object({
        used: z.number().int().nonnegative(),
        limit: z.number().int().nonnegative(),
        level: z.enum(['ok', 'near', 'nudge', 'at_cap']),
        resetsOn: z.string().openapi({ example: '2027-01-01', description: 'When this window starts again: the 1st of the next Asia/Jerusalem month, or the next Sunday for the week.' }),
        window: z.enum(['week', 'month']).openapi({ description: 'MUT-1647: which window `used`, `limit`, `level` and `resetsOn` are of: the one with less room left now (the calendar week, Sunday 00:00 Asia/Jerusalem, or the month; `month` on a tie). Additive since 1.456.0-mut1647.' }),
      })
      .nullable(),
  })
  .openapi('ReceiptAi');

/** MUT-1013: turning AI receipt reading on or off; `readFirst` (with `on: true`) is the receipt the review's offer was on. */
export const SetReceiptAiRequestSchema = z
  .object({
    on: z.boolean(),
    readFirst: z.string().uuid().optional().openapi({ description: 'Your own To-review receipt to read first (the review offer); 404 otherwise.' }),
    at: z.enum(['onboarding', 'prompt', 'settings']).optional().openapi({ description: 'MUT-1647: where the person answered (the audit row’s metadata): the signup step, an ask, or the Settings switch. Default settings. Additive since 1.456.0-mut1647.' }),
    approach: z
      .enum(['start', 'review', 'home'])
      .optional()
      .openapi({ description: 'MUT-1647: the ask the yes came from; when it is the one due, turning on records `accept` on it (one show). A stale one still turns on and spends nothing. Additive since 1.456.0-mut1647.' }),
  })
  .strict()
  .openapi('SetReceiptAiRequest');

export const MeSchema = z
  .object({
    user: z.object({
      id: z.string().uuid(),
      email: z.string(),
      displayName: z.string(),
      /** MUT-762 (desk v2): your own phone number as typed (PUT /v1/me/phone); null = none. Additive. */
      phone: z.string().nullable(),
      locale: UserLocaleSchema,
      /** MUT-191: on, nothing dismissed, until the person changes it. */
      malafatSuggestions: MalafatSuggestionsSchema,
    ownSignIn: z.boolean().openapi({ description: 'MUT-596: whether the person has a way in of their own (a password they chose, or a passkey). False only for an account Sign in with Malafat created, until they add one; the portal and app suggest it.' }),
    ownPassword: z.boolean().openapi({ description: 'MUT-596: whether the account has a password the person chose. False for an account Sign in with Malafat created until they set one: Change password then asks for no current password.' }),
      /** MUT-418: the trial's card prompt (all null until the person answers). Additive since 1.59.0-mut418. */
      trialPrompt: TrialPromptSchema,
      /** MUT-370: whether to suggest adding a passkey; null on a server that offers no passkeys. Additive since 1.70.0-mut370. */
      passkeyPrompt: PasskeyPromptSchema.nullable(),
      /** BAR-77: present only for a person with a Barmajiyat link on a server with the passkey service. `passkeys` null = unknown (the offer is hidden); `passkeyDoor` false = the service's kill switch is on. */
      barmajiyatId: z.string().optional().openapi({ description: 'MAL-1837: the person’s Barmajiyat account. Only under a delegated token, and only when they have one. Since 1.668.0-mut2438.' }),
      identity: z.object({ passkeys: z.number().int().min(0).nullable(), passkeyDoor: z.boolean(), email: z.string().optional().openapi({ description: 'MUT-1784: the Barmajiyat account’s verified address, as last seen at a sign-in here. Absent until one is seen, and never under a delegated token. Since 1.699.0-mut1784.' }) }).strict().optional(),
      /**
       * MUT-367 (D16): the account's status, for billing to read. Behind a session it is always ACTIVE: a
       * PENDING_REVIEW or DISABLED account can't sign in. Additive since 1.57.0-mut367.
       */
      status: UserStatusSchema,
      /** MUT-333: set while the account is closing; the portal and the phone then show only Keep my account and Sign out. Additive since 1.67.0-mut333. */
      closure: AccountClosureSchema.nullable(),
      /**
       * MUT-433 (ADR-196): the operator-granted features this person holds, sorted. Plain strings, not an enum, so a
       * client never rejects a name a newer server adds; empty for nearly everyone. Additive since 1.73.0-mut433.
       */
      features: z.array(z.string()),
      /**
       * MUT-459 (ADR-212): present, and true, only for an operator of the portal's console; absent for everyone else,
       * so no one else's /v1/me hints at it. Additive since 1.79.0-mut459.
       */
      operator: z.literal(true).optional(),
      /**
       * MUT-580 (ADR-374): present, and true, only for an active partner while the partner program is on (the portal's
       * Partner entry hangs off it); absent for everyone else. Additive since 1.238.0-mut580.
       */
      partner: z.literal(true).optional(),
      /** MUT-710 (ADR-274 D8): two-step sign-in. Additive since 1.136.0-mut702. */
      twoFactor: TwoFactorStateSchema,
      /** MUT-787 (ADR-363): the account's roles. `business` is the person's own choice; `accountant` is the operator's (partners who create customers). */
      roles: AccountRolesSchema,
      /**
       * MUT-2121 (epic MUT-2120, ADR-638): the profile logging starts in, one per person on every device and the portal
       * (PATCH /v1/me). Null = none chosen, or the chosen profile has left this list (deleted, a firm the person left) or
       * is a hidden Personal: clients then fall to their last used, the first owned business, then Personal. Additive since 1.462.0-mut2121.
       */
      defaultProfileId: z.string().uuid().nullable(),
      /**
       * MUT-2121: the person hid their own Personal profile (PATCH /v1/me). `profiles` still lists it (so clients can offer
       * Show Personal); a client leaves it out of every list, pick, total and count while this is true. Additive since 1.462.0-mut2121.
       */
      personalHidden: z.boolean(),
    }),
    /** Firm profiles in membership order (oldest first), then profiles the caller created (oldest first), then their own personal profile last (MUT-120, MUT-182). */
    profiles: z.array(HostedProfileSchema),
    /**
     * BAR-69 (ADR-711, ux.md §3.2): businesses whose team the person is on in Barmajiyat Identity but where they hold no
     * MTB3A role. Clients list them greyed, "No access in MTB3A", and never open them. Absent when there are none, and
     * for a person not linked to Identity. Additive.
     */
    teamNoAccess: z
      .array(z.object({ id: z.string(), name: z.string().nullable() }).openapi('TeamNoAccessProfile'))
      .optional()
      .openapi({ description: 'BAR-69: TEAM businesses the person is on without an MTB3A role; listed greyed, never opened. Absent when none.' }),
    /**
     * MUT-182: how many profiles the caller owns (the personal one included) and how many they may. BAR-76: where a plan
     * caps the caller's businesses, `maxOwnedProfiles` is that plan's count plus the profiles that never count (the
     * personal one, Malafat-covered businesses), and `businesses` says it as the portal writes it ("2 of 3 businesses").
     */
    limits: z
      .object({
        ownedProfiles: z.number().int().min(0),
        maxOwnedProfiles: z.number().int().min(1),
        businesses: z
          .object({
            owned: z.number().int().min(0).openapi({ description: 'The businesses the caller created that the plan counts: never a co-owned one, the personal profile or a Malafat-covered business. Past `cap` when the person already had more (kept, none added).' }),
            cap: z.number().int().min(0).openapi({ description: 'The plan’s business count (PLAN_LIMITS.businesses).' }),
            plan: z.string().openapi({ description: 'The plan whose count it is (starter, solo, business, firm).' }),
            payPerBusiness: z.literal(true).optional().openapi({ description: 'MUT-2630: at the cap (MUT-2855: or past it, on a plan, pilot or trial), one more business may be made with `billedSeparately` and bought on its bill page. Absent while one waits to be bought. Additive since 1.653.0.' }),
          })
          .optional()
          .openapi({ description: 'BAR-76: present only where a plan caps the caller’s businesses (Starter; the paid plans with PAID_BUSINESS_CAPS on). Additive since 1.506.0-bar76.' }),
      })
      .openapi('ProfileLimits'),
    /**
     * MUT-280 (ADR-098): plain three-letter strings, not the Currency enum, so a client built against this spec
     * never rejects a code a newer server adds.
     */
    currencies: z
      .array(z.string().regex(/^[A-Z]{3}$/))
      .openapi({
        description:
          'Every currency code this server accepts, in its supported order. Clients offer only the codes they also know and ignore the rest. Servers older than MUT-280 omit the field.',
        example: [...SUPPORTED_CURRENCIES],
      }),
    /**
     * MUT-324: the current terms and whether this person accepted them. Null where no terms apply (the portal's
     * signed-out mode). Servers older than MUT-324 omit the field; clients treat that like null.
     */
    // Inline, not the TermsStatus ref: the generator writes a ref's null as `nullable`, which OpenAPI 3.1 ignores,
    // so the portal's generated type lost the null (review pass 2). Inline, it is `type: [object, null]`.
    terms: z.object(TERMS_STATUS_SHAPE).nullable(),
    /**
     * MUT-361 (ADR-181): the lapse gate's verdict on the person, the best state across their profiles: `open` (some
     * profile is ACTIVE or GRACE), `read-only`, or `locked` (every profile LOCKED). It decides the person-level routes
     * (the inbox, the entries feed, New profile); each profile's own gate is its `billing.state`. Null where the gate
     * isn't enforced (the portal's signed-out mode, or a server with BILLING_GATE=false): then nothing is refused.
     * Additive since 1.60.0-mut361.
     */
    billingStanding: z.enum(['open', 'read-only', 'locked']).nullable(),
    /**
     * MUT-559 (ADR-245): profiles other people shared with this person to read as their accountant, oldest first.
     * Never in `profiles`: Capture, widgets and the profile switcher don't see them. Absent where the server has
     * accountant access off. Additive since 1.100.0-mut559.
     */
    clients: z.array(AccountantClientSchema).optional(),
    /**
     * MUT-834 (Q2 = B): the handovers waiting on this person's answer, oldest first: a main owner asked them, a co-owner,
     * to take a profile over (POST /v1/owner-invites/{inviteId}/accept-handover or decline-handover). Absent when there
     * are none or owner invites are off; never in a delegated Me. Additive since 1.284.0-mut834.
     */
    handoverOffers: z.array(HandoverOfferSchema).optional(),
    /**
     * MUT-565 (ADR-251): with `clients`, the cap and the person's Accountant plan. The 4th-client card shows when
     * `cap` is set, `count >= cap` and the plan is neither ACTIVE nor GRACE. Never a price (GET /v1/billing has it).
     * Additive since 1.108.0-mut565.
     */
    clientBooks: ClientBooksSummarySchema.optional(),
    /**
     * MUT-306 (DR12): live firm invitations to this person's address, oldest first, for "Invited" in the profile
     * switchers (accept or decline through POST /v1/invitations/{id}/accept|decline). Absent from servers before it.
     * Additive since 1.261.0-mut306.
     */
    invitations: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            firmName: z.string(),
            /** MUT-2861: as HostedProfile.names. */
            firmNames: BusinessNamesSchema.optional(),
            role: z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']),
            invitedByName: z.string().nullable(),
            expiresAt: z.string().datetime(),
          })
          .openapi('MeFirmInvitation'),
      )
      .optional(),
    /**
     * MUT-731 (ADR-284): the person's plan as the portal's first screens need it. `current` is `currentPlan` (GET
     * /v1/billing). `businesses` is set while the person is on Starter and owns more businesses than it keeps active:
     * with `mustChoose` the portal opens the blocking "Choose your active business" dialog before anything else (Basel
     * Q5: no default; every business is read-only until they pick). `soloTrialOffer`: always false (MUT-2630: there is no
     * trial). Absent where billing is off. Additive since 1.145.0-mut731.
     */
    plan: z
      .object({
        current: z.enum(['starter', 'solo', 'business', 'firm', 'accountant', 'freelancer']).nullable(),
        businesses: z
          .object({ cap: z.number().int(), active: z.array(z.string().uuid()), readOnly: z.array(z.string().uuid()), mustChoose: z.boolean() })
          .nullable(),
        soloTrialOffer: z.boolean(),
      })
      .optional(),
    /**
     * MUT-1013 (epic MUT-1006): AI receipt reading. Absent where billing is off and under a delegated token. Additive
     * since 1.232.0-mut1013.
     */
    receiptAi: ReceiptAiSchema.optional(),
    /**
     * MUT-1060 (epic MUT-1055, D10): the books check, present only while this server has it (BOOKS_CHECK). `full`: some
     * profile of the person's is on a paid plan (Solo, Business, Firm; a running trial is not paid), so its findings and
     * fixes open; `counts`: counts and the upgrade teaser only. Each profile's own access is in GET
     * /v1/books-check/latest. Views show no books-check entry point while this is absent. Additive since 1.286.0-mut1060.
     */
    booksCheck: z.object({ access: z.enum(['full', 'counts']) }).optional(),
    /**
     * MUT-1464 (ADR-479): true when any of the person's support threads has a staff reply they have not seen (the same rule as
     * `unread` in GET /v1/support/threads; a note never counts). Present only while the support desk is on (`support` in features);
     * absent otherwise and in a delegated Me. Additive since 1.333.0-mut1464.
     */
    supportUnread: z.boolean().optional(),
    /**
     * MUT-2083 (ADR-631): true when the bell has something new: an unread accountant message or inquiry, a request waiting
     * for an answer, or a reminder not opened (GET /v1/me/notifications). A dot, not a count. Present only while
     * BUSINESS_HOME is on; absent otherwise and in a delegated Me. Additive (MUT-2083).
     */
    notificationsUnread: z.boolean().optional(),
    /** MUT-981: unread messages from the person's accountants; absent when there are none. Additive since 1.266.0-mut981. */
    unreadAccountantMessages: z.number().int().optional(),
    /**
     * MUT-1711 (ADR-508): per profile the person owns, the accountants' messages in its conversations they have not read
     * (profiles with none left out). Present only while ACCOUNTANT_THREADS is on (`accountant_threads` in features);
     * absent in a delegated Me. Additive since 1.381.0-mut1711.
     */
    accountantUnread: z.array(z.object({ profileId: z.string().uuid(), count: z.number().int() })).optional(),
    /**
     * MUT-1548 (ADR-512): the accountant office the person works in (OWNER = partner, BOOKKEEPER/SUBMITTER = staff), or
     * null. Present only while ACCOUNTANT_OFFICE is on. Set one up with PUT /v1/accountant-office. Additive since 1.386.0-mut1548.
     */
    office: z.object({ profileId: z.string().uuid(), role: z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']) }).nullable().optional(),
    /**
     * MUT-1151 (ADR-420): the newest unseen security alerts (at most 3, newest first); absent when there are none and in
     * a delegated Me. POST /v1/me/security-alerts/seen marks them seen. Additive since 1.280.0-mut710.
     */
    securityAlerts: z.array(SecurityAlertSchema).optional(),
    /**
     * This person must link a Barmajiyat account before anything else answers here (403 BARMAJIYAT_LINK_REQUIRED). Present, and
     * true, only while it is owed on this surface; absent once linked, on an older phone build and while the server's switch is off.
     * Additive since 1.662.0-bar55.
     */
    barmajiyatRequired: z.literal(true).optional(),
    /**
     * MUT-1112 (ADR-386): each person-scope consent with the person's answer and whether to ask it, as GET
     * /v1/me/consents returns them, so a client decides on its launch read. Absent under a delegated token. Additive
     * since 1.250.0-mut1112.
     */
    consents: z.array(ConsentStateSchema).optional(),
    /**
     * MUT-2381 (ADR-724): present only while the person is to be asked once more about marketing email: they left the box
     * off on the self-service sign-up screen at most 7 days ago and were never asked again. A client shows the ask only
     * inside the sign-up flow and reports to POST /v1/me/marketing-email-ask. Additive since 1.520.0-mut2381.
     */
    marketingEmailAsk: z.object({ due: z.literal(true) }).optional(),
    /**
     * MUT-1158: the person's own Claude switch: `on` = they may connect an agent now (AGENT_ACCESS_FOR_ALL or the operator's
     * grant, and not switched off in Settings). `features` names `agent_access` exactly when it is on. Absent under a
     * delegated token. Additive since 1.416.0-mut1158.
     */
    agentAccess: z.object({ on: z.boolean() }).optional(),
    /** MUT-2258 (ADR-661): present only for a reviewer while the review desk is on for him (REVIEW_DESK or his `review_desk` grant): his items still to act on (open and to confirm). Additive since 1.496.0-mut2258. */
    reviewer: z.object({ open: z.number().int() }).optional(),
    /** MUT-2449 (epic MUT-2445, ADR-750): the person's own space. Absent while `personal_you` is not in features. */
    /**
     * MUT-2420 (ADR-785): the countries with rules of their own, and what each brings; any other country brings none of it.
     * Present only with `core_invoicing` in features. Additive since 1.657.0-mut2420.
     */
    countryLayers: z.array(z.object({ country: z.string(), currency: z.string(), capabilities: z.array(z.enum(JURISDICTION_CAPABILITIES)) })).optional(),
    you: z
      .object({ profileId: z.string().uuid() })
      .strict()
      .optional()
      .openapi({ description: 'MUT-2449: which of `profiles` is You, the person: the built-in Personal profile. Another profile typed PERSONAL is not. Present only with `personal_you` in features.' }),
  })
  .openapi('Me');

const profileName = z.string().trim().min(1).max(80);

/** MUT-182: POST /v1/profiles — a standalone profile the caller will own. Never a Malafat organization; nothing here can link one. */
/**
 * MUT-788: a business's full address, entered at signup. The country is ISO 3166-1 alpha-2 in capitals; the server keeps no
 * country list yet, so any two capitals are accepted.
 */
export const OrganizationAddressSchema = z
  .object({
    line1: z.string().trim().min(1).max(200),
    city: z.string().trim().min(1).max(100),
    postalCode: z.string().trim().min(1).max(20).optional(),
    country: z.string().regex(/^[A-Z]{2}$/),
  })
  .strict()
  .openapi('OrganizationAddress');

// ---- MUT-1472 / MUT-1606: payment-account inputs (here, before the profile requests that reuse them) ----

/** Long enough that a pasted full number reaches the server's own check (422 LOOKS_LIKE_ACCOUNT_NUMBER), never echoed. */
const accountTailInput = z.string().max(64).openapi({ description: 'Exactly the last 4 digits. More digits answer 422 VALIDATION_FAILED reason LOOKS_LIKE_ACCOUNT_NUMBER; anything else TAIL_INVALID.', example: '4417' });
const accountIssuerInput = z.string().max(200).openapi({ description: 'MUT-1639: CARD only (ISSUER_ONLY_FOR_CARD), up to 40 characters (ISSUER_TOO_LONG), never a number (LOOKS_LIKE_ACCOUNT_NUMBER). Empty is none. Since 1.373.0-mut1639.' });
const accountLabelInput = z.string().max(200).openapi({ description: 'Up to 40 characters (LABEL_TOO_LONG). 5 or more digits in a row (spaces, dashes, dots ignored) answer 422 LOOKS_LIKE_ACCOUNT_NUMBER. Empty is none.' });
const bankCodeInput = z.string().max(8).openapi({ description: 'BANK only (BANK_CODE_ONLY_FOR_BANK): the 1 to 3 digit Israeli bank code (BANK_CODE_INVALID). Empty is none.' });

/**
 * MUT-1606 (ADR-488): the printed account's transfer details. Lengths here are generous so a long value reaches the
 * server's own checks (422 VALIDATION_FAILED, details.reason + details.field, never the value). Owners and co-owners
 * only (403 ROLE_NOT_PERMITTED { action: paymentAccounts.transferDetails }); 422 FEATURE_OFF while BUSINESS_DETAILS is off.
 */
const TRANSFER_REASONS =
  'Reasons: TRANSFER_BANK_ONLY (a card), BANK_DETAILS_INVALID (with an Israeli bankCode the branch is up to 3 digits and the account 4 to 9; otherwise up to 4 and 4 to 20), IBAN_INVALID (ISO 13616, mod-97, the country’s length), IBAN_MISMATCH (an IL IBAN naming another bank, branch or account), TAIL_MISMATCH (the number’s last 4 digits are not the tail), FIELD_TOO_LONG, NOT_ON_DOCUMENTS (branch, number, holder or IBAN for an account not printed on invoices), TRANSFER_DETAILS_REQUIRED (printing needs an account number and a bank code or name).';
export const TransferDetailsInputSchema = z.object({
  bankName: z.string().max(200).nullable().optional().openapi({ description: 'A bank outside the Israeli list (≤ 60). Empty is none.' }),
  branchCode: z.string().max(16).nullable().optional().openapi({ description: 'Digits (spaces and dashes dropped).' }),
  accountNumber: z.string().max(64).nullable().optional().openapi({ description: 'Digits (spaces, dashes and dots dropped); its last 4 are the tail.' }),
  holderName: z.string().max(200).nullable().optional().openapi({ description: 'As the bank holds it (≤ 80).' }),
  iban: z.string().max(64).nullable().optional().openapi({ description: 'Spaces and case ignored.' }),
  onDocuments: z.boolean().optional().openapi({ description: 'True prints it on invoices: the profile’s earlier printed account stops being printed and loses its full details. False, or archiving it, clears its own.' }),
});


const billingText = (max: number) => z.string().trim().min(1).max(max);
/** MUT-2418 (ADR-785): a business's own billing address. Its country picks its rules. */
export const SaveBillingDetailsRequestSchema = z
  .object({ legalName: billingText(200), line1: billingText(200), city: billingText(100), postalCode: billingText(20).nullable().optional(), country: z.string().openapi({ description: 'ISO 3166-1 alpha-2', example: 'GB' }), taxNumber: billingText(32).nullable().optional().openapi({ description: 'Kept as typed; no country’s format is checked' }) })
  .strict()
  .openapi('SaveBillingDetailsRequest');
export const CreateProfileRequestSchema = z
  .object({
    name: profileName,
    type: ProfileTypeSchema,
    defaultCurrency: CurrencySchema,
    /** MUT-2773: the currencies the business works with; the default is always kept. BUSINESS only. Additive since 1.664.0-mut2773. */
    currencies: z.array(CurrencySchema).min(1).optional(),
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }),
    /**
     * MUT-731 (ADR-284, Basel Q9): a business carried over from the free app. It is never refused for the plan's business
     * count (only the 6-profile limit): on Starter the extras arrive read-only and the person picks the active one.
     * Additive since 1.145.0-mut731.
     */
    carriedOver: z.boolean().optional(),
    /**
     * MUT-2630: a business past the plan's count, paid for on its own bill page. Honoured where `/v1/me`
     * `limits.businesses.payPerBusiness` is true; it starts read-only until its line is bought. Additive since 1.653.0.
     */
    billedSeparately: z.literal(true).optional(),
    /** MUT-788: a BUSINESS profile's full address. Refused on a PERSONAL profile. */
    address: OrganizationAddressSchema.optional(),
    /** MUT-1296: the business issues its invoices in another system. True only with `type: 'BUSINESS'`. Additive since 1.316.0-mut1296. */
    issuesInvoicesElsewhere: z.boolean().optional(),
    /**
     * MUT-1406 (ADR-474): a BUSINESS profile's business type, asked at setup, and its income-tax track when the person
     * chose it there (a company's is COMPANY; a nonprofit has none; a track that does not fit the type is 422
     * VALIDATION_FAILED, details.reason FIELD_NOT_FOR_TYPE, before the profile is made). Refused on a PERSONAL profile;
     * ignored while CLIENT_IDENTITY is off. Additive since 1.327.0-mut1406.
     */
    taxIdentity: z.object({ businessType: BusinessTypeSchema, incomeTaxTrack: IncomeTaxTrackSchema.optional() }).strict().optional(),
    /**
     * MUT-2420 (ADR-785): the business's billing details, confirmed as it is made (one transaction): their country picks its
     * rules. A country that is none is 422 COUNTRY_INVALID, before the profile is made. BUSINESS only. Additive since
     * 1.657.0-mut2420.
     */
    billingDetails: SaveBillingDetailsRequestSchema.optional(),
    /** MUT-1606 (ADR-488): customers pay this business by transfer (null = Later). BUSINESS only; 422 FEATURE_OFF while BUSINESS_DETAILS is off. Additive since 1.344.0-mut1606. */
    customersPayByTransfer: z.boolean().nullable().optional(),
    /**
     * MUT-1606 (ADR-488): the business's receiving bank account, created with the profile (one transaction) as its
     * account printed on invoices. Needs an account number and a bankCode or bankName; the same checks as POST
     * /v1/payment-accounts. BUSINESS only. Additive since 1.344.0-mut1606.
     */
    transferAccount: z
      .object({
        bankCode: bankCodeInput.nullable().optional(),
        label: accountLabelInput.nullable().optional(),
        currency: CurrencySchema.nullable().optional(),
      })
      .merge(TransferDetailsInputSchema.omit({ onDocuments: true }))
      .strict()
      .optional(),
  })
  .strict()
  .refine((body) => body.customersPayByTransfer === undefined || body.customersPayByTransfer === null || body.type === 'BUSINESS', { message: 'only a BUSINESS profile answers how its customers pay', path: ['customersPayByTransfer'] })
  .refine((body) => body.transferAccount === undefined || body.type === 'BUSINESS', { message: 'a transfer account belongs to a BUSINESS profile', path: ['transferAccount'] })
  .refine((body) => body.currencies === undefined || body.type === 'BUSINESS', { message: 'only a BUSINESS profile chooses its currencies', path: ['currencies'] })
  .refine((body) => body.billingDetails === undefined || body.type === 'BUSINESS', { message: 'billing details belong to a BUSINESS profile', path: ['billingDetails'] })
  .refine((body) => body.address === undefined || body.type === 'BUSINESS', { message: 'an address belongs to a BUSINESS profile', path: ['address'] })
  .refine((body) => body.taxIdentity === undefined || body.type === 'BUSINESS', { message: 'a business type belongs to a BUSINESS profile', path: ['taxIdentity'] })
  .refine((body) => body.issuesInvoicesElsewhere !== true || body.type === 'BUSINESS', { message: 'only a BUSINESS profile issues its invoices in another system', path: ['issuesInvoicesElsewhere'] })
  .openapi('CreateProfileRequest');

/** MUT-182: PATCH /v1/profiles/{id}. A changed `type` replaces the profile's expense categories (preview it first). */
export const UpdateProfileRequestSchema = z
  .object({
    name: profileName.optional(),
    defaultCurrency: CurrencySchema.optional(),
    /** MUT-2773: the currencies the business works with; the default is always kept. BUSINESS only (409 NOT_BUSINESS). Additive since 1.664.0-mut2773. */
    currencies: z.array(CurrencySchema).min(1).optional(),
    type: ProfileTypeSchema.optional(),
    /** MUT-1296: the business issues its invoices in another system. BUSINESS profiles only (409 NOT_BUSINESS). Additive since 1.316.0-mut1296. */
    issuesInvoicesElsewhere: z.boolean().optional(),
    /** MUT-1468: a new bill's default due days, 0..365. BUSINESS profiles only (409 NOT_BUSINESS). Additive since 1.331.0-mut1468. */
    billTermDays: z.number().int().min(0).max(365).optional(),
    /** MUT-1606 (ADR-488): customers pay by transfer; null = not asked (Later). BUSINESS only (409 NOT_BUSINESS); 422 FEATURE_OFF while BUSINESS_DETAILS is off. Additive since 1.344.0-mut1606. */
    customersPayByTransfer: z.boolean().nullable().optional(),
    /** MUT-2028 (epic MUT-2025): the VAT choice an Owed opens on: true VAT included, false Before VAT (the default). BUSINESS profiles only (409 NOT_BUSINESS). Since 1.443.0-mut2028. */
    owedPricesIncludeVat: z.boolean().optional(),
    /** MUT-1962 (ADR-554, ONE_BUSINESS_IDENTITY; 422 FEATURE_OFF while off): the business's address, owned by the profile and copied onto the details printed on documents. BUSINESS only (409 NOT_BUSINESS); once invoicing is set up a change needs the second sign-in step (403 TWO_FACTOR_SETUP_REQUIRED). Additive since 1.427.0-mut1962. */
    address: OrganizationAddressSchema.optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one of name, defaultCurrency, currencies, type, issuesInvoicesElsewhere, billTermDays, customersPayByTransfer, owedPricesIncludeVat, address' })
  .openapi('UpdateProfileRequest');

export const ProfileIdParamSchema = z.object({ profileId: z.string().uuid().openapi({ param: { name: 'profileId', in: 'path' } }) });

/** MUT-373: DELETE /v1/profiles/{profileId}/owners/{userId} — yourself to leave, a co-owner to remove them. */
export const ProfileOwnerParamSchema = ProfileIdParamSchema.extend({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });

/** MUT-373: `left` when you named yourself, `removed` when you named a co-owner. */
export const RemoveProfileOwnerResponseSchema = z.object({ result: z.enum(['left', 'removed']) }).openapi('RemoveProfileOwnerResponse');

export const ProfileTypeChangeQuerySchema = z.object({ to: ProfileTypeSchema });

/** MUT-182: what changing a profile's type does — or did — to its expenses and categories. */
const profileTypeChangeShape = {
  /** Live expenses that had a category and are left uncategorized. */
  uncategorizedExpenses: z.number().int().min(0),
  /** Every category the profile had, custom and archived ones included. */
  deletedCategories: z.number().int().min(0),
  /** The preset that replaces them. */
  preset: z.enum(['lawFirm', 'personal', 'general']),
};
export const ProfileTypeChangeSchema = z.object(profileTypeChangeShape).openapi('ProfileTypeChange');

export const UpdateProfileResponseSchema = z
  // An unnamed copy, so making it nullable here can't make the preview's ProfileTypeChange component nullable too.
  .object({ profile: HostedProfileSchema, typeChange: z.object(profileTypeChangeShape).nullable() })
  .openapi('UpdateProfileResponse');

/** POST /v1/device-sessions response (MUT-64): the bearer token a native app stores, plus the same Me payload the portal gets from its cookie. */
export const DeviceSessionSchema = MeSchema.extend({
  /** Authorization: Bearer <token> on every subsequent request. Shown once; the server keeps only its digest. */
  token: z.string(),
  /**
   * MUT-1044 (ADR-378): only on POST /v1/device-sessions/code when the sign-in just created the account and the partner
   * program is on: whether the new account is a partner's referral (a VOID self or colleague referral is not). Never the
   * partner or the code. Additive since 1.239.0-partner.
   */
  referred: z.boolean().optional(),
}).openapi('DeviceSession');

export const RevokeSessionsResponseSchema = z
  .object({
    revoked: z.number().int().min(0),
    agentGrantsRevoked: z.number().int().min(0).openapi({ description: 'MUT-434 (D12): connected agents disconnected too' }),
  })
  .openapi('RevokeSessionsResponse');

// ---- Per-user feature flags (MUT-433, ADR-196) ------------------------------

export const FeatureGrantResponseSchema = z
  .object({
    feature: z.string(),
    /** When the flag was turned on; unchanged by a second grant. */
    grantedAt: z.string().datetime(),
    /** False when it was already on (nothing changed, nothing audited). */
    granted: z.boolean(),
  })
  .openapi('FeatureGrantResponse');

/** MUT-459 (ADR-212): the operator mark after a grant or revoke by the admin token. */
export const OperatorMarkResponseSchema = z
  .object({
    userId: z.string().uuid(),
    operator: z.boolean(),
    /** When the person became an operator; unchanged by a second grant, null once revoked. */
    operatorAt: z.string().datetime().nullable(),
    /** False when nothing changed (nothing audited). */
    changed: z.boolean(),
  })
  .openapi('OperatorMarkResponse');

export const FeatureRevokeResponseSchema = z
  .object({ feature: z.string(), /** False when it was already off. */ revoked: z.boolean() })
  .openapi('FeatureRevokeResponse');

export const OperatorFeatureStateRequestSchema = z
  .object({ on: z.boolean(), reason: z.string().trim().min(1).max(500).openapi({ description: 'Why, kept with the row and in the audit log.' }) })
  .openapi('OperatorFeatureStateRequest');

export const OperatorFeatureStateResponseSchema = z
  .object({ feature: z.string(), on: z.boolean(), changed: z.boolean() })
  .openapi('OperatorFeatureStateResponse');

export const FeatureHoldersSchema = z
  .object({
    feature: z.string(),
    /** Everyone holding the feature now, oldest grant first. */
    holders: z.array(z.object({ userId: z.string().uuid(), email: z.string(), grantedAt: z.string().datetime() })),
  })
  .openapi('FeatureHolders');

// ---- One-time setup links (MUT-235, ADR-088) -------------------------------

/** NIST SP 800-63B length rule; no composition rules. Length is counted in UTF-16 units, so an emoji counts as two. */
export const NewPasswordSchema = z
  .string()
  .min(NEW_PASSWORD_POLICY.minLength)
  .max(NEW_PASSWORD_POLICY.maxLength)
  // MUT-2244: a password on the common-password list is refused (422 VALIDATION_FAILED, details.reason PASSWORD_COMMON); no composition rules.
  .refine((password) => !isCommonPassword(password), { message: 'is a commonly used password', params: { reason: COMMON_PASSWORD_REASON } })
  .openapi('NewPassword', { description: `${NEW_PASSWORD_POLICY.minLength} to ${NEW_PASSWORD_POLICY.maxLength} characters; no composition rules; a commonly used password (the breach lists' first guesses) is refused.` });

export const BarmajiyatIdTokenSchema = z.string().min(20).max(8192);
export const onePasswordOrIdToken = (body: { password?: string | undefined; idToken?: string | undefined }) => (body.password === undefined) !== (body.idToken === undefined);

const SetupTokenSchema = z.string().regex(SETUP_TOKEN_PATTERN, 'must be a setup-link token');

const ValidHoursSchema = z.number().int().min(SETUP_LINK_POLICY.minHours).max(SETUP_LINK_POLICY.maxHours);

export const IssueSetupLinkRequestSchema = z
  .object({
    /** Defaults to 72. */
    validHours: ValidHoursSchema.optional(),
    /** A suspected takeover: the current password stops working and every session is signed out now, not when the link is used. */
    lock: z.boolean().default(false),
  })
  .openapi('IssueSetupLinkRequest');

export const IssueSetupLinkResponseSchema = z
  .object({
    user: UserSummarySchema,
    setupLink: SetupLinkSchema,
    /** Whether the password was cleared and every session revoked by this call: what the server did, not what was asked. */
    lock: z.boolean(),
  })
  .openapi('IssueSetupLinkResponse');

export const SetupLinkCheckRequestSchema = z.object({ token: SetupTokenSchema }).openapi('SetupLinkCheckRequest');

/**
 * MUT-2266 (ADR-703): the site page that brought a sign-up, as the website's link handed it to the portal. Each value
 * is a short string checked against its list by `sanitizeSiteAcquisition` (analytics/site-acquisition.ts): an unknown
 * value is dropped (never stored, never a 422), unknown keys are stripped. Never a referrer, URL, path or free text.
 */
const acquisitionValue = z.string().max(64).optional();
export const SiteAcquisitionInputSchema = z
  .object({ from: acquisitionValue, tool: acquisitionValue, lang: acquisitionValue, ref_kind: acquisitionValue, ai_source: acquisitionValue, utm_campaign: acquisitionValue })
  .openapi('SiteAcquisitionInput');

/** MUT-2266: the stored shape (enums only), as the operator reads it. */
export const SiteAcquisitionSchema = z
  .object({
    from: z.enum(SITE_FROM),
    lang: z.enum(SITE_LANGS),
    ref_kind: z.enum(SITE_REF_KINDS),
    tool: z.enum(SITE_TOOLS).optional(),
    ai_source: z.enum(SITE_AI_SOURCES).optional(),
    utm_campaign: z.enum(SITE_CAMPAIGNS).optional(),
  })
  .openapi('SiteAcquisition');

const SiteSignupBucketSchema = z.object({ value: z.string(), signups: z.number().int().min(0), documented: z.number().int().min(0), paying: z.number().int().min(0) }).openapi('SiteSignupBucket');

/** MUT-2268: site-attributed sign-ups since a day, counts only (no id, name or address). */
export const SiteSignupSummarySchema = z
  .object({
    since: z.string(),
    signups: z.number().int().min(0),
    documented: z.number().int().min(0),
    paying: z.number().int().min(0),
    by: z.object({ from: z.array(SiteSignupBucketSchema), tool: z.array(SiteSignupBucketSchema), lang: z.array(SiteSignupBucketSchema), ref_kind: z.array(SiteSignupBucketSchema), ai_source: z.array(SiteSignupBucketSchema) }),
    pages: z.array(SiteSignupBucketSchema),
    /** The weekly pulse line, e.g. "Site sign-ups this week: 3 (top: tool vat ar 2, chatgpt 1; first document 1, paying 0)". */
    line: z.string(),
  })
  .openapi('SiteSignupSummary');

export const SiteSignupSummaryQuerySchema = z.object({
  since: z.string().optional().openapi({ param: { name: 'since', in: 'query' }, description: 'YYYY-MM-DD (UTC); accounts created on or after it. Default: 7 days ago.', example: '2026-12-14' }),
});

/** MUT-365: a paid plan and billing period a person chose before they had an account. */
export const WantedPlanSchema = z
  .object({ plan: z.enum(PLAN_NAMES), period: z.enum(['month', 'year']) })
  .strict()
  .openapi('WantedPlan');

export const SetupLinkCheckResponseSchema = z
  .discriminatedUnion('state', [
    z.object({
      state: z.literal('valid'),
      email: z.string(),
      locale: UserLocaleSchema,
      purpose: SetupLinkPurposeSchema,
      expiresAt: z.string().datetime(),
      /** MUT-324: the terms version the setup page shows and sends back as `acceptedTermsVersion`. */
      termsVersion: TermsVersionSchema,
      /** MUT-710 (D11): the person's second step, which redeeming this link asks for; null when two-step sign-in is off. */
      twoFactor: z.object({ method: z.enum(['totp', 'email']) }).nullable().optional(),
      /**
       * MUT-765 (ADR-294): present only on the link of an account an accountant created. The page names who set it up
       * and for which business, and asks for the claim code first (POST /v1/account-setup/claim-code); `codeLocked`
       * after five wrong codes (ask the accountant for a new one). Additive since 1.160.0-mut765.
       */
      claim: z.object({ accountantName: z.string().nullable(), businessName: z.string().nullable(), /** MUT-2861. */ businessNames: BusinessNamesSchema.optional(), codeLocked: z.boolean() }).optional(),
      /** MUT-365: SIGNUP only: the plan chosen with the sign-up (null when none); absent on other links. Additive since 1.323.0-mut365. */
      wantedPlan: WantedPlanSchema.nullable().optional(),
      /**
       * MUT-2318 (ADR-724): SIGNUP only: true when the sign-up screen already took the current terms, so the page shows
       * no terms box and the redeem needs no `acceptedTermsVersion`. False or absent: the page asks as before.
       * Additive since 1.509.0-mut2318.
       */
      termsAccepted: z.boolean().optional(),
      /** MUT-2598/2600: true while this link is redeemed with a Barmajiyat ID token, not a password. Additive since 1.639.0-mut2598. */
      barmajiyat: z.boolean().optional(),
    }),
    z.object({
      state: z.enum(['expired', 'used', 'superseded', 'invalid']),
      /**
       * MUT-368 (D2): what a dead link was for, so the page offers the right "Send a new link" (SIGNUP → signup, SETUP
       * and RESET → recovery). Only the token's holder learns it; absent for `invalid` (no link to name). Additive since
       * 1.58.0-mut368.
       */
      purpose: SetupLinkPurposeSchema.optional(),
      /**
       * MUT-769 (ADR-320): true when the dead link was one an accountant's customer was sent (MUT-764). The page says to
       * ask the accountant for a new one and offers no self-service link: recovery mails nothing for an unclaimed
       * provisioned account (B7). Like `purpose`, only the token's holder learns it. Additive since 1.211.0-mut769.
       */
      provisioned: z.literal(true).optional(),
    }),
  ])
  .openapi('SetupLinkCheckResponse');

export const SetupLinkRedeemRequestSchema = z
  .object({
    token: SetupTokenSchema,
    /** Omitted when `idToken` is sent. Refused (409 BARMAJIYAT_REQUIRED) while SIGNUP_BARMAJIYAT_ONLY is on. */
    password: NewPasswordSchema.optional(),
    /** MUT-2599/2600: a Barmajiyat Identity ID token whose verified address is this link's, instead of a password. The account is connected to it and has no password of MTB3A's own. */
    idToken: BarmajiyatIdTokenSchema.optional(),
    /**
     * MUT-324: the terms version the person ticked "I agree" to (the check's `termsVersion`). Optional in the schema
     * so a page opened before the terms existed gets 409 TERMS_VERSION_STALE, not a password-policy 422.
     */
    acceptedTermsVersion: TermsVersionSchema.optional(),
    /** The language of the terms text the person read; the account's language when omitted. */
    termsLocale: UserLocaleSchema.optional(),
    /** MUT-354: the client release that showed the setup page. */
    clientRelease: ClientReleaseSchema.optional(),
    /** MUT-366, SIGNUP links only: the new account's name; the address's local part when omitted. */
    displayName: z.string().trim().min(1).max(200).optional(),
    /** MUT-366: required for a SIGNUP link (the personal profile's currency, MUT-120); ignored otherwise. */
    defaultCurrency: CurrencySchema.optional(),
    /** MUT-366: required for a SIGNUP link (the personal profile's IANA timezone); ignored otherwise. */
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
    /**
     * MUT-710 (ADR-274 D11): a person with two-step sign-in on proves it for every person link (setup, reset, an
     * operator's link after --lock): the challenge from POST /v1/account-setup/two-factor and its code, or a recovery code.
     */
    challengeToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
    code: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/).optional(),
    recoveryCode: z.string().min(8).max(20).optional(),
    /** MUT-765: required on the link of an account an accountant created (the check's `claim`): the six digits he said. */
    claimCode: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/).optional(),
    /** MUT-788, SIGNUP links only: "For a business" on the signup choice gives the new account the business role. MUT-787: false records the private choice (`roles.choiceMade`); absent records no choice. Ignored for other links. */
    business: z.boolean().optional(),
    /**
     * MUT-2377 (ADR-728): the person's own answer about marketing email, on the link of an account an accountant created
     * (the check's `claim`): true or false replaces what the accountant recorded; absent keeps it. Ignored for other
     * links. Additive since 1.519.0-mut2377.
     */
    marketingEmail: z.boolean().optional(),
  })
  .refine(onePasswordOrIdToken, { message: 'Send password or idToken', path: ['password'] })
  .openapi('SetupLinkRedeemRequest');

/** MUT-765: the claim code alone, checked before the password step. */
export const SetupLinkClaimCodeRequestSchema = z.object({ token: SetupTokenSchema, claimCode: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/) }).openapi('SetupLinkClaimCodeRequest');
export const SetupLinkClaimCodeResponseSchema = z
  .object({
    ok: z.literal(true),
    /**
     * MUT-2377 (ADR-728): the marketing-email choice on record for this person, which the setup page's box starts from;
     * null when there is none. Given only after the right code, never by the check. Additive since 1.519.0-mut2377.
     */
    marketingEmail: z.boolean().nullable(),
  })
  .openapi('SetupLinkClaimCodeResponse');

/** MUT-710 (D11): what a setup link's second step needs, from POST /v1/account-setup/two-factor (the TWO_FACTOR_REQUIRED details). */
export const SetupLinkTwoFactorResponseSchema = z
  .object({
    challengeToken: z.string(),
    method: z.enum(['totp', 'email']),
    expiresAt: z.string().datetime(),
    emailHint: z.string().optional(),
  })
  .openapi('SetupLinkTwoFactor');

// ---- MUT-559 (ADR-245): accountant grants ---------------------------------------

/** What an owner sees of one accountant's access to their profile. */
export const AccountantGrantSchema = z
  .object({
    id: z.string().uuid(),
    /** The invited address while pending; once active, the address of the account that accepted (D4: maybe a colleague's). */
    email: z.string(),
    /** The accountant's name once they have accepted; null while pending. */
    name: z.string().nullable(),
    /** `expired`: pending past its 14 days; invite again (the old invite is replaced). */
    status: z.enum(['pending', 'expired', 'active', 'left', 'declined']),
    invitedAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    acceptedAt: z.string().datetime().nullable(),
    /** Stamped at most once an hour. */
    lastViewedAt: z.string().datetime().nullable(),
    /** MUT-612 (since 1.247.0): when the accountant left, on a `left` row (listed for 30 days, no action); null otherwise. */
    leftAt: z.string().datetime().nullable().optional(),
    /** MUT-1548 (ADR-512 d4): the office that holds the access (its name), while ACCOUNTANT_OFFICE is on and the grant has one. Staff are never named. Additive since 1.386.0-mut1548. */
    office: z.object({ name: z.string() }).optional(),
    /** MUT-1725 (ADR-512 d5): the accountant records and amends in this profile's expenses, receipts, income, owed and customers; never issuing, Sharing or settings. Present only while ACCOUNTANT_WRITE is on. Additive since 1.388.0-mut1725. */
    canWrite: z.boolean().optional(),
  })
  .openapi('AccountantGrant');

/** MUT-1725: the owner's write switch on an accountant's access. */
export const SetAccountantWriteRequestSchema = z.object({ canWrite: z.boolean() }).strict().openapi('SetAccountantWriteRequest');

export const AccountantGrantListSchema = z
  .object({ items: z.array(AccountantGrantSchema), limit: z.number().int().openapi({ description: 'The most pending and active accountants one profile may have (409 ACCOUNTANT_LIMIT past it)' }) })
  .openapi('AccountantGrantList');

export const EarlierAccessSchema = z.enum(['ASK', 'KEEP', 'NEW_ONLY']).openapi('EarlierAccessChoice', {
  description: 'MUT-2781, for someone who had access to this business before. ASK: send nothing and answer 409 CONFLICT, details.reason EARLIER_ACCESS { role, from, until }. Left out: NEW_ONLY. The earlier role never comes back.',
});
export type EarlierAccessChoice = z.infer<typeof EarlierAccessSchema>;

export const InviteAccountantRequestSchema = z
  .object({
    email: z.string().trim().max(254).email(),
    /** The invite mail's language (and the account's, if the accountant signs up from it). The inviter's when omitted. */
    locale: UserLocaleSchema.optional(),
    /** MUT-1725 (ADR-512 d5): whether the accountant may record and amend; on when omitted. Kept while ACCOUNTANT_WRITE is off; it takes effect when it is on. Additive since 1.388.0-mut1725. */
    canWrite: z.boolean().optional(),
    earlierAccess: EarlierAccessSchema.optional(),
  })
  .openapi('InviteAccountantRequest');

/** MUT-764 (accountant channel): an approved accountant creates a customer's account and business profile. */
export const ProvisionCustomerRequestSchema = z
  .object({
    /** The customer's address; the setup link is mailed here. */
    email: z.string().trim().max(254).email(),
    displayName: z.string().trim().min(1).max(120),
    /** The customer's business profile, the one the accountant then reads. */
    profileName,
    defaultCurrency: CurrencySchema,
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }),
    /** The account's language and the setup mail's. The accountant's own when omitted. */
    locale: UserLocaleSchema.optional(),
    /**
     * MUT-1352 (ADR-469): a free trial from today (Asia/Jerusalem; today is day 1). In the pilot window `plan` is left out
     * or BUSINESS and `days` is 1..60; after it `plan` is required and `days` is 1..30. Omitted = no trial, as before.
     * Additive since 1.324.0-mut1352.
     */
    trial: z.object({ days: z.number().int().min(1).max(90), plan: z.enum(['SOLO', 'BUSINESS', 'FIRM']).optional() }).strict().optional(),
    /**
     * MUT-2375 (ADR-728): true when the customer told you they agree to marketing email; recorded as said through you,
     * never as their own answer. False or absent records nothing (off). Ignored when the address already has an account.
     * Additive since 1.518.0-mut2375.
     */
    marketingEmail: z.boolean().optional(),
  })
  .strict()
  .openapi('ProvisionCustomerRequest');

/** MUT-2375 (ADR-728): the customer's marketing-email choice, as the accountant records it. */
export const ProvisionedMarketingEmailRequestSchema = z.object({ on: z.boolean() }).strict().openapi('ProvisionedMarketingEmailRequest');
export const ProvisionedMarketingEmailSchema = z
  .object({ marketingEmail: z.boolean().nullable().openapi({ description: 'The choice on record now; null when the person has answered themselves (nothing was changed).' }) })
  .openapi('ProvisionedMarketingEmail');

/**
 * MUT-1352 (ADR-469): a trial an accountant gave. Days are Asia/Jerusalem calendar days: `startDay` is day 1, `lastDay`
 * the last covered day (show this one), `endsAt` the instant it ends (23:59:59 local on `lastDay`).
 */
export const AccountantTrialSchema = z
  .object({
    phase: z.enum(['pilot', 'after']),
    tier: z.enum(['SOLO', 'BUSINESS', 'FIRM']),
    startDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    lastDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endsAt: z.string().datetime(),
    /** Days from `startDay` to `lastDay`, both counted. */
    days: z.number().int(),
  })
  .openapi('AccountantTrial');

/** MUT-1352: on the desk, the trial plus what Change length allows. */
export const DeskTrialSchema = AccountantTrialSchema.extend({
  /** The most days Change length allows now, counted from `startDay` (60, 90 once lifted, 30 after the pilot). */
  maxDays: z.number().int(),
  /** False once the pilot window closed for a pilot trial, or when another live grant covers the customer. */
  changeable: z.boolean(),
}).openapi('DeskTrial');

/** MUT-1352 (plan T7): Change length. `days` counts from the trial's first day. */
export const AccountantTrialChangeRequestSchema = z.object({ days: z.number().int().min(1).max(90) }).strict().openapi('AccountantTrialChangeRequest');

export const ProvisionedCustomerSchema = z
  .object({
    status: z.literal('created'),
    customer: z.object({ userId: z.string().uuid(), email: z.string(), displayName: z.string() }),
    profile: z.object({ id: z.string().uuid(), name: z.string() }),
    /** Six digits, in the first answer only: a replay of the same Idempotency-Key never carries it. The accountant tells it to the customer. */
    claimCode: z.string().regex(/^\d{6}$/).optional(),
    /** When the mailed link stops working. */
    linkExpiresAt: z.string().datetime(),
    /** Whether the mail with the link was handed to the mail service. The link itself is never in any response. */
    mailSent: z.boolean(),
    /** MUT-1352: the trial given with the account; null without one. Additive since 1.324.0-mut1352. */
    trial: AccountantTrialSchema.nullable().optional(),
  })
  .openapi('ProvisionedCustomer');

export const ProvisionExistingAddressSchema = z.object({ status: z.literal('exists') }).openapi('ProvisionExistingAddress');

/** MUT-2001 (ACCOUNTANT_REQUESTS on, Basel 2026-12-15 option A): the address has an account; a connection request went to it. */
export const ProvisionRequestedSchema = z.object({ status: z.literal('requested') }).openapi('ProvisionRequested');

/** MUT-765: a fresh link and code for a customer who has not claimed yet (the old ones stop working). */
export const ProvisionedLinkSchema = z
  .object({
    /** Six digits, in the first answer only (a replay of the same Idempotency-Key never carries it). */
    claimCode: z.string().regex(/^\d{6}$/).optional(),
    email: z.string(),
    linkExpiresAt: z.string().datetime(),
    mailSent: z.boolean(),
  })
  .openapi('ProvisionedLink');

export const ProvisionChangeEmailRequestSchema = z.object({ email: z.string().trim().max(254).email() }).strict().openapi('ProvisionChangeEmailRequest');

export const ProvisionCustomerParamSchema = z.object({ userId: z.string().uuid().openapi({ param: { name: 'userId', in: 'path' } }) });

/** MUT-765: the desk's view of one customer an accountant created. */
export const ProvisionedCustomerRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    displayName: z.string(),
    profile: z.object({ id: z.string().uuid(), name: z.string() }).nullable(),
    provisionedAt: z.string().datetime(),
    /**
     * awaiting_claim: the link works; link_expired: ask for a new one; code_locked: five wrong codes, issue a new one;
     * claimed: the customer set a password (only the read grant remains, no setup action).
     */
    state: z.enum(['awaiting_claim', 'link_expired', 'code_locked', 'claimed']),
    /** Null once claimed. */
    link: z.object({ expiresAt: z.string().datetime(), mailStatus: z.enum(['PENDING', 'SENT', 'FAILED']).nullable() }).nullable(),
    /** MUT-766: a profile-plan subscription covers the customer (active, trialing or past due). Additive since 1.161.0-mut766. */
    paid: z.boolean(),
    /** MUT-1352: the live trial you gave this customer; null without one (or once it ended). Additive since 1.324.0-mut1352. */
    trial: DeskTrialSchema.nullable(),
    /**
     * MUT-2375 (ADR-728): the marketing-email choice on record (false when none), changeable with
     * PUT /v1/accountant/customers/{userId}/marketing-email; null once claimed or once the person has answered
     * themselves. Additive since 1.518.0-mut2375.
     */
    marketingEmail: z.boolean().nullable(),
  })
  .openapi('ProvisionedCustomerRow');

/** MUT-767: what the daily sweep of unclaimed provisioned accounts did. */
export const UnclaimedSweepSummarySchema = z
  .object({
    looked: z.number().int(),
    reminded: z.number().int(),
    removed: z.number().int(),
    flagged: z.number().int(),
    digests: z.number().int(),
    /** MUT-780: accountants a phone push went to (at least one device took it). */
    pushed: z.number().int(),
    failed: z.number().int(),
    incomplete: z.boolean(),
  })
  .openapi('UnclaimedSweepSummary');

/** MUT-780 (ADR-351): a phone registers its FCM token for the signed-in session. */
export const RegisterPushDeviceRequestSchema = z
  .object({
    platform: z.enum(['ios', 'android']),
    token: z.string().min(1).max(4096),
    /** The app's build: `sandbox` for a debug build, else `production` (the default). */
    environment: z.enum(['production', 'sandbox']).optional(),
  })
  .strict()
  .openapi('RegisterPushDeviceRequest');

export const ProvisionedCustomersQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional(),
  /** The `nextBefore` of the previous page. */
  before: z.string().datetime().optional(),
});

export const ProvisionedCustomersSchema = z
  .object({
    items: z.array(ProvisionedCustomerRowSchema),
    nextBefore: z.string().datetime().nullable(),
    /**
     * MUT-1352: what a set-up may give today; null while trials are off. `pilot`: Business, 1..maxDays (no plan to choose);
     * `after`: a plan is required, 1..maxDays. Additive since 1.324.0-mut1352.
     */
    trialPolicy: z.object({ phase: z.enum(['pilot', 'after']), maxDays: z.number().int() }).nullable(),
  })
  .openapi('ProvisionedCustomers');

const ProvisionLimit = z.number().int().min(1).max(1000);

/** MUT-764: the operator approves an accountant to create customers. A full replace: a limit that is null or left out is the default. */
export const OperatorProvisioningRequestSchema = z
  .object({ createLimitPerDay: ProvisionLimit.nullable().optional(), lookupLimitPerDay: ProvisionLimit.nullable().optional() })
  .strict()
  .openapi('OperatorProvisioningRequest');

export const OperatorProvisioningApprovalSchema = z
  .object({
    userId: z.string().uuid(),
    enabled: z.boolean(),
    /** Null = the default below. */
    createLimitPerDay: ProvisionLimit.nullable(),
    lookupLimitPerDay: ProvisionLimit.nullable(),
    defaults: z.object({ createLimitPerDay: z.number().int(), lookupLimitPerDay: z.number().int() }),
    /** This UTC day. */
    createdToday: z.number().int(),
    lookupsToday: z.number().int(),
  })
  .openapi('OperatorProvisioningApproval');

export const OperatorProvisionedAccountsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(200).optional() }).openapi('OperatorProvisionedAccountsQuery');

export const OperatorProvisionedAccountsSchema = z
  .object({
    items: z.array(
      z.object({
        userId: z.string().uuid(),
        email: z.string(),
        displayName: z.string(),
        provisionedAt: z.string().datetime(),
        /** Null once the accountant's own account is deleted. */
        accountant: z.object({ userId: z.string().uuid(), email: z.string() }).nullable(),
        /** An active subscription already: paid but not yet claimed. */
        paid: z.boolean(),
        /** MUT-767: paid and still unclaimed past the 60 days: kept, for the operator to follow up. Additive since 1.170.0-mut767. */
        flagged: z.boolean(),
      }),
    ),
  })
  .openapi('OperatorProvisionedAccounts');

export const AccountantGrantParamSchema = ProfileIdParamSchema.extend({ grantId: z.string().uuid().openapi({ param: { name: 'grantId', in: 'path' } }) });

/** D3: the invite token travels in the body, never a path; the portal reads it from the link's fragment. */
export const AccountantInviteTokenRequestSchema = z.object({ token: SetupTokenSchema }).openapi('AccountantInviteTokenRequest');

/** MUT-2892 */
export const WaitingAccountantInviteRequestSchema = z
  .object({
    idToken: z.string().min(20).max(8192).openapi({ description: 'The Barmajiyat Identity ID token just signed in with' }),
    inviteId: z.string().min(1).max(100).optional().openapi({ description: 'The invitation the person came for, from its link: only that one is answered. Left out, or not one of theirs: the first that waits' }),
  })
  .openapi('WaitingAccountantInviteRequest');
export const WaitingAccountantInviteSchema = z
  .object({
    token: z.string().nullable().openapi({ description: 'For the other `/v1/accountant-invites/*` routes, as the token of a mailed link; good for 30 minutes. null: none waits' }),
    profileId: z.string().nullable().openapi({ description: 'The business whose books the person already has from such an invitation; null when there is none' }),
  })
  .openapi('WaitingAccountantInvite');

export const AccountantInviteCheckResponseSchema = z
  .object({
    profileName: z.string(),
    /** MUT-2861: as HostedProfile.names, for `profileName`. */
    profileNames: BusinessNamesSchema.optional(),
    ownerName: z.string().nullable(),
    /** The invited address with most of its local part hidden, so the right person signs in. */
    maskedEmail: z.string(),
    /** Past its 14 days: the owner has to invite again. */
    expired: z.boolean(),
    expiresAt: z.string().datetime(),
    /** MUT-575: the current terms version, which signing up from the invite sends as `acceptedTermsVersion`. Since 1.106.0 (MUT-575; merged with MUT-557’s 1.106.0-mut557). */
    termsVersion: z.string(),
  })
  .openapi('AccountantInviteCheck');

export const AccountantInviteSignupRequestSchema = z
  .object({
    token: SetupTokenSchema,
    /** Omitted when `idToken` is sent. Refused (409 BARMAJIYAT_REQUIRED) while SIGNUP_BARMAJIYAT_ONLY is on. */
    password: NewPasswordSchema.optional(),
    /** MUT-2599/2600: a Barmajiyat Identity ID token whose verified address is this link's, instead of a password. The account is connected to it and has no password of MTB3A's own. */
    idToken: BarmajiyatIdTokenSchema.optional(),
    /** The address's local part when omitted. */
    displayName: z.string().trim().min(1).max(200).optional(),
    /** MUT-324: the terms version the person agreed to; 409 TERMS_VERSION_STALE otherwise. */
    acceptedTermsVersion: TermsVersionSchema.optional(),
    termsLocale: UserLocaleSchema.optional(),
    clientRelease: ClientReleaseSchema.optional(),
    /** Cloudflare Turnstile, action "signup", as on POST /v1/signups. */
    turnstileToken: z.string().min(1).max(2048),
    /** The accountant's own personal profile; the shared profile's currency and timezone when omitted. */
    defaultCurrency: CurrencySchema.optional(),
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
  })
  .refine(onePasswordOrIdToken, { message: 'Send password or idToken', path: ['password'] })
  .openapi('AccountantInviteSignupRequest');

/** No session: the portal then signs in through POST /v1/sessions with this email and password, as after /setup. */
export const AccountantInviteSignupResponseSchema = z
  .object({ email: z.string(), status: z.literal('ACTIVE'), client: AccountantClientSchema })
  .openapi('AccountantInviteSignup');

// ---- MUT-1098 (ADR-387): owner invites ------------------------------------------------------------------------------

export const InviteOwnerRequestSchema = z
  .object({
    email: z.string().trim().max(254).email(),
    /** The invite mail's language (and the account's, if the partner signs up from it). The inviter's when omitted. */
    locale: UserLocaleSchema.optional(),
    earlierAccess: EarlierAccessSchema.optional(),
  })
  .openapi('InviteOwnerRequest');

/** MUT-834: the main owner asks a co-owner to take the profile over (Q2 = B). */
export const HandoverRequestSchema = z.object({ toUserId: z.string().uuid() }).openapi('HandoverRequest');

/** MUT-834: an in-app answer to a handover request, by the invite id (no token). */
export const HandoverInviteParamSchema = z.object({ inviteId: z.string().uuid().openapi({ param: { name: 'inviteId', in: 'path' } }) });

export const HandoverAnswerResponseSchema = z
  .object({ result: z.enum(['accepted', 'declined']), profileId: z.string().uuid(), profileName: z.string() })
  .openapi('HandoverAnswer');

export const CancelHandoverResponseSchema = z.object({ result: z.literal('cancelled') }).openapi('CancelHandoverResult');

/** MUT-834: the operator hands a profile over at once (`users transfer-owner`). */
export const AdminHandoverRequestSchema = z.object({ toUserId: z.string().uuid() }).openapi('AdminHandoverRequest');

export const AdminHandoverResponseSchema = z
  .object({ organizationId: z.string().uuid(), fromUserId: z.string().uuid(), toUserId: z.string().uuid() })
  .openapi('AdminHandover');

/** MUT-1251: the operator's test push, one row per live phone of the person; never a token. */
export const PushTestDeviceSchema = z
  .object({
    platform: z.enum(['ios', 'android']),
    environment: z.enum(['production', 'sandbox']),
    result: z.enum(['sent', 'failed', 'token_gone']).openapi({ description: '`token_gone`: the platform refused the token for good; its row is deleted' }),
    errorCode: z.string().optional().openapi({ description: 'FCM’s error code when not sent (UNREGISTERED, PERMISSION_DENIED, …); SEND_ERROR when FCM never answered, ACCESS_TOKEN_UNAVAILABLE when Google gave the API no token', example: 'PERMISSION_DENIED' }),
  })
  .openapi('PushTestDevice');

export const AdminPushTestResponseSchema = z
  .object({ userId: z.string().uuid(), sent: z.number().int(), failed: z.number().int(), removed: z.number().int(), devices: z.array(PushTestDeviceSchema) })
  .openapi('AdminPushTest');

export const EndOwnerInviteResponseSchema = z.object({ result: z.enum(['cancelled', 'dismissed']) }).openapi('EndOwnerInviteResult');

export const OwnerInviteParamSchema = ProfileIdParamSchema.extend({ inviteId: z.string().uuid().openapi({ param: { name: 'inviteId', in: 'path' } }) });

/** The token from the link's fragment travels in the body, never a path (ADR-245 D3). */
export const OwnerInviteTokenRequestSchema = z.object({ token: SetupTokenSchema }).openapi('OwnerInviteTokenRequest');

export const OwnerInviteCheckResponseSchema = z
  .object({
    kind: z.enum(['CO_OWNER', 'HANDOVER']),
    profileName: z.string(),
    /** MUT-2861: as HostedProfile.names, for `profileName`. */
    profileNames: BusinessNamesSchema.optional(),
    /** The main owner who invited; null once their account is gone. */
    inviterName: z.string().nullable(),
    /** The invited address with most of its local part hidden, so the right person signs in. */
    maskedEmail: z.string(),
    /** `expired`: past its 14 days; the main owner has to invite again. */
    state: z.enum(['open', 'expired']),
    expiresAt: z.string().datetime(),
    /** Sent as `acceptedTermsVersion` when signing up from the invite. */
    termsVersion: z.string(),
  })
  .openapi('OwnerInviteCheck');

/** What an accept answers: the profile now among the person's own (refresh /v1/me for the full profile). */
export const OwnerInviteAcceptResponseSchema = z.object({ profileId: z.string().uuid(), profileName: z.string() }).openapi('OwnerInviteAccepted');

export const OwnerInviteSignupRequestSchema = z
  .object({
    token: SetupTokenSchema,
    /** Omitted when `idToken` is sent. Refused (409 BARMAJIYAT_REQUIRED) while SIGNUP_BARMAJIYAT_ONLY is on. */
    password: NewPasswordSchema.optional(),
    /** MUT-2599/2600: a Barmajiyat Identity ID token whose verified address is this link's, instead of a password. The account is connected to it and has no password of MTB3A's own. */
    idToken: BarmajiyatIdTokenSchema.optional(),
    /** The address's local part when omitted. */
    displayName: z.string().trim().min(1).max(200).optional(),
    /** The terms version the person agreed to; 409 TERMS_VERSION_STALE otherwise. */
    acceptedTermsVersion: TermsVersionSchema.optional(),
    termsLocale: UserLocaleSchema.optional(),
    clientRelease: ClientReleaseSchema.optional(),
    /** Cloudflare Turnstile, action "signup", as on POST /v1/signups. */
    turnstileToken: z.string().min(1).max(2048),
    /** The new account's own personal profile; the shared profile's currency and timezone when omitted. */
    defaultCurrency: CurrencySchema.optional(),
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
  })
  .refine(onePasswordOrIdToken, { message: 'Send password or idToken', path: ['password'] })
  .openapi('OwnerInviteSignupRequest');

/** No session: the portal then signs in through POST /v1/sessions with this email and password, as after /setup. */
export const OwnerInviteSignupResponseSchema = z
  .object({ email: z.string(), status: z.literal('ACTIVE'), profileId: z.string().uuid(), profileName: z.string() })
  .openapi('OwnerInviteSignup');

/** The portal signs in with this email and the password just set, through POST /v1/sessions. */
export const SetupLinkRedeemResponseSchema = z
  .object({
    email: z.string(),
    /**
     * MUT-367 (D22): ACTIVE, or PENDING_REVIEW when a self-service signup (or a recovery of one) waits for the operator:
     * signing in then answers 403 ACCOUNT_UNDER_REVIEW, so the portal shows the waiting screen straight away.
     * Additive since 1.57.0-mut367.
     */
    status: z.enum(['ACTIVE', 'PENDING_REVIEW']),
    /**
     * MUT-582 (epic MUT-579): on a sign-up redeem while the partner program is on, whether the new account is a partner's
     * referral (a VOID self or colleague referral is not). Absent otherwise; never the partner or the code. Additive since 1.240.0-mut582.
     */
    referred: z.boolean().optional(),
  })
  .openapi('SetupLinkRedeemResponse');

// ---- Self-service signup and recovery (MUT-366, ADR-159) -------------------

/** One plain address, the mailer's own rule (D17): ≤ 254 characters, no display name or list. */
const SelfServiceEmailSchema = z
  .string()
  .max(320)
  .refine((value) => isPlainAddress(normalizeEmail(value)), { message: 'must be an email address' })
  .openapi({ description: 'Normalised (trim, NFKC, lower-case) before use.' });

/** The Turnstile widget's token for this form. Empty fails the check (403 CHECK_FAILED); missing is a 422. */
const TurnstileTokenSchema = z.string().max(TURNSTILE_TOKEN_MAX_LENGTH);

/**
 * MUT-2318 (epic MUT-2316, ADR-724): the sign-up screen's two boxes. `termsVersion` is the terms version the person
 * ticked (the current one, else 409 TERMS_VERSION_STALE); `marketingEmail` is the unticked-by-default marketing box.
 */
export const SignupConsentSchema = z
  .object({
    termsVersion: TermsVersionSchema,
    marketingEmail: z.boolean(),
  })
  .strict()
  .openapi('SignupConsent');

export const SignupRequestSchema = z
  .object({
    email: SelfServiceEmailSchema,
    /** The signup page's language: the mail's, and the account's. */
    locale: UserLocaleSchema.default('ar').openapi({ description: 'Defaults to ar (ADR-077).' }),
    /** Rendered with action "signup". */
    turnstileToken: TurnstileTokenSchema,
    /**
     * MUT-580 (ADR-374): the code of the /join/<code> link the person came through. Kept on the link the mail carries;
     * the account it creates is the partner's referral. An unknown, rotated or malformed code is ignored (the answer is
     * the same either way). Additive since 1.238.0-mut580.
     */
    partnerCode: z.string().max(32).optional(),
    /**
     * MUT-365: the plan chosen on the website or the /signup picker. Kept on the link and returned by its check, so the
     * portal opens Billing › Subscribe on it after setup. A wish, never a price. Additive since 1.323.0-mut365.
     */
    wantedPlan: WantedPlanSchema.optional(),
    /**
     * MUT-2266 (ADR-703): the site page that brought the person (the website's link parameters, kept by the portal for
     * the sign-up tab). Kept on the link; the account it creates records it and `site_signup_attributed` is sent once.
     * Unknown values are dropped, never refused. Additive since 1.498.0-mut2266.
     */
    acquisition: SiteAcquisitionInputSchema.optional(),
    /**
     * MUT-2318 (ADR-724): the sign-up screen's answers. Kept on the link: its check then answers `termsAccepted: true`
     * and the redeem records the terms without a second box, and marketing_email as ticked. A version that is not the
     * current terms is 409 TERMS_VERSION_STALE (the address plays no part). An address that already has an account
     * ignores it. Absent = the older screens: terms on the setup page, no marketing mail. Additive since 1.509.0-mut2318.
     */
    consent: SignupConsentSchema.optional(),
  })
  .openapi('SignupRequest');

export const AccountRecoveryRequestSchema = z
  .object({
    email: SelfServiceEmailSchema,
    /** The recovery page's language; the account's when omitted. */
    locale: UserLocaleSchema.optional(),
    /** Rendered with action "recover". */
    turnstileToken: TurnstileTokenSchema,
  })
  .openapi('AccountRecoveryRequest');

/** MUT-618 (ADR-256 D2): the portal asks for an emailed sign-in code. */
export const SignInCodeRequestSchema = z
  .object({
    email: SelfServiceEmailSchema,
    /** The mail's language; the account's when omitted. */
    locale: UserLocaleSchema.optional(),
    /** Rendered with action "sign-in-code". */
    turnstileToken: TurnstileTokenSchema,
  })
  .openapi('SignInCodeRequest');

/** MUT-618 (ADR-256 D1): the phone asks for an emailed sign-in code. No bot check: the budgets are the control. */
export const DeviceSignInCodeRequestSchema = z
  .object({
    email: SelfServiceEmailSchema,
    locale: UserLocaleSchema.optional(),
    /**
     * MUT-1044 (ADR-378): sent by the phone's Create an account (a partner's /join link, MUT-584). Its presence makes the
     * ask a create ask: with DEVICE_SIGNUP on, an address with no account gets a code that creates the account at
     * POST /v1/device-sessions/code. An unknown, rotated or malformed code is ignored for attribution and changes nothing
     * else (ADR-374 §10). Additive since 1.239.0-partner.
     */
    partnerCode: z.string().min(1).max(32).optional(),
    /**
     * MUT-1045 (ADR-378 §9): Cloudflare Turnstile, action "device-signup", from the portal's /device-check page. Read
     * only on a create ask and only while DEVICE_SIGNUP_CAPTCHA is on (then required: 403 CHECK_FAILED without a
     * passing one); ignored otherwise, so a sign-in ask and phones that send none are unaffected. Additive since 1.243.0-mut1045.
     */
    turnstileToken: z.string().min(1).max(2048).optional(),
    /**
     * MUT-2318 (ADR-724): the phone's sign-up screen's answers, as on POST /v1/signups. A version that is not the
     * current terms is 409 TERMS_VERSION_STALE. Accepted from 1.509.0-mut2318; MUT-2330 makes it a create ask.
     */
    consent: SignupConsentSchema.optional(),
  })
  .openapi('DeviceSignInCodeRequest');

/** MUT-618: sign in with the emailed code. Six digits; the clients strip spaces first. */
export const CodeSignInRequestSchema = z
  .object({
    email: z.string().min(1).max(320),
    code: z.string().regex(/^\d{6}$/),
  })
  .openapi('CodeSignInRequest');

/**
 * MUT-1044 (ADR-378): the phone's code sign-in. When the code creates the account, its personal profile takes these
 * (absent: ILS and Asia/Jerusalem); ignored for an existing account. Additive since 1.239.0-partner.
 */
export const DeviceCodeSignInRequestSchema = CodeSignInRequestSchema.extend({
  defaultCurrency: CurrencySchema.optional(),
  timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
}).openapi('DeviceCodeSignInRequest');

/** MUT-710 (ADR-274 D2): the challenge token from TWO_FACTOR_REQUIRED's details (43 base64url characters). */
export const TwoFactorChallengeTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** MUT-710 (D2): finishing a sign-in (or a setup link, D11): a 6-digit code, or one recovery code instead. */
export const TwoFactorFinishRequestSchema = z
  .object({
    challengeToken: TwoFactorChallengeTokenSchema,
    code: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/).optional().openapi({ description: 'The authenticator app\'s code, or the emailed one' }),
    recoveryCode: z.string().min(8).max(20).optional().openapi({ description: 'One of the ten recovery codes (xxxx-xxxx), in place of `code`; works once' }),
  })
  .refine((body) => (body.code === undefined) !== (body.recoveryCode === undefined), { message: 'Send either code or recoveryCode' })
  .openapi('TwoFactorFinishRequest');

/** MUT-710 (D5): POST /v1/two-factor/email-code. */
export const TwoFactorEmailCodeRequestSchema = z.object({ challengeToken: TwoFactorChallengeTokenSchema }).openapi('TwoFactorEmailCodeRequest');
export const TwoFactorEmailCodeResponseSchema = z.object({ expiresAt: z.string().datetime() }).openapi('TwoFactorEmailCodeResponse');

/** MUT-710 (D8): the current second step, for changing a person's two-step sign-in while it is on. */
const ManageProof = {
  currentPassword: z.string().max(1024).optional().openapi({ description: 'Required when the person has a password of their own (Me ownPassword)' }),
  challengeToken: TwoFactorChallengeTokenSchema.optional().openapi({ description: 'From POST /v1/me/two-factor/challenge; required while two-step sign-in is on' }),
  code: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/).optional(),
  recoveryCode: z.string().min(8).max(20).optional(),
};
export const TwoFactorManageRequestSchema = z.object(ManageProof).openapi('TwoFactorManageRequest');

export const TwoFactorEnrolmentRequestSchema = z.object({ method: z.enum(['totp', 'email']), ...ManageProof }).openapi('TwoFactorEnrolmentRequest');

export const TwoFactorEnrolmentSchema = z
  .object({
    enrolmentToken: z.string(),
    method: z.enum(['totp', 'email']),
    expiresAt: z.string().datetime(),
    /** totp: the base32 secret to type, the otpauth:// address, and its QR code (SVG, drawn on the server). */
    secret: z.string().optional(),
    otpauthUri: z.string().optional(),
    qrSvg: z.string().optional(),
    /** email, or totp for a person without their own password: a code was mailed here, to send as `code` / `emailCode`. */
    emailHint: z.string().optional(),
    emailCodeRequired: z.boolean(),
  })
  .openapi('TwoFactorEnrolment');

export const TwoFactorConfirmRequestSchema = z
  .object({
    enrolmentToken: TwoFactorChallengeTokenSchema,
    code: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/),
    emailCode: z.string().regex(/^\s*\d{3}\s?\d{3}\s*$/).optional(),
  })
  .openapi('TwoFactorConfirmRequest');

export const TwoFactorRecoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) }).openapi('TwoFactorRecoveryCodes');

/** The one answer for every address, account or not (ADR-037 §4). */
export const SelfServiceAcceptedSchema = z.object({ status: z.literal('sent') }).openapi('SelfServiceAccepted');

/**
 * MUT-368 (D1): which self-service doors this server really opens, so the portal never shows a dead one. Says nothing
 * about any account. Additive since 1.58.0-mut368.
 */
export const SelfServiceDoorsSchema = z
  .object({
    /** POST /v1/signups is open: SELF_SIGNUP_ENABLED, on a server that mails links. MUT-2598: with SIGNUP_BARMAJIYAT_ONLY, false for phone builds up to 57. */
    signup: z.boolean(),
    /** POST /v1/account-recovery can mail a link: a mailer other than noop and a Turnstile secret. */
    recovery: z.boolean(),
    /** MUT-595: Sign in with Malafat is open (MALAFAT_SIGN_IN), so the sign-in doors show it. */
    malafatSignIn: z.boolean(),
    /** BAR-38: Sign in with Barmajiyat is open (IDENTITY_PROJECT_ID is set), so the sign-in door shows it. Additive. */
    barmajiyatSignIn: z.boolean().optional(),
    /** MUT-2598: a new account is made only through Barmajiyat (SIGNUP_BARMAJIYAT_ONLY). Additive since 1.639.0-mut2598. */
    barmajiyatSignupOnly: z.boolean().optional(),
    /** BAR-77: the passkey service's kill switch. Present only with Sign in with Barmajiyat and a passkey service; false hides the Passkey link. Additive. */
    barmajiyatPasskeyDoor: z.boolean().optional(),
    /** BAR-38/BAR-45: the email-code service is configured, so a link can be proved by a mailed code. Additive. */
    barmajiyatLinkCode: z.boolean().optional(),
    /** MUT-618: "Email me a sign-in code" can mail a code (the same condition as `recovery`). Additive since 1.114.0-mut618. */
    signInCode: z.boolean(),
    /** MUT-731: the free Starter plan is on (STARTER_PLAN), so the landing describes it. Additive since 1.144.0-landing. */
    starterPlan: z.boolean(),
    /**
     * MUT-737 (ADR-289): every verified sign-up opens at once on Starter (OPEN_SIGNUP); no operator review, so the
     * operator's Signups page is history only. Additive since 1.155.0-mut737.
     */
    openSignup: z.boolean(),
    /** MUT-1072: receipts by email is open to every paid account (EMAIL_RECEIPTS_ALL_PAID); otherwise only to /v1/me's `email_receipts` feature. Additive since 1.260.0-mut1072. */
    emailReceipts: z.boolean().optional(),
    /** MUT-1064: the Books check is open to everyone (BOOKS_CHECK and BOOKS_CHECK_PUBLIC), so the website shows its block. Additive since 1.315.0-mut1064. */
    newCurrencies: z.literal(true).optional().openapi({ description: 'MUT-2421: present only while MORE_CURRENCIES is on: GBP, EGP, LBP and KWD are accepted. Since 1.670.0-mut2421.' }),
    booksCheck: z.boolean().optional(),
    /** MUT-1467 (ADR-470): the support desk is on (SUPPORT_DESK_ENABLED), so signed-out people can ask for help; the portal shows its signed-out Ask only then. Additive since 1.334.0-mut1467. */
    support: z.boolean(),
    /**
     * MUT-1045 (ADR-378 §9): the phone must pass the portal's /device-check captcha before a create ask: DEVICE_SIGNUP and
     * DEVICE_SIGNUP_CAPTCHA are both on. Additive since 1.243.0-mut1045; a server without it means no captcha.
     */
    deviceSignupCaptcha: z.boolean(),
    /**
     * MUT-2318 (epic MUT-2316, ADR-724): EMAIL_FIRST_SIGN_IN: the portal and the phone show the email-first sign-in and
     * the sign-up screen with its two boxes. Additive since 1.509.0-mut2318; absent = false.
     */
    emailFirstSignIn: z.boolean().optional(),
  })
  .openapi('SelfServiceDoors');

// ---- The operator's signup review queue (MUT-367, ADR-159 §7a) -------------

export const EmailDomainClassSchema = z.enum(['BUSINESS', 'BUSINESS_UNVERIFIED', 'WEBMAIL']).openapi('EmailDomainClass');

export const SignupReviewSchema = z
  .object({
    id: z.string().uuid(),
    /** Null once declined: the account was deleted. */
    userId: z.string().uuid().nullable(),
    /** The person, while their account exists; null after a decline (nothing of the address is kept). */
    email: z.string().nullable(),
    displayName: z.string().nullable(),
    locale: UserLocaleSchema.nullable(),
    /** The address's domain (punycode). */
    domain: z.string(),
    classification: EmailDomainClassSchema,
    /** Why it waits, e.g. ["webmail"], ["relay"], ["rdap-age-12d"], ["no-mx", "rdap-not-found"], ["timeout"]. */
    reasons: z.array(z.string()),
    createdAt: z.string().datetime(),
    notifiedAt: z.string().datetime().nullable(),
    decidedAt: z.string().datetime().nullable(),
    decision: z.enum(['APPROVED', 'DECLINED']).nullable(),
  })
  .openapi('SignupReview');

export const SignupReviewListQuerySchema = z.object({
  state: z.enum(['pending', 'decided']).default('pending'),
  limit: z.coerce.number().int().optional(),
  cursor: z.string().optional(),
});

export const SignupReviewListSchema = z.object({ data: z.array(SignupReviewSchema), nextCursor: z.string().nullable() }).openapi('SignupReviewList');

/**
 * MUT-459: the operator console's queue is the admin list plus when this session's passkey step-up lapses: until then
 * a write acts at once; after it (or null: none yet, e.g. a password sign-in) the portal asks for the passkey first.
 */
export const OperatorSignupReviewListSchema = SignupReviewListSchema.extend({ stepUpUntil: z.string().datetime().nullable() }).openapi('OperatorSignupReviewList');

/** MUT-459 (D7): a passkey step-up keeps the operator's writes open until `stepUpUntil` (10 minutes). */
export const OperatorStepUpSchema = z.object({ stepUpUntil: z.string().datetime() }).openapi('OperatorStepUp');

/**
 * MUT-461 (design 17A, 3A): the operator's account search, by exact normalised email (ADR-212 D5). No match is
 * `account: null` with 200, never a 404 (the portal reads a 404 as a lost profile).
 */
export const OperatorAccountSearchSchema = z
  .object({
    account: z.object({ id: z.string().uuid(), email: z.string(), displayName: z.string(), status: UserStatusSchema }).nullable(),
    stepUpUntil: z.string().datetime().nullable(),
  })
  .openapi('OperatorAccountSearch');

/** MUT-527: GET /v1/operator/accounts with no `email`: a page of every account. */
export const OperatorAccountListQuerySchema = z.object({
  email: z.string().min(1).max(320).optional().openapi({ description: 'MUT-461: an exact, normalised address; answers OperatorAccountSearch. Without it the route lists (MUT-527).' }),
  q: z.string().max(320).optional().openapi({ description: 'MUT-527: any part of the email or the display name, ignoring case. Blank lists everyone.' }),
  limit: z.coerce.number().int().min(1).max(OPERATOR_LIST_MAX_LIMIT).optional().openapi({ description: `MUT-527: 1–${OPERATOR_LIST_MAX_LIMIT}, default ${OPERATOR_LIST_DEFAULT_LIMIT}.` }),
  cursor: z.string().max(512).optional().openapi({ description: 'MUT-527: `nextCursor` from the previous page.' }),
  pilot: z
    .enum(['1', 'true'])
    .optional()
    .openapi({ description: 'MUT-757: only accounts that ever held a pilot grant (running, extended or ended), each with `milestones`. Same order and cursor.' }),
});

/** MUT-527: one row of the operator's account list. */
export const OperatorAccountListItemSchema = z
  .object({
    id: z.string().uuid(),
    email: z.string(),
    displayName: z.string(),
    status: UserStatusSchema,
    operator: z.boolean(),
    lastSignInAt: z.string().datetime().nullable(),
    /** The per-user flags that are on (MUT-433), sorted. */
    features: z.array(z.string()),
    /**
     * MUT-757 (ADR-297): the Pilot chip, from the pilot grant that ends last: its cohort, when the first pilot grant
     * started, when the pilot ends or ended (`endsAt`, a revoke counting as the end), and the referring accountant.
     * Null for an account that never held one. Additive since 1.171.0-mut757.
     */
    pilot: z
      .union([
        z.object({
          cohort: z.string(),
          startedAt: z.string().datetime(),
          endsAt: z.string().datetime(),
          referredBy: z.union([z.object({ id: z.string().uuid(), email: z.string(), displayName: z.string() }), z.null()]),
          /** MUT-777 (ADR-333): the tester's yes to watched sessions, and when; null = not asked or no. Additive since 1.214.0-mut777. */
          watchConsentAt: z.string().datetime().nullable().optional(),
        }),
        z.null(),
      ])
      .optional(),
    /**
     * MUT-757: with `pilot=1` only: when the person first scanned and first issued a document (any type) as the payer,
     * from the usage events; null = not yet. Additive since 1.171.0-mut757.
     */
    milestones: z.object({ firstScanAt: z.string().datetime().nullable(), firstInvoiceAt: z.string().datetime().nullable() }).optional(),
  })
  .openapi('OperatorAccountListItem');

/** MUT-527: newest sign-in first (never signed in last), then newest created; `nextCursor` null on the last page. */
export const OperatorAccountListSchema = z
  .object({ data: z.array(OperatorAccountListItemSchema), nextCursor: z.string().nullable(), stepUpUntil: z.string().datetime().nullable() })
  .openapi('OperatorAccountList');

/** MUT-461 (design 4A, 5A): one account as the operator sees it before acting. Never a credential or a link. */
export const OperatorAccountSchema = UserSummarySchema.extend({
  /** MUT-333: the account is closing (30 days' grace, then the hard delete). */
  closing: z.boolean(),
  operator: z.boolean(),
  /** MUT-527: when the CLI made the person an operator; null when they are not one. */
  operatorSince: z.string().datetime().nullable(),
  passkeyCount: z.number().int().min(0),
  /** MUT-527: the most recent use of any of their passkeys; null with none, or none used yet. */
  passkeyLastUsedAt: z.string().datetime().nullable(),
  /** The per-user flags that are on (MUT-433). */
  features: z.array(z.string()),
  /** Sessions that still work, phone and portal: what sign out everywhere or a disable would end. */
  activeSessionCount: z.number().int().min(0),
  /** Connected agents (MUT-434) a disable or sign out everywhere would disconnect. */
  agentGrantCount: z.number().int().min(0),
  /** MUT-462 (15A): every flag there is (features.ts), so the console lists them without a copy of its own. */
  availableFeatures: z.array(z.string()),
  /** MUT-2621: each listed feature for this person: whether it is really on, and why. */
  featureStates: z.array(
    z.object({
      feature: z.string(),
      on: z.boolean(),
      why: z.enum(['everyone', 'them', 'turned_off', 'turned_off_by_them', 'not_given', 'unavailable']),
      everyone: z.boolean(),
      /** When it was turned off for them. */
      since: z.string().datetime().nullable(),
      reason: z.string().nullable(),
    }),
  ),
  profiles: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      role: z.enum(['OWNER', 'BOOKKEEPER', 'SUBMITTER']),
      /** Their built-in personal profile. */
      personal: z.boolean(),
      /** A profile they created (billing follows the creator, MUT-358); false on a firm they belong to or a co-owned one. */
      owned: z.boolean(),
      /** As /v1/me reports it for this profile. */
      billing: BillingEntitlementSchema,
    }),
  ),
  /**
   * MUT-737 (ADR-289): the domain screen's class at self-service sign-up (`WEBMAIL`, `BUSINESS`, `BUSINESS_UNVERIFIED`,
   * or null for a link issued before the screen) and its reasons; a risk signal, never a gate. Null for an account
   * made another way. Additive since 1.155.0-mut737.
   */
  signupDomain: z.object({ domainClass: z.string().nullable(), reasons: z.array(z.string()) }).nullable(),
  /** MUT-2266 (ADR-703): the site page that brought a self-service sign-up; null otherwise. The operator's only. Additive since 1.498.0-mut2266. */
  acquisition: SiteAcquisitionSchema.nullable(),
  /** MUT-734 (ADR-291): the person's plan changes, newest first. Additive since 1.157.0-mut734. */
  planHistory: z.array(
    z.object({
      id: z.string().uuid(),
      kind: z.enum(['UPGRADE', 'DOWNGRADE', 'TO_STARTER']),
      state: z.enum(['APPLIED', 'PENDING', 'SCHEDULED', 'UNDONE', 'FAILED']),
      fromPlan: z.string(),
      toPlan: z.string(),
      effectiveAt: z.string().datetime(),
      amountMinor: z.number().int().nullable(),
      currency: z.string().nullable(),
      createdAt: z.string().datetime(),
    }),
  ),
}).openapi('OperatorAccount');

export const OperatorAccountViewSchema = z.object({ account: OperatorAccountSchema, stepUpUntil: z.string().datetime().nullable() }).openapi('OperatorAccountView');

/** MUT-462 (14A): an account's billing grants, newest first, revoked ones included, and when the step-up lapses. */
export const OperatorBillingGrantListSchema = z
  .object({ grants: z.array(EntitlementGrantSchema), stepUpUntil: z.string().datetime().nullable() })
  .openapi('OperatorBillingGrantList');

/** MUT-462 (14A): coverage for the person's own profiles; the account in the path is who it covers. */
export const OperatorCreateBillingGrantRequestSchema = z
  .object({ tier: BillingTierSchema, reason: z.string().trim().min(1).max(200), expiresAt: z.string().datetime().optional(), ...PilotGrantFields })
  .strict()
  .openapi('OperatorCreateBillingGrantRequest');

/** MUT-461 (design 4A): the admin route's `{ user }`, plus what the disable ended, for the result's own counts. */
export const OperatorAccountStatusResponseSchema = UserStatusResponseSchema.extend({
  sessionsRevoked: z.number().int().min(0),
  agentGrantsRevoked: z.number().int().min(0),
}).openapi('OperatorAccountStatusResponse');

export const SignupReviewDecisionSchema = z
  .object({
    review: SignupReviewSchema,
    /** What became of the person's mail (account ready / declined): sent, or why not. The decision stands either way. */
    mail: z.enum(['sent', 'duplicate', 'suppressed', 'refused', 'capped', 'disabled', 'failed']),
  })
  .openapi('SignupReviewDecision');

// ---- Changing your own password (MUT-237) ----------------------------------

/**
 * `currentPassword` has no floor: it is whatever the person's existing
 * password already is, which may predate the 12-char floor (an operator-set
 * password from before MUT-235) — a minimum would wrongly reject a correct
 * old password. It has sign-in's ceiling, so the hasher never sees more.
 */
export const ChangePasswordRequestSchema = z
  .object({
    currentPassword: z
      .string()
      .max(PRESENTED_PASSWORD_MAX_LENGTH)
      .optional()
      .openapi({ description: 'Required, except for an account Sign in with Malafat created that has no password of its own yet (Me.user.ownSignIn false, MUT-596): it sets its first one.' }),
    newPassword: NewPasswordSchema,
    rotateToken: z
      .literal(true)
      .optional()
      .openapi({
        description:
          'Deprecated, ignored (MUT-832): every session rotates on a password change, a device session under a new token returned in a 200 body. Kept so builds that still send it are not refused.',
      }),
  })
  .openapi('ChangePasswordRequest');

/** MUT-262: a device session's new bearer token after a rotating password change, shown once. */
export const PasswordChangedTokenSchema = z
  .object({ token: z.string().openapi({ description: 'The new device-session bearer token; the one that made the request no longer works' }) })
  .openapi('PasswordChangedToken');

// ---- MUT-333: close my account (ADR-188) -------------------------------------------

export const CloseAccountRequestSchema = z
  .object({ password: z.string().min(1).max(PRESENTED_PASSWORD_MAX_LENGTH).optional().openapi({ description: 'The account password, typed again. Left out only within 10 minutes of POST /v1/sessions/current/confirm (1.697.0-mut2586)' }) })
  .strict()
  .openapi('CloseAccountRequest');

export const CloseAccountResponseSchema = z
  .object({
    closure: AccountClosureSchema,
    subscriptionsEnded: z.number().int().openapi({ description: 'Stripe subscriptions set to end at their period end (Keep my account turns them back on)' }),
    subscriptionsCancelled: z.number().int().openapi({ description: 'Past-due or unpaid subscriptions cancelled at once' }),
  })
  .openapi('CloseAccountResponse');

export const KeepAccountResponseSchema = z
  .object({
    billingNeedsAttention: z.boolean().openapi({ description: 'A subscription the closing ended could not be turned back on: open Billing' }),
  })
  .openapi('KeepAccountResponse');

export const AccountPurgeSummarySchema = z
  .object({
    dryRun: z.boolean(),
    closing: z.number().int().openapi({ description: 'Accounts in their 30 days of grace or due' }),
    due: z.number().int().openapi({ description: 'Accounts whose grace has run out' }),
    purged: z.number().int().openapi({ description: 'Deleted by this run (in a dry run, would be)' }),
    skipped: z.number().int().openapi({ description: 'Due but left for the next run: Stripe failed or is not configured' }),
    failed: z.number().int(),
    storagePrefixesEmptied: z.number().int().openapi({ description: "Deleted profiles' bucket prefixes emptied by this run" }),
    storagePending: z.number().int().openapi({ description: 'Bucket prefixes still waiting to be emptied' }),
    incomplete: z.boolean().openapi({ description: 'The time budget or the per-run cap ran out; the next run continues' }),
    issuingProfilesSwept: z.number().int().openapi({ description: 'Since 1.138.0 (MUT-644). Closed profiles some of whose issued documents this run deleted, each after 7 full tax years from the end of its year (since 1.139.0; per tax year since MUT-1450); 0 in a dry run' }),
  })
  .openapi('AccountPurgeSummary');

export const AccountPurgeRowSchema = z
  .object({
    userId: z.string().uuid(),
    outcome: z.enum(['purged', 'would-purge', 'skipped', 'failed']),
    reason: z.enum(['stripe-failed', 'stripe-unavailable', 'not-due', 'has-members', 'billing-payer', 'error']).nullable().openapi({ description: 'billing-payer (since 1.634.0-mut2653): a billing account of theirs still pays, or a card payment is unfinished' }),
    deleteProfileIds: z.array(z.string().uuid()),
    transfers: z.array(z.object({ organizationId: z.string().uuid(), toUserId: z.string().uuid() })),
    leaveProfileIds: z.array(z.string().uuid()),
    blockedProfileIds: z.array(z.string().uuid()).openapi({ description: 'Profiles the person created that others still belong to, with no co-owner: the account waits (has-members)' }),
    stripeCustomers: z.number().int().openapi({ description: 'Stripe customers deleted (in a dry run, mirrored ones found)' }),
  })
  .openapi('AccountPurgeRow');

export const AccountPurgeRunSchema = z.object({ summary: AccountPurgeSummarySchema, rows: z.array(AccountPurgeRowSchema) }).openapi('AccountPurgeRun');

export const AccountPurgeRequestSchema = z.object({ dryRun: z.boolean() }).strict().openapi('AccountPurgeRequest');

// ---- MUT-644 (ADR-277): closed profiles' issued documents ---------------------------------

const IsoDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const RetainedIssuingProfileSchema = z
  .object({
    organizationId: z.string().uuid(),
    legalName: z.string().nullable().openapi({ description: 'From the business details kept with the documents' }),
    vatId: z.string().nullable(),
    documents: z.number().int(),
    cancellations: z.number().int(),
    oldestDocumentDate: IsoDaySchema.nullable().openapi({ description: 'Since 1.140.0. The earliest date a kept document’s 7 years count from (its own date, or a cancelled payment request’s cancellation date if later)' }),
    newestDocumentDate: IsoDaySchema.nullable().openapi({ description: 'The latest such date' }),
    nextSweepOn: IsoDaySchema.nullable().openapi({ description: 'Since 1.140.0. The first day the sweep may delete the oldest document (each document is kept 7 full tax years after the end of its year); null when the profile issued nothing' }),
    retainedUntil: IsoDaySchema.nullable().openapi({ description: 'The first day the sweep may delete the last document, and with it the business details, logos and numbering; null when the profile issued nothing (deleted on the next run)' }),
  })
  .openapi('RetainedIssuingProfile');

export const RetainedIssuingListSchema = z.object({ data: z.array(RetainedIssuingProfileSchema) }).openapi('RetainedIssuingList');

export const RetainedIssuingQuerySchema = z.object({
  query: z.string().trim().min(1).max(100).optional().openapi({ description: 'A business name (any part, any case) or the start of a VAT number' }),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const IssuingRetentionSweepRequestSchema = z.object({ dryRun: z.boolean() }).strict().openapi('IssuingRetentionSweepRequest');

export const IssuingRetentionSweepRunSchema = z
  .object({
    dryRun: z.boolean(),
    due: z.number().int(),
    swept: z.number().int().openapi({ description: 'Profiles some of whose documents this run deleted (in a dry run, would)' }),
    documentsDeleted: z.number().int().openapi({ description: 'Since 1.140.0. Documents this run deleted; 0 in a dry run' }),
    failed: z.number().int(),
    incomplete: z.boolean().openapi({ description: 'More were due than the per-run cap (25); the next run continues' }),
    rows: z.array(
      z.object({
        organizationId: z.string().uuid(),
        outcome: z.enum(['swept', 'would-sweep', 'skipped', 'failed']),
        documents: z.number().int().openapi({ description: 'Documents the profile held before this run' }),
        deleted: z.number().int().nullable().openapi({ description: 'Since 1.140.0. Documents this run deleted; null in a dry run, or when skipped or failed' }),
        remaining: z.number().int().nullable().openapi({ description: 'Since 1.140.0. Documents still kept after this run; null as for `deleted`' }),
        oldestDocumentDate: IsoDaySchema.nullable(),
        newestDocumentDate: IsoDaySchema.nullable(),
        nextSweepOn: IsoDaySchema.nullable(),
        retainedUntil: IsoDaySchema.nullable(),
      }),
    ),
  })
  .openapi('IssuingRetentionSweepRun');

export const IssuingArchiveRequestSchema = z
  .object({
    reference: z.string().trim().min(1).max(100).openapi({ description: 'The support request this answers (a ticket number, never an address); kept in the retention log', example: 'SUP-1042' }),
    lang: z.enum(['ar', 'en', 'he']).default('ar').openapi({ description: 'The uniform file report’s language' }),
  })
  .strict()
  .openapi('IssuingArchiveRequest');

export const IssuingEraseRequestSchema = z
  .object({
    reference: z.string().trim().min(1).max(100).openapi({ description: 'The erasure request this answers (a ticket number, never an address); kept in the retention log', example: 'SUP-1043' }),
  })
  .strict()
  .openapi('IssuingEraseRequest');

export const IssuingErasedSchema = z
  .object({
    organizationId: z.string().uuid(),
    documents: z.number().int().openapi({ description: 'Documents deleted' }),
    cancellations: z.number().int(),
    rows: z.number().int().openapi({ description: 'Rows deleted in all, the business details, logos and numbering included' }),
    erasedAt: z.string().datetime(),
  })
  .openapi('IssuingErased');

// ---- MUT-115: passkeys (ADR-190) ------------------------------------------------------
// The WebAuthn JSON shapes are the W3C Level 3 serializations (PublicKeyCredential.toJSON / parse*OptionsFromJSON),
// passed straight to @simplewebauthn/browser on the portal and the `passkeys` package on iOS. Only the fields the
// server reads are named; the rest passes through.

const Base64UrlSchema = z.string().min(1).max(16_384).regex(/^[A-Za-z0-9_-]+$/, 'base64url');
const TransportsSchema = z.array(z.string().max(32)).max(10);
const CredentialDescriptorSchema = z.object({ id: z.string(), type: z.literal('public-key'), transports: TransportsSchema.optional() });

export const PasskeyCreationOptionsSchema = z
  .looseObject({
    challenge: z.string(),
    rp: z.object({ id: z.string().optional(), name: z.string() }),
    user: z.object({ id: z.string(), name: z.string(), displayName: z.string() }),
    pubKeyCredParams: z.array(z.object({ type: z.literal('public-key'), alg: z.number().int() })),
    timeout: z.number().int().optional(),
    excludeCredentials: z.array(CredentialDescriptorSchema).optional(),
    authenticatorSelection: z.record(z.string(), z.unknown()).optional(),
    attestation: z.string().optional(),
  })
  .openapi('PasskeyCreationOptions');

export const PasskeyRequestOptionsSchema = z
  .looseObject({
    challenge: z.string(),
    rpId: z.string().optional(),
    timeout: z.number().int().optional(),
    allowCredentials: z.array(CredentialDescriptorSchema).optional(),
    userVerification: z.string().optional(),
  })
  .openapi('PasskeyRequestOptions');

export const PasskeyCreationChallengeSchema = z
  .object({ challengeId: z.string().uuid(), publicKey: PasskeyCreationOptionsSchema })
  .openapi('PasskeyCreationChallenge');

export const PasskeySignInChallengeSchema = z
  .object({ challengeId: z.string().uuid(), publicKey: PasskeyRequestOptionsSchema })
  .openapi('PasskeySignInChallenge');

const StepUpPasswordSchema = z
  .string()
  .min(1)
  .max(PRESENTED_PASSWORD_MAX_LENGTH)
  .optional()
  .openapi({ description: 'Needed only when the session last proved the password more than 10 minutes ago (403 RECENT_SIGN_IN_REQUIRED otherwise)' });

export const PasskeyCreationOptionsRequestSchema = z.object({ currentPassword: StepUpPasswordSchema }).strict().openapi('PasskeyCreationOptionsRequest');

export const PasskeyRegistrationResponseSchema = z
  .looseObject({
    id: Base64UrlSchema,
    rawId: Base64UrlSchema,
    type: z.literal('public-key'),
    response: z.looseObject({ clientDataJSON: Base64UrlSchema, attestationObject: Base64UrlSchema, transports: TransportsSchema.optional() }),
    clientExtensionResults: z.record(z.string(), z.unknown()),
    authenticatorAttachment: z.string().optional(),
  })
  .openapi('PasskeyRegistrationResponse');

export const PasskeyAuthenticationResponseSchema = z
  .looseObject({
    id: Base64UrlSchema,
    rawId: Base64UrlSchema,
    type: z.literal('public-key'),
    response: z.looseObject({ clientDataJSON: Base64UrlSchema, authenticatorData: Base64UrlSchema, signature: Base64UrlSchema, userHandle: Base64UrlSchema.optional() }),
    clientExtensionResults: z.record(z.string(), z.unknown()),
    authenticatorAttachment: z.string().optional(),
  })
  .openapi('PasskeyAuthenticationResponse');

export const AddPasskeyRequestSchema = z
  .object({ challengeId: z.string().uuid(), response: PasskeyRegistrationResponseSchema, currentPassword: StepUpPasswordSchema })
  .strict()
  .openapi('AddPasskeyRequest');

export const PasskeySignInRequestSchema = z
  .object({ challengeId: z.string().uuid(), response: PasskeyAuthenticationResponseSchema })
  .strict()
  .openapi('PasskeySignInRequest');

export const PasskeySchema = z
  .object({
    id: z.string().uuid(),
    name: z.string().openapi({ description: 'Named from its provider (AAGUID) or the device it was added from; renamable. Shown with dir="auto".' }),
    createdAt: z.string().datetime(),
    lastUsedAt: z.string().datetime().nullable(),
    deviceType: z.enum(['singleDevice', 'multiDevice']).openapi({ description: 'multiDevice = synced (e.g. iCloud Keychain)' }),
    backedUp: z.boolean(),
  })
  .openapi('Passkey');

export const PasskeyListSchema = z
  .object({
    items: z.array(PasskeySchema),
    limit: z.number().int().openapi({ description: 'The most passkeys a person may hold (409 PASSKEY_LIMIT past it)' }),
    barmajiyatLinked: z.boolean().optional().openapi({ description: 'BAR-38: this account is linked to a Barmajiyat account (so these rows are the old, MTB3A ones). Additive.' }),
  })
  .openapi('PasskeyList');

export const RenamePasskeyRequestSchema = z
  .object({ name: z.string().trim().min(1).max(64).regex(/^[^\p{Cc}]*$/u, 'no control characters') })
  .strict()
  .openapi('RenamePasskeyRequest');

// ---- Milestone 2: customers, projects, import --------------------------------

export const ProviderSchema = z.enum(INTEGRATION_PROVIDERS).openapi('Provider');
export const EntityStatusSchema = z.enum(['ACTIVE', 'ARCHIVED']).openapi('EntityStatus');

export const ExternalReferenceSchema = z
  .object({
    provider: ProviderSchema,
    /** The external system's own id for this entity (Malafat: the client or matter uuid). */
    externalId: z.string().min(1).max(128),
  })
  .openapi('ExternalReference');

const name = z.string().min(1).max(200);
const email = z.string().email().max(254);
const phone = z.string().min(1).max(64);
const notes = z.string().max(4000);
const uuid = z.string().uuid();

export const VatTreatmentSchema = z.enum(VAT_TREATMENTS).openapi('VatTreatment');
export const PricingBasisSchema = z.enum(PRICING_BASES).openapi('PricingBasis');
export const PaymentTermsSchema = z.enum(PAYMENT_TERMS).openapi('PaymentTerms');
export const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD').openapi({ description: 'Calendar date in the organization timezone, YYYY-MM-DD' });

/** MUT-227: the money-date rules, said once for every request field that carries them. */
const PAST_MONEY_DATE = `Calendar date in the organization timezone, YYYY-MM-DD. Not later than the organization's today and not more than ten years (${DAYS_IN_PAST_LIMIT} days) before it: 422 DATE_INVALID with details.bound future or past.`;
/** MUT-392: an expense may be dated ahead, within ten years either way. */
const BOUNDED_MONEY_DATE = `Calendar date in the organization timezone, YYYY-MM-DD. Not more than ten years (${DAYS_IN_PAST_LIMIT} days) before the organization's today nor ten years (${DAYS_IN_FUTURE_LIMIT} days) after it: 422 DATE_INVALID with details.bound past or future.`;
/** MUT-392 (ADR-169): Received money has moved, an Owed may be logged before its day. */
const INCOME_MONEY_DATE = `Calendar date in the organization timezone, YYYY-MM-DD. Not more than ten years (${DAYS_IN_PAST_LIMIT} days) before the organization's today. Received: not later than today. Owed: not more than ten years (${DAYS_IN_FUTURE_LIMIT} days) after it. 422 DATE_INVALID with details.bound past or future.`;
const PastMoneyDateSchema = IsoDateSchema.openapi({ description: PAST_MONEY_DATE });
const ExpenseMoneyDateSchema = IsoDateSchema.openapi({ description: BOUNDED_MONEY_DATE });
const IncomeMoneyDateSchema = IsoDateSchema.openapi({ description: INCOME_MONEY_DATE });
/** MUT-227: a PATCH re-checks the date only when it changes, so a row stored before the floor stays editable. */
const UNCHANGED_NOT_CHECKED = ' Checked only when it differs from the stored date.';
const ExpenseMoneyDatePatchSchema = IsoDateSchema.openapi({ description: BOUNDED_MONEY_DATE + UNCHANGED_NOT_CHECKED });
const PastMoneyDatePatchSchema = IsoDateSchema.openapi({ description: PAST_MONEY_DATE + UNCHANGED_NOT_CHECKED });
const BoundedMoneyDateSchema = IsoDateSchema.openapi({ description: `${BOUNDED_MONEY_DATE} The first replacement of a reversed payment (replacesPaymentId, none posted yet) may keep that payment's receivedOn, or a later one, below the floor.` });
export const IsoMonthSchema = z.string().regex(/^\d{4}-\d{2}$/, 'YYYY-MM').openapi({ description: 'Calendar month, YYYY-MM' });
/** Canonical decimal amount in the project currency, e.g. "10000.00". Validated against the currency exponent server-side. */
export const AmountSchema = z.string().regex(/^-?\d+(\.\d+)?$/, 'canonical decimal').openapi({ description: 'Canonical decimal string; exactly the currency\'s fractional digits; at most 999999999999999 minor units either sign (9999999999999.99 in a 2-decimal currency), else 422 AMOUNT_INVALID' });

/** MUT-660 (ADR-270): which documents a client is due on an invoicing profile. */
export const DocumentsPreferenceSchema = z.enum(DOCUMENTS_PREFERENCES).openapi('DocumentsPreference', {
  description: 'TAX_INVOICE_FIRST: a tax invoice when owed, then a receipt per payment. PAYMENT_REQUEST_FIRST: a payment request when owed, then an invoice-receipt per payment. ON_PAYMENT: an invoice-receipt per payment. NO_DOCUMENT: nothing is due (the income still counts, as Not for invoice).',
});

export const CustomerKindSchema = z.enum(['PERSON', 'BUSINESS']).openapi('CustomerKind');

/**
 * MUT-1725 (ADR-512 d5): an entry an accountant's office recorded or amended in this profile's books: the office's name
 * (null if it has none on record), never the person. Absent on entries the profile's own people wrote. Since 1.388.0-mut1725.
 */
export const OfficeWriterSchema = z.object({ kind: z.literal('office'), name: z.string().nullable() }).openapi('OfficeWriter');

export const CustomerSchema = z
  .object({
    id: uuid,
    /** MUT-2006 (CUSTOMER_REMINDERS): when the customer was last reminded to pay; null when never. Absent while the flag is off. */
    lastRemindedAt: z.string().datetime().nullable().optional(),
    name: z.string(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    notes: z.string().nullable(),
    /** Default VAT treatment for this customer's items (e.g. OUT_OF_SCOPE for a foreign client). */
    vatTreatment: VatTreatmentSchema.nullable(),
    /** MUT-642: VAT, company or ID number, 9 digits; printed on issued documents. MUT-1866: free text (≤ 32) for a client abroad. */
    taxId: z.string().nullable(),
    /** MUT-1899 (ADR-662 d6): true while the client has no tax ID; derived, never blocks. Since 1.477.0-mut1899. */
    noTaxId: z.boolean(),
    address: z.string().nullable(),
    /** MUT-1866: ISO 3166-1 alpha-2; null = the issuer's country (every client before). Since 1.418.0-mut1866. */
    country: z.string().length(2).nullable(),
    /** MUT-1866: how `taxId` is read: IL_TAX_ID (the Israeli number with its check digit) or FOREIGN (free text, a client abroad). Since 1.418.0-mut1866. */
    taxIdScheme: z.enum(['IL_TAX_ID', 'FOREIGN']),
    /** MUT-660: null follows the profile default (issuer details’ defaultDocumentsPreference, else ON_PAYMENT). */
    documentsPreference: DocumentsPreferenceSchema.nullable(),
    /** MUT-1621: a person or a business (customers before this read PERSON, or BUSINESS when their number is a company number). Additive since the MUT-1621 contract. */
    kind: CustomerKindSchema,
    /** MUT-1621: a business's contact person, printed "Attn" on issued documents; null for a person. */
    contactName: z.string().nullable(),
    status: EntityStatusSchema,
    archivedAt: z.string().datetime().nullable(),
    externalReference: ExternalReferenceSchema.nullable(),
    /** Send back as `If-Match` on PATCH. */
    version: z.number().int().min(1),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    /** MUT-1725 (ADR-512 d5): "Added by ‹office›": present when an accountant's office recorded or amended it. Since 1.388.0-mut1725. */
    createdBy: OfficeWriterSchema.optional(),
    /** MUT-1726 (design §17.2): on an office's books, the client book this customer is billed for ("Client book ›"); present only then, while ACCOUNTANT_OFFICE is on. Additive since 1.389.0-mut1726. */
    clientBook: z.object({ profileId: uuid }).optional(),
    /**
     * MUT-1955 (S2): on GET /v1/customers/{customerId} for a person's session, the currency of this customer's newest issued
     * document that carries money (a delivery note never counts), or null when it has none. The issue drawer offers it;
     * nothing changes by itself. Absent from the list and for API keys. Additive since 1.502.0-mut1955.
     */
    lastCurrency: z.string().length(3).nullable().optional(),
  })
  .openapi('Customer');

export const CreateCustomerRequestSchema = z
  .object({
    name,
    email: email.optional(),
    phone: phone.optional(),
    notes: notes.optional(),
    vatTreatment: VatTreatmentSchema.optional(),
    /** MUT-642: 9 digits with the check digit (shorter numbers are left-padded; dashes and spaces ignored), else 422 TAX_ID_INVALID. MUT-1866: a client abroad (`country` not IL): free text up to 32 characters, kept as typed (trimmed). */
    taxId: z.string().max(32).optional(),
    address: z.string().trim().max(300).optional(),
    /** MUT-1866: ISO 3166-1 alpha-2 (upper or lower case); else 422 COUNTRY_INVALID. Omitted = the issuer's country. */
    country: z.string().max(2).optional(),
    /** MUT-1621: PERSON when omitted. */
    kind: CustomerKindSchema.optional(),
    /** MUT-1621: a business's contact person (1..120); refused with 422 FIELD_NOT_FOR_KIND on a PERSON. */
    contactName: z.string().trim().min(1).max(120).optional(),
    /** When present and already known, the existing customer is returned (200) instead of a duplicate. */
    externalReference: ExternalReferenceSchema.optional(),
    /** MUT-1899 (ADR-662 d3): with `externalReference`, on a profile whose money MTB3A owns: adopt this existing entity instead of creating one (409 ALREADY_LINKED when it has a Malafat reference; 422 LINK_NOT_ALLOWED elsewhere). An API key only. Since 1.480.0-mut1899. */
    linkTo: z.string().uuid().optional(),
  })
  .openapi('CreateCustomerRequest');

export const UpdateCustomerRequestSchema = z
  .object({
    name: name.optional(),
    email: email.nullable().optional(),
    phone: phone.nullable().optional(),
    notes: notes.nullable().optional(),
    vatTreatment: VatTreatmentSchema.nullable().optional(),
    /** MUT-1866: checked against the country the client has after this update (its own, or `country` here). */
    taxId: z.string().max(32).nullable().optional(),
    address: z.string().trim().max(300).nullable().optional(),
    /** MUT-1866: ISO 3166-1 alpha-2, else 422 COUNTRY_INVALID; null = the issuer's country. Moving a client to Israel with a tax number that is not an Israeli one is 422 TAX_ID_INVALID. */
    country: z.string().max(2).nullable().optional(),
    /** MUT-660: invoicing profiles only, from a person (404 elsewhere); null = the profile default. */
    documentsPreference: DocumentsPreferenceSchema.nullable().optional(),
    /** MUT-1621: switching to PERSON clears the contact name. */
    kind: CustomerKindSchema.optional(),
    /** MUT-1621: null clears; refused with 422 FIELD_NOT_FOR_KIND when the customer is (or becomes) a PERSON. */
    contactName: z.string().trim().min(1).max(120).nullable().optional(),
  })
  .strict()
  .openapi('UpdateCustomerRequest');

export const ProjectSchema = z
  .object({
    id: uuid,
    customerId: uuid.nullable().openapi({ description: 'MUT-1456 (ADR-475): null = a project with no customer (expenses and Received only). Never null in the default list (`kind=matters`), which is what Malafat and phone builds before projects read. Nullable since 1.329.0-mut1456.' }),
    name: z.string(),
    currency: CurrencySchema.nullable().openapi({ description: "The fee currency (ADR-218 as amended by ADR-475); null until the project has a customer and fees. A project's figures are per currency (GET /v1/summaries/projects/{projectId} byCurrency). Nullable since 1.329.0-mut1456." }),
    /** Default VAT treatment for this project's items; null inherits the customer's. */
    vatTreatment: VatTreatmentSchema.nullable(),
    status: EntityStatusSchema,
    archivedAt: z.string().datetime().nullable(),
    startOn: IsoDateSchema.nullable().openapi({ description: 'MUT-1456: informational; no entry joins by date. Additive since 1.329.0-mut1456.' }),
    endOn: IsoDateSchema.nullable().openapi({ description: 'MUT-1456: informational, never before startOn. Additive since 1.329.0-mut1456.' }),
    notes: z.string().nullable().openapi({ description: 'MUT-1456. Additive since 1.329.0-mut1456.' }),
    isMatter: z.boolean().openapi({ description: "MUT-2612 (ADR-793): a Malafat matter; false = a project. A matter with no MALAFAT externalReference is not in Malafat yet. Additive since 1.628.0-mut2612." }),
    externalReference: ExternalReferenceSchema.nullable(),
    version: z.number().int().min(1),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Project');

const projectNotes = z.string().max(2000);

export const CreateProjectRequestSchema = z
  .object({
    /** MUT-1456: optional for a person; required with an API key and on a profile Malafat writes (422 CUSTOMER_REQUIRED). */
    customerId: uuid.optional(),
    name,
    /** MUT-1456: optional; set it when the project has a customer and fees. Required with an API key. */
    currency: CurrencySchema.optional(),
    vatTreatment: VatTreatmentSchema.optional(),
    startOn: IsoDateSchema.optional(),
    endOn: IsoDateSchema.optional(),
    notes: projectNotes.optional(),
    externalReference: ExternalReferenceSchema.optional(),
    /** MUT-2612 (ADR-793): a person makes a matter for Malafat (needs a customer; a profile connected to Malafat whose money MTB3A owns, else 422 MATTERS_UNAVAILABLE). Malafat's key always makes matters. Since 1.628.0-mut2612. */
    isMatter: z.boolean().optional(),
    /** MUT-2788: with `externalReference`: this is the General matter Malafat makes for every client. On a profile whose money MTB3A owns, income recorded for a client added in MTB3A before its first matter existed goes on it. Since 1.667.0-mut2560. */
    general: z.boolean().optional(),
    /** MUT-1899 (ADR-662 d3): with `externalReference`, on a profile whose money MTB3A owns: adopt this existing entity instead of creating one (409 ALREADY_LINKED when it has a Malafat reference; 422 LINK_NOT_ALLOWED elsewhere). An API key only. Since 1.480.0-mut1899. */
    linkTo: z.string().uuid().optional(),
  })
  .openapi('CreateProjectRequest');

export const UpdateProjectRequestSchema = z
  .object({
    name: name.optional(),
    /** Accepted only while the project has no agreement (409 CURRENCY_LOCKED otherwise). null clears it (a person, no fees yet). */
    currency: CurrencySchema.nullable().optional(),
    vatTreatment: VatTreatmentSchema.nullable().optional(),
    /** MUT-1456: null clears. */
    startOn: IsoDateSchema.nullable().optional(),
    endOn: IsoDateSchema.nullable().optional(),
    notes: projectNotes.nullable().optional(),
  })
  .strict()
  .openapi('UpdateProjectRequest');

/** MUT-1456 (ADR-475): entries to put on (or take off) a project; at least one id, 500 at most in all. */
export const ProjectEntriesRequestSchema = z
  .object({
    expenseIds: z.array(uuid).max(500).optional(),
    receivableIds: z.array(uuid).max(500).optional(),
    paymentIds: z.array(uuid).max(500).optional(),
  })
  .strict()
  .openapi('ProjectEntriesRequest');

export const ProjectEntryChangeSchema = z
  .object({ kind: z.enum(['expense', 'receivable', 'payment']), id: uuid, fromProjectId: uuid.nullable() })
  .openapi('ProjectEntryChange');

export const ProjectEntriesAddedSchema = z
  .object({
    added: z.number().int().openapi({ description: 'Entries that joined the project (moved ones included); entries already on it are not counted.' }),
    moved: z.array(ProjectEntryChangeSchema).openapi({ description: 'Entries that were on another project, with that project, so a client can undo by putting them back.' }),
  })
  .openapi('ProjectEntriesAdded');

export const ProjectEntriesRemovedSchema = z
  .object({ removed: z.number().int().openapi({ description: 'Entries taken off the project; ids not on it are ignored.' }) })
  .openapi('ProjectEntriesRemoved');

/** A repeated query parameter arrives as an array, a single one as a string: always an array here. */
const repeatable = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess((v) => (v === undefined || Array.isArray(v) ? v : [v]), z.array(item).optional());

/** MUT-1988: `count=only` answers `{count}` (capped at 9999) instead of a page, for the phone filter sheet's live button. */
const countOnlyQuery = z.enum(['only']).optional().openapi({ description: 'MUT-1988: `only` answers a page with `items` empty and `count` set (the rows the filters keep, capped at 9999); `limit` and `cursor` are ignored.' });
/** MUT-1988: the amount range of a list, in the request `currency` (422 AMOUNT_NEEDS_CURRENCY without it). */
const amountRangeQuery = {
  amountMin: AmountSchema.optional().openapi({ description: 'MUT-1988: amount at least this, in `currency` (422 AMOUNT_NEEDS_CURRENCY without it; 422 AMOUNT_RANGE_INVALID above `amountMax`).' }),
  amountMax: AmountSchema.optional().openapi({ description: 'MUT-1988: amount at most this, in `currency`.' }),
};
/** MUT-1988: on a page schema: present only in the answer to `count=only` (with `items` empty and no `nextCursor`). */
const countOnlyField = z.number().int().min(0).max(9999).optional().openapi({ description: 'MUT-1988: only with `count=only`: how many rows the filters keep, capped at 9999; `items` is then empty. Since 1.434.0-mut1988.' });

const pageQuery = {
  limit: z.coerce.number().int().min(1).max(200).default(50).openapi({ description: 'Page size, 1–200.' }),
  cursor: z.string().optional().openapi({ description: 'Opaque `nextCursor` from the previous page.' }),
};

export const ListCustomersQuerySchema = z.object({
  ...pageQuery,
  status: EntityStatusSchema.optional(),
  provider: ProviderSchema.default('MALAFAT'),
  externalId: z.string().min(1).max(128).optional(),
  q: z.string().trim().min(1).max(100).optional().openapi({ description: 'MUT-2222: the name contains this text, case-insensitive (the Customers page\'s search; a list export passes it).' }),
});

export const ListProjectsQuerySchema = z.object({
  ...pageQuery,
  status: EntityStatusSchema.optional(),
  /**
   * MUT-1456 (ADR-475): matters (default) = projects with a customer and a currency, the list Malafat and phone builds
   * before projects read; all = every project; no-customer = only projects with no customer.
   */
  kind: z.enum(['matters', 'all', 'no-customer', 'projects', 'malafat']).default('matters').openapi({ description: "MUT-1456: matters (default) = projects with a customer and a currency; all; no-customer. MUT-2612 (since 1.628.0-mut2612): projects = not a Malafat matter; malafat = Malafat matters. Malafat's key only ever lists matters." }),
  customerId: uuid.optional(),
  currency: CurrencySchema.optional(),
  provider: ProviderSchema.default('MALAFAT'),
  externalId: z.string().min(1).max(128).optional(),
});

/** MUT-2612 (ADR-793): a matter with its money. */
export const MatterSchema = ProjectSchema.extend({
  customerName: z.string().nullable(),
  inMalafat: z.boolean().openapi({ description: 'false = made here and Malafat has not linked it yet.' }),
  url: z.string().nullable().openapi({ description: 'Opens the matter in Malafat; null = no link to show.' }),
  byCurrency: z.array(
    z.object({
      currency: CurrencySchema,
      fee: z.object({ amount: z.string(), monthly: z.boolean() }).nullable().openapi({ description: 'The agreed fee, or the monthly fee; null = none (show a dash, never zero).' }),
      collected: z.string(),
      toCollect: z.string().nullable().openapi({ description: 'On a fixed fee the fee less collected; otherwise billed and unpaid; null = nothing billed.' }),
      expenses: z.string(),
    }),
  ),
}).openapi('Matter');
export const MatterListSchema = z
  .object({ asOf: z.string(), state: z.enum(['CONNECTED', 'DISCONNECTED']).nullable(), disconnectedOn: z.string().nullable(), items: z.array(MatterSchema) })
  .openapi('MatterList');

export const CustomerPageSchema = z.object({ items: z.array(CustomerSchema), nextCursor: z.string().nullable() }).openapi('CustomerPage');
export const ProjectPageSchema = z.object({ items: z.array(ProjectSchema), nextCursor: z.string().nullable() }).openapi('ProjectPage');

export const CustomerIdParamSchema = z.object({ customerId: uuid });
export const ProjectIdParamSchema = z.object({ projectId: uuid });

export const IfMatchHeaderSchema = z.object({
  'if-match': z.string().openapi({ description: 'The `version` you read. A stale version is refused with 409 CONFLICT / VERSION_MISMATCH.' }),
});

const ImportCustomerRowSchema = z.object({
  entityType: z.literal('CUSTOMER'),
  externalId: z.string().min(1).max(128),
  /** Validated per row (empty or over 200 chars → row conflict VALIDATION), never as a whole-request error. */
  name: z.string().max(1000),
  email: email.optional(),
  phone: phone.optional(),
});

const ImportProjectRowSchema = z.object({
  entityType: z.literal('PROJECT'),
  externalId: z.string().min(1).max(128),
  name: z.string().max(1000),
  /** Validated per row against the supported currencies. */
  currency: z.string().min(1).max(8),
  customerExternalId: z.string().min(1).max(128),
});

export const ImportRowSchema = z.discriminatedUnion('entityType', [ImportCustomerRowSchema, ImportProjectRowSchema]).openapi('ImportRow');

export const ImportPreviewRequestSchema = z
  .object({ provider: ProviderSchema, rows: z.array(ImportRowSchema).max(IMPORT_MAX_ROWS) })
  .openapi('ImportPreviewRequest');

export const ImportPlanRowSchema = z
  .object({
    index: z.number().int(),
    entityType: z.enum(['CUSTOMER', 'PROJECT']),
    externalId: z.string(),
    action: z.enum(['create', 'link', 'conflict']),
    existingId: uuid.optional(),
    reason: z.enum(['UNKNOWN_CUSTOMER', 'CUSTOMER_MISMATCH', 'CURRENCY_DIFFERS', 'VALIDATION']).optional(),
    detail: z.enum(['EMPTY_NAME', 'NAME_TOO_LONG', 'UNSUPPORTED_CURRENCY', 'DUPLICATE_IN_BATCH']).optional(),
    warnings: z.array(z.enum(['NAME_DIFFERS', 'ARCHIVED'])),
  })
  .openapi('ImportPlanRow');

export const ImportPreviewResponseSchema = z
  .object({
    rows: z.array(ImportPlanRowSchema),
    totals: z.object({ create: z.number().int(), link: z.number().int(), conflict: z.number().int() }),
    /** Required by commit; proves the caller previewed exactly these rows. */
    previewToken: z.string().length(64),
  })
  .openapi('ImportPreviewResponse');

export const ImportCommitRequestSchema = ImportPreviewRequestSchema.extend({ previewToken: z.string().length(64) }).openapi('ImportCommitRequest');

export const ImportCommitRowSchema = z
  .object({
    index: z.number().int(),
    entityType: z.enum(['CUSTOMER', 'PROJECT']),
    externalId: z.string(),
    outcome: z.enum(['created', 'linked', 'failed']),
    id: uuid.optional(),
    reason: z.string().optional(),
    warnings: z.array(z.enum(['NAME_DIFFERS', 'ARCHIVED'])),
  })
  .openapi('ImportCommitRow');

export const ImportCommitResponseSchema = z
  .object({
    rows: z.array(ImportCommitRowSchema),
    totals: z.object({ created: z.number().int(), linked: z.number().int(), failed: z.number().int() }),
  })
  .openapi('ImportCommitResponse');

/** Published `details.reason` values for 409 CONFLICT responses (brief §2.2). */
export const CONFLICT_REASONS = [
  'VERSION_MISMATCH',
  'CURRENCY_LOCKED',
  'CUSTOMER_MISMATCH',
  'HAS_ACTIVE_PROJECTS',
  'PREVIEW_STALE',
  'INTEGRATION_NOT_CONNECTED',
  // M3
  'RATE_ALREADY_SET',
  'AGREEMENT_HAS_POSTED_RECEIVABLES',
  'AGREEMENT_CANCELLED',
  'PROJECT_HAS_OUTSTANDING',
  // M4
  'ALREADY_REVERSED',
  // M7
  'PROPOSAL_OPEN',
  'PROPOSAL_NOT_OPEN',
  // MUT-42
  'CATEGORY_NAME_TAKEN',
  // MUT-65
  'ALREADY_SETTLED',
  'ALREADY_ALLOCATED',
  // MUT-61: a capture's undo, after the integration reversed it.
  'REVERSED_BY_MALAFAT',
  // MUT-66: filing an entry through the route for the other kind.
  'ENTRY_KIND_MISMATCH',
  // MUT-255/389: approving or filing a receipt that is already filed (details.expenseId names where).
  'RECEIPT_ALREADY_FILED',
  // MUT-100: contingency outcomes
  'OUTCOME_ALREADY_RECORDED',
  'OUTCOME_NOT_RECORDED',
  'OUTCOME_HAS_PAYMENTS',
  // MUT-362 (ADR-169): why Settings › Billing can't open Checkout or the Customer Portal for this person.
  'ALREADY_SUBSCRIBED',
  'RESUME_IN_PORTAL',
  'CONTACT_US',
  'NOTHING_TO_COVER',
  'COVERED_BY_MALAFAT',
  'COVERED_BY_GRANT',
  // MUT-2630: this person's businesses are each paid for on their own bill page.
  'BILLED_PER_BUSINESS',
  'CONNECT_BARMAJIYAT_FIRST',
  'BUSINESS_FIRST',
  'NO_BILLING_ACCOUNT',
  'BILLING_ACCOUNT_NEEDS_HELP',
  // MUT-115: this credential is already registered (to anyone).
  'PASSKEY_EXISTS',
  // MUT-480: the manual trigger on a line a reduction (or an outcome correction) voided; the agreement is still active.
  'INSTALLMENT_VOIDED',
  // MUT-443 (D2, R12): correcting a payment that is already reversed (the same state as reverse's ALREADY_REVERSED; the
  // allocation preview answers it as a 422). details carry reversedAt and replacedByPaymentId.
  'PAYMENT_NOT_POSTED',
  // MUT-559 (ADR-245): accountant grants. A second live invite to one address; the per-profile cap; accepting a
  // profile one already owns, belongs to or reads; signing up from an invite to an address that has an account.
  'ALREADY_INVITED',
  'ACCOUNTANT_LIMIT',
  'ALREADY_HAS_ACCESS',
  'ACCOUNT_EXISTS',
  // MUT-709: reversing, correcting or undoing a payment an issued receipt or invoice-receipt stands on. details carry
  // documentId, docType and number; the way out is a credit note.
  'HAS_DOCUMENT',
  // MUT-308 (ADR-360): bills. NOT_A_FIRM on a profile without firm features; BILL_HAS_PAYMENTS for a paid bill's money
  // or delete; POSTED_BY_BILL (details.billId) for an expense a bill payment posted.
  'NOT_A_FIRM',
  // MUT-1448 (ADR-480): bills are on every business profile; a Personal profile answers NOT_A_BUSINESS.
  'NOT_A_BUSINESS',
  'BILL_HAS_PAYMENTS',
  'POSTED_BY_BILL',
  'RECEIPT_NOT_READY',
  // MUT-1135 (epic MUT-790): a statement's Confirm and Undo. STATEMENT_NOT_READY (also MUT-792's choices) while reading
  // or failed; ALREADY_CONFIRMED by another request; STATEMENT_NOT_CONFIRMED for an Undo; UNDO_TOO_LATE once an entry
  // it made was touched.
  'STATEMENT_NOT_READY',
  'ALREADY_CONFIRMED',
  'STATEMENT_NOT_CONFIRMED',
  'UNDO_TOO_LATE',
  // MUT-2431 (docs/contracts/payroll-hours.md): filing a month of hours. Nobody to file to; not a current access; a higher
  // version is there, or the same one with other figures (details.employeeIds, never which figure).
  'NO_ACCOUNTANT',
  'ACCOUNTANT_CHANGED',
  'VERSION_OLD',
  'VERSION_REUSED',
] as const;
export type ConflictReason = (typeof CONFLICT_REASONS)[number];

/** Published `details.reason` values for 422 VALIDATION_FAILED responses raised by business rules (M3). */
export const VALIDATION_REASONS = [
  // MUT-2431: filing a month of hours; the employees are in details.employeeIds, never the day or the figure.
  'EMPLOYEE_UNKNOWN',
  'DAY_TOO_LONG',
  'PASSWORD_COMMON',
  'AMOUNT_INVALID',
  'VAT_RATE_MISSING',
  'INSTALLMENTS_DO_NOT_SUM',
  'PERCENTS_DO_NOT_SUM',
  'MIXED_INSTALLMENT_BASIS',
  'NO_INSTALLMENTS',
  'TOO_MANY_INSTALLMENTS',
  'NON_POSITIVE_INSTALLMENT',
  'CURRENCY_MISMATCH',
  'PROJECT_ARCHIVED',
  'CUSTOMER_ARCHIVED',
  'NOT_MANUAL',
  'NOT_FIXED',
  'NOT_RECURRING',
  'SUPPLEMENT_EXCEEDS_UNPOSTED',
  'NEW_INSTALLMENT_REQUIRED',
  'NEGATIVE_NEW_INSTALLMENT',
  'BILLING_DAY_INVALID',
  'START_MONTH_INVALID',
  'END_MONTH_INVALID',
  'END_BEFORE_START',
  'DATE_INVALID',
  'TRIGGER_DATE_REQUIRED',
  // M4
  'ALLOCATION_EXCEEDS_PAYMENT',
  'ALLOCATION_EXCEEDS_OUTSTANDING',
  'ALLOCATION_DUPLICATE',
  'RECEIVABLE_NOT_FOUND',
  'RECEIVABLE_NOT_OPEN',
  'RECEIVABLE_CUSTOMER_MISMATCH',
  'PAYMENT_NOT_POSTED',
  'NO_UNALLOCATED_FUNDS',
  'CREDIT_EXCEEDS_OUTSTANDING',
  'REPLACES_NOT_REVERSED',
  'REPLACES_CUSTOMER_MISMATCH',
  'NO_ELIGIBLE_RECEIVABLES',
  'CUSTOMER_NOT_FOUND',
  // M5
  'CHANGE_EFFECTIVE_INVALID',
  'CHANGE_NOTHING_CHANGED',
  'FINAL_MONTH_INVALID',
  'PREVIEW_TOKEN_REQUIRED',
  // M6
  'UPLOAD_INCOMPLETE',
  'UPLOAD_MISMATCH',
  'ATTACHMENT_TARGET_REQUIRED',
  'ATTACHMENT_TARGET_AMBIGUOUS',
  'MIME_TYPE_UNSUPPORTED',
  'FILE_TOO_LARGE',
  'FILENAME_INVALID',
  'ATTACHMENT_NOT_READY',
  // M7
  'PROJECT_NOT_FOUND',
  // MUT-38: a session request to an organization-scoped route without X-Mutaba3a-Profile
  'PROFILE_REQUIRED',
  // MUT-42: expenses on hosted profiles
  'PROJECT_CUSTOMER_MISMATCH',
  'CATEGORY_NOT_FOUND',
  'CATEGORY_ARCHIVED',
  'TOO_MANY_RECEIPTS',
  // MUT-65: personal profile income capture
  'CUSTOMER_REQUIRED_FOR_OWED',
  // MUT-61: Received on a Malafat-fed profile
  'CUSTOMER_REQUIRED',
  'CUSTOMER_NOT_LINKED',
  // MUT-1956 (S4, ADR-705): a receipt or an invoice-receipt from a Received with no customer and no skipCustomer.
  'CUSTOMER_OR_SKIP_REQUIRED',
  'REASON_RESERVED',
  'EXTERNAL_REFERENCE_NOT_ALLOWED',
  'PAYMENT_HAS_NO_CUSTOMER',
  // MUT-100: contingency agreements
  'COMMISSION_RATE_INVALID',
  'NOT_CONTINGENCY',
  'OUTCOME_DATE_INVALID',
  'COMMISSION_LABEL_REQUIRED',
  // MUT-107: contingency fee proposals
  'SCHEDULE_REQUIRED',
  // MUT-267: expense groups
  'NAME_REQUIRED',
  'GROUP_RANGE_TOO_LONG',
  'GROUP_LIMIT',
  'GROUP_ID_REQUIRED',
  // MUT-194 (ADR-075) / MUT-272 (ADR-096): a currency travels with its amount; a conversion's legs differ
  'AMOUNT_REQUIRED',
  'SAME_CURRENCY',
  // MUT-362: a person (no tax ID) in a country not yet open to consumers (billing-countries.json); a business can buy.
  'COUNTRY_NEEDS_BUSINESS',
  // MUT-115: the passkey registration didn't verify (challenge used, expired or not the caller's; origin, RP ID or user
  // verification wrong).
  'PASSKEY_NOT_VERIFIED',
  // MUT-478: a statement whose `from` is after its `to`.
  'PERIOD_INVALID',
  // MUT-481: a receipt number that is blank, longer than 64 characters or holds control characters; or one set on a
  // payment a person recorded.
  'RECEIPT_NUMBER_INVALID',
  'RECEIPT_NUMBER_NOT_ALLOWED',
  // MUT-480: lowering a fee by more than is unbilled and outstanding; lowering the whole fee with nothing billed; a
  // reason code OTHER without a note.
  'REDUCTION_EXCEEDS_OPEN',
  'USE_CANCEL',
  'REASON_REQUIRED',
  // MUT-479: a fee proposal's draft sent together with the legacy amount/pricingBasis/contingency/schedule fields; the
  // legacy approve on a retainer proposal (only its draft can make a retainer).
  'DRAFT_CONFLICT',
  'DRAFT_REQUIRED',
  // MUT-479 (review): approving as another agreement type or pricing basis than proposed.
  'AGREEMENT_TYPE_MISMATCH',
  'PRICING_BASIS_MISMATCH',
  // MUT-443: correcting a payment a person recorded (D4); a correction that changes nothing (R10).
  'PAYMENT_NOT_CORRECTABLE',
  'NOTHING_TO_CORRECT',
  // MUT-444: a correction that changes a billed line's trigger or drops a billed line (details: position, change).
  'POSTED_INSTALLMENT_CHANGED',
  // MUT-2845: a correction that changes a billed line with a receipt or an invoice (details: position).
  'DOCUMENTED_INSTALLMENT_CHANGED',
  // MUT-559: an owner inviting their own address as an accountant, or a disposable or relay address.
  'SELF_INVITE',
  'INVITE_ADDRESS_REFUSED',
  // MUT-308 (ADR-360): bills and bill payments.
  'VENDOR_REQUIRED',
  'DUE_BEFORE_ISSUE',
  'ALLOCATIONS_OR_VENDOR',
  'PAYMENT_NOT_FULLY_ALLOCATED',
  'BILL_NOT_FOUND',
  'BILL_NOT_OPEN',
  'BILL_VENDOR_MISMATCH',
] as const;

// ---- Milestone 3: VAT rates, agreements, installments, retainers, receivables ----

export const ItemStatusSchema = z.enum(ITEM_STATUSES).openapi('ItemStatus', { description: 'PENDING: not owed yet. On a receivable: an Owed recorded by hand with a future `postingDate`, until that date or its first payment or credit, whichever comes first; the summaries leave it out for as long (since 1.579.0-mut409).' });
export const FinalMonthSchema = z.enum(['FULL', 'PRORATE', 'WAIVE']).openapi('FinalMonth');
export const TriggerTypeSchema = z.enum(['IMMEDIATE', 'DATE', 'MANUAL']).openapi('TriggerType');
/** MUT-100: CONTINGENCY = an upfront fee plus a commission on the award, billed when the outcome is recorded. */
export const AgreementTypeSchema = z.enum(['FIXED', 'RECURRING', 'CONTINGENCY']).openapi('AgreementType');
/** MUT-100: SEPARATE = the upfront stays on top of the commission; CREDITED = it counts toward the commission (never refunded). */
export const UpfrontTreatmentSchema = z.enum(UPFRONT_TREATMENTS).openapi('UpfrontTreatment');
export const ContingencyOutcomeSchema = z.enum(CONTINGENCY_OUTCOMES).openapi('ContingencyOutcome');
export const ContingencyTermsSchema = z
  .object({
    commissionRateBasisPoints: z.number().int().openapi({ description: `The commission on the award, ${MIN_COMMISSION_RATE_BASIS_POINTS}..${MAX_COMMISSION_RATE_BASIS_POINTS} (2000 = 20 %); outside that range 422 COMMISSION_RATE_INVALID` }),
    upfrontTreatment: UpfrontTreatmentSchema,
  })
  .openapi('ContingencyTerms');

/** "0.709 JOD" for the `derived` description (MUT-280, ADR-098; JOD only since ADR-166). */
const PEG_LIST = Object.entries(USD_PEGS).map(([currency, peg]) => `${peg} ${currency}`).join(', ');

/** MUT-228 (ADR-087): reference exchange rates for display. Never stored on a record. */
export const FxRatesQuerySchema = z.object({
  base: CurrencySchema.openapi({ description: 'The currency the rates are quoted against; the phone sends the target profile’s default currency' }),
});
export const FxRateSchema = z
  .object({
    currency: CurrencySchema,
    rate: z.number().positive().openapi({ description: 'Units of `currency` per 1 `base`, rounded to 6 decimal places', example: 0.322356 }),
    source: z.enum(['BLEND']).optional().openapi({ description: 'MUT-2421: present when either side is EGP, LBP or KWD: the figure is a blend of central banks and other official sources (Frankfurter v2), not the ECB’s. Since 1.670.0-mut2421.' }),
    rateDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().openapi({ description: 'MUT-2421: with `source`, the newest day a source of this row published, YYYY-MM-DD. Since 1.670.0-mut2421.' }),
    derived: z.boolean().openapi({ description: `True when either side of the pair is pegged to the US dollar (never base→base): the ECB publishes no rate for it, so the rate comes from its USD peg (1 USD = ${PEG_LIST})` }),
  })
  .openapi('FxRate');
export const FxRatesResponseSchema = z
  .object({
    base: CurrencySchema,
    rateDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ description: 'The ECB reference date the rates are for (its last business day), YYYY-MM-DD', example: '2026-10-15' }),
    fetchedAt: z.string().datetime().openapi({ description: 'When this server instance read the rates from the provider' }),
    source: z.enum(['live', 'stale']).openapi({ description: 'live = inside the cache window; stale = the last refresh failed and these are the last good rates' }),
    rates: z.array(FxRateSchema).openapi({ description: 'Every supported currency, base included (rate 1), in the supported-currency order' }),
  })
  .openapi('FxRatesResponse');

/** MUT-287 (MUT-285 D3): the raw ECB snapshot behind /v1/fx-rates, for the portal's signed-out mode to run the same crossRates in the page. */
export const PublicFxRatesResponseSchema = z
  .object({
    rateDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ description: 'The ECB reference date (its last business day), YYYY-MM-DD', example: '2026-10-15' }),
    perEur: z
      .object({ USD: z.number().positive(), ILS: z.number().positive(), GBP: z.number().positive().optional() })
      .openapi({ description: 'Units of each currency per 1 EUR, as the ECB publishes them. Every other priced currency derives from these and the USD pegs; EGP, LBP and KWD are not in this snapshot.' }),
    fetchedAt: z.string().datetime().openapi({ description: 'When this server instance read the rates from the provider' }),
    source: z.enum(['live', 'stale']).openapi({ description: 'live = inside the cache window; stale = the last refresh failed and these are the last good rates' }),
  })
  .openapi('PublicFxRatesResponse');

export const VatRateSchema = z
  .object({ id: uuid, rateBasisPoints: z.number().int().min(0).max(10000), effectiveFrom: IsoDateSchema, createdAt: z.string().datetime() })
  .openapi('VatRate');
export const VatRatesResponseSchema = z.object({ rates: z.array(VatRateSchema), current: VatRateSchema.nullable() }).openapi('VatRatesResponse');
export const SetVatRateRequestSchema = z
  .object({ rateBasisPoints: z.number().int().min(0).max(10000).openapi({ description: '1800 = 18 %' }), effectiveFrom: IsoDateSchema })
  .openapi('SetVatRateRequest');

export const InstallmentTriggerSchema = z
  .object({ type: TriggerTypeSchema, date: IsoDateSchema.optional() })
  .openapi('InstallmentTrigger');

export const InstallmentSpecSchema = z
  .object({
    label: z.string().min(1).max(80),
    /** Exactly one of amount / percentBasisPoints, the same choice for every installment. */
    amount: AmountSchema.optional(),
    percentBasisPoints: z.number().int().min(0).max(10000).optional(),
    vatTreatment: VatTreatmentSchema.optional(),
    trigger: InstallmentTriggerSchema,
    paymentTerms: PaymentTermsSchema.optional(),
    dueDate: IsoDateSchema.optional(),
  })
  .openapi('InstallmentSpec');

export const AgreementPreviewRequestSchema = z
  .object({
    projectId: uuid,
    /** Contractual amount in the pricing basis, project currency. With `contingency`: the upfront, which may be 0 (then `installments` is empty). */
    amount: AmountSchema,
    currency: CurrencySchema.optional(),
    pricingBasis: PricingBasisSchema,
    /** Default for the installments; absent = project → customer → STANDARD_RATED. */
    vatTreatment: VatTreatmentSchema.optional(),
    agreementDate: IsoDateSchema,
    description: z.string().max(500).optional(),
    paymentTerms: PaymentTermsSchema.default('EOM'),
    /** An empty list is 422 NO_INSTALLMENTS unless this is a contingency agreement with a 0 upfront. */
    installments: z.array(InstallmentSpecSchema).max(MAX_INSTALLMENTS),
    /** MUT-100: present = a CONTINGENCY agreement (upfront in `amount`, commission on the award when the outcome is recorded); absent = FIXED. */
    contingency: ContingencyTermsSchema.optional(),
  })
  .openapi('AgreementPreviewRequest');

export const AgreementCreateRequestSchema = AgreementPreviewRequestSchema.extend({
  previewToken: z.string().length(64),
}).openapi('AgreementCreateRequest');

export const InstallmentSchema = z
  .object({
    id: uuid,
    position: z.number().int(),
    label: z.string(),
    amount: AmountSchema,
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
    vatTreatment: VatTreatmentSchema,
    rateBasisPoints: z.number().int(),
    trigger: InstallmentTriggerSchema,
    paymentTerms: PaymentTermsSchema.nullable(),
    /** Due date once posted; before posting, the date it would get if posted today. */
    dueDate: IsoDateSchema,
    dueDateOverride: IsoDateSchema.nullable().openapi({ description: 'A due date agreed on its own, not from the payment terms; null = the terms decide. A corrected line keeps it only when it is sent back as `dueDate`. Since 1.668.0-mut2438 (MAL-1439).' }),
    status: ItemStatusSchema,
    postedAt: z.string().datetime().nullable(),
    receivableId: uuid.nullable(),
    /** MUT-100: the commission line a contingency outcome posted. */
    isCommission: z.boolean(),
    version: z.number().int(),
  })
  .openapi('Installment');

/** MUT-480 (D3): why a fee was lowered or a receivable credited. OTHER needs a note. MUT-443 reuses it. */
export const CreditReasonCodeSchema = z.enum(CREDIT_REASON_CODES).openapi('CreditReasonCode');

/** MUT-444 (R12): what each field means, per distribution. */
export const SupplementSchema = z
  .object({
    id: uuid,
    amount: AmountSchema.openapi({ description: 'The change to the contractual amount, in the pricing basis. Supplements: the delta. REDUCTION: the delta, ≤ 0. CORRECTION: the new amount − the old one when the pricing basis is unchanged; "0.00" when the basis changed, since the two figures are not comparable (read appliedGross).' }),
    description: z.string().nullable().openapi({ description: "Supplements: the partner's text. REDUCTION and CORRECTION: the note given with the reason." }),
    effectiveDate: IsoDateSchema,
    /** MUT-480 added REDUCTION (POST /v1/agreements/{id}/reduce); MUT-444 added CORRECTION (POST /v1/agreements/{id}/correct). */
    distribution: z.enum(['LAST_UNPOSTED', 'PRORATE_UNPOSTED', 'NEW_INSTALLMENT', 'REDUCTION', 'CORRECTION']).openapi({ description: 'LAST_UNPOSTED, PRORATE_UNPOSTED, NEW_INSTALLMENT: a supplement. REDUCTION: a fee lowered (MUT-480). CORRECTION: the terms corrected after posting (MUT-444): every line was replaced.' }),
    resultingAmount: AmountSchema.openapi({ description: 'The contractual amount after the row, in the (new) pricing basis.' }),
    reasonCode: CreditReasonCodeSchema.nullable().openapi({ description: 'REDUCTION and CORRECTION rows: the reason code; null otherwise.' }),
    appliedGross: AmountSchema.nullable().openapi({ description: 'Supplements: null. REDUCTION: the gross taken off (> 0), installments and credits together. CORRECTION: the gross taken off the effective total, old − new, with the same sign: positive when the fee went down, negative when it went up.' }),
    credited: AmountSchema.openapi({ description: 'Supplements: "0.00". REDUCTION: the part of appliedGross that became credits. CORRECTION: the credits written on the replaced charges (their remainders).' }),
    createdAt: z.string().datetime(),
  })
  .openapi('Supplement');

export const AgreementSchema = z
  .object({
    id: uuid,
    projectId: uuid,
    customerId: uuid,
    type: AgreementTypeSchema,
    status: z.enum(['ACTIVE', 'CANCELLED']),
    currency: CurrencySchema,
    pricingBasis: PricingBasisSchema,
    vatTreatment: VatTreatmentSchema,
    vatRateBasisPoints: z.number().int(),
    /** FIXED: contractual total. RECURRING: monthly amount. Pricing basis as given. */
    amount: AmountSchema,
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
    agreementDate: IsoDateSchema,
    description: z.string().nullable(),
    paymentTerms: PaymentTermsSchema,
    retainer: z
      .object({ startMonth: IsoMonthSchema, billingDay: z.number().int(), endMonth: IsoMonthSchema.nullable(), cancelEffectiveMonth: IsoMonthSchema.nullable(), cancelEffectiveDate: IsoDateSchema.nullable(), finalMonth: z.enum(['FULL', 'PRORATE', 'WAIVE']).nullable() })
      .nullable(),
    /** MUT-100: CONTINGENCY only; null on every other type. */
    contingency: z
      .object({
        commissionRateBasisPoints: z.number().int(),
        upfrontTreatment: UpfrontTreatmentSchema,
        outcome: z.enum(['AWAITING', ...CONTINGENCY_OUTCOMES]),
        outcomeDate: IsoDateSchema.nullable(),
        /** AWARDED: the award, in the pricing basis. */
        awarded: AmountSchema.nullable(),
        note: z.string().nullable(),
        outcomeRecordedAt: z.string().datetime().nullable(),
      })
      .nullable()
      .openapi('AgreementContingency'),
    cancelledAt: z.string().datetime().nullable(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Agreement');

export const AgreementDetailSchema = z
  .object({
    agreement: AgreementSchema,
    installments: z.array(InstallmentSchema),
    supplements: z.array(SupplementSchema),
    /** MUT-480 (O2): what was credited on the live installments' receivables, gross; null for a retainer. */
    credited: AmountSchema.nullable(),
    /** MUT-480 (O2): the fee as it stands, = the live installments' gross − `credited`; what `reduce`'s `to` measures. Null for a retainer. */
    effectiveTotal: AmountSchema.nullable(),
  })
  .openapi('AgreementDetail');

// ---- MUT-480: lowering a fixed fee ------------------------------------------

const reduceAmount = {
  /** The gross to take off (positive). Exactly one of `by` and `to`. */
  by: AmountSchema.optional(),
  /** The new effective total, gross (below the current one). Exactly one of `by` and `to`. */
  to: AmountSchema.optional(),
};

export const ReducePreviewRequestSchema = z
  .object({ ...reduceAmount, reasonCode: CreditReasonCodeSchema.optional(), note: z.string().max(500).optional() })
  .openapi('ReducePreviewRequest');

export const ReduceRequestSchema = z
  .object({
    ...reduceAmount,
    reasonCode: CreditReasonCodeSchema,
    /** Required when reasonCode is OTHER (422 REASON_REQUIRED); stored as the credits' reason text. */
    note: z.string().max(500).optional(),
    previewToken: z.string().length(64),
  })
  .openapi('ReduceRequest');

const ReduceFiguresSchema = z.object({ amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema });
const BeforeAfterSchema = z.object({ before: AmountSchema, after: AmountSchema });

export const ReducePreviewResponseSchema = z
  .object({
    /** The installments that change, latest first; `after` null = voided. */
    installments: z.array(z.object({ id: uuid, position: z.number().int(), label: z.string(), before: ReduceFiguresSchema, after: ReduceFiguresSchema.nullable() })),
    /** Credits on this agreement's open receivables, latest posting first. */
    credits: z.array(z.object({ receivableId: uuid, receivableNumber: z.string(), amount: AmountSchema, net: AmountSchema, vat: AmountSchema })),
    requested: AmountSchema,
    /** What lands; below `requested` only on a VAT-exclusive agreement whose gross can't be hit exactly (by `roundedBy`, under one net minor unit). */
    applied: AmountSchema,
    roundedBy: AmountSchema,
    /** This agreement's open receivables. */
    outstanding: BeforeAfterSchema,
    effectiveTotal: BeforeAfterSchema,
    previewToken: z.string().length(64),
  })
  .openapi('ReducePreviewResponse');

export const ReduceResponseSchema = AgreementDetailSchema.extend({ supplement: SupplementSchema, credits: z.array(z.lazy(() => CreditSchema)) }).openapi('ReduceResponse');

// ---- MUT-444: correcting an agreement's terms after posting ----------------

const correctTerms = {
  /** The new contractual amount, in `pricingBasis`. FIXED: positive. CONTINGENCY: the upfront, ≥ 0 (0 with no installments). */
  amount: AmountSchema,
  pricingBasis: PricingBasisSchema,
  vatTreatment: VatTreatmentSchema.optional().openapi({ description: "The installments' default treatment; left out keeps the agreement's own." }),
  paymentTerms: PaymentTermsSchema.optional().openapi({ description: "Left out keeps the agreement's own." }),
  installments: z.array(InstallmentSpecSchema).max(MAX_INSTALLMENTS).openapi({
    description: "The full new schedule, matched to the agreement's live lines by order (k-th to k-th). A billed line keeps its place and its trigger (type, and for DATE the date): otherwise 422 POSTED_INSTALLMENT_CHANGED with details { position, change: TRIGGER | REMOVED }. MUT-2845: a billed line with a receipt or an invoice stays as it is, with its charge, its payments and its id; sending it changed is 422 DOCUMENTED_INSTALLMENT_CHANGED with details { position }. Unbilled lines change freely, and lines may be added.",
  }),
};

export const CorrectAgreementPreviewRequestSchema = z
  .object({ ...correctTerms, reasonCode: CreditReasonCodeSchema.optional(), note: z.string().max(500).optional() })
  .strict()
  .openapi('CorrectAgreementPreviewRequest');

export const CorrectAgreementRequestSchema = z
  .object({
    ...correctTerms,
    reasonCode: CreditReasonCodeSchema,
    /** Required when reasonCode is OTHER (422 REASON_REQUIRED); stored as the credits' reason text and the CORRECTION row's description. */
    note: z.string().max(500).optional(),
    previewToken: z.string().length(64),
  })
  .strict()
  .openapi('CorrectAgreementRequest');

const CorrectionTermsSchema = z.object({ amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema, pricingBasis: PricingBasisSchema, vatTreatment: VatTreatmentSchema, paymentTerms: PaymentTermsSchema, vatRateBasisPoints: z.number().int() });
const BeforeAfter = <T extends z.ZodTypeAny>(schema: T) => z.object({ before: schema, after: schema });

export const CorrectAgreementPreviewResponseSchema = z
  .object({
    terms: BeforeAfter(CorrectionTermsSchema),
    /** One entry per place k: the live line there now (`before`) and the line that replaces it (`after`); null where there is none. */
    installments: z.array(
      z.object({
        before: z.object({ id: uuid, position: z.number().int(), label: z.string(), amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema, trigger: InstallmentTriggerSchema, dueDate: IsoDateSchema, status: ItemStatusSchema, receivableId: uuid.nullable(), receivableNumber: z.string().nullable(), postingDate: IsoDateSchema.nullable() }).nullable(),
        after: z.object({ label: z.string(), amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema, vatTreatment: VatTreatmentSchema, trigger: InstallmentTriggerSchema, dueDate: IsoDateSchema, postingDate: IsoDateSchema.nullable().openapi({ description: 'Billed in the same write on this date (a billed line keeps its original date); null: it waits for its trigger.' }) }).nullable(),
      }),
    ),
    /** Each billed charge is credited for what is left of it (gross − earlier credits), dated its own posting date. */
    credits: z.array(z.object({ receivableId: uuid, receivableNumber: z.string(), effectiveDate: IsoDateSchema, amount: AmountSchema, net: AmountSchema, vat: AmountSchema, priorCredited: AmountSchema.openapi({ description: 'Credits already on the charge, absorbed by the correction and not carried over.' }) })),
    /** The payments that move, oldest first: what each releases from the old charges, where it lands, and what stays unallocated on it. */
    allocations: z.array(z.object({ paymentId: uuid, paymentNumber: z.string(), receivedOn: IsoDateSchema, released: z.array(z.object({ receivableId: uuid, receivableNumber: z.string(), amount: AmountSchema })), placed: z.array(z.object({ position: z.number().int(), amount: AmountSchema })), unallocated: AmountSchema })),
    agreement: z.object({ effectiveTotal: BeforeAfterSchema, outstanding: BeforeAfterSchema }),
    /** The client's figures in the agreement's currency, as the customer summary computes them; `after` = `before` + this correction's change. */
    customer: z.object({ outstanding: BeforeAfterSchema, unallocated: BeforeAfterSchema, balance: BeforeAfterSchema }),
    /** AC1: the change in the client's balance (outstanding − unallocated) = new billed gross − (old billed gross − earlier credits). */
    balanceChange: AmountSchema,
    priorCredited: AmountSchema,
    previewToken: z.string().length(64),
  })
  .openapi('CorrectAgreementPreviewResponse');

export const CorrectAgreementResponseSchema = AgreementDetailSchema.extend({
  supplement: SupplementSchema,
  credits: z.array(z.lazy(() => CreditSchema)),
  /** The charges this write billed: the reposts on their original dates, and any other line due now. */
  receivables: z.array(z.lazy(() => ReceivableSchema)),
  /** The new allocation rows on those charges. */
  allocations: z.array(z.object({ paymentId: uuid, receivableId: uuid, amount: AmountSchema })),
  /** What a moved payment could not place again, left unallocated on it. */
  unallocated: z.array(z.object({ paymentId: uuid, amount: AmountSchema })),
}).openapi('CorrectAgreementResponse');

export const AgreementPreviewResponseSchema = z
  .object({
    /** MUT-100: CONTINGENCY when the request carried `contingency`. */
    type: z.enum(['FIXED', 'CONTINGENCY']),
    contingency: ContingencyTermsSchema.nullable(),
    totals: z.object({ amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema }),
    vatRateBasisPoints: z.number().int(),
    vatTreatment: VatTreatmentSchema,
    currency: CurrencySchema,
    installments: z.array(InstallmentSchema.omit({ id: true, postedAt: true, receivableId: true, version: true })),
    previewToken: z.string().length(64),
  })
  .openapi('AgreementPreviewResponse');

export const AgreementPageSchema = z.object({ items: z.array(AgreementSchema), nextCursor: z.string().nullable() }).openapi('AgreementPage');

export const ListAgreementsQuerySchema = z.object({
  ...pageQuery,
  projectId: uuid.optional(),
  customerId: uuid.optional(),
  status: z.enum(['ACTIVE', 'CANCELLED']).optional(),
  type: AgreementTypeSchema.optional(),
});

export const AgreementIdParamSchema = z.object({ agreementId: uuid });
export const InstallmentIdParamSchema = z.object({ installmentId: uuid });
export const ReceivableIdParamSchema = z.object({ receivableId: uuid });

export const SupplementRequestSchema = z
  .object({
    /** Signed, in the agreement's pricing basis and currency. */
    amount: AmountSchema,
    description: z.string().max(500).optional(),
    effectiveDate: IsoDateSchema,
    distribution: z.enum(['LAST_UNPOSTED', 'PRORATE_UNPOSTED', 'NEW_INSTALLMENT']),
    newInstallment: z
      .object({ label: z.string().min(1).max(80), vatTreatment: VatTreatmentSchema.optional(), trigger: InstallmentTriggerSchema, paymentTerms: PaymentTermsSchema.optional(), dueDate: IsoDateSchema.optional() })
      .optional(),
  })
  .openapi('SupplementRequest');

export const SupplementResponseSchema = z
  .object({
    agreement: AgreementSchema,
    supplement: SupplementSchema,
    installments: z.array(InstallmentSchema),
    effect: z.object({ contractualDelta: AmountSchema, installmentsChanged: z.array(uuid), installmentsCreated: z.array(uuid) }),
  })
  .openapi('SupplementResponse');

export const TriggerInstallmentRequestSchema = z.object({ dueDate: IsoDateSchema.optional() }).openapi('TriggerInstallmentRequest');
export const TriggerInstallmentResponseSchema = z.object({ installment: InstallmentSchema, receivable: z.lazy(() => ReceivableSchema), created: z.boolean() }).openapi('TriggerInstallmentResponse');

export const CancelAgreementRequestSchema = z.object({}).openapi('CancelAgreementRequest');

// ---- MUT-100: contingency terms and outcomes ----------------------------------

export const ContingencyTermsPatchRequestSchema = z
  .object({ commissionRateBasisPoints: z.number().int().optional(), upfrontTreatment: UpfrontTreatmentSchema.optional() })
  .openapi('ContingencyTermsPatchRequest');

const outcomeFields = {
  outcome: ContingencyOutcomeSchema,
  /** AWARDED: required, > 0, in the agreement's pricing basis and currency. NO_RECOVERY: must be absent. */
  awardedAmount: AmountSchema.optional(),
  /** On or after the agreement date, not after today. The commission posts on this date at the VAT rate in force on it. */
  outcomeDate: IsoDateSchema,
  note: z.string().max(500).optional(),
  /** AWARDED: the commission line's label, localized by the caller (422 COMMISSION_LABEL_REQUIRED when missing). */
  commissionLabel: z.string().min(1).max(80).optional(),
  /** Overrides the commission's due date; default = the outcome date plus the agreement's payment terms. */
  dueDate: IsoDateSchema.optional(),
};
const correctionFields = {
  /** A correction may also fix the terms (R3/D5); outside a correction 409 OUTCOME_NOT_RECORDED. */
  commissionRateBasisPoints: z.number().int().optional(),
  upfrontTreatment: UpfrontTreatmentSchema.optional(),
};

export const ContingencyOutcomePreviewRequestSchema = z
  .object({ ...outcomeFields, ...correctionFields, correctionReason: z.string().min(1).max(500).optional() })
  .openapi('ContingencyOutcomePreviewRequest');

export const ContingencyOutcomeRequestSchema = z.object({ ...outcomeFields, previewToken: z.string().length(64) }).openapi('ContingencyOutcomeRequest');

export const ContingencyOutcomeCorrectRequestSchema = z
  .object({ ...outcomeFields, ...correctionFields, /** Becomes the reason on the replaced commission's credit; caller-localized. */ correctionReason: z.string().min(1).max(500), previewToken: z.string().length(64) })
  .openapi('ContingencyOutcomeCorrectRequest');

const billableSchema = z.object({ amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema });

export const ContingencyOutcomePreviewSchema = z
  .object({
    /** RECORD before an outcome exists; CORRECT after (send the same body to /outcome/correct). */
    mode: z.enum(['RECORD', 'CORRECT']),
    outcome: ContingencyOutcomeSchema,
    awarded: AmountSchema.nullable(),
    outcomeDate: IsoDateSchema,
    commissionRateBasisPoints: z.number().int(),
    upfrontTreatment: UpfrontTreatmentSchema,
    /** Award × rate, half up. */
    commission: AmountSchema,
    /** Live upfront installments less the credits on them (stored splits), in the pricing basis. */
    upfrontCounted: AmountSchema,
    /** CREDITED: min(upfrontCounted, commission); SEPARATE: 0. */
    appliedUpfront: AmountSchema,
    /** What posts: commission − appliedUpfront, with VAT at the rate in force on the outcome date. All zero = nothing posts. */
    billable: billableSchema,
    vatRateBasisPoints: z.number().int(),
    postingDate: IsoDateSchema.nullable(),
    dueDate: IsoDateSchema.nullable(),
    /** CORRECT: the commission line being replaced (credited in full when it posted). */
    replaces: z.object({ installmentId: uuid, receivableId: uuid.nullable(), gross: AmountSchema }).nullable(),
    previewToken: z.string().length(64),
  })
  .openapi('ContingencyOutcomePreview');

/** MUT-964: where a record was made. `MALAFAT` = Malafat (its key or Malafat acting as the person); `MTB3A` = a person in MTB3A. */
export const MadeInSchema = z.enum(['MALAFAT', 'MTB3A']).openapi('MadeIn', { description: 'Where the record was made: MALAFAT (Malafat posted it or recorded it as the person) or MTB3A (a person in MTB3A). Since 1.230.0-mut964.' });
export type MadeIn = z.infer<typeof MadeInSchema>;

/**
 * MUT-2027 (epic MUT-2025): an income amount's backing on a business profile, derived on every read and never stored.
 * Absent on a personal profile. Identifiers only; the words a person reads are the clients' (glossary, MUT-2026).
 */
export const IncomeBackingSchema = z
  .object({
    state: z.enum(INCOME_BACKING_STATES).openapi({ description: 'From the money: TO_COLLECT (nothing paid), PARTLY_COLLECTED, COLLECTED, CREDITED (credit notes cover the gross), WRITTEN_OFF (the unpaid rest written off, MUT-1662). A Received is COLLECTED, or REVERSED once reversed.' }),
    overdue: z.boolean().openapi({ description: 'An Owed past its due date in the profile timezone with money still to collect (the overdue rule every figure reads). Always false on a Received.' }),
    documents: z
      .array(
        z.object({
          id: uuid,
          docType: z.string().openapi({ description: 'IssuedDocType. A type with no role (a quote) never appears.' }),
          number: z.number().int(),
          roles: z.array(z.enum(BACKING_ROLES)).min(1).openapi({ description: 'BILLS: a tax invoice or payment request (no tax event) or invoice-receipt bills it. PROVES_PAYMENT: a receipt or invoice-receipt proves the money came in. CREDITS: a credit note.' }),
        }),
      )
      .openapi({ description: 'The issued documents that stand behind it: its own, those of the money that paid it, and those referring to them (credit notes, receipts). Cancelled payment requests are left out.' }),
    awaiting: z.enum(INCOME_AWAITING).nullable().openapi({ description: 'What it waits for when no document bills an Owed or proves a Received: TO_ISSUE (on To issue), WITHOUT_DOCUMENT (marked not for invoice), ISSUED_ELSEWHERE (an invoice from another system is attached, or the business issues elsewhere, ADR-457); null when nothing is due.' }),
  })
  .openapi('IncomeBacking', { description: 'MUT-2027: business profiles only, read by a person (absent on a personal profile and for an API key, as issued documents are session-only). Since 1.439.0-mut2027.' });

export const ReceivableSchema = z
  .object({
    id: uuid,
    /** MUT-1777 (ADR-512 d5): "Added by ‹office›": present when an accountant's office recorded or amended it. Additive since 1.395.0-mut1777. */
    createdBy: OfficeWriterSchema.optional(),
    /** MUT-2006 (CUSTOMER_REMINDERS): when the customer was last reminded to pay; null when never. Absent while the flag is off. */
    lastRemindedAt: z.string().datetime().nullable().optional(),
    customerId: uuid,
    walkIn: z.boolean().optional().openapi({ description: 'MUT-1177: true when its client is the profile’s hidden walk-in buyer (show the walk-in label; the client is in no list and its page is 404). Absent otherwise.' }),
    /** Null for an "Owed" capture with no matter (MUT-65); always set for INSTALLMENT/RETAINER_CHARGE. */
    projectId: uuid.nullable(),
    agreementId: uuid.nullable(),
    origin: z.enum(['INSTALLMENT', 'RETAINER_CHARGE', 'ADJUSTMENT', 'ISSUED_DOCUMENT']),
    madeIn: MadeInSchema,
    originId: uuid.nullable(),
    currency: CurrencySchema,
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
    paid: AmountSchema,
    /** Σ credits (M4). outstanding = gross − paid − credited. */
    credited: AmountSchema,
    outstanding: AmountSchema,
    writtenOff: z
      .object({ amount: AmountSchema, date: IsoDateSchema.nullable(), reason: z.string().nullable() })
      .nullable()
      .openapi({ description: 'MUT-1662: the unpaid rest the person wrote off (outstanding = gross − paid − credited − written off), its date and reason; null when none. A written-off item reads status PAID with this set. Since 1.413.0-mut1662.' }),
    taxInvoiceNumber: z.number().int().nullable().optional().openapi({ description: 'MUT-1662: the number of the tax invoice issued for it, on GET /v1/receivables/{id} only (null when none); absent in lists. Since 1.415.0-mut1662.' }),
    vatTreatment: VatTreatmentSchema,
    vatRateBasisPoints: z.number().int(),
    /** MUT-660: marked "not for invoice" (due no document; outside Invoice income). */
    notForInvoice: z.boolean(),
    dueDate: IsoDateSchema,
    postingDate: IsoDateSchema,
    postedAt: z.string().datetime(),
    status: ItemStatusSchema,
    /** "What you did" (MUT-65, ADJUSTMENT origin only); null otherwise. */
    title: z.string().nullable(),
    /** MUT-373: who captured an Owed entry; only they may re-date it (PATCH /v1/income/{id}). Null for other origins. */
    capturedByUserId: uuid.nullable().openapi({ description: 'Who captured this Owed entry (ADJUSTMENT origin), so a client can offer re-dating only to them. Null for installments, retainer charges, and once that person\'s account is gone.' }),
    number: z.string().openapi({ description: 'CHG-YYYY-NNNN: gap-free per organization and year of postingDate, assigned when it posts, never reused. Since 1.83.0-mut478.', example: 'CHG-2026-0042' }),
    backing: IncomeBackingSchema.optional(),
    pricesIncludeVat: z.boolean().nullable().optional().openapi({ description: 'MUT-2028: an Owed recorded with a VAT choice was typed VAT included (true) or Plus VAT (false); a document issued from it follows, and its VAT is no output VAT until that tax invoice. Null on every other receivable. Since 1.443.0-mut2028.' }),
    bouncedChequeId: uuid.nullable().openapi({ description: 'MUT-1825 (ADR-493): the bounced cheque this Owed was raised for (its `postingDate` is the day it bounced); null on every other receivable. The client tags the row “Cheque bounced”. Since 1.409.0-mut1825.' }),
    version: z.number().int(),
  })
  .openapi('Receivable');


export const ReceivablePageSchema = z.object({ items: z.array(ReceivableSchema), nextCursor: z.string().nullable(), count: countOnlyField }).openapi('ReceivablePage');

export const ListReceivablesQuerySchema = z.object({
  ...pageQuery,
  customerId: uuid.optional(),
  projectId: uuid.optional(),
  currency: CurrencySchema.optional(),
  status: z.enum(['OPEN', 'SETTLED']).optional(),
  origin: z
    .enum(['INSTALLMENT', 'RETAINER_CHARGE', 'ADJUSTMENT', 'ISSUED_DOCUMENT'])
    .optional()
    .openapi({ description: 'MUT-85: only receivables of this origin (ADJUSTMENT: the Owed a person recorded, what a lump sum settles). Since 1.234.0-mut85.' }),
  dueBefore: IsoDateSchema.optional(),
  dueAfter: IsoDateSchema.optional(),
  q: z.string().trim().min(1).max(100).optional().openapi({ description: 'MUT-1988: search. Matches the title, the customer\'s name (case-insensitive, any script) or an amount equal to the gross (with or without separators, Western or Arabic-Indic digits). `%` and `_` are literal. Combines with every other filter. Since 1.434.0-mut1988.' }),
  from: IsoDateSchema.optional().openapi({ description: 'MUT-1988: posted (`postingDate`) on or after. Since 1.434.0-mut1988.' }),
  to: IsoDateSchema.optional().openapi({ description: 'MUT-1988: posted (`postingDate`) on or before. Since 1.434.0-mut1988.' }),
  ...amountRangeQuery,
  count: countOnlyQuery,
});

export const RetainerPreviewRequestSchema = z
  .object({
    projectId: uuid,
    monthlyAmount: AmountSchema,
    currency: CurrencySchema.optional(),
    pricingBasis: PricingBasisSchema,
    vatTreatment: VatTreatmentSchema.optional(),
    startMonth: IsoMonthSchema,
    billingDay: z.number().int().min(1).max(MAX_BILLING_DAY).default(1),
    paymentTerms: PaymentTermsSchema.default('EOM'),
    endMonth: IsoMonthSchema.optional(),
    /** Defaults to today in the organization timezone; the VAT rate is resolved on it. */
    agreementDate: IsoDateSchema.optional(),
    description: z.string().max(500).optional(),
  })
  .openapi('RetainerPreviewRequest');

export const RetainerCreateRequestSchema = RetainerPreviewRequestSchema.extend({ previewToken: z.string().length(64) }).openapi('RetainerCreateRequest');

export const RetainerPreviewResponseSchema = z
  .object({
    monthly: z.object({ amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema }),
    vatRateBasisPoints: z.number().int(),
    vatTreatment: VatTreatmentSchema,
    currency: CurrencySchema,
    /** Service months whose charge would post immediately on create (charge date ≤ today). */
    chargesDueNow: z.array(z.object({ serviceMonth: IsoMonthSchema, chargeDate: IsoDateSchema, dueDate: IsoDateSchema })),
    nextChargeDate: IsoDateSchema.nullable(),
    previewToken: z.string().length(64),
  })
  .openapi('RetainerPreviewResponse');

export const RetainerChargeSchema = z
  .object({
    id: uuid,
    /** The terms version the charge carries (M5); 1 = the original terms. */
    version: z.number().int(),
    serviceMonth: IsoMonthSchema,
    chargeDate: IsoDateSchema,
    amount: AmountSchema,
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
    vatTreatment: VatTreatmentSchema,
    rateBasisPoints: z.number().int(),
    receivableId: uuid,
    status: ItemStatusSchema,
    dueDate: IsoDateSchema,
    postedAt: z.string().datetime(),
  })
  .openapi('RetainerCharge');

export const RetainerTermsSchema = z
  .object({
    version: z.number().int(),
    effectiveMonth: IsoMonthSchema,
    monthlyAmount: AmountSchema,
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
    pricingBasis: PricingBasisSchema,
    vatTreatment: VatTreatmentSchema,
    rateBasisPoints: z.number().int(),
    billingDay: z.number().int(),
    paymentTerms: PaymentTermsSchema,
    endMonth: IsoMonthSchema.nullable(),
    reason: z.string().nullable(),
  })
  .openapi('RetainerTerms');

export const RetainerChargesResponseSchema = z
  .object({
    agreement: AgreementSchema,
    /** Every version of the terms in order; version 1 is the agreement's own terms (M5). */
    versions: z.array(RetainerTermsSchema),
    charges: z.array(RetainerChargeSchema),
  })
  .openapi('RetainerChargesResponse');

export const RetainerChangeRequestSchema = z
  .object({
    effectiveMonth: IsoMonthSchema,
    monthlyAmount: AmountSchema.optional(),
    pricingBasis: PricingBasisSchema.optional(),
    vatTreatment: VatTreatmentSchema.optional(),
    billingDay: z.number().int().min(1).max(MAX_BILLING_DAY).optional(),
    paymentTerms: PaymentTermsSchema.optional(),
    /** null clears the end month. */
    endMonth: IsoMonthSchema.nullable().optional(),
    reason: z.string().min(1).max(500),
  })
  .openapi('RetainerChangeRequest');

export const RetainerChangeApplyRequestSchema = RetainerChangeRequestSchema.extend({ previewToken: z.string().length(64) }).openapi('RetainerChangeApplyRequest');

export const RetainerChangePreviewResponseSchema = z
  .object({
    previous: RetainerTermsSchema,
    next: RetainerTermsSchema,
    effectiveMonth: IsoMonthSchema,
    changed: z.array(z.string()),
    /** The first service month that will be charged at the new terms, or null when every month from the effective month is already charged or the retainer ends before. */
    firstChargedMonth: IsoMonthSchema.nullable(),
    /** Generated months on or after the effective month: they keep their terms. */
    chargesKept: z.array(IsoMonthSchema),
    previewToken: z.string().length(64),
  })
  .openapi('RetainerChangePreviewResponse');

export const RetainerCancelRequestSchema = z
  .object({ effectiveDate: IsoDateSchema, finalMonth: FinalMonthSchema })
  .openapi('RetainerCancelRequest');

export const RetainerCancelApplyRequestSchema = RetainerCancelRequestSchema.extend({
  /** Required when the cancellation creates a credit (PRORATE, or WAIVE on an already-posted final month). */
  previewToken: z.string().length(64).optional(),
}).openapi('RetainerCancelApplyRequest');

export const RetainerCancelPreviewResponseSchema = z
  .object({
    effectiveMonth: IsoMonthSchema,
    finalMonth: FinalMonthSchema,
    finalCharge: z
      .object({ serviceMonth: IsoMonthSchema, days: z.number().int(), daysInMonth: z.number().int(), amount: AmountSchema, net: AmountSchema, vat: AmountSchema, gross: AmountSchema, posted: z.boolean() })
      .nullable(),
    postedCharge: z.object({ chargeId: uuid, receivableId: uuid, gross: AmountSchema, paid: AmountSchema, credited: AmountSchema, outstanding: AmountSchema }).nullable(),
    /** The credit the cancellation creates on the posted final month, or null. */
    adjustment: z.object({ amount: AmountSchema, net: AmountSchema, vat: AmountSchema, limitedByPayments: z.boolean() }).nullable(),
    /** The first month no longer charged, or null when nothing was still to come. */
    stoppedFrom: IsoMonthSchema.nullable(),
    /** The retainer's receivables still outstanding after the adjustment (sum within the retainer). */
    outstandingAfter: AmountSchema,
    previewToken: z.string().length(64),
  })
  .openapi('RetainerCancelPreviewResponse');

export const ReconcileResponseSchema = z
  .object({ installmentsPosted: z.number().int(), chargesCreated: z.number().int(), today: IsoDateSchema })
  .openapi('ReconcileResponse');


// ---- Milestone 4: payments, allocations, reversals, credits, operations ----

// MUT-1448 (ADR-480): CARD and CHEQUE join CASH and BANK, for bill payments and income payments. Additive: a client that
// sends only CASH or BANK is unchanged; a reader must accept a value it does not know. A cheque's own details (number,
// bank, branch, maturity) arrive with MUT-1443; until then an issued receipt refuses a CHEQUE payment line.
export const PaymentMethodSchema = z
  .enum(['CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER'])
  .openapi('PaymentMethod', { description: 'How money moved. CARD and CHEQUE since 1.330.0-mut1448; OTHER (e.g. Bit; an issued document\'s payment line names it in `reference`) since 1.408.0-mut1481; readers accept values they do not know.' });

/**
 * MUT-1468: an expense's payment answer, the same values as PaymentMethod. Inline, not the registered component: a
 * nullable ref would turn the shared PaymentMethod component itself nullable (the `terms` lesson). A card or account
 * the payment names will be a sibling field (paymentAccountId), never a value here.
 */
const PaidWithSchema = z.enum(PaymentMethodSchema.options);

// ---- MUT-478: the customer statement (ledger card) ----

export const CustomerStatementQuerySchema = z.object({
  currency: CurrencySchema.openapi({ description: 'Required: a statement is in one currency.' }),
  projectId: uuid.optional().openapi({ description: "Narrows to one of the customer's projects: its charges and credits, and payments as their allocations there." }),
  from: IsoDateSchema.optional().openapi({ description: 'Lines before this date fold into openingBalance.' }),
  to: IsoDateSchema.optional().openapi({ description: 'Lines after this date are left out. Omitted: every line, including ones dated after asOf.' }),
  limit: z.coerce.number().int().min(1).max(500).default(200).openapi({ description: 'Lines per page, 1–500.' }),
  cursor: z.string().optional().openapi({ description: 'Opaque `nextCursor` from the previous page.' }),
  order: z.enum(['asc', 'desc']).default('asc').openapi({ description: 'MUT-664: asc (oldest first, the default) or desc (newest first). The running balance, opening, totals and closing are the same either way.' }),
});

/** MUT-664: a document standing on a statement line (issued here, or attached from elsewhere: MUT-647, MUT-481). */
export const StatementDocumentTagSchema = z
  .object({
    id: uuid.nullable().openapi({ description: 'The issued document; null for one issued elsewhere' }),
    source: z.enum(['ISSUED', 'EXTERNAL']),
    // MUT-1975: QUOTE for the type's completeness; a quote stands on no entry, so no statement line carries one.
    docType: z.enum(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE']),
    number: z.string(),
    fromQuote: z
      .object({ id: uuid, number: z.string().openapi({ description: 'As shown: QT-0007' }), percent: z.string().nullable() })
      .optional()
      .openapi({ description: 'MUT-1975 (N2): the quote this document was issued from, and the percent of a percent share; absent otherwise. Since 1.450.0-mut1975.' }),
  })
  .openapi('StatementDocumentTag');

const StatementLineBase = {
  /** The source row's id (receivable, credit, payment, or allocation on a project statement); a reversal adds ":reversal". */
  id: z.string(),
  date: IsoDateSchema,
  /** CHG- number on a charge, PAY- number on a payment and its reversal, null on a credit. */
  number: z.string().nullable(),
  /** Null for money not tied to one project. */
  projectId: uuid.nullable(),
  debit: AmountSchema,
  credit: AmountSchema,
  runningBalance: AmountSchema,
  /** MUT-664: the documents on the line; always [] when invoicing is off for the profile. */
  documents: z.array(StatementDocumentTagSchema),
  /** MUT-664: the document the line is still due (MUT-660's rule); null when none, or invoicing is off. */
  due: z.enum(['TAX_INVOICE', 'PAYMENT_REQUEST', 'RECEIPT', 'TAX_INVOICE_RECEIPT']).nullable(),
};

export const StatementChargeOriginSchema = z
  .discriminatedUnion('type', [
    z.object({ type: z.literal('INSTALLMENT'), agreementId: uuid, position: z.number().int(), of: z.number().int() }),
    z.object({ type: z.literal('RETAINER_CHARGE'), agreementId: uuid, serviceMonth: IsoMonthSchema }),
    z.object({ type: z.literal('CONTINGENCY_FEE'), agreementId: uuid }),
    z.object({ type: z.literal('ADJUSTMENT'), title: z.string().nullable() }),
  ])
  .openapi('StatementChargeOrigin');

export const StatementLineSchema = z
  .discriminatedUnion('kind', [
    z.object({
      ...StatementLineBase,
      kind: z.literal('CHARGE'),
      receivableId: uuid,
      origin: StatementChargeOriginSchema,
      dueDate: IsoDateSchema,
      net: AmountSchema,
      vat: AmountSchema,
      gross: AmountSchema,
      outstanding: AmountSchema,
      status: ItemStatusSchema,
      /** Days past dueDate as of asOf while overdue; null otherwise. */
      daysOverdue: z.number().int().nullable(),
    }),
    z.object({ ...StatementLineBase, kind: z.literal('CREDIT'), receivableId: uuid, receivableNumber: z.string(), reason: z.string(), reasonCode: CreditReasonCodeSchema.nullable() }),
    z.object({
      ...StatementLineBase,
      kind: z.literal('PAYMENT'),
      paymentId: uuid,
      method: PaymentMethodSchema,
      reference: z.string().nullable(),
      /** MUT-481: the legal receipt's number, when the payment carries one. */
      receiptNumber: z.string().nullable(),
      /** Whole-customer statement: what is still to apply (0 once reversed); null on a project statement. */
      unallocated: AmountSchema.nullable(),
      /** Project statement: the allocation shown; null on the whole-customer statement. */
      allocated: AmountSchema.nullable(),
    }),
    z.object({
      ...StatementLineBase,
      kind: z.literal('PAYMENT_REVERSAL'),
      paymentId: uuid,
      receiptNumber: z.string().nullable(),
      reason: z.string().nullable(),
      /** MUT-443: set when the reversal was a correction (POST /v1/payments/{id}/correct); null for a plain reverse. MUT-1825: CHEQUE_BOUNCED when a cheque bounced (the statement’s “Cheque bounced” line). */
      reasonCode: z.union([CreditReasonCodeSchema, z.literal('CHEQUE_BOUNCED')]).nullable(),
      /** MUT-1830 (since 1.411.0-mut1830): the bounced cheque (CHEQUE_BOUNCED only): its number and bank, never the account; null otherwise. `bankName` is the bank as typed, for one outside the Israeli list. */
      cheque: z
        .object({
          number: z.string(),
          bankCode: z.string(),
          bankName: z.string().nullable(),
          returnedOn: IsoDateSchema.nullable().openapi({ description: 'MUT-2216: the day the bank returned it, as recorded; null when none was.' }),
          returnReason: z.object({ ar: z.string(), en: z.string(), he: z.string() }).nullable().openapi({ description: 'MUT-2216: the bank\'s reason in each language; null for OTHER or none.' }),
          returnReasonNote: z.string().nullable().openapi({ description: 'MUT-2216: the person\'s words for OTHER.' }),
          bankFee: z.object({ amount: AmountSchema, currency: CurrencySchema }).nullable().openapi({ description: 'MUT-2216: what the bank charged for the return.' }),
        })
        .nullable(),
    }),
    z.object({
      ...StatementLineBase,
      kind: z.literal('REFUND'),
      /** MUT-643 (since 1.137.0-mut643): money a credit note gave back to the client; a debit dated refundedOn. Whole-customer statement only. */
      refundId: uuid,
      /** The credit note that refunded it. */
      creditNoteId: uuid,
      method: PaymentMethodSchema,
      reference: z.string().nullable(),
    }),
  ])
  .openapi('StatementLine');

/** MUT-664 (for MUT-663's Clients list): every client's balance per currency; negative = in credit (D15). */
export const CustomerBalancesSchema = z
  .object({
    asOf: IsoDateSchema,
    balances: z.array(z.object({ customerId: uuid, currency: CurrencySchema, balance: AmountSchema })),
  })
  .openapi('CustomerBalances');

export const CustomerStatementSchema = z
  .object({
    customerId: uuid,
    currency: CurrencySchema,
    projectId: uuid.nullable(),
    from: IsoDateSchema.nullable(),
    to: IsoDateSchema.nullable(),
    /** Today in the organization timezone: what daysOverdue and a dated-ahead Owed are counted against. */
    asOf: IsoDateSchema,
    /** The balance before the period's first line (the same on every page). */
    openingBalance: AmountSchema,
    /** The whole period's, the same on every page. */
    totals: z.object({ debit: AmountSchema, credit: AmountSchema }),
    /** openingBalance + debits − credits for the period. With no project and no period: the customer summary's outstanding − unallocated. */
    closingBalance: AmountSchema,
    /** In `order` (oldest first by default); runningBalance carries across pages. */
    lines: z.array(StatementLineSchema),
    nextCursor: z.string().nullable(),
  })
  .openapi('CustomerStatement');
export const PaymentStatusSchema = z.enum(['POSTED', 'REVERSED']).openapi('PaymentStatus');
/** Where a write came from (MUT-65). Audit metadata for most writes; persisted on an inbox entry (MUT-66) and on a captured payment (MUT-61). */
export const CaptureSourceSchema = z.enum(['app', 'siri', 'widget', 'quick_action', 'share']).openapi('CaptureSource');
/** MUT-66 persists this on an inbox entry, so the serializer needs the type, not just the schema. */
export type CaptureSource = z.infer<typeof CaptureSourceSchema>;
/**
 * MUT-436 (ADR-201): a stored capture source, as responses carry it — every input value, plus 'mcp' (the person's own
 * Claude), which only the MCP tools write. Requests keep CaptureSourceSchema, so no client can claim 'mcp'.
 * MUT-1135: 'statement' = made by a bank statement's Confirm (since 1.265.0-mut1135). MUT-507: 'invoice' = made by
 * approving an invoice issued elsewhere from the invoice inbox.
 */
export const StoredCaptureSourceSchema = z.enum(['app', 'siri', 'widget', 'quick_action', 'share', 'mcp', 'malafat', 'statement', 'invoice']).openapi('StoredCaptureSource');
export type StoredCaptureSource = z.infer<typeof StoredCaptureSourceSchema>;
/** MUT-61: who put a payment on the ledger — Malafat's integration, or a person capturing money they were handed. */
export const PaymentOriginSchema = z.enum(['integration', 'capture', 'issued_document']).openapi('PaymentOrigin');
/** MUT-61: how much of a payment has been applied; a REVERSED payment reads `unallocated` (see status). */
export const AllocationStateSchema = z.enum(['unallocated', 'partial', 'allocated']).openapi('AllocationState');
export const AllocationStrategySchema = z.enum(['OLDEST_FIRST', 'SETTLE_MATTERS']).openapi('AllocationStrategy');

export const AllocationRequestSchema = z.object({ receivableId: uuid, amount: AmountSchema }).openapi('AllocationRequest');

const previewSource = {
  /** A new payment: who, which currency, how much. */
  customerId: uuid.optional(),
  currency: CurrencySchema.optional(),
  amount: AmountSchema.optional(),
  /** Or a posted payment whose unallocated funds are being allocated. */
  paymentId: uuid.optional(),
};

export const AllocationPreviewRequestSchema = z
  .object({
    ...previewSource,
    strategy: AllocationStrategySchema.optional(),
    /** Explicit set; wins over strategy. Absent with no strategy = everything unallocated. */
    allocations: z.array(AllocationRequestSchema).max(200).optional(),
  })
  .openapi('AllocationPreviewRequest');

export const BalanceSchema = z.object({ outstanding: AmountSchema, overdue: AmountSchema }).openapi('Balance');

export const EligibleReceivableSchema = z
  .object({ receivableId: uuid, projectId: uuid, agreementId: uuid.nullable(), origin: z.enum(['INSTALLMENT', 'RETAINER_CHARGE', 'ADJUSTMENT', 'ISSUED_DOCUMENT']), dueDate: IsoDateSchema, gross: AmountSchema, outstanding: AmountSchema, status: ItemStatusSchema })
  .openapi('EligibleReceivable');

export const AllocationPreviewResponseSchema = z
  .object({
    customerId: uuid,
    currency: CurrencySchema,
    /** The amount available: the new payment's amount or the payment's unallocated funds. */
    amount: AmountSchema,
    allocations: z.array(AllocationRequestSchema),
    allocated: AmountSchema,
    unallocated: AmountSchema,
    eligible: z.array(EligibleReceivableSchema),
    balances: z.object({
      receivables: z.array(z.object({ receivableId: uuid, projectId: uuid, outstandingBefore: AmountSchema, outstandingAfter: AmountSchema, statusBefore: ItemStatusSchema, statusAfter: ItemStatusSchema })),
      projects: z.array(z.object({ projectId: uuid, before: BalanceSchema, after: BalanceSchema })),
      customer: z.object({ before: BalanceSchema, after: BalanceSchema }),
    }),
    warnings: z.array(z.enum(['NO_ELIGIBLE_RECEIVABLES'])),
    previewToken: z.string().length(64),
  })
  .openapi('AllocationPreviewResponse');

// ---- MUT-1472 (epic MUT-1402, ADR-482): a profile's cards and bank accounts ----

export const PaymentAccountKindSchema = z.enum(['CARD', 'BANK']).openapi('PaymentAccountKind', { description: 'MUT-1472: a card, or a bank account. Since 1.337.0-mut1472.' });

const accountTail = z.string().regex(/^\d{4}$/).openapi({ description: 'The last 4 digits, never more.', example: '4417' });

export const PaymentAccountSchema = z
  .object({
    id: uuid,
    kind: PaymentAccountKindSchema,
    label: z.string().nullable().openapi({ description: 'The person’s name for it (≤ 40, e.g. "Isracard business"); never holds an account number.' }),
    tail: accountTail,
    issuer: z.string().nullable().optional().openapi({ description: 'MUT-1639: CARD only, who issued the card (≤ 40, e.g. "Isracard"); never a number. Present on cards (null when not given), absent on bank accounts. Since 1.373.0-mut1639.' }),
    statementDay: z.number().int().min(1).max(28).nullable().optional().openapi({ description: 'MUT-2088 (ADR-640): the day of the month the person chose for this account’s statement; null while the server learns it from their confirmed statements. Since 1.463.0-mut2088.' }),
    bankCode: z.string().nullable().openapi({ description: 'BANK only: the Israeli bank code (e.g. "12" Hapoalim). Null on a card or when not given.' }),
    currency: CurrencySchema.nullable(),
    isDefault: z.boolean().openapi({ description: 'The kind’s default: a new payment by this kind with no account named takes it. At most one per kind.' }),
    archived: z.boolean().openapi({ description: 'Removed from the picker; rows that name it keep reading it.' }),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    bankName: z.string().nullable().optional().openapi({ description: 'MUT-1606: BANK only, a bank outside the Israeli list, by name (≤ 60). Present while BUSINESS_DETAILS is on. Since 1.344.0-mut1606.' }),
    onDocuments: z.boolean().optional().openapi({ description: 'MUT-1606 (ADR-488): printed on invoices ("pay by transfer to…"). At most one per profile, a live BANK account. Present while BUSINESS_DETAILS is on. Since 1.344.0-mut1606.' }),
    branchCode: z.string().nullable().optional().openapi({ description: 'MUT-1606: the branch (3 digits with an Israeli bankCode). Only on the printed account; returned to owners, co-owners and bookkeepers only. Since 1.344.0-mut1606.' }),
    accountNumber: z.string().nullable().optional().openapi({ description: 'MUT-1606 (ADR-488): the full account number, digits only; ends with `tail`. Only on the printed account; returned to owners, co-owners and bookkeepers only. Since 1.344.0-mut1606.' }),
    holderName: z.string().nullable().optional().openapi({ description: 'MUT-1606: the account holder as the bank holds it (≤ 80). Only on the printed account; owners, co-owners and bookkeepers. Since 1.344.0-mut1606.' }),
    iban: z.string().nullable().optional().openapi({ description: 'MUT-1606: the IBAN without spaces, in capitals. Only on the printed account; owners, co-owners and bookkeepers. Since 1.344.0-mut1606.' }),
  })
  .openapi('PaymentAccount', {
    description:
      'MUT-1472: one of the profile’s cards or bank accounts, known by its last 4 digits. MUT-1606 (ADR-488): the one BANK account printed on invoices also keeps its full transfer details (branch, number, holder, IBAN); every other account, and every card, stays last 4 digits only. Since 1.337.0-mut1472.',
  });

export const PaymentAccountListSchema = z.object({ items: z.array(PaymentAccountSchema) }).openapi('PaymentAccountList');

/** What an expense, a bill payment, an income payment or a statement read shows of the account it names. */
export const PaymentAccountSummarySchema = z
  .object({ id: uuid, kind: PaymentAccountKindSchema, tail: accountTail, label: z.string().nullable() })
  .openapi('PaymentAccountSummary', { description: 'MUT-1472: the account a row names (archived ones too). Since 1.337.0-mut1472.' });

export const ListPaymentAccountsQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
  kind: PaymentAccountKindSchema.optional(),
});
export const PaymentAccountIdParamSchema = z.object({ paymentAccountId: uuid.openapi({ param: { name: 'paymentAccountId', in: 'path' } }) });

export const CreatePaymentAccountRequestSchema = z
  .object({
    kind: PaymentAccountKindSchema,
    tail: accountTailInput.optional().openapi({ description: 'Exactly the last 4 digits. Required unless accountNumber is sent (MUT-1606: then it may be left out and is taken from the number, or must equal its last 4 digits, TAIL_MISMATCH).' }),
    label: accountLabelInput.nullable().optional(),
    issuer: accountIssuerInput.nullable().optional(),
    bankCode: bankCodeInput.nullable().optional(),
    currency: CurrencySchema.nullable().optional(),
    isDefault: z.boolean().optional().openapi({ description: 'True makes it the kind’s default (the earlier default stops being one). The kind’s first account becomes its default when this is absent.' }),
  })
  .merge(TransferDetailsInputSchema)
  .strict()
  .refine((body) => body.tail !== undefined || (body.accountNumber ?? '') !== '', { message: 'Send tail, or accountNumber', path: ['tail'] })
  .openapi('CreatePaymentAccountRequest', { description: `MUT-1606: ${TRANSFER_REASONS}` });

export const UpdatePaymentAccountRequestSchema = z
  .object({
    label: accountLabelInput.nullable().optional(),
    issuer: accountIssuerInput.nullable().optional(),
    statementDay: z.number().int().min(1).max(28).nullable().optional().openapi({ description: 'MUT-2088 (ADR-640): 1 to 28 chooses the statement day and stops learning; null goes back to learning. Else 422 naming `statementDay`. Since 1.463.0-mut2088.' }),
    bankCode: bankCodeInput.nullable().optional(),
    currency: CurrencySchema.nullable().optional(),
    isDefault: z.boolean().optional(),
    archived: z.boolean().optional().openapi({ description: 'True archives it (it also stops being the default, and MUT-1606, stops being printed and loses its full details); false restores it (409 DUPLICATE_ACCOUNT when a live twin exists).' }),
  })
  .merge(TransferDetailsInputSchema)
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field' })
  .openapi('UpdatePaymentAccountRequest', { description: `Kind and tail never change: a different card is a new account (MUT-1606: an accountNumber must end with the tail). ${TRANSFER_REASONS}` });

/** MUT-1472 (Basel, 2026-12-08, "As last time"): how this vendor was paid last. */
export const VendorLastPaymentSchema = z
  .object({
    paidWith: z.enum(PaymentMethodSchema.options).nullable(),
    paymentAccountId: uuid.nullable().openapi({ description: 'Null when the last answer named no account, or the account is archived now.' }),
    paymentAccount: PaymentAccountSummarySchema.nullable(),
  })
  .openapi('VendorLastPayment', { description: 'MUT-1472: the newest expense (bill payments post one) of this vendor with a payment answer; both null when none. Clients pre-select it before the kind’s default. Since 1.337.0-mut1472.' });
export const VendorIdPathSchema = z.object({ vendorId: uuid.openapi({ param: { name: 'vendorId', in: 'path' } }) });

/** The field every write that names an account takes. */
export const paymentAccountIdInput = uuid.nullable().optional();

// ---- MUT-1443 (epic MUT-1401, ADR-493): cheques ---------------------------------------------------------------------

const CHEQUES_SINCE = 'Since 1.353.0-mut1443, while CHEQUES is on (`cheques` in /v1/me features); off, a `cheque` field is refused (422 FEATURE_OFF).';

export const ChequeInputSchema = z
  .object({
    number: z.string().min(1).max(20).openapi({ description: 'The cheque number: 1 to 10 digits (spaces and dashes dropped); else 422 CHEQUE_NUMBER_INVALID.', example: '000123' }),
    bankCode: z.string().min(1).max(5).openapi({ description: 'The bank code as the cheque prints it, 1 to 3 digits (e.g. 12); else 422 BANK_CODE_INVALID.', example: '12' }),
    bankName: z.string().max(60).nullable().optional().openapi({ description: 'The bank’s name as typed, for a bank outside the Israeli list (a Palestinian bank); at most 60 characters (422 NAME_TOO_LONG). Since 1.409.0-mut1825.' }),
    branch: z.string().min(1).max(8).openapi({ description: 'The branch, 1 to 5 digits; else 422 BRANCH_INVALID.', example: '600' }),
    account: z.string().min(1).max(30).openapi({ description: 'The whole account number, 1 to 15 digits; else 422 ACCOUNT_INVALID. Printed on the receipt and in the uniform file (1309); never logged.', example: '123456' }),
    maturityOn: IsoDateSchema.openapi({ description: 'The date written on the cheque: not more than six months before the payment’s date nor three years after it (422 MATURITY_INVALID). After the payment’s date it is post-dated.' }),
    drawerName: z.string().max(80).nullable().optional().openapi({ description: 'Who signed it (a received cheque: the client or someone else).' }),
    payeeName: z.string().max(80).nullable().optional().openapi({ description: 'The written “pay to” (a cheque you paid with: the supplier).' }),
    imageFileId: uuid.nullable().optional().openapi({ description: 'The photo: an attachment of this profile (POST /v1/attachments).' }),
    readId: uuid.nullable().optional().openapi({ description: 'The reading that filled the fields (MUT-1478), for accuracy counts.' }),
  })
  .strict()
  .openapi('ChequeInput', { description: `MUT-1443: a cheque's details on a money write whose method is CHEQUE (else 422 CHEQUE_METHOD_MISMATCH). ${CHEQUES_SINCE}` });

export const ChequeDirectionSchema = z.enum(['RECEIVED', 'ISSUED']).openapi('ChequeDirection');
export const ChequeStateSchema = z.enum(['IN_HAND', 'DEPOSITED', 'CLEARED', 'BOUNCED', 'ISSUED', 'RETURNED']).openapi('ChequeState');

/** Unregistered, so `.nullable()` of it is an inline nullable object: `.nullable()` on the registered `Cheque` marked the whole component nullable in the generated types (MUT-1825). */
const ChequeObject = z.object({
    id: uuid,
    direction: ChequeDirectionSchema,
    paymentId: uuid.nullable().openapi({ description: 'RECEIVED: the income payment.' }),
    billPaymentId: uuid.nullable().openapi({ description: 'ISSUED: the bill payment it paid.' }),
    expenseId: uuid.nullable().openapi({ description: 'ISSUED: the expense it paid directly.' }),
    number: z.string(),
    bankCode: z.string(),
    bankName: z.string().nullable().openapi({ description: 'The bank’s name as typed, for a bank outside the Israeli list; null otherwise. Since 1.409.0-mut1825.' }),
    branch: z.string(),
    account: z.string(),
    amount: AmountSchema.openapi({ description: 'Its payment’s amount, always.' }),
    currency: CurrencySchema,
    maturityOn: IsoDateSchema,
    postDated: z.boolean().openapi({ description: 'Dated after the day of its payment.' }),
    drawerName: z.string().nullable(),
    payeeName: z.string().nullable(),
    state: ChequeStateSchema,
    stateOn: IsoDateSchema.openapi({ description: 'The day of the last state change (a bounce or return may be undone that day only).' }),
    toClear: z.boolean().openapi({ description: 'RECEIVED in hand or deposited; ISSUED not yet cleared or returned.' }),
    bundleId: uuid.nullable(),
    imageFileId: uuid.nullable(),
    readId: uuid.nullable(),
    returnedOn: IsoDateSchema.nullable().openapi({ description: 'MUT-2057 (since 1.477.0-mut2005, contract 2.204.0): the day the bank returned it; null unless BOUNCED with a recorded return.' }),
    returnReasonCode: z.string().nullable().openapi({ description: 'MUT-2057: the bank’s reason code from `GET /v1/cheques/return-reasons`, or `OTHER`.' }),
    returnReason: z.object({ ar: z.string(), en: z.string(), he: z.string() }).nullable().openapi({ description: 'MUT-2057: the reason’s label in each language (the Bank of Israel’s own Hebrew); null for OTHER or none.' }),
    returnReasonNote: z.string().nullable().openapi({ description: 'MUT-2057: the person’s words, at most 120 characters; required with OTHER.' }),
    bankFee: z.object({ amount: AmountSchema, currency: CurrencySchema, expenseId: uuid.nullable().openapi({ description: 'The expense the fee was saved as; null when it was not saved (or the expense was deleted).' }) }).nullable().openapi({ description: 'MUT-2057: what the bank charged for the return.' }),
    version: z.number().int().positive().openapi({ description: 'Send it back in If-Match on every write.' }),
    createdAt: z.string().datetime(),
  });

export const ChequeSchema = ChequeObject.openapi('Cheque', { description: `MUT-1443 (ADR-493): one cheque on its payment. ${CHEQUES_SINCE}` });

/** MUT-1478: the fields of one cheque photo, every one nullable (an empty one is for the person to type). */
const ChequeReadFieldsShape = {
  number: z.string().nullable(),
  bankCode: z.string().nullable(),
  branch: z.string().nullable(),
  account: z.string().nullable().openapi({ description: 'The whole account number. Never logged.' }),
  amount: AmountSchema.nullable(),
  currency: CurrencySchema.nullable(),
  date: IsoDateSchema.nullable().openapi({ description: 'The date written on the cheque; a post-dated one is in the future. Send it as `maturityOn`.' }),
  payeeName: z.string().nullable(),
  drawerName: z.string().nullable(),
};

export const ChequeReadResponseSchema = z
  .object({
    readId: uuid.openapi({ description: 'Send it as `readId` in the cheque, for accuracy counts.' }),
    imageFileId: uuid.openapi({ description: 'The photo, kept as an attachment of this profile: send it as `imageFileId` in the cheque.' }),
    fields: z.object(ChequeReadFieldsShape),
    confidence: z.object(Object.fromEntries(Object.keys(ChequeReadFieldsShape).map((k) => [k, z.number().min(0).max(1).optional()]))).openapi({ description: 'Per field read, 0 to 1. A field under 0.6 is left null.' }),
    aiRead: z.boolean().openapi({ description: 'The AI fallback filled a field OCR missed.' }),
    aiSkipped: z.enum(['limit']).nullable().optional().openapi({ description: "MUT-1647: `limit` when OCR missed a field and the AI fallback was not asked because the payer's AI reads for the week or the month were used up; null otherwise, including when the person never turned AI reading on (since MUT-1647 the fallback needs their consent). Never an error. Additive since 1.456.0-mut1647." }),
    notCheque: z.boolean().openapi({ description: 'MUT-1827: true when none of the cheque’s printed line (number, bank, branch, account) was read, by OCR or the AI: the photo is not a cheque (a receipt). The client offers it as the receipt and makes no cheque line. Since 1.410.0-mut1827.' }),
    direction: z.enum(['RECEIVED', 'ISSUED', 'UNSORTED']).openapi({ description: 'Which way the cheque goes (C10): ISSUED when its drawer is this profile’s own bank account or name; RECEIVED when it is nobody’s of the profile; UNSORTED when unsure.' }),
    directionConfidence: z.number().min(0).max(1).openapi({ description: 'How sure the cheque is this profile’s own.' }),
    paymentAccountId: uuid.nullable().openapi({ description: 'ISSUED by account: the matched payment account.' }),
    match: z.object({ customerId: uuid.nullable(), receivableId: uuid.nullable() }).openapi({ description: 'Suggestions to prefill, never saved: the customer (the MICR account seen on past cheques, else the drawer’s name) and their oldest open Owed in the cheque’s currency.' }),
  })
  .openapi('ChequeReadResponse', {
    description: `MUT-1478: what a cheque photo says, for the person to confirm. Nothing but the photo is saved. Since 1.399.0-mut1478, while CHEQUES is on.`,
  });

/** MUT-1322 (ADR-705): withholding tax (ניכוי במקור) on a payment: a percent of its amount, or an amount. */
export const WithholdingInputSchema = z
  .union([
    z.object({ percent: z.string().max(6).openapi({ description: 'Above 0 and below 100, at most two decimals ("5", "10", "7.5"); of the payment\'s amount, half up to the minor unit.' }) }).strict(),
    z.object({ amount: AmountSchema.openapi({ description: 'The amount withheld, above 0 and below the payment\'s amount.' }) }).strict(),
  ])
  .openapi('WithholdingInput', {
    description: `MUT-1322 (ADR-705): what the payer withheld at source and paid to the Tax Authority (ניכוי במקור). The payment's whole amount settles; the money that came in is amount − withheld. 422 WITHHOLDING_INVALID (bad percent, nothing, or all of it). While WITHHOLDING_TAX is off (/v1/me features does not name withholding_tax) any withholding is refused: 422 VALIDATION_FAILED, details.reason WITHHOLDING_UNAVAILABLE, field withholding. Since 1.501.0-mut1322; the flag since 1.504.0-mut1322.`,
  });
const withholdingInput = WithholdingInputSchema.optional();

const chequeInput = ChequeInputSchema.optional().openapi({ description: `MUT-1443: method CHEQUE only: its details, saved with the payment in one write. ${CHEQUES_SINCE}` });
const chequeOutput = ChequeObject.nullable().optional().openapi({ description: `MUT-1443: its cheque when the method is CHEQUE and the details were given; null otherwise. Absent where the answer does not carry it. ${CHEQUES_SINCE}` });

export const CreatePaymentRequestSchema = z
  .object({
    customerId: uuid,
    currency: CurrencySchema,
    amount: AmountSchema,
    receivedOn: BoundedMoneyDateSchema,
    method: PaymentMethodSchema,
    reference: z.string().max(120).optional(),
    receiptNumber: z
      .string()
      .max(200)
      .nullable()
      .optional()
      .openapi({ description: "MUT-481: the legal receipt's number from the firm's invoicing app; trimmed, 1–64 characters, no control characters (else 422 RECEIPT_NUMBER_INVALID). Not unique. With replacesPaymentId, leaving it out keeps the replaced payment's number and null clears it, so a client that always sends null clears it on every correction." }),
    notes: z.string().max(2000).optional(),
    /** A REVERSED payment of the same customer this one corrects. */
    replacesPaymentId: uuid.optional(),
    allocations: z.array(AllocationRequestSchema).max(200),
    previewToken: z.string().length(64),
    paymentAccountId: paymentAccountIdInput.openapi({ description: 'MUT-1472: the bank account the money went into (BANK and CARD methods; card income settles into a bank account). Absent takes the BANK default for those methods; null names none. 422 ACCOUNT_KIND_MISMATCH, ACCOUNT_ARCHIVED, PAYMENT_ACCOUNT_NOT_FOUND. Since 1.337.0-mut1472.' }),
    cheque: chequeInput,
    withholding: WithholdingInputSchema.nullable()
      .optional()
      .openapi({ description: 'MUT-2763: tax withheld at source, of `amount` (the whole payment, which is what the allocations settle). With replacesPaymentId, left out keeps what the replaced payment withheld and null removes it. Not in the preview. Since 1.669.0-mut2763.' }),
  })
  .openapi('CreatePaymentRequest');

export const AllocationSchema = z
  .object({ id: uuid, receivableId: uuid, projectId: uuid, origin: z.enum(['INSTALLMENT', 'RETAINER_CHARGE', 'ADJUSTMENT', 'ISSUED_DOCUMENT']), amount: AmountSchema, receivableOutstanding: AmountSchema, receivableStatus: ItemStatusSchema, createdAt: z.string().datetime() })
  .openapi('Allocation');

/** MUT-2622 (ADR-796): money in on the caller's own You. Elsewhere, or with `money_in` off, sending one is 422 MONEY_KIND_NOT_HERE. */
export const MoneyKindSchema = z.enum(MONEY_KINDS).openapi('MoneyKind');
const moneyKindField = MoneyKindSchema.optional().openapi({ description: 'MUT-2622: what the money is; on your own You only, when `money_in` is in your features.' });
const payerText = z.string().trim().min(1).max(80);
export const moneyOutput = {
  moneyKind: MoneyKindSchema.optional(),
  payer: z.string().optional().openapi({ description: 'MUT-2622: who it came from (employer, tenant); never a customer. To the owner of the You only.' }),
  onStatement: z.boolean().optional(),
};

export const PaymentSchema = z
  .object({
    id: uuid,
    /** MUT-1777 (ADR-512 d5): "Added by ‹office›": present when an accountant's office recorded or amended it. Additive since 1.395.0-mut1777. */
    createdBy: OfficeWriterSchema.optional(),
    number: z.string(),
    /** Null for "Received" captured with no client (MUT-65). */
    customerId: uuid.nullable(),
    walkIn: z.boolean().optional().openapi({ description: 'MUT-1177: true when its client is the profile’s hidden walk-in buyer (show the walk-in label; the client is in no list and its page is 404). Absent otherwise.' }),
    /** MUT-61: the matter picked when the payment was captured — a hint until it is allocated, after which its allocations say where it went. Null for payments Malafat recorded. */
    projectId: uuid.nullable().openapi({ description: 'The matter picked when a person captured this payment — a hint until it is allocated; after that its allocations say where the money went. Null for payments recorded through the API key.' }),
    /** MUT-61: `capture` for money a person recorded (the phone, the portal); filter on it with `allocationState` to find what still needs allocating. */
    origin: PaymentOriginSchema,
    madeIn: MadeInSchema,
    /** MUT-61: the capture surface, when the client sent one; always null for `integration`. */
    // Inline, not a $ref: this generator drops `nullable` beside a $ref to StoredCaptureSource (the D1 contract test).
    captureSource: z.enum(StoredCaptureSourceSchema.options).nullable().openapi({ description: "The capture surface; 'malafat' = recorded by Malafat acting as the person (MUT-596). Null for `integration`." }),
    /** MUT-61: who captured it; null for `integration`, or once that person's account is gone. */
    capturedBy: z.object({ userId: uuid, displayName: z.string() }).nullable().openapi({ description: 'Who captured it: null for payments recorded through the API key, and once that person\'s account is gone.' }),
    currency: CurrencySchema,
    amount: AmountSchema,
    withheld: AmountSchema.openapi({ description: 'MUT-1322 (ADR-705): the part of `amount` the payer withheld at source; the money that came in is amount − withheld. "0.00" when none. Since 1.501.0-mut1322.' }),
    withholdingPercent: z.string().nullable().openapi({ description: 'MUT-1322: the percent chosen ("5"); null when none, or an amount was given. Since 1.501.0-mut1322.' }),
    allocated: AmountSchema.openapi({ description: 'Applied to receivables, plus (MUT-643) what credit notes refunded from it' }),
    refunded: AmountSchema.openapi({ description: 'MUT-643: what credit notes gave back to the client from this payment (counted in allocated). Since 1.137.0-mut643.' }),
    unallocated: AmountSchema,
    /** MUT-61: from allocated vs amount. */
    allocationState: AllocationStateSchema,
    receivedOn: IsoDateSchema,
    method: PaymentMethodSchema,
    paymentAccountId: uuid.nullable().openapi({ description: 'MUT-1472: the bank account the money went into; null = none named. Since 1.337.0-mut1472.' }),
    paymentAccount: PaymentAccountSummarySchema.nullable().optional().openapi({ description: 'MUT-1472: that account (archived ones too). Sent by the /v1/payments routes; absent where a payment is embedded in another answer (resolve paymentAccountId from GET /v1/payment-accounts). Since 1.337.0-mut1472.' }),
    reference: z.string().nullable(),
    /** MUT-481: the legal receipt's number; null when none was given, and always on person-made payments. */
    receiptNumber: z.string().nullable(),
    /** MUT-660: marked "not for invoice" (due no document; outside Invoice income). */
    notForInvoice: z.boolean(),
    hasDocument: z.boolean().optional().openapi({ description: 'MUT-412: an issued receipt or invoice-receipt stands on this money (an apply then issues nothing new for it). Sent by the /v1/payments routes; absent where a payment is embedded in another answer. Since 1.237.0-mut412.' }),
    notes: z.string().nullable(),
    status: PaymentStatusSchema,
    reversedAt: z.string().datetime().nullable(),
    reversalReason: z.string().nullable(),
    /** MUT-443: why a correction reversed it; null for a plain reverse and while POSTED. */
    reversalReasonCode: CreditReasonCodeSchema.nullable().openapi({ description: 'MUT-443: why POST /v1/payments/{id}/correct reversed it (reversalReason then holds the note, or the code when there was none); null for a plain reverse and while POSTED.' }),
    replacesPaymentId: uuid.nullable(),
    replacedByPaymentId: uuid.nullable(),
    allocations: z.array(AllocationSchema),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    cheque: chequeOutput,
    backing: IncomeBackingSchema.optional(),
    ...moneyOutput,
  })
  .openapi('Payment');

export const PaymentPageSchema = z.object({ items: z.array(PaymentSchema), nextCursor: z.string().nullable() }).openapi('PaymentPage');

export const ListPaymentsQuerySchema = z.object({
  ...pageQuery,
  customerId: uuid.optional(),
  noClient: z.literal('true').optional().openapi({ param: { description: 'MAL-1935: only payments with no client yet.' } }),
  /** Payments with at least one allocation on the project, or captured against it and not allocated yet (MUT-61). */
  projectId: uuid.optional().openapi({ param: { description: 'Payments with an allocation on this project, or captured against it while they have no allocations at all (a captured matter is a hint until Malafat allocates).' } }),
  /** MUT-883. */
  receivableId: uuid.optional().openapi({ param: { description: 'Payments with a live allocation on this receivable (an Owed entry). Another profile’s id, or an unknown one, gives an empty page.' } }),
  status: PaymentStatusSchema.optional(),
  receivedBefore: IsoDateSchema.optional(),
  receivedAfter: IsoDateSchema.optional(),
  /** MUT-481: exact match on the trimmed value; a blank value is ignored. */
  receiptNumber: z.string().max(200).optional().openapi({ param: { description: 'MUT-481: payments carrying exactly this receipt number (trimmed). A reversed payment and its correction share one.' } }),
  /** MUT-61. */
  origin: PaymentOriginSchema.optional().openapi({ param: { description: '`capture`: money a person recorded (the phone, the portal); `integration`: recorded through this API key.' } }),
  /** MUT-61: POSTED payments only. `?origin=capture&allocationState=unallocated` is what the phone left for Malafat to allocate. */
  allocationState: AllocationStateSchema.optional().openapi({
    param: { description: 'Matches POSTED payments only (a REVERSED payment reads `unallocated` in the response but is never matched here). `?customerId=…&origin=capture&allocationState=unallocated` lists what a client\'s phone captures still need allocating; add `partial` for ones allocated in part.' },
  }),
});

/** MUT-2560: money about to be recorded, asked against what is recorded already. */
export const LookalikesQuerySchema = z.object({
  amount: AmountSchema.openapi({ param: { description: 'The whole amount, before any tax withheld.' } }),
  withheld: AmountSchema.optional().openapi({ param: { description: 'The part withheld at source.' } }),
  currency: CurrencySchema,
  receivedOn: IsoDateSchema,
  customerId: uuid.optional(),
  noClient: z.literal('true').optional().openapi({ param: { description: 'MAL-1935: only payments with no client, for a client MTB3A does not have yet.' } }),
  chequeNumber: z.string().trim().max(40).optional(),
  onStatement: z.enum(['true', 'false']).optional().openapi({ param: { description: '`true`: the money is a row of a bank statement, so a payment another row already names is not it.' } }),
});

export const LookalikePaymentSchema = z
  .object({
    id: uuid,
    number: z.string(),
    amount: AmountSchema,
    withheld: AmountSchema,
    unallocated: AmountSchema.openapi({ description: 'What it has not paid anything with yet.' }),
    currency: CurrencySchema,
    receivedOn: IsoDateSchema,
    method: PaymentMethodSchema,
    customer: z.object({ id: uuid, name: z.string() }).nullable(),
    project: z.object({ id: uuid, name: z.string() }).nullable(),
    recordedIn: z.enum(['MTB3A', 'MALAFAT']).openapi({ description: 'MALAFAT: through Malafat, by its key or by a person working there.' }),
    onStatement: z.boolean(),
    document: z.object({ number: z.number().int(), docType: z.string() }).nullable(),
    version: z.number().int(),
  })
  .openapi('LookalikePayment');

export const LookalikesResponseSchema = z.object({ items: z.array(LookalikePaymentSchema) }).openapi('LookalikePayments');

export const PaymentIdParamSchema = z.object({ paymentId: uuid });

/** MUT-481 (D5): set or clear a payment's receipt number after it was recorded. */
export const SetReceiptNumberRequestSchema = z
  .object({ receiptNumber: z.string().max(200).nullable().openapi({ description: 'Trimmed, 1–64 characters, no control characters (else 422 RECEIPT_NUMBER_INVALID); null clears it.' }) })
  .openapi('SetReceiptNumberRequest');

/** MUT-712: link an unsorted payment (saved with no client) to a client Malafat has linked. */
export const LinkPaymentClientRequestSchema = z
  .object({
    customerId: z.string().uuid(),
    projectId: z.string().uuid().optional().openapi({ description: "MAL-1935: the client's matter it is for, kept until it is applied. Left out keeps what the payment has." }),
  })
  .openapi('LinkPaymentClientRequest');

export const AllocatePaymentRequestSchema = z
  .object({ allocations: z.array(AllocationRequestSchema).min(1).max(200), previewToken: z.string().length(64) })
  .openapi('AllocatePaymentRequest');

export const ReversePaymentRequestSchema = z.object({ reason: z.string().min(1).max(500) }).openapi('ReversePaymentRequest');

// ---- MUT-443: correcting a recorded payment in one call ---------------------

const carriedText = (max: number, what: string) =>
  z.string().max(max).nullable().optional().openapi({ description: `${what} Left out, the corrected payment keeps the original's; null clears it; a value replaces it.` });

const WITHHOLDING_CORRECT_SINCE = 'Since 1.669.0-mut2763.';

const correctionBody = {
  amount: AmountSchema,
  receivedOn: IsoDateSchema.openapi({ description: `${BOUNDED_MONEY_DATE} The correction may keep the original's receivedOn, or a later one, below the floor (ADR-225).` }),
  method: PaymentMethodSchema,
  reference: carriedText(120, 'The bank or transfer reference.'),
  notes: carriedText(2000, 'Free notes.'),
  receiptNumber: carriedText(200, "MUT-481: the legal receipt's number; trimmed, 1–64 characters, no control characters (else 422 RECEIPT_NUMBER_INVALID)."),
  /** Explicit set; wins over strategy. `[]` leaves the whole amount unallocated. */
  allocations: z.array(AllocationRequestSchema).max(200).optional(),
  strategy: AllocationStrategySchema.optional(),
  withholding: WithholdingInputSchema.nullable().optional().openapi({ description: `MUT-2763: tax withheld at source, of the corrected amount. Left out, the corrected payment keeps what the original withheld (422 WITHHOLDING_INVALID when that no longer fits in the new amount); null removes it. ${WITHHOLDING_CORRECT_SINCE}` }),
  /** Why (CREDIT_REASON_CODES). Optional on the preview and outside its token; required on correct (422 REASON_REQUIRED). */
  reasonCode: CreditReasonCodeSchema.optional(),
  /** Required when reasonCode is OTHER (422 REASON_REQUIRED); stored as the original's reversalReason. */
  note: z.string().max(500).optional(),
};

/** R6: a correction always says where the money goes, so a date-only correction never silently unallocates. */
const allocationsOrStrategy = (b: { allocations?: unknown; strategy?: unknown }) => b.allocations !== undefined || b.strategy !== undefined;
const ALLOCATIONS_OR_STRATEGY = { message: 'Send allocations (an empty list leaves the amount unallocated) or a strategy', path: ['allocations'] };

export const CorrectPaymentPreviewRequestSchema = z.object(correctionBody).refine(allocationsOrStrategy, ALLOCATIONS_OR_STRATEGY).openapi('CorrectPaymentPreviewRequest');

export const CorrectPaymentRequestSchema = z
  .object({ ...correctionBody, previewToken: z.string().length(64) })
  .refine(allocationsOrStrategy, ALLOCATIONS_OR_STRATEGY)
  .openapi('CorrectPaymentRequest');

export const CorrectPaymentPreviewResponseSchema = AllocationPreviewResponseSchema.extend({
  /** What the original's reversal undoes. */
  reversal: z.object({
    paymentId: uuid,
    number: z.string(),
    amount: AmountSchema,
    receivedOn: IsoDateSchema,
    receiptNumber: z.string().nullable(),
    released: z.array(AllocationRequestSchema),
  }),
  /** The receipt number the corrected payment will carry (MUT-481 rule). */
  receiptNumber: z.string().nullable(),
}).openapi('CorrectPaymentPreviewResponse');

/** MUT-2763: what was withheld from a payment already recorded, set by a person. */
export const SetPaymentWithholdingRequestSchema = z
  .object({
    amount: AmountSchema.optional().openapi({ description: 'The whole payment, before tax withheld. Left out, it stays.' }),
    withholding: WithholdingInputSchema.nullable().openapi({ description: 'Of that whole amount; null when nothing was withheld.' }),
  })
  .strict()
  .openapi('SetPaymentWithholdingRequest');

export const CorrectPaymentResponseSchema = z.object({ reversed: PaymentSchema, payment: PaymentSchema }).openapi('CorrectPaymentResponse');

export const CreditRequestSchema = z
  .object({
    /** Positive magnitude in the receivable's currency (gross). */
    amount: AmountSchema,
    reason: z.string().min(1).max(500),
    /** MUT-480: optional here (a retainer month credited from the ledger carries one); stored on the credit. */
    reasonCode: CreditReasonCodeSchema.optional(),
    /** Defaults to today in the organization timezone. */
    effectiveDate: IsoDateSchema.optional(),
  })
  .openapi('CreditRequest');

export const CreditSchema = z
  .object({ id: uuid, receivableId: uuid, amount: AmountSchema, net: AmountSchema, vat: AmountSchema, reason: z.string(), reasonCode: CreditReasonCodeSchema.nullable(), effectiveDate: IsoDateSchema, createdAt: z.string().datetime() })
  .openapi('Credit');

export const CreditResponseSchema = z.object({ receivable: ReceivableSchema, credit: CreditSchema }).openapi('CreditResponse');
export const CreditsResponseSchema = z.object({ receivable: ReceivableSchema, credits: z.array(CreditSchema) }).openapi('CreditsResponse');

// ---- MUT-1662: won't be paid ----

export const WriteOffRequestSchema = z
  .object({
    date: IsoDateSchema.optional().openapi({ description: 'The day it is written off; defaults to today, never after it.' }),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .openapi('WriteOffRequest');

export const WriteOffResponseSchema = z
  .object({
    receivable: ReceivableSchema,
    taxInvoice: z.object({ number: z.number().int() }).nullable().openapi({ description: 'The tax invoice already issued for it, when there is one: the write-off is recorded only, no credit note.' }),
  })
  .openapi('WriteOffResponse');

export const UndoWriteOffResponseSchema = z.object({ receivable: ReceivableSchema, reopened: AmountSchema }).openapi('UndoWriteOffResponse');

export const WrittenOffQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
  cursor: z.string().max(512).optional(),
});

export const WrittenOffItemSchema = z
  .object({
    id: uuid,
    number: z.string(),
    customerId: uuid,
    amount: AmountSchema.openapi({ description: 'The written-off amount.' }),
    currency: CurrencySchema,
    date: IsoDateSchema.nullable().openapi({ description: 'The day it was written off.' }),
    reason: z.string().nullable(),
    taxInvoiceNumber: z.number().int().nullable().openapi({ description: 'The tax invoice issued for it, when there is one.' }),
    version: z.number().int(),
  })
  .openapi('WrittenOffItem');

export const WrittenOffBucketSchema = z
  .object({
    currencies: z.array(WithoutBucketCurrencySchema).openapi({ description: 'Per currency, most rows first; never summed across currencies. Identical on every page.' }),
    items: z.array(WrittenOffItemSchema).openapi({ description: 'Newest write-off first, then id. A page of them.' }),
    nextCursor: z.string().nullable(),
  })
  .openapi('WrittenOffBucket');

// ---- MUT-65: personal profile income capture (session-only) ----------------

export const IncomeKindSchema = z.enum(['received', 'owed']).openapi('IncomeKind');
/**
 * Received: unallocated / partial / allocated (how much of it is applied to receivables: Malafat's doing on a
 * Malafat-fed profile, a settle's on your own) or reversed. Owed: open / settled.
 * MUT-270 (D5) added partial, allocated and reversed: a fresh capture is still unallocated.
 */
export const IncomeStatusSchema = z.enum(['unallocated', 'partial', 'allocated', 'reversed', 'open', 'settled']).openapi('IncomeStatus');

const incomeText = z.string().trim().min(1).max(200);
const incomeNotes = z.string().max(2000);

/**
 * MUT-1957 (ADR-558): what every money-in answer says happens next. Decided on the server (issuing/next-step.ts); clients render it.
 * NONE: no invoicing, or nothing is due. ISSUED: `document`. OFFER: `offers` (Later is the other choice, not a call). WAITS:
 * `place` and `why` (`reason` is the raw refusal code MUT-1952 maps). NEEDS_CUSTOMER: money received asks for the customer
 * first; `canSkip` says whether a private sale may skip it. Since 1.433.0-mut1957.
 */
// MUT-1975: QUOTE for the type's completeness; a next step never issues one.
const NextStepDocTypeSchema = z.enum(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE']);
export const NextStepSchema = z
  .object({
    state: z.enum(['NONE', 'NEEDS_CUSTOMER', 'ISSUED', 'OFFER', 'WAITS']),
    document: z.object({ id: uuid, docType: NextStepDocTypeSchema, number: z.number().int(), documentDate: IsoDateSchema }).nullable().openapi({ description: 'ISSUED: the document issued in this step.' }),
    offers: z
      .array(z.object({ docType: NextStepDocTypeSchema, appliesToDocumentId: uuid.nullable(), skipCustomer: z.boolean() }))
      .openapi({ description: 'OFFER: the document to issue; empty otherwise. skipCustomer: the offer is for a sale with no customer (send skipCustomer on the issue request).' }),
    place: z.enum(['TO_ISSUE', 'WITHOUT_DOCUMENT']).nullable().openapi({ description: 'WAITS: where the money waits.' }),
    why: z.enum(['LATER', 'HELD', 'FAILED', 'SETUP_INCOMPLETE', 'OFFER_OFF', 'TAX_INVOICE_FIRST', 'NO_DOCUMENT', 'NOT_FOR_INVOICE', 'NOT_ISSUABLE', 'NO_CUSTOMER', 'PRIVATE_SALE']).nullable().openapi({ description: 'MUT-1956 (S3b, since 1.500.0-mut1956): PRIVATE_SALE = a Skip (private sale) not issued yet waits in To issue; NO_CUSTOMER is no longer answered (older clients still parse it).' }),
    reason: z.string().nullable().openapi({ description: 'WAITS with HELD, FAILED or NOT_ISSUABLE: the refusal code (ALLOCATION_HELD, ISSUING_SETUP_INCOMPLETE, a DueReason, ...).' }),
    canSkip: z.boolean().nullable().openapi({ description: 'NEEDS_CUSTOMER: whether Skip (a private sale) is allowed for the document that would be issued.' }),
  })
  .openapi('NextStep');
/** MUT-1957: the client's "Offer to issue after saving"; off keeps the place and drops the offer. Absent is on. */
const offerAfterSavingInput = z.boolean().optional().openapi({ description: 'MUT-1957: the "Offer to issue after saving" setting. false answers `next` with WAITS (OFFER_OFF) instead of OFFER. Absent is true.' });

/** MUT-821: money already in has no due date; refused rather than dropped. */
const noDueDateOnReceived = (body: { kind: string; dueDate?: string | undefined }, ctx: z.RefinementCtx) => {
  if (body.kind === 'received' && body.dueDate !== undefined) ctx.addIssue({ code: 'custom', path: ['dueDate'], message: 'Only `owed` has a due date' });
};

export const CreateIncomeRequestSchema = z
  .object({
    kind: IncomeKindSchema,
    amount: AmountSchema,
    currency: CurrencySchema,
    occurredOn: IncomeMoneyDateSchema,
    /** Required for `owed`; optional for `received` ("money can stand alone"). */
    customerId: uuid.optional(),
    /** With no customerId, it is taken from the project. */
    projectId: uuid.optional(),
    /** `owed` only — "what you did". */
    title: incomeText.optional(),
    /** `received` only. */
    notes: incomeNotes.optional(),
    /** `owed` only; defaults to EOM_15 of occurredOn. */
    dueDate: IsoDateSchema.optional().openapi({ description: '`owed` only; defaults to the 15th of the month after `occurredOn`\'s. On `received` it is 422 VALIDATION_FAILED. Since 1.565.0-mut821.' }),
    /** `received` only; defaults CASH. */
    method: PaymentMethodSchema.optional(),
    paymentAccountId: paymentAccountIdInput.openapi({ description: 'MUT-1472: `received` only: the bank account the money went into (BANK and CARD methods; card income settles into a bank account). Absent takes the BANK default for those methods; null names none. Since 1.337.0-mut1472.' }),
    captureSource: CaptureSourceSchema.optional(),
    /** MUT-339 (S4): when the phone saved it; the server keeps it as when it was logged, clamped to the last 48 hours. */
    capturedAt: z.string().datetime({ offset: true }).optional().openapi({ description: 'When the phone saved it (ISO 8601). Kept as when it was logged, clamped to [now − 48 h, now]; absent means now.' }),
    cheque: chequeInput,
    pricesIncludeVat: z.boolean().optional().openapi({ description: 'MUT-2028: `owed` only. true: the amount includes VAT (gross = amount, net and VAT split out at the profile\'s rate on occurredOn); false: Before VAT (net = amount, gross = net + VAT). Applies only on a business profile that charges VAT (GET /v1/me `income.owedVatDefault` not null); elsewhere, or when absent, the Owed is stored as before (no VAT, net = gross = amount). On `received` it is 422 VAT_MODE_ON_RECEIVED. Since 1.443.0-mut2028.' }),
    skipCustomer: z.boolean().optional().openapi({ description: 'MUT-1957 (ADR-558): `received` with no customer only: the person pressed Skip (a private sale). Without it a Received with no customer answers `next` NEEDS_CUSTOMER and no document is offered. With a customerId it is 422 SKIP_WITH_CUSTOMER. Since 1.433.0-mut1957.' }),
    offerAfterSaving: offerAfterSavingInput,
    moneyKind: moneyKindField,
    payer: payerText.optional().openapi({ description: 'MUT-2622: `received` on your own You: who it came from.' }),
  })
  .strict()
  .superRefine(noDueDateOnReceived)
  .openapi('CreateIncomeRequest');

export const IncomeResponseSchema = z
  .object({
    id: uuid,
    kind: IncomeKindSchema,
    amount: AmountSchema,
    currency: CurrencySchema,
    occurredOn: IsoDateSchema,
    customerId: uuid.nullable(),
    projectId: uuid.nullable(),
    title: z.string().nullable(),
    notes: z.string().nullable(),
    /** `owed` only; null for `received`. */
    dueDate: IsoDateSchema.nullable(),
    status: IncomeStatusSchema,
    /** MUT-223: send it back in If-Match to PATCH /v1/income/{id}. */
    version: z.number().int().positive(),
    /** MUT-453: `received` only, once reversed (by a person or Malafat); null otherwise. Optional: an Idempotency-Key replay stored before 1.77.0 has none. */
    reversalReason: z.string().nullable().optional(),
    /** MUT-443: `received` only, when a Malafat correction reversed it; null otherwise. Optional: a replay stored before 1.88.0 has none. */
    reversalReasonCode: CreditReasonCodeSchema.nullable().optional(),
    /** MUT-453: `owed` only, what was credited off it ("0.00" when nothing); null for `received`. Optional: an Idempotency-Key replay stored before 1.77.0 has none. */
    credited: AmountSchema.nullable().optional(),
    paymentAccountId: uuid.nullable().optional().openapi({ description: 'MUT-1472: `received` only, the bank account the money went into; null for `owed` or none named. Optional: a replay stored before 1.337.0 has none. Since 1.337.0-mut1472.' }),
    cheque: chequeOutput,
    ...moneyOutput,
    vat: z
      .object({ pricesIncludeVat: z.boolean(), rateBasisPoints: z.number().int(), net: AmountSchema, vat: AmountSchema, gross: AmountSchema })
      .optional()
      .openapi({ description: 'MUT-2028: `owed` only, when it was recorded VAT included or Plus VAT on a profile that charges VAT: how it was typed and its split (`amount` is the gross). Absent otherwise. Since 1.443.0-mut2028.' }),
  })
  .openapi('IncomeResponse');

/**
 * MUT-340: what POST /v1/income answers. A Received capture adds `receivedCount`, the profile's POSTED payments
 * right after it, so the phone can mark a milestone (1st, 10th, 50th…). Absent on Owed. A replay with the same
 * Idempotency-Key answers the stored body, so the count stays the one the capture made. Only this route sends it.
 */
export const IncomeCaptureResponseSchema = IncomeResponseSchema.extend({
  receivedCount: z.number().int().positive().optional(),
  next: NextStepSchema.optional().openapi({ description: 'MUT-1957: `received` only: what happens next (always present on a Received since 1.433.0-mut1957; a replay recomputes it).' }),
}).openapi('IncomeCaptureResponse');

export const IncomeIdParamSchema = z.object({ incomeId: uuid });

/** MUT-223: date only (amount, client, matter and note edits are out of scope). */
export const UpdateIncomeRequestSchema = z
  .object({
    occurredOn: IncomeMoneyDateSchema.optional(),
    paymentAccountId: uuid.nullable().optional().openapi({ description: 'MUT-1472: `received` only: the bank account it went into (null names none); must fit the payment\'s method (422 ACCOUNT_KIND_MISMATCH). Since 1.337.0-mut1472.' }),
    moneyKind: MoneyKindSchema.nullable().optional().openapi({ description: 'MUT-2622: `received` on your own You: what the money is; null leaves it out.' }),
    payer: payerText.nullable().optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send occurredOn or paymentAccountId' })
  .openapi('UpdateIncomeRequest', { description: 'MUT-223: the date; MUT-1472: the bank account (occurredOn optional since 1.337.0-mut1472).' });

/** MUT-223: date only; allocations are never touched. */
export const UpdatePaymentRequestSchema = z
  .object({
    receivedOn: PastMoneyDateSchema.optional(),
    paymentAccountId: uuid.nullable().optional().openapi({ description: 'MUT-1472: the bank account it went into (null names none); must fit the method (422 ACCOUNT_KIND_MISMATCH). Since 1.337.0-mut1472.' }),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send receivedOn or paymentAccountId' })
  .openapi('UpdatePaymentRequest', { description: 'MUT-223: the date; MUT-1472: the bank account (receivedOn optional since 1.337.0-mut1472).' });

export const SettleReceivableRequestSchema = z
  .object({
    /** Defaults to the full outstanding amount. */
    amount: AmountSchema.optional(),
    /** Defaults to today; rejected if later than today or more than ten years before it (MUT-227). */
    paidAt: PastMoneyDateSchema.optional(),
    method: PaymentMethodSchema.optional(),
    captureSource: CaptureSourceSchema.optional(),
    paymentAccountId: paymentAccountIdInput.openapi({ description: 'MUT-1476: the bank account the money went into (BANK and CARD methods; card income settles into a bank account). Absent takes the BANK default for those methods; null names none. 422 ACCOUNT_KIND_MISMATCH, ACCOUNT_ARCHIVED, PAYMENT_ACCOUNT_NOT_FOUND. Since 1.338.0-mut1476.' }),
    cheque: chequeInput,
    offerAfterSaving: offerAfterSavingInput,
    withholding: withholdingInput,
  })
  .strict()
  .openapi('SettleReceivableRequest');

export const SettleReceivableResponseSchema = z.object({ receivable: ReceivableSchema, payment: PaymentSchema, next: NextStepSchema.optional().openapi({ description: 'MUT-1957: what happens next; always present since 1.433.0-mut1957 (this route never issues: OFFER or WAITS).' }) }).openapi('SettleReceivableResponse');

/** MUT-661 (ADR-280): a payment against an Owed, and (on by default) the document that goes with it in the same step. */
export const SettleAndIssueRequestSchema = SettleReceivableRequestSchema.omit({ paymentAccountId: true }).extend({
  issue: z.boolean().optional().openapi({ description: 'Issue the payment’s document in the same step (default true). false records the payment only; the document waits in To issue.' }),
})
  .strict()
  .openapi('SettleAndIssueRequest');

/** MUT-85 (ADR-372): one payment that pays several Owed entries of one client, one allocation each. */
export const SettleBatchRequestSchema = z
  .object({
    customerId: uuid,
    currency: CurrencySchema,
    allocations: z
      .array(AllocationRequestSchema)
      .min(1)
      .max(200)
      .openapi({ description: 'The entries this payment pays and how much of each; the payment’s amount is their sum. Each one an Owed a person recorded (origin ADJUSTMENT) of this client, in this currency, no more than it still owes; no entry twice.' }),
    /** Defaults to today; rejected if later than today or more than ten years before it (MUT-227). */
    paidAt: PastMoneyDateSchema.optional(),
    method: PaymentMethodSchema.optional(),
    captureSource: CaptureSourceSchema.optional(),
    paymentAccountId: paymentAccountIdInput.openapi({ description: 'MUT-1476: the bank account the money went into (BANK and CARD methods; card income settles into a bank account). Absent takes the BANK default for those methods; null names none. 422 ACCOUNT_KIND_MISMATCH, ACCOUNT_ARCHIVED, PAYMENT_ACCOUNT_NOT_FOUND. Since 1.338.0-mut1476.' }),
    issue: z.boolean().optional().openapi({ description: 'Issue each entry’s document in the same step (default true, where invoicing is on for the profile). false records the payment only; the documents wait in To issue.' }),
    cheque: chequeInput,
    notes: incomeNotes.optional().openapi({ description: 'MUT-2786: what the person wrote on the payment. Since 1.667.0-mut2560.' }),
    offerAfterSaving: offerAfterSavingInput,
  })
  .strict()
  .openapi('SettleBatchRequest');
export const OperationKeyParamSchema = z.object({ idempotencyKey: z.string().min(8).max(128) });
export const OperationSchema = z
  .object({
    key: z.string(),
    operation: z.string(),
    status: z.enum(['PENDING', 'COMPLETED']),
    responseStatus: z.number().int().nullable(),
    /** The stored response body, exactly as the original request received it. */
    response: z.unknown().nullable(),
    createdAt: z.string().datetime(),
    completedAt: z.string().datetime().nullable(),
  })
  .openapi('Operation');

// ---- Milestone 6: summaries, audit listing, attachments --------------------------

export const CustomerSummaryStatusSchema = z.enum(['SETTLED', 'OVERDUE', 'OUTSTANDING', 'UP_TO_DATE']).openapi('CustomerSummaryStatus');
export const ProjectSummaryStatusSchema = z.enum(['NONE', 'PENDING', 'OUTSTANDING', 'PARTIALLY_PAID', 'OVERDUE', 'PAID_IN_FULL', 'UP_TO_DATE', 'CANCELLED', 'SETTLED']).openapi('ProjectSummaryStatus');

const bucketFields = { outstanding: AmountSchema, overdue: AmountSchema, dueToday: AmountSchema, notYetDue: AmountSchema };

/** MUT-482: since when a customer has been late, beside its buckets. Both null exactly when `overdue` is 0. */
const overdueSinceFields = {
  /** The earliest due date among the receivables counted in `overdue`. */
  oldestOverdueDueDate: IsoDateSchema.nullable(),
  /** Whole days from oldestOverdueDueDate to the summary's asOf (at least 1). */
  daysOverdue: z.number().int().positive().nullable(),
};

/** M8 (D17): a customer's open (PROPOSED) fee proposal as the overview lists it, in the block's currency. MUT-107: `amount` is the upfront for a contingency proposal; `contingency` echoes its terms. MUT-479: `amount` is the monthly amount for a RECURRING (retainer) proposal. */
export const CustomerSummaryProposalSchema = z
  .object({ proposalId: uuid, projectId: uuid, amount: AmountSchema, proposedOn: IsoDateSchema, contingency: ContingencyTermsSchema.nullable(), agreementType: AgreementTypeSchema })
  .openapi('CustomerSummaryProposal');

export const CustomerSummaryRowSchema = z
  .object({ customerId: uuid, ...bucketFields, ...overdueSinceFields, unallocated: AmountSchema, lastPaymentOn: IsoDateSchema.nullable(), status: CustomerSummaryStatusSchema, proposals: z.array(CustomerSummaryProposalSchema) })
  .openapi('CustomerSummaryRow');

export const CurrencySummarySchema = z
  .object({
    currency: CurrencySchema,
    ...bucketFields,
    unallocated: AmountSchema,
    /** M8: the sum of the block's open (PROPOSED) fee proposals, in the pricing basis. MUT-479 (D3): one-off amounts only (fixed totals and contingency upfronts); a retainer proposal's monthly amount is left out, though its row lists it and `counts.openProposals` counts it. */
    proposed: AmountSchema,
    counts: z.object({ customers: z.number().int(), overdueCustomers: z.number().int(), unallocatedPayments: z.number().int(), openProposals: z.number().int() }),
    customers: z.array(CustomerSummaryRowSchema),
  })
  .openapi('CurrencySummary');

export const OrganizationSummarySchema = z.object({ asOf: IsoDateSchema, currencies: z.array(CurrencySummarySchema) }).openapi('OrganizationSummary');

// ---- MUT-479: a fee proposal's draft agreement ---------------------------------

/** The project is the proposal's, the agreement date is the day it is composed for (proposedOn, then approvedOn) and the currency is the project's, so none is in a draft. */
const DRAFT_OMITS = { projectId: true, agreementDate: true, currency: true } as const;

export const FixedAgreementDraftSchema = AgreementPreviewRequestSchema.omit({ ...DRAFT_OMITS, contingency: true })
  .extend({ kind: z.literal('FIXED') })
  .strict()
  .openapi('FixedAgreementDraft');
export const ContingencyAgreementDraftSchema = AgreementPreviewRequestSchema.omit(DRAFT_OMITS)
  .extend({ kind: z.literal('CONTINGENCY'), contingency: ContingencyTermsSchema })
  .strict()
  .openapi('ContingencyAgreementDraft');
export const RetainerAgreementDraftSchema = RetainerPreviewRequestSchema.omit(DRAFT_OMITS)
  .extend({ kind: z.literal('RETAINER') })
  .strict()
  .openapi('RetainerAgreementDraft');

/** MUT-479 (D1): the agreement a proposal would make — the body of POST /v1/agreements (FIXED, CONTINGENCY) or POST /v1/retainers (RETAINER), less the project, the date and the currency. The type comes from `kind` alone: fields of another kind are refused. */
export const AgreementDraftSchema = z
  .discriminatedUnion('kind', [FixedAgreementDraftSchema, ContingencyAgreementDraftSchema, RetainerAgreementDraftSchema])
  .openapi('AgreementDraft');

/** MUT-479 (R3): the draft as it was proposed, stamped with its schemaVersion (1). Tolerant on read: a later schemaVersion may carry fields this one lacks. */
export const StoredAgreementDraftSchema = z
  .looseObject({ schemaVersion: z.number().int(), kind: z.enum(['FIXED', 'CONTINGENCY', 'RETAINER']) })
  .openapi('StoredAgreementDraft', { description: 'An AgreementDraft as proposed, plus schemaVersion. Pre-fill for the approval; it is never re-composed after the proposal is made.' });

// ---- Milestone 7: fee proposals ---------------------------------------------

export const FEE_PROPOSAL_STATUSES = ['PROPOSED', 'APPROVED', 'WITHDRAWN'] as const;
export const FeeProposalStatusSchema = z.enum(FEE_PROPOSAL_STATUSES).openapi('FeeProposalStatus');

const proposalNote = z.string().max(2000);

export const FeeProposalSchema = z
  .object({
    id: uuid,
    projectId: uuid,
    customerId: uuid,
    currency: CurrencySchema,
    status: FeeProposalStatusSchema,
    pricingBasis: PricingBasisSchema,
    /** The amount proposed to the client, in the pricing basis. */
    proposedAmount: AmountSchema,
    proposedOn: IsoDateSchema,
    note: z.string().nullable(),
    /** The approval date; the agreement is dated the same. */
    clientApprovedOn: IsoDateSchema.nullable(),
    clientApprovalNote: z.string().nullable(),
    /** Null while PROPOSED or WITHDRAWN; the final amount once APPROVED. */
    agreedAmount: AmountSchema.nullable(),
    withdrawnAt: z.string().datetime().nullable(),
    withdrawnReason: z.string().nullable(),
    /** The agreement the approval created (APPROVED). */
    agreementId: uuid.nullable(),
    /** MUT-107: the proposed terms when this is a contingency proposal; null for FIXED. */
    contingency: ContingencyTermsSchema.nullable(),
    /** MUT-479 (D2): the agreement an approval makes; RECURRING for a retainer proposal, whose proposedAmount is the monthly amount. */
    agreementType: AgreementTypeSchema,
    /** MUT-479 (D2): the draft agreement proposed; null for a proposal made with amount and pricingBasis. */
    draft: StoredAgreementDraftSchema.nullable(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('FeeProposal');

/** The proposal block on a project summary: the open one, else the latest approved one. */
export const FeeProposalSummarySchema = z
  .object({ id: uuid, status: FeeProposalStatusSchema, pricingBasis: PricingBasisSchema, proposedAmount: AmountSchema, agreedAmount: AmountSchema.nullable(), proposedOn: IsoDateSchema, agreementId: uuid.nullable(), contingency: ContingencyTermsSchema.nullable(), agreementType: AgreementTypeSchema })
  .openapi('FeeProposalSummary');

export const CreateFeeProposalRequestSchema = z
  .object({
    projectId: uuid,
    /** In the pricing basis, project currency. With `contingency`: the proposed upfront, which may be 0. Required with pricingBasis unless `draft` is given (422 AMOUNT_REQUIRED). */
    amount: AmountSchema.optional(),
    pricingBasis: PricingBasisSchema.optional(),
    /** Defaults to today in the organization timezone. */
    proposedOn: IsoDateSchema.optional(),
    note: proposalNote.optional(),
    /** MUT-107: present = a contingency proposal (amount is the upfront); absent = FIXED. */
    contingency: ContingencyTermsSchema.optional(),
    /** MUT-479 (D2): the full agreement proposed, instead of amount, pricingBasis and contingency (both forms: 422 DRAFT_CONFLICT). Composed on proposedOn, so one that could never be approved is refused now. */
    draft: AgreementDraftSchema.optional(),
  })
  .openapi('CreateFeeProposalRequest');

/** M8 (D5, D15 B): how the approved fee is to be paid. ONCE → one installment posted at once, due on `dueOn`; INSTALLMENTS → equal monthly shares (remainder on the first), the first posted at once and due on `firstDueOn`, the rest posted on their dates. */
export const ApproveScheduleSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('ONCE'), dueOn: IsoDateSchema }),
    z.object({ kind: z.literal('INSTALLMENTS'), count: z.number().int().min(2).max(MAX_INSTALLMENTS), firstDueOn: IsoDateSchema }),
  ])
  .openapi('ApproveSchedule');

export const ApproveFeeProposalRequestSchema = z
  .object({
    /** The final amount, in the pricing basis and project currency; prefilled with the proposed one by clients. The agreed upfront for a contingency proposal, which may be 0. Required unless `agreement` is given (422 AMOUNT_REQUIRED). */
    amount: AmountSchema.optional(),
    /** Defaults to today in the organization timezone; the agreement is dated the same, so the VAT rate in force on it applies (D18). */
    approvedOn: IsoDateSchema.optional(),
    /** MUT-107 (D10): required only when the agreed amount is greater than 0; omitting it otherwise is 422 SCHEDULE_REQUIRED. */
    schedule: ApproveScheduleSchema.optional(),
    note: proposalNote.optional(),
    /** MUT-107: overrides the proposed contingency terms for the created agreement; only valid when the proposal itself is a contingency one (422 NOT_CONTINGENCY otherwise). */
    contingency: ContingencyTermsSchema.optional(),
    /** MUT-479 (D4, D5): the agreement made, in full, instead of amount, schedule and contingency (422 DRAFT_CONFLICT when mixed). Prefilled from the proposal's draft and editable, keeping its kind and pricingBasis (422 AGREEMENT_TYPE_MISMATCH, PRICING_BASIS_MISMATCH). */
    agreement: AgreementDraftSchema.optional(),
    /** MUT-479: from POST /v1/fee-proposals/{id}/approve/preview with the same approvedOn and agreement; required with `agreement` (422 PREVIEW_TOKEN_REQUIRED). */
    previewToken: z.string().length(64).optional(),
  })
  .openapi('ApproveFeeProposalRequest');

/** MUT-479 (D4): what approving with this agreement on this date would make. */
export const ApproveFeeProposalPreviewRequestSchema = z
  .object({
    /** Defaults to today in the organization timezone; the agreement is dated the same. */
    approvedOn: IsoDateSchema.optional(),
    agreement: AgreementDraftSchema,
  })
  .openapi('ApproveFeeProposalPreviewRequest');

/** MUT-479 (D4): the agreement preview (as POST /v1/agreements/preview) or the retainer preview (as POST /v1/retainers/preview), by kind; its previewToken is the approval's. */
export const ApproveFeeProposalPreviewResponseSchema = z
  .union([
    AgreementPreviewResponseSchema.extend({ kind: z.enum(['FIXED', 'CONTINGENCY']) }).openapi('ApproveFeeProposalAgreementPreview'),
    RetainerPreviewResponseSchema.extend({ kind: z.literal('RETAINER') }).openapi('ApproveFeeProposalRetainerPreview'),
  ])
  .openapi('ApproveFeeProposalPreviewResponse');
export const WithdrawFeeProposalRequestSchema = z.object({ reason: proposalNote.optional() }).openapi('WithdrawFeeProposalRequest');

export const ListFeeProposalsQuerySchema = z.object({
  ...pageQuery,
  projectId: uuid.optional(),
  customerId: uuid.optional(),
  status: FeeProposalStatusSchema.optional(),
  open: z.enum(['true', 'false']).optional().openapi({ description: '`true` narrows to PROPOSED; `false` to APPROVED | WITHDRAWN.' }),
});
export const FeeProposalPageSchema = z.object({ items: z.array(FeeProposalSchema), nextCursor: z.string().nullable() }).openapi('FeeProposalPage');
/** M8: approving returns the proposal and the agreement it created, with its installments (the first already posted). MUT-479 (R2): a retainer has no installments; `charges` holds its charges to date (empty for FIXED and CONTINGENCY). */
export const ApproveFeeProposalResponseSchema = z.object({ proposal: FeeProposalSchema, agreement: AgreementDetailSchema, charges: z.array(RetainerChargeSchema) }).openapi('ApproveFeeProposalResponse');
export const FeeProposalIdParamSchema = z.object({ proposalId: uuid });

export const ProjectSummarySchema = z
  .object({
    projectId: uuid,
    currency: CurrencySchema,
    kind: z.enum(['FIXED', 'RETAINER', 'NONE']),
    /** Fixed: the active agreement's gross total. */
    agreed: AmountSchema.nullable(),
    /** Retainer: the monthly gross of the terms in force. */
    monthly: AmountSchema.nullable(),
    posted: AmountSchema,
    paid: AmountSchema,
    credited: AmountSchema,
    ...bucketFields,
    pending: z.object({ count: z.number().int(), amount: AmountSchema }),
    status: ProjectSummaryStatusSchema,
    /** M7: the open fee proposal, else the latest approved one, else null. */
    proposal: FeeProposalSummarySchema.nullable(),
    /** MUT-100: the project's ACTIVE contingency agreement (the latest, if several), else null. It counts in `agreed`; `kind` stays FIXED. */
    contingency: z
      .object({ agreementId: uuid, commissionRateBasisPoints: z.number().int(), upfrontTreatment: UpfrontTreatmentSchema, outcome: z.enum(['AWAITING', ...CONTINGENCY_OUTCOMES]), awarded: AmountSchema.nullable() })
      .nullable()
      .openapi('ProjectContingency'),
  })
  .openapi('ProjectSummary');

export const CustomerCurrencySummarySchema = z
  .object({ currency: CurrencySchema, ...bucketFields, ...overdueSinceFields, unallocated: AmountSchema, status: CustomerSummaryStatusSchema, projects: z.array(ProjectSummarySchema) })
  .openapi('CustomerCurrencySummary');

export const CustomerSummarySchema = z
  .object({ customerId: uuid, asOf: IsoDateSchema, lastPaymentOn: IsoDateSchema.nullable(), currencies: z.array(CustomerCurrencySummarySchema) })
  .openapi('CustomerSummary');

/** MUT-1456 (ADR-475): one currency of a project's figures (projects/figures.ts). */
export const ProjectCurrencyFiguresSchema = z
  .object({
    currency: CurrencySchema,
    income: AmountSchema.nullable().openapi({ description: 'Billed Owed net of credits, plus the part of its Received no Owed holds; null where the currency has neither (show Expenses only).' }),
    expenses: AmountSchema.openapi({ description: 'Approved expenses.' }),
    left: AmountSchema.nullable().openapi({ description: 'income − expenses; null with income.' }),
    owed: AmountSchema.openapi({ description: 'Owed still outstanding.' }),
  })
  .openapi('ProjectCurrencyFigures');

export const ProjectSummaryResponseSchema = ProjectSummarySchema.extend({
  asOf: IsoDateSchema,
  byCurrency: z.array(ProjectCurrencyFiguresSchema).optional().openapi({
    description: 'MUT-1456 (ADR-475): one block per currency the project\'s entries use, sorted by currency, never summed. Only for a person (it counts expenses, which an API key never reads) and only while PROJECTS_V2 is on; absent otherwise. The other figures here stay as they were for Malafat and phone builds before projects, in one currency. Additive since 1.329.0-mut1456.',
  }),
}).openapi('ProjectSummaryResponse');

export const SummaryCurrencyQuerySchema = z.object({ currency: CurrencySchema.optional() });

export const ListAuditQuerySchema = z.object({
  ...pageQuery,
  entityType: z.string().min(1).max(64).optional(),
  entityId: z.string().min(1).max(128).optional(),
  action: z.string().min(1).max(64).optional(),
});
export const AuditPageSchema = z.object({ items: z.array(AuditEventSchema), nextCursor: z.string().nullable() }).openapi('AuditPage');

export const AttachmentKindSchema = z.enum(['INVOICE', 'RECEIPT', 'OTHER']).openapi('AttachmentKind');
export const AttachmentStatusSchema = z.enum(['PENDING_UPLOAD', 'READY']).openapi('AttachmentStatus');
export const AttachmentMimeTypeSchema = z.enum(['application/pdf', 'image/jpeg', 'image/png']).openapi('AttachmentMimeType');

/** MUT-56: the malware scan, apart from `status`. A file is downloadable only when status is READY and scanStatus is CLEAN; INFECTED is the ticket's QUARANTINED. */
export const ScanStatusSchema = z.enum(['PENDING', 'CLEAN', 'INFECTED', 'FAILED']).openapi('ScanStatus', {
  description: 'MUT-56: PENDING = waiting to be checked (up to about 2 minutes after upload); CLEAN = checked, downloadable; INFECTED = blocked, the file is held in quarantine; FAILED = could not be checked, blocked until an operator rescans. Additive since 1.242.0-mut56; a client that does not know the field treats a file as not downloadable until it reads CLEAN. Absent only in the signed-out portal, which scans nothing.',
});

export const AttachmentSchema = z
  .object({
    id: uuid,
    kind: AttachmentKindSchema,
    filename: z.string(),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int(),
    status: AttachmentStatusSchema,
    customerId: uuid.nullable(),
    projectId: uuid.nullable(),
    paymentId: uuid.nullable(),
    invoiceNumber: z.string().nullable(),
    invoiceDate: IsoDateSchema.nullable(),
    uploadedByKeyId: z.string().nullable(),
    createdAt: z.string().datetime(),
    completedAt: z.string().datetime().nullable(),
    scanStatus: ScanStatusSchema.optional(),
  })
  .openapi('Attachment');

export const CreateUploadRequestSchema = z
  .object({
    kind: AttachmentKindSchema,
    filename: z.string().min(1).max(200),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024),
    customerId: uuid.optional(),
    projectId: uuid.optional(),
    paymentId: uuid.optional(),
    invoiceNumber: z.string().max(80).optional(),
    invoiceDate: IsoDateSchema.optional(),
  })
  .openapi('CreateUploadRequest');

export const CreateUploadResponseSchema = z
  .object({
    attachment: AttachmentSchema,
    upload: z.object({ url: z.string().url(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()), expiresAt: z.string().datetime() }),
  })
  .openapi('CreateUploadResponse');

export const AttachmentDownloadSchema = z.object({ url: z.string().url(), expiresAt: z.string().datetime(), filename: z.string(), mimeType: AttachmentMimeTypeSchema }).openapi('AttachmentDownload');

export const ListAttachmentsQuerySchema = z.object({
  ...pageQuery,
  customerId: uuid.optional(),
  projectId: uuid.optional(),
  paymentId: uuid.optional(),
  kind: AttachmentKindSchema.optional(),
});
export const AttachmentPageSchema = z.object({ items: z.array(AttachmentSchema), nextCursor: z.string().nullable() }).openapi('AttachmentPage');
export const AttachmentIdParamSchema = z.object({ attachmentId: uuid.openapi({ param: { name: 'attachmentId', in: 'path' } }) });

// ---- MUT-42: expenses on hosted profiles (session-only) ----------------------

const expenseText = z.string().trim().min(1).max(200);
const expenseNotes = z.string().max(4000);
const categoryName = z.string().trim().min(1).max(60);
const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, '#rrggbb');

/**
 * MUT-254: what else is known about the vendor typed in `vendor` (a receipt reader's values, MUT-257). Used only to
 * match the vendor (the registration number first) and to fill what it lacks; never stored on the expense.
 */
export const VendorDetailsSchema = z
  .object({
    registrationNo: z.string().trim().min(1).max(40).optional(),
    phone: z.string().trim().min(1).max(40).optional(),
    email: z.string().trim().email().max(200).optional(),
  })
  .strict()
  .openapi('VendorDetails');
export type VendorDetails = z.infer<typeof VendorDetailsSchema>;

/** MUT-302 (ADR-231): the treatment and rate a write sends; the server splits net and VAT out of the amount. */
export const ExpenseVatInputSchema = z
  .object({
    treatment: VatTreatmentSchema,
    rateBasisPoints: z.number().int().min(0).max(10000).openapi({ description: 'The rate in basis points (1700 = 17 %). STANDARD_RATED needs 1..10000 (422 VAT_RATE_INVALID); the other treatments store 0.' }),
  })
  .strict()
  .openapi('ExpenseVatInput');

/** MUT-302 (ADR-231): an expense's VAT, split out of the amount (gross = amount); null = no VAT recorded. */
export const ExpenseVatSchema = z
  .object({
    treatment: VatTreatmentSchema,
    rateBasisPoints: z.number().int(),
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
  })
  .openapi('ExpenseVat');

/** MUT-1059: the time of day a receipt printed, 24h `HH:MM` (00:00–23:59). */
export const OccurredTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:MM, 24-hour').openapi({ example: '14:32' });

/** MUT-307 (firm-books §5). */
export const ExpenseApprovalSchema = z.enum(['APPROVED', 'PENDING', 'REJECTED', 'TO_REVIEW']).openapi('ExpenseApproval');

/** MUT-2029: one supplier document filed to an expense or a bill (a READY receipt and its kind; null = not read). */
const SupplierDocumentSchema = z.object({
  receiptId: uuid,
  kind: z.enum(['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'DELIVERY_NOTE', 'ORDER', 'OTHER']).nullable(),
});

/** MUT-2029 (epic MUT-2025): an expense's backing on a business profile, derived on read; absent on a personal profile. */
export const ExpenseBackingSchema = z
  .object({
    state: z.literal('PAID').openapi({ description: 'An expense is money already spent.' }),
    documents: z.array(SupplierDocumentSchema).openapi({ description: 'Every READY receipt filed to it, oldest first.' }),
    proof: z.boolean().openapi({ description: "Needs receipt's rule: a document proves the payment unless it is a bill (חשבונית עסקה), a credit note or a tax invoice on its own." }),
    vatDeductible: z.boolean().openapi({ description: 'Its VAT may be deducted: a tax invoice or tax invoice/receipt is filed to it. Which VAT is claimed stays the accountant\'s call.' }),
    awaiting: z.enum(EXPENSE_AWAITING).nullable().openapi({ description: 'With no proof: NEEDS_RECEIPT (on Needs receipt), WITHOUT_RECEIPT (marked No receipt); null when proved, or rejected.' }),
  })
  .openapi('ExpenseBacking', { description: 'MUT-2029: business profiles only. Since 1.440.0-mut2029.' });

/** MUT-2029: a bill's backing: To pay, Partly paid or Paid (paid + credited, as `status`), and its documents. */
export const BillBackingSchema = z
  .object({
    state: z.enum(BILL_BACKING_STATES),
    documents: z.array(SupplierDocumentSchema),
    vatDeductible: z.boolean().openapi({ description: 'A tax invoice or tax invoice/receipt is filed to it.' }),
  })
  .openapi('BillBacking', { description: 'MUT-2029. Since 1.440.0-mut2029.' });
/** MUT-574 phase 2 (ADR-629): what an expense keeps of its last allocation check: never the number or an amount. */
export const ExpenseAllocationCheckSchema = z
  .object({
    status: z.enum(['checked', 'mismatch', 'couldnt_check']),
    reason: z.enum(['unknown', 'unavailable', 'reconnect', 'needs_supplier']).nullable().openapi({ description: 'Only with couldnt_check.' }),
    fields: z.array(z.enum(['issuer', 'amount', 'vat', 'date'])).openapi({ description: 'Only with mismatch: the fields that differ.' }),
    checkedAt: z.string().datetime(),
  })
  .openapi('ExpenseAllocationCheck');

/** MUT-1563 (ADR-747): the open question about this record; absent when there is none and while DOCUMENT_INQUIRIES is off. */
export const OpenInquirySchema = z
  .object({ threadId: uuid, state: z.enum(['open', 'answered']).openapi({ description: 'open: waiting for the client; answered: the client wrote last.' }) })
  .openapi('OpenInquiry', { description: 'The open question about this record (GET /v1/inquiries, GET /v1/clients/{profileId}/inquiries). Absent when none. Since 1.562.0-mut1563.' });

export const ExpenseSchema = z
  .object({
    id: uuid,
    occurredOn: IsoDateSchema,
    occurredTime: OccurredTimeSchema.nullable().openapi({ description: "MUT-1059: the time printed on the receipt it was approved from (24h HH:MM, in the profile's time zone as printed); null = none recorded. Since 1.247.0-mut1059." }),
    /** The original amount, in `currency`; never converted. */
    amount: AmountSchema,
    currency: CurrencySchema,
    title: z.string().nullable(),
    vendor: z.string().nullable(),
    /** MUT-254: the profile's vendor `vendor` resolved to (exact match, created on first sight); null when none. */
    vendorId: uuid.nullable(),
    categoryId: uuid.nullable(),
    /** The client this expense is for, if any. Null = the firm's own (or, on a personal profile, personal) spending. */
    customerId: uuid.nullable(),
    projectId: uuid.nullable(),
    notes: z.string().nullable(),
    createdByUserId: uuid.nullable().openapi({ description: 'Null once that person has deleted their account (MUT-333, a former member); nullable since 1.67.0-mut333.' }),
    madeIn: MadeInSchema,
    captureSource: StoredCaptureSourceSchema.nullable().openapi({
      description: "Where it was captured; 'mcp' = added by the person's own Claude (MUT-436); 'malafat' = recorded by Malafat acting as the person (MUT-596). Null when unknown. Since 1.75.0-mut436.",
    }),
    vat: ExpenseVatSchema.nullable().openapi({ description: 'MUT-302: net, VAT and gross (= amount) at the frozen rate; null = no VAT recorded, never a guessed split. Since 1.92.0-mut302.' }),
    allocationNumber: z.string().regex(/^\d{9}$/).nullable().openapi({ description: 'MUT-557: the supplier invoice\'s Israeli allocation number (מספר הקצאה), nine digits; null = none recorded. Since 1.106.0-mut557.' }),
    allocationNumberMissing: z.boolean().openapi({
      description: 'MUT-557: worked out on every read, never stored. True on a firm profile\'s ILS expense with VAT recorded whose net is at or above the allocation threshold on its date (₪5,000 from 2026-06-01) and that has no allocation number. Since 1.106.0-mut557.',
    }),
    allocationCheck: ExpenseAllocationCheckSchema.nullable().optional().openapi({ description: 'MUT-574 phase 2 (ADR-629): the last Tax Authority check of `allocationNumber` (POST /v1/expenses/{expenseId}/allocation-check). Null = never checked, or cleared by an edit of the number, supplier, date, amount or VAT since. Clients show a line only for mismatch and couldnt_check. Since 1.454.0-mut574.' }),
    approval: ExpenseApprovalSchema.openapi({ description: 'MUT-307: APPROVED counts in money totals; PENDING waits for an owner or bookkeeper; REJECTED stays with its submitter. Every row of a profile that never required approval is APPROVED. MUT-2236: TO_REVIEW is an expense an agent added, waiting To review for its person (never listed; read by id only, e.g. its drawer). Clients that do not know it read APPROVED. Since 1.290.0-mut307.' }),
    rejectionReason: z.string().nullable().openapi({ description: 'MUT-307: why it was rejected; set exactly when approval is REJECTED. Since 1.290.0-mut307.' }),
    decidedAt: z.string().datetime().nullable().openapi({ description: 'MUT-307: when it was approved or rejected; null when nobody decided it. Since 1.290.0-mut307.' }),
    postedBy: z
      .object({ billId: uuid, billPaymentId: uuid })
      .nullable()
      .openapi({ description: 'MUT-308 (D7): set when a bill payment posted this expense ("From bill …"). Such an expense is read-only: PATCH, DELETE and move answer 409 CONFLICT, details { reason: POSTED_BY_BILL, billId }; reverse the bill payment instead. Null otherwise. Since 1.222.0-mut665.' }),
    paidWith: PaidWithSchema.nullable().openapi({ description: "MUT-1468: how it was paid (CASH, BANK, CARD, CHEQUE); null = not answered. A bill payment's expense reads its payment's method. Since 1.331.0-mut1468." }),
    paymentAccountId: uuid.nullable().openapi({ description: "MUT-1472: the card (CARD) or bank account (BANK) that paid; null = none named. A bill payment's expense reads its payment's; a statement's reads the statement's. Since 1.337.0-mut1472." }),
    paymentAccount: PaymentAccountSummarySchema.nullable().optional().openapi({ description: 'MUT-1472: that account (archived ones too). Sent by the /v1/expenses routes; absent where an expense is embedded in another answer (resolve paymentAccountId from GET /v1/payment-accounts). Since 1.337.0-mut1472.' }),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    cheque: chequeOutput,
    /** MUT-1725 (ADR-512 d5): "Added by ‹office›": present when an accountant's office recorded or amended it. Since 1.388.0-mut1725. */
    createdBy: OfficeWriterSchema.optional(),
    backing: ExpenseBackingSchema.optional(),
  })
  .openapi('Expense');

export const ReceiptFilingStatusSchema = z
  .enum(['TO_REVIEW', 'FILED'])
  .openapi('ReceiptFilingStatus', { description: 'MUT-255: TO_REVIEW waits in the receipts library; FILED is on an expense.' });

/** MUT-1009: `ai`, a field the AI fallback read (additive since 1.233.0-mut1009). */
const suggestionSource = z.enum(['qr', 'pdf-text', 'ocr', 'vendor', 'ai', 'fingerprint', 'rules']);
const suggestedField = <T extends z.ZodTypeAny>(value: T) => z.object({ value, source: suggestionSource, confidence: z.number().min(0).max(1) });
const minorUnits = z.string().regex(/^(0|[1-9]\d{0,17})$/, 'minor units, digits only, no leading zeros');

/**
 * Firm-books brief §6.1 `ReceiptSuggestion`, what a device's reader read off a receipt (MUT-255 stores it). Unknown
 * keys are dropped, not refused (MUT-255 review R11): a newer reader may send fields this server doesn't know yet,
 * and refusing them would fail every approve until the server caught up. Every known field is bounded, so the
 * stored object stays small.
 */
export const ReceiptSuggestionSchema = z
  .object({
    readerVersion: z.string().min(1).max(40),
    date: suggestedField(IsoDateSchema).optional(),
    totalMinor: suggestedField(minorUnits).optional(),
    currency: suggestedField(z.string().regex(/^[A-Z]{3}$/)).optional(),
    vatMinor: suggestedField(minorUnits).optional(),
    vatRateBasisPoints: suggestedField(z.number().int().min(0).max(10_000)).optional(),
    vendorName: suggestedField(z.string().min(1).max(200)).optional(),
    registrationNo: suggestedField(z.string().min(1).max(64)).optional(),
    phone: suggestedField(z.string().min(1).max(40)).optional(),
    email: suggestedField(z.string().min(1).max(254)).optional(),
    /** MUT-557: nine digits, read only beside its label (every reader sends the bare digits). Since 1.106.0-mut557. */
    allocationNumber: suggestedField(z.string().regex(/^\d{9}$/)).optional(),
    /** MUT-633: the ISO code of a currency MTB3A doesn't take (GBP, SAR…), set instead of `currency`. Since 1.225.0-mut787. */
    unsupportedCurrency: suggestedField(z.string().regex(/^[A-Z]{3}$/)).optional(),
    /** MUT-1010: a category of this profile the AI picked, source `ai`. Since 1.236.0-mut1010. */
    categoryId: suggestedField(uuid).optional(),
    /** MUT-1059: the time printed beside the date, 24h `HH:MM`; never invented. Since 1.247.0-mut1059. */
    time: suggestedField(OccurredTimeSchema).optional(),
    /** MUT-1059: the receipt's or invoice's own number as printed (not the allocation or registration number). Since 1.247.0-mut1059. */
    documentNumber: suggestedField(z.string().min(1).max(40)).optional(),
    referencedNumber: suggestedField(z.string().min(1).max(40)).optional().openapi({ description: 'MUT-1799: on a credit note, the number of the invoice it corrects, as printed. Used only to suggest a match.' }),
    orderNumber: suggestedField(z.string().min(1).max(40)).optional().openapi({ description: "MUT-2764: the order's number as printed, apart from the document's own. Since 1.685.0-mut2764." }),
    paymentNumber: suggestedField(z.string().min(1).max(40)).optional().openapi({ description: "MUT-2764: the payment's confirmation, reference or transaction number as printed. Since 1.685.0-mut2764." }),
    documentKind: suggestedField(z.enum(['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'DELIVERY_NOTE', 'ORDER'])).optional().openapi({ description: 'MUT-1421: what kind of document the reader says it is, from its title. Never OTHER: an unsure reading says nothing.' }),
    paidWith: suggestedField(PaidWithSchema).optional().openapi({ description: 'MUT-1792: how the document says it was paid (CARD, CASH, BANK, CHEQUE), from its payments table or a card slip row. Since 1.406.0-mut1792.' }),
    cardTail: suggestedField(z.string().regex(/^\d{4}$/)).optional().openapi({ description: "MUT-1792: the card's last four digits as the payments table prints them. Never a longer number. Since 1.406.0-mut1792." }),
    paymentDate: suggestedField(IsoDateSchema).optional().openapi({ description: 'MUT-1792: the charge date from the payments table. Not the document date; a client shows it and does not file it. Since 1.406.0-mut1792.' }),
    transfer: z.boolean().optional().openapi({ description: 'MUT-1576: read as a bank transfer confirmation: `vendorName` is the payee. Since 1.682.0-mut1576.' }),
    transferNotSpent: z.boolean().optional().openapi({ description: 'MUT-1576: a transfer that is no spending (rejected, cancelled, future-dated or money received). Since 1.682.0-mut1576.' }),
  })
  .openapi('ReceiptSuggestion');

export const ApprovedReceiptFieldsSchema = z
  .object({ occurredOn: IsoDateSchema, amountMinor: minorUnits, currency: z.string(), vendor: z.string().nullable(), categoryId: uuid.nullable() })
  .openapi('ApprovedReceiptFields', { description: 'What approval wrote into the expense, in minor units like the suggestion' });

/** MUT-441: the read state a client acts on (the stored NONE and SKIPPED are both null on the wire). */
export const ReceiptReadingSchema = z.enum(['pending', 'done', 'failed']).openapi('ReceiptReading');

/** MUT-441: how the image was taken; `scanned` = the phone's Scan (cropped, straightened, cleaned). */
export const ReceiptCaptureSchema = z.enum(['scanned', 'photo']).openapi('ReceiptCapture');

/** MUT-1421: the kinds a scan can be (OTHER is a person's "none of these"; the reader never sets it). */
export const ReceiptDocumentKindSchema = z.enum(['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'DELIVERY_NOTE', 'ORDER', 'OTHER']).openapi('ReceiptDocumentKind', { description: "MUT-1421. CREDIT_NOTE (MUT-1799, since 1.398.0-mut1799): a supplier's credit note: never an expense (approving it answers 409 RECEIPT_IS_CREDIT_NOTE), never proof of payment; its amount stays positive and the kind carries the sign." });

export const SetReceiptDocumentKindRequestSchema = z.object({ documentKind: ReceiptDocumentKindSchema }).strict().openapi('SetReceiptDocumentKindRequest');

const DRAFT_FILL_SINCE = 'Since 1.532.0-mut970.';
export const MAX_RECEIPT_DRAFT_FILL = 50;
export const ReceiptDraftFillRequestSchema = z
  .object({
    items: z.array(z.object({ id: uuid, version: z.number().int().positive() })).min(1).max(MAX_RECEIPT_DRAFT_FILL),
    categoryId: uuid.optional(),
    customerId: uuid.optional(),
  })
  .strict()
  .refine((v) => v.categoryId !== undefined || v.customerId !== undefined, { message: 'Give a category or a customer' })
  .openapi('ReceiptDraftFillRequest');
export const ReceiptDraftFillSchema = z
  .object({
    results: z.array(
      z.object({
        id: uuid,
        status: z.enum(['updated', 'refused']),
        reason: z.enum(['NOT_FOUND', 'VERSION_CONFLICT', 'FILED']).nullable(),
        version: z.number().int().nullable().openapi({ description: 'The receipt\u2019s version now; null when it was not found or is filed.' }),
      }),
    ),
    updated: z.number().int(),
  })
  .openapi('ReceiptDraftFill');

export const ExpenseReceiptSchema = z
  .object({
    id: uuid,
    /** MUT-255: null while the receipt waits in the library. */
    expenseId: uuid.nullable(),
    billId: uuid.nullable().openapi({ description: 'MUT-308 (D8): the bill this receipt is filed to, instead of an expense; at most one of expenseId and billId is set. Since 1.222.0-mut665.' }),
    filename: z.string(),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int(),
    status: AttachmentStatusSchema,
    scanStatus: ScanStatusSchema.optional(),
    filingStatus: ReceiptFilingStatusSchema,
    unassigned: z.literal(true).optional().openapi({ description: 'MUT-2547: set while the person has said they don’t know whose file this is. It is on Unassigned and not To review, though `filingStatus` stays TO_REVIEW. Since 1.613.0-mut2455.' }),
    receivedOn: IsoDateSchema,
    suggested: ReceiptSuggestionSchema.nullable(),
    approved: ApprovedReceiptFieldsSchema.nullable(),
    approvedAt: z.string().datetime().nullable(),
    version: z.number().int(),
    uploadedByUserId: uuid.nullable().openapi({ description: 'Null once that person has deleted their account (MUT-333, a former member); nullable since 1.67.0-mut333.' }),
    createdAt: z.string().datetime(),
    completedAt: z.string().datetime().nullable(),
    uploadBatchId: uuid.nullable().openapi({ description: 'MUT-1092: the batch id the upload was sent with; null when it had none. Since 1.245.0-mut1092.' }),
    source: z.enum(['upload', 'email', 'phone']).openapi({ description: 'MUT-1075: how it arrived: `email` when it was filed from a forwarded email (MUT-1073), `phone` when the phone app started it (MUT-1337, since 1.556.0-mut1337; receipts before that stay `upload`), `upload` otherwise. Clients treat a value they do not know as `upload`. Since 1.266.0-mut1075.' }),
    documentKind: ReceiptDocumentKindSchema.nullable().openapi({ description: 'MUT-1421: what kind of document it is, from its title (the reader) or as a person set it; null = not read (no chip). Since 1.352.0-mut1421.' }),
    documentKindSource: z.enum(['READER', 'PERSON']).nullable().openapi({ description: 'MUT-1421: who set `documentKind`. A PERSON value is never overwritten by a read.' }),
    aiSkipped: z.enum(['limit']).nullable().optional().openapi({ description: "MUT-1647: `limit` when the AI fallback was not asked for this receipt because the payer's AI reads for the week or the month were used up (the fields it left empty are for the person to type; the review says when the reads come back); null otherwise, including when the person never turned AI reading on. Additive since 1.456.0-mut1647." }),
    reading: ReceiptReadingSchema.nullable().openapi({
      description: "MUT-441: the server reading the receipt. 'pending' while it reads (poll the receipt); 'done' once what it read is merged into `suggested` (only fields that were absent); 'failed' when it gave up (type the fields). Null when it isn't reading this receipt. Since 1.84.0-mut441. MUT-1009: also 'pending' while the AI fallback reads it, for a person who turned AI reading on (since 1.233.0-mut1009).",
    }),
    draft: z.object({ categoryId: uuid.optional(), customerId: uuid.optional() }).nullable().openapi({ description: `MUT-970: the category and customer a person set before reviewing a To-review receipt; they win over what was read. ${DRAFT_FILL_SINCE}` }),
  })
  .openapi('ExpenseReceipt');

const LINKED_PAPERS_SINCE = 'Since 1.467.0-mut2177.';
export const LinkedItemSchema = z
  .object({
    source: z.enum(['BILL_FILE', 'PAYMENT_RECEIPT', 'CREDIT', 'PAPER']).openapi({ description: 'BILL_FILE: a file filed on the bill itself. PAYMENT_RECEIPT: a file on the expense a payment of the bill posted (by payment date). CREDIT: an applied supplier credit note. PAPER: a delivery note, order or other paper filed beside it.' }),
    receiptId: uuid.nullable().openapi({ description: 'The file this row opens (GET /v1/receipts/{id}); null only for a credit with no file.' }),
    creditId: uuid.nullable(),
    billPaymentId: uuid.nullable(),
    kind: ReceiptDocumentKindSchema.nullable(),
    number: z.string().nullable().openapi({ description: 'The number the document prints, when read.' }),
    date: IsoDateSchema.nullable(),
    fileType: z.enum(['PDF', 'IMAGE']).nullable(),
    amount: AmountSchema.nullable().openapi({ description: 'The applied amount, on a CREDIT row only: a paper never carries money.' }),
  })
  .openapi('LinkedItem', { description: `MUT-2177 (epic MUT-2175, ADR-643): one row of a bill's or expense's Linked documents, derived from links that already exist; never stored, never counted. ${LINKED_PAPERS_SINCE}` });
const linkedField = LinkedItemSchema.array().max(50).optional().openapi({ description: `MUT-2177 (ADR-643): the bill's or expense's linked documents, at most 50, in display order; absent while LINKED_PAPERS is off. A bill: its own files, the receipt on each payment's posted expense by payment date, each applied credit, then papers. An expense: applied credits, then papers (its own receipts stay in \`receipts\`). ${LINKED_PAPERS_SINCE}` });

export const LinkPaperRequestSchema = z.object({ receiptId: uuid.openapi({ description: 'A READY To-review receipt of this profile.' }) }).strict().openapi('LinkPaperRequest');
export const PaperLinkedSchema = z.object({ receipt: ExpenseReceiptSchema, linked: LinkedItemSchema.array().max(50) }).openapi('PaperLinked');
export const LinkMatchSchema = z
  .object({ receipt: ExpenseReceiptSchema, matchedBy: z.enum(['number', 'party_amount', 'recent']) })
  .openapi('LinkMatch', { description: `MUT-2177: a To-review file that probably belongs to the target, best first. Only orders the picker; nothing links without a person's tap. ${LINKED_PAPERS_SINCE}` });
export const LinkMatchesSchema = z.object({ items: LinkMatchSchema.array().max(20) }).openapi('LinkMatches');

export const ExpenseDetailSchema = ExpenseSchema.extend({
  linked: linkedField,
  receipts: z.array(ExpenseReceiptSchema),
  credits: z.array(z.object({ id: uuid, creditId: uuid, reference: z.string().nullable(), issueDate: IsoDateSchema, amount: AmountSchema, receiptId: uuid.nullable() })).optional().openapi({ description: 'MUT-1800: the live supplier credits set against it, oldest first; absent while SUPPLIER_CREDITS is off. Since 1.401.0-mut1800.' }),
}).openapi('ExpenseDetail');
export const FirstReceiptSchema = z
  .object({ id: uuid, kind: ReceiptDocumentKindSchema.nullable() })
  .openapi('ExpenseFirstReceipt', { description: 'MUT-1664: the READY receipt a list row shows: proof of payment (RECEIPT, TAX_INVOICE_RECEIPT, CARD_SLIP) first, then any other, a BILL last. `kind` is null when not read. Since 1.371.0-mut1664.' });

/** MUT-1664: an expense as a list row: with the receipt it shows (the Expenses list and Needs receipt). */
export const ExpenseRowSchema = ExpenseSchema.extend({ openInquiry: OpenInquirySchema.optional(), firstReceipt: FirstReceiptSchema.nullable().openapi({ description: 'MUT-1664: the receipt the row shows, for its thumbnail and kind chip; null when it has no READY receipt. Since 1.371.0-mut1664.' }) }).openapi('ExpenseRow');
export const ExpensePageSchema = z.object({ items: z.array(ExpenseRowSchema), nextCursor: z.string().nullable(), count: countOnlyField }).openapi('ExpensePage');

/** MUT-1990: GET /v1/suppliers, the Suppliers list of a profile. */
export const SupplierSchema = z
  .object({
    vendorId: uuid,
    name: z.string().openapi({ description: 'The supplier\'s own name (its first spelling).' }),
    expenseCount: z.number().int().min(1).openapi({ description: 'Live expenses on it that the caller may see (a submitter\'s own, an accountant\'s with a receipt).' }),
    lastOccurredOn: IsoDateSchema.openapi({ description: 'The date of its newest such expense.' }),
  })
  .openapi('Supplier');
export const SupplierPageSchema = z.object({ items: z.array(SupplierSchema), nextCursor: z.string().nullable() }).openapi('SupplierPage');
export const ListSuppliersQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional().openapi({ description: 'Search the supplier\'s names and aliases: case, spacing, punctuation, Arabic letter forms, diacritics and a trailing legal suffix (Ltd, Inc, בע״מ, ش.م.م) are ignored, as in the vendor typeahead. `%` and `_` are literal.' }),
  limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ description: 'Page size, 1–100.' }),
  cursor: z.string().optional().openapi({ description: 'Opaque `nextCursor` from the previous page.' }),
});

/** MUT-2551: GET /v1/suppliers/overview, every supplier with what is to pay and what was spent this year. */
export const SupplierOverviewQuerySchema = z.object({
  q: z.string().trim().min(1).max(200).optional().openapi({ description: 'Search the supplier\'s names, aliases and tax number, matched as in GET /v1/suppliers.' }),
  filter: z.enum(['to-pay']).optional().openapi({ description: 'Only suppliers with an open bill left to pay.' }),
  categoryId: uuid.optional().openapi({ description: 'Only suppliers whose last expense was in this category.' }),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().regex(/^\d{1,9}$/).optional().openapi({ description: 'Opaque `nextCursor` from the previous page.' }),
});
const SupplierMoneySchema = z.object({ currency: CurrencySchema, amount: AmountSchema });
export const SupplierOverviewItemSchema = z
  .object({
    vendorId: uuid,
    name: z.string(),
    categoryId: uuid.nullable(),
    expenseCount: z.number().int().openapi({ description: 'Approved expenses dated this year (the profile\'s timezone).' }),
    spentThisYear: z.array(SupplierMoneySchema),
    toPay: z.array(SupplierMoneySchema).openapi({ description: 'What is left on its open bills; empty on a personal profile.' }),
  })
  .openapi('SupplierOverviewItem');
export const SupplierOverviewPageSchema = z
  .object({ items: z.array(SupplierOverviewItemSchema), nextCursor: z.string().nullable(), total: z.number().int().openapi({ description: 'Every supplier of the profile, whatever the search and filters.' }) })
  .openapi('SupplierOverviewPage');

/** MUT-2551: POST /v1/vendors, a supplier added by hand. */
export const CreateVendorRequestSchema = z
  .object({ name: z.string().trim().min(1).max(200), registrationNo: z.string().trim().min(1).max(40).optional(), phone: z.string().trim().min(1).max(40).optional(), email: z.string().trim().email().max(200).optional(), country: z.string().regex(/^[A-Z]{2}$/).optional().openapi({ description: 'MUT-2890: ISO 3166-1 alpha-2. A supplier outside IL is never an Israeli input line of the detailed VAT file.' }) })
  .strict()
  .openapi('CreateVendorRequest');

/** MUT-2890: PATCH /v1/vendors/{vendorId}. */
export const UpdateVendorRequestSchema = z
  .object({ country: z.string().regex(/^[A-Z]{2}$/).nullable() })
  .strict()
  .openapi('UpdateVendorRequest');

/** MUT-2251: GET /v1/vendors/{vendorId}, the vendor's own page (its details; its expenses come from GET /v1/expenses?vendorId=). */
export const VendorIdParamSchema = z.object({ vendorId: uuid });
export const VendorDetailSchema = z
  .object({
    id: uuid,
    name: z.string().openapi({ description: 'The vendor\'s own name (its first spelling).' }),
    registrationNo: z.string().nullable().openapi({ description: 'Its tax or company number as typed; null when none was given (the page marks it "No tax ID").' }),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    country: z.string().nullable().openapi({ description: 'MUT-2890: ISO 3166-1 alpha-2; null when not said.' }),
    lastCategoryId: uuid.nullable().openapi({ description: 'The category its last expense was saved with: the next expense\'s prefill.' }),
    version: z.number().int(),
  })
  .openapi('VendorDetail');

/** MUT-254: GET /v1/vendors, the vendor typeahead. */
export const ListVendorsQuerySchema = z.object({
  q: z.string().max(200).optional().openapi({ description: 'What was typed so far. Empty or absent: the most recently used vendors.' }),
  limit: z.coerce.number().int().min(1).max(25).default(10).openapi({ description: '1–25.' }),
  /** MUT-1029 (ADR-525 §9): the entry's context. Any of the three ranks for it; none keeps the plain recent list. Since 1.396.0-mut1029. */
  on: IsoDateSchema.refine(isIsoDate, 'a real calendar date').optional().openapi({ description: 'MUT-1029: the entry’s date (YYYY-MM-DD); absent with another context field = today in the profile’s timezone. The hour counts only when this is today, from the profile’s clock. Since 1.396.0-mut1029.' }),
  amountMinor: z
    .string()
    .regex(/^[1-9][0-9]{0,14}$/, 'a positive whole number of minor units')
    .optional()
    .openapi({ description: 'MUT-1029: the amount typed so far, in minor units of `currency` (or of the vendor’s last currency without one). Since 1.396.0-mut1029.' }),
  currency: CurrencySchema.optional().openapi({ description: 'MUT-1029: the entry’s currency: the amount’s, and the one `usualAmount` is in. Since 1.396.0-mut1029.' }),
});

/** MUT-303: a VAT a vendor remembers (treatment and rate; 0 for the non-standard treatments). */
export const VendorVatSchema = z.object({ treatment: VatTreatmentSchema, rateBasisPoints: z.number().int().min(0).max(10_000) }).openapi('VendorVat');

/**
 * MUT-303 (D6): the defaults of the saved vendor a receipt's read registration no. (else its exact name) points to,
 * worked out when the receipt is read by GET and never stored in `suggested`. A client fills only fields that are
 * empty, not read and not edited; `vat` is null unless the profile has firm features.
 */
export const ReceiptVendorDefaultsSchema = z
  .object({
    vendorId: uuid,
    currency: CurrencySchema.nullable(),
    vat: VendorVatSchema.nullable(),
    /** MUT-775: the vendor's last category, when the receipt's read registration no. names the vendor and the category is live on this profile; else null. A client prefills it only into an empty, untouched category. Since 1.150.0-mut775. */
    categoryId: uuid.nullable(),
  })
  .openapi('ReceiptVendorDefaults');

/** MUT-1029: a vendor's usual amount: the canonical decimal and the same in minor units, always with its currency. */
export const VendorUsualAmountSchema = z
  .object({ amount: AmountSchema, amountMinor: z.string().regex(/^[0-9]+$/).openapi({ description: 'The amount in minor units of `currency`, as an integer string.' }), currency: CurrencySchema })
  .openapi('VendorUsualAmount');

export const VendorSuggestionSchema = z
  .object({
    id: uuid,
    /** The vendor's own name: its first spelling. */
    name: z.string(),
    /** The name of it that matched the query best: `name` or one of its aliases. */
    matchedName: z.string(),
    registrationNo: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    /** The typed text saves as this vendor: its key is exactly one of the vendor's names (the server's exact match). A client offers no "new vendor" then. */
    exact: z.boolean(),
    /** The category the profile last filed this vendor under (never the automatic Other); a client prefills it only when none is chosen yet. */
    lastCategoryId: uuid.nullable(),
    /** MUT-303: the currency of this vendor's last new expense. A client prefills it only while the currency is untouched and no amount is typed. Since 1.96.0-mut303. */
    lastCurrency: CurrencySchema.nullable(),
    /** MUT-303: the VAT of this vendor's last expense that carried VAT. A client prefills it on a firm profile, into an untouched VAT row only. Since 1.96.0-mut303. */
    lastVat: VendorVatSchema.nullable(),
    /** MUT-1029 (ADR-525 §6): the category used in at least 2 of this vendor's last 3 expenses, else `lastCategoryId`; null when that category is archived. A client fills it only into an empty, untouched category. Since 1.396.0-mut1029. */
    suggestedCategoryId: uuid.nullable(),
    /** MUT-1029 (ADR-525 §6): the vendor's usual amount, when at least 3 of its last 5 expenses in the currency lie within ±5% of their median; else null. Always with its currency (ADR-004). Since 1.396.0-mut1029. */
    usualAmount: VendorUsualAmountSchema.nullable(),
  })
  .openapi('VendorSuggestion');

export const VendorSuggestionListSchema = z
  .object({
    items: z.array(VendorSuggestionSchema),
    /** MUT-1029: `context` when the list was ranked for the entry (8+ vendor expenses in the last year), `recent` for the plain most-recently-used order. Clients show both alike. Since 1.396.0-mut1029. */
    ranking: z.enum(['context', 'recent']),
  })
  .openapi('VendorSuggestionList');

/** MUT-303: one receipt as GET /v1/receipts/{id} returns it: the receipt and its vendor's defaults (D6). */
// ---- MUT-1060 (epic MUT-1055, ADR-432): the books check ----

export const BooksCheckRuleSchema = z.enum(['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27']).openapi('BooksCheckRule', {
  description: 'R1 copy of a file · R2 two documents of one payment · R3 receipt not filed · R4 expense with no receipt · R5 receipt ↔ expense match · R6 duplicate expenses · R7 data quality · R8 the same file or purchase in two of the person’s own profiles (since 1.375.0-mut1364) · R9 business type missing (since 1.340.0-mut1409) · R10 expense with no answer to How was it paid? · R11 bill past its due date · R12 paid bill with no קבלה · R13 cheque with no image (dark until the cheque model) (R10-R13 since 1.354.0-mut1422) · R14 owed item written off while a tax invoice stands for it (since 1.415.0-mut1662) · R15 an employee with no accepted Form 101 for the tax year (MUT-1903, since 1.422.0-mut1903; only while FORM_101 is on) · R16 a Salaries expense no payslip proves (MUT-1575; only while PAYROLL is on) · R17 VAT at risk: expenses on Needs receipt in the VAT period whose return is next due (MUT-1795; only while VAT_AT_RISK_ENABLED is on) · R13 a cheque with no photo (since MUT-1804) · R18 a money-out statement row no expense or cheque stands for · R19 a card or bank expense not on its account\u2019s statement · R20 an expense whose method or account disagrees with its statement row · R21 a cleared cheque with no bank row (R18-R21: MUT-1804, only while BOOKS_RECONCILE_ENABLED is on) · R22 a control account differs from the open balances · R23 a record is not what the books hold · R24 a journal entry whose record is gone · R25 partner events held · R26 a record posted at an old exchange rate or left out for lack of one (R22-R26: MUT-1284, only while GENERAL_LEDGER is on and the books are open) · R27 two entries that may be one payment, on a firm connected to Malafat whose money MTB3A owns (MUT-2560, since 1.667.0-mut2560)',
});
export const BooksCheckActionSchema = z
  .enum(['DELETE_COPY', 'FILE_TOGETHER', 'REVIEW', 'ADD_RECEIPT', 'FILE_ONTO', 'DELETE_EXTRA', 'SET_FIELD', 'OPEN_EXPENSE', 'OPEN_BUSINESS_DETAILS', 'ANSWER_PAID_WITH', 'PAY_BILL', 'ADD_BILL_RECEIPT', 'ADD_CHEQUE_IMAGE', 'KEEP_ONE_OF_PAIR', 'OPEN_WRITTEN_OFF', 'OPEN_FORM_101', 'ADD_PAYSLIP', 'OPEN_NEEDS_RECEIPT', 'REVIEW_STATEMENT_ROW', 'REVIEW_EXPENSE_STATEMENT', 'REVIEW_CHEQUE', 'RESYNC_SOURCE', 'OPEN_LEDGER', 'JOIN_PAYMENTS'])
  .openapi('BooksCheckAction', { description: 'KEEP_ONE_OF_PAIR (R8, since 1.375.0-mut1364): apply with `keepIn` here or other; the copy on the other side is deleted. OPEN_WRITTEN_OFF (R14, since 1.415.0-mut1662): nothing to apply; the client opens the written-off item (`receivableId`). OPEN_FORM_101 (R15, since 1.422.0-mut1903): nothing to apply; the client opens the employee’s Form 101 (`employeeId`, `taxYear`). ADD_PAYSLIP (R16, MUT-1575): nothing to apply; the client opens the payslip filing for the expense (`expenseId`, `month`). OPEN_NEEDS_RECEIPT (R17, MUT-1795): nothing to apply; the client opens Needs receipt narrowed to the VAT period (`periodKey`, `from`, `to`). REVIEW_STATEMENT_ROW (R18), REVIEW_EXPENSE_STATEMENT (R19), REVIEW_CHEQUE (R21), MUT-1804: nothing to apply; the client opens the statement read at the row (`readId`, `rowKey`), the expense (`expenseId`) or the cheque (`chequeId`). ADD_CHEQUE_IMAGE (R13) carries `chequeId`. R20 is SET_FIELD with `field` paidWith (`value` CARD or BANK, `paymentAccountId` the statement\u2019s account or null) or paymentAccountId. RESYNC_SOURCE (R23, MUT-1284): apply posts the record (`sourceType`, `sourceId`) to the books again; it cannot be undone; 409 PERIOD_CLOSED or CONFLICT reason NO_RATE. OPEN_LEDGER (R22, R24-R26): nothing to apply. JOIN_PAYMENTS (R27, MUT-2560): apply makes the two one payment: `keepPaymentId` stays and takes the client, matter, bank row, receipt and what was paid that it lacks; `dropPaymentId` is reversed. With `blocked` set (BOTH_DOCUMENTS, CHEQUE, AMOUNTS_DIFFER) apply answers 409 with that reason.' });
export const BooksCheckCandidateSchema = z
  .object({ expenseId: z.string().uuid(), score: z.number(), amountMatch: z.enum(['exact', 'conversion', 'notes', 'slip', 'fx']) })
  .openapi('BooksCheckCandidate', { description: 'An expense a receipt may belong to, best first. `slip` and `fx` matches are never EXACT. With no vendor to compare, an `exact` match is EXACT only on the same or an adjacent day (since 1.313.0-mut1143).' });

const subjectMinor = z.string().regex(/^\d{1,18}$/).openapi({ description: 'Minor units, digits only.' });

/** MUT-1219: a receipt a finding names, as the views draw it (`approved ?? suggested`, any source; unknown is null). */
export const BooksCheckReceiptSubjectSchema = z
  .object({
    id: uuid,
    vendorName: z.string().nullable(),
    totalMinor: subjectMinor.nullable(),
    currency: z.string().nullable(),
    date: IsoDateSchema.nullable(),
    time: OccurredTimeSchema.nullable(),
    documentNumber: z.string().nullable(),
    filingStatus: ReceiptFilingStatusSchema,
    expenseId: uuid.nullable(),
    kind: z.enum(['invoice', 'receipt']).nullable().openapi({ description: 'What its file name or printed number calls it; null when neither says.' }),
    mimeType: AttachmentMimeTypeSchema,
    hasPreview: z.boolean().openapi({ description: 'The file can be shown now (uploaded, scanned clean).' }),
  })
  .openapi('BooksCheckReceiptSubject');

/** MUT-1219: an expense a finding names (or a candidate), as the views draw it. */
export const BooksCheckExpenseSubjectSchema = z
  .object({
    id: uuid,
    vendorName: z.string().nullable(),
    amountMinor: subjectMinor,
    currency: CurrencySchema,
    occurredOn: IsoDateSchema,
    occurredTime: OccurredTimeSchema.nullable(),
    categoryId: uuid.nullable(),
    hasReceipt: z.boolean(),
    postedByBill: z.boolean().openapi({ description: 'MUT-308: a bill payment posted it; nothing files onto or changes it here.' }),
  })
  .openapi('BooksCheckExpenseSubject');

export const BooksCheckSubjectsSchema = z
  .object({ receipts: z.record(z.string().uuid(), BooksCheckReceiptSubjectSchema), expenses: z.record(z.string().uuid(), BooksCheckExpenseSubjectSchema) })
  .openapi('BooksCheckSubjects', { description: 'MUT-1219: the records the findings name, by id, each once. A record deleted since the check is absent; its finding stays (show it as changed). Since 1.310.0-mut1219.' });

/** What a receipt carries of the latest report: the full finding with full access, the rule alone with counts access. */
export const ReceiptCheckSchema = z
  .object({
    rule: BooksCheckRuleSchema,
    findingId: z.string().uuid().optional(),
    confidence: z.enum(['EXACT', 'SUGGESTED']).optional(),
    action: BooksCheckActionSchema.optional(),
    candidates: z.array(BooksCheckCandidateSchema).optional(),
    receiptIds: z.array(z.string().uuid()).optional().openapi({ description: 'MUT-1219: every receipt the finding names, this one included. Full access only. Since 1.310.0-mut1219.' }),
    role: z.enum(['copy', 'original', 'invoice', 'receipt', 'document']).nullable().optional().openapi({
      description: "MUT-1219: this receipt's place in the finding: R1 `original` (the kept file) or `copy`; R2 `invoice`, `receipt` or `document`; null for the other rules. Full access only. Since 1.310.0-mut1219.",
    }),
    subjects: BooksCheckSubjectsSchema.optional().openapi({ description: 'MUT-1219: the other side: the candidates, the expenses and the other receipts of the finding (never this receipt). Full access only. Since 1.310.0-mut1219.' }),
  })
  .openapi('ReceiptCheck', { description: 'MUT-1060: an OPEN finding of the latest books check that names this receipt. With counts access (a free or trial plan), `rule` only.' });

const receiptChecks = {
  checks: z.array(ReceiptCheckSchema).optional().openapi({ description: 'MUT-1060: the latest books check\'s open findings on this receipt; absent while BOOKS_CHECK is off or for a firm submitter. Additive since 1.286.0-mut1060.' }),
};

export const ReceiptDetailSchema = ExpenseReceiptSchema.extend({
  ...receiptChecks,
  suggest: z.enum(['BILL']).nullable().optional().openapi({ description: "MUT-2029: on a business profile, a To-review scan read as a supplier's bill or tax invoice with no payment proof is offered as To pay (file it as a bill); null otherwise. Absent on a personal profile. Since 1.440.0-mut2029." }),
  vendorDefaults: ReceiptVendorDefaultsSchema.nullable(),
  suggestedPaymentAccount: PaymentAccountSummarySchema.nullable().openapi({ description: "MUT-1792: the profile's live saved card whose last four digits the receipt's payments table printed (`suggested.cardTail`), for a To-review receipt not read as paid another way; null otherwise. A client preselects it only in an untouched How-was-it-paid answer. Since 1.406.0-mut1792." }),
  allocationNumberExpected: z.boolean().openapi({
    description: 'MUT-557: on a profile with firm features, what was read is an ILS invoice with VAT at or above the allocation threshold and no allocation number was read: a client marks the field as needed. Since 1.106.0-mut557.',
  }),
}).openapi('ReceiptDetail');

export const CreateExpenseRequestSchema = z
  .object({
    occurredOn: ExpenseMoneyDateSchema,
    amount: AmountSchema.openapi({ description: 'Greater than zero, in the currency\'s fractional digits' }),
    currency: CurrencySchema,
    title: expenseText.optional(),
    vendor: expenseText.optional(),
    vendorDetails: VendorDetailsSchema.optional().openapi({ description: 'MUT-254: helps match `vendor` to a saved vendor (registration number first) and fills what it lacks; ignored without `vendor`' }),
    categoryId: uuid.optional(),
    customerId: uuid.optional(),
    projectId: uuid.optional().openapi({ description: 'With projectId alone, customerId is the project\'s customer' }),
    notes: expenseNotes.optional(),
    /** MUT-65: where the write came from. In the audit metadata, and since MUT-436 (ADR-201) kept on the expense row too. */
    captureSource: CaptureSourceSchema.optional(),
    /** MUT-339 (S4): when the phone saved it; the server keeps it as when it was logged, clamped to the last 48 hours. */
    capturedAt: z.string().datetime({ offset: true }).optional().openapi({ description: 'When the phone saved it (ISO 8601). Kept as when it was logged, clamped to [now − 48 h, now]; absent means now.' }),
    vat: ExpenseVatInputSchema.nullable().optional().openapi({ description: 'MUT-302: the VAT inside the amount. Absent or null records none. Since 1.92.0-mut302.' }),
    allocationNumber: z.string().max(40).nullable().optional().openapi({ description: 'MUT-557: the invoice\'s allocation number; spaces and dashes are dropped, then it must be nine digits (422 ALLOCATION_NUMBER_INVALID). Absent or null records none. Since 1.106.0-mut557.' }),
    occurredTime: OccurredTimeSchema.nullable().optional().openapi({ description: 'MUT-1059: the time printed on the receipt, HH:MM. Absent records none; approving a receipt that read a time on the same date fills it when absent. Since 1.247.0-mut1059.' }),
    paidWith: PaidWithSchema.nullable().optional().openapi({ description: 'MUT-1468: how it was paid. Absent or null records no answer. Since 1.331.0-mut1468.' }),
    paymentAccountId: paymentAccountIdInput.openapi({ description: "MUT-1472: the card (paidWith CARD) or bank account (paidWith BANK) that paid. Absent takes the kind's default; null names none. CASH and no answer take none; a CHEQUE takes no default but may name the BANK account it is drawn on (since 1.410.0-mut1827). 422 ACCOUNT_KIND_MISMATCH, ACCOUNT_ARCHIVED, PAYMENT_ACCOUNT_NOT_FOUND. Since 1.337.0-mut1472." }),
    cheque: chequeInput,
  })
  .strict()
  .openapi('CreateExpenseRequest');

/** MUT-339 (ADR-177): a personal profile's logging streak. */
export const StreakResponseSchema = z
  .object({
    today: IsoDateSchema,
    current: z.number().int().nonnegative(),
    startedOn: IsoDateSchema.nullable(),
    lastLoggedOn: IsoDateSchema.nullable(),
    aliveUntil: z.string().datetime().nullable().openapi({ description: 'The instant the current streak ends unless something is logged (end of lastLoggedOn + 1 in the profile’s timezone)' }),
    previous: z.object({ days: z.number().int().positive(), lastDay: IsoDateSchema }).nullable().openapi({ description: 'The run before the gap, at least 3 days, ended within the last 7' }),
  })
  .openapi('Streak');

/** MUT-272: `currency` only together with `amount` (ADR-096); the amount is never converted, only re-read in the new currency's digits. Null clears an optional field. */
export const UpdateExpenseRequestSchema = z
  .object({
    occurredOn: ExpenseMoneyDatePatchSchema.optional(),
    amount: AmountSchema.optional(),
    /** MUT-272: only together with `amount` (422 AMOUNT_REQUIRED alone), which is then read in this currency's digits. */
    currency: CurrencySchema.optional().openapi({ description: 'Only together with amount (422 AMOUNT_REQUIRED alone), which is then read in this currency\'s digits.' }),
    title: expenseText.nullable().optional(),
    vendor: expenseText.nullable().optional(),
    vendorDetails: VendorDetailsSchema.optional().openapi({ description: 'MUT-254: helps match `vendor` to a saved vendor (registration number first) and fills what it lacks; ignored without `vendor`' }),
    categoryId: uuid.nullable().optional(),
    customerId: uuid.nullable().optional(),
    projectId: uuid.nullable().optional(),
    notes: expenseNotes.nullable().optional(),
    vat: ExpenseVatInputSchema.nullable().optional().openapi({ description: 'MUT-302: absent keeps the treatment and rate (re-split when the amount changes); null clears it; an object sets it, split from the amount sent or the row\'s own. Since 1.92.0-mut302.' }),
    allocationNumber: z.string().max(40).nullable().optional().openapi({ description: 'MUT-557: the invoice\'s allocation number; spaces and dashes are dropped, then it must be nine digits (422 ALLOCATION_NUMBER_INVALID). Absent keeps it; null clears it. Since 1.106.0-mut557.' }),
    occurredTime: OccurredTimeSchema.nullable().optional().openapi({ description: 'MUT-1059: absent keeps it; null clears it; HH:MM sets it. Since 1.247.0-mut1059.' }),
    paidWith: PaidWithSchema.nullable().optional().openapi({ description: 'MUT-1468: how it was paid; absent keeps it, null clears it. A PATCH with only paidWith (and paymentAccountId) is accepted in a closed month (it changes no money). Since 1.331.0-mut1468.' }),
    paymentAccountId: paymentAccountIdInput.openapi({ description: "MUT-1472: absent keeps it (a paidWith change with no account moves to the new kind's default, or none); null clears it; an id must fit paidWith (422 ACCOUNT_KIND_MISMATCH). Since 1.337.0-mut1472." }),
    cheque: chequeInput,
  })
  .strict()
  .openapi('UpdateExpenseRequest');

export const ListExpensesQuerySchema = z.object({
  ...pageQuery,
  anchor: uuid.optional().openapi({ description: 'Start the page at this expense, inclusive (MUT-91). Filters still apply. Not with `cursor`.' }),
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive' }),
  to: IsoDateSchema.optional().openapi({ description: 'Inclusive' }),
  currency: CurrencySchema.optional(),
  categoryId: uuid.optional(),
  customerId: uuid.optional(),
  projectId: uuid.optional(),
  linked: z.enum(['none']).optional().openapi({ description: '`none`: only expenses linked to no client' }),
  groupId: uuid.optional().openapi({ description: 'MUT-267: only this group\'s members (or, with groupMembership=excluded, its left-out expenses dated inside its window). 404 for a group this profile does not have.' }),
  groupMembership: z.enum(['member', 'excluded']).optional().openapi({ description: 'Requires groupId (422 GROUP_ID_REQUIRED without it). Default `member`.' }),
  approval: ExpenseApprovalSchema.exclude(['TO_REVIEW']).optional().openapi({ description: 'MUT-307: only expenses in this approval state (PENDING = the To approve queue). Absent = every state but an agent\'s expense waiting To review (MUT-2236), which only GET /v1/review lists. Since 1.290.0-mut307.' }),
  receipt: z.enum(['with']).optional().openapi({ description: 'MUT-1652 (MUT-1650 D1): `with` lists only expenses with a READY, live receipt or bill document on them: the document-first Expenses list of a business profile. Absent = every expense. Since 1.364.0-mut1652.' }),

  q: z.string().trim().min(1).max(100).optional().openapi({ description: 'MUT-1988: search the full history. Matches the title, notes, the vendor as typed, the linked supplier\'s name and aliases (case-insensitive, any script, diacritics ignored for suppliers), or an amount equal to the expense (typed with or without separators, Western or Arabic-Indic digits). `%` and `_` are literal. Combines with every other filter. Since 1.434.0-mut1988.' }),
  paidWith: repeatable(PaidWithSchema).openapi({ description: 'MUT-1988: how it was paid; repeat the parameter for several (any of them). Since 1.434.0-mut1988.' }),
  vendorId: uuid.optional().openapi({ description: 'MUT-1988: only this supplier\'s expenses. Since 1.434.0-mut1988.' }),
  paymentAccountId: uuid.optional().openapi({ description: 'MUT-2252: only expenses paid from this card or bank account (archived ones too). Since 1.495.0-mut2252.' }),
  ...amountRangeQuery,
  count: countOnlyQuery,
});

export const ExpenseIdParamSchema = z.object({ expenseId: uuid });

export const ExpenseDecisionRequestSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    /** Required to reject; ignored on approve. */
    reason: z.string().max(500).optional(),
  })
  .openapi('ExpenseDecisionRequest');

export const FirmApprovalRequestSchema = z.object({ requireApproval: z.boolean() }).openapi('FirmApprovalRequest');
export const FirmApprovalSchema = z.object({ requireApproval: z.boolean() }).openapi('FirmApproval');
/** MUT-2525: names only. */
export const FirmApproversSchema = z.object({ items: z.array(z.object({ name: z.string() }).strict()) }).openapi('FirmApprovers');
export const ExpenseReceiptParamSchema = z.object({ expenseId: uuid, receiptId: uuid });

const conversionNotes = z.string().max(4000);

/** MUT-161: a logged currency conversion. MUT-194 (ADR-075): versioned like Expense, edited with If-Match. */
export const ConversionSchema = z
  .object({
    id: uuid,
    occurredOn: IsoDateSchema,
    /** The source leg. */
    amount: AmountSchema,
    currency: CurrencySchema,
    /** The destination leg. Never equal to `currency`. */
    toAmount: AmountSchema,
    toCurrency: CurrencySchema,
    notes: z.string().nullable(),
    createdByUserId: uuid.nullable().openapi({ description: 'Null once that person has deleted their account (MUT-333, a former member); nullable since 1.67.0-mut333.' }),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('Conversion');

export const ConversionPageSchema = z.object({ items: z.array(ConversionSchema), nextCursor: z.string().nullable() }).openapi('ConversionPage');

export const CreateConversionRequestSchema = z
  .object({
    occurredOn: PastMoneyDateSchema,
    amount: AmountSchema.openapi({ description: 'Greater than zero, in the currency\'s fractional digits' }),
    currency: CurrencySchema,
    toAmount: AmountSchema.openapi({ description: 'Greater than zero, in toCurrency\'s fractional digits' }),
    toCurrency: CurrencySchema,
    notes: conversionNotes.optional(),
  })
  .strict()
  .openapi('CreateConversionRequest');

/**
 * MUT-194: every field optional; null clears the notes. A currency must come with its own amount
 * (422 AMOUNT_REQUIRED): a leg's fractional digits follow its currency, so a currency alone would rescale it.
 */
export const UpdateConversionRequestSchema = z
  .object({
    occurredOn: PastMoneyDatePatchSchema.optional(),
    amount: AmountSchema.optional().openapi({ description: 'In the merged currency\'s fractional digits (the body\'s `currency`, else the row\'s)' }),
    currency: CurrencySchema.optional().openapi({ description: 'Only together with `amount`' }),
    toAmount: AmountSchema.optional().openapi({ description: 'In the merged toCurrency\'s fractional digits' }),
    toCurrency: CurrencySchema.optional().openapi({ description: 'Only together with `toAmount`; must differ from the merged `currency`' }),
    notes: conversionNotes.nullable().optional(),
  })
  .strict()
  .openapi('UpdateConversionRequest');

export const ListConversionsQuerySchema = z.object({
  ...pageQuery,
  anchor: uuid.optional().openapi({ description: 'Start the page at this conversion, inclusive (MUT-91). Filters still apply. Not with `cursor`.' }),
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive' }),
  to: IsoDateSchema.optional().openapi({ description: 'Inclusive' }),
  currency: CurrencySchema.optional().openapi({ description: 'Matches either leg' }),
});

export const ConversionIdParamSchema = z.object({ conversionId: uuid });

export const CreateReceiptUploadRequestSchema = z
  .object({ filename: z.string().min(1).max(200), mimeType: AttachmentMimeTypeSchema, sizeBytes: z.number().int().min(1).max(10 * 1024 * 1024) })
  .strict()
  .openapi('CreateReceiptUploadRequest');

/** A short-lived signed PUT: send the bytes to `url` with `headers`, before `expiresAt`. */
export const SignedUploadSchema = z
  .object({ url: z.string().url(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()), expiresAt: z.string().datetime() })
  .openapi('SignedUpload');

export const CreateReceiptUploadResponseSchema = z
  .object({
    receipt: ExpenseReceiptSchema,
    upload: SignedUploadSchema,
  })
  .openapi('CreateReceiptUploadResponse');

// ---- MUT-255: the receipts library ----

export const ReceiptIdParamSchema = z.object({ receiptId: uuid });

export const CreateLibraryReceiptUploadRequestSchema = CreateReceiptUploadRequestSchema.extend({
  suggested: ReceiptSuggestionSchema.optional().openapi({ description: 'What the device already read, when it read before uploading' }),
  batchId: z.string().uuid().optional().openapi({ description: 'MUT-1092: one uuid per upload batch (a multi-drop, a scan batch, a multi-share); every receipt of the batch carries the same one. Since 1.245.0-mut1092.' }),
  capture: ReceiptCaptureSchema.optional().openapi({ description: "MUT-441: 'scanned' from the phone's Scan (already cropped and cleaned, so the server's reader only normalises it); 'photo' (the default) for anything else. Since 1.84.0-mut441." }),
})
  .strict()
  .openapi('CreateLibraryReceiptUploadRequest');

/** MUT-1335: the library's orders; absent = newest upload first. */
export const ReceiptSortSchema = z.enum(['invoice_desc', 'invoice_asc']).openapi('ReceiptSort');

/**
 * MUT-1335 (ADR-463): the library's filter, shared by the list and the zip of "all matching" (MUT-1336). Every field
 * optional and combinable. The invoice date is the filed expense's or bill's date, else the date read from the receipt.
 */
export const ReceiptListFilterSchema = z.object({
  filingStatus: ReceiptFilingStatusSchema.optional(),
  uploadedFrom: IsoDateSchema.optional().openapi({ description: 'MUT-1335: inclusive, on the upload day (receivedOn). Since 1.320.0-mut1335.' }),
  uploadedTo: IsoDateSchema.optional().openapi({ description: 'MUT-1335: inclusive, on the upload day (receivedOn). Since 1.320.0-mut1335.' }),
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive, on the upload day (receivedOn). Deprecated alias of uploadedFrom.', deprecated: true }),
  to: IsoDateSchema.optional().openapi({ description: 'Inclusive, on the upload day (receivedOn). Deprecated alias of uploadedTo.', deprecated: true }),
  invoiceFrom: IsoDateSchema.optional().openapi({ description: 'MUT-1335: inclusive, on the invoice date; receipts with no invoice date are left out. Since 1.320.0-mut1335.' }),
  invoiceTo: IsoDateSchema.optional().openapi({ description: 'MUT-1335: inclusive, on the invoice date; receipts with no invoice date are left out. Since 1.320.0-mut1335.' }),
  invoice: z.literal('none').optional().openapi({ description: 'MUT-1335: only receipts with no invoice date yet. Not with invoiceFrom/invoiceTo. Since 1.320.0-mut1335.' }),
});

const receiptZipIds = z
  .array(uuid)
  .min(1)
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length, { message: 'ids must be unique' })
  .openapi({ description: 'MUT-1336: the receipts to zip: 1–200 ids, no repeats.' });

export const ReceiptZipTicketRequestSchema = z
  .union([
    z.object({ ids: receiptZipIds }).strict(),
    z.object({ filter: ReceiptListFilterSchema.strict().openapi({ description: 'MUT-1336: every receipt the library lists under these filters (the same fields as GET /v1/receipts, minus paging and sort).' }) }).strict(),
  ])
  .openapi('ReceiptZipTicketRequest');

export const ReceiptZipTicketSchema = z
  .object({
    ticket: z.string(),
    expiresAt: z.string().datetime(),
    count: z.number().int().openapi({ description: 'Files the zip will hold.' }),
    skipped: z.number().int().openapi({ description: 'Matching receipts left out because they are not scanned clean yet.' }),
    bytes: z.number().int(),
  })
  .openapi('ReceiptZipTicket');

export const ListReceiptsQuerySchema = z.object({
  ...pageQuery,
  ...ReceiptListFilterSchema.shape,
  sort: ReceiptSortSchema.optional().openapi({ description: 'MUT-1335: by invoice date, receipts with none last; absent = newest upload first. A cursor works only with the sort it came from. Since 1.320.0-mut1335.' }),
});

/** MUT-258: what a library row shows of the expense a FILED receipt sits on. */
export const LinkedExpenseSummarySchema = z
  .object({
    vendor: z.string().nullable(),
    title: z.string().nullable(),
    /** The original amount, in `currency`, formatted as `Expense.amount` is. */
    amount: AmountSchema,
    currency: CurrencySchema,
    occurredOn: IsoDateSchema,
    categoryId: uuid.nullable(),
  })
  .openapi('LinkedExpenseSummary');

export const ReceiptListItemSchema = ExpenseReceiptSchema.extend({
  ...receiptChecks,
  suggest: z.enum(['BILL']).nullable().optional().openapi({ description: "MUT-2029: on a business profile, a To-review scan read as a supplier's bill or tax invoice with no payment proof is offered as To pay (file it as a bill); null otherwise. Absent on a personal profile. Since 1.440.0-mut2029." }),
  expense: LinkedExpenseSummarySchema.nullable().openapi({ description: "MUT-258: a FILED receipt's live expense; null To review, and null when that expense was deleted" }),
  hasThumbnail: z.boolean().openapi({ description: 'MUT-1332: a server-made preview exists (GET …/download?variant=thumbnail). Since 1.321.0-mut1332.' }),
  invoiceOn: IsoDateSchema.nullable().openapi({ description: "MUT-1335: the invoice date: the filed expense's or bill's date, else the date read from the receipt, else null. Since 1.320.0-mut1335." }),
  openInquiry: OpenInquirySchema.optional(),
}).openapi('ReceiptListItem');

export const ReceiptPageSchema = z
  .object({
    items: z.array(ReceiptListItemSchema),
    nextCursor: z.string().nullable(),
    matchingCount: z.number().int().min(0).optional().openapi({ description: 'MUT-1335: how many receipts match the filters; on the first page only (no cursor). Since 1.320.0-mut1335.' }),
  })
  .openapi('ReceiptPage');

/** MUT-260 (D3): `inline` for the portal's PDF preview; the default `attachment` keeps every existing caller unchanged. */
export const ReceiptDownloadQuerySchema = z.object({
  disposition: z.enum(['attachment', 'inline']).default('attachment').openapi({ description: 'How the signed URL serves the file: `attachment` (default) saves it; `inline` displays it (the portal\'s PDF preview). Since 1.71.0-mut260.' }),
  variant: z.enum(['original', 'thumbnail']).default('original').openapi({ description: 'MUT-1332: `thumbnail` signs the server-made WebP preview (always inline; 404 THUMBNAIL_UNAVAILABLE while `hasThumbnail` is false). Since 1.321.0-mut1332.' }),
});

/** MUT-1332: a receipt's download also serves its WebP thumbnail. */
export const ReceiptDownloadSchema = AttachmentDownloadSchema.extend({
  mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']).openapi({ description: 'The stored type; `image/webp` for `variant=thumbnail` (since 1.321.0-mut1332).' }),
}).openapi('ReceiptDownload');
export const ReceiptCountsSchema = z.object({ toReview: z.number().int(), filed: z.number().int() }).openapi('ReceiptCounts', { description: 'READY receipts in the library, per filing status' });

export const ApproveReceiptRequestSchema = CreateExpenseRequestSchema.extend({
  suggested: ReceiptSuggestionSchema.optional().openapi({ description: 'What the reader suggested, when it read at review time; fills only the fields the stored suggestion lacks (since 1.84.0-mut441, MUT-441 R7)' }),
  fileWith: z
    .array(uuid)
    .min(1)
    .max(9)
    .optional()
    .openapi({
      description:
        "MUT-1219: the other documents of this receipt's payment, as an OPEN books-check R2 finding names them with no expense to file onto (`actionArgs.expenseId` null): every one of them, filed onto the new expense in the same transaction, and the finding APPLIED (its Undo unfiles them; the approve stays). " +
        '422 VALIDATION_FAILED (reason NOT_IN_PAIR) for receipts no such finding names together with this one; 409 BOOKS_CHECK_STALE when they changed since the check; 403 PLAN_REQUIRED without the full books check. Since 1.310.0-mut1219.',
    }),
})
  .strict()
  .openapi('ApproveReceiptRequest');

export const ApproveReceiptResponseSchema = z
  .object({
    expense: ExpenseSchema,
    receipt: ExpenseReceiptSchema,
    firstEmailApproval: z.boolean().openapi({ description: 'MUT-1142: true exactly once per account: on the first approved receipt that came by email. False on every other approval. A replay with the same Idempotency-Key answers the same value. Since 1.268.0-mut1141.' }),
    filedWith: z.array(ExpenseReceiptSchema).optional().openapi({ description: 'MUT-1219: with `fileWith`, the other documents, now filed on the new expense. Since 1.310.0-mut1219.' }),
  })
  .openapi('ApproveReceiptResponse');

/** MUT-389: file a To-review receipt onto an expense that already exists. */
export const FileReceiptRequestSchema = z
  .object({
    expenseId: z.string().uuid(),
    suggested: ReceiptSuggestionSchema.optional().openapi({ description: 'What the reader suggested, when it read at review time; fills only the fields the stored suggestion lacks (since 1.84.0-mut441, MUT-441 R7)' }),
  })
  .strict()
  .openapi('FileReceiptRequest');

export const FileReceiptResponseSchema = z
  .object({ expense: ExpenseDetailSchema, receipt: ExpenseReceiptSchema })
  .openapi('FileReceiptResponse', { description: 'The expense with its READY receipts (the filed one among them), and the filed receipt' });

export const RefileReceiptRequestSchema = z
  .object({
    expenseId: z.string().uuid().nullable().openapi({ description: 'MUT-1328: the expense of this profile to file the receipt onto; null sends it back to To review.' }),
  })
  .strict()
  .openapi('RefileReceiptRequest');

export const MoveReceiptRequestSchema = z
  .object({ profileId: z.string().uuid().openapi({ description: 'Another profile of the person\'s, which they may write now' }) })
  .strict()
  .openapi('MoveReceiptRequest');

export const MoveReceiptResponseSchema = z
  .object({ receipt: ExpenseReceiptSchema, fromProfileId: z.string().uuid() })
  .openapi('MoveReceiptResponse', { description: 'The receipt on its new profile (same id), and the profile it left (since 1.91.0-mut503, MUT-503)' });

/** MUT-589 (ADR-255): moving a saved expense, with its receipts, to another profile. Since 1.109.0-mut589. */
export const ExpenseMoveChangeSchema = z
  .object({
    field: z.enum(['category', 'client', 'matter', 'vat', 'allocationNumber', 'groups']),
    from: z.string().nullable().openapi({ description: 'As the viewer reads it: a seeded category in their language, VAT as an amount in the expense\'s currency, groups joined with ", "' }),
    to: z.string().nullable().openapi({ description: 'null = cleared (or no category, no group)' }),
  })
  .openapi('ExpenseMoveChange', { description: 'One field a move changes. Listed in this order: category, client, matter, vat, allocationNumber, groups. Never the amount, currency, date, title, notes or typed vendor.' });

export const ExpenseMovePreviewQuerySchema = z.object({ profileId: z.string().uuid().openapi({ description: 'The profile to move to', param: { in: 'query', name: 'profileId' } }) });

export const ExpenseMovePreviewSchema = z
  .object({
    changes: z.array(ExpenseMoveChangeSchema),
    receiptCount: z.number().int().openapi({ description: 'READY receipts that move with it' }),
    expenseVersion: z.number().int().openapi({ description: 'Send as expectedVersion to the move' }),
  })
  .openapi('ExpenseMovePreview');

export const MoveExpenseRequestSchema = z
  .object({
    profileId: z.string().uuid().openapi({ description: 'Another profile of the person\'s, which they may write now' }),
    expectedVersion: z.number().int().min(1).openapi({ description: 'The preview\'s expenseVersion' }),
  })
  .strict()
  .openapi('MoveExpenseRequest');

export const MoveExpenseResponseSchema = z
  .object({ expense: ExpenseDetailSchema, fromProfileId: z.string().uuid(), changes: z.array(ExpenseMoveChangeSchema).openapi({ description: 'The changes applied (they can differ from the preview\'s if the target changed in between)' }) })
  .openapi('MoveExpenseResponse', { description: 'The expense on its new profile (same id) with its receipts, the profile it left, and what changed' });

const fieldEditRate = z.object({ suggested: z.number().int(), edited: z.number().int() });
const fieldEditRates = z.object({ date: fieldEditRate, amount: fieldEditRate, currency: fieldEditRate, vendor: fieldEditRate });

export const ReceiptEditRatesQuerySchema = z.object({
  from: IsoDateSchema.openapi({ description: 'Inclusive, UTC day of approval' }),
  to: IsoDateSchema.openapi({ description: 'Inclusive, UTC day of approval' }),
});

export const ReceiptEditRatesSchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    approved: z.number().int(),
    fields: fieldEditRates,
    amountAndDate: z.object({ suggested: z.number().int(), unedited: z.number().int() }),
    bySource: z
      .object({ qr: fieldEditRates, 'pdf-text': fieldEditRates, ocr: fieldEditRates, vendor: fieldEditRates, ai: fieldEditRates, fingerprint: fieldEditRates, rules: fieldEditRates })
      .openapi({ description: 'MUT-1009: the same per-field rates split by the source that suggested the field (additive since 1.233.0-mut1009).' }),
    recheck: z
      .object({ replaced: fieldEditRate, agreed: fieldEditRate, aiEmpty: z.number().int() })
      .openapi({
        description:
          'MUT-1009: approved receipts whose low-confidence OCR total the AI re-checked. replaced: the AI total replaced OCR\'s; agreed: OCR\'s kept. `edited` counts those whose amount the person then changed; aiEmpty: the AI read no total (additive since 1.233.0-mut1009).',
      }),
  })
  .openapi('ReceiptEditRates', { description: 'MUT-255: how often people change what the receipt reader suggested. Counts only, across every profile.' });

const CATEGORY_SETUP_SINCE = 'Since 1.476.0-mut2136.';
const categoryGroupKey = z.enum(CATEGORY_GROUP_KEYS);
const CategoryGroupRefSchema = z
  .object({
    key: categoryGroupKey,
    order: z.number().int().openapi({ description: 'Display order of the group headers, 1 first; Other is always last.' }),
    name: z.string().openapi({ description: 'The group header in the request language.' }),
  })
  .openapi('CategoryGroupRef', { description: `MUT-2136 (ADR-648): the group a category shows under: the one a person chose, else its preset entry's, else Other. ${CATEGORY_SETUP_SINCE}` });
export const ExpenseCategorySchema = z
  .object({
    id: uuid,
    name: z.string().openapi({ description: 'MUT-464: a seeded category’s name in the request language (Accept-Language ar/en, else the account’s); a name a person typed, as typed.' }),
    presetKey: z.string().nullable().openapi({ description: 'MUT-464: the preset entry this category is (`other` for the automatic Other), or null for one a person named. Worked out from the name, never stored.' }),
    otherNames: z.array(z.string()).openapi({ description: 'MUT-2138: a seeded category’s names in the other languages (ar, en, he), so a picker finds it by any of them; empty for a name a person typed. Since 1.475.0-mut2136.' }),
    color: z.string().nullable(),
    archived: z.boolean(),
    group: CategoryGroupRefSchema,
    icon: z.string().openapi({ description: `MUT-2136: its group's icon key in the custom icon set. Clients show icons on group headers only. ${CATEGORY_SETUP_SINCE}` }),
    expenseCount: z.number().int().optional().openapi({ description: 'MUT-964: live expenses with this category (a submitter counts their own). Only on GET /v1/expense-categories. Since 1.230.0-mut964.' }),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('ExpenseCategory');
export const ExpenseCategoryListSchema = z.object({ items: z.array(ExpenseCategorySchema) }).openapi('ExpenseCategoryList');
export const ListExpenseCategoriesQuerySchema = z.object({ includeArchived: z.enum(['true', 'false']).optional() });
export const ExpenseCategoryIdParamSchema = z.object({ categoryId: uuid });
export const CreateExpenseCategoryRequestSchema = z
  .object({ name: categoryName, color: hexColor.optional(), groupKey: categoryGroupKey.optional().openapi({ description: `MUT-2136: the group the person put it under (New category's Under). Absent = the preset entry's, else Other. ${CATEGORY_SETUP_SINCE}` }) })
  .strict()
  .openapi('CreateExpenseCategoryRequest');

const presetKeyList = z.array(z.string().min(1).max(60)).max(60);
const categoryIdList = z.array(uuid).max(100);
const OfferEntrySchema = z
  .object({ presetKey: z.string(), name: z.string().openapi({ description: 'In the request language.' }), group: CategoryGroupRefSchema, categoryId: uuid.nullable().openapi({ description: 'The archived (restore) or live (off) row; null for an entry to add.' }) })
  .openapi('CategoryOfferEntry');
export const CategoryOffersSchema = z
  .object({
    groups: z.array(z.object({ key: categoryGroupKey, kind: z.enum(['general', 'specific']), order: z.number().int(), name: z.string(), icon: z.string() })).openapi({ description: 'Every group in display order, with its header icon.' }),
    templates: z.array(
      z.object({
        key: z.enum(TEMPLATE_KEYS),
        name: z.string().openapi({ description: 'In the request language.' }),
        add: z.array(OfferEntrySchema).openapi({ description: 'Entries the profile has in no language, live or archived.' }),
        restore: z.array(OfferEntrySchema).openapi({ description: 'Entries the profile has only archived.' }),
        off: z.array(OfferEntrySchema).openapi({ description: 'Live entries that don\'t fit this template and no expense uses: offered for archiving.' }),
      }),
    ),
    reviewedAt: z.string().datetime().nullable().openapi({ description: 'When the person finished the categories review on this profile; null = not yet.' }),
  })
  .openapi('CategoryOffers', { description: `MUT-2136 (ADR-648): what each template would change on this profile. Nothing changes until a write. ${CATEGORY_SETUP_SINCE}` });
export const ApplyCategoryOffersRequestSchema = z
  .object({ entries: presetKeyList.min(1).openapi({ description: 'Preset keys from an offer: each is added in the request language, restored when archived, skipped when it now exists.' }) })
  .strict()
  .openapi('ApplyCategoryOffersRequest');
export const ReviewCategoriesRequestSchema = z
  .object({
    outcome: z.enum(['done', 'skipped']),
    add: presetKeyList.default([]),
    archive: categoryIdList.default([]).openapi({ description: 'Archived, never deleted: expenses keep the category.' }),
    restore: categoryIdList.default([]),
  })
  .strict()
  .openapi('ReviewCategoriesRequest');
export const CategoryChangesSchema = z
  .object({
    added: z.array(ExpenseCategorySchema),
    restored: z.array(ExpenseCategorySchema),
    archived: z.array(ExpenseCategorySchema),
    reviewedAt: z.string().datetime().nullable(),
  })
  .openapi('CategoryChanges', { description: `MUT-2136: the rows one offers/apply or review write changed, and the profile's review stamp. ${CATEGORY_SETUP_SINCE}` });
export const UpdateExpenseCategoryRequestSchema = z
  .object({ name: categoryName.optional(), color: hexColor.nullable().optional(), archived: z.boolean().optional() })
  .strict()
  .openapi('UpdateExpenseCategoryRequest');

const expenseBucket = { total: AmountSchema, count: z.number().int() };
export const ExpenseSummaryQuerySchema = z.object({
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive; defaults to the first of this month in the organization timezone' }),
  to: IsoDateSchema.optional().openapi({ description: 'Inclusive; defaults to the last of this month' }),
  customerId: z.string().uuid().optional().openapi({ description: 'MUT-717: only this client’s expenses, so Malafat reads a client’s costs per currency' }),
  projectId: z.string().uuid().optional().openapi({ description: 'MUT-717: only this matter’s expenses' }),
  vendorId: z.string().uuid().optional().openapi({ description: 'MUT-2539: only this supplier’s expenses. Since 1.594.0-mut2539.' }),
  categoryId: z.string().uuid().optional().openapi({ description: 'MUT-2539: only this category’s expenses. Since 1.594.0-mut2539.' }),
});
export const ExpenseSummarySchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    currencies: z.array(
      z.object({
        currency: CurrencySchema,
        ...expenseBucket,
        byCategory: z.array(z.object({ categoryId: uuid.nullable(), ...expenseBucket })),
        byCustomer: z.array(z.object({ customerId: uuid.nullable(), ...expenseBucket })),
      }),
    ),
  })
  .openapi('ExpenseSummary');

// ---- MUT-175: activity summary (portal Reports) -------------------------------

export const ACTIVITY_BUCKETS = ['day', 'month'] as const;
/** The longest range one activity request may cover (Year plus a straddling week). */
export const ACTIVITY_RANGE_MAX_MONTHS = 13;

export const ActivitySummaryQuerySchema = z.object({
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive; defaults to the first of this month in the organization timezone. A real calendar date no more than about eleven years back (422 DATE_INVALID)' }),
  to: IsoDateSchema.optional().openapi({ description: `Inclusive; defaults to the last of this month; a real date at most ten years ahead (422 DATE_INVALID); not before from (422 END_BEFORE_START) and within the ${ACTIVITY_RANGE_MAX_MONTHS} calendar months starting with from's month (422 RANGE_TOO_LONG)` }),
  bucket: z.enum(ACTIVITY_BUCKETS).default('day').openapi({ description: 'One bucket per day, or per calendar month (starting on the 1st)' }),
});
const currencyFlow = { currency: CurrencySchema, received: AmountSchema, spent: AmountSchema };
const currencyActivity = z.object({
  ...currencyFlow,
  byCategory: z.array(z.object({ categoryId: uuid.nullable(), ...expenseBucket })),
  byCustomer: z.array(z.object({ customerId: uuid.nullable(), ...expenseBucket })).openapi({ description: 'Received per client, largest first; null = no client, last' }),
});
const daysToPaid = { median: z.number().int(), n: z.number().int() };
/** MUT-660 (ADR-270): one currency's received money, split. */
export const InvoiceSplitRowSchema = z.object({ currency: CurrencySchema, invoiceIncome: AmountSchema, notForInvoice: AmountSchema, all: AmountSchema }).openapi('InvoiceSplitRow');

export const ActivitySummarySchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    bucket: z.enum(ACTIVITY_BUCKETS),
    asOf: IsoDateSchema.openapi({ description: "The organization's today" }),
    dataSince: IsoDateSchema.nullable().openapi({ description: 'The earliest POSTED payment or expense in the read window: from (or the first of the 12 months ending with to’s month, if earlier) through the last day of to’s month; null when none' }),
    earlierData: z.boolean().openapi({ description: 'Whether payments or expenses exist before the read window starts' }),
    buckets: z.array(z.object({ start: IsoDateSchema, currencies: z.array(z.object(currencyFlow)) })).openapi({ description: 'Zero-filled across from–to; every bucket lists every currency of the period' }),
    currencies: z.array(currencyActivity),
    history: z.array(z.object({ month: IsoMonthSchema, currencies: z.array(currencyActivity) })).openapi({ description: 'The 12 calendar months ending with to’s month, whole months (rows after to in its month count here, not in the period)' }),
    daysToPaid: z
      .object({
        overall: z.object(daysToPaid).nullable(),
        byCustomer: z.array(z.object({ customerId: uuid, ...daysToPaid })),
        samples: z.array(z.number().int()).openapi({ description: 'Each counted entry’s days, ascending; no ids or amounts. Lets a caller combine profiles into one median' }),
      })
      .openapi({ description: 'Days from an Owed entry’s date to its last payment read in the window, over entries paid in full (settled, not closed by a credit). The median, with n; null (or no row) below 3 entries' }),
    writtenOff: z
      .array(z.object({ currency: CurrencySchema, amount: AmountSchema, count: z.number().int() }))
      .optional()
      .openapi({ description: 'MUT-1662: owed income written off on a day in from–to, per currency (never summed across currencies); not received money and not an expense. Absent when none. Since 1.413.0-mut1662.' }),
    invoiceSplit: z.array(InvoiceSplitRowSchema).optional().openapi({ description: 'MUT-660: invoicing profiles only. The period’s received money split into Invoice income and Not for invoice, per currency; all = their sum = received' }),
  })
  .openapi('ActivitySummary');

// ---- MUT-483: a period's billed, received and credited (ADR-227) ----------------

export const PeriodSummaryQuerySchema = z.object({
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive; defaults to the first of this month in the organization timezone. A real calendar date no more than about eleven years back (422 DATE_INVALID)' }),
  to: IsoDateSchema.optional().openapi({
    description: `Inclusive; defaults to the last day of this month (not today, so lines dated later this month count). A real date at most ten years ahead (422 DATE_INVALID); not before from (422 END_BEFORE_START) and within the ${ACTIVITY_RANGE_MAX_MONTHS} calendar months starting with from's month (422 RANGE_TOO_LONG)`,
  }),
  currency: CurrencySchema.optional().openapi({ description: 'One block for this currency, all zeros if it has nothing. Omitted: a block per currency with a line in the period or a balance at either end.' }),
});

/** MUT-1322 (ADR-705): the withholding tax report's range. */
export const WithholdingSummaryQuerySchema = z.object({
  from: IsoDateSchema.optional().openapi({ description: 'Inclusive; defaults to 1 January of this year (organization timezone). A real date (422 DATE_INVALID).' }),
  to: IsoDateSchema.optional().openapi({ description: `Inclusive; defaults to 31 December of from's year. Not before from (422 END_BEFORE_START); within ${ACTIVITY_RANGE_MAX_MONTHS} calendar months of from's month (422 RANGE_TOO_LONG).` }),
});

export const WithholdingSummarySchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    rows: z.array(
      z.object({
        customerId: uuid.nullable(),
        customerName: z.string().nullable().openapi({ description: 'The client\'s name now; null with no client.' }),
        currency: CurrencySchema,
        withheld: AmountSchema.openapi({ description: 'What the client withheld at source over the range.' }),
        settled: AmountSchema.openapi({ description: 'The gross those payments settled (withheld included).' }),
        payments: z.number().int(),
        items: z
          .array(z.object({ paymentId: uuid, number: z.string(), receivedOn: IsoDateSchema, method: PaymentMethodSchema, amount: AmountSchema, withheld: AmountSchema }))
          .optional()
          .openapi({ description: 'MUT-2763: the payments behind the row, newest first; `amount` is the whole payment, withheld included. Always sent since 1.690.0-mut2763.' }),
      }),
    ),
    totals: z
      .array(z.object({ currency: CurrencySchema, withheld: AmountSchema, settled: AmountSchema }))
      .optional()
      .openapi({ description: 'MUT-2763: each currency\'s total, the sum of its rows; never added across currencies. Always sent since 1.690.0-mut2763.' }),
  })
  .openapi('WithholdingSummary', { description: 'MUT-1322 (ADR-705): withholding tax (ניכוי במקור) per client and currency, from the POSTED payments dated in the range; for the annual return. Since 1.501.0-mut1322.' });

const signedAmount = (description: string) => AmountSchema.openapi({ description });

export const PeriodCurrencyTotalsSchema = z
  .object({
    currency: CurrencySchema,
    openingBalance: signedAmount('What clients owed at the start of `from`, net of money received and not yet applied: the statement balance of every client, plus payments with no client. May be negative.'),
    billed: signedAmount('Gross of the CHARGE lines dated in the period (postingDate).'),
    credited: signedAmount('CREDIT lines dated in the period (effectiveDate).'),
    received: signedAmount('payments − reversals − refunds; may be negative when an earlier payment was reversed or refunded in the period.'),
    payments: signedAmount('PAYMENT lines dated in the period (receivedOn).'),
    reversals: signedAmount("PAYMENT_REVERSAL lines dated in the period (the reversal's day in the organization timezone): a bounce, an owner's reversal, the original of a corrected payment."),
    refunds: signedAmount('MUT-643 (since 1.137.0-mut643): REFUND lines dated in the period (refundedOn): money credit notes gave back. Never in reversals.'),
    change: signedAmount('closingBalance − openingBalance = billed − received − credited.'),
    closingBalance: signedAmount('What clients owed at the end of `to`, on the same terms as openingBalance.'),
  })
  .openapi('PeriodCurrencyTotals');

export const PeriodSummarySchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    asOf: IsoDateSchema.openapi({ description: "Today in the organization timezone: what an Owed dated ahead is measured against, and when the figures were read." }),
    timezone: z.string().openapi({ description: 'The organization timezone the day boundaries are in.' }),
    currencies: z.array(PeriodCurrencyTotalsSchema),
  })
  .openapi('PeriodSummary');

// ---- MUT-447: the Reports verdict across a person's profiles (ADR-204) ---------------

export const VerdictQuerySchema = z.object({
  from: IsoDateSchema.optional().openapi({ description: "Inclusive; defaults to the first of this month in the base profile's timezone (R4: the oldest personal profile, else the oldest included one). The same date rules and errors as GET /v1/summaries/activity" }),
  to: IsoDateSchema.optional().openapi({ description: `Inclusive; defaults to the last of this month; not before from (422 END_BEFORE_START) and within the ${ACTIVITY_RANGE_MAX_MONTHS} calendar months starting with from's month (422 RANGE_TOO_LONG)` }),
});
const flowStrings = { received: AmountSchema, spent: AmountSchema, net: AmountSchema };
const owedBlock = z.object({ currency: CurrencySchema, outstanding: AmountSchema, overdue: AmountSchema });
const owedSchema = { currencies: z.array(owedBlock), overdueCount: z.number().int().openapi({ description: 'Open entries past their due date' }) };
/** Why a held profile is not in the verdict: locked by billing, or it failed to read (reported server-side). */
export const VERDICT_UNAVAILABLE_CODES = ['SUBSCRIPTION_LAPSED', 'INTERNAL'] as const;
export type VerdictUnavailableCode = (typeof VERDICT_UNAVAILABLE_CODES)[number];
export const VerdictSchema = z
  .object({
    from: IsoDateSchema,
    to: IsoDateSchema,
    asOf: IsoDateSchema.openapi({ description: "Today in the base profile's timezone" }),
    base: CurrencySchema.openapi({ description: 'The currency converted figures are in: the oldest personal profile’s default, else the oldest included profile’s (R4)' }),
    rates: z
      .object({ date: IsoDateSchema, source: z.enum(['live', 'stale']) })
      .nullable()
      .openapi({ description: 'The ECB reference day the converted figures used; null when no rates were available (every converted figure that needs one is then null)' }),
    profiles: z.array(
      z.object({
        profileId: uuid,
        name: z.string(),
        kind: z.enum(VERDICT_PROFILE_KINDS).openapi({ description: 'A BUSINESS line shows net; a PERSONAL line is shown as spent (+ came in). FIRM is no longer sent (MUT-960) and reads as BUSINESS.' }),
        shared: z.boolean().openapi({ description: 'More than one owner; its whole net counts in the total (R6)' }),
        currencies: z.array(z.object({ currency: CurrencySchema, ...flowStrings })),
        converted: z.object(flowStrings).nullable(),
        history: z
          .array(z.object({ month: IsoMonthSchema, currencies: z.array(z.object(currencyFlow)) }))
          .openapi({ description: 'The 12 calendar months ending with to’s month: received and spent per currency (clients and categories are GET /v1/summaries/activity’s)' }),
        owed: z.object(owedSchema),
        omittedCurrencies: z
          .array(z.string())
          .openapi({ description: 'Currency codes this API no longer supports (MUT-388) found on this profile’s records: those rows are left out of every figure. Usually empty' }),
      }),
    ),
    total: z.object({
      label: z.enum(VERDICT_TOTAL_LABELS).openapi({ description: 'kept when a personal profile is included; businessNet otherwise' }),
      currencies: z.array(z.object({ currency: CurrencySchema, net: AmountSchema })).openapi({ description: 'Σ received − spent across every included profile, per currency (never summed across currencies)' }),
      converted: AmountSchema.nullable().openapi({ description: 'The same in base at one rate set; null when a currency has no rate' }),
      inCurrencyOnly: CurrencySchema.nullable().openapi({ description: 'When converted is null: the currency with the most records, to show on its own' }),
      sharedInFull: z.boolean(),
      partial: z.boolean().openapi({ description: 'A held profile is in `unavailable`: the totals cover the rest, and usual is null' }),
    }),
    usual: AmountSchema.nullable().openapi({ description: 'Median kept over the up to 6 months before a calendar-month period in which every included profile was complete; null for weeks, years, fewer than 3 such months or missing rates' }),
    owed: z.object({ ...owedSchema, converted: AmountSchema.nullable() }),
    unavailable: z.array(z.object({ profileId: uuid, name: z.string(), code: z.enum(VERDICT_UNAVAILABLE_CODES) })).openapi({ description: 'Profiles left out: locked by billing (SUBSCRIPTION_LAPSED) or that failed to read (INTERNAL)' }),
  })
  .openapi('Verdict');

// ---- MUT-267: expense groups (ADR-094) -----------------------------------------

const groupName = z.string().trim().max(GROUP_NAME_MAX);
const groupNotes = z.string().max(4000);
const groupDate = IsoDateSchema.openapi({ description: `Calendar date in the organization timezone, YYYY-MM-DD. Not more than ten years (${DAYS_IN_PAST_LIMIT} days) before the organization's today nor ten years (${DAYS_IN_FUTURE_LIMIT} days) after it: 422 DATE_INVALID with details.bound past or future.` });
const currencyTotal = z.object({ currency: CurrencySchema, ...expenseBucket });

export const ExpenseGroupSchema = z
  .object({
    id: uuid,
    name: z.string(),
    startOn: IsoDateSchema,
    /** Null = still going. */
    endOn: IsoDateSchema.nullable(),
    /** The last day the group collects: endOn, or a year after startOn while still going (R6). */
    windowEnd: IsoDateSchema,
    notes: z.string().nullable(),
    /** Members per currency, never summed across currencies (ADR-004). */
    currencies: z.array(currencyTotal),
    memberCount: z.number().int(),
    createdByUserId: uuid.nullable().openapi({ description: 'Null once that person has deleted their account (MUT-333, a former member); nullable since 1.67.0-mut333.' }),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('ExpenseGroup', { description: 'An event (formerly a group, MUT-2470).' });

export const ExpenseGroupDetailSchema = ExpenseGroupSchema.extend({
  /** Left-out expenses dated inside the window (design review 22A). */
  excludedCount: z.number().int(),
}).openapi('ExpenseGroupDetail', { description: 'An event (formerly a group, MUT-2470).' });

export const ExpenseGroupListSchema = z.object({ items: z.array(ExpenseGroupSchema) }).openapi('ExpenseGroupList', { description: 'An event (formerly a group, MUT-2470).' });

export const ListExpenseGroupsQuerySchema = z.object({
  expenseId: uuid.optional().openapi({ description: 'Only the groups this expense belongs to (dated in the window and not left out, or kept)' }),
});

export const CreateExpenseGroupRequestSchema = z
  .object({
    name: groupName.openapi({ description: `Trimmed; 1–${GROUP_NAME_MAX} characters (422 NAME_REQUIRED when blank)` }),
    startOn: groupDate,
    endOn: groupDate.optional().openapi({ description: `Absent = still going. Not before startOn (END_BEFORE_START); at most ${MAX_GROUP_SPAN_DAYS} days including both ends (GROUP_RANGE_TOO_LONG)` }),
    notes: groupNotes.optional(),
  })
  .strict()
  .openapi('CreateExpenseGroupRequest', { description: 'An event (formerly a group, MUT-2470).' });

export const UpdateExpenseGroupRequestSchema = z
  .object({
    name: groupName.optional(),
    startOn: groupDate.optional(),
    endOn: groupDate.nullable().optional().openapi({ description: 'null = still going. The merged range is checked' }),
    notes: groupNotes.nullable().optional(),
  })
  .strict()
  .openapi('UpdateExpenseGroupRequest', { description: 'An event (formerly a group, MUT-2470).' });

export const ExpenseGroupIdParamSchema = z.object({ groupId: uuid });
export const ExpenseGroupExpenseParamSchema = z.object({ groupId: uuid, expenseId: uuid });

export const ExpenseGroupOverrideModeSchema = z.enum(['excluded', 'included']).openapi('ExpenseGroupOverrideMode');
export const SetExpenseGroupOverrideRequestSchema = z.object({ mode: ExpenseGroupOverrideModeSchema }).strict().openapi('SetExpenseGroupOverrideRequest');
export const ExpenseGroupOverrideSchema = z
  .object({ groupId: uuid, expenseId: uuid, mode: ExpenseGroupOverrideModeSchema, updatedAt: z.string().datetime() })
  .openapi('ExpenseGroupOverride', { description: 'An event (formerly a group, MUT-2470).' });

export const ExpenseGroupSummarySchema = z
  .object({
    groupId: uuid,
    /** The zero-filled days (C2): a closed group's range, or an open group's start up to today, within its window. */
    seriesFrom: IsoDateSchema,
    seriesTo: IsoDateSchema,
    currencies: z.array(
      z.object({
        currency: CurrencySchema,
        ...expenseBucket,
        byCategory: z.array(z.object({ categoryId: uuid.nullable(), ...expenseBucket })),
        byCustomer: z.array(z.object({ customerId: uuid.nullable(), ...expenseBucket })),
        /** Every series day, plus a sparse bucket for each member dated outside it, so the buckets sum to the total (6A). */
        byDay: z.array(z.object({ date: IsoDateSchema, position: z.enum(['before', 'in', 'after']), ...expenseBucket })),
      }),
    ),
  })
  .openapi('ExpenseGroupSummary', { description: 'An event (formerly a group, MUT-2470).' });

// ---- MUT-66: the unsorted inbox ---------------------------------------------

export const InboxEntryKindSchema = z.enum(['income', 'expense']).openapi('InboxEntryKind');

const inboxNote = z.string().max(2000);

export const InboxEntrySchema = z
  .object({
    id: uuid,
    kind: InboxEntryKindSchema,
    /** The original amount, in `currency`; never converted, here or in the record it becomes. */
    amount: AmountSchema,
    currency: CurrencySchema,
    occurredOn: IsoDateSchema,
    note: z.string().nullable(),
    /** Persisted here, unlike on an expense or income write: an entry can sit unfiled, and still shows how it arrived. */
    captureSource: StoredCaptureSourceSchema.nullable(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('InboxEntry');

export const InboxEntryPageSchema = z.object({ items: z.array(InboxEntrySchema), nextCursor: z.string().nullable() }).openapi('InboxEntryPage');

/** MUT-240: the Capture hub's Recent handle needs an exact count, not a full page. */
// ---- MUT-1489 (epic MUT-1402): To review, one read model over every intake source -----------------------------------

export const ReviewDirectionSchema = z.enum(['IN', 'OUT', 'UNKNOWN']).openapi('ReviewDirection');
export const ReviewKindSchema = z.enum(['RECEIPT', 'BILL', 'TAX_INVOICE', 'CREDIT_NOTE', 'INVOICE_COPY', 'CHEQUE', 'STATEMENT', 'BATCH', 'ENTRY', 'UNKNOWN']).openapi('ReviewKind');

export const ListReviewQuerySchema = z.object({
  ...pageQuery,
  direction: ReviewDirectionSchema.optional().openapi({ description: '`UNKNOWN` lists the rows whose direction is the thing they lack (`missing` has DIRECTION).' }),
  kind: ReviewKindSchema.optional(),
});

export const ReviewItemSchema = z
  .object({
    id: z.string().openapi({ description: '`<source>:<uuid>`: receipt, invoice, statement or inbox, then the record\'s id. Opaque to clients except as the key of route and confirm.' }),
    source: z.enum(['SCAN', 'UPLOAD', 'EMAIL', 'SHARE', 'POS', 'STATEMENT', 'CLAUDE', 'CAPTURE']),
    kind: ReviewKindSchema,
    direction: ReviewDirectionSchema,
    profileId: uuid.nullable().openapi({ description: 'Null for a person-level item (an unsorted entry): it shows in every profile the person can file in, missing PROFILE.' }),
    read: z.object({ party: z.string().nullable(), amountMinor: z.string().nullable(), currency: z.string().nullable(), date: IsoDateSchema.nullable() }).openapi({ description: 'What was read, each part nullable. Money in minor units of `currency` (ADR-004).' }),
    readState: z.enum(['READING', 'READ', 'FAILED']),
    missing: z.array(z.enum(['DIRECTION', 'PROFILE', 'AMOUNT', 'DATE', 'NUMBER', 'PARTY', 'PAID_HOW'])).openapi({ description: 'What the row lacks, in the order it shows it: the first is its one chip. Empty = the row confirms as it is.' }),
    alsoIn: z
      .object({ profileId: z.string().uuid().openapi({ description: 'Since 1.374.0-mut1363.' }), profileName: z.string() })
      .nullable()
      .openapi({ description: 'MUT-1363: another profile of the same person already holds this exact file (a receipt row; the oldest such profile). Name only, and only a profile the caller owns. Null when the file is not hashed yet, nothing matches, or the row is not a receipt. `profileId` since 1.374.0-mut1363.' }),
    rows: z.number().int().nonnegative().nullable().openapi({ description: 'A statement\'s or a batch\'s row count.' }),
    expiresOn: IsoDateSchema.nullable().openapi({ description: 'A statement read\'s last day; null for the rest.' }),
    arrivedAt: z.string().datetime(),
    opens: z.object({ kind: z.enum(['RECEIPT', 'INVOICE_COPY', 'STATEMENT', 'INBOX_ENTRY', 'EXPENSE']), id: uuid }).openapi({ description: 'The existing review the client opens for the row. EXPENSE (MUT-2236, since 1.503.0-mut2236): an expense an agent added, waiting for its person; it confirms through POST /v1/review/confirm and is deleted with DELETE /v1/expenses/{id}. A client that does not know EXPENSE can leave the row out.' }),
    documentKind: ReceiptDocumentKindSchema.nullable().openapi({ description: 'MUT-1421: what the reader or the person said a receipt is (null = not read: no kind chip). Correct it with PATCH /v1/receipts/{id}.' }),
    creditLeft: z.object({ amountMinor: z.string(), currency: z.string() }).nullable().optional().openapi({ description: 'MUT-1826: a credit note applied in part stays here with what is left on its credit (minor units of `currency`); absent for every other row. Since 1.407.0-mut1826.' }),
    account: z
      .object({ kind: PaymentAccountKindSchema, label: z.string().nullable(), tail: z.string() })
      .nullable()
      .optional()
      .openapi({ description: 'MUT-2090: a statement\'s linked card or bank account (kind, its name, last four digits); null while none is linked; absent for every other row. Since 1.470.0-mut2090.' }),
    categoryId: uuid.nullable().optional().openapi({ description: 'MUT-2236: an agent\'s waiting expense\'s category (null = none); absent for every other row. Since 1.503.0-mut2236.' }),
    version: z.number().int().positive().openapi({ description: 'The record\'s version, the If-Match of route and confirm.' }),
    paper: z
      .object({ docType: z.enum(['TAX_INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'DAILY_SUMMARY']).nullable(), number: z.string().nullable() })
      .optional()
      .openapi({ description: 'MUT-2793: an invoice copy\'s type and number as read or corrected; absent for every other row. Since -mut2793.' }),
    dayTotal: z
      .object({
        date: IsoDateSchema,
        currency: z.string(),
        vatRateBasisPoints: z.number().int().nullable(),
        count: z.number().int().positive(),
        totalMinor: z.string(),
        complete: z.boolean().openapi({ description: 'False when a paper of the row has no amount yet.' }),
        ids: z.array(uuid).openapi({ description: 'Every waiting paper of the row (invoice ids): what `dailyTotals` of POST /v1/income-invoices/approve takes.' }),
      })
      .optional()
      .openapi({ description: 'MUT-2793: on GET /v1/review, a walk-in receipt\'s day row: its day, currency and VAT rate over every waiting paper. Absent for a named client\'s paper, a Z report and every other row. Counts still count papers. Since -mut2793.' }),
    findings: z
      .array(z.object({ id: z.string().uuid(), rule: BooksCheckRuleSchema, action: BooksCheckActionSchema, actionArgs: z.record(z.string(), z.unknown()) }))
      .optional()
      .openapi({ description: 'MUT-1804 (BOOKS_RECONCILE_ENABLED): on GET /v1/review only (absent on the route and confirm answers). The Books check\u2019s reconciliation findings (R18-R21) about this receipt\u2019s expense, from the newest run: the same findings, ids and dismissals as Books check (apply and dismiss them there). Empty when none, for every other source, and while off: show nothing then.' }),
  })
  .openapi('ReviewItem');

export const ReviewPageSchema = z.object({ items: z.array(ReviewItemSchema), nextCursor: z.string().nullable() }).openapi('ReviewPage');

export const ReviewItemIdParamSchema = z.object({ itemId: z.string().regex(/^[a-z]+:[0-9a-f-]{36}$/i, '<source>:<uuid>') });

/** MUT-1490: one change per request. `kind` changes that keep the direction wait for MUT-1421's document kind. */
export const ReviewRouteRequestSchema = z
  .object({
    direction: z.enum(['IN', 'OUT']).optional().openapi({ description: 'Money in or money out. A receipt to IN becomes an invoice copy; an invoice copy to OUT becomes a receipt.' }),
    kind: ReviewKindSchema.optional().openapi({ description: 'RECEIPT (money out) or INVOICE_COPY (money in) imply the direction; any other kind answers 409 KIND_NOT_SUPPORTED until MUT-1421.' }),
    profileId: uuid.optional().openapi({ description: 'Another profile of the caller\'s. Not together with direction or kind.' }),
  })
  .strict()
  .openapi('ReviewRouteRequest');

export const MAX_REVIEW_CONFIRMS = 50;

export const ReviewConfirmRequestSchema = z
  .object({ items: z.array(z.object({ id: z.string().regex(/^[a-z]+:[0-9a-f-]{36}$/i), version: z.number().int().positive() })).min(1).max(MAX_REVIEW_CONFIRMS) })
  .strict()
  .openapi('ReviewConfirmRequest');

export const ReviewConfirmResultSchema = z
  .object({
    id: z.string(),
    status: z.enum(['confirmed', 'refused']),
    reason: z.enum(['NOT_FOUND', 'REVIEW_ITEM_CHANGED', 'REVIEW_ITEM_INCOMPLETE', 'REVIEW_ITEM_OPENS_ONLY', 'REVIEW_ITEM_REFUSED']).nullable().openapi({ description: 'REVIEW_ITEM_INCOMPLETE: `details.missing` lists what the row lacks. REVIEW_ITEM_OPENS_ONLY: statements, batches and copies that need a person\'s choice open their own review. REVIEW_ITEM_REFUSED: the source\'s own approval refused (`details.code`).' }),
    entry: z.object({ kind: z.enum(['EXPENSE', 'OWED', 'RECEIVED']), id: uuid }).nullable().openapi({ description: 'What the item became.' }),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi('ReviewConfirmResult');

export const ReviewConfirmResponseSchema = z.object({ results: z.array(ReviewConfirmResultSchema), confirmed: z.number().int().nonnegative() }).openapi('ReviewConfirmResponse');

export const ReviewCountsSchema = z
  .object({
    total: z.number().int().nonnegative(),
    unknownDirection: z.number().int().nonnegative(),
    byDirection: z.object({ IN: z.number().int().nonnegative(), OUT: z.number().int().nonnegative() }),
    fromAgent: z.number().int().nonnegative().optional().openapi({ description: 'MUT-2236: of `total`, the expenses an agent (MCP) added that wait for the caller to confirm (Home\'s Needs you line). Since 1.503.0-mut2236.' }),
    fromClaude: z
      .object({
        reviewId: uuid.openapi({ description: 'The newest one: open it with GET /v1/bank-statements/reads/{readId}, on any profile.' }),
        reviews: z.number().int().positive().openapi({ description: 'How many wait; each is one of `total` (a BATCH row, `claude:<id>`).' }),
        rows: z.number().int().positive().openapi({ description: 'Their lines together.' }),
        sentAt: z.string().datetime(),
      })
      .optional()
      .openapi({ description: 'MUT-1391: the reviews the caller’s own agent sent (MCP send_for_review) that touch this profile: where one is stored and each line’s profile. The sender only; counts only. Absent when none, and once confirmed. Since 1.553.0-mut1391.' }),
  })
  .openapi('ReviewCounts');

export const InboxCountSchema = z.object({ count: z.number().int().nonnegative() }).openapi('InboxCount');

export const CreateInboxEntryRequestSchema = z
  .object({
    kind: InboxEntryKindSchema,
    amount: AmountSchema.openapi({ description: 'Greater than zero, in the currency\'s fractional digits' }),
    currency: CurrencySchema,
    occurredOn: IsoDateSchema.openapi({ description: `May be in the future: an unsorted entry has no profile, so no timezone to judge "today" in. Filing applies that check. Not more than ten years (${DAYS_IN_PAST_LIMIT} days) before UTC yesterday (MUT-227): 422 DATE_INVALID with details.bound past; filing applies the exact floor in the profile's timezone.` }),
    note: inboxNote.optional(),
    captureSource: CaptureSourceSchema.optional(),
  })
  .strict()
  .openapi('CreateInboxEntryRequest');

/** No `kind`: what an entry is destined to become is fixed at capture. A changed currency comes with its amount. Null clears an optional field. */
export const UpdateInboxEntryRequestSchema = z
  .object({
    amount: AmountSchema.optional(),
    currency: CurrencySchema.optional(),
    occurredOn: IsoDateSchema.optional().openapi({ description: `Not more than ten years (${DAYS_IN_PAST_LIMIT} days) before UTC yesterday (MUT-227): 422 DATE_INVALID with details.bound past.${UNCHANGED_NOT_CHECKED}` }),
    note: inboxNote.nullable().optional(),
    captureSource: CaptureSourceSchema.nullable().optional(),
  })
  .strict()
  .openapi('UpdateInboxEntryRequest');

export const ListInboxQuerySchema = z.object({ ...pageQuery });

export const InboxEntryIdParamSchema = z.object({ entryId: uuid });

/** Amount, currency, date and note come from the entry itself; only what the entry could not know is supplied here. */
export const FileAsExpenseRequestSchema = z
  .object({
    categoryId: uuid.optional(),
    vendor: expenseText.optional(),
    vendorDetails: VendorDetailsSchema.optional().openapi({ description: 'MUT-254: helps match `vendor` to a saved vendor (registration number first) and fills what it lacks; ignored without `vendor`' }),
    title: expenseText.optional(),
    customerId: uuid.optional(),
    projectId: uuid.optional().openapi({ description: 'With projectId alone, customerId is the project\'s customer' }),
  })
  .strict()
  .openapi('FileAsExpenseRequest');

/** The Received/Owed choice is made here, not at capture: it only means something once a client is (or deliberately is not) in the picture. */
export const FileAsIncomeRequestSchema = z
  .object({
    kind: IncomeKindSchema,
    /** Required for `owed`; optional for `received`. */
    customerId: uuid.optional(),
    projectId: uuid.optional(),
    /** `owed` only. */
    title: incomeText.optional(),
    /** `owed` only; defaults to EOM_15 of the entry's occurredOn. */
    dueDate: IsoDateSchema.optional().openapi({ description: '`owed` only; defaults to the 15th of the month after the entry\'s. On `received` it is 422 VALIDATION_FAILED. Since 1.565.0-mut821.' }),
    /** `received` only; defaults CASH. */
    method: PaymentMethodSchema.optional(),
  })
  .strict()
  .superRefine(noDueDateOnReceived)
  .openapi('FileAsIncomeRequest');

// ---- MUT-270: the entries feed (session-only, no profile header) ------------

export const ListEntriesQuerySchema = z.object({
  profileId: repeatable(z.string()).openapi({
    description: 'Repeatable. Only these profiles; every profile you belong to when absent. One you do not belong to (or not an id at all) answers 404.',
    param: { style: 'form', explode: true },
  }),
  limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ description: 'Page size, 1–100.' }),
  cursor: z.string().optional().openapi({ description: 'Opaque `nextCursor` from the previous page, read with the same `order`.' }),
  order: z.enum(['createdAt', 'occurredOn']).default('createdAt').openapi({
    description:
      '`createdAt` (default): newest logged first. `occurredOn`: newest money day first (an expense or conversion\'s occurredOn, a received payment\'s or Owed entry\'s own date), a future-dated entry above today, then newest logged. ' +
      'A cursor pages only the order that issued it (422 otherwise).',
  }),
  occurredFrom: IsoDateSchema.optional().openapi({ description: 'Money date on or after this day. `order=occurredOn` only (422 otherwise).' }),
  occurredBefore: IsoDateSchema.optional().openapi({ description: 'Money date before this day. With `order=occurredOn`, or with the default order together with `loggedSince` (422 otherwise).' }),
  loggedSince: z.string().datetime({ offset: true }).optional().openapi({ description: 'Logged at or after this instant (ISO 8601, Z or an offset), at most 31 days back. Default order only (422 otherwise).' }),
  include: z.enum(['own_withdrawals']).optional().openapi({ description: 'MUT-2452: `own_withdrawals` adds what you paid yourself, as entries of your You (`kind: own_withdrawal`), when the feed covers it. Ask only with `own_withdrawals` in /v1/me features; without it nothing is added.' }),
});

/** MUT-575 (ADR-249): one profile's feed, named by X-Mutaba3a-Profile; always by money date. */
export const ProfileEntriesQuerySchema = z.object({
  // An empty `kinds=` asks for no kind: an empty page, never an error.
  kinds: z
    .preprocess((v) => (v === undefined ? v : (Array.isArray(v) ? v : [v]).filter((k) => k !== '')), z.array(z.enum(['expense', 'received', 'owed', 'conversion'])).optional())
    .openapi({ description: 'Repeatable. Only these kinds: expense, received, owed, conversion. All four when absent; an empty `kinds=` names none (an empty page).', param: { style: 'form', explode: true } }),
  occurredFrom: IsoDateSchema.optional().openapi({ description: 'Money date on or after this day.' }),
  occurredBefore: IsoDateSchema.optional().openapi({ description: 'Money date before this day.' }),
  cursor: z.string().optional().openapi({ description: 'Opaque `nextCursor` from the previous page.' }),
  limit: z.coerce.number().int().min(1).max(100).default(20).openapi({ description: 'Page size, 1–100.' }),
});

/** What every feed item says about itself, whatever it is. */
const entryEnvelope = {
  openInquiry: OpenInquirySchema.optional(),
  /** The profile (organization) the entry is on. */
  profileId: uuid,
  /** When it was logged: the default order, newest first. Not the money date (`occurredOn`). */
  createdAt: z.string().datetime(),
  /** MUT-1725: "Added by ‹office›", when an accountant's office wrote it. */
  createdBy: OfficeWriterSchema.optional(),
};

export const EntrySchema = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('expense'),
      ...entryEnvelope,
      createdByUserId: uuid.nullable().openapi({ description: 'Null once that person has deleted their account (MUT-333, a former member); nullable since 1.67.0-mut333.' }),
      expense: ExpenseSchema.and(z.object({ receiptCount: z.number().int().nonnegative().openapi({ description: 'READY receipts attached' }) })),
    }),
    z.object({
      kind: z.literal('received'),
      ...entryEnvelope,
      /** Null for a payment Malafat recorded: no person logged it. */
      createdByUserId: uuid.nullable(),
      /** capture: a person recorded it (POST /v1/income, inbox filing or a settle); integration: Malafat did. */
      origin: z.enum(['capture', 'integration', 'issued_document']),
      /** The one Owed entry this payment paid toward (a settle, full or partial), or null. The Owed reads `settled` once paid in full, `open` before. */
      settlesOwedId: uuid.nullable(),
      settlesOwedIds: z.array(uuid).openapi({ description: 'MUT-85: every Owed entry this payment paid toward: one for a settle, several for a lump sum (then settlesOwedId is null), none otherwise. Since 1.234.0-mut85.' }),
      /** The payment Malafat reversed and replaced with this one, or null. The replaced one reads `reversed`. */
      replacesPaymentId: uuid.nullable(),
      income: IncomeResponseSchema,
      backing: IncomeBackingSchema.optional(),
    }),
    z.object({
      kind: z.literal('owed'),
      ...entryEnvelope,
      createdByUserId: uuid.nullable(),
      income: IncomeResponseSchema,
      backing: IncomeBackingSchema.optional(),
    }),
    z.object({
      kind: z.literal('conversion'),
      ...entryEnvelope,
      createdByUserId: uuid.nullable().openapi({ description: 'Null once that person has deleted their account (MUT-333, a former member); nullable since 1.67.0-mut333.' }),
      conversion: ConversionSchema,
    }),
  ])
  .openapi('Entry');

/** MUT-2452 (ADR-750 d5): what the person paid themselves, an entry of their own You. Only on GET /v1/entries, only when asked for. */
const OwnWithdrawalEntrySchema = z
  .object({
    kind: z.literal('own_withdrawal'),
    profileId: uuid,
    createdAt: z.string().datetime(),
    withdrawal: z.object({ id: uuid, businessId: uuid, businessName: z.string().nullable(), amount: AmountSchema, currency: CurrencySchema, occurredOn: IsoDateSchema, note: z.string().nullable(), version: z.number().int() }),
  })
  .openapi('OwnWithdrawalEntry');

export const PersonEntryPageSchema = z.object({ items: z.array(z.union([EntrySchema, OwnWithdrawalEntrySchema])), nextCursor: z.string().nullable() }).openapi('PersonEntryPage');

export const EntryPageSchema = z.object({ items: z.array(EntrySchema), nextCursor: z.string().nullable() }).openapi('EntryPage');

// ---- MUT-560 (ADR-247): share links (one-time, a period, a PIN, no account) ----

export const ShareLinkPeriodSchema = z.enum(SHARE_LINK_PERIODS).openapi('ShareLinkPeriod', {
  description:
    'LAST_1_MONTH, LAST_2_MONTHS, LAST_3_MONTHS: the last 1–3 complete calendar months before the day the link is made, in the profile’s timezone (made 2026-11-06, LAST_3_MONTHS = 2026-08-01 … 2026-10-31). WHOLE_PROFILE: everything up to and including that day. Frozen when the link is made.',
});

const shareRange = {
  from: IsoDateSchema.nullable().openapi({ description: 'First money date shown, inclusive; null = from the profile’s first record (WHOLE_PROFILE).' }),
  to: IsoDateSchema.openapi({ description: 'Last money date shown, inclusive.' }),
};

export const CreateShareLinkRequestSchema = z
  .object({
    period: ShareLinkPeriodSchema,
    expiresInDays: z.union([z.literal(1), z.literal(7), z.literal(30)]).openapi({ description: 'The link stops working this many days after it is made: 1, 7 or 30.' }),
    pin: z.string().max(32).openapi({ description: '4 to 8 digits; Arabic-Indic and Eastern Arabic-Indic digits are read as 0–9. Anything else answers 422 VALIDATION_FAILED, details.reason PIN_FORMAT.' }),
  })
  .strict()
  .openapi('CreateShareLinkRequest');

export const ShareLinkCreatedSchema = z
  .object({
    id: uuid,
    url: z.string().url().openapi({ description: 'The link, its token in the fragment. Shown only in this answer: only its hash is kept, so it can never be shown again.' }),
    period: ShareLinkPeriodSchema,
    ...shareRange,
    expiresAt: z.string().datetime(),
    createdAt: z.string().datetime(),
  })
  .openapi('ShareLinkCreated');

export const ShareLinkSchema = z
  .object({
    id: uuid,
    period: ShareLinkPeriodSchema,
    ...shareRange,
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    lastOpenedAt: z.string().datetime().nullable().openapi({ description: 'The last unlock, or a view (written at most hourly).' }),
    status: z.enum(['active', 'locked', 'expired', 'revoked']).openapi({
      description: 'locked: too many wrong PINs; it opens for no one, viewers already in included. Revoke it and make a new one. Locked, expired and revoked links stay in the list for 24 hours after `endedAt`, then drop out.',
    }),
    endedAt: z.string().datetime().nullable().openapi({ description: 'When it was revoked, locked or expired; null while active.' }),
    viewers: z.number().int().openapi({ description: 'Devices that have opened it.' }),
    maxViewers: z.number().int(),
    createdByName: z.string().nullable().openapi({ description: 'The owner who made it; null once their account is deleted.' }),
  })
  .openapi('ShareLink');

export const ShareLinkListSchema = z
  .object({ items: z.array(ShareLinkSchema), limit: z.number().int().openapi({ description: 'The most live links one profile may have (409 SHARE_LINK_LIMIT past it).' }) })
  .openapi('ShareLinkList');

export const ShareLinkParamSchema = ProfileIdParamSchema.extend({ linkId: z.string().uuid().openapi({ param: { name: 'linkId', in: 'path' } }) });

const shareToken = z.string().regex(SETUP_TOKEN_PATTERN, 'must be a share-link token');
const viewerToken = z.string().regex(SETUP_TOKEN_PATTERN, 'must be a viewer token').openapi({ description: 'From POST /v1/share-links/unlock. Keep it for this link only; it opens nothing else.' });

export const ShareLinkCheckRequestSchema = z.object({ token: shareToken.openapi({ description: 'The token from the link’s fragment.' }) }).strict().openapi('ShareLinkCheckRequest');

export const ShareLinkCheckResponseSchema = z
  .object({ state: z.literal('pin').openapi({ description: 'The link can be opened with its PIN. Nothing about the profile or its owner is said before it.' }) })
  .openapi('ShareLinkCheck');

export const ShareLinkUnlockRequestSchema = z
  .object({
    token: shareToken,
    pin: z.string().max(32).openapi({ description: 'Arabic-Indic and Eastern Arabic-Indic digits are read as 0–9. A PIN that is not 4–8 digits counts as a wrong one.' }),
    viewerToken: viewerToken.optional().openapi({ description: 'The viewer token this browser held for this link before, even if its access has ended: it keeps its place among the 3 devices.' }),
  })
  .strict()
  .openapi('ShareLinkUnlockRequest');

export const ShareLinkUnlockResponseSchema = z
  .object({
    viewerToken: viewerToken,
    viewerExpiresAt: z.string().datetime().openapi({ description: '8 hours from now, or the link’s expiry if sooner; then the PIN again.' }),
    linkExpiresAt: z.string().datetime(),
    profileName: z.string(),
    ownerName: z.string().nullable(),
    period: ShareLinkPeriodSchema,
    ...shareRange,
  })
  .openapi('ShareLinkUnlock');

export const ShareLinkViewRequestSchema = z.object({ viewerToken }).strict().openapi('ShareLinkViewRequest');

export const ShareLinkEntriesRequestSchema = z
  .object({
    viewerToken,
    limit: z.number().int().min(1).max(100).default(20).openapi({ description: 'Page size, 1–100.' }),
    cursor: z.string().optional().openapi({ description: 'Opaque `nextCursor` from the previous page.' }),
    kinds: z.array(z.enum(['expense', 'received'])).optional().openapi({ description: 'MUT-575: only these kinds (expense, received); both when absent, none (an empty page) when empty. Never more than the link shows.' }),
    occurredFrom: IsoDateSchema.optional().openapi({ description: 'MUT-575: money date on or after this day, clamped inside the link’s period (never widened).' }),
    occurredBefore: IsoDateSchema.optional().openapi({ description: 'MUT-575: money date before this day, clamped inside the link’s period (never widened).' }),
  })
  .strict()
  .openapi('ShareLinkEntriesRequest');

const visitorKey = z.string().regex(/^[A-Za-z0-9_-]{22}$/).openapi({ description: 'An opaque key for this entry on this link only (not an id). The receipts route takes it.' });
const visitorName = (what: string) => z.string().nullable().openapi({ description: `The ${what}’s name; null when none.` });

export const ShareLinkExpenseSchema = z
  .object({
    key: visitorKey,
    occurredOn: IsoDateSchema,
    amount: AmountSchema,
    currency: CurrencySchema,
    title: z.string().nullable(),
    vendor: z.string().nullable(),
    category: visitorName('category').openapi({ description: 'The category’s name, a preset one in the request’s language (Accept-Language; Arabic by default); null when none.' }),
    client: visitorName('client'),
    project: visitorName('project'),
    notes: z.string().nullable(),
    vat: ExpenseVatSchema.nullable(),
    receiptCount: z.number().int().nonnegative().openapi({ description: 'READY receipts attached' }),
  })
  .openapi('ShareLinkExpense');

export const ShareLinkIncomeSchema = IncomeResponseSchema.omit({ id: true, customerId: true, projectId: true, version: true })
  .extend({ key: visitorKey, client: visitorName('client'), project: visitorName('project') })
  .openapi('ShareLinkIncome');

/** The feed's items as a stranger sees them: expenses and received payments only (the report's rows), names, never ids. */
export const ShareLinkEntrySchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('expense'), createdAt: z.string().datetime(), expense: ShareLinkExpenseSchema }),
    z.object({
      kind: z.literal('received'),
      createdAt: z.string().datetime(),
      origin: z.enum(['capture', 'integration', 'issued_document']),
      settlesOwed: z.boolean().openapi({ description: 'It paid toward one Owed entry (a settle).' }),
      replacesPayment: z.boolean().openapi({ description: 'It replaced a payment Malafat reversed.' }),
      income: ShareLinkIncomeSchema,
    }),
  ])
  .openapi('ShareLinkEntry');

export const ShareLinkEntryPageSchema = z.object({ items: z.array(ShareLinkEntrySchema), nextCursor: z.string().nullable() }).openapi('ShareLinkEntryPage');

const visitorBucket = { total: AmountSchema, count: z.number().int() };
export const ShareLinkSummarySchema = z
  .object({
    ...shareRange,
    expenses: z
      .array(
        z.object({
          currency: CurrencySchema,
          ...visitorBucket,
          byCategory: z.array(z.object({ category: visitorName('category'), ...visitorBucket })),
          byClient: z.array(z.object({ client: visitorName('client'), ...visitorBucket })),
        }),
      )
      .openapi({ description: 'Per currency, never summed across currencies; breakdowns by name.' }),
    received: z.array(z.object({ currency: CurrencySchema, ...visitorBucket })).openapi({ description: 'Received payments per currency (reversed ones left out), never summed across currencies.' }),
    invoiceSplit: z.array(InvoiceSplitRowSchema).optional().openapi({ description: 'MUT-660: invoicing profiles only. The received money split into Invoice income and Not for invoice, per currency' }),
  })
  .openapi('ShareLinkSummary');

export const ShareLinkReceiptsRequestSchema = z.object({ viewerToken, entryKey: z.string().max(64).openapi({ description: 'An expense’s `key` from POST /v1/share-links/entries.' }) }).strict().openapi('ShareLinkReceiptsRequest');

export const ShareLinkReceiptListSchema = z
  .object({
    items: z.array(
      z.object({
        filename: z.string(),
        mimeType: AttachmentMimeTypeSchema,
        url: z.string().url(),
        expiresAt: z.string().datetime().openapi({ description: 'At most 60 seconds away, and never past this viewer’s access or the link’s expiry.' }),
      }),
    ),
  })
  .openapi('ShareLinkReceiptList');

// ---- MUT-434: connecting an agent (OAuth for MCP clients) -------------------------

const OAuthClientTrustSchema = z.enum(['VERIFIED', 'LOOPBACK', 'UNVERIFIED']).openapi({
  description: 'From the redirect the code goes to, never the client’s own name: VERIFIED = Claude (claude.ai/claude.com), LOOPBACK = an app on this computer (e.g. Claude Code), UNVERIFIED = anyone else',
});

export const OAuthAuthorizationRequestSchema = z
  .object({
    id: z.string().uuid(),
    client: z.object({
      name: z.string().openapi({ description: 'The client’s self-declared name; show it with dir="auto" and never as proof of who it is' }),
      kind: z.enum(['DCR', 'CIMD', 'CONFIDENTIAL']).openapi({ description: 'CONFIDENTIAL = an app MTB3A registered itself (Malafat, MUT-593), acting in one firm' }),
      partner: z.enum(['MALAFAT', 'MTHOOL', 'SONDOK', 'DOCS']).nullable().openapi({
        description: 'Which partner app this is, from MTB3A’s own registration; null for any app that registered itself, whatever its name. The only field a logo may be chosen from. Since 1.652.0-mut2237.',
      }),
      trust: OAuthClientTrustSchema,
      redirectHost: z.string().openapi({ description: 'Where the code will be sent, e.g. claude.ai or 127.0.0.1' }),
    }),
    scopes: z.array(z.enum(['read', 'write'])),
    expiresAt: z.string().datetime(),
    agentAccess: z.boolean().openapi({
      description: 'Whether this person may approve it: the agent_access feature for an agent; for Malafat (MUT-593), membership of the firm it names with Malafat access turned on. False = show the refusal',
    }),
  })
  .openapi('OAuthAuthorizationRequest');

export const OAuthDecisionRequestSchema = z
  .object({
    decision: z.enum(['approve', 'deny']),
    scopes: z.array(z.string().max(32)).max(8).optional().openapi({ description: 'MUT-2237: narrows the grant to a subset of what the app asked for (["read"] = read-only); never widens. Absent = what the app asked for. Ignored on deny.' }),
    acknowledgeUnverified: z.boolean().optional().openapi({ description: 'MUT-2237: required (true) to approve an UNVERIFIED, non-loopback app; the consent page sends it after its extra step.' }),
  })
  .openapi('OAuthDecisionRequest');

export const AgentAccessRequestSchema = z.object({ on: z.boolean() }).openapi('AgentAccessRequest');

export const AgentAccessSchema = z
  .object({
    on: z.boolean().openapi({ description: 'Whether the person’s own switch allows connecting an agent now' }),
    agentGrantsRevoked: z.number().int().min(0).openapi({ description: 'Connected agents disconnected by turning it off (0 when turning on or when it was already off)' }),
  })
  .openapi('AgentAccess');

export const OAuthDecisionSchema = z
  .object({ redirectTo: z.string().url().openapi({ description: 'Send the browser here: the client’s redirect with a code, or with error=access_denied' }) })
  .openapi('OAuthDecision');

/** MUT-594 (ADR-254 D2, D3): Malafat's full member list for the firm its key belongs to. */
export const SyncMembersRequestSchema = z
  .object({
    members: z
      .array(
        z.object({
          subject: z.string().trim().min(1).max(255).openapi({ description: 'The Malafat user id: stable, never the email' }),
          email: z.string().trim().email().max(320),
          role: z.enum(['PARTNER', 'BOOKKEEPER', 'OFFICE_ADMIN', 'ASSOCIATE', 'INTERN']).openapi({ description: 'PARTNER → OWNER, BOOKKEEPER → BOOKKEEPER (the money-only role, MUT-713), OFFICE_ADMIN, ASSOCIATE and INTERN → SUBMITTER (MUT-712: the office admin was a BOOKKEEPER)' }),
          marketingEmail: z
            .object({
              on: z.boolean(),
              askedAt: z.string().datetime({ offset: true }).openapi({ description: 'When the person was asked' }),
              bySubject: z.string().trim().min(1).max(255).openapi({ description: 'The Malafat user who asked them' }),
            })
            .strict()
            .optional()
            .openapi({ description: 'MUT-2375 (ADR-728): what the person said about marketing email. Held on the pending seat and recorded when Sign in with Malafat creates their account; ignored for a linked member or a person whose account already exists. Absent leaves the held value as it is. Additive since 1.518.0-mut2375.' }),
        }),
      )
      .max(MEMBER_SYNC_MAX)
      .refine((members) => new Set(members.map((m) => m.subject)).size === members.length, { message: 'Each subject may appear once' }),
  })
  .openapi('SyncMembersRequest');

/** MUT-1738 (ADR-513 d3): the public key Malafat signs its X-Malafat-Step-Up assertions with. */
export const StepUpKeyRequestSchema = z
  .object({
    jwk: z
      .record(z.string(), z.unknown())
      .openapi({ description: 'A public EC P-256 JWK: `kty` EC, `crv` P-256, `x`, `y` (base64url, 43 characters) and a `kid` (1-128 characters). A private key (`d`) or another curve is 422.' }),
  })
  .openapi('StepUpKeyRequest');

export const StepUpKeyResponseSchema = z
  .object({
    kid: z.string(),
    created: z.boolean().openapi({ description: 'false when this kid was already registered with the same key' }),
    previousValidUntil: z.string().datetime().nullable().openapi({ description: 'Until when the key it replaced still verifies (24 hours); null when nothing was replaced' }),
  })
  .openapi('StepUpKeyResponse');

export const SyncMembersResponseSchema = z
  .object({
    added: z.number().int(),
    changed: z.number().int(),
    removed: z.number().int().openapi({ description: 'Their memberships and Malafat connections for this firm ended with the sync' }),
    pending: z.number().int().openapi({ description: 'Listed people who have not signed in to MTB3A with Malafat yet' }),
  })
  .openapi('SyncMembersResponse');

/** MUT-593 (ADR-254 D10): the operator's per-firm Malafat switch. */
export const OperatorMalafatDelegationRequestSchema = z
  .object({
    enabled: z.boolean(),
    returnHosts: z
      .array(z.string().url().max(200))
      .max(5)
      .optional()
      .openapi({ description: 'MUT-726: the Malafat origins (https://host) a Tax Authority connect started from Malafat may return to; omitted = unchanged. Since 1.391.0-mut726.' }),
  })
  .openapi('OperatorMalafatDelegationRequest');

/** MUT-1881 (ADR-543): the operator connects a profile to a partner app's tenant. */
export const OperatorConnectPartnerRequestSchema = z
  .object({
    externalTenantId: z.string().trim().min(1).max(128).openapi({ description: 'The partner app’s own tenant id. Stable; never a hostname.' }),
    displayName: z.string().trim().min(1).max(200),
  })
  .openapi('OperatorConnectPartnerRequest');

export const OperatorConnectPartnerResponseSchema = z
  .object({ integration: IntegrationSchema, created: z.boolean().openapi({ description: 'False when this tenant was already connected (idempotent).' }) })
  .openapi('OperatorConnectPartnerResponse');

export const OperatorDisconnectPartnerResponseSchema = z
  .object({ integration: IntegrationSchema, changed: z.boolean().openapi({ description: 'False when it was already disconnected (idempotent).' }) })
  .openapi('OperatorDisconnectPartnerResponse');

/** MUT-1881 (ADR-543 d1): a partner app's backend, at its first sign-up, asks for the business's profile. */
/** MUT-1881: the provisioning body; the route's schema (business-identity/schemas.ts) adds MUT-1970's business identity. */
export const ProvisionPartnerProfileBaseSchema = z.object({
  externalTenantId: z.string().trim().min(1).max(128).openapi({ description: 'The app’s own tenant id for this business; the key the profile is found by on every later call.' }),
  profileId: z.string().uuid().optional().openapi({ description: 'MUT-2554: connect this business instead of making one. It must be one the person created (GET /partner/v1/{provider}/businesses); its name and details are kept. Since 1.638.0-mut2554.' }),
  locale: z.enum(['ar', 'en', 'he']).optional().openapi({ description: 'MUT-2554: the language of the MTB3A account made for a person who has none; ar when left out. Since 1.638.0-mut2554.' }),
  displayName: z.string().trim().min(1).max(200).openapi({ description: 'The business name, used only when a profile is created.' }),
  defaultCurrency: CurrencySchema.default(BEFORE_COUNTRY_KNOWN.currency as z.infer<typeof CurrencySchema>),
  timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).default(BEFORE_COUNTRY_KNOWN.timezone),
});

/** MUT-1899 (ADR-662 d7, since 1.477.0-mut1899): the operator's per-profile switch "MTB3A owns the money". */
export const OperatorMoneyOwnerRequestSchema = z.object({ enabled: z.boolean() }).openapi('OperatorMoneyOwnerRequest');
export const OperatorMoneyOwnerSchema = z
  .object({
    organizationId: z.string().uuid(),
    tenantId: z.string(),
    moneyOwnerMtb3aAt: z.string().datetime().nullable().openapi({ description: 'Null = off: Malafat’s ledger rules apply; set = MTB3A owns this profile’s money since then' }),
  })
  .openapi('OperatorMoneyOwner');

/** MUT-2496 (ADR-822, since 1.684.0-mut2496): the operator's switch and view of the paper copies in Makhzan. */
export const OperatorPaperCopiesRequestSchema = z.object({ enabled: z.boolean() }).openapi('OperatorPaperCopiesRequest');
export const OperatorPaperCopiesSchema = z.object({ organizationId: z.string().uuid(), onSince: z.string().datetime().nullable().openapi({ description: 'Null = off' }) }).openapi('OperatorPaperCopies');
const CopyCodesSchema = z.record(z.string(), z.number().int()).openapi({ description: 'How many wait or failed for each reason, by code' });
export const OperatorPaperCopiesOverviewSchema = z
  .object({
    businesses: z.array(
      z.object({
        organizationId: z.string().uuid(),
        on: z.boolean(),
        wanted: z.number().int().openapi({ description: 'arrived + waiting + failed' }),
        arrived: z.number().int(),
        waiting: z.number().int().openapi({ description: 'Not sent or not checked yet; goes by itself' }),
        failed: z.number().int().openapi({ description: 'Infected, or refused by Makhzan' }),
        erasing: z.number().int().openapi({ description: 'Deleted here, not yet confirmed there' }),
        codes: CopyCodesSchema,
      }),
    ),
    erasures: z.object({ waiting: z.number().int(), codes: CopyCodesSchema }).openapi({ description: 'Deleted businesses’ files and requests not yet confirmed erased' }),
  })
  .openapi('OperatorPaperCopiesOverview');

export const OperatorMalafatDelegationSchema = z
  .object({
    organizationId: z.string().uuid(),
    tenantId: z.string(),
    delegationEnabledAt: z.string().datetime().nullable().openapi({ description: 'Null = off: Malafat can’t act for anyone in this firm' }),
    grantsRevoked: z.number().int().openapi({ description: 'Members’ Malafat connections this change ended (0 when turning it on)' }),
    returnHosts: z.array(z.string()).openapi({ description: 'MUT-726: where a Tax Authority connect from Malafat may return. Since 1.391.0-mut726.' }),
  })
  .openapi('OperatorMalafatDelegation');

/** MUT-593 (ADR-254 §4.7): Malafat acting as the person in one firm, listed in You › Connected apps. */
export const ConnectedAppSchema = z
  .object({
    grantId: z.string().uuid(),
    clientName: z.string(),
    tenantId: z.string(),
    firmName: z.string().nullable().openapi({ description: 'The firm the connection acts in, as Malafat names it; null once disconnected' }),
    scopes: z.array(z.enum(['read', 'write'])),
    connectedAt: z.string().datetime(),
    lastUsedAt: z.string().datetime().nullable(),
  })
  .openapi('ConnectedApp');

export const ConnectedAppListSchema = z.object({ items: z.array(ConnectedAppSchema) }).openapi('ConnectedAppList');

export const OAuthGrantSchema = z
  .object({
    id: z.string().uuid(),
    clientName: z.string(),
    clientKind: z.enum(['DCR', 'CIMD']),
    trust: OAuthClientTrustSchema,
    scopes: z.array(z.enum(['read', 'write'])),
    connectedAt: z.string().datetime(),
    lastUsedAt: z.string().datetime().nullable(),
    expiresAt: z.string().datetime(),
  })
  .openapi('OAuthGrant');

export const OAuthGrantListSchema = z
  .object({ items: z.array(OAuthGrantSchema), mcpUrl: z.string().url().openapi({ description: 'The address to paste into Claude' }) })
  .openapi('OAuthGrantList');

// ---- MUT-314 (ADR-248): period downloads ------------------------------------------

const downloadType = z.enum(['report', 'receipts', 'documents', 'vat-detailed']).openapi({
  description:
    '`report`: the Excel report (Expenses, Income, Summary). `receipts`: the receipt files, named by Ref, with index.csv. `documents` (since 1.284.0, MUT-1170): `receipts/` as the receipts zip, `issued/` (the issued documents\' signed PDFs, `<type>-<number>.pdf` in the download\'s language) and one index.csv with Kind (receipt / issued), Status (ok / missing) and Original or copy columns. `vat-detailed` (since 1.417.0, MUT-1323): the detailed VAT report (PCN874, `PCN874-<vat id>-<YYYYMM>.txt`) of the one VAT period whose months are `from`…`to`. Clients skip a type they don\'t know.',
});
/** MUT-1170: a share link's download is never `documents` (its visitor doesn't see issued documents). */
const linkDownloadType = z.enum(['report', 'receipts']).openapi({ description: '`report`: the Excel report (Expenses, Income, Summary). `receipts`: the receipt files, named by Ref, with index.csv.' });
const downloadLang = z.enum(['ar', 'en', 'he']).optional().openapi({ description: 'Headers and sheet names; the person’s language (the visitor’s Accept-Language on a link) when absent.' });
const downloadAsOf = z.string().datetime({ offset: true }).optional().openapi({ description: 'Rows logged after this moment are left out (no later than now, at most 24 hours back; default now). Pass the same value to both downloads from one screen so their Refs agree.' });

export const PeriodDownloadTicketQuerySchema = z
  .object({
    type: downloadType,
    from: z.string().openapi({ description: 'First month, YYYY-MM (inclusive).', example: '2026-10' }),
    to: z.string().openapi({ description: 'Last month, YYYY-MM (inclusive): at most 24 months on, never past the current month.', example: '2026-10' }),
    lang: downloadLang,
    asOf: downloadAsOf,
  })
  .openapi('PeriodDownloadTicketQuery');

export const PeriodDownloadTicketSchema = z
  .object({
    type: downloadType,
    ticket: z.string().openapi({ description: 'POST it (with a share link’s viewer token) to /v1/period-downloads/stream within 120 seconds. Never put it in a URL.' }),
    expiresAt: z.string().datetime(),
    filename: z.string().openapi({ example: 'mutaba3a-Sader-Studio-2026-10.xlsx' }),
    estimate: z
      .object({
        expenses: z.number().int(),
        income: z.number().int(),
        receipts: z.number().int(),
        receiptBytes: z.number().int().openapi({ description: 'The receipts zip is about this size.' }),
        issued: z.number().int().openapi({ description: 'Since 1.284.0 (MUT-1170): the issued documents a documents zip holds; 0 for someone who can\'t read them or a profile that doesn\'t issue.' }),
      })
      .openapi({ description: 'What the period holds, as of `asOf`.' }),
    vatDetailed: z
      .object({
        period: z.string().openapi({ description: 'The VAT period key, e.g. `2026-B5` (September and October 2026).', example: '2026-B5' }),
        sales: z.number().int().openapi({ description: 'Sales lines (tax invoices, invoice-receipts and credit notes dated in the period).' }),
        inputs: z.number().int().openapi({ description: 'Input lines (approved expenses with VAT and the supplier\'s VAT number).' }),
        excluded: z.number().int().openapi({ description: 'Expenses with VAT left out: no supplier VAT number, not in shekels, or a supplier outside Israel.' }),
        droppedAbroad: z.number().int().optional().openapi({ description: 'Since 1.713.0-mut2890: of the expenses left out, how many a file downloaded earlier for this period held (or may have), their supplier since marked outside Israel.' }),
      })
      .optional()
      .openapi({ description: 'Since 1.417.0 (MUT-1323): `type=vat-detailed` only, what the file holds.' }),
    background: z.literal(true).optional().openapi({ description: 'Since 1.549.0-mut1640 (MUT-1640, DOCUMENTS_ZIP_JOB): `type=documents` only, the zip may not finish streaming in one request. Prepare it with POST /v1/period-downloads/documents-job instead.' }),
  })
  .openapi('PeriodDownloadTicket');

export const PeriodDownloadStreamRequestSchema = z
  .object({
    // MUT-1336: a selection of 200 ids is about 11 KB of base64url.
    ticket: z.string().max(16_384),
    viewerToken: z.string().max(256).optional().openapi({ description: 'A share link’s download: the viewer token its ticket was minted with.' }),
    returnTo: z.string().max(512).optional().openapi({ description: 'Form posts only: the portal path to return to when the download is refused (303 to it with #download-error=…). Ignored unless it is a portal page path.' }),
  })
  .openapi('PeriodDownloadStreamRequest');

export const ShareLinkDownloadTicketRequestSchema = z.object({ viewerToken, type: linkDownloadType, lang: downloadLang, asOf: downloadAsOf }).strict().openapi('ShareLinkDownloadTicketRequest');

// ---- MUT-568 (ADR-260): the issuing core ---------------------------------------------------------------------------

/** MUT-1975 (ADR-627): when the quote fields arrived. */
const QUOTE_SINCE = 'Since 1.450.0-mut1975.';
const DELIVERY_NOTE_SINCE = 'Since 1.468.0-mut2143.';
const ORDER_REF_SINCE = '1.477.0-mut2005';
const DOCUMENT_FLOW_SINCE = 'Since 1.461.0-mut2152.';

export const IssuedDocTypeSchema = z
  .enum(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CREDIT_NOTE', 'RECEIPT', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE'])
  .openapi('IssuedDocType', { description: '305, 320, 330, 400 and 300 (MUT-662: payment request, חשבונית עסקה, not a tax document) in the Tax Authority\'s codes. MUT-1975 (ADR-627): QUOTE (הצעת מחיר), no code, not a tax document, while the `quotes` feature is on (since 1.450.0-mut1975). MUT-2143 (ADR-639): DELIVERY_NOTE (תעודת משלוח, code 200), no money, while the `delivery_notes` feature is on (since 1.468.0-mut2143). Clients skip types they don\'t know.' });
export const DealerTypeSchema = z.enum(['LICENSED', 'EXEMPT', 'COMPANY', 'NONPROFIT']).openapi('DealerType', { description: 'עוסק מורשה, עוסק פטור (receipts only), חברה, עמותה' });
export const DocumentLanguageSchema = z.enum(['ar', 'he', 'en']).openapi('DocumentLanguage');

const OWN_TAX_SINCE = 'Since 1.655.0-mut2419.';
const RateSchema = z.number().int().min(0).max(10_000);
/** MUT-2419 (ADR-785): the tax a business with no country layer charges. */
const OwnTaxSchema = z
  .object({ name: z.string().trim().min(1).max(40), rateBasisPoints: RateSchema })
  .openapi('OwnTax', { description: `The tax a business names itself, and the rate a line starts with (2000 = 20%). Only where the country sets none (\`vat.setByBusiness\`). ${OWN_TAX_SINCE}` });

export const IssuerDetailsRequestSchema = z
  .object({
    legalName: z.string().trim().max(200).optional().openapi({ description: 'The name printed on documents (required). MUT-1740: on a firm managed in Malafat it is the optional registered name: empty or absent, documents print the firm name from Malafat’s brand pack in their language.' }),
    vatId: z.string().max(32).optional().openapi({ description: 'VAT file number or company number (ח.פ./ע.מ.), 9 digits. MUT-2419: for a business in a country with no rules of its own, any tax number up to 32 characters, unchecked, or \'\' for none. For an Israeli business the check digit must be right (422 VAT_ID_INVALID). Required, except with `one_business_identity` (MUT-1962, ADR-554, since 1.427.0-mut1962): then the legal name, dealer type, number, address and city are Business details’ and the profile’s; absent, they are taken from there; sent and different, they are written there first (their refusals name this body’s fields), and a name or number still missing there is 409 ISSUING_SETUP_INCOMPLETE with TAX_IDENTITY.' }),
    country: z.string().regex(/^[A-Z]{2}$/).optional().openapi({ description: 'MUT-740: ISO 3166-1 alpha-2, the country whose invoicing rules the profile follows. Absent: the current country, or IL on first save. A country that is not live (see /v1/issuing/setup liveJurisdictions) is 422 JURISDICTION_NOT_LIVE; changing it after the first document is 409 COUNTRY_LOCKED. Additive since 1.147.0-mut740.' }),
    dealerType: DealerTypeSchema.optional().openapi({ description: 'Required, except with `one_business_identity` (see vatId).' }),
    address: z.string().trim().max(300).nullable().optional(),
    city: z.string().trim().max(100).nullable().optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    email: z.string().trim().email().max(200).nullable().optional(),
    website: z.string().trim().max(200).nullable().optional(),
    pricesIncludeVat: z.boolean().optional().openapi({ description: 'V1-a: the default for new documents (default false)' }),
    tax: OwnTaxSchema.nullable().optional().openapi({ description: `MUT-2419: null = the business charges no tax; absent keeps what is saved. 422 FIELD_NOT_FOR_COUNTRY where the country sets the rate. ${OWN_TAX_SINCE}` }),
  })
  .openapi('IssuerDetailsRequest');
export type IssuerDetailsRequest = z.infer<typeof IssuerDetailsRequestSchema>;

export const IssuerDetailsSchema = z
  .object({
    legalName: z.string(),
    vatId: z.string(),
    country: z.string().openapi({ description: 'MUT-740: ISO 3166-1 alpha-2; IL on every profile saved before it. Additive since 1.147.0-mut740.' }),
    dealerType: DealerTypeSchema,
    address: z.string().nullable(),
    city: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    website: z.string().nullable(),
    ink: z.string(),
    documentStyle: z.string(),
    pricesIncludeVat: z.boolean(),
    tax: OwnTaxSchema.nullable().openapi({ description: `MUT-2419: the business's own tax; null when it charges none or its country sets the rate. ${OWN_TAX_SINCE}` }),
    defaultLanguage: z.string(),
    paymentTermsDays: z.number().int().nullable(),
    bankDetails: z.string().nullable(),
    footerNote: z.string().nullable(),
    offerAfterSave: z.boolean().openapi({ description: 'MUT-648: offer to issue a document after saving income' }),
    defaultDocumentsPreference: DocumentsPreferenceSchema.openapi({ description: 'MUT-660: the documents a client with no preference of its own is due' }),
    offerSendAfterIssue: z.boolean().openapi({ description: 'MUT-1621: after issuing, clients open the Send drawer (off by default; honoured by clients only while DOCUMENT_SEND is on)' }),
    accent: z.enum(ACCENT_KEYS).nullable().openapi({ description: 'MUT-1633: the accent preset new documents print in; null = the style’s default (blue while ink is BLUE). Additive since 1.361.0-mut1633.' }),
    signLine: z.boolean().openapi({ description: 'MUT-1633: new documents end with a line to sign by hand. Additive since 1.361.0-mut1633.' }),
    signerName: z.string().nullable().openapi({ description: 'MUT-1633: printed under the signature image. Additive since 1.361.0-mut1633.' }),
    version: z.number().int(),
    managedBy: z.literal('MALAFAT').optional().openapi({ description: 'MUT-726 (ADR-513 d5): this firm’s invoicing setup is managed in Malafat (read-only here; Malafat’s Partner edits it). Absent elsewhere. Since 1.391.0-mut726.' }),
    sources: z.record(z.string(), z.enum(['brand', 'invoicing'])).optional().openapi({ description: 'MUT-726: with `managedBy`, where each field comes from: `brand` = Malafat’s brand pack, `invoicing` = Malafat’s invoicing section. Since 1.391.0-mut726.' }),
  })
  .openapi('IssuerDetails');

/** MUT-571: a profile's connection to the Tax Authority. */
/** MUT-571 AC3: one run of the Tax Authority re-consent reminders (counts only for the job). */
export const TaxAuthorityReminderSummarySchema = z
  .object({
    dryRun: z.boolean(),
    checked: z.number().int().openapi({ description: 'Connections whose consent ends within 10 days or ended within 7' }),
    due: z.number().int().openapi({ description: 'Mailed, or in a dry run would be' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'This stage of this consent was already mailed' }),
    notSent: z.number().int().openapi({ description: 'Due but not sent: a read or the mailer failed, mail off, capped or refused' }),
    skipped: z.number().int().openapi({ description: 'Another environment, no refresh token, the profile or its owner gone or inactive, or the address suppressed' }),
  })
  .openapi('TaxAuthorityReminderSummary');

export const TaxAuthorityReminderRunSchema = z
  .object({
    summary: TaxAuthorityReminderSummarySchema,
    rows: z.array(
      z.object({
        organizationId: z.string().uuid(),
        stage: z.enum(['soon', 'ended']).nullable(),
        action: z.enum(['send', 'skip']),
        skip: z.enum(['other-environment', 'no-refresh', 'profile-gone', 'country', 'plan', 'owner-gone', 'owner-inactive', 'suppressed']).nullable().openapi({ description: 'MUT-736: `plan` = the payer’s plan has no Tax Authority connection (Starter); nothing to renew. Additive since 1.143.0-mut736. MUT-2754: `country` = the business’s confirmed country has no Tax Authority to connect to.' }),
        outcome: z.string().nullable(),
      }),
    ),
  })
  .openapi('TaxAuthorityReminderRun');

/** MUT-1321: a period's send of the unified files to the Tax Authority. */
export const UniformFileTransmissionRequestSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'from is a date, YYYY-MM-DD').openapi({ example: '2025-01-01' }),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'to is a date, YYYY-MM-DD').openapi({ example: '2025-12-31' }),
  })
  .openapi('UniformFileTransmissionRequest');

const UniformFileStateSchema = z.enum(['Uploaded', 'Approved', 'Rejected']).nullable();

export const UniformFileTransmissionSchema = z
  .object({
    id: z.string().uuid(),
    from: z.string(),
    to: z.string(),
    ini: UniformFileStateSchema.openapi({ description: 'The INI file: Uploaded, then the Tax Authority’s answer (Approved or Rejected); null until it answers' }),
    bkm: UniformFileStateSchema.openapi({ description: 'The BKM file, as `ini`' }),
    description: z.string().nullable().openapi({ description: 'The Tax Authority’s reason when a file is rejected or its status could not be read' }),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('UniformFileTransmission', { description: 'MUT-1321: one send of a period’s unified-structure files to the Tax Authority. Metadata only: no file bytes, no signed link. Additive since 1.318.0-mut1321.' });

export const UniformFileTransmissionListSchema = z.object({ transmissions: z.array(UniformFileTransmissionSchema) }).openapi('UniformFileTransmissionList');

export const TaxAuthorityStatusSchema = z
  .object({
    state: z.enum(['none', 'connected', 'expired', 'suspended']).openapi({
      description: 'MUT-736: `suspended` = a connection is kept but the payer’s plan doesn’t include it (Starter); nothing was deleted, and it is `connected` again on a paid plan (or `expired` if the Tax Authority’s consent ended meanwhile). Additive since 1.143.0-mut736.',
    }),
    connectedAt: z.string().datetime().nullable(),
    until: z.string().datetime().nullable().openapi({ description: 'When the consent ends (90 days after it was given); connect again before it' }),
    environment: z.string().nullable().openapi({ description: 'sandbox or production' }),
    plan: z
      .object({
        allowed: z.boolean().openapi({ description: 'The payer’s plan includes the connection (Solo and above)' }),
        nextPlan: z.enum(['solo', 'business', 'firm']).nullable().openapi({ description: 'The cheapest plan that includes it, when not allowed' }),
      })
      .openapi({ description: 'MUT-736 (ADR-282): the connection is a paid-plan feature. Additive since 1.143.0-mut736.' }),
    managedBy: z.literal('MALAFAT').optional().openapi({ description: 'MUT-726 (ADR-513 d5): this firm’s invoicing setup is managed in Malafat (read-only here; Malafat’s Partner edits it). Absent elsewhere. Since 1.391.0-mut726.' }),
  })
  .openapi('TaxAuthorityStatus');

/** MUT-726 (ADR-513 d5): Malafat names the page the browser returns to after the Tax Authority's sign-in. */
export const TaxAuthorityConnectRequestSchema = z
  .object({
    returnTo: z.string().max(2000).optional().openapi({ description: 'An https URL on an origin the operator allowed for this firm (422 RETURN_TO_NOT_ALLOWED otherwise); the callback sends the browser there with `taxAuthority=<outcome>`. Since 1.391.0-mut726.' }),
    client: z.enum(['app']).optional().openapi({ description: 'MUT-2413: who asks. `app` (the phone) brings the browser back to `mutaba3a://auth/tax-authority?taxAuthority=<outcome>`; with `returnTo` it answers 422 RETURN_TO_NOT_ALLOWED. Since 1.551.0-mut2413.' }),
  })
  .openapi('TaxAuthorityConnectRequest');

export const TaxAuthorityConnectSchema = z.object({ authorizeUrl: z.string().url().openapi({ description: 'Open it in the browser: the Tax Authority sign-in' }) }).openapi('TaxAuthorityConnect');

/** MUT-572: the choice for a held allocation number, naming the held request by its Idempotency-Key. */
export const AllocationDecisionRequestSchema = z
  .object({
    heldKey: z.string().min(8).max(128).openapi({ description: 'The Idempotency-Key of the issue request that was held' }),
    choice: z.enum(['CANCEL', 'FURTHER_OBJECTION']),
  })
  .openapi('AllocationDecisionRequest');
/** MUT-1952 (ADR-560): a held issue, as the owner and the accountant read it. */
export const AllocationHoldSchema = z
  .object({
    heldKey: z.string().openapi({ description: "The held issue's Idempotency-Key: the `heldKey` of the 409 ALLOCATION_HELD refusal and of the decision calls." }),
    docType: z.string(),
    documentDate: z.string(),
    currency: z.string(),
    grossMinor: z.string().openapi({ description: 'The document total, minor units of `currency`, as an integer string (ADR-004).' }),
    customerName: z.string().nullable(),
    authorityMessage: z.string().nullable().openapi({ description: "The Tax Authority's own message, untranslated (Hebrew or English): shown behind \"Show original error\"." }),
    status: z.enum(['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED', 'CANCELLED', 'ISSUED']).openapi({ description: "HELD and REVIEW_REQUESTED wait for the accountant; CONTINUE_APPROVED lets the owner's issue (new key, `withoutAllocation.heldKey`) go through; CANCELLED and ISSUED are final." }),
    decidedVia: z.enum(['OWNER', 'ACCOUNTANT']).nullable(),
    decidedAt: z.string().nullable(),
    createdAt: z.string(),
    entry: z
      .object({ kind: z.enum(['owed', 'received']), id: uuid, shareOf: uuid.nullable() })
      .nullable()
      .optional()
      .openapi({ description: 'MUT-2004: the entry the held issue was for (`fromEntry`; Issue all and a payment’s documents always name one). Null for an issue from no entry and for holds made before 1.438.0-mut2004. Since 1.438.0-mut2004.' }),
  })
  .openapi('AllocationHold');
export const AllocationHoldListSchema = z.object({ holds: z.array(AllocationHoldSchema) }).openapi('AllocationHoldList');
export const ClientAllocationHoldListSchema = z
  .object({ holds: z.array(AllocationHoldSchema), canWrite: z.boolean().openapi({ description: 'Whether this grant may decide (a writing grant, ACCOUNTANT_WRITE on): else the decision call answers 403 ACCOUNTANT_READ_ONLY.' }) })
  .openapi('ClientAllocationHoldList');
export const AccountantHoldDecisionRequestSchema = z
  .object({
    choice: z.enum(['CONTINUE', 'CANCEL', 'FURTHER_OBJECTION']).openapi({ description: "CONTINUE: allow issuing without an allocation number (the owner's client then re-sends the issue). CANCEL: abandon the invoice at the Tax Authority. FURTHER_OBJECTION: ask the Tax Authority for a review." }),
  })
  .openapi('AccountantHoldDecisionRequest');

/** MUT-574 (ADR-553): an allocation-number check, as a draft (the More tool, the drawer, To review) or a saved expense. */
const AllocationMinorSchema = z.string().regex(/^-?[0-9]{1,15}$/).openapi({ description: 'Minor units of the currency, as an integer string (ADR-004).' });
export const AllocationCheckEntrySchema = z.enum(['more', 'expense', 'review']).openapi({ description: 'Where the check was started: the standalone tool in More, the expense drawer or sheet, or To review / the invoice inbox. Audit only.' });
export const AllocationCheckRequestSchema = z
  .object({
    allocationNumber: z.string().min(1).max(80).openapi({ description: 'The full number (up to 30 digits) or its 9 rightmost digits; spaces, dashes and direction marks are dropped.' }),
    entry: AllocationCheckEntrySchema.optional(),
    expected: z
      .object({
        supplierTaxId: z.string().max(20).nullable().optional(),
        occurredOn: IsoDateSchema.nullable().optional(),
        currency: z.string().length(3).nullable().optional(),
        amountMinor: AllocationMinorSchema.nullable().optional().openapi({ description: 'The gross (with VAT).' }),
        netMinor: AllocationMinorSchema.nullable().optional(),
        vatMinor: AllocationMinorSchema.nullable().optional(),
      })
      .optional()
      .openapi({ description: 'What the person has (typed or scanned). Absent fields are not compared; amounts only when `currency` is ILS.' }),
  })
  .openapi('AllocationCheckRequest');
export const AllocationCheckExpenseRequestSchema = z.object({ entry: AllocationCheckEntrySchema.optional() }).openapi('AllocationCheckExpenseRequest');
export const AllocationCheckSchema = z
  .object({
    status: z.enum(['checked', 'mismatch', 'couldnt_check']),
    reason: z.enum(['unknown', 'unavailable', 'reconnect', 'needs_supplier']).nullable().openapi({ description: "Only with couldnt_check: the number is unknown to the Tax Authority, it did not answer, the connection must be renewed, or it needs the supplier's VAT number." }),
    mismatches: z.array(z.object({ field: z.enum(['issuer', 'amount', 'vat', 'date']), expected: z.string(), reported: z.string() })).openapi({ description: 'Each field that differs (amounts in agorot). Nothing is overwritten.' }),
    invoice: z
      .object({
        allocationNumber: z.string().openapi({ description: 'The 9 rightmost digits, what an expense stores.' }),
        supplierTaxId: z.string().nullable(),
        supplierName: z.string().nullable().openapi({ description: "The name of this profile's supplier with that number; null when there is none (look it up with /v1/business-lookup)." }),
        vendorId: z.string().uuid().nullable(),
        invoiceType: z.number().int().nullable().openapi({ description: '305 tax invoice, 320 tax invoice-receipt, 330 credit…' }),
        referenceNumber: z.string().nullable(),
        invoiceDate: IsoDateSchema.nullable(),
        currency: z.literal('ILS'),
        amountMinor: AllocationMinorSchema.nullable(),
        netMinor: AllocationMinorSchema.nullable(),
        vatMinor: AllocationMinorSchema.nullable(),
      })
      .nullable()
      .openapi({ description: 'What the Tax Authority reported: the fill. Null unless the number was found.' }),
  })
  .openapi('AllocationCheck');
/** MUT-570: the document styles a business can pick, in the order to show them. */
export const IssuingStylesSchema = z
  .object({ styles: z.array(z.object({ key: z.string().openapi({ description: 'The value PUT /v1/issuer/defaults takes as documentStyle' }) })) })
  .openapi('IssuingStyles');

/** MUT-647: an invoice issued elsewhere, attached to an Owed or a Received. Never numbered by MTB3A. */
export const ExternalEntryKindSchema = z.enum(['OWED', 'RECEIVED']).openapi('ExternalEntryKind');
export const ExternalInvoiceSchema = z
  .object({
    openInquiry: OpenInquirySchema.optional(),
    id: z.string().uuid(),
    entryKind: ExternalEntryKindSchema,
    entryId: z.string().uuid(),
    number: z.string(),
    documentDate: z.string().openapi({ description: 'YYYY-MM-DD, as printed on the invoice' }),
    attachmentId: z.string().uuid(),
    filename: z.string(),
    mimeType: z.string(),
    createdAt: z.string().datetime(),
    /** MUT-507: one of several originals behind one entry (a day's walk-in sales). */
    part: z.boolean(),
    /** MUT-507: what the document is; null on links made before (read by entry kind: OWED a tax invoice, RECEIVED an invoice-receipt). */
    docType: z.enum(['TAX_INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'DAILY_SUMMARY']).nullable(),
  })
  .openapi('ExternalInvoice');
export const ExternalInvoiceListSchema = z.object({ items: z.array(ExternalInvoiceSchema) }).openapi('ExternalInvoiceList');
export const ExternalInvoiceReadingSchema = z
  .object({
    read: z.boolean().openapi({ description: 'false when no reader is configured or it could not read the file: the person types the fields' }),
    number: z.string().nullable(),
    documentDate: z.string().nullable(),
    amount: z.string().nullable().openapi({ description: 'The total printed on the invoice, a decimal string' }),
  })
  .openapi('ExternalInvoiceReading');
export const ExternalInvoiceListQuerySchema = z.object({
  entryKind: ExternalEntryKindSchema.optional().openapi({ description: 'OWED or RECEIVED; without it (or without ids) the list is empty' }),
  entryIds: z
    .string()
    .optional()
    .openapi({ description: 'Comma-separated entry ids (at most 100): the page of Owed or Received on screen' })
    .transform((v) => (v ?? '').split(',').map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.string().uuid()).max(100)),
  from: IsoDateSchema.optional().openapi({ description: 'MUT-1451: with `to` and no entry ids, every live invoice whose document date is in the range (the client book gallery); newest first, at most 500. Since 1.359.0-mut1451.' }),
  to: IsoDateSchema.optional().openapi({ description: 'MUT-1451: see `from`.' }),
});
export const AttachExternalInvoiceQuerySchema = z.object({
  entryKind: ExternalEntryKindSchema,
  entryId: z.string().uuid(),
  number: z.string().trim().min(1).max(64),
  documentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD'),
  filename: z.string().trim().min(1).max(200),
});
export const ExternalInvoiceIdParamSchema = z.object({ externalInvoiceId: z.string().uuid() });
export const ExternalInvoiceFileSchema = z.object({ url: z.string(), expiresAt: z.string().datetime() }).openapi('ExternalInvoiceFile');

/** MUT-646: the setup's defaults step. Replaces all of them; If-Match is the details' version. */
export const IssuerDefaultsRequestSchema = z
  .object({
    documentStyle: z.enum(DOCUMENT_STYLES).openapi({ description: 'The layout new documents print in' }),
    ink: z.enum(INK_COLOURS).openapi({ description: 'Black or blue ink on white paper' }),
    defaultLanguage: DocumentLanguageSchema,
    pricesIncludeVat: z.boolean(),
    paymentTermsDays: z.number().int().min(0).max(365).nullable().optional().openapi({ description: 'A tax invoice’s default due date, in days after its date' }),
    bankDetails: z.string().trim().max(300).nullable().optional().openapi({ description: 'Printed for paying by transfer' }),
    footerNote: z.string().trim().max(300).nullable().optional().openapi({ description: 'Printed at the foot of every document' }),
    offerAfterSave: z.boolean().optional().openapi({ description: 'MUT-648: after saving an Owed or a Received, offer to issue its document (unchanged when omitted)' }),
    defaultDocumentsPreference: DocumentsPreferenceSchema.optional().openapi({ description: 'MUT-660: the documents a client with no preference is due (unchanged when omitted)' }),
    offerSendAfterIssue: z.boolean().optional().openapi({ description: 'MUT-1621: after issuing, clients offer the Send drawer (unchanged when omitted)' }),
    accent: z.enum(ACCENT_KEYS).nullable().optional().openapi({ description: 'MUT-1633: an accent preset, or null for the style’s default (unchanged when omitted)' }),
    signLine: z.boolean().optional().openapi({ description: 'MUT-1633: end new documents with a line to sign by hand (unchanged when omitted)' }),
    signerName: z.string().trim().max(SIGNER_NAME_MAX_LENGTH).nullable().optional().openapi({ description: 'MUT-1633: printed under the signature image; empty or null clears it (unchanged when omitted)' }),
  })
  .openapi('IssuerDefaultsRequest');

/** MUT-646: "already issuing elsewhere?" — answered once; the numbers follow D3 (refused once that type has documents). */
export const IssuingNumberingRequestSchema = z
  .object({
    alreadyIssuing: z.boolean(),
    starts: z
      .object(Object.fromEntries(IssuedDocTypeSchema.options.map((t) => [t, z.number().int().min(1).max(999_999_999).optional()])) as Record<z.infer<typeof IssuedDocTypeSchema>, z.ZodOptional<z.ZodNumber>>)
      .strict()
      .optional()
      .openapi({ description: 'The next number per document type, when moving from another tool' }),
  })
  .openapi('IssuingNumberingRequest');

/** MUT-743: the query of the rules read. */
export const IssuingRulesQuerySchema = z.object({
  country: z.string().regex(/^[A-Z]{2}$/).optional().openapi({ description: 'MUT-743: ISO 3166-1 alpha-2. Absent: the issuer details’ country, or the default country before they are saved. Lets the setup ask about a country before anything is saved.' }),
});

/**
 * MUT-2143 (ADR-639, Basel's pick C with the Document types switch; ux-refined §0): one switchable document type. The
 * clients render `enabled` as the switch and `offer` in the issue form; they decide nothing themselves.
 */
export const DocumentTypeSettingSchema = z
  .object({
    type: IssuedDocTypeSchema,
    enabled: z.boolean().openapi({ description: 'The switch: the business can issue this type.' }),
    source: z.enum(['INFERRED', 'PERSON']).openapi({ description: 'PERSON: the owner set the switch (it wins for good). INFERRED: read from the business\'s own records.' }),
    offer: z.enum(['CHIP', 'MORE', 'HIDDEN']).openapi({ description: 'Where the issue form offers the type: CHIP (a goods signal: a GOODS line or a delivery note issued; or the person turned it on), MORE (behind More types: nothing read either way), HIDDEN (proven services: 5 or more documents, every line a service; or the person turned it off). HIDDEN is gone everywhere, and issuing it is 422 DOCUMENT_TYPE_OFF.' }),
  })
  .openapi('DocumentTypeSetting', { description: `MUT-2143 (ADR-639). ${DELIVERY_NOTE_SINCE}` });
export const IssuingRulesSchema = z
  .object({
    country: z.string(),
    live: z.boolean().openapi({ description: 'False when invoicing is not available for this country yet (it is not on INVOICING_JURISDICTIONS or has no pack): `rules` is null and clients show "not available yet".' }),
    rulesVersion: z.string().nullable().openapi({ description: 'The jurisdiction pack’s version; null when not live.' }),
    rules: z
      .object({
        currency: z
          .object({
            base: z.string(),
            issuing: z.array(z.string()),
            foreign: z.array(z.string()).openapi({ description: 'MUT-667 (ADR-544): the currencies a document may also be issued in, with its shekel equivalent at the official rate (Israel: USD, EUR, JOD), while the profile owner holds `issuing_foreign_currency`; empty otherwise. Since 1.417.0-mut667.' }),
            rateSource: z.string().nullable().openapi({ description: 'MUT-667: the official rate of `foreign` (Israel: BOI, the Bank of Israel representative rate); null when `foreign` is empty. Since 1.417.0-mut667.' }),
          })
          .openapi({ description: 'The currency documents are issued in and what an amount is shown in.' }),
        languages: z.object({ available: z.array(z.string()), default: z.string() }).openapi({ description: 'Document languages offered (a subset of he, ar, en) and the one a new business starts with.' }),
        taxId: z.object({ scheme: z.string(), pattern: z.string(), maxLength: z.number().int() }).openapi({ description: 'How a typed tax number is masked: the regular expression (source) and the longest length. The server’s check is the authority (422 VAT_ID_INVALID).' }),
        vat: z.object({ perLineExemption: z.boolean(), setByBusiness: z.boolean().openapi({ description: `MUT-2419 (ADR-785): the country sets no rate here: the business names its own tax and rate (\`tax\` on PUT /v1/issuer) and a line may change it (\`taxRateBasisPoints\`). ${OWN_TAX_SINCE}` }) }).openapi({ description: 'Whether one line of a document may be marked VAT-exempt.' }),
        documentTypes: z.array(z.object({ type: IssuedDocTypeSchema, vatBearing: z.boolean(), takesPayment: z.boolean(), hasDueDate: z.boolean(), hasValidUntil: z.boolean().openapi({ description: 'MUT-1975: the form asks for a valid-until date (a quote). Since 1.450.0-mut1975.' }), needsCustomer: z.boolean(), pricesOptional: z.boolean().openapi({ description: `MUT-2143: lines may leave the price out (a delivery note): with none, no totals. ${DELIVERY_NOTE_SINCE}` }), hasUnit: z.boolean().openapi({ description: `MUT-2143: each line asks for a unit of measure. ${DELIVERY_NOTE_SINCE}` }), hasExitTime: z.boolean().openapi({ description: `MUT-2143: the form asks when the goods left (HH:mm, optional). ${DELIVERY_NOTE_SINCE}` }) })).openapi({ description: 'Each document type and what its form asks of the person. MUT-1975: QUOTE only while the `quotes` feature is on.' }),
        dealerTypes: z
          .array(
            z.object({
              value: DealerTypeSchema,
              labelKey: z.string().openapi({ description: 'The key the client looks its label up by (the copy stays in the client’s own translations): `<country>.<value>`.' }),
              issues: z.array(IssuedDocTypeSchema).openapi({ description: 'The document types this business type may issue, in the order shown.' }),
              exemptFromVat: z.boolean(),
              defaultType: IssuedDocTypeSchema,
              entryTypes: z.object({ owed: z.array(IssuedDocTypeSchema), received: z.array(IssuedDocTypeSchema) }).openapi({ description: 'What an entry already recorded may become: an Owed one, a Received one.' }),
              quoteTargets: z.array(IssuedDocTypeSchema).openapi({ description: 'MUT-1975 (ADR-627): what a quote of this business type converts into, in the order offered; empty while the `quotes` feature is off. Since 1.450.0-mut1975.' }),
              nextSteps: z
                .array(z.object({ from: IssuedDocTypeSchema, when: z.enum(NEXT_STEP_WHENS), action: z.enum(NEXT_STEP_ACTIONS), to: IssuedDocTypeSchema, main: z.union([z.literal(true), z.literal('BY_PREFERENCE')]).nullable() }))
                .optional()
                .openapi({ description: `MUT-2152 (ADR-637): the flow map: each document's legal next steps for this business type, in the order offered. \`when\` OPEN: while something is left to collect or issue; WITHOUT_TAX_DOCUMENT (MUT-2167): a receipt no tax invoice documents yet. \`main\` true: the main step; BY_PREFERENCE: main when its type is the one the client's documents preference names; null: an other step. Display only (each document's own \`nextSteps\` is what to offer; the server still refuses what the pack refuses). Issue from quote rows only while \`quotes\` is on. Absent while \`document_flow\` is off. ${DOCUMENT_FLOW_SINCE}` }),
            }),
          )
          .openapi({ description: 'The business types offered, in the order shown (a subset of the closed DealerType list).' }),
        clearance: z.object({ kind: z.string() }).nullable().openapi({ description: 'The tax authority’s pre-issue clearance (Israel: IL_ALLOCATION); null where the country has none.' }),
        documentTypeSettings: z.array(DocumentTypeSettingSchema).optional().openapi({ description: `MUT-2143 (ADR-639, Basel's pick C): each switchable document type's switch and where the issue form offers it (CHIP, MORE behind More types, HIDDEN). \`issues\` lists a type whose offer is CHIP or MORE. Absent while the \`delivery_notes\` feature is off. ${DELIVERY_NOTE_SINCE}` }),
        vatTreatments: z
          .array(z.object({ value: z.enum(['STANDARD', 'ZERO_RATED_EXPORT']), legendKey: z.string().nullable() }))
          .openapi({ description: 'MUT-1866 (ADR-544): the VAT treatments a VAT-bearing document may take, in the order shown, with the key of the legend it prints (`IL.ZERO_RATED_EXPORT`: section 30(a)(5)); STANDARD only while the profile owner does not hold `issuing_foreign_currency`. Since 1.418.0-mut1866.' }),
      })
      .nullable(),
  })
  .openapi('IssuingRules', { description: 'MUT-743 (ADR-287): what the clients show and ask for in the invoicing setup and the issue drawer, from the issuer’s jurisdiction pack. Since 1.149.0-mut743.' });

/** MUT-1607: the due offset a new invoice starts with. */
export const DueSuggestionQuerySchema = z.object({ customerId: uuid.optional().openapi({ description: 'The invoice\'s customer; without one, the profile\'s last due offset.' }) });
export const DueSuggestionSchema = z
  .object({
    days: z.number().int().min(0).nullable().openapi({ description: 'Days after the document date; null when there is nothing to suggest.' }),
    source: z.enum(['CUSTOMER', 'PROFILE', 'TERMS', 'NONE']).openapi({ description: 'CUSTOMER: this customer\'s last invoice or payment request. PROFILE: the profile\'s last. TERMS: the legacy payment-terms default. NONE.' }),
  })
  .openapi('DueSuggestion', { description: 'MUT-1607: the due date a new tax invoice or payment request starts with. Since 1.345.0-mut1607.' });

/** MUT-2217 (epic MUT-2005): the order number the issue drawer prefills for a customer. */
export const OrderRefSuggestionQuerySchema = z.object({ customerId: uuid.openapi({ description: 'The customer being issued to.' }) });
export const OrderRefSuggestionSchema = z
  .object({
    customerOrderRef: z.string().nullable().openapi({ description: 'The customer order number on this customer\'s newest document that carries one (credit notes excluded); null when none ever did.' }),
  })
  .openapi('OrderRefSuggestion', { description: 'MUT-2217: the customer\'s last order number, to prefill a new document.' });

/** MUT-2151 (epic MUT-2132, ADR-637): the document type the issue form opens on. */
export const TypeSuggestionQuerySchema = z.object({ customerId: uuid.optional().openapi({ description: 'The client being issued to; without one, the business\'s last opening document, then the default.' }) });
export const TypeSuggestionSchema = z
  .object({
    docType: IssuedDocTypeSchema,
    source: z.enum(['PREFERENCE', 'LAST_TO_CLIENT', 'LAST_BY_BUSINESS', 'PROFILE_PREFERENCE', 'DEFAULT']).openapi({ description: 'PREFERENCE: the client\'s documents preference. LAST_TO_CLIENT: the last opening document issued to this client. LAST_BY_BUSINESS: the last one this profile issued. PROFILE_PREFERENCE: the profile\'s default documents preference (issuer details). DEFAULT: the jurisdiction pack\'s default for the dealer type. Clients show the suggested mark for the first three only.' }),
    prefill: z
      .object({
        fromDocumentId: uuid.openapi({ description: 'The delivery note the lines come from.' }),
        pricesShown: z.boolean().openapi({ description: 'That note carried prices: start with prices shown.' }),
        lines: z.array(z.object({ description: z.string(), kind: z.enum(['GOODS', 'SERVICE']), quantity: z.string(), unit: z.string().nullable(), unitPrice: AmountSchema.nullable().openapi({ description: 'Null when the note had no prices.' }) })),
      })
      .nullable()
      .optional()
      .openapi({ description: `MUT-2143 (ADR-639, Basel's pick C): when the suggestion is a DELIVERY_NOTE for this client, the lines of the client's last delivery note that stands, to start from (quantities to check, never issued unread). Null otherwise; absent while \`delivery_notes\` is off. ${DELIVERY_NOTE_SINCE}` }),
  })
  .openapi('TypeSuggestion', { description: 'MUT-2151: the type a new document starts on (`docType` is always one the profile\'s dealer type may issue; a quote only while QUOTES is on). An opening document is not a credit note, not issued against another document, not issued from a quote and not cancelled. Read-only; the route answers whatever the ISSUE_FIRST flag says.' });

const SetupStepSchema = z.enum(['done', 'todo', 'later']);
/** MUT-1853: a tax identity field issuing needs (the setup's and the 409's `taxIdentityFields`). */
export const TaxIdentityFieldSchema = z.enum(['businessType', 'legalName', 'companyNumber', 'idNumber']).openapi('TaxIdentityIssuingField');
/** MUT-1740: GET /v1/issuing/setup's query on a firm managed in Malafat. */
export const IssuingSetupQuerySchema = z.object({
  language: z.enum(['ar', 'he', 'en']).optional().openapi({ description: 'The document language `missingItems` is for; default the default document language' }),
  returnTo: z.string().max(2000).optional().openapi({ description: 'A page of this portal; added to each `fixUrl` so Malafat can send the person back' }),
});

const MissingItemSchema = z
  .object({
    item: z.enum(['firmName', 'address', 'contact', 'vatId', 'dealerType', 'numbering', 'footer', 'taxIdentity']).openapi({ description: 'MUT-1853 (since 1.419.0-mut1853): taxIdentity = the firm’s tax identity in MTB3A’s Business details lacks what issuing needs (`taxIdentityFields`). MUT-1883 (since 1.457.0-mut1883): contact = neither a phone nor an email is set (one is required to issue; a website alone does not count, MUT-1617).' }),
    source: z.enum(['brand', 'invoicing']).openapi({ description: 'brand = the business’s branding (edited in MTB3A since MUT-1883); invoicing = Malafat’s invoicing section' }),
    required: z.boolean().openapi({ description: 'false for what does not stop issuing (a footer too long to print)' }),
    fixIn: z.enum(['MTB3A', 'MALAFAT']).openapi({ description: 'MUT-1883 (since 1.457.0-mut1883): where it is fixed: MTB3A (branding and Business details: firmName, address, contact, footer, taxIdentity; and vatId and dealerType with ONE_BUSINESS_IDENTITY on) or Malafat (its invoicing items: numbering, and vatId and dealerType while it is off). Show the MTB3A label for MTB3A.' }),
    fixUrl: z.string().optional().openapi({ description: 'Where to fix it. MTB3A: the portal page (Business details, or the brand editor’s tab), for every role that opens it, when this server knows its portal origin. MALAFAT: Malafat’s page, for a Partner only, from the link templates kept on the firm’s Malafat connection.' }),
  })
  .openapi('IssuingMissingItem');

/** MUT-1962 (MUT-1949, ADR-554): the business's identity as the Invoicing step shows it (Business details own it). */
export const IssuingIdentitySchema = z
  .object({
    legalName: z.string().nullable(),
    businessType: BusinessTypeSchema.nullable(),
    number: z
      .object({
        kind: z.enum(['companyNumber', 'vatFileNumber', 'idNumber']).openapi({ description: 'Which number documents print: a company’s, nonprofit’s or partnership’s company number; a dealer’s VAT file, else their ID.' }),
        value: z.string().nullable().openapi({ description: 'The number; null for an ID number (only its last 4 are shown here).' }),
        last4: z.string(),
      })
      .nullable()
      .openapi({ description: 'The number documents print; null while the type has none.' }),
    address: z.object({ line1: z.string(), city: z.string() }).nullable().openapi({ description: 'The profile’s address; null while it has none.' }),
    gaps: z.array(TaxIdentityFieldSchema).openapi({ description: 'What Business details still lack to issue (as `taxIdentityFields`).' }),
    addressMissing: z.boolean(),
    complete: z.boolean().openapi({ description: 'No gaps and an address.' }),
  })
  .openapi('IssuingIdentity');

export const IssuingSetupSchema = z
  .object({
    steps: z.object({ details: SetupStepSchema, logo: SetupStepSchema, defaults: SetupStepSchema, numbering: SetupStepSchema, taxAuthority: SetupStepSchema }),
    canIssue: z.boolean(),
    missing: z.array(z.enum(['DETAILS', 'NUMBERING', 'TAX_IDENTITY'])).openapi({ description: 'What blocks issuing (empty when canIssue). MUT-1853 (since 1.419.0-mut1853, only with `tax_details_required`): TAX_IDENTITY = the business profile’s tax identity lacks `taxIdentityFields`; it is fixed with PUT /v1/profiles/{id}/tax-identity (owners and co-owners).' }),
    fields: z.array(z.enum(['address', 'city', 'phone|email'])).openapi({ description: 'MUT-1617: what the business details still lack to issue (a missing row lacks all three, less a phone or email held on the profile, MUT-2791); empty when the details are complete. Additive.' }),
    taxIdentityFields: z.array(TaxIdentityFieldSchema).optional().openapi({ description: 'MUT-1853 (ADR-541): with TAX_IDENTITY, what the tax identity lacks, in the form’s order (without a business type only it and the legal name; the number follows the type). Absent otherwise. Since 1.419.0-mut1853.' }),
    ownerRemindedAt: z.string().datetime().nullable().optional().openapi({ description: 'MUT-1853 (Q4): when a bookkeeper last reminded the owners to complete the tax details (POST /v1/profiles/{id}/tax-identity/remind); null never. Present only with `tax_details_required` on a business profile. Since 1.419.0-mut1853.' }),
    introSeen: z.boolean(),
    hasLogo: z.boolean(),
    hasSignature: z.boolean().openapi({ description: 'MUT-1633: a signature image is set. Additive since 1.361.0-mut1633.' }),
    hasStamp: z.boolean().openapi({ description: 'MUT-1633: a stamp image is set. Additive since 1.361.0-mut1633.' }),
    country: z.string().nullable().openapi({ description: 'MUT-740: the issuer details’ country; null before they are saved' }),
    countryLocked: z.boolean().openapi({ description: 'MUT-740: a document has been issued, so the country can no longer change (409 COUNTRY_LOCKED). Additive since 1.147.0-mut740.' }),
    liveJurisdictions: z.array(z.string()).openapi({ description: 'MUT-740: the countries whose invoicing rules are live on this server; clients offer issuing only for these. Additive since 1.147.0-mut740.' }),
    missingItems: z.array(MissingItemSchema).optional().openapi({ description: 'MUT-1740: on a firm managed in Malafat, what is missing to issue (and the footer, when too long). Since 1.392.0-mut1740.' }),
    managedBy: z.literal('MALAFAT').optional().openapi({ description: 'MUT-726 (ADR-513 d5): this firm’s invoicing setup is managed in Malafat (read-only here; Malafat’s Partner edits it). Absent elsewhere. Since 1.391.0-mut726.' }),
    identity: IssuingIdentitySchema.optional().openapi({ description: 'MUT-1962 (ADR-554): what Business details and the profile hold, shown as done in the Invoicing step. Present only with `one_business_identity` on a business profile not managed in Malafat. Since 1.427.0-mut1962.' }),
  })
  .openapi('IssuingSetup');

export const IssuingCounterSchema = z.object({ docType: IssuedDocTypeSchema, start: z.number().int(), next: z.number().int(), hasDocuments: z.boolean() }).openapi('IssuingCounter');
export const IssuingSettingsSchema = z
  .object({
    counters: z.array(IssuingCounterSchema),
    managedBy: z.literal('MALAFAT').optional().openapi({ description: 'MUT-726: the numbering is managed in Malafat. Since 1.391.0-mut726.' }),
    documentTypeSettings: z.array(DocumentTypeSettingSchema).optional().openapi({ description: `MUT-2143 (ADR-639, Basel's pick C): each switchable document type (today only DELIVERY_NOTE), as in the rules. Absent while the \`delivery_notes\` feature is off, and before the issuer details exist. ${DELIVERY_NOTE_SINCE}` }),
  })
  .openapi('IssuingSettings');
export const IssuingSettingsPatchSchema = z
  .object({
    documentTypes: z
      .object({ DELIVERY_NOTE: z.boolean().nullable().optional() })
      .strict()
      .openapi({ description: 'Per switchable type: true or false is the owner\'s choice, which wins for good; null returns it to what the records say; absent leaves it.' }),
  })
  .strict()
  .openapi('IssuingSettingsPatch', { description: `MUT-2143 (ADR-639). ${DELIVERY_NOTE_SINCE}` });
export const StartingNumberRequestSchema = z.object({ start: z.number().int().min(1).max(999_999_999) }).openapi('StartingNumberRequest');
export const IssuedDocTypeParamSchema = z.object({ docType: IssuedDocTypeSchema });

const IssueLineRequestSchema = z.object({
  description: z.string().max(300),
  kind: z.enum(['GOODS', 'SERVICE']),
  quantity: z.string().openapi({ description: 'Positive, up to 3 decimals, e.g. "40" or "1.5"' }),
  unitPrice: AmountSchema.optional().openapi({ description: `Required, except on a type whose rules say \`pricesOptional\` (MUT-2143: a delivery note, where a missing price is no price and the line counts 0); else 422 FIELD_NOT_ALLOWED_FOR_TYPE (field unitPrice). Optional ${DELIVERY_NOTE_SINCE}` }),
  discount: AmountSchema.optional(),
  pricesIncludeVat: z.boolean().optional().openapi({ description: 'V1-a: overrides the document for this line' }),
  vatExempt: z.boolean().optional().openapi({ description: 'No VAT on this line' }),
  taxRateBasisPoints: RateSchema.optional().openapi({ description: `MUT-2419: this line's own rate, 0 included; absent = the business's. 422 TAX_RATE_SET_BY_COUNTRY where the country sets the rate, TAX_NOT_SET while the business charges none. ${OWN_TAX_SINCE}` }),
  savedItemId: z.string().uuid().optional().openapi({ description: 'MUT-2007: the saved item this line was filled from. The line is a copy; the id only counts the item\'s use when the document is issued (a preview ignores it).' }),
  unit: z.string().trim().min(1).max(MAX_UNIT_LENGTH).optional().openapi({ description: `MUT-2143 (ADR-639): the unit of measure as typed (e.g. head, kg), on a type whose rules say \`hasUnit\` (a delivery note) only; else 422 FIELD_NOT_ALLOWED_FOR_TYPE (field unit). Absent: none printed (the uniform file writes יחידה). ${DELIVERY_NOTE_SINCE}` }),
});

/** MUT-1615: the unsaved letterhead choices the preview PDF draws, on a fixed sample document. */
export const LetterheadPreviewRequestSchema = z
  .object({
    style: z.enum(DOCUMENT_STYLES),
    accent: z.enum(ACCENT_KEYS).nullable().optional().openapi({ description: 'null or absent = the style’s default' }),
    language: DocumentLanguageSchema,
    signLine: z.boolean().optional(),
    signerName: z.string().trim().max(SIGNER_NAME_MAX_LENGTH).nullable().optional(),
    sample: z.enum(['TAX_INVOICE', 'RECEIPT', 'PAYMENT_REQUEST']).optional().openapi({ description: 'The sample document type; default TAX_INVOICE' }),
    logo: z.enum(['current', 'none']).optional().openapi({ description: 'current (default) prints the saved logo' }),
    signature: z.enum(['current', 'none']).optional().openapi({ description: 'current (default) prints the saved signature image, under the signer name' }),
    stamp: z.enum(['current', 'none']).optional().openapi({ description: 'current (default) prints the saved stamp image' }),
    pageLayout: BrandPageLayoutInputSchema.nullable()
      .optional()
      .openapi({ description: 'MUT-2106 (PAGE_LAYOUT; 422 PAGE_LAYOUT_OFF while it is off): an unsaved page layout to draw; null = the style’s own layout; absent = the profile’s saved one. The answer’s X-Page-Count is the sample’s page count. Since 1.496.0-mut2105.' }),
  })
  .openapi('LetterheadPreviewRequest');

/** MUT-1273: the terminal slip's details. A card number is never taken: the approval code may not look like one. */
const IssueCardSchema = z
  .object({
    last4: z.string().regex(/^\d{4}$/, 'the last 4 digits').optional(),
    acquirer: z.enum(CARD_ACQUIRERS).optional(),
    dealType: z.enum(CARD_DEAL_TYPES).optional(),
    installments: z.number().int().min(2).max(36).optional(),
    approvalCode: z.string().trim().min(1).max(20).refine((v) => !/\d{12}/.test(v.replace(/[\s-]/g, '')), 'not a card number').optional(),
  })
  .refine((c) => c.installments === undefined || c.dealType === 'INSTALLMENTS', { message: 'installments only with INSTALLMENTS', path: ['installments'] })
  .openapi({ description: 'MUT-1273: only with method CARD (422 FIELD_NOT_ALLOWED_FOR_TYPE, field payment.card). Since 1.536.0-mut1273.' });

/** MUT-1443: the cheque an issued payment line prints. */
const IssueChequeSchema = z
  .object({ number: ChequeInputSchema.shape.number, bankCode: ChequeInputSchema.shape.bankCode, branch: ChequeInputSchema.shape.branch, account: ChequeInputSchema.shape.account, maturityOn: IsoDateSchema })
  .strict();

/** MUT-1481 (ADR-534): one line of how a receipt or invoice-receipt was paid. */
const IssuePaymentLineRequestSchema = z
  .object({
    method: PaymentMethodSchema,
    amount: AmountSchema.openapi({ description: 'Positive, in the document\'s currency' }),
    receivedOn: IsoDateSchema,
    reference: z.string().trim().max(100).nullable().optional().openapi({ description: 'Required for OTHER (e.g. "Bit")' }),
    cheque: IssueChequeSchema.optional().openapi({ description: 'Required for CHEQUE; checked as on recording; 422 FEATURE_OFF while CHEQUES is off' }),
    cardLast4: z.string().regex(/^\d{4}$/, 'the last 4 digits').nullable().optional().openapi({ description: 'CARD only: the last 4 digits; never the full number' }),
    cardIssuer: z.string().trim().max(20).nullable().optional().openapi({ description: 'CARD only: the card company, e.g. "Isracard"' }),
    tendered: AmountSchema.nullable().optional().openapi({ description: 'CASH only: what was handed over; the change (tendered − amount) is printed and returned, never counted as money in' }),
  })
  .strict()
  .openapi('IssuePaymentLine');

/** MUT-1975 (N8): how much of a quote a conversion covers. */
const QuoteShareSchema = z
  .discriminatedUnion('mode', [
    z.object({ mode: z.literal('FULL') }),
    z.object({ mode: z.literal('PERCENT'), percent: z.string().max(8).openapi({ description: 'Of the quote: above 0, at most 100, up to 2 decimals ("12.5"); the share is rounded half up to the minor unit.' }) }),
    z.object({ mode: z.literal('AMOUNT'), amount: AmountSchema }),
  ])
  .openapi('QuoteShare', { description: `FULL: what remains, exactly. PERCENT: of the quoted gross. AMOUNT: as typed. Each counts the share chosen, whatever the issued total (N3). ${QUOTE_SINCE}` });

/** MUT-1975: the lines a conversion starts with, as the drawer fills them in (the request's line fields). */
const ConvertStartSchema = z
  .object({
    lines: z.array(z.object({ description: z.string(), kind: z.enum(['GOODS', 'SERVICE']), quantity: z.string(), unitPrice: AmountSchema, discount: AmountSchema, pricesIncludeVat: z.boolean(), vatExempt: z.boolean(), taxRateBasisPoints: RateSchema.optional() })),
    discount: AmountSchema,
    pricesIncludeVat: z.boolean(),
    customerOrderRef: z.string().nullable().openapi({ description: `MUT-2056: the quote's customer order number (the drawer may change it); null when none. Since ${ORDER_REF_SINCE}.` }),
  })
  .openapi('QuoteConvertStart', { description: `MUT-1975 (N1, N2): FULL on a quote with no conversion yet: its own lines; anything else: one line naming the quote and the share (one per VAT treatment), VAT included. ${QUOTE_SINCE}` });

export const QuoteConvertStartQuerySchema = z.object({
  docType: IssuedDocTypeSchema,
  mode: z.enum(['FULL', 'PERCENT', 'AMOUNT']),
  percent: z.string().max(8).optional(),
  amount: AmountSchema.optional(),
});
export const QuoteConvertStartResponseSchema = z
  .object({ covers: AmountSchema, remainingAfter: AmountSchema, start: ConvertStartSchema })
  .openapi('QuoteConvertStartAnswer', { description: `MUT-1975: what a conversion would cover, what would remain, and the lines it starts with. ${QUOTE_SINCE}` });

export const IssueDocumentRequestSchema = z
  .object({
    docType: IssuedDocTypeSchema,
    documentDate: IsoDateSchema,
    currency: CurrencySchema.openapi({
      description:
        'The document\'s currency. ILS; MUT-667 (ADR-544): also the issuing rules\' `currency.foreign` (USD, EUR, JOD) while the profile owner holds `issuing_foreign_currency`, else 422 CURRENCY_NOT_SUPPORTED as before. A foreign-currency document keeps its own amounts and carries its shekel equivalent (`fx`) at the Bank of Israel representative rate published on or before its date, frozen at issue (422 FX_RATE_UNAVAILABLE when there is none: nothing is issued or numbered). A credit note is in its original\'s currency (422 CURRENCY_MISMATCH) and keeps its rate. Was the literal ILS before 1.417.0-mut667.',
    }),
    vatTreatment: z
      .enum(['STANDARD', 'ZERO_RATED_EXPORT'])
      .optional()
      .openapi({
        description:
          'MUT-1866 (ADR-544): ZERO_RATED_EXPORT puts every line at 0% VAT with the pack\'s export legend (Israel: VAT Law section 30(a)(5)), in any currency. Absent: the server\'s default, ZERO_RATED_EXPORT for a client abroad (`country` not the issuer\'s, or a client with no country marked ZERO_RATED) on a VAT-bearing document of a dealer who charges VAT, else STANDARD. 422 ZERO_RATED_NEEDS_FOREIGN_CUSTOMER for a client in Israel, VAT_TREATMENT_NOT_APPLICABLE on a document without VAT (a receipt, an exempt dealer), VAT_TREATMENT_FIXED_BY_ORIGINAL on a credit note (it keeps its original\'s), FEATURE_OFF while the profile owner does not hold `issuing_foreign_currency`. Since 1.418.0-mut1866.',
      }),
    fxRateOverride: z
      .object({ rate: z.string().max(16).openapi({ description: 'Shekels per 1 unit of `currency`: above 0, at most 6 digits before the point and 4 after it (422 FX_RATE_INVALID)', example: '3.6512' }) })
      .optional()
      .openapi({
        description:
          'MUT-667 (T3b): the person\'s own rate for this document, replacing the official one (`fx.source` ISSUER, dated the document date; the official one is kept in `fx.proposed` when there was one). Also accepted when no official rate is available. 422 FX_RATE_NOT_APPLICABLE on a document in ILS; 422 FX_RATE_FIXED_BY_ORIGINAL on a credit note. Since 1.417.0-mut667.',
      }),
    language: DocumentLanguageSchema,
    customerId: uuid.nullable().optional().openapi({ description: 'Required except for a receipt' }),
    walkIn: z
      .object({
        name: z.string().trim().max(100).optional(),
        phone: z.string().trim().max(20).optional(),
        taxId: z.string().trim().max(32).optional().openapi({ description: 'The buyer’s VAT file, company or ID number (422 VAT_ID_INVALID, field walkIn.taxId). With one, a tax invoice/receipt at or over the allocation threshold needs its allocation number like a named client’s.' }),
        address: z.string().trim().max(200).optional(),
      })
      .optional()
      .openapi({ description: 'MUT-1177: a sale to a walk-in buyer, on an invoice-receipt or a receipt (all fields optional; `{}` is anonymous). No client record is made or listed: the document has `customerId: null` and `customer.walkIn: true`. Not with customerId, skipCustomer, fromEntry, fromQuote, fromRepeat, appliesToDocumentId or projectId (422 FIELD_NOT_ALLOWED_FOR_TYPE, field walkIn), and not on another type. Since 1.535.0-mut1177.' }),
    projectId: uuid.nullable().optional().openapi({ description: 'MUT-725 (ADR-513 d4): the matter (a project of this profile whose client is `customerId`) the document is for; printed on it. Required on a free-standing document on a Malafat firm (422 MATTER_REQUIRED); a project of another client is 422 PROJECT_CUSTOMER_MISMATCH. Ignored when issued from an entry or as a credit note (they take the entry\'s or the original\'s). Since 1.389.0-mut725.' }),
    dueDate: IsoDateSchema.optional().openapi({ description: 'A tax invoice: when its Owed falls due (default: the document date)' }),
    originalId: uuid.optional().openapi({ description: 'A credit note: the tax invoice or (MUT-643) invoice-receipt it credits' }),
    paidPart: z
      .discriminatedUnion('mode', [
        z.object({ mode: z.literal('KEEP') }),
        z.object({ mode: z.literal('REFUND'), refundedOn: IsoDateSchema, method: z.enum(['CASH', 'BANK', 'CARD']).openapi({ description: 'CARD since 1.536.0-mut1273' }), reference: z.string().max(100).nullable().optional() }),
      ])
      .optional()
      .openapi({
        description:
          'MUT-643 (ADR-276): a credit note reaching past what is still owed into what the client already paid says what happens to that part (the preview\'s `creditNote.paid`). KEEP leaves it with the client as unallocated money; REFUND records it going back (not before the credit note\'s date). Without it such a credit note is 422 ORIGINAL_PAID with `details.paid`. Only on a credit note. Since 1.137.0-mut643.',
      }),
    appliesToDocumentId: uuid.optional().openapi({ description: 'A receipt: the open tax invoice or payment request it pays. With `fromEntry` a payment that paid nothing yet, that payment pays it when it owes that much (MUT-2828); otherwise it is only linked. An invoice-receipt (MUT-662): the payment request it settles (no Owed of its own is posted). A tax invoice (MUT-2167, ADR-642, while `document_flow` is on; else 422 FIELD_NOT_ALLOWED_FOR_TYPE): the receipt it documents, for the receipt\'s client, currency and amount; it posts nothing (no Owed, no Received: the receipt\'s money is the income), links to the receipt\'s Received, reads paid, and its VAT counts once, on its own date. Not with `fromEntry` or `dueDate`. 404 when the receipt is unknown or another client\'s; 409 RECEIPT_ALREADY_DOCUMENTED; 422 RECEIPT_PAYS_INVOICE (the receipt pays an invoice or an Owed), RECEIPT_REVERSED, CURRENCY_MISMATCH, AMOUNT_MISMATCH. Since 1.464.0-mut2167. MUT-2168: or the transaction invoice whose open amount it bills (its gross less what its documents cover, which must be what its Owed still owes): it posts no Owed of its own, bills the request\'s Owed (`shareReceivableId`) and closes the request, which then refuses a tax invoice/receipt or receipt (409 REQUEST_SETTLED; payments are receipts against the 305). 409 REQUEST_SETTLED when nothing is left; 422 AMOUNT_MISMATCH. Since 1.469.0-mut2168.' }),
    payment: z
      .object({
        method: PaymentMethodSchema,
        reference: z.string().max(100).nullable().optional(),
        receivedOn: IsoDateSchema,
        card: IssueCardSchema.optional(),
        cheque: IssueChequeSchema.optional().openapi({ description: 'MUT-1443: the cheque the receipt prints (and the uniform file writes, 1307–1311); checked as on recording. Only with method CHEQUE (422 CHEQUE_METHOD_MISMATCH); 422 FEATURE_OFF while CHEQUES is off. Since 1.353.0-mut1443.' }),
      })
      .optional()
      .openapi({ description: 'An invoice-receipt or a receipt: how the money came in, as one line for the whole amount. MUT-1448: CHEQUE is 422 VALIDATION_FAILED reason CHEQUE_DETAILS_REQUIRED without `cheque` (MUT-1443); issuing from a Received paid by cheque takes the cheque recorded with it. MUT-1481: send `payments` instead for several lines (not both: 422 PAYMENT_OR_PAYMENTS).' }),
    withholding: withholdingInput.openapi({ description: `MUT-1322 (ADR-705): an invoice-receipt or receipt: the withholding tax the client kept, of the document's gross. The payment lines (or the one \`payment\`) then hold gross − withheld (422 PAYMENT_LINES_TOTAL). Only on 320/400, not with a \`fromEntry\` (the Received's own withholding is used) nor a cheque bundle: else 422 FIELD_NOT_ALLOWED_FOR_TYPE, field withholding. Since 1.501.0-mut1322.` }),
    payments: z
      .array(IssuePaymentLineRequestSchema)
      .min(1)
      .max(24)
      .optional()
      .openapi({
        description:
          'MUT-1481 (ADR-534): an invoice-receipt or a receipt paid in several ways: 1–24 lines, each its own Received with its own method. Not with `payment` (422 PAYMENT_OR_PAYMENTS) nor with a `fromEntry` (the entry says how it was paid). The amounts add up to the document\'s gross (422 PAYMENT_LINES_TOTAL, `details.gross`); VAT stays on the document. More than one line is 422 PAYMENT_LINES_OFF while PAYMENT_LINES is off. Per line (`field` payments[i].…): CHEQUE needs its `cheque` (422 CHEQUE_DETAILS_REQUIRED), OTHER its `reference` (422 REFERENCE_REQUIRED), only CARD takes `cardLast4`/`cardIssuer` and only CASH `tendered` (422 FIELD_NOT_ALLOWED_FOR_METHOD), `tendered` is at least the amount (422 TENDERED_BELOW_AMOUNT). Since 1.408.0-mut1481.',
      }),
    discount: AmountSchema.optional().openapi({ description: 'A discount on the whole document, in the document\'s terms (VAT included or not)' }),
    pricesIncludeVat: z.boolean().optional().openapi({ description: 'V1-a: whether the prices typed include VAT; default from the business details' }),
    fromEntry: z
      .union([
        z.object({
          kind: z.enum(['owed', 'received']),
          id: uuid,
          shareOf: uuid.optional().openapi({ description: 'MUT-85 (ADR-372): a Received that paid several Owed entries: the Owed whose share this document is for (its amount is that share). Received only. Since 1.234.0-mut85.' }),
        }),
        z
          .object({ kind: z.literal('bundle'), bundleId: uuid })
          .openapi({
            description:
              'MUT-1481 (C3): a receipt for a bundle of cheques (POST /v1/cheque-bundles): it takes over every Received of the bundle (no new Received; their allocations stay) and prints one payment line per cheque, from the cheque rows. Receipt only, with no `payment`, `payments` or `appliesToDocumentId`; the gross is the bundle\'s total (422 ENTRY_MISMATCH). 404 when the bundle is unknown or a cheque of it already has a document. Needs PAYMENT_LINES and CHEQUES (422 FEATURE_OFF). Since 1.408.0-mut1481.',
          }),
      ])
      .optional()
      .openapi({ description: 'I1-a: the recorded Owed (tax invoice) or Received (invoice-receipt or receipt) this document is for. The document takes it over; no new Owed or Received is posted. Same customer, currency and amount (422 ENTRY_MISMATCH, `details.mismatch` customer, currency or amount; MUT-1955: the apps show `currency` as the entry\'s locked currency, never a generic error). MUT-1481: or a bundle of cheques (`kind: bundle`).' }),
    notes: z.string().max(1000).nullable().optional(),
    transfer: z
      .object({
        paymentAccountId: uuid.optional().openapi({ description: 'A live BANK account of the profile. Left out: `details` name the account for this document alone (MUT-1620).' }),
        iban: z.boolean().optional().openapi({ description: 'Print the IBAN too. Omitted: yes on an English document, when the account has one.' }),
        details: z
          .object({
            bankCode: z.string().max(8).nullable().optional(),
            bankName: z.string().max(200).nullable().optional(),
            branchCode: z.string().max(10).nullable().optional(),
            accountNumber: z.string().max(40).nullable().optional(),
            holderName: z.string().max(80).nullable().optional(),
            iban: z.string().max(50).nullable().optional(),
          })
          .optional()
          .openapi({ description: 'For an account that is not the one printed on invoices, or for no saved account: its details for this document only (ADR-488 keeps the full number on the printed account alone). Required then, refused for the printed account. With `paymentAccountId` the number must end with that account\'s last 4 digits and a bank named here must be the account\'s; without it a bank (`bankCode` or `bankName`) and the account number are required. Never saved, logged or audited. Since 1.350.0-mut1416.' }),
      })
      .refine((value) => value.paymentAccountId !== undefined || value.details !== undefined, { message: 'name an account or type its details', path: ['paymentAccountId'] })
      .nullable()
      .optional()
      .openapi({
        description:
          'MUT-1607 (ADR-488, BUSINESS_DETAILS; 422 VALIDATION_FAILED reason FEATURE_OFF while off): the account this tax invoice or payment request asks to be paid into. Omitted: the profile\'s printed account when its customers pay by transfer (older clients land here); null: none. Frozen on the document at issue (`issuer.transfer`). 422 reason TRANSFER_ACCOUNT_INVALID (not a live bank account of the profile, or no details), TRANSFER_DETAILS_REQUIRED, DETAILS_NOT_NEEDED, TRANSFER_NOT_FOR_TYPE (any other type, receipts included), and the bank-detail checks (BANK_DETAILS_INVALID, IBAN_INVALID, IBAN_MISMATCH, TAIL_MISMATCH, never echoing a value). MUT-1620: `details` alone (no saved account) types one invoice\'s account. Since 1.345.0-mut1607.',
      }),
    withoutAllocation: z
      .object({ heldKey: z.string().min(8).max(128) })
      .optional()
      .openapi({ description: 'MUT-572: issue without an allocation number after the Tax Authority held one. Names the held request by its Idempotency-Key; the server reports CONTINUE first.' }),
    manualAllocation: z
      .object({
        number: z.string().max(40).openapi({ description: 'The allocation number, nine digits; spaces and dashes are dropped (422 ALLOCATION_NUMBER_INVALID otherwise).' }),
        forNumber: z.number().int().min(1).max(999_999_999).openapi({ description: 'The document number it was requested for: the preview\'s `allocation.nextNumber` at the time.' }),
      })
      .optional()
      .openapi({
        description:
          'MUT-711 (ADR-273): an allocation number the business requested by hand on the Tax Authority site, for a document that needs one when MTB3A cannot request it. Saved with source MANUAL. The number is never reserved: if another document took `forNumber` first, 409 ALLOCATION_NUMBER_MOVED (`details.next`) and nothing is issued. 422 ALLOCATION_NOT_NEEDED for a document that needs none. Since 1.133.0-mut711.',
      }),
    fromQuote: z
      .object({
        id: uuid.openapi({ description: 'The quote this document converts (404 unknown; 422 NOT_A_QUOTE).' }),
        share: QuoteShareSchema,
        outcome: z.enum(['AS_QUOTED', 'NEGOTIATED', 'COUNTER_OFFER']).optional().openapi({ description: 'Why the document differs from what the convert started with. Required (NEGOTIATED or COUNTER_OFFER) when the lines, prices, discount or VAT flags differ (422 CONVERT_OUTCOME_REQUIRED); ignored when nothing differs (AS_QUOTED).' }),
        note: z.string().trim().max(300).nullable().optional().openapi({ description: 'Why it changed, for the business and its accountant; never printed or sent (N7).' }),
      })
      .optional()
      .openapi({
        description: `MUT-1975 (ADR-627): convert a quote. The document type must be one of the issuer's \`quoteTargets\` (422 QUOTE_TARGET_NOT_ALLOWED); the customer and currency are the quote's (422 QUOTE_MISMATCH, \`details.field\`). Not with fromEntry, originalId or appliesToDocumentId (422 FIELD_NOT_ALLOWED_FOR_TYPE). 409 QUOTE_CANCELLED, 409 QUOTE_FULLY_CONVERTED; 422 SHARE_INVALID; 422 SHARE_EXCEEDS_REMAINING (\`details.remaining\`); 409 QUOTE_CHANGED when a FULL share's quote changed since it was read. The document is an ordinary issue (numbering, allocation, the documents cap). 422 FEATURE_OFF while QUOTES is off. ${QUOTE_SINCE}`,
      }),
    fromDeliveryNote: uuid.optional().openapi({
      description:
        'MUT-2539 (ADR-763): the delivery note this invoice bills. A tax invoice, payment request or invoice-receipt for the note\'s customer, not with fromEntry, fromQuote, fromRepeat or appliesToDocumentId (422 FIELD_NOT_ALLOWED_FOR_TYPE). The document is otherwise an ordinary one; it keeps the note\'s id as `originalId`, and the note leaves To issue. 404 for a note unknown or of another customer; 409 DELIVERY_NOTE_CANCELLED; 409 DELIVERY_NOTE_INVOICED while a live invoice bills it. Since 1.594.0-mut2539.',
    }),
    replacesQuoteId: uuid.optional().openapi({
      description:
        'MUT-2545 (ADR-764): a quote only (else 422 FIELD_NOT_ALLOWED_FOR_TYPE): send it as the next round of this quote. The customer and the currency stay the same (422 ROUND_MISMATCH, `details.field`). The earlier quote never changes; it can no longer be accepted, invoiced or cancelled. 409 CONFLICT (details.reason) when it can take no round: QUOTE_REPLACED (a newer round exists), QUOTE_ACCEPTED, QUOTE_INVOICED, QUOTE_CANCELLED. 404 unknown. Since 1.596.0-mut2545.',
    }),
    quoteDraftId: uuid.optional().openapi({ description: 'MUT-2545: a quote only: the draft it was written from, deleted once the quote is issued. Since 1.596.0-mut2545.' }),
    exitTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'HH:mm, 24-hour').optional().openapi({ description: `MUT-2143 (ADR-639): a delivery note only (else 422 FIELD_NOT_ALLOWED_FOR_TYPE): when the goods left, HH:mm 24-hour (Addendum 12: printed for the carrier). Optional. ${DELIVERY_NOTE_SINCE}` }),
    validUntil: IsoDateSchema.optional().openapi({ description: `MUT-1975 (ADR-627): a quote only (else 422 FIELD_NOT_ALLOWED_FOR_TYPE): until when it stands. Default: the quote's date + 30 days. Before the date or more than 365 days after it: 422 VALID_UNTIL_INVALID. ${QUOTE_SINCE}` }),
    customerOrderRef: z.string().trim().max(CUSTOMER_ORDER_REF_MAX).optional().openapi({ description: `MUT-2056: the customer's own order (PO) number, up to ${CUSTOMER_ORDER_REF_MAX} characters, trimmed; empty is none. A quote, tax invoice, payment request, invoice-receipt or delivery note only; a receipt or a credit note refuses it (422 FIELD_NOT_ALLOWED_FOR_TYPE, field customerOrderRef; a credit note copies its tax invoice's). A conversion starts with the quote's. Printed on the document. Since ${ORDER_REF_SINCE}.` }),
    fromRepeat: z
      .object({ scheduleId: uuid, date: IsoDateSchema })
      .optional()
      .openapi({ description: 'MUT-2008 (ADR-657): issue one date of a repeat schedule (GET /v1/repeat-schedules/{id}/issue-start gives the body). The type, customer and currency must be the schedule\'s (422 REPEAT_MISMATCH, `details.field`); the date one of its dates (422 REPEAT_DATE_INVALID); not with fromEntry, fromQuote or originalId. One document per date: a second is 409 REPEAT_ALREADY_ISSUED with `documentId`, and nothing is numbered. An ordinary issue otherwise (number, allocation and VAT of the issue date). 422 FEATURE_OFF while REPEAT_DOCUMENTS is off. Since 1.477.0-mut2005.' }),
    skipCustomer: z.boolean().optional().openapi({ description: 'MUT-1957 (ADR-558): the person pressed Skip (a private sale): the document has no customer. Allowed only where the type allows none (a receipt, or an invoice-receipt from a Received entry); with a customerId, or for any other type, 422 FIELD_NOT_ALLOWED_FOR_TYPE (field skipCustomer). Since 1.433.0-mut1957. MUT-1956 (S4, since 1.500.0-mut1956, only while the server flag CUSTOMER_FIRST_STRICT is on, ADR-712; off by default: the bare request issues): a receipt, or an invoice-receipt from a Received, with neither a customerId nor skipCustomer is 422 CUSTOMER_OR_SKIP_REQUIRED (field customerId); with skipCustomer on a Received the payment is remembered as a private sale (To issue lists it until a document is issued).' }),
    lines: z.array(IssueLineRequestSchema).min(1).max(200),
  })
  .openapi('IssueDocumentRequest');

/**
 * MUT-1176: what a paired device may ask for: a sale's document (320 or 400), and nothing that names an entry, another
 * document, a quote or a schedule, or that carries an allocation number typed by hand. Derived, so a field added for a
 * sale reaches the device route by itself; one this leaves out is refused, not ignored.
 */
export const DeviceIssueDocumentRequestSchema = IssueDocumentRequestSchema.omit({ fromEntry: true, manualAllocation: true, withoutAllocation: true, appliesToDocumentId: true, originalId: true, paidPart: true, fromQuote: true, fromRepeat: true, fromDeliveryNote: true, replacesQuoteId: true, quoteDraftId: true, validUntil: true, exitTime: true })
  .extend({ docType: z.enum(['TAX_INVOICE_RECEIPT', 'RECEIPT']) })
  .strict()
  .openapi('DeviceIssueDocumentRequest');

const IssuedLineSchema = z.object({ index: z.number().int(), description: z.string(), kind: z.string(), quantity: z.string(), unitPrice: AmountSchema, discount: AmountSchema, net: AmountSchema, pricesIncludeVat: z.boolean(), vatRateBasisPoints: z.number().int(), vat: AmountSchema, unit: z.string().nullable().optional().openapi({ description: `MUT-2143: a delivery-note line's unit of measure; null on every other line. ${DELIVERY_NOTE_SINCE}` }) });

/** MUT-1481 (ADR-534): one line of how a document was paid, as issued. */
const IssuedPaymentLineSchema = z
  .object({
    index: z.number().int(),
    method: PaymentMethodSchema,
    amount: AmountSchema,
    receivedOn: IsoDateSchema,
    reference: z.string().nullable(),
    cheque: z.object({ number: z.string(), bankCode: z.string(), branch: z.string(), account: z.string(), maturityOn: IsoDateSchema }).nullable(),
    cardLast4: z.string().nullable(),
    cardIssuer: z.string().nullable(),
    tendered: AmountSchema.nullable().openapi({ description: 'CASH: what was handed over; null otherwise' }),
    change: AmountSchema.nullable().openapi({ description: 'CASH with `tendered`: the change given (tendered − amount), never money in; null otherwise' }),
    paymentId: uuid.nullable().openapi({ description: 'The Received this line is' }),
    chequeId: uuid.nullable(),
  })
  .openapi('IssuedPaymentLine');

/** MUT-1481 (L5): a warning that never blocks the issue. */
export const IssueWarningSchema = z
  .object({
    code: z.enum(['CASH_OVER_LIMIT']).openapi({ description: 'CASH_OVER_LIMIT: the cash lines pass the jurisdiction\'s cash limit for the payer (a walk-in counts as a private person)' }),
    limit: AmountSchema,
    currency: z.string(),
  })
  .openapi('IssueWarning');

const IssuedTotalsSchema = z.object({ subtotal: AmountSchema, discount: AmountSchema, net: AmountSchema, vatRateBasisPoints: z.number().int(), vat: AmountSchema, gross: AmountSchema, pricesIncludeVat: z.boolean(), lines: z.array(IssuedLineSchema) });
/** MUT-662: a payment request's status, derived from what refers to it. */
export const PaymentRequestFactsSchema = z
  .object({
    status: z.enum(['UNPAID', 'PARTLY_PAID', 'PAID', 'CANCELLED']),
    covered: AmountSchema.openapi({ description: 'What the referring invoice-receipts and receipts cover, after their credit notes' }),
    linked: z.array(z.object({ id: uuid, docType: IssuedDocTypeSchema, number: z.number().int(), gross: AmountSchema })),
    cancellation: z.object({ number: z.number().int(), displayNumber: z.string(), cancelledAt: z.string().datetime(), reason: z.string().nullable() }).nullable(),
  })
  .openapi('PaymentRequestFacts');

/** MUT-1975 (ADR-627): a quote's derived facts, in its own currency (ADR-4). */
export const QuoteFactsSchema = z
  .object({
    status: z.enum(QUOTE_STATUSES).openapi({ description: 'CANCELLED, then CONVERTED (nothing remains), then PARTLY_CONVERTED, then EXPIRED (past validUntil in the profile\'s day), then OPEN.' }),
    expired: z.boolean().openapi({ description: 'Past validUntil, whatever the status (a partly converted quote may be expired too).' }),
    validUntil: IsoDateSchema,
    quoted: AmountSchema.openapi({ description: 'The quote\'s gross.' }),
    converted: AmountSchema.openapi({ description: 'What the live conversions cover (each counts the share chosen, N3).' }),
    remaining: AmountSchema.openapi({ description: 'Quoted less converted, never below 0.' }),
    conversions: z
      .array(
        z.object({
          documentId: uuid,
          docType: IssuedDocTypeSchema,
          number: z.number().int(),
          displayNumber: z.string(),
          mode: z.enum(['FULL', 'PERCENT', 'AMOUNT']),
          percent: z.string().nullable().openapi({ description: 'PERCENT: the share in percent (up to 2 decimals, "12.5"); null otherwise.' }),
          covers: AmountSchema.openapi({ description: 'The share of the quote this conversion covers.' }),
          issued: AmountSchema.openapi({ description: 'The gross the document was issued for (it may differ: negotiated).' }),
          amended: z.boolean(),
          outcome: z.enum(['AS_QUOTED', 'NEGOTIATED', 'COUNTER_OFFER']),
          note: z.string().nullable().openapi({ description: 'The person\'s note on why it changed. Members and the accountant read it; it is never printed (N7).' }),
          live: z.boolean().openapi({ description: 'False once its payment request is cancelled or its invoice fully credited: its share is returned (N4).' }),
          at: z.string().datetime(),
        }),
      )
      .openapi({ description: 'Oldest first.' }),
    cancellation: z.object({ number: z.number().int(), displayNumber: z.string(), cancelledAt: z.string().datetime(), reason: z.string().nullable() }).nullable(),
  })
  .openapi('QuoteFacts', { description: `MUT-1975 (ADR-627). ${QUOTE_SINCE}` });

/** MUT-2143 (ADR-639): a delivery note's facts. It carries no money: no settlement, never in Owed, income or VAT. */
export const DeliveryNoteFactsSchema = z
  .object({
    pricesShown: z.boolean().openapi({ description: 'It was issued with prices (printed; they count nowhere). False: no prices and no totals.' }),
    status: z.enum(['ISSUED', 'CANCELLED']),
    cancellation: z.object({ number: z.number().int(), displayNumber: z.string(), cancelledAt: z.string().datetime(), reason: z.string().nullable() }).nullable().openapi({ description: 'Null while it stands (and where a document is only issued, never read back).' }),
    notForInvoice: z.boolean().optional().openapi({ description: 'MUT-2568 (since 1.600.0-mut2568): marked not for invoice, so it is not under To issue. Making its invoice clears it. Present where the document is read.' }),
  })
  .openapi('DeliveryNoteFacts', { description: `MUT-2143 (ADR-639). ${DELIVERY_NOTE_SINCE}` });

/** MUT-662 (D18): cancelling a payment request. */
export const CancelPaymentRequestSchema = z.object({ reason: z.string().trim().max(300).nullable().optional() }).openapi('CancelPaymentRequest');


/** MUT-2829 (ADR-828): what to ask before a receipt or a tax invoice receipt is issued. */
export const RecordedMoneyQuerySchema = z
  .object({
    documentId: uuid.optional().openapi({ description: 'The tax invoice the receipt is for. Its client and currency are used; `invoices` is empty.' }),
    customerId: uuid.optional().openapi({ description: 'Without `documentId`: the client the document is for.' }),
    currency: CurrencySchema.optional().openapi({ description: 'Without `documentId`: the document\'s currency.' }),
    amount: AmountSchema.optional().openapi({ description: 'The document\'s total. Equal amounts come first, and an invoice that owes less is left out.' }),
  });
export const RecordedMoneySchema = z
  .object({
    payments: z.array(
      z.object({
        id: uuid,
        version: z.number().int(),
        number: z.string(),
        amount: AmountSchema,
        unapplied: AmountSchema.openapi({ description: 'What of it is on no invoice yet.' }),
        currency: CurrencySchema,
        receivedOn: IsoDateSchema,
        method: PaymentMethodSchema,
        receipt: z.object({ documentId: uuid, number: z.number().int() }).nullable().openapi({ description: 'The MTB3A receipt it has.' }),
        samePayment: z.enum(['ISSUE_FROM_PAYMENT', 'PUT_ON_INVOICE']).openapi({ description: 'What "Same payment" does. ISSUE_FROM_PAYMENT: issue the receipt with `fromEntry` naming it, for its own amount. PUT_ON_INVOICE (only with `documentId`): it has its receipt, so nothing is issued: POST /v1/issued-documents/{documentId}/recorded-payment.' }),
      }),
    ),
    invoices: z.array(z.object({ documentId: uuid, number: z.number().int(), documentDate: IsoDateSchema, dueDate: IsoDateSchema, outstanding: AmountSchema, currency: CurrencySchema })).openapi({ description: 'The client\'s owed tax invoices the document may be for. "This invoice": issue a RECEIPT with `appliesToDocumentId`.' }),
    onInvoice: z.array(z.object({ paymentId: uuid, number: z.string(), amount: AmountSchema, currency: CurrencySchema, receivedOn: IsoDateSchema })).openapi({ description: 'With `documentId`: the payments "Same payment" put on it that can still be taken off.' }),
  })
  .openapi('RecordedMoney', { description: 'Empty lists: nothing to ask.' });
export const PutPaymentOnInvoiceSchema = z.object({ paymentId: uuid, version: z.number().int().openapi({ description: 'The payment\'s version as read.' }) }).openapi('PutPaymentOnInvoice');
export const PaymentOnInvoiceParamSchema = z.object({ documentId: uuid, paymentId: uuid });

/** MUT-711 (ADR-273): what the review step needs when the document must carry an allocation number. */
export const IssueAllocationSchema = z
  .object({
    mode: z.enum(['AUTOMATIC', 'MANUAL']).openapi({ description: 'AUTOMATIC: MTB3A requests the number when issuing. MANUAL: it cannot (no connection, or the Tax Authority is off here); the business requests it by hand and sends it as `manualAllocation`.' }),
    nextNumber: z.number().int().openapi({ description: 'The number this document would take if issued now. A preview, never a reservation.' }),
    documentDate: IsoDateSchema,
    net: AmountSchema.openapi({ description: 'The amount before VAT the Tax Authority asks for' }),
    customerTaxId: z.string().openapi({ description: 'The client’s VAT number' }),
    requestUrl: z.string().url().openapi({ description: 'Where a number is requested by hand (configured: TAX_AUTHORITY_MANUAL_ALLOCATION_URL)' }),
    automaticOn: z
      .enum(['solo', 'business', 'firm'])
      .nullable()
      .openapi({ description: 'MUT-736 (ADR-282): MANUAL because the payer’s plan has no Tax Authority connection; the plan on which numbers come automatically. Null otherwise. Additive since 1.143.0-mut736.' }),
    automaticAvailable: z.boolean().openapi({ description: 'MUT-1642: false while this server has no Tax Authority connection (the pilot, before MTB3A\'s software registration): no profile can connect, so the panel offers no connect guide and says automatic numbers are on the way. Additive since 1.363.0-mut1642.' }),
  })
  .openapi('IssueAllocation');

/** MUT-643: how far a credit note may go against its original, and what of it the client already paid. */
export const CreditNoteFactsSchema = z
  .object({
    outstanding: AmountSchema.openapi({ description: 'Still owed on the original: credited first' }),
    paid: AmountSchema.openapi({ description: 'The part of this credit note the client already paid: when above 0, the issue needs `paidPart`' }),
    maximum: AmountSchema.openapi({ description: 'The most a credit note may credit now: the original less the credit notes on it (only what is still owed when the original does not own its Owed)' }),
  })
  .openapi('CreditNoteFacts');

/** MUT-667 (ADR-544): a foreign-currency document's shekel equivalent and its rate, frozen at issue. */
export const IssuedFxSchema = z
  .object({
    baseCurrency: z.string().openapi({ description: 'The currency of the legal figures (ILS)' }),
    rate: z.string().openapi({ description: 'Base per 1 unit of the document\'s currency, 8 decimals', example: '3.65120000' }),
    rateDate: IsoDateSchema.openapi({ description: 'BOI: the day the Bank of Israel published the rate (on or before the document date). ISSUER: the document date.' }),
    source: z.string().openapi({ description: 'BOI: the Bank of Israel representative rate. ISSUER: the person\'s own rate (`fxRateOverride`).' }),
    proposed: z
      .object({ rate: z.string(), rateDate: IsoDateSchema, source: z.string() })
      .nullable()
      .openapi({ description: 'With source ISSUER: the official rate that was proposed (null when none was available). Null with source BOI.' }),
    netBase: AmountSchema.openapi({ description: 'The net at the rate, in the base currency: what the allocation threshold, the Tax Authority, the VAT report and the books take' }),
    vatBase: AmountSchema.openapi({ description: 'VAT computed in the base currency from `netBase`: the VAT due' }),
    grossBase: AmountSchema,
  })
  .openapi('IssuedFx');

export const IssuedDocumentPreviewSchema = IssuedTotalsSchema.extend({
  fx: IssuedFxSchema.nullable().openapi({ description: 'MUT-667: the shekel equivalent the issue would freeze (null in ILS). The issue\'s answer is the truth: the official rate may be published in between. Since 1.417.0-mut667.' }),
  vatTreatment: z.enum(['STANDARD', 'ZERO_RATED_EXPORT']).openapi({ description: 'MUT-667/MUT-1866: the document\'s VAT treatment. Since 1.417.0-mut667.' }),
  allocation: IssueAllocationSchema.nullable().openapi({ description: 'MUT-711: null when the document needs no allocation number. Since 1.133.0-mut711.' }),
  allocationSkipped: z
    .object({ reason: z.enum(['CUSTOMER_NO_NUMBER', 'NO_CUSTOMER']) })
    .nullable()
    .openapi({ description: 'MUT-1966 (MUT-1951, ADR-555): a tax invoice or invoice-receipt at or over the allocation threshold that will get no allocation request, because its customer (in the issuer\'s country) has no number at all (CUSTOMER_NO_NUMBER) or it has no customer (NO_CUSTOMER). Null otherwise, and whenever `allocation` is set. Issuing is not refused for it. Since 1.426.0-mut1966.' }),
  creditNote: CreditNoteFactsSchema.nullable().openapi({ description: 'MUT-643: a credit note\'s facts against its original; null for other types. Since 1.137.0-mut643.' }),
  warnings: z.array(IssueWarningSchema).openapi({ description: 'MUT-1481 (L5): what the issue would warn about (it still goes through); empty when nothing. Since 1.408.0-mut1481.' }),
  validUntil: IsoDateSchema.nullable().openapi({ description: `MUT-1975: a quote's valid-until date as it would be issued (the default filled in); null for other types. ${QUOTE_SINCE}` }),
  fromQuote: z
    .object({
      covers: AmountSchema,
      remainingAfter: AmountSchema,
      amended: z.boolean().openapi({ description: 'The lines, prices, discount or VAT flags differ from what the convert started with: the issue needs an outcome.' }),
      deltaPercent: z.string().openapi({ description: '(issued − covers) / covers, in percent, one decimal ("-4.8").' }),
    })
    .nullable()
    .openapi({ description: `MUT-1975: a conversion's facts; null when the request converts no quote. ${QUOTE_SINCE}` }),
}).openapi('IssuedDocumentPreview');

export const IssuedDocumentBaseSchema = IssuedTotalsSchema.extend({
  id: uuid,
  docType: IssuedDocTypeSchema,
  number: z.number().int(),
  documentDate: IsoDateSchema,
  issuedAt: z.string().datetime(),
  currency: z.string(),
  language: z.string(),
  style: z.string(),
  ink: z.string(),
  customerId: uuid.nullable(),
  customer: z.record(z.string(), z.unknown()),
  issuer: z.record(z.string(), z.unknown()),
  notes: z.string().nullable(),
  originalId: uuid.nullable(),
  paymentDetails: z
    .object({
      method: z.string(),
      reference: z.string().nullable(),
      receivedOn: IsoDateSchema,
      cheque: z.object({ number: z.string(), bankCode: z.string(), branch: z.string(), account: z.string(), maturityOn: IsoDateSchema }).optional().openapi({ description: 'MUT-1443: the cheque the document prints (a CHEQUE line). Since 1.353.0-mut1443.' }),
      card: z
        .object({ last4: z.string().optional(), acquirer: z.enum(CARD_ACQUIRERS).optional(), dealType: z.enum(CARD_DEAL_TYPES).optional(), installments: z.number().int().optional(), approvalCode: z.string().optional() })
        .optional()
        .openapi({ description: 'MUT-1273: the card payment’s details as sent. Since 1.536.0-mut1273.' }),
    })
    .nullable()
    .openapi({ deprecated: true, description: 'Deprecated since 1.408.0-mut1481: the first of `paymentLines`, kept for older readers.' }),
  withheld: AmountSchema.openapi({ description: 'MUT-1322 (ADR-705): a 320/400\'s withholding tax; its payment lines hold gross − withheld. "0.00" when none, and on other types. Since 1.501.0-mut1322.' }),
  withholdingPercent: z.string().nullable().openapi({ description: 'MUT-1322: the percent chosen ("5"); null when none, or an amount was given. Since 1.501.0-mut1322.' }),
  paymentLines: z.array(IssuedPaymentLineSchema).openapi({ description: 'MUT-1481 (ADR-534): how an invoice-receipt or receipt was paid, one line per Received, adding up to the gross; empty on other types. Documents issued before read back one line. Since 1.408.0-mut1481.' }),
  allocationNumber: z.string().nullable(),
  allocationSource: z.enum(['API', 'MANUAL']).nullable().openapi({ description: 'MUT-711: where the allocation number came from: requested by MTB3A (API) or entered by the business (MANUAL). Null when there is none. Since 1.133.0-mut711.' }),
  allocationNumberMissing: z.boolean().optional().openapi({ description: 'MUT-2799: on one document’s own read, present only when true: it needs an allocation number and has none. Since 1.674.0-mut2799.' }),
  addedAllocationNumber: z.string().optional().openapi({ description: 'MUT-2799: on one document’s own read, present only when there is one: the number added after it was issued, kept on its record and not printed. Since 1.674.0-mut2799.' }),
  originalGivenAt: z.string().datetime().optional().openapi({ description: 'MUT-2800: on one document’s own read, absent while its original has not gone out: when it did. Since 1.674.0-mut2799.' }),
  receivableId: uuid.nullable(),
  paymentId: uuid.nullable(),
  shareReceivableId: uuid.nullable().openapi({ description: 'MUT-85 (ADR-372): a lump sum’s per-entry document: the Owed whose share of paymentId it covers. Since 1.234.0-mut85.' }),
  refundId: uuid.nullable().openapi({ description: 'MUT-643: a credit note whose paid part was refunded. Since 1.137.0-mut643.' }),
  projectId: uuid.nullable().openapi({ description: 'MUT-725 (ADR-513 d4): the matter (project) the document is for: its Owed\'s or Received\'s project when issued from an entry, a credit note\'s original\'s, else the request\'s `projectId`. Null when none. Since 1.389.0-mut725.' }),
  coreVersion: z.string(),
  jurisdiction: z.string().openapi({ description: 'MUT-742 (ADR-287): the country (ISO 3166-1) whose jurisdiction pack the document was issued under. Documents issued before it read IL. Since 1.148.0-mut742.' }),
  jurisdictionPackVersion: z.string().openapi({ description: 'MUT-742: the version of that pack; with `coreVersion` it names the rules the document was issued under. Since 1.148.0-mut742.' }),
  printedDueDate: IsoDateSchema.nullable().openapi({ description: 'MUT-1607: the due date the document printed (tax invoice, payment request); null when none, and before 1.345.0-mut1607. `dueDate` beside it is the Owed\'s live due date.' }),
  fx: IssuedFxSchema.nullable().openapi({ description: 'MUT-667 (ADR-544): the shekel equivalent of a foreign-currency document, frozen at issue; null in ILS (and on every document before). Since 1.417.0-mut667.' }),
  vatTreatment: z.enum(['STANDARD', 'ZERO_RATED_EXPORT']).openapi({ description: 'MUT-667/MUT-1866: the document\'s VAT treatment; documents before read STANDARD. Since 1.417.0-mut667.' }),
  /** MUT-662 */
  displayNumber: z.string().openapi({ description: 'The number as shown: PR-0007 for a payment request, the plain number otherwise' }),
  paymentRequest: PaymentRequestFactsSchema.nullable().openapi({ description: 'MUT-662: a payment request\'s derived status; null for other types' }),
  validUntil: IsoDateSchema.nullable().openapi({ description: `MUT-1975: until when a quote stands; null on every other type. ${QUOTE_SINCE}` }),
  quote: QuoteFactsSchema.nullable().openapi({ description: `MUT-1975: a quote's derived facts; null for other types (and where a document is only issued). ${QUOTE_SINCE}` }),
  customerOrderRef: z.string().nullable().openapi({ description: `MUT-2056: the customer's own order number; null when none (and on every receipt). Since ${ORDER_REF_SINCE}.` }),
  exitTime: z.string().nullable().openapi({ description: `MUT-2143: when a delivery note's goods left (HH:mm); null when not given and on every other type. ${DELIVERY_NOTE_SINCE}` }),
  hasIqr: z.boolean().openapi({ description: 'MUT-2017 (ADR-673): the PDF carries an iQR (a QR with the document\'s own data for the buyer\'s expense app). Decided at issue; false on every document issued before it. Since 1.477.0-mut2005, contract 2.204.0.' }),
  device: z.object({ id: uuid, number: z.number().int(), name: z.string() }).nullable().openapi({ description: 'MUT-1176: the partner device (a point of sale) that issued it, as it was named then; null for a document a person issued. Since 1.534.0-mut1176.' }),
  deliveryNote: DeliveryNoteFactsSchema.nullable().openapi({ description: `MUT-2143 (ADR-639): a delivery note's facts; null for other types. ${DELIVERY_NOTE_SINCE}` }),
  fromQuote: z
    .object({ id: uuid, number: z.number().int(), displayNumber: z.string(), mode: z.enum(['FULL', 'PERCENT', 'AMOUNT']), percent: z.string().nullable(), covers: AmountSchema, outcome: z.enum(['AS_QUOTED', 'NEGOTIATED', 'COUNTER_OFFER']), note: z.string().nullable() })
    .nullable()
    .openapi({ description: `MUT-1975: the quote this document was converted from, and the share it covers; null otherwise (and where a document is only issued). ${QUOTE_SINCE}` }),
}).openapi('IssuedDocumentBase', { description: 'An issued document without its state; nested where a document is only issued, never read back (Issue all, settle-and-issue).' });

/** MUT-1605: has it gone out. Derived from the document's copies (SEND and SHARE/EMAIL count, DOWNLOAD and PRINT never). */
export const IssuedDeliverySchema = z
  .object({
    state: z.enum(['NOT_SENT', 'SENT', 'SHARED']).openapi({ description: 'SENT: MTB3A emailed it. SHARED: a copy went to the share sheet or an email app. NOT_SENT: neither. Since 1.340.0-mut1605.' }),
    at: z.string().datetime().nullable().openapi({ description: 'When the latest SENT or SHARED copy was produced; null when NOT_SENT' }),
    channel: z.enum(['EMAIL', 'SMS', 'SHARE']).nullable().openapi({ description: 'EMAIL or SMS (MUT-1436): sent by MTB3A. SHARE: shared by the person. Null when NOT_SENT' }),
    to: z.string().nullable().openapi({ description: 'The address MTB3A sent it to; null for a share and when NOT_SENT' }),
    emailState: z.enum(['SENT', 'DELIVERED', 'BOUNCED', 'FAILED']).nullable().openapi({ description: 'MUT-1435 (MUT-1436: also the SMS provider): what the mail provider says of the latest send: SENT (accepted), DELIVERED, BOUNCED (the address did not take it), FAILED (never handed over). Null when MTB3A sent nothing. A bounced or failed send is not counted as SENT. Since 1.347.0-mut1435.' }),
    sendCount: z.number().int().min(0).openapi({ description: 'MUT-1641: how many times MTB3A sent it (EMAIL and SMS sends that did not fail or bounce). Since 1.362.0-mut1641.' }),
  })
  .openapi('IssuedDelivery');

/** MUT-2152 (ADR-637): one next step of a document, enough for a client to open its issue form prefilled. */
export const DocumentNextStepSchema = z
  .object({
    action: z.enum(NEXT_STEP_ACTIONS).openapi({ description: 'ISSUE: issue `docType`. RECORD_PAYMENT: record a payment and issue `docType` (a receipt or tax invoice/receipt) for it. ISSUE_FROM_QUOTE: issue `docType` from the quote `quoteId` (the issue request\'s `fromQuote`).' }),
    docType: IssuedDocTypeSchema.openapi({ description: 'The document the step issues.' }),
    appliesToDocumentId: uuid.nullable().openapi({ description: 'The document it pays or settles (the issue request\'s `appliesToDocumentId`) or, on a credit note, the one it credits (`originalId`); null on Issue from quote.' }),
    quoteId: uuid.nullable().openapi({ description: 'ISSUE_FROM_QUOTE: the quote; null otherwise.' }),
    fromEntry: z
      .object({ received: uuid, shareOf: uuid.nullable() })
      .nullable()
      .openapi({ description: 'A payment already recorded without its document (the same item To issue shows): issue with `fromEntry: {kind: received, id: received, shareOf}`; nothing new is recorded. Null otherwise.' }),
    amount: AmountSchema.openapi({ description: 'What the step starts with, in `currency`: what is still to collect, what remains of the quote, or the recorded payment.' }),
    currency: z.string(),
  })
  .openapi('DocumentNextStep');

export const DocumentNextStepsSchema = z
  .object({
    main: DocumentNextStepSchema.nullable().openapi({ description: 'The main next step; null when nothing is left to do.' }),
    others: z.array(DocumentNextStepSchema).openapi({ description: 'The other legal next steps, in the order offered.' }),
  })
  .openapi('DocumentNextSteps');

export const DocumentChainItemSchema = z
  .object({
    id: uuid,
    docType: IssuedDocTypeSchema,
    number: z.number().int(),
    displayNumber: z.string(),
    issuedAt: z.string().datetime(),
    state: z.enum(CHAIN_STATES).openapi({ description: 'OPEN, PARTLY_COLLECTED, COLLECTED (a bill or a money document), CANCELLED (a transaction invoice cancelled by its record, or a cancelled quote), CREDITED (a tax invoice or tax invoice/receipt credit notes cover in full), PARTLY_ISSUED, ISSUED (a quote; a credit note is ISSUED), EXPIRED (a quote).' }),
    relation: z.enum(CHAIN_RELATIONS).openapi({ description: 'How it is linked to the document it was issued against: ROOT (the first), ISSUED_FROM_QUOTE, PAYS (a receipt of a tax invoice), CREDITS (a credit note), SETTLES_REQUEST (a tax invoice/receipt or receipt of a transaction invoice), DOCUMENTS_RECEIPT (MUT-2167: a tax invoice for a receipt\'s amount), INVOICES_REQUEST (MUT-2168: a tax invoice for a transaction invoice\'s open amount).' }),
    current: z.boolean().openapi({ description: 'The document this chain was read for.' }),
  })
  .openapi('DocumentChainItem');

/** MUT-664 (D22), MUT-1605: every read of a document carries its state (the status line, the client page's Documents tab, the list). */
const ISSUED_PAPERS_SINCE = 'Since 1.470.0-mut2176.';
export const ISSUED_PAPER_KINDS = ['DELIVERY_NOTE', 'ORDER', 'TAX_INVOICE', 'RECEIPT', 'CREDIT_NOTE', 'OTHER'] as const;
export const IssuedPaperKindSchema = z.enum(ISSUED_PAPER_KINDS).openapi('IssuedPaperKind');
export const IssuedPaperSchema = z
  .object({
    id: uuid.openapi({ description: 'The attachment: its file is GET /v1/attachments/{id}/download.' }),
    kind: IssuedPaperKindSchema,
    number: z.string().nullable().openapi({ description: 'The number the paper prints, as the person gave it.' }),
    date: IsoDateSchema.nullable(),
    filename: z.string(),
    fileType: z.enum(['PDF', 'IMAGE']),
    status: z.enum(['UPLOADING', 'READY']),
    linkedAt: z.string().datetime().nullable(),
  })
  .openapi('IssuedPaper', { description: `MUT-2176 (epic MUT-2175, ADR-643): a paper from outside MTB3A linked to an issued document. It carries no money: never counted, never a VAT document, never a next step, never in \`chain\`. ${ISSUED_PAPERS_SINCE}` });
export const CreateIssuedPaperRequestSchema = z
  .object({
    filename: z.string().min(1).max(200),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int().positive(),
    kind: IssuedPaperKindSchema,
    number: z.string().trim().min(1).max(80).nullable().optional(),
    date: IsoDateSchema.nullable().optional(),
  })
  .strict()
  .openapi('CreateIssuedPaperRequest');
export const CreateIssuedPaperResponseSchema = z.object({ paper: IssuedPaperSchema, upload: CreateUploadResponseSchema.shape.upload }).openapi('CreateIssuedPaperResponse');
export const IssuedPaperParamSchema = z.object({ documentId: uuid, attachmentId: uuid });
export const IssuedPapersSchema = z.object({ items: IssuedPaperSchema.array().max(50) }).openapi('IssuedPapers');
export const IssuedPaperMatchesQuerySchema = z
  .object({
    party: z.string().trim().max(200).optional(),
    number: z.string().trim().max(80).optional(),
    amount: AmountSchema.optional().openapi({ description: 'The paper\'s amount, when it names one.' }),
    currency: CurrencySchema.optional(),
    date: IsoDateSchema.optional(),
  })
  .openapi('IssuedPaperMatchesQuery');
export const IssuedPaperMatchesSchema = z
  .object({
    items: z
      .object({ documentId: uuid, docType: IssuedDocTypeSchema, number: z.number().int(), documentDate: IsoDateSchema, matchedBy: z.enum(['number', 'party_amount', 'recent']) })
      .array()
      .max(20),
  })
  .openapi('IssuedPaperMatches', { description: `MUT-2176: the profile's issued documents a paper probably belongs to, best first (the shared matcher: number, then party and amount, then recent). Only orders the picker. ${ISSUED_PAPERS_SINCE}` });

/** MUT-2010 */
export const QuoteAcceptanceSchema = z
  .object({
    name: z.string().openapi({ description: 'The name typed on the link, or given with Mark as accepted. Never called a signature.' }),
    at: z.string().datetime().openapi({ description: 'When it was recorded (server time).' }),
    on: IsoDateSchema.openapi({ description: 'The day it was accepted: the profile\'s day of `at`, or the day the owner gave.' }),
    source: z.enum(['CUSTOMER', 'OWNER']).openapi({ description: 'CUSTOMER: typed on the link. OWNER: marked by the business.' }),
  })
  .openapi('QuoteAcceptance', { description: `MUT-2010 (ADR-655): a quote's acceptance, a recorded fact beside its derived status (never a status of its own). Since 1.477.0-mut2005.` });

/** MUT-1837: one document an accountant's search found, with the client it belongs to. */
export const ClientDocumentSearchSchema = z
  .object({
    items: z.array(
      z
        .object({
          profileId: uuid,
          clientName: z.string().openapi({ description: 'The client as GET /v1/clients names it' }),
          documentId: uuid,
          docType: IssuedDocTypeSchema,
          number: z.number().int(),
          displayNumber: z.string().openapi({ description: 'The number as shown: PR-0007 for a payment request' }),
          documentDate: IsoDateSchema,
          customerName: z.string(),
          total: AmountSchema,
          currency: CurrencySchema,
          state: z.enum(['OPEN', 'PARTLY_PAID', 'PAID', 'CANCELLED']).nullable().openapi({ description: '`settlement` of GET /v1/issued-documents' }),
          dueDate: IsoDateSchema.nullable(),
          matched: z.enum(['number', 'total', 'customer']).openapi({ description: 'What the search matched: the first of these three that did' }),
        })
        .openapi('ClientDocumentMatch'),
    ),
    more: z.boolean().openapi({ description: 'Other documents match too; type more to narrow' }),
  })
  .openapi('ClientDocumentSearch');

export const IssuedDocumentSchema = IssuedDocumentBaseSchema.extend({
  openInquiry: OpenInquirySchema.optional(),
  quoteRound: z
    .object({
      round: z.number().int().openapi({ description: '1 for a first offer' }),
      rounds: z.number().int().openapi({ description: 'How many rounds there are' }),
      latestId: uuid,
      replacedById: uuid.nullable().openapi({ description: 'The next round: this one can no longer be accepted, invoiced or cancelled' }),
    })
    .optional()
    .openapi({ description: 'MUT-2545 (ADR-764): a quote\'s place in its negotiation; absent on every other type. `quote.status` is unchanged by a newer round. Since 1.596.0-mut2545.' }),
  acceptance: QuoteAcceptanceSchema.nullable().optional().openapi({ description: 'MUT-2010 (ADR-655): a quote\'s acceptance, a fact beside `quote.status` (an accepted quote can be partly converted too); null when none. Absent on other types and while QUOTE_ACCEPT is off. Since 1.477.0-mut2005.' }),
  papers: IssuedPaperSchema.array().max(50).optional().openapi({ description: `MUT-2176 (ADR-643): the papers linked to this document, in link order, at most 50; absent while LINKED_PAPERS is off. Never part of \`chain\`. ${ISSUED_PAPERS_SINCE}` }),
  settled: AmountSchema.nullable().openapi({ description: 'Paid + credited on its Owed, at most its gross; null on a credit note' }),
  settlement: z.enum(['OPEN', 'PARTLY_PAID', 'PAID', 'CANCELLED']).nullable().openapi({ description: 'CANCELLED: credit notes cover its gross. Null on a credit note. Since 1.340.0-mut1605 on the single document too.' }),
  outstanding: AmountSchema.nullable().openapi({ description: 'MUT-1605: what is still owed, in the document’s own currency; 0 when cancelled; null on a credit note, receipt and invoice-receipt. Since 1.340.0-mut1605.' }),
  dueDate: IsoDateSchema.nullable().openapi({ description: 'MUT-1605: the Owed’s due date; null when it has none. Since 1.340.0-mut1605.' }),
  overdue: z.boolean().openapi({ description: 'MUT-1605: unpaid or partly paid and past its due date (the profile’s today). Since 1.340.0-mut1605.' }),
  delivery: IssuedDeliverySchema,
  nextSteps: DocumentNextStepsSchema.optional().openapi({ description: `MUT-2152 (ADR-637): the document's legal next steps from the jurisdiction pack's flow map: none when nothing is left to do; a payment recorded elsewhere without its document comes first (the same item To issue shows); an exempt dealer never gets a tax document. Only while \`document_flow\` is on (on the list, with \`include=flow\`); absent otherwise. ${DOCUMENT_FLOW_SINCE}` }),
  chain: z.array(DocumentChainItemSchema).optional().openapi({ description: `MUT-2152 (ADR-637): every document linked to this one (through what each was issued against, quote conversions and the receipts paying a bill), from the first, then in issue order, at most 50, this one marked \`current\`; cancelled and credited ones included with their state. Only while \`document_flow\` is on (on the list, with \`include=flow\`); absent otherwise. ${DOCUMENT_FLOW_SINCE}` }),
  warnings: z.array(IssueWarningSchema).optional().openapi({ description: 'MUT-1481 (L5): on the issue response only: what the issue warns about (it went through). Absent on reads. Since 1.408.0-mut1481.' }),
}).openapi('IssuedDocument');
/** MUT-2829: GET /v1/issuing/requests/{key}. */
export const IssueRequestOutcomeSchema = z.object({ status: z.enum(['ISSUED', 'RUNNING', 'NONE']), document: IssuedDocumentSchema.optional() }).openapi('IssueRequestOutcome');

/** MUT-664: the list item is the document itself (name kept for generated clients). */
/** MUT-2069: a document that paid a listed one (`billing=true`): a receipt or tax invoice/receipt, by title only, never an amount. */
export const IssuedDocumentPaidBySchema = z
  .object({ id: uuid, docType: IssuedDocTypeSchema, number: z.number().int(), displayNumber: z.string() })
  .openapi('IssuedDocumentPaidBy');
export const IssuedDocumentListItemSchema = IssuedDocumentSchema.extend({
  paidBy: z
    .array(IssuedDocumentPaidBySchema)
    .optional()
    .openapi({ description: 'MUT-2069: with `billing=true` only: the receipts and tax invoice/receipts that refer to this document or pay its Owed, oldest first; [] when none. A receipt paying several documents is in each one\'s list. Absent without `billing`. Since 1.444.0-mut2069.' }),
}).openapi('IssuedDocumentListItem');
export const IssuedDocumentPageSchema = z.object({ items: z.array(IssuedDocumentListItemSchema), nextCursor: z.string().nullable(), count: countOnlyField }).openapi('IssuedDocumentPage');
export const ListIssuedDocumentsQuerySchema = z.object({
  docType: IssuedDocTypeSchema.optional(),
  customerId: uuid.optional(),
  projectId: uuid.optional().openapi({ description: 'MUT-1739: the matter (project) the document is for. Since 1.391.0-mut1739.' }),
  externalProjectId: z.string().trim().min(1).max(200).optional().openapi({ description: 'MUT-1739: Malafat\'s id of the matter (the project\'s externalReference, provider MALAFAT); one this profile has not linked returns an empty page, not 404. Combines with projectId (both must name the same matter). Since 1.391.0-mut1739.' }),
  externalCustomerId: z.string().trim().min(1).max(200).optional().openapi({ description: 'MUT-1739: Malafat\'s id of the client (the customer\'s externalReference, provider MALAFAT); an unlinked one returns an empty page, not 404. Combines with customerId. Since 1.391.0-mut1739.' }),
  currency: CurrencySchema.optional().openapi({ description: 'MUT-664' }),
  from: IsoDateSchema.optional().openapi({ description: 'MUT-664: documentDate on or after' }),
  to: IsoDateSchema.optional().openapi({ description: 'MUT-664: documentDate on or before' }),
  state: z.enum(ISSUED_STATE_FILTERS).optional().openapi({ description: 'MUT-1641: unpaid (open and partly paid, overdue or not), overdue (unpaid past its due date in the profile\'s timezone), paid, cancelled. A credit note has no state and shows only without this filter. Since 1.362.0-mut1641.' }),
  quoteState: z.enum(QUOTE_STATE_FILTERS).optional().openapi({ description: `MUT-1975: keeps only quotes in this status (open, partly converted, converted, expired, cancelled), in the profile's day. ${QUOTE_SINCE}` }),
  accepted: z.enum(['true']).optional().openapi({ description: 'MUT-2010: true keeps only quotes with an acceptance (on the link or marked); combines with `quoteState`. Ignored while QUOTE_ACCEPT is off. Since 1.477.0-mut2005.' }),
  notSent: z.enum(['true', 'false']).optional().openapi({ description: 'MUT-1641: true keeps documents neither sent by MTB3A nor shared (delivery NOT_SENT); combines with any state. Ignored while sending documents is off. Since 1.362.0-mut1641.' }),
  billing: z
    .enum(['true'])
    .optional()
    .openapi({
      description:
        'MUT-2069 (layout C): only the documents that each stand for one amount: tax invoices, transaction invoices (payment requests, not cancelled), tax invoice/receipts and receipts that refer to no billing document (no `originalId` on a tax invoice or transaction invoice, and their payment pays no Owed a live tax invoice or transaction invoice bills). Credit notes, quotes and receipts or tax invoice/receipts issued against a listed document are left out; those show in the listed document\'s `paidBy`. `state` keeps its meaning over this set; the counts take it too. Without it the list is unchanged. Since 1.444.0-mut2069.',
    }),
  q: z.string().trim().min(1).max(100).optional().openapi({ description: 'MUT-1635: search. Matches the customer\'s name (case-insensitive, any script), the document number (7, or PR-0007 as shown) or an amount equal to the gross or the outstanding in any currency (typed with or without separators, Western or Arabic-Indic digits). Combines with every other filter. Since 1.363.0-mut1635.' }),
  ...amountRangeQuery,
  count: countOnlyQuery,
  include: z.enum(['flow']).optional().openapi({ description: `MUT-2152 (ADR-637): flow adds each item's \`nextSteps\` and \`chain\` (read for the whole page at once), while \`document_flow\` is on; ignored otherwise. Off by default. ${DOCUMENT_FLOW_SINCE}` }),
  sort: z.enum(ISSUED_SORTS).default(DEFAULT_ISSUED_SORT).openapi({ description: 'MUT-1635: date_desc (default: document date, issue time, id), date_asc, amount_desc, amount_asc (by currency, then gross; amounts are never compared across currencies, ADR-004). A cursor continues the sort that minted it. Since 1.363.0-mut1635.' }),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});
export const IssuedDocumentIdParamSchema = z.object({ documentId: uuid });
/** MUT-1739: what a delegated GET …/pdf returns instead of the bytes. */
export const IssuedDocumentViewLinkSchema = z
  .object({ url: z.string().url().openapi({ description: 'A signed link to a copy of the PDF; open it, never store it.' }), expiresAt: z.string().datetime().openapi({ description: 'The link stops working then (10 minutes after it is made).' }) })
  .openapi('IssuedDocumentViewLink');

/** MUT-1641 (M3): the list's filters minus `state`, for its chip counts. */
export const IssuedDocumentCountsQuerySchema = ListIssuedDocumentsQuerySchema.omit({ state: true, quoteState: true, accepted: true, sort: true, limit: true, cursor: true, count: true, include: true });
export const IssuedDocumentCountsSchema = z
  .object({
    all: z.number().int(),
    unpaid: z.number().int().openapi({ description: 'Open and partly paid, overdue or not' }),
    overdue: z.number().int(),
    paid: z.number().int(),
    cancelled: z.number().int(),
    notSent: z.number().int().nullable().openapi({ description: 'Null while sending documents is off (no Not sent filter).' }),
    quotes: z
      .object({ open: z.number().int(), partly: z.number().int(), converted: z.number().int(), expired: z.number().int(), cancelled: z.number().int() })
      .openapi({ description: `MUT-1975: quotes in each status under the same filters. Counts only, never money. ${QUOTE_SINCE}` }),
    months: z
      .array(z.object({ month: z.string().regex(/^\d{4}-\d{2}$/).openapi({ example: '2026-11' }), count: z.number().int() }))
      .openapi({ description: 'MUT-1700: the months (YYYY-MM of the document date) that have a document under the same filters, never `from`/`to` or the chip, newest first; with notSent=true only documents not sent. The month menu lists these. Since 1.376.0-mut1700.' }),
  })
  .openapi('IssuedDocumentCounts', { description: 'MUT-1641: how many documents each status chip holds, for the same filters as the list. Counts only, never money (ADR-004). With notSent=true every count is of documents not sent. Since 1.362.0-mut1641.' });

/** MUT-1641 (M5): one entry of a document's log. */
export const IssuedDocumentEventSchema = z
  .object({
    at: z.string().datetime(),
    kind: z.enum(DOCUMENT_EVENT_KINDS),
    actorUserId: uuid.nullable().openapi({ description: 'Deprecated: use `actor`. Who did it; null when no person did (a Malafat-fed payment).' }),
    actor: z.object({ id: uuid, name: z.string() }).nullable().openapi({ description: 'MUT-1598: who did it, with the display name (accountants see names too). Null when no person did it or the account is gone. Since 1.423.0-mut1598.' }),
    isSelf: z.boolean().openapi({ description: 'MUT-1598: the caller did it; the clients print "You" in place of the name. Since 1.423.0-mut1598.' }),
    channel: z.enum(['EMAIL', 'SMS', 'SHARE']).nullable(),
    to: z.string().nullable().openapi({ description: 'The address or number sent to (SENT, SEND_FAILED, BOUNCED); always null for an accountant.' }),
    copyIndex: z.number().int().nullable().openapi({ description: 'The copy (0 = the original) on SENT, SEND_FAILED, BOUNCED, SHARED and DOWNLOADED.' }),
    copyMark: z.enum(['ORIGINAL', 'COPY']).nullable().openapi({ description: 'MUT-1598: the mark the paper carries (ADR-261: the original, then every copy reads Copy), on the same kinds as `copyIndex`. Since 1.423.0-mut1598.' }),
    certifiedCopy: z.boolean().openapi({ description: 'MUT-2800: that copy (`copyMark` COPY) was a certified one. Since 1.674.0-mut2799.' }),
    source: z.enum(['undo', 'payment']).nullable().openapi({ description: 'MUT-1598: WRITE_OFF_UNDONE only: undone by the person, or reopened by a payment. Since 1.423.0-mut1598.' }),
    amount: AmountSchema.nullable().openapi({ description: 'PAYMENT, PAYMENT_REVERSED, WRITTEN_OFF, WRITE_OFF_UNDONE and CREDITED, in the document\'s own currency.' }),
    number: z.number().int().nullable().openapi({ description: 'ISSUED: the document\'s number; CREDITED: the credit note\'s; PAYMENT on a payment request: the 320/400\'s; CANCELLED: the cancellation\'s.' }),
    docType: IssuedDocTypeSchema.nullable().openapi({ description: 'PAYMENT on a payment request: the referring document\'s type.' }),
    acceptedName: z.string().nullable().optional().openapi({ description: 'MUT-2010: on ACCEPTED (a quote accepted on its link, `actor` null, or marked by `actor`): the name given. Since 1.477.0-mut2005.' }),
  })
  .openapi('IssuedDocumentEvent');
export const IssuedDocumentEventsSchema = z
  .object({ items: z.array(IssuedDocumentEventSchema) })
  .openapi('IssuedDocumentEvents', { description: 'MUT-1641: a document\'s log, oldest first: issued, sent, failed or bounced sends, shares, downloads, payments and their reversals, write-offs and their undo, credit notes, a cancellation. Read from the rows its state stands on. Since 1.362.0-mut1641.' });
// ---- MUT-1599 (epic MUT-1586): internal notes on issued documents ----
/** 1-2000 characters after trim, plain text, newlines kept. */
export const NOTE_BODY_MAX = 2000;
export const IssuedDocumentNoteParamSchema = z.object({ documentId: uuid, noteId: uuid });
export const IssuedDocumentNoteBodySchema = z
  .object({ body: z.string().openapi({ description: `The note, plain text: 1-${NOTE_BODY_MAX} characters after trimming; newlines kept.` }) })
  .strict()
  .openapi('IssuedDocumentNoteInput');
export const IssuedDocumentNoteSchema = z
  .object({
    id: uuid,
    body: z.string(),
    author: z.object({ id: uuid, name: z.string() }).nullable().openapi({ description: 'Who wrote it; null once their account is gone.' }),
    createdAt: z.string().datetime(),
    editedAt: z.string().datetime().nullable(),
    mine: z.boolean().openapi({ description: 'The caller wrote it: only they edit, delete or restore it.' }),
  })
  .openapi('IssuedDocumentNote', { description: 'MUT-1599: an internal note on an issued document. Never printed, sent, shared or put in any file that leaves MTB3A. Not the printed note (`notes` on the document). Since 1.424.0-mut1599.' });
export const IssuedDocumentNotesSchema = z
  .object({ items: z.array(IssuedDocumentNoteSchema) })
  .openapi('IssuedDocumentNotes', { description: 'MUT-1599: a document\'s live internal notes, oldest first. Since 1.424.0-mut1599.' });
// ---- MUT-1184 (§18ב): digital-document consent per customer contact ----
const ConsentContactInputSchema = z.union([z.object({ phone: z.string().min(1).max(40) }).strict(), z.object({ email: z.string().min(1).max(254) }).strict()]).openapi('ConsentContact', { description: 'A phone (any local or international form) or an email.' });
const ConsentMethodSchema = z.enum(['ELECTRONIC', 'WRITTEN']);
const ConsentStatementFields = {
  givenAt: z.string().datetime().optional().openapi({ description: 'When the customer consented; defaults to now, never in the future.' }),
  method: ConsentMethodSchema,
  wordingVersion: z.string().min(1).max(32).openapi({ description: 'The wording version the app showed.' }),
  source: z.string().min(1).max(16),
};
export const InlineConsentSchema = z.object(ConsentStatementFields).strict().openapi('InlineConsent');
export const RecordDigitalConsentRequestSchema = z
  .object({ contact: ConsentContactInputSchema, customerId: uuid.optional(), state: z.enum(['GIVEN', 'WITHDRAWN']), ...ConsentStatementFields })
  .strict()
  .openapi('RecordDigitalConsentRequest');
export const DigitalConsentSchema = z
  .object({
    id: uuid,
    customerId: uuid.nullable(),
    contactKind: z.enum(['PHONE', 'EMAIL']),
    contact: z.string(),
    state: z.enum(['GIVEN', 'WITHDRAWN']),
    givenAt: z.string().datetime(),
    recordedAt: z.string().datetime(),
    method: ConsentMethodSchema,
    wordingVersion: z.string(),
    source: z.string(),
  })
  .openapi('DigitalConsent');
export const DigitalConsentQuerySchema = z.object({ phone: z.string().max(40).optional(), email: z.string().max(254).optional(), customerId: uuid.optional() });
export const DigitalConsentsSchema = z
  .object({ contacts: z.array(z.object({ contactKind: z.enum(['PHONE', 'EMAIL']), contact: z.string(), current: DigitalConsentSchema, history: z.array(DigitalConsentSchema) })) })
  .openapi('DigitalConsents');
export const IssuedCopyRequestSchema = z
  .discriminatedUnion('channel', [
    z.object({
      channel: z.enum(['DOWNLOAD', 'EMAIL', 'SHARE', 'PRINT']),
      mark: z.enum(['COPY', 'CERTIFIED_COPY']).optional().openapi({ description: 'MUT-2800: what to make once the original has gone out (COPY when absent). While it has not, the original is given whatever this says. CERTIFIED_COPY where the country has one, else 422 CERTIFIED_COPY_UNAVAILABLE. The response’s X-Document-Mark says what was made. Since 1.674.0-mut2799.' }),
    }),
    z.object({ channel: z.literal('SEND'), recipient: ConsentContactInputSchema, consent: InlineConsentSchema.optional() }),
  ])
  .openapi('IssuedCopyRequest', { description: 'MUT-1184: SEND records a copy handed to a recipient (a partner app on the owner\'s session); it needs a GIVEN consent for that contact or an inline one, else 409 DIGITAL_CONSENT_REQUIRED.' });
// ---- MUT-1435: send an issued document to a customer by email ----
const SendByEmailRequestSchema = z
  .object({
    channel: z.literal('EMAIL'),
    to: z.string().min(3).max(254),
    consent: InlineConsentSchema.optional(),
    saveToCustomer: z.boolean().optional().openapi({ description: 'Store the address on the document\'s customer when it has none; never overwrites.' }),
  })
  .strict();
/** MUT-1436 (flag DOCUMENT_SMS): the same send over SMS; `to.phone` is a mobile (local numbers read with the profile's country). */
const SendBySmsRequestSchema = z
  .object({
    channel: z.literal('SMS'),
    to: z.object({ phone: z.string().min(3).max(32) }).strict(),
    consent: InlineConsentSchema.optional(),
    saveToCustomer: z.boolean().optional().openapi({ description: 'Store the number on the document\'s customer when it has none; never overwrites.' }),
  })
  .strict();
export const SendIssuedDocumentRequestSchema = z.discriminatedUnion('channel', [SendByEmailRequestSchema, SendBySmsRequestSchema]).openapi('SendIssuedDocumentRequest');
export const SentIssuedDocumentSchema = z
  .object({
    copyIndex: z.number().int(),
    to: z.string(),
    deliveryState: z.enum(['PENDING', 'SENT', 'DELIVERED', 'BOUNCED']).openapi({ description: 'SENT: the mail provider accepted it. DELIVERED and BOUNCED follow from its webhook.' }),
    sentAt: z.string().datetime(),
    linkExpiresAt: z.string().datetime(),
  })
  .openapi('SentIssuedDocument');
/** MUT-1636: the list's filter, as a bulk send or a zip takes it in place of ids (the request MUT-1640 will take too). */
export const IssuedSelectionFilterSchema = z
  .object({
    state: z.enum(ISSUED_STATE_FILTERS).optional(),
    notSent: z.boolean().optional(),
    q: z.string().trim().min(1).max(100).optional(),
    from: IsoDateSchema.optional(),
    to: IsoDateSchema.optional(),
    docType: IssuedDocTypeSchema.optional(),
    customerId: uuid.optional(),
    currency: CurrencySchema.optional(),
  })
  .strict()
  .openapi('IssuedSelectionFilter');
export const SEND_BATCH_MAX_DOCUMENTS = 50;
export const SendBatchRequestSchema = z
  .object({
    ids: z.array(uuid).min(1).max(SEND_BATCH_MAX_DOCUMENTS).optional(),
    filter: IssuedSelectionFilterSchema.optional(),
    dryRun: z.boolean().optional().openapi({ description: 'Sends and writes nothing; answers what a send would do.' }),
  })
  .refine((b) => (b.ids ? 1 : 0) + (b.filter ? 1 : 0) === 1, { message: 'Give ids or a filter, not both' })
  .openapi('SendBatchRequest', { description: 'MUT-1636 (flag DOCUMENT_SEND): up to 50 documents by id, or by the list\'s filter (more than 50 matches is 422 TOO_MANY). Each goes by email to the customer\'s address on record.' });
const BatchSkipReasonSchema = z.enum(['NO_EMAIL', 'NO_CONSENT', 'CANCELLED', 'NOT_FOUND', 'RATE_LIMITED', 'FAILED']);
const BatchSkipSchema = z.object({ id: uuid, reason: BatchSkipReasonSchema });
export const SendBatchDryRunSchema = z
  .object({
    toSend: z.number().int(),
    skipped: z.array(BatchSkipSchema),
    alreadySent: z.array(z.object({ id: uuid, docType: IssuedDocTypeSchema, number: z.number().int(), to: z.string(), at: z.string().datetime() })).openapi({ description: 'Of the documents that would go out: those sent before, with the latest send\'s address and time.' }),
    capped: z.boolean().openapi({ description: 'A filter matched more than 50; only the first 50 are counted.' }),
    rateLimited: z.object({ now: z.number().int(), retryAt: z.string().datetime() }).nullable().openapi({ description: 'How many can go now, and when the rest can, when the hourly allowance (60) will not cover them all.' }),
  })
  .openapi('SendBatchDryRun');
export const SendBatchResultSchema = z
  .object({
    sent: z.array(z.object({ id: uuid, copyIndex: z.number().int(), channel: z.literal('EMAIL'), to: z.string() })),
    skipped: z.array(BatchSkipSchema),
    retryAt: z.string().datetime().nullable().optional().openapi({ description: 'When the documents skipped as RATE_LIMITED can go.' }),
  })
  .openapi('SendBatchResult');
export const IssuedZipTicketRequestSchema = z
  .object({
    ids: z.array(uuid).min(1).max(200).optional(),
    filter: IssuedSelectionFilterSchema.optional(),
    locale: z.enum(['ar', 'he', 'en']).optional().openapi({ description: 'The language of the file names; the caller\'s own when absent.' }),
    mark: z.enum(['COPY', 'CERTIFIED_COPY']).optional().openapi({ description: 'MUT-2800: one choice for every document whose original already went out (COPY when absent). Since 1.674.0-mut2799.' }),
  })
  .refine((b) => (b.ids ? 1 : 0) + (b.filter ? 1 : 0) === 1, { message: 'Give ids or a filter, not both' })
  .refine((b) => !b.ids || new Set(b.ids).size === b.ids.length, { message: 'ids must not repeat' })
  .openapi('IssuedZipTicketRequest', { description: 'MUT-1636: up to 200 documents by id, or by the list\'s filter (more than 200 matches is 422 TOO_MANY {count, max: 200}; bigger zips go through MUT-1640).' });
export const IssuedZipTicketSchema = z
  .object({ ticket: z.string(), expiresAt: z.string().datetime(), count: z.number().int().openapi({ description: 'Documents the zip will hold.' }) })
  .openapi('IssuedZipTicket');
// ---- MUT-2799, MUT-2800: before a download, and allocation numbers added after issuing ----
export const DownloadCheckRequestSchema = z
  .object({
    ids: z.array(uuid).min(1).max(1000).optional(),
    filter: IssuedSelectionFilterSchema.optional(),
  })
  .refine((b) => (b.ids ? 1 : 0) + (b.filter ? 1 : 0) === 1, { message: 'Give ids or a filter, not both' })
  .refine((b) => !b.ids || new Set(b.ids).size === b.ids.length, { message: 'ids must not repeat' })
  .openapi('DownloadCheckRequest');
export const MissingAllocationItemSchema = z
  .object({
    id: uuid,
    docType: IssuedDocTypeSchema,
    number: z.number().int(),
    documentDate: IsoDateSchema,
    customerName: z.string(),
    customerTaxId: z.string().nullable().openapi({ description: 'Null: ask for the client’s number with the allocation number.' }),
    currency: CurrencySchema.openapi({ description: 'The currency of the three amounts: the legal one (ILS), also for a document in a foreign currency.' }),
    net: AmountSchema,
    vat: AmountSchema,
    gross: AmountSchema,
  })
  .openapi('MissingAllocationItem');
export const MissingAllocationsSchema = z
  .object({
    available: z.boolean().openapi({ description: 'False where the business’s country has no allocation numbers: show no filter, list or notice.' }),
    items: z.array(MissingAllocationItemSchema).openapi({ description: 'Newest first.' }),
    total: z.number().int(),
    requestUrl: z.string().nullable().openapi({ description: 'The Tax Authority’s page for requesting a number by hand.' }),
  })
  .openapi('MissingAllocations');
export const DownloadCheckSchema = z
  .object({
    count: z.number().int(),
    copies: z
      .object({
        original: z.number().int().openapi({ description: 'Documents that go out as the original: it never went out.' }),
        given: z.number().int().openapi({ description: 'Documents whose original already went out: these go out as the chosen copy.' }),
        givenAt: z.string().datetime().nullable().openapi({ description: 'When the original went out, for a single document.' }),
        choices: z.array(z.enum(['COPY', 'CERTIFIED_COPY'])).openapi({ description: 'What to ask before downloading; empty: ask nothing and download.' }),
      })
      .openapi('DownloadCheckCopies')
      .nullable()
      .openapi({ description: 'Null for someone who may not issue (an accountant): their downloads are copies, ask nothing.' }),
    allocation: z
      .object({ items: z.array(MissingAllocationItemSchema), total: z.number().int().openapi({ description: 'Every document of the business without a number.' }), requestUrl: z.string().nullable() })
      .nullable()
      .openapi({ description: 'Of the asked documents, those without an allocation number: show them before download, send or share. Null where the country has none.' }),
  })
  .openapi('DownloadCheck');
export const LateAllocationRequestSchema = z
  .object({
    allocationNumber: z.string().max(32),
    customerTaxId: z.string().max(32).optional().openapi({ description: 'The client’s number, when none is on record: kept on the client.' }),
  })
  .strict()
  .openapi('LateAllocationRequest');
export const LateAllocationSchema = z
  .object({ allocationNumber: z.string(), remaining: z.number().int().openapi({ description: 'Documents of the business still without a number.' }) })
  .openapi('LateAllocation');

export const IssuingGapsSchema = z
  .object({ types: z.array(z.object({ docType: IssuedDocTypeSchema, start: z.number().int(), last: z.number().int(), missing: z.array(z.number().int()) })) })
  .openapi('IssuingGaps');

// ---- MUT-660 (ADR-270): documents due, Issue all, not for invoice ----
const DueEntryKindSchema = z.enum(['owed', 'received']);
const DueEntryRefSchema = z.object({ kind: DueEntryKindSchema, id: uuid }).openapi('DueEntryRef');
/** MUT-85 (ADR-372): an item of Issue all; a lump sum's per-entry document names its share. */
const IssueDueRefSchema = DueEntryRefSchema.extend({
  shareOf: uuid.optional().openapi({ description: 'A lump sum’s per-entry document: the Owed whose share of this Received it is (the item’s shareOf). Without it, the first share not yet issued in this call. Since 1.234.0-mut85.' }),
  heldKey: z.string().min(8).max(128).optional().openapi({ description: 'MUT-2004 (ADR-560): send the item again after the accountant approved issuing it without an allocation number: its hold’s key (the item’s `hold.heldKey`). Issued dated today, with `withoutAllocation`, and the hold closes as ISSUED. A hold in any other status, of another entry, or unknown: 409 ALLOCATION_HOLD_STATE and nothing in the call is issued. In a response, echoed as sent. Since 1.438.0-mut2004.' }),
}).openapi('IssueDueRef');
export const DueKindSchema = z.enum(['TAX_INVOICE', 'PAYMENT_REQUEST', 'RECEIPT', 'TAX_INVOICE_RECEIPT']).openapi('DueKind');
export const DueReasonSchema = z
  .enum(['PAYMENT_REQUEST_PENDING', 'CURRENCY_NOT_ILS', 'MIXED_ALLOCATION', 'RECORDED_ELSEWHERE', 'NEEDS_CUSTOMER'])
  .openapi('DueReason', { description: 'Why it can’t be issued in MTB3A as it stands; it can still be attached (an invoice issued elsewhere) or marked not for invoice. NEEDS_CUSTOMER (MUT-1956, ADR-558, since 1.500.0-mut1956): a Received the person recorded with no customer; its group has `customerId` null and Issue all never takes it: the issue form asks for a customer (or Skip, a private sale), and PUT /v1/payments/{id}/client writes the chosen one to the Received. A client that does not know a value reads it as not issuable.' });
export const DueItemSchema = z
  .object({
    kind: DueKindSchema.nullable().openapi({ description: 'The document due; null in the not-for-invoice view' }),
    entry: z
      .object({ kind: z.enum(['owed', 'received', 'repeat']), id: uuid, number: z.string() })
      .openapi({ description: 'The income entry the item is for. MUT-2008: `repeat` for a repeat schedule\'s date (`id` the schedule, `number` empty, `origin` REPEAT); since 1.477.0-mut2005, only while REPEAT_DOCUMENTS is on.' }),
    customerId: uuid.nullable(),
    amount: AmountSchema,
    currency: CurrencySchema,
    date: IsoDateSchema.openapi({ description: 'The Owed’s posting date or the Received’s date' }),
    issuable: z.boolean(),
    action: z.enum(['ISSUE', 'ATTACH']).openapi({ description: 'MUT-1651 (D9): ISSUE where the profile issues its documents here; ATTACH where it issues them in another system (the item is an invoice made there, still to attach: scan, photo, file, PDF or email). Attaching it clears the item. Additive since 1.361.0-mut1651.' }),
    reason: DueReasonSchema.nullable(),
    appliesToDocumentId: uuid.nullable().openapi({ description: 'A receipt: the tax invoice it pays' }),
    privateSale: z.boolean().optional().openapi({ description: 'MUT-1956 (S3b, ADR-705): a Received the person pressed Skip for (a private sale): issuable with customerId null, issued with skipCustomer, Issue all included. Absent otherwise. Since 1.500.0-mut1956.' }),
    shareOf: uuid.nullable().openapi({ description: 'MUT-85 (ADR-372): one transfer that paid several Owed entries is due one document per entry; this is the Owed whose share of the Received the item is (null otherwise). A Received may then have several items. Since 1.234.0-mut85.' }),
    hold: z
      .object({ heldKey: z.string(), status: z.enum(['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED']) })
      .nullable()
      .optional()
      .openapi({ description: 'MUT-2004 (ADR-560): the Tax Authority is holding this item’s allocation number (the newest open hold of its entry). HELD and REVIEW_REQUESTED wait for the accountant, and Issue all skips the item (answers held with this key); CONTINUE_APPROVED: send it in Issue all with `heldKey`. Null otherwise, and in the not-for-invoice view. Since 1.438.0-mut2004.' }),
    backing: z
      .object({
        state: z.enum(INCOME_BACKING_STATES),
        remaining: AmountSchema.nullable().openapi({ description: 'An Owed: what is still to collect (gross − paid − credited − written off); null for a Received.' }),
        gross: AmountSchema.nullable().openapi({ description: 'An Owed: its gross, for «{remaining} left · of {gross}»; null for a Received.' }),
      })
      .optional()
      .openapi({ description: 'MUT-2077 (epic MUT-2025): where the item’s money stands, derived on read like `IncomeBacking.state` (an Owed: TO_COLLECT, PARTLY_COLLECTED, COLLECTED, CREDITED, WRITTEN_OFF; a Received: COLLECTED). Absent in the not-for-invoice view. An older server omits it: the client keeps the old wording. Since 1.445.0-mut2077.' }),
    origin: z.enum(['REPEAT']).optional().openapi({ description: 'MUT-2008 (ADR-657): REPEAT for a repeat schedule\'s date (issued through its issue-start and `fromRepeat`, never by Issue all); absent for an income entry. Since 1.477.0-mut2005.' }),
    repeat: z
      .object({ scheduleId: uuid, date: IsoDateSchema, overflow: z.number().int().openapi({ description: 'Older dates of the schedule still due beyond the three listed (on its oldest listed item; 0 on the others).' }) })
      .optional()
      .openapi({ description: 'MUT-2008: the schedule and date of a REPEAT item. Its `amount` is the lines as typed; the issue computes VAT at its date. Since 1.477.0-mut2005.' }),
  })
  .openapi('DueItem');
export const DocumentsDueQuerySchema = z.object({
  view: z.enum(['to-issue', 'not-for-invoice']).default('to-issue'),
  olderThanMonths: z.coerce.number().int().min(0).max(120).default(0).openapi({ description: 'Only items dated before today minus N months (0 = all)' }),
});
export const DocumentsDueSchema = z
  .object({
    view: z.enum(['to-issue', 'not-for-invoice']),
    groups: z.array(
      z.object({
        customerId: uuid.nullable(),
        privateSale: z.boolean().optional().openapi({ description: 'MUT-1956 (S3b): with customerId null, true for the private sales group (issuable, Issue all included), false for No client (NEEDS_CUSTOMER items). Since 1.500.0-mut1956.' }),
        items: z.array(DueItemSchema),
        issueAll: z.number().int().optional().openapi({ description: 'MUT-2004: how many of the group’s items Issue all would issue as sent: issuable, with no open hold (`hold` null). An approved hold is sent with its `heldKey`. Since 1.438.0-mut2004.' }),
      }),
    ),
    counts: z.object({ total: z.number().int(), byKind: z.record(z.string(), z.number().int()) }),
  })
  .openapi('DocumentsDue');
export const DocumentsDueCountSchema = z.object({ total: z.number().int() }).openapi('DocumentsDueCount');
export const IssueDueRequestSchema = z
  .object({
    customerId: uuid.nullable(),
    privateSale: z.boolean().optional().openapi({ description: 'MUT-1956 (S3b, ADR-705): with customerId null, true for the private-sale group (Skip already pressed: issued with no customer), false for No client; an item of the other group answers refused OTHER_CLIENT. Omitted: both, as before. Since 1.500.0-mut1956.' }),
    items: z.array(IssueDueRefSchema).min(1).max(25),
  })
  .strict()
  .openapi('IssueDueRequest');
/**
 * MUT-731 (ADR-284): the details of a 409 PLAN_LIMIT (billing/plan-limit.ts). `used`, `cap` and `resetsOn` come with the
 * monthly meters (documents, scans); `cap` with businesses and partners. Additive since 1.145.0-mut731.
 */
export const PlanLimitDetailsSchema = z
  .object({
    limit: z.enum(['documents', 'scans', 'businesses', 'partners', 'taxAuthority', 'members', 'accountantMessages', 'documentSms', 'employees', 'savedItems', 'budgetLines', 'budgetYears']).openapi({ description: 'MUT-1436: `documentSms` (monthly; documents sent by SMS) additive since 1.357.0-mut1436. MUT-981: `accountantMessages` (monthly; client books your messages reach) additive since 1.266.0-mut981.' }),
    plan: z.string(),
    nextPlan: z.enum(['solo', 'business', 'firm']).nullable(),
    canUpgrade: z.boolean(),
    used: z.number().int().optional(),
    cap: z.number().int().optional(),
    resetsOn: z.string().optional().openapi({ description: 'YYYY-MM-DD, the 1st of the next Asia/Jerusalem month' }),
  })
  .openapi('PlanLimitDetails');

export const IssueDueResultSchema = z
  .object({
    results: z.array(
      z.object({
        entry: IssueDueRefSchema,
        status: z.enum(['issued', 'held', 'refused']),
        reason: z.string().nullable().openapi({ description: 'Why it was held or refused (NOT_DUE, OTHER_CLIENT, a DueReason, or the issue error’s reason)' }),
        document: IssuedDocumentBaseSchema.nullable(),
        heldKey: z.string().nullable().optional().openapi({ description: 'MUT-2004: status held: the held issue’s key (the 409 ALLOCATION_HELD `heldKey`), for the decision calls and the re-send. Null otherwise. Since 1.438.0-mut2004.' }),
        next: NextStepSchema.optional().openapi({ description: 'MUT-1957: held and refused items wait in To issue (WAITS, with the refusal in `reason`). Since 1.433.0-mut1957.' }),
      }),
    ),
    issued: z.number().int(),
    /**
     * MUT-731: the plan's monthly documents ran out partway (reason PLAN_LIMIT on that item and every one after it, which
     * were not tried). Absent otherwise. Additive since 1.145.0-mut731.
     */
    limit: PlanLimitDetailsSchema.optional(),
  })
  .openapi('IssueDueResult');
export const SettleAndIssueResponseSchema = z
  .object({
    receivable: ReceivableSchema,
    payment: PaymentSchema,
    issue: z.object({
      status: z.enum(['issued', 'not_requested', 'not_due', 'held', 'failed']).openapi({ description: 'issued: the document was issued (or already was, on a retry). not_requested: issue was false. not_due: the payment is due no document (a No document client, marked not for invoice). held: the Tax Authority held the allocation number. failed: issuing was refused; the payment is recorded and its document waits in To issue.' }),
      reason: z.string().nullable().openapi({ description: 'The refusal’s reason (ALLOCATION_NUMBER_REQUIRED, ALLOCATION_HELD, ISSUING_SETUP_INCOMPLETE, a DueReason, …) when status is held or failed' }),
      document: IssuedDocumentBaseSchema.nullable(),
    }),
    next: NextStepSchema.optional().openapi({ description: 'MUT-1957: what happens next; always present since 1.433.0-mut1957. `issue.status` stays for older clients.' }),
  })
  .openapi('SettleAndIssueResponse');

/** MUT-1015 (ADR-373): apply money logged as Received to Owed entries; an allocation of that payment, never a second one. */
export const ApplyPaymentRequestSchema = z
  .object({
    allocations: z
      .array(AllocationRequestSchema)
      .min(1)
      .max(200)
      .openapi({ description: 'The entries and how much of the payment goes to each, in the payment’s currency; together no more than what is unallocated (the rest stays unallocated). No entry twice.' }),
    paymentAccountId: paymentAccountIdInput.openapi({ description: 'MUT-1476: the bank account the money went into. Absent keeps the one it has; null clears it; an id must fit the payment’s method (422 ACCOUNT_KIND_MISMATCH, ACCOUNT_ARCHIVED, PAYMENT_ACCOUNT_NOT_FOUND), checked before anything is applied. Since 1.338.0-mut1476.' }),
    issue: z.boolean().optional().openapi({ description: 'Issue each entry’s document in the same step (default true, where invoicing is on and the money has no document yet).' }),
    offerAfterSaving: offerAfterSavingInput,
  })
  .strict()
  .openapi('ApplyPaymentRequest');

/** MUT-85 (ADR-372): what happened to each entry's document. */
export const SettleBatchIssueSchema = z
  .object({
    receivableId: uuid,
    status: z.enum(['issued', 'not_requested', 'not_due', 'held', 'failed']).openapi({ description: 'As SettleAndIssueResponse.issue.status, per entry' }),
    reason: z.string().nullable(),
    document: IssuedDocumentBaseSchema.nullable(),
    heldKey: z.string().nullable().optional().openapi({ description: 'MUT-2004: status held: the held issue’s key (the 409 ALLOCATION_HELD `heldKey`), for the decision calls and the re-send. Null otherwise. Since 1.438.0-mut2004.' }),
    next: NextStepSchema.optional().openapi({ description: 'MUT-1957: what happens next for this entry.' }),
  })
  .openapi('SettleBatchIssue');
export const SettleBatchResponseSchema = z
  .object({
    payment: PaymentSchema,
    receivables: z.array(ReceivableSchema).openapi({ description: 'The entries it paid, as they read after it, in the order of the request' }),
    issues: z.array(SettleBatchIssueSchema).openapi({ description: 'One per entry, in the same order. Empty when invoicing is off for the profile.' }),
    next: NextStepSchema.optional().openapi({ description: 'MUT-1957: what happens next for the payment; always present since 1.433.0-mut1957.' }),
  })
  .openapi('SettleBatchResponse');
export const ApplyPaymentResponseSchema = z
  .object({
    payment: PaymentSchema,
    receivables: z.array(ReceivableSchema).openapi({ description: 'The entries it was applied to, as they read after it, in the order of the request' }),
    issues: z.array(SettleBatchIssueSchema).openapi({ description: 'One per entry, in the same order; not_due with reason HAS_DOCUMENT when the money already had its document. Empty when invoicing is off for the profile.' }),
    next: NextStepSchema.optional().openapi({ description: 'MUT-1957: what happens next for the payment; always present since 1.433.0-mut1957.' }),
  })
  .openapi('ApplyPaymentResponse');

export const NotForInvoiceRequestSchema = z.object({ items: z.array(DueEntryRefSchema).min(1).max(500), value: z.boolean() }).strict().openapi('NotForInvoiceRequest');
export const NotForInvoiceResultSchema = z.object({ changed: z.number().int() }).openapi('NotForInvoiceResult');
export const SetNotForInvoiceRequestSchema = z.object({ value: z.boolean() }).strict().openapi('SetNotForInvoiceRequest');
export const NotForInvoiceEntrySchema = z.object({ kind: DueEntryKindSchema, id: uuid, notForInvoice: z.boolean(), version: z.number().int() }).openapi('NotForInvoiceEntry');

// ---- MUT-735 (ADR-281): the operator's usage reports ----------------------------------------------------------------

const UsagePlanEnum = z.enum(['starter', 'solo', 'business', 'firm', 'accountant', 'freelancer', 'malafat', 'none']);
const UsageMonthQuery = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .optional()
  .openapi({ param: { name: 'month', in: 'query' }, example: '2026-12', description: 'YYYY-MM, the Asia/Jerusalem month; absent = this month.' });

const UsageMeterViewSchema = z
  .object({
    /** MUT-1013: `ai_reads` added (additive since 1.232.0-mut1013). MUT-1072: `email_receipts` (additive since 1.260.0-mut1072). MUT-981: `acct_messages`, client books an accountant's messages reached (additive since 1.266.0-mut981). MUT-1436: `doc_sms`, documents sent by SMS (additive since 1.357.0-mut1436). */
    meter: z.enum(['documents', 'scans', 'ai_reads', 'email_receipts', 'acct_messages', 'doc_sms']),
    used: z.number().int().nonnegative(),
    limit: z.number().int().nonnegative().nullable(),
    level: z.enum(['ok', 'near', 'nudge', 'at_cap']),
  })
  .openapi('UsageMeterView');

export const OperatorUsageMonthQuerySchema = z.object({ month: UsageMonthQuery });

export const OperatorUsageOverviewSchema = z
  .object({
    month: z.string(),
    plans: z.array(
      z.object({
        plan: UsagePlanEnum,
        payers: z.number().int().openapi({ description: 'Payers holding a counter this month.' }),
        near: z.number().int().openapi({ description: 'Of them, at 80% or more of a cap and under it.' }),
        capped: z.number().int().openapi({ description: 'At a cap.' }),
        over: z.number().int().openapi({ description: 'Past a cap (their plan changed down).' }),
        kinds: z.array(z.object({ kind: z.string(), events: z.number().int(), payers: z.number().int() })),
      }),
    ),
    stepUpUntil: z.string().datetime().nullable(),
  })
  .openapi('OperatorUsageOverview');

export const OperatorUsagePeopleQuerySchema = z.object({
  month: UsageMonthQuery,
  plan: UsagePlanEnum.optional().openapi({ param: { name: 'plan', in: 'query' } }),
  filter: z.enum(['near', 'capped', 'over']).optional().openapi({ param: { name: 'filter', in: 'query' }, description: 'near: ≥80% of a cap and under it; capped: at it; over: past it. Absent: everyone with a counter.' }),
  limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ param: { name: 'limit', in: 'query' } }),
  cursor: z.string().max(80).optional().openapi({ param: { name: 'cursor', in: 'query' } }),
});

const OperatorUsagePersonSchema = z.object({
  subjectKey: z.string(),
  userId: z.string().uuid().nullable(),
  email: z.string().nullable(),
  name: z.string(),
  plan: UsagePlanEnum,
  meters: z.array(UsageMeterViewSchema),
});

export const OperatorUsagePeopleSchema = z
  .object({ month: z.string(), items: z.array(OperatorUsagePersonSchema), nextCursor: z.string().nullable(), stepUpUntil: z.string().datetime().nullable() })
  .openapi('OperatorUsagePeople');

export const OperatorAccountUsageSchema = z
  .object({
    months: z.array(z.object({ month: z.string(), plan: UsagePlanEnum, meters: z.array(UsageMeterViewSchema) })),
    profiles: z.array(
      z.object({
        organizationId: z.string().uuid().nullable(),
        name: z.string().nullable(),
        months: z.array(z.object({ month: z.string(), documents: z.number().int(), scans: z.number().int(), other: z.number().int() })),
      }),
    ),
    stepUpUntil: z.string().datetime().nullable(),
  })
  .openapi('OperatorAccountUsage');

const UsageDayQuery = (name: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional()
    .openapi({ param: { name, in: 'query' }, description: 'YYYY-MM-DD, an Asia/Jerusalem day; both ends inclusive. Default: the last 7 days.' });

export const OperatorUsageRoutesQuerySchema = z.object({ from: UsageDayQuery('from'), to: UsageDayQuery('to') });

// ---- MUT-1108: Operator › Pilot ending ----------------------------------------------

export const OperatorPilotEndingRowSchema = z
  .object({
    userId: z.string().uuid(),
    email: z.string(),
    displayName: z.string(),
    locale: z.enum(['en', 'ar', 'he']),
    cohort: z.string(),
    plan: z.enum(['solo', 'business', 'firm']),
    state: z.enum(['running', 'grace']),
    endsAt: z.string().datetime(),
    graceEndsAt: z.string().datetime(),
    daysLeft: z.number().int().openapi({ description: 'Running: local days to the last day (0 on it). Grace: grace days left, counting today.' }),
    stage: z.string().openapi({ description: 'd30, d14, d7, d1, end or grace' }),
    mailReached: z.enum(['d30', 'd14', 'd7', 'd1', 'end', 'grace_over']).nullable().openapi({ description: 'The latest stage mailed to them' }),
    mailPending: z.enum(['capped', 'failed']).nullable().openapi({ description: 'The mail for the current stage did not go and waits for the next run' }),
    paid: z.boolean(),
    recap: z.object({ transactions: z.number().int(), allocationNumbers: z.number().int(), minutesSaved: z.number().int() }).nullable(),
    lastSignInAt: z.string().datetime().nullable(),
    coOwners: z.array(z.object({ userId: z.string().uuid(), displayName: z.string(), email: z.string() })),
    phone: z.string().nullable(),
    whatsapp: z.string().nullable().openapi({ description: 'wa.me link with the message, only when the phone is international' }),
    message: z.string().openapi({ description: 'The short message in the tester’s language' }),
  })
  .openapi('OperatorPilotEndingRow');
export const OperatorPilotEndingSchema = z.object({ items: z.array(OperatorPilotEndingRowSchema) }).openapi('OperatorPilotEnding');

// ---- MUT-1953: Operator > Allocation orphans -----------------------------------------

export const OperatorAllocationOrphanSchema = z
  .object({
    id: z.string().uuid(),
    organizationId: z.string().uuid(),
    requestKey: z.string().openapi({ description: 'The issue\u2019s Idempotency-Key' }),
    invoiceId: z.string().openapi({ description: 'What the Tax Authority knows the invoice as' }),
    docType: z.string(),
    documentNumber: z.number().int().openapi({ description: 'The document number the approval was asked for' }),
    number: z.string().openapi({ description: 'The granted allocation number' }),
    grantedAt: z.string().datetime(),
    cancellable: z.literal(false).openapi({ description: 'The Tax Authority\u2019s decision service answers an unapproved invoice only: an approved number is recorded, not cancelled' }),
  })
  .openapi('OperatorAllocationOrphan');
export const OperatorAllocationOrphansSchema = z.object({ items: z.array(OperatorAllocationOrphanSchema) }).openapi('OperatorAllocationOrphans');

export const OperatorUsageRoutesSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    routes: z.array(
      z.object({
        routeKey: z.string().openapi({ example: 'POST /v1/issued-documents' }),
        count: z.number().int(),
        clientErrors: z.number().int(),
        serverErrors: z.number().int(),
        meanMs: z.number().int(),
        p95Ms: z.number().int().nullable().openapi({ description: 'The upper bound of the duration bucket the 95th percentile falls in.' }),
        p95Over: z.boolean().openapi({ description: 'The 95th percentile is over 10 s (p95Ms then says 10000).' }),
      }),
    ),
    stepUpUntil: z.string().datetime().nullable(),
  })
  .openapi('OperatorUsageRoutes');

export const OperatorUsageExportQuerySchema = z.object({
  view: z.enum(['overview', 'people', 'routes']).openapi({ param: { name: 'view', in: 'query' } }),
  month: UsageMonthQuery,
  plan: UsagePlanEnum.optional().openapi({ param: { name: 'plan', in: 'query' } }),
  filter: z.enum(['near', 'capped', 'over']).optional().openapi({ param: { name: 'filter', in: 'query' } }),
  from: UsageDayQuery('from'),
  to: UsageDayQuery('to'),
});

// ---- MUT-1233: the monthly product-news email ------------------------------------

const NewsMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).openapi({ example: '2026-12', description: 'The issue’s month, YYYY-MM.' });
const NewsTextsSchema = (max: number) => z.object({ ar: z.string().max(max), en: z.string().max(max), he: z.string().max(max) }).strict();
export const ProductNewsMonthParamSchema = z.object({ month: NewsMonthSchema.openapi({ param: { name: 'month', in: 'path' } }) });
export const ProductNewsDraftRequestSchema = z
  .object({
    subject: NewsTextsSchema(NEWS_SUBJECT_MAX).openapi({ description: 'One plain line per language; the mail adds the month.' }),
    body: NewsTextsSchema(NEWS_BODY_MAX).openapi({ description: 'Markdown per language: headings, paragraphs, bullets, bold, links. Nothing else is rendered.' }),
    features: z.array(z.enum(FEATURE_PROMPT_IDS)).max(FEATURE_PROMPT_IDS.length).openapi({ description: 'Feature-ladder ids the issue covers: their discovery tips wait newsHoldDays after it is sent.' }),
  })
  .strict()
  .openapi('ProductNewsDraftRequest');
const NewsPreviewSchema = z.object({ subject: z.string(), headline: z.string(), paragraphs: z.array(z.string()) });
export const ProductNewsIssueSchema = z
  .object({
    month: z.string(),
    status: z.enum(['DRAFT', 'APPROVED', 'SENT']),
    subject: NewsTextsSchema(NEWS_SUBJECT_MAX),
    body: NewsTextsSchema(NEWS_BODY_MAX),
    features: z.array(z.string()),
    approvedBy: z.string().nullable(),
    approvedAt: z.string().nullable(),
    sentAt: z.string().nullable(),
    recipients: z.number().int().nullable(),
    updatedAt: z.string(),
    preview: z.object({ ar: NewsPreviewSchema.nullable(), en: NewsPreviewSchema.nullable(), he: NewsPreviewSchema.nullable() }).openapi({ description: 'What each language’s mail says (subject as sent, headline, paragraphs as text); null when that language is empty.' }),
    problems: z.array(z.enum(['month', 'ar', 'en', 'he'])).openapi({ description: 'What stops Approve: the languages whose subject or body is missing (Hebrew only when half written).' }),
  })
  .openapi('ProductNewsIssue');
export const ProductNewsListSchema = z
  .object({
    enabled: z.boolean().openapi({ description: 'PRODUCT_NEWS_MAIL: false = Send sends nothing.' }),
    hebrew: z.boolean().openapi({ description: 'PRODUCT_NEWS_HEBREW: Hebrew readers get the Hebrew text only while on.' }),
    stepUpUntil: z.string().nullable(),
    issues: z.array(ProductNewsIssueSchema),
  })
  .openapi('ProductNewsList');
export const ProductNewsRunSchema = z
  .object({
    enabled: z.boolean(),
    month: z.string(),
    status: z.enum(['sent', 'incomplete', 'skipped']),
    reason: z.enum(['flag-off', 'no-issue', 'not-approved', 'already-sent', 'mailer-off', 'bad-month']).nullable().openapi({ description: 'Why nothing was sent, for `skipped`.' }),
    recipients: z.number().int().openapi({ description: 'People reached for this month so far (sent now or on an earlier run).' }),
    sent: z.number().int(),
    duplicate: z.number().int().openapi({ description: 'Already sent on an earlier run.' }),
    optedOut: z.number().int(),
    suppressed: z.number().int(),
    capped: z.number().int(),
    failed: z.number().int(),
  })
  .openapi('ProductNewsRun');
// ---- MUT-2052 (ADR-745): campaign mail, measured --------------------------------

export const MailLinkTargetSchema = z.object({ path: z.string().openapi({ example: '/capture', description: 'A path of the portal, with its query and fragment. Always starts with one `/`.' }) }).openapi('MailLinkTarget');
export const MailConversionRunSchema = z
  .object({
    enabled: z.boolean().openapi({ description: 'MAIL_LINK_TRACKING: false = nothing was checked.' }),
    checked: z.number().int(),
    converted: z.number().int(),
    closed: z.number().int().openapi({ description: 'Their days ended without a use.' }),
    failed: z.number().int().openapi({ description: 'Could not be read; tried again tomorrow.' }),
  })
  .openapi('MailConversionRun');
export const OperatorMailListSchema = z
  .object({
    enabled: z.boolean().openapi({ description: 'MAIL_LINK_TRACKING: false = new mails are not measured.' }),
    campaigns: z.array(
      z.object({
        mail: z.string().openapi({ example: 'product-news' }),
        campaign: z.string().openapi({ example: '2026-12', description: 'A month, or an ISO week (`2026-W52`).' }),
        sent: z.number().int(),
        bounced: z.number().int(),
        clicked: z.number().int().openapi({ description: 'People who opened at least one link.' }),
        converted: z.number().int().openapi({ description: 'People who then used the feature the mail teaches.' }),
        optedOut: z.number().int(),
        lastSentAt: z.string(),
      }),
    ),
  })
  .openapi('OperatorMailList');

export const ProductNewsJobRequestSchema = z.object({ month: NewsMonthSchema.optional() }).strict().openapi('ProductNewsJobRequest');

export const MomentsLearnRunSchema = z
  .object({
    enabled: z.boolean().openapi({ description: 'MOMENTS_LEARNING (with the engine): false = nothing was computed.' }),
    users: z.number().int().openapi({ description: 'Profiles written now.' }),
    batches: z.number().int().openapi({ description: 'Batches of up to 500 people taken.' }),
    more: z.boolean().openapi({ description: 'People were still due when the run reached its ceiling; the next run carries on.' }),
  })
  .openapi('MomentsLearnRun');

export const MomentsGoalsRunSchema = z
  .object({
    cohorts: z.number().int().openapi({ description: 'People followed: shown a moment, or held out of it, in the last 90 days (one per person, moment and group).' }),
    reached: z.number().int().openapi({ description: 'Of those, the ones who reached the goal inside its window.' }),
    written: z.number().int().openapi({ description: 'Goal rows taken in now (the rest were already there).' }),
  })
  .openapi('MomentsGoalsRun');

export const UsagePruneSummarySchema = z
  .object({
    deleted: z.object({ events: z.number().int(), counters: z.number().int(), routes: z.number().int() }),
    before: z.object({ eventsMonth: z.string(), countersMonth: z.string(), routesDay: z.string() }),
    retention: z.object({ eventMonths: z.number().int(), counterMonths: z.number().int(), routeDays: z.number().int() }),
    /** MUT-981: accountant message sends and their deliveries older than the same 13 months (the messages clients read stay). Additive since 1.266.0-mut981. */
    accountantMessages: z.object({ sends: z.number().int(), deliveries: z.number().int() }).optional(),
    /** MUT-1094: files of receipts the books check deleted more than 30 days ago, removed now. Additive since 1.288.0-mut1094. */
    booksCheckReceiptFiles: z.number().int().optional(),
    /** MUT-1224: moments ledger rows older than the same 13 months. Additive since 1.300.0-mut1224. */
    momentEvents: z.number().int().optional(),
    /** MUT-1714: files uploaded to a conversation and never sent, removed after 24 hours. Additive since 1.436.0-mut1714. */
    threadFiles: z.number().int().optional(),
    /** MUT-818: receipts whose upload never finished within 24 hours, removed now (count only). Additive since 1.557.0-mut818. */
    unfinishedReceiptUploads: z.number().int().optional(),
  })
  .openapi('UsagePruneSummary');

// ---- MUT-782 (ADR-343): VAT periods and "all receipts sent". Additive since 1.215.0-mut782. -----------------------

export const VatPeriodKindSchema = z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY', 'NONE']).openapi('VatPeriodKind');
export const VatPeriodStateSchema = z.enum(['OPEN', 'CLIENT_DONE', 'CONFIRMED', 'MORE_NEEDED']).openapi('VatPeriodState');

/** A period and where it stands. Months, not words: each client writes them in its own language. */
export const VatPeriodViewSchema = z
  .object({
    periodKey: z.string().openapi({ example: '2026-B5' }),
    kind: z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY']),
    year: z.number().int(),
    firstMonth: z.number().int().min(1).max(12),
    lastMonth: z.number().int().min(1).max(12),
    startDate: z.string().openapi({ example: '2026-09-01' }),
    endDate: z.string().openapi({ example: '2026-10-31' }),
    /** The filing day; null where none is stated (a yearly period). */
    due: z.string().nullable(),
    state: VatPeriodStateSchema,
    /** The accountant's note on Ask for more; null otherwise. */
    note: z.string().nullable(),
    announcedAt: z.string().datetime(),
    doneAt: z.string().datetime().nullable(),
    /** MUT-614 (since 1.249.0): asks made on this period (at most 2), and how many receipts the last one named. */
    askedCount: z.number().int().optional(),
    missingCount: z.number().int().nullable().optional(),
  })
  .openapi('VatPeriodView');

/** MUT-2519 (ADR-773): Books by month. */
export const BOOKS_FIRST_YEAR = 2000;
const BOOKS_LAST_YEAR = 2100;
export const BooksYearQuerySchema = z.object({
  year: z.coerce.number().int().min(BOOKS_FIRST_YEAR).max(BOOKS_LAST_YEAR).optional().openapi({ description: 'The calendar year the financial year starts in. Absent = the one today is in.', example: 2026 }),
});
export const BooksYearSchema = z
  .object({
    year: z.number().int(),
    startMonth: z.number().int().min(1).max(12).openapi({ description: 'The month the business’s financial year starts in; 1 until set.' }),
    currentYear: z.number().int().openapi({ description: 'The financial year today is in.' }),
    hasAccountant: z.boolean().openapi({ description: 'An accountant has access now. Without one, done answers 409 NO_ACCOUNTANT: offer the download.' }),
    undatedToCheck: z.number().int().openapi({ description: 'Receipts to check with no date read yet, so in no month (GET /v1/receipts with invoice=none).' }),
    periods: z.array(
      z.object({
        periodKey: z.string().openapi({ example: '2026-B5' }),
        kind: z.enum(['MONTHLY', 'BIMONTHLY']),
        year: z.number().int(),
        firstMonth: z.number().int().min(1).max(12),
        lastMonth: z.number().int().min(1).max(12),
        startDate: z.string().openapi({ example: '2026-09-01' }),
        endDate: z.string().openapi({ example: '2026-10-31' }),
        ended: z.boolean().openapi({ description: 'Its last day has passed: it can be handed over.' }),
        due: z.string().nullable().openapi({ description: 'The VAT filing day; null for a business that does not file by month or by pair.' }),
        state: VatPeriodStateSchema.nullable().openapi({ description: 'null or OPEN: not handed over. CLIENT_DONE: handed over. MORE_NEEDED: the accountant asked for more. CONFIRMED: taken.' }),
        note: z.string().nullable().openapi({ description: 'The accountant’s note on Ask for more.' }),
        doneAt: z.string().datetime().nullable(),
        reviewedAt: z.string().datetime().nullable(),
        closed: z.boolean().openapi({ description: 'The books are closed through its last month. Handing over never closes.' }),
        open: z
          .object({
            toCheck: z.number().int().openapi({ description: 'Receipts to check, by the date read on them.' }),
            needsReceipt: z.number().int().openapi({ description: 'Expenses that need a receipt, by their date.' }),
            booksCheck: z.number().int().openapi({ description: 'Open findings of the latest books check, by their day, without its own list of expenses with no receipt (R4, counted in needsReceipt). 0 before the first check.' }),
            total: z.number().int(),
          })
          .openapi({ description: 'What is left. Never stops a hand-over.' }),
      }),
    ),
  })
  .openapi('BooksYear');

export const CurrentVatPeriodResponseSchema = z.object({ period: VatPeriodViewSchema.nullable() }).openapi('CurrentVatPeriodResponse');

export const VatPeriodKeyParamSchema = ProfileIdParamSchema.extend({ periodKey: z.string().min(1).max(16).openapi({ param: { name: 'periodKey', in: 'path' }, example: '2026-B5' }) });

export const SetVatPeriodKindRequestSchema = z.object({ kind: VatPeriodKindSchema }).openapi('SetVatPeriodKindRequest');
export const SetVatPeriodKindResponseSchema = z.object({ kind: VatPeriodKindSchema }).openapi('SetVatPeriodKindResponse');

export const VAT_PERIOD_NOTE_MAX = 200;
export const ReviewVatPeriodRequestSchema = z
  .object({
    decision: z.enum(['CONFIRMED', 'MORE_NEEDED']),
    /** Only read with MORE_NEEDED. */
    note: z.string().trim().max(VAT_PERIOD_NOTE_MAX).optional(),
    /** MUT-614: the receipts the ask names; absent = the period's expenses without a receipt. Only read with MORE_NEEDED. */
    missingCount: z.number().int().min(0).max(9999).optional(),
  })
  .openapi('ReviewVatPeriodRequest');

/** MUT-614: how many of a client's expenses in a period lack a receipt: the default of Ask for missing receipts. */
export const MissingReceiptsSchema = z.object({ count: z.number().int() }).openapi('MissingReceipts');

/** MUT-1323: the latest ended VAT period whose detailed VAT report (PCN874) may be downloaded, as the period download's months. */
export const VatDetailedPeriodSchema = z
  .object({
    key: z.string().openapi({ example: '2026-B5' }),
    from: z.string().openapi({ description: 'First month, YYYY-MM: pass as `from` with `type=vat-detailed` to GET /v1/period-downloads/ticket.', example: '2026-09' }),
    to: z.string().openapi({ description: 'Last month, YYYY-MM.', example: '2026-10' }),
  })
  .openapi('VatDetailedPeriod', { description: 'Null when not offered: VAT_DETAILED_REPORT off, not an Israeli licensed dealer or company issuing in MTB3A, or no ended period.' });

export const ClientVatPeriodsResponseSchema = z
  .object({
    items: z.array(
      z.object({
        profileId: z.string().uuid(),
        /** What the client files: the accountant's choice, else the business type's default, else NONE. */
        kind: VatPeriodKindSchema,
        /** The stored choice (the accountant's, or since 1.244.0-mut603 the owner's); null follows the business type. */
        chosenKind: VatPeriodKindSchema.nullable(),
        /** MUT-603: who set it (null with no setting). OWNER_UNSURE is the owner's "Not sure" and reads as no choice. Additive since 1.244.0-mut603. */
        setBy: z.enum(['ACCOUNTANT', 'OWNER', 'OWNER_UNSURE']).nullable(),
        /** MUT-603: the owner's records day of the month after a period (1..28); null = 15. Additive since 1.244.0-mut603. */
        recordsDueDay: z.number().int().min(1).max(28).nullable(),
        period: VatPeriodViewSchema.nullable(),
        /** MUT-2527: periods before `period` the client handed over and you have not taken, the oldest first; review each by its own key. Additive since 1.615.0-mut2527. */
        handedOver: z.array(VatPeriodViewSchema).optional(),
        /** MUT-1323: the latest ended period whose detailed VAT report (PCN874) you may download for this client. Additive since 1.420.0-mut1323. */
        vatDetailed: VatDetailedPeriodSchema.nullable().optional(),
      }),
    ),
  })
  .openapi('ClientVatPeriodsResponse');

// ---- MUT-603 (ADR-382, ADR-383): reporting rhythm, period status, soft asks, reminder preferences --------------------

export const ReportingRhythmKindSchema = z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY', 'UNSURE']).openapi('ReportingRhythmKind');
export const VatPeriodSetBySchema = z.enum(['ACCOUNTANT', 'OWNER', 'OWNER_UNSURE']).openapi('VatPeriodSetBy');

export const SetReportingRhythmRequestSchema = z
  .object({
    kind: ReportingRhythmKindSchema,
    /** The day of the month after a period when the records are due (1..28); absent keeps the stored day (15 when none). */
    recordsDueDay: z.number().int().min(1).max(28).optional(),
  })
  .openapi('SetReportingRhythmRequest');

export const ReportingRhythmSchema = z
  .object({
    /** As the owner says it: null when nobody set one; UNSURE for "Not sure". An accountant's NONE reads as null. */
    kind: ReportingRhythmKindSchema.nullable(),
    setBy: VatPeriodSetBySchema.nullable(),
    /** 1..28; the default 15 when none was chosen. */
    recordsDueDay: z.number().int().min(1).max(28),
    /** What the reminders follow: the stored choice, else the business type's default, else NONE. */
    effectiveKind: VatPeriodKindSchema,
    /** False while the accountant's choice stands (the owner's PUT answers 409 SET_BY_ACCOUNTANT). */
    editable: z.boolean(),
  })
  .openapi('ReportingRhythm');

export const PromptStateSchema = z
  .object({
    timesShown: z.number().int(),
    hiddenUntil: z.string().datetime().nullable(),
    lastAnswer: z.enum(['later', 'accept', 'stop', 'keep', 'fewer', 'turn_off', 'ignored', 'undo']).nullable(),
    stoppedAt: z.string().datetime().nullable(),
    /** Show it now: not stopped, a show left, and not hidden. */
    due: z.boolean(),
  })
  .openapi('PromptState');

/** MUT-611: the one feature prompt to offer now (`GET /v1/me/prompts/next`). Counts and switches in, ids out: no copy. */
export const NextPromptQuerySchema = z
  .object({
    surface: z.enum(['portal', 'phone']).openapi({ param: { name: 'surface', in: 'query' }, description: 'Which client is asking: the portal, or the phone app.' }),
    inAppCaptures: z.coerce
      .number()
      .int()
      .min(0)
      .max(1_000_000)
      .optional()
      .openapi({ param: { name: 'inAppCaptures', in: 'query' }, description: 'The phone’s count of expenses captured in the app (for the widgets prompt, not built yet). Accepted and ignored.' }),
    periodReviewedOnPhone: z
      .enum(['true', 'false'])
      .optional()
      .openapi({ param: { name: 'periodReviewedOnPhone', in: 'query' }, description: 'The phone says the person reviewed a period on the phone (the portal prompt). Default false.' }),
  })
  .openapi('NextPromptQuery');
export const NextPromptResponseSchema = z
  .object({
    prompt: z
      .object({
        id: z.enum(FEATURE_PROMPT_IDS).openapi({ description: 'Which tip; the copy deck’s tips.<id>.title and tips.<id>.body (portal: title only). This route returns only scan, bankTexts and portal; the other ids come through GET /v1/me/moments/next (MUT-1209, since 1.341.0-mut1209).' }),
        key: z.string().openapi({ description: 'The prompt key to answer on POST /v1/me/prompts/{key}/answer: feature.<id>. Show me how = accept, Not now = stop.', example: 'feature.scan' }),
        guideId: z.string().nullable().openapi({ description: 'The guide Show me how opens, when one exists; null = show the tip without Show me how.' }),
      })
      .nullable(),
  })
  .openapi('NextPromptResponse');

export const PromptKeyParamSchema = z.object({ key: z.string().min(1).max(60).openapi({ param: { name: 'key', in: 'path' }, example: 'notifications' }) });
export const ProfilePromptKeyParamSchema = ProfileIdParamSchema.extend({ key: z.string().min(1).max(60).openapi({ param: { name: 'key', in: 'path' }, example: 'inviteAccountant' }) });
export const AnswerPromptRequestSchema = z
  .object({
    answer: z.enum(['later', 'accept', 'stop', 'keep', 'fewer', 'turn_off', 'ignored', 'undo']),
    approach: z
      .enum(['start', 'review', 'home'])
      .optional()
      .openapi({ description: 'MUT-1647, receiptAi only (required there): which of the three AI reading asks was answered; it must be the one `GET /v1/me` `receiptAi.ask` says is due (409 ASK_NOT_DUE otherwise). Additive since 1.456.0-mut1647.' }),
  })
  .openapi('AnswerPromptRequest', { description: 'later hides it for the key\'s days; accept and stop end it; keep, fewer and turn_off answer a back-off line. ignored (MUT-1224, any key): closed without touching it; hides it 3 days without using a show, a second ignored ends it. undo (MUT-1432, emptyGuide.<page> only): clears that key\'s stop.' });

const PeriodCountsSchema = z.object({
  expenses: z.number().int(),
  withReceipt: z.number().int(),
  /** Expenses of the period without a receipt, plus receipts read but not checked, plus unsorted captures (ux.md "To file"). */
  toFile: z.number().int(),
});

export const PeriodStatusPeriodSchema = z
  .object({
    key: z.string().openapi({ example: '2026-B5' }),
    kind: z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY']),
    year: z.number().int(),
    firstMonth: z.number().int().min(1).max(12),
    lastMonth: z.number().int().min(1).max(12),
    start: z.string().openapi({ example: '2026-09-01' }),
    end: z.string().openapi({ example: '2026-10-31' }),
    /** The owner's records day after the period, in the profile's zone; null for a yearly period. */
    dueDate: z.string().nullable(),
    /** Null until the daily sweep records the period (the day after it ends); the current period is always null. */
    state: VatPeriodStateSchema.nullable(),
    /** The accountant's note on Ask for more. */
    note: z.string().nullable(),
    /** How many times the accountant asked for more on this period (MUT-614: each ask counts, at most 2). */
    askedCount: z.number().int(),
    /** MUT-614: how many receipts the last ask named; null before any ask. */
    missingCount: z.number().int().nullable(),
    counts: PeriodCountsSchema,
  })
  .openapi('PeriodStatusPeriod');

export const ReminderDefaultsSchema = z
  .object({
    /** The slot a phone starts on before it has learned one (MUT-606). */
    slot: z.enum(['morning', 'afternoon', 'evening']),
    caps: z.object({ perDay: z.number().int().min(0), perWeek: z.number().int().min(0) }),
    /** `dailyCheckin` since 1.249.0-mut1002 (DAILY_CHECKIN_ENABLED): whether the apps offer the check-in. */
    flags: z.object({ reminders: z.boolean(), dailyCheckin: z.boolean() }),
  })
  .openapi('ReminderDefaults');

export const PeriodStatusResponseSchema = z
  .object({
    profileId: z.string().uuid(),
    /** Null on a Personal profile, which has no rhythm and no period block. */
    rhythm: ReportingRhythmSchema.nullable(),
    /** Null on a Personal profile or while the rhythm is NONE / UNSURE with no business-type default. */
    period: z.object({ current: PeriodStatusPeriodSchema.nullable(), previous: PeriodStatusPeriodSchema.nullable() }).nullable(),
    /** Counts only, never an amount. */
    counts: z.object({ unsorted: z.number().int(), receiptsToReview: z.number().int(), overdueClients: z.number().int() }),
    countsAsOf: z.string().datetime(),
    accountant: z.object({ state: z.enum(['none', 'pending', 'active']) }),
    prompts: z.object({ rhythm: PromptStateSchema, inviteAccountant: PromptStateSchema }),
    /** True only for the person's most recently signed-in live phone session: one phone plans the system reminders (cap per person). */
    schedulesReminders: z.boolean(),
    reminderDefaults: ReminderDefaultsSchema,
    cheques: z
      .object({
        toDeposit: z.array(z.object({ on: IsoDateSchema, count: z.number().int().positive() })).openapi({ description: 'Received cheques still in hand, by the day they can be deposited (one already due counts today), the next 60 days. Counts only. The phone plans one "Deposit the cheque" reminder per day under the caps (kind `cheques`).' }),
      })
      .nullable()
      .optional()
      .openapi({ description: 'MUT-1443 AC 7: while CHEQUES is on; null otherwise. Since 1.353.0-mut1443.' }),
    /** MUT-1323: the latest ended period whose detailed VAT report (PCN874) may be downloaded. Additive since 1.420.0-mut1323. */
    vatDetailed: VatDetailedPeriodSchema.nullable().optional(),
  })
  .openapi('PeriodStatusResponse');

export const ReminderPrefsSchema = z
  .object({
    kinds: z.object({ period: z.boolean(), receipts: z.boolean(), bankTexts: z.boolean(), quietDays: z.boolean(), owed: z.boolean(), streak: z.boolean().openapi({ description: 'MUT-1193: the logging-streak reminder (personal books only, on the phone). Off by default (opt-in, MUT-608). Additive since 1.297.0-mut1193.' }), cheques: z.boolean().openapi({ description: 'MUT-1443: "Deposit the cheque" on a received cheque\'s date (period-status `cheques.toDeposit`). On by default. Additive since 1.353.0-mut1443.' }) }),
    bestTime: z.enum(['learn', 'morning', 'afternoon', 'evening']),
    daysOff: z.array(z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])),
    tips: z.boolean().openapi({ description: 'MUT-611: the Tips switch. On by default; off, no feature prompt is offered (GET /v1/me/prompts/next answers null). Since MUT-1224 it mirrors `tipsLevel !== off`.' }),
    tipsLevel: z.enum(['more', 'normal', 'fewer', 'off']).openapi({
      description:
        'MUT-1224 (ADR-442): how many tips and offers you get, on every surface: more (2 a week), normal (1 a week), fewer (1 every 14 days) or off (none). A row from before reads tips:false as off and anything else as normal. Additive since 1.300.0-mut1224.',
    }),
  })
  .openapi('ReminderPrefs');

export const UpdateReminderPrefsRequestSchema = z
  .object({
    kinds: z.object({ period: z.boolean(), receipts: z.boolean(), bankTexts: z.boolean(), quietDays: z.boolean(), owed: z.boolean(), streak: z.boolean(), cheques: z.boolean() }).partial().strict().optional(),
    bestTime: z.enum(['learn', 'morning', 'afternoon', 'evening']).optional(),
    daysOff: z.array(z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'])).max(7).optional(),
    tips: z.boolean().optional().openapi({ description: 'Old apps: true keeps the Tips level unless it is off (then normal); false is off. tipsLevel wins when both are sent.' }),
    tipsLevel: z.enum(['more', 'normal', 'fewer', 'off']).optional().openapi({ description: 'MUT-1224. Additive since 1.300.0-mut1224.' }),
  })
  .strict()
  .openapi('UpdateReminderPrefsRequest', { description: 'Only the fields named change; a kind not named keeps its switch.' });

// ---- MUT-1002 (ADR-385): the daily check-in ---------------------------------------------------------------------------

const CheckinTimeSchema = z.enum(['17:00', '17:30', '18:00', '18:30', '19:00', '19:30', '20:00', '20:30']);
const WeekdaySchema = z.enum(['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']);

export const DailyCheckinPrefsSchema = z
  .object({
    push: z.boolean(),
    email: z.boolean(),
    time: CheckinTimeSchema,
    days: z.array(WeekdaySchema),
    timezone: z.string(),
    /** MUT-1004 (since 1.255.0): DAILY_CHECKIN_ENABLED: the apps offer the check-in only when true. */
    enabled: z.boolean().optional(),
    /** MUT-1004 (since 1.255.0): how many live phones the person has, for the portal's read-only phone row. */
    phones: z.number().int().optional(),
    /** MUT-1004 (since 1.255.0): show the portal's one-time offer now: offered, both channels off, the soft ask due, 3 days with an expense. */
    offerDue: z.boolean().optional(),
  })
  .openapi('DailyCheckinPrefs');

export const UpdateDailyCheckinRequestSchema = z
  .object({
    push: z.boolean().optional(),
    email: z.boolean().optional(),
    time: CheckinTimeSchema.optional(),
    days: z.array(WeekdaySchema).max(7).optional(),
    timezone: z.string().min(1).refine(isValidTimezone, { message: 'must be an IANA timezone, e.g. Asia/Jerusalem' }).optional(),
  })
  .strict()
  .openapi('UpdateDailyCheckinRequest');

export const DailyCheckinSweepSummarySchema = z
  .object({ looked: z.number().int(), due: z.number().int(), sent: z.number().int(), skipped: z.number().int(), failed: z.number().int(), incomplete: z.boolean() })
  .openapi('DailyCheckinSweepSummary');

/** MUT-1374: what the support desk's sweep did: nudges sent at each stage and threads purged. */
export const SupportSweepSummarySchema = z
  .object({ nudgedDueSoon: z.number().int(), nudgedLate: z.number().int(), purged: z.number().int(), callReminders: z.number().int().openapi({ description: 'MUT-1245: booked calls reminded (30 minutes ahead) this run. Additive since 1.366.0-mut1245.' }) })
  .openapi('SupportSweepSummary');

export const VatPeriodSweepSummarySchema = z
  .object({ looked: z.number().int(), announced: z.number().int(), followUps: z.number().int(), digests: z.number().int(), failed: z.number().int(), incomplete: z.boolean() })
  .openapi('VatPeriodSweepSummary');


// ---- MUT-308 (ADR-360): vendor bills, bill payments, payables -------------------------------------------------

const billText = (max: number) => z.string().max(max);
const BILL_BUSINESS_ONLY = 'Business profiles only (every firm and Business profile since 1.330.0-mut1448): 409 CONFLICT, details.reason NOT_A_BUSINESS, on a Personal profile. Session only.';

export const BillStatusSchema = z.enum(['OPEN', 'SETTLED']).openapi('BillStatus');
export const BillPaymentStateSchema = z.enum(['UNPAID', 'PARTIAL', 'SETTLED']).openapi('BillPaymentState');

export const BillSchema = z
  .object({
    id: uuid,
    vendorId: uuid,
    vendor: z.string().openapi({ description: 'The vendor as typed' }),
    currency: CurrencySchema,
    amount: AmountSchema.openapi({ description: 'The bill\'s total (gross), in its own currency; never converted' }),
    vat: ExpenseVatSchema.nullable().openapi({ description: 'Net, VAT and gross (= amount); null = no VAT recorded' }),
    issueDate: IsoDateSchema,
    dueDate: IsoDateSchema,
    status: BillStatusSchema,
    paymentState: BillPaymentStateSchema,
    paid: AmountSchema.openapi({ description: 'What POSTED bill payments paid on it' }),
    credited: AmountSchema.openapi({ description: 'MUT-1800: what live supplier credits took off it (0 when none). Since 1.401.0-mut1800.' }),
    outstanding: AmountSchema.openapi({ description: 'amount − paid − credited (MUT-1800); SETTLED at zero' }),
    overdue: z.boolean().openapi({ description: 'Outstanding and due before the profile\'s today' }),
    daysOverdue: z.number().int().nonnegative(),
    title: z.string().nullable(),
    reference: z.string().nullable().openapi({ description: 'The vendor\'s own invoice number' }),
    allocationNumber: z.string().regex(/^\d{9}$/).nullable().openapi({ description: 'MUT-1468: the supplier invoice\'s allocation number (מספר הקצאה), brought by an expense made into this bill; every payment\'s expense carries it. Null = none. Since 1.331.0-mut1468.' }),
    notes: z.string().nullable(),
    categoryId: uuid.nullable(),
    receiptIds: z.array(uuid),
    createdByUserId: uuid.nullable(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    backing: BillBackingSchema.optional(),
  })
  .openapi('Bill');

export const BillPageSchema = z.object({ items: z.array(BillSchema), nextCursor: z.string().nullable(), count: countOnlyField }).openapi('BillPage');

export const BillPaymentOnBillSchema = z
  .object({
    billPaymentId: uuid,
    number: z.string(),
    paidOn: IsoDateSchema,
    method: PaymentMethodSchema,
    status: PaymentStatusSchema,
    amount: AmountSchema.openapi({ description: 'What this payment paid on this bill' }),
    vat: AmountSchema.nullable().openapi({ description: 'Its share of the bill\'s VAT; null when the bill has none recorded' }),
    postedExpenseId: uuid.nullable(),
  })
  .openapi('BillPaymentOnBill');

// ---- MUT-1800 (epic MUT-1402, ADR-529): supplier credits ---------------------------------------------------------------

export const SupplierCreditStatusSchema = z.enum(['OPEN', 'APPLIED']).openapi('SupplierCreditStatus');
export const SupplierCreditRefusalSchema = z.enum(['AMOUNT_OVER_LEFT', 'CURRENCY_MISMATCH', 'ALREADY_APPLIED', 'TARGET_NOT_LIVE', 'VENDOR_MISMATCH']).openapi('SupplierCreditRefusal');

/** One live credit on a bill or an expense, as its detail lists it. */
export const SupplierCreditLineSchema = z
  .object({
    id: uuid.openapi({ description: 'The application' }),
    creditId: uuid,
    reference: z.string().nullable().openapi({ description: 'The credit note\'s own number' }),
    issueDate: IsoDateSchema.openapi({ description: 'The credit note\'s date' }),
    amount: AmountSchema.openapi({ description: 'What this credit took off it, in its currency' }),
    receiptId: uuid.nullable().openapi({ description: 'The credit note\'s document' }),
  })
  .openapi('SupplierCreditLine');

export const CreditLeftSchema = z.object({ currency: CurrencySchema, amount: AmountSchema }).openapi('CreditLeft');

export const SupplierCreditApplicationSchema = z
  .object({
    id: uuid,
    target: z.object({ kind: z.enum(['bill', 'expense']), id: uuid }),
    amount: AmountSchema,
    appliedOn: IsoDateSchema.openapi({ description: 'The credit note\'s date: the day an expense\'s spend is lowered (MUT-1810)' }),
    createdAt: z.string().datetime(),
    reversedAt: z.string().datetime().nullable().openapi({ description: 'Undone; the row stays (null = live)' }),
  })
  .openapi('SupplierCreditApplication');

export const SupplierCreditSchema = z
  .object({
    id: uuid,
    vendorId: uuid,
    vendor: z.string(),
    currency: CurrencySchema,
    amount: AmountSchema.openapi({ description: 'Positive; the kind carries the sign (ADR-004)' }),
    applied: AmountSchema,
    left: AmountSchema,
    issueDate: IsoDateSchema,
    reference: z.string().nullable(),
    referencedNumber: z.string().nullable().openapi({ description: 'The invoice number the credit note names; used only to suggest a match' }),
    status: SupplierCreditStatusSchema,
    receiptId: uuid.nullable(),
    applications: z.array(SupplierCreditApplicationSchema).openapi({ description: 'Oldest first, live and undone' }),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('SupplierCredit');

export const SupplierCreditPageSchema = z.object({ items: z.array(SupplierCreditSchema), nextCursor: z.string().nullable() }).openapi('SupplierCreditPage');

export const SupplierCreditSuggestionSchema = z
  .object({
    target: z.object({ kind: z.enum(['bill', 'expense']), id: uuid }),
    matchedBy: z.enum(['filed', 'reference', 'vendor_amount']).openapi({ description: 'filed: the expense the credit note is already on; reference: its number is the one the credit note names; vendor_amount: same vendor, left ≥ the credit, within 180 days before it' }),
    left: AmountSchema.openapi({ description: 'What the bill or expense can still take' }),
    vendor: z.string().nullable(),
    reference: z.string().nullable().openapi({ description: 'The bill\'s number; null for an expense' }),
    date: IsoDateSchema.openapi({ description: 'The bill\'s issue date or the expense\'s date' }),
    amount: AmountSchema.openapi({ description: 'The bill\'s or the expense\'s total' }),
    title: z.string().nullable(),
  })
  .openapi('SupplierCreditSuggestion');

export const SupplierCreditSuggestionsSchema = z
  .object({
    read: z.object({
      vendor: z.string().nullable(),
      vendorId: uuid.nullable(),
      currency: CurrencySchema.nullable(),
      amount: AmountSchema.nullable(),
      issueDate: IsoDateSchema.nullable(),
      reference: z.string().nullable(),
      referencedNumber: z.string().nullable(),
    }).openapi({ description: 'What the suggestions were made for: the credit\'s own fields, or the credit note\'s reading overlaid with what the query sent' }),
    creditId: uuid.nullable().openapi({ description: 'The credit this receipt already made, if any. Then `read` is that credit\'s own facts with `amount` what is left of it (MUT-1826), and the next application goes to POST /v1/supplier-credits/{creditId}/applications.' }),
    creditVersion: z.number().int().positive().nullable().openapi({ description: 'MUT-1826: that credit\'s version, the If-Match of its next application; null without a credit. Since 1.407.0-mut1826.' }),
    suggestions: z.array(SupplierCreditSuggestionSchema).openapi({ description: 'Best first, at most 5; never applied without the person' }),
  })
  .openapi('SupplierCreditSuggestions');

export const SupplierCreditSuggestQuerySchema = z.object({
  receiptId: uuid.optional().openapi({ description: 'A CREDIT_NOTE receipt (To review, or filed on an expense)' }),
  creditId: uuid.optional().openapi({ description: 'Or a credit already made (kept open on the supplier)' }),
  vendor: z.string().max(200).optional().openapi({ description: 'Overrides what was read' }),
  currency: CurrencySchema.optional(),
  amount: AmountSchema.optional(),
  issueDate: IsoDateSchema.optional(),
  referencedNumber: z.string().max(40).optional(),
});

const SupplierCreditTargetBodySchema = {
  billId: uuid.optional().openapi({ description: 'The bill to set it against; send billId or expenseId, one of the two' }),
  expenseId: uuid.optional(),
  amount: AmountSchema.openapi({ description: 'Greater than zero; at most what the credit and the target have left' }),
};

export const CreateSupplierCreditRequestSchema = z
  .object({
    receiptId: uuid.openapi({ description: 'The CREDIT_NOTE receipt it is made from (READY). A To-review one is filed by the credit and leaves To review' }),
    vendor: billText(200).openapi({ description: 'The supplier as typed; saved as a vendor of the profile. Blank: 422 VENDOR_REQUIRED' }),
    vendorDetails: VendorDetailsSchema.optional(),
    currency: CurrencySchema,
    amount: AmountSchema.openapi({ description: 'The credit\'s total, positive (a printed −1,170.00 is sent as 1170.00)' }),
    issueDate: IsoDateSchema,
    reference: billText(120).nullable().optional(),
    referencedNumber: billText(40).nullable().optional(),
    vat: z.object({ net: AmountSchema, vat: AmountSchema }).nullable().optional().openapi({ description: 'As read; kept for MUT-1811, not reported' }),
    apply: z.object(SupplierCreditTargetBodySchema).nullable().optional().openapi({ description: 'A first application in the same write; absent or null keeps it open on the supplier' }),
  })
  .openapi('CreateSupplierCreditRequest');

export const ApplySupplierCreditRequestSchema = z.object(SupplierCreditTargetBodySchema).openapi('ApplySupplierCreditRequest');

export const ListSupplierCreditsQuerySchema = z.object({
  vendorId: uuid.optional(),
  status: SupplierCreditStatusSchema.optional(),
  currency: CurrencySchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().max(200).optional(),
});

export const SupplierCreditIdParamSchema = z.object({ creditId: uuid });
export const SupplierCreditApplicationParamSchema = z.object({ creditId: uuid, applicationId: uuid });

export const BillDetailSchema = BillSchema.extend({
  linked: linkedField,
  payments: z.array(BillPaymentOnBillSchema).openapi({ description: 'Newest paid first, POSTED and REVERSED' }),
  receipts: z.array(ExpenseReceiptSchema),
  credits: z.array(SupplierCreditLineSchema).optional().openapi({ description: 'MUT-1800: the live supplier credits on it, oldest first; absent while SUPPLIER_CREDITS is off. Since 1.401.0-mut1800.' }),
  creditLeft: z.array(CreditLeftSchema).optional().openapi({ description: 'MUT-1800: what is left on the vendor\'s open credits, per currency; absent while SUPPLIER_CREDITS is off. Since 1.401.0-mut1800.' }),
}).openapi('BillDetail');

const billBody = {
  vendor: billText(200).openapi({ description: 'The vendor as typed; saved as a vendor of the profile (MUT-254). Blank: 422 VENDOR_REQUIRED' }),
  vendorDetails: VendorDetailsSchema.optional(),
  currency: CurrencySchema,
  amount: AmountSchema.openapi({ description: 'The total (gross), greater than zero, in the currency\'s digits' }),
  vat: ExpenseVatInputSchema.nullable().optional().openapi({ description: 'The VAT inside the amount (split by the server, as an expense\'s). Absent or null records none' }),
  issueDate: IsoDateSchema.openapi({ description: 'Not more than ten years before or after the profile\'s today (422 DATE_INVALID)' }),
  dueDate: IsoDateSchema.openapi({ description: 'On or after issueDate (422 DUE_BEFORE_ISSUE)' }),
  title: billText(200).nullable().optional(),
  reference: billText(120).nullable().optional(),
  categoryId: uuid.nullable().optional(),
  notes: billText(2000).nullable().optional(),
};

export const CreateBillRequestSchema = z
  .object({
    ...billBody,
    receiptId: uuid.optional().openapi({ description: 'D8: a READY To-review receipt of this profile, filed to the bill in the same write. 404 unknown; 409 RECEIPT_ALREADY_FILED; 409 RECEIPT_NOT_READY' }),
  })
  .strict()
  .openapi('CreateBillRequest');

/** MUT-1468 (epic MUT-1402): "Not paid yet" on an expense already logged. */
export const MakeBillFromExpenseRequestSchema = z
  .object({
    dueDate: IsoDateSchema.openapi({ description: "On or after the expense's date (422 DUE_BEFORE_ISSUE). Clients default it to the date plus the profile's billTermDays." }),
    reference: billText(120).nullable().optional().openapi({ description: "The vendor's own invoice number" }),
  })
  .strict()
  .openapi('MakeBillFromExpenseRequest');

export const UpdateBillRequestSchema = z
  .object({
    vendor: billBody.vendor.optional(),
    vendorDetails: billBody.vendorDetails,
    currency: CurrencySchema.optional(),
    amount: AmountSchema.optional().openapi({ description: 'Read in the merged currency\'s digits; a currency changes only with its amount (422 AMOUNT_REQUIRED)' }),
    vat: billBody.vat,
    issueDate: IsoDateSchema.optional(),
    dueDate: IsoDateSchema.optional(),
    title: billBody.title,
    reference: billBody.reference,
    categoryId: billBody.categoryId,
    notes: billBody.notes,
  })
  .strict()
  .openapi('UpdateBillRequest');

export const ListBillsQuerySchema = z.object({
  ...pageQuery,
  status: BillStatusSchema.optional(),
  vendorId: uuid.optional(),
  currency: CurrencySchema.optional(),
  dueOnOrBefore: IsoDateSchema.optional().openapi({ param: { description: 'Bills due on or before this day (the phone\'s "due this week")' } }),
  from: IsoDateSchema.optional().openapi({ param: { description: 'MUT-1486: bills due on or after this day (the Date filter, inclusive).' } }),
  to: IsoDateSchema.optional().openapi({ param: { description: 'MUT-1486: bills due on or before this day (inclusive; the same as dueOnOrBefore, which wins when both are sent is not defined: send one).' } }),
  overdue: z.enum(['true']).optional().openapi({ param: { description: 'Only OPEN bills due before the profile\'s today' } }),
  q: z.string().trim().min(1).max(100).optional().openapi({ description: 'MUT-2014: search. Matches the title, the supplier\'s reference, notes, the vendor as typed, the supplier\'s name and aliases (case-insensitive, any script, diacritics ignored for suppliers), or an amount equal to the gross (typed with or without separators, Western or Arabic-Indic digits). `%` and `_` are literal. Combines with every other filter. Since 1.475.0-mut2014.' }),
  categoryId: uuid.optional().openapi({ description: 'MUT-2014: only bills in this expense category.' }),
  ...amountRangeQuery,
  count: countOnlyQuery,
});

export const BillIdParamSchema = z.object({ billId: uuid });

export const BillAllocationSchema = z
  .object({
    id: uuid,
    billId: uuid,
    amount: AmountSchema,
    vat: AmountSchema.nullable().openapi({ description: 'D9: this share of the bill\'s VAT, rounded on the running total so a settled bill\'s live shares add up to its VAT exactly; null when the bill has none' }),
    postedExpenseId: uuid.nullable().openapi({ description: 'The expense this share posted (read-only, soft-deleted by a reversal)' }),
  })
  .openapi('BillAllocation');

export const BillPaymentSchema = z
  .object({
    id: uuid,
    number: z.string().openapi({ description: 'BILLPAY-YYYY-NNNN, gap-free per profile and year of paidOn' }),
    vendorId: uuid.openapi({ description: 'The one vendor every bill it pays shares' }),
    currency: CurrencySchema,
    amount: AmountSchema,
    paidOn: IsoDateSchema,
    method: PaymentMethodSchema,
    paymentAccountId: uuid.nullable().openapi({ description: 'MUT-1472: the card or bank account it was paid from; its expenses carry it. Since 1.337.0-mut1472.' }),
    paymentAccount: PaymentAccountSummarySchema.nullable().optional().openapi({ description: 'MUT-1472: that account (archived ones too); absent where resolved elsewhere. Since 1.337.0-mut1472.' }),
    reference: z.string().nullable(),
    notes: z.string().nullable(),
    status: PaymentStatusSchema,
    reversedAt: z.string().datetime().nullable(),
    reversalReason: z.string().nullable(),
    allocations: z.array(BillAllocationSchema),
    createdByUserId: uuid.nullable(),
    version: z.number().int(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    cheque: chequeOutput,
  })
  .openapi('BillPayment');

/** MUT-1448 (ADR-480): what POST /v1/bill-payments answers: the payment, and the posted expenses that still need their receipt. */
export const RecordedBillPaymentSchema = BillPaymentSchema.extend({
  receiptAsk: z
    .object({
      expenseIds: z.array(uuid).openapi({ description: 'The expenses this payment posted that have no receipt attached and are not marked No receipt. Empty when none.' }),
    })
    .openapi({
      description:
        'MUT-1448: paying a bill asks for its receipt (קבלה). The client offers Add the receipt (scan, upload, later) for these expenses: attach with the receipts path (target {kind:"expense"}); later leaves them on Needs receipt. The bill\'s own document never counts. Since 1.330.0-mut1448. With `cheques`, one ask for the expenses of every payment written.',
    }),
  payments: z
    .array(BillPaymentSchema)
    .optional()
    .openapi({ description: 'MUT-1623 G2: with `cheques`, every bill payment written, one per cheque in the order sent (each with its cheque); the top-level fields are the first. Absent otherwise. Since 1.397.0-mut1623.' }),
}).openapi('RecordedBillPayment');

export const BillPaymentPageSchema = z.object({ items: z.array(BillPaymentSchema), nextCursor: z.string().nullable() }).openapi('BillPaymentPage');

export const CreateBillPaymentRequestSchema = z
  .object({
    currency: CurrencySchema,
    amount: AmountSchema.openapi({ description: 'Greater than zero; fully allocated (422 PAYMENT_NOT_FULLY_ALLOCATED)' }),
    paidOn: IsoDateSchema.openapi({ description: PAST_MONEY_DATE }),
    method: PaymentMethodSchema,
    reference: billText(120).nullable().optional(),
    notes: billText(2000).nullable().optional(),
    allocations: z
      .array(z.object({ billId: uuid, amount: AmountSchema }).strict())
      .min(1)
      .max(200)
      .optional()
      .openapi({ description: 'Where the money goes; must add up to amount. Send this or vendorId (422 ALLOCATIONS_OR_VENDOR)' }),
    vendorId: uuid.optional().openapi({ description: 'Pay this vendor\'s open bills in the currency, oldest due first' }),
    paymentAccountId: paymentAccountIdInput.openapi({ description: "MUT-1472: the card (CARD) or bank account (BANK) it was paid from. Absent takes the kind's default; null names none; CASH takes none; a CHEQUE takes no default but may name the BANK account it is drawn on (since 1.410.0-mut1827). 422 ACCOUNT_KIND_MISMATCH, ACCOUNT_ARCHIVED, PAYMENT_ACCOUNT_NOT_FOUND. Since 1.337.0-mut1472." }),
    cheque: chequeInput,
    cheques: z
      .array(ChequeInputSchema.extend({ amount: AmountSchema.openapi({ description: 'What this cheque pays; greater than zero.' }) }))
      .min(1)
      .max(12)
      .optional()
      .openapi({
        description: `MUT-1623 G2: several cheques for these bills (method CHEQUE; not with \`cheque\`, 422 CHEQUE_OR_CHEQUES). One bill payment per cheque, all in one transaction under the one Idempotency-Key; the allocation is planned for \`amount\` and cut in the order sent. Their amounts add up to \`amount\` (422 CHEQUES_SUM_MISMATCH). Errors on one cheque name it (cheques[i].…). Since 1.397.0-mut1623; ${CHEQUES_SINCE}`,
      }),
  })
  .strict()
  .openapi('CreateBillPaymentRequest');

export const ListBillPaymentsQuerySchema = z.object({
  ...pageQuery,
  billId: uuid.optional(),
  vendorId: uuid.optional(),
  status: PaymentStatusSchema.optional(),
});

export const BillPaymentIdParamSchema = z.object({ billPaymentId: uuid });

export const ReverseBillPaymentRequestSchema = z.object({ reason: z.string().trim().min(1).max(500) }).strict().openapi('ReverseBillPaymentRequest');

export const PayablesQuerySchema = z.object({
  asOf: IsoDateSchema.optional().openapi({ param: { description: 'The day the aging is counted from; the profile\'s today when absent' } }),
  vendorId: uuid.optional().openapi({ param: { description: 'MUT-2539: only what is owed to this supplier. Since 1.594.0-mut2539.' } }),
  categoryId: uuid.optional().openapi({ param: { description: 'MUT-2539: only bills in this category. Since 1.594.0-mut2539.' } }),
});

export const PayablesSummarySchema = z
  .object({
    asOf: IsoDateSchema,
    currencies: z.array(
      z.object({
        currency: CurrencySchema,
        outstanding: AmountSchema,
        overdue: AmountSchema,
        openBills: z.number().int(),
        overdueBills: z.number().int(),
        aging: z.object({ notDue: AmountSchema, days1To30: AmountSchema, days31To60: AmountSchema, days60Plus: AmountSchema }),
      }),
    ).openapi({ description: 'One block per currency with open bills, by code; never summed across currencies' }),
  })
  .openapi('PayablesSummary');

export const BILLS_DESCRIPTION = BILL_BUSINESS_ONLY;

// ---- MUT-580 (epic MUT-579, ADR-374): partner links and referrals ----------------------------------------------------

export const ReferralSourceSchema = z.enum(['PARTNER_LINK', 'PROVISIONED', 'PILOT', 'OPERATOR']).openapi('ReferralSource');
export const ReferralStatusSchema = z.enum(['SIGNED_UP', 'PAYING', 'EXPIRED', 'VOID']).openapi('ReferralStatus');

/** A partner's share link: the code and the portal address that carries it. */
export const PartnerLinkSchema = z
  .object({
    code: z.string().openapi({ example: '7K3QW9XH2M' }),
    url: z.string().url().openapi({ example: 'https://app.example.test/join/7K3QW9XH2M' }),
    /** MUT-583: the link's QR code as SVG, on GET /v1/partner only (the operator's views omit it). Since 1.239.0. */
    qrSvg: z.string().optional(),
  })
  .openapi('PartnerLink');

export const ReferralCountsSchema = z
  .object({ signedUp: z.number().int(), paying: z.number().int(), expired: z.number().int(), void: z.number().int() })
  .openapi('ReferralCounts');

/** MUT-583: the Partner tab's five chips, over every non-VOID referral (any source, expired included). No amounts. */
export const PartnerCountsSchema = z
  .object({
    signedUp: z.number().int().nonnegative().openapi({ description: 'Every non-VOID referral: the "Signed up" chip, which acts as All' }),
    inTrial: z.number().int().nonnegative(),
    payingNow: z.number().int().nonnegative(),
    everPaid: z.number().int().nonnegative(),
    stopped: z.number().int().nonnegative().openapi({ description: 'Paid once, with no subscription active or trialing now' }),
  })
  .openapi('PartnerCounts');

/** MUT-583: a referred client the partner may name: one who shares a book with him through an ACTIVE grant. */
export const PartnerNamedClientSchema = z
  .object({
    profileId: z.string().uuid().openapi({ description: 'The shared profile: the row opens /client-books/{profileId}' }),
    name: z.string().openapi({ description: 'The shared profile’s own name; never an email' }),
    status: z.enum(['paying', 'inTrial', 'signedUp', 'stopped']),
    everPaid: z.boolean().openapi({ description: 'For the "Ever paid" chip' }),
    joinedAt: z.string().datetime().openapi({ description: 'When the referral began' }),
  })
  .openapi('PartnerNamedClient');

/**
 * GET /v1/partner: the partner's own terms state; once the current partner terms are accepted (MUT-585), his link, the
 * counts, the named clients and how many others. No amounts. Since 1.239.0 (MUT-583): `counts` is PartnerCounts (was
 * the by-status ReferralCounts), and `counts`/`named`/`othersCount` are absent before acceptance, like `link`.
 */
export const PartnerViewSchema = z
  .object({
    /** MUT-585: whether the person accepted the current partner terms. Everything below waits for it. */
    termsAccepted: z.boolean(),
    termsVersion: z.string().openapi({ example: '2026-12-02' }),
    acceptedTermsVersion: z.string().nullable().openapi({ description: 'MUT-583: the latest version he accepted; null when never. An older one than `termsVersion` is the "Updated terms" state.' }),
    termsFinal: z.boolean().openapi({ description: 'MUT-1065: whether `termsVersion` is in force. While false the terms are a draft and POST /v1/partner/terms answers 409 TERMS_NOT_FINAL.' }),
    /** Absent until the current partner terms are accepted (a new version hides it again). */
    link: PartnerLinkSchema.optional(),
    counts: PartnerCountsSchema.optional(),
    /** Paying, In trial, Signed up, Stopped; then newest first. Only referees sharing a book with this partner (ACTIVE grant). */
    named: z.array(PartnerNamedClientSchema).optional(),
    /** Counted referrals not in `named`. */
    othersCount: z.number().int().nonnegative().optional(),
  })
  .openapi('PartnerView');

/** POST /v1/partner/terms: accept the current partner terms. `termsVersion` is the version shown; a stale one is refused. */
export const PartnerTermsAcceptRequestSchema = z
  .object({
    termsVersion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).openapi({ example: '2026-12-02' }),
    locale: z.enum(['ar', 'en', 'he']).default('ar'),
    clientRelease: ClientReleaseSchema.optional(),
  })
  .strict()
  .openapi('PartnerTermsAcceptRequest');

/** MUT-1065: whether a partner terms version is in force. */
export const PartnerTermsStateSchema = z.enum(['DRAFT', 'FINAL']).openapi('PartnerTermsState');

/** GET /v1/partner-terms (public): the current partner terms' version and status, which /partner-terms renders. */
export const PartnerTermsStatusSchema = z
  .object({
    version: z.string().openapi({ example: '2026-12-02' }),
    state: PartnerTermsStateSchema,
    finalAt: z.string().datetime().nullable().openapi({ description: 'When the operator made the version final; null while DRAFT.' }),
  })
  .openapi('PartnerTermsStatus');

/** GET /v1/operator/partner-terms: the status, the fingerprints, how many accepted, and every change. */
export const OperatorPartnerTermsSchema = PartnerTermsStatusSchema.extend({
  sha256: z.record(z.string(), z.string()).openapi({ description: 'The sha256 of each locale’s text (ar, en, he).' }),
  acceptances: z.number().int().nonnegative().openapi({ description: 'Partners who accepted this version. Above 0, it cannot go back to draft.' }),
  history: z.array(
    z.object({
      state: PartnerTermsStateSchema,
      sha256: z.record(z.string(), z.string()),
      createdBy: z.string(),
      createdAt: z.string().datetime(),
    }),
  ),
}).openapi('OperatorPartnerTerms');

export const OperatorPartnerTermsStatusRequestSchema = z.object({ state: PartnerTermsStateSchema }).strict().openapi('OperatorPartnerTermsStatusRequest');

/** GET /v1/join/{code}: whether the code opens a partner's link now. Never names the partner. */
export const JoinCodeCheckSchema = z.object({ valid: z.boolean() }).openapi('JoinCodeCheck');

export const OperatorReferralSchema = z
  .object({
    partnerUserId: z.string().uuid().nullable(),
    partnerEmail: z.string().nullable(),
    source: ReferralSourceSchema,
    status: ReferralStatusSchema,
    voidReason: z.enum(['SELF', 'COLLEAGUE', 'OPERATOR']).nullable(),
    createdAt: z.string().datetime(),
    expiresAt: z.string().datetime(),
    paidAt: z.string().datetime().nullable(),
  })
  .openapi('OperatorReferral');

/** The operator's view of one account in the partner program: who referred them, and (for a partner) his link and counts. */
export const OperatorAccountPartnerSchema = z
  .object({
    referral: OperatorReferralSchema.nullable(),
    partner: z.object({
      active: z.boolean(),
      link: PartnerLinkSchema.nullable(),
      counts: ReferralCountsSchema,
      /** MUT-585: the latest partner terms the partner accepted, with the date; null when none. */
      terms: z.object({ version: z.string(), acceptedAt: z.string().datetime(), current: z.boolean() }).nullable(),
    }),
  })
  .openapi('OperatorAccountPartner');

const OverrideReasonSchema = z.string().trim().min(3).max(500);

export const OperatorAssignReferralRequestSchema = z
  .object({ partnerUserId: z.string().uuid(), reason: OverrideReasonSchema })
  .strict()
  .openapi('OperatorAssignReferralRequest');

export const OperatorRemoveReferralRequestSchema = z.object({ reason: OverrideReasonSchema }).strict().openapi('OperatorRemoveReferralRequest');

export const ReferralSweepSummarySchema = z.object({ expired: z.number().int(), batches: z.number().int() }).openapi('ReferralSweepSummary');

// ---- MUT-581 (ADR-375): the partner funnel report -------------------------------------------------------------------

const CurrencyAmountSchema = z.object({ currency: z.string(), amount: z.number().int() }).openapi('CurrencyAmount');

const FunnelFields = {
  signedUp: z.number().int(),
  starter: z.number().int(),
  inTrial: z.number().int(),
  payingNow: z.number().int(),
  everPaid: z.number().int(),
  paidTwice: z.number().int(),
  retained30: z.number().int(),
  retained60: z.number().int(),
  retained90: z.number().int(),
  churned: z.number().int(),
  refunded: z.number().int(),
  /** Net of tax and of refunds, per currency, minor units; never summed across currencies. */
  revenue: z.array(CurrencyAmountSchema),
  conversionPct: z.number().nullable(),
  /** Paid twice and retained 60 days. */
  earned: z.number().int(),
};

export const ReferralFlagCountsSchema = z
  .object({ sameCard: z.number().int(), memberOverlap: z.number().int(), burst: z.number().int(), partnerPays: z.number().int() })
  .openapi('ReferralFlagCounts');

export const PartnerFunnelRowSchema = z
  .object({
    partnerUserId: z.string().uuid().nullable(),
    /** Null once the partner's account is deleted (his counts stay). */
    partnerEmail: z.string().nullable(),
    ...FunnelFields,
    void: z.number().int(),
    expired: z.number().int(),
    bySource: z.object({ PARTNER_LINK: z.number().int(), PROVISIONED: z.number().int(), PILOT: z.number().int(), OPERATOR: z.number().int() }),
    flags: ReferralFlagCountsSchema,
  })
  .openapi('PartnerFunnelRow');

export const PartnerReportSchema = z
  .object({
    from: z.string(),
    to: z.string(),
    partners: z.array(PartnerFunnelRowSchema),
    totals: z.object({ ...FunnelFields, void: z.number().int(), expired: z.number().int() }),
    /** Accounts created in the range with no referral at all. */
    organic: z.object(FunnelFields),
  })
  .openapi('PartnerReport');

export const PartnerReferralRowSchema = z
  .object({
    /** An HMAC of the person's id: the same person keeps it across reports; never a name or an address. */
    clientId: z.string(),
    source: ReferralSourceSchema,
    status: ReferralStatusSchema,
    voidReason: z.enum(['SELF', 'COLLEAGUE', 'OPERATOR']).nullable(),
    signedUpAt: z.string().datetime(),
    firstPaidAt: z.string().datetime().nullable(),
    secondPaidAt: z.string().datetime().nullable(),
    /** null: that day has not come yet. */
    retained30: z.boolean().nullable(),
    retained60: z.boolean().nullable(),
    retained90: z.boolean().nullable(),
    churnedAt: z.string().datetime().nullable(),
    refunded: z.boolean(),
    revenue: z.array(CurrencyAmountSchema),
    flags: z.object({ sameCard: z.boolean(), memberOverlap: z.boolean(), burst: z.boolean(), partnerPays: z.boolean() }),
  })
  .openapi('PartnerReferralRow');

export const PartnerReferralListSchema = z
  .object({ from: z.string(), to: z.string(), partnerUserId: z.string().uuid(), referrals: z.array(PartnerReferralRowSchema) })
  .openapi('PartnerReferralList');

const ReportDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const PartnerReportQuerySchema = z.object({
  /** First day, inclusive (UTC). Default: a year before `to`. */
  from: ReportDate.optional().openapi({ example: '2026-01-01' }),
  /** Last day, inclusive (UTC). Default: today. */
  to: ReportDate.optional().openapi({ example: '2026-12-31' }),
  /** MUT-1020: only referrals of this source (the organic baseline is unaffected). Additive since 1.242.0-mut1019. */
  source: ReferralSourceSchema.optional(),
});

// ---- MUT-1072 (epic MUT-1067): receipts by email, the senders ----------------------------------------------------

export const ReceiptEmailSenderSchema = z
  .object({
    id: z.string().uuid(),
    /** As typed, tidied. */
    email: z.string(),
    /** The profile this address's forwards file into. */
    profileId: z.string().uuid(),
    /**
     * pending: waiting for the link (72 h); expired: the link ran out (Resend); verified: files; paused: the profile is
     * no longer writable for its owner (`pausedReason`), so nothing files until it is re-pointed or access comes back.
     */
    status: z.enum(['pending', 'expired', 'verified', 'paused']),
    pausedReason: z.enum(['no_access', 'read_only']).nullable(),
    verifiedAt: z.string().datetime().nullable(),
    /** The account's sign-in email: can't be removed, only re-pointed. */
    isAccountEmail: z.boolean(),
    /** False for an address another account added for one of your profiles (your accountant's); you may remove it, not change it. */
    mine: z.boolean(),
    /** Who added it, when it isn't yours; null on your own. */
    addedBy: z.object({ name: z.string() }).nullable(),
  })
  .openapi('ReceiptEmailSender');

/** MUT-1141: the account's receipts-by-email switch. */
export const ReceiptEmailEnabledRequestSchema = z.object({ enabled: z.boolean() }).openapi('ReceiptEmailEnabledRequest');
export const ReceiptEmailEnabledSchema = z.object({ enabled: z.boolean() }).openapi('ReceiptEmailEnabled');
export const ReceiptEmailIntroSeenSchema = z.object({ introSeen: z.literal(true) }).openapi('ReceiptEmailIntroSeen');

export const ReceiptEmailSchema = z
  .object({
    /** Where to forward: receipts@mtb3a.cloud. */
    address: z.string(),
    /** Your addresses (and your accountant's for your profiles), oldest first. With `profileId`, only those pointing there. */
    senders: z.array(ReceiptEmailSenderSchema),
    /** Live senders an account may hold. */
    maxSenders: z.number().int(),
    /** Whether the plan of the profile shown includes receipts by email (Solo, Business, Firm). False: show See plans. */
    available: z.boolean(),
    /** Emailed receipts this Asia/Jerusalem month for the payer of the profile shown, against their plan's cap (0 on Starter). */
    month: z.object({ used: z.number().int().nonnegative(), cap: z.number().int().nonnegative(), resetsOn: z.string() }),
    /** MUT-1077: the person dismissed the first-run card (on any device); a client shows the card only while this is false and no email has arrived. Since 1.267.0-mut1077. */
    introSeen: z.boolean(),
    /** MUT-1141: the account's switch. False: mail to receipts@mtb3a.cloud from your addresses is refused (nothing stored), the addresses and held mail stay. Since 1.268.0-mut1141. */
    enabled: z.boolean(),
    /** When the last email was received; null until MUT-1073 files one. */
    lastReceivedAt: z.string().datetime().nullable(),
    /**
     * MUT-1088: Gmail asks you to confirm forwarding from one of your verified addresses (newest per address, until it
     * expires 7 days after it arrived). Show `url` (a Google link: open it in the browser) and `code` (Gmail also takes it
     * in Settings, Forwarding); after the tap, DELETE /v1/receipt-email/gmail-confirmations/{id}. Only your own.
     */
    gmailConfirmations: z.array(z.object({ id: uuid, email: z.string(), code: z.string(), url: z.string().url(), expiresAt: z.string().datetime() })),
  })
  .openapi('ReceiptEmail');

/**
 * MUT-1073: one forwarded email as Recent emails shows it. `outcome` codes (copy deck §6): to_review (its receipts are in
 * To review), duplicate (already here), held (over the month's limit; files itself on `releasesOn`), hold_ended (held
 * past 31 days, not added), no_receipt (nothing to add), not_a_purchase (MUT-1074), processing (being added now).
 */
export const ReceiptEmailArrivalSchema = z
  .object({
    id: uuid,
    receivedAt: z.string().datetime(),
    /** The original subject, one line, at most 80 characters; null when it had none. */
    subject: z.string().nullable(),
    outcome: z.enum(['to_review', 'duplicate', 'held', 'hold_ended', 'no_receipt', 'not_a_purchase', 'processing']),
    /** manual: forwarded by you; auto: a mail rule (MUT-1088). */
    mode: z.enum(['manual', 'auto']),
    profileId: uuid,
    /** The receipts it added that are still there, oldest first. */
    receiptIds: z.array(uuid),
    /** Attachments not added (not a PDF, JPEG or PNG, a logo, over 10 MB or past 10 in one email). */
    ignored: z.number().int().nonnegative(),
    /** held only: the day it files itself if there is room (the 1st of next month); null otherwise. */
    releasesOn: IsoDateSchema.nullable(),
  })
  .openapi('ReceiptEmailArrival');

export const ReceiptEmailArrivalsSchema = z.object({ arrivals: z.array(ReceiptEmailArrivalSchema) }).openapi('ReceiptEmailArrivals');

export const ReceiptEmailArrivalsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).optional().openapi({ param: { name: 'limit', in: 'query' }, description: 'At most 20 (the default).' }),
});

/** MUT-1073: the inbound webhook's answer (the work runs in a Cloud Task). */
export const InboundEmailAcceptedSchema = z.object({ accepted: z.literal(true) }).openapi('InboundEmailAccepted');

export const ReceiptEmailQuerySchema = z.object({
  /** One profile's view: yours, or a client's you hold an active accountant grant on (only your own addresses for it). Absent: your account's default. */
  profileId: z.string().uuid().optional().openapi({ param: { name: 'profileId', in: 'query' } }),
});

export const AddReceiptEmailSenderRequestSchema = z
  .object({
    email: z.string().trim().max(254).email(),
    profileId: z.string().uuid(),
    /** The verification mail's language; yours when omitted. */
    locale: UserLocaleSchema.optional(),
  })
  .openapi('AddReceiptEmailSenderRequest');

export const PatchReceiptEmailSenderRequestSchema = z.object({ profileId: z.string().uuid() }).openapi('PatchReceiptEmailSenderRequest');

export const ReceiptEmailGmailConfirmationParamSchema = z.object({ confirmationId: z.string().uuid().openapi({ param: { name: 'confirmationId', in: 'path' } }) });

export const ReceiptEmailSenderParamSchema = z.object({ senderId: z.string().uuid().openapi({ param: { name: 'senderId', in: 'path' } }) });

export const VerifyReceiptEmailSenderRequestSchema = z.object({ token: z.string().min(16).max(128) }).openapi('VerifyReceiptEmailSenderRequest');

export const VerifyReceiptEmailSenderResponseSchema = z
  .object({
    /** confirmed: it files from now; already: it was confirmed before; expired: ask for a new link in the app; in_use: another account confirmed this address first. */
    state: z.enum(['confirmed', 'already', 'expired', 'in_use']),
    email: z.string().nullable(),
    profileName: z.string().nullable(),
  })
  .openapi('VerifyReceiptEmailSenderResponse');

// ---- MUT-980 (epic MUT-977): accountant message templates and preview ----

const MessageBodyText = z.string().max(1000);
const MessageBodiesShape = z.object({ ar: MessageBodyText.optional(), en: MessageBodyText.optional(), he: MessageBodyText.optional() });

export const MessageBodiesSchema = MessageBodiesShape.openapi('MessageBodies', {
  description: 'MUT-980: one body per language (ar, en, he), each at most 1000 characters, with only the fixed variables {{clientName}} {{businessName}} {{accountantName}} {{officeName}} {{vatPeriod}} {{vatDueDate}}. Blank languages are left out; at least one must remain (422 EMPTY_BODY). No amounts (422 AMOUNT_NOT_ALLOWED), no other variable (422 UNKNOWN_VARIABLE, details.names).',
});

export const MessageTemplateSchema = z
  .object({
    id: z.string().uuid(),
    name: z.string(),
    /** The template's latest version; `version` is the one `bodies` belongs to. */
    currentVersion: z.number().int(),
    version: z.number().int(),
    bodies: MessageBodiesSchema,
    /** The starter this was copied from, when it was. */
    copiedFromStarter: z.string().nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi('MessageTemplate');

export const MessageTemplateListResponseSchema = z.object({ items: z.array(MessageTemplateSchema) }).openapi('MessageTemplateList');

export const MessageTemplateIdParamSchema = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });
export const MessageTemplateVersionQuerySchema = z.object({ version: z.coerce.number().int().min(1).optional().openapi({ param: { name: 'version', in: 'query' } }) });

export const CreateMessageTemplateRequestSchema = z.object({ name: z.string().trim().min(1).max(80), bodies: MessageBodiesSchema }).openapi('CreateMessageTemplateRequest');

export const UpdateMessageTemplateRequestSchema = z
  .object({ name: z.string().trim().min(1).max(80).optional(), bodies: MessageBodiesSchema.optional().openapi({ description: 'Replaces every language of the template (the new version holds exactly these).' }) })
  .openapi('UpdateMessageTemplateRequest');

export const MessageStarterSchema = z
  .object({
    key: z.string(),
    name: z.object({ ar: z.string(), en: z.string(), he: z.string() }),
    bodies: z.object({ ar: z.string(), en: z.string(), he: z.string() }),
  })
  .openapi('MessageStarter');
export const MessageStarterListResponseSchema = z.object({ items: z.array(MessageStarterSchema) }).openapi('MessageStarterList');
export const MessageStarterKeyParamSchema = z.object({ key: z.string().min(1).max(40).openapi({ param: { name: 'key', in: 'path' } }) });
export const CopyMessageStarterRequestSchema = z.object({ name: z.string().trim().min(1).max(80).optional() }).openapi('CopyMessageStarterRequest');

export const MessageSettingsSchema = z.object({ officeName: z.string().nullable() }).openapi('MessageSettings');
export const SetMessageSettingsRequestSchema = z
  .object({ officeName: z.string().trim().max(80).nullable().openapi({ description: 'The office name variable; empty or null clears it (the variable is then dropped from messages).' }) })
  .openapi('SetMessageSettingsRequest');

export const PreviewMessageRequestSchema = z
  .object({
    bodies: MessageBodiesSchema.optional(),
    templateId: z.string().uuid().optional(),
    version: z.number().int().min(1).optional().openapi({ description: 'With templateId: a past version (default: the current one).' }),
    profileId: z.string().uuid(),
    locale: z.enum(['ar', 'en', 'he']).optional().openapi({ description: 'Default: the client owner\'s language.' }),
  })
  .openapi('PreviewMessageRequest');

export const PreviewMessageResponseSchema = z
  .object({
    locale: z.enum(['ar', 'en', 'he']).openapi({ description: 'The language of `text`: the asked (or the owner\'s) language when the message has a body in it, else the first of ar, en, he that has one.' }),
    text: z.string(),
    missing: z.array(z.enum(['clientName', 'businessName', 'accountantName', 'officeName', 'vatPeriod', 'vatDueDate'])).openapi({ description: 'The variables this client has no value for; each was dropped from `text`.' }),
  })
  .openapi('PreviewMessageResponse');

// ---- MUT-981 (epic MUT-977): sending accountant messages, the client's messages and mutes ----

const MessageVariableName = z.enum(['clientName', 'businessName', 'accountantName', 'officeName', 'vatPeriod', 'vatDueDate']);
const MessageLocaleSchema = z.enum(['ar', 'en', 'he']);

export const MessageFilterSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('all') }),
    z.object({ kind: z.literal('pick'), profileIds: z.array(z.string().uuid()).min(1).max(500) }),
    z.object({ kind: z.literal('vatPeriod'), periodKind: z.enum(['MONTHLY', 'BIMONTHLY', 'YEARLY']) }),
    z.object({ kind: z.literal('noReceipts') }),
  ])
  .openapi('MessageFilter', {
    description:
      'MUT-981: who gets the message, from your readable client books (what GET /v1/clients lists as active and not locked): `all`; `pick` (these client books); `vatPeriod` (those filing monthly, two-monthly or yearly); `noReceipts` (those whose current VAT period is neither done by the client nor confirmed by you, MUT-782). Stored with the send as given.',
  });

export const MessageContentSchema = z
  .object({
    templateId: z.string().uuid().optional(),
    version: z.number().int().min(1).optional().openapi({ description: 'With templateId: a past version (default: the current one).' }),
    bodies: MessageBodiesSchema.optional(),
  })
  .openapi('MessageContent', { description: 'MUT-981: one of your templates (`templateId`, `version`) or a one-off message (`bodies`); exactly one of the two.' });

export const MessageRecipientsRequestSchema = z
  .object({
    filter: MessageFilterSchema,
    message: MessageContentSchema.optional().openapi({ description: 'With a message, each row lists the variables its client has no value for.' }),
    scheduledFor: z.string().datetime().optional().openapi({ description: 'The time it would go out (default now): cadence and variables are read at it.' }),
  })
  .openapi('MessageRecipientsRequest');

export const MessageRecipientSchema = z
  .object({
    profileId: z.string().uuid(),
    name: z.string(),
    locale: MessageLocaleSchema.openapi({ description: 'The language the (first) owner reads it in.' }),
    missing: z.array(MessageVariableName),
    channels: z.array(z.enum(['app', 'push', 'email'])).openapi({ description: 'Where the (first) owner gets it: always the app; push with a phone; email with no phone or an unclaimed account, unless muted.' }),
    excluded: z.enum(['CADENCE_DAY', 'CADENCE_WEEK']).nullable().openapi({ description: 'Left out: you already message this client book once that day, or 3 times that week (Sunday to Saturday).' }),
  })
  .openapi('MessageRecipient');

export const MessageCapSchema = z
  .object({
    used: z.number().int().openapi({ description: 'Client books your messages reached this month.' }),
    scheduledThisMonth: z.number().int().openapi({ description: 'Client books your scheduled sends will reach this month.' }),
    limit: z.number().int().nullable().openapi({ description: 'Your plan\'s monthly limit; null = none.' }),
    after: z.number().int().openapi({ description: 'used + scheduledThisMonth + count.' }),
  })
  .openapi('MessageCap');

export const MessageRecipientsResponseSchema = z
  .object({
    count: z.number().int().openapi({ description: 'The client books it goes to (rows not excluded). The send compares its own list with the ids you confirm.' }),
    recipients: z.array(MessageRecipientSchema),
    cap: MessageCapSchema,
    holdUntil: z.string().datetime().nullable().openapi({ description: 'MUT-1405: sent at that time, push and email wait until this instant (08:30 Jerusalem); null when they go at once. The app has it at once either way.' }),
  })
  .openapi('MessageRecipients');

export const CreateMessageSendRequestSchema = z
  .object({
    message: MessageContentSchema,
    filter: MessageFilterSchema,
    confirmedIds: z.array(z.string().uuid()).max(500).openapi({ description: 'The client books Check showed (not excluded). If the list now differs: 409 RECIPIENTS_CHANGED.' }),
    sendAnyway: z.array(z.string().uuid()).max(500).default([]).openapi({ description: 'Client books with a missing variable that go anyway; any other with one is left out.' }),
    scheduledFor: z.string().datetime().optional().openapi({ description: 'Absent = now. 08:30 to 20:30 in Jerusalem (422 QUIET_HOURS), not in the past (422 PAST).' }),
    whatsapp: z.boolean().default(false).openapi({ description: 'MUT-988 (not yet): also on WhatsApp. Stored; nothing is sent on it yet.' }),
  })
  .openapi('CreateMessageSendRequest');

export const MessageSendSchema = z
  .object({
    id: z.string().uuid(),
    status: z.enum(['SCHEDULED', 'SENDING', 'SENT', 'CANCELLED', 'FAILED']),
    failedReason: z.enum(['CAPPED']).nullable(),
    templateId: z.string().uuid().nullable(),
    templateVersion: z.number().int().nullable(),
    bodies: MessageBodiesSchema,
    filter: MessageFilterSchema,
    scheduledFor: z.string().datetime(),
    whatsapp: z.boolean(),
    recipientCount: z.number().int(),
    createdAt: z.string().datetime(),
    sentAt: z.string().datetime().nullable(),
    cancelledAt: z.string().datetime().nullable(),
    holdUntil: z.string().datetime().nullable().openapi({ description: 'MUT-1405: push and email of this send wait until this instant (08:30 Jerusalem, a send made 21:00 to 08:30); null when they went at once. The app has it at once either way.' }),
  })
  .openapi('MessageSend');

export const MessageTestRequestSchema = z
  .object({
    templateId: z.string().uuid().optional(),
    version: z.number().int().min(1).optional().openapi({ description: 'With templateId: a past version (default: the current one).' }),
    bodies: MessageBodiesSchema.optional(),
    profileId: z.string().uuid().openapi({ description: 'The client book whose values (its name, business and VAT period) fill the message.' }),
    locale: MessageLocaleSchema.optional().openapi({ description: 'The language to read it in (default: the client book\'s first owner\'s).' }),
  })
  .openapi('MessageTestRequest', { description: 'MUT-1189: one of your templates (`templateId`, `version`) or a one-off message (`bodies`), exactly one of the two, filled for `profileId`.' });

export const MessageTestResponseSchema = z
  .object({
    messageId: z.string().uuid().openapi({ description: 'The test, in your own From your accountant list.' }),
    locale: MessageLocaleSchema,
    missing: z.array(MessageVariableName).openapi({ description: 'The variables that client book has no value for (dropped from the text).' }),
    channels: z.array(z.enum(['app', 'push', 'email'])).openapi({ description: 'Where it goes to you: always the app; push with a phone; email with no phone, unless you turned accountant mail off.' }),
  })
  .openapi('MessageTestResponse');

export const MessageSendListQuerySchema = z.object({
  state: z.enum(['scheduled', 'sent']).default('sent').openapi({ param: { name: 'state', in: 'query' }, description: '`scheduled`: soonest first; `sent`: everything else, newest first.' }),
  after: z.string().uuid().optional().openapi({ param: { name: 'after', in: 'query' }, description: 'The previous page\'s `nextAfter`.' }),
  limit: z.coerce.number().int().min(1).max(100).default(50).openapi({ param: { name: 'limit', in: 'query' } }),
});
export const MessageSendListSchema = z.object({ items: z.array(MessageSendSchema), nextAfter: z.string().uuid().nullable() }).openapi('MessageSendList');

const MessageDeliverySchema = z
  .object({
    channel: z.enum(['app', 'push', 'email', 'whatsapp']),
    status: z.enum(['PENDING', 'SENT', 'FAILED', 'SKIPPED']),
    reason: z
      .enum(['MUTED', 'NO_DEVICE', 'NO_EMAIL', 'HAS_PUSH', 'MAIL_OFF', 'INACTIVE', 'GRANT_ENDED', 'SUPPRESSED', 'PROVIDER_ERROR', 'INTERRUPTED', 'QUIET_HOURS_DEFERRED'])
      .nullable(),
    notBefore: z.string().datetime().nullable().openapi({ description: 'A push or email held for quiet hours goes at this time (08:30).' }),
  })
  .openapi('MessageDelivery');

export const MessageSendDetailSchema = MessageSendSchema.extend({
  rows: z.array(
    z.object({
      messageId: z.string().uuid(),
      profileId: z.string().uuid(),
      name: z.string().openapi({ description: 'The client book\'s name.' }),
      locale: MessageLocaleSchema,
      missing: z.array(MessageVariableName),
      read: z.boolean(),
      deliveries: z.array(MessageDeliverySchema),
      retryable: z.boolean().openapi({ description: 'A FAILED delivery you may send again (POST …/retry); a suppressed address is not.' }),
    }),
  ),
}).openapi('MessageSendDetail');

export const MessageSendIdParamSchema = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });
export const MessageRetryParamSchema = z.object({
  id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }),
  messageId: z.string().uuid().openapi({ param: { name: 'messageId', in: 'path' } }),
});

export const ReceivedMessageSchema = z
  .object({
    id: z.string().uuid(),
    accountantName: z.string(),
    body: z.string().openapi({ description: 'The message as written for you. Nothing here names anyone else who got it.' }),
    createdAt: z.string().datetime(),
    readAt: z.string().datetime().nullable(),
  })
  .openapi('ReceivedMessage');
export const ReceivedMessageListQuerySchema = z.object({
  cursor: z.string().max(200).optional().openapi({ param: { name: 'cursor', in: 'query' }, description: 'The previous page\'s `nextCursor`.' }),
  limit: z.coerce.number().int().min(1).max(100).default(30).openapi({ param: { name: 'limit', in: 'query' } }),
});
export const ReceivedMessageListSchema = z.object({ items: z.array(ReceivedMessageSchema), nextCursor: z.string().nullable(), unread: z.number().int() }).openapi('ReceivedMessageList');
export const ReceivedMessageIdParamSchema = z.object({ id: z.string().uuid().openapi({ param: { name: 'id', in: 'path' } }) });

export const MessageMuteSchema = z.object({ accountantUserId: z.string().uuid(), accountantName: z.string(), muted: z.boolean() }).openapi('MessageMute');
export const MessageMuteListSchema = z.object({ items: z.array(MessageMuteSchema) }).openapi('MessageMuteList');
export const MessageMuteParamSchema = z.object({ accountantUserId: z.string().uuid().openapi({ param: { name: 'accountantUserId', in: 'path' } }) });
export const SetMessageMuteRequestSchema = z.object({ muted: z.boolean() }).strict().openapi('SetMessageMuteRequest');

export const MessageMuteByLinkRequestSchema = z
  .object({ token: z.string().min(1).max(300), muted: z.boolean().optional().openapi({ description: 'Absent: only read the state (the page shows the accountant\'s name and asks first).' }) })
  .strict()
  .openapi('MessageMuteByLinkRequest');
export const MessageMuteByLinkSchema = z.object({ accountantName: z.string(), muted: z.boolean() }).openapi('MessageMuteByLink');
export const MessageUnsubscribeQuerySchema = z.object({ token: z.string().min(1).max(300).openapi({ param: { name: 'token', in: 'query' } }) });

export const AccountantMessageDispatchSummarySchema = z
  .object({
    sends: z.number().int(),
    messages: z.number().int(),
    capped: z.number().int(),
    delivered: z.object({ sent: z.number().int(), failed: z.number().int(), skipped: z.number().int() }),
  })
  .openapi('AccountantMessageDispatchSummary');

// ---- MUT-1224 (epic MUT-1222, ADR-441, ADR-442): the moments arbiter, ledger and switches. Additive since 1.300.0-mut1224.

const MomentClassSchema = z.enum(['required', 'consent', 'service', 'accountant', 'celebration', 'discovery', 'commercial']);
const MomentEventKindSchema = z.enum(['shown', 'answered', 'sent', 'opened', 'goal', 'suppressed']);
const MomentChannelSchema = z.enum(['phone', 'portal', 'push_local', 'push_server', 'email']);
const MomentIdsCsv = z
  .string()
  .max(1000)
  .regex(/^[a-z0-9_.,]*$/);

export const MomentsNextQuerySchema = z.object({
  surface: z.enum(['phone', 'portal']).openapi({ description: 'Where the moment would show.' }),
  slot: z.enum(['after_save', 'idle', 'launch']).default('idle').openapi({ description: 'after_save: the save confirmation is up or just closed; idle: Recent, Settings or Home with nothing on top; launch: required gates only.' }),
  entry: z
    .enum(['app', 'widget', 'quick_action', 'share', 'siri', 'deeplink', 'notification', 'mcp'])
    .default('app')
    .openapi({ description: 'How this session began. Anything but app returns only required moments.' }),
  candidates: MomentIdsCsv.optional().openapi({ description: 'Comma-separated catalog ids the client detected as due (client moments, and asks whose conditions only the client knows). Unknown ids are ignored.' }),
  exclude: MomentIdsCsv.optional().openapi({ description: 'Comma-separated catalog ids the client cannot render right now (MUT-1226). The arbiter skips them, with no ledger row, and chooses the next. Unknown ids are ignored; an older server ignores the key.' }),
  profileId: z.string().uuid().optional().openapi({ description: 'The open profile: its asks (rhythm, inviteAccountant) can be chosen when you own it.' }),
  periodReviewedOnPhone: z.enum(['true', 'false']).optional().openapi({ description: 'The phone says a period was reviewed on it (the portal tip).' }),
});

export const MomentAllowanceSchema = z
  .object({
    inApp: z.number().int().min(0).max(1).openapi({ description: 'Interrupting moments the phone may still show offline before validUntil (at most 1).' }),
    push: z.number().int().min(0).openapi({ description: 'Pushes left now (the smaller of the 7-day and 24-hour budgets).' }),
    validUntil: z.string().datetime(),
  })
  .openapi('MomentAllowance');

export const MomentSchema = z
  .object({
    id: z.string(),
    class: MomentClassSchema,
    interrupting: z.boolean(),
    source: z.object({
      kind: z.enum(['prompt', 'consent', 'client', 'server']),
      key: z.string().optional().openapi({ description: 'prompt: the ADR-383 key to answer (POST /v1/me/moments/events, or the prompts routes).' }),
      scope: z.enum(['user', 'profile']).optional(),
      consentId: z.string().optional(),
      detector: z.string().optional(),
    }),
    payload: z.object({ profileId: z.string().uuid().optional(), guideId: z.string().nullable().optional() }).openapi({ description: 'Ids and counts only, never copy: clients render the copy deck.' }),
  })
  .openapi('Moment');

export const MomentsNextResponseSchema = z
  .object({
    moment: MomentSchema.nullable(),
    allowance: MomentAllowanceSchema,
    tipsLevel: z.enum(['more', 'normal', 'fewer', 'off']),
    holdout: z.boolean().openapi({ description: 'MUT-1232; false until then.' }),
    engine: z.boolean().openapi({ description: 'MOMENTS_ENGINE: false = the moment is what the old rules would offer (the one feature prompt).' }),
    off: z.array(z.string()).openapi({ description: 'Moments the operator switched off: never show these, even the ones the client decides alone.' }),
  })
  .openapi('MomentsNextResponse');

const MetaValue = z.union([z.string().max(40), z.number(), z.boolean()]);

export const MomentEventInputSchema = z
  .object({
    clientEventId: z.string().min(8).max(64).regex(/^[A-Za-z0-9_.:-]+$/).openapi({ description: 'Unique per person; a retry or an offline replay with the same id counts once.' }),
    momentId: z.string().max(64),
    kind: MomentEventKindSchema,
    answer: z
      .enum(['later', 'accept', 'stop', 'keep', 'fewer', 'turn_off', 'ignored', 'fewer_like_this', 'undo'])
      .optional()
      .openapi({ description: 'ignored: closed without touching the card (hides a prompt ask 3 days; a second ends it). fewer_like_this: its group is skipped 30 days. undo: reverts this moment’s fewer_like_this from the last 10 seconds.' }),
    channel: MomentChannelSchema,
    at: z.string().datetime().openapi({ description: 'When it happened on the device; clamped to the last 7 days and at most 5 minutes ahead.' }),
    profileId: z.string().uuid().optional(),
    meta: z
      .record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,23}$/), MetaValue)
      .optional()
      .openapi({ description: 'At most 8 keys: slot, entry, placement (save_confirmation), appBuild, and for suppressed rows reason (not_seen, holdout, expired, switched_off)… Never content, names or amounts.' }),
  })
  .strict()
  .openapi('MomentEventInput');

export const MomentEventsRequestSchema = z.object({ events: z.array(MomentEventInputSchema).min(1).max(50) }).strict().openapi('MomentEventsRequest');
export const MomentEventsResponseSchema = z
  .object({ accepted: z.number().int(), duplicates: z.number().int() })
  .openapi('MomentEventsResponse', { description: 'accepted: rows taken in now; duplicates: ids already recorded (counted once).' });

export const PushPlanQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(14).default(7) });
export const PushPlanResponseSchema = z
  .object({
    pushLeft: z.number().int().openapi({ description: 'Pushes the phone may still plan now (the smaller of the 7-day and 24-hour budgets).' }),
    perDay: z.number().int(),
    perWeek: z.number().int(),
    sentThisWeek: z.number().int(),
    serverSentThisWeek: z.number().int().openapi({ description: 'Of sentThisWeek, the pushes the server sent (MUT-1247).' }),
    serverPushesPlanned: z.array(z.object({ at: z.string().datetime(), momentId: z.string() })).openapi({ description: 'Pushes the server will send in the next `days` (MUT-1247): accountant message deliveries held for their notBefore; empty when none, or when MOMENTS_ACCOUNTANT_SPENDS is off.' }),
    serverPushesSent: z.array(z.object({ at: z.string().datetime(), momentId: z.string() })).openapi({ description: 'MUT-617: the pushes the server sent this person in the last 48 hours, newest first (moment id and when; never a count, a name or text). The phone drops its own reminder for the same thing (push.receipts_ready replaces receipts_read, push.period_ready replaces period) so nobody gets both. Additive since MUT-617.' }),
    validUntil: z.string().datetime(),
  })
  .openapi('PushPlanResponse');

/** MUT-1232 (ADR-444): one window of one moment's numbers (30 or 90 days of exposure). Rates are null under `minPeople` people. */
export const OperatorMomentStatsSchema = z
  .object({
    shown: z.number().int().openapi({ description: 'Times shown (a push: sent).' }),
    people: z.number().int().openapi({ description: 'People shown it (a push: sent it): the goal rate’s denominator.' }),
    answered: z.record(z.string(), z.number().int()).openapi({ description: 'Answers by answer (accept, stop, later, ignored, fewer_like_this, undo…); times, not people.' }),
    goalPeople: z.number().int(),
    goalRate: z.number().min(0).max(1).nullable().openapi({ description: 'goalPeople / people; null under minPeople people.' }),
    holdoutPeople: z.number().int().openapi({ description: 'Held-out people who would have been shown it (discovery moments only).' }),
    holdoutGoalPeople: z.number().int(),
    holdoutGoalRate: z.number().min(0).max(1).nullable().openapi({ description: 'null under minPeople people, or when the goal is not comparable (no holdout counterpart).' }),
  })
  .openapi('OperatorMomentStats');

export const OperatorMomentSchema = z
  .object({
    id: z.string(),
    class: MomentClassSchema,
    surfaces: z.array(z.enum(['phone', 'portal', 'push'])),
    interrupting: z.boolean(),
    sourceKind: z.enum(['prompt', 'consent', 'client', 'server']),
    group: z.string().nullable(),
    enabled: z.boolean(),
    updatedBy: z.string().nullable(),
    updatedAt: z.string().datetime().nullable(),
    counts: z.object({ shown: z.number().int(), answered: z.number().int(), sent: z.number().int(), opened: z.number().int(), goal: z.number().int(), suppressed: z.number().int() }).openapi({ description: 'Rows in the last 30 days.' }),
    goal: z.object({ id: z.string(), windowDays: z.number().int(), comparable: z.boolean() }).nullable().openapi({ description: 'The catalog goal and its window; `comparable` false = measured from the person’s own answer, so there is no holdout rate (MUT-1232).' }),
    stats: z.object({ days30: OperatorMomentStatsSchema, days90: OperatorMomentStatsSchema }).openapi({ description: 'MUT-1232: shown, answers, goal rate and holdout goal rate over the last 30 and 90 days.' }),
  })
  .openapi('OperatorMoment');

export const OperatorMomentsResponseSchema = z
  .object({
    catalogVersion: z.string(),
    engine: z.boolean(),
    holdoutPct: z.number().int().openapi({ description: 'MOMENTS_HOLDOUT_PCT: the share of people held out of discovery moments (MUT-1232).' }),
    minPeople: z.number().int().openapi({ description: 'A rate over fewer people than this is null (MUT-1232).' }),
    stepUpUntil: z.string().datetime().nullable().openapi({ description: 'When the operator’s passkey step-up window ends (null = closed): the switch needs it (MUT-1232).' }),
    moments: z.array(OperatorMomentSchema),
    changes: z.array(z.object({ momentId: z.string(), enabled: z.boolean(), changedBy: z.string(), at: z.string().datetime() })).openapi({ description: 'The newest 50 switch changes, newest first.' }),
  })
  .openapi('OperatorMomentsResponse');

export const OperatorMomentPersonQuerySchema = z.object({
  email: z.string().trim().min(1).max(320).openapi({ param: { name: 'email', in: 'query' }, description: 'An exact address (normalised before the lookup).', example: 'person@example.com' }),
});

export const OperatorMomentPersonResponseSchema = z
  .object({
    account: z.object({ id: z.string().uuid(), email: z.string(), displayName: z.string() }).nullable().openapi({ description: 'The account with that exact address; null when there is none.' }),
    learning: z.boolean().openapi({ description: 'MOMENTS_LEARNING (with the engine): while false the values below are not applied (multiplier 1).' }),
    learned: z
      .object({
        rhythm: z.enum(['daily', 'batcher', 'unclear']),
        multiplier: z.number().openapi({ description: '0.5 to 1.5.' }),
        pushHour: z.number().int().min(0).max(23).nullable().openapi({ description: 'The local hour (Asia/Jerusalem) the person most often opens pushes; null under 3 opens.' }),
        computedAt: z.string().datetime(),
      })
      .nullable()
      .openapi({ description: 'The stored profile (MUT-1230); null when never computed.' }),
  })
  .openapi('OperatorMomentPerson');

export const OperatorMomentSwitchRequestSchema = z.object({ enabled: z.boolean() }).strict().openapi('OperatorMomentSwitchRequest');
export const OperatorMomentSwitchResponseSchema = z
  .object({ id: z.string(), enabled: z.boolean(), changed: z.boolean(), updatedBy: z.string(), updatedAt: z.string().datetime() })
  .openapi('OperatorMomentSwitchResponse');

// ---- MUT-507 (epic MUT-1294, ADR-448): the invoice inbox ------------------------------------------------------------

const IncomeInvoiceMinorSchema = z.string().regex(/^\d{1,18}$/).openapi({ description: 'Minor units of `currency`, a decimal string.' });
export const IncomeInvoiceDocTypeSchema = z.enum(['TAX_INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'DAILY_SUMMARY']).openapi('IncomeInvoiceDocType');
export const IncomeInvoiceStatusSchema = z.enum(['PENDING_UPLOAD', 'TO_REVIEW', 'APPROVED', 'DISCARDED', 'MOVED']).openapi('IncomeInvoiceStatus');

/** The fields as the person sees them: each the person's correction when they made one, otherwise what was read. */
export const IncomeInvoiceFieldsSchema = z
  .object({
    number: z.string().max(40).nullable(),
    documentDate: IsoDateSchema.nullable(),
    dueDate: IsoDateSchema.nullable(),
    currency: CurrencySchema.nullable(),
    netMinor: IncomeInvoiceMinorSchema.nullable(),
    vatMinor: IncomeInvoiceMinorSchema.nullable(),
    grossMinor: IncomeInvoiceMinorSchema.nullable(),
    vatRateBasisPoints: z.number().int().min(0).max(10_000).nullable(),
    docType: IncomeInvoiceDocTypeSchema.nullable(),
    billedToName: z.string().max(200).nullable(),
    billedToRegistrationNo: z.string().max(20).nullable(),
  })
  .openapi('IncomeInvoiceFields');

/** PATCH /v1/income-invoices/{id}: only the fields sent change; null clears one. Laid over the earlier corrections. */
export const UpdateIncomeInvoiceRequestSchema = IncomeInvoiceFieldsSchema.partial().strict().openapi('UpdateIncomeInvoiceRequest');

export const IncomeInvoiceSuggestionSchema = z
  .object({
    action: z.enum(['attach', 'settle', 'add', 'daily', 'credit', 'duplicate', 'move_to_receipts', 'draft']),
    candidates: z.array(z.object({ entryKind: z.enum(['OWED', 'RECEIVED']), entryId: uuid })).max(5),
  })
  .openapi('IncomeInvoiceSuggestion');

export const IncomeInvoiceOutcomeSchema = z
  .object({
    action: z.enum(['attach', 'settle', 'add', 'daily', 'credit', 'moved']),
    receivableId: uuid.optional(),
    paymentId: uuid.optional(),
    creditId: uuid.optional(),
    customerId: uuid.optional(),
    receiptId: uuid.optional(),
  })
  .openapi('IncomeInvoiceOutcome');

export const IncomeInvoiceSchema = z
  .object({
    id: uuid,
    status: IncomeInvoiceStatusSchema,
    version: z.number().int().openapi({ description: 'Send it in If-Match with PATCH.' }),
    filename: z.string(),
    mimeType: AttachmentMimeTypeSchema,
    sizeBytes: z.number().int(),
    uploadBatchId: uuid.nullable(),
    source: z.enum(['upload', 'email']),
    createdAt: z.string().datetime(),
    scanStatus: ScanStatusSchema,
    reading: z.enum(['pending', 'done', 'failed']).nullable().openapi({ description: 'pending: being read (keep polling). done: read. failed: could not be read (fill the fields in). null: not uploaded yet.' }),
    readFailReason: z.string().nullable(),
    fields: IncomeInvoiceFieldsSchema,
    editedFields: z.array(z.string()).openapi({ description: 'The fields the person corrected; the rest are as read.' }),
    issuer: z.object({ name: z.string().nullable(), registrationNo: z.string().nullable() }).openapi({ description: 'Who issued it, as read.' }),
    billToYou: z.boolean().openapi({ description: 'Issued to this business by someone else: a supplier’s bill, never income.' }),
    rateUnusual: z.boolean().openapi({ description: 'The VAT rate read is neither 0 nor the standard rate: confirm it.' }),
    draft: z.boolean().openapi({ description: 'MUT-2210: the document is marked as a draft: suggestion `draft`, skipped by default. Since 1.478.0-mut2210.' }),
    copy: z.boolean().openapi({ description: 'MUT-2210: the document is marked «copy true to original»; of an entry that already holds an invoice it is suggested `duplicate`. Since 1.478.0-mut2210.' }),
    suggestion: IncomeInvoiceSuggestionSchema.nullable(),
    matchedCustomer: z
      .object({ id: uuid, name: z.string() })
      .nullable()
      .openapi({
        description:
          'MUT-509: the client approve would use when no client is sent: the profile’s oldest active client with the billed-to registration number, else its one active client with the billed-to name (case, diacritics and punctuation folded). Null when approve would create a new client, when nothing billed-to was read, for a supplier’s bill, and once the item is no longer To review.',
      }),
    duplicateOf: uuid.nullable().openapi({ description: 'MUT-509: the profile’s earlier live item with the same file when this one was uploaded (as `uploads/complete` answered); null when none, and on items uploaded before 1.306.0.' }),
    dailyGroup: z.string().nullable().openapi({ description: '`daily:<date>:<currency>` for a To-review walk-in sale (no named client; a receipt, invoice-receipt or Z report), approved together as the day’s one entry. The list carries each group’s total.' }),
    outcome: IncomeInvoiceOutcomeSchema.nullable(),
    approvedAt: z.string().datetime().nullable(),
    discardedAt: z.string().datetime().nullable(),
  })
  .openapi('IncomeInvoice');

export const IncomeInvoiceDailyGroupSchema = z
  .object({
    key: z.string(),
    date: IsoDateSchema,
    currency: CurrencySchema,
    count: z.number().int(),
    totalMinor: IncomeInvoiceMinorSchema.openapi({ description: 'The sum of the group’s gross amounts, computed on the server over every To-review item of the group.' }),
    complete: z.boolean().openapi({ description: 'False while an item of the group has no amount yet: the total is short.' }),
  })
  .openapi('IncomeInvoiceDailyGroup');

export const ListIncomeInvoicesQuerySchema = z.object({
  ...pageQuery,
  status: z
    .enum(['TO_REVIEW', 'APPROVED', 'DISCARDED', 'MOVED', 'ALL'])
    .default('TO_REVIEW')
    .openapi({ description: 'One status, or ALL (MUT-509): To review, Approved and Moved together, never Discarded.' }),
});
export const IncomeInvoicePageSchema = z
  .object({
    items: z.array(IncomeInvoiceSchema),
    nextCursor: z.string().nullable(),
    dailyGroups: z.array(IncomeInvoiceDailyGroupSchema).openapi({ description: 'The totals of the daily groups this page’s items belong to.' }),
  })
  .openapi('IncomeInvoicePage');
export const IncomeInvoiceCountsSchema = z.object({ toReview: z.number().int(), reading: z.number().int().openapi({ description: 'Of those, still being read.' }) }).openapi('IncomeInvoiceCounts');
export const IncomeInvoiceIdParamSchema = z.object({ invoiceId: uuid.openapi({ param: { name: 'invoiceId', in: 'path' } }) });

export const StartIncomeInvoiceUploadsRequestSchema = z
  .object({
    files: z
      .array(
        z
          .object({
            filename: z.string().min(1).max(200),
            mimeType: AttachmentMimeTypeSchema,
            sizeBytes: z.number().int().positive(),
            sha256: z.string().regex(/^[0-9a-f]{64}$/).openapi({ description: 'The file’s SHA-256, lowercase hex: the same file already on the profile is flagged, never refused.' }),
          })
          .strict(),
      )
      .min(1)
      .max(50),
    uploadBatchId: uuid.optional(),
  })
  .strict()
  .openapi('StartIncomeInvoiceUploadsRequest');
export const StartIncomeInvoiceUploadsResponseSchema = z
  .object({ items: z.array(z.object({ invoice: IncomeInvoiceSchema, upload: SignedUploadSchema })) })
  .openapi('StartIncomeInvoiceUploadsResponse');

export const CompleteIncomeInvoiceUploadsRequestSchema = z.object({ ids: z.array(uuid).min(1).max(50) }).strict().openapi('CompleteIncomeInvoiceUploadsRequest');
export const CompleteIncomeInvoiceUploadsResponseSchema = z
  .object({
    results: z.array(
      z.object({
        id: uuid,
        status: z.enum(['ready', 'refused']),
        reason: z.enum(['PLAN_LIMIT', 'NOT_FOUND', 'UPLOAD_INCOMPLETE', 'UPLOAD_MISMATCH']).nullable().openapi({ description: 'Why it was refused. PLAN_LIMIT: the month’s scans ran out partway (the item stays unfinished and is removed after a day). UPLOAD_INCOMPLETE / UPLOAD_MISMATCH: no object yet, or not the declared size or type.' }),
        duplicateOf: uuid.nullable().openapi({ description: 'The profile already holds the same file (the oldest such item); kept, flagged.' }),
        invoice: IncomeInvoiceSchema.nullable(),
      }),
    ),
    limit: PlanLimitDetailsSchema.optional().openapi({ description: 'Present when an item was refused PLAN_LIMIT: the refusal’s details, with `gift: "available"` when the over-cap gift can still be taken.' }),
  })
  .openapi('CompleteIncomeInvoiceUploadsResponse');

/** At most this many inbox items in one approve request, single items and daily totals' originals together. */
export const MAX_INCOME_INVOICE_APPROVALS = 50;

export const ApproveIncomeInvoiceItemSchema = z
  .object({
    id: uuid,
    action: z.enum(['attach', 'settle', 'add', 'credit', 'skip']).openapi({
      description:
        'attach: link it to an existing entry (`entryKind`, `entryId`). settle: a receipt paying that open Owed (`receivableId`). add: a new Owed (a tax invoice) or a paid Owed (an invoice-receipt or a receipt). credit: a credit note on that open Owed (`receivableId`). skip: leave it To review.',
    }),
    entryKind: ExternalEntryKindSchema.optional(),
    entryId: uuid.optional(),
    receivableId: uuid.optional(),
    fields: UpdateIncomeInvoiceRequestSchema.optional().openapi({ description: 'Corrections made with the approval, laid over earlier ones (as PATCH) and stored with it.' }),
    customer: z
      .union([z.object({ id: uuid }).strict(), z.object({ name: z.string().trim().min(1).max(200), taxId: z.string().max(20).nullable().optional() }).strict()])
      .optional()
      .openapi({ description: 'add only: the client, or a new one to create. Absent: found by the registration number read, then by its name; created when neither finds one.' }),
    method: PaymentMethodSchema.optional().openapi({ description: 'settle, or add of an invoice-receipt or a receipt: how it was paid; CASH by default.' }),
    allowDuplicate: z.boolean().optional().openapi({ description: 'Approve even though a document with the same number is already on the profile.' }),
  })
  .strict()
  .openapi('ApproveIncomeInvoiceItem');

export const ApproveIncomeInvoiceDailyTotalSchema = z
  .object({
    ids: z.array(uuid).min(1).max(MAX_INCOME_INVOICE_APPROVALS),
    day: IsoDateSchema,
    currency: CurrencySchema,
    allowDuplicate: z.boolean().optional(),
  })
  .strict()
  .openapi('ApproveIncomeInvoiceDailyTotal');

export const ApproveIncomeInvoicesRequestSchema = z
  .object({
    items: z.array(ApproveIncomeInvoiceItemSchema).max(MAX_INCOME_INVOICE_APPROVALS).optional(),
    dailyTotals: z.array(ApproveIncomeInvoiceDailyTotalSchema).max(MAX_INCOME_INVOICE_APPROVALS).optional().openapi({ description: 'A day’s walk-in sales of one currency (its receipts, or its one Z report), each total one paid Owed under the walk-in client.' }),
  })
  .strict()
  .openapi('ApproveIncomeInvoicesRequest');

export const ApproveIncomeInvoiceResultSchema = z
  .object({
    id: uuid,
    status: z.enum(['approved', 'refused', 'skipped']).openapi({ description: 'approved also for an item approved before (another tab, or a retry): its stored outcome.' }),
    reason: z.string().nullable().openapi({
      description:
        'Why it was refused: NOT_FOUND, NOT_REVIEWABLE, NOT_SCANNED, BILL_TO_YOU, FIELD_MISSING (details.field), WRONG_DOC_TYPE, AMOUNT_INVALID, AMOUNTS_DONT_ADD_UP, RATE_UNCONFIRMED, DATE_INVALID, DOCUMENT_NUMBER_EXISTS (entry: the existing one), CUSTOMER_REQUIRED_FOR_OWED, CUSTOMER_NOT_FOUND, TAX_ID_INVALID, ENTRY_NOT_FOUND, ENTRY_NOT_OPEN, CURRENCY_MISMATCH, EXTERNAL_INVOICE_EXISTS, ISSUED_HERE, HAS_DOCUMENT, EXCEEDS_OUTSTANDING, CREDIT_EXCEEDS_OUTSTANDING, RECEIVABLE_NOT_OPEN, MIXED_DAILY_GROUP, MIXED_VAT_RATES (a daily total mixing VAT rates: approve each rate as its own), STALE (the item changed since it was read: reload), BUSY (try again).',
    }),
    outcome: IncomeInvoiceOutcomeSchema.nullable(),
    entry: z.object({ kind: ExternalEntryKindSchema, id: uuid }).nullable().openapi({ description: 'The entry it was approved onto (an Owed, or the Received it settled with); for DOCUMENT_NUMBER_EXISTS, the entry that number is on.' }),
    differenceMinor: z.string().regex(/^-?\d+$/).nullable().openapi({ description: 'attach: the document’s total less the entry’s amount, minor units (0 when they agree).' }),
    outstandingMinor: z.string().regex(/^\d+$/).nullable().openapi({ description: 'attach: what is still open on the entry (an Owed’s outstanding, a Received’s unallocated amount), minor units.' }),
    details: z.record(z.string(), z.unknown()).optional(),
  })
  .openapi('ApproveIncomeInvoiceResult');

export const ApproveIncomeInvoicesResponseSchema = z
  .object({ results: z.array(ApproveIncomeInvoiceResultSchema), approved: z.number().int().openapi({ description: 'How many items are approved after this request.' }) })
  .openapi('ApproveIncomeInvoicesResponse');

export const MoveIncomeInvoiceToReceiptsResponseSchema = z
  .object({ invoice: IncomeInvoiceSchema, receiptId: uuid.openapi({ description: 'The new To-review receipt in the receipts library.' }) })
  .openapi('MoveIncomeInvoiceToReceiptsResponse');

export const DailyTotalParamSchema = z.object({ receivableId: uuid.openapi({ param: { name: 'receivableId', in: 'path' }, description: 'The Owed a daily total made (its approval’s `outcome.receivableId`).' }) });

export const UndoDailyTotalResponseSchema = z
  .object({ invoices: z.array(IncomeInvoiceSchema).openapi({ description: 'The receipts of the total, as they are now.' }) })
  .openapi('UndoDailyTotalResponse', { description: 'MUT-2793 (since -mut2793).' });

export const IncomeInvoiceReadJobRequestSchema = z
  .object({ invoiceId: uuid, phase: z.literal('ai').optional().openapi({ description: "`ai` runs the AI read of an item whose OCR read ended; left out, the OCR read." }) })
  .openapi('IncomeInvoiceReadJobRequest');
export const IncomeInvoiceReadJobResultSchema = z
  .object({
    status: z.enum(['done', 'failed', 'skipped', 'busy', 'none', 'retry', 'swept']),
    enqueued: z.number().int().optional(),
    failed: z.number().int().optional(),
    enqueueErrors: z.number().int().optional(),
    cleaned: z.number().int().optional(),
  })
  .openapi('IncomeInvoiceReadJobResult');

// ---- MUT-1297 (epic MUT-1294, ADR-458): invoice copies by email ------------------------------------------------

export const InvoiceCopiesSchema = z
  .object({
    address: z.string().nullable().openapi({ description: 'The profile\'s address for invoice copies (`inv-…@mtb3a.cloud`); null for a reader who can\'t write, until a writer opens it.', example: 'inv-7k2m9q4xwd3p@mtb3a.cloud' }),
    enabled: z.boolean().openapi({ description: 'On: mail to the address becomes To-review items. Off: it is refused.' }),
    lastReceivedAt: z.string().datetime().nullable().openapi({ description: 'When the newest email to this profile\'s copies address arrived (last 30 days), or null.' }),
  })
  .openapi('InvoiceCopies');

export const SetInvoiceCopiesEnabledRequestSchema = z.object({ enabled: z.boolean() }).strict().openapi('SetInvoiceCopiesEnabledRequest');

export const INVOICE_COPY_EMAIL_WIRE_OUTCOMES = ['reading', 'to_review', 'duplicate', 'no_attachment', 'held', 'not_added', 'not_accepted'] as const;

export const InvoiceCopyEmailSchema = z
  .object({
    id: uuid,
    receivedAt: z.string().datetime(),
    subject: z.string().nullable().openapi({ description: 'One line, at most 80 characters; null when the email was not accepted.' }),
    outcome: z.enum(INVOICE_COPY_EMAIL_WIRE_OUTCOMES).openapi({
      description:
        'reading: being filed. to_review: its attachments are To review. duplicate: the same email or file again, or every item closed as a duplicate. ' +
        'no_attachment: nothing to read (its body is one unreadable item, if it had text). held: over the month\'s scans, waiting until `heldUntil`. ' +
        'not_added: held past 31 days. not_accepted: the sender check refused it.',
    }),
    items: z.array(
      z.object({
        id: uuid,
        status: z.enum(['PENDING_UPLOAD', 'TO_REVIEW', 'APPROVED', 'DISCARDED', 'MOVED']),
        number: z.string().nullable(),
        client: z.string().nullable().openapi({ description: 'Who the document is billed to, as read or corrected.' }),
        duplicateOf: uuid.nullable().openapi({ description: 'The earlier item it duplicates (closed as a duplicate, or the same file).' }),
      }),
    ),
    notAdded: z.number().int().openapi({ description: 'Attachments not filed: not PDF/JPEG/PNG, logos, over 10 MB, or past 10 per email.' }),
    heldUntil: z.string().datetime().nullable(),
  })
  .openapi('InvoiceCopyEmail');

export const InvoiceCopyEmailsSchema = z.object({ emails: z.array(InvoiceCopyEmailSchema) }).openapi('InvoiceCopyEmails');

// ---- MUT-1443 (epic MUT-1401, ADR-493): the cheque routes ------------------------------------------------------------

export const ChequeIdParamSchema = z.object({ chequeId: uuid.openapi({ param: { name: 'chequeId', in: 'path' } }) });

export const ListChequesQuerySchema = z.object({
  ...pageQuery,
  direction: ChequeDirectionSchema.optional(),
  toClear: z.enum(['true', 'false']).optional().openapi({ description: 'true: only RECEIVED in hand or deposited and ISSUED not yet cleared or returned.' }),
  maturityBefore: IsoDateSchema.optional().openapi({ description: 'Dated on or before this day.' }),
  customerId: uuid.optional().openapi({ description: 'The RECEIVED cheques of this client.' }),
  bankCode: z.string().min(1).max(5).optional().openapi({ description: 'MUT-1623 G7: with branch and number, the same cheque recorded before (the duplicate warning). Never blocks a save. Since 1.397.0-mut1623.' }),
  branch: z.string().min(1).max(10).optional().openapi({ description: 'MUT-1623 G7: see bankCode.' }),
  number: z.string().min(1).max(20).optional().openapi({ description: 'MUT-1623 G7: see bankCode. The account is compared by the client from the rows (it never goes in a URL).' }),
});

/** MUT-1623 G3: a list row: the cheque, its other side and what it opens. */
export const ChequeRowSchema = ChequeSchema.extend({
  counterparty: z
    .object({ kind: z.enum(['VENDOR', 'CUSTOMER']), id: uuid.nullable().openapi({ description: 'Null for an expense whose vendor is only typed.' }), name: z.string() })
    .nullable()
    .openapi({ description: 'Who is on the other side: the vendor of a cheque you paid with, the client of one received; null when none is named. Since 1.397.0-mut1623.' }),
  opens: z
    .object({ kind: z.enum(['BILL', 'EXPENSE', 'PAYMENT']), id: uuid })
    .nullable()
    .openapi({ description: 'What a tap opens: a bill payment’s first bill, the expense it paid, or the income payment. Since 1.397.0-mut1623.' }),
}).openapi('ChequeRow');

export const ChequePageSchema = z.object({ items: z.array(ChequeRowSchema), nextCursor: z.string().nullable() }).openapi('ChequePage');

// ---- MUT-1483 (epic MUT-1401): cheques that arrived by email, To confirm ---------------------------------------------

const CHEQUE_INTAKE_SINCE = '1.402.0-mut1483, while CHEQUES is on.';

export const ChequeIntakeClassSchema = z.enum(['CHEQUE_RECEIVED', 'CHEQUE_ISSUED', 'UNSORTED']).openapi('ChequeIntakeClass');

export const ChequeIntakeIdParamSchema = z.object({ intakeId: uuid.openapi({ param: { name: 'intakeId', in: 'path' } }) });

export const ListChequeIntakesQuerySchema = z.object({
  direction: z.enum(['RECEIVED', 'ISSUED', 'UNSORTED']).optional().openapi({ description: 'Only this one: RECEIVED (To confirm), ISSUED (the Out side, MUT-1424) or UNSORTED (the person sorts it). Absent: RECEIVED and UNSORTED, the In side’s To confirm.' }),
});

export const ChequeIntakeSchema = z
  .object({
    id: uuid,
    classifiedAs: ChequeIntakeClassSchema,
    source: z.literal('email'),
    fields: z.object(ChequeReadFieldsShape),
    confidence: z.object(Object.fromEntries(Object.keys(ChequeReadFieldsShape).map((k) => [k, z.number().min(0).max(1).optional()]))).openapi({ description: 'Per field read, 0 to 1.' }),
    directionConfidence: z.number().min(0).max(1).openapi({ description: 'How sure the cheque is this profile’s own.' }),
    paymentAccountId: uuid.nullable(),
    match: z.object({ customerId: uuid.nullable(), receivableId: uuid.nullable() }).openapi({ description: 'The customer and their oldest open Owed it suggests; the person confirms or changes them.' }),
    imageFileId: uuid.nullable().openapi({ description: 'The cheque’s document, kept as an attachment: it becomes the cheque’s `imageFileId` on confirm.' }),
    readId: uuid,
    receivedOn: IsoDateSchema.openapi({ description: 'The day the email arrived.' }),
    version: z.number().int().positive().openapi({ description: 'Send it back in If-Match on confirm and dismiss.' }),
    createdAt: z.string().datetime(),
  })
  .openapi('ChequeIntake', { description: `A cheque that arrived by email and waits for the person. Nothing is recorded until confirm. Since ${CHEQUE_INTAKE_SINCE}` });

export const ChequeIntakePageSchema = z.object({ items: z.array(ChequeIntakeSchema) }).openapi('ChequeIntakePage', { description: 'Newest first, at most 100.' });

export const ConfirmChequeIntakeRequestSchema = z
  .object({
    direction: z.enum(['RECEIVED', 'ISSUED']).optional().openapi({ description: 'Only for an UNSORTED one: RECEIVED records it now; ISSUED files it on the Out side (nothing is recorded). Absent on an UNSORTED one: 422 CHEQUE_DIRECTION_REQUIRED.' }),
    customerId: uuid.optional().openapi({ description: 'Whose cheque it is. Required (here or from the suggestion) to record a received cheque: 422 CUSTOMER_REQUIRED.' }),
    receivableId: uuid.nullable().optional().openapi({ description: 'The Owed it pays, up to what is left of it; null = none. Absent: the suggestion.' }),
    amount: AmountSchema.optional().openapi({ description: 'Absent: the amount read.' }),
    currency: CurrencySchema.optional(),
    receivedOn: BoundedMoneyDateSchema.optional().openapi({ description: 'The day it was handed over. Absent: today.' }),
    number: ChequeInputSchema.shape.number.optional(),
    bankCode: ChequeInputSchema.shape.bankCode.optional(),
    bankName: ChequeInputSchema.shape.bankName,
    branch: ChequeInputSchema.shape.branch.optional(),
    account: ChequeInputSchema.shape.account.optional(),
    maturityOn: IsoDateSchema.optional().openapi({ description: 'The date on the cheque. Absent: the date read.' }),
    drawerName: z.string().max(80).nullable().optional(),
    payeeName: z.string().max(80).nullable().optional(),
  })
  .strict()
  .openapi('ConfirmChequeIntakeRequest', { description: `The edits the person made; every field absent is taken from the read. Since ${CHEQUE_INTAKE_SINCE}` });

export const ChequeIntakeOutcomeSchema = z
  .object({
    id: uuid,
    classifiedAs: ChequeIntakeClassSchema,
    status: z.enum(['CONFIRMED', 'DISMISSED', 'PENDING']).openapi({ description: 'PENDING after an UNSORTED one was filed on the Out side.' }),
    paymentId: uuid.nullable(),
    cheque: ChequeObject.nullable(),
  })
  .openapi('ChequeIntakeOutcome', { description: `What a confirm or dismiss did: the payment and cheque it recorded (one each, once), or nothing. Since ${CHEQUE_INTAKE_SINCE}` });

export const AttachChequeRequestSchema = ChequeInputSchema.extend({
  paymentId: uuid.optional().openapi({ description: 'A POSTED income payment of this profile whose method is CHEQUE.' }),
  billPaymentId: uuid.optional().openapi({ description: 'A POSTED bill payment whose method is CHEQUE.' }),
  expenseId: uuid.optional().openapi({ description: 'An expense paid directly with paidWith CHEQUE.' }),
})
  .strict()
  .openapi('AttachChequeRequest', { description: 'Exactly one of paymentId, billPaymentId or expenseId (422 CHEQUE_OWNER_REQUIRED).' });

export const UpdateChequeRequestSchema = z
  .object({
    number: ChequeInputSchema.shape.number.optional(),
    bankCode: ChequeInputSchema.shape.bankCode.optional(),
    bankName: ChequeInputSchema.shape.bankName,
    branch: ChequeInputSchema.shape.branch.optional(),
    account: ChequeInputSchema.shape.account.optional(),
    maturityOn: IsoDateSchema.optional(),
    drawerName: z.string().max(80).nullable().optional(),
    payeeName: z.string().max(80).nullable().optional(),
    imageFileId: uuid.nullable().optional().openapi({ description: 'The photo: in any state (MUT-1623 G5, since 1.397.0-mut1623).' }),
    readId: uuid.nullable().optional().openapi({ description: 'The reading that filled it: in any state, like the photo. Since 1.397.0-mut1623.' }),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field' })
  .openapi('UpdateChequeRequest');

export const ChequeBundleRequestSchema = z
  .object({
    customerId: uuid,
    currency: CurrencySchema,
    receivedOn: PastMoneyDateSchema.optional().openapi({ description: 'The day they were handed over (default today; not later than today).' }),
    receivableIds: z.array(uuid).max(200).optional().openapi({ description: 'The client’s Owed entries (recorded by a person) the cheques pay, oldest first by date; what they leave over stays unallocated. Absent: none.' }),
    cheques: z
      .array(ChequeInputSchema.extend({ amount: AmountSchema }).strict())
      .min(1)
      .max(60)
      .openapi({ description: 'Each cheque becomes its own payment (own date, own bounce), in the order sent.' }),
    captureSource: CaptureSourceSchema.optional(),
  })
  .strict()
  .openapi('ChequeBundleRequest');

export const ChequeBundleResponseSchema = z
  .object({ bundleId: uuid, payments: z.array(PaymentSchema), cheques: z.array(ChequeSchema), next: NextStepSchema.optional().openapi({ description: 'MUT-1957: what happens next for the bundle (one receipt for the client\'s cheques), read from its first payment; always present since 1.433.0-mut1957.' }) })
  .openapi('ChequeBundleResponse');

export const ChequeChangeResponseSchema = z
  .object({
    cheque: ChequeSchema,
    paymentStatus: z.enum(['POSTED', 'REVERSED']).nullable().openapi({ description: 'Its payment after the change (RECEIVED or a bill payment); null for a direct expense.' }),
    reopenedReceivableIds: z.array(uuid).openapi({ description: 'Bounce: the Owed entries the payment had paid, open again.' }),
    owedId: uuid.nullable().openapi({ description: 'Bounce: the Owed raised for what the payment had not paid (needs a client); null otherwise.' }),
    billId: uuid.nullable().openapi({ description: 'Return of a direct expense: the bill it became (ADR-481); null otherwise.' }),
  })
  .openapi('ChequeChangeResponse');

/** MUT-2057: what a bounce records of the return. The whole body is optional: without it only the state moves. */
export const BounceChequeRequestSchema = z
  .object({
    returnedOn: IsoDateSchema.openapi({ description: 'The day the bank returned it: not in the future, not before the cheque was handed over (422 RETURN_DATE_INVALID).' }),
    returnReasonCode: z.string().min(1).max(8).openapi({ description: 'A code from `GET /v1/cheques/return-reasons`, or `OTHER` (422 RETURN_REASON_INVALID).' }),
    returnReasonNote: z.string().max(120).nullable().optional().openapi({ description: 'Required with `OTHER` (422 RETURN_NOTE_REQUIRED); at most 120 characters.' }),
    bankFee: z
      .object({
        amount: AmountSchema,
        currency: CurrencySchema,
        saveAsExpense: z.boolean().optional().openapi({ description: 'Default true: the fee becomes an expense on the return day in the category Bank fees, when the profile has one.' }),
      })
      .nullable()
      .optional(),
  })
  .openapi('BounceChequeRequest', { description: 'MUT-2057: the return of a bounced cheque.' });

export const ChequeReturnReasonsSchema = z
  .object({
    source: z.string(),
    versionDate: z.string(),
    items: z.array(z.object({ code: z.string(), labels: z.object({ ar: z.string(), en: z.string(), he: z.string() }), common: z.boolean(), hidden: z.boolean() })),
  })
  .openapi('ChequeReturnReasons', { description: 'MUT-2057: the bank’s reasons for returning a cheque in the profile’s country, as data (Israel: Bank of Israel appendix 305 section A). `common` ones are shown first; hidden ones are kept for reading old records only. `OTHER` is always allowed with a note.' });

export const ChequeTransitionQuerySchema = z.object({
  dueDate: IsoDateSchema.optional().openapi({ description: 'Return of a direct expense only: the new bill’s due date (default the return day).' }),
});

// ---- MUT-2178 (epic MUT-2175, ADR-643): the portal's two server gaps ----

export const PaperFromReceiptRequestSchema = z
  .object({
    receiptId: uuid.openapi({ description: 'A READY To-review file of this profile (an expense receipt or an outside paper waiting in the library).' }),
    kind: IssuedPaperKindSchema,
    number: z.string().trim().min(1).max(80).nullable().optional(),
    date: IsoDateSchema.nullable().optional(),
  })
  .strict()
  .openapi('PaperFromReceiptRequest');

export const LinkTargetsQuerySchema = z.object({ q: z.string().trim().max(120).optional().openapi({ description: 'Name, number or amount.' }) }).openapi('LinkTargetsQuery');
export const LinkTargetSchema = z
  .object({
    type: z.enum(['bill', 'expense', 'issued']),
    id: uuid,
    title: z.string().nullable().openapi({ description: 'The supplier or customer, or the expense title.' }),
    number: z.string().nullable().openapi({ description: 'The bill reference or the document number.' }),
    docType: IssuedDocTypeSchema.nullable(),
    date: IsoDateSchema,
    amount: AmountSchema,
    currency: CurrencySchema,
  })
  .openapi('LinkTarget');
export const LinkTargetsSchema = z
  .object({ matches: LinkTargetSchema.array().max(20), bills: LinkTargetSchema.array().max(20), expenses: LinkTargetSchema.array().max(20), issued: LinkTargetSchema.array().max(20) })
  .openapi('LinkTargets', {
    description: 'MUT-2178: where a To-review file could be linked, for the Link to… picker. `matches` is the shared matcher\'s ranking over the other three (a copy of those rows, best first); nothing links without a person\'s tap. Bills and issued documents are empty on a profile that has none. Since 1.471.0-mut2178.',
  });

// ---- MUT-2009 (epic MUT-2005, ADR-671): import customers and suppliers from a CSV or Excel file ----

const CONTACT_IMPORT_SINCE = 'Since 1.477.0-mut2005, contract 2.204.0; 404 while CONTACT_IMPORT is off.';
export const ContactImportKindSchema = z.enum(['customers', 'suppliers']).openapi('ContactImportKind');
const ContactImportFieldSchema = z.enum(['name', 'taxId', 'email', 'phone', 'address', 'contactName', 'kind', 'country', 'registrationNo']).openapi('ContactImportField');
const ContactImportMappingSchema = z.partialRecord(ContactImportFieldSchema, z.number().int().min(0).max(200)).openapi('ContactImportMapping', { description: '`{ field: columnIndex }`. customers: name (required), taxId, email, phone, address, contactName, kind, country. suppliers: name (required), registrationNo, email, phone.' });

export const ContactImportUploadSchema = z
  .object({
    file: z.any().openapi({ type: 'string', format: 'binary', description: 'A .csv or .xlsx, at most 5 MB and 2,000 rows.' }),
    kind: ContactImportKindSchema,
    sheet: z.string().max(100).optional().openapi({ description: 'An .xlsx only: the sheet\'s name or its 1-based number. Default the first.' }),
  })
  .openapi('ContactImportUpload');

export const ContactImportCreatedSchema = z
  .object({
    importId: uuid,
    rowCount: z.number().int().openapi({ description: 'Data rows (the header is not one).' }),
    columns: z.array(z.object({ index: z.number().int(), header: z.string(), sample: z.array(z.string()).max(3), suggested: ContactImportFieldSchema.nullable() })),
  })
  .openapi('ContactImportCreated', { description: `MUT-2009: the file was scanned, stored and read; the columns come with the server's suggested matching (ar, he and en header synonyms). ${CONTACT_IMPORT_SINCE}` });

export const ContactImportPreviewRequestSchema = z.object({ mapping: ContactImportMappingSchema }).openapi('ContactImportPreviewRequest');

export const ContactImportPreviewSchema = z
  .object({
    rows: z.array(
      z.object({
        rowIndex: z.number().int(),
        outcome: z.enum(['create', 'duplicate', 'duplicate_in_file', 'invalid']),
        name: z.string().optional(),
        existingId: uuid.optional().openapi({ description: 'duplicate: the record it matched.' }),
        why: z.enum(['tax_id', 'name']).optional().openapi({ description: 'duplicate: the same tax or registration number, or the same normalised name (Arabic-aware).' }),
        ofRow: z.number().int().optional().openapi({ description: 'duplicate_in_file: the earlier row it repeats.' }),
        field: ContactImportFieldSchema.optional().openapi({ description: 'invalid: the field.' }),
        reason: z.string().optional().openapi({ description: 'invalid: NAME_EMPTY, NAME_TOO_LONG, TAX_ID_INVALID, EMAIL_INVALID, COUNTRY_INVALID, KIND_INVALID, FIELD_NOT_FOR_KIND or REGISTRATION_INVALID.' }),
      }),
    ),
    counts: z.object({ create: z.number().int(), duplicate: z.number().int(), duplicate_in_file: z.number().int(), invalid: z.number().int() }),
  })
  .openapi('ContactImportPreview', { description: `MUT-2009: what each row would do. Nothing is written. ${CONTACT_IMPORT_SINCE}` });

export const ContactImportCommitRequestSchema = z
  .object({
    mapping: ContactImportMappingSchema,
    decisions: z.record(z.string().regex(/^\d+$/), z.enum(['create', 'skip', 'merge_empty_fields'])).optional().openapi({ description: 'By rowIndex. A duplicate is created only with an explicit `create` (a supplier\'s `create` on a duplicate merges: one supplier per name).' }),
  })
  .openapi('ContactImportCommitRequest');

export const ContactImportResultSchema = z
  .object({
    importId: uuid,
    counts: z.object({ created: z.number().int(), skipped: z.number().int(), merged: z.number().int(), refused: z.number().int() }),
    rows: z.array(z.object({ rowIndex: z.number().int(), result: z.enum(['created', 'skipped', 'merged', 'refused']), reason: z.string().optional(), recordId: uuid.optional() })),
    notAdded: z
      .object({
        header: z.array(z.string()).openapi({ description: 'The file\'s header row.' }),
        rows: z.array(z.object({ rowIndex: z.number().int(), result: z.enum(['skipped', 'refused']), reason: z.string().optional(), cells: z.array(z.string()).openapi({ description: 'The row\'s own cells, as in the file.' }) })),
      })
      .optional()
      .openapi({ description: 'MUT-2222: each row not added (skipped or refused) with the cells it had in the file, for "Download the rows not added". Read from the file while it is kept (24 hours after the commit), never stored: absent when every row was added or the file is gone. Never logged.' }),
  })
  .openapi('ContactImportResult', { description: `MUT-2009: the answer per row. A second commit of the same import answers this one again. ${CONTACT_IMPORT_SINCE}` });
// ---- MUT-2211 (epic MUT-2005, ADR-672): export a list as CSV or Excel ----

export const ListExportRequestSchema = z
  .object({
    list: z.enum(['income', 'expenses', 'customers', 'documents', 'suppliers']),
    format: z.enum(['csv', 'xlsx']),
    language: z.enum(['ar', 'en', 'he']).default('en').openapi({ description: 'The headers\' language; an Arabic or Hebrew XLSX is right to left.' }),
    filters: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]))
      .default({})
      .openapi({ description: 'The query the list route takes, as the screen sends it (repeatable keys as arrays). `limit`, `cursor` and `count` are ignored.' }),
  })
  .openapi('ListExportRequest');

export const ListExportStartedSchema = z
  .object({ ticket: z.string(), expiresAt: z.string().datetime(), rows: z.number().int(), filename: z.string() })
  .openapi('ListExportStarted', { description: 'MUT-2211: the file is ready for 120 seconds; `rows` are the data rows in it.' });

export const ListExportStreamRequestSchema = z.object({ ticket: z.string().min(1).max(2000) }).openapi('ListExportStreamRequest');
