import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { accountantHarness, businessOf, expenseOn, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { apiKeyOn, coOwnerOf, memberAs, PEPPER } from './helpers/payroll.js';

/**
 * MUT-1164 (epic MUT-1162): a business profile's accounting-software card map under /v1/profiles/{profileId}/accounting-export:
 * who may (owner, co-owner, an ACTIVE accountant; a submitter, a revoked accountant and an API key are 403; a personal profile
 * 404), the map's shape, the write (If-Match 412, trimmed codes, 422), the audit (keys, never codes), `missing`, and the flag.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
type H = AccountantHarness;

const harness = (on = true) => accountantHarness({ clientIdentity: { vault: VAULT }, ...(on ? { accountingExport: true } : {}) });
const base = (profileId: string) => `/v1/profiles/${profileId}/accounting-export`;
const get = (h: H, p: { auth: Record<string, string> }, profileId: string, sub = '/card-map') => h.app.request(`${base(profileId)}${sub}`, { headers: p.auth });
const put = (h: H, p: Person, profileId: string, body: unknown, version?: number | string) =>
  h.app.request(`${base(profileId)}/card-map`, json(body, { ...p.auth, ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));
const rowOf = (map: Loose, key: string) => (map.accounts as Loose[]).find((a) => a.key === key);

async function business() {
  const h = harness();
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId };
}

describe('who may', () => {
  it('the owner, a co-owner and an ACTIVE accountant read and write', async () => {
    const { h, owner, profileId } = await business();
    const coOwner = await coOwnerOf(h as never, profileId);
    const accountant = await shared(h, owner, profileId);
    expect((await get(h, owner, profileId)).status).toBe(200);
    expect((await put(h, owner, profileId, { cards: { CASH: '1100' } })).status).toBe(200);
    expect((await put(h, coOwner, profileId, { cards: { BANK: '1200' } }, 1)).status).toBe(200);
    expect((await put(h, accountant, profileId, { cards: { VATIN: '1300' } }, 2)).status).toBe(200);
    const map = await read(await get(h, accountant, profileId));
    expect(['CASH', 'BANK', 'VATIN'].map((k) => rowOf(map, k).cardCode)).toEqual(['1100', '1200', '1300']);
    expect(map.version).toBe(3);
  });

  it('a submitter, a revoked accountant and an API key are 403; a stranger and a personal profile are 404', async () => {
    const { h, owner, profileId } = await business();
    const submitter = await memberAs(h as never, profileId, 'SUBMITTER');
    const accountant = await shared(h, owner, profileId);
    const stranger = await person(h);
    for (const p of [submitter]) {
      expect((await get(h, p, profileId)).status).toBe(403);
      expect((await put(h, p, profileId, { cards: { CASH: '1' } })).status).toBe(403);
      expect((await get(h, p, profileId, '/missing?from=2026-11-01&to=2026-11-30&format=movein')).status).toBe(403);
    }
    expect((await get(h, stranger, profileId)).status).toBe(404);
    expect((await get(h, owner, owner.personalId)).status).toBe(404);
    expect((await get(h, accountant, owner.personalId)).status).toBe(404);

    const key = await apiKeyOn(h as never);
    expect((await h.app.request(`${base(profileId)}/card-map`, { headers: key })).status).toBe(403);

    const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
    const grantId = (grants.items ?? grants)[0].id as string;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grantId}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
    expect((await get(h, accountant, profileId)).status).toBe(403);
    expect((await put(h, accountant, profileId, { cards: { CASH: '1' } })).status).toBe(403);
  });

  it('with ACCOUNTING_EXPORT off every route is 404, before authentication', async () => {
    const h = harness(false);
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    expect((await get(h, owner, profileId)).status).toBe(404);
    expect((await put(h, owner, profileId, { cards: { CASH: '1' } })).status).toBe(404);
    expect((await get(h, owner, profileId, '/missing?from=2026-11-01&to=2026-11-30&format=movein')).status).toBe(404);
    expect((await h.app.request(`${base(profileId)}/card-map`)).status).toBe(404);
  });
});

describe('the map', () => {
  it('lists every account the profile can post to with names, group and no card, at version 0', async () => {
    const { h, owner, profileId } = await business();
    const map = await read(await get(h, owner, profileId));
    expect(map).toMatchObject({ version: 0, templateOverride: null, template: null, movementTypes: { expense: null, document: null, creditNote: null } });
    const keys = (map.accounts as Loose[]).map((a) => a.key);
    expect(keys).toEqual(expect.arrayContaining(['CASH', 'BANK', 'VATOUT', 'VATIN', 'EXPPAY', 'EXPNOCAT', 'INC0', 'INC1800', '0']));
    expect(rowOf(map, 'CASH')).toEqual({ key: 'CASH', names: { ar: 'الصندوق', en: 'Cash', he: 'קופה' }, group: 'money', cardCode: null });
    expect(new Set((map.accounts as Loose[]).map((a) => a.group))).toEqual(new Set(['money', 'vat', 'suppliers', 'expenses', 'income', 'customers']));
    expect((map.accounts as Loose[]).every((a) => a.cardCode === null)).toBe(true);
  });

  it('a new expense category and a new customer show as unmapped without any write', async () => {
    const { h, owner, profileId } = await business();
    const before = await read(await get(h, owner, profileId));
    const category = await read(await h.app.request('/v1/expense-categories', json({ name: 'Studio rent' }, { ...owner.on(profileId), ...idem() })));
    const customer = await read(await h.app.request('/v1/customers', json({ name: 'Dana Levi' }, { ...owner.on(profileId), ...idem() })));
    const after = await read(await get(h, owner, profileId));
    expect(after.version).toBe(0);
    const added = (after.accounts as Loose[]).filter((a) => !(before.accounts as Loose[]).some((b) => b.key === a.key));
    expect(added.map((a) => [a.group, a.names.en, a.cardCode])).toEqual(expect.arrayContaining([['expenses', 'Studio rent', null], ['customers', 'Dana Levi', null]]));
    expect(category.id).toBeTruthy();
    expect(customer.id).toBeTruthy();
  });

  it('a category a template offer added shows as unmapped (MUT-2136, MUT-1164 AC6)', async () => {
    const { h, owner, profileId } = await business();
    await read(await get(h, owner, profileId));
    const applied = await read(await h.app.request('/v1/expense-categories/offers/apply', json({ entries: ['employee_expenses', 'feed'] }, { ...owner.on(profileId), ...idem() })));
    const after = await read(await get(h, owner, profileId));
    const names = applied.added.map((c: Loose) => c.name);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect((after.accounts as Loose[]).find((a) => a.group === 'expenses' && a.names.en === name)).toMatchObject({ cardCode: null });
  });

  it('the template follows the business type unless overridden', async () => {
    const { h, owner, profileId } = await business();
    expect((await h.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ businessType: 'COMPANY' }, owner.auth, 'PUT'))).status).toBe(200);
    expect(await read(await get(h, owner, profileId))).toMatchObject({ template: 'DOUBLE', templateOverride: null });
    expect(await read(await put(h, owner, profileId, { templateOverride: 'ONE_SIDED' }))).toMatchObject({ template: 'ONE_SIDED', templateOverride: 'ONE_SIDED', version: 1 });
    expect(await read(await put(h, owner, profileId, { templateOverride: null }, 1))).toMatchObject({ template: 'DOUBLE', templateOverride: null, version: 2 });
  });
});

describe('the write', () => {
  it('trims codes, treats empty as unmapped, keeps what it is not told about and takes movement types', async () => {
    const { h, owner, profileId } = await business();
    const first = await read(await put(h, owner, profileId, { cards: { CASH: '  1100 ', BANK: '1200' }, movementTypes: { expense: ' 10', document: '20' } }));
    expect(rowOf(first, 'CASH').cardCode).toBe('1100');
    expect(first.movementTypes).toEqual({ expense: '10', document: '20', creditNote: null });
    const second = await read(await put(h, owner, profileId, { cards: { BANK: '   ', VATIN: '1300' }, movementTypes: { creditNote: '30' } }, 1));
    expect(second.accounts.filter((a: Loose) => a.cardCode).map((a: Loose) => [a.key, a.cardCode])).toEqual(expect.arrayContaining([['CASH', '1100'], ['VATIN', '1300']]));
    expect(rowOf(second, 'BANK').cardCode).toBeNull();
    expect(second.movementTypes).toEqual({ expense: '10', document: '20', creditNote: '30' });
  });

  it('a stale If-Match is 412 with the current version; a write that changes nothing keeps the version', async () => {
    const { h, owner, profileId } = await business();
    await put(h, owner, profileId, { cards: { CASH: '1' } });
    const stale = await put(h, owner, profileId, { cards: { CASH: '2' } }, 0);
    expect(stale.status).toBe(412);
    expect(await read(stale)).toMatchObject({ error: { code: 'PRECONDITION_FAILED', details: { reason: 'VERSION_MISMATCH', currentVersion: 1 } } });
    expect((await put(h, owner, profileId, { cards: { CASH: '2' } })).status).toBe(412);
    expect((await read(await get(h, owner, profileId))).version).toBe(1);
    expect((await read(await put(h, owner, profileId, { cards: { CASH: '1' } }, 1))).version).toBe(1);
    expect((await put(h, owner, profileId, {}, 'one')).status).toBe(422);
  });

  it('a code over 15 characters and an unknown account key are 422, and nothing is saved', async () => {
    const { h, owner, profileId } = await business();
    const long = await put(h, owner, profileId, { cards: { CASH: '1', BANK: '1234567890123456' } });
    expect(long.status).toBe(422);
    expect(await read(long)).toMatchObject({ error: { details: { reason: 'CARD_CODE_TOO_LONG', field: 'cards.BANK' } } });
    expect((await put(h, owner, profileId, { cards: { CASH: '123456789012345' } })).status).toBe(200);
    const unknown = await put(h, owner, profileId, { cards: { NOPE: '1' } }, 1);
    expect(unknown.status).toBe(422);
    expect(await read(unknown)).toMatchObject({ error: { details: { reason: 'UNKNOWN_ACCOUNT_KEY' } } });
    expect((await put(h, owner, profileId, { movementTypes: { expense: '1234567890123456' } }, 1)).status).toBe(422);
    expect((await read(await get(h, owner, profileId))).version).toBe(1);
  });

  it('is audited with the actor and the changed keys, never the codes', async () => {
    const { h, owner, profileId } = await business();
    const accountant = await shared(h, owner, profileId);
    await put(h, owner, profileId, { cards: { CASH: 'SECRET-1', BANK: 'SECRET-2' }, templateOverride: 'DOUBLE' });
    await put(h, accountant, profileId, { cards: { CASH: 'SECRET-3' }, movementTypes: { expense: 'SECRET-4' } }, 1);
    await put(h, accountant, profileId, { cards: { CASH: 'SECRET-3' } }, 2);
    const rows = (await h.store.audit.listByOrganization(profileId, 20)).filter((r) => r.action === 'accounting_export.card_map_changed');
    expect(rows).toHaveLength(2);
    const [newest, oldest] = rows;
    expect(oldest).toMatchObject({ actorId: owner.userId, metadata: { keys: ['BANK', 'CASH'], settings: ['templateOverride'], as: 'owner' } });
    expect(newest).toMatchObject({ actorId: accountant.userId, metadata: { keys: ['CASH'], settings: ['movementTypes.expense'], as: 'accountant' } });
    expect(JSON.stringify(rows)).not.toContain('SECRET');
  });
});

describe('missing', () => {
  const query = (format: string, from = '2026-11-01', to = '2026-11-30') => `/missing?from=${from}&to=${to}&format=${format}`;

  it('lists the accounts the period’s lines use that have no card; empty once mapped', async () => {
    const { h, owner, profileId } = await business();
    await expenseOn(h, owner, profileId, 'Printer paper');
    const empty = await read(await get(h, owner, profileId, query('excel', '2026-10-01', '2026-10-31')));
    expect(empty).toEqual({ from: '2026-10-01', to: '2026-10-31', format: 'excel', missing: [] });
    expect((await read(await get(h, owner, profileId, query('excel')))).missing).toEqual(['EXPNOCAT', 'EXPPAY']);
    await put(h, owner, profileId, { cards: { EXPNOCAT: '6000', EXPPAY: '2000' } });
    expect((await read(await get(h, owner, profileId, query('excel')))).missing).toEqual([]);
  });

  it('adds the movement types a format needs and the period has no code for', async () => {
    const { h, owner, profileId } = await business();
    await expenseOn(h, owner, profileId, 'Printer paper');
    await put(h, owner, profileId, { cards: { EXPNOCAT: '6000', EXPPAY: '2000' } });
    expect((await read(await get(h, owner, profileId, query('movein')))).missing).toEqual(['MOVEMENT_TYPE:expense']);
    await put(h, owner, profileId, { movementTypes: { expense: '10' } }, 1);
    expect((await read(await get(h, owner, profileId, query('movein')))).missing).toEqual([]);
  });

  it('refuses a range that ends before it starts and an unknown format', async () => {
    const { h, owner, profileId } = await business();
    expect((await get(h, owner, profileId, query('movein', '2026-12-01', '2026-11-01'))).status).toBe(422);
    expect((await get(h, owner, profileId, query('csv'))).status).toBe(422);
    expect((await get(h, owner, profileId, '/missing?from=2026-11-01&format=movein')).status).toBe(422);
  });
});
