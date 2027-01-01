import { malafatFirmOn } from './portal';
import { FakeApi, payment, receivable } from './portalApi';
import type { StubFinding } from './booksCheckStub';

/** MUT-1894: a connected firm whose money MTB3A owns: a client with an open installment, a payment recorded in Malafat, a pair. */
const CLIENT = '00000000-0000-4000-8000-000000000000';
export const RECORDED = '0000d001-0000-4000-8000-000000000001';
export const INSTALLMENT_ID = receivable(1, { customerId: CLIENT, gross: '1000.00' }).id;
const pair = (n: number, blocked: string | null): StubFinding => ({
  id: `0000d002-0000-4000-8000-00000000000${n}`, rule: 'R27', confidence: 'SUGGESTED', action: 'JOIN_PAYMENTS',
  actionArgs: {
    keepPaymentId: `0000d003-0000-4000-8000-00000000000${n}`, keepNumber: `PAY-2026-000${n}`, keepOn: '2026-11-18', keepAmountMinor: '40000', keepCustomer: blocked ? 'Client 2' : null, keepProject: null, keepFrom: 'MTB3A',
    dropPaymentId: `0000d004-0000-4000-8000-00000000000${n}`, dropNumber: `PAY-2026-001${n}`, dropOn: '2026-11-19', dropAmountMinor: '40000', dropCustomer: blocked ? 'Client 2' : 'Client 1', dropProject: 'Appeal', dropFrom: 'MALAFAT',
    currency: 'ILS', blocked,
  } as unknown as StubFinding['actionArgs'],
  receiptIds: [], expenseIds: [], candidates: [], subjectOn: '2026-11-19',
});

export const malafatFirmWorld = () =>
  new FakeApi({
    profiles: [malafatFirmOn()],
    clients: 2,
    receivables: [receivable(1, { customerId: CLIENT, gross: '1000.00', origin: 'INSTALLMENT', title: 'First installment' })],
    // MUT-2560: the recorded payment is a payment too, so «Same payment» can put its money on the ticked installment.
    payments: [{ ...payment(9, { customerId: CLIENT, amount: '400.00', receivedOn: '2026-11-19', number: 'PAY-2026-0009' }), id: RECORDED, captureSource: 'malafat' }],
    lookalikes: [{ id: RECORDED, number: 'PAY-2026-0009', amount: '400.00', withheld: '0.00', unallocated: '400.00', currency: 'ILS', receivedOn: '2026-11-19', method: 'BANK', customer: { id: CLIENT, name: 'Client 1' }, project: null, recordedIn: 'MALAFAT', onStatement: false, document: null, version: 1 }],
    booksCheck: { findings: [pair(1, null), pair(2, 'BOTH_DOCUMENTS')], subjects: { receipts: {}, expenses: {} } },
  });
