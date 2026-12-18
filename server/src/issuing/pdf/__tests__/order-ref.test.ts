import { describe, expect, it } from 'vitest';
import type { IssuedDocumentRecord } from '../../../repositories/ports.js';
import { buildViewModel, INKS, type PdfRenderOptions } from '../model.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { fixture, norm, type Lang } from './gate-fixture.js';
import { inspectPdf, pageText } from './pdf-inspection.js';

/** MUT-2056: the customer's order number prints as one meta row, in the document's language, in every look; nothing when empty. */
const LABEL: Record<Lang, string> = { he: 'מס׳ הזמנת לקוח', ar: 'رقم طلب الزبون', en: 'Customer order no.' };
const withRef = (lang: Lang, style = 'PROFESSIONAL', customerOrderRef: string | null = 'PO-7781'): IssuedDocumentRecord => ({ ...fixture(lang, style, 'BLACK'), customerOrderRef });
const options: PdfRenderOptions = { mark: 'ORIGINAL', originalNumber: null, logo: null };

describe.each(['he', 'ar', 'en'] as const)('the order number row in %s', (lang) => {
  it('is one labelled meta row, and absent when there is none', () => {
    expect(buildViewModel(withRef(lang), INKS.BLACK, options).meta).toContainEqual({ label: LABEL[lang], value: 'PO-7781' });
    expect(buildViewModel(withRef(lang, 'PROFESSIONAL', null), INKS.BLACK, options).meta.map((m) => m.label)).not.toContain(LABEL[lang]);
  });

  it.each(['PROFESSIONAL', 'MODERN', 'MINIMAL'] as const)('%s: the value is on the page', async (style) => {
    const text = norm((await inspectPdf(await renderIssuedDocumentPdf(withRef(lang, style), options))).pages.map(pageText).join(''));
    expect(text).toContain(norm('PO-7781'));
    for (const word of LABEL[lang].split(' ')) expect(text).toContain(norm(word));
  }, 30_000);
});
