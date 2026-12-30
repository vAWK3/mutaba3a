import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../repositories/memory.js';
import type { SecurityAlerts } from '../../../../security/attack-alerts.js';
import { TaxAuthorityError } from '../client.js';
import { accessTokenFor, connectionFrom, logTaxAuthority, refreshOutcomeOf } from '../service.js';
import { TokenBox } from '../token-box.js';
import { FakeTaxAuthority } from './fake-client.js';

/**
 * MUT-1151 (MUT-710 a, ADR-274 D12): the Tax Authority's token issue, refresh and refused refresh each write one
 * auth_event line for the 12-month log (never a token), an audit row (MUT-858) and, on a refusal, tell the owners.
 */
const box = new TokenBox('a-test-secret-with-at-least-32-characters');
const at = (iso: string) => new Date(iso);

class RefusingTaxAuthority extends FakeTaxAuthority {
  constructor(private readonly error: Error) {
    super();
  }
  override async refresh(): Promise<never> {
    throw this.error;
  }
}

async function connected(client: FakeTaxAuthority, now: Date) {
  const store = new MemoryLedgerStore();
  const tokens = await client.exchangeCode('good-code');
  await store.issuing.putTaxConnection(connectionFrom({ box, client }, tokens, { organizationId: 'p1', connectedByUserId: 'u1', connectedAt: now, refreshExpiresAt: null }, now));
  const lines: Record<string, unknown>[] = [];
  const told: Array<{ event: string; organizationId: string; outcome: string | undefined }> = [];
  const alerts = { taxAuthority: async (_c: unknown, event: string, organizationId: string, refusal?: { outcome: string }) => void told.push({ event, organizationId, outcome: refusal?.outcome }) } as unknown as SecurityAlerts;
  const deps = { store, client, box, stateSecret: 's', accountingSoftwareNumber: 987654321, authLog: { info: (fields: object) => void lines.push(fields as Record<string, unknown>) }, alerts };
  return { store, deps, lines, told };
}

describe('Tax Authority auth-log lines (MUT-1151, MUT-710 a)', () => {
  it('a refresh writes one token_refreshed line and an audit row, and no token', async () => {
    const client = new FakeTaxAuthority();
    const { deps, lines, store, told } = await connected(client, at('2026-11-22T10:00:00Z'));
    expect(await accessTokenFor(deps, 'p1', at('2026-11-22T10:30:00Z'))).toBe('access-2-secret-value');
    expect(lines).toEqual([{ event: 'auth_event', kind: 'tax_authority.token_refreshed', userId: null, organizationId: 'p1' }]);
    for (const token of client.issuedTokens) expect(JSON.stringify(lines)).not.toContain(token);
    const audit = await store.audit.listByOrganization('p1', 10);
    expect(audit.map((e) => [e.action, e.actorType])).toEqual([['tax_authority.token_refreshed', 'SYSTEM']]);
    expect(told).toEqual([]);
  });

  it('a refused refresh logs the OAuth error as the outcome, audits it and tells the owners', async () => {
    const client = new RefusingTaxAuthority(new TaxAuthorityError('The Tax Authority refused the token request', 400, 'invalid_grant'));
    const { deps, lines, store, told } = await connected(client, at('2026-11-22T10:00:00Z'));
    expect(await accessTokenFor(deps, 'p1', at('2026-11-22T10:30:00Z'))).toBeNull();
    expect(lines).toEqual([{ event: 'auth_event', kind: 'tax_authority.token_refresh_failed', userId: null, organizationId: 'p1', outcome: 'invalid_grant' }]);
    const audit = await store.audit.listByOrganization('p1', 10);
    expect(audit.map((e) => [e.action, e.metadata])).toEqual([['tax_authority.token_refresh_failed', { outcome: 'invalid_grant' }]]);
    expect(told).toEqual([{ event: 'refresh_refused', organizationId: 'p1', outcome: 'invalid_grant' }]);
  });

  it.each([
    [new TaxAuthorityError('x', 401, 'invalid_client'), 'invalid_client'],
    [new TaxAuthorityError('x', 400, 'unauthorized_client'), 'unauthorized_client'],
    [new TaxAuthorityError('x', 403), '403'],
  ])('a refusal is told whatever word comes with it (%#: %s)', async (error, outcome) => {
    const { deps, told } = await connected(new RefusingTaxAuthority(error), at('2026-11-22T10:00:00Z'));
    expect(await accessTokenFor(deps, 'p1', at('2026-11-22T10:30:00Z'))).toBeNull();
    expect(told).toEqual([{ event: 'refresh_refused', organizationId: 'p1', outcome }]);
  });

  it.each([
    [new TaxAuthorityError('x', null), 'network'],
    [new TaxAuthorityError('x', 503), '503'],
    [new TaxAuthorityError('x', 500, 'invalid_grant'), 'invalid_grant'],
    [new TaxAuthorityError('x', 429, 'invalid_request'), 'invalid_request'],
    [new TaxAuthorityError('x', 400, 'temporarily_unavailable'), 'temporarily_unavailable'],
    [new Error('boom'), 'error'],
  ])('an outage (%s) is logged and audited, and tells nobody', async (error, outcome) => {
    const { deps, lines, told } = await connected(new RefusingTaxAuthority(error), at('2026-11-22T10:00:00Z'));
    expect(await accessTokenFor(deps, 'p1', at('2026-11-22T10:30:00Z'))).toBeNull();
    expect(lines).toEqual([expect.objectContaining({ kind: 'tax_authority.token_refresh_failed', outcome })]);
    expect(told).toEqual([]);
  });

  it('a stored token that is still good writes nothing', async () => {
    const client = new FakeTaxAuthority();
    const { deps, lines } = await connected(client, at('2026-11-22T10:00:00Z'));
    await accessTokenFor(deps, 'p1', at('2026-11-22T10:01:00Z'));
    expect(lines).toEqual([]);
  });

  it('tells an outage apart from a refusal', () => {
    expect(refreshOutcomeOf(new TaxAuthorityError('x', 401))).toBe('401');
    expect(refreshOutcomeOf(new TaxAuthorityError('x', 503))).toBe('503');
    expect(refreshOutcomeOf(new TaxAuthorityError('x', null))).toBe('network');
    expect(refreshOutcomeOf(new TaxAuthorityError('x', 400, 'invalid_grant'))).toBe('invalid_grant');
    expect(refreshOutcomeOf(new Error('boom'))).toBe('error');
  });

  it('connect, connect failure and disconnect lines carry the person and the profile, nothing else', () => {
    const lines: Record<string, unknown>[] = [];
    const deps = { authLog: { info: (fields: object) => void lines.push(fields as Record<string, unknown>) } };
    logTaxAuthority(deps, 'tax_authority.connected', { userId: 'u1', organizationId: 'p1', requestId: 'r1' });
    logTaxAuthority(deps, 'tax_authority.connect_failed', { userId: 'u1', organizationId: 'p1', outcome: '400', requestId: 'r2' });
    logTaxAuthority(deps, 'tax_authority.disconnected', { userId: 'u1', organizationId: 'p1', requestId: 'r3' });
    expect(lines).toEqual([
      { event: 'auth_event', kind: 'tax_authority.connected', userId: 'u1', organizationId: 'p1', requestId: 'r1' },
      { event: 'auth_event', kind: 'tax_authority.connect_failed', userId: 'u1', organizationId: 'p1', outcome: '400', requestId: 'r2' },
      { event: 'auth_event', kind: 'tax_authority.disconnected', userId: 'u1', organizationId: 'p1', requestId: 'r3' },
    ]);
  });
});
