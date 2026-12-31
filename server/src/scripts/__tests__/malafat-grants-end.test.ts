import { beforeEach, describe, expect, it } from 'vitest';
import { MALAFAT_GRANTED_BY } from '../../billing/entitlement.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { readEndsFile, runMalafatGrantsEnd } from '../malafat-grants-end.js';

/** MAL-1943: MTB3A free with Malafat ends on the day the firm is told, never sooner than 14 days ahead. */
const NOW = new Date('2027-02-01T09:00:00Z');
const LAST_DAY = '2027-02-15';

describe('billing:malafat-grants-end', () => {
  let store: MemoryLedgerStore;
  let out: string[];
  const firm = async (name: string, grant: { grantedBy?: string; expiresAt?: Date | null } | null = {}) => {
    const { id } = await store.organizations.create({ name, slug: name, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    await store.integrations.connect({ organizationId: id, provider: 'MALAFAT', externalTenantId: `t-${id}`, displayName: name, connectedByApiKeyId: null, at: NOW });
    if (grant) await store.billing.createGrant({ id: crypto.randomUUID(), userId: null, organizationId: id, tier: 'FIRM', reason: 'x', expiresAt: grant.expiresAt ?? null, grantedBy: grant.grantedBy ?? MALAFAT_GRANTED_BY, at: NOW, audit: [] });
    return id;
  };
  const run = (businesses: string[], apply: boolean, lastDay = LAST_DAY) => runMalafatGrantsEnd({ store, now: NOW, out: (l) => void out.push(l) }, { lastDay, firms: businesses.map((id) => `t-${id}`), apply });
  const endOf = async (organizationId: string) => (await store.billing.listGrants({ organizationId }))[0]?.expiresAt;

  beforeEach(() => {
    store = new MemoryLedgerStore();
    out = [];
  });

  it('a dry run writes nothing and prints counts only', async () => {
    const id = await firm('secret-firm');
    expect(await run([id], false)).toMatchObject({ firms: 1, toEnd: 1, ended: 0 });
    expect(await endOf(id)).toBeNull();
    expect(out.join('\n')).not.toMatch(new RegExp(`${id}|secret-firm`));
  });

  it('is on through the whole last day in Jerusalem, audited, and only for the firms named', async () => {
    const [told, exempt] = [await firm('told'), await firm('exempt')];
    expect(await run([told, told], true)).toMatchObject({ firms: 1, ended: 1 });
    expect(await endOf(told)).toEqual(new Date('2027-02-15T22:00:00Z'));
    expect(await endOf(exempt)).toBeNull();
    expect((await store.audit.listByOrganization(told, 10)).map((e) => e.action)).toContain('billing.grant_end_set');
  });

  it('never moves an end a firm was told of', async () => {
    const id = await firm('a');
    await run([id], true);
    expect(await run([id], true, '2027-03-15')).toMatchObject({ toEnd: 0, ended: 0, hadEnd: 1 });
    expect(await endOf(id)).toEqual(new Date('2027-02-15T22:00:00Z'));
  });

  it('refuses less than 14 days', async () => {
    const id = await firm('a');
    await expect(run([id], true, '2027-02-14')).rejects.toThrow('2027-02-15 or later');
    expect(await endOf(id)).toBeNull();
  });

  it('leaves every other grant alone and counts the firm as without one', async () => {
    const [pilot, none] = [await firm('pilot', { grantedBy: 'admin' }), await firm('none', null)];
    expect(await run([pilot, none], true)).toMatchObject({ toEnd: 0, ended: 0, without: 2 });
    expect(await endOf(pilot)).toBeNull();
  });

  it('counts a firm MTB3A does not know as without a grant', async () => {
    expect(await run(['unknown'], true)).toMatchObject({ firms: 1, ended: 0, without: 1 });
  });

  it('reads only the file Malafat writes', () => {
    expect(readEndsFile('last-day 2027-02-15\nabc_1\nx-2\n')).toEqual({ lastDay: '2027-02-15', firms: ['abc_1', 'x-2'] });
    for (const bad of ['', 'abc_1\n', 'last-day 2027-02-15\n', 'last-day soon\nabc\n', 'last-day 2027-02-15\na b\n']) expect(readEndsFile(bad)).toBeNull();
  });
});
