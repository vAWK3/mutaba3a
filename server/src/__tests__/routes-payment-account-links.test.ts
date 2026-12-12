import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { englishBankText } from '../bank-statements/__tests__/fixtures.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { businessOf, idem, issuingHarness, json, person, read, type AccountantHarness, type Loose } from './helpers/accountants.js';

/**
 * MUT-1472 (epic MUT-1402, ADR-482): which card or bank account paid. `paymentAccountId` on expenses, bill payments and
 * income payments (its kind fits the method; absent on a create takes the kind's default), a vendor's last payment, and
 * a statement's account (linked by kind + last 4 digits, or chosen, or added from the suggestion) that Confirm writes
 * onto its rows with how they were paid.
 */

const PDF = (tag: string) => new TextEncoder().encode(`%PDF-1.4\n% statement ${tag}\n%%EOF`);

/** The English bank fixture by default: a bank statement, account ending 9012, USD; a coffee out, a refund in. */
class TextOcr implements OcrClient {
  constructor(private readonly text: string) {}
  async read(): Promise<OcrResult> {
    return { engine: 'pdf-text', lines: [], pdfText: this.text, pages: 1, pageTotal: 1 } as OcrResult;
  }
}

/** A bank statement whose second row sends money to a card ending 4417. */
const TO_OWN_CARD = [
  'Statement date: 30/11/2026',
  'Account ending in 9012 Currency: USD',
  'Date Description Amount Balance',
  'Opening balance 500.00',
  '02/11/2026 Coffee shop 4.50 495.50',
  '03/11/2026 Bit to 4417 100.00 395.50',
  'Closing balance 395.50',
].join('\n');

async function setup(text: string = englishBankText().pdfText ?? '') {
  const dispatcher = new InlineDispatcher();
  const storage = new MemoryAttachmentStorage();
  const h = issuingHarness({
    attachments: storage,
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: new TextOcr(text), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    logger: pino({ level: 'silent' }),
  });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  const add = async (body: Record<string, unknown>) => {
    const res = await h.app.request('/v1/payment-accounts', json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as Loose;
  };
  const expense = (body: Record<string, unknown>) => h.app.request('/v1/expenses', json({ occurredOn: '2026-11-01', amount: '42.00', currency: 'ILS', title: 'Paper', ...body }, { ...on, ...idem() }));
  const patchExpense = (e: { id: string; version: number }, body: Record<string, unknown>) => h.app.request(`/v1/expenses/${e.id}`, json(body, { ...on, 'if-match': String(e.version) }, 'PATCH'));
  return { h, dispatcher, owner, profileId, on, add, expense, patchExpense };
}

describe('MUT-1472: an expense names the card or bank account that paid', () => {
  it('round trips the account with its summary; absent takes the kind’s default; cash takes none', async () => {
    const { add, expense, h, on } = await setup();
    const card = await add({ kind: 'CARD', tail: '4417', label: 'Isracard' });
    const other = await add({ kind: 'CARD', tail: '9901' });
    const named = await read(await expense({ paidWith: 'CARD', paymentAccountId: other.id }));
    expect(named).toMatchObject({ paidWith: 'CARD', paymentAccountId: other.id, paymentAccount: { id: other.id, kind: 'CARD', tail: '9901', label: null } });
    const byDefault = await read(await expense({ paidWith: 'CARD' }));
    expect(byDefault).toMatchObject({ paymentAccountId: card.id, paymentAccount: { tail: '4417', label: 'Isracard' } });
    const none = await read(await expense({ paidWith: 'CARD', paymentAccountId: null }));
    expect(none).toMatchObject({ paymentAccountId: null, paymentAccount: null });
    const cash = await read(await expense({ paidWith: 'CASH' }));
    expect(cash.paymentAccountId).toBeNull();
    const unanswered = await read(await expense({}));
    expect(unanswered.paymentAccountId).toBeNull();
    // GET one and the list carry the summary too.
    expect((await read(await h.app.request(`/v1/expenses/${named.id}`, { headers: on }))).paymentAccount.tail).toBe('9901');
    const items = (await read(await h.app.request('/v1/expenses', { headers: on }))).items as Loose[];
    expect(items.find((e) => e.id === byDefault.id).paymentAccount.tail).toBe('4417');
  });

  it('MUT-1827: a cheque names the bank account it is drawn on; with none named it takes no default', async () => {
    const { add, expense } = await setup();
    const bank = await add({ kind: 'BANK', tail: '0042', isDefault: true });
    const drawn = await read(await expense({ paidWith: 'CHEQUE', paymentAccountId: bank.id }));
    expect(drawn).toMatchObject({ paidWith: 'CHEQUE', paymentAccountId: bank.id, paymentAccount: { kind: 'BANK', tail: '0042' } });
    const unnamed = await read(await expense({ paidWith: 'CHEQUE' }));
    expect(unnamed.paymentAccountId).toBeNull();
  });

  it('the account’s kind must fit the method: 422 ACCOUNT_KIND_MISMATCH; an archived one 422 ACCOUNT_ARCHIVED; another profile’s 422 PAYMENT_ACCOUNT_NOT_FOUND', async () => {
    const { add, expense, h, on, owner } = await setup();
    const card = await add({ kind: 'CARD', tail: '4417' });
    const bank = await add({ kind: 'BANK', tail: '0042' });
    for (const body of [{ paidWith: 'BANK', paymentAccountId: card.id }, { paidWith: 'CARD', paymentAccountId: bank.id }, { paidWith: 'CASH', paymentAccountId: card.id }, { paidWith: 'CHEQUE', paymentAccountId: card.id }, { paymentAccountId: card.id }]) {
      const res = await expense(body);
      expect(res.status, JSON.stringify(body)).toBe(422);
      expect((await read(res)).error.details.reason).toBe('ACCOUNT_KIND_MISMATCH');
    }
    await h.app.request(`/v1/payment-accounts/${card.id}`, { method: 'DELETE', headers: on });
    expect((await read(await expense({ paidWith: 'CARD', paymentAccountId: card.id }))).error.details.reason).toBe('ACCOUNT_ARCHIVED');
    const elsewhere = await businessOf(h, owner, 'Other');
    const theirs = await read(await h.app.request('/v1/payment-accounts', json({ kind: 'CARD', tail: '5555' }, { ...owner.on(elsewhere), ...idem() })));
    expect((await read(await expense({ paidWith: 'CARD', paymentAccountId: theirs.id }))).error.details.reason).toBe('PAYMENT_ACCOUNT_NOT_FOUND');
  });

  it('PATCH: a method change with no account moves to the new kind’s default (or none); an account alone must fit the method kept', async () => {
    const { add, expense, patchExpense } = await setup();
    const card = await add({ kind: 'CARD', tail: '4417' });
    const bank = await add({ kind: 'BANK', tail: '0042' });
    let e = await read(await expense({ paidWith: 'CARD' }));
    expect(e.paymentAccountId).toBe(card.id);
    e = await read(await patchExpense(e, { paidWith: 'BANK' }));
    expect(e).toMatchObject({ paidWith: 'BANK', paymentAccountId: bank.id });
    e = await read(await patchExpense(e, { paidWith: 'CASH' }));
    expect(e).toMatchObject({ paidWith: 'CASH', paymentAccountId: null });
    e = await read(await patchExpense(e, { paidWith: 'CARD', paymentAccountId: null }));
    expect(e).toMatchObject({ paidWith: 'CARD', paymentAccountId: null });
    e = await read(await patchExpense(e, { paymentAccountId: card.id }));
    expect(e.paymentAccountId).toBe(card.id);
    const wrong = await patchExpense(e, { paymentAccountId: bank.id });
    expect(wrong.status).toBe(422);
    expect((await read(wrong)).error.details.reason).toBe('ACCOUNT_KIND_MISMATCH');
    // Another field leaves the account alone.
    e = await read(await patchExpense(e, { title: 'Printer paper' }));
    expect(e).toMatchObject({ title: 'Printer paper', paymentAccountId: card.id });
  });

  it('in a closed month the payment answer with its account passes; other edits stay PERIOD_CLOSED', async () => {
    const { add, expense, patchExpense, h, profileId } = await setup();
    const card = await add({ kind: 'CARD', tail: '4417' });
    const e = await read(await expense({ occurredOn: '2026-10-05' }));
    expect((await (h.store as MemoryLedgerStore).organizations.closeMonth(profileId, '2026-10', null, h.now(), { actorId: null, requestId: null })).kind).toBe('closed');
    const answered = await patchExpense(e, { paidWith: 'CARD', paymentAccountId: card.id });
    expect(answered.status, await answered.clone().text()).toBe(200);
    const after = await read(answered);
    expect(after).toMatchObject({ paidWith: 'CARD', paymentAccountId: card.id });
    const mixed = await patchExpense(after, { paymentAccountId: null, title: 'x' });
    expect(mixed.status).toBe(409);
  });

  it('moving an expense to another profile drops the account (accounts are the profile’s own)', async () => {
    const { add, expense, h, on, owner } = await setup();
    await add({ kind: 'CARD', tail: '4417' });
    const e = await read(await expense({ paidWith: 'CARD' }));
    expect(e.paymentAccountId).not.toBeNull();
    const target = await businessOf(h, owner, 'Second');
    const moved = await h.app.request(`/v1/expenses/${e.id}/move`, json({ profileId: target, expectedVersion: e.version }, { ...on, ...idem() }));
    expect(moved.status, await moved.clone().text()).toBe(200);
    const there = await read(await h.app.request(`/v1/expenses/${e.id}`, { headers: owner.on(target) }));
    expect(there.paymentAccountId).toBeNull();
    expect(there.paidWith).toBe('CARD');
  });
});

describe('MUT-1472: bill payments and income payments', () => {
  it('a bill payment names its account (absent: the kind’s default); every expense it posts carries it', async () => {
    const { add, h, on } = await setup();
    const bank = await add({ kind: 'BANK', tail: '0042', bankCode: '12' });
    const bill = await read(await h.app.request('/v1/bills', json({ vendor: 'Ramallah Print House', currency: 'ILS', amount: '100.00', issueDate: '2026-11-01', dueDate: '2026-12-01' }, { ...on, ...idem() })));
    const paid = await h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '100.00', paidOn: '2026-11-05', method: 'BANK', allocations: [{ billId: bill.id, amount: '100.00' }] }, { ...on, ...idem() }));
    expect(paid.status, await paid.clone().text()).toBe(201);
    const payment = await read(paid);
    expect(payment).toMatchObject({ method: 'BANK', paymentAccountId: bank.id, paymentAccount: { kind: 'BANK', tail: '0042' } });
    const posted = await read(await h.app.request(`/v1/expenses/${payment.allocations[0].postedExpenseId}`, { headers: on }));
    expect(posted).toMatchObject({ paidWith: 'BANK', paymentAccountId: bank.id });
    const card = await add({ kind: 'CARD', tail: '4417' });
    const bill2 = await read(await h.app.request('/v1/bills', json({ vendor: 'Ramallah Print House', currency: 'ILS', amount: '50.00', issueDate: '2026-11-01', dueDate: '2026-12-01' }, { ...on, ...idem() })));
    const mismatch = await h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '50.00', paidOn: '2026-11-05', method: 'BANK', paymentAccountId: card.id, allocations: [{ billId: bill2.id, amount: '50.00' }] }, { ...on, ...idem() }));
    expect(mismatch.status).toBe(422);
    expect((await read(mismatch)).error.details.reason).toBe('ACCOUNT_KIND_MISMATCH');
    const cash = await read(await h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '50.00', paidOn: '2026-11-05', method: 'CASH', allocations: [{ billId: bill2.id, amount: '50.00' }] }, { ...on, ...idem() })));
    expect(cash.paymentAccountId).toBeNull();
  });

  it('income: card and bank money goes into a BANK account (the default when absent); a card is refused; PATCH sets or clears it', async () => {
    const { add, h, on } = await setup();
    const card = await add({ kind: 'CARD', tail: '4417' });
    const bank = await add({ kind: 'BANK', tail: '0042' });
    const capture = (body: Record<string, unknown>) => h.app.request('/v1/income', json({ kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: '2026-11-03', ...body }, { ...on, ...idem() }));
    const byCard = await read(await capture({ method: 'CARD' }));
    expect(byCard.paymentAccountId).toBe(bank.id);
    const cash = await read(await capture({ method: 'CASH' }));
    expect(cash.paymentAccountId).toBeNull();
    const refused = await capture({ method: 'CARD', paymentAccountId: card.id });
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('ACCOUNT_KIND_MISMATCH');
    // PATCH /v1/income/{id}: the account alone, then cleared.
    const cleared = await h.app.request(`/v1/income/${byCard.id}`, json({ paymentAccountId: null }, { ...on, 'if-match': String(byCard.version) }, 'PATCH'));
    expect(cleared.status, await cleared.clone().text()).toBe(200);
    const after = await read(cleared);
    expect(after).toMatchObject({ paymentAccountId: null, occurredOn: '2026-11-03', version: byCard.version + 1 });
    // PATCH /v1/payments/{id}: the date and the account together.
    const both = await h.app.request(`/v1/payments/${byCard.id}`, json({ receivedOn: '2026-11-04', paymentAccountId: bank.id }, { ...on, 'if-match': String(after.version) }, 'PATCH'));
    expect(both.status, await both.clone().text()).toBe(200);
    expect(await read(both)).toMatchObject({ receivedOn: '2026-11-04', paymentAccountId: bank.id, paymentAccount: { tail: '0042' } });
    expect((await h.app.request(`/v1/payments/${cash.id}`, json({ paymentAccountId: bank.id }, { ...on, 'if-match': String(cash.version) }, 'PATCH'))).status).toBe(422);
  });

  it('“As last time”: a vendor’s newest payment answer and its live account', async () => {
    const { add, expense, h, on } = await setup();
    const card = await add({ kind: 'CARD', tail: '4417' });
    const first = await read(await expense({ vendor: 'Bezeq', occurredOn: '2026-10-01', paidWith: 'CASH' }));
    expect(first.vendorId).toBeTruthy();
    const url = `/v1/vendors/${first.vendorId}/last-payment`;
    expect(await read(await h.app.request(url, { headers: on }))).toEqual({ paidWith: 'CASH', paymentAccountId: null, paymentAccount: null });
    await expense({ vendor: 'Bezeq', occurredOn: '2026-11-01', paidWith: 'CARD', paymentAccountId: card.id });
    // An unanswered later expense does not count.
    await expense({ vendor: 'Bezeq', occurredOn: '2026-11-20' });
    expect(await read(await h.app.request(url, { headers: on }))).toEqual({ paidWith: 'CARD', paymentAccountId: card.id, paymentAccount: { id: card.id, kind: 'CARD', tail: '4417', label: null } });
    await h.app.request(`/v1/payment-accounts/${card.id}`, { method: 'DELETE', headers: on });
    expect(await read(await h.app.request(url, { headers: on }))).toEqual({ paidWith: 'CARD', paymentAccountId: null, paymentAccount: null });
    expect((await h.app.request(`/v1/vendors/${crypto.randomUUID()}/last-payment`, { headers: on })).status).toBe(404);
  });
});

describe('MUT-1472: a statement’s account', () => {
  const upload = (h: AccountantHarness, on: Record<string, string>, tag: string) =>
    h.app.request('/v1/bank-statements/reads', { method: 'POST', headers: { ...on, 'content-type': 'application/pdf' }, body: PDF(tag) });
  const getRead = async (h: AccountantHarness, on: Record<string, string>, id: string) => read(await h.app.request(`/v1/bank-statements/reads/${id}`, { headers: on }));
  const patchRead = (h: AccountantHarness, on: Record<string, string>, id: string, body: Record<string, unknown>) => h.app.request(`/v1/bank-statements/reads/${id}`, json(body, on, 'PATCH'));

  it('links itself when a live account of its kind has its last 4 digits; Confirm writes rows paid by BANK from that account', async () => {
    const { h, dispatcher, on, add, profileId } = await setup();
    const bank = await add({ kind: 'BANK', tail: '9012', label: 'Leumi' });
    const started = await read(await upload(h, on, 'auto'));
    await dispatcher.idle();
    const doc = await getRead(h, on, started.id);
    expect(doc).toMatchObject({ status: 'DONE', paymentAccountId: bank.id, paymentAccount: { kind: 'BANK', tail: '9012', label: 'Leumi' }, accountSuggestion: null });
    const confirmed = await h.app.request(`/v1/bank-statements/reads/${started.id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
    expect(confirmed.status, await confirmed.clone().text()).toBe(200);
    const [coffee] = (await read(await h.app.request('/v1/expenses', { headers: on }))).items as Loose[];
    expect(coffee).toMatchObject({ vendor: 'Coffee shop', paidWith: 'BANK', paymentAccountId: bank.id });
    const income = (await (h.store as MemoryLedgerStore).payments.list(profileId, { status: 'POSTED' }, { limit: 10, cursor: null })).items;
    expect(income).toEqual([expect.objectContaining({ method: 'BANK', paymentAccountId: bank.id })]);
  });

  it('with no matching account it suggests one; PATCH createAccount adds it from the suggestion and links it; Confirm uses it', async () => {
    const { h, dispatcher, on } = await setup();
    const started = await read(await upload(h, on, 'suggest'));
    await dispatcher.idle();
    const doc = await getRead(h, on, started.id);
    expect(doc).toMatchObject({ paymentAccountId: null, paymentAccount: null, accountSuggestion: { kind: 'BANK', tail: '9012' } });
    const linked = await patchRead(h, on, started.id, { createAccount: { label: 'Leumi' } });
    expect(linked.status, await linked.clone().text()).toBe(200);
    const after = await read(linked);
    expect(after).toMatchObject({ paymentAccount: { kind: 'BANK', tail: '9012', label: 'Leumi' }, accountSuggestion: null, version: doc.version });
    const accounts = (await read(await h.app.request('/v1/payment-accounts', { headers: on }))).items as Loose[];
    expect(accounts).toEqual([expect.objectContaining({ id: after.paymentAccountId, kind: 'BANK', tail: '9012', currency: 'USD', isDefault: true })]);
    // Adding it again links the same account instead of a second one.
    const again = await read(await patchRead(h, on, started.id, { createAccount: {} }));
    expect(again.paymentAccountId).toBe(after.paymentAccountId);
    expect((await read(await h.app.request('/v1/payment-accounts', { headers: on }))).items).toHaveLength(1);
    await h.app.request(`/v1/bank-statements/reads/${started.id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
    const [coffee] = (await read(await h.app.request('/v1/expenses', { headers: on }))).items as Loose[];
    expect(coffee).toMatchObject({ paidWith: 'BANK', paymentAccountId: after.paymentAccountId });
    // Confirmed: the account no longer changes.
    const late = await patchRead(h, on, started.id, { paymentAccountId: null });
    expect(late.status).toBe(409);
    expect((await read(late)).error.details.reason).toBe('ALREADY_CONFIRMED');
  });

  it('PATCH paymentAccountId links an existing account of the reading’s kind (a card is 422 ACCOUNT_KIND_MISMATCH), and null unlinks', async () => {
    const { h, dispatcher, on, add } = await setup();
    const card = await add({ kind: 'CARD', tail: '9012' });
    const bank = await add({ kind: 'BANK', tail: '1111' });
    const started = await read(await upload(h, on, 'choose'));
    await dispatcher.idle();
    expect((await getRead(h, on, started.id)).paymentAccountId).toBeNull();
    const wrong = await patchRead(h, on, started.id, { paymentAccountId: card.id });
    expect(wrong.status).toBe(422);
    expect((await read(wrong)).error.details.reason).toBe('ACCOUNT_KIND_MISMATCH');
    expect((await read(await patchRead(h, on, started.id, { paymentAccountId: bank.id }))).paymentAccountId).toBe(bank.id);
    const unlinked = await read(await patchRead(h, on, started.id, { paymentAccountId: null }));
    expect(unlinked).toMatchObject({ paymentAccountId: null, accountSuggestion: { kind: 'BANK', tail: '9012' } });
    expect((await patchRead(h, on, started.id, {})).status).toBe(422);
    expect((await patchRead(h, on, started.id, { paymentAccountId: bank.id, createAccount: {} })).status).toBe(422);
  });

  it('Confirm with no account linked still writes how the rows were paid, and links a live account of the statement’s tail added since', async () => {
    const { h, dispatcher, on, add } = await setup();
    const started = await read(await upload(h, on, 'late'));
    await dispatcher.idle();
    const bank = await add({ kind: 'BANK', tail: '9012' });
    await h.app.request(`/v1/bank-statements/reads/${started.id}/confirm`, { method: 'POST', headers: { ...on, ...idem() } });
    const [coffee] = (await read(await h.app.request('/v1/expenses', { headers: on }))).items as Loose[];
    expect(coffee).toMatchObject({ paidWith: 'BANK', paymentAccountId: bank.id });
  });

  it('a row naming one of the profile’s own cards or accounts is suggested as an own transfer (the accounts’ tails join earlier reads’)', async () => {
    const { h, dispatcher, on, add } = await setup(TO_OWN_CARD);
    const started = await read(await upload(h, on, 'own'));
    await dispatcher.idle();
    const reasonOf = async () => ((await getRead(h, on, started.id)).reading.transactions as Loose[]).find((t) => String(t.description).includes('Bit to')).suggestion.reason;
    expect(await reasonOf()).not.toBe('own');
    await add({ kind: 'CARD', tail: '4417' });
    expect(await reasonOf()).toBe('own');
  });
});
