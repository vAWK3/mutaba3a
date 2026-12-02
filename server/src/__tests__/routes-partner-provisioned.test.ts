import { describe, expect, it } from 'vitest';
import type { PartnerProgramConfig } from '../partners/program.js';
import { accountantHarness, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-580 (AC7, Basel D-1 = A, 2026-12-02): a customer a partner creates himself (MUT-762 provisioning) is his referral,
 * source PROVISIONED, written in the same transaction as the account. Never for an accountant who isn't a partner, and
 * never with PARTNER_ATTRIBUTE_PROVISIONED off.
 */
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };

function harness(partnerProgram: PartnerProgramConfig = ON) {
  return accountantHarness({ accountantProvisioning: true, partnerProgram });
}

async function approved(h: AccountantHarness, partner: boolean): Promise<Person> {
  const accountant = await person(h, { sharing: false });
  await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
  if (partner) await h.store.features.grant({ userId: accountant.userId, feature: 'partner_program', grantedBy: 'test', at: h.now(), audit: [] });
  return accountant;
}

async function createCustomer(h: AccountantHarness, accountant: Person, email: string) {
  const res = await h.app.request('/v1/accountant/customers', json({ email, displayName: 'Samer Haddad', profileName: 'Café Nour', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', locale: 'ar' }, { ...accountant.auth, ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).customer.userId as string;
}

let seq = 0;
const customerEmail = () => `owner${++seq}@cafe-nour.ps`;

describe('MUT-580 provisioned customers (D-1 = A)', () => {
  it('a partner’s new customer is his referral, PROVISIONED, SIGNED_UP', async () => {
    const h = harness();
    const accountant = await approved(h, true);
    const customerId = await createCustomer(h, accountant, customerEmail());
    expect(await h.store.partners.referralOf(customerId)).toMatchObject({ partnerUserId: accountant.userId, source: 'PROVISIONED', status: 'SIGNED_UP', partnerLinkId: null });
  });

  it('nothing for an approved accountant who is not a partner', async () => {
    const h = harness();
    const accountant = await approved(h, false);
    const customerId = await createCustomer(h, accountant, customerEmail());
    expect(await h.store.partners.referralOf(customerId)).toBeNull();
  });

  it('nothing with PARTNER_ATTRIBUTE_PROVISIONED off (Basel’s "link only")', async () => {
    const h = harness({ ...ON, attributeProvisioned: false });
    const accountant = await approved(h, true);
    const customerId = await createCustomer(h, accountant, customerEmail());
    expect(await h.store.partners.referralOf(customerId)).toBeNull();
  });
});
