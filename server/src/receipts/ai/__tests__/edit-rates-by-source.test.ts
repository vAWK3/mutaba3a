import { describe, expect, it } from 'vitest';
import type { ApprovedReceiptFields, ReceiptSuggestion, SuggestionSource } from '../../../repositories/ports.js';
import { editRatesOf } from '../../edit-rates.js';

/** MUT-1009: the edit rate split by the source of each suggested field, and the totals re-check's outcomes. */
const f = <T>(value: T, source: SuggestionSource) => ({ value, source, confidence: 0.9 });
const approved = (amountMinor: string, occurredOn = '2026-11-30', vendor = 'Cafe'): ApprovedReceiptFields => ({ occurredOn, amountMinor, currency: 'ILS', vendor, categoryId: null });

describe('editRatesOf by source', () => {
  it('counts each field under the source that suggested it, and the re-check outcomes', () => {
    const aiFilled: ReceiptSuggestion = { readerVersion: 'ai-haiku55-1', date: f('2026-11-30', 'ai'), vendorName: f('Kafe', 'ai'), totalMinor: f('18490', 'ai'), currency: f('ILS', 'ocr') };
    const ocrKept: ReceiptSuggestion = { readerVersion: 'server-ocr-rapid-tess-5', date: f('2026-11-29', 'ocr'), vendorName: f('Cafe', 'ocr'), totalMinor: f('15670', 'ocr'), currency: f('ILS', 'ocr') };
    const rates = editRatesOf([
      // The AI's total replaced OCR's and stood; its vendor was corrected.
      { suggested: aiFilled, approved: approved('18490'), aiRecheck: { ocrTotalMinor: '15670', ocrConfidence: 0.7, aiTotalMinor: '18490', outcome: 'replaced' } },
      // The AI agreed with OCR's total, and the person changed it anyway, and the date.
      { suggested: ocrKept, approved: approved('16000'), aiRecheck: { ocrTotalMinor: '15670', ocrConfidence: 0.7, aiTotalMinor: '15670', outcome: 'agreed' } },
      // No re-check at all.
      { suggested: ocrKept, approved: approved('15670', '2026-11-29'), aiRecheck: null },
      { suggested: ocrKept, approved: approved('15670', '2026-11-29'), aiRecheck: { ocrTotalMinor: '15670', ocrConfidence: 0.7, aiTotalMinor: null, outcome: 'ai_empty' } },
    ]);
    expect(rates.bySource.ai).toEqual({ date: { suggested: 1, edited: 0 }, amount: { suggested: 1, edited: 0 }, currency: { suggested: 0, edited: 0 }, vendor: { suggested: 1, edited: 1 } });
    expect(rates.bySource.ocr).toEqual({ date: { suggested: 3, edited: 1 }, amount: { suggested: 3, edited: 1 }, currency: { suggested: 4, edited: 0 }, vendor: { suggested: 3, edited: 0 } });
    expect(rates.bySource.qr.amount).toEqual({ suggested: 0, edited: 0 });
    expect(rates.recheck).toEqual({ replaced: { suggested: 1, edited: 0 }, agreed: { suggested: 1, edited: 1 }, aiEmpty: 1 });
    // The overall figures are unchanged by the split.
    expect(rates.fields.amount).toEqual({ suggested: 4, edited: 1 });
  });

  it('a source this build does not know is left out of the split, never a crash', () => {
    const odd = { readerVersion: 'x', totalMinor: { value: '1', source: 'future', confidence: 1 } } as unknown as ReceiptSuggestion;
    expect(editRatesOf([{ suggested: odd, approved: approved('1') }]).fields.amount).toEqual({ suggested: 1, edited: 0 });
  });
});
