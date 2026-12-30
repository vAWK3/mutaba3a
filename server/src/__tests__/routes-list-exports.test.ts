import ExcelJS from 'exceljs';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-2211 (epic MUT-2005, ADR-672): a list exported as it is filtered: the list route's own rows, CSV with a BOM and the
 * formula guard, XLSX right to left for ar and he, one read per ticket, no row in a log or an event.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const admin = { 'x-admin-token': ADMIN_TOKEN };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function setup(options: { listExport?: boolean; maxRows?: number } = {}) {
  const store = new MemoryLedgerStore();
  const storage = new MemoryAttachmentStorage();
  const logs: string[] = [];
  const clock = { now: new Date('2026-12-18T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    listExport: options.listExport ?? true,
    ...(options.maxRows ? { listExportMaxRows: options.maxRows } : {}),
    attachments: storage,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const firm = (await read(await app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const email = `export${++seq}@firm.ps`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', organizationId: firm.id, locale: 'en' });
  expect((await app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [created.user.id] }, admin, 'PATCH'))).status).toBe(200);
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': firm.id };
  const post = (path: string, body: unknown) => app.request(path, json(body, { ...as, 'idempotency-key': `exp-${++seq}-${Math.random().toString(36).slice(2, 8)}` }));
  const get = async (path: string) => read(await app.request(path, { headers: as }));
  const exportList = (body: Record<string, unknown>) => app.request('/v1/list-exports', json({ language: 'en', filters: {}, ...body }, as));
  const stream = (ticket: string) => app.request('/v1/list-exports/stream', json({ ticket }));
  return { app, store, storage, logs, clock, firm, as, post, get, exportList, stream };
}

const text = async (res: Response) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(new Uint8Array(await res.arrayBuffer()));

describe('MUT-2211: customers, expenses, income, documents and suppliers', () => {
  it('a CSV of customers: BOM, header in the language, the formula guard on text, the list route’s rows', async () => {
    const w = await setup();
    await w.post('/v1/customers', { name: 'Haddad Trading', email: 'h@x.com' });
    await w.post('/v1/customers', { name: '=HYPERLINK("http://x")', phone: '050' });
    const started = await read(await w.exportList({ list: 'customers', format: 'csv', language: 'he' }));
    expect(started).toMatchObject({ rows: 2, filename: 'customers-2026-12-18.csv' });
    const res = await w.stream(started.ticket);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('content-disposition')).toContain('customers-2026-12-18.csv');
    const body = await text(res);
    expect(body.startsWith('﻿')).toBe(true);
    expect(body.split('\r\n')[0]).toContain('שם');
    expect(body).toContain('Haddad Trading');
    expect(body).toContain(`'=HYPERLINK`);
    // The same ids as the list route: one row per customer it returns.
    expect((await w.get('/v1/customers')).items).toHaveLength(2);
  });

  it.each([['PS', false], ['JO', false], ['GB', false], ['IL', true], [null, true]] as const)('MUT-2743: a business whose confirmed country is %s reads the tax columns in its own words', async (country, israeli) => {
    const w = await setup();
    const me = await w.get('/v1/me');
    expect((await w.app.request(`/admin/v1/users/${me.user.id}/features/invoicing`, { method: 'PUT', headers: admin })).status).toBe(200);
    const own = await read(await w.post('/v1/profiles', { name: 'Olive', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }));
    if (country) {
      const details = { legalName: 'Olive', addressLine1: '1 Main St', line2: null, city: 'X', region: null, postalCode: null, country, taxNumber: null, email: 'o@x.com' };
      await w.store.billingDetails.save({ organizationId: own.id, details: details as never, expectedVersion: 0, userId: me.user.id, at: w.clock.now });
    }
    const header = async (list: string, language: string) => {
      const res = await w.app.request('/v1/list-exports', json({ list, format: 'csv', language, filters: {} }, { ...w.as, 'x-mutaba3a-profile': own.id }));
      expect(res.status, await res.clone().text()).toBe(200);
      const started = await read(res);
      return (await text(await w.stream(started.ticket))).split('\r\n')[0]!;
    };
    for (const list of ['expenses', 'documents']) {
      expect(/\bVAT\b/.test(await header(list, 'en'))).toBe(israeli);
      expect((await header(list, 'he')).includes('מע״מ')).toBe(israeli);
    }
    expect((await header('customers', 'he')).includes('ח.פ')).toBe(israeli);
  });

  it('expenses with a filter equal what the list returns for it, across page sizes; amounts stay in their currency', async () => {
    const w = await setup();
    const category = await read(await w.post('/v1/expense-categories', { name: 'Fuel' }));
    for (let i = 0; i < 7; i += 1) await w.post('/v1/expenses', { occurredOn: '2026-12-0' + (i + 1), amount: `${10 + i}.50`, currency: i % 2 === 0 ? 'ILS' : 'USD', vendor: `Vendor ${i}`, categoryId: category.id });
    const filtered = await w.get('/v1/expenses?currency=ILS&limit=2');
    expect(filtered.nextCursor).toBeTruthy();
    const started = await read(await w.exportList({ list: 'expenses', format: 'csv', filters: { currency: 'ILS' } }));
    expect(started.rows).toBe(4);
    const lines = (await text(await w.stream(started.ticket))).split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(5);
    expect(lines.slice(1).every((l) => l.includes(',ILS,'))).toBe(true);
    expect(lines.slice(1).join('\n')).toContain('Fuel');
  });

  it('an XLSX: right to left for ar and he, a header row, amounts as numbers; opens with a reader', async () => {
    const w = await setup();
    const customer = await read(await w.post('/v1/customers', { name: 'Haddad Trading' }));
    await w.post('/v1/income', { kind: 'owed', amount: '1200.00', currency: 'ILS', occurredOn: '2026-12-01', customerId: customer.id });
    const started = await read(await w.exportList({ list: 'income', format: 'xlsx', language: 'ar' }));
    expect(started.rows).toBe(1);
    const res = await w.stream(started.ticket);
    expect(res.headers.get('content-type')).toContain('spreadsheetml');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await res.arrayBuffer()) as unknown as ExcelJS.Buffer);
    const sheet = wb.worksheets[0]!;
    expect(sheet.views[0]?.rightToLeft).toBe(true);
    expect(sheet.getRow(1).getCell(1).value).toBe('التاريخ');
    expect(sheet.getRow(2).getCell(3).value).toBe('Haddad Trading');
    const amount = sheet.getRow(2).values as unknown[];
    expect(amount).toContain(1200);
  });

  it('the Customers search (q) narrows the export as it narrows the screen, in any case (MUT-2222)', async () => {
    const w = await setup();
    await w.post('/v1/customers', { name: 'Haddad Trading' });
    await w.post('/v1/customers', { name: 'Nablus Soap' });
    expect((await w.get('/v1/customers?q=HADDAD')).items).toHaveLength(1);
    const started = await read(await w.exportList({ list: 'customers', format: 'csv', filters: { q: 'haddad' } }));
    expect(started.rows).toBe(1);
    const body = await text(await w.stream(started.ticket));
    expect(body).toContain('Haddad Trading');
    expect(body).not.toContain('Nablus Soap');
  });

  it('documents and suppliers read their own routes', async () => {
    const w = await setup();
    await w.post('/v1/expenses', { occurredOn: '2026-12-01', amount: '10.00', currency: 'ILS', vendor: 'Nablus Paper' });
    const suppliers = await read(await w.exportList({ list: 'suppliers', format: 'csv' }));
    expect(suppliers.rows).toBe(1);
    expect(await text(await w.stream(suppliers.ticket))).toContain('Nablus Paper');
    // The documents list's own answer, whatever it is for this profile (here invoicing is not set up): the export forwards it.
    const route = await w.app.request('/v1/issued-documents', { headers: w.as });
    const documents = await w.exportList({ list: 'documents', format: 'csv' });
    expect(documents.status).toBe(route.status);
  });
});

describe('MUT-2211: limits, tickets and privacy', () => {
  it('more rows than the cap: 422 EXPORT_TOO_LARGE with the count', async () => {
    const w = await setup({ maxRows: 3 });
    for (let i = 0; i < 5; i += 1) await w.post('/v1/customers', { name: `C${i}` });
    const res = await w.exportList({ list: 'customers', format: 'csv' });
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'EXPORT_TOO_LARGE', max: 3 });
  });

  it('a filter the list refuses is its own 422', async () => {
    const w = await setup();
    expect((await w.exportList({ list: 'expenses', format: 'csv', filters: { currency: 'ZZZ' } })).status).toBe(422);
  });

  it('a ticket serves once; a forged or expired one is the same 404', async () => {
    const w = await setup();
    await w.post('/v1/customers', { name: 'A' });
    const { ticket } = await read(await w.exportList({ list: 'customers', format: 'csv' }));
    expect((await w.stream(ticket)).status).toBe(200);
    expect((await w.stream(ticket)).status).toBe(404);
    expect([...w.storage.objects.keys()]).toEqual([]);
    expect((await w.stream(`${ticket.split('.')[0]}.${'0'.repeat(64)}`)).status).toBe(404);
    const second = await read(await w.exportList({ list: 'customers', format: 'csv' }));
    w.clock.now = new Date('2026-12-18T09:03:00Z');
    expect((await w.stream(second.ticket)).status).toBe(404);
    const viaGet = await read(await w.exportList({ list: 'customers', format: 'csv' }));
    w.clock.now = new Date('2026-12-18T09:03:30Z');
    expect((await w.app.request(`/v1/list-exports/stream?ticket=${encodeURIComponent(viaGet.ticket)}`)).status).toBe(200);
  });

  it('LIST_EXPORT off: 404; signed out: refused; no row in a log, and the event carries buckets only', async () => {
    const off = await setup({ listExport: false });
    expect((await off.exportList({ list: 'customers', format: 'csv' })).status).toBe(404);
    const w = await setup();
    await w.post('/v1/customers', { name: 'SECRET-NAME-77', email: 'secret@x.com' });
    expect((await w.app.request('/v1/list-exports', json({ list: 'customers', format: 'csv' }))).status).toBe(401);
    await read(await w.exportList({ list: 'customers', format: 'csv', filters: { status: 'ACTIVE' } }));
    const logs = w.logs.join('\n');
    expect(logs).not.toContain('SECRET-NAME-77');
    expect(logs).not.toContain('secret@x.com');
    expect(w.logs.some((l) => l.includes('"event":"list_exported"') && l.includes('"rows_bucket":"up_to_10"') && l.includes('"filtered":true'))).toBe(true);
  });
});
