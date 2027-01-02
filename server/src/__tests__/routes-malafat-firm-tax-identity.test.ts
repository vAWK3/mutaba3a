import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { FIRM_ISSUER, setUpFromMalafat } from './helpers/malafat-issuing.js';
import { json, person, read, type Person } from './helpers/oauth-agent.js';
import { giveAccess, type HoursHarness } from './helpers/payroll-hours.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-2647: on a firm Malafat manages, the legal name, dealer type and printed number on documents are what the firm
 * set up. PUT /v1/issuer refuses a session that changes them; the tax details routes copy onto them too. Only the
 * firm's creator (MUT-2611; on a firm nobody created, its named owner, ADR-792) changes them there.
 */

const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);

async function managedFirm(oneBusinessIdentity: boolean) {
  const h = await delegatedHarness({ app: { malafatFirmIssuing: true, invoicingForAll: true, oneBusinessIdentity, clientIdentity: { vault: VAULT } } });
  const firm = await malafatFirm(h);
  const creator = await lawyer(h, firm, 'PARTNER');
  const other = await lawyer(h, firm, 'PARTNER');
  await setUpFromMalafat(h, firm, creator);
  const session = (p: Person) => ({ ...p.cookie, 'x-mutaba3a-profile': firm.organizationId });
  const path = `/v1/profiles/${firm.organizationId}/tax-identity`;
  const save = async (who: Person, body: Record<string, unknown>) => {
    const { version } = await read(await h.app.request(path, { headers: session(who) }));
    return h.app.request(path, json(body, version ? { ...who.cookie, 'if-match': String(version) } : who.cookie, 'PUT'));
  };
  const printed = async () => {
    const { legalName, dealerType, vatId } = (await h.store.issuing.getIssuer(firm.organizationId))!;
    return { legalName, dealerType, vatId };
  };
  return { h, firm, creator, other, session, save, printed };
}

describe.each([true, false])('tax details on a Malafat firm (one business identity: %s)', (oneBusinessIdentity) => {
  it.each([
    { legalName: 'Another Name' },
    { businessType: 'LICENSED' },
    { companyNumber: '777777715' },
    { vatFileNumber: '777777715' },
  ])('a partner who did not create it cannot change %o: 409 MANAGED_IN_MALAFAT, nothing written', async (body) => {
    const f = await managedFirm(oneBusinessIdentity);
    const before = await f.printed();
    const identity = await f.h.store.taxIdentities.get(f.firm.organizationId);
    const res = await f.save(f.other, body);
    expect(res.status, await res.clone().text()).toBe(409);
    expect(await read(res)).toMatchObject({ error: { details: { reason: 'MANAGED_IN_MALAFAT', field: Object.keys(body)[0] } } });
    expect(await f.printed()).toEqual(before);
    expect(await f.h.store.taxIdentities.get(f.firm.organizationId)).toEqual(identity);
  });

  it('that partner still saves a field that is not printed', async () => {
    const f = await managedFirm(oneBusinessIdentity);
    const before = await f.printed();
    const res = await f.save(f.other, { activity: 'LIBERAL_PROFESSION' });
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await f.printed()).toEqual(before);
  });

  it('the creator changes the name, and documents print it', async () => {
    const f = await managedFirm(oneBusinessIdentity);
    const res = await f.save(f.creator, { legalName: 'Sader & Partners' });
    expect(res.status, await res.clone().text()).toBe(200);
    expect((await f.printed()).legalName).toBe('Sader & Partners');
  });

  it('MUT-2913: the answer names what only the creator may change', async () => {
    const f = await managedFirm(oneBusinessIdentity);
    const answer = async (who: Person) => read(await f.h.app.request(`/v1/profiles/${f.firm.organizationId}/tax-identity`, { headers: f.session(who) }));
    expect((await answer(f.other)).setInMalafat).toEqual(['legalName', 'businessType', 'companyNumber', 'idNumber', 'vatFileNumber']);
    expect((await answer(f.creator)).setInMalafat).toBeUndefined();
  });

  it('the firm’s accountant still changes the name (Basel, 26 December 2026)', async () => {
    const f = await managedFirm(oneBusinessIdentity);
    const accountant = await giveAccess(f.h as unknown as HoursHarness, f.creator, f.firm.organizationId, await person(f.h, { displayName: 'Hadi Accountant' }));
    const path = `/v1/clients/${f.firm.organizationId}/tax-identity`;
    const { version } = await read(await f.h.app.request(path, { headers: accountant.cookie }));
    const res = await f.h.app.request(path, json({ legalName: 'Sader & Partners' }, version ? { ...accountant.cookie, 'if-match': String(version) } : accountant.cookie, 'PUT'));
    expect(res.status, await res.clone().text()).toBe(200);
  });

  it('a branding save by the other partner leaves the printed name, type and number as they were', async () => {
    const f = await managedFirm(oneBusinessIdentity);
    const before = await f.printed();
    const { version } = await read(await f.h.app.request('/v1/issuer', { headers: f.session(f.other) }));
    const res = await f.h.app.request('/v1/issuer', json({ ...FIRM_ISSUER, phone: '049999999' }, { ...f.session(f.other), 'if-match': String(version) }, 'PUT'));
    expect(res.status, await res.clone().text()).toBe(200);
    expect(await f.printed()).toEqual(before);
  });
});
