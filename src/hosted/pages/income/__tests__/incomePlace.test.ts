import { describe, expect, it } from 'vitest';
import type { DueItem, IssuedDocument } from '../../../api/client';
import { parseIncomePage } from '../../../data/filters';
import { dueKept } from '../../views/dueFilter';
import { incomeFiltersOf, incomeQueryOf, incomeSearchOf } from '../incomePlace';
import { startFromNote } from '../startFromNote';

/** MUT-2539: every old Income address says which state and filters it became; the page's own address says the same back. */
const C = 'c1111111-1111-4111-8111-111111111111';
const read = (raw: Record<string, unknown>) => {
  const filters = incomeFiltersOf(parseIncomePage(raw));
  return Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== undefined));
};

describe('incomeFiltersOf', () => {
  it.each<[string, Record<string, unknown>, Record<string, unknown>]>([
    ['a bare address', {}, { state: 'all' }],
    ['Home, Customers overdue', { view: 'owed', late: true }, { state: 'to-collect', late: true }],
    ['a project’s See owed', { view: 'owed', projectId: C }, { state: 'to-collect', projectId: C }],
    ['Books check, written off', { writtenOff: true }, { state: 'written-off' }],
    ['Home’s Income figure', { view: 'received', receivedFrom: '2026-12-01', receivedTo: '2026-12-31' }, { state: 'collected', from: '2026-12-01', to: '2026-12-31' }],
    ['To issue', { view: 'to-issue' }, { state: 'to-issue' }],
    ['Reversed, with only what the payments list narrows by', { view: 'documents', state: 'reversed', projectId: C, q: 'x', currency: 'USD', external: true }, { state: 'reversed', projectId: C }],
    ['the issued list, overdue', { view: 'documents', state: 'overdue' }, { state: 'to-collect', late: true }],
    ['the issued list, not sent', { view: 'documents', notSent: true }, { state: 'all', notSent: true }],
  ])('%s', (_name, raw, want) => {
    expect(read(raw)).toEqual(want);
  });

  it('reads its own address back', () => {
    const filters = { state: 'to-collect' as const, q: 'layla', customerId: C, docType: 'TAX_INVOICE' as const, from: '2026-12-01', late: true as const };
    expect(read(incomeSearchOf(filters) as Record<string, unknown>)).toEqual(filters);
  });

  it('asks the server for late, external and not sent', () => {
    expect(incomeQueryOf({ state: 'to-collect', late: true })).toEqual({ state: 'overdue' });
    expect(incomeQueryOf({ state: 'all', external: true })).toEqual({ source: 'external' });
    expect(incomeQueryOf({ state: 'written-off', notSent: true })).toEqual({ state: 'written-off', notSent: 'true' });
  });
});

describe('startFromNote', () => {
  const note = { id: 'n1', customerId: C, currency: 'ILS', pricesIncludeVat: false, lines: [{ description: 'Flour', kind: 'GOODS', quantity: '3', unitPrice: '0.00', unit: 'bag' }, { description: 'Oil', kind: 'GOODS', quantity: '1', unitPrice: '40.00', unit: null }] } as unknown as IssuedDocument;
  it('carries the note, its customer and lines; a line without a price stays empty', () => {
    const start = startFromNote(note, 'TAX_INVOICE');
    expect(start).toMatchObject({ customerId: C, docType: 'TAX_INVOICE', fromDeliveryNote: 'n1', pricesIncludeVat: false });
    expect(start.lines).toEqual([
      { description: 'Flour (bag)', kind: 'GOODS', quantity: '3', unitPrice: '', discount: '' },
      { description: 'Oil', kind: 'GOODS', quantity: '1', unitPrice: '40.00', discount: '' },
    ]);
  });
});

describe('dueKept', () => {
  const item = { customerId: C, date: '2026-12-10', amount: '1200.00', entry: { number: 'CHG-7' } } as unknown as DueItem;
  it.each([
    [{}, true], [{ q: 'LAY' }, true], [{ q: 'chg-7' }, true], [{ q: '1200' }, true], [{ q: 'nobody' }, false],
    [{ customerId: 'other' }, false], [{ from: '2026-12-11' }, false], [{ to: '2026-12-10' }, true],
  ])('%o', (filter, kept) => {
    expect(dueKept(item, 'Layla', filter)).toBe(kept);
  });
});
