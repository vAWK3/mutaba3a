import { describe, expect, it } from 'vitest';
import { endOf, firstDateFor, formError, isLate, liveFor, repeatable, type RepeatForm, type RepeatSchedule } from '../repeatRules';

const form = (over: Partial<RepeatForm> = {}): RepeatForm => ({ interval: 1, day: 1, firstDate: '2027-01-01', endKind: 'none', count: '', endDate: '', ...over });

describe('the repeat rules (MUT-2219)', () => {
  it('the first date is the next one on the day, after today', () => {
    expect(firstDateFor(1, '2026-12-18')).toBe('2027-01-01');
    expect(firstDateFor(28, '2026-12-18')).toBe('2026-12-28');
    expect(firstDateFor(18, '2026-12-18')).toBe('2027-01-18');
    expect(firstDateFor(0, '2026-12-18')).toBe('2026-12-31');
    expect(firstDateFor(0, '2026-12-31')).toBe('2027-01-31');
    expect(firstDateFor(0, '2027-01-31')).toBe('2027-02-28');
  });

  it('an end is never, a count from 1 to 600, or a date', () => {
    expect(endOf(form())).toEqual({ kind: 'none' });
    expect(endOf(form({ endKind: 'count', count: '12' }))).toEqual({ kind: 'count', count: 12 });
    expect(endOf(form({ endKind: 'count', count: '0' }))).toBeNull();
    expect(endOf(form({ endKind: 'count', count: '601' }))).toBeNull();
    expect(endOf(form({ endKind: 'date', endDate: '2027-06-01' }))).toEqual({ kind: 'date', date: '2027-06-01' });
    expect(endOf(form({ endKind: 'date', endDate: '' }))).toBeNull();
  });

  it('a form is wrong with a first date not after today, or an end before the first date', () => {
    expect(formError(form(), '2026-12-18')).toBeNull();
    expect(formError(form({ firstDate: '2026-12-18' }), '2026-12-18')).toBe('first');
    expect(formError(form({ endKind: 'date', endDate: '2026-12-01' }), '2026-12-18')).toBe('end');
    expect(formError(form({ endKind: 'count', count: '' }), '2026-12-18')).toBe('end');
  });

  it('a date is late once it has passed; only invoices, payment requests and invoice-receipts with a customer repeat', () => {
    expect(isLate('2026-12-17', '2026-12-18')).toBe(true);
    expect(isLate('2026-12-18', '2026-12-18')).toBe(false);
    expect(repeatable({ docType: 'TAX_INVOICE', customerId: 'c' })).toBe(true);
    expect(repeatable({ docType: 'TAX_INVOICE', customerId: null })).toBe(false);
    expect(repeatable({ docType: 'QUOTE', customerId: 'c' })).toBe(false);
  });

  it('a document page lists the live schedules of its customer and type', () => {
    const s = (over: Partial<RepeatSchedule>) => ({ id: 'a', customerId: 'c', docType: 'TAX_INVOICE', state: 'ACTIVE', ...over }) as RepeatSchedule;
    expect(liveFor([s({}), s({ id: 'b', state: 'ENDED' }), s({ id: 'c2', customerId: 'x' }), s({ id: 'd', docType: 'PAYMENT_REQUEST' }), s({ id: 'e', state: 'PAUSED' })], { customerId: 'c', docType: 'TAX_INVOICE' }).map((x) => x.id)).toEqual(['a', 'e']);
  });
});
