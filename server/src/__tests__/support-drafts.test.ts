import { describe, expect, it } from 'vitest';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import type { SupportDraftModel } from '../support/ai/draft.js';
import type { SupportEvents } from '../support/service.js';
import { get, harness, json, minutes, operator, passwordSignIn, person, post, read, SAME_ORIGIN, withSession, type Harness, type Loose } from './helpers/operator-harness.js';

/** MUT-1244 (epic MUT-1238, ADR-471): AI drafts of support replies, through the operator's desk, with a fake model. */
let keySeq = 0;

function fake(answer: Partial<Awaited<ReturnType<SupportDraftModel['write']>>> = {}, fail = false) {
  const inputs: string[] = [];
  const model: SupportDraftModel = {
    model: 'fake-sonnet',
    write: async (input) => {
      inputs.push(input.user);
      if (fail) throw Object.assign(new Error('upstream said: secret'), { status: 529 });
      return { refused: null, text: 'Open Invoicing and press New invoice.', sources: ['issue-first-invoice'], inputTokens: 1500, outputTokens: 90, ...answer };
    },
  };
  return { model, inputs };
}

function recorder() {
  const seen: string[] = [];
  const events: SupportEvents = {
    threadOpened: () => {},
    firstReply: () => {},
    threadClosed: () => {},
    draftRequested: (e) => seen.push(`requested:${e.refused}`),
    draftUsed: () => seen.push('used'),
    callOffered: () => {},
    callPicked: () => {},
    callOutcome: () => {},
  };
  return { seen, events };
}

async function threadOf(h: Harness, body: string) {
  const p = await person(h);
  const token = await passwordSignIn(h, p.email, p.password);
  const res = await h.app.request('/v1/support/threads', json({ category: 'how_to', body, context: { route: '/p/x/documents' } }, withSession(token, { ...SAME_ORIGIN, 'idempotency-key': `support-draft-${++keySeq}` })));
  const created = await read(res);
  if (!created.id) throw new Error(JSON.stringify(created));
  return { p, token, id: created.id as string };
}

const draft = (h: Harness, token: string, id: string) => post(h, `/v1/operator/support/threads/${id}/draft`, token);

describe('Support drafts (MUT-1244)', () => {
  it('off (no model): 404', async () => {
    const h = harness({ supportDesk: true });
    const { id } = await threadOf(h, 'How do I issue my first invoice?');
    const op = await operator(h);
    expect((await draft(h, op.token, id)).status).toBe(404);
  });

  it('on: a draft in the thread’s language with its sources, logged as a staff-only note; the person sees nothing', async () => {
    const { model, inputs } = fake();
    const { seen, events } = recorder();
    const h = harness({ supportDesk: true, supportDraftModel: model, supportEvents: events });
    const { p, token, id } = await threadOf(h, 'How do I issue my first invoice?');
    const op = await operator(h);
    const res = await draft(h, op.token, id);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toEqual({ text: 'Open Invoicing and press New invoice.', sources: [{ guideId: 'issue-first-invoice', title: expect.any(String) }], refused: null, locale: expect.any(String) });
    for (const absent of [p.email, 'Basel Sader']) expect(inputs[0]).not.toContain(absent);
    const detail = await read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
    const note = detail.messages.find((m: Loose) => m.authorKind === 'system');
    expect(note).toMatchObject({ kind: 'note', body: expect.stringMatching(/fake-sonnet · 1500 in \/ 90 out tokens · sources: issue-first-invoice · refused: no/) });
    const mine = await read(await get(h, `/v1/support/threads/${id}`, token));
    expect(JSON.stringify(mine)).not.toContain('AI draft');
    expect(mine.status).toBe('open');
    expect(seen).toEqual(['requested:false']);
  });

  it('a reply sent from the draft is marked draftUsed and counted', async () => {
    const { seen, events } = recorder();
    const h = harness({ supportDesk: true, supportDraftModel: fake().model, supportEvents: events });
    const { id } = await threadOf(h, 'How do I issue my first invoice?');
    const op = await operator(h);
    await draft(h, op.token, id);
    const sent = await read(await post(h, `/v1/operator/support/threads/${id}/messages`, op.token, { kind: 'reply', body: 'Open Invoicing.', draftUsed: true }));
    expect(sent.messages.at(-1)).toMatchObject({ kind: 'reply', draftUsed: true });
    expect(seen).toEqual(['requested:false', 'used']);
  });

  it('a refusal has no text; the pre-check never calls the model', async () => {
    const { model, inputs } = fake();
    const h = harness({ supportDesk: true, supportDraftModel: model });
    const { id } = await threadOf(h, 'I want a refund for last month');
    const op = await operator(h);
    expect(await read(await draft(h, op.token, id))).toMatchObject({ text: null, sources: [], refused: 'refund' });
    expect(inputs).toHaveLength(0);
  });

  it('one draft per operator and thread a minute (429 with Retry-After)', async () => {
    const h = harness({ supportDesk: true, supportDraftModel: fake().model, supportDraftLimiter: new SlidingWindowRateLimiter(1, 60_000) });
    const { id } = await threadOf(h, 'How do I issue my first invoice?');
    const op = await operator(h);
    expect((await draft(h, op.token, id)).status).toBe(200);
    const limited = await draft(h, op.token, id);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();
    minutes(h, 1);
    expect((await draft(h, op.token, id)).status).toBe(200);
  });

  it('a model failure is 502 with nothing written and nothing of the upstream error', async () => {
    const h = harness({ supportDesk: true, supportDraftModel: fake({}, true).model });
    const { id } = await threadOf(h, 'How do I issue my first invoice?');
    const op = await operator(h);
    const res = await draft(h, op.token, id);
    expect(res.status).toBe(502);
    const body = await read(res);
    expect(body.error.code).toBe('SUPPORT_DRAFT_UNAVAILABLE');
    expect(JSON.stringify(body)).not.toContain('secret');
    const detail = await read(await get(h, `/v1/operator/support/threads/${id}`, op.token));
    expect(detail.messages.some((m: Loose) => m.authorKind === 'system')).toBe(false);
  });

  it('a person gets 404; someone else’s thread id gets 404', async () => {
    const h = harness({ supportDesk: true, supportDraftModel: fake().model });
    const { token, id } = await threadOf(h, 'How do I issue my first invoice?');
    expect((await draft(h, token, id)).status).toBe(404);
    const op = await operator(h);
    expect((await draft(h, op.token, '00000000-0000-4000-8000-000000000000')).status).toBe(404);
  });
});
