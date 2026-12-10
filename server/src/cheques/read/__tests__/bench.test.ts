import { describe, expect, it } from 'vitest';
import { score } from '../../../scripts/cheque-bench.js';

const line = (text: string, y: number) => ({ text, conf: 0.95, box: [0, y, 400, y + 20] as [number, number, number, number] });

describe('cheque bench scorer', () => {
  it('scores each field and holds the release bar', () => {
    const good = { id: 'a', result: { lines: [line('15/01/2027', 20), line('₪ 900.00', 50), line('⑈00001234⑈ 12 ⑆ 345 ⑆ 123456789⑈', 300)] }, expected: { number: '00001234', bankCode: '12', amount: '900.00', date: '2027-01-15' } };
    const bad = { id: 'b', result: { lines: [] }, expected: { number: '00005678', amount: '10.00' } };
    const table = Object.fromEntries(score([good, bad]).map((r) => [r.name, r]));
    expect(table.number).toMatchObject({ total: 2, right: 1, pass: false });
    expect(table.bankCode).toMatchObject({ total: 1, right: 1, pass: true });
    expect(table.payeeName).toMatchObject({ total: 0, rate: null, pass: true });
  });
});
