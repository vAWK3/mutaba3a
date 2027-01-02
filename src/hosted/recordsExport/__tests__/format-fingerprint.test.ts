import { describe, expect, it } from 'vitest';
import { storeWithEveryRecord } from './helpers/everyRecord.js';

/**
 * D1 (MUT-286 plan §13.3, brief §2.5): a records file carries a
 * `formatVersion`; a shape change to a `ports.ts` record in it without a
 * matching version bump would leave two shapes under one number. TS
 * interfaces are erased at runtime, so this hand-maintains an expected
 * "fingerprint" (field name → runtime kinds) per snapshot map, computed from
 * *actual* records a real `MemoryLedgerStore` produces (`helpers/everyRecord.ts`
 * fills every map through the store's own repository methods). A field
 * added, removed, renamed, or changed in kind changes the computed
 * fingerprint and fails this test. The fix is either to revert the shape
 * change or to bump `CURRENT_STORE_SNAPSHOT_VERSION`
 * (server/src/records-file/format.ts), never to update the table below without
 * doing one of those first.
 *
 * MUT-287 (eng review R3, resolves TD-171): every map is covered, not three of
 * 27, and a map added to the snapshot without a row here fails the first
 * test, so nothing new reaches a file unwatched. A field's kinds are the
 * union across the fixture's records of that map (e.g. `null|string` for a
 * field one record leaves empty); the fixture fills every nullable field once
 * (review D10), and a test keeps it that way. `counters` holds plain numbers:
 * `(value)`.
 */

type Fingerprint = Record<string, string>;

const EXPECTED: Record<string, Fingerprint> = {
  // MUT-1727 (format 39): how often a fee is charged and the client book an office fee bills.
  agrs: { agreementDate: 'string', amountMinor: 'bigint', awardedAmountMinor: 'bigint|null', billingDay: 'null|number', cancelEffectiveDate: 'null|string', cancelEffectiveMonth: 'null|string', cancelledAt: 'Date|null', commissionRateBasisPoints: 'null|number', createdAt: 'Date', currency: 'string', customerId: 'string', description: 'null|string', endMonth: 'null|string', finalMonth: 'null|string', grossMinor: 'bigint', id: 'string', intervalMonths: 'number', netMinor: 'bigint', officeClientId: 'null|string', organizationId: 'string', outcome: 'null|string', outcomeDate: 'null|string', outcomeNote: 'null|string', outcomeRecordedAt: 'Date|null', paymentTerms: 'string', pricingBasis: 'string', projectId: 'string', startMonth: 'null|string', status: 'string', type: 'string', updatedAt: 'Date', upfrontTreatment: 'null|string', vatMinor: 'bigint', vatRateBasisPoints: 'number', vatTreatment: 'string', version: 'number' },
  // MUT-444's `releasedAt` (set only once a row is released) first shows here with MUT-643's refund fixture; no shape change.
  allocs: { amountMinor: 'bigint', createdAt: 'Date', id: 'string', organizationId: 'string', paymentId: 'string', receivableId: 'string', releasedAt: 'Date' },
  charges: { agreementId: 'string', amountMinor: 'bigint', chargeDate: 'string', createdAt: 'Date', grossMinor: 'bigint', id: 'string', netMinor: 'bigint', organizationId: 'string', postedAt: 'Date', rateBasisPoints: 'number', receivableId: 'string', serviceMonth: 'string', vatMinor: 'bigint', vatTreatment: 'string', version: 'number' },
  convs: { amountMinor: 'bigint', createdAt: 'Date', createdByUserId: 'string', currency: 'string', deletedAt: 'Date|null', id: 'string', notes: 'null|string', occurredOn: 'string', organizationId: 'string', toAmountMinor: 'bigint', toCurrency: 'string', updatedAt: 'Date', version: 'number' },
  counters: { '(value)': 'number' },
  credits: { amountMinor: 'bigint', createdAt: 'Date', effectiveDate: 'string', id: 'string', netMinor: 'bigint', organizationId: 'string', reason: 'string', reasonCode: 'null|string', receivableId: 'string', requestId: 'null|string', vatMinor: 'bigint' },
  // MUT-1621 (format 33): a customer's kind and contact name.
  custs: { address: 'null|string', archivedAt: 'Date|null', contactName: 'null|string', country: 'null|string', createdAt: 'Date', documentsPreference: 'null|string', email: 'null|string', id: 'string', kind: 'string', name: 'string', notes: 'null|string', organizationId: 'string', phone: 'null|string', status: 'string', taxId: 'null|string', updatedAt: 'Date', vatTreatment: 'null|string', version: 'number' },
  expCats: { archivedAt: 'Date|null', color: 'null|string', createdAt: 'Date', groupKey: 'null|string', id: 'string', name: 'string', organizationId: 'string', updatedAt: 'Date', version: 'number' },
  expGroups: { createdAt: 'Date', createdByUserId: 'string', deletedAt: 'Date|null', endOn: 'null|string', id: 'string', name: 'string', notes: 'null|string', organizationId: 'string', startOn: 'string', updatedAt: 'Date', version: 'number' },
  expReceipts: { approved: 'null|object', approvedAt: 'Date|null', approvedByUserId: 'null|string', completedAt: 'Date|null', createdAt: 'Date', deletedAt: 'Date|null', expenseId: 'null|string', filename: 'string', filingStatus: 'string', id: 'string', mimeType: 'string', organizationId: 'string', receivedOn: 'string', requestId: 'null|string', sizeBytes: 'number', status: 'string', storageKey: 'string', suggested: 'null|object', uploadedByUserId: 'string', version: 'number' },
  exps: { allocationNumber: 'null|string', amountMinor: 'bigint', categoryId: 'null|string', createdAt: 'Date', createdByUserId: 'string', currency: 'string', customerId: 'null|string', deletedAt: 'Date|null', id: 'string', netMinor: 'bigint|null', notes: 'null|string', occurredOn: 'string', occurredTime: 'null|string', organizationId: 'string', projectId: 'null|string', title: 'null|string', updatedAt: 'Date', vatMinor: 'bigint|null', vatRateBasisPoints: 'null|number', vatTreatment: 'null|string', vendor: 'null|string', vendorId: 'null|string', version: 'number' },
  files: { completedAt: 'Date|null', createdAt: 'Date', customerId: 'string', deletedAt: 'Date|null', filename: 'string', id: 'string', invoiceDate: 'null|string', invoiceNumber: 'null|string', kind: 'string', mimeType: 'string', organizationId: 'string', paymentId: 'null|string', projectId: 'null|string', requestId: 'null|string', sizeBytes: 'number', status: 'string', storageKey: 'string', uploadedByKeyId: 'null|string' },
  groupMarks: { createdAt: 'Date', expenseId: 'string', groupId: 'string', mode: 'string', organizationId: 'string', updatedAt: 'Date' },
  inbox: { amountMinor: 'bigint', captureSource: 'null|string', createdAt: 'Date', currency: 'string', id: 'string', kind: 'string', note: 'null|string', occurredOn: 'string', updatedAt: 'Date', userId: 'string', version: 'number' },
  insts: { agreementId: 'string', amountMinor: 'bigint', dueDateOverride: 'null|string', grossMinor: 'bigint', id: 'string', isCommission: 'boolean', label: 'string', netMinor: 'bigint', organizationId: 'string', paymentTerms: 'string', position: 'number', postedAt: 'Date|null', postingDate: 'null|string', rateBasisPoints: 'number', receivableId: 'null|string', triggerDate: 'null|string', triggerType: 'string', vatMinor: 'bigint', vatTreatment: 'string', version: 'number', voidedAt: 'Date|null' },
  ints: { connectedAt: 'Date', connectedByApiKeyId: 'string', delegationEnabledAt: 'Date|null', delegationEnabledBy: 'null|string', disconnectedAt: 'Date|null', displayName: 'string', externalTenantId: 'string', id: 'string', organizationId: 'string', provider: 'string', returnHosts: 'array', status: 'string' },
  members: { createdAt: 'Date', organizationId: 'string', role: 'string', userId: 'string' },
  orgs: { addressCountry: 'null|string', addressLine1: 'null|string', city: 'null|string', createdAt: 'Date', defaultCurrency: 'string', id: 'string', memberSyncAt: 'Date|null', moneyOwnerMtb3aAt: 'Date|null', name: 'string', ownerUserId: 'string', personalOwnerUserId: 'null|string', postalCode: 'null|string', profileType: 'string', slug: 'string', timezone: 'string', version: 'number' },
  // MUT-1443 (format 34): cheques on their payments (the account whole: the receipt and the uniform file print it).
  // MUT-1825 (format 40): a typed bank name. MUT-2057 (format 45): the return (day, reason, note, bank fee, fee expense).
  cheques: { account: 'string', amountMinor: 'bigint', bankCode: 'string', bankFeeCurrency: 'null|string', bankFeeMinor: 'bigint|null', bankName: 'null|string', billPaymentId: 'null|string', branch: 'string', bundleId: 'null|string', createdAt: 'Date', createdByUserId: 'null|string', currency: 'string', direction: 'string', drawerName: 'null|string', expenseId: 'null|string', feeExpenseId: 'null|string', handedOn: 'string', id: 'string', imageFileId: 'null|string', maturityOn: 'string', number: 'string', organizationId: 'string', payeeName: 'null|string', paymentId: 'null|string', previousState: 'null|string', readId: 'null|string', returnReasonCode: 'null|string', returnReasonNote: 'null|string', returnedOn: 'null|string', state: 'string', stateOn: 'string', updatedAt: 'Date', version: 'number' },
  // MUT-1472 (format 31): a profile's cards and bank accounts, last 4 digits only. MUT-1606 (format 32): the printed account's transfer details. MUT-1639 (format 35): a card's issuer. MUT-2088 (format 42): the chosen statement day.
  paymentAccounts: { accountNumber: 'null|string', archivedAt: 'Date|null', bankCode: 'null|string', bankName: 'null|string', branchCode: 'null|string', createdAt: 'Date', createdByUserId: 'null|string', currency: 'null|string', holderName: 'null|string', iban: 'null|string', id: 'string', isDefault: 'boolean', issuer: 'null|string', kind: 'string', label: 'null|string', onDocuments: 'boolean', organizationId: 'string', statementDay: 'null|number', tail: 'string', updatedAt: 'Date', version: 'number' },
  pays: { allocatedMinor: 'bigint', amountMinor: 'bigint', captureSource: 'null|string', clientRequestKey: 'null|string', createdAt: 'Date', createdByUserId: 'null|string', currency: 'string', customerId: 'string', id: 'string', method: 'string', moneyKind: 'string', notForInvoice: 'boolean', notes: 'null|string', number: 'string', organizationId: 'string', origin: 'string', payer: 'string', projectId: 'null|string', receivedOn: 'string', reference: 'null|string', receiptNumber: 'null|string', replacesPaymentId: 'null|string', requestId: 'null|string', reversalReason: 'null|string', reversalReasonCode: 'null|string', reversedAt: 'Date|null', status: 'string', updatedAt: 'Date', version: 'number' },
  people: { accountantAt: 'Date|null', booksCheckWindow: 'null|string', businessAt: 'Date|null', closure: 'null|object', createdAt: 'Date', displayName: 'string', email: 'string', emailVerifiedAt: 'Date|null', failedSignIns: 'number', getStartedDismissedAt: 'Date|null', id: 'string', lastSignInAt: 'Date|null', locale: 'string', lockedUntil: 'Date|null', malafatSuggestions: 'null|object', monthlySummaryMail: 'null|string', offerMail: 'null|string', operatorAt: 'Date|null', passwordChangedAt: 'Date', passwordChosen: 'boolean', passwordHash: 'null|string', phone: 'null|string', privateChosenAt: 'Date|null', signedUpVia: 'null|string', status: 'string', trialPrompt: 'null|object', updatedAt: 'Date' },
  // MUT-1456 (format 30): no customer or currency on a project, and its dates and notes.
  // MUT-2612 (format 52): whether a project is a matter.
  projs: { archivedAt: 'Date|null', createdAt: 'Date', currency: 'null|string', customerId: 'null|string', endOn: 'null|string', id: 'string', isMatter: 'boolean', name: 'string', notes: 'null|string', organizationId: 'string', startOn: 'null|string', status: 'string', updatedAt: 'Date', vatTreatment: 'null|string', version: 'number' },
  // MUT-1456 (format 46): which project each group became.
  groupProjects: { groupId: 'string', migratedAt: 'Date', organizationId: 'string', projectId: 'string' },
  // MUT-1515 (format 47): budgets, their lines, each line's history, and a moved financial year.
  budgets: { approvedAt: 'Date|null', approvedByUserId: 'null|string', createdAt: 'Date', fiscalYear: 'number', id: 'string', organizationId: 'string', preparedByUserId: 'null|string', startMonth: 'number', status: 'string', updatedAt: 'Date', version: 'number' },
  budgetLines: { amounts: 'object', budgetId: 'string', categoryId: 'null|string', changedAt: 'Date|null', changedByOffice: 'boolean', changedByUserId: 'null|string', createdAt: 'Date', createdByOffice: 'boolean', createdByUserId: 'string', currency: 'string', customerId: 'null|string', deletedAt: 'Date|null', direction: 'string', endedFrom: 'null|string', id: 'string', name: 'null|string', organizationId: 'string', projectId: 'null|string', source: 'string', transferProfileId: 'null|string', updatedAt: 'Date', version: 'number' },
  budgetLineChanges: { after: 'object', at: 'Date', before: 'object', byOffice: 'boolean', id: 'string', lineId: 'string', organizationId: 'string', userId: 'string' },
  budgetSettings: { fiscalYearStartMonth: 'number', organizationId: 'string' },
  // MUT-2456 (format 48): goals, and the money set aside (what was typed, when in another currency). MUT-2458 (format 50): the last day the money was said to be there.
  savingsGoals: { boughtExpenseId: 'null|string', boughtRate: 'null|object', closedAt: 'Date|null', createdAt: 'Date', currency: 'string', id: 'string', kind: 'string', monthlyMinor: 'bigint|null', name: 'string', openingMinor: 'bigint', organizationId: 'string', planFrom: 'string', position: 'number', status: 'string', stillSetAsideOn: 'null|string', targetDate: 'null|string', targetMinor: 'bigint', updatedAt: 'Date', version: 'number' },
  // MUT-2452 (format 49): what the person took from their businesses.
  ownWithdrawals: { amountMinor: 'bigint', createdAt: 'Date', currency: 'string', id: 'string', note: 'null|string', noteFrom: 'null|string', occurredOn: 'string', organizationId: 'string', personUserId: 'string', updatedAt: 'Date', version: 'number' },
  // MUT-2462 (format 51): what comes in and goes out regularly. MUT-2622 (format 53): money in asked about month by month, and each answer.
  regularMonths: { createdAt: 'Date', id: 'string', itemId: 'string', madeMoney: 'boolean', month: 'string', organizationId: 'string', paymentId: 'null|string', state: 'string', withdrawalId: 'null|string' },
  regularItems: { amountMinor: 'bigint|null', businessId: 'null|string', categoryId: 'null|string', createdAt: 'Date', currency: 'string', customerId: 'null|string', endMonth: 'null|string', id: 'string', intervalMonths: 'number', kind: 'string', moneyKind: 'null|string', name: 'null|string', organizationId: 'string', payDay: 'null|number', startMonth: 'string', suggestionKey: 'null|string', updatedAt: 'Date', upToMinor: 'bigint|null', vendorId: 'null|string', version: 'number' },
  savingsGoalEntries: { amountMinor: 'bigint', createdAt: 'Date', goalId: 'string', id: 'string', kind: 'string', occurredOn: 'string', organizationId: 'string', original: 'null|object' },
  props: { agreedAmountMinor: 'bigint|null', agreementId: 'null|string', agreementType: 'string', clientApprovalNote: 'null|string', clientApprovedOn: 'null|string', commissionRateBasisPoints: 'null|number', createdAt: 'Date', currency: 'string', customerId: 'string', draft: 'null|object', id: 'string', note: 'null|string', organizationId: 'string', pricingBasis: 'string', projectId: 'string', proposedAmountMinor: 'bigint', proposedOn: 'string', requestId: 'null|string', status: 'string', updatedAt: 'Date', upfrontTreatment: 'null|string', version: 'number', withdrawnAt: 'Date|null', withdrawnReason: 'null|string' },
  rates: { createdAt: 'Date', effectiveFrom: 'string', id: 'string', organizationId: 'string', rateBasisPoints: 'number' },
  recs: { agreementId: 'null|string', createdAt: 'Date', createdByUserId: 'null|string', creditedMinor: 'bigint', currency: 'string', customerId: 'string', deletedAt: 'Date|null', dueDate: 'string', grossMinor: 'bigint', id: 'string', netMinor: 'bigint', notForInvoice: 'boolean', number: 'string', organizationId: 'string', origin: 'string', originId: 'null|string', paidMinor: 'bigint', postedAt: 'Date', postingDate: 'string', pricesIncludeVat: 'boolean|null', projectId: 'null|string', status: 'string', title: 'null|string', vatMinor: 'bigint', vatRateBasisPoints: 'number', vatTreatment: 'string', version: 'number' },
  refs: { createdAt: 'Date', entityId: 'string', entityType: 'string', externalId: 'string', id: 'string', organizationId: 'string', provider: 'string' },
  supps: { agreementId: 'string', amountMinor: 'bigint', appliedGrossMinor: 'bigint|null', createdAt: 'Date', creditedMinor: 'bigint', description: 'null|string', distribution: 'string', effectiveDate: 'string', id: 'string', organizationId: 'string', reasonCode: 'null|string', requestId: 'null|string', resultingAmountMinor: 'bigint' },
  vendorNames: { createdAt: 'Date', id: 'string', name: 'string', nameKey: 'string', organizationId: 'string', vendorId: 'string' },
  refunds: { amountMinor: 'bigint', createdAt: 'Date', createdByUserId: 'string', currency: 'string', customerId: 'string', id: 'string', issuedDocumentId: 'string', method: 'string', organizationId: 'string', reference: 'null|string', refundedOn: 'string', requestId: 'null|string', sources: 'array' },
  // MUT-2890 (format 54): a supplier's country.
  vendors: { canonicalName: 'string', country: 'null|string', createdAt: 'Date', email: 'null|string', id: 'string', lastCategoryId: 'null|string', lastCurrency: 'null|string', lastUsedAt: 'Date', lastVatRateBasisPoints: 'null|number', lastVatTreatment: 'null|string', organizationId: 'string', phone: 'null|string', registrationNo: 'null|string', updatedAt: 'Date', version: 'number' },
  versions: { agreementId: 'string', billingDay: 'number', createdAt: 'Date', effectiveMonth: 'string', endMonth: 'null|string', grossMinor: 'bigint', id: 'string', monthlyAmountMinor: 'bigint', netMinor: 'bigint', organizationId: 'string', paymentTerms: 'string', pricingBasis: 'string', rateBasisPoints: 'number', reason: 'string', requestId: 'null|string', vatMinor: 'bigint', vatTreatment: 'string', version: 'number' },
};

function kindOf(value: unknown): string {
  if (value === null) return 'null';
  if (value instanceof Date) return 'Date';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'object') return 'object';
  return typeof value;
}

/** Field name → every kind it takes across the map's records, sorted, so order never depends on insertion. */
function fingerprintOf(records: Iterable<unknown>): Fingerprint {
  const kinds: Record<string, Set<string>> = {};
  for (const record of records) {
    if (record === null || typeof record !== 'object' || record instanceof Date) {
      (kinds['(value)'] ??= new Set()).add(kindOf(record));
      continue;
    }
    for (const [field, value] of Object.entries(record)) (kinds[field] ??= new Set()).add(kindOf(value));
  }
  return Object.fromEntries(Object.keys(kinds).sort().map((field) => [field, [...kinds[field]!].sort().join('|')]));
}

describe('records file format fingerprint (D1, every map)', () => {
  it('has a case for every map the snapshot persists', async () => {
    const maps = (await storeWithEveryRecord()).snapshot().maps;
    expect(Object.keys(maps).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it('fills every map in the fixture, so no fingerprint is computed from nothing', async () => {
    const maps = (await storeWithEveryRecord()).snapshot().maps as unknown as Record<string, Map<string, unknown>>;
    const empty = Object.keys(maps).filter((key) => maps[key]!.size === 0);
    expect(empty).toEqual([]);
  });

  it('sees every field with a value at least once, so a kind change in a usually-empty field fails too (review D10)', async () => {
    const maps = (await storeWithEveryRecord()).snapshot().maps as unknown as Record<string, Map<string, unknown>>;
    const onlyNull = Object.keys(maps).flatMap((key) => Object.entries(fingerprintOf(maps[key]!.values())).filter(([, kinds]) => kinds === 'null').map(([field]) => `${key}.${field}`));
    expect(onlyNull).toEqual([]);
  });

  it.each(Object.keys(EXPECTED).sort())('%s matches the checked-in fingerprint', async (key) => {
    const maps = (await storeWithEveryRecord()).snapshot().maps as unknown as Record<string, Map<string, unknown>>;
    expect(fingerprintOf(maps[key]!.values())).toEqual(EXPECTED[key]);
  });
});
