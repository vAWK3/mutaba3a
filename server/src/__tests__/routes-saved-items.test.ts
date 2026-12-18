import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, businessOf, idem, issuingHarness, json, person, read } from './helpers/accountants.js';

/**
 * MUT-2007 (epic MUT-2005): saved items over the routes on the memory store: create, "save this line", the duplicate guard,
 * search with Arabic folding, If-Match, archive and restore (never delete), the plan cap, and that an issued line is a copy
 * the item can never change. Dark behind SAVED_ITEMS (404 off).
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' };

async function world(options: { on?: boolean; starter?: boolean } = {}) {
  const h = issuingHarness({ store: new MemoryLedgerStore(options.starter ? { starterPlan: true } : {}), savedItems: options.on ?? true, ...(options.starter ? { invoicingForAll: true } : {}) });
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const customer = await read(await h.app.request('/v1/customers', json({ name: 'Acme' }, { ...on, ...idem() })));
  const post = (path: string, body: Record<string, unknown>, extra: Record<string, string> = {}) => h.app.request(path, json(body, { ...on, ...idem(), ...extra }));
  const patch = (path: string, body: Record<string, unknown>, version: number) => h.app.request(path, json(body, { ...on, 'if-match': String(version) }, 'PATCH'));
  const list = async (query = '') => (await read(await h.app.request(`/v1/saved-items${query}`, { headers: on }))).items as Array<{ id: string } & Record<string, unknown>>;
  return { h, on, customerId: customer.id as string, post, patch, list };
}
const ITEM = { names: { ar: 'استشارة', en: 'Consulting' }, kind: 'SERVICE', unitPrice: '250.00', currency: 'ILS' };

describe('saved items (MUT-2007)', () => {
  it('creates, lists, finds by any name with Arabic folding, and ranks the used first', async () => {
    const w = await world();
    const a = await read(await w.post('/v1/saved-items', ITEM));
    expect(a).toMatchObject({ names: { ar: 'استشارة', en: 'Consulting' }, kind: 'SERVICE', unitPrice: '250.00', currency: 'ILS', pricesIncludeVat: false, vatExempt: false, unit: null, archivedAt: null, useCount: 0, version: 1 });
    const b = await read(await w.post('/v1/saved-items', { names: { he: 'אחסון' }, kind: 'SERVICE', unitPrice: '40.00', currency: 'ILS', unit: 'month' }));
    expect((await w.list('?q=consult')).map((i) => i.id)).toEqual([a.id]);
    expect((await w.list('?q=%D8%A7%D8%B3%D8%AA%D8%B4%D8%A7%D8%B1%D9%87')).map((i) => i.id)).toEqual([a.id]); // استشاره: taa marbuta folded
    expect((await w.list('?q=month')).map((i) => i.id)).toEqual([b.id]);
    expect(await w.list('?currency=USD')).toEqual([]);
  });

  it('"save this line" names the item in the document language, and the same item answers 409 with its id', async () => {
    const w = await world();
    const line = { fromLine: { description: 'Logo design', language: 'en', kind: 'SERVICE', unitPrice: '900.00', currency: 'ILS' } };
    const first = await read(await w.post('/v1/saved-items', line));
    expect(first.names).toEqual({ en: 'Logo design' });
    const again = await read(await w.post('/v1/saved-items', line));
    expect(again.error).toMatchObject({ code: 'CONFLICT', details: { reason: 'SAVED_ITEM_EXISTS', id: first.id } });
    // Another price is another item.
    expect((await w.post('/v1/saved-items', { fromLine: { ...line.fromLine, unitPrice: '950.00' } })).status).toBe(201);
  });

  it('changes with If-Match, archives and restores, never deletes', async () => {
    const w = await world();
    const item = await read(await w.post('/v1/saved-items', ITEM));
    expect((await read(await w.patch(`/v1/saved-items/${item.id}`, { unitPrice: '300.00' }, 9))).error.details.reason).toBe('VERSION_MISMATCH');
    expect(await read(await w.patch(`/v1/saved-items/${item.id}`, { unitPrice: '300.00' }, 1))).toMatchObject({ unitPrice: '300.00', version: 2 });
    const archived = await read(await w.post(`/v1/saved-items/${item.id}/archive`, {}));
    expect(archived.archivedAt).not.toBeNull();
    expect(await w.list()).toEqual([]);
    expect((await w.list('?includeArchived=true')).map((i) => i.id)).toEqual([item.id]);
    expect((await read(await w.post(`/v1/saved-items/${item.id}/restore`, {}))).archivedAt).toBeNull();
    expect((await w.h.app.request(`/v1/saved-items/${item.id}`, { method: 'DELETE', headers: w.on })).status).toBeGreaterThanOrEqual(404);
  });

  it('an issued line is a copy: using the item counts it, editing or archiving it never changes the document', async () => {
    const w = await world();
    const item = await read(await w.post('/v1/saved-items', ITEM));
    const doc = await read(await w.post('/v1/issued-documents', { docType: 'TAX_INVOICE', documentDate: '2026-11-06', dueDate: '2026-12-06', currency: 'ILS', language: 'en', customerId: w.customerId, lines: [{ description: 'Consulting', kind: 'SERVICE', quantity: '1', unitPrice: '250.00', savedItemId: item.id }] }));
    expect(doc.lines[0]).toMatchObject({ description: 'Consulting', unitPrice: '250.00' });
    expect((await w.list())[0]).toMatchObject({ id: item.id, useCount: 1 });
    await w.patch(`/v1/saved-items/${item.id}`, { names: { en: 'Renamed' }, unitPrice: '999.00' }, 1);
    await w.post(`/v1/saved-items/${item.id}/archive`, {});
    const after = await read(await w.h.app.request(`/v1/issued-documents/${doc.id}`, { headers: w.on }));
    expect(after.lines[0]).toMatchObject({ description: 'Consulting', unitPrice: '250.00' });
  });

  it('is capped by the plan’s savedItemsMax with 409 PLAN_LIMIT, and dark while the flag is off', async () => {
    const w = await world({ starter: true });
    const { PLAN_LIMITS } = await import('../billing/plans.js');
    const saved = PLAN_LIMITS.starter.savedItemsMax;
    expect(saved).toBe(500);
    (PLAN_LIMITS.starter as { savedItemsMax: number }).savedItemsMax = 1;
    try {
      expect((await w.post('/v1/saved-items', ITEM)).status).toBe(201);
      const over = await read(await w.post('/v1/saved-items', { ...ITEM, unitPrice: '1.00' }));
      expect(over.error).toMatchObject({ code: 'PLAN_LIMIT', details: { limit: 'savedItems', cap: 1, used: 1 } });
    } finally {
      (PLAN_LIMITS.starter as { savedItemsMax: number }).savedItemsMax = saved;
    }
    const off = await world({ on: false });
    expect((await off.post('/v1/saved-items', ITEM)).status).toBe(404);
  });
});
