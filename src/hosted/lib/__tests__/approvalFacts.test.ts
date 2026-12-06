import { describe, expect, it } from 'vitest';
import { approvalFacts } from '../approvalFacts';
import type { HostedExpenseFormValues } from '../../components/expenseForm/useHostedExpenseForm';

const NOW = Date.parse('2026-12-06T12:00:00Z');
const approved = { amount: '84.20', currency: 'ILS', vendor: 'Shufersal', categoryId: 'groceries' } as HostedExpenseFormValues;

/** MUT-1080: the approval's facts for the receipts-by-email dashboard; nothing identifying. */
describe('approvalFacts', () => {
  it('an emailed receipt: its source, the hours it waited and whether the person changed what was read', () => {
    const read = { amount: '84.20', vendor: 'Shufersal' };
    expect(approvalFacts({ source: 'email', createdAt: '2026-12-06T07:20:00Z' }, read, approved, NOW)).toEqual({ source: 'email', edited: false, hours_to_approval: 5 });
    expect(approvalFacts({ source: 'email', createdAt: '2026-12-06T07:20:00Z' }, { ...read, amount: '80.00' }, approved, NOW)).toEqual({ source: 'email', edited: true, hours_to_approval: 5 });
  });

  it('an upload carries its source and edited, and no hours', () => {
    expect(approvalFacts({ source: 'upload', createdAt: '2026-12-01T00:00:00Z' }, { vendor: 'Shufersal' }, approved, NOW)).toEqual({ source: 'upload', edited: false });
  });

  it('filling a field the receipt did not read is not an edit', () => {
    expect(approvalFacts({ source: 'upload', createdAt: '2026-12-06T11:00:00Z' }, { amount: '84.20' }, approved, NOW)).toMatchObject({ edited: false });
  });

  it('a clock behind the arrival reads 0 hours, never negative', () => {
    expect(approvalFacts({ source: 'email', createdAt: '2026-12-07T00:00:00Z' }, {}, approved, NOW)).toEqual({ source: 'email', edited: false, hours_to_approval: 0 });
  });
});
