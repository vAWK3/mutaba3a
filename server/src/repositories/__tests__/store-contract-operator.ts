import { describe, expect, it } from 'vitest';
import type { AuditEventInput, CreateUserInput, LedgerStore, OperatorAccountCursor } from '../ports.js';

/**
 * MUT-459 storage contract (ADR-212): the operator mark on a person, a session's passkey step-up, and the step-up
 * challenge bound to one person. A change audits in its own transaction; a call that changes nothing writes no audit
 * row. A step-up never touches credentialsVerifiedAt (it guards the password-change revocation, MUT-238). Run against
 * the memory store and Postgres.
 */
export function describeLedgerStoreOperatorContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 9, 27, 9, minute, 0));
  const userInput = (): CreateUserInput => ({
    email: `operator-${unique()}@studio.ps`,
    displayName: 'Basel Sader',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: at(0),
  });
  const audit = (organizationId: string, userId: string, action: string): AuditEventInput => ({
    organizationId,
    actorType: 'ADMIN',
    actorId: null,
    action,
    entityType: 'user',
    entityId: userId,
    requestId: 'req-mut459',
  });
  const operatorAudit = async (store: LedgerStore, organizationId: string) =>
    (await store.audit.list(organizationId, {}, { limit: 50, cursor: null })).items.filter((e) => e.action.startsWith('user.operator_')).map((e) => e.action);
  const session = async (store: LedgerStore, userId: string) =>
    store.sessions.create({ userId, tokenDigest: `digest-${unique()}`, kind: 'cookie', at: at(1), idleExpiresAt: at(50), absoluteExpiresAt: at(59), userAgent: null });

  describe(`${name} LedgerStore operator contract (MUT-459)`, () => {
    it('a person is no operator until marked; marking audits once and marking again changes nothing', async () => {
      const store = await makeStore();
      const { user, personalOrganization: personal } = await store.users.create(userInput());
      expect((await store.users.getById(user.id))?.operatorAt).toBeNull();

      const first = await store.users.setOperator({ userId: user.id, operator: true, at: at(2), audit: [audit(personal.id, user.id, 'user.operator_granted')] });
      expect(first).toMatchObject({ changed: true, user: { id: user.id, operatorAt: at(2) } });
      const again = await store.users.setOperator({ userId: user.id, operator: true, at: at(3), audit: [audit(personal.id, user.id, 'user.operator_granted')] });
      expect(again).toMatchObject({ changed: false, user: { operatorAt: at(2) } });
      expect(await operatorAudit(store, personal.id)).toEqual(['user.operator_granted']);
    });

    it('unmarking clears the mark once; unmarking a non-operator changes and audits nothing', async () => {
      const store = await makeStore();
      const { user, personalOrganization: personal } = await store.users.create(userInput());
      const none = await store.users.setOperator({ userId: user.id, operator: false, at: at(1), audit: [audit(personal.id, user.id, 'user.operator_revoked')] });
      expect(none).toMatchObject({ changed: false, user: { operatorAt: null } });

      await store.users.setOperator({ userId: user.id, operator: true, at: at(2), audit: [] });
      const revoked = await store.users.setOperator({ userId: user.id, operator: false, at: at(3), audit: [audit(personal.id, user.id, 'user.operator_revoked')] });
      expect(revoked).toMatchObject({ changed: true, user: { operatorAt: null } });
      expect(await operatorAudit(store, personal.id)).toEqual(['user.operator_revoked']);
    });

    it('answers null for an unknown person and stores nothing', async () => {
      const store = await makeStore();
      expect(await store.users.setOperator({ userId: '00000000-0000-4000-8000-000000000459', operator: true, at: at(1), audit: [] })).toBeNull();
    });

    it('a step-up stamps stepUpAt on a live session and leaves credentialsVerifiedAt alone', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const s = await session(store, user.id);
      expect(s.stepUpAt).toBeNull();

      expect(await store.sessions.markStepUp(s.id, at(5))).toBe(true);
      const after = await store.sessions.findByDigest(s.tokenDigest);
      expect(after).toMatchObject({ stepUpAt: at(5), credentialsVerifiedAt: at(1) });
    });

    it('a step-up on a revoked session changes nothing (a revoked session stays revoked)', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const s = await session(store, user.id);
      await store.sessions.revoke(s.id, 'password_changed', at(3));

      expect(await store.sessions.markStepUp(s.id, at(5))).toBe(false);
      expect(await store.sessions.findByDigest(s.tokenDigest)).toMatchObject({ stepUpAt: null, revokedReason: 'password_changed' });
    });

    it('MUT-461: counts a person\'s live sessions only (not revoked, not idle- or absolutely expired, not someone else\'s)', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const other = await store.users.create(userInput());
      expect(await store.sessions.countLiveForUser(user.id, at(2))).toBe(0);
      await session(store, user.id);
      await session(store, other.user.id);
      const revoked = await session(store, user.id);
      await store.sessions.revoke(revoked.id, 'operator', at(2));
      await store.sessions.create({ userId: user.id, tokenDigest: `digest-${unique()}`, kind: 'device', at: at(1), idleExpiresAt: at(10), absoluteExpiresAt: at(59), userAgent: null });

      expect(await store.sessions.countLiveForUser(user.id, at(5))).toBe(2);
      // At minute 10 the device session's idle deadline has passed; at 59 every absolute one has.
      expect(await store.sessions.countLiveForUser(user.id, at(10))).toBe(1);
      expect(await store.sessions.countLiveForUser(user.id, at(59))).toBe(0);
    });

    it('a step-up challenge is bound to its person: only that person, with that purpose, once', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const other = await store.users.create(userInput());
      const { id } = await store.passkeys.createChallenge({ challenge: 's1', purpose: 'step_up', userId: user.id, at: at(0), expiresAt: at(5) });

      expect(await store.passkeys.consumeChallenge(id, 'authentication', null, at(1))).toBeNull();
      expect(await store.passkeys.consumeChallenge(id, 'step_up', other.user.id, at(1))).toBeNull();
      expect(await store.passkeys.consumeChallenge(id, 'step_up', user.id, at(1))).toEqual({ challenge: 's1' });
      expect(await store.passkeys.consumeChallenge(id, 'step_up', user.id, at(1))).toBeNull();

      const sign = await store.passkeys.createChallenge({ challenge: 'a1', purpose: 'authentication', userId: null, at: at(0), expiresAt: at(5) });
      expect(await store.passkeys.consumeChallenge(sign.id, 'step_up', user.id, at(1))).toBeNull();
    });

    it('an expired step-up challenge is refused, and a creation challenge never passes as a step-up', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const late = await store.passkeys.createChallenge({ challenge: 's2', purpose: 'step_up', userId: user.id, at: at(0), expiresAt: at(5) });
      expect(await store.passkeys.consumeChallenge(late.id, 'step_up', user.id, at(5))).toBeNull();
      const creation = await store.passkeys.createChallenge({ challenge: 'c1', purpose: 'creation', userId: user.id, at: at(0), expiresAt: at(5) });
      expect(await store.passkeys.consumeChallenge(creation.id, 'step_up', user.id, at(1))).toBeNull();
      expect(await store.passkeys.consumeChallenge(creation.id, 'creation', user.id, at(1))).toEqual({ challenge: 'c1' });
    });

    it('a passkey sign-in session starts stepped up; a password one does not; a password-change rotation drops the stamp', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const passkey = await store.passkeys.create({ userId: user.id, credentialId: `cred-${unique()}`, publicKey: new Uint8Array([1]), signCount: 0, transports: [], deviceType: 'multiDevice', backedUp: true, aaguid: '00000000-0000-0000-0000-000000000000', name: 'Key', at: at(0), limit: 10, audit: [] });
      const byPasskey = await store.sessions.create({ userId: user.id, tokenDigest: `digest-${unique()}`, kind: 'cookie', at: at(1), idleExpiresAt: at(50), absoluteExpiresAt: at(59), userAgent: null, passkeyId: passkey.id });
      expect(byPasskey.stepUpAt).toEqual(at(1));
      expect((await session(store, user.id)).stepUpAt).toBeNull();

      const rotatedDigest = `digest-${unique()}`;
      await store.users.changePassword({ userId: user.id, passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$bmV3', verifiedPasswordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', exceptSessionId: byPasskey.id, rotation: { tokenDigest: rotatedDigest, idleMs: 60 * 60_000 }, at: at(12), audit: [] });
      expect(await store.sessions.findByDigest(rotatedDigest)).toMatchObject({ passkeyId: passkey.id, stepUpAt: null });
    });

    it('remove with keepOne never takes the last passkey, even when two removals race', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const key = () => store.passkeys.create({ userId: user.id, credentialId: `cred-${unique()}`, publicKey: new Uint8Array([1]), signCount: 0, transports: [], deviceType: 'multiDevice', backedUp: true, aaguid: '00000000-0000-0000-0000-000000000000', name: 'Key', at: at(0), limit: 10, audit: [] });
      const [a, b] = [await key(), await key()];
      const s = await session(store, user.id);
      const results = await Promise.allSettled([a, b].map((p) => store.passkeys.remove({ userId: user.id, id: p.id, exceptSessionId: s.id, at: at(2), audit: [], keepOne: true })));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.filter((r) => r.status === 'rejected').map((r) => ((r as PromiseRejectedResult).reason as { reason?: string }).reason)).toEqual(['LAST_PASSKEY']);
      expect(await store.passkeys.listByUser(user.id)).toHaveLength(1);
    });

    it('a password change that keeps its session also drops the stamp (re-review C)', async () => {
      const store = await makeStore();
      const { user } = await store.users.create(userInput());
      const s = await session(store, user.id);
      await store.sessions.markStepUp(s.id, at(2));
      await store.users.changePassword({ userId: user.id, passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$bmV3', verifiedPasswordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', exceptSessionId: s.id, at: at(3), audit: [] });
      expect(await store.sessions.findByDigest(s.tokenDigest)).toMatchObject({ stepUpAt: null, revokedAt: null });
    });
  });

  /**
   * MUT-527: the operator's list of every account, newest sign-in first (never signed in last), then newest created,
   * then id. Users are not scoped, so on a shared database each case filters by its own unique marker (`q`).
   */
  describe(`${name} LedgerStore operator account list (MUT-527)`, () => {
    const marked = (marker: string, local: string, displayName = 'Basel Sader', minute = 0): CreateUserInput => ({
      ...userInput(),
      email: `${local}-${marker}@studio.ps`,
      displayName,
      at: at(minute),
    });

    it('orders by last sign-in (never last), then newest created, and carries the features that are on', async () => {
      const store = await makeStore();
      const marker = unique();
      const never = (await store.users.create(marked(marker, 'never', 'Never', 1))).user;
      const neverNewer = (await store.users.create(marked(marker, 'never-newer', 'Never newer', 2))).user;
      const early = (await store.users.create(marked(marker, 'early', 'Early', 3))).user;
      const late = (await store.users.create(marked(marker, 'late', 'Late', 4))).user;
      await store.users.recordSignIn(early.id, at(10));
      await store.users.recordSignIn(late.id, at(20));
      await store.features.grant({ userId: late.id, feature: 'invoicing', grantedBy: 'admin', at: at(5), audit: [] });
      await store.features.grant({ userId: late.id, feature: 'agent_access', grantedBy: 'admin', at: at(5), audit: [] });
      await store.features.grant({ userId: early.id, feature: 'agent_access', grantedBy: 'admin', at: at(5), audit: [] });
      await store.features.revoke({ userId: early.id, feature: 'agent_access', at: at(6), audit: [] });

      const page = await store.users.listForOperator({ q: marker, limit: 10, cursor: null });
      expect(page.items.map((i) => i.user.id)).toEqual([late.id, early.id, neverNewer.id, never.id]);
      expect(page.items.map((i) => i.features)).toEqual([['agent_access', 'invoicing'], [], [], []]);
      expect(page.items[0]!.user).toMatchObject({ email: `late-${marker}@studio.ps`, lastSignInAt: at(20), operatorAt: null });
      expect(page.nextCursor).toBeNull();
    });

    it('pages with a cursor across signed-in and never-signed-in rows, each row once', async () => {
      const store = await makeStore();
      const marker = unique();
      const ids: string[] = [];
      for (let i = 0; i < 5; i++) ids.push((await store.users.create(marked(marker, `p${i}`, `P${i}`, i))).user.id);
      await store.users.recordSignIn(ids[0]!, at(30));
      await store.users.recordSignIn(ids[1]!, at(30));
      const seen: string[] = [];
      let cursor: OperatorAccountCursor | null = null;
      let pages = 0;
      do {
        const page: Awaited<ReturnType<LedgerStore['users']['listForOperator']>> = await store.users.listForOperator({ q: marker, limit: 2, cursor });
        expect(page.items.length).toBeLessThanOrEqual(2);
        seen.push(...page.items.map((i) => i.user.id));
        cursor = page.nextCursor;
        pages++;
      } while (cursor && pages < 10);
      // The same sign-in instant: the newer account comes first.
      expect(seen).toEqual([ids[1], ids[0], ids[4], ids[3], ids[2]]);
      expect(pages).toBe(3);
    });

    it('MUT-757: pilot keeps only accounts with a pilot grant (ended and revoked too), with each grant and its accountant, and pages exactly', async () => {
      const store = await makeStore();
      const marker = unique();
      const accountant = (await store.users.create(marked(marker, 'accountant', 'Nasser', 0))).user;
      const testers: string[] = [];
      for (let i = 0; i < 3; i++) testers.push((await store.users.create(marked(marker, `tester${i}`, `Tester ${i}`, i + 1))).user.id);
      const plain = (await store.users.create(marked(marker, 'plain', 'Plain', 5))).user;
      const base = { organizationId: null, tier: 'BUSINESS' as const, reason: 'pilot', grantedBy: 'admin', audit: [] };
      await store.billing.createGrant({ id: crypto.randomUUID(), userId: testers[0]!, ...base, at: at(6), expiresAt: at(50), cohort: 'dec-2026', referredByUserId: accountant.id });
      const revoked = await store.billing.createGrant({ id: crypto.randomUUID(), userId: testers[1]!, ...base, at: at(6), expiresAt: at(50), cohort: 'dec-2026' });
      await store.billing.revokeGrant(revoked.id, at(7), []);
      await store.billing.createGrant({ id: crypto.randomUUID(), userId: testers[2]!, ...base, at: at(6), expiresAt: at(8), cohort: 'nov-2026' });
      await store.billing.createGrant({ id: crypto.randomUUID(), userId: plain.id, ...base, at: at(6), expiresAt: null });
      await store.billing.createGrant({ id: crypto.randomUUID(), userId: accountant.id, ...base, tier: 'ACCOUNTANT', at: at(6), expiresAt: at(50) });

      const all = await store.users.listForOperator({ q: marker, limit: 10, cursor: null, pilot: true });
      expect(all.items.map((i) => i.user.id)).toEqual([testers[2], testers[1], testers[0]]);
      expect(all.items[2]!.pilotGrants).toEqual([{ cohort: 'dec-2026', createdAt: at(6), expiresAt: at(50), revokedAt: null, referredBy: { id: accountant.id, email: accountant.email, displayName: 'Nasser' } }]);
      expect(all.items[1]!.pilotGrants[0]).toMatchObject({ revokedAt: at(7), referredBy: null });

      const seen: string[] = [];
      let cursor: OperatorAccountCursor | null = null;
      do {
        const page: Awaited<ReturnType<LedgerStore['users']['listForOperator']>> = await store.users.listForOperator({ q: marker, limit: 2, cursor, pilot: true });
        seen.push(...page.items.map((i) => i.user.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toEqual([testers[2], testers[1], testers[0]]);

      const everyone = await store.users.listForOperator({ q: marker, limit: 10, cursor: null });
      expect(everyone.items).toHaveLength(5);
      expect(everyone.items.find((i) => i.user.id === plain.id)!.pilotGrants).toEqual([]);
      expect(everyone.items.find((i) => i.user.id === accountant.id)!.pilotGrants).toEqual([]);
    });

    it('q matches any part of the email or the display name, ignoring case; wildcards are plain text', async () => {
      const store = await makeStore();
      const marker = unique();
      const byEmail = (await store.users.create(marked(marker, 'basel', 'Someone'))).user;
      const byName = (await store.users.create(marked(marker, 'other', `Rana BASEL ${marker}`))).user;
      await store.users.create(marked(marker, 'nobody', 'Nobody'));
      const ids = async (q: string) => (await store.users.listForOperator({ q, limit: 50, cursor: null })).items.map((i) => i.user.id).sort();
      expect(await ids(`basel-${marker}`)).toEqual([byEmail.id]);
      expect(await ids(`basel ${marker.toUpperCase()}`)).toEqual([byName.id]);
      // Scoped by the marker: a bare 'BaSeL' matches every Basel in the shared database, and the 50-row page
      // can then miss these two when other files have created many (a flake under the parallel suite).
      expect(await ids(`BaSeL-${marker}`)).toEqual([byEmail.id]);
      expect(await ids(`rAnA bAsEl`)).toContain(byName.id);
      expect(await ids(`${marker}%`)).toEqual([]);
      expect(await ids(`${marker}_`)).toEqual([]);
      // ...and a literal one still matches itself.
      const literal = (await store.users.create(marked(marker, 'literal', `50%_off\\ ${marker}`))).user;
      expect(await ids(`50%_off\\ ${marker}`)).toEqual([literal.id]);
    });

    it('MUT-2266/2268: a SIGNUP link keeps its acquisition, the redeem copies it to the account, and the leads read finds it', async () => {
      const store = await makeStore();
      const acquisition = { from: 'tool', tool: 'vat', lang: 'ar', ref_kind: 'ai', ai_source: 'chatgpt' } as const;
      const email = `lead-${unique()}@studio.ps`;
      const tokenDigest = `digest-${unique()}`;
      const link = await store.accountSetup.issueSignup({ email, locale: 'ar', domainClass: 'BUSINESS', domainReasons: [], tokenDigest, at: at(0), expiresAt: at(59), acquisition });
      expect(link.acquisition).toEqual(acquisition);
      const created = await store.accountSetup.redeemSignup({
        tokenDigest,
        passwordHash: 'h',
        at: at(1),
        displayName: 'Lead',
        personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        status: 'ACTIVE',
        review: null,
        trialStartsAt: null,
        auditFor: () => [],
      });
      const userId = created!.user.id;
      expect(await store.users.siteAcquisitionOf(userId)).toEqual(acquisition);
      const plain = (await store.users.create(userInput())).user;
      expect(await store.users.siteAcquisitionOf(plain.id)).toBeNull();
      const since = await store.users.siteSignupsSince(at(0));
      expect(since.find((r) => r.userId === userId)).toEqual({ userId, acquisition, paying: false });
      expect(since.some((r) => r.userId === plain.id)).toBe(false);
      expect((await store.users.siteSignupsSince(at(2))).some((r) => r.userId === userId)).toBe(false);
    });
  });
}
