import { describe, expect, it } from 'vitest';
import { makeBillRefusalKey, paidAnswerEvent, paidHowAsked, unpaidOffered, updatePaidWith } from '../paidHow';

describe('paid how (MUT-1420)', () => {
  const business = { type: 'BUSINESS' as const, access: { bills: 'read-write' as const } };

  it('asks on business and firm profiles, never on a personal one', () => {
    expect(paidHowAsked({ type: 'BUSINESS' })).toBe(true);
    expect(paidHowAsked({ type: null })).toBe(true);
    expect(paidHowAsked({ type: 'PERSONAL' })).toBe(false);
  });

  it('offers Not paid yet only where bills may be written, signed in', () => {
    expect(unpaidOffered(business, false, true)).toBe(true);
    expect(unpaidOffered(business, true, true)).toBe(false);
    expect(unpaidOffered(business, false, false)).toBe(false);
    expect(unpaidOffered({ type: 'BUSINESS', access: { bills: 'read' } }, false, true)).toBe(false);
    expect(unpaidOffered({ type: 'PERSONAL', access: { bills: 'read-write' } }, false, true)).toBe(false);
  });

  it('sends paidWith on an edit only when it changed, null when cleared', () => {
    expect(updatePaidWith({ paidWith: null }, '')).toEqual({});
    expect(updatePaidWith({ paidWith: 'CARD' }, 'CARD')).toEqual({});
    expect(updatePaidWith({ paidWith: null }, 'CASH')).toEqual({ paidWith: 'CASH' });
    expect(updatePaidWith({ paidWith: 'CASH' }, '')).toEqual({ paidWith: null });
  });

  it('names the answer for the event, and the refusal for the person', () => {
    expect(paidAnswerEvent('BANK')).toBe('bank');
    expect(paidAnswerEvent('unpaid')).toBe('unpaid');
    expect(paidAnswerEvent('')).toBe('none');
    expect(makeBillRefusalKey('FROM_STATEMENT')).toBe('hosted.paidHow.errors.FROM_STATEMENT');
    expect(makeBillRefusalKey('SOMETHING_NEW')).toBe('hosted.paidHow.errors.generic');
    expect(makeBillRefusalKey(undefined)).toBe('hosted.paidHow.errors.generic');
  });
});

describe('the due date of Not paid yet', () => {
  it('is the picked date, else the expense date plus the profile days', async () => {
    const { effectiveDueOn } = await import('../paidHow');
    expect(effectiveDueOn('', '2026-12-08', 30)).toBe('2027-01-07');
    expect(effectiveDueOn('2026-12-20', '2026-12-08', 30)).toBe('2026-12-20');
  });

  it('is empty, never a throw, while the expense date is cleared or half typed (MUTABA3A-WEB-D)', async () => {
    const { effectiveDueOn } = await import('../paidHow');
    expect(effectiveDueOn('', '', 30)).toBe('');
    expect(effectiveDueOn('', '2026-12', 30)).toBe('');
    expect(effectiveDueOn('', '2026-13-45', 30)).toBe('');
    expect(effectiveDueOn('', '2026-12-08', Number.NaN)).toBe('');
    expect(effectiveDueOn('2026-12-20', '', 30)).toBe('2026-12-20');
  });
});
