import { describe, expect, it } from 'vitest';
import { pickProfile, usualCategory, type PickInput, type VendorCharge } from '../profile-suggestion.js';

const charge = (profileId: string, date: string, over: Partial<VendorCharge> = {}): VendorCharge => ({ profileId, vendorKeys: ['acme'], date, amountMinor: 5000n, currency: 'ILS', categoryId: null, cardTail: null, ...over });
const row = { vendorKey: 'acme', date: '2027-03-10', amountMinor: 5000n, currency: 'ILS', cardTail: '4411' };
const pick = (charges: VendorCharge[], over: Partial<PickInput> = {}) => pickProfile({ row, charges, ...over });

describe('MUT-2768: which profile a row belongs to', () => {
  it('speaks from the last charges when they are in one profile', () => {
    expect(pick([charge('a', '2027-01-20', { amountMinor: 1n })])).toMatchObject({ id: 'a', reason: 'last', count: 1 });
    expect(pick([1, 2, 3, 4, 5, 6].map((d) => charge(d === 1 ? 'b' : 'a', `2027-02-0${d}`, { amountMinor: 1n })))).toMatchObject({ id: 'a', reason: 'last', count: 5 });
    expect(pick([charge('a', '2027-02-01', { amountMinor: 1n }), charge('b', '2027-02-02', { amountMinor: 2n })])).toBeNull();
  });

  it('knows a monthly charge among three profiles', () => {
    const charges = [charge('a', '2027-01-09'), charge('a', '2027-02-11'), charge('b', '2027-02-20', { amountMinor: 1n }), charge('c', '2027-02-21', { amountMinor: 2n })];
    expect(pick(charges)).toMatchObject({ id: 'a', reason: 'monthly', count: 2 });
  });

  it('reads the day of month across a month’s end', () => {
    expect(pickProfile({ row: { ...row, date: '2027-03-01' }, charges: [charge('a', '2026-12-31'), charge('a', '2027-01-30'), charge('b', '2027-02-15', { amountMinor: 1n })] })).toMatchObject({ reason: 'monthly' });
  });

  it('speaks from the card after three charges on it', () => {
    const on = (p: string, d: string) => charge(p, d, { amountMinor: 1n, cardTail: '4411' });
    const elsewhere = charge('b', '2027-02-25', { amountMinor: 2n, cardTail: '9000' });
    expect(pick([on('a', '2027-01-01'), on('a', '2027-01-15'), on('a', '2027-02-01'), elsewhere])).toMatchObject({ id: 'a', reason: 'card', count: 3 });
    expect(pick([on('a', '2027-01-01'), on('a', '2027-01-15'), elsewhere])).toBeNull();
  });

  it('says nothing when two habits disagree', () => {
    const charges = [charge('a', '2026-11-10'), charge('a', '2026-12-10'), ...[1, 2, 3, 4, 5].map((d) => charge('b', `2027-02-0${d}`, { amountMinor: 1n }))];
    expect(pick(charges)).toBeNull();
  });

  it('lets a fact decide alone, and two facts that differ cancel', () => {
    const habit = [charge('a', '2027-02-01')];
    expect(pick(habit, { alreadyIn: 'b' })).toMatchObject({ id: 'b', reason: 'alreadyIn', sure: true });
    expect(pick(habit, { numbered: { profileIds: ['b'], number: 'G77' } })).toMatchObject({ id: 'b', reason: 'sameNumber', number: 'G77' });
    expect(pick(habit, { alreadyIn: 'c', numbered: { profileIds: ['b'], number: 'G77' } })).toBeNull();
    expect(pick(habit, { numbered: { profileIds: ['b', 'c'], number: 'G77' } })).toMatchObject({ id: 'a', reason: 'last' });
  });

  it('has no habit for a row with no vendor, and ignores later charges', () => {
    expect(pickProfile({ row: { ...row, vendorKey: '' }, charges: [charge('a', '2027-02-01')] })).toBeNull();
    expect(pick([charge('a', '2027-04-01')])).toBeNull();
  });

  it('takes the category the vendor’s last charges in that profile share', () => {
    const c = (categoryId: string | null, d: string) => charge('a', d, { categoryId });
    expect(usualCategory([c('x', '2027-01-01'), c('x', '2027-02-01')], 'a', 'acme')).toBe('x');
    expect(usualCategory([c('x', '2027-01-01'), c('y', '2027-02-01')], 'a', 'acme')).toBeNull();
    expect(usualCategory([c('x', '2027-01-01')], 'b', 'acme')).toBeNull();
  });
});
