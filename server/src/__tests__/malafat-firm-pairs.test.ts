import { describe, expect, it } from 'vitest';
import { matrixWorld, type MatrixWorld, type RoleName } from './helpers/malafat-matrix.js';

// MUT-2560 (R27): on a firm whose money MTB3A owns, two entries of one payment are found, joined by a person, and taken back.

const world = (role: RoleName = 'Partner', on = true) => matrixWorld({ door: 'portal', role, on, app: { booksCheck: { fx: null } } });
type Row = Record<string, unknown> & { id: string; rule: string; actionArgs: Record<string, string> };

async function check(w: MatrixWorld): Promise<Row[]> {
  await w.must(await w.send('/v1/books-check/runs', {}), 201);
  return ((await w.must(await w.get('/v1/books-check/latest'), 200)).findings as Row[]).filter((f) => f.rule === 'R27');
}
const act = (w: MatrixWorld, f: Row, what: 'apply' | 'undo' | 'dismiss') => w.send(`/v1/books-check/findings/${f.id}/${what}`, {});
const payment = async (w: MatrixWorld, id: string) => w.must(await w.get(`/v1/payments/${id}`), 200);
/** Income typed in MTB3A with no client, and Malafat's payment of the same money on an installment. */
async function twice(w: MatrixWorld) {
  const mine = await w.must(await w.send('/v1/income', { kind: 'received', amount: '400.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
  const theirs = await w.must(await w.pay(w.key, [{ receivableId: (await w.installment()).id, amount: '400.00' }]), 201);
  return { mine, theirs };
}

describe('the same payment twice (MUT-2560)', () => {
  it('lists the pair once; the one recorded in MTB3A stays and takes the client and what was paid', async () => {
    const w = await world();
    const { mine, theirs } = await twice(w);
    const found = await check(w);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ action: 'JOIN_PAYMENTS', confidence: 'SUGGESTED', actionArgs: { keepPaymentId: mine.id, keepFrom: 'MTB3A', dropPaymentId: theirs.id, dropFrom: 'MALAFAT', dropCustomer: w.customer.name, blocked: null } });
    await w.must(await act(w, found[0]!, 'apply'), 200);
    expect(await payment(w, mine.id)).toMatchObject({ status: 'POSTED', customerId: w.customer.id, unallocated: '0.00' });
    expect(await payment(w, theirs.id)).toMatchObject({ status: 'REVERSED', reversalReason: 'same_payment' });
    expect(await check(w)).toEqual([]);
  });

  it('the one that paid an entry an invoice was issued for stays, and keeps paying it', async () => {
    const w = await world();
    const { mine, theirs } = await twice(w);
    const [before] = await check(w);
    const [paid] = await w.h.store.payments.listAllocations(w.firm.organizationId, theirs.id);
    (w.h.store as unknown as { recs: Map<string, { origin: string }> }).recs.get(paid!.receivableId)!.origin = 'ISSUED_DOCUMENT';
    // Found before the invoice was issued: which one stays has changed, so nothing is joined.
    expect((await act(w, before!, 'apply')).status).toBe(409);
    expect(await payment(w, theirs.id)).toMatchObject({ status: 'POSTED', unallocated: '0.00' });

    const [found] = await check(w);
    expect(found).toMatchObject({ actionArgs: { keepPaymentId: theirs.id, dropPaymentId: mine.id, blocked: null } });
    await w.must(await act(w, found!, 'apply'), 200);
    expect(await payment(w, theirs.id)).toMatchObject({ status: 'POSTED', unallocated: '0.00' });
    expect(await payment(w, mine.id)).toMatchObject({ status: 'REVERSED' });
  });

  it('is taken back while nothing changed', async () => {
    const w = await world('Bookkeeper');
    const { mine, theirs } = await twice(w);
    const [f] = await check(w);
    await w.must(await act(w, f!, 'apply'), 200);
    expect(await w.must(await act(w, f!, 'undo'), 200)).toMatchObject({ undone: true });
    expect(await payment(w, mine.id)).toMatchObject({ status: 'POSTED', customerId: null });
    expect(await payment(w, theirs.id)).toMatchObject({ status: 'POSTED', customerId: w.customer.id, unallocated: '0.00' });
  });

  it('Ignore holds; a payment changed since the check is not joined', async () => {
    const w = await world();
    const { mine } = await twice(w);
    const [f] = await check(w);
    await w.must(await w.send(`/v1/payments/${mine.id}/reverse`, { reason: 'Mistake' }), 200);
    expect((await act(w, f!, 'apply')).status).toBe(409);

    const other = await world();
    await twice(other);
    const [ignored] = await check(other);
    await other.must(await act(other, ignored!, 'dismiss'), 200);
    expect(await check(other)).toEqual([]);
  });

  it('an ignored pair does not hide a third entry of the same money', async () => {
    const w = await world();
    const { mine, theirs } = await twice(w);
    const [first] = await check(w);
    await w.must(await act(w, first!, 'dismiss'), 200);
    const third = await w.must(await w.send('/v1/income', { kind: 'received', amount: '400.00', currency: 'ILS', occurredOn: w.today }, w.partnerHeaders), 201);
    const found = await check(w);
    expect(found).toHaveLength(1);
    const pair = [found[0]!.actionArgs.keepPaymentId, found[0]!.actionArgs.dropPaymentId];
    expect(pair).toContain(third.id);
    expect(pair.some((id) => id === mine.id || id === theirs.id)).toBe(true);
  });

  it('two that a bank statement shows apart since the check are not joined', async () => {
    const w = await world();
    const { mine, theirs } = await twice(w);
    const [f] = await check(w);
    for (const [i, id] of [mine.id, theirs.id].entries()) ((w.h.store as unknown as { pays: Map<string, { statementLinkConfirmId: string | null }> }).pays.get(id))!.statementLinkConfirmId = `row-${i}`;
    expect((await act(w, f!, 'apply')).status).toBe(409);
    expect(await payment(w, theirs.id)).toMatchObject({ status: 'POSTED' });
  });

  it('taking it back is in the restored payment’s own history', async () => {
    const w = await world();
    const { theirs } = await twice(w);
    const [f] = await check(w);
    await w.must(await act(w, f!, 'apply'), 200);
    await w.must(await act(w, f!, 'undo'), 200);
    const history = await w.h.store.audit.list(w.firm.organizationId, { entityType: 'payment', entityId: theirs.id, action: 'payment.restored' }, { limit: 5, cursor: null });
    expect(history.items).toHaveLength(1);
  });

  it('an undone capture is no pair, and nothing is looked for while the switch is off', async () => {
    const w = await world();
    const { mine } = await twice(w);
    await w.must(await w.send(`/v1/payments/${mine.id}/reverse`, { reason: 'Mistake' }), 200);
    expect(await check(w)).toEqual([]);
    const off = await world('Partner', false);
    await off.must(await off.pay(off.key, [], '400.00'), 201);
    await off.must(await off.pay(off.key, [], '400.00'), 201);
    expect(await check(off)).toEqual([]);
  });
});
