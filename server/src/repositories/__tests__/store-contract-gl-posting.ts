import { describe, expect, it } from 'vitest';
import { addMonths } from '../../dates.js';
import type { SourceType } from '../../general-ledger/journal.js';
import { postManualEntry } from '../../general-ledger/manual.js';
import { dryRunReplay } from '../../general-ledger/replay/dry-run.js';
import { previewReplay, replayHandler } from '../../general-ledger/replay/job.js';
import type { ReplayProgress } from '../../general-ledger/replay/records.js';
import { balanceSheet, profitAndLoss, trialBalance, type ReportAccount } from '../../general-ledger/reports.js';
import { openBooks, putMapping } from '../../general-ledger/service.js';
import { closeYear, reopenYear } from '../../general-ledger/year-close.js';
import { withIssuingCurrencies } from '../../issuing/foreign-currency.js';
import { composeDocument } from '../../issuing/compose.js';
import { IL_PACK } from '../../jurisdictions/il/index.js';
import type { AuditEventInput, CreateAdjustmentReceivableInput, CreateBillInput, CreateExpenseInput, CreatePaymentInput, IssueDocumentInput, LedgerStore, NewCheque, NewOwnWithdrawal, RecordBillPaymentInput } from '../ports.js';

/**
 * MUT-1282 contract, in memory and on Postgres: every money write of a profile with books posts its entry, by the rule
 * table (general-ledger.md T7), through the store methods the portal and the phone both use.
 */
export function describePostingStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  let tick = 0;
  const at = () => new Date(Date.UTC(2026, 11, 22, 8, 0, (tick += 1)));
  const noAudit = () => [] as AuditEventInput[];

  async function world(options: { books?: boolean; businessType?: 'EXEMPT' } = {}) {
    const store = await makeStore();
    const { user } = await store.users.create({ email: `t-${unique()}@books.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at() });
    const profile = async () => {
      const made = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `b-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', address: null, at: at() }, 9, { actorId: user.id, requestId: null });
      if (made.kind === 'limit') throw new Error('no profile');
      return made.organization;
    };
    const organization = await profile();
    const organizationId = organization.id;
    if (options.books !== false) {
      await openBooks(store, organization, { at: at(), status: 'ACTIVE' });
      for (const [quote, rate] of [['USD', '1.00000000'], ['ILS', '4.00000000']] as const) await store.fxDaily.put({ date: '2026-10-01', base: 'EUR', quote, rate, publishedOn: '2026-10-01', source: 'ECB', fetchedAt: at() });
      for (const [quote, rate] of [['USD', '1.00000000'], ['ILS', '3.80000000']] as const) await store.fxDaily.put({ date: '2026-12-01', base: 'EUR', quote, rate, publishedOn: '2026-12-01', source: 'ECB', fetchedAt: at() });
    }
    const customer = await store.customers.create({ organizationId, name: 'Acme', email: null, phone: null, notes: null }, at());
    const vendor = (await store.vendors.resolve({ organizationId, name: `Supplier ${unique()}` }, at()))!;
    const codes = new Map((await store.generalLedger.read(organizationId)).accounts.map((a) => [a.id, a.code]));
    const all = async () => (await store.generalLedger.listEntries(organizationId, {}, { limit: 200, cursor: null })).items.sort((a, b) => a.postedAt.getTime() - b.postedAt.getTime() || a.number - b.number);
    /** The record's live entry: its date, then `Dr|Cr account amount [currency]` in home currency. Null when it has none. */
    const posted = async (type: SourceType, id: string) => {
      const live = (await all()).filter((e) => e.kind === 'SOURCE' && e.sourceType === type && e.sourceId === id && !e.reversedById);
      expect(live.length).toBeLessThanOrEqual(1);
      return live[0] ? [live[0].entryDate, ...live[0].lines.map((l) => `${l.debitMinor > 0n ? 'Dr' : 'Cr'} ${codes.get(l.accountId)} ${l.debitMinor + l.creditMinor}`)] : null;
    };
    const kindsOf = async (id: string) => (await all()).filter((e) => e.sourceId === id).map((e) => e.kind);
    /** Per account and original currency, debits less credits; zero balances left out. */
    const balances = async () => {
      const sums = new Map<string, bigint>();
      for (const e of await all()) for (const l of e.lines) {
        const key = `${codes.get(l.accountId)} ${l.originalCurrency}`;
        sums.set(key, (sums.get(key) ?? 0n) + (l.debitMinor > 0n ? l.originalMinor : -l.originalMinor));
      }
      return Object.fromEntries([...sums].filter(([, v]) => v !== 0n).sort());
    };

    const owed = (over: Partial<CreateAdjustmentReceivableInput> = {}) =>
      store.receivables.createAdjustment({ organizationId, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 1000n, vatMinor: 180n, grossMinor: 1180n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, title: null, dueDate: '2026-12-31', postingDate: '2026-12-02', postedAt: at(), createdByUserId: user.id, requestId: null, ...over }, at());
    const plain = (grossMinor: bigint, over: Partial<CreateAdjustmentReceivableInput> = {}) => owed({ netMinor: grossMinor, vatMinor: 0n, grossMinor, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, ...over });
    const pay = async (over: Partial<CreatePaymentInput> = {}) =>
      (await store.payments.create({ organizationId, customerId: customer.id, projectId: null, currency: 'ILS', amountMinor: 1180n, receivedOn: '2026-12-10', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: user.id, origin: 'CAPTURE', captureSource: null, allocations: [], ...over }, at())).payment;
    const spend = (over: Partial<CreateExpenseInput> = {}) =>
      store.expenses.create({ organizationId, occurredOn: '2026-12-05', amountMinor: 1180n, currency: 'ILS', title: null, vendor: null, vendorId: vendor.id, categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: user.id, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, netMinor: 1000n, vatMinor: 180n, allocationNumber: null, paidWith: 'CASH', ...over }, at());
    const bill = async (over: Partial<CreateBillInput> = {}) => {
      const made = await store.bills.create({ organizationId, vendorId: vendor.id, vendor: vendor.canonicalName, currency: 'ILS', grossMinor: 2360n, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1800, netMinor: 2000n, vatMinor: 360n, issueDate: '2026-12-03', dueDate: '2026-12-31', title: null, reference: null, notes: null, categoryId: null, createdByUserId: user.id, receiptId: null, ...over }, at(), noAudit);
      if (made.kind !== 'created') throw new Error(made.kind);
      return made.bill;
    };
    const payBill = async (billId: string, amountMinor: bigint, over: Partial<RecordBillPaymentInput> = {}) => {
      const made = await store.bills.recordPayment({ organizationId, currency: 'ILS', amountMinor, paidOn: '2026-12-12', method: 'BANK', reference: null, notes: null, allocations: [{ billId, amountMinor }], vendorId: null, createdByUserId: user.id, requestId: null, clientRequestKey: null, ...over }, at(), noAudit);
      if (made.kind !== 'recorded') throw new Error(made.kind);
      return made.view;
    };
    const cheque = (over: Partial<NewCheque> = {}): NewCheque => ({ number: '000123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-12-20', drawerName: null, payeeName: null, imageFileId: null, readId: null, handedOn: '2026-12-10', recordedOn: '2026-12-10', bundleId: null, ...over });
    const issue = async (over: Partial<IssueDocumentInput> & { amount?: bigint } = {}) => {
      const { amount = 1000n, ...rest } = over;
      const docType = rest.docType ?? 'TAX_INVOICE';
      const documentDate = rest.documentDate ?? '2026-12-08';
      const result = await store.issuing.issue(
        {
          organizationId, docType, documentDate, currency: 'ILS',
          composed: composeDocument({ pack: withIssuingCurrencies(IL_PACK, true), fx: rest.currency && rest.currency !== 'ILS' ? { baseCurrency: 'ILS', rate: '3.70000000', rateDate: documentDate, source: 'BOI', proposed: null } : null, docType, currency: rest.currency ?? 'ILS', documentDate, dealerType: 'COMPANY', documentDiscountMinor: 0n, pricesIncludeVat: false, lines: [{ description: 'Work', kind: 'SERVICE', quantityMilli: 1_000n, unitPriceMinor: amount, discountMinor: 0n }] }),
          issuer: { legalName: 'Studio Ltd.', vatId: '123456789', dealerType: 'COMPANY' }, customerId: customer.id, customer: { name: 'Acme' }, language: 'he', style: 'PROFESSIONAL', ink: 'BLACK', notes: null, dueDate: null, originalId: null,
          payment: docType === 'TAX_INVOICE_RECEIPT' || docType === 'RECEIPT' ? { method: 'BANK', reference: null, receivedOn: documentDate } : null,
          appliesToDocumentId: null, fromEntry: null, allocationNumber: null, titlePrefix: 'חשבונית מס', coreVersion: '1.0.0', jurisdiction: 'IL', jurisdictionPackVersion: '1.0.0', createdByUserId: user.id, requestKey: `key-${unique()}`, requestId: null,
          ...rest,
        },
        at(),
      );
      if (result.kind !== 'issued') throw new Error(`expected issued, got ${result.kind}`);
      return result.document;
    };
    return { store, organization, organizationId, userId: user.id, customer, vendor, profile, all, posted, kindsOf, balances, owed, plain, pay, spend, bill, payBill, cheque, issue };
  }

  describe(`${name} posting (MUT-1282)`, () => {
    it('writes as before, and posts nothing, on a profile with no books', async () => {
      const w = await world({ books: false });
      const [owed, expense] = [await w.owed(), await w.spend()];
      const paid = await w.pay({ allocations: [{ receivableId: owed.id, amountMinor: 1180n }] });
      expect(await w.store.receivables.getById(w.organizationId, owed.id)).toMatchObject({ status: 'SETTLED', paidMinor: 1180n });
      expect([paid.allocatedMinor, expense.amountMinor, (await w.all()).length]).toEqual([1180n, 1180n, 0]);
    });

    it('income: standard, exempt, zero, and a VAT split that is no tax event yet; edit, delete', async () => {
      const w = await world();
      const standard = await w.owed();
      expect(await w.posted('receivable', standard.id)).toEqual(['2026-12-02', 'Dr 1300 1180', 'Cr 4000 1000', 'Cr 2200 180']);
      const exempt = await w.plain(500n, { vatTreatment: 'EXEMPT' });
      expect(await w.posted('receivable', exempt.id)).toEqual(['2026-12-02', 'Dr 1300 500', 'Cr 4100 500']);
      const zero = await w.plain(500n, { vatTreatment: 'ZERO_RATED' });
      expect(await w.posted('receivable', zero.id)).toEqual(['2026-12-02', 'Dr 1300 500', 'Cr 4100 500']);
      const split = await w.owed({ pricesIncludeVat: true });
      expect(await w.posted('receivable', split.id)).toEqual(['2026-12-02', 'Dr 1300 1180', 'Cr 4000 1180']);

      await w.store.receivables.redateAdjustment(w.organizationId, standard.id, w.userId, standard.version, '2026-12-04', undefined);
      expect(await w.posted('receivable', standard.id)).toEqual(['2026-12-04', 'Dr 1300 1180', 'Cr 4000 1000', 'Cr 2200 180']);
      expect(await w.kindsOf(standard.id)).toEqual(['SOURCE', 'REVERSAL', 'SOURCE']);
      await w.store.receivables.softDeleteAdjustment(w.organizationId, standard.id, at());
      expect(await w.posted('receivable', standard.id)).toBeNull();
      expect(await w.kindsOf(standard.id)).toEqual(['SOURCE', 'REVERSAL', 'SOURCE', 'REVERSAL']);
    });

    it('a mapping sends income and expenses to the accounts it names', async () => {
      const w = await world();
      const account = async (code: string) => (await w.store.generalLedger.read(w.organizationId)).accounts.find((a) => a.code === code)!.id;
      await putMapping(w.store, w.organizationId, { kind: 'INCOME_RATE', key: '1800', accountId: await account('4050'), expectedVersion: null });
      const category = await w.store.expenseCategories.create(w.organizationId, { name: 'Rent', color: null }, at());
      await putMapping(w.store, w.organizationId, { kind: 'EXPENSE_CATEGORY', key: category.id, accountId: await account('5300'), expectedVersion: null });
      expect((await w.posted('receivable', (await w.owed()).id))![2]).toBe('Cr 4050 1000');
      expect((await w.posted('expense', (await w.spend({ categoryId: category.id })).id))![2]).toBe('Dr 5300 1000');
    });

    it('write-off and its undo', async () => {
      const w = await world();
      const owed = await w.owed();
      await w.store.receivables.writeOff(w.organizationId, owed.id, { date: '2026-12-20', reason: null }, at());
      expect(await w.posted('receivable_write_off', owed.id)).toEqual(['2026-12-20', 'Cr 1300 1180', 'Dr 5700 1180']);
      await w.store.receivables.undoWriteOff(w.organizationId, owed.id, { amountMinor: null }, at());
      expect(await w.posted('receivable_write_off', owed.id)).toBeNull();
      expect(await w.balances()).toEqual({ '1300 ILS': 1180n, '2200 ILS': -180n, '4000 ILS': -1000n });
    });

    it('money in: full, part, for nothing yet, applied later, withheld, reversed', async () => {
      const w = await world();
      const owed = await w.owed();
      const full = await w.pay({ allocations: [{ receivableId: owed.id, amountMinor: 1180n }], method: 'CASH' });
      expect(await w.posted('payment', full.id)).toEqual(['2026-12-10', 'Dr 1100 1180', 'Cr 1300 1180']);
      expect(await w.kindsOf(owed.id)).toEqual(['SOURCE']);
      // What is left of money that settled something is the client's.
      const other = await w.owed();
      const over = await w.pay({ amountMinor: 2000n, allocations: [{ receivableId: other.id, amountMinor: 1180n }] });
      expect(await w.posted('payment', over.id)).toEqual(['2026-12-10', 'Dr 1200 2000', 'Cr 1300 1180', 'Cr 1300 820']);
      // A Received standing on its own is income, private sale and not-for-invoice included, until it settles an Owed.
      const alone = await w.pay({ customerId: null });
      expect(await w.posted('payment', alone.id)).toEqual(['2026-12-10', 'Dr 1200 1180', 'Cr 4000 1180']);
      const later = await w.pay();
      const third = await w.owed();
      await w.store.payments.allocate(w.organizationId, later.id, [{ receivableId: third.id, amountMinor: 1180n }], at());
      expect(await w.posted('payment', later.id)).toEqual(['2026-12-10', 'Dr 1200 1180', 'Cr 1300 1180']);
      // A partner's waits for its charge.
      const fed = await w.pay({ origin: 'INTEGRATION' });
      expect((await w.posted('payment', fed.id))![2]).toBe('Cr 1300 1180');
      const fourth = await w.owed();
      const withheld = await w.pay({ allocations: [{ receivableId: fourth.id, amountMinor: 1180n }], withheldMinor: 59n });
      expect(await w.posted('payment', withheld.id)).toEqual(['2026-12-10', 'Dr 1200 1121', 'Dr 1450 59', 'Cr 1300 1180']);
      await w.store.payments.reverse(w.organizationId, withheld.id, 'mistake', at());
      expect([await w.posted('payment', withheld.id), await w.kindsOf(withheld.id)]).toEqual([null, ['SOURCE', 'REVERSAL']]);
    });

    it('the methods, and a named account, choose where money lands', async () => {
      const w = await world();
      for (const [method, code] of [['CASH', '1100'], ['BANK', '1200'], ['CARD', '1200'], ['OTHER', '1200'], ['CHEQUE', '1200']] as const) {
        expect((await w.posted('payment', (await w.pay({ method })).id))![1], method).toBe(`Dr ${code} 1180`);
      }
      const card = await w.store.paymentAccounts.create({ organizationId: w.organizationId, kind: 'CARD', label: null, tail: '1234', bankCode: null, currency: 'ILS', isDefault: false, createdByUserId: w.userId } as never, at());
      const cardId = ('account' in card ? (card as unknown as { account: { id: string } }).account : (card as unknown as { id: string })).id;
      expect((await w.posted('expense', (await w.spend({ paidWith: 'CARD', paymentAccountId: cardId })).id))![1]).toBe('Cr 1250 1180');
      expect((await w.posted('expense', (await w.spend({ paidWith: null })).id))![1]).toBe('Cr 1200 1180');
    });

    it('foreign money: a gain, a loss, and an income re-dated under its payment', async () => {
      const w = await world();
      const usd = { currency: 'USD' };
      const owed = await w.plain(10_000n, { ...usd, postingDate: '2026-10-05' });
      expect(await w.posted('receivable', owed.id)).toEqual(['2026-10-05', 'Dr 1300 40000', 'Cr 4000 40000']);
      const paid = await w.pay({ ...usd, amountMinor: 10_000n, receivedOn: '2026-12-05', allocations: [{ receivableId: owed.id, amountMinor: 10_000n }] });
      expect(await w.posted('payment', paid.id)).toEqual(['2026-12-05', 'Dr 1200 38000', 'Cr 1300 40000', 'Dr 5800 2000']);
      expect(await w.balances()).toEqual({ '1200 USD': 10_000n, '4000 USD': -10_000n, '5800 ILS': 2000n });
      const bill = await w.bill({ ...usd, grossMinor: 10_000n, netMinor: null, vatMinor: null, vatTreatment: null, vatRateBasisPoints: null, issueDate: '2026-10-05' });
      const { payment } = await w.payBill(bill.id, 10_000n, usd);
      expect(await w.posted('bill_payment', payment.id)).toEqual(['2026-12-12', 'Cr 1200 38000', 'Dr 2100 40000', 'Cr 5800 2000']);
    });

    it('expenses: approved, waiting, to review, rejected, then approved and rejected again; edit and delete', async () => {
      const w = await world();
      const e = await w.spend();
      expect(await w.posted('expense', e.id)).toEqual(['2026-12-05', 'Cr 1100 1180', 'Dr 5000 1000', 'Dr 1400 180']);
      for (const approval of ['PENDING', 'TO_REVIEW'] as const) expect(await w.posted('expense', (await w.spend({ approval })).id), approval).toBeNull();
      const waiting = await w.spend({ approval: 'PENDING' });
      const approved = await w.store.expenses.update(w.organizationId, waiting.id, waiting.version, { approval: 'APPROVED', decidedByUserId: w.userId, decidedAt: at() }, at());
      expect(await w.posted('expense', waiting.id)).not.toBeNull();
      if (approved.kind !== 'updated') throw new Error(approved.kind);
      await w.store.expenses.update(w.organizationId, waiting.id, approved.record.version, { approval: 'REJECTED', rejectionReason: 'no', decidedByUserId: w.userId, decidedAt: at() }, at());
      expect([await w.posted('expense', waiting.id), await w.kindsOf(waiting.id)]).toEqual([null, ['SOURCE', 'REVERSAL']]);

      const edited = await w.store.expenses.update(w.organizationId, e.id, e.version, { notes: 'taxi' }, at());
      expect(await w.kindsOf(e.id)).toEqual(['SOURCE']);
      if (edited.kind !== 'updated') throw new Error(edited.kind);
      await w.store.expenses.update(w.organizationId, e.id, edited.record.version, { amountMinor: 500n, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null }, at());
      expect(await w.posted('expense', e.id)).toEqual(['2026-12-05', 'Cr 1100 500', 'Dr 5000 500']);
      await w.store.expenses.softDelete(w.organizationId, e.id, at(), 'unlink');
      expect([await w.posted('expense', e.id), await w.kindsOf(e.id)]).toEqual([null, ['SOURCE', 'REVERSAL', 'SOURCE', 'REVERSAL']]);
    });

    it('an expense moved to another profile leaves these books', async () => {
      const w = await world();
      const e = await w.spend();
      const target = await w.profile();
      await openBooks(w.store, target, { at: at(), status: 'ACTIVE' });
      const moved = await w.store.expenses.moveToProfile({ organizationId: w.organizationId, expenseId: e.id, targetOrganizationId: target.id, expectedVersion: e.version, abandonedBefore: at(), receiptKeys: {}, patch: { categoryId: null, vendorId: null, customerId: null, projectId: null }, approvedCategoryId: null, audit: [], at: at() } as never);
      expect(moved.kind).toBe('moved');
      expect([await w.posted('expense', e.id), await w.kindsOf(e.id)]).toEqual([null, ['SOURCE', 'REVERSAL']]);
      expect((await w.store.generalLedger.listEntries(target.id, {}, { limit: 5, cursor: null })).items).toHaveLength(1);
    });

    it('bills: posted, paid in part, the payment reversed; what the payment posts of its own is the bill’s', async () => {
      const w = await world();
      const bill = await w.bill();
      expect(await w.posted('bill', bill.id)).toEqual(['2026-12-03', 'Cr 2100 2360', 'Dr 5000 2000', 'Dr 1400 360']);
      const { payment, allocations } = await w.payBill(bill.id, 1000n);
      expect(await w.posted('bill_payment', payment.id)).toEqual(['2026-12-12', 'Cr 1200 1000', 'Dr 2100 1000']);
      expect(await w.posted('expense', allocations[0]!.expenseId!)).toBeNull();
      expect(await w.kindsOf(bill.id)).toEqual(['SOURCE']);
      expect(await w.balances()).toMatchObject({ '2100 ILS': -1360n });
      await w.store.bills.reversePayment(w.organizationId, payment.id, 'mistake', at(), noAudit);
      expect(await w.posted('bill_payment', payment.id)).toBeNull();
      const second = await w.bill();
      await w.store.bills.softDelete(w.organizationId, second.id, at(), []);
      expect(await w.posted('bill', second.id)).toBeNull();
    });

    it('a supplier credit lowers what is owed; applied to an expense already paid, it comes back to where that was paid from', async () => {
      const w = await world();
      const [bill, expense] = [await w.bill(), await w.spend()];
      const credit = async (target: { kind: 'bill' | 'expense'; id: string }) => {
        const loose = await w.store.expenseReceipts.create({ organizationId: w.organizationId, expenseId: null, filename: 'cn.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-12-15', uploadedByUserId: w.userId, requestId: null }, at());
        const ready = (await w.store.expenseReceipts.complete(w.organizationId, loose.id, at()))!;
        await w.store.expenseReceipts.setSuggested(w.organizationId, ready.id, ready.version, { readerVersion: 't', documentKind: { value: 'CREDIT_NOTE', source: 'ocr', confidence: 0.95 } } as never);
        const made = await w.store.supplierCredits.create({ organizationId: w.organizationId, vendorId: w.vendor.id, vendor: w.vendor.canonicalName, currency: 'ILS', amountMinor: 118n, issueDate: '2026-12-15', reference: null, referencedNumber: null, netMinor: 100n, vatMinor: 18n, createdByUserId: w.userId, receiptId: ready.id, apply: { target, amountMinor: 118n } }, at(), noAudit);
        if (made.kind !== 'created') throw new Error(made.kind);
        return made.view;
      };
      const onBill = await credit({ kind: 'bill', id: bill.id });
      expect(await w.posted('supplier_credit', onBill.credit.id)).toEqual(['2026-12-15', 'Dr 2100 118', 'Cr 5000 118']);
      expect(await w.kindsOf(bill.id)).toEqual(['SOURCE']);
      const onExpense = await credit({ kind: 'expense', id: expense.id });
      expect(await w.posted('supplier_credit', onExpense.credit.id)).toEqual(['2026-12-15', 'Dr 1100 118', 'Cr 5000 118']);
    });

    it('an exchange', async () => {
      const w = await world();
      const c = await w.store.conversions.create({ organizationId: w.organizationId, occurredOn: '2026-12-06', amountMinor: 1000n, currency: 'USD', toAmountMinor: 3700n, toCurrency: 'ILS', notes: null, createdByUserId: w.userId }, at());
      expect(await w.posted('conversion', c.id)).toEqual(['2026-12-06', 'Dr 1200 3700', 'Cr 1200 3800', 'Dr 5800 100']);
      await w.store.conversions.update(w.organizationId, c.id, c.version, { toAmountMinor: 3800n }, at());
      expect(await w.posted('conversion', c.id)).toEqual(['2026-12-06', 'Dr 1200 3800', 'Cr 1200 3800']);
      await w.store.conversions.softDelete(w.organizationId, c.id, at());
      expect(await w.posted('conversion', c.id)).toBeNull();
    });

    it('a cheque received: in hand, deposited, cleared; bounced; its undo', async () => {
      const w = await world();
      const owed = await w.owed();
      const paid = await w.pay({ method: 'CHEQUE', cheque: w.cheque(), allocations: [{ receivableId: owed.id, amountMinor: 1180n }] });
      expect(await w.posted('payment', paid.id)).toEqual(['2026-12-10', 'Dr 1350 1180', 'Cr 1300 1180']);
      const cheque = async () => (await w.store.cheques.forPayments(w.organizationId, [paid.id])).get(paid.id)!;
      const { id } = await cheque();
      expect(await w.posted('cheque', id)).toBeNull();
      await w.store.cheques.setState(w.organizationId, id, (await cheque()).version, ['IN_HAND'], 'DEPOSITED', '2026-12-20', at());
      expect(await w.posted('cheque', id)).toEqual(['2026-12-20', 'Cr 1350 1180', 'Dr 1200 1180']);
      await w.store.cheques.setState(w.organizationId, id, (await cheque()).version, ['DEPOSITED'], 'CLEARED', '2026-12-22', at());
      expect(await w.kindsOf(id)).toEqual(['SOURCE']);

      const bounced = await w.pay({ method: 'CHEQUE', cheque: w.cheque({ number: '000124' }), amountMinor: 700n });
      const second = (await w.store.cheques.forPayments(w.organizationId, [bounced.id])).get(bounced.id)!;
      await w.store.cheques.setState(w.organizationId, second.id, second.version, ['IN_HAND'], 'DEPOSITED', '2026-12-20', at());
      const before = await w.balances();
      const result = await w.store.cheques.bounce(w.organizationId, second.id, second.version + 1, '2026-12-22', at(), { customerId: w.customer.id, projectId: null, postingDate: '2026-12-22', dueDate: '2026-12-22', postedAt: at(), createdByUserId: w.userId, requestId: null });
      if (result.kind !== 'bounced') throw new Error(result.kind);
      expect([await w.posted('payment', bounced.id), await w.posted('cheque', second.id)]).toEqual([null, null]);
      // It paid for nothing recorded, so an Owed takes its place: the income stands, the client owes it.
      expect(await w.posted('receivable', result.owed!.id)).toEqual(['2026-12-22', 'Dr 1300 700', 'Cr 4000 700']);
      await w.store.cheques.undoBounce(w.organizationId, second.id, result.record.version, '2026-12-22', at());
      expect(await w.balances()).toEqual(before);
    });

    it('a cheque issued: owed until the bank pays it; returned', async () => {
      const w = await world();
      const bill = await w.bill();
      const { payment } = await w.payBill(bill.id, 2360n, { method: 'CHEQUE', cheque: w.cheque() });
      expect(await w.posted('bill_payment', payment.id)).toEqual(['2026-12-12', 'Cr 2150 2360', 'Dr 2100 2360']);
      const cheque = (await w.store.cheques.forBillPayments(w.organizationId, [payment.id])).get(payment.id)!;
      await w.store.cheques.setState(w.organizationId, cheque.id, cheque.version, ['ISSUED'], 'CLEARED', '2026-12-21', at());
      expect(await w.posted('cheque', cheque.id)).toEqual(['2026-12-21', 'Dr 2150 2360', 'Cr 1200 2360']);
      const other = await w.bill();
      const { payment: returned } = await w.payBill(other.id, 2360n, { method: 'CHEQUE', cheque: w.cheque({ number: '000125' }) });
      const second = (await w.store.cheques.forBillPayments(w.organizationId, [returned.id])).get(returned.id)!;
      await w.store.cheques.markReturned(w.organizationId, second.id, second.version, '2026-12-22', at(), 'returned');
      expect(await w.posted('bill_payment', returned.id)).toBeNull();
      expect(await w.balances()).toMatchObject({ '2100 ILS': -2360n });
    });

    it('documents post through their records: a 320 once, a 305 then its 400, a 330 kept or refunded', async () => {
      const w = await world();
      const invoiceReceipt = await w.issue({ docType: 'TAX_INVOICE_RECEIPT' });
      expect(await w.all()).toHaveLength(2);
      expect((await w.all()).map((e) => e.documentRef)).toEqual([invoiceReceipt.id, invoiceReceipt.id]);
      expect(await w.balances()).toEqual({ '1200 ILS': 1180n, '2200 ILS': -180n, '4000 ILS': -1000n });

      const invoice = await w.issue({ dueDate: '2026-12-31' });
      const receipt = await w.issue({ docType: 'RECEIPT', amount: 1180n, appliesToDocumentId: invoice.id, documentDate: '2026-12-11' });
      expect(await w.posted('payment', receipt.paymentId!)).toEqual(['2026-12-11', 'Dr 1200 1180', 'Cr 1300 1180']);
      expect(await w.balances()).toEqual({ '1200 ILS': 2360n, '2200 ILS': -360n, '4000 ILS': -2000n });

      const refunded = await w.issue({ docType: 'CREDIT_NOTE', originalId: invoice.id, documentDate: '2026-12-15', paidPart: { mode: 'REFUND', refundedOn: '2026-12-16', method: 'CASH', reference: null } });
      expect(await w.posted('receivable_credit', refunded.creditId!)).toEqual(['2026-12-15', 'Cr 1300 1180', 'Dr 4000 1000', 'Dr 2200 180']);
      expect(await w.posted('refund', refunded.refundId!)).toEqual(['2026-12-16', 'Dr 1300 1180', 'Cr 1100 1180']);
      expect(await w.balances()).toEqual({ '1100 ILS': -1180n, '1200 ILS': 2360n, '2200 ILS': -180n, '4000 ILS': -1000n });

      const kept = await w.issue({ docType: 'CREDIT_NOTE', originalId: invoiceReceipt.id, documentDate: '2026-12-15', paidPart: { mode: 'KEEP' } });
      expect(await w.posted('receivable_credit', kept.creditId!)).not.toBeNull();
      // Kept for the client: owed back, not income.
      expect(await w.balances()).toEqual({ '1100 ILS': -1180n, '1200 ILS': 2360n, '1300 ILS': -1180n });
      // MUT-2836: what each payment had paid is still read, with the credit note that took it off; put to use again, both rows are.
      const historyOf = (filter: Parameters<typeof w.store.payments.allocationHistory>[1]) => w.store.payments.allocationHistory(w.organizationId, filter);
      const released = await historyOf({ receivableIds: [invoiceReceipt.receivableId!] });
      expect(released).toMatchObject([{ paymentId: invoiceReceipt.paymentId, amountMinor: 1180n, byCreditNote: true, bouncedOn: null }]);
      const day = { from: new Date(0), to: new Date('2100-01-01T00:00:00Z') };
      const reused = await historyOf({ reused: day });
      expect(new Set(reused.map((a) => a.paymentId))).toEqual(new Set([invoiceReceipt.paymentId, receipt.paymentId]));
      expect(await historyOf({ reused: { from: new Date('2099-01-01T00:00:00Z'), to: day.to } })).toEqual([]);
    });

    it('a tax invoice for a receipt’s money turns part of that income into VAT, on its own date', async () => {
      const w = await world();
      const receipt = await w.issue({ docType: 'RECEIPT', amount: 1180n, documentDate: '2026-12-04' });
      expect(await w.posted('payment', receipt.paymentId!)).toEqual(['2026-12-04', 'Dr 1200 1180', 'Cr 4000 1180']);
      const invoice = await w.issue({ appliesToDocumentId: receipt.id });
      expect([invoice.receivableId, invoice.paymentId]).toEqual([null, receipt.paymentId]);
      expect(await w.posted('receipt_invoice', invoice.id)).toEqual(['2026-12-08', 'Cr 2200 180', 'Dr 4000 180']);
      expect(await w.balances()).toEqual({ '1200 ILS': 1180n, '2200 ILS': -180n, '4000 ILS': -1000n });
      // MUT-2194: its credit note has no ledger credit; it turns the VAT back into income, on its own date.
      const note = await w.issue({ docType: 'CREDIT_NOTE', originalId: invoice.id, documentDate: '2026-12-15' });
      expect(note.creditId).toBeNull();
      expect(await w.posted('receipt_invoice', note.id)).toEqual(['2026-12-15', 'Dr 2200 180', 'Cr 4000 180']);
      expect(await w.balances()).toEqual({ '1200 ILS': 1180n, '4000 ILS': -1180n });
    });

    it('MUT-2829: a receipt put on an invoice and taken off again is income as before, and its own tax invoice still posts the VAT', async () => {
      const w = await world();
      const receipt = await w.issue({ docType: 'RECEIPT', amount: 1180n, documentDate: '2026-12-09' });
      const invoice = await w.issue({});
      const alone = await w.balances();
      const on = { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: receipt.paymentId! };
      const { version } = (await w.store.payments.getById(w.organizationId, on.paymentId))!;
      expect((await w.store.issuing.putPaymentOnInvoice(w.organizationId, { ...on, expectedVersion: version }, at())).kind).toBe('done');
      expect(await w.balances()).toEqual({ '1200 ILS': 1180n, '2200 ILS': -180n, '4000 ILS': -1000n });
      expect((await w.store.issuing.takePaymentOffInvoice(w.organizationId, on, at())).kind).toBe('done');
      expect(await w.balances()).toEqual(alone);
      const own = await w.issue({ appliesToDocumentId: receipt.id, documentDate: '2026-12-10' });
      expect(await w.posted('receipt_invoice', own.id)).toEqual(['2026-12-10', 'Cr 2200 180', 'Dr 4000 180']);
    });

    it('MUT-2835: the tax invoice for the rest of a receipt posts its income and VAT once, and nothing stays owed to the client', async () => {
      const w = await world();
      const receipt = await w.issue({ docType: 'RECEIPT', amount: 2360n, documentDate: '2026-12-04' });
      const invoice = await w.issue({});
      const { version } = (await w.store.payments.getById(w.organizationId, receipt.paymentId!))!;
      expect((await w.store.issuing.putPaymentOnInvoice(w.organizationId, { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: receipt.paymentId!, expectedVersion: version }, at())).kind).toBe('done');
      await w.issue({ appliesToDocumentId: receipt.id, documentDate: '2026-12-10' });
      expect(await w.balances()).toEqual({ '1200 ILS': 2360n, '2200 ILS': -360n, '4000 ILS': -2000n });
    });

    it('MUT-2835: a receipt whose money a credit note freed: its tax invoice posts income and VAT, and nothing stays owed to the client', async () => {
      const w = await world();
      const receipt = await w.issue({ docType: 'RECEIPT', amount: 1180n, documentDate: '2026-12-04' });
      const invoice = await w.issue({});
      const { version } = (await w.store.payments.getById(w.organizationId, receipt.paymentId!))!;
      expect((await w.store.issuing.putPaymentOnInvoice(w.organizationId, { documentId: invoice.id, receivableId: invoice.receivableId!, paymentId: receipt.paymentId!, expectedVersion: version }, at())).kind).toBe('done');
      await w.issue({ docType: 'CREDIT_NOTE', originalId: invoice.id, paidPart: { mode: 'KEEP' }, documentDate: '2026-12-09' });
      await w.issue({ appliesToDocumentId: receipt.id, documentDate: '2026-12-10' });
      expect(await w.balances()).toMatchObject({ '1200 ILS': 1180n, '2200 ILS': -180n });
      expect(Object.entries(await w.balances()).filter(([account, minor]) => !account.startsWith('1200') && !account.startsWith('2200') && !/^4/.test(account) && minor !== 0n)).toEqual([]);
    });

    it('MUT-2836: Undo with a credited tax invoice of its own in a closed month leaves the VAT as it was', async () => {
      const w = await world();
      const other = await w.issue({ documentDate: '2026-11-05' });
      const receipt = await w.issue({ docType: 'RECEIPT', amount: 1180n, documentDate: '2026-11-10' });
      const own = await w.issue({ appliesToDocumentId: receipt.id, documentDate: '2026-11-12' });
      await w.issue({ docType: 'CREDIT_NOTE', originalId: own.id, documentDate: '2026-12-03' });
      await w.store.organizations.closeMonth(w.organizationId, '2026-11', null, at(), { actorId: w.userId, requestId: null });
      const before = await w.balances();
      const on = { documentId: other.id, receivableId: other.receivableId!, paymentId: receipt.paymentId! };
      const { version } = (await w.store.payments.getById(w.organizationId, on.paymentId))!;
      expect((await w.store.issuing.putPaymentOnInvoice(w.organizationId, { ...on, expectedVersion: version }, at())).kind).toBe('done');
      expect((await w.store.issuing.takePaymentOffInvoice(w.organizationId, on, at())).kind).toBe('done');
      expect(await w.balances()).toEqual(before);
    });

    it('a foreign document’s own rate wins, for its income and the money it records', async () => {
      const w = await world();
      const document = await w.issue({ docType: 'TAX_INVOICE_RECEIPT', currency: 'USD', amount: 10_000n });
      expect(await w.posted('receivable', document.receivableId!)).toEqual(['2026-12-08', 'Dr 1300 43660', 'Cr 4000 37000', 'Cr 2200 6660']);
      expect(await w.posted('payment', document.paymentId!)).toEqual(['2026-12-08', 'Dr 1200 43660', 'Cr 1300 43660']);
      expect((await w.all())[0]!.lines[0]).toMatchObject({ rate: '3.70000000', rateSource: 'document', originalCurrency: 'USD', originalMinor: 11_800n });
    });

    it('a closed month refuses the write whole, and leaves money already in it free to settle', async () => {
      const w = await world();
      const early = await w.pay({ receivedOn: '2026-11-10' });
      const owed = await w.owed({ postingDate: '2026-11-05' });
      await w.store.organizations.closeMonth(w.organizationId, '2026-11', null, at(), { actorId: w.userId, requestId: null });
      const count = (await w.all()).length;
      await expect(w.owed({ postingDate: '2026-11-20' })).rejects.toMatchObject({ name: 'PeriodClosed', month: '2026-11' });
      await expect(w.store.payments.redateCapture(w.organizationId, early.id, w.userId, early.version, '2026-11-12', at())).rejects.toMatchObject({ name: 'PeriodClosed' });
      expect((await w.store.payments.getById(w.organizationId, early.id))!.receivedOn).toBe('2026-11-10');
      expect((await w.store.payments.list(w.organizationId, {}, { limit: 10, cursor: null })).items).toHaveLength(1);
      expect((await w.all()).length).toBe(count);
      await w.store.payments.allocate(w.organizationId, early.id, [{ receivableId: owed.id, amountMinor: 1180n }], at());
      const [today, ...lines] = (await w.posted('payment', early.id))!;
      expect([today! >= '2026-12-01', lines]).toEqual([true, ['Dr 1200 1180', 'Cr 1300 1180']]);
      expect(await w.balances()).toEqual({ '1200 ILS': 1180n, '2200 ILS': -180n, '4000 ILS': -1000n });
    });

    it('a month of everything balances, and the control accounts are what is open', async () => {
      const w = await world();
      for (const currency of ['ILS', 'USD'] as const) {
        const [a, b, c] = [await w.owed({ currency }), await w.owed({ currency, postingDate: '2026-10-20' }), await w.owed({ currency })];
        await w.pay({ currency, amountMinor: 1500n, allocations: [{ receivableId: a.id, amountMinor: 1180n }, { receivableId: b.id, amountMinor: 20n }] });
        const undone = await w.pay({ currency, allocations: [{ receivableId: c.id, amountMinor: 1180n }] });
        await w.store.payments.reverse(w.organizationId, undone.id, 'mistake', at());
        await w.store.receivables.credit(w.organizationId, b.id, { amountMinor: 118n, netMinor: 100n, vatMinor: 18n, reason: 'late', reasonCode: null, effectiveDate: '2026-12-14', requestId: null }, at());
        await w.store.receivables.writeOff(w.organizationId, c.id, { date: '2026-12-20', reason: null }, at());
        await w.pay({ currency });
        await w.spend({ currency });
        const bill = await w.bill({ currency, issueDate: '2026-10-20' });
        await w.payBill(bill.id, 1000n, { currency });
        await w.issue({ docType: 'TAX_INVOICE_RECEIPT', currency });
      }
      await w.store.conversions.create({ organizationId: w.organizationId, occurredOn: '2026-12-06', amountMinor: 1000n, currency: 'USD', toAmountMinor: 3700n, toCurrency: 'ILS', notes: null, createdByUserId: w.userId }, at());

      const entries = await w.all();
      expect(entries.flatMap((e) => e.lines).reduce((sum, l) => sum + l.debitMinor - l.creditMinor, 0n)).toBe(0n);
      expect(entries.map((e) => `${e.fiscalYear}-${e.number}`).length).toBe(new Set(entries.map((e) => `${e.fiscalYear}-${e.number}`)).size);
      const balances = await w.balances();
      const open = (await w.store.receivables.list(w.organizationId, {}, { limit: 100, cursor: null })).items;
      const payments = (await w.store.payments.list(w.organizationId, { status: 'POSTED' }, { limit: 100, cursor: null })).items;
      const bills = (await w.store.bills.list(w.organizationId, {}, { limit: 100, cursor: null })).items;
      for (const currency of ['ILS', 'USD']) {
        const owed = open.filter((r) => r.currency === currency).reduce((sum, r) => sum + r.grossMinor - r.paidMinor - r.creditedMinor - (r.writtenOffMinor ?? 0n), 0n);
        const kept = payments.filter((p) => p.currency === currency && p.allocatedMinor > 0n).reduce((sum, p) => sum + p.amountMinor - p.allocatedMinor, 0n);
        expect(balances[`1300 ${currency}`] ?? 0n, `customers ${currency}`).toBe(owed - kept);
        const payable = bills.filter((b) => b.currency === currency).reduce((sum, b) => sum + b.grossMinor - b.paidMinor - b.creditedMinor, 0n);
        expect(balances[`2100 ${currency}`] ?? 0n, `suppliers ${currency}`).toBe(-payable);
      }
      // MUT-1284: books check reads the same journal and finds nothing wrong with it.
      // The rates in this world are weeks old, so R26 alone has something to say.
      expect(await w.store.generalLedger.audit(w.organizationId)).toMatchObject({ outOfSync: [], orphans: [], controls: [], partnerEventsHeld: 0 });
    });
  });

  describe(`${name} replay (MUT-1283)`, () => {
    type World = Awaited<ReturnType<typeof world>>;
    /** The job's own steps, over the ledger alone: in memory any other repository would post the records by itself. `again`: each step twice, as after a crash before its save. */
    async function replay(w: World, options: { again?: boolean; between?: () => Promise<unknown> } = {}): Promise<ReplayProgress> {
      const audits: unknown[] = [];
      const store = { generalLedger: w.store.generalLedger, audit: { append: async (row: unknown) => void audits.push(row) } } as unknown as LedgerStore;
      const handler = replayHandler({ store, logger: { info: () => {}, warn: () => {} }, fx: null, batchSize: 2 });
      let job = { id: unique(), organizationId: w.organizationId, cursor: null as unknown, progress: null as unknown };
      for (;;) {
        if (options.again) await handler.step(job as never, at());
        const step = await handler.step(job as never, at());
        if (step.done) {
          expect(audits.length).toBeLessThanOrEqual(1);
          return step.progress as ReplayProgress;
        }
        job = { ...job, cursor: step.cursor, progress: step.progress };
        await options.between?.();
      }
    }
    const open = (w: World) => openBooks(w.store, w.organization, { at: at(), status: 'REPLAYING' });
    const rates = async (w: World) => {
      for (const [day, ils] of [['2025-06-02', '4.00000000'], ['2026-03-02', '3.80000000']] as const) for (const [quote, rate] of [['USD', '1.00000000'], ['ILS', ils]] as const) await w.store.fxDaily.put({ date: day, base: 'EUR', quote, rate, publishedOn: day, source: 'ECB', fetchedAt: at() });
    };
    /** Two years of a small business, before it had books. */
    async function history() {
      const w = await world({ books: false });
      await rates(w);
      const open25 = await w.owed({ postingDate: '2025-05-10' });
      const paid25 = await w.owed({ postingDate: '2025-05-11' });
      await w.pay({ receivedOn: '2025-06-01', allocations: [{ receivableId: paid25.id, amountMinor: 1180n }] });
      const dollars25 = await w.plain(10000n, { currency: 'USD', postingDate: '2025-06-02' });
      await w.pay({ receivedOn: '2025-07-01', amountMinor: 700n });
      await w.spend({ occurredOn: '2025-08-01' });
      const bill25 = await w.bill({ issueDate: '2025-12-20' });
      // Settled this year, at the value it had last year.
      await w.pay({ currency: 'USD', amountMinor: 4000n, receivedOn: '2026-03-02', allocations: [{ receivableId: dollars25.id, amountMinor: 4000n }] });
      await w.payBill(bill25.id, 1000n, { paidOn: '2026-01-15' });
      const open26 = await w.owed({ postingDate: '2026-02-01' });
      await w.spend({ occurredOn: '2026-02-02' });
      return { ...w, open25, dollars25, bill25, open26 };
    }
    const codesOf = async (w: World) => new Map((await w.store.generalLedger.read(w.organizationId)).accounts.map((a) => [a.id, a.code]));
    /** Home currency, debits less credits. */
    const home = async (w: World) => {
      const codes = await codesOf(w);
      const sums = new Map<string, bigint>();
      for (const l of (await w.all()).flatMap((e) => e.lines)) sums.set(codes.get(l.accountId)!, (sums.get(codes.get(l.accountId)!) ?? 0n) + l.debitMinor - l.creditMinor);
      return Object.fromEntries([...sums].filter(([, v]) => v !== 0n).sort());
    };
    /** Books check's own reading: every record is what the books hold, and the control accounts are the open balances per currency. */
    const sound = async (w: World) => expect(await w.store.generalLedger.audit(w.organizationId)).toEqual({ outOfSync: [], orphans: [], rates: [], controls: [], partnerEventsHeld: 0 });

    it('puts earlier years in one opening entry and this year line by line, and the books agree with the records', async () => {
      const w = await history();
      await open(w);
      const progress = await replay(w);
      expect(progress).toMatchObject({ withoutRate: 0, refused: 0 });
      expect(progress.done).toBe(progress.total);
      expect((await w.store.generalLedger.read(w.organizationId)).books).toMatchObject({ status: 'ACTIVE', openingDate: '2026-01-01' });
      const entries = (await w.all()).sort((a, b) => a.number - b.number);
      expect(entries.map((e) => [e.number, e.kind, e.entryDate, e.sourceType])).toEqual([
        [1, 'OPENING', '2026-01-01', null], [2, 'SOURCE', '2026-01-15', 'bill_payment'], [3, 'SOURCE', '2026-02-01', 'receivable'], [4, 'SOURCE', '2026-02-02', 'expense'], [5, 'SOURCE', '2026-03-02', 'payment'],
      ]);
      const codes = await codesOf(w);
      expect(entries[0]!.lines.map((l) => `${l.debitMinor > 0n ? 'Dr' : 'Cr'} ${codes.get(l.accountId)} ${l.debitMinor + l.creditMinor} (${l.originalMinor} ${l.originalCurrency})`)).toEqual([
        'Cr 1100 1180 (1180 ILS)', 'Dr 1200 1880 (1880 ILS)', 'Dr 1300 1180 (1180 ILS)', 'Dr 1300 40000 (10000 USD)', 'Dr 1400 540 (540 ILS)', 'Cr 2100 2360 (2360 ILS)', 'Cr 2200 360 (360 ILS)', 'Dr 3800 300 (300 ILS)', 'Cr 3800 40000 (10000 USD)',
      ]);
      // Only this year's income and expense stand in the result: 1000 earned, 1000 spent, and the dollars' lost value.
      expect(await home(w)).toMatchObject({ 1300: 1180n + 24000n + 1180n, 2100: -1360n, 4000: -1000n, 5000: 1000n, 5800: 800n });
      await sound(w);
    });

    it('brings in what the owner took before (MUT-2531), then follows it: earlier years inside the opening entry, a closed month, dollars, one taken after', async () => {
      const w = await world({ books: false });
      await rates(w);
      const take = (occurredOn: string, amountMinor: bigint, currency = 'ILS') => w.store.ownWithdrawals.create({ organizationId: w.organizationId, personUserId: w.userId, amountMinor, currency, occurredOn, note: null, noteFrom: null }, at());
      const [earlier, dollars, closed] = [await take('2025-08-01', 700n), await take('2025-06-02', 1000n, 'USD'), await take('2026-02-10', 300n)];
      const undone = await take('2026-02-11', 999n);
      await w.store.ownWithdrawals.remove({ organizationId: w.organizationId }, undone.id, 1);
      await w.store.organizations.closeMonth(w.organizationId, '2026-02', null, at(), { actorId: w.userId, requestId: null });
      expect((await previewReplay(w.store, w.organization, at())).records).toBe(3);
      const plan = await dryRunReplay(w.store, w.organization, at());
      expect([plan.records, plan.withoutRate, plan.refused]).toEqual([{ own_withdrawal: 3 }, [], []]);
      expect(plan.accounts.map((a) => [a.code, a.debitMinor - a.creditMinor])).toEqual([['1200', -5000n], ['3200', 5000n]]);

      await open(w);
      expect(await replay(w, { again: true })).toMatchObject({ total: 3, done: 3, withoutRate: 0, refused: 0 });
      expect((await w.all()).map((e) => [e.kind, e.entryDate, e.sourceId]).sort()).toEqual([['OPENING', '2026-01-01', null], ['SOURCE', '2026-02-10', closed.id]]);
      // An earlier year's drawings are still drawings, not a loss.
      expect(await home(w)).toEqual({ 1200: -5000n, 3200: 5000n });
      await sound(w);

      const later = await take('2026-12-10', 200n);
      expect(await w.kindsOf(later.id)).toEqual(['SOURCE']);
      expect(await home(w)).toEqual({ 1200: -5200n, 3200: 5200n });
      // Closing February closed every month before it too; they reopen one by one, from the last.
      for (let month = '2026-02'; month >= '2025-06'; month = addMonths(month, -1)) await w.store.organizations.reopenMonth(w.organizationId, month, 'late', at(), { actorId: w.userId, requestId: null });
      const side = { organizationId: w.organizationId };
      expect((await w.store.ownWithdrawals.remove(side, earlier.id, 1)).kind).toBe('removed');
      expect((await w.store.ownWithdrawals.update(side, dollars.id, 1, { amountMinor: 500n }, at())).kind).toBe('updated');
      expect(await home(w)).toEqual({ 1200: -2500n, 3200: 2500n });
      await sound(w);
      await replay(w);
      expect(await home(w)).toEqual({ 1200: -2500n, 3200: 2500n });
    });

    it('changes nothing when run again, or when a step runs twice', async () => {
      const [once, twice] = [await history(), await history()];
      for (const w of [once, twice]) await open(w);
      await replay(once);
      await replay(twice, { again: true });
      const [a, b] = [await home(once), await home(twice)];
      expect(b).toEqual(a);
      expect(await twice.all()).toHaveLength(5);
      await replay(once);
      expect(await once.all()).toHaveLength(5);
      await sound(once);
    });

    it('a dry run writes nothing and says what the run then does', async () => {
      const w = await history();
      const plan = await dryRunReplay(w.store, w.organization, at());
      const preview = await previewReplay(w.store, w.organization, at());
      expect((await w.store.generalLedger.read(w.organizationId)).books).toBeNull();
      // MUT-1288: the count shown before Open books is the run’s records as a person counts them: a write-off and a receipt’s invoice are part of their own.
      expect(preview).toMatchObject({ openingDate: '2026-01-01', records: Object.entries(plan.records).reduce((sum, [type, n]) => (type === 'receivable_write_off' || type === 'receipt_invoice' ? sum : sum + n), 0) });
      expect(preview.since).toMatch(/^2025-/);
      expect(plan).toMatchObject({ openingDate: '2026-01-01', entries: 5, withoutRate: [], refused: [], records: { receivable: 4, payment: 3, expense: 3, bill: 1, bill_payment: 1 } });
      await open(w);
      await replay(w);
      expect(Object.fromEntries(plan.accounts.filter((x) => x.debitMinor !== x.creditMinor).map((x) => [x.code, x.debitMinor - x.creditMinor]))).toEqual(await home(w));
      await expect(dryRunReplay(w.store, w.organization, at())).rejects.toMatchObject({ details: { reason: 'BOOKS_OPEN' } });
    });

    it('a record from before the books, changed later, gives back its share; last year’s money never enters this year’s result', async () => {
      const w = await history();
      await open(w);
      await replay(w);
      const before = await home(w);
      await w.store.receivables.softDeleteAdjustment(w.organizationId, w.open25.id, at());
      const deleted = await home(w);
      expect(deleted['1300']! - before['1300']!).toBe(-1180n);
      expect(deleted['3800']! - before['3800']!).toBe(1000n);
      expect([deleted['4000'], deleted['5000']]).toEqual([before['4000'], before['5000']]);
      expect((await w.all()).filter((e) => e.sourceId === w.open25.id).map((e) => [e.kind, e.entryDate, e.reversalOfId])).toEqual([['REVERSAL', '2026-01-01', null]]);
      await sound(w);

      await w.store.receivables.redateAdjustment(w.organizationId, w.dollars25.id, w.userId, (await w.store.receivables.getById(w.organizationId, w.dollars25.id))!.version, '2025-06-03', undefined);
      expect((await w.all()).filter((e) => e.sourceId === w.dollars25.id).map((e) => [e.kind, e.entryDate])).toEqual([['REVERSAL', '2026-01-01'], ['SOURCE', '2026-01-01']]);
      expect((await home(w))['4000']).toBe(before['4000']);
      await sound(w);
    });

    it('posts into months closed before the books opened; nothing else may', async () => {
      const w = await history();
      await w.store.organizations.closeMonth(w.organizationId, '2026-03', null, at(), { actorId: w.userId, requestId: null });
      await open(w);
      expect(await replay(w)).toMatchObject({ refused: 0 });
      expect(await w.all()).toHaveLength(5);
      await expect(w.owed({ postingDate: '2026-02-10' })).rejects.toThrow(/closed/);
      const by = { actorType: 'ACCOUNTANT', actorId: w.userId } as const;
      await expect(w.store.generalLedger.manual(w.organizationId, (tx) => postManualEntry(tx, w.organizationId, { entryDate: '2025-12-31', lines: [] }, by, at()))).rejects.toMatchObject({ details: { reason: 'BEFORE_BOOKS' } });
      await sound(w);
    });

    it('takes what is written meanwhile, once', async () => {
      const w = await history();
      await open(w);
      const made: string[] = [];
      await replay(w, { between: async () => void made.push((await w.owed({ postingDate: made.length % 2 ? '2026-04-01' : '2025-04-01' })).id) });
      for (const id of made) expect(await w.kindsOf(id)).toEqual(['SOURCE']);
      await sound(w);
    });

    it('takes money the owner took meanwhile, once (MUT-2531)', async () => {
      const w = await world({ books: false });
      await w.store.ownWithdrawals.create({ organizationId: w.organizationId, personUserId: w.userId, amountMinor: 300n, currency: 'ILS', occurredOn: '2026-03-01', note: null, noteFrom: null }, at());
      await open(w);
      const made: string[] = [];
      await replay(w, { between: async () => void made.push((await w.store.ownWithdrawals.create({ organizationId: w.organizationId, personUserId: w.userId, amountMinor: 10n, currency: 'ILS', occurredOn: made.length % 2 ? '2026-04-01' : '2025-04-01', note: null, noteFrom: null }, at())).id) });
      expect(made.length).toBeGreaterThan(1);
      for (const id of made) expect(await w.kindsOf(id)).toEqual(['SOURCE']);
      const taken = 300n + 10n * BigInt(made.length);
      expect(await home(w)).toEqual({ 1200: -taken, 3200: taken });
      await sound(w);
    });

    it('races a person’s writes without losing or doubling one', async () => {
      const w = await history();
      await open(w);
      const writes = Array.from({ length: 8 }, async (_, i) => {
        const made = await w.owed({ postingDate: i % 2 ? '2026-05-01' : '2025-05-01' });
        if (i % 4 === 0) await w.store.receivables.softDeleteAdjustment(w.organizationId, made.id, at());
        return made.id;
      });
      await Promise.all([replay(w), ...writes, w.store.receivables.softDeleteAdjustment(w.organizationId, w.open26.id, at()), w.store.receivables.softDeleteAdjustment(w.organizationId, w.open25.id, at())]);
      await sound(w);
      expect((await home(w))['1300']).toBe(24000n + 6n * 1180n);
    });
  });

  describe(`${name} what the owner takes (MUT-2531)`, () => {
    type World = Awaited<ReturnType<typeof world>>;
    const take = (w: World, over: Partial<NewOwnWithdrawal> = {}) => w.store.ownWithdrawals.create({ organizationId: w.organizationId, personUserId: w.userId, amountMinor: 500000n, currency: 'ILS', occurredOn: '2026-12-09', note: null, noteFrom: null, ...over }, at());
    const setType = (w: World, businessType: 'COMPANY' | 'EXEMPT') =>
      w.store.taxIdentities.put(w.organizationId, { legalName: null, tradeName: null, businessType, incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, at());
    const closeMonth = (w: World, month: string, through: string | null = null) => w.store.organizations.closeMonth(w.organizationId, month, through, at(), { actorId: w.userId, requestId: null });
    const agrees = async (w: World) => expect(await w.store.generalLedger.audit(w.organizationId)).toEqual({ outOfSync: [], orphans: [], rates: [], controls: [], partnerEventsHeld: 0 });
    const reports = async (w: World) => {
      const accounts = (await w.store.generalLedger.read(w.organizationId)).accounts.map((a): ReportAccount => ({ id: a.id, code: a.code, names: { ar: a.nameAr, en: a.nameEn, he: a.nameHe }, type: a.type, systemRole: a.systemRole }));
      const lines = await w.store.generalLedger.reportLines(w.organizationId, { to: '2026-12-31' });
      return { trial: trialBalance(accounts, lines, '2026-12-01'), profit: profitAndLoss(accounts, lines, '2026-12-01', false), sheet: balanceSheet(accounts, lines) };
    };

    it('posts to owner’s drawings out of the bank; an edit and an undo, from either side, correct it', async () => {
      const w = await world();
      const [business, person] = [{ organizationId: w.organizationId }, { personUserId: w.userId }];
      const made = await take(w);
      expect(await w.posted('own_withdrawal', made.id)).toEqual(['2026-12-09', 'Cr 1200 500000', 'Dr 3200 500000']);
      expect((await w.store.ownWithdrawals.update(person, made.id, 1, { amountMinor: 450000n, occurredOn: '2026-12-08' }, at())).kind).toBe('updated');
      expect(await w.posted('own_withdrawal', made.id)).toEqual(['2026-12-08', 'Cr 1200 450000', 'Dr 3200 450000']);
      expect(await w.kindsOf(made.id)).toEqual(['SOURCE', 'REVERSAL', 'SOURCE']);
      // The same change sent again, a note, and an undo at an old version move nothing.
      expect((await w.store.ownWithdrawals.update(person, made.id, 1, { amountMinor: 450000n }, at())).kind).toBe('stale');
      expect((await w.store.ownWithdrawals.update(business, made.id, 2, { note: 'December', noteFrom: 'BUSINESS' }, at())).kind).toBe('updated');
      expect((await w.store.ownWithdrawals.remove(business, made.id, 2)).kind).toBe('stale');
      expect(await w.kindsOf(made.id)).toHaveLength(3);
      await agrees(w);
      expect(await w.store.ownWithdrawals.remove(business, made.id, 3)).toEqual({ kind: 'removed' });
      expect(await w.store.ownWithdrawals.remove(person, made.id, 3)).toEqual({ kind: 'not_found' });
      expect(await w.kindsOf(made.id)).toEqual(['SOURCE', 'REVERSAL', 'SOURCE', 'REVERSAL']);
      expect(await w.balances()).toEqual({});
      await agrees(w);
    });

    it('lowers the equity and the bank, never the profit, and touches no income, expense or VAT account', async () => {
      const w = await world();
      await w.pay({ amountMinor: 1000000n });
      const before = await reports(w);
      await take(w);
      const after = await reports(w);
      expect(after.profit).toEqual(before.profit);
      expect(after.trial.rows.find((r) => r.account.code === '3200')).toMatchObject({ account: { names: { ar: 'مسحوبات صاحب المصلحة', en: 'Owner’s drawings', he: 'משיכות בעל העסק' }, type: 'EQUITY' }, debit: 500000n, closing: 500000n });
      expect(after.trial.totals.closing).toBe(0n);
      expect(after.sheet.equity.rows.map((r) => [r.account.code, r.amount])).toEqual([['3200', -500000n]]);
      expect([after.sheet.assets.total, after.sheet.earnings, after.sheet.totalEquity]).toEqual([500000n, 1000000n, 500000n]);
      expect(await w.balances()).toEqual({ '1200 ILS': 500000n, '3200 ILS': 500000n, '4000 ILS': -1000000n });
    });

    it('leaves the account records with no method are mapped to, in its own currency at the day’s rate', async () => {
      const w = await world();
      const cash = (await w.store.generalLedger.read(w.organizationId)).accounts.find((a) => a.code === '1100')!;
      await putMapping(w.store, w.organizationId, { kind: 'PAYMENT_METHOD', key: 'OTHER', accountId: cash.id, expectedVersion: null });
      const dollars = await take(w, { amountMinor: 10000n, currency: 'USD' });
      expect(await w.posted('own_withdrawal', dollars.id)).toEqual(['2026-12-09', 'Cr 1100 38000', 'Dr 3200 38000']);
      expect(await w.balances()).toEqual({ '1100 USD': -10000n, '3200 USD': 10000n });
    });

    it('a closed month refuses a new one, a change into or out of it, and an undo; the record and the books stay', async () => {
      const w = await world();
      const side = { organizationId: w.organizationId };
      const november = await take(w, { occurredOn: '2026-11-20' });
      const december = await take(w);
      expect((await closeMonth(w, '2026-11')).kind).toBe('closed');
      const count = (await w.all()).length;
      const { update, remove } = w.store.ownWithdrawals;
      for (const write of [
        () => take(w, { occurredOn: '2026-11-30' }), () => update(side, november.id, 1, { amountMinor: 1n }, at()), () => update(side, november.id, 1, { occurredOn: '2026-12-01' }, at()),
        () => update(side, december.id, 1, { occurredOn: '2026-11-30' }, at()), () => remove(side, november.id, 1), () => remove({ personUserId: w.userId }, november.id, 1),
      ]) await expect(write()).rejects.toThrow(/2026-11 is closed/);
      expect(await w.store.ownWithdrawals.listByBusiness(w.organizationId, {})).toEqual([december, november]);
      expect((await w.all()).length).toBe(count);
      expect((await remove(side, december.id, 1)).kind).toBe('removed');
      await agrees(w);
    });

    it('a business with no books keeps the same record and posts nothing; its closed month refuses too', async () => {
      const w = await world({ books: false });
      const made = await take(w, { occurredOn: '2026-11-20' });
      expect((await w.store.ownWithdrawals.update({ organizationId: w.organizationId }, made.id, 1, { amountMinor: 1n }, at())).kind).toBe('updated');
      expect((await closeMonth(w, '2026-11')).kind).toBe('closed');
      await expect(w.store.ownWithdrawals.remove({ organizationId: w.organizationId }, made.id, 2)).rejects.toThrow(/2026-11 is closed/);
      expect(await w.all()).toEqual([]);
    });

    it('in a company’s books it waits in suspense: 3200 there is the share premium', async () => {
      const w = await world({ books: false });
      await setType(w, 'COMPANY');
      await openBooks(w.store, w.organization, { at: at(), status: 'ACTIVE' });
      expect((await w.store.generalLedger.read(w.organizationId)).books?.template).toBe('COMPANY');
      await take(w);
      const codes = new Map((await w.store.generalLedger.read(w.organizationId)).accounts.map((a) => [a.id, a.code]));
      expect((await w.all()).flatMap((e) => e.lines.map((l) => `${l.debitMinor > 0n ? 'Dr' : 'Cr'} ${codes.get(l.accountId)}`))).toEqual(['Cr 1200', 'Dr 2900']);
    });

    // Postgres only: the memory store has no two writes at once.
    it.runIf(name === 'Prisma')('two undos and an edit at once: one lands, and the books follow it', async () => {
      const w = await world();
      const { id } = await take(w);
      const side = { organizationId: w.organizationId };
      const { update, remove } = w.store.ownWithdrawals;
      const results = await Promise.all([remove(side, id, 1), update({ personUserId: w.userId }, id, 1, { amountMinor: 1n }, at()), remove({ personUserId: w.userId }, id, 1)]);
      expect(results.filter((r) => r.kind === 'removed' || r.kind === 'updated')).toHaveLength(1);
      await agrees(w);
    });
  });

  describe(`${name} month and year close (MUT-1285)`, () => {
    type World = Awaited<ReturnType<typeof world>>;
    const by = (w: World) => ({ actorType: 'ACCOUNTANT', actorId: w.userId }) as const;
    const closeMonth = async (w: World, month: string, through: string | null = null) => expect((await w.store.organizations.closeMonth(w.organizationId, month, through, at(), { actorId: w.userId, requestId: null })).kind).toBe('closed');
    const reopenMonth = (w: World, month: string) => w.store.organizations.reopenMonth(w.organizationId, month, 'late invoice', at(), { actorId: w.userId, requestId: null });
    const close = (w: World, year: number) => w.store.generalLedger.manual(w.organizationId, (tx) => closeYear(tx, w.organizationId, year, by(w), at()));
    const reopen = (w: World, year: number) => w.store.generalLedger.manual(w.organizationId, (tx) => reopenYear(tx, w.organizationId, year, by(w), at()));
    const reason = (value: string) => expect.objectContaining({ details: expect.objectContaining({ reason: value }) });
    /** Opening and closing per account, as the accountant's trial balance shows them. */
    const trial = async (w: World, from: string, to: string) => {
      const { accounts } = await w.store.generalLedger.read(w.organizationId);
      const { rows, totals } = trialBalance(accounts.map((a): ReportAccount => ({ id: a.id, code: a.code, names: { ar: '', en: '', he: '' }, type: a.type, systemRole: a.systemRole })), await w.store.generalLedger.reportLines(w.organizationId, { to }), from);
      expect([totals.opening, totals.closing, totals.debit - totals.credit]).toEqual([0n, 0n, 0n]);
      return Object.fromEntries(rows.map((r) => [r.account.code, [r.opening, r.debit, r.credit, r.closing]]));
    };

    it('takes the year’s result to retained earnings; the next year opens at zero; reopening and closing again changes no figure', async () => {
      const w = await world();
      await w.owed();
      await w.spend({ netMinor: 400n, vatMinor: 72n, amountMinor: 472n });
      const before = await trial(w, '2026-01-01', '2026-12-31');
      await closeMonth(w, '2026-12');
      const { entry } = await close(w, 2026);
      const codes = new Map((await w.store.generalLedger.read(w.organizationId)).accounts.map((a) => [a.id, a.code]));
      expect(entry).toMatchObject({ kind: 'YEAR_CLOSE', entryDate: '2026-12-31', fiscalYear: 2026, actorType: 'ACCOUNTANT' });
      expect(entry!.lines.map((l) => `${l.debitMinor > 0n ? 'Dr' : 'Cr'} ${codes.get(l.accountId)} ${l.debitMinor + l.creditMinor}`)).toEqual(['Dr 4000 1000', 'Cr 5000 400', 'Cr 3800 600']);
      expect(await trial(w, '2026-01-01', '2026-12-31')).toEqual(before);
      const next = await trial(w, '2027-01-01', '2027-01-31');
      expect([next['4000']![0], next['5000']![0], next['3800']![0]]).toEqual([0n, 0n, -600n]);

      await reopen(w, 2026);
      expect((await trial(w, '2027-01-01', '2027-01-31'))['4000']![0]).toBe(-1000n);
      await close(w, 2026);
      expect(await trial(w, '2026-01-01', '2026-12-31')).toEqual(before);
      expect(await trial(w, '2027-01-01', '2027-01-31')).toEqual(next);
      expect((await w.all()).filter((e) => e.sourceType === 'year_close').map((e) => [e.kind, e.entryDate])).toEqual([['YEAR_CLOSE', '2026-12-31'], ['REVERSAL', '2026-12-31'], ['YEAR_CLOSE', '2026-12-31']]);
      expect(await w.store.generalLedger.audit(w.organizationId)).toMatchObject({ outOfSync: [], orphans: [], controls: [] });
    });

    it('needs every month closed, keeps the order, and holds its months closed until it reopens', async () => {
      const w = await world();
      await w.owed({ postingDate: '2025-04-01' });
      await w.owed();
      await closeMonth(w, '2025-11');
      await expect(close(w, 2025)).rejects.toMatchObject({ code: 'YEAR_OPEN_MONTHS', details: { closedThrough: '2025-11' } });
      await closeMonth(w, '2026-12', '2025-11');
      await expect(close(w, 2026)).rejects.toEqual(reason('YEAR_NOT_NEXT'));
      await close(w, 2025);
      await expect(close(w, 2025)).rejects.toMatchObject({ code: 'YEAR_CLOSED' });
      // The second year's entry holds that year alone.
      const { entry } = await close(w, 2026);
      expect(entry!.lines.map((l) => l.debitMinor + l.creditMinor)).toEqual([1000n, 1000n]);
      await expect(reopen(w, 2025)).rejects.toEqual(reason('NOT_LATEST'));
      expect(await reopenMonth(w, '2026-12')).toEqual({ kind: 'year_closed', year: 2026 });
      await reopen(w, 2026);
      expect((await reopenMonth(w, '2026-12')).kind).toBe('reopened');
    });

    it('a year with no result closes with no entry', async () => {
      const w = await world();
      await w.store.conversions.create({ organizationId: w.organizationId, occurredOn: '2026-12-03', currency: 'USD', amountMinor: 1000n, toCurrency: 'ILS', toAmountMinor: 3800n, notes: null, createdByUserId: w.userId } as never, at());
      await closeMonth(w, '2026-12');
      expect(await close(w, 2026)).toMatchObject({ entry: null, year: { closingEntryId: null } });
      await reopen(w, 2026);
    });

    it('refuses every kind of write in a closed month, a currency exchange and a journal entry too', async () => {
      const w = await world();
      const [owed, paid, spent, bill] = [await w.owed(), await w.pay(), await w.spend(), await w.bill()];
      await closeMonth(w, '2026-12');
      const count = (await w.all()).length;
      const conversion = () => w.store.conversions.create({ organizationId: w.organizationId, occurredOn: '2026-12-03', currency: 'USD', amountMinor: 1000n, toCurrency: 'ILS', toAmountMinor: 3800n, notes: null, createdByUserId: w.userId } as never, at());
      const manual = () => w.store.generalLedger.manual(w.organizationId, (tx) => postManualEntry(tx, w.organizationId, { entryDate: '2026-12-09', lines: [] }, by(w), at()));
      for (const write of [() => w.owed(), () => w.pay(), () => w.spend(), () => w.bill(), () => w.payBill(bill.id, 100n), conversion, manual, () => w.store.receivables.softDeleteAdjustment(w.organizationId, owed.id, at())]) await expect(write()).rejects.toThrow(/2026-12 is closed/);
      expect((await w.all()).length).toBe(count);
      expect([paid.id, spent.id].every(Boolean)).toBe(true);
    });

    // Postgres only: the memory store puts every row back when one of several writes at once is refused (enableMemoryPosting).
    it.runIf(name === 'Prisma')('a write racing the close is in the books before it, or refused', async () => {
      const w = await world();
      const writes = Array.from({ length: 12 }, () => w.owed().then(() => 1, () => 0));
      const [, ...landed] = await Promise.all([closeMonth(w, '2026-12'), ...writes]);
      const posted = landed.reduce<number>((sum, n) => sum + (n as number), 0);
      expect(await w.all()).toHaveLength(posted);
      expect(await w.store.generalLedger.audit(w.organizationId)).toMatchObject({ outOfSync: [], controls: [] });
      await expect(w.owed()).rejects.toThrow(/2026-12 is closed/);
    });
  });
}
