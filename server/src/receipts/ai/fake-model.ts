import type { ReceiptSuggestion, SuggestedField } from '../../repositories/ports.js';
import { aiReaderVersion, type AiCategoryInput, type AiReadInput, type AiTier, type ReceiptAiModel } from './model.js';
import type { ChequeFields } from '../../cheques/read/extract.js';
import type { AiRead } from './schema.js';

/**
 * MUT-1009 (RECEIPT_AI_FAKE, local QA and the dev server only; config refuses it on production and staging): a model
 * that never calls out. Deterministic: it reads every receipt as uploaded that day at "AI Test Vendor" for ILS 42.00
 * (VAT 18%), and picks the first category it is given (MUT-1010), none when there is none. Release-QA's `portal.receipts.ai-fills-missing` relies on these values.
 */
export const FAKE_AI_VENDOR = 'AI Test Vendor';
export const FAKE_AI_TOTAL_MINOR = '4200';

const FAKE_MODELS: Record<AiTier, string> = { primary: 'claude-haiku-5-5', escalation: 'claude-sonnet-5-5' };

export class FakeReceiptAiModel implements ReceiptAiModel {
  describe(tier: AiTier) {
    return { model: `fake-${FAKE_MODELS[tier]}`, readerVersion: aiReaderVersion(FAKE_MODELS[tier]) };
  }

  async read(input: AiReadInput): Promise<AiRead | null> {
    const field = <T>(value: T) => ({ value, source: 'ai' as const, confidence: 0.9 });
    const suggestion: ReceiptSuggestion = {
      readerVersion: this.describe(input.tier).readerVersion,
      date: field(input.receivedOn),
      totalMinor: field(FAKE_AI_TOTAL_MINOR),
      currency: field('ILS'),
      vatMinor: field('641'),
      vatRateBasisPoints: field(1800),
      vendorName: field(FAKE_AI_VENDOR),
    };
    const category = input.categories[0];
    return { suggestion, ...(category ? { categoryId: field(category.id) } : {}) };
  }

  /** MUT-1478: a fixed cheque, so a QA read with the AI on has something to fill. */
  async readCheque(): Promise<ChequeFields> {
    const f = <T>(value: T) => ({ value, confidence: 0.9 });
    return { number: f('00000042'), bankCode: f('12'), branch: f('600'), account: f('123456'), amountMinor: f('4200'), currency: f('ILS'), date: f('2027-01-15') };
  }

  async pickCategory(input: AiCategoryInput): Promise<SuggestedField<string> | null> {
    const category = input.categories[0];
    return category ? { value: category.id, source: 'ai', confidence: 0.9 } : null;
  }
}
