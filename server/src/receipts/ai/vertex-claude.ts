import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import type { AiTier } from './model.js';
import { AI_MAX_RETRIES, AI_TIMEOUT_MS, ClaudeMessagesModel, type MessagesClient } from './claude-messages.js';

export type { MessagesClient } from './claude-messages.js';

/**
 * MUT-1009 (ADR-371): Claude on Vertex AI, `RECEIPT_AI_PROVIDER=vertex`, in the `eu` multi-region (config refuses any
 * other location in production and staging). The API's runtime service account authenticates (`roles/aiplatform.user`,
 * MUT-1014); no key. MUT-1319 (ADR-459): no longer the default provider; the request itself is claude-messages.ts.
 */

export interface VertexClaudeOptions {
  projectId: string;
  /** VERTEX_LOCATION: `eu`. */
  region: string;
  /** RECEIPT_AI_MODEL (Haiku) and RECEIPT_AI_ESCALATION_MODEL (Sonnet). */
  models: Record<AiTier, string>;
  client?: MessagesClient;
}

export class VertexClaudeModel extends ClaudeMessagesModel {
  constructor(options: VertexClaudeOptions) {
    super(
      options.client ?? (new AnthropicVertex({ projectId: options.projectId, region: options.region, timeout: AI_TIMEOUT_MS, maxRetries: AI_MAX_RETRIES }) as unknown as MessagesClient),
      options.models,
    );
  }
}
