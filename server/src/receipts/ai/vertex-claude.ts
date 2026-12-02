import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import type { SuggestedField } from '../../repositories/ports.js';
import { aiErrorOf, AiReadError, aiReaderVersion, type AiCategoryInput, type AiReadInput, type AiTier, type ReceiptAiModel } from './model.js';
import { AI_CATEGORY_SYSTEM_PROMPT, AI_SYSTEM_PROMPT, categoryUserContent, userContent } from './prompt.js';
import { parsePickCategory, parseRecordReceipt, PICK_CATEGORY_INPUT_SCHEMA, PICK_CATEGORY_TOOL, RECORD_RECEIPT_INPUT_SCHEMA, RECORD_RECEIPT_TOOL, type AiRead } from './schema.js';

/**
 * MUT-1009 (ADR draft, epic MUT-1006): Claude on Vertex AI, in the `eu` multi-region (config refuses any other location
 * in production and staging). The API's runtime service account authenticates (`roles/aiplatform.user`, MUT-1014); no
 * key. Thinking off, at most 600 output tokens, 20 s per call and one retry on 429 or 5xx (the SDK's own retry), and a
 * single forced tool, so the answer is structured. Every failure leaves as `AiReadError` with a fixed message: the
 * SDK's errors can quote the request, and the request is the receipt.
 */

export const AI_TIMEOUT_MS = 20_000;
export const AI_MAX_TOKENS = 600;
/** MUT-1010: a pick is an id and a number. */
export const AI_CATEGORY_MAX_TOKENS = 120;
/** One retry on 429 and 5xx (and a dropped connection), by the SDK. */
export const AI_MAX_RETRIES = 1;

/** The one call this adapter makes, so a test can stand in for the SDK. */
export interface MessagesClient {
  messages: { create(body: Record<string, unknown>): Promise<{ content: Array<{ type: string; name?: string; input?: unknown }>; stop_reason?: string | null }> };
}

export interface VertexClaudeOptions {
  projectId: string;
  /** VERTEX_LOCATION: `eu`. */
  region: string;
  /** RECEIPT_AI_MODEL (Haiku) and RECEIPT_AI_ESCALATION_MODEL (Sonnet). */
  models: Record<AiTier, string>;
  client?: MessagesClient;
}

export class VertexClaudeModel implements ReceiptAiModel {
  private readonly client: MessagesClient;

  constructor(private readonly options: VertexClaudeOptions) {
    this.client = options.client ?? (new AnthropicVertex({ projectId: options.projectId, region: options.region, timeout: AI_TIMEOUT_MS, maxRetries: AI_MAX_RETRIES }) as unknown as MessagesClient);
  }

  describe(tier: AiTier) {
    const model = this.options.models[tier];
    return { model, readerVersion: aiReaderVersion(model) };
  }

  async read(input: AiReadInput): Promise<AiRead | null> {
    const { model, readerVersion } = this.describe(input.tier);
    let response: Awaited<ReturnType<MessagesClient['messages']['create']>>;
    try {
      response = await this.client.messages.create({
        model,
        max_tokens: AI_MAX_TOKENS,
        thinking: { type: 'disabled' },
        system: AI_SYSTEM_PROMPT,
        tools: [{ name: RECORD_RECEIPT_TOOL, description: 'Record what the receipt says.', input_schema: RECORD_RECEIPT_INPUT_SCHEMA }],
        tool_choice: { type: 'tool', name: RECORD_RECEIPT_TOOL },
        messages: [{ role: 'user', content: userContent(input.content, input) }],
      });
    } catch (err) {
      throw aiErrorOf(err);
    }
    if (response.stop_reason === 'refusal') return null;
    const call = response.content.find((block) => block.type === 'tool_use' && block.name === RECORD_RECEIPT_TOOL);
    if (!call) return null;
    const read = parseRecordReceipt(call.input, {
      readerVersion,
      receivedOn: input.receivedOn,
      fallbackCurrency: input.fallbackCurrency,
      categoryIds: new Set(input.categories.map((c) => c.id)),
    });
    if (!read) throw new AiReadError('invalid');
    return read;
  }

  /** MUT-1010: the same single forced tool, on the receipt's text only; fewer tokens out. */
  async pickCategory(input: AiCategoryInput): Promise<SuggestedField<string> | null> {
    let response: Awaited<ReturnType<MessagesClient['messages']['create']>>;
    try {
      response = await this.client.messages.create({
        model: this.describe('primary').model,
        max_tokens: AI_CATEGORY_MAX_TOKENS,
        thinking: { type: 'disabled' },
        system: AI_CATEGORY_SYSTEM_PROMPT,
        tools: [{ name: PICK_CATEGORY_TOOL, description: 'Record the category that fits the receipt.', input_schema: PICK_CATEGORY_INPUT_SCHEMA }],
        tool_choice: { type: 'tool', name: PICK_CATEGORY_TOOL },
        messages: [{ role: 'user', content: categoryUserContent(input.text, input.categories) }],
      });
    } catch (err) {
      throw aiErrorOf(err);
    }
    if (response.stop_reason === 'refusal') return null;
    const call = response.content.find((block) => block.type === 'tool_use' && block.name === PICK_CATEGORY_TOOL);
    return call ? parsePickCategory(call.input, new Set(input.categories.map((c) => c.id))) : null;
  }
}
