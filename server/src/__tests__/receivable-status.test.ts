import { describe, expect, it } from 'vitest';
import type { ReceivableRecord } from '../repositories/ports.js';
import { receivableStatus } from '../serializers.js';

/** MUT-409: an Owed dated ahead with no money on it is PENDING, by the summaries' own rule (`countsOn`, MUT-392). */
describe('receivableStatus (MUT-409)', () => {
  const today = '2026-10-12';
  const owed = { origin: 'ADJUSTMENT', status: 'OPEN', postingDate: '2026-11-11', dueDate: '2026-12-15', grossMinor: 50_000n, paidMinor: 0n, creditedMinor: 0n, writtenOffMinor: 0n } as ReceivableRecord;

  it.each([
    ['a future Owed with nothing on it', {}, 'PENDING'],
    ['the day before its date', { postingDate: '2026-10-13' }, 'PENDING'],
    ['on its date', { postingDate: today }, 'DUE'],
    ['after its date, past due', { postingDate: '2026-09-01', dueDate: '2026-10-11' }, 'OVERDUE'],
    ['part paid before its date', { paidMinor: 100n }, 'PARTIALLY_PAID'],
    ['paid in full before its date', { paidMinor: 50_000n, status: 'SETTLED' }, 'PAID'],
    ['part credited before its date', { creditedMinor: 100n }, 'DUE'],
    ['written off before its date', { status: 'WRITTEN_OFF', writtenOffMinor: 50_000n }, 'PAID'],
    ['an installment dated ahead', { origin: 'INSTALLMENT' }, 'DUE'],
    ['a retainer charge dated ahead', { origin: 'RETAINER_CHARGE' }, 'DUE'],
    ['an issued document dated ahead', { origin: 'ISSUED_DOCUMENT' }, 'DUE'],
  ] as ReadonlyArray<[string, Partial<ReceivableRecord>, string]>)('%s → %s', (_name, over, expected) => {
    expect(receivableStatus({ ...owed, ...over } as ReceivableRecord, today)).toBe(expected);
  });
});
