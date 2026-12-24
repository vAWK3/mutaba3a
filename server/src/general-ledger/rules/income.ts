import type { CreditRecord, PaymentRecord, ReceivableRecord, RefundRecord } from '../../repositories/ports.js';
import type { SourceRef, SourceRule } from '../journal.js';
import {
  BAD_DEBTS, CUSTOMERS, documentRate, entryRate, homeShare, incomeAccount, line, moneyIn, plainIncome, settledAccount, VAT_OUTPUT, WITHHELD, type BackingDocument, type Money,
} from './shared.js';

/**
 * MUT-1282: income and the money that settles it. The VAT accounts follow the VAT report: an Owed whose VAT is only the
 * person's own split (`pricesIncludeVat` set, ADR-621) is no tax event until a tax invoice takes it over.
 */
export interface ReceivableSnapshot {
  receivable: ReceivableRecord;
  document: BackingDocument | null;
}

const receivableRef = (id: string): SourceRef => ({ type: 'receivable', id });
const paymentRef = (id: string): SourceRef => ({ type: 'payment', id });
const about = (r: Pick<ReceivableRecord, 'customerId' | 'projectId'>) => ({ dimensions: { customerId: r.customerId, projectId: r.projectId } });
const isTaxEvent = (r: ReceivableRecord) => r.pricesIncludeVat === null || r.pricesIncludeVat === undefined;
const vatOf = (r: ReceivableRecord, vat: bigint) => (isTaxEvent(r) ? vat : 0n);

export const receivableRule: SourceRule<ReceivableSnapshot> = {
  propose({ receivable: r, document }, context) {
    const vat = vatOf(r, r.vatMinor);
    return {
      entryDate: r.postingDate, gap: 'ROUNDING', sourceVersion: r.version, documentRef: document?.id ?? null, fixedRate: documentRate(document, r.currency, context),
      lines: [
        line(CUSTOMERS, 'DEBIT', r.grossMinor, r.currency, about(r)),
        line(incomeAccount(r.vatTreatment, r.vatRateBasisPoints), 'CREDIT', r.grossMinor - vat, r.currency, about(r)),
        line(VAT_OUTPUT, 'CREDIT', vat, r.currency, about(r)),
      ],
    };
  },
};

/** What the person gave up collecting. Its VAT relief is the accountant's question 6. */
export const writeOffRule: SourceRule<ReceivableSnapshot> = {
  needs: ({ receivable }) => [receivableRef(receivable.id)],
  propose({ receivable: r }, context) {
    if (!r.writtenOffMinor || !r.writtenOffOn) return null;
    return {
      entryDate: r.writtenOffOn, gap: 'ROUNDING', sourceVersion: r.version, fixedRate: entryRate(context.entryOf(receivableRef(r.id))),
      lines: [line(CUSTOMERS, 'CREDIT', r.writtenOffMinor, r.currency, about(r)), line(BAD_DEBTS, 'DEBIT', r.writtenOffMinor, r.currency, about(r))],
    };
  },
};

export interface CreditSnapshot {
  credit: CreditRecord;
  receivable: ReceivableRecord;
  document: BackingDocument | null;
}

export const creditRule: SourceRule<CreditSnapshot> = {
  needs: ({ credit }) => [receivableRef(credit.receivableId)],
  propose({ credit: c, receivable: r, document }, context) {
    const vat = vatOf(r, c.vatMinor);
    return {
      entryDate: c.effectiveDate, gap: 'ROUNDING', documentRef: document?.id ?? null, fixedRate: entryRate(context.entryOf(receivableRef(r.id))),
      lines: [
        line(CUSTOMERS, 'CREDIT', c.amountMinor, r.currency, about(r)),
        line(incomeAccount(r.vatTreatment, r.vatRateBasisPoints), 'DEBIT', c.amountMinor - vat, r.currency, about(r)),
        line(VAT_OUTPUT, 'DEBIT', vat, r.currency, about(r)),
      ],
    };
  },
};

export interface PaymentSnapshot {
  payment: PaymentRecord;
  money: Money;
  /** Live allocations, oldest first. */
  allocations: ReadonlyArray<{ receivableId: string; amountMinor: bigint }>;
  /** It settled an Owed at some time, a released allocation included. */
  everAllocated: boolean;
  document: BackingDocument | null;
}

/**
 * A Received that never settled an Owed is income itself: the summaries count it so, and nothing else would. Money a partner
 * recorded (Malafat) waits for its charge, and what is left of money that did settle something is the client's: both stay on
 * the customers account until it is used.
 */
export const isOwnIncome = ({ payment, everAllocated }: Pick<PaymentSnapshot, 'payment' | 'everAllocated'>): boolean => !everAllocated && payment.origin !== 'INTEGRATION';

export const paymentRule: SourceRule<PaymentSnapshot> = {
  needs: ({ allocations }) => allocations.map((a) => receivableRef(a.receivableId)),
  propose(snapshot, context) {
    const { payment: p, money, allocations, document } = snapshot;
    if (p.status !== 'POSTED') return null;
    const withheld = p.withheldMinor ?? 0n;
    const dimensions = { customerId: p.customerId, projectId: p.projectId };
    const allocated = allocations.reduce((sum, a) => sum + a.amountMinor, 0n);
    return {
      entryDate: p.receivedOn, gap: 'FX_DIFFERENCE', sourceVersion: p.version, documentRef: document?.id ?? null, fixedRate: documentRate(document, p.currency, context),
      lines: [
        line(moneyIn(money), 'DEBIT', p.amountMinor - withheld, p.currency, { dimensions: { ...dimensions, paymentAccountId: p.paymentAccountId ?? null } }),
        line(WITHHELD, 'DEBIT', withheld, p.currency, { dimensions }),
        ...allocations.map((a) => line(CUSTOMERS, 'CREDIT', a.amountMinor, p.currency, { settles: true, dimensions, homeMinor: homeShare(context.entryOf(receivableRef(a.receivableId)), a.amountMinor) })),
        line(isOwnIncome(snapshot) ? plainIncome(context) : CUSTOMERS, 'CREDIT', p.amountMinor - allocated, p.currency, { settles: true, dimensions }),
      ],
    };
  },
};

export interface ReceiptInvoiceSnapshot {
  document: BackingDocument & { documentDate: string; currency: string; vatMinor: bigint };
  /** MUT-2194: `document` is a credit note on such a tax invoice: the same lines the other way. */
  credits: boolean;
  payment: PaymentRecord;
  everAllocated: boolean;
}

/** A tax invoice for money already received (MUT-2167): the money is the income, and this turns its VAT part into VAT, on the invoice's date. */
export const receiptInvoiceRule: SourceRule<ReceiptInvoiceSnapshot> = {
  needs: ({ payment }) => [paymentRef(payment.id)],
  propose({ document: d, credits, payment: p, everAllocated }, context) {
    // Once the money settles an Owed, that Owed's own entry carries the VAT.
    if (p.status !== 'POSTED' || everAllocated) return null;
    const dimensions = { customerId: p.customerId, projectId: p.projectId };
    return {
      entryDate: d.documentDate, gap: 'ROUNDING', documentRef: d.id, fixedRate: documentRate(d, d.currency, context) ?? entryRate(context.entryOf(paymentRef(p.id))),
      lines: [line(VAT_OUTPUT, credits ? 'DEBIT' : 'CREDIT', d.vatMinor, d.currency, { dimensions }), line(isOwnIncome({ payment: p, everAllocated }) ? plainIncome(context) : CUSTOMERS, credits ? 'CREDIT' : 'DEBIT', d.vatMinor, d.currency, { dimensions })],
    };
  },
};

export interface RefundSnapshot {
  refund: RefundRecord;
  document: BackingDocument | null;
}

/** Money given back: it leaves at its own day's rate, and closes the client's credit at the rate of the money it came from. */
export const refundRule: SourceRule<RefundSnapshot> = {
  needs: ({ refund }) => refund.sources.map((s) => paymentRef(s.paymentId)),
  propose({ refund: f, document }, context) {
    const dimensions = { customerId: f.customerId };
    const out = settledAccount({ method: f.method, paymentAccountId: null, paymentAccountKind: null, byCheque: false });
    return {
      entryDate: f.refundedOn, gap: 'FX_DIFFERENCE', documentRef: document?.id ?? null,
      lines: [
        ...f.sources.map((s) => line(CUSTOMERS, 'DEBIT', s.amountMinor, f.currency, { dimensions, homeMinor: homeShare(context.entryOf(paymentRef(s.paymentId)), s.amountMinor) })),
        line(out, 'CREDIT', f.amountMinor, f.currency, { dimensions }),
      ],
    };
  },
};
