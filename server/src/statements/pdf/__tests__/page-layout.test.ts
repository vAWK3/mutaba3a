import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { cmToPt } from '../../../doc-layout/geometry.js';
import { inspectPdf, pageText } from '../../../issuing/pdf/__tests__/pdf-inspection.js';
import type { BrandPageLayout } from '../../../repositories/ports.js';
import { layoutStatement, pageChunks, ROWS_PER_PAGE, rowsPerPage, statementPage } from '../layout.js';
import { STATEMENT_LABELS } from '../labels.js';
import { statementViewModel } from '../model.js';
import { renderStatementPdf } from '../render.js';
import { input, longLines, page } from './fixtures.js';

/**
 * MUT-2299 (epic MUT-2105, ADR-700): statements print the profile's page layout. A null layout is today's definition,
 * number for number; a layout sets the page, margins, base size, line height and families, and the rows per page follow
 * the content height.
 */
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const norm = (s: string) => s.replace(/[\sً-ٟ]+/g, '').normalize('NFC');
const definition = (over: Parameters<typeof input>[0] = {}, layout: BrandPageLayout | null = null) => layoutStatement(statementViewModel(input(over)), layout) as Json;
const LETTER: BrandPageLayout = { pageSize: 'LETTER', marginTop: 3, marginBottom: 2, marginLeft: 2, marginRight: 2.5, bodyFont: 'Serif', headingFont: 'Sans', baseFontSize: 12, lineHeight: 1.5, headingScale: 'FORMAL' };
const BOUNDS: BrandPageLayout = { pageSize: 'A4', marginTop: 5, marginBottom: 5, marginLeft: 5, marginRight: 5, bodyFont: 'Plex', headingFont: 'Plex', baseFontSize: 16, lineHeight: 2, headingScale: 'FORMAL' };

const tables = (def: Json): Json[] => (def.content as Json[]).filter((n) => n.table);
const textOf = (cell: Json): string => (Array.isArray(cell.text) ? cell.text.map((r: Json) => r.text).join('') : String(cell.text ?? ''));
const sizes = (node: unknown, out: number[] = []): number[] => {
  if (Array.isArray(node)) node.forEach((n) => sizes(n, out));
  else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === 'fontSize' && typeof value === 'number') out.push(value);
      else sizes(value, out);
    }
  }
  return out;
};
const ruleLengths = (def: Json): number[] => (def.content as Json[]).filter((n) => n.canvas).map((n) => n.canvas[0].x2);

describe('native (no layout) is today\'s statement', () => {
  it('client: A4 portrait, margins [48,60,48,56], 10 pt, line height 1.2, today\'s sizes, widths and rows per page', () => {
    const def = definition({ page: page(longLines(60)) });
    expect(def.pageSize).toBe('A4');
    expect(def.pageOrientation).toBe('portrait');
    expect(def.pageMargins).toEqual([48, 60, 48, 56]);
    expect(def.defaultStyle).toMatchObject({ fontSize: 10, lineHeight: 1.2, font: 'PlexLatin' });
    expect(ruleLengths(def)).toEqual([499]);
    expect(new Set(sizes(def.content))).toEqual(new Set([22, 9, 20, 8, 12]));
    expect(tables(def).map((t) => t.table.body.length - 3)).toEqual([...pageChunks(longLines(60), ROWS_PER_PAGE.CLIENT).map((c) => c.length)]);
    expect(tables(def).map((t) => t.table.body.length - 3)).toEqual([14, 26, 20]);
    expect(tables(def)[0]!.table.widths).toEqual([54, '*', 100, 58, 58, 64]);
  });

  it('accountant: A4 landscape, margins [40,56,40,48], 8.5 pt rows, today\'s widths and rows per page', () => {
    const def = definition({ layout: 'ACCOUNTANT', qrUrl: 'https://portal.example.test/s/abc', page: page(longLines(60)) });
    expect(def.pageSize).toBe('A4');
    expect(def.pageOrientation).toBe('landscape');
    expect(def.pageMargins).toEqual([40, 56, 40, 48]);
    expect(def.defaultStyle).toMatchObject({ fontSize: 10, lineHeight: 1.2 });
    expect(ruleLengths(def)).toEqual([762]);
    expect(new Set(sizes(def.content))).toEqual(new Set([13, 9, 16, 8.5, 8]));
    expect(tables(def).map((t) => t.table.body.length - 3)).toEqual([12, 18, 18, 12]);
    expect(tables(def)[0]!.table.widths).toEqual([50, 44, '*', 76, 50, 50, 62, 62, 66]);
    expect(JSON.stringify(def.content)).toContain('"x2":220');
  });

  it('rowsPerPage while native is the ROWS_PER_PAGE constants', () => {
    expect(rowsPerPage(statementPage(null, 'CLIENT'), 'CLIENT')).toEqual({ first: 14, rest: 26 });
    expect(rowsPerPage(statementPage(null, 'ACCOUNTANT'), 'ACCOUNTANT')).toEqual({ first: 12, rest: 18 });
  });
});

describe('a layout sets the page', () => {
  it('Letter, custom margins, base size and line height on the client statement', () => {
    const def = definition({}, LETTER);
    expect(def.pageSize).toBe('LETTER');
    expect(def.pageOrientation).toBe('portrait');
    expect(def.pageMargins[0]).toBeCloseTo(cmToPt(2), 5);
    expect(def.pageMargins[1]).toBeCloseTo(cmToPt(3), 5);
    expect(def.pageMargins[2]).toBeCloseTo(cmToPt(2.5), 5);
    expect(def.pageMargins[3]).toBeCloseTo(cmToPt(2), 5);
    expect(def.defaultStyle).toMatchObject({ fontSize: 12, lineHeight: 1.5 });
    // 20 pt title: 20 × 1.2 (base) × 1.2 (FORMAL)
    expect(sizes(def.content)).toContain(28.75);
    expect(sizes(def.content)).toContain(10.75);
    expect(ruleLengths(def)).toEqual([Math.round(612 - cmToPt(4.5))]);
  });

  it('Letter and custom margins on the accountant statement: landscape, width and height swapped', () => {
    const L = statementPage(LETTER, 'ACCOUNTANT');
    expect([L.width, L.height]).toEqual([792, 612]);
    expect(L.contentHeight).toBeCloseTo(612 - cmToPt(3) - cmToPt(2), 5);
    const def = definition({ layout: 'ACCOUNTANT' }, LETTER);
    expect(def.pageSize).toBe('LETTER');
    expect(def.pageOrientation).toBe('landscape');
    expect(def.defaultStyle).toMatchObject({ fontSize: 12, lineHeight: 1.5 });
    expect(ruleLengths(def)).toEqual([Math.round(792 - cmToPt(4.5))]);
  });

  it('margins are never below what the running header and footer need', () => {
    const tight = { ...LETTER, marginTop: 0.5, marginBottom: 0.5 };
    const L = statementPage(tight, 'CLIENT');
    expect(L.margins[1]).toBeGreaterThanOrEqual(48);
    expect(L.margins[3]).toBeGreaterThanOrEqual(32);
  });

  it('families: the body and heading chains of the layout; Arabic is Thmanyah in every family', () => {
    expect(definition({ language: 'en' }, LETTER).defaultStyle.font).toBe('FrankRuhl');
    expect(definition({ language: 'he' }, LETTER).defaultStyle.font).toBe('FrankRuhl');
    for (const family of ['Sans', 'Serif', 'Plex']) {
      const def = definition({ language: 'ar' }, { ...LETTER, bodyFont: family, headingFont: family });
      expect(def.defaultStyle.font).toMatch(/^Thmanyah/);
    }
  });

  it('rows per page come from the content height, at least 1, and a bigger base gives fewer', () => {
    const small = rowsPerPage(statementPage({ ...LETTER, baseFontSize: 8, lineHeight: 1 }, 'CLIENT'), 'CLIENT');
    const big = rowsPerPage(statementPage(BOUNDS, 'CLIENT'), 'CLIENT');
    expect(small.rest).toBeGreaterThan(big.rest);
    for (const kind of ['CLIENT', 'ACCOUNTANT'] as const) for (const layout of [LETTER, BOUNDS, { ...BOUNDS, pageSize: 'LETTER' as const }]) {
      const rows = rowsPerPage(statementPage(layout, kind), kind);
      expect(rows.first).toBeGreaterThanOrEqual(1);
      expect(rows.rest).toBeGreaterThanOrEqual(1);
      expect(rows.first).toBeLessThanOrEqual(rows.rest);
    }
  });
});

describe('pagination at the bounds (5 cm margins, 16 pt, line height 2.0)', () => {
  it.each(['CLIENT', 'ACCOUNTANT'] as const)('%s: every row once, rows per page within the computed numbers', (layout) => {
    const lines = longLines(60);
    const def = definition({ layout, page: page(lines) }, BOUNDS);
    const perPage = rowsPerPage(statementPage(BOUNDS, layout), layout);
    const bodies = tables(def).map((t) => t.table.body.slice(2, -1) as Json[][]);
    bodies.forEach((rows, i) => expect(rows.length).toBeLessThanOrEqual(i === 0 ? perPage.first : perPage.rest));
    const cells = bodies.flat().flatMap((row) => row.map(textOf));
    // The even lines are charges titled "Monthly work i"; each appears in exactly one cell.
    for (let i = 0; i < 60; i += 2) expect(cells.filter((c) => c === `Monthly work ${i}`)).toHaveLength(1);
    expect(bodies.flat().length).toBe(60);
  });

  it.each(['CLIENT', 'ACCOUNTANT'] as const)('%s: renders with no missing glyphs, page x of y on every page, the header repeated', async (layout) => {
    const bytes = await renderStatementPdf(input({ layout, page: page(longLines(40)), qrUrl: layout === 'ACCOUNTANT' ? 'https://portal.example.test/s/abc' : null }), BOUNDS);
    const pdf = await inspectPdf(bytes);
    expect(pdf.notdefGlyphs).toEqual([]);
    const l = STATEMENT_LABELS.en;
    expect(pdf.pageCount).toBeGreaterThan(1);
    const pagesWithRows = pdf.pages.filter((items) => norm(pageText(items)).includes(norm('Monthly work'))).length;
    expect(pagesWithRows).toBeGreaterThan(1);
    pdf.pages.forEach((items, i) => {
      const text = norm(pageText(items));
      expect(text).toContain(norm(`Page ${i + 1} of ${pdf.pageCount}`));
      // Every page that carries rows repeats the table header (a last page may hold only the closing box).
      if (text.includes(norm('Monthly work'))) expect(text).toContain(norm(layout === 'CLIENT' ? l.clientColumns[5] : l.accountantColumns[8]));
    });
    const size = (await PDFDocument.load(bytes)).getPage(0).getSize();
    expect(layout === 'CLIENT' ? size.height > size.width : size.width > size.height).toBe(true);
  }, 30_000);
});

describe.each(['ar', 'he', 'en'] as const)('%s with a layout', (language) => {
  it.each([['Sans'], ['Serif'], ['Plex']] as const)('%s: no missing glyphs, the words and figures extract', async (family) => {
    for (const layout of ['CLIENT', 'ACCOUNTANT'] as const) {
      const bytes = await renderStatementPdf(input({ language, layout, qrUrl: layout === 'ACCOUNTANT' ? 'https://portal.example.test/s/abc' : null }), { ...LETTER, bodyFont: family, headingFont: family });
      const pdf = await inspectPdf(bytes);
      expect(pdf.notdefGlyphs).toEqual([]);
      const l = STATEMENT_LABELS[language];
      const text = norm(pdf.pages.map(pageText).join(''));
      const words = [...l.title.split(/\s+/), ...l.notTaxShort.split(/\s+/), '4,500.00', '9,400.00', '4,900.00'].filter((w) => /[\p{L}\d]/u.test(w));
      for (const word of words) expect(text).toContain(norm(word));
      const size = (await PDFDocument.load(bytes)).getPage(0).getSize();
      expect(Math.round(layout === 'CLIENT' ? size.width : size.height)).toBe(612);
    }
  }, 30_000);
});
