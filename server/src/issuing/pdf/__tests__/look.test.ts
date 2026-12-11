import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { ACCENT_KEYS, ACCENTS } from '../../types.js';
import { isolateNeutrals, mixWithWhite, palette, paletteColours } from '../look.js';
import { INKS } from '../model.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { devDocumentSigner, signatureDetailsOf } from '../sign/index.js';
import { checkSignedPdf } from '../sign/verify.js';
import { DOCUMENT_STYLES } from '../styles.js';
import { CORPUS, fixture, norm } from './gate-fixture.js';
import { inspectPdf, pageText, type PdfTextItem } from './pdf-inspection.js';

/**
 * MUT-1614: the three-script gate for direction B (DOCUMENT_LOOK_V2 on): every style × he/ar/en, signed and unsigned,
 * zero `.notdef` glyphs, every word extractable, RTL order, and only the text ink, white, the accent and its tints.
 * The PDFs land in server/.pdf-e2e for a human look.
 */
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../.pdf-e2e');
const V2 = { lookV2: true };
const LANGS = ['he', 'ar', 'en'] as const;

// A 1×1 PNG: enough to prove an image is placed and the layout holds.
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63606060f80f00010401005fe5c34b0000000049454e44ae426082', 'hex');
const IMAGES = { logo: PNG, signatureImage: PNG, stampImage: PNG };
const SIGNED_LOOK = { logoId: 'l', signatureId: 's', stampId: 't', signerName: 'Noor Khoury', signLine: true };

const render = (doc: IssuedDocumentRecord, options: Partial<Parameters<typeof renderIssuedDocumentPdf>[1]> = {}) => renderIssuedDocumentPdf(doc, { mark: 'ORIGINAL', originalNumber: null, logo: null, ...options }, V2);
const textOf = (pdf: Awaited<ReturnType<typeof inspectPdf>>) => norm(pdf.pages.map(pageText).join(''));
const withIssuer = (doc: IssuedDocumentRecord, issuer: Record<string, unknown>): IssuedDocumentRecord => ({ ...doc, issuer: { ...doc.issuer, ...issuer } as IssuedDocumentRecord['issuer'] });

describe.each(DOCUMENT_STYLES)('%s style, direction B', (style) => {
  it.each([...LANGS.map((l) => [l, false] as const), ...LANGS.map((l) => [l, true] as const)])('%s (signed: %s): no missing glyphs, every word extractable, RTL order, palette only (AC2, AC10)', async (lang, signed) => {
    const doc = withIssuer(fixture(lang, style, 'BLACK'), SIGNED_LOOK);
    const rendered = await render(doc, IMAGES);
    const bytes = signed ? await devDocumentSigner().sign(rendered, signatureDetailsOf(doc, new Date())) : rendered;
    if (signed) expect(checkSignedPdf(bytes).problems).toEqual([]);
    mkdirSync(OUT, { recursive: true });
    writeFileSync(path.join(OUT, `b-${style.toLowerCase()}-${lang}${signed ? '-signed' : ''}.pdf`), bytes);
    const pdf = await inspectPdf(bytes);
    expect(pdf.pageCount).toBe(1);
    expect(pdf.notdefGlyphs).toEqual([]);
    const text = textOf(pdf);
    expect(CORPUS[lang].words.filter((w) => !text.includes(norm(w)))).toEqual([]);
    const pair = CORPUS[lang].firstAndLast;
    if (pair) {
      const x = (w: string) => pdf.pages[0]!.find((i) => norm(i.str).includes(norm(w)))!.x;
      expect(x(pair[0])).toBeGreaterThan(x(pair[1]));
    }
    // BLACK ink with no accent snapshot prints graphite.
    expect(pdf.colours.filter((c) => !paletteColours('graphite').includes(c))).toEqual([]);
    expect(pdf.colours).toContain(ACCENTS.graphite.main.toLowerCase());
  });

  it('prints in the snapshot\'s accent; BLUE ink without one prints blue (AC2)', async () => {
    const wine = await inspectPdf(await render(withIssuer(fixture('he', style, 'BLACK'), { accent: 'wine' })));
    expect(wine.colours.filter((c) => !paletteColours('wine').includes(c))).toEqual([]);
    expect(wine.colours).toContain(ACCENTS.wine.main.toLowerCase());
    const blue = await inspectPdf(await render(fixture('ar', style, 'BLUE')));
    expect(blue.colours.filter((c) => !paletteColours('blue').includes(c))).toEqual([]);
  });

  it('closes up with no logo, prints a logo with no details, and fits 60-character names and 300-character lines (AC8)', async () => {
    for (const lang of ['he', 'ar'] as const) {
      const base = fixture(lang, style, 'BLACK');
      const longName = (lang === 'he' ? 'סטודיו נור לעיצוב גרפי ומיתוג עסקים קטנים בגליל ' : 'استوديو نور للتصميم الغرافيكي وتطوير الهويات التجارية ').padEnd(60, 'א').slice(0, 60);
      const longLine = `${(lang === 'he' ? 'פיתוח ועיצוב ' : 'تطوير وتصميم ').repeat(30)}`.slice(0, 296) + ' סוף';
      const doc = { ...withIssuer(base, { ...SIGNED_LOOK, legalName: longName }), customer: { name: longName }, lines: [{ ...base.lines[0]!, description: longLine }, base.lines[1]!] };
      for (const options of [IMAGES, { logo: null }]) {
        const pdf = await inspectPdf(await render(doc, options));
        expect(pdf.notdefGlyphs).toEqual([]);
        expect(pdf.pageCount).toBe(1);
        expect(textOf(pdf)).toContain(norm('סוף'));
      }
      const bare = withIssuer(base, { address: null, city: null, phone: null, email: null, vatId: null });
      expect((await inspectPdf(await render(bare, { logo: PNG }))).notdefGlyphs).toEqual([]);
    }
  });

  it('a 40-line document repeats the table header, and keeps the totals and the signature area together on the last page (AC5)', async () => {
    const base = withIssuer(fixture('he', style, 'BLACK'), SIGNED_LOOK);
    const many = { ...base, lines: Array.from({ length: 40 }, (_, i) => ({ ...base.lines[i % 2]!, index: i + 1 })) };
    const pdf = await inspectPdf(await render(many, IMAGES));
    expect(pdf.pageCount).toBeGreaterThan(1);
    const pages = pdf.pages.map((p) => norm(pageText(p)));
    for (const page of pages.filter((p) => p.includes(norm('ספרינט')))) expect(page).toContain(norm('תיאור'));
    const last = pages.at(-1)!;
    for (const word of ['29,146.00', 'נחתם', 'חתימה', 'Noor']) expect(last).toContain(norm(word));
    expect(pages.slice(0, -1).some((p) => p.includes(norm('נחתם')))).toBe(false);
    expect(pages.slice(1).every((p) => p.includes(norm('המשך')))).toBe(true);
  });

  it('a draft says it is not signed; a signed copy shows the mark, the signer and the hand line (AC5)', async () => {
    const doc = withIssuer(fixture('he', style, 'BLACK'), SIGNED_LOOK);
    const draft = textOf(await inspectPdf(await render(doc, { ...IMAGES, mark: 'DRAFT' })));
    for (const word of ['טיוטה', 'לא', 'נחתם']) expect(draft).toContain(norm(word));
    expect(draft).not.toContain(norm('דיגיטלית'));
    const copy = textOf(await inspectPdf(await render(doc, { ...IMAGES, mark: 'COPY' })));
    for (const word of ['נחתם', 'דיגיטלית', '22/11/2026', 'Noor', 'Khoury', 'חתימה', 'העתק']) expect(copy).toContain(norm(word));
    const plain = textOf(await inspectPdf(await render(fixture('he', style, 'BLACK'))));
    expect(plain).not.toContain(norm('חתימה'));
  });

  it('a payment request keeps its notice, a receipt by cheque prints the cheque row, a credit note its original (AC4, AC6)', async () => {
    const base = fixture('he', style, 'BLACK');
    const request = textOf(await inspectPdf(await render({ ...base, docType: 'PAYMENT_REQUEST' })));
    for (const word of ['אינו', 'עסקה']) expect(request).toContain(norm(word));
    const cheque = { method: 'CHEQUE' as const, cheque: { number: '80012345', bankCode: '10', branch: '902', account: '1187331', maturityOn: '2026-12-15' }, reference: null, receivedOn: '2026-12-10' };
    const receipt = await inspectPdf(await render({ ...base, docType: 'RECEIPT', paymentDetails: cheque } as IssuedDocumentRecord, { originalNumber: 1042 }));
    expect(receipt.pageCount).toBe(1);
    for (const word of ['שיק', '80012345', '902', '1187331', '15/12/2026', '10/12/2026', 'בגין']) expect(textOf(receipt)).toContain(norm(word));
    const credit = textOf(await inspectPdf(await render({ ...base, docType: 'CREDIT_NOTE' }, { originalNumber: 1041 })));
    expect(credit).toContain(norm('לחשבונית'));
    expect(credit).toContain('1041');
  });
});

describe('bidi: neutral punctuation stays where it was typed (AC7, spike gap 10)', () => {
  const itemWith = (items: PdfTextItem[], s: string) => items.find((i) => i.str.includes(s));

  it.each(DOCUMENT_STYLES)('%s: «חזותית – לוגו,» keeps the dash before the word, and «7، حيفا» the comma after the 7', async (style) => {
    const he = fixture('he', style, 'BLACK');
    const hePdf = await inspectPdf(await render({ ...he, lines: [{ ...he.lines[0]!, description: 'עיצוב זהות חזותית – לוגו, צבעים' }, he.lines[1]!] }));
    const heItems = hePdf.pages[0]!;
    const dash = itemWith(heItems, '–')!;
    expect(dash.str).not.toContain('לוגו');
    expect(dash.x).toBeGreaterThan(itemWith(heItems, 'לוגו')!.x);
    expect(dash.x).toBeLessThan(itemWith(heItems, 'חזותית')!.x);

    const ar = fixture('ar', style, 'BLACK');
    const arPdf = await inspectPdf(await render({ ...ar, customer: { name: 'مخابز الراشد م.ض.', address: 'شارع البنوك 7، حيفا' } }));
    const arItems = arPdf.pages[0]!;
    const comma = itemWith(arItems, '،')!;
    expect(comma.str).not.toContain('7');
    const seven = arItems.filter((i) => i.str.trim() === '7' && Math.abs(i.y - comma.y) < 2)[0]!;
    expect(comma.x).toBeLessThan(seven.x);
    expect(itemWith(arItems, 'حيفا')!.x).toBeLessThan(comma.x);
  });

  it('splits only the marks pdfmake-rtl does not treat as boundaries', () => {
    expect(isolateNeutrals('חזותית – לוגו, צבעים')).toEqual(['חזותית ', '– ', 'לוגו, צבעים']);
    expect(isolateNeutrals('شارع البنوك 7، حيفا')).toEqual(['شارع البنوك 7', '، ', 'حيفا']);
    expect(isolateNeutrals('Plain text, no marks')).toEqual(['Plain text, no marks']);
  });
});

describe('the palette (AC2)', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const onWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);

  it.each(ACCENT_KEYS)('%s: labels stay readable on white and on the tint', (key) => {
    const p = palette(key);
    expect(onWhite(p.muted)).toBeGreaterThanOrEqual(4.5);
    // MUT-1633 pins 4.5:1 for the accent; white text on a band passes at that too (copper is 6.8:1).
    expect(onWhite(p.accent)).toBeGreaterThanOrEqual(4.5);
    expect(paletteColours(key)).toEqual(expect.arrayContaining([INKS.BLACK, '#ffffff', p.accent.toLowerCase(), p.tint.toLowerCase()]));
  });

  it('mixes with white as a solid colour', () => {
    expect(mixWithWhite('#000000', 0.5)).toBe('#808080');
    expect(mixWithWhite('#1B3A8C', 1)).toBe('#1B3A8C');
    expect(mixWithWhite('#1B3A8C', 0)).toBe('#FFFFFF');
  });
});

describe('DOCUMENT_LOOK_V2 (AC11)', () => {
  it('off prints the first look in its ink only; on prints the accent', async () => {
    const doc = fixture('he', 'PROFESSIONAL', 'BLUE');
    const off = await inspectPdf(await renderIssuedDocumentPdf(doc, { mark: 'ORIGINAL', originalNumber: null, logo: null }, { lookV2: false }));
    expect(off.colours.filter((c) => c !== INKS.BLUE.toLowerCase() && c !== '#ffffff')).toEqual([]);
    const on = await inspectPdf(await render(doc));
    expect(on.colours).toContain(palette('blue').tint.toLowerCase());
    expect(on.colours).toContain(INKS.BLACK);
  });
});
