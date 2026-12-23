import { describe, expect, it } from 'vitest';
import { ApiError } from '../../api/client';
import { choosePayment, linkRefusalOf, listVisibility, resolveOutcome, waitingPayments, type OutcomeInput } from '../linkedPapers';

const base: OutcomeInput = { target: 'bill', kind: null, creditsOn: true, expenseNeedsReceipt: false, billOpen: true, waiting: [], paymentId: null };
const pays = [
  { billPaymentId: 'p1', expenseId: 'e1', paidOn: '2026-12-01' },
  { billPaymentId: 'p2', expenseId: 'e2', paidOn: '2026-12-14' },
];

describe('MUT-2178: the primary names the outcome (LP-5)', () => {
  const cases: Array<[string, Partial<OutcomeInput>, string, string]> = [
    ['delivery note on a bill', { kind: 'DELIVERY_NOTE' }, 'linked', 'link'],
    ['order on an expense', { target: 'expense', kind: 'ORDER' }, 'linked', 'link'],
    ['any kind on an issued document', { target: 'issued', kind: 'RECEIPT', waiting: pays }, 'linked', 'link'],
    ['no kind chosen', { kind: null }, 'linked', 'link'],
    ['receipt on an expense that needs one', { target: 'expense', kind: 'RECEIPT', expenseNeedsReceipt: true }, 'attached_receipt', 'attachAsReceipt'],
    ['receipt on an expense that has one', { target: 'expense', kind: 'TAX_INVOICE', expenseNeedsReceipt: false }, 'linked', 'link'],
    ['receipt on a bill with a payment waiting', { kind: 'RECEIPT', waiting: [pays[0]!] }, 'attached_payment', 'attachToPayment'],
    ['receipt on a bill with none waiting', { kind: 'RECEIPT' }, 'linked', 'link'],
    ['credit note on an open bill, credits on', { kind: 'CREDIT_NOTE' }, 'apply_credit', 'applyToBill'],
    ['credit note on an expense, credits on', { target: 'expense', kind: 'CREDIT_NOTE' }, 'apply_credit', 'applyToExpense'],
    ['credit note on a paid bill', { kind: 'CREDIT_NOTE', billOpen: false }, 'linked', 'link'],
    ['credit note, credits off', { kind: 'CREDIT_NOTE', creditsOn: false }, 'linked', 'link'],
  ];
  it.each(cases)('%s', (_name, input, outcome, labelKey) => {
    const r = resolveOutcome({ ...base, ...input });
    expect(r.outcome).toBe(outcome);
    expect(r.labelKey).toBe(labelKey);
  });

  it('two payments: the newest by default, the choice when made; the label follows it', () => {
    expect(resolveOutcome({ ...base, kind: 'RECEIPT', waiting: pays }).payment?.billPaymentId).toBe('p2');
    expect(resolveOutcome({ ...base, kind: 'RECEIPT', waiting: pays, paymentId: 'p1' }).payment?.billPaymentId).toBe('p1');
    expect(choosePayment([], null)).toBeNull();
  });
});

describe('MUT-2178: payments that need a receipt', () => {
  it('skips reversed payments and those already holding a receipt row', () => {
    const bill = {
      payments: [
        { billPaymentId: 'a', paidOn: '2026-12-01', status: 'POSTED', postedExpenseId: 'ea' },
        { billPaymentId: 'b', paidOn: '2026-12-02', status: 'POSTED', postedExpenseId: 'eb' },
        { billPaymentId: 'c', paidOn: '2026-12-03', status: 'REVERSED', postedExpenseId: null },
      ],
      linked: [{ source: 'PAYMENT_RECEIPT', billPaymentId: 'a' }],
    } as never;
    expect(waitingPayments(bill).map((p) => p.billPaymentId)).toEqual(['b']);
  });
});

describe('MUT-2178: visibility', () => {
  it('matches the matrix', () => {
    expect(listVisibility({ canWrite: true, rowsOtherThanCurrent: 0 })).toBe('link-only');
    expect(listVisibility({ canWrite: true, rowsOtherThanCurrent: 2 })).toBe('list');
    expect(listVisibility({ canWrite: false, rowsOtherThanCurrent: 0 })).toBe('none');
    expect(listVisibility({ canWrite: false, rowsOtherThanCurrent: 1 })).toBe('list-no-link');
  });
});

describe('MUT-429: why a link onto an expense was refused', () => {
  const refused = (status: number, code: ConstructorParameters<typeof ApiError>[1], reason?: string) => new ApiError(status, code, 'x', reason ? { reason } : null);
  it.each([
    ['the expense holds the most receipts', refused(422, 'VALIDATION_FAILED' as never, 'TOO_MANY_RECEIPTS'), 'expense', 'full'],
    ['another validation failure', refused(422, 'VALIDATION_FAILED' as never, 'ATTACHMENT_NOT_READY'), 'expense', 'other'],
    ['the expense was deleted', refused(404, 'NOT_FOUND' as never, 'EXPENSE_NOT_FOUND'), 'expense', 'expenseGone'],
    ['the file was filed meanwhile', refused(409, 'CONFLICT' as never, 'RECEIPT_ALREADY_FILED'), 'expense', 'alreadyFiled'],
    ['a missing file is not the expense', refused(404, 'NOT_FOUND' as never, 'RECEIPT_NOT_FOUND'), 'expense', 'other'],
    ['a server failure', refused(500, 'INTERNAL' as never), 'expense', 'other'],
    ['a network failure', new Error('offline'), 'expense', 'other'],
    ['the same answer from a bill keeps the generic line', refused(422, 'VALIDATION_FAILED' as never, 'TOO_MANY_RECEIPTS'), 'bill', 'other'],
  ])('%s', (_name, error, target, line) => {
    expect(linkRefusalOf(error, target as 'expense' | 'bill')).toBe(line);
  });
});
