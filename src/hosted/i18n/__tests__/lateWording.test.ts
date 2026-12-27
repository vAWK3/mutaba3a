import { describe, expect, it } from 'vitest';
import en from '../en.json';

/** MUT-2581: the English word for an unpaid document past its due date is Late. Keys and API values keep `overdue`. */
function values(node: unknown, key: string): [string, string][] {
  if (typeof node === 'string') return [[key, node]];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => values(v, key ? `${key}.${k}` : k));
}

describe('English says Late', () => {
  it('has no "overdue" in any value', () => {
    expect(values(en, '').filter(([, value]) => /overdue/i.test(value))).toEqual([]);
  });
});
