import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/** MUT-1337: a receipt started by the phone app is `phone`; the portal's is `upload`. Nothing else changes. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
let n = 0;
const idem = () => ({ 'idempotency-key': `source-key-${++n}` });
const FILE = { filename: 'cafe.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 };

async function world() {
  const store = new MemoryLedgerStore();
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-10-22T21:30:00Z'),
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1, deviceIdleDays: 400, deviceAbsoluteDays: 400 },
  });
  const org = await read(await app.request('/admin/v1/organizations', json({ name: 'Firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, ADMIN)));
  const email = 'nour@firm.ps';
  const created = await provisionUser(app, { email, displayName: 'Nour Haddad', organizationId: org.id, locale: 'en' });
  const web = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const cookie = new RegExp(`${COOKIE}=([^;]*)`).exec(web.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const phone = await read(await app.request('/v1/device-sessions', json({ email, password: created.password })));
  return {
    app,
    org: org as { id: string },
    web: { cookie: `${COOKIE}=${cookie}`, 'x-mutaba3a-profile': org.id as string, ...SAME_ORIGIN },
    phone: { authorization: `Bearer ${phone.token as string}`, 'x-mutaba3a-profile': org.id as string },
  };
}

describe('MUT-1337: who started the receipt', () => {
  it('a device session stores and serialises phone; a web session stays upload', async () => {
    const w = await world();
    const fromPhone = await read(await w.app.request('/v1/receipts/uploads', json(FILE, { ...w.phone, ...idem() })));
    const fromWeb = await read(await w.app.request('/v1/receipts/uploads', json(FILE, { ...w.web, ...idem() })));
    expect(fromPhone.receipt.source).toBe('phone');
    expect(fromWeb.receipt.source).toBe('upload');
    // Neither is READY yet, so the list is empty; the detail reads the stored value back.
    expect((await read(await w.app.request(`/v1/receipts/${fromPhone.receipt.id}`, { headers: w.phone }))).source).toBe('phone');
    expect((await read(await w.app.request(`/v1/receipts/${fromWeb.receipt.id}`, { headers: w.web }))).source).toBe('upload');
  });

  it('the expense\'s own receipt start follows the same rule', async () => {
    const w = await world();
    const expense = await read(await w.app.request('/v1/expenses', json({ occurredOn: '2026-10-22', amount: '15.00', currency: 'ILS', vendor: 'Cafe' }, { ...w.web, ...idem() })));
    const fromPhone = await read(await w.app.request(`/v1/expenses/${expense.id}/receipts`, json(FILE, { ...w.phone, ...idem() })));
    const fromWeb = await read(await w.app.request(`/v1/expenses/${expense.id}/receipts`, json(FILE, { ...w.web, ...idem() })));
    expect(fromPhone.receipt.source).toBe('phone');
    expect(fromWeb.receipt.source).toBe('upload');
  });
});
