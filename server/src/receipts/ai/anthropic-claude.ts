import Anthropic from '@anthropic-ai/sdk';
import type { AiTier } from './model.js';
import { AI_MAX_RETRIES, AI_TIMEOUT_MS, ClaudeMessagesModel, type MessagesClient } from './claude-messages.js';

/**
 * MUT-1319 (ADR-459): Claude on Anthropic's own API, `RECEIPT_AI_PROVIDER=anthropic` (the default). Processing runs in
 * whatever region Anthropic uses; the person agreed to that when they turned AI reading on (the `receipt_ai` agreement,
 * v2). The key comes from Secret Manager only (RECEIPT_AI_ANTHROPIC_API_KEY, Terraform's secret env); it goes to the SDK
 * and is kept nowhere else, so neither the model nor an error can carry it into a log.
 */

export interface AnthropicClaudeOptions {
  apiKey: string;
  /** RECEIPT_AI_MODEL (Haiku) and RECEIPT_AI_ESCALATION_MODEL (Sonnet). */
  models: Record<AiTier, string>;
  client?: MessagesClient;
}

export class AnthropicClaudeModel extends ClaudeMessagesModel {
  constructor(options: AnthropicClaudeOptions) {
    super(options.client ?? (new Anthropic({ apiKey: options.apiKey, timeout: AI_TIMEOUT_MS, maxRetries: AI_MAX_RETRIES }) as unknown as MessagesClient), options.models);
  }
}
