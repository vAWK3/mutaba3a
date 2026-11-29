import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { inspectPdf, pageText } from '../../../issuing/pdf/__tests__/pdf-inspection.js';
import { pageChunks, ROWS_PER_PAGE } from '../layout.js';
import { STATEMENT_LABELS } from '../labels.js';
import { renderStatementPdf } from '../render.js';
import { input, longLines, page } from './fixtures.js';

// Arabic vowel marks are drawn as their own runs, so they are left out of the comparison.
const norm = (s: string) => s.replace(/[\s\u064B-\u065F]+/g, '').normalize('NFC');

describe('pageChunks', () => {
  it('keeps a short statement on one page', () => {
    expect(pageChunks([1, 2, 3], { first: 14, rest: 26 })).toEqual([[1, 2, 3]]);
  });

  it('puts fewer rows on the first page, then fixed pages', () => {
    const chunks = pageChunks(Array.from({ length: 50 }, (_, i) => i), { first: 14, rest: 26 });
    expect(chunks.map((c) => c.length)).toEqual([14, 26, 10]);
  });
});

describe.each(['ar', 'he', 'en'] as const)('%s', (language) => {
  it.each(['CLIENT', 'ACCOUNTANT'] as const)('%s: no missing glyphs, the words and figures extract, the right direction (AC3)', async (layout) => {
    const bytes = await renderStatementPdf(input({ language, layout, qrUrl: layout === 'ACCOUNTANT' ? 'https://portal.example.test/s/abc' : null }));
    const pdf = await inspectPdf(bytes);
    expect(pdf.notdefGlyphs).toEqual([]);
    const l = STATEMENT_LABELS[language];
    const text = norm(pdf.pages.map(pageText).join(''));
    // pdfjs hands back a right-to-left line in drawn (visual) order, so a phrase is checked word by word.
    const words = [...l.title.split(/\s+/), ...l.notTaxShort.split(/\s+/), '4,500.00', '9,400.00', '4,900.00'].filter((w) => /[\p{L}\d]/u.test(w));
    for (const word of words) expect(text).toContain(norm(word));
    if (language !== 'en') {
      // Right to left: the date column (first in logical order) sits right of the balance column.
      const items = pdf.pages[0]!;
      const x = (w: string) => items.find((i) => norm(i.str).includes(norm(w)))!.x;
      const cols = layout === 'CLIENT' ? l.clientColumns : l.accountantColumns;
      expect(x(cols[0])).toBeGreaterThan(x(cols[cols.length - 1]!));
    }
  });
});

describe('layout', () => {
  it('the client layout is A4 portrait; the accountant layout is A4 landscape', async () => {
    const portrait = await PDFDocument.load(await renderStatementPdf(input({ layout: 'CLIENT' })));
    const landscape = await PDFDocument.load(await renderStatementPdf(input({ layout: 'ACCOUNTANT' })));
    const p = portrait.getPage(0).getSize();
    const s = landscape.getPage(0).getSize();
    expect(p.height).toBeGreaterThan(p.width);
    expect(s.width).toBeGreaterThan(s.height);
  });

  it('a long statement paginates with page x of y and repeats the table header on every page (AC4)', async () => {
    const lines = longLines(60);
    const bytes = await renderStatementPdf(input({ page: page(lines) }));
    const pdf = await inspectPdf(bytes);
    const expected = pageChunks(lines, ROWS_PER_PAGE.CLIENT).length;
    expect(pdf.pageCount).toBeGreaterThanOrEqual(expected);
    pdf.pages.forEach((items, i) => {
      const text = norm(pageText(items));
      expect(text).toContain(norm(`Page ${i + 1} of ${pdf.pageCount}`));
      expect(text).toContain(norm('Balance'));
    });
    expect(norm(pageText(pdf.pages[1]!))).toContain(norm('Carried forward from the previous page'));
    expect(norm(pageText(pdf.pages[0]!))).toContain(norm('Carried to the next page'));
  });

  it('shows the QR caption only when a live link exists (Basel, 2026-11-29)', async () => {
    const withLink = await inspectPdf(await renderStatementPdf(input({ layout: 'ACCOUNTANT', qrUrl: 'https://portal.example.test/s/abc' })));
    const without = await inspectPdf(await renderStatementPdf(input({ layout: 'ACCOUNTANT', qrUrl: null })));
    expect(norm(pageText(withLink.pages[0]!))).toContain(norm('Scan to open the live statement'));
    expect(norm(pageText(without.pages[0]!))).not.toContain(norm('Scan to open the live statement'));
    expect(norm(pageText(without.pages[0]!))).toContain(norm('Checked by / stamp'));
  });

  it('prints the note on the client layout, never on the accountant layout', async () => {
    const note = 'Please let us know within 14 days of any remark.';
    const client = await inspectPdf(await renderStatementPdf(input({ note })));
    const accountant = await inspectPdf(await renderStatementPdf(input({ note, layout: 'ACCOUNTANT' })));
    expect(norm(client.pages.map(pageText).join(''))).toContain(norm(note));
    expect(norm(accountant.pages.map(pageText).join(''))).not.toContain(norm(note));
  });

  it('prints in the ink and greys only', async () => {
    const pdf = await inspectPdf(await renderStatementPdf(input({ issuer: { ...input().issuer!, ink: 'BLUE' } })));
    const allowed = new Set(['#1b3a8c', '#ffffff', '#4a4a4a', '#5f5f64', '#c9c9c9', '#f3f3f3', '#000000']);
    expect(pdf.colours.filter((c) => !allowed.has(c.toLowerCase()))).toEqual([]);
  });
});
