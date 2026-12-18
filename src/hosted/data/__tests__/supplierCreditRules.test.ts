import { describe, expect, it } from 'vitest';
import { ApiError, type SupplierCreditSuggestion } from '../../api/client';
import { ageBucket, applyAmountError, applyCap, createCreditBody, creditMatchOf, creditReadOf, creditRefusal, missingOf, namesBill, openBillsOf, overridesOf, preselectedKey, suggestionKey, visibleSuggestions } from '../supplierCreditRules';
import { bill } from '../../pages/__tests__/billFixtures';

/** MUT-1809: the pure rules behind applying a supplier credit note. */

const sug = (id: string, matchedBy: SupplierCreditSuggestion['matchedBy'], kind: 'bill' | 'expense' = 'bill'): SupplierCreditSuggestion => ({
  target: { kind, id },
  matchedBy,
  left: '936.00',
  vendor: 'Bezeq',
  reference: kind === 'bill' ? '4471' : null,
  date: '2026-11-01',
  amount: '1170.00',
  title: null,
});

describe('suggestions', () => {
  it('lists the best three', () => {
    const list = [sug('a', 'vendor_amount'), sug('b', 'vendor_amount'), sug('c', 'vendor_amount'), sug('d', 'vendor_amount')];
    expect(visibleSuggestions(list).map((s) => s.target.id)).toEqual(['a', 'b', 'c']);
  });

  it('chooses for the person only on a referenced-number match', () => {
    expect(preselectedKey([sug('a', 'vendor_amount'), sug('b', 'vendor_amount')])).toBeNull();
    expect(preselectedKey([sug('a', 'vendor_amount'), sug('b', 'reference')])).toBe(suggestionKey(sug('b', 'reference')));
    expect(preselectedKey([])).toBeNull();
  });

  it('names how a target was found for the events, never which', () => {
    expect(creditMatchOf(sug('a', 'reference'))).toBe('reference');
    expect(creditMatchOf(sug('a', 'vendor_amount'))).toBe('supplier_amount');
    expect(creditMatchOf(sug('a', 'filed'))).toBe('picked');
    expect(creditMatchOf(null)).toBe('picked');
  });
});

describe('the amount', () => {
  it('is capped at the smaller of what the credit and the target have left', () => {
    expect(applyCap('234.00', '936.00', 'ILS')).toBe('234.00');
    expect(applyCap('500.00', '300.00', 'ILS')).toBe('300.00');
    expect(applyCap('500', '300.5', 'USD')).toBe('300.50');
  });

  it('can only go down: above the cap, zero and unreadable are refused', () => {
    expect(applyAmountError('234.00', '234.00', 'ILS')).toBeNull();
    expect(applyAmountError('100', '234.00', 'ILS')).toBeNull();
    expect(applyAmountError('234.01', '234.00', 'ILS')).toBe('over');
    expect(applyAmountError('0', '234.00', 'ILS')).toBe('zero');
    expect(applyAmountError('', '234.00', 'ILS')).toBe('required');
    expect(applyAmountError('abc', '234.00', 'ILS')).toBe('invalid');
  });
});

describe('what a credit needs from the read', () => {
  const read = { vendor: ' Bezeq ', vendorId: null, currency: 'ILS' as const, amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471' };

  it('is the whole read, or nothing', () => {
    expect(creditReadOf(read)).toEqual({ vendor: 'Bezeq', currency: 'ILS', amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471' });
    expect(creditReadOf({ ...read, vendor: null })).toBeNull();
    expect(creditReadOf({ ...read, vendor: '  ' })).toBeNull();
    expect(creditReadOf({ ...read, currency: null })).toBeNull();
    expect(creditReadOf({ ...read, amount: null })).toBeNull();
    expect(creditReadOf({ ...read, amount: '0.00' })).toBeNull();
    expect(creditReadOf({ ...read, issueDate: null })).toBeNull();
    expect(creditReadOf(undefined)).toBeNull();
  });

  it('reads a printed negative total as its positive value (ADR-004)', () => {
    expect(creditReadOf({ ...read, amount: '-234.00' })?.amount).toBe('234.00');
  });

  it('builds the write: kept open has no apply; a bill goes as billId, an expense as expenseId', () => {
    const r = creditReadOf(read)!;
    expect(createCreditBody('rcpt', r, null)).toEqual({ receiptId: 'rcpt', vendor: 'Bezeq', currency: 'ILS', amount: '234.00', issueDate: '2026-12-01', reference: 'CN-1043', referencedNumber: '4471' });
    expect(createCreditBody('rcpt', r, { target: { kind: 'bill', id: 'b1' }, amount: '100.00' }).apply).toEqual({ billId: 'b1', amount: '100.00' });
    expect(createCreditBody('rcpt', r, { target: { kind: 'expense', id: 'e1' }, amount: '100.00' }).apply).toEqual({ expenseId: 'e1', amount: '100.00' });
    expect(createCreditBody('rcpt', { ...r, reference: null, referencedNumber: null }, null)).not.toHaveProperty('reference');
  });
});

describe('the referenced number', () => {
  it('matches on digits only, and never on nothing', () => {
    expect(namesBill('INV-4471', '4471')).toBe(true);
    expect(namesBill('4471', 'INV 4472')).toBe(false);
    expect(namesBill(null, '4471')).toBe(false);
    expect(namesBill('', '')).toBe(false);
  });
});

describe('refusals', () => {
  const refused = (reason: string, details: Record<string, unknown> = {}) => new ApiError(409, 'CONFLICT', 'refused', { reason, ...details }, null);

  it('maps the server reasons to copy and to the event reason', () => {
    expect(creditRefusal(refused('AMOUNT_OVER_LEFT', { left: '120.00' }))).toMatchObject({ reason: 'over_outstanding', left: '120.00', reread: true });
    expect(creditRefusal(refused('CURRENCY_MISMATCH')).reason).toBe('currency');
    expect(creditRefusal(refused('ALREADY_APPLIED')).reason).toBe('already_applied');
    expect(creditRefusal(refused('TARGET_NOT_LIVE')).reason).toBe('bill_gone');
    expect(creditRefusal(refused('VENDOR_MISMATCH')).reason).toBe('vendor');
    expect(creditRefusal(refused('PERIOD_CLOSED')).reason).toBe('closed_month');
    expect(creditRefusal(refused('VERSION_MISMATCH'))).toMatchObject({ reason: 'already_applied', reread: true });
  });

  it('is no refusal for a network failure', () => {
    expect(creditRefusal(new Error('offline'))).toMatchObject({ reason: null, key: 'hosted.bills.errors.unreachable' });
  });
});

describe('ageBucket', () => {
  const now = new Date('2026-12-12T12:00:00Z');
  it('buckets by days', () => {
    expect(ageBucket('2026-12-12T08:00:00Z', now)).toBe('today');
    expect(ageBucket('2026-12-10T08:00:00Z', now)).toBe('this_week');
    expect(ageBucket('2026-12-01T00:00:00Z', now)).toBe('this_month');
    expect(ageBucket('2026-10-01T00:00:00Z', now)).toBe('older');
  });
});

/** MUT-1826: what the drawer asks first, and the supplier's other bills. */
describe('asking for what the read lacks', () => {
  const whole = { vendor: 'Bezeq', vendorId: null, currency: 'ILS' as const, amount: '234.00', issueDate: '2026-12-01', reference: null, referencedNumber: null };

  it('names the missing parts, in the order the drawer asks them', () => {
    expect(missingOf(whole)).toEqual([]);
    expect(missingOf({ ...whole, vendor: ' ', currency: null, amount: null, issueDate: null })).toEqual(['vendor', 'amount', 'currency', 'issueDate']);
    expect(missingOf({ ...whole, amount: '0.00' })).toEqual(['amount']);
    expect(missingOf({ ...whole, currency: null })).toEqual(['currency']);
  });

  it('turns the answers into overrides only once every asked part is usable', () => {
    const read = { ...whole, vendor: null, currency: null };
    const asked = missingOf(read);
    expect(asked).toEqual(['vendor', 'currency']);
    expect(overridesOf(asked, { vendor: 'Bezeq' }, read)).toBeNull();
    expect(overridesOf(asked, { vendor: ' Bezeq ', currency: 'USD' }, read)).toEqual({ vendor: 'Bezeq', currency: 'USD' });
    expect(overridesOf([], {}, read)).toBeNull();
    const amount = { ...whole, amount: null, currency: null };
    expect(overridesOf(missingOf(amount), { amount: '12,5', currency: 'ILS' }, amount)).toBeNull();
    expect(overridesOf(missingOf(amount), { amount: '12.5', currency: 'ILS' }, amount)).toEqual({ currency: 'ILS', amount: '12.50' });
    const day = { ...whole, issueDate: null };
    expect(overridesOf(['issueDate'], { issueDate: '2026-13' }, day)).toBeNull();
    expect(overridesOf(['issueDate'], { issueDate: '2026-12-02' }, day)).toEqual({ issueDate: '2026-12-02' });
  });
});

describe('the supplier’s other open bills', () => {
  const mine = bill({ id: 'b1', vendorId: 'v1', vendor: 'Bezeq' });
  it('keeps this supplier’s open bills in the credit’s currency that are not already suggested', () => {
    const all = [mine, bill({ id: 'b2', vendorId: 'v1', vendor: 'Bezeq' }), bill({ id: 'b3', vendorId: 'v2', vendor: 'Partner' }), bill({ id: 'b4', vendorId: 'v1', vendor: 'Bezeq', currency: 'USD' }), bill({ id: 'b5', vendorId: 'v1', vendor: 'Bezeq', status: 'SETTLED', outstanding: '0.00' })];
    expect(openBillsOf(all, { vendorId: 'v1', vendor: 'Bezeq' }, 'ILS', ['b2']).map((b) => b.id)).toEqual(['b1']);
  });

  it('matches by name when the supplier was just typed (no vendor id yet)', () => {
    expect(openBillsOf([mine, bill({ id: 'b3', vendorId: 'v2', vendor: 'Partner' })], { vendorId: null, vendor: ' bezeq ' }, 'ILS', []).map((b) => b.id)).toEqual(['b1']);
  });
});

describe('creditSubjectOf (MUT-2200)', () => {
  it('reads an expense: what is left is its amount less the credits on it, and it names no number', async () => {
    const { creditSubjectOf } = await import('../supplierCreditRules');
    const expense = { id: 'e1', vendorId: 'v1', vendor: 'Acme', currency: 'ILS', amount: '100.00', credits: [{ id: 'l1', creditId: 'c1', reference: null, issueDate: '2026-12-01', amount: '30.00', receiptId: null }] } as never;
    expect(creditSubjectOf({ kind: 'expense', expense })).toMatchObject({ kind: 'expense', id: 'e1', vendorId: 'v1', total: '100.00', left: '70.00', reference: null });
  });
  it('reads a bill by its outstanding and reference', async () => {
    const { creditSubjectOf } = await import('../supplierCreditRules');
    const bill = { id: 'b1', vendorId: 'v1', vendor: 'Acme', currency: 'ILS', amount: '100.00', outstanding: '40.00', reference: 'INV-7' } as never;
    expect(creditSubjectOf({ kind: 'bill', bill })).toMatchObject({ kind: 'bill', left: '40.00', reference: 'INV-7' });
  });
});
