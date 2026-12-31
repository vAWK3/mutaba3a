import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { businessOf, idem, issuingHarness, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-2768 (ADR-825): the vendor behind a bank card name, and the profile, category and match suggested for it.
 * Invented vendors, amounts and numbers.
 */
const MICROSOFT = 'MICROSOFT#G1417983 MSBILL.INFO';

function harness(rows: string[]) {
  const dispatcher = new InlineDispatcher();
  const text = { rows };
  const ocr: OcrClient = {
    read: async () =>
      ({ engine: 'pdf-text', lines: [], pages: 1, pageTotal: 1, pdfText: ['Statement date: 30/11/2026', 'Account ending in 9012 Currency: ILS', 'Date Description Amount Balance', 'Opening balance 5000.00', ...text.rows, 'Closing balance 0.00'].join('\n') }) as OcrResult,
  };
  const h = issuingHarness({ attachments: new MemoryAttachmentStorage(), attachmentUrlTtlSeconds: 600, receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } }, bankStatements: { dispatcher }, logger: pino({ level: 'silent' }) });
  return { h, dispatcher, text };
}

type On = Record<string, string>;
let files = 0;
const getRead = async (h: AccountantHarness, on: On, id: string) => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
const put = (h: AccountantHarness, on: On, id: string, version: number, choices: unknown[]) => h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices }, { ...on, 'if-match': String(version) }, 'PUT'));
const confirm = (h: AccountantHarness, on: On, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
const expenses = async (h: AccountantHarness, on: On) => ((await read(await h.app.request('/v1/expenses', { headers: on }))) as Loose).items as Loose[];
const spend = async (h: AccountantHarness, on: On, body: Record<string, unknown>) => {
  const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-10-02', currency: 'ILS', amount: '10.00', ...body }, { ...on, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)) as Loose;
};
const rowOf = (doc: Loose, description: string) => doc.reading.transactions.find((t: Loose) => t.description === description);

async function setup(rows: string[]) {
  const { h, dispatcher, text } = harness(rows);
  const owner = await person(h);
  const a = await businessOf(h, owner, 'Studio A');
  const b = await businessOf(h, owner, 'Studio B');
  const onA = owner.on(a);
  const open = async (on: On = onA): Promise<Loose> => {
    const res = await h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: new TextEncoder().encode(`%PDF-1.4\n% ${++files}\n%%EOF`) });
    const started = await read(res);
    await dispatcher.idle();
    return getRead(h, on, started.id);
  };
  return { h, owner, a, b, onA, onB: owner.on(b), open, text };
}

/** A paper on an expense, as a read receipt stores it. */
async function paper(h: AccountantHarness, organizationId: string, expenseId: string, suggested: Record<string, unknown>) {
  const receipts = (h.store as unknown as { expReceipts: Map<string, unknown> }).expReceipts;
  const id = `00000000-0000-4000-8000-${String(++files).padStart(12, '0')}`;
  receipts.set(id, { id, organizationId, expenseId, status: 'READY', deletedAt: null, documentKind: 'BILL', suggested, createdAt: new Date() });
}

const COFFEE = '02/11/2026 Blue Kettle -45.00 4955.00';
const CLOUD = `03/11/2026 ${MICROSOFT} -52.00 4903.00`;

describe('MUT-2768: the vendor behind a card name', () => {
  it('suggests the profile Microsoft was filed in, with why, and saves the clean name', async () => {
    const t = await setup([CLOUD]);
    await spend(t.h, t.onB, { vendor: 'Microsoft' });
    const doc = await t.open();
    const row = rowOf(doc, MICROSOFT);
    expect(row.suggestedProfileId).toBe(t.b);
    expect(row.suggestedProfile).toEqual({ id: t.b, reason: 'last', count: 1, number: null, sure: false });
    expect(row.suggestion.vendor).toBe('Microsoft');
    expect((await confirm(t.h, t.onA, doc.id)).status).toBe(200);
    expect(await expenses(t.h, t.onA)).toEqual([expect.objectContaining({ vendor: 'Microsoft' })]);
  });

  it('suggests the profile whose invoice carries the number the bank printed', async () => {
    const t = await setup([CLOUD]);
    const bill = await spend(t.h, t.onB, { vendor: 'Microsoft', amount: '99.00' });
    await spend(t.h, t.onA, { vendor: 'Microsoft', amount: '98.00' });
    await paper(t.h, t.b, bill.id, { documentNumber: { value: 'G1417983', confidence: 0.9 }, vendorName: { value: 'Microsoft', confidence: 0.9 } });
    const row = rowOf(await t.open(), MICROSOFT);
    expect(row.suggestedProfile).toEqual({ id: t.b, reason: 'sameNumber', count: null, number: 'G1417983', sure: true });
  });

  it('three profiles: speaks only when a signal is clear', async () => {
    const t = await setup([COFFEE]);
    const c = await businessOf(t.h, t.owner, 'Studio C');
    await spend(t.h, t.onB, { vendor: 'Blue Kettle', amount: '11.00' });
    await spend(t.h, t.owner.on(c), { vendor: 'Blue Kettle', amount: '12.00', occurredOn: '2026-10-03' });
    expect(rowOf(await t.open(), 'Blue Kettle').suggestedProfileId).toBeNull();
    await spend(t.h, t.onB, { vendor: 'Blue Kettle', amount: '45.00', occurredOn: '2026-09-02' });
    await spend(t.h, t.onB, { vendor: 'Blue Kettle', amount: '45.00', occurredOn: '2026-10-02' });
    expect(rowOf(await t.open(), 'Blue Kettle').suggestedProfile).toMatchObject({ id: t.b, reason: 'monthly', count: 2 });
  });

  it('marks a purchase already in another profile, links it there, and makes no second expense', async () => {
    const t = await setup([COFFEE]);
    const there = await spend(t.h, t.onB, { vendor: 'Blue Kettle', amount: '45.00', occurredOn: '2026-11-02' });
    const doc = await t.open();
    const row = rowOf(doc, 'Blue Kettle');
    expect(row.suggestion).toMatchObject({ choice: 'LINK', link: { kind: 'expense', id: there.id } });
    expect(row).toMatchObject({ profileId: t.b, suggestedProfileId: t.b, choice: null });
    expect(row.suggestedProfile.reason).toBe('alreadyIn');
    const res = await confirm(t.h, t.onA, doc.id);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).counts).toMatchObject({ addedExpense: 0, linked: 1 });
    expect(await expenses(t.h, t.onA)).toHaveLength(0);
    expect(await expenses(t.h, t.onB)).toHaveLength(1);
    const rows = await read(await t.h.app.request(`/v1/bank-statements/reads/${doc.id}/rows`, { headers: t.onA }));
    expect(rows.rows[0].record).toMatchObject({ id: there.id, profileId: t.b });
  });

  it('never replaces a choice the person made', async () => {
    const t = await setup([COFFEE]);
    await spend(t.h, t.onB, { vendor: 'Blue Kettle', amount: '45.00', occurredOn: '2026-11-02' });
    const doc = await t.open();
    const row = rowOf(doc, 'Blue Kettle');
    const saved = await read(await put(t.h, t.onA, doc.id, doc.version, [{ rowKey: row.rowKey, choice: 'EXPENSE' }]));
    expect(rowOf(saved, 'Blue Kettle').profileId).toBeUndefined();
    expect((await confirm(t.h, t.onA, doc.id)).status).toBe(200);
    expect(await expenses(t.h, t.onA)).toHaveLength(1);
  });

  it('keeps a found row in the upload’s profile once the person sends it back', async () => {
    const t = await setup([COFFEE]);
    await spend(t.h, t.onB, { vendor: 'Blue Kettle', amount: '45.00', occurredOn: '2026-11-02' });
    const doc = await t.open();
    const row = rowOf(doc, 'Blue Kettle');
    const saved = await read(await put(t.h, t.onA, doc.id, doc.version, [{ rowKey: row.rowKey, targetProfileId: t.a }]));
    expect(rowOf(saved, 'Blue Kettle').profileId).toBeUndefined();
    expect(rowOf(saved, 'Blue Kettle').suggestion.choice).toBe('EXPENSE');
    expect((await confirm(t.h, t.onA, doc.id)).status).toBe(200);
    expect(await expenses(t.h, t.onA)).toHaveLength(1);
  });

  it('never names a profile the person cannot write to, nor learns from another person', async () => {
    const t = await setup([CLOUD]);
    const stranger = await person(t.h);
    const theirs = await businessOf(t.h, stranger, 'Not mine');
    await spend(t.h, stranger.on(theirs), { vendor: 'Microsoft' });
    const row = rowOf(await t.open(), MICROSOFT);
    expect(row.suggestedProfileId).toBeNull();
    expect(row.profileId).toBeUndefined();
  });

  it('learns the name the person typed, for their next statement', async () => {
    const t = await setup(['02/11/2026 ZZQ HOLDINGS 4471920 -45.00 4955.00']);
    const doc = await t.open();
    const row = doc.reading.transactions[0];
    await put(t.h, t.onA, doc.id, doc.version, [{ rowKey: row.rowKey, choice: 'EXPENSE', description: 'Blue Kettle', targetProfileId: t.b }]);
    expect((await confirm(t.h, t.onA, doc.id)).status).toBe(200);
    t.text.rows = ['09/11/2026 ZZQ HOLDINGS 5582011 -31.00 4924.00'];
    const next = (await t.open()).reading.transactions[0];
    expect(next.suggestion.vendor).toBe('Blue Kettle');
    expect(next.suggestedProfileId).toBe(t.b);
  });

  it('learns a rename of an expense a statement made', async () => {
    const t = await setup(['02/11/2026 ZZQ HOLDINGS 4471920 -45.00 4955.00']);
    const doc = await t.open();
    expect((await confirm(t.h, t.onA, doc.id)).status).toBe(200);
    const [made] = await expenses(t.h, t.onA);
    const res = await t.h.app.request(`/v1/expenses/${made!.id}`, json({ vendor: 'Blue Kettle' }, { ...t.onA, 'if-match': String(made!.version) }, 'PATCH'));
    expect(res.status, await res.clone().text()).toBe(200);
    t.text.rows = ['09/11/2026 ZZQ HOLDINGS 5582011 -31.00 4924.00'];
    expect((await t.open()).reading.transactions[0].suggestion.vendor).toBe('Blue Kettle');
  });

  it('opens the statement without suggestions when the history read fails', async () => {
    const t = await setup([CLOUD]);
    await spend(t.h, t.onB, { vendor: 'Microsoft' });
    t.h.store.vendorAliases.listOf = async () => Promise.reject(new Error('down'));
    const row = rowOf(await t.open(), MICROSOFT);
    expect(row.suggestedProfileId).toBeNull();
    expect(row.suggestion.choice).toBe('EXPENSE');
  });
});
