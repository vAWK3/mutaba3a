import { describe, expect, it } from 'vitest';
import { clockIn, linesFromPrefill, monthOf, quantitiesByUnit, quantitySummary, shownQuantity, unitKind } from '../deliveryNote';
import { documentTypeSettingsOf, offerOf, splitByOffer, typeOffered } from '../documentTypes';
import type { IssuingRules } from '../../api/client';

const rulesWith = (offer?: 'CHIP' | 'MORE' | 'HIDDEN') =>
  ({ rules: { documentTypeSettings: offer ? [{ type: 'DELIVERY_NOTE', enabled: offer !== 'HIDDEN', source: 'INFERRED', offer }] : undefined } }) as unknown as IssuingRules;

describe('MUT-2171: where a type is offered (the server says, the client renders)', () => {
  it('reads the offer from documentTypeSettings; a type the server does not list is a chip', () => {
    expect(offerOf(rulesWith('CHIP'), 'DELIVERY_NOTE')).toBe('CHIP');
    expect(offerOf(rulesWith('MORE'), 'DELIVERY_NOTE')).toBe('MORE');
    expect(offerOf(rulesWith('HIDDEN'), 'DELIVERY_NOTE')).toBe('HIDDEN');
    expect(offerOf(rulesWith(), 'DELIVERY_NOTE')).toBe('CHIP');
    expect(offerOf(rulesWith('MORE'), 'TAX_INVOICE')).toBe('CHIP');
    expect(documentTypeSettingsOf(rulesWith().rules)).toEqual([]);
  });

  it('splits the allowed types into chips and the ones behind More types; a hidden one is in neither', () => {
    const allowed = ['TAX_INVOICE', 'RECEIPT', 'DELIVERY_NOTE'] as const;
    expect(splitByOffer(allowed, rulesWith('CHIP'))).toEqual({ chips: ['TAX_INVOICE', 'RECEIPT', 'DELIVERY_NOTE'], more: [] });
    expect(splitByOffer(allowed, rulesWith('MORE'))).toEqual({ chips: ['TAX_INVOICE', 'RECEIPT'], more: ['DELIVERY_NOTE'] });
    expect(splitByOffer(allowed, rulesWith('HIDDEN'))).toEqual({ chips: ['TAX_INVOICE', 'RECEIPT'], more: [] });
    expect(typeOffered(rulesWith('HIDDEN'), 'DELIVERY_NOTE')).toBe(false);
    expect(typeOffered(rulesWith('MORE'), 'DELIVERY_NOTE')).toBe(true);
  });
});

describe('MUT-2171: delivery note quantities', () => {
  it('sums per unit as typed, exact, most used unit first, at most three, never mixed', () => {
    const lines = [
      { quantity: '12', unit: 'head' },
      { quantity: '0.1', unit: 'kg' },
      { quantity: '0.2', unit: 'kg' },
      { quantity: '486.4', unit: ' kg ' },
      { quantity: '3', unit: 'crate' },
      { quantity: '1', unit: 'box' },
    ];
    expect(quantitiesByUnit(lines).map((u) => [u.unit, u.quantity])).toEqual([['kg', '486.7'], ['head', '12'], ['crate', '3']]);
    expect(quantitySummary(lines)).toBe('486.7 kg · 12 head · 3 crate');
    expect(quantitySummary([{ quantity: '5', unit: null }])).toBe('5');
    expect(shownQuantity('486.500')).toBe('486.5');
    expect(shownQuantity('12')).toBe('12');
  });

  it('buckets the units for the event without the text', () => {
    expect(unitKind(['رأس', ' head '])).toBe('head');
    expect(unitKind(['kg', 'ק״ג'])).toBe('weight');
    expect(unitKind(['head', 'kg'])).toBe('mixed');
    expect(unitKind(['crate'])).toBe('other');
    expect(unitKind(['', '  '])).toBe('none');
  });

  it("counts this month's standing notes only, cancelled ones out", () => {
    const note = (documentDate: string, quantity: string, unit: string, status: 'ISSUED' | 'CANCELLED' = 'ISSUED') =>
      ({ docType: 'DELIVERY_NOTE', documentDate, deliveryNote: { status }, lines: [{ quantity, unit }] }) as never;
    const month = monthOf([note('2026-12-03', '10', 'head'), note('2026-12-09', '4', 'head'), note('2026-12-10', '99', 'head', 'CANCELLED'), note('2026-11-30', '7', 'head')], '2026-12');
    expect(month.count).toBe(2);
    expect(month.units).toEqual([{ unit: 'head', quantity: '14', lines: 2 }]);
  });

  it('starts a note from the last note: description, quantity, unit and price', () => {
    expect(linesFromPrefill({ fromDocumentId: 'x', pricesShown: true, lines: [{ description: 'Awassi', kind: 'GOODS', quantity: '12', unit: 'head', unitPrice: '800.00' }, { description: 'Feed', kind: 'GOODS', quantity: '3', unit: null, unitPrice: null }] })).toEqual([
      { description: 'Awassi', quantity: '12', unit: 'head', unitPrice: '800.00' },
      { description: 'Feed', quantity: '3', unit: '', unitPrice: '' },
    ]);
  });

  it('reads the clock in the profile zone, 24-hour', () => {
    expect(clockIn('Asia/Jerusalem', new Date('2026-12-16T03:40:00Z'))).toBe('05:40');
    expect(clockIn('Asia/Jerusalem', new Date('2026-12-16T21:05:00Z'))).toBe('23:05');
  });
});
