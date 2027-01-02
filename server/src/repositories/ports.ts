import type { TeamInviteRef } from '../accountants/team-offer.js';
import type { CopyKind } from '../issuing/copies.js';
import type { ClearanceToWrite } from '../issuing/clearance.js';
import type { Contacts, ContactsPatch } from '../issuing/held-contacts.js';
import type { HeldLetterhead } from '../issuing/held-letterhead.js';
import type { PaperCopyRepository } from '../business-papers/copies.js';
import type { DocumentRequestRepository } from '../document-requests/records.js';
import type { OrganizationRulesFacts } from '../jurisdictions/organization.js';
import type { DocumentRequestBatchRepository } from '../document-requests/batches.js';
import type { OrganizationLineFact } from '../billing/entitlement.js';
import type { DeliveryNoteRefusal } from '../issuing/delivery-note-invoice.js';
import type { DocumentSearch } from '../accountants/document-search.js';
import type { RegularFacts } from '../regular-items/rules.js';
import type { GoalEntryKind } from '../savings-goals/plan.js';
import type { CollectionPushLogRepository } from '../collections/push.js';
import type { InquiryLabel, InquiryReason } from '../support/records.js';
import type { EntitlementRepository } from '../platform/entitlements/records.js';
import type { DueWebhook } from '../platform/webhooks/records.js';
import type { IssuedDayCloseRepository } from '../issuing/day-close-records.js';
import type { PartnerDeviceRepository } from '../platform/devices/records.js';
import type { HomeDismissalRepository } from '../home/dismissals.js';
import type { SiteAcquisition } from '../analytics/site-acquisition.js';
import type { ContactImportRecord, ImportMapping, ImportResult } from '../contact-import/types.js';
import type { PaidByRef } from '../issuing/billing-documents.js';
import type { TaxIdentityPlainValues } from '../tax-identity/plan-write.js';
import type { TaxIdentityRecord } from '../tax-identity/records.js';
import type { RankRow } from '../vendors/ranking.js';
import type { Form101Repository } from '../payroll/form101/repository.js';
import type { PayrollHoursRepository } from '../payroll/hours/records.js';
import type { OfficeEntryRepository } from '../office-writes/entries.js';
import type { SupportRepository } from '../support/records.js';
import type { ReviewRepository } from '../reviews/records.js';
import type { BooksCheckWindow } from '../books-check/window.js';
import type { AccountingExportRepository } from '../accounting-export/records.js';
import type { BackgroundJobRepository } from '../background/records.js';
import type { GeneralLedgerRepository } from '../general-ledger/records.js';
import type { BillingDetailsInput, BillingDetailsRepository } from '../billing-details/records.js';
import type { TaxIdentityRepository } from '../tax-identity/records.js';
import type { CaseEvidenceRepository, CollectionCaseRepository, CollectionPolicyRepository, CollectionSequenceRepository, CollectionStage } from '../collections/records.js';
import type { ClientRecordRepository } from '../client-records/records.js';
import type { ReceiptAiState } from '../receipts/ai/consent.js';
import type { ConsentChoice, ConsentSource } from '../consent/rules.js';
import type { ConsentSurface } from '../consent/catalog.js';
import type { MomentClass } from '../moments/catalog.js';
import type { GoalFact } from '../moments/goals.js';
import type { MomentChannel, MomentEventKind } from '../moments/budget.js';
import type { PurgeDecision } from '../accounts/purge-plan.js';
import type { ApiKeyEnvironment } from '../auth/api-key.js';
import type { KeyScope } from '../auth/scopes.js';
import type { OrganizationAddress, OrganizationAddressColumns } from '../organization-address.js';
import type { IssuerIdentityCopy } from '../business-identity/compose.js';
import type { SessionKind } from '../auth/sessions.js';
import type { TermsLocale, TermsSurface } from '../legal.js';
import type { IsoDate, IsoMonth, PaymentTerms } from '../dates.js';
import type { ContingencyOutcome, UpfrontTreatment } from '../agreements/contingency.js';
import type { PricingBasis, VatTreatment } from '../vat.js';
import type { CreditReasonCode } from '../payments/credit.js';
import type { ShareLinkPeriod } from '../share-links/period.js';
import type { ComposedDocument } from '../issuing/compose.js';
import type { DealerType, IssuedDocType, SignImageKind } from '../issuing/types.js';
import type { DocumentTypeSwitches, LearnedSignals, SwitchableDocType } from '../issuing/document-switches.js';
import type { ConsentContactKind, ConsentState } from '../issuing/consent.js';
import type { DeliveryCopy } from '../issuing/delivery.js';
import type { AcceptRefusal, ChangeRequestRefusal, QuoteRoundRow, RoundRefusal, SentQuoteState } from '../issuing/quote-rounds.js';
import type { VatPeriodKind } from '../vat-periods/types.js';
import type { MarketingAskStep } from '../prompts/marketing-email-ask.js';
import type { PromptAnswer, PromptPolicy, PromptState } from '../prompts/policy.js';
import type { ReminderPrefs, ReminderPrefsPatch } from '../reminders/prefs.js';
import type { RecapCounts } from '../billing/recap.js';
import type { LimitedPlan, LimitField, LimitsTable, NewPlanLimitChange, PlanLimitRow } from '../billing/plan-limits.js';
import type { PlanName } from '../billing/plans.js';
import type { DocumentsDueInput, DocumentsPreference, DuePaymentInput, DueReceivableInput } from '../issuing/documents-due.js';
import type { CancellationFacts, PaymentRequestFacts } from '../issuing/payment-request.js';
import type { IssuedDocumentCounts, IssuedMonthCount, StatusFilter } from '../issuing/document-states.js';
import type { IssuedSort } from '../issuing/list-filter.js';
import type { SearchRepository } from '../search/global-search.js';
import type { AmountRange, ListSearch } from '../search/list-search.js';
import type { DocumentEvent } from '../issuing/document-events.js';
import type { UsageDoor, UsageKind, UsageMeter, UsagePlan } from '../usage/kinds.js';
import type { StatusClass } from '../usage/route-buckets.js';
import type { StatementReading, StatementWindow } from '../bank-statements/types.js';
import type { ConfirmedStatementRow } from '../bank-statements/suggest.js';
import type { StatementAiSuggestions } from '../bank-statements/ai.js';
import type { SenderDisabledReason, SenderStatus } from '../receipt-email/senders.js';
import type { OwnerInviteRefusal, UnusableReason } from '../co-owner-invites.js';
import type { Confidence, Finding, FindingAction, FindingRefs, FindingStatus, Rule, RunCounts, RunStatus, RunTrigger } from '../books-check/types.js';
import type { HandoverRefusal } from '../co-owners.js';

/**
 * Storage ports for the Milestone 1 control tables.
 *
 * Mutaba3a's desktop has a repository layer that is typed as storage-agnostic
 * but implemented straight against Dexie (ADR-002, audit §2.2). The service
 * keeps the port honest from day one: every route depends on `LedgerStore`,
 * and there are two implementations — Prisma for production and an in-memory
 * one for tests — both run against the same contract test suite.
 */

/** MUT-182: an owned profile's kind. It only selects the expense-category preset; BUSINESS is not a firm or a Malafat tenant. */
export type ProfileType = 'PERSONAL' | 'BUSINESS';

/** MUT-300 (ADR-099): a member's role in a firm. Read only while the organization's firm features are on; inert elsewhere. */
export type MembershipRole = 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  defaultCurrency: string;
  timezone: string;
  /** MUT-120: the owner of a user's one personal organization; null on every firm. */
  personalOwnerUserId: string | null;
  /** MUT-182: the user who owns and controls this profile (theirs to rename and retype); null on every operator firm. Not unique. */
  ownerUserId: string | null;
  /** MUT-182: set exactly when ownerUserId is; always PERSONAL on the MUT-120 profile. */
  profileType: ProfileType | null;
  /** MUT-182: If-Match for PATCH /v1/profiles/{id}. */
  version: number;
  /** MUT-2651 (ADR-792): the named owner of a firm nobody created (firm-owner.ts). Optional: absent reads null. */
  firmOwnerUserId?: string | null;
  /** MUT-2651: false only on a firm the one-time script still has to name. Optional: absent reads true. */
  firmOwnerAuto?: boolean;
  /** MUT-594 (ADR-254 D2): members come from Malafat's sync since this instant; null = managed in MTB3A. */
  memberSyncAt: Date | null;
  /** MUT-1899 (ADR-662 d7): MTB3A owns this Malafat-synced profile's money since this instant; null = Malafat's ledger. */
  moneyOwnerMtb3aAt: Date | null;
  /**
   * MUT-307 (firm-books §5.1): a submitter's new expense waits for approval while this is on and team features are on
   * (approval.ts `initialApprovalFor`). Optional: absent reads false (a device's snapshot never carries it).
   */
  requireApproval?: boolean;
  /** MUT-312 (firm-books §9): months up to and including this one (YYYY-MM) are closed. Optional: absent reads null. */
  closedThroughMonth?: string | null;
  /** MUT-788: the business's address (four nullable columns); all null when it has none. */
  addressLine1: string | null;
  city: string | null;
  postalCode: string | null;
  addressCountry: string | null;
  /**
   * MUT-1296 (ADR-457): the business issues its invoices in another system. Only ever true on a BUSINESS profile (CHECK).
   * Optional: absent reads false (an older local snapshot never carries it), so read it `=== true`.
   */
  issuesInvoicesElsewhere?: boolean;
  /**
   * MUT-1468 (epic MUT-1402): a new bill's due date defaults to its date plus these days (0..365, CHECK). Optional:
   * absent reads BILL_TERM_DAYS_DEFAULT (30; an older local snapshot never carries it), so read it with `billTermDaysOf`.
   */
  billTermDays?: number;
  /**
   * MUT-1606 (ADR-488): customers pay this business by bank transfer; null = not asked yet (Later). Only ever set on a
   * BUSINESS profile (CHECK). Optional: absent reads null (the memory store writes it only once answered).
   */
  customersPayByTransfer?: boolean | null;
  /** MUT-2028: the VAT choice an Owed opens on (true VAT included, false Before VAT). Optional: absent reads false. */
  owedPricesIncludeVat?: boolean;
  /**
   * MUT-2136 (ADR-648): when the person last finished the categories review (setup or Get started); a type change clears
   * it. Optional: absent reads null (the memory store writes it only once set).
   */
  categoriesReviewedAt?: Date | null;
  /**
   * MUT-2855 (ADR-839): when it was made to be bought on its own bill page (`billedSeparately`). Past its owner's business
   * count it waits, read-only, for a plan of its own. Optional: absent reads null, which never waits.
   */
  billedSeparatelyAt?: Date | null;
  /**
   * MUT-959 (ADR-512): the profile owner holds the `team_access` feature. Not a column: read where the team gate is asked
   * (`withOwnerTeamAccess`) and carried on the record for the request. Absent reads false (firm.ts `teamFeaturesOn`).
   */
  ownerTeamAccess?: boolean;
  /**
   * MUT-1547 (ADR-512): when this Business profile became an accountant's office; null = not an office. Optional: absent
   * reads null (the memory store writes it only for an office; a local snapshot never carries it).
   */
  accountantOfficeAt?: Date | null;
  createdAt: Date;
  /** MUT-2773: the chosen currencies; empty or absent = never asked. */
  currencies?: string[];
}

export interface CreateOrganizationInput {
  name: string;
  slug: string;
  defaultCurrency: string;
  timezone: string;
  /** MUT-120: UniqueViolation when the user already has a personal organization. */
  personalOwnerUserId?: string | null;
}

export interface ApiKeyRecord {
  id: string;
  organizationId: string;
  /** MUT-1750 (ADR-518): the partner app this key belongs to; it binds, reads and ends only that app's connection. */
  provider: IntegrationProvider;
  name: string;
  environment: ApiKeyEnvironment;
  prefix: string;
  keyHash: string;
  scopes: KeyScope[];
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
}

export interface CreateApiKeyInput {
  organizationId: string;
  /** MUT-1750: the partner app the key is issued to. */
  provider: IntegrationProvider;
  name: string;
  environment: ApiKeyEnvironment;
  prefix: string;
  keyHash: string;
  scopes: KeyScope[];
  expiresAt: Date | null;
}

/** MUT-1881: the partner apps this core hosts (ADR-514, ADR-543). */
export type IntegrationProvider = 'MALAFAT' | 'MTHOOL' | 'SONDOK' | 'DOCS';
export type IntegrationStatus = 'CONNECTED' | 'DISCONNECTED';

export interface IntegrationRecord {
  id: string;
  organizationId: string;
  provider: IntegrationProvider;
  externalTenantId: string;
  displayName: string;
  status: IntegrationStatus;
  connectedByApiKeyId: string | null;
  connectedAt: Date;
  disconnectedAt: Date | null;
  /** MUT-593 (ADR-254 D10): the operator's per-firm switch for delegated access; null = off. */
  delegationEnabledAt: Date | null;
  delegationEnabledBy: string | null;
  /** MUT-726 (ADR-513 d5): the Malafat origins a Tax Authority connect started from Malafat may return to; set by the operator. */
  returnHosts: string[];
}

export interface ConnectIntegrationInput {
  organizationId: string;
  provider: IntegrationProvider;
  externalTenantId: string;
  displayName: string;
  /** Null when the operator connects the profile (MUT-1881). */
  connectedByApiKeyId: string | null;
  at: Date;
}

/** USER (MUT-38): a signed-in person acting through a session; actorId is the user id. */
export type AuditActorType = 'API_KEY' | 'ADMIN' | 'SYSTEM' | 'USER' | 'GUEST_LINK' | 'DEVICE';

/**
 * A value Postgres' `jsonb` stores as given (MUT-100, eng re-review R9). Audit
 * metadata is typed with it so a `bigint` or a `Date` — which the memory store
 * keeps and Prisma cannot serialize — is a compile error in every caller,
 * not a production 500 after the write it describes. Money goes in as
 * `formatMoney` strings, as every audit payload already does.
 */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

export interface AuditEventInput {
  organizationId: string;
  actorType: AuditActorType;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata?: JsonObject;
  requestId: string | null;
}

export interface AuditEventRecord extends AuditEventInput {
  id: string;
  createdAt: Date;
}

/** MUT-2824: a stored `clientRequestKey`, whole, or by the half that names the key and not the details (idempotency.ts). */
export type RequestKeyMatch = string | { prefix: string };

export type IdempotencyStatus = 'PENDING' | 'COMPLETED' | 'FAILED';

export interface IdempotencyRecord {
  organizationId: string;
  key: string;
  operation: string;
  fingerprint: string;
  status: IdempotencyStatus;
  responseStatus: number | null;
  responseBody: unknown;
  createdAt: Date;
  completedAt: Date | null;
}

/**
 * Outcome of claiming an idempotency key.
 *  - new:         the caller owns the key and must run the operation
 *  - replay:      same key, same fingerprint, finished — return the stored outcome
 *  - in_progress: same key, same fingerprint, not finished — another request is running it
 *  - mismatch:    same key, different fingerprint — reject (plan §14.2)
 */
export type IdempotencyClaim =
  | { kind: 'new' }
  | { kind: 'replay'; record: IdempotencyRecord }
  | { kind: 'in_progress' }
  | { kind: 'mismatch' };

/** MUT-182: a profile a signed-in user creates for themselves (POST /v1/profiles). Standalone: never keyed, bound or shared. */
export interface CreateOwnedOrganizationInput {
  name: string;
  slug: string;
  defaultCurrency: string;
  timezone: string;
  profileType: ProfileType;
  /** MUT-788: a BUSINESS profile's address, from signup; absent or null leaves the columns null. */
  address?: OrganizationAddress | null;
  /** MUT-1296: "We issue invoices in another system", chosen at signup; BUSINESS only (the route refuses it elsewhere). */
  issuesInvoicesElsewhere?: boolean;
  /** MUT-1606 (ADR-488): customers pay by transfer, answered at signup; BUSINESS only (the route refuses it elsewhere). */
  customersPayByTransfer?: boolean | null;
  /** MUT-1606 (ADR-488): the printed receiving account, created with the profile in its own transaction (checked by the route). */
  transferAccount?: Omit<CreatePaymentAccountInput, 'organizationId'> | null;
  /** MUT-2420 (ADR-785): the business's billing details, confirmed as it is made, in its own transaction; BUSINESS only. */
  billingDetails?: BillingDetailsInput | null;
  /** MUT-2773: the chosen currencies, already normalised; BUSINESS only. */
  currencies?: string[];
  /** MUT-2855: made to be bought on its own bill page; kept as `billedSeparatelyAt`. */
  billedSeparately?: boolean;
  at: Date;
}

/**
 * MUT-182 (qa-reconcile D3): who is acting, for the audit rows createOwned and
 * updateOwned write inside their own transaction — so a profile, or a type
 * change, never commits without its record, and a failed audit can never
 * turn a client's retry into a second profile.
 */
export interface OwnedProfileAudit {
  actorId: string;
  requestId: string | null;
}

export interface UpdateOwnedProfileAudit extends OwnedProfileAudit {
  /** The request body's keys, for `organization.updated`. */
  fields: string[];
  /** The preset a type change seeds, for `organization.type_changed` and `expense_category.seeded`; null without a type change. */
  preset: { name: string; locale: string } | null;
}

export type CreateOwnedOrganizationResult =
  | { kind: 'created'; organization: Organization; membership: MembershipRecord }
  /** The user already owns `count` profiles, the cap or more; nothing was written. */
  | { kind: 'limit'; count: number };

/** Absent key = unchanged. A `profileType` equal to the current one changes nothing about the categories. */
export interface UpdateOwnedOrganizationPatch {
  name?: string;
  defaultCurrency?: string;
  /** MUT-2773: the chosen currencies; the store keeps the default among them. BUSINESS only (`not_business` otherwise). */
  currencies?: string[];
  profileType?: ProfileType;
  /** MUT-1296: true only on a profile that is (or becomes) BUSINESS (`not_business` otherwise). A change to PERSONAL writes false. */
  issuesInvoicesElsewhere?: boolean;
  /** MUT-1468: 0..365 (the route checks the range), only on a profile that is (or stays) BUSINESS (`not_business` otherwise). */
  billTermDays?: number;
  /** MUT-1606: true/false only on a profile that is (or stays) BUSINESS (`not_business` otherwise); null = not asked. A change to PERSONAL writes null. */
  customersPayByTransfer?: boolean | null;
  /** MUT-2028: only on a profile that is (or stays) BUSINESS (`not_business` otherwise). */
  owedPricesIncludeVat?: boolean;
  /** MUT-1962 (ADR-554, ONE_BUSINESS_IDENTITY): the business's address, only on a profile that is (or stays) BUSINESS (`not_business` otherwise). */
  address?: OrganizationAddressColumns;
}

/** What a type change does to a profile's expenses and categories (MUT-182: it replaces the categories). */
export interface ProfileTypeChange {
  /** Live (not deleted) expenses that had a category and are left uncategorized. */
  uncategorizedExpenses: number;
  /** Every category the profile had, custom and archived ones included. */
  deletedCategories: number;
}

/** MUT-300: who a firm-switch write is attributed to. The owner's request is a USER row; an operator's change is ADMIN with no actor id. */
export interface FirmAudit {
  actorId: string | null;
  requestId: string | null;
}

/**
 * MUT-960: the admin team switch (scripts and QA seeds; ADR-512 retired the firm flag). Enable names the owners of an
 * operator firm; on an owned profile they're ignored and its owner is the OWNER (eng review D4).
 */
export type SetTeamInput = { enabled: true; ownerUserIds: string[] } | { enabled: false };

export type SetTeamResult =
  /** `changed: false` when the organization was already in the asked state: nothing written, no audit row. */
  | { kind: 'updated'; organization: Organization; changed: boolean }
  | { kind: 'not_found' }
  /** The built-in personal profile never takes a team. */
  | { kind: 'personal_profile' }
  /** An owned profile typed PERSONAL: teams are for Business profiles. */
  | { kind: 'not_business' }
  /** An operator firm with no owner named. */
  | { kind: 'owners_required' }
  /** Named owners who aren't members of the organization. */
  | { kind: 'not_a_member'; userIds: string[] };

export type UpdateOwnedOrganizationResult =
  | { kind: 'updated'; record: Organization; typeChange: ProfileTypeChange | null }
  | { kind: 'stale'; record: Organization }
  /** MUT-373: a profile with more than one owner stays BUSINESS (checked under the row lock, outside voice OV3). */
  | { kind: 'co_owned' }
  /** MUT-1280: open books keep the default currency they opened in and (MUT-1282) the profile a business (checked under the row lock). */
  | { kind: 'ledger_locked'; field: 'defaultCurrency' | 'profileType' }
  /** MUT-1296: `issuesInvoicesElsewhere: true` on a profile that is not, or would not stay, BUSINESS; nothing was written. */
  | { kind: 'not_business' }
  /** No such profile, or not owned by this user (an operator firm included). */
  | { kind: 'not_found' };

export interface OrganizationRepository {
  create(input: CreateOrganizationInput): Promise<Organization>;
  /** MUT-1899 (ADR-662 d7): the operator's switch, with its audit rows in the same transaction; null for an unknown organization. */
  setMoneyOwnerMtb3a(input: { id: string; enabled: boolean; at: Date; audit: AuditEventInput[] }): Promise<Organization | null>;
  getById(id: string): Promise<Organization | null>;
  /** MUT-861: many organizations in one read (a job's batch); ids that match nothing are absent. */
  getByIds(ids: readonly string[]): Promise<Organization[]>;
  getBySlug(slug: string): Promise<Organization | null>;
  /** Every organization, oldest first (M5 reconcile script). */
  list(): Promise<Organization[]>;
  /**
   * MUT-182: the profile and its owner's membership, in one transaction that
   * counts the user's owned profiles (MUT-120's included) under a lock on the
   * user's row, so two concurrent creates can never both pass `cap`. The cap
   * guards creation only: post-roll's personal-profile backfill for a legacy
   * user with none (MUT-120) does not consult it, so such a user can end one
   * over (accepted; the backfill is a one-time repair).
   */
  createOwned(ownerUserId: string, input: CreateOwnedOrganizationInput, cap: number, audit: OwnedProfileAudit): Promise<CreateOwnedOrganizationResult>;
  /** Profiles the user owns: `ownerUserId`, or a MUT-120 profile the old revision wrote before post-roll stamped it (qa-reconcile D1). */
  countOwnedBy(userId: string): Promise<number>;
  /** MUT-1363: the profiles the user created (`profileOwnerOf`), oldest first. A person owns a handful at most (MAX_OWNED_PROFILES). */
  listOwnedBy(userId: string): Promise<Organization[]>;
  /** MAL-2041: a Malafat firm's main name, sent by Malafat. Only a firm with `memberSyncAt`; the same name writes nothing. */
  renameMalafatFirm(id: string, name: string, at: Date, audit: AuditEventInput[]): Promise<{ kind: 'renamed' | 'unchanged' | 'not_found' }>;
  /**
   * MUT-182 (eng review D4): the one versioned write behind PATCH
   * /v1/profiles/{id}. In one transaction, holding the organization's row
   * (D3): the version check, the field changes, and — when `profileType`
   * changes — every expense's category cleared, every category deleted and
   * `preset` inserted. One version bump. Throws when asked to make the
   * MUT-120 profile anything but PERSONAL (a CHECK constraint in Postgres).
   * A MUT-120 profile the old revision wrote without an owner (qa-reconcile
   * D1) is owned through `personalOwnerUserId` and gets stamped on its first
   * update. Audit rows go in the same transaction (D3); a type change's row
   * lists the removed categories and each expense's lost category (D4).
   */
  updateOwned(
    id: string,
    /** MUT-373: the profile's creator or one of its co-owners (ownsProfile, in the query). */
    ownerUserId: string,
    expectedVersion: number,
    patch: UpdateOwnedOrganizationPatch,
    preset: readonly ExpenseCategoryInput[] | null,
    at: Date,
    audit: UpdateOwnedProfileAudit,
    /** MUT-1962 (ADR-554): the owners' copy written onto the issuer details in the same transaction (when they exist). */
    issuerCopy?: IssuerIdentityCopy,
  ): Promise<UpdateOwnedOrganizationResult>;
  /** What a type change would do right now (the preview). */
  typeChangeImpact(id: string): Promise<ProfileTypeChange>;
  /**
   * MUT-960 (admin, scripts and QA seeds): turns a profile's team on or off, under the row lock, audited `firm.enabled` /
   * `firm.disabled` in the same transaction. On an owned Business profile the owner's `team_access` is granted or
   * revoked (unchanged when it already is); enabling rewrites every member's role: the owner and its co-owners
   * (MUT-373), or the named owners of an operator firm, OWNER; everyone else BOOKKEEPER. An operator firm always has
   * its team (firm.ts `teamFeaturesOn`), so disabling one changes nothing.
   */
  setTeam(id: string, input: SetTeamInput, at: Date, audit: FirmAudit): Promise<SetTeamResult>;
  /**
   * MUT-307 (firm-books §5.1, §5.3): an owner turns approval on or off, under the row lock, audited
   * `firm.approval_changed` in the same transaction. Unchanged = no write and no audit row. Never touches an expense:
   * turning it off leaves PENDING rows pending. No version bump (not a profile field edit; the owner's open forms keep
   * their If-Match).
   */
  setRequireApproval(id: string, requireApproval: boolean, at: Date, audit: FirmAudit): Promise<{ kind: 'updated'; organization: Organization; changed: boolean } | { kind: 'not_found' }>;
  /**
   * MUT-312 (firm-books §9.1, DR10): close `month` under the row lock (an UPDATE, so it waits for in-flight expense
   * writes holding FOR SHARE). `expectedThrough` is the watermark the route checked the month against: a different
   * one (another close or a reopen committed meanwhile) answers `moved`. Refused while the month has PENDING expenses
   * (`pending`, ids ≤ 50). Audited `period.closed` in the same transaction.
   */
  closeMonth(id: string, month: string, expectedThrough: string | null, at: Date, audit: FirmAudit): Promise<CloseMonthResult>;
  /**
   * MUT-312 (§9.1): an owner reopens the latest closed month (`month` must equal the watermark, else `not_latest`),
   * lowering the watermark by one, audited `period.reopened` with the reason, in one transaction.
   */
  reopenMonth(id: string, month: string, reason: string, at: Date, audit: FirmAudit): Promise<ReopenMonthResult>;
}

/** MUT-312: what a close answers. */
export type CloseMonthResult =
  | { kind: 'closed'; organization: Organization }
  | { kind: 'pending'; count: number; ids: string[] }
  | { kind: 'moved'; closedThrough: string | null }
  | { kind: 'not_found' };

/** MUT-312: what a reopen answers. */
export type ReopenMonthResult = { kind: 'reopened'; organization: Organization } | { kind: 'not_latest'; closedThrough: string | null } | /** MUT-1285: the books' year is closed; it reopens first. */ { kind: 'year_closed'; year: number } | { kind: 'not_found' };

export interface ApiKeyRepository {
  create(input: CreateApiKeyInput): Promise<ApiKeyRecord>;
  findByPrefix(prefix: string): Promise<ApiKeyRecord | null>;
  getById(id: string): Promise<ApiKeyRecord | null>;
  listByOrganization(organizationId: string): Promise<ApiKeyRecord[]>;
  touchLastUsed(id: string, at: Date): Promise<void>;
  revoke(id: string, reason: string, at: Date): Promise<ApiKeyRecord | null>;
}

export interface IntegrationRepository {
  findByOrganizationAndProvider(organizationId: string, provider: IntegrationProvider): Promise<IntegrationRecord | null>;
  /** MUT-861: the provider's integrations of many organizations in one read (a job's batch). */
  listByOrganizationsAndProvider(organizationIds: readonly string[], provider: IntegrationProvider): Promise<IntegrationRecord[]>;
  findByProviderAndTenant(provider: IntegrationProvider, externalTenantId: string): Promise<IntegrationRecord | null>;
  listByOrganization(organizationId: string): Promise<IntegrationRecord[]>;
  /** Creates, or re-connects a DISCONNECTED row for the same (organization, provider) keeping its id. */
  connect(input: ConnectIntegrationInput): Promise<IntegrationRecord>;
  /** MUT-593 (ADR-254 §4.7): also ends every live delegated grant for the tenant, in the same transaction. */
  disconnect(id: string, at: Date): Promise<IntegrationRecord | null>;
  /**
   * MUT-593 (ADR-254 D10): the operator's per-firm switch, with `audit` in the same transaction. Turning it off also
   * ends every live delegated grant for the tenant (reason `delegation_disabled`), so turning it on again revives none.
   */
  setDelegation(input: { id: string; enabled: boolean; by: string | null; at: Date; audit: AuditEventInput[] }): Promise<{ integration: IntegrationRecord; grantsRevoked: number } | null>;
  /** MUT-726: the operator sets the origins a Tax Authority connect from Malafat may return to, with `audit`. */
  setReturnHosts(input: { id: string; hosts: string[]; at: Date; audit: AuditEventInput[] }): Promise<IntegrationRecord | null>;
  /** MUT-1883: Malafat's "Fix in Malafat" link templates kept on the profile's connection to `provider`; null = none. */
  fixLinksOf(organizationId: string, provider: IntegrationProvider): Promise<FixLinkTemplates | null>;
  /** MUT-1883: the import script keeps a pack's link templates on the connection before it deletes the pack. */
  setFixLinks(input: { id: string; links: FixLinkTemplates; at: Date }): Promise<boolean>;
  /** MUT-2612: the provider's address template of one matter; null = none sent. */
  matterLinkOf(organizationId: string, provider: IntegrationProvider): Promise<string | null>;
  setMatterLink(input: { organizationId: string; id: string; template: string | null; at: Date }): Promise<boolean>;
}

/** MUT-1740: Malafat's link templates for "Fix in Malafat": https URLs with `{tab}` and `{field}` filled in. */
export interface FixLinkTemplates {
  brand: string;
  invoicing: string;
}

// ---- MUT-1738 (ADR-513 d3): Malafat's step-up keys and spent assertion ids ------------------------------------

/** A public EC P-256 key Malafat signs its step-up assertions with. Public only: never a `d`. */
export interface StepUpKeyRecord {
  id: string;
  integrationId: string;
  kid: string;
  jwk: JsonObject;
  createdAt: Date;
  /** Null = the active key; else it verifies until then (24 h after the next key was registered). */
  retiredAt: Date | null;
}

export interface StepUpRepository {
  /**
   * Registers `kid` for the integration, retiring every other active key at `retiresAt`, with `audit` in the same
   * transaction. The same kid with the same key again is `unchanged`; the same kid with another key is `kid_taken`.
   */
  putKey(input: { integrationId: string; kid: string; jwk: JsonObject; at: Date; retiresAt: Date; audit: AuditEventInput[] }): Promise<{ kind: 'created' | 'unchanged'; key: StepUpKeyRecord } | { kind: 'kid_taken' }>;
  /** The keys that still verify at `now`: the active one and those retired after `now`. */
  usableKeys(integrationId: string, now: Date): Promise<StepUpKeyRecord[]>;
  /** Spends an assertion id once; false when it was spent before (a replay). Drops the integration's expired ids. */
  claimJti(input: { integrationId: string; jti: string; expiresAt: Date; now: Date }): Promise<boolean>;
}

// ---- MUT-594/595: Malafat seats (ADR-254 D2, D3, D4, D7) ------------------------------------------------------

/** A person's role in Malafat, as its member sync and userinfo name it. */
export type MalafatRole = 'PARTNER' | 'BOOKKEEPER' | 'OFFICE_ADMIN' | 'ASSOCIATE' | 'INTERN';

export interface ExternalIdentityRecord {
  id: string;
  provider: IntegrationProvider;
  tenantId: string;
  /** The Malafat user id: stable, never the email. */
  subject: string;
  /** The tenant's firm; null while the tenant isn't bound to MTB3A (a sign-in link only, MUT-595). */
  organizationId: string | null;
  email: string;
  malafatRole: MalafatRole;
  /** Null = a pending seat, until the person's first Sign in with Malafat links it (never by email, D4). */
  userId: string | null;
  linkedAt: Date | null;
  /** Set when Malafat's sync stops listing the person; cleared if it lists them again. */
  removedAt: Date | null;
  /** MUT-2375: held while the seat is pending; dropped when the seat is linked (to any account) or removed. */
  marketingEmail: HeldMarketingEmail | null;
  createdAt: Date;
  updatedAt: Date;
}

/** MUT-2375 (ADR-728): what Malafat's screen recorded about a pending person's marketing_email, until their account is made. */
export interface HeldMarketingEmail {
  on: boolean;
  askedAt: Date;
  /** The Malafat user who asked. */
  bySubject: string;
}

export interface MemberSyncInput {
  organizationId: string;
  tenantId: string;
  /** MUT-2375: `marketingEmail` is held on a pending seat only; absent leaves what is held. */
  members: ReadonlyArray<{ subject: string; email: string; role: MalafatRole; marketingEmail?: HeldMarketingEmail | undefined }>;
  at: Date;
  /** One summary row, written with the sync. */
  audit: AuditEventInput[];
  /** Who a re-role is attributed to; each linked person whose membership role changes gets one `membership.role_changed` row (MUT-724). */
  roleAudit?: Pick<AuditEventInput, 'actorType' | 'actorId' | 'requestId'>;
}

export interface MemberSyncResult {
  /** Seats new to the firm, or listed again after a removal. */
  added: number;
  /** Listed seats whose Malafat role changed. */
  changed: number;
  /** Seats Malafat no longer lists: their memberships and delegated grants for the tenant end in the same transaction (DF3). */
  removed: number;
  /** Listed seats no account has claimed yet (D7). */
  pending: number;
}

export interface ExternalIdentityRepository {
  /**
   * MUT-594: one transaction. Upserts every listed seat; a linked seat's membership is created or re-roled by D3;
   * an active seat Malafat no longer lists is marked removed, its membership deleted and its person's delegated grants
   * for the tenant revoked (`member_removed`). Memberships with no seat (made in MTB3A before the first sync) are left
   * alone: they can't be matched to a Malafat person without that person's own sign-in (D4). Marks the organization
   * `memberSyncAt` on the first sync.
   */
  syncMembers(input: MemberSyncInput): Promise<MemberSyncResult>;
  findBySubject(provider: IntegrationProvider, tenantId: string, subject: string): Promise<ExternalIdentityRecord | null>;
  listByUser(userId: string): Promise<ExternalIdentityRecord[]>;
  /** MUT-596: a firm's seats Malafat lists now (removed ones left out), for its read-only members list. */
  listByOrganization(organizationId: string): Promise<ExternalIdentityRecord[]>;
  /**
   * MUT-594/595 (D7): links an unclaimed, unremoved seat to `userId` and makes their membership (D3 role) in one
   * conditional write, so two first sign-ins claim it once. `claimed: false` = already linked (to anyone), removed,
   * or unknown; nothing written. `audit` is written only on a claim.
   */
  claim(input: { provider: IntegrationProvider; tenantId: string; subject: string; userId: string; at: Date; audit: AuditEventInput[] }): Promise<{ claimed: boolean; identity: ExternalIdentityRecord | null }>;
  /**
   * MUT-595 (D4): links the Malafat person to `userId` at consent: claims their pending seat (and its membership), or
   * records a link for a tenant whose members MTB3A doesn't hold yet (`organizationId` null, or the bound firm's). Already
   * this account's: `linked`, nothing changed. Another account's: `elsewhere` (409 IDENTITY_LINKED_ELSEWHERE).
   */
  link(input: { provider: IntegrationProvider; tenantId: string; subject: string; userId: string; email: string; malafatRole: MalafatRole; organizationId: string | null; /** MUT-2856: this firm's owners give its money rights (`roleFromSeat`). */ rightsGiven?: boolean; at: Date; audit: AuditEventInput[] }): Promise<LinkIdentityResult>;
}

// ---- MUT-595: Sign in with Malafat (ADR-254 D1, D4, D8) ------------------------------------------------------

/** What Malafat's userinfo says about the person signing in. */
export interface MalafatSignInFacts {
  subject: string;
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  role: MalafatRole;
  email: string;
  name: string | null;
  locale: string | null;
}

/**
 * MUT-618 (ADR-256 D3): an emailed sign-in code. One row per ask, for every address asked for, real or not, so the
 * verify answers (wrong / expired / too many tries) are the same whether or not an account exists. Only the digest is
 * kept. `userId` is the account the code was issued for (null for an address with none, or one that gets no mail).
 */
export interface SignInCodeRecord {
  id: string;
  email: string;
  userId: string | null;
  createdAt: Date;
  expiresAt: Date;
  attempts: number;
}

/** What one try at a code did. `wrong` spent a try; `exhausted` was the last one and the code is dead. */
export type SignInCodeAttempt =
  | { kind: 'none' }
  | { kind: 'matched'; userId: string | null }
  | { kind: 'wrong'; triesLeft: number }
  | { kind: 'exhausted' };

export interface SignInCodeRepository {
  /** Issues a code for `email`, cancelling any live one for it first (a resend replaces the older code, AC3). */
  issue(input: { email: string; userId: string | null; codeDigest: string; at: Date; expiresAt: Date }): Promise<SignInCodeRecord>;
  /**
   * One try at the newest live code for `email`: unused, uncancelled, unexpired. A match uses it (once, under races);
   * a miss spends a try, and the try that reaches `maxAttempts` cancels it.
   */
  attempt(input: { email: string; codeDigest: string; at: Date; maxAttempts: number }): Promise<SignInCodeAttempt>;
  /** Deletes codes that expired before `before`; returns how many. */
  prune(before: Date): Promise<number>;
}

// --- MUT-710 (ADR-274): two-step sign-in ---------------------------------------------------------------------------

export type TwoFactorMethod = 'totp' | 'email';
export type TwoFactorPurpose = 'sign_in' | 'enrol' | 'reset' | 'manage' | 'link';

export interface TwoFactorRecord {
  userId: string;
  method: TwoFactorMethod;
  totpSecretSealed: string | null;
  lastUsedStep: number | null;
  failures: number;
  failuresSince: Date | null;
  lockedUntil: Date | null;
  enabledAt: Date;
  updatedAt: Date;
}

/** The first step a sign-in challenge carries to its session and audit (sign-in.ts SignInAudit). */
export interface TwoFactorFirstStep {
  method: 'password' | 'passkey' | 'malafat' | 'email-code' | 'identity';
  passkeyId?: string;
  /** BAR-77: the Barmajiyat sign-in came from a passkey; only for analytics. */
  identityPasskey?: true;
  /** MUT-1753 (ADR-782): a Barmajiyat account waiting to be connected: written with the session, once this step passes. */
  identityLink?: PendingIdentityLink;
}

export interface TwoFactorChallengeRecord {
  id: string;
  userId: string;
  tokenDigest: string;
  purpose: TwoFactorPurpose;
  method: TwoFactorMethod;
  sessionKind: SessionKind | null;
  firstStep: TwoFactorFirstStep | null;
  passwordChangedAt: Date | null;
  linkId: string | null;
  pendingSecretSealed: string | null;
  codeDigest: string | null;
  codeSentAt: Date | null;
  codesSent: number;
  attempts: number;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
}

export interface CreateTwoFactorChallengeInput {
  userId: string;
  tokenDigest: string;
  purpose: TwoFactorPurpose;
  method: TwoFactorMethod;
  sessionKind?: SessionKind;
  firstStep?: TwoFactorFirstStep;
  passwordChangedAt?: Date;
  linkId?: string;
  pendingSecretSealed?: string;
  at: Date;
  expiresAt: Date;
}

export interface EnableTwoFactorInput {
  userId: string;
  method: TwoFactorMethod;
  totpSecretSealed: string | null;
  /** The step the confirming code used, so it can't be used again. */
  lastUsedStep: number | null;
  recoveryDigests: string[];
  at: Date;
  /** The session that turned it on: stamped twoFactorAt and kept; every other live session of the person is revoked. */
  keepSessionId: string | null;
  audit: AuditEventInput[];
}

/**
 * MUT-710: every counter moves by a conditional update (review 2), so parallel requests can't win extra guesses or
 * reuse a code. Challenges are looked up by their token's digest and are live only while unconsumed and unexpired.
 */
export interface TwoFactorRepository {
  get(userId: string): Promise<TwoFactorRecord | null>;
  /**
   * Turns it on (or switches method), replacing any earlier row and recovery codes, under the person's row lock.
   * Returns how many other sessions were signed out.
   */
  enable(input: EnableTwoFactorInput): Promise<{ revokedSessions: number }>;
  /** Turns it off: deletes the row, the recovery codes and live challenges. False when it was already off. */
  disable(userId: string, at: Date, audit: AuditEventInput[]): Promise<boolean>;
  /** D4: records a TOTP step only if it is after the last one used; false = already used (replay or a lost race). */
  recordStep(userId: string, step: number, at: Date): Promise<boolean>;
  /**
   * D3 (review 2): reserves one second-step try before the code is checked, under the person's row lock, so parallel
   * tries can't slip past the lock. Counts within the window; the try that reaches `lockAfter` sets lockedUntil and
   * restarts the count (`lockedUntil` returned: this try set it). While locked, or with two-step sign-in off, nothing
   * is counted and `allowed` is false (`lockedUntil` = the lock's end, or null when off). A right code then calls
   * clearFailures, which also lifts a lock its own reservation set.
   */
  reserveTry(userId: string, at: Date, policy: { lockAfter: number; windowMs: number; lockMs: number }): Promise<{ allowed: boolean; lockedUntil: Date | null }>;
  clearFailures(userId: string): Promise<void>;
  replaceRecoveryCodes(userId: string, digests: string[], at: Date, audit: AuditEventInput[]): Promise<void>;
  /** Uses one unused code; false when no unused code has this digest. Returns the codes left on success. */
  useRecoveryCode(userId: string, digest: string, at: Date): Promise<{ used: boolean; left: number }>;
  recoveryCodesLeft(userId: string): Promise<number>;
  /** MUT-838: every stored authenticator secret, sealed, for the re-seal job (never read by a route). */
  listTotpSecrets(): Promise<Array<{ userId: string; sealed: string }>>;
  /** MUT-838: swaps one person's sealed secret for the same secret sealed under a newer key, only while it is still `from`. */
  resealTotp(userId: string, from: string, to: string): Promise<boolean>;
  createChallenge(input: CreateTwoFactorChallengeInput): Promise<TwoFactorChallengeRecord>;
  /** The live challenge with this token digest, else null. */
  findChallenge(tokenDigest: string, at: Date): Promise<TwoFactorChallengeRecord | null>;
  /** Spends one try while attempts < max and the challenge is live; false when none is left. Returns tries left. */
  spendAttempt(id: string, at: Date, maxAttempts: number): Promise<{ spent: boolean; triesLeft: number }>;
  /** Single use: true for exactly one caller. */
  consumeChallenge(id: string, at: Date): Promise<boolean>;
  /** D5: stores a newly mailed code's digest if the last one went out at least `minGapMs` ago and fewer than `maxCodes` were sent. */
  recordCodeSent(id: string, codeDigest: string, at: Date, limits: { minGapMs: number; maxCodes: number }): Promise<boolean>;
  /** Deletes challenges that expired before `before`. */
  pruneChallenges(before: Date): Promise<number>;
  /**
   * D8/D10: true when the person owns a profile (creator, co-owner or a Malafat firm's partner, as `ownsProfile`) that
   * has issuer details or a Tax Authority connection; then two-step sign-in can't be turned off.
   */
  ownsIssuingProfile(userId: string): Promise<boolean>;
  /**
   * MUT-1151 (ADR-420, MUT-710 d): the people who own an issuing profile (as `ownsIssuingProfile`) and have two-step
   * sign-in off: the operator's list before TWO_FACTOR_ISSUING_GATE_ENABLED goes on. Sorted by email.
   */
  issuingOwnersWithoutTwoFactor(): Promise<Array<{ userId: string; email: string }>>;
}

// ---- MUT-1151 (ADR-420): attack alerts and the incident register -----------------------------------------------

export type SecurityAlertKind =
  | 'locked_out'
  | 'two_factor_failed'
  | 'new_device'
  | 'two_factor_off'
  | 'two_factor_reset'
  | 'tax_authority_connected'
  | 'tax_authority_disconnected'
  | 'tax_authority_refresh_refused'
  /** MUT-2584: a Barmajiyat account was connected to this account. */
  | 'identity_linked';

export interface SecurityAlertRecord {
  id: string;
  userId: string;
  kind: SecurityAlertKind;
  profileId: string | null;
  /** What the line shows: the device's label, the profile's name. Never an address, code or token. */
  details: { device?: string; profileName?: string };
  createdAt: Date;
  mailedAt: Date | null;
  seenAt: Date | null;
}

export type SecurityIncidentSeverity = 'low' | 'medium' | 'high';

export interface SecurityIncidentRecord {
  id: string;
  kind: string;
  severity: SecurityIncidentSeverity;
  dedupeKey: string;
  subjectUserId: string | null;
  profileId: string | null;
  details: JsonObject;
  openedAt: Date;
  closedAt: Date | null;
  closedNote: string | null;
}

export interface OpenSecurityIncidentInput {
  kind: string;
  severity: SecurityIncidentSeverity;
  /** Kind + subject + window: a second open with the same key is a no-op. */
  dedupeKey: string;
  subjectUserId?: string | null;
  profileId?: string | null;
  details: JsonObject;
  at: Date;
}

/**
 * MUT-1151 (ADR-420): what the attack detector keeps. Server-only (the detector runs beneath the guard, like sign-in);
 * the person reads and dismisses their own alerts (sessionOnly), the operator reads and closes incidents.
 */
export interface SecurityRepository {
  /**
   * Records a sign-in from this device digest: 'first' when the person had no device at all (the first sign-in ever
   * stays quiet), 'new' when the digest is new to an account that had others, 'known' otherwise (lastSeenAt moves).
   */
  recordDevice(userId: string, deviceDigest: string, at: Date): Promise<'first' | 'new' | 'known'>;
  /** Adds one failure to the (scope, key, window) counter and returns the count after it. Atomic across instances. */
  countFailure(scope: 'ip' | 'site' | 'callback', key: string, windowStart: Date): Promise<number>;
  addAlert(input: { userId: string; kind: SecurityAlertKind; profileId: string | null; details: SecurityAlertRecord['details']; at: Date }): Promise<SecurityAlertRecord>;
  /** True when an alert of this kind about this profile (null: about the account) was mailed to the person at or after `since`. */
  mailedSince(userId: string, kind: SecurityAlertKind, profileId: string | null, since: Date): Promise<boolean>;
  markMailed(id: string, at: Date): Promise<void>;
  /** The person's unseen alerts, newest first. */
  unseenAlerts(userId: string, limit: number): Promise<SecurityAlertRecord[]>;
  /** Marks every unseen alert created at or before `through` seen. Returns how many. */
  markSeen(userId: string, through: Date, at: Date): Promise<number>;
  /** Opens an incident unless one with the same dedupe key exists. */
  openIncident(input: OpenSecurityIncidentInput): Promise<{ incident: SecurityIncidentRecord; created: boolean }>;
  /** Newest first. `open`: only those not closed. */
  listIncidents(filter: { open?: boolean; limit: number }): Promise<SecurityIncidentRecord[]>;
  /** Closes an open incident; null when it doesn't exist, the record as it stands when already closed. */
  closeIncident(id: string, note: string, at: Date): Promise<SecurityIncidentRecord | null>;
  /** Hourly: failure windows before `windowsBefore`, alerts seen before `seenBefore`, devices not seen since `devicesBefore`. */
  prune(cutoffs: { windowsBefore: Date; seenBefore: Date; devicesBefore: Date }): Promise<void>;
}

export type MalafatSignInOutcome = 'signed_in' | 'needs_consent' | 'needs_link';

export interface MalafatSignInRecord {
  id: string;
  /** MUT-596: the state's digest; a web exchange must come from the browser holding that state (login-CSRF binding). */
  stateDigest: string;
  tenantSlug: string;
  client: 'web' | 'app';
  codeVerifier: string;
  appChallenge: string | null;
  createdAt: Date;
  expiresAt: Date;
  callbackAt: Date | null;
  facts: MalafatSignInFacts | null;
  outcome: MalafatSignInOutcome | null;
  userId: string | null;
  resultExpiresAt: Date | null;
  resultUsedAt: Date | null;
  ticketExpiresAt: Date | null;
  linkProvenAt: Date | null;
  /** MUT-835: the second step the link's proof passed; null when the account had two-step sign-in off then. */
  linkSecondStep: 'totp' | 'email' | 'recovery_code' | null;
  completedAt: Date | null;
}

/** Each step is a conditional claim on one row, so a state, a result code or a ticket works once. */
/** BAR-38 (ADR-711 d5): an MTB3A person's Barmajiyat Identity account. */
export type IdentityProof = 'PASSWORD' | 'EMAIL' | 'OPERATOR';
export interface BarmajiyatIdentityRecord {
  id: string;
  uid: string;
  userId: string;
  proof: IdentityProof;
  linkedAt: Date;
  /** MUT-1784: that account's verified address at its last sign-in here; null until one is seen. */
  email: string | null;
}
/** MUT-1753 (ADR-782): a proved connection not written yet. It is saved with the session or the account it belongs to. */
export type PendingIdentityLink = {
  uid: string;
  proof: IdentityProof;
};
/** BAR-46: what MTB3A knows of a business's team in the Team service (see `scripts/team-backfill/reconcile.ts`). */
export interface BusinessTeamRecord {
  organizationId: string;
  /** The source last read from the Team service. */
  source: 'MIRROR' | 'TEAM';
  /** The team rows MTB3A itself put there. */
  mirroredMemberIds: string[];
  updatedAt: Date;
}
export interface BusinessTeamRepository {
  get(organizationId: string): Promise<BusinessTeamRecord | null>;
  /** The businesses whose team the Team service owns: the only ones the access path asks it about. */
  listTeamSourced(): Promise<string[]>;
  record(input: { organizationId: string; source: 'MIRROR' | 'TEAM'; mirroredMemberIds: readonly string[]; at: Date }): Promise<void>;
  /** Adds rows to what a MIRROR record already names, in one statement, so ids another writer recorded meanwhile stay. False: no MIRROR record. */
  addMirrored(input: { organizationId: string; memberIds: readonly string[]; at: Date }): Promise<boolean>;
  /** MUT-2898: the ones among these businesses whose details in the Team service are still to be taken. `addFromTeam` marks each new one. */
  pendingDetails(organizationIds: readonly string[]): Promise<string[]>;
  /** Takes the work until `until`, in one statement: null when there is none, or another visit has it. */
  claimDetails(input: { organizationId: string; at: Date; until: Date }): Promise<TeamDetailsCarry | null>;
  noteDetails(input: TeamDetailsCarry & { organizationId: string; at: Date }): Promise<void>;
  /** Gives the work back before its time. */
  releaseDetails(organizationId: string): Promise<void>;
  /** The details were taken, or there are none: never asked again. */
  endDetails(organizationId: string): Promise<void>;
}
/** MUT-2898: how far taking a business's details from the Team service got. */
export interface TeamDetailsCarry {
  /** The Team version all of which is saved here; null = none yet. */
  savedAs: string | null;
  /** The names, never the values, of what was saved from Team. */
  fields: string[];
  /** The business identity version right after the last of those saves; null = somebody else changed the business since. */
  identityVersion: number | null;
  /** What MTB3A refused of `savedAs`: each name with a digest of what MTB3A had there then. */
  refused: Record<string, string> | null;
  /** Each name saved from Team with digests of what MTB3A had after saving it and of what Team had sent. */
  supplied: Record<string, { here: string; team: string }>;
}

export type LinkIdentityOutcome = { linked: true; identity: BarmajiyatIdentityRecord; created: boolean } | { linked: false; reason: 'UID_TAKEN' | 'USER_LINKED' };
export interface BarmajiyatIdentityRepository {
  findByUid(uid: string): Promise<BarmajiyatIdentityRecord | null>;
  findByUser(userId: string): Promise<BarmajiyatIdentityRecord | null>;
  /** One conditional write: refused when the uid belongs to another person or the person already has another uid. Same pair again = linked, nothing changed. `audit` is written only on a new link, and `created` says it was one.
   * `session`: linked from an open session. In the same transaction the session must still be live, and its person ACTIVE, no operator and with this password hash; else StateConflict('user', 'CREDENTIAL_CHANGED'). */
  link(input: { uid: string; userId: string; proof: IdentityProof; at: Date; audit: AuditEventInput[]; session?: { id: string; passwordHash: string | null } }): Promise<LinkIdentityOutcome>;
  /** MUT-1784: what Identity verified as this account's address, kept for the person to read. Nothing when the uid is connected to nobody. */
  noteEmail(uid: string, email: string): Promise<void>;
  /** MUT-2584: the operator's way to remove a person's connection, `audit` in the same transaction. Null when there is none. */
  unlink(input: { userId: string; at: Date; audit: AuditEventInput[] }): Promise<BarmajiyatIdentityRecord | null>;
}

export interface MalafatSignInRepository {
  create(input: { stateDigest: string; codeVerifier: string; tenantSlug: string; client: 'web' | 'app'; appChallenge: string | null; at: Date; expiresAt: Date }): Promise<MalafatSignInRecord>;
  /** The callback's claim: an unexpired attempt whose state was not used yet. Null otherwise. */
  claimCallback(stateDigest: string, at: Date): Promise<MalafatSignInRecord | null>;
  recordResult(input: { id: string; facts: MalafatSignInFacts; outcome: MalafatSignInOutcome; userId: string | null; resultDigest: string; resultExpiresAt: Date }): Promise<void>;
  /** The exchange's claim: the result code burns on the first attempt (R9), right or wrong. Null when used, expired or unknown. */
  claimResult(resultDigest: string, at: Date): Promise<MalafatSignInRecord | null>;
  issueTicket(input: { id: string; ticketDigest: string; ticketExpiresAt: Date }): Promise<void>;
  /** An unexpired, uncompleted attempt by its ticket. */
  findByTicket(ticketDigest: string, at: Date): Promise<MalafatSignInRecord | null>;
  /** D4: the person proved the existing account (password or passkey) — `userId` is that account. */
  proveLink(input: { id: string; userId: string; at: Date; secondStep?: 'totp' | 'email' | 'recovery_code' }): Promise<void>;
  /** Consent's claim: completes the attempt once. Null when already completed, expired or unknown. */
  claimCompletion(ticketDigest: string, at: Date): Promise<MalafatSignInRecord | null>;
}

export type LinkIdentityResult = { kind: 'linked'; identity: ExternalIdentityRecord } | { kind: 'elsewhere' };

export interface AuditFilter {
  entityType?: string;
  entityId?: string;
  action?: string;
  /** Entity types left out of the listing (MUT-42: expense activity never reaches Malafat's key). */
  excludeEntityTypes?: readonly string[];
  /** MUT-223: actions to leave out — a session's own edits on an entity type Malafat otherwise reads (receivable, payment). */
  excludeActions?: readonly string[];
}

export interface AuditRepository {
  append(event: AuditEventInput): Promise<AuditEventRecord>;
  listByOrganization(organizationId: string, limit: number): Promise<AuditEventRecord[]>;
  /** M6: the organization's history filtered by entity / action, oldest first, keyset-paginated. */
  list(organizationId: string, filter: AuditFilter, page: PageRequest): Promise<Page<AuditEventRecord>>;
  /** MUT-2236: rows of one action on one entity created at or after `since`, across profiles (a grant's daily write count). */
  countSince(filter: { entityType: string; entityId: string; action: string }, since: Date): Promise<number>;
  /** MUT-2817: whether the profile has a row on any of these entities written after `since`. */
  changedSince(organizationId: string, entityTypes: readonly string[], since: Date): Promise<boolean>;
}

// ---- Milestone 6: attachments ----------------------------------------------------

export type AttachmentKind = 'INVOICE' | 'RECEIPT' | 'OTHER';
export type AttachmentStatus = 'PENDING_UPLOAD' | 'READY';
export type ScanStatus = 'PENDING' | 'CLEAN' | 'INFECTED' | 'FAILED';

/** MUT-56: the malware scan fields both file tables carry. Optional on the record types: a record without them reads as not scanned (never downloadable). */
export interface ScanState {
  scanStatus?: ScanStatus;
  objectGeneration?: string | null;
  scanAttempts?: number;
  scanLeaseUntil?: Date | null;
  scanQueuedAt?: Date | null;
  scannedAt?: Date | null;
  scanEngine?: string | null;
}

export interface CreateAttachmentInput {
  organizationId: string;
  kind: AttachmentKind;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  customerId: string | null;
  projectId: string | null;
  paymentId: string | null;
  invoiceNumber: string | null;
  invoiceDate: IsoDate | null;
  uploadedByKeyId: string | null;
  requestId: string | null;
  /** MUT-2176 (ADR-643): a paper linked to an issued document; absent on every other attachment. Its number and date are `invoiceNumber` and `invoiceDate`. */
  issuedDocumentId?: string | null | undefined;
  /** MUT-2176: DELIVERY_NOTE, ORDER, TAX_INVOICE, RECEIPT, CREDIT_NOTE or OTHER; set only on a paper (it stays set when the paper is unlinked). */
  paperKind?: string | null | undefined;
  linkedAt?: Date | null | undefined;
  linkedByUserId?: string | null | undefined;
}

export interface AttachmentRecord extends CreateAttachmentInput, ScanState {
  id: string;
  status: AttachmentStatus;
  createdAt: Date;
  completedAt: Date | null;
  deletedAt: Date | null;
}

export interface AttachmentFilter {
  customerId?: string;
  projectId?: string;
  paymentId?: string;
  kind?: AttachmentKind;
}

export interface AttachmentRepository {
  /** The row is created with a placeholder key; the caller derives the real key from the id and `setKey`s it (one round trip, no id guessing). */
  create(input: Omit<CreateAttachmentInput, 'storageKey'>, at: Date): Promise<AttachmentRecord>;
  setKey(organizationId: string, id: string, storageKey: string): Promise<AttachmentRecord | null>;
  getById(organizationId: string, id: string): Promise<AttachmentRecord | null>;
  /** READY attachments that are not deleted, oldest first. */
  list(organizationId: string, filter: AttachmentFilter, page: PageRequest): Promise<Page<AttachmentRecord>>;
  /** MUT-56: `generation` is the verified object's version; the scan and every download are pinned to it. */
  complete(organizationId: string, id: string, at: Date, generation?: string | null): Promise<AttachmentRecord | null>;
  softDelete(organizationId: string, id: string, at: Date): Promise<AttachmentRecord | null>;
  /**
   * MUT-2176: a paper is uploaded by a person's session onto an issued document (the `attachments` domain is the API key's),
   * so these two sit under the issuing write: the row with its object key, and the flip to READY.
   */
  createPaper(input: Omit<CreateAttachmentInput, 'storageKey'>, at: Date): Promise<AttachmentRecord>;
  completePaper(organizationId: string, id: string, at: Date, generation?: string | null): Promise<AttachmentRecord | null>;
  /** MUT-2622: a payslip on money the person received on their own You; keyed at once, written with the capture door. */
  createOwnEntryFile(input: Omit<CreateAttachmentInput, 'storageKey'>, at: Date): Promise<AttachmentRecord | null>;
  completeOwnEntryFile(organizationId: string, id: string, at: Date, generation?: string | null): Promise<AttachmentRecord | null>;
  /** MUT-2176: the live papers linked to an issued document, in link order (`linkedAt`, then id), at most `limit`. */
  papersOf(organizationId: string, issuedDocumentId: string, limit: number): Promise<AttachmentRecord[]>;
  /** MUT-2176: how many live papers an issued document holds. */
  countPapers(organizationId: string, issuedDocumentId: string): Promise<number>;
  /** MUT-2176: link an unlinked paper (a live attachment with a `paperKind` and no document) to an issued document; `not_found` for anything else. */
  linkPaper(organizationId: string, id: string, link: { issuedDocumentId: string; paperKind: string; number: string | null; date: IsoDate | null; userId: string; at: Date }): Promise<{ kind: 'linked'; paper: AttachmentRecord } | { kind: 'not_found' }>;
  /** MUT-2176: take a paper off an issued document; the file and its row stay, unlinked. `not_found` when it was not linked to that document. */
  unlinkPaper(organizationId: string, id: string, issuedDocumentId: string): Promise<{ kind: 'unlinked'; paper: AttachmentRecord } | { kind: 'not_found' }>;
  /**
   * MUT-2547: READY live files on nothing: no customer, project, payment or issued document (a paper someone unlinked).
   * Newest first, at most `limit`. No list showed them before.
   */
  listUnplaced(organizationId: string, limit: number): Promise<AttachmentRecord[]>;
  countUnplaced(organizationId: string): Promise<number>;
  /** MUT-2547: such a file becomes the customer's document (`paperKind` cleared, so the customer's list shows it); null when it is no longer on nothing. */
  placeOnCustomer(organizationId: string, id: string, customerId: string): Promise<AttachmentRecord | null>;
  /** MUT-2547: soft-deletes such a file; null when it is no longer on nothing. The caller removes the object. */
  removeUnplaced(organizationId: string, id: string, at: Date): Promise<AttachmentRecord | null>;
}

/** MUT-56: which table a scan row lives in. */
/** MUT-1714: `thread_file` is the file on a conversation message; its name never reaches an audit row. */
export type ScanKind = 'attachment' | 'expense_receipt' | 'income_invoice' | 'thread_file';

/** One file the sweep has claimed (leased) to scan. */
export interface ScanTarget {
  kind: ScanKind;
  id: string;
  organizationId: string;
  storageKey: string;
  /** Null for a legacy row (uploaded before the scanner): the sweep pins `head`'s generation. */
  objectGeneration: string | null;
  /** Counting this claim. */
  scanAttempts: number;
  scanQueuedAt: Date;
  filename: string;
}

export interface ScanVerdict {
  verdict: 'CLEAN' | 'INFECTED';
  engine: string;
  signatures: string[];
}

export interface ScanReport {
  attachments: Record<ScanStatus, number>;
  expenseReceipts: Record<ScanStatus, number>;
  /** MUT-507: invoice-inbox items, counted while TO_REVIEW or APPROVED (their file is live). */
  incomeInvoices: Record<ScanStatus, number>;
}

export interface ScanRepository {
  /**
   * Claims ONE READY, live, PENDING row whose lease is free (oldest scan clock first, attachments before receipts, then
   * MUT-507's invoice-inbox items, live while TO_REVIEW or APPROVED), in one
   * statement (`FOR UPDATE SKIP LOCKED`): `scanLeaseUntil = now + leaseMs`, `scanAttempts + 1`, and `scanQueuedAt` filled when
   * still null (a row an older revision completed). Null when nothing is waiting.
   */
  claimNext(now: Date, leaseMs: number): Promise<ScanTarget | null>;
  /** Fails every PENDING row (leased or not) that has used `maxAttempts` or waited longer than `maxAgeMs`, and returns them. */
  failExhausted(now: Date, maxAttempts: number, maxAgeMs: number): Promise<ScanTarget[]>;
  /** Stores a legacy row's pinned generation (only while it is null and the row is PENDING). */
  pinGeneration(target: ScanTarget, generation: string): Promise<void>;
  /**
   * Writes the verdict only while the row is still PENDING, live and (when pinned) at that generation; false = no-op.
   * Clears the lease.
   */
  applyVerdict(target: ScanTarget, generation: string, verdict: ScanVerdict, at: Date): Promise<boolean>;
  /** PENDING → FAILED with the lease cleared; false when it was not PENDING. */
  markFailed(target: ScanTarget, at: Date): Promise<boolean>;
  /** The operator's `rescan`: FAILED → PENDING, attempts 0, clock restarted. False when the row is not FAILED. */
  rescan(kind: ScanKind, id: string, at: Date): Promise<boolean>;
  /** Live rows per scanStatus (READY ones), for `attachments:scan-report`. */
  report(): Promise<ScanReport>;
}

export interface IdempotencyRepository {
  /** `staleBefore` (MUT-2829): as in `UserIdempotencyRepository.claim`, only for an operation that finds what an earlier run of the same key wrote. Left out, a claim is held for ever. */
  claim(input: { organizationId: string; key: string; operation: string; fingerprint: string; at: Date; staleBefore?: Date }): Promise<IdempotencyClaim>;
  /** The stored claim for GET /v1/operations/{key}; null when never claimed or released after a 5xx (M4). */
  get(organizationId: string, key: string): Promise<IdempotencyRecord | null>;
  complete(input: { organizationId: string; key: string; responseStatus: number; responseBody: unknown; at: Date }): Promise<void>;
  /** Releases the key so a retry can run the operation again (used after a 5xx). */
  fail(input: { organizationId: string; key: string; at: Date }): Promise<void>;
}

/**
 * MUT-131: the same contract as IdempotencyRecord/IdempotencyClaim, keyed by
 * user instead of organization — for routes with no organization at all
 * (POST /v1/inbox, MUT-66). A separate type/table rather than a polymorphic
 * owner on the org-scoped one: every other idempotent() caller is
 * organization-scoped, and this is the first of its kind.
 */
export interface UserIdempotencyRecord {
  userId: string;
  key: string;
  operation: string;
  fingerprint: string;
  status: IdempotencyStatus;
  responseStatus: number | null;
  responseBody: unknown;
  createdAt: Date;
  completedAt: Date | null;
}

export type UserIdempotencyClaim =
  | { kind: 'new' }
  | { kind: 'replay'; record: UserIdempotencyRecord }
  | { kind: 'in_progress' }
  | { kind: 'mismatch' };

export interface UserIdempotencyRepository {
  /**
   * `staleBefore` (MUT-1851): a claim of the same request made before it and never answered is this caller's now ('new', once).
   * Only for an operation that is safe to run twice and can't still be running by then. Left out, a claim is held for ever.
   */
  claim(input: { userId: string; key: string; operation: string; fingerprint: string; at: Date; staleBefore?: Date }): Promise<UserIdempotencyClaim>;
  get(userId: string, key: string): Promise<UserIdempotencyRecord | null>;
  complete(input: { userId: string; key: string; responseStatus: number; responseBody: unknown; at: Date }): Promise<void>;
  /** Releases the key so a retry can run the operation again (used after a 5xx). */
  fail(input: { userId: string; key: string; at: Date }): Promise<void>;
}

// ---- Milestone 2: customers, projects, external references ----------------

export type EntityStatus = 'ACTIVE' | 'ARCHIVED';
/** MUT-1621: a customer is a person or a business. */
export type CustomerKind = 'PERSON' | 'BUSINESS';
export type ExternalEntityType = 'CUSTOMER' | 'PROJECT';

/** How an external system (Malafat) names one of our entities. */
export interface ExternalReferenceInput {
  provider: IntegrationProvider;
  externalId: string;
}

export interface ExternalReferenceRecord extends ExternalReferenceInput {
  id: string;
  organizationId: string;
  entityType: ExternalEntityType;
  entityId: string;
  createdAt: Date;
}

export interface LinkExternalReferenceInput extends ExternalReferenceInput {
  organizationId: string;
  entityType: ExternalEntityType;
  entityId: string;
}

export interface CustomerRecord {
  id: string;
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  /** Default VAT treatment for this customer's items (M3; e.g. OUT_OF_SCOPE for a foreign client). Null = inherit STANDARD_RATED. */
  vatTreatment: VatTreatment | null;
  /** MUT-642: VAT, company or ID number (9 digits, validated); printed on issued documents. MUT-1866: free text (≤ 32) for a client abroad. */
  taxId: string | null;
  address: string | null;
  /** MUT-1866: ISO 3166-1 alpha-2; null = the issuer's country. */
  country: string | null;
  /** MUT-660: which documents this client is due; null follows the profile default. */
  documentsPreference: DocumentsPreference | null;
  /** MUT-1621: a person or a business. */
  kind: CustomerKind;
  /** MUT-1621: a business's contact person, printed "Attn" on issued documents; always null for a person. */
  contactName: string | null;
  status: EntityStatus;
  archivedAt: Date | null;
  /** Optimistic-concurrency version; starts at 1, +1 per write. */
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateCustomerInput {
  organizationId: string;
  name: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  vatTreatment?: VatTreatment | null;
  taxId?: string | null;
  address?: string | null;
  country?: string | null;
  kind?: CustomerKind;
  contactName?: string | null;
}

/** Absent key = unchanged; null = cleared. */
export interface UpdateCustomerPatch {
  name?: string;
  email?: string | null;
  phone?: string | null;
  notes?: string | null;
  vatTreatment?: VatTreatment | null;
  taxId?: string | null;
  address?: string | null;
  country?: string | null;
  /** MUT-660: set on invoicing profiles only (the route checks). */
  documentsPreference?: DocumentsPreference | null;
  kind?: CustomerKind;
  contactName?: string | null;
}

export interface ProjectRecord {
  id: string;
  organizationId: string;
  /** MUT-1456 (ADR-475): null = a project with no customer (expenses and Received only; no fees, no Owed). */
  customerId: string | null;
  name: string;
  /** ISO 4217, the fee currency (ADR-218 as amended by ADR-475); null until the project has a customer and fees. */
  currency: string | null;
  /** Default VAT treatment for this project's items (M3). Null = inherit the customer's. */
  vatTreatment: VatTreatment | null;
  status: EntityStatus;
  archivedAt: Date | null;
  /** MUT-1456: informational calendar dates (YYYY-MM-DD); no entry joins by date. */
  startOn: IsoDate | null;
  endOn: IsoDate | null;
  notes: string | null;
  /** MUT-2612 (ADR-793): a Malafat matter, never a project of the person's. Set at creation. */
  isMatter: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateProjectInput {
  /** MUT-2612: default false. */
  isMatter?: boolean;
  organizationId: string;
  customerId: string | null;
  name: string;
  currency: string | null;
  vatTreatment?: VatTreatment | null;
  startOn?: IsoDate | null;
  endOn?: IsoDate | null;
  notes?: string | null;
  /** MUT-1461: a person's name: refused with UniqueViolation when an active project of the same customer has it, checked in the write. Malafat's and an import's names may repeat. */
  nameUnique?: boolean;
}

/**
 * MUT-1456: how many active no-customer projects a profile may hold; `create` refuses with InsufficientCapacity
 * (and `unarchive` with null) past it, counted in the same transaction as the write.
 */
export interface ProjectCapacity {
  noCustomerCap: number;
}

export interface UpdateProjectPatch {
  name?: string;
  currency?: string | null;
  vatTreatment?: VatTreatment | null;
  startOn?: IsoDate | null;
  endOn?: IsoDate | null;
  notes?: string | null;
  /** MUT-1461: as on `CreateProjectInput`, for a new `name`. */
  nameUnique?: boolean;
}

/** MUT-1456: one entry a project's entries call can move, by kind. */
export type ProjectEntryKind = 'expense' | 'receivable' | 'payment';

export interface ProjectEntryIds {
  expenseIds: readonly string[];
  receivableIds: readonly string[];
  paymentIds: readonly string[];
}

/** An entry that changed project, with the project it was on (null = none), so a caller can undo it. */
export interface ProjectEntryChange {
  kind: ProjectEntryKind;
  id: string;
  fromProjectId: string | null;
}

/**
 * MUT-1456: the entries a project has, by kind, for DELETE (409 when any). Soft-deleted expenses are not counted:
 * the delete takes them off the project first.
 */
export interface ProjectEntryCounts {
  expenses: number;
  receivables: number;
  payments: number;
  agreements: number;
  feeProposals: number;
  attachments: number;
  externalReferences: number;
}

/** Keyset cursor: rows are ordered by (createdAt, id) ascending. */
export interface PageCursor {
  createdAt: Date;
  id: string;
  /** MUT-1635: the issued-documents list's sort key (document date, or `currency|gross`); other lists leave it out. */
  key?: string;
}

export interface PageRequest {
  limit: number;
  cursor: PageCursor | null;
}

export interface Page<T> {
  items: T[];
  nextCursor: PageCursor | null;
}

export interface CustomerFilter {
  status?: EntityStatus;
  /** MUT-2222: the name contains this text (case-insensitive); the Customers list's search, so an export matches the screen. */
  q?: string;
  provider?: IntegrationProvider;
  externalId?: string;
}

export interface ProjectFilter extends CustomerFilter {
  customerId?: string;
  currency?: string;
  /**
   * MUT-1456: 'matters' (the default, what Malafat and phone builds before projects read) = projects with a customer
   * and a currency; 'all' = every project; 'no-customer' = only projects with no customer.
   */
  kind?: ProjectListKind;
  /** MUT-2612: matters only, whatever `kind` says (what Malafat's key reads). */
  mattersOnly?: boolean;
}

/** MUT-2612: `projects` = not a matter, `malafat` = matters (`matters` keeps its older meaning). */
export type ProjectListKind = 'matters' | 'all' | 'no-customer' | 'projects' | 'malafat';

export type UpdateResult<T> = { kind: 'updated'; record: T } | { kind: 'stale'; record: T } | { kind: 'not_found' };

export interface CustomerRepository {
  /** With `reference`, the customer and its external reference are written atomically. */
  create(input: CreateCustomerInput, at: Date, reference?: ExternalReferenceInput): Promise<CustomerRecord>;
  getById(organizationId: string, id: string): Promise<CustomerRecord | null>;
  list(organizationId: string, filter: CustomerFilter, page: PageRequest): Promise<Page<CustomerRecord>>;
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateCustomerPatch, at: Date): Promise<UpdateResult<CustomerRecord>>;
  /** Idempotent: an archived customer is returned unchanged. */
  archive(organizationId: string, id: string, at: Date): Promise<CustomerRecord | null>;
  /**
   * MUT-507: the profile's oldest ACTIVE customer with this registration number (stored normalized, so the caller
   * normalizes too: `pack.taxId.normalize`); null when none. An archived customer is never returned.
   */
  findByTaxId(organizationId: string, taxId: string): Promise<CustomerRecord | null>;
  /** MUT-1726: the profile's oldest ACTIVE customer with exactly this name (the office links a client book by its legal name). */
  findByName(organizationId: string, name: string): Promise<CustomerRecord | null>;
  /** MUT-2163: the newest `limit` ACTIVE customers by `(createdAt desc, id desc)` (the business Home's recent customers). */
  listRecent(organizationId: string, limit: number): Promise<CustomerRecord[]>;
  /** MUT-2767: the names of these customers of the profile, archived ones too, in one read; an id that isn't the profile's is absent. */
  namesOf(organizationId: string, ids: readonly string[]): Promise<Map<string, string>>;
  /**
   * MUT-2414: the profile's ACTIVE customers with no tax ID (null or empty, as the serializer's `noTaxId`): how many,
   * and the first by name then id (the business Home's card).
   */
  withoutTaxId(organizationId: string): Promise<{ count: number; first: { id: string } | null }>;
  /**
   * MUT-2338: the customer's own collection level (collections/records.ts `CollectionLevel`), or null = the policy's
   * default. Not a field of CustomerRecord: it is not the customer's own form, and a device's records never carry it.
   */
  collectionLevelOf(organizationId: string, id: string): Promise<string | null>;
  /** MUT-2338: last write wins; the version and `updatedAt` stay. False: not the profile's. */
  setCollectionLevel(organizationId: string, id: string, level: string): Promise<boolean>;
}

/** MUT-1780: an office's matter for one client book, under the office's customer for it, in one currency. */
export interface OfficeMatterInput {
  organizationId: string;
  officeClientId: string;
  customerId: string;
  currency: string;
  /** The name a new matter gets; an existing one keeps its own. */
  name: string;
}

export interface ProjectRepository {
  /**
   * With `capacity` (MUT-1456), a no-customer project past the cap is refused with InsufficientCapacity, counted in
   * the same transaction; a project with a customer is never capped. A second active no-customer project with the
   * same name (case-insensitive) is a UniqueViolation (`projects_no_customer_name_key`).
   */
  create(input: CreateProjectInput, at: Date, reference?: ExternalReferenceInput, capacity?: ProjectCapacity): Promise<ProjectRecord>;
  /**
   * MUT-2788 (ADR-815 d9): puts on a client's first matter that client's income recorded before the matter existed and
   * still on none: live, in the matter's currency, dated in an open month. Changes nothing else of it; `auditFor`'s rows
   * commit with it. Empty when the matter isn't the client's first, or there is nothing to put.
   */
  takeEarlierIncome(organizationId: string, projectId: string, at: Date, auditFor: (taken: { paymentIds: string[]; receivableIds: string[] }) => AuditEventInput[]): Promise<{ paymentIds: string[]; receivableIds: string[] }>;
  getById(organizationId: string, id: string): Promise<ProjectRecord | null>;
  /**
   * MUT-1780: the office's matter for (client, customer, currency), found by `projects.officeClientId`, made on first
   * use and brought back if archived. `list` never shows it.
   */
  officeMatter(input: OfficeMatterInput, at: Date): Promise<ProjectRecord>;
  list(organizationId: string, filter: ProjectFilter, page: PageRequest): Promise<Page<ProjectRecord>>;
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateProjectPatch, at: Date): Promise<UpdateResult<ProjectRecord>>;
  archive(organizationId: string, id: string, at: Date): Promise<ProjectRecord | null>;
  countActiveByCustomer(organizationId: string, customerId: string): Promise<number>;
  /** MUT-2612: whether the profile holds any matter (what stays readable after a disconnect). */
  hasMatters(organizationId: string): Promise<boolean>;
  /** True once the project has an agreement (M3 brief, decision 3): the currency is then locked. */
  hasPostedActivity(organizationId: string, id: string): Promise<boolean>;
  /** MUT-1456: the active project of this profile and customer (null = no customer) with this name, case-insensitive. */
  findActiveByName(organizationId: string, customerId: string | null, name: string, exceptId?: string): Promise<ProjectRecord | null>;
  /** MUT-1456: bring an archived project back (idempotent); null when not found or when it would pass the cap. */
  unarchive(organizationId: string, id: string, at: Date, capacity: ProjectCapacity): Promise<ProjectRecord | null>;
  entryCounts(organizationId: string, id: string): Promise<ProjectEntryCounts>;
  /**
   * MUT-1456: removes the project, after taking it off its soft-deleted expenses. The caller has checked
   * `entryCounts` is all zero; a row that appears in between is a ForeignKeyViolation. False when not found.
   */
  remove(organizationId: string, id: string): Promise<boolean>;
  /**
   * MUT-1456: puts the entries on `projectId` (null = takes them off it), in one transaction. Only entries whose
   * project changes are written (version + 1); `customerId`, when given, fills an expense's or payment's empty customer.
   * Answers what changed, with the project each was on. The caller has checked every id belongs to the profile.
   */
  setEntries(organizationId: string, projectId: string | null, ids: ProjectEntryIds, fillCustomerId: string | null, at: Date): Promise<ProjectEntryChange[]>;
}

// ---- Milestone 3: VAT rates, agreements, installments, retainer charges, receivables ----

export interface VatRateRecord {
  id: string;
  organizationId: string;
  rateBasisPoints: number;
  effectiveFrom: IsoDate;
  createdAt: Date;
}

export type VatRateUpsert = { outcome: 'created' | 'unchanged'; record: VatRateRecord } | { outcome: 'conflict'; record: VatRateRecord };

export interface VatRateRepository {
  /** Append-only by effective date: same date + same rate = unchanged; same date + other rate = conflict. */
  upsert(organizationId: string, rateBasisPoints: number, effectiveFrom: IsoDate, at: Date): Promise<VatRateUpsert>;
  /** Newest effective date first. */
  list(organizationId: string): Promise<VatRateRecord[]>;
  /** The rate in force on `date` (latest effectiveFrom ≤ date), or null. */
  effectiveOn(organizationId: string, date: IsoDate): Promise<VatRateRecord | null>;
}

export type AgreementType = 'FIXED' | 'RECURRING' | 'CONTINGENCY';
export type AgreementStatus = 'ACTIVE' | 'CANCELLED';
export type TriggerType = 'IMMEDIATE' | 'DATE' | 'MANUAL';
export type ReceivableOrigin = 'INSTALLMENT' | 'RETAINER_CHARGE' | 'ADJUSTMENT' | 'ISSUED_DOCUMENT';
export type ReceivableStatus = 'OPEN' | 'SETTLED';
export type FinalMonth = 'FULL' | 'PRORATE' | 'WAIVE';
export type SupplementDistribution = 'LAST_UNPOSTED' | 'PRORATE_UNPOSTED' | 'NEW_INSTALLMENT' | 'REDUCTION' | 'CORRECTION';

export interface AgreementRecord {
  id: string;
  organizationId: string;
  projectId: string;
  customerId: string;
  type: AgreementType;
  status: AgreementStatus;
  currency: string;
  pricingBasis: PricingBasis;
  vatTreatment: VatTreatment;
  /** Frozen at creation; supplements reuse it (decision 4). 0 for non-standard treatments. */
  vatRateBasisPoints: number;
  /** FIXED: contractual total in the pricing basis. RECURRING: the monthly amount. */
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  agreementDate: IsoDate;
  description: string | null;
  paymentTerms: PaymentTerms;
  // RECURRING only
  startMonth: IsoMonth | null;
  billingDay: number | null;
  endMonth: IsoMonth | null;
  cancelEffectiveMonth: IsoMonth | null;
  /** The day the retainer stopped (M5); the month above is derived from it. */
  cancelEffectiveDate: IsoDate | null;
  finalMonth: FinalMonth | null;
  cancelledAt: Date | null;
  // CONTINGENCY only (MUT-100): the terms, then the outcome once recorded; null on every other type.
  commissionRateBasisPoints: number | null;
  upfrontTreatment: UpfrontTreatment | null;
  outcome: ContingencyOutcome | null;
  outcomeDate: IsoDate | null;
  /** AWARDED: the award in the pricing basis' minor units; null otherwise. */
  awardedAmountMinor: bigint | null;
  outcomeNote: string | null;
  /** When the latest outcome (or correction) was written. */
  outcomeRecordedAt: Date | null;
  /** MUT-1727: RECURRING only; months between charges (1, 2 or 12). */
  intervalMonths: number;
  /** MUT-1727: an accountant office's fee for this client book (its profile id); null otherwise. */
  officeClientId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateInstallmentInput {
  position: number;
  label: string;
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  vatTreatment: VatTreatment;
  rateBasisPoints: number;
  triggerType: TriggerType;
  triggerDate: IsoDate | null;
  paymentTerms: PaymentTerms | null;
  dueDateOverride: IsoDate | null;
  /** MUT-100: the commission line a contingency outcome posts. Absent = false. */
  isCommission?: boolean;
}

export interface CreateAgreementInput {
  organizationId: string;
  projectId: string;
  customerId: string;
  type: AgreementType;
  currency: string;
  pricingBasis: PricingBasis;
  vatTreatment: VatTreatment;
  vatRateBasisPoints: number;
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  agreementDate: IsoDate;
  description: string | null;
  paymentTerms: PaymentTerms;
  startMonth: IsoMonth | null;
  billingDay: number | null;
  endMonth: IsoMonth | null;
  /** CONTINGENCY only (MUT-100): both set on a contingency agreement, absent on every other type. */
  commissionRateBasisPoints?: number;
  upfrontTreatment?: UpfrontTreatment;
  /** MUT-1727: RECURRING only; absent = 1. */
  intervalMonths?: number;
  /** MUT-1727: the client book an office fee bills; absent = null. */
  officeClientId?: string | null;
  installments: CreateInstallmentInput[];
  /** M8: the PROPOSED proposal this agreement approves; moved to APPROVED with these figures in the same transaction, or the whole create is refused (StateConflict). */
  approveProposal?: ApproveProposalInput | null;
}

export interface ApproveProposalInput {
  id: string;
  agreedAmountMinor: bigint;
  approvedOn: IsoDate;
  note: string | null;
}

export interface InstallmentRecord extends CreateInstallmentInput {
  isCommission: boolean;
  id: string;
  organizationId: string;
  agreementId: string;
  postedAt: Date | null;
  postingDate: IsoDate | null;
  receivableId: string | null;
  voidedAt: Date | null;
  version: number;
}

export interface RetainerChargeRecord {
  id: string;
  organizationId: string;
  agreementId: string;
  /** The retainer terms version the charge carries (M5); 1 for the original terms. */
  version: number;
  serviceMonth: IsoMonth;
  chargeDate: IsoDate;
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  vatTreatment: VatTreatment;
  rateBasisPoints: number;
  postedAt: Date;
  receivableId: string;
  createdAt: Date;
}

export interface ReceivableRecord {
  id: string;
  organizationId: string;
  customerId: string;
  /** Null for an ADJUSTMENT receivable captured with no matter (MUT-65); always set for an INSTALLMENT/RETAINER_CHARGE one. */
  projectId: string | null;
  agreementId: string | null;
  origin: ReceivableOrigin;
  /** Installment id or charge id. */
  originId: string | null;
  currency: string;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  vatTreatment: VatTreatment;
  vatRateBasisPoints: number;
  /** Sum of allocations from POSTED payments (M4). */
  paidMinor: bigint;
  /** Sum of credits (M4). Outstanding = gross − paid − credited. */
  creditedMinor: bigint;
  dueDate: IsoDate;
  postingDate: IsoDate;
  postedAt: Date;
  status: ReceivableStatus;
  /** "What you did" (MUT-65, ADJUSTMENT origin only); null for INSTALLMENT/RETAINER_CHARGE receivables. */
  title: string | null;
  /** Who captured it (MUT-65); null for INSTALLMENT/RETAINER_CHARGE receivables, which have no session actor. */
  createdByUserId: string | null;
  /** Soft-delete for the undo path (MUT-65); mirrors Expense.deletedAt. Null for every receivable this ticket does not create. */
  deletedAt: Date | null;
  /** MUT-660: marked "not for invoice" (due no document, outside Invoice income). */
  notForInvoice: boolean;
  /** MUT-478: CHG-YYYY-NNNN, gap-free per organization and year of `postingDate`, assigned when it posts (`receivable_counters`). */
  number: string;
  version: number;
  createdAt: Date;
  /** MUT-1443 (ADR-493): the bounced cheque this Owed was raised for; absent or null on every other receivable. */
  bouncedChequeId?: string | null;
  /**
   * MUT-2028: an Owed the person recorded with a VAT choice: typed VAT included (true) or with VAT on top (false); the
   * document issued from it follows. Null (or absent) on every other receivable: no choice was made.
   */
  pricesIncludeVat?: boolean | null;
  /** MUT-1662: the unpaid rest written off (outstanding = gross − paid − credited − written off); absent reads 0. */
  writtenOffMinor?: bigint;
  /** MUT-1662: the day the write-off is dated; null or absent with none. */
  writtenOffOn?: IsoDate | null;
  writtenOffAt?: Date | null;
  writeOffReason?: string | null;
}

/** MUT-1662: what a write-off takes (the unpaid rest at the moment of the write, so none of it is a figure the caller read). */
export interface WriteOffInput {
  date: IsoDate;
  reason: string | null;
}

/** MUT-1662: `amountMinor` null reopens all that is written off; a payment reopens only what it pays. */
export interface UndoWriteOffInput {
  amountMinor: bigint | null;
}

export type WriteOffResult =
  | { kind: 'done'; receivable: ReceivableRecord; writtenOffMinor: bigint }
  /** Nothing is outstanding to write off, or the entry is not a live Owed of a person. */
  | { kind: 'nothing_outstanding' }
  | { kind: 'not_found' };

export type UndoWriteOffResult = { kind: 'done'; receivable: ReceivableRecord; reopenedMinor: bigint } | { kind: 'not_written_off' } | { kind: 'not_found' };

export interface PostingInput {
  postingDate: IsoDate;
  dueDate: IsoDate;
  at: Date;
  /**
   * MUT-480 (E1): the installment version the caller read. The claim only wins on that version, so a post never bills an
   * amount a reduction or supplement changed since; a lost claim returns null and the line posts on the next read.
   * Defaults to the version the store reads itself.
   */
  expectedVersion?: number;
}

export interface SupplementInput {
  amountMinor: bigint;
  description: string | null;
  effectiveDate: IsoDate;
  distribution: SupplementDistribution;
  requestId: string | null;
  /** MUT-480: REDUCTION rows only; a `CreditReasonCode` (VARCHAR in storage). */
  reasonCode?: string | null;
  /** MUT-480: REDUCTION rows only; the gross taken off, installments and credits together. */
  appliedGrossMinor?: bigint | null;
  /** MUT-480: REDUCTION rows only; the part of `appliedGrossMinor` that became credits. */
  creditedMinor?: bigint;
}

export interface SupplementRecord extends SupplementInput {
  id: string;
  organizationId: string;
  agreementId: string;
  resultingAmountMinor: bigint;
  reasonCode: string | null;
  appliedGrossMinor: bigint | null;
  creditedMinor: bigint;
  createdAt: Date;
}

export interface InstallmentAmountUpdate {
  id: string;
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
}

// ---- MUT-480: lowering a fixed fee ------------------------------------------

/**
 * One reduction, written atomically. Every installment write and the agreement version are conditional on what the
 * plan read, and every posted receivable the plan read is version-checked under its row lock (R3, O-F4), so any move
 * since the read answers `stale` with nothing written.
 */
export interface ReduceAgreementInput {
  expectedVersion: number;
  installmentUpdates: Array<InstallmentAmountUpdate & { expectedVersion: number }>;
  voids: Array<{ id: string; expectedVersion: number }>;
  /** Every posted receivable of the agreement the plan read, with the version it read. */
  receivables: ReadonlyArray<{ id: string; version: number }>;
  credits: Array<{ receivableId: string; amountMinor: bigint; netMinor: bigint; vatMinor: bigint }>;
  /** The text, code and date every credit row carries. */
  credit: { reason: string; reasonCode: CreditReasonCode; effectiveDate: IsoDate; requestId: string | null };
  supplement: SupplementInput;
  totals: { amountMinor: bigint; netMinor: bigint; vatMinor: bigint; grossMinor: bigint };
}

export type ReduceAgreementResult =
  | { kind: 'not_found' }
  | { kind: 'stale' }
  | { kind: 'updated'; record: { agreement: AgreementRecord; supplement: SupplementRecord; installments: InstallmentRecord[]; credits: CreditRecord[] } };

// ---- MUT-444: correcting an agreement's terms after posting ----------------

/** A new line of a correction: its id is planned, so the batched insert needs no read-back (R10); `post` = bill it now. */
export type CorrectionInstallmentInput = CreateInstallmentInput & { id: string; post: { postingDate: IsoDate; dueDate: IsoDate } | null };

/**
 * One terms correction (ADR-226), written atomically or not at all. Every row the plan read is re-checked under its
 * lock in the order agreement → payments → old receivables → CHG counter → installments: the agreement's version,
 * each payment still POSTED with the `allocatedMinor` read, each old receivable's version, each void's version and
 * receivable, each release still live. Any miss is `stale` with nothing written.
 */
export interface CorrectAgreementInput {
  expectedVersion: number;
  /** The agreement's corrected columns. */
  terms: { amountMinor: bigint; netMinor: bigint; vatMinor: bigint; grossMinor: bigint; pricingBasis: PricingBasis; vatTreatment: VatTreatment; paymentTerms: PaymentTerms; vatRateBasisPoints: number };
  /** Every live line but the kept ones, voided on the version and receivable read. */
  voids: ReadonlyArray<{ id: string; expectedVersion: number; receivableId: string | null }>;
  /** MUT-2845: the lines kept as they are, each moved to its place in the corrected order, on the version read. */
  keeps: ReadonlyArray<{ id: string; expectedVersion: number; position: number }>;
  /** Every posted receivable replaced, at the version read. `stale` when one has a receipt or an invoice by now. */
  receivables: ReadonlyArray<{ id: string; version: number }>;
  /** The payments whose rows are released, at the `allocatedMinor` read (R8). */
  payments: ReadonlyArray<{ id: string; allocatedMinor: bigint }>;
  releases: ReadonlyArray<{ allocationId: string; paymentId: string; receivableId: string; amountMinor: bigint }>;
  /** D5 B: each dated its receivable's posting date. */
  credits: ReadonlyArray<{ receivableId: string; amountMinor: bigint; netMinor: bigint; vatMinor: bigint; effectiveDate: IsoDate }>;
  credit: { reason: string; reasonCode: CreditReasonCode; requestId: string | null };
  newInstallments: readonly CorrectionInstallmentInput[];
  placements: ReadonlyArray<{ paymentId: string; installmentId: string; amountMinor: bigint }>;
  supplement: SupplementInput;
}

export type CorrectAgreementResult =
  | { kind: 'not_found' }
  | { kind: 'stale' }
  | {
      kind: 'updated';
      record: {
        agreement: AgreementRecord;
        supplement: SupplementRecord;
        installments: InstallmentRecord[];
        credits: CreditRecord[];
        /** The reposts and every other line posted by the write. */
        receivables: ReceivableRecord[];
        /** The new allocation rows. */
        allocations: AllocationRecord[];
        /** The moved payments, as they now read. */
        payments: PaymentRecord[];
        /** Receivables whose status became SETTLED in this write (R13). */
        settled: string[];
      };
    };

/** A live allocation row with the fields of its POSTED payment a correction orders and tokens by (MUT-444). */
/** MUT-2836: one allocation as it was written, ended or not, with what ended it. */
export interface AllocationHistoryRow {
  paymentId: string;
  receivableId: string;
  amountMinor: bigint;
  createdAt: Date;
  releasedAt: Date | null;
  /** A credit note took it off its Owed (`releasedAt` is the note's own instant); an Undo or a terms correction did not. */
  byCreditNote: boolean;
  /** The organization's day its cheque was returned; null while its payment stands. */
  bouncedOn: IsoDate | null;
}

/** Which payments' history to read: these, those that ever paid these Owed, those returned in a period, and those put to use again in one after a release. */
export interface AllocationHistoryFilter {
  paymentIds?: readonly string[];
  receivableIds?: readonly string[];
  bounced?: { from: IsoDate; to: IsoDate };
  reused?: { from: Date; to: Date };
}

export interface LiveAllocationOn {
  allocation: AllocationRecord;
  payment: Pick<PaymentRecord, 'id' | 'number' | 'receivedOn' | 'createdAt' | 'allocatedMinor' | 'status'>;
}

export interface ApplySupplementInput {
  supplement: SupplementInput;
  installmentUpdates: InstallmentAmountUpdate[];
  newInstallments: CreateInstallmentInput[];
  totals: { amountMinor: bigint; netMinor: bigint; vatMinor: bigint; grossMinor: bigint };
  expectedVersion: number;
}

// ---- MUT-100: contingency terms and outcomes ----------------------------------

export interface ContingencyTermsPatch {
  commissionRateBasisPoints?: number;
  upfrontTreatment?: UpfrontTreatment;
}

export interface OutcomeWriteInput {
  outcome: ContingencyOutcome;
  outcomeDate: IsoDate;
  awardedAmountMinor: bigint | null;
  outcomeNote: string | null;
  /** The terms the outcome was computed with: the current ones, or a correction's fix (R3/D5). */
  commissionRateBasisPoints: number;
  upfrontTreatment: UpfrontTreatment;
  /** Null when the outcome bills nothing (NO_RECOVERY, or CREDITED covered by the upfront). */
  commissionInstallment: CreateInstallmentInput | null;
  /** The agreement's totals after the write: every live installment, the new commission line included. */
  totals: { amountMinor: bigint; netMinor: bigint; vatMinor: bigint; grossMinor: bigint };
  /**
   * The posted upfront receivables the counted upfront was read from, at the versions read (review D2). Re-checked
   * under their row locks inside the write: a credit (or payment) since then answers `stale`, so the bill written is
   * never computed from an upfront that has since moved.
   */
  upfrontReceivables: ReadonlyArray<{ id: string; version: number }>;
  expectedVersion: number;
}

export interface CorrectOutcomeInput extends OutcomeWriteInput {
  /** The commission installment the correction replaces; null when the old outcome billed nothing. */
  replaceInstallmentId: string | null;
  /** The receivable that line had when the bill was composed (null = unposted); a line that posted since is `stale`. */
  replaceReceivableId: string | null;
  /** The full credit of the replaced commission's receivable, when it posted. */
  credit: { reason: string; effectiveDate: IsoDate; requestId: string | null };
}

export type OutcomeWriteResult = UpdateResult<{ agreement: AgreementRecord; installments: InstallmentRecord[] }>;

/** `has_payments`: the replaced commission's receivable was paid or credited before the write; nothing was written. */
export type CorrectOutcomeResult = UpdateResult<{ agreement: AgreementRecord; installments: InstallmentRecord[]; credit: CreditRecord | null }> | { kind: 'has_payments'; receivableId: string };

export interface AgreementFilter {
  projectId?: string;
  customerId?: string;
  /** MUT-1727: an office's fee agreements for this client book. */
  officeClientId?: string;
  status?: AgreementStatus;
  type?: AgreementType;
}

export interface CreateChargeInput {
  organizationId: string;
  agreementId: string;
  customerId: string;
  projectId: string;
  currency: string;
  serviceMonth: IsoMonth;
  chargeDate: IsoDate;
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  vatTreatment: VatTreatment;
  rateBasisPoints: number;
  dueDate: IsoDate;
  /** Terms version (M5); defaults to 1. */
  version?: number;
}

// ---- Milestone 5: retainer versions -------------------------------------------

export interface AppendVersionInput {
  organizationId: string;
  agreementId: string;
  version: number;
  effectiveMonth: IsoMonth;
  monthlyAmountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  pricingBasis: PricingBasis;
  vatTreatment: VatTreatment;
  rateBasisPoints: number;
  billingDay: number;
  paymentTerms: PaymentTerms;
  endMonth: IsoMonth | null;
  reason: string;
  requestId: string | null;
  /** Optimistic check on the agreement row, which gets its version bumped. */
  expectedAgreementVersion: number;
}

export interface RetainerVersionRecord extends Omit<AppendVersionInput, 'expectedAgreementVersion'> {
  id: string;
  createdAt: Date;
}

export interface AgreementRepository {
  /** Agreement + installments atomically. */
  create(input: CreateAgreementInput, at: Date): Promise<{ agreement: AgreementRecord; installments: InstallmentRecord[] }>;
  getById(organizationId: string, id: string): Promise<AgreementRecord | null>;
  list(organizationId: string, filter: AgreementFilter, page: PageRequest): Promise<Page<AgreementRecord>>;
  listInstallments(organizationId: string, agreementId: string): Promise<InstallmentRecord[]>;
  getInstallment(organizationId: string, id: string): Promise<InstallmentRecord | null>;
  /** Creates the receivable and marks the installment, atomically; a second call returns the first receivable with created=false. Null for a voided, unposted line (a correction or cancel got there first). */
  postInstallment(organizationId: string, installmentId: string, input: PostingInput): Promise<{ installment: InstallmentRecord; receivable: ReceivableRecord; created: boolean } | null>;
  /** Unposted, non-voided installments on ACTIVE agreements that should have a receivable by `today`: DATE ones whose trigger date has arrived, and IMMEDIATE ones left unposted by a crash between create and post (M8, D16). Never MANUAL. */
  listUnpostedDue(organizationId: string, today: IsoDate): Promise<InstallmentRecord[]>;
  applySupplement(organizationId: string, agreementId: string, input: ApplySupplementInput, at: Date): Promise<UpdateResult<{ agreement: AgreementRecord; supplement: SupplementRecord; installments: InstallmentRecord[] }>>;
  /** MUT-480: installments lowered or voided, credits on the open receivables, totals, version and a REDUCTION supplement row, atomically. */
  reduce(organizationId: string, agreementId: string, input: ReduceAgreementInput, at: Date): Promise<ReduceAgreementResult>;
  /** MUT-444 (ADR-226): every live line voided, posted charges credited on their own dates, the new lines posted, payments moved, a CORRECTION row, atomically. */
  correct(organizationId: string, agreementId: string, input: CorrectAgreementInput, at: Date): Promise<CorrectAgreementResult>;
  listSupplements(organizationId: string, agreementId: string): Promise<SupplementRecord[]>;
  /** FIXED / CONTINGENCY: status CANCELLED, unposted installments voided — never once a contingency outcome is recorded (returned unchanged). RECURRING: cancel month + final month recorded, status CANCELLED. Idempotent. */
  cancel(organizationId: string, agreementId: string, input: { cancelEffectiveMonth: IsoMonth | null; cancelEffectiveDate?: IsoDate | null; finalMonth: FinalMonth | null; /** MUT-444 (R11): the version read; another version cancels nothing (returned unchanged). */ expectedVersion?: number }, at: Date): Promise<AgreementRecord | null>;
  /** M5: appends a terms version (unique per agreement + version) and bumps the agreement version atomically; `conflict` when the agreement moved. */
  appendVersion(input: AppendVersionInput, at: Date): Promise<UpdateResult<{ agreement: AgreementRecord; version: RetainerVersionRecord }>>;
  /** MUT-100: the commission rate and/or upfront treatment, under the version; `stale` also once an outcome exists. */
  updateContingencyTerms(organizationId: string, agreementId: string, expectedVersion: number, patch: ContingencyTermsPatch, at: Date): Promise<UpdateResult<AgreementRecord>>;
  /** MUT-100: outcome + terms + commission installment + totals + version, atomically; `stale` on a wrong version or once an outcome exists. */
  recordOutcome(organizationId: string, agreementId: string, input: OutcomeWriteInput, at: Date): Promise<OutcomeWriteResult>;
  /**
   * MUT-100: replaces a recorded outcome atomically — a full credit on the replaced commission's receivable, its
   * installment voided, the new outcome, terms, line and totals. Refuses with `has_payments` (writing nothing) when
   * that receivable was paid or credited, re-checked under its row lock; `stale` on a wrong version or no outcome.
   */
  correctOutcome(organizationId: string, agreementId: string, input: CorrectOutcomeInput, at: Date): Promise<CorrectOutcomeResult>;
  /** Stored versions (≥ 2) in version order; version 1 is synthesized from the agreement by the domain. */
  listVersions(organizationId: string, agreementId: string): Promise<RetainerVersionRecord[]>;
  /** RECURRING agreements that may still generate charges (ACTIVE, or CANCELLED with a cancel month). */
  listRetainers(organizationId: string): Promise<AgreementRecord[]>;
  listCharges(organizationId: string, agreementId: string): Promise<RetainerChargeRecord[]>;
  /** Charge + its receivable atomically; unique per (agreement, month) — a repeat returns the existing charge with created=false. */
  createPostedCharge(input: CreateChargeInput, at: Date): Promise<{ charge: RetainerChargeRecord; receivable: ReceivableRecord; created: boolean }>;
}

export interface ReceivableFilter {
  customerId?: string;
  projectId?: string;
  /** MUT-85 (D6): only receivables of this origin (ADJUSTMENT: the Owed a person recorded). */
  origin?: ReceivableRecord['origin'];
  currency?: string;
  dueBefore?: IsoDate;
  dueAfter?: IsoDate;
  /** MUT-313: posted (`postingDate`) on or after / on or before this day. */
  postedFrom?: IsoDate;
  postedTo?: IsoDate;
  status?: ReceivableStatus;
  /** MUT-507: the invoice inbox's candidates: exact gross. */
  amountMinor?: bigint;
  /** MUT-1988: free-text search (`listSearchOf`): the title, the customer's name, or an amount equal to the gross. */
  search?: ListSearch;
  /** MUT-1988: the gross in `currency`'s minor units. */
  amountRange?: AmountRange;
}

/** MUT-65: a bare "Owed" receivable, written directly (not through an Agreement/Installment). */
export interface CreateAdjustmentReceivableInput {
  organizationId: string;
  customerId: string;
  /** Null when captured with no matter. */
  projectId: string | null;
  currency: string;
  netMinor: bigint;
  vatMinor: bigint;
  grossMinor: bigint;
  vatTreatment: VatTreatment;
  vatRateBasisPoints: number;
  title: string | null;
  dueDate: IsoDate;
  postingDate: IsoDate;
  postedAt: Date;
  createdByUserId: string;
  requestId: string | null;
  /** MUT-2028: how the amount was typed (see `ReceivableRecord.pricesIncludeVat`); absent or null: no VAT choice. */
  pricesIncludeVat?: boolean | null;
}

/** MUT-478: what `receivables.statementSources` returns; `statements/build.ts` reads it. */
export interface StatementSourceRows {
  receivables: ReceivableRecord[];
  credits: CreditRecord[];
  payments: PaymentRecord[];
  allocations: AllocationRecord[];
  /** Every installment of the customer's agreements in the currency (for "installment N of M"). */
  installments: InstallmentRecord[];
  charges: RetainerChargeRecord[];
  /** MUT-643: the customer's refunds in the currency. */
  refunds: LedgerRefundRow[];
}

/** MUT-483: the receivable fields a ledger line reads (`statements/lines.ts`), and nothing more. */
export type LedgerReceivableRow = Pick<ReceivableRecord, 'id' | 'customerId' | 'currency' | 'origin' | 'postingDate' | 'grossMinor' | 'paidMinor' | 'creditedMinor' | 'deletedAt' | 'createdAt'>;
/** MUT-483: the credit fields a ledger line reads. */
export type LedgerCreditRow = Pick<CreditRecord, 'id' | 'receivableId' | 'amountMinor' | 'effectiveDate' | 'createdAt'>;
/** MUT-483: the payment fields a ledger line reads. */
export type LedgerPaymentRow = Pick<PaymentRecord, 'id' | 'customerId' | 'currency' | 'amountMinor' | 'receivedOn' | 'status' | 'reversalReason' | 'reversedAt' | 'updatedAt' | 'createdAt'>;

/** MUT-483: what `receivables.periodSources` returns; `statements/period.ts` sums its ledger lines. */
export interface PeriodSourceRows {
  /** The organization's receivables that are not deleted. */
  receivables: LedgerReceivableRow[];
  /** Every credit on those receivables. */
  credits: LedgerCreditRow[];
  /** Every payment of any status, a payment with no client included (D4). */
  payments: LedgerPaymentRow[];
  /** MUT-643: every refund (sources left out), in the same snapshot. */
  refunds: LedgerRefundRow[];
}

/** MUT-643: the refund fields a ledger line reads (`statements/lines.ts`). */
export type LedgerRefundRow = Pick<RefundRecord, 'id' | 'customerId' | 'currency' | 'amountMinor' | 'refundedOn' | 'createdAt' | 'issuedDocumentId' | 'method' | 'reference'>;

/** MUT-1199: a credit with the fields of its receivable the VAT summary lists. */
export interface CreditInPeriod {
  credit: CreditRecord;
  /** MUT-2028: `pricesIncludeVat` too, so a credit on an Owed with a person's VAT split (no tax event) stays out of output VAT. */
  receivable: Pick<ReceivableRecord, 'id' | 'currency' | 'title' | 'customerId' | 'projectId' | 'pricesIncludeVat'>;
}

export interface ReceivableRepository {
  getById(organizationId: string, id: string): Promise<ReceivableRecord | null>;
  /** In the order of `ids`; unknown or foreign ids are skipped. */
  getByIds(organizationId: string, ids: readonly string[]): Promise<ReceivableRecord[]>;
  /**
   * Like `getById`, but a soft-deleted row is still returned (MUT-65). Exists
   * solely so `DELETE /v1/income/{id}` can re-check its ownership/origin
   * guard on a repeat call against an already-voided row and answer 204
   * again, rather than 404 — every other reader keeps using `getById`/`list`,
   * which rightly hide a deleted row.
   */
  getByIdIncludingDeleted(organizationId: string, id: string): Promise<ReceivableRecord | null>;
  list(organizationId: string, filter: ReceivableFilter, page: PageRequest): Promise<Page<ReceivableRecord>>;
  /** MUT-1988: how many receivables the filter keeps, counting no further than `cap` (`count=only`). */
  count(organizationId: string, filter: ReceivableFilter, cap: number): Promise<number>;
  /** OPEN receivables of the customer in the currency with outstanding > 0 — what a payment may be allocated to (M4). */
  listEligible(organizationId: string, customerId: string, currency: string): Promise<ReceivableRecord[]>;
  /** OPEN receivables with outstanding > 0 on the project (archive guard). */
  countOutstandingByProject(organizationId: string, projectId: string): Promise<number>;
  /**
   * Appends a credit and moves credited_minor / status atomically; throws InsufficientCapacity if it exceeds the outstanding (M4).
   * MUT-456: `auditFor`'s rows are written in the same transaction, so a credit never commits without its record.
   */
  credit(organizationId: string, receivableId: string, input: CreditInput, at: Date, options?: { auditFor?: (result: { receivable: ReceivableRecord; credit: CreditRecord }) => AuditEventInput[] }): Promise<{ receivable: ReceivableRecord; credit: CreditRecord } | null>;
  listCredits(organizationId: string, receivableId: string): Promise<CreditRecord[]>;
  /** MUT-2837: every credit on these receivables, in one read, by effective date. */
  creditsOn(organizationId: string, receivableIds: readonly string[]): Promise<CreditRecord[]>;
  /**
   * MUT-1662: writes off the unpaid rest of a live Owed (outstanding becomes 0, status SETTLED), one conditional write
   * under the row lock. An Owed with nothing outstanding answers `nothing_outstanding`. `auditFor`'s rows commit with it.
   */
  writeOff(organizationId: string, receivableId: string, input: WriteOffInput, at: Date, options?: { auditFor?: (result: { receivable: ReceivableRecord; writtenOffMinor: bigint }) => AuditEventInput[] }): Promise<WriteOffResult>;
  /**
   * MUT-1662: brings written-off money back to owed: all of it, or `amountMinor` of it (the part a payment pays). Clears
   * the write-off when none is left. The status follows the sums.
   */
  undoWriteOff(organizationId: string, receivableId: string, input: UndoWriteOffInput, at: Date, options?: { auditFor?: (result: { receivable: ReceivableRecord; reopenedMinor: bigint }) => AuditEventInput[] }): Promise<UndoWriteOffResult>;
  /** MUT-1662: every live receivable with something written off, newest write-off first (the Written off view and the Reports line). */
  listWrittenOff(organizationId: string): Promise<ReceivableRecord[]>;
  /**
   * MUT-1199: the credits whose `effectiveDate` falls in [from, to] on this profile's live receivables, with the VAT
   * (`vatMinor` above zero) they take off, oldest first by (effectiveDate, id). One query; the VAT summary nets them
   * from sales VAT in the period they are issued.
   */
  creditsIn(organizationId: string, from: IsoDate, to: IsoDate): Promise<CreditInPeriod[]>;
  /**
   * MUT-478: everything a customer statement reads for one currency, in a fixed number of queries (never one per
   * row): the customer's live receivables, their credits, its payments of any status with every allocation they made,
   * and the installments and retainer charges that name a charge's origin.
   */
  statementSources(organizationId: string, customerId: string, currency: string): Promise<StatementSourceRows>;
  /**
   * MUT-483: everything a period figure reads, across the whole organization, in three queries in one snapshot: the
   * receivables that aren't deleted, the credits on them, and every payment of any status (one with no client too),
   * each with only the ledger fields. `currency` narrows all three; null reads every currency. Allocations and
   * installments are not read: a period figure is the ledger lines summed, and no line comes from them.
   */
  periodSources(organizationId: string, currency: string | null): Promise<PeriodSourceRows>;
  /** MUT-65: "Owed", written directly as origin ADJUSTMENT, agreementId null. */
  createAdjustment(input: CreateAdjustmentReceivableInput, at: Date): Promise<ReceivableRecord>;
  /**
   * MUT-65 undo: a soft-delete that refuses a receivable money has landed on.
   * The caller (routes/income.ts) checks `origin === 'ADJUSTMENT'` and the
   * ownership rule; the `paidMinor === 0n && creditedMinor === 0n` part is
   * re-asserted here, atomically, so a settle landing between that check and
   * this write cannot hide a row a POSTED payment is allocated to.
   *
   * Null for an id the organization never had. Otherwise the record as it now
   * stands: `deletedAt` set means it was voided (or already was); `deletedAt`
   * still null means the money guard refused, and the caller answers 409
   * ALREADY_SETTLED.
   */
  softDeleteAdjustment(organizationId: string, id: string, at: Date): Promise<ReceivableRecord | null>;
  /**
   * MUT-223: moves an Owed entry's `postingDate`, keeping `dueDate`, and bumps `version`. One conditional write: only a
   * live ADJUSTMENT row this user created, at `expectedVersion`. `not_found` covers every other row, so a stale
   * answer never reveals a row the user may not touch. MUT-392 (D3): a `dueDate`, when given, moves in the same write.
   */
  /** MUT-712: `anyMaker` (a Malafat firm, the role already checked) drops the maker condition: an Owed entry any app made. */
  redateAdjustment(organizationId: string, id: string, userId: string, expectedVersion: number, postingDate: IsoDate, dueDate?: IsoDate, anyMaker?: boolean): Promise<UpdateResult<ReceivableRecord>>;
}

// ---- Milestone 4: payments, allocations, credits ----------------------------

/** MUT-1448 (ADR-480): CARD and CHEQUE are additive; CASH and BANK unchanged. */
/** MUT-1481 (ADR-534): OTHER (e.g. Bit) names itself in the reference. */
export type PaymentMethod = 'CASH' | 'BANK' | 'CARD' | 'CHEQUE' | 'OTHER';
export type PaymentStatus = 'POSTED' | 'REVERSED';
/** MUT-61: who put a payment on the ledger. */
export type PaymentOrigin = 'INTEGRATION' | 'CAPTURE' | 'ISSUED_DOCUMENT';

export interface PaymentRecord {
  id: string;
  organizationId: string;
  /** Null for "Received" with no client (MUT-65); always set for a Malafat-fed payment. */
  customerId: string | null;
  /** Optional matter the money is for (MUT-65). Never set by a Malafat-fed payment, which carries the link through its allocations instead. */
  projectId: string | null;
  /** PAY-YYYY-NNNN, gap-free per organization and year. */
  number: string;
  currency: string;
  amountMinor: bigint;
  /** Σ allocations; unallocated = amount − allocated. 0 once reversed. */
  allocatedMinor: bigint;
  receivedOn: IsoDate;
  method: PaymentMethod;
  reference: string | null;
  /** MUT-481: the legal receipt's number (a label; not unique). Null on person-made payments. */
  receiptNumber: string | null;
  notes: string | null;
  status: PaymentStatus;
  reversedAt: Date | null;
  reversalReason: string | null;
  /** MUT-443 (ADR-225): why a correction reversed it (CREDIT_REASON_CODES); null on any other reversal and while POSTED. */
  reversalReasonCode: string | null;
  replacesPaymentId: string | null;
  requestId: string | null;
  /** Who captured it (MUT-65); null for a Malafat-fed payment, which has no session actor. */
  createdByUserId: string | null;
  /** MUT-61: INTEGRATION when Malafat's key recorded it, CAPTURE when a person did. */
  origin: PaymentOrigin;
  /** MUT-61: the capture surface (CaptureSourceSchema), or null — always null for INTEGRATION. */
  captureSource: string | null;
  /** MUT-660: marked "not for invoice" (due no document, outside Invoice income). */
  notForInvoice: boolean;
  /** MUT-1956 (S3b, ADR-705): the person pressed Skip (a private sale); absent on older records (reads false). */
  privateSale?: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  /** MUT-709: the recording request's key (`paymentRequestKey`); absent or null when it had none. */
  clientRequestKey?: string | null;
  /** MUT-1135 (epic MUT-790): the statement Confirm that recorded it (captureSource 'statement'); absent or null otherwise. */
  statementConfirmId?: string | null;
  /** MUT-2558 (ADR-760): the statement Confirm that linked a row to it (recorded by hand, then seen on the statement); absent or null: none. */
  statementLinkConfirmId?: string | null;
  /** MUT-2622 (ADR-796): what money in on a You is (MONEY_KINDS) and who it came from; absent or null everywhere else. */
  moneyKind?: string | null;
  payer?: string | null;
  /** MUT-1472 (ADR-482): the bank account the money went into (card income settles into one); absent or null = none named. */
  paymentAccountId?: string | null;
  /** MUT-1322 (ADR-705): the part of the amount withheld at source; money in = amount − withheld. Absent = 0 (records before it). */
  withheldMinor?: bigint;
  /** MUT-1322: the withholding percent chosen, in basis points; absent or null = none, or an amount was given. */
  withholdingRateBp?: number | null;
}

export interface AllocationRecord {
  id: string;
  organizationId: string;
  paymentId: string;
  receivableId: string;
  amountMinor: bigint;
  createdAt: Date;
  /**
   * MUT-444 (ADR-226): set once when a terms correction moved this row's money to the corrected charges. Every reader
   * counts live rows only (`releasedAt` null). Server-only: absent on rows a device makes (R14).
   */
  releasedAt?: Date | null;
  /** MUT-1015 (ADR-373): the apply request that wrote it; Postgres only (the memory store keeps it beside the rows). */
  clientRequestKey?: string | null;
}

export interface AllocationInput {
  receivableId: string;
  amountMinor: bigint;
}

export interface CreatePaymentInput {
  organizationId: string;
  customerId: string | null;
  projectId: string | null;
  currency: string;
  amountMinor: bigint;
  receivedOn: IsoDate;
  method: PaymentMethod;
  reference: string | null;
  /** MUT-481: required, so every writer says which it is; null for person-made payments. */
  receiptNumber: string | null;
  notes: string | null;
  replacesPaymentId: string | null;
  requestId: string | null;
  createdByUserId: string | null;
  /** MUT-61: required, so every writer says which it is. */
  origin: PaymentOrigin;
  captureSource: string | null;
  allocations: AllocationInput[];
  /** MUT-709: `paymentRequestKey` of the request that records it; unique per organization. */
  clientRequestKey?: string | null;
  /** MUT-1135: set only by a statement Confirm. */
  statementConfirmId?: string | null;
  /** MUT-2622: on the person's own You only. */
  moneyKind?: string | null;
  payer?: string | null;
  /** MUT-1472: the bank account it went into (rules.ts: income names a BANK account); absent or null = none. */
  paymentAccountId?: string | null;
  /** MUT-1443 (ADR-493): method CHEQUE only: its cheque, written in the same transaction (direction RECEIVED). */
  cheque?: NewCheque | null;
  /** MUT-1322 (ADR-705): the part of `amountMinor` withheld at source (0 < withheld < amount); absent = none. */
  withheldMinor?: bigint;
  withholdingRateBp?: number | null;
}

/**
 * MUT-61: a person's own "Received" — what `payments.capture` accepts. No
 * allocations, no replacement, no bank reference: by type, not by convention,
 * so the store-guard row that admits it (`capture`) can never write anything
 * Malafat would have to untangle.
 */
export interface CaptureReceivedInput {
  organizationId: string;
  customerId: string | null;
  projectId: string | null;
  currency: string;
  amountMinor: bigint;
  receivedOn: IsoDate;
  method: PaymentMethod;
  notes: string | null;
  requestId: string | null;
  createdByUserId: string;
  captureSource: string | null;
  /** MUT-709: as on CreatePaymentInput. */
  clientRequestKey?: string | null;
  /** MUT-1135: set only by a statement Confirm. */
  statementConfirmId?: string | null;
  /** MUT-2622: on the person's own You only. */
  moneyKind?: string | null;
  payer?: string | null;
  /** MUT-1472: the bank account it went into (rules.ts: income names a BANK account); absent or null = none. */
  paymentAccountId?: string | null;
  /** MUT-1443 (ADR-493): method CHEQUE only: its cheque, written in the same transaction. */
  cheque?: NewCheque | null;
}

/** MUT-2560: the reversal reason of a payment that turned out to be another one. */
export const SAME_PAYMENT_REASON = 'same_payment';

export interface JoinPair {
  keepId: string;
  keepVersion: number;
  dropId: string;
  dropVersion: number;
}

/** What a join did, enough to take it back; plain JSON (it is a Books check undo step). */
export interface PaymentJoin {
  keepId: string;
  keepVersion: number;
  dropId: string;
  dropVersion: number;
  /** The allocations the join wrote on the one that stays. */
  allocationIds: string[];
  invoiceIds: string[];
  /** The kept payment's own values before it. */
  before: { customerId: string | null; projectId: string | null; paymentAccountId: string | null; receiptNumber: string | null; statementLinkConfirmId: string | null; privateSale: boolean };
}

/** The reversal reason `payments.undoCapture` records (and the route audits). */
export const CAPTURE_UNDO_REASON = 'capture_undo';

/** MUT-1402: counts rows per currency, the most first and ties by currency code (ADR-004: never one number across currencies). */
/** MUT-2519: how many of these days (YYYY-MM-DD) fall in each month (YYYY-MM). */
export function tallyMonths(days: Iterable<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const day of days) out.set(day.slice(0, 7), (out.get(day.slice(0, 7)) ?? 0) + 1);
  return out;
}

export function tallyByCurrency(rows: Iterable<{ currency: string }>): Array<{ currency: string; count: number }> {
  const tally = new Map<string, number>();
  for (const { currency } of rows) tally.set(currency, (tally.get(currency) ?? 0) + 1);
  return [...tally].map(([currency, count]) => ({ currency, count })).sort((x, y) => y.count - x.count || (x.currency < y.currency ? -1 : 1));
}

/** MUT-1135: the capture source of an entry a statement Confirm made. */
export const STATEMENT_CAPTURE_SOURCE = 'statement';
/** ADR-201: written by a person's own agent (MCP), or confirmed from what it sent (MUT-1391). */
export const MCP_CAPTURE_SOURCE = 'mcp';
/** MUT-1391: an agent review has no file; the column says what its lines came as. */
export const AGENT_REVIEW_MIME = 'application/json';

/**
 * MUT-367 (D9): the statuses a person's own setup link (SETUP, RESET) works for: a PENDING_REVIEW person owns the
 * mailbox and may recover; a DISABLED one may not.
 */
export const SETUP_LINK_STATUSES: ReadonlySet<UserStatus> = new Set<UserStatus>(['ACTIVE', 'PENDING_REVIEW']);

/**
 * MUT-61: what `payments.undoCapture` did. `not-found` covers every payment that
 * is not this person's own capture in this organization, so a caller cannot
 * probe for other people's payments. `already-reversed` is only this person's own earlier undo; a capture the
 * integration reversed (any other reason) is `reversed-elsewhere`, so the person is never told they undid it.
 */
export type UndoCaptureResult = 'reversed' | 'already-reversed' | 'reversed-elsewhere' | 'allocated' | 'not-found';

export interface CreditInput {
  amountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  reason: string;
  /** MUT-480: a `CreditReasonCode` (VARCHAR in storage); null on credits made before reason codes. */
  reasonCode?: string | null;
  effectiveDate: IsoDate;
  requestId: string | null;
}

export interface CreditRecord extends CreditInput {
  id: string;
  organizationId: string;
  receivableId: string;
  reasonCode: string | null;
  createdAt: Date;
}

/**
 * MUT-61: how much of a payment is applied — `allocationStateOf` (payments/allocation-state.ts). A REVERSED payment
 * reads `unallocated` (reverse() zeroes allocatedMinor); the `allocationState` list filter matches POSTED payments only.
 */
export type AllocationState = 'unallocated' | 'partial' | 'allocated';

export interface PaymentFilter {
  customerId?: string;
  /** MAL-1935: only payments with no client; `customerId` beside it matches nothing. */
  noClient?: boolean;
  /**
   * A payment with at least one allocation on this project, OR (MUT-65) one whose own `projectId` names it — the
   * latter only while it has no allocations at all (MUT-61 D2): a captured matter is a hint until Malafat allocates.
   */
  projectId?: string;
  /** MUT-883: a payment with a live allocation on this receivable. */
  receivableId?: string;
  /** MUT-61. */
  origin?: PaymentOrigin;
  /** MUT-61: implies status POSTED. */
  allocationState?: AllocationState;
  status?: PaymentStatus;
  receivedBefore?: IsoDate;
  receivedAfter?: IsoDate;
  /** MUT-481: exact match. */
  receiptNumber?: string;
  /** MUT-507: the invoice inbox's candidates: exact amount, and currency. */
  amountMinor?: bigint;
  /** MUT-2210: the inbox's near matches: amounts within a range (minor units); `amountMinor` wins when both are set. */
  amountRange?: AmountRange;
  currency?: string;
}

/** MUT-443: what `payments.correct` writes: the original's reversal and its replacement, as one. */
export interface CorrectPaymentInput {
  /** The original's version as previewed; another version is StateConflict PREVIEW_STALE. */
  expectedVersion: number;
  /** Stored as `reversalReason` (the note, or the code when there is none). */
  reason: string;
  /** Stored as `reversalReasonCode` (CREDIT_REASON_CODES). */
  reasonCode: string;
  /** The new payment; the store sets `replacesPaymentId` to the original. */
  replacement: Omit<CreatePaymentInput, 'replacesPaymentId'>;
}

/** MUT-2558: which recorded payments a statement's money in may already be (every bound included). */
export interface NotOnStatementRange {
  receivedFrom: IsoDate;
  receivedTo: IsoDate;
  chequeFrom: IsoDate;
  chequeTo: IsoDate;
  limit: number;
}

export interface PaymentNotOnStatement {
  payment: PaymentRecord;
  customerName: string | null;
  cheque: { maturityOn: IsoDate; handedOn: IsoDate; state: ChequeState } | null;
}

/** MUT-2558: the payment a confirmed statement's row is, as it stands now: a corrected one is its replacement. */
export interface StatementRowPayment {
  rowKeySha256: string;
  /** False: the Confirm recorded it. */
  linked: boolean;
  paymentId: string;
  receivedOn: IsoDate;
  customerName: string | null;
  /** Reversed since, with nothing in its place. */
  reversed: boolean;
}

export interface PaymentRepository {
  /**
   * Payment + allocations + receivable sums/status + number, one transaction.
   * Throws InsufficientCapacity when a receivable can no longer absorb its allocation (a race the preview token did not catch).
   * MUT-2763: `onlyReplacement` refuses (StateConflict('payment', 'ALREADY_REPLACED'), nothing written) when another
   * payment stands for `replacesPaymentId` already, read while holding it: two at once never both carry what it withheld.
   */
  create(input: CreatePaymentInput, at: Date, options?: { onlyReplacement?: boolean }): Promise<{ payment: PaymentRecord; allocations: AllocationRecord[] }>;
  /**
   * MUT-1443 (ADR-493): a bundle of cheques: several payments, each with its allocations and its cheque, in one
   * transaction, in the order given (each stamped 1 ms after the one before). All or nothing, with `create`'s throws.
   */
  createMany(inputs: readonly CreatePaymentInput[], at: Date): Promise<Array<{ payment: PaymentRecord; allocations: AllocationRecord[] }>>;
  /**
   * MUT-2619: the bell's "money received": posted payments on these profiles created after `since` that someone other
   * than `userId` recorded, or Malafat did; a bank statement's batch is left out. Newest first, at most `limit`. The
   * caller passes only profiles where the person reads payments.
   */
  recentReceivedFromOthers(organizationIds: readonly string[], userId: string, since: Date, limit: number): Promise<PaymentRecord[]>;
  getById(organizationId: string, id: string): Promise<PaymentRecord | null>;
  list(organizationId: string, filter: PaymentFilter, page: PageRequest): Promise<Page<PaymentRecord>>;
  listAllocations(organizationId: string, paymentId: string): Promise<AllocationRecord[]>;
  /** MUT-175: the allocations of many payments in one read (oldest first); ids of another organization match nothing. */
  listAllocationsFor(organizationId: string, paymentIds: readonly string[]): Promise<AllocationRecord[]>;
  /** MUT-444: the live allocation rows of POSTED payments on these receivables, with their payments' fields, in one read. */
  listLiveAllocationsOn(organizationId: string, receivableIds: readonly string[]): Promise<LiveAllocationOn[]>;
  /**
   * MUT-2836: every allocation ever written of the payments the filter names (any of its parts), oldest first, on whatever
   * Owed. Payments reversed otherwise than by a returned cheque are left out: none of them has a document.
   */
  allocationHistory(organizationId: string, filter: AllocationHistoryFilter): Promise<AllocationHistoryRow[]>;
  /**
   * Appends allocations to a POSTED payment within its unallocated funds; same guarantees as create. Null when no such
   * payment. MUT-1015: `clientRequestKey` marks the rows a person's apply wrote (`allocationsByRequestKey`).
   */
  allocate(organizationId: string, paymentId: string, allocations: AllocationInput[], at: Date, clientRequestKey?: string | null): Promise<{ payment: PaymentRecord; allocations: AllocationRecord[] } | null>;
  /** MUT-1015 (ADR-373): the rows an earlier attempt of the same apply wrote (its `clientRequestKey`), oldest first. */
  allocationsByRequestKey(organizationId: string, clientRequestKey: RequestKeyMatch): Promise<AllocationRecord[]>;
  /**
   * Undoes every allocation, zeroes allocated_minor, marks REVERSED. `changed` is false when it already was.
   * MUT-456: `allocationsUndone` is counted inside the reversal's transaction, and `auditFor`'s rows are written in it
   * (only when something changed), so a reversal never commits without its record.
   */
  reverse(organizationId: string, paymentId: string, reason: string, at: Date, options?: { auditFor?: (result: { payment: PaymentRecord; allocationsUndone: number }) => AuditEventInput[] }): Promise<{ payment: PaymentRecord; changed: boolean; allocationsUndone: number } | null>;
  /**
   * MUT-443 (ADR-225): reverses a POSTED payment and records its replacement in one transaction, or writes nothing.
   * The replacement may re-pay what the original paid (its capacity counts what the reversal releases). It is stamped
   * `at` + 1 ms, so its statement line sorts after the reversal's. Throws StateConflict('payment', 'PAYMENT_NOT_POSTED')
   * when the original is REVERSED, StateConflict('payment', 'PREVIEW_STALE') when it is at another version, and
   * InsufficientCapacity / LockConflict as `create` does. Null when no such payment.
   */
  correct(organizationId: string, paymentId: string, input: CorrectPaymentInput, at: Date): Promise<{ reversed: PaymentRecord; payment: PaymentRecord; allocations: AllocationRecord[] } | null>;
  /**
   * MUT-1135: Needs invoice, where invoicing is off: POSTED Received a statement Confirm recorded with no live invoice
   * issued elsewhere attached (MUT-647); newest first, at most `limit`, each with its statement's month.
   */
  statementIncomeWithoutInvoice(organizationId: string, limit: number): Promise<Array<{ payment: PaymentRecord; statementMonth: string }>>;
  /** MUT-1402: how many statement incomes lack an invoice, per currency (the real total, not a page): most first, ties by currency code. */
  statementIncomeWithoutInvoiceCounts(organizationId: string): Promise<Array<{ currency: string; count: number }>>;
  /**
   * MUT-2558: POSTED payments no statement recorded or was linked to, received in the range, or by a cheque (not bounced or
   * returned) handed over or dated in the cheque range; newest first, at most `limit`, each with its client's name.
   */
  listNotOnStatement(organizationId: string, range: NotOnStatementRange): Promise<PaymentNotOnStatement[]>;
  /** MUT-709: the payment an earlier attempt of the same request recorded (any status), if any. */
  findByClientRequestKey(organizationId: string, clientRequestKey: RequestKeyMatch): Promise<PaymentRecord | null>;
  /** MUT-2622: what a received entry is and who it came from. Null: no such posted payment on this profile. */
  describe(organizationId: string, paymentId: string, patch: { moneyKind?: string | null; payer?: string | null }, at: Date): Promise<PaymentRecord | null>;
  /** The POSTED payment that names this one as replacesPaymentId, if any. */
  findReplacedBy(organizationId: string, paymentId: string): Promise<PaymentRecord | null>;
  /**
   * MUT-2763: the POSTED payment that stands for this money now, wherever it is in the chain of corrections this one
   * belongs to: above it, below it or beside it. Null when none does, so what it withheld is carried by no payment.
   */
  findStandingReplacement(organizationId: string, paymentId: string): Promise<PaymentRecord | null>;
  /**
   * MUT-61: a person's own Received — POSTED, origin CAPTURE, no allocations. Same numbering as create.
   * MUT-340: `postedCount` is the profile's POSTED payments (every origin) right after this one, counted in the same
   * transaction, under the (organization, year) counter lock, so two captures never read the same count.
   */
  capture(input: CaptureReceivedInput, at: Date): Promise<{ payment: PaymentRecord; postedCount: number }>;
  /**
   * MUT-61: reverse this person's own capture, only while nothing is allocated — one conditional write, so an
   * allocation that lands at the same moment either wins (→ `allocated`) or finds the payment reversed. Never
   * unwinds an allocation, unlike `reverse`.
   */
  undoCapture(organizationId: string, paymentId: string, userId: string, at: Date): Promise<{ result: UndoCaptureResult; payment: PaymentRecord | null }>;
  /**
   * MUT-223: moves a POSTED CAPTURE payment's `receivedOn` (allocations untouched) and bumps `version`; same
   * conditional-write and `not_found` rules as `receivables.redateAdjustment`. The number keeps its year.
   */
  /** MUT-712: `anyMaker` (a Malafat firm, the role already checked) drops the origin and maker conditions: any posted payment. */
  redateCapture(organizationId: string, paymentId: string, userId: string, expectedVersion: number, receivedOn: IsoDate, at: Date, anyMaker?: boolean): Promise<UpdateResult<PaymentRecord>>;
  /**
   * MUT-1472 (ADR-482): which bank account a POSTED payment went into (null names none), under the same who-may rule
   * as `redateCapture` (the person's own capture, or `anyMaker`). Changes no money; the version moves.
   */
  setPaymentAccount(organizationId: string, paymentId: string, userId: string, expectedVersion: number, paymentAccountId: string | null, at: Date, anyMaker?: boolean): Promise<UpdateResult<PaymentRecord>>;
  /**
   * MUT-481 (D5): sets or clears the receipt number of a POSTED payment on its version, bumping it. `stale` carries the
   * record (REVERSED, or another version) so the caller can tell the two apart; `not_found` for another organization.
   */
  /**
   * MUT-712: sets the client of a POSTED payment saved with none (an unsorted Received on a Malafat firm), unallocated.
   * `stale` also covers a payment that already has a client or an allocation, so the route re-reads to tell them apart.
   * `projectId` (MAL-1935): that client's matter; none keeps what the payment has.
   */
  linkCustomer(organizationId: string, paymentId: string, expectedVersion: number, customerId: string, at: Date, projectId?: string | null): Promise<UpdateResult<PaymentRecord>>;
  /**
   * MUT-2560 (ADR-815 d8): two payments that are the same money become one, in one transaction. The one that goes is
   * reversed (`SAME_PAYMENT_REASON`); the one that stays takes what it lacks: client, matter, bank account, receipt
   * number, statement row, the invoice copies, and what the other one paid as far as its own free amount reaches.
   * null when either is not this organization's, or moved since the versions given. Throws StateConflict for a refund,
   * and PeriodClosed for a closed month, as a reversal does.
   */
  joinSame(organizationId: string, pair: JoinPair, at: Date): Promise<PaymentJoin | null>;
  /** Takes a join back while neither payment moved since: the other one is posted again with what it paid. */
  splitSame(organizationId: string, join: PaymentJoin, at: Date): Promise<'done' | 'stale' | 'gone'>;
  /**
   * MUT-1956 (S3b, ADR-705): remembers that the person pressed Skip (a private sale) for a POSTED Received with no client.
   * Not a correction of the money: no version bump. A payment with a client, or another organization's, is left as is.
   */
  markPrivateSale(organizationId: string, paymentId: string, at: Date): Promise<void>;
  setReceiptNumber(organizationId: string, paymentId: string, expectedVersion: number, receiptNumber: string | null, at: Date): Promise<UpdateResult<PaymentRecord>>;
}

export interface ExternalReferenceRepository {
  link(input: LinkExternalReferenceInput, at: Date): Promise<ExternalReferenceRecord>;
  findByExternalId(organizationId: string, provider: IntegrationProvider, entityType: ExternalEntityType, externalId: string): Promise<ExternalReferenceRecord | null>;
  findByExternalIds(organizationId: string, provider: IntegrationProvider, entityType: ExternalEntityType, externalIds: string[]): Promise<ExternalReferenceRecord[]>;
  findByEntities(organizationId: string, entityType: ExternalEntityType, entityIds: string[]): Promise<ExternalReferenceRecord[]>;
}

// ---- MUT-37: operator-provisioned users and memberships (ADR-037) -----------

/** MUT-367: PENDING_REVIEW = a self-service signup waiting for the operator (ADR-159 §7a); it can't sign in. */
export type UserStatus = 'ACTIVE' | 'DISABLED' | 'PENDING_REVIEW';

/** MUT-367: what the signup screen made of an address's domain (server/src/email/domains). */
export type EmailDomainClass = 'BUSINESS' | 'BUSINESS_UNVERIFIED' | 'WEBMAIL';
export type UserLocale = 'en' | 'ar' | 'he';

/**
 * A person who may sign in to the hosted portal. Not organization-scoped: one
 * person can belong to several firms through memberships. `email` is stored
 * normalised (auth/users.ts `normalizeEmail`); callers normalise before lookup.
 * `failedSignIns` / `lockedUntil` / `lastSignInAt` are written by sign-in (MUT-38).
 */
/** MUT-1044 (ADR-378): the phone made the account from an emailed code. */
export type SignedUpVia = 'DEVICE_CODE';

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  /** MUT-235: null until the person sets one through their setup link, and after an operator reset with `lock`. */
  passwordHash: string | null;
  locale: UserLocale;
  status: UserStatus;
  failedSignIns: number;
  lockedUntil: Date | null;
  passwordChangedAt: Date;
  /** MUT-596: false while the only password is the random one Sign in with Malafat gave the account. */
  passwordChosen: boolean;
  /**
   * MUT-1044 (ADR-378): 'DEVICE_CODE' for an account the phone created from an emailed code (a random password,
   * `passwordChosen` false, and the emailed code is its own way in). Absent or null for every other account.
   */
  signedUpVia?: SignedUpVia | null;
  lastSignInAt: Date | null;
  /** MUT-366 (D18): when the person proved they read this address (a signup or a mailed recovery link); null until then. */
  emailVerifiedAt: Date | null;
  /** MUT-191: the Malafat suggestion preferences; null until the person first changes them (= on, nothing dismissed). */
  malafatSuggestions: MalafatSuggestionsRecord | null;
  /** MUT-418: the person's answers to the trial's card prompt; null until the first one (billing/trial-prompt.ts). */
  trialPrompt: TrialPromptRecord | null;
  /** MUT-333 (ADR-188): set while the account is closing (30 days' grace, then the hard delete); null otherwise. */
  closure: AccountClosureRecord | null;
  /** MUT-459 (ADR-212): when the CLI made this person an operator; null when they are not one. */
  operatorAt: Date | null;
  /** MUT-787: when the person chose "a business" (signup or a business profile); null = not set. A role, not a grant. */
  businessAt: Date | null;
  /** MUT-787: the operator's accountant role; null = not an accountant. Set and cleared with desk approval. */
  accountantAt: Date | null;
  /** MUT-787 (ADR-363): when the person chose "for my own expenses" (signup choice) or turned business off; null = none recorded. */
  privateChosenAt: Date | null;
  /** MUT-535 (D6): the monthly summary mail; null = the default (on, without Malafat-covered profiles). */
  monthlySummaryMail: MonthlySummaryChoice | null;
  /** MUT-675: when the person dismissed the Get started card; null = not dismissed. */
  getStartedDismissedAt: Date | null;
  /** MUT-1654 (ADR-497 D11): the Books check period the person last chose; null = the default (M3). */
  booksCheckWindow: BooksCheckWindow | null;
  /** MUT-2121 (epic MUT-2120): the profile logging starts in, set by the person; null = none. A stale id (profile gone) reads as null in /v1/me. Optional so the signed-out portal's on-device snapshot format is unchanged. */
  defaultProfileId?: string | null;
  /** MUT-2121: true while the person has hidden their own Personal profile (profile-visibility.ts); absent = false. */
  personalHidden?: boolean;
  /** MUT-762: the person's own phone number as typed (validated by routes/phone.ts); null = none. Personal data: never logged. */
  phone: string | null;
  /** ADR-279: promotional mail (the come-back offer); 'OFF' once the person opted out, null = the default (on). */
  offerMail: OfferMailChoice | null;
  /** MUT-615: the reminder mail categories turned off (email/mail-categories.ts); absent or empty = every category on. Optional so the signed-out portal's on-device snapshot format is unchanged. */
  mailPrefs?: MailPrefs;
  createdAt: Date;
  updatedAt: Date;
}

/** ADR-279: the one stored choice for promotional mail; turning it back on stores null. */
export type OfferMailChoice = 'OFF';
/** MUT-615: the categories a person can switch (their mail's List-Unsubscribe turns the matching one off). */
export type MailCategory = 'accountantNotices' | 'periodNotices' | 'dailyCheckin' | 'pilotEnd' | 'productNews' | 'documentNotices' | 'weeklyGuide' | 'teamNotices';
export type MailPrefs = Partial<Record<MailCategory, 'OFF'>>;
export const MAIL_CATEGORIES: readonly MailCategory[] = ['accountantNotices', 'periodNotices', 'dailyCheckin', 'pilotEnd', 'productNews', 'documentNotices', 'weeklyGuide', 'teamNotices'];
/** The stored JSON as MailPrefs: only known categories set to 'OFF' survive. */
export function mailPrefsOf(raw: unknown): MailPrefs {
  const out: MailPrefs = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const category of MAIL_CATEGORIES) if ((raw as Record<string, unknown>)[category] === 'OFF') out[category] = 'OFF';
  }
  return out;
}

/** MUT-459: mark or unmark an operator. `audit` is written in the same transaction, and only when the mark changes. */
export interface SetOperatorInput {
  userId: string;
  operator: boolean;
  at: Date;
  audit: AuditEventInput[];
}

/** MUT-333 (D18): a closing account's state, on the user row. */
export interface AccountClosureRecord {
  requestedAt: Date;
  /** requestedAt + 30 days: from here the account is gone to the person, and the hourly job deletes it. */
  deleteAfter: Date;
  /** D1: the Stripe subscriptions the closing set to end at their period end ("Keep my account" turns these back on). */
  endedSubscriptionIds: string[];
  /** R1: the hard delete's claim. Once set, the closing can no longer be cancelled. */
  purgeStartedAt: Date | null;
  /** R13: the last purge attempt, so failing people go to the back of the queue. */
  purgeLastTriedAt: Date | null;
}

/** MUT-418: the first-run step's answer. "Not now" and closing the step are both `skipped` (D13). */
export type TrialWelcomeAnswer = 'accepted' | 'skipped';

/** MUT-418 (D1, D2): JSON on the user row, so its instants are ISO strings. */
export interface TrialPromptRecord {
  /** When the person answered the first-run step; null until then. Set once: the first answer wins. */
  welcomedAt: string | null;
  welcomeAnswer: TrialWelcomeAnswer | null;
  /** The Home banner stays hidden until then (the portal still shows it in the trial's last 3 days). */
  bannerSnoozedUntil: string | null;
}

export type TrialPromptAction = 'welcome-accepted' | 'welcome-skipped' | 'banner-snoozed';

/** A contextual Malafat suggestion a person can retire (MUT-189). */
export type MalafatMoment = 'business-profile' | 'client-threshold' | 'second-business';

/** MUT-535 (D6, D7): `OFF`, or `ON_ALL` (also the profiles Malafat covers). The default is stored as null. */
export const MONTHLY_SUMMARY_CHOICES = ['OFF', 'ON_ALL'] as const;
export type MonthlySummaryChoice = (typeof MONTHLY_SUMMARY_CHOICES)[number];

export interface MalafatSuggestionsRecord {
  off: boolean;
  /** Retired for good; only ever grows. Stored in the moments' fixed order. */
  dismissed: MalafatMoment[];
}

/** One change: switch on/off, and/or retire moments (added to what is stored, never replacing it). */
export interface MalafatSuggestionsChange {
  off?: boolean;
  dismiss?: MalafatMoment[];
}

/**
 * A user is always created with their personal organization (MUT-120) and its
 * membership, plus a firm membership when `organizationId` is given, in one
 * transaction. The caller names the personal organization; the store marks it.
 */
export interface CreateUserInput {
  email: string;
  displayName: string;
  /** MUT-235: the operator surface always passes null; the person sets a password through their setup link. */
  passwordHash: string | null;
  locale: UserLocale;
  /** The firm this user belongs to, if any. */
  organizationId?: string;
  personal: { name: string; slug: string; defaultCurrency: string; timezone: string };
  /** MUT-596: false for an account Sign in with Malafat creates with a random password nobody knows. Default true. */
  passwordChosen?: boolean;
  /** BAR-38: an account made from an Identity-verified mailbox is verified from the start. Absent = null (not verified). */
  emailVerifiedAt?: Date | null;
  /** MUT-1044 (ADR-378): how a self-made account came to be, when sign-in needs to know. Absent = null. */
  signedUpVia?: SignedUpVia | null;
  /**
   * MUT-235 (review fix): the person's first setup link, written in the same transaction as the user, so a
   * create never leaves an account with neither a password nor a link. UniqueViolation on a duplicate digest.
   */
  setupLink?: { tokenDigest: string; purpose: PersonSetupLinkPurpose; expiresAt: Date };
  /** MUT-2375 (ADR-728): what whoever opens the account recorded about marketing_email, in the same transaction. Absent = none. */
  consentChange?: Omit<ConsentEventRecord, 'userId'> | null;
  at: Date;
}

/** MUT-2856: the money right as the column keeps it; NONE is no value (auth/money-rights.ts). */
export type StoredMoneyRight = 'SEE' | 'RECORD' | 'MANAGE';
export type MoneyRightHeld = 'NONE' | StoredMoneyRight;
/** MUT-2863: what a Partner may ask for somebody: a right, or owning the business. */
export type GivenMoneyRight = MoneyRightHeld | 'OWNER';

/** The access join: a user may see an organization's hosted profile. Access/no-access only. */
export interface MembershipRecord {
  userId: string;
  organizationId: string;
  /**
   * MUT-300: OWNER by default, BOOKKEEPER for a new member of an organization whose firm features are on (eng review D3).
   * MUT-373: on an owned Business profile an OWNER member is a co-owner — read only through `ownsProfile`.
   */
  role: MembershipRole;
  createdAt: Date;
  /** MUT-2856: set once a money right was given or taken here; absent = never, and the role decides. Read through `heldMoneyRight`. */
  moneyRight?: StoredMoneyRight | null;
  moneyRightByUserId?: string | null;
  moneyRightAt?: Date;
  /** MUT-2863: this OWNER is one through Malafat's Partner role, and stops being one with it. Absent for an owner in their own right. */
  ownerThroughMalafatAt?: Date;
}

export interface UserRepository {
  /**
   * UniqueViolation on email; ForeignKeyViolation on an unknown organization. Either way
   * nothing is left behind. `memberships` is the personal one first, then the firm's.
   */
  create(input: CreateUserInput): Promise<{ user: UserRecord; memberships: MembershipRecord[]; personalOrganization: Organization }>;
  getById(id: string): Promise<UserRecord | null>;
  findByEmail(normalizedEmail: string): Promise<UserRecord | null>;
  /** Replaces the hash, stamps passwordChangedAt and clears failedSignIns / lockedUntil. */
  setPassword(id: string, passwordHash: string, at: Date): Promise<UserRecord | null>;
  setStatus(id: string, status: UserStatus, at: Date): Promise<UserRecord | null>;
  /** MUT-459: `changed` is false when the person already was (or wasn't) one; null for an unknown person. */
  setOperator(input: SetOperatorInput): Promise<{ user: UserRecord; changed: boolean } | null>;
  /** MUT-38: one more failed sign-in; `lockUntil` persists a lock when the throttle just imposed one. */
  recordFailedSignIn(id: string, at: Date, lockUntil: Date | null): Promise<UserRecord | null>;
  /** MUT-38: stamps lastSignInAt and clears failedSignIns / lockedUntil. */
  recordSignIn(id: string, at: Date): Promise<UserRecord | null>;
  /**
   * MUT-191: applies one change atomically: `off` replaces, `dismiss` is unioned into what is stored, so two
   * devices or tabs never undo each other's dismissals. Null for an unknown user.
   */
  updateMalafatSuggestions(id: string, change: MalafatSuggestionsChange, at: Date): Promise<UserRecord | null>;
  /**
   * MUT-675: the Get started card's dismissal. A time is stored only while none is (the first dismissal's time is
   * kept, so a repeat or a second device changes nothing); null clears it. Null for an unknown user.
   */
  setGetStartedDismissedAt(id: string, dismissedAt: Date | null, at: Date): Promise<UserRecord | null>;
  /**
   * MUT-787 (ADR-363): gives the person the business role (`businessAt`) while none is stored; the first time is kept, so a
   * repeat, a second business profile or a second device changes nothing. The role is never turned off. Null for an unknown user.
   */
  markBusiness(id: string, at: Date): Promise<UserRecord | null>;
  /**
   * MUT-787 (ADR-363): the signup choice for an existing account (POST /v1/me/signup-choice). `business` sets
   * `businessAt` when unset; `private` sets `privateChosenAt` when unset and never clears `businessAt`. Idempotent.
   * Null for an unknown user.
   */
  recordSignupChoice(id: string, choice: SignupChoice, at: Date): Promise<UserRecord | null>;
  /** MUT-535 (D6): stores the monthly summary choice (null = the default). Null for an unknown user. */
  setMonthlySummaryMail(id: string, choice: MonthlySummaryChoice | null, at: Date): Promise<UserRecord | null>;
  /** MUT-762: stores the person's own phone (null clears it). Null for an unknown user. */
  setPhone(id: string, phone: string | null, at: Date): Promise<UserRecord | null>;
  /** MUT-1013: the person's AI receipt reading choice (receipts/ai/consent.ts). Null for an unknown user. */
  receiptAiOf(id: string): Promise<ReceiptAiState | null>;
  /**
   * MUT-1013: on (`consent` given: the time is `at`, the version stored) or off (null: time and version cleared), with
   * the audit rows (`user.receipt_ai_changed`) in the same transaction. Null for an unknown user.
   */
  setReceiptAi(id: string, consent: { version: string } | null, at: Date, audit: readonly AuditEventInput[]): Promise<ReceiptAiState | null>;
  /** MUT-1013 (AC12): the review offer answered "Not now" under `version`. Idempotent. Null for an unknown user. */
  dismissReceiptAiOffer(id: string, version: string, at: Date): Promise<ReceiptAiState | null>;
  /**
   * MUT-1013 (AC10): takes the one-time 30-day backfill: true only for the call that stamps `receiptAiBackfilledAt`
   * (a conditional write), so turning it off and on again, or two devices at once, never run it twice.
   */
  claimReceiptAiBackfill(id: string, at: Date): Promise<boolean>;
  /** ADR-279: stores the promotional-mail opt-out (null = the default, on). Null for an unknown user. */
  setOfferMail(id: string, choice: OfferMailChoice | null, at: Date): Promise<UserRecord | null>;
  /** MUT-615: turns one reminder mail category off or back on (idempotent). Null for an unknown user. */
  setMailCategory(id: string, category: MailCategory, off: boolean, at: Date): Promise<UserRecord | null>;
  /** MUT-418: applies one trial-prompt action under a row lock (billing/trial-prompt.ts). Null for an unknown user. */
  updateTrialPrompt(id: string, action: TrialPromptAction, at: Date): Promise<UserRecord | null>;
  /** MUT-684 (D18): sets the person's language (the one mails and pushes read). Null for an unknown user. */
  setLocale(id: string, locale: UserLocale, at: Date): Promise<UserRecord | null>;
  /** MUT-1654: remember the person's Books check period (last write wins); null when the person does not exist. */
  setBooksCheckWindow(id: string, window: BooksCheckWindow, at: Date): Promise<UserRecord | null>;
  /** MUT-2121: the person's default profile and Personal's hidden flag; a key left out is unchanged, `defaultProfileId: null` clears. One atomic write. */
  setProfilePreferences(id: string, prefs: { defaultProfileId?: string | null; personalHidden?: boolean }, at: Date): Promise<UserRecord | null>;
  /**
   * MUT-237: a signed-in person changes their own password. One transaction under the same row-lock
   * discipline ADR-088 §7a added for `--lock`/redeem: sets the password (clearing any lockout), revokes
   * every other session for this user — web and device, `exceptSessionId` stays live — and appends `audit`.
   * Null for an unknown user. StateConflict('user', 'CREDENTIAL_CHANGED') and nothing written when, under the
   * lock, the stored hash is no longer `verifiedPasswordHash` or `exceptSessionId` is not this person's live
   * session: another change (or an operator lock) committed first (MUT-238 review). With `rotation` (MUT-262) the kept
   * session is replaced by a new one rather than re-stamped.
   */
  changePassword(input: ChangePasswordInput): Promise<UserRecord | null>;
  /**
   * MUT-333 (ADR-188): the person closes their account. One transaction under the user-row lock: sets the closure,
   * revokes every other session (web and device; `exceptSessionId` stays live) and appends `audit`. Null for an
   * unknown user. StateConflict('user', 'ALREADY_CLOSING') and nothing written when the account is already closing;
   * StateConflict('user', 'CREDENTIAL_CHANGED') when `exceptSessionId` is no longer this person's live session.
   */
  requestClosure(input: RequestClosureInput): Promise<UserRecord | null>;
  /**
   * MUT-2653 (ADR-797): the person's billing accounts that pay for an MTB3A line with no end arranged, which refuse a
   * closure until handed over or stopped. None while BILLING_ENGINE is off.
   */
  billingPayerHoldsOf(userId: string, at: Date): Promise<Array<{ id: string; name: string }>>;
  /**
   * MUT-333: "Keep my account". Clears the closure and appends `audit`, under the user-row lock, only while the
   * deadline is still ahead and the hard delete hasn't claimed the account (R1, R2). Null otherwise (not closing, too
   * late, or claimed): nothing written. Returns the closure that ended, so the caller can turn its subscriptions back on.
   */
  cancelClosure(input: { userId: string; at: Date; audit: AuditEventInput[] }): Promise<{ user: UserRecord; ended: AccountClosureRecord } | null>;
  /** MUT-324: the person's acceptance of the highest terms version they accepted; null if they never accepted any. */
  latestTermsAcceptance(userId: string): Promise<TermsAcceptanceRecord | null>;
  /**
   * MUT-324: idempotent on (userId, version): an existing acceptance is kept unchanged (`created: false`) and
   * `audit` is not written; otherwise the row and `audit` are written in one transaction. It answers only whether
   * the row is new: nobody reads the row back (review pass 2; `latestTermsAcceptance` reads it).
   * ForeignKeyViolation on an unknown user.
   */
  acceptTerms(input: AcceptTermsInput): Promise<{ created: boolean }>;
  /**
   * MUT-324 T1 (operator only): every user, ordered by email, with the highest terms version they accepted (null if
   * none) and, MUT-354, the client release recorded with that acceptance (null if none).
   */
  listLatestTermsVersions(): Promise<Array<{ userId: string; email: string; status: UserStatus; latestVersion: string | null; latestClientRelease: string | null }>>;
  /**
   * MUT-527 (operator only): one page of every account, newest sign-in first (never signed in last), then newest
   * created, then id descending; each with the features that are on (sorted). `q`, when given, keeps the accounts whose
   * email or display name contains it, ignoring case; `%` and `_` are plain text. `nextCursor` is null on the last page.
   */
  listForOperator(input: { q: string | null; limit: number; cursor: OperatorAccountCursor | null; pilot?: boolean | undefined }): Promise<{ items: OperatorAccountListItem[]; nextCursor: OperatorAccountCursor | null }>;
  /** MUT-2266 (operator only): the site page that brought the account's sign-up; null for any other account (or none). */
  siteAcquisitionOf(userId: string): Promise<SiteAcquisition | null>;
  /**
   * MUT-2268 (operator only): every account created at or after `since` with a site acquisition, oldest first, and
   * whether it pays (a Stripe subscription that is active or past due). The caller turns these into counts.
   */
  siteSignupsSince(since: Date): Promise<Array<{ userId: string; acquisition: SiteAcquisition; paying: boolean }>>;
}

/** MUT-787 (ADR-363): the signup choice: "For a business" or "For my own expenses". */
export type SignupChoice = 'business' | 'private';

/** MUT-527: where the operator's account list continues: the last row's sort key. */
export interface OperatorAccountCursor {
  lastSignInAt: Date | null;
  createdAt: Date;
  id: string;
}

export interface OperatorAccountListItem {
  user: UserRecord;
  features: string[];
  /** MUT-757: the person's pilot grants (a cohort, not ACCOUNTANT), revoked and ended ones included; empty for most. */
  pilotGrants: OperatorPilotGrant[];
  /** MUT-777 (ADR-333): the person's yes to watched sessions, and when; null = not asked or no. */
  pilotWatchConsentAt: Date | null;
}

/** MUT-757 (ADR-297): one pilot grant as the operator's account list reads it, with the referring accountant. */
export interface OperatorPilotGrant {
  cohort: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  referredBy: { id: string; email: string; displayName: string } | null;
}

/** MUT-324 (ADR-102): one person's acceptance of one terms version, tied to the exact text by its sha256. */
export interface TermsAcceptanceRecord {
  userId: string;
  /** An ISO date: the version's name and its release order. */
  version: string;
  /** The language of the text the person read. */
  locale: TermsLocale;
  /** sha256 of that language's frozen content file (server/src/legal.ts). */
  textSha256: string;
  surface: TermsSurface;
  /** MUT-354: the client release that showed the terms, as the client sent it; null from a client that sent none. */
  clientRelease: string | null;
  acceptedAt: Date;
}

export interface TermsAcceptanceInput {
  version: string;
  locale: TermsLocale;
  textSha256: string;
  surface: TermsSurface;
  clientRelease: string | null;
}

export interface AcceptTermsInput extends TermsAcceptanceInput {
  userId: string;
  at: Date;
  /** Written in the same transaction, only when the acceptance is new. */
  audit: AuditEventInput[];
}

export interface ChangePasswordInput {
  userId: string;
  passwordHash: string;
  /** The hash the caller's current password was verified against; the change is refused if it moved since. */
  verifiedPasswordHash: string;
  /** This session keeps working; every other session for this user is revoked. Must be the caller's own live session. */
  exceptSessionId: string;
  /**
   * MUT-262 (TD-158): replace the kept session instead of re-stamping it. It is revoked (`password_rotated`) and a new
   * session opens under `tokenDigest` with its kind, user agent, passkey and absolute deadline; idle is `at + idleMs`,
   * never past that deadline. A new row, not a digest swap: the middleware's stale path revokes by the old digest's id.
   * UniqueViolation on a digest already in use, and then nothing is written.
   */
  rotation?: { tokenDigest: string; idleMs: number };
  at: Date;
  /** Written in the same transaction. */
  audit: AuditEventInput[];
  /**
   * MUT-434 (D11): every live OAuth grant is revoked (`password_changed`) in the same transaction, always; these rows
   * are written only when there was one to revoke.
   */
  agentGrantAudit?: AuditEventInput[];
}

/** MUT-333: what `users.requestClosure` writes. */
export interface RequestClosureInput {
  userId: string;
  at: Date;
  deleteAfter: Date;
  /** D1: the Stripe subscriptions this closing set to end at their period end. */
  endedSubscriptionIds: string[];
  /** The closing session stays live, so the person sees the closing page; every other session is revoked. */
  exceptSessionId: string;
  /** Written in the same transaction. */
  audit: AuditEventInput[];
}

/** MUT-373: one owner of a profile, for /v1/me and the profile responses. */
export interface ProfileOwnerEntry {
  organizationId: string;
  userId: string;
  displayName: string;
  email: string;
  /** When their membership began, so owners list in the order they joined. */
  createdAt: Date;
}

export type GrantOwnerResult =
  | { kind: 'granted'; membership: MembershipRecord; created: boolean }
  | { kind: 'not_found' }
  /** The built-in personal profile: never anyone else's. */
  | { kind: 'personal_profile' }
  /** An owned profile typed PERSONAL. */
  | { kind: 'not_business' }
  /** Not an owned profile (an operator firm or a Malafat-fed one): roles on firms are MUT-305's. */
  | { kind: 'not_co_ownable' }
  /** The profile already has `max` owners, the creator included. */
  | { kind: 'limit'; count: number }
  /** Already a member with another role (eng review D7: role changes are MUT-305's). */
  | { kind: 'role_conflict'; role: MembershipRole };

export interface RemoveOwnerInput {
  organizationId: string;
  /** The owner leaving or being removed. */
  userId: string;
  /** Who asks: the same person (leave) or the profile's creator (remove). */
  actorId: string;
  at: Date;
  requestId: string | null;
}

/** MUT-834: an immediate handover (the operator's). */
export interface HandOverInput {
  organizationId: string;
  /** The main owner handing over; null = whoever is the main owner now (the operator). */
  fromUserId: string | null;
  toUserId: string;
  /** The owned-profile cap the receiver is checked against (`ownedProfileCap`). */
  maxOwnedProfiles: number;
  /** The receiver's plan's business cap where one is enforced (`businessCapFor`), else null. */
  businessCap: number | null;
  reason: 'handover' | 'operator';
  at: Date;
  actor: { actorType: AuditActorType; actorId: string | null; requestId: string | null };
}

export type HandOverResult = { kind: 'handed_over'; organization: Organization; fromUserId: string } | { kind: 'not_found' } | HandoverRefusal;

export type RemoveOwnerResult =
  | { kind: 'removed'; reason: 'left' | 'removed' }
  /** The caller can't see the profile, or the person named isn't a co-owner of it. */
  | { kind: 'not_found' }
  /** The caller is a member but not an owner. */
  | { kind: 'not_owner' }
  /** The main owner can't leave while they are the main owner: they hand over first (MUT-834), then leave. */
  | { kind: 'creator_cannot_leave' }
  /** Only the creator removes someone else. */
  | { kind: 'not_creator' };

/** MUT-305 (§2.9): what `memberships.setRole` writes. */
export interface SetRoleInput {
  organizationId: string;
  userId: string;
  role: MembershipRole;
  at: Date;
  /** `membership.role_changed`; its metadata gets `{ from, to }`. Written in the same transaction, only when the role changes. */
  audit: AuditEventInput;
}

export type SetRoleResult =
  | { kind: 'updated'; membership: MembershipRecord; from: MembershipRole }
  | { kind: 'unchanged'; membership: MembershipRecord }
  /** No such organization, or the person isn't a member of it. */
  | { kind: 'not_found' }
  /** Roles don't apply here: firm features are off and Malafat doesn't sync its members. */
  | { kind: 'not_firm' }
  /** Malafat syncs this firm's members, and their roles with them (MUT-594). */
  | { kind: 'managed_in_malafat' }
  /** An owned profile's creator stays OWNER (no ownership transfer, MUT-373 D3). */
  | { kind: 'creator' }
  /** The firm would be left with no OWNER (ADR-099 D4). */
  | { kind: 'last_owner' };

/** MUT-1893: what `memberships.addFromTeam` writes. The caller has checked that the person is on the business's team. */
export interface AddFromTeamInput {
  organizationId: string;
  userId: string;
  role: MembershipRole;
  at: Date;
  /** The plan's staff seats; null = no limit. Checked under the organization's row lock. */
  maxStaff: number | null;
  /** `membership.granted`; its metadata gets `{ role }`. Written in the same transaction. */
  audit: AuditEventInput;
}

export type AddFromTeamResult =
  | { kind: 'added'; membership: MembershipRecord }
  /** They hold a role here already: nothing is changed (a role is changed with `setRole`). */
  | { kind: 'already_member' }
  | FirmInvitationRefusal;

/** MUT-2856: what `memberships.setMoneyRight` writes. The caller has checked who gives it and, for more than they had, that the person is on the team. */
export interface SetMoneyRightInput {
  organizationId: string;
  userId: string;
  right: MoneyRightHeld;
  at: Date;
  /** False: a right above the one held is refused (`raise_refused`), whatever the caller read before. */
  mayRaise: boolean;
  /** The plan's staff seats, for somebody who had no role here; null = no limit. */
  maxStaff: number | null;
  /** `member.money_right_changed`; its metadata gets `{ from, to }`. Written in the same transaction, only when something changed. */
  audit: AuditEventInput;
}

/** MUT-2856: what the firm's key may do with a right: take from it, never add. */
export type LowerMoneyRightInput = Omit<SetMoneyRightInput, 'mayRaise' | 'maxStaff'> & {
  /** MUT-2863: the other owners the Team service has on the team now. With none of them left, an ownership made through Malafat stays. */
  ownersOnTeam: readonly string[];
};

/** MUT-2863: what `memberships.makeOwner` writes. The caller has checked who asks and that the person is on the team. */
export interface MakeOwnerInput {
  organizationId: string;
  userId: string;
  /** The person's Barmajiyat account: it must be the one connected to `userId`. */
  uid: string;
  /** The owner who asks, read again under the lock. */
  byUserId: string;
  at: Date;
  maxOwners: number;
  /** `member.money_right_changed`; its metadata gets `{ from, to: 'OWNER' }`. Written in the same transaction, only when something changed. */
  audit: AuditEventInput;
}

export type MakeOwnerRefusal =
  /** No such business or person, or one this never touches (a personal profile, the store reviewers' business). */
  | { kind: 'not_found' }
  /** Whoever asks is no owner of it now. */
  | { kind: 'not_owner' }
  /** The Barmajiyat account is not connected to this MTB3A account. */
  | { kind: 'no_account' }
  | { kind: 'owner_limit'; used: number; cap: number };

export type MakeOwnerResult = { kind: 'set' | 'unchanged'; membership: MembershipRecord } | MakeOwnerRefusal;

export type SetMoneyRightResult =
  | { kind: 'set'; membership: MembershipRecord; from: GivenMoneyRight | null }
  | { kind: 'unchanged'; membership: MembershipRecord }
  | { kind: 'seat_limit'; used: number; cap: number }
  | { kind: 'not_found' }
  /** An owner's rights are their role's: never given, never taken, but for an ownership made through Malafat (`lowerMoneyRight`). */
  | { kind: 'owner' }
  | { kind: 'raise_refused' };

/** MUT-306: what `memberships.removeMember` writes. */
export interface RemoveMemberInput {
  organizationId: string;
  userId: string;
  at: Date;
  /** `member.removed`; its metadata gets `{ role }`. Written in the same transaction, only when the member is removed. */
  audit: AuditEventInput;
  /**
   * BAR-46: the Team service removed the person and MTB3A copies it (`team:copy-back`): allowed on any business, and
   * ends what a Malafat seat removal ends (clients' payroll, delegated grants). The creator and the last OWNER still stay.
   */
  byTeam?: true;
}

export type RemoveMemberResult =
  | { kind: 'removed'; role: MembershipRole }
  | Extract<SetRoleResult, { kind: 'not_found' | 'not_firm' | 'managed_in_malafat' | 'creator' | 'last_owner' }>;

export interface MembershipRepository {
  /**
   * Idempotent: an existing membership is returned unchanged with `created: false`. ForeignKeyViolation on an unknown user or organization.
   * MUT-300: a new membership is BOOKKEEPER when the organization's firm features are on, OWNER otherwise (inert).
   */
  grant(userId: string, organizationId: string, at: Date): Promise<{ membership: MembershipRecord; created: boolean }>;
  /** True when a membership was removed. */
  revoke(userId: string, organizationId: string): Promise<boolean>;
  /**
   * MUT-373 (operator): makes `userId` a co-owner — an OWNER member — of an owned BUSINESS profile, in one
   * transaction holding the organization's row, so two grants can never pass `maxOwners` and a retype can't slip
   * in between (outside voice OV3). Idempotent for an existing OWNER. `audit` (`membership.granted`, role OWNER)
   * commits in the same transaction when the membership is created, and on a confirm when the person holds no such
   * row yet: pre-roll recognizes a co-owner only by it, so confirming a flagged membership must leave one.
   */
  grantOwner(userId: string, organizationId: string, at: Date, maxOwners: number, audit: AuditEventInput): Promise<GrantOwnerResult>;
  /**
   * MUT-373: a co-owner leaves, or the creator removes one, under the organization's row lock. Deletes the
   * membership only (their records stay, attributed to them) and writes `membership.revoked` (actor USER,
   * metadata.reason left|removed) in the same transaction (eng review A6).
   */
  removeOwner(input: RemoveOwnerInput): Promise<RemoveOwnerResult>;
  /**
   * MUT-834 (ADR-387 amendment): the main owner hands the profile over to a co-owner, at once (the operator's
   * `transfer-owner`; a requested handover's accept runs the same writes through `ownerInvites.answerHandover`). One
   * transaction under the organization's row lock: `handoverRefusal` on rows read there (the receiver's owned count
   * included), then `ownerUserId` moves, the old main owner keeps (or gets) an OWNER membership, any pending handover
   * request on the profile is cancelled, and `organization.owner_transferred` commits with it.
   */
  handOver(input: HandOverInput): Promise<HandOverResult>;
  /**
   * MUT-305 (§2.9, operator): changes a member's role where roles apply, under the organization's row lock, so two
   * changes can never leave a firm without an OWNER. Rules in firm.ts `setRoleRefusal`, shared by both stores.
   */
  setRole(input: SetRoleInput): Promise<SetRoleResult>;
  /** MUT-1893: a person on the business's team gets their first role here, under the organization's row lock, so two at once can't pass the seats. */
  addFromTeam(input: AddFromTeamInput): Promise<AddFromTeamResult>;
  /** MUT-2856: an owner gives or takes a person's money right, under the organization's row lock. Somebody with no role here gets one. Rules in auth/money-rights.ts. */
  setMoneyRight(input: SetMoneyRightInput): Promise<SetMoneyRightResult>;
  /** MUT-2856: the same for the firm's key, which only ever lowers a right and never makes a member. MUT-2863: an ownership `makeOwner` made ends here too, and no other. */
  lowerMoneyRight(input: LowerMoneyRightInput): Promise<SetMoneyRightResult>;
  /** MUT-2863: an owner makes the firm's new Partner one, under the organization's row lock, and the row says it came through Malafat. Rules in auth/money-rights.ts. */
  makeOwner(input: MakeOwnerInput): Promise<MakeOwnerResult>;
  /**
   * MUT-306: an owner removes a firm member (or leaves), under the organization's row lock, so two removals or a
   * removal and a role change can never leave a firm without an OWNER. Deletes the membership only: their records stay,
   * attributed to them, and every session of theirs loses the firm on its next request (selectProfile reads the
   * membership). Rules in firm.ts `removeMemberRefusal`; `audit` (`member.removed`) commits in the same transaction.
   */
  removeMember(input: RemoveMemberInput): Promise<RemoveMemberResult>;
  /** MUT-373: the OWNER members of these organizations, with their names, in one read; oldest membership first. */
  listOwnersOf(organizationIds: readonly string[]): Promise<ProfileOwnerEntry[]>;
  find(userId: string, organizationId: string): Promise<MembershipRecord | null>;
  /** Oldest first. */
  listByUser(userId: string): Promise<MembershipRecord[]>;
  /** MUT-861: the memberships of many people in one read (a job's batch), oldest first. */
  listByUsers(userIds: readonly string[]): Promise<MembershipRecord[]>;
  /** Oldest first. */
  listByOrganization(organizationId: string): Promise<MembershipRecord[]>;
}

// ---- MUT-38: browser sessions (ADR-037 decision 3) -------------------------

/** A server-side session. Only the HMAC digest of the cookie token is stored. */
export interface SessionRecord {
  id: string;
  userId: string;
  tokenDigest: string;
  /** cookie: the browser portal session; device: a native app's bearer token (MUT-64). */
  kind: SessionKind;
  createdAt: Date;
  /**
   * MUT-237: when this session last proved the person's current password, `createdAt` at sign-in. The session
   * middleware refuses one older than the person's `passwordChangedAt`; changing your own password re-stamps the
   * kept session, so it survives the change while every other one fails. Never moves either deadline.
   */
  credentialsVerifiedAt: Date;
  lastSeenAt: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  userAgent: string | null;
  /** MUT-115 (A2/D6): the passkey that opened this session, else null; removing that passkey revokes it. */
  passkeyId: string | null;
  /** MUT-459 (ADR-212): the last operator passkey step-up on this session; never moves credentialsVerifiedAt. */
  stepUpAt: Date | null;
  /** MUT-710 (ADR-274): when this session passed the second step or turned it on; issuing needs it. */
  twoFactorAt: Date | null;
  /** MUT-2586: when this session last confirmed the person on the Barmajiyat page (auth/barmajiyat-confirm.ts). */
  confirmedAt: Date | null;
}

export interface CreateSessionInput {
  userId: string;
  tokenDigest: string;
  kind: SessionKind;
  at: Date;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  userAgent: string | null;
  /**
   * MUT-235 review: the hash sign-in just verified. When given, the session is created only while the person is
   * ACTIVE and still has exactly this hash, checked under a shared lock on their row, so it waits for a concurrent
   * lock or redeem to commit. Otherwise StateConflict('user', 'CREDENTIAL_CHANGED') and nothing is written.
   */
  verifiedPasswordHash?: string;
  /** MUT-115: set on a passkey sign-in, so removing the passkey can revoke this session. */
  passkeyId?: string;
  /** MUT-710: set when the sign-in passed the second step. */
  twoFactorAt?: Date;
  /**
   * MUT-1753 (ADR-782): the Barmajiyat account this sign-in connects, written in the session's transaction; `audit`
   * only when the connection is new. Connected elsewhere: StateConflict('barmajiyat_identity', 'UID_TAKEN' |
   * 'USER_LINKED') and nothing is written, the session included.
   */
  identityLink?: PendingIdentityLink & { audit: AuditEventInput[] };
}

export interface SessionRepository {
  /** UniqueViolation on a duplicate digest; ForeignKeyViolation on an unknown user. */
  create(input: CreateSessionInput): Promise<SessionRecord & { identityLinked?: true }>;
  findByDigest(tokenDigest: string): Promise<SessionRecord | null>;
  /** MUT-314: a session by its id (the period download's ticket names the session that minted it). */
  getById(id: string): Promise<SessionRecord | null>;
  touch(id: string, at: Date, idleExpiresAt: Date): Promise<void>;
  /** The first revocation wins (time and reason are kept). Null for an unknown id. */
  revoke(id: string, reason: string, at: Date): Promise<SessionRecord | null>;
  /** Revokes the user's live sessions; returns how many. */
  revokeAllForUser(userId: string, reason: string, at: Date): Promise<number>;
  /** MUT-459: stamps stepUpAt on a live (unrevoked) session; false when there is none. */
  markStepUp(id: string, at: Date): Promise<boolean>;
  /** MUT-2586: stamps confirmedAt on a live session, `audit` in the same transaction; false (nothing written) when there is none. */
  markConfirmed(id: string, at: Date, audit: AuditEventInput[]): Promise<boolean>;
  /** MUT-461: how many of the person's sessions still work at `at` (unrevoked, neither deadline passed), either kind. */
  countLiveForUser(userId: string, at: Date): Promise<number>;
}

// ---- MUT-115: passkeys (ADR-190) ---------------------------------------------

export type PasskeyDeviceType = 'singleDevice' | 'multiDevice';

/** A person's WebAuthn credential. Only the public key is stored; `credentialId` is base64url. */
export interface PasskeyRecord {
  id: string;
  userId: string;
  credentialId: string;
  publicKey: Uint8Array;
  /** The authenticator's signature counter (uint32); 0 for authenticators that don't count (most synced passkeys). */
  signCount: number;
  transports: string[];
  deviceType: PasskeyDeviceType;
  backedUp: boolean;
  aaguid: string;
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

export interface CreatePasskeyInput {
  userId: string;
  credentialId: string;
  publicKey: Uint8Array;
  signCount: number;
  transports: string[];
  deviceType: PasskeyDeviceType;
  backedUp: boolean;
  aaguid: string;
  name: string;
  at: Date;
  /** D12: the most passkeys a person may hold; counted under the person's row lock. */
  limit: number;
  audit: AuditEventInput[];
}

/** MUT-459: `step_up` is an operator's step-up, bound to its person like `creation`. */
export type WebauthnChallengePurpose = 'creation' | 'authentication' | 'step_up';

export interface CreateWebauthnChallengeInput {
  challenge: string;
  purpose: WebauthnChallengePurpose;
  /** Required for a creation or step-up challenge (the person who asked), null for a sign-in challenge. */
  userId: string | null;
  at: Date;
  expiresAt: Date;
}

export interface RemovePasskeyInput {
  userId: string;
  id: string;
  /** The caller's own session stays signed in, even if this passkey opened it (A2). */
  exceptSessionId: string;
  at: Date;
  audit: AuditEventInput[];
  /**
   * MUT-459: an operator keeps at least one passkey. Counted inside the removal, under the person's row lock, so two
   * removals racing can't both pass: StateConflict('passkey', 'LAST_PASSKEY') and nothing is written.
   */
  keepOne?: boolean;
}

/**
 * MUT-115 (D5, §11.6): passkeys and their single-use challenges, one port. Session-only like the identity routes,
 * and the public sign-in runs unguarded, like password sign-in.
 */
export interface PasskeyRepository {
  /** Oldest first. */
  listByUser(userId: string): Promise<PasskeyRecord[]>;
  findByCredentialId(credentialId: string): Promise<PasskeyRecord | null>;
  /**
   * UniqueViolation on a credential id already stored (anyone's); StateConflict('passkey', 'PASSKEY_LIMIT') when the
   * person already holds `limit`; ForeignKeyViolation on an unknown person. Writes `audit` in the same transaction.
   */
  create(input: CreatePasskeyInput): Promise<PasskeyRecord>;
  /** Only the person's own passkey; null otherwise. */
  rename(userId: string, id: string, name: string): Promise<PasskeyRecord | null>;
  /**
   * One transaction: revokes the sessions this passkey opened (reason `passkey_removed`) except `exceptSessionId`,
   * deletes the passkey and writes `audit`. Null when the person has no such passkey (nothing written).
   */
  remove(input: RemovePasskeyInput): Promise<{ passkey: PasskeyRecord; revokedSessions: number } | null>;
  /** After a verified assertion: the new counter and when it was used. */
  recordUse(id: string, signCount: number, at: Date): Promise<void>;
  createChallenge(input: CreateWebauthnChallengeInput): Promise<{ id: string }>;
  /**
   * Atomic (one conditional UPDATE): marks the challenge consumed and returns it only if it exists, has this purpose,
   * is unconsumed, unexpired at `now`, and (for a creation or step-up) belongs to `userId`. Anything else: null, nothing written.
   */
  consumeChallenge(id: string, purpose: WebauthnChallengePurpose, userId: string | null, now: Date): Promise<{ challenge: string } | null>;
  /** Deletes challenges that expired before `before`; returns how many. */
  pruneChallenges(before: Date): Promise<number>;
  /**
   * MUT-370 (D1): the "Add a passkey" suggestion's stored state and how many passkeys the person holds, in one read.
   * Null for an unknown person.
   */
  promptOf(userId: string): Promise<PasskeyPromptState | null>;
  /**
   * MUT-370 (D2): "Not now", applied under the person's row lock (auth/passkey-prompt.ts `applyPasskeyNotNow`), so two
   * devices answering one offer spend it once, and an answer while the person holds a passkey spends nothing. Null for an
   * unknown person.
   */
  answerPrompt(userId: string, action: PasskeyPromptAction, at: Date): Promise<PasskeyPromptState | null>;
}

/** MUT-370 (D1): JSON on the user row (`users.passkeyPrompt`), so its instant is an ISO string. */
export interface PasskeyPromptRecord {
  /** How many offers the person answered with Not now (0–3). */
  notNowCount: number;
  /** The suggestion stays hidden until then; null when it isn't hidden. */
  hiddenUntil: string | null;
}

export type PasskeyPromptAction = 'not-now';

export interface PasskeyPromptState {
  prompt: PasskeyPromptRecord;
  /** How many passkeys the person holds now. */
  passkeys: number;
}

// ---- MUT-235: one-time setup links (ADR-088) --------------------------------

/**
 * SETUP: a person's first password. RESET: a reset of an existing one (by the operator, or MUT-366's recovery).
 * SIGNUP (MUT-366, ADR-159): a self-service signup, bound to an email address, not a person: the account is created
 * when the link is redeemed.
 */
export type SetupLinkPurpose = 'SETUP' | 'RESET' | 'SIGNUP';
/** The purposes of a link that belongs to an existing person. */
export type PersonSetupLinkPurpose = Exclude<SetupLinkPurpose, 'SIGNUP'>;

/** A setup link. Only the HMAC digest of its token is stored; at most one of `usedAt` / `cancelledAt` is ever set. */
interface SetupLinkFields {
  id: string;
  tokenDigest: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  /** Set when a newer link for the same person (or, for SIGNUP, the same address) replaced this one. */
  cancelledAt: Date | null;
  /** MUT-366: mailed to the address (signup, recovery) rather than handed over by the operator; redeeming one verifies the address. */
  mailed: boolean;
}

/** A SETUP or RESET link for an existing person. */
export interface PersonSetupLinkRecord extends SetupLinkFields {
  purpose: PersonSetupLinkPurpose;
  userId: string;
  email: null;
  locale: null;
}

/** MUT-366: a SIGNUP link: the normalised address it was mailed to and the signup page's language; no person yet. */
export interface SignupLinkRecord extends SetupLinkFields {
  purpose: 'SIGNUP';
  userId: null;
  email: string;
  locale: UserLocale;
  /** MUT-367: the signup screen's verdict on the address's domain; null on a link issued before MUT-367 (D19). */
  domainClass: EmailDomainClass | null;
  /** MUT-367: why, e.g. ["webmail"] or ["rdap-age-12d"]; [] for BUSINESS. */
  domainReasons: string[];
  /** MUT-580: the partner link the sign-up was asked through; the redeem attributes the account to it. */
  partnerLinkId: string | null;
  /** MUT-365: the plan chosen with the sign-up (the website or the /signup picker); its check returns it. */
  wantedPlan: WantedPlan | null;
  /** MUT-2266 (ADR-703): the site page that brought the sign-up (validated enums); the redeem copies it to the account. */
  acquisition: SiteAcquisition | null;
  /** MUT-2318 (ADR-724): the sign-up screen's answers; null for an ask from the older screens. */
  consent: SignupConsent | null;
}

/** MUT-2318 (ADR-724): the sign-up screen's two boxes: the terms version agreed to, and the marketing email choice. */
export interface SignupConsent {
  termsVersion: string;
  marketingEmail: boolean;
}

/** MUT-365: a paid plan and billing period chosen before the account existed. */
export interface WantedPlan {
  plan: PlanName;
  period: 'month' | 'year';
}

export type AccountSetupTokenRecord = PersonSetupLinkRecord | SignupLinkRecord;

export interface IssueSetupLinkInput {
  userId: string;
  tokenDigest: string;
  purpose: PersonSetupLinkPurpose;
  at: Date;
  expiresAt: Date;
  /** D2: a suspected takeover — clear the password and revoke every session in the same transaction. */
  lock: boolean;
  /** MUT-366: mailed by recovery (the operator's links are not). Absent = false. */
  mailed?: boolean;
  /** Written in the same transaction. */
  audit: AuditEventInput[];
}

export interface RedeemSetupLinkInput {
  tokenDigest: string;
  passwordHash: string;
  at: Date;
  /** Written in the same transaction, only when the claim wins. */
  audit: AuditEventInput[];
  /**
   * MUT-324: the terms the person accepted on the setup page, recorded in the same transaction as the password.
   * Idempotent like `users.acceptTerms` (a reset link after acceptance must still work); `termsAudit` is written
   * only when the acceptance is new.
   */
  terms: TermsAcceptanceInput;
  termsAudit: AuditEventInput[];
  /** MUT-2377 (ADR-728): the person's own marketing_email answer from the setup page, in the same transaction. Absent = none. */
  consentChange?: Omit<ConsentEventRecord, 'userId'> | null;
  /** MUT-2584: written only when the redeem removed a Barmajiyat connection. */
  unlinkAudit?: AuditEventInput[];
  /** MUT-2600: false = the password is a random one nobody holds (a first claim by a Barmajiyat account). Absent = true. */
  passwordChosen?: boolean;
  /** MUT-2600: the Barmajiyat account that claims it, connected in the same transaction. Connected elsewhere: StateConflict('barmajiyat_identity') and nothing written. */
  identityLink?: PendingIdentityLink;
}

/** MUT-366: a SIGNUP link for an address. */
export interface IssueSignupLinkInput {
  /** Normalised. */
  email: string;
  locale: UserLocale;
  /** MUT-367: the signup screen's verdict, stored on the link and read back at redeem. */
  domainClass: EmailDomainClass;
  domainReasons: string[];
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  /**
   * MUT-580: the active partner link the request came through. Absent or null: the newest open link for the address
   * hands its own on (a second "send me the link" without the code keeps the referral).
   */
  partnerLinkId?: string | null;
  /** MUT-365: the plan chosen with this ask; never inherited (the newest ask says what the person wants now). */
  wantedPlan?: WantedPlan | null;
  /** MUT-2266: the site page that brought this ask, already sanitized; never inherited, like `wantedPlan`. */
  acquisition?: SiteAcquisition | null;
  /** MUT-2318: the sign-up screen's answers; never inherited (the newest ask is what the person agreed to). */
  consent?: SignupConsent | null;
}

/** MUT-366: redeeming a SIGNUP link creates the account it was for. */
export interface RedeemSignupLinkInput {
  tokenDigest: string;
  passwordHash: string;
  at: Date;
  displayName: string;
  /** The personal profile (`personalProfileFor`). */
  personal: CreateUserInput['personal'];
  /** `signupAccountOutcome`: ACTIVE for a BUSINESS domain, PENDING_REVIEW otherwise (MUT-367). */
  status: UserStatus;
  /** MUT-367: written in the same transaction when `status` is PENDING_REVIEW; null otherwise. */
  review: { domain: string; classification: EmailDomainClass; reasons: string[] } | null;
  /** D1: the 14-day trial (ADR-160) starts with the account: the same column `billing.setTrialStart` writes. Null = no trial yet (MUT-367: at approval). */
  trialStartsAt: Date | null;
  /** MUT-788: the business role (`User.businessAt`) when the person chose "For a business"; null otherwise. */
  businessAt?: Date | null;
  /** MUT-787 (ADR-363): the private choice (`User.privateChosenAt`) when the person chose "For my own expenses"; null otherwise. */
  privateChosenAt?: Date | null;
  /**
   * The terms the person accepted on the setup page, recorded with the account. MUT-1044 (ADR-378): absent for an
   * account the phone creates from an emailed code; its person accepts them on first sign-in, as any account whose terms are due.
   */
  terms?: TermsAcceptanceInput;
  /** MUT-1044: false for the phone's code-made account (a random password nobody holds). Absent = true. */
  passwordChosen?: boolean;
  /** MUT-1044: 'DEVICE_CODE' for the phone's code-made account. Absent = null. */
  signedUpVia?: SignedUpVia | null;
  /** Built from the ids the transaction creates; written in it. */
  auditFor(created: { userId: string; personalOrganizationId: string }): AuditEventInput[];
  /** MUT-580: the new account's referral, written in the same transaction. Absent or null = none. */
  referral?: ReferralDraft | null;
  /** MUT-1753: the Barmajiyat account it starts from, in the same transaction. Connected elsewhere: StateConflict('barmajiyat_identity', 'UID_TAKEN') and no account. */
  identityLink?: PendingIdentityLink;
  /**
   * MUT-2318 (ADR-724): the new account's marketing_email answer and its first history row, written in the same
   * transaction (`userId` is the new account's). Absent = none (no answer reads as no marketing mail).
   */
  consentChange?: Omit<ConsentEventRecord, 'userId'> | null;
}

export interface AccountSetupRepository {
  /**
   * One transaction under a lock on the user's row: cancels the user's open links, then creates this one. MUT-366:
   * a `mailed` link cancels only earlier mailed links, so a person holds at most one open operator link and one open
   * mailed link, and a stranger's recovery request never kills the operator's. ForeignKeyViolation on an unknown user.
   */
  issue(input: IssueSetupLinkInput): Promise<PersonSetupLinkRecord>;
  findByDigest(tokenDigest: string): Promise<AccountSetupTokenRecord | null>;
  /**
   * One transaction: claims the link only if it is unused, not cancelled, not expired at `at`, and its
   * user is ACTIVE; then sets the password (clearing any lockout), cancels the person's other open links (MUT-366),
   * revokes every session ('password_set') and appends `audit`; a mailed link also stamps `emailVerifiedAt`. Null when the claim loses
   * (a SIGNUP link never matches here) — nothing is written; the caller reads the link again to say why.
   * Of two concurrent redeems of one link, exactly one wins. MUT-2377: `consentChanged` is set when `consentChange`
   * was a change (recordWithHistory's rule). MUT-2584: a Barmajiyat connection proved by the password goes with that
   * password (`identityUnlinked`); one proved by the mailbox or made by the operator stays.
   */
  redeem(input: RedeemSetupLinkInput): Promise<(UserRecord & { consentChanged?: true; identityUnlinked?: true }) | null>;
  /**
   * MUT-366 (D12): one transaction, serialised per address: cancels the address's open SIGNUP links, then creates
   * this one. UniqueViolation on a duplicate digest.
   */
  issueSignup(input: IssueSignupLinkInput): Promise<SignupLinkRecord>;
  /**
   * MUT-366: one transaction, serialised per address: claims the SIGNUP link only if it is unused, not cancelled,
   * not expired at `at`, and no user holds its address; then creates the user (`emailVerifiedAt = at`, the trial),
   * the personal profile and its membership, records the terms and writes `auditFor(...)`. Null when the claim
   * loses, a racing link or operator create included — nothing is written.
   */
  redeemSignup(input: RedeemSignupLinkInput): Promise<{ user: UserRecord; personalOrganization: Organization } | null>;
  /** MUT-366: deletes unredeemed SIGNUP links that expired before `expiredBefore`; returns how many. */
  pruneSignupLinks(expiredBefore: Date): Promise<number>;
}

// ---- MUT-367 (ADR-159 §7a, ADR-178): the operator's signup review queue ------

export type SignupReviewDecisionRecord = 'APPROVED' | 'DECLINED';

export interface SignupReviewRecord {
  id: string;
  /** Null only after a decline (the account was deleted). */
  userId: string | null;
  /** The address's domain (punycode), never the address. */
  domain: string;
  classification: EmailDomainClass;
  reasons: string[];
  createdAt: Date;
  /** When an operator digest first counted it (D13). */
  notifiedAt: Date | null;
  decidedAt: Date | null;
  decision: SignupReviewDecisionRecord | null;
  decidedBy: string | null;
}

/** A review with the person it is about, while they exist. */
export interface SignupReviewRow extends SignupReviewRecord {
  person: { email: string; displayName: string; locale: UserLocale } | null;
}

export type SignupReviewState = 'pending' | 'decided';

export type ApproveSignupResult =
  /** MUT-731: `trialStartedAt` null with STARTER_PLAN on (no new trials: the person is on Starter). */
  | { kind: 'approved'; review: SignupReviewRecord; user: UserRecord; trialStartedAt: Date | null }
  | { kind: 'not_found' }
  | { kind: 'already_decided'; review: SignupReviewRecord };

export type DeclineSignupResult =
  | { kind: 'declined'; review: SignupReviewRecord; person: { email: string; locale: UserLocale } }
  | { kind: 'not_found' }
  | { kind: 'already_decided'; review: SignupReviewRecord }
  /** The account holds something besides its empty personal profile; nothing was deleted. */
  | { kind: 'not_empty' };

export interface SignupReviewRepository {
  /** Oldest first, keyset over (createdAt, id). `pending` = undecided; `decided` = approved or declined. */
  list(input: { state: SignupReviewState; limit: number; cursor: PageCursor | null }): Promise<Page<SignupReviewRow>>;
  findByUser(userId: string): Promise<SignupReviewRecord | null>;
  /** Every undecided review, and the ids of those no digest has counted yet (D13). */
  digestFacts(): Promise<{ pending: number; unannounced: string[] }>;
  /** Stamps `notifiedAt` on those ids that still have none; returns how many. */
  markNotified(ids: readonly string[], at: Date): Promise<number>;
  /**
   * One transaction, under a lock on the user's row (D28): the user goes PENDING_REVIEW → ACTIVE, their trial starts
   * at `at` (the column `billing.setTrialStart` writes; D1), the review is APPROVED, and `auditFor(personal profile)`
   * is written. Only an undecided review of a PENDING_REVIEW user is approved.
   */
  approve(input: { userId: string; at: Date; decidedBy: string; auditFor(personalOrganizationId: string): AuditEventInput[] }): Promise<ApproveSignupResult>;
  /**
   * One transaction, under the same lock (D12, D28): hard-deletes the user, every setup link of theirs, the SIGNUP
   * links for their address, their sessions, memberships, terms acceptances, their personal profile and its audit
   * rows, and marks the review DECLINED (its userId goes null). `not_empty` when anything else holds the account
   * (another membership or profile, a grant, a billing account, any record): nothing is deleted.
   */
  decline(input: { userId: string; at: Date; decidedBy: string }): Promise<DeclineSignupResult>;
}

// ---- MUT-358 (ADR-160): billing core ---------------------------------------

/**
 * MUT-565 (ADR-251): ACCOUNTANT is a person's plan (client books), never a profile's; see billing/accountant-plan.ts.
 * MUT-702 (ADR-275): SOLO and BUSINESS are plans on sale; FREELANCER is legacy (billing/plans.ts).
 */
export type BillingTierRecord = 'FREELANCER' | 'SOLO' | 'BUSINESS' | 'FIRM' | 'ACCOUNTANT';

/** One Stripe customer; `userId` is null until the operator (or MUT-360's checkout) links it to a person. */
export interface BillingAccountRecord {
  id: string;
  userId: string | null;
  stripeCustomerId: string;
  country: string | null;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
}

/** A mirror of one Stripe subscription; `status` is Stripe's own string. */
export interface BillingSubscriptionRecord {
  id: string;
  billingAccountId: string;
  stripeSubscriptionId: string;
  tier: BillingTierRecord;
  organizationId: string | null;
  status: string;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  priceLookupKey: string | null;
  founderUntil: Date | null;
  /** MUT-525: the launch offer the subscription's Checkout carried (its `mutaba3a_offer` metadata), else null. */
  offerId: string | null;
  /** MUT-532: when a pause (Stripe's `pause_collection`) takes effect; null with none set (mirror.ts `pauseOf`). */
  pausedFrom: Date | null;
  /** MUT-532: when Stripe resumes collecting; null with none set, or a pause with no end. */
  pauseResumesAt: Date | null;
  /** MUT-534 (D10): when Stripe ended it (`ended_at`); null while it runs. */
  endedAt: Date | null;
  /** MUT-731 (ADR-284): Stripe's `cancellation_details.reason`; null while it runs or before the reconcile filled it. */
  endedReason: string | null;
  /** MUT-731: Stripe's `trial_end`; null without a trial. */
  trialEnd: Date | null;
  stripeUpdatedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

/** An operator grant: exactly one of `userId` (the person's own profiles) and `organizationId` (that profile). */
export interface EntitlementGrantRecord {
  id: string;
  userId: string | null;
  organizationId: string | null;
  tier: BillingTierRecord;
  reason: string;
  expiresAt: Date | null;
  grantedBy: string;
  createdAt: Date;
  revokedAt: Date | null;
  /** MUT-752 (ADR-296): set = a pilot grant (billing/pilot.ts); a pilot always has `expiresAt`. */
  cohort: string | null;
  /** MUT-752: the accountant who referred the pilot tester; null otherwise (or once that account is deleted). */
  referredByUserId: string | null;
  /** MUT-1352 (ADR-469): the accountant who gave this trial at set-up (pilot or after); null otherwise or once deleted. */
  givenByUserId: string | null;
  /** MUT-1275: a pilot's monthly document cap when higher than the plan's; null = the plan's. */
  documentsPerMonth: number | null;
}

/** A subscription as coverage sees it: with the paying person (null while the customer is unlinked). */
export interface CoveringSubscriptionRecord extends BillingSubscriptionRecord {
  userId: string | null;
}

/** Everything that can cover a set of profiles, for `entitlementsFor` (billing/coverage.ts). */
export interface BillingFactsRecord {
  subscriptions: CoveringSubscriptionRecord[];
  grants: EntitlementGrantRecord[];
  /** Owner id → trialStartedAt (null: never trialled), for every owner asked about that exists. */
  trialStarts: Map<string, Date | null>;
  /** MUT-731 (ADR-284): owner id → when they chose "Continue free on Starter" (null: never). Same read as trialStarts. */
  starterChosen?: Map<string, Date | null>;
  /** MUT-731: owner id → the businesses they keep active on Starter (empty: not chosen). Same read. */
  activeBusinesses?: Map<string, string[]>;
  /** MUT-2571: the plans the profiles have by their own line (billing/engine). Absent: BILLING_ENGINE is off. */
  lines?: OrganizationLineFact[];
  /** MUT-2855: businesses with a line of their own that `lines` leaves out: the engine's view of what others give them (billing/engine/facts.ts). */
  linesLeftOut?: ReadonlySet<string>;
}

/** MUT-731 (ADR-284): one business profile a person created (never their built-in personal one), for the business cap. */
export interface OwnedBusinessRecord {
  organization: Pick<Organization, 'id' | 'ownerUserId' | 'personalOwnerUserId' | 'billedSeparatelyAt'>;
  ownerUserId: string;
  malafatConnected: boolean;
}

/**
 * MUT-1102 (epic MUT-1101, ADR-388, plan T5): one pilot-end notice per person, grant, stage and channel. The stages a
 * notice is sent for (billing/pilot-end.ts `PILOT_STAGES` less `grace`, which is a state, not a notice).
 */
export type PilotEndNoticeStage = 'd30' | 'd14' | 'd7' | 'd1' | 'end' | 'grace_over';
export type PilotEndNoticeChannel = 'MAIL' | 'PUSH';
/** `sent` is final; the others may be replaced by a later run (a `capped` mail is retried the next day, plan T8/T9). */
export type PilotEndNoticeOutcome = 'sent' | 'skipped' | 'capped' | 'failed' | 'suppressed';

export interface PilotEndNoticeRecord {
  id: string;
  /** The recipient: the creator, or a co-owner of the creator's business (plan T6). Each has their own rows. */
  userId: string;
  /** The creator's pilot grant the series belongs to: an extension (a new grant) starts its own series. */
  grantId: string;
  stage: PilotEndNoticeStage;
  channel: PilotEndNoticeChannel;
  outcome: PilotEndNoticeOutcome;
  /** Why it wasn't sent (`superseded`, `paid`, `revoked`, `topic-off`, `budget`, …); null when sent. */
  reason: string | null;
  at: Date;
}

export interface PilotEndNoticeInput {
  /** Chosen by the caller, like a grant's, so a dry run can name the row it would write. */
  id: string;
  userId: string;
  grantId: string;
  stage: PilotEndNoticeStage;
  channel: PilotEndNoticeChannel;
  outcome: PilotEndNoticeOutcome;
  reason: string | null;
  at: Date;
}

/**
 * MUT-1104 (epic MUT-1101, ADR-388): a creator with a pilot grant that ends in the pilot-end window, with all their
 * pilot grants (a cohort, not ACCOUNTANT; revoked and ended ones included) so the job can tell an extension from a revoke.
 */
export interface PilotEndCandidate {
  userId: string;
  email: string;
  locale: UserLocale;
  displayName: string;
  grants: EntitlementGrantRecord[];
}

/** MUT-731 (ADR-284, Basel Q7): the one-time 14-day Solo trial's two dates. */
export interface PaidTrialRecord {
  offeredAt: Date | null;
  usedAt: Date | null;
}

export interface CreateGrantInput {
  /** Chosen by the caller, so the audit rows written with it can name the grant. */
  id: string;
  userId: string | null;
  organizationId: string | null;
  tier: BillingTierRecord;
  reason: string;
  expiresAt: Date | null;
  grantedBy: string;
  /** MUT-752: a pilot's cohort (needs `expiresAt`: StateConflict PILOT_NEEDS_EXPIRY). Absent = not a pilot. */
  cohort?: string | null | undefined;
  /** MUT-752: the referring accountant (needs `cohort`: StateConflict REFERRAL_NEEDS_PILOT; ForeignKeyViolation if unknown). */
  referredByUserId?: string | null | undefined;
  /** MUT-1352: the accountant who gave this trial (needs `expiresAt`: StateConflict TRIAL_NEEDS_EXPIRY; ForeignKeyViolation if unknown). */
  givenByUserId?: string | null | undefined;
  /** MUT-1275: needs `cohort` (StateConflict ALLOWANCE_NEEDS_PILOT). */
  documentsPerMonth?: number | null | undefined;
  at: Date;
  /** Written in the same transaction (MUT-358 §2.6: one row per profile the grant reaches). */
  audit: AuditEventInput[];
}

export interface LinkBillingAccountInput {
  stripeCustomerId: string;
  userId: string;
  /** Used only when the customer is not known yet and the account is created here. */
  currency: string | null;
  at: Date;
  audit: AuditEventInput[];
}

export interface SaveBillingAccountInput {
  /**
   * MUT-333 (R12): only update an account that already exists; StateConflict('billing_account', 'GONE') otherwise. The
   * sync sets it for a deleted Stripe customer, so a late webhook can't recreate an account the hard delete removed.
   */
  onlyIfExists?: boolean;
  stripeCustomerId: string;
  /** Fills an empty link only (MUT-360 D5): null keeps the existing link, and a different person is a conflict, never a relink. */
  userId: string | null;
  /** Null keeps the country already stored. */
  country: string | null;
  /** Null keeps the stored currency; a new account needs one (StateConflict CURRENCY_REQUIRED). */
  currency: string | null;
  at: Date;
  /** Written in the same transaction, and only when this call links the customer (one row per profile the person owns). */
  linkAudit: AuditEventInput[];
}

/** Why a requested link was not made; the account is still saved, unlinked or with its existing link. */
export type SaveBillingAccountConflict = 'CUSTOMER_LINKED_ELSEWHERE' | 'USER_HAS_ANOTHER_ACCOUNT' | 'UNKNOWN_USER';

export interface SaveBillingAccountResult {
  account: BillingAccountRecord;
  linked: boolean;
  conflict: SaveBillingAccountConflict | null;
}

export type BillingSyncSource = 'webhook' | 'reconcile';

/** What `billing.subscription_changed` needs; the repository builds the rows after its compare, inside the transaction. */
export interface SubscriptionAuditContext {
  /** The profiles the subscription reaches (the payer's owned profiles and its organization). Empty: no audit. */
  profileIds: string[];
  source: BillingSyncSource;
  eventId: string | null;
  requestId: string | null;
}

export interface SaveBillingSubscriptionInput {
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  tier: BillingTierRecord;
  organizationId: string | null;
  status: string;
  currentPeriodEnd: Date;
  cancelAtPeriodEnd: boolean;
  priceLookupKey: string | null;
  founderUntil: Date | null;
  /** MUT-525: the offer the Checkout carried. Absent is null. */
  offerId?: string | null;
  /** MUT-532: the pause Stripe holds. Absent is null. */
  pausedFrom?: Date | null;
  pauseResumesAt?: Date | null;
  /** MUT-534: when Stripe ended it. Absent is null. */
  endedAt?: Date | null;
  /** MUT-731: `cancellation_details.reason` (≤ 32 chars) and `trial_end`. Absent is null. */
  endedReason?: string | null;
  trialEnd?: Date | null;
  /** When we asked Stripe (MUT-360): a stored row with a later value is newer and is kept. */
  stripeUpdatedAt: Date;
  at: Date;
  audit: SubscriptionAuditContext;
}

/** `stripe_events.error` keeps at most this much (codes are short; a joined list is capped, never a write failure). */
export const STRIPE_EVENT_ERROR_MAX = 500;

/** `stale`: the stored mirror was read from Stripe later than this one, so nothing was written. */
export type SaveBillingSubscriptionOutcome = 'created' | 'changed' | 'unchanged' | 'stale';

/**
 * MUT-358: billing state. Reads are a signed-in person's (`/v1/me`, store guard `sessionOnly`); writes are the
 * operator's and, from MUT-360, the Stripe webhook's (both on the unguarded store).
 */
/** MUT-419: one person the trial-mail run considers. */
/** MUT-419: an ACTIVE person, not closing (MUT-333), whose trial began in the window. */
/** MUT-1355: one after-pilot accountant trial near its end, with the person to tell. */
export interface AccountantTrialCandidate {
  userId: string;
  email: string;
  locale: UserLocale;
  grant: EntitlementGrantRecord;
}

export interface TrialMailCandidate {
  userId: string;
  email: string;
  locale: UserLocale;
  trialStartedAt: Date;
}

/** MUT-525: a launch-offer subscription renewing soon, and the linked payer to tell. */
export interface OfferRenewalCandidate {
  stripeSubscriptionId: string;
  offerId: string;
  currentPeriodEnd: Date;
  userId: string;
  email: string;
  locale: UserLocale;
}

/** MUT-1356: a subscription in its card trial, ending soon, and the linked payer to tell. */
export interface CardTrialCandidate {
  stripeSubscriptionId: string;
  tier: BillingTierRecord;
  /** The mirror's period end: during a trial, the trial's end. */
  currentPeriodEnd: Date;
  userId: string;
  email: string;
  locale: UserLocale;
}

/** MUT-535 (plan D2): a person whose own billing facts may cover a profile, for the monthly summary run. */
export interface MonthlySummaryCandidate {
  userId: string;
  email: string;
  locale: UserLocale;
  choice: MonthlySummaryChoice | null;
}

/** MUT-534: a subscription Stripe ended, whose payer the come-back mail may reach. */
export interface ComebackCandidate {
  stripeSubscriptionId: string;
  endedAt: Date;
  tier: BillingTierRecord;
  /** The billing account's currency, the one the mail names prices in. */
  currency: 'ILS' | 'USD';
  userId: string;
  email: string;
  locale: UserLocale;
}

/** MUT-533: a past_due subscription whose payer the failed-card mail may reach. */
export interface PastDueCandidate {
  stripeSubscriptionId: string;
  /** MUT-565: which plan failed, so the mail names what an ended plan would mean (client books for ACCOUNTANT). */
  tier: BillingTierRecord;
  userId: string;
  email: string;
  locale: UserLocale;
}

/** MUT-532 (ADR-240): that a pause, a stay offer, a cancel or a switch happened; history and the once-rules only. */
export type BillingRetentionKindRecord = 'PAUSE' | 'STAY_OFFER' | 'CANCEL' | 'YEARLY_SWITCH' | 'COMEBACK_OFFERED';

/** MUT-734 (ADR-291): what a plan change does. STARTER is a target only, never a stored subscription tier. */
export type BillingPlanChangeKindRecord = 'UPGRADE' | 'DOWNGRADE' | 'TO_STARTER';
/** APPLIED: in force; PENDING: an upgrade waiting for the bank; SCHEDULED: waits for the period end; UNDONE; FAILED. */
export type BillingPlanChangeStateRecord = 'APPLIED' | 'PENDING' | 'SCHEDULED' | 'UNDONE' | 'FAILED';

/** MUT-734 (ADR-291): one plan change a person asked for, the operator's plan history and the scheduled change. */
export interface BillingPlanChangeRecord {
  id: string;
  userId: string;
  stripeSubscriptionId: string;
  fromTier: string;
  toTier: string;
  kind: BillingPlanChangeKindRecord;
  state: BillingPlanChangeStateRecord;
  effectiveAt: Date;
  amountMinor: number | null;
  currency: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RecordPlanChangeInput {
  userId: string;
  stripeSubscriptionId: string;
  fromTier: string;
  toTier: string;
  kind: BillingPlanChangeKindRecord;
  state: BillingPlanChangeStateRecord;
  effectiveAt: Date;
  amountMinor: number | null;
  currency: string | null;
  at: Date;
  audit: AuditEventInput[];
}

export interface BillingRetentionEventRecord {
  id: string;
  userId: string;
  stripeSubscriptionId: string;
  kind: BillingRetentionKindRecord;
  reason: string | null;
  months: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  endedEarlyAt: Date | null;
  createdAt: Date;
}

export interface ClaimRetentionEventInput {
  userId: string;
  stripeSubscriptionId: string;
  kind: BillingRetentionKindRecord;
  reason: string | null;
  months: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  at: Date;
  /**
   * R6: PAUSE only. Refused (StateConflict TAKEN) when the person has a PAUSE that counts (`pauseCounts`) starting after
   * this, re-checked under a lock on their billing account so two tabs can't both claim the year's pause.
   */
  noPauseSince?: Date;
}

export interface BillingRepository {
  /**
   * MUT-731 (ADR-284): the server's STARTER_PLAN. On, a person nothing else covers is on the free Starter plan
   * (billing/coverage.ts reads it here, so every reader of an entitlement, routes and jobs alike, agrees). Not a call.
   */
  readonly starterPlan: boolean;
  /**
   * MUT-734 (ADR-291, MUT-704 AC1/AC6): the server's PAID_BUSINESS_CAPS. On, Solo, Business and Firm keep their plan's
   * business count active (the rest read-only until picked) and new businesses past it are refused, as Starter's are.
   */
  readonly paidBusinessCaps: boolean;
  /** MUT-733 (ADR-293): the server's PAID_HARD_CAPS: Solo and Business monthly meters refuse at the cap after the gift. */
  readonly paidHardCaps: boolean;
  /** MUT-733: the person's over-cap gift (never used: every field null). Null for an unknown user. */
  overCapGiftOf(userId: string): Promise<{ usedAt: Date | null; meter: 'DOCUMENTS' | 'SCANS' | null; month: string | null } | null>;
  /**
   * MUT-733: takes the once-ever gift, only if it is still unused (a conditional update: two tabs, one gift). False when
   * it was already taken (or the user is unknown). Writes `audit` in the same transaction.
   */
  claimOverCapGift(input: { userId: string; meter: 'DOCUMENTS' | 'SCANS'; month: string; at: Date; audit: AuditEventInput[] }): Promise<boolean>;
  /** Subscriptions paid by `ownerUserIds` or tied to `organizationIds`, grants on either, and the owners' trial starts. */
  factsFor(input: { ownerUserIds: readonly string[]; organizationIds: readonly string[] }): Promise<BillingFactsRecord>;
  /** MUT-731: every business profile the owners created (their built-in personal profile left out), with Malafat's state. */
  ownedBusinessesOf(ownerUserIds: readonly string[]): Promise<OwnedBusinessRecord[]>;
  /** MUT-731: "Continue free on Starter": sets `starterChosenAt` (and writes `audit`). False for an unknown user. */
  chooseStarter(userId: string, at: Date, audit: AuditEventInput[]): Promise<boolean>;
  /** MUT-731 (Basel Q5): the businesses kept active on Starter. False for an unknown user. */
  setActiveBusinesses(userId: string, organizationIds: readonly string[], at: Date, audit: AuditEventInput[]): Promise<boolean>;
  /**
   * MUT-1102 (ADR-388, plan T16): the server's PILOT_END. On, a pilot grant that ended by expiry keeps its tier for the
   * 7-day pilot grace (billing/entitlement.ts PILOT_GRACE) and the pilot-end series runs. Not a call.
   */
  readonly pilotEnd: boolean;
  /** MUT-2812: the server's MALAFAT_PAYS. On, a Malafat connection covers a business only while its Malafat grant runs. Not a call. */
  readonly malafatPays: boolean;
  /**
   * MUT-1102 (plan T5): records one pilot-end notice, once per (userId, grantId, stage, channel). A new key inserts; an
   * existing row whose outcome is `sent` is final and comes back unchanged (`changed` false); any other outcome is
   * replaced by this one (a capped mail sent the next day). Concurrent calls for one key leave one row.
   * ForeignKeyViolation on an unknown user or grant.
   */
  recordPilotEndNotice(input: PilotEndNoticeInput): Promise<{ notice: PilotEndNoticeRecord; changed: boolean }>;
  /**
   * MUT-1104: ACTIVE people (not closing their account) with a pilot grant whose expiry is in (endsAfter, endsUpTo], each with
   * all their pilot grants, oldest expiry first. The pilot-end job's and the operator list's candidates.
   */
  pilotEndCandidates(window: { endsAfter: Date; endsUpTo: Date }): Promise<PilotEndCandidate[]>;
  /** MUT-1102: every notice to these people, oldest first (the jobs' "already sent", the operator's "stage reached"). */
  pilotEndNoticesOf(userIds: readonly string[]): Promise<PilotEndNoticeRecord[]>;
  /**
   * MUT-1103 (ADR-388, plan T11): what these profiles recorded in [from, to] (both inclusive, by each record's own
   * creation instant), counted once per the recap's rows (billing/recap.ts): a receipt's expense is a `receipts` row and
   * never an `entries` one; `ai_reads` and `quick_capture` count only records that are also a `receipts` or `entries`
   * row; documents are invoices and receipts (no credit notes or payment requests); a payment an issued document posted
   * is that document's, not a payment match or entry. Soft-deleted, reversed and released records are left out. Every key
   * is present. A bank statement read is counted while its row exists (reads expire, ADR-232).
   */
  pilotRecapCounts(input: { organizationIds: readonly string[]; from: Date; to: Date }): Promise<RecapCounts>;
  /** MUT-731 (Basel Q7): the one-time Solo trial's dates; null for an unknown user. */
  paidTrialOf(userId: string): Promise<PaidTrialRecord | null>;
  /** MUT-752 (ADR-296 P6): the person holds an unrevoked, unexpired pilot grant (a cohort, not ACCOUNTANT) at `at`. */
  hasLivePilot(userId: string, at: Date): Promise<boolean>;
  /** MUT-1275: the highest document allowance among the person's live pilot grants at `at`, or null. */
  pilotDocumentsAllowanceOf(userId: string, at: Date): Promise<number | null>;
  /** MUT-752 (ADR-296): when the person closed the pilot Welcome; null = not yet (or an unknown user). */
  pilotWelcomeSeenOf(userId: string): Promise<Date | null>;
  /** MUT-752: records the Welcome closed (first time only; later calls keep the first date). Null for an unknown user. */
  markPilotWelcomeSeen(userId: string, at: Date): Promise<Date | null>;
  /** MUT-1215 (ADR-440): when a client first saw the pilot's grace end; null = not yet (or an unknown user). */
  pilotDroppedSeenOf(userId: string): Promise<Date | null>;
  /**
   * MUT-1215: records the first sight of the grace's end. Sets only when nothing is stored or what is stored is older than
   * `notBefore` (the grace's end), so two devices racing keep one instant (`changed` is true for exactly one of them) and a
   * later pilot's drop is first again. Null for an unknown user.
   */
  markPilotDroppedSeen(userId: string, at: Date, notBefore: Date): Promise<{ seenAt: Date; changed: boolean } | null>;
  /** MUT-777 (ADR-333): when the person said yes to watched sessions; null = not asked or no (or an unknown user). */
  pilotWatchConsentOf(userId: string): Promise<Date | null>;
  /** MUT-777: records the yes (first time only; later calls keep the first date). Null for an unknown user. */
  markPilotWatchConsent(userId: string, at: Date): Promise<Date | null>;
  /** MUT-731: records that the web onboarding step showed the trial (first time only; later calls keep the first date). */
  markPaidTrialOffered(userId: string, at: Date): Promise<PaidTrialRecord | null>;
  /** MUT-702 Part B: records the Solo trial used when its trialing subscription first mirrors (first time only). */
  markPaidTrialUsed(userId: string, at: Date): Promise<PaidTrialRecord | null>;
  /** MUT-331's signup sets it at email verification. Null for an unknown user. */
  setTrialStart(userId: string, at: Date): Promise<{ trialStartedAt: Date } | null>;
  /**
   * MUT-419: ACTIVE people whose trial started in `(startedAfter, startedUpTo]`, oldest trial first: who the daily
   * trial-mail run looks at. PENDING_REVIEW people have no trial until approval; DISABLED people are never mailed.
   */
  trialMailCandidates(window: { startedAfter: Date; startedUpTo: Date }): Promise<TrialMailCandidate[]>;
  /**
   * MUT-1355 (ADR-469): unrevoked after-pilot trials an accountant gave (`givenByUserId` set, no cohort) whose expiry is in
   * (endsAfter, endsUpTo], on ACTIVE people not closing their account, soonest end first.
   */
  accountantTrialCandidates(window: { endsAfter: Date; endsUpTo: Date }): Promise<AccountantTrialCandidate[]>;
  /**
   * MUT-525: subscriptions that carried an offer, `active` and not cancelling, whose period ends in (endsAfter,
   * endsUpTo], paid by a linked ACTIVE person who isn't closing their account; soonest renewal first.
   */
  offerRenewalCandidates(window: { endsAfter: Date; endsUpTo: Date }): Promise<OfferRenewalCandidate[]>;
  /**
   * MUT-1356: `trialing` subscriptions, not cancelling, whose period (the trial) ends in (endsAfter, endsUpTo], paid by a
   * linked ACTIVE person who isn't closing their account; soonest end first. Stripe still decides (the card, the price).
   */
  cardTrialCandidates(window: { endsAfter: Date; endsUpTo: Date }): Promise<CardTrialCandidate[]>;
  /**
   * MUT-533: `past_due` subscriptions paid by a linked ACTIVE person who isn't closing their account, soonest period
   * end first: who the hourly failed-card mail looks at. Stripe's own invoices then decide.
   */
  pastDueCandidates(): Promise<PastDueCandidate[]>;
  /**
   * MUT-534: `canceled` subscriptions Stripe ended in (endedAfter, endedUpTo], paid by a linked ACTIVE person who isn't
   * closing their account, oldest end first: who the daily come-back run looks at.
   */
  comebackCandidates(window: { endedAfter: Date; endedUpTo: Date }): Promise<ComebackCandidate[]>;
  /**
   * MUT-535 (D2): ACTIVE people who aren't closing their account and whose own facts may cover a profile: a profile-plan
   * subscription of theirs in a covering status (active, trialing, past_due), a trial started after
   * `trialStartedAfter`, a live profile-plan grant to them, or a profile they OWN with Malafat connected. Keyset by
   * userId (after `after`), at most `limit`. Entitlement still decides per profile; this only finds who to ask.
   * MUT-731 (Basel Q8): `everyone` (STARTER_PLAN on) lists every ACTIVE person not closing their account, since Starter
   * covers anyone with an owned profile.
   */
  monthlySummaryCandidates(input: { trialStartedAfter: Date; now: Date; after: string | null; limit: number; everyone?: boolean }): Promise<MonthlySummaryCandidate[]>;
  /** ForeignKeyViolation on an unknown user or organization. */
  createGrant(input: CreateGrantInput): Promise<EntitlementGrantRecord>;
  /** Sets revokedAt (never deletes); an already-revoked grant comes back unchanged and `audit` is not written. Null if unknown. */
  revokeGrant(id: string, at: Date, audit: AuditEventInput[]): Promise<{ grant: EntitlementGrantRecord; revoked: boolean } | null>;
  getGrant(id: string): Promise<EntitlementGrantRecord | null>;
  /** MUT-1275: sets or clears a live pilot grant's allowance; null when there is no unrevoked pilot grant `id`. */
  setGrantAllowance(id: string, documentsPerMonth: number | null, at: Date, audit: AuditEventInput[]): Promise<EntitlementGrantRecord | null>;
  /** MAL-1943: changes a live grant's end from what the caller saw. False, and nothing written, when it is no longer that, or the grant is revoked. */
  setGrantEnd(id: string, end: { from: Date | null; to: Date | null }, at: Date, audit: AuditEventInput[]): Promise<boolean>;
  /**
   * MUT-1352 (ADR-469, plan T7): an accountant's Change length, one transaction. Revokes `revokeId` and creates `input`
   * (with `input.audit`) in its place, only while that grant is unrevoked, unexpired at `input.at` and was given by
   * `input.givenByUserId` (the same accountant); `gone` (nothing written) otherwise, so two changes racing never leave
   * two live trials and no other grant can be replaced. ForeignKeyViolation as createGrant.
   */
  replaceGrant(revokeId: string, input: CreateGrantInput & { givenByUserId: string }): Promise<{ kind: 'replaced'; grant: EntitlementGrantRecord } | { kind: 'gone' }>;
  /** MUT-1352 (plan T8): every grant on these people (their own, never a profile's), revoked and ended ones included; one read for a desk page. */
  grantsOfUsers(userIds: readonly string[]): Promise<EntitlementGrantRecord[]>;
  /** Newest first; `activeAt` keeps only unrevoked grants that have not expired at that time. */
  listGrants(filter: { userId?: string | undefined; organizationId?: string | undefined; activeAt?: Date | undefined }): Promise<EntitlementGrantRecord[]>;
  /**
   * Links a Stripe customer to a person, creating the account if the customer is unknown (then `currency` is needed:
   * StateConflict('billing_account', 'CURRENCY_REQUIRED')). Idempotent for the same pair (`linked: false`, no audit).
   * StateConflict('billing_account', 'CUSTOMER_LINKED_ELSEWHERE' | 'USER_HAS_ANOTHER_ACCOUNT'); ForeignKeyViolation on an unknown user.
   */
  linkAccount(input: LinkBillingAccountInput): Promise<{ account: BillingAccountRecord; linked: boolean }>;
  /** MUT-360: the mirrored subscription, if the sync ever stored it. */
  getSubscription(stripeSubscriptionId: string): Promise<BillingSubscriptionRecord | null>;
  /** MUT-360: the account a Stripe customer has, if the sync ever stored one. */
  getAccount(stripeCustomerId: string): Promise<BillingAccountRecord | null>;
  /** Oldest first; `linked: false` lists the unlinked customers the operator still has to match. */
  listAccounts(filter: { linked?: boolean | undefined }): Promise<BillingAccountRecord[]>;
  /**
   * MUT-362: the signed-in person's own billing: the customer linked to them (never an unlinked one), its subscriptions
   * latest period end first, and their trial start. Nothing linked: `account: null, subscriptions: []`.
   */
  summaryOf(userId: string): Promise<{ account: BillingAccountRecord | null; subscriptions: BillingSubscriptionRecord[]; trialStartedAt: Date | null }>;
  /** MUT-360's Stripe sync: upsert by stripeCustomerId; a link conflict is reported, never thrown and never overwritten. */
  saveAccount(input: SaveBillingAccountInput): Promise<SaveBillingAccountResult>;
  /**
   * MUT-360's Stripe sync: upsert by stripeSubscriptionId when this read is not older than the stored one, auditing
   * `billing.subscription_changed` only when a mirrored field changed. The account must exist (ForeignKeyViolation).
   */
  saveSubscription(input: SaveBillingSubscriptionInput): Promise<{ subscription: BillingSubscriptionRecord; outcome: SaveBillingSubscriptionOutcome }>;
  /** MUT-532: the person's retention events, oldest first. */
  retentionEventsOf(userId: string): Promise<BillingRetentionEventRecord[]>;
  /**
   * MUT-532: records an event before the Stripe call it stands for. StateConflict('billing_retention_event', 'TAKEN')
   * on a second STAY_OFFER for the person (a unique index) or a PAUSE that `noPauseSince` refuses; ForeignKeyViolation
   * on an unknown user.
   */
  claimRetentionEvent(input: ClaimRetentionEventInput): Promise<BillingRetentionEventRecord>;
  /** MUT-532 (R3): deletes a claim Stripe definitely didn't act on. False when there was none. */
  releaseRetentionEvent(id: string): Promise<boolean>;
  /** MUT-532 (D7): a pause undone or resumed early, a cancel taken back. Null when unknown. */
  endRetentionEventEarly(id: string, at: Date): Promise<BillingRetentionEventRecord | null>;
  /** MUT-734 (ADR-291): the person's plan changes, newest first (the operator's plan history, the scheduled change). */
  planChangesOf(userId: string): Promise<BillingPlanChangeRecord[]>;
  /**
   * MUT-734: records a change with its audit in one transaction. StateConflict('billing_plan_change', 'SCHEDULED') when
   * the person already has a SCHEDULED change (undo it first); ForeignKeyViolation on an unknown user.
   */
  recordPlanChange(input: RecordPlanChangeInput): Promise<BillingPlanChangeRecord>;
  /**
   * MUT-734: moves a change to `state` (only from SCHEDULED or PENDING; null otherwise, or when unknown). `clearStarterChoice`
   * (undoing a move to Starter) also clears the person's `starterChosenAt`, in the same transaction.
   */
  settlePlanChange(id: string, state: BillingPlanChangeStateRecord, at: Date, options?: { clearStarterChoice?: boolean; audit?: AuditEventInput[] }): Promise<BillingPlanChangeRecord | null>;
  /** MUT-360: records a webhook event; `alreadyProcessed` only once `finishStripeEvent` stored a processedAt. */
  beginStripeEvent(input: { id: string; type: string; at: Date }): Promise<{ alreadyProcessed: boolean }>;
  /** An error leaves processedAt null, so a redelivery is handled again. */
  finishStripeEvent(id: string, outcome: { processedAt: Date } | { error: string }): Promise<void>;
  /** Deletes events received before `before`; returns how many. */
  pruneStripeEvents(before: Date): Promise<number>;
}

// ---- MUT-359: transactional mail (ADR-159 §5) -------------------------------

export type EmailSuppressionReason = 'HARD_BOUNCE' | 'COMPLAINT';

export interface EmailSuppressionInput {
  /** normalizeEmail()'d. */
  email: string;
  reason: EmailSuppressionReason;
  /** The svix-id of the webhook delivery that suppressed it. */
  eventId: string;
  at: Date;
}

export interface ClaimDeliveryInput {
  /** sha256 hex of the caller's idempotency key. */
  keyDigest: string;
  /** sha256 hex of the normalized recipient: counts per address without storing it. */
  recipientDigest: string;
  template: string;
  locale: UserLocale;
  at: Date;
  /** Start of the counting window (24 h before `at`). Rows after `at` never count. */
  since: Date;
  /** A PENDING claim created before this is a crashed send and may be claimed again. */
  staleBefore: Date;
  /**
   * `total`: rows in the window this claim may not reach (the mailer passes the cap less the reserve for anything but
   * recovery mail). `perRecipient: null`: this mail is outside the per-recipient cap.
   */
  limit: { total: number; perRecipient: number | null };
}

export type ClaimDeliveryResult =
  | { status: 'claimed'; id: string }
  | { status: 'duplicate' }
  | { status: 'capped'; scope: 'global' | 'recipient' };

/**
 * MUT-359: the send log behind the caps and idempotency (D2, D16), and the suppression list the Resend webhook
 * writes (D10). Holds digests, never an address or a body, except the suppression list, which must name addresses.
 */
export interface EmailRepository {
  isSuppressed(email: string): Promise<boolean>;
  /** Keeps the first row for an address (a redelivered or later event changes nothing). */
  suppress(input: EmailSuppressionInput): Promise<{ created: boolean }>;
  /**
   * Claims a send. A SENT key, a FAILED one marked final (error starts `rejected:`, MUT-865), or a PENDING one newer than
   * `staleBefore`, is a duplicate; any other FAILED, UNCERTAIN or stale PENDING one is claimed again with `createdAt = at`. Then the window's rows other than FAILED are counted,
   * globally and for the recipient. Not atomic on its own: the mailer serializes its claims (one instance, TD-017).
   */
  claimDelivery(input: ClaimDeliveryInput): Promise<ClaimDeliveryResult>;
  /**
   * MUT-866: which of these idempotency keys already have a SENT or UNCERTAIN row (an UNCERTAIN send may have been
   * accepted, so a job counts it as sent) or a final rejection (MUT-865), in one read. Returns the keys, not their digests.
   */
  sentKeys(keys: readonly string[]): Promise<Set<string>>;
  /**
   * MUT-889: the newest send-log rows created at or after `since`, newest first, at most `limit`: their status and
   * error. Mail health reads these; no address or key leaves the log.
   */
  recentOutcomes(since: Date, limit: number): Promise<Array<{ status: 'PENDING' | 'SENT' | 'FAILED' | 'UNCERTAIN'; error: string | null; createdAt: Date }>>;
  /** `uncertain`: a timeout or dropped connection, which the provider may still have accepted; it keeps counting. */
  finishDelivery(id: string, outcome: { providerId: string; at: Date } | { error: string; uncertain: boolean; at: Date }): Promise<void>;
  /** Deletes send-log rows created before `before`; returns how many. */
  pruneDeliveries(before: Date): Promise<number>;
  /** MUT-1104: send-log rows created in [since, until] other than FAILED, the count the global cap uses (the pilot-end job's headroom). */
  countDeliveries(window: { since: Date; until: Date }): Promise<number>;
}

// ---- MUT-333: the hard delete of a closed account (ADR-188) ----------------------------------------------------

/** What the purge would do now (the operator's dry run), from the same rules the purge applies. */
export interface PurgePlan extends PurgeDecision {
  userId: string;
  /** The Stripe customers the mirror links to this person (the run also looks for others by metadata, R5). */
  stripeCustomerIds: string[];
  /** MUT-2653: a billing account of theirs still pays, or a card payment of theirs isn't finished: the purge waits. */
  billingWaits: boolean;
  /** MUT-2653: billing accounts kept whole because they serve another app too (open decision). */
  sharedBillingAccountIds: string[];
}

/** What a purge did. */
export interface PurgeOutcome extends PurgeDecision {
  /** Audit rows on surviving profiles whose metadata was cleared because it named the person (R3). */
  auditRowsScrubbed: number;
}

export interface AccountPurgeRepository {
  /** Accounts whose grace has run out (both columns agree, D19), least recently tried first (R13), at most `limit`. */
  listDue(at: Date, limit: number): Promise<UserRecord[]>;
  /** How many accounts are closing, and how many of those are due. */
  countClosing(at: Date): Promise<{ closing: number; due: number }>;
  /**
   * R1: under the user-row lock, stamps purgeStartedAt (kept from an earlier attempt) and purgeLastTriedAt. Null when
   * the account doesn't exist or isn't due: nothing written. After a claim, `users.cancelClosure` always answers null.
   */
  claim(userId: string, at: Date): Promise<UserRecord | null>;
  /** The decision the purge would take now, without writing. Null for an unknown user. */
  planOf(userId: string, at?: Date): Promise<PurgePlan | null>;
  /**
   * The hard delete, in one transaction under the user-row lock: transfers (D6), anonymizes (D7), scrubs and
   * tombstones the audit (D8, R3), deletes the person's profiles and every row naming them, queues the deleted
   * profiles' bucket prefixes (R1) and deletes the user. Null (nothing written) unless the account is claimed.
   */
  purge(userId: string, at: Date): Promise<PurgeOutcome | null>;
  /** R1: deleted profiles whose bucket prefix still waits to be emptied, oldest first. */
  listStoragePurges(limit: number): Promise<string[]>;
  finishStoragePurge(organizationId: string): Promise<void>;
}

// ---- MUT-644 (ADR-277): the retention of closed profiles' issued documents -----------

/** A profile that no longer exists but still holds issuing rows (its account was purged, ADR-260 decision 2). */
export interface RetainedIssuingProfile {
  organizationId: string;
  /** From the business details kept with the documents; null when the profile never saved them. */
  legalName: string | null;
  vatId: string | null;
  documents: number;
  cancellations: number;
  /**
   * The earliest retention date among its documents (a document's date, or its cancellation's Israel date when later;
   * issuing/retention.ts): the next document to go goes from `retainedUntil` of it. Null with no document.
   */
  oldestDocumentDate: IsoDate | null;
  /** The latest retention date: the last document, and with it the profile's own rows, go from `retainedUntil` of it. */
  newestDocumentDate: IsoDate | null;
}

export interface RetainedIssuingFilter {
  /** Only profiles holding a document whose retention date is before this day, or holding no document: the sweep's due list. */
  dueBefore?: IsoDate;
  /** Case-insensitive match on the legal name, or a VAT number prefix. */
  query?: string;
}

export type IssuingRetentionAction = 'SWEPT' | 'ARCHIVE_EXPORTED' | 'ERASED';

export interface IssuingRetentionEventRecord {
  id: string;
  organizationId: string;
  action: IssuingRetentionAction;
  /** Counts, dates and the operator's support reference; never a name or an address (D5). */
  metadata: JsonObject;
  createdAt: Date;
}

export type IssuingSweepResult =
  | {
      kind: 'swept';
      /** Documents deleted (each with its lines, copies, kept original and cancellation). */
      documents: number;
      cancellations: number;
      rows: number;
      /** Documents still kept. */
      remaining: number;
      /** The profile's own rows (business details, logos, counters) went with its last document. */
      profileRows: boolean;
      event: IssuingRetentionEventRecord;
    }
  | { kind: 'not_closed' }
  | { kind: 'not_due'; oldestDocumentDate: IsoDate }
  | { kind: 'nothing' };

export type IssuingEraseResult =
  | { kind: 'erased'; documents: number; cancellations: number; rows: number; event: IssuingRetentionEventRecord }
  | { kind: 'not_closed' }
  | { kind: 'nothing' }
  /** No archive carrying the 7-year keep notice was exported first (D7). */
  | { kind: 'archive_not_handed_over' };

/** MUT-644: operator only (the hourly purge job and /admin), on the unguarded store. */
export interface IssuingRetentionRepository {
  /** Closed profiles still holding issuing rows, oldest document first (none first), at most `limit`. */
  listClosed(filter: RetainedIssuingFilter, limit: number): Promise<RetainedIssuingProfile[]>;
  /** One closed profile; null when the profile still exists or holds no issuing row. */
  getClosed(organizationId: string): Promise<RetainedIssuingProfile | null>;
  /**
   * D4 (amended 2026-11-25): in one transaction, re-checks that the profile is gone, deletes each document whose
   * retention date is before `dueBefore` with its lines, copies, kept original and cancellation, and, once no document
   * is left, the profile's own rows; all through the trigger's bypass. Writes a SWEPT event with the counts.
   */
  sweep(organizationId: string, dueBefore: IsoDate, at: Date): Promise<IssuingSweepResult>;
  /**
   * D7: an erasure request that shortens the 7 years. In one transaction, re-checks that the profile is gone and that
   * an archive carrying the keep notice was exported no later than `at` (issuing/retention.ts handsOverArchive), then
   * deletes every retained row through the same bypass and writes an ERASED event with `reference`.
   */
  erase(organizationId: string, reference: string, at: Date): Promise<IssuingEraseResult>;
  record(organizationId: string, action: IssuingRetentionAction, metadata: JsonObject, at: Date): Promise<IssuingRetentionEventRecord>;
  /** The profile's retention log, oldest first. */
  events(organizationId: string): Promise<IssuingRetentionEventRecord[]>;
}

export interface LedgerStore {
  /** MUT-2571: set where Barmajiyat's billing engine runs on this server (BILLING_ENGINE). */
  readonly billingEngine?: object | null;
  organizations: OrganizationRepository;
  apiKeys: ApiKeyRepository;
  users: UserRepository;
  memberships: MembershipRepository;
  sessions: SessionRepository;
  /** MUT-235: one-time setup links. Operator-only below the routes; the two public setup routes run unguarded, like sign-in. */
  accountSetup: AccountSetupRepository;
  integrations: IntegrationRepository;
  /** MUT-1738 (ADR-513 d3): Malafat's step-up keys and spent assertion ids. */
  stepUp: StepUpRepository;
  /** MUT-594/595: Malafat seats. */
  externalIdentities: ExternalIdentityRepository;
  /** MUT-595: Sign in with Malafat round trips. */
  malafatSignIns: MalafatSignInRepository;
  /** BAR-38: the link between a person and their Barmajiyat Identity uid. */
  barmajiyatIdentities: BarmajiyatIdentityRepository;
  businessTeams: BusinessTeamRepository;
  /** MUT-2505: the shared business setup's own records. */
  businessSetup: BusinessSetupRepository;
  /** MUT-2418 (ADR-785): each business's own billing address, whose country is its jurisdiction. */
  billingDetails: BillingDetailsRepository;
  audit: AuditRepository;
  idempotency: IdempotencyRepository;
  customers: CustomerRepository;
  projects: ProjectRepository;
  externalReferences: ExternalReferenceRepository;
  vatRates: VatRateRepository;
  agreements: AgreementRepository;
  receivables: ReceivableRepository;
  payments: PaymentRepository;
  /** Liveness of the backing store, for /ready. */
  ping(): Promise<void>;
  attachments: AttachmentRepository;
  /** MUT-56: the malware scan's state machine over both file tables. */
  scans: ScanRepository;
  feeProposals: FeeProposalRepository;
  /** MUT-42: expenses on hosted profiles; session-only, invisible to API keys (store guard `{ read: 'expenses' }`). */
  expenses: ExpenseRepository;
  expenseCategories: ExpenseCategoryRepository;
  /** MUT-1472 (ADR-482): the profile's cards and bank accounts, by their last 4 digits. Domain `expenses`. */
  paymentAccounts: PaymentAccountRepository;
  /** MUT-1443 (ADR-493): cheques received and paid with, on their payments. Domain `payments`. */
  cheques: ChequeRepository;
  /** MUT-2007 (epic MUT-2005): a profile's saved items for document lines. */
  savedItems: SavedItemRepository;
  /** MUT-1515 (epic MUT-1513, ADR-743): a profile's budgets and their lines. */
  budgets: BudgetRepository;
  /** MUT-2456 (epic MUT-2446, ADR-750): what a person saves for, on their You profile only, and the money set aside. */
  savingsGoals: SavingsGoalRepository;
  /** MUT-2462 (epic MUT-2447, ADR-777): what comes in and goes out regularly on a person's You. */
  regularItems: RegularItemRepository;
  /** MUT-2452 (epic MUT-2445, ADR-750 d5): what sole traders took from their businesses. Domain `budgets`. */
  ownWithdrawals: OwnWithdrawalRepository;
  /** MUT-1483: cheques that arrived by email, waiting to be confirmed. Domain `payments`. */
  chequeIntakes: ChequeIntakeRepository;
  expenseReceipts: ExpenseReceiptRepository;
  /** MUT-1073 (epic MUT-1067): emails forwarded to receipts@mtb3a.cloud by verified senders. */
  inboundEmails: InboundEmailRepository;
  /** MUT-254: vendors per profile; session-only like expenses (store guard `expenses`). */
  vendors: VendorRepository;
  /** MUT-66: the unsorted inbox — the one repository scoped by user, not by organization. */
  inboxEntries: InboxEntryRepository;
  /** MUT-437 (D15): one agent expense write at a time per person (look-alike check + write). Agents only. */
  agentWriteLock: AgentWriteLock;
  /** MUT-131: idempotency for organization-independent writes (POST /v1/inbox's create). */
  userIdempotency: UserIdempotencyRepository;
  /** MUT-161: conversions on hosted profiles; session-only, invisible to API keys (store guard `conversions`). MUT-194: optimistic update and soft delete, like expenses. */
  conversions: ConversionRepository;
  /** MUT-267: expense groups (trips); same domain and guard as expenses. */
  expenseGroups: ExpenseGroupRepository;
  /** MUT-270: one newest-first feed across a person's profiles; session-only (store guard `sessionOnly`). */
  entries: EntriesRepository;
  /** MUT-325: one profile's rows for its records file; session-only (store guard `sessionOnly`). */
  recordsExport: RecordsExportRepository;
  /** MUT-358: billing state; `/v1/me` reads it (`sessionOnly`), the operator and Stripe write it. */
  billing: BillingRepository;
  /** MUT-359: the mail send log and suppression list; the mailer and the Resend webhook use the unguarded store. */
  email: EmailRepository;
  /** MUT-367: the operator's signup review queue; operator-only below the routes (the SIGNUP redeem writes rows itself). */
  signupReviews: SignupReviewRepository;
  /** MUT-333: the hard delete of closed accounts (operator only: the hourly job and the admin route). */
  accountPurge: AccountPurgeRepository;
  /** MUT-115: passkeys and their challenges; the person's own (sessionOnly), sign-in reads them unguarded. */
  passkeys: PasskeyRepository;
  /** MUT-618: emailed sign-in codes; sign-in reads and writes them unguarded (operator-only below the routes). */
  signInCodes: SignInCodeRepository;
  /** MUT-710 (ADR-274): two-step sign-in. */
  twoFactor: TwoFactorRepository;
  /** MUT-1151 (ADR-420): attack alerts, sign-in devices, failure windows and the incident register. */
  security: SecurityRepository;
  /** MUT-433: per-user feature flags; `/v1/me` reads the person's own (sessionOnly), only the operator writes them. */
  features: FeaturesRepository;
  /** MUT-580 (ADR-374): partner links and referrals. The partner reads his own link and counts; the rest is the server's and the operator's. */
  partners: PartnerRepository;
  /** MUT-581 (ADR-375): the paid-invoice mirror. Written by the Stripe webhook and the backfill; read by the operator's report. */
  billingInvoices: BillingInvoiceRepository;
  /**
   * MUT-1072 (epic MUT-1067): receipts-by-email senders, each an address a person verified, pointing to one profile. The
   * person's own (sessionOnly); the intake (MUT-1073) matches a forward's sender beneath the guard.
   */
  receiptEmailSenders: ReceiptEmailSenderRepository;
  /** MUT-980 (epic MUT-977): the accountant's message templates, their versions and languages, and the office name. */
  accountantMessageTemplates: AccountantMessageTemplateRepository;
  /** MUT-981 (epic MUT-977): the accountant's sends, the messages each client reads, their deliveries and the clients' mutes. */
  accountantMessages: AccountantMessageRepository;
  /**
   * MUT-992 (epic MUT-989, ADR-395, ADR-396): a business's employees, their checklist items and their files (rows of
   * `attachments` of the payroll kinds, never reachable through `attachments`). Session only: the owner's and the
   * accountant's doors check who may act before any call.
   */
  payroll: PayrollRepository;
  /**
   * MUT-2431 (ADR-780): months of hours an HR app filed to an accountant's access, sealed. Only payroll/hours/ calls it, on
   * the store beneath the guard: the business may never read a figure, and nothing else has a reason to.
   */
  payrollHours: PayrollHoursRepository;
  /** MUT-1882 (ADR-543): the people directory (platform module), reached by a partner app's key with `people:*` scopes. */
  directory: PeopleRepository;
  /**
   * MUT-1901 (epic MUT-1884, ADR "Electronic Form 101"): employees' Form 101 versions. The owner's and the accountant's
   * reads are session only; the employee's writes (MUT-1902) run on the store beneath the guard (no person: the
   * invitation stands in), so they are refused under every guard.
   */
  form101: Form101Repository;
  /** MUT-1406 (ADR-474): business profiles' tax identities (session only, like payroll; the backfill job beneath the guard). */
  taxIdentities: TaxIdentityRepository;
  /** MUT-1164 (epic MUT-1162): a business profile's accounting-export card map (session only; the routes check who may act first). */
  accountingExport: AccountingExportRepository;
  /** MUT-1280: the general ledger's books, chart and mappings. */
  generalLedger: GeneralLedgerRepository;
  /** MUT-1407 (ADR-474): an accountant's client numbers, private notes and numbering ranges (session only; the routes check the grant first). */
  clientRecords: ClientRecordRepository;
  /** MUT-1725 (ADR-512 d5): the writer of record for what an office wrote in a client's books. */
  officeEntries: OfficeEntryRepository;
  /** MUT-1112 (ADR-386): each person's latest answer to a person-scope consent, and the anonymous answer counts. */
  consents: ConsentRepository;
  /** MUT-1224 (ADR-441): the moments ledger (person-scoped) and the operator's per-moment switches. */
  moments: MomentsRepository;
  /** MUT-1232 (ADR-444): when a person did a thing the goals count (the nightly goals job; never a request path). */
  goalFacts: GoalFactsRepository;
  /** MUT-1230 (ADR-445): what the nightly job learned about each person's rhythm (`users.momentProfile`). */
  momentProfiles: MomentProfileRepository;
  /** MUT-1233: the monthly product-news issues (operator and the send job; never a person's request). */
  productNews: ProductNewsRepository;
  /** MUT-2052 (ADR-745): what each campaign mail did: sends, clicks, conversions (senders, the /go link, the daily job, the operator). */
  mailMeasurement: MailMeasurementRepository;
  /** MUT-1240 (epic MUT-1238, ADR-470): the support desk's threads, messages, saved replies and settings. */
  support: SupportRepository;
  /** MUT-2257 (ADR-661): the accountant review desk (items on `review` threads, versions, append-only decisions and audit, the reviewer roster). Server only. */
  reviewDesk: ReviewRepository;
  /** MUT-434: the OAuth authorization server's clients, requests, grants, codes and tokens. */
  oauth: OAuthRepository;
  /** MUT-559 (ADR-245): read-only access an owner gives an accountant to one profile. Never a membership. */
  accountantGrants: AccountantGrantRepository;
  /** MUT-2001 (MUT-1425 R1, ADR-626): an accountant's requests to any address; the person answers per profile. */
  accountantRequests: AccountantRequestRepository;
  /** MUT-306: invitations into a firm (the pending state of a membership). */
  firmInvitations: FirmInvitationRepository;
  /** MUT-1098 (ADR-387): invites to own a profile; the main owner invites and cancels, the invitee accepts or declines. */
  ownerInvites: OwnerInviteRepository;
  /** MUT-763: an approved accountant creates a customer's account (own guard class `provision`). */
  provision: ProvisionRepository;
  /** MUT-782 (ADR-343): a client's VAT period, each period's reminder and its "all receipts sent" state. */
  vatPeriods: VatPeriodRepository;
  /** MUT-603 (ADR-382, ADR-383): soft-ask state, reminder preferences and the counts the reminders read. */
  reminders: ReminderRepository;
  /** MUT-1002 (ADR-385): the daily check-in sweep's candidates, its skip check and its send log. */
  dailyCheckin: DailyCheckinRepository;
  /** MUT-950 (epic MUT-949): the plan-limit changes with their effective dates, and each person's "change seen" cursor. */
  planLimits: PlanLimitsRepository;
  /** MUT-1093 (epic MUT-1055): the ECB's reference rate on past days, kept for ever. Public market data. */
  fxDaily: FxDailyRateRepository;
  /** MUT-667 (ADR-544): the Bank of Israel representative rates, kept for ever (public reference data). */
  representativeRates: RepresentativeRateRepository;
  /** MUT-1060 (ADR-432): books-check runs, their findings and the dismissals. */
  booksCheck: BooksCheckRepository;
  /** MUT-560 (ADR-247): one-time links to a period of one profile, opened with a PIN and no account. */
  shareLinks: ShareLinkRepository;
  /** MUT-665: live statement links. Owner routes from a session; the public page reads on the base store. */
  statementLinks: StatementLinkRepository;
  /** MUT-2010: a quote's public link and its acceptance. Owner routes from a session; the public page on the base store. */
  quoteLinks: QuoteLinkRepository;
  /** MUT-2545: quotes not sent yet (who may issue; no accountant reads them). */
  quoteDrafts: QuoteDraftRepository;
  /** MUT-2546 (ADR-765): the portal's one search, a method per kind so each is guarded in its own domain. */
  search: SearchRepository;
  /** MUT-2012: standard business papers, their versions and share links. Owner routes from a session, accountants read; the public page and the sweep on the base store. */
  businessPapers: BusinessPaperRepository;
  /** MUT-2496 (ADR-822): what is owed to Makhzan of the business papers. Only beneath the guard: the papers write it themselves; the job, the operator and the script read it. */
  paperCopies: PaperCopyRepository;
  /** MUT-2398: documents an office asked its client for through Makhzan, their files and Makhzan's webhooks. Only beneath the guard: the routes check the grant. */
  documentRequests: DocumentRequestRepository;
  /** MUT-2689: an office's saved document lists, and one ask sent to many clients. */
  documentRequestBatches: DocumentRequestBatchRepository;
  /** MUT-2008: documents repeated on a schedule (who may issue writes; accountants read). The issue of an occurrence rides `issuing.issue`. */
  repeatSchedules: RepeatScheduleRepository;
  /** MUT-2274 (epic MUT-2005): the ways a business's customers may pay it, as one ordered set per profile. */
  payMethods: PayMethodRepository;
  /** MUT-2274: the ways to pay chosen for one customer, in place of the business's defaults. */
  customerPayMethods: CustomerPayMethodsRepository;
  /** MUT-314 (ADR-248): a period download's size estimate and its batched name lookups. Reads only. */
  periodPack: PeriodPackRepository;
  /** MUT-568 (ADR-260): issued documents, INSERT-only legal records, and the details printed on them. Session only. */
  issuing: IssuingRepository;
  /** MUT-1599 (epic MUT-1586): internal notes on issued documents; session only, never read by anything that leaves MTB3A. */
  documentNotes: IssuedDocumentNoteRepository;
  /** MUT-2043 (ADR-630): when a customer was last reminded to pay, for the business Home's overdue card. */
  customerReminders: CustomerReminderRepository;
  /** MUT-2322 (epic MUT-2321): a profile's collection policy over the jurisdiction pack's defaults. */
  collectionPolicies: CollectionPolicyRepository;
  /** MUT-2341: Home items a person put away until tomorrow. */
  homeDismissals: HomeDismissalRepository;
  /** MUT-2339: one daily collections push per person. */
  collectionPushLog: CollectionPushLogRepository;
  /** MUT-2322: collection sequences, the owner's decisions per customer and currency (steps are computed from the reminder log). */
  collectionSequences: CollectionSequenceRepository;
  /** MUT-2323: a collection file's decisions (act, dismiss, exported, noted ready); readiness is computed. */
  collectionCases: CollectionCaseRepository;
  /** MUT-2323: a customer's evidence files for a collection file, on the attachments pipeline (kind CASE_EVIDENCE). */
  caseEvidence: CaseEvidenceRepository;
  /** MUT-2083 (ADR-631): the bell's reminder events and request read receipts. */
  notifications: NotificationRepository;
  /** MUT-1740 (ADR-513 d5): Malafat's brand pack for a firm it syncs. */
  brandPacks: BrandPackRepository;
  /** MUT-1883 (ADR-542): the business profile's brand. */
  businessBrand: BusinessBrandRepository;
  /**
   * MUT-1970 (ADR-557): the partner outbox. Every change to a profile's business identity moves its version and records
   * one `business_identity.changed` per CONNECTED partner app, in the writer's own transaction; the apps pull them.
   * Read on the store beneath the guard (the partner door has no person).
   */
  partnerEvents: PartnerEventRepository;
  /** MUT-2554 (ADR-799): a business an app makes or connects for its person, with its owner, in one transaction. */
  partnerProfiles: PartnerProfileRepository;
  /** MUT-1751 (ADR-519): what was switched on for a profile, and its answer's version. */
  entitlements: EntitlementRepository;
  /** MUT-1176: partner apps' paired devices. */
  partnerDevices: PartnerDeviceRepository;
  /** MUT-1640: long work outside the request. */
  backgroundJobs: BackgroundJobRepository;
  /** MUT-1274: day closes (Z). */
  dayCloses: IssuedDayCloseRepository;
  /** MUT-644 (ADR-277): closed profiles' issued documents: the retention sweep and the operator's archive. Operator only. */
  issuingRetention: IssuingRetentionRepository;
  /** MUT-643: refunds written by credit notes. */
  refunds: RefundRepository;
  /** MUT-735 (ADR-281): the usage ledger, its per-payer counters and the route statistics. Written by the server; read by the operator. */
  usage: UsageRepository;
  /** MUT-780 (ADR-351): phone push tokens; the person's own register/remove (sessionOnly), the sender reads them unguarded. */
  pushDevices: PushDeviceRepository;  /** MUT-308 (ADR-360): a firm's vendor bills, bill payments and allocations; session only (store guard `bills`). */
  bills: BillRepository;
  /** MUT-1800 (ADR-529): supplier credits and their applications to bills and expenses. */
  supplierCredits: SupplierCreditRepository;
  /** MUT-791: bank and card statements read into transactions; the person's own (sessionOnly), the read job unguarded. */
  /** MUT-2768: a person's own names for vendors. */
  readonly vendorAliases: VendorAliasRepository;
  bankStatementReads: BankStatementReadRepository;
  /** MUT-2009: uploads of customers or suppliers from a CSV or Excel file (contact-import/). */
  contactImports: ContactImportRepository;
  /**
   * MUT-507 (epic MUT-1294, ADR-448): the invoice inbox, copies of invoices a business issued elsewhere waiting to become
   * income. Reads `{ read: 'payments' }`, writes `{ write: 'payments' }`; the read job and the cleanup sweep, operator.
   */
  incomeInvoices: IncomeInvoiceRepository;
  /** MUT-507 slice 5: approving inbox items into income, one transaction each. Writes `{ write: 'payments' }`. */
  incomeInvoiceApprovals: IncomeInvoiceApprovalRepository;
  /**
   * MUT-1297 (ADR-458): a Business profile's address for invoice copies and the emails it received. The settings routes
   * read and write the profile's own address (payments domain); the intake, its holds and its upkeep are a job (operator).
   */
  invoiceCopies: InvoiceCopyRepository;
}

// ---- MUT-314 (ADR-248): period downloads ---------------------------------------

/** A money-date range of one profile, as the entries feed bounds it: on or after `occurredFrom`, before `occurredBefore`. */
export interface PeriodBounds {
  occurredFrom?: IsoDate;
  occurredBefore: IsoDate;
  /** Count only expenses with a READY receipt (ExpenseFilter `withReceipt`): an accountant's download. */
  expensesWithReceipt?: boolean;
}

/**
 * What a period's two downloads would hold, counted by the feed's own row rules: live expenses, and POSTED payments
 * (no undo, no reversal), whose money date is in `bounds`, logged at or before `asOf`; and the READY, live receipts on
 * those expenses, uploaded at or before `asOf`, with their bytes summed.
 */
export interface PeriodEstimate {
  expenses: number;
  income: number;
  receipts: number;
  receiptBytes: number;
}

/** Names by id, for one batch of lookups. Ids that aren't the profile's (or don't exist) are absent. */
export interface PeriodNames {
  customers: Map<string, string>;
  projects: Map<string, string>;
  /** A vendor's canonical name. */
  vendors: Map<string, string>;
  /** A person's display name (not profile-scoped: who logged a row). */
  users: Map<string, string>;
}

export interface PeriodPackRepository {
  /** One to three indexed aggregates; never reads a row's content. */
  estimate(organizationId: string, bounds: PeriodBounds, asOf: Date): Promise<PeriodEstimate>;
  /** One query per kind asked for (an empty set reads nothing). */
  names(organizationId: string, ids: { customers: ReadonlySet<string>; projects: ReadonlySet<string>; vendors: ReadonlySet<string>; users: ReadonlySet<string> }): Promise<PeriodNames>;
}

/** MUT-314: what a period download needs of a receipt: no file name (the zip names files by Ref, D19), no reading state. */
export type PeriodReceiptRecord = Pick<ExpenseReceiptRecord, 'id' | 'expenseId' | 'mimeType' | 'sizeBytes' | 'storageKey' | 'createdAt' | 'scanStatus' | 'objectGeneration'> & { expenseId: string };

// ---- MUT-560 (ADR-247): share links ------------------------------------------

/** One share link. The token and the PIN are never stored: only the token's HMAC and the PIN's argon2id. */
export interface ShareLinkRecord {
  id: string;
  organizationId: string;
  /** The owner who created it; null once their account is deleted (the link stays, revocable by any owner). */
  createdByUserId: string | null;
  tokenDigest: string;
  pinHash: string;
  period: ShareLinkPeriod;
  /** The resolved range, inclusive (share-links/period.ts); null = from the profile's first record. */
  periodFrom: IsoDate | null;
  periodTo: IsoDate;
  expiresAt: Date;
  failedPinAttempts: number;
  lockedAt: Date | null;
  revokedAt: Date | null;
  lastOpenedAt: Date | null;
  createdAt: Date;
}

/** A link with how many viewers it has (counted from viewer rows, never a copied column). */
export interface ShareLinkWithViewers extends ShareLinkRecord {
  viewers: number;
}

/** One browser that unlocked a link. */
export interface ShareLinkViewerRecord {
  id: string;
  shareLinkId: string;
  tokenDigest: string;
  /** min(unlock + 8 h, link.expiresAt). */
  accessExpiresAt: Date;
  lastViewedAt: Date | null;
  createdAt: Date;
}

export interface CreateShareLinkInput {
  /** Chosen by the caller: the PIN's hash input names it. */
  id: string;
  organizationId: string;
  createdByUserId: string;
  tokenDigest: string;
  pinHash: string;
  period: ShareLinkPeriod;
  periodFrom: IsoDate | null;
  periodTo: IsoDate;
  expiresAt: Date;
  at: Date;
  /** The most live links (not revoked, unexpired at `at`) one profile may hold. */
  max: number;
  auditFor(link: ShareLinkRecord): AuditEventInput[];
}

export type CreateShareLinkResult = { kind: 'created'; link: ShareLinkRecord } | { kind: 'limit'; count: number };

export interface AddShareLinkViewerInput {
  linkId: string;
  /** The digest of the viewer token the browser held before, if any: a viewer of this link with it keeps its slot. */
  previousTokenDigest: string | null;
  tokenDigest: string;
  accessExpiresAt: Date;
  at: Date;
  /** The most viewers one link may have. */
  max: number;
  /** Written for a new viewer only, with its number (1..max). */
  auditFor(viewer: ShareLinkViewerRecord, viewerNumber: number): AuditEventInput[];
}

export type AddShareLinkViewerResult =
  | { kind: 'added'; viewer: ShareLinkViewerRecord; viewerNumber: number }
  | { kind: 'rotated'; viewer: ShareLinkViewerRecord }
  /** `previousTokenDigest` was given but no viewer of this link holds it (a parallel re-unlock rotated it first). */
  | { kind: 'stale' }
  | { kind: 'limit' }
  | { kind: 'unusable' };

export interface ShareLinkRepository {
  /** One transaction under the profile's row lock: refuses at `max` live links (`limit`), else creates and audits. */
  create(input: CreateShareLinkInput): Promise<CreateShareLinkResult>;
  findByTokenDigest(tokenDigest: string): Promise<ShareLinkWithViewers | null>;
  /** The viewer with this token digest and its link, or null. */
  findViewerByDigest(tokenDigest: string): Promise<{ viewer: ShareLinkViewerRecord; link: ShareLinkRecord } | null>;
  /**
   * OW5: every link on the profile that was still unrevoked and unexpired at `since` (the owner's list shows ended links
   * for a day; the route decides each one's state and whether it still shows), oldest first.
   */
  listRecentByOrganization(organizationId: string, since: Date): Promise<ShareLinkWithViewers[]>;
  /**
   * Atomic: one more wrong PIN on an unlocked link; the `maxAttempts`th locks it and writes `lockAudit(link)`.
   * Null when the link is already locked (or gone), so parallel guesses can never count past `maxAttempts`.
   */
  recordFailedPin(input: { linkId: string; at: Date; maxAttempts: number; lockAudit(link: ShareLinkRecord): AuditEventInput[] }): Promise<{ failedPinAttempts: number; locked: boolean } | null>;
  /**
   * One transaction under the link's row lock: `unusable` unless the link is unrevoked, unlocked and unexpired at `at`;
   * a viewer of this link holding `previousTokenDigest` is reused with the new token (`rotated`); a previous digest no
   * viewer holds is `stale` and adds nothing; with no previous digest, a new viewer only below `max` (`limit` at it).
   * Stamps the link's lastOpenedAt.
   */
  addOrRotateViewer(input: AddShareLinkViewerInput): Promise<AddShareLinkViewerResult>;
  /** An owner ends a live link on their profile. Null when there is none to end (unknown, revoked or expired). */
  revoke(input: { organizationId: string; linkId: string; at: Date; auditFor(link: ShareLinkRecord): AuditEventInput[] }): Promise<ShareLinkRecord | null>;
  /** Stamps the link's lastOpenedAt (the caller throttles). */
  touchOpened(input: { linkId: string; at: Date }): Promise<void>;
  /** Stamps the viewer's lastViewedAt (the caller throttles). */
  touchViewer(input: { viewerId: string; at: Date }): Promise<void>;
  /**
   * MUT-382: deletes the viewer rows of every link that ended (revoked, locked or expired) before `endedBefore`. The
   * links and their audit rows stay (they carry no visitor data). Answers how many viewer rows went.
   */
  deleteEndedViewers(input: { endedBefore: Date }): Promise<number>;
}

// ---- MUT-665: live statement links ------------------------------------------

/**
 * MUT-665: a public, read-only page of one client's statement in one currency, opened by a link the owner shares
 * (and the QR on the accountant's print). At most one live link per client and currency. The token is never stored:
 * it is derived from the id (statements/links.ts), and the row keeps only its digest.
 */
export interface StatementLinkRecord {
  id: string;
  organizationId: string;
  customerId: string;
  currency: string;
  /** he | ar | en: the live page's and its PDF's language. */
  language: string;
  tokenDigest: string;
  createdByUserId: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  openCount: number;
  lastOpenedAt: Date | null;
  /**
   * MUT-2274: the ways to pay resolved at the link's last send, or null when it was never sent with them (links made
   * before MUT-2274). Absent on older fixtures reads as null.
   */
  payMethodIds?: string[] | null;
  /** MUT-2274: bank details and the payment link show until then (the last send + PAY_DETAILS_WINDOW_DAYS). */
  payDetailsUntil?: Date | null;
}

export interface CreateStatementLinkInput {
  id: string;
  organizationId: string;
  customerId: string;
  currency: string;
  language: string;
  tokenDigest: string;
  createdByUserId: string;
  at: Date;
}

export type CreateStatementLinkResult = { kind: 'created'; link: StatementLinkRecord } | { kind: 'existing'; link: StatementLinkRecord };

export interface StatementLinkRepository {
  /**
   * One live link per (organization, customer, currency): answers the live one when it exists (`existing`), else
   * creates. Race-safe: a partial unique index backs the check (Postgres), and the loser reads the winner's row.
   */
  create(input: CreateStatementLinkInput): Promise<CreateStatementLinkResult>;
  /** The customer's live links, one per currency at most. */
  listLive(organizationId: string, customerId: string): Promise<StatementLinkRecord[]>;
  getById(organizationId: string, id: string): Promise<StatementLinkRecord | null>;
  /** The live link for a client and currency, or null (the accountant print's QR). */
  findLive(organizationId: string, customerId: string, currency: string): Promise<StatementLinkRecord | null>;
  findByTokenDigest(tokenDigest: string): Promise<StatementLinkRecord | null>;
  /** Turns a live link off. Null when there is none to turn off (unknown or already off). */
  revoke(input: { organizationId: string; id: string; at: Date }): Promise<StatementLinkRecord | null>;
  /**
   * The Undo: turns an off link back on, only if no newer live link exists for its client and currency (`conflict`);
   * `gone` when the link is unknown or still live.
   */
  restore(input: { organizationId: string; id: string }): Promise<{ kind: 'restored'; link: StatementLinkRecord } | { kind: 'conflict' } | { kind: 'gone' }>;
  /** One more open by a visitor (the JSON page, not its PDF). */
  recordOpen(input: { id: string; at: Date }): Promise<void>;
  /**
   * MUT-2274: a send's snapshot of the ways to pay (the resolved ids) and the end of the bank details' window; with
   * `language`, the page's language too (a reminder's). Null when the link is unknown or turned off.
   */
  setPay(input: { organizationId: string; id: string; payMethodIds: string[]; payDetailsUntil: Date; language?: string }): Promise<StatementLinkRecord | null>;
}

// ---- MUT-2274 (epic MUT-2005): ways to pay -------------------------------------------------------------------------

export const PAY_METHOD_KINDS = ['BANK_TRANSFER', 'PAY_LINK', 'PHONE', 'OFFICE', 'CHEQUE', 'CASH'] as const;
export type PayMethodKind = (typeof PAY_METHOD_KINDS)[number];

/**
 * One way a business's customers may pay it. One live row per kind per profile. PHONE and OFFICE carry nothing of their
 * own (they read Business details live). BANK_TRANSFER names the printed account the owner turned on; the opt-in is the
 * consent (Basel, 2026-12-18), stamped in `bankSharedConfirmedAt`.
 */
export interface PayMethodRecord {
  id: string;
  organizationId: string;
  kind: PayMethodKind;
  position: number;
  onByDefault: boolean;
  /** BANK_TRANSFER only. */
  paymentAccountId: string | null;
  /** PAY_LINK only: https, at most 300 characters. */
  url: string | null;
  /** CHEQUE only; null reads the legal name. */
  chequePayee: string | null;
  /** OFFICE only. */
  officeHours: string | null;
  bankSharedConfirmedAt: Date | null;
  bankSharedConfirmedByUserId: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A profile's live ways to pay in their order, and the set's version (1 before the first write). */
export interface PayMethodSet {
  version: number;
  methods: PayMethodRecord[];
}

/** One way in a replacing write; its order in the list is its position. */
export interface PayMethodInput {
  kind: PayMethodKind;
  onByDefault: boolean;
  paymentAccountId: string | null;
  url: string | null;
  chequePayee: string | null;
  officeHours: string | null;
}

export interface PayMethodRepository {
  get(organizationId: string): Promise<PayMethodSet>;
  /**
   * Replaces the live set: a kind kept keeps its row and id (customers' choices and links' snapshots keep naming it); a
   * kind left out is archived; a new kind (or one archived before) gets a new row. A BANK_TRANSFER whose account is new
   * or changed is stamped as turned on now by `userId`. `stale` when the version moved.
   */
  replace(input: { organizationId: string; methods: PayMethodInput[]; expectedVersion: number; userId: string; at: Date }): Promise<UpdateResult<PayMethodSet>>;
}

export interface CustomerPayMethodsRecord {
  customerId: string;
  organizationId: string;
  payMethodIds: string[];
  updatedAt: Date;
  updatedByUserId: string | null;
}

export interface CustomerPayMethodsRepository {
  /** Null = the customer follows the business. */
  get(organizationId: string, customerId: string): Promise<CustomerPayMethodsRecord | null>;
  /** Null when the customer is not an active customer of the profile. */
  set(input: { organizationId: string; customerId: string; payMethodIds: string[]; userId: string; at: Date }): Promise<CustomerPayMethodsRecord | null>;
  /** Back to the business's ways; false when there was no choice to clear. */
  clear(organizationId: string, customerId: string): Promise<boolean>;
}

// ---- MUT-2010 (epic MUT-2005): a quote's public link and its acceptance ----------------------------------------

/**
 * A quote's public link (`/q#token`): at most one live link per quote (a partial unique index), revocable; a new link
 * gets a new id and so a new token. The token is derived from the id (links/token.ts) and only its digest is stored.
 */
export interface QuoteLinkRecord {
  id: string;
  organizationId: string;
  quoteId: string;
  tokenDigest: string;
  createdByUserId: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  openCount: number;
  lastOpenedAt: Date | null;
}

export const QUOTE_ACCEPTANCE_SOURCES = ['CUSTOMER', 'OWNER'] as const;
export type QuoteAcceptanceSource = (typeof QUOTE_ACCEPTANCE_SOURCES)[number];

/**
 * The recorded fact that a quote was accepted (never a signature, ADR-655). CUSTOMER: typed on the link; OWNER: "Mark
 * as accepted" for a yes given another way. One per quote. No IP is ever stored.
 */
export interface QuoteAcceptanceRecord {
  quoteId: string;
  organizationId: string;
  source: QuoteAcceptanceSource;
  /** The typed name (2-80 characters). */
  name: string;
  /** Server time it was recorded. */
  acceptedAt: Date;
  /** OWNER: the day the customer said yes, as the owner gave it; CUSTOMER: the profile's day of `acceptedAt`. */
  acceptedOn: string;
  /** SHA-256 (hex) of the quote's issued content at acceptance (quote-accept.ts `quoteContentHash`). */
  contentHash: string;
  /** CUSTOMER: the browser family from the user agent ("safari-ios"); null for OWNER. */
  uaFamily: string | null;
  /** CUSTOMER: the link it was accepted on; null for OWNER. */
  linkId: string | null;
  /** OWNER: who marked it; null for CUSTOMER. */
  recordedByUserId: string | null;
}

export interface QuoteLinkRepository {
  /** One live link per quote: answers the live one when it exists (`existing`), else creates. Race-safe as statement links. */
  create(input: { id: string; organizationId: string; quoteId: string; tokenDigest: string; createdByUserId: string; at: Date }): Promise<{ kind: 'created' | 'existing'; link: QuoteLinkRecord }>;
  /** MUT-2545: the newest live link among a chain's rounds (one address follows the whole negotiation). */
  findLive(organizationId: string, quoteIds: readonly string[]): Promise<QuoteLinkRecord | null>;
  findByTokenDigest(tokenDigest: string): Promise<QuoteLinkRecord | null>;
  /** Turns off every live link of these quotes (a chain's rounds); how many there were. */
  revokeLive(input: { organizationId: string; quoteIds: readonly string[]; at: Date }): Promise<number>;
  /** One more open by a visitor. */
  recordOpen(input: { id: string; at: Date }): Promise<void>;
  /** The acceptances of these quotes, by quote id. */
  acceptancesOf(organizationId: string, quoteIds: readonly string[]): Promise<Map<string, QuoteAcceptanceRecord>>;
  /**
   * Records the acceptance once: a second call answers the first (`existing`), whatever it carries. MUT-2545: decided
   * under the quote's lock, the one a new round takes, so a replaced (or cancelled) quote is `refused`.
   */
  accept(input: QuoteAcceptanceRecord): Promise<{ kind: 'created' | 'existing'; acceptance: QuoteAcceptanceRecord } | { kind: 'refused'; reason: AcceptRefusal }>;
  /** Removes an OWNER acceptance (the owner's undo); a CUSTOMER acceptance is never removed. False when there is none to remove. */
  removeOwnerAcceptance(organizationId: string, quoteId: string): Promise<boolean>;
  /** MUT-2545: a customer asks for changes on a round, under the quote's lock. The same note again answers the first (`existing`). */
  requestChanges(input: QuoteChangeRequestRecord): Promise<{ kind: 'created' | 'existing'; request: QuoteChangeRequestRecord } | { kind: 'refused'; reason: ChangeRequestRefusal }>;
  /** MUT-2545: what customers asked to change on these quotes, by quote id, oldest first. Quotes with none are left out. */
  changeRequestsOf(organizationId: string, quoteIds: readonly string[]): Promise<Map<string, QuoteChangeRequestRecord[]>>;
}

export type NoteMarkResult = { kind: 'done'; changed: boolean } | { kind: 'not_found' } | { kind: 'cancelled' } | { kind: 'invoiced' };

/** MUT-2545 (ADR-764): a customer's request to change a quote, from its link. Never changed. */
export interface QuoteChangeRequestRecord {
  id: string;
  organizationId: string;
  quoteId: string;
  note: string;
  /** The link it was written on. */
  linkId: string | null;
  createdAt: Date;
}

/** MUT-2545 (ADR-764): a quote not sent yet. It has no number; it is deleted when it is sent. */
export interface QuoteDraftRecord {
  id: string;
  organizationId: string;
  customerId: string | null;
  /** The quote a new round would replace; null for a first offer. */
  replacesQuoteId: string | null;
  currency: string;
  /** The first line's words; '' while there are none. */
  title: string;
  /** The total as composed when saved; null while the lines don't add up to a document. */
  grossMinor: bigint | null;
  validUntil: IsoDate | null;
  /** What the form held (`QuoteDraftBodySchema`). */
  body: JsonObject;
  version: number;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export type QuoteDraftPatch = Pick<QuoteDraftRecord, 'customerId' | 'replacesQuoteId' | 'currency' | 'title' | 'grossMinor' | 'validUntil' | 'body'>;

export interface QuoteDraftRepository {
  create(record: Omit<QuoteDraftRecord, 'version' | 'updatedAt'>): Promise<QuoteDraftRecord>;
  get(organizationId: string, id: string): Promise<QuoteDraftRecord | null>;
  /** The profile's drafts, last saved first (at most QUOTE_DRAFTS_MAX, which the route enforces). */
  list(organizationId: string): Promise<QuoteDraftRecord[]>;
  update(organizationId: string, id: string, patch: QuoteDraftPatch, at: Date, expectedVersion: number): Promise<{ kind: 'updated' | 'version_mismatch'; draft: QuoteDraftRecord } | { kind: 'not_found' }>;
  remove(organizationId: string, id: string): Promise<boolean>;
}

// ---- MUT-2012 (epic MUT-2005, ADR-656): business papers and their links ------------------------------------------

/** One version of a standard business paper: the current one has neither `replacedAt` nor `deletedAt` (one per kind). */
export interface BusinessPaperRecord {
  id: string;
  organizationId: string;
  /** A kind of the jurisdiction pack (business-papers/papers.ts). */
  kind: string;
  /** Its file: an attachment row of kind BUSINESS_PAPER. */
  attachmentId: string;
  issuedOn: IsoDate | null;
  expiresOn: IsoDate | null;
  replacedAt: Date | null;
  deletedAt: Date | null;
  /** The last expiry reminder sent (30, 7, 0 = lapsed); null = none yet. Reset when `expiresOn` changes. */
  reminderThreshold: number | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

// ---- MUT-2008 (epic MUT-2005, ADR-657): documents repeated on a schedule -----------------------------------------

/** A document's lines repeated on a schedule; it only proposes (To issue), a person issues. */
export interface RepeatScheduleRecord {
  id: string;
  organizationId: string;
  customerId: string;
  /** TAX_INVOICE | PAYMENT_REQUEST | TAX_INVOICE_RECEIPT */
  docType: string;
  currency: string;
  language: string;
  /** The issue body's repeated part, as the API takes it (lines, pricesIncludeVat, discount, notes), checked again at issue-start. */
  body: JsonObject;
  customerOrderRef: string | null;
  interval: number;
  /** 1–28, or 0 = the month's last day. */
  day: number;
  firstDate: IsoDate;
  endKind: 'NONE' | 'DATE' | 'COUNT';
  endDate: IsoDate | null;
  endCount: number | null;
  /** Occurrences before it are not due (set on resume). */
  dueFrom: IsoDate | null;
  pausedAt: Date | null;
  /** PERSON, or CUSTOMER_ARCHIVED / CANNOT_ISSUE when it paused itself. */
  pausedReason: string | null;
  endedAt: Date | null;
  /** The document it was made from, when made from one. */
  fromDocumentId: string | null;
  version: number;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A share link to one version of a paper (`/bp#token`): it keeps serving that version after a replacement. */
/** MUT-2400: a profile's copy of one custom document type it uses (business-papers/custom-types.ts). */
export interface BusinessPaperTypeRecord {
  id: string;
  organizationId: string;
  kind: string;
  askingOrganizationId: string;
  libraryTypeId: string;
  name: string;
  removedAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface BusinessPaperLinkRecord {
  id: string;
  organizationId: string;
  paperId: string;
  kind: string;
  tokenDigest: string;
  expiresAt: Date;
  revokedAt: Date | null;
  openCount: number;
  lastOpenedAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface BusinessPaperRepository {
  /** A BUSINESS_PAPER attachment row in PENDING_UPLOAD, keyed `org/<org>/business-papers/<id>`; never listed by /v1/attachments. */
  startFile(input: { id: string; organizationId: string; filename: string; mimeType: string; sizeBytes: number; storageKey: string; requestId: string | null; at: Date }): Promise<AttachmentRecord>;
  /** A live BUSINESS_PAPER file of the profile. */
  getFile(organizationId: string, fileId: string): Promise<AttachmentRecord | null>;
  /** PENDING_UPLOAD → READY, pinned to the verified generation (the scan reads it). Idempotent. */
  completeFile(organizationId: string, fileId: string, at: Date, generation: string | null): Promise<AttachmentRecord | null>;
  /** The current papers, one per kind at most. */
  current(organizationId: string): Promise<BusinessPaperRecord[]>;
  getById(organizationId: string, id: string): Promise<BusinessPaperRecord | null>;
  /** MUT-2400: the custom types the profile uses, oldest first. */
  types(organizationId: string): Promise<BusinessPaperTypeRecord[]>;
  /**
   * MUT-2400: keeps the profile's copy of a type: a new one is added while fewer than `max` are not removed; a known kind
   * takes the name and removedAt given. MUT-2398: with `ticket`, `stale` when a newer reading of the office's list was
   * already applied (the type may have been removed since); saving moves the office on to this ticket.
   */
  saveType(input: BusinessPaperTypeRecord, max: number, ticket?: number): Promise<{ kind: 'saved'; type: BusinessPaperTypeRecord; added: boolean } | { kind: 'cap' } | { kind: 'stale' }>;
  /** MUT-2398: a number for a reading of the office's list that starts now. A higher one is at least as new. */
  openTypesReading(askingOrganizationId: string): Promise<number>;
  /**
   * MUT-2398: brings every client's copy in line with the office's list, under the office's one lock: takes the name,
   * marks a removed type and one that is not in the list (whose name we keep), brings back one in use again. False when a
   * newer reading was already applied: nothing changes, read again.
   */
  applyTypesReading(input: { askingOrganizationId: string; ticket: number; types: ReadonlyArray<{ id: string; name: string; removed: boolean }>; at: Date }): Promise<boolean>;
  /** The kind's earlier versions (replaced or deleted, not yet purged), newest first. */
  history(organizationId: string, kind: string): Promise<BusinessPaperRecord[]>;
  /**
   * Makes the file the kind's current paper; the one before is kept as history (`replacedAt`). `file_not_found`: not a
   * READY paper file of this profile, or already some paper's.
   */
  put(input: { id: string; organizationId: string; kind: string; attachmentId: string; issuedOn: IsoDate | null; expiresOn: IsoDate | null; userId: string | null; at: Date }): Promise<{ kind: 'put'; paper: BusinessPaperRecord; replaced: boolean } | { kind: 'file_not_found' }>;
  /** Changes the current paper's dates (undefined = unchanged); a new expiry clears the reminders sent. Null when there is none. */
  patch(input: { organizationId: string; kind: string; issuedOn?: IsoDate | null; expiresOn?: IsoDate | null; at: Date }): Promise<BusinessPaperRecord | null>;
  /** Removes the current paper (kept 30 days for the undo). Null when there is none. */
  remove(input: { organizationId: string; kind: string; at: Date }): Promise<BusinessPaperRecord | null>;
  /** The undo: the kind's latest removed version, removed since `since`, comes back when the kind has none current. */
  restore(input: { organizationId: string; kind: string; since: Date; at: Date }): Promise<{ kind: 'restored'; paper: BusinessPaperRecord } | { kind: 'conflict' } | { kind: 'gone' }>;
  /** Every current paper with an expiry on or before `expiresBy`, across profiles (the reminders sweep). */
  expiringBy(expiresBy: IsoDate): Promise<BusinessPaperRecord[]>;
  /** Records the reminder sent, only if `expiresOn` is still the one it was for. */
  markReminded(input: { id: string; threshold: number; expiresOn: IsoDate }): Promise<boolean>;
  /** Deletes versions replaced or removed before `before` (and their links), soft-deletes their files; answers the files' keys. */
  purgeOld(before: Date, at: Date): Promise<string[]>;
  /** A share link, at most `max` live (not revoked, not expired at `at`) per profile. */
  createLink(input: { id: string; organizationId: string; paperId: string; kind: string; tokenDigest: string; expiresAt: Date; createdByUserId: string; at: Date }, max: number): Promise<{ kind: 'created'; link: BusinessPaperLinkRecord } | { kind: 'cap' }>;
  /** The profile's live links, newest first. */
  liveLinks(organizationId: string, at: Date): Promise<BusinessPaperLinkRecord[]>;
  revokeLink(input: { organizationId: string; id: string; at: Date }): Promise<BusinessPaperLinkRecord | null>;
  findLinkByDigest(tokenDigest: string): Promise<BusinessPaperLinkRecord | null>;
  recordLinkOpen(input: { id: string; at: Date }): Promise<void>;
  /** A version by id whatever its state (a link serves the version it was made on). */
  versionOf(organizationId: string, paperId: string): Promise<BusinessPaperRecord | null>;
  /** The file of a version, whatever the paper's state; null when its file was purged. */
  fileOf(organizationId: string, attachmentId: string): Promise<AttachmentRecord | null>;
}

/** An occurrence's fact: issued (its document) or skipped. Unique per schedule and date. */
export interface RepeatOccurrenceRecord {
  scheduleId: string;
  organizationId: string;
  date: IsoDate;
  documentId: string | null;
  skippedAt: Date | null;
  createdAt: Date;
}

export type RepeatSchedulePatch = Partial<Pick<RepeatScheduleRecord, 'body' | 'customerOrderRef' | 'interval' | 'day' | 'endKind' | 'endDate' | 'endCount' | 'dueFrom' | 'pausedAt' | 'pausedReason' | 'endedAt'>>;

export interface RepeatScheduleRepository {
  create(record: Omit<RepeatScheduleRecord, 'version' | 'updatedAt'>): Promise<RepeatScheduleRecord>;
  get(organizationId: string, id: string): Promise<RepeatScheduleRecord | null>;
  /** Newest first; `customerId` narrows; ended ones only with `withEnded`. */
  list(organizationId: string, filter: { customerId?: string; withEnded?: boolean }): Promise<RepeatScheduleRecord[]>;
  /** Changes it when `expectedVersion` is still its version (null = any); the version goes up by one. */
  update(organizationId: string, id: string, patch: RepeatSchedulePatch, at: Date, expectedVersion: number | null): Promise<{ kind: 'updated'; schedule: RepeatScheduleRecord } | { kind: 'version_mismatch'; schedule: RepeatScheduleRecord } | { kind: 'not_found' }>;
  /** The facts of these schedules, by schedule id. */
  occurrencesOf(organizationId: string, scheduleIds: readonly string[]): Promise<Map<string, RepeatOccurrenceRecord[]>>;
  /** Records a skip; `issued` when the date already has its document (nothing changes). */
  skip(input: { organizationId: string; scheduleId: string; date: IsoDate; at: Date }): Promise<{ kind: 'skipped' } | { kind: 'issued'; documentId: string }>;
}

// ---- MUT-559 (ADR-245): accountant grants ------------------------------------

export type AccountantGrantStatus = 'PENDING' | 'ACTIVE' | 'REVOKED' | 'LEFT' | 'DECLINED';
/** MUT-2001 (ADR-626): the owner's invite (token), or the person accepting an accountant's request. */
export type AccountantGrantOrigin = 'OWNER_INVITE' | 'ACCOUNTANT_REQUEST';

/** One accountant's read-only access to one profile (or the invite to it). */
export interface AccountantGrantRecord {
  id: string;
  organizationId: string;
  /** Normalised (normalizeEmail). */
  inviteEmail: string;
  locale: UserLocale;
  /** The owner who invited; null once their account is deleted. */
  invitedByUserId: string | null;
  /** Set on accept: who accepted (MUT-1547: the audit, and the office-of-one fallback). */
  accountantUserId: string | null;
  /** MUT-1547 (ADR-512): the office that holds this access; null until the accountant has one. */
  officeOrganizationId: string | null;
  status: AccountantGrantStatus;
  /** HMAC of the invite token; null once accepted or ended. */
  tokenDigest: string | null;
  inviteExpiresAt: Date;
  acceptedAt: Date | null;
  /** When it ended: revoked by an owner (REVOKED) or left by the accountant (LEFT). */
  revokedAt: Date | null;
  /** MUT-575 (ADR-249): when the accountant removed this ended (REVOKED) client from their list; null = still listed. */
  dismissedAt: Date | null;
  lastViewedAt: Date | null;
  /** MUT-762: the accountant's own phone note for this client; the owner never sees it. */
  contactPhone: string | null;
  /** MUT-1725 (ADR-512 d5): the office records and amends in the client's books (with ACCOUNTANT_WRITE on). */
  canWrite: boolean;
  /** MUT-2001 (ADR-626): how the grant came about. */
  origin: AccountantGrantOrigin;
  /** MUT-2892: the Barmajiyat Team invitation this was opened from (accountants/team-offer.ts); null on MTB3A's own. */
  teamInviteId: string | null;
  teamInviteExpiresAt: Date | null;
  /** The Barmajiyat account that may accept it. */
  teamInviteUid: string | null;
  createdAt: Date;
}

/** MUT-2892: a waiting Team invitation, opened as an MTB3A invite for a short while (`expiresAt`). */
export interface OpenTeamInviteInput {
  organizationId: string;
  /** Normalised (normalizeEmail): the address Barmajiyat verified. */
  inviteEmail: string;
  /** The person's MTB3A account, when they have one. */
  accountantUserId: string | null;
  invite: TeamInviteRef;
  canWrite: boolean;
  locale: UserLocale;
  invitedByUserId: string | null;
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  max: number;
  /** Written only when the grant is made, not when it is opened again. */
  auditFor(grant: AccountantGrantRecord): AuditEventInput[];
}

export interface InviteAccountantInput {
  organizationId: string;
  inviteEmail: string;
  locale: UserLocale;
  invitedByUserId: string;
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  /** The most live grants (ACTIVE, or PENDING and unexpired) one profile may hold. */
  max: number;
  /** MUT-1725: the owner's write switch on the invite; absent = on. */
  canWrite?: boolean;
  /** Written in the invite's transaction. */
  auditFor(grant: AccountantGrantRecord): AuditEventInput[];
}

export type InviteAccountantResult = { kind: 'created'; grant: AccountantGrantRecord } | { kind: 'already_invited' } | { kind: 'limit'; count: number };

// ---- MUT-306: firm invitations (ADR-099 amendment "invites") -------------------------------------------------------

export type FirmInvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';

/**
 * An owner's invitation of a person, by email and with a role, into a firm. It is the pending state: the Membership is
 * created on accept. Only the token's digest is stored; it stays on the row (a resend replaces it), so a used or
 * revoked link still finds its invitation and says why it is dead.
 */
export interface FirmInvitationRecord {
  id: string;
  organizationId: string;
  /** Normalised. */
  email: string;
  role: MembershipRole;
  locale: UserLocale;
  invitedByUserId: string | null;
  tokenDigest: string;
  status: FirmInvitationStatus;
  expiresAt: Date;
  createdAt: Date;
  decidedAt: Date | null;
  decidedByUserId: string | null;
}

/** Why an invitation write was refused before anything was written (firm.ts `teamRefusal` and the seat count). */
export type FirmInvitationRefusal =
  | { kind: 'not_found' }
  /** Team features are off on this profile (firm.ts `teamFeaturesOn`). */
  | { kind: 'not_firm' }
  /** Malafat syncs this firm's members (MUT-594). */
  | { kind: 'managed_in_malafat' }
  /** The staff seats in use (BOOKKEEPER and SUBMITTER members, live PENDING staff invitations) reached `maxStaff`. */
  | { kind: 'seat_limit'; used: number; cap: number };

export interface CreateFirmInvitationInput {
  organizationId: string;
  email: string;
  role: MembershipRole;
  locale: UserLocale;
  invitedByUserId: string;
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  /** The plan's staff seats (`members`); null = no limit (Malafat, no plan row). Checked under the firm's row lock. */
  maxStaff: number | null;
  auditFor(invitation: FirmInvitationRecord): AuditEventInput[];
}

export type CreateFirmInvitationResult =
  /** `renewed`: a live PENDING invitation to the address already existed; it now carries this token, role and expiry. */
  | { kind: 'created' | 'renewed'; invitation: FirmInvitationRecord }
  /** The address already belongs to a member of the firm. */
  | { kind: 'already_member' }
  | FirmInvitationRefusal;

export interface ResendFirmInvitationInput {
  organizationId: string;
  invitationId: string;
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  maxStaff: number | null;
  auditFor(invitation: FirmInvitationRecord): AuditEventInput[];
}

export type ResendFirmInvitationResult = { kind: 'resent'; invitation: FirmInvitationRecord } | FirmInvitationRefusal;

export interface RevokeFirmInvitationInput {
  organizationId: string;
  invitationId: string;
  at: Date;
  auditFor(invitation: FirmInvitationRecord): AuditEventInput[];
}

export interface DecideFirmInvitationInput {
  invitationId: string;
  /** The signed-in person; their address must be the invitation's. */
  userId: string;
  decision: 'accept' | 'decline';
  at: Date;
  auditFor(invitation: FirmInvitationRecord): AuditEventInput[];
}

/** Why an invitation can't be used: the state a 410 SETUP_LINK_UNUSABLE names. */
export type FirmInvitationDeadState = 'expired' | 'used' | 'revoked';

export type DecideFirmInvitationResult =
  | { kind: 'accepted'; invitation: FirmInvitationRecord; membership: MembershipRecord }
  | { kind: 'declined'; invitation: FirmInvitationRecord }
  | { kind: 'not_found' }
  /** The signed-in person's address isn't the invitation's. */
  | { kind: 'email_mismatch' }
  | { kind: 'unusable'; state: FirmInvitationDeadState }
  | { kind: 'not_firm' }
  | { kind: 'managed_in_malafat' };

export interface SignupFromFirmInvitationInput {
  tokenDigest: string;
  /** MUT-2599: false = a random password nobody holds. Absent = true. */
  passwordChosen?: boolean;
  /** MUT-2599: the Barmajiyat account the invitation is accepted with, connected in the same transaction. */
  identityLink?: PendingIdentityLink;
  at: Date;
  passwordHash: string;
  displayName: string;
  personal: CreateUserInput['personal'];
  terms: TermsAcceptanceInput;
  auditFor(created: { userId: string; personalOrganizationId: string; invitation: FirmInvitationRecord }): AuditEventInput[];
}

export type SignupFromFirmInvitationResult =
  | { kind: 'created'; user: UserRecord; personalOrganization: Organization; invitation: FirmInvitationRecord }
  | { kind: 'account_exists' }
  | { kind: 'unusable' };

export interface FirmInvitationRepository {
  /**
   * One transaction under the firm's row lock: refuses where team features are off or Malafat syncs the members,
   * refuses an address that is already a member, marks an expired PENDING invitation to the address EXPIRED, renews a
   * live PENDING one (new token, role and expiry), and otherwise counts the staff seats against `maxStaff` before it
   * creates the invitation. An OWNER invitation takes no staff seat. `auditFor` commits in the same transaction.
   */
  create(input: CreateFirmInvitationInput): Promise<CreateFirmInvitationResult>;
  /** Under the firm's lock: a PENDING invitation gets a new token and expiry; an expired one takes its seat back first (seat check). */
  resend(input: ResendFirmInvitationInput): Promise<ResendFirmInvitationResult>;
  /** A PENDING invitation becomes REVOKED (its link answers `revoked`). Null when there is no PENDING one with that id on the firm. */
  revoke(input: RevokeFirmInvitationInput): Promise<FirmInvitationRecord | null>;
  /** The firm's PENDING invitations, expired ones included (the owner resends or revokes them); oldest first. */
  listPending(organizationId: string): Promise<FirmInvitationRecord[]>;
  /** PENDING and unexpired at `at`, for this address, across firms; oldest first (GET /v1/me `invitations`). */
  listPendingForEmail(email: string, at: Date): Promise<FirmInvitationRecord[]>;
  findById(id: string): Promise<FirmInvitationRecord | null>;
  findByDigest(tokenDigest: string): Promise<FirmInvitationRecord | null>;
  /**
   * Under the firm's row lock: the signed-in person (their address must be the invitation's) accepts or declines a
   * PENDING, unexpired invitation. Accept creates the membership with the invited role (an existing membership is kept
   * as it is). The seat was counted when the invitation was made, so accept never re-counts it.
   */
  decide(input: DecideFirmInvitationInput): Promise<DecideFirmInvitationResult>;
  /**
   * One transaction, serialised per address like self-service signup: a new account for the invitation's address
   * (ACTIVE, address verified, no trial, its own personal profile and terms), only while the invitation is PENDING and
   * unexpired and no account holds the address. The invitation stays PENDING: the person signs in and accepts.
   * Never a setup or reset link (D3).
   */
  signup(input: SignupFromFirmInvitationInput): Promise<SignupFromFirmInvitationResult>;
}

export interface SignupAccountantInput {
  tokenDigest: string;
  /** MUT-2599: false = a random password nobody holds. Absent = true. */
  passwordChosen?: boolean;
  /** MUT-2599: the Barmajiyat account the invitation is accepted with, connected in the same transaction. */
  identityLink?: PendingIdentityLink;
  at: Date;
  passwordHash: string;
  displayName: string;
  /** The accountant's own personal profile (`personalProfileFor`), as every account has (MUT-120). */
  personal: CreateUserInput['personal'];
  terms: TermsAcceptanceInput;
  auditFor(created: { userId: string; personalOrganizationId: string; grant: AccountantGrantRecord }): AuditEventInput[];
}

export type SignupAccountantResult =
  | { kind: 'created'; user: UserRecord; personalOrganization: Organization; grant: AccountantGrantRecord }
  | { kind: 'account_exists' }
  | { kind: 'unusable' };

export interface AcceptAccountantInput {
  tokenDigest: string;
  accountantUserId: string;
  at: Date;
  /** MUT-565: the most ACTIVE grants the accountant may hold after this accept would make one more; absent = no cap. */
  maxActive?: number | null;
  auditFor(grant: AccountantGrantRecord): AuditEventInput[];
}

/** MUT-565: accepted, or refused at the cap (`active`: the ACTIVE grants counted under the lock). */
export type AcceptAccountantResult = { kind: 'accepted'; grant: AccountantGrantRecord } | { kind: 'cap_reached'; active: number };

// ---- MUT-763 (accountant channel, epic MUT-762): an approved accountant creates a customer's account -----------------

/**
 * One customer an approved accountant creates. The whole write is ONE transaction (`provision.create`): a passwordless
 * user (no trial, address unverified), their personal profile, an owned BUSINESS profile, an ACTIVE read grant for the
 * accountant (ADR-245: his access stays read-only), a SETUP-purpose setup link carrying the claim code's digest, and the
 * audit rows. The setup link and the code are never returned to the accountant; only their digests are stored.
 */
export interface ProvisionCustomerInput {
  /** The acting accountant. Their approval is re-checked inside the transaction. */
  accountantUserId: string;
  /** Normalised (normalizeEmail). */
  email: string;
  displayName: string;
  /** The language of the account and of the mail. */
  locale: UserLocale;
  /** The customer's own personal profile, as every account has (MUT-120). */
  personal: { name: string; slug: string; defaultCurrency: string; timezone: string };
  /** The owned BUSINESS profile the accountant reads. */
  profile: { name: string; slug: string; defaultCurrency: string; timezone: string };
  /** The SETUP link: its HMAC digest and when it ends (14 days). */
  setupLink: { tokenDigest: string; expiresAt: Date };
  /** HMAC of the 6-digit claim code, bound to `email` (auth/sign-in-code.ts, purpose-separated). */
  claimCodeDigest: string;
  at: Date;
  /** MUT-580 (D-1): the customer's referral to this accountant, when he is a partner; written in the same transaction. */
  referral?: ReferralDraft | null;
  /**
   * MUT-1352 (ADR-469, plan T4): the trial the accountant gives, a grant on the new person written in the same
   * transaction (no account without its trial, no trial without its account). `givenByUserId` is the accountant.
   */
  trialGrant?: { id: string; tier: BillingTierRecord; reason: string; expiresAt: Date; cohort: string | null; referredByUserId: string | null } | null;
  /** MUT-2375 (ADR-728): the marketing_email yes the accountant recorded, in the same transaction. Absent = none. */
  consentChange?: Omit<ConsentEventRecord, 'userId'> | null;
  /** Written in the same transaction, on the new BUSINESS profile. */
  auditFor(created: { userId: string; personalOrganizationId: string; organizationId: string; grant: AccountantGrantRecord }): AuditEventInput[];
}

export type ProvisionCustomerResult =
  | { kind: 'created'; user: UserRecord; personalOrganization: Organization; organization: Organization; grant: AccountantGrantRecord }
  /** The accountant has no operator approval (or it was withdrawn). Nothing is written. */
  | { kind: 'not_approved' }
  /** The address already has an account. Nothing is written. */
  | { kind: 'account_exists' };

/** An accountant's operator approval and daily limits; a null limit means the default (50 creations, 100 existing-address tries). */
export interface ProvisionApproval {
  enabled: boolean;
  createLimitPerDay: number | null;
  lookupLimitPerDay: number | null;
}

/** The setup link a provisioned account was created with (the claim step's server side reads and updates it). */
export interface ProvisionedSetupLink {
  tokenDigest: string;
  purpose: SetupLinkPurpose;
  claimCodeDigest: string | null;
  claimCodeAttempts: number;
  /** PENDING until the mail is sent; null on a link that is not a provisioned account's. */
  mailStatus: 'PENDING' | 'SENT' | 'FAILED' | null;
  expiresAt: Date;
}

export interface ProvisionRepository {
  /**
   * One transaction, serialised per address (the signup lock): the accountant must be approved (`not_approved`), the
   * address must hold no account (`account_exists`), then everything in ProvisionCustomerInput is written or nothing
   * is. UniqueViolation on a duplicate setup-link digest or a slug.
   */
  create(input: ProvisionCustomerInput): Promise<ProvisionCustomerResult>;
  /** The operator's approval and limits, stamped together. Null for an unknown person. */
  setApproval(input: { userId: string; enabled: boolean; createLimitPerDay: number | null; lookupLimitPerDay: number | null; at: Date; audit?: AuditEventInput[] }): Promise<ProvisionApproval | null>;
  approvalOf(userId: string): Promise<ProvisionApproval | null>;
  /** Who created this account, and when; null when the account was not provisioned. `accountantUserId` is null once theirs is deleted. */
  originOf(userId: string): Promise<{ accountantUserId: string | null; provisionedAt: Date } | null>;
  /** The person's newest setup link (the provisioned one at creation). */
  setupLinkOf(userId: string): Promise<ProvisionedSetupLink | null>;
  /** MUT-764: accounts this accountant created at or after `since` (from `users.provisionedByUserId`), for the daily creation limit. */
  countCreatedSince(accountantUserId: string, since: Date): Promise<number>;
  /** MUT-764: this accountant's existing-address attempts at or after `since` (`accountant.customer_lookup_existing` audit rows by actor), for the daily lookup limit. */
  countLookupsSince(accountantUserId: string, since: Date): Promise<number>;
  /** MUT-764: provisioned accounts nobody has ever claimed (the operator's list), newest first. */
  listUnclaimed(input: { limit: number }): Promise<UnclaimedProvisionedAccount[]>;
  /**
   * MUT-765 (ACCT-6, ACCT-10, R6): one transaction under the customer's row lock. Refuses `not_found` unless the
   * customer was provisioned by this accountant (and he still holds the ACTIVE grant on their business profile), and
   * `claimed` once they ever claimed it (MUT-2864: an operator `--lock` does not undo that). With `email`: refuses `email_taken` when another account holds it (the signup
   * lock), else moves the account to it. Then cancels every open link, writes the fresh SETUP link with the new claim
   * code's digest (attempts 0, mail PENDING) and `auditFor(...)`.
   */
  reissue(input: ReissueProvisionedLinkInput): Promise<ReissueProvisionedLinkResult>;
  /**
   * MUT-2375 (ADR-728): the accountant records or changes the customer's marketing_email. One transaction under the
   * customer's row lock, with `reissue`'s refusals (`not_found`, `claimed`). The person's own answer is never replaced:
   * then nothing is written and `marketingEmail` is null.
   */
  recordConsent(input: { accountantUserId: string; customerUserId: string; change: Omit<ConsentEventRecord, 'userId'> }): Promise<{ kind: 'recorded'; marketingEmail: boolean | null; changed: boolean } | { kind: 'not_found' } | { kind: 'claimed' }>;
  /**
   * MUT-765: one wrong claim code on this link, counted atomically. Returns the wrong tries so far (the fifth locks
   * the code); null when the link carries no claim code or its code is already locked (nothing counted).
   */
  failClaimCode(tokenDigest: string): Promise<number | null>;
  /** MUT-765: the claim side of the setup link with this digest; null for an unknown link. */
  claimOf(tokenDigest: string): Promise<ProvisionedSetupLink | null>;
  /** MUT-765: whether the mail carrying this link was handed to the mail service. */
  setMailStatus(tokenDigest: string, status: 'SENT' | 'FAILED'): Promise<void>;
  /** MUT-765 (R6): links made for the customer at or after `since` other than the one their account was created with (each reissue and change of address makes one), for the reissue cap. */
  countReissuesSince(userId: string, since: Date): Promise<number>;
  /**
   * MUT-767 (R1): unclaimed provisioned accounts that are not closing, oldest first, after `after` (provisionedAt, then
   * id) for paging: the daily sweep's input.
   */
  sweepRows(input: { limit: number; after?: { provisionedAt: Date; userId: string } | undefined }): Promise<UnclaimedSweepRow[]>;
  /** MUT-767: the reminder stages (days) each customer was already sent (`accountant.customer_reminded` audit rows). */
  remindedStages(userIds: readonly string[]): Promise<Map<string, number[]>>;
  /**
   * MUT-767 (R1): one transaction under the user-row lock. Only while the account is still unclaimed, provisioned at or
   * before `provisionedBefore` and not closing: closes it with its grace already over (`requestedAt` = when it was
   * created, `deleteAfter` = `at`), so the hourly purge (accounts/purge-run.ts) deletes it with its Stripe customers;
   * cancels its open links and writes `audit`. False (nothing written) otherwise.
   */
  expireUnclaimed(input: { userId: string; provisionedBefore: Date; at: Date; audit: AuditEventInput[] }): Promise<boolean>;
  /** MUT-766: the customer, when this accountant created the account and nobody has claimed it yet; else null. */
  unclaimedCustomerOf(accountantUserId: string, customerUserId: string): Promise<UserRecord | null>;
  /** MUT-765: the customers this accountant created, newest first, claimed or not (the desk's list). `before` pages by provisionedAt. */
  customersOf(accountantUserId: string, input: { limit: number; before?: Date | undefined }): Promise<ProvisionedCustomerRow[]>;
}

export interface ReissueProvisionedLinkInput {
  accountantUserId: string;
  customerUserId: string;
  /** A new address (normalised) for a change of email; omitted to keep the current one. */
  email?: string | undefined;
  setupLink: { tokenDigest: string; expiresAt: Date };
  /**
   * HMAC of the new claim code, bound to the address the link goes to (known inside the transaction). Null (MUT-767,
   * a customer reminder) keeps the accountant's last code and its wrong tries on the fresh link, or answers `held`
   * (MUT-2865) and writes nothing: no code since the last operator `--lock`, that code locked by wrong tries, an
   * operator's link still open, or the account disabled or closing. So a mailed link never goes without a code.
   */
  claimCodeDigestFor: ((email: string) => string) | null;
  at: Date;
  /** Written in the same transaction. `organizationId` is the customer's business profile the grant reads. */
  auditFor(context: { organizationId: string; grant: AccountantGrantRecord; previousEmail: string }): AuditEventInput[];
}

export type ReissueProvisionedLinkResult =
  | { kind: 'issued'; email: string; previousEmail: string; displayName: string; locale: UserLocale; organization: Organization }
  | { kind: 'not_found' }
  | { kind: 'claimed' }
  | { kind: 'email_taken' }
  /** MUT-2865: a reminder only (`claimCodeDigestFor` null): none may be sent now. Nothing is written. */
  | { kind: 'held' };

/** MUT-767: one unclaimed provisioned account, as the daily sweep reads it. */
export interface UnclaimedSweepRow {
  userId: string;
  email: string;
  displayName: string;
  locale: UserLocale;
  accountantUserId: string | null;
  provisionedAt: Date;
}

/** One customer an accountant created, with what the desk shows about their claim. */
export interface ProvisionedCustomerRow {
  userId: string;
  email: string;
  displayName: string;
  locale: UserLocale;
  provisionedAt: Date;
  /** True once the customer has claimed the account; an operator `--lock` does not undo it (MUT-2864). */
  claimed: boolean;
  /** MUT-2375: the marketing choice on record (none = false); null once claimed or once the person answered themselves. */
  marketingEmail: boolean | null;
  /** The business profile the accountant reads; null if it is gone. */
  profile: { id: string; name: string } | null;
  /** The newest setup link; null if there is none. */
  link: (ProvisionedSetupLink & { usedAt: Date | null; cancelledAt: Date | null; createdAt: Date }) | null;
}

/** One provisioned account never claimed. `accountantUserId` is null once the accountant's account is deleted. */
export interface UnclaimedProvisionedAccount {
  userId: string;
  email: string;
  displayName: string;
  accountantUserId: string | null;
  provisionedAt: Date;
}

// ---- MUT-2001 (MUT-1425 R1, ADR-626): accountant client requests ----------------------------------------------------

export type AccountantClientRequestStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';

export interface AccountantClientRequestRecord {
  id: string;
  accountantUserId: string;
  /** sessionDigest of the normalised address: the per-address limits outlive anonymisation. */
  targetEmailDigest: string;
  /** Normalised; null once the target's account closed. */
  targetEmail: string | null;
  /** Bound when the address's verified account reads or answers it. */
  targetUserId: string | null;
  note: string | null;
  locale: UserLocale;
  /** As stored: PENDING past `expiresAt` reads as expired (accountantRequestStatusAt). */
  status: AccountantClientRequestStatus;
  createdAt: Date;
  expiresAt: Date;
  respondedAt: Date | null;
  resentAt: Date | null;
}

/** The limits counted in the table at send and resend (ADR-626 d3). */
export interface AccountantRequestLimits {
  /** Sends and resends by one accountant in the 24 hours before `at`. */
  perAccountantPerDay: number;
  /** Sends and resends by one accountant to one address in the 7 days before `at`. */
  perAddressPerWeek: number;
  /** No send to an address that declined this accountant within this many ms. */
  coolOffMs: number;
}

export type AccountantRequestLimited = { kind: 'limited'; retryAfterSeconds: number };

export interface CreateAccountantRequestInput {
  id: string;
  accountantUserId: string;
  targetEmail: string;
  targetEmailDigest: string;
  /** The address's account, when one holds it (the route looks it up; never answered to the accountant). */
  targetUserId: string | null;
  note: string | null;
  locale: UserLocale;
  at: Date;
  expiresAt: Date;
  limits: AccountantRequestLimits;
  auditFor(request: AccountantClientRequestRecord): AuditEventInput[];
}

/**
 * `created`: a new PENDING request. `open`: a live PENDING one to the same address already exists (nothing written, not
 * counted). `limited`: a limit or the cool-off refused it (nothing written).
 */
export type CreateAccountantRequestResult = { kind: 'created'; request: AccountantClientRequestRecord } | { kind: 'open'; request: AccountantClientRequestRecord } | AccountantRequestLimited;

/** A keyset cursor over (createdAt desc, id desc). */
export interface AccountantRequestCursor {
  createdAt: Date;
  id: string;
}

export interface AcceptAccountantRequestInput {
  requestId: string;
  /** The answering person: the request must be bound to them or addressed to `email`. */
  userId: string;
  email: string;
  /** Profiles the route checked the person owns. */
  organizationIds: readonly string[];
  /** The accountant's address, written on each new grant's inviteEmail. */
  accountantEmail: string;
  at: Date;
  /** ACCOUNTANTS_PER_PROFILE_MAX: a profile at it is skipped (`limit`). */
  maxPerProfile: number;
  /** MUT-565: the most ACTIVE grants the accountant may hold; past it nothing is written (`cap_reached`). */
  maxActive?: number | null;
  auditFor(request: AccountantClientRequestRecord, grants: readonly AccountantGrantRecord[]): AuditEventInput[];
}

export type AcceptAccountantRequestResult =
  | {
      kind: 'accepted';
      request: AccountantClientRequestRecord;
      /** New ACTIVE grants (origin ACCOUNTANT_REQUEST), or an owner's pending invite to this accountant activated. */
      granted: AccountantGrantRecord[];
      /** Profiles left as they were: already shared with this accountant, or at the per-profile limit. */
      skipped: { organizationId: string; reason: 'already' | 'limit' }[];
    }
  | { kind: 'cap_reached'; active: number };

export interface AccountantRequestRepository {
  /**
   * One transaction under the accountant's row lock: a live PENDING request to the same digest answers `open`; else the
   * limits (sends and resends counted from the table) and the cool-off answer `limited`; else a PENDING request and
   * `auditFor(request)` are written.
   */
  create(input: CreateAccountantRequestInput): Promise<CreateAccountantRequestResult>;
  /** The accountant's own request; null for another's or an unknown id. */
  getForAccountant(accountantUserId: string, id: string): Promise<AccountantClientRequestRecord | null>;
  /** The accountant's requests newest first after `cursor`, created at or after `since`, at most `limit`. */
  listForAccountant(input: { accountantUserId: string; since: Date; cursor?: AccountantRequestCursor | null; limit: number }): Promise<AccountantClientRequestRecord[]>;
  /** PENDING → CANCELLED (conditional, with audit); null when it isn't the accountant's or isn't pending. */
  cancel(input: { accountantUserId: string; id: string; at: Date; auditFor(request: AccountantClientRequestRecord): AuditEventInput[] }): Promise<AccountantClientRequestRecord | null>;
  /**
   * A PENDING (or expired-PENDING) request of the accountant gets a new expiry and `resentAt`, counted in the limits as a
   * send. Null when it isn't theirs or was answered or cancelled.
   */
  resend(input: { accountantUserId: string; id: string; at: Date; expiresAt: Date; limits: AccountantRequestLimits; auditFor(request: AccountantClientRequestRecord): AuditEventInput[] }): Promise<AccountantClientRequestRecord | AccountantRequestLimited | null>;
  /**
   * The live PENDING requests to this person (bound to `userId`, or addressed to `email` and then bound to them), newest
   * first. Binding is the only write.
   */
  listPendingForTarget(input: { userId: string; email: string; at: Date }): Promise<AccountantClientRequestRecord[]>;
  /**
   * One transaction: the live PENDING request addressed to the person becomes ACCEPTED, and each profile gets the
   * accountant's ACTIVE grant (an owner's PENDING invite to the accountant's address is activated instead of a new row).
   * Null when there is no such live request for the person.
   */
  accept(input: AcceptAccountantRequestInput): Promise<AcceptAccountantRequestResult | null>;
  /** PENDING → DECLINED for the person (conditional, with audit); null when there is no such live request. */
  decline(input: { requestId: string; userId: string; email: string; at: Date; auditFor(request: AccountantClientRequestRecord): AuditEventInput[] }): Promise<AccountantClientRequestRecord | null>;
  /** Account closure: the person's received requests lose their address and note (bound by user or by address). */
  anonymiseForTarget(input: { userId: string; email: string }): Promise<number>;
}

export interface AccountantGrantRepository {
  /** MUT-2892: the PENDING grant for a Team invitation, made or opened again with a fresh token; null when it is not to be opened (`decideTeamOffer`). Under the profile's lock. */
  openTeamInvite(input: OpenTeamInviteInput): Promise<AccountantGrantRecord | null>;
  /**
   * One transaction under the profile's row lock: ends an expired PENDING invite to the same address, then refuses
   * when a live one exists (`already_invited`) or the profile holds `max` live grants (`limit`), else creates a PENDING
   * grant and writes `auditFor(grant)`.
   */
  invite(input: InviteAccountantInput): Promise<InviteAccountantResult>;
  /** PENDING and ACTIVE grants on the profile (REVOKED and LEFT are history), oldest first. */
  listByOrganization(organizationId: string): Promise<AccountantGrantRecord[]>;
  /**
   * MUT-612: grants the accountant ended themselves (LEFT) at or after `since`, newest first: the owner's quiet "left" line.
   * MUT-2001: and invites the accountant declined on their desk (DECLINED), the same 30-day line.
   */
  listLeft(organizationId: string, since: Date): Promise<AccountantGrantRecord[]>;
  /** MUT-2781: the accepted grant this address, or this person under another address, held here and lost (REVOKED or LEFT), the latest; null when none. */
  lastEnded(organizationId: string, inviteEmail: string, accountantUserId: string | null): Promise<AccountantGrantRecord | null>;
  findByDigest(tokenDigest: string): Promise<AccountantGrantRecord | null>;
  /** The accountant's ACTIVE grant on the profile, if any. selectProfile's one read after a membership miss. */
  findActive(accountantUserId: string, organizationId: string): Promise<AccountantGrantRecord | null>;
  /** Every ACTIVE grant the person holds as an accountant, oldest accept first. */
  listActiveByAccountant(accountantUserId: string): Promise<AccountantGrantRecord[]>;
  /**
   * MUT-575 (ADR-249): the grants behind the person's client books: ACTIVE ones and REVOKED ones not yet dismissed,
   * oldest accept first. LEFT is never returned (the accountant chose to stop). One indexed query.
   */
  listForAccountant(accountantUserId: string): Promise<AccountantGrantRecord[]>;
  /** MUT-762: sets (or clears) the accountant's phone note on their ACTIVE grant on the profile; false when they hold none. */
  setContactPhone(accountantUserId: string, organizationId: string, phone: string | null): Promise<boolean>;
  /**
   * MUT-1725 (ADR-512 d5): the owner's write switch on a PENDING or ACTIVE grant on their profile, with `auditFor(grant)`
   * when it changed. Null when there is no such grant.
   */
  setCanWrite(input: { organizationId: string; grantId: string; canWrite: boolean; at: Date; auditFor(grant: AccountantGrantRecord): AuditEventInput[] }): Promise<AccountantGrantRecord | null>;
  /**
   * Conditional: only a PENDING grant with this digest, unexpired at `at`, becomes ACTIVE for `accountantUserId`
   * (token nulled), with `auditFor(grant)`. Null when it lost: unknown, used, ended, expired, a concurrent accept, or
   * the person already holds an ACTIVE grant on that profile. Of two concurrent accepts, exactly one wins.
   * MUT-565 (ADR-251): with `maxActive`, the accountant's row is locked first (their accepts run one at a time) and
   * their ACTIVE grants counted; at `maxActive` nothing is written (`cap_reached`): the invite stays PENDING with its token.
   */
  accept(input: AcceptAccountantInput): Promise<AcceptAccountantResult | null>;
  /**
   * MUT-565: how many ACTIVE grants the accountant accepted before this one (acceptedAt, then id): its rank among their
   * client books. selectProfile's one extra read; on the (accountantUserId, status) index.
   */
  countActiveBefore(accountantUserId: string, grant: Pick<AccountantGrantRecord, 'id' | 'acceptedAt'>): Promise<number>;
  /**
   * One transaction, serialised per address: no account may hold the invite's address (`account_exists`); the grant is
   * claimed as `accept` does (`unusable` when it can't be); then the user (ACTIVE, email verified, no signup review, no
   * trial: entitled only once they subscribe or the operator grants it), their personal profile and membership, the
   * terms, and the grant's accountant are written.
   */
  signupAndAccept(input: SignupAccountantInput): Promise<SignupAccountantResult>;
  /** An owner ends a PENDING or ACTIVE grant on their profile (REVOKED). Null when there is none to end. */
  revoke(input: { organizationId: string; grantId: string; at: Date; auditFor(grant: AccountantGrantRecord): AuditEventInput[] }): Promise<AccountantGrantRecord | null>;
  /** The accountant ends their ACTIVE grant (LEFT). Null when they hold none on that profile. */
  leave(input: { organizationId: string; accountantUserId: string; at: Date; auditFor(grant: AccountantGrantRecord): AuditEventInput[] }): Promise<AccountantGrantRecord | null>;
  /**
   * MUT-575: the accountant removes an ended client: every undismissed REVOKED grant they held on the profile gets
   * `dismissedAt = at` (so an older one can't resurface). Conditional; answers how many it dismissed. No audit row.
   */
  dismiss(input: { organizationId: string; accountantUserId: string; at: Date }): Promise<number>;
  /** Stamps lastViewedAt and appends `audit` (the caller throttles); only on an ACTIVE grant, else nothing is written. */
  touchViewed(input: { grantId: string; at: Date; audit: AuditEventInput[] }): Promise<void>;
  /**
   * MUT-1547 (ADR-512): the accountant's office: the Business profile they created that is marked an office (the oldest,
   * should there be more). Null when they have none. A grant that becomes ACTIVE (accept, provision) names it.
   */
  officeOf(accountantUserId: string): Promise<string | null>;
  /**
   * MUT-1547: makes the accountant's own Business profile their office (stamps `accountantOfficeAt` unless set) and gives
   * the office key to their grants, client records and ranges that have none: the migration's backfill for one person,
   * in one transaction. False (nothing written) when the profile is not a Business profile they created, or they already
   * have another office.
   */
  adoptOffice(input: { accountantUserId: string; organizationId: string; at: Date }): Promise<boolean>;
  /**
   * MUT-1548 (ADR-512 d4): an ACTIVE grant on the profile held by an office the person is a member of, and their role
   * in that office. The oldest grant when two offices hold one. Null when none.
   */
  findActiveViaOffice(userId: string, organizationId: string): Promise<{ grant: AccountantGrantRecord; role: MembershipRole } | null>;
  /** MUT-1548: the office's client books, ACTIVE and undismissed REVOKED, oldest accepted first (as listForAccountant). */
  listForOffice(officeOrganizationId: string): Promise<AccountantGrantRecord[]>;
  /** MUT-1548: the office the person works in (a profile marked `accountantOfficeAt` they are a member of): OWNER before staff, then the oldest office. */
  officeMembershipOf(userId: string): Promise<{ officeId: string; role: MembershipRole } | null>;
  /**
   * MUT-2001: owners' live PENDING invites addressed exactly to `inviteEmail` (the accountant's verified address), newest
   * first after `cursor`, at most `limit`; and, with `since`, the ones this address declined since then.
   */
  listInvitesToEmail(input: { inviteEmail: string; at: Date; since: Date; cursor?: AccountantRequestCursor | null; limit: number }): Promise<AccountantGrantRecord[]>;
  /** MUT-2001: the live PENDING invite `grantId` addressed exactly to `inviteEmail`; null otherwise. */
  findInviteTo(input: { grantId: string; inviteEmail: string; at: Date }): Promise<AccountantGrantRecord | null>;
  /** MUT-2001: a PENDING invite to `inviteEmail` becomes DECLINED (token nulled) with audit; null when there is none. */
  declineInvite(input: { grantId: string; inviteEmail: string; at: Date; auditFor(grant: AccountantGrantRecord): AuditEventInput[] }): Promise<AccountantGrantRecord | null>;
}

// ---- MUT-1098 (ADR-387): owner invites (co-owners; HANDOVER reserved for MUT-834) ------------------------------------

export type OwnerInviteKind = 'CO_OWNER' | 'HANDOVER';
export type OwnerInviteStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';

/** One invite to own a profile. Expiry is computed (`expiresAt`), never stored: a PENDING row past it is "ended". */
export interface OwnerInviteRecord {
  id: string;
  organizationId: string;
  kind: OwnerInviteKind;
  /** Normalised (normalizeEmail). */
  inviteEmail: string;
  /** The inviter's app language at send time: the invite mail's, the accepted note's and a signup's. */
  locale: UserLocale;
  /** The main owner who invited; null once their account is deleted. */
  invitedByUserId: string | null;
  /** HANDOVER only (MUT-834): the co-owner asked to take over. */
  targetUserId: string | null;
  status: OwnerInviteStatus;
  /**
   * HMAC of the invite token (sessionDigest). Kept after the invite ends, so a used, declined or cancelled link answers
   * with its own reason (AC6); no state but PENDING lets it do anything.
   */
  tokenDigest: string | null;
  expiresAt: Date;
  acceptedUserId: string | null;
  /** When it was accepted, declined or cancelled. */
  endedAt: Date | null;
  /** When the main owner dismissed a declined or ended row (ux A1); null = still listed. */
  dismissedAt: Date | null;
  createdAt: Date;
}

export interface CreateOwnerInviteInput {
  organizationId: string;
  /** The main owner inviting (re-checked under the row lock: `ownerInviteRefusal`). */
  actorId: string;
  actorEmail: string;
  /** Normalised. */
  inviteEmail: string;
  locale: UserLocale;
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  /** MUT-704: the most owners the creator's plan allows (`ownerCapForPlan`); absent or null is the legacy cap. */
  planCap?: number | null | undefined;
  /** Written in the invite's transaction. */
  auditFor(invite: OwnerInviteRecord): AuditEventInput[];
}

export type CreateOwnerInviteResult = { kind: 'created'; invite: OwnerInviteRecord } | { kind: 'not_found' } | OwnerInviteRefusal;

/** Why an accept, a signup or a decline can't use its token (AC6). */
export type OwnerInviteUnusable = { kind: 'unusable'; reason: UnusableReason };

/** Refusals at accept beyond the token itself (the grantOwner rules, checked under the row lock). */
export type OwnerInviteAcceptRefusal =
  | { kind: 'email_mismatch'; inviteEmail: string }
  | { kind: 'already_owner' }
  | { kind: 'role_conflict'; role: MembershipRole }
  | { kind: 'personal_profile' }
  | { kind: 'not_business' }
  | { kind: 'not_co_ownable' }
  | { kind: 'limit'; count: number };

export interface AcceptOwnerInviteInput {
  tokenDigest: string;
  userId: string;
  /** The accepter's address: only the exact invited address may accept (AC5). */
  userEmail: string;
  at: Date;
  requestId: string | null;
}

export type AcceptOwnerInviteResult =
  | { kind: 'accepted'; invite: OwnerInviteRecord; membership: MembershipRecord; endedAccountantGrantId: string | null }
  /** This person already accepted this very invite: a retry answers as the first accept did. */
  | { kind: 'already_accepted'; invite: OwnerInviteRecord }
  | OwnerInviteUnusable
  | OwnerInviteAcceptRefusal;

export interface SignupOwnerInviteInput {
  tokenDigest: string;
  /** MUT-2599: false = a random password nobody holds. Absent = true. */
  passwordChosen?: boolean;
  /** MUT-2599: the Barmajiyat account the invitation is accepted with, connected in the same transaction. */
  identityLink?: PendingIdentityLink;
  at: Date;
  passwordHash: string;
  displayName: string;
  personal: CreateUserInput['personal'];
  terms: TermsAcceptanceInput;
  /** OWNER_INVITE_SIGNUP_TRIAL (MUT-1097 Q3): when the new account's trial starts; null = no trial. */
  trialStartsAt: Date | null;
  requestId: string | null;
}

export type SignupOwnerInviteResult =
  | { kind: 'created'; user: UserRecord; personalOrganization: Organization; invite: OwnerInviteRecord }
  | { kind: 'account_exists' }
  | OwnerInviteUnusable
  | { kind: 'personal_profile' }
  | { kind: 'not_business' }
  | { kind: 'not_co_ownable' }
  | { kind: 'limit'; count: number };

export type DeclineOwnerInviteResult = { kind: 'declined'; invite: OwnerInviteRecord } | OwnerInviteUnusable;

export type EndOwnerInviteResult = { kind: 'cancelled'; invite: OwnerInviteRecord } | { kind: 'dismissed'; invite: OwnerInviteRecord } | { kind: 'not_found' };

export interface OwnerInviteRepository {
  /**
   * One transaction under the organization's row lock (AC2): the profile, its owners, the address's account and role,
   * and the profile's invites are read, `ownerInviteRefusal` decides, then an expired PENDING invite to the same
   * address is closed (CANCELLED and dismissed: the new row replaces it) and a PENDING invite is written with
   * `auditFor`. The partial unique index backs `already_invited` against a race.
   */
  invite(input: CreateOwnerInviteInput): Promise<CreateOwnerInviteResult>;
  findByDigest(tokenDigest: string): Promise<OwnerInviteRecord | null>;
  /** The listed rows of these profiles (PENDING or DECLINED, not dismissed), one read; state is computed by the caller. */
  listFor(organizationIds: readonly string[]): Promise<OwnerInviteRecord[]>;
  /**
   * One transaction under the organization's row lock (AC5): a PENDING, unexpired CO_OWNER invite for this digest,
   * the exact address, then the grantOwner rules counting owners only (the invite already holds its seat, so an accept
   * at a full table succeeds); then the OWNER membership, the invite ACCEPTED, an ACTIVE accountant grant of the person on the
   * profile LEFT, and the audit rows (`membership.granted` via invite, `owner_invite.accepted`, `accountant.left`).
   * Of two accepts at the last seat, one wins (the lock queues them; the second sees the seat taken). A retry by the
   * person who already accepted answers `already_accepted`.
   */
  accept(input: AcceptOwnerInviteInput): Promise<AcceptOwnerInviteResult>;
  /**
   * One transaction, serialised per address and under the organization's row lock: no account may hold the address
   * (`account_exists`); the invite is claimed as `accept` claims it; the user (ACTIVE, email verified, no signup
   * review, the trial `trialStartsAt` says), their personal profile, the terms and the OWNER membership are written.
   */
  signupAndAccept(input: SignupOwnerInviteInput): Promise<SignupOwnerInviteResult>;
  /** The invitee says no, signed in or not (the token proves the mail arrived): DECLINED, audited. */
  decline(input: { tokenDigest: string; at: Date; requestId: string | null }): Promise<DeclineOwnerInviteResult>;
  /**
   * The main owner's DELETE (the route checks who asks): a live PENDING invite is CANCELLED (`owner_invite.cancelled`);
   * a DECLINED or ended one is dismissed. Anything else (accepted, cancelled, dismissed, another profile's) is not_found.
   */
  end(input: { organizationId: string; inviteId: string; actorId: string; at: Date; requestId: string | null }): Promise<EndOwnerInviteResult>;
  /**
   * MUT-834 (Q2 = B): the main owner asks a co-owner to take the profile over. Under the row lock: an expired request
   * is closed first (the partial unique index allows one PENDING handover per profile), `handoverRequestRefusal`
   * decides, then a PENDING HANDOVER invite (the receiver's address, `targetUserId`) is written with
   * `owner_invite.invited` {kind HANDOVER}. Caps are checked at accept.
   */
  requestHandover(input: RequestHandoverInput): Promise<RequestHandoverResult>;
  /**
   * MUT-834: the receiver takes over or declines, by the invite id (signed in, in the app) or the mailed token. Under
   * the row lock: only the target (`not_target`), only a PENDING, unexpired request whose sender is still the main
   * owner (else `unusable` cancelled); an accept then runs `handoverRefusal` with the caps and the handover's writes
   * (`organization.owner_transferred` reason handover, `owner_invite.accepted`); a decline marks it DECLINED.
   */
  answerHandover(input: AnswerHandoverInput): Promise<AnswerHandoverResult>;
}

/** MUT-834: a handover request (Q2 = B). */
export interface RequestHandoverInput {
  organizationId: string;
  /** The main owner asking. */
  actorId: string;
  toUserId: string;
  /** The receiver's app language: the request mail's. */
  locale: UserLocale;
  tokenDigest: string;
  at: Date;
  expiresAt: Date;
  requestId: string | null;
}

export type RequestHandoverResult =
  | { kind: 'created'; invite: OwnerInviteRecord }
  | { kind: 'not_found' }
  | { kind: 'handover_pending' }
  | Extract<HandoverRefusal, { kind: 'reviewers_business' | 'managed_in_malafat' | 'not_co_ownable' | 'not_creator' | 'not_co_owner' }>;

export interface AnswerHandoverInput {
  by: { inviteId: string } | { tokenDigest: string };
  userId: string;
  answer: 'accept' | 'decline';
  at: Date;
  maxOwnedProfiles: number;
  businessCap: number | null;
  requestId: string | null;
}

export type AnswerHandoverResult =
  | { kind: 'accepted'; invite: OwnerInviteRecord; organization: Organization; fromUserId: string }
  /** The receiver already took this very request over: a retry answers as the first accept did. */
  | { kind: 'already_accepted'; invite: OwnerInviteRecord }
  | { kind: 'declined'; invite: OwnerInviteRecord }
  /** Signed in as someone other than the co-owner asked. */
  | { kind: 'not_target'; inviteEmail: string }
  | OwnerInviteUnusable
  | HandoverRefusal;

// ---- MUT-433: per-user feature flags (ADR-196) -----------------------------

/** One person's flag: on while `revokedAt` is null. A grant after a revoke re-opens the same row. */
export interface UserFeatureRecord {
  userId: string;
  feature: string;
  grantedBy: string;
  grantedAt: Date;
  revokedAt: Date | null;
}

/** MUT-2621: one feature turned off for one person: by whom (`self`: their own switch), why and since when. */
export interface FeatureOffRecord {
  userId: string;
  /** The `_off` name. */
  feature: string;
  by: string;
  reason: string | null;
  since: Date;
}

export interface FeatureHolderRecord {
  userId: string;
  email: string;
  grantedAt: Date;
}

export interface FeaturesRepository {
  /** The features the person holds now, sorted by name. */
  activeFor(userId: string): Promise<string[]>;
  /**
   * One transaction: turns the flag on (creates the row, or re-opens a revoked one at `at`) and writes `audit` only
   * when something changed. `granted: false` = it was already on (the row keeps its first `grantedAt`); two racing
   * grants change it once (eng review C3). Throws ForeignKeyViolation for an unknown user.
   */
  grant(input: { userId: string; feature: string; grantedBy: string; reason?: string; at: Date; audit: AuditEventInput[] }): Promise<{ grant: UserFeatureRecord; granted: boolean }>;
  /**
   * MUT-2621: one transaction: turns a feature off for the person (`feature` is its `_off` name) with who and why,
   * auditing only when something changed. A row the person set with their own switch becomes the operator's, so their
   * switch can't lift it. With `agentGrants`, the person's agents are disconnected in the same transaction. Nothing else
   * is touched: no grant and no data is removed.
   */
  turnOff(input: { userId: string; feature: string; by: string; reason: string; at: Date; audit: AuditEventInput[]; agentGrants?: { audit: AuditEventInput[] } }): Promise<{ changed: boolean; agentGrantsRevoked: number }>;
  /** MUT-2621: the features turned off now, oldest first: one person's, or everyone's. */
  offs(userId?: string): Promise<FeatureOffRecord[]>;
  /**
   * One transaction: turns the flag off at `at`, auditing only when it was on. With `agentGrants` (MUT-434 AC7, OV10:
   * revoking `agent_access`), every live OAuth grant the person holds is revoked (`feature_revoked`) in the same
   * transaction, and `agentGrants.audit` is written only when there was one.
   */
  revoke(input: { userId: string; feature: string; at: Date; audit: AuditEventInput[]; agentGrants?: { audit: AuditEventInput[] } }): Promise<{ revoked: boolean; agentGrantsRevoked: number }>;
  /**
   * MUT-1158: the person's own Claude switch, one transaction. Off: sets the `agent_access_off` deny flag and revokes every
   * live agent grant the person holds (`switch_off`; Malafat's confidential client is left alone), `agentGrants.audit`
   * written only when there was one, `audit` only when the flag changed. On: clears the flag; no grant comes back.
   * Same answer when repeated.
   */
  setAgentAccess(input: { userId: string; on: boolean; at: Date; audit: AuditEventInput[]; agentGrants: { audit: AuditEventInput[] } }): Promise<{ changed: boolean; agentGrantsRevoked: number }>;
  /** Everyone holding the feature now, oldest grant first (then by user id). */
  holders(feature: string): Promise<FeatureHolderRecord[]>;
}

// ---- MUT-580 (epic MUT-579, ADR-374): partner referrals ---------------------------

/** Where a referral came from: the /join link, an account the partner created (MUT-762), a pilot grant naming him (MUT-751), the operator. */
export type ReferralSource = 'PARTNER_LINK' | 'PROVISIONED' | 'PILOT' | 'OPERATOR';
export type ReferralStatus = 'SIGNED_UP' | 'PAYING' | 'EXPIRED' | 'VOID';
/** Why a referral is VOID: the partner's own address, a colleague on his business domain, or the operator removed it. */
export type ReferralVoidReason = 'SELF' | 'COLLEAGUE' | 'OPERATOR';
export const REFERRAL_STATUSES: readonly ReferralStatus[] = ['SIGNED_UP', 'PAYING', 'EXPIRED', 'VOID'];

export interface PartnerLinkRecord {
  id: string;
  partnerUserId: string;
  /** Upper-case Crockford base32 (partners/codes.ts). */
  code: string;
  createdAt: Date;
  /** Set once rotated: the code then opens nothing. */
  rotatedAt: Date | null;
}

export interface ReferralRecord {
  id: string;
  referredUserId: string;
  /** Null once the partner's account is deleted; `partnerKey` keeps his counts. */
  partnerUserId: string | null;
  /** HMAC of the partner's id (partners/program.ts `partnerKeyOf`). */
  partnerKey: string;
  partnerLinkId: string | null;
  source: ReferralSource;
  status: ReferralStatus;
  voidReason: ReferralVoidReason | null;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
  paidAt: Date | null;
}

/** A referral about to be written (partners/program.ts builds it); the person it refers is the write's own. */
export interface ReferralDraft {
  partnerUserId: string;
  partnerKey: string;
  partnerLinkId: string | null;
  source: ReferralSource;
  status: ReferralStatus;
  voidReason: ReferralVoidReason | null;
  expiresAt: Date;
  paidAt?: Date | null;
}

export type ReferralCounts = Record<ReferralStatus, number>;

/** MUT-585: a partner's acceptance of one version of the partner terms. */
export interface PartnerTermsRecord {
  termsVersion: string;
  acceptedAt: Date;
}

export interface PartnerTermsInput {
  userId: string;
  termsVersion: string;
  locale: string;
  textSha256: string;
  clientRelease: string | null;
  at: Date;
  /** MUT-1065: write only while the version's latest status row is FINAL, checked under the version's lock (the route's own check can race an operator's Back to draft). */
  requireFinal?: boolean;
}

/** MUT-1065: whether a partner terms version is in force. No row means DRAFT. */
export const PARTNER_TERMS_STATES = ['DRAFT', 'FINAL'] as const;
export type PartnerTermsState = (typeof PARTNER_TERMS_STATES)[number];

/** MUT-1065: one operator change of a terms version's status, append-only; the latest row per version is in force. */
export interface PartnerTermsStatusRecord {
  id: string;
  termsVersion: string;
  state: PartnerTermsState;
  /** The fingerprints of the texts the operator made final (or back to draft), per locale. */
  textSha256: Record<string, string>;
  /** `operator:<user id>` or the admin token's label. */
  createdBy: string;
  createdAt: Date;
}

export interface PartnerTermsStatusInput {
  termsVersion: string;
  state: PartnerTermsState;
  textSha256: Record<string, string>;
  createdBy: string;
  at: Date;
  audit: AuditEventInput[];
}

export interface PartnerRepository {
  /**
   * The partner's active link, made with `code` when there is none. Two racing calls make one row (the partial unique
   * index); the loser reads the winner's. UniqueViolation when `code` is taken (the caller draws another).
   */
  activeLink(input: { partnerUserId: string; code: string; at: Date }): Promise<PartnerLinkRecord>;
  /** The partner's active link, if he has one (never makes one). */
  activeLinkOf(partnerUserId: string): Promise<PartnerLinkRecord | null>;
  /** The link with this (normalised) code while it is active; null when unknown or rotated. */
  findActiveByCode(code: string): Promise<PartnerLinkRecord | null>;
  getLink(id: string): Promise<PartnerLinkRecord | null>;
  /** One transaction: retires the active link (if any) at `at`, makes a new one with `code`, writes `audit`. */
  rotate(input: { partnerUserId: string; code: string; at: Date; audit: AuditEventInput[] }): Promise<{ link: PartnerLinkRecord; retired: PartnerLinkRecord | null }>;
  /** The person's referral (the one that brought them), if any. */
  referralOf(referredUserId: string): Promise<ReferralRecord | null>;
  /**
   * A referral for an existing person. Writes nothing when they already have one (`created: false`, the first referrer
   * wins); ForeignKeyViolation for an unknown person.
   */
  record(input: ReferralDraft & { referredUserId: string; at: Date }): Promise<{ created: boolean; referral: ReferralRecord }>;
  /**
   * The operator's override, one transaction with `audit`: `draft` replaces whatever row the person has (or creates
   * one); null voids the existing row (reason OPERATOR). Null when there is nothing to void.
   */
  override(input: { referredUserId: string; draft: ReferralDraft | null; at: Date; audit: AuditEventInput[] }): Promise<ReferralRecord | null>;
  /** The partner's referrals counted by status, one grouped read. */
  countsFor(partnerUserId: string): Promise<ReferralCounts>;
  /**
   * MUT-583: every referral of this partner (VOID too) with the referred person's payment facts, oldest first: what the
   * Partner tab's counts and named list derive from (partners/view.ts). One read, like `reportFacts`, for one partner.
   */
  factsFor(partnerUserId: string): Promise<PartnerReferralFact[]>;
  /** MUT-583: the referrals of these people (the desk's "Via your link" badge), one read; people with none are absent. */
  referralsOf(referredUserIds: readonly string[]): Promise<ReferralRecord[]>;
  /** SIGNED_UP → PAYING with `paidAt`, while still inside its window. True when it moved. */
  markPaying(referredUserId: string, at: Date): Promise<boolean>;
  /** SIGNED_UP rows past `expiresAt` with no payment → EXPIRED, at most `limit`. Returns how many moved. */
  expireDue(at: Date, limit: number): Promise<number>;
  /**
   * MUT-585: records the acceptance of a terms version. Idempotent: a second call for the same (user, version) writes
   * nothing and says so. MUT-1065: with `requireFinal`, writes nothing and answers `notFinal` unless the version's latest
   * status is FINAL, under the same per-version lock as `setTermsStatus`.
   */
  acceptTerms(input: PartnerTermsInput): Promise<{ created: boolean; notFinal?: true }>;
  /** MUT-1065: the version's latest status row (null: never changed, so DRAFT). */
  termsStatus(termsVersion: string): Promise<PartnerTermsStatusRecord | null>;
  /** MUT-1065: every status change of the version, oldest first (the operator's history). */
  termsStatusHistory(termsVersion: string): Promise<PartnerTermsStatusRecord[]>;
  /**
   * MUT-1065: one transaction under the version's lock: appends a status row and writes `audit`. Back to DRAFT is
   * refused (`refused: 'ACCEPTED'`, nothing written) once anyone has accepted that version.
   */
  setTermsStatus(input: PartnerTermsStatusInput): Promise<{ status: PartnerTermsStatusRecord } | { refused: 'ACCEPTED' }>;
  /** MUT-1065: how many people accepted this version. */
  termsAcceptances(termsVersion: string): Promise<number>;
  /** MUT-585: the person's latest accepted version (string order = release order), or null. */
  latestTerms(userId: string): Promise<PartnerTermsRecord | null>;
  /**
   * MUT-581 (ADR-375): the facts the partner report aggregates, for people who began (referral `createdAt`, or account
   * `createdAt` for organic ones) in [from, to): every referral with its payment facts and abuse flags, and every
   * account with no referral at all (the organic baseline). One read each, no per-person queries.
   */
  reportFacts(range: { from: Date; to: Date }): Promise<{ referrals: ReferralFact[]; organic: PaymentFacts[] }>;
}

/**
 * MUT-1112 (ADR-386): a person's latest answer to one person-scope consent of the catalog (server/src/consent). One row
 * per (person, consent); the answer's version, choice, where it came from and on which surface, at the server's time.
 */
export interface ConsentAnswerRecord {
  userId: string;
  consentId: string;
  version: number;
  choice: ConsentChoice;
  source: ConsentSource;
  surface: ConsentEventSurface;
  answeredAt: Date;
}

/**
 * MUT-2318 (ADR-724): where a consent with a history was changed: a client surface, a mail's link (`email`) or the
 * operator's pilot grant (`operator`); MUT-2375: Malafat's own screen (`malafat`). The engine's own asks only ever use the client surfaces.
 */
export type ConsentEventSurface = ConsentSurface | 'email' | 'operator' | 'malafat';

/** MUT-2318 (ADR-724): one change of a consent that keeps a history (`consent_events`); never updated. */
export interface ConsentEventRecord {
  userId: string;
  consentId: string;
  version: number;
  choice: ConsentChoice;
  source: ConsentSource;
  surface: ConsentEventSurface;
  at: Date;
  /** MUT-2375 (ADR-728): the person who recorded it for them; left out when they answered themselves. */
  recordedByUserId?: string;
  /** MUT-2375: who recorded it in another system (a Malafat subject); left out otherwise. */
  recordedByRef?: string;
}

/** MUT-1112: one anonymous counter: how many prompt answers of one choice a consent version had on one surface. */
export interface ConsentCountRecord {
  consentId: string;
  version: number;
  surface: ConsentSurface;
  choice: ConsentChoice;
  count: number;
}

export interface ConsentRepository {
  /** The person's answers, one per consent they answered. */
  answersOf(userId: string): Promise<ConsentAnswerRecord[]>;
  /**
   * One transaction. A `legacy` answer is stored only when the person has none for that consent (else nothing
   * changes). Any other answer replaces the row unless it carries the same version, choice and source (a retry:
   * nothing changes). When `source` is `prompt` and the row was created or its version or choice changed, the
   * matching counter goes up by one in the same transaction (`counted`). `answeredAt` is kept on an unchanged row.
   */
  recordAnswer(answer: ConsentAnswerRecord): Promise<{ answer: ConsentAnswerRecord; changed: boolean; counted: boolean }>;
  /** A device-scope prompt answer: the counter only, no person (the route's Idempotency-Key keeps a retry from counting twice). */
  countAnswer(input: Omit<ConsentCountRecord, 'count'>): Promise<void>;
  /** Every counter (the operator's read). */
  counts(): Promise<ConsentCountRecord[]>;
  /**
   * MUT-2318 (ADR-724): one change of a consent that keeps a history (marketing_email). One transaction: when the
   * person has no answer, or it differs in version or choice, the answer row becomes this one and one history row is
   * appended (`changed`); otherwise nothing is written (a second "off" from another link is not a change). Never counted.
   * MUT-2375 (rules.ts `replacesAnswer`): a provisioner's record never replaces the person's own answer, and the
   * person's own always replaces a provisioner's, the same choice included.
   */
  recordWithHistory(change: ConsentEventRecord): Promise<{ answer: ConsentAnswerRecord; changed: boolean }>;
  /** MUT-2318: the person's history of one consent, oldest first. */
  historyOf(userId: string, consentId: string): Promise<ConsentEventRecord[]>;
}

// ---- MUT-1224 (ADR-441, ADR-442): the moments ledger and the operator's switches ------------------------------------

/** One ledger row: something that happened to one moment for one person. No content: ids, counts, slot, entry, build. */
export interface MomentEventRecord {
  userId: string;
  profileId: string | null;
  momentId: string;
  class: MomentClass;
  kind: MomentEventKind;
  channel: MomentChannel;
  answer: string | null;
  interrupting: boolean;
  at: Date;
  clientEventId: string;
  meta: Record<string, unknown> | null;
}

export interface MomentSwitchRecord {
  momentId: string;
  enabled: boolean;
  updatedBy: string;
  updatedAt: Date;
}

export interface MomentSwitchChangeRecord {
  momentId: string;
  enabled: boolean;
  changedBy: string;
  at: Date;
}

export interface MomentsRepository {
  /** The person's rows with `at` after `since`, oldest first (one indexed read; ≤ ~100 rows over 14 days). */
  eventsOf(userId: string, since: Date): Promise<MomentEventRecord[]>;
  /** Which of these client event ids the person already has (an answer is applied once). */
  knownClientEventIds(userId: string, clientEventIds: readonly string[]): Promise<Set<string>>;
  /** Inserts each row unless the person already has its clientEventId (ON CONFLICT DO NOTHING). Returns the ids taken in. */
  record(events: readonly MomentEventRecord[]): Promise<{ accepted: string[]; duplicates: string[] }>;
  /** When each moment was first eligible for the person (aging and expiry). */
  firstEligibleOf(userId: string): Promise<Record<string, Date>>;
  /** Stamps `at` on each moment that has no first-eligible time yet; existing ones keep theirs. */
  markFirstEligible(userId: string, momentIds: readonly string[], at: Date): Promise<void>;
  /** Every switch row (no row = on). */
  switches(): Promise<MomentSwitchRecord[]>;
  /** Sets one switch and appends its change row in one transaction; `changed` false when it already was so (no change row). */
  setSwitch(input: { momentId: string; enabled: boolean; by: string; at: Date }): Promise<{ switch: MomentSwitchRecord; changed: boolean }>;
  /** The newest switch changes, newest first (the audit trail). */
  switchChanges(limit: number): Promise<MomentSwitchChangeRecord[]>;
  /** Rows since `since`, counted per moment and kind (the operator's 30 days). */
  countsSince(since: Date): Promise<Array<{ momentId: string; kind: MomentEventKind; count: number }>>;
  /** Deletes rows with `at` before `before` (the daily prune, 13 months). Returns how many. */
  prune(before: Date): Promise<number>;
  /** MUT-1232: every person's rows of these kinds with `at` after `since`, oldest first (the goals job reads the exposure rows). */
  rowsSince(since: Date, kinds: readonly MomentEventKind[]): Promise<MomentEventRecord[]>;
  /**
   * MUT-1232: the operator's numbers in one GROUP BY: rows and distinct people per moment, kind, answer and tag over the
   * last 30 and 90 days (`tag`: a `goal` row's group, a `suppressed` row's reason, else empty).
   */
  aggregatesSince(since30: Date, since90: Date): Promise<MomentAggregateRecord[]>;
  /** MUT-1230: these people's rows with `at` after `since`, oldest first (the learning job reads one batch of people at a time). */
  rowsOfUsers(userIds: readonly string[], since: Date): Promise<MomentEventRecord[]>;
}

/** MUT-1230 (ADR-445): the learned profile as stored, plus the batch cursor of the nightly job. */
export interface MomentProfileRepository {
  /** The person's stored profile JSON (`users.momentProfile`) and when it was computed; nulls when never computed or an unknown person. */
  of(userId: string): Promise<{ profile: unknown; computedAt: Date | null }>;
  /**
   * The next people to learn about: active accounts signed in since `activeSince` (or already holding a profile) whose profile
   * was never computed or was computed before `staleBefore`, never-computed first, then oldest, at most `limit`.
   */
  dueForLearning(input: { staleBefore: Date; activeSince: Date; limit: number }): Promise<string[]>;
  /** Stores each profile with its `computedAt`. Unknown people are skipped. Returns how many were written. */
  save(entries: ReadonlyArray<{ userId: string; profile: Record<string, unknown>; computedAt: Date }>): Promise<number>;
}

/** MUT-1233 (epic MUT-1222): one issue of the monthly product-news email. */
export type ProductNewsStatus = 'DRAFT' | 'APPROVED' | 'SENT';
export interface ProductNewsIssueRecord {
  id: string;
  /** "YYYY-MM", unique. */
  month: string;
  status: ProductNewsStatus;
  /** Plain text per locale; a locale left empty is not sent (Hebrew falls back to English). */
  subject: Record<UserLocale, string>;
  /** Markdown (the safe subset of `email/product-news.ts`) per locale. */
  body: Record<UserLocale, string>;
  /** Feature-ladder ids (`scan`, `bankTexts`, `portal`) the issue covers: their discovery tips wait `newsHoldDays` after `sentAt`. */
  features: string[];
  approvedBy: string | null;
  approvedAt: Date | null;
  sentAt: Date | null;
  recipients: number | null;
  createdAt: Date;
  updatedAt: Date;
}

/** One person the product-news run looks at: an ACTIVE account, with whether they turned the category off. */
export interface ProductNewsRecipient {
  userId: string;
  email: string;
  locale: UserLocale;
  optedOut: boolean;
}

/** MUT-2053 (ADR-745): an ACTIVE account as the weekly guide's sender sees it: what decides whether it may be mailed. */
export interface GuidePerson {
  userId: string;
  email: string;
  locale: UserLocale;
  createdAt: Date;
  /** They have opened the product at least once. */
  signedIn: boolean;
  /** An account deletion is asked for. */
  closing: boolean;
  /** Holds or held a grant as an accountant, or may open accounts for clients. */
  accountant: boolean;
  /** A yes to marketing_email that may be mailed (`marketingMailAllowed`). */
  marketing: boolean;
  /** They turned the weekly guide off. */
  optedOut: boolean;
}

/** MUT-1233: the monthly product-news issues, and who they go to. */
export interface ProductNewsRepository {
  /** Every issue, newest month first. */
  list(): Promise<ProductNewsIssueRecord[]>;
  get(month: string): Promise<ProductNewsIssueRecord | null>;
  /**
   * Creates the month's DRAFT, or replaces the text of a DRAFT or APPROVED one (an edited APPROVED issue goes back to DRAFT and
   * its approval is cleared: what is sent is what was approved). A SENT issue is never changed: `saved` false.
   */
  saveDraft(input: { month: string; subject: Record<UserLocale, string>; body: Record<UserLocale, string>; features: readonly string[]; at: Date }): Promise<{ issue: ProductNewsIssueRecord; saved: boolean }>;
  /** DRAFT → APPROVED with who and when; `changed` false when it already was (or is SENT). Null for an unknown month. */
  approve(month: string, by: string, at: Date): Promise<{ issue: ProductNewsIssueRecord; changed: boolean } | null>;
  /** APPROVED → SENT, once: stamps `sentAt` and the recipient count; `changed` false when it was not APPROVED. Null for an unknown month. */
  markSent(month: string, at: Date, recipients: number): Promise<{ issue: ProductNewsIssueRecord; changed: boolean } | null>;
  /** SENT issues with `sentAt` after `since`, newest first (the discovery hold reads these). */
  sentSince(since: Date): Promise<ProductNewsIssueRecord[]>;
  /** ACTIVE accounts not closing, keyset by user id (after `after`), at most `limit`: every registered person, never-opened ones too. */
  recipientsPage(input: { after: string | null; limit: number }): Promise<ProductNewsRecipient[]>;
  /** MUT-2053: every ACTIVE account, closing ones and accountants too (the run says why each is passed over), keyset by user id. */
  guidePeople(input: { after: string | null; limit: number }): Promise<GuidePerson[]>;
  /** MUT-2053: one of them; null for anyone not ACTIVE. */
  guidePersonOf(userId: string): Promise<GuidePerson | null>;
}

/** MUT-2052 (epic MUT-2048, ADR-745): one campaign mail that reached one person. */
export interface MailSendRecord {
  id: string;
  userId: string;
  /** `product-news`, `weekly-guide`. */
  mail: string;
  /** `YYYY-MM` or `YYYY-Www`. */
  campaign: string;
  /** A `USED_FEATURES` id; null = no conversion for this mail. */
  feature: string | null;
  locale: string;
  sentAt: Date;
  convertedAt: Date | null;
  /** When its days ended without a conversion. */
  conversionClosedAt: Date | null;
  /** MUT-2053: when the person turned this mail off from the mail itself; only on the last one they got. */
  optedOutAt: Date | null;
}

/** One mail and campaign, counted in people. */
export interface MailCampaignRecord {
  mail: string;
  campaign: string;
  sent: number;
  bounced: number;
  clicked: number;
  converted: number;
  optedOut: number;
  lastSentAt: Date;
}

export interface MailMeasurementRepository {
  /** False when this id is already recorded, or the person no longer exists. */
  recordMailSend(send: Omit<MailSendRecord, 'convertedAt' | 'conversionClosedAt' | 'optedOutAt'>): Promise<boolean>;
  sendOf(id: string): Promise<MailSendRecord | null>;
  /**
   * Once per send and link: `new` when this click was written. A counted click takes the place of a `prefetch` one (a
   * scanner opened the link first, then the person); anything else on the same link is a `repeat`, as is an unknown send.
   */
  recordClick(click: { sendId: string; linkId: string; at: Date; prefetch: boolean }): Promise<'new' | 'repeat'>;
  /** Sends with a feature, neither converted nor closed, by id after `after`, at most `limit`. */
  openConversions(input: { after: string | null; limit: number }): Promise<MailSendRecord[]>;
  /** True when this call converted it (an open one only). */
  markConverted(id: string, at: Date): Promise<boolean>;
  closeConversion(id: string, at: Date): Promise<void>;
  /** MUT-2053: the person turned `mail` off from the mail: dates it on their latest send of it (the first date stays). Nothing with no send. */
  markOptedOut(input: { userId: string; mail: string; at: Date }): Promise<void>;
  /** Every mail and campaign on record, last sent first. Bounces and mail opt-outs count within `windowDays` of each person's own send. */
  measurement(windowDays: number): Promise<MailCampaignRecord[]>;
  /** The features `mail` already taught this person (MUT-2053: nobody gets a guide twice). */
  sentFeatures(userId: string, mail: string): Promise<string[]>;
  /** Deletes sends before `before`, with their clicks; returns how many sends. */
  prune(before: Date): Promise<number>;
}

export interface MomentAggregateRecord {
  momentId: string;
  kind: MomentEventKind;
  answer: string | null;
  tag: string;
  events30: number;
  people30: number;
  events90: number;
  people90: number;
}

/** MUT-1232 (ADR-444): when each of these people did the thing, inside [from, to], from the product's own tables. */
export interface GoalFactsRepository {
  times(fact: GoalFact, userIds: readonly string[], from: Date, to: Date): Promise<Array<{ userId: string; at: Date }>>;
}

/** MUT-581: one currency's revenue, net of tax and of refunds' net share, in minor units. */
export interface CurrencyAmount {
  currency: string;
  amount: number;
}

/** MUT-581: what billing says about one person, for the report (`partners/report.ts` reads it). */
export interface PaymentFacts {
  userId: string;
  /** When they began: the referral's createdAt, or the account's for an organic person. */
  startedAt: Date;
  /** Paid invoices with a net amount above zero, oldest first: the first two dates and how many. */
  firstPaidAt: Date | null;
  secondPaidAt: Date | null;
  payments: number;
  revenue: CurrencyAmount[];
  refunded: boolean;
  /** Their own subscriptions' states now: any active, any trialing (none of them active), and when the last one ended. */
  activeSubscription: boolean;
  trialing: boolean;
  lastEndedAt: Date | null;
}

/** MUT-581: the abuse signals (shown, never changing a status). */
export interface ReferralFlags {
  /** A card fingerprint on the referred person's invoices is on the partner's too. */
  sameCard: boolean;
  /** The referred person is a member or co-owner of a profile the partner owns. */
  memberOverlap: boolean;
  /** The partner has more than 10 referrals in this referral's calendar month (UTC). */
  burst: boolean;
  /** An invoice the partner paid covers a profile the referred person owns. */
  partnerPays: boolean;
}

export interface ReferralFact extends PaymentFacts {
  referralId: string;
  partnerUserId: string | null;
  partnerKey: string;
  source: ReferralSource;
  status: ReferralStatus;
  voidReason: ReferralVoidReason | null;
  flags: ReferralFlags;
}

/** MUT-583: one of a partner's referrals with the referred person's payment facts (`userId` is the referred person). */
export interface PartnerReferralFact extends PaymentFacts {
  referralId: string;
  source: ReferralSource;
  status: ReferralStatus;
}

// ---- MUT-581 (ADR-375): the paid-invoice mirror ----------------------------------

export interface BillingInvoiceRecord {
  id: string;
  provider: string;
  providerInvoiceId: string;
  userId: string | null;
  subscriptionId: string | null;
  amountNet: number;
  tax: number;
  currency: string;
  interval: 'month' | 'year' | null;
  paidAt: Date;
  refundedAmount: number;
  disputedAt: Date | null;
  payerCustomerId: string | null;
  cardFingerprint: string | null;
  providerChargeId: string | null;
  providerPaymentIntentId: string | null;
}

export type PaidInvoiceInput = Omit<BillingInvoiceRecord, 'id' | 'refundedAmount' | 'disputedAt'> & {
  /** What the provider says now (a refund or dispute that came first is caught here). Never lowers a stored value. */
  refundedAmount?: number;
  disputedAt?: Date | null;
};

export interface BillingInvoiceRepository {
  /**
   * Upsert by providerInvoiceId: a replay or an out-of-order event never makes a second row. On a repeat, the payment
   * details (charge, card, payer) fill in where they were missing; refundedAmount only grows; disputedAt keeps the first.
   */
  recordPaid(input: PaidInvoiceInput): Promise<{ created: boolean; invoice: BillingInvoiceRecord }>;
  /** A refund on the invoice paid by this charge or payment intent: the cumulative amount (only grows). False when none matches. */
  attachRefund(input: { chargeId: string | null; paymentIntentId: string | null; refundedAmount: number }): Promise<boolean>;
  /** A dispute on the invoice paid by this charge or payment intent: the first `at` is kept. False when none matches. */
  attachDispute(input: { chargeId: string | null; paymentIntentId: string | null; at: Date }): Promise<boolean>;
  /** The person's paid invoices, oldest first. */
  listByUser(userId: string): Promise<BillingInvoiceRecord[]>;
  getByProviderId(providerInvoiceId: string): Promise<BillingInvoiceRecord | null>;
}

// ---- MUT-434: OAuth 2.1 for MCP clients (ADR-197) ------------------------------

/** MUT-593: CONFIDENTIAL = operator-registered, private_key_jwt (ADR-254); never made by /oauth/register. */
export type OAuthClientKind = 'DCR' | 'CIMD' | 'CONFIDENTIAL';

export interface OAuthClientRecord {
  /** `mcl_…` (DCR) or the metadata document URL (CIMD). */
  id: string;
  kind: OAuthClientKind;
  clientName: string;
  redirectUris: string[];
  createdAt: Date;
  lastUsedAt: Date | null;
  /** CIMD: when the cached document goes stale; null for DCR. */
  metadataExpiresAt: Date | null;
  /** MUT-593 (CONFIDENTIAL only): where the client publishes its public keys. */
  jwksUri: string | null;
  /** MUT-593: the resources a confidential client may ask for; empty for a public client (MCP only). */
  allowedResources: string[];
  disabledAt: Date | null;
  /** MUT-1881: the partner app this confidential client acts for (a public client: MALAFAT, unused). */
  provider: IntegrationProvider;
}

export interface OAuthAuthorizationRequestRecord {
  id: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: string[];
  state: string | null;
  resource: string;
  /** MUT-593: the Malafat tenant a confidential client asks to act in; null for a public client. */
  tenantId: string | null;
  createdAt: Date;
  expiresAt: Date;
  decidedAt: Date | null;
  userId: string | null;
}

/** Why a grant ended; stored in `revokedReason`. */
export type OAuthGrantRevokedReason =
  | 'user'
  | 'feature_revoked'
  // MUT-1158: the person turned their own Claude switch off (Settings).
  | 'switch_off'
  | 'disabled'
  | 'operator'
  | 'password_changed'
  | 'refresh_reuse'
  | 'code_reuse'
  | 'account_changed'
  // MUT-593 (ADR-254 §4.7): the delegated grant's own endings.
  | 'integration_disconnected'
  | 'delegation_disabled'
  | 'client_disabled'
  // MUT-594 (DF3): the person was removed from the firm in Malafat.
  | 'member_removed';

export interface OAuthGrantRecord {
  id: string;
  userId: string;
  clientId: string;
  redirectUri: string;
  scopes: string[];
  resource: string;
  /** MUT-593 (ADR-254 D9): the one Malafat tenant a delegated grant acts in; null for an agent's grant. */
  tenantId: string | null;
  createdAt: Date;
  expiresAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  revokedReason: string | null;
}

/** A live grant with its client's name, for Connected apps. */
export interface OAuthGrantListing extends OAuthGrantRecord {
  clientName: string;
  clientKind: OAuthClientKind;
}

export interface OAuthCodeRecord {
  id: string;
  grantId: string;
  codeChallenge: string;
  redirectUri: string;
  resource: string;
  expiresAt: Date;
  consumedAt: Date | null;
}

export type OAuthTokenKind = 'ACCESS' | 'REFRESH';

export interface OAuthTokenRecord {
  id: string;
  grantId: string;
  kind: OAuthTokenKind;
  createdAt: Date;
  expiresAt: Date;
  rotatedAt: Date | null;
  successorId: string | null;
}

/** A token to store: only its digest, never the token. `id` is chosen by the caller when it derives the token from it (D19). */
export interface OAuthTokenInput {
  id: string;
  digest: string;
  kind: OAuthTokenKind;
  expiresAt: Date;
}

export interface OAuthRepository {
  /** DCR (RFC 7591). UniqueViolation on an id already taken. */
  createClient(input: { id: string; clientName: string; redirectUris: string[]; at: Date }): Promise<OAuthClientRecord>;
  /** CIMD (OV2): creates the row for a fetched document, or refreshes name, redirects and expiry on a re-fetch. */
  upsertCimdClient(input: { id: string; clientName: string; redirectUris: string[]; at: Date; metadataExpiresAt: Date }): Promise<OAuthClientRecord>;
  /** MUT-593 (operator script): a CONFIDENTIAL client. UniqueViolation on an id already taken. */
  createConfidentialClient(input: { id: string; clientName: string; redirectUris: string[]; jwksUri: string; allowedResources: string[]; provider?: IntegrationProvider; at: Date }): Promise<OAuthClientRecord>;
  /** MUT-593: disables a client and ends every live grant of it (`client_disabled`) in one transaction. Null = unknown client. */
  disableClient(input: { clientId: string; at: Date }): Promise<{ client: OAuthClientRecord; grantsRevoked: number } | null>;
  /** MUT-593 (RFC 7523 §3): records an assertion id; false when the client used it before (a replay). */
  claimAssertion(input: { clientId: string; jti: string; expiresAt: Date; at: Date }): Promise<boolean>;
  findClient(id: string): Promise<OAuthClientRecord | null>;
  createAuthorizationRequest(input: Omit<OAuthAuthorizationRequestRecord, 'id' | 'decidedAt' | 'userId'>): Promise<OAuthAuthorizationRequestRecord>;
  findAuthorizationRequest(id: string): Promise<OAuthAuthorizationRequestRecord | null>;
  /**
   * One transaction: claims an undecided, unexpired request for `userId` (conditional on `decidedAt` being null, so two
   * decisions can't both win — D6). On approve it also creates the grant and its code; `audit` is written with it.
   * `decided: false` = already decided, expired or unknown, and nothing was written.
   */
  decide(input: {
    requestId: string;
    userId: string;
    at: Date;
    /** MUT-2237: `scopes` narrows the request's (never widens; the service checks); absent = the request's. */
    approve: { grantExpiresAt: Date; code: { digest: string; expiresAt: Date }; scopes?: string[] } | null;
    audit: AuditEventInput[];
  }): Promise<{ decided: false } | { decided: true; request: OAuthAuthorizationRequestRecord; grant: OAuthGrantRecord | null }>;
  /**
   * The code exchange's single-use claim (D6): sets `consumedAt` only if it was null and the code is unexpired, and in the
   * same transaction stores `tokens` for its grant. `reused` = it had been consumed before (RFC 6749 §4.1.2: the caller
   * revokes the grant). `invalid` = unknown or expired.
   */
  exchangeCode(input: { digest: string; at: Date; tokens: OAuthTokenInput[] }): Promise<{ status: 'exchanged'; code: OAuthCodeRecord; grant: OAuthGrantRecord } | { status: 'reused'; grantId: string } | { status: 'invalid' }>;
  /** The code, without claiming it (to check PKCE and the redirect before the claim). */
  findCode(digest: string): Promise<OAuthCodeRecord | null>;
  /** A grant by id, live or not. */
  findGrant(grantId: string): Promise<OAuthGrantRecord | null>;
  /** A token by digest, with its grant (live or not: the caller decides). */
  findToken(digest: string): Promise<{ token: OAuthTokenRecord; grant: OAuthGrantRecord } | null>;
  findTokenById(id: string): Promise<OAuthTokenRecord | null>;
  /**
   * The refresh's single-use claim (D6/D19): sets `rotatedAt` and `successorId` on the refresh token only if it was
   * not rotated yet, and in the same transaction stores the successor `tokens` and touches the grant. False = it was
   * already rotated, and nothing was written.
   */
  rotateRefresh(input: { tokenId: string; successorId: string; at: Date; tokens: OAuthTokenInput[] }): Promise<boolean>;
  /**
   * Revokes one live grant (conditional on `revokedAt` null), auditing only when it changed. With `userId`, only that
   * person's grant (404 otherwise, at the route).
   */
  revokeGrant(input: { grantId: string; userId?: string; reason: OAuthGrantRevokedReason; at: Date; audit: AuditEventInput[] }): Promise<boolean>;
  /** Every live grant the person holds, in one statement; `audit` is written only when there was one. */
  revokeAllForUser(input: { userId: string; reason: OAuthGrantRevokedReason; at: Date; audit: AuditEventInput[] }): Promise<number>;
  /** MUT-593: the person's live grants of one client in one tenant (Connected apps' revoke); `audit` only when there was one. */
  revokeForUserTenant(input: { userId: string; clientId: string; tenantId: string; reason: OAuthGrantRevokedReason; at: Date; audit: AuditEventInput[] }): Promise<number>;
  /** Live (unrevoked, unexpired) grants, newest first, with the client's name. */
  listLiveGrants(userId: string, at: Date): Promise<OAuthGrantListing[]>;
  /** Throttled by the caller; never moves `expiresAt`. */
  touchGrant(grantId: string, at: Date): Promise<void>;
  /**
   * Nightly housekeeping: expired requests and codes, tokens of grants revoked or expired before `before`, and clients
   * created before `clientsBefore` that never had a grant (OV5) and has no request newer than that. MUT-593: never a
   * CONFIDENTIAL client (the operator registered it), and assertion ids once expired.
   */
  cleanup(input: { at: Date; before: Date; clientsBefore: Date }): Promise<{ requests: number; codes: number; tokens: number; clients: number; assertions: number }>;
}

// ---- Milestone 7: fee proposals (negotiations before an agreement) ----------

export type FeeProposalStatus = 'PROPOSED' | 'APPROVED' | 'WITHDRAWN';

/**
 * One proposed fee on a project, taken by hand through the client's approval
 * or an explicitly agreed figure, and converted into a fixed-fee agreement by
 * the wizard (M7 brief §3). Amounts are minor units in the project currency.
 */
export interface FeeProposalRecord {
  id: string;
  organizationId: string;
  projectId: string;
  customerId: string;
  currency: string;
  status: FeeProposalStatus;
  pricingBasis: PricingBasis;
  proposedAmountMinor: bigint;
  proposedOn: IsoDate;
  note: string | null;
  /** The approval date; the agreement is dated the same (M8, D18). */
  clientApprovedOn: IsoDate | null;
  clientApprovalNote: string | null;
  /** Null while PROPOSED or WITHDRAWN; the final amount once APPROVED (the proposed one, or the figure typed at approval). */
  agreedAmountMinor: bigint | null;
  withdrawnAt: Date | null;
  withdrawnReason: string | null;
  /** The agreement the approval created (APPROVED). */
  agreementId: string | null;
  /** MUT-107: both set on a contingency proposal, both null on a FIXED one. */
  commissionRateBasisPoints: number | null;
  upfrontTreatment: UpfrontTreatment | null;
  /** MUT-479 (D2): the agreement an approval would make; RECURRING for a retainer proposal. Legacy rows: FIXED, or CONTINGENCY with terms. */
  agreementType: AgreementType;
  /** MUT-479 (D2, R3): the draft agreement as proposed (`{ schemaVersion: 1, kind, … }`, wire strings only); null for a proposal made without one. Pre-fill only: never re-composed after create. */
  draft: JsonObject | null;
  requestId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateFeeProposalInput {
  organizationId: string;
  projectId: string;
  customerId: string;
  currency: string;
  pricingBasis: PricingBasis;
  proposedAmountMinor: bigint;
  proposedOn: IsoDate;
  note: string | null;
  /** MUT-107: present together = a contingency proposal (the upfront is proposedAmountMinor); absent = FIXED. */
  commissionRateBasisPoints?: number;
  upfrontTreatment?: UpfrontTreatment;
  /** MUT-479: always written explicitly (R10). */
  agreementType: AgreementType;
  draft: JsonObject | null;
  requestId: string | null;
}

export interface FeeProposalFilter {
  projectId?: string;
  customerId?: string;
  status?: FeeProposalStatus;
  /** PROPOSED. */
  open?: boolean;
}

/** What a transition writes; `status` is the target state. */
export interface FeeProposalTransitionPatch {
  status: FeeProposalStatus;
  clientApprovedOn?: IsoDate | null;
  clientApprovalNote?: string | null;
  agreedAmountMinor?: bigint | null;
  withdrawnAt?: Date | null;
  withdrawnReason?: string | null;
  agreementId?: string | null;
}

export type TransitionResult<T> = { kind: 'updated'; record: T } | { kind: 'wrong_status'; record: T } | { kind: 'not_found' };

export interface FeeProposalRepository {
  /** Refuses a second open proposal on the project with UniqueViolation('fee_proposals.open_per_project'). */
  create(input: CreateFeeProposalInput, at: Date): Promise<FeeProposalRecord>;
  getById(organizationId: string, id: string): Promise<FeeProposalRecord | null>;
  list(organizationId: string, filter: FeeProposalFilter, page: PageRequest): Promise<Page<FeeProposalRecord>>;
  findOpenByProject(organizationId: string, projectId: string): Promise<FeeProposalRecord | null>;
  /** Conditional on the current status being one of `from`; bumps the version. */
  transition(organizationId: string, id: string, from: readonly FeeProposalStatus[], patch: FeeProposalTransitionPatch, at: Date): Promise<TransitionResult<FeeProposalRecord>>;
}

// ---- MUT-42: expenses on hosted profiles ------------------------------------

/**
 * One expense, in its original amount and currency (never converted). Mirrors
 * the offline `Expense`: `customerId` is the offline `clientId`, `occurredOn`
 * the offline `occurredAt` used as a date. Personal versus firm-associated is
 * the profile it belongs to, optionally narrowed by customer/project — there is
 * no classification field.
 */
export interface ExpenseRecord {
  id: string;
  organizationId: string;
  occurredOn: IsoDate;
  amountMinor: bigint;
  currency: string;
  title: string | null;
  vendor: string | null;
  /** MUT-254: the vendor `vendor` resolved to on this profile; null when no vendor was typed (or not yet linked). */
  vendorId: string | null;
  categoryId: string | null;
  customerId: string | null;
  projectId: string | null;
  notes: string | null;
  /** MUT-333 (D7): null once the person who entered it has deleted their account. */
  createdByUserId: string | null;
  /** MUT-436 (ADR-201): where it was captured; 'mcp' = the person's own Claude. Optional: local-mode records never carry it. */
  captureSource?: string | null;
  /** MUT-302 (ADR-231): the VAT inside `amountMinor` (the gross); all four null = no VAT recorded. */
  vatTreatment: VatTreatment | null;
  vatRateBasisPoints: number | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  /** MUT-557 (ADR-246): the supplier invoice's Israeli allocation number, nine digits; null = none recorded. */
  allocationNumber: string | null;
  /**
   * MUT-574 phase 2 (ADR-629): the last Tax Authority check of `allocationNumber` (`recordAllocationCheck`): status
   * checked | mismatch | couldnt_check, the reason (couldnt_check only), the fields that differ (mismatch only) and when.
   * Absent or null = never checked, or cleared by an edit of the number or a compared field (`clearsAllocationCheck`).
   * Optional like the approval fields: a device's records never carry it.
   */
  allocationCheckStatus?: string | null;
  allocationCheckReason?: string | null;
  allocationCheckFields?: string[];
  allocationCheckedAt?: Date | null;
  /** MUT-1059: the time printed on the receipt it was approved from, `HH:MM` (24h); null/absent = none. Optional: an older row or a device's record has none. */
  occurredTime?: string | null;
  /**
   * MUT-308 (ADR-360, D7): set on an expense a bill payment posted, which is read-only; both or neither. Optional: the
   * memory store sets them only on posted rows, so a device's records (never a firm, B308-16) keep their shape.
   */
  billPaymentId?: string | null;
  billId?: string | null;
  /**
   * MUT-1135 (epic MUT-790): the statement Confirm that made it (captureSource 'statement'), and the one that matched it
   * to a statement row (LINK). Optional like the bill fields: a device's records never carry them.
   */
  statementConfirmId?: string | null;
  statementLinkConfirmId?: string | null;
  /** MUT-1135: "No receipt" (it leaves Needs receipt). Optional: absent reads false. */
  receiptWaived?: boolean;
  /**
   * MUT-1468 (epic MUT-1402): how it was paid; null or absent = not answered (a device's older records never carry it).
   * A bill payment's posted expense carries the payment's method (bill payments are never edited, so it never drifts).
   */
  paidWith?: PaymentMethod | null;
  /** MUT-1472 (ADR-482): the card or bank account that paid (its kind fits paidWith); absent or null = none named. */
  paymentAccountId?: string | null;
  /**
   * MUT-307 (firm-books §5): only APPROVED rows count in money totals (`ExpenseFilter.approval`). Optional like the bill
   * fields: absent reads APPROVED (a device's records never carry it). `rejectionReason` is set exactly when REJECTED.
   */
  approval?: ExpenseApproval;
  decidedByUserId?: string | null;
  decidedAt?: Date | null;
  rejectionReason?: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface CreateExpenseInput {
  organizationId: string;
  occurredOn: IsoDate;
  amountMinor: bigint;
  currency: string;
  title: string | null;
  vendor: string | null;
  /** MUT-254: resolved by the caller (`vendors.resolve`) before the write; absent = no vendor. */
  vendorId?: string | null;
  categoryId: string | null;
  customerId: string | null;
  projectId: string | null;
  notes: string | null;
  createdByUserId: string;
  /** MUT-436: the capture source to keep on the row (absent = none). */
  captureSource?: string | null;
  /** MUT-302: required, so every caller (routes, receipt approval, inbox filing, MCP) states its VAT, null for none (OV7). */
  vatTreatment: VatTreatment | null;
  vatRateBasisPoints: number | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  /** MUT-557: required like the VAT, so every caller states it (null for none); normalized by `normalizeAllocationNumber`. */
  allocationNumber: string | null;
  /** MUT-1059: `HH:MM` (24h), null/absent = none recorded. */
  occurredTime?: string | null;
  /** MUT-1135: set only by a statement Confirm (`bankStatementReads.confirm`). */
  statementConfirmId?: string | null;
  /** MUT-307: approval.ts `initialApprovalFor` on every creation path; absent = APPROVED (bill postings, statements). */
  approval?: ExpenseApproval;
  /** MUT-1468: how it was paid (absent or null = not answered); a bill posting sets its payment's method. */
  paidWith?: PaymentMethod | null;
  /** MUT-1472: the card or bank account that paid; a bill posting and a statement Confirm set theirs. */
  paymentAccountId?: string | null;
}

/** MUT-574 phase 2 (ADR-629): what an expense keeps of its last allocation check; never the number or an amount. */
export interface StoredAllocationCheck {
  status: 'checked' | 'mismatch' | 'couldnt_check';
  reason: 'unknown' | 'unavailable' | 'reconnect' | 'needs_supplier' | null;
  fields: Array<'issuer' | 'amount' | 'vat' | 'date'>;
  at: Date;
}

/**
 * MUT-307 (firm-books §5): an expense's approval. APPROVED is every row of a profile that doesn't require approval.
 * MUT-2236 (ADR-708): TO_REVIEW is an expense an agent added (MCP); it waits To review for its person and counts nowhere.
 * An ExpenseFilter without `approval` leaves TO_REVIEW rows out (every list, total and export); only To review asks for them.
 */
export type ExpenseApproval = 'APPROVED' | 'PENDING' | 'REJECTED' | 'TO_REVIEW';

/** MUT-307: the approval columns a decision or a resubmit writes (approval.ts), through `expenses.update`. */
export interface ExpenseApprovalPatch {
  approval?: ExpenseApproval;
  decidedByUserId?: string | null;
  decidedAt?: Date | null;
  rejectionReason?: string | null;
}

/** Absent key = unchanged; null = cleared. MUT-272: `currency` only ever arrives with `amountMinor` (`expensePatch`'s pair rule, ADR-096). */
export type UpdateExpensePatch = Partial<Pick<CreateExpenseInput, 'occurredOn' | 'amountMinor' | 'currency' | 'title' | 'vendor' | 'vendorId' | 'categoryId' | 'customerId' | 'projectId' | 'notes' | 'vatTreatment' | 'vatRateBasisPoints' | 'netMinor' | 'vatMinor' | 'allocationNumber' | 'occurredTime' | 'paidWith' | 'paymentAccountId'>> & ExpenseApprovalPatch;

// ---- MUT-254: vendors --------------------------------------------------------

export interface VendorRecord {
  id: string;
  organizationId: string;
  canonicalName: string;
  registrationNo: string | null;
  phone: string | null;
  email: string | null;
  /** MUT-2890: ISO 3166-1 alpha-2, said by a person; null = not said. */
  country: string | null;
  lastCategoryId: string | null;
  /** MUT-303: the currency of the last new expense saved with this vendor (or the last one whose currency changed). */
  lastCurrency: string | null;
  /** MUT-303: the VAT of the last expense with this vendor that carried VAT; both set or both null. */
  lastVatTreatment: VatTreatment | null;
  lastVatRateBasisPoints: number | null;
  lastUsedAt: Date;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** MUT-303: a VAT a vendor learns or forgets. */
export interface VendorVat {
  treatment: VatTreatment;
  rateBasisPoints: number;
}

/**
 * MUT-303 (plan §3.2): what an expense write teaches its vendor besides the category. `currency` absent keeps the
 * default; `vat.set` replaces it; `vat.clearIf` forgets it only while the stored default is still that VAT, so
 * removing VAT from an old expense never wipes a newer default.
 */
export interface VendorLearning {
  currency?: string;
  vat?: { set: VendorVat } | { clearIf: VendorVat };
}

/** One of a vendor's names (its canonical name or an alias), unique per profile by `nameKey`. */
export interface VendorNameRecord {
  id: string;
  organizationId: string;
  vendorId: string;
  name: string;
  nameKey: string;
  createdAt: Date;
}

/** A typeahead hit: the vendor and the name of it that matched best (the canonical name or an alias). */
export interface VendorSuggestion {
  vendor: VendorRecord;
  matchedName: string;
  score: number;
  /** The query's key is exactly one of this vendor's names: saving the typed text links this vendor (V1). */
  exact: boolean;
}

/** What a writer typed: the vendor's name, and whatever details came with it (a receipt reader's, MUT-257). */
export interface ResolveVendorInput {
  organizationId: string;
  name: string;
  registrationNo?: string | null;
  phone?: string | null;
  email?: string | null;
  /** MUT-2890: only from a person adding a supplier; never read off a receipt or guessed. Fills a missing one. */
  country?: string | null;
}

/**
 * MUT-254 (ADR-183): vendors per profile, saved automatically from any typed vendor. Session-only (store guard
 * `expenses`); Malafat's API key never reaches them.
 */
/** MUT-2009 (ADR-671): the rows of `contact_imports`. The file itself is in the attachments bucket under `storageKey`. */
export interface ContactImportRepository {
  create(record: Omit<ContactImportRecord, 'status' | 'mapping' | 'result' | 'committedAt' | 'updatedAt'>, at: Date): Promise<ContactImportRecord>;
  get(organizationId: string, id: string): Promise<ContactImportRecord | null>;
  /** After a preview: UPLOADED becomes PREVIEWED; any other status is left alone. */
  markPreviewed(organizationId: string, id: string, at: Date): Promise<void>;
  /**
   * Takes the commit: UPLOADED or PREVIEWED (or a COMMITTING one nobody finished within `staleAfterMs`) becomes COMMITTING
   * with the mapping, and the row comes back; null when it is COMMITTED already, being committed, or not there. One commit at a time.
   */
  claimCommit(organizationId: string, id: string, mapping: ImportMapping, at: Date, staleAfterMs: number): Promise<ContactImportRecord | null>;
  /** The commit's answer: COMMITTED, the result kept, the row expires `ttlMs` later. */
  finishCommit(organizationId: string, id: string, result: ImportResult, at: Date, ttlMs: number): Promise<ContactImportRecord | null>;
  /** The expired rows (file key kept so the caller removes the object first), oldest first, at most `limit`. System jobs only. */
  expired(at: Date, limit: number): Promise<ContactImportRecord[]>;
  remove(organizationId: string, id: string): Promise<void>;
}

export interface VendorRepository {
  /** MUT-2551: every vendor of the profile with the keys of its names (the Suppliers list searches and totals them). */
  listWithNames(organizationId: string): Promise<Array<VendorRecord & { nameKeys: string[] }>>;
  /**
   * Find the vendor a typed name means, or create it — exactly (decision V1), in one transaction retried whole once
   * on a unique violation (a concurrent create of the same name): registration number first, then the normalised
   * name or an alias. A registration hit adds the typed name as an alias when no vendor has it yet; a name hit fills a
   * missing registration number, phone or email, never overwriting one. null when the name normalises to nothing.
   * Changes no default: `touch` does that, after the expense write succeeded.
   */
  resolve(input: ResolveVendorInput, at: Date): Promise<VendorRecord | null>;
  /**
   * After a successful expense write: `lastUsedAt = at`, and `lastCategoryId` when a category is given and it isn't the
   * profile's automatic Other. Locks the category (KEY SHARE) before the vendor row — the order a profile type change
   * takes (categories, then vendors) — so the two can't deadlock. Never bumps `version`. MUT-303: the same write
   * applies `learning` (currency, VAT) in the same row update.
   */
  touch(organizationId: string, vendorId: string, change: { categoryId: string | null } & VendorLearning, at: Date): Promise<void>;
  getById(organizationId: string, id: string): Promise<VendorRecord | null>;
  /** MUT-2890: the person's answer on the supplier's page; null takes it back. Never bumps `version`. null when no such supplier. */
  setCountry(organizationId: string, id: string, country: string | null, at: Date): Promise<VendorRecord | null>;
  /**
   * The typeahead: names whose key starts with or contains the query's key (SQL prefilter), plus every name of the
   * profile (up to `nameScanCap`, default VENDOR_NAME_SCAN_CAP, most recently used vendors first), scored in JS
   * (vendors/keys.ts scoreVendorName); best name per vendor, highest first. MUT-869: a near-miss of any vendor counts,
   * not only the recent 50. An empty query is the most recently used. Never another profile's vendors.
   */
  search(organizationId: string, query: string, limit: number, options?: { nameScanCap?: number }): Promise<VendorSuggestion[]>;
  /**
   * MUT-1029 (ADR-525 §2): the profile's live (not deleted) vendor-linked expenses dated on or after `since`, newest
   * created first, at most `cap` rows: what the vendor ranking reads. `vendorIds` narrows it to those vendors (the
   * suggested category and usual amount of a plain list). Narrow rows, never a vendor name.
   */
  history(organizationId: string, query: { since: IsoDate; cap: number; vendorIds?: readonly string[] }): Promise<RankRow[]>;
  /** MUT-1029: the profile's vendors with these ids; ids of another profile or unknown are skipped. Order not defined. */
  listByIds(organizationId: string, ids: readonly string[]): Promise<VendorRecord[]>;
  /** MUT-441: the profile's vendor with this registration number (compared by `registrationKey`), or null. One indexed lookup. */
  findByRegistration(organizationId: string, registrationNo: string): Promise<VendorRecord | null>;
  /** MUT-303 (review): the profile's vendor one of whose names is exactly this name (by `nameKey`), or null. One indexed lookup. */
  findByName(organizationId: string, name: string): Promise<VendorRecord | null>;
  /**
   * MUT-589 TD-308: delete the vendor (and its names) only while no expense row, live or deleted, points at it, in one
   * statement, so an expense linked meanwhile keeps it. True when it was deleted. For a vendor a failed write just made.
   */
  removeIfUnused(organizationId: string, id: string): Promise<boolean>;
  /** MUT-2547: this name means this vendor from now on: an alias, unless a vendor of the profile already has the name (or it normalises to nothing). True when it was added. */
  learnName(organizationId: string, vendorId: string, name: string, at: Date): Promise<boolean>;
}


export interface ExpenseFilter {
  /** Inclusive. */
  from?: IsoDate;
  /** Inclusive. */
  to?: IsoDate;
  currency?: string;
  categoryId?: string;
  customerId?: string;
  projectId?: string;
  /** Only expenses linked to no customer (the firm's own or personal spending). */
  unlinked?: boolean;
  /** MUT-267: a group's members, or its left-out expenses dated inside its window. */
  group?: ExpenseGroupFilter;
  /** MUT-437: exactly this amount (minor units): the look-alike pre-filter, with `currency` and a date window. */
  amountMinor?: bigint;
  /**
   * Only expenses with at least one READY, live receipt (`hasReadyReceipt`). An accountant's reads always set it
   * (store-guard.ts `accountantExpenseView`): an expense with no receipt is not a book entry they can use.
   */
  withReceipt?: boolean;
  /**
   * MUT-2069 (layout C, `receipt=with`): `withReceipt`, or a READY live receipt on the bill this expense paid (a bill
   * payment's posted expense), so a paid bill lists once, as Paid, with its supplier document.
   */
  withDocument?: boolean;
  /** MUT-305 (O7): only expenses this person created. A firm SUBMITTER's reads always set it (firm-roles.ts `ownRowsView`). */
  createdByUserId?: string;
  /**
   * MUT-307 (firm-books §5.2): only rows in this approval state (a missing state reads APPROVED). Every money total
   * passes APPROVED (approval.ts `COUNTED`); lists and row counts don't filter unless asked (the To approve queue).
   */
  approval?: ExpenseApproval;
  /** MUT-2236: with no `approval`, also an agent's expenses waiting To review (the look-alike check: one purchase is one expense). */
  includeToReview?: true;
  /** MUT-1988: free-text search (`listSearchOf`): the title, notes, the vendor as typed, the linked supplier's name or alias, or an amount equal to the expense. */
  search?: ListSearch;
  /** MUT-1988: paid with any of these. */
  paidWith?: readonly PaymentMethod[];
  /** MUT-1988: this supplier's expenses (`vendorId`). */
  vendorId?: string;
  /** MUT-2252: paid from this card or bank account (the account's own page). */
  paymentAccountId?: string;
  /** MUT-1988: the amount range in `currency`'s minor units (the route insists on a currency). */
  amountRange?: AmountRange;
}

/** MUT-305 (O7): a write or one-row read limited to the rows this person created; absent = any row of the profile. */
export interface OwnRows {
  createdByUserId?: string;
}

/** MUT-305 (O7): a receipt read limited to the receipts this person uploaded; absent = any receipt of the profile. */
export interface UploadedRows {
  uploadedByUserId?: string;
  /** MUT-2547: false leaves out the files a person said they don't know (an accountant's view of the profile). */
  unknown?: boolean;
}

/** What `withReceipt` reads as a receipted expense: one READY receipt on it, not deleted. */
export const READY_RECEIPT = { status: 'READY', deletedAt: null } as const;

/**
 * MUT-267: membership as a ledger filter. The caller resolves the group and its
 * window (groups.ts `windowEnd`); the store applies D4 — in the window and not
 * left out, or kept — or, for `excluded`, left out and in the window (22A).
 */
export interface ExpenseGroupFilter {
  groupId: string;
  startOn: IsoDate;
  /** Inclusive: endOn, or startOn + 365 days for a group still going (R6). */
  windowEnd: IsoDate;
  membership: 'member' | 'excluded';
}

/** MUT-267 (re-review D1): per-currency sum and count of the expenses a filter matches. */
export interface ExpenseCurrencyTotal {
  currency: string;
  totalMinor: bigint;
  count: number;
}

/** Expenses page newest first: (occurredOn, id) descending. */
/** MUT-1990: one row of the Suppliers list. */
export interface SupplierSummary {
  vendorId: string;
  name: string;
  expenseCount: number;
  lastOccurredOn: IsoDate;
}

export interface SupplierCursor {
  lastOccurredOn: IsoDate;
  vendorId: string;
}

export interface SupplierPageRequest {
  limit: number;
  cursor: SupplierCursor | null;
  /** `vendorNameKey` of the search term; null = every supplier. */
  nameKey: string | null;
}

export interface SupplierPage {
  items: SupplierSummary[];
  nextCursor: SupplierCursor | null;
}

export interface ExpenseCursor {
  occurredOn: IsoDate;
  id: string;
  /** Include the cursor's own row: the page starts AT it (MUT-91 `anchor`). Absent = strictly after, as every issued cursor is. */
  inclusive?: boolean;
}

export interface ExpensePage {
  items: ExpenseRecord[];
  nextCursor: ExpenseCursor | null;
}

/** MUT-589 (ADR-255): `expenses.moveToProfile`'s input. */
export interface MoveExpenseParams {
  organizationId: string;
  expenseId: string;
  targetOrganizationId: string;
  expectedVersion: number;
  patch: UpdateExpensePatch;
  /** The new storage key of each READY receipt on the expense, by receipt id (copied before the transaction). */
  receiptKeys: Readonly<Record<string, string>>;
  /** The category a receipt's approval names on the target (the expense's mapped one). */
  approvedCategoryId: string | null;
  /**
   * TD-309: an upload on the expense still PENDING_UPLOAD and created before this is abandoned: the move soft-deletes it
   * instead of refusing. A newer one may still finish, and still answers `receipt_not_ready`.
   */
  abandonedBefore: Date;
  audit: AuditEventInput[];
  at: Date;
}

export type MoveExpenseResult =
  | { kind: 'moved'; expense: ExpenseRecord; receipts: ExpenseReceiptRecord[]; previousStorageKeys: string[]; abandonedStorageKeys: string[] }
  | { kind: 'not_found' }
  | { kind: 'stale'; currentVersion: number }
  | { kind: 'receipts_changed'; currentVersion: number }
  | { kind: 'receipt_not_ready' };

/** MUT-1390: one profile a person filed a vendor in, the vendor named by its comparison key. */
export interface VendorFiling {
  profileId: string;
  vendorKey: string;
}

/** MUT-2768: one expense this person added, as the profile rules read it. */
export interface VendorChargeRecord {
  profileId: string;
  /** The expense's vendor text. */
  vendor: string | null;
  /** The linked vendor's name. */
  canonicalName: string | null;
  occurredOn: IsoDate;
  amountMinor: bigint;
  currency: string;
  categoryId: string | null;
  /** The last four digits of the card that paid it. */
  cardTail: string | null;
}

/** MUT-2768: what one person calls the vendor a bank's text names. */
export interface VendorAliasRecord {
  aliasKey: string;
  vendorKey: string;
  vendorName: string;
}

export interface VendorAliasRepository {
  /** This person's alone. */
  listOf(userId: string): Promise<VendorAliasRecord[]>;
  /** Replaces what the same key held, and moves the keys that pointed at it to the new vendor. */
  learn(userId: string, alias: VendorAliasRecord, at: Date): Promise<void>;
}

export type WaiveReceiptsResult = { kind: 'done'; ids: string[] } | { kind: 'not_found'; id: string } | { kind: 'not_listed'; id: string };

export interface ExpenseRepository {
  /**
   * MUT-2409: `cheque` is the checked cheque it was paid with, written in the same transaction (ISSUED, with the row's
   * amount, currency and creator): both rows or neither. It goes only with `paidWith` CHEQUE (422 CHEQUE_METHOD_MISMATCH otherwise).
   */
  create(input: CreateExpenseInput, at: Date, options?: { cheque?: NewCheque | undefined }): Promise<ExpenseRecord>;
  /** Live expenses only; a deleted one reads null, and so does one without a READY receipt under `withReceipt`, or (MUT-305) another person's under `createdByUserId`. */
  getById(organizationId: string, id: string, options?: { withReceipt?: boolean } & OwnRows): Promise<ExpenseRecord | null>;
  list(organizationId: string, filter: ExpenseFilter, page: { limit: number; cursor: ExpenseCursor | null }): Promise<ExpensePage>;
  /** MUT-305: under `own`, another person's expense is `not_found` and nothing changes. */
  /** MUT-881: `auditFor`'s rows are written in the update's transaction, only when it updated. */
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateExpensePatch, at: Date, own?: OwnRows, options?: { auditFor?: (record: ExpenseRecord) => AuditEventInput[] }): Promise<UpdateResult<ExpenseRecord>>;
  /**
   * Null for an id the organization never had; `changed: false` when it was already deleted.
   * In the same transaction, the expense's receipts (MUT-255): with `'unlink'` (where the receipts library is on:
   * hosted with RECEIPTS_LIBRARY, MUT-389) READY ones go back to the library as To review, keeping `approved` for
   * the edit-rate figure, and unfinished uploads are soft-deleted; with `'remove'` (where it is off: hosted by
   * default, and signed-out local mode) every one is soft-deleted, as before MUT-255. `removedReceipts` are the soft-deleted ones, whose objects the caller
   * removes; empty when `changed` is false.
   */
  softDelete(organizationId: string, id: string, at: Date, receipts: 'unlink' | 'remove', own?: OwnRows): Promise<{ record: ExpenseRecord; changed: boolean; removedReceipts: ExpenseReceiptRecord[] } | null>;
  /** MUT-267: live expenses matching `filter`, summed per currency (sorted by code). One aggregate query, no rows returned. */
  totalsByCurrency(organizationId: string, filter: ExpenseFilter): Promise<ExpenseCurrencyTotal[]>;
  /** MUT-964: live expenses matching `filter` per category id (categories with none are absent; uncategorized expenses are not counted). */
  countsByCategory(organizationId: string, filter: ExpenseFilter): Promise<Record<string, number>>;
  /** MUT-2551: live APPROVED vendor-linked expenses of the filter, summed per vendor and currency. */
  spentByVendor(organizationId: string, filter: ExpenseFilter): Promise<Array<{ vendorId: string; currency: string; totalMinor: bigint; count: number }>>;
  /**
   * MUT-1990: the profile's suppliers (vendors with at least one live expense), each with its expense count and last
   * expense date, newest last date first (ties by vendor id), keyset-paged. `filter` carries only the role narrowing
   * (`withReceipt` for an accountant, `createdByUserId` for a submitter), so the counts are of the rows the caller sees.
   * `nameKey` keeps the suppliers with a name or alias whose `vendorNameKey` contains it.
   */
  supplierSummaries(organizationId: string, filter: ExpenseFilter, page: SupplierPageRequest): Promise<SupplierPage>;
  /**
   * MUT-1390 (profile suggestion): the distinct (profile, vendor name key) pairs among the expenses `userId` created in
   * `profileIds` on or after `since` whose vendor has one of `vendorKeys` among its names (vendors/keys.ts vendorNameKey).
   * Only that person's own filings: another co-owner's expenses never count. No rows, no amounts.
   */
  vendorFilingsBy(params: { userId: string; profileIds: readonly string[]; vendorKeys: readonly string[]; since: IsoDate }): Promise<VendorFiling[]>;
  /** MUT-2768: the expenses this person added in `profileIds` since `since`, newest first, at most `limit`. */
  vendorChargesBy(params: { userId: string; profileIds: readonly string[]; since: IsoDate; limit: number }): Promise<VendorChargeRecord[]>;
  /**
   * MUT-589 (ADR-255): re-home a live expense and every receipt on it to `targetOrganizationId`, in one transaction.
   * Locks the expense, then its receipts (the order a delete and a completion take). Refuses, writing nothing, when the
   * expense is gone (`not_found`), its version is not `expectedVersion` (`stale`), a receipt on it is unfinished
   * (`receipt_not_ready`; an abandoned one, see `abandonedBefore`, is soft-deleted instead, its key in
   * `abandonedStorageKeys`), or its READY receipts are not exactly `receiptKeys`' ids (`receipts_changed`, review R1).
   * Otherwise: the expense takes the target, `patch` and version + 1; each receipt the target and its new key, its
   * approval naming `approvedCategoryId` (the rest kept as history) and version + 1; its group marks are deleted; and
   * `audit` is appended.
   */
  moveToProfile(params: MoveExpenseParams): Promise<MoveExpenseResult>;
  /**
   * MUT-1135 (epic MUT-790), widened by MUT-1448 (ADR-480) and MUT-1651 (ADR-497, D3): Needs receipt. On a business
   * profile only (never a personal one, D5): live, not rejected expenses with no live READY proof-of-payment receipt
   * and not marked "No receipt": every one, whoever made it (a statement Confirm, a bill payment, or by hand, whenever
   * it was entered: there is no start date). A bill's own document sits on the bill, so it never counts.
   * By month (the statement's month, else the month of the expense's date; newest first), then date (newest first),
   * then id. A receipt attached or matched later takes the row off by this query alone. This is the one rule body:
   * the counts, the month waive, the Books check's R4 and the desk's count all read it.
   */
  needsReceipt(organizationId: string, page: { limit: number; cursor: NeedsReceiptCursor | null }, filter?: NeedsReceiptFilter): Promise<{ items: NeedsReceiptItem[]; nextCursor: NeedsReceiptCursor | null }>;
  /** MUT-1402: the same rows `needsReceipt` lists, counted per currency over all of them, not one page: most first, ties by currency code. */
  needsReceiptCounts(organizationId: string): Promise<Array<{ currency: string; count: number }>>;
  /** MUT-1651 (D10, D2): the ids of every row `needsReceipt` lists whose own date is in the filter's range, unpaged: Books check R4 reads this. */
  needsReceiptIds(organizationId: string, filter?: NeedsReceiptFilter): Promise<string[]>;
  /** MUT-1651 (D10): per profile, how many rows `needsReceipt` lists. A profile with none is absent. One query whatever the number of profiles. */
  needsReceiptTotals(organizationIds: readonly string[]): Promise<Map<string, number>>;
  /** MUT-2519: the rows `needsReceipt` lists whose own date is in the range, counted per month (YYYY-MM) of that date; a month with none is absent. */
  needsReceiptByMonth(organizationId: string, range: { from: string; to: string }): Promise<Map<string, number>>;
  /**
   * MUT-1651 (D6): marks every row `needsReceipt` lists under `month` (YYYY-MM: the statement's month, else the month of
   * the expense's date) "No receipt", in one transaction, each version + 1. Returns their ids (empty when none, and on a
   * personal profile). No month-close check: like the single mark it changes no money.
   */
  waiveNeedsReceiptMonth(organizationId: string, month: string, at: Date): Promise<string[]>;
  /**
   * MUT-2767: marks these expenses "No receipt" (at most 500), all or nothing, in one transaction, each version + 1.
   * `done` names the ones it marked (one already marked is left alone). An id that is not a live expense of the profile
   * is `not_found`, one Needs receipt does not list is `not_listed`; both name the first such id and change nothing.
   */
  waiveReceipts(organizationId: string, ids: readonly string[], at: Date): Promise<WaiveReceiptsResult>;
  /** MUT-1651 (D6): clears "No receipt" on the live expenses of `ids` that carry it (at most 500), each version + 1. Returns the ids it changed. */
  unwaiveReceipts(organizationId: string, ids: readonly string[], at: Date): Promise<string[]>;
  /**
   * MUT-1651 (D7, D8): the Without receipt bucket of each profile: business, live, not rejected, marked "No receipt", and
   * no live READY proof-of-payment receipt. Per currency (ADR-004: never summed across currencies) the total, the count,
   * and the categories (largest first, uncategorised last; ties by category id). A profile with none is absent. Currencies
   * most rows first, ties by code. One query whatever the number of profiles; `from`/`to` bound the expense's own date.
   */
  withoutReceiptSummaries(organizationIds: readonly string[], filter?: WithoutReceiptFilter): Promise<Map<string, WithoutReceiptCurrency[]>>;
  /** MUT-1651: the rows of that bucket, newest date first then id (the Without receipt drawer). */
  withoutReceiptItems(organizationId: string, page: { limit: number; cursor: ExpenseCursor | null }, filter?: WithoutReceiptFilter): Promise<{ items: ExpenseRecord[]; nextCursor: ExpenseCursor | null }>;
  /**
   * MUT-1468: sets how it was paid (null clears it) on a live expense at `expectedVersion`, outside the month close: it
   * changes no money (inbox decision mut-1420-1208135934-2; from-expense.ts `PAID_ANSWER_IN_CLOSED_MONTH`). The version
   * moves on every write. Under `own`, another person's expense is `not_found`.
   */
  setPaidWith(organizationId: string, id: string, expectedVersion: number, paidWith: PaymentMethod | null, at: Date, own?: OwnRows, paymentAccountId?: string | null): Promise<UpdateResult<ExpenseRecord>>;
  /**
   * MUT-1472 ("As last time"): the newest live expense of this vendor with a payment answer, by date then creation
   * (bill payments post one). Under `own`, only that person's. Null when none.
   */
  lastPaymentForVendor(organizationId: string, vendorId: string, own?: OwnRows): Promise<Pick<ExpenseRecord, 'paidWith' | 'paymentAccountId'> | null>;
  /** MUT-1135: sets or clears "No receipt" on a live expense; the version moves only when it changes. Null when there is no such live expense. */
  setReceiptWaived(organizationId: string, id: string, waived: boolean, at: Date): Promise<{ record: ExpenseRecord; changed: boolean } | null>;
  /**
   * MUT-574 phase 2 (ADR-629): keeps the last allocation check on a live expense. Not an edit: no version bump, no
   * updatedAt, no month-close check (it changes no money), so a drawer holding the expense saves without a conflict.
   * Null when the expense is gone. `null` clears it.
   */
  recordAllocationCheck(organizationId: string, id: string, check: StoredAllocationCheck | null): Promise<ExpenseRecord | null>;
}

/** MUT-1651: the expense's own date between `from` and `to` inclusive, for the Without receipt bucket. */
export interface WithoutReceiptFilter {
  from?: IsoDate;
  to?: IsoDate;
}

/** MUT-1651: one currency of the Without receipt bucket. */
export interface WithoutReceiptCurrency {
  currency: string;
  totalMinor: bigint;
  count: number;
  /** Largest first, uncategorised (`categoryId` null) last. */
  categories: Array<{ categoryId: string | null; totalMinor: bigint; count: number }>;
}

/** MUT-1486: narrows the listed page only (never the counts, which stay the profile's totals): this supplier, the expense's own date between `from` and `to` inclusive. */
export interface NeedsReceiptFilter {
  vendorId?: string;
  from?: IsoDate;
  to?: IsoDate;
}

/** MUT-1135: where a Needs receipt page ends. */
export interface NeedsReceiptCursor {
  statementMonth: string;
  occurredOn: IsoDate;
  id: string;
}

/** MUT-1135: one Needs receipt row: the expense and the month it lists under. */
export interface NeedsReceiptItem {
  expense: ExpenseRecord;
  /** YYYY-MM: the statement's month for a statement's expense, else (MUT-1448) the month of the expense's date. */
  statementMonth: string;
}

// ---- MUT-267: expense groups (ADR-094) --------------------------------------

/** MUT-1456 (ADR-475): which project an expense group became (mut1456_group_project_map). */
export interface GroupProjectRecord {
  groupId: string;
  projectId: string;
  organizationId: string;
  migratedAt: Date;
}

/** A named date range on one profile; membership is computed when read (D4). */
export interface ExpenseGroupRecord {
  id: string;
  organizationId: string;
  name: string;
  startOn: IsoDate;
  /** Null = still going: the window then ends a year after startOn (R6). */
  endOn: IsoDate | null;
  notes: string | null;
  /** MUT-333 (D7): null once that person has deleted their account. */
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface CreateExpenseGroupInput {
  organizationId: string;
  name: string;
  startOn: IsoDate;
  endOn: IsoDate | null;
  notes: string | null;
  createdByUserId: string;
}

/** Absent key = unchanged; null clears endOn (still going) or notes. */
export type UpdateExpenseGroupPatch = Partial<Pick<CreateExpenseGroupInput, 'name' | 'startOn' | 'endOn' | 'notes'>>;

export type ExpenseGroupOverrideMode = 'excluded' | 'included';

/** One keep/leave-out mark per (group, expense); last write wins (eng review D6). */
export interface ExpenseGroupOverrideRecord {
  groupId: string;
  expenseId: string;
  organizationId: string;
  mode: ExpenseGroupOverrideMode;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExpenseGroupRepository {
  /** With `maxLive`, throws InsufficientCapacity when the organization already holds that many live groups; counted and inserted atomically (review: GROUP_LIMIT race). */
  create(input: CreateExpenseGroupInput, at: Date, maxLive?: number): Promise<ExpenseGroupRecord>;
  /** Live groups only; a deleted one reads null. */
  getById(organizationId: string, id: string): Promise<ExpenseGroupRecord | null>;
  /** Live groups, newest startOn first (ties by id descending). Unpaged: the create route caps a profile at MAX_GROUPS_PER_PROFILE (expenses/groups.ts). */
  list(organizationId: string): Promise<ExpenseGroupRecord[]>;
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateExpenseGroupPatch, at: Date): Promise<UpdateResult<ExpenseGroupRecord>>;
  /** Null for an id the organization never had; `changed: false` when already deleted. Its expenses are untouched. */
  softDelete(organizationId: string, id: string, at: Date): Promise<{ record: ExpenseGroupRecord; changed: boolean } | null>;
  /** Upsert the mark (the caller has checked the group and expense are this organization's). `changed` is false when the same mark was already there. */
  setOverride(organizationId: string, groupId: string, expenseId: string, mode: ExpenseGroupOverrideMode, at: Date): Promise<{ record: ExpenseGroupOverrideRecord; changed: boolean }>;
  /** True when a mark was removed. */
  clearOverride(organizationId: string, groupId: string, expenseId: string): Promise<boolean>;
  /** Every mark on one expense, across this organization's groups (GET /v1/expense-groups?expenseId=). */
  overridesForExpense(organizationId: string, expenseId: string): Promise<ExpenseGroupOverrideRecord[]>;
}

/** MUT-161: a logged currency conversion. MUT-194 (ADR-075): versioned and soft-deleted, like Expense. */
export interface ConversionRecord {
  id: string;
  organizationId: string;
  occurredOn: IsoDate;
  /** The source leg. */
  amountMinor: bigint;
  currency: string;
  /** The destination leg. Never equal to `currency`. */
  toAmountMinor: bigint;
  toCurrency: string;
  notes: string | null;
  /** MUT-333 (D7): null once that person has deleted their account. */
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface CreateConversionInput {
  organizationId: string;
  occurredOn: IsoDate;
  amountMinor: bigint;
  currency: string;
  toAmountMinor: bigint;
  toCurrency: string;
  notes: string | null;
  createdByUserId: string;
}

/**
 * MUT-194: absent key = unchanged; null clears `notes`. A currency never travels without its
 * amount (the route's conversionPatch refuses that), so a leg's minor units always match its currency.
 */
export type UpdateConversionPatch = Partial<Pick<CreateConversionInput, 'occurredOn' | 'amountMinor' | 'currency' | 'toAmountMinor' | 'toCurrency' | 'notes'>>;

export interface ConversionFilter {
  /** Inclusive. */
  from?: IsoDate;
  /** Inclusive. */
  to?: IsoDate;
  /** Matches either leg's currency. */
  currency?: string;
}

/** Conversions page newest first: (occurredOn, id) descending. */
export interface ConversionCursor {
  occurredOn: IsoDate;
  id: string;
  /** Include the cursor's own row: the page starts AT it (MUT-91 `anchor`). Absent = strictly after, as every issued cursor is. */
  inclusive?: boolean;
}

export interface ConversionPage {
  items: ConversionRecord[];
  nextCursor: ConversionCursor | null;
}

export interface ConversionRepository {
  create(input: CreateConversionInput, at: Date): Promise<ConversionRecord>;
  /** Live conversions only; a deleted one reads null. */
  getById(organizationId: string, id: string): Promise<ConversionRecord | null>;
  list(organizationId: string, filter: ConversionFilter, page: { limit: number; cursor: ConversionCursor | null }): Promise<ConversionPage>;
  /** MUT-881: `auditFor`'s rows are written in the update's transaction, only when it updated. */
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateConversionPatch, at: Date, options?: { auditFor?: (record: ConversionRecord) => AuditEventInput[] }): Promise<UpdateResult<ConversionRecord>>;
  /** Null for an id the organization never had; `changed: false` when it was already deleted. */
  softDelete(organizationId: string, id: string, at: Date): Promise<{ record: ConversionRecord; changed: boolean } | null>;
}

export interface ExpenseCategoryRecord {
  id: string;
  organizationId: string;
  name: string;
  /** `#rrggbb`, as offline. */
  color: string | null;
  archivedAt: Date | null;
  /** MUT-2136: the group a person chose (`CATEGORY_GROUP_KEYS`); null = the preset entry's, else Other. */
  groupKey: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ExpenseCategoryInput {
  name: string;
  color: string | null;
  /** MUT-2136: absent or null = resolved from the preset entry, else Other. */
  groupKey?: string | null;
}

/**
 * MUT-2136: one write of a template offer or the setup review. `add` that is a preset entry the profile has archived
 * restores that row; one it has live (any language) is skipped. `archive` never deletes. `reviewedAt` stamps the
 * profile's `categoriesReviewedAt`.
 */
export interface ExpenseCategoryChanges {
  add: readonly ExpenseCategoryInput[];
  archive: readonly string[];
  restore: readonly string[];
  reviewedAt?: Date;
}

export interface ExpenseCategoryChangesResult {
  added: ExpenseCategoryRecord[];
  restored: ExpenseCategoryRecord[];
  archived: ExpenseCategoryRecord[];
}

export interface UpdateExpenseCategoryPatch {
  name?: string;
  color?: string | null;
  archived?: boolean;
}

export interface ExpenseCategoryRepository {
  /** UniqueViolation('expense_categories.name') when the name is taken in the organization, case-insensitively. */
  create(organizationId: string, input: ExpenseCategoryInput, at: Date): Promise<ExpenseCategoryRecord>;
  getById(organizationId: string, id: string): Promise<ExpenseCategoryRecord | null>;
  /** Creation order. */
  list(organizationId: string, options: { includeArchived: boolean }): Promise<ExpenseCategoryRecord[]>;
  /**
   * Inserts the preset only into an organization with no categories at all; true when it did. Concurrent seeds insert it once.
   * Holds the organization's row (MUT-182 D3), so a seed and a type change (`organizations.updateOwned`) never interleave.
   */
  seed(organizationId: string, preset: readonly ExpenseCategoryInput[], at: Date): Promise<boolean>;
  /** UniqueViolation on a rename onto a taken name. */
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateExpenseCategoryPatch, at: Date): Promise<UpdateResult<ExpenseCategoryRecord>>;
  /** MUT-2136: in one transaction under the organization lock; ids of another organization are ignored. */
  applyChanges(organizationId: string, changes: ExpenseCategoryChanges, at: Date): Promise<ExpenseCategoryChangesResult>;
}

// ---- MUT-1443 (epic MUT-1401, ADR-493): cheques ----------------------------------------------------------

/** Which way a cheque went: handed to the business (income), or one it paid with (a bill payment or a direct expense). */
export type ChequeDirection = 'RECEIVED' | 'ISSUED';
/** RECEIVED: IN_HAND → DEPOSITED → CLEARED | BOUNCED. ISSUED: ISSUED → CLEARED | RETURNED (cheques/states.ts). */
export type ChequeState = 'IN_HAND' | 'DEPOSITED' | 'CLEARED' | 'BOUNCED' | 'ISSUED' | 'RETURNED';

/** What the cheque prints, plus the photo and the reading that filled it. Checked by cheques/rules.ts. */
export interface ChequeDetails {
  number: string;
  bankCode: string;
  branch: string;
  /** The whole account number. Customer data: never in a log, an audit row or analytics. */
  account: string;
  maturityOn: IsoDate;
  /** MUT-1825: the bank's name as typed, for a bank outside the Israeli list. Absent or null otherwise. */
  bankName?: string | null;
  drawerName: string | null;
  payeeName: string | null;
  imageFileId: string | null;
  readId: string | null;
}

/** What a money write carries to record its cheque with it; direction, amount, currency and maker come from the payment. */
export interface NewCheque extends ChequeDetails {
  /** Its payment's date: the day it was handed over or paid with (post-dated when `maturityOn` is after it). */
  handedOn: IsoDate;
  /** The organization's day it was recorded (the first `stateOn`). */
  recordedOn: IsoDate;
  bundleId: string | null;
}

/** One cheque, 1:1 with its payment: exactly one of paymentId (RECEIVED), billPaymentId or expenseId (ISSUED). */
export interface ChequeRecord extends ChequeDetails {
  id: string;
  organizationId: string;
  direction: ChequeDirection;
  paymentId: string | null;
  billPaymentId: string | null;
  expenseId: string | null;
  bankName: string | null;
  /** Its payment's date (post-dated when `maturityOn` is after it). */
  handedOn: IsoDate;
  /** Its payment's amount and currency, always (written with it, never edited apart from it). */
  amountMinor: bigint;
  currency: string;
  state: ChequeState;
  /** The state before a bounce or a return (where the same-day undo goes back to); null otherwise. */
  previousState: ChequeState | null;
  /** The organization's day of the last state change. */
  stateOn: IsoDate;
  bundleId: string | null;
  /** MUT-2057: a BOUNCED cheque's return day, reason code and note, bank fee and the expense it was saved as; null otherwise. */
  returnedOn: IsoDate | null;
  returnReasonCode: string | null;
  returnReasonNote: string | null;
  bankFeeMinor: bigint | null;
  bankFeeCurrency: string | null;
  feeExpenseId: string | null;
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** GET /v1/cheques. `customerId` reads the RECEIVED cheques of that client's payments. */
export interface ChequeFilter {
  direction?: ChequeDirection;
  /** Only the states "to clear" covers (cheques/states.ts). */
  toClear?: boolean;
  /** maturityOn on or before. */
  maturityBefore?: IsoDate;
  customerId?: string;
  /** The cheques handed over together (POST /v1/cheque-bundles). */
  bundleId?: string;
  /**
   * MUT-1623 G7: the same cheque recorded before (the duplicate warning): bank, branch and number, digits as stored.
   * Never the account: it would sit in a URL, and URLs reach the platform's request logs (AC 9).
   */
  same?: { bankCode: string; branch: string; number: string };
}

/**
 * MUT-1623 G3: a list row: the cheque, who is on the other side (the bill payment's or expense's vendor, the income
 * payment's client) and what it opens, read with the cheque in one query (no read per row).
 */
export interface ChequeRow extends ChequeRecord {
  counterparty: { kind: 'VENDOR' | 'CUSTOMER'; id: string | null; name: string } | null;
  /** BILL: the first bill a bill payment paid (its oldest allocation); EXPENSE: the expense; PAYMENT: the income payment. */
  opens: { kind: 'BILL' | 'EXPENSE' | 'PAYMENT'; id: string } | null;
}

/** Keyset order of the list: maturity first, then id. */
export interface ChequeCursor {
  maturityOn: IsoDate;
  id: string;
}

/** Which money a cheque rides on. */
export type ChequeOwner = { paymentId: string } | { billPaymentId: string } | { expenseId: string };

export type AttachChequeResult =
  | { kind: 'created'; record: ChequeRecord }
  /** The payment already has its cheque. */
  | { kind: 'exists'; record: ChequeRecord }
  /** No such payment in this profile, a reversed or deleted one, or one whose method isn't CHEQUE. */
  | { kind: 'not_found' }
  | { kind: 'not_cheque' }
  /** MUT-1623 G6: the money moved since the version the client read (If-Match on the payment). */
  | { kind: 'stale'; currentVersion: number };

export type ChequePatch = Partial<ChequeDetails>;

/** Bounce (RECEIVED): the payment reversed, its Owed reopened, or a new Owed raised for what it had not paid. */
export type BounceResult =
  | { kind: 'bounced'; record: ChequeRecord; payment: PaymentRecord; reopenedIds: string[]; owed: ReceivableRecord | null }
  | { kind: 'stale'; record: ChequeRecord }
  | { kind: 'not_found' };

export type UndoBounceResult =
  | { kind: 'restored'; record: ChequeRecord; payment: PaymentRecord; removedOwedId: string | null }
  | { kind: 'stale'; record: ChequeRecord }
  | { kind: 'not_found' };

/** Return (ISSUED): a bill payment reversed (its bills reopen). A direct expense becomes a bill through make-bill (the route). */
export type ReturnResult =
  | { kind: 'returned'; record: ChequeRecord }
  | { kind: 'stale'; record: ChequeRecord }
  | { kind: 'not_found' };

/** MUT-2057: what a bounce records of the return (the route has checked the code against the country's list). */
export interface BounceReturnInput {
  returnedOn: IsoDate;
  reasonCode: string;
  reasonNote: string | null;
  fee: { amountMinor: bigint; currency: string } | null;
}

/** The Owed a bounce raises: its client, matter and day; the store fills the money from the payment. */
export interface BounceOwedInput {
  customerId: string;
  projectId: string | null;
  postingDate: IsoDate;
  dueDate: IsoDate;
  postedAt: Date;
  createdByUserId: string;
  requestId: string | null;
}

// ---- MUT-1483 (epic MUT-1401): cheques that arrive by email -----------------------------------------------

export type ChequeIntakeClass = 'CHEQUE_RECEIVED' | 'CHEQUE_ISSUED' | 'UNSORTED';
export type ChequeIntakeStatus = 'PENDING' | 'CONFIRMED' | 'DISMISSED';

/** One read field: its value and the reader's confidence, as `cheques/read/extract.ts` reads it. */
export interface ChequeIntakeField {
  value: string;
  confidence: number;
}
/** The fields a read found; any may be absent. `amountMinor` is a decimal string of minor units. Customer data: never in a log or an audit row. */
export type ChequeIntakeFields = Partial<Record<'number' | 'bankCode' | 'branch' | 'account' | 'amountMinor' | 'currency' | 'date' | 'payeeName' | 'drawerName', ChequeIntakeField>>;

export interface ChequeIntakeRecord {
  id: string;
  organizationId: string;
  receiptId: string | null;
  inboundEmailId: string | null;
  classifiedAs: ChequeIntakeClass;
  status: ChequeIntakeStatus;
  fields: ChequeIntakeFields;
  directionScore: number;
  paymentAccountId: string | null;
  customerId: string | null;
  receivableId: string | null;
  imageFileId: string | null;
  readId: string;
  receivedOn: IsoDate;
  chequeId: string | null;
  resolvedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewChequeIntake {
  organizationId: string;
  receiptId: string | null;
  inboundEmailId: string | null;
  classifiedAs: ChequeIntakeClass;
  fields: ChequeIntakeFields;
  directionScore: number;
  paymentAccountId: string | null;
  customerId: string | null;
  receivableId: string | null;
  imageFileId: string | null;
  readId: string;
  receivedOn: IsoDate;
}

/** What a resolution changes: confirm (the cheque written), dismiss, or the person's In/Out choice on an unsorted one. */
export interface ChequeIntakeResolution {
  status?: Exclude<ChequeIntakeStatus, 'PENDING'>;
  classifiedAs?: ChequeIntakeClass;
  chequeId?: string | null;
}

export interface ChequeIntakeRepository {
  /** Idempotent on `receiptId`: a repeat answers the row already filed (`created: false`). */
  create(input: NewChequeIntake, at: Date): Promise<{ record: ChequeIntakeRecord; created: boolean }>;
  getById(organizationId: string, id: string): Promise<ChequeIntakeRecord | null>;
  /** PENDING ones, newest first, at most `limit`; `classifiedAs` narrows. */
  listPending(organizationId: string, filter: { classifiedAs?: readonly ChequeIntakeClass[] }, limit: number): Promise<ChequeIntakeRecord[]>;
  /** Only a PENDING row changes; `stale` carries the row as it is (another version, or already resolved). */
  resolve(organizationId: string, id: string, expectedVersion: number, change: ChequeIntakeResolution, at: Date): Promise<UpdateResult<ChequeIntakeRecord>>;
}

export interface ChequeRepository {
  /**
   * Records the cheque of money already written (a CHEQUE payment saved with no details: "Add cheque details"). Its
   * amount, currency and direction come from that money, in one write; a second cheque on the same money is `exists`.
   */
  attach(organizationId: string, owner: ChequeOwner, cheque: NewCheque, createdByUserId: string | null, at: Date, expectedOwnerVersion?: number): Promise<AttachChequeResult>;
  getById(organizationId: string, id: string): Promise<ChequeRecord | null>;
  /** Maturity first, then id; `limit` + 1 read to know whether there is more. MUT-1623 G3: rows carry their other side. */
  list(organizationId: string, filter: ChequeFilter, page: { limit: number; cursor: ChequeCursor | null }): Promise<{ items: ChequeRow[]; nextCursor: ChequeCursor | null }>;
  /** The cheques on these payments (income), bill payments or expenses, by their owner's id. */
  forPayments(organizationId: string, paymentIds: readonly string[]): Promise<Map<string, ChequeRecord>>;
  forBillPayments(organizationId: string, billPaymentIds: readonly string[]): Promise<Map<string, ChequeRecord>>;
  forExpenses(organizationId: string, expenseIds: readonly string[]): Promise<Map<string, ChequeRecord>>;
  /** The fields only (never money or state), on the version; the route has checked the state allows it. */
  update(organizationId: string, id: string, expectedVersion: number, patch: ChequePatch, at: Date): Promise<UpdateResult<ChequeRecord>>;
  /**
   * Deposit and clear: the state only, from one of `from` (re-checked here), on the version. `stale` when the version or
   * the state moved meanwhile.
   */
  setState(organizationId: string, id: string, expectedVersion: number, from: readonly ChequeState[], to: ChequeState, stateOn: IsoDate, at: Date): Promise<UpdateResult<ChequeRecord>>;
  /**
   * One transaction: the RECEIVED cheque BOUNCED, its POSTED payment reversed (`CHEQUE_BOUNCED`, every live allocation
   * released so those Owed reopen), and, when the payment had money not paying any Owed and `owed` is given, a new
   * Owed for that much (`bouncedChequeId`). Throws StateConflict('payment', 'PAYMENT_NOT_POSTED' | 'PAYMENT_HAS_REFUND').
   */
  bounce(organizationId: string, id: string, expectedVersion: number, stateOn: IsoDate, at: Date, owed: BounceOwedInput | null, returned?: BounceReturnInput | null): Promise<BounceResult>;
  /** MUT-2057: links the expense a bounce's fee was saved as (no version change: a link, not a edit). Null when the cheque is gone or no longer BOUNCED. */
  setFeeExpense(organizationId: string, id: string, expenseId: string | null): Promise<ChequeRecord | null>;
  /**
   * The same day's undo, one transaction: the Owed the bounce raised is removed (StateConflict('cheque',
   * 'OWED_ALREADY_PAID') once anything paid or credited it), the payment POSTED again with the allocations it had
   * (InsufficientCapacity when an Owed was paid otherwise meanwhile), and the cheque back to its previous state.
   */
  undoBounce(organizationId: string, id: string, expectedVersion: number, stateOn: IsoDate, at: Date): Promise<UndoBounceResult>;
  /**
   * An ISSUED cheque RETURNED. On a bill payment, one transaction with its reversal (the bills reopen, the posted
   * expenses go); on a direct expense the state only (the route makes the expense a bill first, ADR-481).
   */
  markReturned(organizationId: string, id: string, expectedVersion: number, stateOn: IsoDate, at: Date, reason: string): Promise<ReturnResult>;
  /** The same day's undo of a bill payment's return: the payment POSTED again, its bills paid and its expenses back. */
  undoReturn(organizationId: string, id: string, expectedVersion: number, stateOn: IsoDate, at: Date): Promise<ReturnResult>;
  /**
   * MUT-1443 AC 7 (MUT-601's engine): how many RECEIVED cheques IN_HAND mature on each day up to `through`, for the
   * phone to plan one "deposit" reminder per day under its caps. One already past its date counts on `today`. Counts only.
   */
  toDepositByDay(organizationId: string, today: IsoDate, through: IsoDate): Promise<Array<{ on: IsoDate; count: number }>>;
}

/** The reversal reason code a bounce writes (MUT-443's column; not a credit reason), and its reason text. */
export const CHEQUE_BOUNCED = 'CHEQUE_BOUNCED';
export const CHEQUE_BOUNCED_REASON = 'Cheque bounced';
/** The bill payment reversal reason a returned cheque writes. */
export const CHEQUE_RETURNED_REASON = 'Cheque returned';

// ---- MUT-1472 (epic MUT-1402, ADR-482): a profile's payment accounts ----------------------------------------

/** A card, or a bank account. */
export type PaymentAccountKind = 'CARD' | 'BANK';

/**
 * One card or bank account of a profile, known by its last 4 digits only (never a full number, expiry or CVV).
 * Archived, never deleted: the expenses, payments and statements that name it keep reading its tail.
 *
 * MUT-1639 (ADR-501): this is the one shared entity. Seams for the cheque release, not wired yet: MUT-1623 (an ISSUED
 * cheque's `paymentAccountId`, a BANK account of the same profile), MUT-1543 (cheque books), MUT-1556 (feed connections).
 */
export interface PaymentAccountRecord {
  id: string;
  organizationId: string;
  kind: PaymentAccountKind;
  /** ≤ 40, no run of 5+ digits (rules.ts). */
  label: string | null;
  /** Exactly 4 digits (CHECK). */
  tail: string;
  /** The Israeli bank code, BANK only (CHECK). */
  bankCode: string | null;
  currency: string | null;
  /** At most one live default per kind (partial unique index). */
  isDefault: boolean;
  /** MUT-1639: CARD only, who issued the card; absent on a device's older records (reads none). */
  issuer?: string | null;
  /** MUT-2088 (ADR-640): the day (1 to 28) the person chose for the statement; null or absent = learning. */
  statementDay?: number | null;
  /** MUT-1606 (ADR-488): a bank outside the Israeli list, by name. BANK only. */
  bankName: string | null;
  /** MUT-1606 (ADR-488): the full transfer details, non-null only while `onDocuments` (CHECK). Never logged. */
  branchCode: string | null;
  accountNumber: string | null;
  holderName: string | null;
  iban: string | null;
  /** MUT-1606 (ADR-488): printed on invoices; at most one per profile, BANK and live only (CHECKs, partial unique index). */
  onDocuments: boolean;
  archivedAt: Date | null;
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** MUT-1606 (ADR-488): the transfer details a BANK account carries (bankName on any; the rest only while printed). */
export type PaymentAccountTransferFields = Pick<PaymentAccountRecord, 'bankName' | 'branchCode' | 'accountNumber' | 'holderName' | 'iban'>;

/** The four fields Basel's rule keeps only on the printed account (ADR-488 d2). */
export const PRINTED_ONLY_FIELDS = ['branchCode', 'accountNumber', 'holderName', 'iban'] as const satisfies ReadonlyArray<keyof PaymentAccountTransferFields>;

/** What an account that stops being printed keeps of its full details: nothing (ADR-488 d2). */
export const PRINTED_ONLY_CLEARED = { branchCode: null, accountNumber: null, holderName: null, iban: null } as const satisfies Partial<PaymentAccountTransferFields>;

/** A new account's transfer fields when none are given. */
export const NO_TRANSFER_DETAILS: PaymentAccountTransferFields = { bankName: null, ...PRINTED_ONLY_CLEARED };

/** An account's transfer fields alone. */
export function transferFieldsOf(a: PaymentAccountTransferFields): PaymentAccountTransferFields {
  return { bankName: a.bankName, branchCode: a.branchCode, accountNumber: a.accountNumber, holderName: a.holderName, iban: a.iban };
}

/** The fields a patch sets (absent and undefined = unchanged). */
export function definedTransferFields(patch: Partial<PaymentAccountTransferFields>): Partial<PaymentAccountTransferFields> {
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<PaymentAccountTransferFields>;
}

/** Whether any of the printed-only fields holds a value (the CHECK refuses that off the printed account). */
export function holdsPrintedOnlyDetails(fields: Partial<PaymentAccountTransferFields>): boolean {
  return PRINTED_ONLY_FIELDS.some((field) => fields[field] !== null && fields[field] !== undefined);
}

/** What a row that names an account reads of it. */
export type PaymentAccountSummary = Pick<PaymentAccountRecord, 'id' | 'kind' | 'tail' | 'label'>;

export interface CreatePaymentAccountInput {
  organizationId: string;
  kind: PaymentAccountKind;
  label: string | null;
  tail: string;
  bankCode: string | null;
  currency: string | null;
  /** True clears the kind's earlier default in the same transaction. */
  isDefault: boolean;
  createdByUserId: string | null;
  /** MUT-1639: CARD only. */
  issuer?: string | null;
  /** MUT-1606: absent = none. Full details only with `onDocuments` (the route checks; the CHECK refuses otherwise). */
  transfer?: Partial<PaymentAccountTransferFields>;
  /** MUT-1606: true clears the profile's earlier printed account, and its full details, in the same transaction. */
  onDocuments?: boolean;
}

/**
 * Absent = unchanged. `archived: true` also clears `isDefault` and `onDocuments`; `isDefault: true` clears the kind's
 * other default. MUT-1606: `onDocuments: true` clears the profile's other printed account and its full details; an
 * account that ends the write not printed loses its full details (ADR-488 d2).
 */
export interface UpdatePaymentAccountPatch {
  label?: string | null;
  /** MUT-1639: CARD only (the route checks). */
  issuer?: string | null;
  /** MUT-2088 (ADR-640): 1 to 28 chooses the statement day; null goes back to learning. */
  statementDay?: number | null;
  bankCode?: string | null;
  currency?: string | null;
  isDefault?: boolean;
  archived?: boolean;
  transfer?: Partial<PaymentAccountTransferFields>;
  onDocuments?: boolean;
}

export interface PaymentAccountRepository {
  /** UniqueViolation('payment_accounts.tail') when a live account of the kind has the same bank code and tail. */
  create(input: CreatePaymentAccountInput, at: Date): Promise<PaymentAccountRecord>;
  /** Archived ones too (rows that name it still read it). */
  getById(organizationId: string, id: string): Promise<PaymentAccountRecord | null>;
  /** Kind (CARD first), then creation order. */
  list(organizationId: string, options: { includeArchived: boolean }): Promise<PaymentAccountRecord[]>;
  /** The kind's live default, or null. */
  defaultFor(organizationId: string, kind: PaymentAccountKind): Promise<PaymentAccountRecord | null>;
  /** The live account of this kind with this tail, when exactly one has it (statement auto-link); else null. */
  findByTail(organizationId: string, kind: PaymentAccountKind, tail: string): Promise<PaymentAccountRecord | null>;
  /** UniqueViolation on a restore onto a live twin. */
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdatePaymentAccountPatch, at: Date): Promise<UpdateResult<PaymentAccountRecord>>;
}

/** MUT-255: where a receipt stands in its profile's library. FILED exactly when it has an expense (DB CHECK). */
export type ReceiptFilingStatus = 'TO_REVIEW' | 'FILED';

/** Firm-books brief §6.1: one field a device's reader suggests, with where it came from and how sure it is. */
/** MUT-1009: `ai`, a field the AI fallback read (Claude, for an opted-in person; ADR-464). */
/** MUT-1078: `fingerprint` is a field filled from the profile's last approved receipt of the same sender and layout. */
export type SuggestionSource = 'qr' | 'pdf-text' | 'ocr' | 'vendor' | 'ai' | 'fingerprint' | 'rules';
export interface SuggestedField<T> {
  value: T;
  source: SuggestionSource;
  /** 0..1 */
  confidence: number;
}

/**
 * Firm-books brief §6.1 `ReceiptSuggestion`, shared by the phone and the portal. A field under the reader's
 * confidence threshold is omitted, never sent wrong. Money is minor units as a decimal string.
 */
export interface ReceiptSuggestion {
  readerVersion: string;
  date?: SuggestedField<string> | undefined;
  totalMinor?: SuggestedField<string> | undefined;
  currency?: SuggestedField<string> | undefined;
  vatMinor?: SuggestedField<string> | undefined;
  vatRateBasisPoints?: SuggestedField<number> | undefined;
  vendorName?: SuggestedField<string> | undefined;
  registrationNo?: SuggestedField<string> | undefined;
  phone?: SuggestedField<string> | undefined;
  email?: SuggestedField<string> | undefined;
  /** MUT-557: an Israeli tax invoice's allocation number (מספר הקצאה), nine digits, read only beside its label. */
  allocationNumber?: SuggestedField<string> | undefined;
  /** MUT-633: the ISO code of a currency MTB3A doesn't take that the receipt names (GBP, SAR…), set instead of `currency`. */
  unsupportedCurrency?: SuggestedField<string> | undefined;
  /** MUT-1010: the id of one of the profile's categories the AI picked (source `ai`); never invented, checked live when read. */
  categoryId?: SuggestedField<string> | undefined;
  /** MUT-1059: the time printed beside the date, 24h `HH:MM`; never invented. */
  time?: SuggestedField<string> | undefined;
  /** MUT-1059: the receipt's or invoice's own number as printed. */
  documentNumber?: SuggestedField<string> | undefined;
  /** MUT-2764: the order's number where the document prints one, apart from its own. */
  orderNumber?: SuggestedField<string> | undefined;
  /** MUT-2764: the payment's confirmation, reference or transaction number. */
  paymentNumber?: SuggestedField<string> | undefined;
  /** MUT-1421: what kind of document it is (a `ReceiptDocumentKind`); only a confident reading is kept, never OTHER. */
  documentKind?: SuggestedField<Exclude<ReceiptDocumentKind, 'OTHER'>> | undefined;
  /** MUT-1799: on a credit note, the number of the invoice it corrects as printed («בגין חשבונית מס' 12345»); used only to suggest a match. */
  referencedNumber?: SuggestedField<string> | undefined;
  /** MUT-1792: how the document says it was paid, from its payments table or a card slip's row (a `PaymentMethod`); the profile's saved card is matched at serve time, never stored here. */
  paidWith?: SuggestedField<PaymentMethod> | undefined;
  /** MUT-1792: the card's last four digits as the payments table masks them (never a longer number). */
  cardTail?: SuggestedField<string> | undefined;
  /** MUT-1792: the charge date from the payments table, `YYYY-MM-DD`; read and shown, not stored apart from the document's date (product decision pending, MUT-1335). */
  paymentDate?: SuggestedField<string> | undefined;
  /** MUT-1576: read as a bank transfer confirmation: its name is the payee. */
  transfer?: boolean | undefined;
  /** MUT-1576: rejected, cancelled, future-dated or money received: the AI fills no payee, amount or date. */
  transferNotSpent?: boolean | undefined;
}

/** MUT-255: what approval wrote into the expense, kept on the receipt for the edit-rate figure. Money as minor units in a decimal string. */
export interface ApprovedReceiptFields {
  occurredOn: string;
  amountMinor: string;
  currency: string;
  vendor: string | null;
  categoryId: string | null;
}

/** MUT-441: where the server's reading of a receipt stands (schema.prisma `ReceiptReadStatus`). */
export type ReceiptReadStatus = 'NONE' | 'PENDING' | 'DONE' | 'FAILED' | 'SKIPPED';
/** MUT-441: SCANNED came through the phone's Scan (already cleaned); PHOTO is anything else. */
export type ReceiptCaptureHint = 'SCANNED' | 'PHOTO';

/**
 * MUT-441: the server's reading state. Server-only, like an expense's `captureSource` (MUT-436): optional on the
 * record because local-mode records never carry it (the local records format is unchanged); absent reads as NONE,
 * 0, null and PHOTO.
 */
/** MUT-441: what `complete` sets with READY: PENDING (the server will read it) or SKIPPED (nothing to read for). */
export type ReceiptReadRequest = 'PENDING' | 'SKIPPED';

/**
 * MUT-514 (D6, D10): the phone and ID numbers a server read found, digits only: in the receipt's bill-to blocks
 * (`buyer`), and the ones it filled as the vendor's (`vendor`). The organization's buyer memory is learned from these.
 * MUT-630: `buyer` also holds the block's emails, lower-cased (`vendor` never does: an email is never unlearned). A
 * rollback reads a stored email as its digits: an email whose local part is a phone or ID number then reads as that
 * number (most likely the buyer's own). Server-only: never in the API, a records file or a log.
 */
export interface ReadIdentifiers {
  buyer: string[];
  vendor: string[];
}

/**
 * MUT-441: how a read ended. `failReason` is a code, never receipt text. MUT-514: a DONE read also keeps its
 * `identifiers`, whether or not it added a field.
 */
export type FinishReadOutcome = { status: 'DONE'; suggested?: ReceiptSuggestion; identifiers?: ReadIdentifiers } | { status: 'FAILED'; failReason: string } | { status: 'SKIPPED' };

/**
 * MUT-590: why a read that ended SKIPPED wrote nothing: the receipt was deleted, or filed onto an expense. MUT-1009:
 * or (the AI read only) approved while still To review (an unlinked expense's approval stays on it).
 */
export type ReadSkipReason = 'deleted' | 'filed' | 'approved';

/** MUT-441: `saved` wrote the outcome; `skipped`: deleted or FILED (`reason`), so SKIPPED with nothing written; `not_pending`: someone ended it first. */
export type FinishReadResult =
  | { kind: 'saved'; record: ExpenseReceiptRecord }
  | { kind: 'stale'; record: ExpenseReceiptRecord }
  | { kind: 'skipped'; reason: ReadSkipReason }
  | { kind: 'not_pending' }
  | { kind: 'not_found' };

export type ClaimReadResult = { kind: 'claimed'; record: ExpenseReceiptRecord } | { kind: 'busy' } | { kind: 'none' };

export interface ReceiptReadState {
  readStatus?: ReceiptReadStatus;
  readAttempts?: number;
  readLeaseUntil?: Date | null;
  readRequestedAt?: Date | null;
  /** The first claim's time (set once by `claimRead`): the 30-minute give-up clock runs from it. */
  readFirstClaimedAt?: Date | null;
  /** A code only (`unreadable`, `timeout`, `exhausted`), never receipt text. */
  readFailReason?: string | null;
  captureHint?: ReceiptCaptureHint;
  /** MUT-514: what the last DONE server read found (`ReadIdentifiers`); null before one. */
  readIdentifiers?: ReadIdentifiers | null;
  /** MUT-1009: the AI fallback's read, a second phase after the OCR read, with its own lease and attempts. */
  aiReadStatus?: ReceiptReadStatus;
  aiReadAttempts?: number;
  aiReadLeaseUntil?: Date | null;
  aiReadRequestedAt?: Date | null;
  /** A code only (`timeout`, `invalid`, `quota`, `model`, `cap`, `not_opted_in`…), never receipt text. */
  aiReadFailReason?: string | null;
  /** MUT-1009: the totals re-check's amounts and outcome (the edit rate by source); null when there was none. */
  aiRecheck?: AiRecheck | null;
  /** MUT-1092: SHA-256 (lowercase hex) of the stored bytes, set by the server's read job; null before. Never on the wire. */
  contentSha256?: string | null;
  /** MUT-1078: the original sender's domain (`upload` for a file the person sent) and the layout hash; null until known. Never on the wire. */
  fingerprintDomain?: string | null;
  layoutHash?: string | null;
  /** MUT-1092: the client's upload batch id; null for an upload sent without one. */
  uploadBatchId?: string | null;
  /** MUT-1073: how it arrived; absent = UPLOAD (a local-mode record keeps the local records format). */
  source?: ReceiptSource;
  /** MUT-1073: the forwarded email it was filed from; null for an upload. */
  inboundEmailId?: string | null;
  /** MUT-1094: deleted by the books check; its file is kept until then (Undo). Never on the wire. */
  purgeAfter?: Date | null;
}

/** MUT-1073 (epic MUT-1067): how a receipt arrived. */
/** MUT-1337: `PHONE` = started by a device session (the phone app). Not backfilled. */
export type ReceiptSource = 'UPLOAD' | 'EMAIL' | 'PHONE';

/**
 * MUT-1009: an OCR total under the re-check threshold, read again by the AI. `replaced`: the AI's total differed and its
 * money group replaced OCR's; `agreed`: the same total, OCR's kept with the higher confidence; `ai_empty`: the AI read
 * no total. Minor units as decimal strings; server-only.
 */
export interface AiRecheck {
  ocrTotalMinor: string;
  ocrConfidence: number;
  aiTotalMinor: string | null;
  outcome: 'replaced' | 'agreed' | 'ai_empty';
}

/**
 * MUT-1009: how an AI read ended. DONE with `suggested` writes it at the expected version; `recheck` is kept whenever a
 * re-check ran. SKIPPED and FAILED carry a reason code (`cap`, `not_opted_in`, `timeout`…).
 */
export type FinishAiReadOutcome =
  | { status: 'DONE'; suggested?: ReceiptSuggestion; recheck?: AiRecheck | null }
  | { status: 'FAILED'; failReason: string }
  | { status: 'SKIPPED'; failReason?: string | null };

/** A receipt file behind the M6 signed-URL pipeline, in its own table so Malafat's attachment routes can never reach it (MUT-42 D1). */
export interface ExpenseReceiptRecord extends ReceiptReadState, ScanState {
  id: string;
  organizationId: string;
  /** MUT-255: null while the receipt waits in the library as To review. */
  expenseId: string | null;
  /** MUT-308 (D8): the bill it was filed to instead of an expense (at most one of the two). Optional, as `ExpenseRecord.billId`. */
  billId?: string | null;
  /** MUT-1800: the supplier credit this credit note made; a To-review one it files is FILED with only this set. Optional, as `billId`. */
  supplierCreditId?: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  status: AttachmentStatus;
  filingStatus: ReceiptFilingStatus;
  /** The upload day in the profile's timezone. */
  receivedOn: string;
  storageKey: string;
  /** MUT-333 (D7): null once that person has deleted their account. */
  uploadedByUserId: string | null;
  suggested: ReceiptSuggestion | null;
  approved: ApprovedReceiptFields | null;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  version: number;
  requestId: string | null;
  createdAt: Date;
  completedAt: Date | null;
  deletedAt: Date | null;
  /** MUT-1332 (ADR-462): the WebP thumbnail beside the original, set only when READY. Optional, as older fields. */
  thumbnailKey?: string | null;
  /** MUT-1332: null = not tried yet; every other value is final. */
  thumbnailStatus?: ReceiptThumbnailStatus | null;
  thumbnailAt?: Date | null;
  /** MUT-1421: the document's kind as the reader or the person said it; null = not read. Optional, as older fields. */
  documentKind?: ReceiptDocumentKind | null;
  /** MUT-1421: who set `documentKind`. A PERSON value is never overwritten by a read. */
  documentKindSource?: ReceiptDocumentKindSource | null;
  /** MUT-2547 (ADR-762): when a person said they don't know this file; still To review, listed in Unassigned. Optional: a local-mode record never carries it. */
  unknownAt?: Date | null;
  /** MUT-970. */
  draft?: ReceiptDraft | null;
  /** MUT-1831: the statement Confirm that approved it as a row's expense (its Undo puts it back To review). Never on the wire. */
  statementConfirmId?: string | null;
}

/**
 * MUT-1421: the closed set of document kinds a receipt can be (a VARCHAR column, closed in code). BILL is a חשבונית עסקה /
 * proforma: a request to pay, never proof of payment; RECEIPT, TAX_INVOICE_RECEIPT and CARD_SLIP are proof of payment;
 * a TAX_INVOICE is an expense, not proof of payment on its own. MUT-1799: a CREDIT_NOTE is a supplier's credit (חשבונית זיכוי):
 * never an expense, never proof, never a payment; its amount stays positive and the kind carries the sign.
 */
export const RECEIPT_DOCUMENT_KINDS = ['RECEIPT', 'BILL', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'CARD_SLIP', 'CREDIT_NOTE', 'DELIVERY_NOTE', 'ORDER', 'OTHER'] as const;
export type ReceiptDocumentKind = (typeof RECEIPT_DOCUMENT_KINDS)[number];

/** MUT-970: what a person filled in on a To-review receipt before reviewing it. */
export interface ReceiptDraft {
  categoryId?: string | undefined;
  customerId?: string | undefined;
}

/** MUT-2547: who a receipt is from, as a person said (`setParty`). */
export interface ReceiptParty {
  name: string;
  registrationNo?: string | null;
  phone?: string | null;
}

/** MUT-2029: one READY live receipt's owner and kind (`kindsOf`). */
export interface ReceiptKindRow {
  id: string;
  expenseId: string | null;
  billId: string | null;
  kind: ReceiptDocumentKind | null;
}

/** MUT-1664: which receipt a list row shows: 0 proof of payment, 1 anything else, 2 a bill or a credit note (MUT-1799). */
export function receiptShownRank(kind: ReceiptDocumentKind | null | undefined): number {
  if (kind === 'RECEIPT' || kind === 'TAX_INVOICE_RECEIPT' || kind === 'CARD_SLIP') return 0;
  return kind === 'BILL' || kind === 'CREDIT_NOTE' || kind === 'DELIVERY_NOTE' || kind === 'ORDER' ? 2 : 1;
}

/** MUT-1664: the receipt a row shows, from READY receipts already ordered oldest first. */
export function pickFirstReceipts(rows: readonly { id: string; expenseId: string; documentKind?: ReceiptDocumentKind | null }[]): Map<string, { id: string; kind: ReceiptDocumentKind | null }> {
  const picked = new Map<string, { id: string; kind: ReceiptDocumentKind | null; rank: number }>();
  for (const r of rows) {
    const rank = receiptShownRank(r.documentKind);
    const cur = picked.get(r.expenseId);
    if (!cur || rank < cur.rank) picked.set(r.expenseId, { id: r.id, kind: r.documentKind ?? null, rank });
  }
  return new Map([...picked].map(([k, v]) => [k, { id: v.id, kind: v.kind }]));
}
export type ReceiptDocumentKindSource = 'READER' | 'PERSON';

/** MUT-1332 (ADR-462): how a receipt's thumbnail ended. Closed in code (a VARCHAR column). */
export type ReceiptThumbnailStatus = 'READY' | 'FAILED' | 'UNSUPPORTED' | 'TOO_LARGE';

export interface CreateExpenseReceiptInput {
  organizationId: string;
  /** Set: a MUT-44 receipt, FILED from the start. Null: a library receipt, TO_REVIEW (MUT-255). */
  expenseId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  receivedOn: string;
  suggested?: ReceiptSuggestion | null;
  uploadedByUserId: string;
  requestId: string | null;
  /** MUT-441: absent = PHOTO. */
  captureHint?: ReceiptCaptureHint;
  /** MUT-1092: the upload batch the client says this belongs to. */
  uploadBatchId?: string | null;
  /** MUT-1337: who started it; absent = UPLOAD. */
  source?: 'UPLOAD' | 'PHONE';
}

export interface ReceiptLibraryFilter {
  filingStatus?: ReceiptFilingStatus;
  /** MUT-2547: true = only the files a person said they don't know, false = without them; absent = both. */
  unknown?: boolean;
  /** MUT-305 (O7): only receipts this person uploaded (a firm SUBMITTER's library). */
  uploadedByUserId?: string;
  /** Inclusive, on `receivedOn`. */
  from?: string;
  to?: string;
  /** MUT-1335: inclusive, on the invoice date; receipts with none are left out. */
  invoiceFrom?: string;
  invoiceTo?: string;
  /** MUT-1335: only receipts with no invoice date yet (never with an invoice range). */
  invoiceNone?: boolean;
  /** MUT-1336: only these receipts (the selection zip's ids); an empty list matches none. */
  ids?: readonly string[];
}

/**
 * MUT-1335: the library's orders. Absent = newest upload first, `(createdAt desc, id desc)`. The invoice-date orders
 * put receipts with no invoice date last, ties by `(createdAt, id)` in the same direction.
 */
export type ReceiptSort = 'invoice_desc' | 'invoice_asc';

/** Keyset cursor of the library: the last row's sort key. A cursor from another order is refused (MUT-1335). */
export interface ReceiptCursor {
  createdAt: Date;
  id: string;
  /** MUT-1335: absent for the upload order. */
  sort?: ReceiptSort;
  /** MUT-1335: the last row's invoice date under an invoice order (null: it had none). */
  invoiceOn?: string | null;
}

/** MUT-258: what a library row shows of the expense a FILED receipt sits on. */
export interface LinkedExpenseSummary {
  vendor: string | null;
  title: string | null;
  amountMinor: bigint;
  currency: string;
  occurredOn: string;
  categoryId: string | null;
}

/**
 * MUT-258: a library row: the receipt, and for a FILED one its live expense's summary (null To review, and null when
 * that expense is soft-deleted).
 */
export type ReceiptLibraryItem = ExpenseReceiptRecord & { expense: LinkedExpenseSummary | null; /** MUT-1335 (ADR-463). */ invoiceOn: string | null };

export interface ReceiptPage {
  items: ReceiptLibraryItem[];
  nextCursor: ReceiptCursor | null;
  /** MUT-1335: how many receipts match the filter, on the first page only (no cursor). */
  matchingCount?: number;
}

/** Per field, among approved receipts whose suggestion carried that field: how many there were, and how many the person changed. */
export interface FieldEditRate {
  suggested: number;
  edited: number;
}

/** MUT-255: the epic's success measure, counts only — never a value. */
export interface ReceiptEditRates {
  approved: number;
  fields: { date: FieldEditRate; amount: FieldEditRate; currency: FieldEditRate; vendor: FieldEditRate };
  /** Approved receipts whose suggestion had both an amount and a date, and how many kept both unedited (the epic's 70% bar). */
  amountAndDate: { suggested: number; unedited: number };
  /** MUT-1009: the same per-field rates, split by the source that suggested the field. */
  bySource: Record<SuggestionSource, ReceiptFieldEditRates>;
  /**
   * MUT-1009: approved receipts whose OCR total the AI re-checked: `replaced` (the AI's total won) and `agreed` (OCR's
   * kept), each with how many the person then changed the amount of; `aiEmpty`, how many the AI read no total for.
   */
  recheck: { replaced: FieldEditRate; agreed: FieldEditRate; aiEmpty: number };
}

/** MUT-1009: the per-field rates of one suggestion source. */
export interface ReceiptFieldEditRates {
  date: FieldEditRate;
  amount: FieldEditRate;
  currency: FieldEditRate;
  vendor: FieldEditRate;
}

export type FileReceiptResult =
  | { kind: 'filed'; expense: ExpenseRecord; receipt: ExpenseReceiptRecord }
  | { kind: 'not_found' }
  | { kind: 'not_ready' }
  | { kind: 'already_filed' };

/**
 * MUT-1219 (AC10): approve a receipt and file the other documents of its payment (an open R2 finding) onto the new
 * expense, in the same transaction, and mark that finding APPLIED with the steps that unfile them again.
 */
export interface FileWithPair {
  /** The other To-review receipts of the pair, filed onto the new expense after the approved one. */
  receiptIds: readonly string[];
  /** The OPEN R2 finding that names them; APPLIED in the same transaction. */
  findingId: string;
  maxReceipts: number;
}

/** `fileAsExpense` with `fileWith`: the pair's own refusals. Nothing was written. */
export type FileWithPairResult =
  | (Extract<FileReceiptResult, { kind: 'filed' }> & { others: ExpenseReceiptRecord[] })
  | Exclude<FileReceiptResult, { kind: 'filed' }>
  | { kind: 'pair_refused'; receiptId: string; reason: 'not_found' | 'not_ready' | 'already_filed' | 'too_many_receipts' }
  | { kind: 'finding_stale' };

/** MUT-503: moving a To-review receipt to another profile; the same refusals as filing it. */
export type MoveReceiptResult =
  | { kind: 'moved'; receipt: ExpenseReceiptRecord; previousStorageKey: string }
  | { kind: 'not_found' }
  | { kind: 'not_ready' }
  | { kind: 'already_filed' };

/** MUT-389: `fileAsExpense`'s refusals, plus the existing expense's own. */
export type FileOntoExpenseResult = FileReceiptResult | { kind: 'expense_not_found' } | { kind: 'too_many_receipts' };

/**
 * MUT-1328 (ADR-461): moving a receipt onto another expense of its profile, or back to To review. `refiled` with the
 * expense it sat on before (null: it was To review); the same place again is `refiled` with nothing written.
 */
export type RefileReceiptResult =
  | { kind: 'refiled'; receipt: ExpenseReceiptRecord; fromExpenseId: string | null; changed: boolean }
  | { kind: 'not_found' }
  | { kind: 'not_ready' }
  | { kind: 'expense_not_found' }
  | { kind: 'too_many_receipts' };

/** MUT-397: the outcome of completing a MUT-44 receipt on its expense under the expense lock. */
export type CompleteOnExpenseResult =
  | { kind: 'completed'; receipt: ExpenseReceiptRecord }
  | { kind: 'already_ready'; receipt: ExpenseReceiptRecord }
  | { kind: 'expense_not_found' }
  | { kind: 'receipt_not_found' }
  | { kind: 'too_many_receipts' };

export interface BellReceipt {
  id: string;
  organizationId: string;
  deleted: boolean;
  /** Live receipts of its upload batch still to review on its profile, itself included; 0 without a batch. */
  waitingInBatch: number;
  /** MUT-2619: what the bell folds rows by and words their money from. */
  uploadBatchId: string | null;
  uploadedByUserId: string | null;
  filingStatus: ReceiptFilingStatus;
  expenseId: string | null;
  billId: string | null;
  supplierCreditId: string | null;
  suggested: ReceiptSuggestion | null;
  aiReadStatus: ReceiptReadStatus;
  unknownAt: Date | null;
}

/** MUT-2764: the reading of one live READY receipt that sits on a live expense. */
export interface ExpensePaperRead {
  organizationId: string;
  expenseId: string;
  documentKind: ReceiptDocumentKind | null;
  suggested: ReceiptSuggestion | null;
  /** MUT-2768: the buyer's numbers read on it (`ReadIdentifiers.buyer`). Server-only. */
  buyer: readonly string[];
}

export interface ExpenseReceiptRepository {
  /** MUT-2764: what was read on the papers of these expenses, in these profiles only. */
  papersOnExpenses(organizationIds: readonly string[], expenseIds: readonly string[]): Promise<ExpensePaperRead[]>;
  /** MUT-2764: the papers on expenses that carry one of `keys` (`numberKeys`), in these profiles only, newest first. */
  papersCarrying(organizationIds: readonly string[], keys: readonly string[]): Promise<ExpensePaperRead[]>;
  /** Created with a placeholder key; the caller derives the real key from the id and `setKey`s it (as M6). */
  create(input: CreateExpenseReceiptInput, at: Date): Promise<ExpenseReceiptRecord>;
  setKey(organizationId: string, id: string, storageKey: string): Promise<ExpenseReceiptRecord | null>;
  /** Live receipts only; MUT-305: under `uploadedByUserId`, another person's reads null. */
  getById(organizationId: string, id: string, scope?: UploadedRows): Promise<ExpenseReceiptRecord | null>;
  /** READY, live receipts of one expense, oldest first. */
  listByExpense(organizationId: string, expenseId: string): Promise<ExpenseReceiptRecord[]>;
  /**
   * PENDING_UPLOAD → READY. MUT-441 (R10 #5): `read` is the reading state set in the same UPDATE, only when this call
   * makes the receipt READY (PENDING also stamps `readRequestedAt`); absent leaves it as it is (NONE).
   */
  /** MUT-735: with `usage`, the flip to READY records the SCAN (LIBRARY) in the same transaction; a repeat counts nothing. */
  complete(organizationId: string, id: string, at: Date, read?: ReceiptReadRequest, usage?: UsageStamp | null, generation?: string | null): Promise<ExpenseReceiptRecord | null>;
  softDelete(organizationId: string, id: string, at: Date): Promise<ExpenseReceiptRecord | null>;
  /**
   * MUT-441: take the read of one receipt, atomically: a PENDING receipt whose lease is free (never taken, or
   * expired) gets `readLeaseUntil = now + leaseMs` and one more attempt. `busy`: someone holds a live lease; `none`:
   * no such receipt, or it is not PENDING. Any profile (a job, not a person's request); a soft-deleted receipt is
   * claimed with its `deletedAt`. Never bumps `version`, so a person's open edit stays current.
   */
  claimRead(id: string, now: Date, leaseMs: number): Promise<ClaimReadResult>;
  /** MUT-441: give a PENDING receipt's lease back after a failure worth retrying, so the next try may claim at once. */
  releaseRead(id: string): Promise<void>;
  /**
   * MUT-1092: store a receipt's content hash, once: only while it is null (a second hash of the same bytes is a no-op,
   * so a re-read never rewrites it). Never bumps `version` (a person's open edit stays current). True when written.
   */
  setContentHash(id: string, sha256: string): Promise<boolean>;
  /** MUT-1078: stores the fingerprint's parts that are not set yet (a domain or a layout hash already there stays). */
  setFingerprint(id: string, parts: { domain?: string | null; layoutHash?: string | null }): Promise<void>;
  /** MUT-1078: what the profile's latest approved, live receipt (not `exceptId`) with this fingerprint was approved with; null when none. Scoped to the profile. */
  findApprovedByFingerprint(organizationId: string, domain: string, layoutHash: string, exceptId: string): Promise<ApprovedReceiptFields | null>;
  /** MUT-1092: one receipt by id on any profile (a job, not a person's request); a soft-deleted one is returned with its `deletedAt`. */
  getForJob(id: string): Promise<ExpenseReceiptRecord | null>;
  /**
   * MUT-2606: where each of these receipts is now, for the bell's "Receipts read" rows. Any profile: the caller checks the
   * person may see the profile. An unknown or malformed id has no entry.
   */
  forBell(ids: readonly string[]): Promise<BellReceipt[]>;
  /**
   * MUT-1073: which of `hashes` a live receipt of this profile created at or after `since` already has (the emailed
   * duplicate check: the same file forwarded twice files once). Any uploader; any filing status.
   */
  existingContentHashes(organizationId: string, hashes: readonly string[], since: Date): Promise<Set<string>>;
  /**
   * MUT-1363 (epic MUT-1362): which of `organizationIds` hold a live READY receipt with one of `hashes`, for the To review
   * row's "Also in" chip. One query for a whole page. Oldest first (createdAt, id); a hash held in several profiles has
   * one row per profile. Reads another profile's rows: the caller passes only profiles the person owns (`siblings.ts`).
   */
  profilesHoldingHashes(organizationIds: readonly string[], hashes: readonly string[]): Promise<{ organizationId: string; contentSha256: string; createdAt: Date; id: string }[]>;
  /**
   * MUT-1092: live READY receipts with no hash yet, oldest first, after `afterId`, for the backfill script. Any profile.
   */
  listUnhashed(limit: number, afterId?: string): Promise<ExpenseReceiptRecord[]>;
  /**
   * MUT-503 (D6): a read that found no file at `claimedKey` because the receipt moved since (its key is another now):
   * give the lease back and the attempt too, so the move costs no try. False, changing nothing, when the receipt still
   * points at `claimedKey` (the file is really missing) or is no longer PENDING.
   */
  releaseMovedRead(id: string, claimedKey: string): Promise<boolean>;
  /**
   * MUT-441: end the read of a PENDING receipt and free its lease. A DONE with `suggested` writes it (the caller
   * merged it fill-absent onto the record at `expectedVersion`) and bumps `version`, only at that version; any other
   * outcome writes only the state. A deleted or FILED receipt becomes SKIPPED and is given no suggestion (F8: a read
   * that lands after filing writes nothing). `stale`: the version moved (the person edited); merge again onto `record`.
   */
  finishRead(id: string, expectedVersion: number, outcome: FinishReadOutcome): Promise<FinishReadResult>;
  /** MUT-441: PENDING receipts whose lease is free (never taken, or expired), oldest request first: the sweep's work. */
  listPendingForSweep(now: Date, limit: number): Promise<ExpenseReceiptRecord[]>;
  /**
   * MUT-441 (R5): the To-review READY receipts one person uploaded (on one profile, or all), or with no `userId`
   * everyone's (MUT-659's one-off backlog), whose suggestion is missing a field and which were never asked to be read
   * (NONE) become PENDING, requested `now`. Idempotent: a second call finds them PENDING already. Returns the ids it moved.
   */
  markBacklogPending(scope: { userId?: string; organizationId?: string }, now: Date): Promise<string[]>;
  /**
   * MUT-1009: ask for the AI read of one receipt, in one guarded UPDATE: READY, live, To review, unapproved, no OCR read
   * running (not PENDING), and never asked for an AI read before (aiReadStatus NONE). It becomes PENDING requested `now`.
   * Never bumps `version`. Returns the receipt as it is now, or null when it wrote nothing.
   */
  markAiPending(id: string, now: Date): Promise<ExpenseReceiptRecord | null>;
  /** MUT-1009: `claimRead` for the AI read: its own lease (`aiReadLeaseUntil`) and attempts. */
  claimAiRead(id: string, now: Date, leaseMs: number): Promise<ClaimReadResult>;
  /** MUT-1009: give an AI-PENDING receipt's lease back after a failure worth retrying. */
  releaseAiRead(id: string): Promise<void>;
  /**
   * MUT-1009: end the AI read of an AI-PENDING receipt and free its lease. DONE with `suggested` writes it only at
   * `expectedVersion` and bumps `version` (`stale` otherwise: merge again onto `record`). A deleted, filed or approved
   * receipt becomes SKIPPED with nothing written (`skipped`).
   */
  finishAiRead(id: string, expectedVersion: number, outcome: FinishAiReadOutcome): Promise<FinishReadResult>;
  /** MUT-1009: AI-PENDING receipts whose lease is free, oldest request first: the AI sweep's work. */
  listAiPendingForSweep(now: Date, limit: number): Promise<ExpenseReceiptRecord[]>;
  /** MUT-1013: a live receipt this person uploaded, on any profile (the review offer's `readFirst`); null otherwise. */
  getUploadedBy(userId: string, id: string): Promise<ExpenseReceiptRecord | null>;
  /**
   * MUT-1013 (AC10): the AI backfill's candidates: READY, live, To-review, unapproved receipts this person uploaded on
   * or after `since` (any profile) that no read is running for (not PENDING: an OCR read still running hands over to
   * the AI itself). Newest first. The caller keeps those still missing date, total or vendor.
   */
  listAiBackfillCandidates(userId: string, since: Date): Promise<ExpenseReceiptRecord[]>;
  /**
   * MUT-1647: what the reader suggested on the READY, live receipts this person uploaded on or after `since` (any
   * profile, any filing state), newest first, at most `limit`: the Home ask counts those OCR left a gap in.
   */
  uploadedSuggestionsSince(userId: string, since: Date, limit: number): Promise<(ReceiptSuggestion | null)[]>;
  /**
   * MUT-514 (the re-read command): READY, live, To-review, unapproved receipts not being read now (not PENDING) whose
   * suggestion a server reader stamped (`server-ocr-…`), any profile, oldest first. The caller picks the generations.
   */
  listServerReadToReview(): Promise<ExpenseReceiptRecord[]>;
  /**
   * MUT-514: ask for a receipt to be read afresh, in one guarded UPDATE: at `expectedVersion`, while it is still READY,
   * live, To review, unapproved and not PENDING. `suggested` (the caller's, without the server-read fields) replaces
   * the stored one and `version` moves; the read state starts over (PENDING requested `now`, no attempts, no first
   * claim, no lease, no fail reason), so the sweep reads it and an old first claim can't give it up. False, writing
   * nothing, when it changed meanwhile.
   */
  resetForReread(id: string, expectedVersion: number, suggested: ReceiptSuggestion | null, now: Date): Promise<boolean>;
  /**
   * MUT-270: READY, live receipts per expense, the same rule as `listByExpense`. Expenses with none are absent from
   * the map. The caller passes organizations the person belongs to; the expense ids come from those organizations.
   */
  countReadyByExpenseIds(organizationIds: readonly string[], expenseIds: readonly string[]): Promise<Map<string, number>>;
  /**
   * MUT-314: READY, live receipts on these expenses of one profile (the same rule as `listByExpense`), in one query,
   * oldest upload first (createdAt, then id). Metadata only: the bytes are the storage's.
   */
  listReadyByExpenseIds(organizationId: string, expenseIds: readonly string[]): Promise<PeriodReceiptRecord[]>;
  /**
   * MUT-1664: the READY, live receipt each expense shows in the list, in one query: proof of payment first (RECEIPT,
   * TAX_INVOICE_RECEIPT, CARD_SLIP), then any other kind (or unread), a BILL last; within a rank the oldest upload.
   * Expenses with none are absent. `kind` is null for a receipt not read.
   */
  firstReadyByExpenseIds(organizationId: string, expenseIds: readonly string[]): Promise<Map<string, { id: string; kind: ReceiptDocumentKind | null }>>;
  /**
   * MUT-2029: the READY, live receipts filed to these expenses and bills, with their kind (null = not read), in one read,
   * oldest upload first. Each row names its expense or its bill.
   */
  kindsOf(organizationId: string, owners: { expenseIds: readonly string[]; billIds: readonly string[] }): Promise<ReceiptKindRow[]>;
  /**
   * MUT-2069: the READY live receipts filed to the bills these expenses paid (through their bill allocations), one row
   * per expense and receipt, oldest upload first. A bill payment's expense reads its bill's supplier documents.
   */
  billKindsOfExpenses(organizationId: string, expenseIds: readonly string[]): Promise<Array<{ expenseId: string; id: string; kind: ReceiptDocumentKind | null }>>;
  /**
   * MUT-255: READY, live receipts of the profile's library, newest upload first, or by invoice date (MUT-1335). The
   * first page (no cursor) also says how many match. The cursor must come from the same `sort`.
   */
  list(organizationId: string, filter: ReceiptLibraryFilter, page: { limit: number; cursor: ReceiptCursor | null; sort?: ReceiptSort }): Promise<ReceiptPage>;
  /**
   * MUT-1332 (ADR-462): record how a receipt's thumbnail ended, once: only while it is live and has no thumbnail status
   * yet. `key` with READY only. False when it wrote nothing (deleted, or already settled).
   */
  setThumbnail(id: string, outcome: { status: ReceiptThumbnailStatus; key: string | null }, at: Date): Promise<boolean>;
  /** MUT-1332: READY, live receipts scanned CLEAN with no thumbnail status yet, scanned longest ago first (the backfill). */
  listThumbnailBacklog(limit: number): Promise<ExpenseReceiptRecord[]>;
  /** MUT-255: READY, live receipts per filing status (one grouped count). */
  countByFilingStatus(organizationId: string, scope?: UploadedRows): Promise<{ toReview: number; filed: number }>;
  /**
   * MUT-2519: READY, live, To-review receipts (without the ones a person said they don't know) per month of the invoice
   * date, inside the range, and how many have no invoice date yet: the rows `list` gives for `invoiceFrom`/`invoiceTo` and `invoiceNone`.
   */
  toReviewByInvoiceMonth(organizationId: string, range: { from: string; to: string }): Promise<{ months: Map<string, number>; undated: number }>;
  /** MUT-2547: READY, live, To-review receipts a person said they don't know. */
  countUnknown(organizationId: string): Promise<number>;
  /** MUT-2547: "I don't know this one" (`at`), or back to Waiting for you (null). To review and live only, at `expectedVersion`; the version moves. */
  setUnknown(organizationId: string, id: string, expectedVersion: number, at: Date | null): Promise<UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' }>;
  /** MUT-2547: the person said who a To-review receipt is from: the party of its suggestion is replaced (a number or phone only when given) and it is no longer unknown. */
  setParty(organizationId: string, id: string, expectedVersion: number, party: ReceiptParty): Promise<UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' }>;
  /** MUT-255: live PENDING_UPLOAD receipts created at or after `since` (the per-profile upload cap). */
  countPendingSince(organizationId: string, since: Date): Promise<number>;
  /** MUT-818: live receipts still PENDING_UPLOAD created before `before`, oldest first (the daily prune). */
  unfinishedUploadsBefore(before: Date, limit: number): Promise<Array<{ id: string; organizationId: string; storageKey: string }>>;
  /**
   * MUT-818: soft-deletes one such receipt only if it is still PENDING_UPLOAD and live (a completion that landed since
   * the list leaves it alone). True when it changed a row; only then may its bytes go.
   */
  dropUnfinishedUpload(organizationId: string, id: string, at: Date): Promise<boolean>;
  /**
   * MUT-255: set a To-review receipt's suggestion, optimistically. Since MUT-441 (R7) it fills only the fields the
   * stored one lacks (`fillAbsent`). `not_found` also covers a filed receipt's id being absent; a FILED receipt
   * answers `filed`.
   */
  setSuggested(organizationId: string, id: string, expectedVersion: number, suggested: ReceiptSuggestion): Promise<UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' }>;
  /** MUT-970: merge into the person's draft of a To-review receipt, at `expectedVersion`. */
  setDraft(organizationId: string, id: string, expectedVersion: number, draft: ReceiptDraft): Promise<UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' }>;
  /**
   * MUT-1421: the person says what kind of document it is: `documentKindSource` becomes PERSON, the version moves. Only while
   * it is To review and live, at `expectedVersion`; a read never overwrites it afterwards.
   */
  setDocumentKind(organizationId: string, id: string, expectedVersion: number, kind: ReceiptDocumentKind): Promise<UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' }>;
  /**
   * MUT-255 approve, one transaction: lock the receipt; refuse unless it is READY, live and To review; create the
   * expense; then move the receipt to FILED with what was approved (and the request's suggestion, when it carries
   * one, filling only the stored one's absent fields: MUT-441 R7). If that last update matches no row the transaction throws, so no expense is left behind. MUT-307's
   * approval and MUT-312's closed-month check plug in between the lock and the insert.
   */
  fileAsExpense(params: { organizationId: string; receiptId: string; userId: string; expense: CreateExpenseInput; approved: ApprovedReceiptFields; suggested?: ReceiptSuggestion; cheque?: NewCheque }, at: Date): Promise<FileReceiptResult>;
  /**
   * MUT-1219 (AC10): the same, plus `fileWith`'s receipts filed onto the new expense and its finding APPLIED (inverse:
   * unfile each of them), all in one transaction. Every receipt is locked in id order before anything is written; any
   * refusal, or a finding no longer OPEN, writes nothing.
   */
  fileAsExpenseWithPair(params: { organizationId: string; receiptId: string; userId: string; expense: CreateExpenseInput; approved: ApprovedReceiptFields; suggested?: ReceiptSuggestion; cheque?: NewCheque; fileWith: FileWithPair }, at: Date): Promise<FileWithPairResult>;
  /**
   * MUT-389, one transaction: the same receipt lock and refusals as `fileAsExpense`; then lock the expense (live, on
   * this profile) and refuse it once it holds `maxReceipts` READY receipts; then move the receipt to FILED on it. No
   * expense field changes and nothing is approved: `approved` keeps whatever an earlier approval left. A sent
   * suggestion fills the stored one's absent fields (MUT-441 R7), except on a receipt that keeps an earlier approval:
   * that pair stays as approved.
   */
  fileOntoExpense(params: { organizationId: string; receiptId: string; expenseId: string; maxReceipts: number; suggested?: ReceiptSuggestion }): Promise<FileOntoExpenseResult>;
  /**
   * MUT-503, one transaction: the same receipt lock and refusals as `fileAsExpense`; then the receipt belongs to
   * `targetOrganizationId` with its object at `storageKey` (already copied there), and `version` bumps. Its id,
   * upload day, suggestion and reading state stay; an approval left by an unlinked expense is cleared (D2: its
   * category is the old profile's). The read lease is left alone (D6). `previousStorageKey` is the key it had.
   */
  moveToProfile(params: { organizationId: string; receiptId: string; targetOrganizationId: string; storageKey: string }): Promise<MoveReceiptResult>;
  /**
   * MUT-397, one transaction, in this order (the same in every store): lock the expense (live, on this profile), else
   * `expense_not_found`; lock the receipt only if it sits on that expense (live), else `receipt_not_found`; READY
   * already is `already_ready`; refuse once the expense holds `maxReceipts` READY receipts; then mark it READY. The
   * MUT-44 completion goes through here so it and `fileOntoExpense` serialise on the expense and can't overfill it.
   * Lock order for receipts that sit on an expense: expense first, then receipt (as `expenses.softDelete`).
   */
  /**
   * MUT-1328 (ADR-461), one transaction: a READY live receipt (filed or To review) onto `expenseId` (live, this
   * profile), or back to To review for null. Lock order as `expenses.softDelete`: the organization row (the month
   * close: PeriodClosed when the receipt's current expense or the target is in a closed month), the expenses in id
   * order, then the receipt; refuses once the target holds `maxReceipts` READY receipts. The receipt keeps its id,
   * file, suggestion and approval; `version` bumps when it moves.
   */
  refile(params: { organizationId: string; receiptId: string; expenseId: string | null; maxReceipts: number }): Promise<RefileReceiptResult>;
  /** MUT-735: with `usage`, a `completed` flip records the SCAN (EXPENSE) in the same transaction. */
  completeOnExpense(params: { organizationId: string; expenseId: string; receiptId: string; maxReceipts: number; usage?: UsageStamp | null; generation?: string | null }, at: Date): Promise<CompleteOnExpenseResult>;
  /** MUT-255 operator figure, across every profile: receipts approved in `[from, to)`. Counts only. */
  editRates(range: { from: Date; to: Date }): Promise<ReceiptEditRates>;
}

// ---- MUT-270: the entries feed ----------------------------------------------

/**
 * One row of the feed, before serialization. Receivables are ADJUSTMENT ("Owed" a person recorded) only; payments
 * leave out capture undos. Ordered by (createdAt, id) descending across kinds.
 */
export type EntryRow =
  | { kind: 'expense'; record: ExpenseRecord }
  | { kind: 'payment'; record: PaymentRecord }
  | { kind: 'receivable'; record: ReceivableRecord }
  | { kind: 'conversion'; record: ConversionRecord };

/**
 * MUT-390: the feed's two orders. `createdAt` (the default) is newest logged first, (createdAt, id) descending.
 * `occurredOn` is newest money day first (each kind's own money date, `moneyDateOf`), then (createdAt, id) descending.
 */
export type FeedOrder = 'createdAt' | 'occurredOn';

/** Keyset cursor of the `occurredOn` order. */
export interface MoneyDateCursor extends PageCursor {
  occurredOn: IsoDate;
}

/**
 * One feed page to read. The route allows each filter only with the order whose index bounds it (MUT-390 D5):
 * `occurredFrom` with `occurredOn`; `loggedSince` with `createdAt`; `occurredBefore` with `occurredOn`, or with
 * `createdAt` together with `loggedSince`. A `MoneyDateCursor` goes with `occurredOn` only.
 */
export interface FeedPageRequest {
  limit: number;
  order?: FeedOrder;
  cursor: PageCursor | MoneyDateCursor | null;
  /** Money date on or after. */
  occurredFrom?: IsoDate;
  /** Money date before. */
  occurredBefore?: IsoDate;
  /** Logged at or after. */
  loggedSince?: Date;
  /** MUT-560: only these kinds (all four when absent); the others' branches are never read. */
  kinds?: ReadonlyArray<EntryRow['kind']>;
  /** Only expenses with a READY receipt (ExpenseFilter `withReceipt`); the other kinds are unaffected. An accountant's feed. */
  expensesWithReceipt?: boolean;
  /**
   * MUT-305 (§2.5): on these profiles (where the person is a firm SUBMITTER), only expenses `userId` created, and no
   * other kind. Every other profile in the list is read as usual.
   */
  ownExpensesOnly?: { organizationIds: readonly string[]; userId: string };
}

export interface FeedPage<T> {
  items: T[];
  nextCursor: PageCursor | MoneyDateCursor | null;
}

export interface EntriesRepository {
  /**
   * In `page.order` (createdAt when absent), strictly after `page.cursor`, within its filters. Trusts
   * `organizationIds`: the route resolves them from the person's memberships. Never lazy-posts (MUT-270 D2): a read
   * here never writes.
   */
  list(organizationIds: readonly string[], page: FeedPageRequest): Promise<FeedPage<EntryRow>>;
  /**
   * MUT-339 (ADR-177): the distinct days, in `timezone`, on which the organization logged an entry since `since`,
   * newest first. "Logged" is `createdAt`; live rows by the feed's own rules (an expense not deleted, a payment not
   * undone, an Owed not deleted), so a streak day is a day that shows in Recent. Conversions don't count.
   */
  loggedDays(organizationId: string, since: Date, timezone: string): Promise<IsoDate[]>;
  /**
   * MUT-270 review (D2), MUT-85 (D4): for each POSTED payment whose live allocations all go to Owed (ADJUSTMENT)
   * receivables, those receivables' ids (oldest allocation first, then by id): the Owed it paid toward, which a settle (one) or a lump sum
   * (several) is. Judged by shape, not by which route made it. Other payments are absent. Same trust in
   * `organizationIds` as `list`.
   */
  settledOwedIds(organizationIds: readonly string[], paymentIds: readonly string[]): Promise<Map<string, string[]>>;
  /**
   * MUT-575 (ADR-249): an accountant's client-list stats, two queries whatever the number of windows. Per window: the
   * live expenses with a READY receipt (what an accountant sees of a profile) and received payments (the feed's own rules: not deleted, not a capture undo) whose money date is
   * in [from, before), and the newest `createdAt` of any such expense or received payment. Owed entries and
   * conversions never count. Every window's organization is in the answer (0 and null when nothing).
   */
  clientActivity(windows: readonly ClientActivityWindow[]): Promise<Map<string, ClientActivity>>;
  /**
   * MUT-762 (desk v2): per profile, what arrived after `after` (a money date, exclusive; null = from the start), in a
   * fixed number of queries. `receipts`: live expenses with a READY, live receipt. `cantClaim`: of those, the ones
   * `allocationNumberRequired` flags on a `firm` profile with no number. `invoices`: live receivables, any origin, by
   * postingDate, plus received payments that settle none, by receivedOn (a settling payment counts with its owed).
   * Every window's organization is in the answer.
   */
  clientDeskCounts(windows: readonly ClientDeskWindow[]): Promise<Map<string, ClientDeskCounts>>;
}

/** MUT-762: one client's cutoff: the end of its last filed VAT period, and whether it has firm features. */
export interface ClientDeskWindow {
  organizationId: string;
  after: IsoDate | null;
  firm: boolean;
}

export interface ClientDeskCounts {
  invoices: number;
  receipts: number;
  cantClaim: number;
  /** MUT-1662: owed items written off after the cutoff while an issued tax invoice stands for them (the accountant handles the VAT). */
  writtenOffInvoiced: number;
}

/** MUT-575: one client's month, as money dates in the profile's own calendar. */
export interface ClientActivityWindow {
  organizationId: string;
  from: IsoDate;
  before: IsoDate;
}

export interface ClientActivity {
  entriesThisMonth: number;
  lastActivityAt: Date | null;
}

// ---- MUT-325: the records-file export ---------------------------------------

/**
 * Each profile-owned snapshot field (`LocalSnapshotMaps`, memory.ts) and the record it holds. The person-level
 * fields (`orgs`, `ints`, `people`, `members`, `inbox`) are not here: the export builds or omits those itself. Nor
 * is `files`: Malafat's documents stay with Malafat (ADR-097 §7: local profiles have none; ADR-156).
 */
export interface ProfileExportRecords {
  custs: CustomerRecord;
  projs: ProjectRecord;
  refs: ExternalReferenceRecord;
  rates: VatRateRecord;
  agrs: AgreementRecord;
  insts: InstallmentRecord;
  charges: RetainerChargeRecord;
  recs: ReceivableRecord;
  supps: SupplementRecord;
  versions: RetainerVersionRecord;
  pays: PaymentRecord;
  /** MUT-444 (R14, TD-287): live rows only, without the server-only `releasedAt`. */
  allocs: Omit<AllocationRecord, 'releasedAt' | 'clientRequestKey'>;
  credits: CreditRecord;
  /** The last payment number used in a year; keyed `${organizationId}:${year}`. */
  counters: number;
  props: FeeProposalRecord;
  exps: ExpenseRecord;
  expCats: ExpenseCategoryRecord;
  expReceipts: ExpenseReceiptRecord;
  convs: ConversionRecord;
  expGroups: ExpenseGroupRecord;
  /** Keyed `${groupId}:${expenseId}`. */
  groupMarks: ExpenseGroupOverrideRecord;
  /** MUT-1456 (format 46): which project each group became; keyed by group id. */
  groupProjects: GroupProjectRecord;
  /** MUT-254: vendors and their names (both, so a restored store keeps one vendor per name). */
  vendors: VendorRecord;
  vendorNames: VendorNameRecord;
  /** MUT-643: refunds with their sources, so a restored ledger's statement still balances. */
  refunds: RefundRecord;
  /** MUT-1472 (format 31): the profile's cards and bank accounts, archived ones too, so the file's `paymentAccountId` links resolve. */
  paymentAccounts: PaymentAccountRecord;
  /** MUT-1443 (format 34): cheques with their states, so a restored ledger keeps what is to clear and what bounced. */
  cheques: ChequeRecord;
  /** MUT-1515 (format 47): budgets, their lines and each line's history; the financial-year start, keyed by organization id. */
  budgets: BudgetRecord;
  budgetLines: BudgetLineRecord;
  budgetLineChanges: BudgetLineChangeRecord;
  budgetSettings: { organizationId: string; fiscalYearStartMonth: number };
  /** MUT-2456 (format 48): goals and the money set aside for them. */
  savingsGoals: SavingsGoalRecord;
  savingsGoalEntries: SavingsGoalEntryRecord;
  /** MUT-2462 (format 51): what comes in and goes out regularly. What was put away is not in the file. */
  regularItems: RegularItemRecord;
  /** MUT-2622 (format 53): the months the person answered. */
  regularMonths: RegularMonthRecord;
  /**
   * MUT-2452 (format 49): a business's file has what its owners took (never a note written on You); a person's You has what
   * they took from every business.
   */
  ownWithdrawals: OwnWithdrawalRecord;
}

export type ProfileExportField = keyof ProfileExportRecords;

/** One page of a field: `[key, record]` exactly as `MemoryLedgerStore` keys that map, ascending by key. */
export interface ExportPage<T> {
  entries: Array<[string, T]>;
  /** Pass back as `afterKey` for the next page; null on the last one. */
  nextKey: string | null;
}

/**
 * MUT-325: a profile's rows for "Download my records", read in key order a page at a time so an export never holds
 * a whole profile. Every row, soft-deleted ones included, exactly as stored: the file is the store, not a view of it.
 * Trusts its ids: the route resolves the profile from the session's membership.
 */
export interface RecordsExportRepository {
  profilePage<F extends ProfileExportField>(organizationId: string, field: F, afterKey: string | null, limit: number): Promise<ExportPage<ProfileExportRecords[F]>>;
  /** The person's unsorted inbox (MUT-66), which belongs to no profile. */
  inboxPage(userId: string, afterKey: string | null, limit: number): Promise<ExportPage<InboxEntryRecord>>;
  /** A READY, undeleted receipt of this profile, with its scan state (MUT-56: only a CLEAN one leaves): the only files the export hands out bytes for. */
  findExportableReceipt(organizationId: string, id: string): Promise<{ storageKey: string; mimeType: string; sizeBytes: number; objectGeneration?: string | null; scanStatus?: ScanStatus } | null>;
  /**
   * MUT-908: the pages of one export, read from one consistent snapshot (Postgres: a read-only REPEATABLE READ
   * transaction held until `close`), so a payment recorded mid-export never lands without its allocations. One pooled
   * connection per open snapshot; `close` must run when the export ends, however it ends.
   */
  snapshot(): Promise<RecordsExportSnapshot>;
}

export interface RecordsExportSnapshot {
  pages: Pick<RecordsExportRepository, 'profilePage' | 'inboxPage'>;
  close(): Promise<void>;
}

// ---- MUT-66: the unsorted inbox ---------------------------------------------

/**
 * Which of the two filing routes an entry is destined for. Coarser than
 * MUT-65's `received | owed`: that finer choice needs a client (or its
 * deliberate absence) in the picture, and an unsorted entry never carries one,
 * so it is made at filing time, not at capture.
 */
export type InboxEntryKind = 'INCOME' | 'EXPENSE';

/**
 * One unsorted capture: an amount the person knows happened, before they have
 * decided which profile it belongs to. The only user-owned row in the ledger —
 * there is no `organizationId` here, and that absence is load-bearing (see
 * `InboxEntryRepository`).
 */
export interface InboxEntryRecord {
  id: string;
  userId: string;
  kind: InboxEntryKind;
  amountMinor: bigint;
  currency: string;
  /** As the capturing device understood it; validated against a profile's timezone only at filing time. */
  occurredOn: IsoDate;
  note: string | null;
  /** Persisted, not just audit metadata: an entry can sit unfiled, and the UI keeps showing how it arrived. */
  captureSource: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateInboxEntryInput {
  userId: string;
  kind: InboxEntryKind;
  amountMinor: bigint;
  currency: string;
  occurredOn: IsoDate;
  note: string | null;
  captureSource: string | null;
}

/**
 * Absent key = unchanged; null clears an optional field. `kind` is deliberately
 * absent: it is fixed at create, the same convention `Expense.currency` uses —
 * an entry captured as money-out does not become money-in by an edit.
 */
export type UpdateInboxEntryPatch = Partial<Pick<CreateInboxEntryInput, 'amountMinor' | 'currency' | 'occurredOn' | 'note' | 'captureSource'>>;

/** Inbox page newest first: (createdAt, id) descending. */
export interface InboxEntryCursor {
  createdAt: Date;
  id: string;
}

export interface InboxEntryPage {
  items: InboxEntryRecord[];
  nextCursor: InboxEntryCursor | null;
}

/** The financial row a filing creates: MUT-65's two income shapes, already validated by the route. */
export type IncomeWriteInput = { kind: 'received'; payment: CreatePaymentInput } | { kind: 'owed'; receivable: CreateAdjustmentReceivableInput };

export type IncomeWriteResult = { kind: 'received'; payment: PaymentRecord; allocations: AllocationRecord[] } | { kind: 'owed'; receivable: ReceivableRecord };

/**
 * The unsorted inbox (MUT-66). Every method is scoped by `userId` — never by
 * `organizationId` — so a cross-user read is impossible by construction, the
 * same guarantee ADR-025 point 2 gives the organization-scoped ledger, one
 * ownership axis over.
 *
 * The two `file*` methods are the only cross-repository transactions in this
 * store: they create the real record and delete the entry together, so the
 * ticket's "on success the entry is gone; on failure it stays untouched" holds
 * at the data layer, not merely by the order the route does things. All
 * destination-side validation (writability, link resolution, future dates)
 * happens in the route, before either is ever called.
 */
/**
 * MUT-437 (review D15): runs `fn` while holding this person's agent-write lock, so two parallel agent calls cannot both
 * pass the look-alike check and both write. Postgres: a transaction-scoped advisory lock (holds one pooled connection
 * for the run); memory: a per-person promise chain. `fn` uses the store as usual, not a transaction client.
 */
export interface AgentWriteLock {
  run<T>(userId: string, fn: () => Promise<T>): Promise<T>;
}

export interface InboxEntryRepository {
  create(input: CreateInboxEntryInput, at: Date): Promise<InboxEntryRecord>;
  getById(userId: string, id: string): Promise<InboxEntryRecord | null>;
  list(userId: string, page: { limit: number; cursor: InboxEntryCursor | null }): Promise<InboxEntryPage>;
  update(userId: string, id: string, expectedVersion: number, patch: UpdateInboxEntryPatch, at: Date): Promise<UpdateResult<InboxEntryRecord>>;
  /** Hard delete. False for an id this user never had, or already deleted — the two are never distinguished. */
  delete(userId: string, id: string): Promise<boolean>;
  /** One indexed COUNT(*), for the operator's per-user support figure. Never a list. */
  countByUser(userId: string): Promise<number>;
  /**
   * MUT-437 (TD-258): this person's EXPENSE captures dated in `[from, to]` with this currency and amount, at most
   * `limit` (`truncated` when there were more). The look-alike candidates; indexed on (userId, occurredOn).
   */
  listMatchCandidates(userId: string, filter: { from: IsoDate; to: IsoDate; currency: string; amountMinor: bigint }, limit: number): Promise<{ items: InboxEntryRecord[]; truncated: boolean }>;
  /**
   * Atomic: creates the expense and deletes this entry in one transaction.
   * `not_found` covers an unknown id, another user's, the wrong kind, or one
   * already filed — never distinguished, the same non-leaking convention the
   * rest of the API uses.
   */
  fileAsExpense(params: { userId: string; inboxEntryId: string; kind: InboxEntryKind; expense: CreateExpenseInput }, at: Date): Promise<{ kind: 'filed'; expense: ExpenseRecord } | { kind: 'not_found' }>;
  /** The same shape for the Payment (received) or adjustment Receivable (owed) write. */
  fileAsIncome(params: { userId: string; inboxEntryId: string; kind: InboxEntryKind; write: IncomeWriteInput }, at: Date): Promise<{ kind: 'filed'; result: IncomeWriteResult } | { kind: 'not_found' }>;
}

// ---- MUT-568 (ADR-260): the issuing core -------------------------------------------------------------------------

export interface IssuerDetailsInput {
  legalName: string;
  vatId: string;
  /** MUT-742: how `vatId` is read (the jurisdiction pack's `taxId.scheme`). */
  vatIdScheme: string;
  /** MUT-740 (ADR-287 D1): ISO 3166-1 alpha-2, the country whose invoicing rules the profile follows. Locked after the first document. */
  country: string;
  dealerType: DealerType;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  /** V1-a: the default for new documents. */
  pricesIncludeVat: boolean;
  /** MUT-2419 (ADR-785): the tax a business with no country layer charges; both null = none. Absent on a save keeps what is stored. */
  taxName?: string | null;
  taxRateBasisPoints?: number | null;
  /** MUT-646: the defaults step. BLACK | BLUE. */
  ink: string;
  /** A key in issuing/pdf/styles. */
  documentStyle: string;
  /** he | ar | en. */
  defaultLanguage: string;
  paymentTermsDays: number | null;
  bankDetails: string | null;
  footerNote: string | null;
  /** MUT-648: offer to issue a document after saving income. */
  offerAfterSave: boolean;
  /** MUT-660: the documents a client with no preference is due. */
  defaultDocumentsPreference: DocumentsPreference;
  /** MUT-1621: after issuing, clients offer the Send drawer. */
  offerSendAfterIssue: boolean;
  /** MUT-1633 (ADR-495): a key in issuing/types ACCENTS; null = the style's default (blue while `ink` is BLUE). */
  accent: string | null;
  /** MUT-1633: print a line to sign by hand. */
  signLine: boolean;
  /** MUT-1633: printed under the signature image. */
  signerName: string | null;
}

export interface IssuerDetailsRecord extends IssuerDetailsInput {
  organizationId: string;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** MUT-646: where a profile stands in the invoicing setup (no row = nothing done yet). */
export interface IssuingSetupRecord {
  organizationId: string;
  logoId: string | null;
  /** MUT-1633: the current signature image (an issuer_sign_images row of kind signature). */
  signatureId: string | null;
  /** MUT-1633: the current stamp image (kind stamp). */
  stampId: string | null;
  numberingAnsweredAt: Date | null;
  introSeenAt: Date | null;
  defaultsSavedAt: Date | null;
}

export type IssuingSetupMark = 'numberingAnsweredAt' | 'introSeenAt' | 'defaultsSavedAt';

// ---- MUT-1740 (ADR-513 d5): Malafat's brand pack, as MTB3A keeps it ---------------------------------------------

export type BrandLocale = 'ar' | 'he' | 'en';

/** The firm's branding as Malafat last pushed it; issued documents snapshot it (ADR-260). */
export interface BrandPackRecord {
  organizationId: string;
  /** Malafat's `updatedAt` for the pack; an older push is ignored. */
  version: Date;
  firmName: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  /** The disclaimer, printed as the footer (at most 300 characters; a longer one is kept out, `footerTooLong`). */
  footerNote: string | null;
  footerTooLong: boolean;
  /** MTB3A's style for Malafat's letterhead style; null = keep the profile's own. */
  documentStyle: string | null;
  signatoryName: string | null;
  /** Malafat's link templates for "Fix in Malafat": `{tab}` and `{field}` are filled in. */
  links: FixLinkTemplates;
  locales: Array<{ locale: BrandLocale; firmName: string | null; address: string | null }>;
  updatedAt: Date;
}

export interface BrandPackRepository {
  get(organizationId: string): Promise<BrandPackRecord | null>;
  /**
   * MUT-1883: the import script's last step (`import-brand-pack.ts --apply`): the pack and its locales are deleted, so
   * the documents print the profile's own branding and portal branding writes open (no more BRAND_IMPORT_PENDING).
   * The push that wrote packs is retired (410 BRAND_PACK_RETIRED); nothing creates one any more.
   */
  remove(organizationId: string): Promise<boolean>;
}

// ---- MUT-1883 (ADR-542): the business profile's brand, beyond the issuer details and the invoicing setup -------------

export type BrandPageSize = 'A4' | 'LETTER';
export type BrandHeadingScale = 'COMPACT' | 'STANDARD' | 'FORMAL';

/** D3: the business's page layout (Malafat's defaults until an owner saves one, MUT-2298). Margins in cm (physical), sizes in pt. */
export interface BrandPageLayout {
  pageSize: BrandPageSize;
  marginTop: number;
  marginBottom: number;
  marginLeft: number;
  marginRight: number;
  bodyFont: string;
  headingFont: string;
  baseFontSize: number;
  lineHeight: number;
  headingScale: BrandHeadingScale;
}

export interface BrandSocialLinks {
  linkedin: string | null;
  instagram: string | null;
  facebook: string | null;
  x: string | null;
}

export interface BusinessBrandLocaleRecord {
  locale: BrandLocale;
  firmName: string | null;
  address: string | null;
  tagline: string | null;
}

/** One business profile's brand as stored; a profile without a row reads the defaults (`version` 0). */
export interface BusinessBrandRecord {
  organizationId: string;
  /** `#rrggbb`; null = the letterhead's accent. */
  brandColor: string | null;
  documentLanguages: BrandLocale[];
  socialLinks: BrandSocialLinks;
  replyToEmail: string | null;
  disclaimer: string | null;
  pageLayout: BrandPageLayout;
  /** MUT-2298 (ADR-700 d1): an owner saved the layout; false (never saved, or reset) = MTB3A prints each style's own layout. */
  pageLayoutCustomised: boolean;
  locales: BusinessBrandLocaleRecord[];
  version: number;
  updatedAt: Date | null;
}

export type BusinessBrandInput = Omit<BusinessBrandRecord, 'version' | 'updatedAt'>;

/** MUT-2861: the names a business filled in per language; a language left out has none. */
export type BusinessNames = Partial<Record<BrandLocale, string>>;

export interface BusinessBrandRepository {
  /** MUT-2861: of these businesses, those with a name in some language. Anyone who belongs to a business reads them. */
  names(organizationIds: readonly string[]): Promise<Map<string, BusinessNames>>;
  get(organizationId: string): Promise<BusinessBrandRecord | null>;
  /**
   * Writes the whole brand (the route merged the patch) when `expectedVersion` is the stored one (0 = no row yet), its
   * locales replaced, the audit rows written with it; the version moves by one. The business identity version moves in
   * the same transaction and each connected partner app gets `business_identity.changed` (ADR-557 d4, d5).
   */
  save(input: { brand: BusinessBrandInput; expectedVersion: number; at: Date; audit: AuditEventInput[] }): Promise<{ kind: 'saved'; record: BusinessBrandRecord } | { kind: 'stale'; version: number }>;
  /**
   * A brand field kept elsewhere changed (the issuer's contacts or letterhead, the logo, the signature, the stamp): the
   * business identity version moves and each connected partner app gets `business_identity.changed`. Returns the version.
   */
  changed(organizationId: string, at: Date): Promise<number>;
}

export interface IssuerLogoRecord {
  id: string;
  organizationId: string;
  contentType: 'image/png' | 'image/jpeg';
  bytes: Uint8Array;
  sha256: string;
  createdAt: Date;
}

/** MUT-1633: a signature or stamp image, kept unchanged like a logo. */
export interface IssuerSignImageRecord extends IssuerLogoRecord {
  kind: SignImageKind;
}

/** MUT-641 (ADR-265): an issued document's signed original ("מקור"), kept once and handed out as is. */
export interface IssuedOriginalPdfRecord {
  documentId: string;
  organizationId: string;
  /** The produced copy that received it (review): the original goes out on exactly one copy. */
  copyIndex: number;
  bytes: Uint8Array;
  /** The SHA-256 of `bytes` (hex). */
  sha256: string;
  createdAt: Date;
}

/** MUT-571: a profile's connection to the Tax Authority. The tokens are sealed (AES-256-GCM); the store never opens them. */
export interface TaxAuthorityConnectionRecord {
  organizationId: string;
  environment: string;
  accessTokenSealed: string;
  accessExpiresAt: Date;
  refreshTokenSealed: string | null;
  /** The consent ends here (90 days after it was given); a reconnect is needed after. */
  refreshExpiresAt: Date | null;
  connectedByUserId: string;
  connectedAt: Date;
  version: number;
}

/** MUT-1321: one send of a period's unified-structure files to the Tax Authority. Metadata only: no file bytes, no signed link, no token. */
export interface UniformFileTransmissionRecord {
  id: string;
  organizationId: string;
  rangeFrom: string;
  rangeTo: string;
  /** The Tax Authority's id for the batch. */
  uniqueId: string;
  iniFileUniqueId: string;
  bkmFileUniqueId: string;
  /** Uploaded | Approved | Rejected; null while the Tax Authority has not answered. */
  iniStatus: string | null;
  bkmStatus: string | null;
  /** The reason a file was rejected, from the Tax Authority. */
  description: string | null;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

/** MUT-647: the entry an invoice issued elsewhere belongs to: an Owed (receivable) or a Received (payment). */
export type ExternalEntryKind = 'OWED' | 'RECEIVED';

/** The READY INVOICE attachment an external invoice's file becomes (written with the link, in one transaction). */
export interface ExternalInvoiceFileInput {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  customerId: string | null;
  paymentId: string | null;
  requestId: string | null;
}

/**
 * MUT-507 (ADR-448): what an external invoice is. Null on rows from before (and MUT-647's attach): read by entry kind,
 * OWED a tax invoice and RECEIVED an invoice-receipt.
 */
export const EXTERNAL_INVOICE_DOC_TYPES = ['TAX_INVOICE', 'INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'DAILY_SUMMARY'] as const;
export type ExternalInvoiceDocType = (typeof EXTERNAL_INVOICE_DOC_TYPES)[number];

export interface ExternalInvoiceRecord {
  id: string;
  organizationId: string;
  entryKind: ExternalEntryKind;
  entryId: string;
  attachmentId: string;
  number: string;
  documentDate: string;
  createdByUserId: string;
  createdAt: Date;
  removedAt: Date | null;
  /** MUT-507: one of several originals behind one entry (a daily total); one live whole row per entry, any number of parts. */
  part: boolean;
  docType: ExternalInvoiceDocType | null;
}

/** MUT-647's attach input; MUT-507 adds `part` and `docType` (absent: a whole invoice, typed by its entry kind). */
export type AttachExternalInvoiceInput = Omit<ExternalInvoiceRecord, 'id' | 'removedAt' | 'part' | 'docType'> & { part?: boolean; docType?: ExternalInvoiceDocType | null };

export interface IssuedDocumentCounterRecord {
  organizationId: string;
  docType: IssuedDocType;
  /** The first number of this type (D3). */
  start: number;
  /** The number the next document takes. */
  next: number;
}

export interface IssuedDocumentLineRecord {
  index: number;
  description: string;
  kind: string;
  quantityMilli: bigint;
  unitPriceMinor: bigint;
  discountMinor: bigint;
  netMinor: bigint;
  pricesIncludeVat: boolean;
  vatRateBasisPoints: number;
  vatMinor: bigint;
  /** MUT-667 (ADR-544): the line's net in the base currency on a foreign-currency document; null (or absent) otherwise. */
  netBaseMinor?: bigint | null;
  /** MUT-2143 (ADR-639): a delivery-note line's unit of measure as typed; null (or absent) on every other line. */
  unit?: string | null;
}

export interface IssuedPaymentDetails {
  method: PaymentMethod;
  reference: string | null;
  receivedOn: IsoDate;
  /**
   * MUT-1443 (ADR-493, §5(ב)): a cheque's details as the document prints them and the uniform file writes them
   * (1307–1311). Present only on a CHEQUE payment line; absent on every document issued before.
   */
  cheque?: IssuedCheque;
  /** MUT-1273: what the terminal's slip says about a card payment. Never a card number. Present only with CARD. */
  card?: IssuedCardDetails;
}

export const CARD_ACQUIRERS = ['ISRACARD', 'CAL', 'DINERS', 'AMEX', 'MAX', 'OTHER'] as const;
/** In the order of the uniform file's D120 1315 codes: 1 regular, 2 instalments, 3 credit, 4 deferred, 5 other. */
export const CARD_DEAL_TYPES = ['REGULAR', 'INSTALLMENTS', 'CREDIT', 'DEFERRED', 'OTHER'] as const;

export interface IssuedCardDetails {
  last4?: string | undefined;
  acquirer?: (typeof CARD_ACQUIRERS)[number] | undefined;
  dealType?: (typeof CARD_DEAL_TYPES)[number] | undefined;
  installments?: number | undefined;
  approvalCode?: string | undefined;
}

/** MUT-1443: what a receipt prints of a cheque. */
export interface IssuedCheque {
  number: string;
  bankCode: string;
  branch: string;
  account: string;
  maturityOn: IsoDate;
}

/**
 * MUT-1481 (ADR-534): one line of how a receipt (400) or invoice-receipt (320) was paid. The lines add up to the
 * document's gross; each is one Payment (`paymentId`). Change on cash (`tenderedMinor` − `amountMinor`) is printed and
 * returned, never money in. Documents issued before read back one line built from `paymentDetails`.
 */
export interface IssuedPaymentLine {
  index: number;
  method: PaymentMethod;
  amountMinor: bigint;
  receivedOn: IsoDate;
  reference: string | null;
  cheque: IssuedCheque | null;
  /** MUT-1273: a card's last 4 digits, never the full number, and its issuer. */
  cardLast4: string | null;
  cardIssuer: string | null;
  /** CASH only: what was handed over (≥ amountMinor). */
  tenderedMinor: bigint | null;
  /** The Payment the line created or took over; null on a line written before it was known. */
  paymentId: string | null;
  chequeId: string | null;
}

/** What the route hands the store per line; a bundle's lines name the Payment (and cheque) they take over. */
export type IssuedPaymentLineInput = Omit<IssuedPaymentLine, 'index' | 'paymentId' | 'chequeId'> & { paymentId?: string | null; chequeId?: string | null };

/** MUT-1184: one row of the digital-document consent log. Never updated or deleted. */
export interface DigitalConsentRecord {
  id: string;
  organizationId: string;
  customerId: string | null;
  contactKind: ConsentContactKind;
  contact: string;
  state: ConsentState;
  givenAt: Date;
  recordedAt: Date;
  method: 'ELECTRONIC' | 'WRITTEN';
  wordingVersion: string;
  source: string;
  recordedByUserId: string | null;
  requestKey: string;
}
export type DigitalConsentInput = Omit<DigitalConsentRecord, 'id' | 'organizationId' | 'recordedAt'>;
export interface SendCopyInput {
  producedByUserId: string;
  requestKey: string | null;
  contactKind: ConsentContactKind;
  /** The normalized recipient. */
  recipient: string;
  /** Written with the copy when the contact has no GIVEN consent yet. */
  consent: DigitalConsentInput | null;
}
/** `replayed`: the same request key came again, so this copy already existed. */
export type SendCopyResult = { kind: 'recorded'; copyIndex: number; consentId: string; replayed: boolean } | { kind: 'consent_required' };

/** MUT-1435: where an emailed SEND copy stands. SENT = the provider accepted it; DELIVERED and BOUNCED come from its webhook. */
export type DeliveryRowState = 'PENDING' | 'SENT' | 'DELIVERED' | 'BOUNCED' | 'FAILED';
export interface IssuedDeliveryRecord {
  documentId: string;
  copyIndex: number;
  organizationId: string;
  state: DeliveryRowState;
  providerMessageId: string | null;
  /** How many times it was sent; a retry after FAILED sends again. */
  attempts: number;
  updatedAt: Date;
}

export interface IssuedDocumentRecord {
  id: string;
  organizationId: string;
  docType: IssuedDocType;
  number: number;
  documentDate: IsoDate;
  issuedAt: Date;
  currency: string;
  subtotalMinor: bigint;
  discountMinor: bigint;
  netMinor: bigint;
  vatRateBasisPoints: number;
  vatMinor: bigint;
  grossMinor: bigint;
  pricesIncludeVat: boolean;
  issuer: JsonObject;
  customerId: string | null;
  customer: JsonObject;
  language: string;
  style: string;
  ink: string;
  notes: string | null;
  /** A credit note's tax invoice, or the tax invoice a receipt pays. */
  originalId: string | null;
  /** 320/400: line 0 of `paymentLines`, kept for older readers (MUT-1481: deprecated). */
  paymentDetails: IssuedPaymentDetails | null;
  /** MUT-1481 (ADR-534): how a 320/400 was paid, one line per Payment; empty on other types. */
  paymentLines: IssuedPaymentLine[];
  /** MUT-1322 (ADR-705): a 320/400's withholding tax; its lines hold gross − withheld. Absent = 0 (records before it). */
  withheldMinor?: bigint;
  /** MUT-1322: the percent chosen, in basis points; absent or null = none, or an amount was given. */
  withholdingRateBp?: number | null;
  allocationNumber: string | null;
  /** MUT-711 (ADR-273): requested by MTB3A or entered by the business; null with no number. */
  allocationSource: AllocationSource | null;
  receivableId: string | null;
  paymentId: string | null;
  /** MUT-85 (ADR-372): a lump sum's per-entry document: the Owed whose share of `paymentId` it covers; null otherwise. */
  shareReceivableId: string | null;
  creditId: string | null;
  /** MUT-643: a credit note whose paid part went back to the client. */
  refundId: string | null;
  /** MUT-725 (ADR-513 d4): the matter (project) the document is for; null when none, and before the column. */
  projectId: string | null;
  coreVersion: string;
  /** MUT-742 (ADR-287): the country whose pack this was issued under, and that pack's version. Documents before it read IL and 1.0.0. */
  jurisdiction: string;
  jurisdictionPackVersion: string;
  createdByUserId: string;
  requestKey: string;
  /** MUT-1607: the due date the document prints (tax invoice, payment request); null when none, and before the column. */
  dueDate: IsoDate | null;
  /** MUT-1975 (ADR-627): until when a quote stands; set on a quote and only on a quote (absent on records from before). */
  validUntil?: IsoDate | null;
  /** MUT-2545 (ADR-764): the quote this round replaces, the first of its chain, and its place (2, 3, …); absent or null = round 1, or not a quote. */
  quoteReplacesId?: string | null;
  quoteRootId?: string | null;
  quoteRound?: number | null;
  /** MUT-2143 (ADR-639): HH:mm, when a delivery note's goods left; null (or absent) otherwise. */
  exitTime?: string | null;
  /** MUT-2056: the customer's own order (PO) number; null (or absent) when none. */
  customerOrderRef?: string | null;
  /** MUT-2017 (ADR-673): issued with an iQR on its PDF; decided at issue and never changed (false before it and when ISSUED_IQR is off). */
  hasIqr?: boolean;
  /** MUT-1176: the partner device that issued it; null (or absent) for a person's. */
  device?: IssuingDeviceSnapshot | null;
  lines: IssuedDocumentLineRecord[];
  /**
   * MUT-667 (ADR-544): a foreign-currency document's shekel (base) equivalent, frozen at issue; null (or absent) on a
   * base-currency document and every document before. Read the legal figures through `legalAmountsOf`.
   */
  baseCurrency?: string | null;
  /** Base per 1 unit of `currency`, canonical 8-decimal string. */
  fxRate?: string | null;
  fxRateDate?: IsoDate | null;
  /** BOI (the pack's official rate) | ISSUER (the person's own). */
  fxRateSource?: string | null;
  /** The person set their own rate: the rate proposed to them, its source and date (null when none was available). */
  fxRateProposed?: string | null;
  fxRateProposedSource?: string | null;
  fxRateProposedDate?: IsoDate | null;
  netBaseMinor?: bigint | null;
  vatBaseMinor?: bigint | null;
  grossBaseMinor?: bigint | null;
  /** MUT-667/MUT-1866: STANDARD | ZERO_RATED_EXPORT; null = standard (documents before). */
  vatTreatment?: string | null;
}

/** MUT-643 (D5): what happens to the part of a credit note the client already paid. */
export type CreditPaidPart = { mode: 'KEEP' } | { mode: 'REFUND'; refundedOn: IsoDate; method: PaymentMethod; reference: string | null };

/**
 * MUT-643 (D6): money going back to a client with a credit note. Insert-only ledger rows (no edit, no delete outside the
 * profile purge). Its sources name the payments the money came from; refunded money counts in their `allocatedMinor`.
 */
export interface RefundRecord {
  id: string;
  organizationId: string;
  customerId: string;
  currency: string;
  amountMinor: bigint;
  refundedOn: IsoDate;
  method: PaymentMethod;
  reference: string | null;
  issuedDocumentId: string;
  requestId: string | null;
  createdByUserId: string;
  createdAt: Date;
  sources: { paymentId: string; amountMinor: bigint }[];
}

export interface RefundFilter {
  customerId?: string;
  currency?: string;
  /** Refunds that drew on any of these payments. */
  paymentIds?: readonly string[];
  /** Both inclusive, on `refundedOn`. */
  from?: IsoDate;
  to?: IsoDate;
}

export interface RefundRepository {
  /** Oldest first (`refundedOn`, created, id), with their sources; another organization's match nothing. */
  list(organizationId: string, filter: RefundFilter): Promise<RefundRecord[]>;
}

/** What the route hands the store: composed and validated (issuing/compose.ts), snapshots taken. */
/** MUT-1176: a partner device as a document names it, as it was at issue. */
export interface IssuingDeviceSnapshot {
  id: string;
  number: number;
  name: string;
}

export interface IssueDocumentInput {
  /** MUT-1177: a walk-in sale: `customerId` stays null on the document; a 320's Owed and Received go to the hidden walk-in client. */
  walkIn?: boolean;
  organizationId: string;
  docType: IssuedDocType;
  documentDate: IsoDate;
  currency: string;
  composed: ComposedDocument;
  issuer: JsonObject;
  /** Required for 305, 320 and 330 (the ledger row names a customer); a 400 may have none. */
  customerId: string | null;
  customer: JsonObject;
  /** MUT-725 (ADR-513 d4): the matter the document is for (checked by the route); a free-standing document's new Owed and Received carry it too. */
  projectId?: string | null;
  language: string;
  style: string;
  ink: string;
  notes: string | null;
  /** 305 and 320: when the Owed falls due. */
  dueDate: IsoDate | null;
  /** MUT-1975 (ADR-627): a quote's valid-until date (the route defaults it); absent or null on every other type. */
  validUntil?: IsoDate | null;
  /**
   * MUT-2545 (ADR-764): a quote sent as a new round of this one. The store locks that quote, refuses as `roundRefusal`
   * says (`round_refused`) and writes the chain's columns on the new one. Absent: round 1.
   */
  replacesQuoteId?: string | null;
  /** MUT-2143 (ADR-639): a delivery note's exit time (HH:mm); absent or null on every other type. */
  exitTime?: string | null;
  /** MUT-2056: the customer's own order (PO) number; null (or absent) when none. */
  customerOrderRef?: string | null;
  /** MUT-2017 (ADR-673): print an iQR on this document's PDF; absent = no. */
  hasIqr?: boolean;
  /** MUT-1176: the partner device that asks for it; its number and name are kept on the document. */
  device?: IssuingDeviceSnapshot | null;
  /**
   * MUT-1975 (ADR-627): the quote this document converts, and the share it covers. The store locks the quote, re-derives
   * what remains from its live conversions and refuses as the route would (`quote_refused`), then writes the conversion
   * record after the document, in the same transaction. Absent: not a conversion.
   */
  fromQuote?: QuoteConversionInput | null;
  /**
   * MUT-2008 (ADR-657): the schedule occurrence this document issues. The store records it in the issue's transaction
   * (unique per schedule and date) and refuses a second (`repeat_issued`); a skipped date becomes issued.
   */
  fromRepeat?: { scheduleId: string; date: IsoDate } | null;
  /** MUT-2539 (ADR-763): the delivery note this invoice bills (`NOTE_INVOICE_TYPES`); stored as the document's `originalId`. */
  deliveryNoteId?: string | null;
  /** 330: the tax invoice or invoice-receipt it credits. */
  originalId: string | null;
  /**
   * MUT-643 (D5): a 330 reaching past what is still owed into what the client paid says what happens to that part:
   * KEEP leaves it on the payments as the client's unallocated money; REFUND records it going back. Absent while the
   * credit stays within what is owed.
   */
  paidPart?: CreditPaidPart | null;
  /** 320 and 400: how the money came in (MUT-1481: line 0's details, the `paymentDetails` mirror). */
  payment: IssuedPaymentDetails | null;
  /**
   * MUT-1322 (ADR-705): 320 and 400: the withholding tax kept by the payer. The payment lines then add up to gross −
   * withheld; the store posts the withheld part on the first line's Payment, so the gross settles. Absent = none.
   */
  withheldMinor?: bigint;
  withholdingRateBp?: number | null;
  /**
   * MUT-1481 (ADR-534): 320 and 400: every line, adding up to the gross; one Payment each. Absent: one line for the
   * gross from `payment` (what every caller before MUT-1481 sends).
   */
  paymentLines?: IssuedPaymentLineInput[];
  /**
   * MUT-1481 (C3): a receipt for a bundle of cheques takes over every Payment of the bundle (no new Received): one line
   * per cheque, each naming its Payment. The route checks the bundle; the store re-checks each Payment under its lock.
   */
  fromBundle?: { bundleId: string } | null;
  /** 400: the open tax invoice or payment request this receipt pays; 320: the payment request it settles (MUT-662). */
  appliesToDocumentId: string | null;
  /**
   * I1-a: the recorded entry this document is for. The document takes it over (no new Owed or Received): a 305 an Owed
   * a person recorded; a 320 or 400 a Received a person captured. Same customer, currency and amount.
   */
  fromEntry: { kind: 'receivable' | 'payment'; id: string; /** MUT-85 (ADR-372): a payment's share for this Owed only (a lump sum). */ shareOf?: string } | null;
  /** MUT-1866: the document's VAT treatment (STANDARD | ZERO_RATED_EXPORT); absent or null = standard, stored null. */
  vatTreatment?: string | null;
  /** MUT-572 fills it; null until then. */
  allocationNumber: string | null;
  /** MUT-711: where a given `allocationNumber` came from (API when absent); an `allocate` outcome names its own. */
  allocationSource?: AllocationSource;
  /**
   * MUT-572 (ADR-264): asks the Tax Authority for this document's allocation number once its own number is known and
   * every check has passed, inside the issue (the counter stays locked meanwhile). Anything but `allocated` refuses the
   * issue as `allocation_failed`: nothing is written and the number is not taken. Absent when no number is needed.
   */
  allocate?: (number: number) => Promise<AllocationOutcome>;
  /** The ledger rows' title before the number, e.g. "חשבונית מס"; the store appends the number. */
  titlePrefix: string;
  coreVersion: string;
  /** MUT-742: the issuer's country and its pack's version, written explicitly (the column defaults are for rows from before). */
  jurisdiction: string;
  jurisdictionPackVersion: string;
  createdByUserId: string;
  /** The issue request's idempotency key: the same key returns the same document. */
  requestKey: string;
  requestId: string | null;
  /**
   * MUT-735 (ADR-281): who pays and how it came. A created document records DOCUMENT_ISSUED (and ALLOCATION_REQUESTED
   * when it carries an allocation number) in the issue's own transaction, strictly after the document row; a replay
   * records nothing. Absent or null: nothing is metered (the signed-out portal).
   */
  usage?: UsageStamp | null;
}

/** MUT-711 (ADR-273): API = requested by MTB3A (MUT-572); MANUAL = requested by hand on the Tax Authority site. */
export type AllocationSource = 'API' | 'MANUAL';

/** MUT-924 (ADR-552): where a clearance came from; DERIVED = backfilled from a document's allocation number when its own source is unknown. */
export type ClearanceSource = AllocationSource | 'DERIVED';

/** MUT-924 (ADR-552): the tax authority's clearance of an issued document, INSERT-only; one per document and kind. */
export interface IssuedDocumentClearanceRecord {
  id: string;
  organizationId: string;
  documentId: string;
  /** The country of the pack that cleared it. */
  jurisdiction: string;
  /** The pack's `clearance.kind` (Israel: IL_ALLOCATION). */
  kind: string;
  /** What the authority returned (Israel: the nine-digit allocation number). */
  reference: string;
  source: ClearanceSource;
  createdAt: Date;
}

/** MUT-1953 (ADR-556): an allocation number the Tax Authority granted for one issue request, kept before the issue's transaction. */
export interface AllocationGrantRecord {
  id: string;
  organizationId: string;
  requestKey: string;
  invoiceId: string;
  docType: string;
  /** The document number the approval was asked for. */
  documentNumber: number;
  /** The granted number (last nine digits). */
  number: string;
  createdAt: Date;
}
export type AllocationGrantInput = Omit<AllocationGrantRecord, 'id' | 'createdAt'>;

/**
 * MUT-1952 (ADR-560): an issue the Tax Authority held for its allocation number. `HELD` waits for a decision;
 * `REVIEW_REQUESTED` (the Tax Authority was asked for a hearing) still waits; `CONTINUE_APPROVED` (the accountant allowed issuing
 * without a number) lets the owner's issue through; `CANCELLED` and `ISSUED` are final.
 */
export const ALLOCATION_HOLD_STATUSES = ['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED', 'CANCELLED', 'ISSUED'] as const;
export type AllocationHoldStatus = (typeof ALLOCATION_HOLD_STATUSES)[number];
/** The ones still open: a decision or an issue is due. */
export const OPEN_ALLOCATION_HOLD_STATUSES: readonly AllocationHoldStatus[] = ['HELD', 'REVIEW_REQUESTED', 'CONTINUE_APPROVED'];

export interface AllocationHoldRecord {
  id: string;
  organizationId: string;
  /** The held issue's Idempotency-Key: `heldKey` on the refusal. */
  requestKey: string;
  docType: string;
  currency: string;
  documentDate: string;
  grossMinor: bigint;
  customerName: string | null;
  /** The Tax Authority's own message (Hebrew or English, untranslated). Shown behind "Show original error"; never logged. */
  message: string | null;
  status: AllocationHoldStatus;
  requestedByUserId: string | null;
  decidedByUserId: string | null;
  decidedVia: 'OWNER' | 'ACCOUNTANT' | null;
  decidedAt: Date | null;
  createdAt: Date;
  /** MUT-2004: the entry the held issue was for (Issue all, a payment's documents, the drawer from an entry); null for an issue from no entry and for holds written before. */
  entry: AllocationHoldEntry | null;
}
/** MUT-2004: an entry as the API names it (`fromEntry`): an Owed or a Received, and a lump sum's share (the Owed it pays). */
export interface AllocationHoldEntry {
  kind: 'owed' | 'received';
  id: string;
  shareOf: string | null;
}
export type AllocationHoldInput = Omit<AllocationHoldRecord, 'id' | 'createdAt' | 'status' | 'decidedByUserId' | 'decidedVia' | 'decidedAt' | 'entry'> & { entry?: AllocationHoldEntry | null };

/** MUT-572: what asking for an allocation number came to. `allocated` carries the 9 digits printed on the document. */
export type AllocationOutcome =
  | { kind: 'allocated'; number: string; source: AllocationSource }
  /** MUT-711: a manual number was requested for another document number; the next one is now `next`. */
  | { kind: 'number_moved'; requestedFor: number; next: number }
  /** MUT-1953: the Tax Authority already granted a number for this request, for another document number than this retry would take. */
  | { kind: 'grant_number_moved'; grantedFor: number; next: number }
  /** The Tax Authority held the number: the person picks one of the four choices (InvoiceDecision). */
  | { kind: 'held'; message: string | null }
  /** The request was refused for its content (fix and send again). */
  | { kind: 'refused'; errors: { code: number | null; message: string | null; param: string | null }[] }
  /** No answer in time, or the service failed: nothing was issued; the same request may be sent again. */
  | { kind: 'unavailable' }
  /** The profile's connection is missing or expired. */
  | { kind: 'not_connected' };

export type IssueResult =
  | { kind: 'issued'; document: IssuedDocumentRecord; created: boolean }
  | { kind: 'allocation_failed'; outcome: Exclude<AllocationOutcome, { kind: 'allocated' }> }
  /** D6: the date is before the last issued document of this type. */
  | { kind: 'date_before_last'; lastDate: IsoDate }
  | { kind: 'customer_not_found' }
  /** 330's original or 320/400's appliesTo: missing, another profile's, not an open tax invoice or a live payment request. */
  | { kind: 'original_not_found' }
  /**
   * R-D2 / MUT-643 (D5): the credit reaches what the client paid. `paidMinor` is that part when a `paidPart` choice
   * would be taken (the original owns its Owed); absent when only what is still owed may be credited (MUT-730).
   */
  | { kind: 'original_paid'; outstandingMinor: bigint; paidMinor?: bigint }
  /** MUT-643 (D1, AC2): the credit notes on one original may not add up to more than its gross. */
  | {
      kind: 'credit_exceeds_original';
      maximumMinor: bigint;
      /** MUT-2743: the limit is what is left at this rate (a document with the business's own rates). */
      rateBasisPoints?: number;
    }
  /** MUT-2743: the owner confirmed another country since the document was composed; nothing written, no number taken. */
  | { kind: 'country_changed'; country: string }
  /** MUT-643 (D4): the payments paying the original changed while the credit note was being issued; nothing written. */
  | { kind: 'original_changed' }
  /** 400 against a 305: more than it still owes. */
  | { kind: 'exceeds_outstanding'; outstandingMinor: bigint }
  /** I1-a: the entry is missing, another profile's, not a person's own, already a document's, or has money on it. */
  | { kind: 'entry_not_found' }
  | { kind: 'entry_mismatch'; field: 'customer' | 'currency' | 'amount' }
  /** MUT-731 (ADR-284): the payer's plan has no documents left this month; nothing written, no number taken. */
  | { kind: 'plan_limit'; used: number; cap: number }
  /** MUT-1975: the quote is missing (or another profile's, or not a quote), cancelled, has nothing left, or moved since it was read (a FULL share). */
  | { kind: 'quote_refused'; reason: 'QUOTE_NOT_FOUND' | 'QUOTE_REPLACED' | 'QUOTE_CANCELLED' | 'QUOTE_FULLY_CONVERTED' | 'QUOTE_CHANGED' }
  /** MUT-2545: the quote can't take a new round; nothing written, no number taken. */
  | { kind: 'round_refused'; reason: RoundRefusal }
  /** MUT-1975: the share covers more than remains (a conversion that landed first took it). */
  | { kind: 'quote_share_exceeds'; remainingMinor: bigint }
  /** MUT-2008: this schedule date already has its document. */
  | { kind: 'repeat_issued'; documentId: string }
  /**
   * MUT-2167 (ADR-642): a tax invoice (305) for a receipt was refused: the receipt pays an invoice or Owed already, its
   * money was reversed, a tax invoice documents it already, or the 305's currency or amount is not the receipt's.
   */
  | { kind: 'original_refused'; reason: OriginalRefusal }
  /** MUT-2539 (ADR-763): the delivery note is missing (or another customer's), cancelled, or a live invoice bills it already. */
  | { kind: 'delivery_note_refused'; reason: DeliveryNoteRefusal };

/** MUT-2167 (ADR-642): why a tax invoice can't document (or, MUT-2168, bill) the document it names. */
export type OriginalRefusal = 'RECEIPT_PAYS_INVOICE' | 'RECEIPT_REVERSED' | 'RECEIPT_ALREADY_DOCUMENTED' | 'CURRENCY_MISMATCH' | 'AMOUNT_MISMATCH' | 'REQUEST_SETTLED';

/** MUT-1975 (ADR-627): what a quote's status is derived from (quote.ts `quoteFacts`). */
export interface QuoteRows {
  cancellation: CancellationFacts | null;
  conversions: QuoteConversionView[];
}

/** MUT-1975: what the route hands the store for a conversion (the store re-derives the share under the quote's lock). */
export interface QuoteConversionInput {
  quoteId: string;
  mode: QuoteShareMode;
  percentBasisPoints: number | null;
  /** AMOUNT only. */
  amountMinor: bigint | null;
  /** What the quote's live conversions covered when the route read it: a FULL share is refused (QUOTE_CHANGED) if it moved. */
  expectedConvertedMinor: bigint;
  amended: boolean;
  outcome: QuoteOutcome;
  note: string | null;
}

/** MUT-1975: a conversion as its issued document reads it: the record and the quote's number. */
export interface FromQuoteView {
  conversion: QuoteConversionRecord;
  quoteNumber: number;
}

/** MUT-1975: how a conversion's share of the quote was chosen. */
export type QuoteShareMode = 'FULL' | 'PERCENT' | 'AMOUNT';
/** MUT-1975: why the issued document differs from what was proposed; AS_QUOTED when it does not. */
export type QuoteOutcome = 'AS_QUOTED' | 'NEGOTIATED' | 'COUNTER_OFFER';

/**
 * MUT-1975 (ADR-627): one conversion of a quote: insert-only (never changed or removed outside the profile purge), one
 * per issued document, written in the issue's own transaction. It freezes the quote's totals, the share it covers and
 * what was issued, so the record reads the same whatever happens to either document later.
 */
export interface QuoteConversionRecord {
  id: string;
  organizationId: string;
  quoteId: string;
  documentId: string;
  currency: string;
  quoteNetMinor: bigint;
  quoteVatMinor: bigint;
  quoteGrossMinor: bigint;
  mode: QuoteShareMode;
  /** PERCENT only: 1–10000 (two decimals, N8). */
  percentBasisPoints: number | null;
  /** The share of the quote this conversion settles (N3: the share chosen, not the issued total). */
  coversMinor: bigint;
  issuedGrossMinor: bigint;
  amended: boolean;
  outcome: QuoteOutcome;
  note: string | null;
  createdAt: Date;
  createdByUserId: string;
  requestKey: string;
}

/** MUT-1975: a conversion as a quote's detail lists it: the record, the document it issued and whether its share stands. */
export interface QuoteConversionView extends QuoteConversionRecord {
  docType: IssuedDocType;
  number: number;
  /** N4: false once its payment request is cancelled or its invoice fully credited; then its share is returned. */
  live: boolean;
}

/** MUT-662: a payment request's cancellation record (CX series). */
export interface IssuedDocumentCancellationRecord {
  id: string;
  organizationId: string;
  documentId: string;
  number: number;
  cancelledAt: Date;
  reason: string | null;
  createdByUserId: string;
  requestKey: string;
}

export type CancelPaymentRequestResult =
  | { kind: 'cancelled'; cancellation: IssuedDocumentCancellationRecord; created: boolean }
  | { kind: 'not_found' }
  /** Neither a payment request nor (MUT-1975) a quote. */
  | { kind: 'not_a_payment_request' }
  | { kind: 'already_cancelled'; cancellation: IssuedDocumentCancellationRecord }
  /** MUT-1975: a quote with nothing left to convert has nothing to cancel. */
  | { kind: 'quote_converted' }
  /** MUT-2545: a newer round took this quote's place: the latest round is the one to close. */
  | { kind: 'quote_replaced' }
  /** D18: a live invoice-receipt or receipt refers to it. */
  | { kind: 'has_documents' };

/**
 * MUT-660's due inputs with what MUT-2386's income amounts also reads of each entry, from the same rows: the written-off
 * rest, the due date, the title, what a payment no longer holds (allocations and refunds) and the client's name.
 */
export interface DueInputsRecord extends DocumentsDueInput {
  receivables: ReadonlyArray<DueReceivableInput & { writtenOffMinor: bigint; projectId: string | null; dueDate: IsoDate; title: string | null; customerName: string | null }>;
  payments: ReadonlyArray<DuePaymentInput & { allocatedMinor: bigint; projectId: string | null; customerName: string | null }>;
}

export interface IssuedDocumentFilter {
  docType?: IssuedDocType;
  customerId?: string;
  /** MUT-1739: the matter (project) the document is for. */
  projectId?: string;
  /** MUT-664: the client page's Documents tab filters. */
  currency?: string;
  /** documentDate on or after. */
  from?: IsoDate;
  /** documentDate on or before. */
  to?: IsoDate;
  /**
   * MUT-1641 (M3): the status filters (`matchesStatus`), on the state `stateOf` / `deliveryOf` derive. `today` is the
   * profile's date (overdue is before it), never the server clock's.
   */
  status?: StatusFilter & { today: IsoDate };
  /** MUT-1635: search (`parseSearch`): the customer's name, the document number, or an amount (gross or outstanding). */
  q?: string;
  /** MUT-1635: the order (`compareIssued`); the cursor must come from the same sort. Default date_desc. */
  sort?: IssuedSort;
  /** MUT-1988: the gross in `currency`'s minor units. */
  amountRange?: AmountRange;
  /** MUT-2069 (layout C): only the documents that each stand for one amount (`standsForAmount`, issuing/billing-documents.ts). */
  billing?: boolean;
  /**
   * MUT-2539 (ADR-763): the delivery notes still to invoice (`delivery-note-invoice.ts`): `with` adds them to what `billing`
   * keeps, `only` keeps nothing else.
   */
  notesToInvoice?: 'with' | 'only';
  /** MUT-2539: the bills on these Owed (the written-off ones), kept alone or left out. */
  onOwed?: { ids: readonly string[]; mode: 'only' | 'without' };
}

export interface IssuedNumberGap {
  docType: IssuedDocType;
  start: number;
  /** The last number taken; start − 1 when none. */
  last: number;
  missing: number[];
}

/** MUT-875: a page of `inRangePage`; see there. */
export interface IssuedRangePageQuery {
  from: IsoDate;
  to: IsoDate;
  docType: IssuedDocType;
  by: 'number' | 'date';
  after: { documentDate: IsoDate; number: number } | null;
  limit: number;
}

/**
 * MUT-1962 (ADR-554): one business profile with issuer details, as the drift count (and MUT-1963's reconcile) reads it:
 * the issuer's identity columns, the tax identity row (null when none) and the profile's address columns.
 */
export interface IssuerIdentityRow {
  organizationId: string;
  /** A business profile (only these are checked; a page keeps the others so its length says whether more follow). */
  business: boolean;
  issuer: Pick<IssuerDetailsRecord, 'legalName' | 'dealerType' | 'vatId' | 'address' | 'city' | 'country' | 'updatedAt'>;
  identity: TaxIdentityRecord | null;
  address: OrganizationAddressColumns;
  /** MUT-1963: the profile's latest issued document (by `issuedAt`): when, and the issuer snapshot it printed. Null: none. */
  latest: { issuedAt: Date; printed: JsonObject } | null;
}

/** MUT-1963 (ADR-554 d7): one profile's reconcile, written in one transaction. */
export interface IdentityReconcileWrite {
  /** The tax identity's new plain values (and the sealed ID when it changes), at `expectedVersion` (null: create). No `fieldChanges` stamp. */
  identity: { values: TaxIdentityPlainValues; sealed?: SealedIdNumber; expectedVersion: number | null } | null;
  /** The profile's new address columns. */
  address: OrganizationAddressColumns | null;
  /** The owners' copy onto the issuer details (the fields that differ). */
  copy: IssuerIdentityCopy;
}

/** MUT-2545: the quotes page's filters, read on each chain's latest round (a number finds any of its rounds). */
export interface QuotePlaceFilter {
  /** The profile's day (expired compares it). */
  today: IsoDate;
  state?: SentQuoteState;
  customerId?: string;
  from?: IsoDate;
  to?: IsoDate;
  validFrom?: IsoDate;
  validTo?: IsoDate;
  /** Customer, line words, order number, a round's number or an amount. */
  q?: string;
}

export interface IssuingRepository {
  /**
   * MUT-1962 (ADR-554): profiles with issuer details, by profile id after `after`, at most `limit`. A job's read
   * (the operator class): it runs beneath every guard.
   */
  identityRows(after: string | null, limit: number): Promise<IssuerIdentityRow[]>;
  /** MUT-1963 (ADR-554 d7): the reconcile job's write for one profile, one transaction; `stale` when the identity moved on. Never touches issued documents. */
  reconcileIdentity(organizationId: string, write: IdentityReconcileWrite, at: Date): Promise<'applied' | 'stale'>;
  /** MUT-924 (ADR-552): a document's clearances, oldest first; empty when it needed none. Readers use `allocationNumber`; the PCN874 also reads late numbers (MUT-2799). */
  clearances(organizationId: string, documentId: string): Promise<IssuedDocumentClearanceRecord[]>;
  /** MUT-2829: the document this request issued, or null. Its answer may have been lost after it was written. */
  issuedByKey(organizationId: string, requestKey: string): Promise<IssuedDocumentRecord | null>;
  /** MUT-1953 (ADR-556): the number already granted for this issue request, or null. */
  allocationGrant(organizationId: string, requestKey: string): Promise<AllocationGrantRecord | null>;
  /**
   * MUT-1953: keeps a granted number on its own connection, outside any issue transaction. One per (profile, request key):
   * a second save returns the first.
   */
  saveAllocationGrant(grant: AllocationGrantInput, at: Date): Promise<AllocationGrantRecord>;
  /** MUT-1952 (ADR-560): keeps a held issue on its own connection, outside any issue transaction. One per (profile, request key): a second save returns the first. */
  saveAllocationHold(hold: AllocationHoldInput, at: Date): Promise<AllocationHoldRecord>;
  allocationHold(organizationId: string, requestKey: string): Promise<AllocationHoldRecord | null>;
  /** MUT-1952: a profile's holds in these statuses, newest first (at most `limit`). */
  allocationHolds(organizationId: string, statuses: readonly AllocationHoldStatus[], limit: number): Promise<AllocationHoldRecord[]>;
  /** MUT-2542: the same over several profiles (an accountant's client books), newest first; an empty list answers none. */
  allocationHoldsAcross(organizationIds: readonly string[], statuses: readonly AllocationHoldStatus[], limit: number): Promise<AllocationHoldRecord[]>;
  /** MUT-2004: the open holds (OPEN_ALLOCATION_HOLD_STATUSES) of these entries (by entry id, any kind or share), newest first. */
  openHoldsForEntries(organizationId: string, entryIds: readonly string[]): Promise<AllocationHoldRecord[]>;
  /**
   * MUT-1952: moves a hold to `to` only while it is in one of `from` (one guarded statement, never read then write); the new row,
   * or null when it was not in `from` (someone decided first) or does not exist. `decision` names who decided and when; left out (the owner's
   * issue moving an approved hold to ISSUED) it keeps the earlier decision.
   */
  decideAllocationHold(input: { organizationId: string; requestKey: string; from: readonly AllocationHoldStatus[]; to: AllocationHoldStatus; decision?: { byUserId: string; via: 'OWNER' | 'ACCOUNTANT' }; at: Date }): Promise<AllocationHoldRecord | null>;
  /** MUT-1953: grants made before `before` that no issued document carries (same profile and request key), oldest first. A job's read (operator). */
  orphanedAllocationGrants(before: Date, limit: number): Promise<AllocationGrantRecord[]>;
  getIssuer(organizationId: string): Promise<IssuerDetailsRecord | null>;
  /** MUT-2791: the contacts held until the details exist (all null once they do). */
  getHeldContacts(organizationId: string): Promise<Contacts>;
  /**
   * MUT-2791: changes the held contacts while there are no details (`issuer_exists` otherwise, nothing written). A change
   * moves the business identity version and tells connected partner apps, in the same transaction.
   */
  holdContacts(organizationId: string, patch: ContactsPatch, at: Date): Promise<{ kind: 'held'; contacts: Contacts; changed: Array<keyof Contacts> } | { kind: 'issuer_exists'; version: number }>;
  /** MUT-2898: the letterhead's style and signer held until the details exist (both null once they do). */
  getHeldLetterhead(organizationId: string): Promise<HeldLetterhead>;
  /** Replaces them while there are no details; nothing written otherwise. */
  holdLetterhead(organizationId: string, letterhead: HeldLetterhead): Promise<'held' | 'issuer_exists'>;
  /**
   * MUT-2639 (ADR-785): what picks each organization's rules, in one read: its confirmed billing country, else its issuer
   * details' country, else null; with its own time zone and currency. An organization that is gone is absent.
   */
  rulesFactsOf(organizationIds: readonly string[]): Promise<Map<string, OrganizationRulesFacts>>;
  /**
   * Creates the details (expectedVersion null) or updates them (If-Match); `stale` on a version mismatch. MUT-2791: a
   * create takes the held contacts where `input` has none, and clears them. MUT-2898: the held letterhead likewise.
   */
  putIssuer(organizationId: string, input: IssuerDetailsInput, expectedVersion: number | null, at: Date): Promise<UpdateResult<IssuerDetailsRecord> | { kind: 'created'; record: IssuerDetailsRecord }>;
  /** MUT-646: the setup's progress; null before any step was taken. */
  getSetup(organizationId: string): Promise<IssuingSetupRecord | null>;
  /** MUT-646: the ones among these profiles whose issuer logo is set, one read for all of them (never one per profile). */
  logoOrganizationIds(organizationIds: readonly string[]): Promise<Set<string>>;
  /** MUT-1621: the ones among these profiles whose details turn "offer to email after issuing" on, one read for all of them. */
  offerSendOrganizationIds(organizationIds: readonly string[]): Promise<Set<string>>;
  /** MUT-2143 (ADR-639): the person's own on/off per switchable document type; null when the profile has no issuer details. */
  documentTypeSwitches(organizationId: string): Promise<DocumentTypeSwitches | null>;
  /** MUT-2143: the person's changes (true or false: their choice; null: back to what is learned), applied under the row's lock. Null when the profile has no issuer details. */
  setDocumentTypeSwitches(organizationId: string, changes: Partial<Record<SwitchableDocType, boolean | null>>, at: Date): Promise<DocumentTypeSwitches | null>;
  /** MUT-2143 (pick C): what the business's own records say about the document types it needs (one cheap read). */
  learnedSignals(organizationId: string): Promise<LearnedSignals>;
  /** MUT-2143: the cancellation record of each of these documents that has one (a delivery note's, a payment request's, a quote's). */
  cancellationsOf(organizationId: string, documentIds: readonly string[]): Promise<Map<string, IssuedDocumentCancellationRecord>>;
  /** MUT-2568 (ADR-770): which of these delivery notes are marked not for invoice. */
  noteMarksOf(organizationId: string, documentIds: readonly string[]): Promise<Set<string>>;
  /**
   * MUT-2568: marks a delivery note not for invoice (`value` false takes the mark off), decided under the note's lock, the
   * one making its invoice takes. A mark is refused on a cancelled or an invoiced note; setting what it already is changes
   * nothing. Issuing its invoice clears the mark.
   */
  setNoteNotForInvoice(organizationId: string, documentId: string, value: boolean, userId: string, at: Date): Promise<NoteMarkResult>;
  /** MUT-646: stamps a setup step (first time only: a repeat keeps the first stamp). */
  markSetup(organizationId: string, mark: IssuingSetupMark, at: Date): Promise<IssuingSetupRecord>;
  /** MUT-646: a new logo row (never changed later) that becomes the current one. */
  addLogo(organizationId: string, logo: Pick<IssuerLogoRecord, 'contentType' | 'bytes' | 'sha256'>, at: Date): Promise<IssuerLogoRecord>;
  /** MUT-646: no current logo; the rows stay for the documents that print them. */
  clearLogo(organizationId: string, at: Date): Promise<void>;
  getLogo(organizationId: string, logoId: string): Promise<IssuerLogoRecord | null>;
  /** MUT-1633: a new signature or stamp image row (never changed later) that becomes that kind's current one. */
  addSignImage(organizationId: string, kind: SignImageKind, image: Pick<IssuerSignImageRecord, 'contentType' | 'bytes' | 'sha256'>, at: Date): Promise<IssuerSignImageRecord>;
  /** MUT-1633: no current image of that kind; the rows stay for the documents that print them. */
  clearSignImage(organizationId: string, kind: SignImageKind, at: Date): Promise<void>;
  /** MUT-1633: the image, only when it is of this kind (a signature id never reads as a stamp, nor the other way). */
  getSignImage(organizationId: string, kind: SignImageKind, id: string): Promise<IssuerSignImageRecord | null>;
  /** MUT-571: the profile's Tax Authority connection, or null. */
  getTaxConnection(organizationId: string): Promise<TaxAuthorityConnectionRecord | null>;
  /** Replaces the connection (a new consent). */
  putTaxConnection(record: Omit<TaxAuthorityConnectionRecord, 'version'>): Promise<TaxAuthorityConnectionRecord>;
  deleteTaxConnection(organizationId: string): Promise<boolean>;
  /** MUT-571 AC3: every connection (any profile) whose consent ends in [from, to), soonest first: the re-consent reminder's job. */
  taxConnectionsEndingBetween(from: Date, to: Date): Promise<TaxAuthorityConnectionRecord[]>;
  /**
   * Runs `fn` with the connection locked (a single-use refresh token is never sent twice): `fn` sees the latest row and
   * returns the tokens to store, or null to leave it. Concurrent callers wait their turn and see the stored result.
   */
  withTaxConnectionLock<T>(organizationId: string, fn: (current: TaxAuthorityConnectionRecord | null) => Promise<{ update: Omit<TaxAuthorityConnectionRecord, 'version'> | null; result: T }>): Promise<T>;
  /** MUT-1321: sends of the unified files, newest first. */
  addUniformFileTransmission(record: UniformFileTransmissionRecord): Promise<UniformFileTransmissionRecord>;
  listUniformFileTransmissions(organizationId: string, limit: number): Promise<UniformFileTransmissionRecord[]>;
  getUniformFileTransmission(organizationId: string, id: string): Promise<UniformFileTransmissionRecord | null>;
  updateUniformFileTransmission(organizationId: string, id: string, patch: Pick<UniformFileTransmissionRecord, 'iniStatus' | 'bkmStatus' | 'description' | 'updatedAt'>): Promise<UniformFileTransmissionRecord | null>;
  counters(organizationId: string): Promise<IssuedDocumentCounterRecord[]>;
  /** D3: sets a type's first number; `has_documents` once one of that type exists. */
  setStartingNumber(organizationId: string, docType: IssuedDocType, start: number): Promise<{ kind: 'set'; counter: IssuedDocumentCounterRecord } | { kind: 'has_documents' }>;
  /** One transaction: the next gap-free number, the document and its lines, and its ledger rows. */
  issue(input: IssueDocumentInput, at: Date): Promise<IssueResult>;
  getById(organizationId: string, id: string): Promise<IssuedDocumentRecord | null>;
  /**
   * MUT-1607: the newest tax invoices and payment requests (newest issued first), with the due date each printed and,
   * for one issued before the column, its Owed's due date; `customerId` null = the whole profile. Read-only, for the
   * due-date suggestion.
   */
  /**
   * MUT-2217 (epic MUT-2005): the customer order number on this customer's newest document that carries one (credit notes
   * excluded); null when none ever did. Read-only, for the issue drawer's prefill.
   */
  lastOrderRef(organizationId: string, customerId: string): Promise<string | null>;
  dueHistory(organizationId: string, customerId: string | null, limit: number): Promise<Array<{ documentDate: IsoDate; dueDate: IsoDate | null; receivableDueDate: IsoDate | null }>>;
  /**
   * MUT-2151 (epic MUT-2132): the types of the newest opening documents (newest issued first); `customerId` null = the whole
   * profile. Opening = not a credit note, not issued against another document (`originalId`), not issued from a quote and
   * not cancelled. Read-only, for the type suggestion.
   */
  openingTypeHistory(organizationId: string, customerId: string | null, limit: number): Promise<Array<{ docType: IssuedDocType }>>;
  /**
   * MUT-709: the first receipt or invoice-receipt issued for this payment (`IssuedDocument.paymentId`), or null. Only
   * what a refusal names, so any principal that may reverse a payment can ask, with or without issuing access.
   */
  /**
   * The first receipt or invoice-receipt on the payment (any share of it). MUT-85 (ADR-372): with `shareOf`, only the
   * document of that Owed's share of a lump sum.
   */
  moneyDocumentOn(organizationId: string, paymentId: string, shareOf?: string): Promise<{ id: string; docType: IssuedDocType; number: number } | null>;
  /**
   * MUT-712: the first invoice issued for this receivable (an Owed), or null; credit notes and payment requests are not invoices. What an
   * Owed's correction by role is refused for: an invoiced record changes only through a partner's credit note.
   */
  invoiceDocumentOn(organizationId: string, receivableId: string): Promise<{ id: string; docType: IssuedDocType; number: number } | null>;
  /**
   * MUT-2027: the documents linked to these entries, for their income backing, in two reads: those on the Owed
   * (`receivableId`), on the payments (`paymentId`, or a later payment line, MUT-1481) or named by id (an Owed's
   * `originId`); then one hop by `originalId` either way (credit notes and receipts on them, the 305 or request they
   * refer to). Every type and every cancellation as stored: the backing decides what counts.
   */
  linkedDocuments(organizationId: string, links: LinkedDocumentsQuery): Promise<LinkedDocumentRow[]>;
  /**
   * MUT-2845 (ADR-834): of these Owed, those a receipt or an invoice stands on: issued here (a transaction invoice too, until
   * it's cancelled) or attached from elsewhere, on the Owed itself or on any payment that ever paid it, a returned cheque's included.
   */
  documentedReceivables(organizationId: string, receivableIds: readonly string[]): Promise<string[]>;
  list(organizationId: string, filter: IssuedDocumentFilter, page: PageRequest): Promise<Page<IssuedDocumentRecord>>;
  /**
   * MUT-2069: for a page of the `billing` list, the money documents (320, 400) that paid each bill (305, 300): those
   * referring to it and those whose money pays its Owed (`paidByOf`), oldest first, in a fixed number of reads. Every
   * listed id is in the answer; anything but a bill has [].
   */
  /**
   * MUT-1837: the documents of these profiles a search matches (`documentMatch`), newest first across all of them, at most
   * `limit`; `more` when others were left out. `organizationIds` is the access decision, made by the caller on this
   * request (accountants/document-search-access.ts): the store filters on it and knows no person. Empty: nothing.
   */
  searchAcross(organizationIds: readonly string[], search: DocumentSearch, limit: number): Promise<{ items: IssuedDocumentRecord[]; more: boolean }>;
  paidByOf(organizationId: string, documents: ReadonlyArray<Pick<IssuedDocumentRecord, 'id' | 'docType' | 'receivableId'>>): Promise<Map<string, PaidByRef[]>>;
  /** MUT-569: every document dated `from`…`to` (both inclusive), with its lines, by type code then number (the uniform file). */
  inRange(organizationId: string, from: IsoDate, to: IsoDate): Promise<IssuedDocumentRecord[]>;
  /**
   * MUT-875 (TD-323): one page of the documents of one type dated `from`…`to`, with lines and payment lines, for the uniform
   * file's stream. `by: 'number'` runs by number (keyset on `after.number`); `by: 'date'` by document date then number
   * (keyset on both). `after` null starts at the beginning; a page shorter than `limit` is the last.
   */
  inRangePage(organizationId: string, query: IssuedRangePageQuery): Promise<IssuedDocumentRecord[]>;
  /** MUT-1170: how many documents are dated `from`…`to` (both inclusive) and were issued at or before `issuedBy` (a period download's estimate). MUT-1975: never a quote (the period pack holds none). */
  countInRange(organizationId: string, from: IsoDate, to: IsoDate, issuedBy: Date): Promise<number>;
  /**
   * Records one produced copy and returns its index; null for an unknown document. MUT-2800: when the kept original never
   * arrived, this new copy takes it (marked ORIGINAL, whatever `mark` asked), in the same write, so one caller gets it.
   * The same for `recordSend`. `keepOwed` (a reader who only gets copies, the accountant) leaves it for someone else.
   */
  recordCopy(organizationId: string, documentId: string, copy: { producedByUserId: string; channel: string; requestKey?: string | null; mark?: CopyKind | null; keepOwed?: boolean }, at: Date): Promise<{ copyIndex: number } | null>;
  /** MUT-2800: of these documents, the ones whose signed original was kept (no bytes), and whether it never arrived. */
  originalsOf(organizationId: string, documentIds: readonly string[]): Promise<Map<string, { copyIndex: number; createdAt: Date; undelivered: boolean }>>;
  /** MUT-2800: these originals' download broke off: the next download hands each out again. Only kept originals of this profile are marked. */
  markOriginalsUndelivered(organizationId: string, documentIds: readonly string[], at: Date): Promise<void>;
  /** MUT-2800: how one produced copy was marked when recorded; null for a plain one (or none). */
  copyMarkOf(organizationId: string, documentId: string, copyIndex: number): Promise<CopyKind | null>;
  /** MUT-2799: documents of these types with VAT, at least `minNetMinor` (the shekel figures of a foreign one), with no number on the document and no clearance after it. Newest first. */
  allocationCandidates(organizationId: string, query: { docTypes: readonly IssuedDocType[]; minNetMinor: bigint; ids?: readonly string[] | undefined }): Promise<IssuedDocumentRecord[]>;
  /** MUT-2799: the clearance a document got after it was issued, INSERT-only; the first one stays. Null for an unknown document. */
  recordClearance(organizationId: string, documentId: string, clearance: ClearanceToWrite, at: Date): Promise<{ reference: string; created: boolean } | null>;
  /** MUT-2799: each document's reference of this clearance kind, where it has one. */
  clearanceReferences(organizationId: string, documentIds: readonly string[], kind: string): Promise<Map<string, string>>;
  /**
   * MUT-1184 (§18ב): a SEND copy to `recipient`, covered by a GIVEN consent for that contact (the contact's latest row) or by
   * `consent` written in the same transaction. Same request key, person and day: the same copy back (no second consent).
   * `consent_required` records nothing; null for an unknown document.
   */
  recordSend(organizationId: string, documentId: string, send: SendCopyInput, at: Date): Promise<SendCopyResult | null>;
  /** MUT-1435: the delivery row of a SEND copy, or null. */
  deliveryOf(organizationId: string, documentId: string, copyIndex: number): Promise<IssuedDeliveryRecord | null>;
  /** MUT-1435: writes a SEND copy's delivery state (creates the row, or updates it; `retry` counts one more attempt). */
  saveDelivery(organizationId: string, documentId: string, copyIndex: number, patch: { state: DeliveryRowState; providerMessageId?: string | null; retry?: boolean }, at: Date): Promise<IssuedDeliveryRecord>;
  /**
   * MUT-1435: the provider's webhook (matched by the message id we stored). BOUNCED always wins; DELIVERED only moves a send
   * that is still PENDING or SENT. False when no row carries that id.
   */
  applyDeliveryEvent(providerMessageId: string, state: 'DELIVERED' | 'BOUNCED', at: Date): Promise<boolean>;
  /** MUT-1184: records a consent row; the same request key replays the first one. */
  recordConsent(organizationId: string, input: DigitalConsentInput, at: Date): Promise<{ record: DigitalConsentRecord; replayed: boolean }>;
  /** MUT-1184: a contact's latest consent row, or null. */
  latestConsent(organizationId: string, contactKind: ConsentContactKind, contact: string): Promise<DigitalConsentRecord | null>;
  /** MUT-1184: every row of a contact or of a customer, oldest first. */
  consentHistory(organizationId: string, filter: { contactKind: ConsentContactKind; contact: string } | { customerId: string }): Promise<DigitalConsentRecord[]>;
  /** MUT-1605: the produced copies of these documents (channel, when), for each document's delivery state; one read for a page. A document with no copy has no entry. */
  copiesOf(organizationId: string, documentIds: readonly string[]): Promise<Map<string, DeliveryCopy[]>>;
  /** MUT-641: the signed original, or null until it was first produced. */
  getOriginalPdf(organizationId: string, documentId: string): Promise<IssuedOriginalPdfRecord | null>;
  /** MUT-641 (review): which produced copy received the original, without its bytes; null until one did. */
  originalCopyIndex(organizationId: string, documentId: string): Promise<number | null>;
  /**
   * MUT-641: keeps the signed original for the copy that produced it. The first one kept wins and is what every caller
   * gets back (a racing twin gets the winner's, with the winner's copyIndex); it is never replaced. Null for an unknown
   * document.
   */
  keepOriginalPdf(organizationId: string, documentId: string, pdf: Pick<IssuedOriginalPdfRecord, 'bytes' | 'sha256' | 'copyIndex'>, at: Date): Promise<IssuedOriginalPdfRecord | null>;
  gaps(organizationId: string): Promise<IssuedNumberGap[]>;
  /**
   * MUT-647: attaches an invoice issued elsewhere; `exists` when the entry already has a live one. MUT-507: a `part`
   * row is refused (`exists`) only by a live whole row, so a day's originals sit side by side; a whole row is refused by
   * any live row. `file` null links to the profile's live attachment `attachmentId` already stored (an invoice-receipt's
   * second link, OWED and RECEIVED on one file); ForeignKeyViolation when there is none.
   */
  attachExternal(input: AttachExternalInvoiceInput, file: ExternalInvoiceFileInput | null): Promise<{ kind: 'attached'; record: ExternalInvoiceRecord } | { kind: 'exists'; record: ExternalInvoiceRecord }>;
  /** The live external invoices of these entries (one whole row per entry at most, MUT-507: or a daily total's parts). */
  liveExternal(organizationId: string, entryKind: ExternalEntryKind, entryIds: readonly string[]): Promise<ExternalInvoiceRecord[]>;
  /** MUT-1451: the live external invoices whose document date is in `from`…`to` (inclusive), newest first, at most `limit`; the accountant's gallery of a client's income documents. */
  listExternalBetween(organizationId: string, from: string, to: string, limit: number): Promise<ExternalInvoiceRecord[]>;
  getExternal(organizationId: string, id: string): Promise<ExternalInvoiceRecord | null>;
  /**
   * Marks it removed and its file's attachment deleted (both rows stay); null when there is no live one with that id.
   * MUT-507: the attachment is deleted only when no other live external invoice points at it (a paid Owed's two links).
   */
  removeExternal(organizationId: string, id: string, at: Date): Promise<ExternalInvoiceRecord | null>;
  /**
   * MUT-660: the rows `documentsDue` reads, in a few indexed reads: Owed entries that aren't deleted or document-made,
   * POSTED Received with no linked document, their live allocations and the Owed those reach, every client's
   * preference, and the issuer's default and dealer type (ON_PAYMENT and null with no issuer details).
   */
  dueInputs(organizationId: string): Promise<DueInputsRecord>;
  /** MUT-660: what the books split needs for these payments (`splitIncome`): their links, allocations and preferences. */
  incomeContext(organizationId: string, paymentIds: readonly string[]): Promise<IncomeContextRecord>;
  /**
   * MUT-660: marks or unmarks entries "not for invoice", all or nothing, in one transaction. An entry already at `value`
   * is left alone and not counted (so a replay changes nothing). Refuses the whole set when one has a tax document
   * (a live 305, or a 320; a receipt doesn't block), is another version than expected, or isn't there.
   */
  setNotForInvoice(organizationId: string, items: readonly NotForInvoiceItem[], value: boolean, at: Date): Promise<NotForInvoiceResult>;
  /**
   * MUT-662 (D18): cancels a payment request with a record of its own, in one transaction that locks the request's Owed
   * (the order a 320 applying it takes). The same key returns the same record; the Owed is never changed.
   */
  cancelPaymentRequest(organizationId: string, documentId: string, cancel: { reason: string | null; requestKey: string; userId: string }, at: Date): Promise<CancelPaymentRequestResult>;
  /**
   * MUT-2829 (ADR-828): puts a payment that has its receipt on the owed tax invoice it was for, up to what is owed, in one
   * transaction that locks the payment, then the invoice's Owed. The client, the currency and `samePaymentOf` are read
   * again under the locks. No document is issued. The row is marked (`onInvoiceMark`) for `takePaymentOffInvoice`.
   */
  putPaymentOnInvoice(organizationId: string, on: PaymentOnInvoice & { expectedVersion: number }, at: Date): Promise<PutPaymentOnInvoiceResult>;
  /** MUT-2829: undoes `putPaymentOnInvoice`, only while the row it wrote still stands whole. */
  takePaymentOffInvoice(organizationId: string, on: PaymentOnInvoice, at: Date): Promise<TakePaymentOffInvoiceResult>;
  /** MUT-662: each payment request's derived status, in one read per table (never per row). Other ids are left out. */
  paymentRequestFacts(organizationId: string, documentIds: readonly string[]): Promise<Map<string, PaymentRequestFacts>>;
  /**
   * MUT-1975 (ADR-627): each quote's rows (its cancellation and its conversions, each with whether its share still
   * stands), batched like `paymentRequestFacts`; `quoteFacts` (quote.ts) derives the status from them. Other ids are left out.
   */
  quoteRows(organizationId: string, documentIds: readonly string[]): Promise<Map<string, QuoteRows>>;
  /** MUT-1975: for each document issued from a quote, its conversion and the quote's number. Other ids are left out. */
  fromQuoteOf(organizationId: string, documentIds: readonly string[]): Promise<Map<string, FromQuoteView>>;
  /** MUT-2545 (ADR-764): each quote's whole chain, oldest round first (a quote alone is its own chain). Other ids are left out. */
  quoteRoundsOf(organizationId: string, quoteIds: readonly string[]): Promise<Map<string, QuoteRoundRow[]>>;
  /** MUT-2545: the quotes page: one row per chain, its latest round, newest first (document date, issue time, id). */
  quotePlace(organizationId: string, filter: QuotePlaceFilter, page: PageRequest): Promise<Page<IssuedDocumentRecord>>;
  /** MUT-2545: how many chains in each state under the page's other filters. */
  quotePlaceCounts(organizationId: string, filter: Omit<QuotePlaceFilter, 'state'>): Promise<Record<SentQuoteState, number>>;
  /**
   * MUT-1641 (M3): the list's chip counts for `filter` (its `status` is ignored), numbers only. `notSent` narrows every
   * chip; `withNotSent` false (sending off) leaves the toggle out and the count null. Equal to the list's totals.
   */
  counts(organizationId: string, filter: Omit<IssuedDocumentFilter, 'status'>, options: { today: IsoDate; notSent?: boolean; withNotSent: boolean }): Promise<IssuedDocumentCounts>;
  /** MUT-1700: the months that have a document under the list's other filters (never the month itself or a chip), newest first; `notSent` keeps only documents not sent. */
  months(organizationId: string, filter: Omit<IssuedDocumentFilter, 'status' | 'from' | 'to'>, options: { today: IsoDate; notSent: boolean }): Promise<IssuedMonthCount[]>;
  /** MUT-1641 (M5): the document's log (`documentEventsOf`), oldest first; null for an unknown document. */
  documentEvents(organizationId: string, documentId: string): Promise<DocumentEvent[] | null>;
}

// ---- MUT-1599 (epic MUT-1586): internal notes on issued documents ------------------------------------------------

/** One internal note on an issued document. Never printed, sent, shared or put in a file that leaves MTB3A. */
export interface IssuedDocumentNoteRecord {
  id: string;
  organizationId: string;
  documentId: string;
  body: string;
  /** Null once the author's account is deleted. */
  createdByUserId: string | null;
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
}

/** Who wrote a note change, for the audit row the store writes with it (ids only, never the body). */
export interface NoteActor {
  userId: string;
  requestId: string | null;
}

/** A note an author may change: `not_found` (no such live note on that document), `not_author`, or the note after the change. */
export type NoteChangeResult = { kind: 'not_found' } | { kind: 'not_author' } | { kind: 'changed'; note: IssuedDocumentNoteRecord };

/**
 * MUT-1599: internal notes, their own rows (not the printed `issued_documents.notes`). Each write appends its audit row
 * (`issued_document.note_added|note_edited|note_deleted|note_restored`, ids only) in the same transaction, so the
 * accountant's guard opens these writes alone and never `audit.append`. Only the notes routes, the store guard and the
 * retention sweep name this port (a source-scan test holds it).
 */
export interface IssuedDocumentNoteRepository {
  /** The document's live notes, oldest first. */
  list(organizationId: string, documentId: string): Promise<IssuedDocumentNoteRecord[]>;
  /** Adds a note; the same `requestKey` on the same document returns the note it added (`created` false). */
  add(organizationId: string, documentId: string, note: { body: string; requestKey: string }, actor: NoteActor, at: Date): Promise<{ note: IssuedDocumentNoteRecord; created: boolean }>;
  /** The author's own live note gets a new body and `editedAt`. */
  edit(organizationId: string, documentId: string, noteId: string, body: string, actor: NoteActor, at: Date): Promise<NoteChangeResult>;
  /** The author's own live note is soft-deleted (`deletedAt`). */
  remove(organizationId: string, documentId: string, noteId: string, actor: NoteActor, at: Date): Promise<NoteChangeResult>;
  /** The author's own deleted note comes back (Undo); `not_found` when it isn't deleted. */
  restore(organizationId: string, documentId: string, noteId: string, actor: NoteActor, at: Date): Promise<NoteChangeResult>;
}

export interface NotForInvoiceItem {
  kind: 'receivable' | 'payment';
  id: string;
  /** If-Match on a single entry; absent on a bulk action. */
  expectedVersion?: number;
}

export type NotForInvoiceResult =
  | { kind: 'done'; changed: number; receivables: ReceivableRecord[]; payments: PaymentRecord[] }
  | { kind: 'has_tax_document'; item: NotForInvoiceItem }
  | { kind: 'stale'; item: NotForInvoiceItem; version: number }
  | { kind: 'not_found'; item: NotForInvoiceItem };

/** MUT-2027: `linkedDocuments`' question. Empty lists ask nothing of the database. */
export interface LinkedDocumentsQuery {
  receivableIds: readonly string[];
  paymentIds: readonly string[];
  documentIds: readonly string[];
}

/** MUT-2027: an issued document's links, never its lines (`LinkedDocument` without the cancellation the loader adds). */
/** MUT-2829: the tax invoice, the Owed its money lands on (`owedOf`), and the payment. */
export interface PaymentOnInvoice {
  documentId: string;
  receivableId: string;
  paymentId: string;
}
export type PutPaymentOnInvoiceResult = { kind: 'done'; payment: PaymentRecord; receivable: ReceivableRecord; amountMinor: bigint } | { kind: 'not_found' | 'stale' | 'not_usable' | 'not_owed' };
/** `changed` is false for a repeat of an Undo already done. */
export type TakePaymentOffInvoiceResult = { kind: 'done'; changed: boolean; payment: PaymentRecord; receivable: ReceivableRecord; amountMinor: bigint } | { kind: 'not_found' };

export interface LinkedDocumentRow {
  id: string;
  docType: IssuedDocType;
  number: number;
  receivableId: string | null;
  paymentId: string | null;
  shareReceivableId: string | null;
  originalId: string | null;
  paymentLineIds: string[];
  /** MUT-2194: what a credit note takes off its original. */
  grossMinor: bigint;
  /** MUT-2871: the money as issued and the shekels frozen on it (`legalAmountsOf`), and a credit note's ledger credit. */
  currency: string;
  subtotalMinor: bigint;
  discountMinor: bigint;
  netMinor: bigint;
  vatMinor: bigint;
  baseCurrency: string | null;
  netBaseMinor: bigint | null;
  vatBaseMinor: bigint | null;
  grossBaseMinor: bigint | null;
  creditId: string | null;
  /** MUT-2076: the date the document carries (a tax event's date). */
  documentDate: IsoDate;
  issuedAt: Date;
}

export interface IncomeContextRecord {
  defaultPreference: DocumentsPreference;
  preferences: Map<string, DocumentsPreference | null>;
  receivables: Map<string, { customerId: string; notForInvoice: boolean }>;
  /**
   * paymentId → a document for the whole payment is linked / a live external invoice is attached / its live allocations /
   * (MUT-85) the Owed whose lump-sum share has its own document.
   */
  payments: Map<string, { documented: boolean; externalInvoice: boolean; allocations: Array<{ receivableId: string; amountMinor: bigint }>; documentedShares: string[] }>;
}

// ---- MUT-735 (ADR-281): usage metering ------------------------------------------

/**
 * Who pays and how the action came, decided by the route on a metered action and handed to the store as data (never
 * a closure), so the store writes the event and its counter in the action's own transaction.
 */
export interface UsageStamp {
  /** `user:<payer>` or `org:<id>` (usage/subject.ts). */
  subjectKey: string;
  plan: UsagePlan;
  door: UsageDoor;
  actorUserId: string | null;
  /** MUT-733 (ADR-293): the paid caps and the over-cap gift, decided with the plan (usage/plan-of.ts). Absent = Starter only. */
  caps?: { paidHardCaps: boolean; giftMeter: 'DOCUMENTS' | 'SCANS' | null; giftAvailable: boolean };
  /** MUT-950: the plans' limits in force when the stamp was made (billing/plan-limits.ts). Absent = the code values. */
  limits?: LimitsTable;
}

export interface UsageEventInput extends UsageStamp {
  occurredAt: Date;
  /** The Asia/Jerusalem month of `occurredAt` (usage/month.ts). */
  month: IsoMonth;
  organizationId: string | null;
  kind: UsageKind;
  /** From the kind's closed vocabulary (usage/kinds.ts), or null. */
  detail: string | null;
  /** What makes it idempotent: the document, the receipt, the export. */
  entityKey: string;
}

export type UsageRecordResult =
  /** `count`: the meter's count after this event; null for a kind with no meter. */
  | { kind: 'recorded'; count: number | null }
  /** The same (kind, entityKey) was recorded before: nothing written, nothing counted. */
  | { kind: 'duplicate' }
  /**
   * The meter is at `cap`: nothing written. MUT-731 passes caps; nothing in MUT-735 does. MUT-1647: `window` names the
   * window that refused (the week when both are full), `used` and `cap` are that window's.
   */
  | { kind: 'cap_reached'; used: number; cap: number; window: 'month' | 'week' };

export interface UsageCounterRecord {
  subjectKey: string;
  month: IsoMonth;
  meter: UsageMeter;
  count: number;
  /** The payer's plan at the last count ('none' for a backfilled row until its next count). */
  plan: UsagePlan;
}

/** The per-plan, per-kind totals of a month. */
export interface UsageRollupRow {
  plan: UsagePlan;
  kind: UsageKind;
  events: number;
  /** Distinct payers. */
  subjects: number;
}

/** Per profile, per month and kind: the account page's section. */
export interface UsageProfileRow {
  organizationId: string | null;
  month: IsoMonth;
  kind: UsageKind;
  events: number;
}

/** near: ≥80% of the cap and under it; capped: at the cap; over: past it (a plan that changed down). */
export type UsagePeopleFilter = 'near' | 'capped' | 'over';

export interface UsagePeopleQuery {
  month: IsoMonth;
  plan?: UsagePlan;
  filter?: UsagePeopleFilter;
  limit: number;
  /** Keyset: the last subjectKey of the previous page. */
  after: string | null;
}

export interface UsagePeoplePage {
  /** Each payer with every counter they hold this month. */
  items: Array<{ subjectKey: string; plan: UsagePlan; counters: UsageCounterRecord[] }>;
  nextAfter: string | null;
}

/** How many payers of a plan are near, at or over a cap this month (any meter). */
export interface UsagePlanStanding {
  plan: UsagePlan;
  payers: number;
  near: number;
  capped: number;
  over: number;
}

export interface RouteUsageKey {
  day: IsoDate;
  routeKey: string;
  plan: UsagePlan | 'unknown';
  statusClass: StatusClass;
}

/** One aggregate to add: `buckets` holds the 12 histogram counts. */
export interface RouteUsageDelta extends RouteUsageKey {
  count: number;
  durationMsSum: number;
  buckets: number[];
}

/** A route's totals over a range of days, every plan together, per status class. */
export interface RouteUsageTotal {
  routeKey: string;
  statusClass: StatusClass;
  count: number;
  durationMsSum: number;
  buckets: number[];
}

export interface UsagePruneBefore {
  /** Events whose month is before this (13 months: this one and the 12 before). */
  eventsMonth: IsoMonth;
  /** Counters whose month is before this (25 months). */
  countersMonth: IsoMonth;
  /** Route rows whose day is before this (90 days). */
  routesDay: IsoDate;
  /** MUT-1647: week counters whose week (its Sunday) is before this (8 weeks: this one and the 7 before). */
  weeksBefore: IsoDate;
}

export interface UsageRepository {
  /**
   * Writes the event and, for a metered kind, adds one to the payer's counter, in one transaction. With a `cap`, the
   * counter moves only while under it (Postgres re-checks on the locked row, so two racing at cap − 1 can't both pass);
   * at the cap nothing is written. The same (kind, entityKey) again writes and counts nothing.
   *
   * MUT-1647: with a `weekCap`, in the same transaction a second conditional upsert on the payer's counter of the
   * event's Asia/Jerusalem calendar week (usage/week.ts) checks both windows at once, so two reads racing at cap − 1
   * can't both pass. Either refusing rolls everything back (`cap_reached`, `window` says which). `weekCap` null or
   * omitted: exactly the call without it.
   */
  record(event: UsageEventInput, cap: number | null, weekCap?: number | null): Promise<UsageRecordResult>;
  /** The payer's counters for these months, a zero row (plan 'none') where there is none. */
  countersFor(subjectKey: string, months: readonly IsoMonth[]): Promise<UsageCounterRecord[]>;
  /** MUT-1647: the payer's count of a meter in the calendar week starting `week` (a Sunday, YYYY-MM-DD); 0 when none. */
  weekCountOf(subjectKey: string, week: IsoDate, meter: UsageMeter): Promise<number>;
  /** One grouped read over the (month, kind) index. */
  rollup(month: IsoMonth): Promise<UsageRollupRow[]>;
  /** Per plan: payers holding a counter this month, and how many are near, at or over a cap (caps from usage/caps.ts). */
  standing(month: IsoMonth): Promise<UsagePlanStanding[]>;
  /** The payers with counters this month, filtered and keyset-paged by subjectKey. */
  people(query: UsagePeopleQuery): Promise<UsagePeoplePage>;
  /** A payer's events per profile, month and kind, over these months. */
  byProfile(subjectKey: string, months: readonly IsoMonth[]): Promise<UsageProfileRow[]>;
  /**
   * MUT-757 (ADR-297): when each payer's first event of each kind happened (within retention), for many payers in one
   * grouped read. Payers or kinds with no event are absent.
   */
  firstEventsOf(subjectKeys: readonly string[], kinds: readonly UsageKind[]): Promise<Array<{ subjectKey: string; kind: UsageKind; firstAt: Date }>>;
  /** Adds the aggregates in one statement (counts and bucket columns add up). */
  addRouteUsage(deltas: readonly RouteUsageDelta[]): Promise<void>;
  /** Every route's totals over [from, to] (Jerusalem days, both inclusive). */
  routeTotals(from: IsoDate, to: IsoDate): Promise<RouteUsageTotal[]>;
  /** Deletes what retention no longer keeps (ADR-281: events 13 months, counters 25, routes 90 days). */
  prune(before: UsagePruneBefore): Promise<{ events: number; counters: number; routes: number; weeks: number }>;
  /** Account closure (MUT-333): the payer's events and counters. */
  purgeSubject(subjectKey: string): Promise<{ events: number; counters: number }>;
}

// ---- MUT-780 (ADR-351): phone push tokens ---------------------------------------

export const PUSH_PLATFORMS = ['ios', 'android'] as const;
export type PushPlatform = (typeof PUSH_PLATFORMS)[number];
export const PUSH_ENVIRONMENTS = ['production', 'sandbox'] as const;
export type PushEnvironment = (typeof PUSH_ENVIRONMENTS)[number];

/** One phone's push token, held by one signed-in session. Never returned to a client. */
export interface PushDeviceRecord {
  id: string;
  userId: string;
  sessionId: string;
  platform: PushPlatform;
  token: string;
  environment: PushEnvironment;
  /** MUT-2514: the app has the Android channels `people` and `reminders`. */
  channels: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RegisterPushDeviceInput {
  userId: string;
  sessionId: string;
  platform: PushPlatform;
  token: string;
  environment: PushEnvironment;
  /** Absent = false: an app from before the channels. */
  channels?: boolean;
  at: Date;
}

export interface PushDeviceRepository {
  /**
   * One transaction: removes any other row holding this token (a phone handed to another person) and this session's
   * previous row (a rotated token), then stores this one. Idempotent. ForeignKeyViolation on an unknown session.
   */
  register(input: RegisterPushDeviceInput): Promise<void>;
  /** Sign-out and the explicit remove: this session's row, if any. True when one was removed. */
  removeForSession(sessionId: string): Promise<boolean>;
  /** The person's devices whose session is live at `now` (not revoked, inside both deadlines), oldest first. */
  listLive(userId: string, now: Date): Promise<PushDeviceRecord[]>;
  /** MUT-1004: how many live phones the person has (the portal's read-only "On for 1 phone"). Their own. */
  countLive(userId: string, now: Date): Promise<number>;
  /** A send found these tokens invalid. Returns how many rows went. */
  removeByIds(ids: readonly string[]): Promise<number>;
}

// ---- MUT-782 (ADR-343): VAT periods, period-end reminders and "all receipts sent" ------------------------------------

export type VatPeriodState = 'OPEN' | 'CLIENT_DONE' | 'CONFIRMED' | 'MORE_NEEDED';

/** One client profile's one VAT period: announced once, then moved along by the client (Done) and the accountant (Confirm, Ask for more). */
export interface VatPeriodRecord {
  organizationId: string;
  /** `2026-M10`, `2026-B5`, `2026-Y` (jurisdictions/il/vat-periods.ts). */
  periodKey: string;
  state: VatPeriodState;
  announcedAt: Date;
  /** When the client's follow-up is due: set at announce and again on Ask for more; null once the period needs none. */
  followUpDueAt: Date | null;
  followUpSentAt: Date | null;
  doneAt: Date | null;
  doneByUserId: string | null;
  reviewedAt: Date | null;
  reviewedByUserId: string | null;
  /** The accountant's note on Ask for more, at most 200 characters. */
  note: string | null;
  /** MUT-614: asks made on this period (at most 2), and the receipts the last one named. */
  askedCount: number;
  missingCount: number | null;
}

/** A person the sweep writes to: an owner of the client profile, or an accountant who reads it. */
export interface VatSweepPerson {
  userId: string;
  email: string;
  displayName: string;
  locale: UserLocale;
  /** MUT-2051: the category switches, so a sweep skips a person who turned its mail off. */
  mailPrefs: MailPrefs;
}

/**
 * A profile with a claimed, live owner and either at least one ACTIVE accountant or a rhythm its owner set (MUT-603,
 * ADR-382): what the daily sweep walks. With no accountant (`accountants` empty) the sweep records the period and mails
 * nothing: the phone and the portal carry it.
 */
export interface VatSweepTarget {
  organizationId: string;
  name: string;
  timezone: string;
  /** From the profile's issuer details (the pack that reads its VAT periods); null when it has none. */
  country: string | null;
  /** From the profile's issuer details; null when it has none. */
  dealerType: DealerType | null;
  /** The accountant's choice; null follows the dealer type. */
  chosenKind: VatPeriodKind | null;
  owners: VatSweepPerson[];
  accountants: VatSweepPerson[];
}

/** One client profile as the accountant's desk reads it: what it files, and where its latest period stands. */
export interface VatClientView {
  chosenKind: VatPeriodKind | null;
  /** MUT-603: who set the rhythm (null with no setting) and the owner's records day (null = 15). */
  setBy: VatPeriodSetBy | null;
  recordsDueDay: number | null;
  dealerType: DealerType | null;
  country: string | null;
  latest: VatPeriodRecord | null;
}

/** MUT-603 (ADR-382): who set a profile's rhythm. OWNER_UNSURE is the owner's "Not sure": stored as kind NONE, read as no choice. */
export type VatPeriodSetBy = 'ACCOUNTANT' | 'OWNER' | 'OWNER_UNSURE';

/** MUT-603: a profile's stored rhythm, as set. */
export interface VatRhythm {
  kind: VatPeriodKind;
  setBy: VatPeriodSetBy;
  recordsDueDay: number | null;
  updatedAt: Date;
}

export type SetOwnerRhythmResult = 'ok' | 'set_by_accountant';

export type VatDoneResult = 'done' | 'unchanged' | 'not_found' | 'state';
/** MUT-614: the most times an accountant may ask one client for more on one period. */
export const VAT_ASKS_PER_PERIOD = 2;
export type VatReviewResult = 'ok' | 'not_found' | 'state' | 'limit';

export interface VatPeriodRepository {
  /** The accountant's chosen period kind for this profile; null when none was chosen. */
  settingOf(organizationId: string): Promise<VatPeriodKind | null>;
  /** MUT-603: the stored rhythm; null when nobody set one. */
  rhythmOf(organizationId: string): Promise<VatRhythm | null>;
  /**
   * MUT-603 (ADR-382): the owner's rhythm (an upsert, `setBy` OWNER or OWNER_UNSURE). Refused, writing nothing, while the
   * stored row is the accountant's (`set_by_accountant`): the accountant's choice wins. Writes `audit` in the same transaction.
   */
  setOwnerRhythm(input: { organizationId: string; kind: VatPeriodKind; setBy: 'OWNER' | 'OWNER_UNSURE'; recordsDueDay: number | null; userId: string; at: Date; audit?: AuditEventInput[] }): Promise<SetOwnerRhythmResult>;
  /** The accountant's choice (an upsert; `setBy` becomes ACCOUNTANT, the owner's records day stays) and writes `audit` in the same transaction. */
  setKind(input: { organizationId: string; kind: VatPeriodKind; userId: string; at: Date; audit?: AuditEventInput[] }): Promise<void>;
  /** Profiles the daily sweep walks, in profile-id order after `after`. */
  sweepTargets(input: { limit: number; after?: string | undefined }): Promise<VatSweepTarget[]>;
  /** Inserts the period as OPEN unless it exists. True only when this call inserted it (the idempotency of the daily mail); `audit` is written with the insert. MUT-2519: a period its owner hands over late has no follow-up (`followUpDueAt` null). */
  announce(input: { organizationId: string; periodKey: string; at: Date; followUpDueAt: Date | null; audit?: AuditEventInput[] }): Promise<boolean>;
  recordOf(organizationId: string, periodKey: string): Promise<VatPeriodRecord | null>;
  /** MUT-2519: every period record of the profile (one query, in no order): Books by month. */
  recordsOf(organizationId: string): Promise<VatPeriodRecord[]>;
  /** The desk's read: for each profile its chosen kind, issuer facts and latest period, in a fixed number of queries however many profiles. MUT-2519: a yearly filer's latest is its newest yearly period, when it has one: a month handed over by hand never replaces it. */
  viewsOf(organizationIds: readonly string[]): Promise<Map<string, VatClientView>>;
  /** The most recently announced period of each profile (one query), for the client's home and the desk rows. MUT-2519: `yearly` = of its yearly periods only. */
  latestOf(organizationIds: readonly string[], options?: { yearly?: boolean }): Promise<Map<string, VatPeriodRecord>>;
  /** MUT-762: every CONFIRMED period of these profiles (one query); the desk picks each profile's latest by period end. */
  confirmedOf(organizationIds: readonly string[]): Promise<Map<string, VatPeriodRecord[]>>;
  /** MUT-2527: every period of these profiles the client handed over and nobody took yet (CLIENT_DONE; one query, in no order), however old. */
  handedOverOf(organizationIds: readonly string[]): Promise<Map<string, VatPeriodRecord[]>>;
  /** The client says all receipts are sent: OPEN or MORE_NEEDED becomes CLIENT_DONE; CLIENT_DONE again is `unchanged`; CONFIRMED is `state`. */
  markDone(input: { organizationId: string; periodKey: string; userId: string; at: Date; audit?: AuditEventInput[] }): Promise<VatDoneResult>;
  /** The accountant confirms or asks for more from any state but CONFIRMED. MORE_NEEDED sets the follow-up due and clears its sent mark; CONFIRMED clears the due. */
  review(input: { organizationId: string; periodKey: string; userId: string; decision: 'CONFIRMED' | 'MORE_NEEDED'; note: string | null; missingCount?: number | null; at: Date; followUpDueAt: Date | null; audit?: AuditEventInput[] }): Promise<VatReviewResult>;
  markFollowUpSent(organizationId: string, periodKey: string, at: Date): Promise<void>;
}

// ---- MUT-1002 (ADR-385): the opt-in daily check-in --------------------------------------------------------------------

export type DailyCheckinChannel = 'PUSH' | 'EMAIL';
/** What happened to one channel's check-in on one local day (never what was said). */
export type DailyCheckinResult = 'PENDING' | 'SENT' | 'FAILED' | 'NO_DEVICE' | 'LOGGED_TODAY' | 'MAIL_UNAVAILABLE';

/** A live, claimed person who turned on at least one check-in channel. */
export interface DailyCheckinCandidate {
  userId: string;
  email: string;
  locale: UserLocale;
  /** `users.reminderPrefs` as stored (the check-in is under `dailyCheckin`). */
  reminderPrefs: unknown;
  /** The person's personal profile's zone, used until their device names one. */
  fallbackTimezone: string;
}

export interface DailyCheckinSendRecord {
  localDate: string;
  channel: DailyCheckinChannel;
  result: DailyCheckinResult;
  createdAt: Date;
}

export interface DailyCheckinRepository {
  /** Live (ACTIVE, claimed, not closing) people with push or email on, in user-id order after `after`. */
  candidates(input: { limit: number; after?: string | undefined }): Promise<DailyCheckinCandidate[]>;
  /** The zone of the person's personal profile; null with none. */
  fallbackTimezoneOf(userId: string): Promise<string | null>;
  /** Whether the person logged anything to spend in [from, to): an expense they created on any profile, or an expense capture in their inbox. */
  loggedBetween(userId: string, from: Date, to: Date): Promise<boolean>;
  /** MUT-1004: whether the person has recorded expenses on at least `min` different days (the portal's one-time offer waits for the 3rd). */
  expenseDaysAtLeast(userId: string, min: number): Promise<boolean>;
  /** Inserts the day's row for the channel as PENDING unless it exists. True only for the insert that wins (the idempotency). */
  claimSend(input: { userId: string; localDate: string; channel: DailyCheckinChannel; at: Date }): Promise<boolean>;
  finishSend(input: { userId: string; localDate: string; channel: DailyCheckinChannel; result: DailyCheckinResult }): Promise<void>;
  /** The person's rows, newest day first (tests and the operator's read). */
  sendsOf(userId: string): Promise<DailyCheckinSendRecord[]>;
}

// ---- MUT-603 (ADR-382, ADR-383): reminders: soft asks, preferences, period counts --------------------------------------

/** What a period's reminder counts: never an amount (MUT-601: no money on a lock screen). */
export interface ReminderPeriodCounts {
  /** Live expenses dated in the period. */
  expenses: number;
  /** Of those, the ones with at least one receipt filed to them. */
  withReceipt: number;
  /** MUT-2767: of those, the ones with no receipt that the business marked Without receipt: not missing. */
  waived: number;
}

/**
 * MUT-1229: what a person has already done, as counts, for the feature ladder (`moments/ladder.ts`). Never an amount, a
 * name or a vendor. `phoneEntries`: their own money entries (expenses and captured income) from a phone capture surface
 * (app, share, widget, quick action, Siri); `widgetEntries`: the widget, quick action and Siri part of them.
 */
export interface LadderUsage {
  phoneEntries: number;
  widgetEntries: number;
  /** Receipts filed (READY) on their profiles by them: they have scanned or uploaded one. */
  scanReceipts: number;
  /** Browser (cookie) sessions ever opened by them: they have used the portal. */
  portalSessions: number;
  /** Accountant invites or grants on their profiles, any status. */
  accountantGrants: number;
  /** Profiles with a closed month, plus VAT periods the client marked done or the accountant confirmed. */
  periodsClosed: number;
  /** MUT-1209: Malafat bindings on their profiles (any status), plus Malafat identities linked to them. */
  malafatLinks: number;
  /** MUT-1209: other members on their profiles, plus co-owner invites sent on them (any status). */
  coOwners: number;
  /** MUT-1209: Tax Authority connections on their profiles. */
  taxAuthorityConnections: number;
  /** MUT-1209: their own AI agents' OAuth grants (no Malafat tenant), live or revoked. */
  agentGrants: number;
  /** MUT-1209: documents issued on their profiles. */
  issuedDocuments: number;
  /** MUT-2053: receipts on their profiles that came in by email. */
  emailReceipts: number;
  /** MUT-2053: clients on their profiles, without the hidden walk-in one. */
  clients: number;
  /** MUT-2053: payments a person applied to an Owed entry on their profiles. */
  payments: number;
  /** MUT-2053: bills on their profiles. */
  bills: number;
  /** MUT-2053: currency conversions on their profiles. */
  conversions: number;
}

export interface ReminderRepository {
  /** The person's stored prompts JSON (`users.prompts`); null for an unknown person. */
  userPromptsOf(userId: string): Promise<unknown>;
  /** The profile's stored prompts JSON (`organizations.prompts`); null for an unknown profile. */
  profilePromptsOf(organizationId: string): Promise<unknown>;
  /** Applies `answer` to the person's `key` under a row lock (two devices answering at once spend one show). Null for an unknown person. */
  /**
   * MUT-2381 (ADR-724 addendum): one step of the marketing-email ask, one transaction under the person's row lock (two
   * devices are applied one after the other): spends the ask (`takeMarketingAskStep`) and, for an accept over the
   * sign-up's own no, writes `change` with its history row. Null for an unknown person.
   */
  takeMarketingAsk(input: { userId: string; step: MarketingAskStep; at: Date; change: Omit<ConsentEventRecord, 'userId'> }): Promise<{ marketingEmail: boolean; counted: boolean; recorded: boolean; spent: boolean } | null>;
  answerUserPrompt(input: { userId: string; key: string; policy: PromptPolicy; answer: PromptAnswer; at: Date; /** MUT-1647: a windowed key's approach (spent once a window). */ approach?: string }): Promise<PromptState | null>;
  /** The same on a profile's prompts; writes `audit` in the same transaction. Null for an unknown profile. */
  answerProfilePrompt(input: { organizationId: string; key: string; policy: PromptPolicy; answer: PromptAnswer; at: Date; audit?: AuditEventInput[] }): Promise<PromptState | null>;
  /** The person's stored reminder preferences JSON (`users.reminderPrefs`). */
  prefsOf(userId: string): Promise<unknown>;
  /** MUT-1002: replaces the stored preferences JSON with `apply(stored)` under a row lock; false for an unknown person. */
  updatePrefsRaw(input: { userId: string; apply: (stored: unknown) => Record<string, unknown>; at: Date }): Promise<Record<string, unknown> | null>;
  /** Merges `patch` into the stored preferences under a row lock and returns them resolved. Null for an unknown person. */
  updatePrefs(input: { userId: string; patch: ReminderPrefsPatch; at: Date }): Promise<ReminderPrefs | null>;
  /** Counts for each period (by its bounds, inclusive): two counts per period. */
  periodCounts(organizationId: string, periods: ReadonlyArray<{ startDate: IsoDate; endDate: IsoDate }>): Promise<ReminderPeriodCounts[]>;
  /**
   * MUT-611: how the person's own expenses on `organizationIds` entered since `since`, as two counts, never an amount.
   * `byHand`: typed in (capture source app or none) with no receipt filed to them; `shared`: arrived through the phone's share sheet.
   * The store has no payment method, so a card payment cannot be told from cash: this is the closest honest signal for the bank-texts tip.
   */
  expenseEntryCounts(userId: string, organizationIds: readonly string[], since: Date): Promise<{ byHand: number; shared: number }>;
  /** MUT-1229: what the person has already used, over the profiles they own, for the feature ladder. */
  ladderUsage(userId: string, organizationIds: readonly string[]): Promise<LadderUsage>;
  /** The person's own unsorted captures (MUT-66 inbox). */
  unsortedCount(userId: string): Promise<number>;
  /** Customers with an open receivable past its due date (`today` in the profile's zone), not deleted. */
  overdueCustomerCount(organizationId: string, today: IsoDate): Promise<number>;
  /**
   * MUT-603 (plan TD-7): the person's live phone session signed in most recently; null with none. Sign-in, not last seen:
   * every request touches `lastSeenAt`, so the phone asking would always be the latest. A new phone takes over when it signs in.
   */
  latestDeviceSessionId(userId: string, at: Date): Promise<string | null>;
}

// ---- MUT-308 (ADR-360): vendor bills, bill payments and their allocations ----------------------------------------

/** A bill is OPEN until what was paid on it equals its gross (CHECK in Postgres). */
export type BillStatus = 'OPEN' | 'SETTLED';

/**
 * What the firm owes a vendor (firm-books §8.1). Never spend itself: its payments post the expenses (B5). Session only,
 * firm profiles only; Malafat's key never reads it (store guard `bills`).
 */
export interface BillRecord {
  id: string;
  organizationId: string;
  vendorId: string;
  /** The vendor as typed. */
  vendor: string;
  currency: string;
  grossMinor: bigint;
  /** MUT-302's four, split out of the gross; all null = no VAT recorded. */
  vatTreatment: VatTreatment | null;
  vatRateBasisPoints: number | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  issueDate: IsoDate;
  dueDate: IsoDate;
  status: BillStatus;
  /** Σ allocations of POSTED bill payments. Outstanding = gross − paid − credited (bills/state.ts `billOutstanding`). */
  paidMinor: bigint;
  /** MUT-1800 (ADR-529): Σ live supplier credit applications on the bill. */
  creditedMinor: bigint;
  title: string | null;
  /** The vendor's own invoice number. */
  reference: string | null;
  /** MUT-1468: the supplier invoice's allocation number, nine digits; null/absent = none (only an expense made into a bill brings one). */
  allocationNumber?: string | null;
  notes: string | null;
  categoryId: string | null;
  /** Null once that person deleted their account. */
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface CreateBillInput {
  organizationId: string;
  vendorId: string;
  vendor: string;
  currency: string;
  grossMinor: bigint;
  vatTreatment: VatTreatment | null;
  vatRateBasisPoints: number | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  issueDate: IsoDate;
  dueDate: IsoDate;
  title: string | null;
  reference: string | null;
  notes: string | null;
  categoryId: string | null;
  createdByUserId: string;
  /** A READY To-review receipt of this profile to file to the bill in the same transaction (D8); null for none. */
  receiptId: string | null;
  /** MUT-1468: only `bills.createFromExpense` sets it (the expense's own number); absent = none. */
  allocationNumber?: string | null;
}

/**
 * MUT-1468 (epic MUT-1402): an expense that was not paid yet, made a bill in one transaction. The bill is `bill`
 * (bills/from-expense.ts built it from the expense); the expense must still be at `expectedVersion`.
 */
export interface CreateBillFromExpenseInput {
  organizationId: string;
  expenseId: string;
  expectedVersion: number;
  bill: Omit<CreateBillInput, 'receiptId'>;
}

/**
 * `stale`: the expense moved on (version); `refused`: a rule re-checked under the lock (from-expense.ts) refuses it now.
 * The expense's receipts are re-filed to the bill and the expense is soft-deleted, or nothing is written.
 */
export type CreateBillFromExpenseResult =
  | { kind: 'created'; bill: BillRecord; receiptIds: string[] }
  | { kind: 'not_found' }
  | { kind: 'stale'; currentVersion: number }
  | { kind: 'refused'; expense: ExpenseRecord }
  /** An upload on the expense is unfinished: finish or remove it first (as a move, MUT-589). */
  | { kind: 'receipt_not_ready' };

/** Absent = unchanged; null clears an optional field. */
export type UpdateBillPatch = Partial<Pick<CreateBillInput, 'vendorId' | 'vendor' | 'currency' | 'grossMinor' | 'vatTreatment' | 'vatRateBasisPoints' | 'netMinor' | 'vatMinor' | 'issueDate' | 'dueDate' | 'title' | 'reference' | 'notes' | 'categoryId'>>;

/** B308-11: the fields a bill keeps once anything is paid on it. */
export const BILL_MONEY_FIELDS = ['vendorId', 'vendor', 'currency', 'grossMinor', 'vatTreatment', 'vatRateBasisPoints', 'netMinor', 'vatMinor', 'issueDate'] as const satisfies readonly (keyof UpdateBillPatch)[];

/** MUT-1197: one profile and the day its overdue bills are counted as of. */
export interface BillOverdueWindow {
  organizationId: string;
  asOf: IsoDate;
}

export interface BillFilter {
  status?: BillStatus;
  vendorId?: string;
  currency?: string;
  /** Due on or after this day (MUT-1486). */
  dueFrom?: IsoDate;
  /** Due on or before this day. */
  dueOnOrBefore?: IsoDate;
  /** OPEN and due before this day (overdue as of it). */
  overdueAsOf?: IsoDate;
  /** MUT-313: issued (`issueDate`) on or after / on or before this day (the VAT summary's invoice basis). */
  issuedFrom?: IsoDate;
  issuedTo?: IsoDate;
  /** MUT-2014: free-text search (`listSearchOf`): the title, reference, notes, the vendor as typed, the supplier's name or name key, or an amount equal to the gross. */
  search?: ListSearch;
  /** MUT-2014: the gross within this range (minor units of `currency`, which the route requires with it). */
  amountRange?: AmountRange;
  /** MUT-2014: the expense category on the bill. */
  categoryId?: string;
}

/** Soonest due first: (dueDate, id) ascending. */
export interface BillCursor {
  dueDate: IsoDate;
  id: string;
}

export type FileOntoBillResult =
  | { kind: 'filed'; receipt: ExpenseReceiptRecord }
  | { kind: 'not_found' }
  | { kind: 'already_filed' }
  | { kind: 'not_ready' }
  | { kind: 'bill_not_found' }
  | { kind: 'too_many_receipts' };
export type CreateBillResult = { kind: 'created'; bill: BillRecord } | { kind: 'receipt_not_found' } | { kind: 'receipt_not_ready' } | { kind: 'receipt_already_filed' };

export type UpdateBillResult = { kind: 'updated'; bill: BillRecord } | { kind: 'stale'; bill: BillRecord } | { kind: 'has_payments'; bill: BillRecord } | { kind: 'not_found' };

/** MUT-1800: `has_credits` while a live supplier credit is applied to it. */
export type DeleteBillResult = { kind: 'deleted'; bill: BillRecord; changed: boolean } | { kind: 'has_payments' } | { kind: 'has_credits' } | { kind: 'not_found' };

/** BILLPAY-YYYY-NNNN; reversed, never edited (firm-books §8.1). */
export interface BillPaymentRecord {
  id: string;
  organizationId: string;
  number: string;
  /** The one vendor every bill it pays shares (B308-5). */
  vendorId: string;
  currency: string;
  amountMinor: bigint;
  /** = amountMinor while POSTED (B308-4); 0 once REVERSED. */
  allocatedMinor: bigint;
  paidOn: IsoDate;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  status: PaymentStatus;
  reversedAt: Date | null;
  reversalReason: string | null;
  requestId: string | null;
  /** MUT-709's retry rule: sha256 of the recording request's Idempotency-Key. */
  clientRequestKey: string | null;
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  /** MUT-1472 (ADR-482): the card or bank account it was paid from; its posted expenses carry it. Absent or null = none. */
  paymentAccountId?: string | null;
}

/** One bill's share of one payment. Kept after a reversal (history); live while its payment is POSTED. */
export interface BillAllocationRecord {
  id: string;
  organizationId: string;
  billPaymentId: string;
  billId: string;
  amountMinor: bigint;
  /** D9's share of the bill's VAT; null when the bill has no VAT recorded. */
  vatMinor: bigint | null;
  /** The expense this share posted (B5). */
  expenseId: string | null;
  createdAt: Date;
}

export interface BillPaymentView {
  payment: BillPaymentRecord;
  allocations: BillAllocationRecord[];
}

export interface RecordBillPaymentInput {
  organizationId: string;
  currency: string;
  amountMinor: bigint;
  paidOn: IsoDate;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  /** Explicit; or null with `vendorId` for oldest due first (bills/allocate.ts). */
  allocations: { billId: string; amountMinor: bigint }[] | null;
  vendorId: string | null;
  createdByUserId: string;
  requestId: string | null;
  clientRequestKey: string | null;
  /** MUT-1472: the card or bank account it was paid from (checked by the route); absent or null = none. */
  paymentAccountId?: string | null;
  /** MUT-1443 (ADR-493): method CHEQUE only: the cheque it was paid with, written in the same transaction (direction ISSUED). */
  cheque?: NewCheque | null;
  /**
   * MUT-1623 G2: several cheques for these bills. The allocation is planned once for the whole `amountMinor`, then cut
   * in the order sent into one BillPayment per part (its amount, its cheque), all in one transaction; `cheque` is then
   * ignored. The parts add up to `amountMinor` (the route checks). `clientRequestKey` goes on the first payment.
   */
  parts?: ReadonlyArray<{ amountMinor: bigint; cheque: NewCheque }>;
}

export interface BillAllocationRefusal {
  reason: 'AMOUNT_INVALID' | 'ALLOCATION_DUPLICATE' | 'BILL_NOT_FOUND' | 'BILL_NOT_OPEN' | 'BILL_VENDOR_MISMATCH' | 'CURRENCY_MISMATCH' | 'ALLOCATION_EXCEEDS_OUTSTANDING' | 'ALLOCATION_EXCEEDS_PAYMENT' | 'PAYMENT_NOT_FULLY_ALLOCATED';
  billId?: string;
  outstandingMinor?: bigint;
  excessMinor?: bigint;
}

/** `view` is the first payment; `views` every payment written (one, or one per part, in order). */
export type RecordBillPaymentResult = { kind: 'recorded'; view: BillPaymentView; views: BillPaymentView[] } | { kind: 'refused'; error: BillAllocationRefusal };

export type ReverseBillPaymentResult = { kind: 'reversed'; view: BillPaymentView } | { kind: 'already_reversed'; view: BillPaymentView } | { kind: 'not_found' };

export interface BillPaymentFilter {
  billId?: string;
  vendorId?: string;
  status?: PaymentStatus;
}

/** Newest paid first: (paidOn, id) descending. */
export interface BillPaymentCursor {
  paidOn: IsoDate;
  id: string;
}

/**
 * MUT-308 (ADR-360): a firm's bills and what it paid on them. Every write is one transaction under the profile's row
 * lock (Postgres) and writes the audit rows its `audit` callback returns in it. Session only (store guard `bills`).
 */
export interface BillRepository {
  create(input: CreateBillInput, at: Date, audit: (bill: BillRecord) => AuditEventInput[]): Promise<CreateBillResult>;
  /**
   * MUT-1468: makes a live expense a bill (bills/from-expense.ts), under the expense's row lock and the month close:
   * the bill is created, every live receipt on the expense is re-filed to it, and the expense is soft-deleted, all or
   * nothing. `stillAllowed` re-checks the expense as read under the lock (the route's own checks ran on an earlier read).
   */
  createFromExpense(input: CreateBillFromExpenseInput, at: Date, stillAllowed: (expense: ExpenseRecord) => boolean, audit: (bill: BillRecord) => AuditEventInput[]): Promise<CreateBillFromExpenseResult>;
  /** A live bill of this profile, or null. */
  getById(organizationId: string, id: string): Promise<BillRecord | null>;
  list(organizationId: string, filter: BillFilter, page: { limit: number; cursor: BillCursor | null }): Promise<{ items: BillRecord[]; nextCursor: BillCursor | null }>;
  /** MUT-2014: how many live bills the filter keeps, counting no further than `cap` (`count=only`). */
  count(organizationId: string, filter: BillFilter, cap: number): Promise<number>;
  /** Every live OPEN bill of the profile (the payables summary). */
  openBills(organizationId: string): Promise<BillRecord[]>;
  /**
   * MUT-1197: per profile, how many live OPEN bills are overdue as of the window's `asOf` (due before it; the profile's own
   * today), in one query whatever the number of windows. Every window's organization is in the answer (0 when none).
   */
  overdueCounts(windows: readonly BillOverdueWindow[]): Promise<Map<string, number>>;
  /** Optimistic; B308-11: a money field with anything paid is `has_payments`, nothing written. */
  update(organizationId: string, id: string, expectedVersion: number, patch: UpdateBillPatch, at: Date, audit: AuditEventInput[]): Promise<UpdateBillResult>;
  /** Soft; refused while a POSTED payment pays it or a live credit is applied to it (MUT-1800); frees its receipt (TO_REVIEW). Deleted already: `changed: false`. */
  softDelete(organizationId: string, id: string, at: Date, audit: AuditEventInput[]): Promise<DeleteBillResult>;
  /** The live receipts filed to the bill. */
  receipts(organizationId: string, billId: string): Promise<ExpenseReceiptRecord[]>;
  /**
   * MUT-2177 (ADR-643): link a paper: file a READY To-review receipt onto a live bill, under the receipt's and the bill's
   * locks. The bill's money is untouched. At most `maxReceipts` READY files on a bill.
   */
  fileReceipt(organizationId: string, billId: string, receiptId: string, maxReceipts: number): Promise<FileOntoBillResult>;
  /** MUT-2177: unlink a paper: the receipt filed on this bill goes back to To review (the same file, the same row). */
  unfileReceipt(organizationId: string, billId: string, receiptId: string): Promise<{ kind: 'unfiled'; receipt: ExpenseReceiptRecord } | { kind: 'not_found' }>;
  /** The live receipt ids filed to each of these bills, in one read (a list page); a bill with none is absent. */
  receiptIdsOf(organizationId: string, billIds: readonly string[]): Promise<Map<string, string[]>>;
  /** Every allocation on the bill with its payment, newest payment first (POSTED and REVERSED). */
  allocationsOfBill(organizationId: string, billId: string): Promise<{ allocation: BillAllocationRecord; payment: BillPaymentRecord }[]>;
  /**
   * Plans the payment on the bills as they are under the lock (bills/allocate.ts), then numbers it, writes it and its
   * allocations, posts one expense per allocation with its VAT share (bills/posting.ts) and raises each bill's paid.
   * A refusal writes nothing and uses no number.
   */
  recordPayment(input: RecordBillPaymentInput, at: Date, audit: (view: BillPaymentView) => AuditEventInput[]): Promise<RecordBillPaymentResult>;
  findPaymentByClientRequestKey(organizationId: string, clientRequestKey: RequestKeyMatch): Promise<BillPaymentView | null>;
  getPayment(organizationId: string, id: string): Promise<BillPaymentView | null>;
  listPayments(organizationId: string, filter: BillPaymentFilter, page: { limit: number; cursor: BillPaymentCursor | null }): Promise<{ items: BillPaymentView[]; nextCursor: BillPaymentCursor | null }>;
  /** Whole (B308-10): REVERSED, each bill loses that money, each posted expense soft-deleted. */
  reversePayment(organizationId: string, id: string, reason: string, at: Date, audit: (view: BillPaymentView) => AuditEventInput[]): Promise<ReverseBillPaymentResult>;
}

// ---- MUT-1800 (ADR-529): supplier credits ----------------------------------------------------------------------

/** OPEN while any of it is left to apply; APPLIED once all of it is (closed in code; CHECK). */
export type SupplierCreditStatus = 'OPEN' | 'APPLIED';

/**
 * A supplier's credit note as money it owes back, set against its bills or expenses (epic MUT-1402). Positive minor
 * units in its own currency (ADR-004); never a negative bill or expense; never deleted.
 */
export interface SupplierCreditRecord {
  id: string;
  organizationId: string;
  vendorId: string;
  /** The vendor as typed. */
  vendor: string;
  currency: string;
  amountMinor: bigint;
  /** Σ live applications. */
  appliedMinor: bigint;
  issueDate: IsoDate;
  /** The credit note's own number. */
  reference: string | null;
  /** The invoice number it names; used only to suggest a match. */
  referencedNumber: string | null;
  /** As read; unused until MUT-1811 (VAT effect). */
  netMinor: bigint | null;
  vatMinor: bigint | null;
  status: SupplierCreditStatus;
  createdByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One credit's share against one bill or one expense. Append-only: an undo sets `reversedAt`, the row stays. */
export interface SupplierCreditApplicationRecord {
  id: string;
  organizationId: string;
  creditId: string;
  billId: string | null;
  expenseId: string | null;
  amountMinor: bigint;
  /** = the credit's issue date: the day MUT-1810 lowers spend on. */
  appliedOn: IsoDate;
  createdByUserId: string | null;
  createdAt: Date;
  reversedAt: Date | null;
  reversedByUserId: string | null;
}

/** A credit, every application on it (live and reversed, oldest first), and its credit note's receipt. */
export interface SupplierCreditView {
  credit: SupplierCreditRecord;
  applications: SupplierCreditApplicationRecord[];
  receiptId: string | null;
}

export type SupplierCreditTarget = { kind: 'bill'; id: string } | { kind: 'expense'; id: string };

/** Why an application is refused (supplier-credits/state.ts), on the wire as details.reason. */
export type SupplierCreditRefusal = 'AMOUNT_OVER_LEFT' | 'CURRENCY_MISMATCH' | 'ALREADY_APPLIED' | 'TARGET_NOT_LIVE' | 'VENDOR_MISMATCH';

export interface CreateSupplierCreditInput {
  organizationId: string;
  vendorId: string;
  vendor: string;
  currency: string;
  amountMinor: bigint;
  issueDate: IsoDate;
  reference: string | null;
  referencedNumber: string | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  createdByUserId: string;
  /** The CREDIT_NOTE receipt it is made from: READY, live, making no other credit. A To-review one is filed by it. */
  receiptId: string;
  /** A first application in the same transaction; null keeps it open on the supplier. */
  apply: { target: SupplierCreditTarget; amountMinor: bigint } | null;
}

export type CreateSupplierCreditResult =
  | { kind: 'created'; view: SupplierCreditView }
  | { kind: 'receipt_not_found' }
  | { kind: 'receipt_not_ready' }
  | { kind: 'receipt_not_credit_note' }
  | { kind: 'receipt_has_credit'; creditId: string }
  | { kind: 'refused'; reason: SupplierCreditRefusal; leftMinor?: bigint };

export type ApplySupplierCreditResult =
  | { kind: 'applied'; view: SupplierCreditView; application: SupplierCreditApplicationRecord }
  | { kind: 'not_found' }
  | { kind: 'stale'; version: number }
  | { kind: 'refused'; reason: SupplierCreditRefusal; leftMinor?: bigint };

export type ReverseSupplierCreditApplicationResult =
  | { kind: 'reversed'; view: SupplierCreditView; application: SupplierCreditApplicationRecord }
  | { kind: 'already_reversed'; view: SupplierCreditView; application: SupplierCreditApplicationRecord }
  | { kind: 'not_found' };

export interface SupplierCreditFilter {
  vendorId?: string;
  status?: SupplierCreditStatus;
  currency?: string;
}

/** Newest credit first: (issueDate, id) descending. */
export interface SupplierCreditCursor {
  issueDate: IsoDate;
  id: string;
}

/** A live application with its credit, as a bill or an expense lists it. */
export interface SupplierCreditOnTarget {
  application: SupplierCreditApplicationRecord;
  credit: SupplierCreditRecord;
  /** The credit note's receipt. */
  receiptId: string | null;
}

/** What a credit may be set against (supplier-credits/suggest.ts ranks them). */
export interface SupplierCreditCandidates {
  /** Live OPEN bills of the profile in the currency, any vendor (a referenced number may name one). */
  bills: BillRecord[];
  /** Live, counted expenses in the currency in the date window, of the vendor; with credits already on each and their receipts' numbers. */
  expenses: Array<{ expense: ExpenseRecord; creditedMinor: bigint; documentNumbers: string[] }>;
}

/** MUT-1810: a live credit application on an expense in a date range, with what spend reports group by. */
export interface ExpenseCreditInRange {
  applicationId: string;
  expenseId: string;
  currency: string;
  amountMinor: bigint;
  appliedOn: IsoDate;
  categoryId: string | null;
  vendorId: string | null;
  vendor: string | null;
  customerId: string | null;
  projectId: string | null;
}

/**
 * MUT-1800 (ADR-529): every write is one transaction under the profile's row lock (Postgres), re-reading the credit and
 * its target as the lock leaves them, so two applications can never overshoot either; the bill's `creditedMinor` and
 * status and the credit's `appliedMinor` and status move with the application row. Session only (store guard `bills`).
 */
export interface SupplierCreditRepository {
  create(input: CreateSupplierCreditInput, at: Date, audit: (view: SupplierCreditView) => AuditEventInput[]): Promise<CreateSupplierCreditResult>;
  getById(organizationId: string, id: string): Promise<SupplierCreditView | null>;
  /** The credit a receipt made, or null. */
  findByReceipt(organizationId: string, receiptId: string): Promise<SupplierCreditView | null>;
  list(organizationId: string, filter: SupplierCreditFilter, page: { limit: number; cursor: SupplierCreditCursor | null }): Promise<{ items: SupplierCreditView[]; nextCursor: SupplierCreditCursor | null }>;
  /** `expectedVersion` null = no If-Match (never from a route). A refusal writes nothing. */
  apply(organizationId: string, creditId: string, expectedVersion: number | null, target: SupplierCreditTarget, amountMinor: bigint, userId: string, at: Date, audit: (view: SupplierCreditView, application: SupplierCreditApplicationRecord) => AuditEventInput[]): Promise<ApplySupplierCreditResult>;
  /** MUT-1826: files the credit's To-review receipt (Keep as credit on a credit applied in part); a filed one stays as it is. Null when there is no such credit. */
  keep(organizationId: string, creditId: string, at: Date, audit: (view: SupplierCreditView) => AuditEventInput[]): Promise<SupplierCreditView | null>;
  /** Restores the target's left and the credit's; the row stays with `reversedAt`. Twice: `already_reversed`, nothing written. */
  reverseApplication(organizationId: string, creditId: string, applicationId: string, userId: string, at: Date, audit: (view: SupplierCreditView, application: SupplierCreditApplicationRecord) => AuditEventInput[]): Promise<ReverseSupplierCreditApplicationResult>;
  /** The live applications on a bill, oldest first. */
  ofBill(organizationId: string, billId: string): Promise<SupplierCreditOnTarget[]>;
  /** The live applications on an expense, oldest first. */
  ofExpense(organizationId: string, expenseId: string): Promise<SupplierCreditOnTarget[]>;
  /** What is left on the vendor's OPEN credits, per currency (sorted by code); empty when none. */
  leftForVendor(organizationId: string, vendorId: string): Promise<Array<{ currency: string; amountMinor: bigint }>>;
  candidates(organizationId: string, query: { currency: string; vendorId: string | null; vendor: string | null; from: IsoDate; to: IsoDate }): Promise<SupplierCreditCandidates>;
  /** MUT-1810: live applications on live, counted (APPROVED) expenses whose `appliedOn` falls in [from, to], oldest first. */
  expenseCreditsBetween(organizationId: string, from: IsoDate, to: IsoDate): Promise<ExpenseCreditInRange[]>;
}

// ---- MUT-791: bank statement reads ---------------------------------------------

/** MUT-792: REVIEW once a choice is saved, CONFIRMED once MUT-1135's Confirm has written the books. */
export type BankStatementReadStatus = 'PENDING' | 'DONE' | 'FAILED' | 'REVIEW' | 'CONFIRMED';

export interface BankStatementReadRecord {
  id: string;
  organizationId: string;
  uploadedByUserId: string | null;
  /** Null once the file is gone. */
  storageKey: string | null;
  fileSha256: string;
  mimeType: string;
  sizeBytes: number;
  status: BankStatementReadStatus;
  /** A fixed code, never text from the file. */
  failReason: string | null;
  pagesTotal: number | null;
  pagesDone: number;
  /** Claims on the current window. */
  attempts: number;
  leaseUntil: Date | null;
  /** The current window's first claim. */
  firstClaimedAt: Date | null;
  /** The windows read so far; empty once the read ends. */
  windows: StatementWindowRecord[];
  result: StatementReading | null;
  /** Null once CONFIRMED (ADR-510: kept until the person deletes it); Undo sets it again. */
  expiresAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  /** MUT-1495: first and last transaction date (YYYY-MM-DD), once DONE. Optional: absent reads null. */
  periodFrom?: string | null;
  periodTo?: string | null;
  /** MUT-1495: the signed sum, in minor units, of the rows in `summaryCurrency` (negative: net money out). */
  totalMinor?: string | null;
  summaryCurrency?: string | null;
  /** MUT-1135: the Confirm that wrote it to the books, while CONFIRMED. Optional: absent reads null. */
  confirmId?: string | null;
  confirmedAt?: Date | null;
  /** MUT-1472 (ADR-482): the card or bank account this statement is from. Optional: absent reads null. */
  paymentAccountId?: string | null;
  /** MUT-1361 (ADR-536): the AI step's answer for the upload's profile, kept with the read. Optional: absent reads null. */
  aiSuggestions?: StatementAiSuggestions | null;
  /** MUT-1391: `agent` = lines an agent sent (no file, seen by `uploadedByUserId` only). Optional: absent reads `upload`. */
  source?: 'upload' | 'agent';
  /** MUT-1391 (agent only): when the sender first opened it. */
  openedAt?: Date | null;
  /** MUT-1391 (agent only): when its one push was handled. */
  pushedAt?: Date | null;
}

/** MUT-1391: an agent's lines as a review, DONE from the start. */
export interface CreateAgentReviewInput {
  id: string;
  /** Where the record lives; it gives nobody but the sender a way to see it. */
  organizationId: string;
  userId: string;
  linesSha256: string;
  result: StatementReading;
  expiresAt: Date;
  at: Date;
}

/** A window as stored: the OCR lines, with the page each was read on. */
export type StatementWindowRecord = StatementWindow & { pdfText: string | null };

export interface CreateBankStatementReadInput {
  id: string;
  organizationId: string;
  uploadedByUserId: string;
  storageKey: string;
  fileSha256: string;
  mimeType: string;
  sizeBytes: number;
  expiresAt: Date;
  at: Date;
  /** MUT-2180: the live account the person pressed Add on; the job keeps it only when the statement prints no digits. */
  paymentAccountId?: string | null;
}

export type CreateBankStatementReadResult =
  | { kind: 'created'; record: BankStatementReadRecord }
  /** The profile already has a live read of the same file (PENDING or DONE, not expired): that one, nothing written. */
  | { kind: 'exists'; record: BankStatementReadRecord };

export type BankStatementReadClaim = { kind: 'claimed'; record: BankStatementReadRecord } | { kind: 'busy' } | { kind: 'none' };

/** MUT-1472: `paymentAccountId` is the live account whose kind and last 4 digits the reading names (job.ts), or absent. */
export type FinishStatementReadOutcome = { status: 'DONE'; result: StatementReading; pagesDone: number; pagesTotal: number; paymentAccountId?: string | null; aiSuggestions?: StatementAiSuggestions | null } | { status: 'FAILED'; failReason: string };

/** MUT-792: what a person chose for one statement row. */
export type StatementChoice = 'EXPENSE' | 'INCOME' | 'LINK' | 'SKIP';

export interface StatementChoiceRecord {
  rowKey: string;
  /** Null: only the row's profile was chosen (MUT-1358); what to do with the row is still the suggestion for that profile. */
  choice: StatementChoice | null;
  categoryId: string | null;
  customerId: string | null;
  /** The entry a LINK points to: an expense, or (MUT-1831) a To-review receipt Confirm approves as the row's expense; money in (MUT-2558), a recorded payment. */
  link: { kind: 'expense' | 'receipt' | 'payment'; id: string } | null;
  description: string | null;
  occurredOn: IsoDate | null;
  /** Only for a row the reader could not sign: IN is money in, OUT money out. */
  sign: 'IN' | 'OUT' | null;
  /** MUT-1358 (ADR-504): the profile the row goes to when it is not the upload's. Null: the upload's profile. */
  targetProfileId?: string | null;
  updatedAt: Date;
}

/** One row's change in a batch: a record to store, or null to put the row back on its suggestion. */
export interface StatementChoiceChange {
  rowKey: string;
  value: Omit<StatementChoiceRecord, 'rowKey' | 'updatedAt'> | null;
}

export type SaveStatementChoicesResult =
  | { kind: 'saved'; record: BankStatementReadRecord }
  | { kind: 'stale'; record: BankStatementReadRecord }
  /** The read is not DONE or REVIEW (still reading, failed, or confirmed). */
  | { kind: 'not_ready'; record: BankStatementReadRecord }
  | { kind: 'not_found' };

/** MUT-792: a row this profile already took from a statement (written by MUT-1135's Confirm). */
export interface StatementRowKeyRecord {
  rowKeySha256: string;
  /** YYYY-MM of the statement it came from. */
  statementMonth: string;
  entryKind: 'expense' | 'income' | 'link' | 'skip';
}

/** MUT-1135: what one Confirm did, counted. Counts only: never an amount or a description. */
export interface StatementConfirmCounts {
  addedExpense: number;
  addedIncome: number;
  linked: number;
  /** MUT-1831: of `linked`, rows whose To-review receipt was approved as their expense. Absent: none. */
  linkedReceipts?: number;
  /** Every row skipped, duplicates included. */
  skipped: number;
  /** Rows skipped because an earlier statement already took them. */
  duplicates: number;
  /** MUT-1358 (ADR-504): per profile, when any row went to a profile other than the upload's. Absent: all in the upload's. */
  profiles?: StatementProfileCounts[];
}

/** MUT-1358: what one Confirm did in one profile, counted. */
export type StatementProfileCounts = {
  profileId: string;
  addedExpense: number;
  addedIncome: number;
  linked: number;
  skipped: number;
};

/** MUT-1135: one Confirm of a statement read; outlives the read. */
export interface StatementConfirmRecord {
  id: string;
  organizationId: string;
  readId: string | null;
  /** YYYY-MM of the statement. */
  statementMonth: string;
  /** The request's key (a hash), so a retry of the same Confirm answers the same counts. */
  requestKey: string | null;
  counts: StatementConfirmCounts;
  confirmedByUserId: string | null;
  confirmedAt: Date;
  undoneAt: Date | null;
  /** MUT-1472: the account the statement is from, as at Confirm. Optional: absent reads null. */
  paymentAccountId?: string | null;
}

/** MUT-1135: what Confirm writes for one row. The store adds the profile, the person, the capture source and the Confirm's id. */
export type StatementConfirmEntry = { targetProfileId?: string } & (
  | {
      kind: 'expense';
      rowKeySha256: string;
      expense: Omit<CreateExpenseInput, 'organizationId' | 'createdByUserId' | 'captureSource' | 'statementConfirmId'>;
      /**
       * MUT-1831: a row linked to a To-review receipt: the expense is that receipt approved (filed on it with `approved`, its
       * `statementConfirmId` set, so Undo puts it back To review). A receipt no longer To review refuses the Confirm (`link_gone`).
       */
      receipt?: { id: string; approved: ApprovedReceiptFields };
    }
  | { kind: 'income'; rowKeySha256: string; income: Omit<CaptureReceivedInput, 'organizationId' | 'createdByUserId' | 'captureSource' | 'statementConfirmId' | 'clientRequestKey'> }
  | { kind: 'link'; rowKeySha256: string; expenseId: string }
  /**
   * MUT-2558: money in that is a payment already recorded: marked (`statementLinkConfirmId`), nothing else about it changes.
   * It must still be POSTED, on no statement, and be `receivedMinor` (amount less withheld) of `currency`; else `link_gone`.
   */
  | { kind: 'linkPayment'; rowKeySha256: string; paymentId: string; receivedMinor: bigint; currency: string }
  | { kind: 'skip'; rowKeySha256: string }
);

/** What a Confirm made, for its audit rows. */
export interface StatementConfirmMade {
  confirmId: string;
  expenseIds: string[];
  paymentIds: string[];
  linkedExpenseIds: string[];
  /** MUT-2558: the recorded payments rows were linked to. Absent: none. */
  linkedPaymentIds?: string[];
  /** MUT-1831: the To-review receipts approved as expenses (each on one of `expenseIds`). Absent: none. */
  receiptIds?: string[];
  /** MUT-1358: the profile each entry above is in, by id. Absent: all in the upload's profile. */
  profileOf?: Record<string, string>;
}

export interface ConfirmStatementInput {
  organizationId: string;
  readId: string;
  /** The read's version the entries were worked out from; another one is `stale` and nothing is written. */
  expectedVersion: number;
  confirmId: string;
  statementMonth: string;
  requestKey: string | null;
  userId: string;
  at: Date;
  entries: readonly StatementConfirmEntry[];
  counts: StatementConfirmCounts;
  /** MUT-1472: the account the statement is from; stored on the Confirm. Absent = none. */
  paymentAccountId?: string | null;
  /**
   * MUT-1391: the person confirming their agent's review. The read is found only as theirs, its entries carry
   * captureSource `mcp`, and it keeps an expiry (7 days). Absent: an uploaded statement, and only one.
   */
  agentOf?: string;
  /** Written in the same transaction. */
  audit: (made: StatementConfirmMade) => AuditEventInput[];
}

export type ConfirmStatementResult =
  | { kind: 'confirmed'; record: BankStatementReadRecord; confirm: StatementConfirmRecord; made: StatementConfirmMade }
  /** The read is CONFIRMED already: its Confirm, so the caller can tell a retry of the same request from another. */
  | { kind: 'already_confirmed'; record: BankStatementReadRecord; confirm: StatementConfirmRecord | null }
  /** Still reading, or failed. */
  | { kind: 'not_ready'; record: BankStatementReadRecord }
  /** The read moved (a choice was saved meanwhile). */
  | { kind: 'stale'; record: BankStatementReadRecord }
  /** A LINK's expense is no longer a live expense of the profile, or (MUT-1831) its receipt is no longer To review, or (MUT-2558) its payment is gone, changed or on another statement. */
  | { kind: 'link_gone'; expenseId: string }
  | { kind: 'not_found' };

export interface UndoStatementConfirmInput {
  organizationId: string;
  readId: string;
  at: Date;
  /** MUT-1391: as on Confirm. */
  agentOf?: string;
  /** Written in the same transaction. */
  audit: (undone: StatementConfirmMade) => AuditEventInput[];
}

export type UndoStatementConfirmResult =
  | { kind: 'undone'; record: BankStatementReadRecord; confirm: StatementConfirmRecord; made: StatementConfirmMade }
  /**
   * An entry the Confirm made was edited, deleted, waived, given a receipt, an invoice or an allocation: nothing changes.
   * MUT-1831: the receipt Confirm approved as an expense doesn't count, while it is live and still on that expense.
   */
  | { kind: 'too_late'; record: BankStatementReadRecord }
  | { kind: 'not_confirmed'; record: BankStatementReadRecord }
  | { kind: 'not_found' };

/** MUT-2088: one statement read as the schedule sees it. */
export interface StatementScheduleReadRecord {
  id: string;
  paymentAccountId: string;
  status: 'DONE' | 'REVIEW' | 'CONFIRMED';
  createdAt: Date;
  periodTo: string | null;
}

/** MUT-2088: the most reads the schedule looks at (the newest). */
export const SCHEDULE_READS_LIMIT = 500;

/**
 * MUT-1391 (sender only, enforced here and not in the routes): every method that takes an `organizationId` finds uploaded
 * statements only. An agent's review is reached by its own methods, or by passing `agentOf`, the sender's user id.
 */
export interface BankStatementReadRepository {
  /** MUT-1391: one review per person and set of lines: a live one with the same hash is returned instead (`exists`), whatever profile it lives in. */
  createAgentReview(input: CreateAgentReviewInput): Promise<CreateBankStatementReadResult>;
  /** MUT-1391: the sender's own review in any state, or null. */
  getAgentReview(userId: string, id: string): Promise<BankStatementReadRecord | null>;
  /** MUT-1391: the sender's reviews still waiting (not confirmed, not expired at `at`), newest first, at most `limit`. */
  listAgentReviews(userId: string, at: Date, limit: number): Promise<BankStatementReadRecord[]>;
  /** MUT-1391: stamps the first time the sender opened it; later calls change nothing. */
  markAgentReviewOpened(userId: string, id: string, at: Date): Promise<void>;
  /** MUT-1391: waiting reviews nobody opened, created at or before `createdBefore`, whose push was not handled; oldest first. */
  listAgentPushDue(createdBefore: Date, at: Date, limit: number): Promise<BankStatementReadRecord[]>;
  /** MUT-1391: true for the one run that takes the push (still unopened and unhandled). */
  claimAgentPush(id: string, at: Date): Promise<boolean>;
  /** MUT-1391: gives it back: held for quiet hours. */
  releaseAgentPush(id: string): Promise<void>;
  /**
   * MUT-1135: Confirm, one transaction under the read's row lock. Only while the read is DONE or REVIEW at
   * `expectedVersion`. Creates each expense (captureSource 'statement') and Received (origin CAPTURE, captureSource
   * 'statement'), marks each LINK's expense, records every row's key that isn't recorded yet (with this Confirm's id),
   * stores the Confirm, moves the read to CONFIRMED, and appends `audit`. Anything failing writes nothing.
   */
  confirm(input: ConfirmStatementInput): Promise<ConfirmStatementResult>;
  /** MUT-1135: the profile's Confirm, or null. */
  confirmOf(organizationId: string, confirmId: string): Promise<StatementConfirmRecord | null>;
  /**
   * MUT-1135: Undo, one transaction under the read's row lock, only while every entry the Confirm made is untouched:
   * the expenses live at version 1, not waived, with no receipt but the one Confirm approved (MUT-1831); the Received POSTED
   * at version 1, unallocated, with no invoice attached. Then the receipts Confirm approved go back To review (unapproved), the expenses are deleted, the Received reversed as an undone capture (`capture_undo`: gone from every list, as MUT-61's Undo), the LINK marks and the
   * Confirm's own row keys removed, the Confirm marked undone, the read back to REVIEW with its choices; `audit` appended.
   */
  undoConfirm(input: UndoStatementConfirmInput): Promise<UndoStatementConfirmResult>;
  /** MUT-1135: the read's file was removed (Confirm deletes it at once): forget its key, only if it is still that one. */
  fileRemoved(organizationId: string, id: string, storageKey: string): Promise<void>;
  /** MUT-792: the read's stored choices, one per row the person changed. */
  choices(readId: string): Promise<StatementChoiceRecord[]>;
  /**
   * MUT-792: stores a batch in one transaction, only while the read's `version` is `expectedVersion` and it is DONE or
   * REVIEW. The first write moves DONE to REVIEW; every write bumps the version.
   */
  saveChoices(organizationId: string, readId: string, expectedVersion: number, changes: readonly StatementChoiceChange[], by: string, at: Date, agentOf?: string): Promise<SaveStatementChoicesResult>;
  /** MUT-2558: the payments a Confirm's rows recorded or were linked to, in these profiles only. */
  confirmPayments(organizationIds: readonly string[], confirmId: string): Promise<StatementRowPayment[]>;
  /**
   * MUT-2558: the rows other confirmed uploaded statements brought to the profile in `range` (wherever they were uploaded),
   * by the day and money the bank printed. Only statements still kept: a deleted one says nothing.
   */
  confirmedRows(organizationId: string, range: { from: string; to: string }, exceptReadId: string): Promise<ConfirmedStatementRow[]>;
  /** MUT-792: which of these rows (SHA-256 of the row key) the profile already took from a statement. */
  priorRowKeys(organizationId: string, rowKeySha256s: readonly string[]): Promise<StatementRowKeyRecord[]>;
  /** MUT-2550: the same rows with the entry each became (null for a skipped row), for a confirmed statement opened again. */
  rowEntries(organizationId: string, rowKeySha256s: readonly string[]): Promise<Array<{ rowKeySha256: string; entryKind: StatementRowKeyRecord['entryKind']; entryId: string | null }>>;
  /** MUT-792: records rows as taken from a statement (MUT-1135's Confirm writes them; an existing key is replaced). */
  recordRowKeys(organizationId: string, rows: readonly (StatementRowKeyRecord & { entryId: string | null })[], at: Date): Promise<void>;
  /** MUT-792: the account tails of the profile's other reads that are still stored (the accounts it has uploaded). */
  accountTails(organizationId: string, exceptReadId: string): Promise<string[]>;
  /** One write under the profile and file: a live read of the same file is returned instead (`exists`). */
  create(input: CreateBankStatementReadInput): Promise<CreateBankStatementReadResult>;
  /** The profile's read, or null (another profile's is null too). */
  get(organizationId: string, id: string): Promise<BankStatementReadRecord | null>;
  /** MUT-793: the profile's stored reads, newest first, at most `limit` (the portal's Statements list and Home group). */
  listFor(organizationId: string, limit: number): Promise<BankStatementReadRecord[]>;
  /**
   * MUT-2088 (ADR-640): what the statement schedule needs of the profile's reads, newest upload first, at most 500: only
   * those linked to an account and DONE, REVIEW or CONFIRMED. Never the rows (`result`) or the file.
   */
  scheduleReads(organizationId: string): Promise<StatementScheduleReadRecord[]>;
  /** The job's claim: a PENDING read whose lease is free gets one more attempt and a lease until `at + leaseMs`. */
  claim(id: string, at: Date, leaseMs: number): Promise<BankStatementReadClaim>;
  /** Adds a read window and moves `pagesDone`; the attempts, the lease and the give-up clock start over. */
  saveWindow(id: string, version: number, input: { window: StatementWindowRecord; pagesDone: number; pagesTotal: number }, at: Date): Promise<'saved' | 'stale'>;
  /** The read's end: DONE with its result or FAILED with a code; the windows are emptied, the lease cleared. */
  finish(id: string, version: number, outcome: FinishStatementReadOutcome, at: Date): Promise<'saved' | 'stale'>;
  /**
   * MUT-1472 (ADR-482): links the read to one of its profile's accounts (null unlinks). The version does not move: a
   * Confirm worked out from the rows stays valid (the account only adds which card or account paid).
   */
  setPaymentAccount(organizationId: string, id: string, paymentAccountId: string | null, at: Date): Promise<BankStatementReadRecord | null>;
  /** Gives the lease back (a read worth retrying). */
  release(id: string): Promise<void>;
  /** PENDING reads whose lease is free, oldest first. */
  listPendingForSweep(at: Date, limit: number): Promise<BankStatementReadRecord[]>;
  /** Reads past `expiresAt`, oldest first: never a confirmed statement; a confirmed agent review too (MUT-1391: its rows are in the books). */
  listExpired(at: Date, limit: number): Promise<BankStatementReadRecord[]>;
  /** Deletes the read (`agentOf` null: an agent's review whose sender's account is gone, the sweep only); the caller removes its file. Null when there was none (or it is another profile's). */
  remove(organizationId: string, id: string, agentOf?: string | null): Promise<BankStatementReadRecord | null>;
}

/** MUT-950: stored plan-limit changes (billing/plan-limits.ts decides what they mean). */
export interface PlanLimitsRepository {
  /**
   * Every row, cancelled ones too, oldest first. A few dozen at most: changes are made by hand, a few times a year. The
   * Prisma store serves them from a one-minute cache (billing/plan-limits-cache.ts); `fresh` reads the database.
   */
  rows(options?: { fresh?: boolean }): Promise<PlanLimitRow[]>;
  /** Appends the changes and cancels the pending rows they replace, in one transaction; returns the rows it appended. */
  apply(input: { changes: NewPlanLimitChange[]; cancel: { plan: LimitedPlan; field: LimitField }[]; createdBy: string; batchId: string; at: Date }): Promise<PlanLimitRow[]>;
  /** The instant the person last saw plan-limit changes, or null (never). */
  seenAtOf(userId: string): Promise<Date | null>;
  markSeen(userId: string, at: Date): Promise<void>;
}

// ---- MUT-1072 (epic MUT-1067): receipts-by-email senders -------------------

/** One sender (receipt-email/senders.ts holds the rules). The address's key is unique among VERIFIED rows. */
export interface ReceiptEmailSenderRecord {
  id: string;
  /** The account the address belongs to: its owner, or the accountant who added it for a client's profile. */
  userId: string;
  /** The profile its forwards file into. */
  organizationId: string;
  /** As typed, tidied (`displaySenderEmail`). */
  email: string;
  /** `senderEmailKey`: Gmail's dots, `+tags` and googlemail.com folded. */
  emailKey: string;
  status: SenderStatus;
  disabledReason: SenderDisabledReason | null;
  /**
   * HMAC of the latest verification token (auth/sessions.ts sessionDigest); kept after verifying so a second open of the
   * link answers "already confirmed" (it can't verify twice: only a PENDING row verifies). Null for the account email.
   */
  tokenDigest: string | null;
  tokenExpiresAt: Date | null;
  verifiedAt: Date | null;
  /** The account's own sign-in email: added by the server, never deleted, only re-pointed. */
  isAccountEmail: boolean;
  /** The verification mail's language. */
  locale: UserLocale;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewReceiptEmailSender {
  userId: string;
  organizationId: string;
  email: string;
  emailKey: string;
  locale: UserLocale;
  /** PENDING with a token, or VERIFIED (the account email) with none. */
  verified: boolean;
  tokenDigest: string | null;
  tokenExpiresAt: Date | null;
  isAccountEmail: boolean;
  at: Date;
  /** Live senders the account may hold (SENDERS_PER_ACCOUNT_MAX). */
  max: number;
}

export type AddReceiptEmailSenderResult =
  | { kind: 'created'; sender: ReceiptEmailSenderRecord }
  /** The account already has a live sender with this key. */
  | { kind: 'exists'; sender: ReceiptEmailSenderRecord }
  /** Another account holds the key VERIFIED. */
  | { kind: 'taken' }
  | { kind: 'limit'; count: number };

export type VerifyReceiptEmailSenderResult =
  | { kind: 'verified'; sender: ReceiptEmailSenderRecord }
  /** No sender with this token (unknown, replaced by a resend, removed), or one that is paused. */
  | { kind: 'not_found' }
  /** The link was used already: the sender is VERIFIED. */
  | { kind: 'already'; sender: ReceiptEmailSenderRecord }
  | { kind: 'expired'; sender: ReceiptEmailSenderRecord }
  /** Another account verified the key first. */
  | { kind: 'taken'; sender: ReceiptEmailSenderRecord };

export interface ReceiptEmailSenderRepository {
  /** MUT-1077: when the person dismissed the first-run card (users.receiptEmailIntroSeenAt); null = not yet. Never an error for an unknown user. */
  introSeenOf(userId: string): Promise<Date | null>;
  /** MUT-1077: records the dismissal (first time only; later calls keep the first date). */
  markIntroSeen(userId: string, at: Date): Promise<Date | null>;
  /** MUT-1141: whether receipts by email is on for the account (users.receiptEmailOffAt is null). Never an error for an unknown user (on). */
  enabledOf(userId: string): Promise<boolean>;
  /** MUT-1141: turns the account's receipts by email on or off; returns the state now. Same answer when already there. */
  setEnabled(userId: string, enabled: boolean, at: Date): Promise<boolean>;
  /** MUT-1142: records the account's first approved emailed receipt; true only for the call that recorded it (once per account, race-safe). */
  markFirstEmailApproved(userId: string, at: Date): Promise<boolean>;
  /** The account's senders, every status, oldest first. */
  listForUser(userId: string): Promise<ReceiptEmailSenderRecord[]>;
  /** Live senders of other accounts pointing to these profiles (an accountant's, on a client's books), oldest first. */
  listOthersForOrganizations(userId: string, organizationIds: readonly string[]): Promise<ReceiptEmailSenderRecord[]>;
  getById(id: string): Promise<ReceiptEmailSenderRecord | null>;
  findByTokenDigest(tokenDigest: string): Promise<ReceiptEmailSenderRecord | null>;
  /** The VERIFIED sender with this key, whichever account holds it (the intake's match, MUT-1073). */
  findVerifiedByKey(emailKey: string): Promise<ReceiptEmailSenderRecord | null>;
  /**
   * One transaction, under a lock on the account: refuses a key another account holds VERIFIED (`taken`), returns the
   * account's own live sender with the key (`exists`), refuses past `max` live senders (`limit`), else inserts.
   */
  add(input: NewReceiptEmailSender): Promise<AddReceiptEmailSenderResult>;
  /** A fresh token for a PENDING sender (resend); null when it isn't PENDING any more. */
  reissue(input: { id: string; tokenDigest: string; tokenExpiresAt: Date; at: Date }): Promise<ReceiptEmailSenderRecord | null>;
  /** PENDING with an unexpired token → VERIFIED (single use: a VERIFIED row answers `already`), in one transaction. */
  verify(input: { tokenDigest: string; at: Date }): Promise<VerifyReceiptEmailSenderResult>;
  /** Points the sender at another profile; a sender paused for access comes back as it was (VERIFIED or PENDING). */
  setProfile(input: { id: string; organizationId: string; at: Date }): Promise<ReceiptEmailSenderRecord | null | 'taken'>;
  /** Pauses a live sender (access lost); null when there was none. */
  disable(input: { id: string; reason: SenderDisabledReason; at: Date }): Promise<ReceiptEmailSenderRecord | null>;
  /** Un-pauses a sender paused for access (never REMOVED) that had been verified; `taken` when another account verified the key meanwhile. */
  restore(input: { id: string; at: Date }): Promise<ReceiptEmailSenderRecord | null | 'taken'>;
  /** Deletes the sender (never the account email: the route refuses it). */
  remove(id: string): Promise<boolean>;
}

/** MUT-1093: one ECB reference rate on one day, per 1 `base` (EUR). `rate` is a canonical decimal string, never a float. */
export interface FxDailyRateRecord {
  /** The day asked for (YYYY-MM-DD). */
  date: string;
  base: string;
  quote: string;
  rate: string;
  /** The day the ECB published it: the last business day on or before `date`. */
  publishedOn: string;
  /** BLEND (MUT-2421): EGP, LBP and KWD, stored per 1 USD; `publishedOn` is the newest source day. */
  source: 'ECB' | 'BLEND';
  fetchedAt: Date;
}

export interface FxDailyRateRepository {
  get(date: string, base: string, quote: string): Promise<FxDailyRateRecord | null>;
  /** Insert or replace one (date, base, quote); the same published rate written twice changes nothing. */
  put(record: FxDailyRateRecord): Promise<void>;
}

/** MUT-667 (ADR-544): one Bank of Israel representative rate: shekels per 1 unit of `currency`, as published on a day. */
export interface RepresentativeRateRecord {
  currency: string;
  /** YYYY-MM-DD, the day the Bank published it. */
  publishedOn: string;
  /** A canonical 8-decimal string, never a float. */
  rate: string;
  source: 'BOI';
  fetchedAt: Date;
}

export interface RepresentativeRateRepository {
  /** The latest rate of `currency` published on or before `date`, or null. */
  latestOnOrBefore(currency: string, date: string): Promise<RepresentativeRateRecord | null>;
  /** Stores what the Bank published; a (currency, day) already stored is kept as it is (a published rate never changes). */
  putMany(records: RepresentativeRateRecord[]): Promise<void>;
}

// ---- MUT-1060 (epic MUT-1055, ADR-432): the books check ----

/** What one run reads of a profile (plan D2); snapshot.ts turns it into the engine's pure `Snapshot`. */
export interface BooksCheckSnapshotRows {
  /**
   * Live READY receipts: every To-review one, every one created at or after `receiptsCreatedSince` (copies and pairs),
   * and every one on an expense in the window (so an expense's receipts are all known).
   */
  receipts: ExpenseReceiptRecord[];
  /** Live expenses dated on or after `expensesFrom`. */
  expenses: ExpenseRecord[];
  /** Live conversions dated on or after `conversionsFrom`. */
  conversions: ConversionRecord[];
  /** The profile's vendors, each with its names' keys. */
  vendors: Array<{ id: string; registrationKey: string | null; lastCategoryId: string | null; nameKeys: string[] }>;
  /** MUT-1422: the live bills R11 and R12 read: every OPEN one, and every SETTLED one a posted payment paid on or after `expensesFrom`. */
  bills: BooksCheckBillRow[];
  /** MUT-1662 (R14): owed items written off on or after `expensesFrom` that an issued tax invoice stands for; empty unless `bounds.withWrittenOff`. */
  writtenOff: BooksCheckWrittenOffRow[];
}

/** MUT-1662 (R14): one written-off owed item with the number of its tax invoice. */
export interface BooksCheckWrittenOffRow {
  id: string;
  version: number;
  currency: string;
  writtenOffMinor: bigint;
  writtenOffOn: IsoDate;
  taxInvoiceNumber: number;
  /** The customer's name, for the row to draw; null when it has none. */
  customerName: string | null;
}

/** MUT-1422: one bill for the books check, with the last day a posted payment paid it. */
export interface BooksCheckBillRow {
  id: string;
  vendor: string;
  currency: string;
  grossMinor: bigint;
  dueDate: IsoDate;
  status: BillStatus;
  lastPaidOn: IsoDate | null;
}

export interface BooksCheckSnapshotBounds {
  expensesFrom: IsoDate;
  conversionsFrom: IsoDate;
  receiptsCreatedSince: Date;
  /** MUT-1662 (R14, WRITE_OFF on): also read the written-off owed items that carry a tax invoice. */
  withWrittenOff?: boolean;
}

/** MUT-1364 (R8, ADR-502): what can match in the person's other profiles: these file hashes, these amounts, the same window. */
export interface BooksCheckSiblingFilter {
  hashes: readonly string[];
  /** Minor units; the engine narrows to (currency, amount) itself. */
  amounts: readonly bigint[];
  /** MUT-2764: expenses to read whatever their amount (their papers carry one of the profile's numbers), same window. */
  expenseIds?: readonly string[];
  bounds: Pick<BooksCheckSnapshotBounds, 'expensesFrom' | 'receiptsCreatedSince'>;
}

/** MUT-1364: one sibling profile's rows that can match, and which live READY receipts sit on those expenses. */
export interface BooksCheckSiblingRows {
  organizationId: string;
  /** Live READY receipts with one of the hashes, under the snapshot's receipt rule (To review, recent, or on an expense in the window). */
  receipts: ExpenseReceiptRecord[];
  /** Live expenses dated on or after `expensesFrom` with one of the amounts. */
  expenses: ExpenseRecord[];
  /** Live READY receipts filed on those expenses (ids only, for "both carry a receipt"). */
  receiptsOnExpenses: Array<{ id: string; expenseId: string }>;
}

export interface BooksCheckRunRecord {
  id: string;
  organizationId: string;
  trigger: RunTrigger;
  uploadBatchId: string | null;
  status: RunStatus;
  engineVersion: number;
  /** Null while RUNNING, and on a FAILED run. */
  counts: RunCounts | null;
  startedAt: Date;
  finishedAt: Date | null;
  requestedByUserId: string | null;
}

export interface BooksCheckFindingRecord {
  id: string;
  runId: string;
  organizationId: string;
  rule: Rule;
  confidence: Confidence;
  subjectKey: string;
  dataFingerprint: string;
  subjectOn: IsoDate | null;
  refs: FindingRefs;
  action: FindingAction;
  actionArgs: Finding['actionArgs'];
  status: FindingStatus;
  appliedAt: Date | null;
  appliedByUserId: string | null;
  fixAllId: string | null;
}

/**
 * MUT-1094: one step an apply took, and what reverses it (`version` = the record's version right after the step).
 * MUT-1364: `organizationId` names the profile of a step R8 took in the pair's other profile; absent = the finding's own.
 */
export type BooksCheckUndoStep = (
  | ({ op: 'splitPayments' } & PaymentJoin)
  | { op: 'unfile'; receiptId: string; expenseId: string; version: number }
  | { op: 'restoreReceipt'; receiptId: string; version: number }
  | { op: 'restoreExpense'; expenseId: string; version: number; receipts: Array<{ id: string; version: number }> }
  | { op: 'patch'; expenseId: string; version: number; before: Record<string, string | number | null> }
  | ({ op: 'resolution' } & BooksCheckResolutionUndo)
) & { organizationId?: string };

/** MUT-2819: one expense as a resolution writes it. Listed with no change, it is only checked (its version, and its pictures). */
export interface BooksCheckExpenseChange {
  id: string;
  version: number;
  patch?: UpdateExpensePatch;
  /** Soft-delete it; every READY receipt on it must be listed in the receipts, or the write is stale. */
  remove?: boolean;
  /** Undo of `remove`. */
  restore?: boolean;
}

/** MUT-2819: one receipt as a resolution writes it. */
export interface BooksCheckReceiptChange {
  id: string;
  version: number;
  /** The expense it is filed on after the write; null puts it back To review; `'new'` the expense this write creates. */
  expenseId?: string | null;
  /** Soft-delete it (restorable until `purgeAfter`). */
  remove?: boolean;
  restore?: boolean;
  approved?: ApprovedReceiptFields;
}

/** MUT-2819: what takes a resolution back, as stored on the finding (money as decimal strings). */
export interface BooksCheckResolutionUndo {
  expenses: Array<{ id: string; version: number; before?: Record<string, string | number | null>; remove?: boolean; restore?: boolean }>;
  receipts: Array<{ id: string; version: number; expenseId?: string | null; remove?: boolean; restore?: boolean }>;
  /** The subject whose dismissal the resolution wrote, to drop again. */
  forget?: string;
}

export interface BooksCheckResolutionInput {
  organizationId: string;
  userId: string;
  at: Date;
  /** OPEN → APPLIED on a resolve, APPLIED → UNDONE on its Undo; the whole write is refused when it moved. */
  finding: { id: string; from: 'OPEN' | 'APPLIED' };
  create?: CreateExpenseInput;
  expenses: BooksCheckExpenseChange[];
  receipts: BooksCheckReceiptChange[];
  /** Deleted receipts stay restorable until this. */
  purgeAfter: Date;
  maxReceipts: number;
  remember?: { subjectKey: string; dataFingerprint: string };
  forget?: string;
}

export type BooksCheckResolutionResult =
  | { kind: 'done'; createdExpenseId: string | null }
  /** A record moved, or is not there as expected. */
  | { kind: 'stale' }
  /** A deleted receipt is past its restore window. */
  | { kind: 'gone' }
  | { kind: 'not_open' }
  | { kind: 'posted' }
  | { kind: 'too_many_receipts' };

export interface BooksCheckFixAllRecord {
  id: string;
  runId: string;
  organizationId: string;
  appliedByUserId: string | null;
  appliedAt: Date;
  undoneAt: Date | null;
  findingIds: string[];
}

/**
 * MUT-1219: what the books-check views draw of a receipt a finding names (`books-check/subjects.ts` makes the wire shape).
 * Only these columns are read: no notes, no hashes, no storage key.
 */
export type BooksCheckReceiptSubjectRow = Pick<ExpenseReceiptRecord, 'id' | 'filename' | 'mimeType' | 'status' | 'scanStatus' | 'filingStatus' | 'expenseId' | 'suggested' | 'approved' | 'documentKind'>;

/** MUT-1219: what the views draw of an expense a finding names; `readyReceipts` = its live READY receipts. */
export type BooksCheckExpenseSubjectRow = Pick<ExpenseRecord, 'id' | 'vendor' | 'amountMinor' | 'currency' | 'occurredOn' | 'categoryId'> & {
  occurredTime: string | null;
  billId: string | null;
  billPaymentId: string | null;
  readyReceipts: number;
  /** MUT-2819: what the side-by-side comparison draws and locks. */
  notes: string | null;
  vatMinor: bigint | null;
  statementConfirmId: string | null;
  statementLinkConfirmId: string | null;
  /** Its READY receipts, oldest first. */
  pictures: Array<Pick<ExpenseReceiptRecord, 'id' | 'mimeType' | 'status' | 'scanStatus'>>;
};

/** MUT-1094: a guarded write's outcome: done, the version moved (`stale`), or the row is gone or not in that state. */
export type CheckWrite<T = { version: number }> = ({ kind: 'done' } & T) | { kind: 'stale' } | { kind: 'not_found' };

export interface StartBooksCheckRunInput {
  organizationId: string;
  trigger: RunTrigger;
  uploadBatchId: string | null;
  engineVersion: number;
  requestedByUserId: string | null;
  startedAt: Date;
}

export interface BooksCheckRepository {
  /** One profile's rows for a run, in a few indexed reads (no row per row). */
  snapshot(organizationId: string, bounds: BooksCheckSnapshotBounds): Promise<BooksCheckSnapshotRows>;
  /**
   * MUT-1364 (R8): the rows of `organizationIds` (the person's other profiles, siblings.ts) that can match this profile's:
   * two indexed reads per call, whatever the number of profiles. Another profile's rows: the caller passes siblings only.
   */
  siblingRows(organizationIds: readonly string[], filter: BooksCheckSiblingFilter): Promise<BooksCheckSiblingRows[]>;
  /** The profile's dismissed subjects and the fingerprint each was dismissed at. */
  dismissals(organizationId: string): Promise<Array<{ subjectKey: string; dataFingerprint: string }>>;
  /**
   * Begin a run, one at a time per profile (under the profile's advisory lock in Postgres): a RUNNING run started after
   * `staleBefore` is returned as it is (`created: false`); an older RUNNING one is a run that died and becomes FAILED. With
   * `uploadBatchId`, a run that batch already has (any status) is returned instead (one run per batch, unique index).
   */
  startRun(input: StartBooksCheckRunInput, staleBefore: Date): Promise<{ run: BooksCheckRunRecord; created: boolean }>;
  /**
   * In one transaction: the run's findings are inserted OPEN, the OPEN findings of the profile's earlier runs become
   * STALE, and the run becomes DONE with its counts. Null when the run is not RUNNING (it was given up on meanwhile).
   */
  finishRun(runId: string, findings: readonly Finding[], counts: RunCounts, finishedAt: Date): Promise<BooksCheckRunRecord | null>;
  /** RUNNING → FAILED; the profile's earlier findings stay as they were. */
  failRun(runId: string, finishedAt: Date): Promise<void>;
  /** The newest DONE run and its OPEN findings (by rule, then subjectKey); null before the first one. */
  latest(organizationId: string): Promise<{ run: BooksCheckRunRecord; findings: BooksCheckFindingRecord[] } | null>;
  /** The newest run of the profile in any status (a RUNNING one included), for "is one running". */
  newestRun(organizationId: string): Promise<BooksCheckRunRecord | null>;
  /** OPEN findings of the newest DONE run that name any of these receipts (the receipts' `checks`). */
  openFindingsForReceipts(organizationId: string, receiptIds: readonly string[]): Promise<BooksCheckFindingRecord[]>;
  /** MUT-1061: one run by id, on any profile (the job acts for no principal). */
  getRun(runId: string): Promise<BooksCheckRunRecord | null>;
  /** MUT-1061: every finding a run stored, whatever its status since (a batch's summary). */
  findingsOfRun(organizationId: string, runId: string): Promise<BooksCheckFindingRecord[]>;
  /** MUT-1061: the run an upload batch has, if any. */
  runForBatch(organizationId: string, uploadBatchId: string): Promise<BooksCheckRunRecord | null>;
  /**
   * MUT-1061: an upload batch's live READY receipts and how many are still being read (`readStatus` or `aiReadStatus`
   * PENDING) or ended FAILED. Ids sorted.
   */
  batchReceipts(organizationId: string, uploadBatchId: string): Promise<{ receiptIds: string[]; pending: number; failed: number }>;
  /**
   * MUT-1061: batches whose reads have all ended and that have no run yet: at least `minSize` live READY receipts with
   * the same upload batch, the newest created at or after `since`, none PENDING. At most `limit`, oldest first. The
   * sweep's way to close a batch a missed trigger left open.
   */
  settledBatchesWithoutRun(since: Date, minSize: number, limit: number): Promise<Array<{ organizationId: string; uploadBatchId: string }>>;

  // ---- MUT-1094: apply, dismiss, Fix all, Undo ----
  getFinding(organizationId: string, id: string): Promise<BooksCheckFindingRecord | null>;
  /** The current versions of these live receipts and expenses (a deleted or missing one is absent), for the fingerprint. */
  versionsOf(organizationId: string, receiptIds: readonly string[], expenseIds: readonly string[]): Promise<Array<{ id: string; version: number }>>;
  /** OPEN → APPLIED with its undo steps (and its Fix all); false when it was no longer OPEN. */
  markApplied(id: string, change: { at: Date; userId: string; inverse: BooksCheckUndoStep[]; fixAllId?: string | null }): Promise<boolean>;
  /** Sets a status: OPEN → STALE or DISMISSED, APPLIED → UNDONE, DISMISSED → OPEN (MUT-1062). False when the finding was not in `from`. */
  setFindingStatus(id: string, from: 'OPEN' | 'APPLIED' | 'DISMISSED', to: 'STALE' | 'DISMISSED' | 'UNDONE' | 'OPEN'): Promise<boolean>;
  /** Upsert the profile's dismissal of a subject at this fingerprint. */
  dismiss(organizationId: string, subjectKey: string, dataFingerprint: string, userId: string, at: Date): Promise<void>;
  /** MUT-1062: drops the profile's dismissal of a subject (Restore); nothing when there is none. */
  undismiss(organizationId: string, subjectKey: string): Promise<void>;
  /** MUT-1062: the findings behind the profile's dismissals that still hold (same fingerprint): DISMISSED, newest run first per subject, by rule then subjectKey. */
  dismissedFindings(organizationId: string): Promise<BooksCheckFindingRecord[]>;
  /** The undo steps an applied finding stored (null before an apply). */
  inverseOf(id: string): Promise<BooksCheckUndoStep[] | null>;
  createFixAll(input: { runId: string; organizationId: string; userId: string; at: Date; findingIds: string[] }): Promise<BooksCheckFixAllRecord>;
  getFixAll(organizationId: string, id: string): Promise<BooksCheckFixAllRecord | null>;
  /** Sets `undoneAt` once; false when already undone. */
  markFixAllUndone(id: string, at: Date): Promise<boolean>;
  /** A receipt deleted by the books check: `deletedAt`, `purgeAfter` and version + 1, only at `expectedVersion`. */
  deleteReceipt(organizationId: string, receiptId: string, expectedVersion: number, at: Date, purgeAfter: Date): Promise<CheckWrite>;
  /** Undo of that: a deleted receipt whose file is still kept (`purgeAfter > at`) comes back, version + 1. */
  restoreReceipt(organizationId: string, receiptId: string, expectedVersion: number, at: Date): Promise<CheckWrite | { kind: 'gone' }>;
  /** Undo of a file: a FILED receipt on `expenseId` goes back To review, version + 1. */
  unfileReceipt(organizationId: string, receiptId: string, expenseId: string, expectedVersion: number): Promise<CheckWrite>;
  /**
   * An extra expense the books check deleted: soft-deleted, version + 1, and its READY receipts back To review (each
   * version + 1), only at `expectedVersion` and never one a bill posted (`posted`).
   */
  deleteExpense(organizationId: string, expenseId: string, expectedVersion: number, at: Date): Promise<CheckWrite<{ version: number; receipts: Array<{ id: string; version: number }> }> | { kind: 'posted' }>;
  /** Undo of that: the expense comes back (version + 1) and the receipts it lost file onto it again while unchanged. */
  restoreExpense(organizationId: string, expenseId: string, expectedVersion: number, receipts: ReadonlyArray<{ id: string; version: number }>, at: Date): Promise<CheckWrite>;
  /**
   * MUT-1219: the live receipts and expenses of this profile among these ids, for the report's `subjects`; deleted or
   * another profile's are absent. One read per table. `expensesWithReceipt` (an accountant's view, store-guard.ts) keeps
   * only expenses with a READY receipt.
   */
  subjects(organizationId: string, receiptIds: readonly string[], expenseIds: readonly string[], options?: { expensesWithReceipt?: boolean }): Promise<{ receipts: BooksCheckReceiptSubjectRow[]; expenses: BooksCheckExpenseSubjectRow[] }>;
  /**
   * MUT-2819: every write of one resolution (or of its Undo) in one transaction, with the finding's status: all or
   * nothing. Each listed record must still be at its version. Throws PeriodClosed when a month it touches is closed.
   * The stored Undo step is built from what each record was.
   */
  commit(input: BooksCheckResolutionInput): Promise<BooksCheckResolutionResult>;
  /** The daily prune: receipts whose kept file may go now. */
  receiptsDuePurge(now: Date, limit: number): Promise<Array<{ id: string; storageKey: string }>>;
  /** After the file went: `purgeAfter` cleared, so the receipt can no longer be restored. */
  markReceiptPurged(id: string): Promise<void>;
}

// ---- MUT-1073 (epic MUT-1067, ADR-390): receipts by email, the intake ----

/** Closed in email/inbound/outcomes.ts (`StoredOutcome`); repeated here so the ports import nothing from the pipeline. */
export type InboundEmailOutcome = 'RECEIVED' | 'FILED' | 'DUPLICATE' | 'OVER_CAP' | 'EXPIRED' | 'NOT_A_PURCHASE' | 'GMAIL_CONFIRMATION' | 'NO_RECEIPT';
export type InboundEmailMode = 'MANUAL' | 'AUTO';

export interface InboundEmailRecord {
  id: string;
  userId: string;
  organizationId: string;
  senderId: string | null;
  messageIdHash: string;
  /** = messageIdHash; null on a DUPLICATE row. */
  dedupeKey: string | null;
  subjectKey: string;
  outcome: InboundEmailOutcome;
  mode: InboundEmailMode;
  subject: string | null;
  originalDate: Date | null;
  receiptCount: number;
  ignoredCount: number;
  rawStorageKey: string | null;
  heldUntil: Date | null;
  filedAt: Date | null;
  shop?: string | null;
  orderRefHash?: string | null;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewInboundEmail {
  /** The quarantine id the webhook gave it: a retried task finds its own row by it. */
  id: string;
  userId: string;
  organizationId: string;
  senderId: string | null;
  messageIdHash: string;
  /** False for a DUPLICATE row (no dedupeKey). */
  dedupe: boolean;
  subjectKey: string;
  outcome: 'RECEIVED' | 'DUPLICATE' | 'NO_RECEIPT' | 'NOT_A_PURCHASE';
  /** MUT-1074: the known shop and a hash of its order reference (the same order files once per profile). */
  shop?: string | null;
  orderRefHash?: string | null;
  mode: InboundEmailMode;
  subject: string | null;
  originalDate: Date | null;
  ignoredCount: number;
  rawStorageKey: string | null;
  receivedAt: Date;
}

/** `exists`: this profile already holds that Message-ID (a provider retry: the same row when `exists.id` is ours). */
export type StartInboundEmailResult = { kind: 'created'; email: InboundEmailRecord } | { kind: 'exists'; email: InboundEmailRecord };

export interface InboundIntakeReceipt {
  /** Chosen by the caller, so the bytes are written under `receiptStorageKey(org, id)` before the transaction. */
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  contentSha256: string;
  /** MUT-56: the stored object's generation, pinned like an upload's `complete` (the scan reads exactly these bytes). */
  objectGeneration: string | null;
}

export interface FileInboundEmailInput {
  inboundEmailId: string;
  organizationId: string;
  uploadedByUserId: string;
  receivedOn: string;
  receipts: readonly InboundIntakeReceipt[];
  /** The read state the receipts start in (reader.decide); null = NONE (no reader on this server). */
  read: ReceiptReadRequest | null;
  /** The payer's stamp: one EMAIL_RECEIPT per receipt, all or none under `cap`. */
  usage: UsageStamp;
  usageDetail: InboundEmailMode;
  /** hardCapOf(plan, 'EMAIL_RECEIPTS', …). */
  cap: number | null;
  /** The outcomes it may be filed from: RECEIVED (the task) or OVER_CAP (a release). */
  from: readonly ('RECEIVED' | 'OVER_CAP')[];
  requestId: string | null;
}

export type FileInboundEmailResult =
  | { kind: 'filed'; email: InboundEmailRecord; receipts: ExpenseReceiptRecord[] }
  /** Not in a `from` outcome any more (filed by a racing task or release, expired, gone): nothing written. */
  | { kind: 'not_open'; email: InboundEmailRecord | null }
  /** The meter has no room for all of them: nothing written. */
  | { kind: 'cap_reached'; used: number; cap: number };

export interface SettleInboundEmail {
  outcome: Exclude<InboundEmailOutcome, 'RECEIVED'>;
  /** Only from these outcomes (a conditional transition under the row lock); null result otherwise. */
  from: readonly InboundEmailOutcome[];
  receiptCount?: number;
  ignoredCount?: number;
  heldUntil?: Date | null;
  rawStorageKey?: string | null;
}

export interface InboundEmailRepository {
  /** Insert, or answer the row this profile already holds for that Message-ID (a DUPLICATE row always inserts). */
  start(input: NewInboundEmail, at: Date): Promise<StartInboundEmailResult>;
  getById(id: string): Promise<InboundEmailRecord | null>;
  /** MUT-1143: the kept original's storage key of this profile's email (null: not this profile's, or no .eml kept any more). A person's read. */
  keptOriginal(organizationId: string, id: string): Promise<{ id: string; rawStorageKey: string } | null>;
  /** MUT-1074: whether this profile already holds an email of this shop and order reference that filed (or is filing) receipts, other than `exceptId`. */
  orderSeen(organizationId: string, shop: string, orderRefHash: string, exceptId: string): Promise<boolean>;
  /**
   * One transaction: lock the row; refuse unless its outcome is in `from`; insert the receipts READY and To review with
   * source EMAIL; record one EMAIL_RECEIPT each under `cap` (UsageCapReached rolls all back: `cap_reached`); the row
   * becomes FILED with its count. Two emails at cap − 1 file exactly one; a retry or a racing release files nothing.
   */
  file(input: FileInboundEmailInput, at: Date): Promise<FileInboundEmailResult>;
  /** A conditional outcome change (HELD, DUPLICATE, EXPIRED, …); null when the row isn't in a `from` outcome. */
  settle(id: string, change: SettleInboundEmail, at: Date): Promise<InboundEmailRecord | null>;
  /** Recent emails: this person's rows, newest first (never a GMAIL_CONFIRMATION row: those are `listGmailConfirmations`). */
  listForUser(userId: string, limit: number): Promise<InboundEmailRecord[]>;
  /** OVER_CAP rows not yet expired (`heldUntil > now`), oldest first; one payer's (`subjectKey`) or everyone's. */
  listHeld(scope: { subjectKey?: string }, now: Date, limit: number): Promise<InboundEmailRecord[]>;
  /** OVER_CAP rows whose hold ended (`heldUntil <= now`), oldest first. */
  listHeldExpired(now: Date, limit: number): Promise<InboundEmailRecord[]>;
  /** RECEIVED rows older than `before` (a task that died mid-way), oldest first, for the maintenance job to retry. */
  listStuck(before: Date, limit: number): Promise<InboundEmailRecord[]>;
  /** Deletes outcome-only rows (no receipt points at them; not RECEIVED or OVER_CAP) received before `before`. */
  deleteOutcomeRowsBefore(before: Date): Promise<number>;
  /** The live receipts filed from each email, oldest first. */
  receiptIdsOf(ids: readonly string[]): Promise<Map<string, string[]>>;
  /**
   * MUT-1088: keeps Gmail's forwarding confirmation as a GMAIL_CONFIRMATION row (the link sealed, `expiresAt` 7 days on).
   * One per Message-ID per profile: `exists` for a provider retry, so the notice goes once.
   */
  saveGmailConfirmation(input: NewGmailConfirmation, at: Date): Promise<'created' | 'exists'>;
  /** MUT-1088: this person's confirmations not yet expired (`expiresAt > now`), newest first. */
  listGmailConfirmations(userId: string, now: Date): Promise<GmailConfirmationRecord[]>;
  /** MUT-1088: deletes one of this person's confirmations (dismissed after the tap); false when it isn't theirs or is gone. */
  dismissGmailConfirmation(userId: string, id: string): Promise<boolean>;
  /** MUT-1088: deletes confirmations whose 7 days ended (the sealed link goes with them). */
  deleteExpiredGmailConfirmations(now: Date): Promise<number>;
}

/** MUT-1088: Gmail's forwarding confirmation for a verified sender, as stored. */
export interface NewGmailConfirmation {
  /** The quarantine id the webhook gave the mail. */
  id: string;
  userId: string;
  organizationId: string;
  senderId: string;
  messageIdHash: string;
  subjectKey: string;
  /** TokenBox-sealed JSON `{code, url}` (receipt-email/gmail-confirmations.ts); never stored in the clear. */
  sealed: string;
  expiresAt: Date;
  receivedAt: Date;
}

export interface GmailConfirmationRecord {
  id: string;
  userId: string;
  senderId: string | null;
  sealed: string;
  expiresAt: Date;
  receivedAt: Date;
}

// ---- MUT-980 (epic MUT-977): accountant message templates ----

export type AccountantMessageLocale = 'ar' | 'en' | 'he';
export type AccountantMessageBodies = Partial<Record<AccountantMessageLocale, string>>;

/** A template as the accountant reads it: the bodies are those of `version` (the current one unless one was asked for). */
export interface AccountantMessageTemplateRecord {
  id: string;
  accountantUserId: string;
  name: string;
  /** The latest version of the template; `version` below is the one these bodies belong to. */
  currentVersion: number;
  version: number;
  bodies: AccountantMessageBodies;
  copiedFromStarter: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewAccountantMessageTemplate {
  id: string;
  accountantUserId: string;
  name: string;
  bodies: AccountantMessageBodies;
  copiedFromStarter: string | null;
  at: Date;
}

export type UpdateAccountantMessageTemplateResult =
  | { kind: 'updated'; template: AccountantMessageTemplateRecord }
  | { kind: 'not_found' }
  | { kind: 'version_mismatch'; currentVersion: number };

/** Every method takes the accountant's own id: someone else's template is `null` / `not_found`, as if it did not exist. */
export interface AccountantMessageTemplateRepository {
  /** The accountant's templates that are not archived, most recently edited first, with their current bodies. */
  list(accountantUserId: string): Promise<AccountantMessageTemplateRecord[]>;
  /** One template (archived ones too) at `version`, or its current one; null for an unknown template or version. */
  get(accountantUserId: string, id: string, version?: number): Promise<AccountantMessageTemplateRecord | null>;
  create(input: NewAccountantMessageTemplate): Promise<AccountantMessageTemplateRecord>;
  /** Writes version+1 when `expectedVersion` is still the current one. `bodies` replaces the whole set of languages. An archived template is not found. */
  update(input: { accountantUserId: string; id: string; expectedVersion: number; name?: string; bodies?: AccountantMessageBodies; at: Date }): Promise<UpdateAccountantMessageTemplateResult>;
  /** Hides the template; true when it was the accountant's (a repeat is true and changes nothing). */
  archive(input: { accountantUserId: string; id: string; at: Date }): Promise<boolean>;
  getOfficeName(accountantUserId: string): Promise<string | null>;
  setOfficeName(input: { accountantUserId: string; officeName: string | null; at: Date }): Promise<void>;
}

// ---- MUT-981 (epic MUT-977): accountant messages: sends, what each client reads, deliveries, mutes ----

export type AccountantMessageSendStatus = 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED' | 'FAILED';
export type AccountantMessageChannel = 'APP' | 'PUSH' | 'EMAIL' | 'WHATSAPP';
export type AccountantMessageDeliveryStatus = 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
/** The closed list of delivery reasons (accountant-messages/channels.ts decides them). */
export type AccountantMessageDeliveryReason =
  | 'MUTED'
  | 'NO_DEVICE'
  | 'NO_EMAIL'
  | 'HAS_PUSH'
  | 'MAIL_OFF'
  | 'INACTIVE'
  | 'GRANT_ENDED'
  | 'SUPPRESSED'
  | 'PROVIDER_ERROR'
  | 'INTERRUPTED'
  | 'QUIET_HOURS_DEFERRED';
/** MUT-1711: BLOCK = the row exists only because the client blocked the accountant (the unblock removes it). */
export type AccountantMessageMuteSource = 'SETTINGS' | 'EMAIL' | 'BLOCK';

/** The Who choice, stored with the send as given. */
export type AccountantMessageFilter =
  | { kind: 'all' }
  | { kind: 'pick'; profileIds: string[] }
  | { kind: 'vatPeriod'; periodKind: 'MONTHLY' | 'BIMONTHLY' | 'YEARLY' }
  | { kind: 'noReceipts' };

export interface AccountantMessageSendRecord {
  id: string;
  accountantUserId: string;
  templateId: string | null;
  templateVersion: number | null;
  /** The text with its tokens, per language. Never logged. */
  bodies: AccountantMessageBodies;
  filter: AccountantMessageFilter;
  status: AccountantMessageSendStatus;
  failedReason: 'CAPPED' | null;
  scheduledFor: Date;
  whatsapp: boolean;
  /** The client books the accountant confirmed, in order. */
  recipientProfileIds: string[];
  recipientCount: number;
  claimedAt: Date | null;
  materializedAt: Date | null;
  createdAt: Date;
  sentAt: Date | null;
  cancelledAt: Date | null;
}

export interface NewAccountantMessageSend {
  id: string;
  accountantUserId: string;
  templateId: string | null;
  templateVersion: number | null;
  bodies: AccountantMessageBodies;
  filter: AccountantMessageFilter;
  scheduledFor: Date;
  whatsapp: boolean;
  recipientProfileIds: string[];
  idempotencyKeyDigest: string;
  at: Date;
}

/** The limits a new send is checked against, all under one lock per accountant (no two sends pass the same room). */
export interface AccountantMessageSendLimits {
  /** The usage subject (the accountant, `user:<id>`), the meter's month, and the cap (null = none). */
  subjectKey: string;
  month: string;
  /** [from, to) of that Asia/Jerusalem month: scheduled sends inside it count against the cap. */
  monthFrom: Date;
  monthTo: Date;
  cap: number | null;
  /** At most this many sends created in [dayFrom, dayTo) (the abuse cap). */
  dailySends: number;
  dayFrom: Date;
  dayTo: Date;
  /** Cadence: per client book at most `perDay` sends in the day and `perWeek` in the week of `scheduledFor`. */
  cadence: { perDay: number; perWeek: number; dayFrom: Date; dayTo: Date; weekFrom: Date; weekTo: Date };
}

export type CreateAccountantMessageSendResult =
  | { kind: 'created'; send: AccountantMessageSendRecord }
  /** The same Idempotency-Key was used before: that send, nothing new written. */
  | { kind: 'duplicate'; send: AccountantMessageSendRecord }
  | { kind: 'daily_cap'; sendsToday: number }
  | { kind: 'over_cap'; used: number; scheduled: number; cap: number }
  /** Client books that another send already fills for that day or week (raced since the preview). */
  | { kind: 'cadence'; profileIds: string[] };

/**
 * MUT-1715 (ADR-508 S5a): what the dispatcher writes for one client book: one message in the book's thread with this
 * accountant (the first owner's filled text: co-owners read the same thread), and each owner's channels, decided.
 */
export interface NewAccountantThreadMessage {
  organizationId: string;
  accountantName: string;
  /** The thread's language when this send opens it (the first owner's). */
  locale: AccountantMessageLocale;
  body: string;
  recipients: { recipientUserId: string; deliveries: { channel: AccountantMessageChannel; status: AccountantMessageDeliveryStatus; reason: AccountantMessageDeliveryReason | null; notBefore: Date | null }[] }[];
}

export type MaterializeAccountantMessagesResult =
  /** `messages`: the thread messages written (one per client book). */
  | { kind: 'materialized'; messages: number; pending: number }
  /** Written by an earlier run: nothing new. */
  | { kind: 'already' }
  /** The send is not SENDING any more (cancelled, or another run finished it). */
  | { kind: 'not_sending' }
  /** The monthly cap would be passed: nothing written, the send is FAILED (CAPPED). */
  | { kind: 'capped'; used: number; cap: number };

/**
 * A PENDING delivery the dispatcher holds, with what it needs to send it. Never logged as a whole (the body).
 * MUT-1711: `messageId` + `recipientUserId` + `channel` is the row's key; `contentId` is the id the push and the mail name:
 * the thread message, or (MUT-1715, read-only until MUT-1997) the reader's own accountant_messages row for a delivery
 * written before S5a and still PENDING.
 */
export interface ClaimedAccountantMessageDelivery {
  messageId: string;
  contentId: string;
  channel: Exclude<AccountantMessageChannel, 'APP'>;
  attempts: number;
  leaseUntil: Date;
  sendId: string | null;
  organizationId: string;
  recipientUserId: string;
  accountantUserId: string | null;
  accountantName: string;
  locale: AccountantMessageLocale;
  body: string;
  /** MUT-1732: a client's message in a conversation, to the accountant (`accountantUserId` is then the client who wrote it). */
  fromClient: boolean;
  /** MUT-1732: the conversation the message is in, once it is a thread message (null for a row not moved onto a thread). */
  threadId: string | null;
  /** MUT-1563: set for a message in a document inquiry. */
  inquiry?: ClaimedInquiry | null;
}

/** MUT-1563 (ADR-747 d6): what a question's push and mail say: the record, never an amount or the text. */
export interface ClaimedInquiry {
  subjectType: string;
  subjectId: string;
  label: InquiryLabel;
  reasons: InquiryReason[];
  /** The message asks (the first one, or another reason); otherwise it is a reply. */
  asks: boolean;
  closed: boolean;
}

export interface AccountantMessageDeliveryRecord {
  channel: AccountantMessageChannel;
  status: AccountantMessageDeliveryStatus;
  reason: AccountantMessageDeliveryReason | null;
  notBefore: Date | null;
  attempts: number;
  updatedAt: Date;
}

/**
 * One client book's row in the accountant's view of a send, per owner. MUT-1715: `messageId` is the book's thread message
 * (co-owners share it), `locale` the owner's account language, `missingVars` empty (not kept on a thread message).
 */
export interface AccountantMessageSendRow {
  messageId: string;
  organizationId: string;
  recipientUserId: string;
  locale: AccountantMessageLocale;
  missingVars: string[];
  readAt: Date | null;
  deliveries: AccountantMessageDeliveryRecord[];
}

/** A message as its reader sees it: nothing about any other recipient. */
export interface ReceivedAccountantMessage {
  id: string;
  accountantUserId: string | null;
  accountantName: string;
  organizationId: string;
  body: string;
  createdAt: Date;
  readAt: Date | null;
}

export interface AccountantMessageMuteRecord {
  accountantUserId: string;
  source: AccountantMessageMuteSource;
  /** MUT-1711: when the client blocked this accountant; null = muted only. */
  blockedAt: Date | null;
  createdAt: Date;
}

/** MUT-1711: one delivery row of a message written in a thread (an APP row is SENT at once; PUSH and EMAIL may wait). */
export interface NewThreadDelivery {
  messageId: string;
  recipientUserId: string;
  channel: AccountantMessageChannel;
  status: AccountantMessageDeliveryStatus;
  reason: AccountantMessageDeliveryReason | null;
  notBefore: Date | null;
}

/** MUT-1189: a test the accountant sends to themself. MUT-1715: stored nowhere but its usage event (ACCOUNTANT_MESSAGE_TEST). */
export type CreateAccountantMessageTestResult = { kind: 'created' } | { kind: 'daily_cap'; testsToday: number };

export interface AccountantMessageRepository {
  /**
   * MUT-1189, MUT-1715: records one test (its ACCOUNTANT_MESSAGE_TEST usage event, on no meter) under the accountant's lock,
   * unless `dailyTests` of them were already recorded in [dayFrom, dayTo). The test itself is pushed or mailed at once and
   * stored nowhere.
   */
  recordTest(input: { accountantUserId: string; event: UsageEventInput; dailyTests: number; dayFrom: Date; dayTo: Date }): Promise<CreateAccountantMessageTestResult>;
  /**
   * Writes a SCHEDULED send under the accountant's lock, after checking (in this order) the Idempotency-Key digest, the
   * daily send cap, the cadence of each client book, and the monthly cap: `used + scheduled this month + n <= cap`.
   */
  createSend(input: NewAccountantMessageSend, limits: AccountantMessageSendLimits): Promise<CreateAccountantMessageSendResult>;
  getSend(accountantUserId: string, id: string): Promise<AccountantMessageSendRecord | null>;
  /** The accountant's sends: `scheduled` = SCHEDULED, soonest first; `sent` = everything else, newest first. Keyset by id. */
  listSends(input: { accountantUserId: string; state: 'scheduled' | 'sent'; limit: number; after: string | null }): Promise<{ items: AccountantMessageSendRecord[]; nextAfter: string | null }>;
  /** The rows of one send (one per client book and owner), from its thread messages and their deliveries. */
  rowsOf(sendId: string): Promise<AccountantMessageSendRow[]>;
  /** SCHEDULED -> CANCELLED, guarded. */
  cancel(input: { accountantUserId: string; id: string; at: Date }): Promise<'cancelled' | 'not_found' | 'not_scheduled'>;
  /** Client books messaged by the accountant's live sends (not CANCELLED or FAILED) in each window: per book, the day's and the week's count. */
  cadenceOf(accountantUserId: string, organizationIds: readonly string[], window: { dayFrom: Date; dayTo: Date; weekFrom: Date; weekTo: Date }): Promise<Map<string, { day: number; week: number }>>;
  /** Client books still to be sent this month by SCHEDULED sends (the cap's `scheduled`), and sends created in [dayFrom, dayTo). */
  pendingOf(accountantUserId: string, window: { monthFrom: Date; monthTo: Date; dayFrom: Date; dayTo: Date }): Promise<{ scheduledThisMonth: number; sendsToday: number }>;
  /**
   * The dispatcher's claim: SCHEDULED sends due by `now`, and SENDING ones claimed before `staleBefore`, become SENDING
   * with `claimedAt = now`. Two dispatchers never take the same send.
   */
  claimDue(input: { now: Date; staleBefore: Date; limit: number }): Promise<AccountantMessageSendRecord[]>;
  /**
   * Once per send, in one transaction: the usage events (one per client book, `entityKey` = `<send>:<book>`) and the
   * counter's conditional `count + n <= cap`, then (MUT-1715) per book the pair thread (opened if new), one thread message
   * with the send's id, and each owner's deliveries keyed on it (`legacyMessageId` null). One message per (send, thread):
   * a re-run writes nothing twice. A send whose messages were written already answers `already`; one with nothing
   * PENDING goes to SENT. Nothing is written to accountant_messages.
   */
  materialize(input: { sendId: string; messages: NewAccountantThreadMessage[]; usage: { stamp: UsageStamp; cap: number | null; organizationIds: string[] }; at: Date }): Promise<MaterializeAccountantMessagesResult>;
  /** PENDING deliveries due by `now` whose hold is free, held until `leaseUntil` (attempts + 1). Two dispatchers never hold the same one. */
  claimDeliveries(input: { now: Date; leaseUntil: Date; limit: number }): Promise<ClaimedAccountantMessageDelivery[]>;
  /** Ends a held delivery (only while this hold is still its own); then a send with nothing PENDING goes to SENT. */
  finishDelivery(input: { messageId: string; recipientUserId: string; channel: AccountantMessageChannel; leaseUntil: Date; status: 'SENT' | 'FAILED' | 'SKIPPED'; reason: AccountantMessageDeliveryReason | null; providerRef: string | null; at: Date }): Promise<boolean>;
  /** FAILED (retryable) deliveries of one thread message of the accountant's send back to PENDING (every owner of that book). */
  retry(input: { accountantUserId: string; sendId: string; messageId: string; notBefore: Date | null; at: Date }): Promise<'retried' | 'not_found' | 'nothing_to_retry'>;
  listMutes(recipientUserId: string): Promise<AccountantMessageMuteRecord[]>;
  setMute(input: { recipientUserId: string; accountantUserId: string; muted: boolean; source: AccountantMessageMuteSource; at: Date }): Promise<void>;
  /**
   * MUT-1247: when this reader's PENDING push deliveries are due, up to `to` (an overdue one counts as `from`), oldest
   * first. Only deliveries with a `notBefore` (held for quiet hours or scheduled); never the body or the sender.
   */
  pendingPushTimes(recipientUserId: string, window: { from: Date; to: Date }): Promise<Date[]>;
  /** Of these readers, the ones who muted this accountant. */
  mutedAmong(accountantUserId: string, recipientUserIds: readonly string[]): Promise<Set<string>>;
  /** Sends created before `before`, and deliveries last changed before it (13 months, the daily usage prune). */
  prune(before: Date): Promise<{ sends: number; deliveries: number }>;

  // ---- MUT-1711 (ADR-508): accountant threads ----

  /** The delivery rows of a message written in a thread. */
  recordDeliveries(rows: readonly NewThreadDelivery[], at: Date): Promise<void>;
  /**
   * MUT-1732: the notice channels (PUSH, EMAIL) this person already has for this conversation's messages: one still waiting
   * (PENDING), or one SENT at or after `since`. A client's next message within the window gets no row on those channels.
   */
  coveredNotices(input: { threadId: string; recipientUserId: string; since: Date }): Promise<Set<'PUSH' | 'EMAIL'>>;
  /** Of these readers, the ones who blocked this accountant. */
  blockedAmong(accountantUserId: string, recipientUserIds: readonly string[]): Promise<Set<string>>;
  /** Blocks or unblocks one accountant for one client: a block on a muted row keeps the mute; an unblock removes a row the block made. */
  setBlock(input: { recipientUserId: string; accountantUserId: string; blocked: boolean; at: Date }): Promise<void>;
  /**
   * MUT-1715: an id from a push or mail sent before S5a (the reader's own accountant_messages row) to the thread message
   * it became, through the reader's deliveries (`legacyMessageId`); null when none.
   */
  threadMessageIdOf(recipientUserId: string, legacyId: string): Promise<string | null>;
}

// ---- MUT-992 (epic MUT-989): payroll, employees and their documents ---------------------------------------------

export type EmployeeDocumentStatus = 'PENDING' | 'UPLOADED' | 'CONFIRMED' | 'NOT_APPLICABLE';
export type ChecklistGroup = 'START' | 'LEAVING';
/** The attachment kinds payroll owns: never listed, read or served by /v1/attachments (ADR-396). */
export type PayrollFileKind = 'EMPLOYEE_DOCUMENT' | 'PAYSLIP';

/** ADR-396 d1: least data. The ID number is sealed; its digest is for uniqueness and matching; lists read the last 4. */
export interface EmployeeRecord {
  id: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  idNumberSealed: string | null;
  idNumberDigest: string | null;
  idNumberLast4: string | null;
  position: string | null;
  startOn: IsoDate;
  endOn: IsoDate | null;
  jurisdiction: string;
  /** MUT-1882: the person's MTB3A account when the employee has one; a plain id. */
  linkedUserId: string | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export interface EmployeeChecklistItemRecord {
  id: string;
  organizationId: string;
  employeeId: string;
  group: ChecklistGroup;
  itemKey: string;
  templateVersion: number;
  required: boolean;
  sortOrder: number;
  status: EmployeeDocumentStatus;
  attachmentId: string | null;
  statusByUserId: string | null;
  statusAt: Date | null;
}

/** One item copied from the checklist template (payroll/templates). */
export interface NewChecklistItem {
  group: ChecklistGroup;
  itemKey: string;
  templateVersion: number;
  required: boolean;
  sortOrder: number;
}

/** The sealed ID number's three columns, written together (or all null). */
export interface SealedIdNumber {
  idNumberSealed: string | null;
  idNumberDigest: string | null;
  idNumberLast4: string | null;
}

export interface NewEmployee extends SealedIdNumber {
  organizationId: string;
  firstName: string;
  lastName: string;
  position: string | null;
  startOn: IsoDate;
  endOn: IsoDate | null;
  jurisdiction: string;
  createdByUserId: string;
  /** MUT-1882: optional; payroll's own door never sets it. */
  linkedUserId?: string | null;
  /** START (and LEAVING when it is created with an end day). */
  items: NewChecklistItem[];
  at: Date;
  audit: AuditEventInput[];
}

export type EmployeePatch = Partial<SealedIdNumber & { firstName: string; lastName: string; position: string | null; startOn: IsoDate; endOn: IsoDate | null }>;

export type EmployeeWriteResult = { kind: 'ok'; employee: EmployeeRecord } | { kind: 'not_found' } | DuplicateEmployeeId;

/** A payroll file: a row of `attachments` with one of the payroll kinds and its employee. */
export interface PayrollFileRecord extends ScanState {
  id: string;
  organizationId: string;
  employeeId: string;
  kind: PayrollFileKind;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storageKey: string;
  status: AttachmentStatus;
  createdAt: Date;
  completedAt: Date | null;
  deletedAt: Date | null;
}

// ---- MUT-1882 (ADR-543, Mthool ADR 0001): the people directory, who works where -----------------------------------

/** MUT-1970 (ADR-557): what the partner outbox carries. Ids and a version, never a value. */
/** MUT-1899 (ADR-662 d5): `customer.changed` and `matter.created` go to Malafat only, for a profile whose money MTB3A owns. */
/** MUT-1783: `entitlements.changed` carries the version of the profile's entitlements (GET /v1/entitlements). */
/** MUT-1290 (ADR-565 d9): `ledger_event.*` names an event the app itself posted (`entityId`) and carries its version. */
export type PartnerEventType = 'business_identity.changed' | 'customer.changed' | 'matter.created' | 'entitlements.changed' | 'ledger_event.posted' | 'ledger_event.held' | 'ledger_event.reversed' | 'employee.created' | 'employee.updated' | 'employee.ended' | 'payroll.payslip_filed' | 'payroll.paid' | 'payroll.reverted' | 'money_setup.changed';

export interface PartnerEventRecord {
  /** Orders the feed, per server; an app keeps the last one it handled. */
  seq: number;
  provider: IntegrationProvider;
  integrationId: string;
  organizationId: string;
  type: PartnerEventType;
  /** The business identity's version the change produced; for an entity event, the entity's version; for `employee.*`, the change's `seq` in the directory's feed; for `payroll.*`, the filing's `stateVersion`. */
  version: number;
  /** MUT-1899: the customer or project an entity event names; null for `business_identity.changed`. */
  entityId: string | null;
  createdAt: Date;
  /** When the app read past it (its cursor moved beyond `seq`); null while undelivered. */
  deliveredAt: Date | null;
}

/** MUT-1783: an event with how its sending goes. */
export interface PushedEventRecord extends PartnerEventRecord {
  attempts: number;
  /** When it was (last) queued; null = never: the connection had no address. */
  queuedAt: Date | null;
  /** When it is due, or its lease ends; null = nothing waits. */
  nextAttemptAt: Date | null;
  /** Given up: refused for 72 hours, or the connection ended. */
  deadAt: Date | null;
  lastStatus: number | null;
  lastError: string | null;
}

/** MUT-2554 (ADR-799): the business an app's sign-up makes, for the person whose Barmajiyat token it sent. */
export interface ProvisionPartnerProfileInput {
  ownerUserId: string;
  provider: IntegrationProvider;
  externalTenantId: string;
  name: string;
  slug: string;
  defaultCurrency: string;
  timezone: string;
  /** The free plan's business count (`highWaterLimitsOf`), for `keepOpenChoice`. */
  freeBusinessCap: number;
  requestId: string | null;
  at: Date;
}
export type ProvisionPartnerProfileResult = { kind: 'created'; organization: Organization; integration: IntegrationRecord } | { kind: 'owner_unavailable' };

/** BAR-131 (ADR-832): the record of a business that started in another app, under the organization's own id. The caller checked with the Team service who owns it. */
export interface AddTeamBusinessInput {
  organizationId: string;
  ownerUserId: string;
  name: string;
  slug: string;
  defaultCurrency: string;
  timezone: string;
  freeBusinessCap: number;
  /** The app the business started in, as the Team service names it (audit only). */
  home: string;
  /** The app's tenant to connect with it; null when its owner opened MTB3A. */
  connection: { provider: IntegrationProvider; externalTenantId: string } | null;
  requestId: string | null;
  at: Date;
}
/** `exists`: a record has this id, whoever's. `kept_records`: an erased business left something under it (`hasLeftovers`). Neither writes anything. */
export type AddTeamBusinessResult = { kind: 'created'; organization: Organization; integration: IntegrationRecord | null } | { kind: 'owner_unavailable' | 'exists' | 'kept_records' };

export interface ConnectOwnedProfileInput {
  ownerUserId: string;
  organizationId: string;
  provider: IntegrationProvider;
  externalTenantId: string;
  displayName: string;
  requestId: string | null;
  at: Date;
}
/** `not_found`: not a business this person may connect (`mayConnect`). `taken`: it has (or had) a connection of this app; the row says which. */
export type ConnectOwnedProfileResult = { kind: 'connected'; integration: IntegrationRecord } | { kind: 'not_found' } | { kind: 'taken'; integration: IntegrationRecord };

/** A business connected to an app that nobody owns (operator list, `partner:owners`). */
export interface OwnerlessPartnerProfile {
  organizationId: string;
  providers: IntegrationProvider[];
  createdAt: Date;
  /** ADR-792: a member already named as its owner, who only needs to become its creator. */
  firmOwnerUserId: string | null;
}
export type AssignProfileOwnerRefusal = 'NOT_FOUND' | 'NOT_AN_APP_BUSINESS' | 'HAS_OWNER' | 'MALAFAT_MEMBERS' | 'HAS_API_KEY' | 'OWNER_UNAVAILABLE';
export interface AssignProfileOwnerInput {
  organizationId: string;
  ownerUserId: string;
  freeBusinessCap: number;
  /** Decide and answer, write nothing. */
  dryRun: boolean;
  at: Date;
}
export type AssignProfileOwnerResult = { kind: 'assigned' | 'would_assign'; organization: Organization } | { kind: 'refused'; reason: AssignProfileOwnerRefusal };

export interface PartnerProfileRepository {
  /**
   * The business, its connection, its owner (creator, OWNER member, business role), the free plan's kept-open choice and
   * the audit, all or none, under the person's row lock. UniqueViolation when the tenant was connected meanwhile.
   */
  provision(input: ProvisionPartnerProfileInput): Promise<ProvisionPartnerProfileResult>;
  /** As `provision`, for a business the Team service has already: its id, and its team recorded as TEAM with nobody put there by MTB3A. */
  addFromTeam(input: AddTeamBusinessInput): Promise<AddTeamBusinessResult>;
  /** Whether an erased business left something under this id: documents and details kept by law, or files and papers still to be erased. */
  hasLeftovers(organizationId: string): Promise<boolean>;
  /** MUT-2723: the businesses the person may connect to an app (`mayConnect`), oldest first. */
  listConnectable(userId: string): Promise<Organization[]>;
  /** Connects one of those to the app's tenant, audited. UniqueViolation when the tenant has another. */
  connectOwned(input: ConnectOwnedProfileInput): Promise<ConnectOwnedProfileResult>;
  /** Every business CONNECTED to an app that nobody created and Malafat does not run, oldest first. */
  listOwnerless(): Promise<OwnerlessPartnerProfile[]>;
  /** Operator: gives such a business its owner, audited; the refusals are decided under the same locks. */
  assignOwner(input: AssignProfileOwnerInput): Promise<AssignProfileOwnerResult>;
}

export interface PartnerEventRepository {
  /** The profile's business identity version: 0 until its first change. */
  businessIdentityVersion(organizationId: string): Promise<number>;
  /**
   * One app's feed: its events after `afterSeq`, oldest first, for connections still CONNECTED. The cursor is the
   * acknowledgement: every event of that app at or before `afterSeq` is stamped delivered at `at` (at least once).
   */
  feed(provider: IntegrationProvider, page: { afterSeq: number; limit: number; at: Date }): Promise<PartnerEventRecord[]>;
  /** Per app, the CONNECTED connections holding an event recorded before `before` and still undelivered (the daily drift count). */
  /** `employee.*` is not counted: the directory has its own feed, and an app may read that instead (MUT-1822). */
  laggingConnections(before: Date): Promise<Record<IntegrationProvider, number>>;
  /**
   * MUT-1899 (ADR-662 d5): records an entity event for the profile's CONNECTED Malafat connection (none: nothing). The
   * caller decides the profile qualifies (`moneyInMtb3a`). Not in the writer's transaction: a lost event is repaired by
   * the app's periodic re-read of GET /v1/customers.
   */
  entityChanged(organizationId: string, type: 'customer.changed' | 'matter.created', entityId: string, version: number, at: Date): Promise<void>;
  /** MUT-2506: the Money setup changed: `money_setup.changed` for each CONNECTED app that may read it. `version` is the change's time in seconds. */
  moneySetupChanged(organizationId: string, at: Date): Promise<void>;
  /** MUT-1783: every profile with a CONNECTED app, once each. */
  connectedProfiles(): Promise<string[]>;
  /** Registers where a CONNECTED app hears of changes; the secret it replaces is kept until `previousUntil`. Secrets come sealed. */
  registerWebhook(input: { integrationId: string; url: string; secret: string; previousUntil: Date; at: Date; audit: Array<Omit<AuditEventInput, 'organizationId'>> }): Promise<{ kind: 'registered'; replaced: boolean } | { kind: 'not_found' } | { kind: 'not_connected' }>;
  /** Forgets the address and its secrets, and stops what was waiting. False: no such connection. */
  removeWebhook(input: { integrationId: string; at: Date; audit: Array<Omit<AuditEventInput, 'organizationId'>> }): Promise<boolean>;
  /**
   * Leases up to `limit` due events until `leaseUntil`, counting the attempt: two runs at once never take the same one, and
   * one a run did not finish comes back when its lease ends. Events of an ended connection are given up on the way.
   */
  claimDue(input: { at: Date; leaseUntil: Date; limit: number; organizationId?: string }): Promise<DueWebhook[]>;
  /** The app answered 2xx: delivered, as if it had read past it in the feed. */
  pushed(input: { seq: number; at: Date; status: number }): Promise<void>;
  /** Not delivered: tried again at `nextAttemptAt`, or given up (null). */
  pushFailed(input: { seq: number; at: Date; status: number | null; error: string; nextAttemptAt: Date | null }): Promise<void>;
  /** A connection's undelivered events, newest first: waiting to be sent, or given up. */
  pushList(integrationId: string, state: 'pending' | 'dead', limit: number): Promise<PushedEventRecord[]>;
  /** Queues one undelivered event again, from the first attempt. */
  pushAgain(input: { integrationId: string; seq: number; at: Date }): Promise<'queued' | 'delivered' | 'no_webhook' | 'not_found'>;
}

export type PeopleEventType = 'EMPLOYEE_CREATED' | 'EMPLOYEE_UPDATED' | 'EMPLOYEE_ENDED';

/** One employment as the directory holds it: no salary, hours, supervisor, documents, medical data or job title. */
export type DirectoryEmployeeRecord = Omit<EmployeeRecord, 'position'>;

/** What connected apps follow: ids and a type, never a name or an ID number (ADR-393, ADR-396). `seq` orders the feed. */
export interface PeopleEventRecord {
  seq: number;
  organizationId: string;
  employeeId: string;
  type: PeopleEventType;
  occurredAt: Date;
}

export interface NewDirectoryEmployee extends SealedIdNumber {
  organizationId: string;
  firstName: string;
  lastName: string;
  startOn: IsoDate;
  endOn: IsoDate | null;
  jurisdiction: string;
  linkedUserId: string | null;
  createdByUserId: string | null;
  at: Date;
  audit: AuditEventInput[];
}

export type DirectoryPatch = Partial<SealedIdNumber & { firstName: string; lastName: string; startOn: IsoDate; endOn: IsoDate | null; linkedUserId: string | null }>;

export type DirectoryWriteResult = { kind: 'ok'; employee: DirectoryEmployeeRecord } | { kind: 'not_found' } | DuplicateEmployeeId;

/** The business already has this ID number: `existing` holds it, ended or not (MUT-1822). Null if it went meanwhile. */
export interface DuplicateEmployeeId {
  kind: 'duplicate_id';
  existing: DirectoryEmployeeRecord | null;
}

/**
 * The directory beside payroll: the same rows payroll's employees are (the id is the one payslips already carry). A
 * write here records its event in the same transaction; payroll's own writes record theirs the same way.
 */
export interface PeopleRepository {
  /** A new employment; `duplicate_id` when the profile already has that ID number. Records EMPLOYEE_CREATED (and EMPLOYEE_ENDED when it is created with an end day in the past is the service's call, not the store's). */
  create(input: NewDirectoryEmployee): Promise<DirectoryWriteResult>;
  /** Edits, ends (endOn) and reopens (endOn null). Records EMPLOYEE_ENDED when an end day is first set, else EMPLOYEE_UPDATED. */
  update(input: { organizationId: string; employeeId: string; patch: DirectoryPatch; at: Date; audit: AuditEventInput[] }): Promise<DirectoryWriteResult>;
  /** A live (not deleted) employment of the profile. */
  get(organizationId: string, employeeId: string): Promise<DirectoryEmployeeRecord | null>;
  /** The profile's live employments by id, after `afterId`, `limit` of them. */
  list(organizationId: string, page: { limit: number; afterId: string | null }): Promise<DirectoryEmployeeRecord[]>;
  /** The change feed after `afterSeq`, oldest first. */
  listEvents(organizationId: string, page: { afterSeq: number; limit: number }): Promise<PeopleEventRecord[]>;
}

export interface PayrollRepository {
  /** The employee with their items, in one transaction; `duplicate_id` when the profile already has that ID number. */
  createEmployee(input: NewEmployee): Promise<EmployeeWriteResult>;
  /**
   * Edits, ends (endOn) and reopens (endOn null). `addItems` are inserted when missing (the LEAVING group on the first
   * end day); items already there are never rewritten. One transaction with the audit rows.
   */
  updateEmployee(input: { organizationId: string; employeeId: string; patch: EmployeePatch; addItems: NewChecklistItem[]; at: Date; audit: AuditEventInput[] }): Promise<EmployeeWriteResult>;
  /** Soft delete; the ID number's columns are cleared (least data, and the number is free again). False when not there. */
  deleteEmployee(input: { organizationId: string; employeeId: string; at: Date; audit: AuditEventInput[] }): Promise<boolean>;
  /** A live (not deleted) employee of the profile. */
  getEmployee(organizationId: string, employeeId: string): Promise<EmployeeRecord | null>;
  /** The profile's live employees, by last name, first name, then id. */
  listEmployees(organizationId: string): Promise<EmployeeRecord[]>;
  /** Live employees who have not left by `today` (no end day, or one on or after it): the `employees` stock count. */
  countActiveEmployees(organizationId: string, today: IsoDate): Promise<number>;
  /** The employee's items, by group (START first) and sort order. */
  listItems(organizationId: string, employeeId: string): Promise<EmployeeChecklistItemRecord[]>;
  /** For lists: each employee's items, in one read. */
  itemsOf(organizationId: string, employeeIds: readonly string[]): Promise<Map<string, EmployeeChecklistItemRecord[]>>;
  /**
   * CONFIRMED, NOT_APPLICABLE, or a reopen (`PENDING`: back to UPLOADED when the item has a file, else PENDING).
   * `no_file` when CONFIRMED is asked of an item with no file. One transaction with the audit rows.
   */
  setItemStatus(input: { organizationId: string; employeeId: string; itemKey: string; status: 'CONFIRMED' | 'NOT_APPLICABLE' | 'PENDING'; userId: string; at: Date; audit: AuditEventInput[] }): Promise<{ kind: 'ok'; item: EmployeeChecklistItemRecord } | { kind: 'not_found' } | { kind: 'no_file' }>;
  /** A PENDING_UPLOAD file row with the id and key the caller chose (the key holds ids only). */
  startFile(input: { id: string; organizationId: string; employeeId: string; kind: PayrollFileKind; filename: string; mimeType: string; sizeBytes: number; storageKey: string; requestId: string | null; at: Date }): Promise<PayrollFileRecord>;
  /** A payroll file of the profile, not deleted (any status). */
  getFile(organizationId: string, fileId: string): Promise<PayrollFileRecord | null>;
  /**
   * The upload is in: the file READY (pinned to `generation`), the item's earlier file soft-deleted, the item UPLOADED
   * with this file, the audit rows written; one transaction. Repeating it for the item's current file changes nothing.
   */
  completeItemFile(input: { organizationId: string; employeeId: string; itemKey: string; fileId: string; generation: string | null; userId: string | null; at: Date; audit: AuditEventInput[]; /** MUT-993: the upload link the file came through: its count and last use, in the same transaction. */ linkId?: string }): Promise<{ kind: 'ok'; item: EmployeeChecklistItemRecord; file: PayrollFileRecord } | { kind: 'not_found' }>;
  /** Files of the profile's employees that are not deleted (the purge's object list and tests). */
  listFiles(organizationId: string, employeeId: string): Promise<PayrollFileRecord[]>;
  /**
   * ADR-396 d2: the full ID number was read. Writes `audit` unless this user already has a `payroll.employee.id_viewed`
   * row for this employee since `dayStart` (once per user, employee and UTC day). True when it wrote.
   */
  recordIdView(input: { organizationId: string; employeeId: string; userId: string; dayStart: Date; at: Date; audit: AuditEventInput }): Promise<boolean>;
  /**
   * MUT-993: a new upload link for a live employee. In one transaction: every link of the employee not yet revoked is
   * revoked (each with `revokedAudit`, its entityId filled with that link's id), the new one inserted, `audit` written
   * (entityId filled with the new link's id). `not_found` when the employee isn't live.
   */
  createUploadLink(input: { id: string; organizationId: string; employeeId: string; tokenDigest: string; expiresAt: Date; createdByUserId: string; at: Date; audit: AuditEventInput[]; revokedAudit: AuditEventInput }): Promise<{ kind: 'ok'; link: EmployeeUploadLinkRecord } | { kind: 'not_found' }>;
  /** Revokes the employee's links not yet revoked, each with `revokedAudit` (entityId filled). The number revoked. */
  revokeUploadLinks(input: { organizationId: string; employeeId: string; at: Date; revokedAudit: AuditEventInput }): Promise<number>;
  /** The employee's link not yet revoked (it may have expired), or null. */
  currentUploadLink(organizationId: string, employeeId: string): Promise<EmployeeUploadLinkRecord | null>;
  /** The link a token's digest names, whatever its state (the caller decides; one answer for every refusal). */
  findUploadLinkByDigest(tokenDigest: string): Promise<EmployeeUploadLinkRecord | null>;
  /**
   * MUT-994: the payslip file is in. In one transaction: the file READY (pinned to `generation`); the employee's live
   * payslip for `month`, if any, superseded (its row and file kept for the trail); the new payslip live with the file's
   * id as its own; the audit row written, `replaced` instead of `uploaded` when one was superseded (entityId filled with
   * the new payslip's id, `replacedPayslipId` added to its metadata). Repeating it for a payslip already filed changes
   * nothing. `not_found`: no such live employee or no such PENDING or READY payslip file of theirs. `conflict`: another
   * live payslip appeared first (the partial unique index).
   */
  completePayslip(input: { organizationId: string; employeeId: string; month: string; fileId: string; generation: string | null; userId: string; at: Date; uploaded: AuditEventInput; replaced: AuditEventInput }): Promise<{ kind: 'ok'; payslip: PayslipRecord; file: PayrollFileRecord; replacedPayslipId: string | null; filed: boolean } | { kind: 'not_found' } | { kind: 'conflict' }>;
  /** One payslip of the profile in any state (live, superseded or withdrawn), or null. */
  getPayslip(organizationId: string, payslipId: string): Promise<PayslipRecord | null>;
  /** The employee's live payslips (not superseded, not withdrawn) with their files, newest month first. */
  listLivePayslips(organizationId: string, employeeId: string): Promise<Array<{ payslip: PayslipRecord; file: PayrollFileRecord | null; salary: PayslipSalary | null }>>;
  /** Withdraws a live payslip (its file stays for the trail) and writes `audit`. False when it isn't live. */
  withdrawPayslip(input: { organizationId: string; employeeId: string; payslipId: string; at: Date; audit: AuditEventInput }): Promise<boolean>;
  /**
   * The desk's month status for many profiles in two reads: per profile, the live employees active in `month`
   * (startOn on or before `monthEnd`, no end day or one on or after `monthStart`) and how many of them have a live
   * payslip for it. Profiles with no employees are absent from the map.
   */
  monthStatusOf(organizationIds: readonly string[], month: string, monthStart: IsoDate, monthEnd: IsoDate): Promise<Map<string, { active: number; withPayslip: number; paid: number }>>;
  /**
   * MUT-1575 (ADR-628): links a live payslip to the salary expense it proves, in one transaction, audited. Idempotent for the
   * same pair. `expense_not_found`: not a live expense of the profile. `linked_elsewhere`: the expense already proves
   * another live payslip, or this payslip already proves another expense. `not_found`: no such live payslip.
   */
  linkPayslipExpense(input: { organizationId: string; employeeId: string; payslipId: string; expenseId: string; at: Date; audit: AuditEventInput }): Promise<{ kind: 'ok'; payslip: PayslipRecord } | { kind: 'not_found' } | { kind: 'expense_not_found' } | { kind: 'linked_elsewhere' }>;
  /**
   * MUT-1575: the live, approved Salaries-category expenses of the profile in `currency` for exactly `amountMinor`, dated in
   * `month` or the next one, that no live payslip proves yet. Oldest first. Salaries = the category's name is the preset's
   * in any language (`presetNameKeys('salaries')`).
   */
  salaryCandidates(organizationId: string, input: { currency: string; amountMinor: bigint; month: string }): Promise<SalaryCandidate[]>;
  /**
   * MUT-1575 (Books check R16): live, approved Salaries-category expenses dated `from`..`to` that no live payslip proves,
   * newest first. A bill payment's posted expense is left out (the bill is its record).
   */
  salariesWithoutPayslip(organizationId: string, range: { from: IsoDate; to: IsoDate }): Promise<SalaryCandidate[]>;
  /** The profile's live employees whose ID digest is one of `digests`: id and digest only. */
  employeesByIdDigest(organizationId: string, digests: readonly string[]): Promise<Array<{ id: string; idNumberDigest: string }>>;  /**
   * MUT-1147 (ADR-396 d7): the retention sweep, on the unguarded store. Employees, live or already soft-deleted, whose end
   * day is on or before `endedOnOrBefore` (an end day of null never is), oldest first, at most `limit`: ids only.
   */
  listPurgeable(input: { endedOnOrBefore: IsoDate; limit: number }): Promise<Array<{ id: string; organizationId: string }>>;
  /**
   * Step 1 of a purge, in one transaction that re-checks the end day (a re-hire that lands first wins): the employee is
   * soft-deleted and their ID number's columns cleared, so nothing can reopen or change them. True when the employee is
   * purgeable and claimed (also when an earlier run already claimed them); false when re-hired, ended later or gone.
   */
  claimForPurge(input: { organizationId: string; employeeId: string; endedOnOrBefore: IsoDate; at: Date }): Promise<boolean>;
  /** The storage keys of every file row of the employee, soft-deleted ones included. */
  listFileKeys(organizationId: string, employeeId: string): Promise<string[]>;
  /**
   * Step 3: after the objects are gone, one transaction deletes the employee row (items, upload links and payslips go with
   * it), their file rows and writes `audit` once. Only a claimed employee whose end day is still old; null otherwise
   * (nothing changes), so a repeat answers null.
   */
  purgeEmployee(input: { organizationId: string; employeeId: string; endedOnOrBefore: IsoDate; at: Date; audit: AuditEventInput }): Promise<{ files: number; payslips: number } | null>;
}

/** MUT-994 (ADR-396): one payslip filed for an employee and a month. Its id is its file's id. */
export interface PayslipRecord {
  id: string;
  organizationId: string;
  employeeId: string;
  /** 'YYYY-MM' */
  month: string;
  attachmentId: string;
  uploadedByUserId: string | null;
  uploadedAt: Date;
  supersededAt: Date | null;
  withdrawnAt: Date | null;
  /** MUT-1575 (ADR-628): the salary expense this payslip proves; null = none yet. The amount lives on the expense only. */
  expenseId: string | null;
}

/** MUT-1575 (ADR-628): a payslip's linked salary expense as the views read it: paid = the expense says how it was paid. */
export interface PayslipSalary {
  expenseId: string;
  paid: boolean;
}

/** MUT-1575: a live Salaries expense a payslip could attach to. */
export interface SalaryCandidate {
  id: string;
  occurredOn: IsoDate;
}

/** MUT-993 (ADR-396): an employee's upload link. The token itself is never stored. */
export interface EmployeeUploadLinkRecord {
  id: string;
  organizationId: string;
  employeeId: string;
  tokenDigest: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
  uploadsCount: number;
  lastUsedAt: Date | null;
}

// ---- MUT-507 (epic MUT-1294, ADR-448): the invoice inbox ---------------------------

export const INCOME_INVOICE_STATUSES = ['PENDING_UPLOAD', 'TO_REVIEW', 'APPROVED', 'DISCARDED', 'MOVED'] as const;
export type IncomeInvoiceStatus = (typeof INCOME_INVOICE_STATUSES)[number];
export const INCOME_INVOICE_READ_STATUSES = ['NONE', 'PENDING', 'DONE', 'FAILED'] as const;
export type IncomeInvoiceReadStatus = (typeof INCOME_INVOICE_READ_STATUSES)[number];
export const INCOME_INVOICE_DOC_TYPES = [...EXTERNAL_INVOICE_DOC_TYPES, 'UNKNOWN'] as const;
export type IncomeInvoiceDocType = (typeof INCOME_INVOICE_DOC_TYPES)[number];
/** EMAIL comes with MUT-1297. */
export type IncomeInvoiceSource = 'UPLOAD' | 'EMAIL';

/** What an approval did, stored on the item (a retry answers it as `approved`). `moved` is move-to-receipts's. */
export type IncomeInvoiceOutcomeAction = 'attach' | 'settle' | 'add' | 'daily' | 'credit' | 'moved';
export interface IncomeInvoiceOutcome {
  action: IncomeInvoiceOutcomeAction;
  receivableId?: string;
  paymentId?: string;
  creditId?: string;
  customerId?: string;
  receiptId?: string;
}

/** The matcher's suggested action (`match.ts`). */
export type IncomeInvoiceSuggestedAction = 'attach' | 'settle' | 'add' | 'daily' | 'credit' | 'duplicate' | 'move_to_receipts' | 'draft';
/** Computed once when a read finishes and stored, so the list needs no query per row: the action and up to 5 candidates. */
export interface IncomeInvoiceSuggestion {
  action: IncomeInvoiceSuggestedAction;
  candidates: Array<{ entryKind: ExternalEntryKind; entryId: string }>;
}

export interface IncomeInvoiceRecord {
  id: string;
  organizationId: string;
  /** Minted at upload; the `attachments` row with this id is created only at approval. */
  attachmentId: string;
  /** '' once the cleanup removed the file (a DISCARDED or MOVED item past `purgeAfter`). */
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentSha256: string;
  uploadBatchId: string | null;
  source: IncomeInvoiceSource;
  status: IncomeInvoiceStatus;
  /** Null once that person deleted their account. */
  uploadedByUserId: string | null;
  createdAt: Date;
  scanStatus: ScanStatus;
  objectGeneration: string | null;
  scanAttempts: number;
  scanLeaseUntil: Date | null;
  scanQueuedAt: Date | null;
  scannedAt: Date | null;
  scanEngine: string | null;
  readStatus: IncomeInvoiceReadStatus;
  readAttempts: number;
  readLeaseUntil: Date | null;
  readRequestedAt: Date | null;
  /** The first claim: the give-up clock runs from it. */
  readFirstClaimedAt: Date | null;
  /** A code only, never document text. */
  readFailReason: string | null;
  readerVersion: string | null;
  /** What the reader found, per field `{ value, source, confidence }` (income-invoices/reading). Only the reader writes it. */
  read: JsonObject | null;
  /** Slice 6 (ADR-371): the AI fallback's read, after the OCR one; SKIPPED when the gate or the item said no. */
  aiReadStatus: IncomeInvoiceAiReadStatus;
  aiReadAttempts: number;
  aiReadLeaseUntil: Date | null;
  aiReadRequestedAt: Date | null;
  aiReadFailReason: string | null;
  /** Null until read. */
  docType: IncomeInvoiceDocType | null;
  billToYou: boolean;
  /** A person's corrections; the effective value is `edited ?? read`, computed on the server only. */
  edited: JsonObject | null;
  suggestion: IncomeInvoiceSuggestion | null;
  outcome: IncomeInvoiceOutcome | null;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  /**
   * MUT-507 review: the document number the item was approved with. A credit note writes no link, so a second approval
   * of the same credit note number is found by this (with the outcome's action).
   */
  approvedNumber: string | null;
  discardedAt: Date | null;
  purgeAfter: Date | null;
  /** Moves with a person's write (`edited`, discard, approval); a read never moves it. */
  version: number;
  /**
   * MUT-509: the profile's oldest other live (To review or Approved) item with the same bytes when this one was
   * completed, stored then (`complete`'s `duplicateOf`); null when none, before completion, and on items older than it.
   * MUT-1297: also the earlier item an emailed copy duplicates by number (`discardReason` DUPLICATE).
   */
  duplicateOf: string | null;
  /** MUT-1297: the email it came in (source EMAIL); null for uploads, and once that email's row is deleted (30 days). */
  copyEmailId: string | null;
  /** MUT-1297 (ADR-458 decision 6): the read's document number, normalised (`normalizeNumber`); null until read. */
  readNumber: string | null;
  /** MUT-1297: DUPLICATE when the read job closed an emailed copy as a duplicate; null for a person's discard. */
  discardReason: string | null;
  /** MUT-2547 (ADR-762): when a person said they don't know this file; still To review, listed in Unassigned. */
  unknownAt: Date | null;
}

/** One file of an upload: the caller mints both ids and derives `storageKey` from the attachment id. */
export interface IncomeInvoiceUploadFile {
  id: string;
  attachmentId: string;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentSha256: string;
}

export interface StartIncomeInvoiceUploadsInput {
  organizationId: string;
  uploadedByUserId: string;
  uploadBatchId: string | null;
  source?: IncomeInvoiceSource;
  files: readonly IncomeInvoiceUploadFile[];
  at: Date;
}

export interface CompleteIncomeInvoiceInput {
  organizationId: string;
  id: string;
  at: Date;
  /** The verified object's version; the scan and every download are pinned to it. */
  generation: string | null;
  /** SCAN / INVOICE, entity `income-invoice:${id}`, under the plan's scan cap; null records nothing. */
  usage: UsageStamp | null;
}

export type CompleteIncomeInvoiceResult =
  /** PENDING_UPLOAD → TO_REVIEW with its read PENDING. `duplicateOf`: the profile's oldest other TO_REVIEW or APPROVED item with the same bytes. */
  | { kind: 'ready'; record: IncomeInvoiceRecord; duplicateOf: string | null }
  /** Past PENDING_UPLOAD already (a retry): nothing written, nothing counted. */
  | { kind: 'already'; record: IncomeInvoiceRecord }
  /** The scan cap is reached: nothing written; the item stays PENDING_UPLOAD and is cleaned up. */
  | { kind: 'plan_limit'; used: number; cap: number }
  /** No such item on the profile. */
  | { kind: 'not_found' };

export interface IncomeInvoiceCursor {
  createdAt: Date;
  id: string;
}

export interface IncomeInvoicePage {
  items: IncomeInvoiceRecord[];
  nextCursor: IncomeInvoiceCursor | null;
}

/** `toReview`: TO_REVIEW items; `reading`: those of them still being read (OCR or AI read PENDING). */
export interface IncomeInvoiceCounts {
  toReview: number;
  reading: number;
}

/** MUT-1489: the To-review copies by direction: a supplier's bill is out, a typed copy in, an untyped one unknown. */
export interface IncomeInvoiceDirectionCounts {
  out: number;
  in: number;
  unknown: number;
}

/** A write a person makes on a TO_REVIEW item. `not_reviewable`: it is not To review (any more). */
export type IncomeInvoiceWriteResult =
  | { kind: 'updated'; record: IncomeInvoiceRecord }
  | { kind: 'stale'; record: IncomeInvoiceRecord }
  | { kind: 'not_reviewable'; record: IncomeInvoiceRecord }
  | { kind: 'not_found' };

export type ClaimIncomeInvoiceReadResult = { kind: 'claimed'; record: IncomeInvoiceRecord } | { kind: 'busy' } | { kind: 'none' };

/** How a read ended. DONE writes `read` and the classification; FAILED a code. */
export type FinishIncomeInvoiceReadOutcome =
  | { status: 'DONE'; read: JsonObject; docType: IncomeInvoiceDocType; billToYou: boolean; readerVersion: string }
  | { status: 'FAILED'; failReason: string };

export type FinishIncomeInvoiceReadResult =
  | { kind: 'saved'; record: IncomeInvoiceRecord }
  /** The item left To review meanwhile (approved, discarded, moved): the read is ended and nothing it found is written. */
  | { kind: 'skipped'; record: IncomeInvoiceRecord }
  | { kind: 'not_pending' }
  | { kind: 'not_found' };

/** The cleanup sweep's bounds: DISCARDED and MOVED files past `purgeAfter`, PENDING_UPLOAD rows created before `pendingUploadBefore`. */
export interface IncomeInvoiceCleanupBounds {
  now: Date;
  pendingUploadBefore: Date;
}

export interface ClaimIncomeInvoiceForApprovalInput {
  organizationId: string;
  id: string;
  userId: string;
  at: Date;
  outcome: IncomeInvoiceOutcome;
  /** The number it is approved with (`approvedNumber`). */
  number?: string;
  /** MUT-507 review: what the approval was worked out from; a To-review item that no longer matches answers `stale`. */
  expected?: InboxApprovalExpected;
}

export type ClaimIncomeInvoiceForApprovalResult =
  | { kind: 'claimed'; record: IncomeInvoiceRecord }
  /** Still To review, but changed since the approval read it (a person's edit, or a read that ended). */
  | { kind: 'stale'; record: IncomeInvoiceRecord }
  /** Approved before (another tab, or a retry after a 5xx): the stored outcome, answered as approved. */
  | { kind: 'already_approved'; record: IncomeInvoiceRecord; outcome: IncomeInvoiceOutcome | null }
  /** Not To review (pending upload, discarded, moved). */
  | { kind: 'not_reviewable'; record: IncomeInvoiceRecord }
  | { kind: 'not_found' };

// ---- MUT-507 slice 6 (ADR-371): the inbox's AI fallback read, the receipts' AI reader's port for an inbox item ----

export type IncomeInvoiceAiReadStatus = IncomeInvoiceReadStatus | 'SKIPPED';

/** How an AI read ended. DONE writes `read` when given (the AI's fields merged, fill-absent); FAILED and SKIPPED a code. */
export type FinishIncomeInvoiceAiReadOutcome = { status: 'DONE'; read?: JsonObject } | { status: 'FAILED'; failReason: string } | { status: 'SKIPPED'; failReason?: string | null };

export interface IncomeInvoiceAiReadRepository {
  /**
   * Ask for the AI read of one item, in one guarded UPDATE: To review, its OCR read DONE, never asked for an AI read
   * before (aiReadStatus NONE). It becomes AI-PENDING requested `at`. Never moves `version`. Null when nothing was written.
   */
  markAiPending(id: string, at: Date): Promise<IncomeInvoiceRecord | null>;
  /** `claimRead` for the AI read: its own lease (`aiReadLeaseUntil`) and attempts. Any profile. */
  claimAiRead(id: string, now: Date, leaseMs: number): Promise<ClaimIncomeInvoiceReadResult>;
  /** Gives an AI-PENDING item's lease back after a failure worth retrying. */
  releaseAiRead(id: string): Promise<void>;
  /**
   * Ends the AI read of an AI-PENDING item and frees its lease. While To review, DONE writes `read` when given (never
   * `edited`, never `version`); otherwise the AI read becomes SKIPPED and nothing is written (`skipped`).
   */
  finishAiRead(id: string, outcome: FinishIncomeInvoiceAiReadOutcome): Promise<FinishIncomeInvoiceReadResult>;
  /** AI-PENDING items whose lease is free, oldest request first: the AI sweep's work. Any profile. */
  listAiPendingForSweep(now: Date, limit: number): Promise<IncomeInvoiceRecord[]>;
}

export interface IncomeInvoiceRepository extends IncomeInvoiceAiReadRepository {
  /** MUT-1297: which of `hashes` the profile holds on a live (To review, Approved or Moved) item created since `since`. */
  existingContentHashes(organizationId: string, hashes: readonly string[], since: Date): Promise<Set<string>>;
  /**
   * MUT-1297 (ADR-458 decision 6): the profile's live (To review or Approved) items of `docType` read with `readNumber`,
   * oldest first, `excludeId` left out (index organizationId, readNumber).
   */
  sameNumber(organizationId: string, query: { docType: IncomeInvoiceDocType; readNumber: string; excludeId: string }): Promise<IncomeInvoiceRecord[]>;
  /**
   * MUT-1297: the read job closes an emailed copy whose number an older live item already has. Only while it is To
   * review, `source` EMAIL, untouched by a person (version 1, `edited` null): DISCARDED with `discardReason` DUPLICATE
   * and `duplicateOf`. False when nothing was written. The scan stays counted.
   */
  closeAsDuplicate(id: string, duplicateOf: string | null, at: Date, purgeAfter: Date): Promise<boolean>;
  /** Creates one PENDING_UPLOAD item per file, in one write. */
  startUploads(input: StartIncomeInvoiceUploadsInput): Promise<IncomeInvoiceRecord[]>;
  /**
   * PENDING_UPLOAD → TO_REVIEW, its read PENDING (requested `at`), and the SCAN (INVOICE) usage under the scan cap, in one
   * transaction: at the cap nothing is written (`plan_limit`). The usage key is the item's, so a retry never counts twice.
   */
  complete(input: CompleteIncomeInvoiceInput): Promise<CompleteIncomeInvoiceResult>;
  /** The profile's item in any status; another profile's is null. */
  getById(organizationId: string, id: string): Promise<IncomeInvoiceRecord | null>;
  /**
   * The profile's items in one status (absent: To review), or in any of a set of them (MUT-509's "All"), newest first,
   * keyset-paged. Never PENDING_UPLOAD unless asked.
   */
  list(organizationId: string, filter: { status?: IncomeInvoiceStatus | readonly IncomeInvoiceStatus[]; unknown?: boolean }, page: { cursor: IncomeInvoiceCursor | null; limit: number }): Promise<IncomeInvoicePage>;
  counts(organizationId: string): Promise<IncomeInvoiceCounts>;
  /** MUT-2547: To-review items a person said they don't know. */
  countUnknown(organizationId: string): Promise<number>;
  /** MUT-2547: "I don't know this one" (`at`), or back to Waiting for you (null). Only while TO_REVIEW, at `expectedVersion`; the version moves. */
  setUnknown(organizationId: string, id: string, expectedVersion: number, at: Date | null): Promise<IncomeInvoiceWriteResult>;
  /** MUT-1489: To-review items by direction (MUT-2547: without the ones a person said they don't know), from the effective document type (`edited ?? read`), in one read of three columns. */
  directionCounts(organizationId: string): Promise<IncomeInvoiceDirectionCounts>;
  /** A person's corrections replace `edited`, only at `expectedVersion` and while TO_REVIEW; the version moves. */
  saveEdited(organizationId: string, id: string, expectedVersion: number, edited: JsonObject, at: Date): Promise<IncomeInvoiceWriteResult>;
  /** TO_REVIEW → DISCARDED; its file goes after `purgeAfter`. The scan stays counted. A second discard answers `updated` again. */
  discard(organizationId: string, id: string, at: Date, purgeAfter: Date): Promise<IncomeInvoiceWriteResult>;
  /** A billToYou item moved to receipts: TO_REVIEW → MOVED with outcome `moved` and the receipt; its file goes after `purgeAfter`. */
  markMoved(organizationId: string, id: string, receiptId: string, at: Date, purgeAfter: Date): Promise<IncomeInvoiceWriteResult>;
  /**
   * The read job's claim (any profile): a read-PENDING item whose lease is free gets one more attempt and a lease until
   * `now + leaseMs`; the first claim starts the give-up clock. Never moves `version`.
   */
  claimRead(id: string, now: Date, leaseMs: number): Promise<ClaimIncomeInvoiceReadResult>;
  /** Gives a read-PENDING item's lease back after a failure worth retrying. */
  releaseRead(id: string): Promise<void>;
  /**
   * Ends the read of a read-PENDING item and frees its lease. DONE writes `read`, `docType`, `billToYou` and the
   * reader's version (never `edited`, never `version`) while the item is To review; otherwise `skipped`.
   */
  finishRead(id: string, outcome: FinishIncomeInvoiceReadOutcome, at: Date): Promise<FinishIncomeInvoiceReadResult>;
  /** Read-PENDING items whose lease is free, oldest request first: the sweep's work. Any profile. */
  listPendingForSweep(now: Date, limit: number): Promise<IncomeInvoiceRecord[]>;
  /** The matcher's answer, stored while the item is To review (false otherwise). Never moves `version`. */
  saveSuggestion(id: string, suggestion: IncomeInvoiceSuggestion | null): Promise<boolean>;
  /** What the cleanup sweep removes, oldest first: DISCARDED/MOVED items with a file past `purgeAfter`, stale PENDING_UPLOAD rows. */
  listForCleanup(bounds: IncomeInvoiceCleanupBounds, limit: number): Promise<IncomeInvoiceRecord[]>;
  /**
   * The cleanup of one item, only while it still qualifies: a stale PENDING_UPLOAD row is deleted; a DISCARDED or MOVED
   * item keeps its row with no file (`storageKey` '', `purgeAfter` null). Returns the key whose file the caller removes.
   */
  removeForCleanup(id: string, bounds: IncomeInvoiceCleanupBounds): Promise<{ storageKey: string } | null>;
  /**
   * Approval's first step, conditional in one transaction: TO_REVIEW → APPROVED with `outcome`, the person and the time
   * (the version moves). Two tabs can't both claim; an APPROVED item answers its stored outcome.
   */
  claimForApproval(input: ClaimIncomeInvoiceForApprovalInput): Promise<ClaimIncomeInvoiceForApprovalResult>;
  /**
   * MUT-507 slice 4: what the matcher (income-invoices/suggest.ts) needs besides its candidate lists, in one call of a
   * few indexed reads, never a scan: the duplicate check, which candidates MTB3A documented, and their clients' names.
   */
  matchFacts(organizationId: string, query: IncomeInvoiceMatchFactsQuery): Promise<IncomeInvoiceMatchFacts>;
  /**
   * MUT-509: the clients approval's client lookup (`find_or_create`) would read, for a whole page of items in at most
   * two queries: the profile's ACTIVE clients with any of `taxIds` (normalized, as stored), and, with `byName`, its
   * oldest ACTIVE clients (at most CLIENT_NAME_SCAN_MAX), both oldest first. Empty asks read nothing.
   */
  approvalClients(organizationId: string, query: { taxIds: readonly string[]; byName: boolean }): Promise<IncomeInvoiceApprovalClients>;
}

/** MUT-509: `approvalClients`' answer. */
export interface IncomeInvoiceApprovalClients {
  withTaxId: Array<Pick<CustomerRecord, 'id' | 'name' | 'taxId'>>;
  active: Array<Pick<CustomerRecord, 'id' | 'name' | 'taxId'>>;
}

/** MUT-507 slice 4: `matchFacts`'s question. Empty lists and a null number ask nothing of the database. */
export interface IncomeInvoiceMatchFactsQuery {
  /** The item's document number: is it already on a live external invoice of the profile? */
  number: string | null;
  receivableIds: readonly string[];
  paymentIds: readonly string[];
  customerIds: readonly string[];
}

export interface IncomeInvoiceMatchFacts {
  /** The profile's oldest live external invoice with that number, or null. */
  sameNumber: ExternalInvoiceRecord | null;
  /** Of the receivables asked, those MTB3A issued an invoice for (`invoiceDocumentOn`'s rule). */
  documentedReceivableIds: string[];
  /** Of the payments asked, those with an MTB3A receipt or invoice-receipt, for any share (`moneyDocumentOn`'s rule). */
  documentedPaymentIds: string[];
  /** The customers asked for (archived ones too), with their names and registration numbers. */
  customers: Array<Pick<CustomerRecord, 'id' | 'name' | 'taxId'>>;
}

// ---- MUT-507 slice 5 (epic MUT-1294, ADR-448): approving inbox items into income ---------------------------------

/** Who an approved Owed is for: a client of the profile, a new one (created in the approval), or the walk-in client. */
export type InboxApprovalCustomer =
  | { kind: 'existing'; customerId: string }
  | { kind: 'new'; customer: Omit<CreateCustomerInput, 'organizationId'> }
  /** The profile's walk-in client (`walk_in_customers`), found or created under the organization's lock; `name` only when created. */
  | { kind: 'walk_in'; name: string }
  /**
   * MUT-507 review: resolved in the approval's transaction, under the organization's lock: the oldest active client with
   * `taxId`; else the one active client whose folded name is `name` (`clientByName`); else a new client with both. No
   * name and no client with the number: CUSTOMER_REQUIRED_FOR_OWED.
   */
  /** MUT-1899 (ADR-662 d8): `findOnly` on a Malafat-synced profile: a client that is not found is CUSTOMER_NOT_FOUND (the person picks one), never created. */
  | { kind: 'find_or_create'; taxId: string | null; name: string; findOnly?: boolean };

/** The Owed an approval records, its client aside (resolved by `InboxApprovalCustomer`). */
export type InboxReceivableFields = Omit<CreateAdjustmentReceivableInput, 'organizationId' | 'customerId'>;
/** The Received an approval records; its client is the Owed's (or the settled Owed's), and it pays that Owed in full. */
export type InboxPaymentFields = Pick<CreatePaymentInput, 'currency' | 'amountMinor' | 'receivedOn' | 'method' | 'notes' | 'requestId' | 'createdByUserId' | 'captureSource' | 'clientRequestKey'>;

/**
 * MUT-507 review (ADR-448 decision 18): what an approval was worked out from. The claim matches all three, so a person's
 * edit (the version moves) or a read that ended (its status moves; a read never moves the version) between the
 * approval's read and its claim refuses it STALE instead of being ignored. Read statuses only move forward
 * (NONE → PENDING → DONE | FAILED | SKIPPED), so a match means nothing landed.
 */
export interface InboxApprovalExpected {
  version: number;
  readStatus: IncomeInvoiceReadStatus;
  aiReadStatus: IncomeInvoiceAiReadStatus;
}

/** One inbox item an approval takes: the number, date and type its link and its attachment carry. */
export interface InboxApprovalItem {
  invoiceId: string;
  number: string;
  documentDate: IsoDate;
  docType: ExternalInvoiceDocType | null;
  /** The person's corrections the approval was made with, stored as the item's `edited`; absent: `edited` stays. */
  edited?: JsonObject;
  /** The item as the approval read it (the API always sends it); absent: not pinned. */
  expected?: InboxApprovalExpected;
}

/**
 * What one approval writes (each its own transaction). `attach`: a MUT-647 link on an existing entry. `settle`: a
 * Received paying that open Owed (a receipt for an earlier tax invoice). `add`: an Owed, paid in full in the same
 * write when `payment` is set (an invoice-receipt or a receipt: decision 6). `credit`: MUT-453's credit on that Owed.
 * `daily`: the day's walk-in sales as one paid Owed under the walk-in client, one `part` link per original on each.
 */
export type InboxApprovalWrite =
  | { action: 'attach'; entryKind: ExternalEntryKind; entryId: string; currency: string }
  | { action: 'settle'; receivableId: string; payment: InboxPaymentFields }
  | { action: 'add'; customer: InboxApprovalCustomer; receivable: InboxReceivableFields; payment: InboxPaymentFields | null }
  | { action: 'credit'; receivableId: string; currency: string; credit: CreditInput }
  | { action: 'daily'; customer: Extract<InboxApprovalCustomer, { kind: 'walk_in' }>; receivable: InboxReceivableFields; payment: InboxPaymentFields };

/** What an approval made, for its audit (written in the same transaction) and the answer. */
export interface InboxApprovalMade {
  outcome: IncomeInvoiceOutcome;
  /** The client this approval created (a new client, or the walk-in client's first use); null when none. */
  createdCustomerId: string | null;
  externalInvoiceIds: string[];
}

export interface ApproveIncomeInvoicesInput {
  organizationId: string;
  userId: string;
  at: Date;
  requestId: string | null;
  /** One item, or a daily total's originals (claimed together: all of them or none). */
  items: readonly InboxApprovalItem[];
  write: InboxApprovalWrite;
  /** The file must have been scanned CLEAN (where files are scanned); otherwise `NOT_SCANNED`. */
  requireClean: boolean;
  /**
   * MUT-507 review: unless set, each item's number is checked again under the organization's lock: a live link with it,
   * or (for a credit note) an approved credit note with it, refuses DOCUMENT_NUMBER_EXISTS with that entry.
   */
  allowDuplicate?: boolean;
  audit: (made: InboxApprovalMade) => AuditEventInput[];
}

/** Why the store refused an approval it re-checked inside its transaction (nothing is written then). */
export type InboxApprovalRefusal =
  | 'NOT_FOUND'
  | 'NOT_REVIEWABLE'
  | 'NOT_SCANNED'
  | 'ENTRY_NOT_FOUND'
  | 'ENTRY_NOT_OPEN'
  | 'CURRENCY_MISMATCH'
  | 'EXTERNAL_INVOICE_EXISTS'
  | 'ISSUED_HERE'
  | 'HAS_DOCUMENT'
  | 'EXCEEDS_OUTSTANDING'
  | 'CUSTOMER_NOT_FOUND'
  // MUT-507 review: re-checked under the organization's lock and the item's own.
  | 'STALE'
  | 'DOCUMENT_NUMBER_EXISTS'
  | 'CUSTOMER_REQUIRED_FOR_OWED';

export type ApproveIncomeInvoicesResult =
  | { kind: 'approved'; made: InboxApprovalMade; records: IncomeInvoiceRecord[] }
  /** Approved before (another tab, or a retry after a 5xx): its stored outcome, answered as approved. */
  | { kind: 'already_approved'; outcome: IncomeInvoiceOutcome | null }
  /** `entry`: for DOCUMENT_NUMBER_EXISTS, the entry the number is on. */
  | { kind: 'refused'; reason: InboxApprovalRefusal; details?: JsonObject; entry?: { kind: ExternalEntryKind; id: string } };

/** MUT-2793: one daily total's Undo. `audit` gets the items going back To review and the payment reversed. */
export interface UndoDailyTotalInput {
  organizationId: string;
  receivableId: string;
  at: Date;
  audit: (undone: { invoiceIds: string[]; paymentId: string }) => AuditEventInput[];
}

export type UndoDailyTotalResult =
  /** `already_undone`: a repeat; nothing is written. `records`: the items of the total, as they are now. */
  | { kind: 'undone' | 'already_undone'; records: IncomeInvoiceRecord[] }
  | { kind: 'not_found' }
  /** ENTRY_CHANGED: the entry, or its payment, was touched since. INVOICED: a document or an invoice stands for it now. */
  | { kind: 'refused'; reason: 'ENTRY_CHANGED' | 'INVOICED' };

/**
 * MUT-507 slice 5: approval, one transaction per item (or per daily total). It starts with the conditional
 * TO_REVIEW → APPROVED claim of every item it takes, re-checks the chosen entry under its row lock (live, POSTED or not
 * voided, same currency, no live link, no MTB3A document), writes the entries, creates each item's INVOICE attachment
 * under its `attachmentId` with the item's scan state (no second scan), the links, the outcome and the audit.
 */
export interface IncomeInvoiceApprovalRepository {
  approve(input: ApproveIncomeInvoicesInput): Promise<ApproveIncomeInvoicesResult>;
  /**
   * MUT-2793: takes a whole daily total back, in one transaction: its payment reversed as an undone capture, its Owed
   * deleted, its links and file rows removed, its items To review again. All or nothing. Throws `PeriodClosed`.
   */
  undoDaily(input: UndoDailyTotalInput): Promise<UndoDailyTotalResult>;
  /** The profile's walk-in client, or null before its first daily total. */
  walkInCustomerOf(organizationId: string): Promise<string | null>;
}

// ---- MUT-1297 (epic MUT-1294, ADR-458): invoice copies by email ------------------------------------------------

/** ON and OFF are the live row (one per profile); REPLACED rows stay so their local part is refused for good. */
export const INVOICE_COPY_ADDRESS_STATUSES = ['ON', 'OFF', 'REPLACED'] as const;
export type InvoiceCopyAddressStatus = (typeof INVOICE_COPY_ADDRESS_STATUSES)[number];

export interface InvoiceCopyAddressRecord {
  id: string;
  organizationId: string;
  /** `inv-` + 12 characters; the address is `<localPart>@<receipts domain>`. */
  localPart: string;
  status: InvoiceCopyAddressStatus;
  /** Who created, last turned on or replaced it: whose grant opens the door and who the items are uploaded by. */
  ownerUserId: string | null;
  replacedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * What happened to one email to a copies address that got past the door:
 *   RECEIVED       being filed (a task in flight; the upkeep refiles one stuck 15 minutes)
 *   FILED          its attachments are To review (shown as "To review", or "Duplicate" once all were closed as duplicates)
 *   DUPLICATE      the same Message-ID again, or every attachment's bytes already on the profile
 *   NO_ATTACHMENT  nothing to read: its body became one unreadable To-review item, or nothing at all
 *   OVER_CAP       held up to 31 days with its .eml, filed when the scan allowance has room
 *   EXPIRED        held past 31 days; its .eml deleted
 *   NOT_ACCEPTED   the sender check refused it (its time only; no subject)
 */
export const INVOICE_COPY_EMAIL_OUTCOMES = ['RECEIVED', 'FILED', 'DUPLICATE', 'NO_ATTACHMENT', 'OVER_CAP', 'EXPIRED', 'NOT_ACCEPTED'] as const;
export type InvoiceCopyEmailOutcome = (typeof INVOICE_COPY_EMAIL_OUTCOMES)[number];

export interface InvoiceCopyEmailRecord {
  /** The quarantine id the webhook gave the mail. */
  id: string;
  organizationId: string;
  addressId: string;
  /** SHA-256 of the Message-ID; never the Message-ID itself. */
  messageIdHash: string;
  /** = messageIdHash on rows that file (one per message per address); null on DUPLICATE and NOT_ACCEPTED rows. */
  dedupeKey: string | null;
  /** The payer's usage subject when it arrived: what a release scopes by. */
  subjectKey: string;
  outcome: InvoiceCopyEmailOutcome;
  /** One line, at most 80 characters; null for NOT_ACCEPTED. Never logged. */
  subject: string | null;
  itemCount: number;
  ignoredCount: number;
  /** The kept original while RECEIVED or OVER_CAP; null otherwise. */
  rawStorageKey: string | null;
  heldUntil: Date | null;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface StartInvoiceCopyEmailInput {
  id: string;
  organizationId: string;
  addressId: string;
  messageIdHash: string;
  /** True: the row takes `dedupeKey` = messageIdHash (a second one with the same key answers `exists`). */
  dedupe: boolean;
  subjectKey: string;
  outcome: InvoiceCopyEmailOutcome;
  subject: string | null;
  ignoredCount: number;
  rawStorageKey: string | null;
  receivedAt: Date;
}

export type StartInvoiceCopyEmailResult = { kind: 'started'; email: InvoiceCopyEmailRecord } | { kind: 'exists'; email: InvoiceCopyEmailRecord };

/** One file an email files: the caller wrote its bytes under `storageKey` (storageKey(org, attachmentId)) first. */
export interface InvoiceCopyFile {
  id: string;
  attachmentId: string;
  storageKey: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentSha256: string;
  /** The written object's version; the scan and every download are pinned to it. */
  generation: string | null;
}

export interface FileInvoiceCopyInput {
  emailId: string;
  organizationId: string;
  /** The address's owner: the items' uploader (ADR-448 decision 16's AI fallback reads their choice). */
  uploadedByUserId: string | null;
  files: readonly InvoiceCopyFile[];
  /** SCAN / INVOICE per item under the scan cap, keyed `income-invoice:<id>`; null counts nothing. */
  usage: UsageStamp | null;
  /** The row must be in one of these to file. */
  from: readonly InvoiceCopyEmailOutcome[];
}

export type FileInvoiceCopyResult =
  | { kind: 'filed'; email: InvoiceCopyEmailRecord; items: IncomeInvoiceRecord[] }
  /** The scan cap would be passed: nothing written. */
  | { kind: 'plan_limit'; used: number; cap: number }
  /** The row is not in `from` (another task filed it): nothing written. */
  | { kind: 'not_open'; email: InvoiceCopyEmailRecord | null };

export interface SettleInvoiceCopyEmailInput {
  outcome: InvoiceCopyEmailOutcome;
  from: readonly InvoiceCopyEmailOutcome[];
  /** Absent: unchanged. */
  rawStorageKey?: string | null;
  heldUntil?: Date | null;
}

/** Recent emails: a row with the items it filed (any status). */
export interface InvoiceCopyRecentEmail {
  email: InvoiceCopyEmailRecord;
  items: IncomeInvoiceRecord[];
}

export interface InvoiceCopyRepository {
  /** The profile's live (ON or OFF) address, or null. */
  liveAddress(organizationId: string): Promise<InvoiceCopyAddressRecord | null>;
  /** Inserts an ON address when the profile has no live one; returns the live one either way (`created`: this call made it). */
  ensureAddress(organizationId: string, ownerUserId: string, localPart: string, at: Date): Promise<{ address: InvoiceCopyAddressRecord; created: boolean }>;
  /** ON ↔ OFF; turning on makes the actor the owner. Null without a live address. */
  setEnabled(organizationId: string, enabled: boolean, actorUserId: string, at: Date): Promise<{ address: InvoiceCopyAddressRecord; changed: boolean } | null>;
  /** One transaction: the live address → REPLACED, a new one ON owned by the actor. Null without a live address. */
  replace(organizationId: string, newLocalPart: string, actorUserId: string, at: Date): Promise<{ from: InvoiceCopyAddressRecord; to: InvoiceCopyAddressRecord } | null>;
  /** How many addresses of the profile were replaced since `since` (Replace's daily limit). */
  replacedSince(organizationId: string, since: Date): Promise<number>;
  /** Any status: the webhook and the job. */
  addressByLocalPart(localPart: string): Promise<InvoiceCopyAddressRecord | null>;
  startEmail(input: StartInvoiceCopyEmailInput, at: Date): Promise<StartInvoiceCopyEmailResult>;
  getEmail(id: string): Promise<InvoiceCopyEmailRecord | null>;
  /**
   * One transaction: the To-review items (source EMAIL, read PENDING requested `at`, scan PENDING at the generation,
   * `copyEmailId`), SCAN/INVOICE usage per item under the scan cap, and the row from `from` → FILED with `itemCount`.
   * All or nothing: at the cap nothing is written.
   */
  file(input: FileInvoiceCopyInput, at: Date): Promise<FileInvoiceCopyResult>;
  /** The no-attachment item: one To-review item, read FAILED `no_attachment`, no usage; the row → NO_ATTACHMENT. */
  fileUnread(input: Omit<FileInvoiceCopyInput, 'usage' | 'files'> & { file: InvoiceCopyFile }, at: Date): Promise<FileInvoiceCopyResult>;
  /** A conditional outcome move; false when the row is not in `from`. */
  settle(id: string, input: SettleInvoiceCopyEmailInput, at: Date): Promise<boolean>;
  /** The profile's rows received since `since`, newest first, with their items. */
  recent(organizationId: string, since: Date, limit: number): Promise<InvoiceCopyRecentEmail[]>;
  /** Rows of the address received since `since`, any outcome (the flood guard). */
  countSince(addressId: string, since: Date): Promise<number>;
  /** OVER_CAP rows not yet expired, oldest first (optionally one payer's). */
  listHeld(scope: { subjectKey?: string }, now: Date, limit: number): Promise<InvoiceCopyEmailRecord[]>;
  /** OVER_CAP rows past `heldUntil`. */
  listHeldExpired(now: Date, limit: number): Promise<InvoiceCopyEmailRecord[]>;
  /** RECEIVED rows received before `before`, oldest first. */
  listStuck(before: Date, limit: number): Promise<InvoiceCopyEmailRecord[]>;
  /** Rows received before `before` that hold nothing (not RECEIVED or OVER_CAP); their items keep `copyEmailId` null. */
  deleteRowsBefore(before: Date): Promise<number>;
}

// ---- MUT-2043 (epic MUT-2041, ADR-630): the last payment reminder per customer --------------------------------------

/**
 * After the person reminds a customer to pay (the phone's Remind on the overdue card), that customer's card stays off
 * the business Home for REMINDED_HIDDEN_DAYS (home/rules.ts) and comes back if still unpaid. Only the last time is kept,
 * never the message, the channel or an amount.
 */
export interface CustomerReminderRepository {
  /** Records `at` as the customer's last reminder (upsert). False when the customer isn't the profile's (or is archived). */
  markReminded(input: { organizationId: string; customerId: string; userId: string; at: Date }): Promise<boolean>;
  /** The last reminder of each of these customers that has one. */
  lastRemindedOf(organizationId: string, customerIds: readonly string[]): Promise<Map<string, Date>>;
  /**
   * MUT-2006: writes one history row and moves the customer's latest (the hide above) in the same step. Null when the
   * customer isn't the profile's or is archived.
   */
  record(input: CustomerReminderInput): Promise<CustomerReminderLogRecord | null>;
  /** Marks the row undone when it is the person's own and `at` is within `windowMs` of it; the latest then falls back to the newest one left. False when it can't be. */
  undo(input: { organizationId: string; id: string; userId: string; at: Date; windowMs: number }): Promise<boolean>;
  /** Newest first, undone rows left out; `currency` narrows. Sends only (SENT_REMINDER_CHANNELS). */
  history(organizationId: string, customerId: string, options: { currency?: string; limit: number }): Promise<CustomerReminderLogRecord[]>;
  /** The latest live reminder per currency of one customer. Sends only (SENT_REMINDER_CHANNELS). */
  lastByCurrency(organizationId: string, customerId: string): Promise<Map<string, CustomerReminderLogRecord>>;
  /** MUT-2322: every live row of one customer in one currency, oldest first (the contact log the collection engine reads). */
  logOf(organizationId: string, customerId: string, currency: string): Promise<CustomerReminderLogRecord[]>;
  /** MUT-2322: the live rows recorded as steps of these sequences, oldest first, by sequence. */
  stepsOf(organizationId: string, sequenceIds: readonly string[]): Promise<Map<string, CustomerReminderLogRecord[]>>;
}

/**
 * MUT-2006: how a reminder went out. COPY is the person copying the text; DOCUMENT_EMAIL is the phone Home's older email.
 * MUT-2322: PHONE_CALL, IN_PERSON and LETTER are contacts the person logs by hand (no text, ever).
 */
export const REMINDER_CHANNELS = ['WHATSAPP', 'EMAIL', 'COPY', 'DOCUMENT_EMAIL', 'PHONE_CALL', 'IN_PERSON', 'LETTER'] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];
/** MUT-2322: the channels a reminder is sent through; `history` and `lastByCurrency` read only these (hand-logged contacts are in `logOf`). */
export const SENT_REMINDER_CHANNELS = ['WHATSAPP', 'EMAIL', 'COPY', 'DOCUMENT_EMAIL'] as const satisfies readonly ReminderChannel[];

export interface CustomerReminderInput {
  organizationId: string;
  customerId: string;
  userId: string;
  at: Date;
  currency: string;
  channel: ReminderChannel;
  messageLanguage: string;
  receivableIds: readonly string[];
  /** MUT-2275: the live link's ways to pay, window and language before this send changed them; Undo puts them back. Absent = the send left the link alone. */
  prevLink?: PrevLinkState | null;
  /** MUT-2322: the collection sequence this send is a step of, and its stage. Absent = not a step. */
  sequenceId?: string | null;
  stage?: CollectionStage | null;
  /** MUT-2322: a LETTER sent by registered mail. */
  registered?: boolean | null;
}

/** MUT-2275: a statement link's pay state before a reminder (a null `payMethodIds` is a link never sent with ways to pay). */
export interface PrevLinkState {
  linkId: string;
  payMethodIds: string[] | null;
  payDetailsUntil: Date | null;
  language: string;
}

export interface CustomerReminderLogRecord {
  id: string;
  organizationId: string;
  customerId: string;
  currency: string;
  receivableIds: string[];
  channel: ReminderChannel;
  messageLanguage: string;
  remindedAt: Date;
  remindedByUserId: string | null;
  /** MUT-2322: null for a send that was not a collection step. */
  sequenceId: string | null;
  stage: CollectionStage | null;
  registered: boolean | null;
}

// ---- MUT-2083 (epic MUT-2041, ADR-631): the bell's own rows --------------------------------------------------------

/** The server pushes the bell lists as reminders (ADR-531); an accountant's request is its own source. */
export const NOTIFICATION_REMINDER_KINDS = ['receipts_ready', 'receipts_asked', 'period_ready', 'accountant_accepted', 'quote_accepted', 'quote_changes_asked', 'business_paper_expiring', 'budget_ready', 'approvals_waiting', 'expense_decided', 'member_joined', 'period_taken', 'invoices_arrived', 'payroll_hours_filed', 'document_request_answered'] as const;
export type NotificationReminderKind = (typeof NOTIFICATION_REMINDER_KINDS)[number];

export interface NotificationEventRecord {
  id: string;
  userId: string;
  profileId: string | null;
  kind: NotificationReminderKind;
  /** A period key for period_ready and receipts_asked; never a name or an amount. */
  subjectRef: string | null;
  /** The push's event key (`grant-accepted:<grantId>[:<userId>]` for accountant_accepted): MUT-2084 names the accountant from it. */
  eventKey: string;
  createdAt: Date;
  readAt: Date | null;
}

/**
 * One row per reminder event and person (written where `EventPush.send` fires, whatever the push's outcome), and one
 * read receipt per accountant request the person opened (kind `request`, keyed by the request and its last resend).
 * No text, name or amount is kept.
 */
export interface NotificationRepository {
  /**
   * Stores the event unless the person already has its key (a re-run lands once). MUT-2525: with `replace`, the stored row
   * takes this `subjectRef` and reads unread again, keeping its `createdAt`. True when it was not stored before.
   */
  record(input: { userId: string; profileId: string | null; kind: NotificationReminderKind; eventKey: string; subjectRef: string | null; at: Date; replace?: boolean }): Promise<boolean>;
  /** The person's reminder events with `createdAt` after `since`, newest first, at most `limit`. */
  recentOf(userId: string, since: Date, limit: number): Promise<NotificationEventRecord[]>;
  /** Whether the person has a reminder event after `since` that is not read. */
  hasUnread(userId: string, since: Date): Promise<boolean>;
  /** Marks the person's own event read (first read wins). False when it is not theirs or does not exist. */
  markRead(userId: string, id: string, at: Date): Promise<boolean>;
  /** MUT-2619: marks every unread event of the person's read; nobody else's. */
  markAllRead(userId: string, at: Date): Promise<void>;
  /** Stores the person's read of a request, keyed by the request id and its change stamp (a resend is unread again). MUT-2619: and of a `money:<paymentId>` row. */
  markRequestRead(input: { userId: string; requestKey: string; at: Date }): Promise<void>;
  /** Which of these request keys the person has read. */
  readRequestKeys(userId: string, requestKeys: readonly string[]): Promise<Set<string>>;
}

// ---- MUT-2007 (epic MUT-2005): saved items --------------------------------------------------------------------------

export interface SavedItemNames {
  ar?: string | undefined;
  en?: string | undefined;
  he?: string | undefined;
}

export interface SavedItemRecord {
  id: string;
  organizationId: string;
  names: SavedItemNames;
  nameKeys: string[];
  searchText: string;
  kind: 'GOODS' | 'SERVICE';
  unitPriceMinor: bigint;
  currency: string;
  pricesIncludeVat: boolean;
  vatExempt: boolean;
  unit: string | null;
  archivedAt: Date | null;
  useCount: number;
  lastUsedAt: Date | null;
  version: number;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type NewSavedItem = Pick<SavedItemRecord, 'names' | 'nameKeys' | 'searchText' | 'kind' | 'unitPriceMinor' | 'currency' | 'pricesIncludeVat' | 'vatExempt' | 'unit'>;

export type CreateSavedItemResult = { kind: 'created'; item: SavedItemRecord } | { kind: 'exists'; item: SavedItemRecord } | { kind: 'cap'; used: number };
export type UpdateSavedItemResult = { kind: 'updated'; item: SavedItemRecord } | { kind: 'not_found' } | { kind: 'conflict'; item: SavedItemRecord } | { kind: 'exists'; item: SavedItemRecord };

export interface SavedItemRepository {
  /**
   * Adds the item unless a live one has the same normalised name, currency and price (`exists`, with that item) or the
   * profile already holds `cap` live items (`cap`). `cap` null = no limit.
   */
  create(organizationId: string, item: NewSavedItem, createdByUserId: string | null, cap: number | null, at: Date): Promise<CreateSavedItemResult>;
  getById(organizationId: string, id: string): Promise<SavedItemRecord | null>;
  /** Live items (and archived when asked) matching `search` (normalised text), ranked: last used, then use count, then newest. */
  list(organizationId: string, filter: { search?: string; currency?: string; includeArchived: boolean }, limit: number): Promise<SavedItemRecord[]>;
  /** A change guarded by the version the person read; the duplicate guard applies to the result. */
  update(organizationId: string, id: string, expectedVersion: number, patch: Partial<NewSavedItem>, at: Date): Promise<UpdateSavedItemResult>;
  /** Archives or restores; false when there is no such item. Restoring over the cap is the route's check (`countLive`). */
  setArchived(organizationId: string, id: string, archived: boolean, at: Date): Promise<SavedItemRecord | null>;
  countLive(organizationId: string): Promise<number>;
  /** An issue used these items: use count + 1 and the last used time, for those that are the profile's. */
  touch(organizationId: string, ids: readonly string[], at: Date): Promise<void>;
}

// ---- MUT-1515 (epic MUT-1513, ADR-743): budgets --------------------------------------------------------------------

export type BudgetStatus = 'DRAFT' | 'APPROVED';

/** One budget per profile and financial year. */
export interface BudgetRecord {
  id: string;
  organizationId: string;
  /** The calendar year the financial year starts in. */
  fiscalYear: number;
  /** 1–12, as the profile's setting was when it was made; an approved budget keeps its months when the setting changes. */
  startMonth: number;
  status: BudgetStatus;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  /** Who prepared it for the owners (an accountant or a bookkeeper); null when an owner made it. */
  preparedByUserId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

export type BudgetDirection = 'IN' | 'OUT' | 'TRANSFER';
export const BUDGET_LINE_SOURCES = ['TYPED', 'SUGGESTED', 'QUESTION', 'FROM_AGREEMENT'] as const;
export type BudgetLineSource = (typeof BUDGET_LINE_SOURCES)[number];

/**
 * One planned amount per month, in the line's own currency (ADR-004). OUT is an expense category (null = uncategorised),
 * IN is a customer's money (null = everything else received), TRANSFER is money this profile gives another profile of the
 * same owner: one stored row, read by both budgets, never income or cost.
 */
export interface BudgetLineRecord {
  id: string;
  budgetId: string;
  organizationId: string;
  direction: BudgetDirection;
  /** A name the person typed; null shows the category's, the customer's or the profile's. */
  name: string | null;
  currency: string;
  /** Month (YYYY-MM) → minor units; a month with nothing is absent. */
  amounts: Record<IsoMonth, bigint>;
  categoryId: string | null;
  customerId: string | null;
  projectId: string | null;
  transferProfileId: string | null;
  source: BudgetLineSource;
  createdByUserId: string | null;
  /** Added by the profile's accountant, through their grant. */
  createdByOffice: boolean;
  /** The last change; null while nobody changed it. */
  changedByUserId: string | null;
  changedByOffice: boolean;
  changedAt: Date | null;
  /** Set with `deletedAt` on an approved budget: the line plans nothing from this month on, and keeps what came before. */
  endedFrom: IsoMonth | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export type NewBudgetLine = Pick<BudgetLineRecord, 'direction' | 'name' | 'currency' | 'amounts' | 'categoryId' | 'customerId' | 'projectId' | 'transferProfileId' | 'source'>;
export type BudgetLinePatch = Partial<Pick<BudgetLineRecord, 'name' | 'currency' | 'amounts' | 'categoryId' | 'customerId' | 'projectId'>>;

/** The line's History: only the months that differ, in the line's currency. Never edited. */
export interface BudgetLineChangeRecord {
  id: string;
  lineId: string;
  organizationId: string;
  userId: string | null;
  byOffice: boolean;
  before: Record<IsoMonth, bigint>;
  after: Record<IsoMonth, bigint>;
  at: Date;
}

export interface BudgetActor {
  userId: string;
  /** The write came through an accountant's grant. */
  office: boolean;
}

export type BudgetLinesRefusal = { kind: 'cap'; used: number } | { kind: 'duplicate'; line: Pick<BudgetLineRecord, 'direction' | 'currency' | 'categoryId' | 'customerId' | 'projectId' | 'transferProfileId'> };
export type CreateBudgetResult = { kind: 'created'; budget: BudgetRecord; lines: BudgetLineRecord[] } | { kind: 'exists'; budget: BudgetRecord } | BudgetLinesRefusal;
export type AddBudgetLinesResult = { kind: 'added'; lines: BudgetLineRecord[] } | { kind: 'not_found' } | BudgetLinesRefusal;
export type UpdateBudgetLineResult = UpdateResult<BudgetLineRecord> | BudgetLinesRefusal;

/**
 * Every write is one transaction under the profile's row lock (Postgres), so the plan's cap and the one-line-per-key rule
 * can't race. A line is visible to the profile it was made on and, when it is a transfer, to the profile it goes to; the
 * routes check that the caller owns both before a transfer is written.
 */
export interface BudgetRepository {
  /** The profile's financial-year start month, 1 (January) until set. */
  fiscalStartOf(organizationId: string): Promise<number>;
  /** Sets it and moves every DRAFT budget onto the new months (each amount keeps its calendar month). Approved ones stay. */
  setFiscalStart(organizationId: string, startMonth: number, at: Date): Promise<void>;
  /** Oldest year first. */
  list(organizationId: string): Promise<BudgetRecord[]>;
  getById(organizationId: string, id: string): Promise<BudgetRecord | null>;
  create(input: { organizationId: string; fiscalYear: number; startMonth: number; preparedByUserId: string | null; lines: readonly NewBudgetLine[]; actor: BudgetActor; cap: number | null }, at: Date): Promise<CreateBudgetResult>;
  /** Approving stamps who and when; back to DRAFT clears both. */
  setStatus(organizationId: string, id: string, expectedVersion: number, status: BudgetStatus, userId: string, at: Date): Promise<UpdateResult<BudgetRecord>>;
  /** A draft and its lines, for good. False when it isn't there or is approved. */
  deleteDraft(organizationId: string, id: string): Promise<boolean>;
  /** The budget's own lines, then the transfers other profiles make to this one that touch its months. Ended lines stay in; deleted ones don't. */
  linesOf(budget: Pick<BudgetRecord, 'id' | 'organizationId' | 'fiscalYear' | 'startMonth'>): Promise<BudgetLineRecord[]>;
  /** One line this profile sees, deleted ones too. */
  getLine(organizationId: string, id: string): Promise<BudgetLineRecord | null>;
  addLines(input: { organizationId: string; budgetId: string; lines: readonly NewBudgetLine[]; actor: BudgetActor; cap: number | null }, at: Date): Promise<AddBudgetLinesResult>;
  /** Writes the History row when an amount changed. */
  updateLine(organizationId: string, id: string, expectedVersion: number, patch: BudgetLinePatch, actor: BudgetActor, at: Date): Promise<UpdateBudgetLineResult>;
  /** Removes live lines; `endedFrom` keeps the months before it (an approved budget). Answers the lines it removed. */
  removeLines(organizationId: string, ids: readonly string[], endedFrom: IsoMonth | null, actor: BudgetActor, at: Date): Promise<BudgetLineRecord[]>;
  /** Undoes a removal. */
  restoreLines(organizationId: string, ids: readonly string[], cap: number | null, at: Date): Promise<AddBudgetLinesResult>;
  /** Newest first. */
  changesOf(organizationId: string, lineId: string): Promise<BudgetLineChangeRecord[]>;
}

// ---- MUT-2456 (epic MUT-2446, ADR-750): savings goals --------------------------------------------------------------

/** The picture a goal shows. */
export const SAVINGS_GOAL_KINDS = ['TRIP', 'CAR', 'HOME', 'CUSHION', 'WEDDING', 'OTHER'] as const;
export type SavingsGoalKind = (typeof SAVINGS_GOAL_KINDS)[number];
/** What the person set. "Reached" is not stored: it is what the entries say (savings-goals/plan.ts). */
export type SavingsGoalStatus = 'ACTIVE' | 'PAUSED' | 'CLOSED';

/** The rate an amount in another currency was read at (ADR-004): units of that currency per 1 of the goal's. */
export interface SavingsGoalRate {
  /** Eight decimals. */
  rate: string;
  rateSource: 'ECB' | 'BLEND';
  rateDate: IsoDate;
}

/**
 * One thing a person saves for, on their You profile (`organizationId`), in one currency. What is saved is never stored:
 * it is `openingMinor` plus the entries. At most one of `targetDate` and `monthlyMinor` is set.
 */
export interface SavingsGoalRecord {
  id: string;
  organizationId: string;
  name: string;
  kind: SavingsGoalKind;
  currency: string;
  targetMinor: bigint;
  /** Saved before the goal was made. */
  openingMinor: bigint;
  targetDate: IsoDate | null;
  monthlyMinor: bigint | null;
  /** The month the current plan was made in. */
  planFrom: IsoMonth;
  status: SavingsGoalStatus;
  /** Among the profile's goals that are not closed, 0 first: the main goal. A closed goal keeps its last one. */
  position: number;
  /** The expense that bought it, once; with the rate when it is in another currency. The goal is then CLOSED. */
  boughtExpenseId: string | null;
  boughtRate: SavingsGoalRate | null;
  closedAt: Date | null;
  /** MUT-2458: the last day the person said the saved money is still set aside; null before the first answer. */
  stillSetAsideOn: IsoDate | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Money set aside for a goal, or taken back, or a skipped month. Never edited: undoing one removes it. */
export interface SavingsGoalEntryRecord {
  id: string;
  goalId: string;
  organizationId: string;
  kind: GoalEntryKind;
  /** In the goal's currency; negative on a TAKE_OUT, 0 on a SKIP. */
  amountMinor: bigint;
  occurredOn: IsoDate;
  /** What was typed, when it was in another currency; same sign as `amountMinor`. */
  original: ({ currency: string; amountMinor: bigint } & SavingsGoalRate) | null;
  createdAt: Date;
}

export type NewSavingsGoal = Pick<SavingsGoalRecord, 'name' | 'kind' | 'currency' | 'targetMinor' | 'openingMinor' | 'targetDate' | 'monthlyMinor' | 'planFrom'>;
export type SavingsGoalPatch = Partial<Pick<SavingsGoalRecord, 'name' | 'kind' | 'targetMinor' | 'openingMinor' | 'targetDate' | 'monthlyMinor' | 'planFrom' | 'status' | 'position' | 'stillSetAsideOn'>>;
export type NewSavingsGoalEntry = Pick<SavingsGoalEntryRecord, 'kind' | 'amountMinor' | 'occurredOn' | 'original'>;

/** `negative`: more would be out than was ever put in. */
export type UpdateSavingsGoalResult = UpdateResult<SavingsGoalRecord> | { kind: 'negative' } | { kind: 'bought' };
export type AddSavingsGoalEntryResult = { kind: 'added'; entry: SavingsGoalEntryRecord } | { kind: 'not_found' } | { kind: 'closed' } | { kind: 'negative' } | { kind: 'month_done'; entry: SavingsGoalEntryRecord };
export type BuySavingsGoalResult = UpdateResult<SavingsGoalRecord> | { kind: 'bought' } | { kind: 'expense_not_found' } | { kind: 'expense_taken' };

/**
 * Every write is one transaction under the profile's row lock (Postgres), so the saved amount can't be raced below zero,
 * a month is confirmed once, and the positions stay 0, 1, 2… Reads answer copies.
 */
export interface SavingsGoalRepository {
  /** Every goal: those not closed by position, then the closed ones, newest first. */
  list(organizationId: string): Promise<SavingsGoalRecord[]>;
  getById(organizationId: string, id: string): Promise<SavingsGoalRecord | null>;
  /** Every goal's entries, newest first. */
  entriesOf(organizationId: string): Promise<SavingsGoalEntryRecord[]>;
  /** Last in the order, so the first goal is the main one. */
  create(organizationId: string, goal: NewSavingsGoal, at: Date): Promise<SavingsGoalRecord>;
  /** `position` moves it among the goals that are not closed. Closing takes it out of the order; opening it again puts it last. */
  update(organizationId: string, id: string, expectedVersion: number, patch: SavingsGoalPatch, at: Date): Promise<UpdateSavingsGoalResult>;
  /** For good, with its entries. */
  remove(organizationId: string, id: string, expectedVersion: number): Promise<{ kind: 'removed' } | { kind: 'not_found' } | { kind: 'stale'; record: SavingsGoalRecord }>;
  /** One MONTH or SKIP per goal and calendar month: `month_done` names the one there. A MONTH takes a SKIP's place. */
  addEntry(organizationId: string, goalId: string, entry: NewSavingsGoalEntry, at: Date): Promise<AddSavingsGoalEntryResult>;
  /** The Undo. */
  removeEntry(organizationId: string, goalId: string, entryId: string): Promise<{ kind: 'removed' } | { kind: 'not_found' } | { kind: 'closed' } | { kind: 'negative' }>;
  /** Links the purchase and closes the goal. The expense is a live one of the same profile, and pays for one goal at most. */
  buy(organizationId: string, id: string, expectedVersion: number, expense: { expenseId: string; rate: SavingsGoalRate | null }, at: Date): Promise<BuySavingsGoalResult>;
  /** Undoes `buy`: the link goes and the goal is ACTIVE again, last in the order. */
  unbuy(organizationId: string, id: string, expectedVersion: number, at: Date): Promise<UpdateResult<SavingsGoalRecord>>;
}

// ---- MUT-2462 (epic MUT-2447, ADR-777): regular items ---------------------------------------------------------------

export interface RegularItemRecord extends RegularFacts {
  id: string;
  organizationId: string;
  /** Null: named by its supplier, category or customer. */
  name: string | null;
  /** The suggestion it was added from; one item per suggestion. */
  suggestionKey: string | null;
  /** MUT-2622: money in asked about month by month; null on what was added for Your year alone. */
  moneyKind: string | null;
  /** 1..31, 31 being the last day. */
  payDay: number | null;
  /** The person's business it is paid from (Pay yourself). */
  businessId: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}
export type NewRegularItem = Omit<RegularItemRecord, 'id' | 'organizationId' | 'version' | 'createdAt' | 'updatedAt' | 'moneyKind' | 'payDay' | 'businessId'> & Partial<Pick<RegularItemRecord, 'moneyKind' | 'payDay' | 'businessId'>>;
export type RegularItemPatch = Partial<Pick<RegularItemRecord, 'name' | 'amountMinor' | 'upToMinor' | 'intervalMonths' | 'startMonth' | 'endMonth' | 'categoryId' | 'moneyKind' | 'payDay' | 'businessId'>>;

/** MUT-2622 (ADR-796): the answer for one month of a regular amount. */
export interface RegularMonthRecord {
  id: string;
  organizationId: string;
  itemId: string;
  month: string;
  state: 'RECEIVED' | 'NOT_RECEIVED';
  /** Null with `withdrawalId` null on RECEIVED: the money is still being written. */
  paymentId: string | null;
  withdrawalId: string | null;
  /** The answer wrote that money, so Undo takes it back; false when it linked money already recorded. */
  madeMoney: boolean;
  createdAt: Date;
}

export interface RegularItemRepository {
  /** Oldest first. */
  list(organizationId: string): Promise<RegularItemRecord[]>;
  getById(organizationId: string, id: string): Promise<RegularItemRecord | null>;
  /** `taken`: the suggestion was already added; the item there. */
  create(organizationId: string, item: NewRegularItem, at: Date): Promise<{ kind: 'created'; record: RegularItemRecord } | { kind: 'taken'; record: RegularItemRecord }>;
  update(organizationId: string, id: string, expectedVersion: number, patch: RegularItemPatch, at: Date): Promise<UpdateResult<RegularItemRecord>>;
  /** For good; the suggestion it came from is put away with it. */
  remove(organizationId: string, id: string, expectedVersion: number, at: Date): Promise<{ kind: 'removed' } | { kind: 'not_found' } | { kind: 'stale'; record: RegularItemRecord }>;
  /** The keys of the suggestions put away. */
  dismissed(organizationId: string): Promise<string[]>;
  /** Puts a suggestion away, or brings it back. Repeating it changes nothing. */
  setDismissed(organizationId: string, key: string, dismissed: boolean, at: Date): Promise<void>;
  /** MUT-2622: every month answered, oldest month first. */
  months(organizationId: string): Promise<RegularMonthRecord[]>;
  /** Takes the month before anything is written. `held`: it was already taken; the row there, unchanged. */
  claimMonth(organizationId: string, itemId: string, month: string, state: RegularMonthRecord['state'], at: Date): Promise<{ kind: 'claimed' | 'held'; record: RegularMonthRecord } | null>;
  settleMonth(organizationId: string, id: string, money: { paymentId: string | null; withdrawalId: string | null; madeMoney: boolean }): Promise<void>;
  removeMonth(organizationId: string, id: string): Promise<void>;
}

// ---- MUT-2452 (epic MUT-2445, ADR-750 d5): Pay yourself ------------------------------------------------------------

/** The side a note was written on. One written on YOU is never shown on the business. */
export type WithdrawalWrittenOn = 'BUSINESS' | 'YOU';

/**
 * Money a sole trader took from their business: one row, money taken out there and income on their You. Never an expense
 * and never a payment, so no total of the business's, and no view across profiles, reads it.
 */
export interface OwnWithdrawalRecord {
  id: string;
  /** The business the money left. */
  organizationId: string;
  /** Who took it; null once their account is deleted (the business keeps the row). */
  personUserId: string | null;
  amountMinor: bigint;
  currency: string;
  occurredOn: IsoDate;
  note: string | null;
  /** Null exactly when there is no note. */
  noteFrom: WithdrawalWrittenOn | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** `id` (MUT-2622): given by a caller that must be able to write it once only. */
export type NewOwnWithdrawal = Omit<OwnWithdrawalRecord, 'id' | 'personUserId' | 'version' | 'createdAt' | 'updatedAt'> & { personUserId: string; id?: string };
export type OwnWithdrawalPatch = Partial<Pick<OwnWithdrawalRecord, 'amountMinor' | 'occurredOn' | 'note' | 'noteFrom'>>;
/** Where a record is looked for: on the business, or among the person's own. */
export type WithdrawalSide = { organizationId: string } | { personUserId: string };
/** Both days included; absent = no bound. */
export interface WithdrawalRange {
  from?: IsoDate;
  to?: IsoDate;
}

/** The routes decide who may write and what each side is shown; the store only keeps a record inside its side. */
export interface OwnWithdrawalRepository {
  /** Newest first, every owner's. */
  listByBusiness(organizationId: string, range: WithdrawalRange): Promise<OwnWithdrawalRecord[]>;
  /** Newest first, from every business. */
  listByPerson(personUserId: string, range: WithdrawalRange): Promise<OwnWithdrawalRecord[]>;
  getById(side: WithdrawalSide, id: string): Promise<OwnWithdrawalRecord | null>;
  create(input: NewOwnWithdrawal, at: Date): Promise<OwnWithdrawalRecord>;
  update(side: WithdrawalSide, id: string, expectedVersion: number, patch: OwnWithdrawalPatch, at: Date): Promise<UpdateResult<OwnWithdrawalRecord>>;
  /** The Undo: for good, from both sides. */
  remove(side: WithdrawalSide, id: string, expectedVersion: number): Promise<{ kind: 'removed' } | { kind: 'not_found' } | { kind: 'stale'; record: OwnWithdrawalRecord }>;
}

/** MUT-2505 (ADR-806): who a connected app named as managing employees, and the one-setup-write-at-a-time lease. */
export interface BusinessSetupRepository {
  /** Takes the business's write lease until `until`; false while another write holds it. A lease past its time is free. */
  takeWriteLease(input: { organizationId: string; holder: string; at: Date; until: Date }): Promise<boolean>;
  /** Only `holder`'s own lease: one that outlived its time and was taken again stays the new holder's. */
  releaseWriteLease(input: { organizationId: string; holder: string }): Promise<void>;
  listPeopleEditors(organizationId: string, provider: IntegrationProvider): Promise<string[]>;
  /** The apps that named this person as managing the business's employees. */
  peopleEditorApps(organizationId: string, uid: string): Promise<IntegrationProvider[]>;
  addPeopleEditor(input: { organizationId: string; provider: IntegrationProvider; uid: string; at: Date }): Promise<void>;
  removePeopleEditor(input: { organizationId: string; provider: IntegrationProvider; uid: string }): Promise<void>;
}
