import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-1358 (epic MUT-1369, ADR-504): one statement upload, each row to the profile it belongs to. The English bank
 * fixture: a coffee (money out, USD, 2026-11-02), a refund (money in), a card payment (SKIP cardTotal), and a row whose
 * sign can't be read (SKIP sign).
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

class TextOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: englishBankText().pdfText ?? null, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

function harness() {
  const dispatcher = new InlineDispatcher();
  const h = issuingHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new TextOcr(), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'silent' }),
  });
  return { h, dispatcher };
}

const upload = (h: AccountantHarness, on: Record<string, string>, tag: string) => h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) });
const getRead = async (h: AccountantHarness, on: Record<string, string>, id: string) => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
const put = (h: AccountantHarness, on: Record<string, string>, id: string, version: number, choices: unknown[]) =>
  h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices }, { ...on, 'if-match': String(version) }, 'PUT'));
const confirm = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
const undo = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm/undo`, { method: 'POST', headers: { ...on, ...idem() } });
const expenses = async (h: AccountantHarness, on: Record<string, string>) => ((await read(await h.app.request('/v1/expenses', { headers: on }))) as Loose).items as Loose[];
const rowOf = (doc: Loose, description: string) => doc.reading.transactions.find((t: Loose) => t.description === description);

/** An owner with two businesses, a statement uploaded and read in A. */
async function opened() {
  const { h, dispatcher } = harness();
  const owner = await person(h);
  const a = await businessOf(h, owner, 'Studio A');
  const b = await businessOf(h, owner, 'Studio B');
  const onA = owner.on(a);
  const started = await read(await upload(h, onA, 'split'));
  await dispatcher.idle();
  const doc: Loose = await getRead(h, onA, started.id);
  return { h, dispatcher, owner, a, b, onA, onB: owner.on(b), id: started.id as string, doc };
}

describe('profile per row (MUT-1358)', () => {
  it('lists the profiles a row may go to: this one and the others where the person writes expenses', async () => {
    const { doc, a, b } = await opened();
    // The person's own profile, too: it is where they write expenses as well.
    expect(doc.targets.map((t: Loose) => t.id)).toEqual(expect.arrayContaining([a, b]));
    expect(doc.targets[0].id).toBe(a);
    expect(doc.targets).toHaveLength(3);
    expect(doc.targets.find((t: Loose) => t.id === b).name).toBe('Studio B');
    expect(rowOf(doc, 'Coffee shop').choice).toBeNull();
    expect(rowOf(doc, 'Coffee shop').suggestedProfileId).toBeNull();
  });

  it('AC1: a row targeted to B is confirmed into B (captureSource statement); uploading the file later in B shows it already in the books', async () => {
    const { h, dispatcher, onA, onB, id, doc, a, b } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    const saved = await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', targetProfileId: b }]);
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(rowOf(await read(saved), 'Coffee shop').choice).toMatchObject({ choice: 'EXPENSE', targetProfileId: b });
    const res = await confirm(h, onA, id);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body.counts).toMatchObject({ addedExpense: 1, addedIncome: 1, skipped: 2 });
    expect(body.counts.profiles).toEqual(expect.arrayContaining([
      { profileId: a, addedExpense: 0, addedIncome: 1, linked: 0, skipped: 2 },
      { profileId: b, addedExpense: 1, addedIncome: 0, linked: 0, skipped: 0 },
    ]));
    expect(await expenses(h, onA)).toHaveLength(0);
    expect(await expenses(h, onB)).toEqual([expect.objectContaining({ vendor: 'Coffee shop', amount: '4.50', currency: 'USD', captureSource: 'statement' })]);
    // The same file uploaded in B: that row is already in B's books.
    const again = await read(await upload(h, onB, 'split'));
    await dispatcher.idle();
    const inB: Loose = await getRead(h, onB, again.id);
    expect(rowOf(inB, 'Coffee shop').suggestion).toEqual({ choice: 'SKIP', reason: 'dup', statementMonth: '2026-11' });
  });

  it('AC2: a target the person cannot write to is refused and nothing is stored', async () => {
    const { h, onA, id, doc } = await opened();
    const stranger = await person(h);
    const theirs = await businessOf(h, stranger, 'Not mine');
    const coffee = rowOf(doc, 'Coffee shop');
    const res = await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', targetProfileId: theirs }]);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('TARGET_NOT_ALLOWED');
    expect(rowOf(await getRead(h, onA, id), 'Coffee shop').choice).toBeNull();
  });

  it('AC2: an accountant’s read-only book is not a target', async () => {
    const { h, dispatcher } = harness();
    const owner = await person(h);
    const mine = await businessOf(h, owner, 'Mine');
    const accountant = await person(h);
    const clientBook = await businessOf(h, owner, 'Client book');
    await shared(h, owner, clientBook, accountant);
    const on = accountant.on(mine);
    void on;
    void dispatcher;
    // The accountant has the shared book but cannot write expenses in it: it is not among their targets.
    const own = await businessOf(h, accountant, 'Own');
    const started = await read(await upload(h, accountant.on(own), 'acct'));
    await dispatcher.idle();
    const doc = await getRead(h, accountant.on(own), started.id);
    expect(doc.targets.map((t: Loose) => t.id)).not.toContain(clientBook);
  });

  it('AC3: a closed month in any target refuses the whole Confirm; nothing is written anywhere', async () => {
    const { h, onA, onB, id, doc, b } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', targetProfileId: b }]);
    (h.store as unknown as { orgs: Map<string, { closedThroughMonth?: string | null }> }).orgs.get(b)!.closedThroughMonth = '2026-11';
    const res = await confirm(h, onA, id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('PERIOD_CLOSED');
    expect(await expenses(h, onA)).toHaveLength(0);
    expect(await expenses(h, onB)).toHaveLength(0);
    expect((await getRead(h, onA, id)).status).toBe('REVIEW');
  });

  it('AC4: Undo removes the entries in every profile, or none (409 UNDO_TOO_LATE)', async () => {
    const { h, onA, onB, id, doc, b } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', targetProfileId: b }]);
    await confirm(h, onA, id);
    const [inB] = await expenses(h, onB);
    // Touched in B: the whole Undo is refused, A's income stays too.
    const edited = await h.app.request(`/v1/expenses/${inB.id}`, json({ title: 'Edited' }, { ...onB, 'if-match': String(inB.version) }, 'PATCH'));
    expect(edited.status).toBe(200);
    const late = await undo(h, onA, id);
    expect(late.status).toBe(409);
    expect((await read(late)).error.details.reason).toBe('UNDO_TOO_LATE');
    expect(await expenses(h, onB)).toHaveLength(1);
    expect((await getRead(h, onA, id)).status).toBe('CONFIRMED');
  });

  it('AC4: Undo of an untouched Confirm takes back every profile’s entries and the row keys; the audit row of each entry is in its own profile', async () => {
    const { h, onA, onB, id, doc, a, b } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', targetProfileId: b }]);
    await confirm(h, onA, id);
    const store = h.store as MemoryLedgerStore;
    expect((await store.audit.listByOrganization(b, 50)).map((r) => r.action)).toContain('expense.created');
    expect((await store.audit.listByOrganization(a, 50)).map((r) => r.action)).not.toContain('expense.created');
    const res = await undo(h, onA, id);
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await expenses(h, onB)).toHaveLength(0);
    const back = await read(res);
    expect(back.status).toBe('REVIEW');
    expect(rowOf(back, 'Coffee shop').choice).toMatchObject({ targetProfileId: b });
    expect(rowOf(back, 'Coffee shop').suggestion.reason).toBeNull();
    expect((await store.audit.listByOrganization(b, 50)).map((r) => r.action)).toContain('expense.deleted');
  });

  it('AC5: exactly one scan is metered, to the upload’s profile', async () => {
    const { h, onA, id, doc, b } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', targetProfileId: b }]);
    const usage = (h.store as MemoryLedgerStore).usage;
    const before = usage.allEvents();
    expect(before.filter((e) => e.kind === 'SCAN')).toHaveLength(1);
    await confirm(h, onA, id);
    expect(usage.allEvents()).toEqual(before);
  });

  it('suggests the profile this vendor was filed in, from the person’s own history only', async () => {
    const { h, onA, onB, doc, id, owner } = await opened();
    void owner;
    expect(rowOf(doc, 'Coffee shop').suggestedProfileId).toBeNull();
    const made = await h.app.request('/v1/expenses', json({ amount: '9.00', currency: 'ILS', occurredOn: '2026-10-01', title: 'Coffee', vendor: 'Coffee shop' }, { ...onB, ...idem() }));
    expect(made.status, await made.clone().text()).toBe(201);
    const suggested = await getRead(h, onA, id);
    const b = suggested.targets.find((t: Loose) => t.name === 'Studio B').id;
    expect(rowOf(suggested, 'Coffee shop').suggestedProfileId).toBe(b);
    // Filed in both: no suggestion.
    await h.app.request('/v1/expenses', json({ amount: '9.00', currency: 'ILS', occurredOn: '2026-10-02', title: 'Coffee', vendor: 'Coffee shop' }, { ...onA, ...idem() }));
    expect(rowOf(await getRead(h, onA, id), 'Coffee shop').suggestedProfileId).toBeNull();
  });

  it('matches are computed against the row’s target: an expense in B links the untouched row there (MUT-2768), and the chosen target keeps it', async () => {
    const { h, onA, onB, id, doc, b } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    const made = await h.app.request('/v1/expenses', json({ amount: '4.50', currency: 'USD', occurredOn: '2026-11-02', title: 'Coffee', vendor: 'Coffee shop' }, { ...onB, ...idem() }));
    expect(made.status, await made.clone().text()).toBe(201);
    expect(rowOf(await getRead(h, onA, id), 'Coffee shop')).toMatchObject({ suggestion: { choice: 'LINK' }, profileId: b, choice: null });
    const moved = await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, targetProfileId: b }]);
    expect(moved.status, await moved.clone().text()).toBe(200);
    const row = rowOf(await read(moved), 'Coffee shop');
    expect(row.choice).toMatchObject({ choice: null, targetProfileId: b });
    expect(row.suggestion.choice).toBe('LINK');
    const body = await read(await confirm(h, onA, id));
    expect(body.counts.profiles).toEqual(expect.arrayContaining([expect.objectContaining({ profileId: b, linked: 1 })]));
    expect(await expenses(h, onB)).toHaveLength(1);
  });

  it('a category of another profile is refused for a row going to B; sending the row back to the upload’s profile clears it', async () => {
    const { h, onA, id, doc, a, b } = await opened();
    const store = h.store as MemoryLedgerStore;
    const catA = await store.expenseCategories.create(a, { name: 'Coffee', color: null }, h.now());
    const coffee = rowOf(doc, 'Coffee shop');
    const refused = await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE', categoryId: catA.id, targetProfileId: b }]);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('CATEGORY_NOT_FOUND');
    const moved = await put(h, onA, id, doc.version, [{ rowKey: coffee.rowKey, targetProfileId: b }]);
    const back = await put(h, onA, id, (await read(moved)).version, [{ rowKey: coffee.rowKey, targetProfileId: a }]);
    expect(back.status).toBe(200);
    expect(rowOf(await read(back), 'Coffee shop').choice).toBeNull();
  });

  it('a client that sends no targetProfileId behaves exactly as before: everything is written to the upload’s profile', async () => {
    const { h, onA, onB, id } = await opened();
    const body = await read(await confirm(h, onA, id));
    expect(body.counts).toEqual({ addedExpense: 1, addedIncome: 1, linked: 0, skipped: 2, duplicates: 0 });
    expect(await expenses(h, onA)).toHaveLength(1);
    expect(await expenses(h, onB)).toHaveLength(0);
  });
});
