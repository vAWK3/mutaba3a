import { CHEQUE_SYSTEM_PROMPT, parseRecordCheque, RECORD_CHEQUE_INPUT_SCHEMA, RECORD_CHEQUE_TOOL } from '../../cheques/read/ai-schema.js';
import type { ChequeFields } from '../../cheques/read/extract.js';
import type { SuggestedField } from '../../repositories/ports.js';
import type { AiImage } from '../ocr-client.js';
import { aiErrorOf, AiReadError, aiReaderVersion, type AiCategoryInput, type AiReadInput, type AiTier, type ReceiptAiModel } from './model.js';
import { AI_CATEGORY_SYSTEM_PROMPT, AI_SYSTEM_PROMPT, categoryUserContent, userContent } from './prompt.js';
import { parsePickCategory, parseRecordReceipt, PICK_CATEGORY_INPUT_SCHEMA, PICK_CATEGORY_TOOL, RECORD_RECEIPT_INPUT_SCHEMA, RECORD_RECEIPT_TOOL, type AiRead } from './schema.js';

/**
 * MUT-1009 / MUT-1319 (ADR-464): the one Claude Messages call behind both providers. Vertex AI (vertex-claude.ts) and
 * Anthropic's own API (anthropic-claude.ts) differ only in the client they build; the request, the Haiku-first and
 * Sonnet-escalation tiers, the answer's parsing and the error scrubbing are here. At most 600 output tokens, 20 s per
 * call and one retry on 429 or 5xx (the SDK's own retry), and a single tool, so the answer is structured. Every failure
 * leaves as `AiReadError` with a fixed message: the SDK's errors can quote the request, and the request is the receipt.
 */

export const AI_TIMEOUT_MS = 20_000;
export const AI_MAX_TOKENS = 600;
/** MUT-1010: a pick is an id and a number. */
export const AI_CATEGORY_MAX_TOKENS = 120;
/** One retry on 429 and 5xx (and a dropped connection), by the SDK. */
export const AI_MAX_RETRIES = 1;

/** The one call an adapter makes, so a test can stand in for the SDK. */
export interface MessagesClient {
  messages: { create(body: Record<string, unknown>): Promise<{ content: Array<{ type: string; name?: string; input?: unknown }>; stop_reason?: string | null }> };
}

/**
 * Models that answer 400 to a forced `tool_choice` and to `thinking: disabled` (claude-api reference, 2026-12):
 * Sonnet 5.5, Opus 5.5, Fable 5.1, Mythos 5.1. They get `auto` with one call at most; the prompts already say to call
 * the tool once. Sonnet 5.5 turns thinking off with `between_tools`; the others can't, so they think at low effort.
 */
const NO_FORCED_TOOL = new Set(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-1', 'claude-mythos-5-1']);

/** `claude-sonnet-5-5@20261101` or `anthropic.claude-sonnet-5-5` → `claude-sonnet-5-5`. */
function baseModelId(model: string): string {
  return model.split('@')[0]!.replace(/^anthropic\./, '');
}

/** The thinking and tool-choice fields for `model` when it must call `tool`. */
export function toolCallFields(model: string, tool: string): Record<string, unknown> {
  const base = baseModelId(model);
  if (!NO_FORCED_TOOL.has(base)) return { thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: tool } };
  const choice = { tool_choice: { type: 'auto', disable_parallel_tool_use: true } };
  return base === 'claude-sonnet-5-5' ? { thinking: { type: 'between_tools' }, ...choice } : { output_config: { effort: 'low' }, ...choice };
}

type Answer = Awaited<ReturnType<MessagesClient['messages']['create']>>;

export class ClaudeMessagesModel implements ReceiptAiModel {
  constructor(
    private readonly client: MessagesClient,
    /** RECEIPT_AI_MODEL (Haiku) and RECEIPT_AI_ESCALATION_MODEL (Sonnet). */
    private readonly models: Record<AiTier, string>,
  ) {}

  describe(tier: AiTier) {
    const model = this.models[tier];
    return { model, readerVersion: aiReaderVersion(model) };
  }

  async read(input: AiReadInput): Promise<AiRead | null> {
    const { model, readerVersion } = this.describe(input.tier);
    const response = await this.call({
      model,
      max_tokens: AI_MAX_TOKENS,
      ...toolCallFields(model, RECORD_RECEIPT_TOOL),
      system: AI_SYSTEM_PROMPT,
      tools: [{ name: RECORD_RECEIPT_TOOL, description: 'Record what the receipt says.', input_schema: RECORD_RECEIPT_INPUT_SCHEMA }],
      messages: [{ role: 'user', content: userContent(input.content, input) }],
    });
    const call = toolCall(response, RECORD_RECEIPT_TOOL);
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

  /** MUT-1010: the same single tool, on the receipt's text only; fewer tokens out. */
  async pickCategory(input: AiCategoryInput): Promise<SuggestedField<string> | null> {
    const { model } = this.describe('primary');
    const response = await this.call({
      model,
      max_tokens: AI_CATEGORY_MAX_TOKENS,
      ...toolCallFields(model, PICK_CATEGORY_TOOL),
      system: AI_CATEGORY_SYSTEM_PROMPT,
      tools: [{ name: PICK_CATEGORY_TOOL, description: 'Record the category that fits the receipt.', input_schema: PICK_CATEGORY_INPUT_SCHEMA }],
      messages: [{ role: 'user', content: categoryUserContent(input.text, input.categories) }],
    });
    const call = toolCall(response, PICK_CATEGORY_TOOL);
    return call ? parsePickCategory(call.input, new Set(input.categories.map((c) => c.id))) : null;
  }

  /** MUT-1478: the cheque's fields, from the photo the OCR service downscaled; the primary model, one call. */
  async readCheque(input: { image: AiImage }): Promise<ChequeFields | null> {
    const { model } = this.describe('primary');
    const response = await this.call({
      model,
      max_tokens: AI_MAX_TOKENS,
      ...toolCallFields(model, RECORD_CHEQUE_TOOL),
      system: CHEQUE_SYSTEM_PROMPT,
      tools: [{ name: RECORD_CHEQUE_TOOL, description: 'Record what the cheque says.', input_schema: RECORD_CHEQUE_INPUT_SCHEMA }],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: input.image.mime, data: input.image.base64 } },
            { type: 'text', text: `Call ${RECORD_CHEQUE_TOOL} now.` },
          ],
        },
      ],
    });
    const call = toolCall(response, RECORD_CHEQUE_TOOL);
    if (!call) return null;
    const read = parseRecordCheque(call.input);
    if (!read) throw new AiReadError('invalid');
    return read;
  }

  private async call(body: Record<string, unknown>): Promise<Answer> {
    try {
      return await this.client.messages.create(body);
    } catch (err) {
      throw aiErrorOf(err);
    }
  }
}

/** The tool's call in the answer; none on a refusal or when the model answered in text. */
function toolCall(response: Answer, tool: string) {
  if (response.stop_reason === 'refusal') return undefined;
  return response.content.find((block) => block.type === 'tool_use' && block.name === tool);
}
