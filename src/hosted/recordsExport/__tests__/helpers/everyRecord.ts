import { composeDocument } from '../../../../../server/src/issuing/compose.js';
import { IL_PACK } from '../../../../../server/src/jurisdictions/il/index.js';
import { MemoryLedgerStore } from '../../../../../server/src/repositories/memory.js';
import type { IssueDocumentInput } from '../../../../../server/src/repositories/ports.js';

/**
 * A store with at least one record in every map of `LocalSnapshotMaps`
 * (MUT-287, eng review R3), for the snapshot fingerprint test. Every record
 * comes from the store's own repository methods, never a hand-built object,
 * at fixed dates and in a fixed order, so the same fields are present with
 * the same kinds on every run. Each step names the map(s) it fills.
 */
const AT = new Date('2026-10-01T08:00:00.000Z');
const LATER = new Date('2026-10-05T08:00:00.000Z');

export async function storeWithEveryRecord(): Promise<MemoryLedgerStore> {
  const store = new MemoryLedgerStore();

  // orgs, people, members: a person with their personal profile
  const { user } = await store.users.create({
    email: 'rana@studio.ps',
    displayName: 'Rana Saleh',
    passwordHash: null,
    locale: 'en',
    personal: { name: 'Personal', slug: 'personal-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: AT,
  });
  const [membership] = await store.memberships.listByUser(user.id);
  if (!membership) throw new Error('the fixture person has no profile');
  const org = membership.organizationId;

  // orgs (MUT-300, MUT-960): two owned Business profiles, one whose owner's team is on (the firm request is retired)
  const audit = { actorId: user.id, requestId: null };
  for (const slug of ['studio-requested', 'studio-firm']) {
    const owned = await store.organizations.createOwned(user.id, { name: 'Studio', slug, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: AT, address: { line1: '12 Rukab St', city: 'Ramallah', postalCode: 'P600', country: 'PS' } }, 6, audit);
    if (owned.kind !== 'created') throw new Error('the fixture person is at the owned-profile cap');
    if (slug === 'studio-firm') await store.organizations.setTeam(owned.organization.id, { enabled: true, ownerUserIds: [] }, LATER, audit);
  }

  // ints: a Malafat connection
  const integration = await store.integrations.connect({ organizationId: org, provider: 'MALAFAT', externalTenantId: 'tenant-1', displayName: 'Haddad Law', connectedByApiKeyId: 'key-1', at: AT });
  // MUT-593: the per-firm delegation switch, on (a device never sets it; the fixture fills every nullable field once).
  await store.integrations.setDelegation({ id: integration.id, enabled: true, by: user.id, at: AT, audit: [] });
  // MUT-594: and its members synced from Malafat (memberSyncAt; the fixture fills every nullable field once).
  await store.externalIdentities.syncMembers({ organizationId: org, tenantId: 'tenant-1', members: [], at: AT, audit: [] });
  // MUT-1899: the operator's money switch, on (a device never sets it; the fixture fills every nullable field once).
  await store.organizations.setMoneyOwnerMtb3a({ id: org, enabled: true, at: AT, audit: [] });

  // custs, projs, refs: a client and a matter, each linked to its Malafat id
  const customer = await store.customers.create({ organizationId: org, name: 'Ramallah Bakery', email: null, phone: null, notes: null }, AT);
  const project = await store.projects.create({ organizationId: org, customerId: customer.id, name: 'Menu design', currency: 'ILS' }, AT);
  await store.externalReferences.link({ organizationId: org, provider: 'MALAFAT', externalId: 'mal-customer-1', entityType: 'CUSTOMER', entityId: customer.id }, AT);

  // rates: a VAT rate
  await store.vatRates.upsert(org, 1700, '2026-01-01', AT);

  // agrs, insts, recs: a fixed agreement with one posted installment
  const fixed = await store.agreements.create(
    {
      organizationId: org, projectId: project.id, customerId: customer.id, type: 'FIXED', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE',
      vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, amountMinor: 90_000n, netMinor: 90_000n, vatMinor: 0n, grossMinor: 90_000n,
      agreementDate: '2026-10-01', description: 'Menu design', paymentTerms: 'IMMEDIATE', startMonth: null, billingDay: null, endMonth: null,
      installments: [
        { position: 1, label: 'First half', amountMinor: 45_000n, netMinor: 45_000n, vatMinor: 0n, grossMinor: 45_000n, vatTreatment: 'OUT_OF_SCOPE', rateBasisPoints: 0, triggerType: 'IMMEDIATE', triggerDate: null, paymentTerms: 'IMMEDIATE', dueDateOverride: null },
        { position: 2, label: 'Second half', amountMinor: 45_000n, netMinor: 45_000n, vatMinor: 0n, grossMinor: 45_000n, vatTreatment: 'OUT_OF_SCOPE', rateBasisPoints: 0, triggerType: 'MANUAL', triggerDate: null, paymentTerms: 'IMMEDIATE', dueDateOverride: null },
      ],
    },
    AT,
  );
  const posted = await store.agreements.postInstallment(org, fixed.installments[0]!.id, { postingDate: '2026-10-01', dueDate: '2026-10-01', at: AT });
  if (!posted) throw new Error('the fixture installment did not post');

  // supps: a supplement on the fixed agreement
  await store.agreements.applySupplement(
    org,
    fixed.agreement.id,
    {
      supplement: { amountMinor: 10_000n, description: 'Extra page', effectiveDate: '2026-10-02', distribution: 'LAST_UNPOSTED', requestId: null },
      installmentUpdates: [{ id: fixed.installments[1]!.id, amountMinor: 55_000n, netMinor: 55_000n, vatMinor: 0n, grossMinor: 55_000n }],
      newInstallments: [],
      totals: { amountMinor: 100_000n, netMinor: 100_000n, vatMinor: 0n, grossMinor: 100_000n },
      expectedVersion: fixed.agreement.version,
    },
    AT,
  );

  // charges, versions: a retainer with a version and a posted monthly charge
  const retainer = await store.agreements.create(
    {
      organizationId: org, projectId: project.id, customerId: customer.id, type: 'RECURRING', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE',
      vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, amountMinor: 20_000n, netMinor: 20_000n, vatMinor: 0n, grossMinor: 20_000n,
      agreementDate: '2026-10-01', description: 'Monthly support', paymentTerms: 'EOM', startMonth: '2026-10', billingDay: 1, endMonth: null, installments: [],
    },
    AT,
  );
  await store.agreements.appendVersion(
    {
      organizationId: org, agreementId: retainer.agreement.id, version: 2, effectiveMonth: '2026-11', monthlyAmountMinor: 25_000n, netMinor: 25_000n, vatMinor: 0n,
      grossMinor: 25_000n, pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'OUT_OF_SCOPE', rateBasisPoints: 0, billingDay: 1, paymentTerms: 'EOM', endMonth: null,
      reason: 'New scope', requestId: null, expectedAgreementVersion: retainer.agreement.version,
    },
    AT,
  );
  await store.agreements.createPostedCharge(
    {
      organizationId: org, agreementId: retainer.agreement.id, customerId: customer.id, projectId: project.id, currency: 'ILS', serviceMonth: '2026-10',
      chargeDate: '2026-10-01', amountMinor: 20_000n, netMinor: 20_000n, vatMinor: 0n, grossMinor: 20_000n, vatTreatment: 'OUT_OF_SCOPE', rateBasisPoints: 0, dueDate: '2026-10-31',
    },
    AT,
  );

  // pays, allocs, counters: part of the installment paid
  await store.payments.create(
    {
      organizationId: org, customerId: customer.id, projectId: project.id, currency: 'ILS', amountMinor: 20_000n, receivedOn: '2026-10-03', method: 'BANK',
      reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null,
      // pays.clientRequestKey: the phone's retry key (MUT-709)
      clientRequestKey: 'k'.repeat(64),
      allocations: [{ receivableId: posted.receivable.id, amountMinor: 20_000n }],
    },
    LATER,
  );

  // pays.receiptNumber: a payment Malafat recorded with its legal receipt's number (MUT-481; person-made ones never carry one)
  const receipted = await store.payments.create(
    {
      organizationId: org, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 1_000n, receivedOn: '2026-10-04', method: 'BANK',
      reference: 'TR-77', receiptNumber: '2041', notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null,
      allocations: [],
    },
    LATER,
  );
  // pays.reversalReasonCode: Malafat corrected it in one step (MUT-443), so the original carries the reason's code
  await store.payments.correct(org, receipted.payment.id, {
    expectedVersion: receipted.payment.version, reason: 'ENTERED_BY_MISTAKE', reasonCode: 'ENTERED_BY_MISTAKE',
    replacement: { organizationId: org, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 900n, receivedOn: '2026-10-04', method: 'BANK', reference: 'TR-77', receiptNumber: '2041', notes: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] },
  }, LATER);

  // credits: a credit note on what is left
  await store.receivables.credit(org, posted.receivable.id, { amountMinor: 5_000n, netMinor: 5_000n, vatMinor: 0n, reason: 'Discount', effectiveDate: '2026-10-04', requestId: null }, LATER);

  // supps (REDUCTION), credits with a reason code: the fee lowered by a credit on what is still left (MUT-480)
  const lowering = (await store.agreements.getById(org, fixed.agreement.id))!;
  const creditedLine = (await store.receivables.getById(org, posted.receivable.id))!;
  const reduced = await store.agreements.reduce(
    org,
    lowering.id,
    {
      expectedVersion: lowering.version,
      installmentUpdates: [],
      voids: [],
      receivables: [{ id: creditedLine.id, version: creditedLine.version }],
      credits: [{ receivableId: creditedLine.id, amountMinor: 1_000n, netMinor: 1_000n, vatMinor: 0n }],
      credit: { reason: 'Loyal client', reasonCode: 'GOODWILL', effectiveDate: '2026-10-05', requestId: null },
      supplement: { amountMinor: 0n, description: 'Loyal client', effectiveDate: '2026-10-05', distribution: 'REDUCTION', requestId: null, reasonCode: 'GOODWILL', appliedGrossMinor: 1_000n, creditedMinor: 1_000n },
      totals: { amountMinor: lowering.amountMinor, netMinor: lowering.netMinor, vatMinor: lowering.vatMinor, grossMinor: lowering.grossMinor },
    },
    LATER,
  );
  if (reduced.kind !== 'updated') throw new Error(`the fixture reduction was ${reduced.kind}`);

  // props: a fee proposal on a second matter (one open proposal per matter)
  const second = await store.projects.create({ organizationId: org, customerId: customer.id, name: 'Logo', currency: 'ILS' }, AT);
  await store.feeProposals.create(
    {
      organizationId: org, projectId: second.id, customerId: customer.id, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', proposedAmountMinor: 30_000n, proposedOn: '2026-10-02', note: null, requestId: null,
      // MUT-479: a retainer proposal with its draft
      agreementType: 'RECURRING',
      draft: { schemaVersion: 1, kind: 'RETAINER', monthlyAmount: '300.00', pricingBasis: 'VAT_EXCLUSIVE', startMonth: '2026-11', billingDay: 1, paymentTerms: 'EOM', description: 'Monthly logo work' },
    },
    AT,
  );

  // files: a READY document
  const document = await store.attachments.create(
    { organizationId: org, kind: 'INVOICE', filename: 'invoice-014.pdf', mimeType: 'application/pdf', sizeBytes: 1024, customerId: customer.id, projectId: null, paymentId: null, invoiceNumber: 'INV-014', invoiceDate: '2026-10-01', uploadedByKeyId: 'key-1', requestId: null },
    AT,
  );
  await store.attachments.setKey(org, document.id, `org/${org}/attachments/${document.id}`);
  await store.attachments.complete(org, document.id, AT);

  // expCats, exps, expReceipts, vendors, vendorNames: a categorized expense at a saved vendor (with an alias), with a READY receipt
  const category = await store.expenseCategories.create(org, { name: 'Travel', color: null, groupKey: 'vehicles' }, AT); // MUT-2136 (format 43): a chosen group
  const vendor = (await store.vendors.resolve({ organizationId: org, name: 'Yellow Cab', registrationNo: '516667276', phone: '+972 2 555 0100', email: 'billing@yellowcab.test', country: 'CY' }, AT))!;
  await store.vendors.resolve({ organizationId: org, name: 'Yellow Taxi', registrationNo: '51-666-7276' }, AT);
  await store.vendors.resolve({ organizationId: org, name: 'Corner Shop' }, AT);
  const expense = await store.expenses.create(
    { organizationId: org, occurredOn: '2026-10-02', amountMinor: 4_500n, currency: 'ILS', title: 'Taxi', vendor: 'Yellow Cab', vendorId: vendor.id, categoryId: category.id, customerId: customer.id, projectId: project.id, notes: null, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700, netMinor: 3_846n, vatMinor: 654n, allocationNumber: '304512876', occurredTime: '14:32', createdByUserId: user.id },
    AT,
  );
  // MUT-303: the vendor remembers the expense's currency and VAT.
  await store.vendors.touch(org, vendor.id, { categoryId: category.id, currency: 'ILS', vat: { set: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } } }, AT);
  const receipt = await store.expenseReceipts.create({ organizationId: org, expenseId: expense.id, filename: 'taxi.pdf', mimeType: 'application/pdf', sizeBytes: 512, receivedOn: '2026-10-02', uploadedByUserId: user.id, requestId: null }, AT);
  await store.expenseReceipts.setKey(org, receipt.id, `org/${org}/expense-receipts/${receipt.id}`);
  await store.expenseReceipts.complete(org, receipt.id, AT);

  // expReceipts (MUT-255): a library receipt with a reader's suggestion, approved into its own expense
  const scanned = await store.expenseReceipts.create(
    { organizationId: org, expenseId: null, filename: 'cafe.jpg', mimeType: 'image/jpeg', sizeBytes: 2048, receivedOn: '2026-10-02', suggested: { readerVersion: 'phone-1.0', totalMinor: { value: '1500', source: 'ocr', confidence: 0.9 } }, uploadedByUserId: user.id, requestId: null },
    AT,
  );
  await store.expenseReceipts.setKey(org, scanned.id, `org/${org}/expense-receipts/${scanned.id}`);
  await store.expenseReceipts.complete(org, scanned.id, AT);
  await store.expenseReceipts.fileAsExpense(
    {
      organizationId: org,
      receiptId: scanned.id,
      userId: user.id,
      expense: { organizationId: org, occurredOn: '2026-10-02', amountMinor: 1_500n, currency: 'ILS', title: null, vendor: 'Cafe', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: user.id },
      approved: { occurredOn: '2026-10-02', amountMinor: '1500', currency: 'ILS', vendor: 'Cafe', categoryId: null },
    },
    AT,
  );

  // budgets (MUT-1515, format 47): an approved budget someone else prepared, on a moved financial year: a line renamed and changed by
  // the accountant, a customer's line that was ended, one deleted, and a transfer to another profile.
  await store.budgets.setFiscalStart(org, 4, AT);
  const actor = { userId: user.id, office: false };
  const planned = { direction: 'OUT' as const, name: null, currency: 'ILS', amounts: { '2026-10': 110_000n, '2026-11': 110_000n }, categoryId: null, customerId: null, projectId: null, transferProfileId: null, source: 'TYPED' as const };
  const budgeted = await store.budgets.create({ organizationId: org, fiscalYear: 2026, startMonth: 4, preparedByUserId: user.id, actor, cap: null, lines: [{ ...planned, categoryId: category.id, projectId: project.id }, { ...planned, direction: 'IN', customerId: customer.id }, { ...planned, currency: 'USD' }, { ...planned, direction: 'TRANSFER', transferProfileId: '00000000-0000-4000-8000-0000000000b1' }] }, AT);
  if (budgeted.kind !== 'created') throw new Error('the fixture budget was not created');
  const [fuelLine, incomeLine, dollarLine] = budgeted.lines;
  await store.budgets.updateLine(org, fuelLine!.id, 1, { name: 'Fuel', amounts: { '2026-10': 110_000n, '2026-11': 130_000n } }, { ...actor, office: true }, LATER);
  await store.budgets.setStatus(org, budgeted.budget.id, 1, 'APPROVED', user.id, LATER);
  await store.budgets.removeLines(org, [incomeLine!.id], '2026-11', actor, LATER);
  await store.budgets.removeLines(org, [dollarLine!.id], null, actor, LATER);
  const next = await store.budgets.create({ organizationId: org, fiscalYear: 2027, startMonth: 4, preparedByUserId: null, actor, cap: null, lines: [] }, AT);
  if (next.kind !== 'created') throw new Error('the fixture draft was not created');

  // savingsGoals, savingsGoalEntries (MUT-2456, format 48): a goal by a date with an amount typed in dollars, and one by a
  // monthly amount that bought the expense, at a rate.
  const goal = { name: 'Istanbul', kind: 'TRIP' as const, currency: 'ILS', targetMinor: 700_000n, openingMinor: 340_000n, targetDate: '2027-08-15', monthlyMinor: null, planFrom: '2026-10' };
  const goalRate = { rate: '0.27000000', rateSource: 'ECB' as const, rateDate: '2026-10-01' };
  const saving = await store.savingsGoals.create(org, goal, AT);
  await store.savingsGoals.addEntry(org, saving.id, { kind: 'MONTH', amountMinor: 45_000n, occurredOn: '2026-10-02', original: null }, AT);
  await store.savingsGoals.addEntry(org, saving.id, { kind: 'ADD', amountMinor: 37_037n, occurredOn: '2026-10-03', original: { currency: 'USD', amountMinor: 10_000n, ...goalRate } }, LATER);
  // MUT-2458 (format 50): a skipped month, and the day the money was said to be there.
  await store.savingsGoals.addEntry(org, saving.id, { kind: 'SKIP', amountMinor: 0n, occurredOn: '2026-11-02', original: null }, LATER);
  await store.savingsGoals.update(org, saving.id, 1, { stillSetAsideOn: '2026-11-02' }, LATER);
  const boughtGoal = await store.savingsGoals.create(org, { ...goal, targetDate: null, monthlyMinor: 5_000n }, LATER);
  await store.savingsGoals.buy(org, boughtGoal.id, 1, { expenseId: expense.id, rate: goalRate }, LATER);

  // regularItems (MUT-2462, format 51): a range recognised by everything it can be, and a cost with nothing but its rhythm
  const regular = { currency: 'ILS', startMonth: '2026-10', categoryId: null, vendorId: null, customerId: null } as const;
  const anId = '00000000-0000-4000-8000-000000000001';
  await store.regularItems.create(org, { ...regular, kind: 'INCOME', name: 'Work', amountMinor: 0n, upToMinor: 900_000n, intervalMonths: 1, endMonth: '2027-10', categoryId: anId, vendorId: anId, customerId: anId, suggestionKey: 'income:other:ILS', moneyKind: 'SALARY', payDay: 31, businessId: anId }, AT);
  await store.regularItems.create(org, { ...regular, kind: 'COST', name: null, amountMinor: null, upToMinor: null, intervalMonths: 12, endMonth: null, suggestionKey: null }, LATER);

  // regularMonths (MUT-2622, format 53): a month the money came, one that was Pay yourself, one that did not
  const [asked] = await store.regularItems.list(org);
  const months = [['2026-10', 'RECEIVED', { paymentId: anId, withdrawalId: null }], ['2026-11', 'RECEIVED', { paymentId: null, withdrawalId: anId }], ['2026-12', 'NOT_RECEIVED', null]] as const;
  for (const [month, state, money] of months) {
    const claim = await store.regularItems.claimMonth(org, asked!.id, month, state, AT);
    if (money) await store.regularItems.settleMonth(org, claim!.record.id, { ...money, madeMoney: true });
  }
  // ...and what a received payment can say it is.
  const [received] = (await store.payments.list(org, { status: 'POSTED' }, { limit: 1, cursor: null })).items;
  await store.payments.describe(org, received!.id, { moneyKind: 'SALARY', payer: 'Clinic' }, AT);

  // ownWithdrawals (MUT-2452, format 49): one with a note written on You, one with none
  const withdrawal = { organizationId: org, personUserId: user.id, amountMinor: 1_000_000n, currency: 'ILS', occurredOn: '2026-10-01', note: 'October', noteFrom: 'YOU' as const };
  await store.ownWithdrawals.create(withdrawal, AT);
  await store.ownWithdrawals.create({ ...withdrawal, note: null, noteFrom: null }, LATER);

  // convs: a conversion
  await store.conversions.create({ organizationId: org, occurredOn: '2026-10-03', amountMinor: 10_000n, currency: 'USD', toAmountMinor: 36_500n, toCurrency: 'ILS', notes: null, createdByUserId: user.id }, AT);

  // expGroups, groupMarks: a trip group with one expense left out
  const group = await store.expenseGroups.create({ organizationId: org, name: 'Amman trip', startOn: '2026-10-01', endOn: '2026-10-05', notes: null, createdByUserId: user.id }, AT);
  await store.expenseGroups.setOverride(org, group.id, expense.id, 'excluded', AT);

  // projs: a project with no customer, dates and notes.
  const trip = await store.projects.create({ organizationId: org, customerId: null, name: 'Jordan trip', currency: null, startOn: '2026-10-01', endOn: '2026-10-05', notes: 'Amman' }, AT);
  // groupProjects (MUT-1456): nothing writes it since MUT-2470 deleted the groups step (the format keeps it, empty), so
  // this one row is built by hand, the only exception to "every record comes from the store". `snapshot()` hands out the
  // store's own maps and `restore` empties them before filling, so the row goes in through copies.
  const live = store.snapshot();
  const copies = Object.fromEntries(Object.entries(live.maps).map(([name, map]) => [name, new Map(map as Map<unknown, unknown>)])) as unknown as typeof live.maps;
  copies.groupProjects.set(group.id, { groupId: group.id, projectId: trip.id, organizationId: org, migratedAt: AT });
  store.restore({ formatVersion: live.formatVersion, maps: copies });

  // inbox: a captured, not yet filed entry
  await store.inboxEntries.create({ userId: user.id, kind: 'EXPENSE', amountMinor: 1_200n, currency: 'ILS', occurredOn: '2026-10-04', note: 'Parking', captureSource: null }, AT);

  // refunds (MUT-643): two paid invoice-receipts credited and refunded, one refund with a reference and one without
  for (const [n, reference] of [[1, 'RF-1'], [2, null]] as const) {
    const issue = (docType: 'TAX_INVOICE_RECEIPT' | 'CREDIT_NOTE', originalId: string | null, paidPart: IssueDocumentInput['paidPart']): IssueDocumentInput => ({
      organizationId: org, docType, documentDate: '2026-10-04', currency: 'ILS',
      composed: composeDocument({ pack: IL_PACK, docType, currency: 'ILS', documentDate: '2026-10-04', dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Sprint', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: 10_000n, discountMinor: 0n }] }),
      issuer: { legalName: 'Studio', vatId: '123456789', dealerType: 'COMPANY' }, customerId: customer.id, customer: { name: 'Client' }, language: 'en', style: 'PROFESSIONAL', ink: 'BLACK', notes: null,
      dueDate: null, originalId, paidPart, payment: docType === 'TAX_INVOICE_RECEIPT' ? { method: 'BANK', reference: null, receivedOn: '2026-10-04' } : null, appliesToDocumentId: null, fromEntry: null,
      allocationNumber: null, titlePrefix: docType, coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0', createdByUserId: user.id, requestKey: `refund-${n}-${docType}`, requestId: n === 1 ? 'req-refund' : null,
    });
    const paid = await store.issuing.issue(issue('TAX_INVOICE_RECEIPT', null, null), AT);
    if (paid.kind !== 'issued') throw new Error('the fixture invoice-receipt was not issued');
    const credited = await store.issuing.issue(issue('CREDIT_NOTE', paid.document.id, { mode: 'REFUND', refundedOn: '2026-10-04', method: 'BANK', reference }), AT);
    if (credited.kind !== 'issued' || !credited.document.refundId) throw new Error('the fixture credit note wrote no refund');
  }

  // paymentAccounts (MUT-1472): a labelled card, and an archived bank account with its bank code, added by nobody known
  await store.paymentAccounts.create({ organizationId: org, kind: 'CARD', label: 'Isracard', issuer: 'Isracard', tail: '4417', bankCode: null, currency: 'ILS', isDefault: true, createdByUserId: user.id }, AT);
  const bank = await store.paymentAccounts.create({ organizationId: org, kind: 'BANK', label: null, tail: '0042', bankCode: '12', currency: null, isDefault: false, createdByUserId: null }, AT);
  await store.paymentAccounts.update(org, bank.id, bank.version, { archived: true, statementDay: 5 }, LATER); // MUT-2088 (format 42): a chosen statement day
  // MUT-1606 (format 32): the account printed on invoices, with its full transfer details
  await store.paymentAccounts.create({ organizationId: org, kind: 'BANK', label: null, tail: '4417', bankCode: '12', currency: 'ILS', isDefault: true, createdByUserId: user.id, transfer: { bankName: 'Bank Hapoalim', branchCode: '532', accountNumber: '284417', holderName: 'Rana Saleh', iban: 'IL720125320000000284417' }, onDocuments: true }, AT);
  // cheques (MUT-1443, format 34): a Received paid by a post-dated cheque, with its drawer, deposited; and a bare one bounced
  const chequeFields = { number: '123', bankCode: '12', branch: '600', account: '987654', drawerName: 'Rana Saleh', payeeName: null, imageFileId: null, readId: null, handedOn: '2026-10-08', recordedOn: '2026-10-08', bundleId: null };
  const chequeIn = (await store.payments.create({ organizationId: org, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 1_500n, receivedOn: '2026-10-08', method: 'CHEQUE', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null, allocations: [], cheque: { ...chequeFields, bankName: 'Bank of Palestine', maturityOn: '2026-11-08' } }, AT)).payment;
  const deposited = (await store.cheques.forPayments(org, [chequeIn.id])).get(chequeIn.id)!;
  await store.cheques.setState(org, deposited.id, deposited.version, ['IN_HAND'], 'DEPOSITED', '2026-10-09', LATER);
  const bare = (await store.payments.create({ organizationId: org, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 900n, receivedOn: '2026-10-08', method: 'CHEQUE', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'CAPTURE', captureSource: null, allocations: [], cheque: { ...chequeFields, drawerName: null, maturityOn: '2026-10-08', bundleId: '00000000-0000-4000-8000-0000000000b1' } }, AT)).payment;
  const toBounce = (await store.cheques.forPayments(org, [bare.id])).get(bare.id)!;
  await store.cheques.bounce(org, toBounce.id, toBounce.version, '2026-10-10', LATER, null, { returnedOn: '2026-10-10', reasonCode: '01', reasonNote: 'No funds', fee: { amountMinor: 2_500n, currency: 'ILS' } });
  await store.cheques.setFeeExpense(org, toBounce.id, '00000000-0000-4000-8000-0000000000f1');

  await fillEveryNullableField(store, org, user.id, { customer: customer.id, project: project.id, posted: posted.receivable.id, fixed: fixed.agreement.id, retainer: retainer.agreement.id });
  return store;
}

/**
 * A second record of each kind with every optional field set once (review
 * D10): a field the fixture only ever leaves null fingerprints as just
 * 'null', and a kind change in it (a Date that became a string) would pass.
 * Each still comes from the store's own operations: archive, soft delete,
 * reverse, cancel, record an outcome, withdraw.
 */
async function fillEveryNullableField(store: MemoryLedgerStore, org: string, userId: string, ids: { customer: string; project: string; posted: string; fixed: string; retainer: string }): Promise<void> {
  const need = <T>(value: T | null | undefined, what: string): T => {
    if (value === null || value === undefined) throw new Error(`fixture: ${what} failed`);
    return value;
  };
  const line = (position: number, amountMinor: bigint, extra: Partial<{ triggerType: 'IMMEDIATE' | 'DATE' | 'MANUAL'; triggerDate: string | null; dueDateOverride: string | null }> = {}) => ({
    position, label: `Line ${position}`, amountMinor, netMinor: amountMinor, vatMinor: 0n, grossMinor: amountMinor, vatTreatment: 'OUT_OF_SCOPE' as const, rateBasisPoints: 0,
    triggerType: extra.triggerType ?? ('MANUAL' as const), triggerDate: extra.triggerDate ?? null, paymentTerms: 'IMMEDIATE' as const, dueDateOverride: extra.dueDateOverride ?? null,
  });

  // people: a person with a password who signed in, then got locked out, and changed their Malafat suggestions
  const { user: other } = await store.users.create({
    email: 'nour@studio.ps', displayName: 'Nour', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'ar',
    personal: { name: 'Personal', slug: 'personal-nour', defaultCurrency: 'USD', timezone: 'Asia/Jerusalem' }, at: AT,
  });
  await store.users.recordSignIn(other.id, AT);
  // MUT-366: and reset it through a mailed link, which verified the address (before the lockout, which a redeem clears).
  const mailed = await store.accountSetup.issue({ userId: other.id, tokenDigest: 'f'.repeat(64), purpose: 'RESET', at: AT, expiresAt: LATER, lock: false, mailed: true, audit: [] });
  await store.accountSetup.redeem({ tokenDigest: mailed.tokenDigest, passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$bmV3', at: AT, audit: [], terms: { version: '2026-10-19', locale: 'ar', textSha256: 'e'.repeat(64), surface: 'portal', clientRelease: null }, termsAudit: [] });
  await store.users.recordFailedSignIn(other.id, LATER, new Date('2026-10-05T08:15:00.000Z'));
  await store.users.updateMalafatSuggestions(other.id, { off: true }, LATER);
  // MUT-418: the trial prompt answered (a hosted person's; the export writes null for a device)
  await store.users.updateTrialPrompt(other.id, 'welcome-skipped', LATER);
  // MUT-333: and closing their account (a hosted person's; the export writes null for a device)
  const closing = await store.sessions.create({ userId: other.id, tokenDigest: 'c'.repeat(64), kind: 'cookie', at: LATER, idleExpiresAt: LATER, absoluteExpiresAt: LATER, userAgent: null });
  await store.users.requestClosure({ userId: other.id, at: LATER, deleteAfter: new Date(LATER.getTime() + 30 * 86_400_000), endedSubscriptionIds: [], exceptSessionId: closing.id, audit: [] });
  // MUT-459: and an operator (a hosted person's; the export writes null for a device)
  await store.users.setOperator({ userId: other.id, operator: true, at: LATER, audit: [] });
  await store.users.setMonthlySummaryMail(other.id, 'OFF', LATER);
  // ADR-279: the promotional-mail opt-out, so the fingerprint sees offerMail with a value
  await store.users.setOfferMail(other.id, 'OFF', LATER);
  // MUT-1654: the Books check period, so the fingerprint sees booksCheckWindow with a value
  await store.users.setBooksCheckWindow(other.id, 'M12', LATER);
  // MUT-762: the person's own phone, so the fingerprint sees phone with a value
  await store.users.setPhone(other.id, '+972 50 123 4567', LATER);
  // MUT-675: the Get started card's dismissal, so the fingerprint sees getStartedDismissedAt with a value
  await store.users.setGetStartedDismissedAt(other.id, LATER, LATER);
  // MUT-787: the accountant role follows the approval, so the fingerprint sees accountantAt with a value
  await store.provision.setApproval({ userId: other.id, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: LATER });
  // MUT-788: and a person who chose "For a business" at signup (businessAt)
  const signupLink = await store.accountSetup.issueSignup({ email: 'dana@firm.ps', locale: 'ar', domainClass: 'BUSINESS', domainReasons: [], tokenDigest: 'd'.repeat(64), at: AT, expiresAt: LATER });
  await store.accountSetup.redeemSignup({
    tokenDigest: signupLink.tokenDigest, passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', at: AT, displayName: 'Dana', status: 'ACTIVE', review: null, trialStartsAt: null, businessAt: AT, signedUpVia: 'DEVICE_CODE',
    personal: { name: 'Personal', slug: 'personal-dana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    terms: { version: '2026-10-19', locale: 'ar', textSha256: 'e'.repeat(64), surface: 'portal', clientRelease: null }, auditFor: () => [],
  });
  // MUT-787 (ADR-363): the private choice, so the fingerprint sees privateChosenAt with a value
  await store.users.recordSignupChoice(other.id, 'private', LATER);

  // ints: a connection that was later disconnected (on the other person's profile: one connection per profile and provider)
  const [otherMembership] = await store.memberships.listByUser(other.id);
  const otherOrg = need(otherMembership, 'second profile').organizationId;
  const integration = await store.integrations.connect({ organizationId: otherOrg, provider: 'MALAFAT', externalTenantId: 'tenant-2', displayName: 'Old firm', connectedByApiKeyId: 'key-2', at: AT });
  await store.integrations.disconnect(integration.id, LATER);

  // custs, projs: with every contact field and a VAT treatment, then archived
  const archivedClient = await store.customers.create({ organizationId: org, name: 'Old client', email: 'old@client.ps', phone: '+970590000000', notes: 'Moved away', vatTreatment: 'STANDARD_RATED', taxId: '516123452', address: '5 Herzl St, Haifa', country: 'IL', kind: 'BUSINESS', contactName: 'Dana Levi' }, AT);
  // MUT-660: a documents preference, so the fingerprint sees the field with a value.
  await store.customers.update(org, archivedClient.id, archivedClient.version, { documentsPreference: 'NO_DOCUMENT' }, AT);
  const archivedMatter = await store.projects.create({ organizationId: org, customerId: archivedClient.id, name: 'Old matter', currency: 'ILS', vatTreatment: 'STANDARD_RATED' }, AT);
  await store.projects.archive(org, archivedMatter.id, LATER);
  await store.customers.archive(org, archivedClient.id, LATER);

  // insts, agrs: dated and overridden lines on an agreement that was cancelled, voiding them
  const cancelled = await store.agreements.create(
    {
      organizationId: org, projectId: ids.project, customerId: ids.customer, type: 'FIXED', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE',
      vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, amountMinor: 10_000n, netMinor: 10_000n, vatMinor: 0n, grossMinor: 10_000n,
      agreementDate: '2026-10-01', description: null, paymentTerms: 'IMMEDIATE', startMonth: null, billingDay: null, endMonth: null,
      // MUT-1727: a client book this agreement bills (the field only; a device never makes an office fee).
      officeClientId: org,
      installments: [line(1, 10_000n, { triggerType: 'DATE', triggerDate: '2026-12-01', dueDateOverride: '2026-12-15' })],
    },
    AT,
  );
  await store.agreements.cancel(org, cancelled.agreement.id, { cancelEffectiveMonth: null, cancelEffectiveDate: '2026-10-10', finalMonth: null }, LATER);

  // agrs: a retainer with an end month, cancelled from a month with a final-month rule; versions: an end month and a request id
  const ending = await store.agreements.create(
    {
      organizationId: org, projectId: ids.project, customerId: ids.customer, type: 'RECURRING', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE',
      vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, amountMinor: 5_000n, netMinor: 5_000n, vatMinor: 0n, grossMinor: 5_000n,
      agreementDate: '2026-10-01', description: null, paymentTerms: 'EOM', startMonth: '2026-10', billingDay: 1, endMonth: '2027-06', installments: [],
    },
    AT,
  );
  const versioned = await store.agreements.appendVersion(
    {
      organizationId: org, agreementId: ending.agreement.id, version: 2, effectiveMonth: '2026-11', monthlyAmountMinor: 6_000n, netMinor: 6_000n, vatMinor: 0n,
      grossMinor: 6_000n, pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'OUT_OF_SCOPE', rateBasisPoints: 0, billingDay: 1, paymentTerms: 'EOM', endMonth: '2027-06',
      reason: 'Raise', requestId: 'req-version', expectedAgreementVersion: ending.agreement.version,
    },
    AT,
  );
  need(versioned.kind === 'updated' ? versioned : null, 'appendVersion');
  await store.agreements.cancel(org, ending.agreement.id, { cancelEffectiveMonth: '2026-12', finalMonth: 'PRORATE' }, LATER);

  // agrs: a contingency agreement with its terms, awarded
  const contingency = await store.agreements.create(
    {
      organizationId: org, projectId: ids.project, customerId: ids.customer, type: 'CONTINGENCY', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE',
      vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, amountMinor: 0n, netMinor: 0n, vatMinor: 0n, grossMinor: 0n,
      agreementDate: '2026-10-01', description: 'Claim', paymentTerms: 'IMMEDIATE', startMonth: null, billingDay: null, endMonth: null,
      commissionRateBasisPoints: 2_500, upfrontTreatment: 'SEPARATE', installments: [],
    },
    AT,
  );
  const outcome = await store.agreements.recordOutcome(
    org,
    contingency.agreement.id,
    {
      outcome: 'AWARDED', outcomeDate: '2026-10-04', awardedAmountMinor: 400_000n, outcomeNote: 'Won at first instance', commissionRateBasisPoints: 2_500, upfrontTreatment: 'SEPARATE',
      commissionInstallment: { ...line(1, 100_000n), isCommission: true }, totals: { amountMinor: 100_000n, netMinor: 100_000n, vatMinor: 0n, grossMinor: 100_000n },
      upfrontReceivables: [], expectedVersion: contingency.agreement.version,
    },
    LATER,
  );
  need(outcome.kind === 'updated' ? outcome : null, 'recordOutcome');

  // supps: with a request id
  const fixedNow = need(await store.agreements.getById(org, ids.fixed), 'fixed agreement');
  const fixedLines = await store.agreements.listInstallments(org, ids.fixed);
  const unposted = need(fixedLines.find((i) => i.receivableId === null && !i.voidedAt), 'an unposted line');
  await store.agreements.applySupplement(
    org,
    ids.fixed,
    {
      supplement: { amountMinor: 1_000n, description: null, effectiveDate: '2026-10-03', distribution: 'LAST_UNPOSTED', requestId: 'req-supplement' },
      installmentUpdates: [{ id: unposted.id, amountMinor: unposted.amountMinor + 1_000n, netMinor: unposted.netMinor + 1_000n, vatMinor: 0n, grossMinor: unposted.grossMinor + 1_000n }],
      newInstallments: [],
      totals: { amountMinor: fixedNow.amountMinor + 1_000n, netMinor: fixedNow.netMinor + 1_000n, vatMinor: 0n, grossMinor: fixedNow.grossMinor + 1_000n },
      expectedVersion: fixedNow.version,
    },
    LATER,
  );

  // credits: with a request id
  await store.receivables.credit(org, ids.posted, { amountMinor: 1_000n, netMinor: 1_000n, vatMinor: 0n, reason: 'Goodwill', effectiveDate: '2026-10-04', requestId: 'req-credit' }, LATER);

  // recs: an adjustment with a title and its author, then voided
  const adjustment = await store.receivables.createAdjustment({
    organizationId: org, customerId: ids.customer, projectId: null, currency: 'ILS', netMinor: 3_000n, vatMinor: 0n, grossMinor: 3_000n, vatTreatment: 'OUT_OF_SCOPE',
    vatRateBasisPoints: 0, title: 'Court fee', dueDate: '2026-10-20', postingDate: '2026-10-01', postedAt: AT, createdByUserId: userId, requestId: 'req-adjustment', pricesIncludeVat: true,
  }, AT);
  await store.receivables.softDeleteAdjustment(org, adjustment.id, LATER);

  // pays: a captured payment with every note, reversed, and the payment that replaced it
  const mistaken = await store.payments.create(
    {
      organizationId: org, customerId: ids.customer, projectId: null, currency: 'USD', amountMinor: 5_000n, receivedOn: '2026-10-04', method: 'CASH',
      reference: 'RCPT-9', receiptNumber: null, notes: 'Cash at the office', replacesPaymentId: null, requestId: 'req-pay', createdByUserId: userId, origin: 'CAPTURE', captureSource: 'ios', allocations: [],
    },
    LATER,
  );
  await store.payments.reverse(org, mistaken.payment.id, 'Wrong currency', LATER);
  await store.payments.create(
    {
      organizationId: org, customerId: ids.customer, projectId: null, currency: 'ILS', amountMinor: 18_000n, receivedOn: '2026-10-04', method: 'CASH',
      reference: null, receiptNumber: null, notes: null, replacesPaymentId: mistaken.payment.id, requestId: null, createdByUserId: userId, origin: 'CAPTURE', captureSource: null, allocations: [],
    },
    LATER,
  );

  // props: one approved into an agreement with the client's note, one withdrawn
  const approvedMatter = await store.projects.create({ organizationId: org, customerId: ids.customer, name: 'Contract review', currency: 'ILS' }, AT);
  const approved = await store.feeProposals.create(
    {
      organizationId: org, projectId: approvedMatter.id, customerId: ids.customer, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', proposedAmountMinor: 20_000n, proposedOn: '2026-10-02',
      note: 'Flat fee', commissionRateBasisPoints: 2_000, upfrontTreatment: 'CREDITED', requestId: 'req-proposal', agreementType: 'CONTINGENCY', draft: null,
    },
    AT,
  );
  await store.feeProposals.transition(org, approved.id, ['PROPOSED'], { status: 'APPROVED', clientApprovedOn: '2026-10-03', clientApprovalNote: 'By phone', agreedAmountMinor: 19_000n, agreementId: ids.fixed }, LATER);
  const withdrawnMatter = await store.projects.create({ organizationId: org, customerId: ids.customer, name: 'Lease', currency: 'ILS' }, AT);
  const withdrawn = await store.feeProposals.create(
    { organizationId: org, projectId: withdrawnMatter.id, customerId: ids.customer, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', proposedAmountMinor: 5_000n, proposedOn: '2026-10-02', note: null, requestId: null, agreementType: 'FIXED', draft: null },
    AT,
  );
  await store.feeProposals.transition(org, withdrawn.id, ['PROPOSED'], { status: 'WITHDRAWN', withdrawnAt: LATER, withdrawnReason: 'Client went elsewhere' }, LATER);

  // expCats: a coloured category, archived
  const category = await store.expenseCategories.create(org, { name: 'Old category', color: '#ff0000' }, AT);
  await store.expenseCategories.update(org, category.id, category.version, { archived: true }, LATER);

  // exps, expReceipts: an expense with notes and a receipt with a request id, both deleted
  const expense = await store.expenses.create(
    { organizationId: org, occurredOn: '2026-10-02', amountMinor: 900n, currency: 'ILS', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: 'Duplicate', vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: userId },
    AT,
  );
  const receipt = await store.expenseReceipts.create({ organizationId: org, expenseId: expense.id, filename: 'dup.pdf', mimeType: 'application/pdf', sizeBytes: 100, receivedOn: '2026-10-02', uploadedByUserId: userId, requestId: 'req-receipt' }, AT);
  await store.expenseReceipts.setKey(org, receipt.id, `org/${org}/expense-receipts/${receipt.id}`);
  await store.expenseReceipts.softDelete(org, receipt.id, LATER);
  await store.expenses.softDelete(org, expense.id, LATER, 'unlink');

  // expReceipts (MUT-255): a receipt waiting in the library, never read
  const waiting = await store.expenseReceipts.create({ organizationId: org, expenseId: null, filename: 'scan.png', mimeType: 'image/png', sizeBytes: 300, receivedOn: '2026-10-03', uploadedByUserId: userId, requestId: null }, AT);
  await store.expenseReceipts.setKey(org, waiting.id, `org/${org}/expense-receipts/${waiting.id}`);
  await store.expenseReceipts.complete(org, waiting.id, AT);

  // convs, expGroups: with notes, deleted
  const conversion = await store.conversions.create({ organizationId: org, occurredOn: '2026-10-03', amountMinor: 1_000n, currency: 'USD', toAmountMinor: 3_650n, toCurrency: 'ILS', notes: 'Twice by mistake', createdByUserId: userId }, AT);
  await store.conversions.softDelete(org, conversion.id, LATER);
  const group = await store.expenseGroups.create({ organizationId: org, name: 'Cancelled trip', startOn: '2026-11-01', endOn: null, notes: 'Postponed', createdByUserId: userId }, AT);
  await store.expenseGroups.softDelete(org, group.id, LATER);

  // files: a document on a matter and a payment, with a request id, deleted
  const document = await store.attachments.create(
    { organizationId: org, kind: 'RECEIPT', filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, customerId: ids.customer, projectId: ids.project, paymentId: mistaken.payment.id, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: 'req-file' },
    AT,
  );
  await store.attachments.setKey(org, document.id, `org/${org}/attachments/${document.id}`);
  await store.attachments.softDelete(org, document.id, LATER);

  // inbox: with its capture source
  await store.inboxEntries.create({ userId, kind: 'INCOME', amountMinor: 50_000n, currency: 'ILS', occurredOn: '2026-10-04', note: null, captureSource: 'ios' }, AT);

  // cheques (MUT-1443): the cheques the business paid with arrive on a device only in a records file made from a hosted
  // account (bills are hosted only): one on a bill payment with its payee, photo and reading, one on an expense, returned.
  // A copy: restore() refills the store's own maps from it.
  const snapshot = structuredClone(store.snapshot());
  const cheques = snapshot.maps.cheques;
  const [received] = [...cheques.values()];
  const issued = { ...received!, direction: 'ISSUED' as const, paymentId: null, drawerName: null, payeeName: 'Yellow Cab', imageFileId: '00000000-0000-4000-8000-0000000000c1', readId: '00000000-0000-4000-8000-0000000000c2', state: 'ISSUED' as const, previousState: null, bundleId: null };
  cheques.set('00000000-0000-4000-8000-0000000000c3', { ...issued, id: '00000000-0000-4000-8000-0000000000c3', billPaymentId: '00000000-0000-4000-8000-0000000000c4', expenseId: null });
  cheques.set('00000000-0000-4000-8000-0000000000c5', { ...issued, id: '00000000-0000-4000-8000-0000000000c5', billPaymentId: null, expenseId: '00000000-0000-4000-8000-0000000000c6', state: 'RETURNED', previousState: 'ISSUED' });
  store.restore(snapshot);
}
