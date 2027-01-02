import { collectionsPushRoutes } from './routes/collections-push.js';
import type { Feature, FeatureBoard } from './features.js';
import { withTeamAccess, type TeamAccessGate } from './identity/team-access.js';
import type { TeamProfilesView } from './identity/team-profiles.js';
import { carryWithin, type AddOwnedTeamBusinesses } from './identity/team-businesses.js';
import { createCarryTeamDetails, type TeamDetailsClient } from './identity/team-details.js';
import type { TeamClient } from './identity/team-client.js';
import { DEFAULT_LIVE_JURISDICTIONS } from './issuing/jurisdictions.js';
import type { TeamRoster } from './identity/team-roster.js';
import { coverageEndingOf, warnCoOwners } from './billing/coverage-ending.js';
import { uniformFileLedgerOf } from './general-ledger/reader.js';
import { ledgerClose } from './general-ledger/close-gate.js';
import { replayHandler } from './general-ledger/replay/job.js';
import { backgroundRoutes } from './background/routes.js';
import { DOCUMENTS_JOB_ENDPOINTS, documentsZipHandler } from './routes/documents-zip-job.js';
import { JobRunner } from './background/runner.js';
import { usagePruneRoutes } from './routes/usage-prune.js';
import { momentsGoalsJobRoutes } from './routes/moments-goals-job.js';
import { momentsLearnJobRoutes } from './routes/moments-learn-job.js';
import { OPERATOR_PRODUCT_NEWS_ROUTES, operatorProductNewsRoutes } from './routes/operator-product-news.js';
import { SUPPORT_ORGANIZATION_INDEPENDENT_ROUTES, SUPPORT_PUBLIC_PER_IP_PER_HOUR, SUPPORT_PUBLIC_WINDOW_MS, supportRoutes } from './routes/support.js';
import { OPERATOR_SUPPORT_ROUTES, operatorSupportRoutes, SUPPORT_DRAFTS_PER_MINUTE } from './routes/operator-support.js';
import type { SupportDraftModel } from './support/ai/draft.js';
import type { SupportGuide } from './support/ai/guides-corpus.js';
import { PUBLISHED_GUIDES } from './support/ai/guides.generated.js';
import { supportServerEvents, type SupportEvents } from './support/service.js';
import { supportLimiters, type SupportLimits } from './support/limits.js';
import { createSupportNotifier, SUPPORT_ACK_PER_ADDRESS_PER_HOUR, SUPPORT_ACK_WINDOW_MS, type SupportNotifier } from './support/notify.js';
import { supportSweepRoutes } from './routes/support-sweep.js';
import { OPERATOR_SUPPORT_METRICS_ROUTES, operatorSupportMetricsRoutes } from './routes/operator-support-metrics.js';
import { adminAcquisitionRoutes, OPERATOR_ACQUISITION_ROUTES, operatorAcquisitionRoutes } from './routes/acquisition-summary.js';
import { MAIL_LINKS_PER_MINUTE, mailMeasurementRoutes, OPERATOR_MAIL_ROUTES } from './routes/mail-measurement.js';
import { productNewsSendRoutes } from './routes/product-news-send.js';
import { weeklyGuideRoutes } from './routes/weekly-guide.js';
import { accountantSweepRoutes } from './routes/accountant-sweep.js';
import { PUSH_DEVICE_ORGANIZATION_INDEPENDENT_ROUTES, pushDeviceRoutes } from './routes/push-devices.js';
import { DISABLED_PUSH, type PushService } from './push/service.js';
import { createEventPush } from './push/event-push.js';
import { sendReceiptsReady } from './receipts/receipts-ready.js';
import { createClientTeller } from './document-requests/client-news.js';
import { askedReader, openRequestsReader, type AnsweredOffices } from './document-requests/client-side.js';
import { answeredRequestReader, createOfficeTeller } from './document-requests/office-news.js';
import { officeRequestsReader } from './document-requests/office-side.js';
import { OWN_DOCUMENT_REQUEST_ENDPOINTS, ownDocumentRequestRoutes } from './routes/own-document-requests.js';
import { createApprovalNotices, NO_APPROVAL_NOTICES } from './expenses/approval-notices.js';
import { CLIENT_ALLOCATION_HOLD_ORGANIZATION_INDEPENDENT_ROUTES, clientAllocationHoldRoutes } from './routes/client-allocation-holds.js';
import { VAT_PERIOD_ENDPOINTS, VAT_PERIOD_ORGANIZATION_INDEPENDENT_ROUTES, vatPeriodRoutes } from './routes/vat-periods.js';
import { PAYROLL_ENDPOINTS, PAYROLL_HOURS_ENDPOINTS, PAYROLL_ORGANIZATION_INDEPENDENT_ROUTES, payrollRoutes } from './routes/payroll.js';
import { ACCOUNTANT_OFFICE_ORGANIZATION_INDEPENDENT_ROUTES, accountantOfficeRoutes } from './routes/accountant-office.js';
import { CLIENT_FEE_ROUTES, clientFeeRoutes } from './routes/client-fees.js';
import { loggedClientFeeEvents, type ClientFeeEvents } from './client-fees/fees.js';
import { CLIENT_DOCUMENT_SEARCH_ENDPOINTS, CLIENT_DOCUMENT_SEARCH_ORGANIZATION_INDEPENDENT_ROUTES, CLIENT_DOCUMENT_SEARCHES_PER_MINUTE, clientDocumentSearchRoutes } from './routes/client-document-search.js';
import { CLIENT_RECORD_ENDPOINTS, CLIENT_RECORD_ORGANIZATION_INDEPENDENT_ROUTES, clientRecordRoutes } from './routes/client-records.js';
import { GENERAL_LEDGER_ENDPOINTS, GENERAL_LEDGER_ORGANIZATION_INDEPENDENT_ROUTES, generalLedgerRoutes, type GeneralLedgerOptions } from './routes/general-ledger.js';
import { ACCOUNTING_EXPORT_ENDPOINTS, ACCOUNTING_EXPORT_ORGANIZATION_INDEPENDENT_ROUTES, accountingExportRoutes } from './routes/accounting-export.js';
import { CLIENT_TAX_IDENTITY_ENDPOINTS, CLIENT_TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES, clientTaxIdentityRoutes } from './routes/client-tax-identity.js';
import { fileEmailedCheque } from './cheques/intake.js';
import type { DirectionThresholds } from './cheques/read/direction.js';
import { CHEQUE_INTAKE_ENDPOINTS } from './routes/cheque-intake.js';
import { CHEQUE_ENDPOINTS } from './routes/cheques.js';
import { SUPPLIER_CREDIT_ENDPOINTS, supplierCreditRoutes } from './routes/supplier-credits.js';
import { WRITE_OFF_ENDPOINTS } from './routes/receivables.js';
import { CHEQUE_READ_ENDPOINTS, chequeReadRoutes } from './routes/cheque-read.js';
import { businessBrandRoutes } from './routes/business-brand.js';
import { businessIdentityJobRoutes } from './routes/business-identity.js';
import { teamReconcileJobRoutes } from './routes/team-reconcile.js';
import { billingEngineJobRoutes } from './routes/billing-engine-job.js';
import type { AccountStartSettings } from './identity/start-account.js';
import type { RegisterBusinessTeam } from './identity/team-register.js';
import type { TeamReconciler } from './identity/team-reconciler.js';
import { BILLING_DETAILS_ENDPOINTS, billingDetailsRoutes } from './routes/billing-details.js';
import { TAX_IDENTITY_ENDPOINTS, TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES, taxIdentityJobRoutes, taxIdentityRoutes } from './routes/tax-identity.js';
import { profileIdVault, type SealedIdVault } from './pii/sealed-id.js';
import { payrollJobRoutes } from './routes/payroll-jobs.js';
import { PayrollService } from './payroll/service.js';
import { PEOPLE_ENDPOINTS, PEOPLE_PARTNER_ENDPOINTS, peopleRoutes } from './platform/people/routes.js';
import { PeopleService } from './platform/people/service.js';
import { GuestUploads } from './payroll/guest.js';
import { UPLOAD_LINK_POLICY } from './payroll/links.js';
import { UPLOAD_LINK_ENDPOINTS, uploadLinkRoutes } from './routes/upload-links.js';
import { FORM_101_PUBLIC_ENDPOINTS, form101PublicRoutes } from './routes/form-101-public.js';
import { FORM_101_EMPLOYER_ENDPOINTS, payrollForm101Routes } from './routes/payroll-form101.js';
import { Form101EmployeeService } from './payroll/form101/employee.js';
import { Form101EmployerService } from './payroll/form101/employer.js';
import { loggedForm101Events, type Form101Events } from './payroll/form101/events.js';
import { FORM_101_INVITE_POLICY } from './payroll/form101/invitations.js';
import { Form101Sealer } from './payroll/form101/seal.js';
import { Form101ReviewService } from './payroll/form101/review.js';
import type { Form101SignerKind } from './payroll/form101/signer.js';
import { IdNumberVault } from './payroll/id-number.js';
import { HoursSealer } from './payroll/hours/figures.js';
import { createHoursDesk } from './payroll/hours/desk.js';
import { createHoursNotice } from './payroll/hours/notice.js';
import { PayrollHoursService } from './payroll/hours/service.js';
import { REPORTING_RHYTHM_ORGANIZATION_INDEPENDENT_ROUTES, reportingRhythmRoutes } from './routes/reporting-rhythm.js';
import { PERIOD_STATUS_ORGANIZATION_INDEPENDENT_ROUTES, periodStatusRoutes } from './routes/period-status.js';
import { NOTIFICATION_ORGANIZATION_INDEPENDENT_ROUTES, notificationRoutes } from './routes/notifications.js';
import { CLIENTS_WAITING_ORGANIZATION_INDEPENDENT_ROUTES, waitingRoutes } from './routes/waiting.js';
import { CLIENTS_SEARCH_ENDPOINTS, SEARCH_ORGANIZATION_INDEPENDENT_ROUTES, searchRoutes, SEARCHES_PER_MINUTE } from './routes/search.js';
import { PROFILE_HOME_ORGANIZATION_INDEPENDENT_ROUTES, profileHomeRoutes } from './routes/profile-home.js';
import { MARKETING_ASK_ORGANIZATION_INDEPENDENT_ROUTES, marketingEmailAskRoutes } from './routes/marketing-email-ask.js';
import { PROMPT_ORGANIZATION_INDEPENDENT_ROUTES, promptRoutes } from './routes/prompts.js';
import { ME_REMINDERS_ORGANIZATION_INDEPENDENT_ROUTES, meReminderRoutes } from './routes/me-reminders.js';
import type { ReminderServerSettings } from './reminders/settings.js';
import { ME_DAILY_CHECKIN_ORGANIZATION_INDEPENDENT_ROUTES, meDailyCheckinRoutes } from './routes/me-daily-checkin.js';
import { dailyCheckinSweepRoutes } from './routes/daily-checkin-sweep.js';
import type { DailyCheckinUnsubscribe } from './reminders/daily-checkin-mail.js';
import { vatPeriodSweepRoutes } from './routes/vat-period-sweep.js';
import { CASE_FILE_POLICY, collectionRoutes } from './routes/collections.js';
import { collectionsSweepRoutes } from './routes/collections-sweep.js';
import { ACCOUNTANT_MESSAGE_ENDPOINTS, ACCOUNTANT_MESSAGE_ORGANIZATION_INDEPENDENT_ROUTES, accountantMessageRoutes } from './routes/accountant-message-templates.js';
import { ACCOUNTANT_MESSAGE_SEND_ENDPOINTS, ACCOUNTANT_MESSAGE_SEND_ORGANIZATION_INDEPENDENT_ROUTES, accountantMessageSendRoutes } from './routes/accountant-messages.js';
import { runWithScanFlag } from './attachments/scan/flag.js';
import { attachmentScanJobRoutes } from './routes/attachment-scan-jobs.js';
import type { MalwareScanner } from './attachments/scan/scanner-client.js';
import { OPERATOR_USAGE_ROUTES, operatorUsageRoutes } from './routes/operator-usage.js';
import { OPERATOR_PILOT_ENDING_ROUTES, operatorPilotEndingRoutes } from './routes/operator-pilot-ending.js';
import { OPERATOR_ALLOCATION_ORPHANS_ROUTES, operatorAllocationOrphanRoutes } from './routes/operator-allocation-orphans.js';
import { OPERATOR_CONSENT_ROUTES, operatorConsentRoutes } from './routes/operator-consents.js';
import { CONSENT_ORGANIZATION_INDEPENDENT_ROUTES, consentRoutes } from './routes/consents.js';
import { MOMENT_ORGANIZATION_INDEPENDENT_ROUTES, momentRoutes } from './routes/moments.js';
import { OPERATOR_MOMENT_ROUTES, operatorMomentRoutes } from './routes/operator-moments.js';
import { MOMENTS_OFF, type MomentsServerSettings } from './moments/settings.js';
import { MomentSwitchCache } from './moments/switches.js';
import { OPERATOR_PROVISIONING_ROUTES, operatorProvisioningRoutes } from './routes/operator-provisioning.js';
import { OPERATOR_PARTNER_ROUTES, operatorPartnerRoutes } from './routes/operator-partners.js';
import { adminAttachmentScanRoutes } from './routes/admin-attachment-scan.js';
import { adminPartnerTermsRoutes, PARTNER_TERMS_ADMIN_ENDPOINTS } from './routes/admin-partner-terms.js';
import { PARTNER_ENDPOINTS, PARTNER_ORGANIZATION_INDEPENDENT_ROUTES, partnerRoutes } from './routes/partner.js';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from './partners/program.js';
import { routeKeyOf } from './usage/route-key.js';
import type { RouteMeter } from './usage/route-meter.js';
import { randomBytes } from 'node:crypto';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { contextStorage } from 'hono/context-storage';
import { serveStatic } from '@hono/node-server/serve-static';
import { createApiShell } from './app-shell.js';
import type { ApiKeyEnvironment } from './auth/api-key.js';
import { type AuthenticateOptions, authenticate, buildRouteAccessIndex, endpointKey, type AppEnv, type RouteAccessIndex, type SessionSettings } from './auth/middleware.js';
import { requireMinimumBuild, type MinimumBuildConfig } from './auth/minimum-build.js';
import { requireNotInMaintenance } from './auth/maintenance.js';
import type { SignInLockout } from './auth/sign-in-lockout.js';
import { DEFAULT_DEVICE_ABSOLUTE_DAYS, DEFAULT_DEVICE_IDLE_DAYS, LEGACY_CARRY_OVER_PATH, SIGN_IN_POLICY, SignInThrottle, isViaFrontDoor, requestClientIp } from './auth/sessions.js';
import { SCOPES } from './auth/scopes.js';
import { requestScopedStore } from './auth/store-guard.js';
import { ARGON2_MINIMUMS, createArgon2Hasher, type PasswordHasher } from './auth/users.js';
import { ApiError, ERROR_CODES } from './errors.js';
import { edgeClosedPaths } from './http/edge-closed.js';
import { jsonBodyCap } from './http/json-body-cap.js';
import { hostGuard } from './http/host-guard.js';
import { CURRENT_TERMS, type CurrentTerms } from './legal.js';
import type { CachedFxRates } from './fx-rates.js';
import type { Logger } from './logger.js';
import { loggedMcpTelemetry } from './mcp/telemetry.js';
import { DEFAULT_MCP_WRITE_CAP } from './mcp/write-cap.js';
import { NOOP_REPORTER, type ErrorReporter } from './observability/reporter.js';
import { SENTRY_INGEST_ORIGIN } from './observability/sentry-ingest.js';
import { limiterFor, type RateLimiter } from './rate-limit.js';
import { FileSourceRegistry, MTB3A_SOURCE, mtb3aDocumentsSource } from './support/file-sources.js';
import { THREAD_FILE_SOURCE_PER_MINUTE } from './support/thread-files.js';
import { INQUIRY_ENDPOINTS } from './routes/inquiries.js';
import { NEW_INQUIRIES_PER_HOUR } from './support/inquiries.js';
import { ACCOUNTANT_THREAD_ENDPOINTS, THREAD_ORGANIZATION_INDEPENDENT_ROUTES, threadRoutes } from './routes/threads.js';
import { ACCOUNTANT_MESSAGES_PER_HOUR, CLIENT_MESSAGES_PER_HOUR, THREAD_RATE_WINDOW_MS } from './support/kinds/accountant-rules.js';
import { loggedThreadEvents } from './support/kinds/events.js';
import { loggedClientLinkEvents, type ClientLinkEvents, type ClientLinker } from './client-records/customer-link.js';
import { runDispatch } from './accountant-messages/dispatch.js';
import { DEVICE_SIGNUP_POLICY } from './auth/sign-in-code.js';
import type { LedgerStore, OAuthClientRecord } from './repositories/ports.js';
import { remoteKeys } from './oauth/client-assertion.js';
import type { JWTVerifyGetKey } from 'jose';
import type { AttachmentStorage } from './attachments/storage.js';
import { ENTITLEMENT_ENDPOINTS, entitlementRoutes, partnerEntitlementsRoutes } from './platform/entitlements/routes.js';
import { ENTITLEMENT_GRANT_ENDPOINTS, entitlementGrantRoutes } from './platform/entitlements/grant-routes.js';
import { WebhookDelivery, webhookBox, type PostWebhook } from './platform/webhooks/deliver.js';
import { PARTNER_WEBHOOK_CONTRACT } from './platform/webhooks/contract.js';
import { partnerWebhookRoutes } from './platform/webhooks/routes.js';
import { EntitlementService } from './platform/entitlements/service.js';
import { authLog } from './observability/auth-log.js';
import { DEVICE_CORS_PATH, DEVICE_ENDPOINTS, DEVICE_OWNER_ROUTES, deviceCors, partnerDeviceRoutes } from './platform/devices/routes.js';
import { partnerScopeTable } from './platform/partner-apps.js';
import { partnerAppGate, partnerReadOnlyDoor, partnerProvisioningRoutes, partnerServiceAuth, partnerTenant, type PartnerServiceTokens } from './routes/partner-provisioning.js';
import { PARTNER_LEDGER_ENDPOINTS, PARTNER_LEDGER_PATTERN, partnerLedgerRoutes } from './routes/partner-ledger.js';
import { PARTNER_PAYROLL_ENDPOINTS, PARTNER_PAYROLL_PATTERN, partnerPayrollRoutes } from './routes/partner-payroll.js';
import { LEDGER_EVENT_TYPE_CONTRACT } from './general-ledger/partner-events/schemas.js';
import type { BusinessSetupDeps } from './platform/setup/deps.js';
import { PARTNER_SETUP_PATTERN } from './platform/setup/declare.js';
import { partnerSetupRoutes } from './platform/setup/routes.js';
import { ID_REVEAL_POLICY } from './platform/setup/people.js';
import { withMoneySetupEvents } from './platform/setup/money-events.js';
import { PARTNER_BUSINESS_IDENTITY_PATTERN, partnerBusinessIdentityRoutes } from './routes/partner-business-identity.js';
import { adminAuth, adminRoutes, BAD_ADMIN_TOKENS_PER_MINUTE, jobAuth, MALAFAT_DELEGATION_ADMIN_ENDPOINTS, tokenFailureGuard } from './routes/admin.js';
import { adminOAuthClientRoutes } from './routes/admin-oauth-clients.js';
import { MALAFAT_SIGN_IN_ENDPOINTS, malafatSignInRoutes } from './routes/malafat-sign-in.js';
import type { EmailCodeClient } from './identity/email-code-client.js';
import { BARMAJIYAT_CONFIRM_ENDPOINT } from './auth/barmajiyat-confirm.js';
import { BARMAJIYAT_LINK_ENDPOINT, type BarmajiyatDoor } from './auth/barmajiyat-door.js';
import type { MoveOwnedTeams } from './identity/team-owner-move.js';
import { IDENTITY_SIGN_IN_ENDPOINTS, identitySignInRoutes, IDENTITY_LINK_TRIES_PER_HOUR } from './routes/identity-sign-in.js';
import { TEAM_CONFIRM_ENDPOINTS, TEAM_CONFIRM_ORGANIZATION_INDEPENDENT_ROUTES, teamConfirmRoutes } from './routes/team-confirm.js';
import type { TeamConfirm } from './identity/team-confirm.js';
import type { IdentityVerifier } from './identity/token.js';
import type { MalafatSignInConfig } from './malafat/sign-in-client.js';
import { adminBillingRoutes } from './routes/admin-billing.js';
import { adminPlanLimitsRoutes } from './routes/admin-plan-limits.js';
import { EMAIL_WEBHOOK_POLICY, emailWebhookRoutes } from './routes/email-webhook.js';
import { devOutboxRoutes } from './routes/dev-outbox.js';
import { devAttachmentRoutes } from './routes/dev-attachments.js';
import type { LocalAttachmentStorage } from './attachments/local-storage.js';
import { createMailer } from './email/mailer.js';
import { passkeyAddedEvents } from './email/passkey-notice.js';
import type { Mailer } from './email/ports.js';
import type { MemoryMailTransport } from './email/transports/memory.js';
import { NOOP_TRANSPORT } from './email/transports/noop.js';
import { STRIPE_WEBHOOK_POLICY, stripeBillingRoutes } from './routes/stripe-billing.js';
import { trialMailRoutes } from './routes/trial-mail.js';
import { accountantTrialMailRoutes } from './routes/accountant-trial-mail.js';
import { pilotEndMailRoutes } from './routes/pilot-end-mail.js';
import { cardFailedMailRoutes } from './routes/card-failed-mail.js';
import { taxAuthorityReminderRoutes } from './routes/tax-authority-reminders.js';
import { comebackMailRoutes } from './routes/comeback-mail.js';
import { MONTHLY_SUMMARY_ORGANIZATION_INDEPENDENT_ROUTES, monthlySummaryMailRoutes } from './routes/monthly-summary-mail.js';
import { GET_STARTED_ORGANIZATION_INDEPENDENT_ROUTES, getStartedRoutes } from './routes/get-started.js';
import { RECEIPT_AI_ORGANIZATION_INDEPENDENT_ROUTES, receiptAiRoutes } from './routes/receipt-ai.js';
import { GmailConfirmationBox } from './receipt-email/gmail-confirmations.js';
import { EMAIL_RECEIPTS_OFF, RECEIPT_EMAIL_ENDPOINTS, RECEIPT_EMAIL_ORGANIZATION_INDEPENDENT_ROUTES, receiptEmailRoutes, type EmailReceiptsConfig } from './routes/receipt-email.js';
import { SENDER_ADD_POLICY, SENDER_VERIFY_MAIL_POLICY } from './receipt-email/senders.js';
import { DEV_INBOUND_PATH, INBOUND_ENDPOINTS, INBOUND_JOB_PATH, INBOUND_WEBHOOK_POLICY, receiptEmailInboundRoutes, type InboundDispatcher } from './routes/receipt-email-inbound.js';
import { systemResolver, type ResolveTxt } from './email/inbound/auth.js';
import { sendReceiptsAddressMail } from './email/receipts-address-mail.js';
import { sendTrialWelcome } from './email/trial-welcome.js';
import { releaseHeldEmails, type InboundPipelineDeps } from './email/inbound/pipeline.js';
import { userSubjectKey } from './usage/subject.js';
import type { ReceiptAiRequester } from './receipts/ai/opt-in.js';
import { renewalMailRoutes } from './routes/renewal-mail.js';
import type { OfferEntry } from './billing/offer.js';
import type { StripeGateway } from './billing/stripe/gateway.js';
import type { CheckoutGateway } from './billing/stripe/checkout-gateway.js';
import { BILLING_COUNTRIES, type BillingCountries } from './billing/checkout.js';
import { NO_BILLING_TAXES, type BillingTaxes } from './billing/jurisdictions/index.js';
import { createTaxFollowsAddress } from './billing/stripe/retax.js';
import type { RunningBillingEngine } from './billing/engine/start.js';
import { createStripeSync } from './billing/stripe/sync.js';
import { BILLING_ORGANIZATION_INDEPENDENT_ROUTES, BILLING_SESSION_POLICY, billingRoutes } from './routes/billing.js';
import { BILLING_PLAN_ORGANIZATION_INDEPENDENT_ROUTES, billingPlanRoutes } from './routes/billing-plan.js';
import { billingPlanChangeRoutes } from './routes/billing-plan-change.js';
import { BILLING_GIFT_ROUTES, billingGiftRoutes } from './routes/billing-gift.js';
import { BILLING_STARTER_ORGANIZATION_INDEPENDENT_ROUTES, billingStarterRoutes } from './routes/billing-starter.js';
import { BILLING_BUSINESSES_ORGANIZATION_INDEPENDENT_ROUTES, billingBusinessesRoutes } from './routes/billing-businesses.js';
import { PLANS_ORGANIZATION_INDEPENDENT_ROUTES, plansRoutes } from './routes/plans.js';
import { adminUserRoutes } from './routes/admin-users.js';
import { SecurityAlerts } from './security/attack-alerts.js';
import { adminSecurityRoutes } from './routes/admin-security.js';
import { agentAuditFor } from './oauth/audit.js';
import { OAuthService } from './oauth/service.js';
import { fetchClientMetadata, type CimdFetchResult } from './oauth/trust.js';
import { defaultOAuthLimiters, oauthRoutes, type OAuthLimiters } from './routes/oauth.js';
import { OAUTH_ORGANIZATION_INDEPENDENT_ROUTES, oauthConsentRoutes } from './routes/oauth-consent.js';
import { mcpRoutes } from './routes/mcp.js';
import { BAD_TOKEN_LOOKUPS_PER_MINUTE } from './auth/agent-auth.js';
import { oauthCleanupRoutes } from './routes/oauth-cleanup.js';
import { ORGANIZATION_INDEPENDENT_ROUTES, sessionRoutes } from './routes/sessions.js';
import { CLOSURE_ORGANIZATION_INDEPENDENT_ROUTES, accountClosureRoutes } from './routes/account-closure.js';
import { accountPurgeRoutes } from './routes/account-purge.js';
import { issuingRetentionRoutes } from './routes/issuing-retention.js';
import type { AccountStripeGateway } from './billing/stripe/account-gateway.js';
import type { PlanGateway } from './billing/stripe/plan-gateway.js';
import { ME_ORGANIZATION_INDEPENDENT_ROUTES } from './routes/me.js';
import { DEVICE_SESSION_ORGANIZATION_INDEPENDENT_ROUTES, deviceSessionRoutes } from './routes/device-sessions.js';
import { PASSKEY_ORGANIZATION_INDEPENDENT_ROUTES, passkeyRoutes, type PasskeyEvents } from './routes/passkeys.js';
import type { WebauthnConfig } from './auth/webauthn.js';
import { accountSetupRoutes } from './routes/account-setup.js';
import { TWO_FACTOR_ORGANIZATION_INDEPENDENT_ROUTES, twoFactorRoutes } from './routes/two-factor.js';
import { TwoFactorFlow } from './auth/two-factor-flow.js';
import { TwoFactorKeys } from './auth/two-factor.js';
import { ACCOUNTANT_ENDPOINTS, ACCOUNTANT_ORGANIZATION_INDEPENDENT_ROUTES, accountantRoutes } from './routes/accountants.js';
import { ACCOUNTANT_REQUEST_ENDPOINTS, ACCOUNTANT_REQUEST_ORGANIZATION_INDEPENDENT_ROUTES, accountantRequestKit } from './routes/accountant-requests.js';
import { writeRequestNote } from './support/request-note.js';
import { OWNER_INVITE_ENDPOINTS, OWNER_INVITE_ORGANIZATION_INDEPENDENT_ROUTES, ownerInviteRoutes } from './routes/owner-invites.js';
import { OWNER_INVITE_POLICY } from './co-owner-invites.js';
import { ACCOUNTANT_CUSTOMER_ENDPOINTS, ACCOUNTANT_CUSTOMER_ORGANIZATION_INDEPENDENT_ROUTES, accountantCustomerRoutes, type AccountantTrialConfig } from './routes/accountant-customers.js';
import { ACCOUNTANT_INVITE_POLICY, ACCOUNTANTS_PER_PROFILE_DEFAULT } from './accountants/grants.js';
import { FIRM_INVITATION_ORGANIZATION_INDEPENDENT_ROUTES, firmMemberRoutes } from './routes/firm-members.js';
import { MONEY_RIGHT_ENDPOINTS, moneyRightRoutes } from './routes/money-rights.js';
import { FIRM_INVITE_POLICY } from './firm.js';
import { ACCOUNTANT_PLAN_OFF, type AccountantPlanConfig } from './billing/accountant-plan.js';
import { SHARE_LINK_ENDPOINTS, SHARE_LINK_ORGANIZATION_INDEPENDENT_ROUTES, shareLinkRoutes } from './routes/share-links.js';
import { SHARE_LINK_CREATE_POLICY, SHARE_LINK_SUMMARY_POLICY, SHARE_LINK_VIEW_IP_POLICY, SHARE_LINK_VIEW_POLICY, SHARE_LINKS_PER_PROFILE_DEFAULT, shareLinkUnavailable } from './share-links/links.js';
import { createWelcomeMail, loggedWelcomeEvents, type WelcomeStores } from './email/welcome.js';
import { SUPPORT_ADDRESS } from './support/inbound-address.js';
import { defaultSelfServiceOptions, deviceSignupOpen, selfServiceRoutes, type SelfServiceOptions, domainScreenOf } from './routes/self-service.js';
import { adminSignupReviewRoutes } from './routes/admin-signup-reviews.js';
import { MALAFAT_DELEGATION_OPERATOR_ENDPOINTS, OPERATOR_ORGANIZATION_INDEPENDENT_ROUTES, operatorRoutes } from './routes/operator.js';
import { INTEGRATION_PROVIDERS } from './platform/partner-apps.js';
import { BUSINESS_APPS_ORGANIZATION_INDEPENDENT_ROUTES, businessAppRoutes, CONNECTED_APPS_ENDPOINTS, CONNECTED_APPS_ORGANIZATION_INDEPENDENT_ROUTES, connectedAppRoutes } from './routes/connected-apps.js';
import { operatorGate } from './auth/operator-gate.js';
import { createReviewDigest, type ReviewDigest } from './email/review-digest.js';
import { auditRoutes } from './routes/audit.js';
import { PROFILE_ORGANIZATION_INDEPENDENT_ROUTES } from './routes/profiles.js';
import { FX_ORGANIZATION_INDEPENDENT_ROUTES, PUBLIC_FX_POLICY, publicFxRateRoutes } from './routes/fx-rates.js';
import { INBOX_ORGANIZATION_INDEPENDENT_ROUTES } from './inbox/routes-keys.js';
import { inboxRoutes } from './routes/inbox.js';
import { ENTRIES_ORGANIZATION_INDEPENDENT_ROUTES, entriesRoutes } from './routes/entries.js';
import { profileEntriesRoutes } from './routes/profile-entries.js';
import { SUMMARY_ORGANIZATION_INDEPENDENT_ROUTES } from './routes/summaries.js';
import { agreementRoutes } from './routes/agreements.js';
import { contingencyRoutes } from './routes/contingency.js';
import { feeProposalRoutes } from './routes/fee-proposals.js';
import { installmentRoutes } from './routes/installments.js';
import { OPERATION_ORGANIZATION_INDEPENDENT_ROUTES, operationRoutes } from './routes/operations.js';
import { officeNameFor } from './budgets/office-name.js';
import { SAVINGS_GOAL_ENDPOINTS } from './savings-goals/access.js';
import { REGULAR_ITEM_ENDPOINTS, YEAR_OUTLOOK_ENDPOINTS } from './regular-items/access.js';
import { OWN_WITHDRAWAL_ENDPOINTS } from './own-withdrawals/access.js';
import { budgetReadyNotice } from './budgets/ready-notice.js';
import { PORTAL_ROUTES, type PortalRouteDependencies } from './routes/portal-routes.js';
import { billRoutes } from './routes/bills.js';
import { vatSummaryRoutes } from './routes/vat-summary.js';
import { logoPrints, renderIssuedDocumentPdf } from './issuing/pdf/render.js';
import { DOCUMENT_SEND_POLICY } from './issuing/send.js';
import type { SmsTransport } from './sms/ports.js';
import { smsDlrRoutes } from './routes/sms-dlr.js';
import { statementRenderer } from './statements/pdf/render.js';
import { STATEMENT_LINK_CREATE_POLICY, STATEMENT_LINK_VIEW_IP_POLICY } from './statements/links.js';
import { statementRoutes } from './routes/statements.js';
import { customerReminderRoutes } from './routes/customer-reminders.js';
import { savedItemRoutes } from './routes/saved-items.js';
import { payMethodRoutes } from './routes/pay-methods.js';
import { REVIEW_ORGANIZATION_INDEPENDENT_ROUTES, reviewRoutes } from './routes/reviews.js';
import { loggedServerEvents, type ServerEvents } from './analytics/server-events.js';
import type { PasskeyServiceClient } from './identity/passkey-client.js';
import { REMINDER_DRAFT_POLICY } from './reminders/customer-reminder.js';
import { quoteLinkRoutes } from './routes/quote-links.js';
import { quotesRoutes } from './routes/quotes.js';
import { businessPaperRoutes } from './routes/business-papers.js';
import { businessSummaryRoutes } from './routes/business-summary.js';
import { makhzanDocumentTypes, type DocumentTypeLibrary } from './business-papers/type-library.js';
import { DocumentRequests } from './document-requests/service.js';
import type { MakhzanClient } from './makhzan/client.js';
import type { PaperCopies } from './makhzan/paper-copies.js';
import { DOCUMENT_REQUEST_ENDPOINTS, documentRequestRoutes } from './routes/document-requests.js';
import { DOCUMENT_REQUEST_BATCH_ENDPOINTS, documentRequestBatchRoutes } from './routes/document-request-batches.js';
import { BATCH_JOB, batchHandler } from './document-requests/batch-job.js';
import { makhzanPaperRoutes } from './routes/makhzan-papers.js';
import { MAKHZAN_WEBHOOK_POLICY, makhzanWebhookRoutes } from './routes/makhzan-webhook.js';
import { businessPaperLinkRoutes } from './routes/business-paper-links.js';
import { loggedBusinessPaperEvents, PAPER_LINK_VIEWS_PER_MINUTE } from './business-papers/papers.js';
import { loggedQuoteLinkEvents, QUOTE_LINK_POLICY } from './issuing/quote-accept.js';
import { signatureDetailsOf, type DocumentSigner } from './issuing/pdf/sign/index.js';
import { UNIFORM_FILE_HOUSE_PLACEHOLDER, type RegistryLookup, type TaxAuthorityDeps, type UniformFileHouse } from './jurisdictions/index.js';
import { businessLookupRoutes } from './routes/business-lookup.js';
import { recordsExportRoutes } from './routes/records-export.js';
import { listExportRoutes } from './routes/list-exports.js';
import { PERIOD_DOWNLOAD_ENDPOINTS, periodDownloadRoutes, type PeriodDownloadServices } from './routes/period-downloads.js';
import { PERIOD_DOWNLOAD_POLICY, PERIOD_PACK_CONCURRENCY_DEFAULT, PERIOD_PACK_MAX_RECEIPT_BYTES_DEFAULT, PERIOD_PACK_MAX_ROWS_DEFAULT, StreamSlots, UsedTickets, type DownloadLimits } from './period-pack/index.js';
import { RECEIPT_UPLOAD_POLICY, receiptRoutes } from './routes/receipts.js';
import { receiptReadingRoutes } from './routes/receipt-reading.js';
import { RECEIPT_READ_JOB_PATH } from './receipts/reading/cloud-tasks.js';
import { createStatementReader } from './bank-statements/job.js';
import { contactImportRoutes, contactImportSweepRoutes } from './routes/contact-imports.js';
import { createAgentReviewPush } from './bank-statements/agent-push.js';
import { bankStatementRoutes, STATEMENT_READ_JOB_PATH } from './routes/bank-statements.js';
import { createInvoiceReader, type InvoiceReader } from './income-invoices/reading/job.js';
import { INCOME_INVOICE_READ_JOB_PATH, incomeInvoiceRoutes } from './routes/income-invoices.js';
import { invoiceCopiesRoutes } from './routes/invoice-copies.js';
import { createArrivalNotice } from './income-invoices/arrival-notice.js';
import { invoiceCopiesUpkeep, type InvoiceCopiesDeps } from './email/inbound/invoice-copies.js';
import { needsReceiptRoutes } from './routes/needs-receipt.js';
import type { VatAtRiskRates } from './expenses/vat-at-risk-load.js';
import { incomeAmountRoutes } from './routes/income-amounts.js';
import { incomeWithoutDocumentRoutes } from './routes/income-without-document.js';
import { BOOKS_CHECK_ENDPOINTS, booksCheckRoutes } from './routes/books-check.js';
import { payrollGrantOf } from './payroll/access.js';
import { REVIEW_ENDPOINTS } from './routes/review.js';
import { REVIEW_ACTION_ENDPOINTS, reviewActionRoutes } from './routes/review-actions.js';
import { UNASSIGNED_ENDPOINTS, unassignedRoutes } from './routes/unassigned.js';
import { booksCheckJobRoutes } from './routes/books-check-job.js';
import { afterReceiptSettled, BOOKS_CHECK_JOB_PATH, runBatchJob, sweepBatches, type BooksCheckBatchDeps } from './books-check/batch.js';
import { InlineDispatcher, type ReadDispatcher } from './receipts/reading/dispatcher.js';
import type { ReadJobVerifier } from './receipts/reading/oidc.js';
import { createReceiptReader } from './receipts/reading/reader.js';
import { createReceiptThumbnailer } from './receipts/thumbnails/thumbnailer.js';
import type { RenderInWorker } from './receipts/thumbnails/sandbox.js';
import { createReceiptAiReader } from './receipts/ai/ai-reader.js';
import type { ReceiptAiModel } from './receipts/ai/model.js';
import type { ReceiptAiEvents } from './receipts/ai/telemetry.js';
import { loggedAiLimitEvents, type AiLimitEvents } from './receipts/ai/limit-reached.js';
import { loggedStatementAiEvents, type StatementAiEvents } from './bank-statements/ai-step.js';
import type { StatementAiModel } from './bank-statements/ai-model.js';
import { loggedCardTrialMailEvents, loggedTrialEvents, type CardTrialMailEvents, type TrialEvents } from './billing/trial-events.js';
import type { OcrClient } from './receipts/ocr-client.js';
import { retainerRoutes } from './routes/retainers.js';
import { vatRoutes } from './routes/vat.js';
import type { FxHistoryDeps } from './fx-history.js';
import { healthRoutes } from './routes/health.js';
import { importRoutes } from './routes/import.js';
import { integrationRoutes } from './routes/integration.js';
import { securityTxt, wellKnownRoutes, type AppAssociationConfig } from './routes/well-known.js';
import { CaptureSourceSchema, CONFLICT_REASONS, TermsStatusSchema, VALIDATION_REASONS, VatPeriodViewSchema } from './schemas.js';
import { DAYS_IN_PAST_LIMIT } from './agreements/compose.js';
import { isReviewerEmail, isReviewers, runMeasured, silenceThisCall } from './reviewers.js';

export interface AppDependencies {
  /** MUT-2243: the host names a deployed server answers to (besides run.app); unset = no Host check. */
  allowedHosts?: readonly string[];
  store: LedgerStore;
  logger: Logger;
  rateLimiter: RateLimiter;
  adminToken: string;
  keyEnvironment: ApiKeyEnvironment;
  /** MUT-2651: whether the operator needs `ownerEmail` for a new firm. Absent = required (`firmOwnerPolicy`). */
  requireFirmOwner?: boolean;
  version: string;
  /** Injectable clock so tests can control expiry and rate windows. */
  now?: () => Date;
  /** Attachment bytes store (M6); null or absent = attachments routes answer 503 ATTACHMENTS_NOT_CONFIGURED. */
  attachments?: AttachmentStorage | null;
  attachmentUrlTtlSeconds?: number;
  /** MUT-56: the malware scanner the sweep job calls. Null or absent = POST /jobs/v1/attachments/scan-sweep answers 503 and no file is ever CLEAN. */
  attachmentScanner?: MalwareScanner | null;
  /**
   * MUT-56: the malware scan (ATTACHMENT_SCAN). Off = files are served as before, `scanStatus` is never reported and the sweep job
   * answers 404. Absent = off, as the env default; a caller that wants the scan passes true (index.ts passes
   * the configured value).
   */
  attachmentScan?: boolean;
  /** MUT-56: how long one scan may take (SCAN_TIMEOUT_MS). */
  attachmentScanTimeoutMs?: number;
  /** argon2id hasher for user passwords (MUT-37). Defaults to the OWASP minimum profile; production passes the configured one. */
  passwordHasher?: PasswordHasher;
  /** MUT-324: the terms people accept. Defaults to CURRENT_TERMS; a test passes a later version to act out a release that bumps them. */
  terms?: CurrentTerms;
  /** Browser sessions (MUT-38). Production passes the configured pepper and limits; tests get a random pepper and the defaults. */
  sessions?: SessionSettings;
  /**
   * MUT-710 (ADR-274 D4): seals TOTP secrets and keys recovery codes. Production builds it from TWO_FACTOR_SEAL_KEY;
   * absent = derived from the session pepper (tests, local).
   */
  twoFactorKeys?: TwoFactorKeys;
  /** MUT-710 (D5): the per-person budget for emailed two-step codes (10 an hour). Absent = that default, in process. */
  twoFactorMailLimiter?: RateLimiter;
  /** MUT-1151 (ADR-420): failed sign-ins per 10 minutes that open an incident (per IP, site-wide); absent = ATTACK_POLICY. */
  attackThresholds?: { ipFailures?: number; siteFailures?: number; callbackFailures?: number };
  /** MUT-1151: the attack detector, built by the app when absent (index.ts passes it so the hourly prune reaches it). */
  securityAlerts?: SecurityAlerts;
  /** Sign-in lockout state (in process, one instance until TD-017). */
  signInThrottle?: SignInLockout;
  /** Per-IP sign-in attempt budget. */
  signInIpLimiter?: RateLimiter;
  /** MUT-115: the WebAuthn relying party (WEBAUTHN_RP_ID). Null or absent = no passkeys: every passkey route answers 404. */
  webauthn?: WebauthnConfig | null;
  /** MUT-115: told after a passkey is added. Absent = MUT-414's "a passkey was added" mail through `mailer`. */
  passkeyEvents?: PasskeyEvents;
  /** MUT-735 (ADR-281): the route statistics' in-memory aggregate (index.ts flushes it on SIGTERM). Absent = not metered. */
  routeMeter?: RouteMeter | null;
  /** Hosted-portal static build (MUT-45). Null or absent = API-only, today's behavior. */
  portal?: { distDir: string } | null;
  /** iOS/Android app-association files (MUT-111). Null or absent = neither well-known path exists. */
  appAssociation?: AppAssociationConfig | null;
  /** Reference exchange rates (MUT-228), cached per instance. Null or absent = GET /v1/fx-rates answers 503 FX_RATES_UNAVAILABLE. */
  fxRates?: CachedFxRates | null;
  /** MUT-642: the company/nonprofit registry lookup; absent in tests unless given (the route then answers 502 REGISTRY_UNAVAILABLE). */
  registry?: RegistryLookup | null;
  /** MUT-571/572: the Tax Authority's Open API client and token box; absent = no connection on this server (the routes answer 404). */
  taxAuthority?: Omit<TaxAuthorityDeps, 'store'> | null;
  /** MUT-711: where an allocation number is requested by hand; absent = DEFAULT_MANUAL_ALLOCATION_URL. */
  manualAllocationUrl?: string | null;
  businessLookupLimiter?: RateLimiter;
  /** Per-IP budget for the anonymous GET /v1/public/fx-rates (MUT-287). Defaults to PUBLIC_FX_POLICY. */
  publicFxIpLimiter?: RateLimiter;
  /** MUT-293 minimum app version gate. Null or absent = no platform gated (every floor/recommended undefined, check not disabled). */
  minimumBuild?: MinimumBuildConfig | null;
  /** MUT-551: MAINTENANCE_MODE. True = every phone request (X-App-Platform) answers 503 MAINTENANCE. Absent = off. */
  maintenance?: boolean;
  /**
   * MUT-360: Stripe, one gateway per budget (D7: the webhook answers fast, reconcile is patient). Null or absent = the
   * webhook and both reconcile routes answer 503 BILLING_NOT_CONFIGURED. MUT-362: `checkoutGateway` is the write door
   * for Settings › Billing; absent = GET /v1/billing says `configured: false` and its two POSTs answer 503.
   * MUT-333: `accountGateway` ends subscriptions when an account closes and deletes the Stripe customer when it is
   * purged; absent = a person with a Stripe customer can't close (503) and the purge skips them.
   */
  stripe?: { webhookGateway: StripeGateway; reconcileGateway: StripeGateway; checkoutGateway?: CheckoutGateway; accountGateway?: AccountStripeGateway; planGateway?: PlanGateway } | null;
  /** MUT-362: the consumer-country rules. Defaults to the shipped billing-countries.json. */
  billingCountries?: BillingCountries;
  /** MUT-2740 (ADR-809): the country taxes added to our own prices (BILLING_TAX_JURISDICTIONS). Absent = none. */
  billingTaxes?: BillingTaxes;
  /** MUT-525 (D12, R6): the launch offers. Defaults to the shipped offers.json; QA names its own coupon. */
  offers?: readonly OfferEntry[];
  /** MUT-362: per-person budget for billing session requests. Defaults to BILLING_SESSION_POLICY. */
  billingSessionLimiter?: RateLimiter;
  /** MUT-360 D2: the nightly Scheduler job's token. Null or absent = /jobs/* answers 503 JOBS_NOT_CONFIGURED. */
  jobToken?: string | null;
  /** MUT-1881: each partner app's service token for /partner/v1/* (MTHOOL_SERVICE_TOKEN). Absent = that app's calls answer 503. */
  partnerServiceTokens?: PartnerServiceTokens;
  /** BARMAJIYAT_REQUIRED: nobody uses the portal, a new enough phone or an agent without a linked Barmajiyat account. Absent = off. */
  barmajiyatDoor?: BarmajiyatDoor;
  /** Moves a just linked person's businesses to their Barmajiyat uid in the Team service. Null or absent = the reconciler does it alone. */
  moveOwnedTeams?: MoveOwnedTeams | null;
  /** MUT-2892: the Team service's accountant invitations, read with the person's own token. Absent = none is found. */
  teamAccountantInvites?: Pick<TeamClient, 'accountantInvitesOf'> | null;
  /** MUT-2554: registers a business an app just made in the Team service. Null or absent = the reconciler does it alone. */
  registerBusinessTeam?: RegisterBusinessTeam | null;
  /** Per-IP budget for the Stripe webhook. Defaults to STRIPE_WEBHOOK_POLICY. */
  stripeWebhookIpLimiter?: RateLimiter;
  /** MUT-255: per-person budget for starting receipts-library uploads. Defaults to RECEIPT_UPLOAD_POLICY. */
  receiptUploadLimiter?: RateLimiter;
  /** MUT-436 (review D3): MCP_INBOX_WRITES — agents may add to the inbox (off until the phone release decodes 'mcp'). */
  mcpInboxWrites?: boolean;
  /** MUT-2236: MCP_WRITES_PER_GRANT_PER_DAY, writes one grant may make in any 24 hours. Absent = the default cap. */
  mcpWriteCap?: number;
  /** MUT-2237: MCP_ALLOWED_ORIGINS, extra Origins a browser may call /mcp from. */
  mcpAllowedOrigins?: string[];
  /** MUT-2237: failed /mcp token lookups one address may make per minute. Absent = BAD_TOKEN_LOOKUPS_PER_MINUTE. */
  mcpBadTokenLimit?: number;
  /** MUT-2233: failed /admin and /jobs token tries one address may make per minute. Absent = BAD_ADMIN_TOKENS_PER_MINUTE. */
  adminBadTokenLimit?: number;
  /** MUT-1157: the website's origin (https://<apex>), for the public help URL `how_to` returns. Unset = no public URL. */
  websiteOrigin?: string;
  /**
   * MUT-389 (RECEIPTS_LIBRARY): mounts the receipts library and makes deleting an expense keep its READY receipts To
   * review. Absent or false = no /v1/receipts* routes, and a deleted expense takes its receipts with it (pre-MUT-255).
   */
  receiptsLibrary?: boolean;
  /**
   * MUT-361 (ADR-181): enforce the lapse gate (billing/gate.ts) on session requests. Production passes BILLING_GATE (on
   * by default). Absent = off, so a suite that signs in people with no billing coverage tests what it means to test;
   * the gate's own suites turn it on.
   */
  billingGate?: boolean;
  /**
   * MUT-710 (ADR-274 D10): enforce the issuing gate (TWO_FACTOR_SETUP_REQUIRED). Production passes
   * TWO_FACTOR_ISSUING_GATE_ENABLED (off by default). Absent = off; issuingHarness and the gate's own suites turn it on.
   */
  twoFactorIssuingGate?: boolean;
  /**
   * MUT-736 (ADR-282): every business profile issues, with no operator grant. Production passes INVOICING_FOR_ALL (off by
   * default). Absent = off: the operator's `invoicing` grant decides, as before.
   */
  invoicingForAll?: boolean;
  /** MUT-1158 (AGENT_ACCESS_FOR_ALL): everyone may connect their own AI, with a switch of their own. Absent = off: the operator's `agent_access` grant decides. */
  agentAccessForAll?: boolean;
  /** MUT-725 (ADR-513): issuing on Malafat firms (MALAFAT_FIRM_ISSUING). Absent = off: 404 on every firm Malafat syncs, as before. */
  malafatFirmIssuing?: boolean;
  /** MUT-2856 (ADR-841, MALAFAT_MONEY_RIGHTS): an owner gives each person of a Malafat firm See, Record or Manage. Needs `teamRoster`. Absent = off. */
  malafatMoneyRights?: boolean;
  /** MUT-740 (ADR-287): the countries whose invoicing rules are live (INVOICING_JURISDICTIONS). Absent = Israel only. */
  invoicingJurisdictions?: readonly string[];
  /** MUT-736: overrides whether a paid plan can be bought here (PLAN_LIMIT's `canUpgrade`). Absent = Checkout is configured. */
  planCheckout?: boolean;
  /** MUT-1013 (epic MUT-1006, RECEIPT_AI): AI receipt reading runs here. Absent = off. */
  receiptAi?: boolean;
  /**
   * MUT-1013: the AI reader's door (MUT-1009) for the opt-in's backfill and `readFirst`. Absent = the AI reader's own
   * when `receiptAi`, `receiptAiModel` and `receiptReading` are all set; a test may stand in its own.
   */
  receiptAiRequester?: ReceiptAiRequester | null;
  /**
   * MUT-1009: the AI fallback's model (Claude on Anthropic's API or Vertex AI, MUT-1319; or QA's fake under RECEIPT_AI_FAKE). With `receiptAi` and
   * `receiptReading`, the read job's AI phase runs. Absent or null = no AI read.
   */
  receiptAiModel?: ReceiptAiModel | null;
  /** MUT-1009: where `receipt_ai_read` goes. Absent = a structured log line (the API has no PostHog client). */
  receiptAiEvents?: ReceiptAiEvents;
  /** MUT-1647: where `ai_read_limit_reached` goes (once per payer per window). Absent = a structured log line; PostHog in a production API (index.ts). */
  aiLimitEvents?: AiLimitEvents;
  /** MUT-1721: where `trial_started` goes. Absent = a structured log line. */
  trialEvents?: TrialEvents;
  /** MUT-1356: `card_trial_mail_sent`; PostHog in a production API (index.ts), a log line otherwise. */
  cardTrialMailEvents?: CardTrialMailEvents;
  /** MUT-702 Part B (ADR-288): PLAN_CHECKOUT, Solo, Business and Firm on sale through Checkout. Absent = off. */
  planSales?: boolean;
  /** ADR-811 (PAYMENTS_OPEN): whether anyone can pay. Absent = closed: nothing sells and no mail invites to buy. */
  paymentsOpen?: boolean;
  /** MUT-474: a dev server's owned-profile cap (QA_MAX_OWNED_PROFILES, refused in production). Absent = the product limit. */
  maxOwnedProfiles?: number | undefined;
  /** MUT-1104 (ADR-388): the pilot-end mail run's mail cap, budget and headroom (MAIL_DAILY_CAP, MAIL_SECURITY_RESERVE, PILOT_END_MAIL_*). Absent = the defaults (cap 500, reserve 50, budget 30, headroom 20). */
  pilotEndMail?: { mailCap: { daily: number; securityReserve: number }; budget: number; headroom: number };
  /** MUT-419 (R11): production refuses a real operator trial-mail run whose links would be loopback. Absent = allowed. */
  trialMail?: { refuseLoopbackLinks: boolean };
  /** MUT-535 (D12): sends per monthly summary run (MONTHLY_SUMMARY_DAILY_SENDS). Absent = the default, 40. */
  monthlySummaryDailySends?: number;
  /** MUT-533 (D3): BILLING_RETRY_WINDOW_DAYS, the Smart Retries window the failed-card reminder is timed in. Default 14. */
  retryWindowDays?: number;
  /**
   * MUT-641 (ADR-265): signs every issued-document PDF that leaves (documentSignerFrom(config)). Absent or null = no
   * signer: the PDF routes answer 503 SIGNING_NOT_CONFIGURED; the draft preview, never signed, still prints.
   */
  documentSigner?: DocumentSigner | null;
  /** MUT-1614 (DOCUMENT_LOOK_V2): issued-document PDFs print in the second look. Absent = the first look. */
  documentLookV2?: boolean;
  /** MUT-2298 (PAGE_LAYOUT, ADR-700): the page layout is editable and `page_layout` is in /v1/me; only with documentLookV2. Absent = off. */
  pageLayout?: boolean;
  /** MUT-569: the uniform file's software fields; absent = the placeholders (zeros, "MTB3A"). */
  uniformFileSoftware?: UniformFileHouse | null;
  /** MUT-667 (ADR-544): the Bank of Israel rates endpoint (BOI_RATES_URL). Absent = the stored rates only (tests). */
  representativeRates?: { url: string; timeoutMs: number } | null;
  /** MUT-148 (ADR-091): where 5xx and unknown errors are reported. Absent = nowhere; /health says "off". */
  reporter?: ErrorReporter;
  /** MUT-359: the mailer (password notices; MUT-366's links). Absent = no mailer: every send answers `disabled`. */
  mailer?: Mailer;
  /**
   * MUT-359 (D20): the Resend webhook's signing secret and the domain our mail is sent from (events from any other
   * domain are ignored). Null or absent = POST /v1/email/resend/webhook answers 503 MAILER_NOT_CONFIGURED.
   */
  emailWebhook?: { secret: string; fromDomain: string } | null;
  /** Per-IP budget for failed Resend webhook signatures. Defaults to EMAIL_WEBHOOK_POLICY. */
  emailWebhookIpLimiter?: RateLimiter;
  /** MUT-359 (D11): the memory mailer's outbox, served at GET /admin/v1/dev-outbox. Only ever set for MAILER=memory outside production. */
  devOutbox?: MemoryMailTransport | null;
  /** MUT-396: the local-disk storage behind ATTACHMENTS_DRIVER=local, whose signed URLs /dev/attachments serves. Never set in production or staging. */
  localAttachments?: LocalAttachmentStorage | null;
  /**
   * MUT-366 (ADR-159): signup and recovery. Absent = signup closed (404), Turnstile's always-pass test secret, the
   * production budgets and floors; index.ts passes the configured switch, verifier and floors.
   */
  selfService?: SelfServiceOptions;
  /**
   * MUT-367 (ADR-159 §7a): the operator digest (OPERATOR_ALERT_EMAIL) and the address a declined person may write to
   * (MAIL_REPLY_TO). Absent = no digest, and a placeholder support address (tests).
   */
  signupReview?: { digest: ReviewDigest; supportAddress: string };
  /** MUT-469: the welcome mail (WELCOME_MAIL) and the store listings its badges link to. Absent = off. */
  welcomeMail?: { enabled: boolean; stores: WelcomeStores };
  /**
   * MUT-434 (ADR-197): the OAuth server for MCP agents. Needs `sessions.portalOrigin` too (the issuer). Null or absent =
   * the /oauth endpoints, the OAuth discovery documents, /mcp and /v1/oauth/* answer 503 OAUTH_NOT_CONFIGURED.
   * `fetchMetadata` and the limiters are injected by tests; production uses the guarded CIMD fetch and OAUTH_POLICY.
   */
  oauth?: {
    deriveKey: string;
    fetchMetadata?: (url: string) => Promise<CimdFetchResult>;
    limiters?: OAuthLimiters;
    agentLimiter?: RateLimiter;
    agentPersonLimiter?: RateLimiter;
    /** MUT-593: a confidential client's keys (tests); default fetches its JWKS URL. */
    keysFor?: (client: OAuthClientRecord) => JWTVerifyGetKey;
  } | null;
  /**
   * MUT-441 (SERVER_OCR): the server reads receipts, on the OCR service through `ocr`, scheduled by `dispatcher`
   * (Cloud Tasks; an InlineDispatcher is bound to the reader here). Needs `attachments`. Null or absent = no receipt is
   * read, and the read job answers `off`.
   */
  receiptReading?: { ocr: OcrClient; dispatcher: ReadDispatcher } | null;
  /** MUT-441 (R8): checks the read job's Google OIDC token. Null or absent = POST /jobs/v1/receipts/read answers 503. */
  /**
   * MUT-1332 (ADR-462, RECEIPT_THUMBNAILS): receipt thumbnails, phase `thumb` of the read job, scheduled by `dispatcher`
   * (an InlineDispatcher is bound here). Needs `attachments`; made only while `attachmentScan` is on. Null or absent =
   * none made (existing ones are still served). `render` is index.ts's worker-thread sandbox (a fake in tests).
   */
  receiptThumbnails?: { dispatcher: ReadDispatcher; render: RenderInWorker } | null;
  receiptReadVerifier?: ReadJobVerifier | null;
  /**
   * MUT-791 (BANK_STATEMENTS): statements read on the receipts' OCR service (`receiptReading.ocr`), scheduled by their own
   * `dispatcher` (an InlineDispatcher is bound to the reader here). Needs `receiptReading` and `attachments`. Null or
   * absent = the /v1/bank-statements routes are not mounted. The job checks the same OIDC token as the receipt read's.
   */
  bankStatements?: { dispatcher: ReadDispatcher } | null;
  /**
   * MUT-1361 (STATEMENT_AI, ADR-536): the statement read's AI step. Runs only with `receiptAi` on too (the receipts'
   * opt-in, plan and cap gate it). Absent or null = rules only. `events`: where `statement_ai_read` goes (absent = a log line).
   */
  statementAi?: { model: StatementAiModel; events?: StatementAiEvents } | null;
  /**
   * MUT-507 (INVOICE_INBOX, ADR-448): the invoice inbox, read on the receipts' OCR service (`receiptReading.ocr`) and
   * scheduled by its own `dispatcher` (an InlineDispatcher is bound to the reader here). Needs `receiptReading` and
   * `attachments`. Null or absent = the /v1/income-invoices routes are not mounted. The job checks the receipt read's OIDC token.
   * MUT-1294 (ADR-448 decision 29): `forAll` (INVOICE_INBOX_FOR_ALL) opens it to everyone; otherwise (absent or false)
   * only to people holding the operator's `invoice_inbox` grant.
   */
  invoiceInbox?: { dispatcher: ReadDispatcher; forAll?: boolean } | null;
  /**
   * MUT-1297 (INVOICE_COPIES, ADR-458): invoice copies by email, beside the inbox (needs `invoiceInbox`). Absent or false:
   * the /v1/invoice-copies routes are not mounted, `invoice_copies` is never in /v1/me, and the webhook refuses every
   * copies address (410, the Worker's SMTP refusal).
   */
  invoiceCopies?: boolean;
  /**
   * MUT-559 (ACCOUNTANT_ACCESS, ADR-245): accountant grants. Absent or false = every accountant route answers 404,
   * /v1/me has no `clients`, and selectProfile never reads a grant (the server deploys dark).
   */
  accountantAccess?: boolean;
  /**
   * MUT-1098 (OWNER_INVITES, ADR-387): co-owner invites. Absent or false = every owner-invite route answers 404 and the
   * profile responses carry `ownerInvites: null` (the server deploys dark).
   */
  ownerInvites?: boolean;
  /** MUT-1098: owner invites per main owner per hour. Defaults to OWNER_INVITE_POLICY. */
  ownerInviteLimiter?: RateLimiter;
  /**
   * MUT-764 (ACCOUNTANT_PROVISIONING): an approved accountant creates a customer's account. Absent or false =
   * POST /v1/accountant/customers answers 404 (the server deploys dark).
   */
  accountantProvisioning?: boolean;
  /**
   * MUT-1352 (ACCOUNTANT_TRIALS, ADR-469): an approved accountant gives the customer a trial at set-up. Absent or null =
   * off: a set-up with `trial` is refused (422 TRIALS_OFF) and the desk list's `trialPolicy` is null.
   */
  accountantTrials?: AccountantTrialConfig | null;
  /** MUT-780 (ADR-350): the phone push path. Absent = push is dark: the register routes answer 404 and nothing is sent. */
  push?: PushService;
  /** MUT-782 (VAT_PERIOD_REMINDERS): VAT period reminders and "all receipts sent". Absent or false = every route and the daily job answer 404. */
  vatPeriodReminders?: boolean;
  /** MUT-1323 (VAT_DETAILED_REPORT): the detailed VAT report (PCN874) as a period download. Absent or false = never offered, the type refused. */
  vatDetailedReport?: boolean;
  /** MUT-980/981 (ACCOUNTANT_MESSAGES): accountant message templates, preview, sending, the client's messages and the dispatch job. Absent or false = every route answers 404. */
  accountantMessages?: boolean;
  /**
   * MUT-1547 (ACCOUNTANT_OFFICE, ADR-512): an accountant's client records and numbering ranges are read and matched by
   * their office (their Business profile). Off or absent = by the accountant, exactly as before; both keys are written.
   */
  accountantOffice?: boolean;
  /**
   * MUT-1725 (ACCOUNTANT_WRITE, ADR-512 d5): an office whose grant can write (`accountant_grants.canWrite`) records and
   * amends in the client's books through the profile routes. Off or absent = an accountant only reads, exactly as before.
   */
  accountantWrite?: boolean;
  /** MUT-2001 (ACCOUNTANT_REQUESTS, ADR-626): accountant client requests and the desk's Invites list. Absent = off. */
  accountantRequests?: boolean;
  /** MUT-2001: an accepted request's note opens the pair's conversation (with the conversations on). Default on. */
  accountantRequestNoteToThread?: boolean;
  /**
   * MUT-992 (PAYROLL, ADR-395, ADR-396): employees and their documents. Absent = off: every payroll route answers 404
   * before authentication and /v1/me never names `payroll` (the server deploys dark). `vault` seals ID numbers
   * (PAYROLL_PII_KEY, else derived from the session pepper outside production and staging).
   */
  payroll?: {
    vault: IdNumberVault;
    /** MUT-1901 (FORM_101, epic MUT-1884): electronic Form 101 under payroll. Off: /v1/me never names `form_101`. */
    form101?: boolean;
    /** MUT-1902: seals Form 101's personal fields and the invitation's contact (PAYROLL_PII_KEY; else from the pepper). */
    form101Sealer?: Form101Sealer;
    /** MUT-1903: how the employer signs (FORM_101_SIGNER) and the CAs an uploaded signature must chain to. Absent: upload, no anchors. */
    form101Signing?: { kind: Form101SignerKind; trustAnchors: Uint8Array[]; retryDelaysMs?: number[] };
  } | null;
  /**
   * MUT-2431 (PAYROLL_HOURS, ADR-780): months of hours an HR app files to the accountant's office. Absent, or without
   * `payroll` = off: its routes answer 404 before any credential is read, and nothing is compared or told. `sealer` holds
   * PAYROLL_PII_KEY (else derived from the pepper outside production and staging).
   */
  payrollHours?: { sealer: HoursSealer } | null;
  /** MUT-1902: the employee's one-time codes by SMS (the MUT-1436 transport); null = codes by e-mail only. */
  form101Sms?: { transport: SmsTransport; senderId: string } | null;
  /** MUT-1902: the employee's Form 101 events (server-side; PostHog behind the telemetry gate in index.ts, else logged). */
  form101Events?: Form101Events;
  /** MUT-2006: the API's own events (`serverEvents` in docs/analytics/events.json), logged unless a sink is given. */
  serverEvents?: ServerEvents;
  /** MUT-2006: drafts per person per hour (REMINDER_DRAFT_POLICY). */
  customerReminderDraftLimiter?: RateLimiter;
  /** MUT-2333: case files per person per hour (CASE_FILE_POLICY); tests pass their own. */
  caseFileLimiter?: RateLimiter;
  /** MUT-2333: TESTS ONLY: smaller case-file limits (production: CASE_FILE_LIMITS). */
  caseFileLimits?: { maxFiles: number; maxBytes: number };
  form101IpLimiter?: RateLimiter;
  form101InvitationLimiter?: RateLimiter;
  /**
   * MUT-1406 (CLIENT_IDENTITY, epic MUT-1400, ADR-474): a business profile's tax identity. Absent = off: its routes and
   * the ID backfill job answer 404 before authentication, /v1/me carries no `taxIdentityState` and no `client_identity`
   * feature, and POST /v1/profiles ignores `taxIdentity`. `vault` seals ID numbers (PROFILE_PII_KEY, else derived from
   * the session pepper outside production and staging). Issuer saves keep the identity in step either way.
   */
  clientIdentity?: { vault: SealedIdVault } | null;
  /** MUT-1726: where `client_customer_linked` goes (a log line by default; tests listen). */
  clientLinkEvents?: ClientLinkEvents;
  /** MUT-1727 (CLIENT_FEES, needs ACCOUNTANT_OFFICE): an office bills its clients' fees and services on its own books. Off: every client-fee route 404. */
  clientFees?: boolean;
  /** MUT-1727: the client-fee events (tests pass a recorder). */
  clientFeeEvents?: ClientFeeEvents;
  /**
   * MUT-1060 (BOOKS_CHECK, epic MUT-1055, ADR-432): the books check. Absent = off: its routes answer 404, /v1/me has no
   * `booksCheck` and receipts carry no `checks`. `fx` is the historical-rate provider (FX_RATES_URL); null = no FX matches.
   */
  booksCheck?: {
    fx: { url: string; timeoutMs: number } | null;
    /** MUT-1422 (BOOKS_CHECK_PAID_WITH_SINCE): R10's start day; absent or null = R10 is off. */
    paidWithSince?: string | null;
    /** MUT-1061: asks for a batch's books-check job (Cloud Tasks on the read queue); absent = an inline dispatcher. */
    dispatcher?: ReadDispatcher | null;
  } | null;
  /** MUT-993: upload-link requests per client address per hour. Defaults to UPLOAD_LINK_POLICY.perIpPerHour. */
  uploadLinkIpLimiter?: RateLimiter;
  /** MUT-993: upload-link requests per link per hour. Defaults to UPLOAD_LINK_POLICY.perLinkPerHour. */
  uploadLinkLimiter?: RateLimiter;
  /** MUT-603: the operator's reminder settings (REMINDERS_ENABLED, REMINDER_DEFAULT_SLOT, REMINDER_CAP_PER_*). Absent = off, morning, 1/day, 2/week. */
  reminders?: ReminderServerSettings;
  /**
   * MUT-1224 (MOMENTS_*, epic MUT-1222): the moments engine and its budget. Absent = engine off with Basel's budget: the
   * arbiter answers what the old rules would, the ledger is still written, /v1/me names no `moments`.
   */
  moments?: MomentsServerSettings;
  /** MUT-1233 (PRODUCT_NEWS_MAIL, PRODUCT_NEWS_HEBREW): the monthly product-news email. Absent = off: Send sends nothing. */
  productNews?: { enabled: boolean; hebrew: boolean };
  /** MUT-2052 (MAIL_LINK_TRACKING, ADR-745): campaign mail carries tagged links and is measured. Absent = off: plain links, nothing recorded. */
  mailLinkTracking?: boolean;
  /** MUT-2053 (WEEKLY_GUIDE_MAIL, ADR-745): the Sunday guide mail and its switch in mail-prefs. Absent = off: nobody is mailed, `weeklyGuide` is null. */
  weeklyGuideMail?: boolean;
  /** MUT-2052: recorded link opens per client address per minute. Defaults to MAIL_LINKS_PER_MINUTE. */
  mailLinkLimiter?: RateLimiter;
  /** MUT-1240 (SUPPORT_DESK_ENABLED, ADR-470): the support desk's person-facing routes. Absent = off (404); the operator's desk is always on. */
  supportDesk?: boolean;
  /**
   * MUT-1456 (PROJECTS_V2, ADR-475): projects replace matters for the clients: `projects_v2` in /v1/me features.
   * Absent = off. The group routes (events, MUT-2470) answer either way.
   */
  projectsV2?: boolean;
  /** MUT-1563 (DOCUMENT_INQUIRIES, ADR-747): the accountant's questions about a record; needs accountant messages. Absent = off (404). */
  documentInquiries?: boolean;
  /** MUT-1589 (DOCUMENT_ACTIONS): `document_actions` in /v1/me features. Absent = off. */
  documentActions?: boolean;
  /** MUT-1435 (DOCUMENT_SEND): sending an issued document by email, and `document_send` in /v1/me features. Absent = off. */
  documentSend?: boolean;
  /** MUT-1436 (DOCUMENT_SMS): the SMS channel of that send: the transport, the sender id. Null or absent = no SMS (the channel answers 404). */
  documentSms?: { transport: SmsTransport; senderId: string } | null;
  /** MUT-1436: the provider's delivery-receipt secret. Null or absent = POST /v1/sms/dlr answers 503. */
  smsDlr?: { secret: string } | null;
  /** MUT-1435: the budget of document sends per profile (tests); default 60 an hour. */
  documentSendLimiter?: RateLimiter;
  /** MUT-2242: the day's caps per person and per account (tests inject small ones). */
  documentSendDailyPersonLimiter?: RateLimiter;
  documentSendDailyAccountLimiter?: RateLimiter;
  /** MUT-1489 (REVIEW_INBOX): `/v1/review*` and `review_inbox` in /v1/me features. Absent = off: the routes answer 404 before auth. */
  reviewInbox?: boolean;
  /** MUT-1391 (AGENT_REVIEWS): an agent's lines wait in To review as one group. Absent = off; no effect where statements are not read. */
  agentReviews?: boolean;
  /**
   * MUT-1606 (BUSINESS_DETAILS, ADR-488): the business's printed receiving account and "customers pay by transfer":
   * `business_details` in /v1/me features. Absent = off: the new fields are refused (422 FEATURE_OFF) and never returned.
   */
  businessDetails?: boolean;
  /**
   * MUT-1853 (TAX_DETAILS_REQUIRED, ADR-541): tax details are required: `tax_details_required` in /v1/me features, the
   * business customer's number for tax documents, the business profile's tax identity before issuing, the bookkeeper's
   * reminder to the owners. Absent = off: nothing changes.
   */
  taxDetailsRequired?: boolean;
  /** MUT-1988 (SECTION_TOOLS, ADR-562): `section_tools` in /v1/me features. Absent = off. */
  sectionTools?: boolean;
  /** MUT-2035 (BUSINESS_TERMS, epic MUT-2025, ADR-567): `business_terms` in /v1/me features. Absent = off. */
  businessTerms?: boolean;
  /** MUT-2305 (CUSTOMER_FIRST_STRICT, ADR-712): the S4 refusal of a receipt with no customer and no Skip. Absent = off. */
  customerFirstStrict?: boolean;
  /** MUT-1322 (WITHHOLDING_TAX, ADR-710): `withholding_tax` in /v1/me features; `withholding` input answers 422 while off. Absent = off. */
  withholdingTax?: boolean;
  /** BAR-69 (TEAM_PROFILE_LIST): /v1/me's profile list merged with the Team service; null/absent = off. */
  teamProfiles?: TeamProfilesView | null;
  /** BAR-131 (TEAM_PROFILE_LIST): makes the record of a business the person owns that started in another app, as they open MTB3A; null/absent = off. */
  addOwnedTeamBusinesses?: AddOwnedTeamBusinesses | null;
  /** BAR-131: the Team service, for an app's sign-up that names the organization; null/absent = such a call is 503. */
  teamOrganizations?: (Pick<TeamClient, 'organization' | 'connectSelf'> & TeamDetailsClient) | null;
  /** MUT-1893 (TEAM_ACCESS): refuses a person the team removed from a TEAM business; null/absent = MTB3A's memberships alone. */
  teamAccess?: TeamAccessGate | null;
  /** MUT-1893 (TEAM_ACCESS): who is on a business's Barmajiyat team, for its owner to give a role; null/absent = invitations only. */
  teamRoster?: TeamRoster | null;
  /** BAR-85 (TEAM_CONFIRM): team changes confirmed on the Barmajiyat page; null/absent = /v1/team/* answers 404. */
  teamConfirm?: TeamConfirm | null;
  /** MUT-2043 (BUSINESS_HOME, epic MUT-2041, ADR-630): `business_home` in /v1/me features and the Home payload route. Absent = off. */
  businessHome?: boolean;
  /** MUT-2151 (ISSUE_FIRST, epic MUT-2132, ADR-637): `issue_first` in /v1/me features. Absent = off. */
  issueFirst?: boolean;
  /**
   * MUT-1962 (ONE_BUSINESS_IDENTITY, ADR-554): Business details own the legal name, type, printed number and address;
   * the issuer details hold the server's copy. Absent = off. Inert without `clientIdentity`.
   */
  oneBusinessIdentity?: boolean;
  /** MUT-2505 / MUT-2506 (BUSINESS_SETUP): the setup routes. Null or absent = off. */
  businessSetup?: BusinessSetupDeps | null;
  /**
   * MUT-1443 (CHEQUES, ADR-493): cheques received and paid with. Absent = off: `/v1/cheques*` and `/v1/cheque-bundles`
   * answer 404 before authentication, the `cheque` field is refused (422 FEATURE_OFF), /v1/me never names `cheques`.
   */
  cheques?: boolean;
  /** MUT-1483 (AC 2): the direction thresholds of an emailed cheque. Absent = the defaults (direction.ts). */
  chequeDirectionThresholds?: DirectionThresholds;
  /**
   * MUT-1800 (SUPPLIER_CREDITS, ADR-529): supplier credits set against bills and expenses. Absent = off:
   * `/v1/supplier-credits*` answer 404 before authentication, /v1/me never names `supplier_credits`.
   */
  supplierCredits?: boolean;
  /** MUT-1164 (ACCOUNTING_EXPORT): the accounting-software export's card map. Absent = off: `/v1/profiles/{profileId}/accounting-export/*` answer 404 before authentication. */
  accountingExport?: boolean;
  /** MUT-1280 (GENERAL_LEDGER): the general ledger. Absent = off: `/v1/ledger/*` and `/v1/clients/{profileId}/ledger/*` answer 404 before authentication. */
  generalLedger?: GeneralLedgerOptions | undefined;
  /** MUT-2407: the provider of past days' exchange rates (FX_RATES_URL), for the daily store and the ledger's replay. Absent = nothing is fetched. */
  fxHistory?: Pick<FxHistoryDeps, 'url' | 'timeoutMs' | 'fetch'>;
  /** MUT-1975 (QUOTES, ADR-627): quotes. Absent = off: issuing or converting one is 422 FEATURE_OFF, /v1/me never names `quotes`. */
  quotes?: boolean;
  /** MUT-2152 (DOCUMENT_FLOW, ADR-637): each document's next steps and chain. Absent = off: the fields are absent, /v1/me never names `document_flow`. */
  documentFlow?: boolean;
  /** MUT-2143 (DELIVERY_NOTES, ADR-639): the delivery note. Absent = off: issuing one is 422 FEATURE_OFF, /v1/me never names `delivery_notes`. */
  deliveryNotes?: boolean;
  /** MUT-2175 (LINKED_PAPERS, ADR-643): linked papers (`linked[]`, `papers[]`, the link routes). Absent = off: the fields are absent, the routes answer 404, /v1/me never names `linked_papers`. */
  linkedPapers?: boolean;
  /** MUT-2136 (CATEGORY_SETUP, ADR-648): `category_setup` in /v1/me features and the Get started `categories` step. Absent = off. */
  categorySetup?: boolean;
  /** MUT-2007 (SAVED_ITEMS): `saved_items` in /v1/me features and its routes. Absent = off. */
  savedItems?: boolean;
  /** MUT-1515 (BUDGET, ADR-743): a profile's budgets. */
  budget?: boolean;
  /** MUT-2540 (epic MUT-2445): the portal's new navigation, the sidebar and its places (PORTAL_NAV). */
  portalNav?: boolean;
  /** MUT-2510 (epic MUT-2509, ADR-759), PHONE_NAV: `phone_nav` in /v1/me features. Absent = off. */
  phoneNav?: boolean;
  /** MUT-2525 (epic MUT-2509, ADR-767), APPROVAL_NOTICES: tell approvers what waits and the sender the decision. Absent = off. */
  approvalNotices?: boolean;
  /** MUT-2687 (epic MUT-1840, ADR-801), CLIENT_ANSWERS: a client's owners see an accountant's document requests and answer them in MTB3A (the routes, push, bell, Home, Waiting for you). For the offices named, by organization id, or 'all' (MUT-1851). Absent or empty = off. */
  clientAnswers?: AnsweredOffices;
  /** MUT-2006 (CUSTOMER_REMINDERS): `customer_reminders` in /v1/me features and its routes. Absent = off. */
  customerReminders?: boolean;
  /** MUT-2012 (BUSINESS_PAPERS): standard business papers with expiry reminders and share links (the business paper routes, the daily sweep). Absent = off. */
  businessPapers?: boolean;
  /** MUT-2400: Makhzan's list of custom document types. Absent = no custom types are offered. */
  documentTypes?: DocumentTypeLibrary;
  /** MUT-2398 (ADR-774): Makhzan's API and the secret its webhooks are signed with (MAKHZAN_URL, MAKHZAN_SERVICE_KEY, MAKHZAN_WEBHOOK_SECRET). Absent: the document request routes answer 404 and the webhook 503. `papers`: MUT-2496's copies of business papers; absent, their job answers 404. */
  makhzan?: { client: MakhzanClient; webhookSecret: string; papers?: PaperCopies } | null;
  /** Per-IP budget for failed Makhzan webhook signatures. Defaults to MAKHZAN_WEBHOOK_POLICY. */
  makhzanWebhookIpLimiter?: RateLimiter;
  /** MUT-2010 (QUOTE_ACCEPT): a customer accepts a quote on its public link (the quote link routes, `acceptance` on quotes); needs QUOTES on. Absent = off. */
  quoteAccept?: boolean;
  /** MUT-2008 (REPEAT_DOCUMENTS): documents repeated on a schedule (the repeat routes, REPEAT items in To issue, fromRepeat on the issue). Absent = off. */
  repeatDocuments?: boolean;
  /** MUT-2009 (epic MUT-2005) (CONTACT_IMPORT): importing customers and suppliers from a CSV or Excel file: the /v1/contact-imports routes and `contact_import` in /v1/me features. Absent = off. */
  contactImport?: boolean;
  /** MUT-2211 (epic MUT-2005) (LIST_EXPORT): exporting a list as CSV or Excel: the /v1/list-exports routes and `list_export` in /v1/me features. Absent = off. */
  listExport?: boolean;
  /** MUT-2211 (tests only): a list export's row cap, default 20,000. */
  listExportMaxRows?: number;
  /** MUT-2017 (ISSUED_IQR, ADR-673): a newly issued document's PDF carries an iQR. Absent = off (dark for the MUT-2005 ship; the `issued_iqr` grant opens it per person). */
  issuedIqr?: boolean;
  /** MUT-2018 (IQR_READER, epic MUT-2005): read an iQR on received receipts for everyone. Absent = off; the `iqr_reader` grant opens it per profile owner. */
  iqrReader?: boolean;
  /** MUT-2274 (HOW_TO_PAY): ways to pay for everyone; off, only where the profile's owner holds the `how_to_pay` grant. Absent = off. */
  howToPay?: boolean;
  /** MUT-2257 (REVIEW_DESK): the accountant review desk for every reviewer; off, only with the person's `review_desk` grant. Absent = off. */
  reviewDesk?: boolean;
  /** MUT-2322 (COLLECTIONS): Collections' routes, Home's step card and the daily run. Absent = off. */
  collections?: boolean;
  /** MUT-2314 (ONE_PROFILE, epic MUT-2310, ADR-726): `one_profile` in /v1/me features. Absent = off. */
  oneProfile?: boolean;
  /** MUT-2449 (PERSONAL_YOU, epic MUT-2445, ADR-750): the built-in Personal is You: `personal_you` in /v1/me features, `you` beside it, and no new accountant access to it. Absent = off. */
  personalYou?: boolean;
  /** MUT-2456 (SAVINGS_GOALS, epic MUT-2446, ADR-750): `savings_goals` in /v1/me features and the goals' routes. Absent = off: 404. */
  savingsGoals?: boolean;
  /** MUT-2462 (YOUR_YEAR, epic MUT-2447, ADR-777): `your_year` in /v1/me features and the regular items' routes. Absent = off: 404. */
  yourYear?: boolean;
  /** MUT-2622 (MONEY_IN, ADR-796): personal money in: its fields, answers and `money_in` in /v1/me features. Absent = off. */
  moneyIn?: boolean;
  /** MUT-2452 (OWN_WITHDRAWALS, epic MUT-2445, ADR-750 d5): `own_withdrawals` in /v1/me features and Pay yourself's routes. Absent = off: 404. */
  ownWithdrawals?: boolean;
  /** MUT-1750 (PARTNER_APPS): apps that joined after Malafat and Mthool (Sondok) may be connected. Absent = off: 404 wherever one is named. */
  partnerApps?: boolean;
  /** MUT-1783 (PARTNER_WEBHOOKS): change notices to connected apps' registered addresses; `post` is a test's. Absent = off. */
  partnerWebhooks?: { on: boolean; post?: PostWebhook };
  /** MUT-1751 (ENTITLEMENTS_API): the suite's entitlements read. Absent = off: 404, and the partner read as before. */
  entitlementsApi?: boolean;
  /** MUT-1176 (ISSUING_DEVICES): partner apps' paired devices, and the web origins that may call their routes. Absent = off. */
  issuingDevices?: { on: boolean; origins?: readonly string[] };
  /** MUT-1662 (WRITE_OFF, ADR-537): Won't be paid. Absent = ON (the default); false: its routes answer 404 before authentication and /v1/me never names `write_off`. */
  writeOff?: boolean;
  /**
   * MUT-1795 (VAT_AT_RISK_ENABLED, ADR-635): the VAT at risk on Needs receipt (GET /v1/expenses/vat-at-risk) and Books
   * check R17. Absent = off: the route answers 404 FEATURE_OFF and R17 never runs.
   */
  vatAtRisk?: boolean;
  /**
   * MUT-1804 (BOOKS_RECONCILE_ENABLED, ADR-636): Books check R18–R21 (statements against expenses and cheques) and the
   * scoped run when an item is filed to To review. Absent = off; R13 (cheque with no photo) runs either way.
   */
  booksReconcile?: boolean;
  /** MUT-1481 (PAYMENT_LINES, ADR-534): several payment lines on one issued document. Absent = off: one line only, /v1/me never names `payment_lines`. */
  paymentLines?: boolean;
  /** MUT-1511: the desk's intake caps (SUPPORT_* in config.ts). Absent = limits.ts's defaults. */
  supportLimits?: Partial<SupportLimits>;
  /** MUT-1240: where the desk's product events go. Absent = a structured log line (the API has no PostHog client). */
  supportEvents?: SupportEvents;
  /** MUT-1374: the support desk's mail and push (tests pass a recorder). Absent = the real one over `mailer` and `push`, silent while the desk is off. */
  supportNotifier?: SupportNotifier;
  /** MUT-1244 (SUPPORT_AI_DRAFTS_ENABLED, ADR-471): the model behind support drafts. Absent = drafts off (404). */
  supportDraftModel?: SupportDraftModel;
  /** MUT-1244: one draft per operator and thread a minute (a test passes its own). */
  supportDraftLimiter?: RateLimiter;
  /** MUT-1244: the published guides drafts lean on (tests pass their own; default the generated copy). */
  supportGuides?: readonly SupportGuide[];
  /** MUT-1240: the signed-out Ask's limit per ip. Absent = 5 an hour. */
  supportPublicLimiter?: RateLimiter;
  /**
   * MUT-1002: how a person turns the daily check-in mail off (MUT-615's unsubscribe link and headers). Absent = the mail
   * channel is unavailable and the sweep sends push only (an opt-out mail never goes without its unsubscribe).
   */
  dailyCheckinUnsubscribe?: DailyCheckinUnsubscribe;
  /**
   * MUT-580 (PARTNER_PROGRAM, ADR-374): the accountant partner program. Absent = off: the partner and operator partner
   * routes answer 404, GET /v1/join answers {valid:false}, the sweep 404s and nothing is attributed (deploys dark).
   */
  partnerProgram?: PartnerProgramConfig;
  /**
   * MUT-1072 (EMAIL_RECEIPTS, EMAIL_RECEIPTS_ALL_PAID; epic MUT-1067): receipts by email. Absent = off: every
   * /v1/receipt-email route answers 404 (the server deploys dark).
   */
  emailReceipts?: EmailReceiptsConfig;
  /**
   * MUT-1073 (ADR-390): the intake for receipts@mtb3a.cloud. Absent = the webhook and its jobs answer 503 (and 404 while
   * EMAIL_RECEIPTS is off). `secret` is INBOUND_HMAC_SECRET (the Worker's); `verifier` the task's Google OIDC check
   * (defaults to receiptReadVerifier: the same queue service account).
   */
  inboundEmail?: {
    secret: string | null;
    dispatcher: InboundDispatcher | null;
    verifier?: ReadJobVerifier | null;
    /** MUT-1088: Gmail automatic forwards (EMAIL_RECEIPTS_AUTO_FORWARD). Default on; only behind EMAIL_RECEIPTS. */
    autoForward?: boolean;
    /** MUT-1088: the key Gmail's confirmation links are sealed with. Default: derived from the session pepper. */
    gmailConfirmationSecret?: string;
    /** Default: the system resolver with a 5 s deadline. Tests pin keys. */
    resolveTxt?: ResolveTxt;
    /** Production: dev-inbound is never mounted. */
    production: boolean;
    ipLimiter?: RateLimiter;
    /** Default `<PORTAL_ORIGIN>/plans`. */
    plansLink?: string;
    /** MUT-1088: the Gmail notice's button. Default `<PORTAL_ORIGIN>/expenses/receipts`. */
    receiptsLink?: string;
    /** Test seam for the body-only PDF. */
    renderBody?: (subject: string | null, text: string) => Promise<Uint8Array>;
  };
  /** MUT-1072: sender adds per account per hour. Defaults to SENDER_ADD_POLICY. */
  receiptSenderAddLimiter?: RateLimiter;
  /** MUT-1072: verification mails per address per day. Defaults to SENDER_VERIFY_MAIL_POLICY. */
  receiptSenderVerifyMailLimiter?: RateLimiter;
  /**
   * MUT-593 (MALAFAT_DELEGATION, ADR-254): Malafat acting as each person. Absent or false = delegated tokens are
   * refused, the token endpoint serves no confidential client, and Connected apps and the operator switch answer 404.
   */
  malafatDelegation?: boolean;
  /** MUT-718 (MALAFAT_REFUSE_KEY_MONEY_WRITES): refuse Malafat's key a money write on a firm with synced members. Absent or false = allowed. */
  refuseKeyMoneyWrites?: boolean;
  /** MUT-596 (OAUTH_CLIENT_LOCAL_HTTP): a confidential client may publish its keys over http on this machine (local QA). */
  oauthClientLocalHttp?: boolean;
  /** MUT-595 (MALAFAT_SIGN_IN): Sign in with Malafat; null or absent = its routes answer 404. */
  malafatSignIn?: MalafatSignInConfig | null;
  /** BAR-38 (ADR-541, ADR-711): the Barmajiyat Identity token verifier. Absent = Sign in with Barmajiyat is off (404). */
  identityVerifier?: IdentityVerifier | null;
  /** BAR-38: the email-code service client (EMAIL_CODE_URL and EMAIL_CODE_SECRET). Absent = the code door answers 404. */
  emailCode?: EmailCodeClient | null;
  /** BAR-77: the passkey service (count by uid, kill switch). Null or absent = the offer is hidden for linked accounts and the door stays on. */
  passkeyService?: PasskeyServiceClient | null;
  /** BAR-78: the MIRROR reconciler the 5-minute job runs. Null or absent = POST /jobs/v1/team-reconcile answers 404. */
  teamReconciler?: TeamReconciler | null;
  /** MUT-2571: Barmajiyat's billing engine (BILLING_ENGINE). Null or absent = /engine/v1/** and POST /jobs/v1/billing-engine answer 404. */
  billingEngine?: RunningBillingEngine | null;
  /** MUT-559: ACCOUNTANTS_PER_PROFILE_MAX. Default ACCOUNTANTS_PER_PROFILE_DEFAULT (5). */
  accountantsPerProfileMax?: number;
  /** MUT-559: invites per owner per hour. Defaults to ACCOUNTANT_INVITE_POLICY. */
  accountantInviteLimiter?: RateLimiter;
  /** MUT-306: firm invitations per owner per hour, and per firm per day. Default to FIRM_INVITE_POLICY. */
  firmInviteOwnerLimiter?: RateLimiter;
  firmInviteFirmLimiter?: RateLimiter;
  /** MUT-565 (ACCOUNTANT_PLAN, ADR-251): the client-books cap. Absent = off: no cap. */
  accountantPlan?: AccountantPlanConfig;
  /**
   * MUT-560 (SHARE_LINKS, ADR-247): one-time share links. Absent or false = every share-link route answers the uniform
   * 404 before authentication (the server deploys dark).
   */
  shareLinks?: boolean;
  /** MUT-560: SHARE_LINKS_PER_PROFILE_MAX. Default SHARE_LINKS_PER_PROFILE_DEFAULT (10). */
  shareLinksPerProfileMax?: number;
  /** MUT-560: creates per owner per hour. Defaults to SHARE_LINK_CREATE_POLICY. */
  shareLinkCreateLimiter?: RateLimiter;
  /** MUT-560: requests per viewer per minute on the view routes. Defaults to SHARE_LINK_VIEW_POLICY. */
  shareLinkViewLimiter?: RateLimiter;
  /** MUT-560 review: view requests per client address per minute. Defaults to SHARE_LINK_VIEW_IP_POLICY. */
  shareLinkViewIpLimiter?: RateLimiter;
  /** MUT-665: statement links created per owner per hour. Defaults to STATEMENT_LINK_CREATE_POLICY. */
  statementLinkCreateLimiter?: RateLimiter;
  /** MUT-665: public statement page requests per client address per minute. Defaults to STATEMENT_LINK_VIEW_IP_POLICY. */
  statementLinkViewIpLimiter?: RateLimiter;
  /** MUT-560 review: summaries per viewer per minute. Defaults to SHARE_LINK_SUMMARY_POLICY. */
  shareLinkSummaryLimiter?: RateLimiter;
  /**
   * MUT-1640 (DOCUMENTS_ZIP_JOB, ADR-742): a period's documents zip too large to stream is built by the background
   * queue. Absent or false = its two routes answer 404. Needs periodDownloads and attachments.
   */
  documentsZipJob?: boolean;
  /** MUT-2434 (DOCUMENTS_ZIP_DIRECT_MAX_SECONDS, local QA only): the stream-time estimate above which that zip goes to the queue. Absent = 600. */
  documentsZipDirectMaxSeconds?: number;
  /**
   * MUT-314 (PERIOD_DOWNLOADS, ADR-248): period downloads (the Excel report and the receipts zip). Absent or false =
   * every download route answers 404 before authentication (the server deploys dark). A link's also needs `shareLinks`.
   */
  periodDownloads?: boolean;
  /** MUT-314: PERIOD_PACK_MAX_ROWS and PERIOD_PACK_MAX_RECEIPT_BYTES. Defaults 20,000 rows and 500 MiB. */
  periodPackLimits?: DownloadLimits;
  /** MUT-314: PERIOD_PACK_CONCURRENCY, streams per instance. Default 3. */
  periodPackConcurrency?: number;
  /** MUT-314: download mints per person or viewer per hour. Defaults to PERIOD_DOWNLOAD_POLICY. */
  periodDownloadMintLimiter?: RateLimiter;
}

/**
 * Session routes that act on the person, not on an organization (no X-Mutaba3a-Profile). authenticate() selects a
 * profile for every other session route; exported so a test can walk the profile-scoped ones (MUT-559's matrix).
 */
export const SESSION_ORGANIZATION_INDEPENDENT_ROUTES: ReadonlySet<string> = new Set([BARMAJIYAT_LINK_ENDPOINT, BARMAJIYAT_CONFIRM_ENDPOINT, ...ORGANIZATION_INDEPENDENT_ROUTES, ...SEARCH_ORGANIZATION_INDEPENDENT_ROUTES, ...ME_ORGANIZATION_INDEPENDENT_ROUTES, ...SAVINGS_GOAL_ENDPOINTS, ...REGULAR_ITEM_ENDPOINTS, ...BILLING_DETAILS_ENDPOINTS, ...YEAR_OUTLOOK_ENDPOINTS, ...DEVICE_SESSION_ORGANIZATION_INDEPENDENT_ROUTES, ...INBOX_ORGANIZATION_INDEPENDENT_ROUTES, ...PROFILE_ORGANIZATION_INDEPENDENT_ROUTES, ...FX_ORGANIZATION_INDEPENDENT_ROUTES, ...ENTRIES_ORGANIZATION_INDEPENDENT_ROUTES, ...SUMMARY_ORGANIZATION_INDEPENDENT_ROUTES, ...BILLING_ORGANIZATION_INDEPENDENT_ROUTES, ...BILLING_PLAN_ORGANIZATION_INDEPENDENT_ROUTES, ...BILLING_GIFT_ROUTES, ...BILLING_STARTER_ORGANIZATION_INDEPENDENT_ROUTES, ...BILLING_BUSINESSES_ORGANIZATION_INDEPENDENT_ROUTES, ...PLANS_ORGANIZATION_INDEPENDENT_ROUTES, ...CLOSURE_ORGANIZATION_INDEPENDENT_ROUTES, ...PASSKEY_ORGANIZATION_INDEPENDENT_ROUTES, ...OAUTH_ORGANIZATION_INDEPENDENT_ROUTES, ...OPERATOR_ORGANIZATION_INDEPENDENT_ROUTES, ...OPERATOR_USAGE_ROUTES, ...OPERATOR_PILOT_ENDING_ROUTES, ...OPERATOR_ALLOCATION_ORPHANS_ROUTES, ...OPERATOR_SUPPORT_METRICS_ROUTES, ...OPERATOR_ACQUISITION_ROUTES, ...OPERATOR_PROVISIONING_ROUTES, ...OPERATOR_PARTNER_ROUTES, ...PARTNER_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTANT_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTANT_REQUEST_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTANT_CUSTOMER_ORGANIZATION_INDEPENDENT_ROUTES, ...VAT_PERIOD_ORGANIZATION_INDEPENDENT_ROUTES, ...CLIENT_ALLOCATION_HOLD_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTANT_MESSAGE_ORGANIZATION_INDEPENDENT_ROUTES, ...PAYROLL_ORGANIZATION_INDEPENDENT_ROUTES, ...FORM_101_EMPLOYER_ENDPOINTS, ...TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES, ...CLIENT_RECORD_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTANT_OFFICE_ORGANIZATION_INDEPENDENT_ROUTES, ...CLIENT_FEE_ROUTES, ...DOCUMENT_REQUEST_ENDPOINTS, ...DOCUMENT_REQUEST_BATCH_ENDPOINTS, ...CLIENT_TAX_IDENTITY_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTING_EXPORT_ORGANIZATION_INDEPENDENT_ROUTES, ...DEVICE_OWNER_ROUTES, ...GENERAL_LEDGER_ORGANIZATION_INDEPENDENT_ROUTES, ...ACCOUNTANT_MESSAGE_SEND_ORGANIZATION_INDEPENDENT_ROUTES, ...REPORTING_RHYTHM_ORGANIZATION_INDEPENDENT_ROUTES, ...PERIOD_STATUS_ORGANIZATION_INDEPENDENT_ROUTES, ...PROFILE_HOME_ORGANIZATION_INDEPENDENT_ROUTES, ...NOTIFICATION_ORGANIZATION_INDEPENDENT_ROUTES, ...PROMPT_ORGANIZATION_INDEPENDENT_ROUTES, ...MARKETING_ASK_ORGANIZATION_INDEPENDENT_ROUTES, ...ME_REMINDERS_ORGANIZATION_INDEPENDENT_ROUTES, ...ME_DAILY_CHECKIN_ORGANIZATION_INDEPENDENT_ROUTES, ...SHARE_LINK_ORGANIZATION_INDEPENDENT_ROUTES, ...CONNECTED_APPS_ORGANIZATION_INDEPENDENT_ROUTES, ...BUSINESS_APPS_ORGANIZATION_INDEPENDENT_ROUTES, ...MONTHLY_SUMMARY_ORGANIZATION_INDEPENDENT_ROUTES, ...GET_STARTED_ORGANIZATION_INDEPENDENT_ROUTES, ...RECEIPT_AI_ORGANIZATION_INDEPENDENT_ROUTES, ...TWO_FACTOR_ORGANIZATION_INDEPENDENT_ROUTES, ...PUSH_DEVICE_ORGANIZATION_INDEPENDENT_ROUTES, ...CONSENT_ORGANIZATION_INDEPENDENT_ROUTES, ...OPERATOR_CONSENT_ROUTES, ...MOMENT_ORGANIZATION_INDEPENDENT_ROUTES, ...OPERATOR_MOMENT_ROUTES, ...OPERATOR_PRODUCT_NEWS_ROUTES, ...OPERATOR_MAIL_ROUTES, ...SUPPORT_ORGANIZATION_INDEPENDENT_ROUTES, ...THREAD_ORGANIZATION_INDEPENDENT_ROUTES, ...OPERATOR_SUPPORT_ROUTES, ...OWNER_INVITE_ORGANIZATION_INDEPENDENT_ROUTES, ...RECEIPT_EMAIL_ORGANIZATION_INDEPENDENT_ROUTES, ...FIRM_INVITATION_ORGANIZATION_INDEPENDENT_ROUTES, ...REVIEW_ORGANIZATION_INDEPENDENT_ROUTES, ...OPERATION_ORGANIZATION_INDEPENDENT_ROUTES, ...TEAM_CONFIRM_ORGANIZATION_INDEPENDENT_ROUTES, ...CLIENT_DOCUMENT_SEARCH_ORGANIZATION_INDEPENDENT_ROUTES, ...CLIENTS_WAITING_ORGANIZATION_INDEPENDENT_ROUTES]);

/** MUT-434: requests per minute one agent grant may make on /mcp. */
export const AGENT_REQUESTS_PER_MINUTE = 120;
/** MUT-435 (review D4): one person's agents together, however many connections they hold. */
export const AGENT_PERSON_REQUESTS_PER_MINUTE = 240;

const NO_MINIMUM_BUILD_CONFIG: MinimumBuildConfig = { ios: {}, android: {}, disabled: false };

/**
 * Paths the hosted-portal SPA fallback must never catch (hosted-portal.md
 * §9): everything else GET answers the portal shell for client-side routing.
 * The two well-known paths are included even though a real route registered
 * earlier already wins regardless (MUT-111): this is the same belt-and-
 * suspenders reasoning as /health, /ready and /openapi.json — if an operator
 * deploys the portal without appAssociation configured, these paths must
 * still 404 as JSON, never silently serve the SPA shell to an Apple/Google
 * crawler.
 */
const PORTAL_EXCLUDED_PREFIXES = ['/v1/', '/admin/', '/jobs/', '/partner/', '/dev/attachments/', '/oauth/'];
const PORTAL_EXCLUDED_EXACT = new Set([
  '/health',
  '/ready',
  '/openapi.json',
  '/dev/attachments',
  '/.well-known/apple-app-site-association',
  '/.well-known/assetlinks.json',
  '/.well-known/security.txt',
  // MUT-434: the OAuth discovery documents and the MCP endpoint answer JSON even when OAuth is off, never the SPA.
  '/.well-known/oauth-authorization-server',
  '/.well-known/oauth-protected-resource',
  '/.well-known/oauth-protected-resource/mcp',
  '/mcp',
]);

function isPortalExcludedPath(path: string): boolean {
  return PORTAL_EXCLUDED_EXACT.has(path) || PORTAL_EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** MUT-735 (ADR-281): the API's own paths are metered; health probes and the portal's files are not. */
function isMeteredPath(path: string): boolean {
  return path !== '/health' && path !== '/ready' && isPortalExcludedPath(path);
}

/**
 * MUT-326 (ADR-155 D5): a portal page visit the legacy-host redirect may move. Never
 * the API, admin, health or association paths, never a static file (an old cached
 * page's script must still load from 'self'), never a write, and never the carry-over
 * page itself, which has to read this origin's local records.
 */
function isLegacyPageVisit(method: string, path: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  if (isPortalExcludedPath(path) || path.startsWith('/.well-known/') || path.startsWith('/assets/')) return false;
  if (path === LEGACY_CARRY_OVER_PATH) return false;
  return !(path.split('/').pop() ?? '').includes('.');
}

// connect-src includes the GCS signed-URL host: receipt uploads (MUT-44) PUT
// bytes directly to it via fetch(), which connect-src governs. Downloads are
// top-level navigations instead, so they need no entry here. It also names
// PostHog's EU ingestion host for the portal's opt-in usage counts (MUT-155,
// ADR-090): the SDK loads from the portal's own bundle, so script-src stays 'self'.
// And the Sentry org's EU ingest host, for the portal's crash reports (MUT-149 AC5).
// MUT-260 (ADR-193): img-src and frame-src name the same storage host, so the Receipts tab shows a receipt's original
// inline (an <img>, or an <iframe> of a PDF signed with disposition=inline). Signed URLs are short-lived and on their
// own origin, so a receipt can never script the portal. In dev the local driver's URLs are same-origin ('self').
// MUT-368: Cloudflare Turnstile on /signup and /recover: its script (explicit render) and its challenge frame. Both
// directives are spelled out because default-src covers neither once script-src names another origin.
// MUT-545: base-uri and object-src, which default-src doesn't cover: no injected <base> or plugin content.
const TURNSTILE_ORIGIN = 'https://challenges.cloudflare.com';
const STORAGE_ORIGIN = 'https://storage.googleapis.com';
// BAR-58 (ADR-720): the in-place passkey ceremony POSTs the custom token to the Identity Toolkit REST host from the browser.
const IDENTITY_TOOLKIT_ORIGIN = 'https://identitytoolkit.googleapis.com';
// The Barmajiyat page: the door asks whether it answers before it sends the person there.
const IDENTITY_PAGE_ORIGIN = 'https://id.brmajiyat.com';
// MUT-2504: `blob:` in frame-src and img-src, for files the portal already holds: print and view a PDF, a photo before it is sent.
const PORTAL_CSP = `default-src 'self'; script-src 'self' ${TURNSTILE_ORIGIN}; frame-src 'self' blob: ${TURNSTILE_ORIGIN} ${STORAGE_ORIGIN}; connect-src 'self' ${STORAGE_ORIGIN} https://eu.i.posthog.com ${SENTRY_INGEST_ORIGIN} ${IDENTITY_TOOLKIT_ORIGIN} ${IDENTITY_PAGE_ORIGIN}; img-src 'self' data: blob: ${STORAGE_ORIGIN}; frame-ancestors 'none'; form-action 'self'; base-uri 'self'; object-src 'none'`;

/** A source map: uploaded to Sentry at build time, never served (MUT-149 AC4, D6 layer 3). */
const isSourceMap = (path: string) => path.endsWith('.map');

function defaultSessionSettings(): SessionSettings {
  return {
    pepper: randomBytes(32).toString('hex'),
    idleMinutes: 120,
    absoluteHours: 12,
    secureCookie: true,
    trustedProxyHops: 1,
    deviceIdleDays: DEFAULT_DEVICE_IDLE_DAYS,
    deviceAbsoluteDays: DEFAULT_DEVICE_ABSOLUTE_DAYS,
  };
}

export const API_TITLE = 'MTB3A Financial API';
export const API_VERSION = '1.718.0-mut2913';
/** MUT-1408: GET /v1/clients?idNumber= lookups per person per minute. */
const CLIENT_ID_LOOKUPS_PER_MINUTE = 30;

/**
 * Composes the HTTP application. No I/O happens here; everything it needs is
 * injected, which is what lets the route tests run against MemoryLedgerStore
 * and the contract tests against Postgres with the same app.
 */
export function createApp(input: AppDependencies): OpenAPIHono<AppEnv> {
  // MUT-1893 (TEAM_ACCESS): every read of who belongs to a business asks its team first, when the Team service owns it.
  const teamed = input.teamAccess ? { ...input, store: withTeamAccess(input.store, input.teamAccess) } : input;
  const now = teamed.now ?? (() => new Date());
  // MUT-2506: with the setup on, every write of a business's Money setup is told to its connected apps.
  const deps = teamed.businessSetup ? { ...teamed, store: withMoneySetupEvents(teamed.store, now) } : teamed;

  const reporter = deps.reporter ?? NOOP_REPORTER;
  const accountantAccess = deps.accountantAccess ?? false;
  const malafatDelegation = deps.malafatDelegation ?? false;
  const malafatMoneyRights = deps.malafatMoneyRights ?? false;
  const accountantPlan = deps.accountantPlan ?? ACCOUNTANT_PLAN_OFF;
  const partnerProgram = deps.partnerProgram ?? PARTNER_PROGRAM_OFF;
  const emailReceipts = deps.emailReceipts ?? EMAIL_RECEIPTS_OFF;
  // MUT-1297: invoice copies ride on the inbox (its items, its gate, its grant).
  const invoiceInboxOn = Boolean(deps.invoiceInbox && deps.receiptReading && deps.attachments);
  const invoiceCopiesOn = invoiceInboxOn && (deps.invoiceCopies ?? false);
  const scanOn = deps.attachmentScan ?? false;
  // MUT-1711 (ADR-508): conversations ride the accountant messages' deliveries, so they need both switches.
  // MUT-1711 (ADR-508), MUT-1715: accountant-client conversations are on whenever accountant messages are (ACCOUNTANT_THREADS
  // is read nowhere; its Terraform variable goes with MUT-1997): the thread routes answer, /v1/me names `accountant_threads`,
  // a send writes only to the threads, and the old client routes answer from them.
  const accountantThreadsOn = Boolean(deps.accountantMessages);
  // MUT-1563 (ADR-747): the questions are threads, delivered as the accountant's messages are.
  const inquiriesOn = accountantThreadsOn && (deps.documentInquiries ?? false);
  const threadEvents = loggedThreadEvents(deps.logger);
  const accountantRequestsOn = Boolean(deps.accountantRequests && accountantAccess);
  // MUT-2088: the one test for "statements are on" (the routes, To review's source and Home's schedule).
  const statementsOn = Boolean(deps.bankStatements && deps.receiptReading && deps.attachments);
  // MUT-1391: an agent's review is read and confirmed on the statements' routes.
  const agentReviewsOn = statementsOn && (deps.agentReviews ?? false);
  // MUT-2575: what the bell and Waiting for you may say of filed months; null while PAYROLL_HOURS is off.
  const payrollHoursOn = Boolean(deps.payroll && deps.payrollHours);
  const payrollHoursDesk = payrollHoursOn ? createHoursDesk({ store: deps.store, officeOn: Boolean(deps.accountantOffice), scanning: scanOn }) : null;
  // ADR-811: closed, nothing sells, whatever else is on. Every door below reads these three, never the deps.
  const paymentsOpen = deps.paymentsOpen ?? false;
  const planSales = paymentsOpen && (deps.planSales ?? false);
  const canBuyPlan = paymentsOpen && (deps.planCheckout ?? Boolean(deps.stripe?.checkoutGateway));
  const { app } = createApiShell({ now, ...(deps.barmajiyatDoor ? { barmajiyatDoor: deps.barmajiyatDoor } : {}), moveOwnedTeams: deps.moveOwnedTeams ?? null, payrollHoursDesk, agentReviews: agentReviewsOn, logger: deps.logger, reporter, billingGate: deps.billingGate ?? false, twoFactorIssuingGate: deps.twoFactorIssuingGate ?? false, invoicingForAll: deps.invoicingForAll ?? false, agentAccessForAll: deps.agentAccessForAll ?? false, malafatFirmIssuing: deps.malafatFirmIssuing ?? false, malafatMoneyRights, ...(deps.invoicingJurisdictions ? { invoicingJurisdictions: deps.invoicingJurisdictions } : {}), planCheckout: canBuyPlan, paymentsOpen, receiptAi: deps.receiptAi ?? false, passkeys: Boolean(deps.webauthn), passkeyService: deps.passkeyService ?? null, serverEventSink: deps.serverEvents ?? loggedServerEvents(deps.logger), teamProfiles: deps.teamProfiles ?? null, addOwnedTeamBusinesses: deps.addOwnedTeamBusinesses ?? null, maxOwnedProfiles: deps.maxOwnedProfiles, accountantAccess, ownerInvites: deps.ownerInvites ?? false, payroll: Boolean(deps.payroll), form101: Boolean(deps.payroll?.form101), form101SignInApp: Boolean(deps.payroll?.form101) && deps.payroll?.form101Signing?.kind === 'inApp', clientIdentity: Boolean(deps.clientIdentity), booksCheck: Boolean(deps.booksCheck), moments: deps.moments?.engine ?? false, invoiceInbox: deps.invoiceInbox && deps.receiptReading && deps.attachments ? (deps.invoiceInbox.forAll ? 'all' : 'granted') : 'off', invoiceCopies: invoiceCopiesOn, supportDesk: deps.supportDesk ?? false, projectsV2: deps.projectsV2 ?? false, documentInquiries: inquiriesOn, documentActions: deps.documentActions ?? false, documentSend: deps.documentSend ?? false, documentSms: Boolean(deps.documentSend && deps.documentSms), cheques: deps.cheques ?? false, supplierCredits: deps.supplierCredits ?? false, quotes: deps.quotes ?? false, writeOff: deps.writeOff ?? true, paymentLines: deps.paymentLines ?? false, documentLook: deps.documentLookV2 ?? false, pageLayout: Boolean(deps.pageLayout && deps.documentLookV2), accountantThreads: accountantThreadsOn, accountantOffice: deps.accountantOffice ?? false, accountantWrite: deps.accountantWrite ?? false, accountantRequests: accountantRequestsOn, reviewInbox: deps.reviewInbox ?? false, businessDetails: deps.businessDetails ?? false, taxDetailsRequired: deps.taxDetailsRequired ?? false, sectionTools: deps.sectionTools ?? false, businessTerms: deps.businessTerms ?? false, withholdingTax: deps.withholdingTax ?? false, customerFirstStrict: deps.customerFirstStrict ?? false, businessHome: deps.businessHome ?? false, statements: statementsOn, issueFirst: deps.issueFirst ?? false, documentFlow: deps.documentFlow ?? false, deliveryNotes: deps.deliveryNotes ?? false, linkedPapers: deps.linkedPapers ?? false, categorySetup: deps.categorySetup ?? false, savedItems: deps.savedItems ?? false, customerReminders: deps.customerReminders ?? false, quoteAccept: deps.quoteAccept ?? false, businessPapers: deps.businessPapers ?? false, repeatDocuments: deps.repeatDocuments ?? false, contactImport: deps.contactImport ?? false, listExport: deps.listExport ?? false, issuedIqr: deps.issuedIqr ?? false, howToPay: deps.howToPay ?? false, collections: deps.collections ?? false, oneProfile: deps.oneProfile ?? false, personalYou: deps.personalYou ?? false, savingsGoals: deps.savingsGoals ?? false, yourYear: deps.yourYear ?? false, moneyIn: deps.moneyIn ?? false, ownWithdrawals: deps.ownWithdrawals ?? false, generalLedger: deps.generalLedger !== undefined, partnerApps: deps.partnerApps ?? false, reviewDesk: deps.reviewDesk ?? false, oneBusinessIdentity: Boolean(deps.oneBusinessIdentity && deps.clientIdentity), accountantPlan, partnerProgram: partnerProgram.on, budget: deps.budget ?? false, portalNav: deps.portalNav ?? false, phoneNav: deps.phoneNav ?? false, approvalNotices: deps.approvalNotices ?? false });
  // MUT-1224: one switch cache per instance, shared by the arbiter and the operator's switch (a change here is seen at once).
  const momentSettings = deps.moments ?? MOMENTS_OFF;
  const supportEvents = deps.supportEvents ?? supportServerEvents(deps.serverEvents ?? loggedServerEvents(deps.logger));
  const momentSwitches = new MomentSwitchCache();
  // MUT-617 (ADR-531): the server events the phone cannot know offline, pushed under the reminders' and the moments budget's rules.
  const eventPush = createEventPush({ store: deps.store, push: deps.push ?? DISABLED_PUSH, settings: momentSettings, switches: momentSwitches, logger: deps.logger, ...(deps.reminders ? { reminderCaps: deps.reminders.caps } : {}) });
  // MUT-2525 (ADR-767): the approval notices, on the store beneath the guard (a submitter's write tells other members).
  const approvalNotices = deps.approvalNotices ? createApprovalNotices({ store: deps.store, eventPush, logger: deps.logger }) : NO_APPROVAL_NOTICES;
  // MUT-2687 (ADR-801): the owners' lists read their requests beneath the guard, through this and nothing else.
  const answeredOffices = deps.clientAnswers ?? [];
  const clientAnswersOn = Boolean(answeredOffices.length > 0 && accountantAccess && deps.makhzan);
  const clientRequests = clientAnswersOn ? openRequestsReader(deps.store, answeredOffices) : undefined;
  const asked = clientAnswersOn ? askedReader(deps.store, answeredOffices) : undefined;
  // MUT-2696: who may still open an answered request, for the push and its bell row.
  const officeAccess = { store: deps.store, plan: accountantPlan, officeOn: deps.accountantOffice ?? false };
  const answeredRequest = accountantAccess && deps.makhzan ? answeredRequestReader(officeAccess) : undefined;
  app.use('*', (c, next) => {
    if (clientRequests) c.set('clientRequests', clientRequests);
    if (asked) c.set('askedForDocuments', asked);
    if (answeredRequest) c.set('answeredRequest', answeredRequest);
    c.set('approvalNotices', approvalNotices);
    return next();
  });

  // The store guard reads the request it runs in from here (store-guard.ts).
  app.use('*', contextStorage());
  // MUT-2860: each request says for itself whether it is the store reviewers'.
  app.use('*', (_c, next) => runMeasured(next));
  // MUT-2241: a JSON body is at most 1 MiB (per-route overrides in http/json-body-cap.ts).
  app.use('*', jsonBodyCap());
  // MUT-2243: deployed servers answer only to their own host names (index.ts passes the set; unset = off, as in tests and dev).
  if (deps.allowedHosts) app.use('*', hostGuard(new Set(deps.allowedHosts)));
  // MUT-56: whether responses report `scanStatus` (the serializers read it from the request's context).
  app.use('*', (_c, next) => runWithScanFlag(scanOn, next));
  app.use('*', async (c, next) => {
    c.header('X-Request-Id', c.get('requestId'));
    c.header('Cache-Control', 'no-store');
    c.header('Content-Security-Policy', PORTAL_CSP);
    // Web release standard (MUT-551): the portal and API host stays out of search indexes (WO-3), and the basic
    // transport and content headers (WX-4). HTTPS only in production, so HSTS is a year; this host only.
    c.header('X-Robots-Tag', 'noindex');
    c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    // MUT-545: the portal uses no camera stream, microphone or location (photos come from a file input), and is
    // never framed: X-Frame-Options for browsers that predate the CSP's frame-ancestors.
    c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    c.header('X-Frame-Options', 'DENY');
    const started = Date.now();
    await next();
    const durationMs = Date.now() - started;
    deps.logger.info({ requestId: c.get('requestId'), method: c.req.method, path: c.req.path, status: c.res.status, durationMs }, 'request');
    // MUT-735 (ADR-281): the route statistics, from the final status (after onError) and the same duration. An
    // in-memory increment; the API surfaces only (never /health, /ready or the portal's static files).
    if (deps.routeMeter && isMeteredPath(c.req.path)) deps.routeMeter.observe({ routeKey: routeKeyOf(c), plan: c.get('meterPlan') ?? 'unknown', status: c.res.status, durationMs });
  });

  const passwordHasher = deps.passwordHasher ?? createArgon2Hasher(ARGON2_MINIMUMS);
  // MUT-359: no mailer configured = the noop transport, so a password change still answers as before and sends nothing.
  const mailer =
    deps.mailer ??
    createMailer({ transport: NOOP_TRANSPORT, store: deps.store, logger: deps.logger, now, fromAddress: 'no-reply@example.invalid', replyTo: null, limits: { daily: 1, securityReserve: 0, perRecipient: 1 } });
  const terms = deps.terms ?? CURRENT_TERMS;
  // MUT-367: on the unguarded store, like the mailer's send log.
  const signupReview = deps.signupReview ?? { digest: createReviewDigest({ store: deps.store, mailer, logger: deps.logger, now, to: null }), supportAddress: 'help@example.invalid' };
  // MUT-469: one welcome per account; the Reply-To is the support desk's address while the desk is on.
  const welcomeMail = createWelcomeMail({
    enabled: deps.welcomeMail?.enabled ?? false,
    mailer,
    store: deps.store,
    logger: deps.logger,
    stores: deps.welcomeMail?.stores ?? { ios: null, android: null },
    replyTo: deps.supportDesk ? SUPPORT_ADDRESS : null,
    events: loggedWelcomeEvents(deps.logger),
  });
  // MUT-737 (ADR-289): OPEN_SIGNUP, carried with the self-service options; it opens every verified sign-up and retires the review.
  const openSignup = deps.selfService?.openSignup ?? false;
  // MUT-1044 (ADR-378): the phone's Create an account, asked on the self-service route and finished by the device code sign-in.
  const trialEvents = deps.trialEvents ?? loggedTrialEvents(deps.logger);
  const cardTrialMailEvents = deps.cardTrialMailEvents ?? loggedCardTrialMailEvents(deps.logger);
  const deviceSignup = {
    on: deviceSignupOpen(deps.selfService ?? defaultSelfServiceOptions()),
    createLimiter: deps.selfService?.deviceSignupCreateLimiter ?? limiterFor('deviceSignupCreate', DEVICE_SIGNUP_POLICY.createIpPerDay, 24 * 3_600_000),
    partnerProgram,
    logger: deps.logger,
    trialEvents,
    // MUT-2330: `marketing_email_consent_changed` when the phone's sign-up records the marketing answer.
    serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger),
  };
  // Every route reaches the ledger through the guard authenticate() sets (ADR-037 decision 7); authenticate itself reads the base store.
  const store = requestScopedStore(deps.store);
  const sessions = deps.sessions ?? defaultSessionSettings();
  // MUT-2233: /admin, /jobs and /openapi.json are closed to anything that came in through the public front door.
  app.use('*', edgeClosedPaths(sessions.frontDoorToken));
  // MUT-1406: off, no route reaches the vault; this stands in so the routes register either way.
  const clientIdentityVault = deps.clientIdentity?.vault ?? profileIdVault(`pepper:${sessions.pepper}`, sessions.pepper);
  // MUT-1726: links an office's client books to customers on its books, on the store beneath the guard (the office's books, not the client's).
  const clientLinker: ClientLinker = { store: deps.store, vault: clientIdentityVault, events: deps.clientLinkEvents ?? loggedClientLinkEvents(deps.logger) };
  // MUT-1511: one set of intake caps shared by the Ask (app and phone), mail and the notifier (limits.ts).
  const supportCaps = supportLimiters(deps.supportLimits);
  const supportNotifier =
    deps.supportNotifier ??
    createSupportNotifier({
      store: deps.store,
      mailer,
      push: deps.push ?? DISABLED_PUSH,
      logger: deps.logger,
      enabled: deps.supportDesk ?? false,
      ackLimiter: limiterFor('ack', SUPPORT_ACK_PER_ADDRESS_PER_HOUR, SUPPORT_ACK_WINDOW_MS),
      ackCeiling: supportCaps.acks,
      p1Limiter: supportCaps.p1Alerts,
    });
  // MUT-434 (ADR-197): the OAuth server. MUT-593: built before authenticate(), which verifies Malafat's delegated tokens with it.
  const oauthService =
    deps.oauth && sessions.portalOrigin
      ? new OAuthService({
          store: deps.store,
          issuer: sessions.portalOrigin,
          pepper: sessions.pepper,
          deriveKey: deps.oauth.deriveKey,
          fetchMetadata: deps.oauth.fetchMetadata ?? ((url) => fetchClientMetadata(url)),
          captureMessage: (level, message, tags) => reporter.captureMessage(level, message, tags),
          auditFor: agentAuditFor(deps.store),
          delegation: malafatDelegation,
          ...(deps.oauth.keysFor ? { keysFor: deps.oauth.keysFor } : deps.oauthClientLocalHttp ? { keysFor: (client: OAuthClientRecord) => remoteKeys(client.jwksUri ?? '', { localHttp: true }) } : {}),
        })
      : null;
  // Shared by the cookie and device-session sign-in routes (MUT-64): one throttle/IP-budget per email or address, whichever surface it comes from.
  const signInThrottle = deps.signInThrottle ?? new SignInThrottle();
  const signInIpLimiter = deps.signInIpLimiter ?? limiterFor('signInIp', SIGN_IN_POLICY.ipPerMinute);
  let routeAccess: RouteAccessIndex | undefined;
  // Built on first request, after every route below has registered its OpenAPI definition. Shared with requireMinimumBuild (MUT-293) so both answer "is this route public" from the one index.
  const resolveRouteAccess = (): RouteAccessIndex => (routeAccess ??= buildRouteAccessIndex(app.openAPIRegistry.definitions, app.routes));
  // MUT-1176: before every gate, so a browser can read a refusal and its preflight never needs a credential.
  const issuingDevicesOn = deps.issuingDevices?.on ?? false;
  app.use(DEVICE_CORS_PATH, deviceCors(deps.issuingDevices?.origins ?? []));
  app.use('/v1/*', requireNotInMaintenance({ on: deps.maintenance ?? false, logger: deps.logger }));
  app.use(
    '/v1/*',
    requireMinimumBuild({
      config: deps.minimumBuild ?? NO_MINIMUM_BUILD_CONFIG,
      routeAccess: resolveRouteAccess,
      logger: deps.logger,
    }),
  );
  const periodDownloads = deps.periodDownloads ?? false;
  const documentsZipJob = Boolean(deps.documentsZipJob && periodDownloads && deps.attachments);
  // MUT-314 (ADR-248): one set of download services for both mints (owner/accountant, share link) and the stream.
  const downloadServices: PeriodDownloadServices = {
    limits: deps.periodPackLimits ?? { maxRows: PERIOD_PACK_MAX_ROWS_DEFAULT, maxReceiptBytes: PERIOD_PACK_MAX_RECEIPT_BYTES_DEFAULT },
    mintLimiter: deps.periodDownloadMintLimiter ?? limiterFor('periodDownloadMint', PERIOD_DOWNLOAD_POLICY.mintsPerSubjectPerHour, 3_600_000),
    slots: new StreamSlots(deps.periodPackConcurrency ?? PERIOD_PACK_CONCURRENCY_DEFAULT),
    usedTickets: new UsedTickets(),
  };
  // MUT-559 (ADR-245), MUT-560 (ADR-247), MUT-314 (ADR-248): a feature that is switched off answers 404 on every route it adds, before
  // anything else looks at the request (the routes stay registered, so the published contract doesn't depend on the
  // switch). One table, one mechanism: each row is a route file's exported endpoint set, its switch and its 404.
  const darkLaunches: ReadonlyArray<{ endpoints: ReadonlySet<string>; on: boolean; refusal: () => ApiError }> = [
    { endpoints: ACCOUNTANT_ENDPOINTS, on: accountantAccess, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: MONEY_RIGHT_ENDPOINTS, on: malafatMoneyRights, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: CLIENTS_WAITING_ORGANIZATION_INDEPENDENT_ROUTES, on: accountantAccess, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: CLIENTS_SEARCH_ENDPOINTS, on: accountantAccess, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: CLIENT_DOCUMENT_SEARCH_ENDPOINTS, on: accountantAccess, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1098 (ADR-387): co-owner invites (OWNER_INVITES).
    { endpoints: OWNER_INVITE_ENDPOINTS, on: deps.ownerInvites ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: ACCOUNTANT_CUSTOMER_ENDPOINTS, on: deps.accountantProvisioning ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2001 (ADR-626): accountant client requests (ACCOUNTANT_REQUESTS, and only with accountant access).
    { endpoints: ACCOUNTANT_REQUEST_ENDPOINTS, on: accountantRequestsOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: VAT_PERIOD_ENDPOINTS, on: deps.vatPeriodReminders ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: ACCOUNTANT_MESSAGE_ENDPOINTS, on: deps.accountantMessages ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-981: sending, the client's messages and mutes, and the mail's mute doors (the dispatch job checks the flag itself).
    { endpoints: ACCOUNTANT_MESSAGE_SEND_ENDPOINTS, on: deps.accountantMessages ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1711 (ADR-508): accountant-client conversations (with ACCOUNTANT_MESSAGES, MUT-1715).
    // MUT-1563 (ADR-747): questions about a record; before the threads' own row, which lists these routes too.
    { endpoints: INQUIRY_ENDPOINTS, on: inquiriesOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: ACCOUNTANT_THREAD_ENDPOINTS, on: accountantThreadsOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2575 (ADR-780): the accountant's read of filed hours, inside PAYROLL.
    { endpoints: PAYROLL_HOURS_ENDPOINTS, on: payrollHoursOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-992 (ADR-395): payroll, both doors.
    { endpoints: new Set([...PAYROLL_ENDPOINTS, ...UPLOAD_LINK_ENDPOINTS, ...PEOPLE_ENDPOINTS, ...PEOPLE_PARTNER_ENDPOINTS]), on: Boolean(deps.payroll), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2431 (ADR-780): an HR app's months of hours (PAYROLL_HOURS, inside PAYROLL).
    { endpoints: PARTNER_PAYROLL_ENDPOINTS, on: payrollHoursOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1902 (ADR-546): Form 101, the employee's door and the employer's invitations (FORM_101, inside PAYROLL).
    { endpoints: new Set([...FORM_101_PUBLIC_ENDPOINTS, ...FORM_101_EMPLOYER_ENDPOINTS]), on: Boolean(deps.payroll?.form101), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1406 (ADR-474): a business profile's tax identity.
    { endpoints: TAX_IDENTITY_ENDPOINTS, on: Boolean(deps.clientIdentity), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1407: an accountant's client numbers, notes and numbering ranges.
    { endpoints: CLIENT_RECORD_ENDPOINTS, on: Boolean(deps.clientIdentity), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: ACCOUNTANT_OFFICE_ORGANIZATION_INDEPENDENT_ROUTES, on: Boolean(deps.accountantOffice), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1727: client fees and charges on the office's books (CLIENT_FEES, and only with ACCOUNTANT_OFFICE).
    { endpoints: CLIENT_FEE_ROUTES, on: Boolean(deps.accountantOffice && deps.clientFees), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2398 (ADR-774): documents an office asks its clients for through Makhzan (and only with accountant access).
    { endpoints: DOCUMENT_REQUEST_ENDPOINTS, on: Boolean(accountantAccess && deps.makhzan), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: DOCUMENT_REQUEST_BATCH_ENDPOINTS, on: Boolean(accountantAccess && deps.makhzan), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2687 (ADR-801): the client's side of the same requests.
    { endpoints: OWN_DOCUMENT_REQUEST_ENDPOINTS, on: clientAnswersOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1410: the accountant's door to a client's tax identity.
    { endpoints: CLIENT_TAX_IDENTITY_ENDPOINTS, on: Boolean(deps.clientIdentity), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2009 (ADR-671) contact imports and MUT-2211 (ADR-672) list exports are not here: epic MUT-2005 opens them to one
    // person by the operator's grant (feature-grants.ts), so their 404 comes after authentication, in the routes.
    // MUT-2456 (ADR-750): a person's goals (SAVINGS_GOALS).
    { endpoints: SAVINGS_GOAL_ENDPOINTS, on: deps.savingsGoals ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2462 (ADR-777): Your year (YOUR_YEAR).
    { endpoints: YEAR_OUTLOOK_ENDPOINTS, on: deps.yourYear ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2622 (ADR-796): the regular items also carry money in's monthly answers (MONEY_IN).
    { endpoints: REGULAR_ITEM_ENDPOINTS, on: Boolean(deps.yourYear || deps.moneyIn), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-2452 (ADR-750): Pay yourself (OWN_WITHDRAWALS).
    { endpoints: OWN_WITHDRAWAL_ENDPOINTS, on: deps.ownWithdrawals ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1443 (ADR-493): cheques.
    { endpoints: new Set([...CHEQUE_ENDPOINTS, ...CHEQUE_READ_ENDPOINTS, ...CHEQUE_INTAKE_ENDPOINTS]), on: deps.cheques ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1164: the accounting-software export's card map (ACCOUNTING_EXPORT).
    { endpoints: ACCOUNTING_EXPORT_ENDPOINTS, on: deps.accountingExport ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1751: the suite's entitlements (ENTITLEMENTS_API).
    { endpoints: new Set([...ENTITLEMENT_ENDPOINTS, ...ENTITLEMENT_GRANT_ENDPOINTS]), on: deps.entitlementsApi ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1176: partner apps' paired devices (ISSUING_DEVICES).
    { endpoints: DEVICE_ENDPOINTS, on: issuingDevicesOn, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1280: the general ledger (GENERAL_LEDGER).
    { endpoints: new Set([...GENERAL_LEDGER_ENDPOINTS, ...PARTNER_LEDGER_ENDPOINTS]), on: deps.generalLedger !== undefined, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1800 (ADR-529): supplier credits.
    { endpoints: SUPPLIER_CREDIT_ENDPOINTS, on: deps.supplierCredits ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1662 (ADR-537): Won't be paid; on unless WRITE_OFF=false.
    { endpoints: WRITE_OFF_ENDPOINTS, on: deps.writeOff ?? true, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1060: the books check.
    { endpoints: BOOKS_CHECK_ENDPOINTS, on: Boolean(deps.booksCheck), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1489: To review (REVIEW_INBOX).
    { endpoints: new Set([...REVIEW_ENDPOINTS, ...REVIEW_ACTION_ENDPOINTS, ...UNASSIGNED_ENDPOINTS]), on: deps.reviewInbox ?? false, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    { endpoints: SHARE_LINK_ENDPOINTS, on: deps.shareLinks ?? false, refusal: shareLinkUnavailable },
    { endpoints: PERIOD_DOWNLOAD_ENDPOINTS, on: periodDownloads, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1640: the large documents zip's job (DOCUMENTS_ZIP_JOB).
    { endpoints: DOCUMENTS_JOB_ENDPOINTS, on: documentsZipJob, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-593 (ADR-254 D10): Connected apps and the operator's per-firm switch.
    { endpoints: new Set([...CONNECTED_APPS_ENDPOINTS, ...MALAFAT_DELEGATION_OPERATOR_ENDPOINTS, ...MALAFAT_DELEGATION_ADMIN_ENDPOINTS]), on: malafatDelegation, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // BAR-38: Sign in with Barmajiyat Identity (R1, beside the old sign-in).
    { endpoints: IDENTITY_SIGN_IN_ENDPOINTS, on: Boolean(deps.identityVerifier), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // BAR-85: team changes confirmed on the Barmajiyat page.
    { endpoints: TEAM_CONFIRM_ENDPOINTS, on: Boolean(deps.teamConfirm), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-595: Sign in with Malafat.
    { endpoints: MALAFAT_SIGN_IN_ENDPOINTS, on: Boolean(deps.malafatSignIn), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-580: the partner's page and the operator's partner routes (GET /v1/join answers {valid:false} instead).
    { endpoints: new Set([...PARTNER_ENDPOINTS, ...OPERATOR_PARTNER_ROUTES, ...PARTNER_TERMS_ADMIN_ENDPOINTS]), on: partnerProgram.on, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1072: receipts by email (the senders; MUT-1073 adds the inbound webhook to the same switch).
    { endpoints: RECEIPT_EMAIL_ENDPOINTS, on: emailReceipts.on, refusal: () => new ApiError('NOT_FOUND', 'Not found') },
    // MUT-1073: the inbound webhook, its task and its upkeep (dev-inbound too); MUT-1297: invoice copies use the same door. MUT-1242: the desk's mail rides it too.
    { endpoints: new Set([...INBOUND_ENDPOINTS, `POST ${DEV_INBOUND_PATH}`]), on: emailReceipts.on || invoiceCopiesOn || (deps.supportDesk ?? false), refusal: () => new ApiError('NOT_FOUND', 'Not found') },
  ];
  const darkLaunchGate: MiddlewareHandler<AppEnv> = async (c, next) => {
    const endpoint = endpointKey(c);
    const off = endpoint ? darkLaunches.find((d) => !d.on && d.endpoints.has(endpoint)) : undefined;
    if (off) throw off.refusal();
    await next();
  };
  const partnerDevices: NonNullable<AuthenticateOptions['devices']> = { on: issuingDevicesOn, refused: (c, outcome) => authLog(deps.logger, { kind: 'device.refused', userId: null, outcome, ip: requestClientIp((name) => c.req.header(name), sessions), requestId: c.get('requestId') ?? null }) };
  app.use('/v1/*', darkLaunchGate);
  // MUT-596: the admin twin of a switched-off feature's operator route is dark too.
  app.use('/admin/v1/*', darkLaunchGate);
  app.use(
    '/v1/*',
    authenticate({
      store: deps.store,
      environment: deps.keyEnvironment,
      rateLimiter: deps.rateLimiter,
      sessions,
      routeAccess: resolveRouteAccess,
      organizationIndependent: SESSION_ORGANIZATION_INDEPENDENT_ROUTES,
      accountantAccess,
      accountantPlan,
      delegation: { service: oauthService, on: malafatDelegation },
      devices: partnerDevices,
      ...(deps.refuseKeyMoneyWrites ? { refuseKeyMoneyWrites: true } : {}),
    }),
  );
  // MUT-2860: nothing the store reviewers do, and nothing done on their business, is counted.
  app.use('/v1/*', async (c, next) => {
    if (isReviewers(c.get('auth')?.organization?.id) || isReviewerEmail(c.get('identity')?.user.email)) silenceThisCall();
    await next();
  });
  // MUT-459 (ADR-212): after authenticate(), so a signed-out caller has its 401; a signed-in non-operator gets 404.
  app.use('/v1/operator/*', operatorGate());
  // MUT-2233: one failed-token budget per address for /admin and /jobs, so guessing a token is limited on the direct run.app host too.
  const tokenGuard = tokenFailureGuard(limiterFor('adminBadToken', deps.adminBadTokenLimit ?? BAD_ADMIN_TOKENS_PER_MINUTE), {
    trustedProxyHops: sessions.trustedProxyHops,
    ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}),
    ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}),
  });
  app.use('/admin/*', adminAuth(deps.adminToken, tokenGuard));
  // MUT-1881: a partner app's backend, with its own service token (no person signs in on these).
  // MUT-1970 (ADR-557), MUT-1290 (ADR-565), MUT-2431 (ADR-780): the business identity, ledger and payroll routes take any of the app's credentials and check them themselves.
  // MUT-1750: an app behind PARTNER_APPS is unknown here (404) while it is off, before any credential is read.
  app.use('/partner/v1/:provider/*', partnerAppGate(deps.partnerApps ?? false));
  const partnerServiceDoor = partnerServiceAuth(deps.partnerServiceTokens ?? {});
  app.use('/partner/v1/:provider/*', (c, next) => (PARTNER_BUSINESS_IDENTITY_PATTERN.test(c.req.path) || PARTNER_LEDGER_PATTERN.test(c.req.path) || PARTNER_PAYROLL_PATTERN.test(c.req.path) || PARTNER_SETUP_PATTERN.test(c.req.path) ? next() : partnerServiceDoor(c, next)));
  // MUT-1843 (ADR-755): Makhzan's one door is the entitlements read, whatever a route itself checks.
  app.use('/partner/v1/:provider/*', partnerReadOnlyDoor);
  // MUT-1782: a dark feature's partner routes are dark too, once the app's token has been checked.
  app.use('/partner/v1/*', darkLaunchGate);
  app.use('/partner/v1/:provider/people/*', partnerTenant(deps.store));
  // MUT-441 (R8): the receipt read job takes only Google's OIDC tokens (its own middleware), never the shared token.
  const sharedJobAuth = jobAuth(deps.jobToken ?? null, tokenGuard);
  // The read jobs take Google's OIDC tokens on their own routes, never the shared X-Job-Token.
  // MUT-1073: the inbound email task is a Cloud Task too (Google OIDC on its own route).
  app.use('/jobs/*', (c, next) => (c.req.path === RECEIPT_READ_JOB_PATH || c.req.path === STATEMENT_READ_JOB_PATH || c.req.path === INCOME_INVOICE_READ_JOB_PATH || c.req.path === INBOUND_JOB_PATH || c.req.path === BOOKS_CHECK_JOB_PATH ? next() : sharedJobAuth(c, next)));

  // MUT-61: register CaptureSource as itself before any route references it. The generator otherwise takes the first
  // use it meets as the component; Payment's nullable response field made the shared component nullable, and every
  // request body that $refs it (income, settle, expense, inbox) advertised a null the server rejects.
  app.openAPIRegistry.register('CaptureSource', CaptureSourceSchema);
  // MUT-783: VatPeriodView is used nullable in one response (`period`); registered as itself so the component stays the plain object the other routes answer.
  app.openAPIRegistry.register('VatPeriodView', VatPeriodViewSchema);
  // MUT-324 review: the same for TermsStatus. Me.terms is nullable; the accept route's 200 is not.
  app.openAPIRegistry.register('TermsStatus', TermsStatusSchema);
  app.route('/', healthRoutes(store, deps.version, reporter.enabled));
  // MUT-1151 (ADR-420): attack alerts to the person, burst counting and incident records, on the base store.
  const securityAlerts =
    deps.securityAlerts ??
    new SecurityAlerts({ store: deps.store, mailer, logger: deps.logger, pepper: sessions.pepper, settings: sessions, portalOrigin: sessions.portalOrigin ?? null, ...(deps.attackThresholds ? { thresholds: deps.attackThresholds } : {}) });
  // MUT-710 (ADR-274): the second step, shared by every sign-in route and setup links.
  const twoFactor = new TwoFactorFlow({
    keys: deps.twoFactorKeys ?? new TwoFactorKeys(`pepper:${sessions.pepper}`),
    pepper: sessions.pepper,
    mailer,
    logger: deps.logger,
    mailLimiter: deps.twoFactorMailLimiter ?? limiterFor('twoFactorMail', 10, 3_600_000),
    settings: sessions,
    alerts: securityAlerts,
  });
  app.route(
    '/',
    sessionRoutes({
      store,
      passwordHasher,
      settings: sessions,
      throttle: signInThrottle,
      ipLimiter: signInIpLimiter,
      terms,
      mailer,
      logger: deps.logger,
      webauthn: deps.webauthn ?? null,
      reporter,
      twoFactor,
    }),
  );
  app.route(
    '/',
    deviceSessionRoutes({
      store,
      passwordHasher,
      settings: sessions,
      throttle: signInThrottle,
      ipLimiter: signInIpLimiter,
      terms,
      webauthn: deps.webauthn ?? null,
      twoFactor,
      deviceSignup,
    }),
  );
  app.route('/', twoFactorRoutes({ store, settings: sessions, ipLimiter: signInIpLimiter, twoFactor, passwordHasher, throttle: signInThrottle, mailer, logger: deps.logger }));
  // MUT-115: a person's passkeys, and the public sign-in challenge (the sign-in IP limiter, under its own key).
  app.route(
    '/',
    passkeyRoutes({
      store,
      passwordHasher,
      throttle: signInThrottle,
      settings: sessions,
      ipLimiter: signInIpLimiter,
      webauthn: deps.webauthn ?? null,
      // MUT-414: the "a passkey was added" mail, unless a test brings its own events.
      events: deps.passkeyEvents ?? passkeyAddedEvents(mailer, deps.logger, sessions),
    }),
  );
  // MUT-333: Close my account / Keep my account, signed in only (the signed-out portal has no account to close).
  app.route('/', accountClosureRoutes({ store, passwordHasher, throttle: signInThrottle, settings: sessions, mailer, logger: deps.logger, stripe: deps.stripe?.accountGateway ?? null }));
  // MUT-235: the setup-link routes share the sign-in IP limiter, under their own key.
  // MUT-2598: who may make a password account, for every route that would.
  const newAccounts = { barmajiyatOnly: deps.selfService?.barmajiyatOnly ?? false, verifier: deps.identityVerifier ?? null };
  app.route('/', accountSetupRoutes({ newAccounts, store, passwordHasher, settings: sessions, ipLimiter: signInIpLimiter, throttle: signInThrottle, terms, mailer, logger: deps.logger, reviewDigest: signupReview.digest, twoFactor, openSignup, welcomeMail, checkout: deps.stripe?.checkoutGateway ?? null, partnerProgram, trialEvents, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger) }));
  // MUT-366: the routes that mail those links. Public, like sign-in; the switch closes signup, never recovery.
  const selfService = { ...(deps.selfService ?? defaultSelfServiceOptions()), malafatSignIn: Boolean(deps.malafatSignIn), barmajiyatSignIn: Boolean(deps.identityVerifier), barmajiyatLinkCode: Boolean(deps.identityVerifier && deps.emailCode), ...(deps.passkeyService ? { barmajiyatPasskeyDoor: () => deps.passkeyService!.door() } : {}), support: deps.supportDesk ?? false, onCreateMailCap: deps.selfService?.onCreateMailCap ?? ((scope: 'global' | 'domain', domain?: string) => reporter.captureMessage('warning', 'device_signup_mail_cap', { scope, ...(domain ? { domain } : {}) })) };
  app.route('/', selfServiceRoutes({ store, settings: sessions, mailer, logger: deps.logger, options: selfService, now, partnerProgram, terms }));
  // MUT-580 (ADR-374): the partner's link and counts, the public /join check and the daily referral sweep.
  app.route('/', partnerRoutes({ store, baseStore: deps.store, settings: sessions, config: partnerProgram, ipLimiter: signInIpLimiter, logger: deps.logger }));
  // MUT-595: Sign in with Malafat, on the raw store like sign-in, sharing its throttle and IP limiter.
  app.route(
    '/',
    malafatSignInRoutes({ newAccounts, store: deps.store, passwordHasher, settings: sessions, throttle: signInThrottle, ipLimiter: signInIpLimiter, terms, webauthn: deps.webauthn ?? null, config: deps.malafatSignIn ?? null, twoFactor, partnerProgram, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger) }),
  );
  // MUT-1753, MUT-2554: what an account started from a Barmajiyat account goes by, at the sign-in and at the partner door.
  const accountStart: AccountStartSettings = { enabled: selfService.signupEnabled, openSignup, domainScreen: domainScreenOf(selfService, { now, logger: deps.logger }), mailer, logger: deps.logger, reviewDigest: signupReview.digest, trialEvents };
  // BAR-38: Sign in with Barmajiyat Identity, on the raw store like the other sign-ins, sharing their throttle and IP limiter.
  {
    // Always mounted so the dark-launch gate can answer 404 while off; the stub is never reached then.
    const offVerifier: IdentityVerifier = { verify: async () => { throw new ApiError('NOT_FOUND', 'Not found'); } };
    app.route('/', identitySignInRoutes({
      store: deps.store, passwordHasher, settings: sessions, throttle: signInThrottle, ipLimiter: signInIpLimiter, terms, twoFactor, verifier: deps.identityVerifier ?? offVerifier, emailCode: deps.emailCode ?? null, partnerProgram,
      ownLinkAlerts: securityAlerts,
      linkLimiter: limiterFor('identityLink', IDENTITY_LINK_TRIES_PER_HOUR, 3_600_000),
      logger: deps.logger,
      signup: accountStart,
    }));
  }
  // MUT-1727: what billing an office's clients needs; the fee routes and the desk (MUT-1779) share it.
  const officeFees = { store: deps.store, events: deps.clientFeeEvents ?? loggedClientFeeEvents(deps.logger) };
  // MUT-559 (ADR-245): an owner's accountants, and the invite an accountant accepts or signs up from. The public pair
  // shares the sign-in IP limiter under its own key, and signup's Turnstile check.
  app.route(
    '/',
    accountantRoutes({
      newAccounts,
      teamInvites: deps.teamAccountantInvites ?? undefined,
      store,
      eventPush,
      settings: sessions,
      passwordHasher,
      ipLimiter: signInIpLimiter,
      inviteLimiter: deps.accountantInviteLimiter ?? limiterFor('accountantInvite', ACCOUNTANT_INVITE_POLICY.perUserPerHour, 3_600_000),
      clientIdentityVault,
      idLookupLimiter: limiterFor('idLookup', CLIENT_ID_LOOKUPS_PER_MINUTE),
      maxPerProfile: deps.accountantsPerProfileMax ?? ACCOUNTANTS_PER_PROFILE_DEFAULT,
      accountantPlan,
      partnerProgram,
      terms,
      mailer,
      logger: deps.logger,
      turnstile: selfService.turnstile,
      clientLinker,
      ...(deps.clientFees ? { clientFees: officeFees } : {}),
    }),
  );
  // MUT-306: a firm owner's invitations, roles and removals, and the invitee's check, account, accept and decline. The
  // public pair shares the sign-in IP limiter under its own key.
  app.route(
    '/',
    firmMemberRoutes({
      newAccounts,
      store,
      settings: sessions,
      passwordHasher,
      ipLimiter: signInIpLimiter,
      ownerLimiter: deps.firmInviteOwnerLimiter ?? limiterFor('firmInviteOwner', FIRM_INVITE_POLICY.perOwnerPerHour, 3_600_000),
      firmLimiter: deps.firmInviteFirmLimiter ?? limiterFor('firmInviteFirm', FIRM_INVITE_POLICY.perFirmPerDay, 86_400_000),
      terms,
      mailer,
      logger: deps.logger,
      eventPush,
      roster: deps.teamRoster ?? null,
    }),
  );
  // MUT-2856 (ADR-841): a person's money right on a Malafat firm, given by a Partner through Malafat and lowered by the firm's key.
  app.route('/', moneyRightRoutes({ store, roster: deps.teamRoster ?? null }));
  // MUT-1098 (ADR-387): a main owner's co-owner invites, and the invite a partner accepts, declines or signs up from.
  // The public routes share the sign-in IP limiter under their own key, and signup's Turnstile check.
  app.route(
    '/',
    ownerInviteRoutes({
      newAccounts,
      store,
      settings: sessions,
      passwordHasher,
      ipLimiter: signInIpLimiter,
      inviteLimiter: deps.ownerInviteLimiter ?? limiterFor('ownerInvite', OWNER_INVITE_POLICY.perUserPerHour, 3_600_000),
      terms,
      mailer,
      eventPush,
      logger: deps.logger,
      turnstile: selfService.turnstile,
      trialEvents,
    }),
  );
  // MUT-2001 (ADR-626): accountant client requests; Add client's existing-address branch sends one (Basel 2026-12-15, A).
  const accountantRequestsKit = accountantRequestKit({
    store,
    baseStore: deps.store,
    settings: sessions,
    mailer,
    logger: deps.logger,
    eventPush,
    maxPerProfile: deps.accountantsPerProfileMax ?? ACCOUNTANTS_PER_PROFILE_DEFAULT,
    clientLinker,
    ...(accountantThreadsOn && (deps.accountantRequestNoteToThread ?? true)
      ? {
          noteToThread: (input) =>
            writeRequestNote({ store: deps.store, resolver: { store: deps.store, accountantPlan, pushEnabled: (deps.push ?? DISABLED_PUSH).enabled }, limiters: threadLimiters, events: threadEvents, logger: deps.logger }, { ...input, dispatchSoon: dispatchThreadsSoon }),
        }
      : {}),
  });
  app.route('/', accountantRequestsKit.routes);
  app.route('/', accountantCustomerRoutes({ barmajiyatOnly: newAccounts.barmajiyatOnly, store, settings: sessions, mailer, logger: deps.logger, partnerProgram, trials: deps.accountantTrials ?? null, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger), ...(accountantRequestsOn ? { requestSender: accountantRequestsKit.send } : {}) }));
  // MUT-782 (ADR-343): the client's Done and the accountant's period and review, on the store the routes check themselves.
  app.route('/', vatPeriodRoutes({ store, baseStore: deps.store, booksCheck: Boolean(deps.booksCheck), eventPush, accountantPlan, vatDetailed: deps.vatDetailedReport ?? false, mail: { mailer, logger: deps.logger, settings: sessions } }));
  // MUT-1952 (ADR-560): the accountant decides on an issue the Tax Authority holds; the Tax Authority's token is read and refreshed beneath the guard.
  const threadLimiters = { client: limiterFor('client', CLIENT_MESSAGES_PER_HOUR, THREAD_RATE_WINDOW_MS), accountant: limiterFor('accountant', ACCOUNTANT_MESSAGES_PER_HOUR, THREAD_RATE_WINDOW_MS) };
  const dispatchThreadsSoon = (now: Date) =>
    void runDispatch({ store: deps.store, push: deps.push ?? DISABLED_PUSH, mailer, logger: deps.logger, origin: sessions.portalOrigin ?? '', pepper: sessions.pepper, ...(accountantPlan ? { accountantPlan } : {}), threadEvents, now }).catch((err) =>
      deps.logger.error({ err, event: 'accountant_message_dispatch_failed' }, 'accountant message dispatch failed'),
    );
  app.route(
    '/',
    clientAllocationHoldRoutes({
      baseStore: deps.store,
      taxAuthority: deps.taxAuthority ? { ...deps.taxAuthority, store: deps.store, alerts: securityAlerts } : null,
      accountantPlan,
      canUpgrade: canBuyPlan,
      // The owner is told of the accountant's decision in their conversation, with a push, while the conversations are on.
      ...(accountantThreadsOn ? { notify: { deps: { store, resolver: { store: deps.store, accountantPlan, pushEnabled: (deps.push ?? DISABLED_PUSH).enabled }, limiters: threadLimiters, events: threadEvents, logger: deps.logger }, dispatchSoon: dispatchThreadsSoon } } : {}),
    }),
  );
  // MUT-980 (epic MUT-977): the accountant's message templates and preview; `baseStore` for the plan check, as above.
  app.route('/', accountantMessageRoutes({ store, baseStore: deps.store, accountantPlan }));
  // MUT-981 (epic MUT-977): sending and scheduling, the client's messages and mutes, the mail's mute doors and the minute job.
  app.route(
    '/',
    accountantMessageSendRoutes({
      store,
      baseStore: deps.store,
      accountantPlan,
      push: deps.push ?? DISABLED_PUSH,
      mailer,
      logger: deps.logger,
      settings: sessions,
      ipLimiter: signInIpLimiter,
      enabled: deps.accountantMessages ?? false,
      threadEvents,
    }),
  );
  // MUT-1711 (MUT-1427 S1, ADR-508): accountant-client conversations; dark unless ACCOUNTANT_MESSAGES (MUT-1715).
  app.route(
    '/',
    threadRoutes({
      store,
      baseStore: deps.store,
      accountantPlan,
      push: deps.push ?? DISABLED_PUSH,
      limiters: threadLimiters,
      events: threadEvents,
      logger: deps.logger,
      dispatchSoon: dispatchThreadsSoon,
      storage: deps.attachments ?? null,
      urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900,
      scanning: scanOn,
      sources: new FileSourceRegistry([mtb3aDocumentsSource(deps.store)], MTB3A_SOURCE),
      sourceLimiter: limiterFor('threadFileSource', THREAD_FILE_SOURCE_PER_MINUTE),
      inquiries: {
        on: inquiriesOn,
        limiter: limiterFor('documentInquiry', NEW_INQUIRIES_PER_HOUR, THREAD_RATE_WINDOW_MS),
        subjects: { accountantWrite: deps.accountantWrite ?? false, invoicingForAll: deps.invoicingForAll ?? false, malafatFirmIssuing: deps.malafatFirmIssuing ?? false },
        // The reader is made further down; a request reads it, never this line.
        receipts: { get reading() { return receiptReader; }, billingGate: deps.billingGate ?? false },
      },
    }),
  );
  // MUT-603 (ADR-382, ADR-383): the owner's rhythm, period status, soft asks and reminder preferences.
  app.route('/', reportingRhythmRoutes({ store }));
  // MUT-2043 (ADR-630): the phone's business Home (BUSINESS_HOME; the route answers 404 while it is off).
  // MUT-1489: the sources To review can reach on this deployment; Waiting for you (MUT-2542) reads the same.
  const reviewSources = { receipts: deps.receiptsLibrary ?? false, reconcile: Boolean(deps.booksReconcile && deps.booksCheck), statements: statementsOn, agentReviews: agentReviewsOn, invoiceInbox: deps.invoiceInbox && deps.receiptReading && deps.attachments ? (deps.invoiceInbox.forAll ? 'all' : 'granted') : 'off' } as const;
  app.route('/', profileHomeRoutes({ store, events: deps.serverEvents ?? loggedServerEvents(deps.logger) }));
  // MUT-2083 (ADR-631): the bell's list and read mark (BUSINESS_HOME; 404 while it is off).
  app.route('/', notificationRoutes({ store }));
  app.route('/', periodStatusRoutes({ store, vatDetailed: deps.vatDetailedReport ?? false, ...(deps.reminders ? { reminders: deps.reminders } : {}) }));
  app.route('/', marketingEmailAskRoutes({ store, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger), logger: deps.logger }));
  app.route('/', promptRoutes({ store, taxEnvironment: deps.taxAuthority?.client.environment ?? null, moments: momentSettings, momentSwitches }));
  // MUT-1224 (ADR-441, ADR-442): the moments arbiter, ledger and push plan.
  app.route('/', momentRoutes({ store, settings: momentSettings, switches: momentSwitches, taxEnvironment: deps.taxAuthority?.client.environment ?? null }));
  app.route('/', meReminderRoutes({ store }));
  app.route('/', meDailyCheckinRoutes({ store, ...(deps.reminders ? { reminders: deps.reminders } : {}) }));
  app.route('/', integrationRoutes(store, deps.version));
  app.route('/', importRoutes(store));
  app.route('/', vatRoutes(store));
  app.route('/', feeProposalRoutes(store));
  app.route('/', agreementRoutes(store));
  app.route('/', contingencyRoutes(store));
  app.route('/', installmentRoutes(store));
  app.route('/', retainerRoutes(store));
  app.route('/', operationRoutes(store));
  app.route('/', auditRoutes(store));
  app.route('/', inboxRoutes(store));
  app.route('/', entriesRoutes(store));
  // MUT-575 (ADR-249): one profile's feed, profile-scoped (an accountant's client feed goes through selectProfile).
  app.route('/', profileEntriesRoutes(store));
  // MUT-436: one budget for starting receipt uploads, whether a person's session or their agent starts them (MUT-818: and the session's expense route).
  const receiptUploadLimiter = deps.receiptUploadLimiter ?? limiterFor('receiptUpload', RECEIPT_UPLOAD_POLICY.perMinute);
  const portalRouteDeps: PortalRouteDependencies = {
    store,
    registerBusinessTeam: deps.registerBusinessTeam ?? null,
    teamRoster: deps.teamRoster ?? null,
    receiptUploadLimiter,
    identityVault: clientIdentityVault,
    // MUT-2322: archiving a customer ends its collections, with their events.
    serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger),
    attachments: { storage: deps.attachments ?? null, urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900, scanning: scanOn },
    fxRates: deps.fxRates ?? null,
    // MUT-1515: the owner's bell row, written beneath the preparer's guard.
    budgetReady: budgetReadyNotice(deps.store),
    budgetOfficeName: (organizationId, userId) => officeNameFor(deps.store, organizationId, userId),
    terms,
    billing: true,
    // MUT-735 (ADR-281): the hosted server meters issued documents and scans.
    metering: true,
    receiptsLibrary: deps.receiptsLibrary ?? false,
    storedBooks: deps.generalLedger ? (organizationId, range) => uniformFileLedgerOf(deps.store, organizationId, range) : null,
    ledgerClose: deps.generalLedger ? ledgerClose(deps.store, deps.logger) : null,
    logger: deps.logger,
    // MUT-507: where the invoice inbox is mounted (below, under the same condition).
    issuingDevices: true,
    issuedElsewhereLinks: Boolean(deps.invoiceInbox && deps.receiptReading && deps.attachments),
    // MUT-1435: the mailer, the pepper that signs links and where they point; sending itself is dark behind DOCUMENT_SEND.
    documentSend: { enabled: deps.documentSend ?? false, mailer, pepper: sessions.pepper, linkOrigin: sessions.portalOrigin ?? null, limiter: deps.documentSendLimiter ?? limiterFor('documentSend', DOCUMENT_SEND_POLICY.perProfilePerHour, 3_600_000), dailyPersonLimiter: deps.documentSendDailyPersonLimiter ?? limiterFor('documentSendPersonDay', DOCUMENT_SEND_POLICY.perPersonPerDay, 86_400_000), dailyAccountLimiter: deps.documentSendDailyAccountLimiter ?? limiterFor('documentSendAccountDay', DOCUMENT_SEND_POLICY.perAccountPerDay, 86_400_000), onDailyCap: (scope, info) => reporter.captureMessage('warning', 'document_send_daily_cap', { scope, organizationId: info.organizationId }), sms: deps.documentSms ?? null },
    review: reviewSources,
    // MUT-571/572: hosted only, like the PDF.
    taxAuthority: deps.taxAuthority ? { ...deps.taxAuthority, store, alerts: securityAlerts } : null,
    manualAllocationUrl: deps.manualAllocationUrl ?? null,
    // MUT-736: whether a paid plan can be bought here (the Upgrade on a PLAN_LIMIT refusal).
    planCheckout: canBuyPlan,
    portalOrigin: sessions.portalOrigin ?? null,
    servesPortal: Boolean(deps.portal),
    // MUT-647: the receipts reader fills an invoice issued elsewhere, where it is configured.
    ocr: deps.receiptReading?.ocr ?? null,
    uniformFileSoftware: deps.uniformFileSoftware ?? null,
    representativeRates: deps.representativeRates ?? null,
    // MUT-640: hosted only; the signed-out portal's local app passes none.
    issuedPdf: {
      render: (doc, options) => renderIssuedDocumentPdf(doc, { ...options, iqr: { appRegId: deps.uniformFileSoftware?.registrationNumber ?? null } }, { lookV2: deps.documentLookV2 === true, pageLayout: deps.documentLookV2 === true && deps.pageLayout === true }),
      sign: deps.documentSigner ? (doc, pdf, signedAt, options) => deps.documentSigner!.sign(pdf, signatureDetailsOf(doc, signedAt), options) : null,
      signingFailed: ({ organizationId, documentId, error }) => deps.logger.error({ organizationId, documentId, err: error, signer: deps.documentSigner?.kind }, 'issued document could not be signed; nothing was sent'),
      logoPrints,
      logoFailed: ({ organizationId, documentId, error }) => deps.logger.warn({ organizationId, documentId, err: error }, 'issued document printed without its logo'),
    },
  };
  // MUT-1795 (ADR-635): the official rates the VAT at risk converts foreign VAT at; null while VAT_AT_RISK_ENABLED is off.
  const vatAtRiskRates: VatAtRiskRates = deps.vatAtRisk ? { store: deps.store, url: deps.representativeRates?.url ?? null, timeoutMs: deps.representativeRates?.timeoutMs ?? 5000, attempts: new Map(), logger: deps.logger, now } : null;
  // MUT-1135, MUT-1448 (ADR-480): Needs receipt, on whatever BANK_STATEMENTS says, before the expenses routes so
  // `needs-receipt` is never read as an expense id.
  app.route('/', needsReceiptRoutes(store, vatAtRiskRates ? { rates: vatAtRiskRates } : null));
  // MUT-1651 (ADR-497): Income's Without document bucket, before the income routes so `without-document` is never read as an income id.
  app.route('/', incomeWithoutDocumentRoutes(store));
  // MUT-2386 (ADR-730): Income with the amounts no document stands for; before the income routes, as above.
  app.route('/', incomeAmountRoutes(store));
  // MUT-1060: the books check's report, always in the contract; the dark-launch table answers 404 while BOOKS_CHECK is off.
  // FX rates are read and cached on the store beneath the guard.
  app.route('/', booksCheckRoutes(store, { fx: deps.booksCheck?.fx ? { store: deps.store, ...deps.booksCheck.fx } : null, logger: deps.logger, scanning: scanOn, clientIdentity: Boolean(deps.clientIdentity), paidWithSince: deps.booksCheck?.paidWithSince ?? null, writeOff: deps.writeOff ?? true, form101: deps.payroll ? { payroll: deps.store.payroll, form101: deps.payroll.form101 ? deps.store.form101 : null } : null, vatAtRisk: vatAtRiskRates ? { rates: vatAtRiskRates } : null, reconcile: deps.booksReconcile ?? false, ledger: deps.generalLedger ? deps.store.generalLedger : null, opensPayroll: async (userId, organizationId, officeOn) => (await payrollGrantOf(deps.store, userId, organizationId, officeOn)) !== null }));
  for (const route of PORTAL_ROUTES) app.route('/', route(portalRouteDeps));
  // MUT-325: signed in only, so outside PORTAL_ROUTES; signed out, Your data writes the same file from this device.
  app.route('/', recordsExportRoutes(store, { storage: deps.attachments ?? null, scanning: scanOn, logger: deps.logger, threads: accountantThreadsOn }));
  // MUT-314 (ADR-248): period downloads. The stream is public (the ticket is its credential); it re-checks access and
  // writes its audit row on the base store, and reads the rows through the guard.
  app.route(
    '/',
    periodDownloadRoutes({
      documentsJob: documentsZipJob,
      documentsDirectMaxSeconds: deps.documentsZipDirectMaxSeconds,
      store,
      baseStore: deps.store,
      settings: sessions,
      services: downloadServices,
      storage: deps.attachments ?? null,
      scanning: scanOn,
      accountantAccess,
      accountantPlan,
      shareLinks: deps.shareLinks ?? false,
      // MUT-1170: the documents zip's signed copies, the same renderer and signer as the issuing routes.
      issuedPdf: portalRouteDeps.issuedPdf ?? null,
      vatDetailed: deps.vatDetailedReport ?? false,
      logger: deps.logger,
    }),
  );
  // MUT-665: the statement PDF and live statement links. Hosted only (pdfmake), so outside PORTAL_ROUTES; the public page
  // reads on the base store, like the share links' visitor routes.
  app.route(
    '/',
    statementRoutes({
      store,
      baseStore: deps.store,
      settings: sessions,
      render: statementRenderer(deps.documentLookV2 === true),
      createLimiter: deps.statementLinkCreateLimiter ?? limiterFor('statementLinkCreate', STATEMENT_LINK_CREATE_POLICY.perUserPerHour, 3_600_000),
      viewIpLimiter: deps.statementLinkViewIpLimiter ?? limiterFor('statementLinkViewIp', STATEMENT_LINK_VIEW_IP_POLICY.perIpPerMinute),
      // MUT-2274: the page's beacon (pay_page_opened, pay_method_used).
      events: deps.serverEvents ?? loggedServerEvents(deps.logger),
    }),
  );
  // MUT-2007: saved items for document lines (SAVED_ITEMS).
  app.route('/', savedItemRoutes(store));
  // MUT-2274 (HOW_TO_PAY, or the owner's grant): the business's ways to pay and a customer's choice.
  app.route('/', payMethodRoutes(store));
  // MUT-2258 (ADR-661): the review desk: the reviewer's own (404 unless `review_desk` is on for him and he holds the role),
  // the operator console's (under operatorGate) and the agents' (admin token). Hosted only: the signed-out portal never mounts them.
  app.route('/', reviewRoutes({ store, baseStore: deps.store, websiteOrigin: deps.websiteOrigin ?? null }));
  // MUT-2006: customer reminders (CUSTOMER_REMINDERS): drafts, the record, Undo and the history.
  app.route(
    '/',
    customerReminderRoutes({
      store,
      settings: sessions,
      draftLimiter: deps.customerReminderDraftLimiter ?? limiterFor('customerReminderDraft', REMINDER_DRAFT_POLICY.perUserPerHour, 3_600_000),
      events: deps.serverEvents ?? loggedServerEvents(deps.logger),
    }),
  );
  // MUT-2322 (COLLECTIONS): the policy, sequences, the next step and the contact log.
  app.route(
    '/',
    collectionRoutes({
      store,
      events: deps.serverEvents ?? loggedServerEvents(deps.logger),
      storage: deps.attachments ?? null,
      uploadTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900,
      // MUT-2333: the case file carries signed copies of the overdue documents, and is made ten times an hour per person.
      issuedPdf: portalRouteDeps.issuedPdf ?? null,
      caseFileLimiter: deps.caseFileLimiter ?? limiterFor('caseFile', CASE_FILE_POLICY.perUserPerHour, 3_600_000),
      logger: deps.logger,
      ...(deps.caseFileLimits ? { caseFileLimits: deps.caseFileLimits } : {}),
      statementLookV2: deps.documentLookV2 === true,
    }),
  );
  // MUT-2545 (ADR-764): the quotes page, a quote's rounds and the quotes not sent yet; hosted only, 404 while QUOTES is off.
  app.route('/', quotesRoutes(store));
  // MUT-2010 (QUOTE_ACCEPT): a quote's public link and its acceptance. Hosted only (no quotes signed out), so outside
  // PORTAL_ROUTES; the public page reads on the base store, like the statement links' visitor routes.
  app.route(
    '/',
    quoteLinkRoutes({
      store,
      baseStore: deps.store,
      settings: sessions,
      issuedPdf: portalRouteDeps.issuedPdf ?? null,
      viewLimiter: limiterFor('quoteLinkView', QUOTE_LINK_POLICY.viewsPerTokenPerMinute),
      acceptLimiter: limiterFor('quoteLinkAccept', QUOTE_LINK_POLICY.acceptsPerHour, 3_600_000),
      createLimiter: limiterFor('quoteLinkCreate', QUOTE_LINK_POLICY.createsPerUserPerHour, 3_600_000),
      eventPush,
      mailer,
      events: loggedQuoteLinkEvents(deps.logger),
      logger: deps.logger,
    }),
  );
  // MUT-2012 (BUSINESS_PAPERS): business papers, signed in only (outside PORTAL_ROUTES: local mode has no file scan); the
  // visitor's page and the daily sweep on the base store.
  // MUT-2398: the office's document types come from Makhzan where it is configured, else from the stand-in (development, QA).
  const documentTypes = deps.documentTypes ?? (deps.makhzan ? makhzanDocumentTypes(deps.makhzan.client) : null);
  const documentRequests = deps.makhzan && documentTypes ? new DocumentRequests({ store: deps.store, client: deps.makhzan.client, library: documentTypes, storage: deps.attachments ?? null, logger: deps.logger, now, events: deps.serverEvents ?? loggedServerEvents(deps.logger), tellClient: clientAnswersOn ? createClientTeller({ store: deps.store, eventPush, logger: deps.logger, now, billingGate: deps.billingGate ?? false, offices: answeredOffices }) : null, tellOffice: createOfficeTeller({ ...officeAccess, eventPush, logger: deps.logger, now }) }) : null;
  app.route('/', businessPaperRoutes({ store, baseStore: deps.store, library: documentTypes, logger: deps.logger, storage: deps.attachments ?? null, settings: sessions, uploadTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900 }));
  // MUT-2617: the card states of the portal's Business page, each part behind that card's own rule.
  app.route('/', businessSummaryRoutes(store));
  app.route(
    '/',
    businessPaperLinkRoutes({
      baseStore: deps.store,
      storage: deps.attachments ?? null,
      settings: sessions,
      viewLimiter: limiterFor('businessPaperLinkView', PAPER_LINK_VIEWS_PER_MINUTE),
      eventPush,
      events: loggedBusinessPaperEvents(deps.logger),
      logger: deps.logger,
      enabled: deps.businessPapers ?? false,
    }),
  );
  const billingTaxes = deps.billingTaxes ?? NO_BILLING_TAXES;
  const billingLimiter = deps.billingSessionLimiter ?? limiterFor('billingSession', BILLING_SESSION_POLICY.perMinute);
  // MUT-362: signed in only and person-level, so outside PORTAL_ROUTES (the signed-out portal has no billing).
  app.route(
    '/',
    billingRoutes(store, {
      checkout: deps.stripe?.checkoutGateway ?? null,
      countries: deps.billingCountries ?? BILLING_COUNTRIES,
      taxes: billingTaxes,
      limiter: billingLimiter,
      portalOrigin: sessions.portalOrigin,
      logger: deps.logger,
      ...(deps.offers ? { offers: deps.offers } : {}),
      plan: deps.stripe?.planGateway ?? null,
      accountantAccess,
      paymentsOpen,
      planSales,
    }),
  );
  // MUT-531/532: changing one's own plan (switch, pause, cancel, the stay offer), person-level like the rest of Billing.
  // One limiter for every billing press.
  app.route(
    '/',
    billingPlanRoutes(store, {
      checkout: deps.stripe?.checkoutGateway ?? null,
      plan: deps.stripe?.planGateway ?? null,
      paymentsOpen,
      limiter: billingLimiter,
      logger: deps.logger,
      ...(deps.offers ? { offers: deps.offers } : {}),
    }),
  );
  // MUT-734 (ADR-291): changing between plans, behind PLAN_CHECKOUT, sharing the billing limiter.
  app.route(
    '/',
    billingPlanChangeRoutes(store, {
      checkout: deps.stripe?.checkoutGateway ?? null,
      plan: deps.stripe?.planGateway ?? null,
      planSales,
      limiter: billingLimiter,
      logger: deps.logger,
      mailer,
      settings: sessions,
      ...(deps.offers ? { offers: deps.offers } : {}),
    }),
  );
  // MUT-733 (ADR-293): the once-ever over-cap gift.
  app.route('/', billingGiftRoutes(store));
  // MUT-731 (ADR-284): the person's Starter choices (continue free, the active business, the trial step shown).
  app.route('/', billingStarterRoutes(store));
  // MUT-2630 / MUT-2634: Billing by business, and its pack switches.
  app.route('/', billingBusinessesRoutes(store, { engine: deps.billingEngine?.engine ?? null, paymentsOpen }));
  // MUT-950: the plans' limits (public) and the person's "seen" cursor for their changes. MUT-365: with their prices and launch offer.
  app.route(
    '/',
    plansRoutes(store, { checkout: deps.stripe?.checkoutGateway ?? null, paymentsOpen, planSales, logger: deps.logger, taxes: billingTaxes, ...(deps.offers ? { offers: deps.offers } : {}) }),
  );
  // MUT-441: the server's reader, on the unguarded store (a job, and the uploader's grant, act for no principal).
  // MUT-1009: the AI fallback's phase of the same job, only where RECEIPT_AI is on and a model is configured.
  const aiLimitEvents = deps.aiLimitEvents ?? loggedAiLimitEvents(deps.logger);
  const receiptAiReader =
    deps.receiptReading && deps.attachments && deps.receiptAi && deps.receiptAiModel
      ? createReceiptAiReader({
          store: deps.store,
          storage: deps.attachments,
          ocr: deps.receiptReading.ocr,
          dispatcher: deps.receiptReading.dispatcher,
          logger: deps.logger,
          now,
          model: deps.receiptAiModel,
          flagOn: true,
          ...(deps.receiptAiEvents ? { events: deps.receiptAiEvents } : {}),
          limitEvents: aiLimitEvents,
        })
      : null;
  // MUT-1061 (BOOKS_CHECK): a batch's books check runs once its reads have ended, in its own job, beneath the guard.
  const booksCheckDispatcher = deps.booksCheck ? (deps.booksCheck.dispatcher ?? new InlineDispatcher()) : null;
  const booksCheckBatch: BooksCheckBatchDeps | null =
    deps.booksCheck && booksCheckDispatcher
      ? { store: deps.store, ledger: deps.generalLedger ? deps.store.generalLedger : null, paidWithSince: deps.booksCheck.paidWithSince ?? null, vatAtRisk: vatAtRiskRates ? { store: deps.store, rates: vatAtRiskRates } : null, paymentPairs: deps.store, reconcile: { store: deps.store, on: deps.booksReconcile ?? false }, writeOff: deps.writeOff ?? true, form101: deps.payroll ? { payroll: deps.store.payroll, form101: deps.payroll.form101 ? deps.store.form101 : null } : null, taxIdentities: deps.clientIdentity ? deps.store.taxIdentities : null, dispatcher: booksCheckDispatcher, fx: deps.booksCheck.fx ? { store: deps.store, ...deps.booksCheck.fx, logger: deps.logger, now } : null, logger: deps.logger, now }
      : null;
  if (booksCheckBatch && booksCheckDispatcher instanceof InlineDispatcher) booksCheckDispatcher.bind((runId) => runBatchJob(booksCheckBatch, runId));
  const chequeStorage = deps.attachments;
  const receiptReader =
    deps.receiptReading && deps.attachments
      ? createReceiptReader({
          store: deps.store,
          storage: deps.attachments,
          ocr: deps.receiptReading.ocr,
          dispatcher: deps.receiptReading.dispatcher,
          logger: deps.logger,
          now,
          ai: receiptAiReader,
          // MUT-2018: the iQR reader, dark (IQR_READER, or the profile owner's `iqr_reader` grant).
          iqrReader: deps.iqrReader ?? false,
          // MUT-1483: an emailed cheque is filed by its direction while CHEQUES is on.
          chequeIntake: deps.cheques && chequeStorage ? (receipt, lines, bytes) => fileEmailedCheque({ store: deps.store, storage: chequeStorage, ...(deps.chequeDirectionThresholds ? { thresholds: deps.chequeDirectionThresholds } : {}), now, onFiled: (e) => deps.logger.info({ event: 'cheque_filed', ...e }, 'cheque_filed') }, receipt, lines, bytes) : null,
          onRead: (read) => sendReceiptsReady({ store: deps.store, eventPush }, read, now()),
          ...(booksCheckBatch ? { settled: (receiptId: string) => afterReceiptSettled(booksCheckBatch, receiptId), afterSweep: () => sweepBatches(booksCheckBatch).catch(() => 0) } : {}),
        })
      : null;
  if (receiptReader && deps.receiptReading?.dispatcher instanceof InlineDispatcher) deps.receiptReading.dispatcher.bind((id, phase) => (phase === 'ai' ? receiptReader.readAi(id) : phase === 'hash' ? receiptReader.readHash(id) : receiptReader.readOne(id)));
  const receiptThumbnailer =
    deps.receiptThumbnails && deps.attachments
      ? createReceiptThumbnailer({ store: deps.store, storage: deps.attachments, dispatcher: deps.receiptThumbnails.dispatcher, render: deps.receiptThumbnails.render, logger: deps.logger, now, enabled: true, scanning: scanOn })
      : null;
  if (receiptThumbnailer && deps.receiptThumbnails?.dispatcher instanceof InlineDispatcher) deps.receiptThumbnails.dispatcher.bind((id) => receiptThumbnailer.make(id));
  app.route('/', receiptReadingRoutes({ reader: receiptReader, thumbnails: receiptThumbnailer, verifier: deps.receiptReadVerifier ?? null }));
  // MUT-1061: the batch job, on the read queue's OIDC (404 while BOOKS_CHECK is off: the dark-launch table).
  app.route('/', booksCheckJobRoutes({ batch: booksCheckBatch, verifier: deps.receiptReadVerifier ?? null }));
  // MUT-1073 (epic MUT-1067, ADR-390): receipts@mtb3a.cloud's intake, on the unguarded store (a job acts for no principal).
  // Always mounted, like the Resend webhook: unconfigured, the webhook and its jobs answer 503 (404 while the flag is off).
  const inbound = deps.inboundEmail ?? { secret: null, dispatcher: null, production: true };
  // MUT-1088: one box for the intake (seals) and GET /v1/receipt-email (opens).
  const gmailConfirmations = new GmailConfirmationBox(inbound.gmailConfirmationSecret ?? `pepper:${sessions.pepper}`);
  const inboundPipeline: Omit<InboundPipelineDeps, 'storage'> = {
    store: deps.store,
    resolveTxt: inbound.resolveTxt ?? systemResolver(),
    config: emailReceipts,
    accountantAccess,
    moneyRights: malafatMoneyRights,
    autoForward: inbound.autoForward ?? true,
    gmailConfirmations,
    receiptsLink: inbound.receiptsLink ?? (sessions.portalOrigin ? `${sessions.portalOrigin.replace(/\/+$/, '')}/expenses/receipts` : null),
    reading: receiptReader,
    mailer,
    plansLink: inbound.plansLink ?? (sessions.portalOrigin ? `${sessions.portalOrigin.replace(/\/+$/, '')}/plans` : null),
    paymentsOpen,
    logger: deps.logger,
    reportError: (err) => reporter.captureException(err),
    now,
    ...(inbound.renderBody ? { renderBody: inbound.renderBody } : {}),
  };
  // MUT-1297 (ADR-458): invoice copies' intake. The invoice reader is made further down (with the inbox's routes), so
  // the read ask is looked up when a copy files.
  let invoiceReaderRef: InvoiceReader | null = null;
  const invoiceCopiesDeps: Omit<InvoiceCopiesDeps, 'storage'> = {
    store: deps.store,
    resolveTxt: inboundPipeline.resolveTxt,
    on: invoiceCopiesOn,
    forAll: deps.invoiceInbox?.forAll ?? false,
    requestRead: () => {
      const reader = invoiceReaderRef;
      return reader ? (record) => reader.requested(record) : null;
    },
    mailer,
    arrived: createArrivalNotice({ store: deps.store, eventPush, logger: deps.logger }),
    plansLink: inboundPipeline.plansLink,
    paymentsOpen,
    logger: deps.logger,
    reportError: inboundPipeline.reportError,
    now,
    ...(inbound.renderBody ? { renderBody: inbound.renderBody } : {}),
  };
  /** MUT-1073: an upgrade files the payer's held mail at once (the Stripe sync's plan-change path). */
  const releaseHeldFor = async (payerUserId: string) => (deps.attachments && emailReceipts.on ? releaseHeldEmails({ ...inboundPipeline, storage: deps.attachments }, { subjectKey: userSubjectKey(payerUserId) }) : null);
  app.route(
    '/',
    receiptEmailInboundRoutes({
      secret: inbound.secret,
      storage: deps.attachments ?? null,
      dispatcher: inbound.dispatcher,
      verifier: inbound.verifier ?? deps.receiptReadVerifier ?? null,
      pipeline: inboundPipeline,
      copies: invoiceCopiesDeps,
      // MUT-1242 (ADR-477): the support desk's mail rides the same door.
      support: { store: deps.store, notifier: supportNotifier, events: supportEvents, limits: supportCaps, resolveTxt: inboundPipeline.resolveTxt, logger: deps.logger, enabled: deps.supportDesk ?? false, origin: (sessions.portalOrigin ?? '').replace(/\/+$/, ''), now },
      ipLimiter: inbound.ipLimiter ?? limiterFor('inboundWebhookIp', INBOUND_WEBHOOK_POLICY.ipPerMinute),
      trustedProxyHops: sessions.trustedProxyHops,
      ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}),
      ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}),
      production: inbound.production,
      logger: deps.logger,
    }),
  );
  // MUT-2009 (ADR-671): import customers and suppliers from a file; hosted only (outside PORTAL_ROUTES, the file is scanned by the server), 404 while CONTACT_IMPORT is off.
  app.route('/', contactImportRoutes(deps.store, { storage: deps.attachments ?? null, scanner: deps.attachmentScanner ?? null, logger: deps.logger }));
  // MUT-2211 (ADR-672): export a list as CSV or Excel, reading the list's own route; hosted only, 404 while LIST_EXPORT is off.
  app.route('/', listExportRoutes(deps.store, { storage: deps.attachments ?? null, settings: sessions, fetchSelf: (request) => Promise.resolve(app.fetch(request)), ...(deps.listExportMaxRows ? { maxRows: deps.listExportMaxRows } : {}) }));
  // MUT-791: statements, read on the same OCR service; hosted only (outside PORTAL_ROUTES), and only where turned on.
  if (statementsOn && deps.bankStatements && deps.receiptReading && deps.attachments) {
    const statementAi = deps.statementAi ? { model: deps.statementAi.model, flagOn: deps.receiptAi === true, events: deps.statementAi.events ?? loggedStatementAiEvents(deps.logger), limitEvents: aiLimitEvents } : null;
    const agentReviewEvents = deps.serverEvents ?? loggedServerEvents(deps.logger);
    const statementReader = createStatementReader({ store: deps.store, storage: deps.attachments, ocr: deps.receiptReading.ocr, dispatcher: deps.bankStatements.dispatcher, logger: deps.logger, now, onAgentReviewExpired: () => agentReviewEvents.emit('claude_review_expired', {}), ...(statementAi ? { ai: statementAi } : {}) });
    if (deps.bankStatements.dispatcher instanceof InlineDispatcher) deps.bankStatements.dispatcher.bind((id) => statementReader.readOne(id));
    app.route('/', bankStatementRoutes(store, { storage: deps.attachments, reader: statementReader, verifier: deps.receiptReadVerifier ?? null, logger: deps.logger, render: deps.receiptThumbnails?.render ?? null, agentReviews: agentReviewsOn ? { events: agentReviewEvents, push: createAgentReviewPush({ store: deps.store, eventPush, logger: deps.logger }) } : null }));
  }
  // MUT-507: the invoice inbox, read on the same OCR service; hosted only (outside PORTAL_ROUTES), and only where turned on.
  if (deps.invoiceInbox && deps.receiptReading && deps.attachments) {
    // Slice 6 (ADR-371): the AI fallback's phase of the same job, where RECEIPT_AI is on and a model is configured, as for receipts.
    const invoiceAi = deps.receiptAi && deps.receiptAiModel ? { model: deps.receiptAiModel } : null;
    const invoiceReader = createInvoiceReader({ store: deps.store, storage: deps.attachments, ocr: deps.receiptReading.ocr, dispatcher: deps.invoiceInbox.dispatcher, logger: deps.logger, now, ai: invoiceAi });
    invoiceReaderRef = invoiceReader;
    const copiesStorage = deps.attachments;
    // MUT-1297: the copies upkeep rides the invoice sweep (held mail can wait while INVOICE_COPIES is off; it expires).
    const copiesUpkeep = async () => {
      const summary = await invoiceCopiesUpkeep({ ...invoiceCopiesDeps, storage: copiesStorage });
      if (Object.values(summary).some((n) => n > 0)) deps.logger.info({ event: 'invoice_copies_upkeep', ...summary }, 'invoice copies upkeep');
    };
    if (deps.invoiceInbox.dispatcher instanceof InlineDispatcher) deps.invoiceInbox.dispatcher.bind((id, phase) => (phase === 'ai' ? invoiceReader.readAi(id) : invoiceReader.readOne(id)));
    app.route(
      '/',
      incomeInvoiceRoutes(store, { storage: deps.attachments, reader: invoiceReader, verifier: deps.receiptReadVerifier ?? null, uploadLimiter: receiptUploadLimiter, scanning: scanOn, urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900, receiptsLibrary: deps.receiptsLibrary ?? false, forAll: deps.invoiceInbox.forAll ?? false, upkeep: copiesUpkeep }),
    );
    // MUT-1297 (ADR-458): the copies address's settings, beside the inbox, only where INVOICE_COPIES is on.
    if (invoiceCopiesOn) app.route('/', invoiceCopiesRoutes(store, { forAll: deps.invoiceInbox.forAll ?? false }));
  }
  // MUT-1490: To review's re-route and bulk confirm copy files inside the bucket: hosted only, outside PORTAL_ROUTES (404 while REVIEW_INBOX is off, the dark-launch table).
  if (deps.attachments) {
    app.route('/', reviewActionRoutes(store, deps.store, { storage: deps.attachments, urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900, scanning: scanOn, receiptsLibrary: deps.receiptsLibrary ?? false, invoiceInbox: deps.invoiceInbox && deps.receiptReading ? (deps.invoiceInbox.forAll ? 'all' : 'granted') : 'off' }));
  }
  // MUT-2547 (ADR-762): Unassigned, hosted only like To review's writes (files are copied and removed).
  if (deps.attachments) {
    app.route('/', unassignedRoutes({ store, rawStore: deps.store, storage: deps.attachments, urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900, scanning: scanOn, receiptsLibrary: deps.receiptsLibrary ?? false, invoiceInbox: deps.invoiceInbox && deps.receiptReading ? (deps.invoiceInbox.forAll ? 'all' : 'granted') : 'off' }));
  }
  // MUT-642: the registry lookup calls data.gov.il, so it's hosted only, outside PORTAL_ROUTES.
  app.route('/', businessLookupRoutes({ registry: deps.registry ?? null, limiter: deps.businessLookupLimiter ?? limiterFor('businessLookup', 30) }));
  // MUT-308 (ADR-360): bills are a firm feature and a device never has a firm (B308-16), so hosted only, outside PORTAL_ROUTES.
  app.route('/', billRoutes(store));
  // MUT-1800 (ADR-529): hosted only, as every bills route (dark-launched above).
  app.route('/', supplierCreditRoutes(store));
  // MUT-313: the VAT summary reads bills (a firm feature, never on a device), so hosted only, outside PORTAL_ROUTES.
  app.route('/', vatSummaryRoutes(store));
  // MUT-255 (decision P1): the receipts library is hosted only, so outside PORTAL_ROUTES; signed-out local mode has none.
  // MUT-389: and only where RECEIPTS_LIBRARY turns it on.
  if (deps.receiptsLibrary) {
    app.route(
      '/',
      receiptRoutes(store, {
        storage: deps.attachments ?? null,
        scanning: scanOn,
        urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900,
        uploadLimiter: receiptUploadLimiter,
        reading: receiptReader,
        booksCheck: Boolean(deps.booksCheck),
        // MUT-1336: the selection zip's mint shares the period downloads' limits, budget and ticket.
        zip: { services: downloadServices, pepper: sessions.pepper },
      }),
    );
  }
  // MUT-1478 (CHEQUES): reading a cheque from a photo. Hosted only (signed-out local mode has no reader), outside PORTAL_ROUTES; 404 before authentication while CHEQUES is off (the dark-launch table).
  if (deps.receiptReading && deps.attachments) app.route('/', chequeReadRoutes({ store, rawStore: deps.store, storage: deps.attachments, ocr: deps.receiptReading.ocr, model: deps.receiptAi ? (deps.receiptAiModel ?? null) : null, limitEvents: aiLimitEvents }));
  // Outside PORTAL_ROUTES on purpose: the signed-out portal's backend fetches it over the network, and must never serve it itself.
  app.route('/', publicFxRateRoutes({ rates: deps.fxRates ?? null, ipLimiter: deps.publicFxIpLimiter ?? limiterFor('publicFxIp', PUBLIC_FX_POLICY.ipPerMinute), trustedProxyHops: sessions.trustedProxyHops, ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}), ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}) }));
  app.route('/', adminRoutes({ store, adminToken: deps.adminToken, keyEnvironment: deps.keyEnvironment, requireFirmOwner: deps.requireFirmOwner }));
  app.route('/', adminOAuthClientRoutes({ store, logger: deps.logger, issuer: sessions.portalOrigin ?? null, localHttp: deps.oauthClientLocalHttp ?? false }));
  app.route('/', adminUserRoutes({ store, logger: deps.logger, sessions, terms, reporter, mailer, alerts: securityAlerts, push: deps.push ?? DISABLED_PUSH, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger) }));
  // MUT-1151 (ADR-420): the incident register and the two-step coverage list.
  app.route('/', adminSecurityRoutes({ store, logger: deps.logger }));
  // MUT-367: the signup review queue (operator; the store guard refuses every principal, as for accountSetup).
  app.route('/', adminSignupReviewRoutes({ store, mailer, logger: deps.logger, settings: sessions, supportAddress: signupReview.supportAddress, openSignup, welcomeMail }));
  // MUT-2898: what a business kept in the Team service before it had a record here.
  const carryTeamDetails = deps.teamOrganizations ? createCarryTeamDetails({ store: deps.store, client: deps.teamOrganizations, now, live: deps.invoicingJurisdictions ?? DEFAULT_LIVE_JURISDICTIONS, prints: logoPrints, logger: deps.logger }) : null;
  // MUT-459 (ADR-212): the portal's operator console. The unguarded base store, as /admin's: the store guard refuses
  // `operator` methods to every principal, and these routes reach them only through operatorGate.
  app.route('/', partnerProvisioningRoutes(deps.store, {
    vault: deps.clientIdentity?.vault ?? null,
    person: { verifier: deps.identityVerifier ?? null, account: { passwordHasher, pepper: sessions.pepper, partnerProgram, signup: accountStart }, registerTeam: deps.registerBusinessTeam ?? null, organizations: deps.teamOrganizations ?? null, carryDetails: carryTeamDetails && ((input) => carryWithin(carryTeamDetails, input, deps.logger)) },
  }));
  // MUT-1751 (ADR-519): one answer for every app, with the switches the product's own gates read. Beneath the guard: the routes decide who asks.
  const entitlements = new EntitlementService(deps.store, {
    invoicingForAll: deps.invoicingForAll ?? false,
    malafatFirmIssuing: deps.malafatFirmIssuing ?? false,
    agentAccessForAll: deps.agentAccessForAll ?? false,
    invoiceInbox: invoiceInboxOn ? (deps.invoiceInbox?.forAll ? 'all' : 'granted') : 'off',
    emailReceipts: emailReceipts.on ? (emailReceipts.allPaid ? 'all' : 'granted') : 'off',
    accountantAccess,
  });
  app.route('/', entitlementRoutes({ store, service: entitlements }));
  // MUT-1783 (ADR-519 d7): the partner outbox, sent as well as read.
  const webhooksOn = deps.partnerWebhooks?.on ?? false;
  const webhookSecrets = webhookBox(sessions.pepper);
  const webhooks = new WebhookDelivery({ store: deps.store, box: webhookSecrets, logger: deps.logger, now, ...(deps.partnerWebhooks?.post ? { post: deps.partnerWebhooks.post } : {}) });
  // MUT-2431 (ADR-780): months of hours from an HR app, on the store beneath the guard. Off, no route or job reaches it.
  const payrollHours = new PayrollHoursService({
    store: deps.store,
    sealer: deps.payrollHours?.sealer ?? new HoursSealer(`pepper:${sessions.pepper}`),
    officeOn: Boolean(deps.accountantOffice),
    scanning: scanOn,
    announce: webhooksOn ? (organizationId) => webhooks.soon(organizationId) : null,
    logger: deps.logger,
  });
  app.route('/', partnerWebhookRoutes({ store: deps.store, box: webhookSecrets, delivery: webhooks, on: webhooksOn, entitlements: deps.entitlementsApi ? entitlements : null, payrollHours: payrollHoursOn ? (at, goOn) => payrollHours.tell({}, at, goOn) : undefined, logger: deps.logger }));
  // MUT-1782: an app switches on what it sells; the operator anything that is sold.
  app.route('/', entitlementGrantRoutes({ store, baseStore: deps.store, service: entitlements, announce: webhooksOn ? (organizationId) => webhooks.soon(organizationId) : null }));
  app.route('/', partnerEntitlementsRoutes(deps.store, deps.entitlementsApi ? entitlements : null));
  const partnerBearerOptions = { store: deps.store, environment: deps.keyEnvironment, rateLimiter: deps.rateLimiter, sessions, devices: partnerDevices, delegation: { service: oauthService, on: malafatDelegation } };
  // MUT-1970 (ADR-557): a connected profile's business identity, read and written by partner apps, and their change feed.
  app.route('/', partnerBusinessIdentityRoutes({ store: deps.store, vault: deps.clientIdentity?.vault ?? null, tokens: deps.partnerServiceTokens ?? {}, logoPrints: portalRouteDeps.issuedPdf?.logoPrints ?? null, bearer: partnerBearerOptions, portalOrigin: sessions.portalOrigin, beforeFeed: payrollHoursOn ? (provider, at) => payrollHours.tell({ provider }, at) : undefined }));
  // MUT-2505 / MUT-2506: the business setup, per section, for the setup page and connected apps (BUSINESS_SETUP, 404 while off).
  app.route('/', partnerSetupRoutes(deps.businessSetup
    ? { ...deps.businessSetup, store: deps.store, tokens: deps.partnerServiceTokens ?? {}, now, pepper: sessions.pepper, vault: deps.payroll?.vault ?? new IdNumberVault(`pepper:${sessions.pepper}`, sessions.pepper), identityVault: clientIdentityVault, logoPrints: portalRouteDeps.issuedPdf?.logoPrints ?? null, paperFiles: deps.attachments ?? null, paperLibrary: documentTypes, revealLimiter: limiterFor('setupIdReveal', ID_REVEAL_POLICY.max, ID_REVEAL_POLICY.windowMs), accountants: accountantAccess ? { settings: sessions, inviteLimiter: deps.accountantInviteLimiter ?? limiterFor('accountantInvite', ACCOUNTANT_INVITE_POLICY.perUserPerHour, 3_600_000), maxPerProfile: deps.accountantsPerProfileMax ?? ACCOUNTANTS_PER_PROFILE_DEFAULT, mailer, logger: deps.logger } : null }
    : null));
  // MUT-1290 (ADR-565): partner apps post business events into a connected profile's books (GENERAL_LEDGER, 404 while off).
  app.route('/', partnerLedgerRoutes({ store: deps.store, tokens: deps.partnerServiceTokens ?? {}, bearer: partnerBearerOptions, announce: webhooksOn ? (organizationId) => webhooks.soon(organizationId) : null }));
  // MUT-2431 (ADR-780): an HR app files months of hours to the accountant's office (PAYROLL_HOURS, 404 while off).
  app.route('/', partnerPayrollRoutes({ store: deps.store, tokens: deps.partnerServiceTokens ?? {}, bearer: partnerBearerOptions, service: payrollHours, portalOrigin: sessions.portalOrigin, notice: createHoursNotice({ store: deps.store, eventPush, officeOn: Boolean(deps.accountantOffice), events: deps.serverEvents ?? loggedServerEvents(deps.logger), logger: deps.logger }) }));
  // MUT-2621: the switches the product's own gates read, for the operator's list: on for everyone, or not even by a grant.
  const featureBoard: FeatureBoard = {
    everyone: {
      agent_access: deps.agentAccessForAll ?? false,
      invoicing: deps.invoicingForAll ?? false,
      email_receipts: emailReceipts.on && emailReceipts.allPaid,
      invoice_inbox: invoiceInboxOn && (deps.invoiceInbox?.forAll ?? false),
      saved_items: deps.savedItems ?? false,
      customer_reminders: deps.customerReminders ?? false,
      quote_accept: deps.quoteAccept ?? false,
      business_papers: deps.businessPapers ?? false,
      repeat_documents: deps.repeatDocuments ?? false,
      contact_import: deps.contactImport ?? false,
      list_export: deps.listExport ?? false,
      issued_iqr: deps.issuedIqr ?? false,
      iqr_reader: deps.iqrReader ?? false,
      how_to_pay: deps.howToPay ?? false,
      review_desk: deps.reviewDesk ?? false,
      budget: deps.budget ?? false,
      portal_nav: deps.portalNav ?? false,
    },
    unavailable: new Set<Feature>([
      ...(accountantAccess ? [] : ['accountant_access' as const]),
      ...(partnerProgram.on ? [] : ['partner_program' as const]),
      ...(emailReceipts.on ? [] : ['email_receipts' as const]),
      ...(invoiceInboxOn ? [] : ['invoice_inbox' as const]),
      ...(deps.quotes ? [] : ['quote_accept' as const]),
    ]),
  };
  app.route('/', operatorRoutes({ store: deps.store, featureBoard, mailer, logger: deps.logger, settings: sessions, supportAddress: signupReview.supportAddress, openSignup, welcomeMail, webauthn: deps.webauthn ?? null, reporter, partnerProgram, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger) }));
  // MUT-735 (ADR-281): Operator › Usage, on the same unguarded store behind the same gate.
  app.route('/', operatorUsageRoutes(deps.store));
  // MUT-1108: Operator › Pilot ending.
  app.route('/', operatorPilotEndingRoutes(deps.store, sessions.portalOrigin));
  // MUT-1953 (ADR-556): Operator > Allocation orphans.
  app.route('/', operatorAllocationOrphanRoutes(deps.store));
  // MUT-1112 (ADR-386): Operator › Consents, the anonymous answer counts, on the same unguarded store behind the same gate.
  app.route('/', operatorConsentRoutes(deps.store));
  // MUT-1224 (ADR-442): Operator › Moments, the per-moment switch, on the same unguarded store behind the same gate.
  app.route('/', operatorMomentRoutes({ store: deps.store, logger: deps.logger, settings: momentSettings, switches: momentSwitches }));
  // MUT-2052 (ADR-745): what campaign mail did: the public link door, the daily conversions job, Operator › Mail. Dark while MAIL_LINK_TRACKING is off.
  const mailEvents = deps.serverEvents ?? loggedServerEvents(deps.logger);
  const mailTracking = deps.mailLinkTracking ? mailEvents : null;
  app.route('/', mailMeasurementRoutes({ store: deps.store, settings: sessions, limiter: deps.mailLinkLimiter ?? limiterFor('mailLink', MAIL_LINKS_PER_MINUTE), events: mailEvents, logger: deps.logger, tracking: mailTracking !== null }));
  // MUT-1233: Operator › Product news (draft, preview, Approve, Send), on the same unguarded store behind the same gate.
  app.route('/', operatorProductNewsRoutes({ store: deps.store, mailer, logger: deps.logger, enabled: deps.productNews?.enabled ?? false, hebrew: deps.productNews?.hebrew ?? false, portalOrigin: sessions.portalOrigin, pepper: sessions.pepper, tracking: mailTracking }));
  app.route('/', operatorProvisioningRoutes(deps.store));
  app.route('/', operatorPartnerRoutes({ store: deps.store, settings: sessions, config: partnerProgram, logger: deps.logger }));
  // MUT-735 (ADR-281 §12): the daily usage retention job (/jobs/*, the job token), on the unguarded store.
  app.route('/', usagePruneRoutes({ store: deps.store, logger: deps.logger, storage: deps.attachments ?? null }));
  // MUT-1640 (ADR-742): long work outside the request, and MUT-2407's daily exchange rate (/jobs/*, the job token), on the unguarded store.
  const jobRunner = new JobRunner({ store: deps.store, handlers: {
    ...(deps.generalLedger ? { gl_replay: replayHandler({ store: deps.store, logger: deps.logger, fx: deps.fxHistory ?? null }) } : {}),
    ...(documentsZipJob && deps.attachments ? { documents_zip: documentsZipHandler({ store: deps.store, storage: deps.attachments, issuedPdf: portalRouteDeps.issuedPdf ?? null, scanning: scanOn, logger: deps.logger }) } : {}),
    ...(documentRequests ? { [BATCH_JOB]: batchHandler({ store: deps.store, requests: documentRequests, accountantOffice: deps.accountantOffice ?? false, accountantWrite: deps.accountantWrite ?? false, billingGate: deps.billingGate ?? false }) } : {}),
  }, now, logger: deps.logger, report: (error) => reporter.captureException(error) });
  app.route('/', backgroundRoutes({ store: deps.store, runner: jobRunner, logger: deps.logger, fx: deps.fxHistory ?? null }));
  // MUT-1232 (ADR-444): the nightly moment goals (/jobs/*, the job token), on the unguarded store.
  app.route('/', momentsGoalsJobRoutes({ store: deps.store, logger: deps.logger }));
  // MUT-1230 (ADR-445): the nightly learning job; does nothing while MOMENTS_LEARNING is off.
  app.route('/', momentsLearnJobRoutes({ store: deps.store, logger: deps.logger, settings: momentSettings }));
  // MUT-1233: the monthly product-news send as a job route (the job token); the operator's Send runs the same code. Dark while PRODUCT_NEWS_MAIL is off.
  app.route('/', productNewsSendRoutes({ store: deps.store, mailer, logger: deps.logger, enabled: deps.productNews?.enabled ?? false, hebrew: deps.productNews?.hebrew ?? false, portalOrigin: sessions.portalOrigin, pepper: sessions.pepper, tracking: mailTracking }));
  // MUT-2053 (ADR-745): the weekly guide mail (job + operator), on the unguarded store. Dark while WEEKLY_GUIDE_MAIL is off.
  app.route(
    '/',
    weeklyGuideRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      enabled: deps.weeklyGuideMail ?? false,
      hebrew: deps.productNews?.hebrew ?? false,
      portalOrigin: sessions.portalOrigin,
      pepper: sessions.pepper,
      tracking: mailTracking,
      features: { taxEnvironment: deps.taxAuthority?.client.environment ?? null, ownerInvites: deps.ownerInvites ?? false, emailReceipts },
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
    }),
  );
  // MUT-767 (ADR-300): the daily sweep of unclaimed provisioned accounts, on the unguarded store.
  app.route('/', accountantSweepRoutes({ barmajiyatOnly: deps.selfService?.barmajiyatOnly ?? false, store: deps.store, mailer, logger: deps.logger, settings: sessions, enabled: deps.accountantProvisioning ?? false, push: deps.push ?? DISABLED_PUSH }));
  // MUT-780 (ADR-351): a signed-in phone's push token.
  app.route('/', pushDeviceRoutes({ store, enabled: (deps.push ?? DISABLED_PUSH).enabled }));
  app.route('/', attachmentScanJobRoutes({ store: deps.store, storage: deps.attachments ?? null, scanner: deps.attachmentScanner ?? null, enabled: scanOn, logger: deps.logger, ...(deps.attachmentScanTimeoutMs ? { timeoutMs: deps.attachmentScanTimeoutMs } : {}), ...(receiptThumbnailer ? { onClean: (t) => receiptThumbnailer.requested(t.id) } : {}) }));
  // MUT-1147: the payroll retention sweep (7 years after the end day), daily, on the unguarded store; PAYROLL off answers 404 after the job token.
  app.route('/', contactImportSweepRoutes({ store: deps.store, storage: deps.attachments ?? null, logger: deps.logger, enabled: true /* epic MUT-2005: imports may exist under a grant with CONTACT_IMPORT off; the sweep only deletes expired ones */ }));
  app.route('/', payrollJobRoutes({ store: deps.store, storage: deps.attachments ?? null, logger: deps.logger, enabled: Boolean(deps.payroll) }));
  // MUT-1406 AC 2: the one-off ID backfill after the migration, on the unguarded store; CLIENT_IDENTITY off answers 404 after the job token.
  app.route('/', taxIdentityJobRoutes({ store: deps.store, vault: clientIdentityVault, logger: deps.logger, enabled: Boolean(deps.clientIdentity) }));
  // MUT-1962 (ADR-554): the daily drift count of the issuer copy against Business details.
  app.route('/', businessIdentityJobRoutes({ store: deps.store, vault: clientIdentityVault, logger: deps.logger, enabled: Boolean(deps.oneBusinessIdentity && deps.clientIdentity), reconcile: Boolean(deps.clientIdentity) }));
  // BAR-78 (BAR-46): the MIRROR reconciler on the scheduler, every 5 minutes; TEAM_RECONCILER_ENABLED off answers 404 after the job token.
  app.route('/', teamReconcileJobRoutes({ reconciler: deps.teamReconciler ?? null, logger: deps.logger, reporter }));
  // MUT-2571: Barmajiyat's billing engine, for its billing service alone. Its own app, called whole: its key check covers nothing of ours.
  app.route('/', billingEngineJobRoutes({ engine: deps.billingEngine ?? null, logger: deps.logger }));
  if (deps.billingEngine) {
    const { routes } = deps.billingEngine;
    app.all('/engine/v1/*', (c) => routes.fetch(c.req.raw));
  }
  // MUT-1002 (ADR-385): the daily check-in, every 15 minutes.
  app.route(
    '/',
    dailyCheckinSweepRoutes({
      store: deps.store,
      push: deps.push ?? DISABLED_PUSH,
      mailer,
      unsubscribe: deps.dailyCheckinUnsubscribe ?? null,
      settings: sessions,
      logger: deps.logger,
      enabled: deps.reminders?.dailyCheckin ?? false,
    }),
  );
  // MUT-2322: the daily collections run (COLLECTIONS).
  app.route('/', collectionsSweepRoutes({ store: deps.store, events: deps.serverEvents ?? loggedServerEvents(deps.logger), logger: deps.logger, enabled: deps.collections ?? false, storage: deps.attachments ?? null }));
  // MUT-2339: the daily collections push (COLLECTIONS; it opens a Home item, so BUSINESS_HOME too).
  app.route('/', collectionsPushRoutes({ store: deps.store, push: deps.push ?? DISABLED_PUSH, events: deps.serverEvents ?? loggedServerEvents(deps.logger), logger: deps.logger, enabled: Boolean(deps.collections && deps.businessHome), customerReminders: deps.customerReminders ?? false }));
  app.route('/', vatPeriodSweepRoutes({ store: deps.store, mailer, logger: deps.logger, settings: sessions, enabled: deps.vatPeriodReminders ?? false }));
  // MUT-950: the plan limits through the admin token (the portal's operator console, MUT-951, calls the same action).
  app.route('/', adminPlanLimitsRoutes(store, { logger: deps.logger }));
  // MUT-1065: the partner terms' status through the admin token (the operator console calls the same action).
  app.route('/', adminPartnerTermsRoutes(deps.store, { logger: deps.logger }));
  app.route('/', adminAttachmentScanRoutes(deps.store));
  app.route('/', adminBillingRoutes(store,{ checkout: deps.stripe?.checkoutGateway ?? null, countries: deps.billingCountries ?? BILLING_COUNTRIES, partners: { config: partnerProgram, pepper: sessions.pepper }, serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger) }));
  // MUT-360: outside PORTAL_ROUTES (the local app has no Stripe); the sync writes on the unguarded store (ADR-162 decision 6).
  // MUT-750 (ADR-290), MUT-2740: the tax follows an address that moves (needs the plan and checkout doors).
  const checkoutDoor = deps.stripe?.checkoutGateway;
  const taxFollowsAddress =
    deps.stripe?.planGateway && checkoutDoor
      ? createTaxFollowsAddress({ plan: deps.stripe.planGateway, taxes: billingTaxes, taxRateId: (layer) => checkoutDoor.taxRateId(layer) })
      : null;
  const cardTrialManageLink = sessions.portalOrigin ? `${sessions.portalOrigin.replace(/\/+$/, '')}/?billing=true` : null;
  const stripe = deps.stripe
    ? {
        webhookGateway: deps.stripe.webhookGateway,
        sync: createStripeSync({ store: deps.store, webhookGateway: deps.stripe.webhookGateway, reconcileGateway: deps.stripe.reconcileGateway, ...(deps.stripe.checkoutGateway ? { invoiceTaxNumbers: deps.stripe.checkoutGateway, customerEmails: deps.stripe.checkoutGateway } : {}), ...(taxFollowsAddress ? { taxFollowsAddress } : {}), onSubscriptionChanged: async (payer, change) => {
            await releaseHeldFor(payer);
            // MUT-2075 (ADR-527): a card trial's start is the one welcome with the trial's facts, never a second mail.
            await sendTrialWelcome({ welcome: welcomeMail, store: deps.store, stripe: checkoutDoor, portalOrigin: sessions.portalOrigin, logger: deps.logger }, payer, change);
            await sendReceiptsAddressMail({ on: emailReceipts.on, store: deps.store, mailer, logger: deps.logger }, payer, change).catch((err: unknown) => deps.logger.error({ err, code: 'receipts_address_mail_failed' }, 'receipts address mail not sent'));
            // MUT-846: a webhook that sets a plan to end, or past due, may end the creator's coverage of a shared profile.
            if (change.fromWebhook) {
              await (async () => {
                const ending = await coverageEndingOf(deps.store, payer, now());
                if (ending) await warnCoOwners({ store: deps.store, mailer, logger: deps.logger, signInLink: `${sessions.portalOrigin}/` }, payer, ending);
              })().catch((err: unknown) => deps.logger.error({ err, code: 'coowner_coverage_mail_failed' }, 'co-owner coverage mail not sent'));
            }
          },
          // MUT-1356: the card trial's first charge is told (card-trial-mail.ts, loaded on use: MUT-1870 keeps the Stripe SDK out of the portal bundle); the checkout door reads the card and the trial.
          // Its Manage billing link needs the portal's origin (PORTAL_ORIGIN): without one, no mail.
          ...(checkoutDoor && cardTrialManageLink
            ? { onInvoicePaid: async (invoice) => (await import('./billing/card-trial-mail.js')).sendCardTrialCharged({ store: deps.store, mailer, logger: deps.logger, stripe: checkoutDoor, manageLink: cardTrialManageLink, events: cardTrialMailEvents }, invoice) }
            : {}),
          ...(deps.billingEngine ? { onCardPage: (sessionId: string) => deps.billingEngine!.cardPageDone(sessionId) } : {}),
          logger: deps.logger, now }),
      }
    : null;
  app.route(
    '/',
    stripeBillingRoutes({
      stripe,
      ipLimiter: deps.stripeWebhookIpLimiter ?? limiterFor('stripeWebhookIp', STRIPE_WEBHOOK_POLICY.ipPerMinute),
      trustedProxyHops: sessions.trustedProxyHops,
      ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}), ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}),
    }),
  );
  // MUT-419: the daily trial reminders (job + operator), on the unguarded store like the Stripe sync. MUT-1356: with the card trial's.
  app.route(
    '/',
    trialMailRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      portalOrigin: sessions.portalOrigin,
      billingConfigured: Boolean(deps.stripe),
      gateOn: deps.billingGate ?? false,
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
      checkout: deps.stripe?.checkoutGateway ?? null,
      ...(deps.offers ? { offers: deps.offers } : {}),
      paymentsOpen,
      planSales,
      cardTrialMailEvents,
    }),
  );
  // MUT-1355 (ADR-469): the daily end-of-trial notices for accountant trials, dark unless ACCOUNTANT_TRIALS.
  app.route('/', accountantTrialMailRoutes({ paymentsOpen, store: deps.store, mailer, logger: deps.logger, push: deps.push ?? DISABLED_PUSH, portalOrigin: sessions.portalOrigin, enabled: Boolean(deps.accountantTrials) }));
  // MUT-1104: the daily pilot-end mails (job + operator), on the unguarded store like the trial mails.
  app.route(
    '/',
    pilotEndMailRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      portalOrigin: sessions.portalOrigin,
      pepper: sessions.pepper,
      mailCap: deps.pilotEndMail?.mailCap ?? { daily: 500, securityReserve: 50 },
      budget: deps.pilotEndMail?.budget ?? 30,
      headroom: deps.pilotEndMail?.headroom ?? 20,
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
      checkout: deps.stripe?.checkoutGateway ?? null,
      ...(deps.offers ? { offers: deps.offers } : {}),
      push: deps.push ?? DISABLED_PUSH,
      paymentsOpen,
    }),
  );
  // MUT-525 (DD8): the daily launch-offer renewal notices (job + operator), on the unguarded store like the trial mails.
  app.route(
    '/',
    renewalMailRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      portalOrigin: sessions.portalOrigin,
      checkout: deps.stripe?.checkoutGateway ?? null,
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
    }),
  );
  // MUT-533: the hourly failed-card mails (job + operator), on the unguarded store like the trial mails.
  app.route(
    '/',
    cardFailedMailRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      portalOrigin: sessions.portalOrigin,
      plan: deps.stripe?.planGateway ?? null,
      windowDays: deps.retryWindowDays ?? 14,
      gateOn: deps.billingGate ?? false,
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
      accountantFreeClients: accountantPlan.freeClients,
    }),
  );
  // MUT-534: the daily come-back mails (job + operator), on the unguarded store like the trial mails.
  app.route(
    '/',
    comebackMailRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      portalOrigin: sessions.portalOrigin,
      pepper: sessions.pepper,
      checkout: deps.stripe?.checkoutGateway ?? null,
      plan: deps.stripe?.planGateway ?? null,
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
      ...(deps.offers ? { offers: deps.offers } : {}),
      paymentsOpen,
      planSales,
    }),
  );
  // MUT-535: the monthly summary mails (job + operator) and their switch (You › Account, the opt-out page). The job and
  // the token door on the unguarded store like the trial mails; the session switch on the guarded one.
  app.route(
    '/',
    monthlySummaryMailRoutes({
      store: deps.store,
      sessionStore: store,
      mailer,
      logger: deps.logger,
      settings: sessions,
      ipLimiter: signInIpLimiter,
      checkout: deps.stripe?.checkoutGateway ?? null,
      plan: deps.stripe?.planGateway ?? null,
      paymentsOpen,
      ...(deps.monthlySummaryDailySends ? { sendBudget: deps.monthlySummaryDailySends } : {}),
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
      serverEvents: deps.serverEvents ?? loggedServerEvents(deps.logger),
      weeklyGuide: deps.weeklyGuideMail ?? false,
      teamNotices: deps.approvalNotices ?? false,
    }),
  );
  // MUT-675 (ADR-344): the Get started card's state, person-level, on the guarded store like billing's person reads.
  app.route('/', getStartedRoutes({ store, taxEnvironment: deps.taxAuthority?.client.environment ?? null }));
  // MUT-1013 (epic MUT-1006): the AI receipt reading switch and the review offer's "Not now", person-level. The person's
  // row on the guarded store; their receipts and the payers' plans on the unguarded one, like the reader's job.
  // MUT-1072 (epic MUT-1067): receipts-by-email senders and the public confirm (the sign-in IP limiter, under its own key).
  app.route(
    '/',
    receiptEmailRoutes({
      store,
      baseStore: deps.store,
      settings: sessions,
      config: emailReceipts,
      accountantAccess,
      moneyRights: malafatMoneyRights,
      mailer,
      logger: deps.logger,
      gmailConfirmations,
      addLimiter: deps.receiptSenderAddLimiter ?? limiterFor('receiptSenderAdd', SENDER_ADD_POLICY.perUserPerHour, 3_600_000),
      verifyMailLimiter: deps.receiptSenderVerifyMailLimiter ?? limiterFor('receiptSenderVerifyMail', SENDER_VERIFY_MAIL_POLICY.perAddressPerDay, 24 * 3_600_000),
      ipLimiter: signInIpLimiter,
    }),
  );
  // MUT-1112 (ADR-386): the person's consent answers (hosted only: the signed-out portal has no account to keep them with).
  app.route('/', consentRoutes(store));
  // MUT-1240 (ADR-470): the support desk: a person's threads (guarded store) and the signed-out Ask (base store, its own
  // ip limit and signup's Turnstile verifier), dark unless SUPPORT_DESK_ENABLED; the operator's desk is always on.
  app.route(
    '/',
    supportRoutes({
      store,
      baseStore: deps.store,
      enabled: deps.supportDesk ?? false,
      settings: sessions,
      turnstile: selfService.turnstile,
      publicLimiter: deps.supportPublicLimiter ?? limiterFor('supportPublic', SUPPORT_PUBLIC_PER_IP_PER_HOUR, SUPPORT_PUBLIC_WINDOW_MS),
      events: supportEvents,
      notifier: supportNotifier,
      limits: supportCaps,
    }),
  );
  // MUT-1374 (ADR-476): the reply-clock sweep, every ten minutes; 404 while the desk is off.
  app.route('/', supportSweepRoutes({ store: deps.store, notifier: supportNotifier, mailer, settings: sessions, logger: deps.logger, enabled: deps.supportDesk ?? false, switches: featureBoard.everyone }));
  app.route(
    '/',
    operatorSupportRoutes({
      store: deps.store,
      logger: deps.logger,
      events: supportEvents,
      notifier: supportNotifier,
      settings: sessions,
      drafts: { model: deps.supportDraftModel ?? null, corpus: deps.supportGuides ?? PUBLISHED_GUIDES, limiter: deps.supportDraftLimiter ?? limiterFor('supportDraft', SUPPORT_DRAFTS_PER_MINUTE, 60_000) },
    }),
  );
  // MUT-1246 (ADR-478): the support numbers for the console; a read, always on like the rest of the operator's desk.
  app.route('/', operatorSupportMetricsRoutes(deps.store));
  // MUT-2268 (ADR-703): site-attributed sign-ups for the console and the weekly Pulse line (admin token); reads, always on.
  app.route('/', operatorAcquisitionRoutes(deps.store));
  app.route('/', adminAcquisitionRoutes(deps.store));
  app.route('/', receiptAiRoutes({ sessionStore: store, store: deps.store, requester: deps.receiptAiRequester ?? receiptAiReader?.requester ?? null }));
  // MUT-571 AC3: the daily Tax Authority re-consent reminders (job + operator), on the unguarded store like the trial mails.
  app.route(
    '/',
    taxAuthorityReminderRoutes({
      store: deps.store,
      mailer,
      logger: deps.logger,
      portalOrigin: sessions.portalOrigin,
      environment: deps.taxAuthority?.client.environment ?? null,
      refuseLoopbackLinks: deps.trialMail?.refuseLoopbackLinks ?? false,
    }),
  );
  // MUT-333: the hourly hard delete of closed accounts (job + operator), on the unguarded store like the trial mails.
  app.route('/', accountPurgeRoutes({ store: deps.store, stripe: deps.stripe?.accountGateway ?? null, storage: deps.attachments ?? null, logger: deps.logger }));
  // MUT-644 (ADR-277): closed profiles' issued documents: the operator's search, archive and sweep (admin token only).
  app.route('/', issuingRetentionRoutes({ store: deps.store, logger: deps.logger, issuedPdf: portalRouteDeps.issuedPdf ?? null, uniformFileHouse: deps.uniformFileSoftware ?? UNIFORM_FILE_HOUSE_PLACEHOLDER }));
  // MUT-359: Resend's bounce webhook, on the unguarded store like the Stripe sync.
  app.route(
    '/',
    emailWebhookRoutes({
      webhook: deps.emailWebhook ?? null,
      store: deps.store,
      ipLimiter: deps.emailWebhookIpLimiter ?? limiterFor('emailWebhookIp', EMAIL_WEBHOOK_POLICY.ipPerMinute),
      trustedProxyHops: sessions.trustedProxyHops,
      ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}), ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}),
      logger: deps.logger,
    }),
  );
  // MUT-2398: Makhzan's webhook and the sweep that works its events, on the unguarded store like the mail webhook.
  app.route(
    '/',
    makhzanWebhookRoutes({
      secret: deps.makhzan?.webhookSecret ?? null,
      requests: documentRequests,
      store: deps.store,
      ipLimiter: deps.makhzanWebhookIpLimiter ?? limiterFor('makhzanWebhookIp', MAKHZAN_WEBHOOK_POLICY.ipPerMinute),
      trustedProxyHops: sessions.trustedProxyHops,
      ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}), ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}),
      logger: deps.logger,
    }),
  );
  app.route('/', makhzanPaperRoutes(deps.makhzan?.papers && deps.attachments ? { store: deps.store, papers: deps.makhzan.papers, requests: deps.makhzan.client, storage: deps.attachments, logger: deps.logger, now } : null));
  // MUT-1436: the SMS provider's delivery receipts, on the unguarded store like the mail webhook.
  app.route('/', smsDlrRoutes({ dlr: deps.smsDlr ?? null, store: deps.store, logger: deps.logger }));
  if (deps.devOutbox) app.route('/', devOutboxRoutes(deps.devOutbox));
  if (deps.localAttachments) app.route('/', devAttachmentRoutes(deps.localAttachments));
  if (deps.appAssociation) app.route('/', wellKnownRoutes(deps.appAssociation, { phoneNav: deps.phoneNav ?? false }));
  // MUT-2244 (RFC 9116): the security contact, always on, ahead of the portal's files.
  app.get('/.well-known/security.txt', (c) => c.text(securityTxt(SUPPORT_ADDRESS, c.get('now')()), 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' }));
  // MUT-434 (ADR-197): the OAuth server and the MCP endpoint, always mounted so an unconfigured server answers 503, not the SPA.
  const requestPaths = { trustedProxyHops: sessions.trustedProxyHops, ...(sessions.frontDoorToken ? { frontDoorToken: sessions.frontDoorToken } : {}), ...(sessions.forwarderToken ? { forwarderToken: sessions.forwarderToken } : {}) };
  app.route('/', oauthRoutes({ service: oauthService, limiters: deps.oauth?.limiters ?? defaultOAuthLimiters(), paths: requestPaths }));
  app.route('/', oauthConsentRoutes({ store, service: oauthService, forAll: deps.agentAccessForAll ?? false }));
  app.route('/', connectedAppRoutes({ store }));
  app.route('/', businessAppRoutes({ store, serviceApps: new Set(INTEGRATION_PROVIDERS.filter((p) => deps.partnerServiceTokens?.[p])) }));
  // BAR-85: always mounted so the dark-launch gate answers 404 while off; the stub is never reached then.
  {
    const offTeamConfirm = { start: () => { throw new ApiError('NOT_FOUND', 'Not found'); }, complete: () => { throw new ApiError('NOT_FOUND', 'Not found'); }, write: () => { throw new ApiError('NOT_FOUND', 'Not found'); }, acceptInvite: () => { throw new ApiError('NOT_FOUND', 'Not found'); }, endSession: () => undefined } as unknown as TeamConfirm;
    app.route('/', teamConfirmRoutes({ confirm: deps.teamConfirm ?? offTeamConfirm, store: deps.store }));
  }
  app.route('/', oauthCleanupRoutes(deps.store));
  app.route('/', mcpRoutes({ service: oauthService, store: deps.store, agentAccessForAll: deps.agentAccessForAll ?? false, guardedStore: store, reporter, rateLimiter: deps.oauth?.agentLimiter ?? limiterFor('agent', AGENT_REQUESTS_PER_MINUTE), personRateLimiter: deps.oauth?.agentPersonLimiter ?? limiterFor('agentPerson', AGENT_PERSON_REQUESTS_PER_MINUTE), badTokenLimiter: limiterFor('mcpBadToken', deps.mcpBadTokenLimit ?? BAD_TOKEN_LOOKUPS_PER_MINUTE), paths: requestPaths, allowedOrigins: [...(sessions.portalOrigin ? [sessions.portalOrigin] : []), ...(deps.mcpAllowedOrigins ?? [])], version: deps.version,
    tools: { inboxWrites: deps.mcpInboxWrites ?? false, agentReviews: agentReviewsOn, writeCap: deps.mcpWriteCap ?? DEFAULT_MCP_WRITE_CAP, storage: deps.attachments ?? null, urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900, receiptsLibrary: deps.receiptsLibrary ?? false, uploadLimiter: receiptUploadLimiter, reading: receiptReader, help: { websiteOrigin: deps.websiteOrigin ?? null, portalOrigin: sessions.portalOrigin ?? null } }, telemetry: loggedMcpTelemetry(deps.logger) }));

  // MUT-560 (ADR-247): share links, registered last so the published components keep their order. The visitor's routes share the sign-in IP limiter under their own key; the link's
  // own bookkeeping runs on the base store (as authenticate() reads sessions), the profile's records through the guard.
  app.route(
    '/',
    shareLinkRoutes({
      store,
      linkStore: deps.store,
      settings: sessions,
      passwordHasher,
      ipLimiter: signInIpLimiter,
      createLimiter: deps.shareLinkCreateLimiter ?? limiterFor('shareLinkCreate', SHARE_LINK_CREATE_POLICY.perUserPerHour, 3_600_000),
      viewLimiter: deps.shareLinkViewLimiter ?? limiterFor('shareLinkView', SHARE_LINK_VIEW_POLICY.perViewerPerMinute),
      viewIpLimiter: deps.shareLinkViewIpLimiter ?? limiterFor('shareLinkViewIp', SHARE_LINK_VIEW_IP_POLICY.perIpPerMinute),
      summaryLimiter: deps.shareLinkSummaryLimiter ?? limiterFor('shareLinkSummary', SHARE_LINK_SUMMARY_POLICY.perViewerPerMinute),
      maxPerProfile: deps.shareLinksPerProfileMax ?? SHARE_LINKS_PER_PROFILE_DEFAULT,
      storage: deps.attachments ?? null,
      scanning: scanOn,
      urlTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900,
      downloads: downloadServices,
    }),
  );
  // MUT-992 (ADR-395): payroll through the owner's and the accountant's doors, registered after the share links so the
  // published components keep their order; registered always (the contract doesn't
  // depend on PAYROLL), answering 404 while it is off. Hosted only: the signed-out portal's local app never mounts it.
  app.route(
    '/',
    payrollRoutes({
      store,
      baseStore: deps.store,
      accountantPlan,
      service: new PayrollService({
        store,
        // Off, no route reaches the vault; this stands in so the routes register either way.
        vault: deps.payroll?.vault ?? new IdNumberVault(`pepper:${sessions.pepper}`, sessions.pepper),
        storage: deps.attachments ?? null,
        uploadTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900,
        scanning: scanOn,
        pepper: sessions.pepper,
      }),
      hours: payrollHours,
      payslipChanged: payrollHoursOn ? (organizationId, at) => payrollHours.payslipChanged(organizationId, at) : undefined,
    }),
  );
  // MUT-1882 (ADR-543, Mthool ADR 0001): the people directory for a partner app's key; the ID-number vault is payroll's,
  // so PAYROLL off answers 404 here too. Registered always, so the contract doesn't depend on PAYROLL.
  const peopleVault = deps.payroll?.vault ?? new IdNumberVault(`pepper:${sessions.pepper}`, sessions.pepper);
  app.route('/', peopleRoutes({ store, service: new PeopleService({ store, vault: peopleVault }) }));
  // MUT-1881: the same directory through a partner app's own door; the tenant check above holds the profile, so the base store is safe.
  app.route('/', peopleRoutes({ store: deps.store, service: new PeopleService({ store: deps.store, vault: peopleVault }), door: 'partner' }));
  // MUT-1406 (ADR-474): the tax identity, owner's door; registered always, answering 404 while CLIENT_IDENTITY is off.
  // MUT-1853 (Q4): a bookkeeper's reminder to the owners, sent over the base store's owners (as the accountant's change mail).
  app.route('/', taxIdentityRoutes({ store, vault: clientIdentityVault, remind: { baseStore: deps.store, mailer, push: deps.push ?? DISABLED_PUSH, logger: deps.logger, settings: sessions } }));
  // MUT-2418 (ADR-785): the business's own billing address.
  app.route('/', billingDetailsRoutes(store));
  // MUT-1883 (ADR-542): the business profile as one record, and its brand's own fields.
  app.route('/', businessBrandRoutes(store, deps.store));
  // MUT-1407: an accountant's client numbers and notes; `baseStore` for the plan check, as the VAT periods.
  // MUT-1837: the accountant's search across their client books' issued documents (ACCOUNTANT_ACCESS, 404 while off).
  // MUT-2542 (ADR-758): Waiting for you, on a profile and across an accountant's clients.
  app.route('/', waitingRoutes({
    store,
    review: reviewSources,
    reviewInbox: deps.reviewInbox ?? false,
    form101: Boolean(deps.payroll?.form101),
    accountantPlan,
    vatPeriods: deps.vatPeriodReminders ?? false,
    taxAuthority: Boolean(deps.taxAuthority),
    officeRequests: documentRequests ? officeRequestsReader(deps.store, deps.accountantOffice ?? false) : null,
  }));
  // MUT-2546 (ADR-765): the one search, on a profile, over a person's businesses and over an accountant's clients.
  app.route('/', searchRoutes({ store, accountantPlan, limiter: limiterFor('search', SEARCHES_PER_MINUTE) }));
  app.route('/', clientDocumentSearchRoutes({ store, accountantPlan, limiter: limiterFor('clientDocuments', CLIENT_DOCUMENT_SEARCHES_PER_MINUTE) }));
  app.route('/', clientRecordRoutes({ store, baseStore: deps.store, accountantPlan }));
  app.route('/', accountantOfficeRoutes(store, { linker: clientLinker }));
  app.route('/', clientFeeRoutes(officeFees));
  // MUT-2689: before the routes that name a client in the path.
  app.route('/', documentRequestBatchRoutes({ requests: documentRequests, store: deps.store, accountantPlan }));
  app.route('/', documentRequestRoutes({ requests: documentRequests, store: deps.store, accountantPlan }));
  app.route('/', ownDocumentRequestRoutes({ requests: documentRequests, offices: answeredOffices }));
  // MUT-1410: the accountant's door to a client's tax identity; the owners are mailed on a change (accountant notices).
  // MUT-1164: a business profile's accounting-software card map; owners, co-owners and an ACTIVE accountant (ACCOUNTING_EXPORT, 404 while off).
  app.route('/', accountingExportRoutes({ store, baseStore: deps.store, accountantPlan }));
  // MUT-1176: partner apps' paired devices (ISSUING_DEVICES, 404 while off).
  app.route(
    '/',
    partnerDeviceRoutes({
      store,
      baseStore: deps.store,
      pepper: sessions.pepper,
      environment: deps.keyEnvironment,
      partnerApps: deps.partnerApps ?? false,
      settings: sessions,
      pairLimiter: limiterFor('devicePairIp', SIGN_IN_POLICY.ipPerMinute),
      authLog: deps.logger,
      onWrongCode: (c) => securityAlerts.signInFailed(c, { user: null, lockedUntil: null, method: 'device-pair' }),
    }),
  );
  // MUT-1280: the books' chart and mappings, for accountants and a firm's Bookkeeper (GENERAL_LEDGER, 404 while off).
  app.route('/', generalLedgerRoutes({ store, baseStore: deps.store, accountantPlan, ...deps.generalLedger }));
  app.route('/', clientTaxIdentityRoutes({ store, baseStore: deps.store, vault: clientIdentityVault, accountantPlan, mail: { mailer, logger: deps.logger, settings: sessions } }));
  // MUT-993: the employee's upload page (public; the token in the body is the credential, read on the base store).
  app.route(
    '/',
    uploadLinkRoutes({
      guest: new GuestUploads({ store: deps.store, storage: deps.attachments ?? null, pepper: sessions.pepper, uploadTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900 }),
      settings: sessions,
      ipLimiter: deps.uploadLinkIpLimiter ?? limiterFor('uploadLinkIp', UPLOAD_LINK_POLICY.perIpPerHour, 3_600_000),
      linkLimiter: deps.uploadLinkLimiter ?? limiterFor('uploadLink', UPLOAD_LINK_POLICY.perLinkPerHour, 3_600_000),
    }),
  );
  // MUT-1902 (ADR-546): Form 101. The employee's door is public (the invitation, the code, the passcode; the base store);
  // the employer's invitations go through payroll's two doors. Registered always, answering 404 while FORM_101 is off.
  const form101Sealer = deps.payroll?.form101Sealer ?? new Form101Sealer(`pepper:${sessions.pepper}`);
  const form101Events = deps.form101Events ?? loggedForm101Events(deps.logger);
  app.route(
    '/',
    payrollForm101Routes({
      store,
      baseStore: deps.store,
      accountantPlan,
      employer: new Form101EmployerService({ store, sealer: form101Sealer, pepper: sessions.pepper }),
      // MUT-1903: the review; A signs with the issuing signer (the same certificate as issued documents).
      review: new Form101ReviewService({
        store,
        sealer: form101Sealer,
        storage: deps.attachments ?? null,
        signing: { kind: deps.payroll?.form101Signing?.kind ?? 'upload', trustAnchors: deps.payroll?.form101Signing?.trustAnchors ?? [], documentSigner: deps.documentSigner ?? null },
        events: form101Events,
        notify: { sms: deps.form101Sms ?? null, mailer },
        ...(deps.payroll?.form101Signing?.retryDelaysMs ? { signRetryDelaysMs: deps.payroll.form101Signing.retryDelaysMs } : {}),
      }),
    }),
  );
  app.route(
    '/',
    form101PublicRoutes({
      employee: new Form101EmployeeService({
        store: deps.store,
        sealer: form101Sealer,
        pepper: sessions.pepper,
        hasher: passwordHasher,
        sms: deps.form101Sms ?? null,
        mailer,
        storage: deps.attachments ?? null,
        uploadTtlSeconds: deps.attachmentUrlTtlSeconds ?? 900,
        events: form101Events,
        eventPush,
        accountantOffice: deps.accountantOffice ?? false,
        portalHost: sessions.portalOrigin ? new URL(sessions.portalOrigin).host : null,
      }),
      settings: sessions,
      ipLimiter: deps.form101IpLimiter ?? limiterFor('form101Ip', FORM_101_INVITE_POLICY.perIpPerHour, 3_600_000),
      invitationLimiter: deps.form101InvitationLimiter ?? limiterFor('form101Invitation', FORM_101_INVITE_POLICY.perInvitationPerHour, 3_600_000),
    }),
  );
  app.openAPIRegistry.registerComponent('securitySchemes', 'apiKey', {
    type: 'http',
    scheme: 'bearer',
    description: 'Organization API key: `Authorization: Bearer mut_live_<prefix>_<secret>`',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'session', {
    type: 'apiKey',
    in: 'cookie',
    name: '__Host-mut_session',
    description: 'Hosted-portal session (MUT-38). Set by POST /v1/sessions; httpOnly, SameSite=Strict, same origin only. Organization-scoped calls add X-Mutaba3a-Profile: <organizationId> naming one of the user\'s memberships.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'deviceSession', {
    type: 'http',
    scheme: 'bearer',
    description:
      'Native-app device session (MUT-64): `Authorization: Bearer mds_<secret>`. ' +
      'Set by POST /v1/device-sessions. Same session principal and writability as the portal cookie session — ' +
      'organization-scoped calls add X-Mutaba3a-Profile: <organizationId> naming one of the user\'s memberships.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'delegated', {
    type: 'http',
    scheme: 'bearer',
    description:
      'Malafat acting as one person (MUT-593, ADR-254): `Authorization: Bearer mat_…`, an OAuth access token issued to Malafat\'s confidential ' +
      'client for resource <origin>/v1 and bound to one Malafat tenant. The person\'s own permissions apply unchanged, on the tenant\'s profile ' +
      'only (X-Mutaba3a-Profile must name it; any other profile is 404 PROFILE_NOT_FOUND). Only routes that list this scheme accept it.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'issuingDevice', {
    type: 'http',
    scheme: 'bearer',
    description:
      'A partner app’s paired device (MUT-1176): `Authorization: Bearer mid_…`, answered once by POST /v1/issuing-device/pair. Bound to one profile and to the owner who paired it. ' +
      'Opens only the routes that list this scheme; each needs its scope (`issuing:device`, never held by a key or a delegated token). 401 DEVICE_REVOKED or DEVICE_EXPIRED: pair again.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'jobToken', {
    type: 'apiKey',
    in: 'header',
    name: 'X-Job-Token',
    description: 'The nightly Cloud Scheduler job (MUTABA3A_JOB_TOKEN, MUT-360). Opens /jobs/* only.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'identityToken', {
    type: 'http',
    scheme: 'bearer',
    description: 'MUT-2554: the person’s Barmajiyat Identity ID token, sent by a partner app’s backend beside its service token; MTB3A checks it and keeps nothing of it. Each route says how recent the sign-in must be: the partner business routes take one at most 10 minutes old; the setup routes (MUT-2505) take any current token to read, and ask for a confirmation at most 10 minutes old only for the sensitive changes.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'serviceToken', {
    type: 'apiKey',
    in: 'header',
    name: 'X-Service-Token',
    description: 'A partner app’s backend (MTHOOL_SERVICE_TOKEN, MUT-1881). Opens /partner/v1/* for that app only.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'googleOidc', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'MUT-441 (R8): a Google-signed OIDC token for the receipt-read queue\'s or the sweep Scheduler\'s service account (READ_INVOKER_SA, SWEEP_INVOKER_SA), audience READ_OIDC_AUDIENCE. Opens POST /jobs/v1/receipts/read only.',
  });
  app.openAPIRegistry.registerComponent('securitySchemes', 'adminToken', {
    type: 'apiKey',
    in: 'header',
    name: 'X-Admin-Token',
    description: 'Operator token (MUTABA3A_ADMIN_TOKEN). Provisioning only.',
  });

  app.doc('/openapi.json', {
    openapi: '3.1.0',
    // MUT-1752 (ADR-518): which partner app may hold which scope, per kind of credential.
    'x-partner-scopes': partnerScopeTable(),
    // MUT-1290 (ADR-565): the ledger event types and each one's payload.
    'x-ledger-event-types': LEDGER_EVENT_TYPE_CONTRACT,
    // MUT-1783: what connected apps receive.
    ...({ webhooks: PARTNER_WEBHOOK_CONTRACT } as object),
    info: {
      title: API_TITLE,
      version: API_VERSION,
      description: [
        'Organization-scoped financial ledger API (MUT/MAL Money v1, Milestones 1–8).',
        '',
        `Scopes: ${SCOPES.join(', ')}.`,
        '',
        `Error codes: ${Object.keys(ERROR_CODES).join(', ')}. Every error is {"error":{"code","message","details?","requestId"}}.`,
        '',
        'Financial writes require an `Idempotency-Key` header (8–128 chars). Same key + same body replays the stored outcome; same key + different body is rejected with IDEMPOTENCY_KEY_REUSED. A JSON body is compared by meaning: key order, whitespace and escaping (`\\/`, `\\u00e9`) do not count; array order and values do.',
        '',
        'PATCH routes require `If-Match: <version>` (optimistic concurrency).',
        '',
        'Minimum app version (MUT-293): a phone client sends `X-App-Platform: ios|android` and `X-App-Build: <int>` on every request. Below the configured floor for that platform, every endpoint except sign-in (`POST /v1/sessions`, `POST /v1/device-sessions`) and `/health` answers 426 APP_UPDATE_REQUIRED with `details: { platform, minimumBuild }`. A sign-in below the floor that would answer 403 TWO_FACTOR_REQUIRED answers that 426 instead (MUT-850: the floor is the first build that can finish a second step). Between the floor and the configured recommended build, the request still succeeds but carries `X-Update-Available: true` and `X-Recommended-Build: <int>`. A request with no `X-App-Platform` header (the portal, or any build older than this contract version) is untouched — this is scoped to the phone API only, not enforced against it.',
        '',
        'Maintenance (MUT-551): while the server\'s maintenance switch is on, every request carrying `X-App-Platform` answers 503 MAINTENANCE, sign-in included, before the minimum-build check. The portal and API keys are untouched.',
        '',
        `409 CONFLICT responses carry details.reason, one of: ${CONFLICT_REASONS.join(', ')}.`,
        '',
        `422 VALIDATION_FAILED responses raised by business rules carry details.reason, one of: ${VALIDATION_REASONS.join(', ')} (schema failures carry the zod issues in details instead).`,
        `A DATE_INVALID on a range check also carries details.bound: past when the date is more than ten years (${DAYS_IN_PAST_LIMIT} days) before the organization's today (the floor on every money date, MUT-227), future when it is later than allowed.`,
        '',
        'Amounts are canonical decimal strings in the project currency; dates are YYYY-MM-DD in the organization timezone. VAT rates are basis points (1800 = 18 %).',
        '',
        'Payments (M4): a receivable\'s outstanding = gross − paid − credited. Allocations never cross a customer or a currency. GET /v1/operations/{key} reconciles a lost response: COMPLETED with the stored body, PENDING, or 404 (never completed; retry with the same key is safe).',
        '',
        'Lists paginate with ?limit= (1–200, default 50) and an opaque ?cursor= from the previous page\'s nextCursor.',
        '',
        'Fee proposals (M7, lifecycle revised in M8) hold the negotiation before an agreement: PROPOSED → APPROVED (POST /v1/fee-proposals/{id}/approve creates the agreement, dated approvedOn, in the same transaction; the first installment posts at once, later ones on their dates) or WITHDRAWN. A proposal may carry the full draft agreement — FIXED with any schedule, CONTINGENCY, or a RETAINER — which approve/preview and approve take in full with a preview token (MUT-479); a retainer proposal\'s monthly amount stays out of the organization summary\'s proposed total. One open proposal per project; archiving a project is refused while one is open. Project summaries carry the current proposal; the organization summary carries each customer\'s open proposals and their per-currency total (proposed).',
        '',
        'Users (MUT-37) are operator-provisioned through /admin/v1/users*: no signup, invite or self-service password reset exists in any environment. A user reaches organizations through memberships.',
        '',
        'Email (MUT-359): when the deployment configures a mailer, setting a password through a setup link and POST /v1/me/password each send the person a "your password was set/changed" notice in their language; the response never depends on it. POST /v1/email/resend/webhook is Resend\'s Svix-signed bounce and complaint webhook: it suppresses addresses that hard-bounce or complain, so they get no more mail.',
        '',
        'Writability (MUT-39): a session may read a hosted profile\'s ledger but not write it. A session calling an operation that writes customers, projects, agreements, payments or attachments gets 403 READ_ONLY_PROFILE with details { domain, writerOfRecord } (writerOfRecord is MALAFAT when the profile\'s Malafat integration is connected, otherwise null); other operations it may not use answer 403 PRINCIPAL_NOT_ACCEPTED.',
        '',
        'Firm roles (MUT-305, ADR-099): on a profile with firm features on, or whose members Malafat syncs, the member\'s role (GET /v1/me `role`) narrows every session domain (firm-books.md §4.2), and GET /v1/me `access` reports the result. A SUBMITTER records expenses and receipts and reads, edits and deletes only their own (another person\'s answers 404, and lists, totals and GET /v1/entries hold only theirs); reads customers and projects; and has no payments, Owed, summaries, conversions, attachments, issuing or members. A BOOKKEEPER does everything an OWNER does, issuing documents and taking the records file included; only the OWNER will manage members. A SUBMITTER can\'t take the records file. Something the role takes away answers 403 ROLE_NOT_PERMITTED with details { domain, role } or { action, role }; a refusal the profile itself makes keeps READ_ONLY_PROFILE. Elsewhere roles change nothing. The operator sets a role with PUT /admin/v1/organizations/{organizationId}/members/{userId}/role. On a profile with no writer of record, a session writes customers and projects (create, change, archive, unarchive, delete) only as one of its owners or a member whose role is OWNER or BOOKKEEPER; any other member gets 403 ROLE_NOT_PERMITTED with details { reason: FIRM_ROLE, domain, role } (MUT-870).',
        '',
        'Expenses (MUT-42) are a hosted profile\'s own record, written by the signed-in person: /v1/expenses*, /v1/expense-categories* and /v1/summaries/expenses accept sessions only, never an API key, and nothing about them appears in any operation an API key can call (audit and operations included). Each expense keeps its original amount and currency; summaries are per currency. Receipts use the attachments bucket and signed-URL lifetime. The expenses:read / expenses:write scopes are session-only and cannot be issued to a key.',
        '',
        'Passkeys (MUT-115, ADR-190): one WebAuthn relying party, the apex domain, for the portal (https://app.<apex>) and the iOS app (https://<apex>). A signed-in person adds a passkey with POST /v1/passkeys/creation-options then POST /v1/passkeys (a sign-in at most 10 minutes old, else `currentPassword`: 403 RECENT_SIGN_IN_REQUIRED; at most 10, 409 PASSKEY_LIMIT), renames and removes it under /v1/passkeys/{id}; removing one signs out the sessions it opened. Sign-in: POST /v1/passkey-challenges, then POST /v1/sessions/passkey (cookie) or /v1/device-sessions/passkey (token), with the password sign-in\'s throttle, lockout and single 401. A password change keeps passkeys. Without WEBAUTHN_RP_ID every passkey operation answers 404.',
        '',
        'Sessions (MUT-38): POST /v1/sessions signs in and sets an httpOnly same-origin cookie. Each operation declares the principals it accepts in `security` (apiKey, session, or both); a request carrying both credentials is refused. Session requests to organization-scoped operations send X-Mutaba3a-Profile; a non-member organization answers 404, like any cross-organization id.',
        '',
        'Income (MUT-65): on a personal profile (no CONNECTED Malafat integration), a session may write customers, projects and payments — the three rows hosted-portal.md §5 marks "read-write on a personal profile" — through the same routes a Malafat-fed profile only reads, plus two new ones: POST /v1/income (kind: received|owed; Owed requires a customerId, explicit or resolved from projectId) and DELETE /v1/income/{id} (undo, 404 for anything not this session\'s own ADJUSTMENT receivable or unallocated payment). POST /v1/receivables/{id}/settle records a payment against one receivable without the preview/allocation dance. A Malafat-fed profile keeps today\'s read-only behaviour on all of it (403 READ_ONLY_PROFILE) except what MUT-61 opens below.',
        '',
        'Capture on a Malafat-fed profile (MUT-61): a session may POST /v1/income kind received — never owed (403 READ_ONLY_PROFILE) — for a client this integration has linked (customer.externalReference set; else 422 CUSTOMER_REQUIRED / CUSTOMER_NOT_LINKED), with an optional matter of that client whose currency it must match (422 CURRENCY_MISMATCH). The payment is POSTED, unallocated and origin `capture`; GET /v1/payments?customerId=…&origin=capture&allocationState=unallocated lists what still needs allocating, through the usual allocation preview and POST /v1/payments/{id}/allocations. The person may undo it (DELETE /v1/income/{id}) until any of it is allocated (409 ALREADY_ALLOCATED); once the integration reverses it, their undo answers 409 REVERSED_BY_MALAFAT (the reversal reason "capture_undo" is reserved for the person: 422 REASON_RESERVED). GET /v1/me publishes each profile\'s rules as `income`.',
        '',
        'Lapse gate (MUT-361, ADR-181): each hosted profile is entitled per GET /v1/me `billing.state`. On a READ_ONLY profile a session (cookie or device) may only read: any other method answers 402 SUBSCRIPTION_LAPSED with details { profileId, state, source, until }. A LOCKED profile answers only GET /v1/records-export and its receipts. The person-level routes (the inbox, GET /v1/entries, GET /v1/summaries/verdict, POST /v1/profiles) follow `billingStanding`, the best state across the person\'s profiles; GET /v1/entries and GET /v1/summaries/verdict leave LOCKED profiles out (the verdict names them in `unavailable`). Identity (/v1/me*, sessions, password, terms), /v1/billing/* and leaving a profile stay open in every state. An API key is never gated, and nothing is ever deleted.',
        '',
        'Changing a date (MUT-223): on a profile the person owns (their personal profile or one they created), PATCH /v1/income/{id} { occurredOn } moves their own Owed entry or Received entry, and PATCH /v1/payments/{id} { receivedOn } moves their own captured payment, a settle payment included (allocations untouched). Date only, If-Match on `version` (stale → 409 VERSION_MISMATCH). Received entries and payments go no later than the organization\'s today; an Owed entry may go up to ten years after it (MUT-392), keeping its dueDate unless the new date passes it (then EOM_15 of the new date). Nothing is refused once money is applied: an Owed dated ahead may be settled, or moved ahead after a settle, and counts from its first payment or credit. Anything else answers 404 — on a Malafat-fed profile PATCH /v1/income too, while PATCH /v1/payments answers 403 READ_ONLY_PROFILE there, before any lookup, as settle does. GET /v1/audit never lists these edits.',
        'Correcting money (MUT-453): on a profile the person owns (`/v1/me` `owned`, its creator or a co-owner; otherwise 403 READ_ONLY_PROFILE, reason NOT_OWNER) whose payments are read-write, POST /v1/payments/{id}/reverse { reason } reverses a payment a person recorded (origin CAPTURE, a settle payment included, whoever recorded it; not one Malafat applied to its own entries), undoing its allocations so the Owed it paid reopens, and POST /v1/receivables/{id}/credits { amount, reason, effectiveDate? } credits an Owed entry (origin ADJUSTMENT) up to what is left (more → 422 CREDIT_EXCEEDS_OUTSTANDING); crediting all of it cancels it. The same routes and codes Malafat\'s key uses, audited as USER. Malafat\'s own payments and installments answer 404 to a person; on a Malafat-fed profile both answer 403 READ_ONLY_PROFILE before any lookup. IncomeResponse adds `reversalReason` and `credited`.',
        'Category names (MUT-464): GET, POST and PATCH /v1/expense-categories show a category the profile was seeded with in the request language — the first ar or en tag of Accept-Language, else the signed-in person\'s language (Content-Language says which; Vary: Accept-Language). A name a person typed shows as typed. Each category carries `presetKey`, the preset entry it is (`other` for the automatic Other) or null, worked out from the stored name. Adding or renaming to a seeded category\'s other-language name answers 409 CATEGORY_NAME_TAKEN.',
        '',
        'Summaries (M6) are computed on read: outstanding = overdue + dueToday + notYetDue over OPEN receivables, where an Owed dated ahead counts from its own date, or from its first payment or credit if that comes first, and adds no customer row or currency block until then (MUT-392); statuses are MTB3A\'s. Attachments are reached only through short-lived signed URLs; 503 ATTACHMENTS_NOT_CONFIGURED when the deployment has no bucket.',
        'Period totals (MUT-483, ADR-227): GET /v1/summaries/period?from&to&currency (summaries:read; API key, session or device session) returns per currency billed, credited, payments, reversals, received = payments − reversals, and the balance at the start and end (openingBalance, closingBalance, change = closing − opening = billed − received − credited). They are the customer statement\'s lines summed across clients, plus payments with no client; the ledger as it stands at asOf, so anything dated into a closed month changes it.',
      ].join('\n'),
    },
    tags: [
      { name: 'Operations', description: 'Liveness and readiness' },
      { name: 'Integration', description: 'Credential validation and tenant binding' },
      { name: 'Customers', description: 'The parties money is owed by' },
      { name: 'Projects', description: 'Single-currency containers for agreements, receivables and payments' },
      { name: 'Import', description: 'Batch linking of an external system\'s customers and projects' },
      { name: 'VAT', description: 'The firm\'s effective-dated standard rate' },
      { name: 'Fee proposals', description: 'The negotiation before an agreement (fixed, contingency or retainer): proposed, then approved (which creates the agreement) or withdrawn' },
      { name: 'Agreements', description: 'Fixed-fee agreements, installments, supplements' },
      { name: 'Installments', description: 'Manual triggers' },
      { name: 'Retainers', description: 'Recurring agreements and their monthly charges' },
      { name: 'Receivables', description: 'What is owed, and credits against it' },
      { name: 'Payments', description: 'Money received, its allocations, reversals, and the operations lookup' },
      { name: 'Sessions', description: 'Hosted-portal sign-in, sign-out and the signed-in person' },
      { name: 'Push', description: 'A signed-in phone\'s push token (MUT-780)' },
      { name: 'Passkeys', description: 'A signed-in person\'s passkeys, and the challenge passkey sign-in starts from (MUT-115)' },
      { name: 'Profiles', description: 'A signed-in person\'s own standalone profiles: create, rename, default currency and type (sessions only; never a Malafat organization)' },
      { name: 'Expenses', description: 'A hosted profile\'s expenses, categories, receipts and expense summary (sessions only)' },
      { name: 'Receipts', description: 'The receipts library (MUT-255/389): receipts that wait To review before their expense (sessions only). Mounted only where the deployment turns RECEIPTS_LIBRARY on; elsewhere every /v1/receipts path answers 404' },
      { name: 'Income', description: 'Received or Owed, captured directly by the signed-in person on a personal profile (sessions only)' },
      { name: 'Your data', description: 'Download my records: a profile as the records file the signed-out portal restores, and its receipt files (sessions only)' },
      { name: 'Email', description: 'Resend\'s bounce and complaint webhook (MUT-359)' },
      { name: 'Admin', description: 'Operator provisioning: organizations, API keys, users and memberships' },
      { name: 'Support', description: 'The support desk (MUT-1240): a person asks for help from inside MTB3A, or signed out by email; dark unless SUPPORT_DESK_ENABLED' },
      { name: 'Operator', description: 'The portal\'s operator console (MUT-459): a signed-in operator, a passkey step-up on every write; 404 for everyone else' },
    ],
  });

  // Hosted portal (MUT-45, hosted-portal.md §9): registered after every API
  // route so a real route always wins; the handler itself still excludes API
  // prefixes for paths no route matched, so a bad /v1 or /admin path keeps
  // answering JSON, never the portal shell.
  if (deps.portal) {
    const { distDir } = deps.portal;

    // MUT-326 stage "redirect": page visits that bypass the front door go through the carry-over page.
    const { legacyRedirect, frontDoorToken } = sessions;
    if (legacyRedirect && frontDoorToken) {
      app.use('*', async (c, next) => {
        if (!isLegacyPageVisit(c.req.method, c.req.path) || isViaFrontDoor((name) => c.req.header(name), frontDoorToken)) return next();
        const url = new URL(c.req.url);
        return c.redirect(`${LEGACY_CARRY_OVER_PATH}?next=${encodeURIComponent(url.pathname + url.search)}`, 302);
      });
    }

    // Any real file in the build (hashed assets, favicon, manifest, …); a miss
    // falls through to the SPA-shell handler below via Hono's own next().
    // Immutable caching applies only to an actual hit under /assets/* or
    // /mail/v<N>/* (MUT-468: mail art, versioned by folder and never rewritten) —
    // onFound fires only when serveStatic found and is serving the file, so a
    // stale/nonexistent hashed filename (after a deploy rotates them) still
    // falls through to the SPA shell with the default no-store header,
    // instead of being cached as a broken response for a year.
    app.use('*', async (c, next) => {
      if (isPortalExcludedPath(c.req.path)) return next();
      if (isSourceMap(c.req.path)) return c.notFound();
      let foundImmutable = false;
      const result = await serveStatic({
        root: distDir,
        onFound: (_path, c) => {
          if (c.req.path.startsWith('/assets/') || /^\/mail\/v\d+\//.test(c.req.path)) foundImmutable = true;
        },
      })(c, next);
      // c.header() cannot reach this response: serveStatic already built it
      // with c.body() before onFound ran, which bakes in a header snapshot
      // decoupled from the context's own headers. Mutate the Response's own
      // Headers object directly instead.
      if (foundImmutable && result instanceof Response) {
        result.headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      }
      return result;
    });

    app.get('*', async (c, next) => {
      if (isPortalExcludedPath(c.req.path)) return next();
      // MUT-2244: a file under /assets/ that is not in the build is a 404, never the SPA shell.
      if (c.req.path.startsWith('/assets/')) return c.notFound();
      return serveStatic({ root: distDir, path: '/index.html' })(c, next);
    });
  }

  return app;
}
