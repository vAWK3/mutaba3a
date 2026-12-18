import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { accountantHarness, businessOf, person as accountantPerson, shared } from './helpers/accountants.js';
import { provisionUser } from './helpers/provision.js';

/**
 * MUT-1472 (epic MUT-1402, ADR-482): /v1/payment-accounts. A profile's cards and bank accounts, by their last 4 digits
 * only. Owners and bookkeepers write; accountants and firm submitters read. Nothing about an account reaches a log.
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
const idem = () => ({ 'idempotency-key': `pay-acct-${++seq}-${Math.random().toString(36).slice(2, 8)}` });

function harness() {
  const store = new MemoryLedgerStore();
  const logs: string[] = [];
  const app = createApp({
    store,
    logger: pino({ level: 'debug' }, { write: (line: string) => void logs.push(line) }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-12-08T09:00:00Z'),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 60 * 24 * 400, absoluteHours: 24 * 400, secureCookie: true, trustedProxyHops: 1 },
  });
  return { app, store, logs };
}
type Harness = ReturnType<typeof harness>;

async function member(h: Harness, organizationId: string, displayName: string) {
  const email = `pa${++seq}@firm.ps`;
  const created = await provisionUser(h.app, { email, displayName, organizationId, locale: 'en' });
  const res = await h.app.request('/v1/sessions', json({ email, password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const as = { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN, 'x-mutaba3a-profile': organizationId };
  return { userId: created.user.id as string, as };
}
type Member = Awaited<ReturnType<typeof member>>;

/** A firm: Rana OWNER, Lina BOOKKEEPER, Omar SUBMITTER. */
async function setup() {
  const h = harness();
  const firm = (await read(await h.app.request('/admin/v1/organizations', json({ name: `Firm ${++seq}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, admin)))) as { id: string };
  const rana = await member(h, firm.id, 'Rana Saleh');
  const lina = await member(h, firm.id, 'Lina Odeh');
  const omar = await member(h, firm.id, 'Omar Haddad');
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}`, json({ firmEnabled: true, ownerUserIds: [rana.userId] }, admin, 'PATCH'))).status).toBe(200);
  expect((await h.app.request(`/admin/v1/organizations/${firm.id}/members/${omar.userId}/role`, json({ role: 'SUBMITTER' }, admin, 'PUT'))).status).toBe(200);
  const add = (who: Member, body: Record<string, unknown>) => h.app.request('/v1/payment-accounts', json(body, { ...who.as, ...idem() }));
  const patch = (who: Member, a: { id: string; version: number }, body: Record<string, unknown>) => h.app.request(`/v1/payment-accounts/${a.id}`, json(body, { ...who.as, 'if-match': String(a.version) }, 'PATCH'));
  const list = async (who: Member, query = '') => (await read(await h.app.request(`/v1/payment-accounts${query}`, { headers: who.as }))).items as Loose[];
  return { h, firm, rana, lina, omar, add, patch, list };
}

describe('MUT-1472: payment accounts CRUD', () => {
  it('adds cards and bank accounts by their last 4 digits; the kind’s first is its default; cards list first', async () => {
    const { rana, add, list } = await setup();
    const bank = await add(rana, { kind: 'BANK', tail: '0042', bankCode: '12', label: 'Hapoalim business' });
    expect(bank.status).toBe(201);
    expect(await read(bank)).toMatchObject({ kind: 'BANK', tail: '0042', bankCode: '12', label: 'Hapoalim business', isDefault: true, archived: false, currency: null, version: 1 });
    const card = await read(await add(rana, { kind: 'CARD', tail: '4417', label: 'Isracard', currency: 'ILS' }));
    expect(card).toMatchObject({ kind: 'CARD', tail: '4417', bankCode: null, isDefault: true, currency: 'ILS' });
    const second = await read(await add(rana, { kind: 'CARD', tail: '9901' }));
    expect(second).toMatchObject({ isDefault: false, label: null });
    // Cards first (the clock is fixed here, so same-kind order falls to the id).
    const all = await list(rana);
    expect(all.map((a) => a.kind)).toEqual(['CARD', 'CARD', 'BANK']);
    expect(all.map((a) => a.tail).sort()).toEqual(['0042', '4417', '9901']);
    expect((await list(rana, '?kind=BANK')).map((a) => a.tail)).toEqual(['0042']);
  });

  it('only the last 4 digits: a pasted card number in tail or label is 422 LOOKS_LIKE_ACCOUNT_NUMBER, and never echoed', async () => {
    const { h, rana, add, list } = await setup();
    for (const body of [
      { kind: 'CARD', tail: '4580 1234 5678 9012' },
      { kind: 'CARD', tail: '4580123456789012' },
      { kind: 'CARD', tail: '1234', label: 'Visa 4580-1234-5678-9012' },
      { kind: 'BANK', tail: '1234', label: 'acct 12-345-678901' },
    ]) {
      const res = await add(rana, body);
      expect(res.status, JSON.stringify(body)).toBe(422);
      const text = await res.text();
      expect(JSON.parse(text).error.details.reason).toBe('LOOKS_LIKE_ACCOUNT_NUMBER');
      expect(text).not.toMatch(/4580[ -]?1234|1234[ -]?5678|5678[ -]?9012|4580123456789012|678901/);
    }
    expect((await add(rana, { kind: 'CARD', tail: '123' })).status).toBe(422);
    expect((await read(await add(rana, { kind: 'CARD', tail: '12a4' }))).error.details.reason).toBe('TAIL_INVALID');
    expect((await read(await add(rana, { kind: 'CARD', tail: '1234', bankCode: '12' }))).error.details.reason).toBe('BANK_CODE_ONLY_FOR_BANK');
    expect((await read(await add(rana, { kind: 'BANK', tail: '1234', bankCode: '1234' }))).error.details.reason).toBe('BANK_CODE_INVALID');
    expect((await read(await add(rana, { kind: 'CARD', tail: '1234', label: 'x'.repeat(41) }))).error.details.reason).toBe('LABEL_TOO_LONG');
    // No field for a full number, an expiry or a CVV exists.
    expect((await add(rana, { kind: 'CARD', tail: '1234', expiry: '12/29' })).status).toBe(422);
    expect((await add(rana, { kind: 'CARD', tail: '1234', cvv: '123' })).status).toBe(422);
    expect(await list(rana)).toEqual([]);
    // The refused number never reaches the logs. Not a bare 4-digit match: log lines carry random request ids that can hold 4580, 5678 or 9012 by chance.
    expect(h.logs.join('\n')).not.toMatch(/4580[ -]?1234|1234[ -]?5678|5678[ -]?9012|4580123456789012/);
  });

  it('one live account per kind, bank code and tail (409 DUPLICATE_ACCOUNT); an archived twin frees it; restoring onto a live twin is refused', async () => {
    const { rana, add, patch } = await setup();
    const first = await read(await add(rana, { kind: 'CARD', tail: '4417' }));
    const dup = await add(rana, { kind: 'CARD', tail: '4417' });
    expect(dup.status).toBe(409);
    expect((await read(dup)).error.details.reason).toBe('DUPLICATE_ACCOUNT');
    // Another kind, or another bank, may share the digits.
    expect((await add(rana, { kind: 'BANK', tail: '4417' })).status).toBe(201);
    expect((await add(rana, { kind: 'BANK', tail: '4417', bankCode: '10' })).status).toBe(201);
    const archived = await read(await patch(rana, first, { archived: true }));
    expect(archived).toMatchObject({ archived: true, isDefault: false });
    expect((await add(rana, { kind: 'CARD', tail: '4417' })).status).toBe(201);
    const restore = await patch(rana, archived, { archived: false });
    expect(restore.status).toBe(409);
    expect((await read(restore)).error.details.reason).toBe('DUPLICATE_ACCOUNT');
  });

  it('one default per kind: making another the default clears the first; archiving clears it; an archived one cannot be made default', async () => {
    const { rana, add, patch, list } = await setup();
    const a = await read(await add(rana, { kind: 'CARD', tail: '1111' }));
    const b = await read(await add(rana, { kind: 'CARD', tail: '2222' }));
    const bank = await read(await add(rana, { kind: 'BANK', tail: '3333' }));
    const bDefault = await read(await patch(rana, b, { isDefault: true }));
    expect(bDefault.isDefault).toBe(true);
    const now = await list(rana);
    expect(now.filter((x) => x.isDefault).map((x) => x.tail).sort()).toEqual(['2222', '3333']);
    expect(now.find((x) => x.id === a.id).version).toBe(a.version + 1);
    expect(bank.isDefault).toBe(true);
    // A new account made default takes it too.
    const c = await read(await add(rana, { kind: 'CARD', tail: '4444', isDefault: true }));
    expect(c.isDefault).toBe(true);
    expect((await list(rana)).filter((x) => x.kind === 'CARD' && x.isDefault).map((x) => x.tail)).toEqual(['4444']);
    const archived = await read(await patch(rana, c, { archived: true }));
    expect(archived.isDefault).toBe(false);
    const refused = await patch(rana, archived, { isDefault: true });
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details.reason).toBe('ACCOUNT_ARCHIVED');
  });

  it('PATCH renames and clears the label; a stale If-Match is 409; kind and tail never change', async () => {
    const { rana, add, patch } = await setup();
    const a = await read(await add(rana, { kind: 'BANK', tail: '0042', label: 'Leumi' }));
    const renamed = await read(await patch(rana, a, { label: 'Leumi business', bankCode: '10', currency: 'USD' }));
    expect(renamed).toMatchObject({ label: 'Leumi business', bankCode: '10', currency: 'USD', version: a.version + 1 });
    const cleared = await read(await patch(rana, renamed, { label: '  ' }));
    expect(cleared.label).toBeNull();
    const stale = await patch(rana, a, { label: 'x' });
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details.reason).toBe('VERSION_MISMATCH');
    expect((await patch(rana, cleared, { tail: '9999' })).status).toBe(422);
    expect((await patch(rana, cleared, { kind: 'CARD' })).status).toBe(422);
    expect((await patch(rana, cleared, {})).status).toBe(422);
  });

  it('DELETE archives (204, again 204); GET one still reads it; includeArchived lists it', async () => {
    const { h, rana, add, list } = await setup();
    const a = await read(await add(rana, { kind: 'CARD', tail: '4417' }));
    expect((await h.app.request(`/v1/payment-accounts/${a.id}`, { method: 'DELETE', headers: rana.as })).status).toBe(204);
    expect((await h.app.request(`/v1/payment-accounts/${a.id}`, { method: 'DELETE', headers: rana.as })).status).toBe(204);
    expect(await list(rana)).toEqual([]);
    expect((await list(rana, '?includeArchived=true')).map((x) => x.archived)).toEqual([true]);
    expect((await read(await h.app.request(`/v1/payment-accounts/${a.id}`, { headers: rana.as }))).archived).toBe(true);
    expect((await h.app.request(`/v1/payment-accounts/${crypto.randomUUID()}`, { method: 'DELETE', headers: rana.as })).status).toBe(404);
  });

  it('another profile’s account is 404', async () => {
    const { h, rana, add } = await setup();
    const a = await read(await add(rana, { kind: 'CARD', tail: '4417' }));
    const other = await setup();
    expect((await other.h.app.request(`/v1/payment-accounts/${a.id}`, { headers: other.rana.as })).status).toBe(404);
    expect((await h.app.request(`/v1/payment-accounts/${a.id}`, { headers: rana.as })).status).toBe(200);
  });
});

describe('MUT-1639: a card names its issuer', () => {
  it('a card takes an issuer on add and PATCH and reads it back; a bank account has none and refuses one', async () => {
    const { rana, add, patch, list } = await setup();
    const card = await read(await add(rana, { kind: 'CARD', tail: '4417', issuer: ' Isracard ' }));
    expect(card).toMatchObject({ kind: 'CARD', issuer: 'Isracard' });
    const plain = await read(await add(rana, { kind: 'CARD', tail: '9901' }));
    expect(plain.issuer).toBeNull();
    const changed = await read(await patch(rana, card, { issuer: 'Visa Cal' }));
    expect(changed.issuer).toBe('Visa Cal');
    expect((await read(await patch(rana, changed, { issuer: null }))).issuer).toBeNull();
    const bank = await read(await add(rana, { kind: 'BANK', tail: '0042' }));
    expect('issuer' in bank).toBe(false);
    expect((await read(await add(rana, { kind: 'BANK', tail: '0043', issuer: 'Isracard' }))).error.details.reason).toBe('ISSUER_ONLY_FOR_CARD');
    expect((await read(await patch(rana, bank, { issuer: 'Isracard' }))).error.details.reason).toBe('ISSUER_ONLY_FOR_CARD');
    const res = await add(rana, { kind: 'CARD', tail: '1234', issuer: 'Visa 4580-1234-5678-9012' });
    expect(res.status).toBe(422);
    expect(await res.text()).not.toMatch(/4580[ -]?1234|1234[ -]?5678|5678[ -]?9012|4580123456789012/);
    expect((await list(rana)).find((a) => a.id === card.id).issuer).toBeNull();
  });
});

describe('MUT-1472: who may add and change accounts', () => {
  it('a bookkeeper writes; a submitter reads and picks but cannot add, change or remove (403 ROLE_NOT_PERMITTED)', async () => {
    const { h, rana, lina, omar, add, patch, list } = await setup();
    const a = await read(await add(rana, { kind: 'CARD', tail: '4417' }));
    expect((await add(lina, { kind: 'BANK', tail: '0042' })).status).toBe(201);
    expect((await patch(lina, a, { label: 'Isracard' })).status).toBe(200);
    expect((await list(omar)).map((x) => x.tail).sort()).toEqual(['0042', '4417']);
    const refused = await add(omar, { kind: 'CARD', tail: '5555' });
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.code).toBe('ROLE_NOT_PERMITTED');
    expect((await patch(omar, { id: a.id, version: a.version + 1 }, { label: 'mine' })).status).toBe(403);
    expect((await h.app.request(`/v1/payment-accounts/${a.id}`, { method: 'DELETE', headers: omar.as })).status).toBe(403);
  });

  it('an accountant reads the client’s accounts (tails included, to reconcile) and cannot write', async () => {
    const h = accountantHarness();
    const owner = await accountantPerson(h);
    const profile = await businessOf(h, owner);
    const created = await h.app.request('/v1/payment-accounts', json({ kind: 'CARD', tail: '4417', label: 'Isracard' }, { ...owner.on(profile), ...idem() }));
    expect(created.status).toBe(201);
    const accountant = await shared(h, owner, profile);
    const items = (await read(await h.app.request('/v1/payment-accounts', { headers: accountant.on(profile) }))).items as Loose[];
    expect(items.map((a) => a.tail)).toEqual(['4417']);
    const write = await h.app.request('/v1/payment-accounts', json({ kind: 'BANK', tail: '0042' }, { ...accountant.on(profile), ...idem() }));
    expect(write.status).toBe(403);
  });
});

describe('MUT-1472: nothing about an account reaches a log or an audit event', () => {
  it('tails and labels never appear in the log stream or audit metadata', async () => {
    const { h, rana, add, patch } = await setup();
    const a = await read(await add(rana, { kind: 'CARD', tail: '7319', label: 'Zebracard' }));
    await patch(rana, a, { label: 'Quokkacard' });
    await h.app.request(`/v1/payment-accounts/${a.id}`, { method: 'DELETE', headers: rana.as });
    await add(rana, { kind: 'CARD', tail: '7319 0000 1111 2222' });
    const all = h.logs.join('\n');
    expect(all).not.toMatch(/(?<![\w-])7319(?![\w-])/);
    expect(all).not.toMatch(/Zebracard|Quokkacard/);
    const metadata = JSON.stringify((h.store as Loose).events);
    expect(metadata).toMatch(/payment_account\.(created|updated|archived)/);
    expect(metadata).not.toMatch(/(?<![\w-])7319(?![\w-])|Zebracard|Quokkacard/);
  });
});

describe('MUT-2252: GET /v1/expenses?paymentAccountId= (the account page)', () => {
  it('lists only the expenses paid from that account, archived account included', async () => {
    const { h, rana, add, patch } = await setup();
    const visa = await read(await add(rana, { kind: 'CARD', tail: '4821', label: 'Visa' }));
    const other = await read(await add(rana, { kind: 'CARD', tail: '0093' }));
    const spend = (paymentAccountId: string, title: string) =>
      h.app.request('/v1/expenses', json({ occurredOn: '2026-10-20', amount: '12.00', currency: 'ILS', title, paidWith: 'CARD', paymentAccountId }, { ...rana.as, ...idem() }));
    expect((await spend(visa.id, 'Fuel')).status).toBe(201);
    expect((await spend(other.id, 'Lunch')).status).toBe(201);
    const of = async (id: string) => ((await read(await h.app.request(`/v1/expenses?paymentAccountId=${id}`, { headers: rana.as }))).items as Loose[]).map((e) => e.title);
    expect(await of(visa.id)).toEqual(['Fuel']);
    expect((await patch(rana, visa, { archived: true })).status).toBe(200);
    expect(await of(visa.id)).toEqual(['Fuel']);
  });
});
