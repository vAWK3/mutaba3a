import { describe, expect, it } from 'vitest';
import { fixOf, inSlot, linesOf, monthName, r20Target, ruleEvent, slotOf, type ReviewFinding } from '../reconcileFindings';

const f = (rule: ReviewFinding['rule'], id: string, actionArgs: ReviewFinding['actionArgs'] = {}): ReviewFinding => ({ id, rule, action: 'SET_FIELD', actionArgs });

describe('reconcileFindings', () => {
  it('puts each rule under the field it concerns', () => {
    expect(slotOf('R20')).toBe('paidWith');
    expect(slotOf('R18')).toBe('amount');
    expect(slotOf('R19')).toBe('amount');
    expect(slotOf('R13')).toBe('cheque');
    expect(slotOf('R21')).toBe('cheque');
    expect(slotOf('R7')).toBeNull();
    expect(ruleEvent('R20')).toBe('r20');
  });

  it('shows nothing without findings, and never a finding of another rule', () => {
    expect(linesOf(undefined)).toEqual({ shown: [], more: 0 });
    expect(linesOf([f('R7', 'a')])).toEqual({ shown: [], more: 0 });
  });

  it('caps at three lines and counts the rest', () => {
    const all = ['1', '2', '3', '4', '5'].map((id) => f('R19', id));
    const lines = linesOf(all);
    expect(lines.shown.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(lines.more).toBe(2);
  });

  it('drops what a fix or Ignore hid this visit and fills the cap again', () => {
    const all = ['1', '2', '3', '4'].map((id) => f('R19', id));
    expect(linesOf(all, new Set(['1'])).shown.map((x) => x.id)).toEqual(['2', '3', '4']);
    expect(linesOf(all, new Set(['1'])).more).toBe(0);
  });

  it('splits the shown lines by slot', () => {
    const shown = [f('R20', 'a'), f('R19', 'b'), f('R21', 'c')];
    expect(inSlot(shown, 'paidWith').map((x) => x.id)).toEqual(['a']);
    expect(inSlot(shown, 'amount').map((x) => x.id)).toEqual(['b']);
    expect(inSlot(shown, 'cheque').map((x) => x.id)).toEqual(['c']);
  });

  it('reads the account R20 would set, from either shape', () => {
    expect(r20Target({ field: 'paidWith', value: 'CARD', paymentAccountId: 'acc-1' })).toEqual({ accountId: 'acc-1', method: 'CARD' });
    expect(r20Target({ field: 'paymentAccountId', value: 'acc-2' })).toEqual({ accountId: 'acc-2', method: null });
  });

  it('fixes R20 here and opens everything else', () => {
    expect(fixOf(f('R20', 'a'))).toEqual({ type: 'apply' });
    expect(fixOf(f('R13', 'a'))).toEqual({ type: 'cheque' });
    expect(fixOf(f('R18', 'a', { readId: 'read-1' }))).toEqual({ type: 'statement', readId: 'read-1' });
    expect(fixOf(f('R19', 'a'))).toEqual({ type: 'statement', readId: null });
  });

  it('names the month alone, in Levantine Arabic', () => {
    expect(monthName('2026-11-14', 'en')).toBe('November');
    expect(monthName('2026-11-14', 'ar')).toContain('تشرين الثاني');
  });
});
