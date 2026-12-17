import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord, ReceivableRecord } from '../../repositories/ports.js';
import type { PaymentRequestFacts } from '../payment-request.js';
import { settlementOf, stateOf } from '../settlement.js';

const doc = (o: Partial<IssuedDocumentRecord>) => ({ id: 'd1', docType: 'TAX_INVOICE', grossMinor: 600_000n, originalId: null, ...o }) as IssuedDocumentRecord;
const owed = (paidMinor: bigint, creditedMinor = 0n) => ({ paidMinor, creditedMinor }) as ReceivableRecord;

describe('settlementOf (MUT-664, D22)', () => {
  it('a tax invoice is open, partly paid or paid by its Owed', () => {
    expect(settlementOf(doc({}), owed(0n), [])).toEqual({ settledMinor: 0n, settlement: 'OPEN' });
    expect(settlementOf(doc({}), owed(100_000n, 50_000n), [])).toEqual({ settledMinor: 150_000n, settlement: 'PARTLY_PAID' });
    expect(settlementOf(doc({}), owed(600_000n), [])).toEqual({ settledMinor: 600_000n, settlement: 'PAID' });
  });

  it('MUT-2167: a tax invoice for a receipt (no Owed, linked to the receipt\'s Received) is paid in full from the start', () => {
    const forReceipt = doc({ receivableId: null, shareReceivableId: null, paymentId: 'p1', originalId: 'rc1' });
    expect(settlementOf(forReceipt, null, [])).toEqual({ settledMinor: 600_000n, settlement: 'PAID' });
    expect(stateOf(forReceipt, null, [], null, '2026-12-10')).toMatchObject({ outstandingMinor: 0n, overdue: false });
  });

  it('MUT-2168: a tax invoice billing a request\'s share is settled by what was paid past the part earlier documents covered', () => {
    const share = doc({ receivableId: null, shareReceivableId: 'o1', paymentId: null, grossMinor: 300_000n });
    const owedOf300 = (paidMinor: bigint) => ({ grossMinor: 1_000_000n, paidMinor, creditedMinor: 0n }) as ReceivableRecord;
    expect(settlementOf(share, owedOf300(700_000n), [])).toEqual({ settledMinor: 0n, settlement: 'OPEN' });
    expect(settlementOf(share, owedOf300(800_000n), [])).toEqual({ settledMinor: 100_000n, settlement: 'PARTLY_PAID' });
    expect(settlementOf(share, owedOf300(1_000_000n), [])).toEqual({ settledMinor: 300_000n, settlement: 'PAID' });
  });

  it('is cancelled when credit notes cover its gross', () => {
    expect(settlementOf(doc({}), owed(0n, 600_000n), [doc({ id: 'c1', docType: 'CREDIT_NOTE', originalId: 'd1', grossMinor: 600_000n })]).settlement).toBe('CANCELLED');
  });

  it('MUT-643: an invoice-receipt is paid until credit notes cover its gross, then cancelled', () => {
    const receipt = doc({ docType: 'TAX_INVOICE_RECEIPT' });
    expect(settlementOf(receipt, owed(300_000n, 300_000n), [doc({ id: 'c1', docType: 'CREDIT_NOTE', originalId: 'd1', grossMinor: 300_000n })])).toEqual({ settledMinor: 600_000n, settlement: 'PAID' });
    expect(settlementOf(receipt, owed(0n, 600_000n), [doc({ id: 'c1', docType: 'CREDIT_NOTE', originalId: 'd1', grossMinor: 600_000n })])).toEqual({ settledMinor: 600_000n, settlement: 'CANCELLED' });
  });

  it('a money document is paid; a credit note has no settlement', () => {
    expect(settlementOf(doc({ docType: 'RECEIPT', grossMinor: 100_000n }), null, [])).toEqual({ settledMinor: 100_000n, settlement: 'PAID' });
    expect(settlementOf(doc({ docType: 'CREDIT_NOTE' }), null, [])).toEqual({ settledMinor: null, settlement: null });
  });

  it('a payment request is settled by what its documents cover (MUT-662), not paid on issue', () => {
    const pr = doc({ docType: 'PAYMENT_REQUEST' });
    const facts = (status: PaymentRequestFacts['status'], coveredMinor: bigint) => ({ status, coveredMinor, linked: [], cancellation: null }) as PaymentRequestFacts;
    expect(settlementOf(pr, null, [])).toEqual({ settledMinor: 0n, settlement: 'OPEN' });
    expect(settlementOf(pr, null, [], facts('UNPAID', 0n))).toEqual({ settledMinor: 0n, settlement: 'OPEN' });
    expect(settlementOf(pr, null, [], facts('PARTLY_PAID', 200_000n))).toEqual({ settledMinor: 200_000n, settlement: 'PARTLY_PAID' });
    expect(settlementOf(pr, null, [], facts('PAID', 700_000n))).toEqual({ settledMinor: 600_000n, settlement: 'PAID' });
    expect(settlementOf(pr, null, [], facts('CANCELLED', 0n)).settlement).toBe('CANCELLED');
  });
});

describe('stateOf (MUT-1605)', () => {
  const dueOwed = (paidMinor: bigint, dueDate: string | null) => ({ paidMinor, creditedMinor: 0n, dueDate }) as ReceivableRecord;
  it('outstanding is gross minus settled; overdue only when unpaid or partly paid past its due date', () => {
    expect(stateOf(doc({}), dueOwed(100_000n, '2026-12-01'), [], null, '2026-12-09')).toMatchObject({ outstandingMinor: 500_000n, dueDate: '2026-12-01', overdue: true, settlement: 'PARTLY_PAID' });
    expect(stateOf(doc({}), dueOwed(0n, '2026-12-09'), [], null, '2026-12-09').overdue).toBe(false);
    expect(stateOf(doc({}), dueOwed(600_000n, '2026-12-01'), [], null, '2026-12-09')).toMatchObject({ outstandingMinor: 0n, overdue: false });
    expect(stateOf(doc({}), dueOwed(0n, null), [], null, '2026-12-09')).toMatchObject({ dueDate: null, overdue: false });
  });
  it('a cancelled invoice owes nothing; credit notes, receipts and invoice-receipts have no outstanding', () => {
    expect(stateOf(doc({}), dueOwed(0n, '2026-12-01'), [doc({ id: 'c', docType: 'CREDIT_NOTE', originalId: 'd1', grossMinor: 600_000n })], null, '2026-12-09')).toMatchObject({ outstandingMinor: 0n, overdue: false });
    for (const docType of ['CREDIT_NOTE', 'RECEIPT', 'TAX_INVOICE_RECEIPT'] as const) expect(stateOf(doc({ docType }), null, [], null, '2026-12-09').outstandingMinor).toBeNull();
  });
  it('a payment request owes what its documents have not covered', () => {
    const facts = { status: 'PARTLY_PAID', coveredMinor: 200_000n } as PaymentRequestFacts;
    expect(stateOf(doc({ docType: 'PAYMENT_REQUEST' }), dueOwed(0n, '2026-12-01'), [], facts, '2026-12-09')).toMatchObject({ outstandingMinor: 400_000n, overdue: true });
  });
});

describe('MUT-1975: a quote', () => {
  it('has no settlement, outstanding or due date, and is never overdue', () => {
    const quote = doc({ docType: 'QUOTE', validUntil: '2026-01-01' });
    expect(settlementOf(quote, null, [])).toEqual({ settledMinor: null, settlement: null });
    expect(stateOf(quote, null, [], null, '2027-01-01')).toEqual({ settledMinor: null, settlement: null, outstandingMinor: null, dueDate: null, overdue: false });
  });
});
