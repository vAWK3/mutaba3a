import { describe, expect, it } from 'vitest';
import type { ExpenseCreditInRange } from '../repositories/ports.js';
import { withSpendCredits } from '../summaries/spend-credits.js';

/** MUT-2539: the Expenses page's "spent" follows the supplier and category filters; a supplier's credit comes off only its own. */
describe('withSpendCredits by supplier and category (MUT-2539)', () => {
  const credit = (vendorId: string, categoryId: string) => ({ currency: 'ILS', amountMinor: 100n, appliedOn: '2026-11-02', categoryId, customerId: null, projectId: null, vendorId }) as ExpenseCreditInRange;
  const credits = [credit('v1', 'c1'), credit('v2', 'c1'), credit('v1', 'c2')];

  it('keeps the credits the filters keep, all of them without one', () => {
    expect(withSpendCredits([], credits)).toHaveLength(3);
    expect(withSpendCredits([], credits, { vendorId: 'v1' })).toHaveLength(2);
    expect(withSpendCredits([], credits, { vendorId: 'v1', categoryId: 'c1' })).toHaveLength(1);
  });
});
