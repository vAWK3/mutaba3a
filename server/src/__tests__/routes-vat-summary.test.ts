import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-313 (firm-books §7, D9, D11): the VAT summary over the routes. Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER; today
 * is 2026-11-29 and the period is September–October. Invoice basis: a half-paid bill's VAT counts once.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const NOW = new Date('2026-11-29T09:00:00Z');

function harness() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store };
}
type Harness = ReturnType<typeof harness>;

const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});
const idem = () => ({ 'idempotency-key': `key-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

async function person(h: Harness, organizationId: string, displayName: string) {
  const email = `p${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName, organizationId, locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const base = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN };
  const on = (extra: Record<string, string> = {}) => ({ ...base, 'x-mutaba3a-profile': organizationId, ...extra });
  return { userId: created.user.id as string, personalId: created.personalProfile.id as string, me: (extra: Record<string, string> = {}) => ({ ...base, ...extra }), on };
}

const putRole = (h: Harness, organizationId: string, userId: string, role: string) =>
  h.app.request(`/admin/v1/organizations/${organizationId}/members/${userId}/role`, json({ role }, admin, 'PUT'));

/** An operator firm with firm features on: Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER. */
async function setup() {
  const h = harness();
  const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const rana = await person(h, firm.id, 'Rana Saleh');
  const lina = await person(h, firm.id, 'Lina Odeh');
  const omar = await person(h, firm.id, 'Omar Haddad');
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, admin, 'PATCH'))).status).toBe(200);
  expect((await putRole(h, firm.id, omar.userId, 'SUBMITTER')).status).toBe(200);
  return { h, firm, rana, lina, omar };
}




const errorOf = async (res: Response) => (await read(res)).error;
const Q = 'from=2026-09-01&to=2026-10-31';

async function seeded() {
  const s = await setup();
  const { h, firm, lina } = s;
  const vat = { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 };
  const expense = (body: object) => h.app.request('/v1/expenses', json({ currency: 'ILS', ...body }, lina.on(idem())));
  // Sales: 170.00 of VAT on a receivable posted 10-05, and one in November (outside).
  const customer = await h.store.customers.create({ organizationId: firm.id, name: 'Haddad Trading' } as never, NOW);
  const owed = (postingDate: string, vatMinor: bigint) =>
    h.store.receivables.createAdjustment({ organizationId: firm.id, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 100000n, vatMinor, grossMinor: 100000n + vatMinor, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700, title: 'Fee', dueDate: '2026-12-01', postingDate, postedAt: NOW, createdByUserId: lina.userId, requestId: null }, NOW);
  await owed('2026-10-05', 17000n);
  await owed('2026-11-02', 99900n);
  // Purchases: a bill of 117.00 (VAT 17.00) half paid on 10-20, a standalone expense (VAT 8.50), one with no VAT, one in JOD, one deleted.
  const billRes = await h.app.request('/v1/bills', json({ vendor: 'Al-Quds Stationery', currency: 'ILS', amount: '117.00', vat, issueDate: '2026-10-10', dueDate: '2026-12-01', title: 'Paper' }, lina.on(idem())));
  expect(billRes.status).toBe(201);
  const bill = (await read(billRes)) as { id: string };
  const pay = await h.app.request('/v1/bill-payments', json({ currency: 'ILS', amount: '58.50', paidOn: '2026-10-20', method: 'BANK', allocations: [{ billId: bill.id, amount: '58.50' }] }, lina.on(idem())));
  expect(pay.status).toBe(201);
  expect((await expense({ occurredOn: '2026-10-12', amount: '58.50', title: 'Toner', vat })).status).toBe(201);
  expect((await expense({ occurredOn: '2026-10-13', amount: '10.00', title: 'Parking' })).status).toBe(201);
  expect((await expense({ occurredOn: '2026-10-15', amount: '11.700', currency: 'JOD', title: 'Taxi', vat })).status).toBe(201);
  const gone = (await read(await expense({ occurredOn: '2026-10-16', amount: '99.00', title: 'Mistake', vat }))) as { id: string };
  expect((await h.app.request(`/v1/expenses/${gone.id}`, { method: 'DELETE', headers: lina.on() })).status).toBe(204);
  // Waiting and outside the period: left out of every figure.
  await h.store.expenses.create({ organizationId: firm.id, occurredOn: '2026-10-17', amountMinor: 5000n, currency: 'ILS', title: 'Waiting', vendor: null, categoryId: null, customerId: null, projectId: null, notes: null, vatTreatment: 'STANDARD_RATED', vatRateBasisPoints: 1700, netMinor: 4274n, vatMinor: 726n, allocationNumber: null, createdByUserId: lina.userId, approval: 'PENDING' }, NOW);
  expect((await expense({ occurredOn: '2026-11-03', amount: '58.50', title: 'November', vat })).status).toBe(201);
  return s;
}

describe('the VAT summary (MUT-313)', () => {
  it('sums sales and purchases per currency on the invoice basis, a half-paid bill once, and counts what has no VAT apart', async () => {
    const { h, lina } = await seeded();
    const res = await h.app.request(`/v1/summaries/vat?${Q}`, { headers: lina.on() });
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({
      from: '2026-09-01',
      to: '2026-10-31',
      closed: false,
      waitingApprovalCount: 1,
      currencies: [
        { currency: 'ILS', outputVat: '170.00', inputVat: '25.50', inputVatWithTaxInvoice: '0.00', inputVatWithoutTaxInvoice: '25.50', difference: '144.50', unrecordedCount: 1 },
        { currency: 'JOD', outputVat: '0.000', inputVat: '1.700', inputVatWithTaxInvoice: '0.000', inputVatWithoutTaxInvoice: '1.700', difference: '-1.700', unrecordedCount: 0 },
      ],
    });
  });

  it('lists the rows behind each side, and they add up to its figure', async () => {
    const { h, lina } = await seeded();
    const rows = async (currency: string, side: string, extra = '') => read(await h.app.request(`/v1/summaries/vat/rows?${Q}&currency=${currency}&side=${side}${extra}`, { headers: lina.on() }));
    const output = await rows('ILS', 'output');
    expect(output.items.map((r: Loose) => [r.kind, r.vat])).toEqual([['receivable', '170.00']]);
    const input = await rows('ILS', 'input');
    expect(input.items.map((r: Loose) => [r.kind, r.date, r.vat])).toEqual([['expense', '2026-10-12', '8.50'], ['bill', '2026-10-10', '17.00']]);
    const unrecorded = await rows('ILS', 'unrecorded');
    expect(unrecorded.items).toHaveLength(1);
    expect(unrecorded.items[0]).toMatchObject({ kind: 'expense', title: 'Parking', vat: null });
    const paged = await rows('ILS', 'input', '&limit=1');
    expect(paged.items).toHaveLength(1);
    expect(paged.nextCursor).not.toBeNull();
    const next = await rows('ILS', 'input', `&limit=1&cursor=${paged.nextCursor}`);
    expect(next.items[0].kind).toBe('bill');
    expect(next.nextCursor).toBeNull();
  });

  it('nets receivable credit notes from sales VAT in the period they are issued, each as its own negative row (MUT-1199)', async () => {
    const { h, firm, lina } = await seeded();
    const [october] = (await h.store.receivables.list(firm.id, { postedFrom: '2026-10-01', postedTo: '2026-10-31' }, { limit: 10, cursor: null })).items;
    const [november] = (await h.store.receivables.list(firm.id, { postedFrom: '2026-11-01', postedTo: '2026-11-30' }, { limit: 10, cursor: null })).items;
    const credit = (receivableId: string, effectiveDate: string, vatMinor: bigint) =>
      h.store.receivables.credit(firm.id, receivableId, { amountMinor: 2000n + vatMinor, netMinor: 2000n, vatMinor, reason: 'Discount', reasonCode: 'DISCOUNT', effectiveDate, requestId: null }, NOW);
    // Issued inside the period (against the October receivable), and one issued in November (outside, any receivable).
    expect(await credit(october!.id, '2026-10-20', 340n)).not.toBeNull();
    expect(await credit(november!.id, '2026-11-05', 900n)).not.toBeNull();
    const summary = await read(await h.app.request(`/v1/summaries/vat?${Q}`, { headers: lina.on() }));
    expect(summary.currencies[0]).toEqual({ currency: 'ILS', outputVat: '166.60', inputVat: '25.50', inputVatWithTaxInvoice: '0.00', inputVatWithoutTaxInvoice: '25.50', difference: '141.10', unrecordedCount: 1 });
    const rows = await read(await h.app.request(`/v1/summaries/vat/rows?${Q}&currency=ILS&side=output`, { headers: lina.on() }));
    expect(rows.items.map((r: Loose) => [r.kind, r.date, r.net, r.vat, r.gross])).toEqual([
      ['credit', '2026-10-20', '-20.00', '-3.40', '-23.40'],
      ['receivable', '2026-10-05', '1000.00', '170.00', '1170.00'],
    ]);
    // November's credit nets in November (999.00 of sales VAT less 9.00), and October's credit not at all.
    const nov = await read(await h.app.request('/v1/summaries/vat?from=2026-11-01&to=2026-11-30', { headers: lina.on() }));
    expect(nov.currencies.find((b: Loose) => b.currency === 'ILS').outputVat).toBe('990.00');
  });

  it('says a period is closed once every month in it is', async () => {
    const { h, rana, lina } = await setup();
    expect((await read(await h.app.request(`/v1/summaries/vat?from=2026-10-01&to=2026-10-31`, { headers: lina.on() }))).closed).toBe(false);
    expect((await h.app.request('/v1/close', json({ month: '2026-10' }, rana.on()))).status).toBe(200);
    expect((await read(await h.app.request(`/v1/summaries/vat?from=2026-10-01&to=2026-10-31`, { headers: lina.on() }))).closed).toBe(true);
    expect((await read(await h.app.request(`/v1/summaries/vat?${Q}`, { headers: lina.on() }))).closed).toBe(true);
  });

  it('is read by an owner and a bookkeeper, refused to a submitter', async () => {
    const { h, rana, omar } = await seeded();
    expect((await h.app.request(`/v1/summaries/vat?${Q}`, { headers: rana.on() })).status).toBe(200);
    expect((await h.app.request(`/v1/summaries/vat?${Q}`, { headers: omar.on() })).status).toBe(403);
    expect((await h.app.request(`/v1/summaries/vat/rows?${Q}&currency=ILS&side=output`, { headers: omar.on() })).status).toBe(403);
  });

  it('refuses a period that runs backwards or past a year', async () => {
    const { h, lina } = await setup();
    expect(await errorOf(await h.app.request('/v1/summaries/vat?from=2026-10-31&to=2026-10-01', { headers: lina.on() }))).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'END_BEFORE_START' } });
    expect(await errorOf(await h.app.request('/v1/summaries/vat?from=2025-01-01&to=2026-10-01', { headers: lina.on() }))).toMatchObject({ code: 'VALIDATION_FAILED', details: { reason: 'RANGE_TOO_LONG' } });
  });

  it('an empty period answers no currencies and the waiting count', async () => {
    const { h, lina } = await setup();
    expect(await read(await h.app.request('/v1/summaries/vat?from=2026-01-01&to=2026-02-28', { headers: lina.on() }))).toEqual({ from: '2026-01-01', to: '2026-02-28', closed: false, waitingApprovalCount: 0, currencies: [] });
  });
});
