import type { OwnWithdrawal, Prisma, PrismaClient, SavingsGoal, SavingsGoalEntry } from '@prisma/client';
import { amountsIn } from './prisma-budgets.js';
import { withoutYouNote } from '../own-withdrawals/note.js';
import { toOwnWithdrawal } from './prisma-own-withdrawals.js';
import { toSavingsGoal, toSavingsGoalEntry } from './prisma-savings-goals.js';
import { RECEIVABLE_NUMBER_PREFIX, receivableCounterKey } from '../payments/numbering.js';
import type {
  AgreementRecord,
  BudgetLineChangeRecord,
  BudgetLineRecord,
  BudgetRecord,
  OwnWithdrawalRecord,
  VendorRecord,
  VendorNameRecord,
  AllocationRecord,
  ConversionRecord,
  CreditRecord,
  CustomerRecord,
  ExpenseCategoryRecord,
  ExpenseGroupOverrideRecord,
  GroupProjectRecord,
  ExpenseGroupRecord,
  ExpenseReceiptRecord,
  ExpenseRecord,
  ExportPage,
  ExternalReferenceRecord,
  FeeProposalRecord,
  InboxEntryRecord,
  InstallmentRecord,
  PaymentRecord,
  PaymentAccountRecord,
  ChequeRecord,
  ProfileExportField,
  ProfileExportRecords,
  ProjectRecord,
  ReceiptReadState,
  ScanState,
  ReceivableRecord,
  RecordsExportRepository,
  RecordsExportSnapshot,
  RegularItemRecord,
  RegularMonthRecord,
  RetainerChargeRecord,
  RetainerVersionRecord,
  SupplementRecord,
  VatRateRecord,
} from './ports.js';

/**
 * MUT-325: the Prisma half of `RecordsExportRepository`. Each read selects
 * exactly the record's fields: a column the record doesn't have (a search
 * key, a backfill flag) must not reach a device's store, and a field the
 * record has but the select forgot must not go missing. `Columns<R>` makes
 * both a type error.
 */

type Columns<R> = { [K in keyof R]-?: true };

const cols = <R>() => <S extends Columns<R>>(select: S & Record<Exclude<keyof S, keyof R>, never>) => select;

const CUSTOMER = cols<CustomerRecord>()({ id: true, organizationId: true, name: true, email: true, phone: true, notes: true, status: true, vatTreatment: true, taxId: true, address: true, country: true, documentsPreference: true, kind: true, contactName: true, archivedAt: true, version: true, createdAt: true, updatedAt: true });
const PROJECT = cols<ProjectRecord>()({ id: true, organizationId: true, customerId: true, name: true, currency: true, status: true, vatTreatment: true, archivedAt: true, startOn: true, endOn: true, notes: true, isMatter: true, version: true, createdAt: true, updatedAt: true });
const EXTERNAL_REFERENCE = cols<ExternalReferenceRecord>()({ id: true, organizationId: true, provider: true, entityType: true, entityId: true, externalId: true, createdAt: true });
const VAT_RATE = cols<VatRateRecord>()({ id: true, organizationId: true, rateBasisPoints: true, effectiveFrom: true, createdAt: true });
const AGREEMENT = cols<AgreementRecord>()({
  id: true, organizationId: true, projectId: true, customerId: true, type: true, status: true, currency: true, pricingBasis: true, vatTreatment: true,
  vatRateBasisPoints: true, amountMinor: true, netMinor: true, vatMinor: true, grossMinor: true, agreementDate: true, description: true, paymentTerms: true,
  startMonth: true, billingDay: true, endMonth: true, finalMonth: true, cancelEffectiveMonth: true, cancelEffectiveDate: true, cancelledAt: true,
  commissionRateBasisPoints: true, upfrontTreatment: true, outcome: true, outcomeDate: true, outcomeNote: true, outcomeRecordedAt: true, awardedAmountMinor: true,
  intervalMonths: true, officeClientId: true, version: true, createdAt: true, updatedAt: true,
});
const INSTALLMENT = cols<InstallmentRecord>()({
  id: true, organizationId: true, agreementId: true, position: true, label: true, amountMinor: true, netMinor: true, vatMinor: true, grossMinor: true,
  vatTreatment: true, rateBasisPoints: true, triggerType: true, triggerDate: true, paymentTerms: true, dueDateOverride: true, isCommission: true,
  postingDate: true, postedAt: true, receivableId: true, voidedAt: true, version: true,
});
const RETAINER_CHARGE = cols<RetainerChargeRecord>()({
  id: true, organizationId: true, agreementId: true, serviceMonth: true, chargeDate: true, amountMinor: true, netMinor: true, vatMinor: true, grossMinor: true,
  vatTreatment: true, rateBasisPoints: true, receivableId: true, postedAt: true, version: true, createdAt: true,
});
const RECEIVABLE = cols<ReceivableRecord>()({
  id: true, organizationId: true, customerId: true, projectId: true, agreementId: true, origin: true, originId: true, currency: true, netMinor: true,
  vatMinor: true, grossMinor: true, paidMinor: true, creditedMinor: true, vatTreatment: true, vatRateBasisPoints: true, title: true, dueDate: true,
  postingDate: true, postedAt: true, status: true, createdByUserId: true, deletedAt: true, notForInvoice: true, number: true, version: true, createdAt: true,
  bouncedChequeId: true, writtenOffMinor: true, writtenOffOn: true, writtenOffAt: true, writeOffReason: true, pricesIncludeVat: true,
});
const SUPPLEMENT = cols<SupplementRecord>()({ id: true, organizationId: true, agreementId: true, amountMinor: true, resultingAmountMinor: true, distribution: true, effectiveDate: true, description: true, reasonCode: true, appliedGrossMinor: true, creditedMinor: true, requestId: true, createdAt: true });
const RETAINER_VERSION = cols<RetainerVersionRecord>()({
  id: true, organizationId: true, agreementId: true, version: true, effectiveMonth: true, endMonth: true, monthlyAmountMinor: true, netMinor: true, vatMinor: true,
  grossMinor: true, pricingBasis: true, vatTreatment: true, rateBasisPoints: true, billingDay: true, paymentTerms: true, reason: true, requestId: true, createdAt: true,
});
// MUT-1135, MUT-2558: the statement Confirms that recorded or linked a payment stay on the server (the local records format is unchanged).
const PAYMENT = cols<Omit<PaymentRecord, 'statementConfirmId' | 'statementLinkConfirmId'>>()({
  id: true, organizationId: true, customerId: true, projectId: true, number: true, currency: true, amountMinor: true, allocatedMinor: true, receivedOn: true,
  method: true, reference: true, receiptNumber: true, notes: true, origin: true, status: true, replacesPaymentId: true, reversedAt: true, reversalReason: true, reversalReasonCode: true, captureSource: true,
  notForInvoice: true, createdByUserId: true, requestId: true, version: true, createdAt: true, updatedAt: true, clientRequestKey: true,
  // MUT-1956 (S3b): a private sale (Skip pressed); optional in the records file, absent reads false.
  privateSale: true,
  // MUT-1484: the account the money went into (format 31).
  moneyKind: true,
  payer: true,
  paymentAccountId: true,
  // MUT-2307: the tax withheld at source; optional in the records file, absent reads none.
  withheldMinor: true, withholdingRateBp: true,
});
// MUT-444 (R14, TD-287): the records file holds the live ledger; `releasedAt` is server-only and released rows stay out.
// MUT-1015: so is an apply's `clientRequestKey` (a retry marker, not a record).
const ALLOCATION = cols<Omit<AllocationRecord, 'releasedAt' | 'clientRequestKey'>>()({ id: true, organizationId: true, paymentId: true, receivableId: true, amountMinor: true, createdAt: true });
const CREDIT = cols<CreditRecord>()({ id: true, organizationId: true, receivableId: true, amountMinor: true, netMinor: true, vatMinor: true, effectiveDate: true, reason: true, reasonCode: true, requestId: true, createdAt: true });
const FEE_PROPOSAL = cols<FeeProposalRecord>()({
  id: true, organizationId: true, projectId: true, customerId: true, currency: true, status: true, pricingBasis: true, proposedAmountMinor: true, agreedAmountMinor: true,
  proposedOn: true, note: true, clientApprovedOn: true, clientApprovalNote: true, commissionRateBasisPoints: true, upfrontTreatment: true, agreementId: true,
  withdrawnAt: true, withdrawnReason: true, requestId: true, version: true, createdAt: true, updatedAt: true,
  // MUT-479
  agreementType: true, draft: true,
});
// MUT-436 (ADR-201): captureSource stays on the server; the local records format (MUT-325) is unchanged.
// MUT-1059: so does the printed time.
// MUT-308 (B308-16): a bill payment's link stays on the server too (bills are firm-only; the local records format is unchanged).
// MUT-1135: so do the statement Confirm's links and the No receipt mark (statements are hosted only).
// MUT-307: so does approval (firms only; a restored row reads APPROVED, ADR-099 amendment "approval").
// MUT-574 phase 2: so does the last allocation check (the Tax Authority connection is hosted only).
const EXPENSE = cols<Omit<ExpenseRecord, 'allocationCheckStatus' | 'allocationCheckReason' | 'allocationCheckFields' | 'allocationCheckedAt' | 'captureSource' | 'billPaymentId' | 'billId' | 'occurredTime' | 'statementConfirmId' | 'statementLinkConfirmId' | 'receiptWaived' | 'approval' | 'decidedByUserId' | 'decidedAt' | 'rejectionReason'>>()({
  id: true, organizationId: true, amountMinor: true, currency: true, occurredOn: true, title: true, vendor: true, notes: true, categoryId: true, customerId: true,
  projectId: true, createdByUserId: true, deletedAt: true, version: true, createdAt: true, updatedAt: true,
  // MUT-254
  vendorId: true,
  // MUT-302
  vatTreatment: true, vatRateBasisPoints: true, netMinor: true, vatMinor: true,
  // MUT-557
  allocationNumber: true,
  // MUT-1484: how it was paid and with which card or account (MUT-1468, MUT-1472; format 31).
  paidWith: true, paymentAccountId: true,
});
// MUT-2136 (format 43): the chosen group.
const EXPENSE_CATEGORY = cols<ExpenseCategoryRecord>()({ id: true, organizationId: true, name: true, color: true, archivedAt: true, groupKey: true, version: true, createdAt: true, updatedAt: true });
// MUT-56: the scan state stays on the server too.
// MUT-441: the server's reading state and capture hint stay on the server too; the local records format is unchanged.
// MUT-1332: the thumbnail is derived from the file, kept on the server only (the file itself exports).
// MUT-1421: the document kind is the server's reading (and a person's correction of it); it stays on the server like the reading state.
// MUT-970: the draft filled in before review is review bookkeeping; it stays on the server.
// MUT-2547: so is a person's "I don't know this one".
// MUT-1831: the statement Confirm that approved a receipt is the server's Undo bookkeeping; it stays on the server too.
const EXPENSE_RECEIPT = cols<Omit<ExpenseReceiptRecord, keyof ReceiptReadState | keyof ScanState | 'billId' | 'supplierCreditId' | 'thumbnailKey' | 'thumbnailStatus' | 'thumbnailAt' | 'documentKind' | 'documentKindSource' | 'statementConfirmId' | 'draft' | 'unknownAt'>>()({
  id: true, organizationId: true, expenseId: true, filename: true, mimeType: true, sizeBytes: true, status: true, storageKey: true, uploadedByUserId: true,
  requestId: true, createdAt: true, completedAt: true, deletedAt: true,
  // MUT-255: the receipts library — To-review receipts (no expense) export too, with what was read and approved.
  filingStatus: true, receivedOn: true, suggested: true, approved: true, approvedAt: true, approvedByUserId: true, version: true,
});
const CONVERSION = cols<ConversionRecord>()({
  id: true, organizationId: true, amountMinor: true, currency: true, toAmountMinor: true, toCurrency: true, occurredOn: true, notes: true, createdByUserId: true,
  deletedAt: true, version: true, createdAt: true, updatedAt: true,
});
const EXPENSE_GROUP = cols<ExpenseGroupRecord>()({ id: true, organizationId: true, name: true, startOn: true, endOn: true, notes: true, createdByUserId: true, deletedAt: true, version: true, createdAt: true, updatedAt: true });
const GROUP_PROJECT = cols<GroupProjectRecord>()({ groupId: true, projectId: true, organizationId: true, migratedAt: true });
const GROUP_MARK = cols<ExpenseGroupOverrideRecord>()({ groupId: true, expenseId: true, organizationId: true, mode: true, createdAt: true, updatedAt: true });
// MUT-254: vendors and every name of theirs (registrationKey is an index column, derived from registrationNo).
const VENDOR = cols<VendorRecord>()({
  id: true, organizationId: true, canonicalName: true, registrationNo: true, phone: true, email: true, country: true, lastCategoryId: true, lastCurrency: true, lastVatTreatment: true, lastVatRateBasisPoints: true, lastUsedAt: true, version: true,
  createdAt: true, updatedAt: true,
});
/** MUT-643: a refund with its sources (the one nested read: a refund is never without them). */
const REFUND = { id: true, organizationId: true, customerId: true, currency: true, amountMinor: true, refundedOn: true, method: true, reference: true, issuedDocumentId: true, requestId: true, createdByUserId: true, createdAt: true, sources: { select: { paymentId: true, amountMinor: true }, orderBy: { paymentId: 'asc' } } } as unknown as Record<string, true>;
// MUT-1472: a card or bank account, last 4 digits only; MUT-1606 (ADR-488): the printed account's full transfer details.
const PAYMENT_ACCOUNT = cols<PaymentAccountRecord>()({
  id: true, organizationId: true, kind: true, label: true, issuer: true, tail: true, bankCode: true, currency: true, isDefault: true, archivedAt: true, createdByUserId: true, version: true, createdAt: true, updatedAt: true,
  bankName: true, branchCode: true, accountNumber: true, holderName: true, iban: true, onDocuments: true, statementDay: true,
});
// MUT-1443 (ADR-493): a cheque on its payment, whole (the receipt and the uniform file print its account).
const CHEQUE = cols<ChequeRecord>()({
  id: true, organizationId: true, direction: true, paymentId: true, billPaymentId: true, expenseId: true, number: true, bankCode: true, bankName: true, branch: true, account: true,
  amountMinor: true, currency: true, maturityOn: true, handedOn: true, drawerName: true, payeeName: true, state: true, previousState: true, stateOn: true, bundleId: true,
  imageFileId: true, readId: true, returnedOn: true, returnReasonCode: true, returnReasonNote: true, bankFeeMinor: true, bankFeeCurrency: true, feeExpenseId: true, createdByUserId: true, version: true, createdAt: true, updatedAt: true,
});
// MUT-1515 (ADR-743): budgets, their lines and each line's history.
const BUDGET = cols<BudgetRecord>()({ id: true, organizationId: true, fiscalYear: true, startMonth: true, status: true, approvedAt: true, approvedByUserId: true, preparedByUserId: true, version: true, createdAt: true, updatedAt: true });
const BUDGET_LINE = cols<BudgetLineRecord>()({
  id: true, budgetId: true, organizationId: true, direction: true, name: true, currency: true, amounts: true, categoryId: true, customerId: true, projectId: true, transferProfileId: true, source: true,
  createdByUserId: true, createdByOffice: true, changedByUserId: true, changedByOffice: true, changedAt: true, endedFrom: true, version: true, createdAt: true, updatedAt: true, deletedAt: true,
});
const BUDGET_LINE_CHANGE = cols<BudgetLineChangeRecord>()({ id: true, lineId: true, organizationId: true, userId: true, byOffice: true, before: true, after: true, at: true });
// MUT-2456 (ADR-750): the rows as stored; `toSavingsGoal` and `toSavingsGoalEntry` make the records of them.
const SAVINGS_GOAL: Record<keyof SavingsGoal, true> = {
  id: true, organizationId: true, name: true, kind: true, currency: true, targetMinor: true, openingMinor: true, targetDate: true, monthlyMinor: true, planFrom: true, status: true, position: true,
  boughtExpenseId: true, boughtRate: true, boughtRateDate: true, closedAt: true, stillSetAsideOn: true, version: true, createdAt: true, updatedAt: true,
};
const SAVINGS_GOAL_ENTRY: Record<keyof SavingsGoalEntry, true> = {
  id: true, goalId: true, organizationId: true, kind: true, amountMinor: true, occurredOn: true, originalCurrency: true, originalMinor: true, rate: true, rateDate: true, createdAt: true,
};
// MUT-2462 (ADR-777): what is regular.
const REGULAR_ITEM = cols<RegularItemRecord>()({ id: true, organizationId: true, kind: true, name: true, currency: true, amountMinor: true, upToMinor: true, intervalMonths: true, startMonth: true, endMonth: true, categoryId: true, vendorId: true, customerId: true, suggestionKey: true, moneyKind: true, payDay: true, businessId: true, version: true, createdAt: true, updatedAt: true });
// MUT-2622 (ADR-796).
const REGULAR_MONTH = cols<RegularMonthRecord>()({ id: true, organizationId: true, itemId: true, month: true, state: true, paymentId: true, withdrawalId: true, madeMoney: true, createdAt: true });
// MUT-2452 (ADR-750 d5): Pay yourself.
const OWN_WITHDRAWAL: Record<keyof OwnWithdrawal, true> = { id: true, organizationId: true, personUserId: true, amountMinor: true, currency: true, occurredOn: true, note: true, noteFrom: true, version: true, createdAt: true, updatedAt: true };
const VENDOR_NAME = cols<VendorNameRecord>()({ id: true, organizationId: true, vendorId: true, name: true, nameKey: true, createdAt: true });
const INBOX_ENTRY = cols<InboxEntryRecord>()({ id: true, userId: true, kind: true, amountMinor: true, currency: true, occurredOn: true, note: true, captureSource: true, version: true, createdAt: true, updatedAt: true });

/** Every export read's Prisma model and the columns it selects, for the test that holds them to the schema. */
export const EXPORT_COLUMNS: ReadonlyArray<{ model: string; select: Record<string, true> }> = [
  { model: 'Customer', select: CUSTOMER }, { model: 'Project', select: PROJECT }, { model: 'ExternalReference', select: EXTERNAL_REFERENCE },
  { model: 'VatRate', select: VAT_RATE }, { model: 'Agreement', select: AGREEMENT }, { model: 'Installment', select: INSTALLMENT },
  { model: 'RetainerCharge', select: RETAINER_CHARGE }, { model: 'Receivable', select: RECEIVABLE }, { model: 'AgreementSupplement', select: SUPPLEMENT },
  { model: 'RetainerVersion', select: RETAINER_VERSION }, { model: 'Payment', select: PAYMENT }, { model: 'PaymentAllocation', select: ALLOCATION },
  { model: 'ReceivableCredit', select: CREDIT }, { model: 'FeeProposal', select: FEE_PROPOSAL }, { model: 'Expense', select: EXPENSE },
  { model: 'ExpenseCategory', select: EXPENSE_CATEGORY }, { model: 'ExpenseReceipt', select: EXPENSE_RECEIPT }, { model: 'Conversion', select: CONVERSION },
  { model: 'ExpenseGroup', select: EXPENSE_GROUP }, { model: 'ExpenseGroupOverride', select: GROUP_MARK }, { model: 'GroupProjectMap', select: GROUP_PROJECT }, { model: 'InboxEntry', select: INBOX_ENTRY },
  { model: 'Vendor', select: VENDOR }, { model: 'VendorName', select: VENDOR_NAME }, { model: 'PaymentAccount', select: PAYMENT_ACCOUNT },
  { model: 'Cheque', select: CHEQUE },
  { model: 'Budget', select: BUDGET }, { model: 'BudgetLine', select: BUDGET_LINE }, { model: 'BudgetLineChange', select: BUDGET_LINE_CHANGE },
  { model: 'SavingsGoal', select: SAVINGS_GOAL }, { model: 'SavingsGoalEntry', select: SAVINGS_GOAL_ENTRY },
  { model: 'OwnWithdrawal', select: OWN_WITHDRAWAL }, { model: 'RegularItem', select: REGULAR_ITEM }, { model: 'RegularMonth', select: REGULAR_MONTH },
];

/** The rows one Prisma delegate returns for `findMany`: what every id-keyed export read needs from it. */
interface IdKeyedDelegate {
  findMany(args: { where: Record<string, unknown>; select: Record<string, true>; orderBy: { id: 'asc' }; take: number }): Promise<Array<{ id: string }>>;
}

function idKeyed(prisma: PrismaClient): { [F in Exclude<ProfileExportField, 'counters' | 'groupMarks' | 'groupProjects' | 'budgetSettings'>]: { delegate: IdKeyedDelegate; select: Record<string, true> } } {
  const d = (delegate: unknown) => delegate as IdKeyedDelegate;
  return {
    custs: { delegate: d(prisma.customer), select: CUSTOMER },
    projs: { delegate: d(prisma.project), select: PROJECT },
    refs: { delegate: d(prisma.externalReference), select: EXTERNAL_REFERENCE },
    rates: { delegate: d(prisma.vatRate), select: VAT_RATE },
    agrs: { delegate: d(prisma.agreement), select: AGREEMENT },
    insts: { delegate: d(prisma.installment), select: INSTALLMENT },
    charges: { delegate: d(prisma.retainerCharge), select: RETAINER_CHARGE },
    recs: { delegate: d(prisma.receivable), select: RECEIVABLE },
    supps: { delegate: d(prisma.agreementSupplement), select: SUPPLEMENT },
    versions: { delegate: d(prisma.retainerVersion), select: RETAINER_VERSION },
    pays: { delegate: d(prisma.payment), select: PAYMENT },
    allocs: { delegate: d(prisma.paymentAllocation), select: ALLOCATION },
    credits: { delegate: d(prisma.receivableCredit), select: CREDIT },
    props: { delegate: d(prisma.feeProposal), select: FEE_PROPOSAL },
    exps: { delegate: d(prisma.expense), select: EXPENSE },
    expCats: { delegate: d(prisma.expenseCategory), select: EXPENSE_CATEGORY },
    expReceipts: { delegate: d(prisma.expenseReceipt), select: EXPENSE_RECEIPT },
    convs: { delegate: d(prisma.conversion), select: CONVERSION },
    expGroups: { delegate: d(prisma.expenseGroup), select: EXPENSE_GROUP },
    vendors: { delegate: d(prisma.vendor), select: VENDOR },
    vendorNames: { delegate: d(prisma.vendorName), select: VENDOR_NAME },
    refunds: { delegate: d(prisma.refund), select: REFUND },
    paymentAccounts: { delegate: d(prisma.paymentAccount), select: PAYMENT_ACCOUNT },
    cheques: { delegate: d(prisma.cheque), select: CHEQUE },
    budgets: { delegate: d(prisma.budget), select: BUDGET },
    budgetLines: { delegate: d(prisma.budgetLine), select: BUDGET_LINE },
    budgetLineChanges: { delegate: d(prisma.budgetLineChange), select: BUDGET_LINE_CHANGE },
    savingsGoals: { delegate: d(prisma.savingsGoal), select: SAVINGS_GOAL },
    savingsGoalEntries: { delegate: d(prisma.savingsGoalEntry), select: SAVINGS_GOAL_ENTRY },
    ownWithdrawals: { delegate: d(prisma.ownWithdrawal), select: OWN_WITHDRAWAL },
    regularItems: { delegate: d(prisma.regularItem), select: REGULAR_ITEM },
    regularMonths: { delegate: d(prisma.regularMonth), select: REGULAR_MONTH },
  };
}

function pageOf<T>(rows: Array<[string, T]>, limit: number): ExportPage<T> {
  const entries = rows.slice(0, limit);
  return { entries, nextKey: rows.length > limit ? (entries[entries.length - 1]?.[0] ?? null) : null };
}

/** `prisma` is read lazily: the store's constructor parameter isn't assigned yet when its fields initialise. */
export function prismaRecordsExport(client: () => PrismaClient): RecordsExportRepository {
  async function idPage<T>(delegate: IdKeyedDelegate, select: Record<string, true>, where: Record<string, unknown>, afterKey: string | null, limit: number): Promise<ExportPage<T>> {
    const rows = await delegate.findMany({ where: { ...where, ...(afterKey ? { id: { gt: afterKey } } : {}) }, select, orderBy: { id: 'asc' }, take: limit + 1 });
    return pageOf(rows.map((row) => [row.id, row as T]), limit);
  }

  /** Payment counters (`${org}:${year}`), then receivable counters (`${org}:CHG:${year}`, MUT-478): the memory store's keys. */
  async function counterPage(organizationId: string, afterKey: string | null, limit: number): Promise<ExportPage<number>> {
    const rest = afterKey ? afterKey.slice(organizationId.length + 1) : null;
    const receivablePrefix = `${RECEIVABLE_NUMBER_PREFIX}:`;
    const receivableRows = async (afterYear: number | null, take: number): Promise<Array<[string, number]>> =>
      (await client().receivableCounter.findMany({ where: { organizationId, ...(afterYear !== null ? { year: { gt: afterYear } } : {}) }, orderBy: { year: 'asc' }, take })).map((row) => [receivableCounterKey(organizationId, row.year), row.next]);
    if (rest?.startsWith(receivablePrefix)) return pageOf(await receivableRows(Number(rest.slice(receivablePrefix.length)), limit + 1), limit);
    const afterYear = rest !== null ? Number(rest) : null;
    const payments = (await client().paymentCounter.findMany({ where: { organizationId, ...(afterYear !== null ? { year: { gt: afterYear } } : {}) }, orderBy: { year: 'asc' }, take: limit + 1 })).map((row): [string, number] => [`${organizationId}:${row.year}`, row.next]);
    if (payments.length > limit) return pageOf(payments, limit);
    return pageOf([...payments, ...(await receivableRows(null, limit - payments.length + 1))], limit);
  }

  async function groupMarkPage(organizationId: string, afterKey: string | null, limit: number): Promise<ExportPage<ExpenseGroupOverrideRecord>> {
    const [groupId, expenseId] = afterKey ? afterKey.split(':') : [];
    const after = groupId && expenseId ? { OR: [{ groupId: { gt: groupId } }, { groupId, expenseId: { gt: expenseId } }] } : {};
    const rows = await client().expenseGroupOverride.findMany({ where: { organizationId, ...after }, select: GROUP_MARK, orderBy: [{ groupId: 'asc' }, { expenseId: 'asc' }], take: limit + 1 });
    return pageOf(rows.map((row): [string, ExpenseGroupOverrideRecord] => [`${row.groupId}:${row.expenseId}`, row as ExpenseGroupOverrideRecord]), limit);
  }

  async function groupProjectPage(organizationId: string, afterKey: string | null, limit: number): Promise<ExportPage<GroupProjectRecord>> {
    const rows = await client().groupProjectMap.findMany({ where: { organizationId, ...(afterKey ? { groupId: { gt: afterKey } } : {}) }, select: GROUP_PROJECT, orderBy: { groupId: 'asc' }, take: limit + 1 });
    return pageOf(rows.map((row): [string, GroupProjectRecord] => [row.groupId, row]), limit);
  }

  /** One row, and only for a profile that moved its financial year (the memory store writes one only then). */
  async function budgetSettingsPage(organizationId: string, afterKey: string | null): Promise<ExportPage<{ organizationId: string; fiscalYearStartMonth: number }>> {
    const row = afterKey ? null : await client().organization.findFirst({ where: { id: organizationId, fiscalYearStartMonth: { not: 1 } }, select: { fiscalYearStartMonth: true } });
    return { entries: row ? [[organizationId, { organizationId, fiscalYearStartMonth: row.fiscalYearStartMonth }]] : [], nextKey: null };
  }

  /** MUT-2452: on a person's You, what they took from every business; on a business, what its owners took, without a note written on You. */
  async function ownWithdrawalPage(organizationId: string, afterKey: string | null, limit: number): Promise<ExportPage<OwnWithdrawalRecord>> {
    const you = (await client().organization.findUnique({ where: { id: organizationId }, select: { personalOwnerUserId: true } }))?.personalOwnerUserId ?? null;
    const where = you === null ? { organizationId } : { OR: [{ organizationId }, { personUserId: you }] };
    const page = await idPage<OwnWithdrawal>(client().ownWithdrawal as unknown as IdKeyedDelegate, OWN_WITHDRAWAL, where, afterKey, limit);
    const entries = page.entries.map(([id, row]): [string, OwnWithdrawalRecord] => [id, toOwnWithdrawal(row)]);
    if (you === null) for (const [, row] of entries) withoutYouNote(row);
    return { ...page, entries };
  }

  return {
    snapshot: () => openExportSnapshot(client()),
    profilePage: async <F extends ProfileExportField>(organizationId: string, field: F, afterKey: string | null, limit: number): Promise<ExportPage<ProfileExportRecords[F]>> => {
      if (field === 'counters') return (await counterPage(organizationId, afterKey, limit)) as ExportPage<ProfileExportRecords[F]>;
      if (field === 'groupMarks') return (await groupMarkPage(organizationId, afterKey, limit)) as ExportPage<ProfileExportRecords[F]>;
      if (field === 'groupProjects') return (await groupProjectPage(organizationId, afterKey, limit)) as ExportPage<ProfileExportRecords[F]>;
      if (field === 'ownWithdrawals') return (await ownWithdrawalPage(organizationId, afterKey, limit)) as ExportPage<ProfileExportRecords[F]>;
      if (field === 'budgetSettings') return (await budgetSettingsPage(organizationId, afterKey)) as ExportPage<ProfileExportRecords[F]>;
      const { delegate, select } = idKeyed(client())[field as Exclude<ProfileExportField, 'counters' | 'groupMarks' | 'groupProjects' | 'budgetSettings'>];
      const page = await idPage<ProfileExportRecords[F]>(delegate, select, field === 'allocs' ? { organizationId, releasedAt: null } : { organizationId }, afterKey, limit);
      // MUT-1956: `privateSale` is in the file only when true (absent reads false), the same on both stores.
      if (field === 'pays') for (const [, row] of page.entries) if (!(row as { privateSale?: boolean }).privateSale) delete (row as { privateSale?: boolean }).privateSale;
      // MUT-1515: a line's amounts are JSON numbers in Postgres and minor units (bigint) everywhere else.
      if (field === 'budgetLines' || field === 'budgetLineChanges') {
        for (const [, row] of page.entries) for (const key of ['amounts', 'before', 'after'] as const) if (key in (row as object)) (row as Record<string, unknown>)[key] = amountsIn((row as Record<string, Prisma.JsonValue>)[key]!);
      }
      // MUT-2456: a rate is flat columns in Postgres and one value in a record.
      if (field === 'savingsGoals') return { ...page, entries: (page.entries as unknown as Array<[string, SavingsGoal]>).map(([id, row]) => [id, toSavingsGoal(row)]) } as unknown as ExportPage<ProfileExportRecords[F]>;
      if (field === 'savingsGoalEntries') return { ...page, entries: (page.entries as unknown as Array<[string, SavingsGoalEntry]>).map(([id, row]) => [id, toSavingsGoalEntry(row)]) } as unknown as ExportPage<ProfileExportRecords[F]>;
      return page;
    },
    inboxPage: (userId, afterKey, limit) => idPage(client().inboxEntry as unknown as IdKeyedDelegate, INBOX_ENTRY, { userId }, afterKey, limit),
    findExportableReceipt: async (organizationId, id) => {
      const row = await client().expenseReceipt.findFirst({ where: { id, organizationId, status: 'READY', deletedAt: null }, select: { storageKey: true, mimeType: true, sizeBytes: true, objectGeneration: true, scanStatus: true } });
      return row && row.storageKey ? row : null;
    },
  };
}

/**
 * MUT-908: an export holds one read-only REPEATABLE READ transaction for its whole download, so every page sees the
 * same committed state. The timeout bounds a stalled download (the stream then fails and the connection returns);
 * at most `EXPORT_SNAPSHOTS_PER_INSTANCE` are open at once, so exports never take more of the pool than that.
 */
export const EXPORT_SNAPSHOT_TIMEOUT_MS = 10 * 60_000;
export const EXPORT_SNAPSHOTS_PER_INSTANCE = 2;
let openSnapshots = 0;
const snapshotWaiters: Array<() => void> = [];

async function takeSnapshotSlot(): Promise<() => void> {
  while (openSnapshots >= EXPORT_SNAPSHOTS_PER_INSTANCE) await new Promise<void>((resolve) => snapshotWaiters.push(resolve));
  openSnapshots += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    openSnapshots -= 1;
    snapshotWaiters.shift()?.();
  };
}

async function openExportSnapshot(prisma: PrismaClient): Promise<RecordsExportSnapshot> {
  const release = await takeSnapshotSlot();
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  let opened!: (tx: Prisma.TransactionClient) => void;
  const ready = new Promise<Prisma.TransactionClient>((resolve) => (opened = resolve));
  const transaction = prisma
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`SET TRANSACTION READ ONLY`;
        // Postgres takes the REPEATABLE READ snapshot at the first query, not at BEGIN: take it now, at the export's start.
        await tx.$queryRaw`SELECT 1`;
        opened(tx);
        await done;
      },
      { isolationLevel: 'RepeatableRead', timeout: EXPORT_SNAPSHOT_TIMEOUT_MS },
    )
    .finally(release);
  const tx = await Promise.race([ready, transaction.then(() => { throw new Error('records export snapshot ended before it opened'); })]);
  return {
    pages: prismaRecordsExport(() => tx as unknown as PrismaClient),
    close: async () => {
      finish();
      await transaction.catch(() => undefined);
    },
  };
}
