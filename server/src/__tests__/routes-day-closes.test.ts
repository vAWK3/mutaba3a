import { describe, expect, it } from 'vitest';
import { businessOf, idem, issuingHarness, json, person, read, shared } from './helpers/accountants.js';

/** MUT-1274: the day close (Z) and its X. */

async function shop(setUp = true) {
  const h = issuingHarness({ invoicingForAll: true });
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Restaurant');
  const on = owner.on(profileId);
  if (setUp) {
    expect((await h.app.request('/v1/issuer', json({ legalName: 'Shop Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
    expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  }
  const sell = async (method: 'CASH' | 'CARD' = 'CASH') => {
    const today = h.now().toISOString().slice(0, 10);
    const res = await h.app.request('/v1/issued-documents', json({ docType: 'TAX_INVOICE_RECEIPT', documentDate: today, currency: 'ILS', language: 'he', payment: { method, receivedOn: today }, lines: [{ description: 'ארוחה', kind: 'SERVICE', quantity: '1', unitPrice: '118.00', pricesIncludeVat: true }], walkIn: {} }, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
  };
  const get = async (path: string) => read(await h.app.request(path, { headers: on }));
  const close = (body: Record<string, unknown> = {}, key = idem()) => h.app.request('/v1/issuing/day-closes', json(body, { ...on, ...key }));
  return { h, owner, profileId, on, sell, get, close };
}

describe('day close (MUT-1274)', () => {
  it('saves what the X showed as Z 1, once a day, and the next day continues as Z 2', async () => {
    const s = await shop();
    await s.sell();
    await s.sell('CARD');
    const x = await s.get('/v1/issuing/day-closes/current');
    expect(x).toMatchObject({ number: null, ranges: { TAX_INVOICE_RECEIPT: { from: 1, to: 2, count: 2 } }, totals: [{ currency: 'ILS', count: 2, gross: '236.00', vat: '36.00', byMethod: { CASH: '118.00', CARD: '118.00' } }] });
    const key = idem();
    const res = await s.close({ openingFloat: '100.00', countedCash: '210.00' }, key);
    expect(res.status, await res.clone().text()).toBe(201);
    const z = await read(res);
    expect(z).toMatchObject({ number: 1, totals: x.totals, ranges: x.ranges, cash: { openingFloat: '100.00', expected: '218.00', counted: '210.00', difference: '-8.00' } });
    expect((await read(await s.close({ openingFloat: '100.00', countedCash: '210.00' }, key))).id).toBe(z.id);
    const again = await s.close();
    expect(again.status).toBe(409);
    expect((await read(again)).error).toMatchObject({ code: 'DAY_ALREADY_CLOSED', details: { number: 1 } });

    s.h.setNow(new Date(s.h.now().getTime() + 24 * 60 * 60 * 1000));
    await s.sell();
    const second = await read(await s.close());
    expect(second).toMatchObject({ number: 2, ranges: { TAX_INVOICE_RECEIPT: { from: 3, to: 3, count: 1 } } });
    expect((await s.get('/v1/issuing/day-closes')).items.map((c: { number: number }) => c.number)).toEqual([2, 1]);
    expect((await s.get(`/v1/issuing/day-closes/${z.id}`)).number).toBe(1);

    const csv = await s.h.app.request('/v1/issuing/day-closes?format=csv', { headers: s.on });
    expect(csv.headers.get('content-type')).toContain('text/csv');
    const bytes = new Uint8Array(await csv.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = new TextDecoder().decode(bytes).trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('מספר,תאריך,מטבע');
    expect(lines[1]).toContain(',ILS,2,236.00,36.00,118.00,118.00,');
  });

  it('closes an empty day, and refuses before invoicing is set up', async () => {
    const empty = await shop();
    expect(await read(await empty.close())).toMatchObject({ number: 1, totals: [], cash: { expected: '0.00', counted: null } });
    const bare = await shop(false);
    const res = await bare.close();
    expect(res.status).toBe(409);
    expect((await read(res)).error.details.reason).toBe('ISSUING_SETUP_INCOMPLETE');
  });

  it('an accountant reads and downloads the closes, and cannot close', async () => {
    const s = await shop();
    await s.sell();
    const z = await read(await s.close());
    const accountant = await shared(s.h, s.owner, s.profileId);
    const theirs = accountant.on(s.profileId);
    for (const path of ['/v1/issuing/day-closes', `/v1/issuing/day-closes/${z.id}`, '/v1/issuing/day-closes/current', '/v1/issuing/day-closes?format=csv']) {
      expect((await s.h.app.request(path, { headers: theirs })).status, path).toBe(200);
    }
    expect((await s.h.app.request('/v1/issuing/day-closes', json({}, { ...theirs, ...idem() }))).status).toBe(403);
  });
});
