import { describe, expect, it } from 'vitest';
import { changedKeys, commitNumber, draftOf, familyOf, roundToStep, savedEventProps, showNumber, summaryOf, type PageLayoutBounds, type PageLayoutDraft } from '../pageLayout';

/** MUT-2107: the rules of the Page and font editor; the bounds are the server's, passed in. */
const BOUNDS: PageLayoutBounds = {
  marginTop: { min: 0.9, max: 5, step: 0.1 },
  marginBottom: { min: 1.8, max: 5, step: 0.1 },
  marginLeft: { min: 0.5, max: 5, step: 0.1 },
  marginRight: { min: 0.5, max: 5, step: 0.1 },
  baseFontSize: { min: 8, max: 16, step: 0.5 },
  lineHeight: { min: 1, max: 2, step: 0.1 },
};
const LAYOUT: PageLayoutDraft = { pageSize: 'A4', marginTop: 1.2, marginBottom: 1.8, marginLeft: 1.4, marginRight: 1.4, bodyFont: 'Plex', headingFont: 'Serif', baseFontSize: 9.5, lineHeight: 1.3, headingScale: 'STANDARD' };

describe('commitNumber', () => {
  it('holds a typed value to that side’s own bounds and says it was out of range', () => {
    expect(commitNumber(BOUNDS, 'marginTop', '0.5', 1.2)).toEqual({ value: 0.9, outOfRange: true });
    expect(commitNumber(BOUNDS, 'marginBottom', '1', 3)).toEqual({ value: 1.8, outOfRange: true });
    expect(commitNumber(BOUNDS, 'marginLeft', '0.5', 2)).toEqual({ value: 0.5, outOfRange: false });
    expect(commitNumber(BOUNDS, 'marginRight', '9', 2)).toEqual({ value: 5, outOfRange: true });
  });
  it('rounds to the server’s step and reads a comma as a decimal point', () => {
    expect(commitNumber(BOUNDS, 'marginTop', '2,34', 1.2)).toEqual({ value: 2.3, outOfRange: false });
    expect(commitNumber(BOUNDS, 'baseFontSize', '10.6', 9.5)).toEqual({ value: 10.5, outOfRange: false });
    expect(commitNumber(BOUNDS, 'lineHeight', '1.36', 1.3)).toEqual({ value: 1.4, outOfRange: false });
  });
  it('keeps the current value for text that is not a number', () => {
    expect(commitNumber(BOUNDS, 'lineHeight', '', 1.3)).toEqual({ value: 1.3, outOfRange: false });
    expect(commitNumber(BOUNDS, 'lineHeight', 'abc', 1.3)).toEqual({ value: 1.3, outOfRange: false });
  });
  it('follows whatever bounds the server sends', () => {
    expect(commitNumber({ ...BOUNDS, marginTop: { min: 1, max: 3, step: 0.5 } }, 'marginTop', '0.4', 2)).toEqual({ value: 1, outOfRange: true });
  });
});

describe('layout helpers', () => {
  it('reads a Malafat font name as its nearest family and an id as itself', () => {
    expect(familyOf('Plex')).toBe('Plex');
    expect(familyOf('Frank Ruhl Libre')).toBe('Serif');
    expect(familyOf('IBM Plex Sans Hebrew')).toBe('Plex');
    expect(familyOf('Noto Sans')).toBe('Sans');
    expect(draftOf({ ...LAYOUT, bodyFont: 'Noto Sans' }).bodyFont).toBe('Sans');
  });
  it('rounds without float noise and shows sizes without .0', () => {
    expect(roundToStep(0.30000000000000004, 0.1)).toBe(0.3);
    expect(showNumber(11)).toBe('11');
    expect(showNumber(10.5)).toBe('10.5');
  });
  it('writes the row’s summary', () => {
    expect(summaryOf({ ...LAYOUT, baseFontSize: 11 }, { pageSize: 'A4', family: 'IBM Plex', scale: 'Formal' })).toBe('A4 · IBM Plex 11 · Formal');
  });
  it('lists what changed, and the saved event carries closed values and booleans only', () => {
    const after = { ...LAYOUT, marginTop: 3, headingFont: 'Plex' as const, pageSize: 'LETTER' as const };
    expect(changedKeys(LAYOUT, after).sort()).toEqual(['headingFont', 'marginTop', 'pageSize']);
    expect(savedEventProps(LAYOUT, after, true)).toEqual({
      page_size: 'letter',
      heading_scale: 'standard',
      body_family: 'plex',
      heading_family: 'plex',
      page_size_changed: true,
      margins_changed: true,
      fonts_changed: true,
      base_size_changed: false,
      line_height_changed: false,
      heading_scale_changed: false,
      from_default: true,
    });
  });
});
