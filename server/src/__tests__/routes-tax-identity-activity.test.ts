import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { BUSINESS_TYPES, dealerTypeOf, PROFILE_ACTIVITIES } from '../tax-identity/business-type.js';
import { rulesFor } from '../issuing/rules.js';
import { accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-1416 (epic MUT-1401, ADR-490): a business profile's line of business. Services until changed; one more registration
 * field (owner or accountant, recorded in fieldChanges, absent keeps, never cleared); never asked at setup; it moves no
 * document set (the business type still does).
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
type H = AccountantHarness;
const harness = (on = true) => accountantHarness(on ? { clientIdentity: { vault: VAULT } } : {});
const ownerPath = (profileId: string) => `/v1/profiles/${profileId}/tax-identity`;
const clientPath = (profileId: string) => `/v1/clients/${profileId}/tax-identity`;
const put = (h: H, p: Person, path: string, body: unknown, version?: number) =>
  h.app.request(
    path,
    json(
      body,
      {
        ...p.auth,
        ...(version === undefined ? {} : { 'if-match': String(version) }),
      },
      'PUT',
    ),
  );
const get = async (h: H, p: Person, path: string) => read(await h.app.request(path, { headers: p.auth }));

async function setup(h: H) {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { owner, profileId };
}

describe('the line of business', () => {
  it('reads as Services before anything is saved and after a write that does not name it', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    expect(await get(h, owner, ownerPath(profileId))).toMatchObject({
      activity: 'SERVICES',
      version: 0,
      fieldChanges: {},
    });
    const created = await read(await put(h, owner, ownerPath(profileId), { businessType: 'LICENSED' }));
    expect(created).toMatchObject({ activity: 'SERVICES', version: 1 });
    expect(created.fieldChanges.activity).toBeUndefined();
  });

  it('the owner changes it (recorded as OWNER), absent keeps it, a bad value is refused, and it cannot be cleared', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await put(h, owner, ownerPath(profileId), { businessType: 'LICENSED' });
    const changed = await read(await put(h, owner, ownerPath(profileId), { activity: 'LIBERAL_PROFESSION' }, 1));
    expect(changed).toMatchObject({
      activity: 'LIBERAL_PROFESSION',
      version: 2,
      fieldChanges: { activity: { by: 'OWNER' } },
    });
    const kept = await read(await put(h, owner, ownerPath(profileId), { tradeName: 'Studio' }, 2));
    expect(kept).toMatchObject({ activity: 'LIBERAL_PROFESSION', version: 3 });
    expect((await put(h, owner, ownerPath(profileId), { activity: 'RETAIL' }, 3)).status).toBe(422);
    expect((await put(h, owner, ownerPath(profileId), { activity: null }, 3)).status).toBe(422);
    const same = await read(await put(h, owner, ownerPath(profileId), { activity: 'LIBERAL_PROFESSION' }, 3));
    expect(same.fieldChanges.activity.at).toBe(changed.fieldChanges.activity.at);
  });

  it('the accountant changes it (recorded as ACCOUNTANT) and the owner sees it marked until Business details is opened', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await put(h, owner, ownerPath(profileId), { businessType: 'EXEMPT' });
    const accountant = await person(h, { displayName: 'Hadi Khatib' });
    await shared(h, owner, profileId, accountant);
    h.setNow(new Date(h.now().getTime() + 60_000));
    const edited = await read(await put(h, accountant, clientPath(profileId), { activity: 'LIBERAL_PROFESSION' }, 1));
    expect(edited).toMatchObject({
      activity: 'LIBERAL_PROFESSION',
      fieldChanges: { activity: { by: 'ACCOUNTANT' } },
    });
    expect(await get(h, owner, ownerPath(profileId))).toMatchObject({
      activity: 'LIBERAL_PROFESSION',
      changedByAccountant: ['activity'],
    });
  });

  it('is not asked at setup: a business profile created with its type starts as Services with no activity change recorded', async () => {
    const h = harness();
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const res = await h.app.request('/v1/profiles', json({ name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', taxIdentity: { businessType: 'COMPANY' } }, { ...owner.auth, ...idem() }));
    expect(res.status).toBe(201);
    const profileId = (await read(res)).id as string;
    const identity = await get(h, owner, ownerPath(profileId));
    expect(identity).toMatchObject({
      businessType: 'COMPANY',
      activity: 'SERVICES',
    });
    expect(identity.fieldChanges.activity).toBeUndefined();
  });

  it('is 404 with the flag off', async () => {
    const h = harness(false);
    const { owner, profileId } = await setup(h);
    expect(
      (
        await put(h, owner, ownerPath(profileId), {
          activity: 'LIBERAL_PROFESSION',
        })
      ).status,
    ).toBe(404);
  });
});

describe('the document set stays with the business type', () => {
  const ALL = ['CREDIT_NOTE', 'PAYMENT_REQUEST', 'RECEIPT', 'TAX_INVOICE', 'TAX_INVOICE_RECEIPT'];
  const ISSUES = {
    LICENSED: ALL,
    COMPANY: ALL,
    EXEMPT: ['PAYMENT_REQUEST', 'RECEIPT'],
  } as const;

  it('pins what each business type issues: read from the business type alone, never from the line of business', () => {
    const dealers = rulesFor('IL', ['IL']).rules!.dealerTypes;
    for (const type of BUSINESS_TYPES) {
      const dealer = dealerTypeOf(type);
      const issues = [...dealers.find((d) => d.value === dealer)!.issues].sort();
      expect(issues).toEqual([...(ISSUES[dealer as keyof typeof ISSUES] ?? issues)]);
    }
    expect(PROFILE_ACTIVITIES).toEqual(['SERVICES', 'LIBERAL_PROFESSION']);
  });

  it('changing it leaves the issuer details (dealer type, version) untouched', async () => {
    const h = harness();
    const { owner, profileId } = await setup(h);
    await put(h, owner, ownerPath(profileId), {
      legalName: 'Samer Haddad',
      businessType: 'EXEMPT',
    });
    const issuerBefore = await h.app.request('/v1/issuer', {
      headers: owner.on(profileId),
    });
    await put(h, owner, ownerPath(profileId), { activity: 'LIBERAL_PROFESSION' }, 1);
    const issuerAfter = await h.app.request('/v1/issuer', {
      headers: owner.on(profileId),
    });
    expect(issuerAfter.status).toBe(issuerBefore.status);
    if (issuerBefore.status === 200) expect(await read(issuerAfter)).toEqual(await read(issuerBefore));
  });
});
