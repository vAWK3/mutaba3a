import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { ChequeIntakeClass, ChequeIntakeFields } from '../repositories/ports.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1483 (epic MUT-1401): the To confirm list of cheques that arrived by email, and its confirm and dismiss. Nothing is
 * recorded before the confirm; a confirm records exactly one payment and one cheque through MUT-1443's write path, once.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
const read = (res: Response): Promise<Loose> => res.json() as Promise<Loose>;
let seq = 0;

const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const ACCOUNT = '123456789';
const NOW = new Date('2026-12-12T09:00:00Z');
const f = (value: string, confidence = 0.95) => ({ value, confidence });
const FIELDS: ChequeIntakeFields = { number: f('00001234'), bankCode: f('12'), branch: f('345'), account: f(ACCOUNT), amountMinor: f('125000'), currency: f('ILS'), date: f('2027-01-15'), payeeName: f('Rana Saleh'), drawerName: f('Haddad Trading') };

async function setup(options: { cheques?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const logs: string[] = [];
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (l: string) => void logs.push(l) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: 'test-admin-token-with-at-least-32-characters',
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => NOW,
    cheques: options.cheques ?? true,
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  const email = `chequeintake${++seq}@studio.example`;
  const created = await provisionUser(app, { email, displayName: 'Rana Saleh', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const res = await app.request('/v1/sessions', { method: 'POST', headers: { 'content-type': 'application/json', ...SAME_ORIGIN }, body: JSON.stringify({ email, password: created.password }) });
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const [membership] = await store.memberships.listByUser(created.user.id);
  const orgId = membership!.organizationId;
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': orgId };
  const customer = await store.customers.create({ organizationId: orgId, name: 'Haddad Trading', email: null, phone: null, notes: null }, NOW);
  const owed = await store.receivables.createAdjustment(
    { organizationId: orgId, customerId: customer.id, projectId: null, currency: 'ILS', netMinor: 200000n, vatMinor: 0n, grossMinor: 200000n, vatTreatment: 'OUT_OF_SCOPE', vatRateBasisPoints: 0, title: null, dueDate: '2026-12-01', postingDate: '2026-12-01', postedAt: NOW, createdByUserId: created.user.id, requestId: null },
    NOW,
  );
  async function file(classifiedAs: ChequeIntakeClass = 'CHEQUE_RECEIVED', over: { fields?: ChequeIntakeFields; customerId?: string | null; receivableId?: string | null } = {}) {
    const attachment = await store.attachments.create({ organizationId: orgId, kind: 'OTHER', filename: 'cheque.pdf', mimeType: 'application/pdf', sizeBytes: 4, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: null }, NOW);
    const { record } = await store.chequeIntakes.create(
      { organizationId: orgId, receiptId: null, inboundEmailId: null, classifiedAs, fields: over.fields ?? FIELDS, directionScore: 0, paymentAccountId: null, customerId: over.customerId === undefined ? customer.id : over.customerId, receivableId: over.receivableId === undefined ? owed.id : over.receivableId, imageFileId: attachment.id, readId: crypto.randomUUID(), receivedOn: '2026-12-12' },
      NOW,
    );
    return record;
  }
  const get = (path: string) => app.request(path, { headers: as });
  const post = (path: string, body: unknown, version: number) => app.request(path, { method: 'POST', headers: { 'content-type': 'application/json', 'if-match': String(version), ...as }, body: JSON.stringify(body) });
  const payments = async () => (await store.payments.list(orgId, {}, { limit: 50, cursor: null })).items;
  const cheques = async () => (await store.cheques.list(orgId, {}, { limit: 50, cursor: null })).items;
  return { app, store, logs, orgId, customer, owed, file, get, post, payments, cheques, created };
}

describe('MUT-1483: GET /v1/cheques/to-confirm', () => {
  it('lists the In side (RECEIVED and UNSORTED) newest first, with the read fields and the suggestion; ISSUED by its own filter', async () => {
    const h = await setup();
    const received = await h.file('CHEQUE_RECEIVED');
    const unsorted = await h.file('UNSORTED');
    const issued = await h.file('CHEQUE_ISSUED', { customerId: null, receivableId: null });
    const list = await read(await h.get('/v1/cheques/to-confirm'));
    expect(list.items.map((i: Loose) => i.id).sort()).toEqual([received.id, unsorted.id].sort());
    const item = list.items.find((i: Loose) => i.id === received.id);
    expect(item).toMatchObject({ classifiedAs: 'CHEQUE_RECEIVED', source: 'email', match: { customerId: h.customer.id, receivableId: h.owed.id }, version: 1 });
    expect(item.fields).toMatchObject({ number: '00001234', bankCode: '12', amount: '1250.00', date: '2027-01-15', drawerName: 'Haddad Trading' });
    const out = await read(await h.get('/v1/cheques/to-confirm?direction=ISSUED'));
    expect(out.items.map((i: Loose) => i.id)).toEqual([issued.id]);
  });

  it('is 404 while CHEQUES is off, before anything is read', async () => {
    const h = await setup({ cheques: false });
    expect((await h.get('/v1/cheques/to-confirm')).status).toBe(404);
  });

  it('is not taken for a cheque id', async () => {
    const h = await setup();
    expect((await h.get('/v1/cheques/to-confirm')).status).toBe(200);
  });
});

describe('MUT-1483: confirm', () => {
  it('records exactly one payment and one cheque, pays the Owed it names, keeps the document as the cheque’s photo, and closes the item', async () => {
    const h = await setup();
    const item = await h.file();
    expect(await h.payments()).toEqual([]);
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body).toMatchObject({ id: item.id, status: 'CONFIRMED', classifiedAs: 'CHEQUE_RECEIVED' });
    expect(body.cheque).toMatchObject({ direction: 'RECEIVED', number: '00001234', bankCode: '12', branch: '345', account: ACCOUNT, maturityOn: '2027-01-15', amount: '1250.00', state: 'IN_HAND', imageFileId: item.imageFileId, readId: item.readId });
    const payments = await h.payments();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ id: body.paymentId, method: 'CHEQUE', customerId: h.customer.id, amountMinor: 125000n, receivedOn: '2026-12-12' });
    expect(await h.cheques()).toHaveLength(1);
    const owed = (await h.store.receivables.getByIds(h.orgId, [h.owed.id]))[0]!;
    expect(owed.paidMinor).toBe(125000n);
    expect((await read(await h.get('/v1/cheques/to-confirm'))).items).toEqual([]);
  });

  it('takes the person’s edits over the read: amount, number, customer without Owed', async () => {
    const h = await setup();
    const item = await h.file();
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, { amount: '900.00', number: '77', receivableId: null }, 1);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.cheque).toMatchObject({ number: '77', amount: '900.00' });
    expect((await h.store.receivables.getByIds(h.orgId, [h.owed.id]))[0]!.paidMinor).toBe(0n);
  });

  it('a second confirm records nothing more: 409 CHEQUE_INTAKE_RESOLVED, one payment', async () => {
    const h = await setup();
    const item = await h.file();
    expect((await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1)).status).toBe(200);
    const again = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1);
    expect(again.status).toBe(409);
    expect((await read(again)).error.details).toMatchObject({ reason: 'CHEQUE_INTAKE_RESOLVED' });
    expect(await h.payments()).toHaveLength(1);
    expect(await h.cheques()).toHaveLength(1);
  });

  it('two confirms racing record one payment', async () => {
    const h = await setup();
    const item = await h.file();
    const results = await Promise.all([h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1), h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1)]);
    expect(results.map((r) => r.status).filter((s) => s === 200).length).toBeGreaterThanOrEqual(1);
    expect(await h.payments()).toHaveLength(1);
    expect(await h.cheques()).toHaveLength(1);
  });

  it('a stale version is refused with the current one', async () => {
    const h = await setup();
    const item = await h.file();
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 5);
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 1 });
    expect(await h.payments()).toEqual([]);
  });

  it('without a customer: 422 CUSTOMER_REQUIRED, nothing recorded, the item still waits', async () => {
    const h = await setup();
    const item = await h.file('CHEQUE_RECEIVED', { customerId: null, receivableId: null });
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CUSTOMER_REQUIRED' });
    expect(await h.payments()).toEqual([]);
    expect((await read(await h.get('/v1/cheques/to-confirm'))).items).toHaveLength(1);
    const ok = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, { customerId: h.customer.id }, 1);
    expect(ok.status).toBe(200);
  });

  it('a field the read missed is the person’s to type: 422 as on recording, nothing recorded', async () => {
    const h = await setup();
    const { account: _account, ...rest } = FIELDS;
    void _account;
    const item = await h.file('CHEQUE_RECEIVED', { fields: rest });
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1);
    expect(res.status).toBe(422);
    expect(await h.payments()).toEqual([]);
    expect((await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, { account: ACCOUNT }, 1)).status).toBe(200);
  });

  it('an unsorted one needs In or Out: In records it; Out files it for the Out side and records nothing', async () => {
    const h = await setup();
    const a = await h.file('UNSORTED');
    const none = await h.post(`/v1/cheques/to-confirm/${a.id}/confirm`, {}, 1);
    expect(none.status).toBe(422);
    expect((await read(none)).error.details).toMatchObject({ reason: 'CHEQUE_DIRECTION_REQUIRED' });
    const out = await h.post(`/v1/cheques/to-confirm/${a.id}/confirm`, { direction: 'ISSUED' }, 1);
    expect(out.status).toBe(200);
    expect(await read(out)).toMatchObject({ classifiedAs: 'CHEQUE_ISSUED', status: 'PENDING', paymentId: null, cheque: null });
    expect(await h.payments()).toEqual([]);
    expect((await read(await h.get('/v1/cheques/to-confirm?direction=ISSUED'))).items.map((i: Loose) => i.id)).toEqual([a.id]);
    const b = await h.file('UNSORTED');
    expect((await h.post(`/v1/cheques/to-confirm/${b.id}/confirm`, { direction: 'RECEIVED' }, 1)).status).toBe(200);
    expect(await h.payments()).toHaveLength(1);
  });

  it('an issued one is not confirmable here', async () => {
    const h = await setup();
    const item = await h.file('CHEQUE_ISSUED');
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1);
    expect(res.status).toBe(422);
    expect((await read(res)).error.details).toMatchObject({ reason: 'CHEQUE_ISSUED_NOT_HERE' });
  });

  it('another profile’s item is 404', async () => {
    const h = await setup();
    const other = await setup();
    const item = await other.file();
    expect((await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1)).status).toBe(404);
  });

  it('no account number reaches a log or an audit row', async () => {
    const h = await setup();
    const item = await h.file();
    const events: string[] = [];
    const append = h.store.audit.append.bind(h.store.audit);
    h.store.audit.append = async (event) => {
      events.push(JSON.stringify(event));
      return append(event);
    };
    await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1);
    expect(events.some((e) => e.includes('cheque.recorded'))).toBe(true);
    expect(events.join('\n')).not.toContain(ACCOUNT);
    expect(h.logs.join('\n')).not.toContain(ACCOUNT);
  });
});

describe('MUT-1483: dismiss', () => {
  it('drops the item and records nothing', async () => {
    const h = await setup();
    const item = await h.file();
    const res = await h.post(`/v1/cheques/to-confirm/${item.id}/dismiss`, {}, 1);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'DISMISSED', paymentId: null, cheque: null });
    expect(await h.payments()).toEqual([]);
    expect(await h.cheques()).toEqual([]);
    expect((await read(await h.get('/v1/cheques/to-confirm'))).items).toEqual([]);
    expect((await h.post(`/v1/cheques/to-confirm/${item.id}/confirm`, {}, 1)).status).toBe(409);
  });
});
