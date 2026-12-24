import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { runPartnerConnect, type PartnerConnectOptions } from '../partner-connect.js';

/** MUT-1881 (ADR-547 d2): the operator's CLI that connects an existing profile to a partner tenant, same service as the operator route. */

const TENANT = '7f9c1c52-3b0a-4c1e-9a55-0a1f5b7a9c11';
const AT = new Date('2026-12-13T10:00:00Z');

async function setup() {
  const store = new MemoryLedgerStore();
  const org = await store.organizations.create({ name: 'Sader', slug: 'sader', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as never);
  const lines: string[] = [];
  const errs: string[] = [];
  const run = (over: Partial<PartnerConnectOptions> = {}) =>
    runPartnerConnect({ store, now: () => AT, out: (l) => lines.push(l), err: (l) => errs.push(l) }, { orgId: org.id, provider: 'MTHOOL', tenantId: TENANT, delegation: null, apply: false, ...over });
  return { store, org, run, lines, errs };
}

describe('partner:connect', () => {
  it('is a dry run unless --apply: says what it would do, writes nothing', async () => {
    const { store, org, run, lines } = await setup();
    expect(await run()).toBe(0);
    expect(lines.join('\n')).toMatch(/dry run/i);
    expect(lines.join('\n')).toContain('would connect');
    expect(await store.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL')).toBeNull();
    expect((await store.audit.listByOrganization(org.id, 20)).filter((e) => e.action.startsWith('organization.partner'))).toHaveLength(0);
  });

  it('connects with --apply, audits organization.partner_connected as the operator token, and is idempotent', async () => {
    const { store, org, run, lines } = await setup();
    expect(await run({ apply: true })).toBe(0);
    expect(await store.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL')).toMatchObject({ status: 'CONNECTED', externalTenantId: TENANT, connectedByApiKeyId: null });
    expect(await run({ apply: true })).toBe(0);
    expect(lines.join('\n')).toContain('already connected');
    const rows = (await store.audit.listByOrganization(org.id, 20)).filter((e) => e.action === 'organization.partner_connected');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorType: 'ADMIN', actorId: null, metadata: { provider: 'MTHOOL' } });
  });

  it('refuses a different tenant on a connected profile and a tenant another profile holds, writing nothing', async () => {
    const { store, org, run, errs } = await setup();
    await run({ apply: true });
    expect(await run({ apply: true, tenantId: '11111111-1111-4111-8111-111111111111' })).toBe(1);
    expect(errs.join('\n')).toContain('different tenant');
    const other = await store.organizations.create({ name: 'Other', slug: 'other', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } as never);
    errs.length = 0;
    const second = await runPartnerConnect({ store, now: () => AT, out: () => {}, err: (l) => errs.push(l) }, { orgId: other.id, provider: 'MTHOOL', tenantId: TENANT, delegation: null, apply: true });
    expect(second).toBe(1);
    expect(errs.join('\n')).toContain('another organization');
    expect(await store.integrations.findByOrganizationAndProvider(other.id, 'MTHOOL')).toBeNull();
    expect((await store.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL'))?.externalTenantId).toBe(TENANT);
  });

  it('MUT-1843: connects Makhzan by the profile id only, and ends it with --disconnect, once; the others end their own', async () => {
    const { store, org, run, lines, errs } = await setup();
    const docs = { provider: 'DOCS' as const, tenantId: org.id };
    expect(await run({ ...docs, tenantId: TENANT, apply: true })).toBe(1);
    expect(errs.join('\n')).toContain('profile id');
    expect(await run({ ...docs, disconnect: true, apply: true })).toBe(1);
    expect(await run({ ...docs, apply: true })).toBe(0);
    expect(await run({ ...docs, disconnect: true })).toBe(0);
    expect(lines.join('\n')).toContain('would disconnect');
    expect((await store.integrations.findByOrganizationAndProvider(org.id, 'DOCS'))?.status).toBe('CONNECTED');
    expect(await run({ ...docs, tenantId: '', disconnect: true, apply: true })).toBe(0);
    expect(await run({ ...docs, tenantId: '', disconnect: true, apply: true })).toBe(0);
    expect((await store.integrations.findByOrganizationAndProvider(org.id, 'DOCS'))?.status).toBe('DISCONNECTED');
    expect((await store.audit.listByOrganization(org.id, 20)).filter((e) => e.action === 'organization.partner_disconnected')).toHaveLength(1);
    await run({ apply: true });
    errs.length = 0;
    expect(await run({ disconnect: true, apply: true })).toBe(1);
    expect(errs.join('\n')).toContain('ends its own connection');
  });

  it('refuses an unknown profile and a bad tenant id or provider', async () => {
    const { run, errs } = await setup();
    expect(await run({ orgId: '00000000-0000-4000-8000-000000000001', apply: true })).toBe(1);
    expect(errs.join('\n')).toContain('No such organization');
    expect(await run({ tenantId: 'not a uuid' })).toBe(2);
    expect(await run({ provider: 'NOPE' as never })).toBe(2);
  });

  it('flips the per-firm delegation switch with --delegation on|off, only when it differs, and dry-runs it too', async () => {
    const { store, org, run, lines } = await setup();
    await run({ apply: true });
    await run({ delegation: 'on' });
    expect((await store.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL'))?.delegationEnabledAt).toBeNull();
    expect(lines.join('\n')).toContain('would turn delegation on');
    expect(await run({ apply: true, delegation: 'on' })).toBe(0);
    expect((await store.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL'))?.delegationEnabledAt).not.toBeNull();
    lines.length = 0;
    await run({ apply: true, delegation: 'on' });
    expect(lines.join('\n')).toContain('delegation already on');
    await run({ apply: true, delegation: 'off' });
    expect((await store.integrations.findByOrganizationAndProvider(org.id, 'MTHOOL'))?.delegationEnabledAt).toBeNull();
    const actions = (await store.audit.listByOrganization(org.id, 50)).map((e) => e.action);
    expect(actions).toContain('organization.partner_delegation_enabled');
    expect(actions).toContain('organization.partner_delegation_disabled');
  });

  it('never prints a secret, a token or an address: ids and counts only', async () => {
    const { run, lines, errs } = await setup();
    await run({ apply: true, delegation: 'on' });
    expect([...lines, ...errs].join('\n')).not.toMatch(/secret|token:|@|password/i);
  });
});
