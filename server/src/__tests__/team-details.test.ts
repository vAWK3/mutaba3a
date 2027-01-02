import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createAddOwnedTeamBusinesses } from '../identity/team-businesses.js';
import { TeamClientError, type TeamBusinessDetails, type TeamOrg, type TeamTaken } from '../identity/team-client.js';
import { createCarryTeamDetails } from '../identity/team-details.js';
import type { Logger } from '../logger.js';
import type { SignImageKind } from '../issuing/types.js';
import type { IssuerDetailsInput } from '../repositories/ports.js';
import { identityApp, json, provisionPerson, read } from './helpers/identity-app.js';

/**
 * MUT-2898: a business that kept its details in the Team service starts its MTB3A record with them, once. MTB3A says
 * "taken" only after it saved them; what was typed in MTB3A is never overwritten.
 */
const SERVICE = 'mthool-service-token-with-at-least-32-chars';
const UID = 'uid-owner';
const COMPANY = '512345674';
const WITHHOLDING = '912345678';
const NONE: TeamBusinessDetails = { version: 'v1', legalName: null, tradeName: null, businessType: null, companyNumber: null, vatFileNumber: null, withholdingFileNumber: null, address: null, phone: null, email: null, website: null };
const FULL: TeamBusinessDetails = {
  ...NONE, legalName: 'Olive Press Ltd', tradeName: 'Olive', businessType: 'COMPANY', companyNumber: COMPANY, withholdingFileNumber: WITHHOLDING,
  address: { line1: 'Main 1', city: 'Haifa', postalCode: '31000', country: null }, phone: '04-1234567', email: 'hi@olive.example', website: 'https://olive.example',
};
const BRAND = { colour: '#1f6feb', social: { linkedin: 'https://linkedin.com/company/olive', instagram: null, facebook: null, x: null }, letterhead: { style: 'MODERN', signerName: 'Nour Haddad' } };
/** The shape `logoTypeOf` reads as a PNG, told apart by `seed`. */
const png = (seed: number) => {
  const b = Buffer.alloc(60, seed);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(8, 16);
  b.writeUInt32BE(8, 20);
  b.write('IEND', 52, 'latin1');
  return new Uint8Array(b);
};
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const ISSUER: IssuerDetailsInput = { legalName: 'Typed in invoicing', vatId: COMPANY, vatIdScheme: 'IL_TAX_ID', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, defaultDocumentsPreference: 'ON_PAYMENT', accent: null, signLine: false, signerName: null, taxName: null, taxRateBasisPoints: null };

/** The Team service's side of BAR-379, BAR-389 and BAR-390. */
function team(details: TeamBusinessDetails | null, files: Partial<Record<SignImageKind, Uint8Array>> = {}) {
  const held = { details, files };
  const client = {
    businessDetails: vi.fn(async (_orgId: string) => held.details && structuredClone(held.details)),
    businessDetailsImage: vi.fn(async (_orgId: string, kind: SignImageKind) => held.files[kind] ?? null),
    takeBusinessDetails: vi.fn(async (_orgId: string, body: TeamTaken) => {
      const d = held.details;
      if (!d) return true;
      if (d.version !== body.version) return false;
      if (d.brand && body.brand !== true) return false;
      for (const kind of ['signature', 'stamp'] as const) if (d.images?.[kind] && body.images?.[kind] !== d.images[kind]!.sha256) return false;
      held.details = null;
      return true;
    }),
  };
  return { held, client };
}

function setup(details: TeamBusinessDetails | null, files: Partial<Record<SignImageKind, Uint8Array>> = {}, budgetMs?: number) {
  const org: TeamOrg = { orgId: randomUUID(), name: 'Olive Press', ownerId: UID, source: 'TEAM', home: 'malafat', apps: ['malafat', 'mtb3a'] };
  const t = team(details, files);
  const organization = vi.fn(async (id: string) => (id === org.orgId ? org : null));
  const h = identityApp({
    signup: { open: true },
    app: { partnerServiceTokens: { MTHOOL: SERVICE }, registerBusinessTeam: async () => true, teamOrganizations: { organization, connectSelf: async () => ({ apps: org.apps, changed: false }), ...t.client } },
  });
  const warned: unknown[] = [];
  const logger = { warn: (...args: unknown[]) => void warned.push(args) } as unknown as Logger;
  const carry = createCarryTeamDetails({ store: h.store, client: t.client, now: h.now, live: ['IL'], prints: null, logger });
  const add = createAddOwnedTeamBusinesses({
    store: h.store, client: { organization }, now: h.now, logger, carry, ...(budgetMs === undefined ? {} : { budgetMs }),
    orgsOf: async () => [{ orgId: org.orgId, name: org.name, role: 'ADMIN', status: 'ACTIVE', source: 'TEAM', isOwner: true }],
  });
  const id = org.orgId;
  return {
    ...h, ...t, org, id, warned, add,
    async owner() {
      const p = await provisionPerson(h);
      await h.store.barmajiyatIdentities.link({ uid: UID, userId: p.id, proof: 'PASSWORD', at: h.now(), audit: [] });
      return p;
    },
    visit: async (userId: string) => { h.advance(11); await add(userId, 'req-1'); },
    signUp: (body: Record<string, unknown> = {}) => h.app.request('/partner/v1/MTHOOL/profiles', json({ externalTenantId: 't-1', displayName: 'Typed', organizationId: id, ...body }, { 'x-service-token': SERVICE, authorization: `Bearer ${h.token(UID, { email: 'nour@firm.ps', emailVerified: true })}` })),
    pending: async () => (await h.store.businessTeams.pendingDetails([id])).length > 0,
    identity: () => h.store.taxIdentities.get(id),
    edit: async (values: Record<string, string | null>, by: 'OWNER' | 'ACCOUNTANT' = 'ACCOUNTANT') => {
      const r = (await h.store.taxIdentities.get(id))!;
      const plain = { legalName: r.legalName, tradeName: r.tradeName, businessType: r.businessType, incomeTaxTrack: r.incomeTaxTrack, activity: r.activity, companyNumber: r.companyNumber, withholdingFileNumber: r.withholdingFileNumber, vatFileNumber: r.vatFileNumber };
      const marks = Object.fromEntries(Object.keys(values).filter((k) => k !== 'tradeName').map((k) => [k, { at: h.now().toISOString(), by }]));
      await h.store.taxIdentities.put(id, { ...plain, ...values, fieldChanges: { ...r.fieldChanges, ...marks }, answered: null } as never, r.version, h.now());
    },
  };
}

describe('the owner’s first visit', () => {
  it('starts the record with every detail, then says which version it took, and never asks again', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd', tradeName: 'Olive', businessType: 'COMPANY', companyNumber: COMPANY, vatFileNumber: null, withholdingFileNumber: WITHHOLDING, incomeTaxTrack: 'COMPANY', fieldChanges: { legalName: { by: 'OWNER' } } });
    expect(await s.store.organizations.getById(s.id)).toMatchObject({ addressLine1: 'Main 1', city: 'Haifa', postalCode: '31000', addressCountry: null });
    expect(await s.store.issuing.getHeldContacts(s.id)).toEqual({ phone: '04-1234567', email: 'hi@olive.example', website: 'https://olive.example' });
    expect(s.client.takeBusinessDetails).toHaveBeenCalledExactlyOnceWith(s.id, { version: 'v1' });
    await s.visit(p.id);
    expect(s.client.businessDetails).toHaveBeenCalledTimes(1);
    expect(await s.pending()).toBe(false);
  });

  it('a business with nothing in Team is asked about once, and nothing is written', async () => {
    const s = setup(null);
    const p = await s.owner();
    await s.visit(p.id);
    await s.visit(p.id);
    expect(s.client.businessDetails).toHaveBeenCalledTimes(1);
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    expect(await s.identity()).toBeNull();
  });

  it('a business that already had its record is never asked about', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    await s.store.partnerProfiles.addFromTeam({ organizationId: s.id, ownerUserId: p.id, name: 'Here already', slug: 'here', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', freeBusinessCap: 1, home: 'malafat', connection: null, requestId: null, at: s.now() });
    await s.store.businessTeams.endDetails(s.id);
    await s.visit(p.id);
    expect(s.client.businessDetails).not.toHaveBeenCalled();
    expect(await s.identity()).toBeNull();
  });

  it('a value MTB3A refuses stays empty, and the rest is kept', async () => {
    const s = setup({ ...FULL, companyNumber: '123', email: 'not-an-address', businessType: 'SOMETHING', phone: 'x'.repeat(41) });
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd', businessType: null, companyNumber: null, withholdingFileNumber: WITHHOLDING });
    expect(await s.store.issuing.getHeldContacts(s.id)).toEqual({ phone: null, email: null, website: 'https://olive.example' });
    // Nothing typed is lost: Team is not told to delete it.
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    expect(await s.pending()).toBe(true);
  });
});

describe('a refused value keeps the details in Team until it is corrected', () => {
  const wrong = { ...FULL, email: 'not-an-address' };

  it('says which field to operators, once, and no value', async () => {
    const s = setup(wrong);
    const p = await s.owner();
    await s.visit(p.id);
    await s.visit(p.id);
    expect(s.warned.filter((w) => (w as unknown[])[1] === 'team details refused; the Team service keeps them')).toEqual([[{ organizationId: s.id, fields: ['email'] }, expect.any(String)]]);
    expect(JSON.stringify(s.warned)).not.toContain('not-an-address');
    expect(s.held.details).not.toBeNull();
  });

  it('corrected in Team: the next visit saves it and says taken', async () => {
    const s = setup(wrong);
    const p = await s.owner();
    await s.visit(p.id);
    s.held.details = { ...s.held.details!, email: 'hi@olive.example', version: 'v2' };
    await s.visit(p.id);
    expect((await s.store.issuing.getHeldContacts(s.id)).email).toBe('hi@olive.example');
    expect(s.held.details).toBeNull();
    expect(await s.pending()).toBe(false);
  });

  it('a newer value MTB3A refuses keeps the saved one and is not deleted from Team, however many visits', async () => {
    const s = setup({ ...FULL, phone: 'x'.repeat(41) });
    const p = await s.owner();
    await s.visit(p.id);
    s.held.details = { ...s.held.details!, phone: '04-7654321', email: 'broken', version: 'v2' };
    await s.visit(p.id);
    await s.visit(p.id);
    expect((await s.store.issuing.getHeldContacts(s.id)).email).toBe('hi@olive.example');
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    expect(await s.pending()).toBe(true);
  });

  it('filled in MTB3A: the next visit says taken, and leaves what was emptied here alone', async () => {
    const s = setup(wrong);
    const p = await s.owner();
    await s.visit(p.id);
    await s.store.issuing.holdContacts(s.id, { email: 'typed@olive.example', website: null }, s.now());
    await s.visit(p.id);
    expect(await s.store.issuing.getHeldContacts(s.id)).toMatchObject({ email: 'typed@olive.example', website: null });
    expect(s.held.details).toBeNull();
    expect(await s.pending()).toBe(false);
  });
});

describe('a newer value that can’t be written stays in Team', () => {
  it('a legal name printed by now', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.takeBusinessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    // Saving the invoicing details writes their name into Business details too.
    await s.store.issuing.putIssuer(s.id, { ...ISSUER, legalName: 'Olive Press Ltd' }, null, s.now());
    s.held.details = { ...FULL, version: 'v2', legalName: 'Renamed Ltd' };
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd' });
    expect(s.held.details).not.toBeNull();
    await s.edit({ legalName: 'Renamed Ltd' });
    await s.visit(p.id);
    expect(s.held.details).toBeNull();
  });

  it('a corrected postal code is not written beside another address', async () => {
    const s = setup({ ...FULL, address: { ...FULL.address!, postalCode: 'x'.repeat(41) } });
    const p = await s.owner();
    await s.visit(p.id);
    const o = (await s.store.organizations.getById(s.id))!;
    await s.store.issuing.reconcileIdentity(s.id, { identity: null, address: { addressLine1: 'Other 2', city: o.city, postalCode: null, addressCountry: o.addressCountry ?? null }, copy: {} }, s.now());
    s.held.details = { ...FULL, version: 'v2' };
    await s.visit(p.id);
    expect(await s.store.organizations.getById(s.id)).toMatchObject({ addressLine1: 'Other 2', postalCode: null });
  });
});

/** The rows of the MUT-2898 table that the rules answer and no test above covers; the open rows wait for a decision. */
describe('who changed what', () => {
  const notSaid = async (details: TeamBusinessDetails) => {
    const s = setup(details);
    const p = await s.owner();
    s.client.takeBusinessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    return { s, p };
  };

  it('a field emptied here before the details came stays empty', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    await s.store.taxIdentities.put(s.id, { legalName: null, tradeName: null, businessType: null, incomeTaxTrack: null, activity: 'GENERAL' as never, companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: { legalName: { at: s.now().toISOString(), by: 'OWNER' } }, answered: null }, null, s.now());
    await s.visit(p.id);
    expect((await s.identity())?.legalName).toBeNull();
  });

  it('a newer value in Team waits when something else was changed here', async () => {
    const { s, p } = await notSaid(FULL);
    await s.edit({ tradeName: 'Changed here' });
    s.held.details = { ...FULL, version: 'v2', phone: '04-7654321' };
    await s.visit(p.id);
    expect((await s.store.issuing.getHeldContacts(s.id)).phone).toBe('04-1234567');
    expect(s.held.details).not.toBeNull();
  });

  it('a contact printed by now: Team’s newer one stays in Team', async () => {
    const { s, p } = await notSaid(FULL);
    await s.store.issuing.putIssuer(s.id, { ...ISSUER, phone: '04-1234567' }, null, s.now());
    s.held.details = { ...FULL, version: 'v2', phone: '04-7654321' };
    await s.visit(p.id);
    expect(await s.store.issuing.getIssuer(s.id)).toMatchObject({ phone: '04-1234567' });
    expect(s.held.details).not.toBeNull();
  });

  it('cleared in Team, untouched here: cleared here too', async () => {
    const { s, p } = await notSaid(FULL);
    s.held.details = { ...FULL, version: 'v2', website: null };
    await s.visit(p.id);
    expect((await s.store.issuing.getHeldContacts(s.id)).website).toBeNull();
    expect(s.held.details).toBeNull();
  });

  it.todo('OPEN: both sides hold their own value: which stays, and is Team’s deleted');
  it.todo('OPEN: cleared in Team where MTB3A can’t clear it (printed, address, changed elsewhere)');
  it.todo('OPEN: Team’s new letterhead value is refused while the previous one is only held');
});

describe('a failure on the way loses nothing', () => {
  it('no answer from Team: the record is made, and a later visit brings the details', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    expect(await s.store.organizations.getById(s.id)).not.toBeNull();
    expect(await s.identity()).toBeNull();
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd' });
    expect(await s.pending()).toBe(false);
  });

  it('saved but not said: the next visit only says so, and leaves what was changed or emptied in MTB3A since', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.takeBusinessDetails.mockRejectedValueOnce(new TeamClientError(503, 'UNAVAILABLE'));
    await s.visit(p.id);
    await s.edit({ legalName: 'New name', tradeName: null, withholdingFileNumber: null });
    await s.store.issuing.holdContacts(s.id, { website: null }, s.now());
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'New name', tradeName: null, withholdingFileNumber: null });
    expect((await s.store.issuing.getHeldContacts(s.id)).website).toBeNull();
    expect(s.held.details).toBeNull();
    expect(await s.pending()).toBe(false);
  });

  it('stopped halfway: the next visit does the rest', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    vi.spyOn(s.store.issuing, 'holdContacts').mockRejectedValueOnce(new Error('db'));
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd' });
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    await s.visit(p.id);
    expect((await s.store.issuing.getHeldContacts(s.id)).phone).toBe('04-1234567');
    expect(s.held.details).toBeNull();
  });

  it('changed in Team in between: read again, and the newer values are the ones kept', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.takeBusinessDetails.mockImplementationOnce(async () => { s.held.details = { ...FULL, version: 'v2', legalName: 'Renamed Ltd', phone: null }; return false; });
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Renamed Ltd' });
    expect((await s.store.issuing.getHeldContacts(s.id)).phone).toBeNull();
    expect(s.client.takeBusinessDetails).toHaveBeenLastCalledWith(s.id, { version: 'v2' });
    expect(await s.pending()).toBe(false);
  });

  it('changed in Team after somebody edited MTB3A: MTB3A’s values stay', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.takeBusinessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    await s.edit({ legalName: 'The accountant’s' });
    s.held.details = { ...FULL, version: 'v2', legalName: 'Renamed Ltd', vatFileNumber: COMPANY };
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'The accountant’s', vatFileNumber: COMPANY });
    expect(s.held.details).toBeNull();
  });

  it('a time over its budget starts no further write, and the next visit goes on', async () => {
    const s = setup(FULL, {}, 30);
    const p = await s.owner();
    let answer: (d: TeamBusinessDetails) => void = () => {};
    s.client.businessDetails.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
    await s.visit(p.id);
    answer(FULL);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(await s.identity()).toBeNull();
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd' });
  });

  it('two visits at once carry once', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    s.advance(11);
    await Promise.all([s.add(p.id, 'a'), s.add(p.id, 'b')]);
    expect(s.client.takeBusinessDetails).toHaveBeenCalledTimes(1);
  });
});

describe('what MTB3A holds already stays', () => {
  it('values typed by the accountant before the details came', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    await s.store.taxIdentities.put(s.id, { legalName: 'Typed here', tradeName: null, businessType: 'EXEMPT', incomeTaxTrack: null, activity: 'GENERAL' as never, companyNumber: null, withholdingFileNumber: null, vatFileNumber: null, fieldChanges: {}, answered: null }, null, s.now());
    await s.store.issuing.holdContacts(s.id, { phone: '050-1' }, s.now());
    await s.visit(p.id);
    // An exempt dealer has no company number: refused, so left empty.
    expect(await s.identity()).toMatchObject({ legalName: 'Typed here', businessType: 'EXEMPT', tradeName: 'Olive', companyNumber: null, withholdingFileNumber: WITHHOLDING });
    expect(await s.store.issuing.getHeldContacts(s.id)).toMatchObject({ phone: '050-1', email: 'hi@olive.example' });
  });

  it('with invoicing set up, nothing that prints on documents is changed; blank contacts are filled', async () => {
    const s = setup({ ...FULL, businessType: 'LICENSED', companyNumber: null, vatFileNumber: '123456782' });
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    await s.store.issuing.putIssuer(s.id, { ...ISSUER, dealerType: 'LICENSED', phone: '03-1' }, null, s.now());
    await s.visit(p.id);
    expect(await s.store.issuing.getIssuer(s.id)).toMatchObject({ legalName: 'Typed in invoicing', vatId: COMPANY, dealerType: 'LICENSED', phone: '03-1', email: 'hi@olive.example' });
    expect((await s.identity())?.vatFileNumber ?? null).toBeNull();
    // It would change what documents print: refused, so Team keeps it.
    expect(await s.pending()).toBe(true);
  });
});

describe('the country of the address (BAR-382)', () => {
  const at = (country: string | null) => ({ ...FULL, address: { line1: 'Main 1', city: 'Haifa', postalCode: null, country } });

  it('is carried as the owner gave it, confirmed', async () => {
    const s = setup(at('IL'));
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.store.billingDetails.get(s.id)).toMatchObject({ country: 'IL', addressLine1: 'Main 1' });
    expect((await s.store.issuing.rulesFactsOf([s.id])).get(s.id)).toMatchObject({ country: 'IL', confirmed: true });
    expect(await s.store.organizations.getById(s.id)).toMatchObject({ addressCountry: 'IL' });
    // BAR-382: Team keeps its copy until MTB3A answers with the country (MUT-2902, MUT-2903).
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    expect(await s.pending()).toBe(true);
  });

  it('one MTB3A can’t issue in yet is not lost: Team keeps it', async () => {
    const s = setup(at('PS'));
    const p = await s.owner();
    await s.visit(p.id);
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    expect(s.held.details).not.toBeNull();
  });

  it('not chosen stays unknown, and one MTB3A can’t use is not made a rule', async () => {
    for (const country of [null, 'ZZ']) {
      const s = setup(at(country));
      const p = await s.owner();
      await s.visit(p.id);
      expect(await s.store.billingDetails.get(s.id)).toBeNull();
      expect((await s.store.issuing.rulesFactsOf([s.id])).get(s.id)).toMatchObject({ country: null, confirmed: false });
      expect(await s.pending()).toBe(country !== null);
    }
  });
});

describe('colour, links, letterhead, signature and stamp (BAR-389, BAR-390)', () => {
  const [signature, stamp] = [png(1), png(2)];
  const refs = { signature: { sha256: sha(signature), contentType: 'image/png' }, stamp: { sha256: sha(stamp), contentType: 'image/png' } };
  const all: TeamBusinessDetails = { ...FULL, brand: BRAND, images: refs };

  it('all go over, the letterhead held until the invoicing details are saved, and "taken" names them', async () => {
    const s = setup(all, { signature, stamp });
    const p = await s.owner();
    await s.visit(p.id);
    expect(await s.store.businessBrand.get(s.id)).toMatchObject({ brandColor: '#1f6feb', socialLinks: { linkedin: 'https://linkedin.com/company/olive', x: null } });
    const setupRow = await s.store.issuing.getSetup(s.id);
    expect((await s.store.issuing.getSignImage(s.id, 'signature', setupRow!.signatureId!))?.sha256).toBe(refs.signature.sha256);
    expect((await s.store.issuing.getSignImage(s.id, 'stamp', setupRow!.stampId!))?.sha256).toBe(refs.stamp.sha256);
    expect(await s.store.issuing.getHeldLetterhead(s.id)).toEqual({ documentStyle: 'MODERN', signerName: 'Nour Haddad' });
    expect(s.client.takeBusinessDetails).toHaveBeenCalledExactlyOnceWith(s.id, { version: 'v1', brand: true, images: { signature: refs.signature.sha256, stamp: refs.stamp.sha256 } });
    await s.store.issuing.putIssuer(s.id, ISSUER, null, s.now());
    expect(await s.store.issuing.getIssuer(s.id)).toMatchObject({ documentStyle: 'MODERN', signerName: 'Nour Haddad' });
  });

  it('a Team service from before them is never sent a field it doesn’t know', async () => {
    const s = setup({ ...FULL, brand: BRAND });
    const p = await s.owner();
    await s.visit(p.id);
    expect(s.client.takeBusinessDetails).toHaveBeenCalledExactlyOnceWith(s.id, { version: 'v1', brand: true });
  });

  it('Team starts keeping them between the save and "taken": they are saved before they are named', async () => {
    const s = setup(FULL, { signature, stamp });
    const p = await s.owner();
    s.client.takeBusinessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    s.held.details = all;
    await s.visit(p.id);
    expect(await s.store.businessBrand.get(s.id)).toMatchObject({ brandColor: '#1f6feb' });
    expect(await s.store.issuing.getSetup(s.id)).toMatchObject({ signatureId: expect.any(String), stampId: expect.any(String) });
    expect(await s.pending()).toBe(false);
  });

  it('its own signature stays, and Team’s file is not read', async () => {
    const s = setup(all, { signature, stamp });
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new Error('down'));
    await s.visit(p.id);
    const own = await s.store.issuing.addSignImage(s.id, 'signature', { contentType: 'image/png', bytes: png(9), sha256: sha(png(9)) }, s.now());
    await s.visit(p.id);
    expect(await s.store.issuing.getSetup(s.id)).toMatchObject({ signatureId: own.id });
    expect(s.client.businessDetailsImage.mock.calls.map((c) => c[1])).toEqual(['stamp']);
    expect(s.held.details).toBeNull();
  });

  it('a file that was just replaced is read again; one that isn’t a picture is not said to be taken', async () => {
    const replaced = setup(all, { signature: png(7), stamp });
    const p = await replaced.owner();
    await replaced.visit(p.id);
    expect(replaced.held.details).not.toBeNull();
    expect((await replaced.store.issuing.getSetup(replaced.id))?.signatureId ?? null).toBeNull();
    replaced.held.files.signature = signature;
    await replaced.visit(p.id);
    expect(replaced.held.details).toBeNull();

    const broken = new Uint8Array([1, 2, 3]);
    const s = setup({ ...all, images: { ...refs, signature: { sha256: sha(broken), contentType: 'image/png' } } }, { signature: broken, stamp });
    const q = await s.owner();
    await s.visit(q.id);
    await s.visit(q.id);
    expect(s.client.takeBusinessDetails).not.toHaveBeenCalled();
    expect(s.held.details).not.toBeNull();
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd' });
    expect(s.client.businessDetailsImage.mock.calls.filter((c) => c[1] === 'signature')).toHaveLength(1);
  });
});

describe('an app’s sign-up with organizationId', () => {
  it('starts the record with the details; what the app sent comes first', async () => {
    const s = setup(FULL);
    await s.owner();
    const res = await s.signUp();
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await read(res)).toMatchObject({ profileId: s.id, created: true });
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd', companyNumber: COMPANY });
    expect(await s.pending()).toBe(false);
  });

  it('is never stopped by a Team service that fails; the owner’s visit finishes it', async () => {
    const s = setup(FULL);
    const p = await s.owner();
    s.client.businessDetails.mockRejectedValueOnce(new TeamClientError(503, 'SEALING_UNAVAILABLE'));
    expect((await s.signUp()).status).toBe(201);
    expect(await s.identity()).toBeNull();
    await s.visit(p.id);
    expect(await s.identity()).toMatchObject({ legalName: 'Olive Press Ltd' });
  });
});

it('no log, audit row or partner event holds a detail', async () => {
  const s = setup({ ...FULL, brand: BRAND });
  const p = await s.owner();
  vi.spyOn(s.store.issuing, 'holdContacts').mockRejectedValueOnce(new Error(`bad value ${FULL.phone}`));
  await s.visit(p.id);
  await s.visit(p.id);
  const audit = await s.store.audit.listByOrganization(s.id, 100);
  expect(audit.map((a) => a.action)).toContain('organization.details_from_team');
  const written = JSON.stringify([s.warned, s.lines, audit.filter((a) => a.action !== 'organization.created')]);
  for (const value of [COMPANY, WITHHOLDING, 'Olive Press Ltd', 'Main 1', '04-1234567', 'hi@olive.example', 'Nour Haddad', '#1f6feb']) expect(written).not.toContain(value);
});
