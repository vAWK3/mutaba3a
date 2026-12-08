import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { ADMIN, accountantHarness, businessOf, idem, JOB, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { apiKeyOn, coOwnerOf, memberAs, PEPPER } from './helpers/payroll.js';

/**
 * MUT-1406 (epic MUT-1400, ADR-474): a business profile's tax identity through the owner's door: who may, absent keeps
 * and null clears, If-Match, the formats, the sealed ID (last 4, the audited full read, never in an audit row), the
 * fieldChanges record, the owner's "changed by your accountant" marker, Later, /v1/me, setup's business type, the issuer
 * details kept equal on every write path, VAT periods reading the identity, the ID backfill job, and the flag.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const IL_ID = '123456782';
const COMPANY_NO = '515251312';

function harness(on = true) {
  return accountantHarness(on ? { clientIdentity: { vault: VAULT } } : {});
}
type H = AccountantHarness;
const base = (profileId: string) => `/v1/profiles/${profileId}/tax-identity`;
const get = (h: H, p: Person, profileId: string, sub = '') => h.app.request(`${base(profileId)}${sub}`, { headers: p.auth });
const put = (h: H, p: Person, profileId: string, body: unknown, version?: number) => h.app.request(base(profileId), json(body, { ...p.auth, ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));
const post = (h: H, p: Person, profileId: string, sub: string) => h.app.request(`${base(profileId)}${sub}`, { method: 'POST', headers: p.auth });

async function setup(h: H) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { owner, profileId };
}

async function issuer(h: H, owner: Person, profileId: string, body: Record<string, unknown>, version?: number) {
  await h.app.request(`/admin/v1/users/${owner.userId}/features/invoicing`, { method: 'PUT', headers: ADMIN });
  const res = await h.app.request('/v1/issuer', json(body, { ...owner.on(profileId), ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));
  if (res.status !== 200) throw new Error(`issuer failed: ${res.status} ${await res.text()}`);
  return read(res);
}

describe('who may', () => {
  it('owners and co-owners read and write; a bookkeeper 403; an accountant, a stranger and a personal profile 404; an API key 401/403', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    const coOwner = await coOwnerOf(h as never, profileId);
    expect((await get(h, owner, profileId)).status).toBe(200);
    expect((await put(h, coOwner, profileId, { tradeName: 'Studio' })).status).toBe(200);
    const bookkeeper = await memberAs(h as never, profileId, 'BOOKKEEPER');
    const refused = await get(h, bookkeeper, profileId);
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.details).toMatchObject({ reason: 'NOT_OWNER' });
    const accountant = await shared(h, owner, profileId);
    expect((await get(h, accountant, profileId)).status).toBe(404);
    expect((await put(h, accountant, profileId, { tradeName: 'X' }, 1)).status).toBe(404);
    const stranger = await person(h);
    expect((await get(h, stranger, profileId)).status).toBe(404);
    expect((await get(h, owner, owner.personalId)).status).toBe(404);
    const key = await apiKeyOn(h as never);
    expect([401, 403]).toContain((await h.app.request(base(profileId), { headers: key })).status);
  });
});

describe('reading and writing', () => {
  it('starts empty at version 0; a PUT without If-Match creates; absent keeps, null clears; If-Match is enforced', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    expect(await read(await get(h, owner, profileId))).toMatchObject({ legalName: null, businessType: null, idNumber: null, version: 0, fieldChanges: {}, changedByAccountant: [], warnings: [] });
    const created = await read(await put(h, owner, profileId, { legalName: 'Samer Haddad', tradeName: 'Haddad Studio', businessType: 'LICENSED', idNumber: IL_ID, withholdingFileNumber: '912345678' }));
    expect(created).toMatchObject({ legalName: 'Samer Haddad', tradeName: 'Haddad Studio', businessType: 'LICENSED', incomeTaxTrack: null, idNumber: { last4: '6782' }, withholdingFileNumber: '912345678', version: 1 });
    expect(JSON.stringify(created)).not.toContain(IL_ID);
    expect((await put(h, owner, profileId, { tradeName: 'Again' })).status).toBe(409);
    const stale = await put(h, owner, profileId, { tradeName: 'Again' }, 7);
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 1 });
    const kept = await read(await put(h, owner, profileId, { incomeTaxTrack: 'SMALL_BUSINESS', withholdingFileNumber: null }, 1));
    expect(kept).toMatchObject({ legalName: 'Samer Haddad', businessType: 'LICENSED', incomeTaxTrack: 'SMALL_BUSINESS', withholdingFileNumber: null, idNumber: { last4: '6782' }, version: 2 });
  });

  it('refuses wrong formats with details.reason and field; a withholding file not starting with 9 saves with a warning', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{ companyNumber: '515251319' }, 'TAX_ID_INVALID', 'companyNumber'],
      [{ vatFileNumber: '12' }, 'TAX_ID_INVALID', 'vatFileNumber'],
      [{ idNumber: '123456789' }, 'ID_NUMBER_INVALID', 'idNumber'],
      [{ withholdingFileNumber: '9123' }, 'WITHHOLDING_FILE_INVALID', 'withholdingFileNumber'],
      [{ businessType: 'COMPANY', incomeTaxTrack: 'REGULAR' }, 'FIELD_NOT_FOR_TYPE', 'incomeTaxTrack'],
      [{ businessType: 'EXEMPT', companyNumber: COMPANY_NO }, 'FIELD_NOT_FOR_TYPE', 'companyNumber'],
    ];
    for (const [body, reason, field] of cases) {
      const res = await put(h, owner, profileId, body);
      expect(res.status).toBe(422);
      expect((await read(res)).error.details).toMatchObject({ reason, field });
    }
    expect((await put(h, owner, profileId, { bogus: 1 })).status).toBe(422);
    const unusual = await read(await put(h, owner, profileId, { withholdingFileNumber: '512345678' }));
    expect(unusual).toMatchObject({ withholdingFileNumber: '512345678', warnings: ['WITHHOLDING_FILE_UNUSUAL'] });
  });

  it('a company’s income-tax track is COMPANY', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    expect(await read(await put(h, owner, profileId, { businessType: 'COMPANY', companyNumber: '51-525131-2' }))).toMatchObject({ businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', companyNumber: COMPANY_NO });
  });
});

describe('the ID number', () => {
  it('is sealed at rest, last 4 in answers, the full number only from …/id-number, each read audited without it', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await put(h, owner, profileId, { businessType: 'LICENSED', idNumber: IL_ID });
    const row = (await h.store.taxIdentities.get(profileId))!;
    expect(row.idNumberSealed).not.toContain(IL_ID);
    expect(row.idNumberDigest).toBe(VAULT.digest({ type: 'IL_ID', value: IL_ID }));
    expect(row.idNumberLast4).toBe('6782');
    expect(await read(await get(h, owner, profileId, '/id-number'))).toEqual({ idNumber: IL_ID });
    await get(h, owner, profileId, '/id-number');
    const audit = await h.store.audit.listByOrganization(profileId, 100);
    expect(audit.filter((e) => e.action === 'tax_identity.id_revealed')).toHaveLength(2);
    expect(audit.find((e) => e.action === 'tax_identity.updated')).toMatchObject({ entityType: 'tax_identity', metadata: { fields: ['businessType', 'idNumber'], as: 'owner' } });
    expect(JSON.stringify(audit)).not.toContain(IL_ID);
  });

  it('no number: …/id-number answers null and audits nothing', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    expect(await read(await get(h, owner, profileId, '/id-number'))).toEqual({ idNumber: null });
    expect((await h.store.audit.listByOrganization(profileId, 100)).filter((e) => e.action === 'tax_identity.id_revealed')).toHaveLength(0);
  });

  it('a request body with the number never reaches a log line', async () => {
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, { write: (line: string) => void lines.push(line) });
    const h = accountantHarness({ clientIdentity: { vault: VAULT }, logger });
    const { owner, profileId } = await setup(h);
    await put(h, owner, profileId, { businessType: 'LICENSED', idNumber: IL_ID });
    await put(h, owner, profileId, { idNumber: '12345678' }, 1);
    await get(h, owner, profileId, '/id-number');
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toContain(IL_ID);
  });
});

describe('fieldChanges and the owner’s marker', () => {
  it('records who changed each registration field and when; the trade name is not tracked', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    const at = h.now().toISOString();
    const saved = await read(await put(h, owner, profileId, { businessType: 'COMPANY', tradeName: 'Haddad' }));
    expect(saved.fieldChanges).toEqual({ businessType: { at, by: 'OWNER' }, incomeTaxTrack: { at, by: 'OWNER' } });
    expect(saved.changedByAccountant).toEqual([]);
  });

  it('shows the fields an accountant changed after the owner last looked; seen clears them; the owner’s own edit never marks', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await put(h, owner, profileId, { businessType: 'LICENSED' });
    // The accountant's write is MUT-1410's route; here its record, as that route writes it.
    const row = (await h.store.taxIdentities.get(profileId))!;
    h.setNow(new Date(h.now().getTime() + 60_000));
    await h.store.taxIdentities.put(profileId, { ...row, fieldChanges: { ...row.fieldChanges, businessType: { at: h.now().toISOString(), by: 'ACCOUNTANT' } }, businessType: 'EXEMPT', answered: null }, row.version, h.now());
    expect((await read(await get(h, owner, profileId))).changedByAccountant).toEqual(['businessType']);
    h.setNow(new Date(h.now().getTime() + 60_000));
    expect((await post(h, owner, profileId, '/seen')).status).toBe(204);
    expect((await read(await get(h, owner, profileId))).changedByAccountant).toEqual([]);
    h.setNow(new Date(h.now().getTime() + 60_000));
    const after = await read(await put(h, owner, profileId, { businessType: 'LICENSED' }, 2));
    expect(after.changedByAccountant).toEqual([]);
    expect(after.fieldChanges.businessType.by).toBe('OWNER');
  });
});

describe('/v1/me and setup', () => {
  const stateOf = async (h: H, p: Person, profileId: string) => (await read(await h.app.request('/v1/me', { headers: p.auth }))).profiles.find((x: { id: string }) => x.id === profileId);

  it('taxIdentityState goes MISSING → LATER → ANSWERED on business profiles only, with client_identity in features', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    expect((await stateOf(h, owner, profileId)).taxIdentityState).toBe('MISSING');
    expect((await stateOf(h, owner, owner.personalId)).taxIdentityState).toBeUndefined();
    expect((await post(h, owner, profileId, '/later')).status).toBe(200);
    expect((await stateOf(h, owner, profileId)).taxIdentityState).toBe('LATER');
    await put(h, owner, profileId, { businessType: 'EXEMPT' }, 1);
    // A licensed or exempt dealer is answered only once the income-tax track is set too.
    expect((await stateOf(h, owner, profileId)).taxIdentityState).toBe('LATER');
    await put(h, owner, profileId, { incomeTaxTrack: 'SMALL_BUSINESS' }, 2);
    expect((await stateOf(h, owner, profileId)).taxIdentityState).toBe('ANSWERED');
    expect((await read(await h.app.request('/v1/me', { headers: owner.auth }))).user.features).toContain('client_identity');
  });

  it('setup sends the business type; a company gets the COMPANY track; a personal profile may not carry one', async () => {
    const h = harness();
    const owner = await person(h);
    const res = await h.app.request('/v1/profiles', json({ name: 'Haddad Ltd', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', taxIdentity: { businessType: 'COMPANY' } }, { ...owner.auth, ...idem() }));
    expect(res.status).toBe(201);
    const profileId = (await read(res)).id as string;
    expect(await read(await get(h, owner, profileId))).toMatchObject({ businessType: 'COMPANY', incomeTaxTrack: 'COMPANY', answeredAt: h.now().toISOString() });
    expect((await stateOf(h, owner, profileId)).taxIdentityState).toBe('ANSWERED');
    const personal = await h.app.request('/v1/profiles', json({ name: 'Home', type: 'PERSONAL', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', taxIdentity: { businessType: 'LICENSED' } }, { ...owner.auth, ...idem() }));
    expect(personal.status).toBe(422);
  });

  it('setup may send the income-tax track; a licensed dealer without one is still MISSING; a track that does not fit is refused before the profile exists', async () => {
    const h = harness();
    const owner = await person(h);
    const create = (taxIdentity: unknown) => h.app.request('/v1/profiles', json({ name: 'Haddad Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', taxIdentity }, { ...owner.auth, ...idem() }));
    const withTrack = await create({ businessType: 'LICENSED', incomeTaxTrack: 'SMALL_BUSINESS' });
    expect(withTrack.status).toBe(201);
    const answered = (await read(withTrack)).id as string;
    expect(await read(await get(h, owner, answered))).toMatchObject({ businessType: 'LICENSED', incomeTaxTrack: 'SMALL_BUSINESS', fieldChanges: { businessType: { by: 'OWNER' }, incomeTaxTrack: { by: 'OWNER' } } });
    expect((await stateOf(h, owner, answered)).taxIdentityState).toBe('ANSWERED');
    const typeOnly = (await read(await create({ businessType: 'LICENSED' }))).id as string;
    expect((await stateOf(h, owner, typeOnly)).taxIdentityState).toBe('MISSING');
    const before = (await read(await h.app.request('/v1/me', { headers: owner.auth }))).profiles.length;
    for (const bad of [{ businessType: 'COMPANY', incomeTaxTrack: 'REGULAR' }, { businessType: 'LICENSED', incomeTaxTrack: 'COMPANY' }, { businessType: 'NONPROFIT', incomeTaxTrack: 'SMALL_BUSINESS' }]) {
      const refused = await create(bad);
      expect(refused.status).toBe(422);
      expect((await read(refused)).error.details).toMatchObject({ reason: 'FIELD_NOT_FOR_TYPE', field: 'incomeTaxTrack' });
    }
    expect((await read(await h.app.request('/v1/me', { headers: owner.auth }))).profiles.length).toBe(before);
  });
});

describe('the small-business track’s figures (il.incomeTax.smallBusiness)', () => {
  it('GET answers today’s cap and taxable share from the pack, before and after anything is saved', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    const FIGURES = { capMinor: 12_283_300, currency: 'ILS', taxableShare: 0.7 };
    expect((await read(await get(h, owner, profileId))).smallBusiness).toEqual(FIGURES);
    expect((await read(await put(h, owner, profileId, { businessType: 'EXEMPT', incomeTaxTrack: 'SMALL_BUSINESS' }))).smallBusiness).toEqual(FIGURES);
    h.setNow(new Date('2025-06-01T09:00:00Z'));
    expect((await read(await get(h, owner, profileId))).smallBusiness).toBeNull();
  });
});

describe('issuer details and the identity stay equal (ADR-474 d2)', () => {
  const pair = async (h: H, profileId: string) => {
    const [identity, issuerRow] = await Promise.all([h.store.taxIdentities.get(profileId), h.store.issuing.getIssuer(profileId)]);
    return { identity, issuerRow };
  };

  it('PUT /v1/issuer (setup Details, and later edits) writes the identity', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await issuer(h, owner, profileId, { legalName: 'Haddad Ltd', vatId: COMPANY_NO, dealerType: 'COMPANY' });
    let { identity, issuerRow } = await pair(h, profileId);
    expect(identity).toMatchObject({ legalName: 'Haddad Ltd', businessType: 'COMPANY', incomeTaxTrack: 'COMPANY' });
    expect(identity!.answeredAt).not.toBeNull();
    await issuer(h, owner, profileId, { legalName: 'Haddad Studio', vatId: IL_ID, dealerType: 'EXEMPT' }, issuerRow!.version);
    ({ identity, issuerRow } = await pair(h, profileId));
    expect([identity!.legalName, identity!.businessType, identity!.incomeTaxTrack]).toEqual([issuerRow!.legalName, issuerRow!.dealerType, null]);
  });

  it('the identity PUT writes the issuer details (version up); a partnership prints as licensed and stays a partnership', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    const first = await issuer(h, owner, profileId, { legalName: 'Haddad', vatId: IL_ID, dealerType: 'LICENSED' });
    const identity = await read(await get(h, owner, profileId));
    await put(h, owner, profileId, { legalName: 'Haddad & Sons', businessType: 'PARTNERSHIP' }, identity.version);
    let { identity: row, issuerRow } = await pair(h, profileId);
    expect(issuerRow).toMatchObject({ legalName: 'Haddad & Sons', dealerType: 'LICENSED', version: first.version + 1 });
    expect(row!.businessType).toBe('PARTNERSHIP');
    // The defaults save (same name and type) and a details save as LICENSED keep the partnership.
    await issuer(h, owner, profileId, { legalName: 'Haddad & Sons', vatId: IL_ID, dealerType: 'LICENSED' }, issuerRow!.version);
    ({ identity: row, issuerRow } = await pair(h, profileId));
    expect([row!.businessType, row!.legalName]).toEqual(['PARTNERSHIP', issuerRow!.legalName]);
  });

  it('once invoicing is set up, the legal name and business type can’t be cleared', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await issuer(h, owner, profileId, { legalName: 'Haddad', vatId: IL_ID, dealerType: 'LICENSED' });
    const { version } = await read(await get(h, owner, profileId));
    const res = await put(h, owner, profileId, { legalName: null }, version);
    expect((await read(res)).error.details).toMatchObject({ reason: 'ISSUER_FIELD_REQUIRED', field: 'legalName' });
  });
});

describe('VAT periods read the identity first', () => {
  it('a partnership defaults to the licensed dealer’s period; an exempt identity wins over a stale issuer row', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await put(h, owner, profileId, { businessType: 'PARTNERSHIP' });
    const view = (await h.store.vatPeriods.viewsOf([profileId])).get(profileId)!;
    expect(view.dealerType).toBe('LICENSED');
    await put(h, owner, profileId, { businessType: 'EXEMPT' }, 1);
    expect((await h.store.vatPeriods.viewsOf([profileId])).get(profileId)!.dealerType).toBe('EXEMPT');
  });
});

describe('the ID backfill job', () => {
  it('seals a person’s issuer number as the ID once; a company number is left; safe to repeat; counts only', async () => {
    const h = harness();
    const a = await setup(h);
    await issuer(h, a.owner, a.profileId, { legalName: 'Haddad', vatId: IL_ID, dealerType: 'LICENSED' });
    const b = await setup(h);
    await issuer(h, b.owner, b.profileId, { legalName: 'Haddad Ltd', vatId: COMPANY_NO, dealerType: 'COMPANY' });
    const run = () => h.app.request('/jobs/v1/tax-identity/backfill-ids', { method: 'POST', headers: JOB });
    expect(await read(await run())).toEqual({ sealed: 1, skipped: 0 });
    expect(await read(await get(h, a.owner, a.profileId, '/id-number'))).toEqual({ idNumber: IL_ID });
    expect((await h.store.taxIdentities.get(b.profileId))!.idNumberSealed).toBeNull();
    expect(await read(await run())).toEqual({ sealed: 0, skipped: 0 });
    expect((await h.app.request('/jobs/v1/tax-identity/backfill-ids', { method: 'POST' })).status).toBe(401);
  });
});

describe('CLIENT_IDENTITY off', () => {
  it('every route answers 404 before authentication; /v1/me says nothing; setup ignores the type; issuer saves still keep the identity', async () => {
    const h = harness(false);
    const { owner, profileId } = await setup(h);
    expect((await h.app.request(base(profileId))).status).toBe(404);
    for (const [method, sub] of [['GET', ''], ['PUT', ''], ['GET', '/id-number'], ['POST', '/later'], ['POST', '/seen']] as const) {
      expect((await h.app.request(`${base(profileId)}${sub}`, { method, headers: owner.auth })).status).toBe(404);
    }
    expect((await h.app.request('/jobs/v1/tax-identity/backfill-ids', { method: 'POST', headers: JOB })).status).toBe(404);
    const me = await read(await h.app.request('/v1/me', { headers: owner.auth }));
    expect(me.user.features).not.toContain('client_identity');
    expect(me.profiles.every((p: Record<string, unknown>) => !('taxIdentityState' in p))).toBe(true);
    const res = await h.app.request('/v1/profiles', json({ name: 'Co', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', taxIdentity: { businessType: 'COMPANY' } }, { ...owner.auth, ...idem() }));
    expect(await h.store.taxIdentities.get((await read(res)).id)).toBeNull();
    await issuer(h, owner, profileId, { legalName: 'Haddad', vatId: IL_ID, dealerType: 'EXEMPT' });
    expect(await h.store.taxIdentities.get(profileId)).toMatchObject({ businessType: 'EXEMPT', legalName: 'Haddad' });
  });
});
