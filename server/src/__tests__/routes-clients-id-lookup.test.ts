import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * MUT-1408 (epic MUT-1400): GET /v1/clients?idNumber= finds the readable client whose profile holds a full ID number, on the
 * keyed digest. Only the accountant's own readable books; nothing else about the number comes back; a bad number or no
 * holder is an empty list; 30 a minute; 404 while CLIENT_IDENTITY is off.
 */
const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const harness = (on = true) => accountantHarness(on ? { clientIdentity: { vault: VAULT } } : {});
const ID = '123456782';
const ID_EIGHT = '23456783';

const lookup = (h: AccountantHarness, p: Person, query: string) => h.app.request(`/v1/clients${query}`, { headers: p.auth });

async function clientWithId(h: AccountantHarness, accountant: Person, idNumber: string, name = 'Safa Garage') {
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, name);
  const put = await h.app.request(`/v1/profiles/${profileId}/tax-identity`, json({ businessType: 'LICENSED', incomeTaxTrack: 'REGULAR', idNumber }, owner.auth, 'PUT'));
  expect(put.status).toBe(200);
  await shared(h, owner, profileId, accountant);
  return { owner, profileId };
}

describe('GET /v1/clients?idNumber=', () => {
  it('returns the readable client holding the number, and only it', async () => {
    const h = harness();
    const accountant = await person(h);
    const safa = await clientWithId(h, accountant, ID);
    await clientWithId(h, accountant, '010000008', 'Other Garage');
    const body = await read(await lookup(h, accountant, `?idNumber=${ID}`));
    expect(body.items.map((r: { profileId: string }) => r.profileId)).toEqual([safa.profileId]);
    expect(JSON.stringify(body)).not.toContain(ID);
  });

  it('pads an 8-digit number the way the server stores it', async () => {
    const h = harness();
    const accountant = await person(h);
    const safa = await clientWithId(h, accountant, `0${ID_EIGHT}`);
    const body = await read(await lookup(h, accountant, `?idNumber=${ID_EIGHT}`));
    expect(body.items.map((r: { profileId: string }) => r.profileId)).toEqual([safa.profileId]);
  });

  it('finds nothing for a number nobody holds, one that fails the check digit, or a client another accountant reads', async () => {
    const h = harness();
    const accountant = await person(h);
    const stranger = await person(h);
    await clientWithId(h, accountant, ID);
    expect((await read(await lookup(h, accountant, '?idNumber=111111111'))).items).toEqual([]);
    expect((await read(await lookup(h, accountant, '?idNumber=123456789'))).items).toEqual([]);
    expect((await read(await lookup(h, stranger, `?idNumber=${ID}`))).items).toEqual([]);
  });

  it('refuses anything but 8 or 9 digits', async () => {
    const h = harness();
    const accountant = await person(h);
    for (const bad of ['12', '1234567890', 'abcdefghi', '']) expect([400, 422]).toContain((await lookup(h, accountant, `?idNumber=${bad}`)).status);
  });

  it('is 30 a minute per person, then 429 with Retry-After', async () => {
    const h = harness();
    const accountant = await person(h);
    for (let i = 0; i < 30; i += 1) expect((await lookup(h, accountant, '?idNumber=111111111')).status).toBe(200);
    const refused = await lookup(h, accountant, '?idNumber=111111111');
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).not.toBeNull();
  });

  it('the plain list is unchanged and not limited; with the flag off the lookup answers 404', async () => {
    const on = harness();
    const accountant = await person(on);
    await clientWithId(on, accountant, ID);
    expect((await read(await lookup(on, accountant, ''))).items).toHaveLength(1);
    const off = harness(false);
    const other = await person(off);
    expect((await lookup(off, other, '?idNumber=123456782')).status).toBe(404);
    expect((await lookup(off, other, '')).status).toBe(200);
  });
});
