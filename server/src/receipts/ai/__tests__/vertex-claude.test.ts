import { describe, expect, it } from 'vitest';
import { aiErrorOf, AiReadError, aiReaderVersion, type AiReadInput } from '../model.js';
import { VertexClaudeModel, type MessagesClient } from '../vertex-claude.js';

/** MUT-1009: the Vertex adapter's request (no network: a stand-in client) and how it reads the answer and the errors. */
const CATEGORY = '5b3f6c1e-2a4d-4e8f-9a1b-0c2d3e4f5a6b';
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

const model = (c: MessagesClient) => new VertexClaudeModel({ projectId: 'p', region: 'eu', models: { primary: 'claude-haiku-5-5', escalation: 'claude-sonnet-5-5' }, client: c });

describe('VertexClaudeModel', () => {
  it('one forced record_receipt call, thinking off, 600 tokens, the image then the instructions with the categories', async () => {
    const { c, bodies } = client({ content: [{ type: 'tool_use', name: 'record_receipt', input: { vendorName: 'Cafe', confidence: { vendorName: 0.9 } } }], stop_reason: 'tool_use' });
    const read = await model(c).read(INPUT);
    expect(read?.suggestion).toEqual({ readerVersion: 'ai-haiku55-1', vendorName: { value: 'Cafe', source: 'ai', confidence: 0.9 } });
    const body = bodies[0]!;
    expect(body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 600, thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 'record_receipt' } });
    expect((body.tools as Array<{ name: string }>).map((t) => t.name)).toEqual(['record_receipt']);
    const content = (body.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]!.content;
    expect(content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } });
    expect(content[1]!.text).toContain(`${CATEGORY}: Food`);
  });

  it('a text PDF goes as text, never an image; the escalation tier uses Sonnet', async () => {
    const { c, bodies } = client({ content: [{ type: 'tool_use', name: 'record_receipt', input: {} }] });
    await model(c).read({ ...INPUT, tier: 'escalation', content: { kind: 'text', text: 'TOTAL 10.00' } });
    expect(bodies[0]!.model).toBe('claude-sonnet-5-5');
    const content = (bodies[0]!.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]!.content;
    expect(content[0]!.type).toBe('text');
    expect(content.some((block) => block.type === 'image')).toBe(false);
  });

  it('a refusal or an answer without the tool is null; a tool input that is no object is `invalid`', async () => {
    expect(await model(client({ content: [{ type: 'text' }], stop_reason: 'refusal' }).c).read(INPUT)).toBeNull();
    expect(await model(client({ content: [{ type: 'text' }], stop_reason: 'end_turn' }).c).read(INPUT)).toBeNull();
    await expect(model(client({ content: [{ type: 'tool_use', name: 'record_receipt', input: 'oops' }] }).c).read(INPUT)).rejects.toMatchObject({ code: 'invalid', retryable: false });
  });

  it('an SDK error leaves as a code with a fixed message and no cause', async () => {
    const leaky = Object.assign(new Error('400 the request quoted ZZRECEIPTTEXT'), { status: 400 });
    const err = await model(client(leaky).c).read(INPUT).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AiReadError);
    expect((err as AiReadError).message).not.toContain('ZZRECEIPTTEXT');
    expect((err as { cause?: unknown }).cause).toBeUndefined();
  });
});

describe('aiErrorOf', () => {
  it.each([
    [{ name: 'APIConnectionTimeoutError' }, 'timeout', true],
    [{ status: 429 }, 'quota', true],
    [{ status: 503 }, 'model', true],
    [{ name: 'APIConnectionError' }, 'model', true],
    [{ status: 400 }, 'model', false],
    [new Error('anything'), 'model', false],
  ])('%o → %s (retryable %s)', (err, code, retryable) => {
    expect(aiErrorOf(err)).toMatchObject({ code, retryable });
  });
});

describe('aiReaderVersion', () => {
  it('names the model and the prompt generation, within the suggestion\'s 40 characters', () => {
    expect(aiReaderVersion('claude-haiku-5-5')).toBe('ai-haiku55-1');
    expect(aiReaderVersion('claude-sonnet-5-5@20261001')).toBe('ai-sonnet55-1');
    expect(aiReaderVersion('x'.repeat(100)).length).toBeLessThanOrEqual(40);
  });
});

describe('VertexClaudeModel.pickCategory (MUT-1010)', () => {
  const INPUT_TEXT = { text: 'CAFE YAFA 42.00', categories: [{ id: CATEGORY, name: 'Food' }] };

  it('one forced pick_category call on the text alone, 120 tokens, the primary model', async () => {
    const { c, bodies } = client({ content: [{ type: 'tool_use', name: 'pick_category', input: { categoryId: CATEGORY, confidence: 0.9 } }], stop_reason: 'tool_use' });
    expect(await model(c).pickCategory(INPUT_TEXT)).toEqual({ value: CATEGORY, source: 'ai', confidence: 0.9 });
    expect(bodies[0]).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 120, thinking: { type: 'disabled' }, tool_choice: { type: 'tool', name: 'pick_category' } });
    const content = (bodies[0]!.messages as Array<{ content: Array<Record<string, unknown>> }>)[0]!.content;
    // Text only: no image block anywhere.
    expect(content.map((b) => b.type)).toEqual(['text', 'text']);
    expect(String(content[0]!.text)).toContain('CAFE YAFA 42.00');
    expect(String(content[1]!.text)).toContain(`${CATEGORY}: Food`);
  });

  it('a refusal, no tool call or an unlisted id is no pick; an error leaves as a code', async () => {
    expect(await model(client({ content: [], stop_reason: 'refusal' }).c).pickCategory(INPUT_TEXT)).toBeNull();
    expect(await model(client({ content: [{ type: 'text' }], stop_reason: 'end_turn' }).c).pickCategory(INPUT_TEXT)).toBeNull();
    expect(await model(client({ content: [{ type: 'tool_use', name: 'pick_category', input: { categoryId: '00000000-0000-4000-8000-000000000000', confidence: 0.9 } }] }).c).pickCategory(INPUT_TEXT)).toBeNull();
    const quota = Object.assign(new Error(`quote of ${INPUT_TEXT.text}`), { status: 429 });
    const failed = await model(client(quota).c).pickCategory(INPUT_TEXT).catch((e: unknown) => e);
    expect(failed).toBeInstanceOf(AiReadError);
    expect((failed as AiReadError).code).toBe('quota');
    expect((failed as AiReadError).message).not.toContain('CAFE');
  });
});
