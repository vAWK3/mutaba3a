import { describe, expect, it } from 'vitest';
import { InsufficientCapacity, MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, setIssuesElsewhere, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-85 (ADR-372): POST /v1/receivables/settle — one payment that pays several of a client's Owed entries, one
 * allocation each, and (where invoicing is on) one document per entry in the same step (Basel's option C). Today is
 * 2026-11-06 in this harness.
 */

/** Wraps the next call of `repo.method` (once): `before` runs instead of it, or before it when it returns. */
function armedOnce(store: MemoryLedgerStore, repo: 'payments' | 'audit', method: string, act: (call: () => unknown) => unknown): LedgerStore {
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
            if (!armed) return call();
            armed = false;
            return act(call);
          };
        },
      });
    },
  }) as LedgerStore;
}

async function plainWorld(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner);
  return worldOn(h, owner, profileId);
}

async function invoicingWorld(h: AccountantHarness, opts: { numbering?: boolean } = {}) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  if (opts.numbering !== false) expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  return worldOn(h, owner, profileId);
}

async function worldOn(h: AccountantHarness, owner: Person, profileId: string) {
  const on = owner.on(profileId);
  const client = async (name: string, extra: Record<string, unknown> = {}) => (await read(await h.app.request('/v1/customers', json({ name, ...extra }, { ...on, ...idem() })))) as { id: string; version: number };
  const owed = async (amount: string, customerId: string, opts: { currency?: string; occurredOn?: string } = {}) => {
    const res = await h.app.request('/v1/income', json({ kind: 'owed', amount, currency: opts.currency ?? 'ILS', occurredOn: opts.occurredOn ?? '2026-11-04', customerId }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as { id: string };
  };
  const settle = (body: Record<string, unknown>, key: Record<string, string> = idem()) => h.app.request('/v1/receivables/settle', json(body, { ...on, ...key }));
  const payments = async () => (await read(await h.app.request('/v1/payments', { headers: on }))).items as Loose[];
  const receivable = async (id: string) => read(await h.app.request(`/v1/receivables/${id}`, { headers: on }));
  return { owner, profileId, on, client, owed, settle, payments, receivable, rami: await client('Rami Haddad'), nour: await client('Nour Design') };
}

describe('lump-sum settle: the money (MUT-85)', () => {
  it('one payment, one allocation per entry: two paid in full and part of a third; Owed now drops by the sum', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('1000.00', w.rami.id);
    const b = await w.owed('1500.00', w.rami.id);
    const c = await w.owed('1200.00', w.rami.id);
    const before = await read(await h.app.request(`/v1/summaries/customers/${w.rami.id}`, { headers: w.on }));
    const res = await w.settle({ customerId: w.rami.id, currency: 'ILS', paidAt: '2026-11-05', method: 'BANK', allocations: [{ receivableId: a.id, amount: '1000.00' }, { receivableId: b.id, amount: '1500.00' }, { receivableId: c.id, amount: '500.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await read(res);
    expect(body.payment).toMatchObject({ amount: '3000.00', currency: 'ILS', method: 'BANK', receivedOn: '2026-11-05', origin: 'capture', unallocated: '0.00' });
    expect(body.payment.allocations).toHaveLength(3);
    expect(body.receivables.map((r: Loose) => [r.id, r.status, r.outstanding])).toEqual([
      [a.id, 'PAID', '0.00'],
      [b.id, 'PAID', '0.00'],
      [c.id, 'PARTIALLY_PAID', '700.00'],
    ]);
    // Invoicing is off on this profile: no documents are due, none are issued.
    expect(body.issues).toEqual([]);
    expect(await w.payments()).toHaveLength(1);
    const after = await read(await h.app.request(`/v1/summaries/customers/${w.rami.id}`, { headers: w.on }));
    const ils = (s: Loose) => s.currencies.find((x: Loose) => x.currency === 'ILS');
    expect(Number(ils(before).outstanding) - Number(ils(after).outstanding)).toBe(3000);
    expect(ils(after).unallocated).toBe('0.00');
    // The person's audits: one payment.recorded naming every entry, receivable.settled for each one paid in full.
    const recorded = (await h.store.audit.list(w.profileId, { action: 'payment.recorded' }, { limit: 10, cursor: null })).items;
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ actorType: 'USER', actorId: w.owner.userId, metadata: { receivableIds: [a.id, b.id, c.id], entries: 3, amount: '3000.00', currency: 'ILS' } });
    const settled = (await h.store.audit.list(w.profileId, { action: 'receivable.settled' }, { limit: 10, cursor: null })).items;
    expect(settled.map((e: Loose) => e.entityId).sort()).toEqual([a.id, b.id].sort());
  });

  it('the payment takes the matter its entries share, else none', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const body = await read(await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] }));
    expect(body.payment).toMatchObject({ amount: '300.00', projectId: null, method: 'CASH', receivedOn: '2026-11-06' });
  });

  it('a missing entry, another client’s, Malafat’s or a tax invoice’s answers 404 and writes nothing', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const theirs = await w.owed('100.00', w.nour.id);
    const missing = '00000000-0000-4000-8000-000000000000';
    for (const other of [theirs.id, missing]) {
      const res = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: other, amount: '50.00' }] });
      expect(res.status).toBe(404);
    }
    expect(await w.payments()).toHaveLength(0);
    expect(await w.receivable(a.id)).toMatchObject({ outstanding: '100.00' });
  });

  it('422s carry the allocation reasons and write nothing (over what is owed, twice, another currency, a future date)', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const usd = await w.owed('50.00', w.rami.id, { currency: 'USD' });
    const over = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '250.00' }] });
    expect(over.status).toBe(422);
    expect((await read(over)).error).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'ALLOCATION_EXCEEDS_OUTSTANDING', receivableId: b.id, outstanding: '200.00' } });
    const twice = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '50.00' }, { receivableId: a.id, amount: '50.00' }] });
    expect((await read(twice)).error.details).toMatchObject({ reason: 'ALLOCATION_DUPLICATE' });
    const mixed = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '50.00' }, { receivableId: usd.id, amount: '50.00' }] });
    expect((await read(mixed)).error.details).toMatchObject({ reason: 'CURRENCY_MISMATCH', receivableId: usd.id });
    const future = await w.settle({ customerId: w.rami.id, currency: 'ILS', paidAt: '2026-11-07', allocations: [{ receivableId: a.id, amount: '50.00' }] });
    expect(future.status).toBe(422);
    expect(await w.payments()).toHaveLength(0);
    expect(await w.receivable(b.id)).toMatchObject({ outstanding: '200.00' });
  });

  it('an entry paid elsewhere since it was read is 422 RECEIVABLE_NOT_OPEN, and nothing is written', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    // The phone settled b in the meantime.
    expect((await h.app.request(`/v1/receivables/${b.id}/settle`, json({}, { ...w.on, ...idem() }))).status).toBe(201);
    const stale = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] });
    expect(stale.status).toBe(422);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'RECEIVABLE_NOT_OPEN', receivableId: b.id });
    expect(await w.receivable(a.id)).toMatchObject({ outstanding: '100.00' });
    expect(await w.payments()).toHaveLength(1);
  });

  it('a race lost under the row locks is 409 VERSION_MISMATCH, nothing written', async () => {
    const store = new MemoryLedgerStore();
    const h = accountantHarness({ store: armedOnce(store, 'payments', 'create', () => { throw new InsufficientCapacity('lost'); }) as MemoryLedgerStore });
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const res = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] });
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'VERSION_MISMATCH' } });
    expect(await w.payments()).toHaveLength(0);
  });

  it('the same Idempotency-Key replays the same payment, never a second one', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const body = { customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] };
    const key = idem();
    const first = await read(await w.settle(body, key));
    const again = await w.settle(body, key);
    expect(again.status).toBe(201);
    expect((await read(again)).payment.id).toBe(first.payment.id);
    expect(await w.payments()).toHaveLength(1);
  });

  it('a retry after a 5xx that came after the write returns that payment, not a 422 or a second one', async () => {
    const store = new MemoryLedgerStore();
    let failNext = false;
    const h = accountantHarness({
      store: new Proxy(store, {
        get(target, prop) {
          const value: unknown = Reflect.get(target, prop, target);
          if (typeof value === 'function') return value.bind(target);
          if (prop !== 'receivables' || typeof value !== 'object' || value === null) return value;
          return new Proxy(value, {
            get(r, name) {
              const fn: unknown = Reflect.get(r, name, r);
              if (name !== 'getByIds' || typeof fn !== 'function') return fn;
              return async (...args: unknown[]) => {
                const out = await (fn as (...a: unknown[]) => Promise<unknown>).apply(r, args);
                if (failNext && (await target.payments.list((args[0] as string), {}, { limit: 1, cursor: null })).items.length > 0) {
                  failNext = false;
                  throw new Error('read after write failed');
                }
                return out;
              };
            },
          });
        },
      }) as MemoryLedgerStore,
    });
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const body = { customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] };
    const key = idem();
    failNext = true;
    const first = await w.settle(body, key);
    expect(first.status).toBe(500);
    expect(await w.payments()).toHaveLength(1);
    const retry = await w.settle(body, key);
    expect(retry.status, await retry.clone().text()).toBe(201);
    const retried = await read(retry);
    expect(retried.payment.id).toBe((await w.payments())[0].id);
    expect(await w.payments()).toHaveLength(1);
  });

  it('an entry dated after today may be paid (MUT-392 D2)', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const later = await w.owed('400.00', w.rami.id, { occurredOn: '2026-11-20' });
    const res = await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: later.id, amount: '150.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    expect((await read(res)).receivables[1]).toMatchObject({ id: later.id, outstanding: '250.00' });
  });

  it('the entries feed lists every Owed a lump sum paid (settlesOwedIds); settlesOwedId stays for a single settle', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const c = await w.owed('300.00', w.rami.id);
    const lump = await read(await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] }));
    const single = await read(await h.app.request(`/v1/receivables/${c.id}/settle`, json({}, { ...w.on, ...idem() })));
    const items = (await read(await h.app.request('/v1/entries', { headers: w.on }))).items as Loose[];
    const received = new Map(items.filter((i) => i.kind === 'received').map((i) => [i.income.id, i]));
    expect(received.get(lump.payment.id)).toMatchObject({ settlesOwedId: null });
    expect([...received.get(lump.payment.id).settlesOwedIds].sort()).toEqual([a.id, b.id].sort());
    expect(received.get(single.payment.id)).toMatchObject({ settlesOwedId: c.id, settlesOwedIds: [c.id] });
  });

  it('GET /v1/receivables filters by origin (the drawer reads the client’s open Owed)', async () => {
    const h = accountantHarness();
    const w = await plainWorld(h);
    const a = await w.owed('100.00', w.rami.id);
    const page = await read(await h.app.request(`/v1/receivables?customerId=${w.rami.id}&currency=ILS&status=OPEN&origin=ADJUSTMENT`, { headers: w.on }));
    expect(page.items.map((r: Loose) => r.id)).toEqual([a.id]);
    const none = await read(await h.app.request(`/v1/receivables?customerId=${w.rami.id}&origin=INSTALLMENT`, { headers: w.on }));
    expect(none.items).toEqual([]);
  });
});

describe('lump-sum settle: one document per entry (MUT-85, option C)', () => {
  const docs = async (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicingWorld>>) => (await read(await h.app.request('/v1/issued-documents', { headers: w.on }))).items as Loose[];
  const due = async (h: AccountantHarness, w: Awaited<ReturnType<typeof invoicingWorld>>) => (await read(await h.app.request('/v1/documents-due', { headers: w.on }))).groups.flatMap((g: { items: Loose[] }) => g.items) as Loose[];

  it('each entry gets its own invoice-receipt for its share, linked to the payment and that entry; nothing stays due', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('1000.00', w.nour.id);
    const b = await w.owed('600.00', w.nour.id);
    const res = await w.settle({ customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '1000.00' }, { receivableId: b.id, amount: '400.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await read(res);
    expect(body.issues).toMatchObject([
      { receivableId: a.id, status: 'issued', reason: null, document: { docType: 'TAX_INVOICE_RECEIPT', gross: '1000.00', paymentId: body.payment.id, shareReceivableId: a.id } },
      { receivableId: b.id, status: 'issued', reason: null, document: { docType: 'TAX_INVOICE_RECEIPT', gross: '400.00', paymentId: body.payment.id, shareReceivableId: b.id } },
    ]);
    expect(body.issues[0].document.id).not.toBe(body.issues[1].document.id);
    expect(await docs(h, w)).toHaveLength(2);
    expect((await due(h, w)).filter((i) => i.entry.id === body.payment.id)).toEqual([]);
    // The money stays as recorded: one payment, still a capture.
    expect(await w.payments()).toMatchObject([{ id: body.payment.id, origin: 'capture' }]);
  });

  it('a retry with the same key returns the same payment and documents, never a second of either', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('300.00', w.nour.id);
    const b = await w.owed('200.00', w.nour.id);
    const request = { customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '300.00' }, { receivableId: b.id, amount: '200.00' }] };
    const key = idem();
    const first = await read(await w.settle(request, key));
    const again = await read(await w.settle(request, key));
    expect(again.payment.id).toBe(first.payment.id);
    expect(again.issues.map((i: Loose) => i.document.id)).toEqual(first.issues.map((i: Loose) => i.document.id));
    expect(await docs(h, w)).toHaveLength(2);
  });

  it('issue false records the money only; each share is then due in To issue, and Issue all issues them one by one', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('300.00', w.nour.id);
    const b = await w.owed('200.00', w.nour.id);
    const body = await read(await w.settle({ customerId: w.nour.id, currency: 'ILS', issue: false, allocations: [{ receivableId: a.id, amount: '300.00' }, { receivableId: b.id, amount: '200.00' }] }));
    expect(body.issues).toEqual([
      // MUT-1957: each share carries its next step: it waits in To issue, issued later
      { receivableId: a.id, status: 'not_requested', reason: null, document: null, next: expect.objectContaining({ state: 'WAITS', place: 'TO_ISSUE', why: 'LATER' }) },
      { receivableId: b.id, status: 'not_requested', reason: null, document: null, next: expect.objectContaining({ state: 'WAITS', place: 'TO_ISSUE', why: 'LATER' }) },
    ]);
    const items = (await due(h, w)).filter((i) => i.entry.id === body.payment.id);
    expect(items).toMatchObject([
      { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: body.payment.id }, amount: '300.00', shareOf: a.id, issuable: true },
      { kind: 'TAX_INVOICE_RECEIPT', entry: { kind: 'received', id: body.payment.id }, amount: '200.00', shareOf: b.id, issuable: true },
    ]);
    // An older client sends the entry twice without shareOf: each takes the next share, never the same one twice.
    const issued = await read(await h.app.request('/v1/documents-due/issue', json({ customerId: w.nour.id, items: [{ kind: 'received', id: body.payment.id }, { kind: 'received', id: body.payment.id }] }, { ...w.on, ...idem() })));
    expect(issued.issued).toBe(2);
    expect(issued.results.map((r: Loose) => r.document.shareReceivableId)).toEqual([a.id, b.id]);
    expect((await due(h, w)).filter((i) => i.entry.id === body.payment.id)).toEqual([]);
    // Named by share, an issued one is no longer due.
    const late = await read(await h.app.request('/v1/documents-due/issue', json({ customerId: w.nour.id, items: [{ kind: 'received', id: body.payment.id, shareOf: a.id }] }, { ...w.on, ...idem() })));
    expect(late.results).toMatchObject([{ status: 'refused', reason: 'NOT_DUE' }]);
  });

  it('a refused document is that entry’s answer, the payment stands, and that share waits in To issue', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    // A client with a VAT number and a share over the threshold needs an allocation number; the Tax Authority is off here.
    const big = await w.client('Big Co', { taxId: '516123452' });
    const small = await w.owed('500.00', big.id);
    const large = await w.owed('30000.00', big.id);
    const res = await w.settle({ customerId: big.id, currency: 'ILS', allocations: [{ receivableId: small.id, amount: '500.00' }, { receivableId: large.id, amount: '30000.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await read(res);
    expect(body.payment).toMatchObject({ amount: '30500.00' });
    expect(body.issues).toMatchObject([
      { receivableId: small.id, status: 'issued' },
      { receivableId: large.id, status: 'failed', reason: 'ALLOCATION_NUMBER_REQUIRED', document: null },
    ]);
    expect((await due(h, w)).filter((i) => i.entry.id === body.payment.id)).toMatchObject([{ shareOf: large.id, amount: '30000.00' }]);
  });

  it('a No document client is due nothing per entry', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    expect((await h.app.request(`/v1/customers/${w.rami.id}`, json({ documentsPreference: 'NO_DOCUMENT' }, { ...w.on, 'if-match': String(w.rami.version) }, 'PATCH'))).status).toBe(200);
    const a = await w.owed('100.00', w.rami.id);
    const b = await w.owed('200.00', w.rami.id);
    const body = await read(await w.settle({ customerId: w.rami.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] }));
    expect(body.issues.map((i: Loose) => [i.status, i.reason])).toEqual([['not_due', 'NOT_DUE'], ['not_due', 'NOT_DUE']]);
    expect(await docs(h, w)).toHaveLength(0);
  });

  it('an unfinished setup records the payment and says so for each entry', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h, { numbering: false });
    const a = await w.owed('100.00', w.nour.id);
    const b = await w.owed('200.00', w.nour.id);
    const body = await read(await w.settle({ customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] }));
    expect(body.payment).toMatchObject({ amount: '300.00' });
    expect(body.issues.map((i: Loose) => [i.status, i.reason])).toEqual([['failed', 'ISSUING_SETUP_INCOMPLETE'], ['failed', 'ISSUING_SETUP_INCOMPLETE']]);
  });

  it('one entry is one ordinary settle: its one document is the whole payment’s', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('700.00', w.nour.id);
    const body = await read(await w.settle({ customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '250.00' }] }));
    expect(body.issues).toMatchObject([{ receivableId: a.id, status: 'issued', document: { docType: 'TAX_INVOICE_RECEIPT', gross: '250.00', shareReceivableId: null } }]);
  });

  it('a tax invoice’s Owed is paid by its receipt, never in a lump sum (404, nothing written)', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('100.00', w.nour.id);
    const recorded = await w.owed('3400.00', w.nour.id);
    const invoice = await read(
      await h.app.request(
        '/v1/issued-documents',
        json(
          { docType: 'TAX_INVOICE', documentDate: '2026-11-04', currency: 'ILS', language: 'en', customerId: w.nour.id, fromEntry: { kind: 'owed', id: recorded.id }, pricesIncludeVat: true, lines: [{ description: 'Work', kind: 'SERVICE', quantity: '1', unitPrice: '3400.00', pricesIncludeVat: true }] },
          { ...w.on, ...idem() },
        ),
      ),
    );
    const res = await w.settle({ customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: invoice.receivableId, amount: '100.00' }] });
    expect(res.status).toBe(404);
    expect(await w.payments()).toHaveLength(0);
  });

  it('a lump sum with its documents can’t be undone or redated (the money document guard sees every share)', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('100.00', w.nour.id);
    const b = await w.owed('200.00', w.nour.id);
    const body = await read(await w.settle({ customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '100.00' }, { receivableId: b.id, amount: '200.00' }] }));
    expect(body.issues.every((i: Loose) => i.status === 'issued')).toBe(true);
    const undo = await h.app.request(`/v1/income/${body.payment.id}`, { method: 'DELETE', headers: { ...w.on, ...idem() } });
    expect(undo.status).toBe(409);
    expect((await read(undo)).error.details.reason).toBe('HAS_DOCUMENT');
    expect(await w.payments()).toHaveLength(1);
  });
});

describe('lump-sum settle while the profile issues elsewhere (MUT-1296)', () => {
  it('T29: the money is recorded and each entry is not_due', async () => {
    const h = accountantHarness();
    const w = await invoicingWorld(h);
    const a = await w.owed('1000.00', w.nour.id);
    const b = await w.owed('600.00', w.nour.id);
    await setIssuesElsewhere(h, w.owner, w.profileId, true);
    const res = await w.settle({ customerId: w.nour.id, currency: 'ILS', allocations: [{ receivableId: a.id, amount: '1000.00' }, { receivableId: b.id, amount: '400.00' }] });
    expect(res.status, await res.clone().text()).toBe(201);
    const body = await read(res);
    expect(body.payment).toMatchObject({ amount: '1400.00' });
    expect(body.issues.map((i: Loose) => [i.receivableId, i.status, i.document])).toEqual([[a.id, 'not_due', null], [b.id, 'not_due', null]]);
  });
});
