import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { parseUnlinkArgs, unlinkIdentity } from '../identity-unlink.js';

/** MUT-2584 AC6: a dry run unless --apply, ids only, audited; the person's sessions and connected agents end. */
const AT = new Date('2026-12-26T09:00:00Z');
const later = new Date(AT.getTime() + 3_600_000);

async function setup() {
  const store = new MemoryLedgerStore();
  const make = async (n: number) => {
    const { user } = await store.users.create({ email: `p${n}@studio.example`, displayName: 'Rana', passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-${n}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    await store.barmajiyatIdentities.link({ uid: `uid-secret-${n}`, userId: user.id, proof: 'PASSWORD', at: AT, audit: [] });
    await store.sessions.create({ userId: user.id, tokenDigest: `d${n}`.padEnd(64, '0'), kind: 'cookie', at: AT, idleExpiresAt: later, absoluteExpiresAt: later, userAgent: null });
    await store.oauth.createClient({ id: `client-${n}`, clientName: 'Claude', redirectUris: [], at: AT });
    return user.id;
  };
  const revokedAgents: string[] = [];
  const revoke = store.oauth.revokeAllForUser.bind(store.oauth);
  store.oauth.revokeAllForUser = async (i) => { revokedAgents.push(`${i.userId}:${i.reason}`); return revoke(i); };
  const [a, b] = [await make(1), await make(2)];
  const lines: string[] = [];
  const logged: object[] = [];
  const run = (userId: string, apply: boolean) => unlinkIdentity(store, { userId, apply }, AT, (l) => lines.push(l), { info: (f) => logged.push(f) });
  const audits = () => (store as unknown as { events: Array<{ action: string; entityId: string; actorType: string; metadata: unknown }> }).events.filter((e) => e.action === 'user.identity_unlinked');
  return { store, a, b, lines, logged, run, audits, revokedAgents };
}

describe('identity:unlink', () => {
  it('is a dry run unless --apply', async () => {
    const t = await setup();
    expect(await t.run(t.a, false)).toBe(0);
    expect(await t.store.barmajiyatIdentities.findByUser(t.a)).not.toBeNull();
    expect(await t.store.sessions.countLiveForUser(t.a, AT)).toBe(1);
    expect(t.audits()).toEqual([]);
    expect(t.lines.join('\n')).toContain('dry run');
  });

  it('--apply removes one connection, ends that person’s sessions and agents, audits and logs it', async () => {
    const t = await setup();
    expect(await t.run(t.a, true)).toBe(0);
    expect(await t.store.barmajiyatIdentities.findByUser(t.a)).toBeNull();
    expect(await t.store.sessions.countLiveForUser(t.a, AT)).toBe(0);
    expect(t.revokedAgents).toEqual([`${t.a}:operator`]);
    expect(t.audits()).toMatchObject([{ entityId: t.a, actorType: 'ADMIN', metadata: { reason: 'operator' } }]);
    expect(t.logged).toEqual([{ event: 'auth_event', kind: 'identity.unlinked', userId: t.a, method: 'password', outcome: 'operator' }]);
    expect(await t.store.barmajiyatIdentities.findByUser(t.b)).not.toBeNull();
    expect(await t.store.sessions.countLiveForUser(t.b, AT)).toBe(1);
    expect(await t.run(t.a, true)).toBe(0);
    expect(t.audits()).toHaveLength(1);
  });

  it('prints ids only, and an unknown person is an error', async () => {
    const t = await setup();
    await t.run(t.a, false);
    await t.run(t.a, true);
    expect(await t.run('11111111-1111-4111-8111-111111111111', true)).toBe(1);
    expect(t.lines.join('\n')).not.toMatch(/@|uid-secret|Rana/);
  });

  it('takes only --user <uuid> and --apply', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(parseUnlinkArgs(['--user', id])).toEqual({ userId: id, apply: false });
    expect(parseUnlinkArgs(['--apply', '--user', id])).toEqual({ userId: id, apply: true });
    for (const bad of [[], ['--user'], ['--user', 'a@b.ps'], ['--user', id, '--aply'], [id], ['--user', id, '--user', id]]) expect(parseUnlinkArgs(bad)).toBeNull();
  });
});
