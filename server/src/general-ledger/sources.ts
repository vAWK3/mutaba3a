import type {
  AllocationRecord, BillAllocationRecord, BillPaymentRecord, BillRecord, ChequeRecord, ConversionRecord, CreditRecord, ExpenseRecord, IssuedDocumentRecord, OwnWithdrawalRecord, PaymentMethod, PaymentRecord, ReceivableRecord,
  RefundRecord, SupplierCreditApplicationRecord, SupplierCreditRecord,
} from '../repositories/ports.js';
import { wasUndone } from '../issuing/recorded-money.js';
import type { DatedRef, SourceReader, SourceRef, SourceType } from './journal.js';
import type { CreditSnapshot, PaymentSnapshot, ReceiptInvoiceSnapshot, ReceivableSnapshot, RefundSnapshot } from './rules/income.js';
import type { ChequeSnapshot } from './rules/money.js';
import type { BillPaymentSnapshot, ExpenseSnapshot, SupplierCreditSnapshot } from './rules/purchases.js';
import type { Money } from './rules/shared.js';

/**
 * MUT-1282: the records as the rules read them, and which records' lines read which others'. One definition for both stores:
 * a store only answers `RecordFinder`, within the write's own transaction.
 */
export type LedgerDocument = Pick<
  IssuedDocumentRecord,
  'id' | 'docType' | 'documentDate' | 'issuedAt' | 'currency' | 'vatMinor' | 'baseCurrency' | 'fxRate' | 'fxRateDate' | 'receivableId' | 'paymentId' | 'shareReceivableId' | 'originalId'
>;

/** MUT-2829: a row that Undo took off an invoice never settled anything. */
const everAllocated = (rows: readonly AllocationRecord[]): boolean => rows.some((a) => !wasUndone(a));

type Owner = { paymentId: string } | { billPaymentId: string } | { expenseId: string };

/** Every row of one profile. Lists come oldest first. */
export interface RecordFinder {
  /** MUT-1284: the profile's records, by source type. */
  refs(organizationId: string): Promise<DatedRef[]>;
  /** Not deleted. */
  receivable(organizationId: string, id: string): Promise<ReceivableRecord | null>;
  payment(organizationId: string, id: string): Promise<PaymentRecord | null>;
  /** Released ones included. */
  allocations(organizationId: string, by: { paymentId: string } | { receivableId: string }): Promise<AllocationRecord[]>;
  credit(organizationId: string, id: string): Promise<CreditRecord | null>;
  creditIdsOn(organizationId: string, receivableId: string): Promise<string[]>;
  refund(organizationId: string, id: string): Promise<RefundRecord | null>;
  refundIdsFrom(organizationId: string, paymentId: string): Promise<string[]>;
  /** Not deleted. */
  expense(organizationId: string, id: string): Promise<ExpenseRecord | null>;
  /** Not deleted. */
  bill(organizationId: string, id: string): Promise<BillRecord | null>;
  billPayment(organizationId: string, id: string): Promise<BillPaymentRecord | null>;
  billAllocations(organizationId: string, by: { billPaymentId: string } | { billId: string }): Promise<BillAllocationRecord[]>;
  supplierCredit(organizationId: string, id: string): Promise<SupplierCreditRecord | null>;
  /** Not reversed. */
  creditApplications(organizationId: string, by: { creditId: string } | { billId: string } | { expenseId: string }): Promise<SupplierCreditApplicationRecord[]>;
  /** Not deleted. */
  conversion(organizationId: string, id: string): Promise<ConversionRecord | null>;
  cheque(organizationId: string, id: string): Promise<ChequeRecord | null>;
  chequeOf(organizationId: string, owner: Owner): Promise<ChequeRecord | null>;
  /** MUT-2531: undoing one deletes the row. */
  ownWithdrawal(organizationId: string, id: string): Promise<OwnWithdrawalRecord | null>;
  paymentAccountKind(organizationId: string, id: string): Promise<'CARD' | 'BANK' | null>;
  documents(organizationId: string, by: { id: string } | { receivableId: string } | { paymentId: string } | { creditId: string } | { refundId: string } | { originalId: string }): Promise<LedgerDocument[]>;
}

const TAX_INVOICES: ReadonlySet<string> = new Set(['TAX_INVOICE', 'TAX_INVOICE_RECEIPT']);
/** The document a record's entry names: a tax invoice before a receipt or a payment request, then the first issued. */
const backing = (documents: readonly LedgerDocument[]) => documents.find((d) => TAX_INVOICES.has(d.docType)) ?? documents[0] ?? null;
/** MUT-2167: a tax invoice for a payment's whole amount, standing on no Owed: nothing else carries its VAT. */
const isReceiptInvoice = (d: LedgerDocument) => TAX_INVOICES.has(d.docType) && d.paymentId !== null && d.receivableId === null && d.shareReceivableId === null && d.vatMinor > 0n;
const refs = (type: SourceType, ids: readonly string[]): SourceRef[] => [...new Set(ids)].map((id) => ({ type, id }));

export function sourceReader(find: RecordFinder): SourceReader {
  async function money(organizationId: string, method: PaymentMethod | null | undefined, paymentAccountId: string | null | undefined, cheque: ChequeRecord | null): Promise<Money> {
    return { method: method ?? null, paymentAccountId: paymentAccountId ?? null, paymentAccountKind: paymentAccountId ? await find.paymentAccountKind(organizationId, paymentAccountId) : null, byCheque: cheque !== null };
  }
  const chequeOf = async (organizationId: string, method: PaymentMethod | null | undefined, owner: Owner) => (method === 'CHEQUE' ? find.chequeOf(organizationId, owner) : null);
  const expenseMoney = async (organizationId: string, e: ExpenseRecord) => money(organizationId, e.paidWith, e.paymentAccountId, await chequeOf(organizationId, e.paidWith, { expenseId: e.id }));

  /** The payment's own document, else (a second payment line of an invoice-receipt) the one of the Owed it settles. */
  async function paymentDocument(organizationId: string, p: PaymentRecord, live: readonly AllocationRecord[]): Promise<LedgerDocument | null> {
    const own = backing(await find.documents(organizationId, { paymentId: p.id }));
    if (own || p.origin !== 'ISSUED_DOCUMENT' || !live[0]) return own;
    return (await find.documents(organizationId, { receivableId: live[0].receivableId })).find((d) => d.docType === 'TAX_INVOICE_RECEIPT') ?? null;
  }

  const loaders: { [T in SourceType]: (organizationId: string, id: string) => Promise<unknown> } = {
    receivable: loadReceivable,
    receivable_write_off: loadReceivable,
    async receivable_credit(organizationId, id): Promise<CreditSnapshot | null> {
      const credit = await find.credit(organizationId, id);
      const receivable = credit && (await find.receivable(organizationId, credit.receivableId));
      return credit && receivable ? { credit, receivable, document: backing(await find.documents(organizationId, { creditId: id })) } : null;
    },
    async payment(organizationId, id): Promise<PaymentSnapshot | null> {
      const payment = await find.payment(organizationId, id);
      if (!payment || payment.status !== 'POSTED') return null;
      const all = await find.allocations(organizationId, { paymentId: id });
      const live = all.filter((a) => !a.releasedAt);
      return {
        payment, allocations: live, everAllocated: everAllocated(all), document: await paymentDocument(organizationId, payment, live),
        money: await money(organizationId, payment.method, payment.paymentAccountId, await chequeOf(organizationId, payment.method, { paymentId: id })),
      };
    },
    async receipt_invoice(organizationId, id): Promise<ReceiptInvoiceSnapshot | null> {
      const [document] = await find.documents(organizationId, { id });
      if (!document) return null;
      // MUT-2194: a credit note on such an invoice has no ledger credit: it turns the VAT back into income.
      const credits = document.docType === 'CREDIT_NOTE';
      const invoice = credits ? (document.originalId ? (await find.documents(organizationId, { id: document.originalId }))[0] : undefined) : document;
      const payment = invoice && isReceiptInvoice(invoice) ? await find.payment(organizationId, invoice.paymentId!) : null;
      return payment ? { document, credits, payment, everAllocated: everAllocated(await find.allocations(organizationId, { paymentId: payment.id })) } : null;
    },
    async refund(organizationId, id): Promise<RefundSnapshot | null> {
      const refund = await find.refund(organizationId, id);
      return refund ? { refund, document: backing(await find.documents(organizationId, { refundId: id })) } : null;
    },
    async expense(organizationId, id): Promise<ExpenseSnapshot | null> {
      const expense = await find.expense(organizationId, id);
      return expense ? { expense, money: await expenseMoney(organizationId, expense) } : null;
    },
    bill: (organizationId, id) => find.bill(organizationId, id),
    async bill_payment(organizationId, id): Promise<BillPaymentSnapshot | null> {
      const payment = await find.billPayment(organizationId, id);
      if (!payment || payment.status !== 'POSTED') return null;
      const allocations = await find.billAllocations(organizationId, { billPaymentId: id });
      return { payment, allocations, money: await money(organizationId, payment.method, payment.paymentAccountId, await chequeOf(organizationId, payment.method, { billPaymentId: id })) };
    },
    async supplier_credit(organizationId, id): Promise<SupplierCreditSnapshot | null> {
      const credit = await find.supplierCredit(organizationId, id);
      if (!credit) return null;
      const onExpenses: Array<SupplierCreditSnapshot['onExpenses'][number]> = [];
      let categoryId: string | null = null;
      for (const a of await find.creditApplications(organizationId, { creditId: id })) {
        const expense = a.expenseId ? await find.expense(organizationId, a.expenseId) : null;
        const bill = a.billId ? await find.bill(organizationId, a.billId) : null;
        categoryId ??= expense?.categoryId ?? bill?.categoryId ?? null;
        if (expense) onExpenses.push({ amountMinor: a.amountMinor, money: await expenseMoney(organizationId, expense) });
      }
      return { credit, categoryId, onExpenses };
    },
    conversion: (organizationId, id) => find.conversion(organizationId, id),
    async cheque(organizationId, id): Promise<ChequeSnapshot | null> {
      const cheque = await find.cheque(organizationId, id);
      return cheque ? { cheque, owner: await chequeOwner(organizationId, cheque) } : null;
    },
    own_withdrawal: (organizationId, id) => find.ownWithdrawal(organizationId, id),
  };

  async function loadReceivable(organizationId: string, id: string): Promise<ReceivableSnapshot | null> {
    const receivable = await find.receivable(organizationId, id);
    return receivable ? { receivable, document: backing(await find.documents(organizationId, { receivableId: id })) } : null;
  }

  async function chequeOwner(organizationId: string, c: ChequeRecord): Promise<ChequeSnapshot['owner']> {
    if (c.paymentId) {
      const p = await find.payment(organizationId, c.paymentId);
      return p?.status === 'POSTED' ? { ref: { type: 'payment', id: p.id }, paymentAccountId: p.paymentAccountId ?? null } : null;
    }
    if (c.billPaymentId) {
      const p = await find.billPayment(organizationId, c.billPaymentId);
      return p?.status === 'POSTED' ? { ref: { type: 'bill_payment', id: p.id }, paymentAccountId: p.paymentAccountId ?? null } : null;
    }
    const e = c.expenseId ? await find.expense(organizationId, c.expenseId) : null;
    return e && (e.approval ?? 'APPROVED') === 'APPROVED' ? { ref: { type: 'expense', id: e.id }, paymentAccountId: e.paymentAccountId ?? null } : null;
  }
  const chequeRefs = async (organizationId: string, owner: Owner) => refs('cheque', [(await find.chequeOf(organizationId, owner))?.id ?? []].flat());

  const dependents: { [T in SourceType]?: (organizationId: string, id: string) => Promise<SourceRef[]> } = {
    async receivable(organizationId, id) {
      return [
        ...refs('receivable_write_off', [id]),
        ...refs('receivable_credit', await find.creditIdsOn(organizationId, id)),
        ...refs('payment', (await find.allocations(organizationId, { receivableId: id })).filter((a) => !a.releasedAt).map((a) => a.paymentId)),
      ];
    },
    async payment(organizationId, id) {
      const invoices = (await find.documents(organizationId, { paymentId: id })).filter(isReceiptInvoice).map((d) => d.id);
      const notes = await Promise.all(invoices.map((invoice) => find.documents(organizationId, { originalId: invoice })));
      return [
        ...refs('receipt_invoice', [...invoices, ...notes.flat().filter((d) => d.docType === 'CREDIT_NOTE').map((d) => d.id)]),
        ...refs('refund', await find.refundIdsFrom(organizationId, id)),
        ...(await chequeRefs(organizationId, { paymentId: id })),
      ];
    },
    async bill(organizationId, id) {
      return [
        ...refs('bill_payment', (await find.billAllocations(organizationId, { billId: id })).map((a) => a.billPaymentId)),
        ...refs('supplier_credit', (await find.creditApplications(organizationId, { billId: id })).map((a) => a.creditId)),
      ];
    },
    async expense(organizationId, id) {
      return [...refs('supplier_credit', (await find.creditApplications(organizationId, { expenseId: id })).map((a) => a.creditId)), ...(await chequeRefs(organizationId, { expenseId: id }))];
    },
    bill_payment: (organizationId, id) => chequeRefs(organizationId, { billPaymentId: id }),
  };

  return {
    refs: (organizationId) => find.refs(organizationId),
    load: (organizationId, ref) => loaders[ref.type](organizationId, ref.id),
    dependents: async (organizationId, ref) => (await dependents[ref.type]?.(organizationId, ref.id)) ?? [],
  };
}
