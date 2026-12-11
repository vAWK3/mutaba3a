import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { LOCAL_FORMAT_VERSION, migrate, type StoredSnapshot } from '../migrations/index.js';

/** The local snapshot's format migrations (D1, brief §2.5): a device's older snapshot opens in this build's shape. */

const AT = new Date('2026-10-01T08:00:00.000Z');

/** A format-1 snapshot, as a device saved it before MUT-300: no firm fields on profiles, no role on memberships. */
async function formatOneSnapshot(): Promise<StoredSnapshot> {
  const store = new MemoryLedgerStore();
  await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
  const { maps } = store.snapshot();
  const without = (record: object, fields: string[]) => Object.fromEntries(Object.entries(record).filter(([field]) => !fields.includes(field)));
  const orgs = new Map([...maps.orgs].map(([id, org]) => [id, without(org, ['firmEnabledAt', 'firmRequestedAt', 'firmRequestedByUserId'])]));
  const members = new Map([...maps.members].map(([key, membership]) => [key, without(membership, ['role'])]));
  return { formatVersion: 1, stateVersion: 3, savedAt: AT, maps: { ...maps, orgs, members } as unknown as StoredSnapshot['maps'] };
}

/** A format-2 snapshot, as a device saved it before MUT-255: a receipt on an expense with none of the library fields. */
async function formatTwoSnapshot(): Promise<StoredSnapshot> {
  const store = new MemoryLedgerStore();
  const { user, personalOrganization: personal } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'JOD', timezone: 'Asia/Amman' }, at: AT });
  const expense = await store.expenses.create({ organizationId: personal.id, occurredOn: '2026-10-01', amountMinor: 1_000n, currency: 'JOD', title: null, vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: user.id }, AT);
  // 22:30 UTC on 1 Oct is already 2 Oct in Amman.
  await store.expenseReceipts.create({ organizationId: personal.id, expenseId: expense.id, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: 'ignored', uploadedByUserId: user.id, requestId: null }, new Date('2026-10-01T22:30:00.000Z'));
  const { maps } = store.snapshot();
  const library = ['filingStatus', 'receivedOn', 'suggested', 'approved', 'approvedAt', 'approvedByUserId', 'version'];
  const expReceipts = new Map([...maps.expReceipts].map(([id, r]) => [id, Object.fromEntries(Object.entries(r).filter(([field]) => !library.includes(field)))]));
  return { formatVersion: 2, stateVersion: 7, savedAt: AT, maps: { ...maps, expReceipts } as unknown as StoredSnapshot['maps'] };
}

describe('local snapshot migrations', () => {
  it('runs up to the current format', async () => {
    expect((migrate(await formatOneSnapshot())).formatVersion).toBe(LOCAL_FORMAT_VERSION);
  });

  it('1 → 2 (MUT-300): memberships arrive as OWNER; the firm fields 1 → 2 added are gone again by 37 (MUT-960)', async () => {
    const before = await formatOneSnapshot();

    const after = migrate(before);

    expect([...after.maps.orgs.values()]).toEqual([...before.maps.orgs.values()]);
    expect([...after.maps.members.values()]).toEqual([...before.maps.members.values()].map((m) => ({ ...m, role: 'OWNER' })));
    expect(after.stateVersion).toBe(before.stateVersion);
  });

  it('2 → 3 (MUT-255): receipts arrive FILED, never approved, at version 1, received on their upload day in the profile timezone', async () => {
    const before = await formatTwoSnapshot();

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.expReceipts.values()]).toEqual(
      [...before.maps.expReceipts.values()].map((r) => ({ ...r, filingStatus: 'FILED', receivedOn: '2026-10-02', suggested: null, approved: null, approvedAt: null, approvedByUserId: null, version: 1 })),
    );
  });

  it('3 → 4 (MUT-366): people arrive with no verified address', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'emailVerifiedAt'))]));
    const before: StoredSnapshot = { formatVersion: 3, stateVersion: 2, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    // 4 → 5 runs next and answers nothing on the trial prompt.
    expect([...after.maps.people.values()]).toEqual([...before.maps.people.values()].map((p) => ({ ...p, emailVerifiedAt: null, trialPrompt: null, closure: null, operatorAt: null })));
  });

  it('4 → 5 (MUT-418): people arrive with nothing answered on the trial prompt (a device has no trial)', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'trialPrompt'))]));
    const before: StoredSnapshot = { formatVersion: 4, stateVersion: 2, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    // 6 → 7 runs later and leaves the person not closing.
    expect([...after.maps.people.values()]).toEqual([...before.maps.people.values()].map((p) => ({ ...p, trialPrompt: null, closure: null, operatorAt: null })));
  });

  it('5 → 6 (MUT-254): expenses arrive with no vendor, and the vendor maps start empty', async () => {
    const store = new MemoryLedgerStore();
    const { user, personalOrganization: personal } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.expenses.create({ organizationId: personal.id, occurredOn: '2026-10-01', amountMinor: 1_000n, currency: 'ILS', title: null, vendor: 'Cafe', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: user.id }, AT);
    const { maps } = store.snapshot();
    const exps = new Map([...maps.exps].map(([id, e]) => [id, Object.fromEntries(Object.entries(e).filter(([field]) => field !== 'vendorId'))]));
    const older: Partial<StoredSnapshot['maps']> = { ...maps };
    delete older.vendors;
    delete older.vendorNames;
    const before = { formatVersion: 5, stateVersion: 2, savedAt: AT, maps: { ...older, exps } } as unknown as StoredSnapshot;

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    // 13 → 14 (MUT-302) runs later in the chain and adds the four null VAT fields.
    expect([...after.maps.exps.values()]).toEqual([...before.maps.exps.values()].map((e) => ({ ...e, vendorId: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null })));
    expect(after.maps.vendors.size).toBe(0);
    expect(after.maps.vendorNames.size).toBe(0);
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('6 → 7 (MUT-333): people arrive not closing (closing is the hosted account’s)', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'closure'))]));
    const before: StoredSnapshot = { formatVersion: 6, stateVersion: 2, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    // 7 → 8 runs next and leaves the person no operator.
    expect([...after.maps.people.values()]).toEqual([...before.maps.people.values()].map((p) => ({ ...p, closure: null, operatorAt: null })));
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('7 → 8 (MUT-459): people arrive no operator (operators are hosted accounts)', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'operatorAt'))]));
    const before: StoredSnapshot = { formatVersion: 7, stateVersion: 2, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    // 8 → 9 runs next and touches only receivables.
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...before.maps.people.values()].map((p) => ({ ...p, operatorAt: null })));
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('8 → 9 (MUT-478): receivables arrive numbered in posting order, and numbering resumes after them', async () => {
    const store = new MemoryLedgerStore();
    const { user, personalOrganization: org } = await store.users.create({ email: 'rana@studio.ps', displayName: 'Rana', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rana', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const customer = await store.customers.create({ organizationId: org.id, name: 'Haddad', email: null, phone: null, notes: null }, AT);
    const owed = (postingDate: string) => store.receivables.createAdjustment({ organizationId: org.id, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 100n, vatMinor: 0n, grossMinor: 100n, vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, title: 'Work', dueDate: postingDate, postingDate, postedAt: new Date(`${postingDate}T08:00:00Z`), createdByUserId: user.id, requestId: null });
    const later = await owed('2026-09-01');
    const earlier = await owed('2026-02-01');
    const lastYear = await owed('2025-12-31');
    const { maps } = store.snapshot();
    const recs = new Map([...maps.recs].map(([id, r]) => [id, Object.fromEntries(Object.entries(r).filter(([field]) => field !== 'number'))]));
    const counters = new Map([...maps.counters].filter(([key]) => !key.includes(':CHG:')));
    const before: StoredSnapshot = { formatVersion: 8, stateVersion: 4, savedAt: AT, maps: { ...maps, recs, counters } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    // 9 → 10 runs next and touches only credits and supplements.
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect(after.maps.recs.get(lastYear.id)?.number).toBe('CHG-2025-0001');
    expect(after.maps.recs.get(earlier.id)?.number).toBe('CHG-2026-0001');
    expect(after.maps.recs.get(later.id)?.number).toBe('CHG-2026-0002');
    const restored = new MemoryLedgerStore();
    restored.restore(after);
    expect((await restored.receivables.createAdjustment({ organizationId: org.id, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 1n, vatMinor: 0n, grossMinor: 1n, vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, title: null, dueDate: '2026-10-01', postingDate: '2026-10-01', postedAt: AT, createdByUserId: user.id, requestId: null })).number).toBe('CHG-2026-0003');
  });

  it('9 → 10 (MUT-480): credits and supplements gain the reduction fields as Postgres defaults them, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { personalOrganization: org } = await store.users.create({ email: 'nour@studio.ps', displayName: 'Nour', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const customer = await store.customers.create({ organizationId: org.id, name: 'Haddad', email: null, phone: null, notes: null }, AT);
    const project = await store.projects.create({ organizationId: org.id, customerId: customer.id, name: 'Sale', currency: 'ILS' }, AT);
    const line = { label: 'I1', amountMinor: 100n, netMinor: 100n, vatMinor: 0n, grossMinor: 100n, vatTreatment: 'EXEMPT' as const, rateBasisPoints: 0, triggerType: 'IMMEDIATE' as const, triggerDate: null, paymentTerms: null, dueDateOverride: null };
    const { agreement, installments } = await store.agreements.create({ organizationId: org.id, projectId: project.id, customerId: customer.id, type: 'FIXED', currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, amountMinor: 200n, netMinor: 200n, vatMinor: 0n, grossMinor: 200n, agreementDate: '2026-10-01', description: null, paymentTerms: 'EOM', startMonth: null, billingDay: null, endMonth: null, installments: [{ ...line, position: 1 }, { ...line, position: 2 }] }, AT);
    const posted = (await store.agreements.postInstallment(org.id, installments[0]!.id, { postingDate: '2026-10-01', dueDate: '2026-10-31', at: AT }))!;
    await store.receivables.credit(org.id, posted.receivable.id, { amountMinor: 10n, netMinor: 10n, vatMinor: 0n, reason: 'Goodwill', effectiveDate: '2026-10-01', requestId: null }, AT);
    await store.agreements.applySupplement(org.id, agreement.id, { supplement: { amountMinor: -10n, description: null, effectiveDate: '2026-10-01', distribution: 'LAST_UNPOSTED', requestId: null }, installmentUpdates: [{ id: installments[1]!.id, amountMinor: 90n, netMinor: 90n, vatMinor: 0n, grossMinor: 90n }], newInstallments: [], totals: { amountMinor: 190n, netMinor: 190n, vatMinor: 0n, grossMinor: 190n }, expectedVersion: agreement.version }, AT);
    const { maps } = store.snapshot();
    const strip = <T extends object>(m: Map<string, T>, fields: string[]) => new Map([...m].map(([id, r]) => [id, Object.fromEntries(Object.entries(r).filter(([field]) => !fields.includes(field)))]));
    const before: StoredSnapshot = { formatVersion: 9, stateVersion: 4, savedAt: AT, maps: { ...maps, credits: strip(maps.credits, ['reasonCode']), supps: strip(maps.supps, ['reasonCode', 'appliedGrossMinor', 'creditedMinor']) } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    // 10 → 11 runs next and touches only payments.
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.credits.values()]).toEqual([...maps.credits.values()].map((c) => ({ ...c, reasonCode: null })));
    expect([...after.maps.supps.values()]).toEqual([...maps.supps.values()].map((s) => ({ ...s, reasonCode: null, appliedGrossMinor: null, creditedMinor: 0n })));
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('10 → 11 (MUT-481): payments gain a null receiptNumber, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { user, personalOrganization: org } = await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.payments.capture({ organizationId: org.id, customerId: null, projectId: null, currency: 'ILS', amountMinor: 500n, receivedOn: '2026-10-01', method: 'CASH', notes: null, requestId: null, createdByUserId: user.id, captureSource: null }, AT);
    const { maps } = store.snapshot();
    const pays = new Map([...maps.pays].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'receiptNumber'))]));
    const before: StoredSnapshot = { formatVersion: 10, stateVersion: 4, savedAt: AT, maps: { ...maps, pays } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.pays.values()]).toEqual([...maps.pays.values()].map((p) => ({ ...p, receiptNumber: null })));
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('11 → 12 (MUT-479): proposals gain a null draft, and the agreement type their terms say; the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { personalOrganization: org } = await store.users.create({ email: 'sami@studio.ps', displayName: 'Sami', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-sami', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const customer = await store.customers.create({ organizationId: org.id, name: 'Haddad', email: null, phone: null, notes: null }, AT);
    const propose = async (name: string, terms: { commissionRateBasisPoints?: number; upfrontTreatment?: 'SEPARATE' }) => {
      const project = await store.projects.create({ organizationId: org.id, customerId: customer.id, name, currency: 'ILS' }, AT);
      return store.feeProposals.create({ organizationId: org.id, projectId: project.id, customerId: customer.id, currency: 'ILS', pricingBasis: 'VAT_EXCLUSIVE', proposedAmountMinor: 100n, proposedOn: '2026-10-01', note: null, requestId: null, agreementType: 'FIXED', draft: null, ...terms }, AT);
    };
    const fixed = await propose('Logo', {});
    const contingent = await propose('Claim', { commissionRateBasisPoints: 2000, upfrontTreatment: 'SEPARATE' });
    const { maps } = store.snapshot();
    const props = new Map([...maps.props].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'draft' && field !== 'agreementType'))]));
    const before: StoredSnapshot = { formatVersion: 11, stateVersion: 4, savedAt: AT, maps: { ...maps, props } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    // 12 → 13 runs next and touches only payments.
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect(after.maps.props.get(fixed.id)).toEqual({ ...maps.props.get(fixed.id), agreementType: 'FIXED', draft: null });
    expect(after.maps.props.get(contingent.id)).toEqual({ ...maps.props.get(contingent.id), agreementType: 'CONTINGENCY', draft: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('12 → 13 (MUT-443): payments gain a null reversalReasonCode, a reversed one included, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { user, personalOrganization: org } = await store.users.create({ email: 'rami@studio.ps', displayName: 'Rami', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rami', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const capture = () => store.payments.capture({ organizationId: org.id, customerId: null, projectId: null, currency: 'ILS', amountMinor: 500n, receivedOn: '2026-10-01', method: 'CASH', notes: null, requestId: null, createdByUserId: user.id, captureSource: null }, AT);
    await capture();
    const undone = await capture();
    await store.payments.undoCapture(org.id, undone.payment.id, user.id, AT);
    const { maps } = store.snapshot();
    const pays = new Map([...maps.pays].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'reversalReasonCode'))]));
    const before: StoredSnapshot = { formatVersion: 12, stateVersion: 4, savedAt: AT, maps: { ...maps, pays } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    // 13 → 14 runs next and touches only expenses.
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.pays.values()]).toEqual([...maps.pays.values()].map((p) => ({ ...p, reversalReasonCode: null })));
    expect(after.maps.pays.get(undone.payment.id)).toMatchObject({ status: 'REVERSED', reversalReasonCode: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('13 → 14 (MUT-302): expenses gain four null VAT fields ("No VAT recorded", never a split), and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { user, personalOrganization: org } = await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.expenses.create({ organizationId: org.id, occurredOn: '2026-10-01', amountMinor: 11_700n, currency: 'ILS', title: 'Paper', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id }, AT);
    const { maps } = store.snapshot();
    const VAT_FIELDS = ['vatTreatment', 'vatRateBasisPoints', 'netMinor', 'vatMinor'];
    const exps = new Map([...maps.exps].map(([id, e]) => [id, Object.fromEntries(Object.entries(e).filter(([field]) => !VAT_FIELDS.includes(field)))]));
    const before: StoredSnapshot = { formatVersion: 13, stateVersion: 4, savedAt: AT, maps: { ...maps, exps } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    // 14 → 15 (MUT-303) runs next and touches only vendors.
    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.exps.values()]).toEqual([...maps.exps.values()]);
    expect([...after.maps.exps.values()][0]).toMatchObject({ amountMinor: 11_700n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('14 → 15 (MUT-303): vendors gain a null currency and VAT default, learned from their next expense, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { personalOrganization: org } = await store.users.create({ email: 'sami@studio.ps', displayName: 'Sami', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-sami', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.vendors.resolve({ organizationId: org.id, name: 'Bezeq' }, AT);
    const { maps } = store.snapshot();
    const DEFAULT_FIELDS = ['lastCurrency', 'lastVatTreatment', 'lastVatRateBasisPoints'];
    const vendors = new Map([...maps.vendors].map(([id, v]) => [id, Object.fromEntries(Object.entries(v).filter(([field]) => !DEFAULT_FIELDS.includes(field)))]));
    const before: StoredSnapshot = { formatVersion: 14, stateVersion: 4, savedAt: AT, maps: { ...maps, vendors } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.vendors.values()]).toEqual([...maps.vendors.values()]);
    expect([...after.maps.vendors.values()][0]).toMatchObject({ canonicalName: 'Bezeq', lastCurrency: null, lastVatTreatment: null, lastVatRateBasisPoints: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('15 → 16 (MUT-557): expenses gain a null allocation number ("none recorded"), and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { user, personalOrganization: org } = await store.users.create({ email: 'rami@studio.ps', displayName: 'Rami', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-rami', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.expenses.create({ organizationId: org.id, occurredOn: '2026-10-01', amountMinor: 708_000n, currency: 'ILS', title: 'Laptop', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, createdByUserId: user.id }, AT);
    const { maps } = store.snapshot();
    const exps = new Map([...maps.exps].map(([id, e]) => [id, Object.fromEntries(Object.entries(e).filter(([field]) => field !== 'allocationNumber'))]));
    const before: StoredSnapshot = { formatVersion: 15, stateVersion: 4, savedAt: AT, maps: { ...maps, exps } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.exps.values()]).toEqual([...maps.exps.values()]);
    expect([...after.maps.exps.values()][0]).toMatchObject({ amountMinor: 708_000n, allocationNumber: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('16 → 17 (MUT-593): a Malafat integration gains the delegation switch, off, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { personalOrganization: org } = await store.users.create({ email: 'nour@studio.ps', displayName: 'Nour', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.integrations.connect({ organizationId: org.id, provider: 'MALAFAT', externalTenantId: 'tenant-1', displayName: 'Haddad Law', connectedByApiKeyId: 'key-1', at: AT });
    const { maps } = store.snapshot();
    const ints = new Map([...maps.ints].map(([id, i]) => [id, Object.fromEntries(Object.entries(i).filter(([field]) => !field.startsWith('delegationEnabled')))]));
    const before: StoredSnapshot = { formatVersion: 16, stateVersion: 4, savedAt: AT, maps: { ...maps, ints } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.ints.values()]).toEqual([...maps.ints.values()]);
    expect([...after.maps.ints.values()][0]).toMatchObject({ externalTenantId: 'tenant-1', delegationEnabledAt: null, delegationEnabledBy: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('17 → 18 (MUT-594): a profile gains a null memberSyncAt, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const orgs = new Map([...maps.orgs].map(([id, o]) => [id, Object.fromEntries(Object.entries(o).filter(([field]) => field !== 'memberSyncAt'))]));
    const before: StoredSnapshot = { formatVersion: 17, stateVersion: 4, savedAt: AT, maps: { ...maps, orgs } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.orgs.values()]).toEqual([...maps.orgs.values()]);
    expect([...after.maps.orgs.values()][0]).toMatchObject({ memberSyncAt: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('18 → 19 (MUT-596): a person gains passwordChosen, true on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'hadi@studio.ps', displayName: 'Hadi', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-hadi', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'passwordChosen'))]));
    const before: StoredSnapshot = { formatVersion: 18, stateVersion: 4, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.people.values()][0]).toMatchObject({ passwordChosen: true });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('19 → 20 (MUT-535): a person gains monthlySummaryMail, the default (null) on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'hadi@studio.ps', displayName: 'Hadi', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-hadi', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'monthlySummaryMail'))]));
    const before: StoredSnapshot = { formatVersion: 19, stateVersion: 4, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.people.values()][0]).toMatchObject({ monthlySummaryMail: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('20 → 21 (MUT-642): a client gains a null VAT number and address, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    const { personalOrganization: org } = await store.users.create({ email: 'maya@studio.ps', displayName: 'Maya', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-maya', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.customers.create({ organizationId: org.id, name: 'Acme', email: null, phone: null, notes: null }, AT);
    const { maps } = store.snapshot();
    const custs = new Map([...maps.custs].map(([id, c]) => [id, Object.fromEntries(Object.entries(c).filter(([field]) => field !== 'taxId' && field !== 'address'))]));
    const before: StoredSnapshot = { formatVersion: 20, stateVersion: 4, savedAt: AT, maps: { ...maps, custs } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.custs.values()]).toEqual([...maps.custs.values()]);
    expect([...after.maps.custs.values()][0]).toMatchObject({ name: 'Acme', taxId: null, address: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('21 → 22 (MUT-660, MUT-709): a client gains a null documents preference, Owed and Received an unset not-for-invoice mark, Received a null client request key', async () => {
    const store = new MemoryLedgerStore();
    const { personalOrganization: org, user } = await store.users.create({ email: 'nour@studio.ps', displayName: 'Nour', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const client = await store.customers.create({ organizationId: org.id, name: 'Acme', email: null, phone: null, notes: null }, AT);
    await store.receivables.createAdjustment({ organizationId: org.id, customerId: client.id, projectId: null, currency: 'ILS', netMinor: 100n, vatMinor: 0n, grossMinor: 100n, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-12-01', postingDate: '2026-11-20', postedAt: AT, createdByUserId: user.id, requestId: null }, AT);
    await store.payments.capture({ organizationId: org.id, customerId: client.id, projectId: null, currency: 'ILS', amountMinor: 50n, receivedOn: '2026-11-21', method: 'BANK', notes: null, createdByUserId: user.id, requestId: null, captureSource: null }, AT);
    const { maps } = store.snapshot();
    const without = <T extends object>(m: Map<string, T>, field: string) => new Map([...m].map(([id, v]) => [id, Object.fromEntries(Object.entries(v).filter(([f]) => f !== field))]));
    const before: StoredSnapshot = { formatVersion: 21, stateVersion: 4, savedAt: AT, maps: { ...maps, custs: without(maps.custs, 'documentsPreference'), recs: without(maps.recs, 'notForInvoice'), pays: without(without(maps.pays, 'notForInvoice'), 'clientRequestKey') } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.custs.values()]).toEqual([...maps.custs.values()]);
    expect([...after.maps.recs.values()]).toEqual([...maps.recs.values()]);
    expect([...after.maps.pays.values()]).toEqual([...maps.pays.values()]);
    expect([...after.maps.pays.values()][0]).toMatchObject({ notForInvoice: false, clientRequestKey: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('22 → 23 (ADR-279): a person gains offerMail, the default (null) on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'offerMail'))]));
    const before: StoredSnapshot = { formatVersion: 22, stateVersion: 4, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.people.values()][0]).toMatchObject({ offerMail: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('23 → 24 (MUT-675): a person gains getStartedDismissedAt, the default (null) on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'getStartedDismissedAt'))]));
    const before: StoredSnapshot = { formatVersion: 23, stateVersion: 4, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.people.values()][0]).toMatchObject({ getStartedDismissedAt: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('24 → 25 (MUT-788): an org gains its address and a person gains businessAt and accountantAt, all null on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const without = (m: ReadonlyMap<string, object>, fields: string[]) => new Map([...m].map(([id, r]) => [id, Object.fromEntries(Object.entries(r).filter(([field]) => !fields.includes(field)))]));
    const orgs = without(maps.orgs, ['addressLine1', 'city', 'postalCode', 'addressCountry']);
    const people = without(maps.people, ['businessAt', 'accountantAt']);
    const before: StoredSnapshot = { formatVersion: 24, stateVersion: 4, savedAt: AT, maps: { ...maps, orgs, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.orgs.values()]).toEqual([...maps.orgs.values()]);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.orgs.values()][0]).toMatchObject({ addressLine1: null, city: null, postalCode: null, addressCountry: null });
    expect([...after.maps.people.values()][0]).toMatchObject({ businessAt: null, accountantAt: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('25 → 26 (MUT-787): a person gains privateChosenAt, null on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'privateChosenAt'))]));
    const before: StoredSnapshot = { formatVersion: 25, stateVersion: 4, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.people.values()][0]).toMatchObject({ privateChosenAt: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it('26 → 27 (MUT-762): a person gains phone, null on a device, and the store restores', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'lina@studio.ps', displayName: 'Lina', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-lina', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const people = new Map([...maps.people].map(([id, p]) => [id, Object.fromEntries(Object.entries(p).filter(([field]) => field !== 'phone'))]));
    const before: StoredSnapshot = { formatVersion: 26, stateVersion: 4, savedAt: AT, maps: { ...maps, people } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.people.values()]).toEqual([...maps.people.values()]);
    expect([...after.maps.people.values()][0]).toMatchObject({ phone: null });
    expect(() => new MemoryLedgerStore().restore(after)).not.toThrow();
  });

  it("leaves the snapshot it was given untouched", async () => {
    const before = await formatOneSnapshot();
    const orgs = JSON.stringify([...before.maps.orgs.values()]);

    migrate(before);

    expect(JSON.stringify([...before.maps.orgs.values()])).toBe(orgs);
    expect([...before.maps.members.values()].every((m) => !('role' in m))).toBe(true);
  });

  it('restores into a store whose profiles carry no firm fields (MUT-960)', async () => {
    const store = new MemoryLedgerStore();

    store.restore(migrate(await formatOneSnapshot()));

    const [org] = [...store.snapshot().maps.orgs.values()];
    expect(org).not.toHaveProperty('firmEnabledAt');
    expect(org).not.toHaveProperty('firmRequestedAt');
    expect(org).not.toHaveProperty('firmRequestedByUserId');
  });

  it('36 → 37 (MUT-960): profiles drop the retired firm fields and keep everything else', async () => {
    const store = new MemoryLedgerStore();
    await store.users.create({ email: 'nour@studio.ps', displayName: 'Nour', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: 'p-nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    const { maps } = store.snapshot();
    const orgs = new Map([...maps.orgs].map(([id, org]) => [id, { ...org, firmEnabledAt: AT, firmRequestedAt: null, firmRequestedByUserId: null }]));
    const before = { formatVersion: 36, stateVersion: 4, savedAt: AT, maps: { ...maps, orgs } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect([...after.maps.orgs.values()]).toEqual([...maps.orgs.values()]);
    expect([...before.maps.orgs.values()].every((o) => 'firmEnabledAt' in o)).toBe(true);
  });

  it('38 → 39 (MUT-1727): agreements are charged monthly and bill no client book', () => {
    const agreement = { id: 'a1', organizationId: 'o1', type: 'RECURRING', startMonth: '2026-10', billingDay: 1 };
    const before = { formatVersion: 38, stateVersion: 4, savedAt: AT, maps: { ...new MemoryLedgerStore().snapshot().maps, agrs: new Map([['a1', agreement]]) } as unknown as StoredSnapshot['maps'] };

    const after = migrate(before);

    expect(after.formatVersion).toBe(LOCAL_FORMAT_VERSION);
    expect(after.maps.agrs.get('a1')).toEqual({ ...agreement, intervalMonths: 1, officeClientId: null });
    expect(before.maps.agrs.get('a1')).not.toHaveProperty('intervalMonths');
  });
});
