import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { ApproveIncomeInvoicesInput, InboxApprovalCustomer, InboxApprovalExpected, InboxApprovalItem, InboxPaymentFields, InboxReceivableFields, LedgerStore } from '../ports.js';

/**
 * MUT-507 slice 5 storage contract: `incomeInvoiceApprovals.approve`, one transaction per item or daily total. The claim
 * first (once, under concurrency), the entry re-checked under its lock, the entries written (`createPaidOwedTx` for an
 * Owed paid in full), the item's INVOICE attachment under its own id with its scan state, the MUT-647 links, the outcome
 * and the audit; and a refusal that writes nothing. Run against the memory store and Postgres.
 */
export function describeLedgerStoreIncomeInvoiceApprovalsContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 6, 9, 0, 0));

  async function world(store: LedgerStore) {
    const org = await store.organizations.create({ name: 'Shop', slug: `shop-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const { user } = await store.users.create({ email: `approve-${unique()}@shop.ps`, displayName: 'Lina', passwordHash: 'x', locale: 'ar', organizationId: org.id, personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: T0 });
    const customer = await store.customers.create({ organizationId: org.id, name: 'Café Gamma', email: null, phone: null, notes: null }, T0);
    const ready = async () => {
      const attachmentId = randomUUID();
      const [item] = await store.incomeInvoices.startUploads({
        organizationId: org.id,
        uploadedByUserId: user.id,
        uploadBatchId: null,
        at: T0,
        files: [{ id: randomUUID(), attachmentId, storageKey: `org/${org.id}/${attachmentId}`, filename: 'invoice.pdf', mimeType: 'application/pdf', sizeBytes: 1234, contentSha256: `${unique()}${unique()}`.padEnd(64, '0') }],
      });
      const done = await store.incomeInvoices.complete({ organizationId: org.id, id: item!.id, at: T0, generation: 'g1', usage: null });
      if (done.kind !== 'ready') throw new Error(`expected ready, got ${done.kind}`);
      return done.record;
    };
    const owedFields = (grossMinor: bigint, vatMinor = 0n): InboxReceivableFields => ({
      projectId: null,
      currency: 'ILS',
      netMinor: grossMinor - vatMinor,
      vatMinor,
      grossMinor,
      vatTreatment: vatMinor > 0n ? 'STANDARD_RATED' : 'OUT_OF_SCOPE',
      vatRateBasisPoints: vatMinor > 0n ? 1800 : 0,
      title: null,
      dueDate: '2026-11-30',
      postingDate: '2026-11-01',
      postedAt: T0,
      createdByUserId: user.id,
      requestId: null,
    });
    const paymentFields = (amountMinor: bigint): InboxPaymentFields => ({ currency: 'ILS', amountMinor, receivedOn: '2026-11-02', method: 'CASH', notes: null, requestId: null, createdByUserId: user.id, captureSource: 'invoice', clientRequestKey: randomUUID().replace(/-/g, '') });
    const itemOf = (invoiceId: string, number: string, docType: InboxApprovalItem['docType'] = 'TAX_INVOICE'): InboxApprovalItem => ({ invoiceId, number, documentDate: '2026-11-01', docType });
    const input = (items: InboxApprovalItem[], write: ApproveIncomeInvoicesInput['write'], over: Partial<ApproveIncomeInvoicesInput> = {}): ApproveIncomeInvoicesInput => ({
      organizationId: org.id,
      userId: user.id,
      at: T0,
      requestId: 'req-1',
      items,
      write,
      requireClean: false,
      audit: (made) => [{ organizationId: org.id, actorType: 'USER', actorId: user.id, action: 'income_invoice.approved', entityType: 'income_invoice', entityId: items[0]!.invoiceId, metadata: { action: made.outcome.action, receivableId: made.outcome.receivableId ?? null }, requestId: 'req-1' }],
      ...over,
    });
    const owed = (grossMinor: bigint) => store.receivables.createAdjustment({ organizationId: org.id, customerId: customer.id, ...owedFields(grossMinor) }, T0);
    return { org, user, customer, ready, owedFields, paymentFields, itemOf, input, owed };
  }

  describe(`${name} LedgerStore income invoice approvals contract (MUT-507 slice 5)`, () => {
    it('add: an Owed with the document’s VAT, the item’s file under its own id with its scan state, the link, the outcome and the audit', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const result = await store.incomeInvoiceApprovals.approve(w.input([{ ...w.itemOf(item.id, '3381'), edited: { number: '3381' } }], { action: 'add', customer: { kind: 'existing', customerId: w.customer.id }, receivable: w.owedFields(118000n, 18000n), payment: null }));
      if (result.kind !== 'approved') throw new Error(`expected approved, got ${JSON.stringify(result)}`);
      const receivableId = result.made.outcome.receivableId!;
      expect(result.made).toMatchObject({ outcome: { action: 'add', receivableId, customerId: w.customer.id }, createdCustomerId: null });
      expect(await store.receivables.getById(w.org.id, receivableId)).toMatchObject({ origin: 'ADJUSTMENT', status: 'OPEN', grossMinor: 118000n, vatMinor: 18000n, netMinor: 100000n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, dueDate: '2026-11-30' });
      expect(await store.attachments.getById(w.org.id, item.attachmentId)).toMatchObject({ kind: 'INVOICE', storageKey: item.storageKey, customerId: w.customer.id, paymentId: null, invoiceNumber: '3381', scanStatus: 'PENDING', objectGeneration: 'g1' });
      expect(await store.issuing.liveExternal(w.org.id, 'OWED', [receivableId])).toEqual([expect.objectContaining({ attachmentId: item.attachmentId, number: '3381', docType: 'TAX_INVOICE', part: false })]);
      expect(await store.incomeInvoices.getById(w.org.id, item.id)).toMatchObject({ status: 'APPROVED', approvedByUserId: w.user.id, outcome: { action: 'add', receivableId }, edited: { number: '3381' }, version: item.version + 1 });
      expect((await store.audit.list(w.org.id, { action: 'income_invoice.approved' }, { limit: 5, cursor: null })).items).toEqual([expect.objectContaining({ entityId: item.id, metadata: { action: 'add', receivableId } })]);
    });

    it('createPaidOwedTx: an invoice-receipt is an Owed paid in full in the same write, one file on both links', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const result = await store.incomeInvoiceApprovals.approve(
        w.input([w.itemOf(item.id, '7001', 'INVOICE_RECEIPT')], { action: 'add', customer: { kind: 'new', customer: { name: 'New Client', email: null, phone: null, notes: null, taxId: '512345679' } }, receivable: w.owedFields(118000n, 18000n), payment: w.paymentFields(118000n) }),
      );
      if (result.kind !== 'approved') throw new Error(`expected approved, got ${JSON.stringify(result)}`);
      const { receivableId, paymentId, customerId } = result.made.outcome;
      expect(result.made.createdCustomerId).toBe(customerId);
      expect(await store.customers.getById(w.org.id, customerId!)).toMatchObject({ name: 'New Client', taxId: '512345679' });
      expect(await store.receivables.getById(w.org.id, receivableId!)).toMatchObject({ status: 'SETTLED', paidMinor: 118000n, customerId });
      expect(await store.payments.getById(w.org.id, paymentId!)).toMatchObject({ status: 'POSTED', origin: 'CAPTURE', captureSource: 'invoice', amountMinor: 118000n, allocatedMinor: 118000n, customerId });
      expect(await store.payments.listAllocations(w.org.id, paymentId!)).toEqual([expect.objectContaining({ receivableId, amountMinor: 118000n })]);
      const [onOwed] = await store.issuing.liveExternal(w.org.id, 'OWED', [receivableId!]);
      const [onPaid] = await store.issuing.liveExternal(w.org.id, 'RECEIVED', [paymentId!]);
      expect(onOwed!.attachmentId).toBe(item.attachmentId);
      expect(onPaid!.attachmentId).toBe(item.attachmentId);
      expect(await store.attachments.getById(w.org.id, item.attachmentId)).toMatchObject({ paymentId, customerId: null });
    });

    it('claims once: a second approval answers the stored outcome; two at once make one entry', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const write = { action: 'add' as const, customer: { kind: 'existing' as const, customerId: w.customer.id }, receivable: w.owedFields(5000n), payment: w.paymentFields(5000n) };
      const [a, b] = await Promise.all([store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '1', 'RECEIPT')], write)), store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '1', 'RECEIPT')], { ...write, payment: w.paymentFields(5000n) }))]);
      expect([a.kind, b.kind].sort()).toEqual(['already_approved', 'approved']);
      const made = (a.kind === 'approved' ? a : b) as Extract<typeof a, { kind: 'approved' }>;
      const again = (a.kind === 'approved' ? b : a) as Extract<typeof a, { kind: 'already_approved' }>;
      expect(again.outcome).toEqual(made.made.outcome);
      expect((await store.receivables.list(w.org.id, { customerId: w.customer.id }, { limit: 10, cursor: null })).items).toHaveLength(1);
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '1', 'RECEIPT')], write))).toEqual({ kind: 'already_approved', outcome: made.made.outcome });
    });

    it('a refusal writes nothing: the item stays To review, no attachment, no entry', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const target = await w.owed(1000n);
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '9')], { action: 'attach', entryKind: 'OWED', entryId: target.id, currency: 'USD' }))).toMatchObject({ kind: 'refused', reason: 'CURRENCY_MISMATCH' });
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '9')], { action: 'attach', entryKind: 'OWED', entryId: randomUUID(), currency: 'ILS' }))).toMatchObject({ kind: 'refused', reason: 'ENTRY_NOT_FOUND' });
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '9')], { action: 'add', customer: { kind: 'existing', customerId: randomUUID() }, receivable: w.owedFields(1000n), payment: null }))).toMatchObject({ kind: 'refused', reason: 'CUSTOMER_NOT_FOUND' });
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, '9')], { action: 'add', customer: { kind: 'existing', customerId: w.customer.id }, receivable: w.owedFields(1000n), payment: null }, { requireClean: true }))).toMatchObject({ kind: 'refused', reason: 'NOT_SCANNED' });
      expect(await store.incomeInvoices.getById(w.org.id, item.id)).toMatchObject({ status: 'TO_REVIEW', outcome: null, approvedAt: null, version: item.version });
      expect(await store.attachments.getById(w.org.id, item.attachmentId)).toBeNull();
      expect((await store.receivables.list(w.org.id, { customerId: w.customer.id }, { limit: 10, cursor: null })).items).toHaveLength(1);
    });

    it('attach: a second whole link on the entry is refused; settle pays an open Owed up to what is outstanding', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [first, second, receipt, tooMuch] = [await w.ready(), await w.ready(), await w.ready(), await w.ready()];
      const target = await w.owed(10000n);
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(first.id, 'A')], { action: 'attach', entryKind: 'OWED', entryId: target.id, currency: 'ILS' }))).toMatchObject({ kind: 'approved', made: { outcome: { action: 'attach', receivableId: target.id } } });
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(second.id, 'B')], { action: 'attach', entryKind: 'OWED', entryId: target.id, currency: 'ILS' }))).toMatchObject({ kind: 'refused', reason: 'EXTERNAL_INVOICE_EXISTS' });
      expect(await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(tooMuch.id, 'R0', 'RECEIPT')], { action: 'settle', receivableId: target.id, payment: w.paymentFields(20000n) }))).toMatchObject({ kind: 'refused', reason: 'EXCEEDS_OUTSTANDING' });
      const settled = await store.incomeInvoiceApprovals.approve(w.input([w.itemOf(receipt.id, 'R1', 'RECEIPT')], { action: 'settle', receivableId: target.id, payment: w.paymentFields(10000n) }));
      if (settled.kind !== 'approved') throw new Error(`expected approved, got ${JSON.stringify(settled)}`);
      expect(await store.receivables.getById(w.org.id, target.id)).toMatchObject({ status: 'SETTLED', paidMinor: 10000n });
      expect(await store.issuing.liveExternal(w.org.id, 'RECEIVED', [settled.made.outcome.paymentId!])).toEqual([expect.objectContaining({ number: 'R1', docType: 'RECEIPT' })]);
    });

    it('credit: MUT-453’s credit on the Owed, the file kept on its client, no link', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const target = await w.owed(10000n);
      const result = await store.incomeInvoiceApprovals.approve(
        w.input([w.itemOf(item.id, 'CN-1', 'CREDIT_NOTE')], { action: 'credit', receivableId: target.id, currency: 'ILS', credit: { amountMinor: 2500n, netMinor: 2500n, vatMinor: 0n, reason: 'Credit note CN-1', reasonCode: 'OTHER', effectiveDate: '2026-11-04', requestId: null } }),
      );
      if (result.kind !== 'approved') throw new Error(`expected approved, got ${JSON.stringify(result)}`);
      expect(result.made.outcome).toMatchObject({ action: 'credit', receivableId: target.id, creditId: expect.any(String) });
      expect(await store.receivables.getById(w.org.id, target.id)).toMatchObject({ creditedMinor: 2500n, status: 'OPEN' });
      expect(await store.attachments.getById(w.org.id, item.attachmentId)).toMatchObject({ customerId: w.customer.id, invoiceNumber: 'CN-1' });
      expect(await store.issuing.liveExternal(w.org.id, 'OWED', [target.id])).toEqual([]);
    });

    it('daily: one paid Owed under the walk-in client (made once), one part link per original on each entry', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.incomeInvoiceApprovals.walkInCustomerOf(w.org.id)).toBeNull();
      const [a, b, c] = [await w.ready(), await w.ready(), await w.ready()];
      const daily = (items: InboxApprovalItem[], gross: bigint) => store.incomeInvoiceApprovals.approve(w.input(items, { action: 'daily', customer: { kind: 'walk_in', name: 'زبائن نقديون' }, receivable: w.owedFields(gross), payment: w.paymentFields(gross) }));
      const first = await daily([w.itemOf(a.id, '5001', 'RECEIPT'), w.itemOf(b.id, '5002', 'RECEIPT')], 15000n);
      if (first.kind !== 'approved') throw new Error(`expected approved, got ${JSON.stringify(first)}`);
      const walkIn = await store.incomeInvoiceApprovals.walkInCustomerOf(w.org.id);
      expect(first.made).toMatchObject({ outcome: { action: 'daily', customerId: walkIn }, createdCustomerId: walkIn });
      expect(await store.customers.getById(w.org.id, walkIn!)).toMatchObject({ name: 'زبائن نقديون' });
      const { receivableId, paymentId } = first.made.outcome;
      expect((await store.issuing.liveExternal(w.org.id, 'OWED', [receivableId!])).map((x) => [x.number, x.part]).sort()).toEqual([['5001', true], ['5002', true]]);
      expect(await store.issuing.liveExternal(w.org.id, 'RECEIVED', [paymentId!])).toHaveLength(2);
      expect((await store.incomeInvoices.getById(w.org.id, b.id))!.outcome).toEqual(first.made.outcome);
      const next = await daily([w.itemOf(c.id, '5003', 'RECEIPT')], 1000n);
      expect(next).toMatchObject({ kind: 'approved', made: { outcome: { customerId: walkIn }, createdCustomerId: null } });
    });

    it('daily: two at once on a profile with no walk-in client yet make one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [a, b] = [await w.ready(), await w.ready()];
      const daily = (item: InboxApprovalItem) => store.incomeInvoiceApprovals.approve(w.input([item], { action: 'daily', customer: { kind: 'walk_in', name: 'Walk-in customers' }, receivable: w.owedFields(1000n), payment: w.paymentFields(1000n) }));
      const results = await Promise.all([daily(w.itemOf(a.id, '1', 'RECEIPT')), daily(w.itemOf(b.id, '2', 'RECEIPT'))]);
      const clients = new Set(results.map((r) => (r.kind === 'approved' ? r.made.outcome.customerId : null)));
      expect(clients.size).toBe(1);
      expect([...clients][0]).toBe(await store.incomeInvoiceApprovals.walkInCustomerOf(w.org.id));
    });

    // ---- MUT-507 review fixes ----

    it('the number is checked again in the transaction: a live link or an approved credit note with it is DOCUMENT_NUMBER_EXISTS, unless allowed', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [first, second, cn1, cn2] = [await w.ready(), await w.ready(), await w.ready(), await w.ready()];
      const add = (item: { id: string }, over: Partial<ApproveIncomeInvoicesInput> = {}) =>
        store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, 'D-1')], { action: 'add', customer: { kind: 'existing', customerId: w.customer.id }, receivable: w.owedFields(1000n), payment: null }, over));
      const made = await add(first);
      if (made.kind !== 'approved') throw new Error(`expected approved, got ${JSON.stringify(made)}`);
      expect(await add(second)).toMatchObject({ kind: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', entry: { kind: 'OWED', id: made.made.outcome.receivableId } });
      expect(await store.incomeInvoices.getById(w.org.id, second.id)).toMatchObject({ status: 'TO_REVIEW', version: second.version });
      expect(await add(second, { allowDuplicate: true })).toMatchObject({ kind: 'approved' });

      // A credit note leaves no link: its approved number is found all the same.
      const target = await w.owed(10000n);
      const credit = (item: { id: string }, over: Partial<ApproveIncomeInvoicesInput> = {}) =>
        store.incomeInvoiceApprovals.approve(
          w.input(
            [w.itemOf(item.id, 'CN-7', 'CREDIT_NOTE')],
            { action: 'credit', receivableId: target.id, currency: 'ILS', credit: { amountMinor: 1000n, netMinor: 1000n, vatMinor: 0n, reason: 'Credit note CN-7', reasonCode: 'OTHER', effectiveDate: '2026-11-04', requestId: null } },
            over,
          ),
        );
      expect(await credit(cn1)).toMatchObject({ kind: 'approved' });
      expect(await credit(cn2)).toMatchObject({ kind: 'refused', reason: 'DOCUMENT_NUMBER_EXISTS', entry: { kind: 'OWED', id: target.id } });
      expect(await store.receivables.getById(w.org.id, target.id)).toMatchObject({ creditedMinor: 1000n });
      expect(await credit(cn2, { allowDuplicate: true })).toMatchObject({ kind: 'approved' });
      expect(await store.receivables.getById(w.org.id, target.id)).toMatchObject({ creditedMinor: 2000n });
    });

    it('the claim pins the version and the read the approval was prepared from: anything since is STALE, nothing written', async () => {
      const store = await makeStore();
      const w = await world(store);
      const item = await w.ready();
      const seen = (r: { version: number; readStatus: InboxApprovalExpected['readStatus']; aiReadStatus: InboxApprovalExpected['aiReadStatus'] }): InboxApprovalExpected => ({ version: r.version, readStatus: r.readStatus, aiReadStatus: r.aiReadStatus });
      const add = (expected: InboxApprovalExpected) =>
        store.incomeInvoiceApprovals.approve(w.input([{ ...w.itemOf(item.id, 'S-1'), expected }], { action: 'add', customer: { kind: 'existing', customerId: w.customer.id }, receivable: w.owedFields(1000n), payment: null }));
      const prepared = seen(item);
      // The OCR read lands after the approval read the item (reading never moves the version).
      await store.incomeInvoices.claimRead(item.id, T0, 60_000);
      await store.incomeInvoices.finishRead(item.id, { status: 'DONE', read: { number: { value: 'S-1', source: 'ocr', confidence: 0.9 } }, docType: 'TAX_INVOICE', billToYou: false, readerVersion: 'invoice-1' }, T0);
      expect(await add(prepared)).toMatchObject({ kind: 'refused', reason: 'STALE' });
      // A person's correction since.
      const read = (await store.incomeInvoices.getById(w.org.id, item.id))!;
      await store.incomeInvoices.saveEdited(w.org.id, item.id, read.version, { number: 'S-2' }, T0);
      expect(await add(seen(read))).toMatchObject({ kind: 'refused', reason: 'STALE' });
      expect(await store.incomeInvoices.getById(w.org.id, item.id)).toMatchObject({ status: 'TO_REVIEW', edited: { number: 'S-2' }, outcome: null });
      expect(await store.attachments.getById(w.org.id, item.attachmentId)).toBeNull();
      expect(await add(seen((await store.incomeInvoices.getById(w.org.id, item.id))!))).toMatchObject({ kind: 'approved' });
    });

    it('find_or_create, in the transaction: the client with that registration number, else the one client with that name, else a new one; two at once make one', async () => {
      const store = await makeStore();
      const w = await world(store);
      const [a, b, c, d, e] = [await w.ready(), await w.ready(), await w.ready(), await w.ready(), await w.ready()];
      const add = (item: { id: string }, number: string, customer: InboxApprovalCustomer) =>
        store.incomeInvoiceApprovals.approve(w.input([w.itemOf(item.id, number)], { action: 'add', customer, receivable: w.owedFields(1000n), payment: null }));
      const registered = await store.customers.create({ organizationId: w.org.id, name: 'Delta Ltd', email: null, phone: null, notes: null, taxId: '512345679' }, T0);
      expect(await add(a, 'F-1', { kind: 'find_or_create', taxId: '512345679', name: 'Another name' })).toMatchObject({ kind: 'approved', made: { outcome: { customerId: registered.id }, createdCustomerId: null } });
      expect(await add(b, 'F-2', { kind: 'find_or_create', taxId: null, name: '  café   GAMMA ' })).toMatchObject({ kind: 'approved', made: { outcome: { customerId: w.customer.id }, createdCustomerId: null } });
      const [one, two] = await Promise.all([add(c, 'F-3', { kind: 'find_or_create', taxId: '513000002', name: 'Epsilon' }), add(d, 'F-4', { kind: 'find_or_create', taxId: '513000002', name: 'Epsilon' })]);
      if (one.kind !== 'approved' || two.kind !== 'approved') throw new Error(`expected both approved, got ${JSON.stringify([one, two])}`);
      expect(one.made.outcome.customerId).toBe(two.made.outcome.customerId);
      expect([one.made.createdCustomerId, two.made.createdCustomerId].filter(Boolean)).toHaveLength(1);
      expect(await store.customers.getById(w.org.id, one.made.outcome.customerId!)).toMatchObject({ name: 'Epsilon', taxId: '513000002' });
      expect(await add(e, 'F-5', { kind: 'find_or_create', taxId: '519999999', name: '' })).toMatchObject({ kind: 'refused', reason: 'CUSTOMER_REQUIRED_FOR_OWED' });
    });
  });
}
