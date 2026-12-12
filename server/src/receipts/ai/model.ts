import type { AiImage } from '../ocr-client.js';
import type { SuggestedField } from '../../repositories/ports.js';
import type { ChequeFields } from '../../cheques/read/extract.js';
import type { AiRead } from './schema.js';

/**
 * MUT-1009: the AI model behind one port, so the reader is tested with a fake and never the network. Claude on
 * Anthropic's own API (anthropic-claude.ts, MUT-1319) or on Vertex AI (vertex-claude.ts), both over claude-messages.ts,
 * and QA's fake (fake-model.ts, RECEIPT_AI_FAKE) implement it; provider.ts picks one.
 */

/** What the model reads: the receipt image from the OCR service, or a text-layer PDF's text (never its image). */
export type AiContent = { kind: 'image'; image: AiImage } | { kind: 'text'; text: string };

/** `primary`: the first read (Haiku); `escalation`: only for a field the first left empty (Sonnet). */
export type AiTier = 'primary' | 'escalation';

export interface AiCategory {
  id: string;
  name: string;
}

export interface AiReadInput {
  tier: AiTier;
  content: AiContent;
  /** The profile's live categories, at most AI_MAX_CATEGORIES, for MUT-1010's suggestion. */
  categories: readonly AiCategory[];
  /** The upload day, YYYY-MM-DD. */
  receivedOn: string;
  /** The stored currency, which reads an AI total that names none. */
  fallbackCurrency: string | null;
}

/** MUT-1010: a text-only pick of one category, for a receipt OCR read completely (no image goes anywhere). */
export interface AiCategoryInput {
  /** The receipt's text as OCR read it, cut to AI_MAX_RECEIPT_TEXT. */
  text: string;
  categories: readonly AiCategory[];
}

export interface ReceiptAiModel {
  /** The tier's model id and the reader version its fields are stamped with (`ai-haiku55-1`). */
  describe(tier: AiTier): { model: string; readerVersion: string };
  /** The fields read, or null when the model answered without the tool (a refusal). Throws only `AiReadError`. */
  read(input: AiReadInput): Promise<AiRead | null>;
  /** MUT-1010: the primary model's pick from `categories`, or null when none clearly fits. Throws only `AiReadError`. */
  pickCategory(input: AiCategoryInput): Promise<SuggestedField<string> | null>;
  /** MUT-1478: the fields of a cheque photo (`primary` model, image only), or null on a refusal. Throws only `AiReadError`. Absent from a model with no cheque reader. */
  readCheque?(input: { image: AiImage }): Promise<ChequeFields | null>;
}

export const AI_MAX_CATEGORIES = 60;
/** A receipt's text is cut here before it goes to the model (a receipt's text is far shorter). */
export const AI_MAX_RECEIPT_TEXT = 20_000;
/** The prompt's generation: bumped with any change to the prompt or the tool, so edit rates split by it. */
export const AI_PROMPT_GENERATION = 1;

/** `claude-haiku-5-5` (or `claude-haiku-5-5@20261001`) → `ai-haiku55-1`. At most 40 characters (the suggestion's bound). */
export function aiReaderVersion(modelId: string): string {
  const short = modelId.split('@')[0]!.replace(/^claude-/, '').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, 30) || 'model';
  return `ai-${short}-${AI_PROMPT_GENERATION}`;
}

/**
 * Why an AI read failed. `timeout`, `quota` (429), `model` (a 5xx, a refusal, a 4xx) and `image` (the OCR service could
 * not give the image) may be worth one more try; `invalid` (the tool's input was not an object) is not. `cap`: the
 * payer's AI reads ran out. `store_failed`: a store call on the AI path threw.
 */
export type AiReadErrorCode = 'timeout' | 'invalid' | 'quota' | 'model' | 'cap' | 'image' | 'store_failed';

const MESSAGES: Record<AiReadErrorCode, string> = {
  timeout: 'The AI read timed out',
  invalid: 'The AI answered with an unexpected tool input',
  quota: 'The AI model is over its quota',
  model: 'The AI model failed',
  cap: 'The AI-read cap is reached',
  image: 'The receipt image for the AI read is unavailable',
  store_failed: 'Saving the AI reading failed',
};

/** A fixed message per code and never a `cause` (as OcrReadError): nothing a receipt says rides an error into logs or Sentry. */
export class AiReadError extends Error {
  readonly code: AiReadErrorCode;
  readonly retryable: boolean;
  constructor(code: AiReadErrorCode, options: { retryable?: boolean } = {}) {
    super(MESSAGES[code]);
    this.name = 'AiReadError';
    this.code = code;
    this.retryable = options.retryable ?? (code === 'timeout' || code === 'quota' || code === 'image');
  }
}

/** Run `work`; whatever it throws leaves as `AiReadError(code)` (an AiReadError passes through as it is). */
export async function aiScrubbed<T>(code: AiReadErrorCode, work: () => Promise<T> | T): Promise<T> {
  try {
    return await work();
  } catch (err) {
    if (err instanceof AiReadError) throw err;
    throw new AiReadError(code);
  }
}

/** A model call's error as a code, by its shape (the SDK's status and name), never its message. */
export function aiErrorOf(err: unknown): AiReadError {
  if (err instanceof AiReadError) return err;
  const e = err as { name?: unknown; status?: unknown } | null;
  if (e?.name === 'APIConnectionTimeoutError' || e?.name === 'TimeoutError' || e?.name === 'AbortError' || e?.status === 408) return new AiReadError('timeout');
  if (e?.status === 429) return new AiReadError('quota');
  if ((typeof e?.status === 'number' && e.status >= 500) || e?.name === 'APIConnectionError') return new AiReadError('model', { retryable: true });
  return new AiReadError('model', { retryable: false });
}
