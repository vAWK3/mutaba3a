import { describe, expect, it } from 'vitest';
import type { ReceiptSuggestion, SuggestionSource } from '../../../repositories/ports.js';
import { mergeAiRead, needsAi, RECEIPT_AI_RECHECK_THRESHOLD } from '../recheck.js';

/** MUT-1009: when the AI reads a receipt, and how its read joins OCR's (fill-absent plus the totals re-check). */
const f = <T>(value: T, confidence = 0.9, source: SuggestionSource = 'ocr') => ({ value, source, confidence });
const ai = <T>(value: T, confidence = 0.92) => f(value, confidence, 'ai');

const OCR_COMPLETE: ReceiptSuggestion = {
  readerVersion: 'server-ocr-rapid-tess-5',
  date: f('2026-11-30'),
  totalMinor: f('18490', 0.95),
  currency: f('ILS'),
  vendorName: f('Shufersal'),
};

describe('needsAi', () => {
  const cases: Array<[string, ReceiptSuggestion | null, boolean]> = [
    ['no suggestion at all', null, true],
    ['date, total and vendor, total confident', OCR_COMPLETE, false],
    ['no date', { ...OCR_COMPLETE, date: undefined }, true],
    ['no total', { ...OCR_COMPLETE, totalMinor: undefined }, true],
    ['no vendor', { ...OCR_COMPLETE, vendorName: undefined }, true],
    ['an OCR total under the threshold', { ...OCR_COMPLETE, totalMinor: f('18490', 0.7) }, true],
    ['an OCR total at the threshold', { ...OCR_COMPLETE, totalMinor: f('18490', RECEIPT_AI_RECHECK_THRESHOLD) }, false],
    ['a QR total under the threshold (never re-checked)', { ...OCR_COMPLETE, totalMinor: f('18490', 0.7, 'qr') }, false],
    ['a PDF text total under the threshold (never re-checked)', { ...OCR_COMPLETE, totalMinor: f('18490', 0.7, 'pdf-text') }, false],
    ['an AI total under the threshold (one AI read, ever)', { ...OCR_COMPLETE, totalMinor: f('18490', 0.7, 'ai') }, false],
    ['a vendor from vendor memory counts as present', { ...OCR_COMPLETE, vendorName: f('Shufersal', 1, 'vendor') }, false],
  ];
  it.each(cases)('%s', (_name, suggestion, expected) => {
    expect(needsAi(suggestion)).toBe(expected);
  });

  it('the threshold is the provisional 0.85 until MUT-1007 measures it', () => {
    expect(RECEIPT_AI_RECHECK_THRESHOLD).toBe(0.85);
  });
});

describe('mergeAiRead: fill-absent', () => {
  it('fills only the fields OCR left empty, never a field it read', () => {
    const stored: ReceiptSuggestion = { readerVersion: 'server-ocr-rapid-tess-5', totalMinor: f('18490', 0.95), currency: f('ILS') };
    const read: ReceiptSuggestion = { readerVersion: 'ai-haiku55-1', date: ai('2026-11-30'), totalMinor: ai('99999'), currency: ai('ILS'), vendorName: ai('Shufersal Deal') };
    const { merged, added, recheck, changed } = mergeAiRead(stored, read);
    expect(merged).toEqual({ readerVersion: 'ai-haiku55-1', date: ai('2026-11-30'), totalMinor: f('18490', 0.95), currency: f('ILS'), vendorName: ai('Shufersal Deal') });
    expect(added.sort()).toEqual(['date', 'vendorName']);
    expect(recheck).toBeNull();
    expect(changed).toBe(true);
  });

  it('an AI total that names no currency joins the stored currency', () => {
    const stored: ReceiptSuggestion = { readerVersion: 'server-ocr-rapid-tess-5', currency: f('ILS') };
    const { merged, added } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', totalMinor: ai('4200') });
    expect(merged.totalMinor).toEqual(ai('4200'));
    expect(merged.currency).toEqual(f('ILS'));
    expect(added).toEqual(['totalMinor']);
  });

  it('an AI money group in another currency never fills beside a stored one', () => {
    const stored: ReceiptSuggestion = { readerVersion: 'server-ocr-rapid-tess-5', currency: f('ILS') };
    const { merged, added } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', totalMinor: ai('4200'), currency: ai('USD') });
    expect(merged.totalMinor).toBeUndefined();
    expect(added).toEqual([]);
  });

  it('nothing new: unchanged, no re-check, the stored reader version stays', () => {
    const { merged, changed, added } = mergeAiRead(OCR_COMPLETE, { readerVersion: 'ai-haiku55-1', vendorName: ai('Other') });
    expect(merged).toEqual(OCR_COMPLETE);
    expect(changed).toBe(false);
    expect(added).toEqual([]);
  });

  it('MUT-1010: a category the AI picked fills an absent one and never replaces a stored one', () => {
    const picked = ai('c0ffee00-0000-4000-8000-000000000001');
    const read = { readerVersion: 'ai-haiku55-1', categoryId: picked } as unknown as ReceiptSuggestion;
    expect(mergeAiRead({ readerVersion: 'x' }, read).merged).toEqual({ readerVersion: 'ai-haiku55-1', categoryId: picked });
    const stored = { readerVersion: 'x', categoryId: ai('c0ffee00-0000-4000-8000-000000000002') } as unknown as ReceiptSuggestion;
    expect(mergeAiRead(stored, read).changed).toBe(false);
  });
});

describe('mergeAiRead: the totals re-check', () => {
  it('the prod case: OCR took "Net Total" at 0.7; the AI reads the larger grand total, which replaces the whole money group', () => {
    // A receipt printing "Net Total 156.70", "VAT 18% 28.20", "Total 184.90": OCR picked the net line, unsure.
    const stored: ReceiptSuggestion = {
      readerVersion: 'server-ocr-rapid-tess-5',
      date: f('2026-11-30'),
      vendorName: f('Cafe Yafa'),
      totalMinor: f('15670', 0.7),
      currency: f('ILS', 0.8),
      vatRateBasisPoints: f(1800, 0.65),
    };
    const read: ReceiptSuggestion = { readerVersion: 'ai-haiku55-1', totalMinor: ai('18490', 0.95), currency: ai('ILS'), vatMinor: ai('2820'), date: ai('2026-11-29') };
    const { merged, added, recheck, changed } = mergeAiRead(stored, read);
    expect(merged).toEqual({
      readerVersion: 'ai-haiku55-1',
      date: f('2026-11-30'),
      vendorName: f('Cafe Yafa'),
      totalMinor: ai('18490', 0.95),
      currency: ai('ILS'),
      vatMinor: ai('2820'),
    });
    // The OCR VAT rate went with OCR's group; the AI read none, so none stays.
    expect(merged.vatRateBasisPoints).toBeUndefined();
    expect(added.sort()).toEqual(['currency', 'totalMinor', 'vatMinor']);
    expect(recheck).toEqual({ ocrTotalMinor: '15670', ocrConfidence: 0.7, aiTotalMinor: '18490', outcome: 'replaced' });
    expect(changed).toBe(true);
  });

  it('an agreeing AI total keeps OCR\'s and raises its confidence to the higher of the two', () => {
    const stored: ReceiptSuggestion = { ...OCR_COMPLETE, totalMinor: f('18490', 0.7) };
    const { merged, recheck, added, changed } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', totalMinor: ai('18490', 0.93), currency: ai('ILS') });
    expect(merged.totalMinor).toEqual(f('18490', 0.93));
    expect(merged.currency).toEqual(f('ILS'));
    expect(merged.readerVersion).toBe(OCR_COMPLETE.readerVersion);
    expect(recheck).toMatchObject({ outcome: 'agreed', aiTotalMinor: '18490' });
    expect(added).toEqual([]);
    expect(changed).toBe(true);
  });

  it('an agreeing AI total less sure than OCR leaves OCR\'s confidence', () => {
    const stored: ReceiptSuggestion = { ...OCR_COMPLETE, totalMinor: f('18490', 0.8) };
    const { merged, recheck, changed } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', totalMinor: ai('18490', 0.7) });
    expect(merged.totalMinor).toEqual(f('18490', 0.8));
    expect(recheck?.outcome).toBe('agreed');
    expect(changed).toBe(false);
  });

  it('the same digits in another currency is a different total: replaced', () => {
    const stored: ReceiptSuggestion = { ...OCR_COMPLETE, totalMinor: f('18490', 0.7) };
    const { merged, recheck } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', totalMinor: ai('18490'), currency: ai('USD') });
    expect(recheck?.outcome).toBe('replaced');
    expect(merged.currency).toEqual(ai('USD'));
  });

  it('the AI read no total: OCR\'s stands, recorded as ai_empty', () => {
    const stored: ReceiptSuggestion = { ...OCR_COMPLETE, totalMinor: f('18490', 0.7) };
    const { merged, recheck, changed } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', vendorName: ai('X') });
    expect(merged).toEqual(stored);
    expect(recheck).toEqual({ ocrTotalMinor: '18490', ocrConfidence: 0.7, aiTotalMinor: null, outcome: 'ai_empty' });
    expect(changed).toBe(false);
  });

  it('a confident OCR total, or one from a QR, a PDF or the phone\'s typed vendor memory, is never re-checked', () => {
    for (const totalMinor of [f('18490', 0.95), f('18490', 0.7, 'qr'), f('18490', 0.7, 'pdf-text')]) {
      const stored: ReceiptSuggestion = { ...OCR_COMPLETE, totalMinor };
      const { merged, recheck } = mergeAiRead(stored, { readerVersion: 'ai-haiku55-1', totalMinor: ai('99900') });
      expect(merged.totalMinor).toEqual(totalMinor);
      expect(recheck).toBeNull();
    }
  });
});
