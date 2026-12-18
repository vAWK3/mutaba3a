import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';
import { accountantHarness, ADMIN, businessOf, idem, issuingHarness, json, person, read, receiptOnExpense, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1988 (epic MUT-1986, ADR-562): search and filters over the full history for the phone's Expenses and Income
 * lists: `q`, `paidWith`, `vendorId`, `amountMin`/`amountMax` and `count=only` on GET /v1/expenses, /v1/receivables and
 * /v1/issued-documents. The storage rules are in store-contract-list-search.ts; this file proves the routes.
 */
const ISSUER = { legalName: 'Barmajiyat Ltd.', vatId: '123456782', dealerType: 'COMPANY', city: 'Nazareth', address: 'Main St 1', phone: '0501234567', email: 'billing@barmajiyat.example.com' };

async function world(h: AccountantHarness) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  expect((await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN })).status).toBe(200);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  const on = owner.on(profileId);
  expect((await h.app.request('/v1/issuer', json(ISSUER, on, 'PUT'))).status).toBe(200);
  expect((await h.app.request('/v1/issuing/numbering', json({ alreadyIssuing: false }, on, 'PUT'))).status).toBe(200);
  const get = async (path: string, headers = on) => read(await h.app.request(path, { headers }));
  const expense = async (body: Record<string, unknown>) => {
    const res = await h.app.request('/v1/expenses', json({ occurredOn: '2026-11-01', amount: '12.00', currency: 'ILS', ...body }, { ...on, ...idem() }));
    expect(res.status, JSON.stringify(body)).toBe(201);
    return (await read(res)) as Loose;
  };
  const customer = async (name: string) => (await read(await h.app.request('/v1/customers', json({ name }, { ...on, ...idem() })))) as Loose;
  const invoice = async (customerId: string, unitPrice: string, documentDate = '2026-11-05') => {
    const body = { docType: 'TAX_INVOICE', documentDate, currency: 'ILS', language: 'en', customerId, lines: [{ description: 'Development', kind: 'SERVICE', quantity: '1', unitPrice }] };
    const res = await h.app.request('/v1/issued-documents', json(body, { ...on, ...idem() }));
    expect(res.status, await res.clone().text()).toBe(201);
    return (await read(res)) as Loose;
  };
  return { owner, profileId, on, get, expense, customer, invoice };
}

describe('GET /v1/expenses: search and filters (MUT-1988)', () => {
  it('q finds the title, notes, supplier and an amount in Arabic-Indic digits; % and _ are literal; the filters combine', async () => {
    const h = issuingHarness();
    const w = await world(h);
    await w.expense({ title: 'Printer toner', vendor: 'Carmel Print', amount: '125.00', paidWith: 'CARD' });
    await w.expense({ title: 'Lunch', notes: 'with the toner rep', paidWith: 'CASH', amount: '60.00' });
    await w.expense({ title: '100% cotton', amount: '40.00', paidWith: 'BANK' });
    await w.expense({ title: 'snake_case', amount: '8.00' });
    const titles = async (query: string) => (await w.get(`/v1/expenses?${query}`)).items.map((e: Loose) => e.title).sort();
    expect(await titles('q=TONER')).toEqual(['Lunch', 'Printer toner']);
    expect(await titles('q=carmel')).toEqual(['Printer toner']);
    expect(await titles(`q=${encodeURIComponent('١٢٥')}`)).toEqual(['Printer toner']);
    expect(await titles('q=%25')).toEqual(['100% cotton']);
    expect(await titles('q=_')).toEqual(['snake_case']);
    expect(await titles('paidWith=CARD&paidWith=CASH')).toEqual(['Lunch', 'Printer toner']);
    expect(await titles('paidWith=BANK')).toEqual(['100% cotton']);
    expect(await titles('q=toner&paidWith=CASH')).toEqual(['Lunch']);
    expect(await titles('currency=ILS&amountMin=50.00&amountMax=200.00')).toEqual(['Lunch', 'Printer toner']);
    expect(await titles('currency=ILS&amountMin=100.00&q=toner&paidWith=CARD&from=2026-11-01&to=2026-11-30')).toEqual(['Printer toner']);
    const supplier = (await w.get('/v1/expenses?q=carmel')).items[0].vendorId as string;
    expect(await titles(`vendorId=${supplier}`)).toEqual(['Printer toner']);
  });

  it('amount filters need a currency and a sane range; q is 1 to 100 characters', async () => {
    const h = issuingHarness();
    const w = await world(h);
    const status = async (query: string) => {
      const res = await h.app.request(`/v1/expenses?${query}`, { headers: w.on });
      return { status: res.status, body: await read(res) };
    };
    const noCurrency = await status('amountMin=10.00');
    expect(noCurrency.status).toBe(422);
    expect(noCurrency.body.error.details.reason).toBe('AMOUNT_NEEDS_CURRENCY');
    expect((await status('currency=ILS&amountMin=10.00&amountMax=5.00')).body.error.details.reason).toBe('AMOUNT_RANGE_INVALID');
    expect((await status('currency=ILS&amountMin=10.001')).body.error.details.reason).toBe('AMOUNT_INVALID');
    expect((await status('q=')).status).toBe(422);
    expect((await status(`q=${'x'.repeat(101)}`)).status).toBe(422);
    expect((await status('paidWith=BITCOIN')).status).toBe(422);
  });

  it('pages stay stable with q and filters: every row once, and count=only equals the pages', async () => {
    const h = issuingHarness();
    const w = await world(h);
    for (let i = 0; i < 7; i++) await w.expense({ title: `Invoice ${i}`, occurredOn: i % 2 ? '2026-11-02' : '2026-11-03', paidWith: 'CARD' });
    await w.expense({ title: 'Other', paidWith: 'CASH' });
    const query = 'q=invoice&paidWith=CARD&currency=ILS&amountMin=1.00';
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Loose = await w.get(`/v1/expenses?${query}&limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      ids.push(...page.items.map((e: Loose) => e.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(ids).toHaveLength(7);
    expect(new Set(ids).size).toBe(7);
    expect(await w.get(`/v1/expenses?${query}&count=only`)).toMatchObject({ count: 7, items: [] });
    expect(await w.get('/v1/expenses?q=nothing-like-this&count=only')).toMatchObject({ count: 0, items: [] });
    expect((await w.get('/v1/expenses?count=only&limit=1')).count).toBe(8);
  });

  it('an accountant searching still sees only expenses with a receipt, and counts only those', async () => {
    const h = issuingHarness();
    const w = await world(h);
    const ink = await w.expense({ title: 'Printer ink' });
    await w.expense({ title: 'Printer paper' });
    await receiptOnExpense(h, w.owner, w.profileId, ink.id);
    const accountant = await shared(h, w.owner, w.profileId);
    const onAs = accountant.on(w.profileId);
    expect((await w.get('/v1/expenses?q=printer', onAs)).items.map((e: Loose) => e.title)).toEqual(['Printer ink']);
    expect(await w.get('/v1/expenses?q=printer&count=only', onAs)).toMatchObject({ count: 1, items: [] });
    expect(await w.get('/v1/expenses?q=printer&count=only')).toMatchObject({ count: 2, items: [] });
  });
});

describe('GET /v1/bills: search and filters (MUT-2014)', () => {
  it('q finds an open bill by supplier, reference or amount; the amount range and count=only agree with the pages', async () => {
    const h = issuingHarness();
    const w = await world(h);
    const bill = async (body: Record<string, unknown>) => {
      const res = await h.app.request('/v1/bills', json({ vendor: 'Carmel Print', currency: 'ILS', amount: '1250.00', issueDate: '2026-11-01', dueDate: '2026-12-24', ...body }, { ...w.on, ...idem() }));
      expect(res.status, await res.clone().text()).toBe(201);
    };
    await bill({ title: 'Toner', reference: 'INV-4471' });
    await bill({ title: 'Cards', amount: '300.00', currency: 'USD', dueDate: '2027-01-10' });
    await bill({ title: 'Paper', vendor: 'Al-Quds Stationery', amount: '117.00' });
    const titles = async (query: string) => (await w.get(`/v1/bills?${query}`)).items.map((b: Loose) => b.title).sort();
    expect(await titles('status=OPEN&q=carmel')).toEqual(['Cards', 'Toner']);
    expect(await titles('q=inv-4471')).toEqual(['Toner']);
    expect(await titles(`q=${encodeURIComponent('١١٧')}`)).toEqual(['Paper']);
    expect(await titles('currency=ILS&amountMin=200.00')).toEqual(['Toner']);
    expect(await titles('q=carmel&from=2026-12-01&to=2026-12-31')).toEqual(['Toner']);
    expect(await w.get('/v1/bills?status=OPEN&q=carmel&count=only')).toMatchObject({ count: 2, items: [], nextCursor: null });
    const noCurrency = await h.app.request('/v1/bills?amountMin=10.00', { headers: w.on });
    expect(noCurrency.status).toBe(422);
    expect((await read(noCurrency)).error.details.reason).toBe('AMOUNT_NEEDS_CURRENCY');
  });
});

describe('GET /v1/receivables: search and filters (MUT-1988)', () => {
  it('q finds the customer name or the amount; from, to and the gross range narrow it; count=only agrees with the pages', async () => {
    const h = issuingHarness();
    const w = await world(h);
    const acme = await w.customer('Acme Digital Ltd.');
    const sami = await w.customer('سامي للتجارة');
    await w.invoice(acme.id, '1000.00', '2026-11-01');
    await w.invoice(acme.id, '250.00', '2026-11-03');
    await w.invoice(sami.id, '400.00', '2026-11-05');
    const grosses = async (query: string) => (await w.get(`/v1/receivables?${query}`)).items.map((r: Loose) => r.gross ?? r.grossAmount ?? r.amount).sort();
    const count = async (query: string) => (await w.get(`/v1/receivables?${query}&count=only`)).count;
    expect(await count('q=acme')).toBe(2);
    expect(await count(`q=${encodeURIComponent('سامي')}`)).toBe(1);
    const samiGross = (await w.get(`/v1/receivables?q=${encodeURIComponent('سامي')}`)).items[0].gross as string;
    const arabicIndic = samiGross.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!).replace('.', '٫');
    expect(await count(`q=${encodeURIComponent(arabicIndic)}`)).toBe(1);
    expect(await count('q=%25')).toBe(0);
    expect(await count('from=2026-11-01&to=2026-11-03')).toBe(2);
    expect(await count('currency=ILS&amountMin=300.00')).toBe(2);
    expect(await count('currency=ILS&amountMin=300.00&amountMax=2000.00&q=سامي')).toBe(1);
    expect(await count('q=acme&status=OPEN&currency=ILS')).toBe(2);
    expect((await grosses('q=acme')).length).toBe(2);
    const page1 = await w.get('/v1/receivables?q=acme&limit=1');
    const page2 = await w.get(`/v1/receivables?q=acme&limit=1&cursor=${encodeURIComponent(page1.nextCursor)}`);
    expect([...page1.items, ...page2.items].map((r: Loose) => r.id).length).toBe(2);
    expect(page2.nextCursor).toBeNull();
    const bad = await h.app.request('/v1/receivables?amountMax=5.00', { headers: w.on });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details.reason).toBe('AMOUNT_NEEDS_CURRENCY');
  });
});

describe('GET /v1/issued-documents: amount range and count=only (MUT-1988)', () => {
  it('keeps the gross range with the other filters; count=only is the chip count of the same filters', async () => {
    const h = issuingHarness();
    const w = await world(h);
    const acme = await w.customer('Acme Digital Ltd.');
    const sami = await w.customer('Sami Trading');
    await w.invoice(acme.id, '1000.00', '2026-11-01');
    await w.invoice(acme.id, '250.00', '2026-11-03');
    await w.invoice(sami.id, '400.00', '2026-11-05');
    const total = async (query: string) => (await w.get(`/v1/issued-documents?${query}`)).items.length;
    const count = async (query: string) => (await w.get(`/v1/issued-documents?${query}&count=only`)).count;
    for (const query of ['currency=ILS', 'currency=ILS&amountMin=300.00', 'currency=ILS&amountMax=300.00', `currency=ILS&amountMin=300.00&customerId=${acme.id}`, 'currency=ILS&from=2026-11-01&to=2026-11-03&q=acme', 'currency=ILS&state=unpaid&amountMin=1.00']) {
      expect(await count(query), query).toBe(await total(query));
    }
    expect(await total('currency=ILS&amountMin=300.00')).toBeGreaterThanOrEqual(1);
    expect(await total('currency=ILS&amountMin=300.00')).toBeLessThan(await total('currency=ILS'));
    const bad = await h.app.request('/v1/issued-documents?amountMin=5.00', { headers: w.on });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details.reason).toBe('AMOUNT_NEEDS_CURRENCY');
  });
});

describe('section_tools (MUT-1988)', () => {
  it('is named in /v1/me features only when SECTION_TOOLS is on', async () => {
    for (const on of [true, false]) {
      const h = accountantHarness(on ? { sectionTools: true } : {});
      const p = await person(h);
      const res = await h.app.request('/v1/me', { headers: p.auth });
      const me = await read(res);
      expect(res.status).toBe(200);
      expect(me.user.features.includes('section_tools')).toBe(on);
      expect(me.user.features.includes('bill_search')).toBe(on);
    }
  });
});

describe('business_terms (MUT-2035)', () => {
  it('is named in /v1/me features only when BUSINESS_TERMS is on', async () => {
    for (const on of [true, false]) {
      const h = accountantHarness(on ? { businessTerms: true } : {});
      const p = await person(h);
      const res = await h.app.request('/v1/me', { headers: p.auth });
      const me = await read(res);
      expect(res.status).toBe(200);
      expect(me.user.features.includes('business_terms')).toBe(on);
    }
  });
});

describe('a firm SUBMITTER searching (MUT-1988)', () => {
  it('sees and counts only their own rows with q', async () => {
    const store = new MemoryLedgerStore();
    const app = createApp({
      store,
      logger: pino({ level: 'silent' }),
      rateLimiter: new SlidingWindowRateLimiter(1_000_000),
      adminToken: ADMIN['x-admin-token'],
      keyEnvironment: 'test',
      version: '0.1.0-test',
      now: () => new Date('2026-11-29T09:00:00Z'),
      sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
    });
    const firm = (await read(await app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)))) as { id: string };
    const people: Record<string, { userId: string; headers: Record<string, string> }> = {};
    for (const [key, email] of [['rana', 'rana@firm.ps'], ['omar', 'omar@firm.ps']] as const) {
      const created = await provisionUser(app, { email, displayName: key, organizationId: firm.id, locale: 'en' });
      const res = await app.request('/v1/sessions', json({ email, password: created.password }, { origin: 'http://localhost' }));
      const token = /__Host-mut_session=([^;]*)/.exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
      people[key] = { userId: created.user.id as string, headers: { cookie: `__Host-mut_session=${token}`, origin: 'http://localhost', 'x-mutaba3a-profile': firm.id } };
    }
    expect((await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [people.rana!.userId] }, ADMIN, 'PATCH'))).status).toBe(200);
    expect((await app.request(`/admin/v1/organizations/${firm.id}/members/${people.omar!.userId}/role`, json({ role: 'SUBMITTER' }, ADMIN, 'PUT'))).status).toBe(200);
    const add = (p: { headers: Record<string, string> }, title: string) => app.request('/v1/expenses', json({ occurredOn: '2026-11-20', amount: '10.00', currency: 'ILS', title }, { ...p.headers, ...idem() }));
    expect((await add(people.rana!, 'Taxi owner')).status).toBe(201);
    expect((await add(people.omar!, 'Taxi submitter')).status).toBe(201);
    const list = async (p: { headers: Record<string, string> }, query: string) => read(await app.request(`/v1/expenses?${query}`, { headers: p.headers }));
    expect((await list(people.omar!, 'q=taxi')).items.map((e: Loose) => e.title)).toEqual(['Taxi submitter']);
    expect(await list(people.omar!, 'q=taxi&count=only')).toMatchObject({ count: 1, items: [] });
    expect(await list(people.rana!, 'q=taxi&count=only')).toMatchObject({ count: 2, items: [] });
  });
});

export type { Person };
