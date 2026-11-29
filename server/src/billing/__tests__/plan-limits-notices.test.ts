import { describe, expect, it } from 'vitest';
import { noticesOf, type PlanLimitRow } from '../plan-limits.js';

/** MUT-950: the person's unseen announced changes, so a notice and a congratulations show once. */
const NOW = new Date('2026-11-29T12:00:00Z');
const NEXT_MONTH = new Date('2026-11-30T22:00:00Z');
const SEEN = new Date('2026-11-10T00:00:00Z');
const ANNOUNCED = new Date('2026-11-20T00:00:00Z');

let seq = 0;
function announced(over: Partial<PlanLimitRow> & Pick<PlanLimitRow, 'plan' | 'field' | 'value' | 'previousValue'>): PlanLimitRow {
  seq += 1;
  return { id: `n${seq}`, effectiveFrom: ANNOUNCED, createdAt: ANNOUNCED, createdBy: 'operator:x', batchId: 'b', cancelledAt: null, ...over };
}

describe('noticesOf', () => {
  it('lists changes to the person’s own plan announced after the cursor, as an increase or a decrease', () => {
    const rows = [
      announced({ plan: 'solo', field: 'scansPerMonth', value: 90, previousValue: 100, effectiveFrom: NEXT_MONTH }),
      announced({ plan: 'solo', field: 'documentsPerMonth', value: 80, previousValue: 50 }),
      announced({ plan: 'business', field: 'documentsPerMonth', value: 300, previousValue: 250 }),
    ];
    expect(noticesOf(rows, 'solo', SEEN, NOW)).toEqual([
      { field: 'documentsPerMonth', from: 50, to: 80, direction: 'increase', effectiveFrom: ANNOUNCED, announcedAt: ANNOUNCED },
      { field: 'scansPerMonth', from: 100, to: 90, direction: 'decrease', effectiveFrom: NEXT_MONTH, announcedAt: ANNOUNCED },
    ]);
  });

  it('shows a change once: nothing at or before the cursor, nothing cancelled, nothing for a person with no plan', () => {
    const rows = [
      announced({ plan: 'solo', field: 'documentsPerMonth', value: 80, previousValue: 50, createdAt: SEEN }),
      announced({ plan: 'solo', field: 'scansPerMonth', value: 90, previousValue: 100, cancelledAt: NOW }),
    ];
    expect(noticesOf(rows, 'solo', SEEN, NOW)).toEqual([]);
    expect(noticesOf([announced({ plan: 'solo', field: 'businesses', value: 2, previousValue: 1 })], null, SEEN, NOW)).toEqual([]);
  });

  it('skips a row that does not change the value', () => {
    expect(noticesOf([announced({ plan: 'solo', field: 'businesses', value: 1, previousValue: 1 })], 'solo', SEEN, NOW)).toEqual([]);
  });
});
