import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { buildViewModel, INKS, type PdfRenderOptions } from '../model.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { fixture, norm, type Lang } from './gate-fixture.js';
import { inspectPdf, pageText } from './pdf-inspection.js';

/**
 * MUT-1975 (ADR-627): a quote's PDF in Hebrew, Arabic and English, in all three styles: its title and QT number, the
 * framed "not a tax invoice" notice, the Valid until line, and the expired mark on a copy produced after that date.
 * It prints no allocation, payment or transfer rows, and never a conversion, outcome or note (N7).
 */
const quote = (lang: Lang, style = 'PROFESSIONAL'): IssuedDocumentRecord => ({ ...fixture(lang, style, 'BLACK'), docType: 'QUOTE', number: 7, validUntil: '2026-12-22', dueDate: null, allocationNumber: null, paymentLines: [], paymentDetails: null }) as IssuedDocumentRecord;
const options = (over: Partial<PdfRenderOptions> = {}): PdfRenderOptions => ({ mark: 'ORIGINAL', originalNumber: null, logo: null, ...over });

const WORDS: Record<Lang, { title: string; notice: string; validUntil: string; expired: string; cancelled: string }> = {
  he: { title: 'הצעת מחיר', notice: 'הצעת מחיר · אינה חשבונית מס', validUntil: 'בתוקף עד', expired: 'פג תוקף', cancelled: 'בוטל' },
  ar: { title: 'عرض سعر', notice: 'عرض سعر · ليس فاتورة ضريبية', validUntil: 'ساري حتى', expired: 'منتهي', cancelled: 'ملغى' },
  en: { title: 'Quote', notice: 'Quote · not a tax invoice', validUntil: 'Valid until', expired: 'Expired', cancelled: 'Cancelled' },
};

describe.each(['he', 'ar', 'en'] as const)('a quote’s view model in %s', (lang) => {
  it('title, QT number, the Hebrew legal title on ar/en, the notice and Valid until; no allocation or payment rows', () => {
    const vm = buildViewModel(quote(lang), INKS.BLACK, options());
    expect(vm.title).toBe(WORDS[lang].title);
    expect(vm.legalTitle).toBe(lang === 'he' ? null : 'הצעת מחיר');
    expect(vm.number).toBe('QT-0007');
    expect(vm.notice).toBe(WORDS[lang].notice);
    expect(vm.meta).toContainEqual({ label: WORDS[lang].validUntil, value: '22/12/2026' });
    expect(vm.payment).toEqual([]);
    expect(vm.transfer).toBeNull();
  });

  it('a copy after the valid-until date adds the expired mark; a cancelled one its CX number', () => {
    expect(buildViewModel(quote(lang), INKS.BLACK, options({ mark: 'COPY', expired: true })).notice).toBe(`${WORDS[lang].notice} · ${WORDS[lang].expired}`);
    expect(buildViewModel(quote(lang), INKS.BLACK, options({ mark: 'COPY', cancelledAs: 2 })).notice).toBe(`${WORDS[lang].notice} · ${WORDS[lang].cancelled} · CX-0002`);
    expect(buildViewModel(quote(lang), INKS.BLACK, options({ mark: 'COPY', expired: true, cancelledAs: 2 })).notice).toBe(`${WORDS[lang].notice} · ${WORDS[lang].expired} · ${WORDS[lang].cancelled} · CX-0002`);
  });
});

describe.each(['PROFESSIONAL', 'MODERN', 'MINIMAL'] as const)('a quote printed in the %s style', (style) => {
  it.each(['he', 'ar', 'en'] as const)('%s: the notice, the number and Valid until are on the page; an expired copy says so', async (lang) => {
    const text = async (o: PdfRenderOptions) => norm((await inspectPdf(await renderIssuedDocumentPdf(quote(lang, style), o))).pages.map(pageText).join(''));
    const original = await text(options());
    // Word by word: right-to-left text is read back in visual order.
    const words = (phrase: string) => phrase.split(' ').map(norm);
    for (const word of [...words(WORDS[lang].title), 'QT-0007', ...words(WORDS[lang].validUntil), '22/12/2026']) expect(original).toContain(word);
    expect(original).not.toContain(norm(WORDS[lang].expired.split(' ')[0]!));
    for (const word of words(WORDS[lang].expired)) expect(await text(options({ mark: 'COPY', expired: true }))).toContain(word);
  }, 30_000);
});

describe.each(['he', 'ar', 'en'] as const)('a document issued from a quote, in %s (MUT-1975)', (lang) => {
  const PER: Record<Lang, string> = { he: 'עפ״י הצעת מחיר', ar: 'حسب عرض السعر', en: 'Per quote' };
  it('prints «per quote QT-0007», with the percent of a percent share, and nothing of the outcome or note', () => {
    const invoice = fixture(lang, 'PROFESSIONAL', 'BLACK');
    expect(buildViewModel(invoice, INKS.BLACK, options({ fromQuote: { number: 'QT-0007', percent: '50' } })).meta).toContainEqual({ label: PER[lang], value: 'QT-0007 · 50%' });
    expect(buildViewModel(invoice, INKS.BLACK, options({ fromQuote: { number: 'QT-0007', percent: null } })).meta).toContainEqual({ label: PER[lang], value: 'QT-0007' });
    expect(buildViewModel(invoice, INKS.BLACK, options()).meta.map((m) => m.label)).not.toContain(PER[lang]);
  });
});
