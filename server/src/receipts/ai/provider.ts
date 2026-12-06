import type { ReceiptAiModel } from './model.js';
import { AnthropicClaudeModel } from './anthropic-claude.js';
import { FakeReceiptAiModel } from './fake-model.js';
import { VertexClaudeModel } from './vertex-claude.js';

/** The config the choice reads (config.ts has already refused a provider without its key or project). */
export interface ReceiptAiProviderConfig {
  RECEIPT_AI: boolean;
  RECEIPT_AI_FAKE: boolean;
  RECEIPT_AI_PROVIDER: 'anthropic' | 'vertex';
  RECEIPT_AI_MODEL: string;
  RECEIPT_AI_ESCALATION_MODEL: string;
  RECEIPT_AI_ANTHROPIC_API_KEY?: string | undefined;
  VERTEX_PROJECT?: string | undefined;
  VERTEX_LOCATION: string;
}

/**
 * MUT-1319 (ADR-459): the receipt AI model for this deploy. Off: none. QA's fake (RECEIPT_AI_FAKE, refused on production
 * and staging) wins over either provider. Otherwise Anthropic's own API (the default) or Claude on Vertex AI.
 */
export function receiptAiModelFrom(config: ReceiptAiProviderConfig): ReceiptAiModel | null {
  if (!config.RECEIPT_AI) return null;
  if (config.RECEIPT_AI_FAKE) return new FakeReceiptAiModel();
  const models = { primary: config.RECEIPT_AI_MODEL, escalation: config.RECEIPT_AI_ESCALATION_MODEL };
  return config.RECEIPT_AI_PROVIDER === 'anthropic'
    ? new AnthropicClaudeModel({ apiKey: config.RECEIPT_AI_ANTHROPIC_API_KEY!, models })
    : new VertexClaudeModel({ projectId: config.VERTEX_PROJECT!, region: config.VERTEX_LOCATION, models });
}
