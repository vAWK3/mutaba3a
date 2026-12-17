import { describe, expect, it } from 'vitest';
import type { BooksCheckFinding } from '../../api/client';
import { KIND_OF_RULE, rowOf, ruleEvent } from '../booksCheckRules';

/** MUT-1796: R17 (VAT at risk) as the report draws it. */
const finding = { id: 'f1', rule: 'R17', confidence: 'SUGGESTED', status: 'OPEN', action: 'OPEN_NEEDS_RECEIPT', actionArgs: { periodKey: '2026-11', from: '2026-11-01', to: '2026-12-31' }, receiptIds: [], expenseIds: ['a', 'b', 'c'], candidates: [] } as unknown as BooksCheckFinding;

describe('R17 in the Books check report', () => {
  it('sits with the expenses that have no receipt and opens Needs receipt on the period', () => {
    expect(KIND_OF_RULE.R17).toBe('noreceipt');
    const row = rowOf(finding, { receipts: {}, expenses: {} });
    expect(row.action).toEqual({ type: 'needsReceipt', labelKey: 'act.R17', from: '2026-11-01', to: '2026-12-31' });
    expect(row.exact).toBe(false);
  });
  it('is a rule of the analytics contract', () => {
    expect(ruleEvent('R17')).toBe('r17');
  });
});
