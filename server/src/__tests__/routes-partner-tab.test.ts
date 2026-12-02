import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { CURRENT_PARTNER_TERMS } from '../partners/terms.js';
import { PARTNER_PROGRAM_OFF, type PartnerProgramConfig } from '../partners/program.js';
import type { ReferralDraft, ReferralSource } from '../repositories/ports.js';
import { accountantHarness, businessOf, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { makePartnerTermsFinal } from './helpers/partner-terms.js';

/**
 * MUT-583 (epic MUT-579): the Partner tab's API. GET /v1/partner gains the five counts (no amounts), the named clients
 * and "others"; a referee is named ONLY while they share a book with this partner through an ACTIVE accountant grant
 * (the privacy line); VOID is in no count; a purged referee leaves the counts; the terms gate hides everything. And
 * GET /v1/clients gains `viaPartnerLink`, for PARTNER_LINK referrals only, while he is an active partner.
 */
const ON: PartnerProgramConfig = { on: true, attributeProvisioned: true, attributePilot: true };
const DAY = 86_400_000;

function partnerHarness(config: PartnerProgramConfig = ON) {
  return accountantHarness({ partnerProgram: config });
}

const partnerView = async (h: AccountantHarness, p: Person) => {
  const res = await h.app.request('/v1/partner', { headers: p.auth });
  expect(res.status).toBe(200);
  return read(res);
};

async function partnerOf(h: AccountantHarness, accept = true): Promise<Person> {
  const p = await person(h, { displayName: 'Hadi Accountant' });
  await h.store.features.grant({ userId: p.userId, feature: 'partner_program', grantedBy: 'test', at: h.now(), audit: [] });
  await makePartnerTermsFinal(h.store);
  if (accept) expect((await h.app.request('/v1/partner/terms', json({ termsVersion: CURRENT_PARTNER_TERMS.version, locale: 'ar' }, p.auth))).status).toBe(200);
  return p;
}

let h0 = () => new Date();
const draft = (partner: Person, over: Partial<ReferralDraft> = {}): ReferralDraft => ({
  partnerUserId: partner.userId,
  partnerKey: `key-${partner.userId}`,
  partnerLinkId: null,
  source: 'PARTNER_LINK',
  status: 'SIGNED_UP',
  voidReason: null,
  expiresAt: new Date(h0().getTime() + 90 * DAY),
  ...over,
});

/** A client the partner referred (by `source`), with a business profile; `share` gives the partner an ACTIVE grant on it. */
async function referee(h: AccountantHarness, partner: Person, options: { name: string; source?: ReferralSource; status?: ReferralDraft['status']; share?: boolean }) {
  h0 = h.now;
  const client = await person(h, { displayName: `${options.name} owner` });
  const profileId = await businessOf(h, client, options.name);
  await h.store.partners.record({ ...draft(partner, { source: options.source ?? 'PARTNER_LINK', status: options.status ?? 'SIGNED_UP', voidReason: options.status === 'VOID' ? 'COLLEAGUE' : null }), referredUserId: client.userId, at: h.now() });
  if (options.share) await shared(h, client, profileId, partner);
  return { client, profileId };
}

/** Billing truth for a client: an own subscription in `status`, and `paid` paid invoices. */
async function billing(h: AccountantHarness, client: Person, status: 'active' | 'trialing' | 'canceled' | null, paid = 0) {
  const customer = `cus_${randomUUID()}`;
  await h.store.billing.saveAccount({ stripeCustomerId: customer, userId: client.userId, country: 'IL', currency: 'ILS', at: h.now(), linkAudit: [] });
  if (status) {
    await h.store.billing.saveSubscription({
      tier: 'FREELANCER',
      cancelAtPeriodEnd: false,
      priceLookupKey: null,
      founderUntil: null,
      stripeUpdatedAt: h.now(),
      at: h.now(),
      audit: { profileIds: [], source: 'webhook', eventId: null, requestId: null },
      stripeCustomerId: customer,
      stripeSubscriptionId: `sub_${randomUUID()}`,
      organizationId: null,
      status,
      currentPeriodEnd: new Date(h.now().getTime() + 30 * DAY),
      endedAt: status === 'canceled' ? h.now() : null,
    });
  }
  for (let i = 0; i < paid; i++) {
    await h.store.billingInvoices.recordPaid({
      provider: 'stripe',
      providerInvoiceId: `in_${randomUUID()}`,
      userId: client.userId,
      subscriptionId: null,
      amountNet: 3900,
      tax: 702,
      currency: 'ILS',
      interval: 'month',
      paidAt: new Date(h.now().getTime() - (i + 1) * DAY),
      payerCustomerId: null,
      cardFingerprint: null,
      providerChargeId: null,
      providerPaymentIntentId: null,
    });
  }
}

describe('MUT-583 GET /v1/partner: counts, named clients, others', () => {
  it('before the terms: only the terms state; no link, no counts, no names', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h, false);
    await referee(h, p, { name: 'Café Yafa', share: true });
    expect(await partnerView(h, p)).toEqual({ termsAccepted: false, termsVersion: CURRENT_PARTNER_TERMS.version, acceptedTermsVersion: null, termsFinal: true });
  });

  it('a new terms version: the older acceptance is named, and link, counts and names hide until he accepts again', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h, false);
    await h.store.partners.acceptTerms({ userId: p.userId, termsVersion: '2026-01-01', locale: 'ar', textSha256: 'a'.repeat(64), clientRelease: null, at: h.now() });
    await referee(h, p, { name: 'Café Yafa', share: true });
    expect(await partnerView(h, p)).toEqual({ termsAccepted: false, termsVersion: CURRENT_PARTNER_TERMS.version, acceptedTermsVersion: '2026-01-01', termsFinal: true });
  });

  it('names a referee only with an ACTIVE grant to this partner; everyone else is a count; no amounts, no emails', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    const sharing = await referee(h, p, { name: 'Café Yafa', share: true });
    await referee(h, p, { name: 'Haddad Studio' }); // referred, shares nothing
    const other = await partnerOf(h);
    const elsewhere = await referee(h, p, { name: 'Nour Bakery' });
    await shared(h, elsewhere.client, elsewhere.profileId, other); // shares with ANOTHER accountant only

    const view = await partnerView(h, p);
    expect(view.counts).toEqual({ signedUp: 3, inTrial: 0, payingNow: 0, everPaid: 0, stopped: 0 });
    expect(view.named).toEqual([{ profileId: sharing.profileId, name: 'Café Yafa', status: 'signedUp', everPaid: false, joinedAt: h.now().toISOString() }]);
    expect(view.othersCount).toBe(2);
    const body = JSON.stringify(view);
    expect(body).not.toContain(sharing.client.email);
    expect(body).not.toContain('Haddad Studio');
    expect(body).not.toContain('Nour Bakery');
    expect(body).not.toMatch(/amount|revenue|₪/i);
  });

  it('a revoked grant moves the client back into "others" on the next read', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    const { profileId } = await referee(h, p, { name: 'Café Yafa', share: true });
    expect((await partnerView(h, p)).named).toHaveLength(1);
    const grant = await h.store.accountantGrants.findActive(p.userId, profileId);
    await h.store.accountantGrants.revoke({ organizationId: profileId, grantId: grant!.id, at: h.now(), auditFor: () => [] });
    const view = await partnerView(h, p);
    expect(view.named).toEqual([]);
    expect(view.othersCount).toBe(1);
  });

  it('a pending invite (not accepted) names no one', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    const { client, profileId } = await referee(h, p, { name: 'Café Yafa' });
    expect((await h.app.request(`/v1/profiles/${profileId}/accountants`, json({ email: p.email }, client.auth))).status).toBe(201);
    expect((await partnerView(h, p)).named).toEqual([]);
  });

  it('VOID referrals are in no count and never named, even when sharing', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    await referee(h, p, { name: 'Self Studio', status: 'VOID', share: true });
    const view = await partnerView(h, p);
    expect(view.counts.signedUp).toBe(0);
    expect(view.named).toEqual([]);
    expect(view.othersCount).toBe(0);
  });

  it('every source counts (D-1 = A): link, provisioned and pilot; expired still counts as signed up', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    await referee(h, p, { name: 'A', source: 'PARTNER_LINK' });
    await referee(h, p, { name: 'B', source: 'PROVISIONED' });
    await referee(h, p, { name: 'C', source: 'PILOT', status: 'EXPIRED' });
    expect((await partnerView(h, p)).counts.signedUp).toBe(3);
  });

  it('the counts follow billing truth, like the operator report: paying, in trial, ever paid, stopped', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    const paying = await referee(h, p, { name: 'Paying Co', share: true });
    await billing(h, paying.client, 'active', 2);
    const trial = await referee(h, p, { name: 'Trial Co', share: true });
    await billing(h, trial.client, 'trialing');
    const stopped = await referee(h, p, { name: 'Stopped Co', share: true });
    await billing(h, stopped.client, 'canceled', 1);
    await referee(h, p, { name: 'Quiet Co', share: true });

    const view = await partnerView(h, p);
    expect(view.counts).toEqual({ signedUp: 4, inTrial: 1, payingNow: 1, everPaid: 2, stopped: 1 });
    // Paying, In trial, Signed up, Stopped.
    expect(view.named.map((n: { name: string; status: string; everPaid: boolean }) => [n.name, n.status, n.everPaid])).toEqual([
      ['Paying Co', 'paying', true],
      ['Trial Co', 'inTrial', false],
      ['Quiet Co', 'signedUp', false],
      ['Stopped Co', 'stopped', true],
    ]);
  });

  it('a purged referee leaves every count', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    const { client } = await referee(h, p, { name: 'Café Yafa', share: true });
    expect((await partnerView(h, p)).counts.signedUp).toBe(1);
    // The purge's partner step (MUT-333): the referee's own referral goes.
    h.store.partners.forgetPerson(client.userId);
    const view = await partnerView(h, p);
    expect(view.counts.signedUp).toBe(0);
    expect(view.othersCount).toBe(0);
  });

  it('the link carries its QR code (SVG) once the terms are accepted', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    const { link } = await partnerView(h, p);
    expect(link.url).toMatch(/\/join\/[0-9A-Z]{10}$/);
    expect(link.qrSvg).toMatch(/^<svg/);
  });
});

describe('MUT-583 GET /v1/clients: viaPartnerLink', () => {
  const desk = async (h: AccountantHarness, p: Person) => {
    const res = await h.app.request('/v1/clients', { headers: p.auth });
    expect(res.status).toBe(200);
    return new Map(((await read(res)).items as Array<{ name: string; viaPartnerLink: boolean }>).map((row) => [row.name, row.viaPartnerLink]));
  };

  it('true only for PARTNER_LINK referees of this partner; provisioned, pilot, VOID and organic clients get false', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    await referee(h, p, { name: 'Link Co', source: 'PARTNER_LINK', share: true });
    await referee(h, p, { name: 'Made Co', source: 'PROVISIONED', share: true });
    await referee(h, p, { name: 'Pilot Co', source: 'PILOT', share: true });
    await referee(h, p, { name: 'Void Co', status: 'VOID', share: true });
    const organic = await person(h);
    await shared(h, organic, await businessOf(h, organic, 'Organic Co'), p);
    const other = await partnerOf(h);
    await referee(h, other, { name: 'Theirs Co', share: false }).then(({ client, profileId }) => shared(h, client, profileId, p));

    expect(Object.fromEntries(await desk(h, p))).toEqual({ 'Link Co': true, 'Made Co': false, 'Pilot Co': false, 'Void Co': false, 'Organic Co': false, 'Theirs Co': false });
  });

  it('false for everyone once he is no longer a partner, and while the program is off', async () => {
    const h = partnerHarness();
    const p = await partnerOf(h);
    await referee(h, p, { name: 'Link Co', share: true });
    expect((await desk(h, p)).get('Link Co')).toBe(true);
    await h.store.features.revoke({ userId: p.userId, feature: 'partner_program', at: h.now(), audit: [] });
    expect((await desk(h, p)).get('Link Co')).toBe(false);

    const off = partnerHarness(PARTNER_PROGRAM_OFF);
    const q = await partnerOf(off, false);
    await referee(off, q, { name: 'Link Co', share: true });
    expect((await desk(off, q)).get('Link Co')).toBe(false);
  });
});
