import { describe, expect, it } from 'vitest';
import { copyLabel } from '../../copies.js';
import { renderIssuedDocumentPdf } from '../render.js';
import { fixture, norm, type Lang } from './gate-fixture.js';
import { inspectPdf, pageText } from './pdf-inspection.js';

/**
 * MUT-1600 (ADR-261, confirmed by Basel 2026-12-13): the first copy ever is the original; every copy after it reads the
 * short copy mark, with no copy number or count, so copy 1 and copy 2 print the same page.
 */
const MARKS: Record<Lang, { original: string; copy: string }> = {
  he: { original: 'מקור', copy: 'העתק' },
  ar: { original: 'أصل', copy: 'نسخة' },
  en: { original: 'Original', copy: 'Copy' },
};

async function textOfCopy(lang: Lang, copyIndex: number): Promise<string> {
  const bytes = await renderIssuedDocumentPdf(fixture(lang, 'PROFESSIONAL', 'BLACK'), { mark: copyLabel(copyIndex), originalNumber: null, logo: null });
  return norm((await inspectPdf(bytes)).pages.map(pageText).join(''));
}

describe.each(['he', 'ar', 'en'] as const)('copy marks in %s (MUT-1600)', (lang) => {
  it('copy 0 reads the original mark; copies 1 and 2 read only the copy mark and print the same page, with no number or count', async () => {
    const [c0, c1, c2] = [await textOfCopy(lang, 0), await textOfCopy(lang, 1), await textOfCopy(lang, 2)];
    const { original, copy } = MARKS[lang];
    expect(c0).toContain(norm(original));
    expect(c0).not.toContain(norm(copy));
    for (const text of [c1, c2]) {
      expect(text).toContain(norm(copy));
      expect(text).not.toContain(norm(original));
    }
    expect(c2).toBe(c1);
  });

  it('the view copy (GET …/pdf) is a copy: the mark of any index after 0 never changes with the index', () => {
    expect([1, 2, 7, 120].map(copyLabel)).toEqual(['COPY', 'COPY', 'COPY', 'COPY']);
    expect(copyLabel(0)).toBe('ORIGINAL');
  });
});
