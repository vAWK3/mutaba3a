import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import { UniqueViolation } from '../memory.js';
import type { AuditEventInput, CreateUserInput, LedgerStore, ReferralDraft } from '../ports.js';

/**
 * MUT-580 storage contract (ADR-374): partner links and referrals. One active link per partner, rotation in one
 * transaction with its audit, one referral per person (the first wins), the operator's override, grouped counts, the
 * PAYING move inside the window, the expiry sweep, the referral written with the account by the SIGNUP redeem and by
 * provisioning, a SIGNUP link's partner link handed on, and the purge (referee's row goes, partner's keep their key).
 * Run against the memory store and Postgres.
 */
export function describeLedgerStorePartnersContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 2, 9, 0, 0));
  const DAY = 86_400_000;
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const digest = () => `${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);
  const code = () => unique().toUpperCase().padEnd(10, '0').slice(0, 10);
  const userInput = (): CreateUserInput => ({
    email: `partner-${unique()}@studio.ps`,
    displayName: 'Rana Saleh',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  const person = async (store: LedgerStore) => (await store.users.create(userInput())).user;
  const draftFor = (partnerUserId: string, over: Partial<ReferralDraft> = {}): ReferralDraft => ({
    partnerUserId,
    partnerKey: `key-${partnerUserId}`,
    partnerLinkId: null,
    source: 'PARTNER_LINK',
    status: 'SIGNED_UP',
    voidReason: null,
    expiresAt: plus(90 * DAY),
    ...over,
  });
  const audit = (organizationId: string, userId: string, action: string): AuditEventInput => ({ organizationId, actorType: 'ADMIN', actorId: null, action, entityType: 'user', entityId: userId, requestId: 'req-mut580' });
  const personalOf = async (store: LedgerStore, userId: string) => (await store.memberships.listByUser(userId))[0]!.organizationId;

  describe(`${name} LedgerStore partners contract (MUT-580)`, () => {
    it('one active link per partner: made once, read back, found by code until rotated', async () => {
      const store = await makeStore();
      const partner = await person(store);
      expect(await store.partners.activeLinkOf(partner.id)).toBeNull();
      const first = await store.partners.activeLink({ partnerUserId: partner.id, code: code(), at: T0 });
      const again = await store.partners.activeLink({ partnerUserId: partner.id, code: code(), at: plus(1000) });
      expect(again).toEqual(first);
      expect(await store.partners.findActiveByCode(first.code)).toEqual(first);
      expect(await store.partners.activeLinkOf(partner.id)).toEqual(first);

      const organizationId = await personalOf(store, partner.id);
      const rotated = await store.partners.rotate({ partnerUserId: partner.id, code: code(), at: plus(2000), audit: [audit(organizationId, partner.id, 'partner.code_rotated')] });
      expect(rotated.retired).toMatchObject({ id: first.id, rotatedAt: plus(2000) });
      expect(await store.partners.findActiveByCode(first.code)).toBeNull();
      expect(await store.partners.getLink(first.id)).toMatchObject({ rotatedAt: plus(2000) });
      expect(await store.partners.activeLinkOf(partner.id)).toEqual(rotated.link);
      const actions = (await store.audit.list(organizationId, {}, { limit: 50, cursor: null })).items.map((e) => e.action);
      expect(actions).toContain('partner.code_rotated');
    });

    it('two partners racing to their first link each get one; a taken code is refused', async () => {
      const store = await makeStore();
      const partner = await person(store);
      const [a, b] = await Promise.all([
        store.partners.activeLink({ partnerUserId: partner.id, code: code(), at: T0 }),
        store.partners.activeLink({ partnerUserId: partner.id, code: code(), at: T0 }),
      ]);
      expect(a.id).toBe(b.id);
      const other = await person(store);
      await expect(store.partners.activeLink({ partnerUserId: other.id, code: a.code, at: T0 })).rejects.toBeInstanceOf(UniqueViolation);
    });

    it('one referral per person: the first wins; counts group by status; override replaces or voids, audited', async () => {
      const store = await makeStore();
      const first = await person(store);
      const second = await person(store);
      const referred = await person(store);
      expect((await store.partners.record({ ...draftFor(first.id), referredUserId: referred.id, at: T0 })).created).toBe(true);
      const lost = await store.partners.record({ ...draftFor(second.id), referredUserId: referred.id, at: T0 });
      expect(lost).toMatchObject({ created: false, referral: { partnerUserId: first.id } });
      const voided = await person(store);
      await store.partners.record({ ...draftFor(first.id, { status: 'VOID', voidReason: 'COLLEAGUE' }), referredUserId: voided.id, at: T0 });
      expect(await store.partners.countsFor(first.id)).toEqual({ SIGNED_UP: 1, PAYING: 0, EXPIRED: 0, VOID: 1 });
      expect(await store.partners.countsFor(second.id)).toEqual({ SIGNED_UP: 0, PAYING: 0, EXPIRED: 0, VOID: 0 });

      const organizationId = await personalOf(store, referred.id);
      const moved = await store.partners.override({ referredUserId: referred.id, draft: draftFor(second.id, { source: 'OPERATOR' }), at: plus(1000), audit: [audit(organizationId, referred.id, 'referral.assigned')] });
      expect(moved).toMatchObject({ partnerUserId: second.id, source: 'OPERATOR', status: 'SIGNED_UP', createdAt: T0, updatedAt: plus(1000) });
      const removed = await store.partners.override({ referredUserId: referred.id, draft: null, at: plus(2000), audit: [audit(organizationId, referred.id, 'referral.removed')] });
      expect(removed).toMatchObject({ status: 'VOID', voidReason: 'OPERATOR', partnerUserId: second.id });
      const nobody = await person(store);
      expect(await store.partners.override({ referredUserId: nobody.id, draft: null, at: T0, audit: [] })).toBeNull();
      const actions = (await store.audit.list(organizationId, {}, { limit: 50, cursor: null })).items.map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(['referral.assigned', 'referral.removed']));
    });

    it('PAYING only inside the window and only once; expireDue moves SIGNED_UP rows past it, bounded', async () => {
      const store = await makeStore();
      const partner = await person(store);
      const a = await person(store);
      const b = await person(store);
      const c = await person(store);
      for (const id of [a.id, b.id, c.id]) await store.partners.record({ ...draftFor(partner.id), referredUserId: id, at: T0 });
      expect(await store.partners.markPaying(a.id, plus(10 * DAY))).toBe(true);
      expect(await store.partners.markPaying(a.id, plus(11 * DAY))).toBe(false);
      expect(await store.partners.referralOf(a.id)).toMatchObject({ status: 'PAYING', paidAt: plus(10 * DAY) });
      expect(await store.partners.markPaying(b.id, plus(91 * DAY))).toBe(false);
      expect(await store.partners.expireDue(plus(91 * DAY), 1)).toBe(1);
      expect(await store.partners.expireDue(plus(91 * DAY), 10)).toBe(1);
      expect(await store.partners.expireDue(plus(91 * DAY), 10)).toBe(0);
      expect((await store.partners.countsFor(partner.id)).EXPIRED).toBe(2);
    });

    it('the SIGNUP redeem writes the referral with the account, and a new link asked without the code keeps it', async () => {
      const store = await makeStore();
      const partner = await person(store);
      const link = await store.partners.activeLink({ partnerUserId: partner.id, code: code(), at: T0 });
      const email = `new-${unique()}@cafe.ps`;
      await store.accountSetup.issueSignup({ email, locale: 'en', domainClass: 'BUSINESS', domainReasons: [], tokenDigest: digest(), at: T0, expiresAt: plus(DAY), partnerLinkId: link.id });
      const tokenDigest = digest();
      const second = await store.accountSetup.issueSignup({ email, locale: 'en', domainClass: 'BUSINESS', domainReasons: [], tokenDigest, at: plus(1000), expiresAt: plus(DAY) });
      expect(second.partnerLinkId).toBe(link.id);

      const created = await store.accountSetup.redeemSignup({
        tokenDigest,
        passwordHash: 'h',
        at: plus(2000),
        displayName: 'New',
        personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        status: 'ACTIVE',
        review: null,
        trialStartsAt: null,
        terms: { version: '2026-10-21', locale: 'en', textSha256: 'f'.repeat(64), surface: 'portal', clientRelease: null },
        auditFor: () => [],
        referral: draftFor(partner.id, { partnerLinkId: link.id }),
      });
      expect(created).not.toBeNull();
      expect(await store.partners.referralOf(created!.user.id)).toMatchObject({ partnerUserId: partner.id, partnerLinkId: link.id, source: 'PARTNER_LINK', createdAt: plus(2000) });
    });

    it('provisioning writes the PROVISIONED referral with the account', async () => {
      const store = await makeStore();
      const accountant = await person(store);
      await store.provision.setApproval({ userId: accountant.id, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: T0 });
      const result = await store.provision.create({
        accountantUserId: accountant.id,
        email: `owner-${unique()}@cafe.ps`,
        displayName: 'Owner',
        locale: 'ar',
        personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        profile: { name: 'Café', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        setupLink: { tokenDigest: digest(), expiresAt: plus(14 * DAY) },
        claimCodeDigest: digest(),
        at: T0,
        referral: draftFor(accountant.id, { source: 'PROVISIONED' }),
        auditFor: () => [],
      });
      expect(result.kind).toBe('created');
      if (result.kind !== 'created') return;
      expect(await store.partners.referralOf(result.user.id)).toMatchObject({ partnerUserId: accountant.id, source: 'PROVISIONED', status: 'SIGNED_UP' });
    });

    it('the purge: the referee’s referral goes; a purged partner’s referrals stay counted by key, naming no one', async () => {
      const store = await makeStore();
      const partner = await store.users.create(userInput());
      const referee = await store.users.create(userInput());
      const kept = await person(store);
      const link = await store.partners.activeLink({ partnerUserId: partner.user.id, code: code(), at: T0 });
      await store.partners.record({ ...draftFor(partner.user.id, { partnerLinkId: link.id }), referredUserId: referee.user.id, at: T0 });
      await store.partners.record({ ...draftFor(partner.user.id, { partnerLinkId: link.id }), referredUserId: kept.id, at: T0 });

      const purge = async (userId: string) => {
        const session = await store.sessions.create({ userId, tokenDigest: digest(), kind: 'cookie', at: T0, idleExpiresAt: plus(DAY), absoluteExpiresAt: plus(DAY), userAgent: null });
        await store.users.requestClosure({ userId, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
        const due = plus(GRACE_MS + 1000);
        await store.accountPurge.claim(userId, due);
        await store.accountPurge.purge(userId, due);
      };

      await purge(referee.user.id);
      expect(await store.partners.referralOf(referee.user.id)).toBeNull();
      await purge(partner.user.id);
      expect(await store.partners.getLink(link.id)).toBeNull();
      expect(await store.partners.referralOf(kept.id)).toMatchObject({ partnerUserId: null, partnerKey: `key-${partner.user.id}`, partnerLinkId: null, status: 'SIGNED_UP' });
    });

    it('MUT-585: terms acceptance is one row per version, idempotent, the latest wins, and the purge deletes it', async () => {
      const store = await makeStore();
      const partner = await store.users.create(userInput());
      const input = (termsVersion: string, at: Date) => ({ userId: partner.user.id, termsVersion, locale: 'ar', textSha256: 'a'.repeat(64), clientRelease: 'web-v0.7.0', at });
      expect(await store.partners.latestTerms(partner.user.id)).toBeNull();
      expect(await store.partners.acceptTerms(input('2026-12-02', T0))).toEqual({ created: true });
      expect(await store.partners.acceptTerms(input('2026-12-02', plus(1000)))).toEqual({ created: false });
      expect(await store.partners.latestTerms(partner.user.id)).toEqual({ termsVersion: '2026-12-02', acceptedAt: T0 });
      await store.partners.acceptTerms(input('2027-02-01', plus(DAY)));
      expect(await store.partners.latestTerms(partner.user.id)).toEqual({ termsVersion: '2027-02-01', acceptedAt: plus(DAY) });

      const session = await store.sessions.create({ userId: partner.user.id, tokenDigest: digest(), kind: 'cookie', at: T0, idleExpiresAt: plus(DAY), absoluteExpiresAt: plus(DAY), userAgent: null });
      await store.users.requestClosure({ userId: partner.user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = plus(GRACE_MS + 1000);
      await store.accountPurge.claim(partner.user.id, due);
      await store.accountPurge.purge(partner.user.id, due);
      expect(await store.partners.latestTerms(partner.user.id)).toBeNull();
    });

    it('MUT-1065: terms status is DRAFT until a FINAL row; back to DRAFT is refused once accepted; accept with requireFinal follows the status', async () => {
      const store = await makeStore();
      const version = `v-${unique().slice(0, 8)}`;
      const sha = { ar: 'a'.repeat(64), en: 'b'.repeat(64), he: 'c'.repeat(64) };
      const operator = await store.users.create(userInput());
      const org = await personalOf(store, operator.user.id);
      const partner = await person(store);
      const accept = (at: Date) => store.partners.acceptTerms({ userId: partner.id, termsVersion: version, locale: 'ar', textSha256: sha.ar, clientRelease: null, at, requireFinal: true });

      expect(await store.partners.termsStatus(version)).toBeNull();
      expect(await accept(T0)).toEqual({ created: false, notFinal: true });
      expect(await store.partners.termsAcceptances(version)).toBe(0);

      const final = await store.partners.setTermsStatus({ termsVersion: version, state: 'FINAL', textSha256: sha, createdBy: `operator:${operator.user.id}`, at: plus(1000), audit: [audit(org, operator.user.id, 'partner_terms.made_final')] });
      expect(final).toEqual({ status: expect.objectContaining({ termsVersion: version, state: 'FINAL', textSha256: sha, createdBy: `operator:${operator.user.id}`, createdAt: plus(1000) }) });
      expect(await store.partners.termsStatus(version)).toMatchObject({ state: 'FINAL', textSha256: sha });
      expect((await store.audit.listByOrganization(org, 50)).map((e) => e.action)).toContain('partner_terms.made_final');

      const draft = await store.partners.setTermsStatus({ termsVersion: version, state: 'DRAFT', textSha256: sha, createdBy: 'admin', at: plus(2000), audit: [] });
      expect(draft).toMatchObject({ status: { state: 'DRAFT' } });
      expect(await accept(plus(2500))).toEqual({ created: false, notFinal: true });

      await store.partners.setTermsStatus({ termsVersion: version, state: 'FINAL', textSha256: sha, createdBy: 'admin', at: plus(3000), audit: [] });
      expect(await accept(plus(4000))).toEqual({ created: true });
      expect(await store.partners.termsAcceptances(version)).toBe(1);
      expect(await store.partners.setTermsStatus({ termsVersion: version, state: 'DRAFT', textSha256: sha, createdBy: 'admin', at: plus(5000), audit: [] })).toEqual({ refused: 'ACCEPTED' });
      expect((await store.partners.termsStatusHistory(version)).map((r) => r.state)).toEqual(['FINAL', 'DRAFT', 'FINAL']);
      expect(await store.partners.termsStatus(version)).toMatchObject({ state: 'FINAL', createdAt: plus(3000) });
    });

    it('MUT-583: factsFor reads one partner’s referrals (VOID too) with payment facts; referralsOf reads many people at once', async () => {
      const store = await makeStore();
      const partner = await person(store);
      const other = await person(store);
      const paying = await person(store);
      const voided = await person(store);
      const theirs = await person(store);
      const organic = await person(store);
      await store.partners.record({ ...draftFor(partner.id), referredUserId: paying.id, at: T0 });
      await store.partners.record({ ...draftFor(partner.id, { source: 'PROVISIONED', status: 'VOID', voidReason: 'SELF' }), referredUserId: voided.id, at: plus(1000) });
      await store.partners.record({ ...draftFor(other.id), referredUserId: theirs.id, at: T0 });
      await store.billingInvoices.recordPaid({
        provider: 'stripe',
        providerInvoiceId: `in_${unique()}`,
        userId: paying.id,
        subscriptionId: null,
        amountNet: 3900,
        tax: 702,
        currency: 'ILS',
        interval: 'month',
        paidAt: plus(DAY),
        payerCustomerId: null,
        cardFingerprint: null,
        providerChargeId: null,
        providerPaymentIntentId: null,
      });

      const facts = await store.partners.factsFor(partner.id);
      expect(facts.map((f) => f.userId).sort()).toEqual([paying.id, voided.id].sort());
      expect(facts.find((f) => f.userId === paying.id)).toMatchObject({ source: 'PARTNER_LINK', status: 'SIGNED_UP', startedAt: T0, firstPaidAt: plus(DAY), payments: 1, activeSubscription: false, trialing: false });
      expect(facts.find((f) => f.userId === voided.id)).toMatchObject({ source: 'PROVISIONED', status: 'VOID', payments: 0, firstPaidAt: null });
      expect(await store.partners.factsFor(organic.id)).toEqual([]);

      const rows = await store.partners.referralsOf([paying.id, theirs.id, organic.id, paying.id]);
      expect(rows.map((r) => r.referredUserId).sort()).toEqual([paying.id, theirs.id].sort());
      expect(rows.find((r) => r.referredUserId === theirs.id)).toMatchObject({ partnerUserId: other.id, source: 'PARTNER_LINK' });
      expect(await store.partners.referralsOf([])).toEqual([]);
    });
  });
}
