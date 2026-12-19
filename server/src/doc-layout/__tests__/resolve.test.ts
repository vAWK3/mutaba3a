import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_LAYOUT } from '../../business-brand/defaults.js';
import { chainsFor, FAMILY_CHAINS } from '../fonts.js';
import { cmToPt, PAGE_SIZES } from '../geometry.js';
import { NATIVE_LAYOUTS } from '../native.js';
import { resolveLayout, scaled } from '../resolve.js';

/** MUT-2106 (ADR-700 d2, d3): the layout core: native passthrough, Letter geometry, scale, heading factors, families. */

const NATIVE = NATIVE_LAYOUTS.PROFESSIONAL;
const LAYOUT = { ...DEFAULT_PAGE_LAYOUT, pageSize: 'LETTER' as const, marginTop: 5, marginBottom: 1, marginLeft: 2, marginRight: 3, bodyFont: 'Serif', headingFont: 'Noto Sans', baseFontSize: 14.25, lineHeight: 1.8, headingScale: 'FORMAL' as const };

describe('resolveLayout', () => {
  it('no layout: the style’s own margins on A4, k 1, its line height, STANDARD, its own fonts', () => {
    expect(resolveLayout({ layout: null, native: NATIVE })).toEqual({ native: true, pageSize: 'A4', width: 595.28, height: 841.89, margins: [40, 34, 40, 50], contentWidth: 595.28 - 80, contentHeight: 841.89 - 84, base: 9.5, k: 1, lineHeight: 1.3, heading: 1, families: null });
  });

  it('a layout: Letter in pt, physical margins from cm, k over the style’s base, the heading factor, families through the aliases', () => {
    const r = resolveLayout({ layout: LAYOUT, native: NATIVE });
    expect(r).toMatchObject({ native: false, pageSize: 'LETTER', width: 612, height: 792, base: 14.25, k: 1.5, lineHeight: 1.8, heading: 1.2, families: { body: 'Serif', heading: 'Sans' } });
    expect(r.margins[0]).toBeCloseTo(cmToPt(2), 6);
    expect(r.margins[1]).toBeCloseTo(141.73, 2);
    expect(r.margins[2]).toBeCloseTo(cmToPt(3), 6);
    expect(r.contentWidth).toBeCloseTo(612 - cmToPt(5), 6);
    expect(r.contentHeight).toBeCloseTo(792 - cmToPt(6), 6);
  });

  it('raises a margin below the style’s furniture to it', () => {
    const r = resolveLayout({ layout: LAYOUT, native: NATIVE, floor: { top: 200, bottom: 50 } });
    expect(r.margins[1]).toBe(200);
    expect(r.margins[3]).toBe(50);
  });

  it('COMPACT and STANDARD heading factors', () => {
    expect(resolveLayout({ layout: { ...LAYOUT, headingScale: 'COMPACT' }, native: NATIVE }).heading).toBe(0.85);
    expect(resolveLayout({ layout: { ...LAYOUT, headingScale: 'STANDARD' }, native: NATIVE }).heading).toBe(1);
  });
});

describe('scaled', () => {
  it('leaves a size alone at 1 and rounds to a quarter point otherwise', () => {
    expect(scaled(9.5, 1)).toBe(9.5);
    expect(scaled(7, 1.5)).toBe(10.5);
    expect(scaled(8.5, 1.1)).toBe(9.25);
  });
});

describe('page sizes and families', () => {
  it('A4 and Letter in pt', () => {
    expect(PAGE_SIZES).toEqual({ A4: [595.28, 841.89], LETTER: [612, 792] });
  });

  it('Arabic is always Thmanyah first; every family has a Hebrew and a Latin face before Thmanyah', () => {
    for (const family of Object.values(FAMILY_CHAINS)) {
      expect(family.ar[0]).toMatch(/^Thmanyah/);
      expect(family.he[0]).not.toMatch(/^Thmanyah/);
      expect(family.en[0]).not.toMatch(/^Thmanyah/);
    }
    expect(chainsFor({ body: 'Plex', heading: 'Serif' }, 'he')).toEqual({ body: ['PlexHebrew', 'ThmanyahSans'], head: ['FrankRuhl', 'ThmanyahSerif'] });
  });
});

describe('the layout core stays pure', () => {
  it('imports nothing from routes, stores or issuing (types from repositories/ports only)', () => {
    const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
      const imports = [...readFileSync(path.join(dir, file), 'utf8').matchAll(/^import\s+(type\s+)?[^'"]*from\s+'([^']+)'/gm)].map((m) => ({ typeOnly: Boolean(m[1]), from: m[2]! }));
      for (const { typeOnly, from } of imports) {
        expect(from, `${file}: ${from}`).not.toMatch(/\/(routes|issuing|statements|auth)\//);
        if (/\/repositories\//.test(from)) expect(typeOnly && from.endsWith('/ports.js'), `${file}: ${from}`).toBe(true);
        if (from.endsWith('/pdf/fonts.js')) expect(typeOnly, `${file}: ${from}`).toBe(true);
      }
    }
  });
});
