import { toolCallFields, type MessagesClient } from '../receipts/ai/claude-messages.js';
import { aiErrorOf } from '../receipts/ai/model.js';
import { STATEMENT_AI_INPUT_SCHEMA, STATEMENT_AI_MAX_TOKENS, STATEMENT_AI_SYSTEM_PROMPT, STATEMENT_AI_TOOL } from './ai.js';

/**
 * MUT-1361 (ADR-536): the model behind a statement's AI step. One call per statement, text only, one forced tool,
 * on the receipts' primary model (RECEIPT_AI_MODEL, Haiku): no Sonnet escalation, a statement is one AI read. A test
 * stands in a fake; deployed it is Claude through the receipts' client (receipts/ai/provider.ts). Every failure leaves
 * as `AiReadError` with a fixed message: the SDK's errors can quote the request, and the request is the statement.
 */
export interface StatementAiModel {
  readonly model: string;
  /** The tool's raw input, or null when the model didn't call it (a refusal, a stop without the tool). */
  suggest(input: { user: string }): Promise<unknown | null>;
}

type Answer = Awaited<ReturnType<MessagesClient['messages']['create']>>;

export class ClaudeStatementAiModel implements StatementAiModel {
  constructor(
    private readonly client: MessagesClient,
    readonly model: string,
  ) {}

  async suggest(input: { user: string }): Promise<unknown | null> {
    let response: Answer;
    try {
      response = await this.client.messages.create({
        model: this.model,
        max_tokens: STATEMENT_AI_MAX_TOKENS,
        ...toolCallFields(this.model, STATEMENT_AI_TOOL),
        system: STATEMENT_AI_SYSTEM_PROMPT,
        tools: [{ name: STATEMENT_AI_TOOL, description: "Record what you can tell about the statement's rows.", input_schema: STATEMENT_AI_INPUT_SCHEMA }],
        messages: [{ role: 'user', content: input.user }],
      });
    } catch (err) {
      throw aiErrorOf(err);
    }
    if (response.stop_reason === 'refusal') return null;
    const call = response.content.find((b) => b.type === 'tool_use' && b.name === STATEMENT_AI_TOOL);
    return call?.input ?? null;
  }
}

/** Deterministic, for tests and local runs (RECEIPT_AI_FAKE): answers with what it was given. */
export class FakeStatementAiModel implements StatementAiModel {
  readonly model = 'fake-statement-ai';
  readonly calls: string[] = [];
  constructor(private readonly answer: (user: string) => unknown | Promise<unknown> = () => ({ rows: [] })) {}
  async suggest(input: { user: string }): Promise<unknown | null> {
    this.calls.push(input.user);
    return this.answer(input.user);
  }
}
