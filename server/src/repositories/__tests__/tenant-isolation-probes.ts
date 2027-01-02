import { randomUUID } from 'node:crypto';
import { postManualEntry, reverseManualEntry } from '../../general-ledger/manual.js';
import { addAccount, deleteAccount, putMapping, updateAccount } from '../../general-ledger/service.js';
import type { ApprovedReceiptFields, BooksCheckResolutionInput, CreateBillInput, StatementConfirmEntry } from '../ports.js';
import { FROM, MARK, PAGE, TO, TODAY, at, noAudit } from './tenant-isolation-values.js';
import { collector, type Call } from './tenant-isolation-probe.js';
import { ROW_KEY, TAIL, TAX_ID, budgetLine, cheque, installment, issuerDetails, savedItem, statement, type World } from './tenant-isolation-world.js';

/** MUT-2161: the ledger's probes: customers, money, bills, cheques, budgets, statements, documents, the general ledger, books check. */
const { probes, read, write, writeOwn } = collector();
export { probes as LEDGER_PROBES };

const office = (userId: string) => ({ userId, office: false });
const approved: ApprovedReceiptFields = { occurredOn: '2026-12-05', amountMinor: '5000', currency: 'ILS', vendor: null, categoryId: null };

// A Malafat firm's name (MAL-2041): the id is the calling key's own, so another firm's key renames only its own firm.
write('organizations.renameMalafatFirm', async ({ s, org }) => {
  await s.externalIdentities.syncMembers({ organizationId: org, tenantId: `t-${org}`, members: [], at: at(20), audit: [] });
  return s.organizations.renameMalafatFirm(org, 'Renamed firm', at(20), []);
});

// Customers
write('customers.create', ({ s, org }) => s.customers.create({ organizationId: org, name: 'New', email: null, phone: null, notes: null }, at(20)));
read('customers.namesOf', ({ s, org, w }) => s.customers.namesOf(org, [w.customer.id]));
read('customers.getById', ({ s, org, w }) => s.customers.getById(org, w.customer.id));
read('customers.list', ({ s, org }) => s.customers.list(org, { q: MARK }, PAGE));
write('customers.update', ({ s, org, w }) => s.customers.update(org, w.customer.id, w.customer.version, { name: 'Changed' }, at(20)));
write('customers.archive', ({ s, org, w }) => s.customers.archive(org, w.customer.id, at(20)));
read('customers.findByTaxId', ({ s, org }) => s.customers.findByTaxId(org, TAX_ID));
read('customers.findByName', ({ s, org }) => s.customers.findByName(org, MARK));
read('customers.listRecent', ({ s, org }) => s.customers.listRecent(org, 50));
read('customers.withoutTaxId', ({ s, org }) => s.customers.withoutTaxId(org));
read('customers.collectionLevelOf', ({ s, org, w }) => s.customers.collectionLevelOf(org, w.customer.id));
write('customers.setCollectionLevel', ({ s, org, w }) => s.customers.setCollectionLevel(org, w.customer.id, 'REMINDERS'));

// Projects
write('projects.create', ({ s, org, w }) => s.projects.create({ organizationId: org, customerId: w.customer.id, name: 'New', currency: 'ILS' }, at(20)), 'for A’s customer');
write('projects.officeMatter', ({ s, org, w }) => s.projects.officeMatter({ organizationId: org, officeClientId: '00000000-0000-4000-8000-00000000c11e', customerId: w.customer.id, currency: 'ILS', name: 'New' }, at(20)), 'for A’s customer');
read('projects.getById', ({ s, org, w }) => s.projects.getById(org, w.project.id));
read('projects.list', ({ s, org, w }) => s.projects.list(org, { customerId: w.customer.id }, PAGE));
write('projects.update', ({ s, org, w }) => s.projects.update(org, w.project.id, w.project.version, { name: 'Changed' }, at(20)));
write('projects.takeEarlierIncome', ({ s, org, w }) => s.projects.takeEarlierIncome(org, w.firstMatter.id, at(20), () => []));
write('projects.archive', ({ s, org, w }) => s.projects.archive(org, w.project.id, at(20)));
read('projects.countActiveByCustomer', ({ s, org, w }) => s.projects.countActiveByCustomer(org, w.customer.id));
read('projects.hasMatters', ({ s, org }) => s.projects.hasMatters(org));
read('projects.hasPostedActivity', ({ s, org, w }) => s.projects.hasPostedActivity(org, w.project.id));
read('projects.findActiveByName', ({ s, org, w }) => s.projects.findActiveByName(org, w.customer.id, MARK));
write('projects.unarchive', ({ s, org, w }) => s.projects.unarchive(org, w.archivedProject.id, at(20), { noCustomerCap: 100 }));
read('projects.entryCounts', ({ s, org, w }) => s.projects.entryCounts(org, w.project.id));
write('projects.remove', ({ s, org, w }) => s.projects.remove(org, w.emptyProject.id));
write('projects.setEntries', ({ s, org, w }) => s.projects.setEntries(org, w.emptyProject.id, { expenseIds: [w.bareExpense.id], receivableIds: [w.partPaid.id], paymentIds: [w.captured.id] }, null, at(20)));

// References, VAT rates
write('externalReferences.link', ({ s, org, w }) => s.externalReferences.link({ organizationId: org, provider: 'MALAFAT', externalId: `new-${org}`, entityType: 'CUSTOMER', entityId: w.emptyCustomer.id }, at(20)), 'to A’s customer');
read('externalReferences.findByExternalId', ({ s, org, w }) => s.externalReferences.findByExternalId(org, 'MALAFAT', 'CUSTOMER', `ext-${w.A}`));
read('externalReferences.findByExternalIds', ({ s, org, w }) => s.externalReferences.findByExternalIds(org, 'MALAFAT', 'CUSTOMER', [`ext-${w.A}`]));
read('externalReferences.findByEntities', ({ s, org, w }) => s.externalReferences.findByEntities(org, 'CUSTOMER', [w.customer.id]));
write('vatRates.upsert', ({ s, org }) => s.vatRates.upsert(org, 1_900, '2027-01-01', at(20)));
read('vatRates.list', ({ s, org }) => s.vatRates.list(org));
read('vatRates.effectiveOn', ({ s, org }) => s.vatRates.effectiveOn(org, TODAY));

// Agreements
write('agreements.create', ({ s, make, w }) => s.agreements.create(make.agreement(w.customer.id, w.emptyProject.id), at(20)), 'on A’s project');
read('agreements.getById', ({ s, org, w }) => s.agreements.getById(org, w.agreement.id));
read('agreements.list', ({ s, org, w }) => s.agreements.list(org, { projectId: w.project.id }, PAGE));
read('agreements.listInstallments', ({ s, org, w }) => s.agreements.listInstallments(org, w.agreement.id));
read('agreements.getInstallment', ({ s, org, w }) => s.agreements.getInstallment(org, w.installments[0]!.id));
write('agreements.postInstallment', ({ s, org, w }) => s.agreements.postInstallment(org, w.installments[0]!.id, { postingDate: TODAY, dueDate: TODAY, at: at(20) }));
read('agreements.listUnpostedDue', ({ s, org }) => s.agreements.listUnpostedDue(org, TODAY));
write('agreements.applySupplement', ({ s, org, w }) => s.agreements.applySupplement(org, w.agreement.id, {
  supplement: { amountMinor: 500n, description: null, effectiveDate: TODAY, distribution: 'LAST_UNPOSTED', requestId: null }, installmentUpdates: [], newInstallments: [installment(3, 500n)], totals: { amountMinor: 3_500n, netMinor: 3_500n, vatMinor: 0n, grossMinor: 3_500n }, expectedVersion: w.agreement.version,
}, at(20)));
read('agreements.listSupplements', async ({ s, org, w }) => ({ supplements: await s.agreements.listSupplements(org, w.agreement.id), own: await s.agreements.getById(org, w.agreement.id) }));
write('agreements.cancel', ({ s, org, w }) => s.agreements.cancel(org, w.agreement.id, { cancelEffectiveMonth: null, finalMonth: null }, at(20)));
read('agreements.listCharges', async ({ s, org, w }) => ({ charges: await s.agreements.listCharges(org, w.agreement.id), own: await s.agreements.getById(org, w.agreement.id) }));

// Receivables
read('receivables.getById', ({ s, org, w }) => s.receivables.getById(org, w.owed.id));
read('receivables.getByIdIncludingDeleted', ({ s, org, w }) => s.receivables.getByIdIncludingDeleted(org, w.owed.id));
read('receivables.getByIds', ({ s, org, w }) => s.receivables.getByIds(org, [w.owed.id, w.partPaid.id]));
read('receivables.list', ({ s, org, w }) => s.receivables.list(org, { customerId: w.customer.id }, PAGE));
read('receivables.count', ({ s, org }) => s.receivables.count(org, {}, 100));
read('receivables.listEligible', ({ s, org, w }) => s.receivables.listEligible(org, w.customer.id, 'ILS'));
read('receivables.countOutstandingByProject', ({ s, org, w }) => s.receivables.countOutstandingByProject(org, w.project.id));
write('receivables.credit', ({ s, org, w }) => s.receivables.credit(org, w.owed.id, { amountMinor: 10n, netMinor: 10n, vatMinor: 0n, reason: 'x', effectiveDate: TODAY, requestId: null }, at(20)));
read('receivables.listCredits', ({ s, org, w }) => s.receivables.listCredits(org, w.credited.id));
write('receivables.writeOff', ({ s, org, w }) => s.receivables.writeOff(org, w.owed.id, { date: TODAY, reason: 'x' }, at(20)));
write('receivables.undoWriteOff', ({ s, org, w }) => s.receivables.undoWriteOff(org, w.writtenOff.id, { amountMinor: null }, at(20)));
read('receivables.listWrittenOff', ({ s, org }) => s.receivables.listWrittenOff(org));
read('receivables.creditsOn', ({ s, org, w }) => s.receivables.creditsOn(org, [w.credited.id]));
read('receivables.creditsIn', ({ s, org }) => s.receivables.creditsIn(org, FROM, TO));
read('receivables.statementSources', ({ s, org, w }) => s.receivables.statementSources(org, w.customer.id, 'ILS'));
read('receivables.periodSources', ({ s, org }) => s.receivables.periodSources(org, null));
write('receivables.createAdjustment', ({ s, make, w }) => s.receivables.createAdjustment(make.owed(w.customer.id, { projectId: w.project.id }), at(20)), 'for A’s customer and project');
write('receivables.softDeleteAdjustment', ({ s, org, w }) => s.receivables.softDeleteAdjustment(org, w.owed.id, at(20)));
write('receivables.redateAdjustment', ({ s, org, user, w }) => s.receivables.redateAdjustment(org, w.owed.id, user, w.owed.version, '2026-11-21', undefined, true));

// Payments
write('payments.create', ({ s, make, w }) => s.payments.create(make.payment({ customerId: w.customer.id, projectId: w.project.id }), at(20)), 'for A’s customer and project');
const ownCustomer = ({ org, w }: Call) => (org === w.B ? w.bCustomer.id : w.customer.id);
write('payments.create', (c) => c.s.payments.create(c.make.payment({ allocations: [{ receivableId: c.w.owed.id, amountMinor: 100n }], customerId: ownCustomer(c) }), at(20)), 'allocated to A’s receivable');
write('payments.createMany', (c) => c.s.payments.createMany([c.make.payment({ allocations: [{ receivableId: c.w.owed.id, amountMinor: 100n }], customerId: ownCustomer(c) })], at(20)), 'allocated to A’s receivable');
read('payments.getById', ({ s, org, w }) => s.payments.getById(org, w.allocated.id));
read('payments.list', ({ s, org, w }) => s.payments.list(org, { customerId: w.customer.id }, PAGE));
// MUT-2558
read('payments.listNotOnStatement', ({ s, org }) => s.payments.listNotOnStatement(org, { receivedFrom: '2026-01-01', receivedTo: '2027-12-31', chequeFrom: '2026-01-01', chequeTo: '2027-12-31', limit: 100 }));
read('payments.listAllocations', ({ s, org, w }) => s.payments.listAllocations(org, w.allocated.id));
read('payments.listAllocationsFor', ({ s, org, w }) => s.payments.listAllocationsFor(org, [w.allocated.id]));
read('payments.allocationHistory', ({ s, org, w }) => s.payments.allocationHistory(org, { receivableIds: [w.partPaid.id] }));
read('payments.listLiveAllocationsOn', ({ s, org, w }) => s.payments.listLiveAllocationsOn(org, [w.partPaid.id]));
write('payments.allocate', ({ s, org, w }) => s.payments.allocate(org, w.unallocated.id, [{ receivableId: w.owed.id, amountMinor: 100n }], at(20)), 'A’s payment to A’s receivable');
write('payments.allocate', ({ s, org, w }) => s.payments.allocate(org, org === w.B ? w.bPayment.id : w.unallocated.id, [{ receivableId: w.owed.id, amountMinor: 100n }], at(20)), 'own payment to A’s receivable');
read('payments.allocationsByRequestKey', ({ s, org }) => s.payments.allocationsByRequestKey(org, 'shared-allocation-key'));
write('payments.reverse', ({ s, org, w }) => s.payments.reverse(org, w.allocated.id, 'x', at(20)));
write('payments.correct', ({ s, org, make, w }) => s.payments.correct(org, w.allocated.id, { expectedVersion: w.allocated.version, reason: 'x', reasonCode: 'WRONG_AMOUNT', replacement: make.payment({ amountMinor: 900n, origin: 'INTEGRATION' }) }, at(20)));
read('payments.findByClientRequestKey', ({ s, org }) => s.payments.findByClientRequestKey(org, 'shared-key'));
read('payments.findStandingReplacement', ({ s, org, w }) => s.payments.findStandingReplacement(org, w.replaced.id));
read('payments.findReplacedBy', ({ s, org, w }) => s.payments.findReplacedBy(org, w.replaced.id));
// MUT-2619: takes the profiles the bell's reader may see; another profile's id finds nothing of A's.
read('payments.recentReceivedFromOthers', ({ s, org, user }) => s.payments.recentReceivedFromOthers([org], user, new Date(0), 100));
write('payments.capture', ({ s, org, user, w }) => s.payments.capture({ organizationId: org, customerId: w.customer.id, projectId: w.project.id, currency: 'ILS', amountMinor: 700n, receivedOn: TODAY, method: 'CASH', notes: null, requestId: null, createdByUserId: user, captureSource: null }, at(20)), 'for A’s customer and project');
write('payments.undoCapture', ({ s, org, w }) => s.payments.undoCapture(org, w.captured.id, w.userA, at(20)));
write('payments.redateCapture', ({ s, org, w }) => s.payments.redateCapture(org, w.captured.id, w.userA, w.captured.version, '2026-12-07', at(20), true));
write('payments.setPaymentAccount', ({ s, org, w }) => s.payments.setPaymentAccount(org, w.captured.id, w.userA, w.captured.version, w.account.id, at(20), true));
write('payments.linkCustomer', ({ s, org, w }) => s.payments.linkCustomer(org, w.anonymous.id, w.anonymous.version, w.customer.id, at(20)));
write('payments.joinSame', ({ s, org, w }) => s.payments.joinSame(org, { keepId: w.captured.id, keepVersion: w.captured.version, dropId: w.anonymous.id, dropVersion: w.anonymous.version }, at(20)));
write('payments.splitSame', ({ s, org, w }) => s.payments.splitSame(org, w.joined, at(20)));
write('payments.markPrivateSale', ({ s, org, w }) => s.payments.markPrivateSale(org, w.anonymous.id, at(20)));
write('payments.setReceiptNumber', ({ s, org, w }) => s.payments.setReceiptNumber(org, w.allocated.id, w.allocated.version, 'R-1', at(20)));

// Attachments
write('attachments.create', ({ s, make, w }) => s.attachments.create(make.attachment({ customerId: w.customer.id, projectId: w.project.id }), at(20)), 'on A’s customer and project');
write('attachments.setKey', ({ s, org, w }) => s.attachments.setKey(org, w.attachment.id, 'stolen'));
read('attachments.getById', ({ s, org, w }) => s.attachments.getById(org, w.attachment.id));
read('attachments.list', ({ s, org, w }) => s.attachments.list(org, { customerId: w.customer.id }, PAGE));
write('attachments.complete', ({ s, org, w }) => s.attachments.complete(org, w.attachment.id, at(20)));
write('attachments.softDelete', ({ s, org, w }) => s.attachments.softDelete(org, w.attachment.id, at(20)));

// Expenses
write('expenses.create', ({ s, make, w }) => s.expenses.create(make.expense({ customerId: w.customer.id, projectId: w.project.id, categoryId: w.category.id, vendorId: w.vendor.id, paymentAccountId: w.account.id, paidWith: 'CARD' }), at(20)), 'with A’s customer, project, category, vendor and card');
read('expenses.getById', ({ s, org, w }) => s.expenses.getById(org, w.expense.id));
read('expenses.list', ({ s, org }) => s.expenses.list(org, {}, PAGE));
write('expenses.update', ({ s, org, w }) => s.expenses.update(org, w.expense.id, w.expense.version, { title: 'Changed' }, at(20)));
write('expenses.softDelete', ({ s, org, w }) => s.expenses.softDelete(org, w.expense.id, at(20), 'remove'));
read('expenses.totalsByCurrency', ({ s, org }) => s.expenses.totalsByCurrency(org, {}));
read('expenses.countsByCategory', ({ s, org }) => s.expenses.countsByCategory(org, {}));
write('expenses.moveToProfile', ({ s, org, w }) => s.expenses.moveToProfile({ organizationId: org, expenseId: w.bareExpense.id, targetOrganizationId: w.B, expectedVersion: w.bareExpense.version, patch: { vendorId: null }, receiptKeys: {}, approvedCategoryId: null, abandonedBefore: at(0), audit: [], at: at(20) }), 'pulling A’s expense into B');
read('expenses.needsReceipt', ({ s, org }) => s.expenses.needsReceipt(org, PAGE));
read('expenses.needsReceiptCounts', ({ s, org }) => s.expenses.needsReceiptCounts(org));
read('expenses.needsReceiptIds', ({ s, org }) => s.expenses.needsReceiptIds(org, undefined));
read('expenses.needsReceiptTotals', ({ s, org }) => s.expenses.needsReceiptTotals([org]));
read('expenses.withoutReceiptSummaries', ({ s, org }) => s.expenses.withoutReceiptSummaries([org]));
read('expenses.withoutReceiptItems', ({ s, org }) => s.expenses.withoutReceiptItems(org, PAGE));
write('expenses.waiveReceipts', ({ s, org, w }) => s.expenses.waiveReceipts(org, [w.bareExpense.id], at(20)), undefined, (w) => [w.bareExpense.id]);
write('expenses.unwaiveReceipts', ({ s, org, w }) => s.expenses.unwaiveReceipts(org, [w.waivedExpense.id], at(20)));
write('expenses.setPaidWith', ({ s, org, w }) => s.expenses.setPaidWith(org, w.expense.id, w.expense.version, 'CASH', at(20)));
read('expenses.lastPaymentForVendor', ({ s, org, w }) => s.expenses.lastPaymentForVendor(org, w.vendor.id));
write('expenses.setReceiptWaived', ({ s, org, w }) => s.expenses.setReceiptWaived(org, w.bareExpense.id, true, at(20)));
write('expenses.recordAllocationCheck', ({ s, org, w }) => s.expenses.recordAllocationCheck(org, w.expense.id, { status: 'checked', reason: null, fields: [], at: at(20) }));

// Categories, payment accounts, saved items, groups, conversions
write('expenseCategories.create', ({ s, org }) => s.expenseCategories.create(org, { name: 'New', color: null }, at(20)));
read('expenseCategories.getById', ({ s, org, w }) => s.expenseCategories.getById(org, w.category.id));
read('expenseCategories.list', ({ s, org }) => s.expenseCategories.list(org, { includeArchived: true }));
write('expenseCategories.update', ({ s, org, w }) => s.expenseCategories.update(org, w.category.id, w.category.version, { name: 'Changed' }, at(20)));
write('expenseCategories.applyChanges', ({ s, org, w }) => s.expenseCategories.applyChanges(org, { add: [], archive: [w.category.id], restore: [] }, at(20)));
write('paymentAccounts.create', ({ s, org, user }) => s.paymentAccounts.create({ organizationId: org, kind: 'BANK', label: null, tail: '9999', bankCode: '12', currency: null, isDefault: false, createdByUserId: user }, at(20)));
read('paymentAccounts.getById', ({ s, org, w }) => s.paymentAccounts.getById(org, w.account.id));
read('paymentAccounts.list', ({ s, org }) => s.paymentAccounts.list(org, { includeArchived: true }));
read('paymentAccounts.defaultFor', ({ s, org }) => s.paymentAccounts.defaultFor(org, 'CARD'));
read('paymentAccounts.findByTail', ({ s, org }) => s.paymentAccounts.findByTail(org, 'CARD', TAIL));
write('paymentAccounts.update', ({ s, org, w }) => s.paymentAccounts.update(org, w.account.id, w.account.version, { label: 'Changed' }, at(20)));
write('savedItems.create', ({ s, org, user }) => s.savedItems.create(org, { ...savedItem, names: { en: 'New' }, nameKeys: ['new'], searchText: 'new' }, user, null, at(20)));
read('savedItems.getById', ({ s, org, w }) => s.savedItems.getById(org, w.saved.id));
read('savedItems.list', ({ s, org }) => s.savedItems.list(org, { includeArchived: true }, 50));
write('savedItems.update', ({ s, org, w }) => s.savedItems.update(org, w.saved.id, w.saved.version, { unitPriceMinor: 1n }, at(20)));
write('savedItems.setArchived', ({ s, org, w }) => s.savedItems.setArchived(org, w.saved.id, true, at(20)));
read('savedItems.countLive', ({ s, org }) => s.savedItems.countLive(org));
write('savedItems.touch', ({ s, org, w }) => s.savedItems.touch(org, [w.saved.id], at(20)));
write('expenseGroups.create', ({ s, org, user }) => s.expenseGroups.create({ organizationId: org, name: 'New', startOn: TODAY, endOn: null, notes: null, createdByUserId: user }, at(20)));
read('expenseGroups.getById', ({ s, org, w }) => s.expenseGroups.getById(org, w.group.id));
read('expenseGroups.list', ({ s, org }) => s.expenseGroups.list(org));
write('expenseGroups.update', ({ s, org, w }) => s.expenseGroups.update(org, w.group.id, w.group.version, { name: 'Changed' }, at(20)));
write('expenseGroups.softDelete', ({ s, org, w }) => s.expenseGroups.softDelete(org, w.group.id, at(20)));
write('expenseGroups.setOverride', ({ s, org, w }) => s.expenseGroups.setOverride(org, w.group.id, w.expense.id, 'excluded', at(20)));
write('expenseGroups.clearOverride', ({ s, org, w }) => s.expenseGroups.clearOverride(org, w.group.id, w.bareExpense.id));
read('expenseGroups.overridesForExpense', ({ s, org, w }) => s.expenseGroups.overridesForExpense(org, w.bareExpense.id));
write('conversions.create', ({ s, org, user }) => s.conversions.create({ organizationId: org, occurredOn: TODAY, amountMinor: 1n, currency: 'USD', toAmountMinor: 4n, toCurrency: 'ILS', notes: null, createdByUserId: user }, at(20)));
read('conversions.getById', ({ s, org, w }) => s.conversions.getById(org, w.conversion.id));
read('conversions.list', ({ s, org }) => s.conversions.list(org, {}, PAGE));
write('conversions.update', ({ s, org, w }) => s.conversions.update(org, w.conversion.id, w.conversion.version, { notes: 'Changed' }, at(20)));
write('conversions.softDelete', ({ s, org, w }) => s.conversions.softDelete(org, w.conversion.id, at(20)));

// Vendors
write('vendors.resolve', ({ s, org }) => s.vendors.resolve({ organizationId: org, name: MARK, registrationNo: TAX_ID, phone: '0599000000' }, at(20)));
write('vendors.touch', ({ s, org, w }) => s.vendors.touch(org, w.vendor.id, { categoryId: w.category.id, currency: 'ILS' }, at(20)));
read('vendors.getById', ({ s, org, w }) => s.vendors.getById(org, w.vendor.id));
read('vendors.search', ({ s, org }) => s.vendors.search(org, MARK, 50));
read('vendors.history', ({ s, org, w }) => s.vendors.history(org, { since: FROM, cap: 100, vendorIds: [w.vendor.id] }));
read('vendors.listWithNames', ({ s, org }) => s.vendors.listWithNames(org));
read('vendors.listByIds', ({ s, org, w }) => s.vendors.listByIds(org, [w.vendor.id]));
read('vendors.findByRegistration', ({ s, org }) => s.vendors.findByRegistration(org, TAX_ID));
read('vendors.findByName', ({ s, org }) => s.vendors.findByName(org, MARK));
write('vendors.learnName', ({ s, org, w }) => s.vendors.learnName(org, w.vendor.id, 'Another name', at(20)));
write('vendors.removeIfUnused', ({ s, org, w }) => s.vendors.removeIfUnused(org, w.unusedVendor.id));
write('vendors.setCountry', ({ s, org, w }) => s.vendors.setCountry(org, w.vendor.id, 'CY', at(20)));

// Expense receipts
write('expenseReceipts.create', ({ s, make, w }) => s.expenseReceipts.create(make.receipt(w.expense.id), at(20)), 'on A’s expense');
write('expenseReceipts.setKey', ({ s, org, w }) => s.expenseReceipts.setKey(org, w.looseReceipt.id, 'stolen'));
read('expenseReceipts.getById', ({ s, org, w }) => s.expenseReceipts.getById(org, w.looseReceipt.id));
read('expenseReceipts.listByExpense', ({ s, org, w }) => s.expenseReceipts.listByExpense(org, w.expense.id));
write('expenseReceipts.complete', ({ s, org, w }) => s.expenseReceipts.complete(org, w.pendingReceipt.id, at(20)));
write('expenseReceipts.softDelete', ({ s, org, w }) => s.expenseReceipts.softDelete(org, w.looseReceipt.id, at(20)));
read('expenseReceipts.profilesHoldingHashes', ({ s, org }) => s.expenseReceipts.profilesHoldingHashes([org], ['a'.repeat(64)]));
read('expenseReceipts.papersOnExpenses', ({ s, org, w }) => s.expenseReceipts.papersOnExpenses([org], [w.expense.id]));
read('expenseReceipts.papersCarrying', ({ s, org }) => s.expenseReceipts.papersCarrying([org], ['47820']));
read('expenseReceipts.countReadyByExpenseIds', ({ s, org, w }) => s.expenseReceipts.countReadyByExpenseIds([org], [w.expense.id]));
read('expenseReceipts.listReadyByExpenseIds', ({ s, org, w }) => s.expenseReceipts.listReadyByExpenseIds(org, [w.expense.id]));
read('expenseReceipts.firstReadyByExpenseIds', ({ s, org, w }) => s.expenseReceipts.firstReadyByExpenseIds(org, [w.expense.id]));
read('expenseReceipts.kindsOf', ({ s, org, w }) => s.expenseReceipts.kindsOf(org, { expenseIds: [w.expense.id], billIds: [w.bill.id] }));
read('expenseReceipts.billKindsOfExpenses', ({ s, org, w }) => s.expenseReceipts.billKindsOfExpenses(org, w.billPayment.allocations.flatMap((a) => a.expenseId ?? [])));
read('expenseReceipts.list', ({ s, org }) => s.expenseReceipts.list(org, {}, PAGE));
read('expenses.needsReceiptByMonth', ({ s, org }) => s.expenses.needsReceiptByMonth(org, { from: '2000-01-01', to: '2100-12-31' }));
read('expenseReceipts.toReviewByInvoiceMonth', ({ s, org }) => s.expenseReceipts.toReviewByInvoiceMonth(org, { from: '2000-01-01', to: '2100-12-31' }));
read('expenseReceipts.countByFilingStatus', ({ s, org }) => s.expenseReceipts.countByFilingStatus(org));
write('expenseReceipts.setSuggested', ({ s, org, w }) => s.expenseReceipts.setSuggested(org, w.looseReceipt.id, w.looseReceipt.version, { readerVersion: 'x' }));
write('expenseReceipts.setDraft', ({ s, org, w }) => s.expenseReceipts.setDraft(org, w.looseReceipt.id, w.looseReceipt.version, { categoryId: w.category.id }));
write('expenseReceipts.setUnknown', ({ s, org, w }) => s.expenseReceipts.setUnknown(org, w.looseReceipt.id, w.looseReceipt.version, at(20)));
write('expenseReceipts.countUnknown', async ({ s, org, w }) => (await s.expenseReceipts.setUnknown(org, w.looseReceipt.id, w.looseReceipt.version, at(20)), s.expenseReceipts.countUnknown(org)));
write('expenseReceipts.setParty', ({ s, org, w }) => s.expenseReceipts.setParty(org, w.looseReceipt.id, w.looseReceipt.version, { name: 'Stolen' }));
write('expenseReceipts.setDocumentKind', ({ s, org, w }) => s.expenseReceipts.setDocumentKind(org, w.looseReceipt.id, w.looseReceipt.version, 'BILL'));
write('expenseReceipts.fileAsExpense', ({ s, org, user, make, w }) => s.expenseReceipts.fileAsExpense({ organizationId: org, receiptId: w.looseReceipt.id, userId: user, expense: make.expense(), approved }, at(20)));
write('expenseReceipts.fileOntoExpense', ({ s, org, w }) => s.expenseReceipts.fileOntoExpense({ organizationId: org, receiptId: w.looseReceipt.id, expenseId: w.expense.id, maxReceipts: 10 }), 'A’s receipt onto A’s expense');
write('expenseReceipts.fileOntoExpense', ({ s, org, w }) => s.expenseReceipts.fileOntoExpense({ organizationId: org, receiptId: org === w.B ? w.bReceipt.id : w.looseReceipt.id, expenseId: w.expense.id, maxReceipts: 10 }), 'own receipt onto A’s expense');
write('expenseReceipts.moveToProfile', ({ s, org, w }) => s.expenseReceipts.moveToProfile({ organizationId: org, receiptId: w.looseReceipt.id, targetOrganizationId: w.B, storageKey: 'moved' }), 'pulling A’s receipt into B');
write('expenseReceipts.refile', ({ s, org, w }) => s.expenseReceipts.refile({ organizationId: org, receiptId: w.filedReceipt.id, expenseId: w.bareExpense.id, maxReceipts: 10 }));
write('expenseReceipts.completeOnExpense', ({ s, org, w }) => s.expenseReceipts.completeOnExpense({ organizationId: org, expenseId: w.expense.id, receiptId: w.pendingOnExpense.id, maxReceipts: 10 }, at(20)));

// Bills and bill payments
write('bills.create', ({ s, make, w }) => s.bills.create(make.bill(w.vendor.id, { categoryId: w.category.id }), at(20), noAudit), 'from A’s vendor and category');
write('bills.create', ({ s, org, make, w }) => s.bills.create(make.bill(org === w.B ? w.bVendor.id : w.vendor.id, { receiptId: w.looseReceipt.id }), at(20), noAudit), 'with A’s receipt');
write('bills.createFromExpense', ({ s, org, make, w }) => {
  // This input is a bill's without the receipt.
  const bill: Partial<ReturnType<typeof make.bill>> = make.bill(org === w.B ? w.bVendor.id : w.vendor.id, { grossMinor: 5_000n });
  delete bill.receiptId;
  return s.bills.createFromExpense({ organizationId: org, expenseId: w.waivedExpense.id, expectedVersion: w.waivedExpense.version, bill: bill as Omit<CreateBillInput, 'receiptId'> }, at(20), () => true, noAudit);
});
read('bills.getById', ({ s, org, w }) => s.bills.getById(org, w.bill.id));
read('bills.list', ({ s, org, w }) => s.bills.list(org, { vendorId: w.vendor.id }, PAGE));
read('bills.count', ({ s, org }) => s.bills.count(org, {}, 100));
read('bills.openBills', ({ s, org }) => s.bills.openBills(org));
write('bills.update', ({ s, org, w }) => s.bills.update(org, w.unpaidBill.id, w.unpaidBill.version, { title: 'Changed' }, at(20), []));
write('bills.softDelete', ({ s, org, w }) => s.bills.softDelete(org, w.unpaidBill.id, at(20), []));
read('bills.receipts', ({ s, org, w }) => s.bills.receipts(org, w.bill.id));
read('bills.receiptIdsOf', ({ s, org, w }) => s.bills.receiptIdsOf(org, [w.bill.id]));
write('bills.fileReceipt', ({ s, org, w }) => s.bills.fileReceipt(org, w.bill.id, org === w.B ? w.bReceipt.id : w.looseReceipt.id, 10), 'own receipt onto A’s bill');
write('bills.unfileReceipt', ({ s, org, w }) => s.bills.unfileReceipt(org, w.bill.id, w.billReceipt.id));
read('bills.allocationsOfBill', ({ s, org, w }) => s.bills.allocationsOfBill(org, w.bill.id));
write('bills.recordPayment', ({ s, org, user, w }) => s.bills.recordPayment({ organizationId: org, currency: 'ILS', amountMinor: 100n, paidOn: TODAY, method: 'CASH', reference: null, notes: null, allocations: [{ billId: w.unpaidBill.id, amountMinor: 100n }], vendorId: null, createdByUserId: user, requestId: null, clientRequestKey: null }, at(20), noAudit), 'on A’s bill', (w) => [w.unpaidBill.id]);
read('bills.findPaymentByClientRequestKey', ({ s, org }) => s.bills.findPaymentByClientRequestKey(org, 'shared-bill-key'));
read('bills.getPayment', ({ s, org, w }) => s.bills.getPayment(org, w.billPayment.payment.id));
read('bills.listPayments', ({ s, org }) => s.bills.listPayments(org, {}, PAGE));
write('bills.reversePayment', ({ s, org, w }) => s.bills.reversePayment(org, w.billPayment.payment.id, 'x', at(20), noAudit));

// Supplier credits
write('supplierCredits.create', ({ s, org, user, w }) => s.supplierCredits.create({ organizationId: org, vendorId: org === w.B ? w.bVendor.id : w.vendor.id, vendor: 'x', currency: 'ILS', amountMinor: 10n, issueDate: TODAY, reference: 'n', referencedNumber: null, netMinor: null, vatMinor: null, createdByUserId: user, receiptId: w.looseCreditNote.id, apply: null }, at(20), noAudit), 'from A’s receipt');
read('supplierCredits.getById', ({ s, org, w }) => s.supplierCredits.getById(org, w.supplierCredit.credit.id));
read('supplierCredits.findByReceipt', ({ s, org, w }) => s.supplierCredits.findByReceipt(org, w.creditNote.id));
read('supplierCredits.list', ({ s, org }) => s.supplierCredits.list(org, {}, PAGE));
write('supplierCredits.apply', ({ s, org, user, w }) => s.supplierCredits.apply(org, w.supplierCredit.credit.id, null, { kind: 'bill', id: w.unpaidBill.id }, 50n, user, at(20), noAudit));
write('supplierCredits.keep', ({ s, org, w }) => s.supplierCredits.keep(org, w.supplierCredit.credit.id, at(20), noAudit));
write('supplierCredits.reverseApplication', ({ s, org, user, w }) => s.supplierCredits.reverseApplication(org, w.supplierCredit.credit.id, w.supplierCredit.applications[0]!.id, user, at(20), noAudit));
read('supplierCredits.ofBill', ({ s, org, w }) => s.supplierCredits.ofBill(org, w.bill.id));
read('supplierCredits.ofExpense', ({ s, org, w }) => s.supplierCredits.ofExpense(org, w.bareExpense.id));
read('supplierCredits.leftForVendor', ({ s, org, w }) => s.supplierCredits.leftForVendor(org, w.vendor.id));
read('supplierCredits.candidates', ({ s, org, w }) => s.supplierCredits.candidates(org, { currency: 'ILS', vendorId: w.vendor.id, vendor: MARK, from: FROM, to: TO }));
read('supplierCredits.expenseCreditsBetween', ({ s, org }) => s.supplierCredits.expenseCreditsBetween(org, FROM, TO));

// Cheques
write('cheques.attach', ({ s, org, user, w }) => s.cheques.attach(org, { paymentId: w.bareCheque.id }, cheque({ number: '000999' }), user, at(20)), 'to A’s payment');
read('cheques.getById', ({ s, org, w }) => s.cheques.getById(org, w.chequeIn.id));
read('cheques.list', ({ s, org }) => s.cheques.list(org, {}, PAGE));
read('cheques.forPayments', ({ s, org, w }) => s.cheques.forPayments(org, [w.byCheque.id]));
read('cheques.forBillPayments', ({ s, org, w }) => s.cheques.forBillPayments(org, [w.billPayment.payment.id]));
read('cheques.forExpenses', ({ s, org, w }) => s.cheques.forExpenses(org, [w.chequeExpense.id]));
write('cheques.update', ({ s, org, w }) => s.cheques.update(org, w.chequeIn.id, w.chequeIn.version, { number: '111111' }, at(20)));
write('cheques.setState', ({ s, org, w }) => s.cheques.setState(org, w.chequeIn.id, w.chequeIn.version, ['IN_HAND'], 'CLEARED', TODAY, at(20)));
write('cheques.bounce', ({ s, org, user, w }) => s.cheques.bounce(org, w.chequeIn.id, w.chequeIn.version, TODAY, at(20), { customerId: w.customer.id, projectId: null, postingDate: TODAY, dueDate: TODAY, postedAt: at(20), createdByUserId: user, requestId: null }));
write('cheques.setFeeExpense', ({ s, org, w }) => s.cheques.setFeeExpense(org, w.bounced.id, w.bareExpense.id));
write('cheques.undoBounce', ({ s, org, w }) => s.cheques.undoBounce(org, w.bounced.id, w.bounced.version, TODAY, at(20)));
write('cheques.markReturned', ({ s, org, w }) => s.cheques.markReturned(org, w.chequeOut.id, w.chequeOut.version, TODAY, at(20), 'x'));
read('cheques.toDepositByDay', ({ s, org }) => s.cheques.toDepositByDay(org, '2027-01-01', '2027-01-31'));
read('chequeIntakes.getById', ({ s, org, w }) => s.chequeIntakes.getById(org, w.chequeIntake.id));
read('chequeIntakes.listPending', ({ s, org }) => s.chequeIntakes.listPending(org, {}, 50));
write('chequeIntakes.resolve', ({ s, org, w }) => s.chequeIntakes.resolve(org, w.chequeIntake.id, w.chequeIntake.version, { status: 'DISMISSED' }, at(20)));

// Budgets
write('budgets.setFiscalStart', ({ s, org }) => s.budgets.setFiscalStart(org, 4, at(20)));
read('budgets.list', ({ s, org }) => s.budgets.list(org));
read('budgets.getById', ({ s, org, w }) => s.budgets.getById(org, w.budget.id));
write('budgets.create', ({ s, org, user, w }) => s.budgets.create({ organizationId: org, fiscalYear: 2028, startMonth: 1, preparedByUserId: user, lines: [budgetLine({ categoryId: w.category.id, amounts: { '2028-01': 1n } })], actor: office(user), cap: null }, at(20)), 'with A’s category');
write('budgets.setStatus', ({ s, org, user, w }) => s.budgets.setStatus(org, w.budget.id, w.budget.version, 'APPROVED', user, at(20)));
write('budgets.deleteDraft', ({ s, org, w }) => s.budgets.deleteDraft(org, w.budget.id));
read('budgets.linesOf', ({ s, org, w }) => s.budgets.linesOf({ ...w.budget, organizationId: org }));
read('budgets.getLine', ({ s, org, w }) => s.budgets.getLine(org, w.lines[0]!.id));
write('budgets.addLines', ({ s, org, user, w }) => s.budgets.addLines({ organizationId: org, budgetId: w.budget.id, lines: [budgetLine({ currency: 'EUR' })], actor: office(user), cap: null }, at(20)));
write('budgets.updateLine', ({ s, org, user, w }) => s.budgets.updateLine(org, w.lines[0]!.id, 2, { name: 'Changed' }, office(user), at(20)));
write('budgets.removeLines', ({ s, org, user, w }) => s.budgets.removeLines(org, [w.lines[0]!.id], null, office(user), at(20)));
write('budgets.restoreLines', ({ s, org, w }) => s.budgets.restoreLines(org, [w.lines[1]!.id], null, at(20)));
read('budgets.changesOf', ({ s, org, w }) => s.budgets.changesOf(org, w.lines[0]!.id));

// Regular items
read('regularItems.list', ({ s, org }) => s.regularItems.list(org));
read('regularItems.getById', ({ s, org, w }) => s.regularItems.getById(org, w.regularItem.id));
read('regularItems.dismissed', ({ s, org }) => s.regularItems.dismissed(org));
read('regularItems.months', ({ s, org }) => s.regularItems.months(org));
write('regularItems.claimMonth', ({ s, org, w }) => s.regularItems.claimMonth(org, w.regularItem.id, '2027-01', 'RECEIVED', at(20)), 'on A’s item');
write('regularItems.settleMonth', ({ s, org, w }) => s.regularItems.settleMonth(org, w.regularMonth.id, { paymentId: null, withdrawalId: null, madeMoney: true }));
write('regularItems.removeMonth', ({ s, org, w }) => s.regularItems.removeMonth(org, w.regularMonth.id));
write('attachments.createOwnEntryFile', ({ s, org, w }) => s.attachments.createOwnEntryFile({ organizationId: org, kind: 'OTHER', filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 1, customerId: null, projectId: null, paymentId: w.captured.id, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, at(20)), 'on A’s payment');
write('attachments.completeOwnEntryFile', ({ s, org, w }) => s.attachments.completeOwnEntryFile(org, w.attachment.id, at(20)));
write('payments.describe', ({ s, org, w }) => s.payments.describe(org, w.captured.id, { moneyKind: 'GIFT' }, at(20)));
write('regularItems.create', ({ s, org }) => s.regularItems.create(org, { kind: 'COST', name: 'New', currency: 'ILS', amountMinor: 1n, upToMinor: null, intervalMonths: 1, startMonth: '2026-12', endMonth: null, categoryId: null, vendorId: null, customerId: null, suggestionKey: null }, at(20)));
write('regularItems.update', ({ s, org, w }) => s.regularItems.update(org, w.regularItem.id, w.regularItem.version, { name: 'Changed' }, at(20)));
write('regularItems.remove', ({ s, org, w }) => s.regularItems.remove(org, w.regularItem.id, w.regularItem.version, at(20)));
write('regularItems.setDismissed', ({ s, org }) => s.regularItems.setDismissed(org, 'yearly:car', false, at(20)));

// Savings goals
read('savingsGoals.list', ({ s, org }) => s.savingsGoals.list(org));
read('savingsGoals.getById', ({ s, org, w }) => s.savingsGoals.getById(org, w.goal.id));
read('savingsGoals.entriesOf', ({ s, org }) => s.savingsGoals.entriesOf(org));
write('savingsGoals.create', ({ s, org }) => s.savingsGoals.create(org, { name: 'New', kind: 'CAR', currency: 'ILS', targetMinor: 1n, openingMinor: 0n, targetDate: null, monthlyMinor: null, planFrom: '2026-12' }, at(20)));
write('savingsGoals.update', ({ s, org, w }) => s.savingsGoals.update(org, w.goal.id, w.goal.version, { name: 'Changed' }, at(20)));
write('savingsGoals.remove', ({ s, org, w }) => s.savingsGoals.remove(org, w.goal.id, w.goal.version));
write('savingsGoals.addEntry', ({ s, org, w }) => s.savingsGoals.addEntry(org, w.goal.id, { kind: 'ADD', amountMinor: 1n, occurredOn: TODAY, original: null }, at(20)));
write('savingsGoals.removeEntry', ({ s, org, w }) => s.savingsGoals.removeEntry(org, w.goal.id, w.goalEntry.id));
write('savingsGoals.buy', ({ s, org, w }) => s.savingsGoals.buy(org, w.goal.id, w.goal.version, { expenseId: w.bareExpense.id, rate: null }, at(20)));
write('savingsGoals.unbuy', ({ s, org, w }) => s.savingsGoals.unbuy(org, w.boughtGoal.id, w.boughtGoal.version, at(20)));

// Pay yourself, by the business and by the person
read('ownWithdrawals.listByBusiness', ({ s, org }) => s.ownWithdrawals.listByBusiness(org, {}));
read('ownWithdrawals.listByPerson', ({ s, user }) => s.ownWithdrawals.listByPerson(user, {}));
read('ownWithdrawals.getById', ({ s, org, w }) => s.ownWithdrawals.getById({ organizationId: org }, w.withdrawal.id));
write('ownWithdrawals.create', ({ s, org, user }) => s.ownWithdrawals.create({ organizationId: org, personUserId: user, amountMinor: 1n, currency: 'ILS', occurredOn: TODAY, note: null, noteFrom: null }, at(20)));
write('ownWithdrawals.update', ({ s, org, w }) => s.ownWithdrawals.update({ organizationId: org }, w.withdrawal.id, w.withdrawal.version, { amountMinor: 2n }, at(20)));
write('ownWithdrawals.update', ({ s, user, w }) => s.ownWithdrawals.update({ personUserId: user }, w.withdrawal.id, w.withdrawal.version, { amountMinor: 3n }, at(20)), 'from You');
write('ownWithdrawals.remove', ({ s, org, w }) => s.ownWithdrawals.remove({ organizationId: org }, w.withdrawal.id, w.withdrawal.version));
write('ownWithdrawals.remove', ({ s, user, w }) => s.ownWithdrawals.remove({ personUserId: user }, w.withdrawal.id, w.withdrawal.version), 'from You');

// Bank statements
const entries = (w: World): StatementConfirmEntry[] => [{ kind: 'link', rowKeySha256: 'c'.repeat(64), expenseId: w.bareExpense.id }];
write('bankStatementReads.create', ({ s, org, user, w }) => {
  const id = randomUUID();
  return s.bankStatementReads.create({ id, organizationId: org, uploadedByUserId: user, storageKey: `k/${id}`, fileSha256: 'd'.repeat(64), mimeType: 'application/pdf', sizeBytes: 1, expiresAt: at(9_999), at: at(20), paymentAccountId: w.account.id });
}, 'on A’s card');
read('bankStatementReads.get', ({ s, org, w }) => s.bankStatementReads.get(org, w.readId));
read('bankStatementReads.listFor', ({ s, org }) => s.bankStatementReads.listFor(org, 50));
read('bankStatementReads.scheduleReads', ({ s, org }) => s.bankStatementReads.scheduleReads(org));
write('bankStatementReads.saveChoices', async ({ s, org, user, w }) => s.bankStatementReads.saveChoices(org, w.readId, (await s.bankStatementReads.get(w.A, w.readId))!.version, [{ rowKey: 'r1', value: { choice: 'EXPENSE', categoryId: null, customerId: null, link: null, description: 'x', occurredOn: null, sign: null } }], user, at(20)));
read('bankStatementReads.confirmPayments', ({ s, org, w }) => s.bankStatementReads.confirmPayments([org], w.statementConfirm.id));
read('bankStatementReads.confirmedRows', ({ s, org }) => s.bankStatementReads.confirmedRows(org, { from: '2026-01-01', to: '2027-12-31' }, randomUUID()));
read('bankStatementReads.priorRowKeys', ({ s, org }) => s.bankStatementReads.priorRowKeys(org, [ROW_KEY]));
read('bankStatementReads.rowEntries', ({ s, org }) => s.bankStatementReads.rowEntries(org, [ROW_KEY]));
write('bankStatementReads.recordRowKeys', ({ s, org }) => s.bankStatementReads.recordRowKeys(org, [{ rowKeySha256: 'd'.repeat(64), statementMonth: '2026-11', entryKind: 'skip', entryId: null }], at(20)));
read('bankStatementReads.accountTails', ({ s, org }) => s.bankStatementReads.accountTails(org, randomUUID()));
write('bankStatementReads.setPaymentAccount', ({ s, org, w }) => s.bankStatementReads.setPaymentAccount(org, w.readId, null, at(20)));
write('bankStatementReads.confirm', async ({ s, org, user, w }) => s.bankStatementReads.confirm({ organizationId: org, readId: w.readId, expectedVersion: (await s.bankStatementReads.get(w.A, w.readId))!.version, confirmId: randomUUID(), statementMonth: '2026-11', requestKey: null, userId: user, at: at(20), entries: entries(w), counts: { addedExpense: 0, addedIncome: 0, linked: 1, skipped: 0, duplicates: 0 }, audit: noAudit }));
write('bankStatementReads.confirm', async ({ s, org, user, w }) => {
  const id = randomUUID();
  const made = await s.bankStatementReads.create({ id, organizationId: org, uploadedByUserId: user, storageKey: `k/${id}`, fileSha256: id.replaceAll('-', '').padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 1, expiresAt: at(9_999), at: at(20) });
  if (made.kind !== 'created') throw new Error(made.kind);
  await s.bankStatementReads.finish(id, made.record.version, { status: 'DONE', result: { ...statement, accountTail: '0000' }, pagesDone: 1, pagesTotal: 1 }, at(21));
  const version = (await s.bankStatementReads.get(org, id))!.version;
  return s.bankStatementReads.confirm({ organizationId: org, readId: id, expectedVersion: version, confirmId: randomUUID(), statementMonth: '2026-11', requestKey: null, userId: user, at: at(22), entries: entries(w), counts: { addedExpense: 0, addedIncome: 0, linked: 1, skipped: 0, duplicates: 0 }, audit: noAudit });
}, 'own statement linked to A’s expense', (w) => [w.bareExpense.id]);
write('bankStatementReads.confirm', async ({ s, org, user, w }) => {
  const id = randomUUID();
  const made = await s.bankStatementReads.create({ id, organizationId: org, uploadedByUserId: user, storageKey: `k/${id}`, fileSha256: id.replaceAll('-', '').padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 1, expiresAt: at(9_999), at: at(20) });
  if (made.kind !== 'created') throw new Error(made.kind);
  await s.bankStatementReads.finish(id, made.record.version, { status: 'DONE', result: { ...statement, accountTail: '0000' }, pagesDone: 1, pagesTotal: 1 }, at(21));
  const version = (await s.bankStatementReads.get(org, id))!.version;
  const link: StatementConfirmEntry = { kind: 'linkPayment', rowKeySha256: 'e'.repeat(64), paymentId: w.unallocated.id, receivedMinor: w.unallocated.amountMinor, currency: w.unallocated.currency };
  return s.bankStatementReads.confirm({ organizationId: org, readId: id, expectedVersion: version, confirmId: randomUUID(), statementMonth: '2026-11', requestKey: null, userId: user, at: at(22), entries: [link], counts: { addedExpense: 0, addedIncome: 0, linked: 1, skipped: 0, duplicates: 0 }, audit: noAudit });
}, 'own statement linked to A’s payment', (w) => [w.unallocated.id]);
write('bankStatementReads.remove', ({ s, org, w }) => s.bankStatementReads.remove(org, w.readId));

// Issued documents
// A has invoicing details, so it holds nothing (MUT-2791): B, which has none until the putIssuer probe below, is where the write works.
writeOwn('issuing.holdContacts', ({ s, org }) => s.issuing.holdContacts(org, { phone: '050-0000000' }, at(20)));
writeOwn('issuing.holdLetterhead', ({ s, org }) => s.issuing.holdLetterhead(org, { documentStyle: 'MINIMAL', signerName: 'Changed' }));
write('issuing.putIssuer', ({ s, org, w }) => s.issuing.putIssuer(org, { ...issuerDetails, legalName: 'Changed' }, org === w.B ? null : 1, at(20)));
read('issuing.getIssuer', ({ s, org }) => s.issuing.getIssuer(org));
read('issuing.getHeldContacts', ({ s, org }) => s.issuing.getHeldContacts(org));
read('issuing.getHeldLetterhead', ({ s, org }) => s.issuing.getHeldLetterhead(org));
read('issuing.rulesFactsOf', ({ s, org }) => s.issuing.rulesFactsOf([org]));
read('issuing.getSetup', ({ s, org }) => s.issuing.getSetup(org));
read('issuing.counters', ({ s, org }) => s.issuing.counters(org));
write('issuing.markSetup', ({ s, org }) => s.issuing.markSetup(org, 'defaultsSavedAt', at(20)));
write('issuing.setStartingNumber', ({ s, org }) => s.issuing.setStartingNumber(org, 'CREDIT_NOTE', 50));
write('issuing.issue', ({ s, make, w }) => s.issuing.issue(make.document(w.customer.id), at(20)), 'to A’s customer');
write('issuing.issue', ({ s, make, w }) => s.issuing.issue(make.document(w.customer.id, { fromEntry: { kind: 'receivable', id: w.invoiceable.id } }), at(20)), 'for A’s receivable');
write('issuing.issue', ({ s, make, w }) => s.issuing.issue(make.document(w.customer.id, { docType: 'CREDIT_NOTE', originalId: w.invoice.id }), at(20)), 'crediting A’s invoice');
read('issuing.getById', ({ s, org, w }) => s.issuing.getById(org, w.invoice.id));
read('issuing.list', ({ s, org }) => s.issuing.list(org, {}, PAGE));
read('issuing.inRange', ({ s, org }) => s.issuing.inRange(org, FROM, TO));
read('issuing.inRangePage', ({ s, org }) => s.issuing.inRangePage(org, { from: FROM, to: TO, docType: 'TAX_INVOICE', by: 'number', after: null, limit: 50 }));
read('issuing.countInRange', ({ s, org }) => s.issuing.countInRange(org, FROM, TO, at(9_999)));
read('issuing.clearances', ({ s, org, w }) => s.issuing.clearances(org, w.invoice.id));
read('issuing.lastOrderRef', ({ s, org, w }) => s.issuing.lastOrderRef(org, w.customer.id));
read('issuing.dueHistory', ({ s, org, w }) => s.issuing.dueHistory(org, w.customer.id, 50));
read('issuing.openingTypeHistory', ({ s, org, w }) => s.issuing.openingTypeHistory(org, w.customer.id, 50));
read('issuing.invoiceDocumentOn', ({ s, org, w }) => s.issuing.invoiceDocumentOn(org, w.invoice.receivableId!));
read('issuing.moneyDocumentOn', ({ s, org, w }) => s.issuing.moneyDocumentOn(org, w.receiptDoc.paymentId!));
read('issuing.documentedReceivables', ({ s, org, w }) => s.issuing.documentedReceivables(org, [w.invoice.receivableId!]));
read('issuing.linkedDocuments', ({ s, org, w }) => s.issuing.linkedDocuments(org, { receivableIds: [w.invoice.receivableId!], paymentIds: [w.receiptDoc.paymentId!], documentIds: [w.invoice.id] }));
write('issuing.recordCopy', ({ s, org, user, w }) => s.issuing.recordCopy(org, w.invoice.id, { producedByUserId: user, channel: 'DOWNLOAD' }, at(20)));
read('issuing.copiesOf', ({ s, org, w }) => s.issuing.copiesOf(org, [w.invoice.id]));
read('issuing.originalsOf', ({ s, org, w }) => s.issuing.originalsOf(org, [w.receiptDoc.id, w.invoice.id]));
write('issuing.markOriginalsUndelivered', ({ s, org, w }) => s.issuing.markOriginalsUndelivered(org, [w.receiptDoc.id], at(20)));
read('issuing.copyMarkOf', ({ s, org, w }) => s.issuing.copyMarkOf(org, w.invoice.id, 0));
read('issuing.allocationCandidates', ({ s, org, w }) => s.issuing.allocationCandidates(org, { docTypes: ['TAX_INVOICE', 'TAX_INVOICE_RECEIPT', 'RECEIPT'], minNetMinor: 0n, ids: [w.receiptDoc.id] }));
write('issuing.recordClearance', ({ s, org, w }) => s.issuing.recordClearance(org, w.receiptDoc.id, { jurisdiction: 'IL', kind: 'IL_ALLOCATION', reference: '123456789', source: 'MANUAL' }, at(20)));
read('issuing.clearanceReferences', ({ s, org, w }) => s.issuing.clearanceReferences(org, [w.invoice.id, w.receiptDoc.id], 'IL_ALLOCATION'));
write('issuing.keepOriginalPdf', ({ s, org, w }) => s.issuing.keepOriginalPdf(org, w.invoice.id, { bytes: new Uint8Array([1]), sha256: '1'.repeat(64), copyIndex: 1 }, at(20)));
read('issuing.gaps', ({ s, org }) => s.issuing.gaps(org));
write('issuing.attachExternal', ({ s, org, user, w }) => {
  const attachmentId = randomUUID();
  return s.issuing.attachExternal({ organizationId: org, entryKind: 'OWED', entryId: w.owed.id, attachmentId, number: '3381', documentDate: TODAY, createdByUserId: user, createdAt: at(20) }, { filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 1, storageKey: `k/${attachmentId}`, customerId: null, paymentId: null, requestId: null });
}, 'to A’s receivable');
read('issuing.liveExternal', ({ s, org, w }) => s.issuing.liveExternal(org, 'OWED', [w.partPaid.id]));
read('issuing.listExternalBetween', ({ s, org }) => s.issuing.listExternalBetween(org, FROM, TO, 50));
read('issuing.getExternal', ({ s, org, w }) => s.issuing.getExternal(org, w.external.id));
write('issuing.removeExternal', ({ s, org, w }) => s.issuing.removeExternal(org, w.external.id, at(20)));
read('issuing.dueInputs', ({ s, org }) => s.issuing.dueInputs(org));
read('issuing.incomeContext', ({ s, org, w }) => s.issuing.incomeContext(org, [w.allocated.id]));
write('issuing.setNotForInvoice', ({ s, org, w }) => s.issuing.setNotForInvoice(org, [{ kind: 'receivable', id: w.owed.id }], true, at(20)), undefined, (w) => [w.owed.id]);
write('issuing.cancelPaymentRequest', ({ s, org, user, w }) => s.issuing.cancelPaymentRequest(org, w.paymentRequest.id, { reason: null, requestKey: 'k', userId: user }, at(20)));
write('issuing.putPaymentOnInvoice', ({ s, org, w }) => s.issuing.putPaymentOnInvoice(org, { documentId: w.putInvoice.id, receivableId: w.putInvoice.receivableId!, paymentId: w.receipted.id, expectedVersion: w.receipted.version }, at(20)));
write('issuing.takePaymentOffInvoice', ({ s, org, w }) => s.issuing.takePaymentOffInvoice(org, { documentId: w.putInvoice.id, receivableId: w.putInvoice.receivableId!, paymentId: w.putOn.id }, at(20)));
read('issuing.noteMarksOf', ({ s, org, w }) => s.issuing.noteMarksOf(org, [w.note.id]));
write('issuing.setNoteNotForInvoice', ({ s, org, user, w }) => s.issuing.setNoteNotForInvoice(org, w.note.id, false, user, at(20)));
read('issuing.paymentRequestFacts', ({ s, org, w }) => s.issuing.paymentRequestFacts(org, [w.paymentRequest.id]));
read('issuing.quoteRows', ({ s, org, w }) => s.issuing.quoteRows(org, [w.quote.id]));
read('issuing.quoteRoundsOf', ({ s, org, w }) => s.issuing.quoteRoundsOf(org, [w.quote.id]));
read('issuing.quotePlace', ({ s, org }) => s.issuing.quotePlace(org, { today: TODAY }, PAGE));
read('issuing.quotePlaceCounts', ({ s, org }) => s.issuing.quotePlaceCounts(org, { today: TODAY }));
read('issuing.counts', ({ s, org }) => s.issuing.counts(org, {}, { today: TODAY, withNotSent: true }));
read('issuing.months', ({ s, org }) => s.issuing.months(org, {}, { today: TODAY, notSent: false }));
read('issuing.documentEvents', async ({ s, org, w }) => ({ events: await s.issuing.documentEvents(org, w.invoice.id), own: await s.issuing.getById(org, w.invoice.id) }));

// General ledger
read('generalLedger.read', ({ s, org }) => s.generalLedger.read(org));
read('generalLedger.listEntries', ({ s, org }) => s.generalLedger.listEntries(org, {}, PAGE));
read('generalLedger.getEntry', ({ s, org, w }) => s.generalLedger.getEntry(org, w.entry.id));
read('generalLedger.reportLines', ({ s, org }) => s.generalLedger.reportLines(org, { to: TO }));
write('generalLedger.change', ({ s, org }) => addAccount(s, org, { code: '5315', nameAr: 'ماء', nameEn: 'Water', nameHe: 'מים', type: 'EXPENSE' }), 'a new account');
write('generalLedger.change', ({ s, org, w }) => updateAccount(s, org, w.glSpare.id, w.glSpare.version, { nameEn: 'Changed' }), 'A’s account');
write('generalLedger.change', ({ s, org, w }) => deleteAccount(s, org, w.glSpare.id, w.glSpare.version), 'deleting A’s account');
write('generalLedger.change', ({ s, org, w }) => putMapping(s, org, { kind: 'PAYMENT_METHOD', key: 'CASH', accountId: w.glSpare.id, expectedVersion: null }), 'mapping to A’s account');
write('generalLedger.manual', ({ s, org, user, w }) => s.generalLedger.manual(org, (tx) => postManualEntry(tx, org, { entryDate: TODAY, lines: [{ accountId: w.glAccounts[0]!.id, currency: 'ILS', debit: '1.00' }, { accountId: w.glAccounts[1]!.id, currency: 'ILS', credit: '1.00' }] }, { actorType: 'USER', actorId: user }, at(20))), 'an entry on A’s accounts');
write('generalLedger.manual', ({ s, org, user, w }) => s.generalLedger.manual(org, (tx) => reverseManualEntry(tx, org, w.entry.id, undefined, { actorType: 'USER', actorId: user }, at(20))), 'reversing A’s entry');

// Books check
const bounds = { expensesFrom: FROM, conversionsFrom: FROM, receiptsCreatedSince: at(-9_999) };
read('booksCheck.snapshot', ({ s, org }) => s.booksCheck.snapshot(org, bounds));
read('booksCheck.siblingRows', ({ s, org }) => s.booksCheck.siblingRows([org], { hashes: ['a'.repeat(64)], amounts: [5_000n], bounds }));
read('booksCheck.dismissals', ({ s, org }) => s.booksCheck.dismissals(org));
read('booksCheck.latest', ({ s, org }) => s.booksCheck.latest(org));
read('booksCheck.newestRun', ({ s, org }) => s.booksCheck.newestRun(org));
read('booksCheck.openFindingsForReceipts', ({ s, org, w }) => s.booksCheck.openFindingsForReceipts(org, [w.looseReceipt.id]));
read('booksCheck.findingsOfRun', ({ s, org, w }) => s.booksCheck.findingsOfRun(org, w.run.id));
read('booksCheck.runForBatch', ({ s, org, w }) => s.booksCheck.runForBatch(org, w.batchId));
read('booksCheck.batchReceipts', ({ s, org, w }) => s.booksCheck.batchReceipts(org, w.batchId));
read('booksCheck.getFinding', ({ s, org, w }) => s.booksCheck.getFinding(org, w.finding.id));
read('booksCheck.versionsOf', ({ s, org, w }) => s.booksCheck.versionsOf(org, [w.looseReceipt.id], [w.expense.id]));
write('booksCheck.dismiss', ({ s, org, user }) => s.booksCheck.dismiss(org, 'receipt:other', '9'.repeat(64), user, at(20)));
write('booksCheck.undismiss', ({ s, org }) => s.booksCheck.undismiss(org, 'receipt:other'));
read('booksCheck.subjects', ({ s, org, w }) => s.booksCheck.subjects(org, [w.looseReceipt.id], [w.expense.id]));
write('booksCheck.deleteReceipt', ({ s, org, w }) => s.booksCheck.deleteReceipt(org, w.pendingOnExpense.id, w.pendingOnExpense.version, at(20), at(30)));
write('booksCheck.unfileReceipt', ({ s, org, w }) => s.booksCheck.unfileReceipt(org, w.filedReceipt.id, w.expense.id, w.filedReceipt.version));
write('booksCheck.deleteExpense', ({ s, org, w }) => s.booksCheck.deleteExpense(org, w.waivedExpense.id, w.waivedExpense.version, at(20)));

// Feeds, exports and reads that span the tables above
read('entries.list', ({ s, org }) => s.entries.list([org], PAGE));
read('entries.loggedDays', ({ s, org }) => s.entries.loggedDays(org, at(-9_999), 'Asia/Jerusalem'));
read('entries.settledOwedIds', ({ s, org, w }) => s.entries.settledOwedIds([org], [w.allocated.id]));
read('recordsExport.profilePage', ({ s, org }) => s.recordsExport.profilePage(org, 'custs', null, 50));
read('recordsExport.findExportableReceipt', ({ s, org, w }) => s.recordsExport.findExportableReceipt(org, w.looseReceipt.id));
read('periodPack.estimate', ({ s, org }) => s.periodPack.estimate(org, { occurredBefore: TO }, at(9_999)));
read('periodPack.names', ({ s, org, w }) => s.periodPack.names(org, { customers: new Set([w.customer.id]), projects: new Set([w.project.id]), vendors: new Set([w.vendor.id]), users: new Set() }));
read('audit.listByOrganization', ({ s, org }) => s.audit.listByOrganization(org, 50));
read('audit.list', ({ s, org }) => s.audit.list(org, {}, PAGE));
// Only A has a row of this type, so B's answer must be no.
read('audit.changedSince', ({ s, org }) => s.audit.changedSince(org, ['isolation_mark'], new Date(0)));

// Own record, A's reference: the row is B's, what it points at is A's. Each reads its record's version first, since an earlier probe may have moved it.
const own = <T>(c: Call, b: T, a: T): T => (c.org === c.w.B ? b : a);
const ownExpense = async (c: Call) => (await c.s.expenses.getById(c.org, own(c, c.w.bExpense, c.w.waivedExpense).id))!;
const ownPayment = async (c: Call, a: { id: string }) => (await c.s.payments.getById(c.org, own(c, c.w.bPayment, a).id))!;

// MUT-2819: a resolution names a finding, expenses and receipts. But for the first probe the finding is the caller's own, so that the record's own check is what refuses.
const resolve = (c: Call, over: Partial<BooksCheckResolutionInput>) =>
  c.s.booksCheck.commit({ organizationId: c.org, userId: c.user, at: at(20), finding: { id: own(c, c.w.bFinding, c.w.finding).id, from: 'OPEN' }, expenses: [], receipts: [], purgeAfter: at(9_999), maxReceipts: 10, ...over });
const expenseOfA = async (c: Call) => (await c.s.expenses.getById(c.w.A, c.w.bareExpense.id))!;
const receiptOfA = async (c: Call) => (await c.s.expenseReceipts.getById(c.w.A, c.w.looseReceipt.id))!;
write('booksCheck.commit', (c) => resolve(c, { finding: { id: c.w.finding.id, from: 'OPEN' } }), 'A’s finding');
write('booksCheck.commit', async (c) => resolve(c, { expenses: [{ id: c.w.bareExpense.id, version: (await expenseOfA(c)).version, patch: { notes: 'Changed' } }] }), 'A’s expense');
write('booksCheck.commit', async (c) => resolve(c, { receipts: [{ id: c.w.looseReceipt.id, version: (await receiptOfA(c)).version, remove: true }] }), 'A’s receipt');
write('booksCheck.commit', async (c) => {
  const r = (await c.s.expenseReceipts.getById(c.org, own(c, c.w.bReceipt, c.w.looseReceipt).id))!;
  return resolve(c, { receipts: [{ id: r.id, version: r.version, expenseId: c.w.bareExpense.id }] });
}, 'own receipt onto A’s expense');
write('expenses.update', async (c) => {
  const e = await ownExpense(c);
  return c.s.expenses.update(c.org, e.id, e.version, { customerId: c.w.customer.id, projectId: c.w.project.id, categoryId: c.w.category.id, vendorId: c.w.vendor.id }, at(20));
}, 'own expense to A’s customer, project, category and vendor');
write('expenses.setPaidWith', async (c) => {
  const e = await ownExpense(c);
  return c.s.expenses.setPaidWith(c.org, e.id, e.version, 'CARD', at(20), undefined, c.w.account.id);
}, 'own expense with A’s card');
write('payments.linkCustomer', async (c) => {
  const p = await ownPayment(c, c.w.anonymous);
  return c.s.payments.linkCustomer(c.org, p.id, p.version, c.w.customer.id, at(20));
}, 'own payment to A’s customer');
write('payments.setPaymentAccount', async (c) => {
  const p = await ownPayment(c, c.w.captured);
  return c.s.payments.setPaymentAccount(c.org, p.id, c.user, p.version, c.w.account.id, at(20), true);
}, 'own payment with A’s card');
write('projects.setEntries', async (c) => c.s.projects.setEntries(c.org, c.w.emptyProject.id, { expenseIds: [(await ownExpense(c)).id], receivableIds: [], paymentIds: [] }, null, at(20)), 'own expense into A’s project');
write('projects.setEntries', (c) => c.s.projects.setEntries(c.org, own(c, c.w.bProject, c.w.emptyProject).id, { expenseIds: [c.w.bareExpense.id], receivableIds: [c.w.partPaid.id], paymentIds: [c.w.captured.id] }, null, at(20)), 'A’s entries into own project');
write('bills.update', async (c) => {
  const b = (await c.s.bills.getById(c.org, own(c, c.w.bBill, c.w.unpaidBill).id))!;
  return c.s.bills.update(c.org, b.id, b.version, { vendorId: c.w.unusedVendor.id, categoryId: c.w.category.id }, at(20), []);
}, 'own bill to A’s vendor and category');
write('expenseReceipts.setDraft', async (c) => {
  const r = (await c.s.expenseReceipts.getById(c.org, own(c, c.w.bReceipt, c.w.looseReceipt).id))!;
  return c.s.expenseReceipts.setDraft(c.org, r.id, r.version, { categoryId: c.w.category.id, customerId: c.w.customer.id });
}, 'own receipt with A’s category and customer');
write('vendors.touch', (c) => c.s.vendors.touch(c.org, own(c, c.w.bVendor, c.w.vendor).id, { categoryId: c.w.category.id }, at(20)), 'own vendor with A’s category');
