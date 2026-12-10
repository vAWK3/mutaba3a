import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { assertNotAbsurdDate, assertNotTooOld, boundedDate, DAYS_IN_FUTURE_LIMIT, DAYS_IN_PAST_LIMIT, toInstallmentSpecs } from '../compose.js';

/** MUT-227: the ten-year floor on money dates, and the `bound` both ends of the range now report. */

const today = '2026-10-12';
const floor = '2016-10-04'; // today − 3660 days

function detailsOf(fn: () => void): Record<string, unknown> {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(ApiError);
    return (err as ApiError).details as Record<string, unknown>;
  }
  return expect.unreachable('expected a DATE_INVALID');
}

describe('assertNotTooOld (MUT-227)', () => {
  it('is 3660 days, the same span as the ceiling', () => {
    expect(DAYS_IN_PAST_LIMIT).toBe(3660);
    expect(DAYS_IN_PAST_LIMIT).toBe(DAYS_IN_FUTURE_LIMIT);
  });

  it('accepts the floor day itself and anything later', () => {
    expect(() => assertNotTooOld(floor, today, 'occurredOn')).not.toThrow();
    expect(() => assertNotTooOld(today, today, 'occurredOn')).not.toThrow();
  });

  it('refuses the day before the floor, naming the field and the past bound', () => {
    expect(detailsOf(() => assertNotTooOld('2016-10-03', today, 'occurredOn'))).toEqual({ reason: 'DATE_INVALID', field: 'occurredOn', bound: 'past' });
  });

  it('refuses a typo year like 0001-01-01', () => {
    expect(detailsOf(() => assertNotTooOld('0001-01-01', today, 'receivedOn'))).toMatchObject({ field: 'receivedOn', bound: 'past' });
  });

  it('says what is wrong in the message', () => {
    expect(() => assertNotTooOld('2006-10-12', today, 'paidAt')).toThrow('paidAt is more than ten years ago');
  });
});

describe('assertNotAbsurdDate reports the future bound (MUT-227)', () => {
  it('refuses a date more than ten years ahead with bound future', () => {
    expect(detailsOf(() => assertNotAbsurdDate('2036-10-30', today, 'receivedOn'))).toEqual({ reason: 'DATE_INVALID', field: 'receivedOn', bound: 'future' });
  });
});

describe('boundedDate and installment dates (MUT-232)', () => {
  it('accepts the floor day, today and the ceiling day; refuses floor − 1, 0001-01-01 and 9999-12-31', () => {
    expect(boundedDate(floor, today, 'effectiveDate')).toBe(floor);
    expect(boundedDate(today, today, 'effectiveDate')).toBe(today);
    expect(detailsOf(() => boundedDate('2016-10-03', today, 'effectiveDate'))).toEqual({ reason: 'DATE_INVALID', field: 'effectiveDate', bound: 'past' });
    expect(detailsOf(() => boundedDate('0001-01-01', today, 'effectiveDate'))).toMatchObject({ bound: 'past' });
    expect(detailsOf(() => boundedDate('9999-12-31', today, 'effectiveDate'))).toEqual({ reason: 'DATE_INVALID', field: 'effectiveDate', bound: 'future' });
  });

  const spec = (trigger: { type: 'DATE'; date: string }, dueDate?: string) => [{ label: 'x', amount: '100.00', trigger, ...(dueDate ? { dueDate } : {}) }];
  it('bounds an installment trigger date and its due date', () => {
    expect(() => toInstallmentSpecs(spec({ type: 'DATE', date: '2026-11-01' }, '2026-12-01'), 'ILS', today)).not.toThrow();
    expect(detailsOf(() => toInstallmentSpecs(spec({ type: 'DATE', date: '0001-01-01' }), 'ILS', today))).toEqual({ reason: 'DATE_INVALID', field: 'installments[0].trigger.date', bound: 'past' });
    expect(detailsOf(() => toInstallmentSpecs(spec({ type: 'DATE', date: '2016-10-03' }), 'ILS', today))).toMatchObject({ bound: 'past' });
    expect(detailsOf(() => toInstallmentSpecs(spec({ type: 'DATE', date: '9999-12-31' }), 'ILS', today))).toMatchObject({ bound: 'future' });
    expect(detailsOf(() => toInstallmentSpecs(spec({ type: 'DATE', date: '2026-11-01' }, '9999-12-31'), 'ILS', today))).toEqual({ reason: 'DATE_INVALID', field: 'installments[0].dueDate', bound: 'future' });
  });
});
