import type { CreateExpenseReceiptInput } from '../ports.js';
import type { PaymentRecord } from '../ports.js';
import { randomUUID } from 'node:crypto';
import type { StatementReading } from '../../bank-statements/types.js';
import { ENGINE_VERSION, type Finding, type RunCounts } from '../../books-check/types.js';
import { addAccount, openBooks } from '../../general-ledger/service.js';
import { postManualEntry } from '../../general-ledger/manual.js';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import { seedPapers } from './tenant-isolation-papers.js';
import { MARK, PAGE, TODAY, at, noAudit } from './tenant-isolation-values.js';
import type { CreateBillInput, CreateExpenseInput, CreateInstallmentInput, CreatePaymentInput, IssueDocumentInput, IssuerDetailsInput, LedgerStore, NewBudgetLine, NewCheque, NewSavedItem } from '../ports.js';

/** MUT-2161: the records the tenant isolation walk attacks. Organization A owns them all; B is another tenant with a few of its own. */

export const TAIL = '4321';
export const ROW_KEY = 'b'.repeat(64);
export const TAX_ID = '514321098';
const unique = () => randomUUID().slice(0, 12);

export const issuerDetails: IssuerDetailsInput = {
  legalName: `${MARK} Ltd.`, vatId: '123456789', vatIdScheme: 'IL_TAX_ID', country: 'IL', dealerType: 'COMPANY', address: null, city: 'Nazareth', phone: null, email: null, website: null, pricesIncludeVat: false,
  ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, defaultDocumentsPreference: 'ON_PAYMENT', offerSendAfterIssue: false,
  accent: null, signLine: false, signerName: null,
};
export const savedItem: NewSavedItem = { names: { en: `${MARK} hour` }, nameKeys: [`${MARK} hour`.toLowerCase()], searchText: `${MARK} hour`.toLowerCase(), kind: 'SERVICE', unitPriceMinor: 10_000n, currency: 'ILS', pricesIncludeVat: false, vatExempt: false, unit: null };
export const cheque = (over: Partial<NewCheque> = {}): NewCheque => ({
  number: '000123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2027-01-15', drawerName: MARK, payeeName: null, imageFileId: null, readId: null, handedOn: TODAY, recordedOn: TODAY, bundleId: null, ...over,
});
export const budgetLine = (over: Partial<NewBudgetLine> = {}): NewBudgetLine => ({
  direction: 'OUT', name: MARK, currency: 'ILS', amounts: { '2027-03': 1_000n }, categoryId: null, customerId: null, projectId: null, transferProfileId: null, source: 'TYPED', ...over,
});
export const installment = (position: number, amount: bigint): CreateInstallmentInput => ({
  position, label: `${MARK} ${position}`, amountMinor: amount, netMinor: amount, vatMinor: 0n, grossMinor: amount, vatTreatment: 'OUT_OF_SCOPE', rateBasisPoints: 0, triggerType: 'DATE', triggerDate: '2026-12-01', paymentTerms: null, dueDateOverride: null,
});

/** Input builders for one organization and one person. */
export function inputs(organizationId: string, userId: string, label = MARK) {
  const expense = (over: Partial<CreateExpenseInput> = {}): CreateExpenseInput => ({
    organizationId, occurredOn: '2026-12-05', amountMinor: 5_000n, currency: 'ILS', title: label, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: userId,
    vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, ...over,
  });
  const payment = (over: Partial<CreatePaymentInput> = {}): CreatePaymentInput => ({
    organizationId, customerId: null, projectId: null, currency: 'ILS', amountMinor: 1_000n, receivedOn: '2026-12-06', method: 'BANK', reference: null, receiptNumber: null, notes: label, replacesPaymentId: null, requestId: null,
    createdByUserId: userId, origin: 'CAPTURE', captureSource: null, allocations: [], ...over,
  });
  const owed = (customerId: string, over: { projectId?: string | null; grossMinor?: bigint } = {}) => ({
    organizationId, customerId, projectId: over.projectId ?? null, currency: 'ILS', netMinor: over.grossMinor ?? 10_000n, vatMinor: 0n, grossMinor: over.grossMinor ?? 10_000n, vatTreatment: 'OUT_OF_SCOPE' as const, vatRateBasisPoints: 0,
    title: label, dueDate: '2026-12-01', postingDate: '2026-11-20', postedAt: at(0), createdByUserId: userId, requestId: null,
  });
  const bill = (vendorId: string, over: Partial<CreateBillInput> = {}): CreateBillInput => ({
    organizationId, vendorId, vendor: label, currency: 'ILS', grossMinor: 20_000n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, issueDate: '2026-12-01', dueDate: '2026-12-08', title: label, reference: null,
    notes: null, categoryId: null, createdByUserId: userId, receiptId: null, ...over,
  });
  const receipt = (expenseId: string | null = null, uploadBatchId: string | null = null) => ({
    organizationId, expenseId, filename: `${label}.pdf`, mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-12-05', uploadedByUserId: userId, requestId: null, uploadBatchId,
  });
  const attachment = (over: { customerId?: string | null; projectId?: string | null; paymentId?: string | null } = {}) => ({
    organizationId, kind: 'OTHER' as const, filename: `${label}.pdf`, mimeType: 'application/pdf', sizeBytes: 10, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null, ...over,
  });
  const document = (customerId: string | null, over: Partial<IssueDocumentInput> = {}): IssueDocumentInput => {
    const docType = over.docType ?? 'TAX_INVOICE';
    return {
      organizationId, docType, documentDate: TODAY, currency: 'ILS',
      composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate: TODAY, dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: label, kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 100_000n, discountMinor: 0n }] }),
      issuer: { legalName: label, vatId: '123456789', dealerType: 'COMPANY' }, customerId, customer: { name: label }, language: 'he', style: 'PROFESSIONAL', ink: 'BLACK', notes: null, dueDate: docType === 'QUOTE' ? null : '2026-12-22',
      originalId: null, payment: docType === 'RECEIPT' || docType === 'TAX_INVOICE_RECEIPT' ? { method: 'BANK', reference: 'TRX', receivedOn: TODAY } : null, appliesToDocumentId: null, fromEntry: null, allocationNumber: null, titlePrefix: 'חשבונית מס',
      coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0', createdByUserId: userId, requestKey: `key-${unique()}`, requestId: null, ...over,
    };
  };
  const agreement = (customerId: string, projectId: string) => ({
    organizationId, projectId, customerId, type: 'FIXED' as const, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE' as const, vatTreatment: 'OUT_OF_SCOPE' as const, vatRateBasisPoints: 0, amountMinor: 3_000n, netMinor: 3_000n, vatMinor: 0n,
    grossMinor: 3_000n, agreementDate: TODAY, description: label, paymentTerms: 'EOM' as const, startMonth: null, billingDay: null, endMonth: null, installments: [installment(1, 1_000n), installment(2, 2_000n)],
  });
  return { expense, payment, owed, bill, receipt, attachment, document, agreement };
}

export const statement: StatementReading = { kind: 'card', accountTail: TAIL, statementDate: '2026-11-30', currency: 'ILS', transactions: [], unreadable: [], undecided: [], checks: [] };
export const ruleCounts = { byRule: {}, exact: 1, suggested: 0 } as unknown as RunCounts;
export const finding = (receiptId: string): Finding => ({
  rule: 'R5', confidence: 'EXACT', subjectKey: `receipt:${receiptId}`, dataFingerprint: 'f'.repeat(64), subjectOn: '2026-12-05', refs: { receiptIds: [receiptId], expenseIds: [], candidates: [] }, action: 'FILE_ONTO', actionArgs: { receiptId, expenseId: null },
});

async function tenant(store: LedgerStore, name: string) {
  const { user } = await store.users.create({ email: `${unique()}@isolation.ps`, displayName: name, passwordHash: null, locale: 'en', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
  const made = await store.organizations.createOwned(user.id, { name, slug: `t-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at: at(0) }, 5, { actorId: user.id, requestId: null });
  if (made.kind !== 'created') throw new Error(made.kind);
  return { user, org: made.organization, make: inputs(made.organization.id, user.id, name) };
}

const must = <T extends { kind: string }, K extends T['kind']>(result: T, kind: K): Extract<T, { kind: K }> => {
  if (result.kind !== kind) throw new Error(`seed: expected ${kind}, got ${result.kind}`);
  return result as Extract<T, { kind: K }>;
};

export async function readyReceipt(store: LedgerStore, organizationId: string, input: ReturnType<ReturnType<typeof inputs>['receipt']> & Pick<CreateExpenseReceiptInput, 'suggested'>) {
  const made = await store.expenseReceipts.create(input, at(1));
  return (await store.expenseReceipts.complete(organizationId, made.id, at(1)))!;
}

export async function seedWorld(store: LedgerStore) {
  const [a, b] = [await tenant(store, MARK), await tenant(store, 'Tenant B')];
  const A = a.org.id;
  const { make, user } = a;

  const customer = await store.customers.create({ organizationId: A, name: MARK, email: null, phone: null, notes: null, taxId: TAX_ID }, at(0), { provider: 'MALAFAT', externalId: `ext-${A}` });
  await store.customers.setCollectionLevel(A, customer.id, 'ESCALATE');
  const emptyCustomer = await store.customers.create({ organizationId: A, name: `${MARK} no tax id`, email: null, phone: null, notes: null }, at(0));
  const project = await store.projects.create({ organizationId: A, customerId: customer.id, name: MARK, currency: 'ILS' }, at(0));
  const emptyProject = await store.projects.create({ organizationId: A, customerId: customer.id, name: `${MARK} empty`, currency: 'ILS' }, at(0));
  const proposed = await store.projects.create({ organizationId: A, customerId: customer.id, name: `${MARK} proposed`, currency: 'ILS' }, at(0));
  const archivedProject = await store.projects.create({ organizationId: A, customerId: customer.id, name: `${MARK} archived`, currency: 'ILS' }, at(0));
  await store.projects.archive(A, archivedProject.id, at(1));
  // MUT-2612 (MUT-2657): one of A's is a Malafat matter, so hasMatters and the matters search have something to prove.
  await store.projects.create({ organizationId: A, customerId: customer.id, name: `${MARK} matter`, currency: 'ILS', isMatter: true }, at(0));
  const category = await store.expenseCategories.create(A, { name: MARK, color: null }, at(0));
  const vendor = (await store.vendors.resolve({ organizationId: A, name: MARK, registrationNo: TAX_ID }, at(0)))!;
  const unusedVendor = (await store.vendors.resolve({ organizationId: A, name: `${MARK} unused` }, at(0)))!;
  const account = await store.paymentAccounts.create({ organizationId: A, kind: 'CARD', label: MARK, tail: TAIL, bankCode: null, currency: null, isDefault: true, createdByUserId: user.id }, at(0));
  await store.vatRates.upsert(A, 1777, '2025-01-01', at(0));

  const { agreement, installments } = await store.agreements.create(make.agreement(customer.id, project.id), at(1));
  const owed = await store.receivables.createAdjustment(make.owed(customer.id, { projectId: project.id }), at(1));
  const invoiceable = await store.receivables.createAdjustment(make.owed(customer.id, { grossMinor: 118_000n }), at(1));
  const partPaid = await store.receivables.createAdjustment(make.owed(customer.id), at(1));
  const credited = await store.receivables.createAdjustment({ ...make.owed(customer.id), vatMinor: 1_800n, grossMinor: 11_800n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1_800 }, at(1));
  await store.receivables.credit(A, credited.id, { amountMinor: 118n, netMinor: 100n, vatMinor: 18n, reason: MARK, effectiveDate: '2026-12-02', requestId: null }, at(2));
  const writtenOff = await store.receivables.createAdjustment(make.owed(customer.id), at(1));
  await store.receivables.writeOff(A, writtenOff.id, { date: '2026-12-02', reason: MARK }, at(2));

  const { payment: allocated } = await store.payments.create(make.payment({ customerId: customer.id, projectId: project.id, allocations: [{ receivableId: partPaid.id, amountMinor: 1_000n }], origin: 'INTEGRATION', clientRequestKey: 'shared-key' }), at(2));
  const allocatedLater = await store.payments.create(make.payment({ customerId: customer.id }), at(2));
  await store.payments.allocate(A, allocatedLater.payment.id, [{ receivableId: partPaid.id, amountMinor: 100n }], at(3), 'shared-allocation-key');
  const { payment: captured } = await store.payments.capture({ organizationId: A, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 700n, receivedOn: '2026-12-06', method: 'CASH', notes: MARK, requestId: null, createdByUserId: user.id, captureSource: null }, at(2));
  const { payment: anonymous } = await store.payments.create(make.payment(), at(2));
  const { payment: byCheque } = await store.payments.create(make.payment({ customerId: customer.id, method: 'CHEQUE', cheque: cheque() }), at(2));
  const { payment: bareCheque } = await store.payments.create(make.payment({ customerId: customer.id, method: 'CHEQUE' }), at(2));
  const chequeIn = (await store.cheques.forPayments(A, [byCheque.id])).get(byCheque.id)!;
  const { payment: bouncedPayment } = await store.payments.create(make.payment({ customerId: customer.id, method: 'CHEQUE', cheque: cheque({ number: '000777' }) }), at(2));
  const toBounce = (await store.cheques.forPayments(A, [bouncedPayment.id])).get(bouncedPayment.id)!;
  const bounced = must(await store.cheques.bounce(A, toBounce.id, toBounce.version, TODAY, at(3), { customerId: customer.id, projectId: null, postingDate: TODAY, dueDate: TODAY, postedAt: at(3), createdByUserId: user.id, requestId: null }), 'bounced').record;
  const chequeIntake = (await store.chequeIntakes.create({ organizationId: A, receiptId: null, inboundEmailId: null, classifiedAs: 'CHEQUE_RECEIVED', fields: { number: { value: '000123', confidence: 0.9 } }, directionScore: 0.1, paymentAccountId: null, customerId: customer.id, receivableId: null, imageFileId: null, readId: randomUUID(), receivedOn: TODAY }, at(2))).record;
  // MUT-2560: two entries made one. MUT-2788: a client whose income came before its first matter.
  const [{ payment: joinKeep }, { payment: joinDrop }] = [await store.payments.create(make.payment(), at(2)), await store.payments.create(make.payment(), at(2))];
  const joined = (await store.payments.joinSame(A, { keepId: joinKeep.id, keepVersion: joinKeep.version, dropId: joinDrop.id, dropVersion: joinDrop.version }, at(3)))!;
  const laterClient = await store.customers.create({ organizationId: A, name: MARK, email: null, phone: null, notes: null }, at(1));
  await store.payments.create(make.payment({ customerId: laterClient.id }), at(2));
  const firstMatter = await store.projects.create({ organizationId: A, customerId: laterClient.id, name: MARK, currency: 'ILS' }, at(3));
  const { payment: replaced } = await store.payments.create(make.payment({ customerId: customer.id, origin: 'INTEGRATION' }), at(2));
  await store.payments.correct(A, replaced.id, { expectedVersion: replaced.version, reason: MARK, reasonCode: 'WRONG_AMOUNT', replacement: make.payment({ customerId: customer.id, amountMinor: 900n, origin: 'INTEGRATION' }) }, at(3));

  const expense = await store.expenses.create(make.expense({ vendor: MARK, vendorId: vendor.id, categoryId: category.id, customerId: customer.id, projectId: project.id, paidWith: 'CARD', paymentAccountId: account.id }), at(2));
  const bareExpense = await store.expenses.create(make.expense({ vendor: MARK, vendorId: vendor.id }), at(2));
  const chequeExpense = await store.expenses.create(make.expense({ paidWith: 'CHEQUE' }), at(2));
  await store.cheques.attach(A, { expenseId: chequeExpense.id }, cheque({ number: '000555' }), user.id, at(3));
  const toWaive = await store.expenses.create(make.expense(), at(2));
  const waivedExpense = (await store.expenses.setReceiptWaived(A, toWaive.id, true, at(3)))!.record;
  const batchId = randomUUID();
  // MUT-2764: a paper with a number, so `papersCarrying` has something of A’s to find.
  const filedReceipt = await readyReceipt(store, A, { ...make.receipt(expense.id), suggested: { readerVersion: 't', documentNumber: { value: '47820', source: 'ocr', confidence: 0.9 } } });
  const loose = await readyReceipt(store, A, make.receipt(null, batchId));
  await store.expenseReceipts.setKey(A, loose.id, `k/${loose.id}`);
  await store.expenseReceipts.setContentHash(loose.id, 'a'.repeat(64));
  const looseReceipt = (await store.expenseReceipts.getById(A, loose.id))!;
  const pendingReceipt = await store.expenseReceipts.create(make.receipt(), at(1));
  const pendingOnExpense = await store.expenseReceipts.create(make.receipt(expense.id), at(1));

  const bill = must(await store.bills.create(make.bill(vendor.id, { receiptId: null }), at(2), noAudit), 'created').bill;
  const billReceipt = await readyReceipt(store, A, make.receipt());
  await store.bills.fileReceipt(A, bill.id, billReceipt.id, 10);
  const unpaidBill = must(await store.bills.create(make.bill(vendor.id), at(2), noAudit), 'created').bill;
  const billPaid = await store.bills.recordPayment({ organizationId: A, currency: 'ILS', amountMinor: 500n, paidOn: TODAY, method: 'CHEQUE', reference: null, notes: MARK, allocations: [{ billId: bill.id, amountMinor: 500n }], vendorId: vendor.id, createdByUserId: user.id, requestId: null, clientRequestKey: 'shared-bill-key', cheque: cheque({ number: '000888' }) }, at(3), noAudit);
  const billPayment = (await store.bills.listPayments(A, {}, PAGE)).items[0];
  if (!billPayment) throw new Error(`seed: bill payment ${billPaid.kind}`);
  const chequeOut = (await store.cheques.forBillPayments(A, [billPayment.payment.id])).get(billPayment.payment.id)!;

  const creditNote = await readyReceipt(store, A, make.receipt());
  await store.expenseReceipts.setSuggested(A, creditNote.id, creditNote.version, { readerVersion: 't', documentKind: { value: 'CREDIT_NOTE', source: 'ocr', confidence: 0.95 } });
  const supplierCredit = must(await store.supplierCredits.create({ organizationId: A, vendorId: vendor.id, vendor: MARK, currency: 'ILS', amountMinor: 1_000n, issueDate: '2026-12-05', reference: MARK, referencedNumber: null, netMinor: null, vatMinor: null, createdByUserId: user.id, receiptId: creditNote.id, apply: { target: { kind: 'bill', id: bill.id }, amountMinor: 400n } }, at(4), noAudit), 'created');
  await store.supplierCredits.apply(A, supplierCredit.view.credit.id, null, { kind: 'expense', id: bareExpense.id }, 100n, user.id, at(5), noAudit);

  const looseCreditNote = await readyReceipt(store, A, make.receipt());
  await store.expenseReceipts.setSuggested(A, looseCreditNote.id, looseCreditNote.version, { readerVersion: 't', documentKind: { value: 'CREDIT_NOTE', source: 'ocr', confidence: 0.95 } });

  const attachment = await store.attachments.create(make.attachment({ customerId: customer.id }), at(1));
  const conversion = await store.conversions.create({ organizationId: A, occurredOn: '2026-12-05', amountMinor: 100n, currency: 'USD', toAmountMinor: 370n, toCurrency: 'ILS', notes: MARK, createdByUserId: user.id }, at(1));
  const group = await store.expenseGroups.create({ organizationId: A, name: MARK, startOn: '2026-12-01', endOn: '2026-12-31', notes: null, createdByUserId: user.id }, at(1));
  await store.expenseGroups.setOverride(A, group.id, bareExpense.id, 'excluded', at(2));

  const budget = must(await store.budgets.create({ organizationId: A, fiscalYear: 2027, startMonth: 1, preparedByUserId: user.id, lines: [budgetLine({ categoryId: category.id }), budgetLine({ categoryId: null, currency: 'USD' })], actor: { userId: user.id, office: false }, cap: null }, at(1)), 'created');
  await store.budgets.updateLine(A, budget.lines[0]!.id, 1, { amounts: { '2027-03': 2_000n } }, { userId: user.id, office: false }, at(2));
  await store.budgets.removeLines(A, [budget.lines[1]!.id], null, { userId: user.id, office: false }, at(2));

  const goalOf = (name: string) => ({ name, kind: 'TRIP' as const, currency: 'ILS', targetMinor: 700_000n, openingMinor: 1_000n, targetDate: '2027-08-15', monthlyMinor: null, planFrom: '2026-12' });
  const goal = await store.savingsGoals.create(A, goalOf(MARK), at(1));
  const regularItem = must(await store.regularItems.create(A, { kind: 'COST', name: MARK, currency: 'ILS', amountMinor: 100n, upToMinor: null, intervalMonths: 1, startMonth: '2026-12', endMonth: null, categoryId: null, vendorId: null, customerId: null, suggestionKey: null }, at(1)), 'created').record;
  const regularMonth = (await store.regularItems.claimMonth(A, regularItem.id, '2026-12', 'NOT_RECEIVED', at(1)))!.record;
  await store.regularItems.setDismissed(A, 'yearly:car', true, at(1));
  const goalEntry = must(await store.savingsGoals.addEntry(A, goal.id, { kind: 'MONTH', amountMinor: 45_000n, occurredOn: TODAY, original: null }, at(2)), 'added').entry;
  const boughtGoal = must(await store.savingsGoals.buy(A, (await store.savingsGoals.create(A, goalOf(MARK), at(2))).id, 1, { expenseId: expense.id, rate: null }, at(3)), 'updated').record;

  const withdrawal = await store.ownWithdrawals.create({ organizationId: A, personUserId: user.id, amountMinor: 1_000_000n, currency: 'ILS', occurredOn: TODAY, note: MARK, noteFrom: 'BUSINESS' }, at(2));

  const readId = randomUUID();
  const read = must(await store.bankStatementReads.create({ id: readId, organizationId: A, uploadedByUserId: user.id, storageKey: `k/${MARK}/${readId}`, fileSha256: unique().padEnd(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: at(9_999), at: at(1) }), 'created').record;
  await store.bankStatementReads.finish(readId, read.version, { status: 'DONE', result: statement, pagesDone: 1, pagesTotal: 1 }, at(2));
  await store.bankStatementReads.setPaymentAccount(A, readId, account.id, at(2));
  await store.bankStatementReads.recordRowKeys(A, [{ rowKeySha256: ROW_KEY, statementMonth: '2026-11', entryKind: 'skip', entryId: null }], at(2));

  // MUT-2558: a confirmed statement whose one row is a recorded payment.
  const paidIn = (await store.payments.create(make.payment({ customerId: customer.id, amountMinor: 4_321n }), at(2))).payment;
  const confirmedId = randomUUID();
  const toConfirm = must(await store.bankStatementReads.create({ id: confirmedId, organizationId: A, uploadedByUserId: user.id, storageKey: `k/${MARK}/${confirmedId}`, fileSha256: unique().padEnd(64, '1'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: at(9_999), at: at(1) }), 'created').record;
  await store.bankStatementReads.finish(confirmedId, toConfirm.version, { status: 'DONE', result: { ...statement, transactions: [{ page: 1, rowKey: 'paid-in', date: TODAY, description: MARK, category: null, amountMinor: '4321', currency: 'ILS', original: null, installment: null, balanceMinor: null }] }, pagesDone: 1, pagesTotal: 1 }, at(2));
  const statementConfirm = must(
    await store.bankStatementReads.confirm({
      organizationId: A, readId: confirmedId, expectedVersion: (await store.bankStatementReads.get(A, confirmedId))!.version, confirmId: randomUUID(), statementMonth: '2026-11', requestKey: null, userId: user.id, at: at(3),
      entries: [{ kind: 'linkPayment', rowKeySha256: '9'.repeat(64), paymentId: paidIn.id, receivedMinor: 4_321n, currency: 'ILS' }], counts: { addedExpense: 0, addedIncome: 0, linked: 1, skipped: 0, duplicates: 0 }, audit: () => [],
    }),
    'confirmed',
  ).confirm;

  await store.issuing.putIssuer(A, issuerDetails, null, at(1));
  const invoice = must(await store.issuing.issue(make.document(customer.id, { customerOrderRef: MARK, allocationNumber: '123456789' }), at(2)), 'issued').document;
  await store.issuing.recordCopy(A, invoice.id, { producedByUserId: user.id, channel: 'DOWNLOAD', mark: 'COPY' }, at(3));
  await store.issuing.markSetup(A, 'introSeenAt', at(3));
  const quote = must(await store.issuing.issue(make.document(customer.id, { docType: 'QUOTE', validUntil: '2027-02-01' }), at(2)), 'issued').document;
  const spareQuote = must(await store.issuing.issue(make.document(customer.id, { docType: 'QUOTE', validUntil: '2027-02-01' }), at(3)), 'issued').document;
  const paymentRequest = must(await store.issuing.issue(make.document(customer.id, { docType: 'PAYMENT_REQUEST' }), at(2)), 'issued').document;
  // MUT-2568: a delivery note marked not for invoice.
  const note = must(await store.issuing.issue(make.document(customer.id, { docType: 'DELIVERY_NOTE' }), at(2)), 'issued').document;
  await store.issuing.setNoteNotForInvoice(A, note.id, true, user.id, at(2));
  const receiptDoc = must(await store.issuing.issue(make.document(customer.id, { docType: 'TAX_INVOICE_RECEIPT' }), at(2)), 'issued').document;
  // MUT-2829: two payments with a receipt from elsewhere: one free, one put on the invoice.
  const [receipted, putOn] = [await store.payments.create(make.payment({ customerId: customer.id, amountMinor: 1_000n, receiptNumber: '771', allocations: [] }), at(2)), await store.payments.create(make.payment({ customerId: customer.id, amountMinor: 1_000n, receiptNumber: '772', allocations: [] }), at(2))].map((c) => c.payment) as [PaymentRecord, PaymentRecord];
  const putInvoice = must(await store.issuing.issue(make.document(customer.id), at(2)), 'issued').document;
  must(await store.issuing.putPaymentOnInvoice(A, { documentId: putInvoice.id, receivableId: putInvoice.receivableId!, paymentId: putOn.id, expectedVersion: putOn.version }, at(3)), 'done');
  const externalFile = randomUUID();
  const external = (await store.issuing.attachExternal({ organizationId: A, entryKind: 'OWED', entryId: partPaid.id, attachmentId: externalFile, number: MARK, documentDate: TODAY, createdByUserId: user.id, createdAt: at(3) }, { filename: `${MARK}.pdf`, mimeType: 'application/pdf', sizeBytes: 1, storageKey: `k/${externalFile}`, customerId: customer.id, paymentId: null, requestId: null })).record;
  const saved = must(await store.savedItems.create(A, savedItem, user.id, null, at(1)), 'created').item;

  const books = await openBooks(store, a.org, { at: at(1), status: 'ACTIVE' });
  const chart = await store.generalLedger.read(A);
  const glAccounts = chart.accounts.filter((x) => x.allowManual).slice(0, 2);
  const glSpare = await addAccount(store, A, { code: '5316', nameAr: MARK, nameEn: MARK, nameHe: MARK, type: 'EXPENSE' });
  const entry = await store.generalLedger.manual(A, (tx) => postManualEntry(tx, A, { entryDate: TODAY, memo: MARK, lines: [{ accountId: glAccounts[0]!.id, currency: 'ILS', debit: '10.00' }, { accountId: glAccounts[1]!.id, currency: 'ILS', credit: '10.00' }] }, { actorType: 'USER', actorId: user.id }, at(2)));

  // Books check: one finished run, with a finding on the loose receipt.
  const started = await store.booksCheck.startRun({ organizationId: A, trigger: 'BATCH', uploadBatchId: batchId, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: at(3) }, at(0));
  const { run } = started;
  await store.booksCheck.finishRun(run.id, [finding(looseReceipt.id)], ruleCounts, at(4));
  const [foundFinding] = await store.booksCheck.findingsOfRun(A, run.id);
  await store.booksCheck.dismiss(A, 'receipt:other', 'e'.repeat(64), user.id, at(4));

  // MUT-2880: two more of A's people: one with a money right and a connected account, one made an owner through Malafat.
  const rightsAudit = { organizationId: A, actorType: 'USER' as const, actorId: user.id, action: 'member.money_right_changed', entityType: 'user', entityId: user.id, requestId: null };
  const joins = async (name: string) => {
    const { user: joined } = await tenant(store, name);
    const uid = `uid-${unique()}`;
    await store.barmajiyatIdentities.link({ uid, userId: joined.id, proof: 'PASSWORD', at: at(1), audit: [] });
    return { userId: joined.id, uid };
  };
  const staff = await joins(`${MARK} staff`);
  must(await store.memberships.setMoneyRight({ organizationId: A, userId: staff.userId, right: 'RECORD', at: at(2), mayRaise: true, maxStaff: null, audit: rightsAudit }), 'set');
  const partner = await joins(`${MARK} partner`);
  must(await store.memberships.makeOwner({ organizationId: A, userId: partner.userId, uid: partner.uid, byUserId: user.id, at: at(2), maxOwners: 5, audit: rightsAudit }), 'set');

  // What B owns: enough to pair one of its own records with one of A's.
  const B = b.org.id;
  const bCustomer = await store.customers.create({ organizationId: B, name: 'B customer', email: null, phone: null, notes: null }, at(0));
  await store.budgets.setFiscalStart(B, 7, at(0));
  const bProject = await store.projects.create({ organizationId: B, customerId: bCustomer.id, name: 'B project', currency: 'ILS' }, at(0));
  await openBooks(store, b.org, { at: at(1), status: 'ACTIVE' });
  const bVendor = (await store.vendors.resolve({ organizationId: B, name: 'B vendor' }, at(0)))!;
  const { payment: bPayment } = await store.payments.create(b.make.payment({ customerId: bCustomer.id, amountMinor: 555n }), at(1));
  const bExpense = await store.expenses.create(b.make.expense({ occurredOn: '2026-10-05', amountMinor: 77n }), at(-9_000));
  const bBill = must(await store.bills.create(b.make.bill(bVendor.id), at(1), noAudit), 'created').bill;
  const bReceipt = await readyReceipt(store, B, b.make.receipt());
  // MUT-2819: B's own open finding, for its own resolutions.
  const { run: bRun } = await store.booksCheck.startRun({ organizationId: B, trigger: 'ON_DEMAND', uploadBatchId: null, engineVersion: ENGINE_VERSION, requestedByUserId: null, startedAt: at(3) }, at(0));
  await store.booksCheck.finishRun(bRun.id, [finding(bReceipt.id)], ruleCounts, at(4));
  const [bFinding] = await store.booksCheck.findingsOfRun(B, bRun.id);
  // MUT-2791: B has no invoicing details, so its contacts are held on the profile.
  await store.issuing.holdContacts(B, { phone: '050-5550000' }, at(1));
  await store.issuing.holdLetterhead(B, { documentStyle: 'MODERN', signerName: 'B signer' });

  const papers = await seedPapers(store, { org: A, user: user.id, customer: customer.id, project: proposed.id, invoice: invoice.id, quote: quote.id, receiptDoc: receiptDoc.id, run: run.id, finding: foundFinding!.id });

  return {
    papers,
    A, B, userA: user.id, userB: b.user.id, orgA: a.org, make, makeB: b.make, staff, partner,
    customer, emptyCustomer, project, emptyProject, proposed, archivedProject, category, vendor, unusedVendor, account, agreement, installments, owed, invoiceable, partPaid, credited, writtenOff,
    allocated, unallocated: allocatedLater.payment, captured, anonymous, byCheque, bareCheque, chequeIn, bounced, chequeOut, chequeExpense, chequeIntake, replaced, joined, firstMatter,
    expense, bareExpense, waivedExpense, filedReceipt, looseReceipt, pendingReceipt, pendingOnExpense, batchId, bill, unpaidBill, billReceipt, billPayment, supplierCredit: (await store.supplierCredits.getById(A, supplierCredit.view.credit.id))!, creditNote, looseCreditNote, external, glSpare,
    attachment, conversion, group, budget: budget.budget, lines: budget.lines, goal, goalEntry, regularItem, boughtGoal, withdrawal, regularMonth, readId, statementConfirm, invoice, receipted, putOn, putInvoice, quote, spareQuote, paymentRequest, note, receiptDoc, saved, books, glAccounts, entry, run, finding: foundFinding!,
    bCustomer, bProject, bVendor, bPayment, bExpense, bReceipt, bBill, bFinding: bFinding!,
  };
}
export type World = Awaited<ReturnType<typeof seedWorld>>;
