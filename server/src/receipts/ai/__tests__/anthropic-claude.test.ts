import { describe, expect, it, vi } from 'vitest';
import { AiReadError, type AiReadInput } from '../model.js';
import { AnthropicClaudeModel } from '../anthropic-claude.js';
import { toolCallFields, type MessagesClient } from '../claude-messages.js';
import { receiptAiModelFrom } from '../provider.js';
import { FakeReceiptAiModel } from '../fake-model.js';
import { VertexClaudeModel } from '../vertex-claude.js';

/**
 * MUT-1319 (ADR-459): receipt AI on Anthropic's own API. No network: a stand-in client takes the place of the SDK, and
 * the SDK's constructor is only checked for the options it gets.
 */
const CATEGORY = '5b3f6c1e-2a4d-4e8f-9a1b-0c2d3e4f5a6b';
const KEY = 'sk-ant-api03-ZZSECRETKEYZZ';
const MODELS = { primary: 'claude-haiku-5-5', escalation: 'claude-sonnet-5-5' };
const INPUT: AiReadInput = {
  tier: 'primary',
  content: { kind: 'image', image: { mime: 'image/jpeg', base64: 'AAAA' } },
  categories: [{ id: CATEGORY, name: 'Food' }],
  receivedOn: '2026-12-01',
  fallbackCurrency: 'ILS',
};

function client(answer: Awaited<ReturnType<MessagesClient['messages']['create']>> | Error) {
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

const model = (c: MessagesClient) => new AnthropicClaudeModel({ apiKey: KEY, models: MODELS, client: c });
const recorded = { content: [{ type: 'tool_use', name: 'record_receipt', input: { vendorName: 'Cafe', confidence: { vendorName: 0.9 } } }], stop_reason: 'tool_use' };

describe('AnthropicClaudeModel (MUT-1319)', () => {
  it('the first read: Haiku, one forced record_receipt call, thinking off, 600 tokens, the image then the instructions', async () => {
    const { c, bodies } = client(recorded);
    const read = await model(c).read(INPUT);
    expect(read?.suggestion).toEqual({ readerVersion: 'ai-haiku55-1', vendorName: { value: 'Cafe', source: 'ai', confidence: 0.9 } });
    expect(bodies[0]).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 600, thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 'record_receipt' } });
    const content = (bodies[0]!.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]!.content;
    expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
    expect(content[1]!.text).toContain(`${CATEGORY}: Food`);
  });

  it('the escalation: Sonnet 5.5, which takes neither a forced tool nor thinking `disabled`', async () => {
    const { c, bodies } = client(recorded);
    const read = await model(c).read({ ...INPUT, tier: 'escalation' });
    expect(read?.suggestion.readerVersion).toBe('ai-sonnet55-1');
    expect(bodies[0]).toMatchObject({ model: 'claude-sonnet-5-5', thinking: { type: 'between_tools' }, tool_choice: { type: 'auto', disable_parallel_tool_use: true } });
    expect(JSON.stringify(bodies[0])).not.toContain('"disabled"');
  });

  it('the category pick goes to the primary model, text only', async () => {
    const { c, bodies } = client({ content: [{ type: 'tool_use', name: 'pick_category', input: { categoryId: CATEGORY, confidence: 0.9 } }] });
    expect(await model(c).pickCategory({ text: 'CAFE 42.00', categories: [{ id: CATEGORY, name: 'Food' }] })).toEqual({ value: CATEGORY, source: 'ai', confidence: 0.9 });
    expect(bodies[0]).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 120, tool_choice: { type: 'tool', name: 'pick_category' } });
  });

  it('a refusal or an answer in text is null; a tool input that is no object is `invalid`', async () => {
    expect(await model(client({ content: [], stop_reason: 'refusal' }).c).read(INPUT)).toBeNull();
    expect(await model(client({ content: [{ type: 'text' }], stop_reason: 'end_turn' }).c).read(INPUT)).toBeNull();
    await expect(model(client({ content: [{ type: 'tool_use', name: 'record_receipt', input: 'oops' }] }).c).read(INPUT)).rejects.toMatchObject({ code: 'invalid' });
  });

  it.each([
    [Object.assign(new Error(`401 invalid x-api-key ${KEY}`), { status: 401 }), 'model', false],
    [Object.assign(new Error('429 rate limited'), { status: 429 }), 'quota', true],
    [Object.assign(new Error('529 overloaded'), { status: 529 }), 'model', true],
    [Object.assign(new Error('timed out'), { name: 'APIConnectionTimeoutError' }), 'timeout', true],
  ])('an SDK error (%s) leaves as a fixed code: no key, no receipt, no cause', async (sdkError, code, retryable) => {
    const err = await model(client(sdkError).c).read({ ...INPUT, content: { kind: 'text', text: 'ZZRECEIPTTEXT 42.00' } }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReadError);
    expect(err).toMatchObject({ code, retryable });
    const seen = `${(err as Error).message} ${(err as Error).stack} ${JSON.stringify(err)}`;
    expect(seen).not.toContain(KEY);
    expect(seen).not.toContain('ZZRECEIPTTEXT');
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });

  it('builds the SDK client with the key, the 20 s timeout and one retry; the key is never readable on the model', async () => {
    const made: unknown[] = [];
    vi.resetModules();
    vi.doMock('@anthropic-ai/sdk', () => ({
      default: class {
        messages = { create: async () => recorded };
        constructor(options: unknown) {
          made.push(options);
        }
      },
    }));
    const { AnthropicClaudeModel: Fresh } = await import('../anthropic-claude.js');
    const m = new Fresh({ apiKey: KEY, models: MODELS });
    expect(made).toEqual([{ apiKey: KEY, timeout: 20_000, maxRetries: 1 }]);
    expect(JSON.stringify(m)).not.toContain(KEY);
    expect(await m.read(INPUT)).not.toBeNull();
    vi.doUnmock('@anthropic-ai/sdk');
  });
});

describe('toolCallFields', () => {
  it.each([
    ['claude-haiku-5-5', { thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 't' } }],
    ['claude-haiku-5-5@20261101', { thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 't' } }],
    ['claude-sonnet-5-5@20261101', { thinking: { type: 'between_tools' }, tool_choice: { type: 'auto', disable_parallel_tool_use: true } }],
    ['claude-opus-5-5', { output_config: { effort: 'low' }, tool_choice: { type: 'auto', disable_parallel_tool_use: true } }],
  ])('%s', (id, fields) => {
    expect(toolCallFields(id, 't')).toEqual(fields);
  });
});

describe('receiptAiModelFrom: RECEIPT_AI_PROVIDER, both ways', () => {
  const base = { RECEIPT_AI: true, RECEIPT_AI_FAKE: false, RECEIPT_AI_MODEL: 'claude-haiku-5-5', RECEIPT_AI_ESCALATION_MODEL: 'claude-sonnet-5-5', VERTEX_LOCATION: 'eu', VERTEX_PROJECT: 'p', RECEIPT_AI_ANTHROPIC_API_KEY: KEY };

  it('anthropic: Anthropic\'s own API, with the key', () => {
    const m = receiptAiModelFrom({ ...base, RECEIPT_AI_PROVIDER: 'anthropic' });
    expect(m).toBeInstanceOf(AnthropicClaudeModel);
    expect(m?.describe('escalation').model).toBe('claude-sonnet-5-5');
  });

  it('vertex: Claude on Vertex AI', () => {
    expect(receiptAiModelFrom({ ...base, RECEIPT_AI_PROVIDER: 'vertex' })).toBeInstanceOf(VertexClaudeModel);
  });

  it('off: no model; the QA fake wins over either provider', () => {
    expect(receiptAiModelFrom({ ...base, RECEIPT_AI: false, RECEIPT_AI_PROVIDER: 'anthropic' })).toBeNull();
    expect(receiptAiModelFrom({ ...base, RECEIPT_AI_FAKE: true, RECEIPT_AI_PROVIDER: 'anthropic' })).toBeInstanceOf(FakeReceiptAiModel);
  });
});
