import { describe, expect, it } from 'vitest';
import {
  addDays,
  billDueLabel,
  billListQuery,
  billsVisible,
  billsWritable,
  billTone,
  daysBetween,
  defaultDueDate,
  DUE_SOON_DAYS,
  homeBillsDue,
  leftAfter,
  owedCurrencies,
  payAmountError,
  payablesBlock,
} from '../billRules';
import type { Bill, PayablesSummary } from '../../api/client';

/** MUT-309: the portal's bill rules, pure (design brief §6). */

const TODAY = '2026-11-29';

function bill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: 'b1',
    vendorId: 'v1',
    vendor: 'Al-Quds Office Supplies',
    currency: 'ILS',
    amount: '1170.00',
    vat: null,
    issueDate: '2026-11-01',
    dueDate: '2026-12-20',
    status: 'OPEN',
    paymentState: 'UNPAID',
    paid: '0.00',
    outstanding: '1170.00',
    overdue: false,
    daysOverdue: 0,
    title: null,
    reference: null,
    notes: null,
    categoryId: null,
    receiptIds: [],
    createdByUserId: null,
    version: 1,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  } as Bill;
}

describe('billsVisible / billsWritable (ADR-360 d1, d8)', () => {
  const firm = { firm: true, access: { bills: 'read-write' as const } };

  it('shows bills on a firm profile that may read them, signed in', () => {
    expect(billsVisible(firm, false)).toBe(true);
    expect(billsVisible({ firm: true, access: { bills: 'read' } }, false)).toBe(true);
  });

  it('hides them on a profile that is not a firm, that may not read bills, or on this device', () => {
    expect(billsVisible({ firm: false, access: { bills: 'read-write' } }, false)).toBe(false);
    expect(billsVisible({ firm: true, access: { bills: 'none' } }, false)).toBe(false);
    // An older server without the row: no bills.
    expect(billsVisible({ firm: true, access: {} }, false)).toBe(false);
    expect(billsVisible(firm, true)).toBe(false);
  });

  it('writes only with read-write access on a writable profile', () => {
    expect(billsWritable(firm, true)).toBe(true);
    expect(billsWritable(firm, false)).toBe(false);
    expect(billsWritable({ firm: true, access: { bills: 'read' } }, true)).toBe(false);
    expect(billsWritable({ firm: false, access: { bills: 'read-write' } }, true)).toBe(false);
  });
});

describe('dates', () => {
  it('adds days across a month and a year end', () => {
    expect(addDays('2026-11-29', 3)).toBe('2026-12-02');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('counts calendar days between two dates, either way', () => {
    expect(daysBetween('2026-11-29', '2026-12-01')).toBe(2);
    expect(daysBetween('2026-11-29', '2026-11-19')).toBe(-10);
    expect(daysBetween('2026-11-29', '2026-11-29')).toBe(0);
  });

  it('defaults a due date to the bill date plus 30 days (D5)', () => {
    expect(defaultDueDate('2026-11-01')).toBe('2026-12-01');
    expect(defaultDueDate('2026-01-31')).toBe('2026-03-02');
  });
});

describe('billTone (DR7 as D3 adjusts it)', () => {
  it('reads paid once settled, whatever the date', () => {
    expect(billTone(bill({ status: 'SETTLED', paid: '1170.00', outstanding: '0.00', dueDate: '2026-01-01' }), TODAY)).toBe('paid');
  });

  it('reads overdue when due before today and something is left', () => {
    expect(billTone(bill({ dueDate: '2026-11-28' }), TODAY)).toBe('overdue');
    expect(billTone(bill({ dueDate: '2026-11-19', paid: '100.00', outstanding: '1070.00', paymentState: 'PARTIAL' }), TODAY)).toBe('overdue');
  });

  it('reads due today, then due soon up to seven days ahead (D6), then partial or plain open', () => {
    expect(billTone(bill({ dueDate: TODAY }), TODAY)).toBe('dueToday');
    expect(billTone(bill({ dueDate: '2026-11-30' }), TODAY)).toBe('dueSoon');
    expect(billTone(bill({ dueDate: addDays(TODAY, DUE_SOON_DAYS) }), TODAY)).toBe('dueSoon');
    expect(billTone(bill({ dueDate: addDays(TODAY, DUE_SOON_DAYS + 1) }), TODAY)).toBe('open');
    expect(billTone(bill({ dueDate: '2027-01-15', paid: '500.00', outstanding: '670.00', paymentState: 'PARTIAL' }), TODAY)).toBe('partial');
  });
});

describe('billDueLabel', () => {
  it('names how late or how soon, with the count for plurals', () => {
    expect(billDueLabel(bill({ dueDate: '2026-11-19' }), TODAY)).toEqual({ key: 'hosted.bills.due.late', count: 10 });
    expect(billDueLabel(bill({ dueDate: TODAY }), TODAY)).toEqual({ key: 'hosted.bills.due.today' });
    expect(billDueLabel(bill({ dueDate: '2026-12-02' }), TODAY)).toEqual({ key: 'hosted.bills.due.inDays', count: 3 });
    expect(billDueLabel(bill({ dueDate: '2027-01-15' }), TODAY)).toEqual({ key: 'hosted.bills.due.on', date: '2027-01-15' });
    expect(billDueLabel(bill({ status: 'SETTLED', paid: '1170.00', outstanding: '0.00' }), TODAY)).toBeNull();
  });
});

describe('payAmountError / leftAfter', () => {
  it('needs an amount above zero, in the currency digits, not more than what is left', () => {
    expect(payAmountError('', '670.00', 'ILS')).toBe('required');
    expect(payAmountError('abc', '670.00', 'ILS')).toBe('invalid');
    expect(payAmountError('1.234', '670.00', 'ILS')).toBe('invalid');
    expect(payAmountError('0', '670.00', 'ILS')).toBe('zero');
    expect(payAmountError('670.01', '670.00', 'ILS')).toBe('over');
    expect(payAmountError('670', '670.00', 'ILS')).toBeNull();
    expect(payAmountError('1,000.5', '2000.00', 'ILS')).toBeNull();
    expect(payAmountError('10.125', '20.000', 'JOD')).toBeNull();
  });

  it('says what is left after the payment, or nothing while the amount is unusable', () => {
    expect(leftAfter('670.00', '500', 'ILS')).toBe('170.00');
    expect(leftAfter('670.00', '670.00', 'ILS')).toBe('0.00');
    expect(leftAfter('670.00', '900', 'ILS')).toBeNull();
    expect(leftAfter('670.00', '', 'ILS')).toBeNull();
    expect(leftAfter('20.000', '0.125', 'JOD')).toBe('19.875');
  });
});

describe('billListQuery', () => {
  it('maps the page filter to the API (Open is the default)', () => {
    expect(billListQuery(undefined)).toEqual({ status: 'OPEN' });
    expect(billListQuery('open')).toEqual({ status: 'OPEN' });
    expect(billListQuery('overdue')).toEqual({ status: 'OPEN', overdue: 'true' });
    expect(billListQuery('paid')).toEqual({ status: 'SETTLED' });
  });
});

describe('homeBillsDue (AC9)', () => {
  it('lists overdue first (most late first), then due within seven days, and nothing further out or paid', () => {
    const bills = [
      bill({ id: 'soon', dueDate: '2026-12-02' }),
      bill({ id: 'later', dueDate: '2027-01-15' }),
      bill({ id: 'late10', dueDate: '2026-11-19' }),
      bill({ id: 'paid', dueDate: '2026-11-01', status: 'SETTLED', paid: '1170.00', outstanding: '0.00' }),
      bill({ id: 'late75', dueDate: '2026-09-15' }),
      bill({ id: 'today', dueDate: TODAY }),
    ];
    expect(homeBillsDue(bills, TODAY, 10).map((b) => b.id)).toEqual(['late75', 'late10', 'today', 'soon']);
    expect(homeBillsDue(bills, TODAY, 2).map((b) => b.id)).toEqual(['late75', 'late10']);
  });
});

describe('payables per currency (ADR-004)', () => {
  const summary: PayablesSummary = {
    asOf: TODAY,
    currencies: [
      { currency: 'ILS', outstanding: '3930.00', overdue: '3260.00', openBills: 3, overdueBills: 2, aging: { notDue: '670.00', days1To30: '860.00', days31To60: '0.00', days60Plus: '2400.00' } },
      { currency: 'USD', outstanding: '240.00', overdue: '0.00', openBills: 1, overdueBills: 0, aging: { notDue: '240.00', days1To30: '0.00', days31To60: '0.00', days60Plus: '0.00' } },
    ],
  };

  it('picks one currency block, or zeros for a currency with no open bills', () => {
    expect(payablesBlock(summary, 'USD')?.outstanding).toBe('240.00');
    expect(payablesBlock(summary, 'EUR')).toEqual({ currency: 'EUR', outstanding: '0.00', overdue: '0.00', openBills: 0, overdueBills: 0, aging: { notDue: '0.00', days1To30: '0.00', days31To60: '0.00', days60Plus: '0.00' } });
    expect(payablesBlock(summary, 'JOD')?.outstanding).toBe('0.000');
  });

  it('offers the union of what we are owed and what we owe, in order, once each', () => {
    expect(owedCurrencies(['ILS'], summary)).toEqual(['ILS', 'USD']);
    expect(owedCurrencies(['USD', 'EUR'], summary)).toEqual(['USD', 'EUR', 'ILS']);
    expect(owedCurrencies([], undefined)).toEqual([]);
  });
});
