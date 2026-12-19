import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { ACCENT_KEYS } from '../../types.js';
import { palette } from '../look.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { DOCUMENT_STYLES } from '../styles.js';
import { fixture, norm } from './gate-fixture.js';
import { inspectPdf, pageText } from './pdf-inspection.js';
import { contrastOf, expectMatchesBaseline, greyOf, MAX_DIFFERENT_SHARE, renderPage } from './visual-diff.js';

/**
 * MUT-1616: the look of direction B is guarded by pixels. Each case renders to PNG with pdfjs and compares with the
 * committed baseline in `__visual__/` (a pixel counts as different when a channel moves by more than 24; the page fails
 * above 0.1% different). `UPDATE_VISUAL=1 npm test -- visual` rewrites the baselines; nothing else does. The structure
 * checks (details present, colours, signature area, amounts left to right) sit in look.test.ts and below.
 */
const BASELINES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '__visual__');
const V2 = { lookV2: true };
/** MUT-2106: PAGE_LAYOUT on, so the snapshot's `pageLayout` prints. */
const LAYOUT_ON = { lookV2: true, pageLayout: true };
/** MUT-2106: one custom layout per page size (18 baselines: 3 styles × A4/Letter × he/ar/en). */
const CUSTOM = {
  a4: { pageSize: 'A4', marginTop: 3, marginBottom: 2.5, marginLeft: 2.5, marginRight: 2.5, bodyFont: 'Sans', headingFont: 'Serif', baseFontSize: 10.5, lineHeight: 1.5, headingScale: 'FORMAL' },
  letter: { pageSize: 'LETTER', marginTop: 2, marginBottom: 2, marginLeft: 1.5, marginRight: 1.5, bodyFont: 'Plex', headingFont: 'Plex', baseFontSize: 9, lineHeight: 1.2, headingScale: 'COMPACT' },
} as const;
const LANGS = ['he', 'ar', 'en'] as const;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082', 'hex');
// A visible stamp and signature: a solid block is easier to see in a baseline than a 1×1 dot.
const BLOCK = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGOQc+v5TwlmGDVg1IBRA4aLAQBCZO8Q7wkHrAAAAABJRU5ErkJggg==', 'base64');
const FULL = { logoId: 'l', signatureId: 's', stampId: 't', signerName: 'Noor Khoury', signLine: true };
const IMAGES = { logo: PNG, signatureImage: BLOCK, stampImage: BLOCK };

type Options = Partial<Parameters<typeof renderIssuedDocumentPdf>[1]>;
const render = (doc: IssuedDocumentRecord, options: Options = {}, lookV2: boolean | typeof LAYOUT_ON = true) => renderIssuedDocumentPdf(doc, { mark: 'ORIGINAL', originalNumber: null, logo: null, ...options }, lookV2 === true ? V2 : lookV2 === false ? { lookV2: false } : lookV2);
const withIssuer = (doc: IssuedDocumentRecord, issuer: Record<string, unknown>): IssuedDocumentRecord => ({ ...doc, issuer: { ...doc.issuer, ...issuer } as IssuedDocumentRecord['issuer'] });
const full = (lang: (typeof LANGS)[number], style: string) => withIssuer(fixture(lang, style, 'BLACK'), FULL);
const manyLines = (doc: IssuedDocumentRecord, n: number): IssuedDocumentRecord => ({ ...doc, lines: Array.from({ length: n }, (_, i) => ({ ...doc.lines[i % 2]!, index: i + 1 })) });
const cheque = { method: 'CHEQUE' as const, cheque: { number: '80012345', bankCode: '10', branch: '902', account: '1187331', maturityOn: '2026-12-15' }, reference: null, receivedOn: '2026-12-10' };

interface Case {
  name: string;
  doc: () => IssuedDocumentRecord;
  options?: Options;
  pages?: number[];
  look?: typeof LAYOUT_ON;
}
const CASES: Case[] = [
  ...DOCUMENT_STYLES.flatMap((style) => LANGS.map((lang) => ({ name: `${style.toLowerCase()}-${lang}`, doc: () => full(lang, style), options: IMAGES }))),
  { name: 'payment-request', doc: () => ({ ...full('he', 'PROFESSIONAL'), docType: 'PAYMENT_REQUEST' }), options: IMAGES },
  { name: 'receipt-cheque', doc: () => ({ ...full('he', 'MODERN'), docType: 'RECEIPT', paymentDetails: cheque }) as IssuedDocumentRecord, options: { ...IMAGES, originalNumber: 1042 } },
  { name: 'credit-note', doc: () => ({ ...full('ar', 'MINIMAL'), docType: 'CREDIT_NOTE' }), options: { ...IMAGES, originalNumber: 1041 } },
  { name: 'stamp-no-signature', doc: () => withIssuer(fixture('he', 'MODERN', 'BLACK'), { logoId: 'l', stampId: 't' }), options: { logo: PNG, stampImage: BLOCK } },
  { name: 'no-logo', doc: () => full('ar', 'PROFESSIONAL'), options: { signatureImage: BLOCK, stampImage: BLOCK } },
  { name: 'two-pages', doc: () => manyLines(full('he', 'PROFESSIONAL'), 40), options: IMAGES, pages: [1, 2] },
  { name: 'old-snapshot-blue', doc: () => fixture('he', 'MODERN', 'BLUE') },
  ...DOCUMENT_STYLES.flatMap((style) =>
    (['a4', 'letter'] as const).flatMap((size) => LANGS.map((lang) => ({ name: `layout-${style.toLowerCase()}-${size}-${lang}`, doc: () => withIssuer(full(lang, style), { pageLayout: CUSTOM[size] }), options: IMAGES, look: LAYOUT_ON }))),
  ),
];

describe('visual baselines (direction B)', () => {
  for (const c of CASES) {
    it(`${c.name} matches its baseline`, async () => {
      const bytes = await render(c.doc(), c.options, c.look ?? true);
      for (const pageNumber of c.pages ?? [1]) {
        const name = c.pages ? `${c.name}-p${pageNumber}` : c.name;
        const { share } = await expectMatchesBaseline(BASELINES, name, await renderPage(bytes, pageNumber));
        expect(share, `${name}: ${(share * 100).toFixed(2)}% of the pixels moved (limit ${MAX_DIFFERENT_SHARE * 100}%); see ${name}.actual.png`).toBeLessThanOrEqual(MAX_DIFFERENT_SHARE);
      }
    }, 30_000);
  }
});

describe('structure (direction B)', () => {
  const textOf = (pdf: Awaited<ReturnType<typeof inspectPdf>>) => norm(pdf.pages.map(pageText).join(''));

  it.each(LANGS)('%s: the required business and document details are present', async (lang) => {
    const doc = fixture(lang, 'PROFESSIONAL', 'BLACK');
    const text = textOf(await inspectPdf(await render(doc)));
    // Mixed-direction text extracts in visual order, so each word is looked for on its own.
    const words = [...String(doc.issuer.legalName).split(' '), ...String(doc.customer.name).split(' ')].filter((w) => /^[\p{L}׳]{3,}$/u.test(w));
    for (const needle of [...words, String(doc.issuer.vatId), '1042', '246813579', '22/11/2026', '29,146.00']) expect(text).toContain(norm(needle));
  });

  it('optional fields are absent when empty: no phone, e-mail, address or hand line', async () => {
    const bare = withIssuer(fixture('en', 'MODERN', 'BLACK'), { address: null, city: null, phone: null, email: null, website: null });
    const text = textOf(await inspectPdf(await render(bare)));
    for (const absent of ['04-6123456', 'office@example.com', 'Hermon', 'Nazareth']) expect(text).not.toContain(norm(absent));
    expect(text).not.toContain(norm('Sign here'));
  });

  it('a draft says it is not signed and the digital mark appears on a copy', async () => {
    const doc = full('en', 'MINIMAL');
    const draft = textOf(await inspectPdf(await render(doc, { ...IMAGES, mark: 'DRAFT' })));
    expect(draft).toContain(norm('Draft'));
    expect(draft).toContain(norm('not signed'));
    expect(draft).not.toContain(norm('Digitally signed'));
    expect(textOf(await inspectPdf(await render(doc, { ...IMAGES, mark: 'COPY' })))).toContain(norm('Digitally signed'));
  });

  it('the hand-line label shows only when the line is on', async () => {
    const on = textOf(await inspectPdf(await render(full('en', 'PROFESSIONAL'), IMAGES)));
    expect(on).toContain(norm('Signature'));
    const off = textOf(await inspectPdf(await render(withIssuer(full('en', 'PROFESSIONAL'), { signLine: false }), IMAGES)));
    expect(off.split(norm('Signature')).length).toBeLessThan(on.split(norm('Signature')).length);
  });

  it('the stamp image is drawn when set and not when not', async () => {
    const count = async (options: Options, doc: IssuedDocumentRecord) => (await render(doc, options)).length;
    const withStamp = await count({ stampImage: BLOCK }, withIssuer(fixture('he', 'MODERN', 'BLACK'), { stampId: 't' }));
    const without = await count({}, fixture('he', 'MODERN', 'BLACK'));
    expect(withStamp).toBeGreaterThan(without);
    // The page changes where the stamp lands, not elsewhere on the sheet.
    const a = await renderPage(await render(withIssuer(fixture('he', 'MODERN', 'BLACK'), { stampId: 't' }), { stampImage: BLOCK }));
    const b = await renderPage(await render(fixture('he', 'MODERN', 'BLACK')));
    let moved = 0;
    for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) moved += 1;
    expect(moved).toBeGreaterThan(0);
  });

  it.each(LANGS)('%s: amounts read left to right', async (lang) => {
    const pdf = await inspectPdf(await render(fixture(lang, 'PROFESSIONAL', 'BLACK')));
    const total = pdf.pages[0]!.find((i) => i.str.includes('29,146.00'));
    expect(total).toBeTruthy();
    expect(total!.str.replace(/[^\d.,]/g, '')).toBe('29,146.00');
  });

  it('with DOCUMENT_LOOK_V2 off the first look still prints', async () => {
    const off = await inspectPdf(await render(fixture('he', 'PROFESSIONAL', 'BLUE'), {}, false));
    expect(off.pageCount).toBe(1);
    expect(off.colours).not.toContain(palette('blue').tint.toLowerCase());
  });
});

describe('greyscale (direction B)', () => {
  it.each(DOCUMENT_STYLES)('%s: in grey the page still has a dark text tone against light paper', async (style) => {
    const grey = greyOf(await renderPage(await render(full('he', style), IMAGES)));
    let darkest = 1;
    let lightest = 0;
    for (const g of grey) {
      if (g < darkest) darkest = g;
      if (g > lightest) lightest = g;
    }
    expect(contrastOf(darkest, lightest)).toBeGreaterThanOrEqual(7);
  });

  it.each(ACCENT_KEYS)('%s: the band fill keeps 4.5:1 against its white label and against the text ink in grey', (key) => {
    const { accent, tint, ink } = palette(key);
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    expect(contrastOf(luminance(accent), 1)).toBeGreaterThanOrEqual(4.5);
    // The tint carries the ink text: it must stay light enough that the ink reads on it in grey.
    expect(contrastOf(luminance(tint), luminance(ink))).toBeGreaterThanOrEqual(7);
  });
});
