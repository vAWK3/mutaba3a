import { randomUUID } from 'node:crypto';
import { ENGINE_VERSION } from '../../books-check/types.js';
import { Form101Sealer } from '../../payroll/form101/seal.js';
import { FORM_101_RULES_VERSION } from '../../payroll/form101/types.js';
import { parseSearchTerm } from '../../search/global-search.js';
import { FROM, MARK, PAGE, TO, TODAY, at, noAudit } from './tenant-isolation-values.js';
import { DAY_START, allocationGrant, allocationHold, auditRow, checklist, digest, employee, hoursCall, consent, device, image, importFile, paperFile, paperType, requestReading, payMethod, payrollFile, policy, quoteDraft, schedule, stamp, taxConnection, taxIdentity, uniformFile, upload } from './tenant-isolation-papers.js';
import { collector, type Call } from './tenant-isolation-probe.js';
import { TAX_ID } from './tenant-isolation-world.js';

/** MUT-2161: the probes of what hangs off a profile beside its ledger: staff, tax identity, links, collections, papers, grants, issuing's side tables. */
const { probes, read, write } = collector();
export { probes as PAPER_PROBES };
const FORMS = new Form101Sealer('test-payroll-pii-key-0123456789abcdef');

// Payroll and people
const person = (c: Call) => ({ organizationId: c.org, employeeId: c.w.papers.staff.id });
// MUT-2431: a refusal names back the employee the call carried.
write('payrollHours.file', ({ s, org, w }) => s.payrollHours.file(hoursCall(org, w.papers.grant.id, w.papers.staff.id, '2026-11', 2)), 'to A’s accountant');
write('payrollHours.file', async ({ s, org, user, w }) => {
  // The caller's own accountant, A's employee.
  const tokenDigest = digest();
  const invited = await s.accountantGrants.invite({ organizationId: org, inviteEmail: `${randomUUID()}@office.ps`, locale: 'ar', invitedByUserId: user, tokenDigest, at: at(1), expiresAt: at(9_999), max: 50, auditFor: noAudit });
  if (invited.kind !== 'created') throw new Error('grant');
  const { user: accountant } = await s.users.create({ email: `${randomUUID()}@office.ps`, displayName: 'Accountant', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(1) });
  await s.accountantGrants.accept({ tokenDigest, accountantUserId: accountant.id, at: at(2), auditFor: noAudit });
  return s.payrollHours.file(hoursCall(org, invited.grant.id, w.papers.staff.id, '2026-11', 3));
}, 'A’s employee', (w) => [w.papers.staff.id]);
read('payrollHours.list', async ({ s, org, w }) => [...(await s.payrollHours.list(org, 'MTHOOL', { filingId: w.papers.hoursFilingId })), ...(await s.payrollHours.list(org, 'MTHOOL', { month: '2026-11' }))]);
read('payrollHours.sealedFor', ({ s, org, w }) => s.payrollHours.sealedFor(org, '2026-11', w.papers.grant.id, true));
read('payrollHours.filedTo', ({ s, org }) => s.payrollHours.filedTo(org, '2026-11'));
// Nothing waits until a month without a payslip is filed: to A's accountant, for A's employee, which B is refused.
write('payrollHours.waiting', async ({ s, org, w }) => {
  await s.payrollHours.file(hoursCall(org, w.papers.grant.id, w.papers.staff.id, '2026-12'));
  return s.payrollHours.waiting({ organizationIds: [org], scanning: true });
});
write('payrollHours.recordView', ({ s, org, user }) => s.payrollHours.recordView({ organizationId: org, month: '2026-11', userId: user, dayStart: DAY_START, at: at(20), audit: { ...auditRow(org, user), entityType: 'payroll_hours', entityId: null, action: 'payroll.hours.viewed', metadata: { month: '2026-11' } } }));

// The queue needs a sent form, so the probe sends one first: on A's employee, which B is refused, and B's queue stays empty.
write('form101.listQueueAcross', async (c) => {
  const id = randomUUID();
  const made = await c.s.form101.createVersion({ ...person(c), id, taxYear: 2027, supersedesId: null, rulesVersion: FORM_101_RULES_VERSION, ...FORMS.seal({ employee: { firstName: 'Lina' }, children: [] }), carriedParts: [], createdByUserId: null, at: at(20) });
  if (made.kind === 'created') await c.s.form101.lock(c.org, id, { declarationText: 'x', declarationLocale: 'en', declarationHash: 'a'.repeat(64), employeePdfAttachmentId: null, toSignPdfAttachmentId: null, at: at(20) });
  return c.s.form101.listQueueAcross([c.org], 50);
});
write('payroll.createEmployee', ({ s, org, user }) => s.payroll.createEmployee({ ...employee(org, user, 'New'), position: null, items: checklist, audit: [] }));
write('payroll.updateEmployee', (c) => c.s.payroll.updateEmployee({ ...person(c), patch: { firstName: 'Changed' }, addItems: [], at: at(20), audit: [] }));
write('payroll.deleteEmployee', (c) => c.s.payroll.deleteEmployee({ ...person(c), at: at(20), audit: [] }));
read('payroll.getEmployee', ({ s, org, w }) => s.payroll.getEmployee(org, w.papers.staff.id));
read('payroll.listEmployees', ({ s, org }) => s.payroll.listEmployees(org));
read('payroll.countActiveEmployees', ({ s, org }) => s.payroll.countActiveEmployees(org, TODAY));
read('payroll.listItems', ({ s, org, w }) => s.payroll.listItems(org, w.papers.staff.id));
read('payroll.itemsOf', ({ s, org, w }) => s.payroll.itemsOf(org, [w.papers.staff.id]), (w) => [w.papers.staff.id]);
write('payroll.setItemStatus', (c) => c.s.payroll.setItemStatus({ ...person(c), itemKey: 'il.id_card', status: 'NOT_APPLICABLE', userId: c.user, at: at(20), audit: [] }));
write('payroll.startFile', ({ s, org, w }) => s.payroll.startFile(payrollFile(org, w.papers.staff.id, 'PAYSLIP')), 'on A’s employee');
read('payroll.getFile', ({ s, org, w }) => s.payroll.getFile(org, w.papers.document.id));
write('payroll.completeItemFile', (c) => c.s.payroll.completeItemFile({ ...person(c), itemKey: 'il.id_card', fileId: c.w.papers.document.id, generation: null, userId: c.user, at: at(20), audit: [] }));
read('payroll.listFiles', ({ s, org, w }) => s.payroll.listFiles(org, w.papers.staff.id));
write('payroll.recordIdView', (c) => c.s.payroll.recordIdView({ ...person(c), userId: c.user, dayStart: DAY_START, at: at(20), audit: { ...auditRow(c.org, c.user), entityType: 'employee', entityId: c.w.papers.staff.id, action: 'payroll.employee.id_viewed' } }));
write('payroll.createUploadLink', (c) => c.s.payroll.createUploadLink({ ...person(c), id: randomUUID(), tokenDigest: digest(), expiresAt: at(9_999), createdByUserId: c.user, at: at(20), audit: [], revokedAudit: auditRow(c.org, c.user) }));
write('payroll.revokeUploadLinks', (c) => c.s.payroll.revokeUploadLinks({ ...person(c), at: at(20), revokedAudit: auditRow(c.org, c.user) }));
read('payroll.currentUploadLink', ({ s, org, w }) => s.payroll.currentUploadLink(org, w.papers.staff.id));
write('payroll.completePayslip', (c) => c.s.payroll.completePayslip({ ...person(c), month: '2026-12', fileId: c.w.papers.pendingSlip.id, generation: null, userId: c.user, at: at(20), uploaded: auditRow(c.org, c.user), replaced: auditRow(c.org, c.user) }));
read('payroll.getPayslip', ({ s, org, w }) => s.payroll.getPayslip(org, w.papers.payslip.id));
read('payroll.listLivePayslips', ({ s, org, w }) => s.payroll.listLivePayslips(org, w.papers.staff.id));
write('payroll.withdrawPayslip', (c) => c.s.payroll.withdrawPayslip({ ...person(c), payslipId: c.w.papers.payslip.id, at: at(20), audit: auditRow(c.org, c.user) }));
read('payroll.monthStatusOf', ({ s, org }) => s.payroll.monthStatusOf([org], '2026-11', '2026-11-01', '2026-11-30'));
write('payroll.linkPayslipExpense', (c) => c.s.payroll.linkPayslipExpense({ ...person(c), payslipId: c.w.papers.payslip.id, expenseId: c.w.waivedExpense.id, at: at(20), audit: auditRow(c.org, c.user) }));
read('payroll.employeesByIdDigest', ({ s, org, w }) => s.payroll.employeesByIdDigest(org, [w.papers.staff.idNumberDigest!]));
write('directory.create', ({ s, org, user }) => s.directory.create({ ...employee(org, user, 'New'), linkedUserId: null, audit: [] }));
write('directory.update', (c) => c.s.directory.update({ ...person(c), patch: { firstName: 'Changed' }, at: at(20), audit: [] }));
read('directory.get', ({ s, org, w }) => s.directory.get(org, w.papers.staff.id));
read('directory.list', ({ s, org }) => s.directory.list(org, { limit: 50, afterId: null }));
read('directory.listEvents', ({ s, org }) => s.directory.listEvents(org, { afterSeq: 0, limit: 50 }));

// Tax identity, VAT periods
read('billingDetails.get', ({ s, org }) => s.billingDetails.get(org));
read('billingDetails.owing', ({ s, org }) => s.billingDetails.owing([org]));
write('billingDetails.save', ({ s, org, user }) => s.billingDetails.save({ organizationId: org, details: { legalName: 'Changed', addressLine1: 'x', city: 'x', postalCode: null, country: 'IL', taxNumber: null }, expectedVersion: 1, userId: user, at: at(20) }));
read('taxIdentities.get', ({ s, org }) => s.taxIdentities.get(org));
read('taxIdentities.listOf', ({ s, org }) => s.taxIdentities.listOf([org]));
read('taxIdentities.statesOf', ({ s, org }) => s.taxIdentities.statesOf([org]));
write('taxIdentities.put', async ({ s, org }) => s.taxIdentities.put(org, taxIdentity('Changed'), (await s.taxIdentities.get(org))?.version ?? null, at(20)));
write('taxIdentities.markLater', ({ s, org }) => s.taxIdentities.markLater(org, at(20)));
write('taxIdentities.markOwnerSeen', ({ s, org }) => s.taxIdentities.markOwnerSeen(org, at(20)));
read('taxIdentities.issuingFactsOf', ({ s, org }) => s.taxIdentities.issuingFactsOf(org));
write('taxIdentities.claimOwnerReminder', ({ s, org }) => s.taxIdentities.claimOwnerReminder(org, at(20), at(0)));
read('vatPeriods.settingOf', ({ s, org }) => s.vatPeriods.settingOf(org));
read('vatPeriods.rhythmOf', ({ s, org }) => s.vatPeriods.rhythmOf(org));
read('vatPeriods.recordsOf', ({ s, org }) => s.vatPeriods.recordsOf(org));
read('vatPeriods.handedOverOf', ({ s, org }) => s.vatPeriods.handedOverOf([org]));
write('vatPeriods.setOwnerRhythm', ({ s, org, user }) => s.vatPeriods.setOwnerRhythm({ organizationId: org, kind: 'BIMONTHLY', setBy: 'OWNER', recordsDueDay: null, userId: user, at: at(20) }));
write('vatPeriods.setKind', ({ s, org, user }) => s.vatPeriods.setKind({ organizationId: org, kind: 'YEARLY', userId: user, at: at(21) }));

// Ways to pay, links a business hands out
read('payMethods.get', ({ s, org }) => s.payMethods.get(org));
write('payMethods.replace', async ({ s, org, user }) => s.payMethods.replace({ organizationId: org, methods: [{ ...payMethod, url: 'https://pay.example.test/b' }], expectedVersion: (await s.payMethods.get(org)).version, userId: user, at: at(20) }));
read('customerPayMethods.get', ({ s, org, w }) => s.customerPayMethods.get(org, w.customer.id));
write('customerPayMethods.set', ({ s, org, user, w }) => s.customerPayMethods.set({ organizationId: org, customerId: w.emptyCustomer.id, payMethodIds: [w.papers.method.id], userId: user, at: at(20) }));
write('customerPayMethods.clear', ({ s, org, w }) => s.customerPayMethods.clear(org, w.customer.id));
write('statementLinks.create', ({ s, org, user, w }) => s.statementLinks.create({ id: randomUUID(), organizationId: org, customerId: w.emptyCustomer.id, currency: 'ILS', language: 'ar', tokenDigest: digest(), createdByUserId: user, at: at(20) }), 'for A’s customer');
read('statementLinks.listLive', ({ s, org, w }) => s.statementLinks.listLive(org, w.customer.id));
read('statementLinks.getById', ({ s, org, w }) => s.statementLinks.getById(org, w.papers.statementLink.id));
read('statementLinks.findLive', ({ s, org, w }) => s.statementLinks.findLive(org, w.customer.id, 'ILS'));
write('statementLinks.setPay', ({ s, org, w }) => s.statementLinks.setPay({ organizationId: org, id: w.papers.statementLink.id, payMethodIds: [w.papers.method.id], payDetailsUntil: at(9_999) }));
write('statementLinks.revoke', ({ s, org, w }) => s.statementLinks.revoke({ organizationId: org, id: w.papers.statementLink.id, at: at(20) }));
write('statementLinks.restore', ({ s, org, w }) => s.statementLinks.restore({ organizationId: org, id: w.papers.revokedLink.id }));
write('shareLinks.create', ({ s, org, user }) => s.shareLinks.create({ id: randomUUID(), organizationId: org, createdByUserId: user, tokenDigest: digest(), pinHash: 'x', period: 'WHOLE_PROFILE', periodFrom: null, periodTo: TODAY, expiresAt: at(9_999), at: at(20), max: 10, auditFor: noAudit }));
read('shareLinks.listRecentByOrganization', ({ s, org }) => s.shareLinks.listRecentByOrganization(org, at(-60)));
write('shareLinks.revoke', ({ s, org, w }) => s.shareLinks.revoke({ organizationId: org, linkId: w.papers.shareLink.id, at: at(20), auditFor: noAudit }));
read('quoteLinks.findLive', ({ s, org, w }) => s.quoteLinks.findLive(org, [w.quote.id]));
read('quoteLinks.acceptancesOf', ({ s, org, w }) => s.quoteLinks.acceptancesOf(org, [w.quote.id]));
write('quoteLinks.requestChanges', ({ s, org, w }) => s.quoteLinks.requestChanges({ id: randomUUID(), organizationId: org, quoteId: w.spareQuote.id, note: 'x1', linkId: null, createdAt: at(19) }));
read('quoteLinks.changeRequestsOf', ({ s, org, w }) => s.quoteLinks.changeRequestsOf(org, [w.quote.id]));
read('quoteDrafts.get', ({ s, org, w }) => s.quoteDrafts.get(org, w.papers.quoteDraft.id));
read('quoteDrafts.list', ({ s, org }) => s.quoteDrafts.list(org));
// MUT-2546: the one search, found by A's own mark and by its ids.
for (const kind of ['customers', 'suppliers', 'projects', 'matters', 'quotes', 'quoteDrafts', 'documents', 'expenses', 'bills', 'cheques'] as const) {
  read(`search.${kind}`, ({ s, org }) => s.search[kind]([{ organizationId: org }], parseSearchTerm(MARK)!, 20));
}
read('search.owedBy', ({ s, org, w }) => s.search.owedBy([{ organizationId: org, id: w.customer.id, asOf: '2027-12-31' }]));
read('search.toPayTo', ({ s, org, w }) => s.search.toPayTo([{ organizationId: org, id: w.vendor.id }]));
write('quoteDrafts.create', ({ s, org, user, w }) => s.quoteDrafts.create({ ...quoteDraft(org, w.customer.id, user), id: randomUUID() }), 'for A’s customer');
write('quoteDrafts.update', ({ s, org, w }) => s.quoteDrafts.update(org, w.papers.quoteDraft.id, { customerId: null, replacesQuoteId: null, currency: 'ILS', title: 'x', grossMinor: null, validUntil: null, body: {} }, at(20), 1));
write('quoteDrafts.remove', ({ s, org, w }) => s.quoteDrafts.remove(org, w.papers.quoteDraft.id));
write('quoteLinks.create', ({ s, org, user, w }) => s.quoteLinks.create({ id: randomUUID(), organizationId: org, quoteId: w.spareQuote.id, tokenDigest: digest(), createdByUserId: user, at: at(20) }), 'for A’s quote');
write('quoteLinks.accept', ({ s, org, user, w }) => s.quoteLinks.accept({ quoteId: w.spareQuote.id, organizationId: org, source: 'OWNER', name: 'x', acceptedAt: at(20), acceptedOn: TODAY, contentHash: digest(), uaFamily: null, linkId: null, recordedByUserId: user }), 'A’s quote');
write('quoteLinks.removeOwnerAcceptance', ({ s, org, w }) => s.quoteLinks.removeOwnerAcceptance(org, w.quote.id));
write('quoteLinks.revokeLive', ({ s, org, w }) => s.quoteLinks.revokeLive({ organizationId: org, quoteIds: [w.quote.id], at: at(20) }));
write('repeatSchedules.create', ({ s, org, user, w }) => s.repeatSchedules.create(schedule(org, w.customer.id, user)), 'for A’s customer');
read('repeatSchedules.get', ({ s, org, w }) => s.repeatSchedules.get(org, w.papers.repeat.id));
read('repeatSchedules.list', ({ s, org }) => s.repeatSchedules.list(org, {}));
write('repeatSchedules.update', ({ s, org, w }) => s.repeatSchedules.update(org, w.papers.repeat.id, { day: 5 }, at(20), null));
read('repeatSchedules.occurrencesOf', ({ s, org, w }) => s.repeatSchedules.occurrencesOf(org, [w.papers.repeat.id]));
write('repeatSchedules.skip', ({ s, org, w }) => s.repeatSchedules.skip({ organizationId: org, scheduleId: w.papers.repeat.id, date: '2027-02-01', at: at(20) }));

// Notes, reminders, collections
const actor = (c: Call) => ({ userId: c.user, requestId: null });
read('documentNotes.list', ({ s, org, w }) => s.documentNotes.list(org, w.invoice.id));
write('documentNotes.add', (c) => c.s.documentNotes.add(c.org, c.w.invoice.id, { body: 'x', requestKey: randomUUID() }, actor(c), at(20)), 'on A’s document');
write('documentNotes.edit', (c) => c.s.documentNotes.edit(c.org, c.w.invoice.id, c.w.papers.note.id, 'Changed', { userId: c.w.userA, requestId: null }, at(20)));
write('documentNotes.remove', (c) => c.s.documentNotes.remove(c.org, c.w.invoice.id, c.w.papers.note.id, { userId: c.w.userA, requestId: null }, at(21)));
write('customerReminders.markReminded', ({ s, org, user, w }) => s.customerReminders.markReminded({ organizationId: org, customerId: w.emptyCustomer.id, userId: user, at: at(20) }));
read('customerReminders.lastRemindedOf', ({ s, org, w }) => s.customerReminders.lastRemindedOf(org, [w.customer.id]));
write('customerReminders.record', ({ s, org, user, w }) => s.customerReminders.record({ organizationId: org, customerId: w.customer.id, userId: user, at: at(20), currency: 'ILS', channel: 'EMAIL', messageLanguage: 'ar', receivableIds: [] }));
write('customerReminders.undo', ({ s, org, w }) => s.customerReminders.undo({ organizationId: org, id: w.papers.reminder.id, userId: w.userA, at: at(4), windowMs: 3_600_000 }));
read('customerReminders.history', ({ s, org, w }) => s.customerReminders.history(org, w.customer.id, { limit: 50 }));
read('customerReminders.lastByCurrency', ({ s, org, w }) => s.customerReminders.lastByCurrency(org, w.customer.id));
read('customerReminders.logOf', ({ s, org, w }) => s.customerReminders.logOf(org, w.customer.id, 'ILS'));
read('customerReminders.stepsOf', ({ s, org, w }) => s.customerReminders.stepsOf(org, [w.papers.sequence.id]));
read('collectionPolicies.get', ({ s, org }) => s.collectionPolicies.get(org));
write('collectionPolicies.put', async ({ s, org, user }) => s.collectionPolicies.put({ organizationId: org, expectedVersion: (await s.collectionPolicies.get(org))?.version ?? 1, policy: { ...policy, autoStart: true }, userId: user, at: at(20) }));
write('collectionSequences.start', ({ s, org, user, w }) => s.collectionSequences.start({ organizationId: org, customerId: w.customer.id, currency: 'USD', anchorOn: TODAY, userId: user, at: at(20) }), 'for A’s customer');
read('collectionSequences.get', ({ s, org, w }) => s.collectionSequences.get(org, w.papers.sequence.id));
read('collectionSequences.openOf', ({ s, org, w }) => s.collectionSequences.openOf(org, w.customer.id));
read('collectionSequences.latestOf', ({ s, org, w }) => s.collectionSequences.latestOf(org, w.customer.id, 'ILS'));
write('collectionSequences.update', ({ s, org, w }) => s.collectionSequences.update(org, w.papers.sequence.id, w.papers.sequence.version, { state: 'PAUSED', pausedAt: at(20), pauseReason: 'OTHER' }, at(20)));
read('collectionSequences.list', ({ s, org }) => s.collectionSequences.list(org, { states: ['ACTIVE'] }, PAGE));
read('collectionCases.get', ({ s, org, w }) => s.collectionCases.get(org, w.customer.id, 'ILS'));
read('collectionCases.listOf', ({ s, org }) => s.collectionCases.listOf(org));
write('collectionCases.set', ({ s, org, w }) => s.collectionCases.set({ organizationId: org, customerId: w.customer.id, currency: 'ILS', patch: { lastExportedAt: at(20) }, at: at(20) }), 'for A’s customer');
read('homeDismissals.listOf', ({ s, org, w }) => s.homeDismissals.listOf(org, w.userA));
write('homeDismissals.put', ({ s, org, user }) => s.homeDismissals.put({ organizationId: org, userId: user, item: 'collection_steps_due', until: '2027-02-02', at: at(20) }));
write('homeDismissals.remove', ({ s, org, w }) => s.homeDismissals.remove(org, w.userA, 'collection_steps_due'));
write('caseEvidence.start', ({ s, org, user, w }) => {
  const id = randomUUID();
  return s.caseEvidence.start({ id, attachmentId: randomUUID(), organizationId: org, customerId: w.customer.id, currency: 'ILS', kind: 'OTHER', filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `k/${id}`, userId: user, requestId: null, at: at(20) });
}, 'for A’s customer');
read('caseEvidence.get', ({ s, org, w }) => s.caseEvidence.get(org, w.papers.evidence.id));
read('caseEvidence.listOf', ({ s, org, w }) => s.caseEvidence.listOf(org, w.customer.id, 'ILS'));
write('caseEvidence.completeFile', ({ s, org, w }) => s.caseEvidence.completeFile(org, w.papers.evidence.id, at(20), null));
write('caseEvidence.remove', ({ s, org, w }) => s.caseEvidence.remove({ organizationId: org, id: w.papers.evidence.id, at: at(21) }));

// The papers vault
write('businessPapers.startFile', ({ s, org }) => s.businessPapers.startFile(paperFile(org)));
read('businessPapers.getFile', ({ s, org, w }) => s.businessPapers.getFile(org, w.papers.pendingPaper.id));
write('businessPapers.completeFile', ({ s, org, w }) => s.businessPapers.completeFile(org, w.papers.pendingPaper.id, at(20), null));
read('businessPapers.types', ({ s, org }) => s.businessPapers.types(org));
write('businessPapers.saveType', ({ s, org, user }) => s.businessPapers.saveType(paperType(org, user, 'Mine'), 20));
read('documentRequests.start', ({ s, org, user, w }) => s.documentRequests.start({ id: w.papers.requested.pendingId, organizationId: org, askingOrganizationId: org, byEmail: true, dueOn: null, createdByUserId: user, createdAt: at(20) }));
read('documentRequests.get', ({ s, org, w }) => s.documentRequests.get(org, org, w.papers.requested.id));
read('documentRequests.listFor', ({ s, org }) => s.documentRequests.listFor(org, org, 10));
read('documentRequests.listForClient', ({ s, org, w }) => s.documentRequests.listForClient(org, [w.A], at(0), 10));
read('documentRequests.getForClient', ({ s, org, w }) => s.documentRequests.getForClient(org, w.papers.requested.id));
read('documentRequests.counts', ({ s, org, w }) => s.documentRequests.counts(org, [w.A], TODAY));
read('documentRequests.findByMakhzanId', ({ s, org, w }) => s.documentRequests.findByMakhzanId(org, w.papers.requested.makhzanId));
read('documentRequests.filesOf', ({ s, org, w }) => s.documentRequests.filesOf(org, w.papers.requested.id));
write('documentRequests.applyReading', ({ s, org, w }) => s.documentRequests.applyReading({ id: w.papers.requested.id, askingOrganizationId: org, reading: requestReading(w.papers.requested.makhzanId, w.papers.requested.items, 'x', 2), at: at(20) }));
write('documentRequests.remindInApp', ({ s, org, w }) => s.documentRequests.remindInApp({ id: w.papers.requested.id, organizationId: org, askingOrganizationId: org, at: at(20) }));
read('documentRequests.waitingForOffice', ({ s, org, w }) => s.documentRequests.waitingForOffice([{ organizationId: org, askingOrganizationId: w.A }, { organizationId: w.A, askingOrganizationId: org }], 10));
write('documentRequests.markFileOpened', ({ s, org, w }) => s.documentRequests.markFileOpened({ organizationId: org, fileId: w.papers.requested.fileId, at: at(20) }));
write('documentRequests.markDeclineSeen', ({ s, org, w }) => s.documentRequests.markDeclineSeen({ organizationId: org, askingOrganizationId: org, id: w.papers.requested.declinedId, at: at(20) }));
write('documentRequests.addToPapers', ({ s, org, user, w }) => s.documentRequests.addToPapers({ paperId: randomUUID(), organizationId: org, kind: 'owner_id', expectedPaperId: null, requestFileId: w.papers.requested.fileId, file: { id: randomUUID(), filename: 'owner_id.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `k/${randomUUID()}`, generation: null }, userId: user, requestId: null, at: at(20) }));
write('documentRequests.abandon', ({ s, org, w }) => s.documentRequests.abandon(org, w.papers.requested.pendingId));
read('documentRequestBatches.listsOf', ({ s, org }) => s.documentRequestBatches.listsOf(org));
read('documentRequestBatches.getList', ({ s, org, w }) => s.documentRequestBatches.getList(org, w.papers.requested.listId));
write('documentRequestBatches.createList', ({ s, org, user }) => s.documentRequestBatches.createList({ id: randomUUID(), organizationId: org, name: 'Mine', documents: [], createdByUserId: user, createdAt: at(20), updatedAt: at(20) }));
write('documentRequestBatches.updateList', ({ s, org, w }) => s.documentRequestBatches.updateList(org, w.papers.requested.listId, { name: 'Changed' }, at(20)));
read('documentRequestBatches.create', ({ s, org, user, w }) => s.documentRequestBatches.create({ id: w.papers.requested.batchId, organizationId: org, name: null, documents: [], dueOn: null, heldReason: null, createdByUserId: user, createdAt: at(20) }, []));
read('documentRequestBatches.get', ({ s, org, w }) => s.documentRequestBatches.get(org, w.papers.requested.batchId));
read('documentRequestBatches.clientsOf', ({ s, org, w }) => s.documentRequestBatches.clientsOf(org, w.papers.requested.batchId));
read('documentRequestBatches.list', ({ s, org, w }) => s.documentRequestBatches.list(org, [w.A], { before: null, limit: 10 }));
read('documentRequestBatches.requestsOf', ({ s, org, w }) => s.documentRequestBatches.requestsOf(org, [w.papers.requested.id]));
read('documentRequestBatches.openRequests', ({ s, org, w }) => s.documentRequestBatches.openRequests(org, [w.A]));
write('documentRequestBatches.again', ({ s, org, user, w }) => s.documentRequestBatches.again(org, w.papers.requested.batchId, [w.A], user));
write('documentRequestBatches.deleteList', ({ s, org, w }) => s.documentRequestBatches.deleteList(org, w.papers.requested.listId));
read('businessPapers.current', ({ s, org }) => s.businessPapers.current(org));
read('businessPapers.getById', ({ s, org, w }) => s.businessPapers.getById(org, w.papers.paper.id));
read('businessPapers.versionOf', ({ s, org, w }) => s.businessPapers.versionOf(org, w.papers.paper.id));
read('businessPapers.fileOf', ({ s, org, w }) => s.businessPapers.fileOf(org, w.papers.paperUpload.id));
read('businessPapers.history', ({ s, org }) => s.businessPapers.history(org, 'BOOKS_CERTIFICATE'));
write('businessPapers.put', ({ s, org, user, w }) => s.businessPapers.put({ id: randomUUID(), organizationId: org, kind: 'WITHHOLDING_CERTIFICATE', attachmentId: w.papers.readyPaper.id, issuedOn: null, expiresOn: null, userId: user, at: at(20) }), 'with A’s file');
write('businessPapers.patch', ({ s, org }) => s.businessPapers.patch({ organizationId: org, kind: 'BOOKS_CERTIFICATE', expiresOn: '2027-12-31', at: at(20) }));
write('businessPapers.createLink', ({ s, org, user, w }) => s.businessPapers.createLink({ id: randomUUID(), organizationId: org, paperId: w.papers.paper.id, kind: 'BOOKS_CERTIFICATE', tokenDigest: digest(), expiresAt: at(9_999), createdByUserId: user, at: at(20) }, 10), 'to A’s paper');
read('businessPapers.liveLinks', ({ s, org }) => s.businessPapers.liveLinks(org, at(20)));
write('businessPapers.revokeLink', ({ s, org, w }) => s.businessPapers.revokeLink({ organizationId: org, id: w.papers.paperLink.id, at: at(20) }));
read('paperCopies.papersOf', ({ s, org }) => s.paperCopies.papersOf(org));
write('paperCopies.queue', ({ s, org }) => s.paperCopies.queue(org, at(20)));
write('paperCopies.again', async ({ s, org, w }) => (await s.paperCopies.queue(org, at(20)), s.paperCopies.again(org, [w.papers.paper.id], at(21))));
write('businessPapers.remove', ({ s, org }) => s.businessPapers.remove({ organizationId: org, kind: 'BOOKS_CERTIFICATE', at: at(21) }));

// Contact imports, incoming invoices, fee proposals
write('contactImports.create', ({ s, org, user }) => s.contactImports.create(importFile(org, user), at(20)));
read('contactImports.get', ({ s, org, w }) => s.contactImports.get(org, w.papers.contacts.id));
write('contactImports.markPreviewed', ({ s, org, w }) => s.contactImports.markPreviewed(org, w.papers.contacts.id, at(20)));
write('contactImports.claimCommit', ({ s, org, w }) => s.contactImports.claimCommit(org, w.papers.contacts.id, {}, at(20), 60_000));
write('contactImports.finishCommit', async ({ s, org, w }) => s.contactImports.finishCommit(org, w.papers.contacts.id, { rows: [], counts: { created: 0, skipped: 0, merged: 0, refused: 0 } }, at(21), 60_000));
write('contactImports.remove', ({ s, org, w }) => s.contactImports.remove(org, w.papers.contacts.id));
write('incomeInvoices.startUploads', ({ s, org, user }) => s.incomeInvoices.startUploads(upload(org, user)));
write('incomeInvoices.complete', ({ s, org, user, w }) => s.incomeInvoices.complete({ organizationId: org, id: w.papers.incomingPending.id, at: at(20), generation: null, usage: stamp(org, user) }));
read('incomeInvoices.getById', ({ s, org, w }) => s.incomeInvoices.getById(org, w.papers.incomeInvoice.id));
read('incomeInvoices.list', ({ s, org }) => s.incomeInvoices.list(org, {}, PAGE));
read('incomeInvoices.counts', ({ s, org }) => s.incomeInvoices.counts(org));
write('incomeInvoices.setUnknown', ({ s, org, w }) => s.incomeInvoices.setUnknown(org, w.papers.incomeInvoice.id, w.papers.incomeInvoice.version, at(20)));
write('incomeInvoices.countUnknown', async ({ s, org, w }) => (await s.incomeInvoices.setUnknown(org, w.papers.incomeInvoice.id, w.papers.incomeInvoice.version, at(20)), s.incomeInvoices.countUnknown(org)));
write('incomeInvoices.saveEdited', ({ s, org, w }) => s.incomeInvoices.saveEdited(org, w.papers.incomeInvoice.id, w.papers.incomeInvoice.version, { number: '1' }, at(20)));
write('incomeInvoices.discard', ({ s, org, w }) => s.incomeInvoices.discard(org, w.papers.incomeInvoice.id, at(21), at(9_999)));
read('incomeInvoices.approvalClients', ({ s, org }) => s.incomeInvoices.approvalClients(org, { taxIds: [TAX_ID], byName: true }));
read('incomeInvoices.matchFacts', ({ s, org, w }) => s.incomeInvoices.matchFacts(org, { number: null, receivableIds: [w.owed.id], paymentIds: [w.allocated.id], customerIds: [w.customer.id] }));
write('feeProposals.create', ({ s, org, w }) => s.feeProposals.create({ organizationId: org, projectId: w.project.id, customerId: w.customer.id, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', proposedAmountMinor: 1n, proposedOn: TODAY, note: null, agreementType: 'FIXED', draft: null, requestId: null }, at(20)), 'on A’s project');
read('feeProposals.getById', ({ s, org, w }) => s.feeProposals.getById(org, w.papers.proposal.id));
read('feeProposals.list', ({ s, org }) => s.feeProposals.list(org, {}, PAGE));
read('feeProposals.findOpenByProject', ({ s, org, w }) => s.feeProposals.findOpenByProject(org, w.proposed.id));
write('feeProposals.transition', ({ s, org, w }) => s.feeProposals.transition(org, w.papers.proposal.id, ['PROPOSED'], { status: 'WITHDRAWN', withdrawnAt: at(20) }, at(20)));

// Who may reach the profile, and per-request bookkeeping
read('memberships.listByOrganization', ({ s, org }) => s.memberships.listByOrganization(org));
read('memberships.listOwnersOf', ({ s, org }) => s.memberships.listOwnersOf([org]));
read('memberships.find', ({ s, org, w }) => s.memberships.find(w.userA, org));
// MUT-2880 (MUT-2856, MUT-2863): ownership and money rights, each naming A's people. That a person is on the caller's
// own team before they get more is the route's check (routes-money-rights.test.ts, another firm).
const rights = ({ org, user }: Call) => ({ organizationId: org, actorType: 'USER' as const, actorId: user, action: 'member.money_right_changed', entityType: 'user', entityId: user, requestId: null });
write('memberships.setMoneyRight', (c) => c.s.memberships.setMoneyRight({ organizationId: c.org, userId: c.w.staff.userId, right: 'NONE', at: at(20), mayRaise: false, maxStaff: null, audit: rights(c) }));
const lower = (c: Call, userId: string) => c.s.memberships.lowerMoneyRight({ organizationId: c.org, userId, right: 'NONE', ownersOnTeam: [c.w.userA], at: at(20), audit: rights(c) });
write('memberships.lowerMoneyRight', (c) => lower(c, c.w.staff.userId), 'A’s member’s right');
write('memberships.lowerMoneyRight', (c) => lower(c, c.w.partner.userId), 'an ownership A made through Malafat');
// As A's owner, so that the attack is refused for the organization and not for who asks.
write('memberships.makeOwner', (c) => c.s.memberships.makeOwner({ organizationId: c.org, userId: c.w.staff.userId, uid: c.w.staff.uid, byUserId: c.w.userA, at: at(20), maxOwners: 5, audit: rights(c) }));
write('memberships.removeOwner', ({ s, org, w }) => s.memberships.removeOwner({ organizationId: org, userId: w.partner.userId, actorId: w.userA, at: at(20), requestId: null }));
read('accountantGrants.lastEnded', ({ s, org, w }) => s.accountantGrants.lastEnded(org, w.papers.endedEmail, null));
read('accountantGrants.listByOrganization', ({ s, org }) => s.accountantGrants.listByOrganization(org));
write('accountantGrants.invite', ({ s, org, user }) => s.accountantGrants.invite({ organizationId: org, inviteEmail: `${randomUUID()}@office.ps`, locale: 'ar', invitedByUserId: user, tokenDigest: digest(), at: at(20), expiresAt: at(9_999), max: 5, auditFor: noAudit }));
write('accountantGrants.setCanWrite', ({ s, org, w }) => s.accountantGrants.setCanWrite({ organizationId: org, grantId: w.papers.grant.id, canWrite: !w.papers.grant.canWrite, at: at(20), auditFor: noAudit }));
write('accountantGrants.revoke', ({ s, org, w }) => s.accountantGrants.revoke({ organizationId: org, grantId: w.papers.grant.id, at: at(21), auditFor: noAudit }));
read('accountantGrants.findActive', ({ s, org, w }) => s.accountantGrants.findActive(w.papers.accountant, org));
write('accountantGrants.setContactPhone', ({ s, org, w }) => s.accountantGrants.setContactPhone(w.papers.accountant, org, '0599'));
write('accountantGrants.leave', ({ s, org, w }) => s.accountantGrants.leave({ organizationId: org, accountantUserId: w.papers.accountant, at: at(20), auditFor: noAudit }));
read('integrations.matterLinkOf', ({ s, org }) => s.integrations.matterLinkOf(org, 'MALAFAT'));
write('integrations.setMatterLink', async ({ s, org, w }) => s.integrations.setMatterLink({ organizationId: org, id: (await s.integrations.findByOrganizationAndProvider(w.A, 'MALAFAT'))!.id, template: 'https://x.test/{id}', at: at(20) }), 'on A’s connection');
read('integrations.findByOrganizationAndProvider', ({ s, org }) => s.integrations.findByOrganizationAndProvider(org, 'MALAFAT'));
read('integrations.listByOrganizationsAndProvider', ({ s, org }) => s.integrations.listByOrganizationsAndProvider([org], 'MALAFAT'));
read('integrations.listByOrganization', ({ s, org }) => s.integrations.listByOrganization(org));
// The setup page's records (MUT-2505, MUT-2506)
write('businessSetup.takeWriteLease', ({ s, org }) => s.businessSetup.takeWriteLease({ organizationId: org, holder: 'probe', at: at(20), until: at(21) }));
write('businessSetup.releaseWriteLease', ({ s, org }) => s.businessSetup.releaseWriteLease({ organizationId: org, holder: 'seeded-holder' }));
read('businessSetup.listPeopleEditors', ({ s, org }) => s.businessSetup.listPeopleEditors(org, 'MALAFAT'));
read('businessSetup.peopleEditorApps', ({ s, org }) => s.businessSetup.peopleEditorApps(org, 'hr-seeded'));
write('businessSetup.addPeopleEditor', ({ s, org }) => s.businessSetup.addPeopleEditor({ organizationId: org, provider: 'MALAFAT', uid: 'hr-new', at: at(20) }));
write('businessSetup.removePeopleEditor', ({ s, org }) => s.businessSetup.removePeopleEditor({ organizationId: org, provider: 'MALAFAT', uid: 'hr-seeded' }));
write('partnerEvents.moneySetupChanged', ({ s, org }) => s.partnerEvents.moneySetupChanged(org, at(20)));

write('integrations.connect', ({ s, org, w }) => s.integrations.connect({ organizationId: org, provider: 'MALAFAT', externalTenantId: `tenant-${w.A}`, displayName: 'Changed', connectedByApiKeyId: null, at: at(20) }), 'A’s tenant');
read('idempotency.get', ({ s, org }) => s.idempotency.get(org, 'shared'));
write('idempotency.claim', ({ s, org }) => s.idempotency.claim({ organizationId: org, key: 'other', operation: 'op', fingerprint: 'f', at: new Date() }));
write('idempotency.complete', ({ s, org }) => s.idempotency.complete({ organizationId: org, key: 'shared', responseStatus: 201, responseBody: { ok: true }, at: new Date() }));
write('idempotency.fail', ({ s, org }) => s.idempotency.fail({ organizationId: org, key: 'shared', at: new Date() }));
write('audit.append', ({ s, org, user }) => s.audit.append(auditRow(org, user)));

// Issuing's side tables: sealed Tax Authority tokens, uniform files, images, allocations, consents
read('issuing.getTaxConnection', ({ s, org }) => s.issuing.getTaxConnection(org));
write('issuing.withTaxConnectionLock', ({ s, org, user }) => s.issuing.withTaxConnectionLock(org, async (current) => ({ update: current ? { ...taxConnection(org, user), accessTokenSealed: 'changed' } : null, result: current })));
write('issuing.putTaxConnection', ({ s, org, user }) => s.issuing.putTaxConnection({ ...taxConnection(org, user), accessTokenSealed: 'put' }));
write('issuing.deleteTaxConnection', ({ s, org }) => s.issuing.deleteTaxConnection(org));
write('issuing.addUniformFileTransmission', ({ s, org, user }) => s.issuing.addUniformFileTransmission(uniformFile(org, user)));
read('issuing.listUniformFileTransmissions', ({ s, org }) => s.issuing.listUniformFileTransmissions(org, 50));
read('issuing.getUniformFileTransmission', ({ s, org, w }) => s.issuing.getUniformFileTransmission(org, w.papers.uniform.id));
write('issuing.updateUniformFileTransmission', ({ s, org, w }) => s.issuing.updateUniformFileTransmission(org, w.papers.uniform.id, { iniStatus: 'x', bkmStatus: null, description: null, updatedAt: at(20) }));
write('issuing.addLogo', ({ s, org }) => s.issuing.addLogo(org, image('9'), at(20)));
read('issuing.getLogo', ({ s, org, w }) => s.issuing.getLogo(org, w.papers.logoId));
read('issuing.searchAcross', ({ s, org }) => s.issuing.searchAcross([org], { number: 1, labels: [], customer: null, totalTwo: null, totalThree: null }, 20));
read('issuing.logoOrganizationIds', ({ s, org }) => s.issuing.logoOrganizationIds([org]));
write('issuing.clearLogo', ({ s, org }) => s.issuing.clearLogo(org, at(21)));
write('issuing.addSignImage', ({ s, org }) => s.issuing.addSignImage(org, 'stamp', image('8'), at(20)));
read('issuing.getSignImage', ({ s, org, w }) => s.issuing.getSignImage(org, 'signature', w.papers.signatureId));
write('issuing.clearSignImage', ({ s, org }) => s.issuing.clearSignImage(org, 'signature', at(21)));
read('issuing.getOriginalPdf', ({ s, org, w }) => s.issuing.getOriginalPdf(org, w.receiptDoc.id));
read('issuing.originalCopyIndex', ({ s, org, w }) => s.issuing.originalCopyIndex(org, w.receiptDoc.id));
write('issuing.saveAllocationGrant', ({ s, org }) => s.issuing.saveAllocationGrant({ ...allocationGrant(org), requestKey: randomUUID() }, at(20)));
read('issuing.issuedByKey', ({ s, org, w }) => s.issuing.issuedByKey(org, w.invoice.requestKey));
read('issuing.allocationGrant', ({ s, org }) => s.issuing.allocationGrant(org, 'shared'));
write('issuing.saveAllocationHold', ({ s, org, user }) => s.issuing.saveAllocationHold({ ...allocationHold(org, user), requestKey: randomUUID() }, at(20)));
read('issuing.allocationHold', ({ s, org }) => s.issuing.allocationHold(org, 'shared'));
read('issuing.allocationHoldsAcross', ({ s, org }) => s.issuing.allocationHoldsAcross([org], ['HELD'], 50));
read('issuing.allocationHolds', ({ s, org }) => s.issuing.allocationHolds(org, ['HELD'], 50));
write('issuing.decideAllocationHold', ({ s, org, user }) => s.issuing.decideAllocationHold({ organizationId: org, requestKey: 'shared', from: ['HELD'], to: 'CANCELLED', decision: { byUserId: user, via: 'OWNER' }, at: at(20) }));
write('issuing.recordConsent', ({ s, org, user }) => s.issuing.recordConsent(org, { ...consent(user), requestKey: randomUUID(), state: 'WITHDRAWN' }, at(20)));
read('issuing.latestConsent', ({ s, org }) => s.issuing.latestConsent(org, 'EMAIL', 'client@example.test'));
read('issuing.consentHistory', ({ s, org }) => s.issuing.consentHistory(org, { contactKind: 'EMAIL', contact: 'client@example.test' }));
read('budgets.fiscalStartOf', ({ s, org }) => s.budgets.fiscalStartOf(org));

// Papers linked to an issued document
const linkedPaper = (c: Call) => ({ ...c.make.attachment(), issuedDocumentId: c.w.invoice.id, paperKind: 'ORDER', linkedAt: at(20), linkedByUserId: c.user });
write('attachments.createPaper', (c) => c.s.attachments.createPaper(linkedPaper(c), at(20)), 'on A’s document');
write('attachments.completePaper', ({ s, org, w }) => s.attachments.completePaper(org, w.papers.pendingLinked.id, at(20), null));
read('attachments.papersOf', ({ s, org, w }) => s.attachments.papersOf(org, w.invoice.id, 50));
read('attachments.countPapers', ({ s, org, w }) => s.attachments.countPapers(org, w.invoice.id));
write('attachments.unlinkPaper', ({ s, org, w }) => s.attachments.unlinkPaper(org, w.papers.linked.id, w.invoice.id));
// MUT-2547: Unassigned's files on nothing. Each needs A's paper taken off its document first, which B is refused.
const unplaced = async ({ s, org, w }: Call) => {
  await s.attachments.completePaper(org, w.papers.linked.id, at(20), null);
  await s.attachments.unlinkPaper(org, w.papers.linked.id, w.invoice.id);
  return w.papers.linked.id;
};
write('attachments.listUnplaced', async (c) => (await unplaced(c), c.s.attachments.listUnplaced(c.org, 50)));
write('attachments.countUnplaced', async (c) => (await unplaced(c), c.s.attachments.countUnplaced(c.org)));
write('attachments.placeOnCustomer', async (c) => c.s.attachments.placeOnCustomer(c.org, await unplaced(c), c.w.customer.id));
write('attachments.removeUnplaced', async (c) => c.s.attachments.removeUnplaced(c.org, await unplaced(c), at(21)));

// Reports and runs over the ledger
read('expenses.spentByVendor', ({ s, org }) => s.expenses.spentByVendor(org, {}));
read('expenses.supplierSummaries', ({ s, org }) => s.expenses.supplierSummaries(org, {}, { limit: 50, cursor: null, nameKey: null }));
write('expenses.waiveNeedsReceiptMonth', ({ s, org }) => s.expenses.waiveNeedsReceiptMonth(org, '2026-12', at(20)));
write('booksCheck.startRun', ({ s, org }) => s.booksCheck.startRun({ organizationId: org, trigger: 'ON_DEMAND', uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: at(20) }, at(0)));
write('booksCheck.createFixAll', ({ s, org, user, w }) => s.booksCheck.createFixAll({ runId: w.run.id, organizationId: org, userId: user, at: at(20), findingIds: [w.finding.id] }), 'over A’s run');
read('booksCheck.getFixAll', ({ s, org, w }) => s.booksCheck.getFixAll(org, w.papers.fixAll.id));
write('incomeInvoiceApprovals.undoDaily', ({ s, org, w }) => s.incomeInvoiceApprovals.undoDaily({ organizationId: org, receivableId: w.papers.dailyReceivableId, at: at(20), audit: () => [] }));
read('reminders.overdueCustomerCount', ({ s, org }) => s.reminders.overdueCustomerCount(org, TODAY));
read('reminders.periodCounts', ({ s, org }) => s.reminders.periodCounts(org, [{ startDate: FROM, endDate: TO }]));
read('dayCloses.draft', ({ s, org }) => s.dayCloses.draft(org, { currency: 'ILS', openingFloatMinor: null }));
write('dayCloses.close', ({ s, org, user }) => s.dayCloses.close({ organizationId: org, businessDate: '2026-12-11', closedByUserId: user, closedByDeviceId: null, cash: { currency: 'ILS', openingFloatMinor: null }, countedCashMinor: null, requestKey: randomUUID() }, at(20)));
read('dayCloses.list', ({ s, org }) => s.dayCloses.list(org, { limit: 50 }));
read('dayCloses.getById', ({ s, org, w }) => s.dayCloses.getById(org, w.papers.dayClose.id));

// The addresses, devices and invitations that open a profile
read('invoiceCopies.liveAddress', ({ s, org }) => s.invoiceCopies.liveAddress(org));
write('invoiceCopies.setEnabled', ({ s, org, user }) => s.invoiceCopies.setEnabled(org, false, user, at(21)));
write('invoiceCopies.replace', ({ s, org, user }) => s.invoiceCopies.replace(org, `y${digest().slice(0, 12)}`, user, at(22)));
write('partnerDevices.create', ({ s, org, user }) => s.partnerDevices.create(device(org, user)));
read('partnerDevices.getById', ({ s, org, w }) => s.partnerDevices.getById(org, w.papers.device.id));
read('partnerDevices.list', ({ s, org }) => s.partnerDevices.list(org));
write('partnerDevices.revoke', ({ s, org, user, w }) => s.partnerDevices.revoke({ organizationId: org, id: w.papers.device.id, reason: 'REVOKED_BY_OWNER', byUserId: user, at: at(20), audit: [] }));
read('ownerInvites.listFor', ({ s, org }) => s.ownerInvites.listFor([org]));
write('ownerInvites.end', ({ s, org, user, w }) => s.ownerInvites.end({ organizationId: org, inviteId: w.papers.ownerInvite.id, actorId: user, at: at(20), requestId: null }));
