import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { TestSources } from '../general-ledger/__tests__/test-posting.js';
import { MemoryJournal } from '../repositories/memory-gl-journal.js';
import { profileIdVault } from '../pii/sealed-id.js';
import { memoryServerEvents } from '../analytics/server-events.js';
import { runReplay } from '../scripts/gl-replay.js';
import { memoryJournalOf } from '../repositories/memory-gl-posting.js';
import { runOpenBooks } from '../scripts/gl-open-books.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person, JOB } from './helpers/accountants.js';
import { apiKeyOn, coOwnerOf, memberAs, PEPPER } from './helpers/payroll.js';

/**
 * MUT-1280 (epic MUT-1277): the books' chart and mappings. Who may (an ACTIVE accountant under /v1/clients, the firm's
 * Bookkeeper under /v1/ledger; owners, co-owners, submitters and keys are 403 LEDGER_ACCOUNTANT_ONLY), opening books, the
 * accounts and mappings refusals, the audit, the currency lock and the flag.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
type H = AccountantHarness;
type Who = { auth: Record<string, string> };

const events = memoryServerEvents();
const harness = (over: Parameters<typeof accountantHarness>[0] = {}) => accountantHarness({ clientIdentity: { vault: VAULT }, generalLedger: { activateWithoutReplay: true }, accountantWrite: true, serverEvents: events, ...over });
const client = (profileId: string) => `/v1/clients/${profileId}/ledger`;
const call = (h: H, headers: Record<string, string>, method: string, path: string, body?: unknown, version?: number) => {
  const all = { ...headers, ...(version === undefined ? {} : { 'if-match': String(version) }) };
  return h.app.request(path, body === undefined ? { method, headers: all } : json(body, all, method));
};
const codeOf = async (res: Response) => (await read(res)).error.code as string;
const reasonOf = async (res: Response) => (await read(res)).error.details.reason as string;

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = harness(over);
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  const accountant = await shared(h, owner, profileId);
  return { h, owner, profileId, accountant };
}
/** An invite gives write access unless it says otherwise (MUT-1725); the owner can switch it off. */
const writingAccountant = setup;
async function setCanWrite(h: H, owner: Person, profileId: string, canWrite: boolean) {
  const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  const grantId = (grants.items ?? grants)[0].id as string;
  const res = await call(h, owner.auth, 'PUT', `/v1/profiles/${profileId}/accountants/${grantId}/write`, { canWrite });
  if (res.status !== 200) throw new Error(`canWrite failed: ${res.status} ${await res.text()}`);
}
const open = (h: H, p: Who, profileId: string) => call(h, p.auth, 'POST', `${client(profileId)}/books`);
const accountsOf = async (h: H, p: Who, profileId: string) => (await read(await call(h, p.auth, 'GET', `${client(profileId)}/accounts`))).items as Loose[];
const byCode = (accounts: Loose[], code: string) => accounts.find((a) => a.code === code);
const mapping = (h: H, p: Who, profileId: string, path: string, accountId: string | null, version?: number) => call(h, p.auth, 'PUT', `${client(profileId)}/mappings/${path}`, { accountId }, version);

describe('who may', () => {
  it('a writing accountant opens the books and the chart is seeded from the business type', async () => {
    const { h, profileId, accountant } = await writingAccountant();
    expect((await read(await call(h, accountant.auth, 'GET', `${client(profileId)}/books`))).books).toBeNull();
    expect(await accountsOf(h, accountant, profileId)).toEqual([]);
    const opened = await open(h, accountant, profileId);
    expect(opened.status).toBe(201);
    expect(await read(opened)).toMatchObject({ status: 'ACTIVE', homeCurrency: 'ILS', template: 'LICENSED' });
    const accounts = await accountsOf(h, accountant, profileId);
    expect(accounts).toHaveLength(39);
    expect(byCode(accounts, '1300')).toMatchObject({ systemRole: 'CUSTOMERS_CONTROL', allowManual: false, form6111Code: '7310' });
    expect(await reasonOf(await open(h, accountant, profileId))).toBe('BOOKS_OPEN');
    const audit = await h.store.audit.listByOrganization(profileId, 50);
    expect(audit.find((a) => a.action === 'general_ledger.books_opened')).toMatchObject({ actorId: accountant.userId });
    expect(events.events.at(-1)).toMatchObject({ name: 'gl_books_opened', properties: { template: 'licensed', as: 'accountant' } });
  });

  it('only the operator opens books until accountants may; then the history comes in behind them (MUT-1283)', async () => {
    const closed = await writingAccountant({ generalLedger: {} });
    expect((await read(await call(closed.h, closed.accountant.auth, 'GET', `${client(closed.profileId)}/books`)))).toEqual({ books: null, canOpen: false, replay: null });
    expect(await reasonOf(await open(closed.h, closed.accountant, closed.profileId))).toBe('OPERATOR_OPENS');

    const { h, owner, profileId, accountant } = await writingAccountant({ generalLedger: { accountantOpens: true } });
    h.store.generalLedger.journal = memoryJournalOf(h.store);
    const customerId = ((await h.store.customers.create({ organizationId: profileId, name: 'Acme', email: null, phone: null, notes: null }, h.now())) as { id: string }).id;
    for (const [occurredOn, amount] of [['2025-06-01', '40.00'], ['2026-10-01', '60.00']]) expect((await h.app.request('/v1/income', json({ kind: 'received', amount, currency: 'ILS', occurredOn, customerId }, { ...owner.on(profileId), ...idem() }))).status).toBe(201);
    const books = async () => read(await call(h, accountant.auth, 'GET', `${client(profileId)}/books`));
    expect(await books()).toMatchObject({ canOpen: true });
    expect(await read(await open(h, accountant, profileId))).toMatchObject({ status: 'REPLAYING', activatedAt: null, openingDate: '2026-01-01' });
    // Asked again while it waits: the same books, one job.
    expect((await open(h, accountant, profileId)).status).toBe(201);
    expect(await books()).toMatchObject({ canOpen: false, books: { status: 'REPLAYING' }, replay: { status: 'QUEUED', done: 0 } });
    expect(await read(await h.app.request('/jobs/v1/background/run', { method: 'POST', headers: JOB }))).toMatchObject({ finished: 1, failed: 0 });
    expect(await books()).toMatchObject({ books: { status: 'ACTIVE' }, replay: null });
    expect(await reasonOf(await open(h, accountant, profileId))).toBe('BOOKS_OPEN');

    const trial = await read(await call(h, accountant.auth, 'GET', `${client(profileId)}/reports/trial-balance?period=2026`));
    const row = (code: string) => trial.rows.find((r: { code: string }) => r.code === code);
    expect(trial.totals).toMatchObject({ opening: '0.00', closing: '0.00' });
    expect(row('3800')).toMatchObject({ opening: '-40.00', debit: '0.00', closing: '-40.00' });
    expect(row('4000')).toMatchObject({ opening: '0.00', credit: '60.00' });
    const audit = await h.store.audit.listByOrganization(profileId, 50);
    expect(audit.filter((a) => a.action === 'general_ledger.replayed')).toMatchObject([{ actorType: 'SYSTEM', metadata: { entries: 2, withoutRate: 0, refused: 0 } }]);
  });

  it('says what opening would bring in, to whoever may open them; and names the ledger to accountants and bookkeepers only (MUT-1288)', async () => {
    const { h, owner, profileId, accountant } = await writingAccountant({ generalLedger: { accountantOpens: true } });
    h.store.generalLedger.journal = memoryJournalOf(h.store);
    const customerId = ((await h.store.customers.create({ organizationId: profileId, name: 'Acme', email: null, phone: null, notes: null }, h.now())) as { id: string }).id;
    for (const occurredOn of ['2025-06-01', '2026-10-01']) expect((await h.app.request('/v1/income', json({ kind: 'owed', amount: '40.00', currency: 'ILS', occurredOn, customerId }, { ...owner.on(profileId), ...idem() }))).status).toBe(201);
    const preview = () => call(h, accountant.auth, 'GET', `${client(profileId)}/books/preview`);
    expect(await read(await preview())).toEqual({ records: 2, since: '2025-06-01', openingDate: '2026-01-01' });
    expect((await h.store.generalLedger.read(profileId)).books).toBeNull();
    expect(await codeOf(await call(h, owner.auth, 'GET', `${client(profileId)}/books/preview`))).toBe('LEDGER_ACCOUNTANT_ONLY');
    await open(h, accountant, profileId);
    expect(await reasonOf(await preview())).toBe('BOOKS_OPEN');

    const features = async (who: { auth: Record<string, string> }) => (await read(await h.app.request('/v1/me', { headers: who.auth }))).user.features as string[];
    const bookkeeper = await memberAs(h as never, profileId, 'BOOKKEEPER');
    expect([await features(accountant), await features(bookkeeper as never), await features(owner)].map((f) => f.includes('general_ledger'))).toEqual([true, true, false]);
    const off = await writingAccountant({ generalLedger: undefined });
    expect((await read(await off.h.app.request('/v1/me', { headers: off.accountant.auth }))).user.features).not.toContain('general_ledger');
  });

  it('the operator’s replay: a dry run, the run, and again with nothing to do; the days it lacks a rate for are fetched first', async () => {
    const { h, owner, profileId } = await writingAccountant({ generalLedger: {} });
    h.store.generalLedger.journal = memoryJournalOf(h.store);
    const customerId = ((await h.store.customers.create({ organizationId: profileId, name: 'Acme', email: null, phone: null, notes: null }, h.now())) as { id: string }).id;
    expect((await h.app.request('/v1/income', json({ kind: 'received', amount: '10.00', currency: 'USD', occurredOn: '2026-10-01', customerId }, { ...owner.on(profileId), ...idem() }))).status).toBe(201);
    const lines: string[] = [];
    const fetched: string[] = [];
    const fetch = (async (url: URL) => {
      const date = url.pathname.split('/').at(-1)!;
      fetched.push(date);
      return Response.json({ base: 'EUR', date, rates: { USD: 1, ILS: 4 } });
    }) as never;
    const deps = { store: h.store, fx: { url: 'https://rates.example/latest', timeoutMs: 1000, fetch }, now: h.now, out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
    expect(await runReplay(deps, { orgId: owner.personalId, dryRun: true })).toBe(2);
    expect(await runReplay(deps, { orgId: profileId, dryRun: true })).toBe(0);
    expect(lines.join('\n')).toMatch(/fetches first: 2026-10-01[\s\S]*left out, no exchange rate stored: payment [\s\S]*nothing was written/);
    expect([(await h.store.generalLedger.read(profileId)).books, fetched]).toEqual([null, []]);
    expect(await runReplay(deps, { orgId: profileId, dryRun: false })).toBe(0);
    expect(fetched).toEqual(['2026-10-01']);
    const journal = async () => (await h.store.generalLedger.listEntries(profileId, {}, { limit: 9, cursor: null })).items;
    expect((await journal()).map((e) => [e.kind, e.lines[0]!.debitMinor, e.lines[0]!.rateSource])).toEqual([['SOURCE', 4000n, 'ECB']]);
    expect(await runReplay(deps, { orgId: profileId, dryRun: false })).toBe(0);
    expect(await journal()).toHaveLength(1);
  });

  it('a read-only grant, or ACCOUNTANT_WRITE off, reads and does not write', async () => {
    const { h, owner, profileId, accountant } = await setup();
    await setCanWrite(h, owner, profileId, false);
    expect((await call(h, accountant.auth, 'GET', `${client(profileId)}/accounts`)).status).toBe(200);
    const refused = await open(h, accountant, profileId);
    expect([refused.status, await codeOf(refused)]).toEqual([403, 'READ_ONLY_PROFILE']);
    const off = await writingAccountant({ accountantWrite: false });
    expect((await open(off.h, off.accountant, off.profileId)).status).toBe(403);
  });

  it('a firm’s Bookkeeper reads and writes on the selected profile, not by naming a client', async () => {
    const { h, profileId } = await setup();
    const bookkeeper = await memberAs(h as never, profileId, 'BOOKKEEPER');
    expect((await call(h, bookkeeper.on(profileId), 'POST', '/v1/ledger/books')).status).toBe(201);
    expect((await call(h, bookkeeper.on(profileId), 'GET', '/v1/ledger/accounts')).status).toBe(200);
    expect(await codeOf(await call(h, bookkeeper.auth, 'GET', `${client(profileId)}/books`))).toBe('LEDGER_ACCOUNTANT_ONLY');
  });

  it('the owner, a co-owner, a submitter and an API key are 403 LEDGER_ACCOUNTANT_ONLY on both families', async () => {
    const { h, owner, profileId } = await setup();
    const coOwner = await coOwnerOf(h as never, profileId);
    const submitter = await memberAs(h as never, profileId, 'SUBMITTER');
    for (const p of [owner, coOwner, submitter]) {
      for (const [headers, path] of [[p.auth, `${client(profileId)}/books`], [p.on(profileId), '/v1/ledger/books']] as const) {
        for (const method of ['GET', 'POST']) {
          const res = await call(h, headers, method, path);
          expect([res.status, await codeOf(res)], `${method} ${path}`).toEqual([403, 'LEDGER_ACCOUNTANT_ONLY']);
        }
      }
    }
    const key = await apiKeyOn(h as never);
    for (const path of [`${client(profileId)}/books`, '/v1/ledger/books']) expect(await codeOf(await call(h, key, 'GET', path))).toBe('LEDGER_ACCOUNTANT_ONLY');
    expect((await h.store.generalLedger.read(profileId)).books).toBeNull();
  });

  it('a stranger is 404, a personal profile is 409', async () => {
    const { h, owner, profileId } = await setup();
    const stranger = await person(h);
    expect((await call(h, stranger.auth, 'GET', `${client(profileId)}/books`)).status).toBe(404);
    expect(await codeOf(await call(h, owner.on(owner.personalId), 'GET', '/v1/ledger/books'))).toBe('LEDGER_BUSINESS_ONLY');
  });

  it('GENERAL_LEDGER off: every route is 404', async () => {
    const h = harness({ generalLedger: undefined });
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    for (const [method, path] of [['GET', `${client(profileId)}/books`], ['POST', `${client(profileId)}/books`], ['GET', '/v1/ledger/accounts'], ['PUT', '/v1/ledger/mappings/PAYMENT_METHOD/CASH']] as const) {
      expect((await call(h, owner.on(profileId), method, path)).status, `${method} ${path}`).toBe(404);
    }
  });
});

describe('accounts and mappings', () => {
  async function opened() {
    const s = await writingAccountant();
    expect((await open(s.h, s.accountant, s.profileId)).status).toBe(201);
    return { ...s, accounts: await accountsOf(s.h, s.accountant, s.profileId) };
  }
  const add = (h: H, p: Who, profileId: string, over: Loose = {}) => call(h, p.auth, 'POST', `${client(profileId)}/accounts`, { code: '5315', nameAr: 'ماء', nameEn: 'Water', nameHe: 'מים', type: 'EXPENSE', ...over });

  it('adds, renames under If-Match, archives and deletes', async () => {
    const { h, profileId, accountant } = await opened();
    const created = await add(h, accountant, profileId);
    expect(created.status).toBe(201);
    const account = await read(created);
    expect(await codeOf(await add(h, accountant, profileId))).toBe('ACCOUNT_CODE_TAKEN');
    const path = `${client(profileId)}/accounts/${account.id}`;
    expect((await call(h, accountant.auth, 'PATCH', path, { nameEn: 'Water bills' })).status).toBe(422);
    expect(await read(await call(h, accountant.auth, 'PATCH', path, { nameEn: 'Water bills', form6111Code: '3590' }, 1))).toMatchObject({ nameEn: 'Water bills', version: 2 });
    expect(await reasonOf(await call(h, accountant.auth, 'PATCH', path, { nameEn: 'x' }, 1))).toBe('VERSION_MISMATCH');
    expect((await read(await call(h, accountant.auth, 'POST', `${path}/archive`, undefined, 2))).archivedAt).not.toBeNull();
    expect((await call(h, accountant.auth, 'DELETE', path, undefined, 3)).status).toBe(204);
    expect(byCode(await accountsOf(h, accountant, profileId), '5315')).toBeUndefined();
  });

  it('keeps system accounts, and accounts with lines', async () => {
    const { h, profileId, accountant, accounts } = await opened();
    const cash = byCode(accounts, '1100');
    for (const [method, suffix] of [['POST', '/archive'], ['DELETE', '']] as const) {
      expect(await codeOf(await call(h, accountant.auth, method, `${client(profileId)}/accounts/${cash.id}${suffix}`, undefined, 1))).toBe('SYSTEM_ACCOUNT');
    }
    const rent = byCode(accounts, '5300');
    h.store.generalLedger.markUsed(profileId, rent.id);
    expect(await codeOf(await call(h, accountant.auth, 'DELETE', `${client(profileId)}/accounts/${rent.id}`, undefined, 1))).toBe('ACCOUNT_HAS_LINES');
  });

  it('sets, moves and clears a mapping under its version', async () => {
    const { h, owner, profileId, accountant, accounts } = await opened();
    const [rent, water] = [byCode(accounts, '5300'), byCode(accounts, '5310')];
    const category = (await read(await h.app.request('/v1/expense-categories', { headers: owner.on(profileId) }))).items[0].id as string;
    expect(await read(await mapping(h, accountant, profileId, `EXPENSE_CATEGORY/${category}`, rent.id))).toMatchObject({ accountId: rent.id, version: 1 });
    expect(await reasonOf(await mapping(h, accountant, profileId, `EXPENSE_CATEGORY/${category}`, water.id))).toBe('VERSION_MISMATCH');
    expect((await read(await mapping(h, accountant, profileId, `EXPENSE_CATEGORY/${category}`, water.id, 1))).version).toBe(2);
    expect((await mapping(h, accountant, profileId, 'INCOME_RATE/1800', byCode(accounts, '4050').id)).status).toBe(200);
    expect((await mapping(h, accountant, profileId, 'PARTNER_EVENT/SONDOK:pos.daily_close:cash', byCode(accounts, '1100').id)).status).toBe(200);
    const list = await read(await call(h, accountant.auth, 'GET', `${client(profileId)}/mappings?kind=EXPENSE_CATEGORY`));
    expect(list.items).toEqual([{ kind: 'EXPENSE_CATEGORY', key: category, accountId: water.id, version: 2 }]);
    expect(await read(await mapping(h, accountant, profileId, `EXPENSE_CATEGORY/${category}`, null, 2))).toMatchObject({ accountId: null, version: 0 });
    const audit = await h.store.audit.listByOrganization(profileId, 50);
    expect(audit.filter((a) => a.action === 'general_ledger.mapping_changed')).toHaveLength(5);
  });

  it('refuses an unknown key and a target that is archived or groups others', async () => {
    const { h, profileId, accountant, accounts } = await opened();
    const water = byCode(accounts, '5310');
    for (const path of ['EXPENSE_CATEGORY/00000000-0000-4000-8000-000000000009', 'PAYMENT_ACCOUNT/nope', 'PAYMENT_METHOD/WIRE', 'INCOME_RATE/lots']) {
      expect(await reasonOf(await mapping(h, accountant, profileId, path, water.id)), path).toBe('UNKNOWN_MAPPING_KEY');
    }
    await call(h, accountant.auth, 'POST', `${client(profileId)}/accounts/${water.id}/archive`, undefined, 1);
    expect([await codeOf(await mapping(h, accountant, profileId, 'PAYMENT_METHOD/CASH', water.id))]).toEqual(['ACCOUNT_NOT_POSTABLE']);
    const rent = byCode(accounts, '5300');
    await add(h, accountant, profileId, { code: '5301', parentId: rent.id });
    expect(await reasonOf(await mapping(h, accountant, profileId, 'PAYMENT_METHOD/CASH', rent.id))).toBe('GROUP');
  });

  it('locks the default currency once the books are open', async () => {
    const { h, owner, profileId } = await opened();
    const patch = (body: unknown, version: number) => call(h, { ...owner.auth, ...idem() }, 'PATCH', `/v1/profiles/${profileId}`, body, version);
    const version = (await h.store.organizations.getById(profileId))!.version;
    const refused = await patch({ defaultCurrency: 'USD' }, version);
    expect([refused.status, await codeOf(refused)]).toEqual([409, 'LEDGER_CURRENCY_LOCKED']);
    expect((await patch({ defaultCurrency: 'ILS', name: 'Haddad & Co' }, version)).status).toBe(200);
  });

  it('writes neither the default nor the chosen currencies when the open books refuse the default (MUT-2773)', async () => {
    const { h, owner, profileId } = await opened();
    const stored = async () => (await h.store.organizations.getById(profileId))!;
    const before = await stored();
    const refused = await call(h, { ...owner.auth, ...idem() }, 'PATCH', `/v1/profiles/${profileId}`, { defaultCurrency: 'USD', currencies: ['USD', 'JOD'] }, before.version);
    expect([refused.status, await codeOf(refused)]).toEqual([409, 'LEDGER_CURRENCY_LOCKED']);
    const after = await stored();
    expect([after.defaultCurrency, after.currencies, after.version]).toEqual([before.defaultCurrency, before.currencies, before.version]);
  });

  it('the operator’s CLI opens books once, after a dry run', async () => {
    const { h, owner, profileId } = await setup();
    const lines: string[] = [];
    const deps = { store: h.store, now: h.now, out: (l: string) => void lines.push(l), err: (l: string) => void lines.push(l) };
    expect(await runOpenBooks(deps, { orgId: profileId, apply: false })).toBe(0);
    expect((await h.store.generalLedger.read(profileId)).books).toBeNull();
    expect(await runOpenBooks(deps, { orgId: profileId, apply: true })).toBe(0);
    expect((await h.store.generalLedger.read(profileId)).books).toMatchObject({ status: 'REPLAYING' });
    expect(await runOpenBooks(deps, { orgId: profileId, apply: true })).toBe(0);
    expect(lines.at(-1)).toContain('already open');
    expect(await runOpenBooks(deps, { orgId: owner.personalId, apply: true })).toBe(2);
  });
});

/** MUT-1281: the journal's read routes, over entries a test rule posted. */
describe('the journal', () => {
  async function posted() {
    const s = await setup();
    const sources = new TestSources();
    s.h.store.generalLedger.journal = new MemoryJournal(s.h.store.generalLedger, sources.posting);
    const get = (path: string, who: Who = s.accountant) => call(s.h, who.auth, 'GET', `${client(s.profileId)}${path}`);
    return { ...s, sources, get };
  }

  it('lists entries and reads one with its lines, for the accountant alone', async () => {
    const { h, owner, profileId, accountant, sources, get } = await posted();
    expect(await reasonOf(await get('/entries'))).toBe('BOOKS_NOT_OPEN');
    await open(h, accountant, profileId);
    const refs = ['2026-10-01', '2026-10-02'].map((date) => sources.set(sources.income(randomUUID()), { date, minor: 300n }));
    await h.store.generalLedger.sync(profileId, refs, { at: h.now() });
    const first = await read(await get('/entries?limit=1'));
    expect(first.items).toMatchObject([{ number: 2, fiscalYear: 2026, entryDate: '2026-10-02', kind: 'SOURCE', source: { type: 'receivable', id: refs[1]!.id }, total: '3.00', homeCurrency: 'ILS', reversedById: null }]);
    expect(first.items[0].lines).toBeUndefined();
    const second = await read(await get(`/entries?limit=1&cursor=${first.nextCursor}`));
    expect([second.items[0].number, second.nextCursor]).toEqual([1, null]);
    expect((await read(await get('/entries?to=2026-10-01&sourceType=receivable&kind=SOURCE'))).items).toHaveLength(1);
    const entry = await read(await get(`/entries/${first.items[0].id}`));
    expect(entry.lines).toMatchObject([{ lineNo: 1, debit: '3.00', credit: null, originalAmount: '3.00', originalCurrency: 'ILS', rate: '1.00000000' }, { debit: null, credit: '2.00' }, { debit: null, credit: '1.00' }]);
    expect((await get(`/entries/${randomUUID()}`)).status).toBe(404);
    for (const bad of ['cursor=nope', 'kind=ODD', 'from=yesterday', 'limit=0']) expect((await get(`/entries?${bad}`)).status, bad).toBe(422);
    expect(await codeOf(await get('/entries', owner))).toBe('LEDGER_ACCOUNTANT_ONLY');
    // The accountant has their own door; the Bookkeeper's stays shut to them, reads and writes.
    for (const [method, path] of [['GET', '/v1/ledger/entries'], ['GET', '/v1/ledger/books'], ['POST', '/v1/ledger/accounts']] as const) expect((await call(h, accountant.on(profileId), method, path)).status, `${method} ${path}`).toBe(403);
  });
});
