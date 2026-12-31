import { describe, expect, it } from 'vitest';
import { InsufficientCapacity, MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { PORTAL_ROUTES } from '../routes/portal-routes.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1015 (ADR-373): POST /v1/payments/{paymentId}/apply — a person applies money they logged as Received to their
 * client's Owed entries: an allocation of that payment, never a second one. Today is 2026-11-06 in this harness.
 */

/** The next call of `repo.method` (once) runs `act` instead, with the real call in hand. */
function armedOnce(store: MemoryLedgerStore, repo: 'payments' | 'audit', method: string, act: (call: () => unknown, args: unknown[]) => unknown, when: (args: unknown[]) => boolean = () => true): LedgerStore {
  let armed = true;
  return new Proxy(store, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof value === 'function') return value.bind(target);
      if (prop !== repo || typeof value !== 'object' || value === null) return value;
      return new Proxy(value, {
        get(r, name) {
          const fn: unknown = Reflect.get(r, name, r);
          if (name !== method || typeof fn !== 'function') return fn;
          return (...args: unknown[]) => {
            const call = () => (fn as (...a: unknown[]) => unknown).apply(r, args);
            if (!armed || !when(args)) return call();
            armed = false;
            return act(call, args);
          };
        },
      });
    },
  }) as LedgerStore;
}

async function plainWorld(h: AccountantHarness) {
  const owner = await person(h);
  return worldOn(h, owner, await businessOf(h, owner));
}

async function invoicingWorld(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  return worldOn(h, owner, profileId);
}

async function worldOn(h: AccountantHarness, owner: Person, profileId: string) {
  const on = owner.on(profileId);
  const client = async (name: string, extra: Record<string, unknown> = {}) => (await read(await h.app.request('/v1/customers', json({ name, ...extra }, { ...on, ...idem() })))) as { id: string; version: number };
  const income = async (kind: 'owed' | 'received', amount: string, customerId: string | null, occurredOn = '2026-11-04') => {
    const res = await h.app.request('/v1/income', json({ kind, amount, currency: 'ILS', occurredOn, ...(customerId ? { customerId } : {}) }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const apply = (paymentId: string, body: Record<string, unknown>, key: Record<string, string> = idem()) => h.app.request(`/v1/payments/${paymentId}/apply`, json(body, { ...on, ...key }));
  const payment = async (id: string) => read(await h.app.request(`/v1/payments/${id}`, { headers: on }));
  const receivable = async (id: string) => read(await h.app.request(`/v1/receivables/${id}`, { headers: on }));
  const summary = async (customerId: string) => (await read(await h.app.request(`/v1/summaries/customers/${customerId}`, { headers: on }))).currencies.find((x: Loose) => x.currency === 'ILS');
  return { owner, profileId, on, client, income, apply, payment, receivable, summary, rami: await client('Rami Haddad'), nour: await client('Nour Design') };
}

describe('apply received money: the money (MUT-1015)', () => {
  it('applies to two entries: one paid, one partly; the summary’s unallocated and outstanding drop by the sum', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '400.00', w.rami.id);
    const b = await w.income('owed', '900.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    const before = await w.summary(w.rami.id);
    const res = await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '400.00' }, { receivableId: b.id, amount: '600.00' }] });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await read(res);
    expect(body.payment).toMatchObject({ id: money.id, amount: '1000.00', unallocated: '0.00' });
    expect(body.receivables.map((r: Loose) => [r.id, r.status, r.outstanding])).toEqual([
      [a.id, 'PAID', '0.00'],
      [b.id, 'PARTIALLY_PAID', '300.00'],
    ]);
    expect(body.issues).toEqual([]);
    const after = await w.summary(w.rami.id);
    expect(Number(before.unallocated) - Number(after.unallocated)).toBe(1000);
    expect(Number(before.outstanding) - Number(after.outstanding)).toBe(1000);
    // Never a second payment.
    expect((await read(await h.app.request(`/v1/payments?customerId=${w.rami.id}`, { headers: w.on }))).items).toHaveLength(1);
    const applied = (await h.store.audit.list(w.profileId, { action: 'payment.applied' }, { limit: 10, cursor: null })).items;
    expect(applied).toMatchObject([{ actorType: 'USER', actorId: w.owner.userId, entityId: money.id, metadata: { allocations: [{ receivableId: a.id, amount: '400.00' }, { receivableId: b.id, amount: '600.00' }], unallocatedAfter: '0.00' } }]);
    const settled = (await h.store.audit.list(w.profileId, { action: 'receivable.settled' }, { limit: 10, cursor: null })).items;
    expect(settled.map((e: Loose) => e.entityId)).toEqual([a.id]);
  });

  it('partial use leaves the rest unallocated, and a second apply can use it', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const b = await w.income('owed', '500.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    expect((await read(await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] }))).payment).toMatchObject({ unallocated: '700.00' });
    expect((await read(await w.apply(money.id, { allocations: [{ receivableId: b.id, amount: '500.00' }] }))).payment).toMatchObject({ unallocated: '200.00' });
    expect(await w.summary(w.rami.id)).toMatchObject({ unallocated: '200.00', outstanding: '0.00' });
  });

  it('more than is unallocated, or than an entry owes, is 422 and writes nothing', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '800.00', w.rami.id);
    const b = await w.income('owed', '100.00', w.rami.id);
    const money = await w.income('received', '500.00', w.rami.id);
    const over = await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '600.00' }] });
    expect(over.status).toBe(422);
    expect((await read(over)).error.details).toMatchObject({ reason: 'ALLOCATION_EXCEEDS_PAYMENT' });
    const owes = await w.apply(money.id, { allocations: [{ receivableId: b.id, amount: '150.00' }] });
    expect((await read(owes)).error.details).toMatchObject({ reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', receivableId: b.id, outstanding: '100.00' });
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '500.00' });
    expect(await w.receivable(a.id)).toMatchObject({ outstanding: '800.00' });
  });

  it('another client’s entry, a missing one, someone else’s payment or a Malafat payment answers 404 and writes nothing', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const mine = await w.income('owed', '100.00', w.rami.id);
    const theirs = await w.income('owed', '100.00', w.nour.id);
    const money = await w.income('received', '500.00', w.rami.id);
    expect((await w.apply(money.id, { allocations: [{ receivableId: mine.id, amount: '50.00' }, { receivableId: theirs.id, amount: '50.00' }] })).status).toBe(404);
    expect((await w.apply(money.id, { allocations: [{ receivableId: '00000000-0000-4000-8000-000000000000', amount: '50.00' }] })).status).toBe(404);
    expect((await w.apply('00000000-0000-4000-8000-000000000001', { allocations: [{ receivableId: mine.id, amount: '50.00' }] })).status).toBe(404);
    // A payment recorded by the integration (not this person's capture), on the same profile.
    const { payment: integration } = await h.store.payments.create(
      { organizationId: w.profileId, customerId: w.rami.id, projectId: null, currency: 'ILS', amountMinor: 10_000n, receivedOn: '2026-11-04', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] },
      h.now(),
    );
    expect((await w.apply(integration.id, { allocations: [{ receivableId: mine.id, amount: '50.00' }] })).status).toBe(404);
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '500.00' });
    expect(await w.receivable(mine.id)).toMatchObject({ outstanding: '100.00' });
  });

  it('a payment with no client is 422 CUSTOMER_REQUIRED', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '100.00', w.rami.id);
    const loose = await w.income('received', '100.00', null);
    const res = await w.apply(loose.id, { allocations: [{ receivableId: a.id, amount: '100.00' }] });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CUSTOMER_REQUIRED' });
  });

  it('the same key replays the first answer; nothing is applied twice', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    const key = idem();
    const first = await read(await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '200.00' }] }, key));
    const again = await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '200.00' }] }, key);
    expect(again.status).toBe(200);
    expect((await read(again)).payment).toMatchObject({ unallocated: first.payment.unallocated });
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '800.00' });
  });

  it('a retry after a 5xx that came after the write answers with what was applied, never applying it twice (MUT-709)', async () => {
    const store = new MemoryLedgerStore();
    const h = accountantHarness({ store: armedOnce(store, 'audit', 'append', () => { throw new Error('audit down'); }, (args) => (args[0] as { action: string }).action === 'payment.applied') as MemoryLedgerStore });
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    const key = idem();
    const body = { allocations: [{ receivableId: a.id, amount: '200.00' }] };
    expect((await w.apply(money.id, body, key)).status).toBe(500);
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '800.00' });
    // MUT-2824: other details under the same key are refused, and the key stays the first request's.
    expect((await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '100.00' }] }, key)).status).toBe(422);
    const retry = await w.apply(money.id, body, key);
    expect(retry.status, await retry.clone().text()).toBe(200);
    const retried = await read(retry);
    expect(retried.payment).toMatchObject({ unallocated: '800.00' });
    expect(retried.receivables).toMatchObject([{ id: a.id, outstanding: '100.00' }]);
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '800.00' });
  });

  it('a race lost under the row locks is 409 VERSION_MISMATCH, nothing written', async () => {
    const store = new MemoryLedgerStore();
    const h = accountantHarness({ store: armedOnce(store, 'payments', 'allocate', () => { throw new InsufficientCapacity('lost'); }) as MemoryLedgerStore });
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    const res = await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH' });
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '1000.00' });
  });

  it('an entry settled since it was read is 422 RECEIVABLE_NOT_OPEN; the settle won, the apply wrote nothing', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    expect((await h.app.request(`/v1/receivables/${a.id}/settle`, json({}, { ...w.on, ...idem() }))).status).toBe(201);
    const res = await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'RECEIVABLE_NOT_OPEN' });
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '1000.00' });
  });

  it('after an apply, re-dating the Received with its old version is 409, and undoing it is 409 ALREADY_ALLOCATED', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    const read0 = await w.payment(money.id);
    expect((await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] })).status).toBe(200);
    const redate = await h.app.request(`/v1/income/${money.id}`, json({ occurredOn: '2026-11-01' }, { ...w.on, 'if-match': String(read0.version) }, 'PATCH'));
    expect(redate.status).toBe(409);
    const undo = await h.app.request(`/v1/income/${money.id}`, { method: 'DELETE', headers: { ...w.on, ...idem() } });
    expect(undo.status).toBe(409);
    expect((await read(undo)).error.details.reason).toBe('ALREADY_ALLOCATED');
    expect(await w.payment(money.id)).toMatchObject({ status: 'POSTED', receivedOn: '2026-11-04' });
  });

  it('the entries feed lists the applied entries in settlesOwedIds', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.income('owed', '300.00', w.rami.id);
    const b = await w.income('owed', '700.00', w.rami.id);
    const money = await w.income('received', '1000.00', w.rami.id);
    await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }, { receivableId: b.id, amount: '700.00' }] });
    const items = (await read(await h.app.request('/v1/entries', { headers: w.on }))).items as Loose[];
    const received = items.find((i) => i.kind === 'received' && i.income.id === money.id);
    expect([...received.settlesOwedIds].sort()).toEqual([a.id, b.id].sort());
  });

  it('is served signed out too (PORTAL_ROUTES)', () => {
    const served = new Set<string>();
    const deps = { store: new MemoryLedgerStore(), attachments: { storage: null, urlTtlSeconds: 900 }, fxRates: null, terms: null, billing: false, receiptsLibrary: false };
    for (const factory of PORTAL_ROUTES) for (const r of factory(deps as never).routes) served.add(`${r.method} ${r.path}`);
    expect(served.has('POST /v1/payments/:paymentId/apply')).toBe(true);
    expect(served.has('POST /v1/receivables/settle')).toBe(true);
  });
});

describe('apply received money: documents (MUT-1015, option C)', () => {
  const docs = async (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicingWorld>>) => (await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items as Loose[];
  const due = async (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicingWorld>>) => (await read(await h.app.request('/v1/documents-due', { headers: w.on }))).groups.flatMap((g: { items: Loose[] }) => g.items) as Loose[];

  it('money without a document, all applied to two entries: one invoice-receipt per entry; a retry issues nothing new', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.income('owed', '400.00', w.nour.id);
    const b = await w.income('owed', '600.00', w.nour.id);
    const money = await w.income('received', '1000.00', w.nour.id);
    const key = idem();
    const body = { allocations: [{ receivableId: a.id, amount: '400.00' }, { receivableId: b.id, amount: '600.00' }] };
    const res = await w.apply(money.id, body, key);
    expect(res.status, await res.clone().text()).toBe(200);
    const first = await read(res);
    expect(first.issues).toMatchObject([
      { receivableId: a.id, status: 'issued', document: { docType: 'TAX_INVOICE_RECEIPT', gross: '400.00', paymentId: money.id, shareReceivableId: a.id } },
      { receivableId: b.id, status: 'issued', document: { docType: 'TAX_INVOICE_RECEIPT', gross: '600.00', paymentId: money.id, shareReceivableId: b.id } },
    ]);
    const again = await read(await w.apply(money.id, body, key));
    expect(again.issues.map((i: Loose) => i.document.id)).toEqual(first.issues.map((i: Loose) => i.document.id));
    expect(await docs(h, w)).toHaveLength(2);
    expect((await due(h, w)).filter((i) => i.entry.id === money.id)).toEqual([]);
  });

  it('money partly applied keeps one document for the whole; applied later, it is due nothing new', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.income('owed', '300.00', w.nour.id);
    const b = await w.income('owed', '200.00', w.nour.id);
    const money = await w.income('received', '1000.00', w.nour.id);
    const first = await read(await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] }));
    expect(first.issues).toMatchObject([{ receivableId: a.id, status: 'issued', document: { docType: 'TAX_INVOICE_RECEIPT', gross: '1000.00', paymentId: money.id, shareReceivableId: null } }]);
    const second = await read(await w.apply(money.id, { allocations: [{ receivableId: b.id, amount: '200.00' }] }));
    // MUT-1957: each item carries its next step; the money already has its document, so nothing comes next
    expect(second.issues).toEqual([{ receivableId: b.id, status: 'not_due', reason: 'HAS_DOCUMENT', document: null, next: expect.objectContaining({ state: 'NONE', place: null, why: null }) }]);
    expect(await docs(h, w)).toHaveLength(1);
    expect((await due(h, w)).filter((i) => i.entry.id === money.id)).toEqual([]);
  });

  it('the payments reads say whether a document stands on the money (hasDocument, MUT-412)', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.income('owed', '300.00', w.nour.id);
    const money = await w.income('received', '1000.00', w.nour.id);
    expect(await w.payment(money.id)).toMatchObject({ hasDocument: false });
    await read(await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] }));
    expect(await w.payment(money.id)).toMatchObject({ hasDocument: true });
    const list = await read(await h.app.request('/v1/payments', { headers: w.on }));
    expect(list.items.find((p: Loose) => p.id === money.id)).toMatchObject({ hasDocument: true });
  });

  it('money with its document is 409 HAS_DOCUMENT on an entry with a payment request, and nothing is written', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.income('owed', '300.00', w.nour.id);
    const requested = await w.income('owed', '500.00', w.nour.id);
    const pr = await h.app.request(
      '/v1/issued-documents',
      json(
        { docType: 'PAYMENT_REQUEST', documentDate: '2026-11-04', dueDate: '2026-11-30', currency: 'ILS', language: 'en', customerId: w.nour.id, fromEntry: { kind: 'owed', id: requested.id }, pricesIncludeVat: true, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', pricesIncludeVat: true }] },
        { ...w.on, ...idem() },
      ),
    );
    expect(pr.status, await pr.clone().text()).toBe(201);
    const money = await w.income('received', '1000.00', w.nour.id);
    expect((await read(await w.apply(money.id, { allocations: [{ receivableId: a.id, amount: '300.00' }] }))).issues[0].status).toBe('issued');
    const res = await w.apply(money.id, { allocations: [{ receivableId: requested.id, amount: '500.00' }] });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'HAS_DOCUMENT', receivableId: requested.id });
    expect(await w.receivable(requested.id)).toMatchObject({ outstanding: '500.00' });
    expect(await w.payment(money.id)).toMatchObject({ unallocated: '700.00' });
  });

  it('one entry’s document refused: the money stays applied and that entry’s document waits in To issue', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const big = await w.client('Big Co', { taxId: '516123452' });
    const small = await w.income('owed', '500.00', big.id);
    const large = await w.income('owed', '30000.00', big.id);
    const money = await w.income('received', '30500.00', big.id);
    const body = await read(await w.apply(money.id, { allocations: [{ receivableId: small.id, amount: '500.00' }, { receivableId: large.id, amount: '30000.00' }] }));
    expect(body.payment).toMatchObject({ unallocated: '0.00' });
    expect(body.issues).toMatchObject([
      { receivableId: small.id, status: 'issued' },
      { receivableId: large.id, status: 'failed', reason: 'ALLOCATION_NUMBER_REQUIRED' },
    ]);
    expect((await due(h, w)).filter((i) => i.entry.id === money.id)).toMatchObject([{ shareOf: large.id, amount: '30000.00' }]);
  });

  it('a tax invoice’s Owed is paid by its receipt, never by an apply (404)', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const recorded = await w.income('owed', '3400.00', w.nour.id);
    const invoice = await read(
      await h.app.request(
        '/v1/issued-documents',
        json(
          { docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: w.nour.id, fromEntry: { kind: 'owed', id: recorded.id }, pricesIncludeVat: true, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '3400.00', pricesIncludeVat: true }] },
          { ...w.on, ...idem() },
        ),
      ),
    );
    const money = await w.income('received', '1000.00', w.nour.id);
    expect((await w.apply(money.id, { allocations: [{ receivableId: invoice.receivableId, amount: '1000.00' }] })).status).toBe(404);
  });

  it('issue false applies the money only; its documents wait in To issue', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.income('owed', '400.00', w.nour.id);
    const b = await w.income('owed', '600.00', w.nour.id);
    const money = await w.income('received', '1000.00', w.nour.id);
    const body = await read(await w.apply(money.id, { issue: false, allocations: [{ receivableId: a.id, amount: '400.00' }, { receivableId: b.id, amount: '600.00' }] }));
    expect(body.issues.map((i: Loose) => i.status)).toEqual(['not_requested', 'not_requested']);
    expect((await due(h, w)).filter((i) => i.entry.id === money.id).map((i) => i.shareOf)).toEqual([a.id, b.id]);
  });
});
