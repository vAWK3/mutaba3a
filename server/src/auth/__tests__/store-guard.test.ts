import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { contextStorage } from 'hono/context-storage';
import { ApiError } from '../../errors.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { AppEnv } from '../middleware.js';
import { AGENT_STORE_METHODS, STORE_ACCESS, agentStoreGuard, principalStoreGuard, requestScopedStore, storeRefusal, unguarded, type MethodAccess } from '../store-guard.js';
import { PROFILE_DEPENDENT_DOMAINS, WRITABILITY_MATRIX, type Access, type Domain } from '../writability.js';

type Entry = [repo: string, method: string, access: MethodAccess];
const entries: Entry[] = Object.entries(STORE_ACCESS).flatMap(([repo, methods]) =>
  Object.entries(methods as Record<string, MethodAccess>).map(([method, access]) => [repo, method, access] as Entry),
);

const row = (domain: string) => WRITABILITY_MATRIX.find((r) => r.domain === domain)!;

function outcome(guard: ReturnType<typeof principalStoreGuard>, repo: string, method: string): string {
  try {
    guard.assertCanCall(repo, method);
    return 'allowed';
  } catch (err) {
    if (!(err instanceof ApiError)) throw err;
    return `${err.code}:${JSON.stringify(err.details ?? null)}`;
  }
}

function expected(access: MethodAccess, principal: 'apiKey' | 'session', writer: 'MALAFAT' | null): string {
  if (access === 'read' || access === 'control') return 'allowed';
  if (access === 'operator') return 'PRINCIPAL_NOT_ACCEPTED:null';
  // MUT-66: a signed-in person's own resource; no profile and no matrix domain apply.
  // MUT-763: creating a customer's account is a signed-in session's call too; the store re-checks the operator's approval.
  if (access === 'sessionOnly' || access === 'provision') return principal === 'session' ? 'allowed' : 'PRINCIPAL_NOT_ACCEPTED:null';
  if ('read' in access) return row(access.read)[principal] === 'none' ? 'PRINCIPAL_NOT_ACCEPTED:null' : 'allowed';
  const r = row(access.write);
  // MUT-65: the three profile-dependent domains are read-write for a session on a personal profile (writer === null), read-only on a Malafat-fed one — a wrapper over the matrix, not a matrix edit.
  if (principal === 'session' && PROFILE_DEPENDENT_DOMAINS.has(access.write as Domain)) {
    return writer === null ? 'allowed' : `READ_ONLY_PROFILE:${JSON.stringify({ domain: access.write, writerOfRecord: writer })}`;
  }
  const column: Access = r[principal];
  if (column === 'read-write') return 'allowed';
  return r.writerOfRecord === 'MALAFAT'
    ? `READ_ONLY_PROFILE:${JSON.stringify({ domain: access.write, writerOfRecord: writer })}`
    : 'PRINCIPAL_NOT_ACCEPTED:null';
}

describe('STORE_ACCESS', () => {
  it('classifies exactly the repository methods the store has', () => {
    const store = new MemoryLedgerStore() as unknown as Record<string, unknown>;
    for (const [repo, methods] of Object.entries(STORE_ACCESS)) {
      const live = Object.entries(store[repo] as Record<string, unknown>)
        // MUT-731: a repository's flag (billing.starterPlan, a value the guard passes through) is classified too, as
        // StoreAccess's type requires every member.
        // MUT-2420: so is `billingDetails.due` (the deadline, null when there is none).
        .filter(([k, v]) => typeof v === 'function' || typeof v === 'boolean' || `${repo}.${k}` === 'billingDetails.due')
        .map(([k]) => k)
        .sort();
      expect(Object.keys(methods).sort(), repo).toEqual(live);
    }
  });

  it('names a matrix domain for every domain-scoped method', () => {
    for (const [, , access] of entries) {
      if (typeof access === 'object') {
        const domain = 'read' in access ? access.read : access.write;
        expect(row(domain), domain).toBeDefined();
      }
    }
  });

  it('puts every expense repository method in the expenses domain, reads included (MUT-42)', () => {
    const expenseRepos = ['expenses', 'expenseCategories', 'expenseReceipts'];
    // MUT-255: the operator's cross-profile edit-rate figure is an exception, kept to /admin; so are MUT-441's read-job
    // methods, which only /jobs and the operator's grant reach, on the unguarded store.
    const crossProfile = new Set(['expenseReceipts.editRates', 'expenseReceipts.unfinishedUploadsBefore', 'expenseReceipts.dropUnfinishedUpload', 'expenseReceipts.claimRead', 'expenseReceipts.releaseRead', 'expenseReceipts.releaseMovedRead', 'expenseReceipts.setContentHash', 'expenseReceipts.setThumbnail', 'expenseReceipts.listThumbnailBacklog', 'expenseReceipts.listUnhashed', 'expenseReceipts.getForJob', 'expenseReceipts.existingContentHashes', 'expenseReceipts.setFingerprint', 'expenseReceipts.findApprovedByFingerprint', 'expenseReceipts.finishRead', 'expenseReceipts.listPendingForSweep', 'expenseReceipts.markBacklogPending', 'expenseReceipts.listServerReadToReview', 'expenseReceipts.resetForReread', 'expenseReceipts.getUploadedBy', 'expenseReceipts.listAiBackfillCandidates', 'expenseReceipts.markAiPending', 'expenseReceipts.claimAiRead', 'expenseReceipts.releaseAiRead', 'expenseReceipts.finishAiRead', 'expenseReceipts.listAiPendingForSweep',
      // MUT-1647: the Home ask's count reads the person's own uploads across their profiles (sessionOnly, the session's own id).
      'expenseReceipts.uploadedSuggestionsSince',
      // MUT-2606: the person's own bell reads its receipts by event key, on any profile (sessionOnly).
      'expenseReceipts.forBell']);
    const methods = entries.filter(([repo, method]) => expenseRepos.includes(repo) && !crossProfile.has(`${repo}.${method}`));
    expect(new Set(methods.map(([repo]) => repo))).toEqual(new Set(expenseRepos));
    for (const [repo, method, access] of methods) {
      expect(typeof access === 'object' && ('read' in access ? access.read : access.write), `${repo}.${method}`).toBe('expenses');
      // MUT-717: Malafat's key reads a connected firm's expenses (the routes decide which); every write stays refused.
      expect(outcome(principalStoreGuard('apiKey', null), repo, method), `${repo}.${method}`).toBe(typeof access === 'object' && 'read' in access ? 'allowed' : 'PRINCIPAL_NOT_ACCEPTED:null');
      expect(outcome(principalStoreGuard('session', 'MALAFAT'), repo, method), `${repo}.${method}`).toBe('allowed');
    }
  });

  it('MUT-507: the invoice inbox is the payments domain for people; its jobs are the operator\'s', () => {
    const jobs = new Set(['claimRead', 'releaseRead', 'finishRead', 'listPendingForSweep', 'saveSuggestion', 'listForCleanup', 'removeForCleanup', 'markAiPending', 'claimAiRead', 'releaseAiRead', 'finishAiRead', 'listAiPendingForSweep', 'closeAsDuplicate', 'existingContentHashes', 'sameNumber']);
    const methods = entries.filter(([repo]) => repo === 'incomeInvoices');
    expect(methods.length).toBeGreaterThan(jobs.size);
    for (const [, method, access] of methods) {
      if (jobs.has(method)) expect(access, method).toBe('operator');
      else expect(access, method).toEqual(['getById', 'list', 'counts', 'matchFacts', 'approvalClients', 'directionCounts', 'countUnknown'].includes(method) ? { read: 'payments' } : { write: 'payments' });
    }
  });

  it('keeps provisioning to the operator (ADR-037 decision 1)', () => {
    const operator = entries.filter(([, , a]) => a === 'operator').map(([r, m]) => `${r}.${m}`).sort();
    expect(operator).toEqual([
      // MUT-235: issued by /admin and redeemed by the two public setup routes, neither of which runs a guard.
      'accountPurge.claim',
      // MUT-333: the hard delete of closed accounts, from /jobs and /admin only.
      'accountPurge.countClosing',
      'accountPurge.finishStoragePurge',
      'accountPurge.listDue',
      'accountPurge.listStoragePurges',
      'accountPurge.planOf',
      'accountPurge.purge',
      'accountSetup.findByDigest',
      'accountSetup.issue',
      // MUT-366: the SIGNUP links the public signup route issues and the public redeem claims; pruned by the server's timer.
      'accountSetup.issueSignup',
      'accountSetup.pruneSignupLinks',
      'accountSetup.redeem',
      'accountSetup.redeemSignup',
      // MUT-559: the public invite signup, and selectProfile's last-viewed stamp, both on the unguarded store.
      // MUT-565: selectProfile's rank read, on the store beneath the guard.
      'accountantGrants.countActiveBefore',
      // MUT-2892: from the public waiting route.
      'accountantGrants.openTeamInvite',
      'accountantGrants.signupAndAccept',
      'accountantGrants.touchViewed',
      // MUT-981: the accountant-message dispatcher (a job) and the retention prune, on the unguarded store.
      'accountantMessages.claimDeliveries',
      'accountantMessages.claimDue',
      'accountantMessages.finishDelivery',
      'accountantMessages.materialize',
      'accountantMessages.prune',
      // MUT-2001: an account's erasure anonymises the requests addressed to it (operator, from the purge job).
      'accountantRequests.anonymiseForTarget',
      'apiKeys.create',
      'backgroundJobs.claim',
      'backgroundJobs.enqueue',
      'backgroundJobs.find',
      'backgroundJobs.latest',
      'backgroundJobs.prune',
      'backgroundJobs.save',
      'bankStatementReads.claim',
      'bankStatementReads.claimAgentPush',
      'bankStatementReads.finish',
      'bankStatementReads.listAgentPushDue',
      'bankStatementReads.listExpired',
      'bankStatementReads.listPendingForSweep',
      'bankStatementReads.release',
      'bankStatementReads.releaseAgentPush',
      'bankStatementReads.saveWindow',
      // BAR-38 (ADR-711 d5): the Identity link, read and written by the identity sign-in routes on the raw store.
      'barmajiyatIdentities.findByUid',
      'barmajiyatIdentities.link',
      'barmajiyatIdentities.noteEmail',
      'barmajiyatIdentities.unlink',
      // MUT-358: grants, links, trial starts and Stripe's mirror are the operator's (and, from MUT-360, the webhook's).
      // MUT-360: the Stripe webhook's event bookkeeping, also on the unguarded store.
      // MUT-1355: the daily accountant-trial end notices (a job, on the unguarded store).
      'billing.accountantTrialCandidates',
      'billing.beginStripeEvent',
      'billing.cardTrialCandidates',
      'billing.comebackCandidates',
      'billing.createGrant',
      'billing.finishStripeEvent',
      'billing.getAccount',
      'billing.getGrant',
      'billing.getSubscription',
      'billing.linkAccount',
      'billing.listAccounts',
      'billing.listGrants',
      // MUT-702 Part B: the Stripe sync marks the Solo trial used.
      'billing.markPaidTrialUsed',
      // MUT-535: the monthly summary run, on the unguarded store.
      'billing.monthlySummaryCandidates',
      'billing.offerRenewalCandidates',
      'billing.pastDueCandidates',
      // MUT-1102: the pilot-end notice log (the sweep, unguarded).
      'billing.pilotEndCandidates',
      'billing.pilotEndNoticesOf',
      'billing.pruneStripeEvents',
      'billing.recordPilotEndNotice',
      'billing.revokeGrant',
      'billing.saveAccount',
      'billing.saveSubscription',
      'billing.setGrantAllowance',
      'billing.setGrantEnd',
      'billing.setTrialStart',
      'billing.trialMailCandidates',
      // MUT-581: the paid-invoice mirror, written by the Stripe webhook and read by the operator report.
      'billingInvoices.attachDispute',
      'billingInvoices.attachRefund',
      'billingInvoices.getByProviderId',
      'billingInvoices.listByUser',
      'billingInvoices.recordPaid',
      // MUT-1061: the read sweep acts for no principal. MUT-1094: the daily prune of the files of deleted receipts.
      'booksCheck.markReceiptPurged',
      'booksCheck.receiptsDuePurge',
      'booksCheck.settledBatchesWithoutRun',
      // MUT-1883: only the import script (on the raw store) removes a brand pack, once it moved it into the profile.
      'brandPacks.remove',
      // MUT-1483: the email intake files a cheque on the store beneath the guard.
      // MUT-2012 (ADR-656): the expiry reminders' sweep, the purge, and the public paper link's lookup and open count; they run on the store beneath any guard.
      // MUT-2398: an office's list of document types, across its clients.
      'businessPapers.applyTypesReading',
      'businessPapers.expiringBy',
      'businessPapers.findLinkByDigest',
      'businessPapers.markReminded',
      'businessPapers.openTypesReading',
      'businessPapers.purgeOld',
      'businessPapers.recordLinkOpen',
      'businessSetup.addPeopleEditor',
      'businessSetup.listPeopleEditors',
      'businessSetup.peopleEditorApps',
      'businessSetup.releaseWriteLease',
      'businessSetup.removePeopleEditor',
      'businessSetup.takeWriteLease',
      'businessTeams.addMirrored',
      'businessTeams.claimDetails',
      'businessTeams.endDetails',
      'businessTeams.listTeamSourced',
      'businessTeams.noteDetails',
      'businessTeams.pendingDetails',
      'businessTeams.record',
      'businessTeams.releaseDetails',
      // MUT-2323: the daily collections run deletes removed evidence after its 30 days, unguarded.
      'caseEvidence.purgeOld',
      'chequeIntakes.create',
      // MUT-2322: the daily collections run reads every profile's open sequences and the auto-start profiles, unguarded.
      'collectionPolicies.autoStartProfiles',
      // MUT-2339: the daily collections push job's claim.
      'collectionPushLog.claim',
      'collectionSequences.listOpen',
      // MUT-1112: the operator's anonymous consent counts.
      'consents.counts',
      // MUT-1002: the daily check-in sweep (unguarded store).
      'dailyCheckin.candidates',
      'dailyCheckin.claimSend',
      'dailyCheckin.finishSend',
      'dailyCheckin.loggedBetween',
      'dailyCheckin.sendsOf',
      // MUT-2398: documents asked for through Makhzan: the routes check the grant and the office, beneath any guard.
      'documentRequestBatches.again',
      'documentRequestBatches.clientsOf',
      'documentRequestBatches.create',
      'documentRequestBatches.createList',
      'documentRequestBatches.deleteList',
      'documentRequestBatches.get',
      'documentRequestBatches.getList',
      'documentRequestBatches.hold',
      'documentRequestBatches.list',
      'documentRequestBatches.listsOf',
      'documentRequestBatches.nextWaiting',
      'documentRequestBatches.openRequests',
      'documentRequestBatches.requestsOf',
      'documentRequestBatches.settle',
      'documentRequestBatches.updateList',
      'documentRequests.abandon',
      'documentRequests.addToPapers',
      'documentRequests.applyReading',
      'documentRequests.claimEvent',
      'documentRequests.claimFile',
      'documentRequests.counts',
      'documentRequests.dropOrphans',
      'documentRequests.dropUnsent',
      'documentRequests.filesOf',
      'documentRequests.findByMakhzanId',
      'documentRequests.get',
      'documentRequests.getForClient',
      'documentRequests.listFor',
      'documentRequests.listForClient',
      'documentRequests.markDeclineSeen',
      'documentRequests.markFileOpened',
      'documentRequests.pruneEvents',
      'documentRequests.remindInApp',
      'documentRequests.settleEvent',
      'documentRequests.settleFile',
      'documentRequests.start',
      'documentRequests.storeFile',
      'documentRequests.takeEvent',
      'documentRequests.waitingForOffice',
      // MUT-359: the mail send log and suppression list, reached only by the mailer and the Resend webhook (unguarded store).
      'email.claimDelivery',
      'email.countDeliveries',
      'email.finishDelivery',
      'email.isSuppressed',
      'email.pruneDeliveries',
      'email.recentOutcomes',
      'email.sentKeys',
      'email.suppress',
      // MUT-1751: the entitlements service reads beneath the guard, once the route has decided who may ask.
      'entitlements.end',
      'entitlements.grant',
      'entitlements.liveRows',
      'entitlements.observe',
      // MUT-441: the read job, its sweep and the grant backlog, across every profile.
      'expenseReceipts.claimAiRead',
      'expenseReceipts.claimRead',
      // MUT-818: the daily prune of uploads that never finished, across every profile (a job).
      'expenseReceipts.dropUnfinishedUpload',
      // MUT-255: the receipt-scanning success measure, across every profile (counts only).
      'expenseReceipts.editRates',
      // MUT-1073: the email intake's duplicate check and its inbound-email rows run on the unguarded store (jobs, not people).
      'expenseReceipts.existingContentHashes',
      // MUT-1078: a receipt's fingerprint, written and looked up by the read job and the email intake.
      'expenseReceipts.findApprovedByFingerprint',
      // MUT-1009: the AI read's phase, its sweep and the opt-in's requester.
      'expenseReceipts.finishAiRead',
      'expenseReceipts.finishRead',
      // MUT-1013: the AI opt-in's backfill and `readFirst`, across the person's profiles on the unguarded store.
      'expenseReceipts.getForJob',
      'expenseReceipts.getUploadedBy',
      'expenseReceipts.listAiBackfillCandidates',
      'expenseReceipts.listAiPendingForSweep',
      'expenseReceipts.listPendingForSweep',
      // MUT-514: the operator's re-read command.
      'expenseReceipts.listServerReadToReview',
      'expenseReceipts.listThumbnailBacklog',
      'expenseReceipts.listUnhashed',
      'expenseReceipts.markAiPending',
      'expenseReceipts.markBacklogPending',
      'expenseReceipts.releaseAiRead',
      'expenseReceipts.releaseMovedRead',
      'expenseReceipts.releaseRead',
      'expenseReceipts.resetForReread',
      'expenseReceipts.setContentHash',
      'expenseReceipts.setFingerprint',
      'expenseReceipts.setThumbnail',
      'expenseReceipts.unfinishedUploadsBefore',
      // MUT-594/595: a seat's claim and lookup run in Sign in with Malafat, unguarded.
      'externalIdentities.claim',
      'externalIdentities.findBySubject',
      'externalIdentities.link',
      // MUT-433: per-user feature flags are written and listed by the operator only; /v1/me reads them sessionOnly.
      'features.grant',
      'features.holders',
      'features.offs',
      'features.revoke',
      'features.turnOff',
      // MUT-306: a firm invitation's public check and the new address's account from it, unguarded like the accountant invite.
      'firmInvitations.findByDigest',
      'firmInvitations.signup',
      // MUT-1901 (MUT-1902's public routes): the employee's Form 101 writes, with the invitation standing in for a person.
      'form101.createVersion',
      'form101.findInvitationByDigest',
      'form101.getInvitation',
      'form101.lastAccepted',
      'form101.lock',
      'form101.putAttachment',
      'form101.updateDraft',
      'form101.updateInvitation',
      // MUT-1093: ECB rates by day, read and cached by the books check's server code only.
      'fxDaily.get',
      'fxDaily.put',
      // MUT-1232: the goals job's lookups of when people did things.
      // MUT-1281: the ledger's replay and books check, beneath the guard.
      // MUT-1284: books check's reading of the books, beneath the guard.
      'generalLedger.audit',
      'generalLedger.partner',
      'generalLedger.replay',
      'generalLedger.sync',
      'goalFacts.times',
      // MUT-593: the operator's per-firm Malafat switch.
      'inboundEmails.deleteExpiredGmailConfirmations',
      'inboundEmails.deleteOutcomeRowsBefore',
      'inboundEmails.file',
      'inboundEmails.getById',
      'inboundEmails.listHeld',
      'inboundEmails.listHeldExpired',
      'inboundEmails.listStuck',
      'inboundEmails.orderSeen',
      'inboundEmails.saveGmailConfirmation',
      'inboundEmails.settle',
      'inboundEmails.start',
      // MUT-507: the invoice inbox's read job (and its AI phase, slice 6), its stored suggestion and the cleanup sweep, across every profile.
      'incomeInvoices.claimAiRead',
      'incomeInvoices.claimRead',
      // MUT-1297: the read job's duplicate-number close and the copies intake's bytes check, on the unguarded store.
      'incomeInvoices.closeAsDuplicate',
      'incomeInvoices.existingContentHashes',
      'incomeInvoices.finishAiRead',
      'incomeInvoices.finishRead',
      'incomeInvoices.listAiPendingForSweep',
      'incomeInvoices.listForCleanup',
      'incomeInvoices.listPendingForSweep',
      'incomeInvoices.markAiPending',
      'incomeInvoices.releaseAiRead',
      'incomeInvoices.releaseRead',
      'incomeInvoices.removeForCleanup',
      'incomeInvoices.sameNumber',
      'incomeInvoices.saveSuggestion',
      'integrations.setDelegation',
      // MUT-1883: Malafat's link templates, kept by the import script.
      'integrations.setFixLinks',
      // MUT-726: where a Tax Authority connect from Malafat may return.
      'integrations.setReturnHosts',
      // MUT-1297: the copies intake (the webhook, the job) and its upkeep in the invoice sweep, across every profile.
      'invoiceCopies.addressByLocalPart',
      'invoiceCopies.countSince',
      'invoiceCopies.deleteRowsBefore',
      'invoiceCopies.file',
      'invoiceCopies.fileUnread',
      'invoiceCopies.getEmail',
      'invoiceCopies.listHeld',
      'invoiceCopies.listHeldExpired',
      'invoiceCopies.listStuck',
      'invoiceCopies.settle',
      'invoiceCopies.startEmail',
      // MUT-1435: the email provider's delivery webhook (sent → delivered / bounced), on the unguarded store.
      'issuing.applyDeliveryEvent',
      // MUT-1962 (ADR-554): the business identity drift count reads every profile's issuer copy, on the unguarded store.
      'issuing.identityRows',
      'issuing.orphanedAllocationGrants',
      // MUT-1963: the reconcile job's write, on the unguarded store.
      'issuing.reconcileIdentity',
      // MUT-571 AC3: the re-consent reminder job reads every profile's connection end, on the unguarded store.
      'issuing.taxConnectionsEndingBetween',
      // MUT-644: closed profiles' issued documents: the hourly purge job and /admin only.
      'issuingRetention.erase',
      'issuingRetention.events',
      'issuingRetention.getClosed',
      'issuingRetention.listClosed',
      'issuingRetention.record',
      'issuingRetention.sweep',
      // MUT-2052: campaign mail senders, the public /go link, the daily job and Operator › Mail run on the unguarded store.
      'mailMeasurement.closeConversion',
      'mailMeasurement.markConverted',
      'mailMeasurement.markOptedOut',
      'mailMeasurement.measurement',
      'mailMeasurement.openConversions',
      'mailMeasurement.prune',
      'mailMeasurement.recordClick',
      'mailMeasurement.recordMailSend',
      'mailMeasurement.sendOf',
      'mailMeasurement.sentFeatures',
      // MUT-595: Sign in with Malafat runs on public routes, unguarded.
      'malafatSignIns.claimCallback',
      'malafatSignIns.claimCompletion',
      'malafatSignIns.claimResult',
      'malafatSignIns.create',
      'malafatSignIns.findByTicket',
      'malafatSignIns.issueTicket',
      'malafatSignIns.proveLink',
      'malafatSignIns.recordResult',
      'memberships.grant',
      // MUT-373: co-owners are added by the operator only (the pilot path; invites are MUT-306).
      'memberships.grantOwner',
      // MUT-834: the operator's immediate handover (/admin/v1/organizations/{id}/handover).
      'memberships.handOver',
      'memberships.revoke',
      // MUT-1230: the nightly learning job picks people and writes their profiles, on the unguarded store.
      'momentProfiles.dueForLearning',
      'momentProfiles.save',
      // MUT-1224: the operator's moment switches and counts, and the daily prune of the ledger.
      'moments.aggregatesSince',
      'moments.countsSince',
      'moments.prune',
      'moments.rowsOfUsers',
      'moments.rowsSince',
      'moments.setSwitch',
      'moments.switchChanges',
      // MUT-434: the OAuth protocol endpoints and agent authentication run unguarded, like sign-in; no credential calls these.
      'oauth.claimAssertion',
      'oauth.cleanup',
      'oauth.createAuthorizationRequest',
      'oauth.createClient',
      // MUT-593: the confidential client (admin routes and the token endpoint, unguarded).
      'oauth.createConfidentialClient',
      'oauth.disableClient',
      'oauth.exchangeCode',
      'oauth.findCode',
      'oauth.findGrant',
      'oauth.findToken',
      'oauth.findTokenById',
      'oauth.revokeAllForUser',
      'oauth.rotateRefresh',
      'oauth.touchGrant',
      'oauth.upsertCimdClient',
      // MUT-1725: the office's writer-of-record rows, noted only by the guard after an office write.
      'officeEntries.note',
      'organizations.create',
      // MUT-1899 (ADR-662 d7): the operator's per-profile switch that lets MTB3A own the money (operator console, raw store).
      'organizations.setMoneyOwnerMtb3a',
      // MUT-300, MUT-960: the admin team switch.
      'organizations.setTeam',
      // MUT-1098: an owner invite's public decline and signup (token in the body); no principal reaches them through the guard.
      'ownerInvites.decline',
      'ownerInvites.signupAndAccept',
      // MUT-1970: the partner outbox, read by the partner door and the drift job on the store beneath the guard.
      // MUT-1176: the pairing code and the device's token are looked up before anyone is authenticated.
      // MUT-2496: the job, the operator and the script; the papers write it themselves.
      'paperCopies.again',
      'paperCopies.claimCopy',
      'paperCopies.claimErasure',
      'paperCopies.erasuresWaiting',
      'paperCopies.overview',
      'paperCopies.papersOf',
      'paperCopies.queue',
      'paperCopies.setSwitch',
      'paperCopies.settleCopy',
      'paperCopies.settleErasure',
      'paperCopies.switchOf',
      'paperCopies.toCopy',
      'partnerDevices.activate',
      'partnerDevices.findByCodeDigest',
      'partnerDevices.findByPrefix',
      'partnerDevices.touch',
      'partnerEvents.businessIdentityVersion',
      'partnerEvents.claimDue',
      'partnerEvents.connectedProfiles',
      'partnerEvents.feed',
      'partnerEvents.laggingConnections',
      'partnerEvents.pushAgain',
      'partnerEvents.pushFailed',
      'partnerEvents.pushList',
      'partnerEvents.pushed',
      'partnerEvents.registerWebhook',
      'partnerEvents.removeWebhook',
      // MUT-2554: an app's business with its owner: the partner door and partner:owners, on the raw store.
      'partnerProfiles.addFromTeam',
      'partnerProfiles.assignOwner',
      'partnerProfiles.connectOwned',
      'partnerProfiles.hasLeftovers',
      'partnerProfiles.listConnectable',
      'partnerProfiles.listOwnerless',
      'partnerProfiles.provision',
      // MUT-580: the partner program (referrals, links, report facts); reached from sessions-checked routes and jobs.
      'partners.activeLinkOf',
      'partners.expireDue',
      'partners.findActiveByCode',
      'partners.getLink',
      'partners.markPaying',
      'partners.override',
      'partners.record',
      'partners.referralOf',
      'partners.reportFacts',
      'partners.rotate',
      'partners.setTermsStatus',
      'partners.termsAcceptances',
      'partners.termsStatusHistory',
      // MUT-115: passkey sign-in's own reads and writes run on the public routes, unguarded; no credential calls them.
      'passkeys.findByCredentialId',
      'passkeys.pruneChallenges',
      'passkeys.recordUse',
      // MUT-1147: the payroll retention sweep is a job on the store beneath the guard.
      'payroll.claimForPurge',
      // MUT-993: an upload link's public routes look its token up beneath the guard (the token is the credential).
      'payroll.findUploadLinkByDigest',
      'payroll.listFileKeys',
      'payroll.listPurgeable',
      'payroll.purgeEmployee',
      // MUT-2431: filed hours are read and written beneath the guard only, by payroll/hours/.
      'payrollHours.file',
      'payrollHours.filedTo',
      'payrollHours.list',
      'payrollHours.recordView',
      'payrollHours.sealedFor',
      'payrollHours.tell',
      'payrollHours.untold',
      'payrollHours.waiting',
      // MUT-950: the operator's plan-limit change (PUT /admin/v1/plan-limits).
      'planLimits.apply',
      // MUT-763: the operator's approval of an accountant, the origin of a provisioned account and its setup link (create and approvalOf are class `provision`).
      // MUT-764: the operator's list of unclaimed accounts.
      // MUT-1233: the monthly product-news issues are the operator console's, run by its job route.
      'productNews.approve',
      'productNews.get',
      'productNews.guidePeople',
      'productNews.guidePersonOf',
      'productNews.list',
      'productNews.markSent',
      'productNews.recipientsPage',
      'productNews.saveDraft',
      'provision.claimOf',
      'provision.expireUnclaimed',
      'provision.failClaimCode',
      'provision.listUnclaimed',
      'provision.originOf',
      'provision.remindedStages',
      'provision.setApproval',
      'provision.setupLinkOf',
      'provision.sweepRows',
      // MUT-780: the sender's device read and its pruning of dead tokens run on the store beneath the guard.
      'pushDevices.listLive',
      'pushDevices.removeByIds',
      // MUT-1072: the sender's public confirm and the intake's lookups (token or address in hand); no principal reaches them through the guard.
      // MUT-2010: a customer's quote page finds its link by the token's digest and counts the open; the public page runs on the store beneath any guard.
      'quoteLinks.findByTokenDigest',
      'quoteLinks.recordOpen',
      'quoteLinks.requestChanges',
      'receiptEmailSenders.findByTokenDigest',
      'receiptEmailSenders.findVerifiedByKey',
      'receiptEmailSenders.verify',
      // MUT-2257 (ADR-661): filing a review, the reviewer roster and the approved-reviews export (operator console and admin token).
      'reviewDesk.approvedSince',
      'reviewDesk.createItem',
      // MUT-2259: the daily reviewer mail (support sweep) reads the last notice.
      'reviewDesk.lastNotice',
      'reviewDesk.listReviewers',
      'reviewDesk.setReviewer',
      // MUT-56: the malware scan sweep and the operator's rescan run on the unguarded store.
      'scans.applyVerdict',
      'scans.claimNext',
      'scans.failExhausted',
      'scans.markFailed',
      'scans.pinGeneration',
      'scans.report',
      'scans.rescan',
      // MUT-1151 (ADR-420): the attack detector runs beneath the guard (like sign-in); incidents are the operator's.
      'security.addAlert',
      'security.closeIncident',
      'security.countFailure',
      'security.listIncidents',
      'security.mailedSince',
      'security.markMailed',
      'security.openIncident',
      'security.prune',
      'security.recordDevice',
      // MUT-461: the operator's account view counts a person's live sessions.
      'sessions.countLiveForUser',
      // MUT-314: the period download's stream checks, on the base store, that the minting session still works.
      'sessions.getById',
      'sessions.revokeAllForUser',
      // MUT-560: the public share-link routes and shareLinkAccess read, count and stamp on the base store.
      'shareLinks.addOrRotateViewer',
      // MUT-382: the purge job's sweep of ended links' viewers.
      'shareLinks.deleteEndedViewers',
      'shareLinks.findByTokenDigest',
      'shareLinks.findViewerByDigest',
      'shareLinks.recordFailedPin',
      'shareLinks.touchOpened',
      'shareLinks.touchViewer',
      // MUT-618: emailed sign-in codes, issued and tried on the public routes (unguarded); pruned by the server's timer.
      'signInCodes.attempt',
      'signInCodes.issue',
      'signInCodes.prune',
      // MUT-367: the signup review queue, the operator's alone (/admin and the CLI); the digest reads it unguarded.
      'signupReviews.approve',
      'signupReviews.decline',
      'signupReviews.digestFacts',
      'signupReviews.findByUser',
      'signupReviews.list',
      'signupReviews.markNotified',
      // MUT-665: the public statement page reads a link by digest and counts opens beneath any guard.
      'statementLinks.findByTokenDigest',
      'statementLinks.recordOpen',
      // MUT-1240 (ADR-470): the support queue, audited reads, saved replies, settings writes and support names: the
      // operator console's desk on the base store.
      'support.byReplyTokenHash',
      // MUT-1245 (ADR-498): offering a call, the allowance count and the 30-minute reminder.
      'support.callReminderCandidates',
      'support.claimCallReminder',
      'support.claimNudge',
      'support.claimView',
      'support.countCallsOffered',
      'support.createSavedReply',
      'support.deleteSavedReply',
      // MUT-1714: the unsent conversation files' prune, from the daily job.
      'support.deleteUnsentThreadFile',
      'support.externalIdSeen',
      'support.metricRows',
      'support.nudgeCandidates',
      'support.offerCall',
      'support.operators',
      'support.purgeBefore',
      'support.queue',
      'support.saveSettings',
      'support.savedReplies',
      'support.setSupportName',
      'support.unsentThreadFilesBefore',
      // MUT-1406: the one-off ID backfill is a job on the store beneath the guard.
      'taxIdentities.listIdBackfill',
      'taxIdentities.setBackfilledId',
      // MUT-1151: the operator's list of issuers still without two-step sign-in.
      'twoFactor.issuingOwnersWithoutTwoFactor',
      // MUT-710: expired two-step challenges, pruned by the server's timer.
      'twoFactor.pruneChallenges',
      // MUT-735 (ADR-281): the usage reports, the prune job and account closure's purge.
      'usage.byProfile',
      'usage.people',
      'usage.prune',
      'usage.purgeSubject',
      'usage.rollup',
      'usage.routeTotals',
      'usage.standing',
      'users.create',
      // MUT-527: the operator console's account list.
      'users.listForOperator',
      // MUT-324 T1: the operator's terms report.
      'users.listLatestTermsVersions',
      // MUT-459: only the admin token marks an operator.
      'users.setOperator',
      'users.setPassword',
      'users.setStatus',
      // MUT-2266/2268: the site page behind a sign-up, the operator's.
      'users.siteAcquisitionOf',
      'users.siteSignupsSince',
      // MUT-782 (ADR-343): the daily VAT period sweep and its follow-ups, on the unguarded store.
      'vatPeriods.announce',
      'vatPeriods.markFollowUpSent',
      'vatPeriods.sweepTargets',
    ]);
  });
});

describe('storeRefusal on the three profile-dependent rows (MUT-65)', () => {
  it('lets a session write payments/customers/projects on a personal profile', () => {
    for (const domain of ['payments', 'customers', 'projects'] as const) {
      expect(storeRefusal('session', null, { write: domain })).toBeNull();
    }
  });

  it('refuses a session the same write on a Malafat-fed profile, READ_ONLY_PROFILE', () => {
    expect(storeRefusal('session', 'MALAFAT', { write: 'payments' })?.code).toBe('READ_ONLY_PROFILE');
    expect(storeRefusal('session', 'MALAFAT', { write: 'payments' })?.details).toEqual({ domain: 'payments', writerOfRecord: 'MALAFAT' });
  });

  it('agreements stays out of session reach even on a personal profile (not one of the three named rows)', () => {
    expect(storeRefusal('session', null, { write: 'agreements' })?.code).toBe('READ_ONLY_PROFILE');
  });

  it('the new receivables.createAdjustment/softDeleteAdjustment are classified payments:write', () => {
    expect(STORE_ACCESS.receivables.createAdjustment).toEqual({ write: 'payments' });
    expect(STORE_ACCESS.receivables.softDeleteAdjustment).toEqual({ write: 'payments' });
  });
});

describe('owned profiles (MUT-182)', () => {
  it('gives a person their own standalone profiles through sessionOnly methods, and an API key none of them (G1)', () => {
    const owned = ['createOwned', 'countOwnedBy', 'updateOwned', 'typeChangeImpact'] as const;
    for (const method of owned) {
      const access = STORE_ACCESS.organizations[method];
      expect(access, method).toBe('sessionOnly');
      expect(storeRefusal('session', null, access), method).toBeNull();
      expect(storeRefusal('apiKey', null, access)?.code, method).toBe('PRINCIPAL_NOT_ACCEPTED');
    }
    // Firms and Malafat tenants still come only from the operator (ADR-037 decision 1, MUT-182 amendment).
    expect(storeRefusal('session', null, STORE_ACCESS.organizations.create)?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });
});

describe('per-user feature flags (MUT-433)', () => {
  it("lets a session read its own flags for /v1/me and refuses an API key; MUT-434's MCP principal must be added here", () => {
    const access = STORE_ACCESS.features.activeFor;
    expect(access).toBe('sessionOnly');
    expect(storeRefusal('session', null, access)).toBeNull();
    expect(storeRefusal('apiKey', null, access)?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });
});

describe('the MCP agent guard (MUT-435)', () => {
  const guard = agentStoreGuard();

  it('opens exactly the methods the read, write and receipt tools call, nothing else (MUT-435/436/437)', () => {
    expect([...AGENT_STORE_METHODS].sort()).toEqual([
      'agentWriteLock.run',
      'audit.append',
      'audit.countSince',
      'bankStatementReads.choices',
      'bankStatementReads.createAgentReview',
      'bankStatementReads.listAgentReviews',
      'bankStatementReads.priorRowKeys',
      'customers.getById',
      'customers.list',
      'expenseCategories.getById',
      'expenseCategories.list',
      'expenseReceipts.complete',
      'expenseReceipts.completeOnExpense',
      'expenseReceipts.countPendingSince',
      'expenseReceipts.countReadyByExpenseIds',
      'expenseReceipts.create',
      'expenseReceipts.getById',
      'expenseReceipts.list',
      'expenseReceipts.listByExpense',
      'expenseReceipts.papersCarrying',
      'expenseReceipts.papersOnExpenses',
      'expenseReceipts.setKey',
      'expenses.create',
      'expenses.getById',
      'expenses.list',
      'expenses.vendorChargesBy',
      'idempotency.claim',
      'idempotency.complete',
      'idempotency.fail',
      'inboxEntries.create',
      'inboxEntries.fileAsExpense',
      'inboxEntries.getById',
      'inboxEntries.list',
      'inboxEntries.listMatchCandidates',
      'memberships.find',
      'memberships.listByUser',
      'organizations.getById',
      'projects.getById',
      'userIdempotency.claim',
      'userIdempotency.complete',
      'userIdempotency.fail',
      'vendorAliases.listOf',
      'vendors.resolve',
      'vendors.search',
      'vendors.touch',
    ]);
  });

  it('allows every listed method and refuses every other classified one, read class included', () => {
    for (const [repo, method] of entries) {
      expect(outcome(guard, repo, method), `${repo}.${method}`).toBe(AGENT_STORE_METHODS.has(`${repo}.${method}`) ? 'allowed' : 'PRINCIPAL_NOT_ACCEPTED:null');
    }
  });

  it('lists only classified methods, none of them operator-only', () => {
    for (const name of AGENT_STORE_METHODS) {
      const [repo, method] = name.split('.') as [string, string];
      const access = (STORE_ACCESS as Record<string, Record<string, MethodAccess>>)[repo]?.[method];
      expect(access, name).toBeDefined();
      expect(access, name).not.toBe('operator');
    }
  });

  it('still throws on a method nobody classified', () => {
    expect(() => guard.assertCanCall('expenses', 'notAMethod')).toThrow('Unclassified store method expenses.notAMethod');
  });
});

describe('the entries feed (MUT-270)', () => {
  it('lets a session read the feed across its own profiles, on any profile writer, and refuses an API key', () => {
    const access = STORE_ACCESS.entries.list;
    expect(access).toBe('sessionOnly');
    expect(storeRefusal('session', null, access)).toBeNull();
    expect(storeRefusal('session', 'MALAFAT', access)).toBeNull();
    expect(storeRefusal('apiKey', null, access)?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });
});

describe('the inbox (MUT-66)', () => {
  it('accepts a session and no other principal for the six session-only methods', () => {
    expect(storeRefusal('session', null, 'sessionOnly')).toBeNull();
    expect(storeRefusal('session', 'MALAFAT', 'sessionOnly')).toBeNull();
    expect(storeRefusal('apiKey', null, 'sessionOnly')?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });

  // MUT-240: countByUser moved from operator to sessionOnly so the Capture hub's own
  // GET /v1/inbox/count route can call it; /admin's per-user lookup runs with no guard
  // at all, so this reclassification does not change what it can reach.
  it('classifies the inbox’s own methods: sessionOnly to capture and to count, the ledger’s own domains to file', () => {
    expect(STORE_ACCESS.inboxEntries).toEqual({
      create: 'sessionOnly',
      getById: 'sessionOnly',
      list: 'sessionOnly',
      update: 'sessionOnly',
      delete: 'sessionOnly',
      countByUser: 'sessionOnly',
      listMatchCandidates: 'sessionOnly',
      fileAsExpense: { write: 'expenses' },
      fileAsIncome: { write: 'payments' },
    });
  });

  it('refuses an API key a filing exactly where it already refuses the direct create', () => {
    // expenses' apiKey column is `none`, so this is PRINCIPAL_NOT_ACCEPTED, not a read-only-profile case.
    expect(storeRefusal('apiKey', null, STORE_ACCESS.inboxEntries.fileAsExpense)?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
    expect(storeRefusal('apiKey', null, STORE_ACCESS.expenses.create)?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });

  /**
   * The load-bearing assertion behind the design's claim that filing needed no
   * inbox-specific writability logic: filing-as-income is refused on a
   * Malafat-fed profile purely because its classification is the same
   * `{ write: 'payments' }` the direct create carries.
   */
  it('refuses filing as income on a Malafat-fed profile, and allows it on a personal one — straight off the matrix', () => {
    const refusal = storeRefusal('session', 'MALAFAT', STORE_ACCESS.inboxEntries.fileAsIncome);
    expect(refusal?.code).toBe('READ_ONLY_PROFILE');
    expect(refusal?.details).toEqual({ domain: 'payments', writerOfRecord: 'MALAFAT' });
    expect(storeRefusal('session', null, STORE_ACCESS.inboxEntries.fileAsIncome)).toBeNull();
  });

  it('lets filing as an expense land on any profile the person belongs to, Malafat-fed included', () => {
    expect(storeRefusal('session', 'MALAFAT', STORE_ACCESS.inboxEntries.fileAsExpense)).toBeNull();
    expect(storeRefusal('session', null, STORE_ACCESS.inboxEntries.fileAsExpense)).toBeNull();
  });

  it('mints no new matrix domain for the inbox', () => {
    expect(WRITABILITY_MATRIX.map((r) => r.domain)).not.toContain('inbox');
    // MUT-61 minted `capture` and MUT-568 (ADR-260) `issuing` and MUT-308 (ADR-360) `bills` and MUT-1882 (ADR-543) `people` and MUT-1280 (ADR-564) `ledger` and MUT-1751 (ADR-519) `entitlements` on purpose; anything else appearing here is a new row nobody decided on.
    expect(WRITABILITY_MATRIX.map((r) => r.domain)).toEqual(['integration', 'customers', 'projects', 'agreements', 'payments', 'attachments', 'summaries', 'audit', 'expenses', 'capture', 'identity', 'conversions', 'issuing', 'bills', 'people', 'ledger', 'budgets', 'entitlements']);
  });
});

describe('storeRefusal on the expenses row', () => {
  it('lets a session write expenses on a Malafat-fed profile', () => {
    expect(storeRefusal('session', 'MALAFAT', { write: 'expenses' })).toBeNull();
  });

  it('refuses Malafat’s key any expense write, as not its business', () => {
    expect(storeRefusal('apiKey', null, { write: 'expenses' })?.code).toBe('PRINCIPAL_NOT_ACCEPTED');
  });

  it('lets Malafat’s key read expenses (MUT-717) and a session read too', () => {
    expect(storeRefusal('apiKey', null, { read: 'expenses' })).toBeNull();
    expect(storeRefusal('session', null, { read: 'expenses' })).toBeNull();
    expect(storeRefusal('apiKey', null, { read: 'summaries' })).toBeNull();
  });
});

describe.each([
  ['session', 'MALAFAT'],
  ['session', null],
  ['apiKey', null],
] as const)('%s guard (writer of record %s)', (principal, writer) => {
  const guard = principalStoreGuard(principal, writer);
  it.each(entries)('%s.%s', (repo, method, access) => {
    expect(outcome(guard, repo, method)).toBe(expected(access, principal, writer));
  });
});

describe('requestScopedStore', () => {
  function app(store: MemoryLedgerStore, guard: ReturnType<typeof principalStoreGuard> | null) {
    const scoped = requestScopedStore(store);
    const a = new Hono<AppEnv>();
    a.use(contextStorage());
    a.use(async (c, next) => {
      if (guard) c.set('storeGuard', guard);
      await next();
    });
    a.post('/write', async (c) => {
      try {
        await store.organizations.create({ name: 'X', slug: `x-${Math.random().toString(36).slice(2)}`, defaultCurrency: 'ILS', timezone: 'UTC' });
        const org = (await scoped.organizations.list())[0]!;
        await scoped.customers.create({ organizationId: org.id, name: 'Haddad', email: null, phone: null, notes: null, vatTreatment: null }, new Date());
        return c.json({ ok: true });
      } catch (err) {
        return c.json({ code: err instanceof ApiError ? err.code : 'OTHER' }, 400);
      }
    });
    a.post('/system', async (c) => {
      const org = (await scoped.organizations.list())[0]!;
      await unguarded(scoped).customers.create({ organizationId: org.id, name: 'System', email: null, phone: null, notes: null, vatTreatment: null }, new Date());
      return c.json({ ok: true });
    });
    return { a, scoped };
  }

  it('refuses a write the request’s guard does not allow, before it reaches the store', async () => {
    const store = new MemoryLedgerStore();
    const { a } = app(store, principalStoreGuard('session', 'MALAFAT'));
    const res = await a.request('/write', { method: 'POST' });
    expect(await res.json()).toEqual({ code: 'READ_ONLY_PROFILE' });
    const org = (await store.organizations.list())[0]!;
    expect((await store.customers.list(org.id, {}, { limit: 10, cursor: null })).items).toEqual([]);
  });

  it('MUT-65: lets a session on a personal profile (writer null) write where a Malafat-fed one is refused', async () => {
    const store = new MemoryLedgerStore();
    const { a } = app(store, principalStoreGuard('session', null));
    const res = await a.request('/write', { method: 'POST' });
    expect(await res.json()).toEqual({ ok: true });
    const org = (await store.organizations.list())[0]!;
    expect((await store.customers.list(org.id, {}, { limit: 10, cursor: null })).items.map((c) => c.name)).toEqual(['Haddad']);
  });

  it('lets system work through unguarded()', async () => {
    const store = new MemoryLedgerStore();
    await store.organizations.create({ name: 'Y', slug: 'y-firm', defaultCurrency: 'ILS', timezone: 'UTC' });
    const { a } = app(store, principalStoreGuard('session', 'MALAFAT'));
    expect((await a.request('/system', { method: 'POST' })).status).toBe(200);
    const org = (await store.organizations.list())[0]!;
    expect((await store.customers.list(org.id, {}, { limit: 10, cursor: null })).items.map((c) => c.name)).toEqual(['System']);
  });

  it('refuses provisioning under any guard', async () => {
    const scoped = requestScopedStore(new MemoryLedgerStore());
    const a = new Hono<AppEnv>();
    a.use(contextStorage());
    a.use(async (c, next) => {
      c.set('storeGuard', principalStoreGuard('apiKey', null));
      await next();
    });
    a.post('/org', async (c) => {
      await scoped.organizations.create({ name: 'X', slug: 'x-firm', defaultCurrency: 'ILS', timezone: 'UTC' });
      return c.json({ ok: true });
    });
    a.onError((err, c) => c.json({ code: err instanceof ApiError ? err.code : 'OTHER' }, 403));
    expect(await (await a.request('/org', { method: 'POST' })).json()).toEqual({ code: 'PRINCIPAL_NOT_ACCEPTED' });
  });

  it('passes through when the request carries no guard, and outside any request', async () => {
    const store = new MemoryLedgerStore();
    const { a, scoped } = app(store, null);
    expect((await a.request('/write', { method: 'POST' })).status).toBe(200);
    await expect(scoped.ping()).resolves.toBeUndefined();
    const org = await scoped.organizations.create({ name: 'Z', slug: 'z-firm', defaultCurrency: 'ILS', timezone: 'UTC' });
    expect(org.slug).toBe('z-firm');
  });
});
