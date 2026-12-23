import { describe, expect, it } from 'vitest';
import { BrandPageLayoutInputSchema, familyOf, PAGE_LAYOUT_BOUNDS, roundToStep } from '../page-layout.js';

/** MUT-2298 (ADR-700 d3, d4): the page layout's bounds, steps and font families. */

const LAYOUT = { pageSize: 'LETTER', marginTop: 3, marginBottom: 2, marginLeft: 1.5, marginRight: 1.5, bodyFont: 'Serif', headingFont: 'Plex', baseFontSize: 10.5, lineHeight: 1.4, headingScale: 'FORMAL' } as const;

describe('roundToStep', () => {
  it('rounds to the step without float noise', () => {
    expect(roundToStep(0.1 + 0.2, 0.1)).toBe(0.3);
    expect(roundToStep(2.46, 0.1)).toBe(2.5);
    expect(roundToStep(10.7, 0.5)).toBe(10.5);
    expect(roundToStep(10.76, 0.5)).toBe(11);
    expect(roundToStep(1.449, 0.1)).toBe(1.4);
  });
});

describe('familyOf', () => {
  it('keeps a family id, maps Malafat’s names through the aliases, and reads anything else as Sans', () => {
    expect(familyOf('Serif')).toBe('Serif');
    expect(familyOf('Plex')).toBe('Plex');
    expect(familyOf('Noto Sans')).toBe('Sans');
    expect(familyOf('Assistant')).toBe('Sans');
    expect(familyOf('Noto Serif')).toBe('Serif');
    expect(familyOf('Frank Ruhl Libre')).toBe('Serif');
    expect(familyOf('david')).toBe('Serif');
    expect(familyOf('IBM Plex Sans')).toBe('Plex');
    expect(familyOf('Comic Sans')).toBe('Sans');
    expect(familyOf('')).toBe('Sans');
    expect(familyOf(null)).toBe('Sans');
  });
});

describe('BrandPageLayoutInputSchema', () => {
  it('takes a whole layout and rounds each number to its step', () => {
    const parsed = BrandPageLayoutInputSchema.parse({ ...LAYOUT, marginTop: 3.04, baseFontSize: 10.6, lineHeight: 1.36 });
    expect(parsed).toEqual({ ...LAYOUT, marginTop: 3, baseFontSize: 10.5, lineHeight: 1.4 });
  });

  it('takes the bounds themselves', () => {
    const { marginTop, marginBottom, baseFontSize, lineHeight } = PAGE_LAYOUT_BOUNDS;
    expect(BrandPageLayoutInputSchema.safeParse({ ...LAYOUT, marginTop: marginTop.min, marginBottom: marginBottom.max, baseFontSize: baseFontSize.max, lineHeight: lineHeight.min }).success).toBe(true);
  });

  it.each([
    ['marginTop', 0.8],
    ['marginBottom', 1.7],
    ['marginRight', 0.4],
    ['marginLeft', 5.1],
    ['baseFontSize', 7.5],
    ['baseFontSize', 16.5],
    ['lineHeight', 0.9],
    ['lineHeight', 2.1],
    ['bodyFont', 'Noto Sans'],
    ['headingScale', 'HUGE'],
    ['pageSize', 'A5'],
  ])('refuses %s = %s, naming the field', (field, value) => {
    const result = BrandPageLayoutInputSchema.safeParse({ ...LAYOUT, [field]: value });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([field]);
  });

  it('refuses a layout with a key missing or an extra key', () => {
    const partial = Object.fromEntries(Object.entries(LAYOUT).filter(([key]) => key !== 'lineHeight'));
    expect(BrandPageLayoutInputSchema.safeParse(partial).success).toBe(false);
    expect(BrandPageLayoutInputSchema.safeParse({ ...LAYOUT, paper: 'A4' }).success).toBe(false);
  });
});
