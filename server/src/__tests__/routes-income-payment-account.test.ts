import { describe, expect, it } from 'vitest';
import { accountantHarness, businessOf, idem, json, person, read, type Loose } from './helpers/accountants.js';

/**
 * MUT-1476 (epic MUT-1402, ADR-482): the phone's income routes name the bank account the money landed in, with
 * MUT-1472's rules: POST /v1/receivables/{id}/settle (and settle-and-issue), POST /v1/receivables/settle and
 * POST /v1/payments/{id}/apply. CARD and BANK name a BANK account, CASH and CHEQUE none, absent takes the BANK default.
 */

async function world() {
  const h = accountantHarness();
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  const on = owner.on(profileId);
  const post = async (path: string, body: Record<string, unknown>, status: number) => {
    const res = await h.app.request(path, json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(status);
    return (await read(res)) as Loose;
  };
  const add = (body: Record<string, unknown>) => post('/v1/payment-accounts', body, 201);
  const client = await post('/v1/customers', { name: 'Rami Haddad' }, 201);
  const owed = async (amount = '100.00') => (await post('/v1/income', { kind: 'owed', amount, currency: 'ILS', occurredOn: '2026-11-04', customerId: client.id }, 201)) as { id: string };
  const bank = await add({ kind: 'BANK', tail: '0042', bankCode: '12', label: 'Hapoalim' });
  const card = await add({ kind: 'CARD', tail: '4417' });
  const settleOne = (id: string, body: Record<string, unknown>) => h.app.request(`/v1/receivables/${id}/settle`, json(body, { ...on, ...idem() }));
  const settleMany = (body: Record<string, unknown>) => h.app.request('/v1/receivables/settle', json({ customerId: client.id, currency: 'ILS', ...body }, { ...on, ...idem() }));
  const reason = async (res: Response) => ((await read(res)) as Loose).error.details.reason;
  return { h, on, post, add, client, owed, bank, card, settleOne, settleMany, reason };
}

describe('MUT-1476: settle one Owed names the account', () => {
  it('BANK and CARD take a BANK account, echoed with its summary; absent takes the BANK default; null names none; CASH takes none', async () => {
    const w = await world();
    const byBank = await read(await w.settleOne((await w.owed()).id, { method: 'BANK', paymentAccountId: w.bank.id }));
    expect(byBank.payment).toMatchObject({ method: 'BANK', paymentAccountId: w.bank.id, paymentAccount: { id: w.bank.id, kind: 'BANK', tail: '0042', label: 'Hapoalim' } });
    const other = await w.add({ kind: 'BANK', tail: '7788' });
    const byCard = await read(await w.settleOne((await w.owed()).id, { method: 'CARD', paymentAccountId: other.id }));
    expect(byCard.payment).toMatchObject({ method: 'CARD', paymentAccountId: other.id });
    const byDefault = await read(await w.settleOne((await w.owed()).id, { method: 'CARD' }));
    expect(byDefault.payment.paymentAccountId).toBe(w.bank.id);
    const none = await read(await w.settleOne((await w.owed()).id, { method: 'BANK', paymentAccountId: null }));
    expect(none.payment).toMatchObject({ paymentAccountId: null, paymentAccount: null });
    const cash = await read(await w.settleOne((await w.owed()).id, {}));
    expect(cash.payment).toMatchObject({ method: 'CASH', paymentAccountId: null });
    const stored = await read(await w.h.app.request(`/v1/payments/${byBank.payment.id}`, { headers: w.on }));
    expect(stored.paymentAccountId).toBe(w.bank.id);
  });

  it('refuses a mismatch, an archived account and a stranger with 422 and records nothing', async () => {
    const w = await world();
    const e = await w.owed();
    expect(await w.reason(await w.settleOne(e.id, { method: 'CARD', paymentAccountId: w.card.id }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(await w.reason(await w.settleOne(e.id, { method: 'CASH', paymentAccountId: w.bank.id }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(await w.reason(await w.settleOne(e.id, { paymentAccountId: w.bank.id }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(await w.reason(await w.settleOne(e.id, { method: 'BANK', paymentAccountId: crypto.randomUUID() }))).toBe('PAYMENT_ACCOUNT_NOT_FOUND');
    const spare = await w.add({ kind: 'BANK', tail: '1111' });
    const archived = await w.h.app.request(`/v1/payment-accounts/${spare.id}`, json({ archived: true }, { ...w.on, 'if-match': String(spare.version) }, 'PATCH'));
    expect(archived.status, await archived.clone().text()).toBe(200);
    expect(await w.reason(await w.settleOne(e.id, { method: 'BANK', paymentAccountId: spare.id }))).toBe('ACCOUNT_ARCHIVED');
    expect(((await read(await w.h.app.request('/v1/payments', { headers: w.on }))).items as Loose[]).length).toBe(0);
  });

  it('settle-and-issue does not take it: the key is refused, not ignored', async () => {
    const w = await world();
    const res = await w.h.app.request(`/v1/receivables/${(await w.owed()).id}/settle-and-issue`, json({ method: 'BANK', paymentAccountId: w.bank.id, issue: false }, { ...w.on, ...idem() }));
    expect(res.status).toBe(422);
  });
});

describe('MUT-1476: lump-sum settle names the account', () => {
  it('one payment carries it; absent takes the BANK default for a card or bank payment', async () => {
    const w = await world();
    const a = await w.owed();
    const b = await w.owed();
    const named = await w.settleMany({ method: 'BANK', paymentAccountId: w.bank.id, allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '100.00' }] });
    expect(named.status, await named.clone().text()).toBe(201);
    expect((await read(named)).payment).toMatchObject({ amount: '200.00', paymentAccountId: w.bank.id, paymentAccount: { tail: '0042' } });
    const c = await w.owed();
    const byDefault = await read(await w.settleMany({ method: 'CARD', allocations: [{ receivableId: c.id, amount: '100.00' }] }));
    expect(byDefault.payment.paymentAccountId).toBe(w.bank.id);
    const d = await w.owed();
    const cash = await read(await w.settleMany({ allocations: [{ receivableId: d.id, amount: '100.00' }] }));
    expect(cash.payment.paymentAccountId).toBeNull();
  });

  it('a mismatch is 422 and writes nothing', async () => {
    const w = await world();
    const a = await w.owed();
    expect(await w.reason(await w.settleMany({ method: 'CARD', paymentAccountId: w.card.id, allocations: [{ receivableId: a.id, amount: '100.00' }] }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(await w.reason(await w.settleMany({ method: 'CASH', paymentAccountId: w.bank.id, allocations: [{ receivableId: a.id, amount: '100.00' }] }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(((await read(await w.h.app.request('/v1/payments', { headers: w.on }))).items as Loose[]).length).toBe(0);
  });
});

describe('MUT-1476: apply names the account', () => {
  async function received(w: Awaited<ReturnType<typeof world>>, method: string, extra: Record<string, unknown> = {}) {
    const p = await w.post('/v1/income', { kind: 'received', amount: '300.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: w.client.id, method, ...extra }, 201);
    return p as { id: string };
  }
  const apply = (w: Awaited<ReturnType<typeof world>>, paymentId: string, body: Record<string, unknown>) => w.h.app.request(`/v1/payments/${paymentId}/apply`, json(body, { ...w.on, ...idem() }));

  it('absent keeps the account the money has; an id or null sets it, answered with its summary', async () => {
    const w = await world();
    const other = await w.add({ kind: 'BANK', tail: '7788' });
    const p = await received(w, 'BANK');
    const a = await w.owed();
    const kept = await read(await apply(w, p.id, { allocations: [{ receivableId: a.id, amount: '100.00' }] }));
    expect(kept.payment).toMatchObject({ paymentAccountId: w.bank.id, paymentAccount: { tail: '0042' } });
    const b = await w.owed();
    const moved = await read(await apply(w, p.id, { paymentAccountId: other.id, allocations: [{ receivableId: b.id, amount: '100.00' }] }));
    expect(moved.payment).toMatchObject({ paymentAccountId: other.id, paymentAccount: { tail: '7788' }, allocated: '200.00' });
    const c = await w.owed();
    const cleared = await read(await apply(w, p.id, { paymentAccountId: null, allocations: [{ receivableId: c.id, amount: '100.00' }] }));
    expect(cleared.payment).toMatchObject({ paymentAccountId: null, paymentAccount: null });
    const stored = await read(await w.h.app.request(`/v1/payments/${p.id}`, { headers: w.on }));
    expect(stored.paymentAccountId).toBeNull();
  });

  it('MUT-2832: sent again after the payment\'s month was reopened, it sets the account and applies the money once', async () => {
    const w = await world();
    const other = await w.add({ kind: 'BANK', tail: '7788' });
    const p = await received(w, 'BANK', { occurredOn: '2026-10-20' });
    const owed = await w.owed();
    await w.post('/v1/close', { month: '2026-10' }, 200);
    const again = () => w.h.app.request(`/v1/payments/${p.id}/apply`, json({ paymentAccountId: other.id, allocations: [{ receivableId: owed.id, amount: '100.00' }] }, { ...w.on, 'idempotency-key': 'apply-and-reopen' }));
    const refused = await again();
    expect([refused.status, (await read(refused)).error.code]).toEqual([409, 'PERIOD_CLOSED']);
    await w.post('/v1/close/reopen', { month: '2026-10', reason: 'late receipt' }, 200);
    const done = await again();
    expect(done.status, await done.clone().text()).toBe(200);
    expect((await read(done)).payment).toMatchObject({ paymentAccountId: other.id, allocated: '100.00' });
  });

  it('a mismatch, an archived account or a stranger is 422 and applies nothing', async () => {
    const w = await world();
    const cash = await received(w, 'CASH');
    const bankPay = await received(w, 'BANK');
    const a = await w.owed();
    const allocations = [{ receivableId: a.id, amount: '100.00' }];
    expect(await w.reason(await apply(w, cash.id, { paymentAccountId: w.bank.id, allocations }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(await w.reason(await apply(w, bankPay.id, { paymentAccountId: w.card.id, allocations }))).toBe('ACCOUNT_KIND_MISMATCH');
    expect(await w.reason(await apply(w, bankPay.id, { paymentAccountId: crypto.randomUUID(), allocations }))).toBe('PAYMENT_ACCOUNT_NOT_FOUND');
    const after = await read(await w.h.app.request(`/v1/receivables/${a.id}`, { headers: w.on }));
    expect(after.outstanding).toBe('100.00');
    const stored = await read(await w.h.app.request(`/v1/payments/${bankPay.id}`, { headers: w.on }));
    expect(stored).toMatchObject({ paymentAccountId: w.bank.id, allocated: '0.00' });
  });
});
