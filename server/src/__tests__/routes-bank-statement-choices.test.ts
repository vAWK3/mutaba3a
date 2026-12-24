import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import { rowKeyHash } from '../bank-statements/suggest.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read, shared, signedIn, type AccountantHarness, type Loose } from './helpers/accountants.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-792 (epic MUT-790): a statement read comes back with a suggestion, its matches and the person's choice for every
 * row; the choices are stored server-side. Nothing is written to the books. The text layer is the English bank fixture:
 * a coffee (money out), a refund (in), a card payment (out), and a row whose sign can't be read.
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

const upload = (h: AccountantHarness, on: Record<string, string>, tag: string) =>
  h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) });
const getRead = async (h: AccountantHarness, on: Record<string, string>, id: string) => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
const putChoices = (h: AccountantHarness, on: Record<string, string>, id: string, version: number | string, choices: unknown[]) =>
  h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices }, { ...on, 'if-match': String(version) }, 'PUT'));

/** An owner with a business profile and a statement already read. */
async function opened(options: { expense?: boolean } = {}) {
  const { h, dispatcher } = harness();
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  if (options.expense) {
    const res = await h.app.request('/v1/expenses', json({ amount: '4.50', currency: 'USD', occurredOn: '2026-11-03', title: 'Coffee shop', vendor: 'Coffee shop' }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
  }
  const started = await read(await upload(h, on, 'a'));
  await dispatcher.idle();
  const doc: Loose = await getRead(h, on, started.id);
  return { h, owner, profileId, on, id: started.id as string, doc };
}

const rowOf = (doc: Loose, description: string) => doc.reading.transactions.find((t: Loose) => t.description === description);

describe('suggestions on a read (MUT-792 AC1, AC2)', () => {
  it('every row has a suggestion, its matches and no choice yet; the unsigned row is undecided and suggested SKIP sign', async () => {
    const { doc } = await opened();
    expect(doc).toMatchObject({ status: 'DONE', version: expect.any(Number) });
    expect(doc.reading.unreadable).toEqual([]);
    expect(rowOf(doc, 'Coffee shop')).toMatchObject({ suggestion: { choice: 'EXPENSE', reason: null }, matches: [], choice: null });
    expect(rowOf(doc, 'Refund from store')).toMatchObject({ suggestion: { choice: 'INCOME', reason: null }, choice: null });
    expect(rowOf(doc, 'Card payment')).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'cardTotal' } });
    expect(doc.reading.undecided).toHaveLength(1);
    expect(doc.reading.undecided[0]).toMatchObject({ date: '2026-11-04', description: 'Mystery', amountMinor: '1000', currency: 'USD', suggestion: { choice: 'SKIP', reason: 'sign' }, matches: [], choice: null });
  });

  it('a row that is the same purchase as an entry is suggested LINK to it, with the match listed', async () => {
    const { doc } = await opened({ expense: true });
    const coffee = rowOf(doc, 'Coffee shop');
    expect(coffee.suggestion).toMatchObject({ choice: 'LINK', reason: 'match', link: { kind: 'expense', id: expect.any(String) } });
    expect(coffee.matches).toHaveLength(1);
    expect(coffee.matches[0]).toMatchObject({ id: coffee.suggestion.link.id, daysApart: 1, vendorMatch: 'similar', vendor: 'Coffee shop' });
  });

  it('nothing is written: the profile still has only the one expense', async () => {
    const { h, on } = await opened({ expense: true });
    const list: Loose = await read(await h.app.request('/v1/expenses', { headers: on }));
    expect(list.items).toHaveLength(1);
  });

  it('a row already taken from an earlier statement is SKIP dup with that statement’s month (AC2, AC5)', async () => {
    const { h, on, profileId, id, doc } = await opened();
    const row = rowOf(doc, 'Coffee shop');
    await (h.store as MemoryLedgerStore).bankStatementReads.recordRowKeys(profileId, [{ rowKeySha256: rowKeyHash(row.rowKey), statementMonth: '2026-10', entryKind: 'expense', entryId: null }], h.now());
    const again = await getRead(h, on, id);
    expect(rowOf(again, 'Coffee shop').suggestion).toEqual({ choice: 'SKIP', reason: 'dup', statementMonth: '2026-10' });
    // A re-upload of the file is the same read (ADR-362 d6): its rows come back as duplicates too.
    const second = await upload(h, on, 'a');
    expect(second.status).toBe(200);
    expect(rowOf(await read(second), 'Coffee shop').suggestion.reason).toBe('dup');
  });
});

describe('storing choices (MUT-792 AC4, AC5)', () => {
  it('stores a batch, moves DONE to REVIEW, bumps the version, and the choice wins over the suggestion', async () => {
    const { h, on, id, doc } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    const mystery = doc.reading.undecided[0];
    const res = await putChoices(h, on, id, doc.version, [
      { rowKey: coffee.rowKey, choice: 'EXPENSE', description: 'Morning coffee', occurredOn: '2026-11-02' },
      { rowKey: mystery.rowKey, choice: 'EXPENSE', sign: 'OUT' },
    ]);
    expect(res.status, await res.clone().text()).toBe(200);
    const saved = await read(res);
    expect(saved).toMatchObject({ status: 'REVIEW', version: doc.version + 1 });
    expect(rowOf(saved, 'Coffee shop').choice).toMatchObject({ choice: 'EXPENSE', description: 'Morning coffee', occurredOn: '2026-11-02', sign: null, categoryId: null });
    expect(saved.reading.undecided[0].choice).toMatchObject({ choice: 'EXPENSE', sign: 'OUT' });
    // The suggestion is still the server's; the choice is the person's. The amount is the bank's.
    expect(rowOf(saved, 'Coffee shop')).toMatchObject({ suggestion: { choice: 'EXPENSE' }, amountMinor: '-450' });
    // Another device reads the same.
    expect(rowOf(await getRead(h, on, id), 'Coffee shop').choice).toMatchObject({ choice: 'EXPENSE' });
  });

  it('a retry of the same batch answers 200 unchanged; a different one on the old version is 409 VERSION_MISMATCH', async () => {
    const { h, on, id, doc } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    const batch = [{ rowKey: coffee.rowKey, choice: 'SKIP' }];
    const first = await read(await putChoices(h, on, id, doc.version, batch));
    const retry = await putChoices(h, on, id, doc.version, batch);
    expect(retry.status).toBe(200);
    expect((await read(retry)).version).toBe(first.version);
    const other = await putChoices(h, on, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE' }]);
    expect(other.status).toBe(409);
    expect((await read(other)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'VERSION_MISMATCH', currentVersion: first.version } });
    expect((await putChoices(h, on, id, first.version, [{ rowKey: coffee.rowKey, choice: 'EXPENSE' }])).status).toBe(200);
  });

  it('null puts a row back on its suggestion', async () => {
    const { h, on, id, doc } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    const saved = await read(await putChoices(h, on, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'SKIP' }]));
    const cleared = await read(await putChoices(h, on, id, saved.version, [{ rowKey: coffee.rowKey, choice: null }]));
    expect(rowOf(cleared, 'Coffee shop').choice).toBeNull();
  });

  it('a link needs an expense of this profile; a category an open category; a client a client of this profile', async () => {
    const { h, on, id, doc } = await opened({ expense: true });
    const coffee = rowOf(doc, 'Coffee shop');
    const refund = rowOf(doc, 'Refund from store');
    const link = coffee.suggestion.link;
    const ok = await putChoices(h, on, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'LINK', linkTo: link }]);
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(rowOf(await read(ok), 'Coffee shop').choice).toMatchObject({ choice: 'LINK', link });
    const version = (await getRead(h, on, id)).version;
    const reason = async (item: unknown) => {
      const res = await putChoices(h, on, id, version, [item]);
      expect(res.status).toBe(422);
      return (await read(res)).error.details.reason;
    };
    expect(await reason({ rowKey: coffee.rowKey, choice: 'LINK', linkTo: { kind: 'expense', id: '00000000-0000-4000-8000-000000000001' } })).toBe('LINK_TARGET_NOT_FOUND');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'LINK' })).toBe('LINK_REQUIRED');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'EXPENSE', categoryId: '00000000-0000-4000-8000-000000000002' })).toBe('CATEGORY_NOT_FOUND');
    expect(await reason({ rowKey: refund.rowKey, choice: 'INCOME', customerId: '00000000-0000-4000-8000-000000000003' })).toBe('CUSTOMER_NOT_FOUND');
  });

  it('refuses what a row can’t be: unknown rows, income on money out, a receipt linked to money in or a payment to money out, a sign on a signed row, an undecided row without a sign, extra fields', async () => {
    const { h, on, id, doc } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    const refund = rowOf(doc, 'Refund from store');
    const mystery = doc.reading.undecided[0];
    const reason = async (item: unknown) => {
      const res = await putChoices(h, on, id, doc.version, [item]);
      expect(res.status, JSON.stringify(item)).toBe(422);
      return (await read(res)).error.details?.reason;
    };
    expect(await reason({ rowKey: 'nope', choice: 'SKIP' })).toBe('ROW_UNKNOWN');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'INCOME' })).toBe('CHOICE_NOT_ALLOWED');
    expect(await reason({ rowKey: refund.rowKey, choice: 'LINK', linkTo: { kind: 'receipt', id: '00000000-0000-4000-8000-000000000001' } })).toBe('CHOICE_NOT_ALLOWED');
    // MUT-2558: money in links to a recorded payment; the published phone apps call it an expense.
    for (const kind of ['payment', 'expense']) expect(await reason({ rowKey: refund.rowKey, choice: 'LINK', linkTo: { kind, id: '00000000-0000-4000-8000-000000000001' } })).toBe('LINK_TARGET_NOT_FOUND');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'LINK', linkTo: { kind: 'payment', id: '00000000-0000-4000-8000-000000000001' } })).toBe('CHOICE_NOT_ALLOWED');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'EXPENSE', sign: 'OUT' })).toBe('SIGN_NOT_ALLOWED');
    expect(await reason({ rowKey: mystery.rowKey, choice: 'EXPENSE' })).toBe('SIGN_REQUIRED');
    expect(await reason({ rowKey: mystery.rowKey, choice: 'INCOME', sign: 'OUT' })).toBe('CHOICE_NOT_ALLOWED');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'SKIP', categoryId: '00000000-0000-4000-8000-000000000002' })).toBe('FIELD_NOT_ALLOWED');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'EXPENSE', occurredOn: '2026-02-31' })).toBe('DATE_INVALID');
    expect(await reason({ rowKey: coffee.rowKey, choice: 'EXPENSE', amountMinor: '-1' })).toBeUndefined();
    const twice = await putChoices(h, on, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'SKIP' }, { rowKey: coffee.rowKey, choice: 'EXPENSE' }]);
    expect(twice.status).toBe(422);
    expect((await getRead(h, on, id)).status).toBe('DONE');
  });

  it('needs If-Match', async () => {
    const { h, on, id, doc } = await opened();
    const noHeader = await h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices: [{ rowKey: doc.reading.transactions[0].rowKey, choice: 'SKIP' }] }, on, 'PUT'));
    expect(noHeader.status).toBe(422);
  });

  it('a read still being read is 409 STATEMENT_NOT_READY; one that does not exist is 404', async () => {
    const { h, on, profileId } = await opened();
    const pending = await (h.store as MemoryLedgerStore).bankStatementReads.create({
      id: '00000000-0000-4000-8000-0000000000bb', organizationId: profileId, uploadedByUserId: 'u', storageKey: 'k', fileSha256: 'f'.repeat(64), mimeType: 'application/pdf', sizeBytes: 1, expiresAt: new Date('2027-01-01T00:00:00Z'), at: h.now(),
    }).catch(() => null);
    expect(pending).not.toBeNull();
    const res = await putChoices(h, on, '00000000-0000-4000-8000-0000000000bb', 1, [{ rowKey: 'x', choice: 'SKIP' }]);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('STATEMENT_NOT_READY');
    expect((await putChoices(h, on, '00000000-0000-4000-8000-0000000000aa', 1, [{ rowKey: 'x', choice: 'SKIP' }])).status).toBe(404);
  });

  it('the same file again is the same read with its choices (ADR-362 d6)', async () => {
    const { h, on, id, doc } = await opened();
    const coffee = rowOf(doc, 'Coffee shop');
    await putChoices(h, on, id, doc.version, [{ rowKey: coffee.rowKey, choice: 'SKIP' }]);
    const again = await upload(h, on, 'a');
    expect(again.status).toBe(200);
    const body = await read(again);
    expect(body.id).toBe(id);
    expect(rowOf(body, 'Coffee shop').choice).toMatchObject({ choice: 'SKIP' });
  });

  it('is another profile’s to change only on that profile', async () => {
    const { h, owner, id, doc } = await opened();
    const other = owner.on(await businessOf(h, owner, 'Second'));
    expect((await putChoices(h, other, id, doc.version, [{ rowKey: doc.reading.transactions[0].rowKey, choice: 'SKIP' }])).status).toBe(404);
  });
});

describe('who may (MUT-792 AC6)', () => {
  it('a firm’s bookkeeper reads and saves; its submitter can do neither', async () => {
    const { h, dispatcher } = harness();
    // A firm with an owner, a bookkeeper and a submitter (the way routes-firm-roles.test.ts sets one up).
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
    const doc: Loose = await getRead(h, rana.on(firm.id), started.id);
    const row = doc.reading.transactions[0].rowKey as string;

    // The bookkeeper reads and writes.
    expect((await getRead(h, lina.on(firm.id), started.id)).status).toBe('DONE');
    const saved = await putChoices(h, lina.on(firm.id), started.id, doc.version, [{ rowKey: row, choice: 'SKIP' }]);
    expect(saved.status, await saved.clone().text()).toBe(200);

    // The submitter does neither.
    for (const res of [await h.app.request(`/v1/bank-statements/reads/${started.id}`, { headers: omar.on(firm.id) }), await putChoices(h, omar.on(firm.id), started.id, doc.version + 1, [{ rowKey: row, choice: 'SKIP' }])]) {
      expect(res.status).toBe(403);
      expect((await read(res)).error.code).toBe('ROLE_NOT_PERMITTED');
    }
  });

  it('an accountant the owner shared the profile with reads the suggestions and can’t save a choice', async () => {
    const { h, owner, profileId, on, id, doc } = await opened();
    const accountant = await shared(h, owner, profileId);
    const asAccountant = await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: accountant.on(profileId) });
    expect(asAccountant.status, await asAccountant.clone().text()).toBe(200);
    expect((await read(asAccountant)).reading.transactions).toHaveLength(3);
    const refused = await putChoices(h, accountant.on(profileId), id, doc.version, [{ rowKey: doc.reading.transactions[0].rowKey, choice: 'EXPENSE' }]);
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('READ_ONLY_PROFILE');
    expect((await getRead(h, on, id)).status).toBe('DONE');
  });
});
