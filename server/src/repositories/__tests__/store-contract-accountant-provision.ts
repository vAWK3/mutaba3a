import { describe, expect, it } from 'vitest';
import { closureDeadline } from '../../accounts/closure.js';
import type { AuditEventInput, CreateUserInput, LedgerStore, ProvisionCustomerInput, ProvisionCustomerResult } from '../ports.js';

/**
 * MUT-763 storage contract (accountant channel, eng review T1/T2): `provision.create` makes a customer's account for an
 * approved accountant in ONE transaction: a passwordless user, their personal profile, an owned BUSINESS profile, an
 * ACTIVE read grant for the accountant, a SETUP setup link carrying the claim code's digest, and the audit rows. All rows
 * or none; the approval is re-checked inside the method. Run against the memory store and Postgres.
 */
export function describeLedgerStoreAccountantProvisionContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} LedgerStore accountant provision contract`, () => {
    const unique = () => Math.random().toString(36).slice(2, 10);
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 27, 9, minute, 0));
    const userInput = (prefix: string): CreateUserInput => ({
      email: `${prefix}-${unique()}@firm-${unique()}.ps`,
      displayName: 'Hadi Khatib',
      passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
      locale: 'en',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: at(0),
    });
    /** An accountant, approved to provision (or not). */
    async function accountant(store: LedgerStore, approved = true) {
      const { user, personalOrganization } = await store.users.create(userInput('acct'));
      if (approved) await store.provision.setApproval({ userId: user.id, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: at(1) });
      return { userId: user.id, personalId: personalOrganization.id };
    }
    const audit = (created: { userId: string; personalOrganizationId: string; organizationId: string }): AuditEventInput[] => [
      { organizationId: created.organizationId, actorType: 'USER', actorId: null, action: 'accountant.customer_created', entityType: 'user', entityId: created.userId, metadata: {}, requestId: null },
    ];
    const provisionInput = (accountantUserId: string, over: Partial<ProvisionCustomerInput> = {}): ProvisionCustomerInput => ({
      accountantUserId,
      email: `cust-${unique()}@cafe-${unique()}.ps`,
      displayName: 'Samer Haddad',
      locale: 'ar',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      profile: { name: 'Café Nour', slug: `cafe-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      setupLink: { tokenDigest: `d-${unique()}${unique()}`, expiresAt: at(60 * 24 * 14) },
      claimCodeDigest: `c-${unique()}${unique()}`,
      at: at(2),
      auditFor: audit,
      ...over,
    });
    const created = (r: ProvisionCustomerResult) => {
      if (r.kind !== 'created') throw new Error(`expected created, got ${r.kind}`);
      return r;
    };

    it('creates the passwordless user, both profiles, the ACTIVE read grant, the setup link and the audit in one go', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      const input = provisionInput(acct.userId);
      const r = created(await store.provision.create(input));

      expect(r.user.email).toBe(input.email);
      expect(r.user.passwordHash).toBeNull();
      expect(r.organization.profileType).toBe('BUSINESS');
      expect(r.organization.ownerUserId).toBe(r.user.id);
      expect(r.personalOrganization.id).not.toBe(r.organization.id);

      // The accountant reads it through an ACTIVE grant (ADR-245), nothing more.
      expect(r.grant).toMatchObject({ organizationId: r.organization.id, accountantUserId: acct.userId, status: 'ACTIVE' });
      expect((await store.accountantGrants.findActive(acct.userId, r.organization.id))?.id).toBe(r.grant.id);
      expect((await store.accountantGrants.listForAccountant(acct.userId)).map((g) => g.organizationId)).toContain(r.organization.id);

      // The customer is the owner of the business profile, and provenance is recorded.
      expect((await store.memberships.find(r.user.id, r.organization.id))?.role).toBe('OWNER');
      expect(await store.provision.originOf(r.user.id)).toEqual({ accountantUserId: acct.userId, provisionedAt: input.at });

      // The setup link and its claim code digest committed with the user; the link is a SETUP one, not signup.
      const link = await store.provision.setupLinkOf(r.user.id);
      expect(link).toMatchObject({ tokenDigest: input.setupLink.tokenDigest, purpose: 'SETUP', claimCodeDigest: input.claimCodeDigest, claimCodeAttempts: 0 });
      expect(link?.expiresAt).toEqual(input.setupLink.expiresAt);

      // The audit rows landed on the new profile.
      const rows = await store.audit.listByOrganization(r.organization.id, 50);
      expect(rows.some((row) => row.action === 'accountant.customer_created' && row.entityId === r.user.id)).toBe(true);
    });

    it('MUT-2375: the accountant’s marketing yes commits with the account; he changes it until the claim; the person’s own answer stays', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      const other = await accountant(store);
      const by = (choice: 'yes' | 'no', minute: number) => ({ consentId: 'marketing_email', version: 1, choice, source: 'by_accountant', surface: 'portal', at: at(minute), recordedByUserId: acct.userId }) as const;
      const { user } = created(await store.provision.create(provisionInput(acct.userId, { consentChange: by('yes', 2) })));
      expect(await store.consents.historyOf(user.id, 'marketing_email')).toEqual([{ userId: user.id, ...by('yes', 2) }]);
      const desk = async () => (await store.provision.customersOf(acct.userId, { limit: 10 })).find((r) => r.userId === user.id)?.marketingEmail;
      expect(await desk()).toBe(true);
      const record = (accountantUserId: string, choice: 'yes' | 'no', minute: number) => store.provision.recordConsent({ accountantUserId, customerUserId: user.id, change: by(choice, minute) });
      expect(await record(other.userId, 'no', 3)).toEqual({ kind: 'not_found' });
      expect(await record(acct.userId, 'no', 3)).toEqual({ kind: 'recorded', marketingEmail: false, changed: true });
      expect(await record(acct.userId, 'no', 4)).toEqual({ kind: 'recorded', marketingEmail: false, changed: false });
      expect(await desk()).toBe(false);
      await store.consents.recordWithHistory({ userId: user.id, consentId: 'marketing_email', version: 1, choice: 'no', source: 'unsubscribe', surface: 'email', at: at(5) });
      expect(await record(acct.userId, 'yes', 6)).toEqual({ kind: 'recorded', marketingEmail: null, changed: false });
      expect(await desk()).toBeNull();
      await store.users.setPassword(user.id, 'hash', at(7));
      expect(await record(acct.userId, 'yes', 8)).toEqual({ kind: 'claimed' });
      expect((await store.consents.historyOf(user.id, 'marketing_email')).map((e) => e.source)).toEqual(['by_accountant', 'by_accountant', 'unsubscribe']);
      expect((await store.provision.customersOf(other.userId, { limit: 10 })).map((r) => r.userId)).not.toContain(user.id);
    });

    it('refuses an accountant who is not approved, and writes nothing', async () => {
      const store = await makeStore();
      const acct = await accountant(store, false);
      const input = provisionInput(acct.userId);
      expect((await store.provision.create(input)).kind).toBe('not_approved');
      expect(await store.users.findByEmail(input.email)).toBeNull();
    });

    it('re-checks the approval inside the method: an approval withdrawn stops the next create', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      created(await store.provision.create(provisionInput(acct.userId)));
      await store.provision.setApproval({ userId: acct.userId, enabled: false, createLimitPerDay: null, lookupLimitPerDay: null, at: at(5) });
      expect((await store.provision.create(provisionInput(acct.userId))).kind).toBe('not_approved');
    });

    it('creates no second user for an address that already has an account', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      const existing = await store.users.create(userInput('existing'));
      const r = await store.provision.create(provisionInput(acct.userId, { email: existing.user.email }));
      expect(r.kind).toBe('account_exists');
      expect((await store.accountantGrants.listForAccountant(acct.userId)).length).toBe(0);
    });

    it('is all rows or none: a duplicate setup-link digest rolls back the user, profiles and grant', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      const first = created(await store.provision.create(provisionInput(acct.userId)));
      const firstLink = await store.provision.setupLinkOf(first.user.id);
      const second = provisionInput(acct.userId, { setupLink: { tokenDigest: firstLink!.tokenDigest, expiresAt: at(60 * 24 * 14) } });
      await expect(store.provision.create(second)).rejects.toThrow();
      expect(await store.users.findByEmail(second.email)).toBeNull();
      expect((await store.accountantGrants.listForAccountant(acct.userId)).length).toBe(1);
    });

    it('of two concurrent creates for one address, exactly one wins', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      const email = `race-${unique()}@cafe-${unique()}.ps`;
      const results = await Promise.all([
        store.provision.create(provisionInput(acct.userId, { email })).catch(() => null),
        store.provision.create(provisionInput(acct.userId, { email })).catch(() => null),
      ]);
      expect(results.filter((r) => r?.kind === 'created').length).toBe(1);
      expect((await store.accountantGrants.listForAccountant(acct.userId)).length).toBe(1);
    });

    it('stores and reads the per-accountant approval and limits', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput('limits'));
      expect(await store.provision.approvalOf(user.id)).toEqual({ enabled: false, createLimitPerDay: null, lookupLimitPerDay: null });
      await store.provision.setApproval({ userId: user.id, enabled: true, createLimitPerDay: 80, lookupLimitPerDay: 120, at: at(3) });
      expect(await store.provision.approvalOf(user.id)).toEqual({ enabled: true, createLimitPerDay: 80, lookupLimitPerDay: 120 });
      expect(await store.provision.approvalOf('00000000-0000-4000-8000-000000000000')).toBeNull();
    });

    it('writes the approval’s audit rows with the change, and none for an unknown person', async () => {
      const store = await makeStore();
      const { user, personalOrganization } = await store.users.create(userInput('audited'));
      const row = (action: string): AuditEventInput => ({ organizationId: personalOrganization.id, actorType: 'USER', actorId: null, action, entityType: 'user', entityId: user.id, metadata: { createLimitPerDay: 5 }, requestId: null });
      await store.provision.setApproval({ userId: user.id, enabled: true, createLimitPerDay: 5, lookupLimitPerDay: null, at: at(3), audit: [row('accountant.provisioning_approved')] });
      expect((await store.audit.listByOrganization(personalOrganization.id, 20)).map((e) => e.action)).toContain('accountant.provisioning_approved');

      const unknown = '00000000-0000-4000-8000-000000000000';
      expect(await store.provision.setApproval({ userId: unknown, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: at(4), audit: [row('accountant.provisioning_approved')] })).toBeNull();
      expect((await store.audit.listByOrganization(personalOrganization.id, 20)).filter((e) => e.action === 'accountant.provisioning_approved')).toHaveLength(1);
    });

    // MUT-764: the per-day counts behind the accountant's two limits, and the operator's list of unclaimed accounts.
    describe('counts and the unclaimed list (MUT-764)', () => {
      const lookupAudit = (organizationId: string, actorId: string): AuditEventInput => ({
        organizationId, actorType: 'USER', actorId, action: 'accountant.customer_lookup_existing', entityType: 'user', entityId: actorId, metadata: {}, requestId: null,
      });

      it('counts the accounts an accountant created since a moment, and no one else’s', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const b = await accountant(store);
        created(await store.provision.create(provisionInput(a.userId, { at: at(10) })));
        created(await store.provision.create(provisionInput(a.userId, { at: at(20) })));
        created(await store.provision.create(provisionInput(b.userId, { at: at(30) })));

        expect(await store.provision.countCreatedSince(a.userId, at(0))).toBe(2);
        expect(await store.provision.countCreatedSince(a.userId, at(15))).toBe(1);
        expect(await store.provision.countCreatedSince(a.userId, at(25))).toBe(0);
        expect(await store.provision.countCreatedSince(b.userId, at(0))).toBe(1);
      });

      it('counts the existing-address attempts an accountant made since a moment, from their audit rows', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const b = await accountant(store);
        await store.audit.append(lookupAudit(a.personalId, a.userId));
        await store.audit.append(lookupAudit(a.personalId, a.userId));
        await store.audit.append(lookupAudit(b.personalId, b.userId));
        // Another action by the same actor is not a lookup.
        await store.audit.append({ ...lookupAudit(a.personalId, a.userId), action: 'accountant.customer_created' });

        const since = new Date(Date.now() - 60_000);
        expect(await store.provision.countLookupsSince(a.userId, since)).toBe(2);
        expect(await store.provision.countLookupsSince(b.userId, since)).toBe(1);
        expect(await store.provision.countLookupsSince(a.userId, new Date(Date.now() + 60_000))).toBe(0);
      });

      it('lists unclaimed provisioned accounts, newest first, and drops one once it has a password', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        // Stamped from the clock, so newer than anything an earlier run left in a reused database: both sit at the top of the newest-first page.
        const now = Date.now();
        const firstAt = new Date(now + 1_000);
        const secondAt = new Date(now + 2_000);
        const first = created(await store.provision.create(provisionInput(a.userId, { at: firstAt })));
        const second = created(await store.provision.create(provisionInput(a.userId, { at: secondAt })));

        const rows = await store.provision.listUnclaimed({ limit: 10 });
        const ids = rows.map((r) => r.userId);
        expect(ids.indexOf(second.user.id)).toBeLessThan(ids.indexOf(first.user.id));
        expect(rows.find((r) => r.userId === first.user.id)).toMatchObject({ email: first.user.email, accountantUserId: a.userId, provisionedAt: firstAt });

        await store.users.setPassword(first.user.id, '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', at(40));
        expect((await store.provision.listUnclaimed({ limit: 10 })).map((r) => r.userId)).not.toContain(first.user.id);
        expect(await store.provision.listUnclaimed({ limit: 1 })).toHaveLength(1);
      });
    });

    // MUT-765: the accountant's setup actions while the customer has not claimed, and the claim code's wrong tries.
    describe('reissue, change of address and the claim code (MUT-765)', () => {
      const reissueAudit = (action: string) => (ctx: { organizationId: string }): AuditEventInput[] => [
        { organizationId: ctx.organizationId, actorType: 'USER', actorId: null, action, entityType: 'user', entityId: null, metadata: {}, requestId: null },
      ];
      const reissueInput = (accountantUserId: string, customerUserId: string, over: Record<string, unknown> = {}) => ({
        accountantUserId,
        customerUserId,
        setupLink: { tokenDigest: `r-${unique()}${unique()}`, expiresAt: at(60 * 24 * 14) },
        claimCodeDigestFor: (email: string) => `rc-${email}`,
        at: at(30),
        auditFor: reissueAudit('accountant.customer_link_reissued'),
        ...over,
      });

      it('makes a fresh link with a fresh code, cancels the old one and audits on the business profile', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const input = provisionInput(a.userId);
        const c = created(await store.provision.create(input));
        const next = reissueInput(a.userId, c.user.id);
        const r = await store.provision.reissue(next);
        expect(r).toMatchObject({ kind: 'issued', email: input.email, previousEmail: input.email });
        expect(await store.accountSetup.findByDigest(input.setupLink.tokenDigest)).toMatchObject({ cancelledAt: at(30) });
        expect(await store.provision.setupLinkOf(c.user.id)).toMatchObject({ tokenDigest: next.setupLink.tokenDigest, claimCodeDigest: `rc-${input.email}`, claimCodeAttempts: 0, mailStatus: 'PENDING' });
        expect((await store.audit.listByOrganization(c.organization.id, 50)).map((e) => e.action)).toContain('accountant.customer_link_reissued');
        // The link the account was created with is not a reissue.
        expect(await store.provision.countReissuesSince(c.user.id, at(0))).toBe(1);
        expect(await store.provision.countReissuesSince(c.user.id, at(31))).toBe(0);
      });

      it('moves the account to a new address, refuses one another account holds, and writes nothing then', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const c = created(await store.provision.create(provisionInput(a.userId)));
        const other = await store.users.create(userInput('taken'));
        const before = await store.provision.setupLinkOf(c.user.id);
        expect(await store.provision.reissue(reissueInput(a.userId, c.user.id, { email: other.user.email }))).toEqual({ kind: 'email_taken' });
        expect((await store.provision.setupLinkOf(c.user.id))?.tokenDigest).toBe(before?.tokenDigest);

        const fresh = `moved-${unique()}@cafe-${unique()}.ps`;
        const r = await store.provision.reissue(reissueInput(a.userId, c.user.id, { email: fresh, auditFor: reissueAudit('accountant.customer_email_changed') }));
        expect(r).toMatchObject({ kind: 'issued', email: fresh, previousEmail: c.user.email });
        expect((await store.users.getById(c.user.id))?.email).toBe(fresh);
        // The code is bound to the new address.
        expect((await store.provision.setupLinkOf(c.user.id))?.claimCodeDigest).toBe(`rc-${fresh}`);
        expect(await store.users.findByEmail(c.user.email)).toBeNull();
      });

      it('refuses another accountant, an account nobody provisioned, and a claimed customer', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const b = await accountant(store);
        const c = created(await store.provision.create(provisionInput(a.userId)));
        expect(await store.provision.reissue(reissueInput(b.userId, c.user.id))).toEqual({ kind: 'not_found' });
        const plain = await store.users.create(userInput('plain'));
        expect(await store.provision.reissue(reissueInput(a.userId, plain.user.id))).toEqual({ kind: 'not_found' });
        await store.users.setPassword(c.user.id, '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', at(40));
        expect(await store.provision.reissue(reissueInput(a.userId, c.user.id))).toEqual({ kind: 'claimed' });
      });

      it('MUT-2864: an operator lock never makes a claimed customer unclaimed again', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const input = provisionInput(a.userId);
        const claimed = created(await store.provision.create(input));
        const never = created(await store.provision.create(provisionInput(a.userId)));
        const redeemed = await store.accountSetup.redeem({ tokenDigest: input.setupLink.tokenDigest, passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', at: at(40), audit: [], terms: { version: '2026-10-19', locale: 'en', textSha256: 'a'.repeat(64), surface: 'portal', clientRelease: null }, termsAudit: [] });
        expect(redeemed?.id).toBe(claimed.user.id);
        for (const person of [claimed, never]) {
          await store.accountSetup.issue({ userId: person.user.id, tokenDigest: `l-${unique()}${unique()}`, purpose: 'RESET', at: at(41), expiresAt: at(5000), lock: true, audit: [] });
          expect((await store.users.getById(person.user.id))?.passwordHash).toBeNull();
        }

        expect(await store.provision.reissue(reissueInput(a.userId, claimed.user.id))).toEqual({ kind: 'claimed' });
        expect(await store.provision.reissue(reissueInput(a.userId, claimed.user.id, { email: 'moved-2864@example.ps' }))).toEqual({ kind: 'claimed' });
        expect((await store.users.getById(claimed.user.id))?.email).toBe(claimed.user.email);
        expect(await store.provision.unclaimedCustomerOf(a.userId, claimed.user.id)).toBeNull();
        expect(await store.provision.expireUnclaimed({ userId: claimed.user.id, provisionedBefore: at(5000), at: at(5000), audit: [] })).toBe(false);
        expect((await store.provision.listUnclaimed({ limit: 500 })).map((r) => r.userId)).not.toContain(claimed.user.id);
        // Every page of the sweep: a database reused by earlier runs holds more than one.
        const swept: Awaited<ReturnType<typeof store.provision.sweepRows>> = [];
        for (;;) {
          const last = swept.at(-1);
          const page = await store.provision.sweepRows({ limit: 500, ...(last ? { after: { provisionedAt: last.provisionedAt, userId: last.userId } } : {}) });
          swept.push(...page);
          if (page.length < 500) break;
        }
        expect(swept.map((r) => r.userId).filter((id) => [claimed.user.id, never.user.id].includes(id))).toEqual([never.user.id]);
        const rows = await store.provision.customersOf(a.userId, { limit: 10 });
        expect(rows.find((r) => r.userId === claimed.user.id)).toMatchObject({ claimed: true, marketingEmail: null });

        // A lock on an account nobody ever claimed changes nothing: it can still be set up.
        expect(rows.find((r) => r.userId === never.user.id)?.claimed).toBe(false);
        expect((await store.provision.unclaimedCustomerOf(a.userId, never.user.id))?.id).toBe(never.user.id);
        expect((await store.provision.reissue(reissueInput(a.userId, never.user.id))).kind).toBe('issued');
      });

      it('counts wrong claim codes up to five, then counts nothing; a link with no code counts nothing', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const input = provisionInput(a.userId);
        created(await store.provision.create(input));
        const tries: Array<number | null> = [];
        for (let i = 0; i < 6; i++) tries.push(await store.provision.failClaimCode(input.setupLink.tokenDigest));
        expect(tries).toEqual([1, 2, 3, 4, 5, null]);
        expect(await store.provision.claimOf(input.setupLink.tokenDigest)).toMatchObject({ claimCodeDigest: input.claimCodeDigest, claimCodeAttempts: 5 });
        expect(await store.provision.claimOf('no-such-digest')).toBeNull();
        expect(await store.provision.failClaimCode('no-such-digest')).toBeNull();
      });

      it('records the mail status of the link', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const input = provisionInput(a.userId);
        const c = created(await store.provision.create(input));
        await store.provision.setMailStatus(input.setupLink.tokenDigest, 'FAILED');
        expect((await store.provision.setupLinkOf(c.user.id))?.mailStatus).toBe('FAILED');
        await store.provision.setMailStatus(input.setupLink.tokenDigest, 'SENT');
        expect((await store.provision.setupLinkOf(c.user.id))?.mailStatus).toBe('SENT');
      });

      it('MUT-767: a reminder keeps the current code and its wrong tries on the fresh link', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const input = provisionInput(a.userId);
        const c = created(await store.provision.create(input));
        await store.provision.failClaimCode(input.setupLink.tokenDigest);
        const r = await store.provision.reissue({ ...reissueInput(a.userId, c.user.id), claimCodeDigestFor: null });
        expect(r.kind).toBe('issued');
        expect(await store.provision.setupLinkOf(c.user.id)).toMatchObject({ claimCodeDigest: input.claimCodeDigest, claimCodeAttempts: 1 });
      });

      it('MUT-2865: a reminder never makes a link without a code and never cancels an operator’s open link', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const input = provisionInput(a.userId);
        const c = created(await store.provision.create(input));
        await store.provision.failClaimCode(input.setupLink.tokenDigest);
        const operatorDigest = `o-${unique()}${unique()}`;
        await store.accountSetup.issue({ userId: c.user.id, tokenDigest: operatorDigest, purpose: 'SETUP', at: at(10), expiresAt: at(20), lock: false, audit: [] });

        const remind = (minute: number) => {
          const next = reissueInput(a.userId, c.user.id, { at: at(minute), claimCodeDigestFor: null });
          return store.provision.reissue(next);
        };
        expect(await remind(15)).toEqual({ kind: 'held' });
        expect(await store.accountSetup.findByDigest(operatorDigest)).toMatchObject({ cancelledAt: null, usedAt: null });
        expect(await store.provision.setupLinkOf(c.user.id)).toMatchObject({ tokenDigest: operatorDigest });

        // Once the operator's link is over, the accountant's last code and its wrong tries are back.
        expect((await remind(20)).kind).toBe('issued');
        expect(await store.provision.setupLinkOf(c.user.id)).toMatchObject({ claimCodeDigest: input.claimCodeDigest, claimCodeAttempts: 1 });
      });

      it('MUT-2865: no reminder after an operator lock or a locked code until the accountant makes a new one, nor while disabled or closing', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const c = created(await store.provision.create(provisionInput(a.userId)));
        const remind = (userId: string, minute: number) => store.provision.reissue(reissueInput(a.userId, userId, { at: at(minute), claimCodeDigestFor: null }));
        await store.accountSetup.issue({ userId: c.user.id, tokenDigest: `l-${unique()}${unique()}`, purpose: 'SETUP', at: at(10), expiresAt: at(20), lock: true, audit: [] });
        expect(await remind(c.user.id, 30)).toEqual({ kind: 'held' });

        expect((await store.provision.reissue(reissueInput(a.userId, c.user.id, { at: at(40), claimCodeDigestFor: () => 'code-after-the-lock' }))).kind).toBe('issued');
        expect((await remind(c.user.id, 41)).kind).toBe('issued');
        expect((await store.provision.setupLinkOf(c.user.id))?.claimCodeDigest).toBe('code-after-the-lock');

        // A reminder after a change of address carries the new address's code.
        expect((await store.provision.reissue(reissueInput(a.userId, c.user.id, { at: at(42), email: `moved-${unique()}@cafe-nour.ps` }))).kind).toBe('issued');
        const moved = await store.provision.setupLinkOf(c.user.id);
        expect((await remind(c.user.id, 43)).kind).toBe('issued');
        expect((await store.provision.setupLinkOf(c.user.id))?.claimCodeDigest).toBe(moved?.claimCodeDigest);

        // Locked by five wrong tries: the accountant makes a new code first.
        const open = (await store.provision.setupLinkOf(c.user.id))!.tokenDigest;
        for (let i = 0; i < 5; i++) await store.provision.failClaimCode(open);
        expect(await remind(c.user.id, 44)).toEqual({ kind: 'held' });
        expect((await store.provision.reissue(reissueInput(a.userId, c.user.id, { at: at(45) }))).kind).toBe('issued');

        await store.users.setStatus(c.user.id, 'DISABLED', at(50));
        expect(await remind(c.user.id, 51)).toEqual({ kind: 'held' });

        const closing = created(await store.provision.create(provisionInput(a.userId)));
        expect(await store.provision.expireUnclaimed({ userId: closing.user.id, provisionedBefore: at(5), at: at(50), audit: [] })).toBe(true);
        expect(await remind(closing.user.id, 51)).toEqual({ kind: 'held' });
      });

      it('MUT-767: pages unclaimed, not-closing accounts oldest first, reads reminder days, and expires only an old unclaimed one', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const old = created(await store.provision.create(provisionInput(a.userId, { at: at(10) })));
        const mid = created(await store.provision.create(provisionInput(a.userId, { at: at(20) })));
        const claimed = created(await store.provision.create(provisionInput(a.userId, { at: at(30) })));
        await store.users.setPassword(claimed.user.id, '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', at(40));

        const mine = (rows: Array<{ userId: string }>) => rows.map((r) => r.userId).filter((id) => [old.user.id, mid.user.id, claimed.user.id].includes(id));
        // Every page, oldest first: a database reused by earlier runs holds more unclaimed rows than one page.
        const sweepAll = async (): Promise<Awaited<ReturnType<typeof store.provision.sweepRows>>> => {
          const all: Awaited<ReturnType<typeof store.provision.sweepRows>> = [];
          for (;;) {
            const last = all.at(-1);
            const page = await store.provision.sweepRows({ limit: 500, ...(last ? { after: { provisionedAt: last.provisionedAt, userId: last.userId } } : {}) });
            all.push(...page);
            if (page.length < 500) return all;
          }
        };
        expect(mine(await sweepAll())).toEqual([old.user.id, mid.user.id]);
        const first = (await sweepAll()).find((r) => r.userId === old.user.id)!;
        expect(first).toMatchObject({ accountantUserId: a.userId, provisionedAt: at(10), locale: 'ar' });
        expect(mine(await store.provision.sweepRows({ limit: 500, after: { provisionedAt: at(10), userId: old.user.id } }))).toEqual([mid.user.id]);

        await store.audit.append({ organizationId: old.organization.id, actorType: 'SYSTEM', actorId: null, action: 'accountant.customer_reminded', entityType: 'user', entityId: old.user.id, metadata: { day: 3 }, requestId: null });
        expect((await store.provision.remindedStages([old.user.id, mid.user.id])).get(old.user.id)).toEqual([3]);
        expect((await store.provision.remindedStages([mid.user.id])).get(mid.user.id)).toBeUndefined();

        // Too young, or claimed: nothing. Old enough and unclaimed: closed with its grace over, links cancelled.
        expect(await store.provision.expireUnclaimed({ userId: mid.user.id, provisionedBefore: at(15), at: at(50), audit: [] })).toBe(false);
        expect(await store.provision.expireUnclaimed({ userId: claimed.user.id, provisionedBefore: at(50), at: at(50), audit: [] })).toBe(false);
        expect(await store.provision.expireUnclaimed({ userId: old.user.id, provisionedBefore: at(15), at: at(50), audit: [] })).toBe(true);
        expect((await store.users.getById(old.user.id))?.closure).toMatchObject({ requestedAt: at(10), deleteAfter: at(50) });
        expect((await store.provision.setupLinkOf(old.user.id)) && (await store.accountSetup.findByDigest((await store.provision.setupLinkOf(old.user.id))!.tokenDigest))?.cancelledAt).toEqual(at(50));
        expect(await store.provision.expireUnclaimed({ userId: old.user.id, provisionedBefore: at(15), at: at(51), audit: [] })).toBe(false);
        expect(mine(await sweepAll())).toEqual([mid.user.id]);
      });

      it('lists an accountant’s customers newest first, claimed or not, with the profile and the newest link', async () => {
        const store = await makeStore();
        const a = await accountant(store);
        const b = await accountant(store);
        const first = created(await store.provision.create(provisionInput(a.userId, { at: at(10) })));
        const second = created(await store.provision.create(provisionInput(a.userId, { at: at(20) })));
        created(await store.provision.create(provisionInput(b.userId, { at: at(15) })));
        await store.users.setPassword(first.user.id, '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', at(40));

        const rows = await store.provision.customersOf(a.userId, { limit: 10 });
        expect(rows.map((r) => r.userId)).toEqual([second.user.id, first.user.id]);
        expect(rows[0]).toMatchObject({ claimed: false, profile: { id: second.organization.id, name: 'Café Nour' }, link: { claimCodeAttempts: 0, mailStatus: 'PENDING', usedAt: null } });
        expect(rows[1]?.claimed).toBe(true);
        expect((await store.provision.customersOf(a.userId, { limit: 10, before: at(20) })).map((r) => r.userId)).toEqual([first.user.id]);
        expect(await store.provision.customersOf(a.userId, { limit: 1 })).toHaveLength(1);
      });
    });
    it('purging the accountant leaves the customer’s account with no accountant on record (MUT-333)', async () => {
      const store = await makeStore();
      const acct = await accountant(store);
      const input = provisionInput(acct.userId);
      const r = created(await store.provision.create(input));
      const session = await store.sessions.create({ userId: acct.userId, tokenDigest: `s-${unique()}`, kind: 'cookie', at: at(10), idleExpiresAt: at(40), absoluteExpiresAt: at(40), userAgent: null });
      expect(await store.users.requestClosure({ userId: acct.userId, at: at(10), deleteAfter: closureDeadline(at(10)), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] })).not.toBeNull();
      const due = new Date(closureDeadline(at(10)).getTime() + 60_000);
      expect(await store.accountPurge.claim(acct.userId, due)).not.toBeNull();
      expect(await store.accountPurge.purge(acct.userId, due)).not.toBeNull();
      expect(await store.provision.originOf(r.user.id)).toEqual({ accountantUserId: null, provisionedAt: input.at });
    });
  });
}
