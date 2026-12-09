import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { apiKeyOn, PEPPER } from './helpers/payroll.js';

/**
 * MUT-1410 (epic MUT-1400, ADR-474 d5): the accountant's door to a client's tax identity under /v1/clients/{profileId}:
 * who may (an ACTIVE grant, readable under the Accountant plan; the owner's door still refuses an accountant), the edit
 * (If-Match, the same rules as the owner's, recorded as ACCOUNTANT), the audited full ID read, the per-field "Changed by
 * the client" marker and `seen` (per accountant), the one owner mail per save that changed something (field names only,
 * never a number), the audit rows, and the flag.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const IL_ID = '123456782';
const COMPANY_NO = '515251312';
const WITHHOLDING = '937654321';
type H = AccountantHarness;

const harness = (overrides: Parameters<typeof accountantHarness>[0] = {}, on = true) => accountantHarness({ ...(on ? { clientIdentity: { vault: VAULT } } : {}), ...overrides });
const base = (profileId: string) => `/v1/clients/${profileId}/tax-identity`;
const get = (h: H, p: Person, profileId: string, sub = '') => h.app.request(`${base(profileId)}${sub}`, { headers: p.auth });
const put = (h: H, p: Person, profileId: string, body: unknown, version?: number) => h.app.request(base(profileId), json(body, { ...p.auth, ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));
const seen = (h: H, p: Person, profileId: string) => h.app.request(`${base(profileId)}/seen`, { method: 'POST', headers: p.auth });
const ownerPut = (h: H, owner: Person, profileId: string, body: unknown, version?: number) =>
  h.app.request(`/v1/profiles/${profileId}/tax-identity`, json(body, { ...owner.auth, ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));
const ownerGet = async (h: H, owner: Person, profileId: string) => read(await h.app.request(`/v1/profiles/${profileId}/tax-identity`, { headers: owner.auth }));
const changedMails = (h: H, to: string) => h.transport.list({ to }).filter((m) => m.template === 'tax-identity-changed');
const later = (h: H, ms = 60_000) => h.setNow(new Date(h.now().getTime() + ms));

async function client(h: H, options: { type?: string; locale?: 'en' | 'ar' } = {}) {
  const owner = await person(h, { displayName: 'Samer Haddad', ...(options.locale ? { locale: options.locale } : {}) });
  const profileId = await businessOf(h, owner, 'Haddad Studio');
  if (options.type) expect((await ownerPut(h, owner, profileId, { businessType: options.type })).status).toBe(200);
  const accountant = await person(h, { displayName: 'Hadi Khatib' });
  await shared(h, owner, profileId, accountant);
  later(h);
  return { owner, profileId, accountant };
}

describe('who may', () => {
  it('the accountant of an ACTIVE grant reads and edits; a stranger, the owner on this door and a revoked accountant are 404; an API key never reaches it', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED' });
    expect((await get(h, accountant, profileId)).status).toBe(200);
    expect((await put(h, accountant, profileId, { withholdingFileNumber: WITHHOLDING }, 1)).status).toBe(200);
    expect((await seen(h, accountant, profileId)).status).toBe(204);
    const stranger = await person(h);
    for (const p of [stranger, owner]) {
      expect((await get(h, p, profileId)).status).toBe(404);
      expect((await put(h, p, profileId, { tradeName: 'X' }, 2)).status).toBe(404);
      expect((await get(h, p, profileId, '/id-number')).status).toBe(404);
      expect((await seen(h, p, profileId)).status).toBe(404);
    }
    const key = await apiKeyOn(h as never);
    expect([401, 403]).toContain((await h.app.request(base(profileId), { headers: key })).status);
    const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
    const grantId = (grants.items ?? grants)[0].id as string;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${grantId}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
    expect((await get(h, accountant, profileId)).status).toBe(404);
    expect((await put(h, accountant, profileId, { tradeName: 'X' }, 2)).status).toBe(404);
  });

  it('the owner’s door still refuses the accountant (404), and nothing changes', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'COMPANY' });
    expect((await ownerPut(h, accountant, profileId, { tradeName: 'Sneaky' }, 1)).status).toBe(404);
    expect((await ownerGet(h, owner, profileId)).tradeName).toBeNull();
  });

  it('a personal profile is 404', async () => {
    const h = harness();
    const { owner, accountant } = await client(h, { type: 'COMPANY' });
    expect((await get(h, accountant, owner.personalId)).status).toBe(404);
  });

  it('a client past the free client books answers 402 to every route and writes nothing', async () => {
    const plan = { on: false, freeClients: 1, maxClients: 100 };
    const h = harness({ accountantPlan: plan });
    const accountant = await person(h, { displayName: 'Hadi Khatib' });
    const ownerA = await person(h);
    const ownerB = await person(h);
    const first = await businessOf(h, ownerA, 'First');
    const second = await businessOf(h, ownerB, 'Second');
    await shared(h, ownerA, first, accountant);
    later(h);
    await shared(h, ownerB, second, accountant);
    plan.on = true;
    expect((await get(h, accountant, first)).status).toBe(200);
    for (const res of [await get(h, accountant, second), await put(h, accountant, second, { tradeName: 'X' }), await get(h, accountant, second, '/id-number'), await seen(h, accountant, second)]) {
      expect(res.status).toBe(402);
      expect((await read(res)).error.code).toBe('ACCOUNTANT_PLAN_REQUIRED');
    }
    expect((await ownerGet(h, ownerB, second)).version).toBe(0);
  });
});

describe('the edit', () => {
  it('uses the owner’s rules and If-Match; each field it changes is recorded as the accountant’s', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED' });
    const stale = await put(h, accountant, profileId, { incomeTaxTrack: 'REGULAR' }, 0);
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 1 });
    const refused = await put(h, accountant, profileId, { companyNumber: COMPANY_NO }, 1);
    expect(refused.status).toBe(422);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE', field: 'companyNumber' });
    const at = h.now().toISOString();
    const saved = await read(await put(h, accountant, profileId, { incomeTaxTrack: 'SMALL_BUSINESS', idNumber: IL_ID, withholdingFileNumber: WITHHOLDING, tradeName: 'Haddad' }, 1));
    expect(saved).toMatchObject({ businessType: 'LICENSED', incomeTaxTrack: 'SMALL_BUSINESS', idNumber: { last4: '6782' }, withholdingFileNumber: WITHHOLDING, tradeName: 'Haddad', version: 2, changedByClient: [], changedByAccountant: [] });
    expect(saved.fieldChanges).toMatchObject({ incomeTaxTrack: { at, by: 'ACCOUNTANT' }, idNumber: { at, by: 'ACCOUNTANT' }, withholdingFileNumber: { at, by: 'ACCOUNTANT' }, businessType: { by: 'OWNER' } });
    // The owner sees what the accountant changed until they open Business details.
    expect((await ownerGet(h, owner, profileId)).changedByAccountant.sort()).toEqual(['idNumber', 'incomeTaxTrack', 'withholdingFileNumber']);
  });

  it('a change of business type writes the issuer details too, as the owner’s edit does', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED' });
    await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: { 'x-admin-token': 'test-admin-token-with-at-least-32-characters' } });
    const issued = await h.app.request('/v1/issuer', json({ legalName: 'Samer Haddad', dealerType: 'LICENSED', vatId: IL_ID }, owner.on(profileId), 'PUT'));
    expect(issued.status).toBe(200);
    const version = (await read(await get(h, accountant, profileId))).version as number;
    expect((await put(h, accountant, profileId, { businessType: 'EXEMPT' }, version)).status).toBe(200);
    expect((await h.store.issuing.getIssuer(profileId))?.dealerType).toBe('EXEMPT');
  });
});

describe('the full ID number', () => {
  it('is read only from …/id-number, each read audited as the accountant, without the number', async () => {
    const h = harness();
    const { profileId, accountant } = await client(h, { type: 'EXEMPT' });
    const before = await read(await get(h, accountant, profileId, '/id-number'));
    expect(before).toEqual({ idNumber: null });
    await put(h, accountant, profileId, { idNumber: IL_ID }, 1);
    expect(JSON.stringify(await read(await get(h, accountant, profileId)))).not.toContain(IL_ID);
    expect(await read(await get(h, accountant, profileId, '/id-number'))).toEqual({ idNumber: IL_ID });
    const events = await h.store.audit.listByOrganization(profileId, 100);
    const revealed = events.filter((e) => e.action === 'tax_identity.id_revealed');
    expect(revealed).toHaveLength(1);
    expect(revealed[0]).toMatchObject({ actorId: accountant.userId, metadata: { as: 'accountant' } });
    expect(JSON.stringify(events)).not.toContain(IL_ID);
  });
});

describe('Changed by the client', () => {
  it('marks a registration field the owner changed after the accountant took the client on, never the trade name or the accountant’s own edit', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'COMPANY' });
    expect((await read(await get(h, accountant, profileId))).changedByClient).toEqual([]);
    expect((await ownerPut(h, owner, profileId, { companyNumber: COMPANY_NO, tradeName: 'Haddad' }, 1)).status).toBe(200);
    expect((await read(await get(h, accountant, profileId))).changedByClient).toEqual(['companyNumber']);
    later(h);
    // The accountant's own edit of another field does not mark it, and does not clear the client's mark either.
    expect((await put(h, accountant, profileId, { withholdingFileNumber: WITHHOLDING }, 2)).status).toBe(200);
    expect((await read(await get(h, accountant, profileId))).changedByClient).toEqual(['companyNumber']);
  });

  it('seen clears the marks for that accountant only; a later change by the owner marks again', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'COMPANY' });
    const colleague = await person(h);
    await shared(h, owner, profileId, colleague);
    later(h);
    await ownerPut(h, owner, profileId, { legalName: 'Haddad Ltd' }, 1);
    later(h);
    expect((await seen(h, accountant, profileId)).status).toBe(204);
    expect((await read(await get(h, accountant, profileId))).changedByClient).toEqual([]);
    expect((await read(await get(h, colleague, profileId))).changedByClient).toEqual(['legalName']);
    // The desk row says the same.
    const rows = (await read(await h.app.request('/v1/clients', { headers: accountant.auth }))).items as Array<{ profileId: string; identity: { changedByClient: string[] } }>;
    expect(rows.find((r) => r.profileId === profileId)!.identity.changedByClient).toEqual([]);
    later(h);
    await ownerPut(h, owner, profileId, { businessType: 'PARTNERSHIP' }, 2);
    expect((await read(await get(h, accountant, profileId))).changedByClient.sort()).toEqual(['businessType', 'incomeTaxTrack']);
  });

  it('seen on a client with no identity yet answers 204; the record it creates is version 1 (If-Match for the next record save)', async () => {
    const h = harness();
    const { profileId, accountant } = await client(h);
    expect((await seen(h, accountant, profileId)).status).toBe(204);
    const [row] = (await read(await h.app.request('/v1/clients', { headers: accountant.auth }))).items as Array<{ recordVersion: number; identitySeenAt: string | null }>;
    expect(row).toMatchObject({ recordVersion: 1 });
    expect(row!.identitySeenAt).not.toBeNull();
    expect((await h.app.request(`/v1/clients/${profileId}/record`, json({ notes: 'x' }, { ...accountant.auth, 'if-match': '1' }, 'PUT'))).status).toBe(200);
  });
});

describe('the owner hears it', () => {
  it('one mail per owner per save that changed something, naming the fields, never a number; none for a save that changed nothing', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED' });
    expect((await put(h, accountant, profileId, { idNumber: IL_ID, withholdingFileNumber: WITHHOLDING, tradeName: 'Nour Café' }, 1)).status).toBe(200);
    const [mail] = changedMails(h, owner.email);
    expect(changedMails(h, owner.email)).toHaveLength(1);
    expect(mail).toMatchObject({ locale: 'en', subject: 'Hadi Khatib changed your business details' });
    expect(mail!.text).toContain('ID number');
    expect(mail!.text).toContain('Withholding file');
    expect(mail!.text).toContain('Trade name');
    expect(mail!.text).not.toContain('Business type');
    expect(mail!.text).toContain(`http://localhost/p/${profileId}?editProfile=${profileId}`);
    expect(mail!.text).toMatch(/http:\/\/localhost\/mail-off\?mail=accountant-notices#[\w.-]+/);
    expect(mail!.headers?.['List-Unsubscribe']).toContain('mail=accountant-notices');
    for (const secret of [IL_ID, '6782', WITHHOLDING, 'Nour']) expect(mail!.text + mail!.html).not.toContain(secret);
    // The same values again: nothing changed, nothing sent.
    const same = await put(h, accountant, profileId, { idNumber: IL_ID, withholdingFileNumber: WITHHOLDING }, 2);
    expect(same.status).toBe(200);
    expect(changedMails(h, owner.email)).toHaveLength(1);
    // The next change is its own mail.
    later(h);
    expect((await put(h, accountant, profileId, { incomeTaxTrack: 'REGULAR' }, (await read(same)).version)).status).toBe(200);
    expect(changedMails(h, owner.email)).toHaveLength(2);
    // The accountant is never mailed this.
    expect(changedMails(h, accountant.email)).toEqual([]);
  });

  it('writes in the owner’s language', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED', locale: 'ar' });
    await put(h, accountant, profileId, { incomeTaxTrack: 'REGULAR' }, 1);
    const [mail] = changedMails(h, owner.email);
    expect(mail).toMatchObject({ locale: 'ar', subject: 'غيّر Hadi Khatib تفاصيل مصلحتك' });
    expect(mail!.text).toContain('مسار ضريبة الدخل');
  });

  it('an owner who turned accountant notices off gets no mail; the change still shows in Business details', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED' });
    await h.store.users.setMailCategory(owner.userId, 'accountantNotices', true, h.now());
    await put(h, accountant, profileId, { incomeTaxTrack: 'REGULAR' }, 1);
    expect(changedMails(h, owner.email)).toEqual([]);
    expect((await ownerGet(h, owner, profileId)).changedByAccountant).toEqual(['incomeTaxTrack']);
  });

  it('the owner’s own edits send nothing, to the owner or the accountant', async () => {
    const h = harness();
    const { owner, profileId, accountant } = await client(h, { type: 'LICENSED' });
    await ownerPut(h, owner, profileId, { incomeTaxTrack: 'REGULAR' }, 1);
    expect(changedMails(h, owner.email)).toEqual([]);
    expect(changedMails(h, accountant.email)).toEqual([]);
  });
});

describe('the audit', () => {
  it('each accountant save that changed something is tax_identity.updated as the accountant, field names only', async () => {
    const h = harness();
    const { profileId, accountant } = await client(h, { type: 'LICENSED' });
    await put(h, accountant, profileId, { idNumber: IL_ID, tradeName: 'Haddad' }, 1);
    await put(h, accountant, profileId, { tradeName: 'Haddad' }, 2);
    const events = (await h.store.audit.listByOrganization(profileId, 100)).filter((e) => e.action === 'tax_identity.updated' && e.actorId === accountant.userId);
    expect(events).toHaveLength(1);
    expect(events[0]!.metadata).toEqual({ fields: ['idNumber', 'tradeName'], as: 'accountant' });
    expect(JSON.stringify(events)).not.toContain(IL_ID);
  });
});

describe('the flag', () => {
  it('CLIENT_IDENTITY off: every route answers 404', async () => {
    const h = harness({}, false);
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    const accountant = await shared(h, owner, profileId);
    expect((await get(h, accountant, profileId)).status).toBe(404);
    expect((await put(h, accountant, profileId, { tradeName: 'X' })).status).toBe(404);
    expect((await get(h, accountant, profileId, '/id-number')).status).toBe(404);
    expect((await seen(h, accountant, profileId)).status).toBe(404);
  });
});
