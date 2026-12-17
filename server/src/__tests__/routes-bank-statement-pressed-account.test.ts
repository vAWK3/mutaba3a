import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { cardStatement } from '../bank-statements/__tests__/fixtures.js';
import type { StatementWindow } from '../bank-statements/types.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { usageMonthOf } from '../usage/month.js';
import { businessOf, idem, issuingHarness, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2180 (epic MUT-2085): POST /v1/bank-statements/reads?paymentAccountId=. The digits the statement prints win; the
 * pressed account counts only when the statement prints none, is of the same kind and is still live.
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

class FixedOcr implements OcrClient {
  constructor(public lines: StatementWindow['lines']) {}
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [...this.lines], pages: 2, pageTotal: 2 };
  }
}

/** The card fixture with the line that prints its last digits saying only that it is a card. */
const cardWithoutDigits = () => cardStatement().lines.map((l) => (l.text.includes('המסתיים בספרות') ? { ...l, text: 'כרטיס אשראי' } : l));
const cardWithDigits = (tail: string) => cardStatement().lines.map((l) => (l.text.includes('המסתיים בספרות') ? { ...l, text: `כרטיס המסתיים בספרות ${tail}` } : l));

async function setup(lines: StatementWindow['lines'], options: { starter?: boolean } = {}) {
  const storage = new MemoryAttachmentStorage();
  const dispatcher = new InlineDispatcher();
  const ocr = new FixedOcr(lines);
  const h: AccountantHarness = issuingHarness({
    ...(options.starter ? { store: new MemoryLedgerStore({ starterPlan: true }) } : {}),
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
  });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const add = async (body: Record<string, unknown>, headers = on) => {
    const res = await h.app.request('/v1/payment-accounts', json(body, { ...headers, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const upload = (tag: string, accountId?: string, headers = on) =>
    h.app.request(`/v1/bank-statements/reads${accountId ? `?paymentAccountId=${accountId}` : ''}`, { method: 'POST', headers: { ...headers, 'content-type': 'application/pdf' }, body: PDF(tag) });
  const readOf = async (id: string) => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
  return { h, owner, profileId, on, add, upload, readOf, storage, dispatcher, ocr };
}

describe('POST /v1/bank-statements/reads?paymentAccountId= (MUT-2180)', () => {
  it('AC1: without the parameter nothing changes: no account is linked, the usual suggestion is offered', async () => {
    const w = await setup(cardWithoutDigits());
    await w.add({ kind: 'CARD', tail: '1111' });
    const sent = await w.upload('a');
    expect(sent.status).toBe(202);
    await w.dispatcher.idle();
    expect(await w.readOf((await read(sent)).id)).toMatchObject({ status: 'DONE', paymentAccountId: null });
  });

  it('AC2: no digits printed, same kind, live: linked to the pressed account', async () => {
    const w = await setup(cardWithoutDigits());
    const card = await w.add({ kind: 'CARD', tail: '1111' });
    const sent = await w.upload('a', card.id);
    expect(sent.status).toBe(202);
    await w.dispatcher.idle();
    expect(await w.readOf((await read(sent)).id)).toMatchObject({ status: 'DONE', paymentAccountId: card.id, paymentAccount: { id: card.id } });
  });

  it('AC3: digits that match another of the profile’s accounts link to that one', async () => {
    const w = await setup(cardWithDigits('2222'));
    const pressed = await w.add({ kind: 'CARD', tail: '1111' });
    const printed = await w.add({ kind: 'CARD', tail: '2222' });
    const sent = await w.upload('a', pressed.id);
    await w.dispatcher.idle();
    expect(await w.readOf((await read(sent)).id)).toMatchObject({ paymentAccountId: printed.id });
  });

  it('AC4: digits that match none are not linked, even to the pressed account', async () => {
    const w = await setup(cardWithDigits('3333'));
    const pressed = await w.add({ kind: 'CARD', tail: '1111' });
    const sent = await w.upload('a', pressed.id);
    await w.dispatcher.idle();
    expect(await w.readOf((await read(sent)).id)).toMatchObject({ status: 'DONE', paymentAccountId: null });
  });

  it('AC4: a pressed account of the other kind is not linked', async () => {
    const w = await setup(cardWithoutDigits());
    const bank = await w.add({ kind: 'BANK', tail: '4444' });
    const sent = await w.upload('a', bank.id);
    await w.dispatcher.idle();
    expect(await w.readOf((await read(sent)).id)).toMatchObject({ status: 'DONE', paymentAccountId: null });
  });

  it('a pressed account archived while the statement was reading is not linked', async () => {
    const w = await setup(cardWithoutDigits());
    const card = await w.add({ kind: 'CARD', tail: '1111' });
    const store = w.h.store as MemoryLedgerStore;
    const sent = await w.upload('a', card.id);
    const id = (await read(sent)).id as string;
    const account = await store.paymentAccounts.getById(w.profileId, card.id);
    await store.paymentAccounts.update(w.profileId, card.id, account!.version, { archived: true }, w.h.now());
    await w.dispatcher.idle();
    expect(await w.readOf(id)).toMatchObject({ status: 'DONE', paymentAccountId: null });
  });

  it('AC5: an unknown, archived or another profile’s account is 422 on the field, nothing stored, no scan counted', async () => {
    const w = await setup(cardWithoutDigits());
    await w.add({ kind: 'CARD', tail: '1111' });
    const archived = await w.add({ kind: 'CARD', tail: '5555' });
    const store = w.h.store as MemoryLedgerStore;
    const row = await store.paymentAccounts.getById(w.profileId, archived.id);
    await store.paymentAccounts.update(w.profileId, archived.id, row!.version, { archived: true }, w.h.now());
    const elsewhereId = await businessOf(w.h, w.owner, 'Other');
    const theirs = await w.add({ kind: 'CARD', tail: '6666' }, w.owner.on(elsewhereId));
    const attempts: Array<[string, string]> = [
      [crypto.randomUUID(), 'PAYMENT_ACCOUNT_NOT_FOUND'],
      [theirs.id, 'PAYMENT_ACCOUNT_NOT_FOUND'],
      [archived.id, 'ACCOUNT_ARCHIVED'],
    ];
    for (const [accountId, reason] of attempts) {
      const res = await w.upload(`x-${reason}`, accountId);
      expect(res.status, reason).toBe(422);
      expect((await read(res)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { field: 'paymentAccountId', reason } });
    }
    expect((await w.upload('bad', 'not-a-uuid')).status).toBe(422);
    expect(w.storage.objects.size).toBe(0);
    const counters = await store.usage.countersFor(`user:${w.owner.userId}`, [usageMonthOf(w.h.now())]);
    expect(counters.find((c) => c.meter === 'SCANS')?.count ?? 0).toBe(0);
    expect(await store.bankStatementReads.listFor(w.profileId, 10)).toHaveLength(0);
  });

  it('AC6: the same file sent again answers the read already there, unchanged, whatever account is named', async () => {
    const w = await setup(cardWithoutDigits());
    const first = await w.add({ kind: 'CARD', tail: '1111' });
    const second = await w.add({ kind: 'CARD', tail: '2222' });
    const id = (await read(await w.upload('same', first.id))).id as string;
    await w.dispatcher.idle();
    const again = await w.upload('same', second.id);
    expect(again.status).toBe(200);
    expect((await read(again)).id).toBe(id);
    expect(await w.readOf(id)).toMatchObject({ paymentAccountId: first.id });
    expect(w.storage.objects.size).toBe(1);
  });

  it('AC7: a read still reading or failed does not change the account’s schedule', async () => {
    const w = await setup(cardWithoutDigits());
    const card = await w.add({ kind: 'CARD', tail: '1111' });
    const row = async () => ((await read(await w.h.app.request('/v1/bank-statements/schedule', { headers: w.on }))).accounts as Array<{ paymentAccountId: string; state: string; readId?: string }>).find((a) => a.paymentAccountId === card.id)!;
    const before = await row();
    // Stored as the upload stores it (PENDING, account named); the job has not run.
    const store = w.h.store as MemoryLedgerStore;
    const created = await store.bankStatementReads.create({ id: crypto.randomUUID(), organizationId: w.profileId, uploadedByUserId: w.owner.userId, storageKey: 'k/p', fileSha256: 'a'.repeat(64), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date('2027-03-01T00:00:00Z'), at: w.h.now(), paymentAccountId: card.id });
    expect(created.kind).toBe('created');
    expect(await row()).toEqual(before);
    if (created.kind === 'created') {
      await store.bankStatementReads.finish(created.record.id, created.record.version, { status: 'FAILED', failReason: 'unreadable' }, w.h.now());
    }
    expect(await row()).toEqual(before);
  });
});
