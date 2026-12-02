import { AnthropicVertex } from '@anthropic-ai/vertex-sdk';
import { AiReadError, aiReaderVersion, type AiReadInput, type AiTier, type ReceiptAiModel } from './model.js';
import { AI_SYSTEM_PROMPT, userContent } from './prompt.js';
import { parseRecordReceipt, RECORD_RECEIPT_INPUT_SCHEMA, RECORD_RECEIPT_TOOL, type AiRead } from './schema.js';

/**
 * MUT-1009 (ADR draft, epic MUT-1006): Claude on Vertex AI, in the `eu` multi-region (config refuses any other location
 * in production and staging). The API's runtime service account authenticates (`roles/aiplatform.user`, MUT-1014); no
 * key. Thinking off, at most 600 output tokens, 20 s per call and one retry on 429 or 5xx (the SDK's own retry), and a
 * single forced tool, so the answer is structured. Every failure leaves as `AiReadError` with a fixed message: the
 * SDK's errors can quote the request, and the request is the receipt.
 */

export const AI_TIMEOUT_MS = 20_000;
export const AI_MAX_TOKENS = 600;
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
}

/** The SDK's error as a code, by its shape (status and name), never its message. */
export function aiErrorOf(err: unknown): AiReadError {
  if (err instanceof AiReadError) return err;
  const e = err as { name?: unknown; status?: unknown };
  if (e?.name === 'APIConnectionTimeoutError' || e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.status === 408) return new AiReadError('timeout');
  if (e?.status === 429) return new AiReadError('quota');
  if (typeof e?.status === 'number' && e.status >= 500) return new AiReadError('model', { retryable: true });
  if (e?.name === 'APIConnectionError') return new AiReadError('model', { retryable: true });
  return new AiReadError('model', { retryable: false });
}
