import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1792 (AC2): GET /v1/receipts/{id} names the profile's saved card whose last four digits the receipt's payments table
 * printed (`suggestedPaymentAccount`), worked out when read and never written into what the reader read.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;
const ADMIN = { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' };
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}, method = 'POST') => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
let ik = 0;
const idem = () => ({ 'idempotency-key': `key-${++ik}-${Math.random().toString(36).slice(2, 8)}` });
const f = <T>(value: T) => ({ value, source: 'pdf-text', confidence: 0.9 });

async function setup() {
  const store = new MemoryLedgerStore();
  const clock = { now: new Date('2026-12-12T09:00:00Z') };
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN['x-admin-token'],
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => clock.now,
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptsLibrary: true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `card${++seq}@studio.example`;
  const created = await provisionUser(app, { email, displayName: 'Nour Haddad', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const [membership] = await store.memberships.listByUser(created.user.id as string);
  const orgId = membership!.organizationId;
  const res = await app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, 'x-mutaba3a-profile': orgId, ...SAME_ORIGIN };
  const addAccount = async (body: Record<string, unknown>) => {
    const r = await app.request('/v1/payment-accounts', json(body, { ...as, ...idem() }));
    expect(r.status).toBe(201);
    return read(r);
  };
  const archive = async (account: Loose) => expect((await app.request(`/v1/payment-accounts/${account.id}`, json({ archived: true }, { ...as, 'if-match': String(account.version) }, 'PATCH'))).status).toBe(200);
  const toReview = async (suggested: Loose) => {
    const receipt = await store.expenseReceipts.create({ organizationId: orgId, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-12-11', suggested, uploadedByUserId: created.user.id as string, requestId: null }, clock.now);
    await store.expenseReceipts.setKey(orgId, receipt.id, `org/${orgId}/expense-receipts/${receipt.id}`);
    await store.expenseReceipts.complete(orgId, receipt.id, clock.now);
    return receipt;
  };
  const get = async (id: string) => read(await app.request(`/v1/receipts/${id}`, { headers: as }));
  const approve = async (id: string, body: Loose) => app.request(`/v1/receipts/${id}/approve`, json({ occurredOn: '2026-12-10', amount: '15.00', currency: 'ILS', vendor: 'Cafe', ...body }, { ...as, ...idem() }));
  return { addAccount, archive, toReview, get, approve };
}

describe('the account an approved receipt was paid from (MUT-2410)', () => {
  it('a sent account is on the expense; absent, the kind’s default; null, none; an unknown one is refused unfiled', async () => {
    const s = await setup();
    const first = await s.addAccount({ kind: 'CARD', tail: '4132', label: 'Business Visa', isDefault: true });
    const second = await s.addAccount({ kind: 'CARD', tail: '9999' });
    const approved = async (body: Loose) => {
      const res = await s.approve((await s.toReview({ readerVersion: 'test' })).id, { paidWith: 'CARD', ...body });
      expect(res.status).toBe(201);
      return (await read(res)).expense.paymentAccount?.id ?? null;
    };
    expect(await approved({ paymentAccountId: second.id })).toBe(second.id);
    expect(await approved({})).toBe(first.id);
    expect(await approved({ paymentAccountId: null })).toBeNull();
    const receipt = await s.toReview({ readerVersion: 'test' });
    expect((await s.approve(receipt.id, { paidWith: 'CARD', paymentAccountId: '00000000-0000-4000-8000-000000000001' })).status).toBeGreaterThanOrEqual(400);
    expect((await s.get(receipt.id)).filingStatus).toBe('TO_REVIEW');
  });
});

describe('the saved card a receipt names (MUT-1792 AC2)', () => {
  it('a saved card with that tail is suggested, and nothing is written into what was read', async () => {
    const s = await setup();
    const card = await s.addAccount({ kind: 'CARD', tail: '4132', label: 'Business Visa' });
    const suggested = { readerVersion: 'test', paidWith: f('CARD'), cardTail: f('4132'), paymentDate: f('2026-01-27') };
    const got = await s.get((await s.toReview(suggested)).id);
    expect(got.suggestedPaymentAccount).toEqual({ id: card.id, kind: 'CARD', tail: '4132', label: 'Business Visa' });
    expect(got.suggested).toEqual(suggested);
  });

  it('no saved card with that tail: none', async () => {
    const s = await setup();
    await s.addAccount({ kind: 'CARD', tail: '9999' });
    expect((await s.get((await s.toReview({ readerVersion: 'test', paidWith: f('CARD'), cardTail: f('4132') })).id)).suggestedPaymentAccount).toBeNull();
  });

  it('a bank account with the same tail is not a card', async () => {
    const s = await setup();
    await s.addAccount({ kind: 'BANK', tail: '4132' });
    expect((await s.get((await s.toReview({ readerVersion: 'test', paidWith: f('CARD'), cardTail: f('4132') })).id)).suggestedPaymentAccount).toBeNull();
  });

  it('a receipt that read no tail, or paid another way, suggests none', async () => {
    const s = await setup();
    await s.addAccount({ kind: 'CARD', tail: '4132' });
    expect((await s.get((await s.toReview({ readerVersion: 'test', paidWith: f('CARD') })).id)).suggestedPaymentAccount).toBeNull();
    expect((await s.get((await s.toReview({ readerVersion: 'test', paidWith: f('CASH'), cardTail: f('4132') })).id)).suggestedPaymentAccount).toBeNull();
    expect((await s.get((await s.toReview(null)).id)).suggestedPaymentAccount).toBeNull();
  });

  it('an archived card is not suggested', async () => {
    const s = await setup();
    await s.archive(await s.addAccount({ kind: 'CARD', tail: '4132' }));
    expect((await s.get((await s.toReview({ readerVersion: 'test', paidWith: f('CARD'), cardTail: f('4132') })).id)).suggestedPaymentAccount).toBeNull();
  });
});
