import { describe, expect, it } from 'vitest';
import { SAME_PAYMENT_REASON, type CreatePaymentInput, type LedgerStore, type PaymentRecord } from '../ports.js';

/** MUT-2560 storage contract: two entries of one payment made one, and taken back. Memory and Postgres must agree. */
export function describeLedgerStoreJoinPaymentsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => crypto.randomUUID().replaceAll('-', '');
  const at = (ms: number) => new Date(Date.UTC(2026, 11, 3, 10, 0, 0, ms));

  async function setup() {
    const store = await makeStore();
    const org = await store.organizations.create({ name: 'Firm', slug: `firm-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `nour-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: 'x', locale: 'en', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: org.id, name: 'Acme', email: null, phone: null, notes: null, vatTreatment: 'EXEMPT' }, at(1));
    const project = await store.projects.create({ organizationId: org.id, customerId: customer.id, name: 'General', currency: 'ILS' } as Parameters<LedgerStore['projects']['create']>[0], at(1));
    const charge = (grossMinor: bigint) =>
      store.receivables.createAdjustment({ organizationId: org.id, customerId: customer.id, projectId: project.id, currency: 'ILS', netMinor: grossMinor, vatMinor: 0n, grossMinor, vatTreatment: 'EXEMPT', vatRateBasisPoints: 0, postingDate: '2026-11-01', dueDate: '2026-11-30', title: 'Fee', createdByUserId: user.id, postedAt: at(2) } as Parameters<LedgerStore['receivables']['createAdjustment']>[0], at(2));
    const pay = async (over: Partial<CreatePaymentInput> = {}): Promise<PaymentRecord> => {
      const made = await store.payments.create({ organizationId: org.id, customerId: null, projectId: null, currency: 'ILS', amountMinor: 50_000n, receivedOn: '2026-11-10', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null, allocations: [], ...over }, at(5));
      return made.payment;
    };
    const again = async (id: string) => (await store.payments.getById(org.id, id))!;
    const owes = async (id: string) => (await store.receivables.getById(org.id, id))!;
    const join = (keep: PaymentRecord, drop: PaymentRecord) => store.payments.joinSame(org.id, { keepId: keep.id, keepVersion: keep.version, dropId: drop.id, dropVersion: drop.version }, at(10));
    return { store, org, user, customer, project, charge, pay, again, owes, join };
  }

  describe(`${name} LedgerStore join payments contract (MUT-2560)`, () => {
    it('the one that stays takes the client, matter, receipt number and what was paid; the other is reversed', async () => {
      const w = await setup();
      const fee = await w.charge(50_000n);
      const keep = await w.pay();
      const drop = await w.pay({ customerId: w.customer.id, projectId: w.project.id, origin: 'INTEGRATION', receiptNumber: 'R-7', allocations: [{ receivableId: fee.id, amountMinor: 50_000n }] });
      expect(await w.join(keep, drop)).not.toBeNull();
      expect(await w.again(keep.id)).toMatchObject({ status: 'POSTED', customerId: w.customer.id, projectId: w.project.id, receiptNumber: 'R-7', allocatedMinor: 50_000n });
      expect(await w.again(drop.id)).toMatchObject({ status: 'REVERSED', reversalReason: SAME_PAYMENT_REASON, allocatedMinor: 0n });
      expect(await w.owes(fee.id)).toMatchObject({ paidMinor: 50_000n, status: 'SETTLED' });
    });

    it('MUT-2824: a payment and an apply are found by the first half of their request key, on their own profile', async () => {
      const w = await setup();
      const fee = await w.charge(50_000n);
      for (const end of ['0', '9', 'a', 'f']) {
        const half = unique();
        const key = half + end.repeat(32);
        const paid = await w.pay({ customerId: w.customer.id, clientRequestKey: key });
        expect(await w.store.payments.findByClientRequestKey(w.org.id, { prefix: half })).toMatchObject({ id: paid.id, clientRequestKey: key });
        expect(await w.store.payments.findByClientRequestKey(crypto.randomUUID(), { prefix: half })).toBeNull();
        const applied = await w.store.payments.allocate(w.org.id, paid.id, [{ receivableId: fee.id, amountMinor: 100n }], at(6), key);
        expect(await w.store.payments.allocationsByRequestKey(w.org.id, { prefix: half })).toMatchObject([{ id: applied!.allocations[0]!.id, clientRequestKey: key }]);
        expect(await w.store.payments.allocationsByRequestKey(w.org.id, key)).toHaveLength(1);
      }
      expect(await w.store.payments.findByClientRequestKey(w.org.id, { prefix: unique() })).toBeNull();
    });

    it('two that each paid the same entry: it is paid once, and what is over is open again', async () => {
      const w = await setup();
      const fee = await w.charge(100_000n);
      const half = { customerId: w.customer.id, allocations: [{ receivableId: fee.id, amountMinor: 50_000n }] };
      const keep = await w.pay(half);
      const drop = await w.pay(half);
      expect(await w.owes(fee.id)).toMatchObject({ paidMinor: 100_000n, status: 'SETTLED' });
      const joined = await w.join(keep, drop);
      expect(joined?.allocationIds).toEqual([]);
      expect(await w.owes(fee.id)).toMatchObject({ paidMinor: 50_000n, status: 'OPEN' });
    });

    it('never writes over what the one that stays already says', async () => {
      const w = await setup();
      const other = await w.store.projects.create({ organizationId: w.org.id, customerId: w.customer.id, name: 'Appeal', currency: 'ILS' } as Parameters<LedgerStore['projects']['create']>[0], at(1));
      const keep = await w.pay({ customerId: w.customer.id, projectId: w.project.id, receiptNumber: 'R-1' });
      const drop = await w.pay({ customerId: w.customer.id, projectId: other.id, receiptNumber: 'R-2' });
      await w.join(keep, drop);
      expect(await w.again(keep.id)).toMatchObject({ projectId: w.project.id, receiptNumber: 'R-1' });
    });

    it('taking it back leaves both as they were, and what they paid', async () => {
      const w = await setup();
      const fee = await w.charge(50_000n);
      const keep = await w.pay();
      const drop = await w.pay({ customerId: w.customer.id, projectId: w.project.id, allocations: [{ receivableId: fee.id, amountMinor: 50_000n }] });
      const joined = (await w.join(keep, drop))!;
      // It is stored as JSON between the two.
      expect(await w.store.payments.splitSame(w.org.id, JSON.parse(JSON.stringify(joined)) as typeof joined, at(20))).toBe('done');
      expect(await w.again(keep.id)).toMatchObject({ status: 'POSTED', customerId: null, projectId: null, allocatedMinor: 0n });
      expect(await w.again(drop.id)).toMatchObject({ status: 'POSTED', reversalReason: null, customerId: w.customer.id, allocatedMinor: 50_000n });
      expect(await w.owes(fee.id)).toMatchObject({ paidMinor: 50_000n, status: 'SETTLED' });
      expect(await w.store.payments.splitSame(w.org.id, joined, at(21))).toBe('stale');
    });

    it('changes nothing when either moved since it was read, or belongs to someone else', async () => {
      const w = await setup();
      const keep = await w.pay();
      const drop = await w.pay({ customerId: w.customer.id });
      expect(await w.store.payments.joinSame(w.org.id, { keepId: keep.id, keepVersion: keep.version + 1, dropId: drop.id, dropVersion: drop.version }, at(10))).toBeNull();
      expect(await w.store.payments.joinSame(crypto.randomUUID(), { keepId: keep.id, keepVersion: keep.version, dropId: drop.id, dropVersion: drop.version }, at(10))).toBeNull();
      expect(await w.again(keep.id)).toMatchObject({ customerId: null, version: keep.version });
      expect(await w.again(drop.id)).toMatchObject({ status: 'POSTED', version: drop.version });
    });

    it('a written-off entry is not paid again by taking the join back', async () => {
      const w = await setup();
      const fee = await w.charge(50_000n);
      const keep = await w.pay({ customerId: w.customer.id, amountMinor: 50_000n, allocations: [{ receivableId: (await w.charge(50_000n)).id, amountMinor: 50_000n }] });
      const drop = await w.pay({ customerId: w.customer.id, allocations: [{ receivableId: fee.id, amountMinor: 50_000n }] });
      const joined = (await w.join(keep, drop))!;
      expect(joined.allocationIds).toEqual([]);
      await w.store.receivables.writeOff(w.org.id, fee.id, { date: '2026-12-03', reason: null }, at(15));
      expect(await w.store.payments.splitSame(w.org.id, joined, at(20))).toBe('stale');
      expect(await w.owes(fee.id)).toMatchObject({ paidMinor: 0n, writtenOffMinor: 50_000n });
    });

    it('a correction keeps an invoice from another program on the money', async () => {
      const w = await setup();
      const paid = await w.pay({ customerId: w.customer.id });
      const attachmentId = crypto.randomUUID();
      await w.store.issuing.attachExternal({ organizationId: w.org.id, entryKind: 'RECEIVED', entryId: paid.id, attachmentId, number: 'INV-1', documentDate: '2026-11-10', createdByUserId: w.user.id, createdAt: at(6) }, { filename: 'inv.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${w.org.id}/${attachmentId}`, customerId: null, paymentId: null, requestId: null });
      const done = await w.store.payments.correct(w.org.id, paid.id, { expectedVersion: paid.version, reason: 'ENTERED_BY_MISTAKE', reasonCode: 'ENTERED_BY_MISTAKE', replacement: { organizationId: paid.organizationId, customerId: paid.customerId, projectId: null, currency: 'ILS', amountMinor: 40_000n, receivedOn: paid.receivedOn, method: 'BANK', reference: null, receiptNumber: null, notes: null, requestId: null, createdByUserId: w.user.id, origin: 'CAPTURE', captureSource: null, allocations: [] } as never }, at(12));
      const moved = await w.store.issuing.liveExternal(w.org.id, 'RECEIVED', [paid.id, done!.payment.id]);
      expect(moved.map((x) => x.entryId)).toEqual([done!.payment.id]);
    });

    it('is not taken back once the one that stays changed', async () => {
      const w = await setup();
      const keep = await w.pay();
      const drop = await w.pay({ customerId: w.customer.id });
      const joined = (await w.join(keep, drop))!;
      await w.store.payments.setReceiptNumber(w.org.id, keep.id, joined.keepVersion, 'R-9', at(15));
      expect(await w.store.payments.splitSame(w.org.id, joined, at(20))).toBe('stale');
      expect((await w.again(drop.id)).status).toBe('REVERSED');
    });
  });
}
