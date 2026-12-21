import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertReadOnly } from '../census/core.js';
import { createIdentityApi, emptyManifest, safeCode, type IdentityApi, type IdentityUser } from '../account-transfer/identity-api.js';
import { planTransfer, TRANSFER_QUERIES, type TransferPerson } from '../account-transfer/plan.js';
import { buildVerifyReport, runImport, runLink, runRollback, VERIFY_QUERIES, type LinkWriter } from '../account-transfer/steps.js';

const NOW = new Date('2026-12-22T09:00:00Z');
const person = (n: number, over: Partial<TransferPerson> = {}): TransferPerson => ({
  userId: `u${n}`, email: `p${n}@example.test`, displayName: `Person ${n}`, status: 'ACTIVE', emailVerified: true, hasPassword: true,
  passwordChosen: true, passkeys: 0, twoFactor: null, isOperator: false, provisioned: false, ...over,
});
const census = {
  orgs: [
    { organizationId: 'b1', profileType: 'BUSINESS', ownerUserId: 'u1', personalOwnerUserId: null, memberSynced: false, firmEnabled: false },
    { organizationId: 'pp1', profileType: 'PERSONAL', ownerUserId: null, personalOwnerUserId: 'u1', memberSynced: false, firmEnabled: false },
    { organizationId: 'pp2', profileType: 'PERSONAL', ownerUserId: null, personalOwnerUserId: 'u2', memberSynced: false, firmEnabled: false },
  ],
  memberships: [
    { userId: 'u1', organizationId: 'b1', role: 'OWNER' }, { userId: 'u3', organizationId: 'b1', role: 'MEMBER' },
    { userId: 'u1', organizationId: 'pp1', role: 'OWNER' }, { userId: 'u2', organizationId: 'pp2', role: 'OWNER' },
  ],
};
const idUser = (uid: string, email: string, over: Partial<IdentityUser> = {}): IdentityUser => ({ uid, email, emailVerified: true, lastLoginAt: null, ...over });
const plan = (people: TransferPerson[], extra: Partial<Parameters<typeof planTransfer>[0]> = {}) =>
  planTransfer({ people, census, links: [], identityByEmail: new Map(), identityByUid: new Map(), now: NOW, ...extra });
const stateOf = (p: ReturnType<typeof plan>, id: string) => p.entries.find((e) => e.userId === id)!;

describe('planTransfer states', () => {
  it('should give every person one state and keep the uid equal to the MTB3A user id when provisioning', () => {
    const p = plan([person(1), person(2, { emailVerified: false }), person(3, { status: 'DISABLED' })]);
    expect(stateOf(p, 'u1')).toMatchObject({ state: 'IMPORTABLE_VERIFIED', uid: 'u1', provision: true, preLink: true });
    expect(stateOf(p, 'u2')).toMatchObject({ state: 'NEEDS_CLAIM', uid: 'u2', provision: true, preLink: false });
    expect(stateOf(p, 'u3')).toMatchObject({ state: 'DISABLED', uid: null, provision: false, preLink: false });
    expect(p.counts.byState).toEqual({ DISABLED: 1, IMPORTABLE_VERIFIED: 1, NEEDS_CLAIM: 1 });
  });

  it('should reuse an Identity user that already holds the address, never provision a second one', () => {
    const hit = idUser('malafat-uid', 'p1@example.test');
    const p = plan([person(1), person(2, { emailVerified: false })], { identityByEmail: new Map([['p1@example.test', hit], ['p2@example.test', idUser('mal2', 'p2@example.test')]]) });
    expect(stateOf(p, 'u1')).toMatchObject({ state: 'LINK_EXISTING', uid: 'malafat-uid', provision: false, preLink: true });
    // Identity verified it but MTB3A did not: a claim, not a pre-link (both sides must have verified, ADR-711 d5).
    expect(stateOf(p, 'u2')).toMatchObject({ state: 'LINK_EXISTING', provision: false, preLink: false });
  });

  it('should call it a conflict, and write nothing for it, when the uid is another person\'s, the address is unverified in Identity, or the uid is held by another address', () => {
    const p = plan([person(1), person(2), person(3)], {
      links: [{ userId: 'other', uid: 'taken' }],
      identityByEmail: new Map([['p1@example.test', idUser('taken', 'p1@example.test')], ['p2@example.test', idUser('x', 'p2@example.test', { emailVerified: false })]]),
      identityByUid: new Map([['u3', idUser('u3', 'someone-else@example.test')]]),
    });
    expect(stateOf(p, 'u1').conflict).toBe('UID_LINKED_TO_OTHER_PERSON');
    expect(stateOf(p, 'u2').conflict).toBe('IDENTITY_ADDRESS_UNVERIFIED');
    expect(stateOf(p, 'u3').conflict).toBe('UID_HELD_BY_OTHER_ADDRESS');
    for (const e of p.entries) expect(e).toMatchObject({ state: 'CONFLICT', provision: false, preLink: false, uid: null });
  });

  it('should be idempotent: a linked person is ALREADY_LINKED, a provisioned one is not created twice', () => {
    const p = plan([person(1), person(2)], { links: [{ userId: 'u1', uid: 'u1' }], identityByEmail: new Map([['p2@example.test', idUser('u2', 'p2@example.test')]]) });
    expect(stateOf(p, 'u1')).toMatchObject({ state: 'ALREADY_LINKED', provision: false, preLink: false });
    expect(stateOf(p, 'u2')).toMatchObject({ state: 'IMPORTABLE_VERIFIED', uid: 'u2', provision: false, preLink: true });
  });

  it('should flag passkey, password unknown, second step, operator, personal only and owner, and order owners first and the operator last', () => {
    const p = plan([
      person(2, { passkeys: 2, passwordChosen: false, twoFactor: 'totp' }),
      person(3, { isOperator: true }),
      person(1),
    ]);
    expect(p.entries.map((e) => e.userId)).toEqual(['u1', 'u2', 'u3']);
    expect(stateOf(p, 'u2').flags).toEqual(['passkey', 'passwordUnknown', 'twoFactor', 'personalOnly']);
    expect(stateOf(p, 'u1').flags).toEqual(['owner']);
    expect(stateOf(p, 'u3').flags).toContain('operator');
    expect(stateOf(p, 'u1').auditOrgId).toBe('pp1');
    expect(p.counts.owners).toBe(1);
  });
});

/** A fake Identity Toolkit that records what it was asked and answers like the real one. */
function fakeIdentity(existing: IdentityUser[] = [], failOn: string[] = []): IdentityApi & { users: Map<string, IdentityUser>; created: string[]; deleted: string[] } {
  const users = new Map(existing.map((u) => [u.uid, u]));
  const created: string[] = [];
  const deleted: string[] = [];
  return {
    users, created, deleted,
    async byEmails(emails) { return new Map([...users.values()].filter((u) => emails.includes(u.email ?? '')).map((u) => [u.email as string, u])); },
    async byUids(uids) { return new Map(uids.filter((u) => users.has(u)).map((u) => [u, users.get(u) as IdentityUser])); },
    async create(list) {
      const ok: string[] = []; const bad: Array<{ uid: string; code: string }> = [];
      for (const u of list) {
        if (failOn.includes(u.uid)) { bad.push({ uid: u.uid, code: 'DUPLICATE_EMAIL' }); continue; }
        users.set(u.uid, { uid: u.uid, email: u.email, emailVerified: u.emailVerified, lastLoginAt: null }); created.push(u.uid); ok.push(u.uid);
      }
      return { created: ok, failed: bad };
    },
    async remove(uids) { for (const u of uids) { users.delete(u); deleted.push(u); } return { removed: [...uids], failed: [] }; },
  };
}

function memoryWriter(initial: Array<{ userId: string; uid: string; proof: string }> = []): LinkWriter & { rows: Array<{ userId: string; uid: string; proof: string }>; audits: string[] } {
  const rows = [...initial];
  const audits: string[] = [];
  return {
    rows, audits,
    async write({ userId, uid }) {
      if (rows.some((r) => r.userId === userId && r.uid === uid)) return 'exists';
      if (rows.some((r) => r.userId === userId || r.uid === uid)) return 'conflict';
      rows.push({ userId, uid, proof: 'OPERATOR' }); audits.push(`linked:${userId}`); return 'linked';
    },
    async remove({ userId, uid }) {
      const i = rows.findIndex((r) => r.userId === userId && r.uid === uid && r.proof === 'OPERATOR');
      if (i < 0) return false;
      rows.splice(i, 1); audits.push(`unlinked:${userId}`); return true;
    },
  };
}

describe('import, link and rollback', () => {
  const people = [person(1), person(2, { emailVerified: false }), person(3, { status: 'DISABLED' })];

  it('should write nothing on a dry run', async () => {
    const api = fakeIdentity();
    const manifest = emptyManifest('barmajiyat-identity', NOW);
    const res = await runImport(plan(people), api, manifest, { apply: false, now: NOW });
    expect(res).toMatchObject({ mode: 'dry-run', wouldCreate: 2, created: 0 });
    expect(api.created).toEqual([]);
    expect(manifest.created).toEqual([]);
    const writer = memoryWriter();
    const link = await runLink(plan(people), api, writer, manifest, { apply: false, now: NOW });
    expect(link).toMatchObject({ mode: 'dry-run', linked: 0 });
    expect(writer.rows).toEqual([]);
  });

  it('should provision without a password, mark verified only what MTB3A verified, and record exactly what it created', async () => {
    const api = fakeIdentity();
    const manifest = emptyManifest('barmajiyat-identity', NOW);
    const res = await runImport(plan(people), api, manifest, { apply: true, now: NOW });
    expect(res.created).toBe(2);
    expect(api.users.get('u1')?.emailVerified).toBe(true);
    expect(api.users.get('u2')?.emailVerified).toBe(false);
    expect(manifest.created.map((c) => c.userId).sort()).toEqual(['u1', 'u2']);
    expect(JSON.stringify(manifest)).not.toMatch(/@/);
  });

  it('should skip an address that appeared in Identity after the plan, and count a failed create by code only', async () => {
    const p = plan(people);
    const api = fakeIdentity([idUser('late', 'p1@example.test')], ['u2']);
    const res = await runImport(p, api, emptyManifest('x', NOW), { apply: true, now: NOW });
    expect(res.skipped).toEqual({ ADDRESS_EXISTS_NOW: 1 });
    expect(res.failed).toEqual({ DUPLICATE_EMAIL: 1 });
    expect(res.created).toBe(0);
  });

  it('should pre-link only a verified address that both sides verified, and never an unverified one', async () => {
    const api = fakeIdentity([idUser('u1', 'p1@example.test'), idUser('u2', 'p2@example.test', { emailVerified: false })]);
    const writer = memoryWriter();
    const manifest = emptyManifest('x', NOW);
    const res = await runLink(plan(people), api, writer, manifest, { apply: true, now: NOW });
    expect(res).toMatchObject({ ready: 1, linked: 1 });
    expect(writer.rows).toEqual([{ userId: 'u1', uid: 'u1', proof: 'OPERATOR' }]);
    expect(manifest.linked).toEqual([{ userId: 'u1', uid: 'u1' }]);
  });

  it('should skip a link whose Identity user is missing or has another address, and a second run links nothing new', async () => {
    const api = fakeIdentity([idUser('u1', 'changed@example.test')]);
    const writer = memoryWriter();
    const res = await runLink(plan([person(1)]), api, writer, emptyManifest('x', NOW), { apply: true, now: NOW });
    expect(res.skipped).toEqual({ ADDRESS_DIFFERS: 1 });
    const ok = fakeIdentity([idUser('u1', 'p1@example.test')]);
    await runLink(plan([person(1)]), ok, writer, emptyManifest('x', NOW), { apply: true, now: NOW });
    const again = await runLink(plan([person(1)]), ok, writer, emptyManifest('x', NOW), { apply: true, now: NOW });
    expect(again).toMatchObject({ linked: 0, alreadyLinked: 1 });
    expect(writer.rows).toHaveLength(1);
  });

  it('should report a link conflict instead of overwriting', async () => {
    const api = fakeIdentity([idUser('u1', 'p1@example.test')]);
    const writer = memoryWriter([{ userId: 'other', uid: 'u1', proof: 'PASSWORD' }]);
    const res = await runLink(plan([person(1)]), api, writer, emptyManifest('x', NOW), { apply: true, now: NOW });
    expect(res.skipped).toEqual({ LINK_CONFLICT: 1 });
    expect(writer.rows).toHaveLength(1);
  });

  it('should roll back links and untouched Identity users, keep one that signed in, and keep a still-linked one without --links', async () => {
    const api = fakeIdentity();
    const writer = memoryWriter();
    const manifest = emptyManifest('x', NOW);
    const p = plan(people);
    await runImport(p, api, manifest, { apply: true, now: NOW });
    await runLink(p, api, writer, manifest, { apply: true, now: NOW });
    api.users.set('u2', { ...(api.users.get('u2') as IdentityUser), lastLoginAt: 1_700_000_000_000 });

    const dry = await runRollback(p, api, writer, manifest, { apply: false, now: NOW, links: true, identity: true, includeSignedIn: false });
    expect(dry).toMatchObject({ mode: 'dry-run', linksToRemove: 1, identityToDelete: 1, keptBecauseSignedIn: 1, linksRemoved: 0, identityDeleted: 0 });
    expect(writer.rows).toHaveLength(1);

    const idOnly = await runRollback(p, api, writer, manifest, { apply: true, now: NOW, links: false, identity: true, includeSignedIn: false });
    expect(idOnly).toMatchObject({ identityToDelete: 0, keptBecauseLinked: 1, keptBecauseSignedIn: 1 });
    expect(api.deleted).toEqual([]);

    const done = await runRollback(p, api, writer, manifest, { apply: true, now: NOW, links: true, identity: true, includeSignedIn: false });
    expect(done).toMatchObject({ linksRemoved: 1, identityDeleted: 1 });
    expect(writer.rows).toEqual([]);
    expect(api.deleted).toEqual(['u1']);
    expect(api.users.has('u2')).toBe(true);
    expect(writer.audits).toEqual(['linked:u1', 'unlinked:u1']);
  });

  it('should never delete a reused Identity user: it is not in the manifest', async () => {
    const api = fakeIdentity([idUser('malafat-uid', 'p1@example.test')]);
    const manifest = emptyManifest('x', NOW);
    const p = plan([person(1)], { identityByEmail: new Map([['p1@example.test', idUser('malafat-uid', 'p1@example.test')]]) });
    await runLink(p, api, memoryWriter(), manifest, { apply: true, now: NOW });
    await runRollback(p, api, memoryWriter(), manifest, { apply: true, now: NOW, links: true, identity: true, includeSignedIn: true });
    expect(api.users.has('malafat-uid')).toBe(true);
  });
});

describe('verify and the R3 gate', () => {
  const people = [person(1), person(2), person(3, { status: 'DISABLED' })];
  const base = { people, links: [{ userId: 'u1', uid: 'u1' }, { userId: 'u2', uid: 'u2' }], ownerIds: new Set(['u1']), legacy: new Map<string, number>(), identitySignedIn: new Set(['u1', 'u2']), allowed: new Set<string>(), gateDays: 5 };
  const api = fakeIdentity([idUser('u1', 'p1@example.test'), idUser('u2', 'p2@example.test')]);

  it('should pass when everyone active is linked and matched, owners came through Identity and no legacy sign-in is in the window', async () => {
    const r = await buildVerifyReport(api, base);
    expect(r).toMatchObject({ active: 2, linked: 2, identityUserOk: 2, unlinkedActive: 0, gate: { pass: true, failing: [] } });
  });

  it('should fail, and say why, for an unlinked person, a mismatching Identity user, an owner never seen and a legacy sign-in', async () => {
    const r = await buildVerifyReport(fakeIdentity([idUser('u1', 'other@example.test')]), {
      ...base, links: [{ userId: 'u1', uid: 'u1' }], identitySignedIn: new Set(), legacy: new Map([['u2', 3]]),
    });
    expect(r.gate.pass).toBe(false);
    expect(r.gate.failing).toEqual(['ACTIVE_UNLINKED', 'IDENTITY_USER_MISMATCH', 'OWNER_NOT_SEEN_VIA_IDENTITY', 'LEGACY_SIGN_IN_IN_WINDOW']);
    expect(r).toMatchObject({ addressMismatch: 1, usersWithLegacySignIn: 1, legacySignInEvents: 3, ownersNeverSignedInViaIdentity: 1 });
  });

  it('should ignore an allowed probe user in the legacy count', async () => {
    const r = await buildVerifyReport(api, { ...base, legacy: new Map([['u2', 2]]), allowed: new Set(['u2']) });
    expect(r.usersWithLegacySignIn).toBe(0);
    expect(r.gate.pass).toBe(true);
  });
});

describe('safety', () => {
  it('should send only SELECTs, and only columns that exist', () => {
    const schema = readFileSync(join(__dirname, '../../../prisma/schema.prisma'), 'utf8');
    const sqls = [...Object.values(TRANSFER_QUERIES), ...Object.values(VERIFY_QUERIES(5))];
    for (const sql of sqls) expect(() => assertReadOnly(sql), sql).not.toThrow();
    for (const col of ['displayName', 'provisionedAt', 'operatorAt', 'emailVerifiedAt', 'passwordChosen']) expect(schema).toContain(`  ${col}`);
    expect(schema).toContain('@@map("audit_events")');
    expect(schema).toContain('@@map("barmajiyat_identities")');
  });

  it('should refuse a gate window that is not a whole number of days', () => {
    for (const bad of [0, -1, 2.5, 400, Number.NaN]) expect(() => VERIFY_QUERIES(bad)).toThrow(/gate-days/);
  });

  it('should reduce an Identity error to its code and never keep an address from the body', async () => {
    expect(safeCode('EMAIL_EXISTS')).toBe('EMAIL_EXISTS');
    expect(safeCode('user p1@example.test exists')).toBe('OTHER');
    const api = createIdentityApi({
      project: 'barmajiyat-identity', accessToken: 'tok',
      fetch: (async () => new Response(JSON.stringify({ error: { message: 'p1@example.test is taken' } }), { status: 400 })) as typeof fetch,
    });
    await expect(api.byUids(['u1'])).rejects.toMatchObject({ status: 400, message: 'identity: 400 OTHER' });
  });

  it('should batch create without any password field and map errors by index', async () => {
    const bodies: Array<{ users: Array<Record<string, unknown>> }> = [];
    const api = createIdentityApi({
      project: 'barmajiyat-identity', accessToken: 'tok', batchSize: 2,
      fetch: (async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body)) as { users: Array<Record<string, unknown>> };
        bodies.push(body);
        return new Response(JSON.stringify(bodies.length === 1 ? { error: [{ index: 1, message: 'DUPLICATE_LOCAL_ID' }] } : {}), { status: 200 });
      }) as unknown as typeof fetch,
    });
    const res = await api.create([1, 2, 3].map((n) => ({ uid: `u${n}`, email: `P${n}@Example.test`, emailVerified: n === 1 })));
    expect(res).toEqual({ created: ['u1', 'u3'], failed: [{ uid: 'u2', code: 'DUPLICATE_LOCAL_ID' }] });
    expect(bodies).toHaveLength(2);
    for (const u of bodies.flatMap((b) => b.users)) {
      expect(Object.keys(u)).not.toEqual(expect.arrayContaining(['passwordHash']));
      expect(u).not.toHaveProperty('password');
      expect(u.email).toBe((u.email as string).toLowerCase());
    }
  });

  it('should print counts only: no step result carries an address', async () => {
    const api = fakeIdentity();
    const p = plan([person(1), person(2, { emailVerified: false })]);
    const out = JSON.stringify([p.counts, await runImport(p, api, emptyManifest('x', NOW), { apply: true, now: NOW }), await runLink(p, api, memoryWriter(), emptyManifest('x', NOW), { apply: true, now: NOW })]);
    expect(out).not.toMatch(/@|example\.test/);
  });
});
