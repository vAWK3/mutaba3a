import { bellFieldsOf } from '../receipts/bell-target.js';
import { isWalkInSalesCustomer, walkInSalesCustomer, walkInSalesCustomerIdOf } from '../customers/walk-in.js';
import type { CollectionPushLogRepository } from '../collections/push.js';
import type { HomeDismissalRepository } from '../home/dismissals.js';
import { PAYING_SUBSCRIPTION_STATUSES, sanitizeSiteAcquisition } from '../analytics/site-acquisition.js';
import { prismaCaseEvidence, prismaCollectionCases } from './prisma-collection-cases.js';
import { storageKey } from '../attachments/rules.js';
import { assertChequeExpense, assertExpenseRowWritable, assertExpensePatchWritable } from '../expenses/row-guard.js';
import type { IsoDate } from '../dates.js';
import { NON_PROOF_KINDS } from '../expenses/backing.js';
import { allocationCheckColumns, clearsAllocationCheck } from './allocation-check-columns.js';
import { clearanceOf } from '../issuing/clearance.js';
import { fxColumnsOf, lineBaseOf } from '../issuing/legal-amounts.js';
import { prismaBusinessTeams } from './prisma-business-teams.js';
import { confirmedAtCreation } from '../billing-details/records.js';
import { lockBillingCountryTx, prismaBillingDetails } from './prisma-billing-details.js';
import { prismaBusinessSetup } from './prisma-business-setup.js';
import { carriesNumber } from '../expenses/identifiers.js';
import type { ExpensePaperRead } from './ports.js';
import type { BarmajiyatIdentityRecord, BarmajiyatIdentityRepository, IdentityProof, PendingIdentityLink } from './ports.js';
import { assertOpenPeriod, CLOSE_PENDING_IDS, closeAuditRow, periodLockApplies, watermarkAfterReopen } from '../close/period.js';
import type { StatementScheduleReadRecord, ContactImportRepository } from './ports.js';
import type { ContactImportRecord, ImportMapping, ImportResult } from '../contact-import/types.js';
import type { ReceiptAiState } from '../receipts/ai/consent.js';
import { CONFIRMED_READS_MAX, confirmedRowsFor } from '../bank-statements/confirmed-rows.js';
import { STATEMENT_RETENTION_MS } from '../bank-statements/retention.js';
import { statementSummaryOf } from '../bank-statements/summary.js';
import type { StatementReading } from '../bank-statements/types.js';
import { userSubjectKey } from '../usage/subject.js';
import { cantClaimCount, DESK_MIN_CANDIDATE_NET_MINOR } from '../accountants/desk-counts.js';
import type { VatTreatment } from '../vat.js';
import { addressColumnsFor } from '../organization-address.js';
import { documentCapOf, issueUsageEvents } from '../usage/issue-events.js';
import { hardCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { readerKindOf } from '../receipts/document-kind-field.js';
import { prismaUsage, recordUsageTx, UsageCapReached } from './prisma-usage.js';
import { insertReferralTx, prismaPartners } from './prisma-partners.js';
import { addressesAfterRemoval } from '../receipt-email/senders.js';
import { decideTeamOffer } from '../accountants/team-offer.js';
import { pauseRemovedSenders, startAccess, prismaReceiptEmailSenders } from './prisma-receipt-email-senders.js';
import { prismaAccountantMessageTemplates } from './prisma-accountant-message-templates.js';
import { prismaAccountantMessages } from './prisma-accountant-messages.js';
import { prismaAccountantRequests } from './prisma-accountant-requests.js';
import { prismaPayroll } from './prisma-payroll.js';
import { prismaPayrollHours } from './prisma-payroll-hours.js';
import { prismaPeople } from './prisma-people.js';
import { prismaForm101 } from './prisma-form101.js';
import { FINAL_REJECTION_PREFIX, keyDigestOf } from '../email/key-digest.js';
import { PAYROLL_FILE_KINDS } from './memory-payroll.js';
import { prismaInboundEmails } from './prisma-inbound-emails.js';
import { approvedCreditNoteTx, claimIncomeInvoiceForApprovalTx, incomeInvoiceScanStateTx, prismaIncomeInvoices, setIncomeInvoiceOutcomeTx, toIncomeInvoice } from './prisma-income-invoices.js';
import { prismaInvoiceCopies } from './prisma-invoice-copies.js';
import { CLIENT_NAME_SCAN_MAX, clientByName } from '../income-invoices/match.js';
import type { ApproveIncomeInvoicesInput, ApproveIncomeInvoicesResult, ExternalEntryKind, InboxApprovalCustomer, InboxApprovalItem, InboxApprovalMade, InboxApprovalRefusal, InboxPaymentFields, IncomeInvoiceApprovalRepository, IncomeInvoiceOutcome } from './ports.js';
import { prismaBillingInvoices } from './prisma-billing-invoices.js';
import { prismaBooksCheck } from './prisma-books-check.js';
import { booksCheckWindowOf as parseBooksCheckWindow, type BooksCheckWindow } from '../books-check/window.js';
import { prismaConsents, recordConsentChangeTx, toConsentAnswer } from './prisma-consents.js';
import { takeMarketingAskStep } from '../prompts/marketing-email-ask.js';
import { deskMarketingEmail, MARKETING_EMAIL_ID, signupConsentOf } from '../consent/marketing-email.js';
import { prismaClientRecords } from './prisma-client-records.js';
import { prismaStepUp } from './prisma-step-up.js';
import { prismaBrandPacks } from './prisma-brand-packs.js';
import { prismaBusinessBrand } from './prisma-business-brand.js';
import { prismaOfficeEntries } from './prisma-office-entries.js';
import { prismaBudgets } from './prisma-budgets.js';
import { prismaOwnWithdrawals } from './prisma-own-withdrawals.js';
import { prismaSavingsGoals } from './prisma-savings-goals.js';
import { prismaRegularItems } from './prisma-regular-items.js';
import { prismaDocumentNotes } from './prisma-document-notes.js';
import { prismaAccountingExport } from './prisma-accounting-export.js';
import { withPosting, type PostingOptions } from './prisma-gl-posting.js';
import { lockBooks } from './prisma-gl-journal.js';
import { prismaBackgroundJobs } from './prisma-background-jobs.js';
import { prismaGeneralLedger, type PrismaPosting } from './prisma-general-ledger.js';
import { applyIssuerCopy, prismaTaxIdentities, syncTaxIdentityFromIssuer, toTaxIdentity } from './prisma-tax-identities.js';
import { prismaEntitlements } from './prisma-entitlements.js';
import { prismaDayCloses } from './prisma-day-closes.js';
import { prismaPartnerDevices } from './prisma-partner-devices.js';
import { businessIdentityChanged, prismaPartnerEvents } from './prisma-partner-events.js';
import { firstContacts, patchContacts, type Contacts } from '../issuing/held-contacts.js';
import { firstLetterhead, type HeldLetterhead } from '../issuing/held-letterhead.js';
import { prismaPartnerProfiles } from './prisma-partner-profiles.js';
import { prismaMoments } from './prisma-moments.js';
import { prismaGoalFacts } from './prisma-goal-facts.js';
import { prismaMomentProfiles } from './prisma-moment-profiles.js';
import { prismaMailMeasurement } from './prisma-mail-measurement.js';
import { prismaProductNews } from './prisma-product-news.js';
import { prismaSupport } from './prisma-support.js';
import { prismaReviews } from './prisma-reviews.js';
import { prismaSecurity } from './prisma-security.js';
import { memberSyncRoleChangeAudit, membershipRoleOf, SYSTEM_ACTOR } from '../malafat-members.js';
import { randomUUID } from 'node:crypto';
import { initialState, toClearStates } from '../cheques/states.js';
import { owedVatFields } from '../income/compose.js';
import { KeyedQueue, Semaphore } from './keyed-queue.js';
import { Prisma, PrismaClient, type ConsentAnswer, type DigitalDocumentConsent as PrismaDigitalDocumentConsent, type IssuedDocumentDelivery as PrismaIssuedDocumentDelivery } from '@prisma/client';
import type { KeyScope } from '../auth/scopes.js';
import { parseScopes } from '../auth/scopes.js';
import { categoryNameKey } from '../expenses/names.js';
import { withoutReceiptSummariesOf } from '../expenses/without-receipt.js';
import { presetKeyForName, presetNameKeys } from '../expenses/presets.js';
import { isAutomaticOtherCategory, registrationKey, scoreVendorName, vendorNameKey, VENDOR_NAME_SCAN_CAP, VENDOR_PREFILTER_ROWS } from '../vendors/keys.js';
import { bestVendorSuggestions } from './memory.js';
import { closeOutSuite, suiteClosureOf } from '../billing/engine/closure-prisma.js';
import { organizationLines } from '../billing/engine/lines.js';
import { PrismaEngineStore } from '../billing/engine/prisma-store.js';
import { SENTRY_RULES } from '../observability/sentry-rules.js';
import { ForeignKeyViolation, InsufficientCapacity, LockConflict, StateConflict, UniqueViolation } from './memory.js';
import { resolveClaim } from './idempotency-claim.js';
import { CLAIM_CODE_MAX_ATTEMPTS } from '../auth/claim-code.js';
import { prismaRecordsExport } from './prisma-records-export.js';
import { prismaScans, RESCAN_AFTER_COPY } from './prisma-scans.js';
import { prismaBusinessPapers } from './prisma-business-papers.js';
import { oweErasures, prismaPaperCopies } from './prisma-paper-copies.js';
import { prismaDocumentRequests } from './prisma-document-requests.js';
import { prismaDocumentRequestBatches } from './prisma-document-request-batches.js';
import { prismaRepeatSchedules, recordRepeatIssueTx } from './prisma-repeat.js';
import { prismaQuoteDrafts } from './prisma-quote-drafts.js';
import { PURGE_PROFILE_TABLES, PURGE_UNKEYED_USER_COLUMNS, PURGE_USER_COLUMNS, RETAINED_ISSUING_DOCUMENT_TABLES, RETAINED_ISSUING_PROFILE_TABLES, RETAINED_ISSUING_TABLES } from './prisma-purge-tables.js';
import { ratesLeft } from '../issuing/credit-rates.js';
import { issuedUnderCore, rulesOfMany, type OrganizationRulesFacts } from '../jurisdictions/index.js';
import { CANCELLATION_ZONE, handsOverArchive, retentionSweepMetadata } from '../issuing/retention.js';
import { GRACE_MS, isDueForPurge } from '../accounts/closure.js';
import { decidePurge, purgeAuditRows, type PurgeCandidate, type PurgeDecision } from '../accounts/purge-plan.js';
import { withParty } from '../receipts/unknown.js';
import { editRatesOf } from '../receipts/edit-rates.js';
import { fillAbsent, isCompleteSuggestion } from '../receipts/extract/merge.js';
import { applyMalafatChange, resolveMalafatSuggestions } from '../malafat-suggestions.js';
import { applyTrialPromptAction, resolveTrialPrompt } from '../billing/trial-prompt.js';
import { pauseCounts } from '../billing/retention.js';
import { applyPasskeyNotNow, resolvePasskeyPrompt } from '../auth/passkey-prompt.js';
import { applyPromptAnswer } from '../prompts/policy.js';
import { mergeReminderPrefs, resolveReminderPrefs } from '../reminders/prefs.js';
import type { TermsLocale } from '../legal.js';
import { OPEN_PROPOSAL_STATUSES } from '../proposals/transitions.js';
import { issuesElsewhereWrite, ledgerLock, payByTransferWrite, ownedProfileCreatedAudit, ownedProfileUpdatedAudit, profileOwnerOf, profileTypeOf, type TypeChangeDetail, currenciesWrite } from '../personal-profile.js';
import { givenRightOf, makeOwnerRefusal, mayEndOwnership, moneyRightRefusal, ownsThroughMalafat, roleFromSeat, seatRoleAtSignIn, storedMoneyRight, type SeatSource } from '../auth/money-rights.js';
import { firmAuditRow, invitationAudit, invitationDeadState, removeMemberRefusal, roleChangedAudit, roleForNewMembership, seatRefusal, setRoleRefusal, staffSeatsUsed, TEAM_SWITCH_GRANTED_BY, teamEnableRefusal, teamOwnersOf, teamRefusal, withOwnerTeamAccessOne } from '../firm.js';
import { OWNERS_CEILING, grantOwnerRefusal, handoverRefusal, handoverRequestRefusal, ownerIdsOf, ownerRemovedAudit, ownerTransferredAudit, removeOwnerDecision, type HandoverRefusal } from '../co-owners.js';
import { accountantLeftAsOwnerAudit, isInvitedAddress, ownerGrantedViaInviteAudit, ownerInviteAudit, ownerInviteRefusal, ownerInviteStateOf, seatsUsed, unusableReasonOf } from '../co-owner-invites.js';
import type { DealerType } from '../issuing/types.js';
import { dealerTypeOf } from '../tax-identity/business-type.js';
import { withYearlyLatest, YEARLY_KEY_END } from '../vat-periods/pack.js';
import type { VatPeriodKind } from '../vat-periods/types.js';
import type { LimitedPlan, LimitField, PlanLimitRow } from '../billing/plan-limits.js';
import type { PlanName } from '../billing/plans.js';
import { cachedRows, type CachedRows } from '../billing/plan-limits-cache.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { NO_RECAP_COUNTS } from '../billing/recap.js';
import type {
  CreateGrantInput,
  EntitlementGrantRecord,
  VatClientView,
  FxDailyRateRepository,
  RepresentativeRateRepository,

  ReminderRepository,
  DailyCheckinRepository,
  DailyCheckinResult,
  PlanLimitsRepository,
  VatPeriodRecord,
  VatPeriodRepository,
  VatSweepPerson,
  VatSweepTarget,
  AccountPurgeRepository,
  IssueDocumentInput,
  NotForInvoiceItem,
  NotForInvoiceResult,
  IssueResult,
  IssuedDocumentFilter,
  IssuedDocumentRecord,
  IssuedPaymentLine,
  IssuedPaymentLineInput,
  DigitalConsentRecord,
  DigitalConsentInput,
  DeliveryRowState,
  IssuedDeliveryRecord,
  IssuedDocumentCancellationRecord,
  QuoteRows,
  QuoteConversionInput,
  QuoteConversionRecord,
  QuoteConversionView,
  QuoteOutcome,
  QuoteShareMode,
  FromQuoteView,
  AllocationGrantRecord,
  AllocationHoldRecord,
  IssuedDocumentClearanceRecord,
  ClearanceSource,
  CancelPaymentRequestResult,
  LinkedDocumentRow,
  LinkedDocumentsQuery,
  PutPaymentOnInvoiceResult,
  TakePaymentOffInvoiceResult,
  IssuingRepository,
  IssuingRetentionAction,
  IssuingRetentionEventRecord,
  IssuingRetentionRepository,
  RetainedIssuingProfile,
  PaymentMethod,
  RefundRepository,
  IssuerLogoRecord,
  IssuerSignImageRecord,
  AttachExternalInvoiceInput,
  CreateCustomerInput,
  ExternalInvoiceDocType,
  ExternalInvoiceFileInput,
  ExternalInvoiceRecord,
  ExternalReferenceInput,
  MonthlySummaryChoice,
  OperatorAccountCursor,
  VendorRecord,
  VendorNameRecord,
  VendorRepository,
  SaveBillingAccountConflict,
  BillingRepository,
  EmailRepository,
  TermsAcceptanceInput,
  TermsAcceptanceRecord,
  AccountSetupRepository,
  AccountSetupTokenRecord,
  CreateUserInput,
  PersonSetupLinkRecord,
  SignupLinkRecord,
  WantedPlan,
  SignupReviewRecord,
  SignupReviewRepository,
  SignupReviewRow,
  UserStatus,
  AttachmentFilter,
  AttachmentRecord,
  AuditEventInput,
  ExpenseCategoryInput,
  ProfileTypeChange,
  AttachmentRepository,
  AuditEventRecord,
  CreditRecord,
  JsonObject,
  AuditFilter,
  CreateAttachmentInput,
  AppendVersionInput,
  RetainerVersionRecord,
  AgreementFilter,
  AccountantGrantRecord,
  AccountantGrantRepository,
  FirmInvitationRecord,
  FirmInvitationRepository,
  AddFromTeamResult,
  MakeOwnerInput,
  MakeOwnerResult,
  SetMoneyRightInput,
  SetMoneyRightResult,
  DecideFirmInvitationResult,
  AcceptOwnerInviteResult,
  AnswerHandoverResult,
  HandOverResult,
  RequestHandoverResult,
  CreateOwnerInviteResult,
  DeclineOwnerInviteResult,
  EndOwnerInviteResult,
  OwnerInviteAcceptRefusal,
  OwnerInviteRecord,
  Organization,
  OwnerInviteRepository,
  SignupOwnerInviteResult,
  InviteAccountantResult,
  SignupAccountantResult,
  AddShareLinkViewerResult,
  CreateShareLinkResult,
  ShareLinkRecord,
  ShareLinkRepository,
  StatementLinkRecord,
  StatementLinkRepository,
  QuoteAcceptanceRecord,
  QuoteChangeRequestRecord,
  NoteMarkResult,
  QuotePlaceFilter,
  QuoteLinkRecord,
  QuoteLinkRepository,
  ShareLinkViewerRecord,
  AgreementRecord,
  AgreementRepository,
  AllocationInput,
  AllocationRecord,
  CreateAdjustmentReceivableInput,
  CreatePaymentInput,
  CreditInput,
  PaymentFilter,
  AllocationState,
  PaymentRecord,
  PaymentRepository,
  ApiKeyRecord,
  ApiKeyRepository,
  ApplySupplementInput,
  ReduceAgreementInput,
  CorrectAgreementInput,
  CorrectionInstallmentInput,
  CorrectAgreementResult,
  LiveAllocationOn,
  CorrectOutcomeInput,
  OutcomeWriteInput,
  AuditRepository,
  InstallmentRecord,
  ReceivableFilter,
  ReceivableRecord,
  ReceivableRepository,
  RetainerChargeRecord,
  SupplementRecord,
  VatRateRepository,
  CustomerFilter,
  CustomerRecord,
  DueInputsRecord,
  CustomerRepository,
  ExternalEntityType,
  ExternalReferenceRepository,
  IdempotencyClaim,
  IdempotencyRepository,
  RequestKeyMatch,
  UserIdempotencyClaim,
  UserIdempotencyRepository,
  IntegrationRecord,
  IntegrationRepository,
  LedgerStore,
  OrganizationRepository,
  Page,
  PageRequest,
  ProjectFilter,
  ProjectRecord,
  ProjectEntryChange,
  ProjectListKind,
  ProjectRepository,
  UpdateResult,
  FeeProposalRecord,
  FeeProposalRepository,
  TransitionResult,
  MembershipRecord,
  MembershipRepository,
  SessionRecord,
  SessionRepository,
  PasskeyDeviceType,
  PasskeyRecord,
  PasskeyRepository,
  PushDeviceRepository,
  BankStatementReadRecord,
  BankStatementReadRepository,
  StatementChoiceRecord,
  StatementConfirmCounts,
  StatementConfirmMade,
  StatementConfirmRecord,
  StatementRowPayment,
  ConfirmStatementInput,
  ConfirmStatementResult,
  UndoStatementConfirmInput,
  UndoDailyTotalInput,
  UndoDailyTotalResult,
  UndoStatementConfirmResult,
  StatementRowKeyRecord,
  StatementWindowRecord,
  PushEnvironment,
  PushPlatform,
  FeaturesRepository,
  UserFeatureRecord,
  OAuthAuthorizationRequestRecord,
  ExternalIdentityRecord,
  HeldMarketingEmail,
  MalafatSignInFacts,
  MalafatSignInOutcome,
  MalafatSignInRecord,
  MalafatSignInRepository,
  SignInCodeRecord,
  SignInCodeRepository,
  TwoFactorChallengeRecord,
  TwoFactorFirstStep,
  TwoFactorRecord,
  TwoFactorRepository,
  ExternalIdentityRepository,
  MalafatRole,
  MembershipRole,
  MemberSyncResult,
  OAuthClientRecord,
  OAuthCodeRecord,
  OAuthGrantRecord,
  OAuthGrantRevokedReason,
  OAuthRepository,
  OAuthTokenInput,
  OAuthTokenRecord,
  UserLocale,
  UserRecord,
  UserRepository,
  ProvisionCustomerResult,
  ReissueProvisionedLinkResult,
  ProvisionRepository,
  ConversionCursor,
  ConversionFilter,
  ConversionRecord,
  ConversionRepository,
  ExpenseCategoryChangesResult,
  ExpenseCategoryRecord,
  ExpenseCategoryRepository,
  PaymentAccountKind,
  PaymentAccountRecord,
  CreatePaymentAccountInput,
  PaymentAccountRepository,
  BounceResult,
  ChequeDirection,
  ChequeRecord,
  ChequeRow,
  ChequeRepository,
  ChequeIntakeFields,
  ChequeIntakeRecord,
  ChequeIntakeRepository,
  NewCheque,
  ReturnResult,
  UndoBounceResult,
  ExpenseCursor,
  ExpenseFilter,
  ExpenseGroupFilter,
  ExpenseGroupOverrideMode,
  ExpenseGroupOverrideRecord,
  ExpenseGroupRepository,
  AiRecheck,
  ApprovedReceiptFields,
  ExpenseReceiptRecord,
  ExpenseReceiptRepository,
  ReadIdentifiers,
  ReceiptSource,
  ReceiptCursor,
  ReceiptSort,
  ReceiptDocumentKind,
  ReceiptDraft,
  ReceiptDocumentKindSource,
  ReceiptThumbnailStatus,
  ReceiptSuggestion,
  ExpenseRecord,
  VendorAliasRecord,
  VendorAliasRepository,
  VendorFiling,
  ExpenseRepository,
  NeedsReceiptFilter,
  WithoutReceiptFilter,
  CreateExpenseInput,
  IncomeWriteInput,
  IncomeWriteResult,
  InboxEntryCursor,
  InboxEntryKind,
  AgentWriteLock,
  InboxEntryRepository,
  EntriesRepository,
  ClientActivity,
  ClientDeskCounts,
  EntryRow,
  FeedPageRequest,
  OwnRows,
  UploadedRows,
  MoneyDateCursor,
  PageCursor,
  AcceptAccountantResult,
  PeriodPackRepository,
  BillingPlanChangeRecord,
  BillingPlanChangeKindRecord,
  BillingPlanChangeStateRecord,
  BillAllocationRecord,
  BillCursor,
  BillFilter,
  BillPaymentRecord,
  BillPaymentView,
  BillRecord,
  BillRepository,
  PilotEndNoticeChannel,
  PilotEndNoticeOutcome,
  PilotEndNoticeRecord,
  PilotEndNoticeStage,
  ScanRepository,
  FixLinkTemplates,
} from './ports.js';
import { bothOnStatement, givenBack, keptValuesOf, takenFrom, withinFree } from '../payments/join.js';
import { SCHEDULE_READS_LIMIT, CAPTURE_UNDO_REASON, SAME_PAYMENT_REASON, CHEQUE_BOUNCED, CHEQUE_BOUNCED_REASON, tallyByCurrency, NO_TRANSFER_DETAILS, PRINTED_ONLY_CLEARED, definedTransferFields, EXTERNAL_INVOICE_DOC_TYPES, STATEMENT_CAPTURE_SOURCE, MCP_CAPTURE_SOURCE, AGENT_REVIEW_MIME, mailPrefsOf, VAT_ASKS_PER_PERIOD, MONTHLY_SUMMARY_CHOICES, READY_RECEIPT, pickFirstReceipts, SETUP_LINK_STATUSES, STRIPE_EVENT_ERROR_MAX, OPEN_ALLOCATION_HOLD_STATUSES, SENT_REMINDER_CHANNELS } from './ports.js';
import { featureOfOffKey, GRANT_NAMES, isFeature, LISTED_FEATURES, SELF_GRANTED_BY } from '../features.js';
import { billPaymentNumber, ledgerYear, receivableNumber } from '../payments/numbering.js';
import { planBillPayment, splitPlan } from '../bills/allocate.js';
import { postingFor } from '../bills/posting.js';
import { billOutstanding, billStatusFor, changesPaidMoney } from '../bills/state.js';
import { creditLeft, creditStatusFor, leavesReview, validateApplication, type ApplicationTarget } from '../supplier-credits/state.js';
import type { CustomerPayMethodsRepository, PayMethodKind, PayMethodRecord, PayMethodRepository, PayMethodSet } from './ports.js';
import type { CollectionEndReason, CollectionPauseReason, CollectionPolicyRecord, CollectionPolicyRepository, CollectionSequenceRecord, CollectionSequenceRepository, CollectionSequenceState, CollectionStage, CollectionLevel, CollectionStageRule } from '../collections/records.js';
import type { CustomerReminderLogRecord, CustomerReminderRepository, SavedItemNames, SavedItemRecord, SavedItemRepository, NotificationReminderKind, NotificationRepository, ReminderChannel } from './ports.js';

/** MUT-2007: a stored saved item as the port reads it. */
function savedItemOf(r: { id: string; organizationId: string; names: unknown; nameKeys: string[]; searchText: string; kind: string; unitPriceMinor: bigint; currency: string; pricesIncludeVat: boolean; vatExempt: boolean; unit: string | null; archivedAt: Date | null; useCount: number; lastUsedAt: Date | null; version: number; createdByUserId: string | null; createdAt: Date; updatedAt: Date }): SavedItemRecord {
  return { id: r.id, organizationId: r.organizationId, names: r.names as SavedItemNames, nameKeys: r.nameKeys, searchText: r.searchText, kind: r.kind as SavedItemRecord['kind'], unitPriceMinor: r.unitPriceMinor, currency: r.currency, pricesIncludeVat: r.pricesIncludeVat, vatExempt: r.vatExempt, unit: r.unit, archivedAt: r.archivedAt, useCount: r.useCount, lastUsedAt: r.lastUsedAt, version: r.version, createdByUserId: r.createdByUserId, createdAt: r.createdAt, updatedAt: r.updatedAt };
}

/** MUT-2006: a stored reminder row as the port reads it. */
function reminderLogOf(r: { id: string; organizationId: string; customerId: string; currency: string; receivableIds: string[]; channel: string; messageLanguage: string; remindedAt: Date; remindedByUserId: string | null; sequenceId: string | null; stage: string | null; registered: boolean | null }): CustomerReminderLogRecord {
  return { id: r.id, organizationId: r.organizationId, customerId: r.customerId, currency: r.currency, receivableIds: r.receivableIds, channel: r.channel as ReminderChannel, messageLanguage: r.messageLanguage, remindedAt: r.remindedAt, remindedByUserId: r.remindedByUserId, sequenceId: r.sequenceId, stage: r.stage as CollectionStage | null, registered: r.registered };
}

/** MUT-2322: a stored collection policy as the port reads it. */
function collectionPolicyOf(r: { organizationId: string; stages: Prisma.JsonValue; autoStart: boolean; minDaysBetweenSteps: number | null; caseMinDaysOverdue: number | null; caseMinAmount: Prisma.JsonValue; caseMinAttempts: number | null; defaultLevel: string | null; version: number; updatedAt: Date; updatedByUserId: string | null }): CollectionPolicyRecord {
  return { organizationId: r.organizationId, stages: (r.stages as unknown as CollectionStageRule[] | null) ?? null, autoStart: r.autoStart, minDaysBetweenSteps: r.minDaysBetweenSteps, caseMinDaysOverdue: r.caseMinDaysOverdue, caseMinAmount: (r.caseMinAmount as Record<string, string> | null) ?? null, caseMinAttempts: r.caseMinAttempts, defaultLevel: r.defaultLevel as CollectionLevel | null, version: r.version, updatedAt: r.updatedAt, updatedByUserId: r.updatedByUserId };
}

/** MUT-2322: a stored collection sequence as the port reads it. */
function collectionSequenceOf(r: { id: string; organizationId: string; customerId: string; currency: string; state: string; anchorOn: string; startedAt: Date; startedByUserId: string | null; pausedAt: Date | null; pauseReason: string | null; promisedOn: string | null; endedAt: Date | null; endReason: string | null; version: number; createdAt: Date; updatedAt: Date }): CollectionSequenceRecord {
  return { ...r, state: r.state as CollectionSequenceState, pauseReason: r.pauseReason as CollectionPauseReason | null, endReason: r.endReason as CollectionEndReason | null };
}
import type { SupplierCreditApplicationRecord, SupplierCreditOnTarget, SupplierCreditRecord, SupplierCreditRepository, SupplierCreditStatus, SupplierCreditTarget, SupplierCreditView } from './ports.js';
import { COPY_REPLAY_MS, type CopyKind } from '../issuing/copies.js';
import { BILL_DOC_TYPES, MONEY_DOC_TYPES, paidByOf, type MoneyDocument } from '../issuing/billing-documents.js';
import { legacyPaymentLines, lineInputsOf, paymentLineRows } from '../issuing/payment-lines.js';
import { allocationHistoryOf, freedByCreditNoteAt } from './allocation-history.js';
import { freeMinor, onInvoiceMark, receiptOf, samePaymentOf, undoneMark, vatMonthsMoved, withCreditNotes } from '../issuing/recorded-money.js';
import { creditNoteRefusal, entryAmount, fromEntryMode, linkedPays, fromEntryRefusal, ledgerPlan, postsNewOwed, shareEntryState, type EntryState, type LedgerPlan } from '../issuing/ledger-plan.js';
import { billsDeliveryNote, deliveryNoteRefusal, isLiveNoteInvoice, NOTE_INVOICE_TYPES, type NoteInvoice } from '../issuing/delivery-note-invoice.js';
import { CHARGE_DOC_TYPES, documentedOf } from '../issuing/documented-charge.js';
import { billsRequestShare, hasNoOwnOwed, invoicePostsOwed, invoicesEarlierDocument, noOwedCreditRefusal, owedOf, receiptInvoiceRefusal, receiptMoneyOf, requestInvoiceRefusal } from '../issuing/receipt-invoice.js';
import { planRelease, splitCredit, type LiveAllocation } from '../issuing/credit-split.js';
import type { DeliveryCopy } from '../issuing/delivery.js';
import type { Currency } from '../money.js';
import { documentEventsOf, WRITE_OFF_AUDIT_ACTIONS, writeOffOfAudit } from '../issuing/document-events.js';
import type { ListSearch } from '../search/list-search.js';
import { THREE_DECIMAL_CURRENCIES, type DocumentSearch } from '../accountants/document-search.js';
import { readsEntitlementsOnly } from '../platform/partner-apps.js';
import { foldedContains } from './fold-sql.js';
import { prismaSearch } from './prisma-search.js';
import { cursorKeyOf, cursorRow, DEFAULT_ISSUED_SORT, isAmountSort, parseSearch, type IssuedSort } from '../issuing/list-filter.js';
import type { IssuedDocumentCounts, IssuedMonthCount } from '../issuing/document-states.js';
import { lockedShareOf, quoteFacts, QUOTE_STATUS_OF_FILTER, type QuoteStateFilter } from '../issuing/quote.js';
import { blocksCancel, isLive, paymentRequestFacts, referringToRequest, requestCoverRefusal, type PaymentRequestFacts, type ReferringDocument } from '../issuing/payment-request.js';
import { DEFAULT_DOCUMENTS_PREFERENCE, type DocumentsPreference, type DuePaymentInput, type DueReceivableInput } from '../issuing/documents-due.js';
import { numberGaps } from '../issuing/gaps.js';
import { acceptRefusal, afterLast, changeRequestRefusal, roundRefusal, type QuoteRoundRow, type SentQuoteState } from '../issuing/quote-rounds.js';
import { DOC_TYPE_RANK, NO_MONEY_DOC_TYPES, SIGN_IMAGE_SLOT, type IssuedDocType, type SignImageKind } from '../issuing/types.js';
import { NO_SIGNALS, parseSwitches, withSwitches } from '../issuing/document-switches.js';
import { subscriptionChangeAudit, subscriptionChanged } from './billing-audit.js';
import { withReadRetry } from './prisma-read-retry.js';
import { createdAtCursorOf, mergeByMoneyDate, mergeNewestFirst, moneyDateCursorOf, moneyDateKeyOf } from '../entries/merge.js';
import { pickOffice } from '../accountants/office.js';

/** MUT-571 */
const TAX_CONNECTION_SELECT = { organizationId: true, environment: true, accessTokenSealed: true, accessExpiresAt: true, refreshTokenSealed: true, refreshExpiresAt: true, connectedByUserId: true, connectedAt: true, version: true } as const;

/** MUT-647 */
const toExternal = (row: { entryKind: string; docType: string | null } & Omit<ExternalInvoiceRecord, 'entryKind' | 'docType'>): ExternalInvoiceRecord => ({
  ...row,
  entryKind: row.entryKind === 'RECEIVED' ? 'RECEIVED' : 'OWED',
  docType: (EXTERNAL_INVOICE_DOC_TYPES as readonly string[]).includes(row.docType ?? '') ? (row.docType as ExternalInvoiceDocType) : null,
});

/** MUT-646 */
/** MUT-569: documents per lines query (Postgres takes at most 32,767 bind parameters). */
const ISSUED_LINES_CHUNK = 5_000;
const SETUP_SELECT = { organizationId: true, logoId: true, signatureId: true, stampId: true, numberingAnsweredAt: true, introSeenAt: true, defaultsSavedAt: true } as const;
const toLogo = (row: { id: string; organizationId: string; contentType: string; bytes: Uint8Array; sha256: string; createdAt: Date }): IssuerLogoRecord => ({
  ...row,
  contentType: row.contentType === 'image/png' ? 'image/png' : 'image/jpeg',
  bytes: new Uint8Array(row.bytes),
});
/** MUT-1633: a sign image row, read back under the kind it was asked for (the query already filtered on it). */
const toSignImage = (row: { id: string; organizationId: string; contentType: string; bytes: Uint8Array; sha256: string; createdAt: Date }, kind: SignImageKind): IssuerSignImageRecord => ({ ...toLogo(row), kind });

/**
 * Production LedgerStore over Postgres.
 *
 * Constraint violations are translated to the same error classes the memory
 * store throws, so routes handle one vocabulary. Scopes are validated on read:
 * a row with an unknown scope (only possible by hand-editing the table) is
 * treated as having none of its scopes rather than some of them.
 */
/** MUT-1448: the month a Needs receipt row lists under: its statement's, else that of its own date (alias `e`, `c` = bank_statement_confirms). */
function toAllocationHold(row: { id: string; organizationId: string; requestKey: string; docType: string; currency: string; documentDate: string; grossMinor: bigint; customerName: string | null; message: string | null; status: string; requestedByUserId: string | null; decidedByUserId: string | null; decidedVia: string | null; decidedAt: Date | null; createdAt: Date; entryKind: string | null; entryId: string | null; shareOf: string | null }): AllocationHoldRecord {
  const { entryKind, entryId, shareOf, ...rest } = row;
  // MUT-2004: holds written before have no entry.
  const entry = entryKind && entryId ? { kind: entryKind as 'owed' | 'received', id: entryId, shareOf } : null;
  return { ...rest, status: row.status as AllocationHoldRecord['status'], decidedVia: row.decidedVia as AllocationHoldRecord['decidedVia'], entry };
}

/**
 * MUT-2763: the live payments a statement made, with the Confirm that made each: the payment itself, or what stands for it
 * after one or more corrections, while the statement's row is still its own (an undone statement clears that link).
 */
const statementMadePayments = (organizationId: string) => Prisma.sql`
  WITH RECURSIVE chain AS (
    SELECT p."id" AS "paymentId", p."statementLinkConfirmId" AS "confirmId", p."replacesPaymentId" AS "previousId" FROM "payments" p
    WHERE p."organizationId" = ${organizationId}::uuid AND p."status" = 'POSTED' AND p."statementConfirmId" IS NULL AND p."statementLinkConfirmId" IS NOT NULL AND p."replacesPaymentId" IS NOT NULL
    UNION ALL
    SELECT chain."paymentId", chain."confirmId", b."replacesPaymentId" FROM chain JOIN "payments" b ON b."id" = chain."previousId"
    WHERE b."statementConfirmId" IS NULL AND b."replacesPaymentId" IS NOT NULL
  ), made AS (
    SELECT p."id" AS "paymentId", p."statementConfirmId" AS "confirmId" FROM "payments" p WHERE p."organizationId" = ${organizationId}::uuid AND p."status" = 'POSTED' AND p."statementConfirmId" IS NOT NULL
    UNION ALL
    SELECT chain."paymentId", chain."confirmId" FROM chain JOIN "payments" b ON b."id" = chain."previousId" WHERE b."statementConfirmId" = chain."confirmId"
  )`;
const NEEDS_RECEIPT_MONTH = Prisma.sql`COALESCE(c."statementMonth", substr(e."occurredOn", 1, 7))`;

/** A business profile (personal-profile.ts `isBusinessProfile`) as SQL, for the expense alias `e`. */
const BUSINESS_PROFILE = Prisma.sql`EXISTS (SELECT 1 FROM "organizations" o WHERE o."id" = e."organizationId" AND o."personalOwnerUserId" IS NULL AND (o."profileType" IS NULL OR o."profileType" <> 'PERSONAL'))`;

/**
 * No READY, live receipt that proves the payment, for the expense alias `e`. The kinds that never prove it are
 * `NON_PROOF_KINDS` (expenses/backing.ts, MUT-2029): one definition for this SQL, the memory store and the backing.
 */
const NO_PROOF_RECEIPT = Prisma.sql`NOT EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL AND (r."documentKind" IS NULL OR r."documentKind" <> ALL(${[...NON_PROOF_KINDS]}::text[])))`;

/**
 * MUT-1651 (ADR-497): the ONE rule body of Needs receipt. Business profile, live, not rejected, not marked "No receipt",
 * no proof-of-payment receipt, optionally narrowed by supplier and own date. Needs receipt's page, counts, ids, the month
 * waive, the desk's count and Books check R4 all select through it. Expects the aliases `e` (expenses) and `c`
 * (bank_statement_confirms, LEFT JOIN on e.statementConfirmId).
 */
function needsReceiptWhere(organizationIds: string | readonly string[], filter?: NeedsReceiptFilter): Prisma.Sql {
  return Prisma.sql`e."organizationId" = ANY(${typeof organizationIds === 'string' ? [organizationIds] : [...organizationIds]}::uuid[])
    AND e."deletedAt" IS NULL
    AND e."receiptWaived" = false
    AND e."approval" NOT IN ('REJECTED', 'TO_REVIEW')
    AND ${BUSINESS_PROFILE}
    AND ${NO_PROOF_RECEIPT}
    AND NOT EXISTS (SELECT 1 FROM "payslips" ps WHERE ps."expenseId" = e."id" AND ps."supersededAt" IS NULL AND ps."withdrawnAt" IS NULL)
    ${filter?.vendorId ? Prisma.sql`AND e."vendorId" = ${filter.vendorId}::uuid` : Prisma.empty}
    ${filter?.from ? Prisma.sql`AND e."occurredOn" >= ${filter.from}` : Prisma.empty}
    ${filter?.to ? Prisma.sql`AND e."occurredOn" <= ${filter.to}` : Prisma.empty}`;
}

/** MUT-1651 (D7): the Without receipt bucket's rows: needsReceiptWhere's twin with the mark set instead of clear. */
function withoutReceiptWhere(organizationIds: readonly string[], filter?: WithoutReceiptFilter): Prisma.Sql {
  return Prisma.sql`e."organizationId" = ANY(${[...organizationIds]}::uuid[])
    AND e."deletedAt" IS NULL
    AND e."receiptWaived" = true
    AND e."approval" NOT IN ('REJECTED', 'TO_REVIEW')
    AND ${BUSINESS_PROFILE}
    AND ${NO_PROOF_RECEIPT}
    ${filter?.from ? Prisma.sql`AND e."occurredOn" >= ${filter.from}` : Prisma.empty}
    ${filter?.to ? Prisma.sql`AND e."occurredOn" <= ${filter.to}` : Prisma.empty}`;
}

/** MUT-2791: the profile's held contacts. */
const HELD_SELECT = { heldPhone: true, heldEmail: true, heldWebsite: true } as const;
const heldContactsOf = (row: { heldPhone: string | null; heldEmail: string | null; heldWebsite: string | null } | null): Contacts => ({ phone: row?.heldPhone ?? null, email: row?.heldEmail ?? null, website: row?.heldWebsite ?? null });

/** Read under the profile's row lock, so holding a contact and creating the details can't pass each other. */
async function lockHeldContacts(tx: Prisma.TransactionClient, organizationId: string): Promise<Contacts> {
  await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR NO KEY UPDATE`;
  return heldContactsOf(await tx.organization.findUnique({ where: { id: organizationId }, select: HELD_SELECT }));
}

/** MUT-2898: the letterhead held beside them. */
async function heldLetterheadOf(db: Pick<Prisma.TransactionClient, 'organization'>, organizationId: string): Promise<HeldLetterhead> {
  const row = await db.organization.findUnique({ where: { id: organizationId }, select: { heldDocumentStyle: true, heldSignerName: true } });
  return { documentStyle: row?.heldDocumentStyle ?? null, signerName: row?.heldSignerName ?? null };
}

/** MUT-2800: takes the row of an original that never arrived. One DELETE, so of two racing copies only one gets it. */
async function claimOriginal(tx: Prisma.TransactionClient, organizationId: string, documentId: string): Promise<boolean> {
  return (await tx.issuedDocumentOriginalUndelivered.deleteMany({ where: { organizationId, documentId } })).count === 1;
}

export class PrismaLedgerStore implements LedgerStore {
  /** MUT-731 (ADR-284): `starterPlan` is the server's STARTER_PLAN (BillingRepository.starterPlan). Absent = off. */
  constructor(
    private readonly prisma: PrismaClient,
    options: { billingDetailsDue?: Date | null; starterPlan?: boolean; pilotEnd?: boolean; malafatPays?: boolean; paidBusinessCaps?: boolean; paidHardCaps?: boolean; onPlanLimitsError?: (error: unknown) => void; posting?: PrismaPosting; postWrites?: PostingOptions; billingEngine?: boolean } = {},
  ) {
    this.planLimitRows = cachedRows(async () => (await this.prisma.planLimitChange.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toPlanLimitRow), options.onPlanLimitsError ? { onError: options.onPlanLimitsError } : {});
    this.posting = options.posting ?? null;
    this.billingEngine = options.billingEngine ? new PrismaEngineStore(prisma) : null;
    this.organizationLines = this.billingEngine && organizationLines(this.billingEngine, () => new Date());
    if (options.postWrites) this.prisma = withPosting(prisma, options.postWrites);
    (this.billing as { starterPlan: boolean }).starterPlan = options.starterPlan === true;
    (this.billing as { pilotEnd: boolean }).pilotEnd = options.pilotEnd === true;
    (this.billing as { malafatPays: boolean }).malafatPays = options.malafatPays === true;
    (this.billing as { paidBusinessCaps: boolean }).paidBusinessCaps = options.paidBusinessCaps === true;
    (this.billing as { paidHardCaps: boolean }).paidHardCaps = options.paidHardCaps === true;
    (this.billingDetails as { due: Date | null }).due = options.billingDetailsDue ?? null;
  }

  /** MUT-1281: the ledger's posting rules, for `generalLedger.sync`; null posts nothing. `postWrites` (MUT-1282) makes every money write post. Both are GENERAL_LEDGER's. */
  private readonly posting: PrismaPosting | null;
  /** MUT-2571: BILLING_ENGINE's own tables, over this store's connections (the database has few); null while it is off. */
  readonly billingEngine: PrismaEngineStore | null;
  private readonly organizationLines: ReturnType<typeof organizationLines> | null;

  static connect(databaseUrl: string, options: { billingDetailsDue?: Date | null; starterPlan?: boolean; pilotEnd?: boolean; malafatPays?: boolean; paidBusinessCaps?: boolean; paidHardCaps?: boolean; onPlanLimitsError?: (error: unknown) => void; posting?: PrismaPosting; postWrites?: PostingOptions; billingEngine?: boolean } = {}): PrismaLedgerStore {
    // ADR-091 (MUT-148): a minimal error never prints the query input into a log line or an error report.
    // MUTABA3A-API-4: a read is retried once when Postgres closed an idle connection (P1017).
    return new PrismaLedgerStore(withReadRetry(new PrismaClient({ datasources: { db: { url: databaseUrl } }, errorFormat: SENTRY_RULES.serverPrismaErrorFormat })), options);
  }

  async disconnect(): Promise<void> {
    await this.prisma.$disconnect();
  }

  async ping(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }

  readonly organizations: OrganizationRepository = {
    create: (input) => translate(() => this.prisma.organization.create({ data: input })),
    setMoneyOwnerMtb3a: ({ id, enabled, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const existing = await tx.organization.findUnique({ where: { id } });
        if (!existing) return null;
        const organization = await tx.organization.update({ where: { id }, data: { moneyOwnerMtb3aAt: enabled ? (existing.moneyOwnerMtb3aAt ?? at) : null } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return organization;
      }),
    getById: (id) => this.prisma.organization.findUnique({ where: { id } }),
    getByIds: (ids) => this.prisma.organization.findMany({ where: { id: { in: [...ids] } } }),
    getBySlug: (slug) => this.prisma.organization.findUnique({ where: { slug } }),
    list: () => this.prisma.organization.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    createOwned: (ownerUserId, input, cap, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-182: the user's row is what two concurrent creates queue on, so the count below can never be raced past the cap.
          // NO KEY UPDATE (qa-reconcile D2): it still queues two creates, but no longer blocks every insert that references the user.
          await tx.$queryRaw`SELECT id FROM users WHERE id = ${ownerUserId}::uuid FOR NO KEY UPDATE`;
          const count = await tx.organization.count({ where: ownedBy(ownerUserId) });
          if (count >= cap) return { kind: 'limit' as const, count };
          const { at, address, issuesInvoicesElsewhere, customersPayByTransfer, transferAccount, billingDetails, billedSeparately, ...fields } = input;
          const organization = await tx.organization.create({ data: { ...fields, ...addressColumnsFor(address), issuesInvoicesElsewhere: issuesInvoicesElsewhere === true, customersPayByTransfer: customersPayByTransfer ?? null, ...(billedSeparately ? { billedSeparatelyAt: at } : {}), ownerUserId, createdAt: at } });
          const membership = toMembership(await tx.membership.create({ data: { userId: ownerUserId, organizationId: organization.id, createdAt: at } }));
          // MUT-2420 (ADR-785): so are the confirmed billing details, which pick its rules.
          if (billingDetails) await tx.organizationBillingDetails.create({ data: confirmedAtCreation(organization.id, billingDetails, ownerUserId, at) });
          // MUT-1606 (ADR-488): the printed receiving account, committed with the profile or not at all.
          if (transferAccount) await createPaymentAccountIn(tx, { ...transferAccount, organizationId: organization.id }, at);
          // qa-reconcile D3: committed with the profile, so a failed audit can never leave a profile behind for a retry to duplicate.
          await tx.auditEvent.createMany({ data: auditRows(ownedProfileCreatedAudit(organization, audit), at) });
          return { kind: 'created' as const, organization, membership };
        }),
      ),
    countOwnedBy: (userId) => this.prisma.organization.count({ where: ownedBy(userId) }),
    listOwnedBy: (userId) => this.prisma.organization.findMany({ where: ownedBy(userId), orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    renameMalafatFirm: (id, name, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, id);
          const current = await tx.organization.findFirst({ where: { id, memberSyncAt: { not: null } } });
          if (!current) return { kind: 'not_found' as const };
          if (current.name === name) return { kind: 'unchanged' as const };
          await tx.organization.update({ where: { id }, data: { name, version: { increment: 1 } } });
          await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return { kind: 'renamed' as const };
        }),
      ),
    updateOwned: (id, ownerUserId, expectedVersion, patch, preset, at, audit, issuerCopy) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-182, in order (eng review D3/D4): hold the row, check owner and version, retype (uncategorize, delete,
          // seed), set the fields, bump the version once, audit (qa-reconcile D3). organizations_personal_owned_check
          // refuses a BUSINESS MUT-120 profile.
          await lockOrganization(tx, id);
          // MUT-373: its creator, or a co-owner — whose branch demands an owned BUSINESS profile (outside voice OV2), so an
          // OWNER-role member of an operator firm never matches, and the D1 stamp below only ever runs for the creator.
          // MUT-2301: a Malafat firm's Partner (an OWNER member of a firm with `memberSyncAt`) matches through `malafatFirmOwnedBy`; no stamp for them.
          const current = await tx.organization.findFirst({ where: { id, OR: [ownedBy(ownerUserId), coOwnedBy(ownerUserId), malafatFirmOwnedBy(ownerUserId)] } });
          if (!current) return { kind: 'not_found' as const };
          if (current.version !== expectedVersion) return { kind: 'stale' as const, record: current };
          // MUT-2301: a Malafat firm has no stored type, yet the server counts it as a business (`isBusinessProfile`).
          const from = profileTypeOf(current);
          const retype = patch.profileType !== undefined && patch.profileType !== from;
          // MUT-373 (OV3): under the same lock a co-owner grant takes, so a profile can't be retyped PERSONAL while shared.
          if (retype && patch.profileType === 'PERSONAL' && (await tx.membership.count({ where: { organizationId: id, role: 'OWNER' } })) > 1) {
            return { kind: 'co_owned' as const };
          }
          // MUT-1280: the books keep the currency they opened in (under the lock opening them takes).
          // MUT-1282: and they are a business's: a profile that keeps books stays one.
          const locks = ledgerLock(current.defaultCurrency, patch, retype);
          if (locks && (await tx.glBooks.findUnique({ where: { organizationId: id }, select: { organizationId: true } }))) return { kind: 'ledger_locked' as const, field: locks };
          // MUT-1296: refused before any write (the CHECK would refuse it anyway); a change to PERSONAL clears it.
          const elsewhere = issuesElsewhereWrite(current, patch.profileType ?? from, patch.issuesInvoicesElsewhere);
          if (elsewhere === 'refuse') return { kind: 'not_business' as const };
          // MUT-1468: the bill due days are a business profile's.
          if (patch.billTermDays !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' as const };
          if (patch.currencies !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' as const };
          if (patch.owedPricesIncludeVat !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' as const };
          // MUT-1606: so is the transfer answer; a change to PERSONAL clears it.
          const payByTransfer = payByTransferWrite(current, patch.profileType ?? from, patch.customersPayByTransfer);
          if (payByTransfer === 'refuse') return { kind: 'not_business' as const };
          // MUT-1962: so is its address (Business details own it, ADR-554).
          if (patch.address !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' as const };
          const typeChange = retype ? await replaceCategories(tx, id, preset ?? [], at) : null;
          const data: Prisma.OrganizationUncheckedUpdateInput = { version: { increment: 1 } };
          // qa-reconcile D1: a MUT-120 profile the old revision wrote without an owner gets stamped on its first update.
          if (current.ownerUserId === null && current.memberSyncAt === null) Object.assign(data, { ownerUserId, profileType: from });
          if (patch.name !== undefined) data.name = patch.name;
          if (patch.defaultCurrency !== undefined) data.defaultCurrency = patch.defaultCurrency;
          const currencies = currenciesWrite(current, patch);
          if (currencies !== undefined) data.currencies = currencies;
          if (patch.profileType !== undefined) data.profileType = patch.profileType;
          // MUT-2136 (D8): the new type's list is a new list; Get started offers the review again.
          if (retype) data.categoriesReviewedAt = null;
          if (elsewhere.value !== undefined) data.issuesInvoicesElsewhere = elsewhere.value;
          if (patch.billTermDays !== undefined) data.billTermDays = patch.billTermDays;
          if (patch.owedPricesIncludeVat !== undefined) data.owedPricesIncludeVat = patch.owedPricesIncludeVat;
          if (payByTransfer !== undefined) data.customersPayByTransfer = payByTransfer;
          if (patch.address !== undefined) Object.assign(data, patch.address);
          const record = await tx.organization.update({ where: { id }, data });
          if (issuerCopy) await applyIssuerCopy(tx, id, issuerCopy, at);
          // MUT-1970 (ADR-557): the address is part of the business identity.
          if (patch.address !== undefined) await businessIdentityChanged(tx, id, at);
          const events = ownedProfileUpdatedAudit(id, { from, to: record.profileType }, audit, typeChange && { ...typeChange, seeded: preset?.length ?? 0 }, elsewhere.change);
          await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'updated' as const, record, typeChange: typeChange?.impact ?? null };
        }),
      ),
    typeChangeImpact: (id) => typeChangeImpactOf(this.prisma, id),
    setTeam: (id, input, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, id);
          const current = await tx.organization.findUnique({ where: { id } });
          if (!current) return { kind: 'not_found' as const };
          const owner = profileOwnerOf(current);
          const members = await tx.membership.findMany({ where: { organizationId: id }, select: { userId: true, role: true } });
          const refusal = input.enabled ? teamEnableRefusal(current, input.ownerUserIds, new Set(members.map((m) => m.userId))) : null;
          if (refusal) return refusal;
          // An owned profile's team is its owner's `team_access`; an operator firm always has one (firm.ts `teamFeaturesOn`).
          const held = owner !== null && (await tx.userFeatureGrant.findUnique({ where: { userId_feature: { userId: owner, feature: 'team_access' } } }))?.revokedAt === null;
          if (owner ? held === input.enabled : !input.enabled) return { kind: 'updated' as const, organization: current, changed: false };
          if (!input.enabled) {
            await tx.userFeatureGrant.updateMany({ where: { userId: owner!, feature: 'team_access', revokedAt: null }, data: { revokedAt: at } });
            await tx.auditEvent.createMany({ data: auditRows([firmAuditRow(id, 'firm.disabled', audit)], at) });
            return { kind: 'updated' as const, organization: current, changed: true };
          }
          // MUT-373: an owned profile's co-owners stay OWNER.
          const owners = teamOwnersOf(current, input.ownerUserIds, members.filter((m) => m.role === 'OWNER').map((m) => m.userId));
          await tx.membership.updateMany({ where: { organizationId: id, userId: { in: owners } }, data: { role: 'OWNER', ownerThroughMalafatAt: null } });
          await endStaffPayroll(tx, id, owners);
          await tx.membership.updateMany({ where: { organizationId: id, userId: { notIn: owners } }, data: { role: 'BOOKKEEPER', ownerThroughMalafatAt: null } });
          if (owner) {
            await tx.userFeatureGrant.upsert({
              where: { userId_feature: { userId: owner, feature: 'team_access' } },
              create: { userId: owner, feature: 'team_access', grantedBy: TEAM_SWITCH_GRANTED_BY, grantedAt: at },
              update: { revokedAt: null, grantedBy: TEAM_SWITCH_GRANTED_BY, grantedAt: at },
            });
          }
          await tx.auditEvent.createMany({ data: auditRows([firmAuditRow(id, 'firm.enabled', audit, { ownerUserIds: owners })], at) });
          return { kind: 'updated' as const, organization: current, changed: true };
        }),
      ),
    setRequireApproval: (id, requireApproval, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-307: the row lock orders two owners' switches, so only a real change writes and audits.
          await lockOrganization(tx, id);
          const current = await tx.organization.findUnique({ where: { id } });
          if (!current) return { kind: 'not_found' as const };
          if (current.requireApproval === requireApproval) return { kind: 'updated' as const, organization: current, changed: false };
          // No version bump: not a profile field edit (the owner's open edit form keeps its If-Match).
          const organization = await tx.organization.update({ where: { id }, data: { requireApproval } });
          await tx.auditEvent.createMany({ data: auditRows([firmAuditRow(id, 'firm.approval_changed', audit, { requireApproval })], at) });
          return { kind: 'updated' as const, organization, changed: true };
        }),
      ),
    closeMonth: (id, month, expectedThrough, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-312: the UPDATE-strength lock waits for every expense write holding FOR SHARE, then holds new ones off.
          await lockOrganization(tx, id);
          // MUT-1282: and the books' row, which every posting takes: none lands in the month after it closes.
          await lockBooks(tx, id);
          const current = await tx.organization.findUnique({ where: { id }, select: { closedThroughMonth: true } });
          if (!current) return { kind: 'not_found' as const };
          if (current.closedThroughMonth !== expectedThrough) return { kind: 'moved' as const, closedThrough: current.closedThroughMonth };
          // DR10: no waiting expense in the months this close takes (after the old watermark, up to the month).
          const pending = await tx.expense.findMany({
            where: { organizationId: id, deletedAt: null, approval: 'PENDING', occurredOn: { lte: `${month}-31`, ...(expectedThrough ? { gt: `${expectedThrough}-31` } : {}) } },
            select: { id: true },
            orderBy: [{ occurredOn: 'asc' }, { id: 'asc' }],
          });
          if (pending.length > 0) return { kind: 'pending' as const, count: pending.length, ids: pending.slice(0, CLOSE_PENDING_IDS).map((e) => e.id) };
          const organization = await tx.organization.update({ where: { id }, data: { closedThroughMonth: month } });
          await tx.auditEvent.createMany({ data: auditRows([closeAuditRow(id, 'period.closed', audit, { month })], at) });
          return { kind: 'closed' as const, organization };
        }),
      ),
    reopenMonth: (id, month, reason, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, id);
          // MUT-1282: and the books' row, which every posting takes: none lands in the month after it closes.
          await lockBooks(tx, id);
          const current = await tx.organization.findUnique({ where: { id }, select: { closedThroughMonth: true } });
          if (!current) return { kind: 'not_found' as const };
          if (current.closedThroughMonth !== month) return { kind: 'not_latest' as const, closedThrough: current.closedThroughMonth };
          const year = Number(month.slice(0, 4));
          if ((await tx.glFiscalYear.count({ where: { organizationId: id, year } })) > 0) return { kind: 'year_closed' as const, year };
          const organization = await tx.organization.update({ where: { id }, data: { closedThroughMonth: watermarkAfterReopen(month) } });
          await tx.auditEvent.createMany({ data: auditRows([closeAuditRow(id, 'period.reopened', audit, { month, reason })], at) });
          return { kind: 'reopened' as const, organization };
        }),
      ),
  };

  readonly apiKeys: ApiKeyRepository = {
    create: async (input) => toApiKey(await translate(() => this.prisma.apiKey.create({ data: input }))),
    findByPrefix: async (prefix) => mapNullable(await this.prisma.apiKey.findUnique({ where: { prefix } }), toApiKey),
    getById: async (id) => mapNullable(await this.prisma.apiKey.findUnique({ where: { id } }), toApiKey),
    listByOrganization: async (organizationId) =>
      (await this.prisma.apiKey.findMany({ where: { organizationId }, orderBy: { createdAt: 'asc' } })).map(toApiKey),
    touchLastUsed: async (id, at) => {
      await this.prisma.apiKey.updateMany({ where: { id }, data: { lastUsedAt: at } });
    },
    revoke: async (id, reason, at) => {
      // Only the first revocation writes; a repeated revoke is a no-op (idempotent, plan §7.4 spirit).
      await this.prisma.apiKey.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at, revokedReason: reason } });
      return mapNullable(await this.prisma.apiKey.findUnique({ where: { id } }), toApiKey);
    },
  };

  readonly users: UserRepository = {
    create: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const created = await insertPerson(tx, { ...input, status: 'ACTIVE', emailVerifiedAt: input.emailVerifiedAt ?? null, trialStartedAt: null });
          // MUT-235 review fix: the first setup link commits with the user, or neither does.
          if (input.setupLink) {
            await tx.accountSetupToken.create({ data: { userId: created.user.id, ...input.setupLink, createdAt: input.at } });
          }
          // MUT-2375: what whoever opens the account recorded about marketing_email, with the account.
          if (input.consentChange) await recordConsentChangeTx(tx, { userId: created.user.id, ...input.consentChange });
          return created;
        }),
      ),
    getById: async (id) => mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser),
    findByEmail: async (email) => mapNullable(await this.prisma.user.findUnique({ where: { email } }), toUser),
    setPassword: async (id, passwordHash, at) => {
      const { count } = await this.prisma.user.updateMany({
        where: { id },
        data: { passwordHash, passwordChangedAt: at, passwordChosen: true, failedSignIns: 0, lockedUntil: null, updatedAt: at },
      });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    // MUT-459: under the person's row lock, so two racing grants change (and audit) once.
    setOperator: async ({ userId, operator, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ operatorAt: Date | null }>>`SELECT "operatorAt" FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        if ((locked.operatorAt !== null) === operator) return { user: toUser((await tx.user.findUniqueOrThrow({ where: { id: userId } }))), changed: false };
        const user = await tx.user.update({ where: { id: userId }, data: { operatorAt: operator ? at : null, updatedAt: at } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return { user: toUser(user), changed: true };
      }),
    setStatus: async (id, status, at) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.user.updateMany({ where: { id }, data: { status, updatedAt: at } });
        if (count === 0) return null;
        // MUT-235 review fix: a disable kills open setup links, so re-enabling never revives one.
        if (status === 'DISABLED') {
          await tx.accountSetupToken.updateMany({ where: { userId: id, usedAt: null, cancelledAt: null }, data: { cancelledAt: at } });
        }
        return mapNullable(await tx.user.findUnique({ where: { id } }), toUser);
      }),
    recordFailedSignIn: async (id, at, lockUntil) => {
      const { count } = await this.prisma.user.updateMany({
        where: { id },
        data: { failedSignIns: { increment: 1 }, updatedAt: at, ...(lockUntil ? { lockedUntil: lockUntil } : {}) },
      });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    recordSignIn: async (id, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { lastSignInAt: at, failedSignIns: 0, lockedUntil: null, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    // MUT-191: read, union and write under a row lock, so concurrent dismissals from two devices both survive
    updateMalafatSuggestions: async (id, change, at) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ malafatSuggestions: unknown }>>`SELECT "malafatSuggestions" FROM "users" WHERE "id" = ${id}::uuid FOR UPDATE`;
        if (!locked) return null;
        const next = applyMalafatChange(locked.malafatSuggestions, change);
        return toUser(await tx.user.update({ where: { id }, data: { malafatSuggestions: next as unknown as Prisma.InputJsonValue, updatedAt: at } }));
      }),
    // MUT-418: the same row-lock discipline, so a welcome answered on two devices keeps the first
    // MUT-675: the first dismissal's time stays (a conditional update), a null clears it
    setGetStartedDismissedAt: async (id, dismissedAt, at) => {
      if (dismissedAt === null) await this.prisma.user.updateMany({ where: { id }, data: { getStartedDismissedAt: null, updatedAt: at } });
      else await this.prisma.user.updateMany({ where: { id, getStartedDismissedAt: null }, data: { getStartedDismissedAt: dismissedAt, updatedAt: at } });
      return mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    markBusiness: async (id, at) => {
      // MUT-787 (ADR-363): a conditional write, so a repeat, a second business profile or a second device keeps the first time.
      await this.prisma.user.updateMany({ where: { id, businessAt: null }, data: { businessAt: at, updatedAt: at } });
      return mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    recordSignupChoice: async (id, choice, at) => {
      // MUT-787 (ADR-363): conditional writes, so a repeat or a second device keeps the first time; private never clears business.
      if (choice === 'business') await this.prisma.user.updateMany({ where: { id, businessAt: null }, data: { businessAt: at, updatedAt: at } });
      else await this.prisma.user.updateMany({ where: { id, privateChosenAt: null }, data: { privateChosenAt: at, updatedAt: at } });
      return mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    setMonthlySummaryMail: async (id, choice, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { monthlySummaryMail: choice, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    setPhone: async (id, phone, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { phone, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    receiptAiOf: async (id) => mapNullable(await this.prisma.user.findUnique({ where: { id }, select: RECEIPT_AI_SELECT }), toReceiptAiState),
    // MUT-1013: the switch and its audit rows in one transaction.
    setReceiptAi: async (id, consent, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.user.updateMany({ where: { id }, data: { receiptAiConsentAt: consent ? at : null, receiptAiConsentVersion: consent?.version ?? null, updatedAt: at } });
        if (count === 0) return null;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return mapNullable(await tx.user.findUnique({ where: { id }, select: RECEIPT_AI_SELECT }), toReceiptAiState);
      }),
    dismissReceiptAiOffer: async (id, version, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { receiptAiOfferDismissedVersion: version, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id }, select: RECEIPT_AI_SELECT }), toReceiptAiState);
    },
    // MUT-1013 (AC10): a conditional write, so only one call ever runs the backfill.
    claimReceiptAiBackfill: async (id, at) => (await this.prisma.user.updateMany({ where: { id, receiptAiBackfilledAt: null }, data: { receiptAiBackfilledAt: at } })).count === 1,
    setMailCategory: async (id, category, off, at) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ mailPrefs: unknown }>>`SELECT "mailPrefs" FROM "users" WHERE "id" = ${id}::uuid FOR UPDATE`;
        if (!locked) return null;
        const mailPrefs = mailPrefsOf(locked.mailPrefs);
        if (off) mailPrefs[category] = 'OFF';
        else delete mailPrefs[category];
        const row = await tx.user.update({ where: { id }, data: { mailPrefs, updatedAt: at } });
        return toUser(row);
      }),
    setOfferMail: async (id, choice, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { offerMail: choice, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    setBooksCheckWindow: async (id, window, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { booksCheckWindow: window, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    setProfilePreferences: async (id, prefs, at) => {
      const data = { ...(prefs.defaultProfileId !== undefined ? { defaultProfileId: prefs.defaultProfileId } : {}), ...(prefs.personalHidden !== undefined ? { personalHidden: prefs.personalHidden } : {}), updatedAt: at };
      const { count } = await this.prisma.user.updateMany({ where: { id }, data });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    setLocale: async (id, locale, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id }, data: { locale, updatedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.user.findUnique({ where: { id } }), toUser);
    },
    updateTrialPrompt: async (id, action, at) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ trialPrompt: unknown }>>`SELECT "trialPrompt" FROM "users" WHERE "id" = ${id}::uuid FOR UPDATE`;
        if (!locked) return null;
        const next = applyTrialPromptAction(locked.trialPrompt, action, at);
        return toUser(await tx.user.update({ where: { id }, data: { trialPrompt: next as unknown as Prisma.InputJsonValue, updatedAt: at } }));
      }),
    latestTermsAcceptance: async (userId) =>
      mapNullable(await this.prisma.termsAcceptance.findFirst({ where: { userId }, orderBy: { version: 'desc' } }), toTermsAcceptance),
    listLatestTermsVersions: async () =>
      (
        await this.prisma.user.findMany({
          orderBy: { email: 'asc' },
          select: { id: true, email: true, status: true, termsAcceptances: { orderBy: { version: 'desc' }, take: 1, select: { version: true, clientRelease: true } } },
        })
      ).map((u) => ({
        userId: u.id,
        email: u.email,
        status: u.status,
        latestVersion: u.termsAcceptances[0]?.version ?? null,
        latestClientRelease: u.termsAcceptances[0]?.clientRelease ?? null,
      })),
    // MUT-527: a sequential scan of users is fine at this size (13 in production); TD notes an index if it grows.
    listForOperator: async ({ q, limit, cursor, pilot }) => {
      const pattern = q ? escapeLike(q) : null;
      // MUT-757: a pilot grant is one with a cohort that isn't ACCOUNTANT, revoked or ended ones included.
      const pilotGrant: Prisma.EntitlementGrantWhereInput = { cohort: { not: null }, tier: { not: 'ACCOUNTANT' } };
      const where: Prisma.UserWhereInput = {
        AND: [
          pattern ? { OR: [{ email: { contains: pattern, mode: 'insensitive' } }, { displayName: { contains: pattern, mode: 'insensitive' } }] } : {},
          cursor ? afterOperatorCursor(cursor) : {},
          pilot ? { entitlementGrants: { some: pilotGrant } } : {},
        ],
      };
      const rows = await this.prisma.user.findMany({
        where,
        orderBy: [{ lastSignInAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
        include: {
          featureGrants: { where: { revokedAt: null, feature: { in: [...LISTED_FEATURES] } }, select: { feature: true }, orderBy: { feature: 'asc' } },
          entitlementGrants: {
            where: pilotGrant,
            select: { cohort: true, createdAt: true, expiresAt: true, revokedAt: true, referredBy: { select: { id: true, email: true, displayName: true } } },
          },
        },
      });
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(({ featureGrants, entitlementGrants, ...row }) => ({
          user: toUser(row),
          features: featureGrants.map((g) => g.feature),
          pilotGrants: entitlementGrants.map((g) => ({ ...g, cohort: g.cohort! })),
          pilotWatchConsentAt: row.pilotWatchConsentAt,
        })),
        nextCursor: rows.length > limit && last ? { lastSignInAt: last.lastSignInAt, createdAt: last.createdAt, id: last.id } : null,
      };
    },
    // MUT-2266/2268 (ADR-703): the site page behind a sign-up; re-sanitized on read, so a hand-edited row never leaks free text.
    siteAcquisitionOf: async (userId) => {
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { acquisition: true } });
      return row ? sanitizeSiteAcquisition(row.acquisition) : null;
    },
    siteSignupsSince: async (since) => {
      const rows = await this.prisma.user.findMany({
        where: { createdAt: { gte: since }, acquisition: { not: Prisma.DbNull } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, acquisition: true, billingAccount: { select: { subscriptions: { where: { status: { in: [...PAYING_SUBSCRIPTION_STATUSES] } }, select: { id: true }, take: 1 } } } },
      });
      return rows.flatMap((row) => {
        const acquisition = sanitizeSiteAcquisition(row.acquisition);
        return acquisition ? [{ userId: row.id, acquisition, paying: (row.billingAccount?.subscriptions.length ?? 0) > 0 }] : [];
      });
    },
    acceptTerms: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const created = await insertTermsAcceptance(tx, input.userId, input, input.at);
          if (created && input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          return { created };
        }),
      ),
    // MUT-237: the same NO KEY UPDATE lock accountSetup.redeem takes, so a sign-in racing this call either
    // commits first (then gets revoked below, unless it is the excepted session) or sees the new hash and refuses.
    changePassword: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const [person] = await tx.$queryRaw<Array<{ passwordHash: string | null }>>`SELECT "passwordHash" FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
          if (!person) return null;
          // MUT-238 review: two changes can each verify the old password before either holds this lock. The one that
          // gets it second finds the hash it verified gone and its own session revoked by the first, and writes nothing.
          const kept = await tx.session.findFirst({
            where: { id: input.exceptSessionId, userId: input.userId, revokedAt: null },
            select: { id: true, kind: true, userAgent: true, passkeyId: true, absoluteExpiresAt: true, twoFactorAt: true },
          });
          if (person.passwordHash !== input.verifiedPasswordHash || !kept) throw new StateConflict('user', 'CREDENTIAL_CHANGED');
          const user = await tx.user.update({
            where: { id: input.userId },
            data: { passwordHash: input.passwordHash, passwordChangedAt: input.at, passwordChosen: true, failedSignIns: 0, lockedUntil: null, updatedAt: input.at },
          });
          await tx.session.updateMany({
            where: { userId: input.userId, revokedAt: null, id: { not: input.exceptSessionId } },
            data: { revokedAt: input.at, revokedReason: 'password_changed' },
          });
          if (input.rotation) {
            // MUT-262: a new row under the new digest, then the old one revoked. A digest collision (P2002) aborts the
            // whole transaction, so the password and the old token are both left as they were.
            await tx.session.update({ where: { id: kept.id }, data: { revokedAt: input.at, revokedReason: 'password_rotated' } });
            await tx.session.create({
              data: {
                userId: input.userId,
                tokenDigest: input.rotation.tokenDigest,
                kind: kept.kind,
                createdAt: input.at,
                credentialsVerifiedAt: input.at,
                lastSeenAt: input.at,
                idleExpiresAt: new Date(Math.min(input.at.getTime() + input.rotation.idleMs, kept.absoluteExpiresAt.getTime())),
                absoluteExpiresAt: kept.absoluteExpiresAt,
                userAgent: kept.userAgent,
                passkeyId: kept.passkeyId,
                // MUT-459 (review): a password change proves the password only; the rotated session has no step-up.
                stepUpAt: null,
                // MUT-710 (review 6): changing the password isn't losing a factor; the second step carries over.
                twoFactorAt: kept.twoFactorAt,
              },
            });
          } else {
            // The kept session just proved the old password and set the new one: verified as of the change, so the
            // middleware's passwordChangedAt check lets it through. Its deadlines stay where sign-in put them.
            await tx.session.updateMany({
              where: { id: input.exceptSessionId, userId: input.userId, revokedAt: null },
              // MUT-459 (re-review C): a password change proves the password only, so the kept session loses its step-up.
              data: { credentialsVerifiedAt: input.at, stepUpAt: null, confirmedAt: null },
            });
          }
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          // MUT-434 (D11): a password change disconnects every agent too, in this transaction.
          await revokeOAuthGrantsInTx(tx, input.userId, 'password_changed', input.at, input.agentGrantAudit ?? []);
          return toUser(user);
        }),
      ),
    // MUT-333: the same row lock the hard delete's claim takes (R1), so a close, a cancel and a claim serialize.
    billingPayerHoldsOf: async (userId, at) =>
      this.billingEngine ? this.prisma.$transaction(async (tx) => (await suiteClosureOf(tx, userId, at))?.blockers ?? []) : [],
    requestClosure: (input) =>
      this.prisma.$transaction(async (tx) => {
        const [person] = await tx.$queryRaw<Array<{ deleteAfter: Date | null }>>`SELECT "deleteAfter" FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
        if (!person) return null;
        if (person.deleteAfter !== null) throw new StateConflict('user', 'ALREADY_CLOSING');
        const kept = await tx.session.findFirst({ where: { id: input.exceptSessionId, userId: input.userId, revokedAt: null }, select: { id: true } });
        if (!kept) throw new StateConflict('user', 'CREDENTIAL_CHANGED');
        const user = await tx.user.update({
          where: { id: input.userId },
          data: { closeRequestedAt: input.at, deleteAfter: input.deleteAfter, closeEndedSubscriptionIds: input.endedSubscriptionIds, purgeStartedAt: null, purgeLastTriedAt: null, updatedAt: input.at },
        });
        await tx.session.updateMany({
          where: { userId: input.userId, revokedAt: null, id: { not: input.exceptSessionId } },
          data: { revokedAt: input.at, revokedReason: 'account_closing' },
        });
        // MUT-1098 (AC8): a closing person's live owner invites are cancelled with the closure.
        const live = await tx.ownerInvite.findMany({ where: { invitedByUserId: input.userId, status: 'PENDING', expiresAt: { gt: input.at } } });
        if (live.length > 0) {
          await tx.ownerInvite.updateMany({ where: { id: { in: live.map((i) => i.id) }, status: 'PENDING' }, data: { status: 'CANCELLED', endedAt: input.at } });
        }
        const cancelled = live.map((i) => ownerInviteAudit(toOwnerInvite(i), 'owner_invite.cancelled', input.userId, null, { reason: 'account_closing' }));
        const audit = [...input.audit, ...cancelled];
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
        return toUser(user);
      }),
    cancelClosure: ({ userId, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const before = toUser(await tx.user.findUniqueOrThrow({ where: { id: userId } }));
        const ended = before.closure;
        if (!ended || ended.purgeStartedAt || ended.deleteAfter.getTime() <= at.getTime()) return null;
        const user = await tx.user.update({
          where: { id: userId },
          data: { closeRequestedAt: null, deleteAfter: null, closeEndedSubscriptionIds: [], purgeStartedAt: null, purgeLastTriedAt: null, updatedAt: at },
        });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return { user: toUser(user), ended };
      }),
  };

  readonly sessions: SessionRepository = {
    create: async (input) => {
      const data = {
        userId: input.userId,
        tokenDigest: input.tokenDigest,
        kind: input.kind,
        createdAt: input.at,
        credentialsVerifiedAt: input.at,
        lastSeenAt: input.at,
        idleExpiresAt: input.idleExpiresAt,
        absoluteExpiresAt: input.absoluteExpiresAt,
        userAgent: input.userAgent,
        ...(input.passkeyId === undefined ? {} : { passkeyId: input.passkeyId }),
        // MUT-459: a passkey sign-in is itself the operator's step-up (step-up.ts); a password sign-in is none.
        ...(input.passkeyId ? { stepUpAt: input.at } : {}),
        ...(input.twoFactorAt ? { twoFactorAt: input.twoFactorAt } : {}),
      };
      const { verifiedPasswordHash, identityLink } = input;
      if (verifiedPasswordHash === undefined && !identityLink) return toSession(await translate(() => this.prisma.session.create({ data })));
      // MUT-235 review: FOR SHARE conflicts with the FOR NO KEY UPDATE that a setup-link lock or redeem holds until it
      // commits, so this waits for either and then sees its result. A credential that changed since sign-in verified it,
      // or a person no longer ACTIVE, gets no session. MUT-1753: nor does its Barmajiyat connection, written here too.
      return retryLostIdentityRace(() => translate(() =>
        this.prisma.$transaction(async (tx) => {
          const [owner] = await tx.$queryRaw<Array<{ passwordHash: string | null; status: string }>>`SELECT "passwordHash", status FROM users WHERE id = ${input.userId}::uuid FOR SHARE`;
          if (!owner) throw new ForeignKeyViolation('sessions.userId');
          if (verifiedPasswordHash !== undefined && (owner.passwordHash !== verifiedPasswordHash || owner.status !== 'ACTIVE')) throw new StateConflict('user', 'CREDENTIAL_CHANGED');
          const link = identityLink ? await linkIdentityTx(tx, { ...identityLink, userId: input.userId, at: input.at }) : null;
          if (link && !link.linked) throw new StateConflict('barmajiyat_identity', link.reason);
          return { ...toSession(await tx.session.create({ data })), ...(link?.linked && link.created ? { identityLinked: true as const } : {}) };
        }),
      ));
    },
    findByDigest: async (tokenDigest) => mapNullable(await this.prisma.session.findUnique({ where: { tokenDigest } }), toSession),
    getById: async (id) => mapNullable(await this.prisma.session.findUnique({ where: { id } }), toSession),
    touch: async (id, at, idleExpiresAt) => {
      await this.prisma.session.updateMany({ where: { id }, data: { lastSeenAt: at, idleExpiresAt } });
    },
    revoke: async (id, reason, at) => {
      await this.prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at, revokedReason: reason } });
      return mapNullable(await this.prisma.session.findUnique({ where: { id } }), toSession);
    },
    revokeAllForUser: async (userId, reason, at) =>
      (await this.prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: at, revokedReason: reason } })).count,
    // MUT-459: conditional on the session still being live, so a revocation that commits first wins.
    markStepUp: async (id, at) => (await this.prisma.session.updateMany({ where: { id, revokedAt: null }, data: { stepUpAt: at } })).count === 1,
    // MUT-2586: as markStepUp, with the audit of it in the same transaction.
    markConfirmed: (id, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        if ((await tx.session.updateMany({ where: { id, revokedAt: null }, data: { confirmedAt: at } })).count !== 1) return false;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return true;
      }),
    // MUT-461: the operator's account view; uses @@index([userId]).
    countLiveForUser: (userId, at) => this.prisma.session.count({ where: { userId, revokedAt: null, idleExpiresAt: { gt: at }, absoluteExpiresAt: { gt: at } } }),
  };

  /**
   * MUT-306: firm invitations. Every write runs under the firm's row lock (lockOrganization), the lock membership
   * changes take too, so the seat count, the owner count and the one-PENDING-per-address index can't be raced past.
   */
  readonly firmInvitations: FirmInvitationRepository = {
    create: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await teamOrganizationIn(tx, input.organizationId);
          if (!organization) return { kind: 'not_found' as const };
          const team = teamRefusal(organization);
          if (team) return team;
          const holder = await tx.user.findUnique({ where: { email: input.email }, select: { id: true } });
          if (holder && (await tx.membership.findUnique({ where: { userId_organizationId: { userId: holder.id, organizationId: input.organizationId } }, select: { userId: true } }))) {
            return { kind: 'already_member' as const };
          }
          await tx.firmInvitation.updateMany({
            where: { organizationId: input.organizationId, email: input.email, status: 'PENDING', expiresAt: { lte: input.at } },
            data: { status: 'EXPIRED', decidedAt: input.at },
          });
          const live = await tx.firmInvitation.findFirst({ where: { organizationId: input.organizationId, email: input.email, status: 'PENDING' } });
          const seat = seatRefusal(input.role, await staffSeatsIn(tx, input.organizationId, input.at, live?.id ?? null), input.maxStaff);
          if (seat) return seat;
          if (live) {
            const renewed = toFirmInvitation(
              await tx.firmInvitation.update({
                where: { id: live.id },
                data: { role: input.role, locale: input.locale, invitedByUserId: input.invitedByUserId, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt },
              }),
            );
            await writeAudit(tx, input.auditFor(renewed), input.at);
            return { kind: 'renewed' as const, invitation: renewed };
          }
          const created = toFirmInvitation(
            await tx.firmInvitation.create({
              data: {
                organizationId: input.organizationId,
                email: input.email,
                role: input.role,
                locale: input.locale,
                invitedByUserId: input.invitedByUserId,
                tokenDigest: input.tokenDigest,
                status: 'PENDING',
                expiresAt: input.expiresAt,
                createdAt: input.at,
              },
            }),
          );
          await writeAudit(tx, input.auditFor(created), input.at);
          return { kind: 'created' as const, invitation: created };
        }),
      ),
    resend: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await teamOrganizationIn(tx, input.organizationId);
          const found = await tx.firmInvitation.findFirst({ where: { id: input.invitationId, organizationId: input.organizationId, status: 'PENDING' } });
          if (!organization || !found) return { kind: 'not_found' as const };
          const team = teamRefusal(organization);
          if (team) return team;
          const seat = seatRefusal(found.role, await staffSeatsIn(tx, input.organizationId, input.at, found.id), input.maxStaff);
          if (seat) return seat;
          const invitation = toFirmInvitation(await tx.firmInvitation.update({ where: { id: found.id }, data: { tokenDigest: input.tokenDigest, expiresAt: input.expiresAt } }));
          await writeAudit(tx, input.auditFor(invitation), input.at);
          return { kind: 'resent' as const, invitation };
        }),
      ),
    revoke: ({ organizationId, invitationId, at, auditFor }) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.firmInvitation.updateMany({ where: { id: invitationId, organizationId, status: 'PENDING' }, data: { status: 'REVOKED', decidedAt: at } });
        if (count === 0) return null;
        const invitation = toFirmInvitation(await tx.firmInvitation.findUniqueOrThrow({ where: { id: invitationId } }));
        await writeAudit(tx, auditFor(invitation), at);
        return invitation;
      }),
    listPending: async (organizationId) =>
      (await this.prisma.firmInvitation.findMany({ where: { organizationId, status: 'PENDING' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toFirmInvitation),
    listPendingForEmail: async (email, at) =>
      (await this.prisma.firmInvitation.findMany({ where: { email, status: 'PENDING', expiresAt: { gt: at } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toFirmInvitation),
    findById: async (id) => mapNullable(await this.prisma.firmInvitation.findUnique({ where: { id } }), toFirmInvitation),
    findByDigest: async (tokenDigest) => mapNullable(await this.prisma.firmInvitation.findUnique({ where: { tokenDigest } }), toFirmInvitation),
    decide: async ({ invitationId, userId, decision, at, auditFor }) => {
      const first = await this.prisma.firmInvitation.findUnique({ where: { id: invitationId }, select: { organizationId: true } });
      if (!first) return { kind: 'not_found' };
      return translate(() =>
        this.prisma.$transaction(async (tx): Promise<DecideFirmInvitationResult> => {
          await lockOrganization(tx, first.organizationId);
          const found = await tx.firmInvitation.findUnique({ where: { id: invitationId } });
          const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
          const organization = await teamOrganizationIn(tx, first.organizationId);
          if (!found || !person || !organization) return { kind: 'not_found' };
          if (person.email !== found.email) return { kind: 'email_mismatch' };
          const dead = invitationDeadState(found, at);
          if (dead) return { kind: 'unusable', state: dead };
          if (decision === 'decline') {
            const declined = toFirmInvitation(await tx.firmInvitation.update({ where: { id: found.id }, data: { status: 'DECLINED', decidedAt: at, decidedByUserId: userId } }));
            await writeAudit(tx, auditFor(declined), at);
            return { kind: 'declined', invitation: declined };
          }
          const team = teamRefusal(organization);
          if (team) return team;
          const key = { userId_organizationId: { userId, organizationId: found.organizationId } };
          await startAccess(tx, { organizationId: found.organizationId, userId, at });
          const membership = (await tx.membership.findUnique({ where: key })) ?? (await tx.membership.create({ data: { userId, organizationId: found.organizationId, role: found.role, createdAt: at } }));
          const accepted = toFirmInvitation(await tx.firmInvitation.update({ where: { id: found.id }, data: { status: 'ACCEPTED', decidedAt: at, decidedByUserId: userId } }));
          await writeAudit(tx, auditFor(accepted), at);
          return { kind: 'accepted', invitation: accepted, membership: toMembership(membership) };
        }),
      );
    },
    signup: async (input) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx) => {
            const found = await tx.firmInvitation.findUnique({ where: { tokenDigest: input.tokenDigest } });
            if (!found) return { kind: 'unusable' as const };
            // Serialised with self-service signup and the accountant invite for the same address (MUT-366 D12).
            await lockSignupAddress(tx, found.email);
            if (invitationDeadState(found, input.at)) return { kind: 'unusable' as const };
            if (await tx.user.findUnique({ where: { email: found.email }, select: { id: true } })) return { kind: 'account_exists' as const };
            const { user, personalOrganization } = await insertPerson(tx, {
              email: found.email,
              displayName: input.displayName,
              passwordHash: input.passwordHash,
              ...(input.passwordChosen === undefined ? {} : { passwordChosen: input.passwordChosen }),
              locale: found.locale as UserLocale,
              personal: input.personal,
              at: input.at,
              status: 'ACTIVE',
              emailVerifiedAt: input.at,
              // The firm is the payer: the invitee's own personal profile starts with no trial, like the accountant invite.
              trialStartedAt: null,
            });
            await insertTermsAcceptance(tx, user.id, input.terms, input.at);
            await connectNewPersonTx(tx, input.identityLink, user.id, personalOrganization.id, input.at, null);
            const invitation = toFirmInvitation(found);
            await writeAudit(tx, input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id, invitation }), input.at);
            return { kind: 'created' as const, user, personalOrganization, invitation };
          }),
        );
      } catch (err) {
        // The operator or a signup created this address's account between our check and our insert.
        if (err instanceof UniqueViolation && err.constraint.includes('email')) return { kind: 'account_exists' };
        throw err;
      }
    },
  };

  /** MUT-559 (ADR-245). The two partial unique indexes (migration) back the checks below against a race. */
  readonly accountantGrants: AccountantGrantRepository = {
    invite: async (input) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx): Promise<InviteAccountantResult> => {
            // The profile's row lock queues two invites, so the cap below can't be raced past.
            await lockOrganization(tx, input.organizationId);
            const live = await tx.accountantGrant.findMany({
              where: { organizationId: input.organizationId, OR: [{ status: 'ACTIVE' }, { status: 'PENDING', inviteExpiresAt: { gt: input.at } }], NOT: { status: 'PENDING', inviteEmail: input.inviteEmail, teamInviteId: { not: null } } },
              select: { inviteEmail: true },
            });
            if (live.some((g) => g.inviteEmail === input.inviteEmail)) return { kind: 'already_invited' };
            if (live.length >= input.max) return { kind: 'limit', count: live.length };
            // MUT-2892: one opened from a Team invitation gives way to the owner's own, which has a mailed link. Only once that one is made.
            await tx.accountantGrant.updateMany({
              where: { organizationId: input.organizationId, inviteEmail: input.inviteEmail, status: 'PENDING', OR: [{ inviteExpiresAt: { lte: input.at } }, { teamInviteId: { not: null } }] },
              data: { status: 'REVOKED', revokedAt: input.at, tokenDigest: null },
            });
            const row = await tx.accountantGrant.create({
              data: {
                organizationId: input.organizationId,
                inviteEmail: input.inviteEmail,
                locale: input.locale,
                invitedByUserId: input.invitedByUserId,
                status: 'PENDING',
                tokenDigest: input.tokenDigest,
                inviteExpiresAt: input.expiresAt,
                canWrite: input.canWrite ?? true,
                createdAt: input.at,
              },
            });
            const grant = toAccountantGrant(row);
            const audit = input.auditFor(grant);
            if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
            return { kind: 'created', grant };
          }),
        );
      } catch (err) {
        // A racing invite to the same address won (the lower(inviteEmail) index, whose name Postgres may not report as
        // columns): ask the table rather than the constraint name. Anything else is rethrown.
        if (err instanceof UniqueViolation) {
          const live = await this.prisma.accountantGrant.findFirst({
            where: { organizationId: input.organizationId, inviteEmail: { equals: input.inviteEmail, mode: 'insensitive' }, OR: [{ status: 'ACTIVE' }, { status: 'PENDING', inviteExpiresAt: { gt: input.at } }] },
            select: { id: true },
          });
          if (live) return { kind: 'already_invited' };
        }
        throw err;
      }
    },
    openTeamInvite: async (input) => {
      const { organizationId, inviteEmail, accountantUserId, invite, at } = input;
      const opened = { tokenDigest: input.tokenDigest, inviteExpiresAt: input.expiresAt, canWrite: input.canWrite, teamInviteId: invite.id, teamInviteExpiresAt: invite.expiresAt, teamInviteUid: invite.uid };
      return translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, organizationId);
          const grants = await tx.accountantGrant.findMany({ where: { organizationId, OR: [{ inviteEmail: { equals: inviteEmail, mode: 'insensitive' } }, ...(accountantUserId ? [{ accountantUserId }] : [])] } });
          const live = await tx.accountantGrant.count({ where: { organizationId, OR: [{ status: 'ACTIVE' }, { status: 'PENDING', inviteExpiresAt: { gt: at } }] } });
          const decision = decideTeamOffer(grants.map(toAccountantGrant), live, input);
          if (decision.kind === 'refuse') return null;
          if (decision.kind === 'renew') {
            // An accept or a decline doesn't queue on the profile's lock: one answered meanwhile is left as it is.
            const { count } = await tx.accountantGrant.updateMany({ where: { id: decision.grantId, status: 'PENDING' }, data: opened });
            return count === 0 ? null : toAccountantGrant(await tx.accountantGrant.findUniqueOrThrow({ where: { id: decision.grantId } }));
          }
          await tx.accountantGrant.updateMany({ where: { id: { in: decision.expired }, status: 'PENDING' }, data: { status: 'REVOKED', revokedAt: at, tokenDigest: null } });
          const grant = toAccountantGrant(await tx.accountantGrant.create({ data: { organizationId, inviteEmail, locale: input.locale, invitedByUserId: input.invitedByUserId, status: 'PENDING', createdAt: at, ...opened } }));
          const audit = input.auditFor(grant);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return grant;
        }),
      );
    },
    // MUT-2892: one opened from a Team invitation is managed where it was sent until it is accepted.
    listByOrganization: async (organizationId) =>
      (await this.prisma.accountantGrant.findMany({ where: { organizationId, OR: [{ status: 'ACTIVE' }, { status: 'PENDING', teamInviteId: null }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toAccountantGrant),
    lastEnded: async (organizationId, inviteEmail, accountantUserId) =>
      mapNullable(
        await this.prisma.accountantGrant.findFirst({ where: { organizationId, OR: [{ inviteEmail }, ...(accountantUserId ? [{ accountantUserId }] : [])], acceptedAt: { not: null }, status: { in: ['REVOKED', 'LEFT'] } }, orderBy: [{ revokedAt: 'desc' }] }),
        toAccountantGrant,
      ),
    listLeft: async (organizationId, since) =>
      (await this.prisma.accountantGrant.findMany({ where: { organizationId, status: { in: ['LEFT', 'DECLINED'] }, revokedAt: { gte: since } }, orderBy: [{ revokedAt: 'desc' }, { id: 'asc' }] })).map(toAccountantGrant),
    findByDigest: async (tokenDigest) => mapNullable(await this.prisma.accountantGrant.findUnique({ where: { tokenDigest } }), toAccountantGrant),
    findActive: async (accountantUserId, organizationId) =>
      mapNullable(await this.prisma.accountantGrant.findFirst({ where: { accountantUserId, organizationId, status: 'ACTIVE' } }), toAccountantGrant),
    listActiveByAccountant: async (accountantUserId) =>
      (await this.prisma.accountantGrant.findMany({ where: { accountantUserId, status: 'ACTIVE' }, orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }] })).map(toAccountantGrant),
    // MUT-575: on the (accountantUserId, status) index; dismissal is a filter on the few rows it finds.
    listForAccountant: async (accountantUserId) =>
      (
        await this.prisma.accountantGrant.findMany({
          where: { accountantUserId, OR: [{ status: 'ACTIVE' }, { status: 'REVOKED', dismissedAt: null }] },
          orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
        })
      ).map(toAccountantGrant),
    // MUT-565: the grant's rank among the accountant's client books, on the (accountantUserId, status) index.
    countActiveBefore: async (accountantUserId, { id, acceptedAt }) =>
      this.prisma.accountantGrant.count({
        where: { AND: [liveClientGrantWhere(accountantUserId), { OR: [{ acceptedAt: { lt: acceptedAt ?? new Date(0) } }, { acceptedAt: acceptedAt ?? new Date(0), id: { lt: id } }] }] },
      }),
    setCanWrite: async ({ organizationId, grantId, canWrite, at, auditFor }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const before = await tx.accountantGrant.findFirst({ where: { id: grantId, organizationId, status: { in: ['PENDING', 'ACTIVE'] } } });
          if (!before) return null;
          if (before.canWrite === canWrite) return toAccountantGrant(before);
          const grant = toAccountantGrant(await tx.accountantGrant.update({ where: { id: grantId }, data: { canWrite } }));
          const audit = auditFor(grant);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return grant;
        }),
      ),
    setContactPhone: async (accountantUserId, organizationId, phone) =>
      (await this.prisma.accountantGrant.updateMany({ where: { organizationId, accountantUserId, status: 'ACTIVE' }, data: { contactPhone: phone } })).count > 0,
    dismiss: async ({ organizationId, accountantUserId, at }) =>
      (await this.prisma.accountantGrant.updateMany({ where: { organizationId, accountantUserId, status: 'REVOKED', dismissedAt: null }, data: { dismissedAt: at } })).count,
    // MUT-2001: owners' invites addressed to the accountant, for the desk's Invites list (live PENDING, recent DECLINED).
    listInvitesToEmail: async ({ inviteEmail, at, since, cursor, limit }) =>
      (
        await this.prisma.accountantGrant.findMany({
          where: {
            inviteEmail,
            AND: [
              { OR: [{ status: 'PENDING', inviteExpiresAt: { gt: at } }, { status: 'DECLINED', revokedAt: { gte: since } }] },
              ...(cursor ? [{ OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }] : []),
            ],
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit,
        })
      ).map(toAccountantGrant),
    findInviteTo: async ({ grantId, inviteEmail, at }) =>
      mapNullable(await this.prisma.accountantGrant.findFirst({ where: { id: grantId, inviteEmail, status: 'PENDING', inviteExpiresAt: { gt: at } } }), toAccountantGrant),
    declineInvite: async ({ grantId, inviteEmail, at, auditFor }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { count } = await tx.accountantGrant.updateMany({
            where: { id: grantId, inviteEmail, status: 'PENDING', inviteExpiresAt: { gt: at } },
            data: { status: 'DECLINED', revokedAt: at, tokenDigest: null },
          });
          if (count === 0) return null;
          const grant = toAccountantGrant(await tx.accountantGrant.findUniqueOrThrow({ where: { id: grantId } }));
          const audit = auditFor(grant);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return grant;
        }),
      ),
    accept: async ({ tokenDigest, accountantUserId, at, maxActive, auditFor }) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx): Promise<AcceptAccountantResult | null> => {
            if (maxActive !== undefined && maxActive !== null) {
              // MUT-565 (ADR-251): one accountant's accepts run one at a time (the lockOrganization pattern, on the
              // person), so two parallel accepts at 2 of 3 can't both pass the count. A refusal writes nothing.
              await tx.$queryRaw`SELECT id FROM users WHERE id = ${accountantUserId}::uuid FOR NO KEY UPDATE`;
              const claimable = await tx.accountantGrant.findFirst({ where: { tokenDigest, status: 'PENDING', inviteExpiresAt: { gt: at } }, select: { id: true } });
              if (!claimable) return null;
              const active = await tx.accountantGrant.count({ where: liveClientGrantWhere(accountantUserId) });
              if (active >= maxActive) return { kind: 'cap_reached', active };
            }
            const grant = await claimAccountantGrant(tx, tokenDigest, accountantUserId, at);
            if (!grant) return null;
            const audit = auditFor(grant);
            if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
            return { kind: 'accepted', grant };
          }),
        );
      } catch (err) {
        // The person already reads this profile through another of its invites (the one-ACTIVE index): this one lost.
        if (err instanceof UniqueViolation) return null;
        throw err;
      }
    },
    signupAndAccept: async (input) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx): Promise<SignupAccountantResult> => {
            const found = await tx.accountantGrant.findUnique({ where: { tokenDigest: input.tokenDigest } });
            if (!found) return { kind: 'unusable' };
            // Serialised with self-service signup for the same address (MUT-366 D12).
            await lockSignupAddress(tx, found.inviteEmail);
            if (await tx.user.findUnique({ where: { email: found.inviteEmail }, select: { id: true } })) return { kind: 'account_exists' };
            const { count } = await tx.accountantGrant.updateMany({
              where: { id: found.id, status: 'PENDING', tokenDigest: input.tokenDigest, inviteExpiresAt: { gt: input.at } },
              data: { status: 'ACTIVE', acceptedAt: input.at, tokenDigest: null },
            });
            if (count === 0) return { kind: 'unusable' };
            const { user, personalOrganization } = await insertPerson(tx, {
              email: found.inviteEmail,
              displayName: input.displayName,
              passwordHash: input.passwordHash,
              ...(input.passwordChosen === undefined ? {} : { passwordChosen: input.passwordChosen }),
              locale: found.locale as UserLocale,
              personal: input.personal,
              at: input.at,
              status: 'ACTIVE',
              emailVerifiedAt: input.at,
              // Decision A: no trial; READ_ONLY (source NONE) until they subscribe or the operator grants it.
              trialStartedAt: null,
            });
            await insertTermsAcceptance(tx, user.id, input.terms, input.at);
            await connectNewPersonTx(tx, input.identityLink, user.id, personalOrganization.id, input.at, null);
            const grant = toAccountantGrant(await tx.accountantGrant.update({ where: { id: found.id }, data: { accountantUserId: user.id } }));
            const audit = input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id, grant });
            if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
            return { kind: 'created', user, personalOrganization, grant };
          }),
        );
      } catch (err) {
        // The operator or a signup created this address's account between our check and our insert.
        if (err instanceof UniqueViolation && err.constraint.includes('email')) return { kind: 'account_exists' };
        throw err;
      }
    },
    revoke: ({ organizationId, grantId, at, auditFor }) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-2781: queues with the accepts, so an invitation ended below can't be taken up in between.
        await lockOrganization(tx, organizationId);
        const { count } = await tx.accountantGrant.updateMany({ where: { id: grantId, organizationId, status: { in: ['PENDING', 'ACTIVE'] } }, data: { status: 'REVOKED', revokedAt: at, tokenDigest: null } });
        if (count === 0) return null;
        const grant = toAccountantGrant(await tx.accountantGrant.findUniqueOrThrow({ where: { id: grantId } }));
        // MUT-2781: an accountant removed keeps no other way in; a cancelled invite (never accepted) ends only itself.
        if (grant.accountantUserId) await endOpenInvites(tx, organizationId, grant.accountantUserId, at);
        const audit = auditFor(grant);
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return grant;
      }),
    leave: ({ organizationId, accountantUserId, at, auditFor }) =>
      this.prisma.$transaction(async (tx) => {
        const active = await tx.accountantGrant.findFirst({ where: { organizationId, accountantUserId, status: 'ACTIVE' }, select: { id: true } });
        if (!active) return null;
        const { count } = await tx.accountantGrant.updateMany({ where: { id: active.id, status: 'ACTIVE' }, data: { status: 'LEFT', revokedAt: at } });
        if (count === 0) return null;
        const grant = toAccountantGrant(await tx.accountantGrant.findUniqueOrThrow({ where: { id: active.id } }));
        const audit = auditFor(grant);
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return grant;
      }),
    touchViewed: async ({ grantId, at, audit }) => {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.accountantGrant.updateMany({ where: { id: grantId, status: 'ACTIVE' }, data: { lastViewedAt: at } });
        if (count > 0 && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
      });
    },
    officeOf: (accountantUserId) => accountantOfficeIdOf(this.prisma, accountantUserId),
    adoptOffice: ({ accountantUserId, organizationId, at }) =>
      this.prisma.$transaction(async (tx) => {
        const target = await tx.organization.findFirst({ where: { id: organizationId, ownerUserId: accountantUserId, personalOwnerUserId: null, profileType: 'BUSINESS' }, select: { id: true, accountantOfficeAt: true } });
        if (!target) return false;
        const current = await accountantOfficeIdOf(tx, accountantUserId);
        if (current !== null && current !== organizationId) return false;
        if (target.accountantOfficeAt === null) await tx.organization.update({ where: { id: organizationId }, data: { accountantOfficeAt: at } });
        const office = { officeOrganizationId: organizationId };
        await tx.accountantGrant.updateMany({ where: { accountantUserId, officeOrganizationId: null }, data: office });
        await tx.accountantClientRecord.updateMany({ where: { accountantUserId, officeOrganizationId: null }, data: office });
        await tx.accountantNumberingRange.updateMany({ where: { accountantUserId, officeOrganizationId: null }, data: office });
        return true;
      }),
    findActiveViaOffice: async (userId, organizationId) => {
      const grant = await this.prisma.accountantGrant.findFirst({
        where: { organizationId, status: 'ACTIVE', office: { memberships: { some: { userId } } } },
        orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
      });
      if (!grant?.officeOrganizationId) return null;
      const membership = await this.prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId: grant.officeOrganizationId } }, select: { role: true } });
      return membership ? { grant: toAccountantGrant(grant), role: membership.role } : null;
    },
    listForOffice: async (officeOrganizationId) =>
      (
        await this.prisma.accountantGrant.findMany({
          where: { officeOrganizationId, OR: [{ status: 'ACTIVE' }, { status: 'REVOKED', dismissedAt: null }] },
          orderBy: [{ acceptedAt: 'asc' }, { id: 'asc' }],
        })
      ).map(toAccountantGrant),
    officeMembershipOf: async (userId) => {
      const rows = await this.prisma.membership.findMany({
        where: { userId, organization: { accountantOfficeAt: { not: null } } },
        select: { organizationId: true, role: true, organization: { select: { accountantOfficeAt: true } } },
      });
      return pickOffice(rows.map((r) => ({ officeId: r.organizationId, role: r.role, at: r.organization.accountantOfficeAt! })));
    },
  };

  /**
   * MUT-1098 (ADR-387): owner invites. Every seat change runs under the organization's row lock (`lockOrganization`,
   * the grantOwner lock), so invites, accepts and operator grants queue on one row and owners + held seats can't be
   * raced past the cap. The partial unique index backs `already_invited`.
   */
  readonly ownerInvites: OwnerInviteRepository = {
    invite: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<CreateOwnerInviteResult> => {
          await lockOrganization(tx, input.organizationId);
          const organization = await tx.organization.findUnique({ where: { id: input.organizationId } });
          if (!organization) return { kind: 'not_found' };
          const members = await tx.membership.findMany({ where: { organizationId: input.organizationId }, select: { userId: true, role: true } });
          const person = await tx.user.findUnique({ where: { email: input.inviteEmail }, select: { id: true, status: true } });
          const invites = (await tx.ownerInvite.findMany({ where: { organizationId: input.organizationId, status: 'PENDING' } })).map(toOwnerInvite);
          const refusal = ownerInviteRefusal({
            organization,
            actorId: input.actorId,
            actorEmail: input.actorEmail,
            inviteEmail: input.inviteEmail,
            invitee: person ? { id: person.id, status: person.status, role: members.find((m) => m.userId === person.id)?.role ?? null } : null,
            ownerCount: ownerIdsOf(organization, members).length,
            invites,
            at: input.at,
            planCap: input.planCap ?? null,
          });
          if (refusal) return refusal;
          // An expired invite to the same address is closed and dismissed: the new one replaces it in the list.
          await tx.ownerInvite.updateMany({
            where: { organizationId: input.organizationId, kind: 'CO_OWNER', status: 'PENDING', inviteEmail: input.inviteEmail },
            data: { status: 'CANCELLED', endedAt: input.at, dismissedAt: input.at },
          });
          const invite = toOwnerInvite(
            await tx.ownerInvite.create({
              data: {
                organizationId: input.organizationId,
                kind: 'CO_OWNER',
                inviteEmail: input.inviteEmail,
                locale: input.locale,
                invitedByUserId: input.actorId,
                status: 'PENDING',
                tokenDigest: input.tokenDigest,
                expiresAt: input.expiresAt,
                createdAt: input.at,
              },
            }),
          );
          const audit = input.auditFor(invite);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
          return { kind: 'created', invite };
        }),
      ),
    findByDigest: async (tokenDigest) => mapNullable(await this.prisma.ownerInvite.findUnique({ where: { tokenDigest } }), toOwnerInvite),
    listFor: async (organizationIds) => {
      if (organizationIds.length === 0) return [];
      // On the (organizationId, status) index; dismissal is a filter on the few rows it finds.
      const rows = await this.prisma.ownerInvite.findMany({
        where: { organizationId: { in: [...organizationIds] }, status: { in: ['PENDING', 'DECLINED'] }, dismissedAt: null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(toOwnerInvite);
    },
    accept: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<AcceptOwnerInviteResult> => {
          const found = await tx.ownerInvite.findUnique({ where: { tokenDigest: input.tokenDigest }, select: { id: true, organizationId: true, kind: true } });
          if (!found || found.kind !== 'CO_OWNER') return { kind: 'unusable', reason: 'not_found' };
          await lockOrganization(tx, found.organizationId);
          // Re-read under the lock: a concurrent accept, decline or cancel committed before it is seen here.
          const invite = toOwnerInvite(await tx.ownerInvite.findUniqueOrThrow({ where: { id: found.id } }));
          if (invite.status === 'ACCEPTED' && invite.acceptedUserId === input.userId) return { kind: 'already_accepted', invite };
          const reason = unusableReasonOf(invite, input.at);
          if (reason) return { kind: 'unusable', reason };
          if (!isInvitedAddress(input.userEmail, invite.inviteEmail)) return { kind: 'email_mismatch', inviteEmail: invite.inviteEmail };
          const refusal = await ownerSeatRefusalTx(tx, invite, input.userId);
          if (refusal) return refusal;
          return { kind: 'accepted', ...(await acceptOwnerInviteTx(tx, invite, input.userId, input.at, input.requestId)) };
        }),
      ),
    signupAndAccept: async (input) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx): Promise<SignupOwnerInviteResult> => {
            const found = await tx.ownerInvite.findUnique({ where: { tokenDigest: input.tokenDigest }, select: { id: true, organizationId: true, kind: true, inviteEmail: true } });
            if (!found || found.kind !== 'CO_OWNER') return { kind: 'unusable', reason: 'not_found' };
            // Serialised with self-service signup for the same address (MUT-366 D12), then the profile's seats.
            await lockSignupAddress(tx, found.inviteEmail);
            if (await tx.user.findUnique({ where: { email: found.inviteEmail }, select: { id: true } })) return { kind: 'account_exists' };
            await lockOrganization(tx, found.organizationId);
            const invite = toOwnerInvite(await tx.ownerInvite.findUniqueOrThrow({ where: { id: found.id } }));
            const reason = unusableReasonOf(invite, input.at);
            if (reason) return { kind: 'unusable', reason };
            const refusal = await ownerSeatRefusalTx(tx, invite, null);
            if (refusal) return refusal.kind === 'role_conflict' || refusal.kind === 'already_owner' ? { kind: 'unusable', reason: 'not_found' } : refusal;
            const { user, personalOrganization } = await insertPerson(tx, {
              email: invite.inviteEmail,
              displayName: input.displayName,
              passwordHash: input.passwordHash,
              ...(input.passwordChosen === undefined ? {} : { passwordChosen: input.passwordChosen }),
              locale: invite.locale,
              personal: input.personal,
              at: input.at,
              status: 'ACTIVE',
              emailVerifiedAt: input.at,
              // MUT-1097 Q3: the trial the route decided (OWNER_INVITE_SIGNUP_TRIAL); the shared profile needs no plan of theirs.
              trialStartedAt: input.trialStartsAt,
            });
            await insertTermsAcceptance(tx, user.id, input.terms, input.at);
            await connectNewPersonTx(tx, input.identityLink, user.id, personalOrganization.id, input.at, input.requestId);
            await tx.auditEvent.createMany({
              data: auditRows(
                [
                  { organizationId: personalOrganization.id, actorType: 'USER', actorId: user.id, action: 'organization.created', entityType: 'organization', entityId: personalOrganization.id, metadata: { personal: true, ownerUserId: user.id }, requestId: input.requestId },
                  { organizationId: personalOrganization.id, actorType: 'USER', actorId: user.id, action: 'user.signed_up', entityType: 'user', entityId: user.id, metadata: { via: 'owner-invite', locale: invite.locale, status: 'ACTIVE' }, requestId: input.requestId },
                ],
                input.at,
              ),
            });
            const accepted = await acceptOwnerInviteTx(tx, invite, user.id, input.at, input.requestId);
            return { kind: 'created', user, personalOrganization, invite: accepted.invite };
          }),
        );
      } catch (err) {
        // The operator or a signup created this address's account between our check and our insert.
        if (err instanceof UniqueViolation && err.constraint.includes('email')) return { kind: 'account_exists' };
        throw err;
      }
    },
    decline: ({ tokenDigest, at, requestId }) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<DeclineOwnerInviteResult> => {
          const found = await tx.ownerInvite.findUnique({ where: { tokenDigest } });
          const reason = unusableReasonOf(found ? toOwnerInvite(found) : null, at);
          if (reason || !found) return { kind: 'unusable', reason: reason ?? 'not_found' };
          // Conditional, so a decline racing an accept or a cancel can't overwrite it.
          const { count } = await tx.ownerInvite.updateMany({ where: { id: found.id, status: 'PENDING', expiresAt: { gt: at } }, data: { status: 'DECLINED', endedAt: at } });
          const invite = toOwnerInvite(await tx.ownerInvite.findUniqueOrThrow({ where: { id: found.id } }));
          if (count === 0) return { kind: 'unusable', reason: unusableReasonOf(invite, at) ?? 'not_found' };
          await tx.auditEvent.createMany({ data: auditRows([ownerInviteAudit(invite, 'owner_invite.declined', null, requestId)], at) });
          return { kind: 'declined', invite };
        }),
      ),
    end: ({ organizationId, inviteId, actorId, at, requestId }) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<EndOwnerInviteResult> => {
          // The row lock: a cancel frees a seat, so it queues with invites and accepts like every seat change.
          await lockOrganization(tx, organizationId);
          const row = await tx.ownerInvite.findFirst({ where: { id: inviteId, organizationId } });
          if (!row) return { kind: 'not_found' };
          const state = ownerInviteStateOf(toOwnerInvite(row), at);
          if (state === 'pending') {
            const invite = toOwnerInvite(await tx.ownerInvite.update({ where: { id: inviteId }, data: { status: 'CANCELLED', endedAt: at } }));
            await tx.auditEvent.createMany({ data: auditRows([ownerInviteAudit(invite, 'owner_invite.cancelled', actorId, requestId)], at) });
            return { kind: 'cancelled', invite };
          }
          if (state === 'declined' || state === 'ended') {
            // An ended (expired) PENDING row is closed too, so it never blocks a later invite to the address.
            const invite = toOwnerInvite(await tx.ownerInvite.update({ where: { id: inviteId }, data: { dismissedAt: at, ...(state === 'ended' ? { status: 'CANCELLED' as const, endedAt: at } : {}) } }));
            return { kind: 'dismissed', invite };
          }
          return { kind: 'not_found' };
        }),
      ),
    requestHandover: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<RequestHandoverResult> => {
          await lockOrganization(tx, input.organizationId);
          const organization = await tx.organization.findUnique({ where: { id: input.organizationId } });
          if (!organization) return { kind: 'not_found' };
          const toRole = (await tx.membership.findUnique({ where: { userId_organizationId: { userId: input.toUserId, organizationId: input.organizationId } }, select: { role: true } }))?.role ?? null;
          // An expired request is closed (and leaves the list): the partial unique index allows one PENDING per profile.
          await tx.ownerInvite.updateMany({ where: { organizationId: input.organizationId, kind: 'HANDOVER', status: 'PENDING', expiresAt: { lte: input.at } }, data: { status: 'CANCELLED', endedAt: input.at, dismissedAt: input.at } });
          const pending = (await tx.ownerInvite.count({ where: { organizationId: input.organizationId, kind: 'HANDOVER', status: 'PENDING' } })) > 0;
          const refusal = handoverRequestRefusal({ organization, actorId: input.actorId, toUserId: input.toUserId, toRole, pending });
          if (refusal) return refusal;
          const receiver = await tx.user.findUnique({ where: { id: input.toUserId }, select: { email: true } });
          if (!receiver) return { kind: 'not_co_owner' };
          // A declined request leaves the list once a new one is made (ux F-5: Hand over is available again).
          await tx.ownerInvite.updateMany({ where: { organizationId: input.organizationId, kind: 'HANDOVER', status: 'DECLINED', dismissedAt: null }, data: { dismissedAt: input.at } });
          const invite = toOwnerInvite(
            await tx.ownerInvite.create({
              data: {
                organizationId: input.organizationId,
                kind: 'HANDOVER',
                inviteEmail: receiver.email,
                locale: input.locale,
                invitedByUserId: input.actorId,
                targetUserId: input.toUserId,
                status: 'PENDING',
                tokenDigest: input.tokenDigest,
                expiresAt: input.expiresAt,
                createdAt: input.at,
              },
            }),
          );
          await tx.auditEvent.createMany({ data: auditRows([ownerInviteAudit(invite, 'owner_invite.invited', input.actorId, input.requestId)], input.at) });
          return { kind: 'created', invite };
        }),
      ),
    answerHandover: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<AnswerHandoverResult> => {
          const found = await tx.ownerInvite.findFirst({ where: 'inviteId' in input.by ? { id: input.by.inviteId } : { tokenDigest: input.by.tokenDigest }, select: { id: true, organizationId: true, kind: true } });
          if (!found || found.kind !== 'HANDOVER') return { kind: 'unusable', reason: 'not_found' };
          await lockOrganization(tx, found.organizationId);
          // Re-read under the lock: a cancel, a removal or another answer committed before it is seen here.
          const invite = toOwnerInvite(await tx.ownerInvite.findUniqueOrThrow({ where: { id: found.id } }));
          if (input.answer === 'accept' && invite.status === 'ACCEPTED' && invite.acceptedUserId === input.userId) return { kind: 'already_accepted', invite };
          const reason = unusableReasonOf(invite, input.at);
          if (reason) return { kind: 'unusable', reason };
          if (invite.targetUserId !== input.userId) return { kind: 'not_target', inviteEmail: invite.inviteEmail };
          const organization = await tx.organization.findUnique({ where: { id: invite.organizationId } });
          // The sender must still be the main owner (a handover elsewhere cancels the request; this is the backstop).
          if (!organization || !invite.invitedByUserId || profileOwnerOf(organization) !== invite.invitedByUserId) return { kind: 'unusable', reason: 'cancelled' };
          if (input.answer === 'decline') {
            const declined = toOwnerInvite(await tx.ownerInvite.update({ where: { id: invite.id }, data: { status: 'DECLINED', endedAt: input.at } }));
            await tx.auditEvent.createMany({ data: auditRows([ownerInviteAudit(declined, 'owner_invite.declined', input.userId, input.requestId)], input.at) });
            return { kind: 'declined', invite: declined };
          }
          const refusal = await handoverRefusalTx(tx, organization, invite.invitedByUserId, input.userId, input.maxOwnedProfiles, input.businessCap);
          if (refusal) return refusal;
          const handedOver = await handOverTx(tx, { organizationId: invite.organizationId, fromUserId: invite.invitedByUserId, toUserId: input.userId, at: input.at, keepFrom: true, keepInviteId: invite.id });
          const accepted = toOwnerInvite(await tx.ownerInvite.update({ where: { id: invite.id }, data: { status: 'ACCEPTED', acceptedUserId: input.userId, endedAt: input.at } }));
          await tx.auditEvent.createMany({
            data: auditRows(
              [
                ownerInviteAudit(accepted, 'owner_invite.accepted', input.userId, input.requestId),
                ownerTransferredAudit(invite.organizationId, invite.invitedByUserId, input.userId, 'handover', { actorType: 'USER', actorId: input.userId, requestId: input.requestId }),
              ],
              input.at,
            ),
          });
          return { kind: 'accepted', invite: accepted, organization: handedOver, fromUserId: invite.invitedByUserId };
        }),
      ),
  };

  /**
   * MUT-763 (accountant channel): an approved accountant creates a customer's account in ONE transaction. Order: the
   * accountant's row is read FOR SHARE (a withdrawal of the approval queues behind it, and a create that starts after a
   * withdrawal sees it), the address lock the signup uses (MUT-366 D12), the address check, then the user, the personal
   * profile, the provisioning stamp, the setup link with the claim code's digest, the owned BUSINESS profile and its
   * membership, the ACTIVE read grant and the audit rows. Any failure rolls everything back.
   */
  /** MUT-950 (AC7): the rows, read at most once a minute; this process's own change drops the cache at once. */
  private readonly planLimitRows: CachedRows;

  /** MUT-1060 (ADR-432): books-check runs, findings and dismissals. */
  readonly booksCheck = prismaBooksCheck(() => this.prisma, { lockOpenPeriod, createExpense: (tx, input, at) => createExpenseRow(tx, input, at), asLockConflict });

  /** MUT-1093: past ECB rates; `rate` leaves as the canonical 8-decimal string, never a float. */
  readonly fxDaily: FxDailyRateRepository = {
    get: async (date, base, quote) => {
      const row = await this.prisma.fxDailyRate.findUnique({ where: { date_base_quote: { date, base, quote } } });
      return row ? { date: row.date, base: row.base, quote: row.quote, rate: row.rate.toFixed(8), publishedOn: row.publishedOn, source: row.source === 'BLEND' ? 'BLEND' : 'ECB', fetchedAt: row.fetchedAt } : null;
    },
    put: async (record) => {
      const data = { rate: record.rate, publishedOn: record.publishedOn, source: record.source, fetchedAt: record.fetchedAt };
      await this.prisma.fxDailyRate.upsert({ where: { date_base_quote: { date: record.date, base: record.base, quote: record.quote } }, create: { date: record.date, base: record.base, quote: record.quote, ...data }, update: data });
    },
  };

  /** MUT-667 (ADR-544): the Bank of Israel representative rates; `rate` leaves as the canonical 8-decimal string. */
  readonly representativeRates: RepresentativeRateRepository = {
    latestOnOrBefore: async (currency, date) => {
      const row = await this.prisma.representativeRate.findFirst({ where: { currency, publishedOn: { lte: date } }, orderBy: { publishedOn: 'desc' } });
      return row ? { currency: row.currency, publishedOn: row.publishedOn, rate: row.rate.toFixed(8), source: 'BOI', fetchedAt: row.fetchedAt } : null;
    },
    putMany: async (records) => {
      if (records.length === 0) return;
      await this.prisma.representativeRate.createMany({ data: records.map((r) => ({ currency: r.currency, publishedOn: r.publishedOn, rate: r.rate, source: r.source, fetchedAt: r.fetchedAt })), skipDuplicates: true });
    },
  };

  /** MUT-950: plan-limit changes. The appended rows and the cancellations go in one transaction. */
  readonly planLimits: PlanLimitsRepository = {
    rows: (options) => this.planLimitRows(options),
    apply: ({ changes, cancel, createdBy, batchId, at }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          for (const c of cancel) {
            await tx.planLimitChange.updateMany({ where: { plan: c.plan, field: c.field, cancelledAt: null, effectiveFrom: { gt: at } }, data: { cancelledAt: at } });
          }
          const appended: PlanLimitRow[] = [];
          for (const c of changes) appended.push(toPlanLimitRow(await tx.planLimitChange.create({ data: { ...c, createdAt: at, createdBy, batchId } })));
          return appended;
        }).finally(() => this.planLimitRows.invalidate()),
      ),
    seenAtOf: async (userId) => (await this.prisma.user.findUnique({ where: { id: userId }, select: { planLimitsSeenAt: true } }))?.planLimitsSeenAt ?? null,
    markSeen: async (userId, at) => {
      // Only forward: a late request never moves the cursor back.
      await this.prisma.user.updateMany({ where: { id: userId, OR: [{ planLimitsSeenAt: null }, { planLimitsSeenAt: { lt: at } }] }, data: { planLimitsSeenAt: at } });
    },
  };

  /** MUT-782 (ADR-343): VAT periods. Transitions are guarded updates (`updateMany` on the allowed states), so a race can't skip one. */
  readonly vatPeriods: VatPeriodRepository = {
    settingOf: async (organizationId) => (await this.prisma.vatPeriodSetting.findUnique({ where: { organizationId }, select: { kind: true } }))?.kind ?? null,
    rhythmOf: async (organizationId) => {
      const row = await this.prisma.vatPeriodSetting.findUnique({ where: { organizationId }, select: { kind: true, setBy: true, recordsDueDay: true, updatedAt: true } });
      return row && { kind: row.kind as VatPeriodKind, setBy: row.setBy, recordsDueDay: row.recordsDueDay, updatedAt: row.updatedAt };
    },
    // MUT-603 (ADR-382): the owner's write never overwrites the accountant's row. The insert-or-guarded-update is one
    // statement (ON CONFLICT ... WHERE), so an accountant's choice landing at the same moment is never lost.
    setOwnerRhythm: ({ organizationId, kind, setBy, recordsDueDay, userId, at, audit }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const written = await tx.$executeRaw`
            INSERT INTO "vat_period_settings" ("organizationId", "kind", "setByUserId", "updatedAt", "setBy", "recordsDueDay")
            VALUES (${organizationId}::uuid, ${kind}::"VatPeriodKind", ${userId}::uuid, ${at}, ${setBy}::"VatPeriodSetBy", ${recordsDueDay})
            ON CONFLICT ("organizationId") DO UPDATE SET "kind" = EXCLUDED."kind", "setByUserId" = EXCLUDED."setByUserId", "updatedAt" = EXCLUDED."updatedAt", "setBy" = EXCLUDED."setBy", "recordsDueDay" = EXCLUDED."recordsDueDay"
            WHERE "vat_period_settings"."setBy" <> 'ACCOUNTANT'`;
          if (written === 0) return 'set_by_accountant' as const;
          if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return 'ok' as const;
        }),
      ),
    setKind: ({ organizationId, kind, userId, at, audit }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await tx.vatPeriodSetting.upsert({ where: { organizationId }, create: { organizationId, kind, setByUserId: userId, updatedAt: at, setBy: 'ACCOUNTANT' }, update: { kind, setByUserId: userId, updatedAt: at, setBy: 'ACCOUNTANT' } });
          if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        }),
      ),
    sweepTargets: async ({ limit, after }) => {
      const out: VatSweepTarget[] = [];
      const batch = Math.max(limit, 50);
      let cursor = after;
      const person = (u: { id: string; email: string; displayName: string; locale: string; mailPrefs: unknown }): VatSweepPerson => ({ userId: u.id, email: u.email, displayName: u.displayName, mailPrefs: mailPrefsOf(u.mailPrefs), locale: u.locale as UserLocale });
      const live = { status: 'ACTIVE', passwordHash: { not: null }, closeRequestedAt: null } as const;
      while (out.length < limit) {
        const orgs = await this.prisma.organization.findMany({
          // MUT-603 (ADR-382): an owner's own rhythm brings the profile in without an accountant.
          where: { OR: [{ accountantGrants: { some: { status: 'ACTIVE', accountantUserId: { not: null }, accountant: live } } }, { vatPeriodSetting: { setBy: 'OWNER' } }], ...(cursor ? { id: { gt: cursor } } : {}) },
          orderBy: { id: 'asc' },
          take: batch,
          select: {
            id: true,
            name: true,
            timezone: true,
            vatPeriodSetting: { select: { kind: true, setBy: true } },
            memberships: { where: { role: 'OWNER', user: live }, select: { user: { select: { id: true, email: true, displayName: true, locale: true, mailPrefs: true } } } },
            accountantGrants: { where: { status: 'ACTIVE', accountantUserId: { not: null }, accountant: live }, select: { accountant: { select: { id: true, email: true, displayName: true, locale: true, mailPrefs: true } } } },
          },
        });
        if (orgs.length === 0) break;
        const [issuers, identities] = await Promise.all([
          this.prisma.issuerDetails.findMany({ where: { organizationId: { in: orgs.map((o) => o.id) } }, select: { organizationId: true, dealerType: true, country: true } }),
          // MUT-1406 (ADR-474 d2): the tax identity's business type first, the issuer's dealer type after.
          this.prisma.profileTaxIdentity.findMany({ where: { organizationId: { in: orgs.map((o) => o.id) }, businessType: { not: null } }, select: { organizationId: true, businessType: true } }),
        ]);
        const issuerOf = new Map(issuers.map((i) => [i.organizationId, i]));
        const facts = await this.issuing.rulesFactsOf(orgs.map((o) => o.id));
        const typeOf = new Map(identities.map((t) => [t.organizationId, dealerTypeOf(t.businessType!)]));
        for (const o of orgs) {
          cursor = o.id;
          const accountants = o.accountantGrants.flatMap((g) => (g.accountant ? [person(g.accountant)] : []));
          if (o.memberships.length === 0 || (accountants.length === 0 && o.vatPeriodSetting?.setBy !== 'OWNER')) continue;
          const chosenKind = o.vatPeriodSetting && o.vatPeriodSetting.setBy !== 'OWNER_UNSURE' ? (o.vatPeriodSetting.kind as VatPeriodKind) : null;
          out.push({ organizationId: o.id, name: o.name, timezone: o.timezone, country: facts.get(o.id)?.country ?? null, dealerType: typeOf.get(o.id) ?? (issuerOf.get(o.id)?.dealerType as DealerType | undefined) ?? null, chosenKind, owners: o.memberships.map((m) => person(m.user)), accountants });
          if (out.length >= limit) break;
        }
        if (orgs.length < batch) break;
      }
      return out;
    },
    announce: ({ organizationId, periodKey, at, followUpDueAt, audit }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // ON CONFLICT DO NOTHING: of racing sweeps exactly one inserts, and only that one mails.
          const made = await tx.vatPeriodRecord.createMany({ data: [{ organizationId, periodKey, state: 'OPEN', announcedAt: at, followUpDueAt }], skipDuplicates: true });
          if (made.count === 0) return false;
          if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return true;
        }),
      ),
    recordOf: async (organizationId, periodKey) => mapNullable(await this.prisma.vatPeriodRecord.findUnique({ where: { organizationId_periodKey: { organizationId, periodKey } } }), toVatPeriodRecord),
    confirmedOf: (organizationIds) => this.vatRecordsIn(organizationIds, 'CONFIRMED'),
    handedOverOf: (organizationIds) => this.vatRecordsIn(organizationIds, 'CLIENT_DONE'),
    recordsOf: async (organizationId) => (await this.prisma.vatPeriodRecord.findMany({ where: { organizationId } })).map(toVatPeriodRecord),
    latestOf: async (organizationIds, options) => {
      const out = new Map<string, VatPeriodRecord>();
      if (organizationIds.length === 0) return out;
      const rows = await this.prisma.vatPeriodRecord.findMany({ where: { organizationId: { in: [...organizationIds] }, ...(options?.yearly ? { periodKey: { endsWith: YEARLY_KEY_END } } : {}) }, orderBy: [{ organizationId: 'asc' }, { announcedAt: 'desc' }], distinct: ['organizationId'] });
      for (const row of rows) out.set(row.organizationId, toVatPeriodRecord(row));
      return out;
    },
    viewsOf: async (organizationIds) => {
      const out = new Map<string, VatClientView>();
      if (organizationIds.length === 0) return out;
      const ids = [...organizationIds];
      const [settings, issuers, latest, yearly, identities, facts] = await Promise.all([
        this.prisma.vatPeriodSetting.findMany({ where: { organizationId: { in: ids } }, select: { organizationId: true, kind: true, setBy: true, recordsDueDay: true } }),
        this.prisma.issuerDetails.findMany({ where: { organizationId: { in: ids } }, select: { organizationId: true, dealerType: true, country: true } }),
        this.vatPeriods.latestOf(ids),
        this.vatPeriods.latestOf(ids, { yearly: true }),
        // MUT-1406 (ADR-474 d2): the tax identity's business type first, the issuer's dealer type after.
        this.prisma.profileTaxIdentity.findMany({ where: { organizationId: { in: ids }, businessType: { not: null } }, select: { organizationId: true, businessType: true } }),
        this.issuing.rulesFactsOf(ids),
      ]);
      const settingOf = new Map(settings.map((r) => [r.organizationId, r]));
      const issuerOf = new Map(issuers.map((r) => [r.organizationId, r]));
      const typeOf = new Map(identities.map((t) => [t.organizationId, dealerTypeOf(t.businessType!)]));
      for (const organizationId of ids) {
        const issuer = issuerOf.get(organizationId);
        const setting = settingOf.get(organizationId);
        out.set(organizationId, withYearlyLatest({ chosenKind: setting && setting.setBy !== 'OWNER_UNSURE' ? (setting.kind as VatPeriodKind) : null, setBy: setting?.setBy ?? null, recordsDueDay: setting?.recordsDueDay ?? null, dealerType: typeOf.get(organizationId) ?? (issuer?.dealerType as DealerType | undefined) ?? null, country: facts.get(organizationId)?.country ?? null, latest: latest.get(organizationId) ?? null }, yearly.get(organizationId)));
      }
      return out;
    },
    markDone: ({ organizationId, periodKey, userId, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const moved = await tx.vatPeriodRecord.updateMany({ where: { organizationId, periodKey, state: { in: ['OPEN', 'MORE_NEEDED'] } }, data: { state: 'CLIENT_DONE', doneAt: at, doneByUserId: userId } });
        if (moved.count === 1) {
          if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return 'done';
        }
        const row = await tx.vatPeriodRecord.findUnique({ where: { organizationId_periodKey: { organizationId, periodKey } }, select: { state: true } });
        if (!row) return 'not_found';
        return row.state === 'CLIENT_DONE' ? 'unchanged' : 'state';
      }),
    review: ({ organizationId, periodKey, userId, decision, note, missingCount, at, followUpDueAt, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const asking = decision === 'MORE_NEEDED';
        const moved = await tx.vatPeriodRecord.updateMany({
          // MUT-614: two asks at most per period, counted under the same write
          where: { organizationId, periodKey, state: { in: ['OPEN', 'CLIENT_DONE', 'MORE_NEEDED'] }, ...(asking ? { askedCount: { lt: VAT_ASKS_PER_PERIOD } } : {}) },
          data: { state: decision, reviewedAt: at, reviewedByUserId: userId, note: asking ? note : null, followUpDueAt: decision === 'CONFIRMED' ? null : followUpDueAt, followUpSentAt: null, ...(asking ? { askedCount: { increment: 1 }, missingCount: missingCount ?? null } : {}) },
        });
        if (moved.count === 1) {
          if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
          return 'ok';
        }
        const row = await tx.vatPeriodRecord.findUnique({ where: { organizationId_periodKey: { organizationId, periodKey } }, select: { state: true, askedCount: true } });
        if (!row) return 'not_found';
        return row.state !== 'CONFIRMED' && asking && row.askedCount >= VAT_ASKS_PER_PERIOD ? 'limit' : 'state';
      }),
    markFollowUpSent: async (organizationId, periodKey, at) => {
      await this.prisma.vatPeriodRecord.updateMany({ where: { organizationId, periodKey }, data: { followUpSentAt: at } });
    },
  };

  /** MUT-1002 (ADR-385): the daily check-in. Candidates are read with a JSON path filter (pilot scale; see the ADR). */
  readonly dailyCheckin: DailyCheckinRepository = {
    candidates: async ({ limit, after }) => {
      const rows = await this.prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          passwordHash: { not: null },
          closeRequestedAt: null,
          OR: [{ reminderPrefs: { path: ['dailyCheckin', 'push'], equals: true } }, { reminderPrefs: { path: ['dailyCheckin', 'email'], equals: true } }],
          ...(after ? { id: { gt: after } } : {}),
        },
        orderBy: { id: 'asc' },
        take: limit,
        select: { id: true, email: true, locale: true, reminderPrefs: true, personalProfile: { select: { timezone: true } } },
      });
      return rows.map((u) => ({ userId: u.id, email: u.email, locale: u.locale as UserLocale, reminderPrefs: u.reminderPrefs, fallbackTimezone: u.personalProfile?.timezone ?? 'Asia/Jerusalem' }));
    },
    fallbackTimezoneOf: async (userId) => (await this.prisma.organization.findFirst({ where: { personalOwnerUserId: userId }, select: { timezone: true } }))?.timezone ?? null,
    loggedBetween: async (userId, from, to) => {
      const range = { gte: from, lt: to };
      const [expense, capture] = await Promise.all([
        this.prisma.expense.findFirst({ where: { createdByUserId: userId, createdAt: range, organization: { memberships: { some: { userId } } } }, select: { id: true } }),
        this.prisma.inboxEntry.findFirst({ where: { userId, kind: 'EXPENSE', createdAt: range }, select: { id: true } }),
      ]);
      return expense !== null || capture !== null;
    },
    expenseDaysAtLeast: async (userId, min) =>
      (await this.prisma.expense.findMany({ where: { createdByUserId: userId, deletedAt: null, organization: { memberships: { some: { userId } } } }, distinct: ['occurredOn'], select: { occurredOn: true }, take: min })).length >= min,
    claimSend: async ({ userId, localDate, channel, at }) =>
      (await this.prisma.dailyCheckinSend.createMany({ data: [{ userId, localDate, channel, result: 'PENDING', createdAt: at }], skipDuplicates: true })).count === 1,
    finishSend: async ({ userId, localDate, channel, result }) => {
      await this.prisma.dailyCheckinSend.updateMany({ where: { userId, localDate, channel }, data: { result } });
    },
    sendsOf: async (userId) =>
      (await this.prisma.dailyCheckinSend.findMany({ where: { userId }, orderBy: [{ localDate: 'desc' }, { channel: 'asc' }] })).map((r) => ({ localDate: r.localDate, channel: r.channel, result: r.result as DailyCheckinResult, createdAt: r.createdAt })),
  };

  /** MUT-603 (ADR-382, ADR-383). The prompt and preference writes lock the row (FOR NO KEY UPDATE), as the passkey prompt does. */
  readonly reminders: ReminderRepository = {
    userPromptsOf: async (userId) => (await this.prisma.user.findUnique({ where: { id: userId }, select: { prompts: true } }))?.prompts ?? null,
    profilePromptsOf: async (organizationId) => (await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { prompts: true } }))?.prompts ?? null,
    takeMarketingAsk: ({ userId, step, at, change }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ prompts: unknown }>>`SELECT "prompts" FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        // The answer row too: a change from Settings or a mail's link racing this one is applied before or after, whole.
        const [row] = await tx.$queryRaw<ConsentAnswer[]>`SELECT * FROM "consent_answers" WHERE "userId" = ${userId}::uuid AND "consentId" = ${MARKETING_EMAIL_ID} FOR UPDATE`;
        const answer = row ? toConsentAnswer(row) : null;
        const taken = takeMarketingAskStep(locked.prompts, answer, step, at);
        if (taken.prompts) await tx.user.update({ where: { id: userId }, data: { prompts: taken.prompts as Prisma.InputJsonValue } });
        const recorded = taken.record && (await recordConsentChangeTx(tx, { userId, ...change })).changed;
        return { marketingEmail: recorded ? change.choice === 'yes' : answer?.choice === 'yes', counted: taken.counted, recorded, spent: taken.spent };
      }),
    answerUserPrompt: ({ userId, key, policy, answer, at, approach }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ prompts: unknown }>>`SELECT "prompts" FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const applied = applyPromptAnswer(locked.prompts, key, policy, answer, at, approach);
        if (applied.kind !== 'ok') return null;
        await tx.user.update({ where: { id: userId }, data: { prompts: applied.stored as Prisma.InputJsonValue } });
        return applied.state;
      }),
    answerProfilePrompt: ({ organizationId, key, policy, answer, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ prompts: unknown }>>`SELECT "prompts" FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const applied = applyPromptAnswer(locked.prompts, key, policy, answer, at);
        if (applied.kind !== 'ok') return null;
        await tx.organization.update({ where: { id: organizationId }, data: { prompts: applied.stored as Prisma.InputJsonValue } });
        if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return applied.state;
      }),
    prefsOf: async (userId) => (await this.prisma.user.findUnique({ where: { id: userId }, select: { reminderPrefs: true } }))?.reminderPrefs ?? null,
    updatePrefsRaw: ({ userId, apply }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ reminderPrefs: unknown }>>`SELECT "reminderPrefs" FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const next = apply(locked.reminderPrefs);
        await tx.user.update({ where: { id: userId }, data: { reminderPrefs: next as Prisma.InputJsonValue } });
        return next;
      }),
    updatePrefs: ({ userId, patch }) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ reminderPrefs: unknown }>>`SELECT "reminderPrefs" FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const next = mergeReminderPrefs(locked.reminderPrefs, patch);
        await tx.user.update({ where: { id: userId }, data: { reminderPrefs: next as Prisma.InputJsonValue } });
        return resolveReminderPrefs(next);
      }),
    periodCounts: (organizationId, periods) =>
      Promise.all(
        periods.map(async ({ startDate, endDate }) => {
          const where = { organizationId, deletedAt: null, occurredOn: { gte: startDate, lte: endDate } };
          const [expenses, withReceipt, waived] = await Promise.all([
            this.prisma.expense.count({ where }),
            this.prisma.expense.count({ where: { ...where, receipts: { some: { status: 'READY', deletedAt: null } } } }),
            this.prisma.expense.count({ where: { ...where, receiptWaived: true, receipts: { none: { status: 'READY', deletedAt: null } } } }),
          ]);
          return { expenses, withReceipt, waived };
        }),
      ),
    expenseEntryCounts: async (userId, organizationIds, since) => {
      const own = { organizationId: { in: [...organizationIds] }, deletedAt: null, createdByUserId: userId, createdAt: { gte: since } };
      const [byHand, shared] = await Promise.all([
        this.prisma.expense.count({ where: { ...own, OR: [{ captureSource: null }, { captureSource: 'app' }], receipts: { none: { status: 'READY', deletedAt: null } } } }),
        this.prisma.expense.count({ where: { ...own, captureSource: 'share' } }),
      ]);
      return { byHand, shared };
    },
    ladderUsage: async (userId, organizationIds) => {
      const organizationId = { in: [...organizationIds] };
      const phone = { in: ['app', 'share', 'widget', 'quick_action', 'siri'] };
      const widget = { in: ['widget', 'quick_action', 'siri'] };
      const expense = { organizationId, createdByUserId: userId, deletedAt: null };
      const income = { organizationId, createdByUserId: userId, origin: 'CAPTURE' as const };
      const [expPhone, payPhone, expWidget, payWidget, scanReceipts, portalSessions, accountantGrants, closedMonths, donePeriods, ...used] = await Promise.all([
        this.prisma.expense.count({ where: { ...expense, captureSource: phone } }),
        this.prisma.payment.count({ where: { ...income, captureSource: phone } }),
        this.prisma.expense.count({ where: { ...expense, captureSource: widget } }),
        this.prisma.payment.count({ where: { ...income, captureSource: widget } }),
        this.prisma.expenseReceipt.count({ where: { organizationId, uploadedByUserId: userId, status: 'READY', deletedAt: null } }),
        this.prisma.session.count({ where: { userId, kind: 'cookie' } }),
        this.prisma.accountantGrant.count({ where: { organizationId } }),
        this.prisma.organization.count({ where: { id: organizationId, closedThroughMonth: { not: null } } }),
        this.prisma.vatPeriodRecord.count({ where: { organizationId, state: { in: ['CLIENT_DONE', 'CONFIRMED'] } } }),
        // MUT-1209: the features the six catalog tips offer, counted where they live.
        this.prisma.integration.count({ where: { organizationId, provider: 'MALAFAT' } }),
        this.prisma.externalIdentity.count({ where: { userId, provider: 'MALAFAT' } }),
        // Only on profiles the person is a member of: someone else's profile is not their use.
        this.prisma.membership.count({ where: { organizationId, userId: { not: userId }, organization: { memberships: { some: { userId } } } } }),
        this.prisma.ownerInvite.count({ where: { organizationId, kind: 'CO_OWNER', organization: { memberships: { some: { userId } } } } }),
        this.prisma.taxAuthorityConnection.count({ where: { organizationId } }),
        this.prisma.oAuthGrant.count({ where: { userId, tenantId: null } }),
        this.prisma.issuedDocument.count({ where: { organizationId } }),
        // MUT-2053: the features the weekly guide teaches that no tip offers.
        this.prisma.expenseReceipt.count({ where: { organizationId, inboundEmailId: { not: null }, deletedAt: null } }),
        this.prisma.customer.count({ where: { organizationId, walkInOf: null, id: { notIn: organizationIds.map(walkInSalesCustomerIdOf) } } }),
        this.prisma.paymentAllocation.count({ where: { organizationId, releasedAt: null, payment: { origin: 'CAPTURE' } } }),
        this.prisma.bill.count({ where: { organizationId, deletedAt: null } }),
        this.prisma.conversion.count({ where: { organizationId, deletedAt: null } }),
      ]);
      const [bindings, identities, otherMembers, coOwnerInvites, taxAuthorityConnections, agentGrants, issuedDocuments, emailReceipts, clients, payments, bills, conversions] = used as [number, number, number, number, number, number, number, number, number, number, number, number];
      return {
        phoneEntries: expPhone + payPhone,
        widgetEntries: expWidget + payWidget,
        scanReceipts,
        portalSessions,
        accountantGrants,
        periodsClosed: closedMonths + donePeriods,
        malafatLinks: bindings + identities,
        coOwners: otherMembers + coOwnerInvites,
        taxAuthorityConnections,
        agentGrants,
        issuedDocuments,
        emailReceipts,
        clients,
        payments,
        bills,
        conversions,
      };
    },
    unsortedCount: (userId) => this.prisma.inboxEntry.count({ where: { userId } }),
    overdueCustomerCount: async (organizationId, today) =>
      (await this.prisma.receivable.groupBy({ by: ['customerId'], where: { organizationId, status: 'OPEN', deletedAt: null, dueDate: { lt: today } } })).length,
    latestDeviceSessionId: async (userId, at) =>
      (
        await this.prisma.session.findFirst({
          where: { userId, kind: 'device', revokedAt: null, idleExpiresAt: { gt: at }, absoluteExpiresAt: { gt: at } },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          select: { id: true },
        })
      )?.id ?? null,
  };

  readonly provision: ProvisionRepository = {
    create: async (input) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx): Promise<ProvisionCustomerResult> => {
            const [accountant] = await tx.$queryRaw<Array<{ email: string; accountantProvisioningEnabledAt: Date | null }>>`SELECT "email", "accountantProvisioningEnabledAt" FROM "users" WHERE "id" = ${input.accountantUserId}::uuid FOR SHARE`;
            if (!accountant || accountant.accountantProvisioningEnabledAt === null) return { kind: 'not_approved' };
            await lockSignupAddress(tx, input.email);
            if (await tx.user.findUnique({ where: { email: input.email }, select: { id: true } })) return { kind: 'account_exists' };
            const { user, personalOrganization } = await insertPerson(tx, {
              email: input.email,
              displayName: input.displayName,
              passwordHash: null,
              locale: input.locale,
              personal: input.personal,
              at: input.at,
              status: 'ACTIVE',
              emailVerifiedAt: null,
              trialStartedAt: null,
            });
            await tx.user.update({ where: { id: user.id }, data: { provisionedByUserId: input.accountantUserId, provisionedAt: input.at } });
            await tx.accountSetupToken.create({
              data: { userId: user.id, tokenDigest: input.setupLink.tokenDigest, purpose: 'SETUP', expiresAt: input.setupLink.expiresAt, createdAt: input.at, mailed: true, claimCodeDigest: input.claimCodeDigest, claimCodeAttempts: 0, mailStatus: 'PENDING' },
            });
            const organization = await tx.organization.create({ data: { ...input.profile, profileType: 'BUSINESS', ownerUserId: user.id, createdAt: input.at } });
            await tx.membership.create({ data: { userId: user.id, organizationId: organization.id, createdAt: input.at } });
            const grant = toAccountantGrant(
              await tx.accountantGrant.create({
                data: {
                  organizationId: organization.id,
                  inviteEmail: accountant.email,
                  locale: input.locale,
                  invitedByUserId: null,
                  accountantUserId: input.accountantUserId,
                  officeOrganizationId: await accountantOfficeIdOf(tx, input.accountantUserId),
                  status: 'ACTIVE',
                  tokenDigest: null,
                  inviteExpiresAt: input.at,
                  acceptedAt: input.at,
                  createdAt: input.at,
                },
              }),
            );
            const audit = [
              ...ownedProfileCreatedAudit(organization, { actorId: input.accountantUserId, requestId: null }),
              ...input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id, organizationId: organization.id, grant }),
            ];
            // MUT-580 (D-1): the customer's referral to this accountant, with the account.
            if (input.referral) await insertReferralTx(tx, user.id, input.referral, input.at);
            // MUT-1352 (ADR-469): the trial the accountant gives, with the account.
            if (input.trialGrant) {
              const t = input.trialGrant;
              await tx.entitlementGrant.create({
                data: { id: t.id, userId: user.id, organizationId: null, tier: t.tier, reason: t.reason, expiresAt: t.expiresAt, grantedBy: 'accountant', createdAt: input.at, cohort: t.cohort, referredByUserId: t.referredByUserId, givenByUserId: input.accountantUserId },
              });
            }
            // MUT-2375 (ADR-728): the marketing_email yes the accountant recorded, with the account.
            if (input.consentChange) await recordConsentChangeTx(tx, { userId: user.id, ...input.consentChange });
            await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
            return { kind: 'created', user, personalOrganization, organization, grant };
          }),
        );
      } catch (err) {
        // A signup or the operator created this address's account between our check and our insert.
        if (err instanceof UniqueViolation && err.constraint.includes('email')) return { kind: 'account_exists' };
        throw err;
      }
    },
    setApproval: ({ userId, enabled, createLimitPerDay, lookupLimitPerDay, at, audit }) =>
      // One write: the approval and its audit rows commit together, or neither does.
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.user.updateMany({
          where: { id: userId },
          // MUT-787: the accountant role follows the approval in this same write.
          data: { accountantProvisioningEnabledAt: enabled ? at : null, accountantAt: enabled ? at : null, provisionCreateLimitPerDay: createLimitPerDay, provisionLookupLimitPerDay: lookupLimitPerDay, updatedAt: at },
        });
        if (count === 0) return null;
        if (audit && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return { enabled, createLimitPerDay, lookupLimitPerDay };
      }),
    approvalOf: async (userId) => {
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { accountantProvisioningEnabledAt: true, provisionCreateLimitPerDay: true, provisionLookupLimitPerDay: true } });
      return row ? { enabled: row.accountantProvisioningEnabledAt !== null, createLimitPerDay: row.provisionCreateLimitPerDay, lookupLimitPerDay: row.provisionLookupLimitPerDay } : null;
    },
    originOf: async (userId) => {
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { provisionedByUserId: true, provisionedAt: true } });
      return row?.provisionedAt ? { accountantUserId: row.provisionedByUserId, provisionedAt: row.provisionedAt } : null;
    },
    setupLinkOf: async (userId) => {
      const row = await this.prisma.accountSetupToken.findFirst({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      if (!row) return null;
      const mail = row.mailStatus;
      return {
        tokenDigest: row.tokenDigest,
        purpose: row.purpose,
        claimCodeDigest: row.claimCodeDigest,
        claimCodeAttempts: row.claimCodeAttempts,
        mailStatus: mail === 'PENDING' || mail === 'SENT' || mail === 'FAILED' ? mail : null,
        expiresAt: row.expiresAt,
      };
    },
    countCreatedSince: (accountantUserId, since) => this.prisma.user.count({ where: { provisionedByUserId: accountantUserId, provisionedAt: { gte: since } } }),
    countLookupsSince: (accountantUserId, since) =>
      this.prisma.auditEvent.count({ where: { actorId: accountantUserId, action: 'accountant.customer_lookup_existing', createdAt: { gte: since } } }),
    listUnclaimed: async ({ limit }) => {
      // The predicate of users_unclaimed_provisioned_idx (MUT-763), no password and provisioned, and never claimed (MUT-2864).
      const rows = await this.prisma.user.findMany({
        where: { ...NEVER_CLAIMED, provisionedAt: { not: null } },
        orderBy: [{ provisionedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: { id: true, email: true, displayName: true, provisionedByUserId: true, provisionedAt: true },
      });
      return rows.flatMap((r) => (r.provisionedAt ? [{ userId: r.id, email: r.email, displayName: r.displayName, accountantUserId: r.provisionedByUserId, provisionedAt: r.provisionedAt }] : []));
    },
    reissue: async (input) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx): Promise<ReissueProvisionedLinkResult> => {
            const [person] = await tx.$queryRaw<Array<{ email: string; passwordHash: string | null; provisionedByUserId: string | null; status: string; deleteAfter: Date | null; passwordChangedAt: Date }>>`SELECT "email", "passwordHash", "provisionedByUserId", "status"::text AS "status", "deleteAfter", "passwordChangedAt" FROM "users" WHERE "id" = ${input.customerUserId}::uuid FOR UPDATE`;
            if (!person || person.provisionedByUserId !== input.accountantUserId) return { kind: 'not_found' };
            const grantRow = await tx.accountantGrant.findFirst({ where: { accountantUserId: input.accountantUserId, status: 'ACTIVE', organization: { ownerUserId: input.customerUserId } }, orderBy: { createdAt: 'asc' } });
            const organization = grantRow ? await tx.organization.findUnique({ where: { id: grantRow.organizationId } }) : null;
            if (!grantRow || !organization) return { kind: 'not_found' };
            if (await everClaimed(tx, input.customerUserId, person.passwordHash)) return { kind: 'claimed' };
            const email = input.email ?? person.email;
            if (email !== person.email) {
              await lockSignupAddress(tx, email);
              if (await tx.user.findUnique({ where: { email }, select: { id: true } })) return { kind: 'email_taken' };
              await tx.user.update({ where: { id: input.customerUserId }, data: { email, emailVerifiedAt: null, updatedAt: input.at } });
            }
            const code = input.claimCodeDigestFor ? { claimCodeDigest: input.claimCodeDigestFor(email), claimCodeAttempts: 0 } : await reminderCodeTx(tx, input.customerUserId, person, input.at);
            if (!code) return { kind: 'held' };
            await tx.accountSetupToken.updateMany({ where: { userId: input.customerUserId, usedAt: null, cancelledAt: null }, data: { cancelledAt: input.at } });
            await tx.accountSetupToken.create({
              data: { userId: input.customerUserId, tokenDigest: input.setupLink.tokenDigest, purpose: 'SETUP', expiresAt: input.setupLink.expiresAt, createdAt: input.at, mailed: true, ...code, mailStatus: 'PENDING' },
            });
            const audit = input.auditFor({ organizationId: organization.id, grant: toAccountantGrant(grantRow), previousEmail: person.email });
            if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
            const user = await tx.user.findUniqueOrThrow({ where: { id: input.customerUserId }, select: { displayName: true, locale: true } });
            return { kind: 'issued', email, previousEmail: person.email, displayName: user.displayName, locale: user.locale as UserLocale, organization };
          }),
        );
      } catch (err) {
        // Another account took the address between our check and our update.
        if (err instanceof UniqueViolation && err.constraint.includes('email')) return { kind: 'email_taken' };
        throw err;
      }
    },
    recordConsent: ({ accountantUserId, customerUserId, change }) =>
      this.prisma.$transaction(async (tx) => {
        // The customer's row lock: their claim (the redeem updates this row) and this change are applied one after the other.
        const [person] = await tx.$queryRaw<Array<{ passwordHash: string | null; provisionedByUserId: string | null }>>`SELECT "passwordHash", "provisionedByUserId" FROM "users" WHERE "id" = ${customerUserId}::uuid FOR NO KEY UPDATE`;
        if (!person || person.provisionedByUserId !== accountantUserId) return { kind: 'not_found' as const };
        if (!(await tx.accountantGrant.findFirst({ where: { accountantUserId, status: 'ACTIVE', organization: { ownerUserId: customerUserId } }, select: { id: true } }))) return { kind: 'not_found' as const };
        if (await everClaimed(tx, customerUserId, person.passwordHash)) return { kind: 'claimed' as const };
        const { answer, changed } = await recordConsentChangeTx(tx, { userId: customerUserId, ...change });
        return { kind: 'recorded' as const, marketingEmail: deskMarketingEmail(answer, false), changed };
      }),
    failClaimCode: async (tokenDigest) => {
      const rows = await this.prisma.$queryRaw<Array<{ claimCodeAttempts: number }>>`
        UPDATE "account_setup_tokens" SET "claimCodeAttempts" = "claimCodeAttempts" + 1
        WHERE "tokenDigest" = ${tokenDigest} AND "claimCodeDigest" IS NOT NULL AND "claimCodeAttempts" < ${CLAIM_CODE_MAX_ATTEMPTS}
        RETURNING "claimCodeAttempts"`;
      return rows[0]?.claimCodeAttempts ?? null;
    },
    claimOf: async (tokenDigest) => {
      const row = await this.prisma.accountSetupToken.findUnique({ where: { tokenDigest } });
      if (!row) return null;
      const mail = row.mailStatus;
      return { tokenDigest, purpose: row.purpose, claimCodeDigest: row.claimCodeDigest, claimCodeAttempts: row.claimCodeAttempts, mailStatus: mail === 'PENDING' || mail === 'SENT' || mail === 'FAILED' ? mail : null, expiresAt: row.expiresAt };
    },
    setMailStatus: async (tokenDigest, status) => {
      await this.prisma.accountSetupToken.updateMany({ where: { tokenDigest, claimCodeDigest: { not: null } }, data: { mailStatus: status } });
    },
    countReissuesSince: async (userId, since) => {
      const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { provisionedAt: true } });
      return this.prisma.accountSetupToken.count({ where: { userId, createdAt: { gte: since, ...(person?.provisionedAt ? { gt: person.provisionedAt } : {}) } } });
    },
    sweepRows: async ({ limit, after }) => {
      const rows = await this.prisma.user.findMany({
        where: {
          ...NEVER_CLAIMED,
          provisionedAt: { not: null },
          deleteAfter: null,
          ...(after ? { OR: [{ provisionedAt: { gt: after.provisionedAt } }, { provisionedAt: after.provisionedAt, id: { gt: after.userId } }] } : {}),
        },
        orderBy: [{ provisionedAt: 'asc' }, { id: 'asc' }],
        take: limit,
        select: { id: true, email: true, displayName: true, locale: true, provisionedByUserId: true, provisionedAt: true },
      });
      return rows.flatMap((r) =>
        r.provisionedAt ? [{ userId: r.id, email: r.email, displayName: r.displayName, locale: r.locale as UserLocale, accountantUserId: r.provisionedByUserId, provisionedAt: r.provisionedAt }] : [],
      );
    },
    remindedStages: async (userIds) => {
      const out = new Map<string, number[]>();
      if (userIds.length === 0) return out;
      const rows = await this.prisma.auditEvent.findMany({ where: { action: 'accountant.customer_reminded', entityId: { in: [...userIds] } }, select: { entityId: true, metadata: true } });
      for (const row of rows) {
        const day = (row.metadata as { day?: unknown } | null)?.day;
        if (row.entityId && typeof day === 'number') out.set(row.entityId, [...(out.get(row.entityId) ?? []), day]);
      }
      return out;
    },
    expireUnclaimed: ({ userId, provisionedBefore, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const [person] = await tx.$queryRaw<Array<{ passwordHash: string | null; provisionedAt: Date | null; deleteAfter: Date | null }>>`SELECT "passwordHash", "provisionedAt", "deleteAfter" FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!person || person.passwordHash !== null || person.deleteAfter !== null || !person.provisionedAt || person.provisionedAt.getTime() > provisionedBefore.getTime()) return false;
        if (await everClaimed(tx, userId, person.passwordHash)) return false;
        await tx.user.update({ where: { id: userId }, data: { closeRequestedAt: person.provisionedAt, deleteAfter: at, closeEndedSubscriptionIds: [], purgeStartedAt: null, purgeLastTriedAt: null, updatedAt: at } });
        await tx.accountSetupToken.updateMany({ where: { userId, usedAt: null, cancelledAt: null }, data: { cancelledAt: at } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return true;
      }),
    unclaimedCustomerOf: async (accountantUserId, customerUserId) => {
      const row = await this.prisma.user.findFirst({ where: { id: customerUserId, provisionedByUserId: accountantUserId, ...NEVER_CLAIMED } });
      return row ? toUser(row) : null;
    },
    customersOf: async (accountantUserId, { limit, before }) => {
      const rows = await this.prisma.user.findMany({
        where: { provisionedByUserId: accountantUserId, ...(before ? { provisionedAt: { lt: before } } : {}) },
        orderBy: [{ provisionedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: { id: true, email: true, displayName: true, locale: true, provisionedAt: true, passwordHash: true },
      });
      if (rows.length === 0) return [];
      const ids = rows.map((r) => r.id);
      const [consents, grants, links] = await Promise.all([
        this.prisma.consentAnswer.findMany({ where: { userId: { in: ids }, consentId: MARKETING_EMAIL_ID } }),
        this.prisma.accountantGrant.findMany({ where: { accountantUserId, status: 'ACTIVE', organization: { ownerUserId: { in: ids } } }, select: { createdAt: true, organization: { select: { id: true, name: true, ownerUserId: true } } }, orderBy: { createdAt: 'asc' } }),
        this.prisma.accountSetupToken.findMany({ where: { userId: { in: ids } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      ]);
      return rows.flatMap((r) => {
        if (!r.provisionedAt) return [];
        const org = grants.find((g) => g.organization.ownerUserId === r.id)?.organization ?? null;
        const newest = links.find((l) => l.userId === r.id);
        const claimed = r.passwordHash !== null || links.some((l) => l.userId === r.id && l.usedAt !== null);
        const mail = newest?.mailStatus;
        return [
          {
            userId: r.id,
            email: r.email,
            displayName: r.displayName,
            locale: r.locale as UserLocale,
            provisionedAt: r.provisionedAt,
            claimed,
            marketingEmail: deskMarketingEmail(mapNullable(consents.find((a) => a.userId === r.id) ?? null, toConsentAnswer), claimed),
            profile: org ? { id: org.id, name: org.name } : null,
            link: newest
              ? {
                  tokenDigest: newest.tokenDigest,
                  purpose: newest.purpose,
                  claimCodeDigest: newest.claimCodeDigest,
                  claimCodeAttempts: newest.claimCodeAttempts,
                  mailStatus: mail === 'PENDING' || mail === 'SENT' || mail === 'FAILED' ? mail : null,
                  expiresAt: newest.expiresAt,
                  usedAt: newest.usedAt,
                  cancelledAt: newest.cancelledAt,
                  createdAt: newest.createdAt,
                }
              : null,
          },
        ];
      });
    },
  };

  /**
   * MUT-568 (ADR-260): the issuing core. `issue` is one transaction: the counter row first (INSERT … ON CONFLICT, so
   * the very first document of a type can't race), then D6's date check after that lock (READ COMMITTED: the previous
   * holder's commit is visible), the original's Owed locked for a credit note or a receipt, the ledger rows, then the
   * document. A refusal throws IssueRefused so the whole transaction, counter increment included, rolls back: no gap.
   */
  readonly issuing: IssuingRepository = {
    identityRows: async (after, limit) => {
      const issuers = await this.prisma.issuerDetails.findMany({ where: after ? { organizationId: { gt: after } } : {}, orderBy: { organizationId: 'asc' }, take: limit, select: { organizationId: true, legalName: true, dealerType: true, vatId: true, address: true, city: true, country: true, updatedAt: true } });
      const ids = issuers.map((i) => i.organizationId);
      const [orgs, identities, latest] = await Promise.all([
        this.prisma.organization.findMany({ where: { id: { in: ids } }, select: { id: true, personalOwnerUserId: true, profileType: true, addressLine1: true, city: true, postalCode: true, addressCountry: true } }),
        this.prisma.profileTaxIdentity.findMany({ where: { organizationId: { in: ids } } }),
        // MUT-1963: each profile's latest issued document (read only).
        this.prisma.issuedDocument.findMany({ where: { organizationId: { in: ids } }, distinct: ['organizationId'], orderBy: [{ organizationId: 'asc' }, { issuedAt: 'desc' }], select: { organizationId: true, issuedAt: true, issuer: true } }),
      ]);
      const latestOf = new Map(latest.map((d) => [d.organizationId, { issuedAt: d.issuedAt, printed: d.issuer as JsonObject }]));
      const orgOf = new Map(orgs.map((o) => [o.id, o]));
      const identityOf = new Map(identities.map((t) => [t.organizationId, toTaxIdentity(t)]));
      return issuers.map(({ organizationId, ...issuer }) => {
        const org = orgOf.get(organizationId);
        const business = !!org && org.personalOwnerUserId === null && org.profileType !== 'PERSONAL';
        return { organizationId, business, issuer, identity: identityOf.get(organizationId) ?? null, address: { addressLine1: org?.addressLine1 ?? null, city: org?.city ?? null, postalCode: org?.postalCode ?? null, addressCountry: org?.addressCountry ?? null }, latest: latestOf.get(organizationId) ?? null };
      });
    },
    reconcileIdentity: (organizationId, write, at) =>
      this.prisma.$transaction(async (tx) => {
        if (write.identity) {
          const { values, sealed, expectedVersion } = write.identity;
          const data = { ...values, ...(sealed ?? {}), updatedAt: at };
          if (expectedVersion === null) {
            if (await tx.profileTaxIdentity.findUnique({ where: { organizationId }, select: { version: true } })) return 'stale' as const;
            await tx.profileTaxIdentity.create({ data: { organizationId, ...data, createdAt: at } });
          } else {
            const { count } = await tx.profileTaxIdentity.updateMany({ where: { organizationId, version: expectedVersion }, data: { ...data, version: { increment: 1 } } });
            if (count !== 1) return 'stale' as const;
          }
        }
        if (write.address) await tx.organization.update({ where: { id: organizationId }, data: { ...write.address, version: { increment: 1 } } });
        await applyIssuerCopy(tx, organizationId, write.copy, at);
        // MUT-1970 (ADR-557): the reconcile job and the partner door's address: the business identity moved (once).
        if (write.identity || write.address) await businessIdentityChanged(tx, organizationId, at);
        return 'applied' as const;
      }),
    getIssuer: (organizationId) => this.prisma.issuerDetails.findUnique({ where: { organizationId } }),
    rulesFactsOf: async (organizationIds) => {
      if (organizationIds.length === 0) return new Map();
      const rows = await this.prisma.$queryRaw<Array<OrganizationRulesFacts & { id: string }>>`
        SELECT o."id"::text AS "id", o."timezone", o."defaultCurrency", COALESCE(CASE WHEN b."confirmedAt" IS NOT NULL THEN b."country" END, i."country") AS "country",
          (b."confirmedAt" IS NOT NULL AND b."country" IS NOT NULL) AS "confirmed"
        FROM "organizations" o
        LEFT JOIN "organization_billing_details" b ON b."organizationId" = o."id"
        LEFT JOIN "issuer_details" i ON i."organizationId" = o."id"
        WHERE o."id" = ANY(${[...organizationIds]}::uuid[])`;
      return new Map(rows.map(({ id, ...facts }) => [id, facts]));
    },
    // MUT-1406 (ADR-474 d2): the save and the tax identity's sync (legal name, business type) are one transaction.
    putIssuer: async (organizationId, input, expectedVersion, at) => {
      if (expectedVersion === null) {
        try {
          const record = await translate(() =>
            this.prisma.$transaction(async (tx) => {
              const contacts = firstContacts(input, await lockHeldContacts(tx, organizationId));
              const letterhead = firstLetterhead(input, await heldLetterheadOf(tx, organizationId));
              const created = await tx.issuerDetails.create({ data: { organizationId, ...input, ...contacts, ...letterhead, createdAt: at, updatedAt: at } });
              await tx.organization.updateMany({ where: { id: organizationId, OR: [{ heldPhone: { not: null } }, { heldEmail: { not: null } }, { heldWebsite: { not: null } }, { heldDocumentStyle: { not: null } }, { heldSignerName: { not: null } }] }, data: { heldPhone: null, heldEmail: null, heldWebsite: null, heldDocumentStyle: null, heldSignerName: null } });
              await syncTaxIdentityFromIssuer(tx, organizationId, created, null, at);
              return created;
            }),
          );
          return { kind: 'created', record };
        } catch (err) {
          if (!(err instanceof UniqueViolation)) throw err;
          const record = await this.prisma.issuerDetails.findUnique({ where: { organizationId } });
          return record ? { kind: 'stale', record } : { kind: 'not_found' };
        }
      }
      return this.prisma.$transaction(async (tx) => {
        const before = await tx.issuerDetails.findUnique({ where: { organizationId }, select: { country: true } });
        const { count } = await tx.issuerDetails.updateMany({ where: { organizationId, version: expectedVersion }, data: { ...input, version: { increment: 1 }, updatedAt: at } });
        const record = await tx.issuerDetails.findUnique({ where: { organizationId } });
        if (!record) return { kind: 'not_found' as const };
        if (count !== 1) return { kind: 'stale' as const, record };
        await syncTaxIdentityFromIssuer(tx, organizationId, record, before?.country ?? null, at);
        return { kind: 'updated' as const, record };
      });
    },
    getHeldContacts: async (organizationId) => heldContactsOf(await this.prisma.organization.findUnique({ where: { id: organizationId }, select: HELD_SELECT })),
    holdContacts: (organizationId, patch, at) =>
      this.prisma.$transaction(async (tx) => {
        const held = await lockHeldContacts(tx, organizationId);
        const issuer = await tx.issuerDetails.findUnique({ where: { organizationId }, select: { version: true } });
        if (issuer) return { kind: 'issuer_exists' as const, version: issuer.version };
        const { contacts, changed } = patchContacts(held, patch);
        if (changed.length > 0) {
          await tx.organization.update({ where: { id: organizationId }, data: { heldPhone: contacts.phone, heldEmail: contacts.email, heldWebsite: contacts.website } });
          await businessIdentityChanged(tx, organizationId, at);
        }
        return { kind: 'held' as const, contacts, changed };
      }),
    getHeldLetterhead: (organizationId) => heldLetterheadOf(this.prisma, organizationId),
    holdLetterhead: (organizationId, { documentStyle, signerName }) =>
      this.prisma.$transaction(async (tx) => {
        await lockHeldContacts(tx, organizationId);
        if (await tx.issuerDetails.findUnique({ where: { organizationId }, select: { version: true } })) return 'issuer_exists' as const;
        await tx.organization.update({ where: { id: organizationId }, data: { heldDocumentStyle: documentStyle, heldSignerName: signerName } });
        return 'held' as const;
      }),
    getSetup: (organizationId) => this.prisma.issuingSetup.findUnique({ where: { organizationId }, select: SETUP_SELECT }),
    logoOrganizationIds: async (organizationIds) => {
      if (organizationIds.length === 0) return new Set();
      const rows = await this.prisma.issuingSetup.findMany({ where: { organizationId: { in: [...organizationIds] }, logoId: { not: null } }, select: { organizationId: true } });
      return new Set(rows.map((row) => row.organizationId));
    },
    offerSendOrganizationIds: async (organizationIds) => {
      if (organizationIds.length === 0) return new Set();
      const rows = await this.prisma.issuerDetails.findMany({ where: { organizationId: { in: [...organizationIds] }, offerSendAfterIssue: true }, select: { organizationId: true } });
      return new Set(rows.map((row) => row.organizationId));
    },
    // MUT-2143 (ADR-639): the document-type switches live on the issuer details row, written alone (never through putIssuer).
    documentTypeSwitches: async (organizationId) => {
      const row = await this.prisma.issuerDetails.findUnique({ where: { organizationId }, select: { documentTypeSwitches: true } });
      return row ? parseSwitches(row.documentTypeSwitches) : null;
    },
    setDocumentTypeSwitches: async (organizationId, changes, at) =>
      this.prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ documentTypeSwitches: unknown }>>`SELECT "documentTypeSwitches" FROM "issuer_details" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        if (!row) return null;
        const next = withSwitches(parseSwitches(row.documentTypeSwitches), changes);
        await tx.issuerDetails.update({ where: { organizationId }, data: { documentTypeSwitches: next as Prisma.InputJsonObject, updatedAt: at } });
        return next;
      }),
    learnedSignals: async (organizationId) => {
      const [row] = await this.prisma.$queryRaw<Array<{ documents: number; goodsLines: boolean; deliveryNotes: boolean }>>`
        SELECT (SELECT COUNT(*)::int FROM "issued_documents" WHERE "organizationId" = ${organizationId}::uuid) AS "documents",
          EXISTS (SELECT 1 FROM "issued_document_lines" WHERE "organizationId" = ${organizationId}::uuid AND "kind" = 'GOODS') AS "goodsLines",
          EXISTS (SELECT 1 FROM "issued_documents" WHERE "organizationId" = ${organizationId}::uuid AND "docType" = 'DELIVERY_NOTE') AS "deliveryNotes"`;
      return row ?? NO_SIGNALS;
    },
    cancellationsOf: async (organizationId, documentIds) => {
      if (documentIds.length === 0) return new Map();
      const rows = await this.prisma.issuedDocumentCancellation.findMany({ where: { organizationId, documentId: { in: [...documentIds] } } });
      return new Map(rows.map((r) => [r.documentId, r]));
    },
    noteMarksOf: async (organizationId, documentIds) => {
      if (documentIds.length === 0) return new Set();
      const rows = await this.prisma.deliveryNoteMark.findMany({ where: { organizationId, documentId: { in: [...documentIds] } }, select: { documentId: true } });
      return new Set(rows.map((r) => r.documentId));
    },
    setNoteNotForInvoice: (organizationId, documentId, value, userId, at) =>
      this.prisma.$transaction(async (tx): Promise<NoteMarkResult> => {
        const note = await lockedNoteTx(tx, organizationId, documentId);
        if (!note || note.docType !== 'DELIVERY_NOTE') return { kind: 'not_found' };
        if (!value) return { kind: 'done', changed: (await tx.deliveryNoteMark.deleteMany({ where: { organizationId, documentId } })).count > 0 };
        const { cancelled, invoices } = await noteStandingTx(tx, organizationId, documentId);
        if (cancelled) return { kind: 'cancelled' };
        if (invoices.some(isLiveNoteInvoice)) return { kind: 'invoiced' };
        const { count } = await tx.deliveryNoteMark.createMany({ data: [{ documentId, organizationId, markedByUserId: userId, markedAt: at }], skipDuplicates: true });
        return { kind: 'done', changed: count > 0 };
      }),
    markSetup: async (organizationId, mark, at) => {
      await this.prisma.issuingSetup.upsert({ where: { organizationId }, create: { organizationId, [mark]: at, updatedAt: at }, update: {} });
      // First stamp wins: a repeat (or a racing twin) leaves it as it was.
      await this.prisma.issuingSetup.updateMany({ where: { organizationId, [mark]: null }, data: { [mark]: at, updatedAt: at } });
      return this.prisma.issuingSetup.findUniqueOrThrow({ where: { organizationId }, select: SETUP_SELECT });
    },
    addLogo: (organizationId, logo, at) =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.issuerLogo.create({ data: { organizationId, contentType: logo.contentType, bytes: Buffer.from(logo.bytes), sha256: logo.sha256, createdAt: at } });
        await tx.issuingSetup.upsert({ where: { organizationId }, create: { organizationId, logoId: row.id, updatedAt: at }, update: { logoId: row.id, updatedAt: at } });
        return toLogo(row);
      }),
    clearLogo: async (organizationId, at) => {
      await this.prisma.issuingSetup.updateMany({ where: { organizationId }, data: { logoId: null, updatedAt: at } });
    },
    getLogo: async (organizationId, logoId) => {
      const row = await this.prisma.issuerLogo.findFirst({ where: { id: logoId, organizationId } });
      return row ? toLogo(row) : null;
    },
    addSignImage: (organizationId, kind, image, at) =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.issuerSignImage.create({ data: { organizationId, kind, contentType: image.contentType, bytes: Buffer.from(image.bytes), sha256: image.sha256, createdAt: at } });
        const slot = SIGN_IMAGE_SLOT[kind];
        await tx.issuingSetup.upsert({ where: { organizationId }, create: { organizationId, [slot]: row.id, updatedAt: at }, update: { [slot]: row.id, updatedAt: at } });
        return toSignImage(row, kind);
      }),
    clearSignImage: async (organizationId, kind, at) => {
      await this.prisma.issuingSetup.updateMany({ where: { organizationId }, data: { [SIGN_IMAGE_SLOT[kind]]: null, updatedAt: at } });
    },
    getSignImage: async (organizationId, kind, id) => {
      const row = await this.prisma.issuerSignImage.findFirst({ where: { id, organizationId, kind } });
      return row ? toSignImage(row, kind) : null;
    },
    getTaxConnection: (organizationId) => this.prisma.taxAuthorityConnection.findUnique({ where: { organizationId }, select: TAX_CONNECTION_SELECT }),
    putTaxConnection: (record) =>
      this.prisma.taxAuthorityConnection.upsert({
        where: { organizationId: record.organizationId },
        create: { ...record, version: 1 },
        update: { ...record, version: { increment: 1 } },
        select: TAX_CONNECTION_SELECT,
      }),
    deleteTaxConnection: async (organizationId) => (await this.prisma.taxAuthorityConnection.deleteMany({ where: { organizationId } })).count > 0,
    // A small table (one row per connected profile), read once a day: no index on the consent's end.
    taxConnectionsEndingBetween: (from, to) =>
      this.prisma.taxAuthorityConnection.findMany({ where: { refreshExpiresAt: { gte: from, lt: to } }, orderBy: { refreshExpiresAt: 'asc' }, select: TAX_CONNECTION_SELECT }),
    withTaxConnectionLock: (organizationId, fn) =>
      // The row is locked for the refresh's round trip, so a second caller waits and then sees the new tokens.
      this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT 1 FROM "tax_authority_connections" WHERE "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          const current = await tx.taxAuthorityConnection.findUnique({ where: { organizationId }, select: TAX_CONNECTION_SELECT });
          const { update, result } = await fn(current);
          if (update) await tx.taxAuthorityConnection.update({ where: { organizationId }, data: { ...update, version: { increment: 1 } } });
          return result;
        },
        { timeout: 30_000, maxWait: 30_000 },
      ),
    addUniformFileTransmission: (record) => this.prisma.uniformFileTransmission.create({ data: record }),
    listUniformFileTransmissions: (organizationId, limit) => this.prisma.uniformFileTransmission.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: limit }),
    getUniformFileTransmission: (organizationId, id) => this.prisma.uniformFileTransmission.findFirst({ where: { id, organizationId } }),
    updateUniformFileTransmission: async (organizationId, id, patch) => {
      const { count } = await this.prisma.uniformFileTransmission.updateMany({ where: { id, organizationId }, data: patch });
      return count > 0 ? this.prisma.uniformFileTransmission.findFirst({ where: { id, organizationId } }) : null;
    },
    counters: (organizationId) => this.prisma.issuedDocumentCounter.findMany({ where: { organizationId }, orderBy: { docType: 'asc' } }),
    setStartingNumber: (organizationId, docType, start) =>
      this.prisma.$transaction(async (tx) => {
        // Review fix 9: lock the counter first, so a first document can't commit between the check and the write.
        await tx.$queryRaw`SELECT 1 FROM "issued_document_counters" WHERE "organizationId" = ${organizationId}::uuid AND "docType" = ${docType}::"IssuedDocType" FOR UPDATE`;
        if (await tx.issuedDocument.findFirst({ where: { organizationId, docType }, select: { id: true } })) return { kind: 'has_documents' as const };
        const counter = await tx.issuedDocumentCounter.upsert({
          where: { organizationId_docType: { organizationId, docType } },
          create: { organizationId, docType, start, next: start },
          update: { start, next: start },
        });
        return { kind: 'set' as const, counter };
      }),
    issuedByKey: (organizationId, requestKey) => findIssuedByKey(this.prisma, organizationId, requestKey),
    issue: async (input, at) => {
      const replay = await findIssuedByKey(this.prisma, input.organizationId, input.requestKey);
      if (replay) return { kind: 'issued', document: replay, created: false };
      try {
        // MUT-572: an allocation request waits on the Tax Authority inside the issue (at most its timeout), so it gets longer.
        return await this.prisma.$transaction((tx) => issueTx(tx, input, at), input.allocate ? ISSUE_WITH_ALLOCATION_TX_OPTIONS : CORRECT_TX_OPTIONS);
      } catch (err) {
        if (err instanceof IssueRefused) return err.result;
        if (err instanceof UsageCapReached) return { kind: 'plan_limit', used: err.used, cap: err.cap };
        // MUT-643 (D4): a credit note locks payments then the Owed, like every payment writer; Postgres breaking a rare
        // deadlock or serialization conflict is a retryable 409, not a 500.
        if (isLockConflict(err)) throw new LockConflict();
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          // Two requests with one key raced past the replay read: the winner's document is the answer.
          const winner = await findIssuedByKey(this.prisma, input.organizationId, input.requestKey);
          if (winner) return { kind: 'issued', document: winner, created: false };
        }
        throw err;
      }
    },
    clearances: async (organizationId, documentId) => (await this.prisma.issuedDocumentClearance.findMany({ where: { organizationId, documentId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toClearance),
    allocationGrant: (organizationId, requestKey) => this.prisma.allocationGrant.findUnique({ where: { organizationId_requestKey: { organizationId, requestKey } } }),
    // MUT-1953: this.prisma is its own connection, never the issue's transaction: the grant outlives a rollback.
    saveAllocationGrant: async (grant, at) => {
      await this.prisma.allocationGrant.createMany({ data: [{ ...grant, createdAt: at }], skipDuplicates: true });
      return this.prisma.allocationGrant.findUniqueOrThrow({ where: { organizationId_requestKey: { organizationId: grant.organizationId, requestKey: grant.requestKey } } });
    },
    // MUT-1952: the same, for a held issue: this.prisma is its own connection, so the hold outlives the issue's rollback.
    saveAllocationHold: async (hold, at) => {
      const { entry, ...fields } = hold;
      await this.prisma.allocationHold.createMany({ data: [{ ...fields, entryKind: entry?.kind ?? null, entryId: entry?.id ?? null, shareOf: entry?.shareOf ?? null, status: 'HELD', createdAt: at }], skipDuplicates: true });
      return toAllocationHold(await this.prisma.allocationHold.findUniqueOrThrow({ where: { organizationId_requestKey: { organizationId: hold.organizationId, requestKey: hold.requestKey } } }));
    },
    allocationHold: async (organizationId, requestKey) => {
      const row = await this.prisma.allocationHold.findUnique({ where: { organizationId_requestKey: { organizationId, requestKey } } });
      return row ? toAllocationHold(row) : null;
    },
    allocationHolds: async (organizationId, statuses, limit) =>
      (await this.prisma.allocationHold.findMany({ where: { organizationId, status: { in: [...statuses] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toAllocationHold),
    allocationHoldsAcross: async (organizationIds, statuses, limit) =>
      organizationIds.length === 0
        ? []
        : (await this.prisma.allocationHold.findMany({ where: { organizationId: { in: [...organizationIds] }, status: { in: [...statuses] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toAllocationHold),
    openHoldsForEntries: async (organizationId, entryIds) =>
      entryIds.length === 0 ? [] : (await this.prisma.allocationHold.findMany({ where: { organizationId, entryId: { in: [...entryIds] }, status: { in: [...OPEN_ALLOCATION_HOLD_STATUSES] } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(toAllocationHold),
    decideAllocationHold: async ({ organizationId, requestKey, from, to, decision, at }) => {
      const changed = await this.prisma.allocationHold.updateMany({ where: { organizationId, requestKey, status: { in: [...from] } }, data: { status: to, ...(decision ? { decidedByUserId: decision.byUserId, decidedVia: decision.via, decidedAt: at } : {}) } });
      if (changed.count === 0) return null;
      return toAllocationHold(await this.prisma.allocationHold.findUniqueOrThrow({ where: { organizationId_requestKey: { organizationId, requestKey } } }));
    },
    orphanedAllocationGrants: (before, limit) =>
      this.prisma.$queryRaw<AllocationGrantRecord[]>`SELECT g."id"::text AS "id", g."organizationId"::text AS "organizationId", g."requestKey", g."invoiceId", g."docType", g."documentNumber", g."number", g."createdAt"
        FROM "allocation_grants" g
        WHERE g."createdAt" < ${before} AND NOT EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = g."organizationId" AND d."requestKey" = g."requestKey")
        ORDER BY g."createdAt", g."id" LIMIT ${limit}`,
    getById: async (organizationId, id) => {
      const row = await this.prisma.issuedDocument.findFirst({ where: { id, organizationId } });
      return row ? withLines(this.prisma, row) : null;
    },
    lastOrderRef: async (organizationId, customerId) => {
      const row = await this.prisma.issuedDocument.findFirst({
        where: { organizationId, customerId, customerOrderRef: { not: null }, docType: { not: 'CREDIT_NOTE' } },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        select: { customerOrderRef: true },
      });
      return row?.customerOrderRef ?? null;
    },
    dueHistory: async (organizationId, customerId, limit) => {
      const rows = await this.prisma.issuedDocument.findMany({
        where: { organizationId, docType: { in: ['TAX_INVOICE', 'PAYMENT_REQUEST'] }, ...(customerId ? { customerId } : {}) },
        orderBy: [{ issuedAt: 'desc' }, { id: 'desc' }],
        take: limit,
        select: { documentDate: true, dueDate: true, receivableId: true },
      });
      const ids = rows.filter((r) => r.dueDate === null && r.receivableId !== null).map((r) => r.receivableId as string);
      const owed = ids.length ? await this.prisma.receivable.findMany({ where: { organizationId, id: { in: ids } }, select: { id: true, dueDate: true } }) : [];
      const dueOf = new Map(owed.map((r) => [r.id, r.dueDate]));
      return rows.map((r) => ({ documentDate: r.documentDate, dueDate: r.dueDate, receivableDueDate: r.receivableId ? (dueOf.get(r.receivableId) ?? null) : null }));
    },
    openingTypeHistory: async (organizationId, customerId, limit) =>
      this.prisma.$queryRaw<Array<{ docType: IssuedDocType }>>`SELECT d."docType"::text AS "docType" FROM "issued_documents" d
        WHERE d."organizationId" = ${organizationId}::uuid
          ${customerId === null ? Prisma.empty : Prisma.sql`AND d."customerId" = ${customerId}::uuid`}
          AND d."docType" <> 'CREDIT_NOTE' AND d."originalId" IS NULL
          AND NOT EXISTS (SELECT 1 FROM "quote_conversions" q WHERE q."documentId" = d."id")
          AND NOT EXISTS (SELECT 1 FROM "issued_document_cancellations" x WHERE x."documentId" = d."id")
        ORDER BY d."issuedAt" DESC, d."id" DESC LIMIT ${limit}`,
    moneyDocumentOn: async (organizationId, paymentId, shareOf) => {
      // MUT-1481: a payment on a later line of a document is that document's too (never a lump sum's share).
      const viaLines = shareOf === undefined ? (await this.prisma.issuedDocumentPaymentLine.findMany({ where: { organizationId, paymentId }, select: { documentId: true } })).map((l) => l.documentId) : [];
      return this.prisma.issuedDocument.findFirst({
        where: {
          organizationId,
          docType: { in: ['RECEIPT', 'TAX_INVOICE_RECEIPT'] },
          OR: [{ paymentId, ...(shareOf === undefined ? {} : { shareReceivableId: shareOf }) }, ...(viaLines.length ? [{ id: { in: viaLines } }] : [])],
        },
        select: { id: true, docType: true, number: true },
        orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
      });
    },
    linkedDocuments: (organizationId, links) => linkedDocumentsOf(this.prisma, organizationId, links),
    documentedReceivables: (organizationId, receivableIds) => documentedReceivablesOf(this.prisma, organizationId, receivableIds),
    invoiceDocumentOn: (organizationId, receivableId) =>
      this.prisma.issuedDocument.findFirst({
        where: { organizationId, receivableId, docType: { notIn: ['CREDIT_NOTE', 'PAYMENT_REQUEST'] } },
        select: { id: true, docType: true, number: true },
        orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
      }),
    list: (organizationId, filter, page) => this.issuedList(organizationId, filter, page),
    searchAcross: (organizationIds, search, limit) => this.issuedSearchAcross(organizationIds, search, limit),
    paidByOf: async (organizationId, documents) => {
      const bills = documents.filter((d) => (BILL_DOC_TYPES as readonly string[]).includes(d.docType));
      const owedIds = [...new Set(bills.flatMap((d) => (d.receivableId ? [d.receivableId] : [])))];
      const allocations = owedIds.length ? await this.prisma.paymentAllocation.findMany({ where: { organizationId, receivableId: { in: owedIds }, releasedAt: null }, select: { paymentId: true, receivableId: true } }) : [];
      const paymentIds = [...new Set(allocations.map((a) => a.paymentId))];
      const viaLines = paymentIds.length ? await this.prisma.issuedDocumentPaymentLine.findMany({ where: { organizationId, paymentId: { in: paymentIds } }, select: { documentId: true } }) : [];
      const or = [
        ...(bills.length ? [{ originalId: { in: bills.map((d) => d.id) } }] : []),
        ...(paymentIds.length ? [{ paymentId: { in: paymentIds } }] : []),
        ...(viaLines.length ? [{ id: { in: [...new Set(viaLines.map((l) => l.documentId))] } }] : []),
      ];
      const rows = or.length ? await this.prisma.issuedDocument.findMany({ where: { organizationId, docType: { in: [...MONEY_DOC_TYPES] }, OR: or }, select: { id: true, docType: true, number: true, documentDate: true, issuedAt: true, originalId: true, shareReceivableId: true, paymentId: true } }) : [];
      const lines = rows.length ? await this.prisma.issuedDocumentPaymentLine.findMany({ where: { organizationId, documentId: { in: rows.map((d) => d.id) }, paymentId: { not: null } }, select: { documentId: true, paymentId: true } }) : [];
      const candidates: MoneyDocument[] = rows.map((d) => ({ ...d, paymentIds: [...new Set([...(d.paymentId ? [d.paymentId] : []), ...lines.flatMap((l) => (l.documentId === d.id && l.paymentId ? [l.paymentId] : []))])] }));
      // Only the allocations to the listed bills' Owed matter here, so the payments' other Owed are left out.
      const owedOfPayment = new Map<string, string[]>();
      for (const a of allocations) owedOfPayment.set(a.paymentId, [...(owedOfPayment.get(a.paymentId) ?? []), a.receivableId]);
      return new Map(documents.map((d) => [d.id, paidByOf(d, candidates, owedOfPayment)]));
    },
    originalsOf: async (organizationId, documentIds) => {
      if (documentIds.length === 0) return new Map();
      const where = { organizationId, documentId: { in: [...documentIds] } };
      const [kept, undelivered] = await Promise.all([
        this.prisma.issuedDocumentOriginal.findMany({ where, select: { documentId: true, copyIndex: true, createdAt: true } }),
        this.prisma.issuedDocumentOriginalUndelivered.findMany({ where, select: { documentId: true } }),
      ]);
      const owed = new Set(undelivered.map((r) => r.documentId));
      return new Map(kept.map((r) => [r.documentId, { copyIndex: r.copyIndex, createdAt: r.createdAt, undelivered: owed.has(r.documentId) }]));
    },
    markOriginalsUndelivered: async (organizationId, documentIds, at) => {
      const kept = await this.prisma.issuedDocumentOriginal.findMany({ where: { organizationId, documentId: { in: [...documentIds] } }, select: { documentId: true } });
      if (kept.length > 0) await this.prisma.issuedDocumentOriginalUndelivered.createMany({ data: kept.map((r) => ({ documentId: r.documentId, organizationId, at })), skipDuplicates: true });
    },
    copyMarkOf: async (organizationId, documentId, copyIndex) =>
      ((await this.prisma.issuedDocumentCopy.findFirst({ where: { organizationId, documentId, copyIndex }, select: { mark: true } }))?.mark as CopyKind | null | undefined) ?? null,
    allocationCandidates: async (organizationId, { docTypes, minNetMinor, ids }) => {
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT d."id" FROM "issued_documents" d
        WHERE d."organizationId" = ${organizationId}::uuid AND d."docType"::text IN (${Prisma.join([...docTypes])})
          AND d."allocationNumber" IS NULL AND d."vatMinor" > 0 AND COALESCE(d."netBaseMinor", d."netMinor") >= ${minNetMinor}
          ${ids ? (ids.length > 0 ? Prisma.sql`AND d."id"::text IN (${Prisma.join([...ids])})` : Prisma.sql`AND FALSE`) : Prisma.empty}
          AND NOT EXISTS (SELECT 1 FROM "issued_document_clearances" c WHERE c."documentId" = d."id")
        ORDER BY d."documentDate" DESC, d."number" DESC, d."id" DESC`;
      const documents = await Promise.all(rows.map((r) => this.issuing.getById(organizationId, r.id)));
      return documents.filter((d): d is IssuedDocumentRecord => d !== null);
    },
    recordClearance: async (organizationId, documentId, clearance, at) => {
      if (!(await this.prisma.issuedDocument.findFirst({ where: { id: documentId, organizationId }, select: { id: true } }))) return null;
      // INSERT-only, unique per document and kind: the first one stays.
      const made = await this.prisma.issuedDocumentClearance.createMany({ data: [{ organizationId, documentId, ...clearance, createdAt: at }], skipDuplicates: true });
      const kept = await this.prisma.issuedDocumentClearance.findFirstOrThrow({ where: { organizationId, documentId, kind: clearance.kind } });
      return { reference: kept.reference, created: made.count === 1 };
    },
    clearanceReferences: async (organizationId, documentIds, kind) =>
      new Map((await this.prisma.issuedDocumentClearance.findMany({ where: { organizationId, kind, documentId: { in: [...documentIds] } }, select: { documentId: true, reference: true } })).map((r) => [r.documentId, r.reference])),
    recordCopy: (organizationId, documentId, copy, at) =>
      this.prisma.$transaction(async (tx) => {
        // A row lock, not an UPDATE: the immutability trigger never fires, and concurrent copies queue here.
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "issued_documents" WHERE "id" = ${documentId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        if (locked.length === 0) return null;
        // MUT-640: the same request key gets the same copy back (under the lock, so a racing retry waits for it).
        // Review fix 6: only the same person's retry within a day; a reused key otherwise produces a new copy, never a
        // second original.
        let requestKey = copy.requestKey ?? null;
        if (requestKey) {
          const again = await tx.issuedDocumentCopy.findFirst({ where: { documentId, requestKey }, select: { copyIndex: true, producedByUserId: true, producedAt: true } });
          if (again && again.producedByUserId === copy.producedByUserId && at.getTime() - again.producedAt.getTime() <= COPY_REPLAY_MS) return { copyIndex: again.copyIndex };
          if (again) requestKey = null;
        }
        const copyIndex = await tx.issuedDocumentCopy.count({ where: { documentId } });
        await tx.issuedDocumentCopy.create({ data: { documentId, copyIndex, organizationId, producedAt: at, producedByUserId: copy.producedByUserId, channel: copy.channel, requestKey, mark: !copy.keepOwed && (await claimOriginal(tx, organizationId, documentId)) ? 'ORIGINAL' : (copy.mark ?? null) } });
        return { copyIndex };
      }),
    recordSend: (organizationId, documentId, send, at) =>
      this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "issued_documents" WHERE "id" = ${documentId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        if (locked.length === 0) return null;
        let requestKey = send.requestKey;
        if (requestKey) {
          const again = await tx.issuedDocumentCopy.findFirst({ where: { documentId, requestKey }, select: { copyIndex: true, producedByUserId: true, producedAt: true, consentId: true } });
          if (again && again.producedByUserId === send.producedByUserId && at.getTime() - again.producedAt.getTime() <= COPY_REPLAY_MS) return { kind: 'recorded' as const, copyIndex: again.copyIndex, consentId: again.consentId ?? '', replayed: true };
          if (again) requestKey = null;
        }
        let covering = await latestConsentIn(tx, organizationId, send.contactKind, send.recipient);
        if (covering?.state !== 'GIVEN') covering = null;
        if (!covering && send.consent) covering = (await recordConsentIn(tx, organizationId, send.consent, at)).record;
        if (!covering) return { kind: 'consent_required' as const };
        const copyIndex = await tx.issuedDocumentCopy.count({ where: { documentId } });
        await tx.issuedDocumentCopy.create({ data: { mark: (await claimOriginal(tx, organizationId, documentId)) ? 'ORIGINAL' : null, documentId, copyIndex, organizationId, producedAt: at, producedByUserId: send.producedByUserId, channel: 'SEND', requestKey, recipient: send.recipient, consentId: covering.id } });
        return { kind: 'recorded' as const, copyIndex, consentId: covering.id, replayed: false };
      }),
    deliveryOf: async (organizationId, documentId, copyIndex) => {
      const row = await this.prisma.issuedDocumentDelivery.findFirst({ where: { documentId, copyIndex, organizationId } });
      return row ? toDelivery(row) : null;
    },
    saveDelivery: async (organizationId, documentId, copyIndex, patch, at) =>
      toDelivery(
        await this.prisma.issuedDocumentDelivery.upsert({
          where: { documentId_copyIndex: { documentId, copyIndex } },
          create: { documentId, copyIndex, organizationId, state: patch.state, providerMessageId: patch.providerMessageId ?? null, updatedAt: at },
          update: { state: patch.state, ...(patch.providerMessageId !== undefined ? { providerMessageId: patch.providerMessageId } : {}), ...(patch.retry ? { attempts: { increment: 1 } } : {}), updatedAt: at },
        }),
      ),
    applyDeliveryEvent: async (providerMessageId, state, at) => {
      const found = await this.prisma.issuedDocumentDelivery.count({ where: { providerMessageId } });
      if (found === 0) return false;
      await this.prisma.issuedDocumentDelivery.updateMany({ where: { providerMessageId, ...(state === 'DELIVERED' ? { state: { in: ['PENDING', 'SENT'] } } : {}) }, data: { state, updatedAt: at } });
      return true;
    },
    recordConsent: (organizationId, input, at) => recordConsentIn(this.prisma, organizationId, input, at),
    latestConsent: (organizationId, contactKind, contact) => latestConsentIn(this.prisma, organizationId, contactKind, contact),
    consentHistory: async (organizationId, filter) =>
      (await this.prisma.digitalDocumentConsent.findMany({ where: { organizationId, ...('customerId' in filter ? { customerId: filter.customerId } : { contactKind: filter.contactKind, contact: filter.contact }) }, orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }] })).map(toConsent),
    copiesOf: async (organizationId, documentIds) => {
      const out = new Map<string, DeliveryCopy[]>();
      if (documentIds.length === 0) return out;
      // MUT-1641: copyIndex breaks a tie at one instant (deliveryOf's latest), as the view's ORDER BY does.
      const rows = await this.prisma.issuedDocumentCopy.findMany({ where: { organizationId, documentId: { in: [...documentIds] } }, select: { documentId: true, copyIndex: true, channel: true, producedAt: true, recipient: true }, orderBy: [{ producedAt: 'asc' }, { copyIndex: 'asc' }] });
      const deliveries = await this.prisma.issuedDocumentDelivery.findMany({ where: { organizationId, documentId: { in: [...documentIds] } }, select: { documentId: true, copyIndex: true, state: true } });
      const stateOf = new Map(deliveries.map((d) => [`${d.documentId}:${d.copyIndex}`, d.state]));
      for (const r of rows) out.set(r.documentId, [...(out.get(r.documentId) ?? []), { channel: r.channel, producedAt: r.producedAt, recipient: r.recipient, deliveryState: stateOf.get(`${r.documentId}:${r.copyIndex}`) ?? null }]);
      return out;
    },
    attachExternal: async (input, file) => {
      try {
        return await this.prisma.$transaction((tx) => attachExternalTx(tx, input, file));
      } catch (err) {
        // Two attaches raced past the read: the partial unique index (whole rows) lets one through.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        const winner = await this.prisma.externalInvoice.findFirst({ where: { organizationId: input.organizationId, entryKind: input.entryKind, entryId: input.entryId, removedAt: null, part: false } });
        if (!winner) throw err;
        return { kind: 'exists', record: toExternal(winner) };
      }
    },
    liveExternal: async (organizationId, entryKind, entryIds) =>
      entryIds.length === 0 ? [] : (await this.prisma.externalInvoice.findMany({ where: { organizationId, entryKind, entryId: { in: [...entryIds] }, removedAt: null } })).map(toExternal),
    listExternalBetween: async (organizationId, from, to, limit) =>
      (await this.prisma.externalInvoice.findMany({ where: { organizationId, removedAt: null, documentDate: { gte: from, lte: to } }, orderBy: [{ documentDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toExternal),
    getExternal: async (organizationId, id) => {
      const row = await this.prisma.externalInvoice.findFirst({ where: { id, organizationId } });
      return row ? toExternal(row) : null;
    },
    removeExternal: async (organizationId, id, at) => {
      return this.prisma.$transaction(async (tx) => {
        const { count } = await tx.externalInvoice.updateMany({ where: { id, organizationId, removedAt: null }, data: { removedAt: at } });
        if (count === 0) return null;
        const removed = await tx.externalInvoice.findUniqueOrThrow({ where: { id } });
        // MUT-507 review: the file's row lock before counting, so two removals of its two links at once queue and the
        // second sees the first's (READ COMMITTED reads again after the wait): the last one out deletes the file.
        await tx.$queryRaw`SELECT "id" FROM "attachments" WHERE "id" = ${removed.attachmentId}::uuid FOR UPDATE`;
        // MUT-507: the file stays while another live link points at it (a paid Owed's OWED and RECEIVED share one).
        const shared = await tx.externalInvoice.count({ where: { organizationId, attachmentId: removed.attachmentId, removedAt: null } });
        if (shared === 0) await tx.attachment.updateMany({ where: { id: removed.attachmentId, organizationId, deletedAt: null }, data: { deletedAt: at } });
        return toExternal(removed);
      });
    },
    dueInputs: async (organizationId) => {
      // MUT-2844: two steps, each read at once. Every step waits its turn on the pool, so a third one is felt under load.
      const [issuer, preferences, payments, organization, billed] = await Promise.all([
        this.prisma.issuerDetails.findUnique({ where: { organizationId }, select: { dealerType: true, defaultDocumentsPreference: true } }),
        preferencesOf(this.prisma, organizationId),
        this.prisma.$queryRaw<DuePaymentRow[]>`
          SELECT p."id", p."number", p."customerId", p."origin"::text AS "origin", p."status"::text AS "status", p."currency", p."amountMinor", p."receivedOn",
                 p."notForInvoice", p."receiptNumber", p."privateSale", p."allocatedMinor", p."projectId",
                 (SELECT c."name" FROM "customers" c WHERE c."id" = p."customerId") AS "customerName",
                 EXISTS (SELECT 1 FROM "external_invoices" x WHERE x."organizationId" = p."organizationId" AND x."entryKind" = 'RECEIVED' AND x."entryId" = p."id" AND x."removedAt" IS NULL) AS "externalInvoice"
          FROM "payments" p
          WHERE p."organizationId" = ${organizationId}::uuid AND p."status" = 'POSTED' AND p."origin" <> 'ISSUED_DOCUMENT'
            AND NOT EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = p."organizationId" AND d."paymentId" = p."id" AND d."shareReceivableId" IS NULL)
            AND (p."replacesPaymentId" IS NULL OR NOT EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = p."organizationId" AND d."paymentId" = p."replacesPaymentId" AND d."shareReceivableId" IS NULL))
            -- MUT-2390: a later payment line's payment (MUT-1481), or the one that corrects it, is that document's too, as incomeContext reads it.
            AND NOT EXISTS (SELECT 1 FROM "issued_document_payment_lines" l WHERE l."organizationId" = p."organizationId" AND l."paymentId" IN (p."id", p."replacesPaymentId") AND l."index" > 0)
          ORDER BY p."createdAt", p."id"`,
        // MUT-1296: the switch rides along; documentsDue answers nothing while it is on.
        this.prisma.organization.findUnique({ where: { id: organizationId }, select: { issuesInvoicesElsewhere: true } }),
        requestInvoicesOf(this.prisma, organizationId),
      ]);
      const paymentIds = payments.map((p) => p.id);
      const [allocations, shares, receivables] = await Promise.all([
        liveAllocationsOf(this.prisma, organizationId, paymentIds),
        documentedSharesOf(this.prisma, organizationId, paymentIds),
        this.prisma.$queryRaw<DueReceivableRow[]>`
        SELECT r."id", r."number", r."customerId", r."origin"::text AS "origin", r."currency", r."grossMinor", r."paidMinor", r."creditedMinor", r."postingDate", r."notForInvoice", r."writtenOffMinor", r."dueDate", r."title", r."projectId",
               (SELECT c."name" FROM "customers" c WHERE c."id" = r."customerId") AS "customerName",
               (r."deletedAt" IS NOT NULL) AS "deleted",
               EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = r."organizationId" AND d."receivableId" = r."id" AND d."docType" IN ('TAX_INVOICE', 'TAX_INVOICE_RECEIPT')) AS "documented",
               (SELECT d."id"::text FROM "issued_documents" d WHERE d."organizationId" = r."organizationId" AND d."receivableId" = r."id" AND d."docType" = 'TAX_INVOICE' ORDER BY d."issuedAt", d."id" LIMIT 1) AS "taxInvoiceId",
               (SELECT d."id"::text FROM "issued_documents" d WHERE d."organizationId" = r."organizationId" AND d."receivableId" = r."id" AND d."docType" = 'PAYMENT_REQUEST'
                  AND NOT EXISTS (SELECT 1 FROM "issued_document_cancellations" c WHERE c."documentId" = d."id") ORDER BY d."issuedAt", d."id" LIMIT 1) AS "paymentRequestId",
               EXISTS (SELECT 1 FROM "external_invoices" x WHERE x."organizationId" = r."organizationId" AND x."entryKind" = 'OWED' AND x."entryId" = r."id" AND x."removedAt" IS NULL) AS "externalInvoice"
        FROM "receivables" r
        WHERE r."organizationId" = ${organizationId}::uuid AND r."deletedAt" IS NULL AND (
          -- The Owed entries those payments' live allocations reach.
          r."id" IN (SELECT a."receivableId" FROM "payment_allocations" a WHERE a."organizationId" = ${organizationId}::uuid AND a."releasedAt" IS NULL AND a."paymentId" = ANY(${paymentIds}::uuid[]))
          OR (r."origin" <> 'ISSUED_DOCUMENT' AND NOT EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = r."organizationId" AND d."receivableId" = r."id" AND d."docType" IN ('TAX_INVOICE', 'TAX_INVOICE_RECEIPT')))
          OR (r."status" = 'OPEN' AND EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = r."organizationId" AND d."receivableId" = r."id" AND d."docType" = 'TAX_INVOICE'))
        )
        ORDER BY r."createdAt", r."id"`,
      ]);
      return {
        dealerType: issuer?.dealerType ?? null,
        defaultPreference: issuer?.defaultDocumentsPreference ?? DEFAULT_DOCUMENTS_PREFERENCE,
        preferences,
        receivables: receivables.map((r) => ({ ...r, origin: r.origin as DueReceivableInput['origin'], documented: r.documented || billed.has(r.id), taxInvoiceId: r.taxInvoiceId ?? billed.get(r.id) ?? null })),
        payments: payments.map((p) => ({ ...p, origin: p.origin as DuePaymentInput['origin'], status: p.status as DuePaymentInput['status'], documented: false, documentedShares: shares.get(p.id) ?? [], allocations: allocations.get(p.id) ?? [] })),
        issuesElsewhere: organization?.issuesInvoicesElsewhere === true,
      };
    },
    incomeContext: async (organizationId, paymentIds) => {
      const rows = await this.prisma.payment.findMany({ where: { organizationId, id: { in: [...paymentIds] } }, select: { id: true, replacesPaymentId: true } });
      const ids = rows.map((r) => r.id);
      const linkedTo = [...ids, ...rows.flatMap((r) => (r.replacesPaymentId ? [r.replacesPaymentId] : []))];
      const [docs, lineDocs, externals, allocations, issuer, preferences] = await Promise.all([
        this.prisma.issuedDocument.findMany({ where: { organizationId, paymentId: { in: linkedTo } }, select: { paymentId: true, shareReceivableId: true } }),
        // MUT-1481: a payment on a later line of a document is documented too (line 0 is the document's own paymentId).
        this.prisma.issuedDocumentPaymentLine.findMany({ where: { organizationId, paymentId: { in: linkedTo }, index: { gt: 0 } }, select: { paymentId: true } }),
        this.prisma.externalInvoice.findMany({ where: { organizationId, entryKind: 'RECEIVED', entryId: { in: ids }, removedAt: null }, select: { entryId: true } }),
        liveAllocationsOf(this.prisma, organizationId, ids),
        this.prisma.issuerDetails.findUnique({ where: { organizationId }, select: { defaultDocumentsPreference: true } }),
        preferencesOf(this.prisma, organizationId),
      ]);
      // MUT-85 (ADR-372): a lump sum's per-entry documents are its shares', not the whole payment's.
      const documented = new Set([...docs.filter((d) => d.shareReceivableId === null).map((d) => d.paymentId), ...lineDocs.map((l) => l.paymentId)]);
      const sharesOf = (id: string) => docs.flatMap((d) => (d.paymentId === id && d.shareReceivableId ? [d.shareReceivableId] : []));
      const attached = new Set(externals.map((x) => x.entryId));
      const reached = [...new Set([...allocations.values()].flat().map((a) => a.receivableId))];
      const receivableRows = await this.prisma.receivable.findMany({ where: { organizationId, id: { in: reached } }, select: { id: true, customerId: true, notForInvoice: true } });
      return {
        defaultPreference: issuer?.defaultDocumentsPreference ?? DEFAULT_DOCUMENTS_PREFERENCE,
        preferences,
        receivables: new Map(receivableRows.map((r) => [r.id, { customerId: r.customerId, notForInvoice: r.notForInvoice }])),
        payments: new Map(rows.map((r) => [r.id, { documented: documented.has(r.id) || (!!r.replacesPaymentId && documented.has(r.replacesPaymentId)), externalInvoice: attached.has(r.id), allocations: allocations.get(r.id) ?? [], documentedShares: sharesOf(r.id) }])),
      };
    },
    setNotForInvoice: async (organizationId, items, value, at) =>
      this.prisma.$transaction(async (tx): Promise<NotForInvoiceResult> => {
        const found: Array<{ item: NotForInvoiceItem; notForInvoice: boolean }> = [];
        for (const item of items) {
          const table = item.kind === 'receivable' ? Prisma.sql`"receivables"` : Prisma.sql`"payments"`;
          const live = item.kind === 'receivable' ? Prisma.sql`"deletedAt" IS NULL` : Prisma.sql`"status" = 'POSTED'`;
          const rows = await tx.$queryRaw<Array<{ version: number; notForInvoice: boolean }>>`SELECT "version", "notForInvoice" FROM ${table} WHERE "id" = ${item.id}::uuid AND "organizationId" = ${organizationId}::uuid AND ${live} FOR UPDATE`;
          const row = rows[0];
          if (!row) return { kind: 'not_found', item };
          // Already at `value`: a retry after a lost answer succeeds whatever version it read.
          if (item.expectedVersion !== undefined && row.version !== item.expectedVersion && row.notForInvoice !== value) return { kind: 'stale', item, version: row.version };
          if (value && (await hasTaxDocumentTx(tx, organizationId, item))) return { kind: 'has_tax_document', item };
          found.push({ item, notForInvoice: row.notForInvoice });
        }
        const change = found.filter((f) => f.notForInvoice !== value);
        const ids = (kind: NotForInvoiceItem['kind'], list: typeof found) => list.filter((f) => f.item.kind === kind).map((f) => f.item.id);
        if (ids('receivable', change).length) await tx.receivable.updateMany({ where: { organizationId, id: { in: ids('receivable', change) } }, data: { notForInvoice: value, version: { increment: 1 } } });
        if (ids('payment', change).length) await tx.payment.updateMany({ where: { organizationId, id: { in: ids('payment', change) } }, data: { notForInvoice: value, version: { increment: 1 }, updatedAt: at } });
        const [receivables, payments] = await Promise.all([
          tx.receivable.findMany({ where: { organizationId, id: { in: ids('receivable', found) } } }),
          tx.payment.findMany({ where: { organizationId, id: { in: ids('payment', found) } } }),
        ]);
        return { kind: 'done', changed: change.length, receivables, payments };
      }),
    getOriginalPdf: async (organizationId, documentId) => {
      const row = await this.prisma.issuedDocumentOriginal.findFirst({ where: { documentId, organizationId } });
      return row ? { ...row, bytes: new Uint8Array(row.bytes) } : null;
    },
    originalCopyIndex: async (organizationId, documentId) =>
      (await this.prisma.issuedDocumentOriginal.findFirst({ where: { documentId, organizationId }, select: { copyIndex: true } }))?.copyIndex ?? null,
    keepOriginalPdf: async (organizationId, documentId, pdf, at) => {
      if (!(await this.prisma.issuedDocument.findFirst({ where: { id: documentId, organizationId }, select: { id: true } }))) return null;
      // INSERT-only: the first original kept wins; a racing twin's insert conflicts and gets the winner's back.
      await this.prisma.issuedDocumentOriginal.createMany({ data: [{ documentId, organizationId, copyIndex: pdf.copyIndex, bytes: Buffer.from(pdf.bytes), sha256: pdf.sha256, createdAt: at }], skipDuplicates: true });
      return this.issuing.getOriginalPdf(organizationId, documentId);
    },
    countInRange: (organizationId, from, to, issuedBy) => this.prisma.issuedDocument.count({ where: { organizationId, docType: { notIn: [...NO_MONEY_DOC_TYPES] }, documentDate: { gte: from, lte: to }, issuedAt: { lte: issuedBy } } }),
    inRange: async (organizationId, from, to) => {
      const rows = await this.prisma.issuedDocument.findMany({
        where: { organizationId, documentDate: { gte: from, lte: to } },
        orderBy: [{ docType: 'asc' }, { number: 'asc' }],
      });
      return (await issuedRecordsOf(this.prisma, organizationId, rows)).sort((x, y) => DOC_TYPE_RANK[x.docType] - DOC_TYPE_RANK[y.docType] || x.number - y.number);
    },
    inRangePage: async (organizationId, q) => {
      const { after } = q;
      const keyset: Prisma.IssuedDocumentWhereInput = !after
        ? {}
        : q.by === 'number'
          ? { number: { gt: after.number } }
          : { OR: [{ documentDate: { gt: after.documentDate } }, { documentDate: after.documentDate, number: { gt: after.number } }] };
      const rows = await this.prisma.issuedDocument.findMany({
        where: { organizationId, docType: q.docType, documentDate: { gte: q.from, lte: q.to }, ...keyset },
        orderBy: q.by === 'date' ? [{ documentDate: 'asc' }, { number: 'asc' }] : [{ number: 'asc' }],
        take: q.limit,
      });
      return issuedRecordsOf(this.prisma, organizationId, rows);
    },
    gaps: async (organizationId) => {
      const [counters, numbers] = await Promise.all([
        this.prisma.issuedDocumentCounter.findMany({ where: { organizationId }, orderBy: { docType: 'asc' } }),
        this.prisma.issuedDocument.findMany({ where: { organizationId }, select: { docType: true, number: true } }),
      ]);
      return counters.map((c) => numberGaps(c, numbers.filter((n) => n.docType === c.docType).map((n) => n.number)));
    },
    quoteRoundsOf: async (organizationId, quoteIds) => {
      const out = new Map<string, QuoteRoundRow[]>();
      if (quoteIds.length === 0) return out;
      const asked = await this.prisma.issuedDocument.findMany({ where: { organizationId, id: { in: [...quoteIds] }, docType: 'QUOTE' }, select: { id: true, quoteRootId: true } });
      const roots = [...new Set(asked.map((q) => q.quoteRootId ?? q.id))];
      if (roots.length === 0) return out;
      const rows = await this.prisma.issuedDocument.findMany({
        where: { organizationId, docType: 'QUOTE', OR: [{ id: { in: roots } }, { quoteRootId: { in: roots } }] },
        select: { id: true, number: true, documentDate: true, issuedAt: true, currency: true, grossMinor: true, quoteRootId: true, quoteRound: true },
      });
      const chains = new Map<string, QuoteRoundRow[]>();
      for (const { quoteRootId, quoteRound, ...row } of rows) chains.set(quoteRootId ?? row.id, [...(chains.get(quoteRootId ?? row.id) ?? []), { ...row, round: quoteRound ?? 1 }]);
      for (const chain of chains.values()) chain.sort((x, y) => x.round - y.round);
      for (const q of asked) out.set(q.id, chains.get(q.quoteRootId ?? q.id)!);
      return out;
    },
    quotePlace: async (organizationId, filter, page) => {
      const ids = await this.prisma.$queryRaw<Array<{ documentId: string; issuedAt: Date; documentDate: string; currency: string; grossMinor: bigint }>>`
        SELECT s."documentId", s."issuedAt", s."documentDate", s."currency", d."grossMinor"
        FROM "issued_document_states" s JOIN "issued_documents" d ON d."id" = s."documentId"
        WHERE ${quotePlaceWhere(organizationId, filter)}
          ${filter.state ? Prisma.sql`AND ${quotePlaceSql(filter.today)} = ${filter.state}` : Prisma.empty}
          ${page.cursor ? issuedCursorWhere('date_desc', page.cursor) : Prisma.empty}
        ORDER BY s."documentDate" DESC, s."issuedAt" DESC, s."documentId" DESC
        LIMIT ${page.limit + 1}`;
      return this.issuedPageOf(organizationId, ids, page.limit, 'date_desc');
    },
    quotePlaceCounts: async (organizationId, filter) => {
      const rows = await this.prisma.$queryRaw<Array<{ state: SentQuoteState; n: number }>>`
        SELECT ${quotePlaceSql(filter.today)} AS "state", COUNT(*)::int AS "n"
        FROM "issued_document_states" s JOIN "issued_documents" d ON d."id" = s."documentId"
        WHERE ${quotePlaceWhere(organizationId, filter)} GROUP BY 1`;
      const counts: Record<SentQuoteState, number> = { with_customer: 0, changes_asked: 0, confirmed: 0, closed: 0 };
      for (const r of rows) counts[r.state] = r.n;
      return counts;
    },
    putPaymentOnInvoice: (organizationId, on, at) =>
      this.prisma.$transaction(async (tx): Promise<PutPaymentOnInvoiceResult> => {
        await lockOpenPeriod(tx, organizationId, await vatMonthsMovedTx(tx, organizationId, on, null));
        await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${on.paymentId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        const payment = await tx.payment.findFirst({ where: { id: on.paymentId, organizationId } });
        const owed = await tx.receivable.findFirst({ where: { id: on.receivableId, organizationId, deletedAt: null }, select: { customerId: true, currency: true } });
        if (!payment?.customerId || payment.customerId !== owed?.customerId || payment.currency !== owed.currency) return { kind: 'not_found' };
        if (payment.version !== on.expectedVersion) return { kind: 'stale' };
        const documents = await withCreditNotes((links) => linkedDocumentsOf(tx, organizationId, links), [payment.id]);
        if (samePaymentOf(payment, documents, on.documentId) !== 'PUT_ON_INVOICE') return { kind: 'not_usable' };
        const r = await lockReceivable(tx, on.receivableId);
        const owedMinor = r.status === 'OPEN' ? r.grossMinor - r.paidMinor - r.creditedMinor - r.writtenOffMinor : 0n;
        if (owedMinor <= 0n) return { kind: 'not_owed' };
        // MUT-2194: a request's invoice a credit note took back whole; its note is written under this Owed's lock too.
        const invoice = await tx.issuedDocument.findFirst({ where: { id: on.documentId, organizationId }, select: { docType: true, receivableId: true, shareReceivableId: true, grossMinor: true } });
        if (!invoice || (billsRequestShare(invoice) && ((await creditedByNotes(tx, organizationId, [on.documentId])).get(on.documentId) ?? 0n) >= invoice.grossMinor)) return { kind: 'not_owed' };
        const amountMinor = freeMinor(payment) < owedMinor ? freeMinor(payment) : owedMinor;
        await applyAllocations(tx, payment, [{ receivableId: r.id, amountMinor }], at, true, onInvoiceMark(on.documentId));
        return { kind: 'done', payment: await tx.payment.findUniqueOrThrow({ where: { id: payment.id } }), receivable: await tx.receivable.findUniqueOrThrow({ where: { id: r.id } }), amountMinor };
      }).catch((err: unknown) => {
        throw asLockConflict(err);
      }),
    takePaymentOffInvoice: (organizationId, on, at) =>
      this.prisma.$transaction(async (tx): Promise<TakePaymentOffInvoiceResult> => {
        const rowWith = (clientRequestKey: string, live: boolean) =>
          tx.paymentAllocation.findFirst({ where: { organizationId, paymentId: on.paymentId, receivableId: on.receivableId, clientRequestKey, ...(live ? { releasedAt: null } : {}), payment: { status: 'POSTED' } } });
        const put = await rowWith(onInvoiceMark(on.documentId), true);
        if (put) await lockOpenPeriod(tx, organizationId, await vatMonthsMovedTx(tx, organizationId, on, put.createdAt));
        await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${on.paymentId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        // A credit note releases rows under the Owed's lock, so the row is read once both are held.
        const owed = await tx.receivable.findFirst({ where: { id: on.receivableId, organizationId } });
        if (!owed) return { kind: 'not_found' };
        await lockReceivable(tx, owed.id);
        const row = await rowWith(onInvoiceMark(on.documentId), true);
        if (!row) {
          // Money of it still here in another row (a credit note split the one that was put): nothing was undone.
          const still = await tx.paymentAllocation.count({ where: { organizationId, paymentId: on.paymentId, receivableId: owed.id, releasedAt: null } });
          const undone = still === 0 ? await rowWith(undoneMark(on.documentId), false) : null;
          return undone ? { kind: 'done', changed: false, payment: await tx.payment.findUniqueOrThrow({ where: { id: on.paymentId } }), receivable: await tx.receivable.findUniqueOrThrow({ where: { id: owed.id } }), amountMinor: undone.amountMinor } : { kind: 'not_found' };
        }
        await tx.paymentAllocation.update({ where: { id: row.id }, data: { releasedAt: at, clientRequestKey: undoneMark(on.documentId) } });
        const payment = await tx.payment.update({ where: { id: row.paymentId }, data: { allocatedMinor: { decrement: row.amountMinor }, version: { increment: 1 }, updatedAt: at } });
        return { kind: 'done', changed: true, payment, receivable: await settleReceivable(tx, owed.id, { paidMinor: { decrement: row.amountMinor } }), amountMinor: row.amountMinor };
      }).catch((err: unknown) => {
        throw asLockConflict(err);
      }),
    cancelPaymentRequest: async (organizationId, documentId, cancel, at) =>
      this.prisma.$transaction(async (tx): Promise<CancelPaymentRequestResult> => {
        const replay = await tx.issuedDocumentCancellation.findFirst({ where: { organizationId, requestKey: cancel.requestKey } });
        if (replay) return replay.documentId === documentId ? { kind: 'cancelled', cancellation: replay, created: false } : { kind: 'not_found' };
        const d = await tx.issuedDocument.findFirst({ where: { id: documentId, organizationId }, select: { id: true, docType: true, receivableId: true, grossMinor: true, documentDate: true, validUntil: true } });
        if (!d) return { kind: 'not_found' };
        // MUT-2143 (ADR-639): a delivery note is cancelled the same way (no money, nothing refers to it yet).
        if (d.docType !== 'PAYMENT_REQUEST' && d.docType !== 'QUOTE' && d.docType !== 'DELIVERY_NOTE') return { kind: 'not_a_payment_request' };
        // R4: the request's Owed first, the order a 320 applying it takes. (FOR UPDATE on the document itself is refused
        // by its insert-only trigger's spirit; the Owed is the shared lock.) MUT-1975: a quote has no Owed; its own row is
        // the lock a conversion takes too (the triggers fire on UPDATE and DELETE only, so FOR UPDATE is allowed).
        if (d.receivableId) await lockReceivable(tx, d.receivableId);
        if (d.docType === 'QUOTE') await tx.$queryRaw`SELECT "id" FROM "issued_documents" WHERE "id" = ${documentId}::uuid FOR UPDATE`;
        const existing = await tx.issuedDocumentCancellation.findUnique({ where: { documentId } });
        if (existing) return { kind: 'already_cancelled', cancellation: existing };
        if (d.docType === 'QUOTE') {
          // MUT-2545: under the same lock a new round takes.
          if (await isReplacedTx(tx, documentId)) return { kind: 'quote_replaced' };
          const rows = (await quoteRowsOf(tx, organizationId, [documentId])).get(documentId);
          if (quoteFacts({ grossMinor: d.grossMinor, validUntil: d.validUntil ?? d.documentDate }, rows?.conversions ?? [], null, d.documentDate).status === 'CONVERTED') return { kind: 'quote_converted' };
        } else if (d.docType === 'PAYMENT_REQUEST' && blocksCancel(await referringDocumentsOf(tx, organizationId, [documentId]).then((m) => m.get(documentId) ?? []))) return { kind: 'has_documents' };
        const counter = await tx.$queryRaw<Array<{ taken: number }>>`
          INSERT INTO "issued_cancellation_counters" ("organizationId", "next") VALUES (${organizationId}::uuid, 2)
          ON CONFLICT ("organizationId") DO UPDATE SET "next" = "issued_cancellation_counters"."next" + 1
          RETURNING "next" - 1 AS "taken"`;
        const cancellation: IssuedDocumentCancellationRecord = await tx.issuedDocumentCancellation.create({
          data: { organizationId, documentId, number: Number(counter[0]!.taken), cancelledAt: at, reason: cancel.reason, createdByUserId: cancel.userId, requestKey: cancel.requestKey },
        });
        return { kind: 'cancelled', cancellation, created: true };
      }),
    counts: async (organizationId, filter, options) => {
      const notSent = options.withNotSent && options.notSent ? Prisma.sql`AND s."deliveryState" = 'NOT_SENT'` : Prisma.empty;
      const unpaid = Prisma.sql`s."settlement" IN ('OPEN', 'PARTLY_PAID')`;
      const quote = quoteStatusSql(options.today);
      const [row] = await this.prisma.$queryRaw<Array<Record<Exclude<keyof IssuedDocumentCounts, 'quotes'>, number> & Record<`q_${QuoteStateFilter}`, number>>>`
        SELECT COUNT(*)::int AS "all",
          (COUNT(*) FILTER (WHERE ${unpaid}))::int AS "unpaid",
          (COUNT(*) FILTER (WHERE ${unpaid} AND s."dueDate" < ${options.today}))::int AS "overdue",
          (COUNT(*) FILTER (WHERE s."settlement" = 'PAID'))::int AS "paid",
          (COUNT(*) FILTER (WHERE s."settlement" = 'CANCELLED'))::int AS "cancelled",
          (COUNT(*) FILTER (WHERE s."deliveryState" = 'NOT_SENT'))::int AS "notSent",
          (COUNT(*) FILTER (WHERE ${quote} = 'OPEN'))::int AS "q_open",
          (COUNT(*) FILTER (WHERE ${quote} = 'PARTLY_CONVERTED'))::int AS "q_partly",
          (COUNT(*) FILTER (WHERE ${quote} = 'CONVERTED'))::int AS "q_converted",
          (COUNT(*) FILTER (WHERE ${quote} = 'EXPIRED'))::int AS "q_expired",
          (COUNT(*) FILTER (WHERE ${quote} = 'CANCELLED'))::int AS "q_cancelled"
        FROM "issued_document_states" s JOIN "issued_documents" d ON d."id" = s."documentId"
        WHERE ${issuedStatesWhere(organizationId, filter)} ${notSent}`;
      const r = row!;
      return {
        all: r.all,
        unpaid: r.unpaid,
        overdue: r.overdue,
        paid: r.paid,
        cancelled: r.cancelled,
        notSent: options.withNotSent ? r.notSent : null,
        quotes: { open: r.q_open, partly: r.q_partly, converted: r.q_converted, expired: r.q_expired, cancelled: r.q_cancelled },
      };
    },
    months: async (organizationId, filter, options) => {
      const notSent = options.notSent ? Prisma.sql`AND s."deliveryState" = 'NOT_SENT'` : Prisma.empty;
      return this.prisma.$queryRaw<IssuedMonthCount[]>`
        SELECT LEFT(s."documentDate"::text, 7) AS "month", COUNT(*)::int AS "count"
        FROM "issued_document_states" s JOIN "issued_documents" d ON d."id" = s."documentId"
        WHERE ${issuedStatesWhere(organizationId, filter)} ${notSent}
        GROUP BY 1 ORDER BY 1 DESC`;
    },
    documentEvents: async (organizationId, documentId) => {
      const d = await this.prisma.issuedDocument.findFirst({ where: { id: documentId, organizationId }, select: { id: true, docType: true, number: true, issuedAt: true, createdByUserId: true, currency: true, receivableId: true } });
      if (!d) return null;
      const [copies, deliveries, allocations, related, cancellation, writeOffRows] = await Promise.all([
        this.prisma.issuedDocumentCopy.findMany({ where: { organizationId, documentId }, orderBy: { copyIndex: 'asc' } }),
        this.prisma.issuedDocumentDelivery.findMany({ where: { organizationId, documentId } }),
        d.receivableId && d.docType !== 'PAYMENT_REQUEST'
          ? this.prisma.paymentAllocation.findMany({ where: { organizationId, receivableId: d.receivableId }, include: { payment: { select: { createdByUserId: true, reversedAt: true } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
          : [],
        this.prisma.issuedDocument.findMany({ where: { organizationId, originalId: documentId }, select: { docType: true, number: true, grossMinor: true, issuedAt: true, createdByUserId: true }, orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }] }),
        this.prisma.issuedDocumentCancellation.findUnique({ where: { documentId } }),
        d.receivableId && d.docType !== 'PAYMENT_REQUEST'
          ? this.prisma.auditEvent.findMany({ where: { organizationId, entityType: 'receivable', entityId: d.receivableId, action: { in: [...WRITE_OFF_AUDIT_ACTIONS] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })
          : [],
      ]);
      const deliveryOfCopy = new Map(deliveries.map((x) => [x.copyIndex, x]));
      // MUT-1975: a quote's conversions; a converted document's quote.
      const conversions = d.docType === 'QUOTE' ? ((await quoteRowsOf(this.prisma, organizationId, [d.id])).get(d.id)?.conversions ?? []) : [];
      const from = d.docType === 'QUOTE' ? undefined : (await this.issuing.fromQuoteOf(organizationId, [d.id])).get(d.id);
      return documentEventsOf({
        conversions: conversions.map((x) => ({ at: x.createdAt, createdByUserId: x.createdByUserId, docType: x.docType, number: x.number, coversMinor: x.coversMinor })),
        fromQuote: from ? { at: from.conversion.createdAt, createdByUserId: from.conversion.createdByUserId, number: from.quoteNumber } : null,
        document: d,
        copies: copies.map((c) => {
          const delivery = deliveryOfCopy.get(c.copyIndex);
          return { copyIndex: c.copyIndex, channel: c.channel, producedAt: c.producedAt, producedByUserId: c.producedByUserId, mark: c.mark as CopyKind | null, recipient: c.recipient, delivery: delivery ? { state: delivery.state, updatedAt: delivery.updatedAt } : null };
        }),
        allocations: allocations.map((a) => ({ amountMinor: a.amountMinor, createdAt: a.createdAt, releasedAt: a.releasedAt, paymentCreatedByUserId: a.payment.createdByUserId, paymentReversedAt: a.payment.reversedAt })),
        writeOffs: writeOffRows.flatMap((r) => writeOffOfAudit(r, d.currency as Currency) ?? []),
        referring: d.docType === 'PAYMENT_REQUEST' ? related.filter((r) => referringToRequest(r.docType)) : [],
        creditNotes: related.filter((r) => r.docType === 'CREDIT_NOTE'),
        cancellation: cancellation && cancellation.organizationId === organizationId ? cancellation : null,
      });
    },
    quoteRows: async (organizationId, documentIds) => quoteRowsOf(this.prisma, organizationId, documentIds),
    fromQuoteOf: async (organizationId, documentIds) => {
      const out = new Map<string, FromQuoteView>();
      if (documentIds.length === 0) return out;
      const rows = await this.prisma.quoteConversion.findMany({ where: { organizationId, documentId: { in: [...documentIds] } } });
      if (rows.length === 0) return out;
      const quotes = await this.prisma.issuedDocument.findMany({ where: { organizationId, id: { in: rows.map((r) => r.quoteId) } }, select: { id: true, number: true } });
      const numberOf = new Map(quotes.map((q) => [q.id, q.number]));
      for (const r of rows) out.set(r.documentId, { conversion: toQuoteConversion(r), quoteNumber: numberOf.get(r.quoteId) ?? 0 });
      return out;
    },
    paymentRequestFacts: async (organizationId, documentIds) => {
      const out = new Map<string, PaymentRequestFacts>();
      if (documentIds.length === 0) return out;
      const requests = await this.prisma.issuedDocument.findMany({ where: { organizationId, id: { in: [...documentIds] }, docType: 'PAYMENT_REQUEST' }, select: { id: true, grossMinor: true } });
      if (requests.length === 0) return out;
      const ids = requests.map((r) => r.id);
      const [referring, cancellations] = await Promise.all([
        referringDocumentsOf(this.prisma, organizationId, ids),
        this.prisma.issuedDocumentCancellation.findMany({ where: { organizationId, documentId: { in: ids } } }),
      ]);
      const byDoc = new Map(cancellations.map((c) => [c.documentId, c]));
      for (const r of requests) {
        const c = byDoc.get(r.id);
        out.set(r.id, paymentRequestFacts(r.grossMinor, referring.get(r.id) ?? [], c ? { number: c.number, cancelledAt: c.cancelledAt, reason: c.reason } : null));
      }
      return out;
    },
  };

  /**
   * MUT-1641 (M3), MUT-1635: a page of the list on the `issued_document_states` view (the pure definition, mirrored in
   * SQL), narrowed by status and search, in the chosen sort; then the documents and their lines, as the plain list reads
   * them. Date sorts run on (documentDate, issuedAt, id) (index issued_documents_org_date_idx), amount sorts on
   * (currency, gross, id).
   */
  private async vatRecordsIn(organizationIds: readonly string[], state: 'CONFIRMED' | 'CLIENT_DONE'): Promise<Map<string, VatPeriodRecord[]>> {
    const out = new Map<string, VatPeriodRecord[]>();
    if (organizationIds.length === 0) return out;
    const rows = await this.prisma.vatPeriodRecord.findMany({ where: { organizationId: { in: [...organizationIds] }, state } });
    for (const row of rows) out.set(row.organizationId, [...(out.get(row.organizationId) ?? []), toVatPeriodRecord(row)]);
    return out;
  }

  private async issuedList(organizationId: string, filter: IssuedDocumentFilter, page: PageRequest): Promise<Page<IssuedDocumentRecord>> {
    const status = filter.status;
    const sort = filter.sort ?? DEFAULT_ISSUED_SORT;
    const unpaid = Prisma.sql`s."settlement" IN ('OPEN', 'PARTLY_PAID')`;
    const state = status?.state
      ? {
          unpaid,
          overdue: Prisma.sql`${unpaid} AND s."dueDate" < ${status.today}`,
          paid: Prisma.sql`s."settlement" = 'PAID'`,
          cancelled: Prisma.sql`s."settlement" = 'CANCELLED'`,
        }[status.state]
      : null;
    const cursor = page.cursor;
    const desc = sort.endsWith('_desc');
    const order = desc ? Prisma.sql`DESC` : Prisma.sql`ASC`;
    const keyset = cursor ? issuedCursorWhere(sort, cursor) : Prisma.empty;
    const orderBy = isAmountSort(sort)
      ? Prisma.sql`s."currency" ASC, d."grossMinor" ${order}, s."documentId" ${order}`
      : Prisma.sql`s."documentDate" ${order}, s."issuedAt" ${order}, s."documentId" ${order}`;
    const ids = await this.prisma.$queryRaw<Array<{ documentId: string; issuedAt: Date; documentDate: string; currency: string; grossMinor: bigint }>>`
      SELECT s."documentId", s."issuedAt", s."documentDate", s."currency", d."grossMinor"
      FROM "issued_document_states" s JOIN "issued_documents" d ON d."id" = s."documentId"
      WHERE ${issuedStatesWhere(organizationId, filter)}
        ${state ? Prisma.sql`AND ${state}` : Prisma.empty}
        ${status?.notSent ? Prisma.sql`AND s."deliveryState" = 'NOT_SENT'` : Prisma.empty}
        ${status?.quoteState ? Prisma.sql`AND ${quoteStatusSql(status.today)} = ${QUOTE_STATUS_OF_FILTER[status.quoteState]}` : Prisma.empty}
        ${status?.accepted ? Prisma.sql`AND EXISTS (SELECT 1 FROM "quote_acceptances" qa WHERE qa."quoteId" = s."documentId")` : Prisma.empty}
        ${keyset}
      ORDER BY ${orderBy}
      LIMIT ${page.limit + 1}`;
    return this.issuedPageOf(organizationId, ids, page.limit, sort);
  }

  /** The documents behind a page of ids (one more than `limit` says there is a next page), in the ids' order. */
  private async issuedPageOf(organizationId: string, ids: ReadonlyArray<{ documentId: string; issuedAt: Date; documentDate: string; currency: string; grossMinor: bigint }>, limit: number, sort: IssuedSort): Promise<Page<IssuedDocumentRecord>> {
    const kept = ids.slice(0, limit);
    const [rows, lines, paymentLines] = await Promise.all([
      this.prisma.issuedDocument.findMany({ where: { organizationId, id: { in: kept.map((r) => r.documentId) } } }),
      this.prisma.issuedDocumentLine.findMany({ where: { documentId: { in: kept.map((r) => r.documentId) } }, orderBy: [{ documentId: 'asc' }, { index: 'asc' }] }),
      paymentLinesByDocument(this.prisma, kept.map((r) => r.documentId)),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const items = kept.map((k) => issuedRecord(byId.get(k.documentId)!, lines.filter((l) => l.documentId === k.documentId), paymentLines.get(k.documentId) ?? []));
    const last = kept[kept.length - 1];
    const next = last ? { createdAt: last.issuedAt, id: last.documentId, key: cursorKeyOf(sort, { documentDate: last.documentDate, issuedAt: last.issuedAt, id: last.documentId, currency: last.currency, grossMinor: BigInt(last.grossMinor) }) } : null;
    return { items, nextCursor: ids.length > limit ? next : null };
  }

  /**
   * MUT-1837: `documentMatch` in SQL over several profiles, newest first. Each profile is read on its own, in date order
   * on issued_documents_organizationId_documentDate_issuedAt_id_idx, and stops at `limit + 1`; then the pages merge.
   */
  private async issuedSearchAcross(organizationIds: readonly string[], search: DocumentSearch, limit: number): Promise<{ items: IssuedDocumentRecord[]; more: boolean }> {
    const query = documentSearchSql(organizationIds, search, limit);
    if (!query) return { items: [], more: false };
    const found = await this.prisma.$queryRaw<Array<{ id: string }>>(query);
    const ids = found.slice(0, limit).map((r) => r.id);
    const [rows, lines, paymentLines] = await Promise.all([
      this.prisma.issuedDocument.findMany({ where: { organizationId: { in: [...organizationIds] }, id: { in: ids } } }),
      this.prisma.issuedDocumentLine.findMany({ where: { documentId: { in: ids } }, orderBy: [{ documentId: 'asc' }, { index: 'asc' }] }),
      paymentLinesByDocument(this.prisma, ids),
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    return { items: ids.map((id) => issuedRecord(byId.get(id)!, lines.filter((l) => l.documentId === id), paymentLines.get(id) ?? [])), more: found.length > limit };
  }

  /**
   * MUT-314 (ADR-248): three aggregates in parallel, each on the kind's (organizationId, money date) index; the
   * receipts' is joined to the same expense filter. The same row rules as the entries feed and listReadyByExpenseIds.
   */
  /** MUT-643: refunds written by credit notes, oldest first, with their sources. */
  readonly refunds: RefundRepository = {
    list: async (organizationId, filter) => {
      const rows = await this.prisma.refund.findMany({
        where: {
          organizationId,
          ...(filter.customerId !== undefined ? { customerId: filter.customerId } : {}),
          ...(filter.currency !== undefined ? { currency: filter.currency } : {}),
          ...(filter.paymentIds !== undefined ? { sources: { some: { paymentId: { in: [...filter.paymentIds] } } } } : {}),
          ...(filter.from !== undefined || filter.to !== undefined ? { refundedOn: { ...(filter.from !== undefined ? { gte: filter.from } : {}), ...(filter.to !== undefined ? { lte: filter.to } : {}) } } : {}),
        },
        include: { sources: { select: { paymentId: true, amountMinor: true }, orderBy: { paymentId: 'asc' } } },
        orderBy: [{ refundedOn: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((row) => ({ ...row, method: row.method as PaymentMethod }));
    },
  };

  readonly periodPack: PeriodPackRepository = {
    estimate: async (organizationId, bounds, asOf) => {
      const days = { ...(bounds.occurredFrom !== undefined && { gte: bounds.occurredFrom }), lt: bounds.occurredBefore };
      const expenseWhere = { organizationId, deletedAt: null, approval: { not: 'TO_REVIEW' as const }, occurredOn: days, createdAt: { lte: asOf }, ...(bounds.expensesWithReceipt ? { receipts: { some: READY_RECEIPT } } : {}) };
      const [expenses, income, receipts] = await Promise.all([
        this.prisma.expense.count({ where: expenseWhere }),
        this.prisma.payment.count({ where: { organizationId, status: 'POSTED', receivedOn: days, createdAt: { lte: asOf } } }),
        this.prisma.expenseReceipt.aggregate({
          where: { organizationId, status: 'READY', deletedAt: null, createdAt: { lte: asOf }, expense: expenseWhere },
          _count: { _all: true },
          _sum: { sizeBytes: true },
        }),
      ]);
      return { expenses, income, receipts: receipts._count._all, receiptBytes: receipts._sum.sizeBytes ?? 0 };
    },
    names: async (organizationId, ids) => {
      const byId = <T extends { id: string }>(rows: T[], name: (row: T) => string) => new Map(rows.map((row) => [row.id, name(row)] as const));
      const none = Promise.resolve([]);
      const [customers, projects, vendors, users] = await Promise.all([
        ids.customers.size ? this.prisma.customer.findMany({ where: { organizationId, id: { in: [...ids.customers] } }, select: { id: true, name: true } }) : none,
        ids.projects.size ? this.prisma.project.findMany({ where: { organizationId, id: { in: [...ids.projects] } }, select: { id: true, name: true } }) : none,
        ids.vendors.size ? this.prisma.vendor.findMany({ where: { organizationId, id: { in: [...ids.vendors] } }, select: { id: true, canonicalName: true } }) : none,
        ids.users.size ? this.prisma.user.findMany({ where: { id: { in: [...ids.users] } }, select: { id: true, displayName: true } }) : none,
      ]);
      return {
        customers: byId(customers as Array<{ id: string; name: string }>, (c) => c.name),
        projects: byId(projects as Array<{ id: string; name: string }>, (p) => p.name),
        vendors: byId(vendors as Array<{ id: string; canonicalName: string }>, (v) => v.canonicalName),
        users: byId(users as Array<{ id: string; displayName: string }>, (u) => u.displayName),
      };
    },
  };

  /** MUT-2010: a quote's public link (one live per quote, the partial unique index) and its acceptance (one per quote). */
  readonly quoteLinks: QuoteLinkRepository = {
    create: async (input) => {
      const live = () => this.prisma.quoteLink.findFirst({ where: { organizationId: input.organizationId, quoteId: input.quoteId, revokedAt: null } });
      const existing = await live();
      if (existing) return { kind: 'existing', link: toQuoteLink(existing) };
      try {
        const row = await translate(() => this.prisma.quoteLink.create({ data: { id: input.id, organizationId: input.organizationId, quoteId: input.quoteId, tokenDigest: input.tokenDigest, createdByUserId: input.createdByUserId, createdAt: input.at } }));
        return { kind: 'created', link: toQuoteLink(row) };
      } catch (err) {
        if (err instanceof UniqueViolation) {
          const winner = await live();
          if (winner) return { kind: 'existing', link: toQuoteLink(winner) };
        }
        throw err;
      }
    },
    findLive: async (organizationId, quoteIds) => {
      const row = await this.prisma.quoteLink.findFirst({ where: { organizationId, quoteId: { in: [...quoteIds] }, revokedAt: null }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return row ? toQuoteLink(row) : null;
    },
    findByTokenDigest: async (tokenDigest) => {
      const row = await this.prisma.quoteLink.findUnique({ where: { tokenDigest } });
      return row ? toQuoteLink(row) : null;
    },
    revokeLive: async ({ organizationId, quoteIds, at }) =>
      (await this.prisma.quoteLink.updateMany({ where: { organizationId, quoteId: { in: [...quoteIds] }, revokedAt: null }, data: { revokedAt: at } })).count,
    recordOpen: async ({ id, at }) => {
      await this.prisma.quoteLink.updateMany({ where: { id }, data: { openCount: { increment: 1 }, lastOpenedAt: at } });
    },
    acceptancesOf: async (organizationId, quoteIds) => {
      if (quoteIds.length === 0) return new Map();
      const rows = await this.prisma.quoteAcceptance.findMany({ where: { organizationId, quoteId: { in: [...quoteIds] } } });
      return new Map(rows.map((r) => [r.quoteId, toQuoteAcceptance(r)]));
    },
    // MUT-2545: under the quote's row lock, the one a new round, a conversion and a cancellation take: exactly one wins.
    accept: async (input) =>
      this.prisma.$transaction(async (tx) => {
        const quote = await lockedQuoteTx(tx, input.organizationId, input.quoteId);
        if (!quote) throw new ForeignKeyViolation('quote_acceptances.quoteId');
        const existing = await tx.quoteAcceptance.findUnique({ where: { quoteId: input.quoteId } });
        if (existing) return { kind: 'existing' as const, acceptance: toQuoteAcceptance(existing) };
        const refused = acceptRefusal(quote);
        if (refused) return { kind: 'refused' as const, reason: refused };
        const row = await tx.quoteAcceptance.create({
          data: { quoteId: input.quoteId, organizationId: input.organizationId, source: input.source, name: input.name, acceptedAt: input.acceptedAt, acceptedOn: input.acceptedOn, contentHash: input.contentHash, uaFamily: input.uaFamily, linkId: input.linkId, recordedByUserId: input.recordedByUserId },
        });
        return { kind: 'created' as const, acceptance: toQuoteAcceptance(row) };
      }),
    removeOwnerAcceptance: async (organizationId, quoteId) => {
      const { count } = await this.prisma.quoteAcceptance.deleteMany({ where: { organizationId, quoteId, source: 'OWNER' } });
      return count > 0;
    },
    requestChanges: async (input) =>
      this.prisma.$transaction(async (tx) => {
        const quote = await lockedQuoteTx(tx, input.organizationId, input.quoteId);
        if (!quote) throw new ForeignKeyViolation('quote_change_requests.quoteId');
        const before = await tx.quoteChangeRequest.findMany({ where: { organizationId: input.organizationId, quoteId: input.quoteId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
        const same = before.find((r) => r.note === input.note);
        if (same) return { kind: 'existing' as const, request: same };
        const accepted = (await tx.quoteAcceptance.count({ where: { quoteId: input.quoteId } })) > 0;
        const refused = changeRequestRefusal({ ...quote, accepted, requests: before.length });
        if (refused) return { kind: 'refused' as const, reason: refused };
        return { kind: 'created' as const, request: await tx.quoteChangeRequest.create({ data: { ...input, createdAt: afterLast(before, input.createdAt) } }) };
      }),
    changeRequestsOf: async (organizationId, quoteIds) => {
      const out = new Map<string, QuoteChangeRequestRecord[]>();
      if (quoteIds.length === 0) return out;
      const rows = await this.prisma.quoteChangeRequest.findMany({ where: { organizationId, quoteId: { in: [...quoteIds] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      for (const row of rows) out.set(row.quoteId, [...(out.get(row.quoteId) ?? []), row]);
      return out;
    },
  };

  /** MUT-560 (ADR-247). The link's row lock serialises the viewer cap; the failed-PIN count is one conditional UPDATE. */
  readonly statementLinks: StatementLinkRepository = {
    create: async (input) => {
      const live = () => this.prisma.statementLink.findFirst({ where: { organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, revokedAt: null } });
      const existing = await live();
      if (existing) return { kind: 'existing', link: toStatementLink(existing) };
      try {
        const row = await translate(() =>
          this.prisma.statementLink.create({
            data: { id: input.id, organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, language: input.language, tokenDigest: input.tokenDigest, createdByUserId: input.createdByUserId, createdAt: input.at },
          }),
        );
        return { kind: 'created', link: toStatementLink(row) };
      } catch (err) {
        // A racing create for the same client and currency won (the partial unique index): answer its link.
        if (err instanceof UniqueViolation) {
          const winner = await live();
          if (winner) return { kind: 'existing', link: toStatementLink(winner) };
        }
        throw err;
      }
    },
    listLive: async (organizationId, customerId) =>
      (await this.prisma.statementLink.findMany({ where: { organizationId, customerId, revokedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toStatementLink),
    getById: async (organizationId, id) => {
      const row = await this.prisma.statementLink.findFirst({ where: { id, organizationId } });
      return row ? toStatementLink(row) : null;
    },
    findLive: async (organizationId, customerId, currency) => {
      const row = await this.prisma.statementLink.findFirst({ where: { organizationId, customerId, currency, revokedAt: null } });
      return row ? toStatementLink(row) : null;
    },
    findByTokenDigest: async (tokenDigest) => {
      const row = await this.prisma.statementLink.findUnique({ where: { tokenDigest } });
      return row ? toStatementLink(row) : null;
    },
    revoke: async ({ organizationId, id, at }) => {
      const { count } = await this.prisma.statementLink.updateMany({ where: { id, organizationId, revokedAt: null }, data: { revokedAt: at } });
      if (count === 0) return null;
      const row = await this.prisma.statementLink.findUnique({ where: { id } });
      return row ? toStatementLink(row) : null;
    },
    restore: async ({ organizationId, id }) => {
      const row = await this.prisma.statementLink.findFirst({ where: { id, organizationId } });
      if (!row || row.revokedAt === null) return { kind: 'gone' };
      try {
        const { count } = await translate(() => this.prisma.statementLink.updateMany({ where: { id, organizationId, revokedAt: { not: null } }, data: { revokedAt: null } }));
        if (count === 0) return { kind: 'gone' };
      } catch (err) {
        // A newer live link holds the client and currency (the partial unique index).
        if (err instanceof UniqueViolation) return { kind: 'conflict' };
        throw err;
      }
      const restored = await this.prisma.statementLink.findUnique({ where: { id } });
      return restored ? { kind: 'restored', link: toStatementLink(restored) } : { kind: 'gone' };
    },
    recordOpen: async ({ id, at }) => {
      await this.prisma.statementLink.updateMany({ where: { id }, data: { openCount: { increment: 1 }, lastOpenedAt: at } });
    },
    setPay: async ({ organizationId, id, payMethodIds, payDetailsUntil, language }) => {
      const { count } = await this.prisma.statementLink.updateMany({ where: { id, organizationId, revokedAt: null }, data: { payMethodIds: [...payMethodIds], payDetailsUntil, ...(language !== undefined ? { language } : {}) } });
      if (count === 0) return null;
      const row = await this.prisma.statementLink.findUnique({ where: { id } });
      return row ? toStatementLink(row) : null;
    },
  };

  /** MUT-2274: the live set, in order, and its version (no pay_method_sets row = 1). */
  private async payMethodSetOf(client: Prisma.TransactionClient | PrismaClient, organizationId: string): Promise<PayMethodSet> {
    const [set, rows] = await Promise.all([
      client.payMethodSet.findUnique({ where: { organizationId } }),
      client.payMethod.findMany({ where: { organizationId, archivedAt: null }, orderBy: { position: 'asc' } }),
    ]);
    return { version: set?.version ?? 1, methods: rows.map(toPayMethod) };
  }

  /**
   * MUT-2274: one ordered set per profile. The version moves first (a conditional update, or the first row's insert, which
   * the primary key makes race-safe), so two writers never both replace the same version.
   */
  readonly payMethods: PayMethodRepository = {
    get: (organizationId) => this.payMethodSetOf(this.prisma, organizationId),
    replace: async ({ organizationId, methods, expectedVersion, userId, at }) => {
      const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
      if (!org) return { kind: 'not_found' };
      try {
        return await this.prisma.$transaction(async (tx) => {
          const moved =
            expectedVersion === 1 && !(await tx.payMethodSet.findUnique({ where: { organizationId }, select: { version: true } }))
              ? (await tx.payMethodSet.create({ data: { organizationId, version: 2, updatedAt: at, updatedByUserId: userId } }), 1)
              : (await tx.payMethodSet.updateMany({ where: { organizationId, version: expectedVersion }, data: { version: expectedVersion + 1, updatedAt: at, updatedByUserId: userId } })).count;
          if (moved === 0) return { kind: 'stale' as const, record: await this.payMethodSetOf(tx, organizationId) };
          const live = new Map((await tx.payMethod.findMany({ where: { organizationId, archivedAt: null } })).map((r) => [r.kind, r]));
          const kept = new Set<string>(methods.map((m) => m.kind));
          const dropped = [...live.values()].filter((r) => !kept.has(r.kind)).map((r) => r.id);
          if (dropped.length > 0) await tx.payMethod.updateMany({ where: { id: { in: dropped } }, data: { archivedAt: at, updatedAt: at } });
          for (const [position, input] of methods.entries()) {
            const old = live.get(input.kind);
            const bank = input.kind === 'BANK_TRANSFER';
            const consentMoved = bank && old?.paymentAccountId !== input.paymentAccountId;
            const data = {
              position,
              onByDefault: input.onByDefault,
              paymentAccountId: input.paymentAccountId,
              url: input.url,
              chequePayee: input.chequePayee,
              officeHours: input.officeHours,
              bankSharedConfirmedAt: !bank ? null : consentMoved ? at : (old?.bankSharedConfirmedAt ?? at),
              bankSharedConfirmedByUserId: !bank ? null : consentMoved ? userId : (old?.bankSharedConfirmedByUserId ?? userId),
              updatedAt: at,
            };
            if (old) await tx.payMethod.update({ where: { id: old.id }, data });
            else await tx.payMethod.create({ data: { ...data, organizationId, kind: input.kind, createdAt: at } });
          }
          return { kind: 'updated' as const, record: await this.payMethodSetOf(tx, organizationId) };
        });
      } catch (err) {
        // A racing first write took the version (the pay_method_sets primary key).
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { kind: 'stale', record: await this.payMethodSetOf(this.prisma, organizationId) };
        throw err;
      }
    },
  };

  readonly customerPayMethods: CustomerPayMethodsRepository = {
    get: async (organizationId, customerId) => {
      const row = await this.prisma.customerPayMethods.findFirst({ where: { customerId, organizationId } });
      return row ? { customerId: row.customerId, organizationId: row.organizationId, payMethodIds: row.payMethodIds ?? [], updatedAt: row.updatedAt, updatedByUserId: row.updatedByUserId } : null;
    },
    set: async ({ organizationId, customerId, payMethodIds, userId, at }) => {
      const customer = await this.prisma.customer.findFirst({ where: { id: customerId, organizationId, status: 'ACTIVE' }, select: { id: true } });
      if (!customer) return null;
      const data = { payMethodIds: [...payMethodIds], updatedAt: at, updatedByUserId: userId };
      const row = await this.prisma.customerPayMethods.upsert({ where: { customerId }, create: { customerId, organizationId, ...data }, update: data });
      return { customerId: row.customerId, organizationId: row.organizationId, payMethodIds: row.payMethodIds ?? [], updatedAt: row.updatedAt, updatedByUserId: row.updatedByUserId };
    },
    clear: async (organizationId, customerId) => (await this.prisma.customerPayMethods.deleteMany({ where: { customerId, organizationId } })).count > 0,
  };

  readonly shareLinks: ShareLinkRepository = {
    create: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<CreateShareLinkResult> => {
          // The profile's row lock queues two creates, so the cap can't be raced past.
          await lockOrganization(tx, input.organizationId);
          const live = await tx.shareLink.count({ where: { organizationId: input.organizationId, revokedAt: null, expiresAt: { gt: input.at } } });
          if (live >= input.max) return { kind: 'limit', count: live };
          const link = toShareLink(
            await tx.shareLink.create({
              data: {
                id: input.id,
                organizationId: input.organizationId,
                createdByUserId: input.createdByUserId,
                tokenDigest: input.tokenDigest,
                pinHash: input.pinHash,
                period: input.period,
                periodFrom: input.periodFrom,
                periodTo: input.periodTo,
                expiresAt: input.expiresAt,
                createdAt: input.at,
              },
            }),
          );
          const audit = input.auditFor(link);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
          return { kind: 'created', link };
        }),
      ),
    findByTokenDigest: async (tokenDigest) => {
      const row = await this.prisma.shareLink.findUnique({ where: { tokenDigest }, include: { _count: { select: { viewers: true } } } });
      return row ? { ...toShareLink(row), viewers: row._count.viewers } : null;
    },
    findViewerByDigest: async (tokenDigest) => {
      const row = await this.prisma.shareLinkViewer.findUnique({ where: { tokenDigest }, include: { shareLink: true } });
      return row ? { viewer: toShareLinkViewer(row), link: toShareLink(row.shareLink) } : null;
    },
    listRecentByOrganization: async (organizationId, since) =>
      (
        await this.prisma.shareLink.findMany({
          where: { organizationId, OR: [{ revokedAt: null }, { revokedAt: { gt: since } }], expiresAt: { gt: since } },
          include: { _count: { select: { viewers: true } } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map((row) => ({ ...toShareLink(row), viewers: row._count.viewers })),
    recordFailedPin: ({ linkId, at, maxAttempts, lockAudit }) =>
      this.prisma.$transaction(async (tx) => {
        // One statement: parallel wrong PINs each add one, and none counts once the link is locked.
        const rows = await tx.$queryRaw<Array<{ failedPinAttempts: number; lockedAt: Date | null }>>`
          UPDATE share_links
             SET "failedPinAttempts" = "failedPinAttempts" + 1,
                 "lockedAt" = CASE WHEN "failedPinAttempts" + 1 >= ${maxAttempts} THEN ${at} ELSE NULL END
           WHERE id = ${linkId}::uuid AND "lockedAt" IS NULL
       RETURNING "failedPinAttempts", "lockedAt"`;
        const row = rows[0];
        if (!row) return null;
        const locked = row.lockedAt !== null;
        if (locked) {
          const audit = lockAudit(toShareLink(await tx.shareLink.findUniqueOrThrow({ where: { id: linkId } })));
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        }
        return { failedPinAttempts: Number(row.failedPinAttempts), locked };
      }),
    addOrRotateViewer: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<AddShareLinkViewerResult> => {
          // The link's row lock: two unlocks at 2 viewers queue here, so the count below can't be raced past the cap.
          const locked = await tx.$queryRaw<Array<{ id: string }>>`
            SELECT id FROM share_links
             WHERE id = ${input.linkId}::uuid AND "revokedAt" IS NULL AND "lockedAt" IS NULL AND "expiresAt" > ${input.at}
               FOR UPDATE`;
          if (locked.length === 0) return { kind: 'unusable' };
          await tx.shareLink.update({ where: { id: input.linkId }, data: { lastOpenedAt: input.at } });
          const returning =
            input.previousTokenDigest === null ? null : await tx.shareLinkViewer.findFirst({ where: { shareLinkId: input.linkId, tokenDigest: input.previousTokenDigest }, select: { id: true } });
          if (returning) {
            const viewer = await tx.shareLinkViewer.update({ where: { id: returning.id }, data: { tokenDigest: input.tokenDigest, accessExpiresAt: input.accessExpiresAt } });
            return { kind: 'rotated', viewer: toShareLinkViewer(viewer) };
          }
          // A returning viewer whose token a parallel re-unlock already rotated: never a new slot.
          if (input.previousTokenDigest !== null) return { kind: 'stale' };
          const count = await tx.shareLinkViewer.count({ where: { shareLinkId: input.linkId } });
          if (count >= input.max) return { kind: 'limit' };
          const viewer = toShareLinkViewer(
            await tx.shareLinkViewer.create({ data: { shareLinkId: input.linkId, tokenDigest: input.tokenDigest, accessExpiresAt: input.accessExpiresAt, createdAt: input.at } }),
          );
          const audit = input.auditFor(viewer, count + 1);
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
          return { kind: 'added', viewer, viewerNumber: count + 1 };
        }),
      ),
    revoke: ({ organizationId, linkId, at, auditFor }) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.shareLink.updateMany({ where: { id: linkId, organizationId, revokedAt: null, expiresAt: { gt: at } }, data: { revokedAt: at } });
        if (count === 0) return null;
        const link = toShareLink(await tx.shareLink.findUniqueOrThrow({ where: { id: linkId } }));
        const audit = auditFor(link);
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return link;
      }),
    touchOpened: async ({ linkId, at }) => {
      await this.prisma.shareLink.updateMany({ where: { id: linkId }, data: { lastOpenedAt: at } });
    },
    touchViewer: async ({ viewerId, at }) => {
      await this.prisma.shareLinkViewer.updateMany({ where: { id: viewerId }, data: { lastViewedAt: at } });
    },
    deleteEndedViewers: async ({ endedBefore }) => {
      const { count } = await this.prisma.shareLinkViewer.deleteMany({
        where: { shareLink: { OR: [{ revokedAt: { lt: endedBefore } }, { lockedAt: { lt: endedBefore } }, { expiresAt: { lt: endedBefore } }] } },
      });
      return count;
    },
  };

  readonly features: FeaturesRepository = {
    // Review D2: only names the code knows; a retired name is simply off.
    activeFor: async (userId) =>
      (await this.prisma.userFeatureGrant.findMany({ where: { userId, revokedAt: null, feature: { in: [...GRANT_NAMES] } }, select: { feature: true }, orderBy: { feature: 'asc' } })).map((r) => r.feature),
    grant: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { userId, feature, grantedBy, at } = input;
          const reason = input.reason ?? null;
          // Eng review C3: no exception path, because a unique violation aborts a Postgres transaction. ON CONFLICT DO
          // NOTHING creates the row, else a conditional update re-opens a revoked one; two racing grants change it once.
          const created = await tx.userFeatureGrant.createMany({ data: [{ userId, feature, grantedBy, grantedAt: at, reason }], skipDuplicates: true });
          const reopened = created.count > 0 ? { count: 0 } : await tx.userFeatureGrant.updateMany({ where: { userId, feature, revokedAt: { not: null } }, data: { revokedAt: null, grantedAt: at, grantedBy, reason } });
          const granted = created.count + reopened.count > 0;
          if (granted && input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, at) });
          const row = await tx.userFeatureGrant.findUniqueOrThrow({ where: { userId_feature: { userId, feature } } });
          return { grant: toUserFeature(row), granted };
        }),
      ),
    revoke: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { count } = await tx.userFeatureGrant.updateMany({ where: { userId: input.userId, feature: input.feature, revokedAt: null }, data: { revokedAt: input.at } });
          if (count > 0 && input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          // MUT-434 AC7 (OV10): the person's agent grants go in the same transaction, even if the flag was already off.
          // MUT-593: agents only; a confidential client's grant (Malafat) isn't governed by the agent flag.
          const agentGrantsRevoked = input.agentGrants
            ? await revokeOAuthGrantsWhereInTx(tx, { userId: input.userId, client: { kind: { not: 'CONFIDENTIAL' } } }, 'feature_revoked', input.at, input.agentGrants.audit)
            : 0;
          return { revoked: count > 0, agentGrantsRevoked };
        }),
      ),
    turnOff: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { userId, feature, by, reason, at } = input;
          const created = await tx.userFeatureGrant.createMany({ data: [{ userId, feature, grantedBy: by, grantedAt: at, reason }], skipDuplicates: true });
          // Re-opens a lifted row, and takes over one the person set with their own switch; an operator's stays as first set.
          const taken = created.count > 0
            ? { count: 0 }
            : await tx.userFeatureGrant.updateMany({ where: { userId, feature, OR: [{ revokedAt: { not: null } }, { grantedBy: SELF_GRANTED_BY }] }, data: { revokedAt: null, grantedBy: by, grantedAt: at, reason } });
          const changed = created.count + taken.count > 0;
          if (changed && input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, at) });
          const agentGrantsRevoked = input.agentGrants
            ? await revokeOAuthGrantsWhereInTx(tx, { userId, client: { kind: { not: 'CONFIDENTIAL' } } }, 'feature_revoked', at, input.agentGrants.audit)
            : 0;
          return { changed, agentGrantsRevoked };
        }),
      ),
    offs: async (userId) => {
      const rows = await this.prisma.userFeatureGrant.findMany({
        where: { ...(userId ? { userId } : {}), revokedAt: null, feature: { in: GRANT_NAMES.filter((n) => featureOfOffKey(n) !== null) } },
        orderBy: [{ grantedAt: 'asc' }, { feature: 'asc' }],
      });
      return rows.map((r) => ({ userId: r.userId, feature: r.feature, by: r.grantedBy, reason: r.reason, since: r.grantedAt }));
    },
    setAgentAccess: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { userId, at } = input;
          const feature = 'agent_access_off';
          let changed: boolean;
          if (input.on) {
            // MUT-2621: the person's switch lifts only what it set; an operator's off stays.
            changed = (await tx.userFeatureGrant.updateMany({ where: { userId, feature, revokedAt: null, grantedBy: SELF_GRANTED_BY }, data: { revokedAt: at } })).count > 0;
          } else {
            const created = await tx.userFeatureGrant.createMany({ data: [{ userId, feature, grantedBy: SELF_GRANTED_BY, grantedAt: at }], skipDuplicates: true });
            const reopened = created.count > 0 ? { count: 0 } : await tx.userFeatureGrant.updateMany({ where: { userId, feature, revokedAt: { not: null } }, data: { revokedAt: null, grantedAt: at, grantedBy: SELF_GRANTED_BY, reason: null } });
            changed = created.count + reopened.count > 0;
          }
          if (changed && input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, at) });
          // The agents go in the same transaction, even when the flag was already on (agents only, not Malafat's confidential client).
          const agentGrantsRevoked = input.on ? 0 : await revokeOAuthGrantsWhereInTx(tx, { userId, client: { kind: { not: 'CONFIDENTIAL' } } }, 'switch_off', at, input.agentGrants.audit);
          return { changed, agentGrantsRevoked };
        }),
      ),
    holders: async (feature) => {
      if (!isFeature(feature)) return [];
      const rows = await this.prisma.userFeatureGrant.findMany({
        where: { feature, revokedAt: null },
        select: { userId: true, grantedAt: true, user: { select: { email: true } } },
        orderBy: [{ grantedAt: 'asc' }, { userId: 'asc' }],
      });
      return rows.map((r) => ({ userId: r.userId, email: r.user.email, grantedAt: r.grantedAt }));
    },
  };

  readonly oauth: OAuthRepository = {
    createClient: (input) =>
      translate(async () =>
        toOAuthClient(await this.prisma.oAuthClient.create({ data: { id: input.id, kind: 'DCR', clientName: input.clientName, redirectUris: input.redirectUris, createdAt: input.at } })),
      ),
    createConfidentialClient: (input) =>
      translate(async () =>
        toOAuthClient(
          await this.prisma.oAuthClient.create({
            data: { id: input.id, kind: 'CONFIDENTIAL', clientName: input.clientName, redirectUris: input.redirectUris, jwksUri: input.jwksUri, allowedResources: input.allowedResources, provider: input.provider ?? 'MALAFAT', createdAt: input.at },
          }),
        ),
      ),
    disableClient: ({ clientId, at }) =>
      this.prisma.$transaction(async (tx) => {
        const existing = await tx.oAuthClient.findUnique({ where: { id: clientId } });
        if (!existing) return null;
        const client = existing.disabledAt ? existing : await tx.oAuthClient.update({ where: { id: clientId }, data: { disabledAt: at } });
        const grantsRevoked = await revokeOAuthGrantsWhereInTx(tx, { clientId }, 'client_disabled', at, []);
        return { client: toOAuthClient(client), grantsRevoked };
      }),
    claimAssertion: async ({ clientId, jti, expiresAt, at }) => {
      try {
        await this.prisma.oAuthClientAssertion.create({ data: { clientId, jti, expiresAt, createdAt: at } });
        return true;
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
        throw err;
      }
    },
    upsertCimdClient: async (input) =>
      toOAuthClient(
        await this.prisma.oAuthClient.upsert({
          where: { id: input.id },
          create: { id: input.id, kind: 'CIMD', clientName: input.clientName, redirectUris: input.redirectUris, createdAt: input.at, metadataFetchedAt: input.at, metadataExpiresAt: input.metadataExpiresAt },
          update: { clientName: input.clientName, redirectUris: input.redirectUris, metadataFetchedAt: input.at, metadataExpiresAt: input.metadataExpiresAt },
        }),
      ),
    findClient: async (id) => mapNullable(await this.prisma.oAuthClient.findUnique({ where: { id } }), toOAuthClient),
    createAuthorizationRequest: (input) =>
      translate(async () =>
        toOAuthRequest(
          await this.prisma.oAuthAuthorizationRequest.create({
            data: { clientId: input.clientId, redirectUri: input.redirectUri, codeChallenge: input.codeChallenge, scopes: input.scopes, state: input.state, resource: input.resource, tenantId: input.tenantId, createdAt: input.createdAt, expiresAt: input.expiresAt },
          }),
        ),
      ),
    findAuthorizationRequest: async (id) => mapNullable(await this.prisma.oAuthAuthorizationRequest.findUnique({ where: { id } }), toOAuthRequest),
    decide: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // D6: the claim is the conditional update; a second decision (or an expired request) changes nothing.
          const { count } = await tx.oAuthAuthorizationRequest.updateMany({
            where: { id: input.requestId, decidedAt: null, expiresAt: { gt: input.at } },
            data: { decidedAt: input.at, userId: input.userId },
          });
          if (count === 0) return { decided: false as const };
          const request = await tx.oAuthAuthorizationRequest.findUniqueOrThrow({ where: { id: input.requestId } });
          let grant: OAuthGrantRecord | null = null;
          if (input.approve) {
            const row = await tx.oAuthGrant.create({
              data: { userId: input.userId, clientId: request.clientId, redirectUri: request.redirectUri, scopes: input.approve.scopes ?? request.scopes, resource: request.resource, tenantId: request.tenantId, createdAt: input.at, expiresAt: input.approve.grantExpiresAt },
            });
            await tx.oAuthCode.create({
              data: { codeDigest: input.approve.code.digest, grantId: row.id, codeChallenge: request.codeChallenge, redirectUri: request.redirectUri, resource: request.resource, createdAt: input.at, expiresAt: input.approve.code.expiresAt },
            });
            await tx.oAuthClient.update({ where: { id: request.clientId }, data: { lastUsedAt: input.at } });
            grant = toOAuthGrant(row);
          }
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          return { decided: true as const, request: toOAuthRequest(request), grant };
        }),
      ),
    findCode: async (digest) => mapNullable(await this.prisma.oAuthCode.findUnique({ where: { codeDigest: digest } }), toOAuthCode),
    findGrant: async (grantId) => mapNullable(await this.prisma.oAuthGrant.findUnique({ where: { id: grantId } }), toOAuthGrant),
    exchangeCode: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { count } = await tx.oAuthCode.updateMany({ where: { codeDigest: input.digest, consumedAt: null, expiresAt: { gt: input.at } }, data: { consumedAt: input.at } });
          const code = await tx.oAuthCode.findUnique({ where: { codeDigest: input.digest } });
          // Lost the claim: a code consumed already is a replay (the caller revokes its grant); anything else is invalid.
          if (count === 0 || !code) return code?.consumedAt ? { status: 'reused' as const, grantId: code.grantId } : { status: 'invalid' as const };
          const grant = await tx.oAuthGrant.update({ where: { id: code.grantId }, data: { lastUsedAt: input.at } });
          await tx.oAuthToken.createMany({ data: oauthTokenRows(grant.id, input.tokens, input.at) });
          return { status: 'exchanged' as const, code: toOAuthCode(code), grant: toOAuthGrant(grant) };
        }),
      ),
    findToken: async (digest) => {
      const row = await this.prisma.oAuthToken.findUnique({ where: { tokenDigest: digest }, include: { grant: true } });
      return row ? { token: toOAuthToken(row), grant: toOAuthGrant(row.grant) } : null;
    },
    findTokenById: async (id) => mapNullable(await this.prisma.oAuthToken.findUnique({ where: { id } }), toOAuthToken),
    rotateRefresh: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { count } = await tx.oAuthToken.updateMany({ where: { id: input.tokenId, kind: 'REFRESH', rotatedAt: null }, data: { rotatedAt: input.at, successorId: input.successorId } });
          if (count === 0) return false;
          const parent = await tx.oAuthToken.findUniqueOrThrow({ where: { id: input.tokenId } });
          await tx.oAuthToken.createMany({ data: oauthTokenRows(parent.grantId, input.tokens, input.at) });
          await tx.oAuthGrant.update({ where: { id: parent.grantId }, data: { lastUsedAt: input.at } });
          return true;
        }),
      ),
    revokeGrant: (input) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.oAuthGrant.updateMany({
          where: { id: input.grantId, revokedAt: null, ...(input.userId !== undefined ? { userId: input.userId } : {}) },
          data: { revokedAt: input.at, revokedReason: input.reason },
        });
        if (count > 0 && input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
        return count > 0;
      }),
    revokeAllForUser: (input) => this.prisma.$transaction((tx) => revokeOAuthGrantsInTx(tx, input.userId, input.reason, input.at, input.audit)),
    revokeForUserTenant: (input) =>
      this.prisma.$transaction((tx) => revokeOAuthGrantsWhereInTx(tx, { userId: input.userId, clientId: input.clientId, tenantId: input.tenantId }, input.reason, input.at, input.audit)),
    listLiveGrants: async (userId, at) => {
      const rows = await this.prisma.oAuthGrant.findMany({
        where: { userId, revokedAt: null, expiresAt: { gt: at } },
        include: { client: { select: { clientName: true, kind: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map((r) => ({ ...toOAuthGrant(r), clientName: r.client.clientName, clientKind: r.client.kind }));
    },
    touchGrant: async (grantId, at) => {
      await this.prisma.oAuthGrant.updateMany({ where: { id: grantId }, data: { lastUsedAt: at } });
    },
    cleanup: ({ at, before, clientsBefore }) =>
      this.prisma.$transaction(async (tx) => {
        const requests = (await tx.oAuthAuthorizationRequest.deleteMany({ where: { expiresAt: { lte: at } } })).count;
        const codes = (await tx.oAuthCode.deleteMany({ where: { expiresAt: { lte: at } } })).count;
        // A grant ended at its revoke, or else at its absolute expiry.
        const tokens = (
          await tx.oAuthToken.deleteMany({
            where: { OR: [{ expiresAt: { lte: before } }, { grant: { revokedAt: { lte: before } } }, { grant: { revokedAt: null, expiresAt: { lte: before } } }] },
          })
        ).count;
        const clients = (
          await tx.oAuthClient.deleteMany({ where: { kind: { not: 'CONFIDENTIAL' }, createdAt: { lte: clientsBefore }, grants: { none: {} }, requests: { none: { createdAt: { gt: clientsBefore } } } } })
        ).count;
        const assertions = (await tx.oAuthClientAssertion.deleteMany({ where: { expiresAt: { lte: at } } })).count;
        return { requests, codes, tokens, clients, assertions };
      }),
  };

  readonly signInCodes: SignInCodeRepository = {
    issue: async (input) =>
      this.prisma.$transaction(async (tx) => {
        await tx.signInCode.updateMany({ where: { email: input.email, usedAt: null, cancelledAt: null }, data: { cancelledAt: input.at } });
        return toSignInCode(
          await tx.signInCode.create({ data: { email: input.email, userId: input.userId, codeDigest: input.codeDigest, createdAt: input.at, expiresAt: input.expiresAt } }),
        );
      }),
    attempt: async ({ email, codeDigest, at, maxAttempts }) => {
      const live = await this.prisma.signInCode.findFirst({ where: { email, usedAt: null, cancelledAt: null, expiresAt: { gt: at } }, orderBy: { createdAt: 'desc' } });
      if (!live) return { kind: 'none' };
      const open = { id: live.id, usedAt: null, cancelledAt: null };
      if (live.codeDigest === codeDigest) {
        // Single use under races: only the claim that changes the row signs in.
        const { count } = await this.prisma.signInCode.updateMany({ where: open, data: { usedAt: at } });
        return count === 1 ? { kind: 'matched', userId: live.userId } : { kind: 'none' };
      }
      const { count } = await this.prisma.signInCode.updateMany({ where: { ...open, attempts: { lt: maxAttempts } }, data: { attempts: { increment: 1 } } });
      if (count === 0) return { kind: 'none' };
      const after = await this.prisma.signInCode.findUnique({ where: { id: live.id }, select: { attempts: true } });
      const attempts = after?.attempts ?? maxAttempts;
      if (attempts < maxAttempts) return { kind: 'wrong', triesLeft: maxAttempts - attempts };
      await this.prisma.signInCode.updateMany({ where: { id: live.id, cancelledAt: null }, data: { cancelledAt: at } });
      return { kind: 'exhausted' };
    },
    prune: async (before) => (await this.prisma.signInCode.deleteMany({ where: { expiresAt: { lt: before } } })).count,
  };

  readonly twoFactor: TwoFactorRepository = {
    get: async (userId) => mapNullable(await this.prisma.twoFactor.findUnique({ where: { userId } }), toTwoFactor),
    enable: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // Review 2: under the person's row lock, so two confirmations can't leave two sets of recovery codes.
          const [person] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
          if (!person) throw new ForeignKeyViolation('two_factor.userId');
          const existing = await tx.twoFactor.findUnique({ where: { userId: input.userId } });
          const row = {
            method: input.method,
            totpSecretSealed: input.totpSecretSealed,
            lastUsedStep: input.lastUsedStep === null ? null : BigInt(input.lastUsedStep),
            failures: 0,
            failuresSince: null,
            lockedUntil: null,
            enabledAt: existing && existing.method === input.method ? existing.enabledAt : input.at,
            updatedAt: input.at,
          };
          await tx.twoFactor.upsert({ where: { userId: input.userId }, create: { userId: input.userId, ...row }, update: row });
          await tx.twoFactorRecoveryCode.deleteMany({ where: { userId: input.userId } });
          await tx.twoFactorRecoveryCode.createMany({ data: input.recoveryDigests.map((codeDigest) => ({ userId: input.userId, codeDigest, createdAt: input.at })) });
          const { count } = await tx.session.updateMany({
            where: { userId: input.userId, revokedAt: null, ...(input.keepSessionId ? { id: { not: input.keepSessionId } } : {}) },
            data: { revokedAt: input.at, revokedReason: 'two_factor_enabled' },
          });
          if (input.keepSessionId) await tx.session.updateMany({ where: { id: input.keepSessionId, revokedAt: null }, data: { twoFactorAt: input.at } });
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          return { revokedSessions: count };
        }),
      ),
    disable: (userId, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.twoFactor.deleteMany({ where: { userId } });
        if (count === 0) return false;
        await tx.twoFactorRecoveryCode.deleteMany({ where: { userId } });
        await tx.twoFactorChallenge.deleteMany({ where: { userId } });
        await tx.session.updateMany({ where: { userId, twoFactorAt: { not: null } }, data: { twoFactorAt: null } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return true;
      }),
    recordStep: async (userId, step, at) => {
      const { count } = await this.prisma.twoFactor.updateMany({
        where: { userId, OR: [{ lastUsedStep: null }, { lastUsedStep: { lt: BigInt(step) } }] },
        data: { lastUsedStep: BigInt(step), updatedAt: at },
      });
      return count === 1;
    },
    reserveTry: (userId, at, policy) =>
      this.prisma.$transaction(async (tx) => {
        // Review 2: the person's two_factor row lock serializes parallel tries, so no more than `lockAfter` pass.
        const [row] = await tx.$queryRaw<Array<{ failures: number; failuresSince: Date | null; lockedUntil: Date | null }>>`SELECT failures, "failuresSince", "lockedUntil" FROM two_factor WHERE "userId" = ${userId}::uuid FOR UPDATE`;
        if (!row) return { allowed: false, lockedUntil: null };
        if (row.lockedUntil && row.lockedUntil.getTime() > at.getTime()) return { allowed: false, lockedUntil: row.lockedUntil };
        const fresh = !row.failuresSince || at.getTime() - row.failuresSince.getTime() > policy.windowMs;
        const failures = fresh ? 1 : row.failures + 1;
        if (failures < policy.lockAfter) {
          await tx.twoFactor.update({ where: { userId }, data: { failures, failuresSince: fresh ? at : row.failuresSince } });
          return { allowed: true, lockedUntil: null };
        }
        const lockedUntil = new Date(at.getTime() + policy.lockMs);
        await tx.twoFactor.update({ where: { userId }, data: { failures: 0, failuresSince: null, lockedUntil } });
        return { allowed: true, lockedUntil };
      }),
    clearFailures: async (userId) => {
      await this.prisma.twoFactor.updateMany({ where: { userId }, data: { failures: 0, failuresSince: null, lockedUntil: null } });
    },
    replaceRecoveryCodes: (userId, digests, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        await tx.twoFactorRecoveryCode.deleteMany({ where: { userId } });
        await tx.twoFactorRecoveryCode.createMany({ data: digests.map((codeDigest) => ({ userId, codeDigest, createdAt: at })) });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
      }),
    useRecoveryCode: async (userId, digest, at) => {
      const { count } = await this.prisma.twoFactorRecoveryCode.updateMany({ where: { userId, codeDigest: digest, usedAt: null }, data: { usedAt: at } });
      const left = await this.prisma.twoFactorRecoveryCode.count({ where: { userId, usedAt: null } });
      return { used: count === 1, left };
    },
    recoveryCodesLeft: (userId) => this.prisma.twoFactorRecoveryCode.count({ where: { userId, usedAt: null } }),
    listTotpSecrets: async () => {
      const rows = await this.prisma.twoFactor.findMany({ where: { totpSecretSealed: { not: null } }, select: { userId: true, totpSecretSealed: true } });
      return rows.flatMap((row) => (row.totpSecretSealed ? [{ userId: row.userId, sealed: row.totpSecretSealed }] : []));
    },
    resealTotp: async (userId, from, to) => (await this.prisma.twoFactor.updateMany({ where: { userId, totpSecretSealed: from }, data: { totpSecretSealed: to } })).count === 1,
    createChallenge: async (input) =>
      toTwoFactorChallenge(
        await translate(() =>
          this.prisma.twoFactorChallenge.create({
            data: {
              userId: input.userId,
              tokenDigest: input.tokenDigest,
              purpose: input.purpose,
              method: input.method,
              sessionKind: input.sessionKind ?? null,
              firstStep: input.firstStep ? { ...input.firstStep } : Prisma.JsonNull,
              passwordChangedAt: input.passwordChangedAt ?? null,
              linkId: input.linkId ?? null,
              pendingSecretSealed: input.pendingSecretSealed ?? null,
              createdAt: input.at,
              expiresAt: input.expiresAt,
            },
          }),
        ),
      ),
    findChallenge: async (tokenDigest, at) =>
      mapNullable(await this.prisma.twoFactorChallenge.findFirst({ where: { tokenDigest, consumedAt: null, expiresAt: { gt: at } } }), toTwoFactorChallenge),
    spendAttempt: async (id, at, maxAttempts) => {
      // One conditional UPDATE … RETURNING: the count and the tries left come from the same statement.
      const [row] = await this.prisma.$queryRaw<Array<{ attempts: number }>>`
        UPDATE two_factor_challenges SET attempts = attempts + 1
        WHERE id = ${id}::uuid AND "consumedAt" IS NULL AND "expiresAt" > ${at} AND attempts < ${maxAttempts}
        RETURNING attempts`;
      return row ? { spent: true, triesLeft: Math.max(0, maxAttempts - Number(row.attempts)) } : { spent: false, triesLeft: 0 };
    },
    consumeChallenge: async (id, at) => {
      const { count } = await this.prisma.twoFactorChallenge.updateMany({ where: { id, consumedAt: null, expiresAt: { gt: at } }, data: { consumedAt: at } });
      return count === 1;
    },
    recordCodeSent: async (id, codeDigest, at, limits) => {
      const { count } = await this.prisma.twoFactorChallenge.updateMany({
        where: {
          id,
          consumedAt: null,
          expiresAt: { gt: at },
          codesSent: { lt: limits.maxCodes },
          OR: [{ codeSentAt: null }, { codeSentAt: { lte: new Date(at.getTime() - limits.minGapMs) } }],
        },
        data: { codeDigest, codeSentAt: at, codesSent: { increment: 1 } },
      });
      return count === 1;
    },
    pruneChallenges: async (before) => (await this.prisma.twoFactorChallenge.deleteMany({ where: { expiresAt: { lt: before } } })).count,
    ownsIssuingProfile: async (userId) => {
      // A person owns a handful of profiles at most: read their ids, then whether any issues.
      const owned = await this.prisma.organization.findMany({
        where: { OR: [ownedBy(userId), coOwnedBy(userId), { memberSyncAt: { not: null }, memberships: { some: { userId, role: 'OWNER' } } }] },
        select: { id: true },
      });
      const ids = owned.map((o) => o.id);
      if (ids.length === 0) return false;
      const [issuers, connections] = await Promise.all([
        this.prisma.issuerDetails.count({ where: { organizationId: { in: ids } } }),
        this.prisma.taxAuthorityConnection.count({ where: { organizationId: { in: ids } } }),
      ]);
      return issuers + connections > 0;
    },
    issuingOwnersWithoutTwoFactor: async () => {
      // The issuing profiles (issuer details or a Tax Authority connection), then everyone connected to them, kept when
      // they own one (ownsIssuingProfile's rule) and have two-step sign-in off. A few profiles issue: small sets.
      const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT "organizationId"::text AS id FROM "issuer_details" UNION SELECT "organizationId"::text AS id FROM "tax_authority_connections"`;
      const ids = rows.map((r) => r.id);
      if (ids.length === 0) return [];
      const orgs = await this.prisma.organization.findMany({ where: { id: { in: ids } }, select: { ownerUserId: true, personalOwnerUserId: true, memberships: { select: { userId: true } } } });
      const candidates = new Set<string>();
      for (const o of orgs) {
        if (o.ownerUserId) candidates.add(o.ownerUserId);
        if (o.personalOwnerUserId) candidates.add(o.personalOwnerUserId);
        for (const m of o.memberships) candidates.add(m.userId);
      }
      const people = await this.prisma.user.findMany({ where: { id: { in: [...candidates] }, twoFactor: { is: null } }, select: { id: true, email: true }, orderBy: { email: 'asc' } });
      const out: Array<{ userId: string; email: string }> = [];
      for (const p of people) if (await this.twoFactor.ownsIssuingProfile(p.id)) out.push({ userId: p.id, email: p.email });
      return out;
    },
  };

  readonly passkeys: PasskeyRepository = {
    listByUser: async (userId) =>
      (await this.prisma.passkey.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toPasskey),
    findByCredentialId: async (credentialId) => mapNullable(await this.prisma.passkey.findUnique({ where: { credentialId } }), toPasskey),
    create: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // D12: counted under the person's row lock, so two concurrent adds can't both slip under the cap.
          const [person] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
          if (!person) throw new ForeignKeyViolation('passkeys.userId');
          if ((await tx.passkey.count({ where: { userId: input.userId } })) >= input.limit) throw new StateConflict('passkey', 'PASSKEY_LIMIT');
          const row = await tx.passkey.create({
            data: {
              userId: input.userId,
              credentialId: input.credentialId,
              publicKey: Buffer.from(input.publicKey),
              signCount: BigInt(input.signCount),
              transports: input.transports,
              deviceType: input.deviceType,
              backedUp: input.backedUp,
              aaguid: input.aaguid,
              name: input.name,
              createdAt: input.at,
            },
          });
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          return toPasskey(row);
        }),
      ),
    rename: async (userId, id, name) => {
      const { count } = await this.prisma.passkey.updateMany({ where: { id, userId }, data: { name } });
      return count === 0 ? null : mapNullable(await this.prisma.passkey.findUnique({ where: { id } }), toPasskey);
    },
    remove: ({ userId, id, exceptSessionId, at, audit, keepOne }) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-459: the person's row lock serializes removals, so the last-passkey count below can't be raced.
        if (keepOne) await tx.$queryRaw`SELECT id FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        const row = await tx.passkey.findFirst({ where: { id, userId } });
        if (!row) return null;
        if (keepOne && (await tx.passkey.count({ where: { userId } })) <= 1) throw new StateConflict('passkey', 'LAST_PASSKEY');
        // A2: the sessions it opened end with it; the caller's own stays. Revoked before the delete nulls passkeyId.
        const { count } = await tx.session.updateMany({
          where: { passkeyId: id, revokedAt: null, id: { not: exceptSessionId } },
          data: { revokedAt: at, revokedReason: 'passkey_removed' },
        });
        await tx.passkey.delete({ where: { id } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return { passkey: toPasskey(row), revokedSessions: count };
      }),
    recordUse: async (id, signCount, at) => {
      await this.prisma.passkey.updateMany({ where: { id }, data: { signCount: BigInt(signCount), lastUsedAt: at } });
    },
    createChallenge: async (input) =>
      translate(async () => {
        const row = await this.prisma.webauthnChallenge.create({
          data: { challenge: input.challenge, purpose: input.purpose, userId: input.userId, createdAt: input.at, expiresAt: input.expiresAt },
          select: { id: true },
        });
        return { id: row.id };
      }),
    consumeChallenge: async (id, purpose, userId, now) => {
      // D5: one conditional UPDATE, so of two presentations of the same challenge exactly one gets it.
      const rows = await this.prisma.$queryRaw<Array<{ challenge: string }>>`
        UPDATE webauthn_challenges SET "consumedAt" = ${now}
        WHERE id = ${id}::uuid AND purpose = ${purpose}::"WebauthnChallengePurpose" AND "consumedAt" IS NULL AND "expiresAt" > ${now}
          AND "userId" IS NOT DISTINCT FROM ${userId}::uuid
        RETURNING challenge`;
      return rows[0] ?? null;
    },
    pruneChallenges: async (before) => (await this.prisma.webauthnChallenge.deleteMany({ where: { expiresAt: { lt: before } } })).count,
    // MUT-370 (D1): the suggestion's state and the passkey count, one read.
    promptOf: async (userId) => {
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { passkeyPrompt: true, _count: { select: { passkeys: true } } } });
      return row && { prompt: resolvePasskeyPrompt(row.passkeyPrompt), passkeys: row._count.passkeys };
    },
    // MUT-370 (D2): under the person's row lock, so a Not now on two devices spends one offer.
    answerPrompt: async (userId, _action, at) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ passkeyPrompt: unknown }>>`SELECT "passkeyPrompt" FROM "users" WHERE "id" = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const passkeys = await tx.passkey.count({ where: { userId } });
        const prompt = applyPasskeyNotNow(locked.passkeyPrompt, at, passkeys);
        await tx.user.update({ where: { id: userId }, data: { passkeyPrompt: prompt as unknown as Prisma.InputJsonValue } });
        return { prompt, passkeys };
      }),
  };

  /**
   * MUT-235 (ADR-088). Both writes take the person's row lock first, so issues and redeems for one person
   * run one at a time: at most one open link, and of two redeems of one link exactly one claims it.
   * NO KEY UPDATE, like MUT-182's owner lock, so the lock never blocks an insert that references the user.
   */
  readonly accountSetup: AccountSetupRepository = {
    issue: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const [person] = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
          if (!person) throw new ForeignKeyViolation('account_setup_tokens.userId');
          // Re-checked under the lock, not only in the route, so a disable that lands first can never be followed by a fresh link.
          // MUT-367 (D9): a PENDING_REVIEW person owns the mailbox and may recover.
          if (!SETUP_LINK_STATUSES.has(person.status as UserStatus)) throw new StateConflict('user', 'USER_DISABLED');
          if (input.lock) {
            // Stamping passwordChangedAt makes the session check refuse a session a racing sign-in inserts after the lock.
            await tx.user.update({ where: { id: input.userId }, data: { passwordHash: null, passwordChangedAt: input.at, updatedAt: input.at } });
            await tx.session.updateMany({ where: { userId: input.userId, revokedAt: null }, data: { revokedAt: input.at, revokedReason: 'setup_link_lock' } });
            // MUT-434 review finding 1: a suspected takeover evicts the taker's agents too.
            await revokeOAuthGrantsAuditedInTx(tx, input.userId, input.at, input.audit[0]?.requestId ?? null);
          }
          // MUT-366 (review #2): a mailed (recovery) link replaces only earlier mailed links, so a stranger asking for a
          // reset can't kill the operator's open link; an operator link replaces all.
          await tx.accountSetupToken.updateMany({ where: { userId: input.userId, usedAt: null, cancelledAt: null, ...(input.mailed ? { mailed: true } : {}) }, data: { cancelledAt: input.at } });
          const row = await tx.accountSetupToken.create({
            data: { userId: input.userId, tokenDigest: input.tokenDigest, purpose: input.purpose, mailed: input.mailed ?? false, createdAt: input.at, expiresAt: input.expiresAt },
          });
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          return toPersonSetupLink(row);
        }),
      ),
    findByDigest: async (tokenDigest) => mapNullable(await this.prisma.accountSetupToken.findUnique({ where: { tokenDigest } }), toSetupLink),
    redeem: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const link = await tx.accountSetupToken.findUnique({ where: { tokenDigest: input.tokenDigest } });
          // MUT-366: a SIGNUP link has no person; it is redeemed through redeemSignup.
          if (!link?.userId) return null;
          const userId = link.userId;
          const [person] = await tx.$queryRaw<Array<{ status: string; emailVerifiedAt: Date | null }>>`SELECT status, "emailVerifiedAt" FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
          if (!person || !SETUP_LINK_STATUSES.has(person.status as UserStatus)) return null;
          const { count } = await tx.accountSetupToken.updateMany({
            where: { id: link.id, usedAt: null, cancelledAt: null, expiresAt: { gt: input.at } },
            data: { usedAt: input.at },
          });
          if (count === 0) return null;
          // MUT-366 (review #2): the password is set; any other open link (operator or mailed) is spent with it.
          await tx.accountSetupToken.updateMany({ where: { userId, usedAt: null, cancelledAt: null, id: { not: link.id } }, data: { cancelledAt: input.at } });
          const user = await tx.user.update({
            where: { id: userId },
            data: {
              passwordHash: input.passwordHash,
              passwordChangedAt: input.at,
              passwordChosen: input.passwordChosen ?? true,
              failedSignIns: 0,
              lockedUntil: null,
              updatedAt: input.at,
              // MUT-366 (D18): a mailed link reached the person through their mailbox.
              ...(link.mailed && person.emailVerifiedAt === null ? { emailVerifiedAt: input.at } : {}),
            },
          });
          await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: input.at, revokedReason: 'password_set' } });
          // MUT-434 review finding 1: a recovery (or any setup link) replaces the password, so every agent goes too.
          await revokeOAuthGrantsAuditedInTx(tx, userId, input.at, input.audit[0]?.requestId ?? null);
          if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
          // MUT-324: an operator reset after acceptance must still set the password, so an existing acceptance is kept.
          const accepted = await insertTermsAcceptance(tx, userId, input.terms, input.at);
          if (accepted && input.termsAudit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.termsAudit, input.at) });
          // MUT-2377 (ADR-728): their own marketing answer, under the user's row lock taken above.
          const consent = input.consentChange ? await recordConsentChangeTx(tx, { userId, ...input.consentChange }) : null;
          // MUT-2584: a connection the old password proved goes with that password. Under the row lock, which a sign-in
          // that is writing one waits for (sessions.create), so none made with the old password is left.
          const { count: unlinked } = await tx.barmajiyatIdentity.deleteMany({ where: { userId, proof: 'PASSWORD' } });
          if (unlinked > 0) await writeAudit(tx, input.unlinkAudit ?? [], input.at);
          if (input.identityLink) {
            const link = await linkIdentityTx(tx, { ...input.identityLink, userId, at: input.at, audit: [] });
            if (!link.linked) throw new StateConflict('barmajiyat_identity', link.reason);
          }
          return { ...toUser(user), ...(consent?.changed ? { consentChanged: true as const } : {}), ...(unlinked > 0 ? { identityUnlinked: true as const } : {}) };
        }),
      ),
    // MUT-366 (D12): issue and redeem of SIGNUP links serialise per address on a transaction-scoped advisory lock;
    // there is no user row to lock yet.
    issueSignup: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockSignupAddress(tx, input.email);
          // MUT-580: a new link asked without the code keeps the partner link of the newest open one it replaces.
          const inherited = input.partnerLinkId
            ? null
            : await tx.accountSetupToken.findFirst({ where: { purpose: 'SIGNUP', email: input.email, usedAt: null, cancelledAt: null, partnerLinkId: { not: null } }, orderBy: { createdAt: 'desc' }, select: { partnerLinkId: true } });
          await tx.accountSetupToken.updateMany({ where: { purpose: 'SIGNUP', email: input.email, usedAt: null, cancelledAt: null }, data: { cancelledAt: input.at } });
          const row = await tx.accountSetupToken.create({
            data: {
              email: input.email,
              locale: input.locale,
              tokenDigest: input.tokenDigest,
              purpose: 'SIGNUP',
              mailed: true,
              createdAt: input.at,
              expiresAt: input.expiresAt,
              domainClass: input.domainClass,
              domainReasons: input.domainReasons,
              partnerLinkId: input.partnerLinkId ?? inherited?.partnerLinkId ?? null,
              wantedPlan: input.wantedPlan?.plan ?? null,
              wantedPeriod: input.wantedPlan?.period ?? null,
              // MUT-2266: never inherited, like the wanted plan.
              acquisition: input.acquisition ? { ...input.acquisition } : Prisma.DbNull,
              // MUT-2318: never inherited, like the wanted plan.
              consent: input.consent ? { termsVersion: input.consent.termsVersion, marketingEmail: input.consent.marketingEmail } : Prisma.DbNull,
            },
          });
          return toSignupLink(row);
        }),
      ),
    redeemSignup: async (input) => {
      try {
        return await retryLostIdentityRace(() => translate(() =>
          this.prisma.$transaction(async (tx) => {
            const link = await tx.accountSetupToken.findUnique({ where: { tokenDigest: input.tokenDigest } });
            if (!link || link.purpose !== 'SIGNUP' || !link.email) return null;
            const signup = toSignupLink(link);
            await lockSignupAddress(tx, signup.email);
            if (await tx.user.findUnique({ where: { email: signup.email }, select: { id: true } })) return null;
            const { count } = await tx.accountSetupToken.updateMany({
              where: { id: link.id, usedAt: null, cancelledAt: null, expiresAt: { gt: input.at } },
              data: { usedAt: input.at },
            });
            if (count === 0) return null;
            const { user, personalOrganization } = await insertPerson(tx, {
              email: signup.email,
              displayName: input.displayName,
              passwordHash: input.passwordHash,
              locale: signup.locale,
              personal: input.personal,
              at: input.at,
              status: input.status,
              emailVerifiedAt: input.at,
              trialStartedAt: input.trialStartsAt,
              businessAt: input.businessAt ?? null,
              privateChosenAt: input.privateChosenAt ?? null,
              // MUT-1044: the phone's code-made account holds a random password nobody chose.
              passwordChosen: input.passwordChosen ?? true,
              signedUpVia: input.signedUpVia ?? null,
            });
            // MUT-2266: the site page that brought the sign-up, with the account.
            if (signup.acquisition) await tx.user.update({ where: { id: user.id }, data: { acquisition: { ...signup.acquisition } } });
            // MUT-367: a PENDING_REVIEW account waits on its review row, written with it.
            if (input.review) {
              await tx.signupReview.create({ data: { userId: user.id, domain: input.review.domain, classification: input.review.classification, reasons: input.review.reasons, createdAt: input.at } });
            }
            // MUT-1044: the phone's code-made account accepts the terms on first sign-in instead.
            if (input.terms) await insertTermsAcceptance(tx, user.id, input.terms, input.at);
            // MUT-580: the account's referral, with the account.
            if (input.referral) await insertReferralTx(tx, user.id, input.referral, input.at);
            // MUT-1753: the Barmajiyat account it starts from, with the account or not at all.
            const identity = input.identityLink ? await linkIdentityTx(tx, { ...input.identityLink, userId: user.id, at: input.at, audit: [] }) : null;
            if (identity && !identity.linked) throw new StateConflict('barmajiyat_identity', identity.reason);
            // MUT-2318 (ADR-724): the sign-up screen's marketing answer and its first history row, with the account.
            if (input.consentChange) await recordConsentChangeTx(tx, { userId: user.id, ...input.consentChange });
            const audit = input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id });
            if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, input.at) });
            return { user, personalOrganization };
          }),
        ));
      } catch (err) {
        // The operator created this address's account between our check and our insert: the link lost.
        if (err instanceof UniqueViolation && err.constraint.includes('email')) return null;
        throw err;
      }
    },
    pruneSignupLinks: async (expiredBefore) =>
      (await this.prisma.accountSetupToken.deleteMany({ where: { purpose: 'SIGNUP', usedAt: null, expiresAt: { lt: expiredBefore } } })).count,
  };

  /** MUT-2856: one person's money right, under the row lock of setRole and removeMember, so what is held can't change before the write. */
  private writeMoneyRight(input: SetMoneyRightInput, ownersOnTeam: readonly string[] = []): Promise<SetMoneyRightResult> {
    return translate(() =>
      this.prisma.$transaction(async (tx): Promise<SetMoneyRightResult> => {
        const { organizationId, userId, right, at } = input;
        await lockOrganization(tx, organizationId);
        const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { id: true, ownerUserId: true, personalOwnerUserId: true, firmOwnerUserId: true } });
        const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
        if (!organization || !person) return { kind: 'not_found' };
        const key = { userId_organizationId: { userId, organizationId } };
        const existing = mapNullable(await tx.membership.findUnique({ where: key }), toMembership);
        // MUT-2863: an ownership made through Malafat may end, while another owner who can act is left.
        const others = ownsThroughMalafat(existing)
          ? await tx.membership.findMany({ where: { organizationId, role: 'OWNER', userId: { in: ownersOnTeam.filter((id) => id !== userId) }, user: USABLE_ACCOUNT }, select: { userId: true } })
          : [];
        const refusal = moneyRightRefusal(organization, userId, existing, right, input.mayRaise, mayEndOwnership(organization, existing, others.map((o) => o.userId)));
        if (refusal) return refusal;
        const from = givenRightOf(existing);
        if (existing && from === right) return { kind: 'unchanged', membership: existing };
        const stored = storedMoneyRight(right);
        if (!existing) {
          const open = person.email ? await tx.firmInvitation.findFirst({ where: { organizationId, email: person.email, status: 'PENDING' } }) : null;
          const seat = seatRefusal(stored.role, await staffSeatsIn(tx, organizationId, at, open?.id ?? null), input.maxStaff);
          if (seat) return seat;
          if (open) {
            await tx.firmInvitation.update({ where: { id: open.id }, data: { status: 'REVOKED', decidedAt: at } });
            await writeAudit(tx, [invitationAudit(toFirmInvitation(open), 'invitation.revoked', input.audit.actorId!, input.audit.requestId ?? null)], at);
          }
          await startAccess(tx, { organizationId, userId, at });
        }
        const data = { ...stored, moneyRightByUserId: input.audit.actorType === 'USER' ? input.audit.actorId : null, moneyRightAt: at, ownerThroughMalafatAt: null };
        const row = existing ? await tx.membership.update({ where: key, data }) : await tx.membership.create({ data: { userId, organizationId, createdAt: at, ...data } });
        if (existing && existing.role !== stored.role) await endStaffPayroll(tx, organizationId, [userId]);
        // As `removeOwner`: a handover waiting for somebody who is no longer an owner ends.
        const handover = from === 'OWNER' ? await tx.ownerInvite.findFirst({ where: { organizationId, kind: 'HANDOVER', status: 'PENDING', targetUserId: userId } }) : null;
        if (handover) await tx.ownerInvite.update({ where: { id: handover.id }, data: { status: 'CANCELLED', endedAt: at } });
        const cancelled = handover ? [{ ...ownerInviteAudit(toOwnerInvite(handover), 'owner_invite.cancelled', null, input.audit.requestId ?? null, { reason: 'receiver_removed' }), actorType: input.audit.actorType, actorId: input.audit.actorId }] : [];
        await tx.auditEvent.createMany({ data: auditRows([{ ...input.audit, metadata: { ...(input.audit.metadata ?? {}), from, to: right } }, ...cancelled], at) });
        return { kind: 'set', membership: toMembership(row), from };
      }),
    );
  }

  /** MUT-2863: a new Partner of a Malafat firm becomes an owner, under the same lock as every other change of a role here. */
  private writeOwner(input: MakeOwnerInput): Promise<MakeOwnerResult> {
    return translate(() =>
      this.prisma.$transaction(async (tx): Promise<MakeOwnerResult> => {
        const { organizationId, userId, at } = input;
        await lockOrganization(tx, organizationId);
        const organization = await tx.organization.findUnique({ where: { id: organizationId }, select: { id: true, ownerUserId: true, personalOwnerUserId: true, firmOwnerUserId: true } });
        const person = await tx.user.findFirst({ where: { id: userId, ...USABLE_ACCOUNT }, select: { email: true } });
        if (!organization || !person) return { kind: 'not_found' };
        const members = (await tx.membership.findMany({ where: { organizationId } })).map(toMembership);
        const link = await tx.barmajiyatIdentity.findUnique({ where: { userId }, select: { uid: true } });
        const refusal = makeOwnerRefusal({ organization, by: members.find((m) => m.userId === input.byUserId) ?? null, userId, usable: true, linkedUid: link?.uid ?? null, uid: input.uid });
        if (refusal) return refusal;
        const existing = members.find((m) => m.userId === userId) ?? null;
        // An owner already, in whatever way: how they became one stays as it is written.
        if (existing?.role === 'OWNER') return { kind: 'unchanged', membership: existing };
        const invites = await tx.ownerInvite.findMany({ where: { organizationId, status: 'PENDING', kind: 'CO_OWNER', NOT: { inviteEmail: person.email } }, select: { kind: true, status: true, expiresAt: true } });
        const used = seatsUsed(members.filter((m) => m.role === 'OWNER').length, invites, at);
        if (used >= input.maxOwners) return { kind: 'owner_limit', used, cap: input.maxOwners };
        if (!existing) {
          const open = await tx.firmInvitation.findFirst({ where: { organizationId, email: person.email, status: 'PENDING' } });
          if (open) {
            await tx.firmInvitation.update({ where: { id: open.id }, data: { status: 'REVOKED', decidedAt: at } });
            await writeAudit(tx, [invitationAudit(toFirmInvitation(open), 'invitation.revoked', input.byUserId, input.audit.requestId ?? null)], at);
          }
          await startAccess(tx, { organizationId, userId, at });
        }
        // `moneyRightAt` is set with it, so a seat kept from Malafat's old list never undoes it (roleFromSeat).
        const data = { role: 'OWNER' as const, moneyRight: null, moneyRightByUserId: input.byUserId, moneyRightAt: at, ownerThroughMalafatAt: at };
        const row = existing
          ? await tx.membership.update({ where: { userId_organizationId: { userId, organizationId } }, data })
          : await tx.membership.create({ data: { userId, organizationId, createdAt: at, ...data } });
        if (existing) await endStaffPayroll(tx, organizationId, [userId]);
        await tx.auditEvent.createMany({ data: auditRows([{ ...input.audit, metadata: { ...(input.audit.metadata ?? {}), from: givenRightOf(existing), to: 'OWNER' } }], at) });
        return { kind: 'set', membership: toMembership(row) };
      }),
    );
  }

  readonly memberships: MembershipRepository = {
    grant: async (userId, organizationId, at) => {
      const where = { userId_organizationId: { userId, organizationId } };
      const existing = await this.prisma.membership.findUnique({ where });
      if (existing) return { membership: toMembership(existing), created: false };
      try {
        // MUT-960: firm.ts `roleForNewMembership`; an unknown organization falls through to the insert's ForeignKeyViolation.
        const membership = await translate(() => this.prisma.$transaction(async (tx) => {
          await startAccess(tx, { organizationId, userId, at });
          return tx.membership.create({ data: { userId, organizationId, role: await newMemberRoleIn(tx, organizationId), createdAt: at } });
        }));
        return { membership: toMembership(membership), created: true };
      } catch (err) {
        // Two concurrent grants: the loser reads the winner's row.
        if (!(err instanceof UniqueViolation)) throw err;
        const winner = await this.prisma.membership.findUniqueOrThrow({ where });
        return { membership: toMembership(winner), created: false };
      }
    },
    revoke: async (userId, organizationId) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.membership.deleteMany({ where: { userId, organizationId } });
        if (count > 0) await dropOfficeMember(tx, organizationId, userId);
        if (count > 0) await dropPersonalLeftovers(tx, organizationId, userId, new Date(), 'delete');
        return count > 0;
      }),
    grantOwner: (userId, organizationId, at, maxOwners, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-373: the row lock queues two grants (and a retype, OV3), so the owner count below can't be raced past.
          await lockOrganization(tx, organizationId);
          const organization = await tx.organization.findUnique({ where: { id: organizationId } });
          if (!organization) return { kind: 'not_found' as const };
          const members = await tx.membership.findMany({ where: { organizationId }, select: { userId: true, role: true } });
          const existing = members.find((m) => m.userId === userId) ?? null;
          // MUT-1098 (AC2): live invites hold their seats; the person's own invite (an operator adding someone already
          // invited) doesn't count twice.
          const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
          const invites = await tx.ownerInvite.findMany({ where: { organizationId, status: 'PENDING', kind: 'CO_OWNER', NOT: { inviteEmail: person?.email ?? '' } }, select: { kind: true, status: true, expiresAt: true } });
          const refusal = grantOwnerRefusal(organization, existing?.role ?? null, seatsUsed(ownerIdsOf(organization, members).length, invites, at), maxOwners);
          if (refusal) return refusal;
          if (existing) {
            const granted = await tx.auditEvent.findFirst({
              where: { organizationId, entityType: 'user', entityId: userId, action: 'membership.granted', metadata: { path: ['role'], equals: 'OWNER' } },
              select: { id: true },
            });
            if (!granted) await tx.auditEvent.createMany({ data: auditRows([audit], at) });
            // MUT-2863: from now on they own it in their own right.
            const row = await tx.membership.update({ where: { userId_organizationId: { userId, organizationId } }, data: { ownerThroughMalafatAt: null } });
            return { kind: 'granted' as const, membership: toMembership(row), created: false };
          }
          await startAccess(tx, { organizationId, userId, at });
          const membership = await tx.membership.create({ data: { userId, organizationId, role: 'OWNER', createdAt: at } });
          await tx.auditEvent.createMany({ data: auditRows([audit], at) });
          return { kind: 'granted' as const, membership: toMembership(membership), created: true };
        }),
      ),
    removeOwner: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await tx.organization.findUnique({ where: { id: input.organizationId } });
          if (!organization) return { kind: 'not_found' as const };
          const roleOf = async (userId: string) =>
            (await tx.membership.findUnique({ where: { userId_organizationId: { userId, organizationId: input.organizationId } }, select: { role: true } }))?.role ?? null;
          const decision = removeOwnerDecision(organization, input, await roleOf(input.actorId), await roleOf(input.userId));
          if (decision.kind !== 'removed') return decision;
          await tx.membership.deleteMany({ where: { userId: input.userId, organizationId: input.organizationId } });
          // MUT-1549: a member who leaves an office hands its clients back to the owners.
          await dropOfficeMember(tx, input.organizationId, input.userId);
          // MUT-834 (A4): removing the receiver, or the receiver leaving, ends a pending handover to them.
          const handover = await tx.ownerInvite.findFirst({ where: { organizationId: input.organizationId, kind: 'HANDOVER', status: 'PENDING', targetUserId: input.userId } });
          if (handover) await tx.ownerInvite.update({ where: { id: handover.id }, data: { status: 'CANCELLED', endedAt: input.at } });
          const revoked = await dropPersonalLeftovers(tx, input.organizationId, input.userId, input.at, addressesAfterRemoval(input));
          await tx.auditEvent.createMany({
            data: auditRows([...revoked.map((i) => invitationAudit(i, 'invitation.revoked', input.actorId, input.requestId)), ownerRemovedAudit(input, decision.reason), ...(handover ? [ownerInviteAudit(toOwnerInvite(handover), 'owner_invite.cancelled', input.actorId, input.requestId, { reason: 'receiver_removed' })] : [])], input.at),
          });
          return decision;
        }),
      ),
    handOver: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<HandOverResult> => {
          await lockOrganization(tx, input.organizationId);
          const organization = await tx.organization.findUnique({ where: { id: input.organizationId } });
          if (!organization) return { kind: 'not_found' };
          const refusal = await handoverRefusalTx(tx, organization, input.fromUserId, input.toUserId, input.maxOwnedProfiles, input.businessCap);
          if (refusal) return refusal;
          const fromUserId = profileOwnerOf(organization)!;
          const handedOver = await handOverTx(tx, { organizationId: input.organizationId, fromUserId, toUserId: input.toUserId, at: input.at, keepFrom: true });
          await tx.auditEvent.createMany({ data: auditRows([ownerTransferredAudit(input.organizationId, fromUserId, input.toUserId, input.reason, input.actor)], input.at) });
          return { kind: 'handed_over', organization: handedOver, fromUserId };
        }),
      ),
    // MUT-305 (§2.9): the row lock queues two role changes (and a grant or removal), so the owner count can't be raced past.
    setRole: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await teamOrganizationIn(tx, input.organizationId);
          if (!organization) return { kind: 'not_found' as const };
          const members = await tx.membership.findMany({ where: { organizationId: input.organizationId }, select: { userId: true, role: true, moneyRightAt: true } });
          const member = members.find((m) => m.userId === input.userId);
          const current = member?.role ?? null;
          const refusal = setRoleRefusal(organization, input.userId, current, input.role, members.filter((m) => m.role === 'OWNER').length);
          if (refusal) return refusal;
          const key = { userId_organizationId: { userId: input.userId, organizationId: input.organizationId } };
          if (!current) return { kind: 'not_found' as const };
          if (current === input.role && !member?.moneyRightAt) return { kind: 'unchanged' as const, membership: toMembership(await tx.membership.findUniqueOrThrow({ where: key })) };
          // MUT-2856: a role an owner sets replaces the money right given before it.
          const row = await tx.membership.update({ where: key, data: { role: input.role, moneyRight: null, moneyRightByUserId: null, moneyRightAt: null, ownerThroughMalafatAt: null } });
          if (current !== input.role) await endStaffPayroll(tx, input.organizationId, [input.userId]);
          await tx.auditEvent.createMany({ data: auditRows([roleChangedAudit(input.audit, current, input.role)], input.at) });
          return { kind: 'updated' as const, membership: toMembership(row), from: current };
        }),
      ),
    // MUT-1893: the same row lock as an invitation, so the two can't both take the last seat.
    addFromTeam: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<AddFromTeamResult> => {
          const { organizationId, userId, role, at } = input;
          await lockOrganization(tx, organizationId);
          const organization = await teamOrganizationIn(tx, organizationId);
          const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
          if (!organization || !person) return { kind: 'not_found' };
          const team = teamRefusal(organization);
          if (team) return team;
          if (await tx.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } }, select: { userId: true } })) return { kind: 'already_member' };
          // Their own open invitation gives way to the role, so the two never hold two seats.
          const open = person.email ? await tx.firmInvitation.findFirst({ where: { organizationId, email: person.email, status: 'PENDING' } }) : null;
          const seat = seatRefusal(role, await staffSeatsIn(tx, organizationId, at, open?.id ?? null), input.maxStaff);
          if (seat) return seat;
          if (open) {
            await tx.firmInvitation.update({ where: { id: open.id }, data: { status: 'REVOKED', decidedAt: at } });
            await writeAudit(tx, [invitationAudit(toFirmInvitation(open), 'invitation.revoked', input.audit.actorId!, input.audit.requestId ?? null)], at);
          }
          await startAccess(tx, { organizationId, userId, at });
          const membership = await tx.membership.create({ data: { userId, organizationId, role, createdAt: at } });
          await tx.auditEvent.createMany({ data: auditRows([{ ...input.audit, metadata: { ...(input.audit.metadata ?? {}), role } }], at) });
          return { kind: 'added', membership: toMembership(membership) };
        }),
      ),
    setMoneyRight: (input) => this.writeMoneyRight(input),
    lowerMoneyRight: ({ ownersOnTeam, ...input }) => this.writeMoneyRight({ ...input, mayRaise: false, maxStaff: null }, ownersOnTeam),
    makeOwner: (input) => this.writeOwner(input),
    // MUT-306: the same row lock as setRole, so a removal and a role change can't both pass the owner count.
    removeMember: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, input.organizationId);
          const organization = await teamOrganizationIn(tx, input.organizationId);
          if (!organization) return { kind: 'not_found' as const };
          const members = await tx.membership.findMany({ where: { organizationId: input.organizationId }, select: { userId: true, role: true } });
          const current = members.find((m) => m.userId === input.userId)?.role ?? null;
          const refusal = removeMemberRefusal(organization, input.userId, current, members.filter((m) => m.role === 'OWNER').length, input.byTeam);
          if (refusal) return refusal;
          await tx.membership.deleteMany({ where: { userId: input.userId, organizationId: input.organizationId } });
          if (input.byTeam) {
            await endStaffPayroll(tx, input.organizationId, [input.userId]);
            const tenants = await tx.integration.findMany({ where: { organizationId: input.organizationId }, select: { externalTenantId: true } });
            await revokeOAuthGrantsWhereInTx(tx, { userId: input.userId, tenantId: { in: tenants.map((t) => t.externalTenantId) } }, 'member_removed', input.at, []);
          }
          // MUT-1549: a member who leaves an office hands its clients back to the owners.
          await dropOfficeMember(tx, input.organizationId, input.userId);
          const revoked = await dropPersonalLeftovers(tx, input.organizationId, input.userId, input.at, addressesAfterRemoval({ userId: input.userId, actorId: input.audit.actorId, byTeam: input.byTeam }));
          const actorId = input.audit.actorId;
          const ended = actorId ? revoked.map((i) => invitationAudit(i, 'invitation.revoked', actorId, input.audit.requestId ?? null)) : [];
          await tx.auditEvent.createMany({ data: auditRows([{ ...input.audit, metadata: { ...(input.audit.metadata ?? {}), role: current! } }, ...ended], input.at) });
          return { kind: 'removed' as const, role: current! };
        }),
      ),
    listOwnersOf: async (organizationIds) => {
      if (organizationIds.length === 0) return [];
      const rows = await this.prisma.membership.findMany({
        where: { organizationId: { in: [...organizationIds] }, role: 'OWNER' },
        select: { organizationId: true, userId: true, createdAt: true, user: { select: { displayName: true, email: true } } },
        orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }],
      });
      return rows.map((r) => ({ organizationId: r.organizationId, userId: r.userId, displayName: r.user.displayName, email: r.user.email, createdAt: r.createdAt }));
    },
    find: async (userId, organizationId) =>
      mapNullable(await this.prisma.membership.findUnique({ where: { userId_organizationId: { userId, organizationId } } }), toMembership),
    listByUser: async (userId) =>
      (await this.prisma.membership.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { organizationId: 'asc' }] })).map(toMembership),
    listByUsers: async (userIds) =>
      (await this.prisma.membership.findMany({ where: { userId: { in: [...userIds] } }, orderBy: [{ createdAt: 'asc' }, { organizationId: 'asc' }] })).map(toMembership),
    listByOrganization: async (organizationId) =>
      (await this.prisma.membership.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { userId: 'asc' }] })).map(toMembership),
  };

  readonly integrations: IntegrationRepository = {
    findByOrganizationAndProvider: (organizationId, provider) =>
      this.prisma.integration.findUnique({ where: { organizationId_provider: { organizationId, provider } } }),
    findByProviderAndTenant: (provider, externalTenantId) =>
      this.prisma.integration.findUnique({ where: { provider_externalTenantId: { provider, externalTenantId } } }),
    listByOrganization: (organizationId) => this.prisma.integration.findMany({ where: { organizationId } }),
    listByOrganizationsAndProvider: (organizationIds, provider) => this.prisma.integration.findMany({ where: { organizationId: { in: [...organizationIds] }, provider } }),
    connect: (input) =>
      translate(async () => {
        // MUT-593 (ADR-254 D10): a new tenant, or coming back after a disconnect, starts with Malafat access off.
        const existing = await this.prisma.integration.findUnique({ where: { organizationId_provider: { organizationId: input.organizationId, provider: input.provider } } });
        const resetDelegation = existing !== null && (existing.externalTenantId !== input.externalTenantId || existing.status === 'DISCONNECTED');
        return this.prisma.integration.upsert({
          where: { organizationId_provider: { organizationId: input.organizationId, provider: input.provider } },
          create: {
            organizationId: input.organizationId,
            provider: input.provider,
            externalTenantId: input.externalTenantId,
            displayName: input.displayName,
            status: 'CONNECTED',
            connectedByApiKeyId: input.connectedByApiKeyId,
            connectedAt: input.at,
          },
          update: {
            externalTenantId: input.externalTenantId,
            displayName: input.displayName,
            status: 'CONNECTED',
            connectedByApiKeyId: input.connectedByApiKeyId,
            connectedAt: input.at,
            disconnectedAt: null,
            ...(resetDelegation ? { delegationEnabledAt: null, delegationEnabledBy: null } : {}),
          },
        });
      }),
    disconnect: (id, at) =>
      this.prisma.$transaction(async (tx) => {
        await tx.integration.updateMany({ where: { id }, data: { status: 'DISCONNECTED', disconnectedAt: at } });
        const integration = await tx.integration.findUnique({ where: { id } });
        // MUT-593 (ADR-254 §4.7): every person's delegated access to the tenant ends with the connection.
        // MUT-1843: none is ever made for an app that only reads, and its tenant id is the profile's own: never end another app's.
        if (integration && !readsEntitlementsOnly(integration.provider)) await revokeOAuthGrantsWhereInTx(tx, { tenantId: integration.externalTenantId }, 'integration_disconnected', at, []);
        return integration;
      }),
    setDelegation: ({ id, enabled, by, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const existing = await tx.integration.findUnique({ where: { id } });
        if (!existing) return null;
        const integration = await tx.integration.update({
          where: { id },
          data: enabled ? { delegationEnabledAt: existing.delegationEnabledAt ?? at, delegationEnabledBy: by } : { delegationEnabledAt: null, delegationEnabledBy: null },
        });
        const grantsRevoked = enabled ? 0 : await revokeOAuthGrantsWhereInTx(tx, { tenantId: integration.externalTenantId }, 'delegation_disabled', at, []);
        // MUT-960: nothing more to turn on: a Malafat-fed firm's roles apply through `memberSyncAt` (firm.ts `teamFeaturesOn`).
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return { integration, grantsRevoked };
      }),
    setReturnHosts: ({ id, hosts, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        if (!(await tx.integration.findUnique({ where: { id } }))) return null;
        const integration = await tx.integration.update({ where: { id }, data: { returnHosts: hosts } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return integration;
      }),
    fixLinksOf: async (organizationId, provider) => {
      const row = await this.prisma.integration.findUnique({ where: { organizationId_provider: { organizationId, provider } }, select: { malafatFixLinks: true } });
      const links = row?.malafatFixLinks as FixLinkTemplates | null | undefined;
      return links && typeof links.brand === 'string' && typeof links.invoicing === 'string' ? { brand: links.brand, invoicing: links.invoicing } : null;
    },
    setFixLinks: async ({ id, links }) => (await this.prisma.integration.updateMany({ where: { id }, data: { malafatFixLinks: { brand: links.brand, invoicing: links.invoicing } } })).count > 0,
    matterLinkOf: async (organizationId, provider) => (await this.prisma.integration.findUnique({ where: { organizationId_provider: { organizationId, provider } }, select: { matterUrlTemplate: true } }))?.matterUrlTemplate ?? null,
    setMatterLink: async ({ organizationId, id, template }) => (await this.prisma.integration.updateMany({ where: { id, organizationId }, data: { matterUrlTemplate: template } })).count > 0,
  };

  readonly externalIdentities: ExternalIdentityRepository = {
    syncMembers: ({ organizationId, tenantId, members, at, audit, roleAudit }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // The firm's row lock serializes two syncs of one firm, so a diff is never computed over a half-written one.
          const [org] = await tx.$queryRaw<Array<{ id: string; memberSyncAt: Date | null }>>`SELECT id, "memberSyncAt" FROM organizations WHERE id = ${organizationId}::uuid FOR NO KEY UPDATE`;
          if (!org) throw new ForeignKeyViolation('external_identities.organizationId');
          const existing = new Map((await tx.externalIdentity.findMany({ where: { provider: 'MALAFAT', tenantId } })).map((r) => [r.subject, r]));
          const listed = new Map(members.map((m) => [m.subject, m]));
          const result: MemberSyncResult = { added: 0, changed: 0, removed: 0, pending: 0 };
          const roleChanges: AuditEventInput[] = [];
          for (const m of listed.values()) {
            const seat = existing.get(m.subject);
            if (!seat || seat.removedAt) result.added++;
            else if (seat.malafatRole !== m.role) result.changed++;
            const row = await tx.externalIdentity.upsert({
              where: { provider_tenantId_subject: { provider: 'MALAFAT', tenantId, subject: m.subject } },
              create: { provider: 'MALAFAT', tenantId, subject: m.subject, organizationId, email: m.email, malafatRole: m.role, createdAt: at, updatedAt: at, ...heldMarketingColumns(m.marketingEmail) },
              // MUT-2375: held for a pending seat only; absent leaves what is held.
              update: { email: m.email, malafatRole: m.role, organizationId, removedAt: null, updatedAt: at, ...(seat?.userId ? {} : heldMarketingColumns(m.marketingEmail)) },
            });
            if (row.userId) {
              const role = membershipRoleOf(m.role);
              const before = await tx.membership.findUnique({ where: { userId_organizationId: { userId: row.userId, organizationId } }, select: { role: true, moneyRight: true } });
              await upsertSeatMembershipInTx(tx, row.userId, organizationId, role, at, 'LIST');
              // MUT-2856: a right that ends with the list is written down too.
              if (before && (before.role !== role || before.moneyRight)) roleChanges.push(memberSyncRoleChangeAudit(organizationId, row.userId, before.role, role, roleAudit ?? SYSTEM_ACTOR));
            } else result.pending++;
          }
          for (const seat of existing.values()) {
            if (seat.removedAt || listed.has(seat.subject)) continue;
            await tx.externalIdentity.update({ where: { id: seat.id }, data: { removedAt: at, updatedAt: at, ...NO_HELD_MARKETING } });
            result.removed++;
            if (seat.userId) {
              await tx.membership.deleteMany({ where: { userId: seat.userId, organizationId } });
              // MUT-2781: nothing stays open to them; their addresses are kept, paused.
              await dropPersonalLeftovers(tx, organizationId, seat.userId, at, 'pause');
              await endStaffPayroll(tx, organizationId, [seat.userId]);
              await revokeOAuthGrantsWhereInTx(tx, { userId: seat.userId, tenantId }, 'member_removed', at, []);
            }
          }
          if (!org.memberSyncAt) await tx.organization.update({ where: { id: organizationId }, data: { memberSyncAt: at } });
          const rows = [...audit, ...roleChanges];
          if (rows.length > 0) await tx.auditEvent.createMany({ data: auditRows(rows, at) });
          return result;
        }),
      ),
    findBySubject: async (provider, tenantId, subject) => mapNullable(await this.prisma.externalIdentity.findUnique({ where: { provider_tenantId_subject: { provider, tenantId, subject } } }), toExternalIdentity),
    listByUser: async (userId) => (await this.prisma.externalIdentity.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toExternalIdentity),
    listByOrganization: async (organizationId) =>
      (await this.prisma.externalIdentity.findMany({ where: { organizationId, removedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toExternalIdentity),
    claim: ({ provider, tenantId, subject, userId, at, audit }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-2856: the firm's lock before the seat, as syncMembers takes them, so a money right isn't written in between.
          const seat = await tx.externalIdentity.findUnique({ where: { provider_tenantId_subject: { provider, tenantId, subject } }, select: { organizationId: true } });
          if (seat?.organizationId) await lockOrganization(tx, seat.organizationId);
          // D7: the conditional update is the claim; a second first sign-in finds userId set and changes nothing.
          const { count } = await tx.externalIdentity.updateMany({ where: { provider, tenantId, subject, userId: null, removedAt: null }, data: { userId, linkedAt: at, updatedAt: at, ...NO_HELD_MARKETING } });
          const row = await tx.externalIdentity.findUnique({ where: { provider_tenantId_subject: { provider, tenantId, subject } } });
          if (count === 0 || !row) return { claimed: false, identity: mapNullable(row, toExternalIdentity) };
          // A link with no firm (the tenant isn't bound to MTB3A) makes no membership.
          if (row.organizationId) await upsertSeatMembershipInTx(tx, userId, row.organizationId, membershipRoleOf(row.malafatRole as MalafatRole), at, 'SIGN_IN');
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
          return { claimed: true, identity: toExternalIdentity(row) };
        }),
      ),
    link: (input) =>
      this.prisma.$transaction(async (tx) => {
        const where = { provider_tenantId_subject: { provider: input.provider, tenantId: input.tenantId, subject: input.subject } };
        const seat = await tx.externalIdentity.findUnique({ where });
        if (seat?.userId && seat.userId !== input.userId) return { kind: 'elsewhere' as const };
        if (seat?.userId === input.userId) return { kind: 'linked' as const, identity: toExternalIdentity(seat) };
        let row;
        if (seat) {
          // MUT-2856: the firm's lock before the seat, as syncMembers takes them.
          if (seat.organizationId) await lockOrganization(tx, seat.organizationId);
          // The claim is conditional, so a second consent racing this one finds it linked and reads 'elsewhere' or 'linked'.
          const { count } = await tx.externalIdentity.updateMany({ where: { id: seat.id, userId: null }, data: { userId: input.userId, linkedAt: input.at, updatedAt: input.at, ...NO_HELD_MARKETING } });
          row = await tx.externalIdentity.findUniqueOrThrow({ where });
          if (count === 0) return row.userId === input.userId ? { kind: 'linked' as const, identity: toExternalIdentity(row) } : { kind: 'elsewhere' as const };
          if (row.organizationId && !row.removedAt) await upsertSeatMembershipInTx(tx, input.userId, row.organizationId, seatRoleAtSignIn(membershipRoleOf(row.malafatRole as MalafatRole), membershipRoleOf(input.malafatRole), input.rightsGiven === true), input.at, input.rightsGiven ? 'SIGN_IN_RIGHTS' : 'SIGN_IN');
        } else {
          try {
            row = await tx.externalIdentity.create({
              data: { provider: input.provider, tenantId: input.tenantId, subject: input.subject, organizationId: input.organizationId, email: input.email, malafatRole: input.malafatRole, userId: input.userId, linkedAt: input.at, createdAt: input.at, updatedAt: input.at },
            });
          } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return { kind: 'elsewhere' as const };
            throw err;
          }
        }
        if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
        return { kind: 'linked' as const, identity: toExternalIdentity(row) };
      }),
  };

  readonly businessTeams = prismaBusinessTeams(() => this.prisma);
  readonly businessSetup = prismaBusinessSetup(() => this.prisma);
  readonly billingDetails = prismaBillingDetails(() => this.prisma);
  readonly barmajiyatIdentities: BarmajiyatIdentityRepository = {
    findByUid: async (uid) => mapNullable(await this.prisma.barmajiyatIdentity.findUnique({ where: { uid } }), toBarmajiyatIdentity),
    findByUser: async (userId) => mapNullable(await this.prisma.barmajiyatIdentity.findUnique({ where: { userId } }), toBarmajiyatIdentity),
    link: async (input) => {
      return retryLostIdentityRace(() => translate(() => this.prisma.$transaction(async (tx) => {
        if (input.session) {
          // The person's row first, as a password reset and a disable take it: whichever commits first wins.
          const [owner] = await tx.$queryRaw<Array<{ passwordHash: string | null; status: string; operatorAt: Date | null }>>`SELECT "passwordHash", status, "operatorAt" FROM users WHERE id = ${input.userId}::uuid FOR SHARE`;
          const [session] = await tx.$queryRaw<Array<{ revokedAt: Date | null }>>`SELECT "revokedAt" FROM sessions WHERE id = ${input.session.id}::uuid AND "userId" = ${input.userId}::uuid FOR SHARE`;
          if (!owner || owner.passwordHash !== input.session.passwordHash || owner.status !== 'ACTIVE' || owner.operatorAt !== null || !session || session.revokedAt !== null) throw new StateConflict('user', 'CREDENTIAL_CHANGED');
        }
        return linkIdentityTx(tx, input);
      })));
    },
    noteEmail: async (uid, email) => {
      await this.prisma.barmajiyatIdentity.updateMany({ where: { uid, OR: [{ email: null }, { email: { not: email } }] }, data: { email } });
    },
    unlink: ({ userId, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.barmajiyatIdentity.findUnique({ where: { userId } });
        // Conditional, so of two at once one removes it and writes the audit.
        if (!row || (await tx.barmajiyatIdentity.deleteMany({ where: { id: row.id } })).count === 0) return null;
        await writeAudit(tx, audit, at);
        return toBarmajiyatIdentity(row);
      }),
  };

  readonly malafatSignIns: MalafatSignInRepository = {
    create: async (input) =>
      toMalafatSignIn(
        await this.prisma.malafatSignIn.create({
          data: { stateDigest: input.stateDigest, codeVerifier: input.codeVerifier, tenantSlug: input.tenantSlug, client: input.client, appChallenge: input.appChallenge, createdAt: input.at, expiresAt: input.expiresAt },
        }),
      ),
    claimCallback: async (stateDigest, at) => {
      const { count } = await this.prisma.malafatSignIn.updateMany({ where: { stateDigest, callbackAt: null, expiresAt: { gt: at } }, data: { callbackAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.malafatSignIn.findUnique({ where: { stateDigest } }), toMalafatSignIn);
    },
    recordResult: async ({ id, facts, outcome, userId, resultDigest, resultExpiresAt }) => {
      await this.prisma.malafatSignIn.update({ where: { id }, data: { facts: facts as unknown as Prisma.InputJsonValue, outcome, userId, resultDigest, resultExpiresAt } });
    },
    claimResult: async (resultDigest, at) => {
      const { count } = await this.prisma.malafatSignIn.updateMany({ where: { resultDigest, resultUsedAt: null, resultExpiresAt: { gt: at } }, data: { resultUsedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.malafatSignIn.findUnique({ where: { resultDigest } }), toMalafatSignIn);
    },
    issueTicket: async ({ id, ticketDigest, ticketExpiresAt }) => {
      await this.prisma.malafatSignIn.update({ where: { id }, data: { ticketDigest, ticketExpiresAt } });
    },
    findByTicket: async (ticketDigest, at) =>
      mapNullable(await this.prisma.malafatSignIn.findFirst({ where: { ticketDigest, completedAt: null, ticketExpiresAt: { gt: at } } }), toMalafatSignIn),
    proveLink: async ({ id, userId, at, secondStep }) => {
      await this.prisma.malafatSignIn.update({ where: { id }, data: { userId, linkProvenAt: at, linkSecondStep: secondStep ?? null } });
    },
    claimCompletion: async (ticketDigest, at) => {
      const { count } = await this.prisma.malafatSignIn.updateMany({ where: { ticketDigest, completedAt: null, ticketExpiresAt: { gt: at } }, data: { completedAt: at } });
      return count === 0 ? null : mapNullable(await this.prisma.malafatSignIn.findUnique({ where: { ticketDigest } }), toMalafatSignIn);
    },
  };

  readonly audit: AuditRepository = {
    append: async (event) => {
      const row = await this.prisma.auditEvent.create({
        data: {
          organizationId: event.organizationId,
          actorType: event.actorType,
          actorId: event.actorId,
          action: event.action,
          entityType: event.entityType,
          entityId: event.entityId,
          metadata: event.metadata === undefined ? Prisma.JsonNull : (event.metadata as Prisma.InputJsonValue),
          requestId: event.requestId,
        },
      });
      return { ...event, id: row.id, createdAt: row.createdAt };
    },
    listByOrganization: async (organizationId, limit) =>
      (
        await this.prisma.auditEvent.findMany({ where: { organizationId }, orderBy: { createdAt: 'desc' }, take: limit })
      ).map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        actorType: r.actorType,
        actorId: r.actorId,
        action: r.action,
        entityType: r.entityType,
        entityId: r.entityId,
        ...(r.metadata && typeof r.metadata === 'object' ? { metadata: r.metadata as JsonObject } : {}),
        requestId: r.requestId,
        createdAt: r.createdAt,
      })),
    list: async (organizationId, filter: AuditFilter, page) => {
      const rows = await this.prisma.auditEvent.findMany({
        where: { organizationId, ...entityTypeWhere(filter), ...(filter.entityId ? { entityId: filter.entityId } : {}), ...actionWhere(filter), ...cursorWhere(page) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows.map(toAuditEvent), page);
    },
    countSince: (filter, since) => this.prisma.auditEvent.count({ where: { entityType: filter.entityType, entityId: filter.entityId, action: filter.action, createdAt: { gte: since } } }),
    changedSince: async (organizationId, entityTypes, since) =>
      (await this.prisma.auditEvent.findFirst({ where: { organizationId, entityType: { in: [...entityTypes] }, createdAt: { gt: since } }, select: { id: true } })) !== null,
  };

  // MUT-992 (ADR-396): payroll's files share the table; `attachments` never reads or changes a payroll kind (API_FILE).
  readonly attachments: AttachmentRepository = {
    create: async (input: Omit<CreateAttachmentInput, 'storageKey'>, at) => asAttachment(await this.prisma.attachment.create({ data: { ...input, storageKey: '', status: 'PENDING_UPLOAD', createdAt: at } as Prisma.AttachmentUncheckedCreateInput })),
    setKey: async (organizationId, id, storageKey) => {
      const { count } = await this.prisma.attachment.updateMany({ where: { id, organizationId, ...API_FILE }, data: { storageKey } });
      return count === 1 ? asAttachmentOrNull(await this.prisma.attachment.findUnique({ where: { id } })) : null;
    },
    getById: async (organizationId, id) => asAttachmentOrNull(await this.prisma.attachment.findFirst({ where: { id, organizationId, deletedAt: null, ...API_FILE } })),
    list: async (organizationId, filter: AttachmentFilter, page) => {
      const rows = await this.prisma.attachment.findMany({
        where: {
          organizationId,
          ...API_FILE,
          status: 'READY',
          deletedAt: null,
          // MUT-2176: a paper belongs to an issued document, never to this list.
          paperKind: null,
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.projectId ? { projectId: filter.projectId } : {}),
          ...(filter.paymentId ? { paymentId: filter.paymentId } : {}),
          ...(filter.kind ? { kind: filter.kind } : {}),
          ...cursorWhere(page),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows.map(asAttachment), page);
    },
    complete: async (organizationId, id, at, generation) => {
      // MUT-56 (OV-7): the generation rides the same conditional UPDATE as the flip, so no later writer can race it.
      await this.prisma.attachment.updateMany({ where: { id, organizationId, deletedAt: null, status: 'PENDING_UPLOAD', ...API_FILE }, data: { status: 'READY', completedAt: at, objectGeneration: generation ?? null } });
      return asAttachmentOrNull(await this.prisma.attachment.findFirst({ where: { id, organizationId, deletedAt: null, ...API_FILE } }));
    },
    softDelete: async (organizationId, id, at) => {
      await this.prisma.attachment.updateMany({ where: { id, organizationId, deletedAt: null, ...API_FILE }, data: { deletedAt: at } });
      return asAttachmentOrNull(await this.prisma.attachment.findFirst({ where: { id, organizationId, ...API_FILE } }));
    },
    createPaper: async (input, at) => {
      const created = await this.attachments.create(input, at);
      return (await this.attachments.setKey(created.organizationId, created.id, storageKey(created.organizationId, created.id))) ?? created;
    },
    completePaper: (organizationId, id, at, generation) => this.attachments.complete(organizationId, id, at, generation),
    createOwnEntryFile: async (input, at) => {
      const entry = await this.prisma.payment.findFirst({ where: { id: input.paymentId ?? '', organizationId: input.organizationId }, select: { id: true } });
      return entry ? this.attachments.createPaper(input, at) : null;
    },
    completeOwnEntryFile: (organizationId, id, at, generation) => this.attachments.complete(organizationId, id, at, generation),
    listUnplaced: async (organizationId, limit) =>
      (await this.prisma.attachment.findMany({ where: { organizationId, ...UNPLACED }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(asAttachment),
    countUnplaced: (organizationId) => this.prisma.attachment.count({ where: { organizationId, ...UNPLACED } }),
    placeOnCustomer: async (organizationId, id, customerId) => {
      const { count } = await this.prisma.attachment.updateMany({ where: { id, organizationId, ...UNPLACED }, data: { customerId, paperKind: null } });
      return count === 1 ? asAttachmentOrNull(await this.prisma.attachment.findUnique({ where: { id } })) : null;
    },
    removeUnplaced: async (organizationId, id, at) => {
      const { count } = await this.prisma.attachment.updateMany({ where: { id, organizationId, ...UNPLACED }, data: { deletedAt: at } });
      return count === 1 ? asAttachmentOrNull(await this.prisma.attachment.findUnique({ where: { id } })) : null;
    },
    papersOf: async (organizationId, issuedDocumentId, limit) =>
      (await this.prisma.attachment.findMany({ where: { organizationId, issuedDocumentId, deletedAt: null, ...API_FILE }, orderBy: [{ linkedAt: 'asc' }, { id: 'asc' }], take: limit })).map(asAttachment),
    countPapers: (organizationId, issuedDocumentId) => this.prisma.attachment.count({ where: { organizationId, issuedDocumentId, deletedAt: null, ...API_FILE } }),
    linkPaper: async (organizationId, id, link) => {
      const { count } = await this.prisma.attachment.updateMany({
        where: { id, organizationId, deletedAt: null, issuedDocumentId: null, paperKind: { not: null }, ...API_FILE },
        data: { issuedDocumentId: link.issuedDocumentId, paperKind: link.paperKind, invoiceNumber: link.number, invoiceDate: link.date, linkedAt: link.at, linkedByUserId: link.userId },
      });
      const row = count === 1 ? await this.prisma.attachment.findUnique({ where: { id } }) : null;
      return row ? { kind: 'linked' as const, paper: asAttachment(row) } : { kind: 'not_found' as const };
    },
    unlinkPaper: async (organizationId, id, issuedDocumentId) => {
      const { count } = await this.prisma.attachment.updateMany({
        where: { id, organizationId, issuedDocumentId, deletedAt: null, ...API_FILE },
        data: { issuedDocumentId: null, linkedAt: null, linkedByUserId: null },
      });
      const row = count === 1 ? await this.prisma.attachment.findUnique({ where: { id } }) : null;
      return row ? { kind: 'unlinked' as const, paper: asAttachment(row) } : { kind: 'not_found' as const };
    },
  };

  readonly scans: ScanRepository = prismaScans(() => this.prisma);

  readonly idempotency: IdempotencyRepository = {
    claim: async ({ organizationId, key, operation, fingerprint, at, staleBefore }): Promise<IdempotencyClaim> => {
      try {
        await this.prisma.idempotencyKey.create({
          data: { organizationId, key, operation, fingerprint, status: 'PENDING', createdAt: at },
        });
        return { kind: 'new' };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
      const existing = await this.prisma.idempotencyKey.findUnique({ where: { organizationId_key: { organizationId, key } } });
      if (!existing) return { kind: 'in_progress' }; // deleted between insert and read: treat as racing
      const outcome = resolveClaim(existing, operation, fingerprint);
      if (outcome === 'replay') {
        return {
          kind: 'replay',
          record: {
            organizationId: existing.organizationId,
            key: existing.key,
            operation: existing.operation,
            fingerprint: existing.fingerprint,
            status: existing.status,
            responseStatus: existing.responseStatus,
            responseBody: existing.responseBody,
            createdAt: existing.createdAt,
            completedAt: existing.completedAt,
          },
        };
      }
      if (outcome === 'in_progress' && staleBefore && existing.createdAt < staleBefore) {
        // Two at once: the one that still finds the old time has it.
        const taken = await this.prisma.idempotencyKey.updateMany({ where: { organizationId, key, status: 'PENDING', createdAt: existing.createdAt }, data: { createdAt: at } });
        return { kind: taken.count === 1 ? 'new' : 'in_progress' };
      }
      return { kind: outcome }; // 'new' is unreachable: `existing` is non-null here, and resolveClaim only returns 'new' when it isn't
    },
    complete: async ({ organizationId, key, responseStatus, responseBody, at }) => {
      await this.prisma.idempotencyKey.updateMany({
        where: { organizationId, key },
        data: { status: 'COMPLETED', responseStatus, responseBody: responseBody as Prisma.InputJsonValue, completedAt: at },
      });
    },
    fail: async ({ organizationId, key }) => {
      await this.prisma.idempotencyKey.deleteMany({ where: { organizationId, key } });
    },
    get: async (organizationId, key) => {
      const r = await this.prisma.idempotencyKey.findUnique({ where: { organizationId_key: { organizationId, key } } });
      if (!r) return null;
      return { organizationId: r.organizationId, key: r.key, operation: r.operation, fingerprint: r.fingerprint, status: r.status, responseStatus: r.responseStatus, responseBody: r.responseBody, createdAt: r.createdAt, completedAt: r.completedAt };
    },
  };

  /** MUT-131: same contract as `idempotency`, keyed by user instead of organization. */
  readonly userIdempotency: UserIdempotencyRepository = {
    claim: async ({ userId, key, operation, fingerprint, at, staleBefore }): Promise<UserIdempotencyClaim> => {
      try {
        await this.prisma.userIdempotencyKey.create({
          data: { userId, key, operation, fingerprint, status: 'PENDING', createdAt: at },
        });
        return { kind: 'new' };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
      const existing = await this.prisma.userIdempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
      if (!existing) return { kind: 'in_progress' }; // deleted between insert and read: treat as racing
      const outcome = resolveClaim(existing, operation, fingerprint);
      if (outcome === 'replay') {
        return {
          kind: 'replay',
          record: {
            userId: existing.userId,
            key: existing.key,
            operation: existing.operation,
            fingerprint: existing.fingerprint,
            status: existing.status,
            responseStatus: existing.responseStatus,
            responseBody: existing.responseBody,
            createdAt: existing.createdAt,
            completedAt: existing.completedAt,
          },
        };
      }
      if (outcome === 'in_progress' && staleBefore && existing.createdAt < staleBefore) {
        // Two at once: the one that still finds the old time has it.
        const taken = await this.prisma.userIdempotencyKey.updateMany({ where: { userId, key, status: 'PENDING', createdAt: existing.createdAt }, data: { createdAt: at } });
        return { kind: taken.count === 1 ? 'new' : 'in_progress' };
      }
      return { kind: outcome }; // 'new' is unreachable: `existing` is non-null here, and resolveClaim only returns 'new' when it isn't
    },
    complete: async ({ userId, key, responseStatus, responseBody, at }) => {
      await this.prisma.userIdempotencyKey.updateMany({
        where: { userId, key },
        data: { status: 'COMPLETED', responseStatus, responseBody: responseBody as Prisma.InputJsonValue, completedAt: at },
      });
    },
    fail: async ({ userId, key }) => {
      await this.prisma.userIdempotencyKey.deleteMany({ where: { userId, key } });
    },
    get: async (userId, key) => {
      const r = await this.prisma.userIdempotencyKey.findUnique({ where: { userId_key: { userId, key } } });
      if (!r) return null;
      return { userId: r.userId, key: r.key, operation: r.operation, fingerprint: r.fingerprint, status: r.status, responseStatus: r.responseStatus, responseBody: r.responseBody, createdAt: r.createdAt, completedAt: r.completedAt };
    },
  };

  readonly externalReferences: ExternalReferenceRepository = {
    link: (input, at) => translate(() => this.prisma.externalReference.create({ data: { ...input, createdAt: at } })),
    findByExternalId: (organizationId, provider, entityType, externalId) =>
      this.prisma.externalReference.findUnique({
        where: { organizationId_provider_entityType_externalId: { organizationId, provider, entityType, externalId } },
      }),
    findByExternalIds: (organizationId, provider, entityType, externalIds) =>
      this.prisma.externalReference.findMany({ where: { organizationId, provider, entityType, externalId: { in: externalIds } } }),
    findByEntities: (organizationId, entityType, entityIds) =>
      this.prisma.externalReference.findMany({ where: { organizationId, entityType, entityId: { in: entityIds } } }),
  };

  /** MUT-2007: `saved_items`. */
  readonly savedItems: SavedItemRepository = {
    create: async (organizationId, item, createdByUserId, cap, at) =>
      this.prisma.$transaction(async (tx) => {
        // One writer per profile at a time, so the cap and the duplicate guard cannot race.
        await tx.$queryRaw`SELECT 1 FROM "organizations" WHERE "id" = ${organizationId}::uuid FOR UPDATE`;
        const same = await tx.savedItem.findFirst({ where: { organizationId, archivedAt: null, currency: item.currency, unitPriceMinor: item.unitPriceMinor, nameKeys: { hasSome: item.nameKeys } } });
        if (same) return { kind: 'exists' as const, item: savedItemOf(same) };
        const used = await tx.savedItem.count({ where: { organizationId, archivedAt: null } });
        if (cap !== null && used >= cap) return { kind: 'cap' as const, used };
        const row = await tx.savedItem.create({ data: { organizationId, names: item.names as Prisma.InputJsonObject, nameKeys: item.nameKeys, searchText: item.searchText, kind: item.kind, unitPriceMinor: item.unitPriceMinor, currency: item.currency, pricesIncludeVat: item.pricesIncludeVat, vatExempt: item.vatExempt, unit: item.unit, createdByUserId, createdAt: at } });
        return { kind: 'created' as const, item: savedItemOf(row) };
      }),
    getById: async (organizationId, id) => {
      const row = await this.prisma.savedItem.findFirst({ where: { id, organizationId } });
      return row ? savedItemOf(row) : null;
    },
    list: async (organizationId, { search, currency, includeArchived }, limit) => {
      const rows = await this.prisma.savedItem.findMany({
        where: { organizationId, ...(includeArchived ? {} : { archivedAt: null }), ...(currency ? { currency } : {}), ...(search ? { searchText: { contains: search } } : {}) },
        orderBy: [{ lastUsedAt: { sort: 'desc', nulls: 'last' } }, { useCount: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
        take: limit,
      });
      return rows.map(savedItemOf);
    },
    update: async (organizationId, id, expectedVersion, patch, at) =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.savedItem.findFirst({ where: { id, organizationId } });
        if (!row) return { kind: 'not_found' as const };
        if (row.version !== expectedVersion) return { kind: 'conflict' as const, item: savedItemOf(row) };
        const next = { ...savedItemOf(row), ...patch };
        if (!row.archivedAt) {
          const same = await tx.savedItem.findFirst({ where: { organizationId, id: { not: id }, archivedAt: null, currency: next.currency, unitPriceMinor: next.unitPriceMinor, nameKeys: { hasSome: next.nameKeys } } });
          if (same) return { kind: 'exists' as const, item: savedItemOf(same) };
        }
        const saved = await tx.savedItem.update({ where: { id }, data: { names: next.names as Prisma.InputJsonObject, nameKeys: next.nameKeys, searchText: next.searchText, kind: next.kind, unitPriceMinor: next.unitPriceMinor, currency: next.currency, pricesIncludeVat: next.pricesIncludeVat, vatExempt: next.vatExempt, unit: next.unit, version: { increment: 1 }, updatedAt: at } });
        return { kind: 'updated' as const, item: savedItemOf(saved) };
      }),
    setArchived: async (organizationId, id, archived, at) => {
      const row = await this.prisma.savedItem.findFirst({ where: { id, organizationId } });
      if (!row) return null;
      if (!!row.archivedAt === archived) return savedItemOf(row);
      return savedItemOf(await this.prisma.savedItem.update({ where: { id }, data: { archivedAt: archived ? at : null, version: { increment: 1 }, updatedAt: at } }));
    },
    countLive: async (organizationId) => this.prisma.savedItem.count({ where: { organizationId, archivedAt: null } }),
    touch: async (organizationId, ids, at) => {
      if (ids.length === 0) return;
      await this.prisma.savedItem.updateMany({ where: { organizationId, id: { in: [...new Set(ids)] } }, data: { useCount: { increment: 1 }, lastUsedAt: at } });
    },
  };

  /** MUT-2043 (ADR-630): `customer_reminders`, one row per customer, upserted. */
  readonly customerReminders: CustomerReminderRepository = {
    record: async (input) => {
      const customer = await this.prisma.customer.findFirst({ where: { id: input.customerId, organizationId: input.organizationId, status: 'ACTIVE' }, select: { id: true } });
      if (!customer) return null;
      return this.prisma.$transaction(async (tx) => {
        const row = await tx.customerReminderLog.create({ data: { organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, receivableIds: [...input.receivableIds], channel: input.channel, messageLanguage: input.messageLanguage, remindedAt: input.at, remindedByUserId: input.userId, sequenceId: input.sequenceId ?? null, stage: input.stage ?? null, registered: input.registered ?? null, ...(input.prevLink ? { prevLinkState: { linkId: input.prevLink.linkId, payMethodIds: input.prevLink.payMethodIds, payDetailsUntil: input.prevLink.payDetailsUntil?.toISOString() ?? null, language: input.prevLink.language } } : {}) } });
        await tx.customerReminder.upsert({ where: { customerId: input.customerId }, create: { customerId: input.customerId, organizationId: input.organizationId, remindedAt: input.at, remindedByUserId: input.userId }, update: { remindedAt: input.at, remindedByUserId: input.userId } });
        return reminderLogOf(row);
      });
    },
    undo: async ({ organizationId, id, userId, at, windowMs }) =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.customerReminderLog.findFirst({ where: { id, organizationId, remindedByUserId: userId, undoneAt: null } });
        if (!row || at.getTime() - row.remindedAt.getTime() > windowMs) return false;
        await tx.customerReminderLog.update({ where: { id }, data: { undoneAt: at } });
        // MUT-2275: the link goes back to what it said before this reminder (a revoked link stays revoked).
        const prev = row.prevLinkState as { linkId: string; payMethodIds: string[] | null; payDetailsUntil: string | null; language: string } | null;
        if (prev) await tx.statementLink.updateMany({ where: { id: prev.linkId, organizationId, revokedAt: null }, data: { payMethodIds: prev.payMethodIds ?? [], payDetailsUntil: prev.payDetailsUntil ? new Date(prev.payDetailsUntil) : null, language: prev.language } });
        const left = await tx.customerReminderLog.findFirst({ where: { organizationId, customerId: row.customerId, undoneAt: null }, orderBy: { remindedAt: 'desc' } });
        if (left) await tx.customerReminder.update({ where: { customerId: row.customerId }, data: { remindedAt: left.remindedAt, remindedByUserId: left.remindedByUserId ?? userId } });
        else await tx.customerReminder.deleteMany({ where: { customerId: row.customerId } });
        return true;
      }),
    history: async (organizationId, customerId, { currency, limit }) => {
      const rows = await this.prisma.customerReminderLog.findMany({ where: { organizationId, customerId, undoneAt: null, channel: { in: [...SENT_REMINDER_CHANNELS] }, ...(currency ? { currency } : {}) }, orderBy: { remindedAt: 'desc' }, take: limit });
      return rows.map(reminderLogOf);
    },
    lastByCurrency: async (organizationId, customerId) => {
      const rows = await this.prisma.customerReminderLog.findMany({ where: { organizationId, customerId, undoneAt: null, channel: { in: [...SENT_REMINDER_CHANNELS] } }, orderBy: { remindedAt: 'desc' } });
      const out = new Map<string, CustomerReminderLogRecord>();
      for (const r of rows) if (!out.has(r.currency)) out.set(r.currency, reminderLogOf(r));
      return out;
    },
    logOf: async (organizationId, customerId, currency) => {
      const rows = await this.prisma.customerReminderLog.findMany({ where: { organizationId, customerId, currency, undoneAt: null }, orderBy: [{ remindedAt: 'asc' }, { id: 'asc' }] });
      return rows.map(reminderLogOf);
    },
    stepsOf: async (organizationId, sequenceIds) => {
      const out = new Map<string, CustomerReminderLogRecord[]>();
      if (sequenceIds.length === 0) return out;
      const rows = await this.prisma.customerReminderLog.findMany({ where: { organizationId, sequenceId: { in: [...new Set(sequenceIds)] }, undoneAt: null }, orderBy: [{ remindedAt: 'asc' }, { id: 'asc' }] });
      for (const r of rows) out.set(r.sequenceId!, [...(out.get(r.sequenceId!) ?? []), reminderLogOf(r)]);
      return out;
    },
    markReminded: async ({ organizationId, customerId, userId, at }) => {
      const customer = await this.prisma.customer.findFirst({ where: { id: customerId, organizationId, status: 'ACTIVE' }, select: { id: true } });
      if (!customer) return false;
      await this.prisma.customerReminder.upsert({ where: { customerId }, create: { customerId, organizationId, remindedAt: at, remindedByUserId: userId }, update: { remindedAt: at, remindedByUserId: userId } });
      return true;
    },
    lastRemindedOf: async (organizationId, customerIds) => {
      if (customerIds.length === 0) return new Map();
      const rows = await this.prisma.customerReminder.findMany({ where: { organizationId, customerId: { in: [...customerIds] } }, select: { customerId: true, remindedAt: true } });
      return new Map(rows.map((r) => [r.customerId, r.remindedAt]));
    },
  };

  /** MUT-2339: `collection_push_log`, the person's last push day. The update or the insert wins once per day. */
  readonly collectionPushLog: CollectionPushLogRepository = {
    claim: async (userId, day, at) => {
      if ((await this.prisma.collectionPushLog.updateMany({ where: { userId, sentOn: { not: day } }, data: { sentOn: day, updatedAt: at } })).count > 0) return true;
      return (await this.prisma.collectionPushLog.createMany({ data: [{ userId, sentOn: day, updatedAt: at }], skipDuplicates: true })).count > 0;
    },
  };

  /** MUT-2341: `home_dismissals`, one row per profile, person and item. */
  readonly homeDismissals: HomeDismissalRepository = {
    listOf: (organizationId, userId) => this.prisma.homeDismissal.findMany({ where: { organizationId, userId }, select: { item: true, until: true } }),
    put: async ({ organizationId, userId, item, until, at }) => {
      await this.prisma.homeDismissal.upsert({ where: { organizationId_userId_item: { organizationId, userId, item } }, create: { organizationId, userId, item, until, updatedAt: at }, update: { until, updatedAt: at } });
    },
    remove: async (organizationId, userId, item) => (await this.prisma.homeDismissal.deleteMany({ where: { organizationId, userId, item } })).count > 0,
  };

  /** MUT-2322 (epic MUT-2321): `collection_policies`, one optional row per profile, versioned. */
  readonly collectionPolicies: CollectionPolicyRepository = {
    get: async (organizationId) => {
      const row = await this.prisma.collectionPolicy.findUnique({ where: { organizationId } });
      return row ? collectionPolicyOf(row) : null;
    },
    put: async ({ organizationId, expectedVersion, policy, userId, at }) => {
      const org = await this.prisma.organization.findUnique({ where: { id: organizationId }, select: { id: true } });
      if (!org) return { kind: 'not_found' as const };
      const data = { stages: policy.stages === null ? Prisma.DbNull : (policy.stages as unknown as Prisma.InputJsonValue), autoStart: policy.autoStart, minDaysBetweenSteps: policy.minDaysBetweenSteps, caseMinDaysOverdue: policy.caseMinDaysOverdue, caseMinAmount: policy.caseMinAmount === null ? Prisma.DbNull : (policy.caseMinAmount as Prisma.InputJsonValue), caseMinAttempts: policy.caseMinAttempts, defaultLevel: policy.defaultLevel, version: expectedVersion + 1, updatedAt: at, updatedByUserId: userId };
      if (expectedVersion === 1) {
        // The first write: a row at version 2, unless one appeared meanwhile.
        const created = await this.prisma.collectionPolicy.createMany({ data: [{ organizationId, ...data }], skipDuplicates: true });
        if (created.count === 1) return { kind: 'updated' as const, record: collectionPolicyOf(await this.prisma.collectionPolicy.findUniqueOrThrow({ where: { organizationId } })) };
      } else {
        const { count } = await this.prisma.collectionPolicy.updateMany({ where: { organizationId, version: expectedVersion }, data });
        if (count === 1) return { kind: 'updated' as const, record: collectionPolicyOf(await this.prisma.collectionPolicy.findUniqueOrThrow({ where: { organizationId } })) };
      }
      const current = await this.prisma.collectionPolicy.findUnique({ where: { organizationId } });
      return { kind: 'stale' as const, record: current ? collectionPolicyOf(current) : { organizationId, ...policy, version: 1, updatedAt: at, updatedByUserId: null } };
    },
    autoStartProfiles: async () => (await this.prisma.collectionPolicy.findMany({ where: { autoStart: true }, select: { organizationId: true }, orderBy: { organizationId: 'asc' } })).map((r) => r.organizationId),
  };

  /** MUT-2322: `collection_sequences`; one open per customer and currency (a partial unique index). */
  readonly collectionSequences: CollectionSequenceRepository = {
    start: async ({ organizationId, customerId, currency, anchorOn, userId, at }) => {
      const customer = await this.prisma.customer.findFirst({ where: { id: customerId, organizationId, status: 'ACTIVE' }, select: { id: true } });
      if (!customer) return { kind: 'not_found' as const };
      const open = () => this.prisma.collectionSequence.findFirst({ where: { organizationId, customerId, currency, state: { not: 'ENDED' } } });
      const existing = await open();
      if (existing) return { kind: 'exists' as const, record: collectionSequenceOf(existing) };
      try {
        const row = await this.prisma.collectionSequence.create({ data: { organizationId, customerId, currency, state: 'ACTIVE', anchorOn, startedAt: at, startedByUserId: userId, version: 1, createdAt: at, updatedAt: at } });
        return { kind: 'created' as const, record: collectionSequenceOf(row) };
      } catch (err) {
        // Two starts at once: the partial unique index keeps one; the other reads it.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
        const won = await open();
        if (!won) throw err;
        return { kind: 'exists' as const, record: collectionSequenceOf(won) };
      }
    },
    get: async (organizationId, id) => {
      const row = await this.prisma.collectionSequence.findFirst({ where: { id, organizationId } });
      return row ? collectionSequenceOf(row) : null;
    },
    openOf: async (organizationId, customerId) =>
      (await this.prisma.collectionSequence.findMany({ where: { organizationId, customerId, state: { not: 'ENDED' } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(collectionSequenceOf),
    latestOf: async (organizationId, customerId, currency) => {
      const row = await this.prisma.collectionSequence.findFirst({ where: { organizationId, customerId, currency }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
      return row ? collectionSequenceOf(row) : null;
    },
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const data: Prisma.CollectionSequenceUpdateManyMutationInput = { state: patch.state, version: { increment: 1 }, updatedAt: at };
      if (patch.anchorOn !== undefined) data.anchorOn = patch.anchorOn;
      if (patch.pausedAt !== undefined) data.pausedAt = patch.pausedAt;
      if (patch.pauseReason !== undefined) data.pauseReason = patch.pauseReason;
      if (patch.promisedOn !== undefined) data.promisedOn = patch.promisedOn;
      if (patch.endedAt !== undefined) data.endedAt = patch.endedAt;
      if (patch.endReason !== undefined) data.endReason = patch.endReason;
      const { count } = await this.prisma.collectionSequence.updateMany({ where: { id, organizationId, version: expectedVersion }, data });
      const row = await this.prisma.collectionSequence.findFirst({ where: { id, organizationId } });
      if (!row) return { kind: 'not_found' as const };
      return count === 1 ? { kind: 'updated' as const, record: collectionSequenceOf(row) } : { kind: 'stale' as const, record: collectionSequenceOf(row) };
    },
    list: async (organizationId, filter, page) => {
      const rows = await this.prisma.collectionSequence.findMany({ where: { organizationId, state: { in: [...filter.states] }, ...cursorWhere(page) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: page.limit + 1 });
      return toPage(rows.map(collectionSequenceOf), page);
    },
    listOpen: async (page) => {
      const rows = await this.prisma.collectionSequence.findMany({ where: { state: { not: 'ENDED' }, ...cursorWhere(page) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: page.limit + 1 });
      return toPage(rows.map(collectionSequenceOf), page);
    },
  };

  /** MUT-2083 (ADR-631): `notification_events`, unique per (person, event key). */
  readonly notifications: NotificationRepository = {
    record: async ({ userId, profileId, kind, eventKey, subjectRef, at, replace }) => {
      const { count } = await this.prisma.notificationEvent.createMany({ data: [{ userId, profileId, kind, eventKey, subjectRef, createdAt: at }], skipDuplicates: true });
      if (count === 0 && replace) await this.prisma.notificationEvent.updateMany({ where: { userId, eventKey }, data: { subjectRef, readAt: null } });
      return count > 0;
    },
    recentOf: async (userId, since, limit) => {
      const rows = await this.prisma.notificationEvent.findMany({ where: { userId, kind: { not: 'request' }, createdAt: { gt: since } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit });
      return rows.map((r) => ({ id: r.id, userId: r.userId, profileId: r.profileId, kind: r.kind as NotificationReminderKind, subjectRef: r.subjectRef, eventKey: r.eventKey, createdAt: r.createdAt, readAt: r.readAt }));
    },
    hasUnread: async (userId, since) => (await this.prisma.notificationEvent.findFirst({ where: { userId, kind: { not: 'request' }, readAt: null, createdAt: { gt: since } }, select: { id: true } })) !== null,
    markRead: async (userId, id, at) => {
      const row = await this.prisma.notificationEvent.findFirst({ where: { id, userId, kind: { not: 'request' } }, select: { id: true } });
      if (!row) return false;
      await this.prisma.notificationEvent.updateMany({ where: { id, readAt: null }, data: { readAt: at } });
      return true;
    },
    markAllRead: async (userId, at) => {
      await this.prisma.notificationEvent.updateMany({ where: { userId, kind: { not: 'request' }, readAt: null }, data: { readAt: at } });
    },
    markRequestRead: async ({ userId, requestKey, at }) => {
      await this.prisma.notificationEvent.createMany({ data: [{ userId, profileId: null, kind: 'request', eventKey: requestKey, subjectRef: null, createdAt: at, readAt: at }], skipDuplicates: true });
    },
    readRequestKeys: async (userId, requestKeys) => {
      if (requestKeys.length === 0) return new Set();
      const rows = await this.prisma.notificationEvent.findMany({ where: { userId, kind: 'request', eventKey: { in: [...requestKeys] } }, select: { eventKey: true } });
      return new Set(rows.map((r) => r.eventKey));
    },
  };

  readonly customers: CustomerRepository = {
    create: (input, at, reference) => translate(() => this.prisma.$transaction((tx) => createCustomerTx(tx, input, at, reference))),
    getById: (organizationId, id) => (isWalkInSalesCustomer(organizationId, id) ? Promise.resolve(null) : this.prisma.customer.findFirst({ where: { id, organizationId } })),
    findByTaxId: (organizationId, taxId) => this.prisma.customer.findFirst({ where: { organizationId, taxId, status: 'ACTIVE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    findByName: (organizationId, name) => this.prisma.customer.findFirst({ where: { organizationId, name, status: 'ACTIVE', id: { not: walkInSalesCustomerIdOf(organizationId) } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    listRecent: (organizationId, limit) => this.prisma.customer.findMany({ where: { organizationId, status: 'ACTIVE', id: { not: walkInSalesCustomerIdOf(organizationId) } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit }),
    namesOf: async (organizationId, ids) =>
      new Map(ids.length ? (await this.prisma.customer.findMany({ where: { organizationId, id: { in: [...ids] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name] as const) : []),
    // One statement: the window count is the whole matching set, the row the first of it.
    withoutTaxId: async (organizationId) => {
      const [row] = await this.prisma.$queryRaw<{ id: string; count: bigint }[]>`
        SELECT "id", count(*) OVER () AS "count" FROM "customers"
        WHERE "organizationId" = ${organizationId}::uuid AND "status" = 'ACTIVE' AND "id" <> ${walkInSalesCustomerIdOf(organizationId)}::uuid AND ("taxId" IS NULL OR "taxId" = '')
        ORDER BY "name", "id" LIMIT 1`;
      return row ? { count: Number(row.count), first: { id: row.id } } : { count: 0, first: null };
    },
    collectionLevelOf: async (organizationId, id) => (await this.prisma.customer.findFirst({ where: { id, organizationId }, select: { collectionLevel: true } }))?.collectionLevel ?? null,
    // Raw, so Prisma's @updatedAt handling leaves the customer's own `updatedAt` alone.
    setCollectionLevel: async (organizationId, id, level) => (await this.prisma.$executeRaw`UPDATE "customers" SET "collectionLevel" = ${level} WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid`) === 1,
    list: async (organizationId, filter, page) => {
      const ids = await this.entityIdsForExternal(organizationId, 'CUSTOMER', filter);
      if (ids !== null && ids.length === 0) return { items: [], nextCursor: null };
      const rows = await this.prisma.customer.findMany({
        where: {
          organizationId,
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.q ? { name: { contains: filter.q, mode: 'insensitive' as const } } : {}),
          // MUT-1177: the hidden walk-in client is in no list. Under AND, so neither filter replaces the other or the cursor's OR.
          AND: [{ id: { not: walkInSalesCustomerIdOf(organizationId) } }, ...(ids ? [{ id: { in: ids } }] : [])],
          ...cursorWhere(page),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows, page);
    },
    update: async (organizationId, id, expectedVersion, patch, at): Promise<UpdateResult<CustomerRecord>> => {
      const data: Prisma.CustomerUpdateManyMutationInput = { version: { increment: 1 }, updatedAt: at };
      if (patch.name !== undefined) data.name = patch.name;
      if (patch.email !== undefined) data.email = patch.email;
      if (patch.phone !== undefined) data.phone = patch.phone;
      if (patch.notes !== undefined) data.notes = patch.notes;
      if (patch.vatTreatment !== undefined) data.vatTreatment = patch.vatTreatment;
      if (patch.taxId !== undefined) data.taxId = patch.taxId;
      if (patch.address !== undefined) data.address = patch.address;
      if (patch.country !== undefined) data.country = patch.country;
      if (patch.documentsPreference !== undefined) data.documentsPreference = patch.documentsPreference;
      if (patch.kind !== undefined) data.kind = patch.kind;
      if (patch.contactName !== undefined) data.contactName = patch.contactName;
      if (isWalkInSalesCustomer(organizationId, id)) return { kind: 'not_found' };
      const { count } = await this.prisma.customer.updateMany({ where: { id, organizationId, version: expectedVersion }, data });
      const record = await this.prisma.customer.findFirst({ where: { id, organizationId } });
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
    },
    archive: async (organizationId, id, at) => {
      if (isWalkInSalesCustomer(organizationId, id)) return null;
      await this.prisma.customer.updateMany({
        where: { id, organizationId, status: 'ACTIVE' },
        data: { status: 'ARCHIVED', archivedAt: at, version: { increment: 1 }, updatedAt: at },
      });
      return this.prisma.customer.findFirst({ where: { id, organizationId } });
    },
  };

  readonly projects: ProjectRepository = {
    takeEarlierIncome: (organizationId, projectId, at, auditFor) =>
      this.prisma.$transaction(async (tx) => {
        const none = { paymentIds: [], receivableIds: [] };
        const project = await tx.project.findFirst({ where: { id: projectId, organizationId } });
        if (!project?.customerId) return none;
        const { customerId } = project;
        if ((await tx.project.count({ where: { organizationId, customerId, isMatter: true, id: { not: projectId }, createdAt: { lte: project.createdAt } } })) > 0) return none;
        // Held until this commits, so a month can't close under it.
        const [books] = await tx.$queryRaw<Array<{ closedThroughMonth: string | null }>>`SELECT "closedThroughMonth" FROM organizations WHERE id = ${organizationId}::uuid FOR SHARE`;
        const closedThroughMonth = books?.closedThroughMonth ?? null;
        const loose = { organizationId, customerId, projectId: null, createdAt: { lte: project.createdAt }, ...(project.currency ? { currency: project.currency } : {}) };
        // Dates are ISO text: every day of the closed month sorts below `-99`.
        const open = closedThroughMonth === null ? {} : { gt: `${closedThroughMonth}-99` };
        const payments = await tx.payment.updateManyAndReturn({ where: { ...loose, status: 'POSTED', receivedOn: open }, data: { projectId, version: { increment: 1 }, updatedAt: at }, select: { id: true } });
        const receivables = await tx.receivable.updateManyAndReturn({ where: { ...loose, deletedAt: null, agreementId: null, postingDate: open }, data: { projectId, version: { increment: 1 } }, select: { id: true } });
        const taken = { paymentIds: payments.map((p) => p.id), receivableIds: receivables.map((r) => r.id) };
        await writeAudit(tx, auditFor(taken), at);
        return taken;
      }),
    create: (input, at, reference, capacity) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          if (input.customerId !== null) {
            const customer = await tx.customer.findFirst({ where: { id: input.customerId, organizationId: input.organizationId }, select: { id: true } });
            if (!customer) throw new ForeignKeyViolation('projects.customerId');
          } else if (capacity) {
            // MUT-1456: the org row lock serializes concurrent creates, so the count and the insert can't interleave past the cap.
            await lockOrganization(tx, input.organizationId);
            if ((await tx.project.count({ where: { organizationId: input.organizationId, customerId: null, archivedAt: null } })) >= capacity.noCustomerCap) throw new InsufficientCapacity(input.organizationId);
          }
          const { nameUnique, ...data } = input;
          if (nameUnique && input.customerId !== null) await claimProjectName(tx, input.organizationId, input.customerId, input.name);
          const row = await tx.project.create({ data: { ...data, createdAt: at, updatedAt: at } });
          if (reference) {
            await tx.externalReference.create({
              data: { organizationId: input.organizationId, entityType: 'PROJECT', entityId: row.id, ...reference, createdAt: at },
            });
          }
          return row;
        }),
      ),
    getById: (organizationId, id) => this.prisma.project.findFirst({ where: { id, organizationId } }),
    officeMatter: async ({ name, ...key }, at) => {
      const find = () => this.prisma.project.findFirst({ where: key });
      let found = await find();
      if (!found) {
        const customer = await this.prisma.customer.findFirst({ where: { id: key.customerId, organizationId: key.organizationId }, select: { id: true } });
        if (!customer) throw new ForeignKeyViolation('projects.customerId');
        try {
          return await translate(() => this.prisma.project.create({ data: { ...key, name, createdAt: at, updatedAt: at } }));
        } catch (err) {
          // Another first use won the unique (organization, client, customer, currency): that one is the matter.
          if (!(err instanceof UniqueViolation)) throw err;
          found = (await find())!;
        }
      }
      if (found.status !== 'ARCHIVED') return found;
      await this.prisma.project.updateMany({ where: { ...key, id: found.id, status: 'ARCHIVED' }, data: { status: 'ACTIVE', archivedAt: null, version: { increment: 1 }, updatedAt: at } });
      return (await find())!;
    },
    list: async (organizationId, filter, page) => {
      const ids = await this.entityIdsForExternal(organizationId, 'PROJECT', filter);
      if (ids !== null && ids.length === 0) return { items: [], nextCursor: null };
      const rows = await this.prisma.project.findMany({
        where: {
          organizationId,
          officeClientId: null,
          ...projectKindWhere(filter.kind ?? 'matters'),
          ...(filter.mattersOnly ? { isMatter: true } : {}),
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.currency ? { currency: filter.currency } : {}),
          ...(ids ? { id: { in: ids } } : {}),
          ...cursorWhere(page),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows, page);
    },
    update: async (organizationId, id, expectedVersion, patch, at): Promise<UpdateResult<ProjectRecord>> => {
      const data: Prisma.ProjectUpdateManyMutationInput = { version: { increment: 1 }, updatedAt: at };
      if (patch.name !== undefined) data.name = patch.name;
      if (patch.currency !== undefined) data.currency = patch.currency;
      if (patch.vatTreatment !== undefined) data.vatTreatment = patch.vatTreatment;
      if (patch.startOn !== undefined) data.startOn = patch.startOn;
      if (patch.endOn !== undefined) data.endOn = patch.endOn;
      if (patch.notes !== undefined) data.notes = patch.notes;
      const { count } = await translate(() =>
        this.prisma.$transaction(async (tx) => {
          const current = patch.nameUnique && patch.name !== undefined ? await tx.project.findFirst({ where: { id, organizationId }, select: { customerId: true } }) : null;
          if (current?.customerId) await claimProjectName(tx, organizationId, current.customerId, patch.name!, id);
          return tx.project.updateMany({ where: { id, organizationId, version: expectedVersion }, data });
        }),
      );
      const record = await this.prisma.project.findFirst({ where: { id, organizationId } });
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
    },
    archive: async (organizationId, id, at) => {
      await this.prisma.project.updateMany({
        where: { id, organizationId, status: 'ACTIVE' },
        data: { status: 'ARCHIVED', archivedAt: at, version: { increment: 1 }, updatedAt: at },
      });
      return this.prisma.project.findFirst({ where: { id, organizationId } });
    },
    hasMatters: async (organizationId) => (await this.prisma.project.findFirst({ where: { organizationId, isMatter: true }, select: { id: true } })) !== null,
    countActiveByCustomer: (organizationId, customerId) => this.prisma.project.count({ where: { organizationId, customerId, status: 'ACTIVE' } }),
    hasPostedActivity: async (organizationId, id) => (await this.prisma.agreement.count({ where: { organizationId, projectId: id } })) > 0,
    findActiveByName: (organizationId, customerId, name, exceptId) =>
      this.prisma.project.findFirst({
        where: activeProjectNamed(organizationId, customerId, name, exceptId),
      }),
    unarchive: (organizationId, id, at, capacity) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const project = await tx.project.findFirst({ where: { id, organizationId } });
          if (!project) return null;
          if (project.status === 'ACTIVE') return project;
          if (project.customerId === null) {
            await lockOrganization(tx, organizationId);
            if ((await tx.project.count({ where: { organizationId, customerId: null, archivedAt: null } })) >= capacity.noCustomerCap) return null;
          } else {
            await claimProjectName(tx, organizationId, project.customerId, project.name, id);
          }
          await tx.project.updateMany({ where: { id, organizationId, status: 'ARCHIVED' }, data: { status: 'ACTIVE', archivedAt: null, version: { increment: 1 }, updatedAt: at } });
          return tx.project.findFirst({ where: { id, organizationId } });
        }),
      ),
    entryCounts: async (organizationId, id) => {
      const where = { organizationId, projectId: id };
      const [expenses, receivables, payments, agreements, feeProposals, attachments, externalReferences] = await Promise.all([
        this.prisma.expense.count({ where: { ...where, deletedAt: null } }),
        this.prisma.receivable.count({ where }),
        this.prisma.payment.count({ where }),
        this.prisma.agreement.count({ where }),
        this.prisma.feeProposal.count({ where }),
        this.prisma.attachment.count({ where }),
        this.prisma.externalReference.count({ where: { organizationId, entityType: 'PROJECT', entityId: id } }),
      ]);
      return { expenses, receivables, payments, agreements, feeProposals, attachments, externalReferences };
    },
    remove: (organizationId, id) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // A trashed expense keeps no project: restoring it later brings it back without one.
          await tx.expense.updateMany({ where: { organizationId, projectId: id, deletedAt: { not: null } }, data: { projectId: null } });
          const { count } = await tx.project.deleteMany({ where: { id, organizationId } });
          return count === 1;
        }),
      ),
    setEntries: (organizationId, projectId, ids, fillCustomerId, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          if (projectId !== null && !(await tx.project.findFirst({ where: { id: projectId, organizationId }, select: { id: true } }))) throw new ForeignKeyViolation('projects.id');
          const expenses = await tx.expense.findMany({ where: { organizationId, id: { in: [...ids.expenseIds] } }, select: { id: true, projectId: true, customerId: true } });
          const receivables = await tx.receivable.findMany({ where: { organizationId, id: { in: [...ids.receivableIds] } }, select: { id: true, projectId: true } });
          const payments = await tx.payment.findMany({ where: { organizationId, id: { in: [...ids.paymentIds] } }, select: { id: true, projectId: true, customerId: true } });
          if (expenses.length !== new Set(ids.expenseIds).size) throw new ForeignKeyViolation('expenses.id');
          if (receivables.length !== new Set(ids.receivableIds).size) throw new ForeignKeyViolation('receivables.id');
          if (payments.length !== new Set(ids.paymentIds).size) throw new ForeignKeyViolation('payments.id');
          const changes: ProjectEntryChange[] = [];
          const moving = <T extends { id: string; projectId: string | null }>(rows: T[]) => rows.filter((r) => r.projectId !== projectId);
          for (const e of moving(expenses)) {
            changes.push({ kind: 'expense', id: e.id, fromProjectId: e.projectId });
            const fill = fillCustomerId !== null && e.customerId === null ? { customerId: fillCustomerId } : {};
            await tx.expense.update({ where: { id: e.id }, data: { projectId, ...fill, version: { increment: 1 }, updatedAt: at } });
          }
          for (const r of moving(receivables)) {
            changes.push({ kind: 'receivable', id: r.id, fromProjectId: r.projectId });
            await tx.receivable.update({ where: { id: r.id }, data: { projectId, version: { increment: 1 } } });
          }
          for (const pay of moving(payments)) {
            changes.push({ kind: 'payment', id: pay.id, fromProjectId: pay.projectId });
            const fill = fillCustomerId !== null && pay.customerId === null ? { customerId: fillCustomerId } : {};
            await tx.payment.update({ where: { id: pay.id }, data: { projectId, ...fill, version: { increment: 1 }, updatedAt: at } });
          }
          return changes;
        }),
      ),
  };

  readonly feeProposals: FeeProposalRepository = {
    create: (input, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // The project row lock serialises "one open proposal per project" (M7 brief §4).
          const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "projects" WHERE "id" = ${input.projectId}::uuid AND "organizationId" = ${input.organizationId}::uuid FOR UPDATE`;
          if (locked.length === 0) throw new ForeignKeyViolation('fee_proposals.projectId');
          const open = await tx.feeProposal.findFirst({ where: { organizationId: input.organizationId, projectId: input.projectId, status: { in: [...OPEN_PROPOSAL_STATUSES] } }, select: { id: true } });
          if (open) throw new UniqueViolation('fee_proposals.open_per_project');
          const { draft, ...rest } = input;
          return toFeeProposal(await tx.feeProposal.create({ data: { ...rest, draft: draft === null ? Prisma.DbNull : (draft as Prisma.InputJsonValue), createdAt: at, updatedAt: at } }));
        }),
      ),
    getById: async (organizationId, id) => toFeeProposalOrNull(await this.prisma.feeProposal.findFirst({ where: { id, organizationId } })),
    list: async (organizationId, filter, page) => {
      const rows = await this.prisma.feeProposal.findMany({
        where: {
          organizationId,
          ...(filter.projectId ? { projectId: filter.projectId } : {}),
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.open === undefined ? {} : filter.open ? { status: { in: [...OPEN_PROPOSAL_STATUSES] } } : { status: { notIn: [...OPEN_PROPOSAL_STATUSES] } }),
          ...cursorWhere(page),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows.map(toFeeProposal), page);
    },
    findOpenByProject: async (organizationId, projectId) => toFeeProposalOrNull(await this.prisma.feeProposal.findFirst({ where: { organizationId, projectId, status: { in: [...OPEN_PROPOSAL_STATUSES] } } })),
    transition: async (organizationId, id, from, patch, at): Promise<TransitionResult<FeeProposalRecord>> => {
      const { status, ...rest } = patch;
      const defined = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) as Prisma.FeeProposalUpdateManyMutationInput;
      const { count } = await this.prisma.feeProposal.updateMany({ where: { id, organizationId, status: { in: [...from] } }, data: { ...defined, status, version: { increment: 1 }, updatedAt: at } });
      const record = toFeeProposalOrNull(await this.prisma.feeProposal.findFirst({ where: { id, organizationId } }));
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'wrong_status', record };
    },
  };

  readonly vatRates: VatRateRepository = {
    upsert: async (organizationId, rateBasisPoints, effectiveFrom, at) => {
      try {
        const record = await this.prisma.vatRate.create({ data: { organizationId, rateBasisPoints, effectiveFrom, createdAt: at } });
        return { outcome: 'created', record };
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
      }
      const existing = await this.prisma.vatRate.findUnique({ where: { organizationId_effectiveFrom: { organizationId, effectiveFrom } } });
      if (!existing) throw new Error('vat rate vanished between insert and read');
      return existing.rateBasisPoints === rateBasisPoints ? { outcome: 'unchanged', record: existing } : { outcome: 'conflict', record: existing };
    },
    list: (organizationId) => this.prisma.vatRate.findMany({ where: { organizationId }, orderBy: { effectiveFrom: 'desc' } }),
    effectiveOn: (organizationId, date) =>
      this.prisma.vatRate.findFirst({ where: { organizationId, effectiveFrom: { lte: date } }, orderBy: { effectiveFrom: 'desc' } }),
  };

  readonly agreements: AgreementRepository = {
    create: (input, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const project = await tx.project.findFirst({ where: { id: input.projectId, organizationId: input.organizationId }, select: { id: true } });
          if (!project) throw new ForeignKeyViolation('agreements.projectId');
          const { installments, approveProposal, ...rest } = input;
          const agreement = await tx.agreement.create({ data: { ...rest, createdAt: at, updatedAt: at } });
          if (approveProposal) {
            // M8: approve in the same transaction; a proposal that moved since the route checked it refuses the create.
            const { count } = await tx.feeProposal.updateMany({
              where: { id: approveProposal.id, organizationId: input.organizationId, projectId: input.projectId, status: 'PROPOSED' },
              data: { status: 'APPROVED', agreedAmountMinor: approveProposal.agreedAmountMinor, clientApprovedOn: approveProposal.approvedOn, clientApprovalNote: approveProposal.note, agreementId: agreement.id, version: { increment: 1 }, updatedAt: at },
            });
            if (count !== 1) throw new StateConflict('fee_proposal', 'PROPOSAL_NOT_OPEN');
          }
          const created: InstallmentRecord[] = [];
          for (const spec of installments) {
            created.push(await tx.installment.create({ data: { ...spec, organizationId: input.organizationId, agreementId: agreement.id } }));
          }
          return { agreement, installments: created };
        }),
      ),
    getById: (organizationId, id) => this.prisma.agreement.findFirst({ where: { id, organizationId } }),
    list: async (organizationId, filter: AgreementFilter, page) => {
      const rows = await this.prisma.agreement.findMany({
        where: {
          organizationId,
          ...(filter.projectId ? { projectId: filter.projectId } : {}),
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.officeClientId ? { officeClientId: filter.officeClientId } : {}),
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.type ? { type: filter.type } : {}),
          ...cursorWhere(page),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows, page);
    },
    listInstallments: (organizationId, agreementId) => this.prisma.installment.findMany({ where: { organizationId, agreementId }, orderBy: { position: 'asc' } }),
    getInstallment: (organizationId, id) => this.prisma.installment.findFirst({ where: { id, organizationId } }),
    postInstallment: async (organizationId, installmentId, input) => {
      const current = await this.prisma.installment.findFirst({ where: { id: installmentId, organizationId } });
      if (!current) return null;
      if (current.receivableId) {
        const receivable = await this.prisma.receivable.findUnique({ where: { id: current.receivableId } });
        return receivable ? { installment: current, receivable, created: false } : null;
      }
      if (current.voidedAt) return null;
      // MUT-480 (E1): claim on the version the caller read, so a reduction or supplement landing in between is never
      // billed at the old amount. A lost claim returns null; the line posts on the next read.
      const expectedVersion = input.expectedVersion ?? current.version;
      if (current.version !== expectedVersion) return null;
      const agreement = await this.prisma.agreement.findFirst({ where: { id: current.agreementId, organizationId } });
      if (!agreement) return null;
      try {
        return await this.prisma.$transaction(async (tx) => ({ ...(await postInstallmentTx(tx, agreement, current, { ...input, expectedVersion })), created: true }));
      } catch (err) {
        if (!(err instanceof AlreadyPosted)) throw err;
        const installment = await this.prisma.installment.findFirstOrThrow({ where: { id: installmentId } });
        if (!installment.receivableId) return null; // voided or changed under us: nothing posts now.
        const receivable = await this.prisma.receivable.findUniqueOrThrow({ where: { id: installment.receivableId ?? '' } });
        return { installment, receivable, created: false };
      }
    },
    listUnpostedDue: (organizationId, today) =>
      this.prisma.installment.findMany({
        where: { organizationId, receivableId: null, voidedAt: null, agreement: { status: 'ACTIVE' }, OR: [{ triggerType: 'DATE', triggerDate: { lte: today } }, { triggerType: 'IMMEDIATE' }] },
      }),
    applySupplement: async (organizationId, agreementId, input: ApplySupplementInput, at) =>
      this.prisma.$transaction(async (tx) => {
        const current = await tx.agreement.findFirst({ where: { id: agreementId, organizationId } });
        if (!current) return { kind: 'not_found' as const };
        const { count } = await tx.agreement.updateMany({
          where: { id: agreementId, version: input.expectedVersion },
          data: { ...input.totals, version: { increment: 1 }, updatedAt: at },
        });
        if (count !== 1) return { kind: 'stale' as const, record: { agreement: current, supplement: null as unknown as SupplementRecord, installments: [] } };
        for (const u of input.installmentUpdates) {
          await tx.installment.update({ where: { id: u.id }, data: { amountMinor: u.amountMinor, netMinor: u.netMinor, vatMinor: u.vatMinor, grossMinor: u.grossMinor, version: { increment: 1 } } });
        }
        for (const spec of input.newInstallments) {
          await tx.installment.create({ data: { ...spec, organizationId, agreementId } });
        }
        const supplement = await tx.agreementSupplement.create({ data: { organizationId, agreementId, ...input.supplement, resultingAmountMinor: input.totals.amountMinor, createdAt: at } });
        const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
        const installments = await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } });
        return { kind: 'updated' as const, record: { agreement, supplement, installments } };
      }),
    reduce: async (organizationId, agreementId, input: ReduceAgreementInput, at) => {
      try {
        return await this.asStaleOnLockConflict(organizationId, agreementId, () =>
          translate(() =>
            this.prisma.$transaction(async (tx) => {
              // Agreement row, then receivables in id order: the lock order of correctOutcome and the payment writes.
              const lockedAgreement = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "agreements" WHERE "id" = ${agreementId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
              if (lockedAgreement.length === 0) return { kind: 'not_found' as const };
              const current = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
              if (current.version !== input.expectedVersion || current.status !== 'ACTIVE') return { kind: 'stale' as const };
              // Every posted receivable the plan read, not only the credited ones (O-F4): its outstanding fed the plan.
              if (await receivablesMoved(tx, organizationId, input.receivables)) return { kind: 'stale' as const };
              // Conditional on what the plan read: a line posted, voided or changed since matches no row and rolls back.
              for (const u of input.installmentUpdates) {
                const { count } = await tx.installment.updateMany({ where: { id: u.id, agreementId, receivableId: null, voidedAt: null, version: u.expectedVersion }, data: { amountMinor: u.amountMinor, netMinor: u.netMinor, vatMinor: u.vatMinor, grossMinor: u.grossMinor, version: { increment: 1 } } });
                if (count !== 1) throw new StaleWrite();
              }
              for (const v of input.voids) {
                const { count } = await tx.installment.updateMany({ where: { id: v.id, agreementId, receivableId: null, voidedAt: null, version: v.expectedVersion }, data: { voidedAt: at, version: { increment: 1 } } });
                if (count !== 1) throw new StaleWrite();
              }
              const credits: CreditRecord[] = [];
              if (input.credits.length > 0) await lockOpenPeriod(tx, organizationId, [input.credit.effectiveDate]);
              for (const c of input.credits) {
                const r = await tx.receivable.findUniqueOrThrow({ where: { id: c.receivableId } });
                if (r.status !== 'OPEN' || c.amountMinor > r.grossMinor - r.paidMinor - r.creditedMinor) throw new StaleWrite();
                credits.push(await tx.receivableCredit.create({ data: { organizationId, receivableId: c.receivableId, amountMinor: c.amountMinor, netMinor: c.netMinor, vatMinor: c.vatMinor, ...input.credit, createdAt: at } }));
                await settleReceivable(tx, c.receivableId, { creditedMinor: { increment: c.amountMinor } });
              }
              const { count } = await tx.agreement.updateMany({ where: { id: agreementId, version: input.expectedVersion }, data: { ...input.totals, version: { increment: 1 }, updatedAt: at } });
              if (count !== 1) throw new Error('reduce: agreement moved under its row lock');
              const supplement = await tx.agreementSupplement.create({ data: { organizationId, agreementId, ...input.supplement, resultingAmountMinor: input.totals.amountMinor, createdAt: at } });
              const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
              const installments = await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } });
              return { kind: 'updated' as const, record: { agreement, supplement, installments, credits } };
            }),
          ),
        );
      } catch (err) {
        if (err instanceof StaleWrite) return { kind: 'stale' };
        throw err;
      }
    },
    // MUT-444 (ADR-226): one transaction in the lock order agreement → payments → old receivables → CHG counter →
    // installments, the order every writer of these rows already follows, so none can deadlock with it. Any stale read,
    // a lost lock race, or a transaction that outlasts its limit (P2028) rolls back whole and answers `stale`.
    correct: async (organizationId, agreementId, input: CorrectAgreementInput, at): Promise<CorrectAgreementResult> => {
      try {
        const result = await this.asStaleOnLockConflict(organizationId, agreementId, () => translate(() => this.prisma.$transaction((tx) => correctAgreementTx(tx, organizationId, agreementId, input, at), CORRECT_TX_OPTIONS)));
        return result.kind === 'stale' ? { kind: 'stale' } : result;
      } catch (err) {
        if (err instanceof StaleWrite || err instanceof AlreadyPosted || err instanceof InsufficientCapacity || isTransactionTimeout(err)) return { kind: 'stale' };
        throw err;
      }
    },
    listSupplements: (organizationId, agreementId) => this.prisma.agreementSupplement.findMany({ where: { organizationId, agreementId }, orderBy: { createdAt: 'asc' } }),
    appendVersion: async (input: AppendVersionInput, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const current = await tx.agreement.findFirst({ where: { id: input.agreementId, organizationId: input.organizationId } });
          if (!current) return { kind: 'not_found' as const };
          const { count } = await tx.agreement.updateMany({ where: { id: input.agreementId, version: input.expectedAgreementVersion }, data: { version: { increment: 1 }, updatedAt: at } });
          if (count !== 1) return { kind: 'stale' as const, record: { agreement: current, version: null as unknown as RetainerVersionRecord } };
          const { expectedAgreementVersion, ...rest } = input;
          void expectedAgreementVersion;
          const version = await tx.retainerVersion.create({ data: { ...rest, createdAt: at } });
          const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: input.agreementId } });
          return { kind: 'updated' as const, record: { agreement, version } };
        }),
      ),
    listVersions: (organizationId, agreementId) => this.prisma.retainerVersion.findMany({ where: { organizationId, agreementId }, orderBy: { version: 'asc' } }),
    updateContingencyTerms: async (organizationId, agreementId, expectedVersion, patch, at) => {
      const current = await this.prisma.agreement.findFirst({ where: { id: agreementId, organizationId } });
      if (!current) return { kind: 'not_found' as const };
      const { count } = await this.prisma.agreement.updateMany({
        where: { id: agreementId, organizationId, version: expectedVersion, outcome: null },
        data: {
          ...(patch.commissionRateBasisPoints !== undefined ? { commissionRateBasisPoints: patch.commissionRateBasisPoints } : {}),
          ...(patch.upfrontTreatment !== undefined ? { upfrontTreatment: patch.upfrontTreatment } : {}),
          version: { increment: 1 },
          updatedAt: at,
        },
      });
      const record = await this.prisma.agreement.findUniqueOrThrow({ where: { id: agreementId } });
      return count === 1 ? { kind: 'updated' as const, record } : { kind: 'stale' as const, record };
    },
    recordOutcome: (organizationId, agreementId, input: OutcomeWriteInput, at) =>
      this.asStaleOnLockConflict(organizationId, agreementId, () =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // Agreement row first, then receivables: the same lock order as correctOutcome.
          const lockedAgreement = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "agreements" WHERE "id" = ${agreementId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          if (lockedAgreement.length === 0) return { kind: 'not_found' as const };
          const current = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
          if (await receivablesMoved(tx, organizationId, input.upfrontReceivables)) return { kind: 'stale' as const, record: { agreement: current, installments: await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }) } };
          // The conditional write is the guard: a second record, or one racing a terms change, matches no row.
          const { count } = await tx.agreement.updateMany({ where: { id: agreementId, organizationId, version: input.expectedVersion, outcome: null }, data: outcomeData(input, at) });
          if (count !== 1) return { kind: 'stale' as const, record: { agreement: current, installments: await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }) } };
          if (input.commissionInstallment) await tx.installment.create({ data: { ...input.commissionInstallment, isCommission: true, organizationId, agreementId } });
          const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
          return { kind: 'updated' as const, record: { agreement, installments: await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }) } };
        }),
      )),
    correctOutcome: (organizationId, agreementId, input: CorrectOutcomeInput, at) =>
      this.asStaleOnLockConflict(organizationId, agreementId, () =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // The agreement row lock serializes corrections (and a record) against each other: a loser waits, then
          // reads the winner's version and is stale, never half-way through someone else's credit.
          const lockedAgreement = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "agreements" WHERE "id" = ${agreementId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
          if (lockedAgreement.length === 0) return { kind: 'not_found' as const };
          const current = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
          const stale = async () => ({ kind: 'stale' as const, record: { agreement: current, installments: await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }), credit: null } });
          if (current.version !== input.expectedVersion || current.outcome === null) return stale();
          const replaced = input.replaceInstallmentId ? await tx.installment.findFirst({ where: { id: input.replaceInstallmentId, organizationId, agreementId, isCommission: true, voidedAt: null } }) : null;
          // Gone, or posted since the bill was composed (its preview promised no credit): stale either way.
          if (input.replaceInstallmentId && (!replaced || replaced.receivableId !== input.replaceReceivableId)) return stale();
          if (await receivablesMoved(tx, organizationId, input.upfrontReceivables)) return stale();
          // Under the receivable's row lock, before anything is written: a payment or credit that landed after the
          // preview refuses the whole correction (an allocation waits on this lock until we commit or roll back).
          const locked = replaced?.receivableId ? await lockReceivable(tx, replaced.receivableId) : null;
          if (locked && (locked.paidMinor > 0n || locked.creditedMinor > 0n)) return { kind: 'has_payments' as const, receivableId: locked.id };
          // First write, and conditional: a lazy read that posted the old line since we read it matches no row.
          if (replaced) {
            const voided = await tx.installment.updateMany({ where: { id: replaced.id, receivableId: replaced.receivableId, voidedAt: null }, data: { voidedAt: at } });
            if (voided.count !== 1) return stale();
          }
          // Cannot miss under the agreement lock; kept conditional so the invariant stays local.
          const { count } = await tx.agreement.updateMany({ where: { id: agreementId, organizationId, version: input.expectedVersion, outcome: { not: null } }, data: outcomeData(input, at) });
          if (count !== 1) throw new Error('correctOutcome: agreement moved under its row lock');
          let credit: CreditRecord | null = null;
          if (locked) {
            const r = await tx.receivable.findUniqueOrThrow({ where: { id: locked.id } });
            await lockOpenPeriod(tx, organizationId, [input.credit.effectiveDate]);
            credit = await tx.receivableCredit.create({ data: { organizationId, receivableId: r.id, amountMinor: r.grossMinor, netMinor: r.netMinor, vatMinor: r.vatMinor, ...input.credit, createdAt: at } });
            await settleReceivable(tx, r.id, { creditedMinor: { increment: r.grossMinor } });
          }
          if (input.commissionInstallment) await tx.installment.create({ data: { ...input.commissionInstallment, isCommission: true, organizationId, agreementId } });
          const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
          return { kind: 'updated' as const, record: { agreement, installments: await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }), credit } };
        }),
      )),
    cancel: async (organizationId, agreementId, input, at) => {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.agreement.updateMany({
          // outcome: null — a contingency agreement whose outcome is recorded is never cancelled, even by a cancel racing the record.
          // MUT-444 (R11): and only on the version read, so a cancel never lands on an agreement a correction just reposted.
          where: { id: agreementId, organizationId, status: 'ACTIVE', outcome: null, ...(input.expectedVersion !== undefined ? { version: input.expectedVersion } : {}) },
          data: { status: 'CANCELLED', cancelledAt: at, cancelEffectiveMonth: input.cancelEffectiveMonth, cancelEffectiveDate: input.cancelEffectiveDate ?? null, finalMonth: input.finalMonth, version: { increment: 1 }, updatedAt: at },
        });
        if (count === 1) await tx.installment.updateMany({ where: { agreementId, receivableId: null, voidedAt: null }, data: { voidedAt: at } });
      });
      return this.prisma.agreement.findFirst({ where: { id: agreementId, organizationId } });
    },
    listRetainers: (organizationId) =>
      this.prisma.agreement.findMany({ where: { organizationId, type: 'RECURRING', OR: [{ status: 'ACTIVE' }, { cancelEffectiveMonth: { not: null } }] } }),
    listCharges: (organizationId, agreementId) => this.prisma.retainerCharge.findMany({ where: { organizationId, agreementId }, orderBy: { serviceMonth: 'asc' } }),
    createPostedCharge: async (input, at) => {
      const existing = await this.prisma.retainerCharge.findUnique({ where: { agreementId_serviceMonth: { agreementId: input.agreementId, serviceMonth: input.serviceMonth } } });
      if (existing) return { charge: existing, receivable: await this.prisma.receivable.findUniqueOrThrow({ where: { id: existing.receivableId } }), created: false };
      try {
        return await this.prisma.$transaction(async (tx) => {
          const receivable = await tx.receivable.create({
            data: {
              organizationId: input.organizationId,
              number: await nextReceivableNumberTx(tx, input.organizationId, input.chargeDate),
              customerId: input.customerId,
              projectId: input.projectId,
              agreementId: input.agreementId,
              origin: 'RETAINER_CHARGE',
              currency: input.currency,
              netMinor: input.netMinor,
              vatMinor: input.vatMinor,
              grossMinor: input.grossMinor,
              vatTreatment: input.vatTreatment,
              vatRateBasisPoints: input.rateBasisPoints,
              dueDate: input.dueDate,
              postingDate: input.chargeDate,
              postedAt: at,
              createdAt: at,
            },
          });
          const charge = await tx.retainerCharge.create({
            data: {
              organizationId: input.organizationId,
              agreementId: input.agreementId,
              version: input.version ?? 1,
              serviceMonth: input.serviceMonth,
              chargeDate: input.chargeDate,
              amountMinor: input.amountMinor,
              netMinor: input.netMinor,
              vatMinor: input.vatMinor,
              grossMinor: input.grossMinor,
              vatTreatment: input.vatTreatment,
              rateBasisPoints: input.rateBasisPoints,
              postedAt: at,
              receivableId: receivable.id,
              createdAt: at,
            },
          });
          await tx.receivable.update({ where: { id: receivable.id }, data: { originId: charge.id } });
          return { charge, receivable: { ...receivable, originId: charge.id }, created: true };
        });
      } catch (err) {
        if (!isUniqueViolation(err)) throw err;
        const raced = await this.prisma.retainerCharge.findUniqueOrThrow({ where: { agreementId_serviceMonth: { agreementId: input.agreementId, serviceMonth: input.serviceMonth } } });
        return { charge: raced, receivable: await this.prisma.receivable.findUniqueOrThrow({ where: { id: raced.receivableId } }), created: false };
      }
    },
  };

  /**
   * MUT-100 review: the outcome writes lock receivables, which can deadlock with an allocation locking them in another
   * order. Postgres rolls the loser back, so nothing was written; answer `stale` (409, preview again) rather than a 500.
   */
  private async asStaleOnLockConflict<T>(organizationId: string, agreementId: string, write: () => Promise<T>): Promise<T | { kind: 'stale'; record: { agreement: AgreementRecord; installments: InstallmentRecord[]; credit: null } }> {
    try {
      return await write();
    } catch (err) {
      if (!isLockConflict(err)) throw err;
      const agreement = await this.prisma.agreement.findFirstOrThrow({ where: { id: agreementId, organizationId } });
      return { kind: 'stale', record: { agreement, installments: await this.prisma.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }), credit: null } };
    }
  }

  readonly receivables: ReceivableRepository = {
    getById: (organizationId, id) => this.prisma.receivable.findFirst({ where: { id, organizationId, deletedAt: null } }),
    getByIdIncludingDeleted: (organizationId, id) => this.prisma.receivable.findFirst({ where: { id, organizationId } }),
    getByIds: async (organizationId, ids) => {
      const rows = await this.prisma.receivable.findMany({ where: { organizationId, id: { in: [...ids] }, deletedAt: null } });
      const order = new Map(ids.map((id, i) => [id, i]));
      return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    listEligible: async (organizationId, customerId, currency) => {
      const rows = await this.prisma.receivable.findMany({ where: { organizationId, customerId, currency, status: 'OPEN', deletedAt: null }, orderBy: [{ dueDate: 'asc' }, { postingDate: 'asc' }, { id: 'asc' }] });
      return rows.filter((r) => r.grossMinor - r.paidMinor - r.creditedMinor - r.writtenOffMinor > 0n);
    },
    credit: async (organizationId, receivableId, input: CreditInput, at, options) => {
      // MUT-568 (review fix 2): a document's Owed is corrected only by a credit note, never credited here.
      const exists = await this.prisma.receivable.findFirst({ where: { id: receivableId, organizationId, deletedAt: null, origin: { not: 'ISSUED_DOCUMENT' } }, select: { id: true } });
      if (!exists) return null;
      return this.prisma.$transaction(async (tx) => {
        const result = await creditTx(tx, organizationId, receivableId, input, at);
        // MUT-456: the audit row commits with the credit, or neither does.
        if (result && options?.auditFor) await writeAudit(tx, options.auditFor(result), at);
        return result;
      });
    },
    // MUT-1199: one query; the credits on a live receivable with VAT, by their own effective date.
    creditsIn: async (organizationId, from, to) => {
      const rows = await this.prisma.receivableCredit.findMany({
        where: { organizationId, effectiveDate: { gte: from, lte: to }, receivable: { deletedAt: null, vatMinor: { gt: 0n } } },
        include: { receivable: { select: { id: true, currency: true, title: true, customerId: true, projectId: true, pricesIncludeVat: true } } },
        orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ receivable, ...credit }) => ({ credit, receivable }));
    },
    // MUT-1662: the row lock, then one write; the status follows the sums (`settleReceivable`).
    writeOff: async (organizationId, receivableId, input, at, options) => {
      const exists = await this.prisma.receivable.findFirst({ where: { id: receivableId, organizationId, deletedAt: null }, select: { id: true } });
      if (!exists) return { kind: 'not_found' as const };
      return this.prisma.$transaction(async (tx) => {
        await lockOpenPeriod(tx, organizationId, [input.date]);
        const locked = await lockReceivable(tx, receivableId);
        const held = await tx.receivable.findUniqueOrThrow({ where: { id: receivableId }, select: { writtenOffMinor: true } });
        const rest = locked.grossMinor - locked.paidMinor - locked.creditedMinor - held.writtenOffMinor;
        if (locked.status !== 'OPEN' || rest <= 0n) return { kind: 'nothing_outstanding' as const };
        const receivable = await settleReceivable(tx, receivableId, { writtenOffMinor: { increment: rest }, writtenOffOn: input.date, writtenOffAt: at, writeOffReason: input.reason });
        if (options?.auditFor) await writeAudit(tx, options.auditFor({ receivable, writtenOffMinor: rest }), at);
        return { kind: 'done' as const, receivable, writtenOffMinor: rest };
      });
    },
    undoWriteOff: async (organizationId, receivableId, input, at, options) => {
      const exists = await this.prisma.receivable.findFirst({ where: { id: receivableId, organizationId, deletedAt: null }, select: { id: true } });
      if (!exists) return { kind: 'not_found' as const };
      return this.prisma.$transaction(async (tx) => {
        const writtenOff = await tx.receivable.findUniqueOrThrow({ where: { id: receivableId }, select: { writtenOffOn: true } });
        await lockOpenPeriod(tx, organizationId, [writtenOff.writtenOffOn]);
        await lockReceivable(tx, receivableId);
        const held = (await tx.receivable.findUniqueOrThrow({ where: { id: receivableId }, select: { writtenOffMinor: true } })).writtenOffMinor;
        if (held <= 0n) return { kind: 'not_written_off' as const };
        const reopened = input.amountMinor === null || input.amountMinor > held ? held : input.amountMinor;
        const left = held - reopened;
        const receivable = await settleReceivable(tx, receivableId, { writtenOffMinor: left, ...(left === 0n ? { writtenOffOn: null, writtenOffAt: null, writeOffReason: null } : {}) });
        if (options?.auditFor) await writeAudit(tx, options.auditFor({ receivable, reopenedMinor: reopened }), at);
        return { kind: 'done' as const, receivable, reopenedMinor: reopened };
      });
    },
    listWrittenOff: (organizationId) => this.prisma.receivable.findMany({ where: { organizationId, deletedAt: null, writtenOffMinor: { gt: 0n } }, orderBy: [{ writtenOffOn: 'desc' }, { id: 'desc' }] }),
    creditsOn: async (organizationId, receivableIds) => (receivableIds.length ? this.prisma.receivableCredit.findMany({ where: { organizationId, receivableId: { in: [...receivableIds] } }, orderBy: [{ effectiveDate: 'asc' }, { id: 'asc' }] }) : []),
    listCredits: (organizationId, receivableId) => this.prisma.receivableCredit.findMany({ where: { organizationId, receivableId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    // MUT-478: six queries, each filtered through its parent's (organizationId, customerId) index; never one per row. One
    // REPEATABLE READ snapshot, so a payment and the charge it pays, committed together between two reads, never land on
    // one page without the other.
    statementSources: async (organizationId, customerId, currency) => {
      const agreement = { organizationId, customerId, currency };
      const [receivables, credits, payments, allocations, installments, charges, refunds] = await this.prisma.$transaction(
        [
          this.prisma.receivable.findMany({ where: { organizationId, customerId, currency, deletedAt: null } }),
          this.prisma.receivableCredit.findMany({ where: { organizationId, receivable: { customerId, currency, deletedAt: null } } }),
          this.prisma.payment.findMany({ where: { organizationId, customerId, currency } }),
          this.prisma.paymentAllocation.findMany({ where: { organizationId, releasedAt: null, payment: { customerId, currency } } }),
          this.prisma.installment.findMany({ where: { organizationId, agreement } }),
          this.prisma.retainerCharge.findMany({ where: { organizationId, agreement } }),
          this.prisma.refund.findMany({ where: { organizationId, customerId, currency }, select: REFUND_LINE_FIELDS }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
      return { receivables, credits, payments, allocations, installments, charges, refunds: refunds.map(refundLine) };
    },
    // MUT-483: three queries over the organization, each led by organizationId (the first column of an existing index on
    // every table; currency is a residual filter), with only the ledger fields: deserializing whole rows is the cost
    // (TD-291). One REPEATABLE READ snapshot, so a payment and the charge it pays never land in different reads.
    periodSources: async (organizationId, currency) => {
      const inCurrency = currency === null ? {} : { currency };
      const [receivables, credits, payments, refunds] = await this.prisma.$transaction(
        [
          this.prisma.receivable.findMany({ where: { organizationId, deletedAt: null, ...inCurrency }, select: PERIOD_RECEIVABLE_FIELDS }),
          this.prisma.receivableCredit.findMany({ where: { organizationId, receivable: { deletedAt: null, ...inCurrency } }, select: PERIOD_CREDIT_FIELDS }),
          this.prisma.payment.findMany({ where: { organizationId, ...inCurrency }, select: PERIOD_PAYMENT_FIELDS }),
          // MUT-643: refunds are lines too (organizationId leads both refund indexes).
          this.prisma.refund.findMany({ where: { organizationId, ...inCurrency }, select: REFUND_LINE_FIELDS }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
      return { receivables, credits, payments, refunds: refunds.map(refundLine) };
    },
    list: async (organizationId, filter: ReceivableFilter, page) => {
      const rows = await this.prisma.receivable.findMany({
        where: { ...(await this.receivableWhere(organizationId, filter)), ...cursorWhere(page) },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows, page);
    },
    // MUT-1988: `count=only`: a bounded count, so a broad filter never counts a whole history.
    count: async (organizationId, filter: ReceivableFilter, cap) => {
      const rows = await this.prisma.receivable.findMany({ where: await this.receivableWhere(organizationId, filter), select: { id: true }, take: cap });
      return rows.length;
    },
    countOutstandingByProject: async (organizationId, projectId) => {
      const rows = await this.prisma.receivable.findMany({ where: { organizationId, projectId, status: 'OPEN', deletedAt: null }, select: { grossMinor: true, paidMinor: true, creditedMinor: true } });
      return rows.filter((r) => r.grossMinor - r.paidMinor - r.creditedMinor > 0n).length;
    },
    // MUT-65: "Owed", written directly, not through an Agreement/Installment.
    createAdjustment: (input: CreateAdjustmentReceivableInput, at) => this.prisma.$transaction((tx) => createAdjustmentTx(tx, input, at)),
    // The money guard is re-asserted in the WHERE, not trusted from the caller's earlier read: a settle
    // landing in between would otherwise hide a row a POSTED payment is allocated to. Same shape as
    // payments.reverse re-asserting `status: 'POSTED'`. A refusal shows up as a row that comes back undeleted.
    softDeleteAdjustment: async (organizationId, id, at) => {
      await this.prisma.$transaction(async (tx) => {
        const row = await tx.receivable.findFirst({ where: { id, organizationId, deletedAt: null }, select: { postingDate: true } });
        if (!row) return;
        await lockOpenPeriod(tx, organizationId, [row.postingDate]);
        await tx.receivable.updateMany({ where: { id, organizationId, deletedAt: null, paidMinor: 0n, creditedMinor: 0n, origin: { not: 'ISSUED_DOCUMENT' } }, data: { deletedAt: at } });
      });
      return this.prisma.receivable.findFirst({ where: { id, organizationId } });
    },
    // One transaction (MUT-223 pre-landing review, write-race fix): the updated row stays locked until commit, so the re-read is exactly this
    // write — never an undo or a second re-date that landed between two separate statements (404 with no audit row).
    redateAdjustment: (organizationId, id, userId, expectedVersion, postingDate, dueDate, anyMaker = false) =>
      this.prisma.$transaction(async (tx): Promise<UpdateResult<ReceivableRecord>> => {
        const owned = { id, organizationId, origin: 'ADJUSTMENT' as const, ...(anyMaker ? {} : { createdByUserId: userId }), deletedAt: null };
        const before = await tx.receivable.findFirst({ where: owned, select: { postingDate: true } });
        if (before) await lockOpenPeriod(tx, organizationId, [before.postingDate, postingDate]);
        const { count } = await tx.receivable.updateMany({ where: { ...owned, version: expectedVersion }, data: { postingDate, ...(dueDate ? { dueDate } : {}), version: { increment: 1 } } });
        if (count === 1) return { kind: 'updated', record: await tx.receivable.findUniqueOrThrow({ where: { id } }) };
        const record = await tx.receivable.findFirst({ where: owned });
        return record ? { kind: 'stale', record } : { kind: 'not_found' };
      }),
  };

  /** The counter upsert can race on first use of a year (two inserts); one loses with P2002 and retries once. */
  private async paymentWrite<T>(write: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await write();
      } catch (err) {
        if (attempt === 0 && isUniqueViolation(err) && String((err as Prisma.PrismaClientKnownRequestError).meta?.target ?? '').includes('year')) continue;
        throw asLockConflict(err);
      }
    }
  }

  readonly payments: PaymentRepository = {
    create: (input, at, options) =>
      this.paymentWrite(() =>
        this.prisma.$transaction(async (tx) => {
          if (input.replacesPaymentId) {
            await lockPaymentsInIdOrder(tx, input.organizationId, [await firstReplacedBy(tx, input.organizationId, input.replacesPaymentId)]);
            if (options?.onlyReplacement && await standingReplacementOf(tx, input.organizationId, input.replacesPaymentId)) throw new StateConflict('payment', 'ALREADY_REPLACED');
          }
          return createPaymentTx(tx, input, at);
        }),
      ),
    // MUT-1443: one transaction; each payment takes the year counter then its receivables, as `create` does.
    createMany: (inputs, at) =>
      this.paymentWrite(() =>
        this.prisma.$transaction(async (tx) => {
          const out: Array<{ payment: PaymentRecord; allocations: AllocationRecord[] }> = [];
          for (const [i, input] of inputs.entries()) out.push(await createPaymentTx(tx, input, new Date(at.getTime() + i)));
          return out;
        }, RECEIPT_TX_OPTIONS),
      ),
    getById: (organizationId, id) => this.prisma.payment.findFirst({ where: { id, organizationId } }),
    list: async (organizationId, filter: PaymentFilter, page) => {
      const rows = await this.prisma.payment.findMany({
        where: {
          organizationId,
          ...(filter.customerId ? { customerId: filter.customerId } : {}),
          ...(filter.status ? { status: filter.status } : {}),
          ...(filter.origin ? { origin: filter.origin } : {}),
          ...(filter.receiptNumber ? { receiptNumber: filter.receiptNumber } : {}),
          ...(filter.amountMinor !== undefined ? { amountMinor: filter.amountMinor } : filter.amountRange ? { amountMinor: { ...(filter.amountRange.minMinor !== undefined ? { gte: filter.amountRange.minMinor } : {}), ...(filter.amountRange.maxMinor !== undefined ? { lte: filter.amountRange.maxMinor } : {}) } } : {}),
          ...(filter.currency ? { currency: filter.currency } : {}),
          ...(filter.receivedBefore || filter.receivedAfter ? { receivedOn: { ...(filter.receivedBefore ? { lte: filter.receivedBefore } : {}), ...(filter.receivedAfter ? { gte: filter.receivedAfter } : {}) } } : {}),
          // Every OR-shaped condition goes in AND: spread side by side, the cursor's OR used to replace the project's (MUT-61).
          AND: [
            // MUT-65: a payment whose own projectId names it, OR one with an allocation on it. MUT-61 D2: the own
            // projectId is a capture-time hint, so it counts only while the payment has no allocations at all.
            // MUT-444 (R2): only live rows count; a row a correction released says nothing about where the money is.
            ...(filter.projectId ? [{ OR: [{ projectId: filter.projectId, allocations: { none: { organizationId, releasedAt: null } } }, { allocations: { some: { organizationId, releasedAt: null, receivable: { projectId: filter.projectId } } } }] }] : []),
            // MUT-883: live rows only, like the project filter above.
            ...(filter.receivableId ? [{ allocations: { some: { organizationId, receivableId: filter.receivableId, releasedAt: null } } }] : []),
            ...(filter.allocationState ? [this.allocationStateWhere(filter.allocationState)] : []),
            ...(filter.noClient ? [{ customerId: null }] : []),
            cursorWhere(page),
          ],
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      return toPage(rows, page);
    },
    listAllocations: (organizationId, paymentId) => this.prisma.paymentAllocation.findMany({ where: { organizationId, paymentId, releasedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    listAllocationsFor: async (organizationId, paymentIds) =>
      paymentIds.length === 0 ? [] : this.prisma.paymentAllocation.findMany({ where: { organizationId, paymentId: { in: [...paymentIds] }, releasedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    listLiveAllocationsOn: async (organizationId, receivableIds): Promise<LiveAllocationOn[]> => {
      if (receivableIds.length === 0) return [];
      const rows = await this.prisma.paymentAllocation.findMany({
        where: { organizationId, receivableId: { in: [...receivableIds] }, releasedAt: null, payment: { status: 'POSTED' } },
        include: { payment: { select: { id: true, number: true, receivedOn: true, createdAt: true, allocatedMinor: true, status: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map(({ payment, ...allocation }) => ({ allocation, payment }));
    },
    allocationHistory: async (organizationId, { paymentIds = [], receivableIds = [], bounced, reused }) => {
      const named: Prisma.PaymentWhereInput[] = [
        ...(paymentIds.length ? [{ id: { in: [...paymentIds] } }] : []),
        ...(receivableIds.length ? [{ allocations: { some: { receivableId: { in: [...receivableIds] } } } }] : []),
        ...(bounced ? [{ cheque: { state: 'BOUNCED' as const, stateOn: { gte: bounced.from, lte: bounced.to } } }] : []),
        ...(reused ? [{ AND: [{ allocations: { some: { releasedAt: { not: null } } } }, { allocations: { some: { createdAt: { gte: reused.from, lte: reused.to } } } }] }] : []),
      ];
      if (named.length === 0) return [];
      const rows = await this.prisma.paymentAllocation.findMany({
        where: { organizationId, payment: { organizationId, AND: [{ OR: named }, { OR: [{ status: 'POSTED' }, { reversalReasonCode: CHEQUE_BOUNCED }] }] } },
        include: { payment: { select: { status: true, cheque: { select: { stateOn: true } } } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      const released = [...new Set(rows.flatMap((a) => (a.releasedAt ? [a.releasedAt.getTime()] : [])))];
      const notes = released.length ? await this.prisma.issuedDocument.findMany({ where: { organizationId, docType: 'CREDIT_NOTE', issuedAt: { in: released.map((t) => new Date(t)) } }, select: { issuedAt: true } }) : [];
      return allocationHistoryOf(rows.map(({ payment, ...a }) => ({ ...a, bouncedOn: payment.status === 'POSTED' ? null : (payment.cheque?.stateOn ?? null) })), notes.map((n) => n.issuedAt));
    },
    allocate: async (organizationId, paymentId, requested, at, clientRequestKey) => {
      const exists = await this.prisma.payment.findFirst({ where: { id: paymentId, organizationId }, select: { id: true } });
      if (!exists) return null;
      return this.prisma.$transaction(async (tx) => {
        const [payment] = await tx.$queryRaw<Array<{ id: string; status: string; amountMinor: bigint; allocatedMinor: bigint }>>`SELECT "id", "status", "amountMinor", "allocatedMinor" FROM "payments" WHERE "id" = ${paymentId}::uuid FOR UPDATE`;
        if (!payment || payment.status !== 'POSTED') throw new InsufficientCapacity(paymentId);
        const total = requested.reduce((s, a) => s + a.amountMinor, 0n);
        if (total > payment.amountMinor - payment.allocatedMinor) throw new InsufficientCapacity(paymentId);
        const full = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
        const allocations = await applyAllocations(tx, full, requested, at, false, clientRequestKey ?? null);
        return { payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }), allocations };
      }).catch((err: unknown) => {
        throw asLockConflict(err);
      });
    },
    reverse: async (organizationId, paymentId, reason, at, options) => {
      const exists = await this.prisma.payment.findFirst({ where: { id: paymentId, organizationId } });
      if (!exists) return null;
      return this.prisma.$transaction(async (tx) => {
        await lockPaymentPeriodTx(tx, organizationId, paymentId);
        if (!(await markReversedTx(tx, paymentId, null, reason, null, at))) return { payment: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }), changed: false, allocationsUndone: 0 };
        await assertNoRefundTx(tx, paymentId);
        // MUT-456: read after markReversedTx locked the payment's row, so a concurrent allocate can't change the count.
        const allocations = await tx.paymentAllocation.findMany({ where: { paymentId, releasedAt: null } });
        await lockReceivablesInIdOrder(tx, allocations.map((a) => a.receivableId));
        await releaseAllocationsTx(tx, allocations);
        const payment = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
        if (options?.auditFor) await writeAudit(tx, options.auditFor({ payment, allocationsUndone: allocations.length }), at);
        return { payment, changed: true, allocationsUndone: allocations.length };
      }).catch((err: unknown) => {
        throw asLockConflict(err);
      });
    },
    // MUT-443 (R1): one transaction in the order a plain create locks (the year counter, then receivables in id order),
    // after the original's own row: so a correction and a create can't deadlock. Any throw rolls back both halves.
    correct: async (organizationId, paymentId, { expectedVersion, reason, reasonCode, replacement }, at) => {
      const exists = await this.prisma.payment.findFirst({ where: { id: paymentId, organizationId }, select: { id: true, moneyKind: true, payer: true, origin: true } });
      if (!exists) return null;
      // MUT-2622: what the money is and who it came from stay with its correction.
      const input: CreatePaymentInput = { ...replacement, ...(exists.moneyKind ? { moneyKind: exists.moneyKind } : {}), ...(exists.payer ? { payer: exists.payer } : {}), replacesPaymentId: paymentId };
      return this.paymentWrite(() =>
        this.prisma.$transaction(async (tx) => {
          await lockPaymentPeriodTx(tx, organizationId, paymentId);
          if (!(await markReversedTx(tx, paymentId, expectedVersion, reason, reasonCode, at))) {
            const current = await tx.payment.findUniqueOrThrow({ where: { id: paymentId }, select: { status: true } });
            throw new StateConflict('payment', current.status === 'POSTED' ? 'PREVIEW_STALE' : 'PAYMENT_NOT_POSTED');
          }
          await assertNoRefundTx(tx, paymentId);
          await assertPaymentRefsTx(tx, input);
          const number = await nextPaymentNumberTx(tx, input.organizationId, input.receivedOn);
          const released = await tx.paymentAllocation.findMany({ where: { paymentId, releasedAt: null } });
          await lockReceivablesInIdOrder(tx, [...released.map((a) => a.receivableId), ...input.allocations.map((a) => a.receivableId)]);
          // A document's own payment is refused by the route; its correction here takes it off the document's entry (MUT-2390).
          // One that became a document's since it was read has a newer version, so it never gets here.
          if (exists.origin !== 'ISSUED_DOCUMENT') await assertNoneInvoicedTx(tx, released);
          await releaseAllocationsTx(tx, released);
          // R8: a millisecond after the reversal, so the replacement's statement line sorts after it on the same day.
          const created = await insertPaymentTx(tx, input, number, new Date(at.getTime() + 1));
          const reversed = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
          // MUT-2558: the statement row stays this money's, so no other row can be linked to the replacement.
          const onStatement = reversed.statementLinkConfirmId ?? reversed.statementConfirmId;
          if (onStatement) created.payment = await tx.payment.update({ where: { id: created.payment.id }, data: { statementLinkConfirmId: onStatement } });
          // MUT-2787: an invoice from another program is this money's too, so no second document comes due for it.
          await tx.externalInvoice.updateMany({ where: { organizationId, entryKind: 'RECEIVED', entryId: paymentId }, data: { entryId: created.payment.id } });
          // MUT-2763: a person's own money keeps its files (a payslip) and the regular month it answers.
          if (input.origin === 'CAPTURE') {
            await tx.attachment.updateMany({ where: { organizationId, paymentId }, data: { paymentId: created.payment.id } });
            await tx.regularMonth.updateMany({ where: { organizationId, paymentId }, data: { paymentId: created.payment.id } });
          }
          return { reversed, ...created };
        }, CORRECT_TX_OPTIONS),
      ).catch((err: unknown) => {
        // Review 1: both halves' locks and writes, and a racing correction's wait on the original's row, can outlast
        // the default 5 s; past the longer limit it rolled back whole, so the caller previews again (409), not a 500.
        throw isTransactionTimeout(err) ? new LockConflict() : err;
      });
    },
    findByClientRequestKey: (organizationId, clientRequestKey) => this.prisma.payment.findFirst({ where: { organizationId, clientRequestKey: requestKeyWhere(clientRequestKey) } }),
    describe: async (organizationId, paymentId, patch, at) => {
      const { count } = await this.prisma.payment.updateMany({ where: { id: paymentId, organizationId, status: 'POSTED' }, data: { ...patch, version: { increment: 1 }, updatedAt: at } });
      return count === 1 ? this.prisma.payment.findFirst({ where: { id: paymentId, organizationId } }) : null;
    },
    statementIncomeWithoutInvoice: async (organizationId, limit) => {
      const rows = await this.prisma.$queryRaw<Array<{ id: string; statementMonth: string }>>`
        ${statementMadePayments(organizationId)}
        SELECT p."id", c."statementMonth" FROM made JOIN "payments" p ON p."id" = made."paymentId" JOIN "bank_statement_confirms" c ON c."id" = made."confirmId"
        WHERE p."organizationId" = ${organizationId}::uuid AND p."status" = 'POSTED'
          AND NOT EXISTS (SELECT 1 FROM "external_invoices" x WHERE x."organizationId" = p."organizationId" AND x."entryKind" = 'RECEIVED' AND x."entryId" = p."id" AND x."removedAt" IS NULL)
        ORDER BY p."receivedOn" DESC, p."id" DESC LIMIT ${limit}`;
      const payments = new Map((await this.prisma.payment.findMany({ where: { id: { in: rows.map((r) => r.id) } } })).map((p) => [p.id, p] as const));
      return rows.flatMap((r) => {
        const payment = payments.get(r.id);
        return payment ? [{ payment, statementMonth: r.statementMonth }] : [];
      });
    },
    recentReceivedFromOthers: async (organizationIds, userId, since, limit) => {
      if (organizationIds.length === 0) return [];
      const rows = await this.prisma.payment.findMany({
        where: {
          organizationId: { in: [...organizationIds] },
          status: 'POSTED',
          createdAt: { gt: since },
          statementConfirmId: null,
          OR: [{ origin: 'INTEGRATION' }, { AND: [{ createdByUserId: { not: null } }, { createdByUserId: { not: userId } }] }],
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
      });
      return rows;
    },
    listNotOnStatement: async (organizationId, range) => {
      const rows = await this.prisma.payment.findMany({
        where: {
          organizationId, status: 'POSTED', statementConfirmId: null, statementLinkConfirmId: null,
          OR: [
            { receivedOn: { gte: range.receivedFrom, lte: range.receivedTo } },
            { cheque: { direction: 'RECEIVED', state: { notIn: ['BOUNCED', 'RETURNED'] }, OR: [{ maturityOn: { gte: range.chequeFrom, lte: range.chequeTo } }, { handedOn: { gte: range.chequeFrom, lte: range.chequeTo } }] } },
          ],
        },
        include: { customer: { select: { name: true } }, cheque: { select: { maturityOn: true, handedOn: true, state: true } } },
        orderBy: [{ receivedOn: 'desc' }, { id: 'desc' }],
        take: range.limit,
      });
      return rows
        .filter((r) => !r.cheque || (r.cheque.state !== 'BOUNCED' && r.cheque.state !== 'RETURNED'))
        .map(({ customer, cheque, ...payment }) => ({ payment, customerName: customer?.name ?? null, cheque }));
    },
    statementIncomeWithoutInvoiceCounts: async (organizationId) =>
      tallyByCurrency(
        await this.prisma.$queryRaw<Array<{ currency: string }>>`
          ${statementMadePayments(organizationId)}
          SELECT p."currency"::text AS "currency" FROM made JOIN "payments" p ON p."id" = made."paymentId" JOIN "bank_statement_confirms" c ON c."id" = made."confirmId"
          WHERE p."organizationId" = ${organizationId}::uuid AND p."status" = 'POSTED'
            AND NOT EXISTS (SELECT 1 FROM "external_invoices" x WHERE x."organizationId" = p."organizationId" AND x."entryKind" = 'RECEIVED' AND x."entryId" = p."id" AND x."removedAt" IS NULL)`,
      ),
    allocationsByRequestKey: (organizationId, clientRequestKey) =>
      this.prisma.paymentAllocation.findMany({ where: { organizationId, clientRequestKey: requestKeyWhere(clientRequestKey) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
    findReplacedBy: (organizationId, paymentId) => this.prisma.payment.findFirst({ where: { organizationId, replacesPaymentId: paymentId, status: 'POSTED' } }),
    findStandingReplacement: (organizationId, paymentId) => standingReplacementOf(this.prisma, organizationId, paymentId),
    capture: (input, at) =>
      this.paymentWrite(() =>
        this.prisma.$transaction(async (tx) => {
          const { payment } = await createPaymentTx(tx, { ...input, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations: [] }, at);
          const postedCount = await tx.payment.count({ where: { organizationId: input.organizationId, status: 'POSTED' } });
          return { payment, postedCount };
        }),
      ),
    undoCapture: async (organizationId, paymentId, userId, at) => {
      // One conditional write. allocate() holds FOR UPDATE on this row; whichever commits first wins, and Postgres
      // re-checks this WHERE against the row allocate() left behind, so an allocation is never silently undone.
      const { count } = await this.prisma.$transaction(async (tx) => {
        const where = { id: paymentId, organizationId, origin: 'CAPTURE' as const, createdByUserId: userId, status: 'POSTED' as const, allocatedMinor: 0n };
        if (await tx.payment.findFirst({ where, select: { id: true } })) await lockPaymentPeriodTx(tx, organizationId, paymentId);
        return tx.payment.updateMany({ where, data: { status: 'REVERSED', reversedAt: at, reversalReason: CAPTURE_UNDO_REASON, version: { increment: 1 }, updatedAt: at } });
      });
      const payment = await this.prisma.payment.findFirst({ where: { id: paymentId, organizationId } });
      if (count === 1) return { result: 'reversed', payment };
      if (!payment || payment.origin !== 'CAPTURE' || payment.createdByUserId !== userId) return { result: 'not-found', payment: null };
      if (payment.status !== 'REVERSED') return { result: 'allocated', payment };
      return { result: payment.reversalReason === CAPTURE_UNDO_REASON ? 'already-reversed' : 'reversed-elsewhere', payment };
    },
    // Same single-transaction shape as receivables.redateAdjustment (MUT-223 pre-landing review).
    redateCapture: (organizationId, paymentId, userId, expectedVersion, receivedOn, at, anyMaker = false) =>
      this.prisma.$transaction(async (tx): Promise<UpdateResult<PaymentRecord>> => {
        const owned = { id: paymentId, organizationId, ...(anyMaker ? {} : { origin: 'CAPTURE' as const, createdByUserId: userId }), status: 'POSTED' as const };
        if (await tx.payment.findFirst({ where: owned, select: { id: true } })) await lockPaymentPeriodTx(tx, organizationId, paymentId, receivedOn);
        const { count } = await tx.payment.updateMany({ where: { ...owned, version: expectedVersion }, data: { receivedOn, version: { increment: 1 }, updatedAt: at } });
        if (count === 1) return { kind: 'updated', record: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }) };
        const record = await tx.payment.findFirst({ where: owned });
        return record ? { kind: 'stale', record } : { kind: 'not_found' };
      }),
    setPaymentAccount: (organizationId, paymentId, userId, expectedVersion, paymentAccountId, at, anyMaker = false) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<UpdateResult<PaymentRecord>> => {
          const owned = { id: paymentId, organizationId, ...(anyMaker ? {} : { origin: 'CAPTURE' as const, createdByUserId: userId }), status: 'POSTED' as const };
          if (await tx.payment.findFirst({ where: owned, select: { id: true } })) await lockPaymentPeriodTx(tx, organizationId, paymentId);
          const { count } = await tx.payment.updateMany({ where: { ...owned, version: expectedVersion }, data: { paymentAccountId, version: { increment: 1 }, updatedAt: at } });
          if (count === 1) return { kind: 'updated', record: await tx.payment.findUniqueOrThrow({ where: { id: paymentId } }) };
          const record = await tx.payment.findFirst({ where: owned });
          return record ? { kind: 'stale', record } : { kind: 'not_found' };
        }),
      ),
    linkCustomer: (organizationId, paymentId, expectedVersion, customerId, at, projectId) =>
      this.prisma.$transaction(async (tx): Promise<UpdateResult<PaymentRecord>> => {
        await lockPaymentPeriodTx(tx, organizationId, paymentId);
        // MUT-1956: a client chosen later ends a private sale.
        const { count } = await tx.payment.updateMany({ where: { id: paymentId, organizationId, status: 'POSTED', customerId: null, allocatedMinor: 0n, version: expectedVersion }, data: { customerId, ...(projectId ? { projectId } : {}), privateSale: false, version: { increment: 1 }, updatedAt: at } });
        const record = await tx.payment.findFirst({ where: { id: paymentId, organizationId } });
        if (!record) return { kind: 'not_found' };
        return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
      }),
    joinSame: async (organizationId, { keepId, keepVersion, dropId, dropVersion }, at) =>
      this.prisma
        .$transaction(async (tx) => {
          await lockPaymentPeriodTx(tx, organizationId, keepId);
          await lockPaymentPeriodTx(tx, organizationId, dropId);
          const rows = await lockPaymentsInIdOrder(tx, organizationId, [keepId, dropId]);
          const keep = rows.get(keepId);
          const drop = rows.get(dropId);
          if (!keep || !drop || keep.status !== 'POSTED' || drop.status !== 'POSTED' || keep.version !== keepVersion || drop.version !== dropVersion || bothOnStatement(keep, drop)) return null;
          await assertNoRefundTx(tx, dropId);
          const paid = await tx.paymentAllocation.findMany({ where: { paymentId: dropId, releasedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
          await lockReceivablesInIdOrder(tx, paid.map((a) => a.receivableId));
          await assertNoneInvoicedTx(tx, paid);
          await markReversedTx(tx, dropId, dropVersion, SAME_PAYMENT_REASON, null, at);
          await releaseAllocationsTx(tx, paid);
          const taken = await tx.payment.update({ where: { id: keepId }, data: { ...takenFrom(keep, drop), version: { increment: 1 }, updatedAt: at } });
          const allocations = await applyAllocations(tx, taken, withinFree(keep, paid), at);
          const invoices = await tx.externalInvoice.findMany({ where: { organizationId, entryKind: 'RECEIVED', entryId: dropId }, select: { id: true } });
          const invoiceIds = invoices.map((x) => x.id);
          if (invoiceIds.length > 0) await tx.externalInvoice.updateMany({ where: { id: { in: invoiceIds } }, data: { entryId: keepId } });
          const { version } = await tx.payment.findUniqueOrThrow({ where: { id: keepId }, select: { version: true } });
          return { keepId, keepVersion: version, dropId, dropVersion: dropVersion + 1, allocationIds: allocations.map((a) => a.id), invoiceIds, before: keptValuesOf(keep) };
        }, CORRECT_TX_OPTIONS)
        .catch((err: unknown) => {
          throw asLockConflict(err);
        }),
    splitSame: async (organizationId, join, at) =>
      this.prisma
        .$transaction(async (tx): Promise<'done' | 'stale' | 'gone'> => {
          await lockPaymentPeriodTx(tx, organizationId, join.keepId);
          const rows = await lockPaymentsInIdOrder(tx, organizationId, [join.keepId, join.dropId]);
          const keep = rows.get(join.keepId);
          const drop = rows.get(join.dropId);
          if (!keep || !drop) return 'gone';
          if (keep.status !== 'POSTED' || drop.status !== 'REVERSED' || keep.version !== join.keepVersion || drop.version !== join.dropVersion) return 'stale';
          await lockOpenPeriod(tx, organizationId, [drop.receivedOn]);
          const moved = await tx.paymentAllocation.findMany({ where: { id: { in: join.allocationIds }, paymentId: join.keepId, releasedAt: null } });
          const theirs = await tx.paymentAllocation.findMany({ where: { paymentId: join.dropId, releasedAt: null } });
          await lockReceivablesInIdOrder(tx, [...moved, ...theirs].map((a) => a.receivableId));
          const freed = new Map<string, bigint>();
          for (const a of moved) freed.set(a.receivableId, (freed.get(a.receivableId) ?? 0n) + a.amountMinor);
          for (const a of theirs) {
            const r = await tx.receivable.findUniqueOrThrow({ where: { id: a.receivableId } });
            if (a.amountMinor > r.grossMinor - r.paidMinor - r.creditedMinor - r.writtenOffMinor + (freed.get(a.receivableId) ?? 0n)) return 'stale';
          }
          await tx.paymentAllocation.updateMany({ where: { id: { in: moved.map((a) => a.id) } }, data: { releasedAt: at } });
          await releaseAllocationsTx(tx, moved);
          for (const a of theirs) await settleReceivable(tx, a.receivableId, { paidMinor: { increment: a.amountMinor } });
          const sum = (list: ReadonlyArray<{ amountMinor: bigint }>) => list.reduce((total, a) => total + a.amountMinor, 0n);
          await tx.payment.update({ where: { id: join.keepId }, data: { ...givenBack(keep, drop, join.before), allocatedMinor: { decrement: sum(moved) }, version: { increment: 1 }, updatedAt: at } });
          await tx.payment.update({ where: { id: join.dropId }, data: { status: 'POSTED', reversedAt: null, reversalReason: null, reversalReasonCode: null, allocatedMinor: sum(theirs), version: { increment: 1 }, updatedAt: at } });
          if (join.invoiceIds.length > 0) await tx.externalInvoice.updateMany({ where: { id: { in: join.invoiceIds }, organizationId, entryId: join.keepId }, data: { entryId: join.dropId } });
          return 'done';
        }, CORRECT_TX_OPTIONS)
        .catch((err: unknown) => {
          throw asLockConflict(err);
        }),
    markPrivateSale: async (organizationId, paymentId, at) => {
      await this.prisma.payment.updateMany({ where: { id: paymentId, organizationId, status: 'POSTED', customerId: null }, data: { privateSale: true, updatedAt: at } });
    },
    // One transaction, so the record returned (and audited) is the one this write produced (MUT-481 review 3).
    setReceiptNumber: (organizationId, paymentId, expectedVersion, receiptNumber, at) =>
      this.prisma.$transaction(async (tx): Promise<UpdateResult<PaymentRecord>> => {
        await lockPaymentPeriodTx(tx, organizationId, paymentId);
        const { count } = await tx.payment.updateMany({ where: { id: paymentId, organizationId, status: 'POSTED', version: expectedVersion }, data: { receiptNumber, version: { increment: 1 }, updatedAt: at } });
        // A miss re-reads without the status filter, so a reversed payment is told apart from a stale version (review R3).
        const record = await tx.payment.findFirst({ where: { id: paymentId, organizationId } });
        if (!record) return { kind: 'not_found' };
        return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
      }),
  };

  /** MUT-61: allocationStateOf (payments/allocation-state.ts) as a where clause, POSTED payments only. */
  private allocationStateWhere(state: AllocationState): Prisma.PaymentWhereInput {
    const amount = this.prisma.payment.fields.amountMinor;
    if (state === 'unallocated') return { status: 'POSTED', allocatedMinor: 0n };
    if (state === 'partial') return { status: 'POSTED', allocatedMinor: { gt: 0n, lt: amount } };
    return { status: 'POSTED', allocatedMinor: { gte: amount } };
  }

  private async entityIdsForExternal(organizationId: string, entityType: ExternalEntityType, filter: CustomerFilter | ProjectFilter): Promise<string[] | null> {
    if (filter.externalId === undefined) return null;
    const refs = await this.externalReferences.findByExternalIds(organizationId, filter.provider ?? 'MALAFAT', entityType, [filter.externalId]);
    return refs.map((r) => r.entityId);
  }

  /** The live receivables a filter keeps (MUT-1988 added the search and the amount range). */
  private async receivableWhere(organizationId: string, filter: ReceivableFilter): Promise<Prisma.ReceivableWhereInput> {
    const customerIds = filter.search ? (await this.prisma.customer.findMany({ where: { organizationId, name: { contains: escapeLike(filter.search.text), mode: 'insensitive' } }, select: { id: true } })).map((c) => c.id) : [];
    const range = filter.amountRange;
    return {
      organizationId,
      deletedAt: null,
      ...(filter.customerId ? { customerId: filter.customerId } : {}),
      ...(filter.projectId ? { projectId: filter.projectId } : {}),
      ...(filter.currency ? { currency: filter.currency } : {}),
      ...(filter.amountMinor !== undefined ? { grossMinor: filter.amountMinor } : range ? { grossMinor: { ...(range.minMinor !== undefined ? { gte: range.minMinor } : {}), ...(range.maxMinor !== undefined ? { lte: range.maxMinor } : {}) } } : {}),
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.origin ? { origin: filter.origin } : {}),
      ...(filter.dueBefore || filter.dueAfter ? { dueDate: { ...(filter.dueBefore ? { lte: filter.dueBefore } : {}), ...(filter.dueAfter ? { gte: filter.dueAfter } : {}) } } : {}),
      ...(filter.postedFrom || filter.postedTo ? { postingDate: { ...(filter.postedFrom ? { gte: filter.postedFrom } : {}), ...(filter.postedTo ? { lte: filter.postedTo } : {}) } } : {}),
      ...(filter.search ? { AND: [receivableSearchWhere(filter.search, customerIds)] } : {}),
    };
  }

  // ---- MUT-42: expenses ----------------------------------------------------

  readonly expenses: ExpenseRepository = {
    // The row insert itself lives in createExpenseRow so MUT-66's filing can run it inside its own transaction.
    // MUT-312: every expense write checks the month close inside its transaction (lockOpenPeriod, org row first).
    create: (input, at, options) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOpenPeriod(tx, input.organizationId, [input.occurredOn]);
          return createExpenseWithChequeTx(tx, input, options?.cheque, at);
        }),
      ),
    needsReceipt: async (organizationId, page, filter) => {
      // MUT-1448 (ADR-480): the month is the statement's for a statement's expense, else that of the expense's own date,
      // so the order and the cursor need one computed key: ids and months come from SQL, the rows from Prisma.
      const c = page.cursor;
      const after = c ? Prisma.sql`AND (${NEEDS_RECEIPT_MONTH}, e."occurredOn", e."id") < (${c.statementMonth}, ${c.occurredOn}, ${c.id}::uuid)` : Prisma.empty;
      const keys = await this.prisma.$queryRaw<Array<{ id: string; month: string }>>`
        SELECT e."id", ${NEEDS_RECEIPT_MONTH} AS "month"
        FROM "expenses" e
        LEFT JOIN "bank_statement_confirms" c ON c."id" = e."statementConfirmId"
        WHERE ${needsReceiptWhere(organizationId, filter)}
          ${after}
        ORDER BY 2 DESC, e."occurredOn" DESC, e."id" DESC
        LIMIT ${page.limit + 1}`;
      const pageKeys = keys.slice(0, page.limit);
      const rows = await this.prisma.expense.findMany({ where: { organizationId, id: { in: pageKeys.map((k) => k.id) } } });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const items = pageKeys.flatMap((k) => {
        const expense = byId.get(k.id);
        return expense ? [{ expense, statementMonth: k.month }] : [];
      });
      const last = items[items.length - 1];
      return { items, nextCursor: keys.length > page.limit && last ? { statementMonth: last.statementMonth, occurredOn: last.expense.occurredOn, id: last.expense.id } : null };
    },
    needsReceiptCounts: async (organizationId) =>
      tallyByCurrency(
        await this.prisma.$queryRaw<Array<{ currency: string }>>`
          SELECT e."currency"::text AS "currency" FROM "expenses" e
          LEFT JOIN "bank_statement_confirms" c ON c."id" = e."statementConfirmId"
          WHERE ${needsReceiptWhere(organizationId)}`,
      ),
    needsReceiptIds: async (organizationId, filter) =>
      (
        await this.prisma.$queryRaw<Array<{ id: string }>>`
          SELECT e."id"::text AS "id" FROM "expenses" e
          LEFT JOIN "bank_statement_confirms" c ON c."id" = e."statementConfirmId"
          WHERE ${needsReceiptWhere(organizationId, filter)}
          ORDER BY e."occurredOn" DESC, e."id" DESC`
      ).map((r) => r.id),
    needsReceiptTotals: async (organizationIds) => {
      if (organizationIds.length === 0) return new Map();
      const rows = await this.prisma.$queryRaw<Array<{ organizationId: string; n: bigint }>>`
        SELECT e."organizationId"::text AS "organizationId", count(*) AS "n" FROM "expenses" e
        WHERE ${needsReceiptWhere(organizationIds)}
        GROUP BY 1`;
      return new Map(rows.map((r) => [r.organizationId, Number(r.n)]));
    },
    needsReceiptByMonth: async (organizationId, range) =>
      new Map(
        (
          await this.prisma.$queryRaw<Array<{ month: string; n: bigint }>>`
            SELECT left(e."occurredOn", 7) AS "month", count(*) AS "n" FROM "expenses" e
            WHERE ${needsReceiptWhere(organizationId, range)}
            GROUP BY 1`
        ).map((r) => [r.month, Number(r.n)]),
      ),
    waiveNeedsReceiptMonth: (organizationId, month, at) =>
      this.prisma.$transaction(async (tx) => {
        // The one rule body (needsReceiptWhere) picks the rows; FOR UPDATE keeps another write from slipping between pick and mark.
        const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT e."id"::text AS "id" FROM "expenses" e
          LEFT JOIN "bank_statement_confirms" c ON c."id" = e."statementConfirmId"
          WHERE ${needsReceiptWhere(organizationId)} AND ${NEEDS_RECEIPT_MONTH} = ${month}
          ORDER BY e."id" FOR UPDATE OF e`;
        const ids = rows.map((r) => r.id);
        if (ids.length > 0) await tx.expense.updateMany({ where: { organizationId, id: { in: ids } }, data: { receiptWaived: true, version: { increment: 1 }, updatedAt: at } });
        return ids;
      }),
    waiveReceipts: (organizationId, ids, at) =>
      this.prisma.$transaction(async (tx) => {
        const wanted = [...new Set(ids)];
        const locked = await tx.$queryRaw<Array<{ id: string; receiptWaived: boolean }>>`
          SELECT "id"::text AS "id", "receiptWaived" FROM "expenses"
          WHERE "organizationId" = ${organizationId}::uuid AND "deletedAt" IS NULL AND "id" = ANY(${wanted}::uuid[])
          ORDER BY "id" FOR UPDATE`;
        const waived = new Map(locked.map((r) => [r.id, r.receiptWaived]));
        const unknown = wanted.find((id) => !waived.has(id));
        if (unknown) return { kind: 'not_found' as const, id: unknown };
        const open = wanted.filter((id) => !waived.get(id));
        if (open.length === 0) return { kind: 'done' as const, ids: [] };
        // The one rule body (needsReceiptWhere) says which of them wait for a receipt.
        const listed = new Set((await tx.$queryRaw<Array<{ id: string }>>`SELECT e."id"::text AS "id" FROM "expenses" e WHERE ${needsReceiptWhere(organizationId)} AND e."id" = ANY(${open}::uuid[])`).map((r) => r.id));
        const unlisted = open.find((id) => !listed.has(id));
        if (unlisted) return { kind: 'not_listed' as const, id: unlisted };
        await tx.expense.updateMany({ where: { organizationId, id: { in: open } }, data: { receiptWaived: true, version: { increment: 1 }, updatedAt: at } });
        return { kind: 'done' as const, ids: open.sort() };
      }),
    unwaiveReceipts: (organizationId, ids, at) =>
      this.prisma.$transaction(async (tx) => {
        const rows = await tx.expense.findMany({ where: { organizationId, id: { in: [...ids] }, deletedAt: null, receiptWaived: true }, select: { id: true }, orderBy: { id: 'asc' } });
        const changed = rows.map((r) => r.id);
        if (changed.length > 0) await tx.expense.updateMany({ where: { organizationId, id: { in: changed } }, data: { receiptWaived: false, version: { increment: 1 }, updatedAt: at } });
        return changed;
      }),
    withoutReceiptSummaries: async (organizationIds, filter) => {
      if (organizationIds.length === 0) return new Map();
      const rows = await this.prisma.$queryRaw<Array<{ organizationId: string; currency: string; categoryId: string | null; total: bigint; n: bigint }>>`
        SELECT e."organizationId"::text AS "organizationId", e."currency"::text AS "currency", e."categoryId"::text AS "categoryId", sum(e."amountMinor") AS "total", count(*) AS "n"
        FROM "expenses" e
        WHERE ${withoutReceiptWhere(organizationIds, filter)}
        GROUP BY 1, 2, 3`;
      return withoutReceiptSummariesOf(rows.map((r) => ({ organizationId: r.organizationId, currency: r.currency, categoryId: r.categoryId, totalMinor: BigInt(r.total), count: Number(r.n) })));
    },
    withoutReceiptItems: async (organizationId, page, filter) => {
      const c = page.cursor;
      const after = c ? Prisma.sql`AND (e."occurredOn", e."id") < (${c.occurredOn}, ${c.id}::uuid)` : Prisma.empty;
      const keys = await this.prisma.$queryRaw<Array<{ id: string }>>`
        SELECT e."id"::text AS "id" FROM "expenses" e
        WHERE ${withoutReceiptWhere([organizationId], filter)} ${after}
        ORDER BY e."occurredOn" DESC, e."id" DESC
        LIMIT ${page.limit + 1}`;
      const pageIds = keys.slice(0, page.limit).map((k) => k.id);
      const rows = await this.prisma.expense.findMany({ where: { organizationId, id: { in: pageIds } } });
      const byId = new Map(rows.map((r) => [r.id, r]));
      const items = pageIds.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
      const last = items[items.length - 1];
      return { items, nextCursor: keys.length > page.limit && last ? { occurredOn: last.occurredOn, id: last.id } : null };
    },
    setReceiptWaived: async (organizationId, id, waived, at) => {
      const { count } = await this.prisma.expense.updateMany({ where: { id, organizationId, deletedAt: null, receiptWaived: !waived }, data: { receiptWaived: waived, version: { increment: 1 }, updatedAt: at } });
      const record = await this.prisma.expense.findFirst({ where: { id, organizationId, deletedAt: null } });
      return record ? { record, changed: count === 1 } : null;
    },
    getById: (organizationId, id, options) =>
      this.prisma.expense.findFirst({ where: { id, organizationId, deletedAt: null, ...(options?.withReceipt ? { receipts: { some: READY_RECEIPT } } : {}), ...ownWhere(options) } }),
    list: async (organizationId, filter, page) => {
      const rows: ExpenseRecord[] = await this.prisma.expense.findMany({
        // One AND array (MUT-267 Q1): the group clause and the cursor each need their own OR, and spread keys would overwrite each other.
        where: { organizationId, deletedAt: null, AND: [expenseWhere(filter), expenseCursorWhere(page.cursor)] },
        orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
      });
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { occurredOn: last.occurredOn, id: last.id } : null };
    },
    update: (organizationId, id, expectedVersion, patch, at, own, options) => {
      assertExpensePatchWritable(patch);
      return translate(() =>
        this.prisma.$transaction(async (tx) => {
          const data: Prisma.ExpenseUncheckedUpdateManyInput = { version: { increment: 1 }, updatedAt: at };
          for (const [k, v] of Object.entries(patch)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
          // MUT-574 phase 2 (ADR-629): an edit of the number or a compared field drops the stored check.
          if (clearsAllocationCheck(patch)) Object.assign(data, allocationCheckColumns(null));
          // MUT-312 (§9.2): the old date and the new one must both be open (an approval decision is an update too, O6).
          // A date changed meanwhile also changed the version, so the version check below refuses that write.
          const current = await tx.expense.findFirst({ where: { id, organizationId, deletedAt: null, ...ownWhere(own) }, select: { occurredOn: true } });
          if (current) await lockOpenPeriod(tx, organizationId, [current.occurredOn, patch.occurredOn]);
          // MUT-305 (O7): the own-rows scope sits in the same where as the version check, so another person's row is never written.
          const { count } = await tx.expense.updateMany({ where: { id, organizationId, deletedAt: null, version: expectedVersion, ...ownWhere(own) }, data });
          const record = await tx.expense.findFirst({ where: { id, organizationId, deletedAt: null, ...ownWhere(own) } });
          if (!record) return { kind: 'not_found' as const };
          if (count !== 1) return { kind: 'stale' as const, record };
          // MUT-881: the audit row commits with the edit, or neither does.
          if (options?.auditFor) await writeAudit(tx, options.auditFor(record), at);
          return { kind: 'updated' as const, record };
        }),
      );
    },
    // MUT-574 phase 2 (ADR-629): not an edit (no version, no updatedAt, no month-close check: it changes no money).
    recordAllocationCheck: async (organizationId, id, check) => {
      const { count } = await this.prisma.expense.updateMany({ where: { id, organizationId, deletedAt: null }, data: allocationCheckColumns(check) });
      return count === 1 ? this.prisma.expense.findFirst({ where: { id, organizationId, deletedAt: null } }) : null;
    },
    // MUT-1468: no month-close check (a paid answer changes no money); the version check is the update's own.
    setPaidWith: (organizationId, id, expectedVersion, paidWith, at, own, paymentAccountId) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const data = { paidWith, ...(paymentAccountId !== undefined ? { paymentAccountId } : {}), version: { increment: 1 }, updatedAt: at };
          const { count } = await tx.expense.updateMany({ where: { id, organizationId, deletedAt: null, version: expectedVersion, ...ownWhere(own) }, data });
          const record = await tx.expense.findFirst({ where: { id, organizationId, deletedAt: null, ...ownWhere(own) } });
          if (!record) return { kind: 'not_found' as const };
          return count === 1 ? { kind: 'updated' as const, record } : { kind: 'stale' as const, record };
        }),
      ),
    lastPaymentForVendor: async (organizationId, vendorId, own) =>
      this.prisma.expense.findFirst({
        where: { organizationId, vendorId, deletedAt: null, paidWith: { not: null }, ...ownWhere(own) },
        orderBy: [{ occurredOn: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        select: { paidWith: true, paymentAccountId: true },
      }),
    softDelete: (organizationId, id, at, receipts, own) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-312 (§9.2): a live row dated in a closed month stays.
        const live = await tx.expense.findFirst({ where: { id, organizationId, deletedAt: null, ...ownWhere(own) }, select: { occurredOn: true } });
        if (live) await lockOpenPeriod(tx, organizationId, [live.occurredOn]);
        const { count } = await tx.expense.updateMany({ where: { id, organizationId, deletedAt: null, ...ownWhere(own) }, data: { deletedAt: at } });
        const record = await tx.expense.findFirst({ where: { id, organizationId, ...ownWhere(own) } });
        if (!record) return null;
        if (count !== 1) return { record, changed: false, removedReceipts: [] };
        // MUT-255: READY receipts go back to the library ('unlink'); everything left goes with the expense.
        if (receipts === 'unlink') {
          await tx.expenseReceipt.updateMany({ where: { organizationId, expenseId: id, status: 'READY', deletedAt: null }, data: { expenseId: null, filingStatus: 'TO_REVIEW', unknownAt: null, version: { increment: 1 } } });
        }
        const pending = await tx.expenseReceipt.findMany({ where: { organizationId, expenseId: id, deletedAt: null } });
        await tx.expenseReceipt.updateMany({ where: { id: { in: pending.map((r) => r.id) } }, data: { deletedAt: at } });
        return { record, changed: true, removedReceipts: pending.map((r) => toExpenseReceipt({ ...r, deletedAt: at })) };
      }, RECEIPT_TX_OPTIONS),
    moveToProfile: (params) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { organizationId, expenseId, targetOrganizationId } = params;
          // Expense first, then its receipts: the order a delete and a MUT-44 completion take. A filing onto this
          // expense (fileOntoExpense) holds its own To-review receipt, then waits here, and after the commit finds no
          // live expense on the source.
          // MUT-312: a move takes the expense out of this profile's month and into the target's; both must be open.
          const dated = await tx.expense.findFirst({ where: { id: expenseId, organizationId, deletedAt: null }, select: { occurredOn: true } });
          if (dated) {
            await lockOpenPeriod(tx, organizationId, [dated.occurredOn]);
            await lockOpenPeriod(tx, targetOrganizationId, [dated.occurredOn]);
          }
          if (!(await lockLiveExpense(tx, organizationId, expenseId))) return { kind: 'not_found' as const };
          const { version } = await tx.expense.findUniqueOrThrow({ where: { id: expenseId }, select: { version: true } });
          if (version !== params.expectedVersion) return { kind: 'stale' as const, currentVersion: version };
          const live = await tx.$queryRaw<Array<{ id: string; status: string; storageKey: string; createdAt: Date }>>`SELECT "id", "status", "storageKey", "createdAt" FROM "expense_receipts" WHERE "organizationId" = ${organizationId}::uuid AND "expenseId" = ${expenseId}::uuid AND "deletedAt" IS NULL ORDER BY "id" FOR NO KEY UPDATE`;
          // TD-309: an upload left unfinished past the pending window goes with the move instead of blocking it.
          const abandoned = live.filter((r) => r.status === 'PENDING_UPLOAD' && r.createdAt < params.abandonedBefore);
          const onExpense = live.filter((r) => !abandoned.includes(r));
          if (onExpense.some((r) => r.status !== 'READY')) return { kind: 'receipt_not_ready' as const };
          const wanted = Object.keys(params.receiptKeys).sort();
          if (onExpense.length !== wanted.length || onExpense.map((r) => r.id).sort().some((id, i) => id !== wanted[i])) return { kind: 'receipts_changed' as const, currentVersion: version };

          // MUT-574 phase 2: the check was against the source profile's own VAT number; the target checks again.
          const data: Prisma.ExpenseUncheckedUpdateInput = { organizationId: targetOrganizationId, ...allocationCheckColumns(null), version: { increment: 1 }, updatedAt: params.at };
          for (const [k, v] of Object.entries(params.patch)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
          const expense = await tx.expense.update({ where: { id: expenseId }, data });
          const receipts: ExpenseReceiptRecord[] = [];
          for (const r of onExpense) {
            const { approved } = await tx.expenseReceipt.findUniqueOrThrow({ where: { id: r.id }, select: { approved: true } });
            const moved = await tx.expenseReceipt.update({
              where: { id: r.id },
              data: {
                organizationId: targetOrganizationId,
                storageKey: params.receiptKeys[r.id]!,
                ...RESCAN_AFTER_COPY(),
                version: { increment: 1 },
                ...(approved !== null && typeof approved === 'object' ? { approved: { ...(approved as Prisma.JsonObject), categoryId: params.approvedCategoryId } } : {}),
              },
            });
            receipts.push(toExpenseReceipt(moved));
          }
          if (abandoned.length > 0) {
            await tx.expenseReceipt.updateMany({ where: { id: { in: abandoned.map((r) => r.id) } }, data: { deletedAt: params.at, version: { increment: 1 } } });
          }
          await tx.expenseGroupOverride.deleteMany({ where: { expenseId } });
          if (params.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(params.audit, params.at) });
          return {
            kind: 'moved' as const,
            expense,
            receipts,
            previousStorageKeys: onExpense.map((r) => r.storageKey),
            abandonedStorageKeys: abandoned.map((r) => r.storageKey).filter((k) => k !== ''),
          };
        }, RECEIPT_TX_OPTIONS),
      ),
    totalsByCurrency: async (organizationId, filter) => {
      const rows = await this.prisma.expense.groupBy({
        by: ['currency'],
        where: { organizationId, deletedAt: null, ...expenseWhere(filter) },
        _sum: { amountMinor: true },
        _count: { _all: true },
        orderBy: { currency: 'asc' },
      });
      return rows.map((r) => ({ currency: r.currency, totalMinor: r._sum.amountMinor ?? 0n, count: r._count._all }));
    },
    spentByVendor: async (organizationId, filter) => {
      const rows = await this.prisma.expense.groupBy({
        by: ['vendorId', 'currency'],
        where: { organizationId, deletedAt: null, ...expenseWhere({ ...filter, approval: 'APPROVED' }), vendorId: { not: null } },
        _sum: { amountMinor: true },
        _count: { _all: true },
      });
      return rows.flatMap((r) => (r.vendorId === null ? [] : [{ vendorId: r.vendorId, currency: r.currency, totalMinor: r._sum.amountMinor ?? 0n, count: r._count._all }]));
    },
    supplierSummaries: async (organizationId, filter, page) => {
      const c = page.cursor;
      // Live expenses grouped by vendor, from the [organizationId, vendorId] index; the keyset is on the grouped pair.
      const rows = await this.prisma.$queryRaw<Array<{ vendorId: string; name: string; expenseCount: number; lastOccurredOn: string }>>`
        SELECT e."vendorId"::text AS "vendorId", v."canonicalName" AS "name", count(*)::int AS "expenseCount", max(e."occurredOn") AS "lastOccurredOn"
        FROM "expenses" e
        JOIN "vendors" v ON v."id" = e."vendorId"
        WHERE e."organizationId" = ${organizationId}::uuid AND e."deletedAt" IS NULL AND e."vendorId" IS NOT NULL AND e."approval" <> 'TO_REVIEW'
          ${filter.createdByUserId ? Prisma.sql`AND e."createdByUserId" = ${filter.createdByUserId}::uuid` : Prisma.empty}
          ${filter.withReceipt ? Prisma.sql`AND EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL)` : Prisma.empty}
          ${page.nameKey ? Prisma.sql`AND EXISTS (SELECT 1 FROM "vendor_names" n WHERE n."vendorId" = v."id" AND n."nameKey" LIKE ${`%${escapeLike(page.nameKey)}%`} ESCAPE '\\')` : Prisma.empty}
        GROUP BY e."vendorId", v."canonicalName"
        ${c ? Prisma.sql`HAVING (max(e."occurredOn"), e."vendorId") < (${c.lastOccurredOn}, ${c.vendorId}::uuid)` : Prisma.empty}
        ORDER BY max(e."occurredOn") DESC, e."vendorId" DESC
        LIMIT ${page.limit + 1}`;
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { lastOccurredOn: last.lastOccurredOn, vendorId: last.vendorId } : null };
    },
    countsByCategory: async (organizationId, filter) => {
      const rows = await this.prisma.expense.groupBy({
        by: ['categoryId'],
        where: { organizationId, deletedAt: null, categoryId: { not: null }, ...expenseWhere(filter) },
        _count: { _all: true },
      });
      return Object.fromEntries(rows.flatMap((r) => (r.categoryId === null ? [] : [[r.categoryId, r._count._all] as const])));
    },
    vendorFilingsBy: async ({ userId, profileIds, vendorKeys, since }) => {
      if (profileIds.length === 0 || vendorKeys.length === 0) return [];
      const keys = [...vendorKeys];
      const rows = await this.prisma.expense.findMany({
        where: { organizationId: { in: [...profileIds] }, createdByUserId: userId, deletedAt: null, occurredOn: { gte: since }, vendorRef: { names: { some: { nameKey: { in: keys } } } } },
        distinct: ['organizationId', 'vendorId'],
        select: { organizationId: true, vendorRef: { select: { names: { where: { nameKey: { in: keys } }, select: { nameKey: true } } } } },
      });
      const pairs = new Map<string, VendorFiling>();
      for (const r of rows) for (const n of r.vendorRef?.names ?? []) pairs.set(`${r.organizationId}:${n.nameKey}`, { profileId: r.organizationId, vendorKey: n.nameKey });
      return [...pairs.values()];
    },
    vendorChargesBy: async ({ userId, profileIds, since, limit }) => {
      if (profileIds.length === 0) return [];
      const rows = await this.prisma.expense.findMany({
        where: { organizationId: { in: [...profileIds] }, createdByUserId: userId, deletedAt: null, occurredOn: { gte: since } },
        orderBy: [{ occurredOn: 'desc' }, { id: 'asc' }],
        take: limit,
        select: { organizationId: true, vendor: true, occurredOn: true, amountMinor: true, currency: true, categoryId: true, vendorRef: { select: { canonicalName: true } }, paymentAccount: { select: { kind: true, tail: true } } },
      });
      return rows.map((r) => ({
        profileId: r.organizationId, vendor: r.vendor, canonicalName: r.vendorRef?.canonicalName ?? null, occurredOn: r.occurredOn as IsoDate, amountMinor: r.amountMinor,
        currency: r.currency, categoryId: r.categoryId, cardTail: r.paymentAccount?.kind === 'CARD' ? r.paymentAccount.tail : null,
      }));
    },
  };

  // MUT-2768: raw SQL, keyed by the person.
  readonly vendorAliases: VendorAliasRepository = {
    listOf: async (userId) =>
      this.prisma.$queryRaw<VendorAliasRecord[]>`SELECT "aliasKey", "vendorKey", "vendorName" FROM "person_vendor_aliases" WHERE "userId" = ${userId}::uuid ORDER BY "aliasKey"`,
    learn: async (userId, { aliasKey, vendorKey, vendorName }, at) => {
      await this.prisma.$transaction([
        this.prisma.$executeRaw`UPDATE "person_vendor_aliases" SET "vendorKey" = ${vendorKey}, "vendorName" = ${vendorName}, "updatedAt" = ${at} WHERE "userId" = ${userId}::uuid AND "vendorKey" = ${aliasKey}`,
        this.prisma.$executeRaw`INSERT INTO "person_vendor_aliases" ("userId", "aliasKey", "vendorKey", "vendorName", "updatedAt") VALUES (${userId}::uuid, ${aliasKey}, ${vendorKey}, ${vendorName}, ${at})
          ON CONFLICT ("userId", "aliasKey") DO UPDATE SET "vendorKey" = EXCLUDED."vendorKey", "vendorName" = EXCLUDED."vendorName", "updatedAt" = EXCLUDED."updatedAt"`,
      ]);
    },
  };

  // ---- MUT-308 (ADR-360): vendor bills, bill payments and allocations -------------------------------------------

  readonly bills: BillRepository = {
    create: (input, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-800 (§9.2, §9.3): the issue date must be in an open month; the org row is read first, as for expenses.
          await lockOpenPeriod(tx, input.organizationId, [input.issueDate]);
          const { receiptId, ...fields } = input;
          if (receiptId) {
            // D8: the receipt is held while it is filed, so a second filing (to a bill or an expense) waits and then sees it FILED.
            const [receipt] = await tx.$queryRaw<Array<{ status: string; filingStatus: string; expenseId: string | null; billId: string | null }>>`SELECT "status", "filingStatus", "expenseId", "billId" FROM "expense_receipts" WHERE "id" = ${receiptId}::uuid AND "organizationId" = ${input.organizationId}::uuid AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
            if (!receipt) return { kind: 'receipt_not_found' as const };
            if (receipt.filingStatus === 'FILED' || receipt.expenseId !== null || receipt.billId !== null) return { kind: 'receipt_already_filed' as const };
            if (receipt.status !== 'READY') return { kind: 'receipt_not_ready' as const };
          }
          const bill: BillRecord = await tx.bill.create({ data: { ...fields, status: 'OPEN', paidMinor: 0n, version: 1, createdAt: at, updatedAt: at } });
          if (receiptId) await tx.expenseReceipt.update({ where: { id: receiptId }, data: { billId: bill.id, filingStatus: 'FILED', version: { increment: 1 } } });
          const events = audit(bill);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'created' as const, bill };
        }, RECEIPT_TX_OPTIONS),
      ),
    createFromExpense: (input, at, stillAllowed, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { organizationId, expenseId } = input;
          // The org row first (the month close, as every expense and bill write), then the expense row, then its receipts:
          // the order a delete, a move and a receipt completion take.
          const dated = await tx.expense.findFirst({ where: { id: expenseId, organizationId, deletedAt: null }, select: { occurredOn: true } });
          if (!dated) return { kind: 'not_found' as const };
          await lockOpenPeriod(tx, organizationId, [dated.occurredOn, input.bill.issueDate]);
          if (!(await lockLiveExpense(tx, organizationId, expenseId))) return { kind: 'not_found' as const };
          // A date changed after the read above also moved the version, so this refuses it.
          const expense: ExpenseRecord = await tx.expense.findUniqueOrThrow({ where: { id: expenseId } });
          if (expense.version !== input.expectedVersion) return { kind: 'stale' as const, currentVersion: expense.version };
          if (!stillAllowed(expense)) return { kind: 'refused' as const, expense };
          const receipts = await tx.expenseReceipt.findMany({ where: { organizationId, expenseId, deletedAt: null }, select: { id: true, status: true } });
          if (receipts.some((r) => r.status !== 'READY')) return { kind: 'receipt_not_ready' as const };
          const bill: BillRecord = await tx.bill.create({ data: { ...input.bill, status: 'OPEN', paidMinor: 0n, version: 1, createdAt: at, updatedAt: at } });
          const receiptIds = receipts.map((r) => r.id);
          // One UPDATE per row sets both sides, so the filing CHECK (one of expense or bill, FILED) holds throughout.
          if (receiptIds.length > 0) await tx.expenseReceipt.updateMany({ where: { id: { in: receiptIds } }, data: { expenseId: null, billId: bill.id, filingStatus: 'FILED', version: { increment: 1 } } });
          await tx.expense.update({ where: { id: expenseId }, data: { deletedAt: at } });
          const events = audit(bill);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'created' as const, bill, receiptIds };
        }, RECEIPT_TX_OPTIONS),
      ),
    getById: (organizationId, id) => this.prisma.bill.findFirst({ where: { id, organizationId, deletedAt: null } }),
    list: async (organizationId, filter, page) => {
      const rows: BillRecord[] = await this.prisma.bill.findMany({
        where: { organizationId, deletedAt: null, AND: [...billWhere(filter), billCursorWhere(page.cursor)] },
        orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
        take: page.limit + 1,
      });
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { dueDate: last.dueDate, id: last.id } : null };
    },
    // MUT-2014: `count=only`: a bounded count.
    count: async (organizationId, filter, cap) =>
      (await this.prisma.bill.findMany({ where: { organizationId, deletedAt: null, AND: billWhere(filter) }, select: { id: true }, take: cap })).length,
    // MUT-1197: one query whatever the number of clients; a window with no overdue bill answers 0.
    overdueCounts: async (windows) => {
      if (windows.length === 0) return new Map();
      const rows = await this.prisma.$queryRaw<Array<{ organizationId: string; overdue: bigint }>>`
        SELECT w.org::text AS "organizationId",
          (SELECT count(*) FROM "bills" b WHERE b."organizationId" = w.org AND b."deletedAt" IS NULL AND b."status" = 'OPEN' AND b."dueDate" < w.d) AS overdue
        FROM unnest(${windows.map((w) => w.organizationId)}::uuid[], ${windows.map((w) => w.asOf)}::text[]) AS w(org, d)`;
      return new Map(rows.map((row) => [row.organizationId, Number(row.overdue)]));
    },
    openBills: (organizationId) => this.prisma.bill.findMany({ where: { organizationId, deletedAt: null, status: 'OPEN' }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }] }),
    update: (organizationId, id, expectedVersion, patch, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-800: the old issue date and the new one must both be open (org row before the bill row).
          const current = await tx.bill.findFirst({ where: { id, organizationId, deletedAt: null }, select: { issueDate: true } });
          if (current) await lockOpenPeriod(tx, organizationId, [current.issueDate, patch.issueDate]);
          const bill = await lockLiveBill(tx, organizationId, id);
          if (!bill) return { kind: 'not_found' as const };
          if (bill.version !== expectedVersion) return { kind: 'stale' as const, bill };
          if (changesPaidMoney(bill, patch)) return { kind: 'has_payments' as const, bill };
          const data: Prisma.BillUncheckedUpdateInput = { version: { increment: 1 }, updatedAt: at };
          for (const [k, v] of Object.entries(patch)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
          const updated: BillRecord = await tx.bill.update({ where: { id }, data });
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
          return { kind: 'updated' as const, bill: updated };
        }),
      ),
    softDelete: (organizationId, id, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-800: a live bill dated in a closed month stays (a bill already deleted answers as before).
        const live = await tx.bill.findFirst({ where: { id, organizationId, deletedAt: null }, select: { issueDate: true } });
        if (live) await lockOpenPeriod(tx, organizationId, [live.issueDate]);
        const [row] = await tx.$queryRaw<Array<{ deletedAt: Date | null }>>`SELECT "deletedAt" FROM "bills" WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        if (!row) return { kind: 'not_found' as const };
        const bill: BillRecord = await tx.bill.findUniqueOrThrow({ where: { id } });
        if (bill.deletedAt) return { kind: 'deleted' as const, bill, changed: false };
        if (bill.paidMinor > 0n) return { kind: 'has_payments' as const };
        // MUT-1800: a live credit on it is undone first, like a payment.
        if (bill.creditedMinor > 0n) return { kind: 'has_credits' as const };
        const deleted: BillRecord = await tx.bill.update({ where: { id }, data: { deletedAt: at, version: { increment: 1 }, updatedAt: at } });
        // D8: deleting the record frees its receipt, back under To review.
        await tx.expenseReceipt.updateMany({ where: { organizationId, billId: id, deletedAt: null }, data: { billId: null, filingStatus: 'TO_REVIEW', unknownAt: null, version: { increment: 1 } } });
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return { kind: 'deleted' as const, bill: deleted, changed: true };
      }, RECEIPT_TX_OPTIONS),
    receipts: async (organizationId, billId) => (await this.prisma.expenseReceipt.findMany({ where: { organizationId, billId, deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toExpenseReceipt),
    fileReceipt: (organizationId, billId, receiptId, maxReceipts) =>
      this.prisma.$transaction(async (tx) => {
        const refused = await lockToReviewReceipt(tx, organizationId, receiptId);
        if (refused) return refused;
        await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${RECEIPT_LOCK_TIMEOUT}'`);
        const [bill] = await tx.$queryRaw<Array<{ deletedAt: Date | null }>>`SELECT "deletedAt" FROM "bills" WHERE "id" = ${billId}::uuid AND "organizationId" = ${organizationId}::uuid FOR NO KEY UPDATE`;
        if (!bill || bill.deletedAt) return { kind: 'bill_not_found' as const };
        if ((await tx.expenseReceipt.count({ where: { organizationId, billId, status: 'READY', deletedAt: null } })) >= maxReceipts) return { kind: 'too_many_receipts' as const };
        const receipt = await markReceiptFiled(tx, organizationId, receiptId, { billId });
        return { kind: 'filed' as const, receipt };
      }, RECEIPT_TX_OPTIONS),
    unfileReceipt: (organizationId, billId, receiptId) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.expenseReceipt.updateMany({ where: { id: receiptId, organizationId, billId, deletedAt: null }, data: { billId: null, filingStatus: 'TO_REVIEW', unknownAt: null, version: { increment: 1 } } });
        if (count !== 1) return { kind: 'not_found' as const };
        return { kind: 'unfiled' as const, receipt: toExpenseReceipt(await tx.expenseReceipt.findUniqueOrThrow({ where: { id: receiptId } })) };
      }, RECEIPT_TX_OPTIONS),
    receiptIdsOf: async (organizationId, billIds) => {
      const ids = new Map<string, string[]>();
      if (billIds.length === 0) return ids;
      const rows = await this.prisma.expenseReceipt.findMany({ where: { organizationId, billId: { in: [...billIds] }, deletedAt: null }, select: { id: true, billId: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
      for (const r of rows) if (r.billId) ids.set(r.billId, [...(ids.get(r.billId) ?? []), r.id]);
      return ids;
    },
    allocationsOfBill: async (organizationId, billId) => {
      const rows = await this.prisma.billAllocation.findMany({
        where: { organizationId, billId },
        include: { billPayment: true },
        orderBy: [{ billPayment: { paidOn: 'desc' } }, { billPayment: { createdAt: 'desc' } }, { id: 'desc' }],
      });
      return rows.map(({ billPayment, ...allocation }) => ({ allocation, payment: billPayment }));
    },
    recordPayment: (input, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { organizationId } = input;
          // One payment at a time per profile: the plan below reads the bills as the lock leaves them.
          await lockOrganization(tx, organizationId);
          // MUT-800: the payment's date (and so its posted expenses') must be in an open month. The org row lock above
          // already orders this against a close, so the watermark is a plain read (FOR SHARE would deadlock with it).
          await assertOpenUnderOrgLock(tx, organizationId, [input.paidOn]);
          const candidates: BillRecord[] = input.allocations
            ? await tx.bill.findMany({ where: { organizationId, deletedAt: null, id: { in: input.allocations.map((a) => a.billId) } } })
            : input.vendorId
              ? await tx.bill.findMany({ where: { organizationId, deletedAt: null, vendorId: input.vendorId, currency: input.currency, status: 'OPEN' } })
              : [];
          const plan = planBillPayment({ currency: input.currency, amountMinor: input.amountMinor, allocations: input.allocations, vendorId: input.vendorId }, candidates);
          if (!plan.ok) return { kind: 'refused' as const, error: plan.error };
          // MUT-1623 G2: one payment, or one per cheque part over the same plan, all in this transaction.
          const parts = input.parts && input.parts.length > 0 ? input.parts : [{ amountMinor: input.amountMinor, cheque: input.cheque ?? null }];
          const slices = splitPlan(plan.allocations, parts.map((part) => part.amountMinor));
          // The bills as this transaction leaves them: a bill may be paid by two parts.
          const byId = new Map(candidates.map((b) => [b.id, { ...b }]));
          const views: BillPaymentView[] = [];
          for (const [n, part] of parts.entries()) {
            const number = await nextBillPaymentNumberTx(tx, organizationId, input.paidOn);
            const payment: BillPaymentRecord = await tx.billPayment.create({
              data: {
                organizationId,
                number,
                vendorId: plan.vendorId,
                currency: input.currency,
                amountMinor: part.amountMinor,
                allocatedMinor: part.amountMinor,
                paidOn: input.paidOn,
                method: input.method,
                reference: input.reference,
                notes: input.notes,
                status: 'POSTED',
                requestId: input.requestId,
                clientRequestKey: n === 0 ? input.clientRequestKey : null,
                createdByUserId: input.createdByUserId,
                version: 1,
                createdAt: new Date(at.getTime() + n),
                updatedAt: at,
                paymentAccountId: input.paymentAccountId ?? null,
              },
            });
            // MUT-1443: the cheque it was paid with, in the same transaction.
            if (part.cheque) await insertChequeTx(tx, { organizationId, direction: 'ISSUED', owner: { billPaymentId: payment.id }, amountMinor: payment.amountMinor, currency: payment.currency, createdByUserId: payment.createdByUserId }, part.cheque, at);
            const allocations: BillAllocationRecord[] = [];
            for (const [i, planned] of slices[n]!.entries()) {
              const bill = byId.get(planned.billId)!;
              const posted = await tx.billAllocation.aggregate({ where: { organizationId, billId: bill.id, billPayment: { status: 'POSTED' } }, _sum: { vatMinor: true } });
              const posting = postingFor({ bill, billPaymentId: payment.id, paidOn: input.paidOn, amountMinor: planned.amountMinor, vatPostedBeforeMinor: posted._sum.vatMinor ?? 0n, createdByUserId: input.createdByUserId, method: input.method, paymentAccountId: input.paymentAccountId ?? null });
              const expense = await createExpenseRow(tx, posting.expense, at);
              allocations.push(await tx.billAllocation.create({ data: { organizationId, billPaymentId: payment.id, billId: bill.id, amountMinor: planned.amountMinor, vatMinor: posting.vatMinor, expenseId: expense.id, createdAt: new Date(at.getTime() + i) } }));
              const paid = bill.paidMinor + planned.amountMinor;
              const status = billStatusFor({ ...bill, paidMinor: paid });
              await tx.bill.update({ where: { id: bill.id }, data: { paidMinor: paid, status, version: { increment: 1 }, updatedAt: at } });
              Object.assign(bill, { paidMinor: paid, status, version: bill.version + 1 });
            }
            const view: BillPaymentView = { payment, allocations };
            const events = audit(view);
            if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
            views.push(view);
          }
          return { kind: 'recorded' as const, view: views[0]!, views };
        }, RECEIPT_TX_OPTIONS),
      ),
    findPaymentByClientRequestKey: async (organizationId, clientRequestKey) => billPaymentViewOf(await this.prisma.billPayment.findFirst({ where: { organizationId, clientRequestKey: requestKeyWhere(clientRequestKey) }, include: BILL_PAYMENT_WITH_ALLOCATIONS })),
    getPayment: async (organizationId, id) => billPaymentViewOf(await this.prisma.billPayment.findFirst({ where: { id, organizationId }, include: BILL_PAYMENT_WITH_ALLOCATIONS })),
    listPayments: async (organizationId, filter, page) => {
      const and: Prisma.BillPaymentWhereInput[] = [];
      if (filter.billId) and.push({ allocations: { some: { billId: filter.billId } } });
      if (filter.vendorId) and.push({ vendorId: filter.vendorId });
      if (filter.status) and.push({ status: filter.status });
      if (page.cursor) and.push({ OR: [{ paidOn: { lt: page.cursor.paidOn } }, { paidOn: page.cursor.paidOn, id: { lt: page.cursor.id } }] });
      const rows = await this.prisma.billPayment.findMany({ where: { organizationId, AND: and }, include: BILL_PAYMENT_WITH_ALLOCATIONS, orderBy: [{ paidOn: 'desc' }, { id: 'desc' }], take: page.limit + 1 });
      const items = rows.slice(0, page.limit).map((r) => billPaymentViewOf(r)!);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { paidOn: last.payment.paidOn, id: last.payment.id } : null };
    },
    reversePayment: (organizationId, id, reason, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, organizationId);
          const found = billPaymentViewOf(await tx.billPayment.findFirst({ where: { id, organizationId }, include: BILL_PAYMENT_WITH_ALLOCATIONS }));
          if (!found) return { kind: 'not_found' as const };
          if (found.payment.status === 'REVERSED') return { kind: 'already_reversed' as const, view: found };
          // MUT-800 (D2): a payment dated in a closed month is reversed only after the month is reopened.
          await assertOpenUnderOrgLock(tx, organizationId, [found.payment.paidOn]);
          const payment: BillPaymentRecord = await tx.billPayment.update({ where: { id }, data: { status: 'REVERSED', reversedAt: at, reversalReason: reason, allocatedMinor: 0n, version: { increment: 1 }, updatedAt: at } });
          for (const a of found.allocations) {
            await tx.bill.update({ where: { id: a.billId }, data: { paidMinor: { decrement: a.amountMinor }, status: 'OPEN', version: { increment: 1 }, updatedAt: at } });
            if (a.expenseId) await tx.expense.updateMany({ where: { id: a.expenseId, organizationId, deletedAt: null }, data: { deletedAt: at, version: { increment: 1 }, updatedAt: at } });
          }
          const view: BillPaymentView = { payment, allocations: found.allocations };
          const events = audit(view);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'reversed' as const, view };
        }, RECEIPT_TX_OPTIONS),
      ),
  };

  // ---- MUT-1800 (ADR-529): supplier credits ------------------------------------------------------------------------

  readonly supplierCredits: SupplierCreditRepository = {
    create: (input, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const { organizationId } = input;
          // One credit write at a time per profile: the checks below read the bill or expense as the lock leaves them.
          await lockOrganization(tx, organizationId);
          const [receipt] = await tx.$queryRaw<Array<{ status: string; documentKind: string | null; supplierCreditId: string | null }>>`SELECT "status", "documentKind", "supplierCreditId" FROM "expense_receipts" WHERE "id" = ${input.receiptId}::uuid AND "organizationId" = ${organizationId}::uuid AND "deletedAt" IS NULL FOR NO KEY UPDATE`;
          if (!receipt) return { kind: 'receipt_not_found' as const };
          if (receipt.supplierCreditId) return { kind: 'receipt_has_credit' as const, creditId: receipt.supplierCreditId };
          if (receipt.documentKind !== 'CREDIT_NOTE') return { kind: 'receipt_not_credit_note' as const };
          if (receipt.status !== 'READY') return { kind: 'receipt_not_ready' as const };
          const facts = { currency: input.currency, vendorId: input.vendorId, vendor: input.vendor, amountMinor: input.amountMinor, appliedMinor: 0n };
          if (input.apply) {
            const check = validateApplication(facts, await supplierCreditTargetTx(tx, organizationId, input.apply.target), input.apply.amountMinor);
            if (!check.ok) return { kind: 'refused' as const, reason: check.reason, ...(check.leftMinor !== undefined ? { leftMinor: check.leftMinor } : {}) };
            if (input.apply.target.kind === 'expense') await assertOpenUnderOrgLock(tx, organizationId, [input.issueDate]);
          }
          const credit = toSupplierCredit(
            await tx.supplierCredit.create({
              data: {
                organizationId,
                vendorId: input.vendorId,
                vendor: input.vendor,
                currency: input.currency,
                amountMinor: input.amountMinor,
                issueDate: input.issueDate,
                reference: input.reference,
                referencedNumber: input.referencedNumber,
                netMinor: input.netMinor,
                vatMinor: input.vatMinor,
                status: 'OPEN',
                createdByUserId: input.createdByUserId,
                version: 1,
                createdAt: at,
                updatedAt: at,
              },
            }),
          );
          // The credit note is the credit's document: a To-review one is filed by it; one already on an expense keeps it.
          // MUT-1826: applied in part, it stays in To review (a filed one stays filed) until the rest is applied or kept.
          await tx.expenseReceipt.update({ where: { id: input.receiptId }, data: { supplierCreditId: credit.id, ...(leavesReview(credit.amountMinor, input.apply?.amountMinor ?? null) ? { filingStatus: 'FILED' as const } : {}), version: { increment: 1 } } });
          if (input.apply) await writeCreditApplicationTx(tx, credit, input.apply.target, input.apply.amountMinor, input.createdByUserId, at);
          const view = (await supplierCreditViewTx(tx, organizationId, credit.id))!;
          const events = audit(view);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'created' as const, view };
        }, RECEIPT_TX_OPTIONS),
      ),
    getById: (organizationId, id) => supplierCreditViewTx(this.prisma, organizationId, id),
    findByReceipt: async (organizationId, receiptId) => {
      const r = await this.prisma.expenseReceipt.findFirst({ where: { id: receiptId, organizationId }, select: { supplierCreditId: true } });
      return r?.supplierCreditId ? supplierCreditViewTx(this.prisma, organizationId, r.supplierCreditId) : null;
    },
    list: async (organizationId, filter, page) => {
      const and: Prisma.SupplierCreditWhereInput[] = [];
      if (filter.vendorId) and.push({ vendorId: filter.vendorId });
      if (filter.status) and.push({ status: filter.status });
      if (filter.currency) and.push({ currency: filter.currency });
      if (page.cursor) and.push({ OR: [{ issueDate: { lt: page.cursor.issueDate } }, { issueDate: page.cursor.issueDate, id: { lt: page.cursor.id } }] });
      const rows = await this.prisma.supplierCredit.findMany({ where: { organizationId, AND: and }, include: SUPPLIER_CREDIT_WITH_ROWS, orderBy: [{ issueDate: 'desc' }, { id: 'desc' }], take: page.limit + 1 });
      const items = rows.slice(0, page.limit).map(supplierCreditViewOf);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { issueDate: last.credit.issueDate, id: last.credit.id } : null };
    },
    apply: (organizationId, creditId, expectedVersion, target, amountMinor, userId, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, organizationId);
          const row = await tx.supplierCredit.findFirst({ where: { id: creditId, organizationId } });
          if (!row) return { kind: 'not_found' as const };
          const credit = toSupplierCredit(row);
          if (expectedVersion !== null && credit.version !== expectedVersion) return { kind: 'stale' as const, version: credit.version };
          const check = validateApplication(credit, await supplierCreditTargetTx(tx, organizationId, target), amountMinor);
          if (!check.ok) return { kind: 'refused' as const, reason: check.reason, ...(check.leftMinor !== undefined ? { leftMinor: check.leftMinor } : {}) };
          // A credit on an expense lowers spend on the credit's date (MUT-1810): that month must be open. A bill's never does.
          if (target.kind === 'expense') await assertOpenUnderOrgLock(tx, organizationId, [credit.issueDate]);
          const application = await writeCreditApplicationTx(tx, credit, target, amountMinor, userId, at);
          // MUT-1826: the last of it applied files the credit note that was waiting in To review.
          if (credit.appliedMinor + amountMinor >= credit.amountMinor) await fileCreditReceiptTx(tx, credit.id);
          const view = (await supplierCreditViewTx(tx, organizationId, credit.id))!;
          const events = audit(view, application);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'applied' as const, view, application };
        }),
      ),
    keep: (organizationId, creditId, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, organizationId);
          if (!(await tx.supplierCredit.findFirst({ where: { id: creditId, organizationId }, select: { id: true } }))) return null;
          await fileCreditReceiptTx(tx, creditId);
          const view = (await supplierCreditViewTx(tx, organizationId, creditId))!;
          const events = audit(view);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return view;
        }),
      ),
    reverseApplication: (organizationId, creditId, applicationId, userId, at, audit) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          await lockOrganization(tx, organizationId);
          const row = await tx.supplierCreditApplication.findFirst({ where: { id: applicationId, creditId, organizationId } });
          if (!row) return { kind: 'not_found' as const };
          if (row.reversedAt) return { kind: 'already_reversed' as const, view: (await supplierCreditViewTx(tx, organizationId, creditId))!, application: row as SupplierCreditApplicationRecord };
          if (row.expenseId) await assertOpenUnderOrgLock(tx, organizationId, [row.appliedOn]);
          const application = (await tx.supplierCreditApplication.update({ where: { id: applicationId }, data: { reversedAt: at, reversedByUserId: userId } })) as SupplierCreditApplicationRecord;
          const credit = toSupplierCredit(await tx.supplierCredit.findUniqueOrThrow({ where: { id: creditId } }));
          const applied = credit.appliedMinor - row.amountMinor;
          await tx.supplierCredit.update({ where: { id: creditId }, data: { appliedMinor: applied, status: creditStatusFor({ amountMinor: credit.amountMinor, appliedMinor: applied }), version: { increment: 1 }, updatedAt: at } });
          if (row.billId) {
            const bill = await tx.bill.findUniqueOrThrow({ where: { id: row.billId } });
            const credited = bill.creditedMinor - row.amountMinor;
            await tx.bill.update({ where: { id: row.billId }, data: { creditedMinor: credited, status: billStatusFor({ ...bill, creditedMinor: credited }), version: { increment: 1 }, updatedAt: at } });
          }
          const view = (await supplierCreditViewTx(tx, organizationId, creditId))!;
          const events = audit(view, application);
          if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
          return { kind: 'reversed' as const, view, application };
        }),
      ),
    ofBill: (organizationId, billId) => creditsOnTx(this.prisma, organizationId, { billId }),
    ofExpense: (organizationId, expenseId) => creditsOnTx(this.prisma, organizationId, { expenseId }),
    leftForVendor: async (organizationId, vendorId) => {
      const rows = await this.prisma.supplierCredit.findMany({ where: { organizationId, vendorId, status: 'OPEN' }, select: { currency: true, amountMinor: true, appliedMinor: true } });
      const left = new Map<string, bigint>();
      for (const c of rows) left.set(c.currency, (left.get(c.currency) ?? 0n) + creditLeft(c));
      return [...left].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, amountMinor]) => ({ currency, amountMinor }));
    },
    candidates: async (organizationId, query) => {
      const bills: BillRecord[] = await this.prisma.bill.findMany({ where: { organizationId, deletedAt: null, status: 'OPEN', currency: query.currency }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }] });
      const vendorOr: Prisma.ExpenseWhereInput[] = [];
      if (query.vendorId) vendorOr.push({ vendorId: query.vendorId });
      if (query.vendor) vendorOr.push({ vendor: { equals: query.vendor.trim(), mode: 'insensitive' } });
      if (vendorOr.length === 0) return { bills, expenses: [] };
      const rows = await this.prisma.expense.findMany({ where: { organizationId, deletedAt: null, currency: query.currency, approval: 'APPROVED', occurredOn: { gte: query.from, lte: query.to }, OR: vendorOr }, orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }], take: 200 });
      const ids = rows.map((e) => e.id);
      const [sums, receipts] = await Promise.all([
        this.prisma.supplierCreditApplication.groupBy({ by: ['expenseId'], where: { organizationId, expenseId: { in: ids }, reversedAt: null }, _sum: { amountMinor: true } }),
        this.prisma.expenseReceipt.findMany({ where: { organizationId, expenseId: { in: ids }, deletedAt: null }, select: { expenseId: true, suggested: true } }),
      ]);
      const credited = new Map(sums.map((s) => [s.expenseId, s._sum.amountMinor ?? 0n]));
      const numbers = new Map<string, string[]>();
      for (const r of receipts) {
        const n = (r.suggested as unknown as ReceiptSuggestion | null)?.documentNumber?.value;
        if (n && r.expenseId) numbers.set(r.expenseId, [...(numbers.get(r.expenseId) ?? []), n]);
      }
      return { bills, expenses: rows.map((row) => ({ expense: row as ExpenseRecord, creditedMinor: credited.get(row.id) ?? 0n, documentNumbers: numbers.get(row.id) ?? [] })) };
    },
    expenseCreditsBetween: async (organizationId, from, to) => {
      const rows = await this.prisma.supplierCreditApplication.findMany({
        where: { organizationId, reversedAt: null, appliedOn: { gte: from, lte: to }, expenseId: { not: null }, expense: { deletedAt: null, approval: 'APPROVED' } },
        include: { credit: { select: { currency: true } }, expense: { select: { categoryId: true, vendorId: true, vendor: true, customerId: true, projectId: true } } },
        orderBy: [{ appliedOn: 'asc' }, { id: 'asc' }],
      });
      return rows.map((r) => ({ applicationId: r.id, expenseId: r.expenseId!, currency: r.credit.currency, amountMinor: r.amountMinor, appliedOn: r.appliedOn, categoryId: r.expense!.categoryId, vendorId: r.expense!.vendorId, vendor: r.expense!.vendor, customerId: r.expense!.customerId, projectId: r.expense!.projectId }));
    },
  };

  // ---- MUT-267: expense groups (ADR-094) ------------------------------------

  readonly expenseGroups: ExpenseGroupRepository = {
    create: (input, at, maxLive) =>
      translate(() =>
        maxLive === undefined
          ? this.prisma.expenseGroup.create({ data: { ...input, createdAt: at, updatedAt: at } })
          : this.prisma.$transaction(async (tx) => {
              // The org row lock serializes concurrent creates, so the count and the insert can't interleave past the cap.
              await lockOrganization(tx, input.organizationId);
              if ((await tx.expenseGroup.count({ where: { organizationId: input.organizationId, deletedAt: null } })) >= maxLive) throw new InsufficientCapacity(input.organizationId);
              return tx.expenseGroup.create({ data: { ...input, createdAt: at, updatedAt: at } });
            }),
      ),
    getById: (organizationId, id) => this.prisma.expenseGroup.findFirst({ where: { id, organizationId, deletedAt: null } }),
    list: (organizationId) =>
      this.prisma.expenseGroup.findMany({ where: { organizationId, deletedAt: null }, orderBy: [{ startOn: 'desc' }, { id: 'desc' }] }),
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const data: Prisma.ExpenseGroupUncheckedUpdateManyInput = { version: { increment: 1 }, updatedAt: at };
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
      const { count } = await translate(() => this.prisma.expenseGroup.updateMany({ where: { id, organizationId, deletedAt: null, version: expectedVersion }, data }));
      const record = await this.prisma.expenseGroup.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
    },
    softDelete: async (organizationId, id, at) => {
      const { count } = await this.prisma.expenseGroup.updateMany({ where: { id, organizationId, deletedAt: null }, data: { deletedAt: at } });
      const record = await this.prisma.expenseGroup.findFirst({ where: { id, organizationId } });
      return record ? { record, changed: count === 1 } : null;
    },
    setOverride: async (organizationId, groupId, expenseId, mode, at) => {
      const key = { groupId_expenseId: { groupId, expenseId } };
      const existing = await this.prisma.expenseGroupOverride.findUnique({ where: key });
      if (existing?.mode === mode) return { record: toGroupOverride(existing), changed: false };
      // Native INSERT … ON CONFLICT DO UPDATE (verified at review), so concurrent first marks don't collide.
      const row = await translate(() =>
        this.prisma.expenseGroupOverride.upsert({ where: key, create: { groupId, expenseId, organizationId, mode, createdAt: at, updatedAt: at }, update: { mode, updatedAt: at } }),
      );
      return { record: toGroupOverride(row), changed: true };
    },
    clearOverride: async (organizationId, groupId, expenseId) => {
      const { count } = await this.prisma.expenseGroupOverride.deleteMany({ where: { groupId, expenseId, organizationId } });
      return count === 1;
    },
    overridesForExpense: async (organizationId, expenseId) =>
      (await this.prisma.expenseGroupOverride.findMany({ where: { expenseId, organizationId } })).map(toGroupOverride),
  };

  // ---- MUT-161: conversions; MUT-194: versioned update and soft delete ------

  readonly conversions: ConversionRepository = {
    create: (input, at) => translate(() => this.prisma.conversion.create({ data: { ...input, createdAt: at, updatedAt: at } })),
    getById: (organizationId, id) => this.prisma.conversion.findFirst({ where: { id, organizationId, deletedAt: null } }),
    list: async (organizationId, filter, page) => {
      const rows: ConversionRecord[] = await this.prisma.conversion.findMany({
        where: { organizationId, deletedAt: null, ...conversionWhere(filter), ...conversionCursorWhere(page.cursor) },
        orderBy: [{ occurredOn: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
      });
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { occurredOn: last.occurredOn, id: last.id } : null };
    },
    update: (organizationId, id, expectedVersion, patch, at, options) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          const data: Prisma.ConversionUncheckedUpdateManyInput = { version: { increment: 1 }, updatedAt: at };
          for (const [k, v] of Object.entries(patch)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
          const { count } = await tx.conversion.updateMany({ where: { id, organizationId, deletedAt: null, version: expectedVersion }, data });
          const record = await tx.conversion.findFirst({ where: { id, organizationId, deletedAt: null } });
          if (!record) return { kind: 'not_found' as const };
          if (count !== 1) return { kind: 'stale' as const, record };
          // MUT-881: the audit row commits with the edit, or neither does.
          if (options?.auditFor) await writeAudit(tx, options.auditFor(record), at);
          return { kind: 'updated' as const, record };
        }),
      ),
    softDelete: async (organizationId, id, at) => {
      const { count } = await this.prisma.conversion.updateMany({ where: { id, organizationId, deletedAt: null }, data: { deletedAt: at } });
      const record = await this.prisma.conversion.findFirst({ where: { id, organizationId } });
      return record ? { record, changed: count === 1 } : null;
    },
  };

  readonly expenseCategories: ExpenseCategoryRepository = {
    create: async (organizationId, input, at) =>
      toExpenseCategory(
        await translate(() =>
          this.prisma.$transaction(async (tx) => {
            // qa-reconcile D5: waits out a type change, so a new category can't land between its delete and its reseed.
            await lockOrganization(tx, organizationId);
            await refusePresetTwin(tx, organizationId, input.name, null);
            return tx.expenseCategory.create({ data: { organizationId, name: input.name, nameKey: categoryNameKey(input.name), color: input.color, groupKey: input.groupKey ?? null, createdAt: at, updatedAt: at } });
          }),
        ),
      ),
    getById: async (organizationId, id) => mapNullable(await this.prisma.expenseCategory.findFirst({ where: { id, organizationId } }), toExpenseCategory),
    list: async (organizationId, options) =>
      (
        await this.prisma.expenseCategory.findMany({
          where: { organizationId, ...(options.includeArchived ? {} : { archivedAt: null }) },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map(toExpenseCategory),
    seed: (organizationId, preset, at) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-182 D3: a type change holds this row while it replaces the categories, so a seed of the old preset waits,
        // then finds the new rows and does nothing — instead of slipping its own preset in beside them.
        await lockOrganization(tx, organizationId);
        if ((await tx.expenseCategory.count({ where: { organizationId } })) > 0) return false;
        // A racing seed blocks on the unique index and then skips every row, so the preset lands once.
        const { count } = await tx.expenseCategory.createMany({ data: presetRows(organizationId, preset, at), skipDuplicates: true });
        return count > 0;
      }),
    update: (organizationId, id, expectedVersion, patch, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<UpdateResult<ExpenseCategoryRecord>> => {
          // qa-reconcile D5: waits out a type change, which may delete this very row (categories are no longer only archived).
          await lockOrganization(tx, organizationId);
          const current = await tx.expenseCategory.findFirst({ where: { id, organizationId } });
          if (!current) return { kind: 'not_found' };
          const data: Prisma.ExpenseCategoryUpdateManyMutationInput = { version: { increment: 1 }, updatedAt: at };
          if (patch.name !== undefined) {
            await refusePresetTwin(tx, organizationId, patch.name, current);
            data.name = patch.name;
            data.nameKey = categoryNameKey(patch.name);
          }
          if (patch.color !== undefined) data.color = patch.color;
          if (patch.archived !== undefined) data.archivedAt = patch.archived ? (current.archivedAt ?? at) : null;
          const { count } = await tx.expenseCategory.updateMany({ where: { id, organizationId, version: expectedVersion }, data });
          const record = await tx.expenseCategory.findFirst({ where: { id, organizationId } });
          if (!record) return { kind: 'not_found' };
          return count === 1 ? { kind: 'updated', record: toExpenseCategory(record) } : { kind: 'stale', record: toExpenseCategory(record) };
        }),
      ),
    applyChanges: (organizationId, changes, at) =>
      this.prisma.$transaction(async (tx) => {
        // Under the same lock as create and a type change, so a racing apply finds the rows this one wrote and skips them.
        await lockOrganization(tx, organizationId);
        const result: ExpenseCategoryChangesResult = { added: [], restored: [], archived: [] };
        const restoreIds = new Set(changes.restore);
        for (const input of changes.add) {
          const key = presetKeyForName(input.name);
          const twin = await tx.expenseCategory.findFirst({ where: { organizationId, nameKey: { in: key === null ? [categoryNameKey(input.name)] : presetNameKeys(key) } }, orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }] });
          if (twin) {
            if (twin.archivedAt !== null) restoreIds.add(twin.id);
            continue;
          }
          result.added.push(toExpenseCategory(await tx.expenseCategory.create({ data: { organizationId, name: input.name, nameKey: categoryNameKey(input.name), color: input.color, groupKey: input.groupKey ?? null, createdAt: at, updatedAt: at } })));
        }
        const flip = async (ids: Iterable<string>, archive: boolean) => {
          const where = { organizationId, id: { in: [...ids] }, archivedAt: archive ? null : { not: null } };
          const rows = await tx.expenseCategory.findMany({ where, select: { id: true } });
          if (rows.length === 0) return [];
          await tx.expenseCategory.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { archivedAt: archive ? at : null, version: { increment: 1 }, updatedAt: at } });
          return (await tx.expenseCategory.findMany({ where: { id: { in: rows.map((r) => r.id) } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toExpenseCategory);
        };
        result.restored = await flip(restoreIds, false);
        result.archived = await flip(changes.archive.filter((id) => !restoreIds.has(id)), true);
        if (changes.reviewedAt) await tx.organization.update({ where: { id: organizationId }, data: { categoriesReviewedAt: changes.reviewedAt } });
        return result;
      }),
  };

  /**
   * MUT-1472 (ADR-482): payment accounts. The partial unique indexes (raw SQL, migration mut1472) keep one live
   * (kind, bankCode, tail) and one live default per kind; a new default clears the old one in the same transaction.
   */
  // ---- MUT-1443 (epic MUT-1401, ADR-493): cheques ------------------------------------------------------------
  // Every money-moving write is one transaction that locks the cheque row first, then its payment, then the rows the
  // payment's reversal touches in the order `reverse` takes them (receivables in id order; the organization for bills).

  /** MUT-1483: cheques that arrived by email, waiting to be confirmed. */
  readonly chequeIntakes: ChequeIntakeRepository = {
    create: (input, at) =>
      translate(async () => {
        const { receiptId } = input;
        if (receiptId) {
          const twin = await this.prisma.chequeIntake.findUnique({ where: { receiptId } });
          if (twin) return { record: toChequeIntake(twin), created: false };
        }
        const row = await this.prisma.chequeIntake.create({ data: { ...input, fields: input.fields as Prisma.InputJsonObject, createdAt: at, updatedAt: at } });
        return { record: toChequeIntake(row), created: true };
      }),
    getById: async (organizationId, id) => mapNullable(await this.prisma.chequeIntake.findFirst({ where: { id, organizationId } }), toChequeIntake),
    listPending: async (organizationId, filter, limit) =>
      (
        await this.prisma.chequeIntake.findMany({
          where: { organizationId, status: 'PENDING', ...(filter.classifiedAs ? { classifiedAs: { in: [...filter.classifiedAs] } } : {}) },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit,
        })
      ).map(toChequeIntake),
    resolve: (organizationId, id, expectedVersion, change, at) =>
      translate(async (): Promise<UpdateResult<ChequeIntakeRecord>> => {
        const data: Prisma.ChequeIntakeUpdateManyMutationInput = { version: { increment: 1 }, updatedAt: at };
        if (change.classifiedAs) data.classifiedAs = change.classifiedAs;
        if (change.status) Object.assign(data, { status: change.status, resolvedAt: at });
        const { count } = await this.prisma.chequeIntake.updateMany({ where: { id, organizationId, version: expectedVersion, status: 'PENDING' }, data });
        if (count === 1 && change.chequeId !== undefined) await this.prisma.chequeIntake.updateMany({ where: { id, organizationId }, data: { chequeId: change.chequeId } });
        const row = await this.prisma.chequeIntake.findFirst({ where: { id, organizationId } });
        if (!row) return { kind: 'not_found' };
        return count === 1 ? { kind: 'updated', record: toChequeIntake(row) } : { kind: 'stale', record: toChequeIntake(row) };
      }),
  };

  readonly cheques: ChequeRepository = {
    attach: (organizationId, owner, cheque, createdByUserId, at, expectedOwnerVersion) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // MUT-1623 G6: If-Match on the money, when the route sends it.
          const stale = (version: number) => (expectedOwnerVersion !== undefined && version !== expectedOwnerVersion ? { kind: 'stale' as const, currentVersion: version } : null);
          const ownerWhere = 'paymentId' in owner ? { paymentId: owner.paymentId } : 'billPaymentId' in owner ? { billPaymentId: owner.billPaymentId } : { expenseId: owner.expenseId };
          const existing = await tx.cheque.findFirst({ where: { organizationId, ...ownerWhere } });
          if (existing) return { kind: 'exists' as const, record: existing };
          if ('paymentId' in owner) {
            const p = await tx.payment.findFirst({ where: { id: owner.paymentId, organizationId, status: 'POSTED' } });
            if (!p) return { kind: 'not_found' as const };
            if (p.method !== 'CHEQUE') return { kind: 'not_cheque' as const };
            const moved = stale(p.version);
            if (moved) return moved;
            return { kind: 'created' as const, record: await insertChequeTx(tx, { organizationId, direction: 'RECEIVED', owner, amountMinor: p.amountMinor, currency: p.currency, createdByUserId }, cheque, at) };
          }
          if ('billPaymentId' in owner) {
            const p = await tx.billPayment.findFirst({ where: { id: owner.billPaymentId, organizationId, status: 'POSTED' } });
            if (!p) return { kind: 'not_found' as const };
            if (p.method !== 'CHEQUE') return { kind: 'not_cheque' as const };
            const moved = stale(p.version);
            if (moved) return moved;
            return { kind: 'created' as const, record: await insertChequeTx(tx, { organizationId, direction: 'ISSUED', owner, amountMinor: p.amountMinor, currency: p.currency, createdByUserId }, cheque, at) };
          }
          // A bill payment's posted expense carries its payment's cheque, not one of its own.
          const e = await tx.expense.findFirst({ where: { id: owner.expenseId, organizationId, deletedAt: null, billPaymentId: null } });
          if (!e) return { kind: 'not_found' as const };
          if (e.paidWith !== 'CHEQUE') return { kind: 'not_cheque' as const };
          const moved = stale(e.version);
          if (moved) return moved;
          return { kind: 'created' as const, record: await insertChequeTx(tx, { organizationId, direction: 'ISSUED', owner, amountMinor: e.amountMinor, currency: e.currency, createdByUserId }, cheque, at) };
        }),
      ),
    getById: (organizationId, id) => this.prisma.cheque.findFirst({ where: { id, organizationId } }),
    list: async (organizationId, filter, page) => {
      const and: Prisma.ChequeWhereInput[] = [];
      if (filter.direction) and.push({ direction: filter.direction });
      if (filter.toClear) and.push({ OR: [{ direction: 'RECEIVED', state: { in: [...toClearStates('RECEIVED')] } }, { direction: 'ISSUED', state: { in: [...toClearStates('ISSUED')] } }] });
      if (filter.maturityBefore) and.push({ maturityOn: { lte: filter.maturityBefore } });
      if (filter.customerId) and.push({ payment: { customerId: filter.customerId } });
      if (filter.bundleId) and.push({ bundleId: filter.bundleId });
      if (filter.same) and.push({ bankCode: filter.same.bankCode, branch: filter.same.branch, number: filter.same.number });
      if (page.cursor) and.push({ OR: [{ maturityOn: { gt: page.cursor.maturityOn } }, { maturityOn: page.cursor.maturityOn, id: { gt: page.cursor.id } }] });
      // MUT-1623 G3: the other side and what it opens come with the page (one read per relation, never one per row).
      const rows = await this.prisma.cheque.findMany({ where: { organizationId, AND: and }, include: CHEQUE_ROW_INCLUDE, orderBy: [{ maturityOn: 'asc' }, { id: 'asc' }], take: page.limit + 1 });
      const items = rows.slice(0, page.limit).map(toChequeRow);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { maturityOn: last.maturityOn, id: last.id } : null };
    },
    forPayments: async (organizationId, ids) => chequesByOwner(await this.prisma.cheque.findMany({ where: { organizationId, paymentId: { in: [...ids] } } }), 'paymentId'),
    forBillPayments: async (organizationId, ids) => chequesByOwner(await this.prisma.cheque.findMany({ where: { organizationId, billPaymentId: { in: [...ids] } } }), 'billPaymentId'),
    forExpenses: async (organizationId, ids) => chequesByOwner(await this.prisma.cheque.findMany({ where: { organizationId, expenseId: { in: [...ids] } } }), 'expenseId'),
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const { count } = await translate(() => this.prisma.cheque.updateMany({ where: { id, organizationId, version: expectedVersion }, data: { ...patch, version: { increment: 1 }, updatedAt: at } }));
      const record = await this.prisma.cheque.findFirst({ where: { id, organizationId } });
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
    },
    setState: async (organizationId, id, expectedVersion, from, to, stateOn, at) => {
      // A clear remembers where it came from, for its undo; the version pin keeps the state read here the state it leaves.
      const before = to === 'CLEARED' ? await this.prisma.cheque.findFirst({ where: { id, organizationId }, select: { state: true } }) : null;
      const { count } = await this.prisma.cheque.updateMany({ where: { id, organizationId, version: expectedVersion, state: { in: [...from] } }, data: { state: to, previousState: before?.state ?? null, stateOn, version: { increment: 1 }, updatedAt: at } });
      const record = await this.prisma.cheque.findFirst({ where: { id, organizationId } });
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
    },
    bounce: (organizationId, id, expectedVersion, stateOn, at, owed, returned) =>
      this.prisma
        .$transaction(async (tx): Promise<BounceResult> => {
          const c = await lockChequeTx(tx, organizationId, id);
          if (!c || c.direction !== 'RECEIVED' || !c.paymentId) return { kind: 'not_found' };
          if (c.version !== expectedVersion || (c.state !== 'IN_HAND' && c.state !== 'DEPOSITED')) return { kind: 'stale', record: c };
          await lockOpenPeriod(tx, organizationId, [stateOn]);
          const before = await tx.payment.findUniqueOrThrow({ where: { id: c.paymentId } });
          const unpaid = before.amountMinor - before.allocatedMinor;
          if (!(await markReversedTx(tx, before.id, null, CHEQUE_BOUNCED_REASON, CHEQUE_BOUNCED, at))) throw new StateConflict('payment', 'PAYMENT_NOT_POSTED');
          await assertNoRefundTx(tx, before.id);
          const allocations = await tx.paymentAllocation.findMany({ where: { paymentId: before.id, releasedAt: null } });
          await lockReceivablesInIdOrder(tx, allocations.map((a) => a.receivableId));
          await releaseAllocationsTx(tx, allocations);
          let raised: ReceivableRecord | null = null;
          if (owed && unpaid > 0n) {
            const created = await createAdjustmentTx(tx, { organizationId, customerId: owed.customerId, projectId: owed.projectId, currency: before.currency, ...owedVatFields(unpaid), title: null, dueDate: owed.dueDate, postingDate: owed.postingDate, postedAt: owed.postedAt, createdByUserId: owed.createdByUserId, requestId: owed.requestId }, at);
            raised = await tx.receivable.update({ where: { id: created.id }, data: { bouncedChequeId: c.id } });
          }
          const record = await tx.cheque.update({ where: { id: c.id }, data: { previousState: c.state, state: 'BOUNCED', stateOn, version: { increment: 1 }, updatedAt: at, ...(returned ? { returnedOn: returned.returnedOn, returnReasonCode: returned.reasonCode, returnReasonNote: returned.reasonNote, bankFeeMinor: returned.fee?.amountMinor ?? null, bankFeeCurrency: returned.fee?.currency ?? null } : {}) } });
          return { kind: 'bounced', record, payment: await tx.payment.findUniqueOrThrow({ where: { id: before.id } }), reopenedIds: [...new Set(allocations.map((a) => a.receivableId))], owed: raised };
        }, RECEIPT_TX_OPTIONS)
        .catch((err: unknown) => {
          throw asLockConflict(err);
        }),
    setFeeExpense: async (organizationId, id, expenseId) => {
      const { count } = await this.prisma.cheque.updateMany({ where: { id, organizationId, state: 'BOUNCED' }, data: { feeExpenseId: expenseId } });
      return count === 1 ? this.prisma.cheque.findFirst({ where: { id, organizationId } }) : null;
    },
    undoBounce: (organizationId, id, expectedVersion, stateOn, at) =>
      this.prisma
        .$transaction(async (tx): Promise<UndoBounceResult> => {
          const c = await lockChequeTx(tx, organizationId, id);
          if (!c || c.direction !== 'RECEIVED' || !c.paymentId) return { kind: 'not_found' };
          if (c.version !== expectedVersion || c.state !== 'BOUNCED' || c.stateOn !== stateOn) return { kind: 'stale', record: c };
          await lockOpenPeriod(tx, organizationId, [stateOn]);
          const [p] = await tx.$queryRaw<Array<{ status: string; reversalReasonCode: string | null }>>`SELECT "status", "reversalReasonCode" FROM "payments" WHERE "id" = ${c.paymentId}::uuid FOR UPDATE`;
          if (!p || p.status !== 'REVERSED' || p.reversalReasonCode !== CHEQUE_BOUNCED) throw new StateConflict('payment', 'PAYMENT_NOT_POSTED');
          const back = await tx.paymentAllocation.findMany({ where: { paymentId: c.paymentId, releasedAt: null } });
          const raised = await tx.receivable.findFirst({ where: { organizationId, bouncedChequeId: c.id, deletedAt: null }, select: { id: true } });
          await lockReceivablesInIdOrder(tx, [...back.map((a) => a.receivableId), ...(raised ? [raised.id] : [])]);
          if (raised) {
            const { count } = await tx.receivable.updateMany({ where: { id: raised.id, paidMinor: 0n, creditedMinor: 0n }, data: { deletedAt: at, version: { increment: 1 } } });
            if (count !== 1) throw new StateConflict('cheque', 'OWED_ALREADY_PAID');
          }
          const need = new Map<string, bigint>();
          for (const a of back) need.set(a.receivableId, (need.get(a.receivableId) ?? 0n) + a.amountMinor);
          for (const [receivableId, amount] of need) {
            const r = await tx.receivable.findUniqueOrThrow({ where: { id: receivableId } });
            if (r.deletedAt || r.grossMinor - r.paidMinor - r.creditedMinor < amount) throw new InsufficientCapacity(receivableId);
            await settleReceivable(tx, receivableId, { paidMinor: { increment: amount } });
          }
          const allocated = back.reduce((sum, a) => sum + a.amountMinor, 0n);
          const payment = await tx.payment.update({ where: { id: c.paymentId }, data: { status: 'POSTED', reversedAt: null, reversalReason: null, reversalReasonCode: null, allocatedMinor: allocated, version: { increment: 1 }, updatedAt: at } });
          const record = await tx.cheque.update({ where: { id: c.id }, data: { state: c.previousState ?? 'DEPOSITED', previousState: null, stateOn, version: { increment: 1 }, updatedAt: at, returnedOn: null, returnReasonCode: null, returnReasonNote: null, bankFeeMinor: null, bankFeeCurrency: null, feeExpenseId: null } });
          return { kind: 'restored', record, payment, removedOwedId: raised?.id ?? null };
        }, RECEIPT_TX_OPTIONS)
        .catch((err: unknown) => {
          throw asLockConflict(err);
        }),
    markReturned: (organizationId, id, expectedVersion, stateOn, at, reason) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<ReturnResult> => {
          // The organization first, as every bill payment write takes it.
          await lockOrganization(tx, organizationId);
          const c = await lockChequeTx(tx, organizationId, id);
          if (!c || c.direction !== 'ISSUED') return { kind: 'not_found' };
          if (c.version !== expectedVersion || c.state !== 'ISSUED') return { kind: 'stale', record: c };
          if (c.billPaymentId) {
            const found = billPaymentViewOf(await tx.billPayment.findFirst({ where: { id: c.billPaymentId, organizationId }, include: BILL_PAYMENT_WITH_ALLOCATIONS }))!;
            if (found.payment.status !== 'POSTED') throw new StateConflict('bill_payment', 'PAYMENT_NOT_POSTED');
            await assertOpenUnderOrgLock(tx, organizationId, [found.payment.paidOn]);
            await tx.billPayment.update({ where: { id: found.payment.id }, data: { status: 'REVERSED', reversedAt: at, reversalReason: reason, allocatedMinor: 0n, version: { increment: 1 }, updatedAt: at } });
            for (const a of found.allocations) {
              await tx.bill.update({ where: { id: a.billId }, data: { paidMinor: { decrement: a.amountMinor }, status: 'OPEN', version: { increment: 1 }, updatedAt: at } });
              if (a.expenseId) await tx.expense.updateMany({ where: { id: a.expenseId, organizationId, deletedAt: null }, data: { deletedAt: at, version: { increment: 1 }, updatedAt: at } });
            }
          }
          const record = await tx.cheque.update({ where: { id: c.id }, data: { previousState: c.state, state: 'RETURNED', stateOn, version: { increment: 1 }, updatedAt: at } });
          return { kind: 'returned', record };
        }, RECEIPT_TX_OPTIONS),
      ),
    undoReturn: (organizationId, id, expectedVersion, stateOn, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<ReturnResult> => {
          await lockOrganization(tx, organizationId);
          const c = await lockChequeTx(tx, organizationId, id);
          if (!c || c.direction !== 'ISSUED' || !c.billPaymentId) return { kind: 'not_found' };
          if (c.version !== expectedVersion || c.state !== 'RETURNED' || c.stateOn !== stateOn) return { kind: 'stale', record: c };
          const found = billPaymentViewOf(await tx.billPayment.findFirst({ where: { id: c.billPaymentId, organizationId }, include: BILL_PAYMENT_WITH_ALLOCATIONS }))!;
          if (found.payment.status !== 'REVERSED') throw new StateConflict('bill_payment', 'PAYMENT_NOT_POSTED');
          await assertOpenUnderOrgLock(tx, organizationId, [found.payment.paidOn]);
          for (const a of found.allocations) {
            const bill = await tx.bill.findUniqueOrThrow({ where: { id: a.billId } });
            if (bill.deletedAt || billOutstanding(bill) < a.amountMinor) throw new InsufficientCapacity(a.billId);
            const paid = bill.paidMinor + a.amountMinor;
            await tx.bill.update({ where: { id: a.billId }, data: { paidMinor: paid, status: billStatusFor({ ...bill, paidMinor: paid }), version: { increment: 1 }, updatedAt: at } });
            if (a.expenseId) await tx.expense.updateMany({ where: { id: a.expenseId, organizationId, deletedAt: { not: null } }, data: { deletedAt: null, version: { increment: 1 }, updatedAt: at } });
          }
          await tx.billPayment.update({ where: { id: found.payment.id }, data: { status: 'POSTED', reversedAt: null, reversalReason: null, allocatedMinor: found.payment.amountMinor, version: { increment: 1 }, updatedAt: at } });
          const record = await tx.cheque.update({ where: { id: c.id }, data: { state: c.previousState ?? 'ISSUED', previousState: null, stateOn, version: { increment: 1 }, updatedAt: at } });
          return { kind: 'returned', record };
        }, RECEIPT_TX_OPTIONS),
      ),
    toDepositByDay: async (organizationId, today, through) => {
      const rows = await this.prisma.cheque.groupBy({ by: ['maturityOn'], where: { organizationId, direction: 'RECEIVED', state: 'IN_HAND', maturityOn: { lte: through } }, _count: { _all: true } });
      const byDay = new Map<string, number>();
      for (const r of rows) {
        const on = r.maturityOn < today ? today : r.maturityOn;
        byDay.set(on, (byDay.get(on) ?? 0) + r._count._all);
      }
      return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([on, count]) => ({ on, count }));
    },
  };

  readonly paymentAccounts: PaymentAccountRepository = {
    create: (input, at) => translate(() => this.prisma.$transaction((tx) => createPaymentAccountIn(tx, input, at))),
    getById: async (organizationId, id) => mapNullable(await this.prisma.paymentAccount.findFirst({ where: { id, organizationId } }), toPaymentAccount),
    list: async (organizationId, options) =>
      (
        await this.prisma.paymentAccount.findMany({
          where: { organizationId, ...(options.includeArchived ? {} : { archivedAt: null }) },
          // CARD sorts before BANK (enum order), then creation order.
          orderBy: [{ kind: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map(toPaymentAccount),
    defaultFor: async (organizationId, kind) => mapNullable(await this.prisma.paymentAccount.findFirst({ where: { organizationId, kind, isDefault: true, archivedAt: null } }), toPaymentAccount),
    findByTail: async (organizationId, kind, tail) => {
      const live = await this.prisma.paymentAccount.findMany({ where: { organizationId, kind, tail, archivedAt: null }, take: 2 });
      return live.length === 1 ? toPaymentAccount(live[0]!) : null;
    },
    update: (organizationId, id, expectedVersion, patch, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx): Promise<UpdateResult<PaymentAccountRecord>> => {
          const current = await tx.paymentAccount.findFirst({ where: { id, organizationId } });
          if (!current) return { kind: 'not_found' };
          if (current.version !== expectedVersion) return { kind: 'stale', record: toPaymentAccount(current) };
          const archivedAt = patch.archived === undefined ? current.archivedAt : patch.archived ? (current.archivedAt ?? at) : null;
          const isDefault = archivedAt ? false : (patch.isDefault ?? current.isDefault);
          // MUT-1606 (ADR-488 d2): an archived account is never printed; one that isn't printed keeps no full details.
          const onDocuments = archivedAt ? false : (patch.onDocuments ?? current.onDocuments);
          if (isDefault && !current.isDefault) await clearPaymentAccountDefault(tx, organizationId, current.kind, at);
          if (onDocuments && !current.onDocuments) await clearPrintedAccount(tx, organizationId, id, at);
          // MUT-2809: with the printed account gone there is nothing to show: the invoicing setup's switch reads off.
          if (archivedAt && current.onDocuments) await tx.organization.updateMany({ where: { id: organizationId, customersPayByTransfer: true }, data: { customersPayByTransfer: false } });
          const data: Prisma.PaymentAccountUpdateManyMutationInput = { version: { increment: 1 }, updatedAt: at, archivedAt, isDefault, onDocuments, ...definedTransferFields(patch.transfer ?? {}), ...(onDocuments ? {} : PRINTED_ONLY_CLEARED) };
          if (patch.label !== undefined) data.label = patch.label;
          if (patch.issuer !== undefined) data.issuer = patch.issuer;
          if (patch.statementDay !== undefined) data.statementDay = patch.statementDay;
          if (patch.bankCode !== undefined) data.bankCode = patch.bankCode;
          if (patch.currency !== undefined) data.currency = patch.currency;
          const { count } = await tx.paymentAccount.updateMany({ where: { id, organizationId, version: expectedVersion }, data });
          const record = await tx.paymentAccount.findFirst({ where: { id, organizationId } });
          if (!record) return { kind: 'not_found' };
          return count === 1 ? { kind: 'updated', record: toPaymentAccount(record) } : { kind: 'stale', record: toPaymentAccount(record) };
        }),
      ),
  };

  /** MUT-254: one retry of the whole resolve on a unique violation (a concurrent create took the name or number first). */
  private async vendorWrite<T>(write: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await translate(write);
      } catch (err) {
        if (attempt === 0 && err instanceof UniqueViolation) continue;
        throw err;
      }
    }
  }

  readonly vendors: VendorRepository = {
    resolve: (input, at) => {
      const nameKey = vendorNameKey(input.name);
      if (!nameKey) return Promise.resolve(null);
      const regKey = registrationKey(input.registrationNo);
      const org = input.organizationId;
      const name = input.name.trim();
      const phone = input.phone?.trim() || null;
      const email = input.email?.trim() || null;
      const country = input.country ?? null;
      // A P2002 aborts the Postgres transaction, so nothing reads after a failed insert: vendorWrite retries the whole
      // transaction, and the retry finds the row the other writer committed.
      return this.vendorWrite(() =>
        this.prisma.$transaction(async (tx) => {
          const fill = async (id: string) => {
            if (phone) await tx.vendor.updateMany({ where: { id, phone: null }, data: { phone, updatedAt: at } });
            if (email) await tx.vendor.updateMany({ where: { id, email: null }, data: { email, updatedAt: at } });
            if (country) await tx.vendor.updateMany({ where: { id, country: null }, data: { country, updatedAt: at } });
          };
          const nameOwner = await tx.vendorName.findUnique({ where: { organizationId_nameKey: { organizationId: org, nameKey } } });
          const byReg = regKey ? await tx.vendor.findUnique({ where: { organizationId_registrationKey: { organizationId: org, registrationKey: regKey } } }) : null;
          if (byReg) {
            // The typed name becomes an alias unless some vendor (this one or another) already has it.
            if (!nameOwner) await tx.vendorName.create({ data: { organizationId: org, vendorId: byReg.id, name, nameKey, createdAt: at } });
            await fill(byReg.id);
            return toVendor(await tx.vendor.findUniqueOrThrow({ where: { id: byReg.id } }));
          }
          if (nameOwner) {
            // Fill a missing number, never overwrite one (no merge, decision V1).
            if (regKey) await tx.vendor.updateMany({ where: { id: nameOwner.vendorId, registrationKey: null }, data: { registrationNo: input.registrationNo!.trim(), registrationKey: regKey, updatedAt: at } });
            await fill(nameOwner.vendorId);
            return toVendor(await tx.vendor.findUniqueOrThrow({ where: { id: nameOwner.vendorId } }));
          }
          const vendor = await tx.vendor.create({
            data: { organizationId: org, canonicalName: name, registrationNo: regKey ? input.registrationNo!.trim() : null, registrationKey: regKey, phone, email, country, lastUsedAt: at, createdAt: at, updatedAt: at },
          });
          await tx.vendorName.create({ data: { organizationId: org, vendorId: vendor.id, name, nameKey, createdAt: at } });
          return toVendor(vendor);
        }),
      );
    },
    setCountry: async (organizationId, id, country, at) => {
      await this.prisma.vendor.updateMany({ where: { id, organizationId }, data: { country, updatedAt: at } });
      const row = await this.prisma.vendor.findFirst({ where: { id, organizationId } });
      return row ? toVendor(row) : null;
    },
    touch: (organizationId, vendorId, change, at) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          let lastCategoryId: string | undefined;
          if (change.categoryId) {
            // The category first (KEY SHARE, as the foreign key would take it), then the vendor row: the order a profile
            // type change locks in (categories, then vendors), so the two can't deadlock.
            const [category] = await tx.$queryRaw<Array<{ id: string; name: string }>>`SELECT id::text, name FROM expense_categories WHERE id = ${change.categoryId}::uuid AND "organizationId" = ${organizationId}::uuid FOR KEY SHARE`;
            if (category && !isAutomaticOtherCategory(category.name)) lastCategoryId = category.id;
          }
          await tx.vendor.updateMany({ where: { id: vendorId, organizationId }, data: { lastUsedAt: at, ...(lastCategoryId ? { lastCategoryId } : {}), ...(change.currency ? { lastCurrency: change.currency } : {}) } });
          // MUT-303 (R7): a set always wins; a clear only while the stored default is still the VAT removed.
          if (change.vat && 'set' in change.vat) {
            await tx.vendor.updateMany({ where: { id: vendorId, organizationId }, data: { lastVatTreatment: change.vat.set.treatment, lastVatRateBasisPoints: change.vat.set.rateBasisPoints } });
          } else if (change.vat) {
            const { treatment, rateBasisPoints } = change.vat.clearIf;
            await tx.vendor.updateMany({ where: { id: vendorId, organizationId, lastVatTreatment: treatment, lastVatRateBasisPoints: rateBasisPoints }, data: { lastVatTreatment: null, lastVatRateBasisPoints: null } });
          }
        }),
      ),
    getById: async (organizationId, id) => {
      const row = await this.prisma.vendor.findFirst({ where: { id, organizationId } });
      return row ? toVendor(row) : null;
    },
    search: async (organizationId, query, limit, options) => {
      const queryKey = vendorNameKey(query);
      if (!queryKey) {
        const recent = await this.prisma.vendor.findMany({ where: { organizationId }, orderBy: [{ lastUsedAt: 'desc' }, { id: 'asc' }], take: limit });
        return recent.map((v) => ({ vendor: toVendor(v), matchedName: v.canonicalName, score: 1, exact: false }));
      }
      // One path (A16, MUT-869): names whose key contains the query (a prefix is a contains), plus the profile's names
      // (up to the scan cap, most recently used vendor first) so near-misses of any vendor get a fuzzy score. Scored in
      // JS by the same ranking as memory; only the vendors that score are then loaded. Prefixes are read on their own,
      // so a prefix (score 1) is never crowded out of the contains page by others.
      const nameSelect = { id: true, organizationId: true, vendorId: true, name: true, nameKey: true, createdAt: true } as const;
      const [prefixed, matching, scanned] = await Promise.all([
        this.prisma.vendorName.findMany({ where: { organizationId, nameKey: { startsWith: queryKey } }, select: nameSelect, orderBy: [{ nameKey: 'asc' }, { id: 'asc' }], take: VENDOR_PREFILTER_ROWS }),
        this.prisma.vendorName.findMany({ where: { organizationId, nameKey: { contains: queryKey } }, select: nameSelect, orderBy: [{ nameKey: 'asc' }, { id: 'asc' }], take: VENDOR_PREFILTER_ROWS }),
        this.prisma.vendorName.findMany({ where: { organizationId }, select: nameSelect, orderBy: [{ vendor: { lastUsedAt: 'desc' } }, { vendorId: 'asc' }, { id: 'asc' }], take: options?.nameScanCap ?? VENDOR_NAME_SCAN_CAP }),
      ]);
      const names = new Map<string, VendorNameRecord>();
      for (const n of [...prefixed, ...matching, ...scanned]) if (!names.has(n.id) && scoreVendorName(queryKey, n.nameKey) > 0) names.set(n.id, toVendorName(n));
      if (names.size === 0) return [];
      const rows = await this.prisma.vendor.findMany({ where: { organizationId, id: { in: [...new Set([...names.values()].map((n) => n.vendorId))] } } });
      const vendors = new Map(rows.map((v) => [v.id, toVendor(v)]));
      return bestVendorSuggestions([...names.values()], (id) => vendors.get(id), queryKey, limit);
    },
    // MUT-1029 (ADR-525 §2): one read on [organizationId, createdAt desc, id desc], narrow columns only.
    history: async (organizationId, { since, cap, vendorIds }) => {
      if (vendorIds && vendorIds.length === 0) return [];
      const rows = await this.prisma.expense.findMany({
        where: { organizationId, deletedAt: null, occurredOn: { gte: since }, vendorId: vendorIds ? { in: [...vendorIds] } : { not: null } },
        select: { vendorId: true, occurredOn: true, occurredTime: true, createdAt: true, amountMinor: true, currency: true, categoryId: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: cap,
      });
      return rows.map((r) => ({ vendorId: r.vendorId!, occurredOn: r.occurredOn, occurredTime: r.occurredTime, createdAt: r.createdAt, amountMinor: r.amountMinor, currency: r.currency, categoryId: r.categoryId }));
    },
    listWithNames: async (organizationId) => {
      const rows = await this.prisma.vendor.findMany({ where: { organizationId }, include: { names: { select: { nameKey: true } } } });
      return rows.map((r) => ({ ...toVendor(r), nameKeys: r.names.map((n) => n.nameKey) }));
    },
    learnName: async (organizationId, vendorId, name, at) => {
      const nameKey = vendorNameKey(name);
      if (!nameKey || !(await this.prisma.vendor.findFirst({ where: { id: vendorId, organizationId }, select: { id: true } }))) return false;
      const { count } = await this.prisma.vendorName.createMany({ data: [{ organizationId, vendorId, name: name.trim(), nameKey, createdAt: at }], skipDuplicates: true });
      return count === 1;
    },
    listByIds: async (organizationId, ids) => {
      if (ids.length === 0) return [];
      const rows = await this.prisma.vendor.findMany({ where: { organizationId, id: { in: [...ids] } } });
      return rows.map(toVendor);
    },
    findByRegistration: async (organizationId, registrationNo) => {
      const regKey = registrationKey(registrationNo);
      if (!regKey) return null;
      const row = await this.prisma.vendor.findUnique({ where: { organizationId_registrationKey: { organizationId, registrationKey: regKey } } });
      return row ? toVendor(row) : null;
    },
    findByName: async (organizationId, name) => {
      const nameKey = vendorNameKey(name);
      if (!nameKey) return null;
      const row = await this.prisma.vendorName.findUnique({ where: { organizationId_nameKey: { organizationId, nameKey } }, include: { vendor: true } });
      return row ? toVendor(row.vendor) : null;
    },
    // One statement: an expense linked to it meanwhile keeps it (expenses.vendorId would otherwise be SET NULL). Its
    // names go by ON DELETE CASCADE.
    removeIfUnused: (organizationId, id) =>
      translate(async () => {
        const deleted = await this.prisma.$executeRaw`DELETE FROM "vendors" v WHERE v."id" = ${id}::uuid AND v."organizationId" = ${organizationId}::uuid AND NOT EXISTS (SELECT 1 FROM "expenses" e WHERE e."vendorId" = v."id") AND NOT EXISTS (SELECT 1 FROM "bills" b WHERE b."vendorId" = v."id")`;
        return deleted > 0;
      }),
  };

  /** MUT-2547: a person's write on a live To-review receipt at `expectedVersion`; `data` sees the row as stored. */
  private async writeToReviewReceipt(organizationId: string, id: string, expectedVersion: number, data: (stored: ExpenseReceiptRecord) => Prisma.ExpenseReceiptUpdateManyMutationInput): Promise<UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' }> {
    const where = { id, organizationId, status: 'READY' as const, deletedAt: null };
    const stored = await this.prisma.expenseReceipt.findFirst({ where });
    if (!stored) return { kind: 'not_found' };
    if (stored.filingStatus === 'FILED') return { kind: 'filed' };
    const { count } = await this.prisma.expenseReceipt.updateMany({ where: { ...where, filingStatus: 'TO_REVIEW', version: expectedVersion }, data: { ...data(toExpenseReceipt(stored)), version: { increment: 1 } } });
    const row = await this.prisma.expenseReceipt.findFirst({ where });
    if (!row) return { kind: 'not_found' };
    if (count === 0 && row.filingStatus === 'FILED') return { kind: 'filed' };
    return count === 1 ? { kind: 'updated', record: toExpenseReceipt(row) } : { kind: 'stale', record: toExpenseReceipt(row) };
  }

  readonly expenseReceipts: ExpenseReceiptRepository = {
    create: async (input, at) =>
      toExpenseReceipt(
        await translate(() =>
          this.prisma.expenseReceipt.create({
            data: {
              organizationId: input.organizationId,
              expenseId: input.expenseId,
              filename: input.filename,
              mimeType: input.mimeType,
              sizeBytes: input.sizeBytes,
              receivedOn: input.receivedOn,
              uploadedByUserId: input.uploadedByUserId,
              requestId: input.requestId,
              filingStatus: input.expenseId ? 'FILED' : 'TO_REVIEW',
              suggested: input.suggested ? (input.suggested as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
              ...(input.captureHint ? { captureHint: input.captureHint } : {}),
              ...(input.uploadBatchId ? { uploadBatchId: input.uploadBatchId } : {}),
              ...(input.source ? { source: input.source } : {}),
              storageKey: '',
              status: 'PENDING_UPLOAD',
              createdAt: at,
            },
          }),
        ),
      ),
    setKey: async (organizationId, id, storageKey) => {
      const { count } = await this.prisma.expenseReceipt.updateMany({ where: { id, organizationId }, data: { storageKey } });
      return count === 1 ? toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findUnique({ where: { id } })) : null;
    },
    getById: async (organizationId, id, scope) => toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null, ...uploadedWhere(scope) } })),
    listByExpense: async (organizationId, expenseId) =>
      (await this.prisma.expenseReceipt.findMany({ where: { organizationId, expenseId, status: 'READY', deletedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toExpenseReceipt),
    complete: async (organizationId, id, at, read, usage, generation) => {
      // MUT-441 (R10 #5): the reading state rides the same UPDATE as the flip, so a READY receipt is never left unasked.
      const reading = read ? { readStatus: read, ...(read === 'PENDING' ? { readRequestedAt: at } : {}) } : {};
      const flip = { where: { id, organizationId, deletedAt: null, status: 'PENDING_UPLOAD' as const }, data: { status: 'READY' as const, completedAt: at, objectGeneration: generation ?? null, ...reading } };
      if (usage) {
        // MUT-735 (ADR-281): the scan counts with the flip, in its transaction; only the call that flipped it counts.
        await this.prisma.$transaction(async (tx) => {
          const { count } = await tx.expenseReceipt.updateMany(flip);
          // MUT-731 (ADR-284): Starter's 12 scans a month; at the cap UsageCapReached rolls the flip back.
          if (count === 1) await recordUsageTx(tx, usageEvent(usage, { kind: 'SCAN', detail: 'LIBRARY', entityKey: id, organizationId }, at), hardCapOf(usage.plan, 'SCANS', usage.caps, usage.limits));
        });
      } else {
        await this.prisma.expenseReceipt.updateMany(flip);
      }
      return toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } }));
    },
    claimRead: async (id, now, leaseMs) => {
      // One conditional UPDATE: Postgres re-checks the WHERE on the locked row, so two claimers can't both win.
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, readStatus: 'PENDING', OR: [{ readLeaseUntil: null }, { readLeaseUntil: { lt: now } }] },
        data: { readLeaseUntil: new Date(now.getTime() + leaseMs), readAttempts: { increment: 1 } },
      });
      // The give-up clock starts at the first claim; only the claimer (it holds the lease) can stamp it.
      if (count === 1) await this.prisma.expenseReceipt.updateMany({ where: { id, readFirstClaimedAt: null }, data: { readFirstClaimedAt: now } });
      const row = await this.prisma.expenseReceipt.findUnique({ where: { id } });
      if (count === 1 && row) return { kind: 'claimed', record: toExpenseReceipt(row) };
      return row?.readStatus === 'PENDING' ? { kind: 'busy' } : { kind: 'none' };
    },
    releaseRead: async (id) => {
      await this.prisma.expenseReceipt.updateMany({ where: { id, readStatus: 'PENDING' }, data: { readLeaseUntil: null } });
    },
    setContentHash: async (id, sha256) => {
      const { count } = await this.prisma.expenseReceipt.updateMany({ where: { id, contentSha256: null }, data: { contentSha256: sha256 } });
      return count === 1;
    },
    // MUT-1078: raw SQL on purpose (two nullable columns), so the lookup is one indexed query scoped to the profile.
    setFingerprint: async (id, parts) => {
      if (!parts.domain && !parts.layoutHash) return;
      await this.prisma.$executeRaw`UPDATE expense_receipts SET "fingerprintDomain" = COALESCE("fingerprintDomain", ${parts.domain ?? null}), "layoutHash" = COALESCE("layoutHash", ${parts.layoutHash ?? null}) WHERE id = ${id}::uuid`;
    },
    findApprovedByFingerprint: async (organizationId, domain, layoutHash, exceptId) => {
      const rows = await this.prisma.$queryRaw<Array<{ approved: unknown }>>`SELECT approved FROM expense_receipts WHERE "organizationId" = ${organizationId}::uuid AND "fingerprintDomain" = ${domain} AND "layoutHash" = ${layoutHash} AND id <> ${exceptId}::uuid AND "deletedAt" IS NULL AND "approvedAt" IS NOT NULL AND approved IS NOT NULL ORDER BY "approvedAt" DESC LIMIT 1`;
      return (rows[0]?.approved as ApprovedReceiptFields | undefined) ?? null;
    },
    getForJob: async (id) => toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findUnique({ where: { id } })),
    forBell: async (ids) => {
      const known = [...new Set(ids)].filter((id) => UUID_RE.test(id));
      if (known.length === 0) return [];
      const rows = await this.prisma.expenseReceipt.findMany({ where: { id: { in: known } } });
      const batchIds = [...new Set(rows.map((r) => r.uploadBatchId).filter((b): b is string => b !== null))];
      const waiting = batchIds.length
        ? await this.prisma.expenseReceipt.groupBy({ by: ['organizationId', 'uploadBatchId'], where: { uploadBatchId: { in: batchIds }, filingStatus: 'TO_REVIEW', deletedAt: null, unknownAt: null }, _count: { _all: true } })
        : [];
      return rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        deleted: r.deletedAt !== null,
        waitingInBatch: waiting.find((w) => w.organizationId === r.organizationId && w.uploadBatchId === r.uploadBatchId)?._count._all ?? 0,
        ...bellFieldsOf(toExpenseReceipt(r)),
      }));
    },
    existingContentHashes: async (organizationId, hashes, since) => {
      if (hashes.length === 0) return new Set<string>();
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { organizationId, deletedAt: null, createdAt: { gte: since }, contentSha256: { in: [...hashes] } },
        select: { contentSha256: true },
      });
      return new Set(rows.map((r) => r.contentSha256).filter((h): h is string => h !== null));
    },
    profilesHoldingHashes: async (organizationIds, hashes) => {
      if (organizationIds.length === 0 || hashes.length === 0) return [];
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { organizationId: { in: [...organizationIds] }, deletedAt: null, status: 'READY', contentSha256: { in: [...hashes] } },
        select: { id: true, organizationId: true, contentSha256: true, createdAt: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.flatMap((r) => (r.contentSha256 === null ? [] : [{ id: r.id, organizationId: r.organizationId, contentSha256: r.contentSha256, createdAt: r.createdAt }]));
    },
    listUnhashed: async (limit, afterId) =>
      (
        await this.prisma.expenseReceipt.findMany({
          where: { contentSha256: null, status: 'READY', deletedAt: null, ...(afterId ? { id: { gt: afterId } } : {}) },
          orderBy: { id: 'asc' },
          take: limit,
        })
      ).map(toExpenseReceipt),
    releaseMovedRead: async (id, claimedKey) => {
      // One conditional UPDATE: only a receipt whose key moved on since the claim, still PENDING, gets its try back.
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, readStatus: 'PENDING', storageKey: { not: claimedKey }, readAttempts: { gt: 0 } },
        data: { readLeaseUntil: null, readAttempts: { decrement: 1 } },
      });
      return count === 1;
    },
    finishRead: async (id, expectedVersion, outcome) => {
      const end = (status: 'DONE' | 'FAILED' | 'SKIPPED', failReason: string | null) => ({ readStatus: status, readLeaseUntil: null, readFailReason: failReason });
      const live = { id, readStatus: 'PENDING' as const, deletedAt: null, filingStatus: 'TO_REVIEW' as const };
      const failReason = outcome.status === 'FAILED' ? outcome.failReason : null;
      const identifiers = outcome.status === 'DONE' && outcome.identifiers ? { readIdentifiers: outcome.identifiers as unknown as Prisma.InputJsonValue } : {};
      const { count } =
        outcome.status === 'DONE' && outcome.suggested
          ? await this.prisma.expenseReceipt.updateMany({
              where: { ...live, version: expectedVersion },
              data: { ...end('DONE', null), ...identifiers, suggested: outcome.suggested as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
            })
          : await this.prisma.expenseReceipt.updateMany({ where: live, data: { ...end(outcome.status, failReason), ...identifiers } });
      if (count === 1 && outcome.status === 'DONE' && outcome.suggested) await syncReaderKind(this.prisma, id, outcome.suggested);
      const row = await this.prisma.expenseReceipt.findUnique({ where: { id } });
      if (!row) return { kind: 'not_found' };
      if (count === 1) return { kind: 'saved', record: toExpenseReceipt(row) };
      if (row.readStatus !== 'PENDING') return { kind: 'not_pending' };
      if (row.deletedAt || row.filingStatus === 'FILED') {
        // F8: filed or deleted while it was read: SKIPPED, and the reading is dropped.
        const skipped = await this.prisma.expenseReceipt.updateMany({ where: { id, readStatus: 'PENDING' }, data: end('SKIPPED', null) });
        return skipped.count === 1 ? { kind: 'skipped', reason: row.deletedAt ? 'deleted' : 'filed' } : { kind: 'not_pending' };
      }
      return { kind: 'stale', record: toExpenseReceipt(row) };
    },
    listPendingForSweep: async (now, limit) =>
      (
        await this.prisma.expenseReceipt.findMany({
          where: { readStatus: 'PENDING', OR: [{ readLeaseUntil: null }, { readLeaseUntil: { lt: now } }] },
          orderBy: [{ readRequestedAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toExpenseReceipt),
    listServerReadToReview: async () =>
      (
        await this.prisma.expenseReceipt.findMany({
          where: { status: 'READY', deletedAt: null, filingStatus: 'TO_REVIEW', approved: { equals: Prisma.DbNull }, readStatus: { not: 'PENDING' }, suggested: { path: ['readerVersion'], string_starts_with: 'server-ocr-' } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map(toExpenseReceipt),
    resetForReread: async (id, expectedVersion, suggested, now) => {
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, version: expectedVersion, status: 'READY', deletedAt: null, filingStatus: 'TO_REVIEW', approved: { equals: Prisma.DbNull }, readStatus: { not: 'PENDING' } },
        data: {
          suggested: suggested ? (suggested as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          version: { increment: 1 },
          readStatus: 'PENDING',
          readRequestedAt: now,
          readAttempts: 0,
          readFirstClaimedAt: null,
          readLeaseUntil: null,
          readFailReason: null,
        },
      });
      return count === 1;
    },
    markAiPending: async (id, now) => {
      // One guarded UPDATE: a receipt filed, approved or already asked for in between is left alone.
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, status: 'READY', deletedAt: null, filingStatus: 'TO_REVIEW', approved: { equals: Prisma.DbNull }, readStatus: { not: 'PENDING' }, aiReadStatus: 'NONE' },
        data: { aiReadStatus: 'PENDING', aiReadRequestedAt: now, aiReadLeaseUntil: null },
      });
      return count === 1 ? toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findUnique({ where: { id } })) : null;
    },
    claimAiRead: async (id, now, leaseMs) => {
      // As claimRead: one conditional UPDATE, so two claimers can't both win.
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, aiReadStatus: 'PENDING', OR: [{ aiReadLeaseUntil: null }, { aiReadLeaseUntil: { lt: now } }] },
        data: { aiReadLeaseUntil: new Date(now.getTime() + leaseMs), aiReadAttempts: { increment: 1 } },
      });
      const row = await this.prisma.expenseReceipt.findUnique({ where: { id } });
      if (count === 1 && row) return { kind: 'claimed', record: toExpenseReceipt(row) };
      return row?.aiReadStatus === 'PENDING' ? { kind: 'busy' } : { kind: 'none' };
    },
    releaseAiRead: async (id) => {
      await this.prisma.expenseReceipt.updateMany({ where: { id, aiReadStatus: 'PENDING' }, data: { aiReadLeaseUntil: null } });
    },
    finishAiRead: async (id, expectedVersion, outcome) => {
      const end = (status: 'DONE' | 'FAILED' | 'SKIPPED', failReason: string | null) => ({ aiReadStatus: status, aiReadLeaseUntil: null, aiReadFailReason: failReason });
      // Nothing is written after filing or approval, or onto a deleted receipt (the same rule as the OCR read's F8).
      const live = { id, aiReadStatus: 'PENDING' as const, deletedAt: null, filingStatus: 'TO_REVIEW' as const, approved: { equals: Prisma.DbNull } };
      const failReason = outcome.status === 'DONE' ? null : (outcome.failReason ?? null);
      const recheck = outcome.status === 'DONE' && outcome.recheck ? { aiRecheck: outcome.recheck as unknown as Prisma.InputJsonValue } : {};
      const { count } =
        outcome.status === 'DONE' && outcome.suggested
          ? await this.prisma.expenseReceipt.updateMany({
              where: { ...live, version: expectedVersion },
              data: { ...end('DONE', null), ...recheck, suggested: outcome.suggested as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
            })
          : await this.prisma.expenseReceipt.updateMany({ where: live, data: { ...end(outcome.status, failReason), ...recheck } });
      if (count === 1 && outcome.status === 'DONE' && outcome.suggested) await syncReaderKind(this.prisma, id, outcome.suggested);
      const row = await this.prisma.expenseReceipt.findUnique({ where: { id } });
      if (!row) return { kind: 'not_found' };
      if (count === 1) return { kind: 'saved', record: toExpenseReceipt(row) };
      if (row.aiReadStatus !== 'PENDING') return { kind: 'not_pending' };
      if (row.deletedAt || row.filingStatus === 'FILED' || row.approved !== null) {
        const skipped = await this.prisma.expenseReceipt.updateMany({ where: { id, aiReadStatus: 'PENDING' }, data: end('SKIPPED', null) });
        return skipped.count === 1 ? { kind: 'skipped', reason: row.deletedAt ? 'deleted' : row.filingStatus === 'FILED' ? 'filed' : 'approved' } : { kind: 'not_pending' };
      }
      return { kind: 'stale', record: toExpenseReceipt(row) };
    },
    listAiPendingForSweep: async (now, limit) =>
      (
        await this.prisma.expenseReceipt.findMany({
          where: { aiReadStatus: 'PENDING', OR: [{ aiReadLeaseUntil: null }, { aiReadLeaseUntil: { lt: now } }] },
          orderBy: [{ aiReadRequestedAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toExpenseReceipt),
    getUploadedBy: async (userId, id) => toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findFirst({ where: { id, uploadedByUserId: userId, deletedAt: null } })),
    uploadedSuggestionsSince: async (userId, since, limit) =>
      (
        await this.prisma.expenseReceipt.findMany({
          where: { uploadedByUserId: userId, status: 'READY', deletedAt: null, createdAt: { gte: since } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { suggested: true },
          take: limit,
        })
      ).map((r) => (r.suggested ?? null) as unknown as ReceiptSuggestion | null),
    listAiBackfillCandidates: async (userId, since) =>
      (
        await this.prisma.expenseReceipt.findMany({
          where: { uploadedByUserId: userId, status: 'READY', deletedAt: null, filingStatus: 'TO_REVIEW', approved: { equals: Prisma.DbNull }, readStatus: { not: 'PENDING' }, createdAt: { gte: since } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        })
      ).map(toExpenseReceipt),
    markBacklogPending: async (scope, now) => {
      const candidates = await this.prisma.expenseReceipt.findMany({
        where: { ...(scope.userId ? { uploadedByUserId: scope.userId } : { uploadedByUserId: { not: null } }), ...(scope.organizationId ? { organizationId: scope.organizationId } : {}), status: 'READY', filingStatus: 'TO_REVIEW', deletedAt: null, readStatus: 'NONE' },
        select: { id: true, suggested: true },
      });
      const ids = candidates.filter((r) => !isCompleteSuggestion(r.suggested as unknown as ReceiptSuggestion | null)).map((r) => r.id);
      if (ids.length === 0) return [];
      // Guarded again in the UPDATE: a receipt filed or already asked for in between is left alone.
      await this.prisma.expenseReceipt.updateMany({
        where: { id: { in: ids }, status: 'READY', filingStatus: 'TO_REVIEW', deletedAt: null, readStatus: 'NONE' },
        data: { readStatus: 'PENDING', readRequestedAt: now, readLeaseUntil: null },
      });
      const moved = await this.prisma.expenseReceipt.findMany({ where: { id: { in: ids }, readStatus: 'PENDING', readRequestedAt: now }, select: { id: true }, orderBy: { id: 'asc' } });
      return moved.map((r) => r.id);
    },
    softDelete: async (organizationId, id, at) => {
      await this.prisma.expenseReceipt.updateMany({ where: { id, organizationId, deletedAt: null }, data: { deletedAt: at } });
      return toExpenseReceiptOrNull(await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId } }));
    },
    listReadyByExpenseIds: async (organizationId, expenseIds) => {
      if (expenseIds.length === 0) return [];
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { organizationId, expenseId: { in: [...expenseIds] }, status: 'READY', deletedAt: null },
        select: { id: true, expenseId: true, mimeType: true, sizeBytes: true, storageKey: true, createdAt: true, scanStatus: true, objectGeneration: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.flatMap((r) => (r.expenseId ? [{ ...r, expenseId: r.expenseId }] : []));
    },
    kindsOf: async (organizationId, owners) => {
      const or = [...(owners.expenseIds.length ? [{ expenseId: { in: [...owners.expenseIds] } }] : []), ...(owners.billIds.length ? [{ billId: { in: [...owners.billIds] } }] : [])];
      if (or.length === 0) return [];
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { organizationId, status: 'READY', deletedAt: null, OR: or },
        select: { id: true, expenseId: true, billId: true, documentKind: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((r) => ({ id: r.id, expenseId: r.expenseId, billId: r.billId, kind: (r.documentKind as ReceiptDocumentKind | null) ?? null }));
    },
    billKindsOfExpenses: async (organizationId, expenseIds) => {
      if (expenseIds.length === 0) return [];
      const allocations = await this.prisma.billAllocation.findMany({ where: { organizationId, expenseId: { in: [...expenseIds] } }, select: { expenseId: true, billId: true } });
      if (allocations.length === 0) return [];
      const receipts = await this.prisma.expenseReceipt.findMany({
        where: { organizationId, status: 'READY', deletedAt: null, billId: { in: [...new Set(allocations.map((a) => a.billId))] } },
        select: { id: true, billId: true, documentKind: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return allocations.flatMap((a) => receipts.filter((r) => r.billId === a.billId).map((r) => ({ expenseId: a.expenseId as string, id: r.id, kind: (r.documentKind as ReceiptDocumentKind | null) ?? null })));
    },
    firstReadyByExpenseIds: async (organizationId, expenseIds) => {
      if (expenseIds.length === 0) return new Map();
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { organizationId, expenseId: { in: [...expenseIds] }, status: 'READY', deletedAt: null },
        select: { id: true, expenseId: true, documentKind: true },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return pickFirstReceipts(rows.flatMap((r) => (r.expenseId ? [{ id: r.id, expenseId: r.expenseId, documentKind: r.documentKind as ReceiptDocumentKind | null }] : [])));
    },
    papersOnExpenses: async (organizationIds, expenseIds) => {
      if (organizationIds.length === 0 || expenseIds.length === 0) return [];
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { organizationId: { in: [...organizationIds] }, expenseId: { in: [...expenseIds] }, status: 'READY', deletedAt: null, expense: { is: { deletedAt: null } } },
        select: { organizationId: true, expenseId: true, documentKind: true, suggested: true, readIdentifiers: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
      return rows.map(toExpensePaperRead);
    },
    papersCarrying: async (organizationIds, keys) => {
      // The database narrows by the digits (Arabic and full-width ones read as 0-9); `carriesNumber` decides. No index
      // of its own: it reads the receipts of these profiles, by (organizationId, …).
      const patterns = keys.map((k) => k.replace(/\D/g, '')).filter(Boolean).map((digits) => `%${digits}`);
      if (organizationIds.length === 0 || patterns.length === 0) return [];
      const rows = await this.prisma.$queryRaw<PaperRow[]>`
        SELECT r."organizationId", r."expenseId", r."documentKind", r."suggested", r."readIdentifiers"
        FROM "expense_receipts" r JOIN "expenses" e ON e."id" = r."expenseId" AND e."deletedAt" IS NULL
        WHERE r."organizationId" = ANY(${[...organizationIds]}::uuid[]) AND r."status" = 'READY' AND r."deletedAt" IS NULL
          AND EXISTS (
            SELECT 1 FROM unnest(ARRAY[r."suggested"->'documentNumber'->>'value', r."suggested"->'referencedNumber'->>'value', r."suggested"->'orderNumber'->>'value', r."suggested"->'paymentNumber'->>'value']) AS n(value)
            WHERE regexp_replace(translate(n.value, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹０１２３４５６７８９', '012345678901234567890123456789'), '[^0-9]', '', 'g') LIKE ANY(${patterns}::text[])
          )
        ORDER BY r."createdAt" DESC, r."id"`;
      const wanted = new Set(keys);
      return rows.map(toExpensePaperRead).filter((p) => carriesNumber(p.suggested, wanted));
    },
    countReadyByExpenseIds: async (organizationIds, expenseIds) => {
      if (expenseIds.length === 0) return new Map();
      const groups = await this.prisma.expenseReceipt.groupBy({
        by: ['expenseId'],
        where: { organizationId: { in: [...organizationIds] }, expenseId: { in: [...expenseIds] }, status: 'READY', deletedAt: null },
        _count: { _all: true },
      });
      return new Map(groups.flatMap((g) => (g.expenseId ? [[g.expenseId, g._count._all] as const] : [])));
    },
    list: async (organizationId, filter, page) => {
      const where: Prisma.ExpenseReceiptWhereInput = {
        organizationId,
        status: 'READY',
        deletedAt: null,
        ...(filter.filingStatus ? { filingStatus: filter.filingStatus } : {}),
        ...(filter.unknown === undefined ? {} : { unknownAt: filter.unknown ? { not: null } : null }),
        ...uploadedWhere(filter),
        ...(filter.ids ? { id: { in: [...filter.ids] } } : {}),
        ...(filter.from || filter.to ? { receivedOn: { ...(filter.from ? { gte: filter.from } : {}), ...(filter.to ? { lte: filter.to } : {}) } } : {}),
        // MUT-1335: the stored invoice date (kept by the migration's triggers); a range leaves out receipts with none.
        ...(filter.invoiceNone ? { invoiceOn: null } : {}),
        ...(filter.invoiceFrom || filter.invoiceTo ? { invoiceOn: { not: null, ...(filter.invoiceFrom ? { gte: filter.invoiceFrom } : {}), ...(filter.invoiceTo ? { lte: filter.invoiceTo } : {}) } } : {}),
      };
      const rows = await this.prisma.expenseReceipt.findMany({
        where: page.cursor ? { AND: [where, receiptCursorWhere(page.sort, page.cursor)] } : where,
        orderBy: receiptOrderBy(page.sort),
        take: page.limit + 1,
        // MUT-258: the FILED row's expense in the same query (no N+1); a soft-deleted one shows as none.
        include: { expense: { select: { vendor: true, title: true, amountMinor: true, currency: true, occurredOn: true, categoryId: true, deletedAt: true, organizationId: true } } },
      });
      const items = rows.slice(0, page.limit).map(({ expense, ...row }) => ({
        ...toExpenseReceipt(row),
        expense:
          expense && !expense.deletedAt && expense.organizationId === organizationId
            ? { vendor: expense.vendor, title: expense.title, amountMinor: expense.amountMinor, currency: expense.currency, occurredOn: expense.occurredOn, categoryId: expense.categoryId }
            : null,
        invoiceOn: row.invoiceOn,
      }));
      const last = items[items.length - 1];
      const nextCursor = rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id, ...(page.sort ? { sort: page.sort, invoiceOn: last.invoiceOn } : {}) } : null;
      return { items, nextCursor, ...(page.cursor ? {} : { matchingCount: await this.prisma.expenseReceipt.count({ where }) }) };
    },
    setThumbnail: async (id, outcome, at) => {
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, deletedAt: null, thumbnailStatus: null },
        data: { thumbnailStatus: outcome.status, thumbnailKey: outcome.status === 'READY' ? outcome.key : null, thumbnailAt: at },
      });
      return count === 1;
    },
    // MUT-1332: served by the partial index of migration …_mut1332_receipt_thumbnails.
    listThumbnailBacklog: async (limit) =>
      (await this.prisma.expenseReceipt.findMany({ where: { status: 'READY', deletedAt: null, scanStatus: 'CLEAN', thumbnailStatus: null }, orderBy: [{ scannedAt: 'asc' }, { id: 'asc' }], take: limit })).map(toExpenseReceipt),
    countByFilingStatus: async (organizationId, scope) => {
      const groups = await this.prisma.expenseReceipt.groupBy({ by: ['filingStatus'], where: { organizationId, status: 'READY', deletedAt: null, ...uploadedWhere(scope) }, _count: { _all: true } });
      const of = (status: 'TO_REVIEW' | 'FILED') => groups.find((g) => g.filingStatus === status)?._count._all ?? 0;
      return { toReview: of('TO_REVIEW'), filed: of('FILED') };
    },
    toReviewByInvoiceMonth: async (organizationId, { from, to }) => {
      const rows = await this.prisma.$queryRaw<Array<{ month: string | null; n: bigint }>>`
        SELECT left(r."invoiceOn", 7) AS "month", count(*) AS "n" FROM "expense_receipts" r
        WHERE r."organizationId" = ${organizationId}::uuid AND r."status" = 'READY' AND r."deletedAt" IS NULL AND r."filingStatus" = 'TO_REVIEW' AND r."unknownAt" IS NULL
          AND (r."invoiceOn" IS NULL OR (r."invoiceOn" >= ${from} AND r."invoiceOn" <= ${to}))
        GROUP BY 1`;
      return { months: new Map(rows.flatMap((r) => (r.month === null ? [] : [[r.month, Number(r.n)] as const]))), undated: Number(rows.find((r) => r.month === null)?.n ?? 0) };
    },
    countUnknown: (organizationId) => this.prisma.expenseReceipt.count({ where: { organizationId, status: 'READY', deletedAt: null, filingStatus: 'TO_REVIEW', unknownAt: { not: null } } }),
    setUnknown: (organizationId, id, expectedVersion, at) => this.writeToReviewReceipt(organizationId, id, expectedVersion, () => ({ unknownAt: at })),
    setParty: (organizationId, id, expectedVersion, party) =>
      this.writeToReviewReceipt(organizationId, id, expectedVersion, (stored) => ({ suggested: withParty(stored.suggested, party) as unknown as Prisma.InputJsonValue, unknownAt: null })),
    countPendingSince: (organizationId, since) => this.prisma.expenseReceipt.count({ where: { organizationId, status: 'PENDING_UPLOAD', deletedAt: null, createdAt: { gte: since } } }),
    unfinishedUploadsBefore: (before, limit) =>
      this.prisma.expenseReceipt.findMany({
        where: { status: 'PENDING_UPLOAD', deletedAt: null, createdAt: { lt: before } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit,
        select: { id: true, organizationId: true, storageKey: true },
      }),
    dropUnfinishedUpload: async (organizationId, id, at) => {
      const { count } = await this.prisma.expenseReceipt.updateMany({ where: { id, organizationId, status: 'PENDING_UPLOAD', deletedAt: null }, data: { deletedAt: at } });
      return count === 1;
    },
    setSuggested: async (organizationId, id, expectedVersion, suggested) => {
      const existing = await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!existing) return { kind: 'not_found' };
      if (existing.filingStatus === 'FILED') return { kind: 'filed' };
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, organizationId, deletedAt: null, filingStatus: 'TO_REVIEW', version: expectedVersion },
        // Fill-absent over what the guarded version read (MUT-441 R7): a stale version updates nothing.
        data: { suggested: fillAbsent(toExpenseReceipt(existing).suggested, suggested).merged as unknown as Prisma.InputJsonValue, version: { increment: 1 } },
      });
      if (count === 1) await syncReaderKind(this.prisma, id, fillAbsent(toExpenseReceipt(existing).suggested, suggested).merged);
      const record = await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!record) return { kind: 'not_found' };
      if (count === 0 && record.filingStatus === 'FILED') return { kind: 'filed' };
      return count === 1 ? { kind: 'updated', record: toExpenseReceipt(record) } : { kind: 'stale', record: toExpenseReceipt(record) };
    },
    setDraft: async (organizationId, id, expectedVersion, draft) => {
      const existing = await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!existing) return { kind: 'not_found' };
      if (existing.filingStatus === 'FILED') return { kind: 'filed' };
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, organizationId, deletedAt: null, filingStatus: 'TO_REVIEW', version: expectedVersion },
        // Merged over what the guarded version read: a stale version updates nothing.
        data: { draft: { ...toExpenseReceipt(existing).draft, ...draft } as Prisma.InputJsonValue, version: { increment: 1 } },
      });
      const record = await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!record) return { kind: 'not_found' };
      if (count === 0 && record.filingStatus === 'FILED') return { kind: 'filed' };
      return count === 1 ? { kind: 'updated', record: toExpenseReceipt(record) } : { kind: 'stale', record: toExpenseReceipt(record) };
    },
    setDocumentKind: async (organizationId, id, expectedVersion, kind) => {
      const existing = await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!existing) return { kind: 'not_found' };
      if (existing.filingStatus === 'FILED') return { kind: 'filed' };
      const { count } = await this.prisma.expenseReceipt.updateMany({
        where: { id, organizationId, deletedAt: null, filingStatus: 'TO_REVIEW', version: expectedVersion },
        data: { documentKind: kind, documentKindSource: 'PERSON', version: { increment: 1 } },
      });
      const record = await this.prisma.expenseReceipt.findFirst({ where: { id, organizationId, deletedAt: null } });
      if (!record) return { kind: 'not_found' };
      if (count === 0 && record.filingStatus === 'FILED') return { kind: 'filed' };
      return count === 1 ? { kind: 'updated', record: toExpenseReceipt(record) } : { kind: 'stale', record: toExpenseReceipt(record) };
    },
    fileAsExpense: (params, at) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-312: the org row first (lock order), then the receipt.
        await lockOpenPeriod(tx, params.organizationId, [params.expense.occurredOn]);
        const refused = await lockToReviewReceipt(tx, params.organizationId, params.receiptId);
        if (refused) return refused;
        // MUT-307: the route set `params.expense.approval` (approval.ts initialApprovalOf).
        const expense = await createExpenseWithChequeTx(tx, params.expense, params.cheque, at);
        const receipt = await markReceiptFiled(tx, params.organizationId, params.receiptId, {
          expenseId: expense.id,
          approved: params.approved as unknown as Prisma.InputJsonValue,
          approvedAt: at,
          approvedByUserId: params.userId,
          ...(params.suggested ? { suggested: await suggestionFilledUnderLock(tx, params.receiptId, params.suggested) } : {}),
        });
        return { kind: 'filed' as const, expense, receipt };
      }),
    fileAsExpenseWithPair: async (params, at) => {
      try {
        return await this.prisma.$transaction(async (tx) => {
          // MUT-312: the org row first (lock order), then every receipt in id order: two approvals of one pair, from
          // either side, queue on the same first row and can't deadlock. None of them sits on an expense yet.
          await lockOpenPeriod(tx, params.organizationId, [params.expense.occurredOn]);
          const otherIds = [...new Set(params.fileWith.receiptIds)].filter((id) => id !== params.receiptId);
          const refusals = new Map<string, Awaited<ReturnType<typeof lockToReviewReceipt>>>();
          for (const id of [params.receiptId, ...otherIds].sort()) refusals.set(id, await lockToReviewReceipt(tx, params.organizationId, id));
          const own = refusals.get(params.receiptId);
          if (own) return own;
          for (const id of otherIds.sort()) {
            const refused = refusals.get(id);
            if (refused) return { kind: 'pair_refused' as const, receiptId: id, reason: refused.kind };
          }
          if (1 + otherIds.length > params.fileWith.maxReceipts) return { kind: 'pair_refused' as const, receiptId: otherIds[otherIds.length - 1]!, reason: 'too_many_receipts' as const };
          const expense = await createExpenseWithChequeTx(tx, params.expense, params.cheque, at);
          const receipt = await markReceiptFiled(tx, params.organizationId, params.receiptId, {
            expenseId: expense.id,
            approved: params.approved as unknown as Prisma.InputJsonValue,
            approvedAt: at,
            approvedByUserId: params.userId,
            ...(params.suggested ? { suggested: await suggestionFilledUnderLock(tx, params.receiptId, params.suggested) } : {}),
          });
          const others: ExpenseReceiptRecord[] = [];
          for (const id of otherIds) others.push(await markReceiptFiled(tx, params.organizationId, id, { expenseId: expense.id }));
          const inverse = others.map((o) => ({ op: 'unfile' as const, receiptId: o.id, expenseId: expense.id, version: o.version }));
          const { count } = await tx.booksCheckFinding.updateMany({
            where: { id: params.fileWith.findingId, organizationId: params.organizationId, status: 'OPEN' },
            data: { status: 'APPLIED', appliedAt: at, appliedByUserId: params.userId, inverse: inverse as unknown as Prisma.InputJsonValue, fixAllId: null },
          });
          // Applied or staled meanwhile: everything above rolls back.
          if (count !== 1) throw new FindingNotOpen();
          return { kind: 'filed' as const, expense, receipt, others };
        }, RECEIPT_TX_OPTIONS);
      } catch (err) {
        if (err instanceof FindingNotOpen) return { kind: 'finding_stale' as const };
        throw err;
      }
    },
    fileOntoExpense: (params) =>
      this.prisma.$transaction(async (tx) => {
        const refused = await lockToReviewReceipt(tx, params.organizationId, params.receiptId);
        if (refused) return refused;
        if (!(await lockLiveExpense(tx, params.organizationId, params.expenseId))) return { kind: 'expense_not_found' as const };
        // Counted under the expense lock, so two filings can't both take its last place (READY only, as listByExpense).
        // A MUT-44 completion takes the same lock (completeOnExpense, MUT-397), so neither can overfill the expense.
        // Lock order: this receipt has no expense yet (lockToReviewReceipt), so neither a delete nor a completion,
        // which lock the expense and then receipts on it, can ever hold it: receipt-then-expense here can't deadlock.
        if ((await countReadyOnExpense(tx, params.organizationId, params.expenseId)) >= params.maxReceipts) return { kind: 'too_many_receipts' as const };
        // TODO(blocked-by MUT-307): whether evidence may be added to an approved or posted firm expense.
        // TODO(blocked-by MUT-312): `assertOpenPeriod` for the expense's date, in this transaction.
        // An earlier approval keeps the reading it was made against, so the edit-rate pair never changes after the fact.
        const keepsReading = params.suggested !== undefined && (await tx.expenseReceipt.findUniqueOrThrow({ where: { id: params.receiptId }, select: { approved: true } })).approved !== null;
        const receipt = await markReceiptFiled(tx, params.organizationId, params.receiptId, {
          expenseId: params.expenseId,
          ...(params.suggested && !keepsReading ? { suggested: await suggestionFilledUnderLock(tx, params.receiptId, params.suggested) } : {}),
        });
        const expense = await tx.expense.findUniqueOrThrow({ where: { id: params.expenseId } });
        return { kind: 'filed' as const, expense, receipt };
      }, RECEIPT_TX_OPTIONS),
    refile: (params) =>
      this.prisma.$transaction(async (tx) => {
        const { organizationId, receiptId, expenseId: targetId } = params;
        // Plain reads first: where the receipt sits now, and the dates the close check needs.
        const seen = await tx.expenseReceipt.findFirst({ where: { id: receiptId, organizationId, deletedAt: null }, select: { expenseId: true } });
        if (!seen) return { kind: 'not_found' as const };
        const ids = [...new Set([seen.expenseId, targetId].filter((id): id is string => id !== null))].sort();
        const dated = await tx.expense.findMany({ where: { id: { in: ids }, organizationId, deletedAt: null }, select: { occurredOn: true } });
        // Lock order (as expenses.softDelete): the organization row, the expenses in id order, then the receipt.
        await lockOpenPeriod(tx, organizationId, dated.map((e) => e.occurredOn));
        const live = new Set<string>();
        for (const id of ids) if (await lockLiveExpense(tx, organizationId, id)) live.add(id);
        if (targetId && !live.has(targetId)) return { kind: 'expense_not_found' as const };
        const [locked] = await tx.$queryRaw<Array<{ status: string; expenseId: string | null; deletedAt: Date | null }>>`SELECT "status", "expenseId"::text AS "expenseId", "deletedAt" FROM "expense_receipts" WHERE "id" = ${receiptId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        if (!locked || locked.deletedAt) return { kind: 'not_found' as const };
        // Moved by someone else between the read and the lock: its new expense is not locked here, so refuse rather than guess.
        if (locked.expenseId !== seen.expenseId) throw new Error(`receipt ${receiptId} moved while being refiled`);
        if (locked.status !== 'READY') return { kind: 'not_ready' as const };
        if (locked.expenseId === targetId) return { kind: 'refiled' as const, receipt: toExpenseReceipt(await tx.expenseReceipt.findUniqueOrThrow({ where: { id: receiptId } })), fromExpenseId: locked.expenseId, changed: false };
        if (targetId && (await countReadyOnExpense(tx, organizationId, targetId)) >= params.maxReceipts) return { kind: 'too_many_receipts' as const };
        const receipt = toExpenseReceipt(
          await tx.expenseReceipt.update({ where: { id: receiptId }, data: { expenseId: targetId, filingStatus: targetId ? 'FILED' : 'TO_REVIEW', unknownAt: null, version: { increment: 1 } } }),
        );
        return { kind: 'refiled' as const, receipt, fromExpenseId: locked.expenseId, changed: true };
      }, RECEIPT_TX_OPTIONS),
    moveToProfile: (params) =>
      this.prisma.$transaction(async (tx) => {
        const refused = await lockToReviewReceipt(tx, params.organizationId, params.receiptId);
        if (refused) return refused;
        const { storageKey: previousStorageKey } = await tx.expenseReceipt.findUniqueOrThrow({ where: { id: params.receiptId }, select: { storageKey: true } });
        const { count } = await tx.expenseReceipt.updateMany({
          where: { id: params.receiptId, organizationId: params.organizationId, filingStatus: 'TO_REVIEW', status: 'READY', deletedAt: null },
          data: { organizationId: params.targetOrganizationId, storageKey: params.storageKey, ...RESCAN_AFTER_COPY(), approved: Prisma.DbNull, approvedAt: null, approvedByUserId: null, draft: Prisma.DbNull, unknownAt: null, version: { increment: 1 } },
        });
        // The row is locked, so this can't happen short of a bug; throwing rolls the move back.
        if (count !== 1) throw new Error(`receipt ${params.receiptId} changed under its lock`);
        const receipt = toExpenseReceipt(await tx.expenseReceipt.findUniqueOrThrow({ where: { id: params.receiptId } }));
        return { kind: 'moved' as const, receipt, previousStorageKey };
      }, RECEIPT_TX_OPTIONS),
    completeOnExpense: (params, at) =>
      this.prisma.$transaction(
        async (tx) => {
          // Expense first, then the receipt: the order every operation on receipts that sit on an expense takes
          // (expenses.softDelete locks the expense, then updates its receipts).
          if (!(await lockLiveExpense(tx, params.organizationId, params.expenseId))) return { kind: 'expense_not_found' as const };
          // Only a receipt on this expense is locked: never another expense's row.
          const [receiptRow] = await tx.$queryRaw<Array<{ status: string; deletedAt: Date | null }>>`SELECT "status", "deletedAt" FROM "expense_receipts" WHERE "id" = ${params.receiptId}::uuid AND "organizationId" = ${params.organizationId}::uuid AND "expenseId" = ${params.expenseId}::uuid FOR NO KEY UPDATE`;
          if (!receiptRow || receiptRow.deletedAt) return { kind: 'receipt_not_found' as const };
          if (receiptRow.status === 'READY') return { kind: 'already_ready' as const, receipt: toExpenseReceipt(await tx.expenseReceipt.findUniqueOrThrow({ where: { id: params.receiptId } })) };
          if ((await countReadyOnExpense(tx, params.organizationId, params.expenseId)) >= params.maxReceipts) return { kind: 'too_many_receipts' as const };
          const receipt = await tx.expenseReceipt.update({ where: { id: params.receiptId }, data: { status: 'READY', completedAt: at, objectGeneration: params.generation ?? null } });
          // MUT-735 (ADR-281): the scan counts with the flip, under the same locks.
          if (params.usage) await recordUsageTx(tx, usageEvent(params.usage, { kind: 'SCAN', detail: 'EXPENSE', entityKey: params.receiptId, organizationId: params.organizationId }, at), hardCapOf(params.usage.plan, 'SCANS', params.usage.caps, params.usage.limits));
          return { kind: 'completed' as const, receipt: toExpenseReceipt(receipt) };
        },
        RECEIPT_TX_OPTIONS,
      ),
    editRates: async (range) => {
      // Counted in JS from the week's approvals (a few hundred rows at most for the operator's Monday read), so the
      // memory and Prisma stores share one definition (`editRatesOf`).
      const rows = await this.prisma.expenseReceipt.findMany({
        where: { approvedAt: { gte: range.from, lt: range.to }, approved: { not: Prisma.DbNull } },
        select: { suggested: true, approved: true, aiRecheck: true },
      });
      return editRatesOf(rows.map((r) => ({ suggested: r.suggested as unknown as ReceiptSuggestion | null, approved: r.approved as unknown as ApprovedReceiptFields, aiRecheck: r.aiRecheck as unknown as AiRecheck | null })));
    },
  };


  // ---- MUT-270: the entries feed -------------------------------------------

  readonly recordsExport = prismaRecordsExport(() => this.prisma);

  // ---- MUT-735 (ADR-281): usage metering ----
  readonly usage = prismaUsage(() => this.prisma, () => limitsOf(this, new Date()));

  // ---- MUT-580 (ADR-374): partner links and referrals ----
  readonly partners = prismaPartners(() => this.prisma);
  // MUT-1072 (epic MUT-1067): receipts-by-email senders.
  readonly receiptEmailSenders = prismaReceiptEmailSenders(() => this.prisma);
  // MUT-980 (epic MUT-977): accountant message templates.
  readonly accountantMessageTemplates = prismaAccountantMessageTemplates(() => this.prisma);
  // MUT-981 (epic MUT-977): accountant messages: sends, what clients read, deliveries, mutes.
  readonly accountantMessages = prismaAccountantMessages(() => this.prisma);
  /** MUT-2001 (ADR-626). */
  readonly accountantRequests = prismaAccountantRequests(() => this.prisma);
  /** MUT-992 (epic MUT-989): employees, their checklist and their files (rows of `attachments` of the payroll kinds). */
  readonly payroll = prismaPayroll(() => this.prisma);
  /** MUT-2431 (ADR-780): months of hours filed to an accountant's access, sealed. */
  readonly payrollHours = prismaPayrollHours(() => this.prisma);
  /** MUT-2012: business papers and their links. */
  readonly businessPapers = prismaBusinessPapers(() => this.prisma);
  readonly paperCopies = prismaPaperCopies(() => this.prisma, auditRows);
  /** MUT-2398: document requests through Makhzan. */
  readonly documentRequests = prismaDocumentRequests(() => this.prisma);
  readonly documentRequestBatches = prismaDocumentRequestBatches(() => this.prisma);
  /** MUT-2323: collection files' decisions and their evidence. */
  readonly collectionCases = prismaCollectionCases(() => this.prisma);
  readonly caseEvidence = prismaCaseEvidence(() => this.prisma);
  /** MUT-2008: repeat schedules. */
  readonly repeatSchedules = prismaRepeatSchedules(() => this.prisma);
  readonly quoteDrafts = prismaQuoteDrafts(() => this.prisma);
  readonly search = prismaSearch(() => this.prisma);
  /** MUT-1882 (ADR-543): the people directory, the same rows payroll's employees are. */
  readonly directory = prismaPeople(() => this.prisma);
  /** MUT-1901 (epic MUT-1884): Form 101 versions, children and attachments. */
  readonly form101 = prismaForm101(() => this.prisma);
  readonly inboundEmails = prismaInboundEmails(() => this.prisma);
  /** MUT-507 (epic MUT-1294): the invoice inbox. */
  readonly incomeInvoices = prismaIncomeInvoices(() => this.prisma);
  /** MUT-1297 (ADR-458): invoice copies by email. */
  readonly invoiceCopies = prismaInvoiceCopies(() => this.prisma);
  /**
   * MUT-507 slice 5: approval, one transaction per item or daily total. A payment number taken by a concurrent write
   * retries once (paymentWrite, as `fileAsIncome` does); a whole link that lost its race to another approval is
   * EXTERNAL_INVOICE_EXISTS.
   */
  readonly incomeInvoiceApprovals: IncomeInvoiceApprovalRepository = {
    approve: async (input) => {
      try {
        return await this.paymentWrite(() => this.prisma.$transaction((tx) => approveIncomeInvoicesTx(tx, input), INBOX_APPROVAL_TX_OPTIONS));
      } catch (err) {
        if (err instanceof InboxApprovalStop) return err.result;
        if (err instanceof InsufficientCapacity) return { kind: 'refused', reason: 'EXCEEDS_OUTSTANDING' };
        if (isUniqueViolation(err) && String((err as Prisma.PrismaClientKnownRequestError).meta?.target ?? '').includes('external_invoices')) return { kind: 'refused', reason: 'EXTERNAL_INVOICE_EXISTS' };
        // MUT-507 review: a transaction past its limit rolled back whole, as a lost lock race does (paymentWrite maps
        // 40P01 / 40001): the route tries the item once more, then answers it BUSY.
        if (isTransactionTimeout(err)) throw new LockConflict();
        throw err;
      }
    },
    undoDaily: async (input) => {
      try {
        return await this.prisma.$transaction((tx) => undoDailyTotalTx(tx, input), INBOX_APPROVAL_TX_OPTIONS);
      } catch (err) {
        throw asLockConflict(err);
      }
    },
    walkInCustomerOf: async (organizationId) => (await this.prisma.walkInCustomer.findUnique({ where: { organizationId }, select: { customerId: true } }))?.customerId ?? null,
  };

  // ---- MUT-581 (ADR-375): the paid-invoice mirror ----
  readonly billingInvoices = prismaBillingInvoices(() => this.prisma);
  /** MUT-1112 (ADR-386): consent answers and the anonymous counters. */
  readonly consents = prismaConsents(() => this.prisma);
  /** MUT-1406 (ADR-474): business profiles' tax identities. */
  readonly taxIdentities = prismaTaxIdentities(() => this.prisma);
  /** MUT-1164: a business profile's accounting-export card map. */
  readonly accountingExport = prismaAccountingExport(() => this.prisma);
  readonly generalLedger = prismaGeneralLedger(() => this.prisma, () => this.posting);
  /** MUT-1738 (ADR-513 d3): Malafat's step-up keys and spent assertion ids. */
  readonly stepUp = prismaStepUp(() => this.prisma, auditRows);
  /** MUT-1740 (ADR-513 d5): Malafat's brand packs. */
  readonly brandPacks = prismaBrandPacks(() => this.prisma);
  readonly businessBrand = prismaBusinessBrand(() => this.prisma, auditRows);
  readonly partnerEvents = prismaPartnerEvents(() => this.prisma);

  readonly partnerProfiles = prismaPartnerProfiles(() => this.prisma, () => this.billing.malafatPays);
  readonly entitlements = prismaEntitlements(() => this.prisma);
  readonly backgroundJobs = prismaBackgroundJobs(() => this.prisma);
  readonly partnerDevices = prismaPartnerDevices(() => this.prisma);
  readonly dayCloses = prismaDayCloses(() => this.prisma);
  /** MUT-1407 (ADR-474): accountants' client numbers, notes and numbering ranges. */
  readonly clientRecords = prismaClientRecords(() => this.prisma);
  readonly officeEntries = prismaOfficeEntries(() => this.prisma);
  /** MUT-1599: internal notes on issued documents. */
  readonly budgets = prismaBudgets(() => this.prisma);
  readonly savingsGoals = prismaSavingsGoals(() => this.prisma);
  readonly regularItems = prismaRegularItems(() => this.prisma);
  readonly ownWithdrawals = prismaOwnWithdrawals(() => this.prisma, lockOpenPeriod);
  readonly documentNotes = prismaDocumentNotes(() => this.prisma);
  readonly moments = prismaMoments(() => this.prisma);
  /** MUT-1232 (ADR-444): when people did the things the goals count. */
  readonly goalFacts = prismaGoalFacts(() => this.prisma);
  readonly momentProfiles = prismaMomentProfiles(() => this.prisma);
  /** MUT-1233: the monthly product-news issues. */
  readonly productNews = prismaProductNews(() => this.prisma);
  /** MUT-2052 (ADR-745): the campaign mails' sends and clicks. */
  readonly mailMeasurement = prismaMailMeasurement(() => this.prisma);
  readonly support = prismaSupport(() => this.prisma);
  readonly reviewDesk = prismaReviews(() => this.prisma);
  /** MUT-1151 (ADR-420): attack alerts, sign-in devices, failure windows, incidents. */
  readonly security = prismaSecurity(() => this.prisma);

  // ---- MUT-780 (ADR-351): phone push tokens ----
  readonly pushDevices: PushDeviceRepository = {
    register: async ({ userId, sessionId, platform, token, environment, channels = false, at }) => {
      try {
        await this.prisma.$transaction([
          this.prisma.pushDevice.deleteMany({ where: { OR: [{ token }, { sessionId }] } }),
          this.prisma.pushDevice.create({ data: { userId, sessionId, platform, token, environment, channels, createdAt: at, updatedAt: at } }),
        ]);
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') throw new ForeignKeyViolation('push_devices.sessionId');
        throw err;
      }
    },
    removeForSession: async (sessionId) => (await this.prisma.pushDevice.deleteMany({ where: { sessionId } })).count > 0,
    countLive: (userId, now) => this.prisma.pushDevice.count({ where: { userId, session: { revokedAt: null, idleExpiresAt: { gt: now }, absoluteExpiresAt: { gt: now } } } }),
    listLive: async (userId, now) => {
      const rows = await this.prisma.pushDevice.findMany({
        where: { userId, session: { revokedAt: null, idleExpiresAt: { gt: now }, absoluteExpiresAt: { gt: now } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((r) => ({ id: r.id, userId: r.userId, sessionId: r.sessionId, platform: r.platform as PushPlatform, token: r.token, environment: r.environment as PushEnvironment, channels: r.channels, createdAt: r.createdAt, updatedAt: r.updatedAt }));
    },
    removeByIds: async (ids) => (ids.length === 0 ? 0 : (await this.prisma.pushDevice.deleteMany({ where: { id: { in: [...ids] } } })).count),
  };

  // ---- MUT-2009: contact imports ----
  readonly contactImports: ContactImportRepository = {
    create: async (record, at) => toContactImport(await this.prisma.contactImport.create({ data: { ...record, kind: record.kind === 'suppliers' ? 'SUPPLIERS' : 'CUSTOMERS', status: 'UPLOADED', updatedAt: at } })),
    get: async (organizationId, id) => {
      const row = await this.prisma.contactImport.findFirst({ where: { id, organizationId } });
      return row ? toContactImport(row) : null;
    },
    markPreviewed: async (organizationId, id, at) => {
      await this.prisma.contactImport.updateMany({ where: { id, organizationId, status: 'UPLOADED' }, data: { status: 'PREVIEWED', updatedAt: at } });
    },
    claimCommit: async (organizationId, id, mapping, at, staleAfterMs) => {
      const staleBefore = new Date(at.getTime() - staleAfterMs);
      const { count } = await this.prisma.contactImport.updateMany({
        where: { id, organizationId, OR: [{ status: { in: ['UPLOADED', 'PREVIEWED'] } }, { status: 'COMMITTING', updatedAt: { lt: staleBefore } }] },
        data: { status: 'COMMITTING', mapping: mapping as Prisma.InputJsonValue, updatedAt: at },
      });
      if (count !== 1) return null;
      const row = await this.prisma.contactImport.findFirst({ where: { id, organizationId } });
      return row ? toContactImport(row) : null;
    },
    finishCommit: async (organizationId, id, result, at, ttlMs) => {
      const { count } = await this.prisma.contactImport.updateMany({ where: { id, organizationId }, data: { status: 'COMMITTED', result: result as unknown as Prisma.InputJsonValue, committedAt: at, expiresAt: new Date(at.getTime() + ttlMs), updatedAt: at } });
      if (count !== 1) return null;
      const row = await this.prisma.contactImport.findFirst({ where: { id, organizationId } });
      return row ? toContactImport(row) : null;
    },
    expired: async (at, limit) => (await this.prisma.contactImport.findMany({ where: { expiresAt: { lte: at } }, orderBy: { expiresAt: 'asc' }, take: limit })).map(toContactImport),
    remove: async (organizationId, id) => {
      await this.prisma.contactImport.deleteMany({ where: { id, organizationId } });
    },
  };

  // ---- MUT-791: bank statement reads ----
  readonly bankStatementReads: BankStatementReadRepository = {
    // MUT-1135: Confirm and Undo, each one transaction under the read's row lock. A payment number taken by a
    // concurrent capture retries once (paymentWrite), as a capture does.
    confirm: async (input) => {
      try {
        return await this.paymentWrite(() => this.prisma.$transaction((tx) => confirmStatementTx(tx, input), STATEMENT_TX_OPTIONS));
      } catch (err) {
        if (err instanceof StatementLinkGone) return { kind: 'link_gone', expenseId: err.expenseId };
        throw err;
      }
    },
    confirmOf: async (organizationId, confirmId) => {
      const row = await this.prisma.bankStatementConfirm.findFirst({ where: { id: confirmId, organizationId } });
      return row ? toStatementConfirm(row) : null;
    },
    undoConfirm: async (input) => {
      try {
        return await this.prisma.$transaction((tx) => undoStatementConfirmTx(tx, input), STATEMENT_TX_OPTIONS);
      } catch (err) {
        if (err instanceof StatementUndoTooLate) return { kind: 'too_late', record: err.record };
        throw asLockConflict(err);
      }
    },
    fileRemoved: async (organizationId, id, storageKey) => {
      await this.prisma.bankStatementRead.updateMany({ where: { id, organizationId, storageKey }, data: { storageKey: null } });
    },
    choices: async (readId) => (await this.prisma.bankStatementChoice.findMany({ where: { readId }, orderBy: { rowKey: 'asc' } })).map(toStatementChoice),
    saveChoices: async (organizationId, readId, expectedVersion, changes, by, at, agentOf) =>
      this.prisma.$transaction(async (tx) => {
        // The read's row is the lock: two devices saving at once are serialized, and the second sees the new version.
        await tx.$executeRaw`SELECT 1 FROM "bank_statement_reads" WHERE "id" = ${readId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
        const row = await tx.bankStatementRead.findFirst({ where: { id: readId, organizationId, ...statementOwnedBy(agentOf) } });
        if (!row) return { kind: 'not_found' as const };
        if (row.status !== 'DONE' && row.status !== 'REVIEW') return { kind: 'not_ready' as const, record: toStatementRead(row) };
        if (row.version !== expectedVersion) return { kind: 'stale' as const, record: toStatementRead(row) };
        for (const change of changes) {
          if (change.value === null) {
            await tx.bankStatementChoice.deleteMany({ where: { readId, rowKey: change.rowKey } });
            continue;
          }
          const v = change.value;
          const data = {
            choice: v.choice, categoryId: v.categoryId, customerId: v.customerId, linkKind: v.link?.kind ?? null, linkId: v.link?.id ?? null,
            description: v.description, occurredOn: v.occurredOn, sign: v.sign, targetProfileId: v.targetProfileId ?? null, updatedAt: at, updatedBy: by,
          };
          await tx.bankStatementChoice.upsert({ where: { readId_rowKey: { readId, rowKey: change.rowKey } }, create: { readId, rowKey: change.rowKey, ...data }, update: data });
        }
        const updated = await tx.bankStatementRead.update({ where: { id: readId }, data: { status: 'REVIEW', version: { increment: 1 }, updatedAt: at } });
        return { kind: 'saved' as const, record: toStatementRead(updated) };
      }),
    confirmPayments: async (organizationIds, confirmId) => {
      const keys = await this.prisma.bankStatementRowKey.findMany({ where: { organizationId: { in: [...organizationIds] }, confirmId, entryKind: { in: ['income', 'link'] }, entryId: { not: null } }, orderBy: { rowKeySha256: 'asc' } });
      return statementRowPayments(keys, (where) => this.prisma.payment.findMany({ where: { organizationId: { in: [...organizationIds] }, ...where }, include: { customer: { select: { name: true } } } }));
    },
    confirmedRows: async (organizationId, range, exceptReadId) => {
      const sent = await this.prisma.bankStatementRowKey.findMany({ where: { organizationId, confirmId: { not: null } }, distinct: ['confirmId'], select: { confirmId: true } });
      const reads = await this.prisma.bankStatementRead.findMany({
        where: {
          ...statementOwnedBy(), status: 'CONFIRMED', id: { not: exceptReadId }, periodFrom: { lte: new Date(`${range.to}T00:00:00Z`) }, periodTo: { gte: new Date(`${range.from}T00:00:00Z`) },
          OR: [{ organizationId }, { confirmId: { in: sent.map((k) => k.confirmId!) } }],
        },
        include: { choices: true },
        orderBy: [{ confirmedAt: 'desc' }, { id: 'desc' }],
        take: CONFIRMED_READS_MAX,
      });
      const confirms = new Map((await this.prisma.bankStatementConfirm.findMany({ where: { id: { in: reads.flatMap((r) => r.confirmId ?? []) } }, select: { id: true, statementMonth: true } })).map((c) => [c.id, c.statementMonth] as const));
      return reads.flatMap(({ choices, ...r }) => confirmedRowsFor(toStatementRead(r), choices.map(toStatementChoice), confirms.get(r.confirmId ?? '') ?? '', organizationId, range));
    },
    priorRowKeys: async (organizationId, hashes) => {
      if (hashes.length === 0) return [];
      const rows = await this.prisma.bankStatementRowKey.findMany({ where: { organizationId, rowKeySha256: { in: [...hashes] } } });
      return rows.map((r) => ({ rowKeySha256: r.rowKeySha256, statementMonth: r.statementMonth, entryKind: r.entryKind as StatementRowKeyRecord['entryKind'] }));
    },
    rowEntries: async (organizationId, hashes) => {
      if (hashes.length === 0) return [];
      const rows = await this.prisma.bankStatementRowKey.findMany({ where: { organizationId, rowKeySha256: { in: [...hashes] } } });
      return rows.map((r) => ({ rowKeySha256: r.rowKeySha256, entryKind: r.entryKind as StatementRowKeyRecord['entryKind'], entryId: r.entryId }));
    },
    recordRowKeys: async (organizationId, rows, at) => {
      for (const row of rows) {
        const data = { statementMonth: row.statementMonth, entryKind: row.entryKind, entryId: row.entryId, confirmedAt: at };
        await this.prisma.bankStatementRowKey.upsert({
          where: { organizationId_rowKeySha256: { organizationId, rowKeySha256: row.rowKeySha256 } },
          create: { organizationId, rowKeySha256: row.rowKeySha256, ...data },
          update: data,
        });
      }
    },
    accountTails: async (organizationId, exceptReadId) => {
      const rows = await this.prisma.$queryRaw<{ tail: string }[]>`
        SELECT DISTINCT "result"->>'accountTail' AS tail FROM "bank_statement_reads"
        WHERE "organizationId" = ${organizationId}::uuid AND "id" <> ${exceptReadId}::uuid AND "result" IS NOT NULL AND "result"->>'accountTail' IS NOT NULL`;
      return rows.map((r) => r.tail);
    },
    create: async (input) =>
      this.prisma.$transaction(async (tx) => {
        // One upload at a time per profile and file, so the same file sent twice at once is one read.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`bank_statement_read:${input.organizationId}:${input.fileSha256}`}))`;
        const live = await tx.bankStatementRead.findFirst({
          where: { organizationId: input.organizationId, fileSha256: input.fileSha256, ...statementOwnedBy(), status: { not: 'FAILED' }, OR: [{ expiresAt: null }, { expiresAt: { gt: input.at } }] },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        if (live) return { kind: 'exists' as const, record: toStatementRead(live) };
        try {
          const row = await tx.bankStatementRead.create({
            data: {
              id: input.id, organizationId: input.organizationId, uploadedByUserId: input.uploadedByUserId, storageKey: input.storageKey, fileSha256: input.fileSha256,
              mimeType: input.mimeType, sizeBytes: input.sizeBytes, expiresAt: input.expiresAt, createdAt: input.at, updatedAt: input.at,
              paymentAccountId: input.paymentAccountId ?? null,
            },
          });
          return { kind: 'created' as const, record: toStatementRead(row) };
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') throw new ForeignKeyViolation('bank_statement_reads.organizationId');
          throw err;
        }
      }),
    createAgentReview: async (input) =>
      this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`agent_review:${input.userId}:${input.linesSha256}`}))`;
        const live = await tx.bankStatementRead.findFirst({ where: { fileSha256: input.linesSha256, ...statementOwnedBy(input.userId), expiresAt: { gt: input.at } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
        if (live) return { kind: 'exists' as const, record: toStatementRead(live) };
        const row = await translate(() =>
          tx.bankStatementRead.create({
            data: {
              id: input.id, organizationId: input.organizationId, uploadedByUserId: input.userId, source: 'agent', storageKey: null, fileSha256: input.linesSha256, mimeType: AGENT_REVIEW_MIME, sizeBytes: 0,
              status: 'DONE', pagesTotal: 1, pagesDone: 1, result: input.result as unknown as Prisma.InputJsonValue, expiresAt: input.expiresAt, createdAt: input.at, updatedAt: input.at, ...summaryColumns(input.result),
            },
          }),
        );
        return { kind: 'created' as const, record: toStatementRead(row) };
      }),
    getAgentReview: async (userId, id) => {
      const row = await this.prisma.bankStatementRead.findFirst({ where: { id, ...statementOwnedBy(userId) } });
      return row ? toStatementRead(row) : null;
    },
    listAgentReviews: async (userId, at, limit) =>
      (await this.prisma.bankStatementRead.findMany({ where: { ...statementOwnedBy(userId), status: { in: ['DONE', 'REVIEW'] }, expiresAt: { gt: at } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toStatementRead),
    markAgentReviewOpened: async (userId, id, at) => {
      await this.prisma.bankStatementRead.updateMany({ where: { id, ...statementOwnedBy(userId), openedAt: null }, data: { openedAt: at } });
    },
    listAgentPushDue: async (createdBefore, at, limit) =>
      (
        await this.prisma.bankStatementRead.findMany({
          where: { source: 'agent', status: { in: ['DONE', 'REVIEW'] }, openedAt: null, pushedAt: null, createdAt: { lte: createdBefore }, expiresAt: { gt: at }, uploadedByUserId: { not: null } },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toStatementRead),
    claimAgentPush: async (id, at) => (await this.prisma.bankStatementRead.updateMany({ where: { id, source: 'agent', openedAt: null, pushedAt: null }, data: { pushedAt: at } })).count === 1,
    releaseAgentPush: async (id) => {
      await this.prisma.bankStatementRead.updateMany({ where: { id, source: 'agent' }, data: { pushedAt: null } });
    },
    get: async (organizationId, id) => {
      const row = await this.prisma.bankStatementRead.findFirst({ where: { id, organizationId, ...statementOwnedBy() } });
      return row ? toStatementRead(row) : null;
    },
    claim: async (id, at, leaseMs) => {
      const claimed = await this.prisma.bankStatementRead.updateManyAndReturn({
        where: { id, status: 'PENDING', OR: [{ leaseUntil: null }, { leaseUntil: { lte: at } }] },
        data: { attempts: { increment: 1 }, leaseUntil: new Date(at.getTime() + leaseMs), version: { increment: 1 }, updatedAt: at },
      });
      const row = claimed[0];
      if (!row) {
        const current = await this.prisma.bankStatementRead.findUnique({ where: { id }, select: { status: true } });
        return current?.status === 'PENDING' ? { kind: 'busy' } : { kind: 'none' };
      }
      // The give-up clock starts at the window's first claim.
      if (row.firstClaimedAt === null) await this.prisma.bankStatementRead.updateMany({ where: { id, firstClaimedAt: null }, data: { firstClaimedAt: at } });
      return { kind: 'claimed', record: toStatementRead({ ...row, firstClaimedAt: row.firstClaimedAt ?? at }) };
    },
    saveWindow: async (id, version, input, at) => {
      const row = await this.prisma.bankStatementRead.findUnique({ where: { id }, select: { windows: true, version: true, status: true } });
      if (!row || row.version !== version || row.status !== 'PENDING') return 'stale';
      const windows = [...(row.windows as unknown as StatementWindowRecord[]), input.window];
      const { count } = await this.prisma.bankStatementRead.updateMany({
        where: { id, version, status: 'PENDING' },
        data: {
          windows: windows as unknown as Prisma.InputJsonValue, pagesDone: input.pagesDone, pagesTotal: input.pagesTotal,
          attempts: 0, leaseUntil: null, firstClaimedAt: null, version: { increment: 1 }, updatedAt: at,
        },
      });
      return count === 1 ? 'saved' : 'stale';
    },
    finish: async (id, version, outcome, at) => {
      const { count } = await this.prisma.bankStatementRead.updateMany({
        where: { id, version, status: 'PENDING' },
        data: {
          status: outcome.status,
          result: outcome.status === 'DONE' ? (outcome.result as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          failReason: outcome.status === 'FAILED' ? outcome.failReason : null,
          windows: [], leaseUntil: null, version: { increment: 1 }, updatedAt: at,
          ...(outcome.status === 'DONE'
            ? { pagesDone: outcome.pagesDone, pagesTotal: outcome.pagesTotal, paymentAccountId: outcome.paymentAccountId ?? null, aiSuggestions: outcome.aiSuggestions ? (outcome.aiSuggestions as unknown as Prisma.InputJsonValue) : Prisma.DbNull, ...summaryColumns(outcome.result) }
            : {}),
        },
      });
      return count === 1 ? 'saved' : 'stale';
    },
    setPaymentAccount: async (organizationId, id, paymentAccountId, at) => {
      const { count } = await translate(() => this.prisma.bankStatementRead.updateMany({ where: { id, organizationId, ...statementOwnedBy() }, data: { paymentAccountId, updatedAt: at } }));
      if (count === 0) return null;
      const row = await this.prisma.bankStatementRead.findFirst({ where: { id, organizationId } });
      return row ? toStatementRead(row) : null;
    },
    release: async (id) => {
      await this.prisma.bankStatementRead.updateMany({ where: { id }, data: { leaseUntil: null } });
    },
    listPendingForSweep: async (at, limit) =>
      (
        await this.prisma.bankStatementRead.findMany({
          where: { status: 'PENDING', OR: [{ leaseUntil: null }, { leaseUntil: { lte: at } }] },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          take: limit,
        })
      ).map(toStatementRead),
    listFor: async (organizationId, limit) =>
      (await this.prisma.bankStatementRead.findMany({ where: { organizationId, ...statementOwnedBy() }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit })).map(toStatementRead),
    scheduleReads: async (organizationId) =>
      (
        await this.prisma.bankStatementRead.findMany({
          where: { organizationId, ...statementOwnedBy(), paymentAccountId: { not: null }, status: { in: ['DONE', 'REVIEW', 'CONFIRMED'] } },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: SCHEDULE_READS_LIMIT,
          select: { id: true, paymentAccountId: true, status: true, createdAt: true, periodTo: true },
        })
      ).map((r) => ({ id: r.id, paymentAccountId: r.paymentAccountId!, status: r.status as StatementScheduleReadRecord['status'], createdAt: r.createdAt, periodTo: r.periodTo ? r.periodTo.toISOString().slice(0, 10) : null })),
    listExpired: async (at, limit) =>
      (await this.prisma.bankStatementRead.findMany({ where: { expiresAt: { lte: at }, OR: [{ status: { not: 'CONFIRMED' } }, { source: 'agent' }] }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: limit })).map(toStatementRead),
    remove: async (organizationId, id, agentOf) => {
      const row = await this.prisma.bankStatementRead.findFirst({ where: { id, organizationId, ...statementOwnedBy(agentOf) } });
      if (!row) return null;
      const { count } = await this.prisma.bankStatementRead.deleteMany({ where: { id, organizationId } });
      return count === 1 ? toStatementRead(row) : null;
    },
  };

  /** MUT-358 (ADR-160): three queries whatever the number of profiles (brief §2.3). */
  readonly billing: BillingRepository = {
    // MUT-731: set by the constructor (field initializers run before it).
    starterPlan: false,
    pilotEnd: false,
    malafatPays: false,
    paidBusinessCaps: false,
    paidHardCaps: false,
    overCapGiftOf: async (userId) => {
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { overCapGiftUsedAt: true, overCapGiftMeter: true, overCapGiftMonth: true } });
      if (!row) return null;
      const meter = row.overCapGiftMeter === 'DOCUMENTS' || row.overCapGiftMeter === 'SCANS' ? row.overCapGiftMeter : null;
      return { usedAt: row.overCapGiftUsedAt, meter, month: row.overCapGiftMonth };
    },
    claimOverCapGift: ({ userId, meter, month, at, audit }) =>
      this.prisma.$transaction(async (tx) => {
        // One gift per account, ever: the conditional update decides between two tabs.
        const { count } = await tx.user.updateMany({ where: { id: userId, overCapGiftUsedAt: null }, data: { overCapGiftUsedAt: at, overCapGiftMeter: meter, overCapGiftMonth: month } });
        if (count === 0) return false;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return true;
      }),
    factsFor: async ({ ownerUserIds, organizationIds }) => {
      const owners = [...ownerUserIds];
      const orgs = [...organizationIds];
      const [subscriptions, grants, people, lines] = await Promise.all([
        this.prisma.billingSubscription.findMany({
          where: { OR: [{ billingAccount: { userId: { in: owners } } }, { organizationId: { in: orgs } }] },
          include: { billingAccount: { select: { userId: true } } },
        }),
        this.prisma.entitlementGrant.findMany({ where: { OR: [{ userId: { in: owners } }, { organizationId: { in: orgs } }] } }),
        this.prisma.user.findMany({ where: { id: { in: owners } }, select: { id: true, trialStartedAt: true, starterChosenAt: true, activeBusinessIds: true } }),
        this.organizationLines && orgs.length > 0 ? this.organizationLines(orgs) : null,
      ]);
      return {
        subscriptions: subscriptions.map(({ billingAccount, ...sub }) => ({ ...sub, userId: billingAccount.userId })),
        grants,
        trialStarts: new Map(people.map((p) => [p.id, p.trialStartedAt] as const)),
        starterChosen: new Map(people.map((p) => [p.id, p.starterChosenAt] as const)),
        activeBusinesses: new Map(people.map((p) => [p.id, [...p.activeBusinessIds]] as const)),
        ...(lines ? { lines } : {}),
      };
    },
    ownedBusinessesOf: async (ownerUserIds) => {
      if (ownerUserIds.length === 0) return [];
      const rows = await this.prisma.organization.findMany({
        where: { ownerUserId: { in: [...ownerUserIds] }, personalOwnerUserId: null },
        select: { id: true, ownerUserId: true, personalOwnerUserId: true, billedSeparatelyAt: true, integrations: { where: { provider: 'MALAFAT', status: 'CONNECTED' }, select: { id: true } } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
      return rows.map((o) => ({ organization: { id: o.id, ownerUserId: o.ownerUserId, personalOwnerUserId: o.personalOwnerUserId, billedSeparatelyAt: o.billedSeparatelyAt }, ownerUserId: o.ownerUserId!, malafatConnected: o.integrations.length > 0 }));
    },
    chooseStarter: (userId, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.user.updateMany({ where: { id: userId }, data: { starterChosenAt: at } });
        if (count === 0) return false;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return true;
      }),
    setActiveBusinesses: (userId, organizationIds, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.user.updateMany({ where: { id: userId }, data: { activeBusinessIds: { set: [...organizationIds] } } });
        if (count === 0) return false;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
        return true;
      }),
    recordPilotEndNotice: async (input) => {
      const key = { userId: input.userId, grantId: input.grantId, stage: input.stage, channel: input.channel };
      const read = async () => this.prisma.pilotEndNotice.findUnique({ where: { userId_grantId_stage_channel: key } });
      // Replace an outcome that isn't final; a `sent` row is never touched (the WHERE).
      const { count } = await this.prisma.pilotEndNotice.updateMany({ where: { ...key, outcome: { not: 'sent' } }, data: { outcome: input.outcome, reason: input.reason, at: input.at } });
      if (count > 0) return { notice: toPilotEndNotice((await read())!), changed: true };
      const existing = await read();
      if (existing) return { notice: toPilotEndNotice(existing), changed: false };
      try {
        return { notice: toPilotEndNotice(await this.prisma.pilotEndNotice.create({ data: { id: input.id, ...key, outcome: input.outcome, reason: input.reason, at: input.at } })), changed: true };
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') throw new ForeignKeyViolation('pilot_end_notices.userId/grantId');
        // Two runs inserting one key at once: the loser reads the winner's row.
        if (isUniqueViolation(err)) return { notice: toPilotEndNotice((await read())!), changed: false };
        throw err;
      }
    },
    pilotEndNoticesOf: async (userIds) =>
      userIds.length === 0
        ? []
        : (await this.prisma.pilotEndNotice.findMany({ where: { userId: { in: [...userIds] } }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })).map(toPilotEndNotice),
    pilotRecapCounts: async ({ organizationIds, from, to }) => {
      if (organizationIds.length === 0) return { ...NO_RECAP_COUNTS };
      const organizationId = { in: [...organizationIds] };
      const created = { gte: from, lte: to };
      const quick = ['siri', 'widget', 'quick_action', 'share'];
      const liveReceipt = { deletedAt: null, createdAt: { lte: to } };
      const documents = { organizationId, issuedAt: created, originalId: null, docType: { in: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT'] as IssuedDocType[] } };
      const capturedPayment = { origin: 'CAPTURE' as const, status: 'POSTED' as const };
      const [receipts, aiReads, allocationApi, supplierAllocation, documentCount, bareExpenses, bareExpenseQuick, receiptExpenseQuick, barePayments, barePaymentQuick, matches, conversions, statements, statementLinks, shareLinks] = await Promise.all([
        // Row 1 counts the expense or bill a receipt is filed to, once: the rows are read (a window's worth) and deduplicated here.
        this.prisma.expenseReceipt.findMany({ where: { organizationId, deletedAt: null, filingStatus: 'FILED', createdAt: created }, select: { expenseId: true, billId: true } }),
        this.prisma.expenseReceipt.count({ where: { organizationId, deletedAt: null, filingStatus: 'FILED', createdAt: created, aiReadStatus: 'DONE' } }),
        this.prisma.issuedDocument.count({ where: { ...documents, allocationSource: 'API' } }),
        this.prisma.expense.count({ where: { organizationId, deletedAt: null, createdAt: created, allocationNumber: { not: null } } }),
        this.prisma.issuedDocument.count({ where: documents }),
        this.prisma.expense.count({ where: { organizationId, deletedAt: null, createdAt: created, receipts: { none: liveReceipt } } }),
        this.prisma.expense.count({ where: { organizationId, deletedAt: null, createdAt: created, receipts: { none: liveReceipt }, captureSource: { in: quick } } }),
        this.prisma.expense.count({ where: { organizationId, deletedAt: null, createdAt: created, receipts: { some: liveReceipt }, captureSource: { in: quick } } }),
        this.prisma.payment.count({ where: { organizationId, ...capturedPayment, createdAt: created, allocations: { none: { releasedAt: null } } } }),
        this.prisma.payment.count({ where: { organizationId, ...capturedPayment, createdAt: created, allocations: { none: { releasedAt: null } }, captureSource: { in: quick } } }),
        this.prisma.paymentAllocation.count({ where: { organizationId, releasedAt: null, createdAt: created, payment: capturedPayment } }),
        this.prisma.conversion.count({ where: { organizationId, deletedAt: null, createdAt: created } }),
        this.prisma.bankStatementRead.count({ where: { organizationId, ...statementOwnedBy(), status: 'DONE', createdAt: created } }),
        this.prisma.statementLink.count({ where: { organizationId, createdAt: created } }),
        this.prisma.shareLink.count({ where: { organizationId, createdAt: created } }),
      ]);
      const owners = new Set(receipts.map((r) => (r.expenseId ? `e:${r.expenseId}` : r.billId ? `b:${r.billId}` : null)).filter((k): k is string => k !== null));
      return {
        receipts: owners.size,
        ai_reads: aiReads,
        allocation_api: allocationApi,
        supplier_allocation: supplierAllocation,
        documents: documentCount,
        entries: bareExpenses + barePayments,
        quick_capture: bareExpenseQuick + receiptExpenseQuick + barePaymentQuick,
        payment_matches: matches,
        conversions,
        statements_read: statements,
        links_sent: statementLinks + shareLinks,
      };
    },
    hasLivePilot: async (userId, at) =>
      (await this.prisma.entitlementGrant.count({ where: { userId, cohort: { not: null }, tier: { not: 'ACCOUNTANT' }, revokedAt: null, expiresAt: { gt: at } }, take: 1 })) > 0,
    pilotDocumentsAllowanceOf: async (userId, at) =>
      (await this.prisma.entitlementGrant.aggregate({ _max: { documentsPerMonth: true }, where: { userId, cohort: { not: null }, revokedAt: null, expiresAt: { gt: at } } }))._max.documentsPerMonth,
    pilotWelcomeSeenOf: async (userId) => (await this.prisma.user.findUnique({ where: { id: userId }, select: { pilotWelcomeSeenAt: true } }))?.pilotWelcomeSeenAt ?? null,
    pilotDroppedSeenOf: async (userId) => (await this.prisma.user.findUnique({ where: { id: userId }, select: { pilotDroppedSeenAt: true } }))?.pilotDroppedSeenAt ?? null,
    markPilotDroppedSeen: async (userId, at, notBefore) => {
      // Conditional on the row, so two devices at once: exactly one changes it.
      const { count } = await this.prisma.user.updateMany({ where: { id: userId, OR: [{ pilotDroppedSeenAt: null }, { pilotDroppedSeenAt: { lt: notBefore } }] }, data: { pilotDroppedSeenAt: at } });
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { pilotDroppedSeenAt: true } });
      return row?.pilotDroppedSeenAt ? { seenAt: row.pilotDroppedSeenAt, changed: count > 0 } : null;
    },
    pilotWatchConsentOf: async (userId) => (await this.prisma.user.findUnique({ where: { id: userId }, select: { pilotWatchConsentAt: true } }))?.pilotWatchConsentAt ?? null,
    markPilotWatchConsent: async (userId, at) => {
      // Conditional, like the Welcome: the first yes is the one kept.
      await this.prisma.user.updateMany({ where: { id: userId, pilotWatchConsentAt: null }, data: { pilotWatchConsentAt: at } });
      return (await this.prisma.user.findUnique({ where: { id: userId }, select: { pilotWatchConsentAt: true } }))?.pilotWatchConsentAt ?? null;
    },
    markPilotWelcomeSeen: async (userId, at) => {
      // Conditional: two tabs closing it at once keep the first instant.
      await this.prisma.user.updateMany({ where: { id: userId, pilotWelcomeSeenAt: null }, data: { pilotWelcomeSeenAt: at } });
      return (await this.prisma.user.findUnique({ where: { id: userId }, select: { pilotWelcomeSeenAt: true } }))?.pilotWelcomeSeenAt ?? null;
    },
    paidTrialOf: async (userId) => {
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { paidTrialOfferedAt: true, paidTrialUsedAt: true } });
      return row ? { offeredAt: row.paidTrialOfferedAt, usedAt: row.paidTrialUsedAt } : null;
    },
    markPaidTrialOffered: async (userId, at) => {
      await this.prisma.user.updateMany({ where: { id: userId, paidTrialOfferedAt: null }, data: { paidTrialOfferedAt: at } });
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { paidTrialOfferedAt: true, paidTrialUsedAt: true } });
      return row ? { offeredAt: row.paidTrialOfferedAt, usedAt: row.paidTrialUsedAt } : null;
    },
    markPaidTrialUsed: async (userId, at) => {
      await this.prisma.user.updateMany({ where: { id: userId, paidTrialUsedAt: null }, data: { paidTrialUsedAt: at } });
      const row = await this.prisma.user.findUnique({ where: { id: userId }, select: { paidTrialOfferedAt: true, paidTrialUsedAt: true } });
      return row ? { offeredAt: row.paidTrialOfferedAt, usedAt: row.paidTrialUsedAt } : null;
    },
    setTrialStart: async (userId, at) => {
      const { count } = await this.prisma.user.updateMany({ where: { id: userId }, data: { trialStartedAt: at } });
      return count === 0 ? null : { trialStartedAt: at };
    },
    trialMailCandidates: async ({ startedAfter, startedUpTo }) => {
      const people = await this.prisma.user.findMany({
        // MUT-333 (R16): a closing account gets no trial reminders.
        where: { status: 'ACTIVE', deleteAfter: null, trialStartedAt: { gt: startedAfter, lte: startedUpTo } },
        select: { id: true, email: true, locale: true, trialStartedAt: true },
        orderBy: [{ trialStartedAt: 'asc' }, { id: 'asc' }],
      });
      return people.map((p) => ({ userId: p.id, email: p.email, locale: p.locale as UserLocale, trialStartedAt: p.trialStartedAt! }));
    },
    accountantTrialCandidates: async ({ endsAfter, endsUpTo }) => {
      const grants = await this.prisma.entitlementGrant.findMany({
        where: { givenByUserId: { not: null }, cohort: null, revokedAt: null, userId: { not: null }, expiresAt: { gt: endsAfter, lte: endsUpTo }, user: { is: { status: 'ACTIVE', deleteAfter: null } } },
        include: { user: { select: { id: true, email: true, locale: true } } },
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
      });
      return grants.map(({ user, ...grant }) => ({ userId: user!.id, email: user!.email, locale: user!.locale as UserLocale, grant }));
    },
    pilotEndCandidates: async ({ endsAfter, endsUpTo }) => {
      const ending = await this.prisma.entitlementGrant.findMany({
        where: { cohort: { not: null }, tier: { not: 'ACCOUNTANT' }, userId: { not: null }, expiresAt: { gt: endsAfter, lte: endsUpTo }, user: { is: { status: 'ACTIVE', deleteAfter: null } } },
        select: { userId: true },
        distinct: ['userId'],
      });
      if (ending.length === 0) return [];
      const people = await this.prisma.user.findMany({
        where: { id: { in: ending.map((g) => g.userId!) } },
        select: { id: true, email: true, locale: true, displayName: true, entitlementGrants: { where: { cohort: { not: null }, tier: { not: 'ACCOUNTANT' } }, orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }] } },
      });
      return people
        .map((p) => ({ userId: p.id, email: p.email, locale: p.locale as UserLocale, displayName: p.displayName, grants: p.entitlementGrants }))
        .sort((a, b) => (a.grants[0]?.expiresAt?.getTime() ?? 0) - (b.grants[0]?.expiresAt?.getTime() ?? 0) || a.userId.localeCompare(b.userId));
    },
    offerRenewalCandidates: async ({ endsAfter, endsUpTo }) => {
      const subs = await this.prisma.billingSubscription.findMany({
        where: {
          offerId: { not: null },
          status: 'active',
          cancelAtPeriodEnd: false,
          currentPeriodEnd: { gt: endsAfter, lte: endsUpTo },
          billingAccount: { user: { is: { status: 'ACTIVE', deleteAfter: null } } },
        },
        select: { stripeSubscriptionId: true, offerId: true, currentPeriodEnd: true, billingAccount: { select: { user: { select: { id: true, email: true, locale: true } } } } },
        orderBy: [{ currentPeriodEnd: 'asc' }, { stripeSubscriptionId: 'asc' }],
      });
      return subs.flatMap((s) => {
        const user = s.billingAccount.user;
        return user ? [{ stripeSubscriptionId: s.stripeSubscriptionId, offerId: s.offerId!, currentPeriodEnd: s.currentPeriodEnd, userId: user.id, email: user.email, locale: user.locale as UserLocale }] : [];
      });
    },
    cardTrialCandidates: async ({ endsAfter, endsUpTo }) => {
      const subs = await this.prisma.billingSubscription.findMany({
        where: {
          status: 'trialing',
          cancelAtPeriodEnd: false,
          currentPeriodEnd: { gt: endsAfter, lte: endsUpTo },
          billingAccount: { user: { is: { status: 'ACTIVE', deleteAfter: null } } },
        },
        select: { stripeSubscriptionId: true, tier: true, currentPeriodEnd: true, billingAccount: { select: { user: { select: { id: true, email: true, locale: true } } } } },
        orderBy: [{ currentPeriodEnd: 'asc' }, { stripeSubscriptionId: 'asc' }],
      });
      return subs.flatMap((s) => {
        const user = s.billingAccount.user;
        return user ? [{ stripeSubscriptionId: s.stripeSubscriptionId, tier: s.tier, currentPeriodEnd: s.currentPeriodEnd, userId: user.id, email: user.email, locale: user.locale as UserLocale }] : [];
      });
    },
    comebackCandidates: async ({ endedAfter, endedUpTo }) => {
      const subs = await this.prisma.billingSubscription.findMany({
        where: { status: 'canceled', endedAt: { gt: endedAfter, lte: endedUpTo }, billingAccount: { user: { is: { status: 'ACTIVE', deleteAfter: null } } } },
        select: { stripeSubscriptionId: true, endedAt: true, tier: true, billingAccount: { select: { currency: true, user: { select: { id: true, email: true, locale: true } } } } },
        orderBy: [{ endedAt: 'asc' }, { stripeSubscriptionId: 'asc' }],
      });
      return subs.flatMap((s) => {
        const user = s.billingAccount.user;
        return user && s.endedAt
          ? [{ stripeSubscriptionId: s.stripeSubscriptionId, endedAt: s.endedAt, tier: s.tier, currency: s.billingAccount.currency as 'ILS' | 'USD', userId: user.id, email: user.email, locale: user.locale as UserLocale }]
          : [];
      });
    },
    monthlySummaryCandidates: async ({ trialStartedAfter, now, after, limit, everyone }) => {
      const people = await this.prisma.user.findMany({
        where: {
          status: 'ACTIVE',
          deleteAfter: null,
          ...(after ? { id: { gt: after } } : {}),
          // MUT-731 (Q8): with Starter on, anyone may be covered (Starter needs only an owned profile).
          ...(everyone ? {} : { OR: [
            { billingAccount: { is: { subscriptions: { some: { tier: { not: 'ACCOUNTANT' }, status: { in: ['active', 'trialing', 'past_due'] } } } } } },
            { trialStartedAt: { gt: trialStartedAfter } },
            { entitlementGrants: { some: { tier: { not: 'ACCOUNTANT' }, revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] } } },
            { memberships: { some: { role: 'OWNER', organization: { integrations: { some: { provider: 'MALAFAT', status: 'CONNECTED' } } } } } },
          ] }),
        },
        select: { id: true, email: true, locale: true, monthlySummaryMail: true },
        orderBy: { id: 'asc' },
        take: limit,
      });
      return people.map((p) => ({ userId: p.id, email: p.email, locale: p.locale as UserLocale, choice: monthlySummaryChoiceOf(p.monthlySummaryMail) }));
    },
    pastDueCandidates: async () => {
      const subs = await this.prisma.billingSubscription.findMany({
        where: { status: 'past_due', billingAccount: { user: { is: { status: 'ACTIVE', deleteAfter: null } } } },
        select: { stripeSubscriptionId: true, tier: true, billingAccount: { select: { user: { select: { id: true, email: true, locale: true } } } } },
        orderBy: [{ currentPeriodEnd: 'asc' }, { stripeSubscriptionId: 'asc' }],
      });
      return subs.flatMap((s) => {
        const user = s.billingAccount.user;
        return user ? [{ stripeSubscriptionId: s.stripeSubscriptionId, tier: s.tier, userId: user.id, email: user.email, locale: user.locale as UserLocale }] : [];
      });
    },
    createGrant: (input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          return createGrantTx(tx, input);
        }),
      ),
    replaceGrant: (revokeId, input) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // Only a live grant is replaced; of two changes racing, the second finds it revoked and writes nothing.
          const { count } = await tx.entitlementGrant.updateMany({
            where: { id: revokeId, revokedAt: null, givenByUserId: input.givenByUserId, OR: [{ expiresAt: null }, { expiresAt: { gt: input.at } }] },
            data: { revokedAt: input.at },
          });
          if (count === 0) return { kind: 'gone' as const };
          return { kind: 'replaced' as const, grant: await createGrantTx(tx, input) };
        }),
      ),
    grantsOfUsers: (userIds) => (userIds.length === 0 ? Promise.resolve([]) : this.prisma.entitlementGrant.findMany({ where: { userId: { in: [...userIds] } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })),
    revokeGrant: (id, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        // Only an unrevoked grant changes; two revokes racing write one revokedAt and one audit row.
        const { count } = await tx.entitlementGrant.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: at } });
        const grant = await tx.entitlementGrant.findUnique({ where: { id } });
        if (!grant) return null;
        if (count > 0 && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return { grant, revoked: count > 0 };
      }),
    getGrant: (id) => this.prisma.entitlementGrant.findUnique({ where: { id } }),
    setGrantAllowance: (id, documentsPerMonth, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.entitlementGrant.updateMany({ where: { id, revokedAt: null, cohort: { not: null } }, data: { documentsPerMonth } });
        if (count === 0) return null;
        if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return tx.entitlementGrant.findUnique({ where: { id } });
      }),
    setGrantEnd: (id, { from, to }, at, audit) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.entitlementGrant.updateMany({ where: { id, revokedAt: null, expiresAt: from }, data: { expiresAt: to } });
        if (count > 0 && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
        return count > 0;
      }),
    listGrants: ({ userId, organizationId, activeAt }) =>
      this.prisma.entitlementGrant.findMany({
        where: {
          ...(userId !== undefined ? { userId } : {}),
          ...(organizationId !== undefined ? { organizationId } : {}),
          ...(activeAt ? { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: activeAt } }] } : {}),
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
    linkAccount: async (input) => {
      const attempt = () =>
        translate(() =>
          this.prisma.$transaction(async (tx) => {
            // Lock the customer's row (if any), then the person's — saveAccount's order, so the two never deadlock — so two
            // links can't both pass the checks below and a concurrent Stripe sync can't write back a stale userId.
            await tx.$queryRaw`SELECT id FROM billing_accounts WHERE "stripeCustomerId" = ${input.stripeCustomerId} FOR UPDATE`;
            await tx.$queryRaw`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE`;
            const existing = await tx.billingAccount.findUnique({ where: { stripeCustomerId: input.stripeCustomerId } });
            if (existing?.userId === input.userId) return { account: existing, linked: false };
            if (existing?.userId) throw new StateConflict('billing_account', 'CUSTOMER_LINKED_ELSEWHERE');
            if (await tx.billingAccount.findUnique({ where: { userId: input.userId } })) throw new StateConflict('billing_account', 'USER_HAS_ANOTHER_ACCOUNT');
            if (!existing && !input.currency) throw new StateConflict('billing_account', 'CURRENCY_REQUIRED');
            const account = existing
              ? await tx.billingAccount.update({ where: { id: existing.id }, data: { userId: input.userId, updatedAt: input.at } })
              : await tx.billingAccount.create({
                  data: { stripeCustomerId: input.stripeCustomerId, userId: input.userId, currency: input.currency!, createdAt: input.at, updatedAt: input.at },
                });
            if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, input.at) });
            return { account, linked: true };
          }),
        );
      try {
        return await attempt();
      } catch (err) {
        // A Stripe sync creating the same new customer at the same moment: read again and decide on what it wrote.
        if (err instanceof UniqueViolation) return attempt();
        throw err;
      }
    },
    getSubscription: (stripeSubscriptionId) => this.prisma.billingSubscription.findUnique({ where: { stripeSubscriptionId } }),
    getAccount: (stripeCustomerId) => this.prisma.billingAccount.findUnique({ where: { stripeCustomerId } }),
    listAccounts: ({ linked }) =>
      this.prisma.billingAccount.findMany({
        where: linked === undefined ? {} : { userId: linked ? { not: null } : null },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    summaryOf: async (userId) => {
      const [found, person] = await Promise.all([
        this.prisma.billingAccount.findUnique({ where: { userId }, include: { subscriptions: { orderBy: [{ currentPeriodEnd: 'desc' }, { id: 'asc' }] } } }),
        this.prisma.user.findUnique({ where: { id: userId }, select: { trialStartedAt: true } }),
      ]);
      const trialStartedAt = person?.trialStartedAt ?? null;
      if (!found) return { account: null, subscriptions: [], trialStartedAt };
      const { subscriptions, ...account } = found;
      return { account, subscriptions, trialStartedAt };
    },
    saveAccount: async (input) => {
      const attempt = () =>
        translate(() =>
          this.prisma.$transaction(async (tx) => {
            // Customer row, then person row, the same order as linkAccount: a concurrent link or sync waits here and
            // then reads what the other one wrote, so nothing is decided (or written back) from a stale read.
            await tx.$queryRaw`SELECT id FROM billing_accounts WHERE "stripeCustomerId" = ${input.stripeCustomerId} FOR UPDATE`;
            const existing = await tx.billingAccount.findUnique({ where: { stripeCustomerId: input.stripeCustomerId } });
            if (!existing && input.onlyIfExists) throw new StateConflict('billing_account', 'GONE');
            let userId = existing?.userId ?? null;
            let conflict: SaveBillingAccountConflict | null = null;
            if (input.userId !== null && input.userId !== userId) {
              const person = UUID_RE.test(input.userId) ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${input.userId}::uuid FOR NO KEY UPDATE` : [];
              if (userId !== null) conflict = 'CUSTOMER_LINKED_ELSEWHERE';
              else if (person.length === 0) conflict = 'UNKNOWN_USER';
              else if (await tx.billingAccount.findUnique({ where: { userId: input.userId }, select: { id: true } })) conflict = 'USER_HAS_ANOTHER_ACCOUNT';
              else userId = input.userId;
            }
            const linked = userId !== null && userId !== (existing?.userId ?? null);
            // userId is written only when this call links: never copied back from what it read (D5: never unlink).
            const currency = input.currency ?? existing?.currency ?? null;
            if (currency === null) throw new StateConflict('billing_account', 'CURRENCY_REQUIRED');
            const data = { country: input.country ?? existing?.country ?? null, currency, updatedAt: input.at, ...(linked ? { userId } : {}) };
            const account = existing
              ? await tx.billingAccount.update({ where: { id: existing.id }, data })
              : await tx.billingAccount.create({ data: { ...data, userId, stripeCustomerId: input.stripeCustomerId, createdAt: input.at } });
            if (linked && input.linkAudit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.linkAudit, input.at) });
            return { account, linked, conflict };
          }),
        );
      try {
        return await attempt();
      } catch (err) {
        // Two first sightings of a new customer (checkout and subscription events arrive together): the loser reads again.
        if (err instanceof UniqueViolation) return attempt();
        throw err;
      }
    },
    saveSubscription: async (input) => {
      const { stripeCustomerId, at, audit, ...given } = input;
      const fields = { ...given, offerId: given.offerId ?? null, pausedFrom: given.pausedFrom ?? null, pauseResumesAt: given.pauseResumesAt ?? null, endedAt: given.endedAt ?? null, endedReason: given.endedReason?.slice(0, 32) ?? null, trialEnd: given.trialEnd ?? null };
      const attempt = () =>
        translate(() =>
          this.prisma.$transaction(async (tx) => {
            const account = await tx.billingAccount.findUnique({ where: { stripeCustomerId }, select: { id: true } });
            if (!account) throw new ForeignKeyViolation('billing_subscriptions.billingAccountId');
            // Serialize two reads of the same subscription: the compare below must see the row the other one wrote.
            await tx.$queryRaw`SELECT id FROM billing_subscriptions WHERE "stripeSubscriptionId" = ${fields.stripeSubscriptionId} FOR UPDATE`;
            const before = await tx.billingSubscription.findUnique({ where: { stripeSubscriptionId: fields.stripeSubscriptionId } });
            if (before && before.stripeUpdatedAt > fields.stripeUpdatedAt) return { subscription: before, outcome: 'stale' as const };
            const data = { ...fields, billingAccountId: account.id, updatedAt: at };
            const subscription = before
              ? await tx.billingSubscription.update({ where: { id: before.id }, data })
              : await tx.billingSubscription.create({ data: { ...data, createdAt: at } });
            const changed = before === null || subscriptionChanged(before, subscription);
            const rows = changed ? subscriptionChangeAudit(before, subscription, audit) : [];
            if (rows.length > 0) await tx.auditEvent.createMany({ data: auditRows(rows, at) });
            return { subscription, outcome: before === null ? ('created' as const) : changed ? ('changed' as const) : ('unchanged' as const) };
          }),
        );
      try {
        return await attempt();
      } catch (err) {
        // Two first reads of a new subscription race on the unique id: the loser runs again and compares.
        if (err instanceof UniqueViolation) return attempt();
        throw err;
      }
    },
    beginStripeEvent: async ({ id, type, at }) => {
      await this.prisma.stripeEvent.createMany({ data: [{ id, type, receivedAt: at }], skipDuplicates: true });
      const row = await this.prisma.stripeEvent.findUnique({ where: { id }, select: { processedAt: true } });
      return { alreadyProcessed: row?.processedAt != null };
    },
    finishStripeEvent: async (id, outcome) => {
      await this.prisma.stripeEvent.updateMany({
        where: { id },
        data: 'processedAt' in outcome ? { processedAt: outcome.processedAt, error: null } : { error: outcome.error.slice(0, STRIPE_EVENT_ERROR_MAX) },
      });
    },
    pruneStripeEvents: async (before) => (await this.prisma.stripeEvent.deleteMany({ where: { receivedAt: { lt: before } } })).count,
    retentionEventsOf: async (userId) => this.prisma.billingRetentionEvent.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
    planChangesOf: async (userId) => (await this.prisma.billingPlanChange.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })).map(toPlanChange),
    recordPlanChange: async (input) => {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const { at, audit, ...fields } = input;
          const row = await tx.billingPlanChange.create({ data: { ...fields, createdAt: at, updatedAt: at } });
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
          return toPlanChange(row);
        });
      } catch (err) {
        if (isUniqueViolation(err)) throw new StateConflict('billing_plan_change', 'SCHEDULED');
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003') throw new ForeignKeyViolation('billing_plan_changes.userId');
        throw err;
      }
    },
    settlePlanChange: (id, state, at, options = {}) =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.billingPlanChange.updateMany({ where: { id, state: { in: ['SCHEDULED', 'PENDING'] } }, data: { state, updatedAt: at } });
        if (count === 0) return null;
        const row = await tx.billingPlanChange.findUniqueOrThrow({ where: { id } });
        if (options.clearStarterChoice) await tx.user.updateMany({ where: { id: row.userId }, data: { starterChosenAt: null } });
        if (options.audit && options.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(options.audit, at) });
        return toPlanChange(row);
      }),
    claimRetentionEvent: async (input) => {
      const { at, noPauseSince, ...fields } = input;
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx) => {
            if (fields.kind === 'PAUSE' && noPauseSince) {
              // R6: two tabs pausing at once queue here; the second sees the first's claim and is refused.
              await tx.$queryRaw`SELECT id FROM users WHERE id = ${fields.userId}::uuid FOR UPDATE`;
              const pauses = await tx.billingRetentionEvent.findMany({ where: { userId: fields.userId, kind: 'PAUSE', startsAt: { gt: noPauseSince } } });
              if (pauses.some((event) => pauseCounts(event, noPauseSince))) throw new StateConflict('billing_retention_event', 'TAKEN');
            }
            return tx.billingRetentionEvent.create({ data: { ...fields, createdAt: at } });
          }),
        );
      } catch (err) {
        // The one-stay-offer-per-person index (rule 2), and MUT-534's one-come-back-stage-per-person: never claimed twice.
        if (err instanceof UniqueViolation) throw new StateConflict('billing_retention_event', 'TAKEN');
        throw err;
      }
    },
    releaseRetentionEvent: async (id) => (await this.prisma.billingRetentionEvent.deleteMany({ where: { id } })).count > 0,
    endRetentionEventEarly: async (id, at) => {
      const { count } = await this.prisma.billingRetentionEvent.updateMany({ where: { id }, data: { endedEarlyAt: at } });
      return count > 0 ? this.prisma.billingRetentionEvent.findUnique({ where: { id } }) : null;
    },
  };

  /**
   * MUT-359 (D2). Count then insert, without a database lock: the mailer serializes its claims, and production runs
   * one instance (TD-017). A concurrent claim of the same key loses on the unique keyDigest and is a duplicate.
   */
  // MUT-367 (ADR-178): the operator's signup review queue.
  readonly accountPurge: AccountPurgeRepository = {
    listDue: async (at, limit) => {
      const rows = await this.prisma.user.findMany({
        where: { deleteAfter: { lte: at }, closeRequestedAt: { lte: new Date(at.getTime() - GRACE_MS) } },
        orderBy: [{ purgeLastTriedAt: { sort: 'asc', nulls: 'first' } }, { deleteAfter: 'asc' }, { id: 'asc' }],
        take: limit,
      });
      return rows.map(toUser).filter((u) => isDueForPurge(u.closure, at));
    },
    countClosing: async (at) => {
      const [closing, due] = await Promise.all([
        this.prisma.user.count({ where: { deleteAfter: { not: null } } }),
        this.prisma.user.count({ where: { deleteAfter: { lte: at }, closeRequestedAt: { lte: new Date(at.getTime() - GRACE_MS) } } }),
      ]);
      return { closing, due };
    },
    // R1: the same row lock requestClosure and cancelClosure take, so a claim and a cancel can never both win.
    claim: (userId, at) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
        if (!locked) return null;
        const person = toUser(await tx.user.findUniqueOrThrow({ where: { id: userId } }));
        if (!person.closure || !isDueForPurge(person.closure, at)) return null;
        return toUser(await tx.user.update({ where: { id: userId }, data: { purgeStartedAt: person.closure.purgeStartedAt ?? at, purgeLastTriedAt: at } }));
      }),
    planOf: async (userId, at = new Date()) => {
      const person = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
      if (!person) return null;
      const [decision, accounts] = await Promise.all([purgeDecisionIn(this.prisma, userId), this.prisma.billingAccount.findMany({ where: { userId }, select: { stripeCustomerId: true } })]);
      const suite = await this.prisma.$transaction((tx) => suiteClosureOf(tx, userId, at, decision.deleteProfileIds));
      return {
        userId,
        ...decision,
        stripeCustomerIds: [...accounts.map((a) => a.stripeCustomerId), ...(suite?.stripeCustomerIds ?? [])],
        // Nothing is charged while the engine is off, so nothing waits on it then.
        billingWaits: this.billingEngine !== null && suite?.waits === true,
        sharedBillingAccountIds: suite?.shared ?? [],
      };
    },
    purge: (userId, at) =>
      this.prisma.$transaction(async (tx) => {
        const [locked] = await tx.$queryRaw<Array<{ purgeStartedAt: Date | null; email: string }>>`SELECT "purgeStartedAt", email FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        if (!locked?.purgeStartedAt) return null;
        // R12: a webhook saving this person's billing account waits here, and finds it gone afterwards.
        await tx.$queryRaw`SELECT id FROM billing_accounts WHERE "userId" = ${userId}::uuid FOR UPDATE`;
        // R19: the profiles they created, in id order (removeOwner's lock), so a co-owner leaving can't race the transfer.
        await tx.$queryRaw`SELECT id FROM organizations WHERE "ownerUserId" = ${userId}::uuid OR "personalOwnerUserId" = ${userId}::uuid ORDER BY id FOR NO KEY UPDATE`;
        const decision = await purgeDecisionIn(tx, userId);
        // MUT-1281: the journal's triggers let only the purge delete or change its rows, and only in this transaction.
        await tx.$executeRaw`SELECT set_config('app.gl_purge', 'on', true)`;
        // R18: never with other people's work in it; the transaction writes nothing.
        if (decision.blockedProfileIds.length > 0) throw new StateConflict('account', 'PROFILE_HAS_MEMBERS');
        // MUT-2653 (ADR-797): the engine's records, before the user row and their Identity link go.
        if ((await closeOutSuite(tx, userId, decision.deleteProfileIds, at))?.waits && this.billingEngine) throw new StateConflict('account', 'BILLING_PAYER');
        // MUT-834: the handover's own writes (its audit is the purge's tombstone set, reason account_deleted).
        for (const { organizationId, toUserId } of decision.transfers) {
          await handOverTx(tx, { organizationId, fromUserId: userId, toUserId, at, keepFrom: false });
        }
        // D8 / MUT-324 review: every acceptance the person ever recorded goes, wherever it was written.
        await tx.auditEvent.deleteMany({ where: { action: 'user.terms_accepted', actorId: userId } });
        const deleted = decision.deleteProfileIds;
        if (deleted.length > 0) {
          await oweErasures(tx, deleted, at);
          // MUT-1738: the used step-up token ids of the profiles' integrations have no foreign key, so they go by their integration, before it.
          await tx.$executeRaw`DELETE FROM "step_up_jtis" WHERE "integrationId" IN (SELECT id FROM "integrations" WHERE "organizationId" = ANY(${deleted}::uuid[]))`;
          for (const table of PURGE_PROFILE_TABLES) await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "organizationId" = ANY($1::uuid[])`, deleted);
          await tx.organization.deleteMany({ where: { id: { in: deleted } } });
          await tx.storagePurge.createMany({ data: deleted.map((organizationId) => ({ organizationId, queuedAt: at })), skipDuplicates: true });
        }
        // D7: on every profile that survives, the person's records lose their name (SET NULL would do most of it; done
        // explicitly so the memory store and Postgres agree, and so the unkeyed receivables column is covered).
        // MUT-581: their paid invoices stay as payment truth, naming no one (no card, no payer; userId is nulled below).
        await tx.$executeRaw`UPDATE "billing_invoices" SET "cardFingerprint" = NULL, "payerCustomerId" = NULL WHERE "userId" = ${userId}::uuid`;
        // MUT-2001 (ADR-626): requests sent to the person lose their address and note (bound to them, or still by address).
        await tx.$executeRaw`UPDATE "accountant_client_requests" SET "targetEmail" = NULL, "note" = NULL WHERE "targetUserId" = ${userId}::uuid OR "targetEmail" = (SELECT email FROM users WHERE id = ${userId}::uuid)`;
        // MUT-2452: a note the person wrote on their own You goes with them; the business keeps the rest (the id is nulled below).
        await tx.$executeRaw`UPDATE "own_withdrawals" SET "note" = NULL, "noteFrom" = NULL WHERE "personUserId" = ${userId}::uuid AND "noteFrom" = 'YOU'`;
        // MUT-2257: the review desk's append-only rows let the purge (and only it) null a person's id.
        await tx.$executeRawUnsafe(`SET LOCAL mutaba3a.review_bypass = 'on'`);
        for (const column of [...Object.entries(PURGE_USER_COLUMNS).filter(([, rule]) => rule === 'anonymize').map(([c]) => c), ...PURGE_UNKEYED_USER_COLUMNS]) {
          const [table, field] = column.split('.') as [string, string];
          await tx.$executeRawUnsafe(`UPDATE "${table}" SET "${field}" = NULL WHERE "${field}" = $1::uuid`, userId);
        }
        // MUT-735 (ADR-281): the person's usage, as the payer, goes (their actorUserId elsewhere was nulled above).
        await tx.usageEvent.deleteMany({ where: { subjectKey: userSubjectKey(userId) } });
        await tx.usageCounter.deleteMany({ where: { subjectKey: userSubjectKey(userId) } });
        await tx.usageWeekCounter.deleteMany({ where: { subjectKey: userSubjectKey(userId) } });
        // R3: a stored replay or an audit row that names the person loses that detail; the action and time stay.
        const needle = `%${userId}%`;
        await tx.$executeRaw`DELETE FROM idempotency_keys WHERE "responseBody"::text LIKE ${needle}`;
        const auditRowsScrubbed = await tx.$executeRaw`UPDATE audit_events SET metadata = NULL WHERE metadata IS NOT NULL AND ("actorId" = ${userId} OR "entityId" = ${userId} OR metadata::text LIKE ${needle})`;
        const tombstones = purgeAuditRows(userId, decision);
        if (tombstones.length > 0) await tx.auditEvent.createMany({ data: auditRows(tombstones, at) });
        // D9, R4: the person's own rows, then the person.
        await tx.membership.deleteMany({ where: { userId } });
        // MUT-780: the person's phone push tokens (also ON DELETE CASCADE).
        await tx.pushDevice.deleteMany({ where: { userId } });
        // MUT-1112: the person's consent answers (also ON DELETE CASCADE); the anonymous counters stay.
        await tx.consentAnswer.deleteMany({ where: { userId } });
        await tx.consentEvent.deleteMany({ where: { userId } });
        // MUT-2052: the campaign mails sent to the person; their clicks cascade (also ON DELETE CASCADE).
        await tx.mailSend.deleteMany({ where: { userId } });
        // MUT-1002 (ADR-188): the daily check-in send log (also ON DELETE CASCADE).
        await tx.dailyCheckinSend.deleteMany({ where: { userId } });
        // MUT-1238 (security review M3): the person's support threads go, and so do the ones opened from their address
        // without the account (a signed-out ask, mail before the account existed, an unverified sender); messages cascade.
        await tx.supportThread.deleteMany({ where: { OR: [{ userId }, { requesterEmail: { equals: locked.email, mode: 'insensitive' } }] } });
        await tx.session.deleteMany({ where: { userId } });
        // MUT-115: the person's passkeys and any creation challenge of theirs (also ON DELETE CASCADE).
        await tx.passkey.deleteMany({ where: { userId } });
        await tx.webauthnChallenge.deleteMany({ where: { userId } });
        await tx.accountSetupToken.deleteMany({ where: { OR: [{ userId }, { purpose: 'SIGNUP', email: locked.email }] } });
        await tx.inboxEntry.deleteMany({ where: { userId } });
        await tx.userIdempotencyKey.deleteMany({ where: { userId } });
        await tx.entitlementGrant.deleteMany({ where: { userId } });
        await tx.billingRetentionEvent.deleteMany({ where: { userId } });
        // MUT-734: the person's plan changes (also ON DELETE CASCADE).
        await tx.billingPlanChange.deleteMany({ where: { userId } });
        await tx.billingSubscription.deleteMany({ where: { billingAccount: { userId } } });
        await tx.billingAccount.deleteMany({ where: { userId } });
        await tx.signupReview.deleteMany({ where: { userId } });
        // MUT-559: the person's grants as an accountant, and any invite still naming their address (the owner's own
        // profiles took theirs with them above; invites they sent on surviving profiles were anonymized).
        // Only invites still PENDING to the address: a grant a colleague accepted from it is theirs (review C).
        await tx.accountantGrant.deleteMany({ where: { OR: [{ accountantUserId: userId }, { inviteEmail: locked.email, status: 'PENDING' }] } });
        // MUT-580: their own referral, and their partner links (the referrals they made were anonymized above, keeping partnerKey).
        await tx.referral.deleteMany({ where: { referredUserId: userId } });
        await tx.partnerLink.deleteMany({ where: { partnerUserId: userId } });
        await tx.user.delete({ where: { id: userId } });
        return { ...decision, auditRowsScrubbed };
      }, PURGE_TX_OPTIONS),
    listStoragePurges: async (limit) =>
      (await this.prisma.storagePurge.findMany({ orderBy: [{ queuedAt: 'asc' }, { organizationId: 'asc' }], take: limit, select: { organizationId: true } })).map((r) => r.organizationId),
    finishStoragePurge: async (organizationId) => {
      await this.prisma.storagePurge.deleteMany({ where: { organizationId } });
    },
  };

  /**
   * MUT-644 (ADR-277, amended 2026-11-25): closed profiles' issuing rows. A profile id held by a retained table with no
   * organizations row is a closed one (the purge deleted the profile and left the rows, ADR-260). One aggregate read;
   * the sweep and the erasure re-check inside their own transaction, under the trigger's bypass.
   */
  readonly issuingRetention: IssuingRetentionRepository = {
    listClosed: async (filter, limit) => {
      const due = filter.dueBefore === undefined ? Prisma.empty : Prisma.sql`AND (r.oldest IS NULL OR r.oldest < ${filter.dueBefore})`;
      const query = filter.query?.trim();
      const search = query ? Prisma.sql`AND (r."legalName" ILIKE ${`%${likeEscape(query)}%`} OR r."vatId" LIKE ${`${likeEscape(query)}%`})` : Prisma.empty;
      return (await this.prisma.$queryRaw<RetainedRow[]>`${retainedProfilesSql(Prisma.empty)} WHERE TRUE ${due} ${search} ORDER BY r.oldest ASC NULLS FIRST, r."organizationId" ASC LIMIT ${limit}`).map(toRetained);
    },
    getClosed: async (organizationId) => {
      const [row] = await this.prisma.$queryRaw<RetainedRow[]>`${retainedProfilesSql(Prisma.sql`WHERE "organizationId" = ${organizationId}::uuid`)}`;
      return row ? toRetained(row) : null;
    },
    sweep: (organizationId, dueBefore, at) =>
      this.prisma.$transaction(async (tx) => {
        const held = await closedProfileIn(tx, organizationId);
        if (held.kind !== 'held') return held;
        const due = await tx.$queryRaw<Array<{ id: string; retainedFrom: string; cancelled: boolean }>>`
          SELECT x.id::text AS id, ${RETENTION_DATE_SQL} AS "retainedFrom", (c.id IS NOT NULL) AS cancelled
          FROM issued_documents x LEFT JOIN issued_document_cancellations c ON c."documentId" = x.id
          WHERE x."organizationId" = ${organizationId}::uuid AND ${RETENTION_DATE_SQL} < ${dueBefore}
          ORDER BY 2 ASC, 1 ASC`;
        if (due.length === 0 && held.profile.documents > 0) return { kind: 'not_due' as const, oldestDocumentDate: held.profile.oldestDocumentDate! };
        // ADR-260 decision 1: the only sanctioned way past the immutability triggers, for this transaction alone.
        await tx.$executeRawUnsafe(`SET LOCAL mutaba3a.issuing_bypass = 'on'`);
        const ids = due.map((d) => d.id);
        let rows = 0;
        if (ids.length > 0) {
          for (const [table, column] of RETAINED_ISSUING_DOCUMENT_TABLES) {
            rows += await tx.$executeRaw`DELETE FROM ${Prisma.raw(`"${table}"`)} WHERE "organizationId" = ${organizationId}::uuid AND ${Prisma.raw(`"${column}"`)} = ANY(${ids}::uuid[])`;
          }
        }
        const remaining = held.profile.documents - due.length;
        const profileRows = remaining === 0;
        if (profileRows) rows += await deleteRetainedRows(tx, RETAINED_ISSUING_PROFILE_TABLES, organizationId);
        const swept = { documents: due.length, cancellations: due.filter((d) => d.cancelled).length, oldest: due[0]?.retainedFrom ?? null, newest: due.at(-1)?.retainedFrom ?? null };
        const event = await tx.issuingRetentionEvent.create({ data: { organizationId, action: 'SWEPT', metadata: retentionSweepMetadata(swept, rows, remaining, profileRows), createdAt: at } });
        return { kind: 'swept' as const, documents: swept.documents, cancellations: swept.cancellations, rows, remaining, profileRows, event: toRetentionEvent(event) };
      }),
    erase: (organizationId, reference, at) =>
      this.prisma.$transaction(async (tx) => {
        const held = await closedProfileIn(tx, organizationId);
        if (held.kind !== 'held') return held;
        const exported = await tx.issuingRetentionEvent.findMany({ where: { organizationId, action: 'ARCHIVE_EXPORTED', createdAt: { lte: at } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
        const handed = exported.map(toRetentionEvent).find((e) => handsOverArchive(e, at));
        if (!handed) return { kind: 'archive_not_handed_over' as const };
        await tx.$executeRawUnsafe(`SET LOCAL mutaba3a.issuing_bypass = 'on'`);
        const rows = await deleteRetainedRows(tx, RETAINED_ISSUING_TABLES, organizationId);
        const { documents, cancellations } = held.profile;
        const event = await tx.issuingRetentionEvent.create({ data: { organizationId, action: 'ERASED', metadata: { reference, documents, cancellations, rows, archiveEventId: handed.id }, createdAt: at } });
        return { kind: 'erased' as const, documents, cancellations, rows, event: toRetentionEvent(event) };
      }),
    record: async (organizationId, action, metadata, at) => toRetentionEvent(await this.prisma.issuingRetentionEvent.create({ data: { organizationId, action, metadata, createdAt: at } })),
    events: async (organizationId) =>
      (await this.prisma.issuingRetentionEvent.findMany({ where: { organizationId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map(toRetentionEvent),
  };

  readonly signupReviews: SignupReviewRepository = {
    list: async ({ state, limit, cursor }) => {
      const rows = await this.prisma.signupReview.findMany({
        where: {
          decision: state === 'pending' ? null : { not: null },
          ...(cursor ? { OR: [{ createdAt: { gt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { gt: cursor.id } }] } : {}),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        take: limit + 1,
        include: { user: { select: { email: true, displayName: true, locale: true } } },
      });
      const items: SignupReviewRow[] = rows.slice(0, limit).map(({ user, ...row }) => ({
        ...toSignupReview(row),
        person: user ? { email: user.email, displayName: user.displayName, locale: user.locale as UserLocale } : null,
      }));
      const last = items.at(-1);
      return { items, nextCursor: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null };
    },
    findByUser: async (userId) => mapNullable(await this.prisma.signupReview.findUnique({ where: { userId } }), toSignupReview),
    digestFacts: async () => {
      const [pending, unannounced] = await Promise.all([
        this.prisma.signupReview.count({ where: { decision: null } }),
        this.prisma.signupReview.findMany({ where: { decision: null, notifiedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } }),
      ]);
      return { pending, unannounced: unannounced.map((r) => r.id) };
    },
    markNotified: async (ids, at) =>
      ids.length === 0 ? 0 : (await this.prisma.signupReview.updateMany({ where: { id: { in: [...ids] }, notifiedAt: null }, data: { notifiedAt: at } })).count,
    approve: ({ userId, at, decidedBy, auditFor }) =>
      translate(() =>
        this.prisma.$transaction(async (tx) => {
          // D28: one decision at a time per person; recovery's issue and redeem take the same row lock.
          const [person] = await tx.$queryRaw<Array<{ status: string }>>`SELECT status FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
          const review = await tx.signupReview.findUnique({ where: { userId } });
          if (!person || !review) return { kind: 'not_found' as const };
          if (review.decision !== null || person.status !== 'PENDING_REVIEW') return { kind: 'already_decided' as const, review: toSignupReview(review) };
          // D1: the trial starts at approval, in this transaction (the column billing.setTrialStart writes). MUT-731: no new
          // trial with Starter on (eng review #5): the person is on Starter.
          const trialStartedAt = this.billing.starterPlan ? null : at;
          const user = await tx.user.update({ where: { id: userId }, data: { status: 'ACTIVE', trialStartedAt, updatedAt: at } });
          const decided = await tx.signupReview.update({ where: { id: review.id }, data: { decision: 'APPROVED', decidedAt: at, decidedBy } });
          const personal = await tx.organization.findFirst({ where: { personalOwnerUserId: userId }, select: { id: true } });
          const audit = personal ? auditFor(personal.id) : [];
          if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
          return { kind: 'approved' as const, review: toSignupReview(decided), user: toUser(user), trialStartedAt };
        }),
      ),
    decline: async ({ userId, at, decidedBy }) => {
      try {
        return await translate(() =>
          this.prisma.$transaction(async (tx) => {
            const [person] = await tx.$queryRaw<Array<{ status: string; email: string; locale: string }>>`SELECT status, email, locale FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
            const review = await tx.signupReview.findUnique({ where: { userId } });
            if (!person || !review) return { kind: 'not_found' as const };
            if (review.decision !== null || person.status !== 'PENDING_REVIEW') return { kind: 'already_decided' as const, review: toSignupReview(review) };
            const personal = await tx.organization.findFirst({ where: { personalOwnerUserId: userId }, select: { id: true } });
            // These cascade or carry no foreign key to the profile, so they're checked rather than left to RESTRICT.
            const [otherMemberships, grants, billingAccounts] = await Promise.all([
              tx.membership.count({ where: { userId, ...(personal ? { organizationId: { not: personal.id } } : {}) } }),
              tx.entitlementGrant.count({ where: { OR: [{ userId }, ...(personal ? [{ organizationId: personal.id }] : [])] } }),
              tx.billingAccount.count({ where: { userId } }),
            ]);
            if (otherMemberships + grants + billingAccounts > 0) throw new AccountNotEmpty();
            // Every link of theirs (used ones too: RESTRICT), and the SIGNUP rows that still name the address (D28).
            await tx.accountSetupToken.deleteMany({ where: { OR: [{ userId }, { purpose: 'SIGNUP', email: person.email }] } });
            await tx.session.deleteMany({ where: { userId } });
            await tx.membership.deleteMany({ where: { userId } });
            if (personal) {
              await tx.auditEvent.deleteMany({ where: { organizationId: personal.id } });
              // Any record in the profile fails this delete (RESTRICT): AccountNotEmpty via ForeignKeyViolation below.
              await tx.organization.delete({ where: { id: personal.id } });
            }
            // Decided first, so the open-review CHECK holds when the user's delete sets userId null.
            await tx.signupReview.update({ where: { id: review.id }, data: { decision: 'DECLINED', decidedAt: at, decidedBy } });
            await tx.user.delete({ where: { id: userId } });
            const declined = await tx.signupReview.findUniqueOrThrow({ where: { id: review.id } });
            return { kind: 'declined' as const, review: toSignupReview(declined), person: { email: person.email, locale: person.locale as UserLocale } };
          }),
        );
      } catch (err) {
        if (err instanceof AccountNotEmpty || err instanceof ForeignKeyViolation) return { kind: 'not_empty' };
        throw err;
      }
    },
  };

  readonly email: EmailRepository = {
    isSuppressed: async (email) => (await this.prisma.emailSuppression.count({ where: { email } })) > 0,
    suppress: async ({ email, reason, eventId, at }) => {
      const { count } = await this.prisma.emailSuppression.createMany({ data: [{ email, reason, eventId: eventId.slice(0, 100), createdAt: at }], skipDuplicates: true });
      return { created: count > 0 };
    },
    claimDelivery: async (input) => {
      const existing = await this.prisma.emailDelivery.findUnique({ where: { keyDigest: input.keyDigest }, select: { id: true, status: true, createdAt: true, error: true } });
      if (existing && (existing.status === 'SENT' || (existing.status === 'FAILED' && existing.error?.startsWith(FINAL_REJECTION_PREFIX)) || (existing.status === 'PENDING' && existing.createdAt >= input.staleBefore))) return { status: 'duplicate' };
      const window = { createdAt: { gte: input.since, lte: input.at }, status: { not: 'FAILED' as const }, keyDigest: { not: input.keyDigest } };
      if ((await this.prisma.emailDelivery.count({ where: window })) >= input.limit.total) return { status: 'capped', scope: 'global' };
      const perRecipient = input.limit.perRecipient;
      if (perRecipient !== null && (await this.prisma.emailDelivery.count({ where: { ...window, recipientDigest: input.recipientDigest } })) >= perRecipient) return { status: 'capped', scope: 'recipient' };
      const row = { recipientDigest: input.recipientDigest, template: input.template, locale: input.locale, status: 'PENDING' as const, providerId: null, error: null, createdAt: input.at, finishedAt: null };
      if (existing) {
        // Re-claim only the row as it was read: a concurrent re-claim changes status or createdAt first and wins.
        const { count } = await this.prisma.emailDelivery.updateMany({ where: { id: existing.id, status: existing.status, createdAt: existing.createdAt }, data: row });
        return count === 1 ? { status: 'claimed', id: existing.id } : { status: 'duplicate' };
      }
      const id = randomUUID();
      try {
        await this.prisma.emailDelivery.create({ data: { id, keyDigest: input.keyDigest, ...row } });
      } catch (err) {
        if (isUniqueViolation(err)) return { status: 'duplicate' };
        throw err;
      }
      return { status: 'claimed', id };
    },
    recentOutcomes: async (since, limit) =>
      (await this.prisma.emailDelivery.findMany({ where: { createdAt: { gte: since } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit, select: { status: true, error: true, createdAt: true } })),
    sentKeys: async (keys) => {
      if (keys.length === 0) return new Set<string>();
      const byDigest = new Map(keys.map((key) => [keyDigestOf(key), key]));
      const rows = await this.prisma.emailDelivery.findMany({ where: { keyDigest: { in: [...byDigest.keys()] }, OR: [{ status: { in: ['SENT', 'UNCERTAIN'] } }, { status: 'FAILED', error: { startsWith: FINAL_REJECTION_PREFIX } }] }, select: { keyDigest: true } });
      return new Set(rows.flatMap((r) => byDigest.get(r.keyDigest) ?? []));
    },
    finishDelivery: async (id, outcome) => {
      await this.prisma.emailDelivery.update({
        where: { id },
        data:
          'providerId' in outcome
            ? { status: 'SENT', providerId: outcome.providerId.slice(0, 100), finishedAt: outcome.at }
            : { status: outcome.uncertain ? 'UNCERTAIN' : 'FAILED', error: outcome.error.slice(0, 200), finishedAt: outcome.at },
      });
    },
    countDeliveries: async ({ since, until }) => this.prisma.emailDelivery.count({ where: { createdAt: { gte: since, lte: until }, status: { not: 'FAILED' } } }),
    pruneDeliveries: async (before) => (await this.prisma.emailDelivery.deleteMany({ where: { createdAt: { lt: before } } })).count,
  };

  readonly entries: EntriesRepository = {
    // MUT-339: one query over the three kinds' live rows, each bounded by its (organizationId, createdAt) index. The
    // columns are UTC without a zone, so they are read as UTC before they are shifted into the profile's zone.
    loggedDays: async (organizationId, since, timezone) => {
      const rows = await this.prisma.$queryRaw<Array<{ day: Date }>>`
        SELECT DISTINCT day FROM (
          SELECT (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date AS day FROM "expenses"
            WHERE "organizationId" = ${organizationId}::uuid AND "deletedAt" IS NULL AND "createdAt" >= ${since}
          UNION
          SELECT (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date FROM "payments"
            WHERE "organizationId" = ${organizationId}::uuid AND ("reversalReason" IS NULL OR "reversalReason" <> ${CAPTURE_UNDO_REASON}) AND "createdAt" >= ${since}
          UNION
          SELECT (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date FROM "receivables"
            WHERE "organizationId" = ${organizationId}::uuid AND "origin" = 'ADJUSTMENT' AND "deletedAt" IS NULL AND "createdAt" >= ${since}
        ) logged ORDER BY day DESC`;
      return rows.map((row) => row.day.toISOString().slice(0, 10));
    },
    // D3: one typed, index-bounded query per organization and kind (limit + 1 rows each), merged in memory. Review D1:
    // one organization at a time, its 4 kinds in parallel, so a request holds at most 4 pooled connections.
    // MUT-390: `order=occurredOn` reads the same branches by each kind's money date column (`moneyDateOf`), on its own
    // index. Every bound (cursor, filters) is its own AND entry, so two on one column never overwrite each other.
    list: async (organizationIds, page) => {
      const take = page.limit + 1;
      const byMoneyDate = page.order === 'occurredOn';
      const moneyCursor = byMoneyDate ? moneyDateCursorOf(page.cursor) : null;
      const loggedCursor = byMoneyDate ? null : createdAtCursorOf(page.cursor);
      const bounds = (dateColumn: MoneyDateColumn) => ({ AND: feedBounds(dateColumn, page, moneyCursor, loggedCursor) });
      const orderBy = (dateColumn: MoneyDateColumn) =>
        byMoneyDate ? [{ [dateColumn]: 'desc' as const }, { createdAt: 'desc' as const }, { id: 'desc' as const }] : [{ createdAt: 'desc' as const }, { id: 'desc' as const }];
      // MUT-560: a kind left out of `page.kinds` is never queried.
      const wanted = (kind: EntryRow['kind']) => page.kinds === undefined || page.kinds.includes(kind);
      // MUT-305 (§2.5): on a profile where the person is a firm SUBMITTER, only their own expenses, and no other kind.
      const ownOnly = (organizationId: string) => page.ownExpensesOnly?.organizationIds.includes(organizationId) ?? false;
      const branchesOf = (organizationId: string): Array<Promise<EntryRow[]>> => [
        wanted('expense')
          ? this.prisma.expense
              .findMany({
                where: {
                  organizationId,
                  deletedAt: null,
                  ...(page.expensesWithReceipt ? { receipts: { some: READY_RECEIPT } } : {}),
                  ...(ownOnly(organizationId) ? { createdByUserId: page.ownExpensesOnly!.userId } : {}),
                  ...bounds('occurredOn'),
                },
                orderBy: orderBy('occurredOn'),
                take,
              })
              .then((rows) => rows.map((record): EntryRow => ({ kind: 'expense', record })))
          : Promise.resolve([]),
        wanted('payment') && !ownOnly(organizationId)
          ? this.prisma.payment
              .findMany({ where: { organizationId, OR: [{ reversalReason: null }, { reversalReason: { not: CAPTURE_UNDO_REASON } }], ...bounds('receivedOn') }, orderBy: orderBy('receivedOn'), take })
              .then((rows) => rows.map((record): EntryRow => ({ kind: 'payment', record })))
          : Promise.resolve([]),
        wanted('receivable') && !ownOnly(organizationId)
          ? this.prisma.receivable
              .findMany({ where: { organizationId, origin: 'ADJUSTMENT', deletedAt: null, ...bounds('postingDate') }, orderBy: orderBy('postingDate'), take })
              .then((rows) => rows.map((record): EntryRow => ({ kind: 'receivable', record })))
          : Promise.resolve([]),
        wanted('conversion') && !ownOnly(organizationId)
          ? this.prisma.conversion
              .findMany({ where: { organizationId, deletedAt: null, ...bounds('occurredOn') }, orderBy: orderBy('occurredOn'), take })
              .then((rows) => rows.map((record): EntryRow => ({ kind: 'conversion', record })))
          : Promise.resolve([]),
      ];
      const branches: EntryRow[][] = [];
      for (const organizationId of organizationIds) branches.push(...(await Promise.all(branchesOf(organizationId))));
      if (byMoneyDate) return mergeByMoneyDate(branches, page.limit, moneyDateKeyOf);
      return mergeNewestFirst(branches, page.limit, (row) => row.record);
    },
    settledOwedIds: async (organizationIds, paymentIds) => {
      if (paymentIds.length === 0) return new Map();
      const allocations = await this.prisma.paymentAllocation.findMany({
        // MUT-453 (review D3): a reversal keeps its allocation rows as history; a reversed payment settles nothing.
        where: { organizationId: { in: [...organizationIds] }, paymentId: { in: [...paymentIds] }, releasedAt: null, payment: { status: 'POSTED' } },
        select: { paymentId: true, receivableId: true, receivable: { select: { origin: true } } },
        orderBy: [{ createdAt: 'asc' }, { receivableId: 'asc' }],
      });
      const links = new Map<string, string[]>();
      const mixed = new Set(allocations.filter((a) => a.receivable.origin !== 'ADJUSTMENT').map((a) => a.paymentId));
      for (const a of allocations) if (!mixed.has(a.paymentId)) links.set(a.paymentId, [...(links.get(a.paymentId) ?? []), a.receivableId]);
      return links;
    },
    // MUT-575: two queries whatever the number of clients. An expense counts only with a READY, live receipt: what the
    // accountant sees of the profile. The counts read each kind's money-date index
    // ((organizationId, occurredOn | receivedOn, …)), bounded by the month; the newest logged reads the createdAt
    // indexes, one row per kind per client. GREATEST ignores a NULL (a kind with no live row).
    // MUT-762 (desk v2): two queries whatever the number of clients. `after` null becomes '' (sorts before every money date).
    // Receipts and invoices are counted in SQL; the can't-claim candidates (a firm profile's receipted ILS expenses with VAT
    // recorded, no number, at or above the lowest threshold) come back as rows for the pack's own rule (desk-counts.ts).
    clientDeskCounts: async (windows) => {
      if (windows.length === 0) return new Map();
      const ids = windows.map((w) => w.organizationId);
      const afters = windows.map((w) => w.after ?? '');
      const firms = windows.map((w) => w.firm);
      const [rules, counts, candidates] = await Promise.all([
        rulesOfMany(this, ids),
        this.prisma.$queryRaw<Array<{ organizationId: string; receipts: bigint; invoices: bigint; writtenOffInvoiced: bigint }>>`
          SELECT w.org::text AS "organizationId",
            (SELECT count(*) FROM "expenses" e
               WHERE e."organizationId" = w.org AND e."deletedAt" IS NULL AND e."occurredOn" > w.a
                 AND EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."organizationId" = e."organizationId" AND r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL)) AS receipts,
            (SELECT count(*) FROM "receivables" v WHERE v."organizationId" = w.org AND v."deletedAt" IS NULL AND v."postingDate" > w.a)
            + (SELECT count(*) FROM "payments" p
                 WHERE p."organizationId" = w.org AND p."status" = 'POSTED' AND (p."reversalReason" IS NULL OR p."reversalReason" <> ${CAPTURE_UNDO_REASON})
                   AND p."receivedOn" > w.a
                   AND NOT EXISTS (SELECT 1 FROM "payment_allocations" pa WHERE pa."organizationId" = p."organizationId" AND pa."paymentId" = p."id" AND pa."releasedAt" IS NULL)) AS invoices,
            (SELECT count(*) FROM "receivables" v
               WHERE v."organizationId" = w.org AND v."deletedAt" IS NULL AND v."writtenOffMinor" > 0 AND v."writtenOffOn" > w.a
                 AND EXISTS (SELECT 1 FROM "issued_documents" d WHERE d."organizationId" = v."organizationId" AND d."receivableId" = v."id" AND d."docType"::text NOT IN ('CREDIT_NOTE', 'PAYMENT_REQUEST'))) AS "writtenOffInvoiced"
          FROM unnest(${ids}::uuid[], ${afters}::text[]) AS w(org, a)`,
        this.prisma.$queryRaw<Array<{ organizationId: string; currency: string; occurredOn: string; vatTreatment: string | null; netMinor: bigint | null; vatMinor: bigint | null; allocationNumber: string | null }>>`
          SELECT e."organizationId"::text AS "organizationId", e."currency", e."occurredOn", e."vatTreatment"::text AS "vatTreatment", e."netMinor", e."vatMinor", e."allocationNumber"
          FROM unnest(${ids}::uuid[], ${afters}::text[], ${firms}::boolean[]) AS w(org, a, firm)
          JOIN "expenses" e ON e."organizationId" = w.org
          WHERE w.firm AND e."deletedAt" IS NULL AND e."occurredOn" > w.a AND e."currency" = 'ILS' AND e."vatTreatment" IS NOT NULL
            AND e."allocationNumber" IS NULL AND e."vatMinor" > 0 AND e."netMinor" >= ${DESK_MIN_CANDIDATE_NET_MINOR}
            AND EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."organizationId" = e."organizationId" AND r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL)`,
      ]);
      const out = new Map<string, ClientDeskCounts>(windows.map((w) => [w.organizationId, { invoices: 0, receipts: 0, cantClaim: 0, writtenOffInvoiced: 0 }]));
      for (const row of counts) out.set(row.organizationId, { invoices: Number(row.invoices), receipts: Number(row.receipts), cantClaim: 0, writtenOffInvoiced: Number(row.writtenOffInvoiced) });
      const byOrg = new Map<string, typeof candidates>();
      for (const row of candidates) byOrg.set(row.organizationId, [...(byOrg.get(row.organizationId) ?? []), row]);
      for (const w of windows) {
        const rows = byOrg.get(w.organizationId) ?? [];
        out.get(w.organizationId)!.cantClaim = cantClaimCount(rows.map((r) => ({ ...r, vatTreatment: r.vatTreatment as VatTreatment | null })), w.firm, rules.get(w.organizationId)!);
      }
      return out;
    },
    clientActivity: async (windows) => {
      if (windows.length === 0) return new Map();
      const ids = windows.map((w) => w.organizationId);
      const [counts, latest] = await Promise.all([
        this.prisma.$queryRaw<Array<{ organizationId: string; count: bigint }>>`
          SELECT w.org::text AS "organizationId",
            (SELECT count(*) FROM "expenses" e
               WHERE e."organizationId" = w.org AND e."deletedAt" IS NULL AND e."occurredOn" >= w.f AND e."occurredOn" < w.b
                 AND EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."organizationId" = e."organizationId" AND r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL))
            + (SELECT count(*) FROM "payments" p
               WHERE p."organizationId" = w.org AND (p."reversalReason" IS NULL OR p."reversalReason" <> ${CAPTURE_UNDO_REASON})
                 AND p."receivedOn" >= w.f AND p."receivedOn" < w.b) AS count
          FROM unnest(${ids}::uuid[], ${windows.map((w) => w.from)}::text[], ${windows.map((w) => w.before)}::text[]) AS w(org, f, b)`,
        this.prisma.$queryRaw<Array<{ organizationId: string; last: Date | null }>>`
          SELECT w.org::text AS "organizationId", GREATEST(
            (SELECT e."createdAt" FROM "expenses" e WHERE e."organizationId" = w.org AND e."deletedAt" IS NULL
               AND EXISTS (SELECT 1 FROM "expense_receipts" r WHERE r."organizationId" = e."organizationId" AND r."expenseId" = e."id" AND r."status" = 'READY' AND r."deletedAt" IS NULL)
               ORDER BY e."createdAt" DESC LIMIT 1),
            (SELECT p."createdAt" FROM "payments" p WHERE p."organizationId" = w.org AND (p."reversalReason" IS NULL OR p."reversalReason" <> ${CAPTURE_UNDO_REASON})
               ORDER BY p."createdAt" DESC LIMIT 1)
          ) AS last
          FROM unnest(${ids}::uuid[]) AS w(org)`,
      ]);
      const lastOf = new Map(latest.map((row) => [row.organizationId, row.last]));
      const activity = new Map<string, ClientActivity>(windows.map((w) => [w.organizationId, { entriesThisMonth: 0, lastActivityAt: lastOf.get(w.organizationId) ?? null }]));
      for (const row of counts) activity.set(row.organizationId, { entriesThisMonth: Number(row.count), lastActivityAt: lastOf.get(row.organizationId) ?? null });
      return activity;
    },
  };

  // ---- MUT-66: the unsorted inbox ------------------------------------------

  // Review (MUT-437): a same-person call waits in memory and at most AGENT_WRITE_LOCK_SLOTS lock transactions run per
  // instance, so waiters never hold the pooled connections the lock's holder needs for its own queries.
  private readonly agentWrites = new KeyedQueue();
  private readonly agentWriteSlots = new Semaphore(AGENT_WRITE_LOCK_SLOTS);

  readonly agentWriteLock: AgentWriteLock = {
    run: <T>(userId: string, fn: () => Promise<T>): Promise<T> =>
      this.agentWrites.run(userId, () =>
        this.agentWriteSlots.run(() =>
          this.prisma.$transaction(
            async (tx) => {
              // Across instances (D15): the in-process queue only orders this one.
              await tx.$executeRaw`SELECT pg_advisory_xact_lock(${AGENT_WRITE_LOCK}::int, hashtext(${userId}))`;
              return fn();
            },
            { maxWait: AGENT_WRITE_LOCK_WAIT_MS, timeout: AGENT_WRITE_LOCK_WAIT_MS },
          ),
        ),
      ),
  };

  readonly inboxEntries: InboxEntryRepository = {
    create: (input, at) => translate(() => this.prisma.inboxEntry.create({ data: { ...input, createdAt: at, updatedAt: at } })),
    getById: (userId, id) => this.prisma.inboxEntry.findFirst({ where: { id, userId } }),
    list: async (userId, page) => {
      const rows = await this.prisma.inboxEntry.findMany({
        where: { userId, ...inboxCursorWhere(page.cursor) },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: page.limit + 1,
      });
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id } : null };
    },
    update: async (userId, id, expectedVersion, patch, at) => {
      const data: Prisma.InboxEntryUncheckedUpdateManyInput = { version: { increment: 1 }, updatedAt: at };
      for (const [k, v] of Object.entries(patch)) if (v !== undefined) (data as Record<string, unknown>)[k] = v;
      const { count } = await translate(() => this.prisma.inboxEntry.updateMany({ where: { id, userId, version: expectedVersion }, data }));
      const record = await this.prisma.inboxEntry.findFirst({ where: { id, userId } });
      if (!record) return { kind: 'not_found' };
      return count === 1 ? { kind: 'updated', record } : { kind: 'stale', record };
    },
    delete: async (userId, id) => {
      const { count } = await this.prisma.inboxEntry.deleteMany({ where: { id, userId } });
      return count === 1;
    },
    countByUser: (userId) => this.prisma.inboxEntry.count({ where: { userId } }),
    listMatchCandidates: async (userId, filter, limit) => {
      const rows = await this.prisma.inboxEntry.findMany({
        where: { userId, kind: 'EXPENSE', currency: filter.currency, amountMinor: filter.amountMinor, occurredOn: { gte: filter.from, lte: filter.to } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      });
      return { items: rows.slice(0, limit), truncated: rows.length > limit };
    },
    fileAsExpense: (params, at) =>
      this.prisma.$transaction(async (tx) => {
        // MUT-312: filed into a closed month is refused before the entry is claimed.
        await lockOpenPeriod(tx, params.expense.organizationId, [params.expense.occurredOn]);
        if (!(await claimInboxEntryTx(tx, params))) return { kind: 'not_found' as const };
        return { kind: 'filed' as const, expense: await createExpenseRow(tx, params.expense, at) };
      }),
    fileAsIncome: async (params, at) => {
      // Same single retry payments.create uses: two filings in the first payment of a year can collide on the number counter.
      for (let attempt = 0; ; attempt += 1) {
        try {
          return await this.prisma.$transaction(async (tx) => {
            if (!(await claimInboxEntryTx(tx, params))) return { kind: 'not_found' as const };
            return { kind: 'filed' as const, result: await writeIncomeTx(tx, params.write, at) };
          });
        } catch (err) {
          if (attempt === 0 && isUniqueViolation(err) && String((err as Prisma.PrismaClientKnownRequestError).meta?.target ?? '').includes('year')) continue;
          throw err;
        }
      }
    },
  };
}

/**
 * Takes the organization's row lock for the rest of the transaction (MUT-182 D3). NO KEY UPDATE (qa-reconcile D2):
 * it queues the writers that must not interleave (seed, type change, category create/rename) on each other, but not
 * the many inserts whose foreign key only needs the row to exist (expenses, audit rows, idempotency keys).
 */
/**
 * MUT-464: a category name that is a preset entry (in either language) may not join a profile that already has that
 * entry under another name — the same rule as the unique `nameKey`, across languages. Runs under the organization lock.
 * `renamed` is the row being renamed, null for a new one.
 */
async function refusePresetTwin(tx: Prisma.TransactionClient, organizationId: string, name: string, renamed: { id: string; name: string } | null): Promise<void> {
  const key = presetKeyForName(name);
  // A row that already is this entry keeps it (a pair from before the check stays editable); only a new twin is refused.
  if (key === null || (renamed && presetKeyForName(renamed.name) === key)) return;
  const twin = await tx.expenseCategory.findFirst({ where: { organizationId, nameKey: { in: presetNameKeys(key) }, ...(renamed ? { id: { not: renamed.id } } : {}) }, select: { id: true } });
  if (twin) throw new UniqueViolation('expense_categories.name');
}

/** MUT-559: the conditional accept: a PENDING grant with this digest, unexpired at `at`, becomes ACTIVE for the person. */
async function claimAccountantGrant(tx: Tx, tokenDigest: string, accountantUserId: string, at: Date): Promise<AccountantGrantRecord | null> {
  const found = await tx.accountantGrant.findUnique({ where: { tokenDigest }, select: { id: true, organizationId: true } });
  if (!found) return null;
  if (await tx.accountantGrant.findFirst({ where: { organizationId: found.organizationId, accountantUserId, status: 'ACTIVE' }, select: { id: true } })) return null;
  if (!(await tx.accountantGrant.count({ where: { id: found.id, status: 'PENDING', inviteExpiresAt: { gt: at } } }))) return null;
  await startAccess(tx, { organizationId: found.organizationId, userId: accountantUserId, at });
  const { count } = await tx.accountantGrant.updateMany({
    where: { id: found.id, status: 'PENDING', tokenDigest, inviteExpiresAt: { gt: at } },
    data: { status: 'ACTIVE', accountantUserId, acceptedAt: at, tokenDigest: null, officeOrganizationId: await accountantOfficeIdOf(tx, accountantUserId) },
  });
  return count === 0 ? null : toAccountantGrant(await tx.accountantGrant.findUniqueOrThrow({ where: { id: found.id } }));
}

/** MUT-1547 (ADR-512): the accountant's office: the Business profile they created that is marked one (the oldest). */
export async function accountantOfficeIdOf(tx: Pick<Tx, 'organization'>, accountantUserId: string): Promise<string | null> {
  const row = await tx.organization.findFirst({ where: { ownerUserId: accountantUserId, accountantOfficeAt: { not: null } }, orderBy: [{ accountantOfficeAt: 'asc' }, { id: 'asc' }], select: { id: true } });
  return row?.id ?? null;
}

function toQuoteLink(row: Prisma.QuoteLinkGetPayload<object>): QuoteLinkRecord {
  return { id: row.id, organizationId: row.organizationId, quoteId: row.quoteId, tokenDigest: row.tokenDigest, createdByUserId: row.createdByUserId, createdAt: row.createdAt, revokedAt: row.revokedAt, openCount: row.openCount, lastOpenedAt: row.lastOpenedAt };
}

function toQuoteAcceptance(row: Prisma.QuoteAcceptanceGetPayload<object>): QuoteAcceptanceRecord {
  return {
    quoteId: row.quoteId,
    organizationId: row.organizationId,
    source: row.source === 'OWNER' ? 'OWNER' : 'CUSTOMER',
    name: row.name,
    acceptedAt: row.acceptedAt,
    acceptedOn: row.acceptedOn,
    contentHash: row.contentHash,
    uaFamily: row.uaFamily,
    linkId: row.linkId,
    recordedByUserId: row.recordedByUserId,
  };
}

function toStatementLink(row: Prisma.StatementLinkGetPayload<object>): StatementLinkRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    customerId: row.customerId,
    currency: row.currency,
    language: row.language,
    tokenDigest: row.tokenDigest,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    revokedAt: row.revokedAt,
    openCount: row.openCount,
    lastOpenedAt: row.lastOpenedAt,
    // MUT-2274: the snapshot counts only once a send stamped its window.
    payMethodIds: row.payDetailsUntil ? (row.payMethodIds ?? []) : null,
    payDetailsUntil: row.payDetailsUntil,
  };
}

function toPayMethod(row: Prisma.PayMethodGetPayload<object>): PayMethodRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    kind: row.kind as PayMethodKind,
    position: row.position,
    onByDefault: row.onByDefault,
    paymentAccountId: row.paymentAccountId,
    url: row.url,
    chequePayee: row.chequePayee,
    officeHours: row.officeHours,
    bankSharedConfirmedAt: row.bankSharedConfirmedAt,
    bankSharedConfirmedByUserId: row.bankSharedConfirmedByUserId,
    archivedAt: row.archivedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toShareLink(row: Prisma.ShareLinkGetPayload<object>): ShareLinkRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    createdByUserId: row.createdByUserId,
    tokenDigest: row.tokenDigest,
    pinHash: row.pinHash,
    period: row.period,
    periodFrom: row.periodFrom,
    periodTo: row.periodTo,
    expiresAt: row.expiresAt,
    failedPinAttempts: row.failedPinAttempts,
    lockedAt: row.lockedAt,
    revokedAt: row.revokedAt,
    lastOpenedAt: row.lastOpenedAt,
    createdAt: row.createdAt,
  };
}

function toShareLinkViewer(row: Prisma.ShareLinkViewerGetPayload<object>): ShareLinkViewerRecord {
  return { id: row.id, shareLinkId: row.shareLinkId, tokenDigest: row.tokenDigest, accessExpiresAt: row.accessExpiresAt, lastViewedAt: row.lastViewedAt, createdAt: row.createdAt };
}

function toPlanLimitRow(row: Prisma.PlanLimitChangeGetPayload<object>): PlanLimitRow {
  return { id: row.id, plan: row.plan as LimitedPlan, field: row.field as LimitField, value: row.value, previousValue: row.previousValue, effectiveFrom: row.effectiveFrom, createdAt: row.createdAt, createdBy: row.createdBy, batchId: row.batchId, cancelledAt: row.cancelledAt };
}

function toVatPeriodRecord(row: Prisma.VatPeriodRecordGetPayload<object>): VatPeriodRecord {
  return {
    organizationId: row.organizationId,
    periodKey: row.periodKey,
    state: row.state,
    announcedAt: row.announcedAt,
    followUpDueAt: row.followUpDueAt,
    followUpSentAt: row.followUpSentAt,
    doneAt: row.doneAt,
    doneByUserId: row.doneByUserId,
    reviewedAt: row.reviewedAt,
    reviewedByUserId: row.reviewedByUserId,
    note: row.note,
    askedCount: row.askedCount,
    missingCount: row.missingCount,
  };
}

function toFirmInvitation(row: Prisma.FirmInvitationGetPayload<object>): FirmInvitationRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    email: row.email,
    role: row.role,
    locale: row.locale as UserLocale,
    invitedByUserId: row.invitedByUserId,
    tokenDigest: row.tokenDigest,
    status: row.status,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    decidedAt: row.decidedAt,
    decidedByUserId: row.decidedByUserId,
  };
}

/** MUT-306: the firm's staff seats in use at `at`, read inside the transaction that holds the firm's row lock. */
async function staffSeatsIn(tx: Prisma.TransactionClient, organizationId: string, at: Date, exceptInvitationId: string | null): Promise<number> {
  const [members, invitations] = await Promise.all([
    tx.membership.findMany({ where: { organizationId }, select: { role: true } }),
    tx.firmInvitation.findMany({ where: { organizationId, status: 'PENDING', expiresAt: { gt: at } }, select: { id: true, role: true, status: true, expiresAt: true } }),
  ]);
  return staffSeatsUsed(members.map((m) => m.role), invitations, at, exceptInvitationId);
}

async function writeAudit(tx: Prisma.TransactionClient, audit: readonly AuditEventInput[], at: Date): Promise<void> {
  if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
}

/** MUT-1753 (ADR-782): the one write of a Barmajiyat connection, for link(), the session and the new account. The same pair again changes nothing. */
async function linkIdentityTx(
  tx: Prisma.TransactionClient,
  { uid, userId, proof, at, audit }: { uid: string; userId: string; proof: IdentityProof; at: Date; audit: AuditEventInput[] },
): Promise<{ linked: true; identity: BarmajiyatIdentityRecord; created: boolean } | { linked: false; reason: 'UID_TAKEN' | 'USER_LINKED' }> {
  const byUid = await tx.barmajiyatIdentity.findUnique({ where: { uid } });
  if (byUid?.userId === userId) return { linked: true, identity: toBarmajiyatIdentity(byUid), created: false };
  if (byUid) return { linked: false, reason: 'UID_TAKEN' };
  if (await tx.barmajiyatIdentity.findUnique({ where: { userId } })) return { linked: false, reason: 'USER_LINKED' };
  const row = await tx.barmajiyatIdentity.create({ data: { uid, userId, proof, linkedAt: at } });
  await writeAudit(tx, audit, at);
  return { linked: true, identity: toBarmajiyatIdentity(row), created: true };
}

/** MUT-2599: the person an invitation makes from a Barmajiyat account is connected in the invitation's transaction, or nothing is written. */
async function connectNewPersonTx(tx: Prisma.TransactionClient, pending: PendingIdentityLink | undefined, userId: string, organizationId: string, at: Date, requestId: string | null): Promise<void> {
  if (!pending) return;
  const audit: AuditEventInput[] = [{ organizationId, actorType: 'USER', actorId: userId, action: 'user.identity_linked', entityType: 'user', entityId: userId, metadata: { proof: pending.proof, created: true }, requestId }];
  const link = await linkIdentityTx(tx, { ...pending, userId, at, audit });
  if (!link.linked) throw new StateConflict('barmajiyat_identity', link.reason);
}

/** Two connections at once: the unique index stops the second, whose transaction rolled back; run again, it reads the winner's row and says so. */
async function retryLostIdentityRace<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof UniqueViolation && (err.constraint === 'uid' || err.constraint === 'userId')) return run();
    throw err;
  }
}

function toOwnerInvite(row: Prisma.OwnerInviteGetPayload<object>): OwnerInviteRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    kind: row.kind,
    inviteEmail: row.inviteEmail,
    locale: row.locale as UserLocale,
    invitedByUserId: row.invitedByUserId,
    targetUserId: row.targetUserId,
    status: row.status,
    tokenDigest: row.tokenDigest,
    expiresAt: row.expiresAt,
    acceptedUserId: row.acceptedUserId,
    endedAt: row.endedAt,
    dismissedAt: row.dismissedAt,
    createdAt: row.createdAt,
  };
}

/**
 * MUT-1098: the grantOwner rules at accept, under the row lock the caller holds. The invite already holds its seat, so
 * only the owners count: an accept at a full table succeeds, and on an over-subscribed one (an operator grant beside
 * live invites) the first accept takes the last seat and the next is refused. `userId` null: a new account (signup).
 */
async function ownerSeatRefusalTx(tx: Tx, invite: OwnerInviteRecord, userId: string | null): Promise<Exclude<OwnerInviteAcceptRefusal, { kind: 'email_mismatch' }> | null> {
  const organization = await tx.organization.findUnique({ where: { id: invite.organizationId } });
  if (!organization) return { kind: 'not_co_ownable' };
  const members = await tx.membership.findMany({ where: { organizationId: invite.organizationId }, select: { userId: true, role: true, ownerThroughMalafatAt: true } });
  const member = members.find((m) => m.userId === userId) ?? null;
  const role = userId ? (member?.role ?? null) : null;
  // MUT-2863: an owner through Malafat may accept: from then on they own it in their own right.
  if (userId && ownsThroughMalafat(member) && profileOwnerOf(organization) !== userId) return null;
  if (userId && (role === 'OWNER' || profileOwnerOf(organization) === userId)) return { kind: 'already_owner' };
  return grantOwnerRefusal(organization, role, ownerIdsOf(organization, members).length, OWNERS_CEILING);
}

/** MUT-1098: the writes of an accept (refusals already checked, row lock held): membership, invite, the accountant grant it ends, audits. */
async function acceptOwnerInviteTx(tx: Tx, invite: OwnerInviteRecord, userId: string, at: Date, requestId: string | null) {
  const key = { userId_organizationId: { userId, organizationId: invite.organizationId } };
  // A row here is an owner's through Malafat (ownerSeatRefusalTx refuses every other): accepting only takes the mark off.
  const isOwner = (await tx.membership.count({ where: { userId, organizationId: invite.organizationId } })) > 0;
  if (!isOwner) await startAccess(tx, { organizationId: invite.organizationId, userId, at });
  const membership = isOwner
    ? await tx.membership.update({ where: key, data: { ownerThroughMalafatAt: null } })
    : await tx.membership.create({ data: { userId, organizationId: invite.organizationId, role: 'OWNER', createdAt: at } });
  const accepted = toOwnerInvite(await tx.ownerInvite.update({ where: { id: invite.id }, data: { status: 'ACCEPTED', acceptedUserId: userId, endedAt: at } }));
  // AC5: an accountant who becomes an owner stops reading the profile as its accountant.
  const grant = await tx.accountantGrant.findFirst({ where: { organizationId: invite.organizationId, accountantUserId: userId, status: 'ACTIVE' }, select: { id: true } });
  if (grant) await tx.accountantGrant.update({ where: { id: grant.id }, data: { status: 'LEFT', revokedAt: at } });
  await tx.auditEvent.createMany({
    data: auditRows(
      [
        ownerGrantedViaInviteAudit(invite.organizationId, userId, invite.id, requestId),
        ownerInviteAudit(accepted, 'owner_invite.accepted', userId, requestId),
        ...(grant ? [accountantLeftAsOwnerAudit(invite.organizationId, grant.id, userId, requestId)] : []),
      ],
      at,
    ),
  });
  return { invite: accepted, membership: toMembership(membership), endedAccountantGrantId: grant?.id ?? null };
}

export function toAccountantGrant(row: Prisma.AccountantGrantGetPayload<object>): AccountantGrantRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    inviteEmail: row.inviteEmail,
    locale: row.locale as UserLocale,
    invitedByUserId: row.invitedByUserId,
    accountantUserId: row.accountantUserId,
    officeOrganizationId: row.officeOrganizationId,
    status: row.status,
    tokenDigest: row.tokenDigest,
    inviteExpiresAt: row.inviteExpiresAt,
    acceptedAt: row.acceptedAt,
    revokedAt: row.revokedAt,
    dismissedAt: row.dismissedAt,
    lastViewedAt: row.lastViewedAt,
    contactPhone: row.contactPhone,
    canWrite: row.canWrite,
    origin: row.origin,
    teamInviteId: row.teamInviteId,
    teamInviteExpiresAt: row.teamInviteExpiresAt,
    teamInviteUid: row.teamInviteUid,
    createdAt: row.createdAt,
  };
}

/**
 * MUT-565 (ADR-251): the grants that take one of an accountant's places: ACTIVE, on a profile whose owner (its creator,
 * else the personal profile's person: `profileOwnerOf`) isn't closing their account. Such a client shows as ended.
 */
function liveClientGrantWhere(accountantUserId: string): Prisma.AccountantGrantWhereInput {
  return {
    accountantUserId,
    status: 'ACTIVE',
    NOT: {
      organization: {
        OR: [{ owner: { is: { closeRequestedAt: { not: null } } } }, { ownerUserId: null, personalOwner: { is: { closeRequestedAt: { not: null } } } }],
      },
    },
  };
}

/**
 * MUT-2829: the months `vatMonthsMoved` names, read before the locks (issued dates never change). None for money put on
 * the invoice (`putAt`; null: now) after a credit note freed it: it counts from that day, when the invoice's VAT stands (MUT-2836).
 */
async function vatMonthsMovedTx(tx: Tx, organizationId: string, on: { documentId: string; paymentId: string }, putAt: Date | null): Promise<string[]> {
  const ended = await tx.paymentAllocation.findMany({ where: { organizationId, paymentId: on.paymentId, releasedAt: { not: null } } });
  const notes = ended.length ? await tx.issuedDocument.findMany({ where: { organizationId, docType: 'CREDIT_NOTE', issuedAt: { in: ended.map((a) => a.releasedAt!) } }, select: { issuedAt: true } }) : [];
  const freedAt = freedByCreditNoteAt(allocationHistoryOf(ended.map((a) => ({ ...a, bouncedOn: null })), notes.map((n) => n.issuedAt)));
  if (freedAt !== null && (putAt === null || putAt.getTime() > freedAt)) return [];
  const invoice = await tx.issuedDocument.findFirst({ where: { id: on.documentId, organizationId }, select: { documentDate: true, customerId: true, currency: true } });
  if (!invoice?.customerId || !(await tx.payment.findFirst({ where: { id: on.paymentId, organizationId, customerId: invoice.customerId, currency: invoice.currency }, select: { id: true } }))) return [];
  return vatMonthsMoved(receiptOf(on.paymentId, await linkedDocumentsOf(tx, organizationId, { receivableIds: [], paymentIds: [on.paymentId], documentIds: [] })), invoice);
}

/**
 * MUT-312 (firm-books §9.3, O2), MUT-960: the month-close check inside an expense write. A business (MUT-2817: one
 * person alone too), a team or a profile that already has a watermark reads it under FOR SHARE on its organization row, so a close (an UPDATE of that row) waits for this write, or this write waits for the close
 * and then sees it. A personal profile reads nothing more: it can't be closed. Called first in
 * its transaction (the org row before any expense or receipt row).
 */
async function lockOpenPeriod(tx: Tx, organizationId: string, dates: ReadonlyArray<string | null | undefined>): Promise<void> {
  const [plain] = await tx.$queryRaw<Array<{ ownerUserId: string | null; personalOwnerUserId: string | null; profileType: Organization['profileType']; memberSyncAt: Date | null; closedThroughMonth: string | null; ownerTeamAccess: boolean }>>`
    SELECT o."ownerUserId", o."personalOwnerUserId", o."profileType", o."memberSyncAt", o."closedThroughMonth",
      EXISTS (SELECT 1 FROM user_feature_grants g WHERE g."userId" = o."ownerUserId" AND g.feature = 'team_access' AND g."revokedAt" IS NULL) AS "ownerTeamAccess"
    FROM organizations o WHERE o.id = ${organizationId}::uuid`;
  if (!plain || !periodLockApplies(plain)) return;
  const [locked] = await tx.$queryRaw<Array<{ closedThroughMonth: string | null }>>`SELECT "closedThroughMonth" FROM organizations WHERE id = ${organizationId}::uuid FOR SHARE`;
  assertOpenPeriod(locked?.closedThroughMonth ?? null, dates);
}

/** MUT-834: `handoverRefusal` on rows read under the row lock the caller holds (the receiver's role and owned count). */
async function handoverRefusalTx(tx: Tx, organization: Organization, fromUserId: string | null, toUserId: string, maxOwnedProfiles: number, businessCap: number | null): Promise<HandoverRefusal | null> {
  const toRole = (await tx.membership.findUnique({ where: { userId_organizationId: { userId: toUserId, organizationId: organization.id } }, select: { role: true } }))?.role ?? null;
  const toOwnedCount = await tx.organization.count({ where: ownedBy(toUserId) });
  return handoverRefusal({ organization, fromUserId, toUserId, toRole, toOwnedCount, maxOwnedProfiles, businessCap });
}

/**
 * MUT-834: a handover's writes (refusals already checked, row lock held): `ownerUserId` moves, the old main owner stays an
 * OWNER member (`keepFrom`; the purge deletes them instead), and any other pending handover request on the profile ends.
 * Shared by the operator's handover, a requested handover's accept and the account purge (MUT-333).
 */
async function handOverTx(tx: Tx, input: { organizationId: string; fromUserId: string; toUserId: string; at: Date; keepFrom: boolean; keepInviteId?: string }): Promise<Organization> {
  const organization = await tx.organization.update({ where: { id: input.organizationId }, data: { ownerUserId: input.toUserId, updatedAt: input.at } });
  // MUT-2863: whoever is or was the main owner owns it in their own right, however they first became an owner.
  await tx.membership.updateMany({ where: { organizationId: input.organizationId, userId: { in: [input.fromUserId, input.toUserId] } }, data: { ownerThroughMalafatAt: null } });
  if (input.keepFrom) {
    await tx.membership.upsert({
      where: { userId_organizationId: { userId: input.fromUserId, organizationId: input.organizationId } },
      create: { userId: input.fromUserId, organizationId: input.organizationId, role: 'OWNER', createdAt: input.at },
      update: {},
    });
  }
  await tx.ownerInvite.updateMany({
    where: { organizationId: input.organizationId, kind: 'HANDOVER', status: 'PENDING', ...(input.keepInviteId ? { NOT: { id: input.keepInviteId } } : {}) },
    data: { status: 'CANCELLED', endedAt: input.at },
  });
  return organization;
}

/** MUT-1452: a change to a posted Received is refused when its month, or the month it moves to, is closed. */
async function lockPaymentPeriodTx(tx: Tx, organizationId: string, paymentId: string, movingTo?: string): Promise<void> {
  const payment = await tx.payment.findFirst({ where: { id: paymentId, organizationId, status: 'POSTED' }, select: { receivedOn: true } });
  if (payment) await lockOpenPeriod(tx, organizationId, [payment.receivedOn, movingTo]);
}

/** MUT-800: the close check for a write that already holds the organization row (`lockOrganization`): a plain read is enough. */
async function assertOpenUnderOrgLock(tx: Tx, organizationId: string, dates: ReadonlyArray<string | null | undefined>): Promise<void> {
  const [row] = await tx.$queryRaw<Array<{ closedThroughMonth: string | null }>>`SELECT "closedThroughMonth" FROM organizations WHERE id = ${organizationId}::uuid`;
  assertOpenPeriod(row?.closedThroughMonth ?? null, dates);
}

/** MUT-959: the organization as the team gate reads it under the lock: with its owner's `team_access` (firm.ts). */
async function teamOrganizationIn(tx: Tx, organizationId: string) {
  const organization = await tx.organization.findUnique({ where: { id: organizationId } });
  if (!organization) return null;
  const features = { activeFor: async (userId: string) => (await tx.userFeatureGrant.findMany({ where: { userId, revokedAt: null, feature: { in: [...GRANT_NAMES] } }, select: { feature: true } })).map((r) => r.feature) };
  return withOwnerTeamAccessOne({ features } as Pick<LedgerStore, 'features'>, organization);
}

/** MUT-960: a store grant's role (firm.ts `roleForNewMembership`), read with the profile's owner grant and roles. */
async function newMemberRoleIn(tx: Tx, organizationId: string): Promise<MembershipRole> {
  const organization = await teamOrganizationIn(tx, organizationId);
  if (!organization) return 'OWNER';
  const roles = (await tx.membership.findMany({ where: { organizationId }, select: { role: true } })).map((m) => m.role);
  return roleForNewMembership(organization, roles);
}

export async function lockOrganization(tx: Tx, organizationId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${organizationId}::uuid FOR NO KEY UPDATE`;
}

/** The active projects of a customer (or of none) with this name, whatever its case. MUT-1780: an office's hidden fee matter holds no name. */
function activeProjectNamed(organizationId: string, customerId: string | null, name: string, exceptId?: string): Prisma.ProjectWhereInput {
  return { organizationId, customerId, officeClientId: null, archivedAt: null, name: { equals: name, mode: 'insensitive' }, ...(exceptId ? { id: { not: exceptId } } : {}) };
}

/**
 * MUT-1461: a person's project name is free among the customer's active ones, for as long as this transaction runs: the
 * customer's row lock makes two writers take turns. No unique index can say it, because Malafat's matter names may repeat.
 */
async function claimProjectName(tx: Tx, organizationId: string, customerId: string, name: string, exceptId?: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM customers WHERE id = ${customerId}::uuid AND "organizationId" = ${organizationId}::uuid FOR NO KEY UPDATE`;
  if (await tx.project.findFirst({ where: activeProjectNamed(organizationId, customerId, name, exceptId), select: { id: true } })) throw new UniqueViolation('projects.name');
}

/** A profile `userId` owns, an unstamped MUT-120 one included (qa-reconcile D1; `profileOwnerOf` in SQL). */
function ownedBy(userId: string): Prisma.OrganizationWhereInput {
  return { OR: [{ ownerUserId: userId }, { ownerUserId: null, personalOwnerUserId: userId }] };
}

/** MUT-2301: a Malafat firm `userId` owns as its Partner (`ownsProfile`'s `isMalafatFirm` branch in SQL): an OWNER member of a firm Malafat syncs. */
function malafatFirmOwnedBy(userId: string): Prisma.OrganizationWhereInput {
  return { memberSyncAt: { not: null }, memberships: { some: { userId, role: 'OWNER' } } };
}

/** MUT-373: a profile `userId` co-owns — `canCoOwn` and an OWNER membership (`ownsProfile`'s second branch in SQL). */
function coOwnedBy(userId: string): Prisma.OrganizationWhereInput {
  return { ownerUserId: { not: null }, personalOwnerUserId: null, profileType: 'BUSINESS', memberships: { some: { userId, role: 'OWNER' } } };
}

function toUserFeature(row: { userId: string; feature: string; grantedBy: string; grantedAt: Date; revokedAt: Date | null }): UserFeatureRecord {
  return { userId: row.userId, feature: row.feature, grantedBy: row.grantedBy, grantedAt: row.grantedAt, revokedAt: row.revokedAt };
}

/**
 * Audit rows written together in one createMany. Each gets its own millisecond, in order: `audit.list` sorts on
 * (createdAt, random id), so equal timestamps would list them in any order — unlike the memory store (re-review).
 */
// ---- MUT-434: OAuth ----------------------------------------------------------------

/** Every live grant of the person in one UPDATE; `audit` only when there was one. */
async function revokeOAuthGrantsInTx(tx: Prisma.TransactionClient, userId: string, reason: OAuthGrantRevokedReason, at: Date, audit: AuditEventInput[]): Promise<number> {
  return revokeOAuthGrantsWhereInTx(tx, { userId }, reason, at, audit);
}

/** MUT-593: every live grant matching `where` in one UPDATE; `audit` only when there was one. */
async function revokeOAuthGrantsWhereInTx(tx: Prisma.TransactionClient, where: Prisma.OAuthGrantWhereInput, reason: OAuthGrantRevokedReason, at: Date, audit: AuditEventInput[]): Promise<number> {
  const { count } = await tx.oAuthGrant.updateMany({ where: { ...where, revokedAt: null }, data: { revokedAt: at, revokedReason: reason } });
  if (count > 0 && audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(audit, at) });
  return count;
}

/**
 * Review finding 1: when a password is replaced from a link (recovery, the operator's lock), every agent goes too, in
 * the same transaction. The caller doesn't know the person before the claim, so the disconnect is audited here, on
 * each of their profiles, by SYSTEM.
 */
async function revokeOAuthGrantsAuditedInTx(tx: Prisma.TransactionClient, userId: string, at: Date, requestId: string | null): Promise<number> {
  const { count } = await tx.oAuthGrant.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: at, revokedReason: 'password_changed' } });
  if (count === 0) return 0;
  const memberships = await tx.membership.findMany({ where: { userId }, select: { organizationId: true } });
  const audit: AuditEventInput[] = memberships.map((m) => ({ organizationId: m.organizationId, actorType: 'SYSTEM', actorId: null, action: 'user.agent_disconnected', entityType: 'user', entityId: userId, metadata: { reason: 'password_changed' }, requestId }));
  if (audit.length > 0) await tx.auditEvent.createMany({ data: auditRows([...audit], at) });
  return count;
}

/** An account that can act: active, and not waiting to be deleted. */
const USABLE_ACCOUNT = { status: 'ACTIVE', closeRequestedAt: null } as const;

/** MUT-594: a seat's membership, created or re-roled by D3. */
async function upsertSeatMembershipInTx(tx: Prisma.TransactionClient, userId: string, organizationId: string, seatRole: MembershipRole, at: Date, source: SeatSource): Promise<void> {
  await startAccess(tx, { organizationId, userId, at });
  const where = { userId_organizationId: { userId, organizationId } };
  const role = roleFromSeat(mapNullable(await tx.membership.findUnique({ where }), toMembership), seatRole, source);
  if (!role) return;
  await tx.membership.upsert({ where, create: { userId, organizationId, role, createdAt: at }, update: { role, moneyRight: null, moneyRightByUserId: null, moneyRightAt: null, ...(role === 'OWNER' ? {} : { ownerThroughMalafatAt: null }) } });
  if (role !== 'BOOKKEEPER') await endStaffPayroll(tx, organizationId, [userId]);
}

function toSignInCode(row: Prisma.SignInCodeGetPayload<object>): SignInCodeRecord {
  return { id: row.id, email: row.email, userId: row.userId, createdAt: row.createdAt, expiresAt: row.expiresAt, attempts: row.attempts };
}

function toMalafatSignIn(row: Prisma.MalafatSignInGetPayload<object>): MalafatSignInRecord {
  const { resultDigest: _r, ticketDigest: _t, ...record } = row;
  void _r;
  void _t;
  return { ...record, client: record.client as 'web' | 'app', outcome: record.outcome as MalafatSignInOutcome | null, facts: record.facts as unknown as MalafatSignInFacts | null, linkSecondStep: record.linkSecondStep as MalafatSignInRecord['linkSecondStep'] };
}

function toExternalIdentity(row: Prisma.ExternalIdentityGetPayload<object>): ExternalIdentityRecord {
  const { marketingEmailOn: on, marketingEmailAskedAt: askedAt, marketingEmailBySubject: bySubject, ...seat } = row;
  return { ...seat, malafatRole: seat.malafatRole as MalafatRole, marketingEmail: on !== null && askedAt && bySubject ? { on, askedAt, bySubject } : null };
}

/** MUT-2375: the held marketing choice of a pending Malafat seat; absent = the columns are left alone. */
function heldMarketingColumns(held: HeldMarketingEmail | undefined) {
  return held ? { marketingEmailOn: held.on, marketingEmailAskedAt: held.askedAt, marketingEmailBySubject: held.bySubject } : {};
}
const NO_HELD_MARKETING = { marketingEmailOn: null, marketingEmailAskedAt: null, marketingEmailBySubject: null } as const;

function oauthTokenRows(grantId: string, tokens: readonly OAuthTokenInput[], at: Date): Prisma.OAuthTokenCreateManyInput[] {
  return tokens.map((t) => ({ id: t.id, tokenDigest: t.digest, grantId, kind: t.kind, createdAt: at, expiresAt: t.expiresAt }));
}

function toOAuthClient(row: Prisma.OAuthClientGetPayload<object>): OAuthClientRecord {
  return {
    id: row.id,
    kind: row.kind,
    clientName: row.clientName,
    redirectUris: row.redirectUris,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    metadataExpiresAt: row.metadataExpiresAt,
    jwksUri: row.jwksUri,
    allowedResources: row.allowedResources,
    disabledAt: row.disabledAt,
    provider: row.provider,
  };
}

function toOAuthRequest(row: Prisma.OAuthAuthorizationRequestGetPayload<object>): OAuthAuthorizationRequestRecord {
  return { id: row.id, clientId: row.clientId, redirectUri: row.redirectUri, codeChallenge: row.codeChallenge, scopes: row.scopes, state: row.state, resource: row.resource, tenantId: row.tenantId, createdAt: row.createdAt, expiresAt: row.expiresAt, decidedAt: row.decidedAt, userId: row.userId };
}

function toOAuthGrant(row: Prisma.OAuthGrantGetPayload<object>): OAuthGrantRecord {
  return { id: row.id, userId: row.userId, clientId: row.clientId, redirectUri: row.redirectUri, scopes: row.scopes, resource: row.resource, tenantId: row.tenantId, createdAt: row.createdAt, expiresAt: row.expiresAt, lastUsedAt: row.lastUsedAt, revokedAt: row.revokedAt, revokedReason: row.revokedReason };
}

function toOAuthCode(row: Prisma.OAuthCodeGetPayload<object>): OAuthCodeRecord {
  return { id: row.id, grantId: row.grantId, codeChallenge: row.codeChallenge, redirectUri: row.redirectUri, resource: row.resource, expiresAt: row.expiresAt, consumedAt: row.consumedAt };
}

function toOAuthToken(row: Prisma.OAuthTokenGetPayload<object>): OAuthTokenRecord {
  return { id: row.id, grantId: row.grantId, kind: row.kind, createdAt: row.createdAt, expiresAt: row.expiresAt, rotatedAt: row.rotatedAt, successorId: row.successorId };
}

/** MUT-734: a billing_plan_changes row as the port shapes it (kind and state are varchar with CHECKs). */
function toPlanChange(row: { id: string; userId: string; stripeSubscriptionId: string; fromTier: string; toTier: string; kind: string; state: string; effectiveAt: Date; amountMinor: number | null; currency: string | null; createdAt: Date; updatedAt: Date }): BillingPlanChangeRecord {
  return { ...row, kind: row.kind as BillingPlanChangeKindRecord, state: row.state as BillingPlanChangeStateRecord };
}

/**
 * An operator grant and its audit rows, inside the caller's transaction (createGrant, replaceGrant). Refuses as the
 * memory store does before writing; the CHECKs stay the backstop for a raw insert.
 */
async function createGrantTx(tx: Prisma.TransactionClient, input: CreateGrantInput): Promise<EntitlementGrantRecord> {
  const { id, userId, organizationId, tier, reason, expiresAt, grantedBy, at } = input;
  const cohort = input.cohort ?? null;
  const referredByUserId = input.referredByUserId ?? null;
  const givenByUserId = input.givenByUserId ?? null;
  const documentsPerMonth = input.documentsPerMonth ?? null;
  if (documentsPerMonth !== null && cohort === null) throw new StateConflict('entitlement_grant', 'ALLOWANCE_NEEDS_PILOT');
  // MUT-565: the Accountant plan is a person's.
  if (tier === 'ACCOUNTANT' && userId === null) throw new StateConflict('entitlement_grant', 'ACCOUNTANT_PERSON_ONLY');
  // MUT-752: the two pilot CHECKs; MUT-1352: the trial CHECK.
  if (cohort !== null && expiresAt === null) throw new StateConflict('entitlement_grant', 'PILOT_NEEDS_EXPIRY');
  if (referredByUserId !== null && cohort === null) throw new StateConflict('entitlement_grant', 'REFERRAL_NEEDS_PILOT');
  if (givenByUserId !== null && expiresAt === null) throw new StateConflict('entitlement_grant', 'TRIAL_NEEDS_EXPIRY');
  const grant = await tx.entitlementGrant.create({ data: { id, userId, organizationId, tier, reason, expiresAt, grantedBy, createdAt: at, cohort, referredByUserId, givenByUserId, documentsPerMonth } });
  if (input.audit.length > 0) await tx.auditEvent.createMany({ data: auditRows(input.audit, at) });
  return grant;
}

export function auditRows(events: AuditEventInput[], at: Date): Prisma.AuditEventCreateManyInput[] {
  return events.map((event, i) => ({
    ...event,
    metadata: event.metadata === undefined ? Prisma.JsonNull : (event.metadata as Prisma.InputJsonValue),
    createdAt: new Date(at.getTime() + i),
  }));
}

/** Same instant for the whole preset; the 1 ms steps keep creation order equal to preset order. */
function presetRows(organizationId: string, preset: readonly ExpenseCategoryInput[], at: Date) {
  return preset.map((p, i) => ({ organizationId, name: p.name, nameKey: categoryNameKey(p.name), color: p.color, createdAt: new Date(at.getTime() + i), updatedAt: at }));
}

async function typeChangeImpactOf(db: Tx | PrismaClient, organizationId: string): Promise<ProfileTypeChange> {
  const [uncategorizedExpenses, deletedCategories] = await Promise.all([
    db.expense.count({ where: { organizationId, deletedAt: null, categoryId: { not: null } } }),
    db.expenseCategory.count({ where: { organizationId } }),
  ]);
  return { uncategorizedExpenses, deletedCategories };
}

/**
 * MUT-182: a type change replaces the profile's categories. Every expense
 * loses its category first — deleted ones too, so none points at a removed
 * row — and bumps its version, then every category goes and `preset` comes in.
 */
async function replaceCategories(tx: Tx, organizationId: string, preset: readonly ExpenseCategoryInput[], at: Date): Promise<{ impact: ProfileTypeChange; detail: TypeChangeDetail }> {
  // qa-reconcile D5, in the order every expense writer locks: the categorised expense rows first, then the categories.
  // An expense PATCH locks its own row and then (foreign key) the category it names, so taking categories first would
  // deadlock against one moving an expense between two categories (re-review). Holding the categories, an expense write
  // naming one waits and then fails cleanly at 422, instead of committing between our clear and our delete and losing
  // its category to ON DELETE SET NULL without a version bump. Both reads are also the D4 record of what is removed.
  const pairs = await tx.$queryRaw<Array<{ id: string; categoryId: string }>>`
    SELECT id::text, "categoryId"::text FROM expenses WHERE "organizationId" = ${organizationId}::uuid AND "categoryId" IS NOT NULL ORDER BY id FOR NO KEY UPDATE`;
  const categories = await tx.$queryRaw<Array<{ id: string; name: string; color: string | null; archivedAt: Date | null }>>`
    SELECT id::text, name, color, "archivedAt" FROM expense_categories WHERE "organizationId" = ${organizationId}::uuid ORDER BY "createdAt", id FOR UPDATE`;
  // MUT-254: then the vendors pointing at those categories (categories before vendors, as vendors.touch locks), cleared
  // explicitly so the delete's ON DELETE SET NULL has nothing left to lock.
  await tx.$queryRaw`SELECT id FROM vendors WHERE "organizationId" = ${organizationId}::uuid AND "lastCategoryId" IS NOT NULL ORDER BY id FOR NO KEY UPDATE`;
  await tx.vendor.updateMany({ where: { organizationId, lastCategoryId: { not: null } }, data: { lastCategoryId: null } });
  const impact = await typeChangeImpactOf(tx, organizationId);
  await tx.expense.updateMany({ where: { organizationId, categoryId: { not: null } }, data: { categoryId: null, version: { increment: 1 }, updatedAt: at } });
  await tx.expenseCategory.deleteMany({ where: { organizationId } });
  await tx.expenseCategory.createMany({ data: presetRows(organizationId, preset, at) });
  return {
    impact,
    detail: {
      removedCategories: categories.map((c) => ({ id: c.id, name: c.name, color: c.color, archived: c.archivedAt !== null })),
      uncategorized: pairs.map((e) => ({ expenseId: e.id, categoryId: e.categoryId })),
    },
  };
}

/**
 * The expense row insert, inside whatever transaction the caller supplies —
 * `expenses.create` passes the client itself (an implicit one-statement
 * transaction), MUT-66's filing passes its own open `tx` so the insert and the
 * inbox-entry delete commit or roll back together.
 */
/** The row as the port types it: the two JSON columns carry `ReceiptSuggestion` / `ApprovedReceiptFields` (validated on the way in). */
/** MUT-1421: the reader's document kind into the column, unless a person said it (their value is never overwritten). */
async function syncReaderKind(prisma: Pick<PrismaClient, 'expenseReceipt'>, id: string, suggested: ReceiptSuggestion): Promise<void> {
  const kind = readerKindOf(suggested);
  if (!kind) return;
  await prisma.expenseReceipt.updateMany({ where: { id, OR: [{ documentKindSource: null }, { documentKindSource: 'READER' }] }, data: { documentKind: kind, documentKindSource: 'READER' } });
}

export function toExpenseReceipt(row: Prisma.ExpenseReceiptGetPayload<object>): ExpenseReceiptRecord {
  // MUT-1335: the stored invoice date is the library list's only (ReceiptLibraryItem), not every record's.
  const rest: Omit<typeof row, 'invoiceOn'> & { invoiceOn?: unknown } = { ...row };
  delete rest.invoiceOn;
  return {
    ...rest,
    // MUT-1073: closed in code (UPLOAD | EMAIL).
    source: row.source as ReceiptSource,
    // MUT-1332: closed in code (READY | FAILED | UNSUPPORTED | TOO_LARGE).
    thumbnailStatus: row.thumbnailStatus as ReceiptThumbnailStatus | null,
    // MUT-1421: closed in code.
    documentKind: row.documentKind as ReceiptDocumentKind | null,
    documentKindSource: row.documentKindSource as ReceiptDocumentKindSource | null,
    suggested: row.suggested as unknown as ReceiptSuggestion | null,
    approved: row.approved as unknown as ApprovedReceiptFields | null,
    draft: row.draft as unknown as ReceiptDraft | null,
    readIdentifiers: row.readIdentifiers as unknown as ReadIdentifiers | null,
    aiRecheck: row.aiRecheck as unknown as AiRecheck | null,
  };
}

type PaperRow = { organizationId: string; expenseId: string | null; documentKind: string | null; suggested: unknown; readIdentifiers: unknown };

function toExpensePaperRead(row: PaperRow): ExpensePaperRead {
  return { organizationId: row.organizationId, expenseId: row.expenseId!, documentKind: row.documentKind as ReceiptDocumentKind | null, suggested: (row.suggested ?? null) as ReceiptSuggestion | null, buyer: (row.readIdentifiers as ReadIdentifiers | null)?.buyer ?? [] };
}

function toExpenseReceiptOrNull(row: Prisma.ExpenseReceiptGetPayload<object> | null): ExpenseReceiptRecord | null {
  return row ? toExpenseReceipt(row) : null;
}

/** MUT-254: the stored `registrationKey` is an index column, not part of the record. */
function toVendor(row: Prisma.VendorGetPayload<object>): VendorRecord {
  const { registrationKey: _key, ...record } = row;
  void _key;
  return record;
}

function toVendorName(row: Prisma.VendorNameGetPayload<object>): VendorNameRecord {
  return { id: row.id, organizationId: row.organizationId, vendorId: row.vendorId, name: row.name, nameKey: row.nameKey, createdAt: row.createdAt };
}

function createExpenseRow(tx: Tx | PrismaClient, input: CreateExpenseInput, at: Date): Promise<ExpenseRecord> {
  // MUT-2089: never an empty expense, whatever path writes it (a statement's money back may be negative).
  assertExpenseRowWritable(input, { allowNegative: input.captureSource === STATEMENT_CAPTURE_SOURCE || Boolean(input.statementConfirmId) });
  return translate(() => tx.expense.create({ data: { ...input, createdAt: at, updatedAt: at } }));
}

/** MUT-2409: the expense and the cheque that paid it, inside the caller's transaction. */
async function createExpenseWithChequeTx(tx: Tx, input: CreateExpenseInput, cheque: NewCheque | undefined, at: Date): Promise<ExpenseRecord> {
  assertChequeExpense(input, cheque);
  const expense = await createExpenseRow(tx, input, at);
  if (cheque) await insertChequeTx(tx, { organizationId: expense.organizationId, direction: 'ISSUED', owner: { expenseId: expense.id }, amountMinor: expense.amountMinor, currency: expense.currency, createdByUserId: expense.createdByUserId }, cheque, at);
  return expense;
}

/**
 * MUT-389/397: the expense row lock receipt writes decide under. NO KEY UPDATE (DECISIONS.md:1961) queues filings,
 * completions and a delete behind each other but not an insert that only references the expense. Re-read under the
 * lock, so a delete that committed meanwhile shows. `lock_timeout` keeps a pathological wait from holding a pooled
 * connection until the interactive transaction gives up: it fails in RECEIPT_LOCK_TIMEOUT instead.
 */
async function lockLiveExpense(tx: Tx, organizationId: string, expenseId: string): Promise<boolean> {
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${RECEIPT_LOCK_TIMEOUT}'`);
  const [row] = await tx.$queryRaw<Array<{ deletedAt: Date | null }>>`SELECT "deletedAt" FROM "expenses" WHERE "id" = ${expenseId}::uuid AND "organizationId" = ${organizationId}::uuid FOR NO KEY UPDATE`;
  return !!row && !row.deletedAt;
}

/** READY receipts on an expense, the cap's measure (as listByExpense). Call under `lockLiveExpense`. */
function countReadyOnExpense(tx: Tx, organizationId: string, expenseId: string): Promise<number> {
  return tx.expenseReceipt.count({ where: { organizationId, expenseId, status: 'READY', deletedAt: null } });
}

/** Lock waits count inside these transactions, so they get more than Prisma's 5 s default; lock_timeout ends first. */
/** MUT-483: the ledger fields `periodSources` reads (ports.ts `Ledger*Row`), so a period read never loads whole rows. */
const PERIOD_RECEIVABLE_FIELDS = { id: true, customerId: true, currency: true, origin: true, postingDate: true, grossMinor: true, paidMinor: true, creditedMinor: true, deletedAt: true, createdAt: true } as const;
const PERIOD_CREDIT_FIELDS = { id: true, receivableId: true, amountMinor: true, effectiveDate: true, createdAt: true } as const;
/** MUT-643: the refund fields a ledger line reads. */
const REFUND_LINE_FIELDS = { id: true, customerId: true, currency: true, amountMinor: true, refundedOn: true, createdAt: true, issuedDocumentId: true, method: true, reference: true } as const;
function refundLine(row: { id: string; customerId: string; currency: string; amountMinor: bigint; refundedOn: string; createdAt: Date; issuedDocumentId: string; method: string; reference: string | null }) {
  return { ...row, method: row.method as PaymentMethod };
}

const PERIOD_PAYMENT_FIELDS = { id: true, customerId: true, currency: true, amountMinor: true, receivedOn: true, status: true, reversalReason: true, reversedAt: true, updatedAt: true, createdAt: true } as const;

const RECEIPT_LOCK_TIMEOUT = '8s';
const RECEIPT_TX_OPTIONS = { timeout: 15_000, maxWait: 5_000 } as const;

/** MUT-443 (review 1): a correction does a reversal's and a payment's writes in one transaction. */
const CORRECT_TX_OPTIONS = { timeout: 15_000, maxWait: 5_000 } as const;
/** MUT-572 (ADR-264): an issue that asks for an allocation number holds its counter for the Tax Authority's answer. */
const ISSUE_WITH_ALLOCATION_TX_OPTIONS = { timeout: 40_000, maxWait: 30_000 } as const;

/**
 * MUT-255/389: the first step of filing a library receipt. Locks its row, so of two concurrent filings the second
 * waits here and then reads FILED; null when it may be filed (live, READY, To review, on this profile).
 */
/** MUT-1219: thrown inside `fileAsExpenseWithPair`'s transaction to roll it back when its finding is no longer OPEN. */
class FindingNotOpen extends Error {}

async function lockToReviewReceipt(tx: Tx, organizationId: string, receiptId: string): Promise<{ kind: 'not_found' | 'already_filed' | 'not_ready' } | null> {
  const [locked] = await tx.$queryRaw<Array<{ status: string; filingStatus: string; deletedAt: Date | null }>>`SELECT "status", "filingStatus", "deletedAt" FROM "expense_receipts" WHERE "id" = ${receiptId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  if (!locked || locked.deletedAt) return { kind: 'not_found' };
  if (locked.filingStatus === 'FILED') return { kind: 'already_filed' };
  if (locked.status !== 'READY') return { kind: 'not_ready' };
  return null;
}

/** MUT-441 R7: the stored suggestion with `incoming` filling only its absent fields, read under `lockToReviewReceipt`'s lock. */
async function suggestionFilledUnderLock(tx: Tx, receiptId: string, incoming: ReceiptSuggestion): Promise<Prisma.InputJsonValue> {
  const { suggested } = await tx.expenseReceipt.findUniqueOrThrow({ where: { id: receiptId }, select: { suggested: true } });
  return fillAbsent(suggested as unknown as ReceiptSuggestion | null, incoming).merged as unknown as Prisma.InputJsonValue;
}

/** MUT-255/389: the last step, under `lockToReviewReceipt`'s lock: FILED on `expenseId`, with whatever else `data` sets. */
async function markReceiptFiled(tx: Tx, organizationId: string, receiptId: string, data: Prisma.ExpenseReceiptUncheckedUpdateManyInput): Promise<ExpenseReceiptRecord> {
  const { count } = await tx.expenseReceipt.updateMany({
    where: { id: receiptId, organizationId, filingStatus: 'TO_REVIEW', status: 'READY', deletedAt: null },
    data: { ...data, filingStatus: 'FILED', version: { increment: 1 } },
  });
  // The row is locked, so this can't happen short of a bug; throwing rolls the transaction back rather than leaving
  // an expense orphaned or a receipt half-filed.
  if (count !== 1) throw new Error(`receipt ${receiptId} changed under its lock`);
  return toExpenseReceipt(await tx.expenseReceipt.findUniqueOrThrow({ where: { id: receiptId } }));
}

/**
 * Takes the entry out, inside the filing transaction: the delete both proves
 * the entry was this user's and of the expected kind, and holds its row lock
 * until commit — so of two concurrent filings of the same entry, the second
 * matches zero rows and answers `not_found` rather than writing a second
 * financial record. False means unknown id, another user's, already filed, or
 * the wrong kind; the caller never distinguishes them.
 */
async function claimInboxEntryTx(tx: Tx, params: { userId: string; inboxEntryId: string; kind: InboxEntryKind }): Promise<boolean> {
  const { count } = await tx.inboxEntry.deleteMany({ where: { id: params.inboxEntryId, userId: params.userId, kind: params.kind } });
  return count === 1;
}

/** MUT-65's two income writes, composed into the filing transaction rather than reimplemented. */
async function writeIncomeTx(tx: Tx, write: IncomeWriteInput, at: Date): Promise<IncomeWriteResult> {
  if (write.kind === 'received') {
    const { payment, allocations } = await createPaymentTx(tx, write.payment, at);
    return { kind: 'received', payment, allocations };
  }
  return { kind: 'owed', receivable: await createAdjustmentTx(tx, write.receivable, at) };
}

/** Newest first: rows strictly before the cursor in (createdAt, id) descending order. */
function inboxCursorWhere(cursor: InboxEntryCursor | null): Prisma.InboxEntryWhereInput {
  if (!cursor) return {};
  return { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] };
}

function expenseWhere(f: ExpenseFilter): Prisma.ExpenseWhereInput {
  return {
    ...(f.from || f.to ? { occurredOn: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}),
    ...(f.currency ? { currency: f.currency } : {}),
    ...(f.amountMinor !== undefined ? { amountMinor: f.amountMinor } : {}),
    ...(f.categoryId ? { categoryId: f.categoryId } : {}),
    ...(f.customerId ? { customerId: f.customerId } : {}),
    ...(f.projectId ? { projectId: f.projectId } : {}),
    ...(f.unlinked ? { customerId: null } : {}),
    ...(f.paidWith ? { paidWith: { in: [...f.paidWith] } } : {}),
    ...(f.vendorId ? { vendorId: f.vendorId } : {}),
    ...(f.paymentAccountId ? { paymentAccountId: f.paymentAccountId } : {}),
    ...(f.amountRange ? { amountMinor: { ...(f.amountRange.minMinor !== undefined ? { gte: f.amountRange.minMinor } : {}), ...(f.amountRange.maxMinor !== undefined ? { lte: f.amountRange.maxMinor } : {}) } } : {}),
    // One AND array: the group clause and the search each need their own OR.
    // MUT-2069: `withDocument` is an OR of its own too (its receipts, or its bill's).
    ...(f.group || f.search || f.withDocument ? { AND: [...(f.group ? [expenseGroupWhere(f.group)] : []), ...(f.search ? [expenseSearchWhere(f.search)] : []), ...(f.withDocument ? [{ OR: [{ receipts: { some: READY_RECEIPT } }, { billAllocations: { some: { bill: { receipts: { some: READY_RECEIPT } } } } }] }] : [])] } : {}),
    ...(f.withReceipt ? { receipts: { some: READY_RECEIPT } } : {}),
    // MUT-305 (O7): a firm SUBMITTER's own rows.
    ...(f.createdByUserId ? { createdByUserId: f.createdByUserId } : {}),
    // MUT-307 (§5.2): money totals pass APPROVED; the To approve queue passes PENDING.
    // MUT-2236 (ADR-708): no state asked = every state but an agent's expense waiting To review, which only To review asks for.
    ...(f.approval ? { approval: f.approval } : f.includeToReview ? {} : { approval: { not: 'TO_REVIEW' as const } }),
  };
}

/**
 * MUT-1988: the expense search. Prisma's `contains` does not escape `%` and `_`, so they are escaped here (`escapeLike`) and stay literal. The supplier is read
 * through its name key (tashkeel, hamza forms and legal suffixes folded) as well as its canonical name; the same rules
 * as `matchesExpenseSearch` in memory.ts.
 */
function expenseSearchWhere(search: ListSearch): Prisma.ExpenseWhereInput {
  const like = { contains: escapeLike(search.text), mode: 'insensitive' as const };
  return {
    OR: [
      { title: like },
      { notes: like },
      { vendor: like },
      { vendorRef: { is: { canonicalName: like } } },
      ...(search.nameKey ? [{ vendorRef: { is: { names: { some: { nameKey: { contains: escapeLike(search.nameKey) } } } } } }] : []),
      ...(search.amountMinor !== null ? [{ amountMinor: search.amountMinor }] : []),
    ],
  };
}

/** MUT-1988: the receivables search: the title, the customer's name (no foreign key, so the ids come first), or the gross. */
function receivableSearchWhere(search: ListSearch, customerIds: readonly string[]): Prisma.ReceivableWhereInput {
  return {
    OR: [
      { title: { contains: escapeLike(search.text), mode: 'insensitive' } },
      ...(customerIds.length ? [{ customerId: { in: [...customerIds] } }] : []),
      ...(search.amountMinor !== null ? [{ grossMinor: search.amountMinor }] : []),
    ],
  };
}

/** MUT-305 (O7): an own-rows scope as a where fragment (absent = any row). */
function ownWhere(own: OwnRows | undefined): { createdByUserId?: string } {
  return own?.createdByUserId ? { createdByUserId: own.createdByUserId } : {};
}

/** MUT-305 (O7): an uploaded-by scope as a where fragment (absent = any receipt). */
/** MUT-1335: the library's order (see receipts/library-order.ts, the same rule): invoice dates nulls last, ties by upload. */
function receiptOrderBy(sort: ReceiptSort | undefined): Prisma.ExpenseReceiptOrderByWithRelationInput[] {
  if (!sort) return [{ createdAt: 'desc' }, { id: 'desc' }];
  const dir = sort === 'invoice_asc' ? 'asc' : 'desc';
  return [{ invoiceOn: { sort: dir, nulls: 'last' } }, { createdAt: dir }, { id: dir }];
}

/** MUT-1335: the rows after `cursor` in `receiptOrderBy(sort)`. */
function receiptCursorWhere(sort: ReceiptSort | undefined, cursor: ReceiptCursor): Prisma.ExpenseReceiptWhereInput {
  const beyond = sort === 'invoice_asc' ? 'gt' : 'lt';
  const tie: Prisma.ExpenseReceiptWhereInput = { OR: [{ createdAt: { [beyond]: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { [beyond]: cursor.id } }] };
  if (!sort) return tie;
  const day = cursor.invoiceOn ?? null;
  if (day === null) return { AND: [{ invoiceOn: null }, tie] };
  return { OR: [{ invoiceOn: { [beyond]: day } }, { AND: [{ invoiceOn: day }, tie] }, { invoiceOn: null }] };
}

function uploadedWhere(scope: UploadedRows | undefined): { uploadedByUserId?: string; unknownAt?: null } {
  return { ...(scope?.uploadedByUserId ? { uploadedByUserId: scope.uploadedByUserId } : {}), ...(scope?.unknown === false ? { unknownAt: null } : {}) };
}

/**
 * MUT-267 D4 in SQL, kept equal to groups.ts `isGroupMember` by the shared
 * store contract: in the window and not left out, or kept. `excluded` lists
 * left-out expenses dated inside the window only (design review 22A).
 */
function expenseGroupWhere(g: ExpenseGroupFilter): Prisma.ExpenseWhereInput {
  const inWindow = { occurredOn: { gte: g.startOn, lte: g.windowEnd } };
  const marked = (mode: ExpenseGroupOverrideMode) => ({ groupId: g.groupId, mode });
  if (g.membership === 'excluded') return { ...inWindow, groupOverrides: { some: marked('excluded') } };
  return { OR: [{ ...inWindow, groupOverrides: { none: marked('excluded') } }, { groupOverrides: { some: marked('included') } }] };
}

function toGroupOverride(row: { groupId: string; expenseId: string; organizationId: string; mode: string; createdAt: Date; updatedAt: Date }): ExpenseGroupOverrideRecord {
  return { ...row, mode: row.mode as ExpenseGroupOverrideMode };
}

/** Newest first: rows before the cursor in (occurredOn, id) descending order; an inclusive cursor keeps its own row (MUT-91 anchor). */
function expenseCursorWhere(cursor: ExpenseCursor | null): Prisma.ExpenseWhereInput {
  if (!cursor) return {};
  const sameDay = cursor.inclusive ? { lte: cursor.id } : { lt: cursor.id };
  return { AND: [{ OR: [{ occurredOn: { lt: cursor.occurredOn } }, { occurredOn: cursor.occurredOn, id: sameDay }] }] };
}

function conversionWhere(f: ConversionFilter): Prisma.ConversionWhereInput {
  return {
    ...(f.from || f.to ? { occurredOn: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } } : {}),
    ...(f.currency ? { OR: [{ currency: f.currency }, { toCurrency: f.currency }] } : {}),
  };
}

/** Newest first: rows before the cursor in (occurredOn, id) descending order; an inclusive cursor keeps its own row (MUT-91 anchor). */
function conversionCursorWhere(cursor: ConversionCursor | null): Prisma.ConversionWhereInput {
  if (!cursor) return {};
  const sameDay = cursor.inclusive ? { lte: cursor.id } : { lt: cursor.id };
  return { AND: [{ OR: [{ occurredOn: { lt: cursor.occurredOn } }, { occurredOn: cursor.occurredOn, id: sameDay }] }] };
}

/** MUT-1472: the kind's live default, cleared (its version moves) before another takes its place. */
async function clearPaymentAccountDefault(tx: Prisma.TransactionClient, organizationId: string, kind: PaymentAccountKind, at: Date): Promise<void> {
  await tx.paymentAccount.updateMany({ where: { organizationId, kind, isDefault: true }, data: { isDefault: false, version: { increment: 1 }, updatedAt: at } });
}

/** MUT-1606 (ADR-488 d2): the profile's printed account (other than `exceptId`) stops being printed and loses its full details. */
async function clearPrintedAccount(tx: Prisma.TransactionClient, organizationId: string, exceptId: string | null, at: Date): Promise<void> {
  await tx.paymentAccount.updateMany({ where: { organizationId, onDocuments: true, ...(exceptId ? { NOT: { id: exceptId } } : {}) }, data: { onDocuments: false, ...PRINTED_ONLY_CLEARED, version: { increment: 1 }, updatedAt: at } });
}

/** MUT-1606: create a payment account inside a transaction (the account route, and a new profile's printed account). */
async function createPaymentAccountIn(tx: Prisma.TransactionClient, input: CreatePaymentAccountInput, at: Date): Promise<PaymentAccountRecord> {
  const { transfer, onDocuments = false, ...fields } = input;
  if (fields.isDefault) await clearPaymentAccountDefault(tx, fields.organizationId, fields.kind, at);
  if (onDocuments) await clearPrintedAccount(tx, fields.organizationId, null, at);
  return toPaymentAccount(await tx.paymentAccount.create({ data: { ...fields, ...NO_TRANSFER_DETAILS, ...transfer, onDocuments, createdAt: at, updatedAt: at } }));
}

function toPaymentAccount(row: Prisma.PaymentAccountGetPayload<object>): PaymentAccountRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    kind: row.kind,
    label: row.label,
    tail: row.tail,
    issuer: row.issuer,
    statementDay: row.statementDay,
    bankCode: row.bankCode,
    bankName: row.bankName,
    branchCode: row.branchCode,
    accountNumber: row.accountNumber,
    holderName: row.holderName,
    iban: row.iban,
    onDocuments: row.onDocuments,
    currency: row.currency,
    isDefault: row.isDefault,
    archivedAt: row.archivedAt,
    createdByUserId: row.createdByUserId,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toExpenseCategory(row: Prisma.ExpenseCategoryGetPayload<object>): ExpenseCategoryRecord {
  return { id: row.id, organizationId: row.organizationId, name: row.name, color: row.color, archivedAt: row.archivedAt, groupKey: row.groupKey, version: row.version, createdAt: row.createdAt, updatedAt: row.updatedAt };
}

/** `action` equals the filter's and is none of the excluded ones (MUT-223); the same shape as entityTypeWhere. */
function actionWhere(filter: AuditFilter): { action?: Prisma.StringFilter } {
  const excluded = filter.excludeActions ?? [];
  if (!filter.action && excluded.length === 0) return {};
  return { action: { ...(filter.action ? { equals: filter.action } : {}), ...(excluded.length ? { notIn: [...excluded] } : {}) } };
}

/** `entityType` equals the filter's and is none of the excluded ones (MUT-42). */
function entityTypeWhere(filter: AuditFilter): { entityType?: Prisma.StringFilter } {
  const excluded = filter.excludeEntityTypes ?? [];
  if (!filter.entityType && excluded.length === 0) return {};
  return { entityType: { ...(filter.entityType ? { equals: filter.entityType } : {}), ...(excluded.length ? { notIn: [...excluded] } : {}) } };
}

type PrismaApiKey = Prisma.ApiKeyGetPayload<Record<string, never>>;
type Tx = Prisma.TransactionClient;

// ---- MUT-1800 (ADR-529): supplier credit helpers ----------------------------------------------------------------------

const SUPPLIER_CREDIT_WITH_ROWS = { applications: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }, receipts: { select: { id: true } } } satisfies Prisma.SupplierCreditInclude;

function toSupplierCredit(row: Prisma.SupplierCreditGetPayload<object>): SupplierCreditRecord {
  return { ...row, status: row.status as SupplierCreditStatus };
}

function supplierCreditViewOf(row: Prisma.SupplierCreditGetPayload<{ include: typeof SUPPLIER_CREDIT_WITH_ROWS }>): SupplierCreditView {
  const { applications, receipts, ...credit } = row;
  return { credit: toSupplierCredit(credit), applications, receiptId: receipts[0]?.id ?? null };
}

async function supplierCreditViewTx(tx: Tx | PrismaClient, organizationId: string, id: string): Promise<SupplierCreditView | null> {
  const row = await tx.supplierCredit.findFirst({ where: { id, organizationId }, include: SUPPLIER_CREDIT_WITH_ROWS });
  return row ? supplierCreditViewOf(row) : null;
}

async function supplierCreditTargetTx(tx: Tx, organizationId: string, target: SupplierCreditTarget): Promise<ApplicationTarget> {
  if (target.kind === 'bill') return { kind: 'bill', bill: await tx.bill.findFirst({ where: { id: target.id, organizationId } }) };
  const row = await tx.expense.findFirst({ where: { id: target.id, organizationId } });
  const sum = row ? await tx.supplierCreditApplication.aggregate({ where: { organizationId, expenseId: target.id, reversedAt: null }, _sum: { amountMinor: true } }) : null;
  return { kind: 'expense', expense: row as ExpenseRecord | null, creditedMinor: sum?._sum.amountMinor ?? 0n };
}

/** MUT-1826: a credit's receipt still in To review is filed by it (the filing CHECK allows FILED with only the credit). */
async function fileCreditReceiptTx(tx: Tx, creditId: string): Promise<void> {
  await tx.expenseReceipt.updateMany({ where: { supplierCreditId: creditId, filingStatus: 'TO_REVIEW' }, data: { filingStatus: 'FILED', version: { increment: 1 } } });
}

/** Writes one application and moves the sums and statuses with it, in the caller's transaction (checked first). */
async function writeCreditApplicationTx(tx: Tx, credit: SupplierCreditRecord, target: SupplierCreditTarget, amountMinor: bigint, userId: string, at: Date): Promise<SupplierCreditApplicationRecord> {
  const application = (await tx.supplierCreditApplication.create({
    data: { organizationId: credit.organizationId, creditId: credit.id, billId: target.kind === 'bill' ? target.id : null, expenseId: target.kind === 'expense' ? target.id : null, amountMinor, appliedOn: credit.issueDate, createdByUserId: userId, createdAt: at },
  })) as SupplierCreditApplicationRecord;
  const applied = credit.appliedMinor + amountMinor;
  await tx.supplierCredit.update({ where: { id: credit.id }, data: { appliedMinor: applied, status: creditStatusFor({ amountMinor: credit.amountMinor, appliedMinor: applied }), version: { increment: 1 }, updatedAt: at } });
  if (target.kind === 'bill') {
    const bill = await tx.bill.findUniqueOrThrow({ where: { id: target.id } });
    const credited = bill.creditedMinor + amountMinor;
    await tx.bill.update({ where: { id: target.id }, data: { creditedMinor: credited, status: billStatusFor({ ...bill, creditedMinor: credited }), version: { increment: 1 }, updatedAt: at } });
  }
  return application;
}

async function creditsOnTx(tx: Tx | PrismaClient, organizationId: string, on: { billId: string } | { expenseId: string }): Promise<SupplierCreditOnTarget[]> {
  const rows = await tx.supplierCreditApplication.findMany({ where: { organizationId, reversedAt: null, ...on }, include: { credit: { include: { receipts: { select: { id: true } } } } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  return rows.map(({ credit: { receipts, ...credit }, ...application }) => ({ application, credit: toSupplierCredit(credit), receiptId: receipts[0]?.id ?? null }));
}

/** R13: a big account's delete outlasts Prisma's 5 s default; the run's own 200 s budget still bounds it. */
const PURGE_TX_OPTIONS = { timeout: 120_000, maxWait: 10_000 } as const;

/** MUT-333: the shared rule (accounts/purge-plan.ts) over the rows Postgres holds now. */
async function purgeDecisionIn(db: Tx | PrismaClient, userId: string): Promise<PurgeDecision> {
  const profiles = await db.organization.findMany({
    where: { OR: [{ memberships: { some: { userId } } }, { ownerUserId: userId }, { personalOwnerUserId: userId }] },
    select: { id: true, ownerUserId: true, personalOwnerUserId: true, profileType: true },
  });
  const created = profiles.filter((p) => p.ownerUserId === userId || p.personalOwnerUserId === userId).map((p) => p.id);
  const others = await db.membership.findMany({
    where: { organizationId: { in: created }, userId: { not: userId } },
    select: { organizationId: true, userId: true, role: true, createdAt: true, user: { select: { status: true, deleteAfter: true } } },
  });
  const othersOf = (organizationId: string): PurgeCandidate[] =>
    others
      .filter((m) => m.organizationId === organizationId)
      .map((m) => ({ userId: m.userId, role: m.role, status: m.user.status, deleteAfter: m.user.deleteAfter, membershipCreatedAt: m.createdAt }));
  return decidePurge(userId, profiles, othersOf);
}

/**
 * MUT-100 review D2: locks the posted receivables a write was planned from (in id order) and reports whether any is
 * gone or moved since — for an outcome, a credit landing between the commit's compose and this write would otherwise
 * bill against an upfront that no longer stands; for a reduction (MUT-480 R3), the outstanding the partner saw. Allocations and reversals lock receivables in request order, so a
 * deadlock with one is possible; `asStaleOnLockConflict` turns it into a retryable `stale` instead of a 500.
 */
async function receivablesMoved(tx: Tx, organizationId: string, seen: ReadonlyArray<{ id: string; version: number }>): Promise<boolean> {
  if (seen.length === 0) return false;
  const ids = [...seen.map((s) => s.id)].sort();
  const rows = await tx.$queryRaw<Array<{ id: string; version: number }>>`SELECT "id"::text AS "id", "version" FROM "receivables" WHERE "id" = ANY(${ids}::uuid[]) AND "organizationId" = ${organizationId}::uuid ORDER BY "id" FOR UPDATE`;
  const now = new Map(rows.map((r) => [r.id, r.version]));
  return seen.some((s) => now.get(s.id) !== s.version);
}

/** A lock conflict becomes the store's LockConflict (MUT-130), so the routes answer 409, not 500; anything else passes through. */
function asLockConflict(err: unknown): unknown {
  return isLockConflict(err) ? new LockConflict() : err;
}

/** MUT-443 (review 1): Prisma closed an interactive transaction that ran past its time limit; it rolled back whole. */
export function isTransactionTimeout(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2028';
}

/** Postgres aborted the transaction to break a deadlock or a serialization conflict (40P01 / 40001): safe to retry. */
export function isLockConflict(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (err.code === 'P2034') return true;
  const dbCode = (err.meta as { code?: unknown } | undefined)?.code;
  return err.code === 'P2010' && (dbCode === '40P01' || dbCode === '40001');
}

/** The agreement columns a contingency outcome (or its correction) writes, with the totals and the version bump. */
function outcomeData(input: OutcomeWriteInput, at: Date): Prisma.AgreementUpdateManyMutationInput {
  return {
    outcome: input.outcome,
    outcomeDate: input.outcomeDate,
    awardedAmountMinor: input.awardedAmountMinor,
    outcomeNote: input.outcomeNote,
    commissionRateBasisPoints: input.commissionRateBasisPoints,
    upfrontTreatment: input.upfrontTreatment,
    outcomeRecordedAt: at,
    ...input.totals,
    version: { increment: 1 },
    updatedAt: at,
  };
}

/** Row lock so capacity checks and sum updates serialise per receivable. */
/** MUT-507: `customers.create` inside a caller's transaction (approval creates an unknown client with its Owed). */
async function createCustomerTx(tx: Tx, input: CreateCustomerInput, at: Date, reference?: ExternalReferenceInput): Promise<CustomerRecord> {
  const row = await tx.customer.create({ data: { ...input, createdAt: at, updatedAt: at } });
  if (reference) await tx.externalReference.create({ data: { organizationId: input.organizationId, entityType: 'CUSTOMER', entityId: row.id, ...reference, createdAt: at } });
  return row;
}

/**
 * `receivables.credit`'s write inside a caller's transaction (MUT-507: an approved credit note). The caller has checked
 * the receivable is a live one of the profile and not an issued document's (MUT-568).
 */
async function creditTx(tx: Tx, organizationId: string, receivableId: string, input: CreditInput, at: Date): Promise<{ receivable: ReceivableRecord; credit: CreditRecord }> {
  await lockOpenPeriod(tx, organizationId, [input.effectiveDate]);
  const r = await lockReceivable(tx, receivableId);
  if (r.status !== 'OPEN' || input.amountMinor > r.grossMinor - r.paidMinor - r.creditedMinor) throw new InsufficientCapacity(receivableId);
  const credit = await tx.receivableCredit.create({ data: { organizationId, receivableId, ...input, createdAt: at } });
  const receivable = await settleReceivable(tx, receivableId, { creditedMinor: { increment: input.amountMinor } });
  return { receivable, credit };
}

/**
 * MUT-647's attach inside a caller's transaction. MUT-507: a part is refused only by a live whole row; a whole row by
 * any live row. With `file` the INVOICE attachment is written with the link; with null the link points at the profile's
 * live INVOICE attachment already stored (ForeignKeyViolation when there is none). A race on a whole row throws P2002.
 */
async function attachExternalTx(tx: Tx, input: AttachExternalInvoiceInput, file: ExternalInvoiceFileInput | null): Promise<{ kind: 'attached'; record: ExternalInvoiceRecord } | { kind: 'exists'; record: ExternalInvoiceRecord }> {
  const part = input.part ?? false;
  const live = await tx.externalInvoice.findFirst({ where: { organizationId: input.organizationId, entryKind: input.entryKind, entryId: input.entryId, removedAt: null, ...(part ? { part: false } : {}) } });
  if (live) return { kind: 'exists', record: toExternal(live) };
  if (file) {
    await tx.attachment.create({ data: { id: input.attachmentId, organizationId: input.organizationId, kind: 'INVOICE', ...file, invoiceNumber: input.number, invoiceDate: input.documentDate, status: 'READY', createdAt: input.createdAt, completedAt: input.createdAt } });
  } else {
    const stored = await tx.attachment.findFirst({ where: { id: input.attachmentId, organizationId: input.organizationId, kind: 'INVOICE', deletedAt: null }, select: { id: true } });
    if (!stored) throw new ForeignKeyViolation('external_invoices.attachmentId');
  }
  const created = await tx.externalInvoice.create({ data: { ...input, part, docType: input.docType ?? null } });
  return { kind: 'attached', record: toExternal(created) };
}

async function lockReceivable(tx: Tx, receivableId: string): Promise<{ id: string; organizationId: string; status: string; grossMinor: bigint; paidMinor: bigint; creditedMinor: bigint; writtenOffMinor: bigint }> {
  const rows = await tx.$queryRaw<Array<{ id: string; organizationId: string; status: string; grossMinor: bigint; paidMinor: bigint; creditedMinor: bigint; writtenOffMinor: bigint }>>`SELECT "id", "organizationId", "status", "grossMinor", "paidMinor", "creditedMinor", "writtenOffMinor" FROM "receivables" WHERE "id" = ${receivableId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new ForeignKeyViolation('payment_allocations.receivableId');
  return row;
}

/**
 * Locks every receivable a write will touch, in id order: the order the contingency outcome writes lock the upfront
 * receivables (`receivablesMoved`), so a payment write and an outcome write can't deadlock (MUT-130). The caller then
 * works in its own order on rows it already holds.
 */
/** MUT-2560: this organization's payments among `ids`, their rows locked in id order. */
async function lockPaymentsInIdOrder(tx: Tx, organizationId: string, ids: readonly string[]): Promise<Map<string, PaymentRecord>> {
  for (const id of [...ids].sort()) await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  const rows = await tx.payment.findMany({ where: { id: { in: [...ids] }, organizationId } });
  return new Map(rows.map((p) => [p.id, p]));
}

async function lockReceivablesInIdOrder(tx: Tx, receivableIds: readonly string[]): Promise<void> {
  for (const id of [...new Set(receivableIds)].sort()) await lockReceivable(tx, id);
}

/** Applies a sum change, then recomputes status from the sums and bumps the version. */
async function settleReceivable(tx: Tx, receivableId: string, data: Prisma.ReceivableUpdateInput): Promise<ReceivableRecord> {
  await tx.receivable.update({ where: { id: receivableId }, data });
  const r = await tx.receivable.findUniqueOrThrow({ where: { id: receivableId } });
  const status = r.grossMinor - r.paidMinor - r.creditedMinor - r.writtenOffMinor > 0n ? 'OPEN' : 'SETTLED';
  return tx.receivable.update({ where: { id: receivableId }, data: { status, version: { increment: 1 } } });
}

/**
 * Payment + allocations + receivable sums/status + number, inside the
 * caller's transaction (the `settleReceivable(tx, ...)` idiom). The public
 * `payments.create` wraps this in its own `$transaction` with the year-counter
 * retry; MUT-66 composes this directly inside its own transaction alongside
 * other writes (e.g. deleting an inbox row), so "file" is atomic.
 */
/**
 * MUT-478: the next CHG-YYYY-NNNN for a receivable posting on `postingDate`, inside the posting transaction. The
 * counter row's lock serialises concurrent posts in one organization-year, and a rolled-back post takes its
 * increment with it, so numbers stay gap-free (as payment numbers do below).
 */
async function nextReceivableNumberTx(tx: Tx, organizationId: string, postingDate: string): Promise<string> {
  // MUT-1452: every new Owed takes its number here, so this is where one dated in a closed month is refused.
  await lockOpenPeriod(tx, organizationId, [postingDate]);
  const year = ledgerYear(postingDate);
  const counter = await tx.receivableCounter.upsert({
    where: { organizationId_year: { organizationId, year } },
    create: { organizationId, year, next: 1 },
    update: { next: { increment: 1 } },
  });
  return receivableNumber(year, counter.next);
}

/** MUT-2763: up the chain of corrections to the payment it all began with. */
async function firstReplacedBy(db: Pick<Tx, 'payment'>, organizationId: string, paymentId: string): Promise<string> {
  const seen = new Set([paymentId]);
  for (let id = paymentId; ; ) {
    const above = (await db.payment.findFirst({ where: { id, organizationId }, select: { replacesPaymentId: true } }))?.replacesPaymentId;
    if (!above || seen.has(above)) return id;
    seen.add(above);
    id = above;
  }
}

/** MUT-2763: the payment that stands for this money: from the first payment, down every correction of it, one read per step. */
async function standingReplacementOf(db: Pick<Tx, 'payment'>, organizationId: string, paymentId: string): Promise<PaymentRecord | null> {
  for (let named = [await firstReplacedBy(db, organizationId, paymentId)]; named.length > 0; ) {
    const next = await db.payment.findMany({ where: { organizationId, replacesPaymentId: { in: named } } });
    const standing = next.find((p) => p.status === 'POSTED');
    if (standing) return standing;
    named = next.map((p) => p.id);
  }
  return null;
}

async function createPaymentTx(tx: Tx, input: CreatePaymentInput, at: Date): Promise<{ payment: PaymentRecord; allocations: AllocationRecord[] }> {
  await assertPaymentRefsTx(tx, input);
  return insertPaymentTx(tx, input, await nextPaymentNumberTx(tx, input.organizationId, input.receivedOn), at);
}

/** The customer and project a new payment names belong to its organization. */
async function assertPaymentRefsTx(tx: Tx, input: CreatePaymentInput): Promise<void> {
  if (input.customerId) {
    const customer = await tx.customer.findFirst({ where: { id: input.customerId, organizationId: input.organizationId }, select: { id: true } });
    if (!customer) throw new ForeignKeyViolation('payments.customerId');
  }
  if (input.projectId) {
    const project = await tx.project.findFirst({ where: { id: input.projectId, organizationId: input.organizationId }, select: { id: true } });
    if (!project) throw new ForeignKeyViolation('payments.projectId');
  }
}

/**
 * The next PAY-YYYY-NNNN for a payment received on `receivedOn`. The counter row's lock serialises payments in one
 * organization-year, and a rolled-back write takes its increment with it, so numbers stay gap-free. MUT-443 (R1): split
 * out so `correct` takes it before the receivable locks, in the order `create` does.
 */
async function nextPaymentNumberTx(tx: Tx, organizationId: string, receivedOn: string): Promise<string> {
  // MUT-1452: every new Received takes its number here (corrections and document lines included).
  await lockOpenPeriod(tx, organizationId, [receivedOn]);
  const year = Number(receivedOn.slice(0, 4));
  const counter = await tx.paymentCounter.upsert({
    where: { organizationId_year: { organizationId, year } },
    create: { organizationId, year, next: 1 },
    update: { next: { increment: 1 } },
  });
  return `PAY-${year}-${String(counter.next).padStart(4, '0')}`;
}

/** Inserts a numbered payment and its allocations (capacity checked under row locks). */
async function insertPaymentTx(tx: Tx, input: CreatePaymentInput, number: string, at: Date, allowDocumentOwned = false): Promise<{ payment: PaymentRecord; allocations: AllocationRecord[] }> {
  const { allocations: requested, cheque, ...rest } = input;
  const payment = await tx.payment.create({ data: { ...rest, number, allocatedMinor: 0n, status: 'POSTED', createdAt: at, updatedAt: at } });
  // MUT-1443: its cheque, in the same transaction.
  // MUT-1322: a cheque is for the money handed over, never the part withheld at source.
  if (cheque) await insertChequeTx(tx, { organizationId: payment.organizationId, direction: 'RECEIVED', owner: { paymentId: payment.id }, amountMinor: payment.amountMinor - payment.withheldMinor, currency: payment.currency, createdByUserId: payment.createdByUserId }, cheque, at);
  const allocations = await applyAllocations(tx, payment, requested, at, allowDocumentOwned);
  const fresh = await tx.payment.findUniqueOrThrow({ where: { id: payment.id } });
  return { payment: fresh, allocations };
}

/**
 * The reversal's conditional write (reverse and correct): POSTED → REVERSED, allocated zeroed. `expectedVersion` also
 * pins the version (a correction's preview); null for a plain reverse. False when the WHERE missed.
 */
async function markReversedTx(tx: Tx, paymentId: string, expectedVersion: number | null, reason: string, reasonCode: string | null, at: Date): Promise<boolean> {
  const { count } = await tx.payment.updateMany({
    where: { id: paymentId, status: 'POSTED', ...(expectedVersion === null ? {} : { version: expectedVersion }) },
    data: { status: 'REVERSED', reversedAt: at, reversalReason: reason, reversalReasonCode: reasonCode, allocatedMinor: 0n, version: { increment: 1 }, updatedAt: at },
  });
  return count === 1;
}

/** Gives back what a reversed payment's allocations paid. The caller already holds the receivables' locks. */
async function releaseAllocationsTx(tx: Tx, allocations: ReadonlyArray<Pick<AllocationRecord, 'receivableId' | 'amountMinor'>>): Promise<void> {
  for (const a of allocations) await settleReceivable(tx, a.receivableId, { paidMinor: { decrement: a.amountMinor } });
}

/**
 * "Owed", inside the caller's transaction (same idiom as `createPaymentTx`
 * above). The public `receivables.createAdjustment` wraps this in its own
 * `$transaction`; MUT-66 composes it directly inside its own.
 */
async function createAdjustmentTx(tx: Tx, input: CreateAdjustmentReceivableInput, at: Date): Promise<ReceivableRecord> {
  const customer = await tx.customer.findFirst({ where: { id: input.customerId, organizationId: input.organizationId }, select: { id: true } });
  if (!customer) throw new ForeignKeyViolation('receivables.customerId');
  if (input.projectId) {
    const project = await tx.project.findFirst({ where: { id: input.projectId, organizationId: input.organizationId }, select: { id: true } });
    if (!project) throw new ForeignKeyViolation('receivables.projectId');
  }
  return tx.receivable.create({
    data: {
      organizationId: input.organizationId,
      number: await nextReceivableNumberTx(tx, input.organizationId, input.postingDate),
      customerId: input.customerId,
      projectId: input.projectId,
      agreementId: null,
      origin: 'ADJUSTMENT',
      originId: null,
      currency: input.currency,
      netMinor: input.netMinor,
      vatMinor: input.vatMinor,
      grossMinor: input.grossMinor,
      vatTreatment: input.vatTreatment,
      vatRateBasisPoints: input.vatRateBasisPoints,
      dueDate: input.dueDate,
      postingDate: input.postingDate,
      postedAt: input.postedAt,
      title: input.title,
      createdByUserId: input.createdByUserId,
      ...(input.pricesIncludeVat !== undefined ? { pricesIncludeVat: input.pricesIncludeVat } : {}),
      createdAt: at,
    },
  });
}

/** Allocation rows + receivable sums + payment allocated total, all inside the caller's transaction; capacity checked under row locks. */
/** Hex, so everything that starts with the prefix sorts before `<prefix>g`: a range the (organizationId, clientRequestKey) index answers. */
const requestKeyWhere = (key: RequestKeyMatch) => (typeof key === 'string' ? key : { gte: key.prefix, lt: `${key.prefix}g` });

/** None of these entries is an issued invoice's: its payment is only recorded, or taken off, by a document. Call with them locked. */
async function assertNoneInvoicedTx(tx: Tx, on: ReadonlyArray<{ receivableId: string }>): Promise<void> {
  if (on.length === 0) return;
  const owned = await tx.receivable.count({ where: { id: { in: on.map((a) => a.receivableId) }, origin: 'ISSUED_DOCUMENT' } });
  if (owned > 0) throw new ForeignKeyViolation('payment_allocations.receivableId');
}

async function applyAllocations(tx: Tx, payment: PaymentRecord, requested: readonly AllocationInput[], at: Date, allowDocumentOwned = false, clientRequestKey: string | null = null): Promise<AllocationRecord[]> {
  const created: AllocationRecord[] = [];
  let total = 0n;
  await lockReceivablesInIdOrder(tx, requested.map((a) => a.receivableId));
  // MUT-568 (review fix 2): only issuing pays a document's Owed (a 320, or a 400 naming its invoice); any other payment can't.
  if (!allowDocumentOwned) await assertNoneInvoicedTx(tx, requested);
  for (const a of requested) {
    created.push(await allocateRowTx(tx, { organizationId: payment.organizationId, paymentId: payment.id, ...a, ...(clientRequestKey ? { clientRequestKey } : {}) }, at));
    total += a.amountMinor;
  }
  if (created.length > 0) await tx.payment.update({ where: { id: payment.id }, data: { allocatedMinor: { increment: total }, version: { increment: 1 }, updatedAt: at } });
  return created;
}

/**
 * One allocation row and its receivable's sums (`applyAllocations` and MUT-444's placements). Already held, or locked
 * here: the re-read sees the sums an earlier row in the same write moved, and the capacity is checked against them.
 */
async function allocateRowTx(tx: Tx, row: { organizationId: string; paymentId: string; receivableId: string; amountMinor: bigint; clientRequestKey?: string }, at: Date): Promise<AllocationRecord> {
  const r = await lockReceivable(tx, row.receivableId);
  // MUT-2161: the payment's organization, not only the route's reads, decides which receivables it may pay.
  if (r.organizationId !== row.organizationId) throw new ForeignKeyViolation('payment_allocations.receivableId');
  if (r.status !== 'OPEN' || row.amountMinor <= 0n || row.amountMinor > r.grossMinor - r.paidMinor - r.creditedMinor) throw new InsufficientCapacity(row.receivableId);
  const created = await tx.paymentAllocation.create({ data: { ...row, createdAt: at } });
  await settleReceivable(tx, row.receivableId, { paidMinor: { increment: row.amountMinor } });
  return created;
}

/**
 * Bills a line inside the caller's transaction (MUT-444: `postInstallment` and the terms correction share it): the CHG
 * number from its posting year's counter (taken first, posting's own order), the receivable, and the claim. The claim
 * wins only on a live, unposted line at the version read (MUT-480 E1); otherwise AlreadyPosted rolls the receivable back.
 */
async function postInstallmentTx(tx: Tx, agreement: AgreementRecord, line: InstallmentRecord, input: { postingDate: string; dueDate: string; at: Date; expectedVersion: number }): Promise<{ installment: InstallmentRecord; receivable: ReceivableRecord }> {
  const receivable = await tx.receivable.create({
    data: {
      organizationId: agreement.organizationId,
      number: await nextReceivableNumberTx(tx, agreement.organizationId, input.postingDate),
      customerId: agreement.customerId,
      projectId: agreement.projectId,
      agreementId: agreement.id,
      origin: 'INSTALLMENT',
      originId: line.id,
      currency: agreement.currency,
      netMinor: line.netMinor,
      vatMinor: line.vatMinor,
      grossMinor: line.grossMinor,
      vatTreatment: line.vatTreatment,
      vatRateBasisPoints: line.rateBasisPoints,
      dueDate: input.dueDate,
      postingDate: input.postingDate,
      postedAt: input.at,
      createdAt: input.at,
    },
  });
  // Only the first poster wins, never on a voided line (a correction or cancel voiding it concurrently), and never
  // on a line whose amount changed since it was read (MUT-480 E1).
  const { count } = await tx.installment.updateMany({
    where: { id: line.id, receivableId: null, voidedAt: null, version: input.expectedVersion },
    data: { receivableId: receivable.id, postedAt: input.at, postingDate: input.postingDate, version: { increment: 1 } },
  });
  if (count !== 1) throw new AlreadyPosted();
  return { installment: await tx.installment.findUniqueOrThrow({ where: { id: line.id } }), receivable };
}

/** A planned correction line as its installment row: everything but where it posts. */
function installmentRowOf(line: CorrectionInstallmentInput): Omit<CorrectionInstallmentInput, 'post'> {
  const row: Partial<CorrectionInstallmentInput> = { ...line };
  delete row.post;
  return row as Omit<CorrectionInstallmentInput, 'post'>;
}

/**
 * MUT-444 (ADR-226): the terms correction's transaction body. Every check runs under the lock it needs, in the order
 * agreement → payments → old receivables → CHG counter → installments; a check that fails after the first write
 * throws StaleWrite so the whole transaction rolls back.
 */
async function correctAgreementTx(tx: Tx, organizationId: string, agreementId: string, input: CorrectAgreementInput, at: Date): Promise<CorrectAgreementResult> {
  // 1. The agreement row: serializes this against every other agreement write (reduce, outcomes, cancel, a second correction).
  const lockedAgreement = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "agreements" WHERE "id" = ${agreementId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  if (lockedAgreement.length === 0) return { kind: 'not_found' };
  const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } });
  if (agreement.version !== input.expectedVersion || agreement.status !== 'ACTIVE' || agreement.outcome !== null) return { kind: 'stale' };
  // 2. The moved payments, in id order: still POSTED with the allocated total read (R8). A payment write takes its row before receivables too.
  if (input.payments.length > 0) {
    const ids = input.payments.map((p) => p.id).sort();
    const rows = await tx.$queryRaw<Array<{ id: string; status: string; allocatedMinor: bigint }>>`SELECT "id"::text AS "id", "status"::text AS "status", "allocatedMinor" FROM "payments" WHERE "id" = ANY(${ids}::uuid[]) AND "organizationId" = ${organizationId}::uuid ORDER BY "id" FOR UPDATE`;
    const now = new Map(rows.map((r) => [r.id, r]));
    if (input.payments.some((p) => now.get(p.id)?.status !== 'POSTED' || now.get(p.id)?.allocatedMinor !== p.allocatedMinor)) return { kind: 'stale' };
  }
  // 3. The old receivables, in id order, at the versions read.
  if (await receivablesMoved(tx, organizationId, input.receivables)) return { kind: 'stale' };
  const before = new Map((await tx.receivable.findMany({ where: { id: { in: input.receivables.map((r) => r.id) } }, select: { id: true, status: true } })).map((r) => [r.id, r.status]));

  // 4. The new lines (planned ids, one insert), then their posts: the CHG counter is taken here, before any old line
  //    row is touched (posting's own order). Created a millisecond after the credits, so the statement reads old charge,
  //    credit, repost on the shared date (D5 B).
  if (input.newInstallments.length > 0) await tx.installment.createMany({ data: input.newInstallments.map(installmentRowOf).map((row) => ({ ...row, organizationId, agreementId })) });
  const posted = new Map<string, ReceivableRecord>();
  const posts = input.newInstallments.filter((i) => i.post).sort((x, y) => (x.post!.postingDate < y.post!.postingDate ? -1 : x.post!.postingDate > y.post!.postingDate ? 1 : x.position - y.position));
  for (const line of posts) {
    const fresh = await tx.installment.findUniqueOrThrow({ where: { id: line.id } });
    posted.set(line.id, (await postInstallmentTx(tx, agreement, fresh, { ...line.post!, at: new Date(at.getTime() + 1), expectedVersion: fresh.version })).receivable);
  }
  // MUT-2845: a receipt or an invoice issued since the plan was read keeps its charge (the payments' rows are locked above).
  if ((await documentedReceivablesOf(tx, organizationId, input.receivables.map((r) => r.id))).length > 0) throw new StaleWrite();
  for (const k of input.keeps) {
    const { count } = await tx.installment.updateMany({ where: { id: k.id, agreementId, voidedAt: null, version: k.expectedVersion }, data: { position: k.position, version: { increment: 1 } } });
    if (count !== 1) throw new StaleWrite();
  }
  // 5. Every replaced line voided, each on the version and receivable it was read with (per row, so a miss is attributable).
  for (const v of input.voids) {
    const { count } = await tx.installment.updateMany({ where: { id: v.id, agreementId, voidedAt: null, receivableId: v.receivableId, version: v.expectedVersion }, data: { voidedAt: at, version: { increment: 1 } } });
    if (count !== 1) throw new StaleWrite();
  }
  // 6. The releases: one statement, then the old receivables' sums (their locks are held).
  if (input.releases.length > 0) {
    const ids = input.releases.map((x) => x.allocationId);
    const { count } = await tx.paymentAllocation.updateMany({ where: { id: { in: ids }, organizationId, releasedAt: null }, data: { releasedAt: at } });
    if (count !== input.releases.length) throw new StaleWrite();
    const rows = new Map((await tx.paymentAllocation.findMany({ where: { id: { in: ids } } })).map((a) => [a.id, a]));
    if (input.releases.some((x) => { const a = rows.get(x.allocationId); return !a || a.paymentId !== x.paymentId || a.receivableId !== x.receivableId || a.amountMinor !== x.amountMinor || !input.payments.some((p) => p.id === x.paymentId); })) throw new StaleWrite();
    await releaseAllocationsTx(tx, input.releases);
  }
  // 7. The credits: each the remainder, with nothing paid left on it (D3), dated its own posting date (D5 B).
  await lockOpenPeriod(tx, organizationId, input.credits.map((c) => c.effectiveDate));
  const credits: CreditRecord[] = [];
  for (const c of input.credits) {
    const r = await tx.receivable.findUniqueOrThrow({ where: { id: c.receivableId } });
    if (r.paidMinor !== 0n || c.amountMinor <= 0n || c.amountMinor !== r.grossMinor - r.creditedMinor) throw new StaleWrite();
    credits.push(await tx.receivableCredit.create({ data: { organizationId, receivableId: c.receivableId, amountMinor: c.amountMinor, netMinor: c.netMinor, vatMinor: c.vatMinor, effectiveDate: c.effectiveDate, ...input.credit, createdAt: at } }));
    await settleReceivable(tx, c.receivableId, { creditedMinor: { increment: c.amountMinor } });
  }
  // 8. The placements on the new charges, then each payment's allocated total (net of what it released) and version.
  const allocations: AllocationRecord[] = [];
  const net = new Map<string, bigint>();
  for (const x of input.releases) net.set(x.paymentId, (net.get(x.paymentId) ?? 0n) - x.amountMinor);
  for (const pl of input.placements) {
    const r = posted.get(pl.installmentId);
    // Review P3: only a payment locked and re-checked in step 2 may be placed (its total and version are set below).
    if (!r || !input.payments.some((p) => p.id === pl.paymentId)) throw new StaleWrite();
    allocations.push(await allocateRowTx(tx, { organizationId, paymentId: pl.paymentId, receivableId: r.id, amountMinor: pl.amountMinor }, at));
    net.set(pl.paymentId, (net.get(pl.paymentId) ?? 0n) + pl.amountMinor);
  }
  const payments: PaymentRecord[] = [];
  for (const p of input.payments) {
    const current = await tx.payment.findUniqueOrThrow({ where: { id: p.id } });
    const allocatedMinor = p.allocatedMinor + (net.get(p.id) ?? 0n);
    if (allocatedMinor < 0n || allocatedMinor > current.amountMinor) throw new StaleWrite();
    payments.push(await tx.payment.update({ where: { id: p.id }, data: { allocatedMinor, version: { increment: 1 }, updatedAt: at } }));
  }
  // 9. The agreement's terms, totals and version (cannot miss under its lock; kept conditional so the invariant stays local), and the CORRECTION row.
  const { count } = await tx.agreement.updateMany({ where: { id: agreementId, version: input.expectedVersion }, data: { ...input.terms, version: { increment: 1 }, updatedAt: at } });
  if (count !== 1) throw new Error('correct: agreement moved under its row lock');
  const supplement = await tx.agreementSupplement.create({ data: { organizationId, agreementId, ...input.supplement, resultingAmountMinor: input.terms.amountMinor, createdAt: at } });
  // 10. Fresh rows; `settled` names every receivable this write moved to SETTLED (R13).
  const after = await tx.receivable.findMany({ where: { id: { in: [...input.receivables.map((r) => r.id), ...[...posted.values()].map((r) => r.id)] } } });
  const settled = after.filter((r) => r.status === 'SETTLED' && before.get(r.id) !== 'SETTLED').map((r) => r.id);
  const byId = new Map(after.map((r) => [r.id, r]));
  return {
    kind: 'updated',
    record: {
      agreement: await tx.agreement.findUniqueOrThrow({ where: { id: agreementId } }),
      supplement,
      installments: await tx.installment.findMany({ where: { agreementId }, orderBy: { position: 'asc' } }),
      credits,
      receivables: [...posted.values()].map((r) => byId.get(r.id)!),
      allocations,
      payments,
      settled,
    },
  };
}

/** Thrown inside the posting transaction to roll back a receivable another poster beat us to. */
class AlreadyPosted extends Error {}

/** MUT-480: a conditional write inside `reduce` missed; thrown to roll back what the transaction already wrote. */
class StaleWrite extends Error {}

export type { AgreementRecord, RetainerChargeRecord, ReceivableRecord };

/** Keyset condition for (createdAt, id) ascending. */
/** MUT-479 (R3): a proposal row's draft column is Prisma's JsonValue; the store hands out the JSON object it wrote. */
function toFeeProposal(row: Prisma.FeeProposalGetPayload<object>): FeeProposalRecord {
  return { ...row, draft: row.draft !== null && typeof row.draft === 'object' && !Array.isArray(row.draft) ? (row.draft as JsonObject) : null };
}

function toFeeProposalOrNull(row: Prisma.FeeProposalGetPayload<object> | null): FeeProposalRecord | null {
  return row ? toFeeProposal(row) : null;
}

function toAuditEvent(r: { id: string; organizationId: string; actorType: AuditEventRecord['actorType']; actorId: string | null; action: string; entityType: string; entityId: string | null; metadata: unknown; requestId: string | null; createdAt: Date }): AuditEventRecord {
  return {
    id: r.id,
    organizationId: r.organizationId,
    actorType: r.actorType,
    actorId: r.actorId,
    action: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    ...(r.metadata && typeof r.metadata === 'object' ? { metadata: r.metadata as JsonObject } : {}),
    requestId: r.requestId,
    createdAt: r.createdAt,
  };
}

/** Each feed kind's money date column (`moneyDateOf` in entries/merge.ts reads the same ones). */
type MoneyDateColumn = 'occurredOn' | 'receivedOn' | 'postingDate';

/**
 * MUT-390: one kind's feed bounds as AND entries — the cursor of either order and the filters, on the kind's money
 * date column. The money-date cursor is `day <= o AND (day < o OR (createdAt <= t AND (createdAt < t OR id < i)))`:
 * the leading `day <= o` is the index range, as `createdAt <= t` is in `feedCursorWhere`.
 */
function feedBounds(dateColumn: MoneyDateColumn, page: FeedPageRequest, moneyCursor: MoneyDateCursor | null, createdAtCursor: PageCursor | null): Array<Record<string, unknown>> {
  const and: Array<Record<string, unknown>> = [];
  if (moneyCursor) {
    and.push({ [dateColumn]: { lte: moneyCursor.occurredOn } }, { OR: [{ [dateColumn]: { lt: moneyCursor.occurredOn } }, feedCursorWhere(moneyCursor)] });
  } else if (createdAtCursor) {
    and.push(feedCursorWhere(createdAtCursor));
  }
  if (page.occurredFrom !== undefined) and.push({ [dateColumn]: { gte: page.occurredFrom } });
  if (page.occurredBefore !== undefined) and.push({ [dateColumn]: { lt: page.occurredBefore } });
  if (page.loggedSince !== undefined) and.push({ createdAt: { gte: page.loggedSince } });
  return and;
}

/**
 * MUT-270: newest first — rows strictly after the cursor in (createdAt, id) descending order, written as
 * `createdAt <= t AND (createdAt < t OR id < i)`. Equivalent to `(createdAt < t) OR (createdAt = t AND id < i)`,
 * but the leading `createdAt <= t` becomes the index range: the plain OR form made Postgres scan and sort the whole
 * organization (store-prisma-entries-plan.test.ts).
 */
function feedCursorWhere(cursor: PageCursor | null): { createdAt?: { lte: Date }; OR?: Array<Record<string, unknown>> } {
  if (!cursor) return {};
  return { createdAt: { lte: cursor.createdAt }, OR: [{ createdAt: { lt: cursor.createdAt } }, { id: { lt: cursor.id } }] };
}

function cursorWhere(page: PageRequest): { OR?: Array<Record<string, unknown>> } {
  if (!page.cursor) return {};
  return {
    OR: [{ createdAt: { gt: page.cursor.createdAt } }, { createdAt: page.cursor.createdAt, id: { gt: page.cursor.id } }],
  };
}

function toPage<T extends { id: string; createdAt: Date }>(rows: T[], page: PageRequest): Page<T> {
  const items = rows.slice(0, page.limit);
  const last = items[items.length - 1];
  const nextCursor = rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id } : null;
  return { items, nextCursor };
}

function toApiKey(row: PrismaApiKey): ApiKeyRecord {
  const parsed = parseScopes(row.scopes);
  const scopes: KeyScope[] = parsed.ok ? parsed.scopes : [];
  return {
    id: row.id,
    organizationId: row.organizationId,
    provider: row.provider,
    name: row.name,
    environment: row.environment,
    prefix: row.prefix,
    keyHash: row.keyHash,
    scopes,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
    revokedReason: row.revokedReason,
  };
}

/** MUT-324: the (userId, version) unique key; true when this call wrote the row, false when it already existed. */
/**
 * A user, their personal organization and its membership (plus a firm's), as `users.create` and MUT-366's
 * `redeemSignup` write them, inside the caller's transaction.
 */
async function insertPerson(
  tx: Prisma.TransactionClient,
  input: Omit<CreateUserInput, 'setupLink'> & { status: UserStatus; emailVerifiedAt: Date | null; trialStartedAt: Date | null; businessAt?: Date | null; privateChosenAt?: Date | null },
) {
  const user = await tx.user.create({
    data: {
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      locale: input.locale,
      status: input.status,
      passwordChangedAt: input.at,
      passwordChosen: input.passwordChosen ?? true,
      signedUpVia: input.signedUpVia ?? null,
      emailVerifiedAt: input.emailVerifiedAt,
      trialStartedAt: input.trialStartedAt,
      businessAt: input.businessAt ?? null,
      privateChosenAt: input.privateChosenAt ?? null,
      createdAt: input.at,
      updatedAt: input.at,
    },
  });
  const personalOrganization = await tx.organization.create({ data: { ...input.personal, personalOwnerUserId: user.id, ownerUserId: user.id, profileType: 'PERSONAL' } });
  const memberships = [];
  for (const organizationId of [personalOrganization.id, ...(input.organizationId ? [input.organizationId] : [])]) {
    const role = organizationId === personalOrganization.id ? 'OWNER' : await newMemberRoleIn(tx, organizationId);
    memberships.push(toMembership(await tx.membership.create({ data: { userId: user.id, organizationId, role, createdAt: input.at } })));
  }
  return { user: toUser(user), memberships, personalOrganization };
}

/**
 * MUT-437 (D15): one agent expense write per person at a time. The lock is held by the transaction's connection while
 * `fn` runs its own queries on the pool; the timeout bounds a stuck run (the agent gets a 5xx and the key is released).
 */
const AGENT_WRITE_LOCK = 437;
const AGENT_WRITE_LOCK_WAIT_MS = 15_000;
/** Lock transactions at once per instance: each holds a connection while its run needs others (db_pool_size 10). */
const AGENT_WRITE_LOCK_SLOTS = 3;

/** MUT-366 (D12): one SIGNUP issue or redeem per address at a time. The first key namespaces the lock to this use. */
const SIGNUP_ADDRESS_LOCK = 366;
async function lockSignupAddress(tx: Prisma.TransactionClient, email: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${SIGNUP_ADDRESS_LOCK}::int, hashtext(${email}))`;
}

/**
 * MUT-2864: whoever set a first password did it by redeeming a setup link, and the redeemed row stays for the account's
 * life. An operator `--lock` clears the password but not that row, so a locked account still counts as claimed.
 */
const NEVER_CLAIMED = { passwordHash: null, setupLinks: { none: { usedAt: { not: null } } } } satisfies Prisma.UserWhereInput;

/**
 * MUT-2865: the accountant's code a reminder's fresh link must carry, with its wrong tries; null = send no reminder. None
 * goes to an account that is disabled or closing, none replaces an operator's open link, and a code from before an
 * operator `--lock` (it stamps passwordChangedAt, as creation does) or locked by wrong tries is not sent again. Under the
 * person's row lock.
 */
async function reminderCodeTx(tx: Prisma.TransactionClient, userId: string, person: { status: string; deleteAfter: Date | null; passwordChangedAt: Date }, at: Date): Promise<{ claimCodeDigest: string; claimCodeAttempts: number } | null> {
  if (person.status !== 'ACTIVE' || person.deleteAfter !== null) return null;
  if ((await tx.accountSetupToken.count({ where: { userId, mailed: false, usedAt: null, cancelledAt: null, expiresAt: { gt: at } } })) > 0) return null;
  const last = await tx.accountSetupToken.findFirst({
    where: { userId, claimCodeDigest: { not: null }, createdAt: { gte: person.passwordChangedAt } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { claimCodeDigest: true, claimCodeAttempts: true },
  });
  return last?.claimCodeDigest && last.claimCodeAttempts < CLAIM_CODE_MAX_ATTEMPTS ? { claimCodeDigest: last.claimCodeDigest, claimCodeAttempts: last.claimCodeAttempts } : null;
}

/** Call it under the person's row lock: a redeem takes that lock first, so a claim can't land after this read. */
async function everClaimed(tx: Prisma.TransactionClient, userId: string, passwordHash: string | null): Promise<boolean> {
  return passwordHash !== null || (await tx.accountSetupToken.count({ where: { userId, usedAt: { not: null } } })) > 0;
}

async function insertTermsAcceptance(tx: Prisma.TransactionClient, userId: string, terms: TermsAcceptanceInput, at: Date): Promise<boolean> {
  const { version, locale, textSha256, surface, clientRelease } = terms;
  const { count } = await tx.termsAcceptance.createMany({ data: [{ userId, version, locale, textSha256, surface, clientRelease, acceptedAt: at }], skipDuplicates: true });
  return count === 1;
}

function toTermsAcceptance(row: Prisma.TermsAcceptanceGetPayload<object>): TermsAcceptanceRecord {
  return {
    userId: row.userId,
    version: row.version,
    locale: row.locale as TermsLocale,
    textSha256: row.textSha256,
    surface: row.surface,
    clientRelease: row.clientRelease,
    acceptedAt: row.acceptedAt,
  };
}

/** MUT-527: `%`, `_` and the escape itself as plain text in a LIKE pattern (Postgres's default escape is `\`). */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/**
 * MUT-527: the rows after `cursor` in the operator list's order (lastSignInAt DESC NULLS LAST, createdAt DESC, id DESC).
 * A signed-in cursor is followed by earlier sign-ins and every never-signed-in row; a never-signed-in cursor only by
 * other never-signed-in rows.
 */
function afterOperatorCursor(cursor: OperatorAccountCursor): Prisma.UserWhereInput {
  const sameSignInLater: Prisma.UserWhereInput = {
    OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }],
  };
  if (cursor.lastSignInAt === null) return { AND: [{ lastSignInAt: null }, sameSignInLater] };
  return {
    OR: [{ lastSignInAt: { lt: cursor.lastSignInAt } }, { AND: [{ lastSignInAt: cursor.lastSignInAt }, sameSignInLater] }, { lastSignInAt: null }],
  };
}

function toUser(row: Prisma.UserGetPayload<object>): UserRecord {
  return {
    id: row.id,
    email: row.email,
    displayName: row.displayName,
    passwordHash: row.passwordHash,
    locale: row.locale as UserLocale,
    status: row.status,
    failedSignIns: row.failedSignIns,
    lockedUntil: row.lockedUntil,
    passwordChangedAt: row.passwordChangedAt,
    passwordChosen: row.passwordChosen,
    signedUpVia: row.signedUpVia === 'DEVICE_CODE' ? 'DEVICE_CODE' : null,
    lastSignInAt: row.lastSignInAt,
    emailVerifiedAt: row.emailVerifiedAt,
    malafatSuggestions: row.malafatSuggestions === null ? null : resolveMalafatSuggestions(row.malafatSuggestions),
    trialPrompt: row.trialPrompt === null ? null : resolveTrialPrompt(row.trialPrompt),
    closure: closureOf(row),
    operatorAt: row.operatorAt,
    businessAt: row.businessAt,
    privateChosenAt: row.privateChosenAt,
    accountantAt: row.accountantAt,
    monthlySummaryMail: monthlySummaryChoiceOf(row.monthlySummaryMail),
    getStartedDismissedAt: row.getStartedDismissedAt,
    booksCheckWindow: booksCheckWindowOf(row.booksCheckWindow),
    defaultProfileId: row.defaultProfileId,
    personalHidden: row.personalHidden,
    phone: row.phone,
    offerMail: row.offerMail === 'OFF' ? 'OFF' : null,
    mailPrefs: mailPrefsOf(row.mailPrefs),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** MUT-333: the CHECK keeps closeRequestedAt and deleteAfter together. */
/** MUT-535: an unknown stored value reads as the default rather than failing every read of the person. */
function monthlySummaryChoiceOf(value: string | null): MonthlySummaryChoice | null {
  return value !== null && (MONTHLY_SUMMARY_CHOICES as readonly string[]).includes(value) ? (value as MonthlySummaryChoice) : null;
}

/** MUT-1654: an unknown stored value reads as the default. */
function booksCheckWindowOf(value: string | null): BooksCheckWindow | null {
  return parseBooksCheckWindow(value);
}

function closureOf(row: Prisma.UserGetPayload<object>): UserRecord['closure'] {
  if (row.closeRequestedAt === null || row.deleteAfter === null) return null;
  return {
    requestedAt: row.closeRequestedAt,
    deleteAfter: row.deleteAfter,
    endedSubscriptionIds: [...row.closeEndedSubscriptionIds],
    purgeStartedAt: row.purgeStartedAt,
    purgeLastTriedAt: row.purgeLastTriedAt,
  };
}

function toSetupLink(row: Prisma.AccountSetupTokenGetPayload<object>): AccountSetupTokenRecord {
  return row.purpose === 'SIGNUP' ? toSignupLink(row) : toPersonSetupLink(row);
}

function setupLinkFields(row: Prisma.AccountSetupTokenGetPayload<object>) {
  return { id: row.id, tokenDigest: row.tokenDigest, mailed: row.mailed, createdAt: row.createdAt, expiresAt: row.expiresAt, usedAt: row.usedAt, cancelledAt: row.cancelledAt };
}

/** The table's CHECKs guarantee the shape; a row that breaks it is a bug, not a state to handle. */
function toPersonSetupLink(row: Prisma.AccountSetupTokenGetPayload<object>): PersonSetupLinkRecord {
  if (row.purpose === 'SIGNUP' || row.userId === null) throw new Error(`account_setup_tokens ${row.id} is not a person's link`);
  return { ...setupLinkFields(row), purpose: row.purpose, userId: row.userId, email: null, locale: null };
}

function toSignupLink(row: Prisma.AccountSetupTokenGetPayload<object>): SignupLinkRecord {
  if (row.purpose !== 'SIGNUP' || row.email === null || row.locale === null) throw new Error(`account_setup_tokens ${row.id} is not a signup link`);
  return { ...setupLinkFields(row), purpose: 'SIGNUP', userId: null, email: row.email, locale: row.locale as UserLocale, domainClass: row.domainClass, domainReasons: row.domainReasons ?? [], partnerLinkId: row.partnerLinkId, wantedPlan: wantedPlanOf(row), acquisition: sanitizeSiteAcquisition(row.acquisition), consent: signupConsentOf(row.consent) };
}

/** MUT-365: the CHECK keeps plan and period both set or both null, each from its list. */
function wantedPlanOf(row: Prisma.AccountSetupTokenGetPayload<object>): WantedPlan | null {
  return row.wantedPlan && row.wantedPeriod ? { plan: row.wantedPlan as PlanName, period: row.wantedPeriod as WantedPlan['period'] } : null;
}

function toSignupReview(row: Prisma.SignupReviewGetPayload<object>): SignupReviewRecord {
  return {
    id: row.id,
    userId: row.userId,
    domain: row.domain,
    classification: row.classification,
    reasons: row.reasons ?? [],
    createdAt: row.createdAt,
    notifiedAt: row.notifiedAt,
    decidedAt: row.decidedAt,
    decision: row.decision,
    decidedBy: row.decidedBy,
  };
}

/** MUT-367 (D12): thrown inside a decline's transaction to roll it back when the account holds more than its shell. */
class AccountNotEmpty extends Error {}

function toSession(row: Prisma.SessionGetPayload<object>): SessionRecord {
  return {
    id: row.id,
    userId: row.userId,
    tokenDigest: row.tokenDigest,
    kind: row.kind,
    createdAt: row.createdAt,
    credentialsVerifiedAt: row.credentialsVerifiedAt,
    lastSeenAt: row.lastSeenAt,
    idleExpiresAt: row.idleExpiresAt,
    absoluteExpiresAt: row.absoluteExpiresAt,
    revokedAt: row.revokedAt,
    revokedReason: row.revokedReason,
    userAgent: row.userAgent,
    passkeyId: row.passkeyId,
    stepUpAt: row.stepUpAt,
    twoFactorAt: row.twoFactorAt,
    confirmedAt: row.confirmedAt,
  };
}

function toTwoFactor(row: Prisma.TwoFactorGetPayload<object>): TwoFactorRecord {
  return {
    userId: row.userId,
    method: row.method,
    totpSecretSealed: row.totpSecretSealed,
    lastUsedStep: row.lastUsedStep === null ? null : Number(row.lastUsedStep),
    failures: row.failures,
    failuresSince: row.failuresSince,
    lockedUntil: row.lockedUntil,
    enabledAt: row.enabledAt,
    updatedAt: row.updatedAt,
  };
}

function toTwoFactorChallenge(row: Prisma.TwoFactorChallengeGetPayload<object>): TwoFactorChallengeRecord {
  return {
    id: row.id,
    userId: row.userId,
    tokenDigest: row.tokenDigest,
    purpose: row.purpose,
    method: row.method,
    sessionKind: row.sessionKind,
    firstStep: (row.firstStep as TwoFactorFirstStep | null) ?? null,
    passwordChangedAt: row.passwordChangedAt,
    linkId: row.linkId,
    pendingSecretSealed: row.pendingSecretSealed,
    codeDigest: row.codeDigest,
    codeSentAt: row.codeSentAt,
    codesSent: row.codesSent,
    attempts: row.attempts,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt,
  };
}

function toPasskey(row: Prisma.PasskeyGetPayload<object>): PasskeyRecord {
  return {
    id: row.id,
    userId: row.userId,
    credentialId: row.credentialId,
    publicKey: new Uint8Array(row.publicKey),
    signCount: Number(row.signCount),
    transports: row.transports,
    deviceType: row.deviceType as PasskeyDeviceType,
    backedUp: row.backedUp,
    aaguid: row.aaguid,
    name: row.name,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  };
}

function toMembership(row: Prisma.MembershipGetPayload<object>): MembershipRecord {
  const given = row.moneyRightAt ? { moneyRight: row.moneyRight, moneyRightByUserId: row.moneyRightByUserId, moneyRightAt: row.moneyRightAt } : {};
  const made = row.ownerThroughMalafatAt ? { ownerThroughMalafatAt: row.ownerThroughMalafatAt } : {};
  return { userId: row.userId, organizationId: row.organizationId, role: row.role, createdAt: row.createdAt, ...given, ...made };
}

function toBarmajiyatIdentity(row: { id: string; uid: string; userId: string; proof: string; linkedAt: Date; email: string | null }): BarmajiyatIdentityRecord {
  return { id: row.id, uid: row.uid, userId: row.userId, proof: row.proof as IdentityProof, linkedAt: row.linkedAt, email: row.email };
}

function mapNullable<A, B>(value: A | null, fn: (a: A) => B): B | null {
  return value === null ? null : fn(value);
}

/** MUT-1102: a pilot_end_notices row; stage, channel and outcome are CHECKed text (the migration). */
function toPilotEndNotice(row: Prisma.PilotEndNoticeGetPayload<object>): PilotEndNoticeRecord {
  return {
    id: row.id,
    userId: row.userId,
    grantId: row.grantId,
    stage: row.stage as PilotEndNoticeStage,
    channel: row.channel as PilotEndNoticeChannel,
    outcome: row.outcome as PilotEndNoticeOutcome,
    reason: row.reason,
    at: row.at,
  };
}

/** MUT-992 (ADR-396): the attachment kinds the API serves; payroll's kinds share the table and are never these. */
// MUT-2012: business papers' files share the table too.
const API_FILE = { kind: { notIn: [...PAYROLL_FILE_KINDS, 'BUSINESS_PAPER', 'CASE_EVIDENCE', 'REQUESTED_DOCUMENT'] } } satisfies Prisma.AttachmentWhereInput;

/**
 * MUT-2547: a live, uploaded file on nothing: a paper (MUT-2176) that is on no issued document. Only papers: a cheque's
 * photo and an invoice attached to an income with no customer have no owner on their own row either, but the cheque and the
 * link point at them, and Unassigned can delete a file for good.
 */
const UNPLACED = { ...API_FILE, status: 'READY', deletedAt: null, paperKind: { not: null }, customerId: null, projectId: null, paymentId: null, issuedDocumentId: null } satisfies Prisma.AttachmentWhereInput;

type AttachmentRow = Omit<AttachmentRecord, 'kind'> & { kind: string; employeeId?: string | null };

/** A row `API_FILE` already narrowed to the API's kinds. */
function asAttachment(row: AttachmentRow): AttachmentRecord {
  const { employeeId: _employeeId, ...rest } = row;
  void _employeeId;
  return rest as AttachmentRecord;
}

const asAttachmentOrNull = (row: AttachmentRow | null): AttachmentRecord | null => (row ? asAttachment(row) : null);

function isUniqueViolation(err: unknown): err is Prisma.PrismaClientKnownRequestError {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';
}

/** A Stripe metadata user id is free text; only a UUID is looked up (the `::uuid` cast would throw otherwise). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---- MUT-568 (ADR-260): the issuing core's transaction -----------------------------------------------------------

/** A refusal found inside the issue transaction: thrown so the counter's increment rolls back with everything else. */
class IssueRefused extends Error {
  constructor(readonly result: Exclude<IssueResult, { kind: 'issued' }>) {
    super(result.kind);
  }
}

type IssuedRow = Prisma.IssuedDocumentGetPayload<object>;
type IssuedLineRow = Prisma.IssuedDocumentLineGetPayload<object>;
type IssuedPaymentLineRow = Prisma.IssuedDocumentPaymentLineGetPayload<object>;

/** MUT-1481: a payment line as the document keeps it (the cheque columns are the cheque as printed). */
function toPaymentLine(r: IssuedPaymentLineRow): IssuedPaymentLine {
  const cheque = r.chequeNumber && r.chequeBankCode && r.chequeBranch && r.chequeAccount && r.chequeMaturityOn ? { number: r.chequeNumber, bankCode: r.chequeBankCode, branch: r.chequeBranch, account: r.chequeAccount, maturityOn: r.chequeMaturityOn } : null;
  return { index: r.index, method: r.method, amountMinor: r.amountMinor, receivedOn: r.receivedOn, reference: r.reference, cheque, cardLast4: r.cardLast4, cardIssuer: r.cardIssuer, tenderedMinor: r.tenderedMinor, paymentId: r.paymentId, chequeId: r.chequeId };
}

function paymentLineData(documentId: string, organizationId: string, line: IssuedPaymentLine): Prisma.IssuedDocumentPaymentLineCreateManyInput {
  return {
    documentId,
    organizationId,
    index: line.index,
    method: line.method,
    amountMinor: line.amountMinor,
    receivedOn: line.receivedOn,
    reference: line.reference,
    paymentId: line.paymentId,
    chequeId: line.chequeId,
    chequeNumber: line.cheque?.number ?? null,
    chequeBankCode: line.cheque?.bankCode ?? null,
    chequeBranch: line.cheque?.branch ?? null,
    chequeAccount: line.cheque?.account ?? null,
    chequeMaturityOn: line.cheque?.maturityOn ?? null,
    cardLast4: line.cardLast4,
    cardIssuer: line.cardIssuer,
    tenderedMinor: line.tenderedMinor,
  };
}

/** The rows as records, in the order given: their lines (chunked: a whole history can pass Postgres's bind-parameter limit in one IN list) and payment lines. */
export async function issuedRecordsOf(db: Pick<PrismaClient, 'issuedDocumentLine' | 'issuedDocumentPaymentLine'>, organizationId: string, rows: IssuedRow[]): Promise<IssuedDocumentRecord[]> {
  const byDocument = new Map<string, IssuedLineRow[]>();
  for (let i = 0; i < rows.length; i += ISSUED_LINES_CHUNK) {
    const ids = rows.slice(i, i + ISSUED_LINES_CHUNK).map((r) => r.id);
    const lines = await db.issuedDocumentLine.findMany({ where: { organizationId, documentId: { in: ids } }, orderBy: [{ documentId: 'asc' }, { index: 'asc' }] });
    for (const line of lines) byDocument.set(line.documentId, [...(byDocument.get(line.documentId) ?? []), line]);
  }
  const paymentLines = await paymentLinesByDocument(db, rows.map((r) => r.id));
  return rows.map((row) => issuedRecord(row, byDocument.get(row.id) ?? [], paymentLines.get(row.id) ?? []));
}

/** MUT-1481: each document's payment lines, by document id (chunked like the lines: a whole history can be large). */
async function paymentLinesByDocument(db: Pick<PrismaClient, 'issuedDocumentPaymentLine'> | Tx, ids: readonly string[]): Promise<Map<string, IssuedPaymentLineRow[]>> {
  const out = new Map<string, IssuedPaymentLineRow[]>();
  for (let i = 0; i < ids.length; i += ISSUED_LINES_CHUNK) {
    const rows = await db.issuedDocumentPaymentLine.findMany({ where: { documentId: { in: ids.slice(i, i + ISSUED_LINES_CHUNK) as string[] } }, orderBy: [{ documentId: 'asc' }, { index: 'asc' }] });
    for (const r of rows) out.set(r.documentId, [...(out.get(r.documentId) ?? []), r]);
  }
  return out;
}

function toDelivery(row: PrismaIssuedDocumentDelivery): IssuedDeliveryRecord {
  return { ...row, state: row.state as DeliveryRowState };
}

type ConsentDb = Pick<Prisma.TransactionClient, 'digitalDocumentConsent'>;

function toConsent(row: PrismaDigitalDocumentConsent): DigitalConsentRecord {
  return { ...row, contactKind: row.contactKind as DigitalConsentRecord['contactKind'], state: row.state as DigitalConsentRecord['state'], method: row.method as DigitalConsentRecord['method'] };
}

async function latestConsentIn(db: ConsentDb, organizationId: string, contactKind: string, contact: string): Promise<DigitalConsentRecord | null> {
  const row = await db.digitalDocumentConsent.findFirst({ where: { organizationId, contactKind, contact }, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }] });
  return row ? toConsent(row) : null;
}

/** MUT-1184: the same request key replays the first row (a concurrent twin loses the unique index and reads it). */
async function recordConsentIn(db: ConsentDb, organizationId: string, input: DigitalConsentInput, at: Date): Promise<{ record: DigitalConsentRecord; replayed: boolean }> {
  const existing = await db.digitalDocumentConsent.findUnique({ where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } } });
  if (existing) return { record: toConsent(existing), replayed: true };
  try {
    return { record: toConsent(await db.digitalDocumentConsent.create({ data: { ...input, organizationId, recordedAt: at } })), replayed: false };
  } catch (err) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    const winner = await db.digitalDocumentConsent.findUniqueOrThrow({ where: { organizationId_requestKey: { organizationId, requestKey: input.requestKey } } });
    return { record: toConsent(winner), replayed: true };
  }
}

function issuedRecord(row: IssuedRow, lines: IssuedLineRow[], paymentLines: IssuedPaymentLineRow[]): IssuedDocumentRecord {
  const paymentDetails = row.paymentDetails as IssuedDocumentRecord['paymentDetails'];
  return {
    ...row,
    issuer: row.issuer as JsonObject,
    customer: row.customer as JsonObject,
    paymentDetails,
    // MUT-1481: a document the backfill has not reached yet reads its one line from paymentDetails, as the backfill writes it.
    paymentLines: paymentLines.length > 0 ? paymentLines.map(toPaymentLine) : legacyPaymentLines({ paymentDetails, grossMinor: row.grossMinor, paymentId: row.paymentId }),
    // MUT-711: a number issued before the column has no source; the API was the only one then.
    allocationSource: (row.allocationSource ?? (row.allocationNumber ? 'API' : null)) as IssuedDocumentRecord['allocationSource'],
    // MUT-667: the rates leave as canonical 8-decimal strings, never Decimal objects.
    fxRate: row.fxRate === null ? null : row.fxRate.toFixed(8),
    fxRateProposed: row.fxRateProposed === null ? null : row.fxRateProposed.toFixed(8),
    device: row.deviceId !== null && row.deviceNumber !== null && row.deviceName !== null ? { id: row.deviceId, number: row.deviceNumber, name: row.deviceName } : null,
    lines: lines.map((l) => ({ index: l.index, description: l.description, kind: l.kind, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, netMinor: l.netMinor, pricesIncludeVat: l.pricesIncludeVat, vatRateBasisPoints: l.vatRateBasisPoints, vatMinor: l.vatMinor, netBaseMinor: l.netBaseMinor, unit: l.unit })),
  };
}

async function withLines(db: Tx | PrismaClient, row: IssuedRow): Promise<IssuedDocumentRecord> {
  const [lines, paymentLines] = await Promise.all([
    db.issuedDocumentLine.findMany({ where: { documentId: row.id }, orderBy: { index: 'asc' } }),
    db.issuedDocumentPaymentLine.findMany({ where: { documentId: row.id }, orderBy: { index: 'asc' } }),
  ]);
  return issuedRecord(row, lines, paymentLines);
}

/**
 * MUT-1975 (ADR-627): a quote's status on the `issued_document_states` view (alias `s`, documents `d`), as `quoteFacts`
 * (quote.ts) derives it; NULL on every other type. Expired compares the profile's today, as overdue does.
 */
function quoteStatusSql(today: string): Prisma.Sql {
  return Prisma.sql`(CASE WHEN s."docType" <> 'QUOTE' THEN NULL
    WHEN s."quoteCancelled" THEN 'CANCELLED'
    WHEN s."quoteConvertedMinor" >= d."grossMinor" THEN 'CONVERTED'
    WHEN s."quoteConvertedMinor" > 0 THEN 'PARTLY_CONVERTED'
    WHEN s."validUntil" < ${today} THEN 'EXPIRED'
    ELSE 'OPEN' END)`;
}

/** MUT-2545 (ADR-764): `quotePlaceStateOf` on a chain's latest round (`s`, `d`); change both together (the store contract compares them). */
function quotePlaceSql(today: string): Prisma.Sql {
  return Prisma.sql`(CASE WHEN s."quoteCancelled" OR s."quoteConvertedMinor" >= d."grossMinor" THEN 'closed'
    WHEN s."quoteConvertedMinor" > 0 OR EXISTS (SELECT 1 FROM "quote_acceptances" qa WHERE qa."quoteId" = d."id") THEN 'confirmed'
    WHEN EXISTS (SELECT 1 FROM "quote_change_requests" qr WHERE qr."organizationId" = d."organizationId" AND qr."quoteId" = d."id") THEN 'changes_asked'
    WHEN s."validUntil" < ${today} THEN 'closed'
    ELSE 'with_customer' END)`;
}

/** MUT-2545: the latest round of every chain under the page's filters, the state aside. */
function quotePlaceWhere(organizationId: string, filter: Omit<QuotePlaceFilter, 'state'>): Prisma.Sql {
  return Prisma.sql`s."organizationId" = ${organizationId}::uuid AND s."docType" = 'QUOTE'
    AND NOT EXISTS (SELECT 1 FROM "issued_documents" n WHERE n."quoteReplacesId" = d."id")
    ${filter.customerId ? Prisma.sql`AND s."customerId" = ${filter.customerId}::uuid` : Prisma.empty}
    ${filter.from ? Prisma.sql`AND s."documentDate" >= ${filter.from}` : Prisma.empty}
    ${filter.to ? Prisma.sql`AND s."documentDate" <= ${filter.to}` : Prisma.empty}
    ${filter.validFrom ? Prisma.sql`AND s."validUntil" >= ${filter.validFrom}` : Prisma.empty}
    ${filter.validTo ? Prisma.sql`AND s."validUntil" <= ${filter.validTo}` : Prisma.empty}
    ${quoteSearchWhere(filter.q)}`;
}

function quoteSearchWhere(q: string | undefined): Prisma.Sql {
  const search = parseSearch(q);
  if (!search) return Prisma.empty;
  const like = `%${escapeLike(search.text)}%`;
  const amounts = search.amountsMinor.map((a) => Prisma.sql`${a}::bigint`);
  return Prisma.sql`AND (
    d."customer"->>'name' ILIKE ${like} ESCAPE '\\'
    OR d."customerOrderRef" ILIKE ${like} ESCAPE '\\'
    OR EXISTS (SELECT 1 FROM "issued_document_lines" l WHERE l."documentId" = d."id" AND l."description" ILIKE ${like} ESCAPE '\\')
    OR EXISTS (SELECT 1 FROM "issued_documents" r WHERE r."organizationId" = d."organizationId" AND (r."id" = COALESCE(d."quoteRootId", d."id") OR r."quoteRootId" = d."quoteRootId")
      AND (r."number"::text = ${search.numberTerm} OR 'QT-' || lpad(r."number"::text, 4, '0') = ${search.numberTerm}))
    ${amounts.length ? Prisma.sql`OR d."grossMinor" IN (${Prisma.join(amounts)})` : Prisma.empty}
  )`;
}

/**
 * MUT-1975: each quote's cancellation and conversions, batched (one read per table). A share stands (N4) while its payment
 * request is not cancelled or its invoice not fully credited.
 */
async function quoteRowsOf(db: Pick<PrismaClient, 'issuedDocument' | 'issuedDocumentCancellation' | 'quoteConversion'> | Tx, organizationId: string, documentIds: readonly string[]): Promise<Map<string, QuoteRows>> {
  const out = new Map<string, QuoteRows>();
  if (documentIds.length === 0) return out;
  const quotes = await db.issuedDocument.findMany({ where: { organizationId, id: { in: [...documentIds] }, docType: 'QUOTE' }, select: { id: true } });
  if (quotes.length === 0) return out;
  const ids = quotes.map((q) => q.id);
  const [cancellations, conversions] = await Promise.all([
    db.issuedDocumentCancellation.findMany({ where: { organizationId, documentId: { in: ids } } }),
    db.quoteConversion.findMany({ where: { organizationId, quoteId: { in: ids } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
  ]);
  // The documents the shares were issued as, their cancellations and their credit notes: one read each.
  const targetIds = conversions.map((c) => c.documentId);
  const [targets, targetCancellations, notes] = targetIds.length
    ? await Promise.all([
        db.issuedDocument.findMany({ where: { organizationId, id: { in: targetIds } }, select: { id: true, docType: true, number: true, grossMinor: true } }),
        db.issuedDocumentCancellation.findMany({ where: { organizationId, documentId: { in: targetIds } }, select: { documentId: true } }),
        db.issuedDocument.findMany({ where: { organizationId, docType: 'CREDIT_NOTE', originalId: { in: targetIds } }, select: { originalId: true, grossMinor: true } }),
      ])
    : [[], [], []];
  const targetById = new Map(targets.map((t) => [t.id, t]));
  const cancelledTargets = new Set(targetCancellations.map((c) => c.documentId));
  const credited = new Map<string, bigint>();
  for (const n of notes) if (n.originalId) credited.set(n.originalId, (credited.get(n.originalId) ?? 0n) + n.grossMinor);
  const byDoc = new Map(cancellations.map((c) => [c.documentId, c]));
  for (const id of ids) {
    const c = byDoc.get(id);
    const views = conversions.filter((x) => x.quoteId === id).flatMap((x): QuoteConversionView[] => {
      const t = targetById.get(x.documentId);
      if (!t) return [];
      // N4: a payment request's share stands until it is cancelled; an invoice's until credit notes cover its gross.
      const live = t.docType === 'PAYMENT_REQUEST' ? !cancelledTargets.has(t.id) : (credited.get(t.id) ?? 0n) < t.grossMinor;
      return [{ ...toQuoteConversion(x), docType: t.docType, number: t.number, live }];
    });
    out.set(id, { cancellation: c ? { number: c.number, cancelledAt: c.cancelledAt, reason: c.reason } : null, conversions: views });
  }
  return out;
}

/** MUT-1641: the list's filters other than status, on the `issued_document_states` view (alias `s`). */
function issuedStatesWhere(organizationId: string, filter: Omit<IssuedDocumentFilter, 'status'>): Prisma.Sql {
  return Prisma.sql`s."organizationId" = ${organizationId}::uuid
    ${filter.docType ? Prisma.sql`AND s."docType" = ${filter.docType}::"IssuedDocType"` : Prisma.empty}
    ${filter.customerId ? Prisma.sql`AND s."customerId" = ${filter.customerId}::uuid` : Prisma.empty}
    ${filter.projectId ? Prisma.sql`AND d."projectId" = ${filter.projectId}::uuid` : Prisma.empty}
    ${filter.currency ? Prisma.sql`AND s."currency" = ${filter.currency}` : Prisma.empty}
    ${filter.from ? Prisma.sql`AND s."documentDate" >= ${filter.from}` : Prisma.empty}
    ${filter.to ? Prisma.sql`AND s."documentDate" <= ${filter.to}` : Prisma.empty}
    ${filter.amountRange?.minMinor !== undefined ? Prisma.sql`AND d."grossMinor" >= ${filter.amountRange.minMinor}::bigint` : Prisma.empty}
    ${filter.amountRange?.maxMinor !== undefined ? Prisma.sql`AND d."grossMinor" <= ${filter.amountRange.maxMinor}::bigint` : Prisma.empty}
    ${issuedSearchWhere(filter.q)}
    ${keptWhere(filter)}
    ${filter.onOwed ? onOwedWhere(filter.onOwed) : Prisma.empty}`;
}

/** No cancellation record of the document under `alias`. */
const notCancelled = (alias: string): Prisma.Sql => Prisma.sql`NOT EXISTS (SELECT 1 FROM "issued_document_cancellations" x WHERE x."documentId" = ${Prisma.raw(alias)}."id")`;

/** MUT-2069, MUT-2539: the documents that stand for an amount, with or without the delivery notes still to invoice. */
function keptWhere(filter: Pick<IssuedDocumentFilter, 'billing' | 'notesToInvoice'>): Prisma.Sql {
  if (filter.notesToInvoice === 'only') return Prisma.sql`AND ${noteToInvoiceWhere()}`;
  if (!filter.billing) return Prisma.empty;
  return filter.notesToInvoice === 'with' ? Prisma.sql`AND (${billingWhere()} OR ${noteToInvoiceWhere()})` : Prisma.sql`AND ${billingWhere()}`;
}

/** MUT-2539 (ADR-763): a standing delivery note no live invoice names (`isLiveNoteInvoice`) and not marked not for invoice (MUT-2568). */
function noteToInvoiceWhere(): Prisma.Sql {
  return Prisma.sql`(d."docType" = 'DELIVERY_NOTE' AND ${notCancelled('d')}
    AND NOT EXISTS (SELECT 1 FROM "delivery_note_marks" m WHERE m."organizationId" = d."organizationId" AND m."documentId" = d."id")
    AND NOT EXISTS (
    SELECT 1 FROM "issued_documents" i
    WHERE i."organizationId" = d."organizationId" AND i."originalId" = d."id" AND i."docType"::text = ANY(${[...NOTE_INVOICE_TYPES]}::text[])
      AND CASE
        WHEN i."docType" = 'PAYMENT_REQUEST' THEN ${notCancelled('i')}
        ELSE COALESCE((SELECT SUM(n."grossMinor") FROM "issued_documents" n WHERE n."organizationId" = i."organizationId" AND n."originalId" = i."id" AND n."docType" = 'CREDIT_NOTE'), 0) < i."grossMinor"
      END))`;
}

/** MUT-2539: the bills on the given Owed (their own, or the request's share they bill), alone or left out. */
function onOwedWhere({ ids, mode }: NonNullable<IssuedDocumentFilter['onOwed']>): Prisma.Sql {
  const on = Prisma.sql`(d."docType"::text = ANY(${[...BILL_DOC_TYPES]}::text[]) AND COALESCE(d."receivableId", d."shareReceivableId") = ANY(${[...ids]}::uuid[]))`;
  return mode === 'only' ? Prisma.sql`AND ${on}` : Prisma.sql`AND ${on} IS NOT TRUE`;
}

/**
 * MUT-2069: `standsForAmount` (issuing/billing-documents.ts) on the view's document (`d`): a bill not cancelled by its own
 * record; a money document that neither refers to a bill nor pays, through a live allocation of its payment or a later
 * payment line's (a lump sum's per-entry document only for its share), an Owed a live bill bills. The store contract
 * holds it to the memory store's.
 */
function billingWhere(): Prisma.Sql {
  const bills = [...BILL_DOC_TYPES];
  return Prisma.sql`(
    (d."docType"::text = ANY(${bills}::text[]) AND ${notCancelled('d')})
    OR (d."docType"::text = ANY(${[...MONEY_DOC_TYPES]}::text[])
      AND NOT EXISTS (SELECT 1 FROM "issued_documents" o WHERE o."id" = d."originalId" AND o."organizationId" = d."organizationId" AND o."docType"::text = ANY(${bills}::text[]))
      AND NOT EXISTS (
        SELECT 1 FROM "payment_allocations" a
        JOIN "issued_documents" b ON b."organizationId" = a."organizationId" AND b."receivableId" = a."receivableId" AND b."docType"::text = ANY(${bills}::text[])
        WHERE a."organizationId" = d."organizationId" AND a."releasedAt" IS NULL
          AND (a."paymentId" = d."paymentId" OR a."paymentId" IN (SELECT l."paymentId" FROM "issued_document_payment_lines" l WHERE l."documentId" = d."id" AND l."paymentId" IS NOT NULL))
          AND (d."shareReceivableId" IS NULL OR a."receivableId" = d."shareReceivableId")
          AND ${notCancelled('b')}))
  )`;
}

/**
 * MUT-1635: the search on the view (`s`) joined to its document (`d`): the customer's name from the snapshot
 * (case-insensitive contains, `%` and `_` literal), the number as stored or as shown (PR-0007), or an amount equal to
 * the gross or the outstanding. The same rules as `matchesSearch`.
 */
function issuedSearchWhere(q: string | undefined): Prisma.Sql {
  const search = parseSearch(q);
  if (!search) return Prisma.empty;
  const amounts = search.amountsMinor.map((a) => Prisma.sql`${a}::bigint`);
  return Prisma.sql`AND (
    d."customer"->>'name' ILIKE ${`%${escapeLike(search.text)}%`} ESCAPE '\\'
    OR d."customerOrderRef" ILIKE ${`%${escapeLike(search.text)}%`} ESCAPE '\\'
    OR d."number"::text = ${search.numberTerm}
    OR (d."docType" = 'PAYMENT_REQUEST' AND 'PR-' || lpad(d."number"::text, 4, '0') = ${search.numberTerm})
    ${amounts.length ? Prisma.sql`OR d."grossMinor" IN (${Prisma.join(amounts)}) OR s."outstandingMinor" IN (${Prisma.join(amounts)})` : Prisma.empty}
  )`;
}

/** MUT-1837: `documentMatch` (accountants/document-search.ts) on `issued_documents` (`d`); null when nothing can match. */
function documentSearchWhere(search: DocumentSearch): Prisma.Sql | null {
  const three = [...THREE_DECIMAL_CURRENCIES];
  const any: Prisma.Sql[] = [
    ...(search.number !== null ? [Prisma.sql`d."number" = ${search.number}`] : []),
    ...search.labels.map((l) => Prisma.sql`(d."docType"::text = ${l.docType} AND d."number" = ${l.number})`),
    ...(search.totalTwo !== null ? [Prisma.sql`(d."grossMinor" = ${search.totalTwo}::bigint AND NOT (d."currency" = ANY(${three}::text[])))`] : []),
    ...(search.totalThree !== null ? [Prisma.sql`(d."grossMinor" = ${search.totalThree}::bigint AND d."currency" = ANY(${three}::text[]))`] : []),
    // MUT-2546: every character of the term is escaped, so `%` and `_` are ordinary ones.
    ...(search.customer !== null ? [foldedContains(Prisma.sql`(d."customer"->>'name')`, search.customer)] : []),
  ];
  return any.length > 0 ? Prisma.join(any, ' OR ') : null;
}

/** MUT-1837: the ids `searchAcross` finds, one more than `limit`; null when nothing can match (no profile, or nothing to look for). */
export function documentSearchSql(organizationIds: readonly string[], search: DocumentSearch, limit: number): Prisma.Sql | null {
  const matches = documentSearchWhere(search);
  if (organizationIds.length === 0 || !matches) return null;
  return Prisma.sql`
    SELECT m."id"
    FROM unnest(${[...organizationIds]}::uuid[]) AS o("id")
    CROSS JOIN LATERAL (
      SELECT d."id", d."documentDate", d."issuedAt"
      FROM "issued_documents" d
      WHERE d."organizationId" = o."id" AND (${matches})
      ORDER BY d."documentDate" DESC, d."issuedAt" DESC, d."id" DESC
      LIMIT ${limit + 1}
    ) m
    ORDER BY m."documentDate" DESC, m."issuedAt" DESC, m."id" DESC
    LIMIT ${limit + 1}`;
}

/** MUT-1635: the rows after a cursor in the sort's order (the keyset of `compareIssued`). */
function issuedCursorWhere(sort: IssuedSort, cursor: PageCursor): Prisma.Sql {
  const row = cursorRow(sort, cursor)!;
  const desc = sort.endsWith('_desc');
  if (isAmountSort(sort)) {
    return desc
      ? Prisma.sql`AND (s."currency" > ${row.currency} OR (s."currency" = ${row.currency} AND (d."grossMinor", s."documentId") < (${row.grossMinor}::bigint, ${row.id}::uuid)))`
      : Prisma.sql`AND (s."currency" > ${row.currency} OR (s."currency" = ${row.currency} AND (d."grossMinor", s."documentId") > (${row.grossMinor}::bigint, ${row.id}::uuid)))`;
  }
  return desc
    ? Prisma.sql`AND (s."documentDate", s."issuedAt", s."documentId") < (${row.documentDate}, ${row.issuedAt}, ${row.id}::uuid)`
    : Prisma.sql`AND (s."documentDate", s."issuedAt", s."documentId") > (${row.documentDate}, ${row.issuedAt}, ${row.id}::uuid)`;
}

async function findIssuedByKey(db: Tx | PrismaClient, organizationId: string, requestKey: string): Promise<IssuedDocumentRecord | null> {
  const row = await db.issuedDocument.findUnique({ where: { organizationId_requestKey: { organizationId, requestKey } } });
  return row ? withLines(db, row) : null;
}

/** The number this document takes. One statement, so two first documents of a type never race on creating the row. */
/** MUT-662: the 320s and 400s referring to each payment request, with their credit notes: two reads, never per row. */
async function referringDocumentsOf(db: Pick<PrismaClient, 'issuedDocument'>, organizationId: string, requestIds: readonly string[]): Promise<Map<string, ReferringDocument[]>> {
  const docs = await db.issuedDocument.findMany({
    where: { organizationId, originalId: { in: [...requestIds] }, docType: { in: ['TAX_INVOICE_RECEIPT', 'RECEIPT', 'TAX_INVOICE'] } },
    select: { id: true, docType: true, number: true, grossMinor: true, originalId: true },
    orderBy: { number: 'asc' },
  });
  const credits = docs.length
    ? await db.issuedDocument.groupBy({ by: ['originalId'], where: { organizationId, docType: 'CREDIT_NOTE', originalId: { in: docs.map((d) => d.id) } }, _sum: { grossMinor: true } })
    : [];
  const credited = new Map(credits.map((c) => [c.originalId, c._sum.grossMinor ?? 0n]));
  const out = new Map<string, ReferringDocument[]>();
  for (const d of docs) {
    if (!d.originalId || !referringToRequest(d.docType)) continue;
    out.set(d.originalId, [...(out.get(d.originalId) ?? []), { id: d.id, docType: d.docType, number: d.number, grossMinor: d.grossMinor, creditedMinor: credited.get(d.id) ?? 0n }]);
  }
  return out;
}

async function nextIssuedNumberTx(tx: Tx, organizationId: string, docType: IssuedDocType): Promise<number> {
  const rows = await tx.$queryRaw<Array<{ taken: number }>>`
    INSERT INTO "issued_document_counters" ("organizationId", "docType", "start", "next")
    VALUES (${organizationId}::uuid, ${docType}::"IssuedDocType", 1, 2)
    ON CONFLICT ("organizationId", "docType") DO UPDATE SET "next" = "issued_document_counters"."next" + 1
    RETURNING "next" - 1 AS "taken"`;
  return Number(rows[0]!.taken);
}

/**
 * I1-a: locks the recorded entry a document takes over and checks it is a person's own, untouched one for the same
 * customer, currency and amount. Refusals throw IssueRefused (inside the issue transaction, so nothing is kept).
 */
/** MUT-660: what fromEntryMode reads of an entry, or null when it isn't this profile's. */
async function entryStateTx(tx: Tx, organizationId: string, from: NonNullable<IssueDocumentInput['fromEntry']>): Promise<EntryState | null> {
  // MUT-662: a cancelled payment request no longer counts (its Owed can be asked for again).
  const linked = async (where: Prisma.IssuedDocumentWhereInput) => {
    const docs = await tx.issuedDocument.findMany({ where: { organizationId, docType: { not: 'CREDIT_NOTE' }, ...where }, select: { id: true, docType: true } });
    const requests = docs.filter((d) => d.docType === 'PAYMENT_REQUEST').map((d) => d.id);
    const cancelled = requests.length ? await tx.issuedDocumentCancellation.count({ where: { documentId: { in: requests } } }) : 0;
    return docs.length - cancelled > 0;
  };
  if (from.kind === 'receivable') {
    const r = await tx.receivable.findFirst({ where: { id: from.id, organizationId } });
    if (!r) return null;
    return { kind: 'receivable', origin: r.origin, deleted: !!r.deletedAt, posted: true, customerId: r.customerId, currency: r.currency, grossMinor: r.grossMinor, creditedMinor: r.creditedMinor, allocatedMinor: 0n, documented: await linked({ receivableId: r.id }) };
  }
  const p = await tx.payment.findFirst({ where: { id: from.id, organizationId } });
  if (!p) return null;
  const entry: EntryState = { kind: 'payment', origin: p.origin, deleted: false, posted: p.status === 'POSTED', customerId: p.customerId, currency: p.currency, grossMinor: p.amountMinor, creditedMinor: 0n, allocatedMinor: p.allocatedMinor, documented: await linked({ paymentId: p.id }) };
  if (from.shareOf === undefined) return entry;
  // MUT-85 (ADR-372): a lump sum's share, read under the same lock (the caller holds the payment's row).
  const [allocations, docs] = await Promise.all([
    liveAllocationsOf(tx, organizationId, [p.id]),
    tx.issuedDocument.findMany({ where: { organizationId, paymentId: p.id, docType: { not: 'CREDIT_NOTE' } }, select: { shareReceivableId: true } }),
  ]);
  return shareEntryState(entry, from.shareOf, allocations.get(p.id) ?? [], docs);
}

/**
 * Locks the entry and checks it can take this document the way the unlocked read said (`expected`): a change in
 * between (another document, an allocation) refuses it rather than posting the wrong way.
 */
async function lockFromEntryTx(tx: Tx, input: IssueDocumentInput, expected: 'take' | 'link' | null): Promise<{ kind: 'receivable' | 'payment'; id: string; shareOf?: string; mode: 'take' | 'link' } | null> {
  const from = input.fromEntry;
  if (!from) return null;
  const table = from.kind === 'receivable' ? Prisma.sql`"receivables"` : Prisma.sql`"payments"`;
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM ${table} WHERE "id" = ${from.id}::uuid AND "organizationId" = ${input.organizationId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw new IssueRefused({ kind: 'entry_not_found' });
  const entry = await entryStateTx(tx, input.organizationId, from);
  const mode = fromEntryMode(entry, input.docType);
  const refusal = fromEntryRefusal({ ok: mode !== null && mode === expected, customerId: entry?.customerId ?? null, currency: entry?.currency ?? '', amountMinor: entry ? entryAmount(entry) : 0n }, input);
  if (refusal || !mode) throw new IssueRefused(refusal ?? { kind: 'entry_not_found' });
  return { ...from, mode };
}

/**
 * MUT-1481 (C3): locks a bundle receipt's Payments (in id order, so two issues never deadlock) and checks each is a live
 * Received a person captured, with no document yet, of this client and currency, for its line's amount; together they
 * are the document's gross. A change since the route read them refuses the issue.
 */
async function lockBundleTx(tx: Tx, input: IssueDocumentInput, lines: readonly IssuedPaymentLineInput[]): Promise<void> {
  const ids = lines.map((l) => l.paymentId).filter((id): id is string => !!id);
  if (ids.length === 0 || ids.length !== lines.length || new Set(ids).size !== ids.length) throw new IssueRefused({ kind: 'entry_not_found' });
  const sorted = [...ids].sort();
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "payments" WHERE "id" = ANY(${sorted}::uuid[]) AND "organizationId" = ${input.organizationId}::uuid ORDER BY "id" FOR UPDATE`;
  if (locked.length !== ids.length) throw new IssueRefused({ kind: 'entry_not_found' });
  let total = 0n;
  for (const line of lines) {
    const entry = await entryStateTx(tx, input.organizationId, { kind: 'payment', id: line.paymentId! });
    if (!entry || entry.documented || !entry.posted || entry.origin !== 'CAPTURE') throw new IssueRefused({ kind: 'entry_not_found' });
    if (entry.customerId !== input.customerId) throw new IssueRefused({ kind: 'entry_mismatch', field: 'customer' });
    if (entry.currency !== input.currency) throw new IssueRefused({ kind: 'entry_mismatch', field: 'currency' });
    if (entry.grossMinor !== line.amountMinor) throw new IssueRefused({ kind: 'entry_mismatch', field: 'amount' });
    total += entry.grossMinor;
  }
  if (total !== input.composed.grossMinor) throw new IssueRefused({ kind: 'entry_mismatch', field: 'amount' });
}

/**
 * MUT-2167 (ADR-642): a tax invoice for a receipt. Locks the receipt's row (so two 305s for one receipt queue and the
 * second sees the first), then its Received in id order (the order payment writers take, so an allocation racing this
 * waits), reads them again under the locks and asks `receiptInvoiceRefusal`. Answers the Received the 305 links to, or
 * (MUT-2835) the ones whose free rest it is for.
 */
async function lockReceiptInvoiceTx(tx: Tx, input: IssueDocumentInput, receiptId: string): Promise<{ paymentId: string } | { restOf: PaymentRecord[] }> {
  const { organizationId } = input;
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "issued_documents" WHERE "id" = ${receiptId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  if (locked.length === 0) throw new IssueRefused({ kind: 'original_not_found' });
  const receipt = await tx.issuedDocument.findFirst({ where: { id: receiptId, organizationId }, select: { docType: true, customerId: true, currency: true, grossMinor: true, originalId: true, paymentId: true } });
  const paymentIds = await documentPaymentIdsTx(tx, organizationId, receiptId);
  if (paymentIds.length > 0) await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ANY(${paymentIds}::uuid[]) AND "organizationId" = ${organizationId}::uuid ORDER BY "id" FOR UPDATE`;
  const [payments, invoices] = await Promise.all([
    tx.payment.findMany({ where: { id: { in: paymentIds }, organizationId }, orderBy: { id: 'asc' } }),
    tx.issuedDocument.findMany({ where: { organizationId, docType: 'TAX_INVOICE', receivableId: null, originalId: receiptId }, select: { id: true, grossMinor: true } }),
  ]);
  // MUT-2194: a 305 credit notes cover in full leaves the receipt without a tax document again.
  const credited = await creditedByNotes(tx, organizationId, invoices.map((d) => d.id));
  const documented = invoices.some((d) => isLive({ grossMinor: d.grossMinor, creditedMinor: credited.get(d.id) ?? 0n }));
  const money = receiptMoneyOf(payments);
  const refusal = receiptInvoiceRefusal(
    { receipt, moneyStands: paymentIds.length > 0 && payments.length === paymentIds.length && payments.every((p) => p.status === 'POSTED'), money, documented },
    input,
  );
  if (refusal) throw new IssueRefused(refusal);
  return invoicePostsOwed(money, await allocationMarksTx(tx, organizationId, paymentIds)) ? { restOf: payments.filter((p) => freeMinor(p) > 0n) } : { paymentId: receipt!.paymentId ?? paymentIds[0]! };
}

/** The Received a document posted (its payment and its payment lines'), in id order. */
async function documentPaymentIdsTx(tx: Tx, organizationId: string, documentId: string): Promise<string[]> {
  const [doc, lines] = await Promise.all([
    tx.issuedDocument.findFirst({ where: { id: documentId, organizationId }, select: { paymentId: true } }),
    tx.issuedDocumentPaymentLine.findMany({ where: { organizationId, documentId, paymentId: { not: null } }, select: { paymentId: true } }),
  ]);
  return [...new Set([...(doc?.paymentId ? [doc.paymentId] : []), ...lines.map((l) => l.paymentId!)])].sort();
}

/** Every allocation these Received ever had, released ones included: only its request key. */
const allocationMarksTx = (tx: Tx, organizationId: string, paymentIds: readonly string[]) =>
  tx.paymentAllocation.findMany({ where: { organizationId, paymentId: { in: [...paymentIds] } }, select: { clientRequestKey: true } });

/** MUT-2835: whether this is a tax invoice for the free money of a used receipt; an unlocked read, asked again under the locks. */
async function forRestOfReceiptTx(tx: Tx, input: IssueDocumentInput): Promise<boolean> {
  if (!invoicesEarlierDocument(input)) return false;
  const receipt = await tx.issuedDocument.findFirst({ where: { id: input.appliesToDocumentId!, organizationId: input.organizationId, docType: 'RECEIPT' }, select: { id: true } });
  if (!receipt) return false;
  const ids = await documentPaymentIdsTx(tx, input.organizationId, receipt.id);
  const payments = await tx.payment.findMany({ where: { id: { in: ids }, organizationId: input.organizationId }, select: { amountMinor: true, allocatedMinor: true } });
  return invoicePostsOwed(receiptMoneyOf(payments), await allocationMarksTx(tx, input.organizationId, ids));
}

/**
 * MUT-2168 (ADR-642): a tax invoice for a transaction invoice's open amount. Locks the request's Owed (the lock every 320
 * or 400 against the request takes first), reads its cancellation and what its documents cover under it, and asks
 * `requestInvoiceRefusal`. Answers the Owed the 305 bills.
 */
async function lockRequestInvoiceTx(tx: Tx, input: IssueDocumentInput, requestId: string): Promise<string> {
  const { organizationId } = input;
  const request = await tx.issuedDocument.findFirst({ where: { id: requestId, organizationId }, select: { docType: true, customerId: true, currency: true, grossMinor: true, receivableId: true } });
  const owed = request?.docType === 'PAYMENT_REQUEST' && request.receivableId ? await lockReceivable(tx, request.receivableId) : null;
  const [cancelled, referring] = await Promise.all([
    tx.issuedDocumentCancellation.count({ where: { documentId: requestId } }),
    referringDocumentsOf(tx, organizationId, [requestId]),
  ]);
  const refusal = requestInvoiceRefusal(
    {
      request,
      cancelled: cancelled > 0,
      coveredMinor: request ? paymentRequestFacts(request.grossMinor, referring.get(requestId) ?? [], null).coveredMinor : 0n,
      owedOutstandingMinor: owed ? (owed.status === 'OPEN' ? owed.grossMinor - owed.paidMinor - owed.creditedMinor : 0n) : null,
    },
    input,
  );
  if (refusal) throw new IssueRefused(refusal);
  return request!.receivableId!;
}

/** MUT-660: a live 305 (not fully cancelled by credit notes) or a 320 is linked to the entry; a receipt doesn't count. */
async function hasTaxDocumentTx(tx: Tx, organizationId: string, item: Pick<NotForInvoiceItem, 'kind' | 'id'>): Promise<boolean> {
  const docs = await tx.issuedDocument.findMany({
    where: { organizationId, docType: { in: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT'] }, ...(item.kind === 'receivable' ? { receivableId: item.id } : { paymentId: item.id }) },
    select: { id: true, docType: true, grossMinor: true },
  });
  // MUT-643: a 320 may be credited too; fully credited, like a 305, it no longer counts.
  for (const d of docs) {
    const credited = await tx.issuedDocument.aggregate({ where: { organizationId, docType: 'CREDIT_NOTE', originalId: d.id }, _sum: { grossMinor: true } });
    if ((credited._sum.grossMinor ?? 0n) < d.grossMinor) return true;
  }
  return false;
}

type PrismaReader = Pick<PrismaClient, 'paymentAllocation' | 'customer'>;

async function liveAllocationsOf(db: PrismaReader, organizationId: string, paymentIds: readonly string[]): Promise<Map<string, Array<{ receivableId: string; amountMinor: bigint }>>> {
  const rows = paymentIds.length ? await db.paymentAllocation.findMany({ where: { organizationId, paymentId: { in: [...paymentIds] }, releasedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { paymentId: true, receivableId: true, amountMinor: true } }) : [];
  const out = new Map<string, Array<{ receivableId: string; amountMinor: bigint }>>();
  for (const r of rows) out.set(r.paymentId, [...(out.get(r.paymentId) ?? []), { receivableId: r.receivableId, amountMinor: r.amountMinor }]);
  return out;
}

/** MUT-85 (ADR-372): per payment, the Owed whose lump-sum share has its own document. */
async function documentedSharesOf(db: Pick<PrismaClient, 'issuedDocument'>, organizationId: string, paymentIds: readonly string[]): Promise<Map<string, string[]>> {
  const rows = paymentIds.length ? await db.issuedDocument.findMany({ where: { organizationId, paymentId: { in: [...paymentIds] }, shareReceivableId: { not: null } }, select: { paymentId: true, shareReceivableId: true } }) : [];
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.paymentId!, [...(out.get(r.paymentId!) ?? []), r.shareReceivableId!]);
  return out;
}

/** Σ the credit notes on each document. */
async function creditedByNotes(db: Pick<PrismaClient, 'issuedDocument'> | Tx, organizationId: string, ids: readonly string[]): Promise<Map<string, bigint>> {
  const rows = ids.length ? await db.issuedDocument.groupBy({ by: ['originalId'], where: { organizationId, docType: 'CREDIT_NOTE', originalId: { in: [...ids] } }, _sum: { grossMinor: true } }) : [];
  return new Map(rows.map((c) => [c.originalId!, c._sum.grossMinor ?? 0n]));
}

/** MUT-2195: per Owed of a payment request, the live tax invoice (305) that bills its open amount (`billsRequestShare`); the newest wins. */
async function requestInvoicesOf(db: Pick<PrismaClient, 'issuedDocument'>, organizationId: string): Promise<Map<string, string>> {
  const rows = await db.issuedDocument.findMany({ where: { organizationId, docType: 'TAX_INVOICE', receivableId: null, shareReceivableId: { not: null } }, orderBy: { number: 'asc' }, select: { id: true, grossMinor: true, shareReceivableId: true } });
  const credited = await creditedByNotes(db, organizationId, rows.map((d) => d.id));
  return new Map(rows.filter((d) => isLive({ grossMinor: d.grossMinor, creditedMinor: credited.get(d.id) ?? 0n })).map((d) => [d.shareReceivableId!, d.id]));
}

async function preferencesOf(db: PrismaReader, organizationId: string): Promise<Map<string, DocumentsPreference | null>> {
  const rows = await db.customer.findMany({ where: { organizationId }, select: { id: true, documentsPreference: true } });
  return new Map(rows.map((c) => [c.id, c.documentsPreference]));
}

type DuePaymentRow = Omit<DueInputsRecord['payments'][number], 'origin' | 'status' | 'documented' | 'allocations'> & { origin: string; status: string };
type DueReceivableRow = Omit<DueInputsRecord['receivables'][number], 'origin'> & { origin: string };

/**
 * MUT-643 (D8): a payment a refund drew on can't be reversed or corrected. Asked after the payment row is written (so
 * locked): a credit note releasing it locks the same row first, so the two can't both pass.
 */
async function assertNoRefundTx(tx: Tx, paymentId: string): Promise<void> {
  if ((await tx.refundSource.count({ where: { paymentId } })) > 0) throw new StateConflict('payment', 'PAYMENT_HAS_REFUND');
}

/** MUT-643: a credit note's original Owed, locked, with the live allocations that pay it (read under the same locks). */
interface CreditTarget {
  owed: { id: string; customerId: string; currency: string; grossMinor: bigint; paidMinor: bigint; creditedMinor: bigint };
  live: LiveAllocation[];
}

/** MUT-2743: `ratesLeft` of an original and the credit notes already on it, read under the caller's locks. */
async function ratesLeftTx(tx: Tx, organizationId: string, originalId: string): Promise<Map<number, bigint>> {
  const docs = await tx.issuedDocument.findMany({ where: { organizationId, OR: [{ id: originalId }, { docType: 'CREDIT_NOTE', originalId }] }, select: { id: true, pricesIncludeVat: true, netMinor: true, grossMinor: true } });
  const lines = await tx.issuedDocumentLine.findMany({ where: { documentId: { in: docs.map((d) => d.id) } }, orderBy: { index: 'asc' } });
  const rated = docs.map((d) => ({ ...d, lines: lines.filter((l) => l.documentId === d.id) }));
  return ratesLeft(rated.find((d) => d.id === originalId)!, rated.filter((d) => d.id !== originalId));
}

/**
 * MUT-643 (D1, D4): finds the 305 or 320 a credit note credits and locks what the credit may move. Payments first, in id
 * order, then the Owed: the order every payment writer takes (allocate, reverse, correct, terms corrections), so a
 * reversal racing this credit note waits instead of deadlocking. The allocations are read again under the locks; when
 * the payments paying the Owed changed meanwhile the issue is refused, nothing written. Then the cap and the paid-part
 * rules (`creditNoteRefusal`).
 */
async function creditTargetTx(tx: Tx, input: IssueDocumentInput, originalId: string): Promise<CreditTarget> {
  const { organizationId } = input;
  const original = await tx.issuedDocument.findFirst({
    where: { id: originalId, organizationId, docType: { in: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT'] } },
    select: { id: true, grossMinor: true, receivableId: true, customerId: true, jurisdictionPackVersion: true },
  });
  if (!original?.receivableId || original.customerId !== input.customerId) throw new IssueRefused({ kind: 'original_not_found' });
  const receivableId = original.receivableId;
  const payers = async () => [...new Set((await liveAllocationsOnTx(tx, receivableId)).map((a) => a.paymentId))].sort();
  const seen = await payers();
  for (const id of seen) await tx.$queryRaw`SELECT 1 FROM "payments" WHERE "id" = ${id}::uuid FOR UPDATE`;
  await lockReceivable(tx, receivableId);
  const live = await liveAllocationsOnTx(tx, receivableId);
  const now = [...new Set(live.map((a) => a.paymentId))].sort();
  if (now.length !== seen.length || now.some((id, i) => id !== seen[i])) throw new IssueRefused({ kind: 'original_changed' });
  const owed = await tx.receivable.findUniqueOrThrow({ where: { id: receivableId } });
  const noted = await tx.issuedDocument.aggregate({ where: { organizationId, docType: 'CREDIT_NOTE', originalId: original.id }, _sum: { grossMinor: true } });
  const outstandingMinor = owed.status === 'OPEN' ? owed.grossMinor - owed.paidMinor - owed.creditedMinor : 0n;
  const rates = issuedUnderCore(original.jurisdictionPackVersion) ? await ratesLeftTx(tx, organizationId, original.id) : null;
  const refusal = creditNoteRefusal({ original, owed, creditedByNotesMinor: noted._sum.grossMinor ?? 0n, outstandingMinor, rates }, input);
  if (refusal) throw new IssueRefused(refusal);
  return { owed, live };
}

/**
 * MUT-2194 (ADR-642 point 7): a credit note on a tax invoice with no Owed of its own posts nothing to the ledger. False
 * when the original isn't one (the caller then credits its Owed, `creditTargetTx`). Locks what its reissue would take: the
 * receipt's row, or the request's Owed; then asks `noOwedCreditRefusal`.
 */
async function creditsWithoutOwedTx(tx: Tx, input: IssueDocumentInput, originalId: string): Promise<boolean> {
  const { organizationId } = input;
  const invoice = await tx.issuedDocument.findFirst({
    where: { id: originalId, organizationId, docType: 'TAX_INVOICE' },
    select: { id: true, docType: true, grossMinor: true, receivableId: true, shareReceivableId: true, paymentId: true, customerId: true, originalId: true },
  });
  if (!invoice || !hasNoOwnOwed(invoice)) return false;
  if (invoice.customerId !== input.customerId) throw new IssueRefused({ kind: 'original_not_found' });
  const owed = invoice.shareReceivableId ? await lockReceivable(tx, invoice.shareReceivableId) : null;
  if (!owed && invoice.originalId) await tx.$queryRaw`SELECT "id" FROM "issued_documents" WHERE "id" = ${invoice.originalId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  const refusal = noOwedCreditRefusal({ invoice, owed, creditedMinor: (await creditedByNotes(tx, organizationId, [invoice.id])).get(invoice.id) ?? 0n }, input);
  if (refusal) throw new IssueRefused(refusal);
  return true;
}

/** The live allocation rows of POSTED payments on one Owed. */
async function liveAllocationsOnTx(tx: Tx, receivableId: string): Promise<LiveAllocation[]> {
  return tx.paymentAllocation.findMany({
    where: { receivableId, releasedAt: null, payment: { status: 'POSTED' } },
    select: { id: true, paymentId: true, amountMinor: true, createdAt: true },
  });
}

/**
 * MUT-643 (D3, D5): releases the paid part off the Owed's live allocations, newest first, as MUT-444's terms correction
 * releases (`releasedAt`; a partial release leaves a smaller live row carrying the released row's own createdAt). KEEP
 * leaves the money on its payments as unallocated; REFUND records it going back, and it counts in their allocatedMinor
 * again. The Owed's paidMinor is lowered by the caller, with the credit, in one settle.
 */
async function releasePaidPartTx(tx: Tx, input: IssueDocumentInput, target: CreditTarget, paidPartMinor: bigint, documentId: string, at: Date): Promise<string | null> {
  const given = new Map<string, bigint>();
  for (const { allocation, releaseMinor } of planRelease(target.live, paidPartMinor)) {
    await tx.paymentAllocation.update({ where: { id: allocation.id }, data: { releasedAt: at } });
    if (releaseMinor < allocation.amountMinor) {
      await tx.paymentAllocation.create({
        data: { organizationId: input.organizationId, paymentId: allocation.paymentId, receivableId: target.owed.id, amountMinor: allocation.amountMinor - releaseMinor, createdAt: allocation.createdAt },
      });
    }
    given.set(allocation.paymentId, (given.get(allocation.paymentId) ?? 0n) + releaseMinor);
  }
  const choice = input.paidPart;
  if (!choice) throw new Error('a paid part carries its choice (creditNoteRefusal checks this first)');
  if (choice.mode === 'REFUND') await lockOpenPeriod(tx, input.organizationId, [choice.refundedOn]);
  for (const [paymentId, releasedMinor] of given) {
    const delta = choice.mode === 'REFUND' ? 0n : releasedMinor;
    await tx.payment.update({ where: { id: paymentId }, data: { allocatedMinor: { decrement: delta }, version: { increment: 1 }, updatedAt: at } });
  }
  if (choice.mode !== 'REFUND') return null;
  const refund = await tx.refund.create({
    data: {
      organizationId: input.organizationId,
      customerId: target.owed.customerId,
      currency: target.owed.currency,
      amountMinor: paidPartMinor,
      refundedOn: choice.refundedOn,
      method: choice.method,
      reference: choice.reference,
      issuedDocumentId: documentId,
      requestId: input.requestId,
      createdByUserId: input.createdByUserId,
      createdAt: at,
      sources: { create: [...given].map(([paymentId, amountMinor]) => ({ organizationId: input.organizationId, paymentId, amountMinor })) },
    },
  });
  return refund.id;
}

/** `issuing.documentedReceivables`, also read under a correction's locks (MUT-2845). */
async function documentedReceivablesOf(db: Tx | PrismaClient, organizationId: string, receivableIds: readonly string[]): Promise<string[]> {
  if (receivableIds.length === 0) return [];
  const ids = [...receivableIds];
  const paid = await db.paymentAllocation.findMany({ where: { organizationId, receivableId: { in: ids } }, select: { receivableId: true, paymentId: true } });
  const paymentIds = [...new Set(paid.map((a) => a.paymentId))];
  const lines = await db.issuedDocumentPaymentLine.findMany({ where: { organizationId, paymentId: { in: paymentIds } }, select: { documentId: true, paymentId: true } });
  const [documents, external] = await Promise.all([
    db.issuedDocument.findMany({
      where: { organizationId, docType: { in: [...CHARGE_DOC_TYPES] }, OR: [{ receivableId: { in: ids } }, { shareReceivableId: { in: ids } }, { paymentId: { in: paymentIds }, shareReceivableId: null }, { id: { in: lines.map((l) => l.documentId) } }] },
      select: { id: true, docType: true, receivableId: true, shareReceivableId: true, paymentId: true },
    }),
    db.externalInvoice.findMany({ where: { organizationId, removedAt: null, OR: [{ entryKind: 'OWED', entryId: { in: ids } }, { entryKind: 'RECEIVED', entryId: { in: paymentIds } }] }, select: { entryId: true } }),
  ]);
  const requests = documents.filter((d) => d.docType === 'PAYMENT_REQUEST').map((d) => d.id);
  const cancelled = new Set(requests.length ? (await db.issuedDocumentCancellation.findMany({ where: { organizationId, documentId: { in: requests } }, select: { documentId: true } })).map((c) => c.documentId) : []);
  const whole = new Set(documents.filter((d) => !d.shareReceivableId).map((d) => d.id));
  return documentedOf(ids, paid, documents.filter((d) => !cancelled.has(d.id)), [...lines.flatMap((l) => (l.paymentId && whole.has(l.documentId) ? [l.paymentId] : [])), ...external.map((x) => x.entryId)]);
}

/** `issuing.linkedDocuments`, also read under the locks of `putPaymentOnInvoice`. */
async function linkedDocumentsOf(db: Tx | PrismaClient, organizationId: string, links: LinkedDocumentsQuery): Promise<LinkedDocumentRow[]> {
  const select = { id: true, docType: true, number: true, receivableId: true, paymentId: true, shareReceivableId: true, originalId: true, documentDate: true, issuedAt: true, grossMinor: true, currency: true, subtotalMinor: true, discountMinor: true, netMinor: true, vatMinor: true, baseCurrency: true, netBaseMinor: true, vatBaseMinor: true, grossBaseMinor: true, creditId: true } as const;
  const viaLines = links.paymentIds.length ? (await db.issuedDocumentPaymentLine.findMany({ where: { organizationId, paymentId: { in: [...links.paymentIds] } }, select: { documentId: true } })).map((l) => l.documentId) : [];
  const or = [
    ...(links.receivableIds.length ? [{ receivableId: { in: [...links.receivableIds] } }] : []),
    ...(links.paymentIds.length ? [{ paymentId: { in: [...links.paymentIds] } }] : []),
    ...(links.documentIds.length || viaLines.length ? [{ id: { in: [...new Set([...links.documentIds, ...viaLines])] } }] : []),
  ];
  if (or.length === 0) return [];
  const first = await db.issuedDocument.findMany({ where: { organizationId, OR: or }, select });
  const ids = first.map((d) => d.id);
  const refers = [...new Set(first.flatMap((d) => (d.originalId ? [d.originalId] : [])))].filter((id) => !ids.includes(id));
  const hop = ids.length ? await db.issuedDocument.findMany({ where: { organizationId, id: { notIn: ids }, OR: [{ originalId: { in: ids } }, ...(refers.length ? [{ id: { in: refers } }] : [])] }, select }) : [];
  const rows = [...first, ...hop];
  const lines = rows.length ? await db.issuedDocumentPaymentLine.findMany({ where: { organizationId, documentId: { in: rows.map((d) => d.id) }, paymentId: { not: null } }, select: { documentId: true, paymentId: true } }) : [];
  return rows.map((d) => ({ ...d, paymentLineIds: lines.filter((l) => l.documentId === d.id && l.paymentId !== d.paymentId).map((l) => l.paymentId as string) }));
}

async function issueTx(tx: Tx, input: IssueDocumentInput, at: Date): Promise<IssueResult> {
  const { organizationId } = input;
  const number = await nextIssuedNumberTx(tx, organizationId, input.docType);
  const confirmedCountry = await lockBillingCountryTx(tx, organizationId, input.jurisdiction, at);
  if (confirmedCountry) throw new IssueRefused({ kind: 'country_changed', country: confirmedCountry });
  // MUT-660: an unlocked read says whether the document takes its entry over or is linked to it (posting nothing); the
  // locked read below must agree, so a linked document never takes a ledger number.
  const expected = input.fromEntry ? fromEntryMode(await entryStateTx(tx, organizationId, input.fromEntry), input.docType) : null;
  const linked = expected === 'link';
  // Review fix 7: the year counters before any receivable lock, the order every other posting writer takes (MUT-443).
  const forRest = await forRestOfReceiptTx(tx, input);
  const postsOwed = forRest || (!linked && postsNewOwed(input));
  // MUT-1481: one Received per payment line, each numbered before any lock; a bundle's are taken over, not posted.
  const paymentLines = lineInputsOf(input);
  const postsReceived = !linked && (input.docType === 'TAX_INVOICE_RECEIPT' || input.docType === 'RECEIPT') && input.fromEntry?.kind !== 'payment' && !input.fromBundle && paymentLines.length > 0;
  const owedNumber = postsOwed ? await nextReceivableNumberTx(tx, organizationId, input.documentDate) : null;
  const receivedNumbers: string[] = [];
  if (postsReceived) for (const line of paymentLines) receivedNumbers.push(await nextPaymentNumberTx(tx, organizationId, line.receivedOn));
  const last = await tx.issuedDocument.findFirst({ where: { organizationId, docType: input.docType }, orderBy: { documentDate: 'desc' }, select: { documentDate: true } });
  if (last && last.documentDate > input.documentDate) throw new IssueRefused({ kind: 'date_before_last', lastDate: last.documentDate });
  if (input.customerId && !(await tx.customer.findFirst({ where: { id: input.customerId, organizationId }, select: { id: true } }))) {
    throw new IssueRefused({ kind: 'customer_not_found' });
  }
  const originalId = input.docType === 'CREDIT_NOTE' ? input.originalId : input.appliesToDocumentId;
  let originalReceivableId: string | null = null;
  // MUT-2828: a linked payment that paid nothing yet pays what its document names. It is locked before that Owed, the
  // order `payments.allocate` and a reversal take, and read again: an apply in between leaves it only linked.
  let linkPays = false;
  if (linked && originalId && input.fromEntry?.kind === 'payment') {
    await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${input.fromEntry.id}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
    linkPays = linkedPays(await entryStateTx(tx, organizationId, input.fromEntry));
  }
  let credited: CreditTarget | null = null;
  /** MUT-2167 (ADR-642): the receipt's Received a 305 for that receipt links to (it posts nothing). */
  let documentsPaymentId: string | null = null;
  /** MUT-2835: the receipt's Received whose free rest a 305 is for: they pay the Owed it posts. */
  let restOf: PaymentRecord[] = [];
  /** MUT-2168 (ADR-642): the request's Owed a 305 for its open amount bills (it posts nothing of its own). */
  let billsShareOf: string | null = null;
  if (originalId && input.docType === 'CREDIT_NOTE') {
    if (!(await creditsWithoutOwedTx(tx, input, originalId))) {
      credited = await creditTargetTx(tx, input, originalId);
      originalReceivableId = credited.owed.id;
    }
  } else if (originalId && invoicesEarlierDocument(input)) {
    const kind = await tx.issuedDocument.findFirst({ where: { id: originalId, organizationId }, select: { docType: true } });
    // MUT-2168 (ADR-642): a 305 for a transaction invoice's open amount bills a share of the request's Owed.
    if (kind?.docType === 'PAYMENT_REQUEST') billsShareOf = await lockRequestInvoiceTx(tx, input, originalId);
    else {
      const of = await lockReceiptInvoiceTx(tx, input, originalId);
      if ('restOf' in of) restOf = of.restOf;
      else documentsPaymentId = of.paymentId;
      // The money moved between the two reads: the number taken no longer fits what it would post.
      if (forRest !== restOf.length > 0) throw new IssueRefused({ kind: 'original_changed' });
    }
  } else if (originalId) {
    // MUT-662: a 320 or 400 may apply a live payment request. MUT-2168: a 400 may pay a 305 that bills a request's share.
    const types: IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST'];
    const original = await tx.issuedDocument.findFirst({ where: { id: originalId, organizationId, docType: { in: types } }, select: { id: true, docType: true, receivableId: true, shareReceivableId: true, customerId: true, currency: true, grossMinor: true } });
    const owedId = original ? owedOf(original) : null;
    if (!original || !owedId || original.customerId !== input.customerId) throw new IssueRefused({ kind: 'original_not_found' });
    if (original.docType === 'PAYMENT_REQUEST') {
      // R4: the request's Owed is locked before its cancellation is read, the order cancelling takes, so a 320 can't
      // land after a cancel passed its check (or the other way round).
      await lockReceivable(tx, owedId);
      if ((await tx.issuedDocumentCancellation.count({ where: { documentId: original.id } })) > 0) throw new IssueRefused({ kind: 'original_not_found' });
      // MUT-2168: never more than its documents leave uncovered; nothing once a 305 billed the rest.
      const covered = paymentRequestFacts(original.grossMinor, (await referringDocumentsOf(tx, organizationId, [original.id])).get(original.id) ?? [], null).coveredMinor;
      const refusal = requestCoverRefusal(original.grossMinor, covered, input.composed.grossMinor);
      if (refusal) throw new IssueRefused(refusal);
    }
    // MUT-660: a linked document moves no money, so nothing is refused here. MUT-2828: its payment pays when this owes it.
    if (!linked || linkPays) {
      const r = await lockReceivable(tx, owedId);
      const outstandingMinor = r.status === 'OPEN' ? r.grossMinor - r.paidMinor - r.creditedMinor : 0n;
      const fits = input.composed.grossMinor <= outstandingMinor - (linked ? r.writtenOffMinor : 0n);
      if (!linked && !fits) throw new IssueRefused({ kind: 'exceeds_outstanding', outstandingMinor });
      if (!linked || (fits && original.currency === input.currency)) originalReceivableId = owedId;
    }
    // MUT-2194: a request's 305 that a credit note covers in full takes no receipt: the money goes to the 300 again.
    if (billsRequestShare(original) && ((await creditedByNotes(tx, organizationId, [original.id])).get(original.id) ?? 0n) >= original.grossMinor) throw new IssueRefused({ kind: 'exceeds_outstanding', outstandingMinor: 0n });
  }
  // MUT-2539 (ADR-763): the invoice made from a delivery note: the note is locked, so two of them can't both bill it.
  if (input.deliveryNoteId) await lockDeliveryNoteTx(tx, input, input.deliveryNoteId);
  const from = await lockFromEntryTx(tx, input, expected);
  if (input.fromBundle) await lockBundleTx(tx, input, paymentLines);
  // MUT-1975 (ADR-627): a conversion locks its quote (after the counter, the order cancelling takes) and re-derives its
  // share from the quote's live conversions now, so two racing conversions can't both take what remains.
  const quoteCovers = input.fromQuote ? await lockQuoteShareTx(tx, organizationId, input.fromQuote) : null;
  // MUT-2545 (ADR-764): a new round locks the quote it replaces, the lock its acceptance takes: exactly one of the two lands.
  const round = input.replacesQuoteId ? await lockRoundTx(tx, input, input.replacesQuoteId) : null;
  // MUT-572 (ADR-264): every check has passed and the counter is locked; the Tax Authority is asked now, so a refusal
  // rolls the whole issue back and takes no number.
  let allocationNumber = input.allocationNumber;
  let allocationSource = input.allocationNumber ? (input.allocationSource ?? 'API') : null;
  if (input.allocate) {
    const outcome = await input.allocate(number);
    if (outcome.kind !== 'allocated') throw new IssueRefused({ kind: 'allocation_failed', outcome });
    allocationNumber = outcome.number;
    allocationSource = outcome.source;
  }
  // MUT-1177: a walk-in 320 posts its money to the profile's hidden walk-in client (made on first use; `skipDuplicates`
  // is ON CONFLICT DO NOTHING on its derived id, so two first sales make one row). The document names none.
  const walkInId = input.walkIn && input.docType === 'TAX_INVOICE_RECEIPT' ? walkInSalesCustomerIdOf(organizationId) : null;
  if (walkInId) await tx.customer.createMany({ data: [walkInSalesCustomer(organizationId, at)], skipDuplicates: true });
  const plan: LedgerPlan = linked ? { receivable: null, payments: [], credit: null } : ledgerPlan(walkInId ? { ...input, customerId: walkInId } : input, number, forRest);
  const documentId = randomUUID();
  let receivableId: string | null = null;
  let paymentId: string | null = null;
  /** MUT-1481: per payment line, the Payment it stands on and its cheque. */
  let lineLinks: Array<{ paymentId: string | null; chequeId: string | null }> = [];
  let shareReceivableId: string | null = null;
  let creditId: string | null = null;
  if (documentsPaymentId) paymentId = documentsPaymentId;
  if (billsShareOf) shareReceivableId = billsShareOf;
  if (linked && from) {
    // MUT-660: linked only: the entry keeps its money; its version moves so a stale edit of it is caught.
    if (from.kind === 'receivable') await tx.receivable.update({ where: { id: from.id }, data: { version: { increment: 1 } } });
    else {
      const payment = await tx.payment.update({ where: { id: from.id }, data: { version: { increment: 1 }, updatedAt: at } });
      if (linkPays && originalReceivableId) await applyAllocations(tx, payment, [{ receivableId: originalReceivableId, amountMinor: payment.amountMinor }], at, true);
    }
    receivableId = from.kind === 'receivable' ? from.id : null;
    paymentId = from.kind === 'payment' ? from.id : null;
    shareReceivableId = from.kind === 'payment' ? (from.shareOf ?? null) : null;
  }
  if (plan.receivable && from?.kind === 'receivable') {
    // I1-a: the recorded Owed becomes the document's: its money is now the document's VAT split, read-only from here.
    // Review fix 3: it also takes the document's dates, so its VAT falls in the invoice's month.
    const { netMinor, vatMinor, grossMinor, vatTreatment, vatRateBasisPoints, title, dueDate, postingDate } = plan.receivable;
    await tx.receivable.update({ where: { id: from.id }, data: { netMinor, vatMinor, grossMinor, vatTreatment, vatRateBasisPoints, title, dueDate, postingDate, origin: 'ISSUED_DOCUMENT', originId: documentId, pricesIncludeVat: null, version: { increment: 1 } } });
    receivableId = from.id;
  } else if (plan.receivable) {
    const receivable = await tx.receivable.create({
      data: {
        ...plan.receivable,
        organizationId,
        number: owedNumber ?? (await nextReceivableNumberTx(tx, organizationId, plan.receivable.postingDate)),
        projectId: input.projectId ?? null,
        agreementId: null,
        // MUT-662: a payment request's Owed is an ordinary one (ADJUSTMENT, no origin id): cancelling the request leaves it.
        originId: plan.receivable.origin === 'ISSUED_DOCUMENT' ? documentId : null,
        postedAt: at,
        createdByUserId: input.createdByUserId,
        createdAt: at,
      },
    });
    receivableId = receivable.id;
  }
  for (const p of restOf) await applyAllocations(tx, p, [{ receivableId: receivableId!, amountMinor: freeMinor(p) }], at, true);
  if (plan.payments.length > 0 && from?.kind === 'payment') {
    // I1-a: the captured Received becomes the document's, and pays its Owed (320) or the invoice it names (400).
    const planned = plan.payments[0]!;
    const target = planned.allocate === 'own' ? receivableId : planned.allocate === 'applies' ? originalReceivableId : null;
    const payment = await tx.payment.update({ where: { id: from.id }, data: { origin: 'ISSUED_DOCUMENT', version: { increment: 1 }, updatedAt: at } });
    if (target) await applyAllocations(tx, payment, [{ receivableId: target, amountMinor: payment.amountMinor }], at, true);
    paymentId = from.id;
  } else if (plan.payments.length > 0 && input.fromBundle) {
    // MUT-1481 (C3, ADR-260 d9): the bundle's Payments become the receipt's; nothing new is posted, their allocations stay.
    for (const line of paymentLines) await tx.payment.update({ where: { id: line.paymentId! }, data: { origin: 'ISSUED_DOCUMENT', version: { increment: 1 }, updatedAt: at } });
    lineLinks = paymentLines.map((line) => ({ paymentId: line.paymentId ?? null, chequeId: line.chequeId ?? null }));
    paymentId = lineLinks[0]?.paymentId ?? null;
  } else if (plan.payments.length > 0) {
    // MUT-1481 (L3): one Payment per line, each with its own method, in this transaction under the issue's key.
    for (const [i, planned] of plan.payments.entries()) {
      const { allocate, ...p } = planned;
      const target = allocate === 'own' ? receivableId : allocate === 'applies' ? originalReceivableId : null;
      const { payment } = await insertPaymentTx(
        tx,
        {
          ...p,
          organizationId,
          projectId: input.projectId ?? null,
          receiptNumber: null,
          notes: null,
          replacesPaymentId: null,
          requestId: input.requestId,
          createdByUserId: input.createdByUserId,
          origin: 'ISSUED_DOCUMENT',
          captureSource: null,
          allocations: target ? [{ receivableId: target, amountMinor: p.amountMinor }] : [],
        },
        receivedNumbers[i] ?? (await nextPaymentNumberTx(tx, organizationId, p.receivedOn)),
        at,
        true,
      );
      const cheque = p.cheque ? await tx.cheque.findFirst({ where: { paymentId: payment.id }, select: { id: true } }) : null;
      lineLinks.push({ paymentId: payment.id, chequeId: cheque?.id ?? null });
    }
    paymentId = lineLinks[0]?.paymentId ?? null;
  }
  if (lineLinks.length === 0 && paymentId && paymentLines.length > 0) {
    // A document for a captured Received (taken over or linked): its one line is that payment, and its cheque.
    const cheque = paymentLines[0]!.method === 'CHEQUE' ? await tx.cheque.findFirst({ where: { paymentId }, select: { id: true } }) : null;
    lineLinks = [{ paymentId, chequeId: cheque?.id ?? null }];
  }
  let refundId: string | null = null;
  if (plan.credit && credited) {
    // MUT-643 (D2, D3): what the credit reaches past what is still owed comes back off the newest allocations first.
    const { paidPartMinor } = splitCredit(credited.owed, plan.credit.amountMinor);
    await lockOpenPeriod(tx, organizationId, [plan.credit.effectiveDate]);
    if (paidPartMinor > 0n) refundId = await releasePaidPartTx(tx, input, credited, paidPartMinor, documentId, at);
    const credit = await tx.receivableCredit.create({ data: { organizationId, receivableId: credited.owed.id, ...plan.credit, requestId: input.requestId, createdAt: at } });
    await settleReceivable(tx, credited.owed.id, { creditedMinor: { increment: plan.credit.amountMinor }, paidMinor: { decrement: paidPartMinor } });
    creditId = credit.id;
  } else if (plan.credit) {
    // MUT-2194: no ledger row, but its VAT comes off on its date, so that month must be open.
    await lockOpenPeriod(tx, organizationId, [plan.credit.effectiveDate]);
  }
  const { composed } = input;
  const row = await tx.issuedDocument.create({
    data: {
      id: documentId,
      organizationId,
      docType: input.docType,
      number,
      documentDate: input.documentDate,
      issuedAt: at,
      currency: input.currency,
      subtotalMinor: composed.subtotalMinor,
      discountMinor: composed.discountMinor,
      netMinor: composed.netMinor,
      vatRateBasisPoints: composed.vatRateBasisPoints,
      vatMinor: composed.vatMinor,
      grossMinor: composed.grossMinor,
      pricesIncludeVat: composed.pricesIncludeVat,
      issuer: input.issuer,
      customerId: input.customerId,
      customer: input.customer,
      language: input.language,
      style: input.style,
      ink: input.ink,
      notes: input.notes,
      // Review fix 5: a receipt keeps the invoice it pays.
      originalId: input.originalId ?? input.appliesToDocumentId ?? input.deliveryNoteId ?? null,
      paymentDetails: input.payment ? ({ ...input.payment } as unknown as Prisma.InputJsonObject) : Prisma.DbNull,
      // MUT-1322 (ADR-705): a 320/400's withholding (CHECK issued_documents_withheld_money_docs).
      withheldMinor: input.withheldMinor ?? 0n,
      withholdingRateBp: (input.withheldMinor ?? 0n) > 0n ? (input.withholdingRateBp ?? null) : null,
      allocationNumber,
      allocationSource,
      receivableId,
      paymentId,
      shareReceivableId,
      creditId,
      refundId,
      projectId: input.projectId ?? null,
      coreVersion: input.coreVersion,
      jurisdiction: input.jurisdiction,
      jurisdictionPackVersion: input.jurisdictionPackVersion,
      createdByUserId: input.createdByUserId,
      requestKey: input.requestKey,
      dueDate: input.dueDate,
      // MUT-1975: a quote's valid-until date (the CHECK keeps it on quotes only).
      validUntil: input.validUntil ?? null,
      // MUT-2545: the round's place in its chain (the CHECK keeps the three together, on quotes only).
      ...round,
      // MUT-2143: a delivery note's exit time (the CHECK keeps it on delivery notes only).
      exitTime: input.exitTime ?? null,
      // MUT-2056: the customer's order number (the CHECK keeps it off receipts).
      customerOrderRef: input.customerOrderRef ?? null,
      // MUT-2017: the iQR decision, made at issue (the row is INSERT-only).
      hasIqr: input.hasIqr === true,
      // MUT-1176: the partner device, as it is named now (CHECK: all three or none).
      deviceId: input.device?.id ?? null,
      deviceNumber: input.device?.number ?? null,
      deviceName: input.device?.name ?? null,
      // MUT-667 (ADR-544): the shekel equivalent, now or never (the row is INSERT-only).
      ...fxColumnsOf(composed, input.vatTreatment),
    },
  });
  const lines = composed.lines.map((l, i) => ({
    documentId,
    organizationId,
    index: l.index,
    description: l.description.trim(),
    kind: l.kind,
    quantityMilli: l.quantityMilli,
    unitPriceMinor: l.unitPriceMinor,
    discountMinor: l.discountMinor,
    netMinor: l.netMinor,
    pricesIncludeVat: l.pricesIncludeVat,
    vatRateBasisPoints: l.vatRateBasisPoints,
    vatMinor: l.vatMinor,
    netBaseMinor: lineBaseOf(composed, i),
    unit: l.unit ?? null,
  }));
  await tx.issuedDocumentLine.createMany({ data: lines });
  // MUT-924 (ADR-552): a granted clearance is a row of its own, in the document's transaction (a refused issue leaves none).
  const clearance = clearanceOf({ jurisdiction: input.jurisdiction, allocationNumber, allocationSource });
  if (clearance) await tx.issuedDocumentClearance.create({ data: { organizationId, documentId, ...clearance, createdAt: at } });
  const paymentLineRecords = paymentLineRows(paymentLines, lineLinks);
  if (paymentLineRecords.length > 0) await tx.issuedDocumentPaymentLine.createMany({ data: paymentLineRecords.map((l) => paymentLineData(documentId, organizationId, l)) });
  // MUT-735 (ADR-281): metered strictly after the document row, so two requests racing on one key resolve through the
  // P2002 replay above, never through the meter. No cap yet (MUT-731 passes one).
  if (input.usage) {
    // MUT-731 (ADR-284): the documents cap rides the counter's conditional upsert; at the cap UsageCapReached rolls the
    // whole issue back (document, number, ledger rows) and `issue` answers plan_limit.
    const cap = documentCapOf(input.usage, input);
    for (const event of issueUsageEvents(input.usage, input, documentId, allocationSource, at)) await recordUsageTx(tx, event, event.kind === 'DOCUMENT_ISSUED' ? cap : null);
  }
  // MUT-1975: the conversion record, after its document (a cap refusal above rolls both back).
  if (input.fromQuote && quoteCovers !== null) await writeQuoteConversionTx(tx, input, documentId, quoteCovers, at);
  // MUT-2008 (ADR-657): the schedule date is this document's; another issue that took it first rolls this one back.
  if (input.fromRepeat) {
    const taken = await recordRepeatIssueTx(tx, { organizationId, scheduleId: input.fromRepeat.scheduleId, date: input.fromRepeat.date, documentId, at });
    if (taken) throw new IssueRefused({ kind: 'repeat_issued', documentId: taken });
  }
  return { kind: 'issued', document: { ...issuedRecord(row, lines, []), paymentLines: paymentLineRecords }, created: true };
}

/** MUT-1975: locks the quote row (FOR UPDATE: the triggers fire on UPDATE and DELETE only) and answers the share it covers now. */
/** MUT-2539, MUT-2568: the delivery note's row, locked: making its invoice and marking it both take this lock. */
async function lockedNoteTx(tx: Tx, organizationId: string, noteId: string) {
  const [note] = await tx.$queryRaw<Array<{ id: string; docType: IssuedDocType; customerId: string | null }>>`
    SELECT "id", "docType"::text AS "docType", "customerId"::text AS "customerId" FROM "issued_documents" WHERE "id" = ${noteId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  return note ?? null;
}

/** Whether the note is cancelled, and the documents that name it, read under its lock. */
async function noteStandingTx(tx: Tx, organizationId: string, noteId: string): Promise<{ cancelled: boolean; invoices: NoteInvoice[] }> {
  const named = await tx.issuedDocument.findMany({ where: { organizationId, originalId: noteId }, select: { id: true, docType: true, grossMinor: true } });
  const billing = named.filter((d) => billsDeliveryNote(d.docType));
  const ids = [...billing.map((d) => d.id), noteId];
  const credited = await creditedByNotes(tx, organizationId, ids);
  const cancelled = new Set((await tx.issuedDocumentCancellation.findMany({ where: { organizationId, documentId: { in: ids } }, select: { documentId: true } })).map((c) => c.documentId));
  return { cancelled: cancelled.has(noteId), invoices: billing.map((d) => ({ docType: d.docType, grossMinor: d.grossMinor, creditedMinor: credited.get(d.id) ?? 0n, cancelled: cancelled.has(d.id) })) };
}

/** MUT-2539 (ADR-763): the delivery note an invoice bills, locked, with the live invoices that name it read under the lock. */
async function lockDeliveryNoteTx(tx: Tx, input: IssueDocumentInput, noteId: string): Promise<void> {
  const note = await lockedNoteTx(tx, input.organizationId, noteId);
  const standing = note ? await noteStandingTx(tx, input.organizationId, noteId) : { cancelled: false, invoices: [] };
  const refusal = deliveryNoteRefusal(note ? { docType: note.docType, customerId: note.customerId, cancelled: standing.cancelled } : null, standing.invoices, input.customerId);
  if (refusal) throw new IssueRefused(refusal);
  // MUT-2568: it has its invoice now, so the "not for invoice" mark goes (rolled back with a refused issue).
  await tx.deliveryNoteMark.deleteMany({ where: { organizationId: input.organizationId, documentId: noteId } });
}

/** MUT-2545: a newer round names this quote (read under the quote's lock). */
async function isReplacedTx(tx: Tx, quoteId: string): Promise<boolean> {
  return (await tx.issuedDocument.count({ where: { quoteReplacesId: quoteId } })) > 0;
}

/** MUT-2545 (ADR-764): locks a quote's row (FOR UPDATE, as a conversion and a cancellation do) and reads what decides who wins; null when it is not this profile's quote. */
async function lockedQuoteTx(tx: Tx, organizationId: string, quoteId: string) {
  const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "issued_documents" WHERE "id" = ${quoteId}::uuid AND "organizationId" = ${organizationId}::uuid AND "docType" = 'QUOTE' FOR UPDATE`;
  if (!locked) return null;
  const [rows, replaced] = [(await quoteRowsOf(tx, organizationId, [quoteId])).get(quoteId), await isReplacedTx(tx, quoteId)];
  return { replaced, cancelled: !!rows?.cancellation, convertedMinor: (rows?.conversions ?? []).reduce((sum, c) => sum + (c.live ? c.coversMinor : 0n), 0n) };
}

/** MUT-2545: the quote a new round replaces, locked; the chain's columns the new quote is written with. */
async function lockRoundTx(tx: Tx, input: IssueDocumentInput, quoteId: string): Promise<{ quoteReplacesId: string; quoteRootId: string; quoteRound: number }> {
  const facts = await lockedQuoteTx(tx, input.organizationId, quoteId);
  if (!facts) throw new IssueRefused({ kind: 'round_refused', reason: 'QUOTE_NOT_FOUND' });
  const previous = await tx.issuedDocument.findUniqueOrThrow({ where: { id: quoteId }, select: { customerId: true, currency: true, quoteRootId: true, quoteRound: true } });
  const accepted = (await tx.quoteAcceptance.count({ where: { quoteId } })) > 0;
  const refused = roundRefusal({ ...previous, ...facts, accepted }, input);
  if (refused) throw new IssueRefused({ kind: 'round_refused', reason: refused });
  return { quoteReplacesId: quoteId, quoteRootId: previous.quoteRootId ?? quoteId, quoteRound: (previous.quoteRound ?? 1) + 1 };
}

async function lockQuoteShareTx(tx: Tx, organizationId: string, from: QuoteConversionInput): Promise<bigint> {
  const [quote] = await tx.$queryRaw<Array<{ id: string; grossMinor: bigint }>>`
    SELECT "id", "grossMinor" FROM "issued_documents" WHERE "id" = ${from.quoteId}::uuid AND "organizationId" = ${organizationId}::uuid AND "docType" = 'QUOTE' FOR UPDATE`;
  if (!quote) throw new IssueRefused({ kind: 'quote_refused', reason: 'QUOTE_NOT_FOUND' });
  const rows = (await quoteRowsOf(tx, organizationId, [quote.id])).get(quote.id);
  const convertedMinor = (rows?.conversions ?? []).reduce((sum, c) => sum + (c.live ? c.coversMinor : 0n), 0n);
  const share = lockedShareOf(from, { grossMinor: BigInt(quote.grossMinor), cancelled: !!rows?.cancellation, replaced: await isReplacedTx(tx, quote.id), convertedMinor });
  if ('coversMinor' in share) return share.coversMinor;
  throw new IssueRefused(share.refused === 'SHARE_EXCEEDS_REMAINING' ? { kind: 'quote_share_exceeds', remainingMinor: share.remainingMinor } : { kind: 'quote_refused', reason: share.refused });
}

async function writeQuoteConversionTx(tx: Tx, input: IssueDocumentInput, documentId: string, coversMinor: bigint, at: Date): Promise<void> {
  const from = input.fromQuote!;
  const quote = await tx.issuedDocument.findUniqueOrThrow({ where: { id: from.quoteId }, select: { currency: true, netMinor: true, vatMinor: true, grossMinor: true } });
  await tx.quoteConversion.create({
    data: {
      organizationId: input.organizationId,
      quoteId: from.quoteId,
      documentId,
      currency: quote.currency,
      quoteNetMinor: quote.netMinor,
      quoteVatMinor: quote.vatMinor,
      quoteGrossMinor: quote.grossMinor,
      mode: from.mode,
      percentBasisPoints: from.mode === 'PERCENT' ? from.percentBasisPoints : null,
      coversMinor,
      issuedGrossMinor: input.composed.grossMinor,
      amended: from.amended,
      outcome: from.amended ? from.outcome : 'AS_QUOTED',
      note: from.note,
      createdAt: at,
      createdByUserId: input.createdByUserId,
      requestKey: input.requestKey,
    },
  });
}

function toQuoteConversion(row: { mode: string; outcome: string } & Omit<QuoteConversionRecord, 'mode' | 'outcome'>): QuoteConversionRecord {
  return { ...row, mode: row.mode as QuoteShareMode, outcome: row.outcome as QuoteOutcome };
}

/** MUT-924: a clearance row as the port's record. */
function toClearance(row: { id: string; organizationId: string; documentId: string; jurisdiction: string; kind: string; reference: string; source: string; createdAt: Date }): IssuedDocumentClearanceRecord {
  return { ...row, source: row.source as ClearanceSource };
}

/** MUT-1456: the list's `kind` as a where clause (memory.ts projectKindMatches). */
function projectKindWhere(kind: ProjectListKind): Prisma.ProjectWhereInput {
  if (kind === 'all') return {};
  if (kind === 'no-customer') return { customerId: null };
  if (kind === 'malafat') return { isMatter: true };
  if (kind === 'projects') return { isMatter: false };
  return { customerId: { not: null }, currency: { not: null } };
}

export async function translate<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      // P2002 names its columns in `target`; P2003 names its constraint in `constraint` (e.g. "expenses_categoryId_fkey").
      const target = Array.isArray(err.meta?.target) ? (err.meta.target as string[]).join('_') : String(err.meta?.target ?? err.meta?.constraint ?? '');
      if (err.code === 'P2002') throw new UniqueViolation(target);
      if (err.code === 'P2003') throw new ForeignKeyViolation(target);
    }
    throw err;
  }
}

export type { IntegrationRecord };

// ---- MUT-644 (ADR-277): closed profiles' issuing rows ---------------------------------

interface RetainedRow {
  organizationId: string;
  legalName: string | null;
  vatId: string | null;
  documents: number;
  cancellations: number;
  oldest: string | null;
  newest: string | null;
}

/** The date a document's 7 years count from (issuing/retention.ts retentionDateOf), for `x` joined to its cancellation `c`. */
const RETENTION_DATE_SQL = Prisma.sql`GREATEST(x."documentDate", to_char((c."cancelledAt" AT TIME ZONE 'UTC') AT TIME ZONE ${CANCELLATION_ZONE}, 'YYYY-MM-DD'))`;

/**
 * Every profile id a retained table holds with no organizations row (narrowed by `where` on "organizationId"), with
 * its business details, counts, and its documents' earliest and latest retention dates. Selected as `r`, so callers
 * append WHERE / ORDER BY.
 */
function retainedProfilesSql(where: Prisma.Sql): Prisma.Sql {
  const held = Prisma.join(
    RETAINED_ISSUING_TABLES.map((table) => Prisma.sql`SELECT "organizationId" FROM ${Prisma.raw(`"${table}"`)} ${where}`),
    ' UNION ',
  );
  return Prisma.sql`SELECT * FROM (
    SELECT h."organizationId"::text AS "organizationId", d."legalName", d."vatId", k.documents, k.cancellations, k.oldest, k.newest
    FROM (${held}) h
    LEFT JOIN issuer_details d ON d."organizationId" = h."organizationId"
    CROSS JOIN LATERAL (
      SELECT count(x.id)::int AS documents, count(c.id)::int AS cancellations, min(${RETENTION_DATE_SQL}) AS oldest, max(${RETENTION_DATE_SQL}) AS newest
      FROM issued_documents x LEFT JOIN issued_document_cancellations c ON c."documentId" = x.id
      WHERE x."organizationId" = h."organizationId"
    ) k
    WHERE NOT EXISTS (SELECT 1 FROM organizations o WHERE o.id = h."organizationId")
  ) r`;
}

/** Inside a sweep or erasure: the closed profile's retained rows, re-read, or why there is nothing to do. */
async function closedProfileIn(tx: Prisma.TransactionClient, organizationId: string): Promise<{ kind: 'held'; profile: RetainedIssuingProfile } | { kind: 'not_closed' } | { kind: 'nothing' }> {
  // The profile row can't come back while these rows are here (`addFromTeam` refuses the id, BAR-131), so no lock is needed beyond this transaction's reads.
  const [live] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM organizations WHERE id = ${organizationId}::uuid`;
  if (live) return { kind: 'not_closed' };
  const [row] = await tx.$queryRaw<RetainedRow[]>`${retainedProfilesSql(Prisma.sql`WHERE "organizationId" = ${organizationId}::uuid`)}`;
  return row ? { kind: 'held', profile: toRetained(row) } : { kind: 'nothing' };
}

/** Under the bypass already set: every row of these tables the profile holds. */
async function deleteRetainedRows(tx: Prisma.TransactionClient, tables: readonly string[], organizationId: string): Promise<number> {
  let rows = 0;
  for (const table of tables) rows += await tx.$executeRawUnsafe(`DELETE FROM "${table}" WHERE "organizationId" = $1::uuid`, organizationId);
  return rows;
}

/** A LIKE pattern's literal text (backslash is Postgres's default escape). */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (ch) => `\\${ch}`);

function toRetained(row: RetainedRow): RetainedIssuingProfile {
  return { organizationId: row.organizationId, legalName: row.legalName, vatId: row.vatId, documents: Number(row.documents), cancellations: Number(row.cancellations), oldestDocumentDate: row.oldest, newestDocumentDate: row.newest };
}

function toRetentionEvent(row: { id: string; organizationId: string; action: string; metadata: Prisma.JsonValue; createdAt: Date }): IssuingRetentionEventRecord {
  return { id: row.id, organizationId: row.organizationId, action: row.action as IssuingRetentionAction, metadata: row.metadata as JsonObject, createdAt: row.createdAt };
}


// ---- MUT-308 (ADR-360): bill helpers ----------------------------------------------------------------------------

const BILL_PAYMENT_WITH_ALLOCATIONS = { allocations: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } satisfies Prisma.BillPaymentInclude;

function billPaymentViewOf(row: (BillPaymentRecord & { allocations: BillAllocationRecord[] }) | null): BillPaymentView | null {
  if (!row) return null;
  const { allocations, ...payment } = row;
  return { payment, allocations };
}

function billWhere(filter: BillFilter): Prisma.BillWhereInput[] {
  const and: Prisma.BillWhereInput[] = [];
  if (filter.status) and.push({ status: filter.status });
  if (filter.vendorId) and.push({ vendorId: filter.vendorId });
  if (filter.currency) and.push({ currency: filter.currency });
  if (filter.dueFrom) and.push({ dueDate: { gte: filter.dueFrom } });
  if (filter.dueOnOrBefore) and.push({ dueDate: { lte: filter.dueOnOrBefore } });
  if (filter.overdueAsOf) and.push({ status: 'OPEN', dueDate: { lt: filter.overdueAsOf } });
  if (filter.issuedFrom) and.push({ issueDate: { gte: filter.issuedFrom } });
  if (filter.issuedTo) and.push({ issueDate: { lte: filter.issuedTo } });
  if (filter.categoryId) and.push({ categoryId: filter.categoryId });
  if (filter.amountRange) and.push({ grossMinor: { ...(filter.amountRange.minMinor !== undefined ? { gte: filter.amountRange.minMinor } : {}), ...(filter.amountRange.maxMinor !== undefined ? { lte: filter.amountRange.maxMinor } : {}) } });
  if (filter.search) and.push(billSearchWhere(filter.search));
  return and;
}

/** MUT-2014: the bill search, the same rules as `expenseSearchWhere` plus the reference (memory: `inBillSearch`). */
function billSearchWhere(search: ListSearch): Prisma.BillWhereInput {
  const like = { contains: escapeLike(search.text), mode: 'insensitive' as const };
  return {
    OR: [
      { title: like },
      { reference: like },
      { notes: like },
      { vendor: like },
      { vendorRef: { is: { canonicalName: like } } },
      ...(search.nameKey ? [{ vendorRef: { is: { names: { some: { nameKey: { contains: escapeLike(search.nameKey) } } } } } }] : []),
      ...(search.amountMinor !== null ? [{ grossMinor: search.amountMinor }] : []),
    ],
  };
}

function billCursorWhere(cursor: BillCursor | null): Prisma.BillWhereInput {
  if (!cursor) return {};
  return { OR: [{ dueDate: { gt: cursor.dueDate } }, { dueDate: cursor.dueDate, id: { gt: cursor.id } }] };
}

/** The live bill, held FOR UPDATE for the rest of the transaction; null when it isn't there (or is deleted). */
async function lockLiveBill(tx: Tx, organizationId: string, id: string): Promise<BillRecord | null> {
  const [row] = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "bills" WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid AND "deletedAt" IS NULL FOR UPDATE`;
  return row ? tx.bill.findUniqueOrThrow({ where: { id } }) : null;
}

/** BILLPAY-YYYY-NNNN from the profile's counter; the caller holds the profile's row lock, so numbers are gap-free. */
async function nextBillPaymentNumberTx(tx: Tx, organizationId: string, paidOn: string): Promise<string> {
  const year = ledgerYear(paidOn);
  const counter = await tx.billPaymentCounter.upsert({ where: { organizationId_year: { organizationId, year } }, create: { organizationId, year, next: 1 }, update: { next: { increment: 1 } } });
  return billPaymentNumber(year, counter.next);
}

/** MUT-792: a stored choice as the store returns it. */
function toStatementChoice(row: Prisma.BankStatementChoiceGetPayload<object>): StatementChoiceRecord {
  return {
    rowKey: row.rowKey,
    choice: row.choice as StatementChoiceRecord['choice'],
    categoryId: row.categoryId,
    customerId: row.customerId,
    link: (row.linkKind === 'expense' || row.linkKind === 'receipt' || row.linkKind === 'payment') && row.linkId ? { kind: row.linkKind, id: row.linkId } : null,
    description: row.description,
    occurredOn: row.occurredOn as StatementChoiceRecord['occurredOn'],
    sign: row.sign as StatementChoiceRecord['sign'],
    targetProfileId: row.targetProfileId,
    updatedAt: row.updatedAt,
  };
}

/** MUT-791: a statement read as the store returns it. The JSON columns hold what this code wrote. */
function toStatementRead(row: Prisma.BankStatementReadGetPayload<object>): BankStatementReadRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    uploadedByUserId: row.uploadedByUserId,
    storageKey: row.storageKey,
    fileSha256: row.fileSha256,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    status: row.status as BankStatementReadRecord['status'],
    failReason: row.failReason,
    pagesTotal: row.pagesTotal,
    pagesDone: row.pagesDone,
    attempts: row.attempts,
    leaseUntil: row.leaseUntil,
    firstClaimedAt: row.firstClaimedAt,
    windows: row.windows as unknown as StatementWindowRecord[],
    result: row.result as unknown as BankStatementReadRecord['result'],
    aiSuggestions: (row.aiSuggestions ?? null) as unknown as NonNullable<BankStatementReadRecord['aiSuggestions']> | null,
    expiresAt: row.expiresAt,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    periodFrom: row.periodFrom ? row.periodFrom.toISOString().slice(0, 10) : null,
    periodTo: row.periodTo ? row.periodTo.toISOString().slice(0, 10) : null,
    totalMinor: row.totalMinor === null ? null : row.totalMinor.toString(),
    summaryCurrency: row.summaryCurrency,
    confirmId: row.confirmId,
    confirmedAt: row.confirmedAt,
    paymentAccountId: row.paymentAccountId,
    source: row.source === 'agent' ? 'agent' : 'upload',
    openedAt: row.openedAt,
    pushedAt: row.pushedAt,
  };
}

/** MUT-1391: which reads a call may find: uploaded statements, or the agent reviews of one sender. The one privacy wall. */
function statementOwnedBy(agentOf?: string | null) {
  return agentOf === undefined ? { source: 'upload' } : { source: 'agent', uploadedByUserId: agentOf };
}

/** MUT-1495 (ADR-510 d5): the summary columns of a finished read (bank-statements/summary.ts). */
function summaryColumns(reading: StatementReading) {
  const s = statementSummaryOf(reading);
  return {
    periodFrom: s.periodFrom ? new Date(`${s.periodFrom}T00:00:00.000Z`) : null,
    periodTo: s.periodTo ? new Date(`${s.periodTo}T00:00:00.000Z`) : null,
    totalMinor: s.totalMinor === null ? null : BigInt(s.totalMinor),
    summaryCurrency: s.currency,
  };
}

/** MUT-1135: a Confirm as the store returns it. */
function toStatementConfirm(row: Prisma.BankStatementConfirmGetPayload<object>): StatementConfirmRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    readId: row.readId,
    statementMonth: row.statementMonth,
    requestKey: row.requestKey,
    counts: row.counts as unknown as StatementConfirmCounts,
    confirmedByUserId: row.confirmedByUserId,
    confirmedAt: row.confirmedAt,
    undoneAt: row.undoneAt,
    paymentAccountId: row.paymentAccountId,
  };
}

/** MUT-1135: up to 2,000 rows are written in one transaction, and the read's lock may be waited on. */
const STATEMENT_TX_OPTIONS = { timeout: 60_000, maxWait: 10_000 } as const;

/** MUT-1135: thrown inside Confirm's transaction (rolling it back) when a LINK's expense is gone. */
class StatementLinkGone extends Error {
  constructor(readonly expenseId: string) {
    super('statement link target gone');
  }
}

/** MUT-1135: thrown inside Undo's transaction when an entry was touched (nothing is written then). */
class StatementUndoTooLate extends Error {
  constructor(readonly record: BankStatementReadRecord) {
    super('statement undo too late');
  }
}

/** MUT-1135: locks the read (two Confirms, a Confirm and an Undo, or a Confirm and a choice save queue here). */
async function lockStatementRead(tx: Tx, organizationId: string, readId: string, agentOf?: string) {
  await tx.$executeRaw`SELECT 1 FROM "bank_statement_reads" WHERE "id" = ${readId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  return tx.bankStatementRead.findFirst({ where: { id: readId, organizationId, ...statementOwnedBy(agentOf) } });
}

/**
 * MUT-2558: the payment each row key of a Confirm stands for. `entryId` of a `link` may be an expense: it finds no payment
 * and is left out. A reversed payment is followed to the one that replaced it.
 */
async function statementRowPayments(
  keys: ReadonlyArray<{ rowKeySha256: string; entryKind: string; entryId: string | null }>,
  find: (where: { id: { in: string[] } } | { replacesPaymentId: { in: string[] } }) => Promise<Array<PaymentRecord & { customer: { name: string } | null }>>,
): Promise<StatementRowPayment[]> {
  if (keys.length === 0) return [];
  const current = new Map((await find({ id: { in: keys.map((k) => k.entryId!) } })).map((p) => [p.id, p] as const));
  for (;;) {
    const reversed = [...current].filter(([, p]) => p.status === 'REVERSED');
    const next = reversed.length > 0 ? new Map((await find({ replacesPaymentId: { in: reversed.map(([, p]) => p.id) } })).map((p) => [p.replacesPaymentId!, p] as const)) : new Map<string, never>();
    if (next.size === 0) break;
    for (const [entryId, p] of reversed) if (next.has(p.id)) current.set(entryId, next.get(p.id)!);
  }
  return keys.flatMap((k) => {
    const p = current.get(k.entryId!);
    return p ? [{ rowKeySha256: k.rowKeySha256, linked: k.entryKind === 'link', paymentId: p.id, receivedOn: p.receivedOn, customerName: p.customer?.name ?? null, reversed: p.status === 'REVERSED' }] : [];
  });
}

/** MUT-1135 (ports.ts `bankStatementReads.confirm`). */
async function confirmStatementTx(tx: Tx, input: ConfirmStatementInput): Promise<ConfirmStatementResult> {
  const { organizationId, readId, confirmId, userId, at } = input;
  const captureSource = input.agentOf ? MCP_CAPTURE_SOURCE : STATEMENT_CAPTURE_SOURCE;
  const row = await lockStatementRead(tx, organizationId, readId, input.agentOf);
  if (!row) return { kind: 'not_found' };
  if (row.status === 'CONFIRMED') {
    const confirm = row.confirmId ? await tx.bankStatementConfirm.findFirst({ where: { id: row.confirmId, organizationId } }) : null;
    return { kind: 'already_confirmed', record: toStatementRead(row), confirm: confirm ? toStatementConfirm(confirm) : null };
  }
  if ((row.status !== 'DONE' && row.status !== 'REVIEW') || !row.result) return { kind: 'not_ready', record: toStatementRead(row) };
  if (row.version !== input.expectedVersion) return { kind: 'stale', record: toStatementRead(row) };
  // MUT-1200, MUT-1452: an expense or income row dated in a closed month refuses the whole Confirm (nothing is written); links and skips are never locked.
  // The expense rows are checked here, in profile order; an income row where it takes its number.
  // MUT-1358: checked in each row's own profile, in id order.
  const datesByProfile = new Map<string, string[]>();
  for (const e of input.entries) if (e.kind === 'expense') datesByProfile.set(e.targetProfileId ?? organizationId, [...(datesByProfile.get(e.targetProfileId ?? organizationId) ?? []), e.expense.occurredOn]);
  for (const profileId of [...datesByProfile.keys()].sort()) await lockOpenPeriod(tx, profileId, datesByProfile.get(profileId)!);

  const confirm = await tx.bankStatementConfirm.create({
    data: { id: confirmId, organizationId, readId, statementMonth: input.statementMonth, requestKey: input.requestKey, counts: input.counts as unknown as Prisma.InputJsonValue, confirmedByUserId: userId, confirmedAt: at, paymentAccountId: input.paymentAccountId ?? null },
  });
  const made: StatementConfirmMade = { confirmId, expenseIds: [], paymentIds: [], linkedExpenseIds: [], receiptIds: [], profileOf: {} };
  const keys: Array<{ organizationId: string; rowKeySha256: string; entryKind: string; entryId: string | null }> = [];
  for (const entry of input.entries) {
    // MUT-1358: a row goes to its own profile (absent: the upload's); the Confirm itself stays the upload's.
    const target = entry.targetProfileId ?? organizationId;
    if (entry.kind === 'expense') {
      // MUT-1831: the receipt it approves, locked as an approval locks it (after the period lock); filed by an earlier row
      // of this Confirm, or by anything else since, it is gone and nothing is written.
      if (entry.receipt && (await lockToReviewReceipt(tx, target, entry.receipt.id))) throw new StatementLinkGone(entry.receipt.id);
      const expense = await createExpenseRow(tx, { ...entry.expense, organizationId: target, createdByUserId: userId, captureSource, statementConfirmId: confirmId }, at);
      made.expenseIds.push(expense.id);
      made.profileOf![expense.id] = target;
      if (entry.receipt) {
        await markReceiptFiled(tx, target, entry.receipt.id, {
          expenseId: expense.id, approved: entry.receipt.approved as unknown as Prisma.InputJsonValue, approvedAt: at, approvedByUserId: userId, statementConfirmId: confirmId,
        });
        made.receiptIds!.push(entry.receipt.id);
        made.profileOf![entry.receipt.id] = target;
      }
      keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'expense', entryId: expense.id });
    } else if (entry.kind === 'income') {
      const { payment } = await createPaymentTx(
        tx,
        { ...entry.income, organizationId: target, createdByUserId: userId, captureSource, statementConfirmId: confirmId, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations: [], clientRequestKey: null },
        at,
      );
      made.paymentIds.push(payment.id);
      made.profileOf![payment.id] = target;
      keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'income', entryId: payment.id });
    } else if (entry.kind === 'link') {
      // The expense's own lock, as an edit or a receipt takes it; a mark only (no version move: it is not an edit).
      if (!(await lockLiveExpense(tx, target, entry.expenseId))) throw new StatementLinkGone(entry.expenseId);
      await tx.expense.updateMany({ where: { id: entry.expenseId, organizationId: target }, data: { statementLinkConfirmId: confirmId } });
      made.linkedExpenseIds.push(entry.expenseId);
      made.profileOf![entry.expenseId] = target;
      keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'link', entryId: entry.expenseId });
    } else if (entry.kind === 'linkPayment') {
      // MUT-2558: the mark and its checks are one conditional write, on the amounts just read: two rows, or two people, can't
      // both take the payment. No version move. Through the client, so the journal sees every write to payments (MUT-1282).
      const free = { id: entry.paymentId, organizationId: target, status: 'POSTED' as const, currency: entry.currency, statementConfirmId: null, statementLinkConfirmId: null };
      const seen = await tx.payment.findFirst({ where: free, select: { amountMinor: true, withheldMinor: true } });
      if (!seen || seen.amountMinor - seen.withheldMinor !== entry.receivedMinor) throw new StatementLinkGone(entry.paymentId);
      const { count: marked } = await tx.payment.updateMany({ where: { ...free, ...seen }, data: { statementLinkConfirmId: confirmId } });
      if (marked !== 1) throw new StatementLinkGone(entry.paymentId);
      (made.linkedPaymentIds ??= []).push(entry.paymentId);
      made.profileOf![entry.paymentId] = target;
      keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'link', entryId: entry.paymentId });
    } else {
      keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'skip', entryId: null });
    }
  }
  // A key already recorded stays its first Confirm's (Undo of this one must not take it away).
  await tx.bankStatementRowKey.createMany({
    data: keys.map((k) => ({ organizationId: k.organizationId, rowKeySha256: k.rowKeySha256, statementMonth: input.statementMonth, entryKind: k.entryKind, entryId: k.entryId, confirmedAt: at, confirmId })),
    skipDuplicates: true,
  });
  const updated = await tx.bankStatementRead.update({ where: { id: readId }, data: { status: 'CONFIRMED', confirmId, confirmedAt: at, expiresAt: input.agentOf ? new Date(at.getTime() + STATEMENT_RETENTION_MS) : null, windows: [], version: { increment: 1 }, updatedAt: at } });
  const events = input.audit(made);
  if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
  return { kind: 'confirmed', record: toStatementRead(updated), confirm: toStatementConfirm(confirm), made };
}

/** MUT-1135 (ports.ts `bankStatementReads.undoConfirm`). */
async function undoStatementConfirmTx(tx: Tx, input: UndoStatementConfirmInput): Promise<UndoStatementConfirmResult> {
  const { organizationId, readId, at } = input;
  await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '${RECEIPT_LOCK_TIMEOUT}'`);
  const row = await lockStatementRead(tx, organizationId, readId, input.agentOf);
  if (!row) return { kind: 'not_found' };
  if (row.status !== 'CONFIRMED' || !row.confirmId) return { kind: 'not_confirmed', record: toStatementRead(row) };
  const confirmId = row.confirmId;
  const tooLate = () => new StatementUndoTooLate(toStatementRead(row));

  // The entries' own locks, in id order (an edit, a delete and a receipt take the expense's; an allocation the payment's).
  const expenses = await tx.$queryRaw<Array<{ id: string; organizationId: string; deletedAt: Date | null; version: number; receiptWaived: boolean }>>`
    SELECT "id", "organizationId"::text AS "organizationId", "deletedAt", "version", "receiptWaived" FROM "expenses" WHERE "statementConfirmId" = ${confirmId}::uuid ORDER BY "id" FOR NO KEY UPDATE`;
  if (expenses.some((e) => e.deletedAt !== null || e.version !== 1 || e.receiptWaived)) throw tooLate();
  const expenseIds = expenses.map((e) => e.id);
  // MUT-1831: the receipts Confirm approved as expenses, locked after their expenses (the order receipt writes take); each
  // must still be live and on its expense. Any other receipt on an expense Confirm made is a touch.
  const approvedHere = await tx.$queryRaw<Array<{ id: string; organizationId: string; expenseId: string | null; filingStatus: string; deletedAt: Date | null }>>`
    SELECT "id", "organizationId"::text AS "organizationId", "expenseId"::text AS "expenseId", "filingStatus"::text AS "filingStatus", "deletedAt" FROM "expense_receipts" WHERE "statementConfirmId" = ${confirmId}::uuid ORDER BY "id" FOR UPDATE`;
  if (approvedHere.some((x) => x.deletedAt !== null || x.filingStatus !== 'FILED' || !x.expenseId || !expenseIds.includes(x.expenseId))) throw tooLate();
  if (expenseIds.length > 0 && (await tx.expenseReceipt.count({ where: { expenseId: { in: expenseIds }, deletedAt: null, OR: [{ statementConfirmId: null }, { statementConfirmId: { not: confirmId } }] } })) > 0) throw tooLate();
  const payments = await tx.$queryRaw<Array<{ id: string; organizationId: string; status: string; origin: string; version: number; allocatedMinor: bigint }>>`
    SELECT "id", "organizationId"::text AS "organizationId", "status"::text AS "status", "origin"::text AS "origin", "version", "allocatedMinor" FROM "payments" WHERE "statementConfirmId" = ${confirmId}::uuid ORDER BY "id" FOR UPDATE`;
  if (payments.some((p) => p.status !== 'POSTED' || p.origin !== 'CAPTURE' || p.version !== 1 || p.allocatedMinor !== 0n)) throw tooLate();
  const paymentIds = payments.map((p) => p.id);
  if (paymentIds.length > 0 && (await tx.externalInvoice.count({ where: { entryKind: 'RECEIVED', entryId: { in: paymentIds }, removedAt: null } })) > 0) throw tooLate();

  // MUT-1831: before their expenses go, so the filing CHECK (FILED exactly when an expense or a bill is set) holds throughout.
  if (approvedHere.length > 0) {
    await tx.expenseReceipt.updateMany({
      where: { statementConfirmId: confirmId },
      data: { expenseId: null, filingStatus: 'TO_REVIEW', unknownAt: null, approved: Prisma.DbNull, approvedAt: null, approvedByUserId: null, statementConfirmId: null, version: { increment: 1 } },
    });
  }
  if (expenseIds.length > 0) await tx.expense.updateMany({ where: { id: { in: expenseIds } }, data: { deletedAt: at, version: { increment: 1 }, updatedAt: at } });
  // Reversed as an undone capture (MUT-61): gone from the feeds and statements as if never recorded; the number stays used.
  for (const id of paymentIds) if (!(await markReversedTx(tx, id, 1, CAPTURE_UNDO_REASON, null, at))) throw tooLate();
  // MUT-1358: the Confirm's entries may be in several profiles; its id is unique to this read, so no profile filter.
  const linked = await tx.expense.findMany({ where: { statementLinkConfirmId: confirmId }, select: { id: true, organizationId: true }, orderBy: { id: 'asc' } });
  await tx.expense.updateMany({ where: { statementLinkConfirmId: confirmId }, data: { statementLinkConfirmId: null } });
  // MUT-2558: whatever happened to a linked payment since, it was the person's own: only the mark goes.
  const linkedPayments = await tx.payment.findMany({ where: { statementLinkConfirmId: confirmId }, select: { id: true, organizationId: true }, orderBy: { id: 'asc' } });
  if (linkedPayments.length > 0) await tx.payment.updateMany({ where: { statementLinkConfirmId: confirmId }, data: { statementLinkConfirmId: null } });
  await tx.bankStatementRowKey.deleteMany({ where: { confirmId } });
  const confirm = await tx.bankStatementConfirm.update({ where: { id: confirmId }, data: { undoneAt: at } });
  const updated = await tx.bankStatementRead.update({ where: { id: readId }, data: { status: 'REVIEW', confirmId: null, confirmedAt: null, expiresAt: new Date(at.getTime() + STATEMENT_RETENTION_MS), version: { increment: 1 }, updatedAt: at } });
  const profileOf: Record<string, string> = {};
  for (const e of expenses) profileOf[e.id] = e.organizationId;
  for (const p of payments) profileOf[p.id] = p.organizationId;
  for (const l of [...linked, ...linkedPayments]) profileOf[l.id] = l.organizationId;
  for (const x of approvedHere) profileOf[x.id] = x.organizationId;
  const made: StatementConfirmMade = { confirmId, expenseIds, paymentIds, linkedExpenseIds: linked.map((l) => l.id), ...(linkedPayments.length > 0 ? { linkedPaymentIds: linkedPayments.map((p) => p.id) } : {}), receiptIds: approvedHere.map((x) => x.id), profileOf };
  const events = input.audit(made);
  if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
  return { kind: 'undone', record: toStatementRead(updated), confirm: toStatementConfirm(confirm), made };
}

/** MUT-1013: the person's AI receipt reading columns. */
const RECEIPT_AI_SELECT = { receiptAiConsentAt: true, receiptAiConsentVersion: true, receiptAiOfferDismissedVersion: true, receiptAiBackfilledAt: true } as const;

function toReceiptAiState(row: { receiptAiConsentAt: Date | null; receiptAiConsentVersion: string | null; receiptAiOfferDismissedVersion: string | null; receiptAiBackfilledAt: Date | null }): ReceiptAiState {
  return { consentAt: row.receiptAiConsentAt, consentVersion: row.receiptAiConsentVersion, offerDismissedVersion: row.receiptAiOfferDismissedVersion, backfilledAt: row.receiptAiBackfilledAt };
}

// ---- MUT-507 slice 5 (epic MUT-1294, ADR-448): approving inbox items into income (ports.ts `incomeInvoiceApprovals`) ----

/** Thrown inside an approval's transaction: it rolls back whatever was written and the store answers `result`. */
class InboxApprovalStop extends Error {
  constructor(readonly result: ApproveIncomeInvoicesResult) {
    super('income invoice approval stopped');
  }
}

const inboxRefusal = (reason: InboxApprovalRefusal, details?: JsonObject) => new InboxApprovalStop({ kind: 'refused', reason, ...(details ? { details } : {}) });

/** The approval's transaction may lock several entries and create a client: the payment writes' budget, not 5 s. */
const INBOX_APPROVAL_TX_OPTIONS = { timeout: 30_000, maxWait: 10_000 } as const;

type InboxFile = NonNullable<Awaited<ReturnType<typeof incomeInvoiceScanStateTx>>>;
interface LockedOwed {
  id: string;
  origin: string;
  currency: string;
  customerId: string;
  status: string;
  deletedAt: Date | null;
  grossMinor: bigint;
  paidMinor: bigint;
  creditedMinor: bigint;
}

/**
 * MUT-507 slice 5: one approval (ports.ts `approve`). The organization's lock first (MUT-507 review): approvals of one
 * profile queue, so the number check and the client lookup below see every approval committed before, and the walk-in
 * client is made once. Then the claims, in id order (two daily totals sharing an item queue on it rather than
 * deadlock), each pinned to the item as the approval read it (STALE); every entry it touches under its row lock (as
 * statement Undo takes them), re-checked there; nothing written survives a refusal.
 */
async function approveIncomeInvoicesTx(tx: Tx, input: ApproveIncomeInvoicesInput): Promise<ApproveIncomeInvoicesResult> {
  const { organizationId, at } = input;
  await lockOrganization(tx, organizationId);
  const items = [...input.items].sort((a, b) => (a.invoiceId < b.invoiceId ? -1 : a.invoiceId > b.invoiceId ? 1 : 0));
  let before: { outcome: IncomeInvoiceOutcome | null } | null = null;
  let claimed = 0;
  for (const item of items) {
    const claim = await claimIncomeInvoiceForApprovalTx(tx, { organizationId, id: item.invoiceId, userId: input.userId, at, outcome: { action: input.write.action }, number: item.number, ...(item.expected ? { expected: item.expected } : {}) });
    if (claim.kind === 'not_found') throw inboxRefusal('NOT_FOUND', { invoiceId: item.invoiceId });
    if (claim.kind === 'not_reviewable') throw inboxRefusal('NOT_REVIEWABLE', { invoiceId: item.invoiceId, status: claim.record.status });
    if (claim.kind === 'stale') throw inboxRefusal('STALE', { invoiceId: item.invoiceId, version: claim.record.version });
    if (claim.kind === 'already_approved') before ??= { outcome: claim.outcome };
    else claimed += 1;
  }
  // Approved before as a whole: its stored outcome. Partly (a daily total overlapping an approved item): refused.
  if (before) throw claimed === 0 ? new InboxApprovalStop({ kind: 'already_approved', outcome: before.outcome }) : inboxRefusal('NOT_REVIEWABLE', { status: 'APPROVED' });
  if (!input.allowDuplicate) for (const item of items) await assertInboxNumberNewTx(tx, input, item.number);

  const files = new Map<string, InboxFile>();
  for (const item of items) {
    const file = await incomeInvoiceScanStateTx(tx, organizationId, item.invoiceId);
    if (!file || file.storageKey === '') throw inboxRefusal('NOT_FOUND', { invoiceId: item.invoiceId });
    if (input.requireClean && file.scanStatus !== 'CLEAN') throw inboxRefusal('NOT_SCANNED', { invoiceId: item.invoiceId, scanStatus: file.scanStatus });
    files.set(item.invoiceId, file);
    if (item.edited !== undefined) await tx.incomeInvoice.updateMany({ where: { id: item.invoiceId, organizationId }, data: { edited: item.edited as Prisma.InputJsonValue } });
  }

  const made = await writeInboxApprovalTx(tx, input, items, files);
  for (const item of items) await setIncomeInvoiceOutcomeTx(tx, organizationId, item.invoiceId, made.outcome);
  const events = input.audit(made);
  if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
  const rows = await tx.incomeInvoice.findMany({ where: { organizationId, id: { in: items.map((i) => i.invoiceId) } }, orderBy: { id: 'asc' } });
  return { kind: 'approved', made, records: rows.map(toIncomeInvoice) };
}

/** MUT-2793: the version a daily total's Owed and Received are at when the approval ends (created, then allocated). */
const AS_APPROVED_VERSION = 2;

/** ports.ts `undoDaily`. The organization's lock first, as approvals take it, so a repeat waits and finds it undone. */
async function undoDailyTotalTx(tx: Tx, input: UndoDailyTotalInput): Promise<UndoDailyTotalResult> {
  const { organizationId, receivableId, at } = input;
  await lockOrganization(tx, organizationId);
  const links = await tx.externalInvoice.findMany({ where: { organizationId, entryKind: 'OWED', entryId: receivableId, part: true } });
  if (links.length === 0) return { kind: 'not_found' };
  const attachmentIds = links.map((l) => l.attachmentId);
  const items = async () => (await tx.incomeInvoice.findMany({ where: { organizationId, attachmentId: { in: attachmentIds } }, orderBy: { id: 'asc' } })).map(toIncomeInvoice);
  const [owed] = await tx.$queryRaw<Array<{ deletedAt: Date | null }>>`SELECT "deletedAt" FROM "receivables" WHERE "id" = ${receivableId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  if (!owed) return { kind: 'not_found' };
  if (owed.deletedAt && links.every((l) => l.removedAt)) return { kind: 'already_undone', records: await items() };
  const receivable = await tx.receivable.findUniqueOrThrow({ where: { id: receivableId } });
  const allocations = await tx.paymentAllocation.findMany({ where: { organizationId, receivableId, releasedAt: null } });
  const paymentIds = allocations.map((a) => a.paymentId);
  const payments = await tx.$queryRaw<Array<{ id: string; status: string; version: number; receivedOn: string; matched: boolean }>>`
    SELECT "id"::text AS "id", "status"::text AS "status", "version", "receivedOn", ("statementConfirmId" IS NOT NULL OR "statementLinkConfirmId" IS NOT NULL) AS "matched"
    FROM "payments" WHERE "id" = ANY(${paymentIds}::uuid[]) AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;

  const documents =
    (await tx.issuedDocument.count({ where: { organizationId, OR: [{ receivableId }, { paymentId: { in: paymentIds } }] } })) +
    (await tx.issuedDocumentPaymentLine.count({ where: { organizationId, paymentId: { in: paymentIds } } }));
  const invoices = await tx.externalInvoice.count({ where: { organizationId, part: false, removedAt: null, entryId: { in: [receivableId, ...paymentIds] } } });
  if (documents + invoices > 0) return { kind: 'refused', reason: 'INVOICED' };

  const payment = payments[0];
  const records = await items();
  const asApproved =
    !receivable.deletedAt && receivable.version === AS_APPROVED_VERSION && receivable.creditedMinor === 0n && receivable.writtenOffMinor === 0n &&
    allocations.length === 1 && payment !== undefined && payment.status === 'POSTED' && payment.version === AS_APPROVED_VERSION && !payment.matched &&
    links.every((l) => !l.removedAt) && records.length === links.length && records.every((r) => r.status === 'APPROVED' && r.outcome?.receivableId === receivableId);
  if (!asApproved) return { kind: 'refused', reason: 'ENTRY_CHANGED' };
  await lockOpenPeriod(tx, organizationId, [receivable.postingDate, payment.receivedOn]);

  if (!(await markReversedTx(tx, payment.id, AS_APPROVED_VERSION, CAPTURE_UNDO_REASON, null, at))) return { kind: 'refused', reason: 'ENTRY_CHANGED' };
  await releaseAllocationsTx(tx, allocations);
  await tx.receivable.update({ where: { id: receivableId }, data: { deletedAt: at } });
  await tx.externalInvoice.updateMany({ where: { organizationId, entryId: { in: [receivableId, payment.id] }, part: true, removedAt: null }, data: { removedAt: at } });
  await tx.attachment.updateMany({ where: { organizationId, id: { in: attachmentIds }, deletedAt: null }, data: { deletedAt: at } });
  await tx.incomeInvoice.updateMany({
    where: { organizationId, id: { in: records.map((r) => r.id) } },
    data: { status: 'TO_REVIEW', outcome: Prisma.DbNull, approvedAt: null, approvedByUserId: null, approvedNumber: null, version: { increment: 1 } },
  });
  const events = input.audit({ invoiceIds: records.map((r) => r.id), paymentId: payment.id });
  if (events.length > 0) await tx.auditEvent.createMany({ data: auditRows(events, at) });
  return { kind: 'undone', records: await items() };
}

/** The entries, attachments and links of one approval (`approveIncomeInvoicesTx`, after the claims). */
async function writeInboxApprovalTx(tx: Tx, input: ApproveIncomeInvoicesInput, items: readonly InboxApprovalItem[], files: ReadonlyMap<string, InboxFile>): Promise<InboxApprovalMade> {
  const { organizationId, write } = input;
  const single = items[0]!;
  const fileOf = (item: InboxApprovalItem) => files.get(item.invoiceId)!;
  const links: string[] = [];
  const link = async (item: InboxApprovalItem, entryKind: ExternalEntryKind, entryId: string, part = false) => links.push(await inboxLinkTx(tx, input, item, fileOf(item), entryKind, entryId, part));
  switch (write.action) {
    case 'attach': {
      if (write.entryKind === 'OWED') {
        const owed = await lockInboxOwedTx(tx, organizationId, write.entryId, write.currency);
        await inboxAttachmentTx(tx, input, single, fileOf(single), { customerId: owed.customerId, paymentId: null });
      } else {
        await lockInboxPaymentTx(tx, organizationId, write.entryId, write.currency);
        await inboxAttachmentTx(tx, input, single, fileOf(single), { customerId: null, paymentId: write.entryId });
      }
      await link(single, write.entryKind, write.entryId);
      const outcome: IncomeInvoiceOutcome = write.entryKind === 'OWED' ? { action: 'attach', receivableId: write.entryId } : { action: 'attach', paymentId: write.entryId };
      return { outcome, createdCustomerId: null, externalInvoiceIds: links };
    }
    case 'settle': {
      // MUT-507 review: MUT-443's order, as payments.create takes them: the payment number (its year counter) before
      // the Owed's row lock, so a settle and a plain payment on the same Owed never deadlock.
      const number = await nextPaymentNumberTx(tx, organizationId, write.payment.receivedOn);
      const owed = await lockInboxOwedTx(tx, organizationId, write.receivableId, write.payment.currency);
      if (owed.origin !== 'ADJUSTMENT' || owed.status !== 'OPEN') throw inboxRefusal('ENTRY_NOT_OPEN');
      if (owed.grossMinor - owed.paidMinor - owed.creditedMinor < write.payment.amountMinor) throw inboxRefusal('EXCEEDS_OUTSTANDING', { outstandingMinor: (owed.grossMinor - owed.paidMinor - owed.creditedMinor).toString() });
      const paying = inboxPaymentInput(input, write.payment, owed.customerId, [{ receivableId: owed.id, amountMinor: write.payment.amountMinor }]);
      await assertPaymentRefsTx(tx, paying);
      const { payment } = await insertPaymentTx(tx, paying, number, input.at);
      await inboxAttachmentTx(tx, input, single, fileOf(single), { customerId: null, paymentId: payment.id });
      await link(single, 'RECEIVED', payment.id);
      return { outcome: { action: 'settle', receivableId: owed.id, paymentId: payment.id, customerId: owed.customerId }, createdCustomerId: null, externalInvoiceIds: links };
    }
    case 'credit': {
      const owed = await lockInboxOwedTx(tx, organizationId, write.receivableId, write.currency);
      if (owed.origin !== 'ADJUSTMENT') throw inboxRefusal('ENTRY_NOT_FOUND');
      if (owed.status !== 'OPEN') throw inboxRefusal('ENTRY_NOT_OPEN');
      const { credit } = await creditTx(tx, organizationId, owed.id, write.credit, input.at);
      await inboxAttachmentTx(tx, input, single, fileOf(single), { customerId: owed.customerId, paymentId: null });
      return { outcome: { action: 'credit', receivableId: owed.id, creditId: credit.id, customerId: owed.customerId }, createdCustomerId: null, externalInvoiceIds: links };
    }
    case 'add':
    case 'daily': {
      const client = await inboxCustomerTx(tx, organizationId, write.customer, input.at);
      const receivableInput = { ...write.receivable, organizationId, customerId: client.customerId };
      const paymentFields = write.payment;
      const { receivable, payment } = paymentFields
        ? await createPaidOwedTx(tx, receivableInput, inboxPaymentInput(input, paymentFields, client.customerId, []), input.at)
        : { receivable: await createAdjustmentTx(tx, receivableInput, input.at), payment: null };
      const part = write.action === 'daily';
      for (const item of items) {
        await inboxAttachmentTx(tx, input, item, fileOf(item), payment ? { customerId: null, paymentId: payment.id } : { customerId: client.customerId, paymentId: null });
        await link(item, 'OWED', receivable.id, part);
        if (payment) await link(item, 'RECEIVED', payment.id, part);
      }
      const outcome: IncomeInvoiceOutcome = { action: write.action, receivableId: receivable.id, ...(payment ? { paymentId: payment.id } : {}), customerId: client.customerId };
      return { outcome, createdCustomerId: client.created ? client.customerId : null, externalInvoiceIds: links };
    }
  }
}

/**
 * MUT-507 (ADR-448 decision 6): an Owed and the Received that pays it in full, in the caller's transaction (an
 * invoice-receipt, a receipt, a day's walk-in sales). The payment's allocations are replaced by the one to this Owed.
 * Lock order (MUT-507 review): the receivable counter, then the payment counter (as issueTx takes them), and only then
 * the one receivable row it locks, the Owed it just made, which no other writer can hold.
 */
async function createPaidOwedTx(tx: Tx, owed: CreateAdjustmentReceivableInput, payment: CreatePaymentInput, at: Date): Promise<{ receivable: ReceivableRecord; payment: PaymentRecord }> {
  const receivable = await createAdjustmentTx(tx, owed, at);
  const paid = await createPaymentTx(tx, { ...payment, currency: owed.currency, amountMinor: owed.grossMinor, allocations: [{ receivableId: receivable.id, amountMinor: owed.grossMinor }] }, at);
  return { receivable: await tx.receivable.findUniqueOrThrow({ where: { id: receivable.id } }), payment: paid.payment };
}

function inboxPaymentInput(input: ApproveIncomeInvoicesInput, fields: InboxPaymentFields, customerId: string | null, allocations: AllocationInput[]): CreatePaymentInput {
  return { ...fields, organizationId: input.organizationId, customerId, projectId: null, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations };
}

/** An Owed of the profile under its row lock: live (not voided), not a document MTB3A issued, the currency, no MTB3A invoice. */
async function lockInboxOwedTx(tx: Tx, organizationId: string, receivableId: string, currency: string): Promise<LockedOwed> {
  const [owed] = await tx.$queryRaw<LockedOwed[]>`
    SELECT "id"::text AS "id", "origin"::text AS "origin", "currency", "customerId"::text AS "customerId", "status"::text AS "status", "deletedAt", "grossMinor", "paidMinor", "creditedMinor"
    FROM "receivables" WHERE "id" = ${receivableId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  if (!owed) throw inboxRefusal('ENTRY_NOT_FOUND');
  if (owed.deletedAt) throw inboxRefusal('ENTRY_NOT_OPEN');
  if (owed.origin === 'ISSUED_DOCUMENT') throw inboxRefusal('ISSUED_HERE');
  if (owed.currency !== currency) throw inboxRefusal('CURRENCY_MISMATCH');
  const documented = await tx.issuedDocument.findFirst({ where: { organizationId, receivableId, docType: { notIn: ['CREDIT_NOTE', 'PAYMENT_REQUEST'] } }, select: { id: true } });
  if (documented) throw inboxRefusal('HAS_DOCUMENT', { documentId: documented.id });
  return owed;
}

/** A Received of the profile under its row lock (as statement Undo takes it): POSTED, not a document's, the currency, no MTB3A receipt. */
async function lockInboxPaymentTx(tx: Tx, organizationId: string, paymentId: string, currency: string): Promise<void> {
  const [payment] = await tx.$queryRaw<Array<{ status: string; origin: string; currency: string }>>`
    SELECT "status"::text AS "status", "origin"::text AS "origin", "currency" FROM "payments" WHERE "id" = ${paymentId}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  if (!payment) throw inboxRefusal('ENTRY_NOT_FOUND');
  if (payment.status !== 'POSTED') throw inboxRefusal('ENTRY_NOT_OPEN');
  if (payment.origin === 'ISSUED_DOCUMENT') throw inboxRefusal('ISSUED_HERE');
  if (payment.currency !== currency) throw inboxRefusal('CURRENCY_MISMATCH');
  const documented = await tx.issuedDocument.findFirst({ where: { organizationId, paymentId, docType: { in: ['RECEIPT', 'TAX_INVOICE_RECEIPT'] } }, select: { id: true } });
  if (documented) throw inboxRefusal('HAS_DOCUMENT', { documentId: documented.id });
}

/** The item's INVOICE attachment under the id minted at upload, with its scan state (opened at once, never scanned again). */
async function inboxAttachmentTx(tx: Tx, input: ApproveIncomeInvoicesInput, item: InboxApprovalItem, file: InboxFile, owner: { customerId: string | null; paymentId: string | null }): Promise<void> {
  // MUT-2793: an item approved, undone and approved again keeps its id, so its removed row makes way.
  await tx.attachment.deleteMany({ where: { id: file.attachmentId, organizationId: input.organizationId, deletedAt: { not: null } } });
  await tx.attachment.create({
    data: {
      id: file.attachmentId,
      organizationId: input.organizationId,
      kind: 'INVOICE',
      filename: file.filename,
      mimeType: file.mimeType,
      sizeBytes: file.sizeBytes,
      storageKey: file.storageKey,
      customerId: owner.customerId,
      paymentId: owner.paymentId,
      invoiceNumber: item.number,
      invoiceDate: item.documentDate,
      requestId: input.requestId,
      status: 'READY',
      createdAt: input.at,
      completedAt: input.at,
      scanStatus: file.scanStatus,
      objectGeneration: file.objectGeneration,
      scanAttempts: file.scanAttempts,
      scanQueuedAt: file.scanQueuedAt,
      scannedAt: file.scannedAt,
      scanEngine: file.scanEngine,
    },
  });
}

/** One MUT-647 link on the item's attachment (stored just before); `exists` refuses the approval. */
async function inboxLinkTx(tx: Tx, input: ApproveIncomeInvoicesInput, item: InboxApprovalItem, file: InboxFile, entryKind: ExternalEntryKind, entryId: string, part: boolean): Promise<string> {
  const linked = await attachExternalTx(
    tx,
    { organizationId: input.organizationId, entryKind, entryId, attachmentId: file.attachmentId, number: item.number, documentDate: item.documentDate, createdByUserId: input.userId, createdAt: input.at, part, docType: item.docType },
    null,
  );
  if (linked.kind === 'exists') throw inboxRefusal('EXTERNAL_INVOICE_EXISTS', { externalInvoiceId: linked.record.id, entryKind, entryId });
  return linked.record.id;
}

/**
 * MUT-507 review (duplicate guard, in the transaction): a live link with the number on the profile, or, for a credit
 * note (it writes no link), an earlier approved credit note with it, refuses DOCUMENT_NUMBER_EXISTS with that entry. The
 * caller holds the organization's lock, so an approval committed a moment ago is seen. This approval's own claims are
 * left out (each claim stamps its number).
 */
async function assertInboxNumberNewTx(tx: Tx, input: ApproveIncomeInvoicesInput, number: string): Promise<void> {
  const { organizationId } = input;
  const same = await tx.externalInvoice.findFirst({ where: { organizationId, number, removedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { entryKind: true, entryId: true } });
  if (same) throw new InboxApprovalStop({ kind: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', details: { number }, entry: { kind: same.entryKind === 'RECEIVED' ? 'RECEIVED' : 'OWED', id: same.entryId } });
  if (input.write.action !== 'credit') return;
  const credited = await approvedCreditNoteTx(tx, organizationId, number, input.items.map((i) => i.invoiceId));
  if (credited) throw new InboxApprovalStop({ kind: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', details: { number }, ...(credited.receivableId ? { entry: { kind: 'OWED' as const, id: credited.receivableId } } : {}) });
}

/**
 * The approved Owed's client, under the organization's row lock the approval took first, so two approvals at once make
 * one client. The walk-in client is found by its marker row (never by name: the person may rename it). A client found
 * from what was read (MUT-507 review): the registration number, else the one client with that name, else a new one.
 */
async function inboxCustomerTx(tx: Tx, organizationId: string, customer: InboxApprovalCustomer, at: Date): Promise<{ customerId: string; created: boolean }> {
  if (customer.kind === 'existing') {
    const found = await tx.customer.findFirst({ where: { id: customer.customerId, organizationId }, select: { id: true } });
    if (!found) throw inboxRefusal('CUSTOMER_NOT_FOUND');
    return { customerId: found.id, created: false };
  }
  if (customer.kind === 'new') return { customerId: (await createCustomerTx(tx, { ...customer.customer, organizationId }, at)).id, created: true };
  if (customer.kind === 'find_or_create') {
    if (customer.taxId) {
      const byTaxId = await tx.customer.findFirst({ where: { organizationId, taxId: customer.taxId, status: 'ACTIVE' }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
      if (byTaxId) return { customerId: byTaxId.id, created: false };
    }
    if (!customer.name) throw inboxRefusal('CUSTOMER_REQUIRED_FOR_OWED');
    const active = await tx.customer.findMany({ where: { organizationId, status: 'ACTIVE', id: { not: walkInSalesCustomerIdOf(organizationId) } }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: CLIENT_NAME_SCAN_MAX, select: { id: true, name: true, taxId: true } });
    const named = clientByName(active, customer.name, customer.taxId);
    if (named) return { customerId: named, created: false };
    if (customer.findOnly) throw inboxRefusal('CUSTOMER_NOT_FOUND');
    return { customerId: (await createCustomerTx(tx, { organizationId, name: customer.name, email: null, phone: null, notes: null, taxId: customer.taxId }, at)).id, created: true };
  }
  const marker = await tx.walkInCustomer.findUnique({ where: { organizationId } });
  if (marker) return { customerId: marker.customerId, created: false };
  const created = await createCustomerTx(tx, { organizationId, name: customer.name, email: null, phone: null, notes: null }, at);
  await tx.walkInCustomer.create({ data: { organizationId, customerId: created.id, createdAt: at } });
  return { customerId: created.id, created: true };
}

/** MUT-1443: one cheque on one payment, inside the caller's transaction (the unique owner columns refuse a second). */
async function insertChequeTx(
  tx: Tx,
  base: { organizationId: string; direction: ChequeDirection; owner: { paymentId?: string; billPaymentId?: string; expenseId?: string }; amountMinor: bigint; currency: string; createdByUserId: string | null },
  cheque: NewCheque,
  at: Date,
): Promise<ChequeRecord> {
  const { recordedOn, bundleId, ...details } = cheque;
  return tx.cheque.create({
    data: {
      organizationId: base.organizationId, direction: base.direction, paymentId: base.owner.paymentId ?? null, billPaymentId: base.owner.billPaymentId ?? null, expenseId: base.owner.expenseId ?? null,
      ...details, amountMinor: base.amountMinor, currency: base.currency, state: initialState(base.direction), previousState: null, stateOn: recordedOn, bundleId,
      createdByUserId: base.createdByUserId, version: 1, createdAt: at, updatedAt: at,
    },
  });
}

/** MUT-1443: the cheque row, locked for the rest of the transaction; null when it isn't this profile's. */
async function lockChequeTx(tx: Tx, organizationId: string, id: string): Promise<ChequeRecord | null> {
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "cheques" WHERE "id" = ${id}::uuid AND "organizationId" = ${organizationId}::uuid FOR UPDATE`;
  return locked.length === 0 ? null : tx.cheque.findUniqueOrThrow({ where: { id } });
}

/** MUT-1623 G3: what a cheque list row reads with the page: names only, and the bill payment's first bill. */
const CHEQUE_ROW_INCLUDE = {
  billPayment: { select: { vendorRef: { select: { id: true, canonicalName: true } }, allocations: { select: { billId: true }, orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }], take: 1 } } },
  expense: { select: { vendor: true, vendorRef: { select: { id: true, canonicalName: true } } } },
  payment: { select: { customer: { select: { id: true, name: true } } } },
} satisfies Prisma.ChequeInclude;

function toChequeIntake(row: Prisma.ChequeIntakeGetPayload<object>): ChequeIntakeRecord {
  return {
    id: row.id, organizationId: row.organizationId, receiptId: row.receiptId, inboundEmailId: row.inboundEmailId, classifiedAs: row.classifiedAs, status: row.status, fields: row.fields as ChequeIntakeFields,
    directionScore: row.directionScore, paymentAccountId: row.paymentAccountId, customerId: row.customerId, receivableId: row.receivableId, imageFileId: row.imageFileId, readId: row.readId,
    receivedOn: row.receivedOn as IsoDate, chequeId: row.chequeId, resolvedAt: row.resolvedAt, version: row.version, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

function toChequeRow(row: Prisma.ChequeGetPayload<{ include: typeof CHEQUE_ROW_INCLUDE }>): ChequeRow {
  const { billPayment, expense, payment, ...cheque } = row;
  if (cheque.billPaymentId) {
    const v = billPayment?.vendorRef;
    const first = billPayment?.allocations[0];
    return { ...cheque, counterparty: v ? { kind: 'VENDOR', id: v.id, name: v.canonicalName } : null, opens: first ? { kind: 'BILL', id: first.billId } : null };
  }
  if (cheque.expenseId) {
    const v = expense?.vendorRef;
    const name = v?.canonicalName ?? expense?.vendor ?? null;
    return { ...cheque, counterparty: name ? { kind: 'VENDOR', id: v?.id ?? null, name } : null, opens: { kind: 'EXPENSE', id: cheque.expenseId } };
  }
  const customer = payment?.customer;
  return { ...cheque, counterparty: customer ? { kind: 'CUSTOMER', id: customer.id, name: customer.name } : null, opens: cheque.paymentId ? { kind: 'PAYMENT', id: cheque.paymentId } : null };
}

function chequesByOwner(rows: readonly ChequeRecord[], key: 'paymentId' | 'billPaymentId' | 'expenseId'): Map<string, ChequeRecord> {
  const out = new Map<string, ChequeRecord>();
  for (const c of rows) {
    const owner = c[key];
    if (owner) out.set(owner, c);
  }
  return out;
}

/**
 * MUT-2781 (ADR-835): what would come back by itself if the person removed were invited again: invitations still open to
 * their address, and the addresses they sent this profile's receipts from (`addressesAfterRemoval`).
 */
async function dropPersonalLeftovers(tx: Prisma.TransactionClient, organizationId: string, userId: string, at: Date, addresses: 'delete' | 'pause') {
  if (addresses === 'delete') await tx.receiptEmailSender.deleteMany({ where: { organizationId, userId } });
  else await pauseRemovedSenders(tx, { organizationId, userId, at });
  return endOpenInvites(tx, organizationId, userId, at);
}

/** MUT-2781: every invitation to this profile still open to the person ends; the staff ones are returned for their audit rows. */
async function endOpenInvites(tx: Prisma.TransactionClient, organizationId: string, userId: string, at: Date) {
  const person = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!person?.email) return [];
  // MUT-2892: one opened for their Barmajiyat account may carry another address.
  const linked = await tx.barmajiyatIdentity.findUnique({ where: { userId }, select: { uid: true } });
  await tx.accountantGrant.updateMany({ where: { organizationId, status: 'PENDING', OR: [{ inviteEmail: person.email }, ...(linked ? [{ teamInviteUid: linked.uid }] : [])] }, data: { status: 'REVOKED', revokedAt: at, tokenDigest: null } });
  await tx.ownerInvite.updateMany({ where: { organizationId, inviteEmail: person.email, status: 'PENDING', kind: 'CO_OWNER' }, data: { status: 'CANCELLED', endedAt: at } });
  const pending = await tx.firmInvitation.findMany({ where: { organizationId, email: person.email, status: 'PENDING' }, select: { id: true, organizationId: true, role: true } });
  if (pending.length) await tx.firmInvitation.updateMany({ where: { id: { in: pending.map((i) => i.id) } }, data: { status: 'REVOKED', decidedAt: at } });
  return pending;
}

/** MUT-1549 (design §15.5): the member's managed clients go back to the office's owners and their scope goes. */
async function dropOfficeMember(tx: Prisma.TransactionClient, officeId: string, userId: string): Promise<void> {
  await tx.accountantClientRecord.updateMany({ where: { officeOrganizationId: officeId, managerUserId: userId }, data: { managerUserId: null } });
  await tx.officeMemberScope.deleteMany({ where: { officeOrganizationId: officeId, userId } });
}

/** MUT-2574: a member who stops being staff loses clients' payroll for good: back as staff, an owner decides again. */
async function endStaffPayroll(tx: Prisma.TransactionClient, officeId: string, userIds: readonly string[]): Promise<void> {
  await tx.officeMemberScope.updateMany({ where: { officeOrganizationId: officeId, userId: { in: [...userIds] }, payroll: true }, data: { payroll: false } });
}

/** MUT-2009: a `contact_imports` row as the port's record (the Json columns typed). */
function toContactImport(row: { id: string; organizationId: string; createdByUserId: string | null; kind: string; format: string; storageKey: string | null; sizeBytes: number; rowCount: number; status: string; mapping: unknown; result: unknown; committedAt: Date | null; expiresAt: Date; createdAt: Date; updatedAt: Date }): ContactImportRecord {
  return { ...row, kind: row.kind === 'SUPPLIERS' ? 'suppliers' : 'customers', format: row.format === 'XLSX' ? 'XLSX' : 'CSV', status: row.status as ContactImportRecord['status'], mapping: (row.mapping as ImportMapping | null) ?? null, result: (row.result as ImportResult | null) ?? null };
}
