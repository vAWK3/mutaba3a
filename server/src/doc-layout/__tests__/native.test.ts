import { describe, expect, it } from 'vitest';
import { cmToPt, ptToCm } from '../geometry.js';
import { nativeLayoutOf, nativePageLayout } from '../native.js';

/** MUT-2298 (ADR-700 d2): each style's own layout, as data and as the page layout record GET /v1/business-brand shows. */

describe('cmToPt / ptToCm', () => {
  it('converts at 72 pt to 2.54 cm', () => {
    expect(cmToPt(2.54)).toBeCloseTo(72, 10);
    expect(ptToCm(cmToPt(1.7))).toBeCloseTo(1.7, 10);
  });
});

describe('nativePageLayout', () => {
  it('Professional: 40 pt sides, 34 top, 50 bottom in cm (rounded to 0.1), 9.5 pt, 1.3, Plex text under Serif headings', () => {
    expect(nativePageLayout('PROFESSIONAL')).toEqual({ pageSize: 'A4', marginTop: 1.2, marginBottom: 1.8, marginLeft: 1.4, marginRight: 1.4, bodyFont: 'Plex', headingFont: 'Serif', baseFontSize: 9.5, lineHeight: 1.3, headingScale: 'STANDARD' });
  });

  it('Modern is Plex throughout; Minimal has wider margins in Sans', () => {
    expect(nativePageLayout('MODERN')).toMatchObject({ marginLeft: 1.4, bodyFont: 'Plex', headingFont: 'Plex' });
    expect(nativePageLayout('MINIMAL')).toMatchObject({ marginTop: 1.6, marginBottom: 2, marginLeft: 2, marginRight: 2, bodyFont: 'Sans', headingFont: 'Sans' });
  });

  it('an unknown or missing style reads Professional', () => {
    expect(nativePageLayout(null)).toEqual(nativePageLayout('PROFESSIONAL'));
    expect(nativeLayoutOf('classic')).toBe(nativeLayoutOf('PROFESSIONAL'));
  });
});
