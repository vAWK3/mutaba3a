/**
 * MUT-2161: every method of STORE_ACCESS (auth/store-guard.ts) that no probe exercises, each with its reason.
 *
 * A new store method belongs in tenant-isolation-probes.ts or tenant-isolation-paper-probes.ts. It goes on one of the
 * first three lists only when no organization's caller can name another organization's record through it.
 */
export interface Listed {
  reason: string;
  methods: readonly string[];
}

/** Workers, queues, public tokens and the operator: STORE_ACCESS classes each of these `operator`, so the guard refuses every principal, and the coverage test holds them to it. */
export const OPERATOR_ONLY: readonly Listed[] = [
  {
    reason: 'Provisioning by the operator (/admin, scripts): it makes or changes the tenant itself.',
    methods: ['organizations.create', 'organizations.setMoneyOwnerMtb3a', 'organizations.setTeam'],
  },
  {
    reason: 'The team mirror job and its scripts (BAR-46): which business has a team and which rows we put there. A new Barmajiyat link adds to it for the businesses that person owns (ADR-810).',
    methods: ['businessTeams.listTeamSourced', 'businessTeams.record', 'businessTeams.addMirrored'],
  },
  {
    reason: 'MUT-2898: taking a new business’s details from the Team service, on its owner’s visit or an app’s sign-up, beneath the guard; names of fields only.',
    methods: ['businessTeams.pendingDetails', 'businessTeams.claimDetails', 'businessTeams.noteDetails', 'businessTeams.releaseDetails', 'businessTeams.endDetails'],
  },
  {
    reason: 'Provisioning by the operator: it mints the key that will name the organization.',
    methods: ['apiKeys.create'],
  },
  {
    reason: 'Accounts, by the operator console: a person belongs to no organization.',
    methods: ['users.create', 'users.setPassword', 'users.setStatus', 'users.setOperator', 'users.listLatestTermsVersions', 'users.listForOperator', 'users.siteAcquisitionOf', 'users.siteSignupsSince'],
  },
  {
    reason: 'Provisioning by the operator: it writes who belongs to the organization it is given.',
    methods: ['memberships.grant', 'memberships.revoke', 'memberships.grantOwner', 'memberships.handOver'],
  },
  {
    reason: 'Sign-in, before any organization is known: keyed by session or person.',
    methods: ['sessions.getById', 'sessions.revokeAllForUser', 'sessions.countLiveForUser'],
  },
  {
    reason: 'Setup links, before any organization is known: keyed by the link’s digest or the person.',
    methods: ['accountSetup.issue', 'accountSetup.findByDigest', 'accountSetup.redeem', 'accountSetup.issueSignup', 'accountSetup.redeemSignup', 'accountSetup.pruneSignupLinks'],
  },
  {
    reason: 'Operator settings of one connection, by its id.',
    methods: ['integrations.setDelegation', 'integrations.setReturnHosts', 'integrations.setFixLinks'],
  },
  {
    reason: 'Sign-in and seat linking: keyed by the provider’s subject, run beneath the guard.',
    methods: ['externalIdentities.findBySubject', 'externalIdentities.claim', 'externalIdentities.link'],
  },
  {
    reason: 'The Sign in with Malafat round trip: keyed by the digests only its browser holds.',
    methods: ['malafatSignIns.create', 'malafatSignIns.claimCallback', 'malafatSignIns.recordResult', 'malafatSignIns.claimResult', 'malafatSignIns.issueTicket', 'malafatSignIns.findByTicket', 'malafatSignIns.proveLink', 'malafatSignIns.claimCompletion'],
  },
  {
    reason: 'Sign-in: keyed by the identity provider’s uid.',
    methods: ['barmajiyatIdentities.findByUid', 'barmajiyatIdentities.link', 'barmajiyatIdentities.noteEmail', 'barmajiyatIdentities.unlink'],
  },
  {
    reason: 'A partner app’s door and the operator’s script: `provision` makes the organization it writes, `connectOwned` and `assignOwner` name it in their input and check who owns it, `listConnectable` is one person’s own businesses, `listOwnerless` is the operator’s list.',
    methods: ['partnerProfiles.provision', 'partnerProfiles.addFromTeam', 'partnerProfiles.hasLeftovers', 'partnerProfiles.connectOwned', 'partnerProfiles.listConnectable', 'partnerProfiles.assignOwner', 'partnerProfiles.listOwnerless'],
  },
  {
    reason: 'The malware scan worker: a queue across organizations, by file id.',
    methods: ['scans.claimNext', 'scans.failExhausted', 'scans.pinGeneration', 'scans.applyVerdict', 'scans.markFailed', 'scans.rescan', 'scans.report'],
  },
  {
    reason: 'An accountant’s office reads its own list of document types and brings the copies on its clients in line: keyed by the office.',
    methods: ['businessPapers.openTypesReading', 'businessPapers.applyTypesReading'],
  },
  {
    reason: 'The job that copies papers to Makhzan: a queue across organizations, each row names its own. Its switch and counts are the operator’s.',
    methods: ['paperCopies.claimCopy', 'paperCopies.toCopy', 'paperCopies.settleCopy', 'paperCopies.claimErasure', 'paperCopies.settleErasure', 'paperCopies.erasuresWaiting', 'paperCopies.overview', 'paperCopies.setSwitch', 'paperCopies.switchOf'],
  },
  {
    reason: 'The email reader writes to the profile its address belongs to.',
    methods: ['chequeIntakes.create'],
  },
  {
    reason: 'The document reader’s queue: a job holds one row by id, and that row names its organization.',
    methods: ['expenseReceipts.claimRead', 'expenseReceipts.releaseRead', 'expenseReceipts.setContentHash', 'expenseReceipts.setFingerprint', 'expenseReceipts.findApprovedByFingerprint', 'expenseReceipts.getForJob', 'expenseReceipts.existingContentHashes', 'expenseReceipts.releaseMovedRead', 'expenseReceipts.finishRead', 'expenseReceipts.listPendingForSweep', 'expenseReceipts.markBacklogPending', 'expenseReceipts.markAiPending', 'expenseReceipts.claimAiRead', 'expenseReceipts.releaseAiRead', 'expenseReceipts.finishAiRead', 'expenseReceipts.listAiPendingForSweep', 'expenseReceipts.getUploadedBy', 'expenseReceipts.listAiBackfillCandidates', 'expenseReceipts.listServerReadToReview', 'expenseReceipts.resetForReread', 'expenseReceipts.setThumbnail', 'expenseReceipts.editRates', 'bankStatementReads.claim', 'bankStatementReads.saveWindow', 'bankStatementReads.finish', 'bankStatementReads.release', 'bankStatementReads.listPendingForSweep', 'incomeInvoices.existingContentHashes', 'incomeInvoices.sameNumber', 'incomeInvoices.closeAsDuplicate', 'incomeInvoices.claimRead', 'incomeInvoices.releaseRead', 'incomeInvoices.finishRead', 'incomeInvoices.listPendingForSweep', 'incomeInvoices.saveSuggestion', 'incomeInvoices.markAiPending', 'incomeInvoices.claimAiRead', 'incomeInvoices.releaseAiRead', 'incomeInvoices.finishAiRead', 'incomeInvoices.listAiPendingForSweep'],
  },
  {
    reason: 'A sweep or clean-up job: it lists what is due across organizations, and each row names its own.',
    methods: ['expenseReceipts.listUnhashed', 'expenseReceipts.listThumbnailBacklog', 'expenseReceipts.unfinishedUploadsBefore', 'expenseReceipts.dropUnfinishedUpload', 'inboundEmails.listHeld', 'inboundEmails.listHeldExpired', 'inboundEmails.listStuck', 'inboundEmails.deleteOutcomeRowsBefore', 'inboundEmails.deleteExpiredGmailConfirmations', 'payroll.listPurgeable', 'payroll.claimForPurge', 'payroll.listFileKeys', 'payroll.purgeEmployee', 'support.unsentThreadFilesBefore', 'vatPeriods.sweepTargets', 'vatPeriods.announce', 'vatPeriods.markFollowUpSent', 'booksCheck.settledBatchesWithoutRun', 'booksCheck.receiptsDuePurge', 'booksCheck.markReceiptPurged', 'shareLinks.deleteEndedViewers', 'businessPapers.expiringBy', 'businessPapers.markReminded', 'businessPapers.purgeOld', 'documentRequests.claimFile', 'documentRequests.storeFile', 'documentRequests.settleFile', 'documentRequests.takeEvent', 'documentRequests.claimEvent', 'documentRequests.settleEvent', 'documentRequests.pruneEvents', 'documentRequests.dropUnsent', 'documentRequests.dropOrphans', 'issuing.identityRows', 'issuing.reconcileIdentity', 'issuing.orphanedAllocationGrants', 'issuing.taxConnectionsEndingBetween', 'collectionPolicies.autoStartProfiles', 'collectionSequences.listOpen', 'caseEvidence.purgeOld', 'bankStatementReads.listAgentPushDue', 'bankStatementReads.claimAgentPush', 'bankStatementReads.releaseAgentPush', 'bankStatementReads.listExpired', 'incomeInvoices.listForCleanup', 'incomeInvoices.removeForCleanup', 'invoiceCopies.listHeld', 'invoiceCopies.listHeldExpired', 'invoiceCopies.listStuck', 'invoiceCopies.deleteRowsBefore'],
  },
  {
    reason: 'Incoming mail: the worker files to the profile the address belongs to.',
    methods: ['inboundEmails.start', 'inboundEmails.getById', 'inboundEmails.orderSeen', 'inboundEmails.file', 'inboundEmails.settle', 'inboundEmails.saveGmailConfirmation', 'invoiceCopies.addressByLocalPart', 'invoiceCopies.startEmail', 'invoiceCopies.getEmail', 'invoiceCopies.file', 'invoiceCopies.fileUnread', 'invoiceCopies.settle', 'invoiceCopies.countSince'],
  },
  {
    reason: 'Billing by the operator, the Stripe webhook and the billing mails: keyed by the paying person.',
    methods: ['billing.recordPilotEndNotice', 'billing.pilotEndCandidates', 'billing.pilotEndNoticesOf', 'billing.markPaidTrialUsed', 'billing.setTrialStart', 'billing.trialMailCandidates', 'billing.accountantTrialCandidates', 'billing.offerRenewalCandidates', 'billing.cardTrialCandidates', 'billing.pastDueCandidates', 'billing.comebackCandidates', 'billing.monthlySummaryCandidates', 'billing.createGrant', 'billing.revokeGrant', 'billing.getGrant', 'billing.setGrantAllowance', 'billing.setGrantEnd', 'billing.listGrants', 'billing.linkAccount', 'billing.getSubscription', 'billing.getAccount', 'billing.listAccounts', 'billing.saveAccount', 'billing.saveSubscription', 'billing.beginStripeEvent', 'billing.finishStripeEvent', 'billing.pruneStripeEvents'],
  },
  {
    reason: 'The mailer’s log and suppressions: keyed by address.',
    methods: ['email.isSuppressed', 'email.suppress', 'email.claimDelivery', 'email.sentKeys', 'email.recentOutcomes', 'email.finishDelivery', 'email.pruneDeliveries', 'email.countDeliveries'],
  },
  {
    reason: 'The operator’s signup queue: keyed by person.',
    methods: ['signupReviews.list', 'signupReviews.findByUser', 'signupReviews.digestFacts', 'signupReviews.markNotified', 'signupReviews.approve', 'signupReviews.decline'],
  },
  {
    reason: 'The closure worker: it deletes a closed person’s profiles, planned from that person.',
    methods: ['accountPurge.listDue', 'accountPurge.countClosing', 'accountPurge.claim', 'accountPurge.planOf', 'accountPurge.purge', 'accountPurge.listStoragePurges', 'accountPurge.finishStoragePurge'],
  },
  {
    reason: 'Sign-in, before any organization is known: keyed by the credential.',
    methods: ['passkeys.findByCredentialId', 'passkeys.recordUse', 'passkeys.pruneChallenges'],
  },
  {
    reason: 'Sign-in, before any organization is known: keyed by email.',
    methods: ['signInCodes.issue', 'signInCodes.attempt', 'signInCodes.prune'],
  },
  {
    reason: 'Nightly clean-up and an operator report, across people.',
    methods: ['twoFactor.pruneChallenges', 'twoFactor.issuingOwnersWithoutTwoFactor'],
  },
  {
    reason: 'Sign-in monitoring and incidents: keyed by person or address.',
    methods: ['security.recordDevice', 'security.countFailure', 'security.addAlert', 'security.mailedSince', 'security.markMailed', 'security.openIncident', 'security.listIncidents', 'security.closeIncident', 'security.prune'],
  },
  {
    reason: 'The operator’s feature grants: keyed by person.',
    methods: ['features.grant', 'features.revoke', 'features.holders', 'features.turnOff', 'features.offs'],
  },
  {
    reason: 'The operator’s referral programme: keyed by partner or code.',
    methods: ['partners.activeLinkOf', 'partners.findActiveByCode', 'partners.getLink', 'partners.rotate', 'partners.referralOf', 'partners.record', 'partners.override', 'partners.markPaying', 'partners.expireDue', 'partners.termsStatusHistory', 'partners.setTermsStatus', 'partners.termsAcceptances', 'partners.reportFacts'],
  },
  {
    reason: 'The Stripe webhook’s invoices: keyed by the provider’s id or the paying person.',
    methods: ['billingInvoices.recordPaid', 'billingInvoices.attachRefund', 'billingInvoices.attachDispute', 'billingInvoices.listByUser', 'billingInvoices.getByProviderId'],
  },
  {
    reason: 'A public link: the digest of its secret token is the key, and the row it finds names the organization.',
    methods: ['receiptEmailSenders.findByTokenDigest', 'receiptEmailSenders.findVerifiedByKey', 'receiptEmailSenders.verify', 'payroll.findUploadLinkByDigest', 'form101.findInvitationByDigest', 'form101.getInvitation', 'form101.updateInvitation', 'shareLinks.findByTokenDigest', 'shareLinks.findViewerByDigest', 'shareLinks.recordFailedPin', 'shareLinks.addOrRotateViewer', 'shareLinks.touchOpened', 'shareLinks.touchViewer', 'statementLinks.findByTokenDigest', 'statementLinks.recordOpen', 'quoteLinks.findByTokenDigest', 'quoteLinks.recordOpen', 'businessPapers.findLinkByDigest', 'businessPapers.recordLinkOpen', 'partnerDevices.findByCodeDigest', 'partnerDevices.findByPrefix', 'partnerDevices.activate', 'partnerDevices.touch'],
  },
  {
    reason: 'The message sender’s queue: it claims whatever is due, across accountants.',
    methods: ['accountantMessages.claimDue', 'accountantMessages.materialize', 'accountantMessages.claimDeliveries', 'accountantMessages.finishDelivery', 'accountantMessages.prune'],
  },
  {
    reason: 'The employee’s own Form 101 page: the open invitation names the organization and the employee.',
    methods: ['form101.createVersion', 'form101.lastAccepted', 'form101.updateDraft', 'form101.lock', 'form101.putAttachment'],
  },
  {
    reason: 'A one-off backfill script, across organizations.',
    methods: ['taxIdentities.listIdBackfill', 'taxIdentities.setBackfilledId'],
  },
  {
    reason: 'What an app is told of its filed months (MUT-2431): a queue across organizations, by filing id, and each row names its own.',
    methods: ['payrollHours.untold', 'payrollHours.tell'],
  },
  {
    reason: 'The posting engine, its replay and the partner feed: run by the server on the profile it is posting for.',
    methods: ['generalLedger.sync', 'generalLedger.audit', 'generalLedger.replay', 'generalLedger.partner'],
  },
  {
    reason: 'Written by the store guard after an office’s write, on the profile just written.',
    methods: ['officeEntries.note'],
  },
  {
    reason: 'Operator totals: no row of anyone’s is returned.',
    methods: ['consents.counts'],
  },
  {
    reason: 'Operator switches and totals over people’s events.',
    methods: ['moments.setSwitch', 'moments.switchChanges', 'moments.countsSince', 'moments.prune', 'moments.rowsSince', 'moments.aggregatesSince', 'moments.rowsOfUsers'],
  },
  {
    reason: 'Operator totals across the product.',
    methods: ['goalFacts.times'],
  },
  {
    reason: 'The learning job, across people.',
    methods: ['momentProfiles.dueForLearning', 'momentProfiles.save'],
  },
  {
    reason: 'The operator’s product news and its recipients: people, not organizations.',
    methods: ['productNews.list', 'productNews.get', 'productNews.saveDraft', 'productNews.approve', 'productNews.markSent', 'productNews.recipientsPage', 'productNews.guidePeople', 'productNews.guidePersonOf'],
  },
  {
    reason: 'The mail click page and its sweep: keyed by the send’s own token.',
    methods: ['mailMeasurement.recordMailSend', 'mailMeasurement.sendOf', 'mailMeasurement.recordClick', 'mailMeasurement.openConversions', 'mailMeasurement.markConverted', 'mailMeasurement.closeConversion', 'mailMeasurement.markOptedOut', 'mailMeasurement.measurement', 'mailMeasurement.sentFeatures', 'mailMeasurement.prune'],
  },
  {
    reason: 'The support desk (operators) and its sweeps: threads across people by design.',
    methods: ['support.queue', 'support.claimView', 'support.saveSettings', 'support.savedReplies', 'support.createSavedReply', 'support.deleteSavedReply', 'support.setSupportName', 'support.operators', 'support.nudgeCandidates', 'support.claimNudge', 'support.byReplyTokenHash', 'support.externalIdSeen', 'support.metricRows', 'support.purgeBefore', 'support.offerCall', 'support.countCallsOffered', 'support.callReminderCandidates', 'support.claimCallReminder', 'support.deleteUnsentThreadFile'],
  },
  {
    reason: 'The operator’s side of the review desk: keyed by reviewer or item.',
    methods: ['reviewDesk.createItem', 'reviewDesk.approvedSince', 'reviewDesk.listReviewers', 'reviewDesk.setReviewer', 'reviewDesk.lastNotice'],
  },
  {
    reason: 'The authorization server: keyed by client, code or token digest.',
    methods: ['oauth.createClient', 'oauth.upsertCimdClient', 'oauth.createConfidentialClient', 'oauth.disableClient', 'oauth.claimAssertion', 'oauth.createAuthorizationRequest', 'oauth.exchangeCode', 'oauth.findCode', 'oauth.findGrant', 'oauth.findToken', 'oauth.findTokenById', 'oauth.rotateRefresh', 'oauth.revokeAllForUser', 'oauth.touchGrant', 'oauth.cleanup'],
  },
  {
    reason: 'The public invite page and the view stamp: keyed by digest or person, beneath the guard.',
    methods: ['accountantGrants.countActiveBefore', 'accountantGrants.openTeamInvite', 'accountantGrants.signupAndAccept', 'accountantGrants.touchViewed'],
  },
  {
    reason: 'The closure worker: keyed by the person who closed.',
    methods: ['accountantRequests.anonymiseForTarget'],
  },
  {
    reason: 'The public invitation page: keyed by its digest.',
    methods: ['firmInvitations.findByDigest', 'firmInvitations.signup', 'ownerInvites.signupAndAccept', 'ownerInvites.decline'],
  },
  {
    reason: 'Accounts an accountant creates: the sweep and the public claim, keyed by person or code.',
    methods: ['provision.setApproval', 'provision.originOf', 'provision.setupLinkOf', 'provision.listUnclaimed', 'provision.failClaimCode', 'provision.claimOf', 'provision.sweepRows', 'provision.remindedStages', 'provision.expireUnclaimed'],
  },
  {
    reason: 'The daily check-in sender: people due now, across organizations.',
    methods: ['dailyCheckin.candidates', 'dailyCheckin.loggedBetween', 'dailyCheckin.claimSend', 'dailyCheckin.finishSend', 'dailyCheckin.sendsOf'],
  },
  {
    reason: 'The operator’s plan limits: one table for the product.',
    methods: ['planLimits.apply'],
  },
  {
    reason: 'Published exchange rates: the same for everyone.',
    methods: ['fxDaily.get', 'fxDaily.put'],
  },
  {
    reason: 'The mail provider’s webhook: keyed by the provider’s message id.',
    methods: ['issuing.applyDeliveryEvent'],
  },
  {
    reason: 'The collections sweep: one push per person and day.',
    methods: ['collectionPushLog.claim'],
  },
  {
    reason: 'The operator removes a brand pack from the profile they chose.',
    methods: ['brandPacks.remove'],
  },
  {
    reason: 'The partner feed and its webhooks: scoped by the partner’s own connection.',
    methods: ['partnerEvents.businessIdentityVersion', 'partnerEvents.feed', 'partnerEvents.laggingConnections', 'partnerEvents.connectedProfiles', 'partnerEvents.registerWebhook', 'partnerEvents.removeWebhook', 'partnerEvents.claimDue', 'partnerEvents.pushed', 'partnerEvents.pushFailed', 'partnerEvents.pushList', 'partnerEvents.pushAgain'],
  },
  {
    reason: 'Entitlements of a connected profile, by the operator and the partner feed.',
    methods: ['entitlements.liveRows', 'entitlements.observe', 'entitlements.grant', 'entitlements.end'],
  },
  {
    reason: 'The job runner: a job names its own organization.',
    methods: ['backgroundJobs.enqueue', 'backgroundJobs.latest', 'backgroundJobs.find', 'backgroundJobs.claim', 'backgroundJobs.save', 'backgroundJobs.prune', 'documentRequestBatches.nextWaiting', 'documentRequestBatches.settle', 'documentRequestBatches.hold'],
  },
  {
    reason: 'The retention worker: it erases a closed profile’s documents after their seven years.',
    methods: ['issuingRetention.listClosed', 'issuingRetention.getClosed', 'issuingRetention.sweep', 'issuingRetention.erase', 'issuingRetention.record', 'issuingRetention.events'],
  },
  {
    reason: 'Operator usage totals and the clean-up.',
    methods: ['usage.rollup', 'usage.standing', 'usage.people', 'usage.byProfile', 'usage.routeTotals', 'usage.prune', 'usage.purgeSubject'],
  },
  {
    reason: 'The push sender: keyed by person or device id.',
    methods: ['pushDevices.listLive', 'pushDevices.removeByIds'],
  },
];

/** No organization's record: a person's own row, the product's settings, or the lookup that decides which organization a request is for. */
export const NOT_AN_ORGANIZATIONS: readonly Listed[] = [
  {
    reason: 'MUT-2420: not a call but the configured billing details deadline, a date the service was started with. It reads no rows.',
    methods: ['billingDetails.due'],
  },
  {
    reason: 'The organization row itself, or the lookup that finds which organization a request is for: routes compare it with the memberships of the person or the key.',
    methods: ['businessBrand.names', 'organizations.getById', 'organizations.getByIds', 'organizations.getBySlug', 'organizations.list', 'organizations.updateOwned', 'organizations.typeChangeImpact', 'organizations.setRequireApproval', 'organizations.closeMonth', 'organizations.reopenMonth', 'apiKeys.findByPrefix', 'sessions.findByDigest', 'integrations.findByProviderAndTenant'],
  },
  {
    reason: 'Keyed by the person, their email, session or sign-in challenge: a row on no organization. The route passes the signed-in user’s.',
    methods: ['organizations.createOwned', 'organizations.countOwnedBy', 'organizations.listOwnedBy', 'users.getById', 'users.findByEmail', 'users.recordFailedSignIn', 'users.recordSignIn', 'users.updateMalafatSuggestions', 'users.setGetStartedDismissedAt', 'users.markBusiness', 'users.recordSignupChoice', 'users.setMonthlySummaryMail', 'users.setPhone', 'users.receiptAiOf', 'users.setReceiptAi', 'users.dismissReceiptAiOffer', 'users.claimReceiptAiBackfill', 'users.setOfferMail', 'users.setMailCategory', 'users.updateTrialPrompt', 'users.setLocale', 'users.setBooksCheckWindow', 'users.setProfilePreferences', 'users.changePassword', 'users.requestClosure', 'users.cancelClosure', 'users.billingPayerHoldsOf', 'users.latestTermsAcceptance', 'users.acceptTerms', 'memberships.listByUser', 'memberships.listByUsers', 'sessions.create', 'sessions.revoke', 'sessions.markStepUp', 'sessions.markConfirmed', 'externalIdentities.listByUser', 'barmajiyatIdentities.findByUser', 'expenseReceipts.uploadedSuggestionsSince', 'inboundEmails.listForUser', 'inboundEmails.listGmailConfirmations', 'inboundEmails.dismissGmailConfirmation', 'agentWriteLock.run', 'userIdempotency.claim', 'userIdempotency.get', 'userIdempotency.complete', 'userIdempotency.fail', 'recordsExport.inboxPage', 'billing.overCapGiftOf', 'billing.claimOverCapGift', 'billing.ownedBusinessesOf', 'billing.chooseStarter', 'billing.paidTrialOf', 'billing.hasLivePilot', 'billing.pilotDocumentsAllowanceOf', 'billing.pilotWelcomeSeenOf', 'billing.markPilotWelcomeSeen', 'billing.pilotDroppedSeenOf', 'billing.markPilotDroppedSeen', 'billing.pilotWatchConsentOf', 'billing.markPilotWatchConsent', 'billing.markPaidTrialOffered', 'billing.grantsOfUsers', 'billing.summaryOf', 'billing.retentionEventsOf', 'billing.claimRetentionEvent', 'billing.planChangesOf', 'billing.recordPlanChange', 'passkeys.listByUser', 'passkeys.create', 'passkeys.rename', 'passkeys.remove', 'passkeys.createChallenge', 'passkeys.consumeChallenge', 'passkeys.promptOf', 'passkeys.answerPrompt', 'twoFactor.get', 'twoFactor.enable', 'twoFactor.disable', 'twoFactor.recordStep', 'twoFactor.reserveTry', 'twoFactor.clearFailures', 'twoFactor.replaceRecoveryCodes', 'twoFactor.useRecoveryCode', 'twoFactor.recoveryCodesLeft', 'twoFactor.resealTotp', 'twoFactor.createChallenge', 'twoFactor.findChallenge', 'twoFactor.spendAttempt', 'twoFactor.consumeChallenge', 'twoFactor.recordCodeSent', 'twoFactor.ownsIssuingProfile', 'security.unseenAlerts', 'security.markSeen', 'features.activeFor', 'features.setAgentAccess', 'partners.activeLink', 'partners.countsFor', 'partners.factsFor', 'partners.referralsOf', 'partners.acceptTerms', 'partners.latestTerms', 'receiptEmailSenders.introSeenOf', 'receiptEmailSenders.markIntroSeen', 'receiptEmailSenders.enabledOf', 'receiptEmailSenders.setEnabled', 'receiptEmailSenders.markFirstEmailApproved', 'receiptEmailSenders.listForUser', 'accountantMessageTemplates.list', 'accountantMessageTemplates.get', 'accountantMessageTemplates.create', 'accountantMessageTemplates.update', 'accountantMessageTemplates.archive', 'accountantMessageTemplates.getOfficeName', 'accountantMessageTemplates.setOfficeName', 'accountantMessages.recordTest', 'accountantMessages.createSend', 'accountantMessages.getSend', 'accountantMessages.listSends', 'accountantMessages.cancel', 'accountantMessages.pendingOf', 'accountantMessages.retry', 'accountantMessages.listMutes', 'accountantMessages.setMute', 'accountantMessages.pendingPushTimes', 'accountantMessages.mutedAmong', 'accountantMessages.blockedAmong', 'accountantMessages.setBlock', 'accountantMessages.threadMessageIdOf', 'consents.answersOf', 'consents.recordAnswer', 'consents.recordWithHistory', 'consents.historyOf', 'moments.eventsOf', 'moments.knownClientEventIds', 'moments.record', 'moments.firstEligibleOf', 'moments.markFirstEligible', 'momentProfiles.of', 'support.createThread', 'support.listMine', 'support.hasUnreadReply', 'support.staffNames', 'support.markRead', 'support.readsOf', 'support.accountantConversationLog', 'accountantGrants.listActiveByAccountant', 'accountantGrants.listForAccountant', 'accountantGrants.officeOf', 'accountantGrants.officeMembershipOf', 'accountantGrants.listInvitesToEmail', 'accountantRequests.create', 'accountantRequests.getForAccountant', 'accountantRequests.listForAccountant', 'accountantRequests.cancel', 'accountantRequests.resend', 'accountantRequests.listPendingForTarget', 'accountantRequests.decline', 'firmInvitations.listPendingForEmail', 'reminders.userPromptsOf', 'reminders.takeMarketingAsk', 'reminders.answerUserPrompt', 'reminders.prefsOf', 'reminders.updatePrefsRaw', 'reminders.updatePrefs', 'reminders.unsortedCount', 'reminders.latestDeviceSessionId', 'dailyCheckin.fallbackTimezoneOf', 'dailyCheckin.expenseDaysAtLeast', 'planLimits.seenAtOf', 'planLimits.markSeen', 'notifications.record', 'notifications.recentOf', 'notifications.hasUnread', 'notifications.markRead', 'notifications.markAllRead', 'notifications.markRequestRead', 'notifications.readRequestKeys', 'vendorAliases.listOf', 'vendorAliases.learn', 'pushDevices.register', 'pushDevices.removeForSession', 'pushDevices.countLive'],
  },
  {
    reason: 'The person’s unsorted inbox: every call carries the user id (inbox-ownership.test.ts).',
    methods: ['inboxEntries.create', 'inboxEntries.getById', 'inboxEntries.list', 'inboxEntries.update', 'inboxEntries.delete', 'inboxEntries.countByUser', 'inboxEntries.listMatchCandidates', 'inboxEntries.fileAsExpense', 'inboxEntries.fileAsIncome'],
  },
  {
    reason: 'The same for everyone: product settings or published rates.',
    methods: ['twoFactor.listTotpSecrets', 'partners.termsStatus', 'consents.countAnswer', 'moments.switches', 'productNews.sentSince', 'support.settings', 'planLimits.rows', 'representativeRates.latestOnOrBefore', 'representativeRates.putMany', 'usage.addRouteUsage', 'billing.starterPlan', 'billing.pilotEnd', 'billing.malafatPays', 'billing.paidBusinessCaps', 'billing.paidHardCaps'],
  },
  {
    reason: 'The review desk: reviewers and their items, on no organization.',
    methods: ['reviewDesk.getItem', 'reviewDesk.listItems', 'reviewDesk.countByStatus', 'reviewDesk.transact', 'reviewDesk.appendEvents', 'reviewDesk.eventsOf', 'reviewDesk.reviewerAt', 'reviewDesk.getProfile', 'reviewDesk.putProfile', 'reviewDesk.markSeen', 'reviewDesk.seenAt'],
  },
  {
    reason: 'The authorization server: keyed by client, request or grant, with the person who decides.',
    methods: ['oauth.findClient', 'oauth.findAuthorizationRequest', 'oauth.decide', 'oauth.revokeGrant', 'oauth.revokeForUserTenant', 'oauth.listLiveGrants'],
  },
  {
    reason: 'An invitation: keyed by its token’s digest, or its id with the email it was sent to; the invitee is not in the organization yet.',
    methods: ['accountantGrants.findByDigest', 'accountantGrants.accept', 'accountantGrants.findInviteTo', 'accountantGrants.declineInvite', 'firmInvitations.findById', 'firmInvitations.decide', 'ownerInvites.findByDigest', 'ownerInvites.accept', 'ownerInvites.answerHandover'],
  },
  {
    reason: 'Accounts an accountant creates: keyed by the accountant and the customer they made.',
    methods: ['provision.create', 'provision.approvalOf', 'provision.countCreatedSince', 'provision.countLookupsSince', 'provision.reissue', 'provision.recordConsent', 'provision.setMailStatus', 'provision.countReissuesSince', 'provision.unclaimedCustomerOf', 'provision.customersOf'],
  },
];

/**
 * Reads or changes an organization's record with no organization id to check: the store can't refuse, the caller must.
 * Each names the caller that does. A new one is a design question before it is a list entry: give it the id instead.
 */
export const CALLER_CHECKS: readonly Listed[] = [
  {
    reason: 'MUT-2706: /v1/me and Billing read the team of the signed-in person’s own businesses only; billPagesOf picks them by owner.',
    methods: ['businessTeams.get'],
  },
  {
    reason: 'by receipt id: the bell passes the event keys of the person’s own rows and shows only a profile they may see (MUT-2606)',
    methods: ['expenseReceipts.forBell'],
  },
  {
    reason: 'by key id: no route calls it',
    methods: ['apiKeys.getById'],
  },
  {
    reason: 'by key id: auth passes the key it just verified',
    methods: ['apiKeys.touchLastUsed'],
  },
  {
    reason: 'by key id: routes/integration.ts passes the calling key itself, routes/admin.ts is the operator’s',
    methods: ['apiKeys.revoke'],
  },
  {
    reason: 'by session id: auth passes the session it just verified',
    methods: ['sessions.touch'],
  },
  {
    reason: 'by integration id: routes/integration.ts reads it by the key’s organization first',
    methods: ['integrations.disconnect', 'stepUp.putKey'],
  },
  {
    reason: 'by integration id: malafat-step-up-gate.ts and routes/integration.ts read it by organization first',
    methods: ['stepUp.usableKeys'],
  },
  {
    reason: 'by integration id: the same gate, after its key verified',
    methods: ['stepUp.claimJti'],
  },
  {
    reason: 'by entity id: mcp/write-cap.ts passes the caller’s own grant',
    methods: ['audit.countSince'],
  },
  {
    reason: '`profileIds`: the caller passes the person’s own profiles, and the query also keeps to rows they created',
    methods: ['expenses.vendorFilingsBy', 'expenses.vendorChargesBy'],
  },
  {
    reason: 'by email id: the caller passes the person’s own emails',
    methods: ['inboundEmails.receiptIdsOf'],
  },
  {
    reason: 'the organizations inside each window: routes pass the profiles the accountant holds a grant on',
    methods: ['entries.clientActivity', 'entries.clientDeskCounts'],
  },
  {
    reason: 'opens the pages; each page is scoped (profilePage is exercised)',
    methods: ['recordsExport.snapshot'],
  },
  {
    reason: 'by id: routes/billing-plan.ts, billing-plan-change.ts and the mails pass an event or change they just read for the paying person',
    methods: ['billing.releaseRetentionEvent', 'billing.endRetentionEventEarly', 'billing.settlePlanChange'],
  },
  {
    reason: 'by sender id: routes/receipt-email.ts ownSender compares the person, or the profile’s owner for a removal; receipt-email/access.ts passes the sender it is reading',
    methods: ['receiptEmailSenders.getById', 'receiptEmailSenders.reissue', 'receiptEmailSenders.disable', 'receiptEmailSenders.restore', 'receiptEmailSenders.remove'],
  },
  {
    reason: 'by send id: routes/accountant-messages.ts reads the send by its accountant first',
    methods: ['accountantMessages.rowsOf'],
  },
  {
    reason: 'by message id: support/threads.ts passes the message it just wrote',
    methods: ['accountantMessages.recordDeliveries'],
  },
  {
    reason: 'by thread id: support/threads.ts passes the thread it is notifying about',
    methods: ['accountantMessages.coveredNotices'],
  },
  {
    reason: 'by the desk’s key or office id: routes build it from the signed-in accountant',
    methods: ['clientRecords.listFor', 'clientRecords.rangesOf', 'clientRecords.setRanges', 'clientRecords.managedBy', 'clientRecords.reassignManager', 'clientRecords.dropMember', 'clientRecords.allClientsOf', 'clientRecords.setAllClients', 'clientRecords.payrollAllowed', 'clientRecords.setPayrollAllowed', 'clientRecords.payrollAllowedIn'],
  },
  {
    reason: 'by office id: routes/customers.ts passes the caller’s office',
    methods: ['clientRecords.clientsOfCustomers'],
  },
  {
    reason: 'by thread, message, call or file id: the store checks no owner. routes/support.ts ownThread, support/threads.ts conversationAccess, support/thread-files.ts ownFile and routes/records-export.ts compare it',
    methods: ['support.getThread', 'support.messages', 'support.appendMessage', 'support.updateThread', 'support.getCall', 'support.callsOf', 'support.updateCall', 'support.addInquiryReasons', 'support.closeInquiry', 'support.getConversation', 'support.appendConversationMessage', 'support.getConversationMessage', 'support.getThreadFile', 'support.completeThreadFile', 'support.threadFilesOf'],
  },
  {
    reason: 'by run id: the check that started the run',
    methods: ['booksCheck.finishRun', 'booksCheck.failRun'],
  },
  {
    reason: 'by run id: apply.ts fixAll compares run.organizationId and answers NOT_FOUND; batch.ts is the job',
    methods: ['booksCheck.getRun'],
  },
  {
    reason: 'by finding id: apply.ts reads the finding by organization first',
    methods: ['booksCheck.markApplied'],
  },
  {
    reason: 'by finding id: apply.ts and approve-core.ts read the finding by organization first',
    methods: ['booksCheck.setFindingStatus'],
  },
  {
    reason: 'by finding id: apply.ts undo reads the finding by organization first',
    methods: ['booksCheck.inverseOf'],
  },
  {
    reason: 'by id: apply.ts undoFixAll reads it by organization first',
    methods: ['booksCheck.markFixAllUndone'],
  },
  {
    reason: 'by payer key: callers build it from the profile’s payer or the signed-in person',
    methods: ['usage.countersFor', 'usage.weekCountOf', 'usage.firstEventsOf'],
  },
  {
    reason: 'the organizations inside each window: routes pass the person’s own profiles',
    methods: ['bills.overdueCounts'],
  },
  {
    reason: 'by read id: every caller passes a read it got by organization (or by its own sender)',
    methods: ['bankStatementReads.choices'],
  },
  {
    reason: 'across organizations: the import clean-up, each row naming its own',
    methods: ['contactImports.expired'],
  },
];

/** Takes an organization id and is NOT exercised here: classified, not covered. The list only shrinks (NOT_EXERCISED_COUNT). */
export const NOT_EXERCISED: readonly Listed[] = [
  {
    reason: 'Needs an outcome, a retainer or a correction built up over several writes; store-contract-m5, -m6 and -mut444 cover its rules, with organization filters on the agreement read.',
    methods: ['agreements.reduce', 'agreements.correct', 'agreements.appendVersion', 'agreements.updateContingencyTerms', 'agreements.recordOutcome', 'agreements.correctOutcome', 'agreements.createPostedCharge', 'agreements.listVersions', 'agreements.listRetainers'],
  },
  {
    reason: 'Needs a confirmed statement; bankStatementReads.confirm is exercised.',
    methods: ['bankStatementReads.confirmOf', 'bankStatementReads.undoConfirm', 'bankStatementReads.fileRemoved', 'payments.statementIncomeWithoutInvoice', 'payments.statementIncomeWithoutInvoiceCounts'],
  },
  {
    reason: 'An agent’s review is keyed by its sender as well; store-contract-agent-reviews covers the sender.',
    methods: ['bankStatementReads.createAgentReview', 'bankStatementReads.getAgentReview', 'bankStatementReads.listAgentReviews', 'bankStatementReads.markAgentReviewOpened'],
  },
  {
    reason: 'Needs a row that an exercised method first deletes, returns or removes.',
    methods: ['booksCheck.restoreReceipt', 'booksCheck.restoreExpense', 'cheques.undoReturn', 'businessPapers.restore', 'documentNotes.restore'],
  },
  {
    reason: 'Needs a file or a sibling in a particular state.',
    methods: ['attachments.linkPaper', 'expenseReceipts.fileAsExpenseWithPair', 'expenseReceipts.countPendingSince', 'inboundEmails.keptOriginal', 'booksCheck.dismissedFindings', 'expenseCategories.seed'],
  },
  {
    reason: 'Needs an invoice with a credited or converted counterpart, or a delivery.',
    methods: ['issuing.paidByOf', 'issuing.cancellationsOf', 'issuing.fromQuoteOf', 'issuing.recordSend', 'issuing.deliveryOf', 'issuing.saveDelivery', 'issuing.openHoldsForEntries', 'refunds.list'],
  },
  {
    reason: 'Settings flags read or written by organization id alone.',
    methods: ['issuing.offerSendOrganizationIds', 'issuing.documentTypeSwitches', 'issuing.setDocumentTypeSwitches', 'issuing.learnedSignals', 'businessBrand.get', 'businessBrand.changed', 'businessBrand.save', 'brandPacks.get', 'integrations.fixLinksOf', 'accountingExport.getCardMap', 'accountingExport.putCardMap'],
  },
  {
    reason: 'Approval of an incoming invoice writes through payments, receivables and documents; those are exercised one by one.',
    methods: ['incomeInvoices.directionCounts', 'incomeInvoices.markMoved', 'incomeInvoices.claimForApproval', 'incomeInvoiceApprovals.approve', 'incomeInvoiceApprovals.walkInCustomerOf'],
  },
  {
    reason: 'The copy address: the second call for one profile changes nothing, so a control needs a profile with none.',
    methods: ['invoiceCopies.ensureAddress', 'invoiceCopies.replacedSince', 'invoiceCopies.recent'],
  },
  {
    reason: 'Form 101 versions need an open invitation and a locked form; store-contract-form101 covers them.',
    methods: ['form101.getVersion', 'form101.listVersions', 'form101.listQueue', 'form101.decide', 'form101.listAttachments', 'form101.completeFiles', 'form101.createInvitation', 'form101.currentInvitation', 'form101.revokeInvitations', 'form101.acceptedYears'],
  },
  {
    reason: 'Needs a salary expense under the salaries category.',
    methods: ['payroll.salaryCandidates', 'payroll.salariesWithoutPayslip'],
  },
  {
    reason: 'An accountant’s desk: needs an office, its staff and a client grant.',
    methods: ['clientRecords.get', 'clientRecords.put', 'clientRecords.markIdentitySeen', 'clientRecords.setManager', 'clientRecords.setCustomerLink', 'accountantGrants.listLeft', 'accountantGrants.dismiss', 'accountantGrants.adoptOffice', 'accountantGrants.findActiveViaOffice', 'accountantGrants.listForOffice', 'accountantRequests.accept', 'accountantMessages.cadenceOf', 'officeEntries.listFor'],
  },
  {
    reason: 'Conversations between a profile and its accountant: needs a grant, a thread and its messages.',
    methods: ['support.createConversation', 'support.openInquiry', 'support.inquiriesOf', 'support.openInquiriesFor', 'support.pairThread', 'support.listForProfile', 'support.listForAccountant', 'support.unreadByProfile', 'support.unreadThreadsOf', 'support.accountantMessagesOf', 'support.startThreadFile'],
  },
  {
    reason: 'Team changes: need a firm with members in several roles; store-contract-firm-roles covers them.',
    methods: ['memberships.setRole', 'memberships.addFromTeam', 'memberships.removeMember', 'firmInvitations.create', 'firmInvitations.resend', 'firmInvitations.revoke', 'firmInvitations.listPending', 'ownerInvites.invite', 'ownerInvites.requestHandover', 'externalIdentities.syncMembers', 'externalIdentities.listByOrganization', 'apiKeys.listByOrganization'],
  },
  {
    reason: 'VAT period records are opened by the daily sweep; settings and rhythm are exercised.',
    methods: ['vatPeriods.recordOf', 'vatPeriods.viewsOf', 'vatPeriods.latestOf', 'vatPeriods.confirmedOf', 'vatPeriods.markDone', 'vatPeriods.review'],
  },
  {
    reason: 'Billing across a person’s businesses: keyed by the paying person, with their organizations beside.',
    methods: ['billing.factsFor', 'billing.setActiveBusinesses', 'billing.pilotRecapCounts', 'billing.replaceGrant'],
  },
  {
    reason: 'Prompts and counts kept per profile or per person.',
    methods: ['reminders.profilePromptsOf', 'reminders.answerProfilePrompt', 'reminders.expenseEntryCounts', 'reminders.ladderUsage', 'usage.record'],
  },
  {
    reason: 'Email senders are the person’s own; the organization is where they file.',
    methods: ['receiptEmailSenders.listOthersForOrganizations', 'receiptEmailSenders.add', 'receiptEmailSenders.setProfile'],
  },
  {
    reason: 'Records for the partner feed.',
    methods: ['partnerEvents.entityChanged', 'generalLedger.heldPartnerEvents'],
  },
];
/** Lower it with every probe added. Never raise it: a new method gets a probe. */
export const NOT_EXERCISED_COUNT = 124;

/**
 * MUT-2161: a row of the caller's own organization that points at another organization's record. The store takes the id
 * as given; the route in front reads that record inside the caller's organization first, so no request reaches it. A gap
 * is pinned: its probe fails once the store refuses, and then the entry goes.
 */
export const KNOWN_GAPS: Readonly<Record<string, { why: string; only?: 'Prisma' }>> = {
  'externalReferences.link (to A’s customer)': { why: 'entityId is not checked. Routes: malafat/two-way.ts adoptionTarget reads the customer or project by organization first.' },
  'attachments.create (on A’s customer and project)': { why: 'customerId, projectId and paymentId are not checked. Route: routes/attachments.ts assertTarget.' },
  'expenses.create (with A’s customer, project, category, vendor and card)': { why: 'the five links are not checked. Routes: expenses/compose.ts resolveLinks and assertCategoryChoosable, payment-accounts/compose.ts resolvePaymentAccount.' },
  'expenses.update (own expense to A’s customer, project, category and vendor)': { why: 'as expenses.create. Route: routes/expenses.ts, the same checks on the merged links.' },
  'expenses.setPaidWith (own expense with A’s card)': { why: 'paymentAccountId is not checked. Route: payment-accounts/compose.ts resolveAccountOnChange.' },
  'expenseGroups.setOverride': { why: 'neither the group nor the expense is checked. Route: routes/expense-groups.ts mustGetGroup and mustGetExpense.' },
  'expenseReceipts.create (on A’s expense)': { why: 'expenseId is not checked. Route: expenses/receipts-compose.ts mustGetExpense.' },
  'expenseReceipts.setDraft (own receipt with A’s category and customer)': { why: 'the draft is not checked. Route: routes/receipts.ts draft-fill.' },
  'bills.create (from A’s vendor and category)': { why: 'vendorId and categoryId are not checked. Route: bills/compose.ts prepareBillCreate (the vendor is resolved by name in the organization).' },
  'bills.update (own bill to A’s vendor and category)': { why: 'as bills.create. Route: bills/compose.ts prepareBillPatch.' },
  'budgets.create (with A’s category)': { why: 'a line’s category, customer and project are not checked. Route: routes/budgets.ts assertRefs.' },
  'bankStatementReads.create (on A’s card)': { why: 'paymentAccountId is not checked. Route: routes/bank-statements.ts reads the pressed account by organization.' },
  'issuing.attachExternal (to A’s receivable)': { why: 'entryId is not checked. Route: routes/external-invoices.ts entryOf.' },
  'payments.setPaymentAccount (own payment with A’s card)': { why: 'paymentAccountId is not checked. Route: payment-accounts/compose.ts resolvePaymentAccount.' },
  'payroll.startFile (on A’s employee)': { why: 'employeeId is not checked. Routes: payroll/service.ts, payslips.ts, guest.ts and form101 read the employee by organization, or by their own open link.' },
  'payroll.recordIdView': { why: 'writes the audit row it is given, on the caller’s own log, without reading the employee. Route: payroll/service.ts employeeOf.' },
  'statementLinks.create (for A’s customer)': { why: 'customerId is not checked. Routes: routes/statements.ts and routes/customer-reminders.ts customerOf.' },
  'quoteLinks.create (for A’s quote)': { why: 'quoteId is not checked. Route: routes/quote-links.ts ownQuote.' },
  'quoteDrafts.create (for A’s customer)': { why: 'customerId and replacesQuoteId are not checked. Route: routes/quotes.ts draftOf reads both by organization.' },
  'repeatSchedules.create (for A’s customer)': { why: 'customerId is not checked. Route: routes/repeat-schedules.ts reads the customer, or the document it repeats, by organization.' },
  'repeatSchedules.skip': { why: 'scheduleId is not checked. Route: routes/repeat-schedules.ts scheduleOf.' },
  'documentNotes.add (on A’s document)': { why: 'documentId is not checked. Route: routes/issued-document-notes.ts documentOf.' },
  'collectionCases.set (for A’s customer)': { only: 'Prisma', why: 'customerId is not checked, and Postgres takes the row the memory store refuses. Routes: routes/collections.ts customerOf; collections/sweep.ts uses the sequence’s own customer.' },
  'caseEvidence.start (for A’s customer)': { only: 'Prisma', why: 'customerId is not checked, and Postgres takes the row the memory store refuses. Route: routes/collections.ts customerOf.' },
  'businessPapers.createLink (to A’s paper)': { why: 'paperId is not checked. Route: routes/business-papers.ts takes the paper from the profile’s own current papers.' },
  'attachments.createPaper (on A’s document)': { why: 'issuedDocumentId is not checked. Routes: routes/issued-papers.ts documentOf and routes/paper-links.ts read the document by organization.' },
  'booksCheck.createFixAll (over A’s run)': { why: 'runId is not checked. Route: books-check/apply.ts fixAll compares the run’s organization first.' },
};
