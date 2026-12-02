import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { CreateUserInput, LedgerStore, PaidInvoiceInput, ReferralDraft } from '../ports.js';

/**
 * MUT-581 storage contract (ADR-375): the paid-invoice mirror (one row per provider invoice; details fill in, refunds
 * only grow, a dispute keeps its first date, the purge keeps the money and drops the person, card and payer) and the
 * report's facts (payments, revenue per currency, subscriptions, the four flags, the organic baseline). Postgres
 * computes the facts in SQL and memory in TypeScript: this holds them together. Run against both stores.
 */
export function describeLedgerStoreBillingInvoicesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const DAY = 86_400_000;
  // A year of its own, so other tests' people never fall in the report's range.
  const T0 = new Date(Date.UTC(2031, 2, 1 + Math.floor(Math.random() * 200), 9, 0, 0));
  const plus = (days: number) => new Date(T0.getTime() + days * DAY);
  const userInput = (at = T0): CreateUserInput => ({
    email: `inv-${unique()}@shop${unique()}.ps`,
    displayName: 'Rana',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at,
  });
  const person = async (store: LedgerStore, at = T0) => (await store.users.create(userInput(at))).user;
  const paid = (userId: string | null, over: Partial<PaidInvoiceInput> = {}): PaidInvoiceInput => ({
    provider: 'stripe',
    providerInvoiceId: `in_${unique()}`,
    userId,
    subscriptionId: null,
    amountNet: 3900,
    tax: 702,
    currency: 'ILS',
    interval: 'month',
    paidAt: plus(1),
    payerCustomerId: null,
    cardFingerprint: null,
    providerChargeId: null,
    providerPaymentIntentId: null,
    ...over,
  });
  const draft = (partnerUserId: string, over: Partial<ReferralDraft> = {}): ReferralDraft => ({
    partnerUserId,
    partnerKey: `key-${partnerUserId}`,
    partnerLinkId: null,
    source: 'PARTNER_LINK',
    status: 'SIGNED_UP',
    voidReason: null,
    expiresAt: plus(90),
    ...over,
  });
  const range = { from: T0, to: plus(1) };

  describe(`${name} LedgerStore billing invoices and the partner report facts (MUT-581)`, () => {
    it('one row per invoice: a repeat fills missing details, refunds only grow (capped), a dispute keeps its first date', async () => {
      const store = await makeStore();
      const user = await person(store);
      const input = paid(user.id);
      expect((await store.billingInvoices.recordPaid(input)).created).toBe(true);
      const again = await store.billingInvoices.recordPaid({ ...input, providerChargeId: 'ch_1', providerPaymentIntentId: 'pi_1', cardFingerprint: 'fp_1', refundedAmount: 100 });
      expect(again).toMatchObject({ created: false, invoice: { providerChargeId: 'ch_1', cardFingerprint: 'fp_1', refundedAmount: 100 } });
      await store.billingInvoices.recordPaid({ ...input, providerChargeId: 'ch_other', refundedAmount: 50 });
      expect(await store.billingInvoices.getByProviderId(input.providerInvoiceId)).toMatchObject({ providerChargeId: 'ch_1', refundedAmount: 100 });

      expect(await store.billingInvoices.attachRefund({ chargeId: 'ch_1', paymentIntentId: null, refundedAmount: 9_999_999 })).toBe(true);
      expect((await store.billingInvoices.getByProviderId(input.providerInvoiceId))?.refundedAmount).toBe(4602);
      expect(await store.billingInvoices.attachRefund({ chargeId: 'ch_none', paymentIntentId: 'pi_none', refundedAmount: 1 })).toBe(false);
      expect(await store.billingInvoices.attachDispute({ chargeId: null, paymentIntentId: 'pi_1', at: plus(5) })).toBe(true);
      await store.billingInvoices.attachDispute({ chargeId: 'ch_1', paymentIntentId: null, at: plus(9) });
      expect((await store.billingInvoices.getByProviderId(input.providerInvoiceId))?.disputedAt).toEqual(plus(5));
      expect(await store.billingInvoices.listByUser(user.id)).toHaveLength(1);
    });

    it('the purge keeps the money and drops the person, the card and the payer', async () => {
      const store = await makeStore();
      const user = await store.users.create(userInput());
      const input = paid(user.user.id, { cardFingerprint: 'fp_x', payerCustomerId: 'cus_x' });
      await store.billingInvoices.recordPaid(input);
      const session = await store.sessions.create({ userId: user.user.id, tokenDigest: unique().padEnd(64, '0'), kind: 'cookie', at: T0, idleExpiresAt: plus(1), absoluteExpiresAt: plus(1), userAgent: null });
      await store.users.requestClosure({ userId: user.user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = new Date(T0.getTime() + GRACE_MS + 1000);
      await store.accountPurge.claim(user.user.id, due);
      await store.accountPurge.purge(user.user.id, due);
      expect(await store.billingInvoices.getByProviderId(input.providerInvoiceId)).toMatchObject({ userId: null, cardFingerprint: null, payerCustomerId: null, amountNet: 3900 });
    });

    it('the report facts: payments, revenue per currency, subscriptions, the four flags and the organic baseline', async () => {
      const store = await makeStore();
      const partner = await person(store, plus(-30));
      const referred = await person(store);
      const quiet = await person(store);
      const organic = await person(store);
      const partnerCustomer = `cus_${unique()}`;
      const referredCustomer = `cus_${unique()}`;
      await store.billing.saveAccount({ stripeCustomerId: partnerCustomer, userId: partner.id, country: 'IL', currency: 'ILS', at: T0, linkAudit: [] });
      await store.billing.saveAccount({ stripeCustomerId: referredCustomer, userId: referred.id, country: 'IL', currency: 'ILS', at: T0, linkAudit: [] });
      // The referred person's business profile, paid for by the partner (partner pays); and he is a member of the partner's.
      const owned = await store.organizations.createOwned(referred.id, { name: 'Café', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 6, { actorId: referred.id, requestId: null });
      if (owned.kind !== 'created') throw new Error('cap');
      const partnerSub = `sub_${unique()}`;
      const base = { tier: 'FREELANCER' as const, cancelAtPeriodEnd: false, priceLookupKey: null, founderUntil: null, stripeUpdatedAt: T0, at: T0, audit: { profileIds: [], source: 'webhook' as const, eventId: null, requestId: null } };
      await store.billing.saveSubscription({ ...base, stripeCustomerId: partnerCustomer, stripeSubscriptionId: partnerSub, organizationId: owned.organization.id, status: 'active', currentPeriodEnd: plus(30) });
      await store.billing.saveSubscription({ ...base, stripeCustomerId: referredCustomer, stripeSubscriptionId: `sub_${unique()}`, organizationId: null, status: 'active', currentPeriodEnd: plus(30) });
      const partnerProfile = (await store.memberships.listByUser(partner.id))[0]!.organizationId;
      await store.memberships.grant(referred.id, partnerProfile, T0);

      await store.partners.record({ ...draft(partner.id), referredUserId: referred.id, at: T0 });
      await store.partners.record({ ...draft(partner.id, { source: 'PILOT', status: 'VOID', voidReason: 'COLLEAGUE' }), referredUserId: quiet.id, at: T0 });
      await store.billingInvoices.recordPaid(paid(referred.id, { paidAt: plus(1), cardFingerprint: 'fp_shared', refundedAmount: 2301 }));
      await store.billingInvoices.recordPaid(paid(referred.id, { paidAt: plus(31), currency: 'USD', amountNet: 1200, tax: 0 }));
      await store.billingInvoices.recordPaid(paid(partner.id, { paidAt: plus(2), cardFingerprint: 'fp_shared', subscriptionId: partnerSub }));
      // A $0 row (never written by the mirror, but the facts must ignore it).
      await store.billingInvoices.recordPaid(paid(organic.id, { amountNet: 0, tax: 0 }));

      const facts = await store.partners.reportFacts(range);
      const mine = facts.referrals.filter((r) => r.partnerUserId === partner.id);
      expect(mine).toHaveLength(2);
      const r = mine.find((x) => x.userId === referred.id)!;
      expect(r).toMatchObject({
        partnerKey: `key-${partner.id}`,
        source: 'PARTNER_LINK',
        status: 'SIGNED_UP',
        startedAt: T0,
        firstPaidAt: plus(1),
        secondPaidAt: plus(31),
        payments: 2,
        refunded: true,
        activeSubscription: true,
        trialing: false,
        lastEndedAt: null,
        revenue: [{ currency: 'ILS', amount: 1950 }, { currency: 'USD', amount: 1200 }],
        flags: { sameCard: true, memberOverlap: true, burst: false, partnerPays: true },
      });
      expect(mine.find((x) => x.userId === quiet.id)).toMatchObject({ source: 'PILOT', status: 'VOID', voidReason: 'COLLEAGUE', payments: 0, revenue: [], flags: { sameCard: false, memberOverlap: false, partnerPays: false } });
      const organicIds = facts.organic.map((f) => f.userId);
      expect(organicIds).toContain(organic.id);
      expect(organicIds).not.toContain(referred.id);
      expect(organicIds).not.toContain(quiet.id);
      expect(organicIds).not.toContain(partner.id); // created before the range
      expect(facts.organic.find((f) => f.userId === organic.id)).toMatchObject({ payments: 0, firstPaidAt: null, revenue: [] });
    });

    it('burst: more than 10 referrals in one calendar month flags each of them', async () => {
      const store = await makeStore();
      const partner = await person(store, plus(-30));
      for (let i = 0; i < 11; i++) {
        const p = await person(store);
        await store.partners.record({ ...draft(partner.id), referredUserId: p.id, at: T0 });
      }
      const mine = (await store.partners.reportFacts(range)).referrals.filter((r) => r.partnerUserId === partner.id);
      expect(mine).toHaveLength(11);
      expect(mine.every((r) => r.flags.burst)).toBe(true);
    });
  });
}
