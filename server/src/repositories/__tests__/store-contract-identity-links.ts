import { describe, expect, it } from 'vitest';
import { StateConflict } from '../memory.js';
import type { AuditEventInput, CreateSessionInput, IdentityProof, LedgerStore, RedeemSignupLinkInput } from '../ports.js';

/**
 * MUT-1753, MUT-2584 storage contract (ADR-782): a Barmajiyat connection is written with the session or the account it
 * belongs to, or not at all; a password reset takes away a connection made with the password in its own transaction.
 */
export function describeLedgerStoreIdentityLinksContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 26, 9, minute, 0));
  const digest = () => `${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);
  const HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA';
  const NEW_HASH = '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$bmV3';
  const TERMS = { version: '2026-10-19', locale: 'en' as const, textSha256: 'f'.repeat(64), surface: 'portal' as const, clientRelease: null };

  async function person(store: LedgerStore) {
    const { user, memberships } = await store.users.create({
      email: `p-${unique()}@firm.ps`, displayName: 'Nour', passwordHash: HASH, locale: 'en',
      personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0),
    });
    return { id: user.id, email: user.email, orgId: memberships[0]!.organizationId };
  }
  type Person = Awaited<ReturnType<typeof person>>;
  const audit = (p: { id: string; orgId: string }, action: string): AuditEventInput[] => [{ organizationId: p.orgId, actorType: 'USER', actorId: p.id, action, entityType: 'user', entityId: p.id, requestId: null }];
  const audited = async (store: LedgerStore, orgId: string, action: string) => (await store.audit.list(orgId, { action }, { limit: 10, cursor: null })).items.length;
  const session = (p: Person, uid: string, over: Partial<CreateSessionInput> = {}, proof: IdentityProof = 'PASSWORD'): CreateSessionInput => ({
    userId: p.id, tokenDigest: digest(), kind: 'cookie', at: at(1), idleExpiresAt: at(50), absoluteExpiresAt: at(59), userAgent: null, verifiedPasswordHash: HASH,
    identityLink: { uid, proof, audit: audit(p, 'user.identity_linked') }, ...over,
  });
  const live = (store: LedgerStore, p: Person) => store.sessions.countLiveForUser(p.id, at(2));

  describe(`${name} LedgerStore Barmajiyat connection contract (MUT-1753, MUT-2584)`, () => {
    it('a session writes its connection and audit with it, and says it is new', async () => {
      const store = await makeStore();
      const p = await person(store);
      const uid = `uid-${unique()}`;
      expect((await store.sessions.create(session(p, uid))).identityLinked).toBe(true);
      expect(await store.barmajiyatIdentities.findByUid(uid)).toMatchObject({ userId: p.id, proof: 'PASSWORD', linkedAt: at(1) });
      expect(await audited(store, p.orgId, 'user.identity_linked')).toBe(1);
      // The same pair again signs in and changes nothing.
      const again = await store.sessions.create(session(p, uid, { at: at(2) }, 'EMAIL'));
      expect(again.identityLinked).toBeUndefined();
      expect(await store.barmajiyatIdentities.findByUid(uid)).toMatchObject({ proof: 'PASSWORD', linkedAt: at(1) });
      expect(await audited(store, p.orgId, 'user.identity_linked')).toBe(1);
    });

    it('a changed password writes neither', async () => {
      const store = await makeStore();
      const p = await person(store);
      const uid = `uid-${unique()}`;
      await expect(store.sessions.create(session(p, uid, { verifiedPasswordHash: NEW_HASH }))).rejects.toMatchObject({ entity: 'user', reason: 'CREDENTIAL_CHANGED' });
      expect(await store.barmajiyatIdentities.findByUid(uid)).toBeNull();
      expect(await live(store, p)).toBe(0);
    });

    it('a uid or a person connected elsewhere refuses the session too', async () => {
      const store = await makeStore();
      const [a, b] = [await person(store), await person(store)];
      const uid = `uid-${unique()}`;
      await store.sessions.create(session(a, uid));
      const taken = store.sessions.create(session(b, uid));
      await expect(taken).rejects.toBeInstanceOf(StateConflict);
      await expect(taken).rejects.toMatchObject({ entity: 'barmajiyat_identity', reason: 'UID_TAKEN' });
      expect(await live(store, b)).toBe(0);
      expect(await audited(store, b.orgId, 'user.identity_linked')).toBe(0);
      await expect(store.sessions.create(session(a, `uid-${unique()}`))).rejects.toMatchObject({ entity: 'barmajiyat_identity', reason: 'USER_LINKED' });
      expect(await live(store, a)).toBe(1);
    });

    it('at once: two people on one uid, one wins and the other is a conflict, never another error', async () => {
      const store = await makeStore();
      for (let round = 0; round < 5; round++) {
        const people = [await person(store), await person(store), await person(store)];
        const uid = `uid-${unique()}`;
        const results = await Promise.allSettled(people.map((p) => store.sessions.create(session(p, uid))));
        expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
        for (const r of results) if (r.status === 'rejected') expect(r.reason).toMatchObject({ entity: 'barmajiyat_identity', reason: 'UID_TAKEN' });
      }
    });

    it('at once: link() on one uid answers UID_TAKEN to the loser', async () => {
      const store = await makeStore();
      for (let round = 0; round < 5; round++) {
        const [a, b] = [await person(store), await person(store)];
        const uid = `uid-${unique()}`;
        const results = await Promise.all([a, b].map((p) => store.barmajiyatIdentities.link({ uid, userId: p.id, proof: 'OPERATOR', at: at(1), audit: [] })));
        expect(results.map((r) => (r.linked ? 'linked' : r.reason)).sort()).toEqual(['UID_TAKEN', 'linked']);
      }
    });

    it('at once, from open sessions: one uid goes to one person, one person gets one uid, and a session that ends meanwhile gets none', async () => {
      const store = await makeStore();
      const opened = async () => {
        const p = await person(store);
        const s = await store.sessions.create({ ...session(p, ''), identityLink: undefined } as never);
        return { p, link: (uid: string) => store.barmajiyatIdentities.link({ uid, userId: p.id, proof: 'PASSWORD', at: at(1), audit: audit(p, 'user.identity_linked'), session: { id: s.id, passwordHash: HASH } }), end: () => store.sessions.revoke(s.id, 'SIGNED_OUT' as never, at(1)) };
      };
      const said = (r: Awaited<ReturnType<LedgerStore['barmajiyatIdentities']['link']>>) => (r.linked ? 'linked' : r.reason);
      for (let round = 0; round < 5; round++) {
        const [a, b, c, d] = [await opened(), await opened(), await opened(), await opened()];
        const uid = `uid-${unique()}`;
        expect((await Promise.all([a.link(uid), b.link(uid)])).map(said).sort()).toEqual(['UID_TAKEN', 'linked']);
        expect((await Promise.all([c.link(`${uid}-1`), c.link(`${uid}-2`)])).map(said).sort()).toEqual(['USER_LINKED', 'linked']);
        expect(await audited(store, c.p.orgId, 'user.identity_linked')).toBe(1);
        const [linked] = await Promise.allSettled([d.link(`${uid}-3`), d.end()]);
        const kept = await store.barmajiyatIdentities.findByUser(d.p.id);
        if (linked!.status === 'rejected') expect([linked!.reason.reason, kept]).toEqual(['CREDENTIAL_CHANGED', null]);
        else expect(kept?.uid).toBe(`${uid}-3`);
      }
    });

    it('from an open session: refused once the session ended, the password changed or the person is an operator', async () => {
      const store = await makeStore();
      const uid = () => `uid-${unique()}`;
      const p = await person(store);
      const open = await store.sessions.create(session(p, uid()));
      await store.barmajiyatIdentities.unlink({ userId: p.id, at: at(1), audit: [] });
      const passwordHash = (await store.users.getById(p.id))!.passwordHash;
      const link = (s: { id: string; passwordHash: string | null }) => store.barmajiyatIdentities.link({ uid: uid(), userId: p.id, proof: 'EMAIL', at: at(1), audit: [], session: s });
      await expect(link({ id: open.id, passwordHash: 'another' })).rejects.toMatchObject({ reason: 'CREDENTIAL_CHANGED' });
      await store.sessions.revoke(open.id, 'SIGNED_OUT' as never, at(1));
      await expect(link({ id: open.id, passwordHash })).rejects.toMatchObject({ reason: 'CREDENTIAL_CHANGED' });
      expect(await store.barmajiyatIdentities.findByUser(p.id)).toBeNull();
      const live = await store.sessions.create({ ...session(p, uid()), identityLink: undefined } as never);
      expect(await link({ id: live.id, passwordHash })).toMatchObject({ linked: true, created: true });
    });

    async function signup(store: LedgerStore, uid: string, over: Partial<RedeemSignupLinkInput> = {}) {
      const email = `s-${unique()}@studio.example`;
      const link = await store.accountSetup.issueSignup({ email, locale: 'en', domainClass: 'BUSINESS', domainReasons: [], tokenDigest: digest(), at: at(1), expiresAt: at(50) });
      const redeem = () => store.accountSetup.redeemSignup({
        tokenDigest: link.tokenDigest, passwordHash: HASH, passwordChosen: false, at: at(2), displayName: 'Rana',
        personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
        status: 'ACTIVE', review: null, trialStartsAt: at(2), auditFor: () => [], identityLink: { uid, proof: 'EMAIL' }, ...over,
      });
      return { email, link, redeem };
    }

    it('a new account and its connection are written together', async () => {
      const store = await makeStore();
      const uid = `uid-${unique()}`;
      const s = await signup(store, uid);
      const made = await s.redeem();
      expect(await store.barmajiyatIdentities.findByUid(uid)).toMatchObject({ userId: made!.user.id, proof: 'EMAIL', linkedAt: at(2) });
    });

    it('a uid already connected makes no account and leaves the link unused', async () => {
      const store = await makeStore();
      const p = await person(store);
      const uid = `uid-${unique()}`;
      await store.barmajiyatIdentities.link({ uid, userId: p.id, proof: 'OPERATOR', at: at(1), audit: [] });
      const s = await signup(store, uid);
      await expect(s.redeem()).rejects.toMatchObject({ entity: 'barmajiyat_identity', reason: 'UID_TAKEN' });
      expect(await store.users.findByEmail(s.email)).toBeNull();
      expect((await store.accountSetup.findByDigest(s.link.tokenDigest))?.usedAt).toBeNull();
    });

    it('at once: two accounts on one uid, one is made', async () => {
      const store = await makeStore();
      const uid = `uid-${unique()}`;
      const asks = [await signup(store, uid), await signup(store, uid)];
      const results = await Promise.allSettled(asks.map((s) => s.redeem()));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { entity: 'barmajiyat_identity', reason: 'UID_TAKEN' } });
      expect((await Promise.all(asks.map((s) => store.users.findByEmail(s.email)))).filter(Boolean)).toHaveLength(1);
    });

    async function reset(store: LedgerStore, p: Person, minute = 3, link?: string) {
      const issued = link ? { tokenDigest: link } : await store.accountSetup.issue({ userId: p.id, tokenDigest: digest(), purpose: 'RESET', at: at(1), expiresAt: at(50), lock: false, audit: [] });
      return store.accountSetup.redeem({ tokenDigest: issued.tokenDigest, passwordHash: NEW_HASH, at: at(minute), audit: [], terms: TERMS, termsAudit: [], unlinkAudit: audit(p, 'user.identity_unlinked') });
    }

    it('a reset removes a connection made with the password, once, and audits it', async () => {
      const store = await makeStore();
      const p = await person(store);
      const uid = `uid-${unique()}`;
      await store.sessions.create(session(p, uid));
      expect((await reset(store, p))!.identityUnlinked).toBe(true);
      expect(await store.barmajiyatIdentities.findByUser(p.id)).toBeNull();
      expect(await live(store, p)).toBe(0);
      expect(await audited(store, p.orgId, 'user.identity_unlinked')).toBe(1);
      expect((await reset(store, p))!.identityUnlinked).toBeUndefined();
      expect(await audited(store, p.orgId, 'user.identity_unlinked')).toBe(1);
      // The same Barmajiyat account can be connected again.
      expect((await store.sessions.create(session(p, uid, { verifiedPasswordHash: NEW_HASH }))).identityLinked).toBe(true);
    });

    it.each([['EMAIL'], ['OPERATOR']] as const)('a reset keeps a connection proved by %s', async (proof) => {
      const store = await makeStore();
      const p = await person(store);
      await store.barmajiyatIdentities.link({ uid: `uid-${unique()}`, userId: p.id, proof, at: at(1), audit: [] });
      expect((await reset(store, p))!.identityUnlinked).toBeUndefined();
      expect(await store.barmajiyatIdentities.findByUser(p.id)).not.toBeNull();
      expect(await audited(store, p.orgId, 'user.identity_unlinked')).toBe(0);
    });

    it('a refused reset keeps the connection', async () => {
      const store = await makeStore();
      const p = await person(store);
      await store.sessions.create(session(p, `uid-${unique()}`));
      expect(await reset(store, p, 55)).toBeNull();
      expect(await store.barmajiyatIdentities.findByUser(p.id)).not.toBeNull();
    });

    it('a reset and a connection at once never leave a connection made with the old password', async () => {
      const store = await makeStore();
      for (let round = 0; round < 8; round++) {
        const p = await person(store);
        const issued = await store.accountSetup.issue({ userId: p.id, tokenDigest: digest(), purpose: 'RESET', at: at(1), expiresAt: at(50), lock: false, audit: [] });
        const [connected, done] = await Promise.allSettled([store.sessions.create(session(p, `uid-${unique()}`)), reset(store, p, 3, issued.tokenDigest)]);
        expect(done.status).toBe('fulfilled');
        if (connected.status === 'rejected') expect(connected.reason).toMatchObject({ reason: 'CREDENTIAL_CHANGED' });
        expect(await store.barmajiyatIdentities.findByUser(p.id)).toBeNull();
        expect(await live(store, p)).toBe(0);
      }
    });

    it('unlink removes one person’s connection with its audit, and answers null when there is none', async () => {
      const store = await makeStore();
      const [p, other] = [await person(store), await person(store)];
      for (const x of [p, other]) await store.barmajiyatIdentities.link({ uid: `uid-${unique()}`, userId: x.id, proof: 'EMAIL', at: at(1), audit: [] });
      expect(await store.barmajiyatIdentities.unlink({ userId: p.id, at: at(2), audit: audit(p, 'user.identity_unlinked') })).toMatchObject({ userId: p.id, proof: 'EMAIL' });
      expect(await store.barmajiyatIdentities.findByUser(p.id)).toBeNull();
      expect(await store.barmajiyatIdentities.findByUser(other.id)).not.toBeNull();
      expect(await store.barmajiyatIdentities.unlink({ userId: p.id, at: at(3), audit: audit(p, 'user.identity_unlinked') })).toBeNull();
      expect(await audited(store, p.orgId, 'user.identity_unlinked')).toBe(1);
    });

    it('a declined sign-up takes its connection with it', async () => {
      const store = await makeStore();
      const uid = `uid-${unique()}`;
      const s = await signup(store, uid, { status: 'PENDING_REVIEW', trialStartsAt: null, review: { domain: 'gmail.com', classification: 'WEBMAIL', reasons: ['webmail'] } });
      const made = await s.redeem();
      expect(await store.signupReviews.decline({ userId: made!.user.id, at: at(3), decidedBy: 'op' })).toMatchObject({ kind: 'declined' });
      expect(await store.barmajiyatIdentities.findByUid(uid)).toBeNull();
    });

    it('a sign-in challenge carries the waiting connection', async () => {
      const store = await makeStore();
      const p = await person(store);
      const tokenDigest = digest();
      const firstStep = { method: 'identity' as const, identityPasskey: true as const, identityLink: { uid: `uid-${unique()}`, proof: 'PASSWORD' as const } };
      await store.twoFactor.createChallenge({ userId: p.id, tokenDigest, purpose: 'sign_in', method: 'totp', sessionKind: 'cookie', firstStep, at: at(1), expiresAt: at(11) });
      expect((await store.twoFactor.findChallenge(tokenDigest, at(2)))!.firstStep).toEqual(firstStep);
    });
  });
}
