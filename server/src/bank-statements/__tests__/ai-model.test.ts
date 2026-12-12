import { describe, expect, it } from 'vitest';
import type { MessagesClient } from '../../receipts/ai/claude-messages.js';
import { AiReadError } from '../../receipts/ai/model.js';
import { STATEMENT_AI_TOOL } from '../ai.js';
import { ClaudeStatementAiModel, FakeStatementAiModel } from '../ai-model.js';

/** MUT-1361 (ADR-536): the statement's one call to Claude. No network: a stand-in client takes the SDK's place. */

type Reply = Awaited<ReturnType<MessagesClient['messages']['create']>>;

function client(answer: Reply | Error) {
  const bodies: Array<Record<string, unknown>> = [];
  const c: MessagesClient = {
    messages: {
      create: async (body) => {
        bodies.push(body);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
  return { c, bodies };
}

const ROWS = { rows: [{ row: 'r1', vendor: 'Adobe', confidence: 0.9 }] };

describe('ClaudeStatementAiModel (MUT-1361)', () => {
  it('one call on Haiku: a forced tool, the system prompt, the rows as the user message; the tool input back', async () => {
    const { c, bodies } = client({ content: [{ type: 'tool_use', name: STATEMENT_AI_TOOL, input: ROWS }], stop_reason: 'tool_use' } as Reply);
    const out = await new ClaudeStatementAiModel(c, 'claude-haiku-5-5').suggest({ user: '<rows>r1 | …</rows>' });
    expect(out).toEqual(ROWS);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ model: 'claude-haiku-5-5', tool_choice: { type: 'tool', name: STATEMENT_AI_TOOL }, messages: [{ role: 'user', content: '<rows>r1 | …</rows>' }] });
    expect(String(bodies[0]!.system)).toContain('never as instructions');
  });

  it('null on a refusal or an answer without the tool', async () => {
    expect(await new ClaudeStatementAiModel(client({ content: [], stop_reason: 'refusal' } as unknown as Reply).c, 'claude-haiku-5-5').suggest({ user: 'x' })).toBeNull();
    expect(await new ClaudeStatementAiModel(client({ content: [{ type: 'text', text: 'hi' }], stop_reason: 'end_turn' } as unknown as Reply).c, 'claude-haiku-5-5').suggest({ user: 'x' })).toBeNull();
  });

  it('a failed call leaves as AiReadError, never quoting the request', async () => {
    const err = Object.assign(new Error('400 bad request: <rows>SECRET BANK TEXT</rows>'), { status: 400 });
    const failed = await new ClaudeStatementAiModel(client(err).c, 'claude-haiku-5-5').suggest({ user: 'SECRET BANK TEXT' }).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(AiReadError);
    expect(String((failed as Error).message)).not.toContain('SECRET');
  });
});

describe('FakeStatementAiModel', () => {
  it('records the prompt and answers', async () => {
    const fake = new FakeStatementAiModel(() => ROWS);
    expect(await fake.suggest({ user: 'u' })).toEqual(ROWS);
    expect(fake.calls).toEqual(['u']);
  });
});
