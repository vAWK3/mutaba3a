import { describe, expect, it } from 'vitest';
import { documentTypeSettings, isTypeOn, NO_SIGNALS, parseSwitches, withSwitches } from '../document-switches.js';

/** MUT-2143 (ADR-639, Basel's pick C with the Document types switch; ux-refined §0, S1–S5). */
describe('document-type settings', () => {
  const only = (s: ReturnType<typeof documentTypeSettings>) => s.find((x) => x.type === 'DELIVERY_NOTE');

  it('S1: a goods signal (a GOODS line, or a delivery note issued) offers the chip, inferred', () => {
    expect(only(documentTypeSettings({}, { ...NO_SIGNALS, documents: 40, goodsLines: true }))).toEqual({ type: 'DELIVERY_NOTE', enabled: true, source: 'INFERRED', offer: 'CHIP' });
    expect(only(documentTypeSettings({}, { ...NO_SIGNALS, documents: 1, deliveryNotes: true }))?.offer).toBe('CHIP');
  });

  it('S2: nothing either way: on, behind More types', () => {
    expect(only(documentTypeSettings({}, NO_SIGNALS))).toEqual({ type: 'DELIVERY_NOTE', enabled: true, source: 'INFERRED', offer: 'MORE' });
    expect(only(documentTypeSettings({}, { ...NO_SIGNALS, documents: 4 }))?.offer).toBe('MORE');
  });

  it('S3: proven services (5+ documents, no goods line): off and hidden', () => {
    expect(only(documentTypeSettings({}, { ...NO_SIGNALS, documents: 5 }))).toEqual({ type: 'DELIVERY_NOTE', enabled: false, source: 'INFERRED', offer: 'HIDDEN' });
  });

  it('S4/S5: the person\'s switch wins over any reading', () => {
    expect(only(documentTypeSettings({ DELIVERY_NOTE: true }, { ...NO_SIGNALS, documents: 50 }))).toEqual({ type: 'DELIVERY_NOTE', enabled: true, source: 'PERSON', offer: 'CHIP' });
    expect(only(documentTypeSettings({ DELIVERY_NOTE: false }, { ...NO_SIGNALS, goodsLines: true }))).toEqual({ type: 'DELIVERY_NOTE', enabled: false, source: 'PERSON', offer: 'HIDDEN' });
  });

  it('a type that is not switchable is always on', () => {
    const settings = documentTypeSettings({ DELIVERY_NOTE: false }, NO_SIGNALS);
    expect(isTypeOn('TAX_INVOICE', settings)).toBe(true);
    expect(isTypeOn('DELIVERY_NOTE', settings)).toBe(false);
  });

  it('reads the stored JSON defensively and applies changes (null: back to the reading)', () => {
    expect(parseSwitches(null)).toEqual({});
    expect(parseSwitches([true])).toEqual({});
    expect(parseSwitches({ DELIVERY_NOTE: 'yes', QUOTE: true })).toEqual({});
    expect(parseSwitches({ DELIVERY_NOTE: false })).toEqual({ DELIVERY_NOTE: false });
    expect(withSwitches({}, { DELIVERY_NOTE: true })).toEqual({ DELIVERY_NOTE: true });
    expect(withSwitches({ DELIVERY_NOTE: true }, { DELIVERY_NOTE: null })).toEqual({});
    expect(withSwitches({ DELIVERY_NOTE: true }, {})).toEqual({ DELIVERY_NOTE: true });
  });
});
