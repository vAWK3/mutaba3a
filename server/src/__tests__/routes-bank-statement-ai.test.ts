import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { FakeStatementAiModel } from '../bank-statements/ai-model.js';
import type { StatementAiReadEvent } from '../bank-statements/ai-step.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import { RECEIPT_AI_CONSENT_VERSION } from '../receipts/ai/consent.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { AiReadError } from '../receipts/ai/model.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { ADMIN, T0, idem, issuingHarness, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-1361 (epic MUT-1369, ADR-536): the AI fallback on a statement's rows, end to end over the memory store. The
 * English bank fixture: a coffee (money out, the only row the rules leave open), a refund (money in), a row whose sign
 * can't be read, and a card payment. The model is a fake answering by row ref.
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

class TextOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: englishBankText().pdfText ?? null, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

const CLEAN = 'Corner Roasters';

function harness(options: { receiptAi?: boolean; answer?: (user: string) => unknown; starter?: boolean } = {}) {
  const limitEvents: Array<{ plan: string; window: string }> = [];
  const dispatcher = new InlineDispatcher();
  const model = new FakeStatementAiModel(options.answer ?? (() => ({ rows: [{ row: 'r1', vendor: CLEAN, category_ref: 'c1', confidence: 0.9 }] })));
  const events: StatementAiReadEvent[] = [];
  const lines: string[] = [];
  const h = issuingHarness({
    ...(options.starter ? { store: new MemoryLedgerStore({ starterPlan: true }) } : {}),
    aiLimitEvents: { aiReadLimitReached: (e) => void limitEvents.push(e) },
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new TextOcr(), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) }),
    receiptAi: options.receiptAi ?? true,
    statementAi: { model, events: { statementAiRead: (e) => void events.push(e) } },
  });
  return { h, dispatcher, model, events, lines, limitEvents };
}

/** A person on Solo (unless `tier: null`), opted in to AI reading unless told not to, uploading on their own profile. */
async function setup(options: { receiptAi?: boolean; tier?: 'SOLO' | null; optIn?: boolean; answer?: (user: string) => unknown; starter?: boolean } = {}) {
  const t = harness(options);
  const owner = await person(t.h);
  if (options.tier !== null && !options.starter) expect((await t.h.app.request('/admin/v1/billing/grants', json({ userId: owner.userId, tier: options.tier ?? 'SOLO', reason: 'MUT-1361 test' }, ADMIN))).status).toBe(201);
  if (options.optIn !== false) await t.h.store.users.setReceiptAi(owner.userId, { version: RECEIPT_AI_CONSENT_VERSION }, t.h.now(), []);
  const on = owner.on(owner.personalId);
  const category = await t.h.app.request('/v1/expense-categories', json({ name: 'Coffee and snacks' }, { ...on, ...idem() }));
  expect(category.status, await category.clone().text()).toBe(201);
  return { ...t, owner, on, categoryId: (await read(category)).id as string };
}

async function uploaded(h: AccountantHarness, dispatcher: InlineDispatcher, on: Record<string, string>, tag = 'ai') {
  const started = await read(await h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) }));
  await dispatcher.idle();
  const doc: Loose = await read(await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: on }));
  return { id: started.id as string, doc };
}

const coffee = (doc: Loose) => doc.reading.transactions.find((t: Loose) => t.description === 'Coffee shop');
const aiReads = async (h: AccountantHarness) => (await h.store.usage.rollup(T0.toISOString().slice(0, 7) as never)).filter((r) => r.kind === 'AI_READ').reduce((n, r) => n + r.events, 0);
const expensesOf = async (h: AccountantHarness, on: Record<string, string>) => ((await read(await h.app.request('/v1/expenses', { headers: on }))) as Loose).items as Loose[];

describe('statement AI (MUT-1361)', () => {
  it('AC1, AC2: the open row gets a clean vendor name and a category from the profile’s list, marked AI; one AI read counted', async () => {
    const { h, dispatcher, model, events, on, categoryId } = await setup();
    const { doc } = await uploaded(h, dispatcher, on);
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]).toContain('c1: Coffee and snacks');
    // Only the open row went: the refund, the card payment and the unreadable row never do.
    expect(model.calls[0]).toContain('Coffee shop');
    expect(model.calls[0]).not.toContain('Refund from store');
    expect(model.calls[0]).not.toContain('Card payment');
    const row = coffee(doc);
    expect(row.suggestion).toMatchObject({ choice: 'EXPENSE', vendor: CLEAN, ai: ['vendor', 'category'] });
    expect(row.suggestion.categoryId).toBe(categoryId);
    // The other rows are as the rules say, with no AI mark.
    for (const t of doc.reading.transactions.filter((x: Loose) => x !== row)) expect(t.suggestion.ai).toBeUndefined();
    expect(await aiReads(h)).toBe(1);
    expect(events).toEqual([{ outcome: 'done', reason: null, model: 'fake-statement-ai', rows_sent: 1, filled_count: 2 }]);
  });

  it('AC3: Confirm writes the clean name as the vendor; the person’s own text still wins', async () => {
    const { h, dispatcher, on } = await setup();
    const { id, doc } = await uploaded(h, dispatcher, on);
    const res = await h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
    expect(res.status, await res.clone().text()).toBe(200);
    const written = (await expensesOf(h, on)).find((e) => e.vendor === CLEAN);
    expect(written).toBeTruthy();
    expect(written!.categoryId).toBe(coffee(doc).suggestion.categoryId);

    const again = await setup();
    const second = await uploaded(again.h, again.dispatcher, again.on, 'own-text');
    const row = coffee(second.doc);
    const put = await again.h.app.request(`/v1/bank-statements/reads/${second.id}/choices`, json({ choices: [{ rowKey: row.rowKey, choice: 'EXPENSE', description: 'Team coffee' }] }, { ...again.on, 'if-match': String(second.doc.version) }, 'PUT'));
    expect(put.status, await put.clone().text()).toBe(200);
    expect((await again.h.app.request(`/v1/bank-statements/reads/${second.id}/confirm`, { method: 'POST', headers: { ...again.on, ...idem() } })).status).toBe(200);
    expect((await expensesOf(again.h, again.on)).map((e) => e.vendor)).toContain('Team coffee');
  });

  it('AC5: not opted in, no paid plan, or receipt AI off: no call, nothing counted, the rules’ review as today', async () => {
    for (const options of [{ optIn: false }, { tier: null }, { receiptAi: false }] as const) {
      const { h, dispatcher, model, on } = await setup(options);
      const { doc } = await uploaded(h, dispatcher, on);
      expect(model.calls).toHaveLength(0);
      expect(coffee(doc).suggestion.vendor).toBeUndefined();
      expect(coffee(doc).suggestion.ai).toBeUndefined();
      expect(await aiReads(h)).toBe(0);
    }
  });

  it('MUT-1647 S1: a Starter person who opted in gets the AI step: one AI read, counted in the month and the week', async () => {
    const { h, dispatcher, model, on, owner } = await setup({ starter: true });
    const { doc } = await uploaded(h, dispatcher, on);
    expect(model.calls).toHaveLength(1);
    expect(coffee(doc).suggestion).toMatchObject({ vendor: CLEAN });
    expect(await aiReads(h)).toBe(1);
    expect(await h.store.usage.weekCountOf(`user:${owner.userId}`, '2026-11-01', 'AI_READS')).toBe(1);
  });

  it('MUT-1647 S2: a Starter payer at the weekly cap: the step is skipped with reason cap, nothing sent, the event goes once', async () => {
    const { h, dispatcher, model, events, limitEvents, on, owner } = await setup({ starter: true });
    for (let i = 0; i < 3; i += 1) {
      await h.store.usage.record({ occurredAt: h.now(), month: T0.toISOString().slice(0, 7), subjectKey: `user:${owner.userId}`, actorUserId: null, organizationId: null, kind: 'AI_READ', detail: 'FILL', plan: 'starter', door: 'JOB', entityKey: `seed-${i}` }, 18, 3);
    }
    const { doc } = await uploaded(h, dispatcher, on);
    expect(model.calls).toHaveLength(0);
    expect(coffee(doc).suggestion.vendor).toBeUndefined();
    expect(events).toEqual([{ outcome: 'skipped', reason: 'cap', model: null, rows_sent: 0, filled_count: 0 }]);
    expect(limitEvents).toEqual([{ plan: 'starter', window: 'week' }]);
    await uploaded(h, dispatcher, on, 'again');
    expect(limitEvents).toHaveLength(1);
  });

  it('AC6: a failed call or an answer of the wrong shape counts nothing and the read is DONE as the rules read it', async () => {
    for (const answer of [
      () => {
        throw new AiReadError('timeout');
      },
      () => 'not the tool',
    ]) {
      const { h, dispatcher, events, on } = await setup({ answer });
      const { doc } = await uploaded(h, dispatcher, on);
      expect(['DONE', 'REVIEW']).toContain(doc.status);
      expect(coffee(doc).suggestion).toEqual({ choice: 'EXPENSE', reason: null });
      expect(await aiReads(h)).toBe(0);
      expect(events[0]).toMatchObject({ outcome: 'failed', rows_sent: 1, filled_count: 0 });
    }
  });

  it('logs carry ids and counts, never the statement’s text or the AI’s answer', async () => {
    const { h, dispatcher, lines, on } = await setup();
    await uploaded(h, dispatcher, on);
    const log = lines.join('\n');
    expect(log).toContain('"phase":"ai"');
    expect(log).not.toContain('Coffee shop');
    expect(log).not.toContain(CLEAN);
  });

  it('a row moved to another profile keeps the clean name, not the upload profile’s category', async () => {
    const { h, dispatcher, owner, on } = await setup();
    const res = await h.app.request('/v1/profiles', json({ name: 'Studio B', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { ...owner.auth, ...idem() }));
    const b = (await read(res)).id as string;
    const { id, doc } = await uploaded(h, dispatcher, on);
    const row = coffee(doc);
    const put = await h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices: [{ rowKey: row.rowKey, targetProfileId: b }] }, { ...on, 'if-match': String(doc.version) }, 'PUT'));
    expect(put.status, await put.clone().text()).toBe(200);
    const moved = coffee(await read(put));
    expect(moved.suggestion.vendor).toBe(CLEAN);
    expect(moved.suggestion.categoryId).toBeUndefined();
    expect(moved.suggestion.ai).toEqual(['vendor']);
  });
});
