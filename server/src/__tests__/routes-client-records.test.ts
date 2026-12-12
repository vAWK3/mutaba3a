import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { SESSION_ONLY_ENTITY_TYPES } from '../routes/audit.js';
import { apiKeyOn, PEPPER } from './helpers/payroll.js';

/**
 * MUT-1407 (epic MUT-1400, ADR-474): an accountant's client numbers and notes. Who may; the proposal by business type and
 * range (gaps never refilled, full = null, OTHER while untyped); the number refused when the same accountant holds it;
 * If-Match; a business-type change never renumbering; the ranges (defaults, edits, overlap); the desk row's new fields
 * and that the profile's owners never see them; one read per list whatever its length; the audit row without values; the flag.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const harness = (on = true) => accountantHarness(on ? { clientIdentity: { vault: VAULT } } : {});
type H = AccountantHarness;

const record = (h: H, p: Person, profileId: string, body: unknown, version?: number) => h.app.request(`/v1/clients/${profileId}/record`, json(body, { ...p.auth, ...(version === undefined ? {} : { 'if-match': String(version) }) }, 'PUT'));
const next = (h: H, p: Person, profileId: string) => h.app.request(`/v1/clients/${profileId}/next-number`, { headers: p.auth });
const ranges = (h: H, p: Person) => h.app.request('/v1/clients/numbering', { headers: p.auth });
const setRanges = (h: H, p: Person, body: unknown) => h.app.request('/v1/clients/numbering', json(body, p.auth, 'PUT'));
const clients = async (h: H, p: Person) => (await read(await h.app.request('/v1/clients', { headers: p.auth }))).items as Array<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
const setType = (h: H, owner: Person, profileId: string, businessType: string) => h.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ businessType }, owner.auth, 'PUT'));

async function client(h: H, accountant: Person, type?: string, name = 'Haddad Studio') {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, name);
  if (type) expect((await setType(h, owner, profileId, type)).status).toBe(200);
  await shared(h, owner, profileId, accountant);
  return { owner, profileId };
}

describe('who may', () => {
  it('the accountant of an ACTIVE grant; a stranger, the owner and an API key are refused', async () => {
    const h = harness();
    const accountant = await person(h, { displayName: 'Hadi Accountant' });
    const { owner, profileId } = await client(h, accountant, 'COMPANY');
    expect((await next(h, accountant, profileId)).status).toBe(200);
    expect((await record(h, accountant, profileId, { notes: 'x' })).status).toBe(200);
    const stranger = await person(h);
    expect((await next(h, stranger, profileId)).status).toBe(404);
    expect((await record(h, stranger, profileId, { notes: 'x' })).status).toBe(404);
    expect((await next(h, owner, profileId)).status).toBe(404);
    expect((await record(h, owner, profileId, { clientNumber: 5 })).status).toBe(404);
    const key = await apiKeyOn(h as never);
    expect([401, 403]).toContain((await h.app.request(`/v1/clients/${profileId}/next-number`, { headers: key })).status);
    expect((await h.app.request('/v1/clients/numbering', { headers: key })).status).toBeGreaterThanOrEqual(401);
  });

  it('a revoked grant is refused like a stranger', async () => {
    const h = harness();
    const accountant = await person(h);
    const { owner, profileId } = await client(h, accountant, 'COMPANY');
    const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
    const id = (grants.items ?? grants)[0].id as string;
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${id}`, { method: 'DELETE', headers: owner.auth })).status).toBe(204);
    expect((await next(h, accountant, profileId)).status).toBe(404);
  });
});

describe('the proposal', () => {
  it('starts at the range of the client’s business type; OTHER while it has none', async () => {
    const h = harness();
    const accountant = await person(h);
    const types: Array<[string | undefined, string, number]> = [['COMPANY', 'COMPANY', 100], ['LICENSED', 'LICENSED', 200], ['EXEMPT', 'EXEMPT', 300], ['PARTNERSHIP', 'PARTNERSHIP', 400], ['NONPROFIT', 'NONPROFIT', 500], [undefined, 'OTHER', 600]];
    for (const [type, category, first] of types) {
      const { profileId } = await client(h, accountant, type);
      expect(await read(await next(h, accountant, profileId))).toEqual({ category, proposed: first });
    }
  });

  it('is one past the highest in use; gaps are never refilled; a number used by another category’s range is ignored', async () => {
    const h = harness();
    const accountant = await person(h);
    const a = await client(h, accountant, 'COMPANY');
    const b = await client(h, accountant, 'COMPANY');
    const c = await client(h, accountant, 'COMPANY');
    expect((await record(h, accountant, a.profileId, { clientNumber: 100 })).status).toBe(200);
    expect((await record(h, accountant, b.profileId, { clientNumber: 105 })).status).toBe(200);
    expect((await read(await next(h, accountant, c.profileId))).proposed).toBe(106);
    const licensed = await client(h, accountant, 'LICENSED');
    expect((await read(await next(h, accountant, licensed.profileId))).proposed).toBe(200);
  });

  it('is null when the range is full, and a colleague’s numbers do not count', async () => {
    const h = harness();
    const accountant = await person(h);
    const colleague = await person(h);
    await setRanges(h, accountant, { ranges: { COMPANY: { start: 100, end: 100 } } });
    const a = await client(h, accountant, 'COMPANY');
    const b = await client(h, accountant, 'COMPANY');
    expect((await record(h, accountant, a.profileId, { clientNumber: 100 })).status).toBe(200);
    expect(await read(await next(h, accountant, b.profileId))).toEqual({ category: 'COMPANY', proposed: null });
    // The colleague has their own numbering: the same profile asks the proposal for them.
    await shared(h, b.owner, b.profileId, colleague);
    expect((await read(await next(h, colleague, b.profileId))).proposed).toBe(100);
  });
});

describe('PUT record', () => {
  it('saves a number and notes, versions them, keeps what is left out, clears with null or blank notes', async () => {
    const h = harness();
    const accountant = await person(h);
    const { profileId } = await client(h, accountant, 'LICENSED');
    const first = await record(h, accountant, profileId, { clientNumber: 204, notes: ' calls on Sundays ' });
    expect(await read(first)).toEqual({ clientNumber: 204, notes: 'calls on Sundays', version: 1 });
    expect((await read(await record(h, accountant, profileId, { notes: 'again' }))).error.details).toMatchObject({ reason: 'VERSION_MISMATCH', currentVersion: 1 });
    expect(await read(await record(h, accountant, profileId, { notes: 'x'.repeat(10) }, 1))).toEqual({ clientNumber: 204, notes: 'xxxxxxxxxx', version: 2 });
    expect(await read(await record(h, accountant, profileId, { clientNumber: null, notes: '   ' }, 2))).toEqual({ clientNumber: null, notes: null, version: 3 });
    expect((await record(h, accountant, profileId, { notes: 'x'.repeat(2001) }, 3)).status).toBe(422);
    expect((await record(h, accountant, profileId, { clientNumber: 0 }, 3)).status).toBe(422);
    expect((await record(h, accountant, profileId, { clientNumber: 1.5 }, 3)).status).toBe(422);
    expect((await record(h, accountant, profileId, { extra: 1 }, 3)).status).toBe(422);
  });

  it('refuses a number the same accountant already uses, naming the holder; another accountant may use it', async () => {
    const h = harness();
    const accountant = await person(h);
    const colleague = await person(h);
    const a = await client(h, accountant, 'COMPANY');
    const b = await client(h, accountant, 'COMPANY');
    expect((await record(h, accountant, a.profileId, { clientNumber: 100 })).status).toBe(200);
    const refused = await record(h, accountant, b.profileId, { clientNumber: 100 });
    expect(refused.status).toBe(409);
    expect((await read(refused)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'CLIENT_NUMBER_TAKEN', heldBy: a.profileId } });
    await shared(h, b.owner, b.profileId, colleague);
    expect((await record(h, colleague, b.profileId, { clientNumber: 100 })).status).toBe(200);
  });

  it('two writes racing for the number the card proposed: one saves, the other is refused and asks again', async () => {
    const h = harness();
    const accountant = await person(h);
    const a = await client(h, accountant, 'COMPANY');
    const b = await client(h, accountant, 'COMPANY');
    const proposed = (await read(await next(h, accountant, a.profileId))).proposed as number;
    expect((await read(await next(h, accountant, b.profileId))).proposed).toBe(proposed);
    const results = await Promise.all([record(h, accountant, a.profileId, { clientNumber: proposed }), record(h, accountant, b.profileId, { clientNumber: proposed })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = results[0]!.status === 409 ? a : b;
    expect((await read(await next(h, accountant, loser.profileId))).proposed).toBe(proposed + 1);
  });

  it('a business-type change never renumbers: the number stays, the row says it is out of range, the proposal is the new range’s', async () => {
    const h = harness();
    const accountant = await person(h);
    const { owner, profileId } = await client(h, accountant, 'COMPANY');
    expect((await record(h, accountant, profileId, { clientNumber: 100 })).status).toBe(200);
    expect((await clients(h, accountant))[0]).toMatchObject({ clientNumber: 100, numberOutOfRange: false });
    expect((await h.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ businessType: 'LICENSED' }, { ...owner.auth, 'if-match': '1' }, 'PUT'))).status).toBe(200);
    expect((await clients(h, accountant))[0]).toMatchObject({ clientNumber: 100, numberOutOfRange: true });
    expect(await read(await next(h, accountant, profileId))).toEqual({ category: 'LICENSED', proposed: 200 });
    expect((await record(h, accountant, profileId, { clientNumber: 200 }, 1)).status).toBe(200);
    expect((await clients(h, accountant))[0]).toMatchObject({ clientNumber: 200, numberOutOfRange: false });
  });

  it('writes an audit row naming the fields, never the number or the notes', async () => {
    const h = harness();
    const accountant = await person(h);
    const { profileId } = await client(h, accountant, 'COMPANY');
    await record(h, accountant, profileId, { clientNumber: 123, notes: 'private words' });
    const events = await h.store.audit.listByOrganization(profileId, 100);
    const own = events.filter((e) => e.action === 'client_record.updated');
    expect(own).toHaveLength(1);
    expect(own[0]!.metadata).toEqual({ fields: ['clientNumber', 'notes'] });
    expect(JSON.stringify(events)).not.toContain('private words');
    // An API key's audit list (Malafat) never shows it.
    expect(SESSION_ONLY_ENTITY_TYPES).toContain('client_record');
  });
});

describe('the ranges', () => {
  it('every accountant starts with the defaults; an edit changes only the categories named; the rest stay', async () => {
    const h = harness();
    const accountant = await person(h);
    const colleague = await person(h);
    const start = await read(await ranges(h, accountant));
    expect(start.ranges).toEqual(start.defaults);
    expect(start.saved).toBe(false);
    expect(start.defaults.COMPANY).toEqual({ start: 100, end: 199 });
    expect(start.defaults.NONPROFIT).toEqual({ start: 500, end: 599 });
    expect(start.defaults.OTHER).toEqual({ start: 600, end: 699 });
    const saved = await read(await setRanges(h, accountant, { ranges: { COMPANY: { start: 1000, end: 1999 } } }));
    expect(saved.ranges.COMPANY).toEqual({ start: 1000, end: 1999 });
    expect(saved.saved).toBe(true);
    expect((await read(await ranges(h, accountant))).saved).toBe(true);
    expect((await read(await ranges(h, colleague))).saved).toBe(false);
    expect(saved.ranges.LICENSED).toEqual({ start: 200, end: 299 });
    expect((await read(await ranges(h, accountant))).ranges.COMPANY).toEqual({ start: 1000, end: 1999 });
    expect((await read(await ranges(h, colleague))).ranges.COMPANY).toEqual({ start: 100, end: 199 });
  });

  it('proposals follow the edited range; numbers already given stay', async () => {
    const h = harness();
    const accountant = await person(h);
    const a = await client(h, accountant, 'COMPANY');
    const b = await client(h, accountant, 'COMPANY');
    expect((await record(h, accountant, a.profileId, { clientNumber: 100 })).status).toBe(200);
    await setRanges(h, accountant, { ranges: { COMPANY: { start: 1000, end: 1999 } } });
    expect((await read(await next(h, accountant, b.profileId))).proposed).toBe(1000);
    expect((await clients(h, accountant)).find((r) => r.profileId === a.profileId)).toMatchObject({ clientNumber: 100, numberOutOfRange: true });
  });

  it('refuses overlapping and invalid ranges with 422 and the reason; nothing changes', async () => {
    const h = harness();
    const accountant = await person(h);
    const overlap = await setRanges(h, accountant, { ranges: { COMPANY: { start: 100, end: 250 } } });
    expect(overlap.status).toBe(422);
    expect((await read(overlap)).error.details).toMatchObject({ reason: 'RANGE_OVERLAP', category: 'COMPANY', other: 'LICENSED' });
    const invalid = await setRanges(h, accountant, { ranges: { OTHER: { start: 50, end: 40 } } });
    expect((await read(invalid)).error.details).toMatchObject({ reason: 'RANGE_INVALID', category: 'OTHER' });
    expect((await setRanges(h, accountant, { ranges: {} })).status).toBe(422);
    expect((await setRanges(h, accountant, { ranges: { NOPE: { start: 1, end: 2 } } })).status).toBe(422);
    const now = await read(await ranges(h, accountant));
    expect(now.ranges).toEqual(now.defaults);
  });
});

describe('GET /v1/clients', () => {
  it('rows carry the number, notes, version, the identity and what the client changed since the accountant took them on', async () => {
    const h = harness();
    const accountant = await person(h);
    const { owner, profileId } = await client(h, accountant, 'COMPANY');
    await record(h, accountant, profileId, { clientNumber: 101, notes: 'ask for the lease' });
    // The client edits a registration field after the accountant took the client on.
    h.setNow(new Date(h.now().getTime() + 3_600_000));
    expect((await h.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ companyNumber: '515251312', legalName: 'Haddad Ltd' }, { ...owner.auth, 'if-match': '1' }, 'PUT'))).status).toBe(200);
    const [row] = await clients(h, accountant);
    expect(row).toMatchObject({ clientNumber: 101, notes: 'ask for the lease', numberOutOfRange: false, recordVersion: 1, identitySeenAt: null });
    expect(row!.identity).toMatchObject({ businessType: 'COMPANY', legalName: 'Haddad Ltd', companyNumber: '515251312', idLast4: null });
    expect(row!.identity.changedByClient.sort()).toEqual(['companyNumber', 'legalName']);
    expect(row!.identity).not.toHaveProperty('confirmation');
  });

  it('a client with no record reads version 0, no number, no identity', async () => {
    const h = harness();
    const accountant = await person(h);
    await client(h, accountant);
    const [row] = await clients(h, accountant);
    expect(row).toMatchObject({ clientNumber: null, notes: null, numberOutOfRange: false, recordVersion: 0, identitySeenAt: null, identity: null });
  });

  it('the profile’s owners never see the number or the notes', async () => {
    const h = harness();
    const accountant = await person(h);
    const { owner, profileId } = await client(h, accountant, 'COMPANY');
    await record(h, accountant, profileId, { clientNumber: 150, notes: 'private words' });
    const texts = [
      await (await h.app.request('/v1/me', { headers: owner.auth })).text(),
      await (await h.app.request(`/v1/profiles/${profileId}/tax-identity`, { headers: owner.auth })).text(),
      await (await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth })).text(),
      await (await h.app.request('/v1/clients', { headers: owner.auth })).text(),
    ];
    for (const t of texts) {
      expect(t).not.toContain('private words');
      expect(t).not.toContain('clientNumber');
    }
  });

  it('reads the records and the identities once whatever the length of the list', async () => {
    const counts: Array<{ records: number; identities: number }> = [];
    for (const n of [1, 12]) {
      const h = harness();
      const accountant = await person(h);
      for (let i = 0; i < n; i++) await client(h, accountant, 'COMPANY', `Client ${i}`);
      let records = 0;
      let identities = 0;
      const { clientRecords, taxIdentities } = h.store;
      const listFor = clientRecords.listFor.bind(clientRecords);
      const listOf = taxIdentities.listOf.bind(taxIdentities);
      clientRecords.listFor = async (id) => (records++, listFor(id));
      taxIdentities.listOf = async (ids) => (identities++, listOf(ids));
      expect(await clients(h, accountant)).toHaveLength(n);
      counts.push({ records, identities });
    }
    expect(counts[0]).toEqual(counts[1]);
    expect(counts[0]).toEqual({ records: 1, identities: 1 });
  });
});

describe('the flag', () => {
  it('CLIENT_IDENTITY off: the four routes answer 404 and the rows carry none of the new fields', async () => {
    const h = harness(false);
    const accountant = await person(h);
    const owner = await person(h);
    const profileId = await businessOf(h, owner);
    await shared(h, owner, profileId, accountant);
    expect((await ranges(h, accountant)).status).toBe(404);
    expect((await setRanges(h, accountant, { ranges: { COMPANY: { start: 1, end: 2 } } })).status).toBe(404);
    expect((await next(h, accountant, profileId)).status).toBe(404);
    expect((await record(h, accountant, profileId, { notes: 'x' })).status).toBe(404);
    const [row] = await clients(h, accountant);
    for (const key of ['clientNumber', 'notes', 'numberOutOfRange', 'recordVersion', 'identitySeenAt', 'identity']) expect(row).not.toHaveProperty(key);
  });
});

/**
 * MUT-1547 (ADR-512, ACCOUNTANT_OFFICE): the accountant's records and ranges belong to their office. The migration (or
 * set-up, MUT-1548) adopts the office; with the flag on everything is read by it, with it off by the accountant, and
 * both keys are written either way, so what was saved survives the flag going on or off.
 */
describe('the office (MUT-1547)', () => {
  const officeHarness = (on: boolean, store?: H['store']) => accountantHarness({ clientIdentity: { vault: VAULT }, accountantOffice: on, ...(store ? { store } : {}) });

  async function adoptOffice(h: H, accountant: Person): Promise<string> {
    const created = await h.store.organizations.createOwned(accountant.userId, { name: 'Dar Accounting', slug: `p-${crypto.randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: h.now() }, 20, { actorId: accountant.userId, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: accountant.userId, organizationId: created.organization.id, at: h.now() })).toBe(true);
    return created.organization.id;
  }

  it('on: a grant accepted after the office names it; numbers, notes and ranges are saved under the office', async () => {
    const h = officeHarness(true);
    const accountant = await person(h, { displayName: 'Hadi Accountant' });
    const officeId = await adoptOffice(h, accountant);
    const { profileId } = await client(h, accountant, 'COMPANY');
    expect((await h.store.accountantGrants.findActive(accountant.userId, profileId))?.officeOrganizationId).toBe(officeId);
    // MUT-1726: the accept linked the client to an office customer, so the office's record exists: If-Match as the desk row says.
    const [before] = await clients(h, accountant);
    expect((await record(h, accountant, profileId, { clientNumber: 120, notes: 'office note' }, before!.recordVersion || undefined)).status).toBe(200);
    expect(await h.store.clientRecords.get({ accountantUserId: accountant.userId, officeId, byOffice: true }, profileId)).toMatchObject({ clientNumber: 120, notes: 'office note', officeOrganizationId: officeId });
    expect((await setRanges(h, accountant, { ranges: { COMPANY: { start: 1000, end: 1999 } } })).status).toBe(200);
    expect((await h.store.clientRecords.rangesOf({ accountantUserId: accountant.userId, officeId, byOffice: true })).get('COMPANY')).toEqual({ start: 1000, end: 1999 });
    const [row] = await clients(h, accountant);
    expect(row).toMatchObject({ clientNumber: 120, notes: 'office note' });
  });

  it('what an accountant kept before the office stays theirs with the flag off and on', async () => {
    const off = officeHarness(false);
    const accountant = await person(off);
    const { profileId } = await client(off, accountant, 'COMPANY');
    expect((await record(off, accountant, profileId, { clientNumber: 101, notes: 'before' })).status).toBe(200);
    expect((await setRanges(off, accountant, { ranges: { COMPANY: { start: 100, end: 150 } } })).status).toBe(200);
    // The migration: the office is adopted and the rows gain its key.
    await adoptOffice(off, accountant);
    for (const h of [off, officeHarness(true, off.store)]) {
      const [row] = await clients(h, accountant);
      expect(row).toMatchObject({ clientNumber: 101, notes: 'before', recordVersion: 1 });
      expect((await read(await ranges(h, accountant))).ranges.COMPANY).toEqual({ start: 100, end: 150 });
      expect(await read(await next(h, accountant, profileId))).toEqual({ category: 'COMPANY', proposed: 100 });
    }
    // A write with the flag on is read with it off, and the other way round.
    const on = officeHarness(true, off.store);
    expect((await record(on, accountant, profileId, { notes: 'on' }, 1)).status).toBe(200);
    expect((await clients(off, accountant))[0]).toMatchObject({ notes: 'on', recordVersion: 2 });
    expect((await record(off, accountant, profileId, { notes: 'off' }, 2)).status).toBe(200);
    expect((await clients(on, accountant))[0]).toMatchObject({ notes: 'off', recordVersion: 3 });
  });

  it('on, an accountant with no office reads and writes by their own key, as before', async () => {
    const h = officeHarness(true);
    const accountant = await person(h);
    const { profileId } = await client(h, accountant, 'LICENSED');
    expect((await h.store.accountantGrants.findActive(accountant.userId, profileId))?.officeOrganizationId).toBeNull();
    expect((await record(h, accountant, profileId, { clientNumber: 200 })).status).toBe(200);
    expect((await clients(h, accountant))[0]).toMatchObject({ clientNumber: 200 });
  });
});
