import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { sessionClaimKey } from '../idempotency.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, setIssuesElsewhere, shared, signedIn, type AccountantHarness, type Loose } from './helpers/accountants.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1135 (epic MUT-790): Confirm writes a reviewed statement to the books in one transaction, Undo takes it back while
 * untouched, and Needs receipt lists what is left. The English bank fixture: a coffee (money out, USD), a refund (money
 * in), a card payment (SKIP cardTotal), and a row whose sign can't be read (SKIP sign).
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

class TextOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: englishBankText().pdfText ?? null, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

function harness() {
  const dispatcher = new InlineDispatcher();
  const storage = new MemoryAttachmentStorage();
  const h = issuingHarness({
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new TextOcr(), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'silent' }),
  });
  return { h, dispatcher, storage };
}

const upload = (h: AccountantHarness, on: Record<string, string>, tag: string) =>
  h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) });
const getRead = async (h: AccountantHarness, on: Record<string, string>, id: string) => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
const confirm = (h: AccountantHarness, on: Record<string, string>, id: string, key = idem()) => h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: { ...on, ...key } });
const undo = (h: AccountantHarness, on: Record<string, string>, id: string, key = idem()) => h.app.request(`/v1/bank-statements/reads/${id}/confirm/undo`, { method: 'POST', headers: { ...on, ...key } });
const needsReceipt = async (h: AccountantHarness, on: Record<string, string>, query = '') => h.app.request(`/v1/expenses/needs-receipt${query}`, { headers: on });
const expenses = async (h: AccountantHarness, on: Record<string, string>) => ((await read(await h.app.request('/v1/expenses', { headers: on }))) as Loose).items as Loose[];

async function opened() {
  const { h, dispatcher, storage } = harness();
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const started = await read(await upload(h, on, 'a'));
  await dispatcher.idle();
  const doc: Loose = await getRead(h, on, started.id);
  return { h, owner, profileId, on, id: started.id as string, doc, storage };
}

const rowOf = (doc: Loose, description: string) => doc.reading.transactions.find((t: Loose) => t.description === description);

describe('confirm (MUT-1135 AC1–AC5)', () => {
  it('writes each row as suggested, answers counts only, keeps the file (ADR-510), and the read is CONFIRMED', async () => {
    const { h, on, id, storage, profileId } = await opened();
    expect(storage.objects.size).toBe(1);
    const res = await confirm(h, on, id);
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body).toEqual({ readId: id, confirmId: expect.any(String), status: 'CONFIRMED', statementMonth: '2026-11', counts: { addedExpense: 1, addedIncome: 1, linked: 0, skipped: 2, duplicates: 0 } });
    // Counts only: nothing the statement says.
    expect(JSON.stringify(body)).not.toMatch(/Coffee|Refund|(?<![\w-])450(?![\w-])|4\.50/);
    expect(storage.objects.size).toBe(1);
    const doc = await getRead(h, on, id);
    expect(doc.status).toBe('CONFIRMED');
    const [coffee] = await expenses(h, on);
    // The bank's amount and currency, never converted (ADR-004).
    expect(coffee).toMatchObject({ vendor: 'Coffee shop', amount: '4.50', currency: 'USD', captureSource: 'statement', occurredOn: '2026-11-02' });
    const income = (await (h.store as MemoryLedgerStore).payments.list(profileId, { status: 'POSTED' }, { limit: 10, cursor: null })).items;
    expect(income).toEqual([expect.objectContaining({ origin: 'CAPTURE', captureSource: 'statement', method: 'BANK', notes: 'Refund from store', statementConfirmId: body.confirmId })]);
  });

  it('a replay with the same Idempotency-Key answers the same counts and writes nothing; another key is 409 ALREADY_CONFIRMED', async () => {
    const { h, on, id } = await opened();
    const key = idem();
    const first = await read(await confirm(h, on, id, key));
    const replay = await confirm(h, on, id, key);
    expect(replay.status).toBe(200);
    expect(replay.headers.get('idempotent-replayed')).toBe('true');
    expect(await read(replay)).toEqual(first);
    const other = await confirm(h, on, id);
    expect(other.status).toBe(409);
    expect((await read(other)).error.details.reason).toBe('ALREADY_CONFIRMED');
    expect(await expenses(h, on)).toHaveLength(1);
  });

  it('a retry of the same request after its claim was released answers the stored counts, not a second Confirm', async () => {
    const { h, owner, on, id, profileId } = await opened();
    const key = idem();
    const first = await read(await confirm(h, on, id, key));
    // As after a 5xx: the claim is released, the Confirm committed.
    await (h.store as MemoryLedgerStore).idempotency.fail({ organizationId: profileId, key: sessionClaimKey(owner.userId, key['idempotency-key']), at: h.now() });
    const retry = await confirm(h, on, id, key);
    expect(retry.status).toBe(200);
    expect(retry.headers.get('idempotent-replayed')).toBeNull();
    expect(await read(retry)).toEqual(first);
    expect(await expenses(h, on)).toHaveLength(1);
  });

  it('the rows it took are duplicates on the same statement read again (row keys)', async () => {
    const { h, on, id } = await opened();
    await confirm(h, on, id);
    const doc = await getRead(h, on, id);
    expect(rowOf(doc, 'Coffee shop').suggestion).toEqual({ choice: 'SKIP', reason: 'dup', statementMonth: '2026-11' });
    expect(doc.reading.undecided[0].suggestion.reason).toBe('dup');
  });

  it('the person’s choices win: a LINK marks the expense and attaches nothing; a skipped row writes nothing but its key', async () => {
    const { h, on, id } = await harnessWithExpense();
    const doc = await getRead(h, on, id);
    const coffee = rowOf(doc, 'Coffee shop');
    const refund = rowOf(doc, 'Refund from store');
    expect(coffee.suggestion.choice).toBe('LINK');
    const saved = await h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices: [{ rowKey: refund.rowKey, choice: 'SKIP' }] }, { ...on, 'if-match': String(doc.version) }, 'PUT'));
    expect(saved.status).toBe(200);
    const body = await read(await confirm(h, on, id));
    expect(body.counts).toEqual({ addedExpense: 0, addedIncome: 0, linked: 1, skipped: 3, duplicates: 0 });
    const list = await expenses(h, on);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: coffee.suggestion.link.id, version: 1 });
  });

  it('a read still reading is 409 STATEMENT_NOT_READY; another profile’s is 404; it needs an Idempotency-Key', async () => {
    const { h, owner, on, id, profileId } = await opened();
    await (h.store as MemoryLedgerStore).bankStatementReads.create({ id: '00000000-0000-4000-8000-0000000000bb', organizationId: profileId, uploadedByUserId: owner.userId, storageKey: 'k', fileSha256: 'f'.repeat(64), mimeType: 'application/pdf', sizeBytes: 1, expiresAt: new Date('2027-01-01T00:00:00Z'), at: h.now() });
    const pending = await confirm(h, on, '00000000-0000-4000-8000-0000000000bb');
    expect(pending.status).toBe(409);
    expect((await read(pending)).error.details.reason).toBe('STATEMENT_NOT_READY');
    const other = owner.on(await businessOf(h, owner, 'Second'));
    expect((await confirm(h, other, id)).status).toBe(404);
    const noKey = await h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: on });
    expect([400, 422]).toContain(noKey.status);
    expect((await getRead(h, on, id)).status).toBe('DONE');
  });

  it('a category chosen and gone since refuses the Confirm, writing nothing', async () => {
    const { h, on, id, doc, profileId } = await opened();
    const store = h.store as MemoryLedgerStore;
    const category = await store.expenseCategories.create(profileId, { name: 'Coffee', color: null }, h.now());
    const coffee = rowOf(doc, 'Coffee shop');
    expect((await h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices: [{ rowKey: coffee.rowKey, choice: 'EXPENSE', categoryId: category.id }] }, { ...on, 'if-match': String(doc.version) }, 'PUT'))).status).toBe(200);
    // Gone from under the choice (a profile type change deletes categories, MUT-182).
    (store as unknown as { expCats: Map<string, unknown> }).expCats.delete(category.id);
    const res = await confirm(h, on, id);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('CATEGORY_NOT_FOUND');
    expect((await store.bankStatementReads.get(profileId, id))!.status).toBe('REVIEW');
    expect(await expenses(h, on)).toHaveLength(0);
  });
});

describe('undo (MUT-1135 AC6)', () => {
  it('takes back exactly what Confirm wrote and puts the read back in REVIEW with its choices; then it can be confirmed again', async () => {
    const { h, on, id, doc, profileId } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    await h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices: [{ rowKey: coffee.rowKey, choice: 'EXPENSE', description: 'Morning coffee' }] }, { ...on, 'if-match': String(doc.version) }, 'PUT'));
    await confirm(h, on, id);
    expect(await expenses(h, on)).toHaveLength(1);
    const res = await undo(h, on, id);
    expect(res.status, await res.clone().text()).toBe(200);
    const back = await read(res);
    expect(back.status).toBe('REVIEW');
    expect(rowOf(back, 'Coffee shop').choice).toMatchObject({ choice: 'EXPENSE', description: 'Morning coffee' });
    // No longer a duplicate: its key went with the Undo.
    expect(rowOf(back, 'Coffee shop').suggestion.reason).toBeNull();
    expect(await expenses(h, on)).toHaveLength(0);
    const audit = (h.store as MemoryLedgerStore).audit;
    const rows = await audit.listByOrganization(profileId, 50);
    expect(rows.filter((r) => r.action === 'bank_statement.confirm_undone')).toHaveLength(1);
    expect(rows.filter((r) => r.action === 'bank_statement.confirmed')).toHaveLength(1);
    expect(rows.find((r) => r.action === 'bank_statement.confirmed')!.actorId).toBeTruthy();
    const again = await undo(h, on, id);
    expect(again.status).toBe(409);
    expect((await read(again)).error.details.reason).toBe('STATEMENT_NOT_CONFIRMED');
    expect((await confirm(h, on, id)).status).toBe(200);
    expect(await expenses(h, on)).toHaveLength(1);
  });

  it('is refused once an entry it made was edited: 409 UNDO_TOO_LATE, nothing changes', async () => {
    const { h, on, id } = await opened();
    await confirm(h, on, id);
    const [coffee] = await expenses(h, on);
    const edited = await h.app.request(`/v1/expenses/${coffee.id}`, json({ title: 'Team coffee' }, { ...on, 'if-match': String(coffee.version) }, 'PATCH'));
    expect(edited.status, await edited.clone().text()).toBe(200);
    const res = await undo(h, on, id);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('UNDO_TOO_LATE');
    expect((await getRead(h, on, id)).status).toBe('CONFIRMED');
    expect(await expenses(h, on)).toHaveLength(1);
  });

  it('is refused once an expense it made is marked No receipt', async () => {
    const { h, on, id } = await opened();
    await confirm(h, on, id);
    const [coffee] = await expenses(h, on);
    expect((await h.app.request(`/v1/expenses/${coffee.id}/receipt-waived`, json({ waived: true }, on))).status).toBe(200);
    expect((await read(await undo(h, on, id))).error.details.reason).toBe('UNDO_TOO_LATE');
  });
});

describe('needs receipt (MUT-1135 AC7)', () => {
  it('lists the statement’s expenses by month and, where invoicing is off, its income as needsInvoice; No receipt takes one off and back', async () => {
    const { h, on, id } = await opened();
    await confirm(h, on, id);
    const res = await needsReceipt(h, on);
    expect(res.status, await res.clone().text()).toBe(200);
    const page: Loose = await read(res);
    expect(page.groups).toHaveLength(1);
    expect(page.groups[0]).toMatchObject({ statementMonth: '2026-11', items: [expect.objectContaining({ vendor: 'Coffee shop', captureSource: 'statement' })] });
    expect(page.needsInvoice).toEqual([expect.objectContaining({ currency: expect.any(String), statementMonth: '2026-11', notes: 'Refund from store' })]);
    expect(page.nextCursor).toBeNull();
    const coffeeId = page.groups[0].items[0].id;
    const waived = await h.app.request(`/v1/expenses/${coffeeId}/receipt-waived`, json({ waived: true }, on));
    expect(await read(waived)).toMatchObject({ id: coffeeId, receiptWaived: true, version: 2 });
    expect(((await read(await needsReceipt(h, on))) as Loose).groups).toEqual([]);
    await h.app.request(`/v1/expenses/${coffeeId}/receipt-waived`, json({ waived: false }, on));
    expect(((await read(await needsReceipt(h, on))) as Loose).groups[0].items).toHaveLength(1);
    expect((await h.app.request(`/v1/expenses/00000000-0000-4000-8000-000000000001/receipt-waived`, json({ waived: true }, on))).status).toBe(404);
    expect((await needsReceipt(h, on, '?cursor=nope')).status).toBe(422);
  });

  it('T32 (MUT-1296): with invoicing on, needsInvoice lists the income while the profile issues elsewhere, null when off', async () => {
    const { h, owner, profileId, on, id } = await opened();
    expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
    await confirm(h, on, id);
    expect(((await read(await needsReceipt(h, on))) as Loose).needsInvoice).toBeNull();
    await setIssuesElsewhere(h, owner, profileId, true);
    expect(((await read(await needsReceipt(h, on))) as Loose).needsInvoice).toEqual([expect.objectContaining({ notes: 'Refund from store' })]);
  });

  it('MUT-1651 (ADR-497, D3): a hand-entered expense on a business profile is listed too, under the month of its date', async () => {
    const { h, on } = await opened();
    expect((await h.app.request('/v1/expenses', json({ amount: '4.50', currency: 'USD', occurredOn: '2026-11-03', title: 'Mine' }, { ...on, ...idem() }))).status).toBe(201);
    const groups = ((await read(await needsReceipt(h, on))) as Loose).groups;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ statementMonth: '2026-11', items: [expect.objectContaining({ title: 'Mine' })] });
  });
});

describe('who may (MUT-1135 AC8)', () => {
  it('a firm’s bookkeeper confirms and undoes; its submitter can do nothing here', async () => {
    const { h, dispatcher } = harness();
    const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))) as { id: string };
    const member = async (name: string) => {
      const email = `${name}@firm.ps`;
      const created = await provisionUser(h.app, { email, displayName: name, organizationId: firm.id, locale: 'en' });
      return signedIn(h, email, created.password as string, created.user.id as string, created.personalProfile.id as string);
    };
    const rana = await member('rana');
    const lina = await member('lina');
    const omar = await member('omar');
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${omar.userId}/role`, json({ role: 'SUBMITTER' }, ADMIN, 'PUT'))).status).toBe(200);
    expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${lina.userId}/role`, json({ role: 'BOOKKEEPER' }, ADMIN, 'PUT'))).status).toBe(200);
    const started = await read(await upload(h, rana.on(firm.id), 'firm'));
    await dispatcher.idle();

    for (const res of [await confirm(h, omar.on(firm.id), started.id), await undo(h, omar.on(firm.id), started.id), await needsReceipt(h, omar.on(firm.id)), await h.app.request(`/v1/expenses/00000000-0000-4000-8000-000000000001/receipt-waived`, json({ waived: true }, omar.on(firm.id)))]) {
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('ROLE_NOT_PERMITTED');
    }
    const done = await confirm(h, lina.on(firm.id), started.id);
    expect(done.status, await done.clone().text()).toBe(200);
    const audit = await (h.store as MemoryLedgerStore).audit.listByOrganization(firm.id, 50);
    expect(audit.find((r) => r.action === 'bank_statement.confirmed')).toMatchObject({ actorId: lina.userId });
    expect(audit.filter((r) => r.action === 'expense.created' && r.actorId === lina.userId)).toHaveLength(1);
    expect((await undo(h, lina.on(firm.id), started.id)).status).toBe(200);
  });

  it('an accountant reads Needs receipt and can’t confirm, undo or mark: 403 READ_ONLY_PROFILE', async () => {
    const { h, owner, profileId, on, id } = await opened();
    const accountant = await shared(h, owner, profileId);
    const as = accountant.on(profileId);
    const refused = await confirm(h, as, id);
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('READ_ONLY_PROFILE');
    await confirm(h, on, id);
    expect((await needsReceipt(h, as)).status).toBe(200);
    const [coffee] = await expenses(h, on);
    for (const res of [await undo(h, as, id), await h.app.request(`/v1/expenses/${coffee.id}/receipt-waived`, json({ waived: true }, as))]) {
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('READ_ONLY_PROFILE');
    }
    expect((await getRead(h, on, id)).status).toBe('CONFIRMED');
  });

  it('counts against no plan cap: Confirm records no usage (the read was counted once, at upload)', async () => {
    const { h, on, id } = await opened();
    const usage = (h.store as MemoryLedgerStore).usage;
    const before = usage.allEvents();
    expect(before.filter((e) => e.kind === 'SCAN')).toHaveLength(1);
    await confirm(h, on, id);
    expect(usage.allEvents()).toEqual(before);
  });
});

/** An owner with a business profile, an expense that is the coffee, and the statement read. */
async function harnessWithExpense() {
  const { h, dispatcher } = harness();
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const res = await h.app.request('/v1/expenses', json({ amount: '4.50', currency: 'USD', occurredOn: '2026-11-03', title: 'Coffee shop', vendor: 'Coffee shop' }, { ...on, ...idem() }));
  expect(res.status).toBe(201);
  const started = await read(await upload(h, on, 'a'));
  await dispatcher.idle();
  return { h, on, id: started.id as string };
}

describe('a confirmed statement opened again (MUT-2550)', () => {
  const rowsOfRead = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/rows`, { headers: on });

  it('answers every row with what Confirm did and the record it became; an accountant reads it', async () => {
    const { h, owner, on, id, profileId } = await opened();
    const before = await rowsOfRead(h, on, id);
    expect(before.status).toBe(409);
    expect((await read(before)).error.details.reason).toBe('STATEMENT_NOT_CONFIRMED');
    await confirm(h, on, id);
    const res = await rowsOfRead(h, on, id);
    expect(res.status, await res.clone().text()).toBe(200);
    const { rows } = (await read(res)) as Loose;
    expect(rows).toHaveLength(4);
    const [coffee] = await expenses(h, on);
    expect(rows.find((r: Loose) => r.description === 'Coffee shop')).toMatchObject({
      outcome: 'expense', amountMinor: '-450', currency: 'USD',
      record: { kind: 'expense', id: coffee.id, profileId, amountMinor: '450', currency: 'USD', name: 'Coffee shop' },
    });
    expect(rows.find((r: Loose) => r.description === 'Refund from store')).toMatchObject({ outcome: 'income', record: { kind: 'income' } });
    expect(rows.filter((r: Loose) => r.outcome === 'skip').map((r: Loose) => r.record)).toEqual([null, null]);

    // An accountant reads the statement; an expense their books don't show (no receipt) is not named.
    const accountant = await shared(h, owner, profileId);
    const theirs = (await read(await rowsOfRead(h, accountant.on(profileId), id))) as Loose;
    expect(theirs.rows.find((r: Loose) => r.description === 'Coffee shop')).toMatchObject({ outcome: 'expense', record: null });
    expect(theirs.rows.find((r: Loose) => r.description === 'Refund from store').record.kind).toBe('income');

    // Deleted since: the row stays, with no record.
    await h.app.request(`/v1/expenses/${coffee.id}`, { method: 'DELETE', headers: { ...on, 'if-match': String(coffee.version) } });
    const after = (await read(await rowsOfRead(h, on, id))) as Loose;
    expect(after.rows.find((r: Loose) => r.description === 'Coffee shop')).toMatchObject({ outcome: 'expense', record: null });
  });

  it('another profile’s statement is 404', async () => {
    const { h, owner, id } = await opened();
    const other = owner.on(await businessOf(h, owner, 'Second'));
    expect((await rowsOfRead(h, other, id)).status).toBe(404);
  });
});
