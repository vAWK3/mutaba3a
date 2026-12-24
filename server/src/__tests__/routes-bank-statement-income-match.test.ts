import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, idem, issuingHarness, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-2558: a statement's money in is matched to income already recorded, so Confirm never adds the same income twice; a
 * card's money in is a refund, never income by default; and a row another confirmed statement already brought is a
 * probable duplicate. Every name and amount here is invented.
 */

/** The reader answers with whatever statement text the test put here last. */
class TextOcr implements OcrClient {
  text = '';
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: this.text, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

/** A bank statement in ILS: signed amounts, each with the running balance. */
export function bankText(rows: Array<[date: string, text: string, amount: number]>, tail = '9012'): string {
  let balance = 10_000;
  const lines = rows.map(([date, text, amount]) => `${date} ${text} ${amount.toFixed(2)} ${(balance += amount).toFixed(2)}`);
  return ['Statement date: 30/11/2026', `Account ending in ${tail} Currency: ILS`, 'Date Description Amount Balance', 'Opening balance 10000.00', ...lines].join('\n');
}

/** A card statement in ILS: a purchase is printed as it is, money back with a minus. */
export function cardText(rows: Array<[date: string, text: string, amount: number]>, tail: string | null = '4444'): string {
  return [`Visa card${tail ? ` ending ${tail}` : ''} Amounts in ILS`, 'Statement date 30/11/2026', 'Date Merchant Charge amount', ...rows.map(([date, text, amount]) => `${date} ${text} ${amount.toFixed(2)}`)].join('\n');
}

async function start() {
  const dispatcher = new InlineDispatcher();
  const ocr = new TextOcr();
  const h = issuingHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'silent' }),
  });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Olive Studio');
  const on = owner.on(profileId);
  let files = 0;
  const upload = async (text: string, as: Record<string, string> = on): Promise<string> => {
    ocr.text = text;
    files += 1;
    const res = await h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...as, 'content-type': 'application/pdf' }, body: new TextEncoder().encode(`%PDF-1.4\n% ${files}\n%%EOF`) });
    expect(res.status, await res.clone().text()).toBe(202);
    const { id } = await read(res);
    await dispatcher.idle();
    return id;
  };
  return { h, owner, profileId, on, upload };
}

const doc = async (h: AccountantHarness, on: Record<string, string>, id: string): Promise<Loose> => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
const confirm = (h: AccountantHarness, on: Record<string, string>, id: string) => h.app.request(`/v1/bank-statements/reads/${id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
const received = async (h: AccountantHarness, on: Record<string, string>, over: Record<string, unknown> = {}): Promise<Loose> => {
  const res = await h.app.request('/v1/income', json({ kind: 'received', amount: '1200.00', currency: 'ILS', occurredOn: '2026-11-03', ...over }, { ...on, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return read(res);
};
const posted = async (h: AccountantHarness, profileId: string) => (await (h.store as MemoryLedgerStore).payments.list(profileId, { status: 'POSTED' }, { limit: 50, cursor: null })).items;
const spent = async (h: AccountantHarness, profileId: string) => (await h.store.expenses.list(profileId, {}, { limit: 50, cursor: null })).items;
const rowOf = (d: Loose, text: string): Loose => d.reading.transactions.find((t: Loose) => t.description === text);

describe('the reported problem', () => {
  it('income already recorded is not added a second time when the statement that shows it is confirmed', async () => {
    const { h, profileId, on, upload } = await start();
    await received(h, on);
    const id = await upload(bankText([['04/11/2026', 'Transfer in', 1200]]));
    const res = await confirm(h, on, id);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).counts).toMatchObject({ addedIncome: 0, linked: 1 });
    expect(await posted(h, profileId)).toHaveLength(1);
  });

  it('money in on a card statement is money back, not income, though the purchase was recorded under another name', async () => {
    const { h, profileId, on, upload } = await start();
    const bought = await h.app.request('/v1/expenses', json({ amount: '89.90', currency: 'ILS', occurredOn: '2026-11-03', title: 'Desk lamp', vendor: 'Lamps & More' }, { ...on, ...idem() }));
    expect(bought.status).toBe(201);
    const id = await upload(cardText([['04/11/2026', 'LMORE ONLINE', -89.9]]));
    expect((await doc(h, on, id)).reading.kind).toBe('card');
    await confirm(h, on, id);
    expect(await posted(h, profileId)).toHaveLength(0);
    expect((await spent(h, profileId)).map((e) => e.amountMinor).sort()).toEqual([-8990n, 8990n]);
  });

  it('a row two overlapping statements both print, in different words, is added once', async () => {
    const { h, profileId, on, upload } = await start();
    await confirm(h, on, await upload(bankText([['04/11/2026', 'Transfer Cedar Co', 750]])));
    await confirm(h, on, await upload(bankText([['04/11/2026', 'CEDAR COMPANY LTD incoming', 750]])));
    expect(await posted(h, profileId)).toHaveLength(1);
  });
});
