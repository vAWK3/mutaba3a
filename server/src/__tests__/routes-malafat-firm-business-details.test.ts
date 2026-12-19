import { describe, expect, it } from 'vitest';
import { profileIdVault } from '../pii/sealed-id.js';
import { delegatedHarness, lawyer, malafatFirm } from './helpers/delegated.js';
import { json, read } from './helpers/oauth-agent.js';
import { PEPPER } from './helpers/payroll.js';

/**
 * A firm Malafat syncs keeps its name, type and members in Malafat (MUT-594 D2), but its Business details are the
 * business profile's, edited in MTB3A (ADR-542, ADR-557): a Partner's session saves the address with
 * PATCH /v1/profiles/{id}. Basel, 2026-12-19: the save came back 403 MANAGED_IN_MALAFAT on Sader Law Firm.
 */

const VAULT = profileIdVault('profile-pii-test-key-with-at-least-32-characters', PEPPER);
const ADDRESS = { line1: '12 Salah ad-Din St', city: 'Jerusalem', country: 'IL' };

async function firmWithPartner() {
  const h = await delegatedHarness({ app: { oneBusinessIdentity: true, clientIdentity: { vault: VAULT } } });
  const firm = await malafatFirm(h);
  const partner = await lawyer(h, firm, 'PARTNER');
  const associate = await lawyer(h, firm, 'ASSOCIATE');
  const version = async () => (await h.store.organizations.getById(firm.organizationId))!.version;
  const patch = async (who: typeof partner, body: Record<string, unknown>) =>
    h.app.request(`/v1/profiles/${firm.organizationId}`, json(body, { ...who.cookie, 'if-match': String(await version()) }, 'PATCH'));
  return { h, firm, partner, associate, patch };
}

describe('a Malafat firm’s Business details are saved in MTB3A', () => {
  it('a Partner saves the address with PATCH /v1/profiles/{id}', async () => {
    const { h, firm, partner, patch } = await firmWithPartner();
    const res = await patch(partner, { address: ADDRESS });
    expect(res.status, await res.clone().text()).toBe(200);
    const org = (await h.store.organizations.getById(firm.organizationId))!;
    expect(org).toMatchObject({ addressLine1: ADDRESS.line1, city: ADDRESS.city });
  });

  it('the save does not make the Partner the firm’s creator-owner: Malafat still names the owners', async () => {
    const { h, firm, partner, patch } = await firmWithPartner();
    const res = await patch(partner, { address: ADDRESS });
    expect(res.status, await res.clone().text()).toBe(200);
    const org = (await h.store.organizations.getById(firm.organizationId))!;
    expect(org.ownerUserId).toBeNull();
    expect(org.memberSyncAt).not.toBeNull();
  });

  it('the name and the type stay Malafat’s, even when sent with the address', async () => {
    const { partner, patch } = await firmWithPartner();
    for (const body of [{ name: 'Renamed', address: ADDRESS }, { type: 'PERSONAL', address: ADDRESS }, { name: 'Renamed' }]) {
      const res = await patch(partner, body);
      expect(res.status, JSON.stringify(body)).toBe(403);
      expect((await read(res)).error.details, JSON.stringify(body)).toMatchObject({ reason: 'MANAGED_IN_MALAFAT' });
    }
  });

  it('an associate cannot save it: 403 NOT_OWNER', async () => {
    const { associate, patch } = await firmWithPartner();
    const res = await patch(associate, { address: ADDRESS });
    expect(res.status).toBe(403);
    expect((await read(res)).error.details).toMatchObject({ reason: 'NOT_OWNER' });
  });
});
