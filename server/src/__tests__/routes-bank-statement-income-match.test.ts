import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Loose } from './helpers/accountants.js';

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
function bankText(rows: Array<[date: string, text: string, amount: number]>, tail = '9012'): string {
  let balance = 10_000;
  const lines = rows.map(([date, text, amount]) => `${date} ${text} ${amount.toFixed(2)} ${(balance += amount).toFixed(2)}`);
  return ['Statement date: 30/11/2026', `Account ending in ${tail} Currency: ILS`, 'Date Description Amount Balance', 'Opening balance 10000.00', ...lines].join('\n');
}

/** A card statement in ILS: a purchase is printed as it is, money back with a minus. */
function cardText(rows: Array<[date: string, text: string, amount: number]>, tail: string | null = '4444'): string {
  return [`Visa card${tail ? ` ending ${tail}` : ''} Amounts in ILS`, 'Statement date 30/11/2026', 'Date Merchant Charge amount', ...rows.map(([date, text, amount]) => `${date} ${text} ${amount.toFixed(2)}`)].join('\n');
}

async function start(extra: Parameters<typeof issuingHarness>[0] = {}) {
  const dispatcher = new InlineDispatcher();
  const ocr = new TextOcr();
  const h = issuingHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr, dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'silent' }),
    ...extra,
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

  it('the confirmed statement opened again shows the payment the deposit was linked to, and its replacement once corrected', async () => {
    const { h, profileId, on, upload } = await start();
    await received(h, on);
    const id = await upload(bankText([['04/11/2026', 'Transfer in', 1200]]));
    expect((await confirm(h, on, id)).status).toBe(200);
    const row = async () => (await read(await h.app.request(`/v1/bank-statements/reads/${id}/rows`, { headers: on }))).rows[0];
    const [first] = await posted(h, profileId);
    expect(await row()).toMatchObject({ outcome: 'link', record: { kind: 'income', id: first!.id, amountMinor: '120000' } });

    const replacement = { organizationId: profileId, customerId: null, amountMinor: 115_000n, currency: 'ILS', receivedOn: first!.receivedOn, method: null, allocations: [] };
    await h.store.payments.correct(profileId, first!.id, { expectedVersion: first!.version, reason: 'amount', reasonCode: 'WRONG_AMOUNT', replacement: replacement as never }, new Date());
    const [second] = await posted(h, profileId);
    expect(second!.id).not.toBe(first!.id);
    expect((await row()).record).toMatchObject({ kind: 'income', id: second!.id });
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

const putChoices = async (h: AccountantHarness, on: Record<string, string>, id: string, choices: unknown[]) => {
  const { version } = await doc(h, on, id);
  return h.app.request(`/v1/bank-statements/reads/${id}/choices`, json({ choices }, { ...on, 'if-match': String(version) }, 'PUT'));
};
const reasonOf = async (res: Response) => (await read(res)).error?.details?.reason;
const client = async (h: AccountantHarness, on: Record<string, string>, name: string): Promise<string> => {
  const res = await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)).id;
};
const DEPOSIT: [string, string, number] = ['04/11/2026', 'Transfer in', 1200];

describe('linking money in to a recorded payment', () => {
  it('suggests it with its client, changes nothing on the payment but the mark, and the confirmed statement names it', async () => {
    const { h, profileId, on, upload } = await start();
    await received(h, on, { customerId: await client(h, on, 'Cedar Co'), method: 'BANK' });
    const [before] = await posted(h, profileId);
    const id = await upload(bankText([DEPOSIT, ['05/11/2026', 'Other deposit', 300]]));
    const row = rowOf(await doc(h, on, id), 'Transfer in');
    expect(row.suggestion).toEqual({ choice: 'LINK', reason: 'match', link: { kind: 'payment', id: before!.id } });
    expect(row.matches).toMatchObject([{ kind: 'payment', id: before!.id, vendor: 'Cedar Co', occurredOn: '2026-11-03' }]);
    expect(row).not.toHaveProperty('payment');

    const done = await read(await confirm(h, on, id));
    expect(done.counts).toEqual({ addedExpense: 0, addedIncome: 1, linked: 1, skipped: 0, duplicates: 0 });
    const after = await h.store.payments.getById(profileId, before!.id);
    expect(after).toEqual({ ...before, statementLinkConfirmId: done.confirmId });
    const confirmed = await doc(h, on, id);
    expect(rowOf(confirmed, 'Transfer in').payment).toEqual({ id: before!.id, linked: true, receivedOn: '2026-11-03', customerName: 'Cedar Co', reversed: false });
    expect(rowOf(confirmed, 'Other deposit').payment).toMatchObject({ linked: false, receivedOn: '2026-11-05', customerName: null });
    const audit = (await h.store.audit.listByOrganization(profileId, 20)).find((e) => e.action === 'bank_statement.confirmed')!;
    expect(audit.metadata).toMatchObject({ linked: 1, linkedPaymentIds: [before!.id] });
    expect(JSON.stringify(audit.metadata)).not.toMatch(/Cedar|1200|Transfer/);
  });

  it('MUT-2763: a row of what reached the bank matches the payment recorded with tax withheld', async () => {
    const { h, profileId, on, upload } = await start({ withholdingTax: true });
    const customerId = await client(h, on, 'Cedar Co');
    const owed = await received(h, on, { kind: 'owed', amount: '3894.00', customerId });
    const settled = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ amount: '3894.00', method: 'BANK', paidAt: '2026-11-04', withholding: { amount: '194.70' } }, { ...on, ...idem() }));
    expect(settled.status, await settled.clone().text()).toBe(201);
    const [payment] = await posted(h, profileId);
    expect(payment).toMatchObject({ amountMinor: 389_400n, withheldMinor: 19_470n });
    const id = await upload(bankText([['04/11/2026', 'Transfer in', 3699.3]]));
    const row = rowOf(await doc(h, on, id), 'Transfer in');
    expect(row.suggestion).toEqual({ choice: 'LINK', reason: 'match', link: { kind: 'payment', id: payment!.id } });
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedIncome: 0, linked: 1 });
    expect(await posted(h, profileId)).toHaveLength(1);
  });

  it('several fit: nothing is linked and nothing is added until the person chooses', async () => {
    const { h, profileId, on, upload } = await start();
    const a = await received(h, on);
    await received(h, on, { occurredOn: '2026-11-04' });
    const id = await upload(bankText([DEPOSIT]));
    const row = rowOf(await doc(h, on, id), 'Transfer in');
    expect(row).toMatchObject({ suggestion: { choice: 'SKIP', reason: 'choose' }, matches: [{ kind: 'payment' }, { kind: 'payment' }] });
    // As a phone app published before this sends it: it knows only expenses and receipts.
    const saved = await putChoices(h, on, id, [{ rowKey: row.rowKey, choice: 'LINK', linkTo: { kind: 'expense', id: a.id } }]);
    expect(saved.status, await saved.clone().text()).toBe(200);
    expect(rowOf(await read(saved), 'Transfer in').choice.link).toEqual({ kind: 'payment', id: a.id });
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedIncome: 0, linked: 1 });
    expect(await posted(h, profileId)).toHaveLength(2);
    expect((await h.store.payments.getById(profileId, a.id))!.statementLinkConfirmId).toBeTruthy();
  });

  it('left undecided, Confirm goes through and adds no income', async () => {
    const { h, profileId, on, upload } = await start();
    await received(h, on);
    await received(h, on);
    const id = await upload(bankText([DEPOSIT]));
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedIncome: 0, linked: 0, skipped: 1 });
    expect(await posted(h, profileId)).toHaveLength(2);
  });

  it('refuses a payment of another amount, one already on a statement, and two rows on one payment', async () => {
    const { h, on, upload } = await start();
    const paid = await received(h, on);
    const other = await received(h, on, { amount: '900.00' });
    const id = await upload(bankText([DEPOSIT, ['05/11/2026', 'Second transfer', 1200]]));
    const d = await doc(h, on, id);
    const linkTo = (text: string, payment: string) => ({ rowKey: rowOf(d, text).rowKey, choice: 'LINK', linkTo: { kind: 'payment', id: payment } });
    expect(await reasonOf(await putChoices(h, on, id, [linkTo('Transfer in', other.id)]))).toBe('LINK_TARGET_NOT_FOUND');
    expect(await reasonOf(await putChoices(h, on, id, [linkTo('Transfer in', paid.id), linkTo('Second transfer', paid.id)]))).toBe('LINK_TAKEN');
    expect((await putChoices(h, on, id, [linkTo('Second transfer', paid.id)])).status).toBe(200);
    expect(await reasonOf(await putChoices(h, on, id, [linkTo('Transfer in', paid.id)]))).toBe('LINK_TAKEN');
    await confirm(h, on, id);
    const next = await upload(bankText([['06/11/2026', 'Third transfer', 1200]], '7777'));
    const row = rowOf(await doc(h, on, next), 'Third transfer');
    expect(row).toMatchObject({ suggestion: { choice: 'INCOME' }, matches: [] });
    expect(await reasonOf(await putChoices(h, on, next, [{ rowKey: row.rowKey, choice: 'LINK', linkTo: { kind: 'payment', id: paid.id } }]))).toBe('LINK_TAKEN');
  });

  it('Undo frees the payment and leaves it as it was', async () => {
    const { h, profileId, on, upload } = await start();
    await received(h, on);
    const id = await upload(bankText([DEPOSIT]));
    await confirm(h, on, id);
    const undone = await h.app.request(`/v1/bank-statements/reads/${id}/confirm/undo`, { method: 'POST', headers: { ...on, ...idem() } });
    expect(undone.status).toBe(200);
    expect(rowOf(await read(undone), 'Transfer in').suggestion.choice).toBe('LINK');
    expect(await posted(h, profileId)).toMatchObject([{ status: 'POSTED', version: 1, statementLinkConfirmId: null }]);
  });
});

describe('what changed between the review and Confirm', () => {
  it('a payment recorded meanwhile is linked, not doubled, even where Income had been chosen before it', async () => {
    const { h, profileId, on, upload } = await start();
    const id = await upload(bankText([DEPOSIT]));
    const row = rowOf(await doc(h, on, id), 'Transfer in');
    expect(row.suggestion.choice).toBe('INCOME');
    await putChoices(h, on, id, [{ rowKey: row.rowKey, choice: 'INCOME' }]);
    h.setNow(new Date(h.now().getTime() + 60_000));
    await received(h, on);
    expect(rowOf(await doc(h, on, id), 'Transfer in')).toMatchObject({ suggestion: { choice: 'LINK' }, choice: null });
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedIncome: 0, linked: 1 });
    expect(await posted(h, profileId)).toHaveLength(1);
  });

  it('Income chosen again with the payment on screen is kept: it is a second payment', async () => {
    const { h, profileId, on, upload } = await start();
    await received(h, on);
    const id = await upload(bankText([DEPOSIT]));
    h.setNow(new Date(h.now().getTime() + 60_000));
    await putChoices(h, on, id, [{ rowKey: rowOf(await doc(h, on, id), 'Transfer in').rowKey, choice: 'INCOME' }]);
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedIncome: 1, linked: 0 });
    expect(await posted(h, profileId)).toHaveLength(2);
  });

  it('a suggested payment deleted meanwhile: the deposit is income. A chosen one: 422, and nothing is written', async () => {
    const { h, profileId, on, upload, owner } = await start();
    const store = h.store as MemoryLedgerStore;
    const first = await received(h, on);
    const id = await upload(bankText([DEPOSIT]));
    const row = rowOf(await doc(h, on, id), 'Transfer in');
    await putChoices(h, on, id, [{ rowKey: row.rowKey, choice: 'LINK', linkTo: { kind: 'payment', id: first.id } }]);
    await store.payments.undoCapture(profileId, first.id, owner.userId, h.now());
    const refused = await confirm(h, on, id);
    expect(refused.status).toBe(422);
    expect(await reasonOf(refused)).toBe('LINK_TARGET_NOT_FOUND');
    expect(await posted(h, profileId)).toHaveLength(0);
    await putChoices(h, on, id, [{ rowKey: row.rowKey, choice: null }]);
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedIncome: 1, linked: 0 });
  });

  it('two statements, one payment: whoever confirms second is told, and it is not added as income', async () => {
    const { h, profileId, on, upload } = await start();
    const paid = await received(h, on);
    const [a, b] = [await upload(bankText([DEPOSIT])), await upload(bankText([['05/11/2026', 'Second transfer', 1200]], '7777'))];
    for (const [id, text] of [[a, 'Transfer in'], [b, 'Second transfer']] as const) expect((await putChoices(h, on, id, [{ rowKey: rowOf(await doc(h, on, id), text).rowKey, choice: 'LINK', linkTo: { kind: 'payment', id: paid.id } }])).status).toBe(200);
    const results = await Promise.all([confirm(h, on, a), confirm(h, on, b)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect(await posted(h, profileId)).toHaveLength(1);
  });
});

describe('who sees payments', () => {
  it('an accountant sees the payment only when they may read payments, and can link nothing', async () => {
    const { h, owner, profileId, on, upload } = await start();
    const paid = await received(h, on);
    const accountant = (await shared(h, owner, profileId)).on(profileId);
    const mayRead = (await h.app.request('/v1/payments', { headers: accountant })).status === 200;
    const id = await upload(bankText([DEPOSIT]));
    const seen = rowOf(await doc(h, accountant, id), 'Transfer in');
    expect(JSON.stringify(seen).includes(paid.id)).toBe(mayRead);
    expect((await putChoices(h, accountant, id, [{ rowKey: seen.rowKey, choice: 'LINK', linkTo: { kind: 'payment', id: paid.id } }])).status).toBe(403);
    expect((await confirm(h, accountant, id)).status).toBe(403);
  });
});

describe('closed months, cards and overlapping statements', () => {
  it('a link is not locked by a closed month: the row and the payment may both be in it', async () => {
    const { h, owner, profileId, on, upload } = await start();
    await received(h, on, { occurredOn: '2026-10-05' });
    const id = await upload(bankText([['06/10/2026', 'Transfer in', 1200]]));
    expect(await h.store.organizations.closeMonth(profileId, '2026-10', null, h.now(), { actorId: owner.userId, requestId: null })).toMatchObject({ kind: 'closed' });
    const res = await confirm(h, on, id);
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await read(res)).counts).toMatchObject({ linked: 1, addedIncome: 0 });
  });

  it('money back on a card with no recorded purchase is a negative expense; the person can still make it income', async () => {
    const { h, profileId, on, upload } = await start();
    const id = await upload(cardText([['04/11/2026', 'LMORE ONLINE', -89.9], ['05/11/2026', 'CEDAR CO', -40]]));
    const cedar = rowOf(await doc(h, on, id), 'CEDAR CO');
    expect(cedar.suggestion).toEqual({ choice: 'EXPENSE', reason: 'refund' });
    expect((await putChoices(h, on, id, [{ rowKey: cedar.rowKey, choice: 'INCOME' }])).status).toBe(200);
    expect((await read(await confirm(h, on, id))).counts).toMatchObject({ addedExpense: 1, addedIncome: 1 });
    expect(await spent(h, profileId)).toMatchObject([{ amountMinor: -8990n, vendor: 'LMORE ONLINE' }]);
  });

  it('a statement whose kind was not read follows the card the person linked it to', async () => {
    const { h, on, upload } = await start();
    const id = await upload(cardText([['04/11/2026', 'LMORE ONLINE', -89.9]], null));
    // As a statement whose columns say debit and credit, with no word for a bank or a card, is stored.
    (h.store as unknown as { statementReadMap: Map<string, Loose> }).statementReadMap.get(id)!.result.kind = 'unknown';
    const before = await doc(h, on, id);
    expect(before.reading.kind).toBe('unknown');
    expect(before.paymentAccountId).toBeNull();
    expect(rowOf(before, 'LMORE ONLINE').suggestion.choice).toBe('INCOME');
    const linked = await h.app.request(`/v1/bank-statements/reads/${id}`, json({ createAccount: { kind: 'CARD', tail: '4444' } }, on, 'PATCH'));
    expect(linked.status, await linked.clone().text()).toBe(200);
    expect(rowOf(await read(linked), 'LMORE ONLINE').suggestion.reason).toBe('refund');
  });

  it('the same text with the account digits printed on one copy only is a probable duplicate; two equal purchases in one statement are both added', async () => {
    const { h, profileId, on, upload } = await start();
    const twins: Array<[string, string, number]> = [['04/11/2026', 'BAKERY', 12], ['04/11/2026', 'BAKERY', 12]];
    expect((await read(await confirm(h, on, await upload(cardText(twins))))).counts).toMatchObject({ addedExpense: 2 });
    const again = await upload(cardText([...twins, ['05/11/2026', 'BAKERY', 12]], null));
    const d = await doc(h, on, again);
    expect(d.reading.transactions.map((t: Loose) => t.suggestion.probable ?? false)).toEqual([true, true, false]);
    expect(rowOf(d, 'BAKERY').suggestion).toEqual({ choice: 'SKIP', reason: 'dup', statementMonth: '2026-11', probable: true });
    expect((await read(await confirm(h, on, again))).counts).toMatchObject({ skipped: 2, duplicates: 2 });
    expect((await spent(h, profileId)).filter((e) => e.occurredOn === '2026-11-04')).toHaveLength(2);
  });
});
