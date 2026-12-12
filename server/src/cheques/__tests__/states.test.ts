import { describe, expect, it } from 'vitest';
import type { ChequeDirection, ChequeState } from '../../repositories/ports.js';
import { CHEQUE_ACTIONS, isEditable, isToClear, nextState, type ChequeAction } from '../states.js';
import { checkedChequeFields, isPostDated } from '../rules.js';

/** MUT-1443 (ADR-493): every (direction, state, action) answered, so a new state or action can't slip through untested. */
const STATES: ChequeState[] = ['IN_HAND', 'DEPOSITED', 'CLEARED', 'BOUNCED', 'ISSUED', 'RETURNED'];
const ALLOWED: Record<ChequeDirection, Partial<Record<ChequeState, Partial<Record<ChequeAction, ChequeState>>>>> = {
  RECEIVED: {
    IN_HAND: { deposit: 'DEPOSITED', clear: 'CLEARED', bounce: 'BOUNCED' },
    DEPOSITED: { 'undo-deposit': 'IN_HAND', clear: 'CLEARED', bounce: 'BOUNCED' },
    CLEARED: { 'undo-clear': 'DEPOSITED' },
    BOUNCED: { 'undo-bounce': 'DEPOSITED' },
  },
  ISSUED: {
    ISSUED: { clear: 'CLEARED', return: 'RETURNED' },
    CLEARED: { 'undo-clear': 'ISSUED' },
    RETURNED: { 'undo-return': 'ISSUED' },
  },
};

describe('MUT-1443: the cheque state table', () => {
  for (const direction of ['RECEIVED', 'ISSUED'] as const) {
    for (const state of STATES) {
      for (const action of CHEQUE_ACTIONS) {
        const expected = ALLOWED[direction][state]?.[action] ?? null;
        it(`${direction} ${state} ${action} → ${expected ?? 'refused'}`, () => {
          expect(nextState(direction, state, action, null)).toBe(expected);
        });
      }
    }
  }

  it('an undone clear goes back to the state it was cleared from', () => {
    expect(nextState('RECEIVED', 'CLEARED', 'undo-clear', 'IN_HAND')).toBe('IN_HAND');
    expect(nextState('RECEIVED', 'CLEARED', 'undo-clear', 'DEPOSITED')).toBe('DEPOSITED');
  });

  it('an undo goes back to the state before the bounce', () => {
    expect(nextState('RECEIVED', 'BOUNCED', 'undo-bounce', 'IN_HAND')).toBe('IN_HAND');
  });

  it('to clear and editable are derived from the state', () => {
    expect(STATES.filter((s) => isToClear('RECEIVED', s))).toEqual(['IN_HAND', 'DEPOSITED']);
    expect(STATES.filter((s) => isToClear('ISSUED', s))).toEqual(['ISSUED']);
    expect(STATES.filter(isEditable)).toEqual(['IN_HAND', 'DEPOSITED', 'ISSUED']);
  });
});

describe('MUT-1443: the cheque fields', () => {
  const base = { number: '00 12-3', bankCode: '12', branch: '600', account: '12-345-678', maturityOn: '2027-01-15', drawerName: '  Haddad  ', payeeName: '' };

  it('keeps digits only, trims names, empty is none', () => {
    expect(checkedChequeFields(base, '2026-12-08')).toEqual({ number: '00123', bankCode: '12', branch: '600', account: '12345678', maturityOn: '2027-01-15', bankName: null, drawerName: 'Haddad', payeeName: null });
  });

  it('MUT-1825: a bank name is trimmed, empty is none, over 60 characters is refused', () => {
    expect(checkedChequeFields({ ...base, bankName: '  Bank of Palestine ' }, '2026-12-08').bankName).toBe('Bank of Palestine');
    expect(checkedChequeFields({ ...base, bankName: '   ' }, '2026-12-08').bankName).toBeNull();
    expect(() => checkedChequeFields({ ...base, bankName: 'x'.repeat(61) }, '2026-12-08')).toThrow();
  });

  it('dates: up to six months before the payment and three years after it', () => {
    expect(() => checkedChequeFields({ ...base, maturityOn: '2026-06-01' }, '2026-12-08')).toThrow(/six months/);
    expect(checkedChequeFields({ ...base, maturityOn: '2026-07-01' }, '2026-12-08').maturityOn).toBe('2026-07-01');
    expect(() => checkedChequeFields({ ...base, maturityOn: '2029-12-31' }, '2026-12-08')).toThrow(/three years/);
    expect(() => checkedChequeFields({ ...base, maturityOn: '15/01/2027' }, '2026-12-08')).toThrow();
  });

  it('post-dated is after the payment’s day', () => {
    expect(isPostDated('2026-12-09', '2026-12-08')).toBe(true);
    expect(isPostDated('2026-12-08', '2026-12-08')).toBe(false);
  });
});
