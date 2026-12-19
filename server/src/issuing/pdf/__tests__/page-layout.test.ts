import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { FONT_FAMILIES } from '../../../business-brand/page-layout.js';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { buildViewModel, INKS, snapshotPageLayout } from '../model.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { DOCUMENT_STYLES, layoutDocument } from '../styles.js';
import { CORPUS, fixture, norm } from './gate-fixture.js';
import { inspectPdf, pageText } from './pdf-inspection.js';

/**
 * MUT-2106 (epic MUT-2105, ADR-700): look V2 through the page layout. Without a layout (never customised, flag off, a
 * document issued before) the document definition is exactly today's; with one, the page, margins, sizes and fonts
 * follow it, every word still extracts, and the closing group stays on the last page at the bounds.
 */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const LANGS = ['he', 'ar', 'en'] as const;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082', 'hex');
const IMAGES = { logo: PNG, signatureImage: PNG, stampImage: PNG };
const SIGNED_LOOK = { logoId: 'l', signatureId: 's', stampId: 't', signerName: 'Noor Khoury', signLine: true };
const LAYOUT = { pageSize: 'LETTER', marginTop: 3, marginBottom: 2.5, marginLeft: 2, marginRight: 2, bodyFont: 'Serif', headingFont: 'Serif', baseFontSize: 11, lineHeight: 1.5, headingScale: 'FORMAL' };
const BOUNDS = { pageSize: 'LETTER', marginTop: 5, marginBottom: 5, marginLeft: 5, marginRight: 5, bodyFont: 'Sans', headingFont: 'Sans', baseFontSize: 16, lineHeight: 2, headingScale: 'FORMAL' };
const ON = { lookV2: true, pageLayout: true };

const withIssuer = (doc: IssuedDocumentRecord, issuer: Record<string, unknown>): IssuedDocumentRecord => ({ ...doc, issuer: { ...doc.issuer, ...issuer } as IssuedDocumentRecord['issuer'] });
const render = (doc: IssuedDocumentRecord, look = ON) => renderIssuedDocumentPdf(doc, { mark: 'ORIGINAL', originalNumber: null, logo: null, ...IMAGES }, look);
/** The document definition without its functions (header, footer, background, table layouts). */
const definition = (doc: IssuedDocumentRecord, style: (typeof DOCUMENT_STYLES)[number], look: { lookV2: boolean; pageLayout?: boolean }) =>
  JSON.stringify(layoutDocument(buildViewModel(doc, INKS.BLACK, { mark: 'ORIGINAL', originalNumber: null, logo: PNG, signatureImage: PNG, stampImage: PNG }), style, look));
const footerOf = (doc: IssuedDocumentRecord, style: (typeof DOCUMENT_STYLES)[number], look: { lookV2: boolean; pageLayout?: boolean }) => {
  const node = layoutDocument(buildViewModel(doc, INKS.BLACK, { mark: 'ORIGINAL', originalNumber: null, logo: null }), style, look) as { footer: (p: number, of: number) => unknown; header: (p: number) => unknown };
  return JSON.stringify([node.footer(2, 3), node.header(2)]);
};

describe('without a layout, every style prints exactly as before (AC3)', () => {
  it.each(DOCUMENT_STYLES.flatMap((style) => LANGS.map((lang) => [style, lang] as const)))('%s %s: the flag on with no snapshot, and a snapshot with the flag off, are today’s definition', (style, lang) => {
    const doc = withIssuer(fixture(lang, style, 'BLACK'), SIGNED_LOOK);
    const today = definition(doc, style, { lookV2: true });
    expect(definition(doc, style, ON)).toBe(today);
    expect(definition(withIssuer(doc, { pageLayout: LAYOUT }), style, { lookV2: true })).toBe(today);
    expect(footerOf(doc, style, ON)).toBe(footerOf(doc, style, { lookV2: true }));
  });

  it('today’s page: A4, the style’s margins, 9.5 pt, line height 1.3', () => {
    const node = JSON.parse(definition(fixture('he', 'MINIMAL', 'BLACK'), 'MINIMAL', ON));
    expect(node).toMatchObject({ pageSize: 'A4', pageMargins: [56, 44, 56, 56], defaultStyle: { fontSize: 9.5, lineHeight: 1.3 } });
  });
});

describe('with a layout', () => {
  it('the page size, physical margins, base size and line height follow it; sizes scale, headings by the factor', () => {
    const doc = withIssuer(fixture('he', 'PROFESSIONAL', 'BLACK'), { pageLayout: { ...LAYOUT, marginLeft: 1, marginRight: 4 } });
    const node = JSON.parse(definition(doc, 'PROFESSIONAL', ON));
    expect(node.pageSize).toBe('LETTER');
    expect(node.pageMargins.map((m: number) => Math.round(m * 100) / 100)).toEqual([28.35, 85.04, 113.39, 70.87]);
    expect(node.defaultStyle).toMatchObject({ fontSize: 11, lineHeight: 1.5, font: 'FrankRuhl' });
  });

  it('a damaged snapshot prints the style’s own layout', () => {
    expect(snapshotPageLayout({ ...LAYOUT, marginTop: 'x' })).toBeNull();
    expect(snapshotPageLayout({ ...LAYOUT, pageSize: 'A5' })).toBeNull();
    expect(snapshotPageLayout(null)).toBeNull();
    expect(snapshotPageLayout({ ...LAYOUT, bodyFamily: 'Serif' })).toEqual(LAYOUT);
  });

  it('a margin below the furniture is raised to it: the footer band keeps its room', () => {
    const doc = withIssuer(fixture('he', 'PROFESSIONAL', 'BLACK'), { pageLayout: { ...LAYOUT, marginTop: 0.5, marginBottom: 0.5 } });
    const [, top, , bottom] = JSON.parse(definition(doc, 'PROFESSIONAL', ON)).pageMargins;
    expect(top).toBe(20);
    expect(bottom).toBe(50);
  });
});

describe('every family in every language passes the gate (AC1, AC8)', () => {
  it.each(FONT_FAMILIES.flatMap((family) => LANGS.map((lang) => [family, lang] as const)))('%s, %s: no missing glyphs, every word extractable, Letter size', async (family, lang) => {
    const doc = withIssuer(fixture(lang, 'PROFESSIONAL', 'BLACK'), { ...SIGNED_LOOK, pageLayout: { ...LAYOUT, bodyFont: family, headingFont: family } });
    const bytes = await render(doc);
    const pdf = await inspectPdf(bytes);
    expect(pdf.notdefGlyphs).toEqual([]);
    const text = norm(pdf.pages.map(pageText).join(''));
    expect(CORPUS[lang].words.filter((w) => !text.includes(norm(w)))).toEqual([]);
    expect((await PDFDocument.load(bytes)).getPage(0).getSize()).toEqual({ width: 612, height: 792 });
  }, 30_000);
});

describe('at the bounds (AC6)', () => {
  it.each(DOCUMENT_STYLES)('%s: a 30-line invoice at 5 cm margins, 16 pt and 2.0 keeps the totals and the signature together on its last page', async (style) => {
    const base = withIssuer(fixture('he', style, 'BLACK'), { ...SIGNED_LOOK, pageLayout: BOUNDS });
    const doc = { ...base, lines: Array.from({ length: 30 }, (_, i) => ({ ...base.lines[i % 2]!, index: i + 1 })) };
    const pdf = await inspectPdf(await render(doc));
    expect(pdf.notdefGlyphs).toEqual([]);
    expect(pdf.pageCount).toBeGreaterThan(1);
    const pages = pdf.pages.map((p) => norm(pageText(p)));
    const last = pages.at(-1)!;
    for (const word of ['29,146.00', 'נחתם', 'חתימה']) expect(last).toContain(norm(word));
    expect(pages.slice(0, -1).some((p) => p.includes(norm('נחתם')))).toBe(false);
  }, 60_000);
});

describe('no bare sizes or A4 widths in look V2 (AC2)', () => {
  it.each(['look.ts', 'styles.ts'])('%s: every font size goes through sz/hz or a named constant, and no 595', (file) => {
    const source = readFileSync(path.join(HERE, '..', file), 'utf8');
    expect(source.match(/fontSize:\s*\d/g) ?? []).toEqual([]);
    expect(source.match(/\b595\b|\b842\b|'A4'/g) ?? []).toEqual([]);
  });
});
