import { firstLetterhead, NO_LETTERHEAD, type HeldLetterhead } from '../issuing/held-letterhead.js';
import { firstContacts, NO_CONTACTS, patchContacts, type Contacts } from '../issuing/held-contacts.js';
import { bellFieldsOf } from '../receipts/bell-target.js';
import { firmOwnerAudit, isUncreatedFirm, settledFirmOwner } from '../firm-owner.js';
import { FirmMembers } from './memory-firm-owner.js';
import { malafatGrantOf, type OrganizationLineFact } from '../billing/entitlement.js';
import { isWalkInSalesCustomer, walkInSalesCustomer, walkInSalesCustomerIdOf } from '../customers/walk-in.js';
import { linesOfDocument } from '../issuing/payment-lines.js';
import { dayCloseFigures, dayCloseWindow, type DayCloseCash, type DayCloseDocument } from '../issuing/day-close.js';
import type { DayCloseRecord, IssuedDayCloseRepository } from '../issuing/day-close-records.js';
import type { CollectionPushLogRepository } from '../collections/push.js';
import { takeMarketingAskStep } from '../prompts/marketing-email-ask.js';
import { deskMarketingEmail, MARKETING_EMAIL_ID, marketingMailAllowed } from '../consent/marketing-email.js';
import type { HomeDismissal, HomeDismissalRepository } from '../home/dismissals.js';
import { PAYING_SUBSCRIPTION_STATUSES, type SiteAcquisition } from '../analytics/site-acquisition.js';
import { MemoryCaseEvidence, MemoryCollectionCases } from './memory-collection-cases.js';
import { storageKey } from '../attachments/rules.js';
import { assertChequeExpense, assertExpenseRowWritable, assertExpensePatchWritable } from '../expenses/row-guard.js';
import { copyChanges, type IssuerIdentityCopy } from '../business-identity/compose.js';
import { isProofKind } from '../expenses/backing.js';
import { MemoryOfficeEntries } from './memory-office-entries.js';
import { memoryOwnWithdrawals } from './memory-own-withdrawals.js';
import { memorySavingsGoals, type SavingsGoalMaps } from './memory-savings-goals.js';
import { memoryRegularItems } from './memory-regular-items.js';
import { memoryBudgets, type BudgetMaps, type BudgetSettingsRecord } from './memory-budgets.js';
import { withoutYouNote } from '../own-withdrawals/note.js';
import { CURRENT_STORE_SNAPSHOT_VERSION } from '../records-file/format.js';
import { carriesNumber } from '../expenses/identifiers.js';
import type { ExpensePaperRead } from './ports.js';
import type { OwnWithdrawalRecord, OwnWithdrawalRepository, RegularItemRecord, RegularItemRepository, RegularMonthRecord, SavingsGoalEntryRecord, SavingsGoalRecord, SavingsGoalRepository } from './ports.js';
import type { BudgetLineChangeRecord, BudgetLineRecord, BudgetRecord, BudgetRepository } from './ports.js';
import { MemoryDocumentNotes } from './memory-document-notes.js';
import { fxColumnsOf, lineBaseOf } from '../issuing/legal-amounts.js';
import { memoryBusinessTeams, newCarry, type CarryRow } from './memory-business-teams.js';
import type { BillingDetailsRecord } from '../billing-details/records.js';
import { confirmedAtCreation } from '../billing-details/records.js';
import { lockMemoryBillingCountry, memoryBillingDetails, otherConfirmedCountry } from './memory-billing-details.js';
import { emptyBusinessSetupRows, memoryBusinessSetup } from './memory-business-setup.js';
import type { BusinessTeamRecord, BarmajiyatIdentityRecord, IdentityProof, BarmajiyatIdentityRepository, PendingIdentityLink } from './ports.js';
import type { StatementScheduleReadRecord, ContactImportRepository } from './ports.js';
import type { ContactImportRecord } from '../contact-import/types.js';
import type { OfficeEntryRepository } from '../office-writes/entries.js';
import { MOMENT_EVENT_KINDS } from '../moments/budget.js';
import { assertOpenPeriod, CLOSE_PENDING_IDS, closeAuditRow, watermarkAfterReopen } from '../close/period.js';
import { RECEIPT_AI_OFF, type ReceiptAiState } from '../receipts/ai/consent.js';
import { documentCapOf, issueUsageEvents } from '../usage/issue-events.js';
import { addressColumnsFor } from '../organization-address.js';
import { usageMonthOf } from '../usage/month.js';
import { readerKindOf } from '../receipts/document-kind-field.js';
import { hardCapOf } from '../usage/caps.js';
import { UsageCapReached } from '../usage/cap-reached.js';
import { usageEvent } from '../usage/event.js';
import { MemoryUsage } from './memory-usage.js';
import { MemoryPartners } from './memory-partners.js';
import { MemoryReceiptEmailSenders } from './memory-receipt-email-senders.js';
import { MemoryAccountantMessageTemplates } from './memory-accountant-message-templates.js';
import { MemoryAccountantMessages } from './memory-accountant-messages.js';
import { INCOME_INVOICE_LIVE_STATUSES, matchesExpected, MemoryIncomeInvoices } from './memory-income-invoices.js';
import { CLIENT_NAME_SCAN_MAX, clientByName } from '../income-invoices/match.js';
import { isPayrollKind, MemoryPayroll } from './memory-payroll.js';
import { memoryPayrollHours } from './memory-payroll-hours.js';
import type { PayrollHoursRepository } from '../payroll/hours/records.js';
import { MemoryBusinessPapers } from './memory-business-papers.js';
import { MemoryPaperCopies } from './memory-paper-copies.js';
import { MemoryDocumentRequests } from './memory-document-requests.js';
import { MemoryDocumentRequestBatches } from './memory-document-request-batches.js';
import { MemoryReviews } from './memory-reviews.js';

/** MUT-992, MUT-2012: payroll's files and business papers share the files map and are never an attachment's. */
const notApiFile = (kind: string) => isPayrollKind(kind) || kind === 'BUSINESS_PAPER' || kind === 'CASE_EVIDENCE' || kind === 'REQUESTED_DOCUMENT';
import { MemoryRepeatSchedules } from './memory-repeat.js';
import { MemoryQuoteDrafts } from './memory-quote-drafts.js';
import { MemoryPeople } from './memory-people.js';
import { MemoryForm101 } from './memory-form101.js';
import { MemoryInboundEmails } from './memory-inbound-emails.js';
import { MemoryInvoiceCopies } from './memory-invoice-copies.js';
import { MemoryBillingInvoices } from './memory-billing-invoices.js';
import { MemoryBooksCheck } from './memory-books-check.js';
import { MemoryConsents } from './memory-consents.js';
import { MemoryStepUp } from './memory-step-up.js';
import type { BrandPackRecord, BrandPackRepository, BusinessBrandRecord, BusinessBrandRepository,
  BusinessNames, CustomerReminderLogRecord, CustomerReminderRepository, PrevLinkState, FixLinkTemplates, SavedItemRecord, SavedItemRepository, NotificationEventRecord, NotificationRepository } from './ports.js';
import type { CollectionPolicyRecord, CollectionPolicyRepository, CollectionSequenceRecord, CollectionSequenceRepository } from '../collections/records.js';
import type { CustomerPayMethodsRecord, CustomerPayMethodsRepository, PayMethodRecord, PayMethodRepository } from './ports.js';
import type { AccountantClientRequestRecord, AccountantRequestRepository } from './ports.js';
import type { SupplierCreditApplicationRecord, SupplierCreditOnTarget, SupplierCreditRecord, SupplierCreditRepository, SupplierCreditTarget, SupplierCreditView } from './ports.js';
import { creditLeft, creditStatusFor, leavesReview, sameVendorName, validateApplication, type ApplicationTarget } from '../supplier-credits/state.js';
import { MemoryAccountingExport } from './memory-accounting-export.js';
import { MemoryBackgroundJobs } from './memory-background-jobs.js';
import { MemoryGeneralLedger } from './memory-general-ledger.js';
import { MemoryTaxIdentities } from './memory-tax-identities.js';
import type { PartnerDeviceRepository } from '../platform/devices/records.js';
import type { EntitlementRepository } from '../platform/entitlements/records.js';
import { MemoryEntitlements } from './memory-entitlements.js';
import { MemoryPartnerDevices } from './memory-partner-devices.js';
import { MemoryPartnerEvents } from './memory-partner-events.js';
import { memoryPartnerProfiles } from './memory-partner-profiles.js';
import { MemoryClientRecords } from './memory-client-records.js';
import { FINAL_REJECTION_PREFIX, keyDigestOf } from '../email/key-digest.js';
import { dealerTypeOf } from '../tax-identity/business-type.js';
import { MemoryMoments } from './memory-moments.js';
import { MemoryMailMeasurement } from './memory-mail-measurement.js';
import { MemoryProductNews } from './memory-product-news.js';
import { MemorySupport } from './memory-support.js';
import type { SupportMessageFileRecord } from '../support/records.js';
import { MemorySecurity } from './memory-security.js';
import { paymentFactsOf } from '../partners/facts.js';
import { withYearlyLatest, YEARLY_KEY_END } from '../vat-periods/pack.js';
import type { VatPeriodKind } from '../vat-periods/types.js';
import { cantClaimCount } from '../accountants/desk-counts.js';
import { withoutReceiptSummariesOf, type WithoutReceiptGroup } from '../expenses/without-receipt.js';
import type { PlanLimitRow } from '../billing/plan-limits.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { randomUUID } from 'node:crypto';
import { initialState, toClearStates } from '../cheques/states.js';
import { owedVatFields } from '../income/compose.js';
import { CLAIM_CODE_MAX_ATTEMPTS } from '../auth/claim-code.js';
import { KeyedQueue } from './keyed-queue.js';
import { handsOverArchive, retentionDateOf, retentionSweepMetadata } from '../issuing/retention.js';
import { editRatesOf } from '../receipts/edit-rates.js';
import { receiptInvoiceOn } from '../receipts/facts.js';
import { backToReview, withParty } from '../receipts/unknown.js';
import { compareInLibrary } from '../receipts/library-order.js';
import { fillAbsent, isCompleteSuggestion } from '../receipts/extract/merge.js';
import { applyMalafatChange } from '../malafat-suggestions.js';
import { applyTrialPromptAction } from '../billing/trial-prompt.js';
import { pauseCounts } from '../billing/retention.js';
import { applyPasskeyNotNow, resolvePasskeyPrompt } from '../auth/passkey-prompt.js';
import { applyPromptAnswer } from '../prompts/policy.js';
import { mergeReminderPrefs, resolveReminderPrefs } from '../reminders/prefs.js';
import { categoryNameKey } from '../expenses/names.js';
import { presetKeyForName } from '../expenses/presets.js';
import { compareByCreatedAtThenId, isAfterCursor } from '../pagination.js';
import { CONFIRMED_READS_MAX, confirmedRowsFor } from '../bank-statements/confirmed-rows.js';
import { STATEMENT_RETENTION_MS } from '../bank-statements/retention.js';
import { statementSummaryOf } from '../bank-statements/summary.js';
import type { StatementReading } from '../bank-statements/types.js';
import { compareForOperatorList, isAfterOperatorCursor, matchesOperatorQuery } from '../operator/account-list.js';
import { subscriptionChangeAudit, subscriptionChanged } from './billing-audit.js';
import { isDueForPurge } from '../accounts/closure.js';
import { decidePurge, purgeAuditRows, type PurgeCandidate } from '../accounts/purge-plan.js';
import { closeOutState, decideSuiteClosure, footprintOf, type SuiteClosure } from '../billing/engine/closure.js';
import { dayOf } from '../billing/engine/contract/calendar.js';
import type { MemoryEngineStore } from '../billing/engine/store.js';
import { isLiveGrant } from '../accountants/grants.js';
import { decideTeamOffer } from '../accountants/team-offer.js';
import { ACCOUNTANT_REQUEST_RESEND_GAP_MS, afterCursor, byNewest, isLiveRequest, requestRetryAfterSeconds } from '../accountants/requests.js';
import type {
  PaymentFacts,
  ReferralFact,
  ClientDeskCounts,
  ClientDeskWindow,
  FeedPageRequest,
  OwnRows,
  UploadedRows,
  IncomeContextRecord,
  IssueDocumentInput,
  IssueResult,
  IssuedDocumentCounterRecord,
  IssuedDocumentFilter,
  IssuedDocumentRecord,
  IssuedDocumentNoteRepository,
  AllocationGrantRecord,
  AllocationHoldRecord,
  IssuedDocumentClearanceRecord,
  DigitalConsentRecord,
  IssuedDeliveryRecord,
  IssuedDocumentCancellationRecord,
  QuoteConversionRecord,
  QuoteConversionInput,
  FromQuoteView,
  QuoteConversionView,
  QuoteRows,
  CancelPaymentRequestResult,
  IssuerDetailsRecord,
  VatClientView,
  FxDailyRateRecord,
  RepresentativeRateRecord,
  RepresentativeRateRepository,
  FxDailyRateRepository,
  VatRhythm,
  ReminderRepository,
  DailyCheckinRepository,
  DailyCheckinSendRecord,
  PlanLimitsRepository,
  VatPeriodRecord,
  VatPeriodRepository,
  VatSweepPerson,
  VatSweepTarget,
  IssuingRepository,
  IssuerIdentityRow,
  JsonObject,
  IssuingRetentionAction,
  IssuingRetentionEventRecord,
  IssuingRetentionRepository,
  RetainedIssuingProfile,
  LedgerRefundRow,
  RefundRecord,
  RefundRepository,
  IssuerLogoRecord,
  IssuerSignImageRecord,
  ExternalInvoiceRecord,
  IssuedOriginalPdfRecord,
  IssuingSetupRecord,
  TaxAuthorityConnectionRecord,
  UniformFileTransmissionRecord,
  AccountClosureRecord,
  AccountPurgeRepository,
  BillingAccountRecord,
  BillingRepository,
  EmailRepository,
  BillingSubscriptionRecord,
  BillingPlanChangeRecord,
  BillingRetentionEventRecord,
  SaveBillingAccountConflict,
  EntitlementGrantRecord,
  AccountSetupRepository,
  AccountSetupTokenRecord,
  TermsAcceptanceInput,
  TermsAcceptanceRecord,
  AttachmentFilter,
  AttachmentRecord,
  AttachmentRepository,
  AuditFilter,
  CreateAttachmentInput,
  AppendVersionInput,
  RetainerVersionRecord,
  AgreementFilter,
  AccountantGrantRecord,
  AccountantGrantRepository,
  FirmInvitationRecord,
  FirmInvitationRepository,
  AcceptOwnerInviteResult,
  AnswerHandoverResult,
  HandOverResult,
  RequestHandoverResult,
  OwnerInviteRecord,
  OwnerInviteRepository,
  ProvisionApproval,
  ProvisionRepository,
  ProvisionedSetupLink,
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
  CorrectOutcomeInput,
  OutcomeWriteInput,
  AllocationInput,
  AllocationRecord,
  CreateAdjustmentReceivableInput,
  CreatePaymentInput,
  CreditInput,
  CreditRecord,
  PaymentFilter,
  PaymentRecord,
  PaymentRepository,
  ApiKeyRecord,
  ApiKeyRepository,
  ApplySupplementInput,
  ReduceAgreementInput,
  CorrectAgreementInput,
  CorrectAgreementResult,
  LiveAllocationOn,
  SupplementInput,
  CreateAgreementInput,
  CreateChargeInput,
  InstallmentRecord,
  PostingInput,
  ReceivableFilter,
  ReceivableRecord,
  ReceivableRepository,
  RetainerChargeRecord,
  SupplementRecord,
  VatRateRecord,
  VatRateRepository,
  AuditEventInput,
  AuditEventRecord,
  AuditRepository,
  ConnectIntegrationInput,
  CreateApiKeyInput,
  CreateCustomerInput,
  CreateOrganizationInput,
  CreateOwnedOrganizationInput,
  ProfileTypeChange,
  UpdateOwnedOrganizationPatch,
  UsageStamp,
  CreateProjectInput,
  CreateUserInput,
  CreateSessionInput,
  MembershipRecord,
  MembershipRole,
  MembershipRepository,
  MakeOwnerInput,
  MakeOwnerResult,
  SetMoneyRightInput,
  SetMoneyRightResult,
  SessionRecord,
  PersonSetupLinkPurpose,
  PersonSetupLinkRecord,
  SignupLinkRecord,
  UserStatus,
  SessionRepository,
  PasskeyPromptState,
  PasskeyRecord,
  PasskeyRepository,
  PushDeviceRecord,
  PushDeviceRepository,
  BankStatementReadRecord,
  BankStatementReadRepository,
  StatementChoiceRecord,
  StatementConfirmMade,
  StatementConfirmRecord,
  StatementRowKeyRecord,
  FeaturesRepository,
  OAuthAuthorizationRequestRecord,
  ExternalIdentityRecord,
  MalafatSignInRecord,
  MalafatSignInRepository,
  SignInCodeRecord,
  SignInCodeRepository,
  TwoFactorChallengeRecord,
  TwoFactorRecord,
  TwoFactorRepository,
  ExternalIdentityRepository,
  MemberSyncResult,
  OAuthClientRecord,
  OAuthCodeRecord,
  OAuthGrantRecord,
  OAuthGrantRevokedReason,
  OAuthRepository,
  OAuthTokenInput,
  OAuthTokenRecord,
  UserFeatureRecord,
  WebauthnChallengePurpose,
  UserRecord,
  UserRepository,
  CreateFeeProposalInput,
  FeeProposalFilter,
  FeeProposalRecord,
  FeeProposalRepository,
  FeeProposalTransitionPatch,
  ConversionCursor,
  ConversionFilter,
  ConversionRecord,
  ConversionRepository,
  CreateConversionInput,
  CreateExpenseInput,
  CreateExpenseReceiptInput,
  ExpenseCategoryChangesResult,
  ExpenseCategoryInput,
  ExpenseCategoryRecord,
  ExpenseCategoryRepository,
  PaymentAccountKind,
  PaymentAccountTransferFields,
  PaymentAccountRecord,
  PaymentAccountRepository,
  ChequeDirection,
  ChequeRecord,
  ChequeRow,
  ChequeRepository,
  ChequeIntakeRecord,
  ChequeIntakeRepository,
  NewCheque,
  CreatePaymentAccountInput,
  UpdatePaymentAccountPatch,
  ExpenseCursor,
  ExpenseFilter,
  SupplierSummary,
  ExpenseReceiptRecord,
  ExpenseReceiptRepository,
  ReceiptReadStatus,
  ExpenseRecord,
  VendorAliasRecord,
  VendorAliasRepository,
  VendorFiling,
  VendorRecord,
  VendorNameRecord,
  VendorRepository,
  ResolveVendorInput,
  VendorSuggestion,
  ExpenseRepository,
  NeedsReceiptFilter,
  WithoutReceiptFilter,
  UpdateExpenseCategoryPatch,
  UpdateConversionPatch,
  UpdateExpensePatch,
  CreateInboxEntryInput,
  IncomeWriteResult,
  InboxEntryCursor,
  InboxEntryKind,
  InboxEntryRecord,
  AgentWriteLock,
  InboxEntryRepository,
  UpdateInboxEntryPatch,
  CustomerFilter,
  CustomerRecord,
  DueInputsRecord,
  CustomerRepository,
  ExternalEntityType,
  ExternalReferenceInput,
  ExternalReferenceRecord,
  ExternalReferenceRepository,
  IdempotencyClaim,
  IdempotencyRecord,
  IdempotencyRepository,
  RequestKeyMatch,
  IncomeInvoiceMatchFacts,
  IncomeInvoiceMatchFactsQuery,
  IncomeInvoiceRecord,
  UserIdempotencyClaim,
  UserIdempotencyRecord,
  UserIdempotencyRepository,
  IntegrationProvider,
  IntegrationRecord,
  IntegrationRepository,
  LedgerStore,
  Organization,
  OrganizationRepository,
  Page,
  PageRequest,
  ProjectCapacity,
  ProjectEntryChange,
  ProjectEntryIds,
  ProjectFilter,
  ProjectListKind,
  OfficeMatterInput,
  ProjectRecord,
  GroupProjectRecord,
  ProjectRepository,
  UpdateCustomerPatch,
  UpdateProjectPatch,
  CreateExpenseGroupInput,
  ExpenseCurrencyTotal,
  ExpenseGroupFilter,
  ExpenseGroupOverrideRecord,
  ExpenseGroupRecord,
  ExpenseGroupRepository,
  UpdateExpenseGroupPatch,
  UpdateResult,
  EntriesRepository,
  EntryRow,
  ExportPage,
  ProfileExportField,
  ProfileExportRecords,
  RecordsExportRepository,
  SignupReviewRecord,
  SignupReviewRepository,
  PeriodPackRepository,
  PeriodReceiptRecord,
  BillAllocationRecord,
  BillFilter,
  BillPaymentRecord,
  BillPaymentView,
  BillRecord,
  BillRepository,
  PilotEndNoticeRecord,
  GoalFactsRepository,
  MomentProfileRepository,
  ScanRepository,
  ScanState,
  ScanKind,
  ScanTarget,
  PartnerEventRepository,
  PartnerProfileRepository,
} from './ports.js';
import { isGroupMember } from '../expenses/groups.js';
import { allocationCheckColumns, clearsAllocationCheck } from './allocation-check-columns.js';
import { bothOnStatement, givenBack, keptValuesOf, takenFrom, withinFree } from '../payments/join.js';
import { SCHEDULE_READS_LIMIT, CAPTURE_UNDO_REASON, SAME_PAYMENT_REASON, CHEQUE_BOUNCED, CHEQUE_BOUNCED_REASON, tallyByCurrency, tallyMonths, STATEMENT_CAPTURE_SOURCE, MCP_CAPTURE_SOURCE, AGENT_REVIEW_MIME, READY_RECEIPT, pickFirstReceipts, NO_TRANSFER_DETAILS, PRINTED_ONLY_CLEARED, holdsPrintedOnlyDetails, transferFieldsOf, definedTransferFields, VAT_ASKS_PER_PERIOD, SETUP_LINK_STATUSES, STRIPE_EVENT_ERROR_MAX, OPEN_ALLOCATION_HOLD_STATUSES, SENT_REMINDER_CHANNELS } from './ports.js';
import type { ApproveIncomeInvoicesInput, UndoDailyTotalInput, UndoDailyTotalResult, ApproveIncomeInvoicesResult, ExternalEntryKind, InboxApprovalItem, InboxApprovalMade, InboxApprovalRefusal, InboxPaymentFields, IncomeInvoiceApprovalRepository, IncomeInvoiceOutcome } from './ports.js';
import { featureOfOffKey, isFeature, isGrantName, LISTED_FEATURES, SELF_GRANTED_BY } from '../features.js';
import { isAutomaticOtherCategory, registrationKey, scoreVendorName, vendorNameKey, VENDOR_NAME_SCAN_CAP } from '../vendors/keys.js';
import { todayIn, type IsoDate } from '../dates.js';
import { createdAtCursorOf, isBeforeCursor, isBeforeMoneyDateCursor, mergeByMoneyDate, mergeNewestFirst, moneyDateCursorOf, moneyDateKeyOf, moneyDateOf } from '../entries/merge.js';
import { allocationStateOf } from '../payments/allocation-state.js';
import { isBusinessProfile, issuesElsewhereWrite, ledgerLock, payByTransferWrite, ownedProfileCreatedAudit, ownedProfileUpdatedAudit, ownsProfile, profileOwnerOf, profileTypeOf, type TypeChangeDetail, currenciesWrite } from '../personal-profile.js';
import { OWNERS_CEILING, grantOwnerRefusal, handoverRefusal, handoverRequestRefusal, ownerIdsOf, ownerRemovedAudit, ownerTransferredAudit, removeOwnerDecision, type HandoverRefusal } from '../co-owners.js';
import { givenRightOf, makeOwnerRefusal, mayEndOwnership, moneyRightRefusal, ownsThroughMalafat, roleFromSeat, seatRoleAtSignIn, storedMoneyRight, type SeatSource } from '../auth/money-rights.js';
import { firmAuditRow, invitationAudit, invitationDeadState, isLiveInvitation, removeMemberRefusal, roleChangedAudit, roleForNewMembership, seatRefusal, setRoleRefusal, staffSeatsUsed, TEAM_SWITCH_GRANTED_BY, teamEnableRefusal, teamOwnersOf, teamRefusal } from '../firm.js';
import { accountantLeftAsOwnerAudit, isInvitedAddress, ownerGrantedViaInviteAudit, ownerInviteAudit, ownerInviteRefusal, ownerInviteStateOf, seatsUsed, unusableReasonOf } from '../co-owner-invites.js';
import { memberSyncRoleChangeAudit, membershipRoleOf, SYSTEM_ACTOR } from '../malafat-members.js';
import { resolveClaim } from './idempotency-claim.js';
import { OPEN_PROPOSAL_STATUSES } from '../proposals/transitions.js';
import { assertExpenseVatColumns } from '../expenses/vat.js';
import { issuedUnderCore, organizationRules } from '../jurisdictions/index.js';
import { ratesLeft } from '../issuing/credit-rates.js';
import { assertAllocationNumberColumn } from '../jurisdictions/il/allocation-number.js';
import { billPaymentCounterKey, billPaymentNumber, ledgerYear, paymentNumber, receivableCounterKey, receivableNumber } from '../payments/numbering.js';
import { planBillPayment, splitPlan } from '../bills/allocate.js';
import { postingFor } from '../bills/posting.js';
import { billOutstanding, billStatusFor, changesPaidMoney } from '../bills/state.js';
import { COPY_REPLAY_MS, type CopyKind } from '../issuing/copies.js';
import { BILL_DOC_TYPES, MONEY_DOC_TYPES, owedPaidBy, paidByOf, standsForAmount, type MoneyDocument } from '../issuing/billing-documents.js';
import { allocationHistoryOf, freedByCreditNoteAt } from './allocation-history.js';
import { freeMinor, onInvoiceMark, receiptOf, samePaymentOf, undoneMark, vatMonthsMoved, withCreditNotes } from '../issuing/recorded-money.js';
import { creditNoteRefusal, entryAmount, fromEntryMode, linkedPays, fromEntryRefusal, ledgerPlan, shareEntryState, type EntryState } from '../issuing/ledger-plan.js';
import { deliveryNoteRefusal, isLiveNoteInvoice, type NoteInvoice } from '../issuing/delivery-note-invoice.js';
import { addressesAfterRemoval } from '../receipt-email/senders.js';
import { CHARGE_DOC_TYPES, documentedOf } from '../issuing/documented-charge.js';
import { billsRequestShare, hasNoOwnOwed, invoicePostsOwed, invoicesEarlierDocument, noOwedCreditRefusal, owedOf, receiptInvoiceRefusal, receiptMoneyOf, receiptPaymentIds, requestInvoiceRefusal } from '../issuing/receipt-invoice.js';
import { legacyPaymentLines, lineInputsOf, paymentLineRows } from '../issuing/payment-lines.js';
import { planRelease, splitCredit } from '../issuing/credit-split.js';
import { currentConsent } from '../issuing/consent.js';
import { deliveryOf, type DeliveryCopy } from '../issuing/delivery.js';
import type { Currency } from '../money.js';
import { documentEventsOf, WRITE_OFF_AUDIT_ACTIONS, writeOffOfAudit, type DocumentEvent } from '../issuing/document-events.js';
import { countMonths, countStates, matchesStatus, type StatusRow } from '../issuing/document-states.js';
import { stateOf } from '../issuing/settlement.js';
import { lockedShareOf, quoteFacts } from '../issuing/quote.js';
import type { SearchRepository } from '../search/global-search.js';
import { inAmountRange, textMatches, type ListSearch } from '../search/list-search.js';
import { memorySearch } from './memory-search.js';
import { compareIssued, cursorKeyOf, cursorRow, DEFAULT_ISSUED_SORT, matchesSearch, normaliseText, numberMatches, parseSearch, type SearchableDocument } from '../issuing/list-filter.js';
import { acceptRefusal, afterLast, changeRequestRefusal, quotePlaceStateOf, roundRefusal, type QuoteRoundRow, type SentQuoteState } from '../issuing/quote-rounds.js';
import { blocksCancel, isLive, paymentRequestFacts, referringToRequest, requestCoverRefusal, type PaymentRequestFacts, type ReferringDocument } from '../issuing/payment-request.js';
import { DEFAULT_DOCUMENTS_PREFERENCE, type DocumentsPreference } from '../issuing/documents-due.js';
import { numberGaps } from '../issuing/gaps.js';
import { clearanceOf } from '../issuing/clearance.js';
import { DOC_TYPE_RANK, isNoMoneyDocType, SIGN_IMAGE_SLOT, type DealerType } from '../issuing/types.js';
import { withSwitches, type DocumentTypeSwitches } from '../issuing/document-switches.js';
import { pickOffice } from '../accountants/office.js';
import { documentMatch, searchedDocument } from '../accountants/document-search.js';
import { readsEntitlementsOnly } from '../platform/partner-apps.js';

/** The snapshot's format, with its history: records-file/format.ts. */
export { CURRENT_STORE_SNAPSHOT_VERSION };

/**
 * The business-data half of a `MemoryLedgerStore`'s fields (MUT-286) — every
 * `private readonly` Map except the six ephemeral ones (`idem`, `userIdem`,
 * `sessionsById`, `setupLinks`, `events`, `keys`): idempotency keys, sessions
 * and setup links are a server-identity concern that never survives a
 * restore, and the audit log and API keys are not portal-local-mode concerns
 * either. `counters` is included (payment/charge numbering must resume where
 * it left off).
 */
export interface LocalSnapshotMaps {
  orgs: Map<string, Organization>;
  ints: Map<string, IntegrationRecord>;
  custs: Map<string, CustomerRecord>;
  projs: Map<string, ProjectRecord>;
  refs: Map<string, ExternalReferenceRecord>;
  rates: Map<string, VatRateRecord>;
  agrs: Map<string, AgreementRecord>;
  insts: Map<string, InstallmentRecord>;
  charges: Map<string, RetainerChargeRecord>;
  recs: Map<string, ReceivableRecord>;
  supps: Map<string, SupplementRecord>;
  versions: Map<string, RetainerVersionRecord>;
  files: Map<string, AttachmentRecord>;
  pays: Map<string, PaymentRecord>;
  allocs: Map<string, AllocationRecord>;
  credits: Map<string, CreditRecord>;
  counters: Map<string, number>;
  props: Map<string, FeeProposalRecord>;
  people: Map<string, UserRecord>;
  members: Map<string, MembershipRecord>;
  exps: Map<string, ExpenseRecord>;
  expCats: Map<string, ExpenseCategoryRecord>;
  expReceipts: Map<string, ExpenseReceiptRecord>;
  convs: Map<string, ConversionRecord>;
  expGroups: Map<string, ExpenseGroupRecord>;
  groupMarks: Map<string, ExpenseGroupOverrideRecord>;
  /** MUT-1456 (format 46): which project each group became, keyed by group id. */
  groupProjects: Map<string, GroupProjectRecord>;
  inbox: Map<string, InboxEntryRecord>;
  vendors: Map<string, VendorRecord>;
  vendorNames: Map<string, VendorNameRecord>;
  /** MUT-643 (format 22): refunds credit notes wrote; a device never writes one (no issuing signed out). */
  refunds: Map<string, RefundRecord>;
  /** MUT-1472 (format 31): the profile's cards and bank accounts, by their last 4 digits. */
  paymentAccounts: Map<string, PaymentAccountRecord>;
  /** MUT-1443 (format 34): cheques received and paid with, on their payments. */
  cheques: Map<string, ChequeRecord>;
  /** MUT-1515 (format 47): budgets, their lines, each line's history, and the profile's financial-year start (by organization). */
  budgets: Map<string, BudgetRecord>;
  budgetLines: Map<string, BudgetLineRecord>;
  budgetLineChanges: Map<string, BudgetLineChangeRecord>;
  budgetSettings: Map<string, BudgetSettingsRecord>;
  /** MUT-2456 (format 48): what the person saves for, and the money set aside. */
  savingsGoals: Map<string, SavingsGoalRecord>;
  savingsGoalEntries: Map<string, SavingsGoalEntryRecord>;
  regularItems: Map<string, RegularItemRecord>;
  /** MUT-2622 (format 53): the months answered. */
  regularMonths: Map<string, RegularMonthRecord>;
  /** MUT-2452 (format 49): what the person took from their businesses. */
  ownWithdrawals: Map<string, OwnWithdrawalRecord>;
}

export interface LocalSnapshot {
  formatVersion: number;
  maps: LocalSnapshotMaps;
}

/**
 * In-memory LedgerStore for tests and the portal's local mode. Mirrors every
 * uniqueness constraint the Prisma schema declares so a route test fails
 * here for the same reasons it would fail in Postgres.
 */
/** MUT-1102: pilot_end_notices' unique key (userId, grantId, stage, channel). */
function pilotEndNoticeKey(n: Pick<PilotEndNoticeRecord, 'userId' | 'grantId' | 'stage' | 'channel'>): string {
  return `${n.userId}:${n.grantId}:${n.stage}:${n.channel}`;
}

/** MUT-1495 (ADR-510 d5): the summary fields of a finished read (bank-statements/summary.ts). */
/** MUT-1391: which reads a call may find: uploaded statements, or the agent reviews of one sender (prisma.ts holds the same rule). */
const statementOwnedBy = (r: BankStatementReadRecord, agentOf?: string | null): boolean => (agentOf === undefined ? (r.source ?? 'upload') === 'upload' : r.source === 'agent' && r.uploadedByUserId === agentOf);

function memorySummary(reading: StatementReading) {
  const s = statementSummaryOf(reading);
  return { periodFrom: s.periodFrom, periodTo: s.periodTo, totalMinor: s.totalMinor, summaryCurrency: s.currency };
}

/** MUT-2007: whether a live item has the same normalised name (any language), currency and price as another. */
function sameSavedItem(a: Pick<SavedItemRecord, 'nameKeys' | 'currency' | 'unitPriceMinor'>, b: Pick<SavedItemRecord, 'nameKeys' | 'currency' | 'unitPriceMinor'>): boolean {
  return a.currency === b.currency && a.unitPriceMinor === b.unitPriceMinor && a.nameKeys.some((k) => b.nameKeys.includes(k));
}

/** MUT-2322: what `history` and `lastByCurrency` read. */
const SENT: ReadonlySet<string> = new Set(SENT_REMINDER_CHANNELS);

/** MUT-2006: a history row as the port reads it (without the undo mark). */
function logRecordOf(r: CustomerReminderLogRecord): CustomerReminderLogRecord {
  return { id: r.id, organizationId: r.organizationId, customerId: r.customerId, currency: r.currency, receivableIds: [...r.receivableIds], channel: r.channel, messageLanguage: r.messageLanguage, remindedAt: r.remindedAt, remindedByUserId: r.remindedByUserId, sequenceId: r.sequenceId, stage: r.stage, registered: r.registered };
}

/** MUT-1282: the rows the general ledger's posting reads (memory-gl-posting.ts). */
export interface MemoryMoneyRows {
  receivables: Map<string, ReceivableRecord>;
  payments: Map<string, PaymentRecord>;
  allocations: Map<string, AllocationRecord>;
  credits: Map<string, CreditRecord>;
  refunds: Map<string, RefundRecord>;
  expenses: Map<string, ExpenseRecord>;
  bills: Map<string, BillRecord>;
  billPayments: Map<string, BillPaymentRecord>;
  billAllocations: Map<string, BillAllocationRecord>;
  supplierCredits: Map<string, SupplierCreditRecord>;
  creditApplications: Map<string, SupplierCreditApplicationRecord>;
  conversions: Map<string, ConversionRecord>;
  cheques: Map<string, ChequeRecord>;
  paymentAccounts: Map<string, PaymentAccountRecord>;
  documents: Map<string, IssuedDocumentRecord>;
  ownWithdrawals: Map<string, OwnWithdrawalRecord>;
}

/** MUT-2793: the version a daily total's Owed and Received are at when the approval ends. */
const AS_APPROVED_VERSION = 2;

export class MemoryLedgerStore implements LedgerStore {
  /** MUT-731 (ADR-284): `starterPlan` is the server's STARTER_PLAN (BillingRepository.starterPlan). Absent = off. */
  constructor(options: { billingDetailsDue?: Date | null; starterPlan?: boolean; pilotEnd?: boolean; malafatPays?: boolean; paidBusinessCaps?: boolean; paidHardCaps?: boolean } = {}) {
    if (options.starterPlan) this.setStarterPlan(true);
    if (options.pilotEnd) this.setPilotEnd(true);
    if (options.malafatPays) this.setMalafatPays(true);
    if (options.paidBusinessCaps) this.setPaidBusinessCaps(true);
    if (options.paidHardCaps) this.setPaidHardCaps(true);
    if (options.billingDetailsDue) this.setBillingDetailsDue(options.billingDetailsDue);
  }

  /** MUT-2571: the plans organizations have by their own line; null, as with BILLING_ENGINE off, adds no fact. */
  organizationLines: ((organizationIds: readonly string[]) => Promise<OrganizationLineFact[]>) | null = null;
  /** MUT-2653: the engine's records, for the account closure and purge; null, as with BILLING_ENGINE off. */
  billingEngine: MemoryEngineStore | null = null;

  /** MUT-2420: sets BILLING_DETAILS_DUE for this store. */
  setBillingDetailsDue(due: Date | null): void {
    (this.billingDetails as { due: Date | null }).due = due;
  }

  /** MUT-733: turns PAID_HARD_CAPS on or off for this store. */
  setPaidHardCaps(on: boolean): void {
    (this.billing as { paidHardCaps: boolean }).paidHardCaps = on;
  }

  /** MUT-734: turns PAID_BUSINESS_CAPS on or off for this store. */
  setPaidBusinessCaps(on: boolean): void {
    (this.billing as { paidBusinessCaps: boolean }).paidBusinessCaps = on;
  }

  /** MUT-2812: turns MALAFAT_PAYS on or off for this store. */
  setMalafatPays(on: boolean): void {
    (this.billing as { malafatPays: boolean }).malafatPays = on;
  }

  /** MUT-1102: turns PILOT_END on or off for this store (tests switch it on an existing store). */
  setPilotEnd(on: boolean): void {
    (this.billing as { pilotEnd: boolean }).pilotEnd = on;
  }

  /** MUT-731: turns STARTER_PLAN on or off for this store (tests switch it on an existing store). */
  setStarterPlan(on: boolean): void {
    (this.billing as { starterPlan: boolean }).starterPlan = on;
  }

  moneyRows(): MemoryMoneyRows {
    return {
      receivables: this.recs, payments: this.pays, allocations: this.allocs, credits: this.credits, refunds: this.refundMap, expenses: this.exps, bills: this.billMap, billPayments: this.billPaymentMap,
      billAllocations: this.billAllocMap, supplierCredits: this.supplierCreditMap, creditApplications: this.supplierCreditAppMap, conversions: this.convs, cheques: this.chequeMap, paymentAccounts: this.paymentAccountMap,
      documents: this.issuedDocMap, ownWithdrawals: this.ownWithdrawalRows,
    };
  }

  private readonly orgs = new Map<string, Organization>();
  private readonly keys = new Map<string, ApiKeyRecord>();
  private readonly ints = new Map<string, IntegrationRecord>();
  private readonly events: AuditEventRecord[] = [];
  /** Guarantees append() order == createdAt order even when two events land in the same clock millisecond. */
  private lastAuditAtMs = 0;
  private readonly idem = new Map<string, IdempotencyRecord>();
  private readonly userIdem = new Map<string, UserIdempotencyRecord>();
  private readonly custs = new Map<string, CustomerRecord>();
  private readonly projs = new Map<string, ProjectRecord>();
  /** MUT-1780, by project id. Deliberately not in snapshot()/restore(), like accountant grants: signed out there is no office. */
  private readonly officeMatters = new Map<string, { organizationId: string; officeClientId: string }>();
  private readonly refs = new Map<string, ExternalReferenceRecord>();
  private readonly rates = new Map<string, VatRateRecord>();
  private readonly agrs = new Map<string, AgreementRecord>();
  private readonly insts = new Map<string, InstallmentRecord>();
  private readonly charges = new Map<string, RetainerChargeRecord>();
  private readonly recs = new Map<string, ReceivableRecord>();
  private readonly supps = new Map<string, SupplementRecord>();
  private readonly versions = new Map<string, RetainerVersionRecord>();
  private readonly files = new Map<string, AttachmentRecord>();
  private readonly pays = new Map<string, PaymentRecord>();
  private readonly allocs = new Map<string, AllocationRecord>();
  /**
   * MUT-1015 (ADR-373): an apply's request key → the allocation rows it wrote. Not part of the local snapshot: a signed-out
   * device replays within the session's idempotency window only (Postgres keeps the key on the rows).
   */
  private readonly allocationKeys = new Map<string, string[]>();
  private readonly credits = new Map<string, CreditRecord>();
  private readonly counters = new Map<string, number>();
  private readonly props = new Map<string, FeeProposalRecord>();
  private readonly people = new Map<string, UserRecord>();
  /** MUT-2266 (ADR-703): `User.acquisition`, by user id; written only by redeemSignup. */
  private readonly siteAcquisitions = new Map<string, SiteAcquisition>();
  private readonly members = new FirmMembers((organizationId) => this.settleFirmOwner(organizationId));
  /** MUT-594/595: Malafat seats, outside the snapshot (a device never has Malafat). Keyed `provider NUL tenant NUL subject`. */
  private readonly seats = new Map<string, ExternalIdentityRecord>();
  /** MUT-618: emailed sign-in codes, with their digest and use. */
  private readonly twoFactorRows = new Map<string, TwoFactorRecord>();
  private readonly twoFactorCodeRows = new Map<string, { id: string; userId: string; codeDigest: string; createdAt: Date; usedAt: Date | null }>();
  private readonly twoFactorChallengeRows = new Map<string, TwoFactorChallengeRecord>();
  private readonly signInCodeRows = new Map<string, SignInCodeRecord & { codeDigest: string; usedAt: Date | null; cancelledAt: Date | null }>();
  /** MUT-595: Sign in with Malafat round trips, with their digests (state, result, ticket). Outside the snapshot. */
  private readonly malafatFlows = new Map<string, MalafatSignInRecord & { stateDigest: string; resultDigest: string | null; ticketDigest: string | null }>();
  private readonly sessionsById = new Map<string, SessionRecord>();
  private readonly setupLinks = new Map<string, AccountSetupTokenRecord>();
  /**
   * MUT-324, keyed `${userId}:${version}`. Deliberately not in snapshot()/restore(): the portal's signed-out mode
   * has no terms (its /v1/me says `terms: null`), and a new snapshot map would change the shipped local format.
   */
  private readonly termsAcceptances = new Map<string, TermsAcceptanceRecord>();
  private readonly exps = new Map<string, ExpenseRecord>();
  private readonly expCats = new Map<string, ExpenseCategoryRecord>();
  /** MUT-1472 (ADR-482): payment accounts. */
  private readonly paymentAccountMap = new Map<string, PaymentAccountRecord>();
  /** MUT-1443 (ADR-493): cheques, on their payments. */
  private readonly chequeMap = new Map<string, ChequeRecord>();
  /** MUT-1483: cheques that arrived by email. Not in a snapshot: the signed-out local mode has no email. */
  private readonly chequeIntakeMap = new Map<string, ChequeIntakeRecord>();
  private readonly expReceipts = new Map<string, ExpenseReceiptRecord>();
  private readonly convs = new Map<string, ConversionRecord>();
  private readonly expGroups = new Map<string, ExpenseGroupRecord>();
  /** Keyed `${groupId}:${expenseId}` — the Postgres primary key. */
  private readonly groupMarks = new Map<string, ExpenseGroupOverrideRecord>();
  /** MUT-1456 (ADR-475): which project each group became, keyed by group id. */
  private readonly groupProjects = new Map<string, GroupProjectRecord>();
  private readonly inbox = new Map<string, InboxEntryRecord>();
  /** MUT-254: vendors by id, and their names (canonical + aliases) by id; one name key per organization. */
  private readonly vendorMap = new Map<string, VendorRecord>();
  private readonly vendorNames = new Map<string, VendorNameRecord>();
  /**
   * MUT-358 billing state. Deliberately not in snapshot()/restore(), like the terms acceptances: the portal's
   * signed-out mode has no billing (its /v1/me says `billing: null`), and new maps would change the local format.
   */
  private readonly billingAccounts = new Map<string, BillingAccountRecord>();
  private readonly billingSubs = new Map<string, BillingSubscriptionRecord>();
  private readonly retentionEvents = new Map<string, BillingRetentionEventRecord>();
  /** MUT-734: billing_plan_changes. */
  private readonly planChanges = new Map<string, BillingPlanChangeRecord>();
  private readonly grants = new Map<string, EntitlementGrantRecord>();
  /**
   * MUT-433, keyed `${userId}:${feature}`. Deliberately not in snapshot()/restore() (eng review C5): the portal's
   * local mode has no operator and no flags (its /v1/me says `features: []`), and a new snapshot map would change the
   * shipped local format.
   */
  private readonly featureGrants = new Map<string, UserFeatureRecord>();
  private readonly featureReasons = new Map<string, string | null>();
  /**
   * MUT-559 (ADR-245): accountant grants by id. Deliberately not in snapshot()/restore(): the portal's signed-out mode
   * has one person and no one to share with.
   */
  private readonly accountantGrantMap = new Map<string, AccountantGrantRecord>();
  /** MUT-1098 (ADR-387): owner invites by id. Outside snapshot()/restore() like grants: signed out, there is no one to invite. */
  private readonly ownerInviteMap = new Map<string, OwnerInviteRecord>();
  /** MUT-763: an accountant's operator approval, who created each provisioned account, and each provisioned setup link's claim state. Outside the snapshot, like grants. */
  private readonly provisionApprovals = new Map<string, ProvisionApproval>();
  private readonly provisionOrigins = new Map<string, { accountantUserId: string | null; provisionedAt: Date }>();
  private readonly provisionedLinks = new Map<string, Pick<ProvisionedSetupLink, 'claimCodeDigest' | 'claimCodeAttempts' | 'mailStatus'>>();
  /** MUT-560 (ADR-247): share links and their viewers by id, outside the snapshot too (local mode shares nothing). */
  private readonly shareLinkMap = new Map<string, ShareLinkRecord>();
  private readonly shareLinkViewerMap = new Map<string, ShareLinkViewerRecord>();
  /** MUT-665. Deliberately not in snapshot()/restore(): the signed-out portal has no statement links. */
  private readonly statementLinkMap = new Map<string, StatementLinkRecord>();
  /** MUT-2010: quote links by id, and acceptances by quote id. */
  private readonly quoteLinkMap = new Map<string, QuoteLinkRecord>();
  private readonly quoteAcceptanceMap = new Map<string, QuoteAcceptanceRecord>();
  private readonly quoteChangeRequestMap = new Map<string, QuoteChangeRequestRecord>();
  /** MUT-2274: ways to pay (archived ones kept), each profile's set version, and customers' choices. Deliberately not in snapshot()/restore(): the signed-out portal has no statement links to carry them (business profiles, HOW_TO_PAY, hosted only). */
  private readonly payMethodMap = new Map<string, PayMethodRecord>();
  private readonly payMethodVersions = new Map<string, number>();
  private readonly customerPayMethodMap = new Map<string, CustomerPayMethodsRecord>();
  /**
   * MUT-568 (ADR-260): the issuing core, outside the snapshot too: the signed-out portal can't issue (its profiles are
   * personal and have no feature grants), and a new snapshot map would change the shipped local format.
   */
  private readonly issuerMap = new Map<string, IssuerDetailsRecord>();
  /** MUT-2791: contacts held until a profile has issuer details (Postgres: `organizations.held*`). */
  private readonly heldContactsMap = new Map<string, Contacts>();
  private readonly heldLetterheadMap = new Map<string, HeldLetterhead>();
  /** MUT-2143 (ADR-639): the person's document-type switches, per profile (the issuer details row's JSON in Postgres). */
  private readonly documentTypeSwitchMap = new Map<string, DocumentTypeSwitches>();
  private readonly issuedCounterMap = new Map<string, IssuedDocumentCounterRecord>();
  /** MUT-646 */
  private readonly issuingSetupMap = new Map<string, IssuingSetupRecord>();
  private readonly issuerLogoMap = new Map<string, IssuerLogoRecord>();
  private readonly issuerSignImageMap = new Map<string, IssuerSignImageRecord>();
  /** MUT-647 */
  private readonly externalInvoiceMap = new Map<string, ExternalInvoiceRecord>();
  private readonly issuedOriginals = new Map<string, IssuedOriginalPdfRecord>();
  /** MUT-2800: documents whose kept original never arrived. */
  private readonly undeliveredOriginals = new Map<string, { documentId: string; organizationId: string; at: Date }>();
  /** MUT-571 */
  private readonly taxConnectionMap = new Map<string, TaxAuthorityConnectionRecord>();
  private readonly taxConnectionLocks = new Map<string, Promise<unknown>>();
  private readonly uniformFileTransmissionMap = new Map<string, UniformFileTransmissionRecord>();
  private readonly issuedDocMap = new Map<string, IssuedDocumentRecord>();
  /** MUT-643: refunds written by credit notes, with their sources. */
  private readonly refundMap = new Map<string, RefundRecord>();
  /**
   * MUT-308 (ADR-360): a firm's bills, bill payments, allocations and payment numbers. Outside the snapshot, like
   * issuing: a device never has a firm (B308-16), and a new snapshot map would change the shipped local format.
   */
  private readonly billMap = new Map<string, BillRecord>();
  private readonly billPaymentMap = new Map<string, BillPaymentRecord>();
  private readonly billAllocMap = new Map<string, BillAllocationRecord>();
  private readonly billCounters = new Map<string, number>();
  /** MUT-662: payment request cancellations by documentId, and each profile's next CX number. */
  private readonly issuedCancellations = new Map<string, IssuedDocumentCancellationRecord>();
  /** MUT-2568: delivery notes marked not for invoice, by document id. */
  private readonly noteMarks = new Map<string, { organizationId: string; markedByUserId: string | null; markedAt: Date }>();
  /** MUT-1975 (ADR-627): quote conversions, by the issued document's id (one each, insert-only). */
  private readonly quoteConversions = new Map<string, QuoteConversionRecord>();
  /** MUT-924 (ADR-552): a document's clearances by documentId. Outside the snapshot, like the issuing core. */
  private readonly issuedClearances = new Map<string, IssuedDocumentClearanceRecord[]>();
  /** MUT-1953: granted allocation numbers by `organizationId:requestKey`. Outside the snapshot (a rollback never takes back a Tax Authority answer). */
  private readonly allocationGrants = new Map<string, AllocationGrantRecord>();
  private readonly allocationHolds = new Map<string, AllocationHoldRecord>();
  private readonly cancellationCounters = new Map<string, number>();
  private readonly issuedCopies = new Map<string, { copyIndex: number; producedByUserId: string; channel: string; producedAt: Date; requestKey: string | null; recipient?: string | null; consentId?: string | null; mark?: CopyKind | null }[]>();
  private readonly consentMap = new Map<string, DigitalConsentRecord>();
  private readonly deliveryMap = new Map<string, IssuedDeliveryRecord>();
  /** MUT-644: the retention log (no profile foreign key, as in Postgres). */
  private readonly issuingRetentionLog: IssuingRetentionEventRecord[] = [];
  /** MUT-434: the OAuth server's rows, outside the snapshot too (local mode has no agents). Codes and tokens by digest. */
  private readonly oauthClients = new Map<string, OAuthClientRecord>();
  private readonly oauthRequests = new Map<string, OAuthAuthorizationRequestRecord>();
  private readonly oauthGrants = new Map<string, OAuthGrantRecord>();
  private readonly oauthCodes = new Map<string, OAuthCodeRecord>();
  private readonly oauthTokens = new Map<string, OAuthTokenRecord & { digest: string }>();
  /** MUT-593: confidential clients' assertion ids, keyed `clientId NUL jti`. */
  private readonly oauthAssertions = new Map<string, { expiresAt: Date; createdAt: Date }>();
  private readonly trialStarts = new Map<string, Date>();
  /** MUT-731 (ADR-284): `users.starterChosenAt`, `activeBusinessIds` and the Solo trial's two dates, by person. */
  private readonly starterChoices = new Map<string, Date>();
  /** MUT-733: users.overCapGift* (once per account, ever). */
  private readonly overCapGifts = new Map<string, { usedAt: Date; meter: 'DOCUMENTS' | 'SCANS'; month: string }>();
  private readonly activeBusinessChoices = new Map<string, string[]>();
  private readonly paidTrials = new Map<string, { offeredAt: Date | null; usedAt: Date | null }>();
  /** MUT-752: users.pilotWelcomeSeenAt. */
  private readonly pilotWelcomes = new Map<string, Date>();
  /** MUT-1215: users.pilotDroppedSeenAt. */
  private readonly pilotDroppedSeen = new Map<string, Date>();
  /** MUT-777: users.pilotWatchConsentAt. */
  private readonly pilotWatchConsents = new Map<string, Date>();
  /** MUT-1102 (ADR-388): pilot_end_notices, keyed by user, grant, stage and channel (its unique index). */
  private readonly pilotEndNotices = new Map<string, PilotEndNoticeRecord>();
  /** MUT-1013: users.receiptAi* (server-only, like the pilot consent: never in the records file). */
  private readonly receiptAiStates = new Map<string, ReceiptAiState>();
  /** MUT-359: the mail send log by key digest, and the suppression list by address; outside the snapshot too. */
  private readonly emailDeliveries = new Map<string, { id: string; recipientDigest: string; status: 'PENDING' | 'SENT' | 'FAILED' | 'UNCERTAIN'; createdAt: Date; error?: string }>();
  private readonly emailSuppressions = new Map<string, { reason: string; eventId: string; createdAt: Date }>();
  /** MUT-367: signup reviews by id; outside the snapshot (local mode has no signups). */
  private readonly reviews = new Map<string, SignupReviewRecord>();
  /** MUT-360: Stripe webhook events by id (processedAt null until handled), also outside the snapshot. */
  private readonly stripeEvents = new Map<string, { type: string; receivedAt: Date; processedAt: Date | null; error: string | null }>();
  /** MUT-115: passkeys and their challenges, outside the snapshot too (local mode has no sign-in). */
  private readonly passkeyMap = new Map<string, PasskeyRecord>();
  private readonly challenges = new Map<string, { challenge: string; purpose: WebauthnChallengePurpose; userId: string | null; expiresAt: Date; consumedAt: Date | null }>();
  /** MUT-370: the "Add a passkey" suggestion's state by person (`users.passkeyPrompt`), outside the snapshot like passkeys. */
  private readonly passkeyPrompts = new Map<string, unknown>();

  readonly organizations: OrganizationRepository = {
    create: async (input: CreateOrganizationInput) => {
      for (const o of this.orgs.values()) {
        if (o.slug === input.slug) throw new UniqueViolation('organizations.slug');
        if (input.personalOwnerUserId && o.personalOwnerUserId === input.personalOwnerUserId) {
          throw new UniqueViolation('organizations.personalOwnerUserId');
        }
      }
      if (input.personalOwnerUserId && !this.people.has(input.personalOwnerUserId)) {
        throw new ForeignKeyViolation('organizations.personalOwnerUserId');
      }
      const org: Organization = { id: randomUUID(), ...input, personalOwnerUserId: input.personalOwnerUserId ?? null, ownerUserId: null, profileType: null, version: 1, memberSyncAt: null, moneyOwnerMtb3aAt: null, ...addressColumnsFor(null), createdAt: new Date() };
      this.orgs.set(org.id, org);
      return { ...org };
    },
    setMoneyOwnerMtb3a: async ({ id, enabled, at, audit }) => {
      const org = this.orgs.get(id);
      if (!org) return null;
      org.moneyOwnerMtb3aAt = enabled ? (org.moneyOwnerMtb3aAt ?? at) : null;
      this.pushEvents(audit, at);
      return { ...org };
    },
    getById: async (id) => clone(this.orgs.get(id)),
    getByIds: async (ids) => ids.flatMap((id) => { const o = this.orgs.get(id); return o ? [{ ...o }] : []; }),
    getBySlug: async (slug) => clone([...this.orgs.values()].find((o) => o.slug === slug)),
    list: async () => [...this.orgs.values()].map((o) => ({ ...o })), // insertion order = creation order
    createOwned: async (ownerUserId, input: CreateOwnedOrganizationInput, cap, audit) => {
      if (!this.people.has(ownerUserId)) throw new ForeignKeyViolation('organizations.ownerUserId');
      if ([...this.orgs.values()].some((o) => o.slug === input.slug)) throw new UniqueViolation('organizations.slug');
      const count = this.ownedCount(ownerUserId);
      if (count >= cap) return { kind: 'limit', count };
      const { at, address, issuesInvoicesElsewhere, customersPayByTransfer, transferAccount, billingDetails, billedSeparately, ...fields } = input;
      // MUT-1296: written only when on (the requireApproval precedent), so the local snapshot's shape and version stay.
      // MUT-1606: the transfer answer likewise, only once answered (absent reads null).
      const organization: Organization = { id: randomUUID(), ...fields, ...addressColumnsFor(address), ...(issuesInvoicesElsewhere === true ? { issuesInvoicesElsewhere: true } : {}), ...(typeof customersPayByTransfer === 'boolean' ? { customersPayByTransfer } : {}), ...(billedSeparately ? { billedSeparatelyAt: at } : {}), personalOwnerUserId: null, ownerUserId, version: 1, memberSyncAt: null, moneyOwnerMtb3aAt: null, createdAt: at };
      if (typeof customersPayByTransfer === 'boolean' && fields.profileType !== 'BUSINESS') throw new StateConflict('organizations', 'only a business profile answers how its customers pay');
      const membership: MembershipRecord = { userId: ownerUserId, organizationId: organization.id, role: 'OWNER', createdAt: at };
      this.orgs.set(organization.id, organization);
      this.members.set(membershipKey(ownerUserId, organization.id), membership);
      // MUT-1606 (ADR-488): the printed account comes with the profile; a refusal takes the profile back (one transaction in Postgres).
      if (transferAccount) {
        try {
          await this.paymentAccounts.create({ ...transferAccount, organizationId: organization.id }, at);
        } catch (err) {
          this.orgs.delete(organization.id);
          this.members.delete(membershipKey(ownerUserId, organization.id));
          throw err;
        }
      }
      if (billingDetails) this.billingDetailsRows.set(organization.id, confirmedAtCreation(organization.id, billingDetails, ownerUserId, at));
      for (const event of ownedProfileCreatedAudit(organization, audit)) await this.audit.append(event);
      return { kind: 'created', organization: { ...organization }, membership: { ...membership } };
    },
    countOwnedBy: async (userId) => this.ownedCount(userId),
    listOwnedBy: async (userId) =>
      [...this.orgs.values()]
        .filter((o) => profileOwnerOf(o) === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((o) => ({ ...o })),
    renameMalafatFirm: async (id, name, _at, audit) => {
      const org = this.orgs.get(id);
      if (!org || org.memberSyncAt === null) return { kind: 'not_found' };
      if (org.name === name) return { kind: 'unchanged' };
      org.name = name;
      org.version += 1;
      for (const event of audit) await this.audit.append(event);
      return { kind: 'renamed' };
    },
    updateOwned: async (id, ownerUserId, expectedVersion, patch: UpdateOwnedOrganizationPatch, preset, at, audit, issuerCopy) => {
      const org = this.orgs.get(id);
      // MUT-373 (OV2): the creator, or a co-owner — ownsProfile, the same rule the Postgres query spells out.
      if (!org || !ownsProfile(org, ownerUserId, this.members.get(membershipKey(ownerUserId, id))?.role ?? null)) return { kind: 'not_found' };
      if (org.version !== expectedVersion) return { kind: 'stale', record: { ...org } };
      // Postgres' organizations_personal_owned_check (eng review D2), checked before any write.
      if (org.personalOwnerUserId && patch.profileType && patch.profileType !== 'PERSONAL') {
        throw new StateConflict('organizations', 'the built-in personal profile is always PERSONAL');
      }
      // MUT-2301: a Malafat firm has no stored type, yet the server counts it as a business (`isBusinessProfile`).
      const from = profileTypeOf(org);
      const retype = patch.profileType !== undefined && patch.profileType !== from;
      // MUT-373 (OV3): a shared profile stays BUSINESS.
      if (retype && patch.profileType === 'PERSONAL' && [...this.members.values()].filter((m) => m.organizationId === id && m.role === 'OWNER').length > 1) {
        return { kind: 'co_owned' };
      }
      // MUT-1280: the books keep the currency they opened in.
      // MUT-1282: and they are a business's: a profile that keeps books stays one.
      const locks = ledgerLock(org.defaultCurrency, patch, retype);
      if (locks && this.generalLedger.hasBooks(id)) return { kind: 'ledger_locked', field: locks };
      // MUT-1296: Postgres' organizations_issues_elsewhere_business_check, checked before any write.
      const elsewhere = issuesElsewhereWrite(org, patch.profileType ?? from, patch.issuesInvoicesElsewhere);
      if (elsewhere === 'refuse') return { kind: 'not_business' };
      // MUT-1468: the bill due days are a business profile's.
      if (patch.billTermDays !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' };
      if (patch.owedPricesIncludeVat !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' };
      // MUT-1606: so is the transfer answer; a change to PERSONAL clears it.
      const payByTransfer = payByTransferWrite(org, patch.profileType ?? from, patch.customersPayByTransfer);
      if (payByTransfer === 'refuse') return { kind: 'not_business' };
      // MUT-1962: so is its address (Business details own it, ADR-554).
      if (patch.address !== undefined && (patch.profileType ?? from) !== 'BUSINESS') return { kind: 'not_business' };
      const typeChange = retype ? this.replaceCategories(id, preset ?? [], at) : null;
      // qa-reconcile D1: a MUT-120 profile the old revision wrote without an owner gets stamped on its first update.
      // MUT-2301: never on a Malafat firm: Malafat names its owners, and a creator-owner would turn it into a co-ownable profile.
      if (org.ownerUserId === null && org.memberSyncAt === null) Object.assign(org, { ownerUserId, profileType: from });
      if (patch.name !== undefined) org.name = patch.name;
      const currencies = currenciesWrite(org, patch);
      if (currencies !== undefined) org.currencies = currencies;
      if (patch.defaultCurrency !== undefined) org.defaultCurrency = patch.defaultCurrency;
      if (patch.profileType !== undefined) org.profileType = patch.profileType;
      // MUT-2136 (D8): the new type's list is a new list; Get started offers the review again.
      if (retype) delete org.categoriesReviewedAt;
      if (elsewhere.value !== undefined) org.issuesInvoicesElsewhere = elsewhere.value;
      if (patch.billTermDays !== undefined) org.billTermDays = patch.billTermDays;
      if (patch.owedPricesIncludeVat !== undefined) org.owedPricesIncludeVat = patch.owedPricesIncludeVat;
      if (payByTransfer === null) delete org.customersPayByTransfer;
      else if (payByTransfer !== undefined) org.customersPayByTransfer = payByTransfer;
      if (patch.address !== undefined) Object.assign(org, patch.address);
      org.version += 1;
      if (issuerCopy) this.applyIssuerCopy(id, issuerCopy, at);
      // MUT-1970 (ADR-557): the address is part of the business identity.
      if (patch.address !== undefined) this.partnerEventRows.changed(id, at);
      const events = ownedProfileUpdatedAudit(id, { from, to: org.profileType }, audit, typeChange && { ...typeChange, seeded: preset?.length ?? 0 }, elsewhere.change);
      for (const event of events) await this.audit.append(event);
      return { kind: 'updated', record: { ...org }, typeChange: typeChange?.impact ?? null };
    },
    typeChangeImpact: async (id) => this.typeChangeImpactOf(id),
    setTeam: async (id, input, at, audit) => {
      const org = this.orgs.get(id);
      if (!org) return { kind: 'not_found' };
      const owner = profileOwnerOf(org);
      const members = [...this.members.values()].filter((m) => m.organizationId === id);
      const refusal = input.enabled ? teamEnableRefusal(org, input.ownerUserIds, new Set(members.map((m) => m.userId))) : null;
      if (refusal) return refusal;
      // An owned profile's team is its owner's `team_access`; an operator firm always has one (firm.ts `teamFeaturesOn`).
      const grant = owner ? this.featureGrants.get(`${owner}:team_access`) : undefined;
      const held = grant !== undefined && grant.revokedAt === null;
      if (owner ? held === input.enabled : !input.enabled) return { kind: 'updated', organization: { ...org }, changed: false };
      if (!input.enabled) {
        grant!.revokedAt = at;
        await this.audit.append(firmAuditRow(id, 'firm.disabled', audit));
        return { kind: 'updated', organization: { ...org }, changed: true };
      }
      // MUT-373: an owned profile's co-owners stay OWNER.
      const owners = teamOwnersOf(org, input.ownerUserIds, members.filter((m) => m.role === 'OWNER').map((m) => m.userId));
      for (const m of members) {
        m.role = owners.includes(m.userId) ? 'OWNER' : 'BOOKKEEPER';
        delete m.ownerThroughMalafatAt;
      }
      this.members.changed(id);
      for (const userId of owners) this.clientRecords.endStaffPayroll(id, userId);
      if (owner) this.featureGrants.set(`${owner}:team_access`, { userId: owner, feature: 'team_access', grantedBy: TEAM_SWITCH_GRANTED_BY, grantedAt: at, revokedAt: null });
      await this.audit.append(firmAuditRow(id, 'firm.enabled', audit, { ownerUserIds: owners }));
      return { kind: 'updated', organization: { ...org }, changed: true };
    },
    setRequireApproval: async (id, requireApproval, _at, audit) => {
      const org = this.orgs.get(id);
      if (!org) return { kind: 'not_found' };
      if ((org.requireApproval ?? false) === requireApproval) return { kind: 'updated', organization: { ...org }, changed: false };
      org.requireApproval = requireApproval;
      await this.audit.append(firmAuditRow(id, 'firm.approval_changed', audit, { requireApproval }));
      return { kind: 'updated', organization: { ...org }, changed: true };
    },
    closeMonth: async (id, month, expectedThrough, _at, audit) => {
      const org = this.orgs.get(id);
      if (!org) return { kind: 'not_found' };
      const current = org.closedThroughMonth ?? null;
      if (current !== expectedThrough) return { kind: 'moved', closedThrough: current };
      const pending = [...this.exps.values()]
        .filter((e) => e.organizationId === id && !e.deletedAt && e.approval === 'PENDING' && e.occurredOn <= `${month}-31` && (!expectedThrough || e.occurredOn > `${expectedThrough}-31`))
        .sort((a, b) => (a.occurredOn !== b.occurredOn ? (a.occurredOn < b.occurredOn ? -1 : 1) : a.id < b.id ? -1 : 1));
      if (pending.length > 0) return { kind: 'pending', count: pending.length, ids: pending.slice(0, CLOSE_PENDING_IDS).map((e) => e.id) };
      org.closedThroughMonth = month;
      await this.audit.append(closeAuditRow(id, 'period.closed', audit, { month }));
      return { kind: 'closed', organization: { ...org } };
    },
    reopenMonth: async (id, month, reason, _at, audit) => {
      const org = this.orgs.get(id);
      if (!org) return { kind: 'not_found' };
      const current = org.closedThroughMonth ?? null;
      if (current !== month) return { kind: 'not_latest', closedThrough: current };
      const year = Number(month.slice(0, 4));
      if (this.generalLedger.journal?.closedYears(id).some((y) => y.year === year)) return { kind: 'year_closed', year };
      org.closedThroughMonth = watermarkAfterReopen(month);
      await this.audit.append(closeAuditRow(id, 'period.reopened', audit, { month, reason }));
      return { kind: 'reopened', organization: { ...org } };
    },
  };

  private ownedCount(userId: string): number {
    return [...this.orgs.values()].filter((o) => profileOwnerOf(o) === userId).length;
  }

  private typeChangeImpactOf(organizationId: string): ProfileTypeChange {
    return {
      uncategorizedExpenses: [...this.exps.values()].filter((e) => e.organizationId === organizationId && !e.deletedAt && e.categoryId !== null).length,
      deletedCategories: [...this.expCats.values()].filter((c) => c.organizationId === organizationId).length,
    };
  }

  /** MUT-182: a type change — every expense uncategorized (deleted ones too, so none points at a removed row), every category gone, `preset` in. */
  private replaceCategories(organizationId: string, preset: readonly ExpenseCategoryInput[], at: Date): { impact: ProfileTypeChange; detail: TypeChangeDetail } {
    const impact = this.typeChangeImpactOf(organizationId);
    const detail: TypeChangeDetail = {
      removedCategories: [...this.expCats.values()]
        .filter((c) => c.organizationId === organizationId)
        .sort(compareByCreatedAtThenId)
        .map((c) => ({ id: c.id, name: c.name, color: c.color, archived: c.archivedAt !== null })),
      uncategorized: [],
    };
    for (const e of this.exps.values()) {
      if (e.organizationId !== organizationId || e.categoryId === null) continue;
      detail.uncategorized.push({ expenseId: e.id, categoryId: e.categoryId });
      Object.assign(e, { categoryId: null, version: e.version + 1, updatedAt: at });
    }
    // MUT-254: ON DELETE SET NULL on vendors.lastCategoryId.
    for (const v of this.vendorMap.values()) if (v.organizationId === organizationId && v.lastCategoryId !== null) v.lastCategoryId = null;
    for (const [key, c] of this.expCats) if (c.organizationId === organizationId) this.expCats.delete(key);
    this.insertPreset(organizationId, preset, at);
    return { impact, detail };
  }

  private insertPreset(organizationId: string, preset: readonly ExpenseCategoryInput[], at: Date): void {
    // Same instant for the whole preset; the 1 ms steps keep creation order equal to preset order.
    preset.forEach((p, i) => {
      const record: ExpenseCategoryRecord = { id: randomUUID(), organizationId, name: p.name, color: p.color, archivedAt: null, groupKey: null, version: 1, createdAt: new Date(at.getTime() + i), updatedAt: at };
      this.expCats.set(record.id, record);
    });
  }

  readonly apiKeys: ApiKeyRepository = {
    create: async (input: CreateApiKeyInput) => {
      for (const k of this.keys.values()) {
        if (k.prefix === input.prefix) throw new UniqueViolation('api_keys.prefix');
        if (k.keyHash === input.keyHash) throw new UniqueViolation('api_keys.keyHash');
      }
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('api_keys.organizationId');
      const record: ApiKeyRecord = {
        id: randomUUID(),
        ...input,
        scopes: [...input.scopes],
        createdAt: new Date(),
        lastUsedAt: null,
        revokedAt: null,
        revokedReason: null,
      };
      this.keys.set(record.id, record);
      return { ...record, scopes: [...record.scopes] };
    },
    findByPrefix: async (prefix) => clone([...this.keys.values()].find((k) => k.prefix === prefix)),
    getById: async (id) => clone(this.keys.get(id)),
    listByOrganization: async (organizationId) =>
      [...this.keys.values()].filter((k) => k.organizationId === organizationId).map((k) => ({ ...k, scopes: [...k.scopes] })),
    touchLastUsed: async (id, at) => {
      const k = this.keys.get(id);
      if (k) k.lastUsedAt = at;
    },
    revoke: async (id, reason, at) => {
      const k = this.keys.get(id);
      if (!k) return null;
      if (!k.revokedAt) {
        k.revokedAt = at;
        k.revokedReason = reason;
      }
      return { ...k, scopes: [...k.scopes] };
    },
  };

  readonly users: UserRepository = {
    create: async (input: CreateUserInput) => {
      if (input.setupLink) this.assertSetupDigestFree(input.setupLink.tokenDigest);
      const created = this.insertPerson({ ...input, status: 'ACTIVE', emailVerifiedAt: input.emailVerifiedAt ?? null });
      if (input.setupLink) this.storeSetupLink(created.user.id, input.setupLink, input.at);
      if (input.consentChange) this.consents.recordChangeNow({ userId: created.user.id, ...input.consentChange });
      return created;
    },
    getById: async (id) => clone(this.people.get(id)),
    findByEmail: async (email) => clone([...this.people.values()].find((u) => u.email === email)),
    setPassword: async (id, passwordHash, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { passwordHash, passwordChangedAt: at, passwordChosen: true, failedSignIns: 0, lockedUntil: null, updatedAt: at });
      return { ...u };
    },
    setStatus: async (id, status, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { status, updatedAt: at });
      // MUT-235 review fix: a disable kills open setup links, so re-enabling never revives one.
      if (status === 'DISABLED') this.cancelOpenSetupLinks(id, at);
      return { ...u };
    },
    setOperator: async ({ userId, operator, at, audit }) => {
      const u = this.people.get(userId);
      if (!u) return null;
      if ((u.operatorAt !== null) === operator) return { user: { ...u }, changed: false };
      Object.assign(u, { operatorAt: operator ? at : null, updatedAt: at });
      for (const event of audit) await this.audit.append(event);
      return { user: { ...u }, changed: true };
    },
    recordFailedSignIn: async (id, at, lockUntil) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { failedSignIns: u.failedSignIns + 1, updatedAt: at, ...(lockUntil ? { lockedUntil: lockUntil } : {}) });
      return { ...u };
    },
    recordSignIn: async (id, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { lastSignInAt: at, failedSignIns: 0, lockedUntil: null, updatedAt: at });
      return { ...u };
    },
    updateMalafatSuggestions: async (id, change, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { malafatSuggestions: applyMalafatChange(u.malafatSuggestions, change), updatedAt: at });
      return { ...u, malafatSuggestions: u.malafatSuggestions && { ...u.malafatSuggestions, dismissed: [...u.malafatSuggestions.dismissed] } };
    },
    setGetStartedDismissedAt: async (id, dismissedAt, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      if (dismissedAt === null) Object.assign(u, { getStartedDismissedAt: null, updatedAt: at });
      else if (u.getStartedDismissedAt === null) Object.assign(u, { getStartedDismissedAt: dismissedAt, updatedAt: at });
      return { ...u };
    },
    markBusiness: async (id, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      if (u.businessAt === null) Object.assign(u, { businessAt: at, updatedAt: at });
      return { ...u };
    },
    recordSignupChoice: async (id, choice, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      if (choice === 'business' && u.businessAt === null) Object.assign(u, { businessAt: at, updatedAt: at });
      if (choice === 'private' && u.privateChosenAt === null) Object.assign(u, { privateChosenAt: at, updatedAt: at });
      return { ...u };
    },
    setMonthlySummaryMail: async (id, choice, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { monthlySummaryMail: choice, updatedAt: at });
      return { ...u };
    },
    setPhone: async (id, phone, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { phone, updatedAt: at });
      return { ...u };
    },
    receiptAiOf: async (id) => (this.people.has(id) ? { ...(this.receiptAiStates.get(id) ?? RECEIPT_AI_OFF) } : null),
    setReceiptAi: async (id, consent, at, audit) => {
      const u = this.people.get(id);
      if (!u) return null;
      const state = { ...(this.receiptAiStates.get(id) ?? RECEIPT_AI_OFF), consentAt: consent ? at : null, consentVersion: consent?.version ?? null };
      this.receiptAiStates.set(id, state);
      Object.assign(u, { updatedAt: at });
      this.pushEvents(audit, at);
      return { ...state };
    },
    dismissReceiptAiOffer: async (id, version, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      const state = { ...(this.receiptAiStates.get(id) ?? RECEIPT_AI_OFF), offerDismissedVersion: version };
      this.receiptAiStates.set(id, state);
      Object.assign(u, { updatedAt: at });
      return { ...state };
    },
    claimReceiptAiBackfill: async (id, at) => {
      if (!this.people.has(id)) return false;
      const state = this.receiptAiStates.get(id) ?? RECEIPT_AI_OFF;
      if (state.backfilledAt !== null) return false;
      this.receiptAiStates.set(id, { ...state, backfilledAt: at });
      return true;
    },
    setMailCategory: async (id, category, off, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      const mailPrefs = { ...u.mailPrefs };
      if (off) mailPrefs[category] = 'OFF';
      else delete mailPrefs[category];
      Object.assign(u, { mailPrefs, updatedAt: at });
      return { ...u };
    },
    setOfferMail: async (id, choice, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { offerMail: choice, updatedAt: at });
      return { ...u };
    },
    setBooksCheckWindow: async (id, window, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { booksCheckWindow: window, updatedAt: at });
      return { ...u };
    },
    setProfilePreferences: async (id, prefs, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { ...(prefs.defaultProfileId !== undefined ? { defaultProfileId: prefs.defaultProfileId } : {}), ...(prefs.personalHidden !== undefined ? { personalHidden: prefs.personalHidden } : {}), updatedAt: at });
      return { ...u };
    },
    setLocale: async (id, locale, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { locale, updatedAt: at });
      return { ...u };
    },
    updateTrialPrompt: async (id, action, at) => {
      const u = this.people.get(id);
      if (!u) return null;
      Object.assign(u, { trialPrompt: applyTrialPromptAction(u.trialPrompt, action, at), updatedAt: at });
      return { ...u, trialPrompt: u.trialPrompt && { ...u.trialPrompt } };
    },
    latestTermsAcceptance: async (userId) => {
      let latest: TermsAcceptanceRecord | undefined;
      for (const a of this.termsAcceptances.values()) if (a.userId === userId && (!latest || a.version > latest.version)) latest = a;
      return latest ? { ...latest } : null;
    },
    listLatestTermsVersions: async () =>
      [...this.people.values()]
        .sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0))
        .map((u) => {
          let latest: TermsAcceptanceRecord | undefined;
          for (const a of this.termsAcceptances.values()) if (a.userId === u.id && (!latest || a.version > latest.version)) latest = a;
          return { userId: u.id, email: u.email, status: u.status, latestVersion: latest?.version ?? null, latestClientRelease: latest?.clientRelease ?? null };
        }),
    listForOperator: async ({ q, limit, cursor, pilot }) => {
      const pilotGrantsOf = (userId: string) => [...this.grants.values()].filter((g) => g.userId === userId && g.cohort !== null && g.tier !== 'ACCOUNTANT');
      const rows = [...this.people.values()]
        .filter((u) => matchesOperatorQuery(u, q) && (!cursor || isAfterOperatorCursor(u, cursor)) && (!pilot || pilotGrantsOf(u.id).length > 0))
        .sort(compareForOperatorList);
      const page = rows.slice(0, limit);
      const referrer = (id: string | null) => {
        const person = id ? this.people.get(id) : undefined;
        return person ? { id: person.id, email: person.email, displayName: person.displayName } : null;
      };
      const items = page.map((u) => ({
        user: { ...u },
        features: [...this.featureGrants.values()].filter((g) => g.userId === u.id && g.revokedAt === null && (LISTED_FEATURES as readonly string[]).includes(g.feature)).map((g) => g.feature).sort(),
        pilotGrants: pilotGrantsOf(u.id).map((g) => ({ cohort: g.cohort!, createdAt: g.createdAt, expiresAt: g.expiresAt, revokedAt: g.revokedAt, referredBy: referrer(g.referredByUserId) })),
        pilotWatchConsentAt: this.pilotWatchConsents.get(u.id) ?? null,
      }));
      const last = page.at(-1);
      return { items, nextCursor: rows.length > limit && last ? { lastSignInAt: last.lastSignInAt, createdAt: last.createdAt, id: last.id } : null };
    },
    // MUT-2266/2268 (ADR-703): the site page behind a sign-up, written by redeemSignup.
    siteAcquisitionOf: async (userId) => {
      const acquisition = this.people.has(userId) ? this.siteAcquisitions.get(userId) : undefined;
      return acquisition ? { ...acquisition } : null;
    },
    siteSignupsSince: async (since) => {
      const paying = (userId: string) => {
        const accountIds = new Set([...this.billingAccounts.values()].filter((a) => a.userId === userId).map((a) => a.id));
        return [...this.billingSubs.values()].some((s) => accountIds.has(s.billingAccountId) && PAYING_SUBSCRIPTION_STATUSES.includes(s.status));
      };
      return [...this.people.values()]
        .filter((u) => u.createdAt >= since && this.siteAcquisitions.has(u.id))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((u) => ({ userId: u.id, acquisition: { ...this.siteAcquisitions.get(u.id)! }, paying: paying(u.id) }));
    },
    acceptTerms: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('terms_acceptances.userId');
      const { created } = this.recordTermsAcceptance(input.userId, input, input.at);
      if (created) for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      return { created };
    },
    changePassword: async (input) => {
      const u = this.people.get(input.userId);
      if (!u) return null;
      const kept = this.sessionsById.get(input.exceptSessionId);
      if (u.passwordHash !== input.verifiedPasswordHash || !kept || kept.userId !== u.id || kept.revokedAt) {
        throw new StateConflict('user', 'CREDENTIAL_CHANGED');
      }
      // MUT-262: built and checked before anything changes, so a duplicate digest leaves the store untouched (AC5).
      const rotated = input.rotation ? rotatedSession(kept, input.rotation, input.at) : null;
      if (rotated && [...this.sessionsById.values()].some((s) => s.tokenDigest === rotated.tokenDigest)) throw new UniqueViolation('sessions.tokenDigest');
      Object.assign(u, { passwordHash: input.passwordHash, passwordChangedAt: input.at, passwordChosen: true, failedSignIns: 0, lockedUntil: null, updatedAt: input.at });
      this.revokeSessionsOf(u.id, 'password_changed', input.at, input.exceptSessionId);
      if (rotated) {
        Object.assign(kept, { revokedAt: input.at, revokedReason: 'password_rotated' });
        this.sessionsById.set(rotated.id, rotated);
      } else {
        // The kept session is verified as of the change, so the middleware's passwordChangedAt check lets it through.
        kept.credentialsVerifiedAt = input.at;
        // MUT-459 (re-review C): a password change proves the password only, so the kept session loses its step-up.
        kept.stepUpAt = null;
        kept.confirmedAt = null;
      }
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      // MUT-434 (D11): a password change disconnects every agent too.
      if (this.revokeOAuthGrantsOf(u.id, 'password_changed', input.at) > 0) this.pushEvents(input.agentGrantAudit ?? [], input.at);
      return { ...u };
    },
    billingPayerHoldsOf: async (userId, at) => this.suiteClosureOf(userId, at)?.blockers ?? [],
    requestClosure: async (input) => {
      const u = this.people.get(input.userId);
      if (!u) return null;
      if (u.closure) throw new StateConflict('user', 'ALREADY_CLOSING');
      const kept = this.sessionsById.get(input.exceptSessionId);
      if (!kept || kept.userId !== u.id || kept.revokedAt) throw new StateConflict('user', 'CREDENTIAL_CHANGED');
      const closure: AccountClosureRecord = { requestedAt: input.at, deleteAfter: input.deleteAfter, endedSubscriptionIds: [...input.endedSubscriptionIds], purgeStartedAt: null, purgeLastTriedAt: null };
      Object.assign(u, { closure, updatedAt: input.at });
      this.revokeSessionsOf(u.id, 'account_closing', input.at, input.exceptSessionId);
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      // MUT-1098 (AC8): a closing person's live owner invites are cancelled with the closure.
      for (const invite of this.ownerInviteMap.values()) {
        if (invite.invitedByUserId !== u.id || ownerInviteStateOf(invite, input.at) !== 'pending') continue;
        Object.assign(invite, { status: 'CANCELLED', endedAt: input.at });
        this.pushEvents([ownerInviteAudit(invite, 'owner_invite.cancelled', u.id, null, { reason: 'account_closing' })], input.at);
      }
      return { ...u };
    },
    cancelClosure: async ({ userId, at, audit }) => {
      const u = this.people.get(userId);
      const ended = u?.closure;
      if (!u || !ended || ended.purgeStartedAt || ended.deleteAfter.getTime() <= at.getTime()) return null;
      Object.assign(u, { closure: null, updatedAt: at });
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { user: { ...u }, ended };
    },
  };

  readonly sessions: SessionRepository = {
    create: async (input: CreateSessionInput) => {
      for (const s of this.sessionsById.values()) {
        if (s.tokenDigest === input.tokenDigest) throw new UniqueViolation('sessions.tokenDigest');
      }
      const owner = this.people.get(input.userId);
      if (!owner) throw new ForeignKeyViolation('sessions.userId');
      // MUT-235 review: a session for a credential that changed (or a person disabled) since sign-in checked it is refused.
      if (input.verifiedPasswordHash !== undefined && (owner.passwordHash !== input.verifiedPasswordHash || owner.status !== 'ACTIVE')) {
        throw new StateConflict('user', 'CREDENTIAL_CHANGED');
      }
      // MUT-1753: before the session, so a refused connection leaves neither.
      const link = input.identityLink ? this.linkIdentityNow({ ...input.identityLink, userId: input.userId, at: input.at }) : null;
      if (link && !link.linked) throw new StateConflict('barmajiyat_identity', link.reason);
      const record: SessionRecord = {
        id: randomUUID(),
        userId: input.userId,
        tokenDigest: input.tokenDigest,
        kind: input.kind,
        createdAt: input.at,
        credentialsVerifiedAt: input.at,
        lastSeenAt: input.at,
        idleExpiresAt: input.idleExpiresAt,
        absoluteExpiresAt: input.absoluteExpiresAt,
        revokedAt: null,
        revokedReason: null,
        userAgent: input.userAgent,
        passkeyId: input.passkeyId ?? null,
        // MUT-459: a passkey sign-in is itself the operator's step-up (step-up.ts); a password sign-in is none.
        stepUpAt: input.passkeyId ? input.at : null,
        twoFactorAt: input.twoFactorAt ?? null,
        confirmedAt: null,
      };
      this.sessionsById.set(record.id, record);
      return { ...record, ...(link?.linked && link.created ? { identityLinked: true as const } : {}) };
    },
    findByDigest: async (tokenDigest) => clone([...this.sessionsById.values()].find((s) => s.tokenDigest === tokenDigest)),
    getById: async (id) => clone(this.sessionsById.get(id)),
    touch: async (id, at, idleExpiresAt) => {
      const s = this.sessionsById.get(id);
      if (s) Object.assign(s, { lastSeenAt: at, idleExpiresAt });
    },
    revoke: async (id, reason, at) => {
      const s = this.sessionsById.get(id);
      if (!s) return null;
      if (!s.revokedAt) Object.assign(s, { revokedAt: at, revokedReason: reason });
      return { ...s };
    },
    revokeAllForUser: async (userId, reason, at) => this.revokeSessionsOf(userId, reason, at),
    markStepUp: async (id, at) => {
      const s = this.sessionsById.get(id);
      if (!s || s.revokedAt) return false;
      s.stepUpAt = at;
      return true;
    },
    markConfirmed: async (id, at, audit) => {
      const s = this.sessionsById.get(id);
      if (!s || s.revokedAt) return false;
      s.confirmedAt = at;
      this.pushEvents(audit, at);
      return true;
    },
    countLiveForUser: async (userId, at) =>
      [...this.sessionsById.values()].filter((s) => s.userId === userId && !s.revokedAt && s.idleExpiresAt > at && s.absoluteExpiresAt > at).length,
  };

  /** MUT-306: firm invitations. Every method is synchronous inside, so each is one step, like the Postgres transaction under the firm's lock. */
  private readonly firmInvitationMap = new Map<string, FirmInvitationRecord>();

  /** MUT-959: the organization as the team gate reads it: with its owner's `team_access`, read synchronously (no await between check and write). */
  private teamOrg(organizationId: string): (Organization & { ownerTeamAccess: boolean }) | undefined {
    const organization = this.orgs.get(organizationId);
    if (!organization) return undefined;
    const owner = organization.ownerUserId;
    const holds = owner !== null && [...this.featureGrants.values()].some((g) => g.userId === owner && g.feature === 'team_access' && g.revokedAt === null);
    return { ...organization, ownerTeamAccess: holds };
  }

  /** MUT-960: a store grant's role (firm.ts `roleForNewMembership`); OWNER for an unknown profile (the insert refuses it). */
  private newMemberRole(organizationId: string): MembershipRole {
    const organization = this.teamOrg(organizationId);
    if (!organization) return 'OWNER';
    const roles = [...this.members.values()].filter((m) => m.organizationId === organizationId).map((m) => m.role);
    return roleForNewMembership(organization, roles);
  }

  /** The firm's staff seats in use at `at` (firm.ts `staffSeatsUsed`). */
  private staffSeatsOf(organizationId: string, at: Date, exceptInvitationId: string | null = null): number {
    const roles = [...this.members.values()].filter((m) => m.organizationId === organizationId).map((m) => m.role);
    const invitations = [...this.firmInvitationMap.values()].filter((i) => i.organizationId === organizationId);
    return staffSeatsUsed(roles, invitations, at, exceptInvitationId);
  }

  readonly firmInvitations: FirmInvitationRepository = {
    create: async (input) => {
      const organization = this.teamOrg(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const team = teamRefusal(organization);
      if (team) return team;
      const holder = [...this.people.values()].find((u) => u.email === input.email);
      if (holder && this.members.has(membershipKey(holder.id, input.organizationId))) return { kind: 'already_member' };
      const onFirm = [...this.firmInvitationMap.values()].filter((i) => i.organizationId === input.organizationId && i.email === input.email && i.status === 'PENDING');
      for (const i of onFirm) if (!isLiveInvitation(i, input.at)) Object.assign(i, { status: 'EXPIRED', decidedAt: input.at });
      const live = onFirm.find((i) => i.status === 'PENDING') ?? null;
      const seat = seatRefusal(input.role, this.staffSeatsOf(input.organizationId, input.at, live?.id ?? null), input.maxStaff);
      if (seat) return seat;
      if ([...this.firmInvitationMap.values()].some((i) => i.tokenDigest === input.tokenDigest)) throw new UniqueViolation('firm_invitations.tokenDigest');
      if (live) {
        Object.assign(live, { role: input.role, locale: input.locale, invitedByUserId: input.invitedByUserId, tokenDigest: input.tokenDigest, expiresAt: input.expiresAt });
        this.pushEvents(input.auditFor({ ...live }), input.at);
        return { kind: 'renewed', invitation: { ...live } };
      }
      const invitation: FirmInvitationRecord = {
        id: randomUUID(), organizationId: input.organizationId, email: input.email, role: input.role, locale: input.locale, invitedByUserId: input.invitedByUserId,
        tokenDigest: input.tokenDigest, status: 'PENDING', expiresAt: input.expiresAt, createdAt: input.at, decidedAt: null, decidedByUserId: null,
      };
      this.firmInvitationMap.set(invitation.id, invitation);
      this.pushEvents(input.auditFor({ ...invitation }), input.at);
      return { kind: 'created', invitation: { ...invitation } };
    },
    resend: async (input) => {
      const organization = this.teamOrg(input.organizationId);
      const invitation = this.firmInvitationMap.get(input.invitationId);
      if (!organization || !invitation || invitation.organizationId !== input.organizationId || invitation.status !== 'PENDING') return { kind: 'not_found' };
      const team = teamRefusal(organization);
      if (team) return team;
      const seat = seatRefusal(invitation.role, this.staffSeatsOf(input.organizationId, input.at, invitation.id), input.maxStaff);
      if (seat) return seat;
      if ([...this.firmInvitationMap.values()].some((i) => i.tokenDigest === input.tokenDigest)) throw new UniqueViolation('firm_invitations.tokenDigest');
      Object.assign(invitation, { tokenDigest: input.tokenDigest, expiresAt: input.expiresAt });
      this.pushEvents(input.auditFor({ ...invitation }), input.at);
      return { kind: 'resent', invitation: { ...invitation } };
    },
    revoke: async ({ organizationId, invitationId, at, auditFor }) => {
      const invitation = this.firmInvitationMap.get(invitationId);
      if (!invitation || invitation.organizationId !== organizationId || invitation.status !== 'PENDING') return null;
      Object.assign(invitation, { status: 'REVOKED', decidedAt: at });
      this.pushEvents(auditFor({ ...invitation }), at);
      return { ...invitation };
    },
    listPending: async (organizationId) =>
      [...this.firmInvitationMap.values()].filter((i) => i.organizationId === organizationId && i.status === 'PENDING').sort(compareByCreatedAtThenId).map((i) => ({ ...i })),
    listPendingForEmail: async (email, at) =>
      [...this.firmInvitationMap.values()].filter((i) => i.email === email && isLiveInvitation(i, at)).sort(compareByCreatedAtThenId).map((i) => ({ ...i })),
    findById: async (id) => clone(this.firmInvitationMap.get(id)),
    findByDigest: async (tokenDigest) => clone([...this.firmInvitationMap.values()].find((i) => i.tokenDigest === tokenDigest)),
    decide: async ({ invitationId, userId, decision, at, auditFor }) => {
      const invitation = this.firmInvitationMap.get(invitationId);
      const person = this.people.get(userId);
      if (!invitation || !person) return { kind: 'not_found' };
      if (person.email !== invitation.email) return { kind: 'email_mismatch' };
      const dead = invitationDeadState(invitation, at);
      if (dead) return { kind: 'unusable', state: dead };
      const organization = this.teamOrg(invitation.organizationId);
      if (!organization) return { kind: 'not_found' };
      if (decision === 'decline') {
        Object.assign(invitation, { status: 'DECLINED', decidedAt: at, decidedByUserId: userId });
        this.pushEvents(auditFor({ ...invitation }), at);
        return { kind: 'declined', invitation: { ...invitation } };
      }
      const team = teamRefusal(organization);
      if (team) return team;
      const key = membershipKey(userId, invitation.organizationId);
      this.startAccess(userId, invitation.organizationId, at);
      const membership = this.members.get(key) ?? { userId, organizationId: invitation.organizationId, role: invitation.role, createdAt: at };
      this.members.set(key, membership);
      Object.assign(invitation, { status: 'ACCEPTED', decidedAt: at, decidedByUserId: userId });
      this.pushEvents(auditFor({ ...invitation }), at);
      return { kind: 'accepted', invitation: { ...invitation }, membership: { ...membership } };
    },
    signup: async (input) => {
      const invitation = [...this.firmInvitationMap.values()].find((i) => i.tokenDigest === input.tokenDigest);
      if (!invitation || invitationDeadState(invitation, input.at)) return { kind: 'unusable' };
      if ([...this.people.values()].some((u) => u.email === invitation.email)) return { kind: 'account_exists' };
      this.assertUidFree(input.identityLink);
      const { user, personalOrganization } = this.insertPerson({
        email: invitation.email,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        ...(input.passwordChosen === undefined ? {} : { passwordChosen: input.passwordChosen }),
        locale: invitation.locale,
        personal: input.personal,
        at: input.at,
        status: 'ACTIVE',
        emailVerifiedAt: input.at,
      });
      this.recordTermsAcceptance(user.id, input.terms, input.at);
      this.connectNewPerson(input.identityLink, user.id, personalOrganization.id, input.at, null);
      this.pushEvents(input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id, invitation: { ...invitation } }), input.at);
      return { kind: 'created', user, personalOrganization, invitation: { ...invitation } };
    },
  };

  /** MUT-559 (ADR-245). Every method is synchronous inside, so each is one step, like a Prisma transaction. */
  readonly accountantGrants: AccountantGrantRepository = {
    invite: async (input) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('accountant_grants.organizationId');
      const onProfile = [...this.accountantGrantMap.values()].filter((g) => g.organizationId === input.organizationId);
      // An expired invite to the same address is ended, so a re-invite replaces it; so is one opened from a Team invitation (MUT-2892).
      const replaced = onProfile.filter((g) => g.status === 'PENDING' && g.inviteEmail === input.inviteEmail && (g.inviteExpiresAt <= input.at || g.teamInviteId !== null));
      const live = onProfile.filter((g) => isLiveGrant(g, input.at) && !replaced.includes(g));
      if (live.some((g) => g.inviteEmail === input.inviteEmail)) return { kind: 'already_invited' };
      if (live.length >= input.max) return { kind: 'limit', count: live.length };
      if ([...this.accountantGrantMap.values()].some((g) => g.tokenDigest === input.tokenDigest)) throw new UniqueViolation('accountant_grants.tokenDigest');
      for (const g of replaced) Object.assign(g, { status: 'REVOKED', revokedAt: input.at, tokenDigest: null });
      const grant: AccountantGrantRecord = {
        id: randomUUID(), organizationId: input.organizationId, inviteEmail: input.inviteEmail, locale: input.locale, invitedByUserId: input.invitedByUserId,
        accountantUserId: null, officeOrganizationId: null, status: 'PENDING', tokenDigest: input.tokenDigest, inviteExpiresAt: input.expiresAt, acceptedAt: null, revokedAt: null, dismissedAt: null, lastViewedAt: null, contactPhone: null, canWrite: input.canWrite ?? true, origin: 'OWNER_INVITE', teamInviteId: null, teamInviteExpiresAt: null, teamInviteUid: null, createdAt: input.at,
      };
      this.accountantGrantMap.set(grant.id, grant);
      this.pushEvents(input.auditFor({ ...grant }), input.at);
      return { kind: 'created', grant: { ...grant } };
    },
    openTeamInvite: async (input) => {
      const { organizationId, inviteEmail, accountantUserId, invite, at } = input;
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('accountant_grants.organizationId');
      const onProfile = [...this.accountantGrantMap.values()].filter((g) => g.organizationId === organizationId);
      const theirs = onProfile.filter((g) => g.inviteEmail === inviteEmail || (accountantUserId !== null && g.accountantUserId === accountantUserId));
      const decision = decideTeamOffer(theirs, onProfile.filter((g) => isLiveGrant(g, at)).length, input);
      if (decision.kind === 'refuse') return null;
      const opened = { tokenDigest: input.tokenDigest, inviteExpiresAt: input.expiresAt, canWrite: input.canWrite, teamInviteId: invite.id, teamInviteExpiresAt: invite.expiresAt, teamInviteUid: invite.uid };
      if (decision.kind === 'renew') return { ...Object.assign(this.accountantGrantMap.get(decision.grantId)!, opened) };
      for (const id of decision.expired) Object.assign(this.accountantGrantMap.get(id)!, { status: 'REVOKED', revokedAt: at, tokenDigest: null });
      const grant: AccountantGrantRecord = {
        id: randomUUID(), organizationId, inviteEmail, locale: input.locale, invitedByUserId: input.invitedByUserId, accountantUserId: null, officeOrganizationId: null, status: 'PENDING',
        acceptedAt: null, revokedAt: null, dismissedAt: null, lastViewedAt: null, contactPhone: null, origin: 'OWNER_INVITE', createdAt: at, ...opened,
      };
      this.accountantGrantMap.set(grant.id, grant);
      this.pushEvents(input.auditFor({ ...grant }), at);
      return { ...grant };
    },
    listByOrganization: async (organizationId) =>
      [...this.accountantGrantMap.values()]
        .filter((g) => g.organizationId === organizationId && (g.status === 'ACTIVE' || (g.status === 'PENDING' && g.teamInviteId === null)))
        .sort(compareByCreatedAtThenId)
        .map((g) => ({ ...g })),
    lastEnded: async (organizationId, inviteEmail, accountantUserId) => {
      const ended = [...this.accountantGrantMap.values()]
        .filter((g) => g.organizationId === organizationId && (g.inviteEmail === inviteEmail || (accountantUserId !== null && g.accountantUserId === accountantUserId)) && g.acceptedAt !== null && (g.status === 'REVOKED' || g.status === 'LEFT'))
        .sort((a, b) => (b.revokedAt?.getTime() ?? 0) - (a.revokedAt?.getTime() ?? 0))[0];
      return ended ? { ...ended } : null;
    },
    listLeft: async (organizationId, since) =>
      [...this.accountantGrantMap.values()]
        .filter((g) => g.organizationId === organizationId && (g.status === 'LEFT' || g.status === 'DECLINED') && g.revokedAt !== null && g.revokedAt >= since)
        .sort((a, b) => (b.revokedAt?.getTime() ?? 0) - (a.revokedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
        .map((g) => ({ ...g })),
    findByDigest: async (tokenDigest) => {
      const grant = [...this.accountantGrantMap.values()].find((g) => g.tokenDigest === tokenDigest);
      return grant ? { ...grant } : null;
    },
    findActive: async (accountantUserId, organizationId) => {
      const grant = [...this.accountantGrantMap.values()].find((g) => g.status === 'ACTIVE' && g.accountantUserId === accountantUserId && g.organizationId === organizationId);
      return grant ? { ...grant } : null;
    },
    listActiveByAccountant: async (accountantUserId) =>
      [...this.accountantGrantMap.values()]
        .filter((g) => g.status === 'ACTIVE' && g.accountantUserId === accountantUserId)
        .sort((a, b) => a.acceptedAt!.getTime() - b.acceptedAt!.getTime() || a.id.localeCompare(b.id))
        .map((g) => ({ ...g })),
    listForAccountant: async (accountantUserId) =>
      [...this.accountantGrantMap.values()]
        .filter((g) => g.accountantUserId === accountantUserId && (g.status === 'ACTIVE' || (g.status === 'REVOKED' && g.dismissedAt === null)))
        .sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
        .map((g) => ({ ...g })),
    setCanWrite: async ({ organizationId, grantId, canWrite, at, auditFor }) => {
      const grant = this.accountantGrantMap.get(grantId);
      if (!grant || grant.organizationId !== organizationId || (grant.status !== 'PENDING' && grant.status !== 'ACTIVE')) return null;
      if (grant.canWrite !== canWrite) {
        grant.canWrite = canWrite;
        this.pushEvents(auditFor({ ...grant }), at);
      }
      return { ...grant };
    },
    setContactPhone: async (accountantUserId, organizationId, phone) => {
      const grant = [...this.accountantGrantMap.values()].find((g) => g.organizationId === organizationId && g.accountantUserId === accountantUserId && g.status === 'ACTIVE');
      if (!grant) return false;
      grant.contactPhone = phone;
      return true;
    },
    dismiss: async ({ organizationId, accountantUserId, at }) => {
      const ended = [...this.accountantGrantMap.values()].filter((g) => g.organizationId === organizationId && g.accountantUserId === accountantUserId && g.status === 'REVOKED' && g.dismissedAt === null);
      for (const g of ended) g.dismissedAt = at;
      return ended.length;
    },
    accept: async ({ tokenDigest, accountantUserId, at, maxActive, auditFor }) => {
      if (!this.people.has(accountantUserId)) throw new ForeignKeyViolation('accountant_grants.accountantUserId');
      const grant = this.claimableGrant(tokenDigest, at);
      if (!grant || this.hasActiveGrant(accountantUserId, grant.organizationId)) return null;
      // MUT-565: one synchronous block, so the count and the claim can't interleave with another accept.
      const active = [...this.accountantGrantMap.values()].filter((g) => this.isLiveClientGrant(g, accountantUserId)).length;
      if (maxActive !== undefined && maxActive !== null && active >= maxActive) return { kind: 'cap_reached', active };
      this.startAccess(accountantUserId, grant.organizationId, at);
      Object.assign(grant, { status: 'ACTIVE', accountantUserId, acceptedAt: at, tokenDigest: null, officeOrganizationId: this.accountantOfficeIdOf(accountantUserId) });
      this.pushEvents(auditFor({ ...grant }), at);
      return { kind: 'accepted', grant: { ...grant } };
    },
    countActiveBefore: async (accountantUserId, { id, acceptedAt }) => {
      const at = acceptedAt?.getTime() ?? 0;
      return [...this.accountantGrantMap.values()].filter(
        (g) => this.isLiveClientGrant(g, accountantUserId) && ((g.acceptedAt?.getTime() ?? 0) < at || ((g.acceptedAt?.getTime() ?? 0) === at && g.id < id)),
      ).length;
    },
    signupAndAccept: async (input) => {
      const grant = [...this.accountantGrantMap.values()].find((g) => g.tokenDigest === input.tokenDigest);
      if (grant && [...this.people.values()].some((u) => u.email === grant.inviteEmail)) return { kind: 'account_exists' };
      const claimable = this.claimableGrant(input.tokenDigest, input.at);
      if (!claimable) return { kind: 'unusable' };
      this.assertUidFree(input.identityLink);
      const { user, personalOrganization } = this.insertPerson({
        email: claimable.inviteEmail,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        ...(input.passwordChosen === undefined ? {} : { passwordChosen: input.passwordChosen }),
        locale: claimable.locale,
        personal: input.personal,
        at: input.at,
        status: 'ACTIVE',
        emailVerifiedAt: input.at,
      });
      // Decision A: no trial (trialStarts stays unset: READ_ONLY, source NONE, until they subscribe or are granted).
      this.recordTermsAcceptance(user.id, input.terms, input.at);
      this.connectNewPerson(input.identityLink, user.id, personalOrganization.id, input.at, null);
      Object.assign(claimable, { status: 'ACTIVE', accountantUserId: user.id, acceptedAt: input.at, tokenDigest: null });
      this.pushEvents(input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id, grant: { ...claimable } }), input.at);
      return { kind: 'created', user, personalOrganization, grant: { ...claimable } };
    },
    revoke: async ({ organizationId, grantId, at, auditFor }) => {
      const grant = this.accountantGrantMap.get(grantId);
      if (!grant || grant.organizationId !== organizationId || (grant.status !== 'PENDING' && grant.status !== 'ACTIVE')) return null;
      Object.assign(grant, { status: 'REVOKED', revokedAt: at, tokenDigest: null });
      if (grant.accountantUserId) this.endOpenInvites(organizationId, grant.accountantUserId, at);
      this.pushEvents(auditFor({ ...grant }), at);
      return { ...grant };
    },
    leave: async ({ organizationId, accountantUserId, at, auditFor }) => {
      const grant = [...this.accountantGrantMap.values()].find((g) => g.status === 'ACTIVE' && g.accountantUserId === accountantUserId && g.organizationId === organizationId);
      if (!grant) return null;
      Object.assign(grant, { status: 'LEFT', revokedAt: at });
      this.pushEvents(auditFor({ ...grant }), at);
      return { ...grant };
    },
    touchViewed: async ({ grantId, at, audit }) => {
      const grant = this.accountantGrantMap.get(grantId);
      if (!grant || grant.status !== 'ACTIVE') return;
      grant.lastViewedAt = at;
      this.pushEvents(audit, at);
    },
    officeOf: async (accountantUserId) => this.accountantOfficeIdOf(accountantUserId),
    adoptOffice: async ({ accountantUserId, organizationId, at }) => {
      const target = this.orgs.get(organizationId);
      if (!target || target.ownerUserId !== accountantUserId || target.personalOwnerUserId !== null || target.profileType !== 'BUSINESS') return false;
      const current = this.accountantOfficeIdOf(accountantUserId);
      if (current !== null && current !== organizationId) return false;
      if (!target.accountantOfficeAt) target.accountantOfficeAt = at;
      for (const g of this.accountantGrantMap.values()) if (g.accountantUserId === accountantUserId && g.officeOrganizationId === null) g.officeOrganizationId = organizationId;
      this.clientRecords.adoptOffice(accountantUserId, organizationId);
      return true;
    },
    findActiveViaOffice: async (userId, organizationId) => {
      const held = [...this.accountantGrantMap.values()]
        .filter((g) => g.status === 'ACTIVE' && g.organizationId === organizationId && g.officeOrganizationId !== null && this.members.has(membershipKey(userId, g.officeOrganizationId)))
        .sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
      const grant = held[0];
      return grant ? { grant: { ...grant }, role: this.members.get(membershipKey(userId, grant.officeOrganizationId!))!.role } : null;
    },
    listForOffice: async (officeOrganizationId) =>
      [...this.accountantGrantMap.values()]
        .filter((g) => g.officeOrganizationId === officeOrganizationId && (g.status === 'ACTIVE' || (g.status === 'REVOKED' && g.dismissedAt === null)))
        .sort((a, b) => (a.acceptedAt?.getTime() ?? 0) - (b.acceptedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
        .map((g) => ({ ...g })),
    listInvitesToEmail: async ({ inviteEmail, at, since, cursor, limit }) =>
      [...this.accountantGrantMap.values()]
        .filter((g) => g.inviteEmail === inviteEmail && ((g.status === 'PENDING' && g.inviteExpiresAt > at) || (g.status === 'DECLINED' && (g.revokedAt ?? g.createdAt) >= since)) && afterCursor(g, cursor))
        .sort(byNewest)
        .slice(0, limit)
        .map((g) => ({ ...g })),
    findInviteTo: async ({ grantId, inviteEmail, at }) => {
      const g = this.accountantGrantMap.get(grantId);
      return g && g.status === 'PENDING' && g.inviteEmail === inviteEmail && g.inviteExpiresAt > at ? { ...g } : null;
    },
    declineInvite: async ({ grantId, inviteEmail, at, auditFor }) => {
      const g = this.accountantGrantMap.get(grantId);
      if (!g || g.status !== 'PENDING' || g.inviteEmail !== inviteEmail || g.inviteExpiresAt <= at) return null;
      Object.assign(g, { status: 'DECLINED', revokedAt: at, tokenDigest: null });
      this.pushEvents(auditFor({ ...g }), at);
      return { ...g };
    },
    officeMembershipOf: async (userId) =>
      pickOffice(
        [...this.members.values()]
          .filter((m) => m.userId === userId && this.orgs.get(m.organizationId)?.accountantOfficeAt)
          .map((m) => ({ officeId: m.organizationId, role: m.role, at: this.orgs.get(m.organizationId)!.accountantOfficeAt! })),
      ),
  };

  /** MUT-2001 (ADR-626): accountant client requests. */
  private readonly accountantRequestMap = new Map<string, AccountantClientRequestRecord>();

  /** The live PENDING request addressed to the person (bound to them, or to their address), else null. */
  private requestForTarget(requestId: string, userId: string, email: string, at: Date): AccountantClientRequestRecord | null {
    const r = this.accountantRequestMap.get(requestId);
    if (!r || !isLiveRequest(r, at)) return null;
    if (r.targetUserId !== null ? r.targetUserId !== userId : r.targetEmail !== email) return null;
    return r;
  }

  readonly accountantRequests: AccountantRequestRepository = {
    create: async (input) => {
      if (!this.people.has(input.accountantUserId)) throw new ForeignKeyViolation('accountant_client_requests.accountantUserId');
      const mine = [...this.accountantRequestMap.values()].filter((r) => r.accountantUserId === input.accountantUserId);
      const open = mine.find((r) => r.targetEmailDigest === input.targetEmailDigest && isLiveRequest(r, input.at));
      if (open) return { kind: 'open', request: { ...open } };
      const retryAfterSeconds = requestRetryAfterSeconds(mine, { ...input, limits: input.limits });
      if (retryAfterSeconds > 0) return { kind: 'limited', retryAfterSeconds };
      const request: AccountantClientRequestRecord = {
        id: input.id, accountantUserId: input.accountantUserId, targetEmailDigest: input.targetEmailDigest, targetEmail: input.targetEmail, targetUserId: input.targetUserId,
        note: input.note, locale: input.locale, status: 'PENDING', createdAt: input.at, expiresAt: input.expiresAt, respondedAt: null, resentAt: null,
      };
      this.accountantRequestMap.set(request.id, request);
      this.pushEvents(input.auditFor({ ...request }), input.at);
      return { kind: 'created', request: { ...request } };
    },
    getForAccountant: async (accountantUserId, id) => {
      const r = this.accountantRequestMap.get(id);
      return r && r.accountantUserId === accountantUserId ? { ...r } : null;
    },
    listForAccountant: async ({ accountantUserId, since, cursor, limit }) =>
      [...this.accountantRequestMap.values()]
        .filter((r) => r.accountantUserId === accountantUserId && r.createdAt >= since && afterCursor(r, cursor))
        .sort(byNewest)
        .slice(0, limit)
        .map((r) => ({ ...r })),
    cancel: async ({ accountantUserId, id, at, auditFor }) => {
      const r = this.accountantRequestMap.get(id);
      if (!r || r.accountantUserId !== accountantUserId || r.status !== 'PENDING') return null;
      Object.assign(r, { status: 'CANCELLED', respondedAt: at });
      this.pushEvents(auditFor({ ...r }), at);
      return { ...r };
    },
    resend: async ({ accountantUserId, id, at, expiresAt, limits, auditFor }) => {
      const r = this.accountantRequestMap.get(id);
      if (!r || r.accountantUserId !== accountantUserId || r.status !== 'PENDING') return null;
      const last = (r.resentAt ?? r.createdAt).getTime();
      const gap = last + ACCOUNTANT_REQUEST_RESEND_GAP_MS - at.getTime();
      const mine = [...this.accountantRequestMap.values()].filter((x) => x.accountantUserId === accountantUserId);
      const retryAfterSeconds = Math.max(gap > 0 ? Math.ceil(gap / 1000) : 0, requestRetryAfterSeconds(mine, { accountantUserId, targetEmailDigest: r.targetEmailDigest, at, limits }));
      if (retryAfterSeconds > 0) return { kind: 'limited', retryAfterSeconds };
      Object.assign(r, { resentAt: at, expiresAt });
      this.pushEvents(auditFor({ ...r }), at);
      return { ...r };
    },
    listPendingForTarget: async ({ userId, email, at }) => {
      const found = [...this.accountantRequestMap.values()].filter(
        (r) => isLiveRequest(r, at) && (r.targetUserId === userId || (r.targetUserId === null && r.targetEmail === email)),
      );
      for (const r of found) r.targetUserId = userId;
      return found.sort(byNewest).map((r) => ({ ...r }));
    },
    accept: async (input) => {
      const r = this.requestForTarget(input.requestId, input.userId, input.email, input.at);
      if (!r) return null;
      const accountantUserId = r.accountantUserId;
      const plan = input.organizationIds.map((organizationId) => {
        const onProfile = [...this.accountantGrantMap.values()].filter((g) => g.organizationId === organizationId);
        if (this.hasActiveGrant(accountantUserId, organizationId)) return { organizationId, kind: 'already' as const };
        const invite = onProfile.find((g) => g.status === 'PENDING' && g.inviteEmail === input.accountantEmail && g.inviteExpiresAt > input.at);
        if (invite) return { organizationId, kind: 'invite' as const, invite };
        const live = onProfile.filter((g) => isLiveGrant(g, input.at)).length;
        return live >= input.maxPerProfile ? { organizationId, kind: 'limit' as const } : { organizationId, kind: 'new' as const };
      });
      const adding = plan.filter((p) => p.kind === 'invite' || p.kind === 'new').length;
      const active = [...this.accountantGrantMap.values()].filter((g) => this.isLiveClientGrant(g, accountantUserId)).length;
      if (input.maxActive !== undefined && input.maxActive !== null && adding > 0 && active + adding > input.maxActive) return { kind: 'cap_reached', active };
      const office = this.accountantOfficeIdOf(accountantUserId);
      const granted: AccountantGrantRecord[] = [];
      for (const p of plan) {
        if (p.kind === 'invite' || p.kind === 'new') this.startAccess(accountantUserId, p.organizationId, input.at);
        if (p.kind === 'invite') {
          Object.assign(p.invite, { status: 'ACTIVE', accountantUserId, acceptedAt: input.at, tokenDigest: null, officeOrganizationId: office });
          granted.push({ ...p.invite });
        } else if (p.kind === 'new') {
          // MUT-2892: as Postgres, where one whose time ran out still holds the address's one place.
          for (const g of this.accountantGrantMap.values()) if (g.organizationId === p.organizationId && g.status === 'PENDING' && g.inviteEmail === input.accountantEmail) Object.assign(g, { status: 'REVOKED', revokedAt: input.at, tokenDigest: null });
          const grant: AccountantGrantRecord = {
            id: randomUUID(), organizationId: p.organizationId, inviteEmail: input.accountantEmail, locale: r.locale, invitedByUserId: input.userId, accountantUserId,
            officeOrganizationId: office, status: 'ACTIVE', tokenDigest: null, inviteExpiresAt: input.at, acceptedAt: input.at, revokedAt: null, dismissedAt: null,
            lastViewedAt: null, contactPhone: null, canWrite: true, origin: 'ACCOUNTANT_REQUEST', teamInviteId: null, teamInviteExpiresAt: null, teamInviteUid: null, createdAt: input.at,
          };
          this.accountantGrantMap.set(grant.id, grant);
          granted.push({ ...grant });
        }
      }
      Object.assign(r, { status: 'ACCEPTED', respondedAt: input.at, targetUserId: input.userId });
      this.pushEvents(input.auditFor({ ...r }, granted), input.at);
      const skipped = plan.flatMap((p) => (p.kind === 'already' || p.kind === 'limit' ? [{ organizationId: p.organizationId, reason: p.kind }] : []));
      return { kind: 'accepted', request: { ...r }, granted, skipped };
    },
    decline: async ({ requestId, userId, email, at, auditFor }) => {
      const r = this.requestForTarget(requestId, userId, email, at);
      if (!r) return null;
      Object.assign(r, { status: 'DECLINED', respondedAt: at, targetUserId: userId });
      this.pushEvents(auditFor({ ...r }), at);
      return { ...r };
    },
    anonymiseForTarget: async ({ userId, email }) => {
      let n = 0;
      for (const r of this.accountantRequestMap.values()) {
        if (r.targetUserId === userId || (r.targetEmail !== null && r.targetEmail === email)) {
          Object.assign(r, { targetEmail: null, note: null });
          n++;
        }
      }
      return n;
    },
  };


  /** MUT-1547 (ADR-512): the Business profile the accountant created that is marked their office (the oldest). */
  private accountantOfficeIdOf(accountantUserId: string): string | null {
    const offices = [...this.orgs.values()].filter((o) => o.ownerUserId === accountantUserId && o.accountantOfficeAt);
    offices.sort((a, b) => a.accountantOfficeAt!.getTime() - b.accountantOfficeAt!.getTime() || a.id.localeCompare(b.id));
    return offices[0]?.id ?? null;
  }

  /**
   * MUT-1098 (ADR-387): owner invites. Each method checks everything before its first write and never awaits between
   * its reads and writes, so it is the in-memory stand-in for the Postgres transaction under the organization's row
   * lock: two accepts at the last seat run one after the other, and the second sees the seat taken.
   */
  readonly ownerInvites: OwnerInviteRepository = {
    invite: async (input) => {
      const organization = this.orgs.get(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const members = [...this.members.values()].filter((m) => m.organizationId === input.organizationId);
      const person = [...this.people.values()].find((u) => u.email === input.inviteEmail) ?? null;
      const onProfile = this.ownerInvitesOn(input.organizationId);
      const refusal = ownerInviteRefusal({
        organization,
        actorId: input.actorId,
        actorEmail: input.actorEmail,
        inviteEmail: input.inviteEmail,
        invitee: person ? { id: person.id, status: person.status, role: this.members.get(membershipKey(person.id, input.organizationId))?.role ?? null } : null,
        ownerCount: ownerIdsOf(organization, members).length,
        invites: onProfile,
        at: input.at,
        planCap: input.planCap ?? null,
      });
      if (refusal) return refusal;
      if ([...this.ownerInviteMap.values()].some((i) => i.tokenDigest === input.tokenDigest)) throw new UniqueViolation('owner_invites.tokenDigest');
      // An expired invite to the same address is closed and dismissed: the new one replaces it in the list.
      for (const i of onProfile) {
        if (i.kind === 'CO_OWNER' && i.status === 'PENDING' && i.inviteEmail === input.inviteEmail) Object.assign(i, { status: 'CANCELLED', endedAt: input.at, dismissedAt: input.at });
      }
      const invite: OwnerInviteRecord = {
        id: randomUUID(), organizationId: input.organizationId, kind: 'CO_OWNER', inviteEmail: input.inviteEmail, locale: input.locale, invitedByUserId: input.actorId, targetUserId: null,
        status: 'PENDING', tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, acceptedUserId: null, endedAt: null, dismissedAt: null, createdAt: input.at,
      };
      this.ownerInviteMap.set(invite.id, invite);
      this.pushEvents(input.auditFor({ ...invite }), input.at);
      return { kind: 'created', invite: { ...invite } };
    },
    findByDigest: async (tokenDigest) => {
      const invite = [...this.ownerInviteMap.values()].find((i) => i.tokenDigest === tokenDigest);
      return invite ? { ...invite } : null;
    },
    listFor: async (organizationIds) => {
      const ids = new Set(organizationIds);
      return [...this.ownerInviteMap.values()]
        .filter((i) => ids.has(i.organizationId) && (i.status === 'PENDING' || i.status === 'DECLINED') && i.dismissedAt === null)
        .sort(compareByCreatedAtThenId)
        .map((i) => ({ ...i }));
    },
    accept: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('memberships.userId');
      const invite = [...this.ownerInviteMap.values()].find((i) => i.tokenDigest === input.tokenDigest && i.kind === 'CO_OWNER') ?? null;
      if (invite && invite.status === 'ACCEPTED' && invite.acceptedUserId === input.userId) return { kind: 'already_accepted', invite: { ...invite } };
      const reason = unusableReasonOf(invite, input.at);
      if (reason || !invite) return { kind: 'unusable', reason: reason ?? 'not_found' };
      if (!isInvitedAddress(input.userEmail, invite.inviteEmail)) return { kind: 'email_mismatch', inviteEmail: invite.inviteEmail };
      const refusal = this.ownerSeatRefusal(invite, input.userId);
      if (refusal) return refusal;
      const { membership, endedAccountantGrantId } = this.acceptOwnerInvite(invite, input.userId, input.at, input.requestId);
      return { kind: 'accepted', invite: { ...invite }, membership, endedAccountantGrantId };
    },
    signupAndAccept: async (input) => {
      const found = [...this.ownerInviteMap.values()].find((i) => i.tokenDigest === input.tokenDigest && i.kind === 'CO_OWNER') ?? null;
      if (found && [...this.people.values()].some((u) => u.email === found.inviteEmail)) return { kind: 'account_exists' };
      const reason = unusableReasonOf(found, input.at);
      if (reason || !found) return { kind: 'unusable', reason: reason ?? 'not_found' };
      // A new account holds no role on the profile, so only the profile's own rules (and the seat count) can refuse.
      const organization = this.orgs.get(found.organizationId);
      if (!organization) return { kind: 'unusable', reason: 'not_found' };
      const members = [...this.members.values()].filter((m) => m.organizationId === found.organizationId);
      const refusal = grantOwnerRefusal(organization, null, ownerIdsOf(organization, members).length, OWNERS_CEILING);
      if (refusal) return refusal.kind === 'role_conflict' ? { kind: 'unusable', reason: 'not_found' } : refusal;
      this.assertUidFree(input.identityLink);
      const { user, personalOrganization } = this.insertPerson({
        email: found.inviteEmail,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        ...(input.passwordChosen === undefined ? {} : { passwordChosen: input.passwordChosen }),
        locale: found.locale,
        personal: input.personal,
        at: input.at,
        status: 'ACTIVE',
        emailVerifiedAt: input.at,
      });
      if (input.trialStartsAt) this.trialStarts.set(user.id, input.trialStartsAt);
      this.recordTermsAcceptance(user.id, input.terms, input.at);
      this.connectNewPerson(input.identityLink, user.id, personalOrganization.id, input.at, input.requestId);
      this.pushEvents(
        [
          { organizationId: personalOrganization.id, actorType: 'USER', actorId: user.id, action: 'organization.created', entityType: 'organization', entityId: personalOrganization.id, metadata: { personal: true, ownerUserId: user.id }, requestId: input.requestId },
          { organizationId: personalOrganization.id, actorType: 'USER', actorId: user.id, action: 'user.signed_up', entityType: 'user', entityId: user.id, metadata: { via: 'owner-invite', locale: found.locale, status: 'ACTIVE' }, requestId: input.requestId },
        ],
        input.at,
      );
      this.acceptOwnerInvite(found, user.id, input.at, input.requestId);
      return { kind: 'created', user, personalOrganization, invite: { ...found } };
    },
    decline: async ({ tokenDigest, at, requestId }) => {
      const invite = [...this.ownerInviteMap.values()].find((i) => i.tokenDigest === tokenDigest) ?? null;
      const reason = unusableReasonOf(invite, at);
      if (reason || !invite) return { kind: 'unusable', reason: reason ?? 'not_found' };
      Object.assign(invite, { status: 'DECLINED', endedAt: at });
      this.pushEvents([ownerInviteAudit(invite, 'owner_invite.declined', null, requestId)], at);
      return { kind: 'declined', invite: { ...invite } };
    },
    end: async ({ organizationId, inviteId, actorId, at, requestId }) => {
      const invite = this.ownerInviteMap.get(inviteId);
      if (!invite || invite.organizationId !== organizationId) return { kind: 'not_found' };
      const state = ownerInviteStateOf(invite, at);
      if (state === 'pending') {
        Object.assign(invite, { status: 'CANCELLED', endedAt: at });
        this.pushEvents([ownerInviteAudit(invite, 'owner_invite.cancelled', actorId, requestId)], at);
        return { kind: 'cancelled', invite: { ...invite } };
      }
      if (state === 'declined' || state === 'ended') {
        // An ended (expired) PENDING row is closed too, so it never blocks a later invite to the address.
        Object.assign(invite, { dismissedAt: at, ...(state === 'ended' ? { status: 'CANCELLED', endedAt: at } : {}) });
        return { kind: 'dismissed', invite: { ...invite } };
      }
      return { kind: 'not_found' };
    },
    requestHandover: async (input): Promise<RequestHandoverResult> => {
      const organization = this.orgs.get(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const onProfile = this.ownerInvitesOn(input.organizationId).filter((i) => i.kind === 'HANDOVER');
      for (const i of onProfile) if (i.status === 'PENDING' && i.expiresAt <= input.at) Object.assign(i, { status: 'CANCELLED', endedAt: input.at, dismissedAt: input.at });
      const toRole = this.members.get(membershipKey(input.toUserId, input.organizationId))?.role ?? null;
      const pending = onProfile.some((i) => i.status === 'PENDING');
      const refusal = handoverRequestRefusal({ organization, actorId: input.actorId, toUserId: input.toUserId, toRole, pending });
      if (refusal) return refusal;
      const receiver = this.people.get(input.toUserId);
      if (!receiver) return { kind: 'not_co_owner' };
      if ([...this.ownerInviteMap.values()].some((i) => i.tokenDigest === input.tokenDigest)) throw new UniqueViolation('owner_invites.tokenDigest');
      for (const i of onProfile) if (i.status === 'DECLINED' && i.dismissedAt === null) i.dismissedAt = input.at;
      const invite: OwnerInviteRecord = {
        id: randomUUID(), organizationId: input.organizationId, kind: 'HANDOVER', inviteEmail: receiver.email, locale: input.locale, invitedByUserId: input.actorId, targetUserId: input.toUserId,
        status: 'PENDING', tokenDigest: input.tokenDigest, expiresAt: input.expiresAt, acceptedUserId: null, endedAt: null, dismissedAt: null, createdAt: input.at,
      };
      this.ownerInviteMap.set(invite.id, invite);
      this.pushEvents([ownerInviteAudit(invite, 'owner_invite.invited', input.actorId, input.requestId)], input.at);
      return { kind: 'created', invite: { ...invite } };
    },
    answerHandover: async (input): Promise<AnswerHandoverResult> => {
      const invite = [...this.ownerInviteMap.values()].find((i) => ('inviteId' in input.by ? i.id === input.by.inviteId : i.tokenDigest === input.by.tokenDigest)) ?? null;
      if (!invite || invite.kind !== 'HANDOVER') return { kind: 'unusable', reason: 'not_found' };
      if (input.answer === 'accept' && invite.status === 'ACCEPTED' && invite.acceptedUserId === input.userId) return { kind: 'already_accepted', invite: { ...invite } };
      const reason = unusableReasonOf(invite, input.at);
      if (reason) return { kind: 'unusable', reason };
      if (invite.targetUserId !== input.userId) return { kind: 'not_target', inviteEmail: invite.inviteEmail };
      const organization = this.orgs.get(invite.organizationId);
      if (!organization || !invite.invitedByUserId || profileOwnerOf(organization) !== invite.invitedByUserId) return { kind: 'unusable', reason: 'cancelled' };
      if (input.answer === 'decline') {
        Object.assign(invite, { status: 'DECLINED', endedAt: input.at });
        this.pushEvents([ownerInviteAudit(invite, 'owner_invite.declined', input.userId, input.requestId)], input.at);
        return { kind: 'declined', invite: { ...invite } };
      }
      const refusal = this.handoverRefusalFor(organization, invite.invitedByUserId, input.userId, input.maxOwnedProfiles, input.businessCap);
      if (refusal) return refusal;
      const fromUserId = invite.invitedByUserId;
      const handedOver = this.applyHandOver({ organizationId: invite.organizationId, fromUserId, toUserId: input.userId, at: input.at, keepFrom: true, keepInviteId: invite.id });
      Object.assign(invite, { status: 'ACCEPTED', acceptedUserId: input.userId, endedAt: input.at });
      this.pushEvents(
        [
          ownerInviteAudit(invite, 'owner_invite.accepted', input.userId, input.requestId),
          ownerTransferredAudit(invite.organizationId, fromUserId, input.userId, 'handover', { actorType: 'USER', actorId: input.userId, requestId: input.requestId }),
        ],
        input.at,
      );
      return { kind: 'accepted', invite: { ...invite }, organization: handedOver, fromUserId };
    },
  };

  /** MUT-834: `handoverRefusal` on the receiver's role and owned count (single-threaded: nothing changes before the write). */
  private handoverRefusalFor(organization: Organization, fromUserId: string | null, toUserId: string, maxOwnedProfiles: number, businessCap: number | null): HandoverRefusal | null {
    const toRole = this.members.get(membershipKey(toUserId, organization.id))?.role ?? null;
    return handoverRefusal({ organization, fromUserId, toUserId, toRole, toOwnedCount: this.ownedCount(toUserId), maxOwnedProfiles, businessCap });
  }

  /** MUT-834: a handover's writes, as the Prisma store's handOverTx (the operator's, an accept's and the purge's). */
  private applyHandOver(input: { organizationId: string; fromUserId: string; toUserId: string; at: Date; keepFrom: boolean; keepInviteId?: string }): Organization {
    const organization = this.orgs.get(input.organizationId)!;
    Object.assign(organization, { ownerUserId: input.toUserId, updatedAt: input.at });
    // MUT-2863: whoever is or was the main owner owns it in their own right.
    for (const id of [input.fromUserId, input.toUserId]) delete this.members.get(membershipKey(id, input.organizationId))?.ownerThroughMalafatAt;
    const key = membershipKey(input.fromUserId, input.organizationId);
    if (input.keepFrom && !this.members.has(key)) this.members.set(key, { userId: input.fromUserId, organizationId: input.organizationId, role: 'OWNER', createdAt: input.at });
    for (const i of this.ownerInvitesOn(input.organizationId)) {
      if (i.kind === 'HANDOVER' && i.status === 'PENDING' && i.id !== input.keepInviteId) Object.assign(i, { status: 'CANCELLED', endedAt: input.at });
    }
    return { ...organization };
  }

  private ownerInvitesOn(organizationId: string): OwnerInviteRecord[] {
    return [...this.ownerInviteMap.values()].filter((i) => i.organizationId === organizationId);
  }

  /**
   * MUT-1098: the grantOwner rules at accept. The invite already holds its seat, so only the owners themselves count: an
   * accept at a full table succeeds, and where a table is over-subscribed (an operator grant beside live invites) the
   * first accept takes the last seat and the next is refused.
   */
  private ownerSeatRefusal(invite: OwnerInviteRecord, userId: string): Exclude<AcceptOwnerInviteResult, { kind: 'accepted' | 'already_accepted' | 'unusable' | 'email_mismatch' }> | null {
    const organization = this.orgs.get(invite.organizationId);
    if (!organization) return { kind: 'not_co_ownable' };
    const members = [...this.members.values()].filter((m) => m.organizationId === invite.organizationId);
    const member = this.members.get(membershipKey(userId, invite.organizationId)) ?? null;
    const role = member?.role ?? null;
    // MUT-2863: an owner through Malafat may accept: from then on they own it in their own right.
    if (ownsThroughMalafat(member) && profileOwnerOf(organization) !== userId) return null;
    if (role === 'OWNER' || profileOwnerOf(organization) === userId) return { kind: 'already_owner' };
    return grantOwnerRefusal(organization, role, ownerIdsOf(organization, members).length, OWNERS_CEILING);
  }

  /** MUT-1098: the writes of an accept (refusals already checked): membership, invite, the accountant grant it ends, audits. */
  private acceptOwnerInvite(invite: OwnerInviteRecord, userId: string, at: Date, requestId: string | null): { membership: MembershipRecord; endedAccountantGrantId: string | null } {
    this.startAccess(userId, invite.organizationId, at);
    // A row here is an owner's through Malafat (ownerSeatRefusal refuses every other): accepting only takes the mark off.
    const membership: MembershipRecord = this.members.get(membershipKey(userId, invite.organizationId)) ?? { userId, organizationId: invite.organizationId, role: 'OWNER', createdAt: at };
    delete membership.ownerThroughMalafatAt;
    this.members.set(membershipKey(userId, invite.organizationId), membership);
    Object.assign(invite, { status: 'ACCEPTED', acceptedUserId: userId, endedAt: at });
    const grant = [...this.accountantGrantMap.values()].find((g) => g.status === 'ACTIVE' && g.accountantUserId === userId && g.organizationId === invite.organizationId) ?? null;
    if (grant) Object.assign(grant, { status: 'LEFT', revokedAt: at });
    this.pushEvents(
      [
        ownerGrantedViaInviteAudit(invite.organizationId, userId, invite.id, requestId),
        ownerInviteAudit(invite, 'owner_invite.accepted', userId, requestId),
        ...(grant ? [accountantLeftAsOwnerAudit(invite.organizationId, grant.id, userId, requestId)] : []),
      ],
      at,
    );
    return { membership: { ...membership }, endedAccountantGrantId: grant?.id ?? null };
  }

  /**
   * MUT-763: an approved accountant creates a customer's account. Every check runs before the first write (the in-memory
   * stand-in for the Postgres transaction), so a refusal or a duplicate leaves nothing behind.
   */
  /** MUT-782 (ADR-343): the chosen VAT period kind per profile, and each profile's announced periods (key: `${organizationId}|${periodKey}`). */
  private readonly vatKinds = new Map<string, VatRhythm>();
  private readonly vatRecords = new Map<string, VatPeriodRecord>();
  /** MUT-603 (ADR-383): `users.prompts`, `organizations.prompts` and `users.reminderPrefs`, outside the snapshot like the passkey prompt. */
  private readonly userPrompts = new Map<string, unknown>();
  private readonly profilePrompts = new Map<string, unknown>();
  private readonly reminderPrefMap = new Map<string, unknown>();
  /** MUT-1002: the daily check-in send log, keyed `${userId}|${localDate}|${channel}`. */
  private readonly checkinSends = new Map<string, DailyCheckinSendRecord & { userId: string }>();

  /** MUT-603: the accountant-or-owner choice the sweep and the desk read; the owner's "Not sure" reads as no choice. */
  private chosenKindOf(organizationId: string): VatPeriodKind | null {
    const rhythm = this.vatKinds.get(organizationId);
    return rhythm && rhythm.setBy !== 'OWNER_UNSURE' ? rhythm.kind : null;
  }

  private vatPerson(userId: string): VatSweepPerson | null {
    const u = this.people.get(userId);
    // Claimed (has a password), active and not closing: the people a reminder may reach.
    if (!u || u.status !== 'ACTIVE' || u.passwordHash === null || u.closure !== null) return null;
    return { userId: u.id, email: u.email, displayName: u.displayName, locale: u.locale, mailPrefs: { ...(u.mailPrefs ?? {}) } };
  }

  private readonly planLimitRows: PlanLimitRow[] = [];
  private readonly planLimitsSeen = new Map<string, Date>();

  private readonly fxDailyRows = new Map<string, FxDailyRateRecord>();

  /** MUT-1060 (ADR-432): the books check's runs, findings and dismissals, reading the ledger maps above. */
  readonly booksCheck = new MemoryBooksCheck({
    expenses: () => this.exps.values(),
    receipts: () => this.expReceipts.values(),
    conversions: () => this.convs.values(),
    vendors: () => this.vendorMap.values(),
    vendorNames: () => this.vendorNames.values(),
    bills: () => this.billMap.values(),
    billPayments: () => this.billPaymentMap.values(),
    billAllocations: () => this.billAllocMap.values(),
    receivables: () => this.recs.values(),
    issuedDocuments: () => this.issuedDocMap.values(),
    customers: () => this.custs.values(),
    assertOpenMonths: (organizationId, dates) => this.assertOpenMonths(organizationId, dates),
    createExpense: (input, at) => this.expenses.create(input, at),
  });

  /** MUT-1093: past ECB rates. */
  readonly fxDaily: FxDailyRateRepository = {
    get: async (date, base, quote) => {
      const row = this.fxDailyRows.get(`${date}|${base}|${quote}`);
      return row ? { ...row } : null;
    },
    put: async (record) => {
      this.fxDailyRows.set(`${record.date}|${record.base}|${record.quote}`, { ...record });
    },
  };

  private readonly representativeRateRows = new Map<string, RepresentativeRateRecord>();

  /** MUT-667 (ADR-544): the Bank of Israel representative rates. */
  readonly representativeRates: RepresentativeRateRepository = {
    latestOnOrBefore: async (currency, date) => {
      let best: RepresentativeRateRecord | null = null;
      for (const row of this.representativeRateRows.values()) if (row.currency === currency && row.publishedOn <= date && (!best || row.publishedOn > best.publishedOn)) best = row;
      return best ? { ...best } : null;
    },
    putMany: async (records) => {
      for (const r of records) if (!this.representativeRateRows.has(`${r.currency}|${r.publishedOn}`)) this.representativeRateRows.set(`${r.currency}|${r.publishedOn}`, { ...r });
    },
  };

  /** MUT-950: plan-limit changes. */
  readonly planLimits: PlanLimitsRepository = {
    rows: async () => this.planLimitRows.map((r) => ({ ...r })),
    apply: async ({ changes, cancel, createdBy, batchId, at }) => {
      for (const row of this.planLimitRows) {
        if (row.cancelledAt === null && row.effectiveFrom.getTime() > at.getTime() && cancel.some((c) => c.plan === row.plan && c.field === row.field)) row.cancelledAt = at;
      }
      const appended = changes.map((c): PlanLimitRow => ({ ...c, id: randomUUID(), createdAt: at, createdBy, batchId, cancelledAt: null }));
      this.planLimitRows.push(...appended);
      return appended.map((r) => ({ ...r }));
    },
    seenAtOf: async (userId) => this.planLimitsSeen.get(userId) ?? null,
    markSeen: async (userId, at) => {
      const seen = this.planLimitsSeen.get(userId);
      if (!seen || seen.getTime() < at.getTime()) this.planLimitsSeen.set(userId, at);
    },
  };

  readonly vatPeriods: VatPeriodRepository = {
    settingOf: async (organizationId) => this.vatKinds.get(organizationId)?.kind ?? null,
    rhythmOf: async (organizationId) => {
      const rhythm = this.vatKinds.get(organizationId);
      return rhythm ? { ...rhythm } : null;
    },
    setOwnerRhythm: async ({ organizationId, kind, setBy, recordsDueDay, at, audit }) => {
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('vat_period_settings.organizationId');
      if (this.vatKinds.get(organizationId)?.setBy === 'ACCOUNTANT') return 'set_by_accountant';
      this.vatKinds.set(organizationId, { kind, setBy, recordsDueDay, updatedAt: at });
      this.pushEvents(audit ?? [], at);
      return 'ok';
    },
    setKind: async ({ organizationId, kind, at, audit }) => {
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('vat_period_settings.organizationId');
      this.vatKinds.set(organizationId, { kind, setBy: 'ACCOUNTANT', recordsDueDay: this.vatKinds.get(organizationId)?.recordsDueDay ?? null, updatedAt: at });
      this.pushEvents(audit ?? [], at);
    },
    sweepTargets: async ({ limit, after }) => {
      const withAccountant = new Set([...this.accountantGrantMap.values()].filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null).map((g) => g.organizationId));
      // MUT-603 (ADR-382): an owner's own rhythm brings the profile in without an accountant.
      for (const [organizationId, rhythm] of this.vatKinds) if (rhythm.setBy === 'OWNER') withAccountant.add(organizationId);
      const out: VatSweepTarget[] = [];
      for (const organizationId of [...withAccountant].filter((id) => this.orgs.has(id) && (after === undefined || id > after)).sort()) {
        if (out.length >= limit) break;
        const owners = [...this.members.values()].filter((m) => m.organizationId === organizationId && m.role === 'OWNER').flatMap((m) => this.vatPerson(m.userId) ?? []);
        const accountants = [...this.accountantGrantMap.values()]
          .filter((g) => g.organizationId === organizationId && g.status === 'ACTIVE' && g.accountantUserId !== null)
          .flatMap((g) => this.vatPerson(g.accountantUserId!) ?? []);
        if (owners.length === 0 || (accountants.length === 0 && this.vatKinds.get(organizationId)?.setBy !== 'OWNER')) continue;
        const org = this.orgs.get(organizationId)!;
        out.push({ organizationId, name: org.name, timezone: org.timezone, country: this.rulesCountryOf(organizationId), dealerType: this.vatDealerTypeOf(organizationId), chosenKind: this.chosenKindOf(organizationId), owners, accountants });
      }
      return out;
    },
    announce: async ({ organizationId, periodKey, at, followUpDueAt, audit }) => {
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('vat_period_records.organizationId');
      const id = `${organizationId}|${periodKey}`;
      if (this.vatRecords.has(id)) return false;
      this.vatRecords.set(id, { organizationId, periodKey, state: 'OPEN', announcedAt: at, followUpDueAt, followUpSentAt: null, doneAt: null, doneByUserId: null, reviewedAt: null, reviewedByUserId: null, note: null, askedCount: 0, missingCount: null });
      this.pushEvents(audit ?? [], at);
      return true;
    },
    recordOf: async (organizationId, periodKey) => {
      const r = this.vatRecords.get(`${organizationId}|${periodKey}`);
      return r ? { ...r } : null;
    },
    confirmedOf: async (organizationIds) => this.vatRecordsIn(organizationIds, 'CONFIRMED'),
    handedOverOf: async (organizationIds) => this.vatRecordsIn(organizationIds, 'CLIENT_DONE'),
    recordsOf: async (organizationId) => [...this.vatRecords.values()].filter((r) => r.organizationId === organizationId).map((r) => ({ ...r })),
    latestOf: async (organizationIds, options) => {
      const wanted = new Set(organizationIds);
      const out = new Map<string, VatPeriodRecord>();
      for (const r of this.vatRecords.values()) {
        if (!wanted.has(r.organizationId) || (options?.yearly && !r.periodKey.endsWith(YEARLY_KEY_END))) continue;
        const seen = out.get(r.organizationId);
        if (!seen || r.announcedAt.getTime() > seen.announcedAt.getTime()) out.set(r.organizationId, { ...r });
      }
      return out;
    },
    viewsOf: async (organizationIds) => {
      const latest = await this.vatPeriods.latestOf(organizationIds);
      const yearly = await this.vatPeriods.latestOf(organizationIds, { yearly: true });
      const out = new Map<string, VatClientView>();
      for (const organizationId of organizationIds) {
        const rhythm = this.vatKinds.get(organizationId);
        out.set(organizationId, withYearlyLatest({ chosenKind: this.chosenKindOf(organizationId), setBy: rhythm?.setBy ?? null, recordsDueDay: rhythm?.recordsDueDay ?? null, dealerType: this.vatDealerTypeOf(organizationId), country: this.rulesCountryOf(organizationId), latest: latest.get(organizationId) ?? null }, yearly.get(organizationId)));
      }
      return out;
    },
    markDone: async ({ organizationId, periodKey, userId, at, audit }) => {
      const r = this.vatRecords.get(`${organizationId}|${periodKey}`);
      if (!r) return 'not_found';
      if (r.state === 'CLIENT_DONE') return 'unchanged';
      if (r.state === 'CONFIRMED') return 'state';
      Object.assign(r, { state: 'CLIENT_DONE', doneAt: at, doneByUserId: userId });
      this.pushEvents(audit ?? [], at);
      return 'done';
    },
    review: async ({ organizationId, periodKey, userId, decision, note, missingCount, at, followUpDueAt, audit }) => {
      const r = this.vatRecords.get(`${organizationId}|${periodKey}`);
      if (!r) return 'not_found';
      if (r.state === 'CONFIRMED') return 'state';
      const asking = decision === 'MORE_NEEDED';
      if (asking && r.askedCount >= VAT_ASKS_PER_PERIOD) return 'limit';
      Object.assign(r, { state: decision, reviewedAt: at, reviewedByUserId: userId, note: asking ? note : null, followUpDueAt: decision === 'CONFIRMED' ? null : followUpDueAt, followUpSentAt: null, ...(asking ? { askedCount: r.askedCount + 1, missingCount: missingCount ?? null } : {}) });
      this.pushEvents(audit ?? [], at);
      return 'ok';
    },
    markFollowUpSent: async (organizationId, periodKey, at) => {
      const r = this.vatRecords.get(`${organizationId}|${periodKey}`);
      if (r) r.followUpSentAt = at;
    },
  };

  private vatRecordsIn(organizationIds: readonly string[], state: VatPeriodRecord['state']): Map<string, VatPeriodRecord[]> {
    const wanted = new Set(organizationIds);
    const out = new Map<string, VatPeriodRecord[]>();
    for (const r of this.vatRecords.values()) if (wanted.has(r.organizationId) && r.state === state) out.set(r.organizationId, [...(out.get(r.organizationId) ?? []), { ...r }]);
    return out;
  }

  /** MUT-1002 (ADR-385). */
  readonly dailyCheckin: DailyCheckinRepository = {
    candidates: async ({ limit, after }) => {
      const on = (prefs: unknown) => {
        const c = prefs && typeof prefs === 'object' ? (prefs as { dailyCheckin?: { push?: unknown; email?: unknown } }).dailyCheckin : undefined;
        return c?.push === true || c?.email === true;
      };
      return [...this.people.values()]
        .filter((u) => (after === undefined || u.id > after) && u.status === 'ACTIVE' && u.passwordHash !== null && u.closure === null && on(this.reminderPrefMap.get(u.id)))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((u) => ({ userId: u.id, email: u.email, locale: u.locale, reminderPrefs: this.reminderPrefMap.get(u.id) ?? null, fallbackTimezone: [...this.orgs.values()].find((o) => o.personalOwnerUserId === u.id)?.timezone ?? 'Asia/Jerusalem' }));
    },
    fallbackTimezoneOf: async (userId) => [...this.orgs.values()].find((o) => o.personalOwnerUserId === userId)?.timezone ?? null,
    loggedBetween: async (userId, from, to) => {
      const inside = (d: Date) => d.getTime() >= from.getTime() && d.getTime() < to.getTime();
      return [...this.exps.values()].some((e) => e.createdByUserId === userId && inside(e.createdAt)) || [...this.inbox.values()].some((e) => e.userId === userId && e.kind === 'EXPENSE' && inside(e.createdAt));
    },
    expenseDaysAtLeast: async (userId, min) => new Set([...this.exps.values()].filter((e) => e.createdByUserId === userId && !e.deletedAt).map((e) => e.occurredOn)).size >= min,
    claimSend: async ({ userId, localDate, channel, at }) => {
      if (!this.people.has(userId)) throw new ForeignKeyViolation('daily_checkin_sends.userId');
      const key = `${userId}|${localDate}|${channel}`;
      if (this.checkinSends.has(key)) return false;
      this.checkinSends.set(key, { userId, localDate, channel, result: 'PENDING', createdAt: at });
      return true;
    },
    finishSend: async ({ userId, localDate, channel, result }) => {
      const row = this.checkinSends.get(`${userId}|${localDate}|${channel}`);
      if (row) row.result = result;
    },
    sendsOf: async (userId) =>
      [...this.checkinSends.values()]
        .filter((r) => r.userId === userId)
        .sort((a, b) => (a.localDate < b.localDate ? 1 : a.localDate > b.localDate ? -1 : a.channel < b.channel ? -1 : 1))
        .map(({ localDate, channel, result, createdAt }) => ({ localDate, channel, result, createdAt })),
  };

  /** MUT-603 (ADR-382, ADR-383). Each method is synchronous inside, so each is one step, like a Prisma transaction. */
  readonly reminders: ReminderRepository = {
    userPromptsOf: async (userId) => (this.people.has(userId) ? (this.userPrompts.get(userId) ?? null) : null),
    profilePromptsOf: async (organizationId) => (this.orgs.has(organizationId) ? (this.profilePrompts.get(organizationId) ?? null) : null),
    takeMarketingAsk: async ({ userId, step, at, change }) => {
      if (!this.people.has(userId)) return null;
      const answer = this.consents.answerNow(userId, MARKETING_EMAIL_ID);
      const taken = takeMarketingAskStep(this.userPrompts.get(userId), answer, step, at);
      if (taken.prompts) this.userPrompts.set(userId, taken.prompts);
      const recorded = taken.record && this.consents.recordChangeNow({ userId, ...change }).changed;
      return { marketingEmail: recorded ? change.choice === 'yes' : answer?.choice === 'yes', counted: taken.counted, recorded, spent: taken.spent };
    },
    answerUserPrompt: async ({ userId, key, policy, answer, at, approach }) => {
      if (!this.people.has(userId)) return null;
      const applied = applyPromptAnswer(this.userPrompts.get(userId), key, policy, answer, at, approach);
      if (applied.kind !== 'ok') return null;
      this.userPrompts.set(userId, applied.stored);
      return applied.state;
    },
    answerProfilePrompt: async ({ organizationId, key, policy, answer, at, audit }) => {
      if (!this.orgs.has(organizationId)) return null;
      const applied = applyPromptAnswer(this.profilePrompts.get(organizationId), key, policy, answer, at);
      if (applied.kind !== 'ok') return null;
      this.profilePrompts.set(organizationId, applied.stored);
      this.pushEvents(audit ?? [], at);
      return applied.state;
    },
    prefsOf: async (userId) => this.reminderPrefMap.get(userId) ?? null,
    updatePrefsRaw: async ({ userId, apply }) => {
      if (!this.people.has(userId)) return null;
      const next = apply(this.reminderPrefMap.get(userId) ?? null);
      this.reminderPrefMap.set(userId, next);
      return next;
    },
    updatePrefs: async ({ userId, patch }) => {
      if (!this.people.has(userId)) return null;
      const next = mergeReminderPrefs(this.reminderPrefMap.get(userId), patch);
      this.reminderPrefMap.set(userId, next);
      return resolveReminderPrefs(next);
    },
    periodCounts: async (organizationId, periods) => {
      const filed = new Set([...this.expReceipts.values()].filter((r) => r.organizationId === organizationId && r.expenseId !== null && r.status === 'READY' && !r.deletedAt).map((r) => r.expenseId!));
      const live = [...this.exps.values()].filter((e) => e.organizationId === organizationId && !e.deletedAt);
      return periods.map(({ startDate, endDate }) => {
        const inside = live.filter((e) => e.occurredOn >= startDate && e.occurredOn <= endDate);
        return { expenses: inside.length, withReceipt: inside.filter((e) => filed.has(e.id)).length, waived: inside.filter((e) => e.receiptWaived && !filed.has(e.id)).length };
      });
    },
    expenseEntryCounts: async (userId, organizationIds, since) => {
      const filed = new Set([...this.expReceipts.values()].filter((r) => r.expenseId !== null && r.status === 'READY' && !r.deletedAt).map((r) => r.expenseId!));
      const mine = [...this.exps.values()].filter((e) => organizationIds.includes(e.organizationId) && !e.deletedAt && e.createdByUserId === userId && e.createdAt >= since);
      return {
        byHand: mine.filter((e) => (e.captureSource ?? 'app') === 'app' && !filed.has(e.id)).length,
        shared: mine.filter((e) => e.captureSource === 'share').length,
      };
    },
    ladderUsage: async (userId, organizationIds) => {
      const orgs = new Set(organizationIds);
      // Only on profiles the person is a member of: someone else's profile is not their use.
      const mine = new Set([...this.members.values()].filter((m) => orgs.has(m.organizationId) && m.userId === userId).map((m) => m.organizationId));
      const PHONE = ['app', 'share', 'widget', 'quick_action', 'siri'];
      const WIDGET = ['widget', 'quick_action', 'siri'];
      const surfaces = [
        ...[...this.exps.values()].filter((e) => orgs.has(e.organizationId) && !e.deletedAt && e.createdByUserId === userId).map((e) => e.captureSource ?? null),
        ...[...this.pays.values()].filter((p) => orgs.has(p.organizationId) && p.origin === 'CAPTURE' && p.createdByUserId === userId).map((p) => p.captureSource),
      ];
      return {
        phoneEntries: surfaces.filter((s) => s !== null && PHONE.includes(s)).length,
        widgetEntries: surfaces.filter((s) => s !== null && WIDGET.includes(s)).length,
        scanReceipts: [...this.expReceipts.values()].filter((r) => orgs.has(r.organizationId) && r.status === 'READY' && !r.deletedAt && r.uploadedByUserId === userId).length,
        portalSessions: [...this.sessionsById.values()].filter((s) => s.userId === userId && s.kind === 'cookie').length,
        accountantGrants: [...this.accountantGrantMap.values()].filter((g) => orgs.has(g.organizationId)).length,
        periodsClosed:
          [...orgs].filter((id) => this.orgs.get(id)?.closedThroughMonth).length +
          [...this.vatRecords.values()].filter((r) => orgs.has(r.organizationId) && (r.state === 'CLIENT_DONE' || r.state === 'CONFIRMED')).length,
        malafatLinks:
          [...this.ints.values()].filter((i) => orgs.has(i.organizationId) && i.provider === 'MALAFAT').length +
          [...this.seats.values()].filter((s) => s.userId === userId && s.provider === 'MALAFAT').length,
        coOwners:
          [...this.members.values()].filter((m) => mine.has(m.organizationId) && m.userId !== userId).length +
          [...this.ownerInviteMap.values()].filter((i) => mine.has(i.organizationId) && i.kind === 'CO_OWNER').length,
        taxAuthorityConnections: [...this.taxConnectionMap.values()].filter((t) => orgs.has(t.organizationId)).length,
        agentGrants: [...this.oauthGrants.values()].filter((g) => g.userId === userId && g.tenantId === null).length,
        issuedDocuments: [...this.issuedDocMap.values()].filter((d) => orgs.has(d.organizationId)).length,
        emailReceipts: [...this.expReceipts.values()].filter((r) => orgs.has(r.organizationId) && r.inboundEmailId && !r.deletedAt).length,
        clients: [...this.custs.values()].filter((c) => orgs.has(c.organizationId) && !isWalkInSalesCustomer(c.organizationId, c.id) && this.walkInCustomers.get(c.organizationId) !== c.id).length,
        payments: [...this.allocs.values()].filter((a) => orgs.has(a.organizationId) && !a.releasedAt && this.pays.get(a.paymentId)?.origin === 'CAPTURE').length,
        bills: [...this.billMap.values()].filter((b) => orgs.has(b.organizationId) && !b.deletedAt).length,
        conversions: [...this.convs.values()].filter((c) => orgs.has(c.organizationId) && !c.deletedAt).length,
      };
    },
    unsortedCount: async (userId) => [...this.inbox.values()].filter((e) => e.userId === userId).length,
    overdueCustomerCount: async (organizationId, today) =>
      new Set([...this.recs.values()].filter((r) => r.organizationId === organizationId && !r.deletedAt && r.status === 'OPEN' && r.dueDate < today).map((r) => r.customerId)).size,
    latestDeviceSessionId: async (userId, at) => {
      const live = [...this.sessionsById.values()].filter((s) => s.userId === userId && s.kind === 'device' && !s.revokedAt && s.idleExpiresAt > at && s.absoluteExpiresAt > at);
      live.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? -1 : 1));
      return live[0]?.id ?? null;
    },
  };

  /** MUT-2864: a password, or a setup link ever redeemed: an operator `--lock` clears the first, never the second. */
  private everClaimed(person: UserRecord): boolean {
    return person.passwordHash !== null || [...this.setupLinks.values()].some((l) => l.userId === person.id && l.usedAt !== null);
  }

  /** MUT-2865: the Prisma store's `reminderCodeTx`, in memory. */
  private reminderCode(person: UserRecord, at: Date): { claimCodeDigest: string; claimCodeAttempts: number } | null {
    if (person.status !== 'ACTIVE' || person.closure) return null;
    const links = [...this.setupLinks.values()].filter((l) => l.userId === person.id).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    if (links.some((l) => !l.mailed && l.usedAt === null && l.cancelledAt === null && l.expiresAt.getTime() > at.getTime())) return null;
    for (const link of links) {
      const held = this.provisionedLinks.get(link.id);
      if (!held?.claimCodeDigest || link.createdAt.getTime() < person.passwordChangedAt.getTime()) continue;
      return held.claimCodeAttempts < CLAIM_CODE_MAX_ATTEMPTS ? { claimCodeDigest: held.claimCodeDigest, claimCodeAttempts: held.claimCodeAttempts } : null;
    }
    return null;
  }

  readonly provision: ProvisionRepository = {
    create: async (input) => {
      const approval = this.provisionApprovals.get(input.accountantUserId);
      const accountant = this.people.get(input.accountantUserId);
      if (!accountant || !approval?.enabled) return { kind: 'not_approved' };
      if ([...this.people.values()].some((u) => u.email === input.email)) return { kind: 'account_exists' };
      this.assertSetupDigestFree(input.setupLink.tokenDigest);
      const slugs = [input.personal.slug, input.profile.slug];
      if (slugs[0] === slugs[1] || [...this.orgs.values()].some((o) => slugs.includes(o.slug))) throw new UniqueViolation('organizations.slug');
      const { user, personalOrganization } = this.insertPerson({
        email: input.email,
        displayName: input.displayName,
        passwordHash: null,
        locale: input.locale,
        personal: input.personal,
        at: input.at,
        status: 'ACTIVE',
        emailVerifiedAt: null,
      });
      const link = this.storeSetupLink(user.id, { tokenDigest: input.setupLink.tokenDigest, purpose: 'SETUP', expiresAt: input.setupLink.expiresAt }, input.at, true);
      this.provisionedLinks.set(link.id, { claimCodeDigest: input.claimCodeDigest, claimCodeAttempts: 0, mailStatus: 'PENDING' });
      this.provisionOrigins.set(user.id, { accountantUserId: input.accountantUserId, provisionedAt: input.at });
      const owned = await this.organizations.createOwned(
        user.id,
        { ...input.profile, profileType: 'BUSINESS', at: input.at },
        Number.MAX_SAFE_INTEGER,
        { actorId: input.accountantUserId, requestId: null },
      );
      if (owned.kind !== 'created') throw new Error('provision: the owned profile was not created');
      const grant: AccountantGrantRecord = {
        id: randomUUID(),
        organizationId: owned.organization.id,
        inviteEmail: accountant.email,
        locale: input.locale,
        invitedByUserId: null,
        accountantUserId: input.accountantUserId,
        officeOrganizationId: this.accountantOfficeIdOf(input.accountantUserId),
        status: 'ACTIVE',
        tokenDigest: null,
        inviteExpiresAt: input.at,
        acceptedAt: input.at,
        revokedAt: null,
        dismissedAt: null,
        lastViewedAt: null,
        contactPhone: null,
        canWrite: true,
        origin: 'OWNER_INVITE',
        teamInviteId: null,
        teamInviteExpiresAt: null,
        teamInviteUid: null,
        createdAt: input.at,
      };
      this.accountantGrantMap.set(grant.id, grant);
      // MUT-1352 (ADR-469): the trial the accountant gives, with the account.
      if (input.trialGrant) {
        const t = input.trialGrant;
        this.grants.set(t.id, { id: t.id, userId: user.id, organizationId: null, tier: t.tier, reason: t.reason, expiresAt: t.expiresAt, grantedBy: 'accountant', createdAt: input.at, revokedAt: null, cohort: t.cohort, referredByUserId: t.referredByUserId, givenByUserId: input.accountantUserId, documentsPerMonth: null });
      }
      // MUT-580 (D-1): the customer's referral to this accountant, with the account.
      if (input.referral) this.partners.recordNow(user.id, input.referral, input.at);
      if (input.consentChange) this.consents.recordChangeNow({ userId: user.id, ...input.consentChange });
      this.pushEvents(input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id, organizationId: owned.organization.id, grant: { ...grant } }), input.at);
      return { kind: 'created', user, personalOrganization, organization: owned.organization, grant: { ...grant } };
    },
    setApproval: async ({ userId, enabled, createLimitPerDay, lookupLimitPerDay, at, audit }) => {
      const person = this.people.get(userId);
      if (!person) return null;
      this.provisionApprovals.set(userId, { enabled, createLimitPerDay, lookupLimitPerDay });
      // MUT-787: the accountant role follows the approval.
      person.accountantAt = enabled ? at : null;
      person.updatedAt = at;
      for (const event of audit ?? []) await this.audit.append(event);
      return { enabled, createLimitPerDay, lookupLimitPerDay };
    },
    approvalOf: async (userId) => {
      if (!this.people.has(userId)) return null;
      return { ...(this.provisionApprovals.get(userId) ?? { enabled: false, createLimitPerDay: null, lookupLimitPerDay: null }) };
    },
    originOf: async (userId) => {
      const origin = this.provisionOrigins.get(userId);
      return origin ? { ...origin } : null;
    },
    setupLinkOf: async (userId) => {
      const newest = [...this.setupLinks.values()].filter((l) => l.userId === userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      if (!newest) return null;
      const extra = this.provisionedLinks.get(newest.id);
      return { tokenDigest: newest.tokenDigest, purpose: newest.purpose, claimCodeDigest: extra?.claimCodeDigest ?? null, claimCodeAttempts: extra?.claimCodeAttempts ?? 0, mailStatus: extra?.mailStatus ?? null, expiresAt: newest.expiresAt };
    },
    countCreatedSince: async (accountantUserId, since) =>
      [...this.provisionOrigins.values()].filter((o) => o.accountantUserId === accountantUserId && o.provisionedAt.getTime() >= since.getTime()).length,
    countLookupsSince: async (accountantUserId, since) =>
      this.events.filter((e) => e.actorId === accountantUserId && e.action === 'accountant.customer_lookup_existing' && e.createdAt.getTime() >= since.getTime()).length,
    listUnclaimed: async ({ limit }) =>
      [...this.provisionOrigins.entries()]
        .flatMap(([userId, origin]) => {
          const person = this.people.get(userId);
          return person && !this.everClaimed(person) ? [{ userId, email: person.email, displayName: person.displayName, accountantUserId: origin.accountantUserId, provisionedAt: origin.provisionedAt }] : [];
        })
        .sort((a, b) => b.provisionedAt.getTime() - a.provisionedAt.getTime())
        .slice(0, limit),
    reissue: async (input) => {
      const person = this.people.get(input.customerUserId);
      const origin = this.provisionOrigins.get(input.customerUserId);
      if (!person || !origin || origin.accountantUserId !== input.accountantUserId) return { kind: 'not_found' };
      const grant = this.provisionGrantOf(input.customerUserId, input.accountantUserId);
      const organization = grant ? this.orgs.get(grant.organizationId) : undefined;
      if (!grant || !organization) return { kind: 'not_found' };
      if (this.everClaimed(person)) return { kind: 'claimed' };
      const email = input.email ?? person.email;
      if (email !== person.email && [...this.people.values()].some((u) => u.email === email)) return { kind: 'email_taken' };
      const code = input.claimCodeDigestFor ? { claimCodeDigest: input.claimCodeDigestFor(email), claimCodeAttempts: 0 } : this.reminderCode(person, input.at);
      if (!code) return { kind: 'held' };
      this.assertSetupDigestFree(input.setupLink.tokenDigest);
      const previousEmail = person.email;
      if (email !== person.email) Object.assign(person, { email, emailVerifiedAt: null, updatedAt: input.at });
      this.cancelOpenSetupLinks(person.id, input.at);
      const link = this.storeSetupLink(person.id, { tokenDigest: input.setupLink.tokenDigest, purpose: 'SETUP', expiresAt: input.setupLink.expiresAt }, input.at, true);
      this.provisionedLinks.set(link.id, { ...code, mailStatus: 'PENDING' });
      this.pushEvents(input.auditFor({ organizationId: organization.id, grant: { ...grant }, previousEmail }), input.at);
      return { kind: 'issued', email, previousEmail, displayName: person.displayName, locale: person.locale, organization: { ...organization } };
    },
    recordConsent: async ({ accountantUserId, customerUserId, change }) => {
      const person = this.people.get(customerUserId);
      if (!person || this.provisionOrigins.get(customerUserId)?.accountantUserId !== accountantUserId || !this.provisionGrantOf(customerUserId, accountantUserId)) return { kind: 'not_found' };
      if (this.everClaimed(person)) return { kind: 'claimed' };
      const { answer, changed } = this.consents.recordChangeNow({ userId: customerUserId, ...change });
      return { kind: 'recorded', marketingEmail: deskMarketingEmail(answer, false), changed };
    },
    failClaimCode: async (tokenDigest) => {
      const link = [...this.setupLinks.values()].find((l) => l.tokenDigest === tokenDigest);
      const extra = link ? this.provisionedLinks.get(link.id) : undefined;
      if (!extra || extra.claimCodeDigest === null || extra.claimCodeAttempts >= CLAIM_CODE_MAX_ATTEMPTS) return null;
      extra.claimCodeAttempts += 1;
      return extra.claimCodeAttempts;
    },
    claimOf: async (tokenDigest) => {
      const link = [...this.setupLinks.values()].find((l) => l.tokenDigest === tokenDigest);
      if (!link) return null;
      const extra = this.provisionedLinks.get(link.id);
      return { tokenDigest, purpose: link.purpose, claimCodeDigest: extra?.claimCodeDigest ?? null, claimCodeAttempts: extra?.claimCodeAttempts ?? 0, mailStatus: extra?.mailStatus ?? null, expiresAt: link.expiresAt };
    },
    setMailStatus: async (tokenDigest, status) => {
      const link = [...this.setupLinks.values()].find((l) => l.tokenDigest === tokenDigest);
      const extra = link ? this.provisionedLinks.get(link.id) : undefined;
      if (extra) extra.mailStatus = status;
    },
    countReissuesSince: async (userId, since) => {
      const createdAt = this.provisionOrigins.get(userId)?.provisionedAt.getTime() ?? -Infinity;
      return [...this.setupLinks.values()].filter((l) => l.userId === userId && l.createdAt.getTime() >= since.getTime() && l.createdAt.getTime() > createdAt).length;
    },
    sweepRows: async ({ limit, after }) =>
      [...this.provisionOrigins.entries()]
        .flatMap(([userId, origin]) => {
          const person = this.people.get(userId);
          return person && !this.everClaimed(person) && !person.closure
            ? [{ userId, email: person.email, displayName: person.displayName, locale: person.locale, accountantUserId: origin.accountantUserId, provisionedAt: origin.provisionedAt }]
            : [];
        })
        .sort((a, b) => a.provisionedAt.getTime() - b.provisionedAt.getTime() || a.userId.localeCompare(b.userId))
        .filter((r) => !after || r.provisionedAt.getTime() > after.provisionedAt.getTime() || (r.provisionedAt.getTime() === after.provisionedAt.getTime() && r.userId > after.userId))
        .slice(0, limit),
    remindedStages: async (userIds) => {
      const out = new Map<string, number[]>();
      for (const e of this.events) {
        if (e.action !== 'accountant.customer_reminded' || !e.entityId || !userIds.includes(e.entityId)) continue;
        const day = (e.metadata as { day?: unknown }).day;
        if (typeof day === 'number') out.set(e.entityId, [...(out.get(e.entityId) ?? []), day]);
      }
      return out;
    },
    expireUnclaimed: async ({ userId, provisionedBefore, at, audit }) => {
      const person = this.people.get(userId);
      const origin = this.provisionOrigins.get(userId);
      if (!person || !origin || this.everClaimed(person) || person.closure || origin.provisionedAt.getTime() > provisionedBefore.getTime()) return false;
      person.closure = { requestedAt: origin.provisionedAt, deleteAfter: at, endedSubscriptionIds: [], purgeStartedAt: null, purgeLastTriedAt: null };
      person.updatedAt = at;
      this.cancelOpenSetupLinks(userId, at);
      this.pushEvents(audit, at);
      return true;
    },
    unclaimedCustomerOf: async (accountantUserId, customerUserId) => {
      const person = this.people.get(customerUserId);
      const origin = this.provisionOrigins.get(customerUserId);
      return person && origin?.accountantUserId === accountantUserId && !this.everClaimed(person) ? { ...person } : null;
    },
    customersOf: async (accountantUserId, { limit, before }) =>
      [...this.provisionOrigins.entries()]
        .filter(([, origin]) => origin.accountantUserId === accountantUserId && (!before || origin.provisionedAt.getTime() < before.getTime()))
        .sort(([, a], [, b]) => b.provisionedAt.getTime() - a.provisionedAt.getTime())
        .slice(0, limit)
        .flatMap(([userId, origin]) => {
          const person = this.people.get(userId);
          if (!person) return [];
          const grant = this.provisionGrantOf(userId, accountantUserId);
          const organization = grant ? this.orgs.get(grant.organizationId) : undefined;
          const newest = [...this.setupLinks.values()].filter((l) => l.userId === userId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
          const extra = newest ? this.provisionedLinks.get(newest.id) : undefined;
          return [
            {
              userId,
              email: person.email,
              displayName: person.displayName,
              locale: person.locale,
              provisionedAt: origin.provisionedAt,
              claimed: this.everClaimed(person),
              marketingEmail: deskMarketingEmail(this.consents.answerNow(userId, MARKETING_EMAIL_ID), this.everClaimed(person)),
              profile: organization ? { id: organization.id, name: organization.name } : null,
              link: newest
                ? {
                    tokenDigest: newest.tokenDigest,
                    purpose: newest.purpose,
                    claimCodeDigest: extra?.claimCodeDigest ?? null,
                    claimCodeAttempts: extra?.claimCodeAttempts ?? 0,
                    mailStatus: extra?.mailStatus ?? null,
                    expiresAt: newest.expiresAt,
                    usedAt: newest.usedAt,
                    cancelledAt: newest.cancelledAt,
                    createdAt: newest.createdAt,
                  }
                : null,
            },
          ];
        }),
  };

  /** MUT-765: the grant an accountant got when he created this customer: his, on a profile the customer owns. */
  private provisionGrantOf(customerUserId: string, accountantUserId: string): AccountantGrantRecord | undefined {
    return [...this.accountantGrantMap.values()].find((g) => g.accountantUserId === accountantUserId && g.status === 'ACTIVE' && this.orgs.get(g.organizationId)?.ownerUserId === customerUserId);
  }

  /** MUT-559: a PENDING grant with this digest, unexpired at `at`; what accept and signup may claim. */
  /**
   * MUT-565 (ADR-251): a grant that takes one of the accountant's places: ACTIVE, and its profile's owner isn't closing
   * their account (that client shows as ended and can't be opened). The Prisma store's LIVE_CLIENT_GRANT, in memory.
   */
  private isLiveClientGrant(grant: AccountantGrantRecord, accountantUserId: string): boolean {
    if (grant.status !== 'ACTIVE' || grant.accountantUserId !== accountantUserId) return false;
    const organization = this.orgs.get(grant.organizationId);
    const ownerId = organization ? (organization.ownerUserId ?? organization.personalOwnerUserId) : null;
    return !(ownerId && this.people.get(ownerId)?.closure);
  }

  private claimableGrant(tokenDigest: string, at: Date): AccountantGrantRecord | null {
    const grant = [...this.accountantGrantMap.values()].find((g) => g.tokenDigest === tokenDigest);
    return grant && grant.status === 'PENDING' && grant.inviteExpiresAt > at ? grant : null;
  }

  private hasActiveGrant(accountantUserId: string, organizationId: string): boolean {
    return [...this.accountantGrantMap.values()].some((g) => g.status === 'ACTIVE' && g.accountantUserId === accountantUserId && g.organizationId === organizationId);
  }

  /**
   * MUT-568 (ADR-260): the issuing core. `issue` checks everything before it writes anything, so a refusal leaves no
   * trace and takes no number (the Prisma store gets the same by rolling its transaction back).
   */
  private setupRow(organizationId: string): IssuingSetupRecord {
    let r = this.issuingSetupMap.get(organizationId);
    if (!r) {
      r = { organizationId, logoId: null, signatureId: null, stampId: null, numberingAnsweredAt: null, introSeenAt: null, defaultsSavedAt: null };
      this.issuingSetupMap.set(organizationId, r);
    }
    return r;
  }

  /** MUT-1406 (ADR-474 d2): VAT periods read the tax identity's business type first, the issuer's dealer type after. */
  private vatDealerTypeOf(organizationId: string): DealerType | null {
    const type = this.taxIdentities.businessTypeOf(organizationId);
    return type ? dealerTypeOf(type) : (this.issuerMap.get(organizationId)?.dealerType ?? null);
  }

  /** MUT-1963: a profile's latest issued document (read only): when, and the issuer snapshot it printed. */
  private latestIssuedOf(organizationId: string): { issuedAt: Date; printed: JsonObject } | null {
    let latest: IssuedDocumentRecord | null = null;
    for (const d of this.issuedDocMap.values()) if (d.organizationId === organizationId && (!latest || d.issuedAt > latest.issuedAt)) latest = d;
    return latest ? { issuedAt: latest.issuedAt, printed: latest.issuer } : null;
  }

  /** MUT-1962 (ADR-554): the owners' copy onto the issuer details, as Postgres' `applyIssuerCopy` (version + 1 on a change). */
  private applyIssuerCopy(organizationId: string, copy: IssuerIdentityCopy, at: Date): void {
    const issuer = this.issuerMap.get(organizationId);
    const changed = copyChanges(issuer ?? null, copy);
    if (!issuer || changed.length === 0) return;
    for (const f of changed) Object.assign(issuer, { [f]: copy[f] });
    Object.assign(issuer, { version: issuer.version + 1, updatedAt: at });
  }

  /** MUT-1406 (ADR-474 d2): issuer details were saved; a business profile's tax identity takes their name and type. */
  private syncTaxIdentity(organizationId: string, issuer: IssuerDetailsRecord, countryBefore: string | null, at: Date): void {
    const org = this.orgs.get(organizationId);
    if (!org || org.personalOwnerUserId !== null || org.profileType === 'PERSONAL') return;
    const told = this.taxIdentities.syncFromIssuer(organizationId, issuer, at);
    // MUT-2438: while no country is confirmed, partner apps read the issuer details'.
    if (!told && this.rulesCountryOf(organizationId) !== countryBefore) this.partnerEventRows.changed(organizationId, at);
  }

  readonly issuing: IssuingRepository = {
    identityRows: async (after, limit) => {
      const ids = [...this.issuerMap.keys()].filter((id) => after === null || id > after).sort();
      const out: IssuerIdentityRow[] = [];
      for (const organizationId of ids.slice(0, limit)) {
        const org = this.orgs.get(organizationId);
        const issuer = this.issuerMap.get(organizationId)!;
        const business = !!org && org.personalOwnerUserId === null && org.profileType !== 'PERSONAL';
        out.push({ organizationId, business, issuer: { legalName: issuer.legalName, dealerType: issuer.dealerType, vatId: issuer.vatId, address: issuer.address, city: issuer.city, country: issuer.country, updatedAt: issuer.updatedAt }, identity: await this.taxIdentities.get(organizationId), address: { addressLine1: org?.addressLine1 ?? null, city: org?.city ?? null, postalCode: org?.postalCode ?? null, addressCountry: org?.addressCountry ?? null }, latest: this.latestIssuedOf(organizationId) });
      }
      return out;
    },
    reconcileIdentity: async (organizationId, write, at) => {
      if (write.identity) {
        const current = await this.taxIdentities.get(organizationId);
        if ((current?.version ?? null) !== write.identity.expectedVersion) return 'stale';
        const result = await this.taxIdentities.put(organizationId, { ...write.identity.values, ...(write.identity.sealed ? { sealed: write.identity.sealed } : {}), fieldChanges: current?.fieldChanges ?? {}, answered: null }, write.identity.expectedVersion, at, write.copy);
        if (result.kind !== 'created' && result.kind !== 'updated') return 'stale';
      }
      const org = this.orgs.get(organizationId);
      if (write.address && org) Object.assign(org, write.address, { version: org.version + 1 });
      this.applyIssuerCopy(organizationId, write.copy, at);
      // MUT-1970 (ADR-557): an address-only write (the identity's put above already counted the change).
      if (write.address && !write.identity) this.partnerEventRows.changed(organizationId, at);
      return 'applied';
    },
    rulesFactsOf: async (organizationIds) =>
      new Map(
        organizationIds.flatMap((id) => {
          const org = this.orgs.get(id);
          return org ? [[id, { country: this.rulesCountryOf(id), confirmed: Boolean(this.billingDetailsRows.get(id)?.confirmedAt && this.billingDetailsRows.get(id)?.country), timezone: org.timezone, defaultCurrency: org.defaultCurrency }] as const] : [];
        }),
      ),
    getIssuer: async (organizationId) => {
      const r = this.issuerMap.get(organizationId);
      return r ? { ...r } : null;
    },
    putIssuer: async (organizationId, input, expectedVersion, at) => {
      const existing = this.issuerMap.get(organizationId);
      if (expectedVersion === null) {
        if (existing) return { kind: 'stale', record: { ...existing } };
        const record: IssuerDetailsRecord = { organizationId, ...input, ...firstContacts(input, this.heldContactsMap.get(organizationId) ?? NO_CONTACTS), ...firstLetterhead(input, this.heldLetterheadMap.get(organizationId) ?? NO_LETTERHEAD), version: 1, createdAt: at, updatedAt: at };
        this.heldContactsMap.delete(organizationId);
        this.heldLetterheadMap.delete(organizationId);
        const countryBefore = this.rulesCountryOf(organizationId);
        this.issuerMap.set(organizationId, record);
        this.syncTaxIdentity(organizationId, record, countryBefore, at);
        return { kind: 'created', record: { ...record } };
      }
      if (!existing) return { kind: 'not_found' };
      if (existing.version !== expectedVersion) return { kind: 'stale', record: { ...existing } };
      const countryBefore = this.rulesCountryOf(organizationId);
      Object.assign(existing, input, { version: existing.version + 1, updatedAt: at });
      this.syncTaxIdentity(organizationId, existing, countryBefore, at);
      return { kind: 'updated', record: { ...existing } };
    },
    getHeldContacts: async (organizationId) => ({ ...(this.heldContactsMap.get(organizationId) ?? NO_CONTACTS) }),
    holdContacts: async (organizationId, patch, at) => {
      const issuer = this.issuerMap.get(organizationId);
      if (issuer) return { kind: 'issuer_exists', version: issuer.version };
      const { contacts, changed } = patchContacts(this.heldContactsMap.get(organizationId) ?? NO_CONTACTS, patch);
      if (changed.length > 0) {
        this.heldContactsMap.set(organizationId, contacts);
        this.partnerEventRows.changed(organizationId, at);
      }
      return { kind: 'held', contacts: { ...contacts }, changed };
    },
    getHeldLetterhead: async (organizationId) => ({ ...(this.heldLetterheadMap.get(organizationId) ?? NO_LETTERHEAD) }),
    holdLetterhead: async (organizationId, letterhead) => {
      if (this.issuerMap.has(organizationId)) return 'issuer_exists';
      this.heldLetterheadMap.set(organizationId, { ...letterhead });
      return 'held';
    },
    getSetup: async (organizationId) => {
      const r = this.issuingSetupMap.get(organizationId);
      return r ? { ...r } : null;
    },
    logoOrganizationIds: async (organizationIds) => new Set(organizationIds.filter((id) => !!this.issuingSetupMap.get(id)?.logoId)),
    offerSendOrganizationIds: async (organizationIds) => new Set(organizationIds.filter((id) => this.issuerMap.get(id)?.offerSendAfterIssue === true)),
    documentTypeSwitches: async (organizationId) => (this.issuerMap.has(organizationId) ? { ...(this.documentTypeSwitchMap.get(organizationId) ?? {}) } : null),
    setDocumentTypeSwitches: async (organizationId, changes, at) => {
      const issuer = this.issuerMap.get(organizationId);
      if (!issuer) return null;
      const next = withSwitches(this.documentTypeSwitchMap.get(organizationId) ?? {}, changes);
      this.documentTypeSwitchMap.set(organizationId, next);
      issuer.updatedAt = at;
      return { ...next };
    },
    learnedSignals: async (organizationId) => {
      const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
      return { documents: docs.length, goodsLines: docs.some((d) => d.lines.some((l) => l.kind === 'GOODS')), deliveryNotes: docs.some((d) => d.docType === 'DELIVERY_NOTE') };
    },
    cancellationsOf: async (organizationId, documentIds) => {
      const out = new Map<string, IssuedDocumentCancellationRecord>();
      for (const id of documentIds) {
        const c = this.issuedCancellations.get(id);
        if (c && c.organizationId === organizationId) out.set(id, { ...c });
      }
      return out;
    },
    noteMarksOf: async (organizationId, documentIds) => new Set(documentIds.filter((id) => this.noteMarks.get(id)?.organizationId === organizationId)),
    setNoteNotForInvoice: async (organizationId, documentId, value, userId, at): Promise<NoteMarkResult> => {
      const note = this.issuedDocMap.get(documentId);
      if (!note || note.organizationId !== organizationId || note.docType !== 'DELIVERY_NOTE') return { kind: 'not_found' };
      if (!value) return { kind: 'done', changed: this.noteMarks.delete(documentId) };
      if (this.issuedCancellations.has(documentId)) return { kind: 'cancelled' };
      if (this.invoicesOfNote(note).some(isLiveNoteInvoice)) return { kind: 'invoiced' };
      if (this.noteMarks.has(documentId)) return { kind: 'done', changed: false };
      this.noteMarks.set(documentId, { organizationId, markedByUserId: userId, markedAt: at });
      return { kind: 'done', changed: true };
    },
    markSetup: async (organizationId, mark, at) => {
      const r = this.setupRow(organizationId);
      r[mark] ??= at;
      return { ...r };
    },
    addLogo: async (organizationId, logo, at) => {
      const record: IssuerLogoRecord = { id: randomUUID(), organizationId, ...logo, bytes: new Uint8Array(logo.bytes), createdAt: at };
      this.issuerLogoMap.set(record.id, record);
      this.setupRow(organizationId).logoId = record.id;
      return { ...record };
    },
    clearLogo: async (organizationId) => {
      const r = this.issuingSetupMap.get(organizationId);
      if (r) r.logoId = null;
    },
    getLogo: async (organizationId, logoId) => {
      const r = this.issuerLogoMap.get(logoId);
      return r && r.organizationId === organizationId ? { ...r } : null;
    },
    addSignImage: async (organizationId, kind, image, at) => {
      const record: IssuerSignImageRecord = { id: randomUUID(), organizationId, kind, ...image, bytes: new Uint8Array(image.bytes), createdAt: at };
      this.issuerSignImageMap.set(record.id, record);
      this.setupRow(organizationId)[SIGN_IMAGE_SLOT[kind]] = record.id;
      return { ...record };
    },
    clearSignImage: async (organizationId, kind) => {
      const r = this.issuingSetupMap.get(organizationId);
      if (r) r[SIGN_IMAGE_SLOT[kind]] = null;
    },
    getSignImage: async (organizationId, kind, id) => {
      const r = this.issuerSignImageMap.get(id);
      return r && r.organizationId === organizationId && r.kind === kind ? { ...r } : null;
    },
    getTaxConnection: async (organizationId) => {
      const r = this.taxConnectionMap.get(organizationId);
      return r ? { ...r } : null;
    },
    putTaxConnection: async (record) => {
      const next = { ...record, version: (this.taxConnectionMap.get(record.organizationId)?.version ?? 0) + 1 };
      this.taxConnectionMap.set(record.organizationId, next);
      return { ...next };
    },
    deleteTaxConnection: async (organizationId) => this.taxConnectionMap.delete(organizationId),
    taxConnectionsEndingBetween: async (from, to) =>
      [...this.taxConnectionMap.values()]
        .filter((r) => r.refreshExpiresAt !== null && r.refreshExpiresAt >= from && r.refreshExpiresAt < to)
        .sort((a, b) => a.refreshExpiresAt!.getTime() - b.refreshExpiresAt!.getTime())
        .map((r) => ({ ...r })),
    withTaxConnectionLock: async (organizationId, fn) => {
      // One caller at a time per profile, as the Prisma store's row lock.
      const before = this.taxConnectionLocks.get(organizationId) ?? Promise.resolve();
      const run = before.then(async () => {
        const current = this.taxConnectionMap.get(organizationId);
        const { update, result } = await fn(current ? { ...current } : null);
        if (update && current) this.taxConnectionMap.set(organizationId, { ...update, version: current.version + 1 });
        return result;
      });
      this.taxConnectionLocks.set(organizationId, run.catch(() => undefined));
      return run;
    },
    addUniformFileTransmission: async (record) => {
      this.uniformFileTransmissionMap.set(record.id, { ...record });
      return { ...record };
    },
    listUniformFileTransmissions: async (organizationId, limit) =>
      [...this.uniformFileTransmissionMap.values()]
        .filter((r) => r.organizationId === organizationId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
        .map((r) => ({ ...r })),
    getUniformFileTransmission: async (organizationId, id) => {
      const r = this.uniformFileTransmissionMap.get(id);
      return r && r.organizationId === organizationId ? { ...r } : null;
    },
    updateUniformFileTransmission: async (organizationId, id, patch) => {
      const r = this.uniformFileTransmissionMap.get(id);
      if (!r || r.organizationId !== organizationId) return null;
      const next = { ...r, ...patch };
      this.uniformFileTransmissionMap.set(id, next);
      return { ...next };
    },
    counters: async (organizationId) =>
      [...this.issuedCounterMap.values()].filter((c) => c.organizationId === organizationId).sort((a, b) => (a.docType < b.docType ? -1 : 1)).map((c) => ({ ...c })),
    setStartingNumber: async (organizationId, docType, start) => {
      if ([...this.issuedDocMap.values()].some((d) => d.organizationId === organizationId && d.docType === docType)) return { kind: 'has_documents' };
      const counter: IssuedDocumentCounterRecord = { organizationId, docType, start, next: start };
      this.issuedCounterMap.set(`${organizationId}:${docType}`, counter);
      return { kind: 'set', counter: { ...counter } };
    },
    issue: async (input, at) => {
      // MUT-572 (ADR-264): every check first, then the number is known and the Tax Authority asked, then the write.
      if (input.allocate) {
        const refusal = this.issueRefusal(input);
        if (refusal) return refusal;
        const counter = this.issuedCounterMap.get(`${input.organizationId}:${input.docType}`);
        const outcome = await input.allocate(counter?.next ?? 1);
        if (outcome.kind !== 'allocated') return { kind: 'allocation_failed', outcome };
        const allocated: IssueDocumentInput = { ...input, allocationNumber: outcome.number, allocationSource: outcome.source };
        delete allocated.allocate;
        return this.issueNow(allocated, at);
      }
      return this.issueNow(input, at);
    },
    clearances: async (organizationId, documentId) => (this.issuedClearances.get(documentId) ?? []).filter((c) => c.organizationId === organizationId).map((c) => ({ ...c })),
    issuedByKey: async (organizationId, requestKey) => {
      const d = [...this.issuedDocMap.values()].find((x) => x.organizationId === organizationId && x.requestKey === requestKey);
      return d ? cloneIssued(d) : null;
    },
    allocationGrant: async (organizationId, requestKey) => {
      const g = this.allocationGrants.get(`${organizationId}:${requestKey}`);
      return g ? { ...g } : null;
    },
    saveAllocationGrant: async (grant, at) => {
      const key = `${grant.organizationId}:${grant.requestKey}`;
      const kept = this.allocationGrants.get(key) ?? { ...grant, id: randomUUID(), createdAt: at };
      this.allocationGrants.set(key, kept);
      return { ...kept };
    },
    saveAllocationHold: async (hold, at) => {
      const key = `${hold.organizationId}:${hold.requestKey}`;
      const kept = this.allocationHolds.get(key) ?? { ...hold, entry: hold.entry ? { ...hold.entry } : null, id: randomUUID(), status: 'HELD' as const, decidedByUserId: null, decidedVia: null, decidedAt: null, createdAt: at };
      this.allocationHolds.set(key, kept);
      return { ...kept };
    },
    allocationHold: async (organizationId, requestKey) => {
      const h = this.allocationHolds.get(`${organizationId}:${requestKey}`);
      return h ? { ...h } : null;
    },
    allocationHolds: async (organizationId, statuses, limit) =>
      [...this.allocationHolds.values()]
        .filter((h) => h.organizationId === organizationId && statuses.includes(h.status))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((h) => ({ ...h })),
    allocationHoldsAcross: async (organizationIds, statuses, limit) =>
      [...this.allocationHolds.values()]
        .filter((h) => organizationIds.includes(h.organizationId) && statuses.includes(h.status))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((h) => ({ ...h })),
    openHoldsForEntries: async (organizationId, entryIds) =>
      [...this.allocationHolds.values()]
        .filter((h) => h.organizationId === organizationId && h.entry !== null && entryIds.includes(h.entry.id) && OPEN_ALLOCATION_HOLD_STATUSES.includes(h.status))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .map((h) => ({ ...h })),
    decideAllocationHold: async ({ organizationId, requestKey, from, to, decision, at }) => {
      const key = `${organizationId}:${requestKey}`;
      const h = this.allocationHolds.get(key);
      if (!h || !from.includes(h.status)) return null;
      const next = { ...h, status: to, ...(decision ? { decidedByUserId: decision.byUserId, decidedVia: decision.via, decidedAt: at } : {}) };
      this.allocationHolds.set(key, next);
      return { ...next };
    },
    orphanedAllocationGrants: async (before, limit) =>
      [...this.allocationGrants.values()]
        .filter((g) => g.createdAt < before && ![...this.issuedDocMap.values()].some((d) => d.organizationId === g.organizationId && d.requestKey === g.requestKey))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((g) => ({ ...g })),
    getById: async (organizationId, id) => {
      const d = this.issuedDocMap.get(id);
      return d && d.organizationId === organizationId ? cloneIssued(d) : null;
    },
    lastOrderRef: async (organizationId, customerId) =>
      [...this.issuedDocMap.values()]
        .filter((d) => d.organizationId === organizationId && d.customerId === customerId && d.docType !== 'CREDIT_NOTE' && Boolean(d.customerOrderRef))
        .sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime() || (a.id < b.id ? 1 : -1))[0]?.customerOrderRef ?? null,
    dueHistory: async (organizationId, customerId, limit) =>
      [...this.issuedDocMap.values()]
        .filter((d) => d.organizationId === organizationId && (d.docType === 'TAX_INVOICE' || d.docType === 'PAYMENT_REQUEST') && (customerId === null || d.customerId === customerId))
        .sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((d) => ({ documentDate: d.documentDate, dueDate: d.dueDate ?? null, receivableDueDate: (d.dueDate ?? null) === null && d.receivableId ? (this.recs.get(d.receivableId)?.dueDate ?? null) : null })),
    openingTypeHistory: async (organizationId, customerId, limit) =>
      [...this.issuedDocMap.values()]
        .filter((d) => d.organizationId === organizationId && (customerId === null || d.customerId === customerId) && d.docType !== 'CREDIT_NOTE' && !d.originalId && !this.quoteConversions.has(d.id) && !this.issuedCancellations.has(d.id))
        .sort((a, b) => b.issuedAt.getTime() - a.issuedAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((d) => ({ docType: d.docType })),
    moneyDocumentOn: async (organizationId, paymentId, shareOf) => {
      const d = [...this.issuedDocMap.values()]
        .filter((x) => x.organizationId === organizationId && (x.docType === 'RECEIPT' || x.docType === 'TAX_INVOICE_RECEIPT') && ((x.paymentId === paymentId && (shareOf === undefined || x.shareReceivableId === shareOf)) || (shareOf === undefined && (x.paymentLines ?? []).some((l) => l.paymentId === paymentId))))
        .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime())[0];
      return d ? { id: d.id, docType: d.docType, number: d.number } : null;
    },
    linkedDocuments: async (organizationId, links) => {
      const receivables = new Set(links.receivableIds);
      const payments = new Set(links.paymentIds);
      const named = new Set(links.documentIds);
      const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
      const linesOf = (d: (typeof docs)[number]) => (d.paymentLines ?? []).map((l) => l.paymentId).filter((id): id is string => !!id && id !== d.paymentId);
      const first = docs.filter((d) => named.has(d.id) || (d.receivableId !== null && receivables.has(d.receivableId)) || (d.paymentId !== null && payments.has(d.paymentId)) || linesOf(d).some((id) => payments.has(id)));
      const ids = new Set(first.map((d) => d.id));
      const refers = new Set(first.flatMap((d) => (d.originalId ? [d.originalId] : [])));
      const hop = docs.filter((d) => !ids.has(d.id) && ((d.originalId !== null && ids.has(d.originalId)) || refers.has(d.id)));
      return [...first, ...hop].map((d) => ({ id: d.id, docType: d.docType, number: d.number, receivableId: d.receivableId, paymentId: d.paymentId, shareReceivableId: d.shareReceivableId, originalId: d.originalId, paymentLineIds: linesOf(d), documentDate: d.documentDate, issuedAt: d.issuedAt, grossMinor: d.grossMinor, currency: d.currency, subtotalMinor: d.subtotalMinor, discountMinor: d.discountMinor, netMinor: d.netMinor, vatMinor: d.vatMinor, baseCurrency: d.baseCurrency ?? null, netBaseMinor: d.netBaseMinor ?? null, vatBaseMinor: d.vatBaseMinor ?? null, grossBaseMinor: d.grossBaseMinor ?? null, creditId: d.creditId }));
    },
    documentedReceivables: async (organizationId, receivableIds) => this.documentedReceivables(organizationId, receivableIds),
    invoiceDocumentOn: async (organizationId, receivableId) => {
      const d = [...this.issuedDocMap.values()]
        .filter((x) => x.organizationId === organizationId && x.receivableId === receivableId && x.docType !== 'CREDIT_NOTE' && x.docType !== 'PAYMENT_REQUEST')
        .sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime())[0];
      return d ? { id: d.id, docType: d.docType, number: d.number } : null;
    },
    paidByOf: async (organizationId, documents) => {
      const candidates = this.moneyDocumentsOf(organizationId);
      const owedOfPayment = this.liveOwedOfPayment(organizationId);
      return new Map(documents.map((d) => [d.id, paidByOf(d, candidates, owedOfPayment)]));
    },
    searchAcross: async (organizationIds, search, limit) => {
      const ids = new Set(organizationIds);
      const rows = [...this.issuedDocMap.values()]
        .filter((d) => ids.has(d.organizationId) && documentMatch(search, searchedDocument(d)) !== null)
        .sort((a, b) => compareIssued('date_desc', a, b));
      return { items: rows.slice(0, limit).map(cloneIssued), more: rows.length > limit };
    },
    list: async (organizationId, filter, page) => {
      const { status } = filter;
      const sort = filter.sort ?? DEFAULT_ISSUED_SORT;
      const search = parseSearch(filter.q);
      const statusOf = status || search ? this.issuedStatusRows(organizationId, status?.today ?? '') : null;
      const after = page.cursor ? cursorRow(sort, page.cursor) : null;
      const rows = this.issuedFiltered(organizationId, filter)
        .filter((d) => !status || matchesStatus(statusOf!.get(d.id)!, status))
        .filter((d) => matchesSearch(search, this.searchable(d, statusOf?.get(d.id))))
        .sort((a, b) => compareIssued(sort, a, b))
        .filter((d) => !after || compareIssued(sort, d, after) > 0);
      const items = rows.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items: items.map(cloneIssued), nextCursor: rows.length > page.limit && last ? { createdAt: last.issuedAt, id: last.id, key: cursorKeyOf(sort, last) } : null };
    },
    originalsOf: async (organizationId, documentIds) =>
      new Map(
        documentIds.flatMap((id) => {
          const r = this.issuedOriginals.get(id);
          return r && r.organizationId === organizationId ? [[id, { copyIndex: r.copyIndex, createdAt: r.createdAt, undelivered: this.undeliveredOriginals.has(id) }] as const] : [];
        }),
      ),
    markOriginalsUndelivered: async (organizationId, documentIds, at) => {
      for (const id of documentIds) if (this.issuedOriginals.get(id)?.organizationId === organizationId) this.undeliveredOriginals.set(id, { documentId: id, organizationId, at });
    },
    copyMarkOf: async (organizationId, documentId, copyIndex) =>
      this.issuedDocMap.get(documentId)?.organizationId === organizationId ? (this.issuedCopies.get(documentId)?.[copyIndex]?.mark ?? null) : null,
    allocationCandidates: async (organizationId, { docTypes, minNetMinor, ids }) => {
      const only = ids ? new Set(ids) : null;
      return [...this.issuedDocMap.values()]
        .filter((d) => d.organizationId === organizationId && docTypes.includes(d.docType) && (!only || only.has(d.id)) && !d.allocationNumber && d.vatMinor > 0n)
        .filter((d) => (d.netBaseMinor ?? d.netMinor) >= minNetMinor && !(this.issuedClearances.get(d.id)?.length))
        .sort((a, b) => b.documentDate.localeCompare(a.documentDate) || b.number - a.number || b.id.localeCompare(a.id))
        .map(cloneIssued);
    },
    recordClearance: async (organizationId, documentId, clearance, at) => {
      const d = this.issuedDocMap.get(documentId);
      if (!d || d.organizationId !== organizationId) return null;
      const rows = this.issuedClearances.get(documentId) ?? [];
      const kept = rows.find((c) => c.kind === clearance.kind);
      if (kept) return { reference: kept.reference, created: false };
      this.issuedClearances.set(documentId, [...rows, { id: randomUUID(), organizationId, documentId, ...clearance, createdAt: at }]);
      return { reference: clearance.reference, created: true };
    },
    clearanceReferences: async (organizationId, documentIds, kind) =>
      new Map(documentIds.flatMap((id) => (this.issuedClearances.get(id) ?? []).filter((c) => c.organizationId === organizationId && c.kind === kind).map((c) => [id, c.reference] as const))),
    recordCopy: async (organizationId, documentId, copy, at) => {
      const d = this.issuedDocMap.get(documentId);
      if (!d || d.organizationId !== organizationId) return null;
      const copies = this.issuedCopies.get(documentId) ?? [];
      const again = copy.requestKey ? copies.find((c) => c.requestKey === copy.requestKey) : undefined;
      if (again && again.producedByUserId === copy.producedByUserId && at.getTime() - again.producedAt.getTime() <= COPY_REPLAY_MS) return { copyIndex: again.copyIndex };
      copies.push({ copyIndex: copies.length, producedByUserId: copy.producedByUserId, channel: copy.channel, producedAt: at, requestKey: again ? null : (copy.requestKey ?? null), mark: !copy.keepOwed && this.undeliveredOriginals.delete(documentId) ? 'ORIGINAL' : (copy.mark ?? null) });
      this.issuedCopies.set(documentId, copies);
      return { copyIndex: copies.length - 1 };
    },
    recordSend: async (organizationId, documentId, send, at) => {
      const d = this.issuedDocMap.get(documentId);
      if (!d || d.organizationId !== organizationId) return null;
      const copies = this.issuedCopies.get(documentId) ?? [];
      const again = send.requestKey ? copies.find((c) => c.requestKey === send.requestKey) : undefined;
      if (again && again.producedByUserId === send.producedByUserId && at.getTime() - again.producedAt.getTime() <= COPY_REPLAY_MS) return { kind: 'recorded', copyIndex: again.copyIndex, consentId: again.consentId ?? '', replayed: true };
      let covering = this.latestConsentOf(organizationId, send.contactKind, send.recipient);
      if (covering?.state !== 'GIVEN') covering = null;
      if (!covering && send.consent) covering = (await this.issuing.recordConsent(organizationId, send.consent, at)).record;
      if (!covering) return { kind: 'consent_required' };
      copies.push({ mark: this.undeliveredOriginals.delete(documentId) ? 'ORIGINAL' : null, copyIndex: copies.length, producedByUserId: send.producedByUserId, channel: 'SEND', producedAt: at, requestKey: again ? null : send.requestKey, recipient: send.recipient, consentId: covering.id });
      this.issuedCopies.set(documentId, copies);
      return { kind: 'recorded', copyIndex: copies.length - 1, consentId: covering.id, replayed: false };
    },
    deliveryOf: async (organizationId, documentId, copyIndex) => {
      const row = this.deliveryMap.get(`${documentId}:${copyIndex}`);
      return row && row.organizationId === organizationId ? { ...row } : null;
    },
    saveDelivery: async (organizationId, documentId, copyIndex, patch, at) => {
      const key = `${documentId}:${copyIndex}`;
      const before = this.deliveryMap.get(key);
      const row: IssuedDeliveryRecord = { documentId, copyIndex, organizationId, state: patch.state, providerMessageId: patch.providerMessageId !== undefined ? patch.providerMessageId : (before?.providerMessageId ?? null), attempts: before ? before.attempts + (patch.retry ? 1 : 0) : 1, updatedAt: at };
      this.deliveryMap.set(key, row);
      return { ...row };
    },
    applyDeliveryEvent: async (providerMessageId, state, at) => {
      const row = [...this.deliveryMap.values()].find((r) => r.providerMessageId === providerMessageId);
      if (!row) return false;
      if (state === 'BOUNCED' || row.state === 'PENDING' || row.state === 'SENT') this.deliveryMap.set(`${row.documentId}:${row.copyIndex}`, { ...row, state, updatedAt: at });
      return true;
    },
    recordConsent: async (organizationId, input, at) => {
      const replay = [...this.consentMap.values()].find((c) => c.organizationId === organizationId && c.requestKey === input.requestKey);
      if (replay) return { record: { ...replay }, replayed: true };
      const record: DigitalConsentRecord = { ...input, id: randomUUID(), organizationId, recordedAt: at };
      this.consentMap.set(record.id, record);
      return { record: { ...record }, replayed: false };
    },
    latestConsent: async (organizationId, contactKind, contact) => {
      const row = this.latestConsentOf(organizationId, contactKind, contact);
      return row ? { ...row } : null;
    },
    consentHistory: async (organizationId, filter) =>
      [...this.consentMap.values()]
        .filter((c) => c.organizationId === organizationId && ('customerId' in filter ? c.customerId === filter.customerId : c.contactKind === filter.contactKind && c.contact === filter.contact))
        .sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime() || (a.id < b.id ? -1 : 1))
        .map((c) => ({ ...c })),
    copiesOf: async (organizationId, documentIds) => {
      const out = new Map<string, DeliveryCopy[]>();
      for (const id of documentIds) {
        const d = this.issuedDocMap.get(id);
        // MUT-1641: a document with no copy has no entry, as in Postgres (one read of the copies table, no read of the documents).
        const copies = d && d.organizationId === organizationId ? this.deliveryCopiesOf(id) : [];
        if (copies.length > 0) out.set(id, copies);
      }
      return out;
    },
    attachExternal: async (input, file) => {
      const part = input.part ?? false;
      // MUT-507: a part is refused only by a live whole row; a whole row by any live row.
      const live = [...this.externalInvoiceMap.values()].find((x) => x.organizationId === input.organizationId && x.entryKind === input.entryKind && x.entryId === input.entryId && !x.removedAt && (!part || !x.part));
      if (live) return { kind: 'exists', record: { ...live } };
      if (file) {
        this.files.set(input.attachmentId, { id: input.attachmentId, organizationId: input.organizationId, kind: 'INVOICE', ...file, projectId: null, invoiceNumber: input.number, invoiceDate: input.documentDate, uploadedByKeyId: null, status: 'READY', createdAt: input.createdAt, completedAt: input.createdAt, deletedAt: null });
      } else {
        // MUT-507: a second link on a file already stored (a paid Owed's OWED and RECEIVED).
        const stored = this.files.get(input.attachmentId);
        if (!stored || stored.organizationId !== input.organizationId || stored.deletedAt || stored.kind !== 'INVOICE') throw new ForeignKeyViolation('external_invoices.attachmentId');
      }
      const record: ExternalInvoiceRecord = { ...input, part, docType: input.docType ?? null, id: randomUUID(), removedAt: null };
      this.externalInvoiceMap.set(record.id, record);
      return { kind: 'attached', record: { ...record } };
    },
    liveExternal: async (organizationId, entryKind, entryIds) =>
      [...this.externalInvoiceMap.values()].filter((x) => x.organizationId === organizationId && x.entryKind === entryKind && entryIds.includes(x.entryId) && !x.removedAt).map((x) => ({ ...x })),
    listExternalBetween: async (organizationId, from, to, limit) =>
      [...this.externalInvoiceMap.values()]
        .filter((x) => x.organizationId === organizationId && !x.removedAt && x.documentDate >= from && x.documentDate <= to)
        .sort((a, b) => b.documentDate.localeCompare(a.documentDate) || b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
        .slice(0, limit)
        .map((x) => ({ ...x })),
    getExternal: async (organizationId, id) => {
      const x = this.externalInvoiceMap.get(id);
      return x && x.organizationId === organizationId ? { ...x } : null;
    },
    removeExternal: async (organizationId, id, at) => {
      const x = this.externalInvoiceMap.get(id);
      if (!x || x.organizationId !== organizationId || x.removedAt) return null;
      x.removedAt = at;
      // MUT-507: the file stays while another live link points at it.
      const shared = [...this.externalInvoiceMap.values()].some((o) => o.organizationId === organizationId && o.attachmentId === x.attachmentId && !o.removedAt);
      const file = this.files.get(x.attachmentId);
      if (file && !file.deletedAt && !shared) file.deletedAt = at;
      return { ...x };
    },
    dueInputs: async (organizationId) => {
      const issuer = this.issuerMap.get(organizationId);
      const receivables = [...this.recs.values()].filter((r) => r.organizationId === organizationId && !r.deletedAt).map((r) => this.dueReceivable(r));
      const payments = [...this.pays.values()]
        .filter((p) => p.organizationId === organizationId && p.status === 'POSTED' && p.origin !== 'ISSUED_DOCUMENT' && !this.paymentDocumented(p))
        .map((p) => ({
          id: p.id,
          number: p.number,
          customerId: p.customerId,
          origin: p.origin,
          status: p.status,
          currency: p.currency,
          amountMinor: p.amountMinor,
          receivedOn: p.receivedOn,
          notForInvoice: p.notForInvoice,
          receiptNumber: p.receiptNumber,
          privateSale: p.privateSale === true,
          documented: false,
          documentedShares: this.documentedShares(p),
          externalInvoice: this.hasLiveExternal(organizationId, 'RECEIVED', p.id),
          allocations: this.liveAllocations(p.id),
          allocatedMinor: p.allocatedMinor,
          projectId: p.projectId ?? null,
          customerName: p.customerId ? (this.custs.get(p.customerId)?.name ?? null) : null,
        }));
      // MUT-1296: the switch rides along; documentsDue answers nothing while it is on.
      const issuesElsewhere = this.orgs.get(organizationId)?.issuesInvoicesElsewhere === true;
      return { dealerType: issuer?.dealerType ?? null, defaultPreference: issuer?.defaultDocumentsPreference ?? DEFAULT_DOCUMENTS_PREFERENCE, preferences: this.preferencesOf(organizationId), receivables, payments, issuesElsewhere };
    },
    incomeContext: async (organizationId, paymentIds) => {
      const payments: IncomeContextRecord['payments'] = new Map();
      const receivables: IncomeContextRecord['receivables'] = new Map();
      for (const id of paymentIds) {
        const p = this.pays.get(id);
        if (!p || p.organizationId !== organizationId) continue;
        const allocations = this.liveAllocations(p.id);
        payments.set(p.id, { documented: this.paymentDocumented(p), externalInvoice: this.hasLiveExternal(organizationId, 'RECEIVED', p.id), allocations, documentedShares: this.documentedShares(p) });
        for (const a of allocations) {
          const r = this.recs.get(a.receivableId);
          if (r) receivables.set(r.id, { customerId: r.customerId, notForInvoice: r.notForInvoice });
        }
      }
      const issuer = this.issuerMap.get(organizationId);
      return { defaultPreference: issuer?.defaultDocumentsPreference ?? DEFAULT_DOCUMENTS_PREFERENCE, preferences: this.preferencesOf(organizationId), receivables, payments };
    },
    setNotForInvoice: async (organizationId, items, value, at) => {
      const found: Array<ReceivableRecord | PaymentRecord> = [];
      for (const item of items) {
        const record = item.kind === 'receivable' ? this.recs.get(item.id) : this.pays.get(item.id);
        const live = record && record.organizationId === organizationId && (item.kind === 'receivable' ? !(record as ReceivableRecord).deletedAt : (record as PaymentRecord).status === 'POSTED');
        if (!record || !live) return { kind: 'not_found', item };
        // Already at `value`: a retry after a lost answer succeeds whatever version it read.
        if (item.expectedVersion !== undefined && record.version !== item.expectedVersion && record.notForInvoice !== value) return { kind: 'stale', item, version: record.version };
        if (value && this.hasTaxDocument(organizationId, item.kind, item.id)) return { kind: 'has_tax_document', item };
        found.push(record);
      }
      let changed = 0;
      for (const record of found) {
        if (record.notForInvoice === value) continue;
        record.notForInvoice = value;
        record.version += 1;
        if ('updatedAt' in record) record.updatedAt = at;
        changed += 1;
      }
      return {
        kind: 'done',
        changed,
        receivables: found.filter((r): r is ReceivableRecord => 'grossMinor' in r).map((r) => ({ ...r })),
        payments: found.filter((r): r is PaymentRecord => 'amountMinor' in r).map((r) => ({ ...r })),
      };
    },
    getOriginalPdf: async (organizationId, documentId) => {
      const r = this.issuedOriginals.get(documentId);
      return r && r.organizationId === organizationId ? { ...r, bytes: new Uint8Array(r.bytes) } : null;
    },
    originalCopyIndex: async (organizationId, documentId) => {
      const r = this.issuedOriginals.get(documentId);
      return r && r.organizationId === organizationId ? r.copyIndex : null;
    },
    keepOriginalPdf: async (organizationId, documentId, pdf, at) => {
      const d = this.issuedDocMap.get(documentId);
      if (!d || d.organizationId !== organizationId) return null;
      const kept = this.issuedOriginals.get(documentId) ?? { documentId, organizationId, copyIndex: pdf.copyIndex, bytes: new Uint8Array(pdf.bytes), sha256: pdf.sha256, createdAt: at };
      this.issuedOriginals.set(documentId, kept);
      return { ...kept, bytes: new Uint8Array(kept.bytes) };
    },
    countInRange: async (organizationId, from, to, issuedBy) =>
      [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId && !isNoMoneyDocType(d.docType) && d.documentDate >= from && d.documentDate <= to && d.issuedAt.getTime() <= issuedBy.getTime()).length,
    inRange: async (organizationId, from, to) =>
      [...this.issuedDocMap.values()]
        .filter((d) => d.organizationId === organizationId && d.documentDate >= from && d.documentDate <= to)
        .sort((a, b) => DOC_TYPE_RANK[a.docType] - DOC_TYPE_RANK[b.docType] || a.number - b.number)
        .map(cloneIssued),
    inRangePage: async (organizationId, q) =>
      [...this.issuedDocMap.values()]
        .filter((d) => d.organizationId === organizationId && d.docType === q.docType && d.documentDate >= q.from && d.documentDate <= q.to)
        .sort((a, b) => (q.by === 'date' && a.documentDate !== b.documentDate ? (a.documentDate < b.documentDate ? -1 : 1) : a.number - b.number))
        .filter((d) => !q.after || (q.by === 'number' ? d.number > q.after.number : d.documentDate > q.after.documentDate || (d.documentDate === q.after.documentDate && d.number > q.after.number)))
        .slice(0, q.limit)
        .map(cloneIssued),
    putPaymentOnInvoice: async (organizationId, on, at) => {
      // Read first: nothing below waits, so two at once take turns as they do under Postgres's locks.
      const documents = await withCreditNotes((links) => this.issuing.linkedDocuments(organizationId, links), [on.paymentId]);
      const payment = this.pays.get(on.paymentId);
      const r = this.recs.get(on.receivableId);
      const invoice = this.issuedDocMap.get(on.documentId);
      if (!payment || !r || !invoice || payment.organizationId !== organizationId || r.organizationId !== organizationId || r.deletedAt || !payment.customerId || payment.customerId !== r.customerId || payment.currency !== r.currency) return { kind: 'not_found' };
      if (!this.countsFromPut(payment, null)) this.assertOpenMonths(organizationId, vatMonthsMoved(receiptOf(payment.id, documents), invoice));
      if (payment.version !== on.expectedVersion) return { kind: 'stale' };
      if (samePaymentOf(payment, documents, on.documentId) !== 'PUT_ON_INVOICE') return { kind: 'not_usable' };
      const owedMinor = r.status === 'OPEN' ? outstanding(r) : 0n;
      if (owedMinor <= 0n) return { kind: 'not_owed' };
      // MUT-2194: a request's invoice a credit note took back whole.
      const credited = [...this.issuedDocMap.values()].reduce((sum, d) => sum + (d.docType === 'CREDIT_NOTE' && d.originalId === invoice.id ? d.grossMinor : 0n), 0n);
      if (billsRequestShare(invoice) && credited >= invoice.grossMinor) return { kind: 'not_owed' };
      const amountMinor = freeMinor(payment) < owedMinor ? freeMinor(payment) : owedMinor;
      const rows = this.applyAllocations(payment, [{ receivableId: r.id, amountMinor }], at, true);
      const key = `${organizationId}:${onInvoiceMark(on.documentId)}`;
      this.allocationKeys.set(key, [...(this.allocationKeys.get(key) ?? []), ...rows.map((a) => a.id)]);
      return { kind: 'done', payment: { ...payment }, receivable: { ...r }, amountMinor };
    },
    takePaymentOffInvoice: async (organizationId, on, at) => {
      const documents = await this.issuing.linkedDocuments(organizationId, { receivableIds: [], paymentIds: [on.paymentId], documentIds: [] });
      const key = `${organizationId}:${onInvoiceMark(on.documentId)}`;
      const marked = this.allocationKeys.get(key) ?? [];
      const ofPayment = (a: AllocationRecord | undefined) => a?.organizationId === organizationId && a.paymentId === on.paymentId && a.receivableId === on.receivableId;
      const row = marked.map((id) => this.allocs.get(id)).find((a) => ofPayment(a) && !a!.releasedAt);
      // Money of it still here in another row (a credit note split the one that was put): nothing was undone.
      const all = [...this.allocs.values()].filter(ofPayment);
      const undone = all.some((a) => !a.releasedAt) ? undefined : all.find((a) => a.clientRequestKey === undoneMark(on.documentId));
      const found = row ?? undone;
      const payment = found ? this.pays.get(found.paymentId) : undefined;
      if (!found || payment?.status !== 'POSTED') return { kind: 'not_found' };
      const r = this.recs.get(found.receivableId)!;
      if (!row) return { kind: 'done', changed: false, payment: { ...payment }, receivable: { ...r }, amountMinor: found.amountMinor };
      if (!this.countsFromPut(payment, row.createdAt)) this.assertOpenMonths(organizationId, vatMonthsMoved(receiptOf(payment.id, documents), this.issuedDocMap.get(on.documentId) ?? null));
      Object.assign(row, { releasedAt: at, clientRequestKey: undoneMark(on.documentId) });
      this.allocationKeys.set(key, marked.filter((id) => id !== row.id));
      r.paidMinor -= row.amountMinor;
      settle(r);
      Object.assign(payment, { allocatedMinor: payment.allocatedMinor - row.amountMinor, version: payment.version + 1, updatedAt: at });
      return { kind: 'done', changed: true, payment: { ...payment }, receivable: { ...r }, amountMinor: row.amountMinor };
    },
    cancelPaymentRequest: async (organizationId, documentId, cancel, at): Promise<CancelPaymentRequestResult> => {
      const replay = [...this.issuedCancellations.values()].find((c) => c.organizationId === organizationId && c.requestKey === cancel.requestKey);
      if (replay) return replay.documentId === documentId ? { kind: 'cancelled', cancellation: { ...replay }, created: false } : { kind: 'not_found' };
      const d = this.issuedDocMap.get(documentId);
      if (!d || d.organizationId !== organizationId) return { kind: 'not_found' };
      // MUT-2143 (ADR-639): a delivery note is cancelled the same way.
      if (d.docType !== 'PAYMENT_REQUEST' && d.docType !== 'QUOTE' && d.docType !== 'DELIVERY_NOTE') return { kind: 'not_a_payment_request' };
      const existing = this.issuedCancellations.get(documentId);
      if (existing) return { kind: 'already_cancelled', cancellation: { ...existing } };
      if (d.docType === 'QUOTE' && this.isReplacedQuote(d.id)) return { kind: 'quote_replaced' };
      // MUT-1975 (N5): a partly converted quote may be cancelled (it closes what is left); a converted one has nothing left.
      if (d.docType === 'QUOTE' && quoteFacts({ grossMinor: d.grossMinor, validUntil: d.validUntil ?? d.documentDate }, this.quoteRowsOf(d).conversions, null, d.documentDate).status === 'CONVERTED') return { kind: 'quote_converted' };
      if (d.docType === 'PAYMENT_REQUEST' && blocksCancel(this.referringDocuments(organizationId, documentId))) return { kind: 'has_documents' };
      const number = this.cancellationCounters.get(organizationId) ?? 1;
      this.cancellationCounters.set(organizationId, number + 1);
      const cancellation: IssuedDocumentCancellationRecord = { id: randomUUID(), organizationId, documentId, number, cancelledAt: at, reason: cancel.reason, createdByUserId: cancel.userId, requestKey: cancel.requestKey };
      this.issuedCancellations.set(documentId, cancellation);
      return { kind: 'cancelled', cancellation: { ...cancellation }, created: true };
    },
    paymentRequestFacts: async (organizationId, documentIds) => {
      const out = new Map<string, PaymentRequestFacts>();
      for (const id of documentIds) {
        const d = this.issuedDocMap.get(id);
        if (!d || d.organizationId !== organizationId || d.docType !== 'PAYMENT_REQUEST') continue;
        const c = this.issuedCancellations.get(id);
        out.set(id, paymentRequestFacts(d.grossMinor, this.referringDocuments(organizationId, id), c ? { number: c.number, cancelledAt: c.cancelledAt, reason: c.reason } : null));
      }
      return out;
    },
    fromQuoteOf: async (organizationId, documentIds) => {
      const out = new Map<string, FromQuoteView>();
      for (const id of documentIds) {
        const c = this.quoteConversions.get(id);
        const quote = c ? this.issuedDocMap.get(c.quoteId) : undefined;
        if (c && quote && c.organizationId === organizationId) out.set(id, { conversion: { ...c }, quoteNumber: quote.number });
      }
      return out;
    },
    quoteRoundsOf: async (organizationId, quoteIds) => {
      const out = new Map<string, QuoteRoundRow[]>();
      for (const id of quoteIds) {
        const d = this.issuedDocMap.get(id);
        if (d && d.organizationId === organizationId && d.docType === 'QUOTE') out.set(id, this.quoteChain(d).map(({ id, number, quoteRound, documentDate, issuedAt, currency, grossMinor }) => ({ id, number, round: quoteRound ?? 1, documentDate, issuedAt, currency, grossMinor })));
      }
      return out;
    },
    quotePlace: async (organizationId, filter, page) => {
      const after = page.cursor ? cursorRow('date_desc', page.cursor) : null;
      const rows = this.quotePlaceRows(organizationId, filter)
        .filter((r) => !filter.state || r.state === filter.state)
        .map((r) => r.document)
        .sort((a, b) => compareIssued('date_desc', a, b))
        .filter((d) => !after || compareIssued('date_desc', after, d) < 0);
      const items = rows.slice(0, page.limit).map(cloneIssued);
      const last = items.at(-1);
      return { items, nextCursor: last && rows.length > page.limit ? { createdAt: last.issuedAt, id: last.id, key: cursorKeyOf('date_desc', last) } : null };
    },
    quotePlaceCounts: async (organizationId, filter) => {
      const counts: Record<SentQuoteState, number> = { with_customer: 0, changes_asked: 0, confirmed: 0, closed: 0 };
      for (const r of this.quotePlaceRows(organizationId, filter)) counts[r.state] += 1;
      return counts;
    },
    quoteRows: async (organizationId, documentIds) => {
      const out = new Map<string, QuoteRows>();
      for (const id of documentIds) {
        const d = this.issuedDocMap.get(id);
        if (d && d.organizationId === organizationId && d.docType === 'QUOTE') out.set(id, this.quoteRowsOf(d));
      }
      return out;
    },
    counts: async (organizationId, filter, options) => {
      const statusOf = this.issuedStatusRows(organizationId, options.today);
      const search = parseSearch(filter.q);
      return countStates(
        this.issuedFiltered(organizationId, filter)
          .filter((d) => matchesSearch(search, this.searchable(d, statusOf.get(d.id))))
          .map((d) => statusOf.get(d.id)!),
        options,
      );
    },
    months: async (organizationId, filter, options) => {
      const statusOf = this.issuedStatusRows(organizationId, options.today);
      const search = parseSearch(filter.q);
      return countMonths(
        this.issuedFiltered(organizationId, filter)
          .filter((d) => matchesSearch(search, this.searchable(d, statusOf.get(d.id))))
          .filter((d) => !options.notSent || statusOf.get(d.id)?.delivery === 'NOT_SENT')
          .map((d) => d.documentDate),
      );
    },
    documentEvents: async (organizationId, documentId) => {
      const d = this.issuedDocMap.get(documentId);
      if (!d || d.organizationId !== organizationId) return null;
      return this.documentEventsFor(d);
    },
    gaps: async (organizationId) => {
      const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
      return (await this.issuing.counters(organizationId)).map((c) => numberGaps(c, docs.filter((d) => d.docType === c.docType).map((d) => d.number)));
    },
  };

  /** MUT-1641: the documents the list's non-status filters keep. */
  private issuedFiltered(organizationId: string, filter: IssuedDocumentFilter): IssuedDocumentRecord[] {
    const billing = filter.billing ? this.billingIds(organizationId) : null;
    const { notesToInvoice, onOwed } = filter;
    const toInvoice = (d: IssuedDocumentRecord) => d.docType === 'DELIVERY_NOTE' && !this.issuedCancellations.has(d.id) && !this.noteMarks.has(d.id) && !this.invoicesOfNote(d).some(isLiveNoteInvoice);
    const kept = (d: IssuedDocumentRecord) => (notesToInvoice === 'only' ? toInvoice(d) : !billing || billing.has(d.id) || (notesToInvoice === 'with' && toInvoice(d)));
    const owed = new Set(onOwed?.ids ?? []);
    return [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === organizationId && (!filter.docType || d.docType === filter.docType) && (!filter.customerId || d.customerId === filter.customerId) && (!filter.projectId || d.projectId === filter.projectId))
      .filter((d) => (!filter.currency || d.currency === filter.currency) && (!filter.from || d.documentDate >= filter.from) && (!filter.to || d.documentDate <= filter.to))
      .filter((d) => !filter.amountRange || inAmountRange(d.grossMinor, filter.amountRange))
      .filter(kept)
      .filter((d) => !onOwed || (BILL_DOC_TYPES.includes(d.docType) && owed.has(d.receivableId ?? d.shareReceivableId ?? '')) === (onOwed.mode === 'only'));
  }

  /** MUT-2539 (ADR-763): the documents that name a delivery note, as `isLiveNoteInvoice` reads them. */
  private invoicesOfNote(note: Pick<IssuedDocumentRecord, 'id' | 'organizationId'>): NoteInvoice[] {
    return [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === note.organizationId && d.originalId === note.id)
      .map((d) => ({ docType: d.docType, grossMinor: d.grossMinor, creditedMinor: this.creditedOn(d), cancelled: this.issuedCancellations.has(d.id) }));
  }

  /** MUT-2069: the ids of the profile's documents that stand for an amount (`standsForAmount`; Postgres: `billingWhere`). */
  private billingIds(organizationId: string): Set<string> {
    const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
    const typeOf = new Map(docs.map((d) => [d.id, d.docType]));
    const liveBill = (d: IssuedDocumentRecord) => BILL_DOC_TYPES.includes(d.docType) && !this.issuedCancellations.has(d.id);
    const billedOwed = new Set(docs.flatMap((d) => (liveBill(d) && d.receivableId ? [d.receivableId] : [])));
    const money = new Map(this.moneyDocumentsOf(organizationId).map((m) => [m.id, m]));
    const owedOfPayment = this.liveOwedOfPayment(organizationId);
    return new Set(
      docs
        .filter((d) => {
          const m = money.get(d.id);
          return standsForAmount(d.docType, {
            cancelled: this.issuedCancellations.has(d.id),
            originalType: d.originalId ? (typeOf.get(d.originalId) ?? null) : null,
            paysBilledOwed: !!m && owedPaidBy(m, owedOfPayment).some((id) => billedOwed.has(id)),
          });
        })
        .map((d) => d.id),
    );
  }

  /** MUT-2069: the profile's 320s and 400s with their payments (the document's and its later lines'). */
  private moneyDocumentsOf(organizationId: string): MoneyDocument[] {
    return [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === organizationId && MONEY_DOC_TYPES.includes(d.docType))
      .map((d) => ({ id: d.id, docType: d.docType, number: d.number, documentDate: d.documentDate, issuedAt: d.issuedAt, originalId: d.originalId, shareReceivableId: d.shareReceivableId, paymentIds: [...new Set([...(d.paymentId ? [d.paymentId] : []), ...(d.paymentLines ?? []).flatMap((l) => (l.paymentId ? [l.paymentId] : []))])] }));
  }

  /** MUT-2069: each payment's Owed through its live allocations. */
  private liveOwedOfPayment(organizationId: string): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const a of this.allocs.values()) if (a.organizationId === organizationId && !a.releasedAt) out.set(a.paymentId, [...(out.get(a.paymentId) ?? []), a.receivableId]);
    return out;
  }

  /**
   * MUT-1641 (M2): each document's status by the pure definition (`stateOf` / `deliveryOf`), from the same rows the
   * routes' `withState` reads: its Owed (tax invoices and payment requests, not deleted), its credit notes, a request's
   * facts and its copies. Postgres mirrors this in the `issued_document_states` view.
   */
  private issuedStatusRows(organizationId: string, today: string): Map<string, StatusRow> {
    const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
    const creditNotes = docs.filter((d) => d.docType === 'CREDIT_NOTE');
    const out = new Map<string, StatusRow>();
    for (const d of docs) {
      const owes = d.docType === 'TAX_INVOICE' || d.docType === 'PAYMENT_REQUEST';
      // MUT-2168: a 305 that bills a request's share reads the request's Owed, as `deriveStates` and the view do.
      const owedId = owes ? owedOf(d) : null;
      const owedRow = owedId ? this.recs.get(owedId) : undefined;
      const owed = owedRow && !owedRow.deletedAt ? owedRow : null;
      const c = this.issuedCancellations.get(d.id);
      const request = d.docType === 'PAYMENT_REQUEST' ? paymentRequestFacts(d.grossMinor, this.referringDocuments(organizationId, d.id), c ? { number: c.number, cancelledAt: c.cancelledAt, reason: c.reason } : null) : null;
      const state = stateOf(d, owed, creditNotes, request, today);
      const quote = d.docType === 'QUOTE' ? this.quoteRowsOf(d) : null;
      const quoteStatus = quote ? quoteFacts({ grossMinor: d.grossMinor, validUntil: d.validUntil ?? d.documentDate }, quote.conversions, quote.cancellation, today).status : null;
      out.set(d.id, { settlement: state.settlement, overdue: state.overdue, outstandingMinor: state.outstandingMinor, delivery: deliveryOf(this.deliveryCopiesOf(d.id)).state, quoteStatus, accepted: quote ? this.quoteAcceptanceMap.has(d.id) : false });
    }
    return out;
  }

  /** MUT-1635: what a search reads of a document (its outstanding comes from the status row). */
  private searchable(d: IssuedDocumentRecord, row: StatusRow | undefined): SearchableDocument {
    return { customerName: String((d.customer as { name?: unknown }).name ?? ''), docType: d.docType, number: d.number, grossMinor: d.grossMinor, outstandingMinor: row?.outstandingMinor ?? null, customerOrderRef: d.customerOrderRef ?? null };
  }

  private deliveryCopiesOf(documentId: string): DeliveryCopy[] {
    return (this.issuedCopies.get(documentId) ?? []).map((c) => ({ channel: c.channel, producedAt: c.producedAt, recipient: c.recipient ?? null, deliveryState: this.deliveryMap.get(`${documentId}:${c.copyIndex}`)?.state ?? null }));
  }

  /** MUT-1641 (M5): the rows `documentEventsOf` reads, all from this store. */
  private documentEventsFor(d: IssuedDocumentRecord): DocumentEvent[] {
    const docs = [...this.issuedDocMap.values()].filter((x) => x.organizationId === d.organizationId);
    const allocations = d.receivableId ? [...this.allocs.values()].filter((a) => a.organizationId === d.organizationId && a.receivableId === d.receivableId) : [];
    const cancellation = this.issuedCancellations.get(d.id);
    const writeOffs = d.receivableId && d.docType !== 'PAYMENT_REQUEST'
      ? this.events.filter((e) => e.organizationId === d.organizationId && e.entityType === 'receivable' && e.entityId === d.receivableId && (WRITE_OFF_AUDIT_ACTIONS as readonly string[]).includes(e.action)).flatMap((e) => writeOffOfAudit(e, d.currency as Currency) ?? [])
      : [];
    return documentEventsOf({
      document: d,
      writeOffs,
      copies: (this.issuedCopies.get(d.id) ?? []).map((c) => {
        const delivery = this.deliveryMap.get(`${d.id}:${c.copyIndex}`);
        return { copyIndex: c.copyIndex, channel: c.channel, producedAt: c.producedAt, producedByUserId: c.producedByUserId, mark: c.mark ?? null, recipient: c.recipient ?? null, delivery: delivery ? { state: delivery.state, updatedAt: delivery.updatedAt } : null };
      }),
      allocations: allocations
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((a) => {
          const payment = this.pays.get(a.paymentId);
          return { amountMinor: a.amountMinor, createdAt: a.createdAt, releasedAt: a.releasedAt ?? null, paymentCreatedByUserId: payment?.createdByUserId ?? null, paymentReversedAt: payment?.reversedAt ?? null };
        }),
      referring: d.docType === 'PAYMENT_REQUEST' ? docs.filter((x) => x.originalId === d.id && referringToRequest(x.docType)).sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime()) : [],
      creditNotes: docs.filter((x) => x.docType === 'CREDIT_NOTE' && x.originalId === d.id).sort((a, b) => a.issuedAt.getTime() - b.issuedAt.getTime()),
      cancellation: cancellation ? { number: cancellation.number, cancelledAt: cancellation.cancelledAt, createdByUserId: cancellation.createdByUserId } : null,
      conversions: d.docType === 'QUOTE' ? this.quoteRowsOf(d).conversions.map((x) => ({ at: x.createdAt, createdByUserId: x.createdByUserId, docType: x.docType, number: x.number, coversMinor: x.coversMinor })) : [],
      fromQuote: (() => {
        const x = this.quoteConversions.get(d.id);
        const q = x ? this.issuedDocMap.get(x.quoteId) : undefined;
        return x && q ? { at: x.createdAt, createdByUserId: x.createdByUserId, number: q.number } : null;
      })(),
    });
  }

  /** MUT-1975: the share a conversion covers, or why it can't be issued (the route's refusals, re-checked now). */
  private quoteShareNow(organizationId: string, from: QuoteConversionInput): { coversMinor: bigint } | Extract<IssueResult, { kind: 'quote_refused' | 'quote_share_exceeds' }> {
    const quote = this.issuedDocMap.get(from.quoteId);
    if (!quote || quote.organizationId !== organizationId || quote.docType !== 'QUOTE') return { kind: 'quote_refused', reason: 'QUOTE_NOT_FOUND' };
    const rows = this.quoteRowsOf(quote);
    const convertedMinor = rows.conversions.reduce((sum, c) => sum + (c.live ? c.coversMinor : 0n), 0n);
    const share = lockedShareOf(from, { grossMinor: quote.grossMinor, cancelled: rows.cancellation !== null, replaced: this.isReplacedQuote(quote.id), convertedMinor });
    if ('coversMinor' in share) return share;
    return share.refused === 'SHARE_EXCEEDS_REMAINING' ? { kind: 'quote_share_exceeds', remainingMinor: share.remainingMinor } : { kind: 'quote_refused', reason: share.refused };
  }

  /** MUT-2545: a newer round names this quote. */
  private isReplacedQuote(quoteId: string): boolean {
    return [...this.issuedDocMap.values()].some((d) => d.quoteReplacesId === quoteId);
  }

  /** MUT-2545: every round of a quote's chain, oldest first. */
  private quoteChain(quote: IssuedDocumentRecord): IssuedDocumentRecord[] {
    const root = quote.quoteRootId ?? quote.id;
    return [...this.issuedDocMap.values()].filter((d) => d.organizationId === quote.organizationId && (d.id === root || d.quoteRootId === root)).sort((a, b) => (a.quoteRound ?? 1) - (b.quoteRound ?? 1));
  }

  /** MUT-2545: what decides who wins on a quote (Postgres reads it under the row lock); null when it is not this profile's quote. */
  private quoteFactsNow(organizationId: string, quoteId: string) {
    const quote = this.issuedDocMap.get(quoteId);
    if (!quote || quote.organizationId !== organizationId || quote.docType !== 'QUOTE') return null;
    const rows = this.quoteRowsOf(quote);
    return { quote, replaced: this.isReplacedQuote(quoteId), cancelled: rows.cancellation !== null, accepted: this.quoteAcceptanceMap.has(quoteId), convertedMinor: rows.conversions.reduce((sum, c) => sum + (c.live ? c.coversMinor : 0n), 0n) };
  }

  /** MUT-2545: the latest round of every chain under the quotes page's filters, each with its state (Postgres: `quotePlaceSql`). */
  private quotePlaceRows(organizationId: string, filter: Omit<QuotePlaceFilter, 'state'>): Array<{ document: IssuedDocumentRecord; state: SentQuoteState }> {
    const search = parseSearch(filter.q);
    const found = (d: IssuedDocumentRecord) =>
      !search ||
      matchesSearch(search, { docType: d.docType, number: d.number, customerName: String(d.customer.name ?? ''), customerOrderRef: d.customerOrderRef ?? null, grossMinor: d.grossMinor, outstandingMinor: null }) ||
      d.lines.some((l) => normaliseText(l.description).includes(search.text)) ||
      this.quoteChain(d).some((r) => numberMatches('QUOTE', r.number, search.numberTerm));
    return [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === organizationId && d.docType === 'QUOTE' && !this.isReplacedQuote(d.id))
      .filter((d) => (!filter.customerId || d.customerId === filter.customerId) && (!filter.from || d.documentDate >= filter.from) && (!filter.to || d.documentDate <= filter.to))
      .filter((d) => (!filter.validFrom || (d.validUntil ?? '') >= filter.validFrom) && (!filter.validTo || (d.validUntil ?? '') <= filter.validTo))
      .filter(found)
      .map((document) => {
        const rows = this.quoteRowsOf(document);
        const { status } = quoteFacts({ grossMinor: document.grossMinor, validUntil: document.validUntil ?? document.documentDate }, rows.conversions, rows.cancellation, filter.today);
        return { document, state: quotePlaceStateOf({ status, accepted: this.quoteAcceptanceMap.has(document.id), asked: [...this.quoteChangeRequestMap.values()].some((r) => r.quoteId === document.id) }) };
      });
  }

  /** MUT-1975: the conversion record, written right after its document (insert-only). */
  private writeQuoteConversion(input: IssueDocumentInput, documentId: string, coversMinor: bigint, at: Date): void {
    const from = input.fromQuote!;
    const quote = this.issuedDocMap.get(from.quoteId)!;
    const record: QuoteConversionRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      quoteId: quote.id,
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
    };
    this.quoteConversions.set(documentId, record);
  }

  /**
   * MUT-1975 (ADR-627): a quote's cancellation and conversions, oldest first. A share stands (N4) while its payment request
   * is not cancelled, or its invoice is not fully covered by credit notes (a partial credit keeps the whole share).
   */
  private quoteRowsOf(quote: IssuedDocumentRecord): QuoteRows {
    const c = this.issuedCancellations.get(quote.id);
    const conversions = [...this.quoteConversions.values()]
      .filter((x) => x.organizationId === quote.organizationId && x.quoteId === quote.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .flatMap((x): QuoteConversionView[] => {
        const doc = this.issuedDocMap.get(x.documentId);
        if (!doc) return [];
        const credited = [...this.issuedDocMap.values()].filter((n) => n.docType === 'CREDIT_NOTE' && n.originalId === doc.id).reduce((sum, n) => sum + n.grossMinor, 0n);
        const live = doc.docType === 'PAYMENT_REQUEST' ? !this.issuedCancellations.has(doc.id) : credited < doc.grossMinor;
        return [{ ...x, docType: doc.docType, number: doc.number, live }];
      });
    return { cancellation: c ? { number: c.number, cancelledAt: c.cancelledAt, reason: c.reason } : null, conversions };
  }

  /** MUT-662: the 320s and 400s that refer to a payment request, each with its credit notes. */
  private referringDocuments(organizationId: string, requestId: string): ReferringDocument[] {
    const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
    return docs
      .filter((d) => d.originalId === requestId && referringToRequest(d.docType))
      .sort((a, b) => a.number - b.number)
      .map((d) => ({ id: d.id, docType: d.docType, number: d.number, grossMinor: d.grossMinor, creditedMinor: docs.filter((c) => c.docType === 'CREDIT_NOTE' && c.originalId === d.id).reduce((sum, c) => sum + c.grossMinor, 0n) }));
  }

  /** MUT-660: the documents linked to an entry, credit notes aside. */
  private linkedDocuments(organizationId: string, kind: 'receivable' | 'payment', id: string): IssuedDocumentRecord[] {
    // MUT-662: a cancelled payment request no longer counts (its Owed goes back to To issue).
    return [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId && d.docType !== 'CREDIT_NOTE' && !(d.docType === 'PAYMENT_REQUEST' && this.issuedCancellations.has(d.id)) && (kind === 'receivable' ? d.receivableId === id : d.paymentId === id || (d.paymentLines ?? []).some((l) => l.paymentId === id && !d.shareReceivableId)));
  }

  /**
   * MUT-660: a document for the whole payment is linked to it, or to the payment it corrected. MUT-85 (ADR-372): a lump
   * sum's per-entry documents don't count here (`documentedShares`).
   */
  private paymentDocumented(p: PaymentRecord): boolean {
    const whole = (paymentId: string) => this.linkedDocuments(p.organizationId, 'payment', paymentId).some((d) => !d.shareReceivableId);
    return whole(p.id) || (!!p.replacesPaymentId && whole(p.replacesPaymentId));
  }

  /** MUT-85 (ADR-372): the Owed whose share of this lump sum has its own document. */
  private documentedShares(p: PaymentRecord): string[] {
    return this.linkedDocuments(p.organizationId, 'payment', p.id).flatMap((d) => (d.shareReceivableId ? [d.shareReceivableId] : []));
  }

  /** MUT-660: a live 305 or 320 (MUT-643: not fully cancelled by credit notes) is linked; a receipt doesn't count. */
  private hasTaxDocument(organizationId: string, kind: 'receivable' | 'payment', id: string): boolean {
    return this.linkedDocuments(organizationId, kind, id).some((d) => {
      if (d.docType !== 'TAX_INVOICE' && d.docType !== 'TAX_INVOICE_RECEIPT') return false;
      const credited = [...this.issuedDocMap.values()].filter((c) => c.docType === 'CREDIT_NOTE' && c.originalId === d.id).reduce((sum, c) => sum + c.grossMinor, 0n);
      return credited < d.grossMinor;
    });
  }

  private hasLiveExternal(organizationId: string, entryKind: 'OWED' | 'RECEIVED', entryId: string): boolean {
    return [...this.externalInvoiceMap.values()].some((x) => x.organizationId === organizationId && x.entryKind === entryKind && x.entryId === entryId && !x.removedAt);
  }

  private liveAllocations(paymentId: string): Array<{ receivableId: string; amountMinor: bigint }> {
    return [...this.allocs.values()].filter((a) => a.paymentId === paymentId && !a.releasedAt).map((a) => ({ receivableId: a.receivableId, amountMinor: a.amountMinor }));
  }

  private preferencesOf(organizationId: string): Map<string, DocumentsPreference | null> {
    return new Map([...this.custs.values()].filter((c) => c.organizationId === organizationId).map((c) => [c.id, c.documentsPreference]));
  }

  /** Σ the credit notes on a document. */
  private creditedOn(d: Pick<IssuedDocumentRecord, 'id' | 'organizationId'>): bigint {
    return [...this.issuedDocMap.values()].filter((c) => c.organizationId === d.organizationId && c.docType === 'CREDIT_NOTE' && c.originalId === d.id).reduce((sum, c) => sum + c.grossMinor, 0n);
  }

  /** MUT-2195: the live tax invoice (305) that bills a payment request's open amount (`billsRequestShare`); the newest wins. */
  private requestInvoiceOn(r: ReceivableRecord): IssuedDocumentRecord | undefined {
    return [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === r.organizationId && billsRequestShare(d) && d.shareReceivableId === r.id && isLive({ grossMinor: d.grossMinor, creditedMinor: this.creditedOn(d) }))
      .sort((a, b) => b.number - a.number)[0];
  }

  private dueReceivable(r: ReceivableRecord): DueInputsRecord['receivables'][number] {
    const billedBy = this.requestInvoiceOn(r);
    const docs = this.linkedDocuments(r.organizationId, 'receivable', r.id).filter((d) => d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT');
    return {
      id: r.id,
      number: r.number,
      customerId: r.customerId,
      origin: r.origin,
      currency: r.currency,
      grossMinor: r.grossMinor,
      paidMinor: r.paidMinor,
      creditedMinor: r.creditedMinor,
      writtenOffMinor: r.writtenOffMinor ?? 0n,
      dueDate: r.dueDate,
      title: r.title,
      projectId: r.projectId ?? null,
      customerName: this.custs.get(r.customerId)?.name ?? null,
      postingDate: r.postingDate,
      notForInvoice: r.notForInvoice,
      deleted: !!r.deletedAt,
      documented: docs.length > 0 || !!billedBy,
      taxInvoiceId: docs.find((d) => d.docType === 'TAX_INVOICE')?.id ?? billedBy?.id ?? null,
      paymentRequestId: this.linkedDocuments(r.organizationId, 'receivable', r.id).find((d) => d.docType === 'PAYMENT_REQUEST')?.id ?? null,
      externalInvoice: this.hasLiveExternal(r.organizationId, 'OWED', r.id),
    };
  }

  /** MUT-660: what fromEntryMode reads of an entry, or null when it isn't this profile's. */
  private entryState(organizationId: string, fromEntry: NonNullable<IssueDocumentInput['fromEntry']>): EntryState | null {
    if (fromEntry.kind === 'receivable') {
      const r = this.recs.get(fromEntry.id);
      if (!r || r.organizationId !== organizationId) return null;
      return { kind: 'receivable', origin: r.origin, deleted: !!r.deletedAt, posted: true, customerId: r.customerId, currency: r.currency, grossMinor: r.grossMinor, creditedMinor: r.creditedMinor, allocatedMinor: 0n, documented: this.linkedDocuments(organizationId, 'receivable', r.id).length > 0 };
    }
    const p = this.pays.get(fromEntry.id);
    if (!p || p.organizationId !== organizationId) return null;
    const docs = this.linkedDocuments(organizationId, 'payment', p.id);
    return shareEntryState(
      { kind: 'payment', origin: p.origin, deleted: false, posted: p.status === 'POSTED', customerId: p.customerId, currency: p.currency, grossMinor: p.amountMinor, creditedMinor: 0n, allocatedMinor: p.allocatedMinor, documented: docs.length > 0 },
      fromEntry.shareOf,
      this.liveAllocations(p.id),
      docs,
    );
  }

  /**
   * MUT-1481 (C3): a bundle receipt's Payments must each be a live Received a person captured, with no document yet, of
   * this client and currency, for its line's amount; together the document's gross (Postgres: lockBundleTx).
   */
  private bundleRefusal(input: IssueDocumentInput): IssueResult | null {
    const lines = lineInputsOf(input);
    const ids = lines.map((l) => l.paymentId).filter((id): id is string => !!id);
    if (ids.length === 0 || ids.length !== lines.length || new Set(ids).size !== ids.length) return { kind: 'entry_not_found' };
    let total = 0n;
    for (const line of lines) {
      const entry = this.entryState(input.organizationId, { kind: 'payment', id: line.paymentId! });
      if (!entry || entry.documented || !entry.posted || entry.origin !== 'CAPTURE') return { kind: 'entry_not_found' };
      if (entry.customerId !== input.customerId) return { kind: 'entry_mismatch', field: 'customer' };
      if (entry.currency !== input.currency) return { kind: 'entry_mismatch', field: 'currency' };
      if (entry.grossMinor !== line.amountMinor) return { kind: 'entry_mismatch', field: 'amount' };
      total += entry.grossMinor;
    }
    return total === input.composed.grossMinor ? null : { kind: 'entry_mismatch', field: 'amount' };
  }

  /** MUT-572: the issue's refusals (a replay included), without writing anything; null when it would issue. */
  private issueRefusal(input: IssueDocumentInput): IssueResult | null {
    const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === input.organizationId);
    const replay = docs.find((d) => d.requestKey === input.requestKey);
    if (replay) return { kind: 'issued', document: cloneIssued(replay), created: false };
    const lastDate = docs.filter((d) => d.docType === input.docType).reduce<string | null>((max, d) => (max === null || d.documentDate > max ? d.documentDate : max), null);
    if (lastDate !== null && lastDate > input.documentDate) return { kind: 'date_before_last', lastDate };
    if (input.customerId && this.custs.get(input.customerId)?.organizationId !== input.organizationId) return { kind: 'customer_not_found' };
    return null;
  }

  /**
   * MUT-660: a linked document: numbered and written like any other, linked to its entry, posting nothing. The entry's
   * version moves so a stale edit of it is caught.
   */
  /**
   * MUT-731 (ADR-284): the memory store has no rollback, so the documents cap is checked before anything is written;
   * `meterIssued` then records with the same cap (Postgres does both in the issue's transaction).
   */
  private documentCapRefusal(input: IssueDocumentInput, at: Date): IssueResult | null {
    if (!input.usage) return null;
    const cap = documentCapOf(input.usage, input);
    if (cap === null) return null;
    const used = this.usage.countNow(input.usage.subjectKey, usageMonthOf(at), 'DOCUMENTS');
    return used >= cap ? { kind: 'plan_limit', used, cap } : null;
  }

  /** MUT-731: the memory store's scan cap, checked before the flip (Postgres rolls the flip back instead). */
  private refuseAtScanCap(usage: UsageStamp, at: Date): void {
    const cap = hardCapOf(usage.plan, 'SCANS', usage.caps, usage.limits);
    if (cap === null) return;
    const used = this.usage.countNow(usage.subjectKey, usageMonthOf(at), 'SCANS');
    if (used >= cap) throw new UsageCapReached(used, cap);
  }

  private meterIssued(input: IssueDocumentInput, id: string, document: IssuedDocumentRecord, at: Date): void {
    if (!input.usage) return;
    const cap = documentCapOf(input.usage, input);
    for (const event of issueUsageEvents(input.usage, input, id, document.allocationSource, at)) this.usage.recordNow(event, event.kind === 'DOCUMENT_ISSUED' ? cap : null);
  }

  private issueLinked(input: IssueDocumentInput, at: Date, entry: EntryState, paysReceivableId: string | null = null): IssueResult {
    const refusal = fromEntryRefusal({ ok: true, customerId: entry.customerId, currency: entry.currency, amountMinor: entryAmount(entry) }, input);
    if (refusal) return refusal;
    const capped = this.documentCapRefusal(input, at);
    if (capped) return capped;
    const from = input.fromEntry!;
    const record = from.kind === 'receivable' ? this.recs.get(from.id)! : this.pays.get(from.id)!;
    record.version += 1;
    if ('updatedAt' in record) record.updatedAt = at;
    if (paysReceivableId) this.applyAllocations(this.pays.get(from.id)!, [{ receivableId: paysReceivableId, amountMinor: entry.grossMinor }], at, true);
    const number = this.takeIssuedNumber(input);
    const id = randomUUID();
    const document = this.writeIssued(input, at, id, number, { receivableId: from.kind === 'receivable' ? from.id : null, paymentId: from.kind === 'payment' ? from.id : null, creditId: null, shareReceivableId: from.kind === 'payment' ? (from.shareOf ?? null) : null });
    this.meterIssued(input, id, document, at);
    return { kind: 'issued', document, created: true };
  }

  private takeIssuedNumber(input: IssueDocumentInput): number {
    const counterKey = `${input.organizationId}:${input.docType}`;
    const counter = this.issuedCounterMap.get(counterKey) ?? { organizationId: input.organizationId, docType: input.docType, start: 1, next: 1 };
    this.issuedCounterMap.set(counterKey, { ...counter, next: counter.next + 1 });
    return counter.next;
  }

  private issueNow(input: IssueDocumentInput, at: Date): IssueResult {
    const { organizationId } = input;
    const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
    const replay = docs.find((d) => d.requestKey === input.requestKey);
    if (replay) return { kind: 'issued', document: cloneIssued(replay), created: false };
    const confirmed = otherConfirmedCountry(this.billingDetailsRows, organizationId, input.jurisdiction);
    if (confirmed) return { kind: 'country_changed', country: confirmed };
    const lastDate = docs.filter((d) => d.docType === input.docType).reduce<string | null>((max, d) => (max === null || d.documentDate > max ? d.documentDate : max), null);
    if (lastDate !== null && lastDate > input.documentDate) return { kind: 'date_before_last', lastDate };
    if (input.customerId && this.custs.get(input.customerId)?.organizationId !== organizationId) return { kind: 'customer_not_found' };
    const entry = input.fromEntry ? this.entryState(organizationId, input.fromEntry) : null;
    const mode = input.fromEntry ? fromEntryMode(entry, input.docType) : null;
    const linked = mode === 'link';
    const originalId = input.docType === 'CREDIT_NOTE' ? input.originalId : input.appliesToDocumentId;
    let originalReceivable: ReceivableRecord | null = null;
    /** MUT-2167 (ADR-642): the receipt's Received a 305 for that receipt links to (it posts nothing). */
    let documentsPaymentId: string | null = null;
    /** MUT-2835: the receipt's Received whose free rest a 305 is for: they pay the Owed it posts. */
    let restOf: PaymentRecord[] = [];
    /** MUT-2168 (ADR-642): the request's Owed a 305 for its open amount bills. */
    let billsShareOf: string | null = null;
    const requestFirst = originalId && invoicesEarlierDocument(input) ? docs.find((d) => d.id === originalId && d.docType === 'PAYMENT_REQUEST') : undefined;
    const creditsUnowed = input.docType === 'CREDIT_NOTE' ? docs.find((d) => d.id === originalId && hasNoOwnOwed(d)) : undefined;
    if (requestFirst) {
      const owed = requestFirst.receivableId ? this.recs.get(requestFirst.receivableId) : undefined;
      const refusal = requestInvoiceRefusal(
        {
          request: requestFirst,
          cancelled: this.issuedCancellations.has(requestFirst.id),
          coveredMinor: paymentRequestFacts(requestFirst.grossMinor, this.referringDocuments(organizationId, requestFirst.id), null).coveredMinor,
          owedOutstandingMinor: owed ? (owed.status === 'OPEN' ? outstanding(owed) : 0n) : null,
        },
        input,
      );
      if (refusal) return refusal;
      billsShareOf = requestFirst.receivableId;
    } else if (originalId && invoicesEarlierDocument(input)) {
      const receipt = docs.find((d) => d.id === originalId) ?? null;
      const paymentIds = receipt ? receiptPaymentIds(receipt) : [];
      const payments = paymentIds.flatMap((id) => this.pays.get(id) ?? []);
      const money = receiptMoneyOf(payments);
      const refusal = receiptInvoiceRefusal(
        {
          receipt,
          moneyStands: paymentIds.length > 0 && paymentIds.every((id) => this.pays.get(id)?.status === 'POSTED'),
          money,
          // MUT-2194: a 305 credit notes cover in full leaves the receipt without a tax document again.
          documented: docs.some((d) => d.docType === 'TAX_INVOICE' && d.receivableId === null && d.originalId === originalId && isLive({ grossMinor: d.grossMinor, creditedMinor: this.creditedOn(d) })),
        },
        input,
      );
      if (refusal) return refusal;
      if (invoicePostsOwed(money, [...this.allocs.values()].filter((a) => paymentIds.includes(a.paymentId)))) restOf = payments.filter((p) => freeMinor(p) > 0n);
      else documentsPaymentId = receipt!.paymentId ?? paymentIds[0]!;
    } else if (creditsUnowed) {
      // MUT-2194 (ADR-642 point 7): it posts nothing to the ledger, as the 305 it credits posted nothing.
      if (creditsUnowed.customerId !== input.customerId) return { kind: 'original_not_found' };
      const owed = creditsUnowed.shareReceivableId ? (this.recs.get(creditsUnowed.shareReceivableId) ?? null) : null;
      const refusal = noOwedCreditRefusal({ invoice: creditsUnowed, owed, creditedMinor: this.creditedOn(creditsUnowed) }, input);
      if (refusal) return refusal;
    } else if (originalId) {
      // MUT-662: a 320 or 400 may apply a live payment request; a credit note credits a tax invoice or (MUT-643) an
      // invoice-receipt.
      const credits = (d: IssuedDocumentRecord) => d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT';
      const original = docs.find((d) => d.id === originalId && (input.docType === 'CREDIT_NOTE' ? credits(d) : d.docType === 'TAX_INVOICE' || (d.docType === 'PAYMENT_REQUEST' && !this.issuedCancellations.has(d.id))));
      // MUT-2168: a 400 may pay a 305 that bills a request's share (its money lands on the request's Owed).
      const owedId = original ? (input.docType === 'CREDIT_NOTE' ? original.receivableId : owedOf(original)) : null;
      const r = owedId ? this.recs.get(owedId) : undefined;
      if (!original || !r || original.customerId !== input.customerId) return { kind: 'original_not_found' };
      if (original.docType === 'PAYMENT_REQUEST') {
        // MUT-2168: never more than its documents leave uncovered; nothing once a 305 billed the rest.
        const refusal = requestCoverRefusal(original.grossMinor, paymentRequestFacts(original.grossMinor, this.referringDocuments(organizationId, original.id), null).coveredMinor, input.composed.grossMinor);
        if (refusal) return refusal;
      }
      // MUT-2194: a request's 305 that a credit note covers in full takes no receipt: the money goes to the 300 again.
      if (input.docType !== 'CREDIT_NOTE' && billsRequestShare(original) && this.creditedOn(original) >= original.grossMinor) return { kind: 'exceeds_outstanding', outstandingMinor: 0n };
      const outstandingMinor = r.status === 'OPEN' ? outstanding(r) : 0n;
      if (linked) {
        // MUT-660: a linked document moves no money. MUT-2828: a payment that paid nothing yet pays what it names, when that owes it.
        const pays = linkedPays(entry) && original.currency === input.currency && input.composed.grossMinor <= outstandingMinor;
        return this.issueLinked(input, at, entry!, pays ? r.id : null);
      }
      if (input.docType === 'CREDIT_NOTE') {
        const notes = docs.filter((c) => c.docType === 'CREDIT_NOTE' && c.originalId === original.id);
        const noted = notes.reduce((sum, c) => sum + c.grossMinor, 0n);
        const rates = issuedUnderCore(original.jurisdictionPackVersion) ? ratesLeft(original, notes) : null;
        const refusal = creditNoteRefusal({ original, owed: r, creditedByNotesMinor: noted, outstandingMinor, rates }, input);
        if (refusal) return refusal;
      } else if (input.composed.grossMinor > outstandingMinor) {
        return { kind: 'exceeds_outstanding', outstandingMinor };
      }
      originalReceivable = r;
    }
    if (input.deliveryNoteId) {
      const note = docs.find((d) => d.id === input.deliveryNoteId);
      const refusal = deliveryNoteRefusal(note ? { docType: note.docType, customerId: note.customerId, cancelled: this.issuedCancellations.has(note.id) } : null, note ? this.invoicesOfNote(note) : [], input.customerId);
      if (refusal) return refusal;
    }
    const fromReceivable = input.fromEntry?.kind === 'receivable' ? this.recs.get(input.fromEntry.id) : undefined;
    const fromPayment = input.fromEntry?.kind === 'payment' ? this.pays.get(input.fromEntry.id) : undefined;
    if (input.fromEntry) {
      const refusal = fromEntryRefusal({ ok: mode !== null, customerId: entry?.customerId ?? null, currency: entry?.currency ?? '', amountMinor: entry ? entryAmount(entry) : 0n }, input);
      if (refusal) return refusal;
      if (linked) return this.issueLinked(input, at, entry!);
    }
    if (input.fromBundle) {
      const refusal = this.bundleRefusal(input);
      if (refusal) return refusal;
    }
    // MUT-1975 (ADR-627): a conversion's share, re-derived from the quote's live conversions now.
    let quoteCovers: bigint | null = null;
    if (input.fromQuote) {
      const share = this.quoteShareNow(organizationId, input.fromQuote);
      if ('kind' in share) return share;
      quoteCovers = share.coversMinor;
    }
    // MUT-2545 (ADR-764): the quote a new round replaces, refused as Postgres refuses under its lock.
    if (input.replacesQuoteId) {
      const facts = this.quoteFactsNow(organizationId, input.replacesQuoteId);
      const refused = facts ? roundRefusal({ ...facts, customerId: facts.quote.customerId, currency: facts.quote.currency }, input) : 'QUOTE_NOT_FOUND';
      if (refused) return { kind: 'round_refused', reason: refused };
    }
    // MUT-2008 (ADR-657): one document per schedule date.
    if (input.fromRepeat) {
      const issued = this.repeatSchedules.issuedDocumentOf(input.fromRepeat.scheduleId, input.fromRepeat.date);
      if (issued) return { kind: 'repeat_issued', documentId: issued };
    }
    const capped = this.documentCapRefusal(input, at);
    if (capped) return capped;
    // MUT-1452: nothing dated in a closed month, checked before the number is taken.
    // MUT-1177: a walk-in 320 posts its money to the profile's hidden walk-in client; the document names none.
    const walkInId = input.walkIn && input.docType === 'TAX_INVOICE_RECEIPT' ? walkInSalesCustomerIdOf(organizationId) : null;
    const ledgerInput = walkInId ? { ...input, customerId: walkInId } : input;
    const dated = ledgerPlan(ledgerInput, 0, restOf.length > 0);
    this.assertOpenMonths(organizationId, [
      dated.receivable && !fromReceivable ? dated.receivable.postingDate : null,
      ...(fromPayment || input.fromBundle ? [] : dated.payments.map((p) => p.receivedOn)),
      dated.credit?.effectiveDate,
      input.paidPart?.mode === 'REFUND' ? input.paidPart.refundedOn : null,
    ]);
    // Every check passed: from here on nothing refuses, so the number is never wasted.
    const number = this.takeIssuedNumber(input);
    const plan = ledgerPlan(ledgerInput, number, restOf.length > 0);
    const id = randomUUID();
    if (walkInId && !this.custs.has(walkInId)) this.custs.set(walkInId, walkInSalesCustomer(organizationId, at));
    let receivableId: string | null = null;
    let paymentId: string | null = documentsPaymentId;
    let creditId: string | null = null;
    if (plan.receivable && fromReceivable) {
      // I1-a: the recorded Owed becomes the document's, with the document's VAT split.
      const { netMinor, vatMinor, grossMinor, vatTreatment, vatRateBasisPoints, title, dueDate, postingDate } = plan.receivable;
      Object.assign(fromReceivable, { netMinor, vatMinor, grossMinor, vatTreatment, vatRateBasisPoints, title, dueDate, postingDate, origin: 'ISSUED_DOCUMENT', originId: id, pricesIncludeVat: null, version: fromReceivable.version + 1 });
      receivableId = fromReceivable.id;
    } else if (plan.receivable) {
      const { title, ...rest } = plan.receivable;
      // MUT-662: a payment request's Owed is an ordinary one (ADJUSTMENT, no origin id): cancelling the request leaves it.
      receivableId = this.newReceivable({ ...rest, title, organizationId, projectId: input.projectId ?? null, agreementId: null, originId: rest.origin === 'ISSUED_DOCUMENT' ? id : null, postedAt: at, createdByUserId: input.createdByUserId }).id;
    }
    for (const p of restOf) this.applyAllocations(p, [{ receivableId: receivableId!, amountMinor: freeMinor(p) }], at, true);
    const lineLinks: Array<{ paymentId: string | null; chequeId: string | null }> = [];
    if (plan.payments.length > 0 && fromPayment) {
      // I1-a: the captured Received becomes the document's and pays its Owed (320) or the invoice it names (400).
      const planned = plan.payments[0]!;
      const target = planned.allocate === 'own' ? receivableId : planned.allocate === 'applies' ? (originalReceivable?.id ?? null) : null;
      Object.assign(fromPayment, { origin: 'ISSUED_DOCUMENT', version: fromPayment.version + 1, updatedAt: at });
      if (target) this.applyAllocations(fromPayment, [{ receivableId: target, amountMinor: fromPayment.amountMinor }], at, true);
      paymentId = fromPayment.id;
    } else if (plan.payments.length > 0 && input.fromBundle) {
      // MUT-1481 (C3, ADR-260 d9): the bundle's Payments become the receipt's; nothing new is posted, their allocations stay.
      for (const line of lineInputsOf(input)) {
        const p = this.pays.get(line.paymentId!)!;
        Object.assign(p, { origin: 'ISSUED_DOCUMENT', version: p.version + 1, updatedAt: at });
        lineLinks.push({ paymentId: p.id, chequeId: line.chequeId ?? null });
      }
      paymentId = lineLinks[0]?.paymentId ?? null;
    } else if (plan.payments.length > 0) {
      // MUT-1481 (L3): one Payment per line, each with its own method (one write: the memory store's transaction).
      for (const planned of plan.payments) {
        const { allocate, ...p } = planned;
        const target = allocate === 'own' ? receivableId : allocate === 'applies' ? (originalReceivable?.id ?? null) : null;
        const payment = this.insertPayment(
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
          at,
          true,
        ).payment;
        const cheque = p.cheque ? [...this.chequeMap.values()].find((c) => c.paymentId === payment.id) : undefined;
        lineLinks.push({ paymentId: payment.id, chequeId: cheque?.id ?? null });
      }
      paymentId = lineLinks[0]?.paymentId ?? null;
    }
    let refundId: string | null = null;
    if (plan.credit && originalReceivable) {
      // MUT-643 (D2, D3): what the credit reaches past what is still owed comes back off the newest allocations first.
      const { paidPartMinor } = splitCredit(originalReceivable, plan.credit.amountMinor);
      if (paidPartMinor > 0n) refundId = this.releasePaidPart(input, originalReceivable, paidPartMinor, id, at);
      const credit: CreditRecord = { id: randomUUID(), organizationId, receivableId: originalReceivable.id, ...plan.credit, reasonCode: plan.credit.reasonCode ?? null, requestId: input.requestId, createdAt: at };
      this.credits.set(credit.id, credit);
      originalReceivable.creditedMinor += plan.credit.amountMinor;
      settle(originalReceivable);
      creditId = credit.id;
    }
    const document = this.writeIssued(input, at, id, number, { receivableId, paymentId, creditId, refundId, lineLinks, shareReceivableId: billsShareOf });
    // MUT-735 (ADR-281): metered after the document, with no await in between (the memory store's transaction).
    this.meterIssued(input, id, document, at);
    if (input.fromQuote && quoteCovers !== null) this.writeQuoteConversion(input, id, quoteCovers, at);
    if (input.fromRepeat) this.repeatSchedules.markIssued({ organizationId, scheduleId: input.fromRepeat.scheduleId, date: input.fromRepeat.date, documentId: id, at });
    return { kind: 'issued', document, created: true };
  }

  /**
   * MUT-643 (D3, D5): releases the paid part off the Owed's live allocations (newest first; a partial release leaves a
   * smaller live row with the released row's own createdAt, as MUT-444 does), then either leaves it on the payments
   * (KEEP) or records it going back to the client (REFUND), which counts in the payments' allocatedMinor again.
   */
  private releasePaidPart(input: IssueDocumentInput, owed: ReceivableRecord, paidPartMinor: bigint, documentId: string, at: Date): string | null {
    const live = [...this.allocs.values()].filter((a) => a.receivableId === owed.id && !a.releasedAt && this.pays.get(a.paymentId)?.status === 'POSTED');
    const given = new Map<string, bigint>();
    for (const { allocation, releaseMinor } of planRelease(live, paidPartMinor)) {
      const row = this.allocs.get(allocation.id)!;
      row.releasedAt = at;
      if (releaseMinor < row.amountMinor) {
        const kept: AllocationRecord = { id: randomUUID(), organizationId: row.organizationId, paymentId: row.paymentId, receivableId: row.receivableId, amountMinor: row.amountMinor - releaseMinor, createdAt: row.createdAt };
        this.allocs.set(kept.id, kept);
      }
      given.set(row.paymentId, (given.get(row.paymentId) ?? 0n) + releaseMinor);
    }
    owed.paidMinor -= paidPartMinor;
    const choice = input.paidPart!;
    for (const [paymentId, releasedMinor] of given) {
      const p = this.pays.get(paymentId)!;
      const back = choice.mode === 'REFUND' ? releasedMinor : 0n;
      Object.assign(p, { allocatedMinor: p.allocatedMinor - releasedMinor + back, version: p.version + 1, updatedAt: at });
    }
    if (choice.mode !== 'REFUND') return null;
    const refund: RefundRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      customerId: owed.customerId,
      currency: owed.currency,
      amountMinor: paidPartMinor,
      refundedOn: choice.refundedOn,
      method: choice.method,
      reference: choice.reference,
      issuedDocumentId: documentId,
      requestId: input.requestId,
      createdByUserId: input.createdByUserId,
      createdAt: at,
      sources: [...given].map(([paymentId, amountMinor]) => ({ paymentId, amountMinor })),
    };
    this.refundMap.set(refund.id, refund);
    return refund.id;
  }

  /** MUT-2836: money put on an invoice (null: now) after a credit note freed it moves no earlier month's VAT (`vatMonthsMovedTx`). */
  private countsFromPut(payment: PaymentRecord, putAt: Date | null): boolean {
    const ended = [...this.allocs.values()].filter((a) => a.paymentId === payment.id && a.releasedAt);
    const notes = [...this.issuedDocMap.values()].filter((d) => d.organizationId === payment.organizationId && d.docType === 'CREDIT_NOTE');
    const freedAt = freedByCreditNoteAt(allocationHistoryOf(ended.map((a) => ({ ...a, bouncedOn: null })), notes.map((n) => n.issuedAt)));
    return freedAt !== null && (putAt === null || putAt.getTime() > freedAt);
  }

  /** MUT-643 (D8): a payment a refund drew on. */
  private hasRefundSource(paymentId: string): boolean {
    return [...this.refundMap.values()].some((f) => f.sources.some((x) => x.paymentId === paymentId));
  }

  readonly refunds: RefundRepository = {
    list: async (organizationId, filter) =>
      [...this.refundMap.values()]
        .filter(
          (f) =>
            f.organizationId === organizationId &&
            (filter.customerId === undefined || f.customerId === filter.customerId) &&
            (filter.currency === undefined || f.currency === filter.currency) &&
            (filter.paymentIds === undefined || f.sources.some((x) => filter.paymentIds!.includes(x.paymentId))) &&
            (filter.from === undefined || f.refundedOn >= filter.from) &&
            (filter.to === undefined || f.refundedOn <= filter.to),
        )
        .sort((x, y) => x.refundedOn.localeCompare(y.refundedOn) || x.createdAt.getTime() - y.createdAt.getTime() || x.id.localeCompare(y.id))
        .map((f) => ({ ...f, sources: f.sources.map((x) => ({ ...x })) })),
  };

  /** MUT-1481: per payment line, the Payment it stands on and its cheque (a captured Received's one line: that payment). */
  private lineLinksOf(links: { paymentId: string | null; lineLinks?: Array<{ paymentId: string | null; chequeId: string | null }> }): Array<{ paymentId: string | null; chequeId: string | null }> {
    if (links.lineLinks && links.lineLinks.length > 0) return links.lineLinks;
    if (!links.paymentId) return [];
    const cheque = [...this.chequeMap.values()].find((c) => c.paymentId === links.paymentId);
    return [{ paymentId: links.paymentId, chequeId: cheque?.id ?? null }];
  }

  private writeIssued(
    input: IssueDocumentInput,
    at: Date,
    id: string,
    number: number,
    links: Pick<IssuedDocumentRecord, 'receivableId' | 'paymentId' | 'creditId'> & { refundId?: string | null; shareReceivableId?: string | null; lineLinks?: Array<{ paymentId: string | null; chequeId: string | null }> },
  ): IssuedDocumentRecord {
    const { organizationId } = input;
    const { receivableId, paymentId, creditId } = links;
    const { composed } = input;
    const document: IssuedDocumentRecord = {
      id,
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
      originalId: input.originalId ?? input.appliesToDocumentId ?? input.deliveryNoteId ?? null,
      paymentDetails: input.payment ? { ...input.payment } : null,
      paymentLines: paymentLineRows(lineInputsOf(input), this.lineLinksOf(links)),
      // MUT-1322 (ADR-705): set only when there is some (records before it read absent as none).
      ...((input.withheldMinor ?? 0n) > 0n ? { withheldMinor: input.withheldMinor!, withholdingRateBp: input.withholdingRateBp ?? null } : {}),
      allocationNumber: input.allocationNumber,
      allocationSource: input.allocationNumber ? (input.allocationSource ?? 'API') : null,
      receivableId,
      paymentId,
      shareReceivableId: links.shareReceivableId ?? null,
      creditId,
      refundId: links.refundId ?? null,
      projectId: input.projectId ?? null,
      coreVersion: input.coreVersion,
      jurisdiction: input.jurisdiction,
      jurisdictionPackVersion: input.jurisdictionPackVersion,
      createdByUserId: input.createdByUserId,
      requestKey: input.requestKey,
      dueDate: input.dueDate,
      validUntil: input.validUntil ?? null,
      ...this.roundColumns(input),
      exitTime: input.exitTime ?? null,
      customerOrderRef: input.customerOrderRef ?? null,
      hasIqr: input.hasIqr === true,
      device: input.device ? { ...input.device } : null,
      ...fxColumnsOf(composed, input.vatTreatment),
      lines: composed.lines.map((l, i) => ({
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
      })),
    };
    this.issuedDocMap.set(id, cloneIssued(document));
    lockMemoryBillingCountry(this.billingDetailsRows, document.organizationId, at);
    // MUT-2568: it has its invoice now, so the "not for invoice" mark goes.
    if (input.deliveryNoteId) this.noteMarks.delete(input.deliveryNoteId);
    const clearance = clearanceOf(document);
    if (clearance) this.issuedClearances.set(id, [{ id: randomUUID(), organizationId: document.organizationId, documentId: id, ...clearance, createdAt: at }]);
    return document;
  }

  /** MUT-2545: a new round's place in its chain; null on round 1 and every other document. */
  private roundColumns({ replacesQuoteId }: IssueDocumentInput): Pick<IssuedDocumentRecord, 'quoteReplacesId' | 'quoteRootId' | 'quoteRound'> {
    const previous = replacesQuoteId ? this.issuedDocMap.get(replacesQuoteId) : undefined;
    return previous ? { quoteReplacesId: previous.id, quoteRootId: previous.quoteRootId ?? previous.id, quoteRound: (previous.quoteRound ?? 1) + 1 } : { quoteReplacesId: null, quoteRootId: null, quoteRound: null };
  }

  /** MUT-314 (ADR-248): the same rules as the entries feed and `listReadyByExpenseIds`, counted. */
  readonly periodPack: PeriodPackRepository = {
    estimate: async (organizationId, bounds, asOf) => {
      const inBounds = (day: string) => (bounds.occurredFrom === undefined || day >= bounds.occurredFrom) && day < bounds.occurredBefore;
      const logged = (at: Date) => at.getTime() <= asOf.getTime();
      const expenses = new Set(
        [...this.exps.values()]
          .filter((e) => e.organizationId === organizationId && !e.deletedAt && e.approval !== 'TO_REVIEW' && inBounds(e.occurredOn) && logged(e.createdAt) && (!bounds.expensesWithReceipt || this.hasReadyReceipt(e.id)))
          .map((e) => e.id),
      );
      const income = [...this.pays.values()].filter((p) => p.organizationId === organizationId && p.status === 'POSTED' && inBounds(p.receivedOn) && logged(p.createdAt)).length;
      const receipts = [...this.expReceipts.values()].filter((r) => r.expenseId !== null && expenses.has(r.expenseId) && r.status === 'READY' && !r.deletedAt && logged(r.createdAt));
      return { expenses: expenses.size, income, receipts: receipts.length, receiptBytes: receipts.reduce((sum, r) => sum + r.sizeBytes, 0) };
    },
    names: async (organizationId, ids) => {
      const pick = <T extends { id: string }>(rows: Iterable<T>, wanted: ReadonlySet<string>, name: (row: T) => string, mine: (row: T) => boolean) =>
        new Map([...rows].filter((row) => wanted.has(row.id) && mine(row)).map((row) => [row.id, name(row)] as const));
      return {
        customers: pick(this.custs.values(), ids.customers, (c) => c.name, (c) => c.organizationId === organizationId),
        projects: pick(this.projs.values(), ids.projects, (p) => p.name, (p) => p.organizationId === organizationId),
        vendors: pick(this.vendorMap.values(), ids.vendors, (v) => v.canonicalName, (v) => v.organizationId === organizationId),
        users: pick(this.people.values(), ids.users, (u) => u.displayName, () => true),
      };
    },
  };

  /**
   * MUT-560 (ADR-247). Every method is synchronous inside, so each is one step under the store's single thread: the
   * viewer cap and the failed-PIN count can't be raced past, as the row locks guarantee in Postgres.
   */
  readonly shareLinks: ShareLinkRepository = {
    create: async (input) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('share_links.organizationId');
      const live = [...this.shareLinkMap.values()].filter((l) => l.organizationId === input.organizationId && l.revokedAt === null && l.expiresAt > input.at).length;
      if (live >= input.max) return { kind: 'limit', count: live };
      if ([...this.shareLinkMap.values()].some((l) => l.tokenDigest === input.tokenDigest)) throw new UniqueViolation('share_links.tokenDigest');
      const link: ShareLinkRecord = {
        id: input.id, organizationId: input.organizationId, createdByUserId: input.createdByUserId, tokenDigest: input.tokenDigest, pinHash: input.pinHash,
        period: input.period, periodFrom: input.periodFrom, periodTo: input.periodTo, expiresAt: input.expiresAt,
        failedPinAttempts: 0, lockedAt: null, revokedAt: null, lastOpenedAt: null, createdAt: input.at,
      };
      this.shareLinkMap.set(link.id, link);
      this.pushEvents(input.auditFor({ ...link }), input.at);
      return { kind: 'created', link: { ...link } };
    },
    findByTokenDigest: async (tokenDigest) => {
      const link = [...this.shareLinkMap.values()].find((l) => l.tokenDigest === tokenDigest);
      return link ? { ...link, viewers: this.shareLinkViewerCount(link.id) } : null;
    },
    findViewerByDigest: async (tokenDigest) => {
      const viewer = [...this.shareLinkViewerMap.values()].find((v) => v.tokenDigest === tokenDigest);
      const link = viewer ? this.shareLinkMap.get(viewer.shareLinkId) : undefined;
      return viewer && link ? { viewer: { ...viewer }, link: { ...link } } : null;
    },
    listRecentByOrganization: async (organizationId, since) =>
      [...this.shareLinkMap.values()]
        .filter((l) => l.organizationId === organizationId && (l.revokedAt === null || l.revokedAt > since) && l.expiresAt > since)
        .sort(compareByCreatedAtThenId)
        .map((l) => ({ ...l, viewers: this.shareLinkViewerCount(l.id) })),
    recordFailedPin: async ({ linkId, at, maxAttempts, lockAudit }) => {
      const link = this.shareLinkMap.get(linkId);
      if (!link || link.lockedAt !== null) return null;
      link.failedPinAttempts += 1;
      const locked = link.failedPinAttempts >= maxAttempts;
      if (locked) {
        link.lockedAt = at;
        this.pushEvents(lockAudit({ ...link }), at);
      }
      return { failedPinAttempts: link.failedPinAttempts, locked };
    },
    addOrRotateViewer: async (input) => {
      const link = this.shareLinkMap.get(input.linkId);
      if (!link || link.revokedAt !== null || link.lockedAt !== null || link.expiresAt <= input.at) return { kind: 'unusable' };
      if ([...this.shareLinkViewerMap.values()].some((v) => v.tokenDigest === input.tokenDigest)) throw new UniqueViolation('share_link_viewers.tokenDigest');
      const returning = input.previousTokenDigest === null ? undefined : [...this.shareLinkViewerMap.values()].find((v) => v.shareLinkId === link.id && v.tokenDigest === input.previousTokenDigest);
      link.lastOpenedAt = input.at;
      if (returning) {
        Object.assign(returning, { tokenDigest: input.tokenDigest, accessExpiresAt: input.accessExpiresAt });
        return { kind: 'rotated', viewer: { ...returning } };
      }
      if (input.previousTokenDigest !== null) return { kind: 'stale' };
      const count = this.shareLinkViewerCount(link.id);
      if (count >= input.max) return { kind: 'limit' };
      const viewer: ShareLinkViewerRecord = { id: randomUUID(), shareLinkId: link.id, tokenDigest: input.tokenDigest, accessExpiresAt: input.accessExpiresAt, lastViewedAt: null, createdAt: input.at };
      this.shareLinkViewerMap.set(viewer.id, viewer);
      this.pushEvents(input.auditFor({ ...viewer }, count + 1), input.at);
      return { kind: 'added', viewer: { ...viewer }, viewerNumber: count + 1 };
    },
    revoke: async ({ organizationId, linkId, at, auditFor }) => {
      const link = this.shareLinkMap.get(linkId);
      if (!link || link.organizationId !== organizationId || link.revokedAt !== null || link.expiresAt <= at) return null;
      link.revokedAt = at;
      this.pushEvents(auditFor({ ...link }), at);
      return { ...link };
    },
    touchOpened: async ({ linkId, at }) => {
      const link = this.shareLinkMap.get(linkId);
      if (link) link.lastOpenedAt = at;
    },
    touchViewer: async ({ viewerId, at }) => {
      const viewer = this.shareLinkViewerMap.get(viewerId);
      if (viewer) viewer.lastViewedAt = at;
    },
    deleteEndedViewers: async ({ endedBefore }) => {
      const before = (d: Date | null) => d !== null && d < endedBefore;
      let deleted = 0;
      for (const [id, viewer] of this.shareLinkViewerMap) {
        const link = this.shareLinkMap.get(viewer.shareLinkId);
        if (link && (before(link.revokedAt) || before(link.lockedAt) || before(link.expiresAt))) {
          this.shareLinkViewerMap.delete(id);
          deleted++;
        }
      }
      return deleted;
    },
  };

  readonly statementLinks: StatementLinkRepository = {
    create: async (input) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('statement_links.organizationId');
      const live = this.liveStatementLink(input.organizationId, input.customerId, input.currency);
      if (live) return { kind: 'existing', link: { ...live } };
      if ([...this.statementLinkMap.values()].some((l) => l.tokenDigest === input.tokenDigest)) throw new UniqueViolation('statement_links.tokenDigest');
      const link: StatementLinkRecord = {
        id: input.id, organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, language: input.language,
        tokenDigest: input.tokenDigest, createdByUserId: input.createdByUserId, createdAt: input.at, revokedAt: null, openCount: 0, lastOpenedAt: null,
        payMethodIds: null, payDetailsUntil: null,
      };
      this.statementLinkMap.set(link.id, link);
      return { kind: 'created', link: { ...link } };
    },
    listLive: async (organizationId, customerId) =>
      [...this.statementLinkMap.values()].filter((l) => l.organizationId === organizationId && l.customerId === customerId && l.revokedAt === null).sort(compareByCreatedAtThenId).map((l) => ({ ...l })),
    getById: async (organizationId, id) => {
      const link = this.statementLinkMap.get(id);
      return link && link.organizationId === organizationId ? { ...link } : null;
    },
    findLive: async (organizationId, customerId, currency) => {
      const link = this.liveStatementLink(organizationId, customerId, currency);
      return link ? { ...link } : null;
    },
    findByTokenDigest: async (tokenDigest) => {
      const link = [...this.statementLinkMap.values()].find((l) => l.tokenDigest === tokenDigest);
      return link ? { ...link } : null;
    },
    revoke: async ({ organizationId, id, at }) => {
      const link = this.statementLinkMap.get(id);
      if (!link || link.organizationId !== organizationId || link.revokedAt !== null) return null;
      link.revokedAt = at;
      return { ...link };
    },
    restore: async ({ organizationId, id }) => {
      const link = this.statementLinkMap.get(id);
      if (!link || link.organizationId !== organizationId || link.revokedAt === null) return { kind: 'gone' };
      if (this.liveStatementLink(link.organizationId, link.customerId, link.currency)) return { kind: 'conflict' };
      link.revokedAt = null;
      return { kind: 'restored', link: { ...link } };
    },
    recordOpen: async ({ id, at }) => {
      const link = this.statementLinkMap.get(id);
      if (!link) return;
      link.openCount += 1;
      link.lastOpenedAt = at;
    },
    setPay: async ({ organizationId, id, payMethodIds, payDetailsUntil, language }) => {
      const link = this.statementLinkMap.get(id);
      if (!link || link.organizationId !== organizationId || link.revokedAt !== null) return null;
      link.payMethodIds = [...payMethodIds];
      link.payDetailsUntil = payDetailsUntil;
      if (language !== undefined) link.language = language;
      return { ...link, payMethodIds: [...payMethodIds] };
    },
  };

  /** MUT-2274: the live set in order. */
  private livePayMethods(organizationId: string): PayMethodRecord[] {
    return [...this.payMethodMap.values()].filter((m) => m.organizationId === organizationId && m.archivedAt === null).sort((a, b) => a.position - b.position).map((m) => ({ ...m }));
  }

  readonly payMethods: PayMethodRepository = {
    get: async (organizationId) => ({ version: this.payMethodVersions.get(organizationId) ?? 1, methods: this.livePayMethods(organizationId) }),
    replace: async ({ organizationId, methods, expectedVersion, userId, at }) => {
      if (!this.orgs.has(organizationId)) return { kind: 'not_found' };
      const version = this.payMethodVersions.get(organizationId) ?? 1;
      if (version !== expectedVersion) return { kind: 'stale', record: { version, methods: this.livePayMethods(organizationId) } };
      const live = new Map(this.livePayMethods(organizationId).map((m) => [m.kind, m]));
      const kept = new Set(methods.map((m) => m.kind));
      for (const old of live.values()) if (!kept.has(old.kind)) this.payMethodMap.set(old.id, { ...old, archivedAt: at, updatedAt: at });
      methods.forEach((input, position) => {
        const old = live.get(input.kind);
        const consentMoved = input.kind === 'BANK_TRANSFER' && old?.paymentAccountId !== input.paymentAccountId;
        const row: PayMethodRecord = {
          id: old?.id ?? randomUUID(),
          organizationId,
          kind: input.kind,
          position,
          onByDefault: input.onByDefault,
          paymentAccountId: input.paymentAccountId,
          url: input.url,
          chequePayee: input.chequePayee,
          officeHours: input.officeHours,
          bankSharedConfirmedAt: input.kind !== 'BANK_TRANSFER' ? null : consentMoved ? at : (old?.bankSharedConfirmedAt ?? at),
          bankSharedConfirmedByUserId: input.kind !== 'BANK_TRANSFER' ? null : consentMoved ? userId : (old?.bankSharedConfirmedByUserId ?? userId),
          archivedAt: null,
          createdAt: old?.createdAt ?? at,
          updatedAt: at,
        };
        this.payMethodMap.set(row.id, row);
      });
      this.payMethodVersions.set(organizationId, version + 1);
      return { kind: 'updated', record: { version: version + 1, methods: this.livePayMethods(organizationId) } };
    },
  };

  readonly customerPayMethods: CustomerPayMethodsRepository = {
    get: async (organizationId, customerId) => {
      const row = this.customerPayMethodMap.get(customerId);
      return row && row.organizationId === organizationId ? { ...row, payMethodIds: [...row.payMethodIds] } : null;
    },
    set: async ({ organizationId, customerId, payMethodIds, userId, at }) => {
      const customer = this.custs.get(customerId);
      if (!customer || customer.organizationId !== organizationId || customer.status !== 'ACTIVE') return null;
      const row: CustomerPayMethodsRecord = { customerId, organizationId, payMethodIds: [...payMethodIds], updatedAt: at, updatedByUserId: userId };
      this.customerPayMethodMap.set(customerId, row);
      return { ...row, payMethodIds: [...payMethodIds] };
    },
    clear: async (organizationId, customerId) => {
      const row = this.customerPayMethodMap.get(customerId);
      if (!row || row.organizationId !== organizationId) return false;
      this.customerPayMethodMap.delete(customerId);
      return true;
    },
  };

  readonly quoteLinks: QuoteLinkRepository = {
    create: async (input) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('quote_links.organizationId');
      const live = this.liveQuoteLink(input.organizationId, input.quoteId);
      if (live) return { kind: 'existing', link: { ...live } };
      if ([...this.quoteLinkMap.values()].some((l) => l.tokenDigest === input.tokenDigest)) throw new UniqueViolation('quote_links.tokenDigest');
      const link: QuoteLinkRecord = { id: input.id, organizationId: input.organizationId, quoteId: input.quoteId, tokenDigest: input.tokenDigest, createdByUserId: input.createdByUserId, createdAt: input.at, revokedAt: null, openCount: 0, lastOpenedAt: null };
      this.quoteLinkMap.set(link.id, link);
      return { kind: 'created', link: { ...link } };
    },
    findLive: async (organizationId, quoteIds) => {
      const [link] = quoteIds
        .flatMap((id) => this.liveQuoteLink(organizationId, id) ?? [])
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
      return link ? { ...link } : null;
    },
    findByTokenDigest: async (tokenDigest) => {
      const link = [...this.quoteLinkMap.values()].find((l) => l.tokenDigest === tokenDigest);
      return link ? { ...link } : null;
    },
    revokeLive: async ({ organizationId, quoteIds, at }) => {
      const live = [...new Set(quoteIds)].flatMap((id) => this.liveQuoteLink(organizationId, id) ?? []);
      for (const link of live) link.revokedAt = at;
      return live.length;
    },
    recordOpen: async ({ id, at }) => {
      const link = this.quoteLinkMap.get(id);
      if (!link) return;
      link.openCount += 1;
      link.lastOpenedAt = at;
    },
    acceptancesOf: async (organizationId, quoteIds) => {
      const out = new Map<string, QuoteAcceptanceRecord>();
      for (const id of quoteIds) {
        const a = this.quoteAcceptanceMap.get(id);
        if (a && a.organizationId === organizationId) out.set(id, { ...a });
      }
      return out;
    },
    accept: async (input) => {
      const facts = this.quoteFactsNow(input.organizationId, input.quoteId);
      if (!facts) throw new ForeignKeyViolation('quote_acceptances.quoteId');
      const existing = this.quoteAcceptanceMap.get(input.quoteId);
      if (existing) return { kind: 'existing', acceptance: { ...existing } };
      const refused = acceptRefusal(facts);
      if (refused) return { kind: 'refused', reason: refused };
      this.quoteAcceptanceMap.set(input.quoteId, { ...input });
      return { kind: 'created', acceptance: { ...input } };
    },
    removeOwnerAcceptance: async (organizationId, quoteId) => {
      const a = this.quoteAcceptanceMap.get(quoteId);
      if (!a || a.organizationId !== organizationId || a.source !== 'OWNER') return false;
      this.quoteAcceptanceMap.delete(quoteId);
      return true;
    },
    requestChanges: async (input) => {
      const facts = this.quoteFactsNow(input.organizationId, input.quoteId);
      if (!facts) throw new ForeignKeyViolation('quote_change_requests.quoteId');
      const before = this.changeRequests(input.quoteId);
      const same = before.find((r) => r.note === input.note);
      if (same) return { kind: 'existing', request: { ...same } };
      const refused = changeRequestRefusal({ ...facts, requests: before.length });
      if (refused) return { kind: 'refused', reason: refused };
      const request = { ...input, createdAt: afterLast(before, input.createdAt) };
      this.quoteChangeRequestMap.set(input.id, request);
      return { kind: 'created', request: { ...request } };
    },
    changeRequestsOf: async (organizationId, quoteIds) => {
      const out = new Map<string, QuoteChangeRequestRecord[]>();
      for (const id of quoteIds) {
        const rows = this.changeRequests(id).filter((r) => r.organizationId === organizationId);
        if (rows.length > 0) out.set(id, rows.map((r) => ({ ...r })));
      }
      return out;
    },
  };

  /** Oldest first. */
  private changeRequests(quoteId: string): QuoteChangeRequestRecord[] {
    return [...this.quoteChangeRequestMap.values()].filter((r) => r.quoteId === quoteId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  }

  private liveQuoteLink(organizationId: string, quoteId: string): QuoteLinkRecord | undefined {
    return [...this.quoteLinkMap.values()].find((l) => l.organizationId === organizationId && l.quoteId === quoteId && l.revokedAt === null);
  }

  private liveStatementLink(organizationId: string, customerId: string, currency: string): StatementLinkRecord | undefined {
    return [...this.statementLinkMap.values()].find((l) => l.organizationId === organizationId && l.customerId === customerId && l.currency === currency && l.revokedAt === null);
  }

  private shareLinkViewerCount(linkId: string): number {
    return [...this.shareLinkViewerMap.values()].filter((v) => v.shareLinkId === linkId).length;
  }

  readonly features: FeaturesRepository = {
    // Review D2: only names the code knows; a retired name is simply off.
    activeFor: async (userId) =>
      [...this.featureGrants.values()]
        .filter((g) => g.userId === userId && g.revokedAt === null && isGrantName(g.feature))
        .map((g) => g.feature)
        .sort(),
    grant: async ({ userId, feature, grantedBy, reason, at, audit }) => {
      if (!this.people.has(userId)) throw new ForeignKeyViolation('user_feature_grants.userId');
      const key = `${userId}:${feature}`;
      const existing = this.featureGrants.get(key);
      if (existing && existing.revokedAt === null) return { grant: { ...existing }, granted: false };
      const grant: UserFeatureRecord = { userId, feature, grantedBy, grantedAt: at, revokedAt: null };
      this.featureGrants.set(key, grant);
      this.featureReasons.set(key, reason ?? null);
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { grant: { ...grant }, granted: true };
    },
    revoke: async ({ userId, feature, at, audit, agentGrants }) => {
      const grant = this.featureGrants.get(`${userId}:${feature}`);
      const revoked = grant !== undefined && grant.revokedAt === null;
      if (grant && revoked) {
        grant.revokedAt = at;
        this.pushEvents(audit, at);
      }
      // MUT-434 AC7 (OV10): the grants go in the same step, even if the flag was already off.
      const agentGrantsRevoked = agentGrants ? this.revokeOAuthGrantsWhere((g) => g.userId === userId && this.isAgentGrant(g), 'feature_revoked', at) : 0;
      if (agentGrantsRevoked > 0) this.pushEvents(agentGrants?.audit ?? [], at);
      return { revoked, agentGrantsRevoked };
    },
    turnOff: async ({ userId, feature, by, reason, at, audit, agentGrants }) => {
      if (!this.people.has(userId)) throw new ForeignKeyViolation('user_feature_grants.userId');
      const key = `${userId}:${feature}`;
      const existing = this.featureGrants.get(key);
      const changed = !existing || existing.revokedAt !== null || existing.grantedBy === SELF_GRANTED_BY;
      if (changed) {
        this.featureGrants.set(key, { userId, feature, grantedBy: by, grantedAt: at, revokedAt: null });
        this.featureReasons.set(key, reason);
        this.pushEvents(audit, at);
      }
      const agentGrantsRevoked = agentGrants ? this.revokeOAuthGrantsWhere((g) => g.userId === userId && this.isAgentGrant(g), 'feature_revoked', at) : 0;
      if (agentGrantsRevoked > 0) this.pushEvents(agentGrants?.audit ?? [], at);
      return { changed, agentGrantsRevoked };
    },
    offs: async (userId) =>
      [...this.featureGrants.entries()]
        .filter(([, g]) => g.revokedAt === null && featureOfOffKey(g.feature) !== null && (userId === undefined || g.userId === userId))
        .map(([key, g]) => ({ userId: g.userId, feature: g.feature, by: g.grantedBy, reason: this.featureReasons.get(key) ?? null, since: g.grantedAt }))
        .sort((a, b) => a.since.getTime() - b.since.getTime() || a.feature.localeCompare(b.feature)),
    setAgentAccess: async ({ userId, on, at, audit, agentGrants }) => {
      if (!this.people.has(userId)) throw new ForeignKeyViolation('user_feature_grants.userId');
      const key = `${userId}:agent_access_off`;
      const existing = this.featureGrants.get(key);
      const held = existing !== undefined && existing.revokedAt === null;
      let changed = false;
      // MUT-2621: the person's switch lifts only what it set; an operator's off stays.
      if (on && existing && held && existing.grantedBy === SELF_GRANTED_BY) {
        existing.revokedAt = at;
        changed = true;
      } else if (!on && !held) {
        this.featureGrants.set(key, { userId, feature: 'agent_access_off', grantedBy: SELF_GRANTED_BY, grantedAt: at, revokedAt: null });
        this.featureReasons.set(key, null);
        changed = true;
      }
      if (changed) this.pushEvents(audit, at);
      // The agents go in the same step, even when the flag was already on.
      const agentGrantsRevoked = on ? 0 : this.revokeOAuthGrantsWhere((g) => g.userId === userId && this.isAgentGrant(g), 'switch_off', at);
      if (agentGrantsRevoked > 0) this.pushEvents(agentGrants.audit, at);
      return { changed, agentGrantsRevoked };
    },
    // Rows whose person is gone stay listed (email ''), so a purge that forgot them shows here (C1).
    holders: async (feature) =>
      [...this.featureGrants.values()]
        .filter((g) => g.feature === feature && g.revokedAt === null && isFeature(g.feature))
        .sort((a, b) => a.grantedAt.getTime() - b.grantedAt.getTime() || a.userId.localeCompare(b.userId))
        .map((g) => ({ userId: g.userId, email: this.people.get(g.userId)?.email ?? '', grantedAt: g.grantedAt })),
  };

  readonly signInCodes: SignInCodeRepository = {
    issue: async (input) => {
      for (const row of this.signInCodeRows.values()) {
        if (row.email === input.email && row.usedAt === null && row.cancelledAt === null) row.cancelledAt = input.at;
      }
      const row = { id: randomUUID(), email: input.email, userId: input.userId, codeDigest: input.codeDigest, createdAt: input.at, expiresAt: input.expiresAt, attempts: 0, usedAt: null, cancelledAt: null };
      this.signInCodeRows.set(row.id, row);
      return signInCodeOf(row);
    },
    attempt: async ({ email, codeDigest, at, maxAttempts }) => {
      const live = [...this.signInCodeRows.values()]
        .filter((r) => r.email === email && r.usedAt === null && r.cancelledAt === null && r.expiresAt.getTime() > at.getTime())
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
      if (!live) return { kind: 'none' };
      if (live.codeDigest === codeDigest) {
        live.usedAt = at;
        return { kind: 'matched', userId: live.userId };
      }
      live.attempts += 1;
      if (live.attempts < maxAttempts) return { kind: 'wrong', triesLeft: maxAttempts - live.attempts };
      live.cancelledAt = at;
      return { kind: 'exhausted' };
    },
    prune: async (before) => {
      let count = 0;
      for (const [id, row] of this.signInCodeRows) {
        if (row.expiresAt.getTime() < before.getTime()) {
          this.signInCodeRows.delete(id);
          count += 1;
        }
      }
      return count;
    },
  };

  readonly twoFactor: TwoFactorRepository = {
    get: async (userId) => cloneTwoFactor(this.twoFactorRows.get(userId)),
    enable: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('two_factor.userId');
      const existing = this.twoFactorRows.get(input.userId);
      this.twoFactorRows.set(input.userId, {
        userId: input.userId,
        method: input.method,
        totpSecretSealed: input.totpSecretSealed,
        lastUsedStep: input.lastUsedStep,
        failures: 0,
        failuresSince: null,
        lockedUntil: null,
        enabledAt: existing && existing.method === input.method ? existing.enabledAt : input.at,
        updatedAt: input.at,
      });
      this.replaceTwoFactorCodes(input.userId, input.recoveryDigests, input.at);
      const revokedSessions = this.revokeSessionsOf(input.userId, 'two_factor_enabled', input.at, input.keepSessionId ?? undefined);
      const kept = input.keepSessionId ? this.sessionsById.get(input.keepSessionId) : undefined;
      if (kept && !kept.revokedAt) kept.twoFactorAt = input.at;
      this.pushEvents(input.audit, input.at);
      return { revokedSessions };
    },
    disable: async (userId, at, audit) => {
      if (!this.twoFactorRows.delete(userId)) return false;
      for (const [id, row] of this.twoFactorCodeRows) if (row.userId === userId) this.twoFactorCodeRows.delete(id);
      for (const [id, row] of this.twoFactorChallengeRows) if (row.userId === userId) this.twoFactorChallengeRows.delete(id);
      for (const session of this.sessionsById.values()) if (session.userId === userId) session.twoFactorAt = null;
      this.pushEvents(audit, at);
      return true;
    },
    recordStep: async (userId, step, at) => {
      const row = this.twoFactorRows.get(userId);
      if (!row || (row.lastUsedStep !== null && row.lastUsedStep >= step)) return false;
      Object.assign(row, { lastUsedStep: step, updatedAt: at });
      return true;
    },
    reserveTry: async (userId, at, policy) => {
      const row = this.twoFactorRows.get(userId);
      if (!row) return { allowed: false, lockedUntil: null };
      if (row.lockedUntil && row.lockedUntil.getTime() > at.getTime()) return { allowed: false, lockedUntil: row.lockedUntil };
      const fresh = !row.failuresSince || at.getTime() - row.failuresSince.getTime() > policy.windowMs;
      row.failures = fresh ? 1 : row.failures + 1;
      row.failuresSince = fresh ? at : row.failuresSince;
      if (row.failures < policy.lockAfter) return { allowed: true, lockedUntil: null };
      const lockedUntil = new Date(at.getTime() + policy.lockMs);
      Object.assign(row, { lockedUntil, failures: 0, failuresSince: null });
      return { allowed: true, lockedUntil };
    },
    clearFailures: async (userId) => {
      const row = this.twoFactorRows.get(userId);
      if (row) Object.assign(row, { failures: 0, failuresSince: null, lockedUntil: null });
    },
    replaceRecoveryCodes: async (userId, digests, at, audit) => {
      this.replaceTwoFactorCodes(userId, digests, at);
      this.pushEvents(audit, at);
    },
    useRecoveryCode: async (userId, digest, at) => {
      const row = [...this.twoFactorCodeRows.values()].find((r) => r.userId === userId && r.codeDigest === digest && r.usedAt === null);
      if (row) row.usedAt = at;
      return { used: row !== undefined, left: this.twoFactorCodesLeft(userId) };
    },
    recoveryCodesLeft: async (userId) => this.twoFactorCodesLeft(userId),
    listTotpSecrets: async () => [...this.twoFactorRows.values()].flatMap((row) => (row.totpSecretSealed ? [{ userId: row.userId, sealed: row.totpSecretSealed }] : [])),
    resealTotp: async (userId, from, to) => {
      const row = this.twoFactorRows.get(userId);
      if (!row || row.totpSecretSealed !== from) return false;
      row.totpSecretSealed = to;
      return true;
    },
    createChallenge: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('two_factor_challenges.userId');
      for (const row of this.twoFactorChallengeRows.values()) if (row.tokenDigest === input.tokenDigest) throw new UniqueViolation('two_factor_challenges.tokenDigest');
      const row: TwoFactorChallengeRecord = {
        id: randomUUID(),
        userId: input.userId,
        tokenDigest: input.tokenDigest,
        purpose: input.purpose,
        method: input.method,
        sessionKind: input.sessionKind ?? null,
        firstStep: input.firstStep ? { ...input.firstStep } : null,
        passwordChangedAt: input.passwordChangedAt ?? null,
        linkId: input.linkId ?? null,
        pendingSecretSealed: input.pendingSecretSealed ?? null,
        codeDigest: null,
        codeSentAt: null,
        codesSent: 0,
        attempts: 0,
        createdAt: input.at,
        expiresAt: input.expiresAt,
        consumedAt: null,
      };
      this.twoFactorChallengeRows.set(row.id, row);
      return cloneChallenge(row)!;
    },
    findChallenge: async (tokenDigest, at) =>
      cloneChallenge([...this.twoFactorChallengeRows.values()].find((r) => r.tokenDigest === tokenDigest && r.consumedAt === null && r.expiresAt.getTime() > at.getTime())),
    spendAttempt: async (id, at, maxAttempts) => {
      const row = this.twoFactorChallengeRows.get(id);
      if (!row || row.consumedAt !== null || row.expiresAt.getTime() <= at.getTime() || row.attempts >= maxAttempts) return { spent: false, triesLeft: 0 };
      row.attempts += 1;
      return { spent: true, triesLeft: maxAttempts - row.attempts };
    },
    consumeChallenge: async (id, at) => {
      const row = this.twoFactorChallengeRows.get(id);
      if (!row || row.consumedAt !== null || row.expiresAt.getTime() <= at.getTime()) return false;
      row.consumedAt = at;
      return true;
    },
    recordCodeSent: async (id, codeDigest, at, limits) => {
      const row = this.twoFactorChallengeRows.get(id);
      if (!row || row.consumedAt !== null || row.expiresAt.getTime() <= at.getTime() || row.codesSent >= limits.maxCodes) return false;
      if (row.codeSentAt && at.getTime() - row.codeSentAt.getTime() < limits.minGapMs) return false;
      Object.assign(row, { codeDigest, codeSentAt: at, codesSent: row.codesSent + 1 });
      return true;
    },
    pruneChallenges: async (before) => {
      let count = 0;
      for (const [id, row] of this.twoFactorChallengeRows) {
        if (row.expiresAt.getTime() < before.getTime()) {
          this.twoFactorChallengeRows.delete(id);
          count += 1;
        }
      }
      return count;
    },
    ownsIssuingProfile: async (userId) => {
      for (const org of this.orgs.values()) {
        if (!this.issuerMap.has(org.id) && !this.taxConnectionMap.has(org.id)) continue;
        if (ownsProfile(org, userId, this.members.get(membershipKey(userId, org.id))?.role ?? null)) return true;
      }
      return false;
    },
    issuingOwnersWithoutTwoFactor: async () => {
      const found = new Map<string, string>();
      for (const org of this.orgs.values()) {
        if (!this.issuerMap.has(org.id) && !this.taxConnectionMap.has(org.id)) continue;
        for (const person of this.people.values()) {
          if (found.has(person.id) || this.twoFactorRows.has(person.id)) continue;
          if (ownsProfile(org, person.id, this.members.get(membershipKey(person.id, org.id))?.role ?? null)) found.set(person.id, person.email);
        }
      }
      return [...found].map(([userId, email]) => ({ userId, email })).sort((a, b) => a.email.localeCompare(b.email));
    },
  };

  private replaceTwoFactorCodes(userId: string, digests: readonly string[], at: Date): void {
    for (const [id, row] of this.twoFactorCodeRows) if (row.userId === userId) this.twoFactorCodeRows.delete(id);
    for (const codeDigest of digests) {
      const id = randomUUID();
      this.twoFactorCodeRows.set(id, { id, userId, codeDigest, createdAt: at, usedAt: null });
    }
  }

  private twoFactorCodesLeft(userId: string): number {
    return [...this.twoFactorCodeRows.values()].filter((r) => r.userId === userId && r.usedAt === null).length;
  }

  readonly passkeys: PasskeyRepository = {
    listByUser: async (userId) =>
      [...this.passkeyMap.values()]
        .filter((p) => p.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map(clonePasskey),
    findByCredentialId: async (credentialId) => {
      const found = [...this.passkeyMap.values()].find((p) => p.credentialId === credentialId);
      return found ? clonePasskey(found) : null;
    },
    create: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('passkeys.userId');
      for (const p of this.passkeyMap.values()) if (p.credentialId === input.credentialId) throw new UniqueViolation('passkeys.credentialId');
      if ([...this.passkeyMap.values()].filter((p) => p.userId === input.userId).length >= input.limit) throw new StateConflict('passkey', 'PASSKEY_LIMIT');
      const record: PasskeyRecord = {
        id: randomUUID(),
        userId: input.userId,
        credentialId: input.credentialId,
        publicKey: Uint8Array.from(input.publicKey),
        signCount: input.signCount,
        transports: [...input.transports],
        deviceType: input.deviceType,
        backedUp: input.backedUp,
        aaguid: input.aaguid,
        name: input.name,
        createdAt: input.at,
        lastUsedAt: null,
      };
      this.passkeyMap.set(record.id, record);
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      return clonePasskey(record);
    },
    rename: async (userId, id, name) => {
      const p = this.passkeyMap.get(id);
      if (!p || p.userId !== userId) return null;
      p.name = name;
      return clonePasskey(p);
    },
    remove: async ({ userId, id, exceptSessionId, at, audit, keepOne }) => {
      const p = this.passkeyMap.get(id);
      if (!p || p.userId !== userId) return null;
      // MUT-459: counted with no await before the delete, so two racing removals can't both pass.
      if (keepOne && [...this.passkeyMap.values()].filter((k) => k.userId === userId).length <= 1) throw new StateConflict('passkey', 'LAST_PASSKEY');
      let revokedSessions = 0;
      for (const s of this.sessionsById.values()) {
        if (s.passkeyId !== id) continue;
        if (!s.revokedAt && s.id !== exceptSessionId) {
          Object.assign(s, { revokedAt: at, revokedReason: 'passkey_removed' });
          revokedSessions++;
        }
        s.passkeyId = null; // ON DELETE SET NULL
      }
      this.passkeyMap.delete(id);
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { passkey: clonePasskey(p), revokedSessions };
    },
    recordUse: async (id, signCount, at) => {
      const p = this.passkeyMap.get(id);
      if (p) Object.assign(p, { signCount, lastUsedAt: at });
    },
    createChallenge: async (input) => {
      if (input.userId !== null && !this.people.has(input.userId)) throw new ForeignKeyViolation('webauthn_challenges.userId');
      if ((input.purpose === 'authentication') === (input.userId !== null)) throw new Error('A creation or step-up challenge names its person; a sign-in challenge names no one');
      const id = randomUUID();
      this.challenges.set(id, { challenge: input.challenge, purpose: input.purpose, userId: input.userId, expiresAt: input.expiresAt, consumedAt: null });
      return { id };
    },
    consumeChallenge: async (id, purpose, userId, now) => {
      const c = this.challenges.get(id);
      if (!c || c.consumedAt || c.purpose !== purpose || c.expiresAt.getTime() <= now.getTime() || c.userId !== userId) return null;
      c.consumedAt = now;
      return { challenge: c.challenge };
    },
    pruneChallenges: async (before) => {
      let count = 0;
      for (const [id, c] of this.challenges) {
        if (c.expiresAt.getTime() < before.getTime()) {
          this.challenges.delete(id);
          count++;
        }
      }
      return count;
    },
    promptOf: async (userId) => (this.people.has(userId) ? this.passkeyPromptState(userId) : null),
    answerPrompt: async (userId, _action, at) => {
      if (!this.people.has(userId)) return null;
      const { passkeys } = this.passkeyPromptState(userId);
      this.passkeyPrompts.set(userId, applyPasskeyNotNow(this.passkeyPrompts.get(userId), at, passkeys));
      return this.passkeyPromptState(userId);
    },
  };

  private passkeyPromptState(userId: string): PasskeyPromptState {
    let passkeys = 0;
    for (const p of this.passkeyMap.values()) if (p.userId === userId) passkeys++;
    return { prompt: resolvePasskeyPrompt(this.passkeyPrompts.get(userId)), passkeys };
  }

  private pushEvents(audit: readonly AuditEventInput[], at: Date): void {
    for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
  }

  /** MUT-434: every live grant of the person, in one step (the Prisma store's single UPDATE). */
  private revokeOAuthGrantsOf(userId: string, reason: OAuthGrantRevokedReason, at: Date): number {
    return this.revokeOAuthGrantsWhere((g) => g.userId === userId, reason, at);
  }

  /** MUT-593: every live grant matching `match`, in one step. */
  private revokeOAuthGrantsWhere(match: (g: OAuthGrantRecord) => boolean, reason: OAuthGrantRevokedReason, at: Date): number {
    let count = 0;
    for (const g of this.oauthGrants.values()) {
      if (g.revokedAt === null && match(g)) {
        Object.assign(g, { revokedAt: at, revokedReason: reason });
        count++;
      }
    }
    return count;
  }

  /** MUT-593: an agent's grant, not a confidential client's (the `agent_access` feature governs only agents). */
  private isAgentGrant(g: OAuthGrantRecord): boolean {
    return this.oauthClients.get(g.clientId)?.kind !== 'CONFIDENTIAL';
  }

  /** Review finding 1: the Prisma store's revokeOAuthGrantsAuditedInTx — audited by SYSTEM on each of the person's profiles. */
  private revokeOAuthGrantsAudited(userId: string, at: Date, requestId: string | null): void {
    if (this.revokeOAuthGrantsOf(userId, 'password_changed', at) === 0) return;
    for (const m of this.members.values()) {
      if (m.userId !== userId) continue;
      this.events.push({ id: randomUUID(), createdAt: at, organizationId: m.organizationId, actorType: 'SYSTEM', actorId: null, action: 'user.agent_disconnected', entityType: 'user', entityId: userId, metadata: { reason: 'password_changed' }, requestId });
    }
  }

  private storeOAuthTokens(grantId: string, tokens: readonly OAuthTokenInput[], at: Date): void {
    for (const t of tokens) {
      if (this.oauthTokens.has(t.digest)) throw new UniqueViolation('oauth_tokens.tokenDigest');
    }
    for (const t of tokens) this.oauthTokens.set(t.digest, { id: t.id, digest: t.digest, grantId, kind: t.kind, createdAt: at, expiresAt: t.expiresAt, rotatedAt: null, successorId: null });
  }

  readonly oauth: OAuthRepository = {
    createClient: async ({ id, clientName, redirectUris, at }) => {
      if (this.oauthClients.has(id)) throw new UniqueViolation('oauth_clients.id');
      const client: OAuthClientRecord = { id, kind: 'DCR', clientName, redirectUris: [...redirectUris], createdAt: at, lastUsedAt: null, metadataExpiresAt: null, ...publicClientColumns() };
      this.oauthClients.set(id, client);
      return cloneOAuthClient(client);
    },
    createConfidentialClient: async ({ id, clientName, redirectUris, jwksUri, allowedResources, provider, at }) => {
      if (this.oauthClients.has(id)) throw new UniqueViolation('oauth_clients.id');
      const client: OAuthClientRecord = { id, kind: 'CONFIDENTIAL', clientName, redirectUris: [...redirectUris], createdAt: at, lastUsedAt: null, metadataExpiresAt: null, jwksUri, allowedResources: [...allowedResources], disabledAt: null, provider: provider ?? 'MALAFAT' };
      this.oauthClients.set(id, client);
      return cloneOAuthClient(client);
    },
    disableClient: async ({ clientId, at }) => {
      const client = this.oauthClients.get(clientId);
      if (!client) return null;
      client.disabledAt ??= at;
      const grantsRevoked = this.revokeOAuthGrantsWhere((g) => g.clientId === clientId, 'client_disabled', at);
      return { client: cloneOAuthClient(client), grantsRevoked };
    },
    claimAssertion: async ({ clientId, jti, expiresAt, at }) => {
      const key = `${clientId}\u0000${jti}`;
      if (this.oauthAssertions.has(key)) return false;
      this.oauthAssertions.set(key, { expiresAt, createdAt: at });
      return true;
    },
    upsertCimdClient: async ({ id, clientName, redirectUris, at, metadataExpiresAt }) => {
      const existing = this.oauthClients.get(id);
      const client: OAuthClientRecord = existing
        ? { ...existing, clientName, redirectUris: [...redirectUris], metadataExpiresAt }
        : { id, kind: 'CIMD', clientName, redirectUris: [...redirectUris], createdAt: at, lastUsedAt: null, metadataExpiresAt, ...publicClientColumns() };
      this.oauthClients.set(id, client);
      return cloneOAuthClient(client);
    },
    findClient: async (id) => {
      const c = this.oauthClients.get(id);
      return c ? cloneOAuthClient(c) : null;
    },
    createAuthorizationRequest: async (input) => {
      if (!this.oauthClients.has(input.clientId)) throw new ForeignKeyViolation('oauth_authorization_requests.clientId');
      const request: OAuthAuthorizationRequestRecord = { ...input, scopes: [...input.scopes], id: randomUUID(), decidedAt: null, userId: null };
      this.oauthRequests.set(request.id, request);
      return { ...request, scopes: [...request.scopes] };
    },
    findAuthorizationRequest: async (id) => {
      const r = this.oauthRequests.get(id);
      return r ? { ...r, scopes: [...r.scopes] } : null;
    },
    decide: async ({ requestId, userId, at, approve, audit }) => {
      const r = this.oauthRequests.get(requestId);
      if (!r || r.decidedAt !== null || r.expiresAt.getTime() <= at.getTime()) return { decided: false };
      if (!this.people.has(userId)) throw new ForeignKeyViolation('oauth_authorization_requests.userId');
      if (approve && this.oauthCodes.has(approve.code.digest)) throw new UniqueViolation('oauth_codes.codeDigest');
      Object.assign(r, { decidedAt: at, userId });
      let grant: OAuthGrantRecord | null = null;
      if (approve) {
        grant = { id: randomUUID(), userId, clientId: r.clientId, redirectUri: r.redirectUri, scopes: [...(approve.scopes ?? r.scopes)], resource: r.resource, tenantId: r.tenantId, createdAt: at, expiresAt: approve.grantExpiresAt, lastUsedAt: null, revokedAt: null, revokedReason: null };
        this.oauthGrants.set(grant.id, grant);
        this.oauthCodes.set(approve.code.digest, { id: randomUUID(), grantId: grant.id, codeChallenge: r.codeChallenge, redirectUri: r.redirectUri, resource: r.resource, expiresAt: approve.code.expiresAt, consumedAt: null });
        const client = this.oauthClients.get(r.clientId);
        if (client) client.lastUsedAt = at;
      }
      this.pushEvents(audit, at);
      return { decided: true, request: { ...r, scopes: [...r.scopes] }, grant: grant ? { ...grant, scopes: [...grant.scopes] } : null };
    },
    findCode: async (digest) => {
      const code = this.oauthCodes.get(digest);
      return code ? { ...code } : null;
    },
    findGrant: async (grantId) => {
      const g = this.oauthGrants.get(grantId);
      return g ? { ...g, scopes: [...g.scopes] } : null;
    },
    exchangeCode: async ({ digest, at, tokens }) => {
      const code = this.oauthCodes.get(digest);
      if (!code) return { status: 'invalid' };
      if (code.consumedAt !== null) return { status: 'reused', grantId: code.grantId };
      const grant = this.oauthGrants.get(code.grantId);
      if (code.expiresAt.getTime() <= at.getTime() || !grant) return { status: 'invalid' };
      this.storeOAuthTokens(grant.id, tokens, at);
      code.consumedAt = at;
      grant.lastUsedAt = at;
      return { status: 'exchanged', code: { ...code }, grant: { ...grant, scopes: [...grant.scopes] } };
    },
    findToken: async (digest) => {
      const stored = this.oauthTokens.get(digest);
      const grant = stored ? this.oauthGrants.get(stored.grantId) : undefined;
      if (!stored || !grant) return null;
      return { token: oauthTokenRecordOf(stored), grant: { ...grant, scopes: [...grant.scopes] } };
    },
    findTokenById: async (id) => {
      const stored = [...this.oauthTokens.values()].find((t) => t.id === id);
      return stored ? oauthTokenRecordOf(stored) : null;
    },
    rotateRefresh: async ({ tokenId, successorId, at, tokens }) => {
      const stored = [...this.oauthTokens.values()].find((t) => t.id === tokenId);
      if (!stored || stored.kind !== 'REFRESH' || stored.rotatedAt !== null) return false;
      this.storeOAuthTokens(stored.grantId, tokens, at);
      Object.assign(stored, { rotatedAt: at, successorId });
      const grant = this.oauthGrants.get(stored.grantId);
      if (grant) grant.lastUsedAt = at;
      return true;
    },
    revokeGrant: async ({ grantId, userId, reason, at, audit }) => {
      const g = this.oauthGrants.get(grantId);
      if (!g || g.revokedAt !== null || (userId !== undefined && g.userId !== userId)) return false;
      Object.assign(g, { revokedAt: at, revokedReason: reason });
      this.pushEvents(audit, at);
      return true;
    },
    revokeAllForUser: async ({ userId, reason, at, audit }) => {
      const count = this.revokeOAuthGrantsOf(userId, reason, at);
      if (count > 0) this.pushEvents(audit, at);
      return count;
    },
    revokeForUserTenant: async ({ userId, clientId, tenantId, reason, at, audit }) => {
      const count = this.revokeOAuthGrantsWhere((g) => g.userId === userId && g.clientId === clientId && g.tenantId === tenantId, reason, at);
      if (count > 0) this.pushEvents(audit, at);
      return count;
    },
    listLiveGrants: async (userId, at) =>
      [...this.oauthGrants.values()]
        .filter((g) => g.userId === userId && g.revokedAt === null && g.expiresAt.getTime() > at.getTime())
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((g) => {
          const client = this.oauthClients.get(g.clientId);
          return { ...g, scopes: [...g.scopes], clientName: client?.clientName ?? '', clientKind: client?.kind ?? 'DCR' };
        }),
    touchGrant: async (grantId, at) => {
      const g = this.oauthGrants.get(grantId);
      if (g) g.lastUsedAt = at;
    },
    cleanup: async ({ at, before, clientsBefore }) => {
      let requests = 0;
      let codes = 0;
      let tokens = 0;
      let clients = 0;
      for (const [id, r] of this.oauthRequests) {
        if (r.expiresAt.getTime() > at.getTime()) continue;
        this.oauthRequests.delete(id);
        requests++;
      }
      for (const [digest, c] of this.oauthCodes) {
        if (c.expiresAt.getTime() > at.getTime()) continue;
        this.oauthCodes.delete(digest);
        codes++;
      }
      // A grant ended at its revoke, or else at its absolute expiry.
      const deadGrants = new Set([...this.oauthGrants.values()].filter((g) => (g.revokedAt ?? g.expiresAt).getTime() <= before.getTime()).map((g) => g.id));
      for (const [digest, t] of this.oauthTokens) {
        if (!deadGrants.has(t.grantId) && t.expiresAt.getTime() > before.getTime()) continue;
        this.oauthTokens.delete(digest);
        tokens++;
      }
      // A client keeps its row while it has a grant, or a request newer than the cutoff (a consent screen still open).
      const kept = new Set([
        ...[...this.oauthGrants.values()].map((g) => g.clientId),
        ...[...this.oauthRequests.values()].filter((r) => r.createdAt.getTime() > clientsBefore.getTime()).map((r) => r.clientId),
      ]);
      for (const [id, c] of this.oauthClients) {
        if (kept.has(id) || c.kind === 'CONFIDENTIAL' || c.createdAt.getTime() > clientsBefore.getTime()) continue;
        for (const [rid, r] of this.oauthRequests) if (r.clientId === id) this.oauthRequests.delete(rid);
        this.oauthClients.delete(id);
        clients++;
      }
      let assertions = 0;
      for (const [key, a] of this.oauthAssertions) {
        if (a.expiresAt.getTime() > at.getTime()) continue;
        this.oauthAssertions.delete(key);
        assertions++;
      }
      return { requests, codes, tokens, clients, assertions };
    },
  };

  /** `exceptSessionId` (MUT-237): a person's own session stays live while every other one is revoked. */
  private revokeSessionsOf(userId: string, reason: string, at: Date, exceptSessionId?: string): number {
    let count = 0;
    for (const s of this.sessionsById.values()) {
      if (s.userId === userId && !s.revokedAt && s.id !== exceptSessionId) {
        Object.assign(s, { revokedAt: at, revokedReason: reason });
        count++;
      }
    }
    return count;
  }

  /**
   * A user, their personal organization and its membership (plus a firm's), as `users.create` and MUT-366's
   * `redeemSignup` write them. Every check runs before the first write, so a refusal leaves nothing behind (the
   * Prisma transaction's guarantee).
   */
  private insertPerson(input: Omit<CreateUserInput, 'setupLink'> & { status: UserStatus; emailVerifiedAt: Date | null; businessAt?: Date | null; privateChosenAt?: Date | null }) {
    for (const u of this.people.values()) {
      if (u.email === input.email) throw new UniqueViolation('users.email');
    }
    if (input.organizationId && !this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('memberships.organizationId');
    for (const o of this.orgs.values()) {
      if (o.slug === input.personal.slug) throw new UniqueViolation('organizations.slug');
    }
    const user: UserRecord = {
      id: randomUUID(),
      email: input.email,
      displayName: input.displayName,
      passwordHash: input.passwordHash,
      locale: input.locale,
      status: input.status,
      failedSignIns: 0,
      lockedUntil: null,
      passwordChangedAt: input.at,
      passwordChosen: input.passwordChosen ?? true,
      signedUpVia: input.signedUpVia ?? null,
      lastSignInAt: null,
      emailVerifiedAt: input.emailVerifiedAt,
      malafatSuggestions: null,
      trialPrompt: null,
      closure: null,
      operatorAt: null,
      businessAt: input.businessAt ?? null,
      privateChosenAt: input.privateChosenAt ?? null,
      accountantAt: null,
      monthlySummaryMail: null,
      getStartedDismissedAt: null,
      booksCheckWindow: null,
      phone: null,
      offerMail: null,
      createdAt: input.at,
      updatedAt: input.at,
    };
    const personalOrganization: Organization = { id: randomUUID(), ...input.personal, personalOwnerUserId: user.id, ownerUserId: user.id, profileType: 'PERSONAL', version: 1, memberSyncAt: null, moneyOwnerMtb3aAt: null, ...addressColumnsFor(null), createdAt: new Date() };
    const memberships: MembershipRecord[] = [personalOrganization.id, ...(input.organizationId ? [input.organizationId] : [])].map((organizationId) => ({
      userId: user.id,
      organizationId,
      role: organizationId === personalOrganization.id ? 'OWNER' : this.newMemberRole(organizationId),
      createdAt: input.at,
    }));
    this.people.set(user.id, user);
    this.orgs.set(personalOrganization.id, personalOrganization);
    for (const m of memberships) this.members.set(membershipKey(user.id, m.organizationId), m);
    return { user: { ...user }, memberships: memberships.map((m) => ({ ...m })), personalOrganization: { ...personalOrganization } };
  }

  private cancelOpenSetupLinks(userId: string, at: Date, options: { mailedOnly?: boolean; except?: string } = {}): void {
    for (const link of this.setupLinks.values()) {
      if (link.userId !== userId || link.usedAt !== null || link.cancelledAt !== null || link.id === options.except) continue;
      if (options.mailedOnly && !link.mailed) continue;
      link.cancelledAt = at;
    }
  }

  private assertSetupDigestFree(tokenDigest: string): void {
    for (const link of this.setupLinks.values()) {
      if (link.tokenDigest === tokenDigest) throw new UniqueViolation('account_setup_tokens.tokenDigest');
    }
  }

  private storeSetupLink(userId: string, input: { tokenDigest: string; purpose: PersonSetupLinkPurpose; expiresAt: Date }, at: Date, mailed = false): PersonSetupLinkRecord {
    const record: PersonSetupLinkRecord = { id: randomUUID(), userId, email: null, locale: null, ...input, mailed, createdAt: at, usedAt: null, cancelledAt: null };
    this.setupLinks.set(record.id, record);
    return record;
  }

  // Each method runs to completion without an await, which is the in-memory stand-in for the Prisma transaction and row lock.
  readonly accountSetup: AccountSetupRepository = {
    issue: async (input) => {
      const person = this.people.get(input.userId);
      if (!person) throw new ForeignKeyViolation('account_setup_tokens.userId');
      // Re-checked here, not only in the route, so a disable that lands first can never be followed by a fresh link.
      if (!SETUP_LINK_STATUSES.has(person.status)) throw new StateConflict('user', 'USER_DISABLED');
      this.assertSetupDigestFree(input.tokenDigest);
      if (input.lock) {
        // Stamping passwordChangedAt makes the session check refuse a session a racing sign-in inserts after the lock.
        Object.assign(person, { passwordHash: null, passwordChangedAt: input.at, updatedAt: input.at });
        this.revokeSessionsOf(person.id, 'setup_link_lock', input.at);
        this.revokeOAuthGrantsAudited(person.id, input.at, input.audit[0]?.requestId ?? null);
      }
      // MUT-366 (review #2): a mailed (recovery) link replaces only earlier mailed links; an operator link replaces all.
      this.cancelOpenSetupLinks(input.userId, input.at, input.mailed ? { mailedOnly: true } : {});
      const record = this.storeSetupLink(input.userId, { tokenDigest: input.tokenDigest, purpose: input.purpose, expiresAt: input.expiresAt }, input.at, input.mailed ?? false);
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      return { ...record };
    },
    findByDigest: async (tokenDigest) => clone([...this.setupLinks.values()].find((l) => l.tokenDigest === tokenDigest)),
    redeem: async (input) => {
      this.assertUidFree(input.identityLink);
      const link = [...this.setupLinks.values()].find((l) => l.tokenDigest === input.tokenDigest);
      const person = link?.userId ? this.people.get(link.userId) : undefined;
      const claimable = link && person && link.usedAt === null && link.cancelledAt === null && input.at < link.expiresAt && SETUP_LINK_STATUSES.has(person.status);
      if (!claimable) return null;
      link.usedAt = input.at;
      // MUT-366 (review #2): the password is set; any other open link (operator or mailed) is spent with it.
      this.cancelOpenSetupLinks(person.id, input.at, { except: link.id });
      Object.assign(person, { passwordHash: input.passwordHash, passwordChangedAt: input.at, passwordChosen: input.passwordChosen ?? true, failedSignIns: 0, lockedUntil: null, updatedAt: input.at });
      // MUT-366 (D18): a mailed link reached the person through their mailbox.
      if (link.mailed && person.emailVerifiedAt === null) person.emailVerifiedAt = input.at;
      this.revokeSessionsOf(person.id, 'password_set', input.at);
      this.revokeOAuthGrantsAudited(person.id, input.at, input.audit[0]?.requestId ?? null);
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      if (this.recordTermsAcceptance(person.id, input.terms, input.at).created) {
        for (const event of input.termsAudit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      }
      const consent = input.consentChange ? this.consents.recordChangeNow({ userId: person.id, ...input.consentChange }) : null;
      // MUT-2584: a connection the old password proved goes with that password.
      const linked = [...this.identityLinks.values()].find((r) => r.userId === person.id && r.proof === 'PASSWORD');
      if (linked) {
        this.identityLinks.delete(linked.id);
        this.pushEvents(input.unlinkAudit ?? [], input.at);
      }
      if (input.identityLink) this.linkIdentityNow({ ...input.identityLink, userId: person.id, at: input.at, audit: [] });
      return { ...person, ...(consent?.changed ? { consentChanged: true as const } : {}), ...(linked ? { identityUnlinked: true as const } : {}) };
    },
    issueSignup: async (input) => {
      this.assertSetupDigestFree(input.tokenDigest);
      // MUT-580: a new link asked without the code keeps the partner link of the newest open one it replaces.
      let partnerLinkId = input.partnerLinkId ?? null;
      for (const link of [...this.setupLinks.values()].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())) {
        if (link.purpose === 'SIGNUP' && link.email === input.email && link.usedAt === null && link.cancelledAt === null) {
          partnerLinkId ??= link.partnerLinkId;
          link.cancelledAt = input.at;
        }
      }
      const record: SignupLinkRecord = {
        id: randomUUID(),
        purpose: 'SIGNUP',
        userId: null,
        email: input.email,
        locale: input.locale,
        tokenDigest: input.tokenDigest,
        mailed: true,
        createdAt: input.at,
        expiresAt: input.expiresAt,
        usedAt: null,
        cancelledAt: null,
        domainClass: input.domainClass,
        domainReasons: [...input.domainReasons],
        partnerLinkId,
        wantedPlan: input.wantedPlan ? { ...input.wantedPlan } : null,
        acquisition: input.acquisition ? { ...input.acquisition } : null,
        consent: input.consent ? { ...input.consent } : null,
      };
      this.setupLinks.set(record.id, record);
      return { ...record };
    },
    redeemSignup: async (input) => {
      const link = [...this.setupLinks.values()].find((l) => l.tokenDigest === input.tokenDigest);
      if (!link || link.purpose !== 'SIGNUP' || link.usedAt !== null || link.cancelledAt !== null || input.at >= link.expiresAt) return null;
      const email = link.email;
      if ([...this.people.values()].some((u) => u.email === email)) return null;
      const { identityLink } = input;
      if (identityLink && [...this.identityLinks.values()].some((r) => r.uid === identityLink.uid)) throw new StateConflict('barmajiyat_identity', 'UID_TAKEN');
      const { user, personalOrganization } = this.insertPerson({
        email,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        locale: link.locale,
        personal: input.personal,
        at: input.at,
        status: input.status,
        emailVerifiedAt: input.at,
        businessAt: input.businessAt ?? null,
        privateChosenAt: input.privateChosenAt ?? null,
        // MUT-1044: the phone's code-made account holds a random password nobody chose.
        passwordChosen: input.passwordChosen ?? true,
        signedUpVia: input.signedUpVia ?? null,
      });
      link.usedAt = input.at;
      // MUT-2266: the site page that brought the sign-up, with the account.
      if (link.acquisition) this.siteAcquisitions.set(user.id, { ...link.acquisition });
      if (input.trialStartsAt) this.trialStarts.set(user.id, input.trialStartsAt);
      // MUT-367: a PENDING_REVIEW account waits on its review row, written with it.
      if (input.review) {
        const review: SignupReviewRecord = { id: randomUUID(), userId: user.id, ...input.review, reasons: [...input.review.reasons], createdAt: input.at, notifiedAt: null, decidedAt: null, decision: null, decidedBy: null };
        this.reviews.set(review.id, review);
      }
      // MUT-1044: the phone's code-made account accepts the terms on first sign-in instead.
      if (input.terms) this.recordTermsAcceptance(user.id, input.terms, input.at);
      // MUT-580: the account's referral, with the account.
      if (input.referral) this.partners.recordNow(user.id, input.referral, input.at);
      // MUT-1753: the Barmajiyat account it starts from, with the account.
      if (identityLink) this.linkIdentityNow({ ...identityLink, userId: user.id, at: input.at, audit: [] });
      // MUT-2318 (ADR-724): the sign-up screen's marketing answer and its first history row, with the account.
      if (input.consentChange) this.consents.recordChangeNow({ userId: user.id, ...input.consentChange });
      for (const event of input.auditFor({ userId: user.id, personalOrganizationId: personalOrganization.id })) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      return { user, personalOrganization };
    },
    pruneSignupLinks: async (expiredBefore) => {
      let count = 0;
      for (const [id, link] of this.setupLinks) {
        if (link.purpose === 'SIGNUP' && link.usedAt === null && link.expiresAt < expiredBefore) {
          this.setupLinks.delete(id);
          count++;
        }
      }
      return count;
    },
  };

  /**
   * MUT-2781 (ADR-835): what would come back by itself if the person removed were invited again: invitations still open to
   * their address, and the addresses they sent this profile's receipts from (`addressesAfterRemoval`).
   */
  private dropPersonalLeftovers(organizationId: string, userId: string, at: Date, addresses: 'delete' | 'pause'): FirmInvitationRecord[] {
    if (addresses === 'delete') this.receiptEmailSenders.dropMember(organizationId, userId);
    else this.receiptEmailSenders.pauseRemoved(organizationId, userId, at);
    return this.endOpenInvites(organizationId, userId, at);
  }

  /** MUT-2781: every invitation to this profile still open to the person ends. */
  private endOpenInvites(organizationId: string, userId: string, at: Date): FirmInvitationRecord[] {
    const email = this.people.get(userId)?.email;
    if (!email) return [];
    const uid = [...this.identityLinks.values()].find((r) => r.userId === userId)?.uid;
    for (const g of this.accountantGrantMap.values()) if (g.organizationId === organizationId && (g.inviteEmail === email || (uid !== undefined && g.teamInviteUid === uid)) && g.status === 'PENDING') Object.assign(g, { status: 'REVOKED', revokedAt: at, tokenDigest: null });
    for (const invite of this.ownerInvitesOn(organizationId)) {
      if (invite.inviteEmail === email && invite.status === 'PENDING' && invite.kind === 'CO_OWNER') Object.assign(invite, { status: 'CANCELLED', endedAt: at });
    }
    const pending = [...this.firmInvitationMap.values()].filter((i) => i.organizationId === organizationId && i.email === email && i.status === 'PENDING');
    for (const invitation of pending) Object.assign(invitation, { status: 'REVOKED', decidedAt: at });
    return pending.map((i) => ({ ...i }));
  }

  /** MUT-2781: the Prisma store's `startAccess`, run before a person is given access. */
  private startAccess(userId: string, organizationId: string, at: Date): void {
    if (this.members.has(membershipKey(userId, organizationId)) || this.hasActiveGrant(userId, organizationId)) return;
    this.receiptEmailSenders.pauseRemoved(organizationId, userId, at);
    const person = this.people.get(userId);
    if (person?.defaultProfileId === organizationId) person.defaultProfileId = null;
  }

  /** MUT-2856: the Prisma store's `writeMoneyRight`. */
  private writeMoneyRight(input: SetMoneyRightInput, ownersOnTeam: readonly string[] = []): SetMoneyRightResult {
    const { organizationId, userId, right, at } = input;
    const organization = this.orgs.get(organizationId);
    const person = this.people.get(userId);
    if (!organization || !person) return { kind: 'not_found' };
    const key = membershipKey(userId, organizationId);
    const existing = this.members.get(key) ?? null;
    const others = ownersOnTeam.filter((id) => id !== userId && this.members.get(membershipKey(id, organizationId))?.role === 'OWNER' && this.usableAccount(id));
    const refusal = moneyRightRefusal(organization, userId, existing, right, input.mayRaise, mayEndOwnership(organization, existing, others));
    if (refusal) return refusal;
    const from = givenRightOf(existing);
    if (existing && from === right) return { kind: 'unchanged', membership: { ...existing } };
    const stored = storedMoneyRight(right);
    if (!existing) {
      const open = [...this.firmInvitationMap.values()].find((i) => i.organizationId === organizationId && i.email === person.email && i.status === 'PENDING');
      const seat = seatRefusal(stored.role, this.staffSeatsOf(organizationId, at, open?.id ?? null), input.maxStaff);
      if (seat) return seat;
      if (open) {
        Object.assign(open, { status: 'REVOKED', decidedAt: at });
        this.pushEvents([invitationAudit(open, 'invitation.revoked', input.audit.actorId!, input.audit.requestId ?? null)], at);
      }
      this.startAccess(userId, organizationId, at);
    }
    const membership: MembershipRecord = { userId, organizationId, createdAt: existing?.createdAt ?? at, ...stored, moneyRightByUserId: input.audit.actorType === 'USER' ? input.audit.actorId : null, moneyRightAt: at };
    this.members.set(key, membership);
    if (existing && existing.role !== stored.role) this.clientRecords.endStaffPayroll(organizationId, userId);
    this.events.push({ id: randomUUID(), createdAt: at, ...input.audit, metadata: { ...(input.audit.metadata ?? {}), from, to: right } });
    // As `removeOwner`: a handover waiting for somebody who is no longer an owner ends.
    const handover = from === 'OWNER' ? this.ownerInvitesOn(organizationId).find((i) => i.kind === 'HANDOVER' && i.status === 'PENDING' && i.targetUserId === userId) : undefined;
    if (handover) {
      Object.assign(handover, { status: 'CANCELLED', endedAt: at });
      this.pushEvents([{ ...ownerInviteAudit(handover, 'owner_invite.cancelled', null, input.audit.requestId ?? null, { reason: 'receiver_removed' }), actorType: input.audit.actorType, actorId: input.audit.actorId }], at);
    }
    return { kind: 'set', membership: { ...membership }, from };
  }

  private usableAccount(userId: string): boolean {
    const person = this.people.get(userId);
    return person?.status === 'ACTIVE' && person.closure == null;
  }

  /** MUT-2863: the Prisma store's `writeOwner`. */
  private writeOwner(input: MakeOwnerInput): MakeOwnerResult {
    const { organizationId, userId, at } = input;
    const organization = this.orgs.get(organizationId);
    const person = this.people.get(userId);
    if (!organization || !person) return { kind: 'not_found' };
    const linkedUid = [...this.identityLinks.values()].find((r) => r.userId === userId)?.uid ?? null;
    const refusal = makeOwnerRefusal({ organization, by: this.members.get(membershipKey(input.byUserId, organizationId)) ?? null, userId, usable: this.usableAccount(userId), linkedUid, uid: input.uid });
    if (refusal) return refusal;
    const key = membershipKey(userId, organizationId);
    const existing = this.members.get(key) ?? null;
    if (existing?.role === 'OWNER') return { kind: 'unchanged', membership: { ...existing } };
    const owners = [...this.members.values()].filter((m) => m.organizationId === organizationId && m.role === 'OWNER').length;
    const used = seatsUsed(owners, this.ownerInvitesOn(organizationId).filter((i) => i.inviteEmail !== person.email), at);
    if (used >= input.maxOwners) return { kind: 'owner_limit', used, cap: input.maxOwners };
    if (!existing) {
      const open = [...this.firmInvitationMap.values()].find((i) => i.organizationId === organizationId && i.email === person.email && i.status === 'PENDING');
      if (open) {
        Object.assign(open, { status: 'REVOKED', decidedAt: at });
        this.pushEvents([invitationAudit(open, 'invitation.revoked', input.byUserId, input.audit.requestId ?? null)], at);
      }
      this.startAccess(userId, organizationId, at);
    }
    const membership: MembershipRecord = { userId, organizationId, role: 'OWNER', createdAt: existing?.createdAt ?? at, moneyRight: null, moneyRightByUserId: input.byUserId, moneyRightAt: at, ownerThroughMalafatAt: at };
    this.members.set(key, membership);
    if (existing) this.clientRecords.endStaffPayroll(organizationId, userId);
    this.events.push({ id: randomUUID(), createdAt: at, ...input.audit, metadata: { ...(input.audit.metadata ?? {}), from: givenRightOf(existing), to: 'OWNER' } });
    return { kind: 'set', membership: { ...membership } };
  }

  readonly memberships: MembershipRepository = {
    grant: async (userId, organizationId, at) => {
      if (!this.people.has(userId)) throw new ForeignKeyViolation('memberships.userId');
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('memberships.organizationId');
      const key = membershipKey(userId, organizationId);
      const existing = this.members.get(key);
      if (existing) return { membership: { ...existing }, created: false };
      this.startAccess(userId, organizationId, at);
      const membership: MembershipRecord = { userId, organizationId, role: this.newMemberRole(organizationId), createdAt: at };
      this.members.set(key, membership);
      return { membership: { ...membership }, created: true };
    },
    revoke: async (userId, organizationId) => {
      const removed = this.members.delete(membershipKey(userId, organizationId));
      // MUT-1549: a member who leaves an office hands its clients back to the owners.
      if (removed) void this.clientRecords.dropMember(organizationId, userId);
      if (removed) this.dropPersonalLeftovers(organizationId, userId, new Date(), 'delete');
      return removed;
    },
    grantOwner: async (userId, organizationId, at, maxOwners, audit) => {
      const organization = this.orgs.get(organizationId);
      if (!organization) return { kind: 'not_found' };
      if (!this.people.has(userId)) throw new ForeignKeyViolation('memberships.userId');
      const members = [...this.members.values()].filter((m) => m.organizationId === organizationId);
      const existing = this.members.get(membershipKey(userId, organizationId)) ?? null;
      // MUT-1098 (AC2): live invites hold their seats; the person's own invite (an operator adding someone already invited) doesn't count twice.
      const email = this.people.get(userId)!.email;
      const invites = this.ownerInvitesOn(organizationId).filter((i) => i.inviteEmail !== email);
      const refusal = grantOwnerRefusal(organization, existing?.role ?? null, seatsUsed(ownerIdsOf(organization, members).length, invites, at), maxOwners);
      if (refusal) return refusal;
      const record = () => this.events.push({ id: randomUUID(), createdAt: at, ...audit });
      if (existing) {
        const granted = this.events.some(
          (e) => e.organizationId === organizationId && e.entityType === 'user' && e.entityId === userId && e.action === 'membership.granted' && e.metadata?.role === 'OWNER',
        );
        if (!granted) record();
        // MUT-2863: from now on they own it in their own right.
        delete existing.ownerThroughMalafatAt;
        return { kind: 'granted', membership: { ...existing }, created: false };
      }
      this.startAccess(userId, organizationId, at);
      const membership: MembershipRecord = { userId, organizationId, role: 'OWNER', createdAt: at };
      this.members.set(membershipKey(userId, organizationId), membership);
      record();
      return { kind: 'granted', membership: { ...membership }, created: true };
    },
    removeOwner: async (input) => {
      const organization = this.orgs.get(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const roleOf = (userId: string) => this.members.get(membershipKey(userId, input.organizationId))?.role ?? null;
      const decision = removeOwnerDecision(organization, input, roleOf(input.actorId), roleOf(input.userId));
      if (decision.kind !== 'removed') return decision;
      this.members.delete(membershipKey(input.userId, input.organizationId));
      void this.clientRecords.dropMember(input.organizationId, input.userId);
      await this.audit.append(ownerRemovedAudit(input, decision.reason));
      for (const invitation of this.dropPersonalLeftovers(input.organizationId, input.userId, input.at, addressesAfterRemoval(input))) await this.audit.append(invitationAudit(invitation, 'invitation.revoked', input.actorId, input.requestId));
      // MUT-834 (A4): removing the receiver, or the receiver leaving, ends a pending handover to them.
      const handover = this.ownerInvitesOn(input.organizationId).find((i) => i.kind === 'HANDOVER' && i.status === 'PENDING' && i.targetUserId === input.userId);
      if (handover) {
        Object.assign(handover, { status: 'CANCELLED', endedAt: input.at });
        await this.audit.append(ownerInviteAudit(handover, 'owner_invite.cancelled', input.actorId, input.requestId, { reason: 'receiver_removed' }));
      }
      return decision;
    },
    handOver: async (input): Promise<HandOverResult> => {
      const organization = this.orgs.get(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const refusal = this.handoverRefusalFor(organization, input.fromUserId, input.toUserId, input.maxOwnedProfiles, input.businessCap);
      if (refusal) return refusal;
      const fromUserId = profileOwnerOf(organization)!;
      const handedOver = this.applyHandOver({ organizationId: input.organizationId, fromUserId, toUserId: input.toUserId, at: input.at, keepFrom: true });
      await this.audit.append(ownerTransferredAudit(input.organizationId, fromUserId, input.toUserId, input.reason, input.actor));
      return { kind: 'handed_over', organization: handedOver, fromUserId };
    },
    // MUT-305 (§2.9): single-threaded, so the owner count read here can't change before the write.
    setRole: async (input) => {
      const organization = this.teamOrg(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const key = membershipKey(input.userId, input.organizationId);
      const existing = this.members.get(key) ?? null;
      const owners = [...this.members.values()].filter((m) => m.organizationId === input.organizationId && m.role === 'OWNER').length;
      const refusal = setRoleRefusal(organization, input.userId, existing?.role ?? null, input.role, owners);
      if (refusal) return refusal;
      if (!existing) return { kind: 'not_found' };
      if (existing.role === input.role && !existing.moneyRightAt) return { kind: 'unchanged', membership: { ...existing } };
      // MUT-2856: a role an owner sets replaces the money right given before it.
      const membership: MembershipRecord = { userId: existing.userId, organizationId: existing.organizationId, role: input.role, createdAt: existing.createdAt };
      this.members.set(key, membership);
      if (existing.role !== input.role) this.clientRecords.endStaffPayroll(input.organizationId, input.userId);
      this.events.push({ id: randomUUID(), createdAt: input.at, ...roleChangedAudit(input.audit, existing.role, input.role) });
      return { kind: 'updated', membership: { ...membership }, from: existing.role };
    },
    addFromTeam: async (input) => {
      const { organizationId, userId, role, at } = input;
      const organization = this.teamOrg(organizationId);
      const person = this.people.get(userId);
      if (!organization || !person) return { kind: 'not_found' };
      const team = teamRefusal(organization);
      if (team) return team;
      const key = membershipKey(userId, organizationId);
      if (this.members.has(key)) return { kind: 'already_member' };
      const open = [...this.firmInvitationMap.values()].find((i) => i.organizationId === organizationId && i.email === person.email && i.status === 'PENDING');
      const seat = seatRefusal(role, this.staffSeatsOf(organizationId, at, open?.id ?? null), input.maxStaff);
      if (seat) return seat;
      if (open) {
        Object.assign(open, { status: 'REVOKED', decidedAt: at });
        this.pushEvents([invitationAudit(open, 'invitation.revoked', input.audit.actorId!, input.audit.requestId ?? null)], at);
      }
      this.startAccess(userId, organizationId, at);
      const membership: MembershipRecord = { userId, organizationId, role, createdAt: at };
      this.members.set(key, membership);
      this.events.push({ id: randomUUID(), createdAt: at, ...input.audit, metadata: { ...(input.audit.metadata ?? {}), role } });
      return { kind: 'added', membership: { ...membership } };
    },
    setMoneyRight: async (input) => this.writeMoneyRight(input),
    lowerMoneyRight: async ({ ownersOnTeam, ...input }) => this.writeMoneyRight({ ...input, mayRaise: false, maxStaff: null }, ownersOnTeam),
    makeOwner: async (input) => this.writeOwner(input),
    // MUT-306: single-threaded, like setRole, so the owner count can't change before the delete.
    removeMember: async (input) => {
      const organization = this.teamOrg(input.organizationId);
      if (!organization) return { kind: 'not_found' };
      const key = membershipKey(input.userId, input.organizationId);
      const existing = this.members.get(key) ?? null;
      const owners = [...this.members.values()].filter((m) => m.organizationId === input.organizationId && m.role === 'OWNER').length;
      const refusal = removeMemberRefusal(organization, input.userId, existing?.role ?? null, owners, input.byTeam);
      if (refusal) return refusal;
      this.members.delete(key);
      if (input.byTeam) {
        this.clientRecords.endStaffPayroll(input.organizationId, input.userId);
        const tenants = new Set([...this.ints.values()].filter((i) => i.organizationId === input.organizationId).map((i) => i.externalTenantId));
        this.revokeOAuthGrantsWhere((g) => g.userId === input.userId && g.tenantId !== null && tenants.has(g.tenantId), 'member_removed', input.at);
      }
      void this.clientRecords.dropMember(input.organizationId, input.userId);
      this.events.push({ id: randomUUID(), createdAt: input.at, ...input.audit, metadata: { ...(input.audit.metadata ?? {}), role: existing!.role } });
      const revoked = this.dropPersonalLeftovers(input.organizationId, input.userId, input.at, addressesAfterRemoval({ userId: input.userId, actorId: input.audit.actorId, byTeam: input.byTeam }));
      if (input.audit.actorId) this.pushEvents(revoked.map((i) => invitationAudit(i, 'invitation.revoked', input.audit.actorId!, input.audit.requestId ?? null)), input.at);
      return { kind: 'removed', role: existing!.role };
    },
    listOwnersOf: async (organizationIds) => {
      const wanted = new Set(organizationIds);
      return [...this.members.values()]
        .filter((m) => wanted.has(m.organizationId) && m.role === 'OWNER')
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.userId.localeCompare(b.userId))
        .flatMap((m) => {
          const person = this.people.get(m.userId);
          return person ? [{ organizationId: m.organizationId, userId: m.userId, displayName: person.displayName, email: person.email, createdAt: m.createdAt }] : [];
        });
    },
    find: async (userId, organizationId) => clone(this.members.get(membershipKey(userId, organizationId))),
    listByUser: async (userId) => [...this.members.values()].filter((m) => m.userId === userId).map((m) => ({ ...m })),
    listByUsers: async (userIds) => [...this.members.values()].filter((m) => userIds.includes(m.userId)).map((m) => ({ ...m })),
    listByOrganization: async (organizationId) =>
      [...this.members.values()].filter((m) => m.organizationId === organizationId).map((m) => ({ ...m })),
  };

  readonly integrations: IntegrationRepository = {
    findByOrganizationAndProvider: async (organizationId, provider) =>
      clone([...this.ints.values()].find((i) => i.organizationId === organizationId && i.provider === provider)),
    findByProviderAndTenant: async (provider, externalTenantId) =>
      clone([...this.ints.values()].find((i) => i.provider === provider && i.externalTenantId === externalTenantId)),
    listByOrganization: async (organizationId) =>
      [...this.ints.values()].filter((i) => i.organizationId === organizationId).map((i) => ({ ...i })),
    listByOrganizationsAndProvider: async (organizationIds, provider) =>
      [...this.ints.values()].filter((i) => i.provider === provider && organizationIds.includes(i.organizationId)).map((i) => ({ ...i })),
    connect: async (input: ConnectIntegrationInput) => {
      const existing = [...this.ints.values()].find(
        (i) => i.organizationId === input.organizationId && i.provider === input.provider,
      );
      const tenantTaken = [...this.ints.values()].find(
        (i) => i.provider === input.provider && i.externalTenantId === input.externalTenantId && i.id !== existing?.id,
      );
      if (tenantTaken) throw new UniqueViolation('integrations.provider_externalTenantId');
      if (existing) {
        // MUT-593 (ADR-254 D10): the operator approved one tenant on a live connection; another tenant, or coming back
        // after a disconnect, starts with Malafat access off until the operator turns it on again.
        if (existing.externalTenantId !== input.externalTenantId || existing.status === 'DISCONNECTED') Object.assign(existing, { delegationEnabledAt: null, delegationEnabledBy: null });
        existing.externalTenantId = input.externalTenantId;
        existing.displayName = input.displayName;
        existing.status = 'CONNECTED';
        existing.connectedByApiKeyId = input.connectedByApiKeyId;
        existing.connectedAt = input.at;
        existing.disconnectedAt = null;
        return { ...existing };
      }
      const record: IntegrationRecord = {
        id: randomUUID(),
        organizationId: input.organizationId,
        provider: input.provider,
        externalTenantId: input.externalTenantId,
        displayName: input.displayName,
        status: 'CONNECTED',
        connectedByApiKeyId: input.connectedByApiKeyId,
        connectedAt: input.at,
        disconnectedAt: null,
        delegationEnabledAt: null,
        delegationEnabledBy: null,
        returnHosts: [],
      };
      this.ints.set(record.id, record);
      return { ...record };
    },
    disconnect: async (id, at) => {
      const i = this.ints.get(id);
      if (!i) return null;
      i.status = 'DISCONNECTED';
      i.disconnectedAt = at;
      // MUT-1843: no grant is ever made for such an app, and its tenant id is the profile's own: never end another app's.
      if (!readsEntitlementsOnly(i.provider)) this.revokeOAuthGrantsWhere((g) => g.tenantId === i.externalTenantId, 'integration_disconnected', at);
      return { ...i };
    },
    setDelegation: async ({ id, enabled, by, at, audit }) => {
      const i = this.ints.get(id);
      if (!i) return null;
      Object.assign(i, enabled ? { delegationEnabledAt: i.delegationEnabledAt ?? at, delegationEnabledBy: by } : { delegationEnabledAt: null, delegationEnabledBy: null });
      // MUT-960: nothing more to turn on: a Malafat-fed firm's roles apply through `memberSyncAt` (firm.ts `teamFeaturesOn`).
      const grantsRevoked = enabled ? 0 : this.revokeOAuthGrantsWhere((g) => g.tenantId === i.externalTenantId, 'delegation_disabled', at);
      this.pushEvents(audit, at);
      return { integration: { ...i }, grantsRevoked };
    },
    setReturnHosts: async ({ id, hosts, at, audit }) => {
      const i = this.ints.get(id);
      if (!i) return null;
      i.returnHosts = [...hosts];
      this.pushEvents(audit, at);
      return { ...i, returnHosts: [...i.returnHosts] };
    },
    fixLinksOf: async (organizationId, provider) => {
      for (const i of this.ints.values()) if (i.organizationId === organizationId && i.provider === provider) return this.fixLinkMap.has(i.id) ? { ...this.fixLinkMap.get(i.id)! } : null;
      return null;
    },
    setFixLinks: async ({ id, links }) => {
      if (!this.ints.has(id)) return false;
      this.fixLinkMap.set(id, { ...links });
      return true;
    },
    matterLinkOf: async (organizationId, provider) => {
      for (const i of this.ints.values()) if (i.organizationId === organizationId && i.provider === provider) return this.matterLinkMap.get(i.id) ?? null;
      return null;
    },
    setMatterLink: async ({ organizationId, id, template }) => {
      if (this.ints.get(id)?.organizationId !== organizationId) return false;
      if (template === null) this.matterLinkMap.delete(id);
      else this.matterLinkMap.set(id, template);
      return true;
    },
  };
  /** MUT-2612: the `matterUrlTemplate` column, by integration id. */
  private readonly matterLinkMap = new Map<string, string>();
  /** MUT-1883: Malafat's link templates, by integration id (the `malafatFixLinks` column). */
  private readonly fixLinkMap = new Map<string, FixLinkTemplates>();

  readonly externalIdentities: ExternalIdentityRepository = {
    syncMembers: async ({ organizationId, tenantId, members, at, audit, roleAudit }) => {
      const org = this.orgs.get(organizationId);
      if (!org) throw new ForeignKeyViolation('external_identities.organizationId');
      const listed = new Map(members.map((m) => [m.subject, m]));
      const result: MemberSyncResult = { added: 0, changed: 0, removed: 0, pending: 0 };
      const roleChanges: AuditEventInput[] = [];
      for (const m of listed.values()) {
        const key = seatKey('MALAFAT', tenantId, m.subject);
        const seat = this.seats.get(key);
        if (!seat) {
          this.seats.set(key, { id: randomUUID(), provider: 'MALAFAT', tenantId, subject: m.subject, organizationId, email: m.email, malafatRole: m.role, userId: null, linkedAt: null, removedAt: null, marketingEmail: m.marketingEmail ?? null, createdAt: at, updatedAt: at });
          result.added++;
        } else {
          if (seat.removedAt) result.added++;
          else if (seat.malafatRole !== m.role) result.changed++;
          Object.assign(seat, { email: m.email, malafatRole: m.role, organizationId, removedAt: null, updatedAt: at });
          // MUT-2375: held for a pending seat only; absent leaves what is held.
          if (!seat.userId && m.marketingEmail) seat.marketingEmail = { ...m.marketingEmail };
        }
        const current = this.seats.get(key)!;
        if (current.userId) {
          const role = membershipRoleOf(m.role);
          const member = this.members.get(membershipKey(current.userId, organizationId));
          const before = member?.role;
          // MUT-2856: a right that ends with the list is written down too.
          const hadRight = Boolean(member?.moneyRight);
          this.seatMembership(current.userId, organizationId, role, at, 'LIST');
          if (before && (before !== role || hadRight)) roleChanges.push(memberSyncRoleChangeAudit(organizationId, current.userId, before, role, roleAudit ?? SYSTEM_ACTOR));
        } else result.pending++;
      }
      for (const seat of this.seats.values()) {
        if (seat.tenantId !== tenantId || seat.removedAt || listed.has(seat.subject)) continue;
        Object.assign(seat, { removedAt: at, marketingEmail: null, updatedAt: at });
        result.removed++;
        if (seat.userId) {
          this.members.delete(membershipKey(seat.userId, organizationId));
          this.dropPersonalLeftovers(organizationId, seat.userId, at, 'pause');
          this.clientRecords.endStaffPayroll(organizationId, seat.userId);
          const userId = seat.userId;
          this.revokeOAuthGrantsWhere((g) => g.userId === userId && g.tenantId === tenantId, 'member_removed', at);
        }
      }
      if (!org.memberSyncAt) org.memberSyncAt = at;
      this.pushEvents([...audit, ...roleChanges], at);
      return result;
    },
    findBySubject: async (provider, tenantId, subject) => cloneSeat(this.seats.get(seatKey(provider, tenantId, subject))),
    listByUser: async (userId) => [...this.seats.values()].filter((s) => s.userId === userId).map((s) => ({ ...s })),
    listByOrganization: async (organizationId) =>
      [...this.seats.values()].filter((s) => s.organizationId === organizationId && !s.removedAt).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map((s) => ({ ...s })),
    claim: async ({ provider, tenantId, subject, userId, at, audit }) => {
      const seat = this.seats.get(seatKey(provider, tenantId, subject));
      if (!seat || seat.userId !== null || seat.removedAt) return { claimed: false, identity: cloneSeat(seat) };
      if (!this.people.has(userId)) throw new ForeignKeyViolation('external_identities.userId');
      Object.assign(seat, { userId, linkedAt: at, marketingEmail: null, updatedAt: at });
      // A link with no firm (the tenant isn't bound to MTB3A) makes no membership.
      if (seat.organizationId) this.seatMembership(userId, seat.organizationId, membershipRoleOf(seat.malafatRole), at, 'SIGN_IN');
      this.pushEvents(audit, at);
      return { claimed: true, identity: { ...seat } };
    },
    link: async ({ provider, tenantId, subject, userId, email, malafatRole, organizationId, at, audit, rightsGiven }) => {
      const key = seatKey(provider, tenantId, subject);
      const seat = this.seats.get(key);
      if (seat?.userId && seat.userId !== userId) return { kind: 'elsewhere' };
      if (seat?.userId === userId) return { kind: 'linked', identity: { ...seat } };
      if (!this.people.has(userId)) throw new ForeignKeyViolation('external_identities.userId');
      const linked: ExternalIdentityRecord = seat
        ? Object.assign(seat, { userId, linkedAt: at, marketingEmail: null, updatedAt: at })
        : { id: randomUUID(), provider, tenantId, subject, organizationId, email, malafatRole, userId, linkedAt: at, removedAt: null, marketingEmail: null, createdAt: at, updatedAt: at };
      this.seats.set(key, linked);
      // A pending seat's membership comes with the link (D7); a removed seat or a bare link makes none.
      if (linked.organizationId && !linked.removedAt && seat) this.seatMembership(userId, linked.organizationId, seatRoleAtSignIn(membershipRoleOf(linked.malafatRole), membershipRoleOf(malafatRole), rightsGiven === true), at, rightsGiven ? 'SIGN_IN_RIGHTS' : 'SIGN_IN');
      this.pushEvents(audit, at);
      return { kind: 'linked', identity: { ...linked } };
    },
  };

  private readonly businessTeamRows = new Map<string, BusinessTeamRecord>();
  private readonly teamDetailsCarries = new Map<string, CarryRow>();
  readonly businessTeams = memoryBusinessTeams(this.businessTeamRows, this.teamDetailsCarries);
  private readonly businessSetupRows = emptyBusinessSetupRows();
  readonly businessSetup = memoryBusinessSetup(this.businessSetupRows);
  private readonly billingDetailsRows = new Map<string, BillingDetailsRecord>();
  readonly billingDetails = memoryBillingDetails(
    this.billingDetailsRows,
    (organizationId) => [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId).at(-1)?.jurisdiction ?? null,
    (organizationId) => {
      const o = this.orgs.get(organizationId);
      return o != null && o.ownerUserId !== null && isBusinessProfile(o) && o.memberSyncAt === null;
    },
    (organizationId, at) => void this.partnerEventRows.changed(organizationId, at),
  );
  private readonly identityLinks = new Map<string, BarmajiyatIdentityRecord>();
  readonly barmajiyatIdentities: BarmajiyatIdentityRepository = {
    findByUid: async (uid) => [...this.identityLinks.values()].find((r) => r.uid === uid) ?? null,
    findByUser: async (userId) => [...this.identityLinks.values()].find((r) => r.userId === userId) ?? null,
    link: async (input) => {
      if (input.session) {
        const owner = this.people.get(input.userId);
        const session = this.sessionsById.get(input.session.id);
        if (!owner || owner.passwordHash !== input.session.passwordHash || owner.status !== 'ACTIVE' || owner.operatorAt !== null || session?.userId !== input.userId || session.revokedAt !== null) throw new StateConflict('user', 'CREDENTIAL_CHANGED');
      }
      return this.linkIdentityNow(input);
    },
    noteEmail: async (uid, email) => {
      const linked = [...this.identityLinks.values()].find((r) => r.uid === uid);
      if (linked) this.identityLinks.set(linked.id, { ...linked, email });
    },
    unlink: async ({ userId, at, audit }) => {
      const linked = [...this.identityLinks.values()].find((r) => r.userId === userId);
      if (!linked) return null;
      this.identityLinks.delete(linked.id);
      this.pushEvents(audit, at);
      return { ...linked };
    },
  };

  /** One step, like the Prisma store's linkIdentityTx: shared by link(), the session and the new account (MUT-1753). */
  /** No transaction here: a Barmajiyat account already connected is refused before the first write. */
  private assertUidFree(pending: PendingIdentityLink | undefined): void {
    if (pending && [...this.identityLinks.values()].some((r) => r.uid === pending.uid)) throw new StateConflict('barmajiyat_identity', 'UID_TAKEN');
  }

  /** MUT-2599: as `connectNewPersonTx`. */
  private connectNewPerson(pending: PendingIdentityLink | undefined, userId: string, organizationId: string, at: Date, requestId: string | null): void {
    if (!pending) return;
    this.linkIdentityNow({ ...pending, userId, at, audit: [{ organizationId, actorType: 'USER', actorId: userId, action: 'user.identity_linked', entityType: 'user', entityId: userId, metadata: { proof: pending.proof, created: true }, requestId }] });
  }

  private linkIdentityNow({ uid, userId, proof, at, audit }: { uid: string; userId: string; proof: IdentityProof; at: Date; audit: AuditEventInput[] }): { linked: true; identity: BarmajiyatIdentityRecord; created: boolean } | { linked: false; reason: 'UID_TAKEN' | 'USER_LINKED' } {
    const byUid = [...this.identityLinks.values()].find((r) => r.uid === uid);
    if (byUid?.userId === userId) return { linked: true, identity: byUid, created: false };
    if (byUid) return { linked: false, reason: 'UID_TAKEN' };
    if ([...this.identityLinks.values()].some((r) => r.userId === userId)) return { linked: false, reason: 'USER_LINKED' };
    const identity: BarmajiyatIdentityRecord = { id: randomUUID(), uid, userId, proof, linkedAt: at, email: null };
    this.identityLinks.set(identity.id, identity);
    this.pushEvents(audit, at);
    return { linked: true, identity, created: true };
  }

  readonly malafatSignIns: MalafatSignInRepository = {
    create: async ({ stateDigest, codeVerifier, tenantSlug, client, appChallenge, at, expiresAt }) => {
      const row = { id: randomUUID(), stateDigest, codeVerifier, tenantSlug, client, appChallenge, createdAt: at, expiresAt, callbackAt: null, facts: null, outcome: null, userId: null, resultDigest: null, resultExpiresAt: null, resultUsedAt: null, ticketDigest: null, ticketExpiresAt: null, linkProvenAt: null, linkSecondStep: null, completedAt: null };
      this.malafatFlows.set(row.id, row);
      return flowRecordOf(row);
    },
    claimCallback: async (stateDigest, at) => {
      const row = [...this.malafatFlows.values()].find((f) => f.stateDigest === stateDigest);
      if (!row || row.callbackAt || row.expiresAt <= at) return null;
      row.callbackAt = at;
      return flowRecordOf(row);
    },
    recordResult: async ({ id, facts, outcome, userId, resultDigest, resultExpiresAt }) => {
      const row = this.malafatFlows.get(id);
      if (row) Object.assign(row, { facts: { ...facts }, outcome, userId, resultDigest, resultExpiresAt });
    },
    claimResult: async (resultDigest, at) => {
      const row = [...this.malafatFlows.values()].find((f) => f.resultDigest === resultDigest);
      if (!row || row.resultUsedAt || !row.resultExpiresAt || row.resultExpiresAt <= at) return null;
      row.resultUsedAt = at;
      return flowRecordOf(row);
    },
    issueTicket: async ({ id, ticketDigest, ticketExpiresAt }) => {
      const row = this.malafatFlows.get(id);
      if (row) Object.assign(row, { ticketDigest, ticketExpiresAt });
    },
    findByTicket: async (ticketDigest, at) => {
      const row = [...this.malafatFlows.values()].find((f) => f.ticketDigest === ticketDigest);
      return row && !row.completedAt && row.ticketExpiresAt && row.ticketExpiresAt > at ? flowRecordOf(row) : null;
    },
    proveLink: async ({ id, userId, at, secondStep }) => {
      const row = this.malafatFlows.get(id);
      if (row) Object.assign(row, { userId, linkProvenAt: at, linkSecondStep: secondStep ?? null });
    },
    claimCompletion: async (ticketDigest, at) => {
      const row = [...this.malafatFlows.values()].find((f) => f.ticketDigest === ticketDigest);
      if (!row || row.completedAt || !row.ticketExpiresAt || row.ticketExpiresAt <= at) return null;
      row.completedAt = at;
      return flowRecordOf(row);
    },
  };

  /** MUT-2651 (ADR-792): `settle_firm_owner` of the migration, over this store's rows. */
  private settleFirmOwner(organizationId: string): void {
    const org = this.orgs.get(organizationId);
    if (!org || !isUncreatedFirm(org)) return;
    const current = org.firmOwnerUserId ?? null;
    if (current === null && org.firmOwnerAuto === false) return;
    const candidates = [...this.members.values()]
      .filter((m) => m.organizationId === organizationId)
      .flatMap((m) => {
        const person = this.people.get(m.userId);
        return person ? [{ userId: m.userId, role: m.role, status: person.status, closing: person.closure != null, userCreatedAt: person.createdAt }] : [];
      });
    const next = settledFirmOwner(current, candidates);
    if (next === current) return;
    org.firmOwnerUserId = next;
    org.firmOwnerAuto = next === null;
    if (next) this.pushEvents([firmOwnerAudit(organizationId, next, current ? 'owner_left' : 'had_none', current && this.people.has(current) ? current : null)], new Date());
  }

  /** MUT-594: a seat's membership, created or re-roled (the Prisma store's upsert). */
  private seatMembership(userId: string, organizationId: string, seatRole: MembershipRole, at: Date, source: SeatSource): void {
    this.startAccess(userId, organizationId, at);
    const key = membershipKey(userId, organizationId);
    const existing = this.members.get(key);
    const role = roleFromSeat(existing ?? null, seatRole, source);
    if (!role) return;
    if (existing) {
      existing.role = role;
      delete existing.moneyRight;
      delete existing.moneyRightByUserId;
      delete existing.moneyRightAt;
      if (role !== 'OWNER') delete existing.ownerThroughMalafatAt;
      this.members.changed(organizationId);
    } else this.members.set(key, { userId, organizationId, role, createdAt: at });
    if (role !== 'BOOKKEEPER') this.clientRecords.endStaffPayroll(organizationId, userId);
  }

  readonly audit: AuditRepository = {
    append: async (event: AuditEventInput) => {
      this.lastAuditAtMs = Math.max(Date.now(), this.lastAuditAtMs + 1);
      const record: AuditEventRecord = { id: randomUUID(), createdAt: new Date(this.lastAuditAtMs), ...event };
      this.events.push(record);
      return { ...record };
    },
    listByOrganization: async (organizationId, limit) =>
      this.events
        .filter((e) => e.organizationId === organizationId)
        .slice(-limit)
        .reverse()
        .map((e) => ({ ...e })),
    list: async (organizationId, filter: AuditFilter, page) =>
      paginate(
        this.events.filter(
          (e) =>
            e.organizationId === organizationId &&
            (!filter.entityType || e.entityType === filter.entityType) &&
            (!filter.entityId || e.entityId === filter.entityId) &&
            (!filter.action || e.action === filter.action) &&
            !(filter.excludeEntityTypes ?? []).includes(e.entityType) &&
            !(filter.excludeActions ?? []).includes(e.action),
        ),
        page,
      ),
    countSince: async (filter, since) =>
      this.events.filter((e) => e.entityType === filter.entityType && e.entityId === filter.entityId && e.action === filter.action && e.createdAt.getTime() >= since.getTime()).length,
    changedSince: async (organizationId, entityTypes, since) =>
      this.events.some((e) => e.organizationId === organizationId && entityTypes.includes(e.entityType) && e.createdAt.getTime() > since.getTime()),
  };

  /** MUT-2547: a live, uploaded paper on no issued document (never a cheque's photo or an attached invoice, which others point at). */
  /** MUT-2763: the statement Confirm that made this payment, or the one it stands for after corrections (Postgres's statementMadePayments). */
  private madeByStatement(p: PaymentRecord): string | null {
    if (p.statementConfirmId) return p.statementConfirmId;
    if (!p.statementLinkConfirmId) return null;
    let previous = p.replacesPaymentId ? this.pays.get(p.replacesPaymentId) : undefined;
    while (previous && !previous.statementConfirmId) previous = previous.replacesPaymentId ? this.pays.get(previous.replacesPaymentId) : undefined;
    return previous?.statementConfirmId === p.statementLinkConfirmId ? p.statementLinkConfirmId : null;
  }

  private isUnplaced(f: AttachmentRecord, organizationId: string): boolean {
    return f.organizationId === organizationId && !notApiFile(f.kind) && f.status === 'READY' && !f.deletedAt && !!f.paperKind && !f.customerId && !f.projectId && !f.paymentId && !f.issuedDocumentId;
  }

  readonly attachments: AttachmentRepository = {
    create: async (input: Omit<CreateAttachmentInput, 'storageKey'>, at) => {
      const record: AttachmentRecord = { id: randomUUID(), ...input, storageKey: '', status: 'PENDING_UPLOAD', createdAt: at, completedAt: null, deletedAt: null };
      this.files.set(record.id, record);
      return { ...record };
    },
    setKey: async (organizationId, id, storageKey) => {
      const f = this.files.get(id);
      if (!f || f.organizationId !== organizationId || notApiFile(f.kind)) return null;
      f.storageKey = storageKey;
      return { ...f };
    },
    getById: async (organizationId, id) => {
      const f = this.files.get(id);
      // MUT-992 (ADR-396): payroll's files share the table and are never an attachment's.
      return f && f.organizationId === organizationId && !f.deletedAt && !notApiFile(f.kind) ? { ...f } : null;
    },
    list: async (organizationId, filter: AttachmentFilter, page) =>
      paginate(
        [...this.files.values()].filter(
          (f) =>
            f.organizationId === organizationId &&
            !notApiFile(f.kind) &&
            f.status === 'READY' &&
            !f.deletedAt &&
            !f.paperKind &&
            (!filter.customerId || f.customerId === filter.customerId) &&
            (!filter.projectId || f.projectId === filter.projectId) &&
            (!filter.paymentId || f.paymentId === filter.paymentId) &&
            (!filter.kind || f.kind === filter.kind),
        ),
        page,
      ),
    complete: async (organizationId, id, at, generation) => {
      const f = this.files.get(id);
      if (!f || f.organizationId !== organizationId || f.deletedAt || notApiFile(f.kind)) return null;
      if (f.status !== 'READY') {
        f.status = 'READY';
        f.completedAt = at;
        // MUT-56: only when sent, so a local-mode record (no scanner, no generation) keeps the local records format.
        if (generation) Object.assign(f, { objectGeneration: generation });
      }
      return { ...f };
    },
    softDelete: async (organizationId, id, at) => {
      const f = this.files.get(id);
      if (!f || f.organizationId !== organizationId || notApiFile(f.kind)) return null;
      if (!f.deletedAt) f.deletedAt = at;
      return { ...f };
    },
    createPaper: async (input, at) => {
      const created = await this.attachments.create(input, at);
      return (await this.attachments.setKey(created.organizationId, created.id, storageKey(created.organizationId, created.id))) ?? created;
    },
    completePaper: (organizationId, id, at, generation) => this.attachments.complete(organizationId, id, at, generation),
    createOwnEntryFile: async (input, at) => (this.pays.get(input.paymentId ?? '')?.organizationId === input.organizationId ? this.attachments.createPaper(input, at) : null),
    completeOwnEntryFile: (organizationId, id, at, generation) => this.attachments.complete(organizationId, id, at, generation),
    listUnplaced: async (organizationId, limit) =>
      [...this.files.values()]
        .filter((f) => this.isUnplaced(f, organizationId))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((f) => ({ ...f })),
    countUnplaced: async (organizationId) => [...this.files.values()].filter((f) => this.isUnplaced(f, organizationId)).length,
    placeOnCustomer: async (organizationId, id, customerId) => {
      const f = this.files.get(id);
      if (!f || !this.isUnplaced(f, organizationId)) return null;
      Object.assign(f, { customerId, paperKind: null });
      return { ...f };
    },
    removeUnplaced: async (organizationId, id, at) => {
      const f = this.files.get(id);
      if (!f || !this.isUnplaced(f, organizationId)) return null;
      f.deletedAt = at;
      return { ...f };
    },
    papersOf: async (organizationId, issuedDocumentId, limit) =>
      [...this.files.values()]
        .filter((f) => f.organizationId === organizationId && f.issuedDocumentId === issuedDocumentId && !f.deletedAt && !notApiFile(f.kind))
        .sort((a, b) => (a.linkedAt?.getTime() ?? 0) - (b.linkedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((f) => ({ ...f })),
    countPapers: async (organizationId, issuedDocumentId) => [...this.files.values()].filter((f) => f.organizationId === organizationId && f.issuedDocumentId === issuedDocumentId && !f.deletedAt && !notApiFile(f.kind)).length,
    linkPaper: async (organizationId, id, link) => {
      const f = this.files.get(id);
      if (!f || f.organizationId !== organizationId || f.deletedAt || notApiFile(f.kind) || !f.paperKind || f.issuedDocumentId) return { kind: 'not_found' as const };
      Object.assign(f, { issuedDocumentId: link.issuedDocumentId, paperKind: link.paperKind, invoiceNumber: link.number, invoiceDate: link.date, linkedAt: link.at, linkedByUserId: link.userId });
      return { kind: 'linked' as const, paper: { ...f } };
    },
    unlinkPaper: async (organizationId, id, issuedDocumentId) => {
      const f = this.files.get(id);
      if (!f || f.organizationId !== organizationId || f.deletedAt || f.issuedDocumentId !== issuedDocumentId) return { kind: 'not_found' as const };
      Object.assign(f, { issuedDocumentId: null, linkedAt: null, linkedByUserId: null });
      return { kind: 'unlinked' as const, paper: { ...f } };
    },
  };

  /**
   * MUT-56: the scan state machine over the file maps. A record with no scan fields (made before any scan) reads as
   * PENDING. MUT-507: invoice-inbox items are the third kind, live while TO_REVIEW or APPROVED.
   */
  readonly scans: ScanRepository = {
    claimNext: async (now, leaseMs) => {
      for (const kind of SCAN_KINDS) {
        const due = this.scanRowsOf(kind)
          .filter((r) => (r.scanStatus ?? 'PENDING') === 'PENDING' && this.scanLive(kind, r) && r.storageKey !== '' && (!r.scanLeaseUntil || r.scanLeaseUntil < now))
          .sort((a, b) => (a.scanQueuedAt?.getTime() ?? 0) - (b.scanQueuedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1));
        const r = due[0];
        if (!r) continue;
        Object.assign(r, { scanStatus: 'PENDING', scanLeaseUntil: new Date(now.getTime() + leaseMs), scanAttempts: (r.scanAttempts ?? 0) + 1, scanQueuedAt: r.scanQueuedAt ?? now });
        return scanTargetOf(kind, r, now);
      }
      return null;
    },
    failExhausted: async (now, maxAttempts, maxAgeMs) => {
      const failed: ScanTarget[] = [];
      for (const kind of SCAN_KINDS) {
        for (const r of this.scanRowsOf(kind)) {
          if ((r.scanStatus ?? 'PENDING') !== 'PENDING' || !this.scanLive(kind, r)) continue;
          if (r.scanLeaseUntil && r.scanLeaseUntil >= now) continue;
          const old = r.scanQueuedAt ? now.getTime() - r.scanQueuedAt.getTime() > maxAgeMs : false;
          if ((r.scanAttempts ?? 0) >= maxAttempts || old) {
            Object.assign(r, { scanStatus: 'FAILED', scanLeaseUntil: null });
            failed.push(scanTargetOf(kind, r, now));
          }
        }
      }
      return failed;
    },
    pinGeneration: async (t, generation) => {
      const r = this.scanRow(t.kind, t.id);
      if (r && (r.scanStatus ?? 'PENDING') === 'PENDING' && this.scanLive(t.kind, r) && !r.objectGeneration) r.objectGeneration = generation;
    },
    applyVerdict: async (t, generation, v, at) => {
      const r = this.scanRow(t.kind, t.id);
      if (!r || (r.scanStatus ?? 'PENDING') !== 'PENDING' || !this.scanLive(t.kind, r)) return false;
      if (r.objectGeneration && r.objectGeneration !== generation) return false;
      Object.assign(r, { scanStatus: v.verdict, objectGeneration: generation, scanLeaseUntil: null, scannedAt: at, scanEngine: v.engine.slice(0, 80) });
      return true;
    },
    markFailed: async (t) => {
      const r = this.scanRow(t.kind, t.id);
      if (!r || (r.scanStatus ?? 'PENDING') !== 'PENDING') return false;
      Object.assign(r, { scanStatus: 'FAILED', scanLeaseUntil: null });
      return true;
    },
    rescan: async (kind, id, at) => {
      const r = this.scanRow(kind, id);
      if (!r || r.scanStatus !== 'FAILED' || !this.scanLive(kind, r)) return false;
      Object.assign(r, { scanStatus: 'PENDING', scanAttempts: 0, scanLeaseUntil: null, scanQueuedAt: at });
      return true;
    },
    report: async () => {
      const count = (kind: ScanKind) => {
        const out = { PENDING: 0, CLEAN: 0, INFECTED: 0, FAILED: 0 };
        for (const r of this.scanRowsOf(kind)) if (this.scanLive(kind, r)) out[r.scanStatus ?? 'PENDING'] += 1;
        return out;
      };
      return { attachments: count('attachment'), expenseReceipts: count('expense_receipt'), incomeInvoices: count('income_invoice') };
    },
  };

  /** The live rows of one scan kind (never copies). */
  private scanRowsOf(kind: ScanKind): ScanRow[] {
    if (kind === 'attachment') return [...this.files.values()];
    if (kind === 'expense_receipt') return [...this.expReceipts.values()];
    if (kind === 'thread_file') return this.support.threadFileRows();
    return this.incomeInvoices.allRows();
  }

  private scanRow(kind: ScanKind, id: string): ScanRow | undefined {
    if (kind === 'attachment') return this.files.get(id);
    if (kind === 'expense_receipt') return this.expReceipts.get(id);
    if (kind === 'thread_file') return this.support.threadFileRow(id);
    return this.incomeInvoices.row(id);
  }

  /** A file row's bytes are live: READY and not deleted; MUT-507: an inbox item while TO_REVIEW or APPROVED. */
  private scanLive(kind: ScanKind, r: ScanRow): boolean {
    if (kind === 'income_invoice') return INCOME_INVOICE_LIVE_STATUSES.includes((r as IncomeInvoiceRecord).status);
    if (kind === 'thread_file') return (r as SupportMessageFileRecord).status === 'READY';
    const f = r as AttachmentRecord | ExpenseReceiptRecord;
    return f.status === 'READY' && !f.deletedAt;
  }

  readonly idempotency: IdempotencyRepository = {
    claim: async ({ organizationId, key, operation, fingerprint, at, staleBefore }): Promise<IdempotencyClaim> => {
      const id = `${organizationId}:${key}`;
      const existing = this.idem.get(id);
      const outcome = resolveClaim(existing, operation, fingerprint);
      if (outcome === 'new') {
        this.idem.set(id, { organizationId, key, operation, fingerprint, status: 'PENDING', responseStatus: null, responseBody: null, createdAt: at, completedAt: null });
        return { kind: 'new' };
      }
      if (outcome === 'replay') return { kind: 'replay', record: { ...existing! } };
      if (outcome === 'in_progress' && staleBefore && existing!.createdAt < staleBefore) {
        existing!.createdAt = at;
        return { kind: 'new' };
      }
      return { kind: outcome };
    },
    complete: async ({ organizationId, key, responseStatus, responseBody, at }) => {
      const r = this.idem.get(`${organizationId}:${key}`);
      if (!r) return;
      r.status = 'COMPLETED';
      r.responseStatus = responseStatus;
      r.responseBody = responseBody;
      r.completedAt = at;
    },
    fail: async ({ organizationId, key }) => {
      this.idem.delete(`${organizationId}:${key}`);
    },
    get: async (organizationId, key) => clone(this.idem.get(`${organizationId}:${key}`)),
  };

  /** MUT-131: same state machine as `idempotency`, keyed by user instead of organization. */
  readonly userIdempotency: UserIdempotencyRepository = {
    claim: async ({ userId, key, operation, fingerprint, at, staleBefore }): Promise<UserIdempotencyClaim> => {
      const id = `${userId}:${key}`;
      const existing = this.userIdem.get(id);
      const outcome = resolveClaim(existing, operation, fingerprint);
      if (outcome === 'new') {
        this.userIdem.set(id, { userId, key, operation, fingerprint, status: 'PENDING', responseStatus: null, responseBody: null, createdAt: at, completedAt: null });
        return { kind: 'new' };
      }
      if (outcome === 'replay') return { kind: 'replay', record: { ...existing! } };
      if (outcome === 'in_progress' && staleBefore && existing!.createdAt < staleBefore) {
        existing!.createdAt = at;
        return { kind: 'new' };
      }
      return { kind: outcome };
    },
    complete: async ({ userId, key, responseStatus, responseBody, at }) => {
      const r = this.userIdem.get(`${userId}:${key}`);
      if (!r) return;
      r.status = 'COMPLETED';
      r.responseStatus = responseStatus;
      r.responseBody = responseBody;
      r.completedAt = at;
    },
    fail: async ({ userId, key }) => {
      this.userIdem.delete(`${userId}:${key}`);
    },
    get: async (userId, key) => clone(this.userIdem.get(`${userId}:${key}`)),
  };

  readonly externalReferences: ExternalReferenceRepository = {
    link: async (input, at) => {
      for (const r of this.refs.values()) {
        if (r.organizationId === input.organizationId && r.provider === input.provider && r.entityType === input.entityType && r.externalId === input.externalId) {
          throw new UniqueViolation('external_references.organizationId_provider_entityType_externalId');
        }
        if (r.provider === input.provider && r.entityType === input.entityType && r.entityId === input.entityId) {
          throw new UniqueViolation('external_references.provider_entityType_entityId');
        }
      }
      const record: ExternalReferenceRecord = { id: randomUUID(), ...input, createdAt: at };
      this.refs.set(record.id, record);
      return { ...record };
    },
    findByExternalId: async (organizationId, provider, entityType, externalId) =>
      clone([...this.refs.values()].find((r) => r.organizationId === organizationId && r.provider === provider && r.entityType === entityType && r.externalId === externalId)),
    findByExternalIds: async (organizationId, provider, entityType, externalIds) => {
      const wanted = new Set(externalIds);
      return [...this.refs.values()]
        .filter((r) => r.organizationId === organizationId && r.provider === provider && r.entityType === entityType && wanted.has(r.externalId))
        .map((r) => ({ ...r }));
    },
    findByEntities: async (organizationId, entityType, entityIds) => {
      const wanted = new Set(entityIds);
      return [...this.refs.values()]
        .filter((r) => r.organizationId === organizationId && r.entityType === entityType && wanted.has(r.entityId))
        .map((r) => ({ ...r }));
    },
  };

  /** MUT-2043: the last reminder per customer (customerId → when, who). */
  private readonly reminded = new Map<string, { organizationId: string; at: Date; userId: string }>();
  /** MUT-1515 (ADR-743): budgets; the snapshot holds these maps. */
  private readonly budgetMaps: BudgetMaps = { budgets: new Map(), budgetLines: new Map(), budgetLineChanges: new Map(), budgetSettings: new Map() };
  readonly budgets: BudgetRepository = memoryBudgets(this.budgetMaps);
  /** MUT-2452 (ADR-750 d5): Pay yourself; the snapshot holds this map. */
  private readonly ownWithdrawalRows = new Map<string, OwnWithdrawalRecord>();
  readonly ownWithdrawals: OwnWithdrawalRepository = memoryOwnWithdrawals(this.ownWithdrawalRows, (organizationId, dates) => this.assertOpenMonths(organizationId, dates));
  /** MUT-2456 (ADR-750): goals; the snapshot holds these maps. */
  private readonly savingsGoalMaps: SavingsGoalMaps = { savingsGoals: new Map(), savingsGoalEntries: new Map() };
  readonly savingsGoals: SavingsGoalRepository = memorySavingsGoals(this.savingsGoalMaps, (organizationId, id) => {
    const expense = this.exps.get(id);
    return expense?.organizationId === organizationId && expense.deletedAt === null;
  });
  /** MUT-2462 (ADR-777): what is regular; the snapshot holds the items. */
  private readonly regularItemRows = new Map<string, RegularItemRecord>();
  private readonly regularDismissedRows = new Map<string, { organizationId: string; key: string }>();
  private readonly regularMonthRows = new Map<string, RegularMonthRecord>();
  readonly regularItems: RegularItemRepository = memoryRegularItems(this.regularItemRows, this.regularDismissedRows, this.regularMonthRows);
  /** MUT-2007: saved items, newest-used first. */
  private readonly savedItemRows = new Map<string, SavedItemRecord>();
  readonly savedItems: SavedItemRepository = {
    create: async (organizationId, item, createdByUserId, cap, at) => {
      const rows = [...this.savedItemRows.values()].filter((r) => r.organizationId === organizationId && !r.archivedAt);
      const same = rows.find((r) => sameSavedItem(r, item));
      if (same) return { kind: 'exists', item: { ...same } };
      if (cap !== null && rows.length >= cap) return { kind: 'cap', used: rows.length };
      const row: SavedItemRecord = { id: randomUUID(), organizationId, ...item, archivedAt: null, useCount: 0, lastUsedAt: null, version: 1, createdByUserId, createdAt: at, updatedAt: at };
      this.savedItemRows.set(row.id, row);
      return { kind: 'created', item: { ...row } };
    },
    getById: async (organizationId, id) => {
      const row = this.savedItemRows.get(id);
      return row && row.organizationId === organizationId ? { ...row } : null;
    },
    list: async (organizationId, { search, currency, includeArchived }, limit) =>
      [...this.savedItemRows.values()]
        .filter((r) => r.organizationId === organizationId && (includeArchived || !r.archivedAt) && (!currency || r.currency === currency) && (!search || r.searchText.includes(search)))
        .sort((a, b) => (b.lastUsedAt?.getTime() ?? 0) - (a.lastUsedAt?.getTime() ?? 0) || b.useCount - a.useCount || b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((r) => ({ ...r })),
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const row = this.savedItemRows.get(id);
      if (!row || row.organizationId !== organizationId) return { kind: 'not_found' };
      if (row.version !== expectedVersion) return { kind: 'conflict', item: { ...row } };
      const next: SavedItemRecord = { ...row, ...patch, version: row.version + 1, updatedAt: at };
      const same = [...this.savedItemRows.values()].find((r) => r.id !== id && r.organizationId === organizationId && !r.archivedAt && !row.archivedAt && sameSavedItem(r, next));
      if (same) return { kind: 'exists', item: { ...same } };
      this.savedItemRows.set(id, next);
      return { kind: 'updated', item: { ...next } };
    },
    setArchived: async (organizationId, id, archived, at) => {
      const row = this.savedItemRows.get(id);
      if (!row || row.organizationId !== organizationId) return null;
      if (!!row.archivedAt !== archived) {
        row.archivedAt = archived ? at : null;
        row.version += 1;
        row.updatedAt = at;
      }
      return { ...row };
    },
    countLive: async (organizationId) => [...this.savedItemRows.values()].filter((r) => r.organizationId === organizationId && !r.archivedAt).length,
    touch: async (organizationId, ids, at) => {
      for (const id of new Set(ids)) {
        const row = this.savedItemRows.get(id);
        if (row && row.organizationId === organizationId) {
          row.useCount += 1;
          row.lastUsedAt = at;
        }
      }
    },
  };

  /** MUT-2006: the reminders' history, with the undone ones kept apart. */
  private readonly reminderLog: Array<CustomerReminderLogRecord & { undoneAt: Date | null; prevLink?: PrevLinkState | null }> = [];
  readonly customerReminders: CustomerReminderRepository = {
    record: async (input) => {
      const customer = this.custs.get(input.customerId);
      if (!customer || customer.organizationId !== input.organizationId || customer.status !== 'ACTIVE') return null;
      const row = { id: randomUUID(), organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, receivableIds: [...input.receivableIds], channel: input.channel, messageLanguage: input.messageLanguage, remindedAt: input.at, remindedByUserId: input.userId, undoneAt: null, prevLink: input.prevLink ?? null, sequenceId: input.sequenceId ?? null, stage: input.stage ?? null, registered: input.registered ?? null };
      this.reminderLog.push(row);
      this.reminded.set(input.customerId, { organizationId: input.organizationId, at: input.at, userId: input.userId });
      return logRecordOf(row);
    },
    undo: async ({ organizationId, id, userId, at, windowMs }) => {
      const row = this.reminderLog.find((r) => r.id === id && r.organizationId === organizationId);
      if (!row || row.undoneAt || row.remindedByUserId !== userId || at.getTime() - row.remindedAt.getTime() > windowMs) return false;
      row.undoneAt = at;
      // MUT-2275: the link goes back to what it said before this reminder (a revoked link stays revoked).
      const prev = row.prevLink ? this.statementLinkMap.get(row.prevLink.linkId) : undefined;
      if (row.prevLink && prev && prev.organizationId === organizationId && prev.revokedAt === null) {
        prev.payMethodIds = row.prevLink.payMethodIds ? [...row.prevLink.payMethodIds] : null;
        prev.payDetailsUntil = row.prevLink.payDetailsUntil;
        prev.language = row.prevLink.language;
      }
      const left = this.reminderLog.filter((r) => r.customerId === row.customerId && !r.undoneAt).sort((a, b) => b.remindedAt.getTime() - a.remindedAt.getTime())[0];
      if (left) this.reminded.set(row.customerId, { organizationId, at: left.remindedAt, userId: left.remindedByUserId ?? userId });
      else this.reminded.delete(row.customerId);
      return true;
    },
    history: async (organizationId, customerId, { currency, limit }) =>
      this.reminderLog
        .filter((r) => r.organizationId === organizationId && r.customerId === customerId && !r.undoneAt && (!currency || r.currency === currency) && SENT.has(r.channel))
        .sort((a, b) => b.remindedAt.getTime() - a.remindedAt.getTime())
        .slice(0, limit)
        .map((r) => logRecordOf(r)),
    lastByCurrency: async (organizationId, customerId) => {
      const out = new Map<string, CustomerReminderLogRecord>();
      for (const r of [...this.reminderLog].sort((a, b) => b.remindedAt.getTime() - a.remindedAt.getTime())) {
        if (r.organizationId !== organizationId || r.customerId !== customerId || r.undoneAt || out.has(r.currency) || !SENT.has(r.channel)) continue;
        out.set(r.currency, logRecordOf(r));
      }
      return out;
    },
    logOf: async (organizationId, customerId, currency) =>
      this.reminderLog
        .filter((r) => r.organizationId === organizationId && r.customerId === customerId && r.currency === currency && !r.undoneAt)
        .sort((a, b) => a.remindedAt.getTime() - b.remindedAt.getTime())
        .map((r) => logRecordOf(r)),
    stepsOf: async (organizationId, sequenceIds) => {
      const out = new Map<string, CustomerReminderLogRecord[]>();
      const wanted = new Set(sequenceIds);
      for (const r of [...this.reminderLog].sort((a, b) => a.remindedAt.getTime() - b.remindedAt.getTime())) {
        if (r.organizationId !== organizationId || r.undoneAt || r.sequenceId === null || !wanted.has(r.sequenceId)) continue;
        out.set(r.sequenceId, [...(out.get(r.sequenceId) ?? []), logRecordOf(r)]);
      }
      return out;
    },
    markReminded: async ({ organizationId, customerId, userId, at }) => {
      const customer = this.custs.get(customerId);
      if (!customer || customer.organizationId !== organizationId || customer.status !== 'ACTIVE') return false;
      this.reminded.set(customerId, { organizationId, at, userId });
      return true;
    },
    lastRemindedOf: async (organizationId, customerIds) => {
      const out = new Map<string, Date>();
      for (const id of customerIds) {
        const row = this.reminded.get(id);
        if (row && row.organizationId === organizationId) out.set(id, row.at);
      }
      return out;
    },
  };

  /** MUT-2322 (epic MUT-2321): collection policies and sequences. Hosted only, so not in snapshot()/restore() (as ways to pay). */
  private readonly collectionPolicyMap = new Map<string, CollectionPolicyRecord>();
  /** MUT-2338: customerId → collection level. Not in the snapshot: a device has no Collections. */
  private readonly collectionLevelMap = new Map<string, string>();
  private readonly collectionSequenceMap = new Map<string, CollectionSequenceRecord>();
  private readonly collectionPushDays = new Map<string, string>();
  readonly collectionPushLog: CollectionPushLogRepository = {
    claim: async (userId, day) => {
      if (this.collectionPushDays.get(userId) === day) return false;
      this.collectionPushDays.set(userId, day);
      return true;
    },
  };

  private readonly vendorAliasMap = new Map<string, VendorAliasRecord & { userId: string }>();
  readonly vendorAliases: VendorAliasRepository = {
    listOf: async (userId) =>
      [...this.vendorAliasMap.values()]
        .filter((a) => a.userId === userId)
        .map(({ aliasKey, vendorKey, vendorName }) => ({ aliasKey, vendorKey, vendorName }))
        .sort((a, b) => a.aliasKey.localeCompare(b.aliasKey)),
    learn: async (userId, { aliasKey, vendorKey, vendorName }) => {
      for (const a of this.vendorAliasMap.values()) if (a.userId === userId && a.vendorKey === aliasKey) Object.assign(a, { vendorKey, vendorName });
      this.vendorAliasMap.set(`${userId}|${aliasKey}`, { userId, aliasKey, vendorKey, vendorName });
    },
  };
  private readonly homeDismissalMap = new Map<string, HomeDismissal & { organizationId: string; userId: string }>();
  readonly homeDismissals: HomeDismissalRepository = {
    listOf: async (organizationId, userId) => [...this.homeDismissalMap.values()].filter((d) => d.organizationId === organizationId && d.userId === userId).map(({ item, until }) => ({ item, until })),
    put: async ({ organizationId, userId, item, until }) => void this.homeDismissalMap.set(`${organizationId}|${userId}|${item}`, { organizationId, userId, item, until }),
    remove: async (organizationId, userId, item) => this.homeDismissalMap.delete(`${organizationId}|${userId}|${item}`),
  };

  readonly collectionPolicies: CollectionPolicyRepository = {
    get: async (organizationId) => {
      const row = this.collectionPolicyMap.get(organizationId);
      return row ? structuredClone(row) : null;
    },
    put: async ({ organizationId, expectedVersion, policy, userId, at }) => {
      if (!this.orgs.has(organizationId)) return { kind: 'not_found' as const };
      const current = this.collectionPolicyMap.get(organizationId) ?? null;
      const version = current?.version ?? 1;
      const record: CollectionPolicyRecord = { organizationId, ...structuredClone(policy), version: version + 1, updatedAt: at, updatedByUserId: userId };
      if (version !== expectedVersion) return { kind: 'stale' as const, record: current ? structuredClone(current) : { ...record, version } };
      this.collectionPolicyMap.set(organizationId, record);
      return { kind: 'updated' as const, record: structuredClone(record) };
    },
    autoStartProfiles: async () => [...this.collectionPolicyMap.values()].filter((p) => p.autoStart).map((p) => p.organizationId).sort(),
  };
  readonly collectionSequences: CollectionSequenceRepository = {
    start: async ({ organizationId, customerId, currency, anchorOn, userId, at }) => {
      const customer = this.custs.get(customerId);
      if (!customer || customer.organizationId !== organizationId || customer.status !== 'ACTIVE') return { kind: 'not_found' as const };
      const open = [...this.collectionSequenceMap.values()].find((q) => q.organizationId === organizationId && q.customerId === customerId && q.currency === currency && q.state !== 'ENDED');
      if (open) return { kind: 'exists' as const, record: { ...open } };
      const record: CollectionSequenceRecord = { id: randomUUID(), organizationId, customerId, currency, state: 'ACTIVE', anchorOn, startedAt: at, startedByUserId: userId, pausedAt: null, pauseReason: null, promisedOn: null, endedAt: null, endReason: null, version: 1, createdAt: at, updatedAt: at };
      this.collectionSequenceMap.set(record.id, record);
      return { kind: 'created' as const, record: { ...record } };
    },
    get: async (organizationId, id) => {
      const row = this.collectionSequenceMap.get(id);
      return row && row.organizationId === organizationId ? { ...row } : null;
    },
    openOf: async (organizationId, customerId) =>
      [...this.collectionSequenceMap.values()].filter((q) => q.organizationId === organizationId && q.customerId === customerId && q.state !== 'ENDED').sort(compareByCreatedAtThenId).map((q) => ({ ...q })),
    latestOf: async (organizationId, customerId, currency) => {
      const rows = [...this.collectionSequenceMap.values()].filter((q) => q.organizationId === organizationId && q.customerId === customerId && q.currency === currency).sort(compareByCreatedAtThenId);
      const last = rows[rows.length - 1];
      return last ? { ...last } : null;
    },
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const row = this.collectionSequenceMap.get(id);
      if (!row || row.organizationId !== organizationId) return { kind: 'not_found' as const };
      if (row.version !== expectedVersion) return { kind: 'stale' as const, record: { ...row } };
      Object.assign(row, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), { version: row.version + 1, updatedAt: at });
      return { kind: 'updated' as const, record: { ...row } };
    },
    list: async (organizationId, filter, page) =>
      paginate(
        [...this.collectionSequenceMap.values()].filter((q) => q.organizationId === organizationId && filter.states.includes(q.state)).map((q) => ({ ...q })),
        page,
      ),
    listOpen: async (page) => paginate([...this.collectionSequenceMap.values()].filter((q) => q.state !== 'ENDED').map((q) => ({ ...q })), page),
  };

  /** MUT-2083 (ADR-631): reminder events and request read receipts, unique per (person, event key). */
  private readonly notificationRows = new Map<string, NotificationEventRecord & { eventKey: string; rowKind: string }>();
  readonly notifications: NotificationRepository = {
    record: async ({ userId, profileId, kind, eventKey, subjectRef, at, replace }) => {
      const key = `${userId}:${eventKey}`;
      const stored = this.notificationRows.get(key);
      if (stored && replace) this.notificationRows.set(key, { ...stored, subjectRef, readAt: null });
      else if (!stored) this.notificationRows.set(key, { id: randomUUID(), userId, profileId, kind, subjectRef, createdAt: at, readAt: null, eventKey, rowKind: kind });
      return !stored;
    },
    recentOf: async (userId, since, limit) =>
      [...this.notificationRows.values()]
        .filter((r) => r.userId === userId && r.rowKind !== 'request' && r.createdAt.getTime() > since.getTime())
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((r) => ({ id: r.id, userId: r.userId, profileId: r.profileId, kind: r.kind, subjectRef: r.subjectRef, eventKey: r.eventKey, createdAt: r.createdAt, readAt: r.readAt })),
    hasUnread: async (userId, since) => [...this.notificationRows.values()].some((r) => r.userId === userId && r.rowKind !== 'request' && r.readAt === null && r.createdAt.getTime() > since.getTime()),
    markRead: async (userId, id, at) => {
      const row = [...this.notificationRows.values()].find((r) => r.id === id && r.userId === userId && r.rowKind !== 'request');
      if (!row) return false;
      row.readAt ??= at;
      return true;
    },
    markAllRead: async (userId, at) => {
      for (const row of this.notificationRows.values()) if (row.userId === userId && row.rowKind !== 'request') row.readAt ??= at;
    },
    markRequestRead: async ({ userId, requestKey, at }) => {
      const key = `${userId}:${requestKey}`;
      if (!this.notificationRows.has(key)) this.notificationRows.set(key, { id: randomUUID(), userId, profileId: null, kind: 'accountant_accepted', subjectRef: null, createdAt: at, readAt: at, eventKey: requestKey, rowKind: 'request' });
    },
    readRequestKeys: async (userId, requestKeys) => new Set(requestKeys.filter((k) => this.notificationRows.get(`${userId}:${k}`)?.rowKind === 'request')),
  };

  readonly customers: CustomerRepository = {
    create: async (input: CreateCustomerInput, at, reference?: ExternalReferenceInput) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('customers.organizationId');
      const record: CustomerRecord = { id: randomUUID(), ...input, vatTreatment: input.vatTreatment ?? null, taxId: input.taxId ?? null, address: input.address ?? null, country: input.country ?? null, documentsPreference: null, kind: input.kind ?? 'PERSON', contactName: input.contactName ?? null, status: 'ACTIVE', archivedAt: null, version: 1, createdAt: at, updatedAt: at };
      if (reference) {
        // "atomic": the reference is checked before the customer is stored
        await this.externalReferences.link({ organizationId: input.organizationId, entityType: 'CUSTOMER', entityId: record.id, ...reference }, at);
      }
      this.custs.set(record.id, record);
      return { ...record };
    },
    getById: async (organizationId, id) => {
      const c = this.custs.get(id);
      return c && c.organizationId === organizationId && !isWalkInSalesCustomer(organizationId, id) ? { ...c } : null;
    },
    listRecent: async (organizationId, limit) =>
      [...this.custs.values()]
        .filter((c) => c.organizationId === organizationId && c.status === 'ACTIVE' && !isWalkInSalesCustomer(organizationId, c.id))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((c) => ({ ...c })),
    namesOf: async (organizationId, ids) => new Map(ids.flatMap((id) => { const c = this.custs.get(id); return c && c.organizationId === organizationId ? [[id, c.name] as const] : []; })),
    withoutTaxId: async (organizationId) => {
      const found = [...this.custs.values()]
        .filter((c) => c.organizationId === organizationId && c.status === 'ACTIVE' && !isWalkInSalesCustomer(organizationId, c.id) && !c.taxId)
        .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1));
      return { count: found.length, first: found[0] ? { id: found[0].id } : null };
    },
    findByName: async (organizationId, name) => {
      const found = [...this.custs.values()]
        .filter((c) => c.organizationId === organizationId && c.status === 'ACTIVE' && c.name === name && !isWalkInSalesCustomer(organizationId, c.id))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))[0];
      return found ? { ...found } : null;
    },
    findByTaxId: async (organizationId, taxId) => {
      const found = [...this.custs.values()]
        .filter((c) => c.organizationId === organizationId && c.status === 'ACTIVE' && c.taxId === taxId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))[0];
      return found ? { ...found } : null;
    },
    list: async (organizationId, filter: CustomerFilter, page) => {
      const ids = await this.entityIdsForExternal(organizationId, 'CUSTOMER', filter);
      const rows = [...this.custs.values()].filter(
        (c) => c.organizationId === organizationId && !isWalkInSalesCustomer(organizationId, c.id) && (!filter.status || c.status === filter.status) && (!filter.q || c.name.toLocaleLowerCase().includes(filter.q.toLocaleLowerCase())) && (ids === null || ids.has(c.id)),
      );
      return paginate(rows, page);
    },
    collectionLevelOf: async (organizationId, id) => (this.custs.get(id)?.organizationId === organizationId ? (this.collectionLevelMap.get(id) ?? null) : null),
    setCollectionLevel: async (organizationId, id, level) => {
      if (this.custs.get(id)?.organizationId !== organizationId) return false;
      this.collectionLevelMap.set(id, level);
      return true;
    },
    update: async (organizationId, id, expectedVersion, patch: UpdateCustomerPatch, at) => {
      const c = this.custs.get(id);
      if (!c || c.organizationId !== organizationId || isWalkInSalesCustomer(organizationId, id)) return { kind: 'not_found' };
      if (c.version !== expectedVersion) return { kind: 'stale', record: { ...c } };
      if (patch.name !== undefined) c.name = patch.name;
      if (patch.email !== undefined) c.email = patch.email;
      if (patch.phone !== undefined) c.phone = patch.phone;
      if (patch.notes !== undefined) c.notes = patch.notes;
      if (patch.vatTreatment !== undefined) c.vatTreatment = patch.vatTreatment;
      if (patch.taxId !== undefined) c.taxId = patch.taxId;
      if (patch.address !== undefined) c.address = patch.address;
      if (patch.country !== undefined) c.country = patch.country;
      if (patch.documentsPreference !== undefined) c.documentsPreference = patch.documentsPreference;
      if (patch.kind !== undefined) c.kind = patch.kind;
      if (patch.contactName !== undefined) c.contactName = patch.contactName;
      c.version += 1;
      c.updatedAt = at;
      return { kind: 'updated', record: { ...c } };
    },
    archive: async (organizationId, id, at) => {
      const c = this.custs.get(id);
      if (!c || c.organizationId !== organizationId || isWalkInSalesCustomer(organizationId, id)) return null;
      if (c.status === 'ACTIVE') {
        c.status = 'ARCHIVED';
        c.archivedAt = at;
        c.version += 1;
        c.updatedAt = at;
      }
      return { ...c };
    },
  };

  private activeProjectNamed(organizationId: string, customerId: string | null, name: string, exceptId?: string): ProjectRecord | undefined {
    const key = name.toLowerCase();
    return [...this.projs.values()].find((p) => p.organizationId === organizationId && p.customerId === customerId && !this.officeMatters.has(p.id) && p.archivedAt === null && p.id !== exceptId && p.name.toLowerCase() === key);
  }

  /** MUT-1461: asked with no await before the write, so two writers take turns as under Postgres's customer lock. */
  private assertProjectNameFree(organizationId: string, customerId: string, name: string, exceptId?: string): void {
    if (this.activeProjectNamed(organizationId, customerId, name, exceptId)) throw new UniqueViolation('projects.name');
  }

  readonly projects: ProjectRepository = {
    create: async (input: CreateProjectInput, at, reference?: ExternalReferenceInput, capacity?: ProjectCapacity) => {
      if (input.customerId !== null) {
        const customer = this.custs.get(input.customerId);
        if (!customer || customer.organizationId !== input.organizationId) throw new ForeignKeyViolation('projects.customerId');
      }
      // MUT-1456: no await between the checks and the insert, so concurrent creates serialize here as Postgres's index and count do.
      if (input.customerId === null) {
        const live = [...this.projs.values()].filter((p) => p.organizationId === input.organizationId && p.customerId === null && p.archivedAt === null);
        if (live.some((p) => p.name.toLowerCase() === input.name.toLowerCase())) throw new UniqueViolation('projects_no_customer_name_key');
        if (capacity && live.length >= capacity.noCustomerCap) throw new InsufficientCapacity(input.organizationId);
      }
      if (input.nameUnique && input.customerId !== null) this.assertProjectNameFree(input.organizationId, input.customerId, input.name);
      const record: ProjectRecord = {
        id: randomUUID(),
        organizationId: input.organizationId,
        customerId: input.customerId,
        name: input.name,
        currency: input.currency,
        vatTreatment: input.vatTreatment ?? null,
        status: 'ACTIVE',
        archivedAt: null,
        startOn: input.startOn ?? null,
        endOn: input.endOn ?? null,
        notes: input.notes ?? null,
        isMatter: input.isMatter ?? false,
        version: 1,
        createdAt: at,
        updatedAt: at,
      };
      if (reference) {
        await this.externalReferences.link({ organizationId: input.organizationId, entityType: 'PROJECT', entityId: record.id, ...reference }, at);
      }
      this.projs.set(record.id, record);
      return { ...record };
    },
    takeEarlierIncome: async (organizationId, projectId, at, auditFor) => {
      const project = this.projs.get(projectId);
      if (!project || project.organizationId !== organizationId || project.customerId === null) return { paymentIds: [], receivableIds: [] };
      if ([...this.projs.values()].some((p) => p.isMatter && p.customerId === project.customerId && p.id !== project.id && p.createdAt <= project.createdAt)) return { paymentIds: [], receivableIds: [] };
      const closedThroughMonth = this.orgs.get(organizationId)?.closedThroughMonth ?? null;
      const loose = (e: { organizationId: string; customerId: string | null; projectId: string | null; currency: string; createdAt: Date }, on: string) =>
        e.organizationId === organizationId && e.customerId === project.customerId && e.projectId === null && e.createdAt <= project.createdAt && (project.currency === null || e.currency === project.currency) && (closedThroughMonth === null || on.slice(0, 7) > closedThroughMonth);
      const payments = [...this.pays.values()].filter((p) => p.status === 'POSTED' && loose(p, p.receivedOn));
      const receivables = [...this.recs.values()].filter((r) => !r.deletedAt && r.agreementId === null && loose(r, r.postingDate));
      for (const p of payments) Object.assign(p, { projectId, version: p.version + 1, updatedAt: at });
      for (const r of receivables) Object.assign(r, { projectId, version: r.version + 1 });
      const taken = { paymentIds: payments.map((p) => p.id), receivableIds: receivables.map((r) => r.id) };
      this.pushEvents(auditFor(taken), at);
      return taken;
    },
    getById: async (organizationId, id) => {
      const p = this.projs.get(id);
      return p && p.organizationId === organizationId ? { ...p } : null;
    },
    officeMatter: async (input: OfficeMatterInput, at) => {
      // No await between the look and the insert, so two first uses make one matter, as Postgres's unique index does.
      const found = [...this.projs.values()].find(
        (p) => p.organizationId === input.organizationId && this.officeMatters.get(p.id)?.officeClientId === input.officeClientId && p.customerId === input.customerId && p.currency === input.currency,
      );
      if (found) {
        if (found.status === 'ARCHIVED') Object.assign(found, { status: 'ACTIVE', archivedAt: null, version: found.version + 1, updatedAt: at });
        return { ...found };
      }
      if (this.custs.get(input.customerId)?.organizationId !== input.organizationId) throw new ForeignKeyViolation('projects.customerId');
      const record: ProjectRecord = { id: randomUUID(), organizationId: input.organizationId, customerId: input.customerId, name: input.name, currency: input.currency, vatTreatment: null, status: 'ACTIVE', archivedAt: null, startOn: null, endOn: null, notes: null, isMatter: false, version: 1, createdAt: at, updatedAt: at };
      this.projs.set(record.id, record);
      this.officeMatters.set(record.id, { organizationId: input.organizationId, officeClientId: input.officeClientId });
      return { ...record };
    },
    list: async (organizationId, filter: ProjectFilter, page) => {
      const ids = await this.entityIdsForExternal(organizationId, 'PROJECT', filter);
      const rows = [...this.projs.values()].filter(
        (p) =>
          p.organizationId === organizationId &&
          !this.officeMatters.has(p.id) &&
          projectKindMatches(p, filter.kind ?? 'matters') &&
          (!filter.mattersOnly || p.isMatter) &&
          (!filter.status || p.status === filter.status) &&
          (!filter.customerId || p.customerId === filter.customerId) &&
          (!filter.currency || p.currency === filter.currency) &&
          (ids === null || ids.has(p.id)),
      );
      return paginate(rows, page);
    },
    update: async (organizationId, id, expectedVersion, patch: UpdateProjectPatch, at) => {
      const p = this.projs.get(id);
      if (!p || p.organizationId !== organizationId) return { kind: 'not_found' };
      if (p.version !== expectedVersion) return { kind: 'stale', record: { ...p } };
      if (patch.name !== undefined && p.customerId === null && p.archivedAt === null) {
        const name = patch.name.toLowerCase();
        if ([...this.projs.values()].some((o) => o.id !== p.id && o.organizationId === organizationId && o.customerId === null && o.archivedAt === null && o.name.toLowerCase() === name)) {
          throw new UniqueViolation('projects_no_customer_name_key');
        }
      }
      if (patch.nameUnique && patch.name !== undefined && p.customerId !== null) this.assertProjectNameFree(organizationId, p.customerId, patch.name, p.id);
      if (patch.name !== undefined) p.name = patch.name;
      if (patch.currency !== undefined) p.currency = patch.currency;
      if (patch.vatTreatment !== undefined) p.vatTreatment = patch.vatTreatment;
      if (patch.startOn !== undefined) p.startOn = patch.startOn;
      if (patch.endOn !== undefined) p.endOn = patch.endOn;
      if (patch.notes !== undefined) p.notes = patch.notes;
      p.version += 1;
      p.updatedAt = at;
      return { kind: 'updated', record: { ...p } };
    },
    archive: async (organizationId, id, at) => {
      const p = this.projs.get(id);
      if (!p || p.organizationId !== organizationId) return null;
      if (p.status === 'ACTIVE') {
        p.status = 'ARCHIVED';
        p.archivedAt = at;
        p.version += 1;
        p.updatedAt = at;
      }
      return { ...p };
    },
    hasMatters: async (organizationId) => [...this.projs.values()].some((p) => p.organizationId === organizationId && p.isMatter),
    countActiveByCustomer: async (organizationId, customerId) =>
      [...this.projs.values()].filter((p) => p.organizationId === organizationId && p.customerId === customerId && p.status === 'ACTIVE').length,
    hasPostedActivity: async (organizationId, id) =>
      [...this.agrs.values()].some((a) => a.organizationId === organizationId && a.projectId === id),
    findActiveByName: async (organizationId, customerId, name, exceptId) => {
      const found = this.activeProjectNamed(organizationId, customerId, name, exceptId);
      return found ? { ...found } : null;
    },
    unarchive: async (organizationId, id, at, capacity) => {
      const p = this.projs.get(id);
      if (!p || p.organizationId !== organizationId) return null;
      if (p.status === 'ACTIVE') return { ...p };
      if (p.customerId === null) {
        const live = [...this.projs.values()].filter((o) => o.organizationId === organizationId && o.customerId === null && o.archivedAt === null);
        if (live.some((o) => o.name.toLowerCase() === p.name.toLowerCase())) throw new UniqueViolation('projects_no_customer_name_key');
        if (live.length >= capacity.noCustomerCap) return null;
      } else {
        this.assertProjectNameFree(organizationId, p.customerId, p.name, p.id);
      }
      p.status = 'ACTIVE';
      p.archivedAt = null;
      p.version += 1;
      p.updatedAt = at;
      return { ...p };
    },
    entryCounts: async (organizationId, id) => {
      const on = <T extends { organizationId: string; projectId: string | null }>(rows: Iterable<T>, keep: (row: T) => boolean = () => true) =>
        [...rows].filter((r) => r.organizationId === organizationId && r.projectId === id && keep(r)).length;
      return {
        expenses: on(this.exps.values(), (e) => e.deletedAt === null),
        receivables: on(this.recs.values()),
        payments: on(this.pays.values()),
        agreements: on(this.agrs.values()),
        feeProposals: on(this.props.values()),
        attachments: on(this.files.values()),
        externalReferences: [...this.refs.values()].filter((r) => r.organizationId === organizationId && r.entityType === 'PROJECT' && r.entityId === id).length,
      };
    },
    remove: async (organizationId, id) => {
      const p = this.projs.get(id);
      if (!p || p.organizationId !== organizationId) return false;
      const counts = await this.projects.entryCounts(organizationId, id);
      if (Object.values(counts).some((n) => n > 0)) throw new ForeignKeyViolation('projects.id');
      for (const e of this.exps.values()) if (e.organizationId === organizationId && e.projectId === id) e.projectId = null;
      this.projs.delete(id);
      this.officeMatters.delete(id);
      return true;
    },
    setEntries: async (organizationId, projectId, ids: ProjectEntryIds, fillCustomerId, at) => {
      if (projectId !== null && this.projs.get(projectId)?.organizationId !== organizationId) throw new ForeignKeyViolation('projects.id');
      const rows = <T extends { organizationId: string }>(map: Map<string, T>, list: readonly string[], kind: string): T[] =>
        list.map((rowId) => {
          const row = map.get(rowId);
          if (!row || row.organizationId !== organizationId) throw new ForeignKeyViolation(`${kind}.id`);
          return row;
        });
      // Every id is checked before anything is written, so the call is all or nothing like the Postgres transaction.
      const expenses = rows(this.exps, ids.expenseIds, 'expenses');
      const receivables = rows(this.recs, ids.receivableIds, 'receivables');
      const payments = rows(this.pays, ids.paymentIds, 'payments');
      const changes: ProjectEntryChange[] = [];
      for (const e of expenses) {
        if (e.projectId === projectId) continue;
        changes.push({ kind: 'expense', id: e.id, fromProjectId: e.projectId });
        e.projectId = projectId;
        if (fillCustomerId !== null && e.customerId === null) e.customerId = fillCustomerId;
        e.version += 1;
        e.updatedAt = at;
      }
      for (const r of receivables) {
        if (r.projectId === projectId) continue;
        changes.push({ kind: 'receivable', id: r.id, fromProjectId: r.projectId });
        r.projectId = projectId;
        r.version += 1;
      }
      for (const pay of payments) {
        if (pay.projectId === projectId) continue;
        changes.push({ kind: 'payment', id: pay.id, fromProjectId: pay.projectId });
        pay.projectId = projectId;
        if (fillCustomerId !== null && pay.customerId === null) pay.customerId = fillCustomerId;
        pay.version += 1;
        pay.updatedAt = at;
      }
      return changes;
    },
  };

  readonly feeProposals: FeeProposalRepository = {
    create: async (input: CreateFeeProposalInput, at) => {
      const project = this.projs.get(input.projectId);
      if (!project || project.organizationId !== input.organizationId) throw new ForeignKeyViolation('fee_proposals.projectId');
      if (await this.feeProposals.findOpenByProject(input.organizationId, input.projectId)) throw new UniqueViolation('fee_proposals.open_per_project');
      const { commissionRateBasisPoints, upfrontTreatment, draft, ...rest } = input;
      const record: FeeProposalRecord = {
        id: randomUUID(),
        ...rest,
        draft: draft === null ? null : structuredClone(draft),
        commissionRateBasisPoints: commissionRateBasisPoints ?? null,
        upfrontTreatment: upfrontTreatment ?? null,
        status: 'PROPOSED',
        clientApprovedOn: null,
        clientApprovalNote: null,
        agreedAmountMinor: null,
        withdrawnAt: null,
        withdrawnReason: null,
        agreementId: null,
        version: 1,
        createdAt: at,
        updatedAt: at,
      };
      this.props.set(record.id, record);
      return cloneProposal(record);
    },
    getById: async (organizationId, id) => {
      const p = this.props.get(id);
      return p && p.organizationId === organizationId ? cloneProposal(p) : null;
    },
    list: async (organizationId, filter: FeeProposalFilter, page) => {
      const found = paginate(
        [...this.props.values()].filter(
          (p) =>
            p.organizationId === organizationId &&
            (!filter.projectId || p.projectId === filter.projectId) &&
            (!filter.customerId || p.customerId === filter.customerId) &&
            (!filter.status || p.status === filter.status) &&
            (filter.open === undefined || OPEN_PROPOSAL_STATUSES.includes(p.status) === filter.open),
        ),
        page,
      );
      return { ...found, items: found.items.map(cloneProposal) };
    },
    findOpenByProject: async (organizationId, projectId) => {
      const p = [...this.props.values()].find((x) => x.organizationId === organizationId && x.projectId === projectId && OPEN_PROPOSAL_STATUSES.includes(x.status));
      return p ? cloneProposal(p) : null;
    },
    transition: async (organizationId, id, from, patch: FeeProposalTransitionPatch, at) => {
      const p = this.props.get(id);
      if (!p || p.organizationId !== organizationId) return { kind: 'not_found' };
      if (!from.includes(p.status)) return { kind: 'wrong_status', record: cloneProposal(p) };
      const { status, ...rest } = patch;
      p.status = status;
      if (rest.clientApprovedOn !== undefined) p.clientApprovedOn = rest.clientApprovedOn;
      if (rest.clientApprovalNote !== undefined) p.clientApprovalNote = rest.clientApprovalNote;
      if (rest.agreedAmountMinor !== undefined) p.agreedAmountMinor = rest.agreedAmountMinor;
      if (rest.withdrawnAt !== undefined) p.withdrawnAt = rest.withdrawnAt;
      if (rest.withdrawnReason !== undefined) p.withdrawnReason = rest.withdrawnReason;
      if (rest.agreementId !== undefined) p.agreementId = rest.agreementId;
      p.version += 1;
      p.updatedAt = at;
      return { kind: 'updated', record: cloneProposal(p) };
    },
  };

  readonly vatRates: VatRateRepository = {
    upsert: async (organizationId, rateBasisPoints, effectiveFrom, at) => {
      const existing = [...this.rates.values()].find((r) => r.organizationId === organizationId && r.effectiveFrom === effectiveFrom);
      if (existing) return existing.rateBasisPoints === rateBasisPoints ? { outcome: 'unchanged', record: { ...existing } } : { outcome: 'conflict', record: { ...existing } };
      const record: VatRateRecord = { id: randomUUID(), organizationId, rateBasisPoints, effectiveFrom, createdAt: at };
      this.rates.set(record.id, record);
      return { outcome: 'created', record: { ...record } };
    },
    list: async (organizationId) =>
      [...this.rates.values()]
        .filter((r) => r.organizationId === organizationId)
        .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))
        .map((r) => ({ ...r })),
    effectiveOn: async (organizationId, date) => {
      const candidates = [...this.rates.values()].filter((r) => r.organizationId === organizationId && r.effectiveFrom <= date).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1));
      return clone(candidates[0]);
    },
  };

  readonly agreements: AgreementRepository = {
    create: async (input: CreateAgreementInput, at) => {
      const project = this.projs.get(input.projectId);
      if (!project || project.organizationId !== input.organizationId) throw new ForeignKeyViolation('agreements.projectId');
      const { installments: specs, approveProposal, commissionRateBasisPoints, upfrontTreatment, intervalMonths, officeClientId, ...rest } = input;
      if (new Set(specs.map((x) => x.position)).size !== specs.length) throw new UniqueViolation('installments.agreementId_position');
      const agreement: AgreementRecord = {
        id: randomUUID(),
        ...rest,
        status: 'ACTIVE',
        cancelEffectiveMonth: null,
        cancelEffectiveDate: null,
        finalMonth: null,
        cancelledAt: null,
        commissionRateBasisPoints: commissionRateBasisPoints ?? null,
        upfrontTreatment: upfrontTreatment ?? null,
        outcome: null,
        outcomeDate: null,
        awardedAmountMinor: null,
        outcomeNote: null,
        outcomeRecordedAt: null,
        intervalMonths: intervalMonths ?? 1,
        officeClientId: officeClientId ?? null,
        version: 1,
        createdAt: at,
        updatedAt: at,
      };
      if (approveProposal) {
        // M8: the approval rides the creation; a proposal that moved since the route checked it refuses the whole create.
        const proposal = this.props.get(approveProposal.id);
        if (!proposal || proposal.organizationId !== input.organizationId || proposal.projectId !== input.projectId || proposal.status !== 'PROPOSED') {
          throw new StateConflict('fee_proposal', 'PROPOSAL_NOT_OPEN');
        }
        proposal.status = 'APPROVED';
        proposal.agreedAmountMinor = approveProposal.agreedAmountMinor;
        proposal.clientApprovedOn = approveProposal.approvedOn;
        proposal.clientApprovalNote = approveProposal.note;
        proposal.agreementId = agreement.id;
        proposal.version += 1;
        proposal.updatedAt = at;
      }
      this.agrs.set(agreement.id, agreement);
      const installments = specs.map((spec) => {
        const record: InstallmentRecord = { id: randomUUID(), organizationId: input.organizationId, agreementId: agreement.id, ...spec, isCommission: spec.isCommission ?? false, postedAt: null, postingDate: null, receivableId: null, voidedAt: null, version: 1 };
        this.insts.set(record.id, record);
        return { ...record };
      });
      return { agreement: { ...agreement }, installments };
    },
    getById: async (organizationId, id) => {
      const a = this.agrs.get(id);
      return a && a.organizationId === organizationId ? { ...a } : null;
    },
    list: async (organizationId, filter: AgreementFilter, page) =>
      paginate(
        [...this.agrs.values()].filter(
          (a) =>
            a.organizationId === organizationId &&
            (!filter.projectId || a.projectId === filter.projectId) &&
            (!filter.customerId || a.customerId === filter.customerId) &&
            (!filter.officeClientId || a.officeClientId === filter.officeClientId) &&
            (!filter.status || a.status === filter.status) &&
            (!filter.type || a.type === filter.type),
        ),
        page,
      ),
    listInstallments: async (organizationId, agreementId) =>
      [...this.insts.values()].filter((i) => i.organizationId === organizationId && i.agreementId === agreementId).sort((a, b) => a.position - b.position).map((i) => ({ ...i })),
    getInstallment: async (organizationId, id) => {
      const i = this.insts.get(id);
      return i && i.organizationId === organizationId ? { ...i } : null;
    },
    postInstallment: async (organizationId, installmentId, input: PostingInput) => {
      const i = this.insts.get(installmentId);
      if (!i || i.organizationId !== organizationId) return null;
      if (i.receivableId) {
        const existing = this.recs.get(i.receivableId);
        if (!existing) return null;
        return { installment: { ...i }, receivable: { ...existing }, created: false };
      }
      if (i.voidedAt) return null;
      // MUT-480 (E1): a line that changed since the caller read it never posts at the old amount; it posts on the next read.
      if (input.expectedVersion !== undefined && i.version !== input.expectedVersion) return null;
      const a = this.agrs.get(i.agreementId);
      if (!a) return null;
      const receivable = this.postNow(i, a, input);
      return { installment: { ...i }, receivable: { ...receivable }, created: true };
    },
    listUnpostedDue: async (organizationId, today) =>
      [...this.insts.values()]
        .filter((i) => i.organizationId === organizationId && !i.receivableId && !i.voidedAt && this.agrs.get(i.agreementId)?.status === 'ACTIVE' && (i.triggerType === 'IMMEDIATE' || (i.triggerType === 'DATE' && (i.triggerDate ?? '9999') <= today)))
        .map((i) => ({ ...i })),
    applySupplement: async (organizationId, agreementId, input: ApplySupplementInput, at) => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      if (a.version !== input.expectedVersion) return { kind: 'stale', record: { agreement: { ...a }, supplement: null as unknown as SupplementRecord, installments: [] } };
      for (const u of input.installmentUpdates) {
        const i = this.insts.get(u.id);
        if (!i) throw new ForeignKeyViolation('installments.id');
        Object.assign(i, { amountMinor: u.amountMinor, netMinor: u.netMinor, vatMinor: u.vatMinor, grossMinor: u.grossMinor, version: i.version + 1 });
      }
      for (const spec of input.newInstallments) {
        const record: InstallmentRecord = { id: randomUUID(), organizationId, agreementId, ...spec, isCommission: spec.isCommission ?? false, postedAt: null, postingDate: null, receivableId: null, voidedAt: null, version: 1 };
        this.insts.set(record.id, record);
      }
      Object.assign(a, { ...input.totals, version: a.version + 1, updatedAt: at });
      const supplement = supplementRow(organizationId, agreementId, input.supplement, input.totals.amountMinor, at);
      this.supps.set(supplement.id, supplement);
      return { kind: 'updated', record: { agreement: { ...a }, supplement: { ...supplement }, installments: await this.agreements.listInstallments(organizationId, agreementId) } };
    },
    reduce: async (organizationId, agreementId, input: ReduceAgreementInput, at) => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      const unbilledAt = (id: string, version: number) => {
        const i = this.insts.get(id);
        return !!i && i.agreementId === agreementId && !i.receivableId && !i.voidedAt && i.version === version;
      };
      // Nothing is written before every check passes, so `stale` leaves the ledger exactly as it was.
      const moved = a.version !== input.expectedVersion || a.status !== 'ACTIVE' || this.receivablesMoved(organizationId, input.receivables) || ![...input.installmentUpdates, ...input.voids].every((u) => unbilledAt(u.id, u.expectedVersion));
      if (moved || input.credits.some((c) => { const r = this.recs.get(c.receivableId); return !r || r.status !== 'OPEN' || c.amountMinor > outstanding(r); })) return { kind: 'stale' };
      if (input.credits.length > 0) this.assertOpenMonths(organizationId, [input.credit.effectiveDate]);
      for (const u of input.installmentUpdates) Object.assign(this.insts.get(u.id)!, { amountMinor: u.amountMinor, netMinor: u.netMinor, vatMinor: u.vatMinor, grossMinor: u.grossMinor, version: u.expectedVersion + 1 });
      for (const v of input.voids) Object.assign(this.insts.get(v.id)!, { voidedAt: at, version: v.expectedVersion + 1 });
      const credits = input.credits.map((c) => {
        const credit: CreditRecord = { id: randomUUID(), organizationId, receivableId: c.receivableId, amountMinor: c.amountMinor, netMinor: c.netMinor, vatMinor: c.vatMinor, ...input.credit, createdAt: at };
        this.credits.set(credit.id, credit);
        const r = this.recs.get(c.receivableId)!;
        r.creditedMinor += c.amountMinor;
        settle(r);
        return { ...credit };
      });
      Object.assign(a, { ...input.totals, version: a.version + 1, updatedAt: at });
      const supplement = supplementRow(organizationId, agreementId, input.supplement, input.totals.amountMinor, at);
      this.supps.set(supplement.id, supplement);
      return { kind: 'updated', record: { agreement: { ...a }, supplement: { ...supplement }, installments: await this.agreements.listInstallments(organizationId, agreementId), credits } };
    },
    // MUT-444 (MUT-443 R7): synchronous from the first check to the last write, so nothing interleaves (as Postgres's
    // one transaction); every check runs before anything is touched, so `stale` leaves the ledger exactly as it was.
    correct: async (organizationId, agreementId, input: CorrectAgreementInput, at): Promise<CorrectAgreementResult> => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      if (!this.correctable(a, input)) return { kind: 'stale' };
      // MUT-1452: each credit keeps its Owed's own date, and each repost is a new Owed: none in a closed month.
      this.assertOpenMonths(organizationId, [...input.credits.map((c) => c.effectiveDate), ...input.newInstallments.map((i) => i.post?.postingDate)]);
      const before = new Map(input.receivables.map((r) => [r.id, this.recs.get(r.id)!.status]));
      // New lines, then their posts in posting-date order (the counter before any old line is touched), a millisecond
      // after the credits so the statement reads old charge, credit, repost on the shared date (D5 B).
      const created = input.newInstallments.map(({ post, ...spec }) => {
        const record: InstallmentRecord = { ...spec, organizationId, agreementId, isCommission: false, postedAt: null, postingDate: null, receivableId: null, voidedAt: null, version: 1 };
        this.insts.set(record.id, record);
        return { record, post };
      });
      const posted = new Map<string, ReceivableRecord>();
      for (const { record, post } of [...created].filter((x) => x.post).sort((x, y) => (x.post!.postingDate < y.post!.postingDate ? -1 : x.post!.postingDate > y.post!.postingDate ? 1 : x.record.position - y.record.position))) {
        posted.set(record.id, this.postNow(record, a, { ...post!, at: new Date(at.getTime() + 1) }));
      }
      for (const v of input.voids) Object.assign(this.insts.get(v.id)!, { voidedAt: at, version: v.expectedVersion + 1 });
      for (const k of input.keeps) Object.assign(this.insts.get(k.id)!, { position: k.position, version: k.expectedVersion + 1 });
      const allocatedDelta = new Map<string, bigint>();
      for (const x of input.releases) {
        this.allocs.get(x.allocationId)!.releasedAt = at;
        const r = this.recs.get(x.receivableId)!;
        r.paidMinor -= x.amountMinor;
        settle(r);
        allocatedDelta.set(x.paymentId, (allocatedDelta.get(x.paymentId) ?? 0n) - x.amountMinor);
      }
      const credits = input.credits.map((c) => {
        const credit: CreditRecord = { id: randomUUID(), organizationId, receivableId: c.receivableId, amountMinor: c.amountMinor, netMinor: c.netMinor, vatMinor: c.vatMinor, effectiveDate: c.effectiveDate, ...input.credit, createdAt: at };
        this.credits.set(credit.id, credit);
        const r = this.recs.get(c.receivableId)!;
        r.creditedMinor += c.amountMinor;
        settle(r);
        return { ...credit };
      });
      const allocations = input.placements.map((pl) => {
        const r = posted.get(pl.installmentId)!;
        const record: AllocationRecord = { id: randomUUID(), organizationId, paymentId: pl.paymentId, receivableId: r.id, amountMinor: pl.amountMinor, createdAt: at };
        this.allocs.set(record.id, record);
        r.paidMinor += pl.amountMinor;
        settle(r);
        allocatedDelta.set(pl.paymentId, (allocatedDelta.get(pl.paymentId) ?? 0n) + pl.amountMinor);
        return { ...record };
      });
      const payments = input.payments.map((x) => {
        const p = this.pays.get(x.id)!;
        Object.assign(p, { allocatedMinor: p.allocatedMinor + (allocatedDelta.get(x.id) ?? 0n), version: p.version + 1, updatedAt: at });
        return { ...p };
      });
      Object.assign(a, { ...input.terms, version: a.version + 1, updatedAt: at });
      const supplement = supplementRow(organizationId, agreementId, input.supplement, input.terms.amountMinor, at);
      this.supps.set(supplement.id, supplement);
      const settled = [...input.receivables.map((r) => this.recs.get(r.id)!).filter((r) => r.status === 'SETTLED' && before.get(r.id) !== 'SETTLED'), ...[...posted.values()].filter((r) => r.status === 'SETTLED')].map((r) => r.id);
      return {
        kind: 'updated',
        record: { agreement: { ...a }, supplement: { ...supplement }, installments: await this.agreements.listInstallments(organizationId, agreementId), credits, receivables: [...posted.values()].map((r) => ({ ...r })), allocations, payments, settled },
      };
    },
    listSupplements: async (organizationId, agreementId) =>
      [...this.supps.values()].filter((x) => x.organizationId === organizationId && x.agreementId === agreementId).sort((x, y) => x.createdAt.getTime() - y.createdAt.getTime()).map((x) => ({ ...x })),
    cancel: async (organizationId, agreementId, input, at) => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return null;
      // MUT-444 (R11): only on the version read, so a cancel never lands on an agreement a correction just reposted.
      if (a.status === 'ACTIVE' && a.outcome === null && (input.expectedVersion === undefined || a.version === input.expectedVersion)) {
        a.status = 'CANCELLED';
        a.cancelledAt = at;
        a.cancelEffectiveMonth = input.cancelEffectiveMonth;
        a.cancelEffectiveDate = input.cancelEffectiveDate ?? null;
        a.finalMonth = input.finalMonth;
        a.version += 1;
        a.updatedAt = at;
        for (const i of this.insts.values()) if (i.agreementId === agreementId && !i.receivableId && !i.voidedAt) i.voidedAt = at;
      }
      return { ...a };
    },
    listRetainers: async (organizationId) =>
      [...this.agrs.values()].filter((a) => a.organizationId === organizationId && a.type === 'RECURRING' && (a.status === 'ACTIVE' || a.cancelEffectiveMonth !== null)).map((a) => ({ ...a })),
    listCharges: async (organizationId, agreementId) =>
      [...this.charges.values()].filter((c) => c.organizationId === organizationId && c.agreementId === agreementId).sort((x, y) => (x.serviceMonth < y.serviceMonth ? -1 : 1)).map((c) => ({ ...c })),
    createPostedCharge: async (input: CreateChargeInput, at) => {
      const existing = [...this.charges.values()].find((c) => c.agreementId === input.agreementId && c.serviceMonth === input.serviceMonth);
      if (existing) {
        const receivable = this.recs.get(existing.receivableId);
        if (!receivable) throw new ForeignKeyViolation('retainer_charges.receivableId');
        return { charge: { ...existing }, receivable: { ...receivable }, created: false };
      }
      const chargeId = randomUUID();
      const receivable = this.newReceivable({ organizationId: input.organizationId, customerId: input.customerId, projectId: input.projectId, agreementId: input.agreementId, origin: 'RETAINER_CHARGE', originId: chargeId, currency: input.currency, netMinor: input.netMinor, vatMinor: input.vatMinor, grossMinor: input.grossMinor, vatTreatment: input.vatTreatment, vatRateBasisPoints: input.rateBasisPoints, dueDate: input.dueDate, postingDate: input.chargeDate, postedAt: at });
      const charge: RetainerChargeRecord = { id: chargeId, organizationId: input.organizationId, agreementId: input.agreementId, version: input.version ?? 1, serviceMonth: input.serviceMonth, chargeDate: input.chargeDate, amountMinor: input.amountMinor, netMinor: input.netMinor, vatMinor: input.vatMinor, grossMinor: input.grossMinor, vatTreatment: input.vatTreatment, rateBasisPoints: input.rateBasisPoints, postedAt: at, receivableId: receivable.id, createdAt: at };
      this.charges.set(charge.id, charge);
      return { charge: { ...charge }, receivable: { ...receivable }, created: true };
    },
    appendVersion: async (input: AppendVersionInput, at) => {
      const a = this.agrs.get(input.agreementId);
      if (!a || a.organizationId !== input.organizationId) return { kind: 'not_found' };
      if (a.version !== input.expectedAgreementVersion) return { kind: 'stale', record: { agreement: { ...a }, version: null as unknown as RetainerVersionRecord } };
      if ([...this.versions.values()].some((v) => v.agreementId === input.agreementId && v.version === input.version)) throw new UniqueViolation('retainer_versions.agreementId_version');
      const { expectedAgreementVersion, ...rest } = input;
      void expectedAgreementVersion;
      const version: RetainerVersionRecord = { id: randomUUID(), ...rest, createdAt: at };
      this.versions.set(version.id, version);
      a.version += 1;
      a.updatedAt = at;
      return { kind: 'updated', record: { agreement: { ...a }, version: { ...version } } };
    },
    listVersions: async (organizationId, agreementId) =>
      [...this.versions.values()].filter((v) => v.organizationId === organizationId && v.agreementId === agreementId).sort((x, y) => x.version - y.version).map((v) => ({ ...v })),
    updateContingencyTerms: async (organizationId, agreementId, expectedVersion, patch, at) => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      if (a.version !== expectedVersion || a.outcome !== null) return { kind: 'stale', record: { ...a } };
      if (patch.commissionRateBasisPoints !== undefined) a.commissionRateBasisPoints = patch.commissionRateBasisPoints;
      if (patch.upfrontTreatment !== undefined) a.upfrontTreatment = patch.upfrontTreatment;
      a.version += 1;
      a.updatedAt = at;
      return { kind: 'updated', record: { ...a } };
    },
    recordOutcome: async (organizationId, agreementId, input: OutcomeWriteInput, at) => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      if (a.version !== input.expectedVersion || a.outcome !== null || this.receivablesMoved(organizationId, input.upfrontReceivables)) return { kind: 'stale', record: { agreement: { ...a }, installments: await this.agreements.listInstallments(organizationId, agreementId) } };
      this.writeOutcome(a, input, at);
      return { kind: 'updated', record: { agreement: { ...a }, installments: await this.agreements.listInstallments(organizationId, agreementId) } };
    },
    correctOutcome: async (organizationId, agreementId, input: CorrectOutcomeInput, at) => {
      const a = this.agrs.get(agreementId);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      const replaced = input.replaceInstallmentId ? this.insts.get(input.replaceInstallmentId) : undefined;
      const replacedGone = input.replaceInstallmentId !== null && (!replaced || replaced.agreementId !== agreementId || !replaced.isCommission || replaced.voidedAt !== null || replaced.receivableId !== input.replaceReceivableId);
      if (a.version !== input.expectedVersion || a.outcome === null || replacedGone || this.receivablesMoved(organizationId, input.upfrontReceivables)) {
        return { kind: 'stale', record: { agreement: { ...a }, installments: await this.agreements.listInstallments(organizationId, agreementId), credit: null } };
      }
      const receivable = replaced?.receivableId ? this.recs.get(replaced.receivableId) : undefined;
      // Nothing is written before this check, so a refusal leaves the ledger exactly as it was.
      if (receivable && (receivable.paidMinor > 0n || receivable.creditedMinor > 0n)) return { kind: 'has_payments', receivableId: receivable.id };
      if (receivable) this.assertOpenMonths(organizationId, [input.credit.effectiveDate]);
      let credit: CreditRecord | null = null;
      if (receivable) {
        credit = { id: randomUUID(), organizationId, receivableId: receivable.id, amountMinor: receivable.grossMinor, netMinor: receivable.netMinor, vatMinor: receivable.vatMinor, reasonCode: null, ...input.credit, createdAt: at };
        this.credits.set(credit.id, credit);
        receivable.creditedMinor += receivable.grossMinor;
        settle(receivable);
      }
      if (replaced) replaced.voidedAt = at;
      this.writeOutcome(a, input, at);
      return { kind: 'updated', record: { agreement: { ...a }, installments: await this.agreements.listInstallments(organizationId, agreementId), credit: credit ? { ...credit } : null } };
    },
  };

  /**
   * MUT-444: every row a terms correction planned from is as it was read: the agreement (version, ACTIVE, no outcome),
   * its old receivables, each void (version and receivable), each payment (POSTED, the `allocatedMinor` read), each
   * release (live, as read), and every capacity after the releases. Pure reads, no writes.
   */
  /** `issuing.documentedReceivables`, also read inside a correction (MUT-2845). */
  private documentedReceivables(organizationId: string, receivableIds: readonly string[]): string[] {
    const paid = [...this.allocs.values()].filter((a) => a.organizationId === organizationId && receivableIds.includes(a.receivableId));
    const documents = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId && CHARGE_DOC_TYPES.has(d.docType) && !(d.docType === 'PAYMENT_REQUEST' && this.issuedCancellations.has(d.id)));
    const external = [...this.externalInvoiceMap.values()].filter((x) => x.organizationId === organizationId && !x.removedAt).map((x) => x.entryId);
    return documentedOf(receivableIds, paid, documents, [...documents.filter((d) => !d.shareReceivableId).flatMap((d) => (d.paymentLines ?? []).flatMap((l) => (l.paymentId ? [l.paymentId] : []))), ...external]);
  }

  private correctable(a: AgreementRecord, input: CorrectAgreementInput): boolean {
    const org = a.organizationId;
    if (this.documentedReceivables(org, input.receivables.map((r) => r.id)).length > 0) return false;
    if (!input.keeps.every((k) => { const i = this.insts.get(k.id); return !!i && i.agreementId === a.id && i.voidedAt === null && i.version === k.expectedVersion; })) return false;
    if (a.version !== input.expectedVersion || a.status !== 'ACTIVE' || a.outcome !== null) return false;
    if (this.receivablesMoved(org, input.receivables)) return false;
    const voidOk = input.voids.every((v) => {
      const i = this.insts.get(v.id);
      return !!i && i.agreementId === a.id && i.voidedAt === null && i.version === v.expectedVersion && i.receivableId === v.receivableId;
    });
    if (!voidOk) return false;
    const payOk = input.payments.every((x) => {
      const p = this.pays.get(x.id);
      return !!p && p.organizationId === org && p.status === 'POSTED' && p.allocatedMinor === x.allocatedMinor;
    });
    if (!payOk) return false;
    const released = new Map<string, bigint>();
    for (const x of input.releases) {
      const row = this.allocs.get(x.allocationId);
      if (!row || row.releasedAt || row.organizationId !== org || row.paymentId !== x.paymentId || row.receivableId !== x.receivableId || row.amountMinor !== x.amountMinor) return false;
      if (!input.payments.some((p) => p.id === x.paymentId)) return false;
      released.set(x.receivableId, (released.get(x.receivableId) ?? 0n) + x.amountMinor);
    }
    // Credits: each the remainder, once the releases leave nothing paid (D3).
    const creditOk = input.credits.every((c) => {
      const r = this.recs.get(c.receivableId);
      return !!r && r.paidMinor - (released.get(r.id) ?? 0n) === 0n && c.amountMinor === r.grossMinor - r.creditedMinor && c.amountMinor > 0n;
    });
    if (!creditOk) return false;
    // Placements fit their new lines and their payments.
    const lines = new Map(input.newInstallments.map((i) => [i.id, i]));
    const placed = new Map<string, bigint>();
    const net = new Map<string, bigint>();
    for (const x of input.releases) net.set(x.paymentId, (net.get(x.paymentId) ?? 0n) - x.amountMinor);
    for (const pl of input.placements) {
      // Review P3: only a payment this write re-checked may be placed (its total and version move with it).
      if (!lines.get(pl.installmentId)?.post || pl.amountMinor <= 0n || !input.payments.some((p) => p.id === pl.paymentId)) return false;
      placed.set(pl.installmentId, (placed.get(pl.installmentId) ?? 0n) + pl.amountMinor);
      net.set(pl.paymentId, (net.get(pl.paymentId) ?? 0n) + pl.amountMinor);
    }
    if ([...placed].some(([id, amount]) => amount > lines.get(id)!.grossMinor)) return false;
    if (input.payments.some((x) => { const p = this.pays.get(x.id)!; const after = p.allocatedMinor + (net.get(x.id) ?? 0n); return after < 0n || after > p.amountMinor; })) return false;
    const positions = new Set([...this.insts.values()].filter((i) => i.agreementId === a.id).map((i) => i.position));
    return input.newInstallments.every((i) => !positions.has(i.position) && !this.insts.has(i.id));
  }

  /** Bills a line now: its receivable, numbered in its posting year, and the line marked posted (postInstallment and MUT-444's correct). */
  private postNow(i: InstallmentRecord, a: AgreementRecord, input: { postingDate: IsoDate; dueDate: IsoDate; at: Date }): ReceivableRecord {
    const receivable = this.newReceivable({ organizationId: i.organizationId, customerId: a.customerId, projectId: a.projectId, agreementId: a.id, origin: 'INSTALLMENT', originId: i.id, currency: a.currency, netMinor: i.netMinor, vatMinor: i.vatMinor, grossMinor: i.grossMinor, vatTreatment: i.vatTreatment, vatRateBasisPoints: i.rateBasisPoints, dueDate: input.dueDate, postingDate: input.postingDate, postedAt: input.at });
    i.postedAt = input.at;
    i.postingDate = input.postingDate;
    i.receivableId = receivable.id;
    i.version += 1;
    return receivable;
  }

  /** True when any receivable a write was planned from is gone or has moved since (MUT-100 review D2; MUT-480 R3). */
  private receivablesMoved(organizationId: string, seen: ReadonlyArray<{ id: string; version: number }>): boolean {
    return seen.some((s) => {
      const r = this.recs.get(s.id);
      return !r || r.organizationId !== organizationId || r.version !== s.version;
    });
  }

  /** Outcome, terms, totals and version on the agreement, plus the commission line when there is one (MUT-100). */
  private writeOutcome(a: AgreementRecord, input: OutcomeWriteInput, at: Date): void {
    const line = input.commissionInstallment;
    if (line && [...this.insts.values()].some((i) => i.agreementId === a.id && i.position === line.position)) throw new UniqueViolation('installments.agreementId_position');
    Object.assign(a, {
      outcome: input.outcome,
      outcomeDate: input.outcomeDate,
      awardedAmountMinor: input.awardedAmountMinor,
      outcomeNote: input.outcomeNote,
      commissionRateBasisPoints: input.commissionRateBasisPoints,
      upfrontTreatment: input.upfrontTreatment,
      outcomeRecordedAt: at,
      ...input.totals,
      version: a.version + 1,
      updatedAt: at,
    });
    if (line) {
      const record: InstallmentRecord = { id: randomUUID(), organizationId: a.organizationId, agreementId: a.id, ...line, isCommission: true, postedAt: null, postingDate: null, receivableId: null, voidedAt: null, version: 1 };
      this.insts.set(record.id, record);
    }
  }

  readonly receivables: ReceivableRepository = {
    getById: async (organizationId, id) => {
      const r = this.recs.get(id);
      return r && r.organizationId === organizationId && !r.deletedAt ? { ...r } : null;
    },
    getByIdIncludingDeleted: async (organizationId, id) => {
      const r = this.recs.get(id);
      return r && r.organizationId === organizationId ? { ...r } : null;
    },
    getByIds: async (organizationId, ids) =>
      ids.map((id) => this.recs.get(id)).filter((r): r is ReceivableRecord => !!r && r.organizationId === organizationId && !r.deletedAt).map((r) => ({ ...r })),
    listEligible: async (organizationId, customerId, currency) =>
      [...this.recs.values()]
        .filter((r) => r.organizationId === organizationId && r.customerId === customerId && r.currency === currency && r.status === 'OPEN' && !r.deletedAt && outstanding(r) > 0n)
        .sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.postingDate < b.postingDate ? -1 : a.postingDate > b.postingDate ? 1 : a.id < b.id ? -1 : 1))
        .map((r) => ({ ...r })),
    credit: async (organizationId, receivableId, input: CreditInput, at, options) => {
      const r = this.recs.get(receivableId);
      // MUT-568 (review fix 2): a document's Owed is corrected only by a credit note.
      if (!r || r.organizationId !== organizationId || r.deletedAt || r.origin === 'ISSUED_DOCUMENT') return null;
      if (r.status !== 'OPEN' || input.amountMinor > outstanding(r)) throw new InsufficientCapacity(receivableId);
      this.assertOpenMonths(organizationId, [input.effectiveDate]);
      const credit: CreditRecord = { id: randomUUID(), organizationId, receivableId, ...input, reasonCode: input.reasonCode ?? null, createdAt: at };
      // MUT-456: the audit rows are built before anything is written, so a throw leaves nothing behind (as Postgres's rollback).
      const after: ReceivableRecord = { ...r, creditedMinor: r.creditedMinor + input.amountMinor };
      settle(after);
      const audit = options?.auditFor?.({ receivable: { ...after }, credit: { ...credit } }) ?? [];
      this.credits.set(credit.id, credit);
      r.creditedMinor += input.amountMinor;
      settle(r);
      this.pushEvents(audit, at);
      return { receivable: { ...r }, credit: { ...credit } };
    },
    // MUT-1662: the unpaid rest goes; the row settles (outstanding 0) and keeps what was written off for the Written off view.
    writeOff: async (organizationId, receivableId, input, at, options) => {
      const r = this.recs.get(receivableId);
      if (!r || r.organizationId !== organizationId || r.deletedAt) return { kind: 'not_found' as const };
      const rest = outstanding(r);
      if (r.status !== 'OPEN' || rest <= 0n) return { kind: 'nothing_outstanding' as const };
      this.assertOpenMonths(organizationId, [input.date]);
      const after: ReceivableRecord = { ...r, writtenOffMinor: (r.writtenOffMinor ?? 0n) + rest, writtenOffOn: input.date, writtenOffAt: at, writeOffReason: input.reason };
      settle(after);
      const audit = options?.auditFor?.({ receivable: { ...after }, writtenOffMinor: rest }) ?? [];
      Object.assign(r, after);
      this.pushEvents(audit, at);
      return { kind: 'done' as const, receivable: { ...r }, writtenOffMinor: rest };
    },
    undoWriteOff: async (organizationId, receivableId, input, at, options) => {
      const r = this.recs.get(receivableId);
      if (!r || r.organizationId !== organizationId || r.deletedAt) return { kind: 'not_found' as const };
      const held = r.writtenOffMinor ?? 0n;
      if (held <= 0n) return { kind: 'not_written_off' as const };
      this.assertOpenMonths(organizationId, [r.writtenOffOn]);
      const reopened = input.amountMinor === null || input.amountMinor > held ? held : input.amountMinor;
      const left = held - reopened;
      const after: ReceivableRecord = { ...r, writtenOffMinor: left, ...(left === 0n ? { writtenOffOn: null, writtenOffAt: null, writeOffReason: null } : {}) };
      settle(after);
      const audit = options?.auditFor?.({ receivable: { ...after }, reopenedMinor: reopened }) ?? [];
      Object.assign(r, after);
      this.pushEvents(audit, at);
      return { kind: 'done' as const, receivable: { ...r }, reopenedMinor: reopened };
    },
    listWrittenOff: async (organizationId) =>
      [...this.recs.values()]
        .filter((r) => r.organizationId === organizationId && !r.deletedAt && (r.writtenOffMinor ?? 0n) > 0n)
        .sort((a, b) => ((a.writtenOffOn ?? '') < (b.writtenOffOn ?? '') ? 1 : (a.writtenOffOn ?? '') > (b.writtenOffOn ?? '') ? -1 : a.id < b.id ? 1 : -1))
        .map((r) => ({ ...r })),
    listCredits: async (organizationId, receivableId) =>
      [...this.credits.values()].filter((c) => c.organizationId === organizationId && c.receivableId === receivableId).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1)).map((c) => ({ ...c })),
    creditsOn: async (organizationId, receivableIds) => [...this.credits.values()].filter((c) => c.organizationId === organizationId && receivableIds.includes(c.receivableId)).sort((a, b) => (a.effectiveDate < b.effectiveDate ? -1 : a.effectiveDate > b.effectiveDate ? 1 : a.id < b.id ? -1 : 1)).map((c) => ({ ...c })),
    creditsIn: async (organizationId, from, to) =>
      [...this.credits.values()]
        .filter((c) => c.organizationId === organizationId && c.effectiveDate >= from && c.effectiveDate <= to)
        .flatMap((c) => {
          const r = this.recs.get(c.receivableId);
          return r && !r.deletedAt && (r.vatMinor ?? 0n) > 0n ? [{ credit: { ...c }, receivable: { id: r.id, currency: r.currency, title: r.title, customerId: r.customerId, projectId: r.projectId, pricesIncludeVat: r.pricesIncludeVat ?? null } }] : [];
        })
        .sort((a, b) => (a.credit.effectiveDate < b.credit.effectiveDate ? -1 : a.credit.effectiveDate > b.credit.effectiveDate ? 1 : a.credit.id < b.credit.id ? -1 : 1)),
    statementSources: async (organizationId, customerId, currency) => {
      const receivables = [...this.recs.values()].filter((r) => r.organizationId === organizationId && r.customerId === customerId && r.currency === currency && !r.deletedAt);
      const receivableIds = new Set(receivables.map((r) => r.id));
      const payments = [...this.pays.values()].filter((p) => p.organizationId === organizationId && p.customerId === customerId && p.currency === currency);
      const paymentIds = new Set(payments.map((p) => p.id));
      const agreementIds = new Set([...this.agrs.values()].filter((a) => a.organizationId === organizationId && a.customerId === customerId && a.currency === currency).map((a) => a.id));
      return {
        receivables: receivables.map((r) => ({ ...r })),
        credits: [...this.credits.values()].filter((c) => receivableIds.has(c.receivableId)).map((c) => ({ ...c })),
        payments: payments.map((p) => ({ ...p })),
        allocations: [...this.allocs.values()].filter((a) => paymentIds.has(a.paymentId) && !a.releasedAt).map((a) => ({ ...a })),
        installments: [...this.insts.values()].filter((i) => agreementIds.has(i.agreementId)).map((i) => ({ ...i })),
        charges: [...this.charges.values()].filter((c) => agreementIds.has(c.agreementId)).map((c) => ({ ...c })),
        refunds: [...this.refundMap.values()].filter((f) => f.organizationId === organizationId && f.customerId === customerId && f.currency === currency).map(refundRow),
      };
    },
    // MUT-483: the same rows and fields as Prisma's narrow select, so nothing downstream can lean on a field it won't get there.
    periodSources: async (organizationId, currency) => {
      const inCurrency = (row: { organizationId: string; currency: string }) => row.organizationId === organizationId && (currency === null || row.currency === currency);
      const receivables = [...this.recs.values()].filter((r) => inCurrency(r) && !r.deletedAt);
      const receivableIds = new Set(receivables.map((r) => r.id));
      return {
        receivables: receivables.map((r) => ({ id: r.id, customerId: r.customerId, currency: r.currency, origin: r.origin, postingDate: r.postingDate, grossMinor: r.grossMinor, paidMinor: r.paidMinor, creditedMinor: r.creditedMinor, deletedAt: r.deletedAt, createdAt: r.createdAt })),
        credits: [...this.credits.values()].filter((c) => receivableIds.has(c.receivableId)).map((c) => ({ id: c.id, receivableId: c.receivableId, amountMinor: c.amountMinor, effectiveDate: c.effectiveDate, createdAt: c.createdAt })),
        payments: [...this.pays.values()]
          .filter(inCurrency)
          .map((p) => ({ id: p.id, customerId: p.customerId, currency: p.currency, amountMinor: p.amountMinor, receivedOn: p.receivedOn, status: p.status, reversalReason: p.reversalReason, reversedAt: p.reversedAt, updatedAt: p.updatedAt, createdAt: p.createdAt })),
        refunds: [...this.refundMap.values()].filter(inCurrency).map(refundRow),
      };
    },
    list: async (organizationId, filter: ReceivableFilter, page) =>
      paginate(
        [...this.recs.values()].filter((r) => r.organizationId === organizationId && !r.deletedAt && this.receivableMatches(r, filter)),
        page,
      ),
    count: async (organizationId, filter: ReceivableFilter, cap) => {
      let n = 0;
      for (const r of this.recs.values()) {
        if (r.organizationId !== organizationId || r.deletedAt || !this.receivableMatches(r, filter)) continue;
        if (++n >= cap) break;
      }
      return n;
    },
    countOutstandingByProject: async (organizationId, projectId) =>
      [...this.recs.values()].filter((r) => r.organizationId === organizationId && r.projectId === projectId && r.status === 'OPEN' && !r.deletedAt && outstanding(r) > 0n).length,
    createAdjustment: async (input: CreateAdjustmentReceivableInput) => {
      if (this.custs.get(input.customerId)?.organizationId !== input.organizationId) throw new ForeignKeyViolation('receivables.customerId');
      if (input.projectId && this.projs.get(input.projectId)?.organizationId !== input.organizationId) throw new ForeignKeyViolation('receivables.projectId');
      return {
        ...this.newReceivable({
          organizationId: input.organizationId,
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
        }),
      };
    },
    softDeleteAdjustment: async (organizationId, id, at) => {
      const r = this.recs.get(id);
      if (!r || r.organizationId !== organizationId) return null;
      if (!r.deletedAt) this.assertOpenMonths(organizationId, [r.postingDate]);
      // Mirrors the Prisma WHERE clause: money on the row refuses the void, and the undeleted record says so.
      if (!r.deletedAt && r.paidMinor === 0n && r.creditedMinor === 0n && r.origin !== 'ISSUED_DOCUMENT') r.deletedAt = at;
      return { ...r };
    },
    redateAdjustment: async (organizationId, id, userId, expectedVersion, postingDate, dueDate, anyMaker = false) => {
      const r = this.recs.get(id);
      if (!r || r.organizationId !== organizationId || r.origin !== 'ADJUSTMENT' || (!anyMaker && r.createdByUserId !== userId) || r.deletedAt) return { kind: 'not_found' };
      if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
      this.assertOpenMonths(organizationId, [r.postingDate, postingDate]);
      Object.assign(r, { postingDate, ...(dueDate ? { dueDate } : {}), version: r.version + 1 });
      return { kind: 'updated', record: { ...r } };
    },
  };

  readonly payments: PaymentRepository = {
    create: async (input: CreatePaymentInput, at, options) => {
      if (options?.onlyReplacement && input.replacesPaymentId && this.standingReplacementOf(input.organizationId, input.replacesPaymentId)) throw new StateConflict('payment', 'ALREADY_REPLACED');
      // All-or-nothing: check every receivable before touching any.
      this.assertPaymentRefs(input);
      this.assertCapacity(input.organizationId, input.allocations);
      return this.insertPayment(input, at);
    },
    createMany: async (inputs, at) => {
      // All-or-nothing: every payment's references, and the receivables' capacity for all of them together, first.
      const total = new Map<string, bigint>();
      for (const input of inputs) {
        this.assertPaymentRefs(input);
        for (const a of input.allocations) total.set(a.receivableId, (total.get(a.receivableId) ?? 0n) + a.amountMinor);
      }
      for (const input of inputs) this.assertOpenMonths(input.organizationId, [input.receivedOn]);
      const organizationId = inputs[0]?.organizationId;
      if (organizationId) this.assertCapacity(organizationId, [...total].map(([receivableId, amountMinor]) => ({ receivableId, amountMinor })));
      return inputs.map((input, i) => this.insertPayment(input, new Date(at.getTime() + i)));
    },
    getById: async (organizationId, id) => {
      const p = this.pays.get(id);
      return p && p.organizationId === organizationId ? { ...p } : null;
    },
    list: async (organizationId, filter: PaymentFilter, page) => {
      const onProject = filter.projectId ? new Set([...this.allocs.values()].filter((a) => !a.releasedAt && this.recs.get(a.receivableId)?.projectId === filter.projectId).map((a) => a.paymentId)) : null;
      const onEntry = filter.receivableId ? new Set([...this.allocs.values()].filter((a) => a.organizationId === organizationId && !a.releasedAt && a.receivableId === filter.receivableId).map((a) => a.paymentId)) : null;
      return paginate(
        [...this.pays.values()].filter(
          (p) =>
            p.organizationId === organizationId &&
            (!filter.customerId || p.customerId === filter.customerId) &&
            (!filter.noClient || p.customerId === null) &&
            (!filter.status || p.status === filter.status) &&
            (!filter.receivedBefore || p.receivedOn <= filter.receivedBefore) &&
            (!filter.receivedAfter || p.receivedOn >= filter.receivedAfter) &&
            (!filter.projectId || (p.projectId === filter.projectId && !this.hasAllocations(p.id)) || (onProject?.has(p.id) ?? false)) &&
            (!onEntry || onEntry.has(p.id)) &&
            (!filter.origin || p.origin === filter.origin) &&
            (!filter.receiptNumber || p.receiptNumber === filter.receiptNumber) &&
            (filter.amountMinor === undefined || p.amountMinor === filter.amountMinor) &&
            (filter.amountMinor !== undefined || !filter.amountRange || inAmountRange(p.amountMinor, filter.amountRange)) &&
            (!filter.currency || p.currency === filter.currency) &&
            (!filter.allocationState || (p.status === 'POSTED' && allocationStateOf(p) === filter.allocationState)),
        ),
        page,
      );
    },
    listAllocations: async (organizationId, paymentId) =>
      [...this.allocs.values()].filter((a) => a.organizationId === organizationId && a.paymentId === paymentId && !a.releasedAt).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map((a) => ({ ...a })),
    listAllocationsFor: async (organizationId, paymentIds) => {
      const wanted = new Set(paymentIds);
      return [...this.allocs.values()]
        .filter((a) => a.organizationId === organizationId && wanted.has(a.paymentId) && !a.releasedAt)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .map((a) => ({ ...a }));
    },
    listLiveAllocationsOn: async (organizationId, receivableIds): Promise<LiveAllocationOn[]> => {
      const wanted = new Set(receivableIds);
      return [...this.allocs.values()]
        .filter((a) => a.organizationId === organizationId && wanted.has(a.receivableId) && !a.releasedAt && this.pays.get(a.paymentId)?.status === 'POSTED')
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .map((a) => {
          const p = this.pays.get(a.paymentId)!;
          return { allocation: { ...a }, payment: { id: p.id, number: p.number, receivedOn: p.receivedOn, createdAt: p.createdAt, allocatedMinor: p.allocatedMinor, status: p.status } };
        });
    },
    allocationHistory: async (organizationId, { paymentIds = [], receivableIds = [], bounced, reused }) => {
      const all = [...this.allocs.values()].filter((a) => a.organizationId === organizationId);
      const returned = new Map([...this.chequeMap.values()].flatMap((q) => (q.organizationId === organizationId && q.paymentId && q.state === 'BOUNCED' ? [[q.paymentId, q.stateOn] as const] : [])));
      const named = new Set<string>(paymentIds);
      for (const a of all) if (receivableIds.includes(a.receivableId)) named.add(a.paymentId);
      if (bounced) for (const [id, on] of returned) if (on >= bounced.from && on <= bounced.to) named.add(id);
      if (reused) for (const a of all) if (a.createdAt >= reused.from && a.createdAt <= reused.to && all.some((b) => b.paymentId === a.paymentId && b.releasedAt)) named.add(a.paymentId);
      const rows = all
        .filter((a) => named.has(a.paymentId) && (this.pays.get(a.paymentId)?.status === 'POSTED' || this.pays.get(a.paymentId)?.reversalReasonCode === CHEQUE_BOUNCED))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .map((a) => ({ ...a, bouncedOn: this.pays.get(a.paymentId)?.status === 'POSTED' ? null : (returned.get(a.paymentId) ?? null) }));
      const notes = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId && d.docType === 'CREDIT_NOTE').map((d) => d.issuedAt);
      return allocationHistoryOf(rows, notes);
    },
    allocate: async (organizationId, paymentId, requested: AllocationInput[], at, clientRequestKey) => {
      const payment = this.pays.get(paymentId);
      if (!payment || payment.organizationId !== organizationId) return null;
      if (payment.status !== 'POSTED') throw new InsufficientCapacity(paymentId);
      const total = requested.reduce((s, a) => s + a.amountMinor, 0n);
      if (total > payment.amountMinor - payment.allocatedMinor) throw new InsufficientCapacity(paymentId);
      this.assertCapacity(organizationId, requested);
      const allocations = this.applyAllocations(payment, requested, at);
      if (clientRequestKey) this.allocationKeys.set(`${organizationId}:${clientRequestKey}`, allocations.map((a) => a.id));
      return { payment: { ...payment }, allocations };
    },
    allocationsByRequestKey: async (organizationId, key) => {
      const own = `${organizationId}:`;
      return [...this.allocationKeys].flatMap(([id, rows]) => {
        const clientRequestKey = id.startsWith(own) ? id.slice(own.length) : null;
        if (!matchesRequestKey(clientRequestKey, key)) return [];
        return rows.flatMap((row) => {
          const a = this.allocs.get(row);
          return a ? [{ ...a, clientRequestKey }] : [];
        });
      });
    },
    reverse: async (organizationId, paymentId, reason, at, options) => {
      const payment = this.pays.get(paymentId);
      if (!payment || payment.organizationId !== organizationId) return null;
      if (payment.status === 'REVERSED') return { payment: { ...payment }, changed: false, allocationsUndone: 0 };
      this.assertOpenMonths(organizationId, [payment.receivedOn]);
      if (this.hasRefundSource(paymentId)) throw new StateConflict('payment', 'PAYMENT_HAS_REFUND');
      // MUT-456: counted and audited in the same synchronous step as the reversal; the rows are built before any write.
      const allocationsUndone = [...this.allocs.values()].filter((a) => a.paymentId === paymentId && !a.releasedAt).length;
      const audit = options?.auditFor?.({ payment: { ...payment, allocatedMinor: 0n, status: 'REVERSED', reversedAt: at, reversalReason: reason, reversalReasonCode: null, version: payment.version + 1, updatedAt: at }, allocationsUndone }) ?? [];
      this.reverseNow(payment, reason, null, at);
      this.pushEvents(audit, at);
      return { payment: { ...payment }, changed: true, allocationsUndone };
    },
    // MUT-443 (R7): synchronous from the first check to the last write, so nothing interleaves (as Postgres's one
    // transaction). Every check runs before anything is touched; the replacement's capacity counts what the reversal releases.
    correct: async (organizationId, paymentId, { expectedVersion, reason, reasonCode, replacement }, at) => {
      const payment = this.pays.get(paymentId);
      if (!payment || payment.organizationId !== organizationId) return null;
      if (payment.status !== 'POSTED') throw new StateConflict('payment', 'PAYMENT_NOT_POSTED');
      if (payment.version !== expectedVersion) throw new StateConflict('payment', 'PREVIEW_STALE');
      if (this.hasRefundSource(paymentId)) throw new StateConflict('payment', 'PAYMENT_HAS_REFUND');
      // MUT-2622: what the money is and who it came from stay with its correction.
      const input: CreatePaymentInput = { ...replacement, ...(payment.moneyKind ? { moneyKind: payment.moneyKind } : {}), ...(payment.payer ? { payer: payment.payer } : {}), replacesPaymentId: paymentId };
      this.assertPaymentRefs(input);
      this.assertCapacity(organizationId, input.allocations, this.releasedBy(paymentId));
      const released = [...this.allocs.values()].filter((a) => a.paymentId === paymentId && !a.releasedAt);
      // A document's own payment is refused by the route; its correction here takes it off the document's entry (MUT-2390).
      if ([...(payment.origin === 'ISSUED_DOCUMENT' ? [] : released), ...input.allocations].some((a) => this.recs.get(a.receivableId)?.origin === 'ISSUED_DOCUMENT')) throw new ForeignKeyViolation('payment_allocations.receivableId');
      this.assertOpenMonths(organizationId, [payment.receivedOn, input.receivedOn]);
      this.reverseNow(payment, reason, reasonCode, at);
      const created = this.insertPayment(input, new Date(at.getTime() + 1));
      // MUT-2558: the statement row stays this money's, so no other row can be linked to the replacement.
      const onStatement = payment.statementLinkConfirmId ?? payment.statementConfirmId;
      if (onStatement) for (const p of [this.pays.get(created.payment.id)!, created.payment]) p.statementLinkConfirmId = onStatement;
      // MUT-2787: an invoice from another program is this money's too, so no second document comes due for it.
      for (const x of this.externalInvoiceMap.values()) if (x.organizationId === organizationId && x.entryKind === 'RECEIVED' && x.entryId === paymentId) x.entryId = created.payment.id;
      // MUT-2763: a person's own money keeps its files (a payslip) and the regular month it answers.
      if (input.origin === 'CAPTURE') {
        for (const f of this.files.values()) if (f.organizationId === organizationId && f.paymentId === paymentId) f.paymentId = created.payment.id;
        for (const m of this.regularMonthRows.values()) if (m.organizationId === organizationId && m.paymentId === paymentId) m.paymentId = created.payment.id;
      }
      return { reversed: { ...payment }, ...created };
    },
    findByClientRequestKey: async (organizationId, clientRequestKey) => clone([...this.pays.values()].find((p) => p.organizationId === organizationId && matchesRequestKey(p.clientRequestKey, clientRequestKey))),
    describe: async (organizationId, paymentId, patch, at) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId || p.status !== 'POSTED') return null;
      Object.assign(p, patch, { version: p.version + 1, updatedAt: at });
      return { ...p };
    },
    statementIncomeWithoutInvoice: async (organizationId, limit) =>
      [...this.pays.values()]
        .filter(
          (p) =>
            p.organizationId === organizationId && p.status === 'POSTED' && this.madeByStatement(p) &&
            ![...this.externalInvoiceMap.values()].some((x) => x.organizationId === organizationId && x.entryKind === 'RECEIVED' && x.entryId === p.id && !x.removedAt),
        )
        .sort((a, b) => (a.receivedOn !== b.receivedOn ? (a.receivedOn < b.receivedOn ? 1 : -1) : a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((p) => ({ payment: { ...p }, statementMonth: this.statementConfirmMap.get(this.madeByStatement(p)!)?.statementMonth ?? '' })),
    recentReceivedFromOthers: async (organizationIds, userId, since, limit) =>
      [...this.pays.values()]
        .filter((p) => organizationIds.includes(p.organizationId) && p.status === 'POSTED' && p.createdAt.getTime() > since.getTime() && !p.statementConfirmId && (p.origin === 'INTEGRATION' || (p.createdByUserId !== null && p.createdByUserId !== userId)))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((p) => ({ ...p })),
    listNotOnStatement: async (organizationId, range) =>
      [...this.pays.values()]
        .filter((p) => p.organizationId === organizationId && p.status === 'POSTED' && !p.statementConfirmId && !p.statementLinkConfirmId)
        .map((payment) => ({ payment, held: [...this.chequeMap.values()].find((c) => c.paymentId === payment.id) }))
        .filter(({ payment, held }) => {
          if (held && (held.state === 'BOUNCED' || held.state === 'RETURNED')) return false;
          const inside = (on: string) => on >= range.chequeFrom && on <= range.chequeTo;
          return (payment.receivedOn >= range.receivedFrom && payment.receivedOn <= range.receivedTo) || (held?.direction === 'RECEIVED' && (inside(held.maturityOn) || inside(held.handedOn)));
        })
        .sort((a, b) => (a.payment.receivedOn !== b.payment.receivedOn ? (a.payment.receivedOn < b.payment.receivedOn ? 1 : -1) : a.payment.id < b.payment.id ? 1 : -1))
        .slice(0, range.limit)
        .map(({ payment, held }) => ({
          payment: { ...payment },
          customerName: payment.customerId ? (this.custs.get(payment.customerId)?.name ?? null) : null,
          cheque: held ? { maturityOn: held.maturityOn, handedOn: held.handedOn, state: held.state } : null,
        })),
    statementIncomeWithoutInvoiceCounts: async (organizationId) =>
      tallyByCurrency(
        [...this.pays.values()].filter(
          (p) =>
            p.organizationId === organizationId && p.status === 'POSTED' && this.madeByStatement(p) &&
            ![...this.externalInvoiceMap.values()].some((x) => x.organizationId === organizationId && x.entryKind === 'RECEIVED' && x.entryId === p.id && !x.removedAt),
        ),
      ),
    findReplacedBy: async (organizationId, paymentId) => clone([...this.pays.values()].find((p) => p.organizationId === organizationId && p.replacesPaymentId === paymentId && p.status === 'POSTED')),
    findStandingReplacement: async (organizationId, paymentId) => clone(this.standingReplacementOf(organizationId, paymentId)),
    capture: async (input, at) => {
      const { payment } = await this.payments.create({ ...input, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations: [] }, at);
      // Counted up to this payment in insertion order, as Postgres's counter lock serializes it: captures in flight at
      // once each see only the ones before them.
      let postedCount = 0;
      for (const p of this.pays.values()) {
        if (p.organizationId === input.organizationId && p.status === 'POSTED') postedCount += 1;
        if (p.id === payment.id) break;
      }
      return { payment, postedCount };
    },
    undoCapture: async (organizationId, paymentId, userId, at) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId || p.origin !== 'CAPTURE' || p.createdByUserId !== userId) return { result: 'not-found', payment: null };
      if (p.status === 'REVERSED') return { result: p.reversalReason === CAPTURE_UNDO_REASON ? 'already-reversed' : 'reversed-elsewhere', payment: { ...p } };
      if (p.allocatedMinor > 0n) return { result: 'allocated', payment: { ...p } };
      this.assertOpenMonths(organizationId, [p.receivedOn]);
      Object.assign(p, { status: 'REVERSED', reversedAt: at, reversalReason: CAPTURE_UNDO_REASON, version: p.version + 1, updatedAt: at });
      return { result: 'reversed', payment: { ...p } };
    },
    redateCapture: async (organizationId, paymentId, userId, expectedVersion, receivedOn, at, anyMaker = false) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId || (!anyMaker && (p.origin !== 'CAPTURE' || p.createdByUserId !== userId)) || p.status !== 'POSTED') return { kind: 'not_found' };
      if (p.version !== expectedVersion) return { kind: 'stale', record: { ...p } };
      this.assertOpenMonths(organizationId, [p.receivedOn, receivedOn]);
      Object.assign(p, { receivedOn, version: p.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...p } };
    },
    setPaymentAccount: async (organizationId, paymentId, userId, expectedVersion, paymentAccountId, at, anyMaker = false) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId || (!anyMaker && (p.origin !== 'CAPTURE' || p.createdByUserId !== userId)) || p.status !== 'POSTED') return { kind: 'not_found' };
      if (p.version !== expectedVersion) return { kind: 'stale', record: { ...p } };
      if (paymentAccountId && !this.paymentAccountMap.has(paymentAccountId)) throw new ForeignKeyViolation('payments_paymentAccountId_fkey');
      this.assertOpenMonths(organizationId, [p.receivedOn]);
      Object.assign(p, { paymentAccountId, version: p.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...p } };
    },
    linkCustomer: async (organizationId, paymentId, expectedVersion, customerId, at, projectId) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId) return { kind: 'not_found' };
      if (p.status !== 'POSTED' || p.customerId !== null || p.allocatedMinor > 0n || p.version !== expectedVersion) return { kind: 'stale', record: { ...p } };
      this.assertOpenMonths(organizationId, [p.receivedOn]);
      // MUT-1956: a client chosen later ends a private sale.
      Object.assign(p, { customerId, ...(projectId ? { projectId } : {}), privateSale: false, version: p.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...p } };
    },
    // MUT-2560: synchronous from the first check to the last write, as `correct`.
    joinSame: async (organizationId, { keepId, keepVersion, dropId, dropVersion }, at) => {
      const keep = this.pays.get(keepId);
      const drop = this.pays.get(dropId);
      if (!keep || !drop || keep.organizationId !== organizationId || drop.organizationId !== organizationId) return null;
      if (keep.status !== 'POSTED' || drop.status !== 'POSTED' || keep.version !== keepVersion || drop.version !== dropVersion || bothOnStatement(keep, drop)) return null;
      this.assertOpenMonths(organizationId, [keep.receivedOn, drop.receivedOn]);
      if (this.hasRefundSource(dropId)) throw new StateConflict('payment', 'PAYMENT_HAS_REFUND');
      const paid = [...this.allocs.values()].filter((a) => a.paymentId === dropId && !a.releasedAt);
      // As Postgres, whose transaction would roll back: only a document pays what an invoice took.
      if (paid.some((a) => this.recs.get(a.receivableId)?.origin === 'ISSUED_DOCUMENT')) throw new ForeignKeyViolation('payment_allocations.receivableId');
      const before = keptValuesOf(keep);
      this.reverseNow(drop, SAME_PAYMENT_REASON, null, at);
      Object.assign(keep, takenFrom(keep, drop), { version: keep.version + 1, updatedAt: at });
      const allocations = this.applyAllocations(keep, withinFree(keep, paid), at);
      const invoices = [...this.externalInvoiceMap.values()].filter((x) => x.organizationId === organizationId && x.entryKind === 'RECEIVED' && x.entryId === dropId);
      for (const x of invoices) x.entryId = keepId;
      return { keepId, keepVersion: keep.version, dropId, dropVersion: drop.version, allocationIds: allocations.map((a) => a.id), invoiceIds: invoices.map((x) => x.id), before };
    },
    splitSame: async (organizationId, join, at) => {
      const keep = this.pays.get(join.keepId);
      const drop = this.pays.get(join.dropId);
      if (!keep || !drop || keep.organizationId !== organizationId || drop.organizationId !== organizationId) return 'gone';
      if (keep.status !== 'POSTED' || drop.status !== 'REVERSED' || keep.version !== join.keepVersion || drop.version !== join.dropVersion) return 'stale';
      this.assertOpenMonths(organizationId, [keep.receivedOn, drop.receivedOn]);
      const back = new Set(join.allocationIds);
      const moved = [...this.allocs.values()].filter((a) => back.has(a.id) && a.paymentId === join.keepId && !a.releasedAt);
      const theirs = [...this.allocs.values()].filter((a) => a.paymentId === join.dropId && !a.releasedAt);
      const freed = new Map<string, bigint>();
      for (const a of moved) freed.set(a.receivableId, (freed.get(a.receivableId) ?? 0n) + a.amountMinor);
      // Something else paid the entry since: the other payment can't pay it again.
      for (const a of theirs) {
        const r = this.recs.get(a.receivableId);
        if (!r || a.amountMinor > outstanding(r) + (freed.get(a.receivableId) ?? 0n)) return 'stale';
      }
      for (const a of moved) {
        const r = this.recs.get(a.receivableId)!;
        a.releasedAt = at;
        r.paidMinor -= a.amountMinor;
        keep.allocatedMinor -= a.amountMinor;
        settle(r);
      }
      for (const a of theirs) {
        const r = this.recs.get(a.receivableId)!;
        r.paidMinor += a.amountMinor;
        settle(r);
      }
      Object.assign(keep, givenBack(keep, drop, join.before), { version: keep.version + 1, updatedAt: at });
      Object.assign(drop, { status: 'POSTED', reversedAt: null, reversalReason: null, reversalReasonCode: null, allocatedMinor: theirs.reduce((sum, a) => sum + a.amountMinor, 0n), version: drop.version + 1, updatedAt: at });
      for (const id of join.invoiceIds) {
        const x = this.externalInvoiceMap.get(id);
        if (x && x.entryId === join.keepId) x.entryId = join.dropId;
      }
      return 'done';
    },
    markPrivateSale: async (organizationId, paymentId, at) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId || p.status !== 'POSTED' || p.customerId !== null) return;
      Object.assign(p, { privateSale: true, updatedAt: at });
    },
    setReceiptNumber: async (organizationId, paymentId, expectedVersion, receiptNumber, at) => {
      const p = this.pays.get(paymentId);
      if (!p || p.organizationId !== organizationId) return { kind: 'not_found' };
      if (p.status !== 'POSTED' || p.version !== expectedVersion) return { kind: 'stale', record: { ...p } };
      this.assertOpenMonths(organizationId, [p.receivedOn]);
      Object.assign(p, { receiptNumber, version: p.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...p } };
    },
  };

  private hasAllocations(paymentId: string): boolean {
    for (const a of this.allocs.values()) if (a.paymentId === paymentId && !a.releasedAt) return true;
    return false;
  }

  /**
   * Every receivable can absorb its allocation. MUT-443: `released` is what a correction's reversal gives back per
   * receivable first, so a receivable the original settled is OPEN again for its replacement.
   */
  private assertCapacity(organizationId: string, requested: readonly AllocationInput[], released: ReadonlyMap<string, bigint> = new Map()): void {
    for (const a of requested) {
      const r = this.recs.get(a.receivableId);
      if (!r || r.organizationId !== organizationId) throw new ForeignKeyViolation('payment_allocations.receivableId');
      const available = outstanding(r) + (released.get(r.id) ?? 0n);
      const open = released.has(r.id) ? available > 0n : r.status === 'OPEN';
      if (!open || a.amountMinor <= 0n || a.amountMinor > available) throw new InsufficientCapacity(a.receivableId);
    }
  }

  /** The customer and project a new payment names belong to this store (the foreign keys Postgres checks). */
  private assertPaymentRefs(input: CreatePaymentInput): void {
    if (input.customerId) {
      const customer = this.custs.get(input.customerId);
      if (!customer || customer.organizationId !== input.organizationId) throw new ForeignKeyViolation('payments.customerId');
    }
    if (input.projectId && !this.projs.has(input.projectId)) throw new ForeignKeyViolation('payments.projectId');
  }

  private standingReplacementOf(organizationId: string, paymentId: string): PaymentRecord | undefined {
    let first = paymentId;
    for (let above = this.pays.get(first)?.replacesPaymentId; above; above = this.pays.get(first)?.replacesPaymentId) first = above;
    for (let named = new Set([first]); named.size > 0; ) {
      const next = [...this.pays.values()].filter((p) => p.organizationId === organizationId && p.replacesPaymentId !== null && named.has(p.replacesPaymentId));
      const standing = next.find((p) => p.status === 'POSTED');
      if (standing) return standing;
      named = new Set(next.map((p) => p.id));
    }
    return undefined;
  }

  /** Numbers, stores and allocates a payment whose checks have passed. */
  private insertPayment(input: CreatePaymentInput, at: Date, allowDocumentOwned = false): { payment: PaymentRecord; allocations: AllocationRecord[] } {
    // MUT-1452: every new Received passes here.
    this.assertOpenMonths(input.organizationId, [input.receivedOn]);
    const year = Number(input.receivedOn.slice(0, 4));
    const counterKey = `${input.organizationId}:${year}`;
    const seq = (this.counters.get(counterKey) ?? 0) + 1;
    this.counters.set(counterKey, seq);
    const { allocations: requested, cheque, ...rest } = input;
    // MUT-709: Postgres's (organizationId, clientRequestKey) unique index.
    if (rest.clientRequestKey && [...this.pays.values()].some((p) => p.organizationId === input.organizationId && p.clientRequestKey === rest.clientRequestKey)) throw new UniqueViolation('payments.clientRequestKey');
    const payment: PaymentRecord = { id: randomUUID(), ...rest, clientRequestKey: rest.clientRequestKey ?? null, number: paymentNumber(year, seq), allocatedMinor: 0n, status: 'POSTED', reversedAt: null, reversalReason: null, reversalReasonCode: null, notForInvoice: false, version: 1, createdAt: at, updatedAt: at };
    this.pays.set(payment.id, payment);
    // MUT-1443: its cheque, with it (the same write in Postgres's transaction).
    // MUT-1322: a cheque is for the money handed over, never the part withheld at source.
    if (cheque) this.insertCheque({ organizationId: payment.organizationId, direction: 'RECEIVED', owner: { paymentId: payment.id }, amountMinor: payment.amountMinor - (payment.withheldMinor ?? 0n), currency: payment.currency, createdByUserId: payment.createdByUserId }, cheque, at);
    const allocations = this.applyAllocations(payment, requested, at, allowDocumentOwned);
    return { payment: { ...payment }, allocations };
  }

  /** What reversing this payment gives back, per receivable. */
  private releasedBy(paymentId: string): Map<string, bigint> {
    const released = new Map<string, bigint>();
    for (const a of this.allocs.values()) if (a.paymentId === paymentId && !a.releasedAt) released.set(a.receivableId, (released.get(a.receivableId) ?? 0n) + a.amountMinor);
    return released;
  }

  /** Undoes every allocation of a POSTED payment and marks it REVERSED (the reverse and correct writes). */
  private reverseNow(payment: PaymentRecord, reason: string, reasonCode: string | null, at: Date): void {
    for (const a of this.allocs.values()) {
      if (a.paymentId !== payment.id || a.releasedAt) continue;
      const r = this.recs.get(a.receivableId);
      if (!r) continue;
      r.paidMinor -= a.amountMinor;
      settle(r);
    }
    Object.assign(payment, { allocatedMinor: 0n, status: 'REVERSED', reversedAt: at, reversalReason: reason, reversalReasonCode: reasonCode, version: payment.version + 1, updatedAt: at });
  }

  private applyAllocations(payment: PaymentRecord, requested: readonly AllocationInput[], at: Date, allowDocumentOwned = false): AllocationRecord[] {
    // MUT-568 (review fix 2): only issuing pays a document's Owed.
    if (!allowDocumentOwned && requested.some((a) => this.recs.get(a.receivableId)?.origin === 'ISSUED_DOCUMENT')) throw new ForeignKeyViolation('payment_allocations.receivableId');
    const created: AllocationRecord[] = [];
    for (const a of requested) {
      const r = this.recs.get(a.receivableId)!;
      const record: AllocationRecord = { id: randomUUID(), organizationId: payment.organizationId, paymentId: payment.id, receivableId: a.receivableId, amountMinor: a.amountMinor, createdAt: at };
      this.allocs.set(record.id, record);
      r.paidMinor += a.amountMinor;
      settle(r);
      payment.allocatedMinor += a.amountMinor;
      created.push({ ...record });
    }
    if (created.length > 0) {
      payment.version += 1;
      payment.updatedAt = at;
    }
    return created;
  }

  private newReceivable(
    input: Omit<ReceivableRecord, 'id' | 'paidMinor' | 'creditedMinor' | 'status' | 'version' | 'createdAt' | 'deletedAt' | 'title' | 'createdByUserId' | 'number' | 'notForInvoice'> & {
      title?: string | null;
      createdByUserId?: string | null;
    },
  ): ReceivableRecord {
    // MUT-1452: every new Owed passes here, so one dated in a closed month is refused.
    this.assertOpenMonths(input.organizationId, [input.postingDate]);
    // MUT-478: every receivable is numbered as it posts, from its organization's counter for the posting year.
    const year = ledgerYear(input.postingDate);
    const counterKey = receivableCounterKey(input.organizationId, year);
    const seq = (this.counters.get(counterKey) ?? 0) + 1;
    this.counters.set(counterKey, seq);
    const receivable: ReceivableRecord = {
      id: randomUUID(),
      ...input,
      number: receivableNumber(year, seq),
      title: input.title ?? null,
      createdByUserId: input.createdByUserId ?? null,
      paidMinor: 0n,
      creditedMinor: 0n,
      status: 'OPEN',
      deletedAt: null,
      notForInvoice: false,
      // MUT-2028: null unless the person made a VAT choice (the Postgres column's null).
      pricesIncludeVat: input.pricesIncludeVat ?? null,
      version: 1,
      createdAt: input.postedAt,
    };
    this.recs.set(receivable.id, receivable);
    return receivable;
  }

  private async entityIdsForExternal(organizationId: string, entityType: ExternalEntityType, filter: CustomerFilter): Promise<Set<string> | null> {
    if (filter.externalId === undefined) return null;
    const provider: IntegrationProvider = filter.provider ?? 'MALAFAT';
    const refs = await this.externalReferences.findByExternalIds(organizationId, provider, entityType, [filter.externalId]);
    return new Set(refs.map((r) => r.entityId));
  }

  // ---- MUT-42: expenses ----------------------------------------------------

  // ---- MUT-308 (ADR-360): vendor bills, bill payments and allocations ----
  // No await between a write's checks and its writes (the stand-in for Postgres' locks); audit rows go last.

  private liveBill(organizationId: string, id: string): BillRecord | null {
    const b = this.billMap.get(id);
    return b && b.organizationId === organizationId && !b.deletedAt ? b : null;
  }

  private billPaymentView(payment: BillPaymentRecord): BillPaymentView {
    const allocations = [...this.billAllocMap.values()]
      .filter((a) => a.billPaymentId === payment.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((a) => ({ ...a }));
    return { payment: { ...payment }, allocations };
  }

  /** The bill's VAT live payments already carried (D9's running total). */
  private billVatPosted(billId: string): bigint {
    let sum = 0n;
    for (const a of this.billAllocMap.values()) if (a.billId === billId && a.vatMinor !== null && this.billPaymentMap.get(a.billPaymentId)?.status === 'POSTED') sum += a.vatMinor;
    return sum;
  }

  private async appendAudit(events: readonly AuditEventInput[]): Promise<void> {
    for (const event of events) await this.audit.append(event);
  }

  readonly bills: BillRepository = {
    create: async (input, at, audit) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('bills_organizationId_fkey');
      this.assertOpenMonths(input.organizationId, [input.issueDate]);
      if (!this.vendorMap.has(input.vendorId)) throw new ForeignKeyViolation('bills_vendorId_fkey');
      if (input.categoryId !== null && !this.expCats.has(input.categoryId)) throw new ForeignKeyViolation('bills_categoryId_fkey');
      const { receiptId, ...fields } = input;
      const receipt = receiptId ? this.expReceipts.get(receiptId) : undefined;
      if (receiptId) {
        if (!receipt || receipt.organizationId !== input.organizationId || receipt.deletedAt) return { kind: 'receipt_not_found' };
        if (receipt.filingStatus === 'FILED' || receipt.expenseId !== null || (receipt.billId ?? null) !== null) return { kind: 'receipt_already_filed' };
        if (receipt.status !== 'READY') return { kind: 'receipt_not_ready' };
      }
      const bill: BillRecord = { id: randomUUID(), ...fields, status: 'OPEN', paidMinor: 0n, creditedMinor: 0n, version: 1, createdAt: at, updatedAt: at, deletedAt: null };
      assertBillColumns(bill);
      this.billMap.set(bill.id, bill);
      if (receipt) Object.assign(receipt, { billId: bill.id, filingStatus: 'FILED', version: receipt.version + 1 });
      await this.appendAudit(audit({ ...bill }));
      return { kind: 'created', bill: { ...bill } };
    },
    createFromExpense: async (input, at, stillAllowed, audit) => {
      const { organizationId, expenseId } = input;
      const e = this.exps.get(expenseId);
      if (!e || e.organizationId !== organizationId || e.deletedAt) return { kind: 'not_found' };
      // The expense leaves its month and the bill enters the same one (its date is the expense's).
      this.assertOpenMonths(organizationId, [e.occurredOn, input.bill.issueDate]);
      if (e.version !== input.expectedVersion) return { kind: 'stale', currentVersion: e.version };
      if (!stillAllowed({ ...e })) return { kind: 'refused', expense: { ...e } };
      const receipts = [...this.expReceipts.values()].filter((r) => r.organizationId === organizationId && r.expenseId === expenseId && !r.deletedAt);
      if (receipts.some((r) => r.status !== 'READY')) return { kind: 'receipt_not_ready' };
      if (!this.vendorMap.has(input.bill.vendorId)) throw new ForeignKeyViolation('bills_vendorId_fkey');
      if (input.bill.categoryId !== null && !this.expCats.has(input.bill.categoryId)) throw new ForeignKeyViolation('bills_categoryId_fkey');
      const { allocationNumber, ...fields } = input.bill;
      const bill: BillRecord = { id: randomUUID(), ...fields, ...(allocationNumber ? { allocationNumber } : {}), status: 'OPEN', paidMinor: 0n, creditedMinor: 0n, version: 1, createdAt: at, updatedAt: at, deletedAt: null };
      assertBillColumns(bill);
      if (allocationNumber) assertAllocationNumberColumn(allocationNumber);
      this.billMap.set(bill.id, bill);
      for (const r of receipts) Object.assign(r, { expenseId: null, billId: bill.id, filingStatus: 'FILED', version: r.version + 1 });
      Object.assign(e, { deletedAt: at });
      await this.appendAudit(audit({ ...bill }));
      return { kind: 'created', bill: { ...bill }, receiptIds: receipts.map((r) => r.id) };
    },
    getById: async (organizationId, id) => {
      const b = this.liveBill(organizationId, id);
      return b ? { ...b } : null;
    },
    list: async (organizationId, filter, page) => {
      const rows = [...this.billMap.values()]
        .filter((b) => b.organizationId === organizationId && !b.deletedAt && matchesBill(b, filter) && this.inBillSearch(b, filter.search) && (!page.cursor || compareBillOrder(b, page.cursor) > 0))
        .sort(compareBillOrder)
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((b) => ({ ...b }));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { dueDate: last.dueDate, id: last.id } : null };
    },
    // MUT-2014: `count=only`.
    count: async (organizationId, filter, cap) =>
      Math.min(cap, [...this.billMap.values()].filter((b) => b.organizationId === organizationId && !b.deletedAt && matchesBill(b, filter) && this.inBillSearch(b, filter.search)).length),
    overdueCounts: async (windows) =>
      new Map(windows.map((w) => [w.organizationId, [...this.billMap.values()].filter((b) => b.organizationId === w.organizationId && !b.deletedAt && b.status === 'OPEN' && b.dueDate < w.asOf).length])),
    openBills: async (organizationId) => [...this.billMap.values()].filter((b) => b.organizationId === organizationId && !b.deletedAt && b.status === 'OPEN').sort(compareBillOrder).map((b) => ({ ...b })),
    update: async (organizationId, id, expectedVersion, patch, at, audit) => {
      const b = this.liveBill(organizationId, id);
      if (!b) return { kind: 'not_found' };
      // MUT-800: the old issue date and the new one (Postgres checks before its version check too).
      this.assertOpenMonths(organizationId, [b.issueDate, patch.issueDate]);
      if (b.version !== expectedVersion) return { kind: 'stale', bill: { ...b } };
      if (changesPaidMoney(b, patch)) return { kind: 'has_payments', bill: { ...b } };
      if (patch.categoryId && !this.expCats.has(patch.categoryId)) throw new ForeignKeyViolation('bills_categoryId_fkey');
      if (patch.vendorId && !this.vendorMap.has(patch.vendorId)) throw new ForeignKeyViolation('bills_vendorId_fkey');
      assertBillColumns({ ...b, ...definedOnly(patch) });
      Object.assign(b, definedOnly(patch));
      b.version += 1;
      b.updatedAt = at;
      await this.appendAudit(audit);
      return { kind: 'updated', bill: { ...b } };
    },
    softDelete: async (organizationId, id, at, audit) => {
      const b = this.billMap.get(id);
      if (!b || b.organizationId !== organizationId) return { kind: 'not_found' };
      if (b.deletedAt) return { kind: 'deleted', bill: { ...b }, changed: false };
      this.assertOpenMonths(organizationId, [b.issueDate]);
      if (b.paidMinor > 0n) return { kind: 'has_payments' };
      // MUT-1800: a live credit on it is undone first, like a payment.
      if (b.creditedMinor > 0n) return { kind: 'has_credits' };
      Object.assign(b, { deletedAt: at, version: b.version + 1, updatedAt: at });
      // D8: deleting the record frees its receipt, back under To review.
      for (const r of this.expReceipts.values()) if (r.organizationId === organizationId && r.billId === id && !r.deletedAt) Object.assign(r, { billId: null, ...backToReview(r), version: r.version + 1 });
      await this.appendAudit(audit);
      return { kind: 'deleted', bill: { ...b }, changed: true };
    },
    receipts: async (organizationId, billId) =>
      [...this.expReceipts.values()]
        .filter((r) => r.organizationId === organizationId && r.billId === billId && !r.deletedAt)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .map((r) => ({ ...r })),
    fileReceipt: async (organizationId, billId, receiptId, maxReceipts) => {
      const r = this.expReceipts.get(receiptId);
      const refused = toReviewRefusal(r, organizationId);
      if (refused || !r) return refused ?? { kind: 'not_found' as const };
      const bill = this.billMap.get(billId);
      if (!bill || bill.organizationId !== organizationId || bill.deletedAt) return { kind: 'bill_not_found' as const };
      const held = [...this.expReceipts.values()].filter((o) => o.organizationId === organizationId && o.billId === billId && o.status === 'READY' && !o.deletedAt).length;
      if (held >= maxReceipts) return { kind: 'too_many_receipts' as const };
      Object.assign(r, { billId, filingStatus: 'FILED', version: r.version + 1 });
      return { kind: 'filed' as const, receipt: { ...r } };
    },
    unfileReceipt: async (organizationId, billId, receiptId) => {
      const r = this.expReceipts.get(receiptId);
      if (!r || r.organizationId !== organizationId || r.billId !== billId || r.deletedAt) return { kind: 'not_found' as const };
      Object.assign(r, { billId: null, ...backToReview(r), version: r.version + 1 });
      return { kind: 'unfiled' as const, receipt: { ...r } };
    },
    receiptIdsOf: async (organizationId, billIds) => {
      const wanted = new Set(billIds);
      const ids = new Map<string, string[]>();
      const rows = [...this.expReceipts.values()].filter((r) => r.organizationId === organizationId && r.billId && wanted.has(r.billId) && !r.deletedAt).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
      for (const r of rows) ids.set(r.billId!, [...(ids.get(r.billId!) ?? []), r.id]);
      return ids;
    },
    allocationsOfBill: async (organizationId, billId) =>
      [...this.billAllocMap.values()]
        .filter((a) => a.organizationId === organizationId && a.billId === billId)
        .map((a) => ({ allocation: { ...a }, payment: { ...this.billPaymentMap.get(a.billPaymentId)! } }))
        .sort((x, y) => compareNewestPaid(x.payment, y.payment) || (x.allocation.id < y.allocation.id ? 1 : -1)),
    recordPayment: async (input, at, audit) => {
      const { organizationId } = input;
      this.assertOpenMonths(organizationId, [input.paidOn]);
      const candidates = [...this.billMap.values()]
        .filter((b) => b.organizationId === organizationId && !b.deletedAt)
        .filter((b) => (input.allocations ? input.allocations.some((a) => a.billId === b.id) : input.vendorId !== null && b.vendorId === input.vendorId && b.currency === input.currency && b.status === 'OPEN'))
        .map((b) => ({ ...b }));
      const plan = planBillPayment({ currency: input.currency, amountMinor: input.amountMinor, allocations: input.allocations, vendorId: input.vendorId }, candidates);
      if (!plan.ok) return { kind: 'refused', error: plan.error };
      if (input.clientRequestKey && [...this.billPaymentMap.values()].some((p) => p.organizationId === organizationId && p.clientRequestKey === input.clientRequestKey)) throw new UniqueViolation('bill_payments_organizationId_clientRequestKey_key');
      if (input.paymentAccountId && !this.paymentAccountMap.has(input.paymentAccountId)) throw new ForeignKeyViolation('bill_payments_paymentAccountId_fkey');
      // MUT-1623 G2: one payment, or one per cheque part over the same plan. Everything above is checked before any write,
      // so the parts are written all or none.
      const parts = input.parts && input.parts.length > 0 ? input.parts : [{ amountMinor: input.amountMinor, cheque: input.cheque ?? null }];
      const slices = splitPlan(plan.allocations, parts.map((part) => part.amountMinor));
      const views: BillPaymentView[] = [];
      for (const [n, part] of parts.entries()) {
        const year = ledgerYear(input.paidOn);
        const counterKey = billPaymentCounterKey(organizationId, year);
        const sequence = (this.billCounters.get(counterKey) ?? 0) + 1;
        this.billCounters.set(counterKey, sequence);
        const payment: BillPaymentRecord = {
          id: randomUUID(),
          organizationId,
          number: billPaymentNumber(year, sequence),
          vendorId: plan.vendorId,
          currency: input.currency,
          amountMinor: part.amountMinor,
          allocatedMinor: part.amountMinor,
          paidOn: input.paidOn,
          method: input.method,
          reference: input.reference,
          notes: input.notes,
          status: 'POSTED',
          reversedAt: null,
          reversalReason: null,
          requestId: input.requestId,
          clientRequestKey: n === 0 ? input.clientRequestKey : null,
          createdByUserId: input.createdByUserId,
          version: 1,
          createdAt: new Date(at.getTime() + n),
          updatedAt: at,
          ...(input.paymentAccountId ? { paymentAccountId: input.paymentAccountId } : {}),
        };
        this.billPaymentMap.set(payment.id, payment);
        // MUT-1443: the cheque it was paid with, in the same write.
        if (part.cheque) this.insertCheque({ organizationId, direction: 'ISSUED', owner: { billPaymentId: payment.id }, amountMinor: payment.amountMinor, currency: payment.currency, createdByUserId: payment.createdByUserId }, part.cheque, at);
        for (const [i, planned] of slices[n]!.entries()) {
          const bill = this.billMap.get(planned.billId)!;
          const posting = postingFor({ bill, billPaymentId: payment.id, paidOn: input.paidOn, amountMinor: planned.amountMinor, vatPostedBeforeMinor: this.billVatPosted(bill.id), createdByUserId: input.createdByUserId, method: input.method, paymentAccountId: input.paymentAccountId ?? null });
          const expense: ExpenseRecord = { id: randomUUID(), ...posting.expense, vendorId: bill.vendorId, occurredTime: null, version: 1, createdAt: at, updatedAt: at, deletedAt: null };
          assertExpenseRowWritable(expense);
          assertExpenseVatColumns(expense);
          this.exps.set(expense.id, expense);
          const allocation: BillAllocationRecord = { id: randomUUID(), organizationId, billPaymentId: payment.id, billId: bill.id, amountMinor: planned.amountMinor, vatMinor: posting.vatMinor, expenseId: expense.id, createdAt: new Date(at.getTime() + i) };
          this.billAllocMap.set(allocation.id, allocation);
          const paid = bill.paidMinor + planned.amountMinor;
          Object.assign(bill, { paidMinor: paid, status: billStatusFor({ ...bill, paidMinor: paid }), version: bill.version + 1, updatedAt: at });
          assertBillColumns(bill);
        }
        views.push(this.billPaymentView(payment));
      }
      for (const view of views) await this.appendAudit(audit(view));
      return { kind: 'recorded', view: views[0]!, views };
    },
    findPaymentByClientRequestKey: async (organizationId, clientRequestKey) => {
      const p = [...this.billPaymentMap.values()].find((x) => x.organizationId === organizationId && matchesRequestKey(x.clientRequestKey, clientRequestKey));
      return p ? this.billPaymentView(p) : null;
    },
    getPayment: async (organizationId, id) => {
      const p = this.billPaymentMap.get(id);
      return p && p.organizationId === organizationId ? this.billPaymentView(p) : null;
    },
    listPayments: async (organizationId, filter, page) => {
      const paysBill = (p: BillPaymentRecord, test: (bill: BillRecord) => boolean) => [...this.billAllocMap.values()].some((a) => a.billPaymentId === p.id && test(this.billMap.get(a.billId)!));
      const rows = [...this.billPaymentMap.values()]
        .filter((p) => p.organizationId === organizationId)
        .filter((p) => !filter.status || p.status === filter.status)
        .filter((p) => !filter.billId || paysBill(p, (b) => b.id === filter.billId))
        .filter((p) => !filter.vendorId || p.vendorId === filter.vendorId)
        .filter((p) => !page.cursor || compareNewestPaid(p, page.cursor) > 0)
        .sort(compareNewestPaid)
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((p) => this.billPaymentView(p));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { paidOn: last.payment.paidOn, id: last.payment.id } : null };
    },
    reversePayment: async (organizationId, id, reason, at, audit) => {
      const p = this.billPaymentMap.get(id);
      if (!p || p.organizationId !== organizationId) return { kind: 'not_found' };
      if (p.status === 'REVERSED') return { kind: 'already_reversed', view: this.billPaymentView(p) };
      this.assertOpenMonths(organizationId, [p.paidOn]);
      Object.assign(p, { status: 'REVERSED', reversedAt: at, reversalReason: reason, allocatedMinor: 0n, version: p.version + 1, updatedAt: at });
      for (const a of this.billAllocMap.values()) {
        if (a.billPaymentId !== id) continue;
        const bill = this.billMap.get(a.billId)!;
        Object.assign(bill, { paidMinor: bill.paidMinor - a.amountMinor, status: 'OPEN', version: bill.version + 1, updatedAt: at });
        const expense = a.expenseId ? this.exps.get(a.expenseId) : undefined;
        if (expense && !expense.deletedAt) Object.assign(expense, { deletedAt: at, version: expense.version + 1, updatedAt: at });
      }
      const view = this.billPaymentView(p);
      await this.appendAudit(audit(view));
      return { kind: 'reversed', view };
    },
  };

  // ---- MUT-1800 (ADR-529): supplier credits. Outside the snapshot, like bills (a device never has a business's books). ----

  private readonly supplierCreditMap = new Map<string, SupplierCreditRecord>();
  private readonly supplierCreditAppMap = new Map<string, SupplierCreditApplicationRecord>();

  /** MUT-1826: a credit's receipt still in To review is filed by it (the filing CHECK allows FILED with only the credit). */
  private fileCreditReceipt(creditId: string): void {
    const receipt = [...this.expReceipts.values()].find((r) => r.supplierCreditId === creditId);
    if (receipt && receipt.filingStatus !== 'FILED') Object.assign(receipt, { filingStatus: 'FILED', version: receipt.version + 1 });
  }

  private supplierCreditView(credit: SupplierCreditRecord): SupplierCreditView {
    const applications = [...this.supplierCreditAppMap.values()]
      .filter((a) => a.creditId === credit.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((a) => ({ ...a }));
    const receipt = [...this.expReceipts.values()].find((r) => r.supplierCreditId === credit.id);
    return { credit: { ...credit }, applications, receiptId: receipt?.id ?? null };
  }

  /** Σ live applications on an expense. */
  private expenseCredited(expenseId: string): bigint {
    let sum = 0n;
    for (const a of this.supplierCreditAppMap.values()) if (a.expenseId === expenseId && !a.reversedAt) sum += a.amountMinor;
    return sum;
  }

  private creditTarget(organizationId: string, target: SupplierCreditTarget): ApplicationTarget {
    if (target.kind === 'bill') {
      const bill = this.billMap.get(target.id);
      return { kind: 'bill', bill: bill && bill.organizationId === organizationId ? { ...bill } : null };
    }
    const expense = this.exps.get(target.id);
    return { kind: 'expense', expense: expense && expense.organizationId === organizationId ? { ...expense } : null, creditedMinor: this.expenseCredited(target.id) };
  }

  /** Writes one application and moves the sums and statuses with it. Checked first (validateApplication). */
  private writeCreditApplication(credit: SupplierCreditRecord, target: SupplierCreditTarget, amountMinor: bigint, userId: string, at: Date): SupplierCreditApplicationRecord {
    const application: SupplierCreditApplicationRecord = {
      id: randomUUID(),
      organizationId: credit.organizationId,
      creditId: credit.id,
      billId: target.kind === 'bill' ? target.id : null,
      expenseId: target.kind === 'expense' ? target.id : null,
      amountMinor,
      appliedOn: credit.issueDate,
      createdByUserId: userId,
      createdAt: at,
      reversedAt: null,
      reversedByUserId: null,
    };
    this.supplierCreditAppMap.set(application.id, application);
    const applied = credit.appliedMinor + amountMinor;
    Object.assign(credit, { appliedMinor: applied, status: creditStatusFor({ amountMinor: credit.amountMinor, appliedMinor: applied }), version: credit.version + 1, updatedAt: at });
    if (target.kind === 'bill') {
      const bill = this.billMap.get(target.id)!;
      const credited = bill.creditedMinor + amountMinor;
      Object.assign(bill, { creditedMinor: credited, status: billStatusFor({ ...bill, creditedMinor: credited }), version: bill.version + 1, updatedAt: at });
      assertBillColumns(bill);
    }
    return application;
  }

  readonly supplierCredits: SupplierCreditRepository = {
    create: async (input, at, audit) => {
      const { organizationId } = input;
      if (!this.vendorMap.has(input.vendorId)) throw new ForeignKeyViolation('supplier_credits_vendorId_fkey');
      const receipt = this.expReceipts.get(input.receiptId);
      if (!receipt || receipt.organizationId !== organizationId || receipt.deletedAt) return { kind: 'receipt_not_found' };
      if (receipt.supplierCreditId) return { kind: 'receipt_has_credit', creditId: receipt.supplierCreditId };
      if (receipt.documentKind !== 'CREDIT_NOTE') return { kind: 'receipt_not_credit_note' };
      if (receipt.status !== 'READY') return { kind: 'receipt_not_ready' };
      const credit: SupplierCreditRecord = {
        id: randomUUID(),
        organizationId,
        vendorId: input.vendorId,
        vendor: input.vendor,
        currency: input.currency,
        amountMinor: input.amountMinor,
        appliedMinor: 0n,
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
      };
      if (credit.amountMinor <= 0n) throw new Error('violates check constraint "supplier_credits_amount_positive"');
      if (input.apply) {
        const check = validateApplication(credit, this.creditTarget(organizationId, input.apply.target), input.apply.amountMinor);
        if (!check.ok) return { kind: 'refused', reason: check.reason, ...(check.leftMinor !== undefined ? { leftMinor: check.leftMinor } : {}) };
        if (input.apply.target.kind === 'expense') this.assertOpenMonths(organizationId, [credit.issueDate]);
      }
      this.supplierCreditMap.set(credit.id, credit);
      // The credit note is the credit's document: a To-review one is filed by it; one already on an expense keeps it.
      // MUT-1826: applied in part, it stays in To review (a filed one stays filed) until the rest is applied or kept.
      Object.assign(receipt, { supplierCreditId: credit.id, ...(leavesReview(credit.amountMinor, input.apply?.amountMinor ?? null) ? { filingStatus: 'FILED' } : {}), version: receipt.version + 1 });
      if (input.apply) this.writeCreditApplication(credit, input.apply.target, input.apply.amountMinor, input.createdByUserId, at);
      const view = this.supplierCreditView(credit);
      await this.appendAudit(audit(view));
      return { kind: 'created', view };
    },
    getById: async (organizationId, id) => {
      const c = this.supplierCreditMap.get(id);
      return c && c.organizationId === organizationId ? this.supplierCreditView(c) : null;
    },
    findByReceipt: async (organizationId, receiptId) => {
      const r = this.expReceipts.get(receiptId);
      const c = r && r.organizationId === organizationId && r.supplierCreditId ? this.supplierCreditMap.get(r.supplierCreditId) : undefined;
      return c ? this.supplierCreditView(c) : null;
    },
    list: async (organizationId, filter, page) => {
      const newestFirst = (a: { issueDate: string; id: string }, b: { issueDate: string; id: string }) => (a.issueDate !== b.issueDate ? (a.issueDate < b.issueDate ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
      const rows = [...this.supplierCreditMap.values()]
        .filter((c) => c.organizationId === organizationId && (!filter.vendorId || c.vendorId === filter.vendorId) && (!filter.status || c.status === filter.status) && (!filter.currency || c.currency === filter.currency))
        .filter((c) => !page.cursor || newestFirst(c, page.cursor) > 0)
        .sort(newestFirst)
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((c) => this.supplierCreditView(c));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { issueDate: last.credit.issueDate, id: last.credit.id } : null };
    },
    apply: async (organizationId, creditId, expectedVersion, target, amountMinor, userId, at, audit) => {
      const credit = this.supplierCreditMap.get(creditId);
      if (!credit || credit.organizationId !== organizationId) return { kind: 'not_found' };
      if (expectedVersion !== null && credit.version !== expectedVersion) return { kind: 'stale', version: credit.version };
      const check = validateApplication(credit, this.creditTarget(organizationId, target), amountMinor);
      if (!check.ok) return { kind: 'refused', reason: check.reason, ...(check.leftMinor !== undefined ? { leftMinor: check.leftMinor } : {}) };
      // A credit on an expense lowers spend on the credit's date (MUT-1810): that month must be open. A bill's never does.
      if (target.kind === 'expense') this.assertOpenMonths(organizationId, [credit.issueDate]);
      const application = this.writeCreditApplication(credit, target, amountMinor, userId, at);
      // MUT-1826: the last of it applied files the credit note that was waiting in To review.
      if (credit.status === 'APPLIED') this.fileCreditReceipt(credit.id);
      const view = this.supplierCreditView(credit);
      await this.appendAudit(audit(view, { ...application }));
      return { kind: 'applied', view, application: { ...application } };
    },
    keep: async (organizationId, creditId, _at, audit) => {
      const credit = this.supplierCreditMap.get(creditId);
      if (!credit || credit.organizationId !== organizationId) return null;
      this.fileCreditReceipt(credit.id);
      const view = this.supplierCreditView(credit);
      await this.appendAudit(audit(view));
      return view;
    },
    reverseApplication: async (organizationId, creditId, applicationId, userId, at, audit) => {
      const credit = this.supplierCreditMap.get(creditId);
      const a = this.supplierCreditAppMap.get(applicationId);
      if (!credit || credit.organizationId !== organizationId || !a || a.creditId !== creditId) return { kind: 'not_found' };
      if (a.reversedAt) return { kind: 'already_reversed', view: this.supplierCreditView(credit), application: { ...a } };
      if (a.expenseId) this.assertOpenMonths(organizationId, [a.appliedOn]);
      Object.assign(a, { reversedAt: at, reversedByUserId: userId });
      const applied = credit.appliedMinor - a.amountMinor;
      Object.assign(credit, { appliedMinor: applied, status: creditStatusFor({ amountMinor: credit.amountMinor, appliedMinor: applied }), version: credit.version + 1, updatedAt: at });
      if (a.billId) {
        const bill = this.billMap.get(a.billId)!;
        const credited = bill.creditedMinor - a.amountMinor;
        Object.assign(bill, { creditedMinor: credited, status: billStatusFor({ ...bill, creditedMinor: credited }), version: bill.version + 1, updatedAt: at });
        assertBillColumns(bill);
      }
      const view = this.supplierCreditView(credit);
      await this.appendAudit(audit(view, { ...a }));
      return { kind: 'reversed', view, application: { ...a } };
    },
    ofBill: async (organizationId, billId) => this.creditsOn(organizationId, (a) => a.billId === billId),
    ofExpense: async (organizationId, expenseId) => this.creditsOn(organizationId, (a) => a.expenseId === expenseId),
    leftForVendor: async (organizationId, vendorId) => {
      const left = new Map<string, bigint>();
      for (const c of this.supplierCreditMap.values()) if (c.organizationId === organizationId && c.vendorId === vendorId && c.status === 'OPEN') left.set(c.currency, (left.get(c.currency) ?? 0n) + creditLeft(c));
      return [...left].sort(([a], [b]) => (a < b ? -1 : 1)).map(([currency, amountMinor]) => ({ currency, amountMinor }));
    },
    candidates: async (organizationId, query) => {
      const bills = [...this.billMap.values()].filter((b) => b.organizationId === organizationId && !b.deletedAt && b.status === 'OPEN' && b.currency === query.currency).sort(compareBillOrder).map((b) => ({ ...b }));
      const expenses = [...this.exps.values()]
        .filter((e) => e.organizationId === organizationId && !e.deletedAt && e.currency === query.currency && (e.approval ?? 'APPROVED') === 'APPROVED' && e.occurredOn >= query.from && e.occurredOn <= query.to)
        .filter((e) => (query.vendorId && e.vendorId === query.vendorId) || (query.vendor !== null && sameVendorName(e.vendor, query.vendor)))
        .map((e) => ({
          expense: { ...e },
          creditedMinor: this.expenseCredited(e.id),
          documentNumbers: [...this.expReceipts.values()].filter((r) => r.expenseId === e.id && !r.deletedAt).flatMap((r) => (r.suggested?.documentNumber?.value ? [r.suggested.documentNumber.value] : [])),
        }));
      return { bills, expenses };
    },
    expenseCreditsBetween: async (organizationId, from, to) =>
      [...this.supplierCreditAppMap.values()]
        .filter((a) => a.organizationId === organizationId && a.expenseId && !a.reversedAt && a.appliedOn >= from && a.appliedOn <= to)
        .flatMap((a) => {
          const e = this.exps.get(a.expenseId!);
          const c = this.supplierCreditMap.get(a.creditId)!;
          return e && !e.deletedAt && (e.approval ?? 'APPROVED') === 'APPROVED' ? [{ applicationId: a.id, expenseId: e.id, currency: c.currency, amountMinor: a.amountMinor, appliedOn: a.appliedOn, categoryId: e.categoryId, vendorId: e.vendorId, vendor: e.vendor, customerId: e.customerId, projectId: e.projectId }] : [];
        })
        .sort((x, y) => (x.appliedOn !== y.appliedOn ? (x.appliedOn < y.appliedOn ? -1 : 1) : x.applicationId < y.applicationId ? -1 : 1)),
  };

  private creditsOn(organizationId: string, on: (a: SupplierCreditApplicationRecord) => boolean): SupplierCreditOnTarget[] {
    return [...this.supplierCreditAppMap.values()]
      .filter((a) => a.organizationId === organizationId && !a.reversedAt && on(a))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((a) => ({ application: { ...a }, credit: { ...this.supplierCreditMap.get(a.creditId)! }, receiptId: [...this.expReceipts.values()].find((r) => r.supplierCreditId === a.creditId)?.id ?? null }));
  }

  /** MUT-312 (close/period.ts): throws PeriodClosed when a date falls in the organization's closed months. */
  private assertOpenMonths(organizationId: string, dates: ReadonlyArray<string | null | undefined>): void {
    assertOpenPeriod(this.orgs.get(organizationId)?.closedThroughMonth ?? null, dates);
  }

  readonly expenses: ExpenseRepository = {
    create: async (input: CreateExpenseInput, at, options) => {
      assertChequeExpense(input, options?.cheque);
      // MUT-2089: never an empty expense, whatever path writes it (a statement's money back may be negative).
      assertExpenseRowWritable(input, { allowNegative: input.captureSource === STATEMENT_CAPTURE_SOURCE });
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('expenses.organizationId');
      // The Postgres foreign key (MUT-182 R17: a type change can delete a category between a route's check and this insert).
      if (input.categoryId !== null && !this.expCats.has(input.categoryId)) throw new ForeignKeyViolation('expenses_categoryId_fkey');
      // Like Postgres' foreign key: existence only. The routes resolve or check the vendor inside the profile.
      if (input.vendorId && !this.vendorMap.has(input.vendorId)) throw new ForeignKeyViolation('expenses_vendorId_fkey');
      if (input.paymentAccountId && !this.paymentAccountMap.has(input.paymentAccountId)) throw new ForeignKeyViolation('expenses_paymentAccountId_fkey');
      // MUT-312 (§9.2): Postgres checks it under the org row's FOR SHARE; here nothing interleaves.
      this.assertOpenMonths(input.organizationId, [input.occurredOn]);
      // MUT-1468: `paidWith` only when answered, so a device's records keep their shape (absent reads not answered);
      // MUT-1472: `paymentAccountId` likewise.
      const { paidWith, paymentAccountId, ...fields } = input;
      const record: ExpenseRecord = { id: randomUUID(), ...fields, ...(paidWith ? { paidWith } : {}), ...(paymentAccountId ? { paymentAccountId } : {}), vendorId: input.vendorId ?? null, allocationNumber: input.allocationNumber ?? null, occurredTime: input.occurredTime ?? null, version: 1, createdAt: at, updatedAt: at, deletedAt: null };
      assertExpenseVatColumns(record);
      assertRejectionReasonColumn(record);
      assertAllocationNumberColumn(record.allocationNumber);
      this.exps.set(record.id, record);
      // MUT-2409: both rows or neither, as Postgres' transaction.
      if (options?.cheque) {
        try {
          this.insertCheque({ organizationId: record.organizationId, direction: 'ISSUED', owner: { expenseId: record.id }, amountMinor: record.amountMinor, currency: record.currency, createdByUserId: record.createdByUserId }, options.cheque, at);
        } catch (err) {
          this.exps.delete(record.id);
          throw err;
        }
      }
      return { ...record };
    },
    getById: async (organizationId, id, options) => {
      const e = this.exps.get(id);
      return e && e.organizationId === organizationId && !e.deletedAt && (!options?.withReceipt || this.hasReadyReceipt(e.id)) && ownsRow(e, options) ? { ...e } : null;
    },
    needsReceipt: async (organizationId, page, filter) => {
      const key = (month: string, occurredOn: string, id: string) => [month, occurredOn, id] as const;
      const before = (a: readonly string[], b: readonly string[]) => (a[0] !== b[0] ? a[0]! < b[0]! : a[1] !== b[1] ? a[1]! < b[1]! : a[2]! < b[2]!);
      const c = page.cursor;
      const rows = this.needsReceiptRows(organizationId, filter)
        .map((e) => ({ expense: e, statementMonth: this.needsReceiptMonthOf(e) }))
        .filter((x) => !c || before(key(x.statementMonth, x.expense.occurredOn, x.expense.id), key(c.statementMonth, c.occurredOn, c.id)))
        .sort((a, b) => (before(key(a.statementMonth, a.expense.occurredOn, a.expense.id), key(b.statementMonth, b.expense.occurredOn, b.expense.id)) ? 1 : -1))
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((x) => ({ expense: { ...x.expense }, statementMonth: x.statementMonth }));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { statementMonth: last.statementMonth, occurredOn: last.expense.occurredOn, id: last.expense.id } : null };
    },
    needsReceiptCounts: async (organizationId) => tallyByCurrency(this.needsReceiptRows(organizationId)),
    needsReceiptIds: async (organizationId, filter) =>
      this.needsReceiptRows(organizationId, filter)
        .sort((a, b) => (a.occurredOn !== b.occurredOn ? (a.occurredOn < b.occurredOn ? 1 : -1) : a.id < b.id ? 1 : -1))
        .map((e) => e.id),
    needsReceiptTotals: async (organizationIds) => {
      const out = new Map<string, number>();
      for (const organizationId of organizationIds) {
        const n = this.needsReceiptRows(organizationId).length;
        if (n > 0) out.set(organizationId, n);
      }
      return out;
    },
    needsReceiptByMonth: async (organizationId, range) => tallyMonths(this.needsReceiptRows(organizationId, range).map((e) => e.occurredOn)),
    waiveNeedsReceiptMonth: async (organizationId, month, at) => {
      const rows = this.needsReceiptRows(organizationId).filter((e) => this.needsReceiptMonthOf(e) === month);
      for (const e of rows) Object.assign(e, { receiptWaived: true, version: e.version + 1, updatedAt: at });
      return rows.map((e) => e.id).sort();
    },
    waiveReceipts: async (organizationId, ids, at) => {
      const wanted = [...new Set(ids)];
      const live = (id: string) => {
        const e = this.exps.get(id);
        return e && e.organizationId === organizationId && !e.deletedAt ? e : null;
      };
      const unknown = wanted.find((id) => !live(id));
      if (unknown) return { kind: 'not_found', id: unknown };
      const open = wanted.map((id) => live(id)!).filter((e) => !e.receiptWaived);
      const listed = new Set(this.needsReceiptRows(organizationId).map((e) => e.id));
      const unlisted = open.find((e) => !listed.has(e.id));
      if (unlisted) return { kind: 'not_listed', id: unlisted.id };
      for (const e of open) Object.assign(e, { receiptWaived: true, version: e.version + 1, updatedAt: at });
      return { kind: 'done', ids: open.map((e) => e.id).sort() };
    },
    unwaiveReceipts: async (organizationId, ids, at) => {
      const changed: string[] = [];
      for (const id of new Set(ids)) {
        const e = this.exps.get(id);
        if (!e || e.organizationId !== organizationId || e.deletedAt || !e.receiptWaived) continue;
        Object.assign(e, { receiptWaived: false, version: e.version + 1, updatedAt: at });
        changed.push(id);
      }
      return changed.sort();
    },
    withoutReceiptSummaries: async (organizationIds, filter) => {
      const groups = new Map<string, WithoutReceiptGroup>();
      for (const organizationId of organizationIds) {
        for (const e of this.withoutReceiptRows(organizationId, filter)) {
          const k = `${organizationId}|${e.currency}|${e.categoryId ?? ''}`;
          const g = groups.get(k) ?? { organizationId, currency: e.currency, categoryId: e.categoryId, totalMinor: 0n, count: 0 };
          groups.set(k, { ...g, totalMinor: g.totalMinor + e.amountMinor, count: g.count + 1 });
        }
      }
      return withoutReceiptSummariesOf([...groups.values()]);
    },
    withoutReceiptItems: async (organizationId, page, filter) => {
      const c = page.cursor;
      const rows = this.withoutReceiptRows(organizationId, filter)
        .filter((e) => !c || e.occurredOn < c.occurredOn || (e.occurredOn === c.occurredOn && e.id < c.id))
        .sort((a, b) => (a.occurredOn !== b.occurredOn ? (a.occurredOn < b.occurredOn ? 1 : -1) : a.id < b.id ? 1 : -1))
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((e) => ({ ...e }));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { occurredOn: last.occurredOn, id: last.id } : null };
    },
    setReceiptWaived: async (organizationId, id, waived, at) => {
      const e = this.exps.get(id);
      if (!e || e.organizationId !== organizationId || e.deletedAt) return null;
      if ((e.receiptWaived ?? false) === waived) return { record: { ...e }, changed: false };
      Object.assign(e, { receiptWaived: waived, version: e.version + 1, updatedAt: at });
      return { record: { ...e }, changed: true };
    },
    list: async (organizationId, filter: ExpenseFilter, page) => {
      const rows = [...this.exps.values()]
        .filter((e) => e.organizationId === organizationId && !e.deletedAt && matchesExpense(e, filter) && this.inExpenseSearch(e, filter) && this.inGroupFilter(e, filter.group) && this.inReceiptFilter(e, filter) && (!page.cursor || isBeforeExpenseCursor(e, page.cursor)))
        .sort(newestFirst)
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((e) => ({ ...e }));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { occurredOn: last.occurredOn, id: last.id } : null };
    },
    update: async (organizationId, id, expectedVersion, patch: UpdateExpensePatch, at, own, options) => {
      assertExpensePatchWritable(patch);
      const e = this.exps.get(id);
      if (!e || e.organizationId !== organizationId || e.deletedAt || !ownsRow(e, own)) return { kind: 'not_found' };
      // MUT-312 (§9.2): the old date and the new one (Postgres checks before its version check too).
      this.assertOpenMonths(organizationId, [e.occurredOn, patch.occurredOn]);
      if (e.version !== expectedVersion) return { kind: 'stale', record: { ...e } };
      if (patch.categoryId && !this.expCats.has(patch.categoryId)) throw new ForeignKeyViolation('expenses_categoryId_fkey');
      if (patch.vendorId && !this.vendorMap.has(patch.vendorId)) throw new ForeignKeyViolation('expenses_vendorId_fkey');
      if (patch.paymentAccountId && !this.paymentAccountMap.has(patch.paymentAccountId)) throw new ForeignKeyViolation('expenses_paymentAccountId_fkey');
      assertExpenseVatColumns({ ...e, ...definedOnly(patch) });
      assertRejectionReasonColumn({ ...e, ...definedOnly(patch) });
      if (patch.allocationNumber !== undefined) assertAllocationNumberColumn(patch.allocationNumber);
      // MUT-881: the audit rows are built before the write, so a throw leaves nothing behind (as Postgres's rollback).
      // MUT-574 phase 2 (ADR-629): an edit of the number or a compared field drops the stored check.
      const next: ExpenseRecord = { ...e, ...definedOnly(patch), ...(clearsAllocationCheck(patch) ? allocationCheckColumns(null) : {}), version: e.version + 1, updatedAt: at };
      const audit = options?.auditFor?.({ ...next }) ?? [];
      Object.assign(e, next);
      this.pushEvents(audit, at);
      return { kind: 'updated', record: { ...e } };
    },
    recordAllocationCheck: async (organizationId, id, check) => {
      const e = this.exps.get(id);
      if (!e || e.organizationId !== organizationId || e.deletedAt) return null;
      Object.assign(e, allocationCheckColumns(check));
      return { ...e };
    },
    setPaidWith: async (organizationId, id, expectedVersion, paidWith, at, own, paymentAccountId) => {
      const e = this.exps.get(id);
      if (!e || e.organizationId !== organizationId || e.deletedAt || !ownsRow(e, own)) return { kind: 'not_found' };
      if (e.version !== expectedVersion) return { kind: 'stale', record: { ...e } };
      if (paymentAccountId && !this.paymentAccountMap.has(paymentAccountId)) throw new ForeignKeyViolation('expenses_paymentAccountId_fkey');
      Object.assign(e, { paidWith, ...(paymentAccountId !== undefined ? { paymentAccountId } : {}), version: e.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...e } };
    },
    lastPaymentForVendor: async (organizationId, vendorId, own) => {
      const last = [...this.exps.values()]
        .filter((e) => e.organizationId === organizationId && e.vendorId === vendorId && !e.deletedAt && e.paidWith && ownsRow(e, own))
        .sort((a, b) => (a.occurredOn !== b.occurredOn ? (a.occurredOn < b.occurredOn ? 1 : -1) : b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1)))[0];
      return last ? { paidWith: last.paidWith ?? null, paymentAccountId: last.paymentAccountId ?? null } : null;
    },
    softDelete: async (organizationId, id, at, receipts, own) => {
      const e = this.exps.get(id);
      if (!e || e.organizationId !== organizationId || !ownsRow(e, own)) return null;
      if (e.deletedAt) return { record: { ...e }, changed: false, removedReceipts: [] };
      this.assertOpenMonths(organizationId, [e.occurredOn]);
      e.deletedAt = at;
      // MUT-255: READY receipts go back to the library ('unlink'); everything left goes with the expense.
      const removedReceipts: ExpenseReceiptRecord[] = [];
      for (const r of this.expReceipts.values()) {
        if (r.organizationId !== organizationId || r.expenseId !== id || r.deletedAt) continue;
        if (receipts === 'unlink' && r.status === 'READY') {
          r.expenseId = null;
          Object.assign(r, backToReview(r));
          r.version += 1;
        } else {
          r.deletedAt = at;
          removedReceipts.push({ ...r });
        }
      }
      return { record: { ...e }, changed: true, removedReceipts };
    },
    moveToProfile: async (params) => {
      // No await between the checks and the writes: the memory store's stand-in for the expense and receipt locks.
      const e = this.exps.get(params.expenseId);
      if (!e || e.organizationId !== params.organizationId || e.deletedAt) return { kind: 'not_found' };
      // MUT-312: out of a closed month here, or into one there, is refused.
      this.assertOpenMonths(params.organizationId, [e.occurredOn]);
      this.assertOpenMonths(params.targetOrganizationId, [e.occurredOn]);
      if (e.version !== params.expectedVersion) return { kind: 'stale', currentVersion: e.version };
      const live = [...this.expReceipts.values()].filter((r) => r.organizationId === params.organizationId && r.expenseId === e.id && !r.deletedAt);
      const abandoned = live.filter((r) => r.status === 'PENDING_UPLOAD' && r.createdAt < params.abandonedBefore);
      const onExpense = live.filter((r) => !abandoned.includes(r));
      if (onExpense.some((r) => r.status !== 'READY')) return { kind: 'receipt_not_ready' };
      const wanted = Object.keys(params.receiptKeys).sort();
      if (onExpense.length !== wanted.length || onExpense.map((r) => r.id).sort().some((id, i) => id !== wanted[i])) return { kind: 'receipts_changed', currentVersion: e.version };
      if (params.patch.categoryId && !this.expCats.has(params.patch.categoryId)) throw new ForeignKeyViolation('expenses_categoryId_fkey');
      if (params.patch.vendorId && !this.vendorMap.has(params.patch.vendorId)) throw new ForeignKeyViolation('expenses_vendorId_fkey');
      assertExpenseVatColumns({ ...e, ...definedOnly(params.patch) });
      Object.assign(e, definedOnly(params.patch), allocationCheckColumns(null), { organizationId: params.targetOrganizationId, updatedAt: params.at });
      e.version += 1;
      const previousStorageKeys: string[] = [];
      for (const r of onExpense) {
        previousStorageKeys.push(r.storageKey);
        r.organizationId = params.targetOrganizationId;
        r.storageKey = params.receiptKeys[r.id]!;
        Object.assign(r, rescanFields(r), thumbnailFields(r));
        if (r.approved) r.approved = { ...r.approved, categoryId: params.approvedCategoryId };
        r.version += 1;
      }
      for (const r of abandoned) Object.assign(r, { deletedAt: params.at, version: r.version + 1 });
      for (const [key, mark] of this.groupMarks) if (mark.expenseId === e.id) this.groupMarks.delete(key);
      for (const event of params.audit) await this.audit.append(event);
      const abandonedStorageKeys = abandoned.map((r) => r.storageKey).filter((k) => k !== '');
      return { kind: 'moved', expense: { ...e }, receipts: onExpense.map((r) => ({ ...r })), previousStorageKeys, abandonedStorageKeys };
    },
    totalsByCurrency: async (organizationId, filter: ExpenseFilter) => {
      const totals = new Map<string, ExpenseCurrencyTotal>();
      for (const e of this.exps.values()) {
        if (e.organizationId !== organizationId || e.deletedAt || !matchesExpense(e, filter) || !this.inExpenseSearch(e, filter) || !this.inGroupFilter(e, filter.group) || !this.inReceiptFilter(e, filter)) continue;
        const t = totals.get(e.currency) ?? { currency: e.currency, totalMinor: 0n, count: 0 };
        totals.set(e.currency, { ...t, totalMinor: t.totalMinor + e.amountMinor, count: t.count + 1 });
      }
      return [...totals.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
    },
    spentByVendor: async (organizationId, filter: ExpenseFilter) => {
      const totals = new Map<string, { vendorId: string; currency: string; totalMinor: bigint; count: number }>();
      for (const e of this.exps.values()) {
        if (e.organizationId !== organizationId || e.deletedAt || !e.vendorId || !matchesExpense(e, { ...filter, approval: 'APPROVED' }) || !this.inReceiptFilter(e, filter)) continue;
        const key = `${e.vendorId}:${e.currency}`;
        const t = totals.get(key) ?? { vendorId: e.vendorId, currency: e.currency, totalMinor: 0n, count: 0 };
        totals.set(key, { ...t, totalMinor: t.totalMinor + e.amountMinor, count: t.count + 1 });
      }
      return [...totals.values()];
    },
    supplierSummaries: async (organizationId, filter: ExpenseFilter, page) => {
      const groups = new Map<string, { count: number; last: string }>();
      for (const e of this.exps.values()) {
        if (e.organizationId !== organizationId || e.deletedAt || !e.vendorId || !matchesExpense(e, filter) || !this.inReceiptFilter(e, filter)) continue;
        const g = groups.get(e.vendorId);
        groups.set(e.vendorId, { count: (g?.count ?? 0) + 1, last: g && g.last > e.occurredOn ? g.last : e.occurredOn });
      }
      const summaries: SupplierSummary[] = [];
      for (const [vendorId, g] of groups) {
        const vendor = this.vendorMap.get(vendorId);
        if (!vendor) continue;
        if (page.nameKey && ![...this.vendorNames.values()].some((n) => n.vendorId === vendorId && n.nameKey.includes(page.nameKey!))) continue;
        summaries.push({ vendorId, name: vendor.canonicalName, expenseCount: g.count, lastOccurredOn: g.last });
      }
      // Newest last date first, ties by vendor id descending (Postgres compares the uuid text the same way).
      summaries.sort((a, b) => (a.lastOccurredOn === b.lastOccurredOn ? (a.vendorId < b.vendorId ? 1 : -1) : a.lastOccurredOn < b.lastOccurredOn ? 1 : -1));
      const c = page.cursor;
      const after = c ? summaries.filter((s) => s.lastOccurredOn < c.lastOccurredOn || (s.lastOccurredOn === c.lastOccurredOn && s.vendorId < c.vendorId)) : summaries;
      const items = after.slice(0, page.limit);
      const last = items[items.length - 1];
      return { items, nextCursor: after.length > page.limit && last ? { lastOccurredOn: last.lastOccurredOn, vendorId: last.vendorId } : null };
    },
    countsByCategory: async (organizationId, filter: ExpenseFilter) => {
      const counts: Record<string, number> = {};
      for (const e of this.exps.values()) {
        if (e.organizationId !== organizationId || e.deletedAt || e.categoryId === null || !matchesExpense(e, filter) || !this.inExpenseSearch(e, filter) || !this.inGroupFilter(e, filter.group) || !this.inReceiptFilter(e, filter)) continue;
        counts[e.categoryId] = (counts[e.categoryId] ?? 0) + 1;
      }
      return counts;
    },
    vendorChargesBy: async ({ userId, profileIds, since, limit }) =>
      [...this.exps.values()]
        .filter((e) => profileIds.includes(e.organizationId) && e.createdByUserId === userId && !e.deletedAt && e.occurredOn >= since)
        .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((e) => {
          const account = e.paymentAccountId ? this.paymentAccountMap.get(e.paymentAccountId) : undefined;
          return {
            profileId: e.organizationId, vendor: e.vendor, canonicalName: (e.vendorId ? this.vendorMap.get(e.vendorId)?.canonicalName : null) ?? null, occurredOn: e.occurredOn,
            amountMinor: e.amountMinor, currency: e.currency, categoryId: e.categoryId, cardTail: account?.kind === 'CARD' ? account.tail : null,
          };
        }),
    vendorFilingsBy: async ({ userId, profileIds, vendorKeys, since }) => {
      const profiles = new Set(profileIds);
      const wanted = new Set(vendorKeys);
      const pairs = new Map<string, VendorFiling>();
      for (const e of this.exps.values()) {
        if (e.deletedAt || e.createdByUserId !== userId || !profiles.has(e.organizationId) || e.vendorId === null || e.occurredOn < since) continue;
        for (const n of this.vendorNames.values()) {
          if (n.vendorId === e.vendorId && wanted.has(n.nameKey)) pairs.set(`${e.organizationId}:${n.nameKey}`, { profileId: e.organizationId, vendorKey: n.nameKey });
        }
      }
      return [...pairs.values()];
    },
  };

  /** MUT-267: the group filter through the one membership rule (groups.ts), as Postgres applies it in expenseWhere. */
  private inGroupFilter(e: ExpenseRecord, group: ExpenseGroupFilter | undefined): boolean {
    if (!group) return true;
    const mode = this.groupMarks.get(`${group.groupId}:${e.id}`)?.mode ?? null;
    const range = { startOn: group.startOn, endOn: group.windowEnd };
    if (group.membership === 'excluded') return mode === 'excluded' && isGroupMember(e, range, null);
    return isGroupMember(e, range, mode);
  }

  // ---- MUT-267: expense groups ----------------------------------------------

  readonly expenseGroups: ExpenseGroupRepository = {
    create: async (input: CreateExpenseGroupInput, at, maxLive) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('expense_groups.organizationId');
      // No await between the count and the insert, so concurrent creates serialize here as the Postgres org lock makes them.
      if (maxLive !== undefined && [...this.expGroups.values()].filter((g) => g.organizationId === input.organizationId && !g.deletedAt).length >= maxLive) throw new InsufficientCapacity(input.organizationId);
      const record: ExpenseGroupRecord = { id: randomUUID(), ...input, version: 1, createdAt: at, updatedAt: at, deletedAt: null };
      this.expGroups.set(record.id, record);
      return { ...record };
    },
    getById: async (organizationId, id) => {
      const g = this.expGroups.get(id);
      return g && g.organizationId === organizationId && !g.deletedAt ? { ...g } : null;
    },
    list: async (organizationId) =>
      [...this.expGroups.values()]
        .filter((g) => g.organizationId === organizationId && !g.deletedAt)
        .sort((a, b) => (a.startOn !== b.startOn ? (a.startOn < b.startOn ? 1 : -1) : a.id < b.id ? 1 : -1))
        .map((g) => ({ ...g })),
    update: async (organizationId, id, expectedVersion, patch: UpdateExpenseGroupPatch, at) => {
      const g = this.expGroups.get(id);
      if (!g || g.organizationId !== organizationId || g.deletedAt) return { kind: 'not_found' };
      if (g.version !== expectedVersion) return { kind: 'stale', record: { ...g } };
      Object.assign(g, definedOnly(patch));
      g.version += 1;
      g.updatedAt = at;
      return { kind: 'updated', record: { ...g } };
    },
    softDelete: async (organizationId, id, at) => {
      const g = this.expGroups.get(id);
      if (!g || g.organizationId !== organizationId) return null;
      const changed = !g.deletedAt;
      if (changed) g.deletedAt = at;
      return { record: { ...g }, changed };
    },
    setOverride: async (organizationId, groupId, expenseId, mode, at) => {
      if (!this.expGroups.has(groupId)) throw new ForeignKeyViolation('expense_group_overrides_groupId_fkey');
      if (!this.exps.has(expenseId)) throw new ForeignKeyViolation('expense_group_overrides_expenseId_fkey');
      const key = `${groupId}:${expenseId}`;
      const existing = this.groupMarks.get(key);
      if (existing?.mode === mode) return { record: { ...existing }, changed: false };
      const record: ExpenseGroupOverrideRecord = { groupId, expenseId, organizationId, mode, createdAt: existing?.createdAt ?? at, updatedAt: at };
      this.groupMarks.set(key, record);
      return { record: { ...record }, changed: true };
    },
    clearOverride: async (organizationId, groupId, expenseId) => {
      const key = `${groupId}:${expenseId}`;
      if (this.groupMarks.get(key)?.organizationId !== organizationId) return false;
      return this.groupMarks.delete(key);
    },
    overridesForExpense: async (organizationId, expenseId) =>
      [...this.groupMarks.values()].filter((m) => m.expenseId === expenseId && m.organizationId === organizationId).map((m) => ({ ...m })),
  };

  // ---- MUT-161: conversions; MUT-194: versioned update and soft delete ------

  readonly conversions: ConversionRepository = {
    create: async (input: CreateConversionInput, at) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('conversions.organizationId');
      const record: ConversionRecord = { id: randomUUID(), ...input, version: 1, createdAt: at, updatedAt: at, deletedAt: null };
      this.convs.set(record.id, record);
      return { ...record };
    },
    getById: async (organizationId, id) => {
      const c = this.convs.get(id);
      return c && c.organizationId === organizationId && !c.deletedAt ? { ...c } : null;
    },
    list: async (organizationId, filter: ConversionFilter, page) => {
      const rows = [...this.convs.values()]
        .filter((c) => c.organizationId === organizationId && !c.deletedAt && matchesConversion(c, filter) && (!page.cursor || isBeforeConversionCursor(c, page.cursor)))
        .sort(newestConversionFirst)
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((c) => ({ ...c }));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { occurredOn: last.occurredOn, id: last.id } : null };
    },
    update: async (organizationId, id, expectedVersion, patch: UpdateConversionPatch, at, options) => {
      const c = this.convs.get(id);
      if (!c || c.organizationId !== organizationId || c.deletedAt) return { kind: 'not_found' };
      if (c.version !== expectedVersion) return { kind: 'stale', record: { ...c } };
      // MUT-881: the audit rows are built before the write, so a throw leaves nothing behind.
      const next: ConversionRecord = { ...c, ...definedOnly(patch), version: c.version + 1, updatedAt: at };
      const audit = options?.auditFor?.({ ...next }) ?? [];
      Object.assign(c, next);
      this.pushEvents(audit, at);
      return { kind: 'updated', record: { ...c } };
    },
    softDelete: async (organizationId, id, at) => {
      const c = this.convs.get(id);
      if (!c || c.organizationId !== organizationId) return null;
      const changed = !c.deletedAt;
      if (changed) c.deletedAt = at;
      return { record: { ...c }, changed };
    },
  };

  readonly expenseCategories: ExpenseCategoryRepository = {
    create: async (organizationId, input: ExpenseCategoryInput, at) => {
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('expense_categories.organizationId');
      if (this.categoryNamed(organizationId, input.name) || this.presetTwin(organizationId, input.name, null)) throw new UniqueViolation('expense_categories.name');
      return this.newCategory(organizationId, input, at);
    },
    getById: async (organizationId, id) => {
      const c = this.expCats.get(id);
      return c && c.organizationId === organizationId ? { ...c } : null;
    },
    list: async (organizationId, options) =>
      [...this.expCats.values()]
        .filter((c) => c.organizationId === organizationId && (options.includeArchived || !c.archivedAt))
        .sort(compareByCreatedAtThenId)
        .map((c) => ({ ...c })),
    seed: async (organizationId, preset, at) => {
      if ([...this.expCats.values()].some((c) => c.organizationId === organizationId)) return false;
      this.insertPreset(organizationId, preset, at);
      return true;
    },
    update: async (organizationId, id, expectedVersion, patch: UpdateExpenseCategoryPatch, at) => {
      const c = this.expCats.get(id);
      if (!c || c.organizationId !== organizationId) return { kind: 'not_found' };
      if (c.version !== expectedVersion) return { kind: 'stale', record: { ...c } };
      if (patch.name !== undefined) {
        const taken = this.categoryNamed(organizationId, patch.name);
        if ((taken && taken.id !== id) || this.presetTwin(organizationId, patch.name, c)) throw new UniqueViolation('expense_categories.name');
        c.name = patch.name;
      }
      if (patch.color !== undefined) c.color = patch.color;
      if (patch.archived !== undefined) c.archivedAt = patch.archived ? (c.archivedAt ?? at) : null;
      c.version += 1;
      c.updatedAt = at;
      return { kind: 'updated', record: { ...c } };
    },
    applyChanges: async (organizationId, changes, at) => {
      const result: ExpenseCategoryChangesResult = { added: [], restored: [], archived: [] };
      const restoreIds = new Set(changes.restore);
      for (const input of changes.add) {
        const key = presetKeyForName(input.name);
        const twins = [...this.expCats.values()].filter((c) => c.organizationId === organizationId && (key === null ? categoryNameKey(c.name) === categoryNameKey(input.name) : presetKeyForName(c.name) === key));
        if (twins.length > 0) {
          if (twins.every((c) => c.archivedAt !== null)) restoreIds.add(twins.sort(compareByCreatedAtThenId)[0]!.id);
          continue;
        }
        result.added.push(this.newCategory(organizationId, input, at));
      }
      const flip = (ids: Iterable<string>, archive: boolean) =>
        [...new Set(ids)]
          .map((id) => this.expCats.get(id))
          .filter((c): c is ExpenseCategoryRecord => !!c && c.organizationId === organizationId && (c.archivedAt === null) === archive)
          .sort(compareByCreatedAtThenId)
          .map((c) => {
            Object.assign(c, { archivedAt: archive ? at : null, version: c.version + 1, updatedAt: at });
            return { ...c };
          });
      result.restored = flip(restoreIds, false);
      result.archived = flip(changes.archive.filter((id) => !restoreIds.has(id)), true);
      const org = this.orgs.get(organizationId);
      if (changes.reviewedAt && org) org.categoriesReviewedAt = changes.reviewedAt;
      return result;
    },
  };

  private newCategory(organizationId: string, input: ExpenseCategoryInput, at: Date): ExpenseCategoryRecord {
    const record: ExpenseCategoryRecord = { id: randomUUID(), organizationId, name: input.name, color: input.color, archivedAt: null, groupKey: input.groupKey ?? null, version: 1, createdAt: at, updatedAt: at };
    this.expCats.set(record.id, record);
    return { ...record };
  }

  /**
   * MUT-1472 (ADR-482): payment accounts. Mirrors the Postgres indexes: one live (kind, bankCode, tail) per profile
   * (UniqueViolation), one live default per kind (an earlier default is cleared in the same write).
   */
  readonly paymentAccounts: PaymentAccountRepository = {
    create: async (input: CreatePaymentAccountInput, at) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('payment_accounts.organizationId');
      if (this.liveAccountTwin(input.organizationId, input.kind, input.bankCode, input.tail, null)) throw new UniqueViolation('payment_accounts.tail');
      const { transfer, onDocuments = false, ...fields } = input;
      const details = { ...NO_TRANSFER_DETAILS, ...transfer };
      this.assertTransferChecks(fields.kind, details, onDocuments, null, fields.tail);
      if (fields.issuer && fields.kind !== 'CARD') throw new StateConflict('payment_accounts', 'issuer belongs to a card');
      if (input.isDefault) this.clearAccountDefault(input.organizationId, input.kind, at);
      if (onDocuments) this.clearPrintedAccount(input.organizationId, null, at);
      const record: PaymentAccountRecord = { id: randomUUID(), ...fields, issuer: fields.issuer ?? null, statementDay: null, ...details, onDocuments, archivedAt: null, version: 1, createdAt: at, updatedAt: at };
      this.paymentAccountMap.set(record.id, record);
      return { ...record };
    },
    getById: async (organizationId, id) => {
      const a = this.paymentAccountMap.get(id);
      return a && a.organizationId === organizationId ? { ...a } : null;
    },
    list: async (organizationId, options) =>
      [...this.paymentAccountMap.values()]
        .filter((a) => a.organizationId === organizationId && (options.includeArchived || !a.archivedAt))
        .sort((a, b) => (a.kind === b.kind ? compareByCreatedAtThenId(a, b) : a.kind === 'CARD' ? -1 : 1))
        .map((a) => ({ ...a })),
    defaultFor: async (organizationId, kind) => {
      const a = [...this.paymentAccountMap.values()].find((r) => r.organizationId === organizationId && r.kind === kind && r.isDefault && !r.archivedAt);
      return a ? { ...a } : null;
    },
    findByTail: async (organizationId, kind, tail) => {
      const live = [...this.paymentAccountMap.values()].filter((r) => r.organizationId === organizationId && r.kind === kind && r.tail === tail && !r.archivedAt);
      return live.length === 1 ? { ...live[0]! } : null;
    },
    update: async (organizationId, id, expectedVersion, patch: UpdatePaymentAccountPatch, at) => {
      const a = this.paymentAccountMap.get(id);
      if (!a || a.organizationId !== organizationId) return { kind: 'not_found' };
      if (a.version !== expectedVersion) return { kind: 'stale', record: { ...a } };
      const archivedAt = patch.archived === undefined ? a.archivedAt : patch.archived ? (a.archivedAt ?? at) : null;
      const bankCode = patch.bankCode === undefined ? a.bankCode : patch.bankCode;
      if (!archivedAt && this.liveAccountTwin(organizationId, a.kind, bankCode, a.tail, a.id)) throw new UniqueViolation('payment_accounts.tail');
      const isDefault = archivedAt ? false : (patch.isDefault ?? a.isDefault);
      // MUT-1606 (ADR-488 d2): an archived account is never printed; one that isn't printed keeps no full details.
      const onDocuments = archivedAt ? false : (patch.onDocuments ?? a.onDocuments);
      const details = { ...transferFieldsOf(a), ...definedTransferFields(patch.transfer ?? {}), ...(onDocuments ? {} : PRINTED_ONLY_CLEARED) };
      this.assertTransferChecks(a.kind, details, onDocuments, archivedAt, a.tail);
      if (isDefault && !a.isDefault) this.clearAccountDefault(organizationId, a.kind, at);
      if (onDocuments && !a.onDocuments) this.clearPrintedAccount(organizationId, a.id, at);
      // MUT-2809: with the printed account gone there is nothing to show: the invoicing setup's switch reads off.
      const org = this.orgs.get(organizationId);
      if (archivedAt && a.onDocuments && org?.customersPayByTransfer === true) org.customersPayByTransfer = false;
      if (patch.label !== undefined) a.label = patch.label;
      if (patch.issuer) {
        if (a.kind !== 'CARD') throw new StateConflict('payment_accounts', 'issuer belongs to a card');
      }
      if (patch.issuer !== undefined) a.issuer = patch.issuer;
      if (patch.statementDay != null && !(Number.isInteger(patch.statementDay) && patch.statementDay >= 1 && patch.statementDay <= 28)) throw new StateConflict('payment_accounts', 'statementDay is 1 to 28');
      if (patch.statementDay !== undefined) a.statementDay = patch.statementDay;
      if (patch.currency !== undefined) a.currency = patch.currency;
      Object.assign(a, { bankCode, ...details, onDocuments, archivedAt, isDefault, version: a.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...a } };
    },
  };

  /** MUT-1606: Postgres' payment_accounts CHECKs (migration mut1606), checked before any write. */
  private assertTransferChecks(kind: PaymentAccountKind, details: PaymentAccountTransferFields, onDocuments: boolean, archivedAt: Date | null, tail: string): void {
    if (kind !== 'BANK' && (onDocuments || details.bankName !== null || holdsPrintedOnlyDetails(details))) throw new StateConflict('payment_accounts', 'transfer details belong to a bank account');
    if (!onDocuments && holdsPrintedOnlyDetails(details)) throw new StateConflict('payment_accounts', 'full details only on the printed account');
    if (onDocuments && archivedAt) throw new StateConflict('payment_accounts', 'an archived account is never printed');
    if (details.accountNumber !== null && !details.accountNumber.endsWith(tail)) throw new StateConflict('payment_accounts', 'the account number ends with the tail');
  }

  /** MUT-1606: the profile's printed account (other than `exceptId`) stops being printed and loses its full details. */
  private clearPrintedAccount(organizationId: string, exceptId: string | null, at: Date): void {
    for (const r of this.paymentAccountMap.values()) {
      if (r.organizationId === organizationId && r.onDocuments && r.id !== exceptId) Object.assign(r, { onDocuments: false, ...PRINTED_ONLY_CLEARED, version: r.version + 1, updatedAt: at });
    }
  }

  private liveAccountTwin(organizationId: string, kind: PaymentAccountKind, bankCode: string | null, tail: string, exceptId: string | null): boolean {
    return [...this.paymentAccountMap.values()].some((r) => r.id !== exceptId && r.organizationId === organizationId && r.kind === kind && (r.bankCode ?? '') === (bankCode ?? '') && r.tail === tail && !r.archivedAt);
  }

  /** MUT-1443: one cheque on one payment (Postgres's unique owner columns and CHECKs). */
  private insertCheque(
    base: { organizationId: string; direction: ChequeDirection; owner: { paymentId?: string; billPaymentId?: string; expenseId?: string }; amountMinor: bigint; currency: string; createdByUserId: string | null },
    cheque: NewCheque,
    at: Date,
  ): ChequeRecord {
    const { recordedOn, bundleId, ...details } = cheque;
    // Postgres' cheques_digits CHECK (migration mut1443).
    if (!/^\d{1,10}$/.test(cheque.number) || !/^\d{1,3}$/.test(cheque.bankCode) || !/^\d{1,5}$/.test(cheque.branch) || !/^\d{1,15}$/.test(cheque.account)) throw new StateConflict('cheques', 'number, bank, branch and account are digits');
    const paymentId = base.owner.paymentId ?? null;
    const billPaymentId = base.owner.billPaymentId ?? null;
    const expenseId = base.owner.expenseId ?? null;
    for (const c of this.chequeMap.values()) {
      if ((paymentId && c.paymentId === paymentId) || (billPaymentId && c.billPaymentId === billPaymentId) || (expenseId && c.expenseId === expenseId)) throw new UniqueViolation('cheques_owner_key');
    }
    const record: ChequeRecord = {
      id: randomUUID(), organizationId: base.organizationId, direction: base.direction, paymentId, billPaymentId, expenseId, ...details, bankName: details.bankName ?? null,
      amountMinor: base.amountMinor, currency: base.currency, state: initialState(base.direction), previousState: null, stateOn: recordedOn, bundleId, returnedOn: null, returnReasonCode: null, returnReasonNote: null, bankFeeMinor: null, bankFeeCurrency: null, feeExpenseId: null,
      createdByUserId: base.createdByUserId, version: 1, createdAt: at, updatedAt: at,
    };
    this.chequeMap.set(record.id, record);
    return { ...record };
  }

  /** MUT-1623 G3: the cheque with its other side and what it opens (ports.ts ChequeRow). */
  private chequeRow(c: ChequeRecord): ChequeRow {
    const vendor = (id: string | null, typed: string | null) => {
      const v = id ? this.vendorMap.get(id) : undefined;
      const name = v?.canonicalName ?? typed;
      return name ? { kind: 'VENDOR' as const, id: v?.id ?? null, name } : null;
    };
    if (c.billPaymentId) {
      const p = this.billPaymentMap.get(c.billPaymentId);
      const first = [...this.billAllocMap.values()].filter((a) => a.billPaymentId === c.billPaymentId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))[0];
      return { ...c, counterparty: p ? vendor(p.vendorId, null) : null, opens: first ? { kind: 'BILL', id: first.billId } : null };
    }
    if (c.expenseId) {
      const e = this.exps.get(c.expenseId);
      return { ...c, counterparty: e ? vendor(e.vendorId, e.vendor) : null, opens: { kind: 'EXPENSE', id: c.expenseId } };
    }
    const customerId = c.paymentId ? (this.pays.get(c.paymentId)?.customerId ?? null) : null;
    const customer = customerId ? this.custs.get(customerId) : undefined;
    return { ...c, counterparty: customer ? { kind: 'CUSTOMER', id: customer.id, name: customer.name } : null, opens: c.paymentId ? { kind: 'PAYMENT', id: c.paymentId } : null };
  }

  private ownCheque(organizationId: string, id: string): ChequeRecord | null {
    const c = this.chequeMap.get(id);
    return c && c.organizationId === organizationId ? c : null;
  }

  /** MUT-1443 (ADR-493): cheques. No await between a write's checks and its writes (the stand-in for Postgres's transaction). */
  /** MUT-1483: cheques that arrived by email, waiting to be confirmed. */
  readonly chequeIntakes: ChequeIntakeRepository = {
    create: async (input, at) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('cheque_intakes.organizationId');
      const twin = input.receiptId ? [...this.chequeIntakeMap.values()].find((r) => r.receiptId === input.receiptId) : undefined;
      if (twin) return { record: { ...twin }, created: false };
      const record: ChequeIntakeRecord = { id: randomUUID(), ...input, status: 'PENDING', chequeId: null, resolvedAt: null, version: 1, createdAt: at, updatedAt: at };
      this.chequeIntakeMap.set(record.id, record);
      return { record: { ...record }, created: true };
    },
    getById: async (organizationId, id) => {
      const r = this.chequeIntakeMap.get(id);
      return r && r.organizationId === organizationId ? { ...r } : null;
    },
    listPending: async (organizationId, filter, limit) =>
      [...this.chequeIntakeMap.values()]
        .filter((r) => r.organizationId === organizationId && r.status === 'PENDING' && (!filter.classifiedAs || filter.classifiedAs.includes(r.classifiedAs)))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, limit)
        .map((r) => ({ ...r })),
    resolve: async (organizationId, id, expectedVersion, change, at) => {
      const r = this.chequeIntakeMap.get(id);
      if (!r || r.organizationId !== organizationId) return { kind: 'not_found' };
      if (r.version !== expectedVersion || r.status !== 'PENDING') return { kind: 'stale', record: { ...r } };
      if (change.classifiedAs) r.classifiedAs = change.classifiedAs;
      if (change.chequeId !== undefined) r.chequeId = change.chequeId;
      if (change.status) Object.assign(r, { status: change.status, resolvedAt: at });
      Object.assign(r, { version: r.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...r } };
    },
  };

  readonly cheques: ChequeRepository = {
    attach: async (organizationId, owner, cheque, createdByUserId, at, expectedOwnerVersion) => {
      // MUT-1623 G6: If-Match on the money, when the route sends it.
      const stale = (version: number) => (expectedOwnerVersion !== undefined && version !== expectedOwnerVersion ? { kind: 'stale' as const, currentVersion: version } : null);
      const ownerId = 'paymentId' in owner ? owner.paymentId : 'billPaymentId' in owner ? owner.billPaymentId : owner.expenseId;
      const existing = [...this.chequeMap.values()].find((c) => c.organizationId === organizationId && (c.paymentId === ownerId || c.billPaymentId === ownerId || c.expenseId === ownerId));
      if (existing) return { kind: 'exists', record: { ...existing } };
      if ('paymentId' in owner) {
        const p = this.pays.get(owner.paymentId);
        if (!p || p.organizationId !== organizationId || p.status !== 'POSTED') return { kind: 'not_found' };
        if (p.method !== 'CHEQUE') return { kind: 'not_cheque' };
        const moved = stale(p.version);
        if (moved) return moved;
        return { kind: 'created', record: this.insertCheque({ organizationId, direction: 'RECEIVED', owner, amountMinor: p.amountMinor, currency: p.currency, createdByUserId }, cheque, at) };
      }
      if ('billPaymentId' in owner) {
        const p = this.billPaymentMap.get(owner.billPaymentId);
        if (!p || p.organizationId !== organizationId || p.status !== 'POSTED') return { kind: 'not_found' };
        if (p.method !== 'CHEQUE') return { kind: 'not_cheque' };
        const moved = stale(p.version);
        if (moved) return moved;
        return { kind: 'created', record: this.insertCheque({ organizationId, direction: 'ISSUED', owner, amountMinor: p.amountMinor, currency: p.currency, createdByUserId }, cheque, at) };
      }
      const e = this.exps.get(owner.expenseId);
      // A bill payment's posted expense carries its payment's cheque, not one of its own.
      if (!e || e.organizationId !== organizationId || e.deletedAt || e.billPaymentId) return { kind: 'not_found' };
      if (e.paidWith !== 'CHEQUE') return { kind: 'not_cheque' };
      const moved = stale(e.version);
      if (moved) return moved;
      return { kind: 'created', record: this.insertCheque({ organizationId, direction: 'ISSUED', owner, amountMinor: e.amountMinor, currency: e.currency, createdByUserId }, cheque, at) };
    },
    getById: async (organizationId, id) => {
      const c = this.ownCheque(organizationId, id);
      return c ? { ...c } : null;
    },
    list: async (organizationId, filter, page) => {
      const rows = [...this.chequeMap.values()]
        .filter((c) => c.organizationId === organizationId)
        .filter((c) => !filter.direction || c.direction === filter.direction)
        .filter((c) => !filter.toClear || toClearStates(c.direction).includes(c.state))
        .filter((c) => !filter.maturityBefore || c.maturityOn <= filter.maturityBefore)
        .filter((c) => !filter.customerId || (c.paymentId !== null && this.pays.get(c.paymentId)?.customerId === filter.customerId))
        .filter((c) => !filter.bundleId || c.bundleId === filter.bundleId)
        .filter((c) => !filter.same || (c.bankCode === filter.same.bankCode && c.branch === filter.same.branch && c.number === filter.same.number))
        .filter((c) => !page.cursor || c.maturityOn > page.cursor.maturityOn || (c.maturityOn === page.cursor.maturityOn && c.id > page.cursor.id))
        .sort((a, b) => (a.maturityOn !== b.maturityOn ? (a.maturityOn < b.maturityOn ? -1 : 1) : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((c) => this.chequeRow(c));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { maturityOn: last.maturityOn, id: last.id } : null };
    },
    forPayments: async (organizationId, ids) => this.chequesBy(organizationId, ids, 'paymentId'),
    forBillPayments: async (organizationId, ids) => this.chequesBy(organizationId, ids, 'billPaymentId'),
    forExpenses: async (organizationId, ids) => this.chequesBy(organizationId, ids, 'expenseId'),
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const c = this.ownCheque(organizationId, id);
      if (!c) return { kind: 'not_found' };
      if (c.version !== expectedVersion) return { kind: 'stale', record: { ...c } };
      Object.assign(c, definedOnly(patch), { version: c.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...c } };
    },
    setState: async (organizationId, id, expectedVersion, from, to, stateOn, at) => {
      const c = this.ownCheque(organizationId, id);
      if (!c) return { kind: 'not_found' };
      if (c.version !== expectedVersion || !from.includes(c.state)) return { kind: 'stale', record: { ...c } };
      // A clear remembers where it came from, for its undo.
      Object.assign(c, { previousState: to === 'CLEARED' ? c.state : null, state: to, stateOn, version: c.version + 1, updatedAt: at });
      return { kind: 'updated', record: { ...c } };
    },
    bounce: async (organizationId, id, expectedVersion, stateOn, at, owed, returned) => {
      const c = this.ownCheque(organizationId, id);
      if (!c || c.direction !== 'RECEIVED' || !c.paymentId) return { kind: 'not_found' };
      if (c.version !== expectedVersion || (c.state !== 'IN_HAND' && c.state !== 'DEPOSITED')) return { kind: 'stale', record: { ...c } };
      const p = this.pays.get(c.paymentId)!;
      if (p.status !== 'POSTED') throw new StateConflict('payment', 'PAYMENT_NOT_POSTED');
      if (this.hasRefundSource(p.id)) throw new StateConflict('payment', 'PAYMENT_HAS_REFUND');
      const reopenedIds = [...new Set([...this.allocs.values()].filter((a) => a.paymentId === p.id && !a.releasedAt).map((a) => a.receivableId))];
      const unpaid = p.amountMinor - p.allocatedMinor;
      if (owed && unpaid > 0n && !this.custs.has(owed.customerId)) throw new ForeignKeyViolation('receivables.customerId');
      this.assertOpenMonths(organizationId, [stateOn]);
      this.reverseNow(p, CHEQUE_BOUNCED_REASON, CHEQUE_BOUNCED, at);
      let raised: ReceivableRecord | null = null;
      if (owed && unpaid > 0n) {
        raised = this.newReceivable({
          organizationId, customerId: owed.customerId, projectId: owed.projectId, agreementId: null, origin: 'ADJUSTMENT', originId: null, currency: p.currency,
          ...owedVatFields(unpaid), dueDate: owed.dueDate, postingDate: owed.postingDate, postedAt: owed.postedAt, title: null, createdByUserId: owed.createdByUserId,
        });
        raised.bouncedChequeId = c.id;
      }
      Object.assign(c, { previousState: c.state, state: 'BOUNCED', stateOn, version: c.version + 1, updatedAt: at, ...(returned ? { returnedOn: returned.returnedOn, returnReasonCode: returned.reasonCode, returnReasonNote: returned.reasonNote, bankFeeMinor: returned.fee?.amountMinor ?? null, bankFeeCurrency: returned.fee?.currency ?? null } : {}) });
      return { kind: 'bounced', record: { ...c }, payment: { ...p }, reopenedIds, owed: raised ? { ...raised } : null };
    },
    setFeeExpense: async (organizationId, id, expenseId) => {
      const c = this.ownCheque(organizationId, id);
      if (!c || c.state !== 'BOUNCED') return null;
      c.feeExpenseId = expenseId;
      return { ...c };
    },
    undoBounce: async (organizationId, id, expectedVersion, stateOn, at) => {
      const c = this.ownCheque(organizationId, id);
      if (!c || c.direction !== 'RECEIVED' || !c.paymentId) return { kind: 'not_found' };
      if (c.version !== expectedVersion || c.state !== 'BOUNCED' || c.stateOn !== stateOn) return { kind: 'stale', record: { ...c } };
      const p = this.pays.get(c.paymentId)!;
      if (p.status !== 'REVERSED' || p.reversalReasonCode !== CHEQUE_BOUNCED) throw new StateConflict('payment', 'PAYMENT_NOT_POSTED');
      const raised = [...this.recs.values()].find((r) => r.organizationId === organizationId && r.bouncedChequeId === c.id && !r.deletedAt) ?? null;
      if (raised && (raised.paidMinor !== 0n || raised.creditedMinor !== 0n)) throw new StateConflict('cheque', 'OWED_ALREADY_PAID');
      // Every check before any write: the allocations it had must still fit their Owed.
      const back = [...this.allocs.values()].filter((a) => a.paymentId === p.id && !a.releasedAt);
      const need = new Map<string, bigint>();
      for (const a of back) need.set(a.receivableId, (need.get(a.receivableId) ?? 0n) + a.amountMinor);
      for (const [receivableId, amount] of need) {
        const r = this.recs.get(receivableId);
        if (!r || r.deletedAt || outstanding(r) < amount) throw new InsufficientCapacity(receivableId);
      }
      this.assertOpenMonths(organizationId, [stateOn]);
      if (raised) Object.assign(raised, { deletedAt: at, version: raised.version + 1 });
      for (const a of back) {
        const r = this.recs.get(a.receivableId)!;
        r.paidMinor += a.amountMinor;
        settle(r);
      }
      const allocated = back.reduce((sum, a) => sum + a.amountMinor, 0n);
      Object.assign(p, { status: 'POSTED', reversedAt: null, reversalReason: null, reversalReasonCode: null, allocatedMinor: allocated, version: p.version + 1, updatedAt: at });
      Object.assign(c, { state: c.previousState ?? 'DEPOSITED', previousState: null, stateOn, version: c.version + 1, updatedAt: at, returnedOn: null, returnReasonCode: null, returnReasonNote: null, bankFeeMinor: null, bankFeeCurrency: null, feeExpenseId: null });
      return { kind: 'restored', record: { ...c }, payment: { ...p }, removedOwedId: raised?.id ?? null };
    },
    markReturned: async (organizationId, id, expectedVersion, stateOn, at, reason) => {
      const c = this.ownCheque(organizationId, id);
      if (!c || c.direction !== 'ISSUED') return { kind: 'not_found' };
      if (c.version !== expectedVersion || c.state !== 'ISSUED') return { kind: 'stale', record: { ...c } };
      if (c.billPaymentId) {
        const p = this.billPaymentMap.get(c.billPaymentId)!;
        if (p.status !== 'POSTED') throw new StateConflict('bill_payment', 'PAYMENT_NOT_POSTED');
        this.assertOpenMonths(organizationId, [p.paidOn]);
        Object.assign(p, { status: 'REVERSED', reversedAt: at, reversalReason: reason, allocatedMinor: 0n, version: p.version + 1, updatedAt: at });
        for (const a of this.billAllocMap.values()) {
          if (a.billPaymentId !== p.id) continue;
          const bill = this.billMap.get(a.billId)!;
          Object.assign(bill, { paidMinor: bill.paidMinor - a.amountMinor, status: 'OPEN', version: bill.version + 1, updatedAt: at });
          const expense = a.expenseId ? this.exps.get(a.expenseId) : undefined;
          if (expense && !expense.deletedAt) Object.assign(expense, { deletedAt: at, version: expense.version + 1, updatedAt: at });
        }
      }
      Object.assign(c, { previousState: c.state, state: 'RETURNED', stateOn, version: c.version + 1, updatedAt: at });
      return { kind: 'returned', record: { ...c } };
    },
    undoReturn: async (organizationId, id, expectedVersion, stateOn, at) => {
      const c = this.ownCheque(organizationId, id);
      if (!c || c.direction !== 'ISSUED' || !c.billPaymentId) return { kind: 'not_found' };
      if (c.version !== expectedVersion || c.state !== 'RETURNED' || c.stateOn !== stateOn) return { kind: 'stale', record: { ...c } };
      const p = this.billPaymentMap.get(c.billPaymentId)!;
      if (p.status !== 'REVERSED') throw new StateConflict('bill_payment', 'PAYMENT_NOT_POSTED');
      const allocations = [...this.billAllocMap.values()].filter((a) => a.billPaymentId === p.id);
      for (const a of allocations) {
        const bill = this.billMap.get(a.billId);
        if (!bill || bill.deletedAt || billOutstanding(bill) < a.amountMinor) throw new InsufficientCapacity(a.billId);
      }
      this.assertOpenMonths(organizationId, [p.paidOn]);
      for (const a of allocations) {
        const bill = this.billMap.get(a.billId)!;
        const paid = bill.paidMinor + a.amountMinor;
        Object.assign(bill, { paidMinor: paid, status: billStatusFor({ ...bill, paidMinor: paid }), version: bill.version + 1, updatedAt: at });
        const expense = a.expenseId ? this.exps.get(a.expenseId) : undefined;
        if (expense && expense.deletedAt) Object.assign(expense, { deletedAt: null, version: expense.version + 1, updatedAt: at });
      }
      Object.assign(p, { status: 'POSTED', reversedAt: null, reversalReason: null, allocatedMinor: p.amountMinor, version: p.version + 1, updatedAt: at });
      Object.assign(c, { state: c.previousState ?? 'ISSUED', previousState: null, stateOn, version: c.version + 1, updatedAt: at });
      return { kind: 'returned', record: { ...c } };
    },
    toDepositByDay: async (organizationId, today, through) => {
      const byDay = new Map<string, number>();
      for (const c of this.chequeMap.values()) {
        if (c.organizationId !== organizationId || c.direction !== 'RECEIVED' || c.state !== 'IN_HAND' || c.maturityOn > through) continue;
        const on = c.maturityOn < today ? today : c.maturityOn;
        byDay.set(on, (byDay.get(on) ?? 0) + 1);
      }
      return [...byDay.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([on, count]) => ({ on, count }));
    },
  };

  private chequesBy(organizationId: string, ids: readonly string[], key: 'paymentId' | 'billPaymentId' | 'expenseId'): Map<string, ChequeRecord> {
    const wanted = new Set(ids);
    const out = new Map<string, ChequeRecord>();
    for (const c of this.chequeMap.values()) {
      const owner = c[key];
      if (c.organizationId === organizationId && owner && wanted.has(owner)) out.set(owner, { ...c });
    }
    return out;
  }

  private clearAccountDefault(organizationId: string, kind: PaymentAccountKind, at: Date): void {
    for (const r of this.paymentAccountMap.values()) {
      if (r.organizationId === organizationId && r.kind === kind && r.isDefault) Object.assign(r, { isDefault: false, version: r.version + 1, updatedAt: at });
    }
  }

  readonly vendors: VendorRepository = {
    // No await between the reads and the writes: two calls can't interleave (the memory store's stand-in for the
    // unique index and the retried transaction).
    resolve: async (input: ResolveVendorInput, at) => {
      const nameKey = vendorNameKey(input.name);
      if (!nameKey) return null;
      const regKey = registrationKey(input.registrationNo);
      const org = input.organizationId;
      // Same as Prisma: a filled detail stamps updatedAt, never the version.
      const fill = (v: VendorRecord) => {
        if (v.phone === null && input.phone?.trim()) Object.assign(v, { phone: input.phone.trim(), updatedAt: at });
        if (v.email === null && input.email?.trim()) Object.assign(v, { email: input.email.trim(), updatedAt: at });
        if (v.country === null && input.country) Object.assign(v, { country: input.country, updatedAt: at });
      };
      const nameOwner = [...this.vendorNames.values()].find((n) => n.organizationId === org && n.nameKey === nameKey);
      const byReg = regKey ? [...this.vendorMap.values()].find((v) => v.organizationId === org && registrationKey(v.registrationNo) === regKey) : undefined;
      if (byReg) {
        if (!nameOwner) this.addVendorName(byReg, input.name.trim(), nameKey, at);
        fill(byReg);
        return { ...byReg };
      }
      if (nameOwner) {
        const v = this.vendorMap.get(nameOwner.vendorId)!;
        if (regKey && v.registrationNo === null) Object.assign(v, { registrationNo: input.registrationNo!.trim(), updatedAt: at });
        fill(v);
        return { ...v };
      }
      const v: VendorRecord = {
        id: randomUUID(),
        organizationId: org,
        canonicalName: input.name.trim(),
        registrationNo: regKey ? input.registrationNo!.trim() : null,
        phone: input.phone?.trim() || null,
        email: input.email?.trim() || null,
        country: input.country ?? null,
        lastCategoryId: null,
        lastCurrency: null,
        lastVatTreatment: null,
        lastVatRateBasisPoints: null,
        lastUsedAt: at,
        version: 1,
        createdAt: at,
        updatedAt: at,
      };
      this.vendorMap.set(v.id, v);
      this.addVendorName(v, v.canonicalName, nameKey, at);
      return { ...v };
    },
    setCountry: async (organizationId, id, country, at) => {
      const v = this.vendorMap.get(id);
      if (!v || v.organizationId !== organizationId) return null;
      Object.assign(v, { country, updatedAt: at });
      return { ...v };
    },
    touch: async (organizationId, vendorId, change, at) => {
      const v = this.vendorMap.get(vendorId);
      if (!v || v.organizationId !== organizationId) return;
      const category = change.categoryId ? this.expCats.get(change.categoryId) : undefined;
      if (category && category.organizationId === organizationId && !isAutomaticOtherCategory(category.name)) v.lastCategoryId = category.id;
      if (change.currency) v.lastCurrency = change.currency;
      if (change.vat && 'set' in change.vat) Object.assign(v, { lastVatTreatment: change.vat.set.treatment, lastVatRateBasisPoints: change.vat.set.rateBasisPoints });
      else if (change.vat && v.lastVatTreatment === change.vat.clearIf.treatment && v.lastVatRateBasisPoints === change.vat.clearIf.rateBasisPoints) Object.assign(v, { lastVatTreatment: null, lastVatRateBasisPoints: null });
      v.lastUsedAt = at;
    },
    getById: async (organizationId, id) => {
      const v = this.vendorMap.get(id);
      return v && v.organizationId === organizationId ? { ...v } : null;
    },
    search: async (organizationId, query, limit, options) => {
      const queryKey = vendorNameKey(query);
      const own = [...this.vendorMap.values()].filter((v) => v.organizationId === organizationId);
      if (!queryKey) {
        return own
          .sort((a, b) => b.lastUsedAt.getTime() - a.lastUsedAt.getTime() || a.id.localeCompare(b.id))
          .slice(0, limit)
          .map((v): VendorSuggestion => ({ vendor: { ...v }, matchedName: v.canonicalName, score: 1, exact: false }));
      }
      // The Prisma store's one path: names containing the query, plus the first `cap` names of the profile, most
      // recently used vendor first (MUT-869), so a near-miss is suggested in exactly the same cases here and in Postgres.
      const lastUsed = new Map(own.map((v) => [v.id, v.lastUsedAt.getTime()]));
      const scanned = new Set(
        [...this.vendorNames.values()]
          .filter((n) => n.organizationId === organizationId)
          .sort((a, b) => (lastUsed.get(b.vendorId) ?? 0) - (lastUsed.get(a.vendorId) ?? 0) || a.vendorId.localeCompare(b.vendorId) || a.id.localeCompare(b.id))
          .slice(0, options?.nameScanCap ?? VENDOR_NAME_SCAN_CAP)
          .map((n) => n.id),
      );
      return bestVendorSuggestions(
        [...this.vendorNames.values()].filter((n) => n.organizationId === organizationId && (n.nameKey.includes(queryKey) || scanned.has(n.id))),
        (id) => this.vendorMap.get(id),
        queryKey,
        limit,
      );
    },
    // MUT-1029: the Prisma store's history read, same filter and order.
    history: async (organizationId, { since, cap, vendorIds }) => {
      const only = vendorIds ? new Set(vendorIds) : null;
      return [...this.exps.values()]
        .filter((e) => e.organizationId === organizationId && e.deletedAt === null && e.vendorId !== null && e.occurredOn >= since && (!only || only.has(e.vendorId)))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
        .slice(0, cap)
        .map((e) => ({ vendorId: e.vendorId!, occurredOn: e.occurredOn, occurredTime: e.occurredTime ?? null, createdAt: e.createdAt, amountMinor: e.amountMinor, currency: e.currency, categoryId: e.categoryId }));
    },
    learnName: async (organizationId, vendorId, name, at) => {
      const v = this.vendorMap.get(vendorId);
      const nameKey = vendorNameKey(name);
      if (!nameKey || !v || v.organizationId !== organizationId || [...this.vendorNames.values()].some((n) => n.organizationId === organizationId && n.nameKey === nameKey)) return false;
      this.addVendorName(v, name.trim(), nameKey, at);
      return true;
    },
    listWithNames: async (organizationId) =>
      [...this.vendorMap.values()]
        .filter((v) => v.organizationId === organizationId)
        .map((v) => ({ ...v, nameKeys: [...this.vendorNames.values()].filter((n) => n.vendorId === v.id).map((n) => n.nameKey) })),
    listByIds: async (organizationId, ids) =>
      ids.flatMap((id) => {
        const v = this.vendorMap.get(id);
        return v && v.organizationId === organizationId ? [{ ...v }] : [];
      }),
    findByRegistration: async (organizationId, registrationNo) => {
      const regKey = registrationKey(registrationNo);
      const v = regKey ? [...this.vendorMap.values()].find((x) => x.organizationId === organizationId && registrationKey(x.registrationNo) === regKey) : undefined;
      return v ? { ...v } : null;
    },
    findByName: async (organizationId, name) => {
      const nameKey = vendorNameKey(name);
      const owner = nameKey ? [...this.vendorNames.values()].find((n) => n.organizationId === organizationId && n.nameKey === nameKey) : undefined;
      const v = owner ? this.vendorMap.get(owner.vendorId) : undefined;
      return v ? { ...v } : null;
    },
    removeIfUnused: async (organizationId, id) => {
      const v = this.vendorMap.get(id);
      if (!v || v.organizationId !== organizationId) return false;
      if ([...this.exps.values()].some((e) => e.vendorId === id)) return false;
      // MUT-308: as Postgres' NOT EXISTS on bills, a vendor a bill names stays.
      if ([...this.billMap.values()].some((b) => b.vendorId === id)) return false;
      this.vendorMap.delete(id);
      for (const [key, n] of this.vendorNames) if (n.vendorId === id) this.vendorNames.delete(key);
      return true;
    },
  };

  private addVendorName(v: VendorRecord, name: string, nameKey: string, at: Date): void {
    const row: VendorNameRecord = { id: randomUUID(), organizationId: v.organizationId, vendorId: v.id, name, nameKey, createdAt: at };
    this.vendorNames.set(row.id, row);
  }

  /** MUT-2547: a person's write on a live To-review receipt at `expectedVersion`. */
  private writeToReviewReceipt(organizationId: string, id: string, expectedVersion: number, data: (stored: ExpenseReceiptRecord) => Partial<ExpenseReceiptRecord>): UpdateResult<ExpenseReceiptRecord> | { kind: 'filed' } {
    const r = this.expReceipts.get(id);
    if (!r || r.organizationId !== organizationId || r.deletedAt || r.status !== 'READY') return { kind: 'not_found' };
    if (r.filingStatus === 'FILED') return { kind: 'filed' };
    if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
    Object.assign(r, data(r), { version: r.version + 1 });
    return { kind: 'updated', record: { ...r } };
  }

  /** MUT-2764: the readings of the live READY receipts on live expenses of these profiles, newest first. */
  private papersOf(organizationIds: readonly string[], keep: (r: ExpenseReceiptRecord) => boolean): ExpensePaperRead[] {
    const orgs = new Set(organizationIds);
    return [...this.expReceipts.values()]
      .filter((r) => orgs.has(r.organizationId) && r.expenseId !== null && r.status === 'READY' && !r.deletedAt && !this.exps.get(r.expenseId)?.deletedAt && keep(r))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id))
      .map((r) => ({ organizationId: r.organizationId, expenseId: r.expenseId!, documentKind: r.documentKind ?? null, suggested: r.suggested, buyer: r.readIdentifiers?.buyer ?? [] }));
  }

  readonly expenseReceipts: ExpenseReceiptRepository = {
    create: async (input: CreateExpenseReceiptInput, at) => {
      if (input.expenseId !== null && !this.exps.has(input.expenseId)) throw new ForeignKeyViolation('expense_receipts.expenseId');
      const record: ExpenseReceiptRecord = {
        id: randomUUID(),
        organizationId: input.organizationId,
        expenseId: input.expenseId,
        filename: input.filename,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        status: 'PENDING_UPLOAD',
        filingStatus: input.expenseId ? 'FILED' : 'TO_REVIEW',
        receivedOn: input.receivedOn,
        storageKey: '',
        uploadedByUserId: input.uploadedByUserId,
        suggested: input.suggested ?? null,
        approved: null,
        approvedAt: null,
        approvedByUserId: null,
        version: 1,
        requestId: input.requestId,
        createdAt: at,
        completedAt: null,
        deletedAt: null,
        // MUT-441: server-only, so only when sent: a local-mode record keeps the local records format (MUT-436's pattern).
        ...(input.captureHint ? { captureHint: input.captureHint } : {}),
        ...(input.uploadBatchId ? { uploadBatchId: input.uploadBatchId } : {}),
        ...(input.source ? { source: input.source } : {}),
      };
      this.expReceipts.set(record.id, record);
      return { ...record };
    },
    setKey: async (organizationId, id, storageKey) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId) return null;
      r.storageKey = storageKey;
      return { ...r };
    },
    getById: async (organizationId, id, scope) => {
      const r = this.expReceipts.get(id);
      return r && r.organizationId === organizationId && !r.deletedAt && uploadedBy(r, scope) ? { ...r } : null;
    },
    listByExpense: async (organizationId, expenseId) =>
      [...this.expReceipts.values()]
        .filter((r) => r.organizationId === organizationId && r.expenseId === expenseId && r.status === 'READY' && !r.deletedAt)
        .sort(compareByCreatedAtThenId)
        .map((r) => ({ ...r })),
    complete: async (organizationId, id, at, read, usage, generation) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId || r.deletedAt) return null;
      if (r.status !== 'READY') {
        if (generation) Object.assign(r, { objectGeneration: generation });
        // MUT-731 (ADR-284): at Starter's cap nothing flips (the memory store refuses before writing).
        if (usage) this.refuseAtScanCap(usage, at);
        r.status = 'READY';
        r.completedAt = at;
        // MUT-735 (ADR-281): only the call that flips it counts the scan.
        if (usage) this.usage.recordNow(usageEvent(usage, { kind: 'SCAN', detail: 'LIBRARY', entityKey: id, organizationId }, at), hardCapOf(usage.plan, 'SCANS', usage.caps, usage.limits));
        // MUT-441 (R10 #5): with the flip, never on its own.
        if (read) Object.assign(r, { readStatus: read, ...(read === 'PENDING' ? { readRequestedAt: at } : {}) });
      }
      return { ...r };
    },
    claimRead: async (id, now, leaseMs) => {
      const r = this.expReceipts.get(id);
      if (!r || r.readStatus !== 'PENDING') return { kind: 'none' };
      if (r.readLeaseUntil && r.readLeaseUntil >= now) return { kind: 'busy' };
      r.readLeaseUntil = new Date(now.getTime() + leaseMs);
      r.readAttempts = (r.readAttempts ?? 0) + 1;
      r.readFirstClaimedAt ??= now;
      return { kind: 'claimed', record: { ...r } };
    },
    releaseRead: async (id) => {
      const r = this.expReceipts.get(id);
      if (r && r.readStatus === 'PENDING') r.readLeaseUntil = null;
    },
    setContentHash: async (id, sha256) => {
      const r = this.expReceipts.get(id);
      if (!r || r.contentSha256) return false;
      r.contentSha256 = sha256;
      return true;
    },
    setFingerprint: async (id, parts) => {
      const r = this.expReceipts.get(id);
      if (!r) return;
      if (parts.domain && !r.fingerprintDomain) r.fingerprintDomain = parts.domain;
      if (parts.layoutHash && !r.layoutHash) r.layoutHash = parts.layoutHash;
    },
    findApprovedByFingerprint: async (organizationId, domain, layoutHash, exceptId) => {
      const hit = [...this.expReceipts.values()]
        .filter((r) => r.organizationId === organizationId && r.id !== exceptId && !r.deletedAt && r.approved && r.approvedAt && r.fingerprintDomain === domain && r.layoutHash === layoutHash)
        .sort((a, b) => b.approvedAt!.getTime() - a.approvedAt!.getTime())[0];
      return hit?.approved ? { ...hit.approved } : null;
    },
    getForJob: async (id) => {
      const r = this.expReceipts.get(id);
      return r ? { ...r } : null;
    },
    forBell: async (ids) => {
      const all = [...this.expReceipts.values()];
      return [...new Set(ids)].flatMap((id) => {
        const r = this.expReceipts.get(id);
        if (!r) return [];
        const waitingInBatch = r.uploadBatchId ? all.filter((o) => o.organizationId === r.organizationId && o.uploadBatchId === r.uploadBatchId && o.filingStatus === 'TO_REVIEW' && !o.deletedAt && !o.unknownAt).length : 0;
        return [{ id, organizationId: r.organizationId, deleted: Boolean(r.deletedAt), waitingInBatch, ...bellFieldsOf(r) }];
      });
    },
    profilesHoldingHashes: async (organizationIds, hashes) => {
      const orgs = new Set(organizationIds);
      const wanted = new Set(hashes);
      return [...this.expReceipts.values()]
        .filter((r) => orgs.has(r.organizationId) && !r.deletedAt && r.status === 'READY' && r.contentSha256 && wanted.has(r.contentSha256))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((r) => ({ id: r.id, organizationId: r.organizationId, contentSha256: r.contentSha256 as string, createdAt: r.createdAt }));
    },
    existingContentHashes: async (organizationId, hashes, since) => {
      const wanted = new Set(hashes);
      const found = new Set<string>();
      for (const r of this.expReceipts.values()) {
        if (r.organizationId === organizationId && !r.deletedAt && r.createdAt >= since && r.contentSha256 && wanted.has(r.contentSha256)) found.add(r.contentSha256);
      }
      return found;
    },
    listUnhashed: async (limit, afterId) =>
      [...this.expReceipts.values()]
        .filter((r) => !r.contentSha256 && r.status === 'READY' && !r.deletedAt && (!afterId || r.id > afterId))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((r) => ({ ...r })),
    releaseMovedRead: async (id, claimedKey) => {
      const r = this.expReceipts.get(id);
      if (!r || r.readStatus !== 'PENDING' || r.storageKey === claimedKey) return false;
      r.readLeaseUntil = null;
      r.readAttempts = Math.max(0, (r.readAttempts ?? 0) - 1);
      return true;
    },
    finishRead: async (id, expectedVersion, outcome) => {
      const r = this.expReceipts.get(id);
      if (!r) return { kind: 'not_found' };
      if (r.readStatus !== 'PENDING') return { kind: 'not_pending' };
      const end = (status: ReceiptReadStatus, failReason: string | null) => Object.assign(r, { readStatus: status, readLeaseUntil: null, readFailReason: failReason });
      if (r.deletedAt || r.filingStatus === 'FILED') {
        end('SKIPPED', null);
        return { kind: 'skipped', reason: r.deletedAt ? 'deleted' : 'filed' };
      }
      if (outcome.status === 'DONE' && outcome.suggested) {
        if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
        r.suggested = outcome.suggested;
        applyReaderKind(r);
        r.version += 1;
      }
      if (outcome.status === 'DONE' && outcome.identifiers) r.readIdentifiers = outcome.identifiers;
      end(outcome.status, outcome.status === 'FAILED' ? outcome.failReason : null);
      return { kind: 'saved', record: { ...r } };
    },
    listPendingForSweep: async (now, limit) =>
      [...this.expReceipts.values()]
        .filter((r) => r.readStatus === 'PENDING' && (!r.readLeaseUntil || r.readLeaseUntil < now))
        .sort((a, b) => (a.readRequestedAt?.getTime() ?? 0) - (b.readRequestedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((r) => ({ ...r })),
    listServerReadToReview: async () =>
      [...this.expReceipts.values()]
        .filter((r) => r.status === 'READY' && !r.deletedAt && r.filingStatus === 'TO_REVIEW' && r.approved === null && r.readStatus !== 'PENDING' && (r.suggested?.readerVersion ?? '').startsWith('server-ocr-'))
        .sort(compareByCreatedAtThenId)
        .map((r) => ({ ...r })),
    resetForReread: async (id, expectedVersion, suggested, now) => {
      const r = this.expReceipts.get(id);
      if (!r || r.version !== expectedVersion || r.status !== 'READY' || r.deletedAt || r.filingStatus !== 'TO_REVIEW' || r.approved !== null || r.readStatus === 'PENDING') return false;
      Object.assign(r, { suggested, version: r.version + 1, readStatus: 'PENDING', readRequestedAt: now, readAttempts: 0, readFirstClaimedAt: null, readLeaseUntil: null, readFailReason: null });
      return true;
    },
    markAiPending: async (id, now) => {
      const r = this.expReceipts.get(id);
      if (!r || r.status !== 'READY' || r.deletedAt || r.filingStatus !== 'TO_REVIEW' || r.approved !== null || r.readStatus === 'PENDING' || (r.aiReadStatus ?? 'NONE') !== 'NONE') return null;
      Object.assign(r, { aiReadStatus: 'PENDING', aiReadRequestedAt: now, aiReadLeaseUntil: null });
      return { ...r };
    },
    claimAiRead: async (id, now, leaseMs) => {
      const r = this.expReceipts.get(id);
      if (!r || r.aiReadStatus !== 'PENDING') return { kind: 'none' };
      if (r.aiReadLeaseUntil && r.aiReadLeaseUntil >= now) return { kind: 'busy' };
      r.aiReadLeaseUntil = new Date(now.getTime() + leaseMs);
      r.aiReadAttempts = (r.aiReadAttempts ?? 0) + 1;
      return { kind: 'claimed', record: { ...r } };
    },
    releaseAiRead: async (id) => {
      const r = this.expReceipts.get(id);
      if (r && r.aiReadStatus === 'PENDING') r.aiReadLeaseUntil = null;
    },
    finishAiRead: async (id, expectedVersion, outcome) => {
      const r = this.expReceipts.get(id);
      if (!r) return { kind: 'not_found' };
      if (r.aiReadStatus !== 'PENDING') return { kind: 'not_pending' };
      const end = (status: ReceiptReadStatus, failReason: string | null) => Object.assign(r, { aiReadStatus: status, aiReadLeaseUntil: null, aiReadFailReason: failReason });
      if (r.deletedAt || r.filingStatus === 'FILED' || r.approved !== null) {
        end('SKIPPED', null);
        return { kind: 'skipped', reason: r.deletedAt ? 'deleted' : r.filingStatus === 'FILED' ? 'filed' : 'approved' };
      }
      if (outcome.status === 'DONE' && outcome.suggested) {
        if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
        r.suggested = outcome.suggested;
        applyReaderKind(r);
        r.version += 1;
      }
      if (outcome.status === 'DONE' && outcome.recheck) r.aiRecheck = outcome.recheck;
      end(outcome.status, outcome.status === 'DONE' ? null : (outcome.failReason ?? null));
      return { kind: 'saved', record: { ...r } };
    },
    listAiPendingForSweep: async (now, limit) =>
      [...this.expReceipts.values()]
        .filter((r) => r.aiReadStatus === 'PENDING' && (!r.aiReadLeaseUntil || r.aiReadLeaseUntil < now))
        .sort((a, b) => (a.aiReadRequestedAt?.getTime() ?? 0) - (b.aiReadRequestedAt?.getTime() ?? 0) || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((r) => ({ ...r })),
    getUploadedBy: async (userId, id) => {
      const r = this.expReceipts.get(id);
      return r && !r.deletedAt && r.uploadedByUserId === userId ? { ...r } : null;
    },
    uploadedSuggestionsSince: async (userId, since, limit) =>
      [...this.expReceipts.values()]
        .filter((r) => r.uploadedByUserId === userId && r.status === 'READY' && !r.deletedAt && r.createdAt >= since)
        .sort((a, b) => compareByCreatedAtThenId(b, a))
        .slice(0, limit)
        .map((r) => r.suggested ?? null),
    listAiBackfillCandidates: async (userId, since) =>
      [...this.expReceipts.values()]
        .filter((r) => r.uploadedByUserId === userId && r.status === 'READY' && !r.deletedAt && r.filingStatus === 'TO_REVIEW' && r.approved === null && r.readStatus !== 'PENDING' && r.createdAt >= since)
        .sort((a, b) => compareByCreatedAtThenId(b, a))
        .map((r) => ({ ...r })),
    markBacklogPending: async (scope, now) => {
      const moved: string[] = [];
      for (const r of this.expReceipts.values()) {
        if (r.uploadedByUserId === null || (scope.userId && r.uploadedByUserId !== scope.userId) || (scope.organizationId && r.organizationId !== scope.organizationId)) continue;
        if (r.status !== 'READY' || r.filingStatus !== 'TO_REVIEW' || r.deletedAt || (r.readStatus ?? 'NONE') !== 'NONE' || isCompleteSuggestion(r.suggested)) continue;
        Object.assign(r, { readStatus: 'PENDING', readRequestedAt: now, readLeaseUntil: null });
        moved.push(r.id);
      }
      return moved.sort();
    },
    softDelete: async (organizationId, id, at) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId) return null;
      if (!r.deletedAt) r.deletedAt = at;
      return { ...r };
    },
    listReadyByExpenseIds: async (organizationId, expenseIds) => {
      const wanted = new Set(expenseIds);
      return [...this.expReceipts.values()]
        .filter((r): r is ExpenseReceiptRecord & { expenseId: string } => r.expenseId !== null && wanted.has(r.expenseId) && r.organizationId === organizationId && r.status === 'READY' && !r.deletedAt)
        .sort(compareByCreatedAtThenId)
        .map((r): PeriodReceiptRecord => ({ id: r.id, expenseId: r.expenseId, mimeType: r.mimeType, sizeBytes: r.sizeBytes, storageKey: r.storageKey, createdAt: r.createdAt, ...(r.scanStatus !== undefined ? { scanStatus: r.scanStatus } : {}), ...(r.objectGeneration !== undefined ? { objectGeneration: r.objectGeneration } : {}) }));
    },
    kindsOf: async (organizationId, owners) => {
      const expenses = new Set(owners.expenseIds);
      const bills = new Set(owners.billIds);
      return [...this.expReceipts.values()]
        .filter((r) => r.organizationId === organizationId && r.status === 'READY' && !r.deletedAt && ((r.expenseId !== null && expenses.has(r.expenseId)) || (!!r.billId && bills.has(r.billId))))
        .sort(compareByCreatedAtThenId)
        .map((r) => ({ id: r.id, expenseId: r.expenseId, billId: r.billId ?? null, kind: r.documentKind ?? null }));
    },
    billKindsOfExpenses: async (organizationId, expenseIds) =>
      expenseIds.flatMap((expenseId) => this.billReceiptsOfExpense(expenseId).filter((r) => r.organizationId === organizationId).map((r) => ({ expenseId, id: r.id, kind: r.documentKind ?? null }))),
    firstReadyByExpenseIds: async (organizationId, expenseIds) => {
      const wanted = new Set(expenseIds);
      return pickFirstReceipts(
        [...this.expReceipts.values()]
          .filter((r): r is ExpenseReceiptRecord & { expenseId: string } => r.expenseId !== null && wanted.has(r.expenseId) && r.organizationId === organizationId && r.status === 'READY' && !r.deletedAt)
          .sort(compareByCreatedAtThenId),
      );
    },
    papersOnExpenses: async (organizationIds, expenseIds) => {
      const wanted = new Set(expenseIds);
      return this.papersOf(organizationIds, (r) => wanted.has(r.expenseId!));
    },
    papersCarrying: async (organizationIds, keys) => {
      const wanted = new Set(keys.filter((k) => /\d/.test(k)));
      return this.papersOf(organizationIds, (r) => carriesNumber(r.suggested, wanted));
    },
    countReadyByExpenseIds: async (organizationIds, expenseIds) => {
      const counts = new Map<string, number>();
      for (const r of this.expReceipts.values()) {
        if (r.expenseId === null || !organizationIds.includes(r.organizationId) || !expenseIds.includes(r.expenseId) || r.status !== 'READY' || r.deletedAt) continue;
        counts.set(r.expenseId, (counts.get(r.expenseId) ?? 0) + 1);
      }
      return counts;
    },
    list: async (organizationId, filter, page) => {
      // MUT-1335 (ADR-463): the invoice date, derived on read with the rule Postgres's trigger keeps stored.
      const withDate = (r: ExpenseReceiptRecord) => ({
        ...r,
        invoiceOn: receiptInvoiceOn(r, { bill: r.billId ? this.billMap.get(r.billId) ?? null : null, expense: r.expenseId ? this.exps.get(r.expenseId) ?? null : null }),
      });
      const cursor = page.cursor ? { createdAt: page.cursor.createdAt, id: page.cursor.id, invoiceOn: page.cursor.invoiceOn ?? null } : null;
      const matching = [...this.expReceipts.values()]
        .filter(
          (r) =>
            r.organizationId === organizationId &&
            r.status === 'READY' &&
            !r.deletedAt &&
            (!filter.filingStatus || r.filingStatus === filter.filingStatus) &&
            (filter.unknown === undefined || filter.unknown === Boolean(r.unknownAt)) &&
            uploadedBy(r, filter) &&
            (!filter.ids || filter.ids.includes(r.id)) &&
            (!filter.from || r.receivedOn >= filter.from) &&
            (!filter.to || r.receivedOn <= filter.to),
        )
        .map(withDate)
        .filter(
          (r) =>
            (!filter.invoiceNone || r.invoiceOn === null) &&
            (!(filter.invoiceFrom || filter.invoiceTo) || (r.invoiceOn !== null && (!filter.invoiceFrom || r.invoiceOn >= filter.invoiceFrom) && (!filter.invoiceTo || r.invoiceOn <= filter.invoiceTo))),
        );
      const rows = matching.filter((r) => !cursor || compareInLibrary(page.sort, r, cursor) > 0).sort((a, b) => compareInLibrary(page.sort, a, b));
      // MUT-258: a FILED row carries its live expense's summary, as Prisma's include does.
      const items = rows.slice(0, page.limit).map((r) => {
        const e = r.expenseId ? this.exps.get(r.expenseId) : undefined;
        const expense = e && !e.deletedAt && e.organizationId === organizationId ? { vendor: e.vendor, title: e.title, amountMinor: e.amountMinor, currency: e.currency, occurredOn: e.occurredOn, categoryId: e.categoryId } : null;
        return { ...r, expense };
      });
      const last = items[items.length - 1];
      const nextCursor = rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id, ...(page.sort ? { sort: page.sort, invoiceOn: last.invoiceOn } : {}) } : null;
      return { items, nextCursor, ...(page.cursor ? {} : { matchingCount: matching.length }) };
    },
    setThumbnail: async (id, outcome, at) => {
      const r = this.expReceipts.get(id);
      if (!r || r.deletedAt || r.thumbnailStatus) return false;
      this.expReceipts.set(id, { ...r, thumbnailStatus: outcome.status, thumbnailKey: outcome.status === 'READY' ? outcome.key : null, thumbnailAt: at });
      return true;
    },
    listThumbnailBacklog: async (limit) =>
      [...this.expReceipts.values()]
        .filter((r) => r.status === 'READY' && !r.deletedAt && r.scanStatus === 'CLEAN' && !r.thumbnailStatus)
        .sort((a, b) => (a.scannedAt?.getTime() ?? 0) - (b.scannedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))
        .slice(0, limit)
        .map((r) => ({ ...r })),
    countByFilingStatus: async (organizationId, scope) => {
      const counts = { toReview: 0, filed: 0 };
      for (const r of this.expReceipts.values()) {
        if (r.organizationId !== organizationId || r.status !== 'READY' || r.deletedAt || !uploadedBy(r, scope)) continue;
        if (r.filingStatus === 'TO_REVIEW') counts.toReview += 1;
        else counts.filed += 1;
      }
      return counts;
    },
    toReviewByInvoiceMonth: async (organizationId, { from, to }) => {
      const days = [...this.expReceipts.values()]
        .filter((r) => r.organizationId === organizationId && r.status === 'READY' && !r.deletedAt && r.filingStatus === 'TO_REVIEW' && !r.unknownAt)
        .map((r) => receiptInvoiceOn(r, { bill: null, expense: null }));
      return { months: tallyMonths(days.filter((d): d is string => d !== null && d >= from && d <= to)), undated: days.filter((d) => d === null).length };
    },
    countPendingSince: async (organizationId, since) =>
      [...this.expReceipts.values()].filter((r) => r.organizationId === organizationId && r.status === 'PENDING_UPLOAD' && !r.deletedAt && r.createdAt >= since).length,
    unfinishedUploadsBefore: async (before, limit) =>
      [...this.expReceipts.values()]
        .filter((r) => r.status === 'PENDING_UPLOAD' && !r.deletedAt && r.createdAt < before)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((r) => ({ id: r.id, organizationId: r.organizationId, storageKey: r.storageKey })),
    dropUnfinishedUpload: async (organizationId, id, at) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId || r.status !== 'PENDING_UPLOAD' || r.deletedAt) return false;
      r.deletedAt = at;
      return true;
    },
    setSuggested: async (organizationId, id, expectedVersion, suggested) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId || r.deletedAt) return { kind: 'not_found' };
      if (r.filingStatus === 'FILED') return { kind: 'filed' };
      if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
      r.suggested = fillAbsent(r.suggested, suggested).merged;
      applyReaderKind(r);
      r.version += 1;
      return { kind: 'updated', record: { ...r } };
    },
    countUnknown: async (organizationId) => [...this.expReceipts.values()].filter((r) => r.organizationId === organizationId && r.status === 'READY' && !r.deletedAt && r.filingStatus === 'TO_REVIEW' && r.unknownAt).length,
    setUnknown: async (organizationId, id, expectedVersion, at) => this.writeToReviewReceipt(organizationId, id, expectedVersion, () => ({ unknownAt: at })),
    setParty: async (organizationId, id, expectedVersion, party) => this.writeToReviewReceipt(organizationId, id, expectedVersion, (r) => ({ suggested: withParty(r.suggested, party), unknownAt: null })),
    setDraft: async (organizationId, id, expectedVersion, draft) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId || r.deletedAt) return { kind: 'not_found' };
      if (r.filingStatus === 'FILED') return { kind: 'filed' };
      if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
      r.draft = { ...r.draft, ...draft };
      r.version += 1;
      return { kind: 'updated', record: { ...r } };
    },
    setDocumentKind: async (organizationId, id, expectedVersion, kind) => {
      const r = this.expReceipts.get(id);
      if (!r || r.organizationId !== organizationId || r.deletedAt) return { kind: 'not_found' };
      if (r.filingStatus === 'FILED') return { kind: 'filed' };
      if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
      Object.assign(r, { documentKind: kind, documentKindSource: 'PERSON' });
      r.version += 1;
      return { kind: 'updated', record: { ...r } };
    },
    fileAsExpense: async (params, at) => {
      const r = this.expReceipts.get(params.receiptId);
      const refused = toReviewRefusal(r, params.organizationId);
      if (refused || !r) return refused ?? { kind: 'not_found' };
      // A failed insert (e.g. a category deleted since the route checked, or the cheque's) throws before the receipt is touched.
      const expense = await this.expenses.create(params.expense, at, { cheque: params.cheque });
      r.expenseId = expense.id;
      r.filingStatus = 'FILED';
      r.approved = params.approved;
      r.approvedAt = at;
      r.approvedByUserId = params.userId;
      if (params.suggested) r.suggested = fillAbsent(r.suggested, params.suggested).merged;
      r.version += 1;
      return { kind: 'filed', expense, receipt: { ...r } };
    },
    fileAsExpenseWithPair: async (params, at) => {
      // Every refusal is decided before anything is written (the memory store's stand-in for the one transaction).
      const r = this.expReceipts.get(params.receiptId);
      const refused = toReviewRefusal(r, params.organizationId);
      if (refused || !r) return refused ?? { kind: 'not_found' };
      const others: ExpenseReceiptRecord[] = [];
      for (const id of [...params.fileWith.receiptIds].sort()) {
        const other = this.expReceipts.get(id);
        const otherRefused = toReviewRefusal(other, params.organizationId);
        if (otherRefused || !other) return { kind: 'pair_refused', receiptId: id, reason: otherRefused?.kind ?? 'not_found' };
        others.push(other);
      }
      if (1 + others.length > params.fileWith.maxReceipts) return { kind: 'pair_refused', receiptId: others[others.length - 1]!.id, reason: 'too_many_receipts' };
      if ((await this.booksCheck.getFinding(params.organizationId, params.fileWith.findingId))?.status !== 'OPEN') return { kind: 'finding_stale' };
      const filed = await this.expenseReceipts.fileAsExpense(params, at);
      if (filed.kind !== 'filed') return filed;
      for (const other of others) {
        other.expenseId = filed.expense.id;
        other.filingStatus = 'FILED';
        other.version += 1;
      }
      const inverse = others.map((o) => ({ op: 'unfile' as const, receiptId: o.id, expenseId: filed.expense.id, version: o.version }));
      await this.booksCheck.markApplied(params.fileWith.findingId, { at, userId: params.userId, inverse });
      return { ...filed, others: others.map((o) => ({ ...o })) };
    },
    fileOntoExpense: async (params) => {
      const r = this.expReceipts.get(params.receiptId);
      const refused = toReviewRefusal(r, params.organizationId);
      if (refused || !r) return refused ?? { kind: 'not_found' };
      const expense = await this.expenses.getById(params.organizationId, params.expenseId);
      if (!expense) return { kind: 'expense_not_found' };
      if ((await this.expenseReceipts.listByExpense(params.organizationId, expense.id)).length >= params.maxReceipts) return { kind: 'too_many_receipts' };
      r.expenseId = expense.id;
      r.filingStatus = 'FILED';
      // An earlier approval keeps the reading it was made against (the edit-rate pair).
      if (params.suggested && !r.approved) r.suggested = fillAbsent(r.suggested, params.suggested).merged;
      r.version += 1;
      return { kind: 'filed', expense, receipt: { ...r } };
    },
    refile: async (params) => {
      // No await between the checks and the write: the memory store's stand-in for the transaction's locks.
      const r = this.expReceipts.get(params.receiptId);
      if (!r || r.organizationId !== params.organizationId || r.deletedAt) return { kind: 'not_found' };
      const target = params.expenseId ? this.exps.get(params.expenseId) : undefined;
      if (params.expenseId && (!target || target.organizationId !== params.organizationId || target.deletedAt)) return { kind: 'expense_not_found' };
      if (r.status !== 'READY') return { kind: 'not_ready' };
      const fromExpenseId = r.expenseId;
      if (fromExpenseId === params.expenseId) return { kind: 'refiled', receipt: { ...r }, fromExpenseId, changed: false };
      const source = fromExpenseId ? this.exps.get(fromExpenseId) : undefined;
      this.assertOpenMonths(params.organizationId, [source && !source.deletedAt ? source.occurredOn : null, target?.occurredOn]);
      if (target) {
        let held = 0;
        for (const other of this.expReceipts.values()) {
          if (other.organizationId === params.organizationId && other.expenseId === target.id && other.status === 'READY' && !other.deletedAt) held += 1;
        }
        if (held >= params.maxReceipts) return { kind: 'too_many_receipts' };
      }
      r.expenseId = target ? target.id : null;
      Object.assign(r, target ? { filingStatus: 'FILED' } : backToReview(r));
      r.version += 1;
      return { kind: 'refiled', receipt: { ...r }, fromExpenseId, changed: true };
    },
    moveToProfile: async (params) => {
      const r = this.expReceipts.get(params.receiptId);
      const refused = toReviewRefusal(r, params.organizationId);
      if (refused || !r) return refused ?? { kind: 'not_found' };
      const previousStorageKey = r.storageKey;
      Object.assign(r, { organizationId: params.targetOrganizationId, storageKey: params.storageKey, approved: null, approvedAt: null, approvedByUserId: null, draft: null, ...backToReview(r) }, rescanFields(r), thumbnailFields(r));
      r.version += 1;
      return { kind: 'moved', receipt: { ...r }, previousStorageKey };
    },
    completeOnExpense: async (params, at) => {
      // Same order as Prisma: the expense first, so a deleted expense answers expense_not_found even when the delete
      // removed its receipts too.
      const expense = await this.expenses.getById(params.organizationId, params.expenseId);
      if (!expense) return { kind: 'expense_not_found' };
      // From here to the flip there is no await, so two calls can't interleave between the count and the write
      // (the memory store's stand-in for the expense lock).
      const r = this.expReceipts.get(params.receiptId);
      if (!r || r.organizationId !== params.organizationId || r.expenseId !== expense.id || r.deletedAt) return { kind: 'receipt_not_found' };
      if (r.status === 'READY') return { kind: 'already_ready', receipt: { ...r } };
      let held = 0;
      for (const other of this.expReceipts.values()) {
        if (other.organizationId === params.organizationId && other.expenseId === expense.id && other.status === 'READY' && !other.deletedAt) held += 1;
      }
      if (held >= params.maxReceipts) return { kind: 'too_many_receipts' };
      if (params.usage) this.refuseAtScanCap(params.usage, at);
      r.status = 'READY';
      r.completedAt = at;
      if (params.generation) Object.assign(r, { objectGeneration: params.generation });
      if (params.usage) this.usage.recordNow(usageEvent(params.usage, { kind: 'SCAN', detail: 'EXPENSE', entityKey: r.id, organizationId: params.organizationId }, at), hardCapOf(params.usage.plan, 'SCANS', params.usage.caps, params.usage.limits));
      return { kind: 'completed', receipt: { ...r } };
    },
    editRates: async (range) =>
      editRatesOf(
        [...this.expReceipts.values()].flatMap((r) => (r.approved && r.approvedAt && r.approvedAt >= range.from && r.approvedAt < range.to ? [{ suggested: r.suggested, approved: r.approved, aiRecheck: r.aiRecheck ?? null }] : [])),
      ),
  };


  // ---- MUT-270: the entries feed -------------------------------------------

  // ---- MUT-735 (ADR-281): usage metering ----
  readonly usage = new MemoryUsage(() => limitsOf(this, new Date()));

  // ---- MUT-580 (ADR-374): partner links and referrals ----
  readonly partners: MemoryPartners = new MemoryPartners(
    (userId) => this.people.has(userId),
    (audit, at) => this.pushEvents(audit, at),
    async (range) => this.partnerReportFacts(range),
  );

  // ---- MUT-1072 (epic MUT-1067): receipts-by-email senders ----
  readonly receiptEmailSenders: MemoryReceiptEmailSenders = new MemoryReceiptEmailSenders(
    (userId) => this.people.has(userId),
    (organizationId) => this.orgs.has(organizationId),
  );

  // ---- MUT-980 (epic MUT-977): accountant message templates ----
  readonly accountantMessageTemplates: MemoryAccountantMessageTemplates = new MemoryAccountantMessageTemplates((userId) => this.people.has(userId));

  // ---- MUT-981 (epic MUT-977): accountant messages: sends, what clients read, deliveries, mutes ----
  readonly accountantMessages: MemoryAccountantMessages = new MemoryAccountantMessages({
    usage: this.usage,
    personExists: (userId) => this.people.has(userId),
    organizationExists: (organizationId) => this.orgs.has(organizationId),
    // MUT-1711: the threads its messages move onto, and a reader's language.
    support: () => this.support,
    personLocale: (userId) => this.people.get(userId)?.locale,
  });

  // ---- MUT-992 (epic MUT-989): employees, their checklist and their files (in `files`, like Postgres's attachments) ----
  /** MUT-1882 (ADR-543): the people directory; payroll's employees are its rows. */
  readonly directory: MemoryPeople = new MemoryPeople((rows, at) => {
    for (const event of rows) this.events.push({ id: randomUUID(), createdAt: at, ...event });
  }, (event) => this.partnerEventRows.record(event));
  /** MUT-2496: what is owed to Makhzan of them. */
  readonly paperCopies: MemoryPaperCopies = new MemoryPaperCopies(this.orgs, () => this.businessPapers.source, (rows, at) => this.pushEvents(rows, at));
  /** MUT-2012: business papers over the same files map. */
  readonly businessPapers: MemoryBusinessPapers = new MemoryBusinessPapers(this.files, this.orgs, this.paperCopies);
  /** MUT-2398: document requests through Makhzan over the same files map. */
  readonly documentRequests: MemoryDocumentRequests = new MemoryDocumentRequests(this.files, this.orgs, this.businessPapers);
  /** MUT-2689: saved document lists and batches. */
  readonly documentRequestBatches: MemoryDocumentRequestBatches = new MemoryDocumentRequestBatches(this.orgs, this.documentRequests);
  /** MUT-2323: collection files' decisions and their evidence (files in the shared files map). */
  readonly collectionCases: MemoryCollectionCases = new MemoryCollectionCases(this.custs);
  readonly caseEvidence: MemoryCaseEvidence = new MemoryCaseEvidence(this.files, this.custs);
  /** MUT-2008: repeat schedules and their occurrence facts. */
  readonly repeatSchedules: MemoryRepeatSchedules = new MemoryRepeatSchedules();
  readonly quoteDrafts: MemoryQuoteDrafts = new MemoryQuoteDrafts();
  readonly search: SearchRepository = memorySearch({
    customers: this.custs,
    projects: this.projs,
    vendors: this.vendorMap,
    vendorNames: this.vendorNames,
    expenses: this.exps,
    bills: this.billMap,
    receivables: this.recs,
    documents: this.issuedDocMap,
    drafts: (organizationId) => this.quoteDrafts.list(organizationId),
    cheques: () => [...this.chequeMap.values()].map((c) => this.chequeRow(c)),
    hasReceipt: (expenseId) => this.hasReadyReceipt(expenseId),
  });

  readonly payroll: MemoryPayroll = new MemoryPayroll(
    this.files,
    (rows, at) => {
      for (const event of rows) this.events.push({ id: randomUUID(), createdAt: at, ...event });
    },
    () => this.events,
    this.directory,
    (employeeId) => {
      this.form101.dropEmployee(employeeId);
      this.payrollHoursRows.dropEmployee(employeeId);
    },
    {
      expense: (id) => this.salaryExpenseView(this.exps.get(id)),
      expensesOf: (organizationId) => [...this.exps.values()].filter((e) => e.organizationId === organizationId).flatMap((e) => this.salaryExpenseView(e) ?? []),
    },
  );

  /** MUT-2431 (ADR-780): months of hours filed to an accountant's access, sealed. */
  private readonly payrollHoursRows = memoryPayrollHours({
    employee: (id) => this.directory.rows.get(id),
    livePayslip: (organizationId, employeeId, month, scanning) => this.payroll.livePayslipFacts(organizationId, employeeId, month, scanning),
    payslipFiledAt: (payslipId) => this.payroll.payslipFiledAt(payslipId),
    grantActive: (grantId, organizationId) => {
      const grant = this.accountantGrantMap.get(grantId);
      return grant?.organizationId === organizationId && grant.status === 'ACTIVE';
    },
    connected: (organizationId, provider) => [...this.ints.values()].some((i) => i.organizationId === organizationId && i.provider === provider && i.status === 'CONNECTED'),
    audit: (rows, at) => this.pushEvents([...rows], at),
    auditRows: (organizationId) => this.events.filter((e) => e.organizationId === organizationId),
    record: (event) => this.partnerEventRows.record(event),
  });
  readonly payrollHours: PayrollHoursRepository = this.payrollHoursRows.repository;

  /** MUT-1575: a live expense as payroll's memory repository reads it (the Postgres joins, in memory). */
  private salaryExpenseView(e: ExpenseRecord | undefined) {
    if (!e || e.deletedAt) return undefined;
    return { id: e.id, organizationId: e.organizationId, occurredOn: e.occurredOn, amountMinor: e.amountMinor, currency: e.currency, approval: e.approval ?? 'APPROVED', paidWith: e.paidWith ?? null, billPaymentId: e.billPaymentId ?? null, categoryName: e.categoryId ? (this.expCats.get(e.categoryId)?.name ?? null) : null };
  }

  /** MUT-1901 (epic MUT-1884): Form 101 versions, children, attachments (hosted only: never in `snapshot()`). */
  readonly form101: MemoryForm101 = new MemoryForm101(async (organizationId, employeeId) => (await this.payroll.getEmployee(organizationId, employeeId)) !== null, this.files);

  // ---- MUT-507 (epic MUT-1294): the invoice inbox (hosted only: never in `snapshot()`) ----
  readonly incomeInvoices: MemoryIncomeInvoices = new MemoryIncomeInvoices(this.usage, (organizationId, query) => this.incomeInvoiceMatchFacts(organizationId, query), () => this.custs.values());

  // ---- MUT-507 slice 5: approving inbox items into income (hosted only: never in `snapshot()`) ----
  /** The profile's walk-in client (`walk_in_customers`), by organization. */
  private readonly walkInCustomers = new Map<string, string>();

  readonly incomeInvoiceApprovals: IncomeInvoiceApprovalRepository = {
    approve: async (input) => this.approveIncomeInvoicesNow(input),
    undoDaily: async (input) => this.undoDailyTotalNow(input),
    walkInCustomerOf: async (organizationId) => this.walkInCustomers.get(organizationId) ?? null,
  };

  /**
   * The memory store's approval: no await anywhere, and every check before the first write (it has no rollback), so a
   * refusal writes nothing and two approvals of one item can't interleave. The same rules as `approveIncomeInvoicesTx`.
   */
  private approveIncomeInvoicesNow(input: ApproveIncomeInvoicesInput): ApproveIncomeInvoicesResult {
    const { organizationId, write, at } = input;
    const refused = (reason: InboxApprovalRefusal, details?: JsonObject): ApproveIncomeInvoicesResult => ({ kind: 'refused', reason, ...(details ? { details } : {}) });
    const rows: IncomeInvoiceRecord[] = [];
    for (const item of input.items) {
      const row = this.incomeInvoices.row(item.invoiceId);
      if (!row || row.organizationId !== organizationId) return refused('NOT_FOUND', { invoiceId: item.invoiceId });
      if (row.status !== 'TO_REVIEW' && row.status !== 'APPROVED') return refused('NOT_REVIEWABLE', { invoiceId: item.invoiceId, status: row.status });
      rows.push(row);
    }
    const before = rows.filter((r) => r.status === 'APPROVED');
    if (before.length === rows.length) return { kind: 'already_approved', outcome: before[0]?.outcome ? structuredClone(before[0].outcome) : null };
    if (before.length > 0) return refused('NOT_REVIEWABLE', { status: 'APPROVED' });
    // MUT-507 review: each item as the approval read it (the claim's pin in Postgres).
    for (const [i, row] of rows.entries()) {
      const expected = input.items[i]!.expected;
      if (expected && !matchesExpected(row, expected)) return refused('STALE', { invoiceId: row.id, version: row.version });
    }
    // MUT-507 review: the number again (`assertInboxNumberNewTx`): a live link with it, or an approved credit note.
    if (!input.allowDuplicate) {
      for (const item of input.items) {
        const same = this.incomeInvoiceMatchFacts(organizationId, { number: item.number, receivableIds: [], paymentIds: [], customerIds: [] }).sameNumber;
        if (same) return { kind: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', details: { number: item.number }, entry: { kind: same.entryKind, id: same.entryId } };
        const credited = write.action === 'credit' ? this.incomeInvoices.approvedCreditNote(organizationId, item.number, input.items.map((x) => x.invoiceId)) : null;
        if (credited) return { kind: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', details: { number: item.number }, ...(credited.receivableId ? { entry: { kind: 'OWED' as const, id: credited.receivableId } } : {}) };
      }
    }
    for (const row of rows) {
      if (row.storageKey === '') return refused('NOT_FOUND', { invoiceId: row.id });
      if (input.requireClean && row.scanStatus !== 'CLEAN') return refused('NOT_SCANNED', { invoiceId: row.id, scanStatus: row.scanStatus });
    }

    // The entry the approval writes on, checked as the Postgres transaction checks it under the row lock.
    const owedOf = (receivableId: string, currency: string): { owed: ReceivableRecord } | { refusal: ApproveIncomeInvoicesResult } => {
      const r = this.recs.get(receivableId);
      if (!r || r.organizationId !== organizationId) return { refusal: refused('ENTRY_NOT_FOUND') };
      if (r.deletedAt) return { refusal: refused('ENTRY_NOT_OPEN') };
      if (r.origin === 'ISSUED_DOCUMENT') return { refusal: refused('ISSUED_HERE') };
      if (r.currency !== currency) return { refusal: refused('CURRENCY_MISMATCH') };
      const documented = [...this.issuedDocMap.values()].find((d) => d.organizationId === organizationId && d.receivableId === receivableId && d.docType !== 'CREDIT_NOTE' && d.docType !== 'PAYMENT_REQUEST');
      return documented ? { refusal: refused('HAS_DOCUMENT', { documentId: documented.id }) } : { owed: r };
    };
    const liveLink = (entryKind: ExternalEntryKind, entryId: string, part: boolean) =>
      [...this.externalInvoiceMap.values()].find((x) => x.organizationId === organizationId && x.entryKind === entryKind && x.entryId === entryId && !x.removedAt && (!part || !x.part));
    let owed: ReceivableRecord | null = null;
    let customerId: string | null = null;
    switch (write.action) {
      case 'attach': {
        if (write.entryKind === 'OWED') {
          const found = owedOf(write.entryId, write.currency);
          if ('refusal' in found) return found.refusal;
          owed = found.owed;
        } else {
          const p = this.pays.get(write.entryId);
          if (!p || p.organizationId !== organizationId) return refused('ENTRY_NOT_FOUND');
          if (p.status !== 'POSTED') return refused('ENTRY_NOT_OPEN');
          if (p.origin === 'ISSUED_DOCUMENT') return refused('ISSUED_HERE');
          if (p.currency !== write.currency) return refused('CURRENCY_MISMATCH');
          const documented = [...this.issuedDocMap.values()].find((d) => d.organizationId === organizationId && d.paymentId === p.id && (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT'));
          if (documented) return refused('HAS_DOCUMENT', { documentId: documented.id });
        }
        const live = liveLink(write.entryKind, write.entryId, false);
        if (live) return refused('EXTERNAL_INVOICE_EXISTS', { externalInvoiceId: live.id, entryKind: write.entryKind, entryId: write.entryId });
        break;
      }
      case 'settle':
      case 'credit': {
        const found = owedOf(write.receivableId, write.action === 'settle' ? write.payment.currency : write.currency);
        if ('refusal' in found) return found.refusal;
        if (found.owed.origin !== 'ADJUSTMENT') return refused(write.action === 'settle' ? 'ENTRY_NOT_OPEN' : 'ENTRY_NOT_FOUND');
        if (found.owed.status !== 'OPEN') return refused('ENTRY_NOT_OPEN');
        const amount = write.action === 'settle' ? write.payment.amountMinor : write.credit.amountMinor;
        if (outstanding(found.owed) < amount) return refused('EXCEEDS_OUTSTANDING', { outstandingMinor: outstanding(found.owed).toString() });
        owed = found.owed;
        break;
      }
      case 'add':
      case 'daily': {
        if (write.customer.kind === 'existing') {
          const c = this.custs.get(write.customer.customerId);
          if (!c || c.organizationId !== organizationId) return refused('CUSTOMER_NOT_FOUND');
          customerId = c.id;
        }
        if (write.customer.kind === 'find_or_create') {
          // MUT-507 review: `inboxCustomerTx`'s lookup; a client it doesn't find is created with the writes below.
          const { taxId, name } = write.customer;
          const active = [...this.custs.values()].filter((c) => c.organizationId === organizationId && c.status === 'ACTIVE' && !isWalkInSalesCustomer(organizationId, c.id)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
          customerId = (taxId ? active.find((c) => c.taxId === taxId)?.id : undefined) ?? null;
          if (!customerId && !name) return refused('CUSTOMER_REQUIRED_FOR_OWED');
          customerId ??= clientByName(active.slice(0, CLIENT_NAME_SCAN_MAX).map((c) => ({ id: c.id, name: c.name, taxId: c.taxId ?? null })), name, taxId);
          if (!customerId && write.customer.findOnly) return refused('CUSTOMER_NOT_FOUND');
        }
        if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('customers.organizationId');
        break;
      }
    }
    const payment = write.action === 'settle' || write.action === 'add' || write.action === 'daily' ? write.payment : null;
    if (payment?.clientRequestKey && [...this.pays.values()].some((p) => p.organizationId === organizationId && p.clientRequestKey === payment.clientRequestKey)) throw new UniqueViolation('payments.clientRequestKey');

    // Every check passed: the writes, none of which can fail now.
    for (const [i, row] of rows.entries()) {
      const edited = input.items[i]!.edited;
      Object.assign(row, { status: 'APPROVED', approvedAt: at, approvedByUserId: input.userId, approvedNumber: input.items[i]!.number, version: row.version + 1, ...(edited !== undefined ? { edited: structuredClone(edited) } : {}) });
    }
    let createdCustomerId: string | null = null;
    const newCustomer = (fields: Omit<CreateCustomerInput, 'organizationId'>): string => {
      const record: CustomerRecord = { id: randomUUID(), organizationId, ...fields, vatTreatment: fields.vatTreatment ?? null, taxId: fields.taxId ?? null, address: fields.address ?? null, country: fields.country ?? null, documentsPreference: null, kind: fields.kind ?? 'PERSON', contactName: fields.contactName ?? null, status: 'ACTIVE', archivedAt: null, version: 1, createdAt: at, updatedAt: at };
      this.custs.set(record.id, record);
      createdCustomerId = record.id;
      return record.id;
    };
    if (write.action === 'add' || write.action === 'daily') {
      if (write.customer.kind === 'new') customerId = newCustomer(write.customer.customer);
      else if (write.customer.kind === 'find_or_create' && !customerId) customerId = newCustomer({ name: write.customer.name, email: null, phone: null, notes: null, taxId: write.customer.taxId });
      else if (write.customer.kind === 'walk_in') {
        const marked = this.walkInCustomers.get(organizationId);
        customerId = marked ?? newCustomer({ name: write.customer.name, email: null, phone: null, notes: null });
        if (!marked) this.walkInCustomers.set(organizationId, customerId);
      }
    }
    const paymentOf = (fields: InboxPaymentFields, payer: string | null, receivable: ReceivableRecord) =>
      this.insertPayment({ ...fields, organizationId, customerId: payer, projectId: null, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations: [{ receivableId: receivable.id, amountMinor: fields.amountMinor }] }, at).payment;
    const links: string[] = [];
    const attach = (item: InboxApprovalItem, row: IncomeInvoiceRecord, owner: { customerId: string | null; paymentId: string | null }) => {
      this.files.set(row.attachmentId, {
        id: row.attachmentId, organizationId, kind: 'INVOICE', filename: row.filename, mimeType: row.mimeType, sizeBytes: row.sizeBytes, storageKey: row.storageKey, ...owner, projectId: null,
        invoiceNumber: item.number, invoiceDate: item.documentDate, uploadedByKeyId: null, requestId: input.requestId, status: 'READY', createdAt: at, completedAt: at, deletedAt: null,
        scanStatus: row.scanStatus, objectGeneration: row.objectGeneration, scanAttempts: row.scanAttempts, scanQueuedAt: row.scanQueuedAt, scannedAt: row.scannedAt, scanEngine: row.scanEngine, scanLeaseUntil: null,
      });
    };
    const link = (item: InboxApprovalItem, row: IncomeInvoiceRecord, entryKind: ExternalEntryKind, entryId: string, part = false) => {
      const record: ExternalInvoiceRecord = { id: randomUUID(), organizationId, entryKind, entryId, attachmentId: row.attachmentId, number: item.number, documentDate: item.documentDate, createdByUserId: input.userId, createdAt: at, removedAt: null, part, docType: item.docType };
      this.externalInvoiceMap.set(record.id, record);
      links.push(record.id);
    };
    const [item, row] = [input.items[0]!, rows[0]!];
    let outcome: IncomeInvoiceOutcome;
    switch (write.action) {
      case 'attach':
        attach(item, row, write.entryKind === 'OWED' ? { customerId: owed!.customerId, paymentId: null } : { customerId: null, paymentId: write.entryId });
        link(item, row, write.entryKind, write.entryId);
        outcome = write.entryKind === 'OWED' ? { action: 'attach', receivableId: write.entryId } : { action: 'attach', paymentId: write.entryId };
        break;
      case 'settle': {
        const paid = paymentOf(write.payment, owed!.customerId, owed!);
        attach(item, row, { customerId: null, paymentId: paid.id });
        link(item, row, 'RECEIVED', paid.id);
        outcome = { action: 'settle', receivableId: owed!.id, paymentId: paid.id, customerId: owed!.customerId };
        break;
      }
      case 'credit': {
        const credit: CreditRecord = { id: randomUUID(), organizationId, receivableId: owed!.id, ...write.credit, reasonCode: write.credit.reasonCode ?? null, createdAt: at };
        this.credits.set(credit.id, credit);
        owed!.creditedMinor += credit.amountMinor;
        settle(owed!);
        attach(item, row, { customerId: owed!.customerId, paymentId: null });
        outcome = { action: 'credit', receivableId: owed!.id, creditId: credit.id, customerId: owed!.customerId };
        break;
      }
      case 'add':
      case 'daily': {
        const f = write.receivable;
        const receivable = this.newReceivable({
          organizationId, customerId: customerId!, projectId: f.projectId, agreementId: null, origin: 'ADJUSTMENT', originId: null, currency: f.currency, netMinor: f.netMinor, vatMinor: f.vatMinor, grossMinor: f.grossMinor,
          vatTreatment: f.vatTreatment, vatRateBasisPoints: f.vatRateBasisPoints, dueDate: f.dueDate, postingDate: f.postingDate, postedAt: f.postedAt, title: f.title, createdByUserId: f.createdByUserId,
        });
        const paid = write.payment ? paymentOf({ ...write.payment, amountMinor: receivable.grossMinor }, customerId, receivable) : null;
        for (const [i, original] of input.items.entries()) {
          attach(original, rows[i]!, paid ? { customerId: null, paymentId: paid.id } : { customerId, paymentId: null });
          link(original, rows[i]!, 'OWED', receivable.id, write.action === 'daily');
          if (paid) link(original, rows[i]!, 'RECEIVED', paid.id, write.action === 'daily');
        }
        outcome = { action: write.action, receivableId: receivable.id, ...(paid ? { paymentId: paid.id } : {}), customerId: customerId! };
        break;
      }
    }
    for (const r of rows) r.outcome = structuredClone(outcome);
    const made: InboxApprovalMade = { outcome, createdCustomerId, externalInvoiceIds: links };
    for (const [i, event] of input.audit(made).entries()) this.events.push({ id: randomUUID(), ...event, createdAt: new Date(at.getTime() + i) });
    return { kind: 'approved', made, records: rows.map((r) => structuredClone(r)) };
  }

  /** MUT-2793: `undoDailyTotalTx`'s rules; every check before the first write. */
  private undoDailyTotalNow(input: UndoDailyTotalInput): UndoDailyTotalResult {
    const { organizationId, receivableId, at } = input;
    const links = [...this.externalInvoiceMap.values()].filter((x) => x.organizationId === organizationId && x.entryKind === 'OWED' && x.entryId === receivableId && x.part);
    const receivable = this.recs.get(receivableId);
    if (links.length === 0 || !receivable || receivable.organizationId !== organizationId) return { kind: 'not_found' };
    const attachmentIds = new Set(links.map((l) => l.attachmentId));
    const rows = this.incomeInvoices.allRows().filter((r) => r.organizationId === organizationId && attachmentIds.has(r.attachmentId)).sort((a, b) => (a.id < b.id ? -1 : 1));
    const records = () => rows.map((r) => structuredClone(r));
    if (receivable.deletedAt && links.every((l) => l.removedAt)) return { kind: 'already_undone', records: records() };
    const allocations = [...this.allocs.values()].filter((a) => a.receivableId === receivableId && !a.releasedAt);
    const payments = allocations.map((a) => this.pays.get(a.paymentId)!);
    const paymentIds = new Set(payments.map((p) => p.id));

    const document = [...this.issuedDocMap.values()].some(
      (d) => d.organizationId === organizationId && (d.receivableId === receivableId || (d.paymentId !== null && paymentIds.has(d.paymentId)) || (d.paymentLines ?? []).some((l) => l.paymentId !== null && l.paymentId !== undefined && paymentIds.has(l.paymentId))),
    );
    const invoice = [...this.externalInvoiceMap.values()].some((x) => x.organizationId === organizationId && !x.part && !x.removedAt && (x.entryId === receivableId || paymentIds.has(x.entryId)));
    if (document || invoice) return { kind: 'refused', reason: 'INVOICED' };

    const payment = payments[0];
    const asApproved =
      !receivable.deletedAt && receivable.version === AS_APPROVED_VERSION && receivable.creditedMinor === 0n && (receivable.writtenOffMinor ?? 0n) === 0n &&
      allocations.length === 1 && payment !== undefined && payment.status === 'POSTED' && payment.version === AS_APPROVED_VERSION && !payment.statementConfirmId && !payment.statementLinkConfirmId &&
      links.every((l) => !l.removedAt) && rows.length === links.length && rows.every((r) => r.status === 'APPROVED' && r.outcome?.receivableId === receivableId);
    if (!asApproved) return { kind: 'refused', reason: 'ENTRY_CHANGED' };
    this.assertOpenMonths(organizationId, [receivable.postingDate, payment.receivedOn]);

    this.reverseNow(payment, CAPTURE_UNDO_REASON, null, at);
    Object.assign(receivable, { deletedAt: at });
    for (const x of this.externalInvoiceMap.values()) if (x.organizationId === organizationId && x.part && !x.removedAt && (x.entryId === receivableId || x.entryId === payment.id)) x.removedAt = at;
    for (const id of attachmentIds) {
      const file = this.files.get(id);
      if (file) file.deletedAt = at;
    }
    for (const row of rows) Object.assign(row, { status: 'TO_REVIEW', outcome: null, approvedAt: null, approvedByUserId: null, approvedNumber: null, version: row.version + 1 });
    for (const [i, event] of input.audit({ invoiceIds: rows.map((r) => r.id), paymentId: payment.id }).entries()) this.events.push({ id: randomUUID(), ...event, createdAt: new Date(at.getTime() + i) });
    return { kind: 'undone', records: records() };
  }

  /** MUT-507 slice 4: `incomeInvoices.matchFacts` over this store's links, issued documents and customers. */
  private incomeInvoiceMatchFacts(organizationId: string, query: IncomeInvoiceMatchFactsQuery): IncomeInvoiceMatchFacts {
    const receivableIds = new Set(query.receivableIds);
    const paymentIds = new Set(query.paymentIds);
    const customerIds = new Set(query.customerIds);
    const docs = [...this.issuedDocMap.values()].filter((d) => d.organizationId === organizationId);
    const sameNumber =
      query.number === null
        ? undefined
        : [...this.externalInvoiceMap.values()]
            .filter((x) => x.organizationId === organizationId && x.number === query.number && !x.removedAt)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))[0];
    return {
      sameNumber: sameNumber ? { ...sameNumber } : null,
      documentedReceivableIds: [...new Set(docs.flatMap((d) => (d.receivableId && receivableIds.has(d.receivableId) && d.docType !== 'CREDIT_NOTE' && d.docType !== 'PAYMENT_REQUEST' ? [d.receivableId] : [])))],
      documentedPaymentIds: [...new Set(docs.flatMap((d) => (d.docType === 'RECEIPT' || d.docType === 'TAX_INVOICE_RECEIPT' ? [d.paymentId, ...(d.paymentLines ?? []).map((l) => l.paymentId)].filter((id): id is string => !!id && paymentIds.has(id)) : [])))],
      customers: [...this.custs.values()].filter((c) => c.organizationId === organizationId && customerIds.has(c.id)).map((c) => ({ id: c.id, name: c.name, taxId: c.taxId })),
    };
  }

  // ---- MUT-1073 (epic MUT-1067): emails forwarded to receipts@mtb3a.cloud ----
  readonly inboundEmails: MemoryInboundEmails = new MemoryInboundEmails({
    personExists: (userId) => this.people.has(userId),
    organizationExists: (organizationId) => this.orgs.has(organizationId),
    usage: this.usage,
    putReceipt: (record) => {
      this.expReceipts.set(record.id, record);
    },
    receipts: () => this.expReceipts.values(),
  });

  // ---- MUT-1297 (ADR-458): invoice copies by email ----
  readonly invoiceCopies: MemoryInvoiceCopies = new MemoryInvoiceCopies({ incomeInvoices: this.incomeInvoices, usage: this.usage, organizationExists: (organizationId) => this.orgs.has(organizationId) });

  // ---- MUT-581 (ADR-375): the paid-invoice mirror ----
  readonly billingInvoices = new MemoryBillingInvoices();
  /** MUT-1112 (ADR-386): consent answers and the anonymous counters. */
  readonly consents = new MemoryConsents();
  /** MUT-1406 (ADR-474): business profiles' tax identities; issuer details mirror their legal name and business type. */
  /** MUT-1740 (ADR-513 d5): Malafat's brand packs, by profile. MUT-1883: nothing writes one any more but `seedBrandPack`. */
  private readonly brandPackMap = new Map<string, BrandPackRecord>();

  readonly brandPacks: BrandPackRepository = {
    get: async (organizationId) => {
      const r = this.brandPackMap.get(organizationId);
      return r ? structuredClone(r) : null;
    },
    remove: async (organizationId) => this.brandPackMap.delete(organizationId),
  };

  /** MUT-1883: a pack as the retired push (MUT-1740) left it, for tests of the import and of the pending refusal. */
  seedBrandPack(pack: BrandPackRecord): void {
    this.brandPackMap.set(pack.organizationId, structuredClone(pack));
  }

  /** MUT-1883 (ADR-542): the business profile's brand, by profile. */
  private readonly businessBrandMap = new Map<string, BusinessBrandRecord>();

  readonly businessBrand: BusinessBrandRepository = {
    names: async (organizationIds) => {
      const out = new Map<string, BusinessNames>();
      for (const id of organizationIds) {
        for (const l of this.businessBrandMap.get(id)?.locales ?? []) if (l.firmName?.trim()) out.set(id, { ...out.get(id), [l.locale]: l.firmName.trim() });
      }
      return out;
    },
    get: async (organizationId) => {
      const r = this.businessBrandMap.get(organizationId);
      return r ? structuredClone(r) : null;
    },
    save: async ({ brand, expectedVersion, at, audit }) => {
      const version = this.businessBrandMap.get(brand.organizationId)?.version ?? 0;
      if (version !== expectedVersion) return { kind: 'stale', version };
      const locales = [...brand.locales].sort((x, y) => x.locale.localeCompare(y.locale));
      const record: BusinessBrandRecord = { ...structuredClone(brand), locales: structuredClone(locales), version: version + 1, updatedAt: at };
      this.businessBrandMap.set(brand.organizationId, record);
      this.pushEvents(audit, at);
      this.partnerEventRows.changed(brand.organizationId, at);
      return { kind: 'saved', record: structuredClone(record) };
    },
    changed: async (organizationId, at) => this.partnerEventRows.changed(organizationId, at),
  };

  /** MUT-1738 (ADR-513 d3): Malafat's step-up keys and spent assertion ids. */
  readonly stepUp: MemoryStepUp = new MemoryStepUp((rows, at) => this.pushEvents(rows, at));
  /** MUT-1164: a business profile's accounting-export card map. */
  readonly accountingExport: MemoryAccountingExport = new MemoryAccountingExport();
  readonly generalLedger: MemoryGeneralLedger = new MemoryGeneralLedger({
    defaultCurrencyOf: (id) => this.orgs.get(id)?.defaultCurrency ?? null,
    closeOf: (id) => ({ closedThroughMonth: this.orgs.get(id)?.closedThroughMonth ?? null, timezone: this.orgs.get(id)?.timezone ?? 'Asia/Jerusalem' }),
    fxDaily: () => this.fxDailyRows.values(),
    representativeRates: () => this.representativeRateRows.values(),
    owns: (organizationId, dimension, id) =>
      ({ customerId: this.custs, vendorId: this.vendorMap, projectId: this.projs, paymentAccountId: this.paymentAccountMap })[dimension].get(id)?.organizationId === organizationId,
    linkable: (organizationId, id) => {
      const file = this.files.get(id);
      return !!file && file.organizationId === organizationId && file.status === 'READY' && !file.deletedAt && !notApiFile(file.kind);
    },
    announce: (event) => this.partnerEventRows.record(event),
  });
  readonly taxIdentities: MemoryTaxIdentities = new MemoryTaxIdentities({
    vatIdOf: (organizationId) => this.issuerMap.get(organizationId)?.vatId ?? null,
    mirror: (organizationId, legalName, dealerType, at) => {
      const issuer = this.issuerMap.get(organizationId);
      if (!issuer || (issuer.legalName === legalName && issuer.dealerType === dealerType)) return;
      Object.assign(issuer, { legalName, dealerType, version: issuer.version + 1, updatedAt: at });
    },
    applyCopy: (organizationId, copy, at) => this.applyIssuerCopy(organizationId, copy, at),
    changed: (organizationId, at) => this.partnerEventRows.changed(organizationId, at),
  });
  /** MUT-1970 (ADR-557): the business identity's version and the partner outbox. */
  private readonly partnerEventRows = new MemoryPartnerEvents(() => this.ints.values(), (events, at) => this.pushEvents(events, at));
  /** MUT-2554 (ADR-799): an app's business with its owner. */
  readonly partnerProfiles: PartnerProfileRepository = memoryPartnerProfiles({
    orgs: this.orgs,
    integrations: this.ints,
    memberships: this.members,
    people: this.people,
    choices: this.activeBusinessChoices,
    malafatCovers: (organizationId, at) => !this.billing.malafatPays || malafatGrantOf(organizationId, [...this.grants.values()], at) !== undefined,
    hasLiveKey: (organizationId) => [...this.keys.values()].some((k) => k.organizationId === organizationId && !k.revokedAt),
    hasLeftovers: (organizationId) => this.storagePurges.has(organizationId) || this.paperCopies.owesErasure(organizationId) || this.holdsIssuing(organizationId) || this.issuingRetentionLog.some((e) => e.organizationId === organizationId),
    recordTeam: (organizationId, at) => {
      this.businessTeamRows.set(organizationId, { organizationId, source: 'TEAM', mirroredMemberIds: [], updatedAt: at });
      this.teamDetailsCarries.set(organizationId, newCarry());
    },
    startAccess: (userId, organizationId, at) => this.startAccess(userId, organizationId, at),
    audit: (events, at) => this.pushEvents(events, at),
  });

  readonly partnerEvents: PartnerEventRepository = {
    businessIdentityVersion: (organizationId) => this.partnerEventRows.businessIdentityVersion(organizationId),
    feed: (provider, page) => this.partnerEventRows.feed(provider, page),
    laggingConnections: (before) => this.partnerEventRows.laggingConnections(before),
    entityChanged: (organizationId, type, entityId, version, at) => this.partnerEventRows.entityChanged(organizationId, type, entityId, version, at),
    moneySetupChanged: (organizationId, at) => this.partnerEventRows.moneySetupChanged(organizationId, at),
    connectedProfiles: () => this.partnerEventRows.connectedProfiles(),
    registerWebhook: (input) => this.partnerEventRows.registerWebhook(input),
    removeWebhook: (input) => this.partnerEventRows.removeWebhook(input),
    claimDue: (input) => this.partnerEventRows.claimDue(input),
    pushed: (input) => this.partnerEventRows.pushed(input),
    pushFailed: (input) => this.partnerEventRows.pushFailed(input),
    pushList: (integrationId, state, limit) => this.partnerEventRows.pushList(integrationId, state, limit),
    pushAgain: (input) => this.partnerEventRows.pushAgain(input),
  };
  /** MUT-1751: the stored entitlements and each profile's version. */
  private readonly entitlementRows = new MemoryEntitlements((events, at) => this.pushEvents(events, at), (event) => this.partnerEventRows.record(event));
  /** The repository's own members only, as every guarded repository lists them (store-guard STORE_ACCESS). */
  readonly entitlements: EntitlementRepository = {
    liveRows: (organizationId) => this.entitlementRows.liveRows(organizationId),
    observe: (input) => this.entitlementRows.observe(input),
    grant: (input) => this.entitlementRows.grant(input),
    end: (input) => this.entitlementRows.end(input),
  };
  /** MUT-1640: long work outside the request. */
  readonly backgroundJobs: MemoryBackgroundJobs = new MemoryBackgroundJobs();
  /** MUT-1176: partner apps' paired devices. */
  private readonly partnerDeviceRows = new MemoryPartnerDevices((events, at) => this.pushEvents(events, at));
  readonly partnerDevices: PartnerDeviceRepository = {
    create: (input) => this.partnerDeviceRows.create(input),
    findByCodeDigest: (codeDigest) => this.partnerDeviceRows.findByCodeDigest(codeDigest),
    findByPrefix: (prefix) => this.partnerDeviceRows.findByPrefix(prefix),
    getById: (organizationId, id) => this.partnerDeviceRows.getById(organizationId, id),
    list: (organizationId) => this.partnerDeviceRows.list(organizationId),
    activate: (input) => this.partnerDeviceRows.activate(input),
    revoke: (input) => this.partnerDeviceRows.revoke(input),
    touch: (id, at) => this.partnerDeviceRows.touch(id, at),
  };
  private readonly dayCloseRows: DayCloseRecord[] = [];
  private dayCloseFiguresOf(organizationId: string, cash: DayCloseCash) {
    const previous = this.dayCloseRows.filter((c) => c.organizationId === organizationId).at(-1)?.ranges ?? null;
    const next = Object.fromEntries([...this.issuedCounterMap.values()].filter((c) => c.organizationId === organizationId).map((c) => [c.docType, c.next]));
    const window = dayCloseWindow(previous, next);
    const documents = [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === organizationId && window.some((w) => w.docType === d.docType && d.number > w.after && d.number < w.before))
      .map((d): DayCloseDocument => {
        const refund = d.refundId ? this.refundMap.get(d.refundId) : undefined;
        return {
          docType: d.docType as DayCloseDocument['docType'], number: d.number, currency: d.currency, grossMinor: d.grossMinor, netMinor: d.netMinor, vatMinor: d.vatMinor,
          payments: d.docType === 'CREDIT_NOTE' ? [] : linesOfDocument(d),
          refund: refund ? { method: refund.method, amountMinor: refund.amountMinor } : null,
        };
      });
    return dayCloseFigures(previous, documents, cash);
  }
  /** MUT-1274: synchronous, so two closes and an issue never interleave. */
  readonly dayCloses: IssuedDayCloseRepository = {
    draft: async (organizationId, cash) => this.dayCloseFiguresOf(organizationId, cash),
    close: async (input, at) => {
      const own = this.dayCloseRows.filter((c) => c.organizationId === input.organizationId);
      const replay = own.find((c) => c.requestKey === input.requestKey);
      if (replay) return { kind: 'closed', close: structuredClone(replay), created: false };
      const same = own.find((c) => c.businessDate === input.businessDate);
      if (same) return { kind: 'already_closed', number: same.number, closedAt: same.closedAt };
      const { cash, ...rest } = input;
      const close: DayCloseRecord = { ...rest, ...this.dayCloseFiguresOf(input.organizationId, cash), id: randomUUID(), number: own.length + 1, closedAt: at, cashCurrency: cash.currency, openingFloatMinor: cash.openingFloatMinor };
      this.dayCloseRows.push(close);
      return { kind: 'closed', close: structuredClone(close), created: true };
    },
    list: async (organizationId, { from, to, before, limit }) =>
      structuredClone(
        this.dayCloseRows
          .filter((c) => c.organizationId === organizationId && (!before || c.number < before) && (!from || c.businessDate >= from) && (!to || c.businessDate <= to))
          .sort((a, b) => b.number - a.number)
          .slice(0, limit),
      ),
    getById: async (organizationId, id) => {
      const row = this.dayCloseRows.find((c) => c.id === id && c.organizationId === organizationId);
      return row ? structuredClone(row) : null;
    },
  };

  /** MUT-1599: internal notes on issued documents; each write appends its own audit row. */
  private readonly documentNoteRows = new MemoryDocumentNotes((event) => this.audit.append(event));
  /** The repository's own members only, as every guarded repository lists them (store-guard STORE_ACCESS). */
  readonly documentNotes: IssuedDocumentNoteRepository = {
    list: (organizationId, documentId) => this.documentNoteRows.list(organizationId, documentId),
    add: (organizationId, documentId, note, actor, at) => this.documentNoteRows.add(organizationId, documentId, note, actor, at),
    edit: (organizationId, documentId, noteId, body, actor, at) => this.documentNoteRows.edit(organizationId, documentId, noteId, body, actor, at),
    remove: (organizationId, documentId, noteId, actor, at) => this.documentNoteRows.remove(organizationId, documentId, noteId, actor, at),
    restore: (organizationId, documentId, noteId, actor) => this.documentNoteRows.restore(organizationId, documentId, noteId, actor),
  };
  /** MUT-1407 (ADR-474): accountants' client numbers, notes and numbering ranges. */
  private readonly officeEntryRows = new MemoryOfficeEntries();
  /** MUT-1725: the repository's own members only, as every guarded repository lists them (store-guard STORE_ACCESS). */
  readonly officeEntries: OfficeEntryRepository = {
    note: (input) => this.officeEntryRows.note(input),
    listFor: (organizationId, entityType, entityIds) => this.officeEntryRows.listFor(organizationId, entityType, entityIds),
  };
  readonly clientRecords: MemoryClientRecords = new MemoryClientRecords({ person: (userId) => this.people.has(userId), profile: (organizationId) => this.orgs.has(organizationId), customer: (customerId) => this.custs.has(customerId) });
  /** MUT-1224 (ADR-441): the moments ledger and switches. */
  readonly moments = new MemoryMoments();
  /** MUT-1232 (ADR-444): when people did the things the goals count, from the same maps the Postgres reads join. */
  readonly goalFacts: GoalFactsRepository = {
    times: async (fact, userIds, from, to) => {
      const users = new Set(userIds);
      const inside = (at: Date) => at.getTime() >= from.getTime() && at.getTime() <= to.getTime();
      const mine = (rows: Array<{ userId: string | null; at: Date }>) => rows.filter((r): r is { userId: string; at: Date } => r.userId !== null && users.has(r.userId) && inside(r.at));
      switch (fact.kind) {
        case 'entry':
          return mine([
            ...[...this.exps.values()].filter((e) => !e.deletedAt).map((e) => ({ userId: e.createdByUserId, at: e.createdAt })),
            ...[...this.pays.values()].filter((p) => p.origin === 'CAPTURE').map((p) => ({ userId: p.createdByUserId, at: p.createdAt })),
          ]);
        case 'receipt':
          return mine([...this.expReceipts.values()].filter((r) => r.status === 'READY' && !r.deletedAt).map((r) => ({ userId: r.uploadedByUserId, at: r.createdAt })));
        case 'shared_in':
          return mine([...this.exps.values()].filter((e) => !e.deletedAt && e.captureSource === 'share').map((e) => ({ userId: e.createdByUserId, at: e.createdAt })));
        case 'portal_session':
          return mine([...this.sessionsById.values()].filter((s) => s.kind === 'cookie').map((s) => ({ userId: s.userId, at: s.createdAt })));
        case 'push_device':
          return mine([...this.pushDeviceBySession.values()].map((d) => ({ userId: d.userId, at: d.createdAt })));
        case 'passkey':
          return mine([...this.passkeyMap.values()].map((p) => ({ userId: p.userId, at: p.createdAt })));
        case 'accountant_grant':
          return mine([...this.accountantGrantMap.values()].map((g) => ({ userId: g.invitedByUserId, at: g.createdAt })));
        case 'issued_document':
          return mine([...this.issuedDocMap.values()].map((d) => ({ userId: this.orgs.get(d.organizationId)?.ownerUserId ?? null, at: d.issuedAt })));
        case 'consent':
          return mine((await Promise.all([...users].map((u) => this.consents.answersOf(u)))).flat().filter((a) => a.consentId === fact.consentId && (!fact.source || a.source === fact.source)).map((a) => ({ userId: a.userId, at: a.answeredAt })));
      }
    },
  };
  /** MUT-1230 (ADR-445): the learned profile per person and when it was computed, with the job's batch pick. */
  private readonly momentProfileMap = new Map<string, { profile: Record<string, unknown>; computedAt: Date }>();
  /** MUT-1240: the support desk. */
  readonly support = new MemorySupport((id) => this.people.get(id), () => this.people.values(), (id) => this.orgs.get(id)?.name, (input, entityKey) => {
    // MUT-1563: the month's scheduled sends hold their part of the budget, as in Postgres.
    const { stamp, cap, monthFrom, monthTo } = input.usage;
    const scheduled = cap === null ? 0 : this.accountantMessages.scheduledNow(input.accountantUserId, monthFrom, monthTo);
    const counted = this.usage.recordNow(usageEvent(stamp, { kind: 'ACCOUNTANT_MESSAGE', detail: null, entityKey, organizationId: input.organizationId }, input.at), cap === null ? null : cap - scheduled);
    return counted.kind === 'cap_reached' ? { used: counted.used + scheduled, cap: cap ?? 0 } : null;
  });
  /** MUT-2257: the review desk (server only; not in snapshot()/restore()). */
  readonly reviewDesk: MemoryReviews = new MemoryReviews((id) => this.people.has(id));
  /** MUT-1233: the monthly product-news issues. */
  readonly productNews = new MemoryProductNews(
    () => this.people.values(),
    () => new Set([...this.accountantGrantMap.values()].flatMap((g) => (g.accountantUserId ? [g.accountantUserId] : [])).concat([...this.provisionApprovals].filter(([, a]) => a.enabled).map(([id]) => id))),
    // MUT-2318 (ADR-724): Product news goes only to a yes to marketing_email.
    (person) => marketingMailAllowed(this.consents.answerNow(person.id, MARKETING_EMAIL_ID), person.passwordHash !== null),
    (userId) => [...this.sessionsById.values()].some((s) => s.userId === userId),
  );
  /** MUT-2052 (ADR-745): the campaign mails' sends and clicks. */
  readonly mailMeasurement = new MemoryMailMeasurement({
    has: (userId) => this.people.has(userId),
    suppressedAt: (userId) => this.emailSuppressions.get(this.people.get(userId)?.email ?? '')?.createdAt ?? null,
    marketingHistory: (userId) => this.consents.historyOf(userId, MARKETING_EMAIL_ID),
  });
  readonly momentProfiles: MomentProfileRepository = {
    of: async (userId) => {
      const stored = this.momentProfileMap.get(userId);
      return { profile: stored ? { ...stored.profile } : null, computedAt: stored ? new Date(stored.computedAt) : null };
    },
    dueForLearning: async ({ staleBefore, activeSince, limit }) => {
      const withLedger = new Set((await this.moments.rowsSince(activeSince, MOMENT_EVENT_KINDS)).map((r) => r.userId));
      return [...this.people.values()]
        .filter((u) => u.status === 'ACTIVE' && u.closure === null)
        .filter((u) => {
          const at = this.momentProfileMap.get(u.id)?.computedAt;
          if (at && at.getTime() >= staleBefore.getTime()) return false;
          return Boolean(at) || withLedger.has(u.id) || (u.lastSignInAt !== null && u.lastSignInAt.getTime() >= activeSince.getTime());
        })
        .sort((a, b) => (this.momentProfileMap.get(a.id)?.computedAt.getTime() ?? 0) - (this.momentProfileMap.get(b.id)?.computedAt.getTime() ?? 0) || a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((u) => u.id);
    },
    save: async (entries) => {
      let written = 0;
      for (const { userId, profile, computedAt } of entries) {
        if (!this.people.has(userId)) continue;
        this.momentProfileMap.set(userId, { profile: { ...profile }, computedAt: new Date(computedAt) });
        written += 1;
      }
      return written;
    },
  };
  /** MUT-1151 (ADR-420): attack alerts, sign-in devices, failure windows, incidents. */
  readonly security = new MemorySecurity();

  /** MUT-581: the report's facts, from the same maps the Postgres query joins (contract-tested together). */
  private partnerReportFacts(range: { from: Date; to: Date }): { referrals: ReferralFact[]; organic: PaymentFacts[] } {
    const inRange = (at: Date) => at >= range.from && at < range.to;
    const invoices = this.billingInvoices.all();
    const subsOf = (userId: string) => {
      const accountIds = new Set([...this.billingAccounts.values()].filter((a) => a.userId === userId).map((a) => a.id));
      return [...this.billingSubs.values()].filter((s) => accountIds.has(s.billingAccountId));
    };
    const factsOf = (userId: string, startedAt: Date) => paymentFactsOf(userId, startedAt, invoices.filter((i) => i.userId === userId), subsOf(userId));
    const all = this.partners.allReferrals();
    const ownedBy = (orgId: string, userId: string) => {
      const org = this.orgs.get(orgId);
      return org !== undefined && (org.ownerUserId === userId || org.personalOwnerUserId === userId);
    };
    const monthOf = (at: Date) => `${at.getUTCFullYear()}-${at.getUTCMonth()}`;
    const referrals = all
      .filter((r) => inRange(r.createdAt))
      .map((r): ReferralFact => {
        const partner = r.partnerUserId;
        const cards = (userId: string) => new Set(invoices.filter((i) => i.userId === userId && i.cardFingerprint).map((i) => i.cardFingerprint!));
        const partnerCards = partner ? cards(partner) : new Set<string>();
        const subOrgs = new Map([...this.billingSubs.values()].map((s) => [s.stripeSubscriptionId, s.organizationId]));
        return {
          ...factsOf(r.referredUserId, r.createdAt),
          referralId: r.id,
          partnerUserId: partner,
          partnerKey: r.partnerKey,
          source: r.source,
          status: r.status,
          voidReason: r.voidReason,
          flags: {
            sameCard: partner !== null && [...cards(r.referredUserId)].some((c) => partnerCards.has(c)),
            memberOverlap: partner !== null && [...this.members.values()].some((m) => m.userId === r.referredUserId && ownedBy(m.organizationId, partner)),
            burst: all.filter((o) => o.partnerKey === r.partnerKey && monthOf(o.createdAt) === monthOf(r.createdAt)).length > 10,
            partnerPays:
              partner !== null &&
              invoices.some((i) => {
                const orgId = i.userId === partner && i.subscriptionId ? subOrgs.get(i.subscriptionId) : null;
                return orgId ? this.orgs.get(orgId)?.ownerUserId === r.referredUserId : false;
              }),
          },
        };
      });
    const referred = new Set(all.map((r) => r.referredUserId));
    const organic = [...this.people.values()].filter((u) => !referred.has(u.id) && inRange(u.createdAt)).map((u) => factsOf(u.id, u.createdAt));
    return { referrals, organic };
  }

  // ---- MUT-780 (ADR-351): phone push tokens, by session id; outside the snapshot like sessions ----
  private readonly pushDeviceBySession = new Map<string, PushDeviceRecord>();

  readonly pushDevices: PushDeviceRepository = {
    register: async (input) => {
      if (!this.sessionsById.has(input.sessionId)) throw new ForeignKeyViolation('push_devices.sessionId');
      for (const [key, d] of this.pushDeviceBySession) if (d.token === input.token || key === input.sessionId) this.pushDeviceBySession.delete(key);
      this.pushDeviceBySession.set(input.sessionId, { id: randomUUID(), userId: input.userId, sessionId: input.sessionId, platform: input.platform, token: input.token, environment: input.environment, channels: input.channels ?? false, createdAt: input.at, updatedAt: input.at });
    },
    removeForSession: async (sessionId) => this.pushDeviceBySession.delete(sessionId),
    countLive: async (userId, now) =>
      [...this.pushDeviceBySession.values()].filter((d) => {
        const s = this.sessionsById.get(d.sessionId);
        return d.userId === userId && s !== undefined && s.revokedAt === null && s.idleExpiresAt.getTime() > now.getTime() && s.absoluteExpiresAt.getTime() > now.getTime();
      }).length,
    listLive: async (userId, now) =>
      [...this.pushDeviceBySession.values()]
        .filter((d) => {
          const s = this.sessionsById.get(d.sessionId);
          return d.userId === userId && s !== undefined && s.revokedAt === null && s.idleExpiresAt.getTime() > now.getTime() && s.absoluteExpiresAt.getTime() > now.getTime();
        })
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((d) => ({ ...d })),
    removeByIds: async (ids) => {
      let removed = 0;
      for (const [key, d] of this.pushDeviceBySession) {
        if (ids.includes(d.id)) {
          this.pushDeviceBySession.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };

  // ---- MUT-791: bank statement reads ----
  private readonly statementReadMap = new Map<string, BankStatementReadRecord>();
  /** MUT-792: readId → rowKey → choice. Dropped with the read. */
  private readonly statementChoiceMap = new Map<string, Map<string, StatementChoiceRecord>>();
  /** MUT-792: `${organizationId}:${rowKeySha256}`. */
  private readonly statementRowKeyMap = new Map<string, StatementRowKeyRecord & { organizationId: string; entryId: string | null; confirmedAt: Date; confirmId?: string | null }>();
  /** MUT-1135: Confirms by id. */
  private readonly statementConfirmMap = new Map<string, StatementConfirmRecord>();

  private statementReadCopy(r: BankStatementReadRecord): BankStatementReadRecord {
    return { ...r, windows: structuredClone(r.windows), result: r.result ? structuredClone(r.result) : null, aiSuggestions: r.aiSuggestions ? structuredClone(r.aiSuggestions) : null };
  }

  private readonly contactImportMap = new Map<string, ContactImportRecord>();
  readonly contactImports: ContactImportRepository = {
    create: async (record, at) => {
      if (!this.orgs.has(record.organizationId)) throw new ForeignKeyViolation('contact_imports.organizationId');
      const row: ContactImportRecord = { ...record, status: 'UPLOADED', mapping: null, result: null, committedAt: null, updatedAt: at };
      this.contactImportMap.set(row.id, row);
      return structuredClone(row);
    },
    get: async (organizationId, id) => {
      const r = this.contactImportMap.get(id);
      return r && r.organizationId === organizationId ? structuredClone(r) : null;
    },
    markPreviewed: async (organizationId, id, at) => {
      const r = this.contactImportMap.get(id);
      if (r && r.organizationId === organizationId && r.status === 'UPLOADED') Object.assign(r, { status: 'PREVIEWED', updatedAt: at });
    },
    claimCommit: async (organizationId, id, mapping, at, staleAfterMs) => {
      const r = this.contactImportMap.get(id);
      if (!r || r.organizationId !== organizationId) return null;
      const stale = r.status === 'COMMITTING' && at.getTime() - r.updatedAt.getTime() > staleAfterMs;
      if (r.status !== 'UPLOADED' && r.status !== 'PREVIEWED' && !stale) return null;
      Object.assign(r, { status: 'COMMITTING', mapping: structuredClone(mapping), updatedAt: at });
      return structuredClone(r);
    },
    finishCommit: async (organizationId, id, result, at, ttlMs) => {
      const r = this.contactImportMap.get(id);
      if (!r || r.organizationId !== organizationId) return null;
      Object.assign(r, { status: 'COMMITTED', result: structuredClone(result), committedAt: at, expiresAt: new Date(at.getTime() + ttlMs), updatedAt: at });
      return structuredClone(r);
    },
    expired: async (at, limit) =>
      [...this.contactImportMap.values()]
        .filter((r) => r.expiresAt <= at)
        .sort((a, b) => a.expiresAt.getTime() - b.expiresAt.getTime())
        .slice(0, limit)
        .map((r) => structuredClone(r)),
    remove: async (organizationId, id) => {
      const r = this.contactImportMap.get(id);
      if (r && r.organizationId === organizationId) this.contactImportMap.delete(id);
    },
  };

  readonly bankStatementReads: BankStatementReadRepository = {
    // MUT-1135: no await between the checks and the writes (the memory store's stand-in for the read's row lock), and
    // every check before the first write, since the memory store has no rollback: a refusal writes nothing.
    confirm: async (input) => {
      const { organizationId, readId, confirmId, userId, at } = input;
      const captureSource = input.agentOf ? MCP_CAPTURE_SOURCE : STATEMENT_CAPTURE_SOURCE;
      const r = this.statementReadMap.get(readId);
      if (!r || r.organizationId !== organizationId || !statementOwnedBy(r, input.agentOf)) return { kind: 'not_found' };
      if (r.status === 'CONFIRMED') {
        const confirm = r.confirmId ? this.statementConfirmMap.get(r.confirmId) : undefined;
        return { kind: 'already_confirmed', record: this.statementReadCopy(r), confirm: confirm ? structuredClone(confirm) : null };
      }
      if ((r.status !== 'DONE' && r.status !== 'REVIEW') || !r.result) return { kind: 'not_ready', record: this.statementReadCopy(r) };
      if (r.version !== input.expectedVersion) return { kind: 'stale', record: this.statementReadCopy(r) };
      if (!this.orgs.has(organizationId)) throw new ForeignKeyViolation('bank_statement_confirms.organizationId');
      // MUT-1200, MUT-1452: an expense or income row dated in a closed month refuses the whole Confirm, before any write (links and skips are never locked).
      // MUT-1358: in each row's own profile.
      const targetOf = (e: { targetProfileId?: string }) => e.targetProfileId ?? organizationId;
      for (const profileId of new Set(input.entries.map(targetOf))) {
        if (!this.orgs.has(profileId)) throw new ForeignKeyViolation('expenses_organizationId_fkey');
        this.assertOpenMonths(profileId, input.entries.flatMap((e) => (targetOf(e) !== profileId ? [] : e.kind === 'expense' ? [e.expense.occurredOn] : e.kind === 'income' ? [e.income.receivedOn] : [])));
      }
      for (const entry of input.entries) {
        if (entry.kind === 'expense') {
          // The Postgres foreign keys.
          if (entry.expense.categoryId !== null && !this.expCats.has(entry.expense.categoryId)) throw new ForeignKeyViolation('expenses_categoryId_fkey');
          if (entry.expense.vendorId && !this.vendorMap.has(entry.expense.vendorId)) throw new ForeignKeyViolation('expenses_vendorId_fkey');
          assertExpenseVatColumns({ ...entry.expense, organizationId } as unknown as ExpenseRecord);
          // MUT-1831: the receipt it approves must still be To review in the row's profile (and taken by one row only).
          if (entry.receipt) {
            const taken = input.entries.filter((e) => e.kind === 'expense' && e.receipt?.id === entry.receipt!.id).length > 1;
            if (taken || toReviewRefusal(this.expReceipts.get(entry.receipt.id), targetOf(entry))) return { kind: 'link_gone', expenseId: entry.receipt.id };
          }
        } else if (entry.kind === 'income') {
          this.assertPaymentRefs({ ...entry.income, organizationId: targetOf(entry), createdByUserId: userId, captureSource, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations: [] });
        } else if (entry.kind === 'link') {
          const e = this.exps.get(entry.expenseId);
          if (!e || e.organizationId !== targetOf(entry) || e.deletedAt) return { kind: 'link_gone', expenseId: entry.expenseId };
        } else if (entry.kind === 'linkPayment') {
          const p = this.pays.get(entry.paymentId);
          const free = p && p.organizationId === targetOf(entry) && p.status === 'POSTED' && !p.statementConfirmId && !p.statementLinkConfirmId;
          const same = free && p.currency === entry.currency && p.amountMinor - (p.withheldMinor ?? 0n) === entry.receivedMinor;
          const twice = input.entries.filter((e) => e.kind === 'linkPayment' && e.paymentId === entry.paymentId).length > 1;
          if (!same || twice) return { kind: 'link_gone', expenseId: entry.paymentId };
        }
      }
      const made: StatementConfirmMade = { confirmId, expenseIds: [], paymentIds: [], linkedExpenseIds: [], receiptIds: [], profileOf: {} };
      const keys: Array<{ organizationId: string; rowKeySha256: string; entryKind: StatementRowKeyRecord['entryKind']; entryId: string | null }> = [];
      for (const entry of input.entries) {
        const target = targetOf(entry);
        if (entry.kind === 'expense') {
          const approves = entry.receipt;
          const record: ExpenseRecord = {
            id: randomUUID(), ...entry.expense, organizationId: target, createdByUserId: userId, captureSource, statementConfirmId: confirmId,
            vendorId: entry.expense.vendorId ?? null, allocationNumber: entry.expense.allocationNumber ?? null, occurredTime: entry.expense.occurredTime ?? null,
            version: 1, createdAt: at, updatedAt: at, deletedAt: null,
          };
          // MUT-2089: as createExpenseRow in Postgres (a statement's money back may be negative).
          assertExpenseRowWritable(record, { allowNegative: true });
          this.exps.set(record.id, record);
          made.expenseIds.push(record.id);
          made.profileOf![record.id] = target;
          if (approves) {
            const r = this.expReceipts.get(approves.id)!;
            Object.assign(r, { expenseId: record.id, filingStatus: 'FILED', approved: approves.approved, approvedAt: at, approvedByUserId: userId, statementConfirmId: confirmId, version: r.version + 1 });
            made.receiptIds!.push(r.id);
            made.profileOf![r.id] = target;
          }
          keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'expense', entryId: record.id });
        } else if (entry.kind === 'income') {
          const { payment } = this.insertPayment(
            { ...entry.income, organizationId: target, createdByUserId: userId, captureSource, statementConfirmId: confirmId, reference: null, receiptNumber: null, replacesPaymentId: null, origin: 'CAPTURE', allocations: [], clientRequestKey: null },
            at,
          );
          made.paymentIds.push(payment.id);
          made.profileOf![payment.id] = target;
          keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'income', entryId: payment.id });
        } else if (entry.kind === 'link') {
          this.exps.get(entry.expenseId)!.statementLinkConfirmId = confirmId;
          made.linkedExpenseIds.push(entry.expenseId);
          made.profileOf![entry.expenseId] = target;
          keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'link', entryId: entry.expenseId });
        } else if (entry.kind === 'linkPayment') {
          this.pays.get(entry.paymentId)!.statementLinkConfirmId = confirmId;
          (made.linkedPaymentIds ??= []).push(entry.paymentId);
          made.profileOf![entry.paymentId] = target;
          keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'link', entryId: entry.paymentId });
        } else {
          keys.push({ organizationId: target, rowKeySha256: entry.rowKeySha256, entryKind: 'skip', entryId: null });
        }
      }
      for (const k of keys) {
        const id = `${k.organizationId}:${k.rowKeySha256}`;
        // A key already recorded stays its first Confirm's.
        if (!this.statementRowKeyMap.has(id)) this.statementRowKeyMap.set(id, { ...k, statementMonth: input.statementMonth, confirmedAt: at, confirmId });
      }
      const confirm: StatementConfirmRecord = {
        id: confirmId, organizationId, readId, statementMonth: input.statementMonth, requestKey: input.requestKey, counts: { ...input.counts }, confirmedByUserId: userId, confirmedAt: at, undoneAt: null,
        ...(input.paymentAccountId ? { paymentAccountId: input.paymentAccountId } : {}),
      };
      this.statementConfirmMap.set(confirmId, confirm);
      Object.assign(r, { status: 'CONFIRMED', confirmId, confirmedAt: at, expiresAt: input.agentOf ? new Date(at.getTime() + STATEMENT_RETENTION_MS) : null, windows: [], version: r.version + 1, updatedAt: at });
      for (const event of input.audit(made)) void this.audit.append(event);
      return { kind: 'confirmed', record: this.statementReadCopy(r), confirm: structuredClone(confirm), made };
    },
    confirmOf: async (organizationId, confirmId) => {
      const confirm = this.statementConfirmMap.get(confirmId);
      return confirm && confirm.organizationId === organizationId ? structuredClone(confirm) : null;
    },
    undoConfirm: async (input) => {
      const { organizationId, readId, at } = input;
      const r = this.statementReadMap.get(readId);
      if (!r || r.organizationId !== organizationId || !statementOwnedBy(r, input.agentOf)) return { kind: 'not_found' };
      const confirmId = r.confirmId ?? null;
      if (r.status !== 'CONFIRMED' || !confirmId) return { kind: 'not_confirmed', record: this.statementReadCopy(r) };
      // MUT-1358: the Confirm's entries may be in several profiles; its id is unique to this read.
      const expenses = [...this.exps.values()].filter((e) => e.statementConfirmId === confirmId);
      const payments = [...this.pays.values()].filter((p) => p.statementConfirmId === confirmId);
      // MUT-1831: the receipt Confirm approved as the expense is part of it, while live and still there; any other is a touch.
      const approvedHere = [...this.expReceipts.values()].filter((x) => x.statementConfirmId === confirmId);
      const touchedExpense = (e: ExpenseRecord) =>
        e.deletedAt !== null || e.version !== 1 || e.receiptWaived === true || [...this.expReceipts.values()].some((x) => x.expenseId === e.id && !x.deletedAt && x.statementConfirmId !== confirmId);
      const movedReceipt = (x: ExpenseReceiptRecord) => x.deletedAt !== null || x.filingStatus !== 'FILED' || !x.expenseId || !expenses.some((e) => e.id === x.expenseId);
      const touchedPayment = (p: PaymentRecord) =>
        p.status !== 'POSTED' || p.origin !== 'CAPTURE' || p.version !== 1 || p.allocatedMinor !== 0n ||
        [...this.externalInvoiceMap.values()].some((x) => x.organizationId === p.organizationId && x.entryKind === 'RECEIVED' && x.entryId === p.id && !x.removedAt);
      if (expenses.some(touchedExpense) || payments.some(touchedPayment) || approvedHere.some(movedReceipt)) return { kind: 'too_late', record: this.statementReadCopy(r) };
      for (const x of approvedHere) Object.assign(x, { expenseId: null, ...backToReview(x), approved: null, approvedAt: null, approvedByUserId: null, statementConfirmId: null, version: x.version + 1 });
      for (const e of expenses) Object.assign(e, { deletedAt: at, version: e.version + 1, updatedAt: at });
      for (const p of payments) Object.assign(p, { status: 'REVERSED', reversedAt: at, reversalReason: CAPTURE_UNDO_REASON, reversalReasonCode: null, version: p.version + 1, updatedAt: at });
      const linked = [...this.exps.values()].filter((e) => e.statementLinkConfirmId === confirmId);
      for (const e of linked) e.statementLinkConfirmId = null;
      // MUT-2558: whatever happened to a linked payment since, only the mark goes.
      const linkedPayments = [...this.pays.values()].filter((p) => p.statementLinkConfirmId === confirmId);
      for (const p of linkedPayments) p.statementLinkConfirmId = null;
      for (const [id, k] of this.statementRowKeyMap) if (k.confirmId === confirmId) this.statementRowKeyMap.delete(id);
      const confirm = this.statementConfirmMap.get(confirmId)!;
      confirm.undoneAt = at;
      Object.assign(r, { status: 'REVIEW', confirmId: null, confirmedAt: null, expiresAt: new Date(at.getTime() + STATEMENT_RETENTION_MS), version: r.version + 1, updatedAt: at });
      const made: StatementConfirmMade = {
        confirmId, expenseIds: expenses.map((e) => e.id).sort(), paymentIds: payments.map((p) => p.id).sort(), linkedExpenseIds: linked.map((e) => e.id).sort(),
        ...(linkedPayments.length > 0 ? { linkedPaymentIds: linkedPayments.map((p) => p.id).sort() } : {}),
        receiptIds: approvedHere.map((x) => x.id).sort(),
        profileOf: Object.fromEntries([...expenses, ...payments, ...linked, ...linkedPayments, ...approvedHere].map((e) => [e.id, e.organizationId] as const)),
      };
      for (const event of input.audit(made)) void this.audit.append(event);
      return { kind: 'undone', record: this.statementReadCopy(r), confirm: structuredClone(confirm), made };
    },
    fileRemoved: async (organizationId, id, storageKey) => {
      const r = this.statementReadMap.get(id);
      if (r && r.organizationId === organizationId && r.storageKey === storageKey) r.storageKey = null;
    },
    choices: async (readId) => [...(this.statementChoiceMap.get(readId)?.values() ?? [])].map((c) => ({ ...c, link: c.link ? { ...c.link } : null })),
    saveChoices: async (organizationId, readId, expectedVersion, changes, _by, at, agentOf) => {
      const r = this.statementReadMap.get(readId);
      if (!r || r.organizationId !== organizationId || !statementOwnedBy(r, agentOf)) return { kind: 'not_found' };
      if (r.status !== 'DONE' && r.status !== 'REVIEW') return { kind: 'not_ready', record: this.statementReadCopy(r) };
      if (r.version !== expectedVersion) return { kind: 'stale', record: this.statementReadCopy(r) };
      const rows = this.statementChoiceMap.get(readId) ?? new Map<string, StatementChoiceRecord>();
      for (const change of changes) {
        if (change.value === null) rows.delete(change.rowKey);
        else rows.set(change.rowKey, { rowKey: change.rowKey, ...structuredClone(change.value), updatedAt: at });
      }
      this.statementChoiceMap.set(readId, rows);
      Object.assign(r, { status: 'REVIEW', version: r.version + 1, updatedAt: at });
      return { kind: 'saved', record: this.statementReadCopy(r) };
    },
    confirmPayments: async (organizationIds, confirmId) =>
      [...this.statementRowKeyMap.values()]
        .filter((k) => k.confirmId === confirmId && organizationIds.includes(k.organizationId) && (k.entryKind === 'income' || k.entryKind === 'link') && k.entryId)
        .sort((a, b) => (a.rowKeySha256 < b.rowKeySha256 ? -1 : 1))
        .flatMap((k) => {
          let p = this.pays.get(k.entryId!);
          if (!p || !organizationIds.includes(p.organizationId)) return [];
          while (p.status === 'REVERSED') {
            const next = [...this.pays.values()].find((x) => x.replacesPaymentId === p!.id);
            if (!next) break;
            p = next;
          }
          return [{ rowKeySha256: k.rowKeySha256, linked: k.entryKind === 'link', paymentId: p.id, receivedOn: p.receivedOn, customerName: p.customerId ? (this.custs.get(p.customerId)?.name ?? null) : null, reversed: p.status === 'REVERSED' }];
        }),
    confirmedRows: async (organizationId, range, exceptReadId) => {
      const sent = new Set([...this.statementRowKeyMap.values()].filter((k) => k.organizationId === organizationId && k.confirmId).map((k) => k.confirmId));
      return [...this.statementReadMap.values()]
        .filter((r) => r.status === 'CONFIRMED' && r.id !== exceptReadId && statementOwnedBy(r) && (r.organizationId === organizationId || sent.has(r.confirmId)) && !!r.periodFrom && !!r.periodTo && r.periodFrom <= range.to && r.periodTo >= range.from)
        .sort((a, b) => (b.confirmedAt?.getTime() ?? 0) - (a.confirmedAt?.getTime() ?? 0) || (a.id < b.id ? 1 : -1))
        .slice(0, CONFIRMED_READS_MAX)
        .flatMap((r) => confirmedRowsFor(r, [...(this.statementChoiceMap.get(r.id)?.values() ?? [])], this.statementConfirmMap.get(r.confirmId ?? '')?.statementMonth ?? '', organizationId, range));
    },
    priorRowKeys: async (organizationId, hashes) =>
      hashes.flatMap((h) => {
        const row = this.statementRowKeyMap.get(`${organizationId}:${h}`);
        return row ? [{ rowKeySha256: row.rowKeySha256, statementMonth: row.statementMonth, entryKind: row.entryKind }] : [];
      }),
    rowEntries: async (organizationId, hashes) =>
      hashes.flatMap((h) => {
        const row = this.statementRowKeyMap.get(`${organizationId}:${h}`);
        return row ? [{ rowKeySha256: row.rowKeySha256, entryKind: row.entryKind, entryId: row.entryId }] : [];
      }),
    recordRowKeys: async (organizationId, rows, at) => {
      for (const row of rows) this.statementRowKeyMap.set(`${organizationId}:${row.rowKeySha256}`, { ...row, organizationId, confirmedAt: at });
    },
    accountTails: async (organizationId, exceptReadId) =>
      [...this.statementReadMap.values()]
        .filter((r) => r.organizationId === organizationId && r.id !== exceptReadId && r.result?.accountTail)
        .map((r) => r.result!.accountTail as string),
    create: async (input) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('bank_statement_reads.organizationId');
      const live = [...this.statementReadMap.values()].find(
        (r) => r.organizationId === input.organizationId && statementOwnedBy(r) && r.fileSha256 === input.fileSha256 && r.status !== 'FAILED' && (r.expiresAt === null || r.expiresAt > input.at),
      );
      if (live) return { kind: 'exists', record: this.statementReadCopy(live) };
      const record: BankStatementReadRecord = {
        id: input.id, organizationId: input.organizationId, uploadedByUserId: input.uploadedByUserId, source: 'upload', storageKey: input.storageKey, fileSha256: input.fileSha256,
        mimeType: input.mimeType, sizeBytes: input.sizeBytes, status: 'PENDING', failReason: null, pagesTotal: null, pagesDone: 0, attempts: 0, leaseUntil: null,
        firstClaimedAt: null, windows: [], result: null, expiresAt: input.expiresAt, version: 1, createdAt: input.at, updatedAt: input.at,
        paymentAccountId: input.paymentAccountId ?? null,
      };
      this.statementReadMap.set(record.id, record);
      return { kind: 'created', record: this.statementReadCopy(record) };
    },
    createAgentReview: async (input) => {
      if (!this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('bank_statement_reads.organizationId');
      const live = [...this.statementReadMap.values()].find((r) => statementOwnedBy(r, input.userId) && r.fileSha256 === input.linesSha256 && r.expiresAt !== null && r.expiresAt > input.at);
      if (live) return { kind: 'exists', record: this.statementReadCopy(live) };
      const record: BankStatementReadRecord = {
        id: input.id, organizationId: input.organizationId, uploadedByUserId: input.userId, source: 'agent', openedAt: null, pushedAt: null, storageKey: null, fileSha256: input.linesSha256, mimeType: AGENT_REVIEW_MIME, sizeBytes: 0,
        status: 'DONE', failReason: null, pagesTotal: 1, pagesDone: 1, attempts: 0, leaseUntil: null, firstClaimedAt: null, windows: [], result: structuredClone(input.result), expiresAt: input.expiresAt, version: 1,
        createdAt: input.at, updatedAt: input.at, paymentAccountId: null, ...memorySummary(input.result),
      };
      this.statementReadMap.set(record.id, record);
      return { kind: 'created', record: this.statementReadCopy(record) };
    },
    getAgentReview: async (userId, id) => {
      const r = this.statementReadMap.get(id);
      return r && statementOwnedBy(r, userId) ? this.statementReadCopy(r) : null;
    },
    listAgentReviews: async (userId, at, limit) =>
      [...this.statementReadMap.values()]
        .filter((r) => statementOwnedBy(r, userId) && (r.status === 'DONE' || r.status === 'REVIEW') && r.expiresAt !== null && r.expiresAt > at)
        .sort((a, b) => -compareByCreatedAtThenId(a, b))
        .slice(0, limit)
        .map((r) => this.statementReadCopy(r)),
    markAgentReviewOpened: async (userId, id, at) => {
      const r = this.statementReadMap.get(id);
      if (r && statementOwnedBy(r, userId) && !r.openedAt) r.openedAt = at;
    },
    listAgentPushDue: async (createdBefore, at, limit) =>
      [...this.statementReadMap.values()]
        .filter((r) => r.source === 'agent' && r.uploadedByUserId !== null && (r.status === 'DONE' || r.status === 'REVIEW') && !r.openedAt && !r.pushedAt && r.createdAt <= createdBefore && r.expiresAt !== null && r.expiresAt > at)
        .sort(compareByCreatedAtThenId)
        .slice(0, limit)
        .map((r) => this.statementReadCopy(r)),
    claimAgentPush: async (id, at) => {
      const r = this.statementReadMap.get(id);
      if (!r || r.source !== 'agent' || r.openedAt || r.pushedAt) return false;
      r.pushedAt = at;
      return true;
    },
    releaseAgentPush: async (id) => {
      const r = this.statementReadMap.get(id);
      if (r && r.source === 'agent') r.pushedAt = null;
    },
    get: async (organizationId, id) => {
      const r = this.statementReadMap.get(id);
      return r && r.organizationId === organizationId && statementOwnedBy(r) ? this.statementReadCopy(r) : null;
    },
    claim: async (id, at, leaseMs) => {
      const r = this.statementReadMap.get(id);
      if (!r || r.status !== 'PENDING') return { kind: 'none' };
      if (r.leaseUntil && r.leaseUntil > at) return { kind: 'busy' };
      Object.assign(r, { attempts: r.attempts + 1, leaseUntil: new Date(at.getTime() + leaseMs), firstClaimedAt: r.firstClaimedAt ?? at, version: r.version + 1, updatedAt: at });
      return { kind: 'claimed', record: this.statementReadCopy(r) };
    },
    saveWindow: async (id, version, input, at) => {
      const r = this.statementReadMap.get(id);
      if (!r || r.version !== version || r.status !== 'PENDING') return 'stale';
      Object.assign(r, {
        windows: [...r.windows, structuredClone(input.window)], pagesDone: input.pagesDone, pagesTotal: input.pagesTotal,
        attempts: 0, leaseUntil: null, firstClaimedAt: null, version: r.version + 1, updatedAt: at,
      });
      return 'saved';
    },
    finish: async (id, version, outcome, at) => {
      const r = this.statementReadMap.get(id);
      if (!r || r.version !== version || r.status !== 'PENDING') return 'stale';
      Object.assign(r, {
        status: outcome.status, result: outcome.status === 'DONE' ? structuredClone(outcome.result) : null, failReason: outcome.status === 'FAILED' ? outcome.failReason : null,
        windows: [], leaseUntil: null, version: r.version + 1, updatedAt: at,
        ...(outcome.status === 'DONE' ? { pagesDone: outcome.pagesDone, pagesTotal: outcome.pagesTotal, paymentAccountId: outcome.paymentAccountId ?? null, aiSuggestions: outcome.aiSuggestions ? structuredClone(outcome.aiSuggestions) : null, ...memorySummary(outcome.result) } : {}),
      });
      return 'saved';
    },
    setPaymentAccount: async (organizationId, id, paymentAccountId, at) => {
      const r = this.statementReadMap.get(id);
      if (!r || r.organizationId !== organizationId || !statementOwnedBy(r)) return null;
      if (paymentAccountId && !this.paymentAccountMap.has(paymentAccountId)) throw new ForeignKeyViolation('bank_statement_reads_paymentAccountId_fkey');
      Object.assign(r, { paymentAccountId, updatedAt: at });
      return this.statementReadCopy(r);
    },
    release: async (id) => {
      const r = this.statementReadMap.get(id);
      if (r) r.leaseUntil = null;
    },
    listPendingForSweep: async (at, limit) =>
      [...this.statementReadMap.values()]
        .filter((r) => r.status === 'PENDING' && (r.leaseUntil === null || r.leaseUntil <= at))
        .sort(compareByCreatedAtThenId)
        .slice(0, limit)
        .map((r) => this.statementReadCopy(r)),
    listFor: async (organizationId, limit) =>
      [...this.statementReadMap.values()]
        .filter((r) => r.organizationId === organizationId && statementOwnedBy(r))
        .sort((a, b) => -compareByCreatedAtThenId(a, b))
        .slice(0, limit)
        .map((r) => this.statementReadCopy(r)),
    scheduleReads: async (organizationId) =>
      [...this.statementReadMap.values()]
        .filter((r) => r.organizationId === organizationId && statementOwnedBy(r) && r.paymentAccountId && (r.status === 'DONE' || r.status === 'REVIEW' || r.status === 'CONFIRMED'))
        .sort((a, b) => -compareByCreatedAtThenId(a, b))
        .slice(0, SCHEDULE_READS_LIMIT)
        .map((r) => ({ id: r.id, paymentAccountId: r.paymentAccountId!, status: r.status as StatementScheduleReadRecord['status'], createdAt: r.createdAt, periodTo: r.periodTo ?? null })),
    listExpired: async (at, limit) =>
      [...this.statementReadMap.values()]
        .filter((r) => r.expiresAt !== null && r.expiresAt <= at && (r.status !== 'CONFIRMED' || r.source === 'agent'))
        .sort(compareByCreatedAtThenId)
        .slice(0, limit)
        .map((r) => this.statementReadCopy(r)),
    remove: async (organizationId, id, agentOf) => {
      const r = this.statementReadMap.get(id);
      if (!r || r.organizationId !== organizationId || !statementOwnedBy(r, agentOf)) return null;
      this.statementReadMap.delete(id);
      this.statementChoiceMap.delete(id);
      return this.statementReadCopy(r);
    },
  };

  readonly recordsExport: RecordsExportRepository = {
    // MUT-908: one process, one writer per profile (local mode); the live maps are the snapshot.
    snapshot: async () => ({ pages: this.recordsExport, close: async () => {} }),
    profilePage: async (organizationId, field, afterKey, limit) => {
      const map = this.exportMaps()[field] as Map<string, unknown>;
      // MUT-2452: a person's You holds what they took from every business.
      const you = this.orgs.get(organizationId)?.personalOwnerUserId ?? null;
      const isPersonsOwn = (row: OwnWithdrawalRecord) => you !== null && row.personUserId === you;
      const owned = field === 'counters'
        ? (key: string) => key.startsWith(`${organizationId}:`)
        : (_key: string, row: unknown) => (row as { organizationId: string }).organizationId === organizationId || (field === 'ownWithdrawals' && isPersonsOwn(row as OwnWithdrawalRecord));
      const page = pageOfMap(map, (key, row) => owned(key, row), afterKey, limit);
      // MUT-1059: the printed time stays on the server (and in the device's own snapshot); the records file never carried it,
      // exactly as Prisma's export column list leaves it out.
      if (field === 'exps') for (const [, row] of page.entries) delete (row as { occurredTime?: unknown }).occurredTime;
      if (field === 'ownWithdrawals' && you === null) for (const [, row] of page.entries) withoutYouNote(row as OwnWithdrawalRecord);
      // MUT-1956: `privateSale` is in the file only when true (absent reads false), the same on both stores.
      if (field === 'pays') for (const [, row] of page.entries) if (!(row as { privateSale?: boolean }).privateSale) delete (row as { privateSale?: boolean }).privateSale;
      return page as never;
    },
    inboxPage: async (userId, afterKey, limit) => pageOfMap(this.inbox, (_key, row) => row.userId === userId, afterKey, limit),
    findExportableReceipt: async (organizationId, id) => {
      const row = this.expReceipts.get(id);
      if (!row || row.organizationId !== organizationId || row.status !== 'READY' || row.deletedAt || !row.storageKey) return null;
      return { storageKey: row.storageKey, mimeType: row.mimeType, sizeBytes: row.sizeBytes, objectGeneration: row.objectGeneration ?? null, ...(row.scanStatus ? { scanStatus: row.scanStatus } : {}) };
    },
  };

  /** MUT-359. Synchronous inside each method, so concurrent claims of one key resolve to exactly one claim. */
  readonly email: EmailRepository = {
    isSuppressed: async (email) => this.emailSuppressions.has(email),
    suppress: async ({ email, reason, eventId, at }) => {
      if (this.emailSuppressions.has(email)) return { created: false };
      this.emailSuppressions.set(email, { reason, eventId, createdAt: at });
      return { created: true };
    },
    claimDelivery: async (input) => {
      const existing = this.emailDeliveries.get(input.keyDigest);
      if (existing && (existing.status === 'SENT' || (existing.status === 'FAILED' && existing.error?.startsWith(FINAL_REJECTION_PREFIX)) || (existing.status === 'PENDING' && existing.createdAt >= input.staleBefore))) return { status: 'duplicate' };
      const counted = [...this.emailDeliveries.entries()]
        .filter(([key, row]) => key !== input.keyDigest && row.status !== 'FAILED' && row.createdAt >= input.since && row.createdAt <= input.at)
        .map(([, row]) => row);
      if (counted.length >= input.limit.total) return { status: 'capped', scope: 'global' };
      const perRecipient = input.limit.perRecipient;
      if (perRecipient !== null && counted.filter((row) => row.recipientDigest === input.recipientDigest).length >= perRecipient) return { status: 'capped', scope: 'recipient' };
      const id = existing?.id ?? randomUUID();
      this.emailDeliveries.set(input.keyDigest, { id, recipientDigest: input.recipientDigest, status: 'PENDING', createdAt: input.at });
      return { status: 'claimed', id };
    },
    recentOutcomes: async (since, limit) =>
      [...this.emailDeliveries.values()]
        .filter((row) => row.createdAt >= since)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(0, limit)
        .map((row) => ({ status: row.status, error: row.error ?? null, createdAt: row.createdAt })),
    sentKeys: async (keys) => new Set(keys.filter((key) => {
      const row = this.emailDeliveries.get(keyDigestOf(key));
      return row?.status === 'SENT' || row?.status === 'UNCERTAIN' || (row?.status === 'FAILED' && row.error?.startsWith(FINAL_REJECTION_PREFIX) === true);
    })),
    finishDelivery: async (id, outcome) => {
      for (const row of this.emailDeliveries.values()) {
        if (row.id !== id) continue;
        row.status = 'providerId' in outcome ? 'SENT' : outcome.uncertain ? 'UNCERTAIN' : 'FAILED';
        if ('error' in outcome) row.error = outcome.error;
      }
    },
    countDeliveries: async ({ since, until }) => [...this.emailDeliveries.values()].filter((row) => row.status !== 'FAILED' && row.createdAt >= since && row.createdAt <= until).length,
    pruneDeliveries: async (before) => {
      let removed = 0;
      for (const [key, row] of this.emailDeliveries) {
        if (row.createdAt < before) {
          this.emailDeliveries.delete(key);
          removed++;
        }
      }
      return removed;
    },
  };

  // MUT-367 (ADR-178): the review queue. Each method runs without an await: the stand-in for Prisma's transaction and lock.
  /** MUT-333 (R1): deleted profiles' bucket prefixes waiting to be emptied; outside the snapshot like the billing maps. */
  private readonly storagePurges = new Map<string, Date>();

  readonly accountPurge: AccountPurgeRepository = {
    listDue: async (at, limit) =>
      [...this.people.values()]
        .filter((u) => isDueForPurge(u.closure, at))
        .sort((a, b) => (a.closure!.purgeLastTriedAt?.getTime() ?? -Infinity) - (b.closure!.purgeLastTriedAt?.getTime() ?? -Infinity) || a.closure!.deleteAfter.getTime() - b.closure!.deleteAfter.getTime())
        .slice(0, limit)
        .map((u) => ({ ...u })),
    countClosing: async (at) => {
      const closing = [...this.people.values()].filter((u) => u.closure);
      return { closing: closing.length, due: closing.filter((u) => isDueForPurge(u.closure, at)).length };
    },
    claim: async (userId, at) => {
      const u = this.people.get(userId);
      if (!u?.closure || !isDueForPurge(u.closure, at)) return null;
      u.closure = { ...u.closure, purgeStartedAt: u.closure.purgeStartedAt ?? at, purgeLastTriedAt: at };
      return { ...u };
    },
    planOf: async (userId, at = new Date()) => {
      const u = this.people.get(userId);
      if (!u) return null;
      const decision = this.purgeDecisionFor(userId), suite = this.suiteClosureOf(userId, at, decision.deleteProfileIds);
      return {
        userId,
        ...decision,
        stripeCustomerIds: [...[...this.billingAccounts.values()].filter((a) => a.userId === userId).map((a) => a.stripeCustomerId), ...(suite?.stripeCustomerIds ?? [])],
        billingWaits: suite?.waits === true,
        sharedBillingAccountIds: suite?.shared ?? [],
      };
    },
    purge: async (userId, at) => {
      const u = this.people.get(userId);
      if (!u?.closure?.purgeStartedAt) return null;
      const decision = this.purgeDecisionFor(userId);
      // R18: never with other people's work in it; nothing is written.
      if (decision.blockedProfileIds.length > 0) throw new StateConflict('account', 'PROFILE_HAS_MEMBERS');
      // MUT-2653 (ADR-797): the engine's records, while their Identity link is still there.
      const suite = this.suiteClosureOf(userId, at, decision.deleteProfileIds);
      if (suite?.waits) throw new StateConflict('account', 'BILLING_PAYER');
      if (suite) this.billingEngine!.amend((s, payments) => closeOutState(s, payments, suite, decision.deleteProfileIds, dayOf(at)));
      const deleted = new Set(decision.deleteProfileIds);
      // MUT-834: the handover's own writes (its audit is the purge's tombstone set, reason account_deleted).
      for (const { organizationId, toUserId } of decision.transfers) this.applyHandOver({ organizationId, fromUserId: userId, toUserId, at, keepFrom: false });
      // D8 / MUT-324 review: every acceptance the person ever recorded goes, wherever it was written.
      this.dropEvents((e) => (e.action === 'user.terms_accepted' && e.actorId === userId) || deleted.has(e.organizationId));
      this.paperCopies.owe(deleted, this.documentRequests.atMakhzanOf(deleted), at);
      this.dropProfiles(deleted);
      for (const id of deleted) this.storagePurges.set(id, at);
      const auditRowsScrubbed = this.anonymize(userId);
      // MUT-735 (ADR-281): the person's usage as the payer, the deleted profiles' events, and their name as an actor.
      this.usage.forgetPerson(userId, deleted);
      // MUT-580: their referral goes; the ones they made keep their key; their links go (setup links lose them).
      this.partners.forgetPerson(userId);
      // MUT-1072: the person's senders, and every sender pointing to a deleted profile.
      this.receiptEmailSenders.forget(userId, deleted);
      // MUT-980: their message templates and office name.
      this.accountantMessageTemplates.forget(userId);
      // MUT-2001: the requests they sent go (as the FK cascade); the ones sent to them lose the binding (SET NULL).
      for (const [id, r] of this.accountantRequestMap) {
        if (r.accountantUserId === userId) this.accountantRequestMap.delete(id);
        else if (r.targetUserId === userId || (r.targetEmail !== null && r.targetEmail === u.email)) Object.assign(r, { targetUserId: null, targetEmail: null, note: null });
      }
      // MUT-1407: their client records and numbering ranges.
      this.clientRecords.forgetPerson(userId);
      this.officeEntryRows.forgetPerson(userId);
      this.documentNoteRows.forgetPerson(userId);
      // MUT-981: their sends and mutes, the messages they received or that went to a deleted profile; their name leaves the rest.
      this.accountantMessages.forget(userId, deleted);
      // MUT-992: who added an employee or set an item, on profiles that survive (plain ids, R14).
      this.payroll.forgetUser(userId);
      // MUT-1901: who started or reviewed a Form 101, on profiles that survive (plain ids).
      this.form101.forgetUser(userId);
      // MUT-507: who uploaded or approved an inbox item, on profiles that survive (SET NULL).
      this.incomeInvoices.forgetUser(userId);
      // MUT-1297: the copies addresses they own, on profiles that survive (SET NULL).
      this.invoiceCopies.forgetUser(userId);
      // MUT-1073: their forwarded emails, and every one in a deleted profile.
      this.inboundEmails.forget(userId, deleted);
      // MUT-581: their paid invoices stay as payment truth, naming no one.
      this.billingInvoices.forgetPerson(userId);
      // MUT-1112: their consent answers go; the anonymous counters stay.
      this.consents.forgetPerson(userId);
      this.mailMeasurement.forgetPerson(userId);
      // MUT-1238 (M3): their support threads, and the ones asked from their address.
      this.support.forgetPerson(userId, u.email);
      // MUT-1711: a deleted profile's conversations go with it.
      for (const id of deleted) this.support.forgetProfile(id);
      // MUT-1224: their moments ledger and first-eligible stamps go; switches name no person.
      this.moments.forgetPerson(userId);
      // MUT-1151: their security alerts and devices go; incidents stay, naming no one.
      this.security.forgetPerson(userId);
      // MUT-1060: their id leaves the books-check rows; a deleted profile's runs, findings and dismissals go.
      this.booksCheck.forgetPerson(userId);
      for (const id of deleted) this.booksCheck.forgetOrganization(id);
      for (const link of this.setupLinks.values()) if (link.purpose === 'SIGNUP' && link.partnerLinkId && !this.partners.hasLink(link.partnerLinkId)) link.partnerLinkId = null;
      for (const event of purgeAuditRows(userId, decision)) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      this.dropPerson(u);
      return { ...decision, auditRowsScrubbed };
    },
    listStoragePurges: async (limit) =>
      [...this.storagePurges]
        .sort((a, b) => a[1].getTime() - b[1].getTime() || a[0].localeCompare(b[0]))
        .slice(0, limit)
        .map(([id]) => id),
    finishStoragePurge: async (organizationId) => {
      this.storagePurges.delete(organizationId);
    },
  };

  /**
   * MUT-644 (ADR-277): closed profiles' issuing rows. The issuing maps sit outside dropProfiles (the purge leaves them,
   * ADR-260), so a profile id found there with no profile is a closed one.
   */
  readonly issuingRetention: IssuingRetentionRepository = {
    listClosed: async (filter, limit) => {
      const ids = new Set<string>();
      for (const map of [this.issuerMap, this.issuedCounterMap, this.issuerLogoMap, this.issuerSignImageMap, this.issuedDocMap, this.issuedOriginals, this.issuedCancellations, this.consentMap] as Array<Map<string, { organizationId: string }>>) {
        for (const row of map.values()) if (!this.orgs.has(row.organizationId)) ids.add(row.organizationId);
      }
      for (const id of this.cancellationCounters.keys()) if (!this.orgs.has(id)) ids.add(id);
      const query = filter.query?.trim().toLowerCase();
      return [...ids]
        .map((id) => this.retainedProfile(id))
        .filter((p) => (filter.dueBefore === undefined ? true : p.oldestDocumentDate === null || p.oldestDocumentDate < filter.dueBefore))
        .filter((p) => (query ? (p.legalName ?? '').toLowerCase().includes(query) || (p.vatId ?? '').startsWith(query) : true))
        .sort((a, b) => (a.oldestDocumentDate ?? '').localeCompare(b.oldestDocumentDate ?? '') || a.organizationId.localeCompare(b.organizationId))
        .slice(0, limit);
    },
    getClosed: async (organizationId) => (this.orgs.has(organizationId) || !this.holdsIssuing(organizationId) ? null : this.retainedProfile(organizationId)),
    sweep: async (organizationId, dueBefore, at) => {
      if (this.orgs.has(organizationId)) return { kind: 'not_closed' };
      if (!this.holdsIssuing(organizationId)) return { kind: 'nothing' };
      const all = this.retainedDocuments(organizationId);
      const due = all.filter((d) => d.retainedFrom < dueBefore);
      if (due.length === 0 && all.length > 0) return { kind: 'not_due', oldestDocumentDate: all[0]!.retainedFrom };
      let rows = 0;
      for (const { doc } of due) rows += this.dropRetainedDocument(doc);
      const remaining = all.length - due.length;
      const profileRows = remaining === 0;
      if (profileRows) rows += this.dropRetainedProfileRows(organizationId);
      const swept = { documents: due.length, cancellations: due.filter((d) => d.cancelled).length, oldest: due[0]?.retainedFrom ?? null, newest: due.at(-1)?.retainedFrom ?? null };
      const event = this.appendRetentionEvent(organizationId, 'SWEPT', retentionSweepMetadata(swept, rows, remaining, profileRows), at);
      return { kind: 'swept', documents: swept.documents, cancellations: swept.cancellations, rows, remaining, profileRows, event };
    },
    erase: async (organizationId, reference, at) => {
      if (this.orgs.has(organizationId)) return { kind: 'not_closed' };
      if (!this.holdsIssuing(organizationId)) return { kind: 'nothing' };
      const handed = this.issuingRetentionLog.filter((e) => e.organizationId === organizationId && handsOverArchive(e, at)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).at(-1);
      if (!handed) return { kind: 'archive_not_handed_over' };
      const all = this.retainedDocuments(organizationId);
      let rows = 0;
      for (const { doc } of all) rows += this.dropRetainedDocument(doc);
      rows += this.dropRetainedProfileRows(organizationId);
      const documents = all.length;
      const cancellations = all.filter((d) => d.cancelled).length;
      const event = this.appendRetentionEvent(organizationId, 'ERASED', { reference, documents, cancellations, rows, archiveEventId: handed.id }, at);
      return { kind: 'erased', documents, cancellations, rows, event };
    },
    record: async (organizationId, action, metadata, at) => this.appendRetentionEvent(organizationId, action, metadata, at),
    events: async (organizationId) =>
      this.issuingRetentionLog
        .filter((e) => e.organizationId === organizationId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((e) => ({ ...e, metadata: structuredClone(e.metadata) })),
  };

  private holdsIssuing(organizationId: string): boolean {
    const mine = (row: { organizationId: string }) => row.organizationId === organizationId;
    return (
      this.cancellationCounters.has(organizationId) ||
      [this.issuerMap, this.issuedCounterMap, this.issuerLogoMap, this.issuerSignImageMap, this.issuedDocMap, this.issuedOriginals, this.issuedCancellations, this.consentMap].some((map) => [...(map as Map<string, { organizationId: string }>).values()].some(mine))
    );
  }

  /** A closed profile's documents with the date each one's 7 years count from, oldest first. */
  private retainedDocuments(organizationId: string): Array<{ doc: IssuedDocumentRecord; retainedFrom: string; cancelled: boolean }> {
    return [...this.issuedDocMap.values()]
      .filter((d) => d.organizationId === organizationId)
      .map((doc) => {
        const cancellation = this.issuedCancellations.get(doc.id);
        return { doc, retainedFrom: retentionDateOf(doc.documentDate, cancellation?.cancelledAt ?? null), cancelled: cancellation !== undefined };
      })
      .sort((a, b) => a.retainedFrom.localeCompare(b.retainedFrom) || a.doc.id.localeCompare(b.doc.id));
  }

  private latestConsentOf(organizationId: string, contactKind: string, contact: string): DigitalConsentRecord | null {
    return currentConsent([...this.consentMap.values()].filter((c) => c.organizationId === organizationId && c.contactKind === contactKind && c.contact === contact));
  }

  /** One document with its lines, copies, kept original and cancellation; the rows Postgres would count. */
  private dropRetainedDocument(doc: IssuedDocumentRecord): number {
    let rows = 1 + doc.lines.length + (doc.paymentLines?.length ?? 0) + (this.issuedCopies.get(doc.id)?.length ?? 0);
    this.issuedCopies.delete(doc.id);
    for (const [key, row] of this.deliveryMap) if (row.documentId === doc.id) { this.deliveryMap.delete(key); rows++; }
    if (this.issuedOriginals.delete(doc.id)) rows++;
    if (this.undeliveredOriginals.delete(doc.id)) rows++;
    if (this.issuedCancellations.delete(doc.id)) rows++;
    // MUT-1975: a conversion goes with the document it issued (one row each).
    if (this.quoteConversions.delete(doc.id)) rows++;
    rows += this.issuedClearances.get(doc.id)?.length ?? 0;
    this.issuedClearances.delete(doc.id);
    rows += this.documentNoteRows.dropDocument(doc.id);
    this.issuedDocMap.delete(doc.id);
    return rows;
  }

  /** The profile's own rows: business details, counters, logos, the cancellation counter. */
  private dropRetainedProfileRows(organizationId: string): number {
    let rows = 0;
    for (const map of [this.issuerMap, this.issuedCounterMap, this.issuerLogoMap, this.issuerSignImageMap, this.consentMap] as Array<Map<string, { organizationId: string }>>) {
      for (const [key, row] of map) if (row.organizationId === organizationId) { map.delete(key); rows++; }
    }
    if (this.cancellationCounters.delete(organizationId)) rows++;
    return rows;
  }

  private retainedProfile(organizationId: string): RetainedIssuingProfile {
    const issuer = this.issuerMap.get(organizationId);
    const documents = this.retainedDocuments(organizationId);
    return {
      organizationId,
      legalName: issuer?.legalName ?? null,
      vatId: issuer?.vatId ?? null,
      documents: documents.length,
      cancellations: documents.filter((d) => d.cancelled).length,
      oldestDocumentDate: documents[0]?.retainedFrom ?? null,
      newestDocumentDate: documents.at(-1)?.retainedFrom ?? null,
    };
  }

  private appendRetentionEvent(organizationId: string, action: IssuingRetentionAction, metadata: JsonObject, at: Date): IssuingRetentionEventRecord {
    const event: IssuingRetentionEventRecord = { id: randomUUID(), organizationId, action, metadata: structuredClone(metadata), createdAt: at };
    this.issuingRetentionLog.push(event);
    return { ...event, metadata: structuredClone(metadata) };
  }

  /** MUT-333: the shared rule (accounts/purge-plan.ts) over this store's own rows. */
  private suiteClosureOf(userId: string, at: Date, deletedOrgIds: readonly string[] = []): SuiteClosure | null {
    const user = this.people.get(userId);
    if (!user || !this.billingEngine) return null;
    const uid = [...this.identityLinks.values()].find((r) => r.userId === userId)?.uid ?? null;
    return this.billingEngine.amend((s, payments) => decideSuiteClosure(footprintOf(s, payments, { uid, email: user.emailVerifiedAt ? user.email : null }, deletedOrgIds), dayOf(at)));
  }

  private purgeDecisionFor(userId: string) {
    const ids = new Set([...this.members.values()].filter((m) => m.userId === userId).map((m) => m.organizationId));
    for (const o of this.orgs.values()) if (o.ownerUserId === userId || o.personalOwnerUserId === userId) ids.add(o.id);
    const profiles = [...ids].map((id) => this.orgs.get(id)).filter((o): o is Organization => o !== undefined);
    const othersOf = (organizationId: string): PurgeCandidate[] =>
      [...this.members.values()]
        .filter((m) => m.organizationId === organizationId && m.userId !== userId)
        .flatMap((m) => {
          const person = this.people.get(m.userId);
          return person ? [{ userId: m.userId, role: m.role, status: person.status, deleteAfter: person.closure?.deleteAfter ?? null, membershipCreatedAt: m.createdAt }] : [];
        });
    return decidePurge(userId, profiles, othersOf);
  }

  private dropEvents(drop: (event: AuditEventRecord) => boolean): void {
    for (let i = this.events.length - 1; i >= 0; i--) if (drop(this.events[i]!)) this.events.splice(i, 1);
  }

  /** Every row of the deleted profiles, in every map that holds a profile's rows. */
  private dropProfiles(deleted: ReadonlySet<string>): void {
    const inDeleted = (row: { organizationId: string }) => deleted.has(row.organizationId);
    const maps: Array<Map<string, { organizationId: string }>> = [
      this.keys, this.ints, this.idem, this.custs, this.projs, this.officeMatters, this.refs, this.rates, this.agrs, this.insts, this.charges, this.recs, this.supps,
      this.versions, this.files, this.pays, this.allocs, this.credits, this.props, this.members, this.exps, this.expCats, this.expReceipts,
      this.convs, this.expGroups, this.groupMarks, this.groupProjects, this.vendorMap, this.vendorNames, this.refundMap, this.paymentAccountMap, this.chequeMap,
      // MUT-308: a firm's bills, their payments and allocations.
      this.billMap, this.billPaymentMap, this.billAllocMap,
      this.contactImportMap,
      this.budgetMaps.budgets, this.budgetMaps.budgetLines, this.budgetMaps.budgetLineChanges, this.budgetMaps.budgetSettings,
      this.savingsGoalMaps.savingsGoals, this.savingsGoalMaps.savingsGoalEntries, this.ownWithdrawalRows,
      this.regularItemRows, this.regularDismissedRows, this.regularMonthRows,
    ];
    // MUT-1515: a transfer to a deleted profile goes with it (ON DELETE CASCADE).
    for (const [id, l] of this.budgetMaps.budgetLines) if (l.transferProfileId && deleted.has(l.transferProfileId)) this.budgetMaps.budgetLines.delete(id);
    for (const map of maps) for (const [key, row] of map) if (inDeleted(row)) map.delete(key);
    // MUT-992: the deleted profiles' employees and checklist items (ON DELETE CASCADE); their files went with `files`.
    this.payroll.dropProfiles(deleted);
    this.payrollHoursRows.dropProfiles(deleted);
    // MUT-1901: their Form 101 versions (ON DELETE CASCADE).
    this.form101.dropProfiles(deleted);
    // MUT-1406: the deleted profiles' tax identities (ON DELETE CASCADE).
    this.taxIdentities.dropProfiles(deleted);
    // MUT-1164: their accounting-export card maps (ON DELETE CASCADE).
    this.accountingExport.dropProfiles(deleted);
    this.generalLedger.dropProfiles(deleted);
    this.backgroundJobs.dropProfiles(deleted);
    // MUT-1970: their business identity version and partner events.
    this.partnerEventRows.dropProfiles(deleted);
    this.partnerDeviceRows.dropProfiles(deleted);
    this.entitlementRows.dropProfiles(deleted);
    // MUT-1740 / MUT-1883: their brand pack and brand.
    for (const id of deleted) {
      this.brandPackMap.delete(id);
      this.businessBrandMap.delete(id);
    }
    // MUT-1407: the deleted profiles' accountant records (ON DELETE CASCADE).
    this.clientRecords.dropProfiles(deleted);
    // MUT-507: the deleted profiles' invoice-inbox items (their files go with the profile's prefix).
    this.incomeInvoices.dropProfiles(deleted);
    // MUT-1297: the deleted profiles' copies addresses and emails (ON DELETE CASCADE).
    this.invoiceCopies.dropProfiles(deleted);
    // MUT-507 slice 5: the walk-in client marker (ON DELETE CASCADE).
    for (const organizationId of deleted) this.walkInCustomers.delete(organizationId);
    for (const [key, grant] of this.grants) if (grant.organizationId !== null && deleted.has(grant.organizationId)) this.grants.delete(key);
    // MUT-559: ON DELETE CASCADE, as in Postgres.
    for (const [key, grant] of this.accountantGrantMap) if (deleted.has(grant.organizationId)) this.accountantGrantMap.delete(key);
    // MUT-1547: a deleted office leaves its grants without an office (SET NULL).
    for (const grant of this.accountantGrantMap.values()) if (grant.officeOrganizationId !== null && deleted.has(grant.officeOrganizationId)) grant.officeOrganizationId = null;
    // MUT-1098: ON DELETE CASCADE, as in Postgres.
    for (const [key, invite] of this.ownerInviteMap) if (deleted.has(invite.organizationId)) this.ownerInviteMap.delete(key);
    // MUT-782: ON DELETE CASCADE, the profile's VAT period choice and records.
    for (const organizationId of deleted) {
      this.vatKinds.delete(organizationId);
      this.profilePrompts.delete(organizationId);
    }
    for (const key of this.billCounters.keys()) if (deleted.has(key.slice(0, key.indexOf(':')))) this.billCounters.delete(key);
    for (const [key, record] of this.vatRecords) if (deleted.has(record.organizationId)) this.vatRecords.delete(key);
    // MUT-560: ON DELETE CASCADE, links and then their viewers.
    for (const [key, link] of this.shareLinkMap) if (deleted.has(link.organizationId)) this.shareLinkMap.delete(key);
    for (const [key, viewer] of this.shareLinkViewerMap) if (!this.shareLinkMap.has(viewer.shareLinkId)) this.shareLinkViewerMap.delete(key);
    // MUT-665: ON DELETE CASCADE, the profile's statement links.
    for (const [key, link] of this.statementLinkMap) if (deleted.has(link.organizationId)) this.statementLinkMap.delete(key);
    for (const [key, link] of this.quoteLinkMap) if (deleted.has(link.organizationId)) this.quoteLinkMap.delete(key);
    for (const [key, acceptance] of this.quoteAcceptanceMap) if (deleted.has(acceptance.organizationId)) this.quoteAcceptanceMap.delete(key);
    this.businessPapers.dropOrganizations(deleted);
    this.paperCopies.dropOrganizations(deleted);
    this.documentRequests.dropOrganizations(deleted);
    this.documentRequestBatches.dropOrganizations(deleted);
    for (const [key, request] of this.quoteChangeRequestMap) if (deleted.has(request.organizationId)) this.quoteChangeRequestMap.delete(key);
    for (const [key, mark] of this.noteMarks) if (deleted.has(mark.organizationId)) this.noteMarks.delete(key);
    this.quoteDrafts.dropOrganizations(deleted);
    for (const id of deleted) this.businessTeamRows.delete(id);
    for (const id of deleted) this.teamDetailsCarries.delete(id);
    for (const id of deleted) this.heldLetterheadMap.delete(id);
    for (const id of deleted) this.businessSetupRows.leases.delete(id);
    for (const id of deleted) this.billingDetailsRows.delete(id);
    for (const [key, editor] of this.businessSetupRows.editors) if (deleted.has(editor.organizationId)) this.businessSetupRows.editors.delete(key);
    this.repeatSchedules.dropOrganizations(deleted);
    // SET NULL, as in Postgres: a subscription is the payer's, and the payer's own are deleted with their account.
    for (const sub of this.billingSubs.values()) if (sub.organizationId !== null && deleted.has(sub.organizationId)) sub.organizationId = null;
    for (const key of this.counters.keys()) if (deleted.has(key.slice(0, key.indexOf(':')))) this.counters.delete(key);
    for (const id of deleted) this.orgs.delete(id);
  }

  /** D7, R3: on every profile that survives, the person's records lose their name and the audit loses its details. */
  private anonymize(userId: string): number {
    for (const e of this.exps.values()) if (e.createdByUserId === userId) e.createdByUserId = null;
    for (const r of this.expReceipts.values()) {
      if (r.uploadedByUserId === userId) r.uploadedByUserId = null;
      if (r.approvedByUserId === userId) r.approvedByUserId = null;
    }
    for (const c of this.convs.values()) if (c.createdByUserId === userId) c.createdByUserId = null;
    for (const g of this.expGroups.values()) if (g.createdByUserId === userId) g.createdByUserId = null;
    // MUT-2452: the business keeps what was taken, without who; a note written on their You goes with them.
    for (const w of this.ownWithdrawalRows.values()) {
      if (w.personUserId !== userId) continue;
      if (w.noteFrom === 'YOU') Object.assign(w, { note: null, noteFrom: null });
      w.personUserId = null;
    }
    // MUT-1515: who approved, prepared, added or changed a budget (plain ids).
    for (const b of this.budgetMaps.budgets.values()) {
      if (b.approvedByUserId === userId) b.approvedByUserId = null;
      if (b.preparedByUserId === userId) b.preparedByUserId = null;
    }
    for (const l of this.budgetMaps.budgetLines.values()) {
      if (l.createdByUserId === userId) l.createdByUserId = null;
      if (l.changedByUserId === userId) l.changedByUserId = null;
    }
    for (const c of this.budgetMaps.budgetLineChanges.values()) if (c.userId === userId) c.userId = null;
    for (const a of this.paymentAccountMap.values()) if (a.createdByUserId === userId) a.createdByUserId = null;
    for (const c of this.chequeMap.values()) if (c.createdByUserId === userId) c.createdByUserId = null;
    for (const i of this.contactImportMap.values()) if (i.createdByUserId === userId) i.createdByUserId = null;
    for (const p of this.pays.values()) if (p.createdByUserId === userId) p.createdByUserId = null;
    for (const r of this.recs.values()) if (r.createdByUserId === userId) r.createdByUserId = null;
    for (const [key, row] of this.idem) if (mentions(row.responseBody, userId)) this.idem.delete(key);
    let scrubbed = 0;
    for (const e of this.events) {
      if ((e.actorId === userId || e.entityId === userId || mentions(e.metadata, userId)) && e.metadata !== undefined) {
        delete e.metadata;
        scrubbed++;
      }
    }
    return scrubbed;
  }

  /** Every row that is the person's own, then the person (D9, R4). */
  private dropPerson(person: UserRecord): void {
    const id = person.id;
    for (const [key, m] of this.members) if (m.userId === id) this.members.delete(key);
    for (const [key, d] of this.pushDeviceBySession) if (d.userId === id) this.pushDeviceBySession.delete(key);
    for (const [key, s] of this.sessionsById) if (s.userId === id) this.sessionsById.delete(key);
    for (const [key, p] of this.passkeyMap) if (p.userId === id) this.passkeyMap.delete(key);
    for (const [key, link] of this.identityLinks) if (link.userId === id) this.identityLinks.delete(key);
    this.passkeyPrompts.delete(id);
    this.userPrompts.delete(id);
    this.reminderPrefMap.delete(id);
    this.momentProfileMap.delete(id);
    for (const [key, row] of this.checkinSends) if (row.userId === id) this.checkinSends.delete(key);
    this.pilotWelcomes.delete(id);
    this.pilotDroppedSeen.delete(id);
    for (const [key, c] of this.challenges) if (c.userId === id) this.challenges.delete(key);
    for (const [key, link] of this.setupLinks) if (('userId' in link && link.userId === id) || (link.purpose === 'SIGNUP' && 'email' in link && link.email === person.email)) this.setupLinks.delete(key);
    for (const [key, entry] of this.inbox) if (entry.userId === id) this.inbox.delete(key);
    for (const [key, claim] of this.userIdem) if (claim.userId === id) this.userIdem.delete(key);
    for (const [key, acceptance] of this.termsAcceptances) if (acceptance.userId === id) this.termsAcceptances.delete(key);
    for (const [key, grant] of this.grants) if (grant.userId === id) this.grants.delete(key);
    // MUT-1102: the person's notices, and those of the grants just dropped (both ON DELETE CASCADE).
    for (const [key, notice] of this.pilotEndNotices) if (notice.userId === id || !this.grants.has(notice.grantId)) this.pilotEndNotices.delete(key);
    // MUT-752: pilot grants this person referred lose the name (SET NULL).
    for (const grant of this.grants.values()) if (grant.referredByUserId === id) grant.referredByUserId = null;
    for (const grant of this.grants.values()) if (grant.givenByUserId === id) grant.givenByUserId = null;
    for (const [key, grant] of this.featureGrants) if (grant.userId === id) this.featureGrants.delete(key);
    // MUT-559: the person's grants as an accountant (ON DELETE CASCADE), and invites to their address; those they sent
    // as an owner, on profiles that survive, lose their name (SET NULL).
    for (const [key, grant] of this.accountantGrantMap) {
      // Only an invite still PENDING to the address: one a colleague accepted is theirs, and stays (review C).
      if (grant.accountantUserId === id || (grant.status === 'PENDING' && grant.inviteEmail === person.email)) this.accountantGrantMap.delete(key);
      else if (grant.invitedByUserId === id) grant.invitedByUserId = null;
    }
    // MUT-1098: owner invites on profiles that survive keep their history with no person named (SET NULL).
    for (const invite of this.ownerInviteMap.values()) {
      if (invite.invitedByUserId === id) invite.invitedByUserId = null;
      if (invite.acceptedUserId === id) invite.acceptedUserId = null;
      if (invite.targetUserId === id) invite.targetUserId = null;
    }
    // MUT-782: who said Done or reviewed a VAT period on a profile that survives loses the name (PURGE_UNKEYED_USER_COLUMNS).
    for (const record of this.vatRecords.values()) {
      if (record.doneByUserId === id) record.doneByUserId = null;
      if (record.reviewedByUserId === id) record.reviewedByUserId = null;
    }
    // MUT-560: links the person created on profiles that survive stay, revocable by the remaining owners (SET NULL).
    for (const link of this.shareLinkMap.values()) if (link.createdByUserId === id) link.createdByUserId = null;
    // MUT-665: statement links the person made on profiles that survive stay with no creator (SET NULL).
    for (const link of this.statementLinkMap.values()) if (link.createdByUserId === id) link.createdByUserId = null;
    for (const link of this.quoteLinkMap.values()) if (link.createdByUserId === id) link.createdByUserId = null;
    for (const acceptance of this.quoteAcceptanceMap.values()) if (acceptance.recordedByUserId === id) acceptance.recordedByUserId = null;
    for (const mark of this.noteMarks.values()) if (mark.markedByUserId === id) mark.markedByUserId = null;
    this.businessPapers.forgetUser(id);
    this.documentRequests.forgetUser(id);
    this.documentRequestBatches.forgetUser(id);
    this.reviewDesk.forgetUser(id);
    this.repeatSchedules.forgetUser(id);
    this.quoteDrafts.forgetUser(id);
    // MUT-763: customers this accountant provisioned stay, with no accountant on record (SET NULL).
    for (const origin of this.provisionOrigins.values()) if (origin.accountantUserId === id) origin.accountantUserId = null;
    this.provisionOrigins.delete(id);
    // MUT-434: grants and decided requests cascade with the person; codes and tokens with their grant.
    for (const [key, g] of this.oauthGrants) {
      if (g.userId !== id) continue;
      for (const [digest, code] of this.oauthCodes) if (code.grantId === key) this.oauthCodes.delete(digest);
      for (const [digest, token] of this.oauthTokens) if (token.grantId === key) this.oauthTokens.delete(digest);
      this.oauthGrants.delete(key);
    }
    for (const [key, r] of this.oauthRequests) if (r.userId === id) this.oauthRequests.delete(key);
    for (const [key, account] of this.billingAccounts) {
      if (account.userId !== id) continue;
      for (const [subKey, sub] of this.billingSubs) if (sub.billingAccountId === account.id) this.billingSubs.delete(subKey);
      this.billingAccounts.delete(key);
    }
    for (const [key, review] of this.reviews) if (review.userId === id) this.reviews.delete(key);
    for (const [key, event] of this.retentionEvents) if (event.userId === id) this.retentionEvents.delete(key);
    for (const [key, change] of this.planChanges) if (change.userId === id) this.planChanges.delete(key);
    this.trialStarts.delete(id);
    this.people.delete(id);
  }

  readonly signupReviews: SignupReviewRepository = {
    list: async ({ state, limit, cursor }) => {
      const rows = [...this.reviews.values()]
        .filter((r) => (state === 'pending' ? r.decision === null : r.decision !== null))
        .filter((r) => (cursor ? isAfterCursor(r, cursor) : true))
        .sort(compareByCreatedAtThenId);
      const items = rows.slice(0, limit).map((r) => {
        const person = r.userId ? this.people.get(r.userId) : undefined;
        return { ...cloneReview(r), person: person ? { email: person.email, displayName: person.displayName, locale: person.locale } : null };
      });
      const last = items.at(-1);
      return { items, nextCursor: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null };
    },
    findByUser: async (userId) => {
      const review = [...this.reviews.values()].find((r) => r.userId === userId);
      return review ? cloneReview(review) : null;
    },
    digestFacts: async () => {
      const open = [...this.reviews.values()].filter((r) => r.decision === null);
      return { pending: open.length, unannounced: open.filter((r) => r.notifiedAt === null).sort(compareByCreatedAtThenId).map((r) => r.id) };
    },
    markNotified: async (ids, at) => {
      let count = 0;
      for (const id of ids) {
        const review = this.reviews.get(id);
        if (review && review.notifiedAt === null) {
          review.notifiedAt = at;
          count++;
        }
      }
      return count;
    },
    approve: async ({ userId, at, decidedBy, auditFor }) => {
      const review = [...this.reviews.values()].find((r) => r.userId === userId);
      const person = this.people.get(userId);
      if (!review || !person) return { kind: 'not_found' };
      if (review.decision !== null || person.status !== 'PENDING_REVIEW') return { kind: 'already_decided', review: cloneReview(review) };
      const personal = [...this.orgs.values()].find((o) => o.personalOwnerUserId === userId);
      Object.assign(person, { status: 'ACTIVE', updatedAt: at });
      // MUT-731 (eng review #5): no new trial with Starter on.
      const trialStartedAt = this.billing.starterPlan ? null : at;
      if (trialStartedAt) this.trialStarts.set(userId, trialStartedAt);
      Object.assign(review, { decision: 'APPROVED', decidedAt: at, decidedBy });
      if (personal) for (const event of auditFor(personal.id)) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { kind: 'approved', review: cloneReview(review), user: { ...person }, trialStartedAt };
    },
    decline: async ({ userId, at, decidedBy }) => {
      const review = [...this.reviews.values()].find((r) => r.userId === userId);
      const person = this.people.get(userId);
      if (!review || !person) return { kind: 'not_found' };
      if (review.decision !== null || person.status !== 'PENDING_REVIEW') return { kind: 'already_decided', review: cloneReview(review) };
      const personal = [...this.orgs.values()].find((o) => o.personalOwnerUserId === userId);
      if (this.holdsAnythingBut(userId, personal?.id ?? null)) return { kind: 'not_empty' };
      // Every check passed: delete, as the Prisma transaction does (D12, D28).
      for (const [id, link] of this.setupLinks) if (link.userId === userId || (link.purpose === 'SIGNUP' && link.email === person.email)) this.setupLinks.delete(id);
      for (const [id, s] of this.sessionsById) if (s.userId === userId) this.sessionsById.delete(id);
      for (const [key, m] of this.members) if (m.userId === userId) this.members.delete(key);
      for (const [key, a] of this.termsAcceptances) if (a.userId === userId) this.termsAcceptances.delete(key);
      // MUT-433: Prisma cascades a declined person's feature rows; the memory store drops them the same way.
      for (const [key, g] of this.featureGrants) if (g.userId === userId) this.featureGrants.delete(key);
      for (const [key, l] of this.identityLinks) if (l.userId === userId) this.identityLinks.delete(key);
      this.trialStarts.delete(userId);
      for (const [key, a] of this.vendorAliasMap) if (a.userId === userId) this.vendorAliasMap.delete(key);
      if (personal) {
        for (let i = this.events.length - 1; i >= 0; i--) if (this.events[i]!.organizationId === personal.id) this.events.splice(i, 1);
        this.orgs.delete(personal.id);
      }
      this.people.delete(userId);
      Object.assign(review, { userId: null, decision: 'DECLINED', decidedAt: at, decidedBy });
      return { kind: 'declined', review: cloneReview(review), person: { email: person.email, locale: person.locale } };
    },
  };

  /**
   * MUT-367 (D12): whether the account holds anything a decline would lose besides its empty personal profile. The
   * Prisma store gets the same answer from its foreign keys (RESTRICT) plus explicit grant and billing checks.
   */
  private holdsAnythingBut(userId: string, personalOrganizationId: string | null): boolean {
    if ([...this.members.values()].some((m) => m.userId === userId && m.organizationId !== personalOrganizationId)) return true;
    if ([...this.orgs.values()].some((o) => o.ownerUserId === userId && o.id !== personalOrganizationId)) return true;
    if ([...this.grants.values()].some((g) => g.userId === userId || (personalOrganizationId !== null && g.organizationId === personalOrganizationId))) return true;
    if ([...this.billingAccounts.values()].some((a) => a.userId === userId)) return true;
    if ([...this.inbox.values()].some((e) => e.userId === userId)) return true;
    if ([...this.userIdem.values()].some((r) => (r as { userId?: string }).userId === userId)) return true;
    if (personalOrganizationId === null) return false;
    const scoped: Map<string, { organizationId: string }>[] = [this.idem, this.keys, this.ints, this.custs, this.projs, this.refs, this.rates, this.agrs, this.insts, this.charges, this.recs, this.supps, this.versions, this.files, this.pays, this.allocs, this.credits, this.props, this.exps, this.expCats, this.expReceipts, this.convs, this.expGroups, this.groupMarks, this.groupProjects];
    return scoped.some((map) => [...map.values()].some((row) => row.organizationId === personalOrganizationId));
  }

  readonly billing: BillingRepository = {
    starterPlan: false,
    pilotEnd: false,
    malafatPays: false,
    paidBusinessCaps: false,
    paidHardCaps: false,
    overCapGiftOf: async (userId) => {
      if (!this.people.has(userId)) return null;
      const gift = this.overCapGifts.get(userId);
      return gift ? { ...gift } : { usedAt: null, meter: null, month: null };
    },
    claimOverCapGift: async ({ userId, meter, month, at, audit }) => {
      if (!this.people.has(userId) || this.overCapGifts.has(userId)) return false;
      this.overCapGifts.set(userId, { usedAt: at, meter, month });
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return true;
    },
    factsFor: async ({ ownerUserIds, organizationIds }) => {
      const owners = new Set(ownerUserIds);
      const orgs = new Set(organizationIds);
      const accounts = [...this.billingAccounts.values()];
      const payerOf = (accountId: string) => accounts.find((a) => a.id === accountId)?.userId ?? null;
      const subscriptions = [...this.billingSubs.values()]
        .map((sub) => ({ ...sub, userId: payerOf(sub.billingAccountId) }))
        .filter((sub) => (sub.userId !== null && owners.has(sub.userId)) || (sub.organizationId !== null && orgs.has(sub.organizationId)));
      const grants = [...this.grants.values()]
        .filter((g) => (g.userId !== null && owners.has(g.userId)) || (g.organizationId !== null && orgs.has(g.organizationId)))
        .map((g) => ({ ...g }));
      const known = [...owners].filter((id) => this.people.has(id));
      const trialStarts = new Map(known.map((id) => [id, this.trialStarts.get(id) ?? null] as const));
      const starterChosen = new Map(known.map((id) => [id, this.starterChoices.get(id) ?? null] as const));
      const activeBusinesses = new Map<string, string[]>(known.map((id) => [id, [...(this.activeBusinessChoices.get(id) ?? [])]]));
      const lines = await this.organizationLines?.(organizationIds);
      return { subscriptions, grants, trialStarts, starterChosen, activeBusinesses, ...(lines ? { lines } : {}) };
    },
    ownedBusinessesOf: async (ownerUserIds) => {
      const owners = new Set(ownerUserIds);
      const connected = (id: string) => [...this.ints.values()].some((i) => i.organizationId === id && i.provider === 'MALAFAT' && i.status === 'CONNECTED');
      return [...this.orgs.values()]
        .filter((o) => o.ownerUserId !== null && owners.has(o.ownerUserId) && o.personalOwnerUserId === null)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map((o) => ({ organization: { id: o.id, ownerUserId: o.ownerUserId, personalOwnerUserId: o.personalOwnerUserId, billedSeparatelyAt: o.billedSeparatelyAt ?? null }, ownerUserId: o.ownerUserId!, malafatConnected: connected(o.id) }));
    },
    chooseStarter: async (userId, at, audit) => {
      if (!this.people.has(userId)) return false;
      this.starterChoices.set(userId, at);
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return true;
    },
    setActiveBusinesses: async (userId, organizationIds, at, audit) => {
      if (!this.people.has(userId)) return false;
      this.activeBusinessChoices.set(userId, [...organizationIds]);
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return true;
    },
    recordPilotEndNotice: async (input) => {
      if (!this.people.has(input.userId) || !this.grants.has(input.grantId)) throw new ForeignKeyViolation('pilot_end_notices.userId/grantId');
      const key = pilotEndNoticeKey(input);
      const existing = this.pilotEndNotices.get(key);
      if (existing && existing.outcome === 'sent') return { notice: { ...existing }, changed: false };
      const notice: PilotEndNoticeRecord = existing
        ? { ...existing, outcome: input.outcome, reason: input.reason, at: input.at }
        : { id: input.id, userId: input.userId, grantId: input.grantId, stage: input.stage, channel: input.channel, outcome: input.outcome, reason: input.reason, at: input.at };
      this.pilotEndNotices.set(key, notice);
      return { notice: { ...notice }, changed: true };
    },
    pilotEndNoticesOf: async (userIds) => {
      const wanted = new Set(userIds);
      return [...this.pilotEndNotices.values()]
        .filter((n) => wanted.has(n.userId))
        .sort((a, b) => a.at.getTime() - b.at.getTime() || a.id.localeCompare(b.id))
        .map((n) => ({ ...n }));
    },
    pilotRecapCounts: async ({ organizationIds, from, to }) => {
      const orgs = new Set(organizationIds);
      const inWindow = (d: Date) => d >= from && d <= to;
      const quick = new Set(['siri', 'widget', 'quick_action', 'share']);
      // Receipts (row 1, 2): live, filed, uploaded in the window; one row 1 per expense or bill they are filed to.
      const receipts = [...this.expReceipts.values()].filter((r) => orgs.has(r.organizationId) && r.deletedAt === null && r.filingStatus === 'FILED' && inWindow(r.createdAt));
      const owners = new Set(receipts.map((r) => (r.expenseId ? `e:${r.expenseId}` : r.billId ? `b:${r.billId}` : null)).filter((k): k is string => k !== null));
      const withReceipt = new Set([...this.expReceipts.values()].filter((r) => r.deletedAt === null && r.expenseId && r.createdAt <= to).map((r) => r.expenseId as string));
      // Entries (row 6, 7): expenses and captured payments with no receipt and no allocation.
      const expenses = [...this.exps.values()].filter((e) => orgs.has(e.organizationId) && e.deletedAt === null && inWindow(e.createdAt));
      const live = [...this.allocs.values()].filter((a) => !a.releasedAt);
      const allocated = new Set(live.map((a) => a.paymentId));
      const captured = [...this.pays.values()].filter((x) => orgs.has(x.organizationId) && x.origin === 'CAPTURE' && x.status === 'POSTED');
      const bare = captured.filter((x) => inWindow(x.createdAt) && !allocated.has(x.id));
      const bareExpenses = expenses.filter((e) => !withReceipt.has(e.id));
      const documents = [...this.issuedDocMap.values()].filter(
        (d) => orgs.has(d.organizationId) && inWindow(d.issuedAt) && d.originalId === null && (d.docType === 'TAX_INVOICE' || d.docType === 'TAX_INVOICE_RECEIPT' || d.docType === 'RECEIPT'),
      );
      const capturedIds = new Set(captured.map((x) => x.id));
      return {
        receipts: owners.size,
        ai_reads: receipts.filter((r) => r.aiReadStatus === 'DONE').length,
        allocation_api: documents.filter((d) => d.allocationSource === 'API').length,
        supplier_allocation: expenses.filter((e) => e.allocationNumber !== null).length,
        documents: documents.length,
        entries: bareExpenses.length + bare.length,
        quick_capture: expenses.filter((e) => e.captureSource && quick.has(e.captureSource)).length + bare.filter((x) => x.captureSource && quick.has(x.captureSource)).length,
        payment_matches: live.filter((a) => capturedIds.has(a.paymentId) && orgs.has(a.organizationId) && inWindow(a.createdAt)).length,
        conversions: [...this.convs.values()].filter((c) => orgs.has(c.organizationId) && c.deletedAt === null && inWindow(c.createdAt)).length,
        statements_read: [...this.statementReadMap.values()].filter((r) => orgs.has(r.organizationId) && statementOwnedBy(r) && r.status === 'DONE' && inWindow(r.createdAt)).length,
        links_sent:
          [...this.statementLinkMap.values()].filter((l) => orgs.has(l.organizationId) && inWindow(l.createdAt)).length +
          [...this.shareLinkMap.values()].filter((l) => orgs.has(l.organizationId) && inWindow(l.createdAt)).length,
      };
    },
    pilotDocumentsAllowanceOf: async (userId, at) =>
      [...this.grants.values()].reduce<number | null>(
        (best, g) =>
          g.userId === userId && g.cohort !== null && !g.revokedAt && g.expiresAt !== null && g.expiresAt > at && g.documentsPerMonth !== null ? Math.max(best ?? 0, g.documentsPerMonth) : best,
        null,
      ),
    hasLivePilot: async (userId, at) =>
      [...this.grants.values()].some((g) => g.userId === userId && g.cohort !== null && g.tier !== 'ACCOUNTANT' && !g.revokedAt && g.expiresAt !== null && g.expiresAt > at),
    pilotWelcomeSeenOf: async (userId) => this.pilotWelcomes.get(userId) ?? null,
    pilotDroppedSeenOf: async (userId) => this.pilotDroppedSeen.get(userId) ?? null,
    markPilotDroppedSeen: async (userId, at, notBefore) => {
      if (!this.people.has(userId)) return null;
      const stored = this.pilotDroppedSeen.get(userId);
      if (stored && stored >= notBefore) return { seenAt: stored, changed: false };
      this.pilotDroppedSeen.set(userId, at);
      return { seenAt: at, changed: true };
    },
    pilotWatchConsentOf: async (userId) => this.pilotWatchConsents.get(userId) ?? null,
    markPilotWatchConsent: async (userId, at) => {
      if (!this.people.has(userId)) return null;
      const yes = this.pilotWatchConsents.get(userId) ?? at;
      this.pilotWatchConsents.set(userId, yes);
      return yes;
    },
    markPilotWelcomeSeen: async (userId, at) => {
      if (!this.people.has(userId)) return null;
      const seen = this.pilotWelcomes.get(userId) ?? at;
      this.pilotWelcomes.set(userId, seen);
      return seen;
    },
    paidTrialOf: async (userId) => (this.people.has(userId) ? { ...(this.paidTrials.get(userId) ?? { offeredAt: null, usedAt: null }) } : null),
    markPaidTrialOffered: async (userId, at) => {
      if (!this.people.has(userId)) return null;
      const current = this.paidTrials.get(userId) ?? { offeredAt: null, usedAt: null };
      const next = { ...current, offeredAt: current.offeredAt ?? at };
      this.paidTrials.set(userId, next);
      return { ...next };
    },
    markPaidTrialUsed: async (userId, at) => {
      if (!this.people.has(userId)) return null;
      const current = this.paidTrials.get(userId) ?? { offeredAt: null, usedAt: null };
      const next = { ...current, usedAt: current.usedAt ?? at };
      this.paidTrials.set(userId, next);
      return { ...next };
    },
    setTrialStart: async (userId, at) => {
      if (!this.people.has(userId)) return null;
      this.trialStarts.set(userId, at);
      return { trialStartedAt: at };
    },
    trialMailCandidates: async ({ startedAfter, startedUpTo }) =>
      [...this.trialStarts]
        .flatMap(([userId, trialStartedAt]) => {
          const person = this.people.get(userId);
          const inWindow = trialStartedAt > startedAfter && trialStartedAt <= startedUpTo;
          // MUT-333 (R16): a closing account gets no trial reminders.
          return person && person.status === 'ACTIVE' && !person.closure && inWindow ? [{ userId, email: person.email, locale: person.locale, trialStartedAt }] : [];
        })
        .sort((a, b) => a.trialStartedAt.getTime() - b.trialStartedAt.getTime() || a.userId.localeCompare(b.userId)),
    accountantTrialCandidates: async ({ endsAfter, endsUpTo }) =>
      [...this.grants.values()]
        .filter((g) => g.userId !== null && g.givenByUserId !== null && g.cohort === null && g.revokedAt === null && g.expiresAt !== null && g.expiresAt > endsAfter && g.expiresAt <= endsUpTo)
        .flatMap((grant) => {
          const person = this.people.get(grant.userId!);
          return person && person.status === 'ACTIVE' && !person.closure ? [{ userId: person.id, email: person.email, locale: person.locale, grant: { ...grant } }] : [];
        })
        .sort((a, b) => a.grant.expiresAt!.getTime() - b.grant.expiresAt!.getTime() || a.grant.id.localeCompare(b.grant.id)),
    pilotEndCandidates: async ({ endsAfter, endsUpTo }) => {
      const pilotGrants = (userId: string) => [...this.grants.values()].filter((g) => g.userId === userId && g.cohort !== null && g.tier !== 'ACCOUNTANT');
      const userIds = new Set([...this.grants.values()].filter((g) => g.userId !== null && g.cohort !== null && g.tier !== 'ACCOUNTANT' && g.expiresAt !== null && g.expiresAt > endsAfter && g.expiresAt <= endsUpTo).map((g) => g.userId!));
      return [...userIds]
        .flatMap((userId) => {
          const person = this.people.get(userId);
          return person && person.status === 'ACTIVE' && !person.closure
            ? [{ userId, email: person.email, locale: person.locale, displayName: person.displayName, grants: pilotGrants(userId).map((g) => ({ ...g })) }]
            : [];
        })
        .sort((a, b) => Math.min(...a.grants.map((g) => g.expiresAt?.getTime() ?? Infinity)) - Math.min(...b.grants.map((g) => g.expiresAt?.getTime() ?? Infinity)) || a.userId.localeCompare(b.userId));
    },
    offerRenewalCandidates: async ({ endsAfter, endsUpTo }) =>
      [...this.billingSubs.values()]
        .flatMap((sub) => {
          const payer = this.billingAccounts.get(sub.billingAccountId)?.userId ?? null;
          const person = payer ? this.people.get(payer) : undefined;
          const due = sub.offerId !== null && sub.status === 'active' && !sub.cancelAtPeriodEnd && sub.currentPeriodEnd > endsAfter && sub.currentPeriodEnd <= endsUpTo;
          return due && person && person.status === 'ACTIVE' && !person.closure
            ? [{ stripeSubscriptionId: sub.stripeSubscriptionId, offerId: sub.offerId!, currentPeriodEnd: sub.currentPeriodEnd, userId: payer!, email: person.email, locale: person.locale }]
            : [];
        })
        .sort((a, b) => a.currentPeriodEnd.getTime() - b.currentPeriodEnd.getTime() || a.stripeSubscriptionId.localeCompare(b.stripeSubscriptionId)),
    cardTrialCandidates: async ({ endsAfter, endsUpTo }) =>
      [...this.billingSubs.values()]
        .flatMap((sub) => {
          const payer = this.billingAccounts.get(sub.billingAccountId)?.userId ?? null;
          const person = payer ? this.people.get(payer) : undefined;
          const due = sub.status === 'trialing' && !sub.cancelAtPeriodEnd && sub.currentPeriodEnd > endsAfter && sub.currentPeriodEnd <= endsUpTo;
          return due && person && person.status === 'ACTIVE' && !person.closure
            ? [{ stripeSubscriptionId: sub.stripeSubscriptionId, tier: sub.tier, currentPeriodEnd: sub.currentPeriodEnd, userId: payer!, email: person.email, locale: person.locale }]
            : [];
        })
        .sort((a, b) => a.currentPeriodEnd.getTime() - b.currentPeriodEnd.getTime() || a.stripeSubscriptionId.localeCompare(b.stripeSubscriptionId)),
    comebackCandidates: async ({ endedAfter, endedUpTo }) =>
      [...this.billingSubs.values()]
        .filter((sub) => sub.status === 'canceled' && sub.endedAt !== null && sub.endedAt > endedAfter && sub.endedAt <= endedUpTo)
        .sort((a, b) => a.endedAt!.getTime() - b.endedAt!.getTime() || a.stripeSubscriptionId.localeCompare(b.stripeSubscriptionId))
        .flatMap((sub) => {
          const account = this.billingAccounts.get(sub.billingAccountId);
          const person = account?.userId ? this.people.get(account.userId) : undefined;
          return account && person && person.status === 'ACTIVE' && !person.closure
            ? [{ stripeSubscriptionId: sub.stripeSubscriptionId, endedAt: sub.endedAt!, tier: sub.tier, currency: account.currency as 'ILS' | 'USD', userId: account.userId!, email: person.email, locale: person.locale }]
            : [];
        }),
    monthlySummaryCandidates: async ({ trialStartedAfter, now, after, limit, everyone }) => {
      const covering = new Set(['active', 'trialing', 'past_due']);
      const payers = new Set(
        [...this.billingSubs.values()].filter((s) => s.tier !== 'ACCOUNTANT' && covering.has(s.status)).flatMap((s) => this.billingAccounts.get(s.billingAccountId)?.userId ?? []),
      );
      const granted = new Set([...this.grants.values()].filter((g) => g.userId && g.tier !== 'ACCOUNTANT' && !g.revokedAt && (!g.expiresAt || g.expiresAt > now)).map((g) => g.userId!));
      const malafatOrgs = new Set([...this.ints.values()].filter((i) => i.provider === 'MALAFAT' && i.status === 'CONNECTED').map((i) => i.organizationId));
      const malafatOwners = new Set([...this.members.values()].filter((m) => m.role === 'OWNER' && malafatOrgs.has(m.organizationId)).map((m) => m.userId));
      return [...this.people.values()]
        .filter((p) => p.status === 'ACTIVE' && !p.closure && (after === null || p.id > after))
        .filter((p) => everyone === true || payers.has(p.id) || granted.has(p.id) || malafatOwners.has(p.id) || (this.trialStarts.get(p.id) ?? new Date(0)) > trialStartedAfter)
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, limit)
        .map((p) => ({ userId: p.id, email: p.email, locale: p.locale, choice: p.monthlySummaryMail }));
    },
    pastDueCandidates: async () =>
      [...this.billingSubs.values()]
        .filter((sub) => sub.status === 'past_due')
        .sort((a, b) => a.currentPeriodEnd.getTime() - b.currentPeriodEnd.getTime() || a.stripeSubscriptionId.localeCompare(b.stripeSubscriptionId))
        .flatMap((sub) => {
          const payer = this.billingAccounts.get(sub.billingAccountId)?.userId ?? null;
          const person = payer ? this.people.get(payer) : undefined;
          return person && person.status === 'ACTIVE' && !person.closure ? [{ stripeSubscriptionId: sub.stripeSubscriptionId, tier: sub.tier, userId: payer!, email: person.email, locale: person.locale }] : [];
        }),
    createGrant: async (input) => {
      if ((input.userId === null) === (input.organizationId === null)) throw new StateConflict('entitlement_grant', 'ONE_TARGET');
      // MUT-565: the Accountant plan is a person's (the CHECK on entitlement_grants).
      if (input.tier === 'ACCOUNTANT' && input.userId === null) throw new StateConflict('entitlement_grant', 'ACCOUNTANT_PERSON_ONLY');
      if (input.userId !== null && !this.people.has(input.userId)) throw new ForeignKeyViolation('entitlement_grants.userId');
      if (input.organizationId !== null && !this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('entitlement_grants.organizationId');
      const { id, userId, organizationId, tier, reason, expiresAt, grantedBy, at } = input;
      const cohort = input.cohort ?? null;
      const referredByUserId = input.referredByUserId ?? null;
      // MUT-752: the two CHECKs on entitlement_grants.
      if (cohort !== null && expiresAt === null) throw new StateConflict('entitlement_grant', 'PILOT_NEEDS_EXPIRY');
      if (referredByUserId !== null && cohort === null) throw new StateConflict('entitlement_grant', 'REFERRAL_NEEDS_PILOT');
      if (referredByUserId !== null && !this.people.has(referredByUserId)) throw new ForeignKeyViolation('entitlement_grants.referredByUserId');
      const givenByUserId = input.givenByUserId ?? null;
      // MUT-1352: the trial CHECK (a trial always ends) and its foreign key.
      if (givenByUserId !== null && expiresAt === null) throw new StateConflict('entitlement_grant', 'TRIAL_NEEDS_EXPIRY');
      if (givenByUserId !== null && !this.people.has(givenByUserId)) throw new ForeignKeyViolation('entitlement_grants.givenByUserId');
      const documentsPerMonth = input.documentsPerMonth ?? null;
      if (documentsPerMonth !== null && cohort === null) throw new StateConflict('entitlement_grant', 'ALLOWANCE_NEEDS_PILOT');
      if (this.grants.has(id)) throw new UniqueViolation('entitlement_grants.id');
      const grant: EntitlementGrantRecord = { id, userId, organizationId, tier, reason, expiresAt, grantedBy, createdAt: at, revokedAt: null, cohort, referredByUserId, givenByUserId, documentsPerMonth };
      this.grants.set(grant.id, grant);
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { ...grant };
    },
    replaceGrant: async (revokeId, input) => {
      const old = this.grants.get(revokeId);
      if (!old || old.revokedAt || old.givenByUserId !== input.givenByUserId || (old.expiresAt && old.expiresAt <= input.at)) return { kind: 'gone' };
      // createGrant refuses before it writes; then the old grant's revoke is undone, so a refusal writes nothing.
      old.revokedAt = input.at;
      try {
        const grant = await this.billing.createGrant(input);
        return { kind: 'replaced', grant };
      } catch (err) {
        old.revokedAt = null;
        throw err;
      }
    },
    grantsOfUsers: async (userIds) =>
      [...this.grants.values()].filter((g) => g.userId !== null && userIds.includes(g.userId)).map((g) => ({ ...g })),
    revokeGrant: async (id, at, audit) => {
      const grant = this.grants.get(id);
      if (!grant) return null;
      if (grant.revokedAt) return { grant: { ...grant }, revoked: false };
      grant.revokedAt = at;
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { grant: { ...grant }, revoked: true };
    },
    getGrant: async (id) => clone(this.grants.get(id)),
    setGrantAllowance: async (id, documentsPerMonth, at, audit) => {
      const grant = this.grants.get(id);
      if (!grant || grant.revokedAt || grant.cohort === null) return null;
      grant.documentsPerMonth = documentsPerMonth;
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { ...grant };
    },
    setGrantEnd: async (id, { from, to }, at, audit) => {
      const grant = this.grants.get(id);
      if (!grant || grant.revokedAt || grant.expiresAt?.getTime() !== from?.getTime()) return false;
      grant.expiresAt = to;
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return true;
    },
    listGrants: async ({ userId, organizationId, activeAt }) =>
      [...this.grants.values()]
        .filter((g) => (userId === undefined || g.userId === userId) && (organizationId === undefined || g.organizationId === organizationId))
        .filter((g) => !activeAt || (!g.revokedAt && (!g.expiresAt || g.expiresAt > activeAt)))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
        .map((g) => ({ ...g })),
    linkAccount: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('billing_accounts.userId');
      const existing = [...this.billingAccounts.values()].find((a) => a.stripeCustomerId === input.stripeCustomerId);
      const usersAccount = [...this.billingAccounts.values()].find((a) => a.userId === input.userId);
      if (existing?.userId === input.userId) return { account: { ...existing }, linked: false };
      if (existing?.userId) throw new StateConflict('billing_account', 'CUSTOMER_LINKED_ELSEWHERE');
      if (usersAccount) throw new StateConflict('billing_account', 'USER_HAS_ANOTHER_ACCOUNT');
      if (!existing && !input.currency) throw new StateConflict('billing_account', 'CURRENCY_REQUIRED');
      const account: BillingAccountRecord = existing ?? {
        id: randomUUID(),
        userId: null,
        stripeCustomerId: input.stripeCustomerId,
        country: null,
        currency: input.currency!,
        createdAt: input.at,
        updatedAt: input.at,
      };
      Object.assign(account, { userId: input.userId, updatedAt: input.at });
      this.billingAccounts.set(account.id, account);
      for (const event of input.audit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      return { account: { ...account }, linked: true };
    },
    getSubscription: async (stripeSubscriptionId) => clone([...this.billingSubs.values()].find((s) => s.stripeSubscriptionId === stripeSubscriptionId)),
    getAccount: async (stripeCustomerId) => clone([...this.billingAccounts.values()].find((a) => a.stripeCustomerId === stripeCustomerId)),
    listAccounts: async ({ linked }) =>
      [...this.billingAccounts.values()]
        .filter((a) => linked === undefined || (a.userId !== null) === linked)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((a) => ({ ...a })),
    summaryOf: async (userId) => {
      const trialStartedAt = this.trialStarts.get(userId) ?? null;
      const account = [...this.billingAccounts.values()].find((a) => a.userId === userId);
      if (!account) return { account: null, subscriptions: [], trialStartedAt };
      const subscriptions = [...this.billingSubs.values()]
        .filter((s) => s.billingAccountId === account.id)
        .sort((a, b) => b.currentPeriodEnd.getTime() - a.currentPeriodEnd.getTime())
        .map((s) => ({ ...s }));
      return { account: { ...account }, subscriptions, trialStartedAt };
    },
    saveAccount: async (input) => {
      const accounts = [...this.billingAccounts.values()];
      const existing = accounts.find((a) => a.stripeCustomerId === input.stripeCustomerId);
      if (!existing && input.onlyIfExists) throw new StateConflict('billing_account', 'GONE');
      let userId = existing?.userId ?? null;
      let conflict: SaveBillingAccountConflict | null = null;
      if (input.userId !== null && input.userId !== userId) {
        if (userId !== null) conflict = 'CUSTOMER_LINKED_ELSEWHERE';
        else if (!this.people.has(input.userId)) conflict = 'UNKNOWN_USER';
        else if (accounts.some((a) => a.userId === input.userId)) conflict = 'USER_HAS_ANOTHER_ACCOUNT';
        else userId = input.userId;
      }
      const linked = userId !== null && userId !== (existing?.userId ?? null);
      const currency = input.currency ?? existing?.currency ?? null;
      if (currency === null) throw new StateConflict('billing_account', 'CURRENCY_REQUIRED');
      const account: BillingAccountRecord = existing ?? {
        id: randomUUID(),
        userId: null,
        stripeCustomerId: input.stripeCustomerId,
        country: null,
        currency,
        createdAt: input.at,
        updatedAt: input.at,
      };
      Object.assign(account, { userId, country: input.country ?? account.country, currency, updatedAt: input.at });
      this.billingAccounts.set(account.id, account);
      if (linked) for (const event of input.linkAudit) this.events.push({ id: randomUUID(), createdAt: input.at, ...event });
      return { account: { ...account }, linked, conflict };
    },
    saveSubscription: async (input) => {
      const account = [...this.billingAccounts.values()].find((a) => a.stripeCustomerId === input.stripeCustomerId);
      if (!account) throw new ForeignKeyViolation('billing_subscriptions.billingAccountId');
      if (input.organizationId !== null && !this.orgs.has(input.organizationId)) throw new ForeignKeyViolation('billing_subscriptions.organizationId');
      const { stripeCustomerId, at, audit, ...given } = input;
      void stripeCustomerId; // matched above; the subscription row stores the account id instead
      const fields = { ...given, offerId: given.offerId ?? null, pausedFrom: given.pausedFrom ?? null, pauseResumesAt: given.pauseResumesAt ?? null, endedAt: given.endedAt ?? null, endedReason: given.endedReason?.slice(0, 32) ?? null, trialEnd: given.trialEnd ?? null };
      const existing = [...this.billingSubs.values()].find((s) => s.stripeSubscriptionId === input.stripeSubscriptionId);
      if (existing && existing.stripeUpdatedAt > input.stripeUpdatedAt) return { subscription: { ...existing }, outcome: 'stale' as const };
      const before = existing ? { ...existing } : null;
      const sub: BillingSubscriptionRecord = existing ?? { id: randomUUID(), billingAccountId: account.id, ...fields, createdAt: at, updatedAt: at };
      Object.assign(sub, fields, { billingAccountId: account.id, updatedAt: at });
      this.billingSubs.set(sub.id, sub);
      const changed = before === null || subscriptionChanged(before, sub);
      if (changed) for (const event of subscriptionChangeAudit(before, sub, audit)) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { subscription: { ...sub }, outcome: before === null ? ('created' as const) : changed ? ('changed' as const) : ('unchanged' as const) };
    },
    beginStripeEvent: async ({ id, type, at }) => {
      const row = this.stripeEvents.get(id);
      if (!row) this.stripeEvents.set(id, { type, receivedAt: at, processedAt: null, error: null });
      return { alreadyProcessed: row?.processedAt != null };
    },
    finishStripeEvent: async (id, outcome) => {
      const row = this.stripeEvents.get(id);
      if (!row) return;
      if ('processedAt' in outcome) Object.assign(row, { processedAt: outcome.processedAt, error: null });
      else row.error = outcome.error.slice(0, STRIPE_EVENT_ERROR_MAX);
    },
    planChangesOf: async (userId) =>
      [...this.planChanges.values()]
        .filter((c) => c.userId === userId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
        .map((c) => ({ ...c })),
    recordPlanChange: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('billing_plan_changes.userId');
      if (input.state === 'SCHEDULED' && [...this.planChanges.values()].some((c) => c.userId === input.userId && c.state === 'SCHEDULED')) throw new StateConflict('billing_plan_change', 'SCHEDULED');
      const { at, audit, ...fields } = input;
      const change: BillingPlanChangeRecord = { id: randomUUID(), ...fields, createdAt: at, updatedAt: at };
      this.planChanges.set(change.id, change);
      for (const event of audit) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { ...change };
    },
    settlePlanChange: async (id, state, at, options = {}) => {
      const change = this.planChanges.get(id);
      if (!change || (change.state !== 'SCHEDULED' && change.state !== 'PENDING')) return null;
      Object.assign(change, { state, updatedAt: at });
      if (options.clearStarterChoice) this.starterChoices.delete(change.userId);
      for (const event of options.audit ?? []) this.events.push({ id: randomUUID(), createdAt: at, ...event });
      return { ...change };
    },
    retentionEventsOf: async (userId) =>
      [...this.retentionEvents.values()]
        .filter((e) => e.userId === userId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((e) => ({ ...e })),
    claimRetentionEvent: async (input) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('billing_retention_events.userId');
      const mine = [...this.retentionEvents.values()].filter((e) => e.userId === input.userId);
      if (input.kind === 'STAY_OFFER' && mine.some((e) => e.kind === 'STAY_OFFER')) throw new StateConflict('billing_retention_event', 'TAKEN');
      // MUT-534 (D12): each come-back stage once per person, ever (the partial unique index in Postgres).
      if (input.kind === 'COMEBACK_OFFERED' && mine.some((e) => e.kind === 'COMEBACK_OFFERED' && e.reason === input.reason)) throw new StateConflict('billing_retention_event', 'TAKEN');
      const since = input.noPauseSince;
      if (input.kind === 'PAUSE' && since && mine.some((e) => pauseCounts(e, since))) throw new StateConflict('billing_retention_event', 'TAKEN');
      const { at, noPauseSince: _since, ...fields } = input;
      void _since;
      const event: BillingRetentionEventRecord = { id: randomUUID(), ...fields, endedEarlyAt: null, createdAt: at };
      this.retentionEvents.set(event.id, event);
      return { ...event };
    },
    releaseRetentionEvent: async (id) => this.retentionEvents.delete(id),
    endRetentionEventEarly: async (id, at) => {
      const event = this.retentionEvents.get(id);
      if (!event) return null;
      event.endedEarlyAt = at;
      return { ...event };
    },
    pruneStripeEvents: async (before) => {
      let count = 0;
      for (const [id, row] of this.stripeEvents) {
        if (row.receivedAt < before) {
          this.stripeEvents.delete(id);
          count += 1;
        }
      }
      return count;
    },
  };

  /** The profile-owned maps by snapshot field name (MUT-325), so an export page names its map the way the file does. */
  private exportMaps(): { [F in ProfileExportField]: Map<string, ProfileExportRecords[F]> } {
    const m = this.snapshot().maps;
    return {
      custs: m.custs, projs: m.projs, refs: m.refs, rates: m.rates, agrs: m.agrs, insts: m.insts, charges: m.charges, recs: m.recs, supps: m.supps, versions: m.versions,
      pays: m.pays, allocs: liveAllocations(m.allocs), credits: m.credits, counters: m.counters, props: m.props, exps: m.exps, expCats: m.expCats, expReceipts: m.expReceipts,
      convs: m.convs, expGroups: m.expGroups, groupMarks: m.groupMarks, groupProjects: m.groupProjects, vendors: m.vendors, vendorNames: m.vendorNames, refunds: m.refunds,
      paymentAccounts: m.paymentAccounts, cheques: m.cheques, budgets: m.budgets, budgetLines: m.budgetLines, budgetLineChanges: m.budgetLineChanges, budgetSettings: m.budgetSettings,
      savingsGoals: m.savingsGoals, savingsGoalEntries: m.savingsGoalEntries, ownWithdrawals: m.ownWithdrawals, regularItems: m.regularItems, regularMonths: m.regularMonths,
    };
  }

  readonly entries: EntriesRepository = {
    list: async (organizationIds, page) => {
      const rows: EntryRow[] = [
        ...[...this.exps.values()].filter((e) => !e.deletedAt && (!page.expensesWithReceipt || this.hasReadyReceipt(e.id))).map((e): EntryRow => ({ kind: 'expense', record: { ...e } })),
        ...[...this.pays.values()].filter((p) => p.reversalReason !== CAPTURE_UNDO_REASON).map((p): EntryRow => ({ kind: 'payment', record: { ...p } })),
        ...[...this.recs.values()].filter((r) => r.origin === 'ADJUSTMENT' && !r.deletedAt).map((r): EntryRow => ({ kind: 'receivable', record: { ...r } })),
        ...[...this.convs.values()].filter((c) => !c.deletedAt).map((c): EntryRow => ({ kind: 'conversion', record: { ...c } })),
      ].filter((row) => {
        const day = moneyDateOf(row);
        return (
          (page.kinds === undefined || page.kinds.includes(row.kind)) &&
          organizationIds.includes(row.record.organizationId) &&
          ownExpenseRow(row, page.ownExpensesOnly) &&
          (page.occurredFrom === undefined || day >= page.occurredFrom) &&
          (page.occurredBefore === undefined || day < page.occurredBefore) &&
          (page.loggedSince === undefined || row.record.createdAt.getTime() >= page.loggedSince.getTime())
        );
      });
      if (page.order === 'occurredOn') {
        const cursor = moneyDateCursorOf(page.cursor);
        return mergeByMoneyDate([rows.filter((row) => !cursor || isBeforeMoneyDateCursor(moneyDateKeyOf(row), cursor))], page.limit, moneyDateKeyOf);
      }
      const cursor = createdAtCursorOf(page.cursor);
      return mergeNewestFirst([rows.filter((row) => !cursor || isBeforeCursor(row.record, cursor))], page.limit, (row) => row.record);
    },
    loggedDays: async (organizationId, since, timezone) => {
      const at = [
        ...[...this.exps.values()].filter((e) => !e.deletedAt).map((e) => ({ org: e.organizationId, createdAt: e.createdAt })),
        ...[...this.pays.values()].filter((p) => p.reversalReason !== CAPTURE_UNDO_REASON).map((p) => ({ org: p.organizationId, createdAt: p.createdAt })),
        ...[...this.recs.values()].filter((r) => r.origin === 'ADJUSTMENT' && !r.deletedAt).map((r) => ({ org: r.organizationId, createdAt: r.createdAt })),
      ].filter((row) => row.org === organizationId && row.createdAt.getTime() >= since.getTime());
      return [...new Set(at.map((row) => todayIn(timezone, row.createdAt)))].sort().reverse();
    },
    settledOwedIds: async (organizationIds, paymentIds) => {
      const byPayment = new Map<string, AllocationRecord[]>();
      for (const a of this.allocs.values()) {
        if (!organizationIds.includes(a.organizationId) || !paymentIds.includes(a.paymentId) || a.releasedAt) continue;
        // MUT-453 (review D3): a reversal keeps its allocation rows as history; a reversed payment settles nothing.
        if (this.pays.get(a.paymentId)?.status !== 'POSTED') continue;
        byPayment.set(a.paymentId, [...(byPayment.get(a.paymentId) ?? []), a]);
      }
      const links = new Map<string, string[]>();
      for (const [paymentId, allocations] of byPayment) {
        const ordered = [...allocations].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.receivableId < b.receivableId ? -1 : a.receivableId > b.receivableId ? 1 : 0));
        if (ordered.every((a) => this.recs.get(a.receivableId)?.origin === 'ADJUSTMENT')) links.set(paymentId, ordered.map((a) => a.receivableId));
      }
      return links;
    },
    clientDeskCounts: async (windows) => new Map(windows.map((w) => [w.organizationId, this.deskCountsOf(w)])),
    clientActivity: async (windows) => {
      const live = [
        // An expense counts only with a READY, live receipt: what the accountant sees of the profile.
        ...[...this.exps.values()].filter((e) => !e.deletedAt && this.hasReadyReceipt(e.id)).map((e) => ({ org: e.organizationId, day: e.occurredOn, createdAt: e.createdAt })),
        ...[...this.pays.values()].filter((p) => p.reversalReason !== CAPTURE_UNDO_REASON).map((p) => ({ org: p.organizationId, day: p.receivedOn, createdAt: p.createdAt })),
      ];
      return new Map(
        windows.map((w) => {
          const mine = live.filter((row) => row.org === w.organizationId);
          const newest = mine.reduce<Date | null>((at, row) => (at && at.getTime() >= row.createdAt.getTime() ? at : row.createdAt), null);
          return [w.organizationId, { entriesThisMonth: mine.filter((row) => row.day >= w.from && row.day < w.before).length, lastActivityAt: newest }];
        }),
      );
    },
  };

  /** MUT-2639 (ADR-785): the confirmed billing country, else the issuer details'. */
  private rulesCountryOf(organizationId: string): string | null {
    const billing = this.billingDetailsRows.get(organizationId);
    return (billing?.confirmedAt ? billing.country : null) ?? this.issuerMap.get(organizationId)?.country ?? null;
  }

  /** MUT-762: see EntryRepository.clientDeskCounts. */
  private deskCountsOf(w: ClientDeskWindow): ClientDeskCounts {
    const after = (day: string) => w.after === null || day > w.after;
    const receipted = [...this.exps.values()].filter((e) => e.organizationId === w.organizationId && !e.deletedAt && after(e.occurredOn) && this.hasReadyReceipt(e.id));
    const settling = new Set<string>();
    for (const a of this.allocs.values()) if (a.organizationId === w.organizationId && !a.releasedAt) settling.add(a.paymentId);
    const owed = [...this.recs.values()].filter((r) => r.organizationId === w.organizationId && !r.deletedAt && after(r.postingDate)).length;
    const direct = [...this.pays.values()].filter((p) => p.organizationId === w.organizationId && p.status === 'POSTED' && p.reversalReason !== CAPTURE_UNDO_REASON && after(p.receivedOn) && !settling.has(p.id)).length;
    // MUT-1662: written off after the cutoff while an issued tax invoice stands for it.
    const invoiced = [...this.recs.values()].filter((r) => r.organizationId === w.organizationId && !r.deletedAt && (r.writtenOffMinor ?? 0n) > 0n && after(r.writtenOffOn ?? '') && [...this.issuedDocMap.values()].some((d) => d.receivableId === r.id && d.docType !== 'CREDIT_NOTE' && d.docType !== 'PAYMENT_REQUEST')).length;
    return { invoices: owed + direct, receipts: receipted.length, cantClaim: cantClaimCount(receipted, w.firm, organizationRules(this.rulesCountryOf(w.organizationId), this.orgs.get(w.organizationId)!)), writtenOffInvoiced: invoiced };
  }

  /** MUT-1651: `needsReceiptWhere` (prisma.ts) in memory: a business profile's live, not rejected, not marked, proof-less expenses. The one rule body of the memory store. */
  private needsReceiptRows(organizationId: string, filter?: NeedsReceiptFilter): ExpenseRecord[] {
    const org = this.orgs.get(organizationId);
    if (!org || !isBusinessProfile(org)) return [];
    return [...this.exps.values()].filter(
      (e) =>
        e.organizationId === organizationId && !e.deletedAt && !e.receiptWaived && e.approval !== 'REJECTED' && e.approval !== 'TO_REVIEW' && !this.hasProofReceipt(e.id) && !this.payroll.hasLivePayslipFor(e.id) &&
        (!filter?.vendorId || e.vendorId === filter.vendorId) && (!filter?.from || e.occurredOn >= filter.from) && (!filter?.to || e.occurredOn <= filter.to),
    );
  }

  /** The month a Needs receipt row lists under: its statement's, else that of its own date. */
  private needsReceiptMonthOf(e: ExpenseRecord): string {
    return e.statementConfirmId ? (this.statementConfirmMap.get(e.statementConfirmId)?.statementMonth ?? '') : e.occurredOn.slice(0, 7);
  }

  /** MUT-1651: `withoutReceiptWhere` (prisma.ts) in memory. */
  private withoutReceiptRows(organizationId: string, filter?: WithoutReceiptFilter): ExpenseRecord[] {
    const org = this.orgs.get(organizationId);
    if (!org || !isBusinessProfile(org)) return [];
    return [...this.exps.values()].filter(
      (e) => e.organizationId === organizationId && !e.deletedAt && e.receiptWaived === true && e.approval !== 'REJECTED' && e.approval !== 'TO_REVIEW' && !this.hasProofReceipt(e.id) && (!filter?.from || e.occurredOn >= filter.from) && (!filter?.to || e.occurredOn <= filter.to),
    );
  }

  /** ExpenseFilter `withReceipt` (Prisma: `receipts: { some: READY_RECEIPT }`): a READY receipt on the expense, not deleted. */
  /** MUT-1421: Needs receipt's own question: a ready receipt that is proof of payment. A BILL (חשבונית עסקה) never is. */
  private hasProofReceipt(expenseId: string): boolean {
    for (const r of this.expReceipts.values()) if (r.expenseId === expenseId && r.status === READY_RECEIPT.status && r.deletedAt === READY_RECEIPT.deletedAt && isProofKind(r.documentKind)) return true;
    return false;
  }

  private hasReadyReceipt(expenseId: string): boolean {
    for (const r of this.expReceipts.values()) if (r.expenseId === expenseId && r.status === READY_RECEIPT.status && r.deletedAt === READY_RECEIPT.deletedAt) return true;
    return false;
  }

  /** ReceivableFilter (Prisma: `receivableWhere`), for a live row of the organization. */
  private receivableMatches(r: ReceivableRecord, filter: ReceivableFilter): boolean {
    return (
      (!filter.customerId || r.customerId === filter.customerId) &&
      (!filter.projectId || r.projectId === filter.projectId) &&
      (!filter.currency || r.currency === filter.currency) &&
      (!filter.status || r.status === filter.status) &&
      (!filter.origin || r.origin === filter.origin) &&
      (!filter.dueBefore || r.dueDate <= filter.dueBefore) &&
      (!filter.dueAfter || r.dueDate >= filter.dueAfter) &&
      (!filter.postedFrom || r.postingDate >= filter.postedFrom) &&
      (!filter.postedTo || r.postingDate <= filter.postedTo) &&
      (filter.amountMinor === undefined || r.grossMinor === filter.amountMinor) &&
      (!filter.amountRange || inAmountRange(r.grossMinor, filter.amountRange)) &&
      this.inReceivableSearch(r, filter.search)
    );
  }

  /** MUT-1988: the title, the customer's name, or an amount equal to the gross (Prisma: `receivableSearchWhere`). */
  private inReceivableSearch(r: ReceivableRecord, search: ListSearch | undefined): boolean {
    if (!search) return true;
    if (textMatches(r.title, search) || (search.amountMinor !== null && r.grossMinor === search.amountMinor)) return true;
    const customer = this.custs.get(r.customerId);
    return customer !== undefined && customer.organizationId === r.organizationId && textMatches(customer.name, search);
  }

  /**
   * MUT-1988: ExpenseFilter `search` (Prisma: `expenseSearchWhere`): the title, notes, the vendor as typed, the linked
   * supplier's canonical name, a supplier name key that contains the term's key, or an amount equal to the expense.
   */
  private inExpenseSearch(e: ExpenseRecord, filter: ExpenseFilter): boolean {
    const search = filter.search;
    if (!search) return true;
    if (textMatches(e.title, search) || textMatches(e.notes, search) || textMatches(e.vendor, search)) return true;
    if (search.amountMinor !== null && e.amountMinor === search.amountMinor) return true;
    if (!e.vendorId) return false;
    const vendor = this.vendorMap.get(e.vendorId);
    if (vendor && textMatches(vendor.canonicalName, search)) return true;
    if (!search.nameKey) return false;
    for (const n of this.vendorNames.values()) if (n.vendorId === e.vendorId && n.nameKey.includes(search.nameKey)) return true;
    return false;
  }

  /** MUT-2014: BillFilter `search` (Prisma: `billSearchWhere`): the expense search's rules, plus the bill's reference. */
  private inBillSearch(b: BillRecord, search: ListSearch | undefined): boolean {
    if (!search) return true;
    if (textMatches(b.title, search) || textMatches(b.reference, search) || textMatches(b.notes, search) || textMatches(b.vendor, search)) return true;
    if (search.amountMinor !== null && b.grossMinor === search.amountMinor) return true;
    const vendor = this.vendorMap.get(b.vendorId);
    if (vendor && textMatches(vendor.canonicalName, search)) return true;
    if (!search.nameKey) return false;
    for (const n of this.vendorNames.values()) if (n.vendorId === b.vendorId && n.nameKey.includes(search.nameKey)) return true;
    return false;
  }

  private inReceiptFilter(e: ExpenseRecord, filter: ExpenseFilter): boolean {
    return (!filter.withReceipt || this.hasReadyReceipt(e.id)) && (!filter.withDocument || this.hasReadyReceipt(e.id) || this.billReceiptsOfExpense(e.id).length > 0);
  }

  /** MUT-2069: the READY live receipts on the bills this expense paid (Prisma: through `billAllocations`), oldest first. */
  private billReceiptsOfExpense(expenseId: string): ExpenseReceiptRecord[] {
    const bills = new Set([...this.billAllocMap.values()].filter((a) => a.expenseId === expenseId).map((a) => a.billId));
    if (bills.size === 0) return [];
    return [...this.expReceipts.values()].filter((r) => !!r.billId && bills.has(r.billId) && r.status === READY_RECEIPT.status && r.deletedAt === READY_RECEIPT.deletedAt).sort(compareByCreatedAtThenId);
  }

  /** MUT-464: another category that is the same preset entry as `name`, in either language (Prisma's refusePresetTwin). */
  private presetTwin(organizationId: string, name: string, renamed: ExpenseCategoryRecord | null): boolean {
    const key = presetKeyForName(name);
    if (key === null || (renamed && presetKeyForName(renamed.name) === key)) return false;
    return [...this.expCats.values()].some((c) => c.organizationId === organizationId && c.id !== renamed?.id && presetKeyForName(c.name) === key);
  }

  private categoryNamed(organizationId: string, name: string): ExpenseCategoryRecord | undefined {
    const key = categoryNameKey(name);
    return [...this.expCats.values()].find((c) => c.organizationId === organizationId && categoryNameKey(c.name) === key);
  }

  // ---- MUT-66: the unsorted inbox ------------------------------------------

  /** MUT-437 (D15): one agent write per person at a time; a run starts once the previous one settles. */
  private readonly agentWrites = new KeyedQueue();

  readonly agentWriteLock: AgentWriteLock = {
    run: <T>(userId: string, fn: () => Promise<T>): Promise<T> => this.agentWrites.run(userId, fn),
  };

  readonly inboxEntries: InboxEntryRepository = {
    create: async (input: CreateInboxEntryInput, at) => {
      if (!this.people.has(input.userId)) throw new ForeignKeyViolation('inbox_entries.userId');
      const record: InboxEntryRecord = { id: randomUUID(), ...input, version: 1, createdAt: at, updatedAt: at };
      this.inbox.set(record.id, record);
      return { ...record };
    },
    getById: async (userId, id) => {
      const e = this.inbox.get(id);
      return e && e.userId === userId ? { ...e } : null;
    },
    list: async (userId, page) => {
      const rows = [...this.inbox.values()]
        .filter((e) => e.userId === userId && (!page.cursor || isBeforeInboxCursor(e, page.cursor)))
        .sort(newestInboxFirst)
        .slice(0, page.limit + 1);
      const items = rows.slice(0, page.limit).map((e) => ({ ...e }));
      const last = items[items.length - 1];
      return { items, nextCursor: rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id } : null };
    },
    update: async (userId, id, expectedVersion, patch: UpdateInboxEntryPatch, at) => {
      const e = this.inbox.get(id);
      if (!e || e.userId !== userId) return { kind: 'not_found' };
      if (e.version !== expectedVersion) return { kind: 'stale', record: { ...e } };
      Object.assign(e, definedOnly(patch));
      e.version += 1;
      e.updatedAt = at;
      return { kind: 'updated', record: { ...e } };
    },
    delete: async (userId, id) => {
      const e = this.inbox.get(id);
      if (!e || e.userId !== userId) return false;
      this.inbox.delete(id);
      return true;
    },
    countByUser: async (userId) => [...this.inbox.values()].filter((e) => e.userId === userId).length,
    listMatchCandidates: async (userId, filter, limit) => {
      const rows = [...this.inbox.values()]
        .filter((e) => e.userId === userId && e.kind === 'EXPENSE' && e.currency === filter.currency && e.amountMinor === filter.amountMinor && e.occurredOn >= filter.from && e.occurredOn <= filter.to)
        .sort(newestInboxFirst);
      return { items: rows.slice(0, limit).map((e) => ({ ...e })), truncated: rows.length > limit };
    },
    fileAsExpense: async (params, at) => {
      const claimed = this.claimInboxEntry(params);
      if (!claimed) return { kind: 'not_found' };
      const expense = await this.restoringOnFailure(claimed, () => this.expenses.create(params.expense, at));
      return { kind: 'filed', expense };
    },
    fileAsIncome: async (params, at) => {
      const claimed = this.claimInboxEntry(params);
      if (!claimed) return { kind: 'not_found' };
      const result = await this.restoringOnFailure(claimed, async (): Promise<IncomeWriteResult> => {
        if (params.write.kind === 'received') {
          const { payment, allocations } = await this.payments.create(params.write.payment, at);
          return { kind: 'received', payment, allocations };
        }
        return { kind: 'owed', receivable: await this.receivables.createAdjustment(params.write.receivable, at) };
      });
      return { kind: 'filed', result };
    },
  };

  /**
   * The in-memory stand-in for the filing transaction's row lock: take the
   * entry out of the map synchronously, before any await, so that of two
   * concurrent filings of the same entry exactly one proceeds and the other
   * sees `not_found` — rather than both passing an "it still exists" check and
   * writing two financial records.
   */
  private claimInboxEntry(params: { userId: string; inboxEntryId: string; kind: InboxEntryKind }): InboxEntryRecord | null {
    const entry = this.inbox.get(params.inboxEntryId);
    if (!entry || entry.userId !== params.userId || entry.kind !== params.kind) return null;
    this.inbox.delete(entry.id);
    return entry;
  }

  /** The rollback half: a financial write that throws puts the claimed entry back exactly as it was. */
  private async restoringOnFailure<T>(claimed: InboxEntryRecord, write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (err) {
      this.inbox.set(claimed.id, claimed);
      throw err;
    }
  }

  async ping(): Promise<void> {
    /* always up */
  }

  /** Test helper: how many audit events exist for an organization. */
  auditCount(organizationId: string): number {
    return this.events.filter((e) => e.organizationId === organizationId).length;
    }

  /** MUT-324: the (userId, version) unique key; an existing acceptance is kept as it is. */
  private recordTermsAcceptance(userId: string, terms: TermsAcceptanceInput, at: Date): { acceptance: TermsAcceptanceRecord; created: boolean } {
    const key = `${userId}:${terms.version}`;
    const existing = this.termsAcceptances.get(key);
    if (existing) return { acceptance: { ...existing }, created: false };
    const { version, locale, textSha256, surface, clientRelease } = terms;
    const acceptance: TermsAcceptanceRecord = { userId, version, locale, textSha256, surface, clientRelease, acceptedAt: at };
    this.termsAcceptances.set(key, acceptance);
    return { acceptance: { ...acceptance }, created: true };
  }

  /**
   * The business-data half of this store (MUT-286): every field in
   * `LocalSnapshotMaps`, by reference. Safe to pass by reference because the
   * only caller outside tests — the portal's local-mode persistence layer
   * (Phase B) — structured-clones it into IndexedDB immediately, rather than
   * holding the live Maps.
   */
  snapshot(): LocalSnapshot {
    return {
      formatVersion: CURRENT_STORE_SNAPSHOT_VERSION,
      maps: {
        orgs: this.orgs,
        ints: this.ints,
        custs: this.custs,
        projs: this.projs,
        refs: this.refs,
        rates: this.rates,
        agrs: this.agrs,
        insts: this.insts,
        charges: this.charges,
        recs: this.recs,
        supps: this.supps,
        versions: this.versions,
        files: this.files,
        pays: this.pays,
        allocs: this.allocs,
        credits: this.credits,
        counters: this.counters,
        props: this.props,
        people: this.people,
        members: this.members,
        exps: this.exps,
        expCats: this.expCats,
        expReceipts: this.expReceipts,
        convs: this.convs,
        expGroups: this.expGroups,
        groupMarks: this.groupMarks,
        groupProjects: this.groupProjects,
        ...this.budgetMaps,
        ...this.savingsGoalMaps,
        ownWithdrawals: this.ownWithdrawalRows,
        regularItems: this.regularItemRows,
        regularMonths: this.regularMonthRows,
        inbox: this.inbox,
        vendors: this.vendorMap,
        vendorNames: this.vendorNames,
        refunds: this.refundMap,
        paymentAccounts: this.paymentAccountMap,
        cheques: this.chequeMap,
      },
    };
  }

  /**
   * Replaces every business-data field with the snapshot's rows. The six
   * ephemeral fields (idempotency keys, sessions, setup links, the audit log,
   * API keys) are left exactly as they are on this instance — a restored
   * store never replays old idempotency keys or sessions (ADR-097 §2.3.4);
   * the portal's local-mode boot mints a fresh device session afterward.
   * Mutates each field's own Map in place (`clear()` then repopulate) rather
   * than reassigning, since every field is `private readonly`.
   */
  restore(snapshot: LocalSnapshot): void {
    const { maps } = snapshot;
    replaceMap(this.orgs, maps.orgs);
    replaceMap(this.ints, maps.ints);
    replaceMap(this.custs, maps.custs);
    replaceMap(this.projs, maps.projs);
    replaceMap(this.refs, maps.refs);
    replaceMap(this.rates, maps.rates);
    replaceMap(this.agrs, maps.agrs);
    replaceMap(this.insts, maps.insts);
    replaceMap(this.charges, maps.charges);
    replaceMap(this.recs, maps.recs);
    replaceMap(this.supps, maps.supps);
    replaceMap(this.versions, maps.versions);
    replaceMap(this.files, maps.files);
    replaceMap(this.pays, maps.pays);
    replaceMap(this.allocs, maps.allocs);
    replaceMap(this.credits, maps.credits);
    replaceMap(this.counters, maps.counters);
    replaceMap(this.props, maps.props);
    replaceMap(this.people, maps.people);
    replaceMap(this.members, maps.members);
    replaceMap(this.exps, maps.exps);
    replaceMap(this.expCats, maps.expCats);
    replaceMap(this.expReceipts, maps.expReceipts);
    replaceMap(this.convs, maps.convs);
    replaceMap(this.expGroups, maps.expGroups);
    replaceMap(this.groupMarks, maps.groupMarks);
    replaceMap(this.groupProjects, maps.groupProjects);
    replaceMap(this.budgetMaps.budgets, maps.budgets);
    replaceMap(this.budgetMaps.budgetLines, maps.budgetLines);
    replaceMap(this.budgetMaps.budgetLineChanges, maps.budgetLineChanges);
    replaceMap(this.budgetMaps.budgetSettings, maps.budgetSettings);
    replaceMap(this.savingsGoalMaps.savingsGoals, maps.savingsGoals);
    replaceMap(this.savingsGoalMaps.savingsGoalEntries, maps.savingsGoalEntries);
    replaceMap(this.regularItemRows, maps.regularItems);
    replaceMap(this.regularMonthRows, maps.regularMonths);
    replaceMap(this.ownWithdrawalRows, maps.ownWithdrawals);
    replaceMap(this.inbox, maps.inbox);
    replaceMap(this.vendorMap, maps.vendors);
    replaceMap(this.vendorNames, maps.vendorNames);
    replaceMap(this.refundMap, maps.refunds);
    // An older snapshot (format < 31) has none; the local-mode migration adds the empty map.
    replaceMap(this.paymentAccountMap, maps.paymentAccounts ?? new Map());
    // An older snapshot (format < 34) has none; the local-mode migration adds the empty map.
    replaceMap(this.chequeMap, maps.cheques ?? new Map());
  }
}

/** One page of `map`'s matching rows in ascending key order, strictly after `afterKey` (MUT-325 export). Copies, like every other read. */
function pageOfMap<T>(map: Map<string, T>, matches: (key: string, row: T) => boolean, afterKey: string | null, limit: number): ExportPage<T> {
  const keys = [...map.keys()].filter((key) => (afterKey === null || key > afterKey) && matches(key, map.get(key) as T)).sort();
  const page = keys.slice(0, limit);
  const entries = page.map((key): [string, T] => {
    const row = map.get(key) as T;
    return [key, typeof row === 'object' && row !== null ? (structuredClone(row) as T) : row];
  });
  return { entries, nextKey: keys.length > limit ? (page[page.length - 1] ?? null) : null };
}

/**
 * MUT-254: the typeahead's ranking, shared by both stores. Scores each candidate name against the query key
 * (vendors/keys.ts scoreVendorName), keeps the best name per vendor, and orders by score, then most recently used.
 */
export function bestVendorSuggestions(names: readonly VendorNameRecord[], vendorOf: (id: string) => VendorRecord | undefined, queryKey: string, limit: number): VendorSuggestion[] {
  const best = new Map<string, VendorSuggestion>();
  for (const n of names) {
    const score = scoreVendorName(queryKey, n.nameKey);
    if (score <= 0) continue;
    const vendor = vendorOf(n.vendorId);
    if (!vendor) continue;
    const exact = n.nameKey === queryKey;
    const held = best.get(vendor.id);
    if (!held || (exact && !held.exact) || (exact === held.exact && score > held.score)) best.set(vendor.id, { vendor: { ...vendor }, matchedName: n.name, score, exact });
  }
  return [...best.values()]
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.score - a.score || b.vendor.lastUsedAt.getTime() - a.vendor.lastUsedAt.getTime() || a.vendor.id.localeCompare(b.vendor.id))
    .slice(0, limit);
}

/** `target.clear()` then repopulate from `source` — `target` is a `private readonly` field, so it is mutated in place, never reassigned. */
/** MUT-1456: the list's `kind` (ports.ts ProjectListKind); 'matters' is what clients before projects read. */
export function projectKindMatches(p: Pick<ProjectRecord, 'customerId' | 'currency' | 'isMatter'>, kind: ProjectListKind): boolean {
  if (kind === 'all') return true;
  if (kind === 'malafat') return p.isMatter;
  if (kind === 'projects') return !p.isMatter;
  if (kind === 'no-customer') return p.customerId === null;
  return p.customerId !== null && p.currency !== null;
}

function replaceMap<K, V>(target: Map<K, V>, source: Map<K, V>): void {
  target.clear();
  for (const [key, value] of source) target.set(key, value);
}

function cloneTwoFactor(row: TwoFactorRecord | undefined): TwoFactorRecord | null {
  return row ? { ...row } : null;
}

function cloneChallenge(row: TwoFactorChallengeRecord | undefined): TwoFactorChallengeRecord | null {
  return row ? { ...row, firstStep: row.firstStep ? { ...row.firstStep } : null } : null;
}

function membershipKey(userId: string, organizationId: string): string {
  return `${userId}:${organizationId}`;
}

/** MUT-262: the session that replaces `kept` on a rotating password change; never outlives `kept`'s absolute deadline. */
function rotatedSession(kept: SessionRecord, rotation: { tokenDigest: string; idleMs: number }, at: Date): SessionRecord {
  const idleExpiresAt = new Date(Math.min(at.getTime() + rotation.idleMs, kept.absoluteExpiresAt.getTime()));
  return {
    ...kept,
    id: randomUUID(),
    tokenDigest: rotation.tokenDigest,
    createdAt: at,
    credentialsVerifiedAt: at,
    lastSeenAt: at,
    idleExpiresAt,
    revokedAt: null,
    revokedReason: null,
    // MUT-459 (review): a password change proves the password only, so the rotated session starts with no step-up.
    stepUpAt: null,
    confirmedAt: null,
  };
}

export class UniqueViolation extends Error {
  constructor(readonly constraint: string) {
    super(`unique constraint violated: ${constraint}`);
    this.name = 'UniqueViolation';
  }
}

export class ForeignKeyViolation extends Error {
  constructor(readonly constraint: string) {
    super(`foreign key violated: ${constraint}`);
    this.name = 'ForeignKeyViolation';
  }
}

/** An entity is no longer in the state a transaction needs (M7: converting a proposal that moved). `reason` is the published 409 reason. */
export class StateConflict extends Error {
  constructor(readonly entity: string, readonly reason: string) {
    super(`${entity} is not in the expected state: ${reason}`);
    this.name = 'StateConflict';
  }
}

/**
 * Postgres aborted the write to break a deadlock or a serialization conflict (40P01 / 40001), so nothing was written
 * and a retry can succeed (MUT-130). Only the Prisma store raises it; the memory store has no locks.
 */
export class LockConflict extends Error {
  constructor() {
    super('the write lost a lock conflict and was rolled back');
    this.name = 'LockConflict';
  }
}

/** A receivable (or payment) can no longer absorb an allocation or credit — a race the preview token did not see (M4); since MUT-267 also a profile already at its expense-group cap. */
export class InsufficientCapacity extends Error {
  constructor(readonly entityId: string) {
    super(`insufficient capacity on ${entityId}`);
    this.name = 'InsufficientCapacity';
  }
}

/** MUT-643: the ledger-line fields of a refund, as Prisma's select reads them. */
function refundRow(f: RefundRecord): LedgerRefundRow {
  return { id: f.id, customerId: f.customerId, currency: f.currency, amountMinor: f.amountMinor, refundedOn: f.refundedOn, createdAt: f.createdAt, issuedDocumentId: f.issuedDocumentId, method: f.method, reference: f.reference };
}

function outstanding(r: ReceivableRecord): bigint {
  return r.grossMinor - r.paidMinor - r.creditedMinor - (r.writtenOffMinor ?? 0n);
}

/** Status and version follow the sums: SETTLED iff nothing is outstanding. */
/** A supplement row with the MUT-480 columns defaulted, as Postgres does for rows that don't set them. */
function supplementRow(organizationId: string, agreementId: string, input: SupplementInput, resultingAmountMinor: bigint, at: Date): SupplementRecord {
  return { id: randomUUID(), organizationId, agreementId, ...input, reasonCode: input.reasonCode ?? null, appliedGrossMinor: input.appliedGrossMinor ?? null, creditedMinor: input.creditedMinor ?? 0n, resultingAmountMinor, createdAt: at };
}

/** MUT-444 (R14, TD-287): the records file holds the live ledger: released rows left out, and no server-only field. */
function liveAllocations(rows: ReadonlyMap<string, AllocationRecord>): Map<string, Omit<AllocationRecord, 'releasedAt'>> {
  const live = new Map<string, Omit<AllocationRecord, 'releasedAt'>>();
  for (const [key, { releasedAt, ...row }] of rows) if (!releasedAt) live.set(key, row);
  return live;
}

/** Issued documents are immutable: every read hands out a copy, so no caller can change the stored one. */
function cloneIssued(d: IssuedDocumentRecord): IssuedDocumentRecord {
  // MUT-1481: a signed-out record saved before payment lines reads its one line from paymentDetails (the backfill's row).
  const paymentLines = (d.paymentLines as IssuedDocumentRecord['paymentLines'] | undefined) ?? legacyPaymentLines(d);
  return {
    ...d,
    issuer: structuredClone(d.issuer),
    customer: structuredClone(d.customer),
    paymentDetails: d.paymentDetails ? { ...d.paymentDetails } : null,
    paymentLines: paymentLines.map((l) => ({ ...l, cheque: l.cheque ? { ...l.cheque } : null })),
    lines: d.lines.map((l) => ({ ...l })),
  };
}

function settle(r: ReceivableRecord): void {
  r.status = outstanding(r) <= 0n ? 'SETTLED' : 'OPEN';
  r.version += 1;
}

/** Postgres's `requestKeyWhere`. */
function matchesRequestKey(stored: string | null | undefined, key: RequestKeyMatch): boolean {
  return typeof key === 'string' ? stored === key : (stored?.startsWith(key.prefix) ?? false);
}

function clone<T extends object>(value: T | undefined): T | null {
  return value ? { ...value } : null;
}

function matchesExpense(e: ExpenseRecord, f: ExpenseFilter): boolean {
  // MUT-286: mirrors Prisma's where-object spread (prisma.ts expenseWhere), where a later `customerId: null` key
  // (from `unlinked`) overwrites an earlier `customerId: f.customerId` key — `unlinked` wins whenever both are set,
  // rather than ANDing them (which was never true: a real customerId can never equal null).
  const customerMatches = f.unlinked ? e.customerId === null : !f.customerId || e.customerId === f.customerId;
  return (
    (!f.from || e.occurredOn >= f.from) &&
    (!f.to || e.occurredOn <= f.to) &&
    (!f.currency || e.currency === f.currency) &&
    (f.amountMinor === undefined || e.amountMinor === f.amountMinor) &&
    (!f.categoryId || e.categoryId === f.categoryId) &&
    customerMatches &&
    (!f.projectId || e.projectId === f.projectId) &&
    (!f.paidWith || (e.paidWith != null && f.paidWith.includes(e.paidWith))) &&
    (!f.vendorId || e.vendorId === f.vendorId) &&
    (!f.paymentAccountId || e.paymentAccountId === f.paymentAccountId) &&
    (!f.amountRange || inAmountRange(e.amountMinor, f.amountRange)) &&
    // MUT-305 (O7): a firm SUBMITTER's own rows.
    (!f.createdByUserId || e.createdByUserId === f.createdByUserId) &&
    // MUT-307 (§5.2): a row without the column is APPROVED, as Postgres' default makes it.
    // MUT-2236 (ADR-708): no state asked = every state but an agent's expense waiting To review.
    (f.approval ? (e.approval ?? 'APPROVED') === f.approval : f.includeToReview === true || e.approval !== 'TO_REVIEW')
  );
}

/** MUT-307: Postgres' `expenses_rejection_reason_check`: a reason exactly on a REJECTED row. */
function assertRejectionReasonColumn(e: Pick<ExpenseRecord, 'approval' | 'rejectionReason'>): void {
  if (((e.approval ?? 'APPROVED') === 'REJECTED') !== (e.rejectionReason != null)) throw new Error('violates check constraint "expenses_rejection_reason_check"');
}

/** MUT-305 (§2.5): on a profile named in `ownExpensesOnly`, only the person's own expenses pass; elsewhere every row. */
function ownExpenseRow(row: EntryRow, restrict: FeedPageRequest['ownExpensesOnly']): boolean {
  if (!restrict || !restrict.organizationIds.includes(row.record.organizationId)) return true;
  return row.kind === 'expense' && row.record.createdByUserId === restrict.userId;
}

/** MUT-305 (O7): whether a receipt passes an uploaded-by scope (absent = any receipt). Prisma: `uploadedByUserId` in the where. */
function uploadedBy(r: { uploadedByUserId: string | null; unknownAt?: Date | null }, scope: UploadedRows | undefined): boolean {
  return (!scope?.uploadedByUserId || r.uploadedByUserId === scope.uploadedByUserId) && (scope?.unknown !== false || !r.unknownAt);
}

/** MUT-305 (O7): whether a row passes an own-rows scope (absent = any row). Prisma: `createdByUserId` in the where. */
function ownsRow(e: { createdByUserId: string | null }, own: OwnRows | undefined): boolean {
  return !own?.createdByUserId || e.createdByUserId === own.createdByUserId;
}

/** (occurredOn, id) descending. ISO dates compare as strings. */
function newestFirst(a: ExpenseRecord, b: ExpenseRecord): number {
  if (a.occurredOn !== b.occurredOn) return a.occurredOn < b.occurredOn ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Strictly after the cursor, or at it too when the cursor is inclusive (MUT-91 anchor). */
function isBeforeExpenseCursor(e: ExpenseRecord, cursor: ExpenseCursor): boolean {
  const sameDay = cursor.inclusive ? e.id <= cursor.id : e.id < cursor.id;
  return e.occurredOn < cursor.occurredOn || (e.occurredOn === cursor.occurredOn && sameDay);
}

function matchesConversion(c: ConversionRecord, f: ConversionFilter): boolean {
  return (
    (!f.from || c.occurredOn >= f.from) &&
    (!f.to || c.occurredOn <= f.to) &&
    (!f.currency || c.currency === f.currency || c.toCurrency === f.currency)
  );
}

/** (occurredOn, id) descending. ISO dates compare as strings. */
function newestConversionFirst(a: ConversionRecord, b: ConversionRecord): number {
  if (a.occurredOn !== b.occurredOn) return a.occurredOn < b.occurredOn ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/** Strictly after the cursor, or at it too when the cursor is inclusive (MUT-91 anchor). */
function isBeforeConversionCursor(c: ConversionRecord, cursor: ConversionCursor): boolean {
  const sameDay = cursor.inclusive ? c.id <= cursor.id : c.id < cursor.id;
  return c.occurredOn < cursor.occurredOn || (c.occurredOn === cursor.occurredOn && sameDay);
}

/** The inbox's own newest-first order: (createdAt, id) descending, so entries captured in the same millisecond still page without gaps or repeats. */
function newestInboxFirst(a: InboxEntryRecord, b: InboxEntryRecord): number {
  const byTime = b.createdAt.getTime() - a.createdAt.getTime();
  if (byTime !== 0) return byTime;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function isBeforeInboxCursor(e: InboxEntryRecord, cursor: InboxEntryCursor): boolean {
  const t = e.createdAt.getTime();
  const c = cursor.createdAt.getTime();
  return t < c || (t === c && e.id < cursor.id);
}

/** The keys of a patch that are present (undefined = unchanged; null = cleared). */
function definedOnly<T extends object>(patch: T): Partial<T> {
  return Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function paginate<T extends { id: string; createdAt: Date }>(rows: T[], page: PageRequest): Page<T> {
  const ordered = rows
    .filter((r) => (page.cursor ? isAfterCursor(r, page.cursor) : true))
    .sort(compareByCreatedAtThenId)
    .slice(0, page.limit + 1);
  const items = ordered.slice(0, page.limit).map((r) => ({ ...r }));
  const last = items[items.length - 1];
  const nextCursor = ordered.length > page.limit && last ? { createdAt: last.createdAt, id: last.id } : null;
  return { items, nextCursor };
}

/** MUT-255/389: why a library receipt can't be filed, or null when it can (live, READY, To review, on this profile). */
function toReviewRefusal(r: ExpenseReceiptRecord | undefined, organizationId: string): { kind: 'not_found' | 'already_filed' | 'not_ready' } | null {
  if (!r || r.organizationId !== organizationId || r.deletedAt) return { kind: 'not_found' };
  if (r.filingStatus === 'FILED') return { kind: 'already_filed' };
  if (r.status !== 'READY') return { kind: 'not_ready' };
  return null;
}

/** MUT-434: a stored token without its digest, which never leaves the store. */
function flowRecordOf(row: MalafatSignInRecord & { stateDigest: string; resultDigest: string | null; ticketDigest: string | null }): MalafatSignInRecord {
  const { resultDigest: _r, ticketDigest: _t, ...record } = row;
  void _r;
  void _t;
  return { ...record, facts: record.facts ? { ...record.facts } : null };
}

function seatKey(provider: string, tenantId: string, subject: string): string {
  return `${provider}\u0000${tenantId}\u0000${subject}`;
}

function cloneSeat(seat: ExternalIdentityRecord | undefined): ExternalIdentityRecord | null {
  return seat ? { ...seat } : null;
}

/** MUT-593: what a public (DCR or CIMD) client carries of the confidential-client columns. */
function publicClientColumns(): Pick<OAuthClientRecord, 'jwksUri' | 'allowedResources' | 'disabledAt' | 'provider'> {
  return { jwksUri: null, allowedResources: [], disabledAt: null, provider: 'MALAFAT' };
}

function cloneOAuthClient(c: OAuthClientRecord): OAuthClientRecord {
  return { ...c, redirectUris: [...c.redirectUris], allowedResources: [...c.allowedResources] };
}

function oauthTokenRecordOf(t: OAuthTokenRecord & { digest: string }): OAuthTokenRecord {
  return { id: t.id, grantId: t.grantId, kind: t.kind, createdAt: t.createdAt, expiresAt: t.expiresAt, rotatedAt: t.rotatedAt, successorId: t.successorId };
}

/** MUT-479 (R3): a proposal's draft is a nested object, so a shallow copy would hand out the stored one. */
function cloneProposal(p: FeeProposalRecord): FeeProposalRecord {
  return { ...p, draft: p.draft === null ? null : structuredClone(p.draft) };
}

function clonePasskey(p: PasskeyRecord): PasskeyRecord {
  return { ...p, publicKey: Uint8Array.from(p.publicKey), transports: [...p.transports] };
}

function cloneReview(review: SignupReviewRecord): SignupReviewRecord {
  return { ...review, reasons: [...review.reasons] };
}

/** MUT-333 (R3): whether a JSON value names this id anywhere (a uuid can't occur by accident). */
function mentions(value: unknown, id: string): boolean {
  if (value === null || value === undefined) return false;
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)).includes(id);
}

function signInCodeOf(row: SignInCodeRecord): SignInCodeRecord {
  return { id: row.id, email: row.email, userId: row.userId, createdAt: row.createdAt, expiresAt: row.expiresAt, attempts: row.attempts };
}


// ---- MUT-308 (ADR-360): bill helpers for the memory store -----------------------------------------------------------

/** Soonest due first: (dueDate, id) ascending; also the list cursor's order (a cursor is a row's own key). */
function compareBillOrder(a: { dueDate: string; id: string }, b: { dueDate: string; id: string }): number {
  return a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Newest paid first: (paidOn, id) descending; positive when `a` comes after `b`. */
function compareNewestPaid(a: { paidOn: string; id: string }, b: { paidOn: string; id: string }): number {
  return a.paidOn > b.paidOn ? -1 : a.paidOn < b.paidOn ? 1 : a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
}

function matchesBill(b: BillRecord, filter: BillFilter): boolean {
  if (filter.status && b.status !== filter.status) return false;
  if (filter.vendorId && b.vendorId !== filter.vendorId) return false;
  if (filter.currency && b.currency !== filter.currency) return false;
  if (filter.dueFrom && b.dueDate < filter.dueFrom) return false;
  if (filter.dueOnOrBefore && b.dueDate > filter.dueOnOrBefore) return false;
  if (filter.overdueAsOf && (b.status !== 'OPEN' || b.dueDate >= filter.overdueAsOf)) return false;
  if (filter.issuedFrom && b.issueDate < filter.issuedFrom) return false;
  if (filter.issuedTo && b.issueDate > filter.issuedTo) return false;
  if (filter.categoryId && b.categoryId !== filter.categoryId) return false;
  if (filter.amountRange && !inAmountRange(b.grossMinor, filter.amountRange)) return false;
  return true;
}

/** The Postgres CHECKs of the MUT-308 migration, for the memory store; throws with the constraint's name. */
function assertBillColumns(b: BillRecord): void {
  if (b.grossMinor <= 0n) throw new Error('violates check constraint "bills_gross_positive"');
  if (b.paidMinor < 0n || b.creditedMinor < 0n || b.paidMinor + b.creditedMinor > b.grossMinor) throw new Error('violates check constraint "bills_paid_within_gross"');
  if ((b.status === 'SETTLED') !== (b.paidMinor + b.creditedMinor === b.grossMinor)) throw new Error('violates check constraint "bills_settled_when_paid"');
  if (b.dueDate < b.issueDate) throw new Error('violates check constraint "bills_due_after_issue"');
  assertExpenseVatColumns({ vatTreatment: b.vatTreatment, vatRateBasisPoints: b.vatRateBasisPoints, netMinor: b.netMinor, vatMinor: b.vatMinor, amountMinor: b.grossMinor });
}

/** MUT-507: the scan's three kinds, in claim order. */
const SCAN_KINDS: readonly ScanKind[] = ['attachment', 'expense_receipt', 'income_invoice', 'thread_file'];
type ScanRow = AttachmentRecord | ExpenseReceiptRecord | IncomeInvoiceRecord | SupportMessageFileRecord;

function scanTargetOf(kind: ScanTarget['kind'], r: ScanRow, now: Date): ScanTarget {
  return { kind, id: r.id, organizationId: r.organizationId, storageKey: r.storageKey, objectGeneration: r.objectGeneration ?? null, scanAttempts: r.scanAttempts ?? 0, scanQueuedAt: r.scanQueuedAt ?? now, filename: r.filename };
}

/** MUT-1332: a copied object gets its own thumbnail once it scans CLEAN again (the old one goes with the old key). */
function thumbnailFields(r: ExpenseReceiptRecord): Partial<ExpenseReceiptRecord> {
  return r.thumbnailStatus === undefined ? {} : { thumbnailKey: null, thumbnailStatus: null, thumbnailAt: null };
}

/** MUT-56: a copied object (a moved receipt) is scanned again, from the start. Only a row that carries scan state gets it, so a local-mode record keeps its format. */
function rescanFields(r: ScanState): ScanState {
  return r.scanStatus === undefined && r.objectGeneration === undefined ? {} : { scanStatus: 'PENDING', objectGeneration: null, scanAttempts: 0, scanLeaseUntil: null, scanQueuedAt: null, scannedAt: null, scanEngine: null };
}

/** MUT-1421: the reader's kind from the (merged) suggestion into the column, unless a person said it. */
function applyReaderKind(r: ExpenseReceiptRecord): void {
  const kind = readerKindOf(r.suggested);
  if (kind && r.documentKindSource !== 'PERSON') Object.assign(r, { documentKind: kind, documentKindSource: 'READER' });
}
