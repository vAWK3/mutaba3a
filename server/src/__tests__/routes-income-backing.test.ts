import { describe, expect, it } from 'vitest';
import { formatTally, incomeBackingReport } from '../scripts/report-income-backing.js';
import { ADMIN, accountantHarness, businessOf, idem, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/**
 * MUT-2027 (epic MUT-2025): business income rows carry `backing`, derived on read; personal profiles never do. Today
 * is 2026-11-06 in this harness.
 */
async function invoicing(h: AccountantHarness) {
  const owner = await person(h);
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json({ legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', address: 'Main St 1', city: 'Nazareth', phone: '0501234567' }, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const rami = (await read(await h.app.request('/v1/customers', json({ name: 'Rami Haddad' }, { ...on, ...idem() })))) as { id: string; version: number };
  const prefer = await h.app.request(`/v1/customers/${rami.id}`, json({ documentsPreference: 'TAX_INVOICE_FIRST' }, { ...on, 'if-match': String(rami.version) }, 'PATCH'));
  expect(prefer.status).toBe(200);
  return { owner, profileId, on, rami };
}

type Headers = Record<string, string>;
const income = async (h: AccountantHarness, on: Headers, kind: 'owed' | 'received', amount: string, customerId: string | null, extra: Record<string, unknown> = {}) =>
  (await read(await h.app.request('/v1/income', json({ kind, amount, currency: 'ILS', occurredOn: '2026-11-04', ...(customerId ? { customerId } : {}), ...extra }, { ...on, ...idem() })))) as { id: string };
const get = async (h: AccountantHarness, on: Headers, path: string) => read(await h.app.request(path, { headers: on }));
const shape = (b: { state: string; overdue: boolean; awaiting: string | null; documents: Array<{ docType: string; roles: string[] }> }) => ({ ...b, documents: b.documents.map((d) => `${d.docType}:${d.roles.join('+')}`) });

describe('income backing on the routes (MUT-2027)', () => {
  it('AC1: an Owed is To issue, then billed by its tax invoice; its receipt proves the payment, on every route that lists it', async () => {
    const h = accountantHarness();
    const w = await invoicing(h);
    const owed = await income(h, w.on, 'owed', '3400.00', w.rami.id);
    const before = (await get(h, w.on, '/v1/receivables')).items.find((r: { id: string }) => r.id === owed.id);
    expect(shape(before.backing)).toEqual({ state: 'TO_COLLECT', overdue: false, awaiting: 'TO_ISSUE', documents: [] });

    const issued = await read(await h.app.request('/v1/documents-due/issue', json({ customerId: w.rami.id, items: [{ kind: 'owed', id: owed.id }] }, { ...w.on, ...idem() })));
    expect(issued.issued).toBe(1);
    expect(shape((await get(h, w.on, `/v1/receivables/${owed.id}`)).backing)).toEqual({ state: 'TO_COLLECT', overdue: false, awaiting: null, documents: ['TAX_INVOICE:BILLS'] });

    const paid = await income(h, w.on, 'received', '1000.00', w.rami.id);
    const payment = await get(h, w.on, `/v1/payments/${paid.id}`);
    // Money in with no receipt yet: To issue, and nothing proves it.
    expect(payment.backing).toMatchObject({ state: 'COLLECTED', awaiting: 'TO_ISSUE' });
    await read(await h.app.request('/v1/documents-due/issue', json({ customerId: w.rami.id, items: [{ kind: 'received', id: paid.id }] }, { ...w.on, ...idem() })));
    const proved = (await get(h, w.on, '/v1/payments')).items.find((p: { id: string }) => p.id === paid.id);
    expect(shape(proved.backing)).toMatchObject({ state: 'COLLECTED', awaiting: null, documents: ['TAX_INVOICE:BILLS', 'RECEIPT:PROVES_PAYMENT'] });
    expect(shape((await get(h, w.on, `/v1/receivables/${owed.id}`)).backing)).toEqual({ state: 'PARTLY_COLLECTED', overdue: false, awaiting: null, documents: ['TAX_INVOICE:BILLS', 'RECEIPT:PROVES_PAYMENT'] });

    const feed = await get(h, w.on, `/v1/entries?profileId=${w.profileId}`);
    const rows = feed.items.filter((e: { kind: string }) => e.kind === 'owed' || e.kind === 'received');
    expect(rows.length).toBeGreaterThanOrEqual(1);
    for (const row of rows) expect(row.backing).toBeDefined();
  });

  it('MUT-2077: a To issue item says where its money stands: an Owed To collect, then Partly collected with what is left; a Received Collected', async () => {
    const h = accountantHarness();
    const w = await invoicing(h);
    const owed = await income(h, w.on, 'owed', '3400.00', w.rami.id);
    const items = async () => ((await get(h, w.on, '/v1/documents-due')).groups as Array<{ items: Array<{ entry: { id: string }; backing?: { state: string; remaining: { value?: string } | string | null; gross: unknown } }> }>).flatMap((g) => g.items);
    const owedItem = async () => (await items()).find((i) => i.entry.id === owed.id)!;
    expect((await owedItem()).backing).toMatchObject({ state: 'TO_COLLECT' });
    const part = await h.app.request(`/v1/receivables/${owed.id}/settle`, json({ amount: '1000.00', paidAt: '2026-11-05' }, { ...w.on, ...idem() }));
    expect(part.status, await part.clone().text()).toBe(201);
    const paid = await income(h, w.on, 'received', '70.00', w.rami.id);
    const partly = (await owedItem()).backing!;
    expect(partly.state).toBe('PARTLY_COLLECTED');
    expect(JSON.stringify(partly.remaining)).toContain('2400');
    expect(JSON.stringify(partly.gross)).toContain('3400');
    expect((await items()).find((i) => i.entry.id === paid.id)!.backing).toMatchObject({ state: 'COLLECTED', remaining: null, gross: null });
  });

  it('marked not for invoice: Without document', async () => {
    const h = accountantHarness();
    const w = await invoicing(h);
    const owed = (await read(await h.app.request('/v1/income', json({ kind: 'owed', amount: '50.00', currency: 'ILS', occurredOn: '2026-11-04', customerId: w.rami.id }, { ...w.on, ...idem() })))) as { id: string; version: number };
    const marked = await h.app.request('/v1/documents-due/not-for-invoice', json({ items: [{ kind: 'owed', id: owed.id, version: owed.version }], value: true }, { ...w.on, ...idem() }));
    expect(marked.status, await marked.clone().text()).toBe(200);
    expect((await get(h, w.on, `/v1/receivables/${owed.id}`)).backing.awaiting).toBe('WITHOUT_DOCUMENT');
  });

  it('AC3: a personal profile never carries backing, on any route', async () => {
    const h = accountantHarness();
    const owner = await person(h);
    const on = owner.on(owner.personalId);
    const owed = await income(h, on, 'owed', '120.00', null);
    const paid = await income(h, on, 'received', '80.00', null);
    const answers = [
      await get(h, on, '/v1/receivables'),
      await get(h, on, `/v1/receivables/${owed.id}`),
      await get(h, on, '/v1/payments'),
      await get(h, on, `/v1/payments/${paid.id}`),
      await get(h, on, `/v1/entries?profileId=${owner.personalId}`),
      await get(h, on, '/v1/profile-entries'),
    ];
    for (const answer of answers) expect(JSON.stringify(answer)).not.toContain('"backing"');
  });

  it('AC5: the read-only report counts per currency, kind, state and awaiting, and writes nothing', async () => {
    const h = accountantHarness();
    const w = await invoicing(h);
    await income(h, w.on, 'owed', '100.00', w.rami.id);
    await income(h, w.on, 'owed', '200.00', w.rami.id);
    await income(h, w.on, 'received', '30.00', w.rami.id);
    const before = JSON.stringify(await get(h, w.on, '/v1/receivables'));
    const rows = await incomeBackingReport(h.store, w.profileId, new Date('2026-11-06T10:00:00Z'));
    expect(rows).toEqual([
      { currency: 'ILS', kind: 'owed', state: 'TO_COLLECT', awaiting: 'TO_ISSUE', count: 2 },
      { currency: 'ILS', kind: 'received', state: 'COLLECTED', awaiting: 'TO_ISSUE', count: 1 },
    ]);
    expect(formatTally(rows!)).toContain('TO_ISSUE');
    expect(JSON.stringify(await get(h, w.on, '/v1/receivables'))).toBe(before);
    expect(await incomeBackingReport(h.store, '00000000-0000-4000-8000-000000000000', new Date())).toBeNull();
  });
});
