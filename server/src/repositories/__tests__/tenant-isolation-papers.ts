import type { FileHoursInput } from '../../payroll/hours/records.js';
import { randomUUID } from 'node:crypto';
import type { AuditEventInput, LedgerStore, NewChecklistItem, PayMethodInput, UsageStamp } from '../ports.js';
import { EMPTY_SNAPSHOT, type RequestReading } from '../../document-requests/records.js';
import type { CollectionPolicyInput } from '../../collections/records.js';
import type { TaxIdentityWrite } from '../../tax-identity/records.js';
import { MARK, TODAY, at, noAudit } from './tenant-isolation-values.js';

/** MUT-2161: what hangs off A's profile beside its ledger: staff and payslips, tax identity, links, collections, papers, grants. */

export const DIGEST = 'd'.repeat(64);
export const DAY_START = at(-60);
export const auditRow = (organizationId: string, userId: string): AuditEventInput => ({ organizationId, actorType: 'USER', actorId: userId, action: 'isolation.test', entityType: 'test', entityId: null, requestId: null });
export const checklist: NewChecklistItem[] = [{ group: 'START', itemKey: 'il.id_card', templateVersion: 1, required: true, sortOrder: 10 }];
export const employee = (organizationId: string, userId: string, name: string) => ({
  organizationId, firstName: name, lastName: name, idNumberSealed: 'v1.sealed.value', idNumberDigest: randomUUID().replaceAll('-', '').padEnd(64, '0'), idNumberLast4: '6782', startOn: '2026-11-01', endOn: null, jurisdiction: 'IL', createdByUserId: userId, at: at(1),
});
export const taxIdentity = (legalName: string): TaxIdentityWrite => ({ legalName, tradeName: null, businessType: 'COMPANY', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: '514321098', withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null });
export const payMethod: PayMethodInput = { kind: 'PAY_LINK', onByDefault: true, paymentAccountId: null, url: 'https://pay.example.test/a', chequePayee: null, officeHours: null };
export const policy: CollectionPolicyInput = { stages: null, autoStart: false, minDaysBetweenSteps: null, caseMinDaysOverdue: null, caseMinAmount: null, caseMinAttempts: null, defaultLevel: null };
export const schedule = (organizationId: string, customerId: string, userId: string) => ({
  id: randomUUID(), organizationId, customerId, docType: 'TAX_INVOICE', currency: 'ILS', language: 'he', body: {}, customerOrderRef: null, interval: 1, day: 1, firstDate: '2027-01-01', endKind: 'NONE' as const, endDate: null, endCount: null, dueFrom: null, pausedAt: null,
  pausedReason: null, endedAt: null, fromDocumentId: null, createdByUserId: userId, createdAt: at(1),
});
export const quoteDraft = (organizationId: string, customerId: string, userId: string) => ({ id: randomUUID(), organizationId, customerId, replacesQuoteId: null, currency: 'ILS', title: MARK, grossMinor: 100n, validUntil: null, body: { notes: MARK }, createdByUserId: userId, createdAt: at(2) });
export const importFile = (organizationId: string, userId: string) => ({ id: randomUUID(), organizationId, createdByUserId: userId, kind: 'customers' as const, format: 'CSV' as const, storageKey: `k/${randomUUID()}`, sizeBytes: 1, rowCount: 1, expiresAt: at(9_999), createdAt: at(1) });
export const upload = (organizationId: string, userId: string) => {
  const attachmentId = randomUUID();
  return { organizationId, uploadedByUserId: userId, uploadBatchId: null, at: at(1), files: [{ id: randomUUID(), attachmentId, storageKey: `org/${organizationId}/${attachmentId}`, filename: 'invoice.pdf', mimeType: 'application/pdf', sizeBytes: 1, contentSha256: randomUUID().replaceAll('-', '').padEnd(64, '0') }] };
};
export const paperType = (organizationId: string, userId: string, name: string) => ({ id: randomUUID(), organizationId, kind: 'custom_0123456789ab', askingOrganizationId: randomUUID(), libraryTypeId: 'type-1', name, removedAt: null, createdByUserId: userId, createdAt: at(1) });
export const stamp = (organizationId: string, userId: string): UsageStamp => ({ subjectKey: `org:${organizationId}`, plan: 'business', door: 'PORTAL', actorUserId: userId });
export const payrollFile = (organizationId: string, employeeId: string, kind: 'EMPLOYEE_DOCUMENT' | 'PAYSLIP') => {
  const id = randomUUID();
  return { id, organizationId, employeeId, kind, filename: 'f.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `org/${organizationId}/payroll/${id}`, requestId: null, at: at(2) };
};
export const paperFile = (organizationId: string) => {
  const id = randomUUID();
  return { id, organizationId, filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `org/${organizationId}/papers/${id}`, requestId: null, at: at(2) };
};
export const image = (c: string) => ({ contentType: 'image/png' as const, bytes: new Uint8Array([1]), sha256: c.repeat(64) });
export const taxConnection = (organizationId: string, userId: string) => ({ organizationId, environment: 'sandbox', accessTokenSealed: 'sealed-access', accessExpiresAt: at(9_999), refreshTokenSealed: 'sealed-refresh', refreshExpiresAt: null, connectedByUserId: userId, connectedAt: at(1) });
export const uniformFile = (organizationId: string, userId: string) => ({ id: randomUUID(), organizationId, rangeFrom: '2026-01-01', rangeTo: '2026-12-31', uniqueId: 'u', iniFileUniqueId: 'i', bkmFileUniqueId: 'b', iniStatus: null, bkmStatus: null, description: null, createdByUserId: userId, createdAt: at(1), updatedAt: at(1) });
export const allocationGrant = (organizationId: string) => ({ organizationId, requestKey: 'shared', invoiceId: randomUUID(), docType: 'TAX_INVOICE', documentNumber: 99, number: '123456789' });
export const allocationHold = (organizationId: string, userId: string) => ({ organizationId, requestKey: 'shared', docType: 'TAX_INVOICE', currency: 'ILS', documentDate: TODAY, grossMinor: 1n, customerName: null, message: null, requestedByUserId: userId });
export const consent = (userId: string) => ({ customerId: null, contactKind: 'EMAIL' as const, contact: 'client@example.test', state: 'GIVEN' as const, givenAt: at(1), method: 'WRITTEN' as const, wordingVersion: '1', source: 'test', recordedByUserId: userId, requestKey: 'k' });
export const device = (organizationId: string, userId: string) => ({ id: randomUUID(), organizationId, app: 'MALAFAT' as const, name: 'Till', scopes: [], environment: 'test' as const, codeDigest: digest(), codeExpiresAt: at(9_999), pairedByUserId: userId, at: at(1), max: 10, audit: [] });
/** MUT-2431: one employee's month of hours, filed to an accountant's access. */
export const hoursCall = (organizationId: string, grantId: string, employeeId: string, month: string, version = 1): FileHoursInput => ({
  organizationId, provider: 'MTHOOL', month, grantId, at: at(3),
  entries: [{ employeeId, version, digest: `d${version}`.padEnd(64, '0'), seal: () => 'sealed' }],
  auditFor: (f) => ({ organizationId, actorType: 'SYSTEM', actorId: null, action: `payroll.hours.${f.outcome}`, entityType: 'payroll_hours', entityId: f.filingId, metadata: {}, requestId: null }),
});
export const digest = () => randomUUID().replaceAll('-', '').padEnd(64, '0');

const must = <T>(value: T | null, what: string): T => {
  if (value === null) throw new Error(`seed: no ${what}`);
  return value;
};

/** MUT-2398: a reading with one document sent and one still waited for. */
export const requestReading = (makhzanId: string, items: [string, string], name: string, version = 1): RequestReading => ({
  makhzanId, status: 'IN_PROGRESS', version, dueOn: null, mailFailed: false,
  snapshot: { ...EMPTY_SNAPSHOT, items: items.map((id, i) => ({ id, kind: 'UPLOAD', documentType: 'custom', name, typeId: null, status: i === 0 ? 'SUBMITTED' : 'PENDING', submission: i === 0 ? 1 : 0, rejectReason: null, problem: null, receivedAt: null })) },
});

/** MUT-2398: a request the organization made to itself, so it is both the client and the office; its first file is stored. */
async function seedDocumentRequest(store: LedgerStore, org: string, user: string) {
  const [id, makhzanId, sent, waiting] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()] as const;
  await store.documentRequests.start({ id, organizationId: org, askingOrganizationId: org, byEmail: true, dueOn: null, createdByUserId: user, createdAt: at(1) });
  await store.documentRequests.applyReading({ id, askingOrganizationId: org, reading: requestReading(makhzanId, [sent, waiting], MARK), at: at(2) });
  const { file } = (await store.documentRequests.filesOf(org, id))[0]!;
  await store.documentRequests.storeFile({ id: file.id, tries: file.tries, filename: 'document.pdf', mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${org}/document-requests/${file.id}`, generation: '1', at: at(3) });
  const pendingId = randomUUID();
  await store.documentRequests.start({ id: pendingId, organizationId: org, askingOrganizationId: org, byEmail: false, dueOn: null, createdByUserId: user, createdAt: at(1) });
  // MUT-2689: its own list, and a batch it is the only client of.
  const [listId, batchId] = [randomUUID(), randomUUID()];
  await store.documentRequestBatches.createList({ id: listId, organizationId: org, name: MARK, documents: [], createdByUserId: user, createdAt: at(1), updatedAt: at(1) });
  await store.documentRequestBatches.create({ id: batchId, organizationId: org, name: MARK, documents: [], dueOn: null, heldReason: null, createdByUserId: user, createdAt: at(1) }, [{ batchId, organizationId: org, position: 0, language: 'ar', state: 'NOT_SENT', reason: 'REFUSED', requestId: randomUUID(), userId: user }]);
  // MUT-2694: one more that the client declined and nobody has looked at.
  const declinedId = randomUUID();
  await store.documentRequests.start({ id: declinedId, organizationId: org, askingOrganizationId: org, byEmail: true, dueOn: null, createdByUserId: user, createdAt: at(4) });
  await store.documentRequests.applyReading({ id: declinedId, askingOrganizationId: org, reading: { ...requestReading(randomUUID(), [randomUUID(), randomUUID()], MARK), status: 'DECLINED' }, at: at(5) });
  return { declinedId, id, makhzanId, items: [sent, waiting] as [string, string], fileId: file.id, pendingId, listId, batchId };
}

export async function seedPapers(store: LedgerStore, a: { org: string; user: string; customer: string; project: string; invoice: string; quote: string; receiptDoc: string; run: string; finding: string }) {
  const { org, user, customer } = a;
  const audit = auditRow(org, user);

  const made = await store.payroll.createEmployee({ ...employee(org, user, MARK), position: null, items: checklist, audit: [] });
  if (made.kind !== 'ok') throw new Error(`seed: employee ${made.kind}`);
  const staff = made.employee;
  const document = await store.payroll.startFile(payrollFile(org, staff.id, 'EMPLOYEE_DOCUMENT'));
  const pendingSlip = await store.payroll.startFile(payrollFile(org, staff.id, 'PAYSLIP'));
  const slipFile = await store.payroll.startFile(payrollFile(org, staff.id, 'PAYSLIP'));
  const slip = await store.payroll.completePayslip({ organizationId: org, employeeId: staff.id, month: '2026-11', fileId: slipFile.id, generation: null, userId: user, at: at(3), uploaded: audit, replaced: audit });
  if (slip.kind !== 'ok') throw new Error(`seed: payslip ${slip.kind}`);
  await store.payroll.createUploadLink({ id: randomUUID(), organizationId: org, employeeId: staff.id, tokenDigest: digest(), expiresAt: at(9_999), createdByUserId: user, at: at(3), audit: [], revokedAudit: audit });

  await store.taxIdentities.put(org, taxIdentity(MARK), null, at(1));
  await store.billingDetails.save({ organizationId: org, details: { legalName: MARK, addressLine1: 'x', city: 'x', postalCode: null, country: 'IL', taxNumber: null }, expectedVersion: 0, userId: user, at: at(1) });
  await store.payMethods.replace({ organizationId: org, methods: [payMethod], expectedVersion: (await store.payMethods.get(org)).version, userId: user, at: at(1) });
  const [method] = (await store.payMethods.get(org)).methods;
  await store.customerPayMethods.set({ organizationId: org, customerId: customer, payMethodIds: [method!.id], userId: user, at: at(2) });

  const statementLink = await store.statementLinks.create({ id: randomUUID(), organizationId: org, customerId: customer, currency: 'ILS', language: 'ar', tokenDigest: digest(), createdByUserId: user, at: at(2) });
  const shareLink = await store.shareLinks.create({ id: randomUUID(), organizationId: org, createdByUserId: user, tokenDigest: digest(), pinHash: 'x', period: 'WHOLE_PROFILE', periodFrom: null, periodTo: TODAY, expiresAt: at(9_999), at: at(2), max: 10, auditFor: noAudit });
  const revokedLink = await store.statementLinks.create({ id: randomUUID(), organizationId: org, customerId: customer, currency: 'USD', language: 'ar', tokenDigest: digest(), createdByUserId: user, at: at(2) });
  if (shareLink.kind !== 'created') throw new Error('seed: share link');
  await store.statementLinks.revoke({ organizationId: org, id: revokedLink.link.id, at: at(3) });
  await store.quoteLinks.create({ id: randomUUID(), organizationId: org, quoteId: a.quote, tokenDigest: digest(), createdByUserId: user, at: at(2) });
  await store.quoteLinks.requestChanges({ id: randomUUID(), organizationId: org, quoteId: a.quote, note: MARK, linkId: null, createdAt: at(2) });
  await store.quoteLinks.accept({ quoteId: a.quote, organizationId: org, source: 'OWNER', name: MARK, acceptedAt: at(3), acceptedOn: TODAY, contentHash: DIGEST, uaFamily: null, linkId: null, recordedByUserId: user });
  const draft = await store.quoteDrafts.create(quoteDraft(org, customer, user));
  const repeat = await store.repeatSchedules.create(schedule(org, customer, user));
  await store.repeatSchedules.skip({ organizationId: org, scheduleId: repeat.id, date: '2027-01-01', at: at(2) });
  const { note } = await store.documentNotes.add(org, a.invoice, { body: MARK, requestKey: 'k1' }, { userId: user, requestId: null }, at(2));

  const started = await store.collectionSequences.start({ organizationId: org, customerId: customer, currency: 'ILS', anchorOn: '2026-12-01', userId: user, at: at(2) });
  if (started.kind !== 'created') throw new Error(`seed: sequence ${started.kind}`);
  const reminder = must(await store.customerReminders.record({ organizationId: org, customerId: customer, userId: user, at: at(3), currency: 'ILS', channel: 'WHATSAPP', messageLanguage: 'ar', receivableIds: [], sequenceId: started.record.id, stage: null }), 'reminder');
  await store.collectionPolicies.put({ organizationId: org, expectedVersion: 1, policy, userId: user, at: at(2) });
  await store.collectionCases.set({ organizationId: org, customerId: customer, currency: 'ILS', patch: { actedAt: at(2), actedByUserId: user }, at: at(2) });
  await store.homeDismissals.put({ organizationId: org, userId: user, item: 'collection_steps_due', until: '2027-01-01', at: at(2) });
  const evidenceId = randomUUID();
  const { evidence } = await store.caseEvidence.start({ id: evidenceId, attachmentId: randomUUID(), organizationId: org, customerId: customer, currency: 'ILS', kind: 'AGREEMENT', filename: `${MARK}.pdf`, mimeType: 'application/pdf', sizeBytes: 9, storageKey: `org/${org}/case/${evidenceId}`, userId: user, requestId: null, at: at(2) });

  const readyFile = async () => {
    const file = await store.businessPapers.startFile(paperFile(org));
    await store.businessPapers.completeFile(org, file.id, at(3), null);
    return file;
  };
  const [oldPaper, paperUpload, readyPaper] = [await readyFile(), await readyFile(), await readyFile()];
  await store.businessPapers.put({ id: randomUUID(), organizationId: org, kind: 'BOOKS_CERTIFICATE', attachmentId: oldPaper.id, issuedOn: null, expiresOn: null, userId: user, at: at(3) });
  const put = await store.businessPapers.put({ id: randomUUID(), organizationId: org, kind: 'BOOKS_CERTIFICATE', attachmentId: paperUpload.id, issuedOn: null, expiresOn: null, userId: user, at: at(4) });
  if (put.kind !== 'put') throw new Error('seed: paper');
  const paperLink = await store.businessPapers.createLink({ id: randomUUID(), organizationId: org, paperId: put.paper.id, kind: 'BOOKS_CERTIFICATE', tokenDigest: digest(), expiresAt: at(9_999), createdByUserId: user, at: at(4) }, 10);
  if (paperLink.kind !== 'created') throw new Error('seed: paper link');
  const pendingPaper = await store.businessPapers.startFile(paperFile(org));
  await store.businessPapers.saveType(paperType(org, user, MARK), 20);

  const requested = await seedDocumentRequest(store, org, user);

  const contacts = await store.contactImports.create(importFile(org, user), at(1));
  const [incoming] = await store.incomeInvoices.startUploads(upload(org, user));
  await store.incomeInvoices.complete({ organizationId: org, id: incoming!.id, at: at(2), generation: null, usage: null });
  const [incomingPending] = await store.incomeInvoices.startUploads(upload(org, user));
  const incomeInvoice = must(await store.incomeInvoices.getById(org, incoming!.id), 'income invoice');
  // MUT-2793: one daily total of A's, of two approved items, for its Undo.
  const dailyIds: string[] = [];
  for (let i = 0; i < 2; i++) {
    const [item] = await store.incomeInvoices.startUploads(upload(org, user));
    await store.incomeInvoices.complete({ organizationId: org, id: item!.id, at: at(2), generation: null, usage: null });
    dailyIds.push(item!.id);
  }
  const daily = await store.incomeInvoiceApprovals.approve({
      organizationId: org, userId: user, at: at(3), requestId: null, requireClean: false, allowDuplicate: true, audit: () => [],
      items: dailyIds.map((invoiceId, i) => ({ invoiceId, number: `90${i}`, documentDate: '2026-12-06', docType: 'RECEIPT' as const })),
      write: {
        action: 'daily',
        customer: { kind: 'walk_in', name: MARK },
        receivable: { projectId: null, currency: 'ILS', netMinor: 1_000n, vatMinor: 180n, grossMinor: 1_180n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1_800, title: null, dueDate: '2026-12-06', postingDate: '2026-12-06', postedAt: at(3), createdByUserId: user, requestId: null },
        payment: { currency: 'ILS', amountMinor: 1_180n, receivedOn: '2026-12-06', method: 'CASH', notes: null, requestId: null, createdByUserId: user, captureSource: 'invoice' },
      },
    });
  if (daily.kind !== 'approved') throw new Error(`seed: daily total ${daily.kind}`);
  // MUT-2657: the one audit row of a type B has none of.
  await store.audit.append({ ...audit, entityType: 'isolation_mark' });
  const proposal = await store.feeProposals.create({ organizationId: org, projectId: a.project, customerId: customer, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', proposedAmountMinor: 100n, proposedOn: TODAY, note: MARK, agreementType: 'FIXED', draft: null, requestId: null }, at(1));

  const invited = await store.accountantGrants.invite({ organizationId: org, inviteEmail: `${randomUUID()}@office.ps`, locale: 'ar', invitedByUserId: user, tokenDigest: digest(), at: at(1), expiresAt: at(9_999), max: 5, auditFor: noAudit });
  if (invited.kind !== 'created') throw new Error('seed: grant');
  const { user: accountant } = await store.users.create({ email: `${randomUUID()}@office.ps`, displayName: 'Accountant', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(1) });
  await store.accountantGrants.accept({ tokenDigest: invited.grant.tokenDigest!, accountantUserId: accountant.id, at: at(2), auditFor: noAudit });
  // MUT-2781: an accountant who was here and was removed.
  const endedEmail = `${randomUUID()}@office.ps`;
  const former = await store.accountantGrants.invite({ organizationId: org, inviteEmail: endedEmail, locale: 'ar', invitedByUserId: user, tokenDigest: digest(), at: at(1), expiresAt: at(9_999), max: 5, auditFor: noAudit });
  if (former.kind !== 'created') throw new Error('seed: former grant');
  const { user: gone } = await store.users.create({ email: endedEmail, displayName: 'Former', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(1) });
  await store.accountantGrants.accept({ tokenDigest: former.grant.tokenDigest!, accountantUserId: gone.id, at: at(2), auditFor: noAudit });
  await store.accountantGrants.revoke({ organizationId: org, grantId: former.grant.id, at: at(3), auditFor: noAudit });
  const hours = await store.payrollHours.file(hoursCall(org, invited.grant.id, staff.id, '2026-11'));
  if (hours.kind !== 'ok') throw new Error(`seed: hours ${hours.kind}`);
  const malafat = await store.integrations.connect({ organizationId: org, provider: 'MALAFAT', externalTenantId: `tenant-${org}`, displayName: MARK, connectedByApiKeyId: null, at: at(1) });
  // MUT-2505: who Malafat named for the people, and a setup write's lease, already over by the probes' time.
  await store.businessSetup.addPeopleEditor({ organizationId: org, provider: 'MALAFAT', uid: 'hr-seeded', at: at(1) });
  await store.businessSetup.takeWriteLease({ organizationId: org, holder: 'seeded-holder', at: at(1), until: at(5) });
  await store.integrations.setMatterLink({ organizationId: org, id: malafat.id, template: `https://office.test/${MARK}/{id}`, at: at(1) });
  await store.idempotency.claim({ organizationId: org, key: 'shared', operation: 'op', fingerprint: 'a-fingerprint', at: new Date() });
  await store.vatPeriods.setOwnerRhythm({ organizationId: org, kind: 'MONTHLY', setBy: 'OWNER', recordsDueDay: null, userId: user, at: at(1) });
  await store.vatPeriods.announce({ organizationId: org, periodKey: '2026-M1', at: at(1), followUpDueAt: null });
  await store.vatPeriods.markDone({ organizationId: org, periodKey: '2026-M1', userId: user, at: at(2) });

  await store.issuing.putTaxConnection(taxConnection(org, user));
  const uniform = uniformFile(org, user);
  await store.issuing.addUniformFileTransmission(uniform);
  const logoId = (await store.issuing.addLogo(org, image('1'), at(1))).id;
  const signatureId = (await store.issuing.addSignImage(org, 'signature', image('2'), at(1))).id;
  await store.issuing.saveAllocationGrant(allocationGrant(org), at(1));
  await store.issuing.saveAllocationHold(allocationHold(org, user), at(1));
  await store.issuing.recordConsent(org, consent(user), at(1));
  await store.issuing.recordCopy(org, a.receiptDoc, { producedByUserId: user, channel: 'DOWNLOAD' }, at(3));
  await store.issuing.keepOriginalPdf(org, a.receiptDoc, { bytes: new Uint8Array([1]), sha256: '3'.repeat(64), copyIndex: 1 }, at(3));
  const paper = { organizationId: org, kind: 'OTHER' as const, filename: 'o.pdf', mimeType: 'application/pdf', sizeBytes: 1, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null, issuedDocumentId: a.invoice, paperKind: 'ORDER', linkedAt: at(2), linkedByUserId: user };
  const [linked, pendingLinked] = [await store.attachments.createPaper(paper, at(2)), await store.attachments.createPaper(paper, at(2))];
  await store.attachments.completePaper(org, linked.id, at(3), null);
  const fixAll = await store.booksCheck.createFixAll({ runId: a.run, organizationId: org, userId: user, at: at(5), findingIds: [a.finding] });
  const closed = await store.dayCloses.close({ organizationId: org, businessDate: TODAY, closedByUserId: user, closedByDeviceId: null, cash: { currency: 'ILS', openingFloatMinor: null }, countedCashMinor: null, requestKey: 'k' }, at(600));
  if (closed.kind !== 'closed') throw new Error(`seed: day close ${closed.kind}`);
  await store.invoiceCopies.ensureAddress(org, user, `a${digest().slice(0, 12)}`, at(1));
  const paired = must(await store.partnerDevices.create(device(org, user)), 'device');
  const coOwner = await store.ownerInvites.invite({ organizationId: org, actorId: user, actorEmail: 'owner@isolation.ps', inviteEmail: `${randomUUID()}@owner.ps`, locale: 'ar', tokenDigest: digest(), at: at(1), expiresAt: at(9_999), auditFor: noAudit });
  if (coOwner.kind !== 'created') throw new Error(`seed: owner invite ${coOwner.kind}`);

  return {
    uniform, logoId, signatureId, linked, pendingLinked, fixAll, dayClose: closed.close, device: paired, ownerInvite: coOwner.invite,
    staff, document, pendingSlip, payslip: slip.payslip, method: method!, statementLink: statementLink.link, revokedLink: revokedLink.link, shareLink: shareLink.link, quoteDraft: draft, repeat, note, sequence: started.record, reminder, evidence,
    accountant: accountant.id, dailyReceivableId: daily.made.outcome.receivableId!, readyPaper, paper: put.paper, paperUpload, paperLink: paperLink.link, pendingPaper, requested, contacts, incomeInvoice, incomingPending: incomingPending!, proposal, grant: invited.grant, endedEmail, hoursFilingId: hours.filed[0]!.filingId,
  };
}
