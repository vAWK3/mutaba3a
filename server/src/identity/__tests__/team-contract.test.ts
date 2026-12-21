import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { TEAM_CONTRACT_VERSION, TeamClient } from '../team-client.js';
import { checkVendored, compareVersions, readVendored, stamp, vendorText, VENDORED_PATH } from '../../scripts/team-contract.js';

const vendored = readFileSync(VENDORED_PATH, 'utf8');
const spec = parse(readVendored(vendored).body) as {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }> };
};

describe('vendored Team contract (BAR-66)', () => {
  it('matches its stamp and the version team-client.ts is written against', () => {
    expect(checkVendored(vendored, TEAM_CONTRACT_VERSION)).toEqual([]);
  });

  it('notices a hand edit and a version the client was not written for', () => {
    expect(checkVendored(vendored.replace('Liveness', 'Alive'), TEAM_CONTRACT_VERSION)).toContain('the vendored body was edited: run team:vendor again');
    expect(checkVendored(vendored, '0.3.0')[0]).toMatch(/written against 0.3.0/);
    expect(checkVendored('openapi: 3.1.0\n', TEAM_CONTRACT_VERSION)).toEqual(['team-openapi.yaml has no vendored stamp']);
  });

  it('refuses to vendor an older contract', () => {
    const older = 'openapi: 3.1.0\ninfo:\n  version: 0.3.0\n';
    expect(() => vendorText(older, 'abc', 'main', vendored)).toThrow(/0.4.0 is already vendored/);
    expect(vendorText(readVendored(vendored).body, 'abc', 'main', vendored)).toBe(stamp(readVendored(vendored).body, 'abc', 'main'));
    expect(compareVersions('0.10.0', '0.4.0')).toBeGreaterThan(0);
  });

  it('has the by-uid routes the client calls, with the fields its types require', () => {
    expect(spec.paths['/v1/people/{uid}/orgs']?.get).toBeDefined();
    expect(spec.paths['/v1/orgs/{orgId}/members/{id}']?.get).toBeDefined();
    expect(spec.components.schemas.OrgRow?.required).toEqual(expect.arrayContaining(['orgId', 'name', 'role', 'status', 'source', 'isOwner']));
    expect(spec.components.schemas.OrgList?.required).toEqual(['orgs']);
    expect(spec.components.schemas.Membership?.required).toEqual(expect.arrayContaining(['id', 'role', 'status', 'isOwner', 'source', 'cacheTtlSeconds', 'outageGraceSeconds']));
  });
});

describe('TeamClient by-uid reads (BAR-66)', () => {
  const fake = (status: number, body: unknown) => {
    const urls: string[] = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      urls.push(`${init.method} ${url.toString()} ${(init.headers as Record<string, string>)['x-service-key']}`);
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof globalThis.fetch;
    return { urls, client: new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch }) };
  };

  it('orgsOf reads the person\'s businesses with the service key', async () => {
    const orgs = [{ orgId: 'o1', name: 'Studio', role: 'ADMIN', status: 'ACTIVE', source: 'TEAM', isOwner: false }];
    const f = fake(200, { orgs });
    expect(await f.client.orgsOf('u/1')).toEqual(orgs);
    expect(f.urls).toEqual(['GET https://team.example/v1/people/u%2F1/orgs mtb3a.s']);
  });

  it('memberOf answers the row, null on 404, and throws on other errors', async () => {
    const m = { id: 'u1', role: 'MEMBER', status: 'REMOVED', isOwner: false, source: 'TEAM', cacheTtlSeconds: 60, outageGraceSeconds: 600 };
    const f = fake(200, m);
    expect(await f.client.memberOf('o1', 'u1')).toEqual(m);
    expect(f.urls).toEqual(['GET https://team.example/v1/orgs/o1/members/u1 mtb3a.s']);
    expect(await fake(404, { error: { code: 'NOT_A_MEMBER' } }).client.memberOf('o1', 'u1')).toBeNull();
    await expect(fake(503, {}).client.memberOf('o1', 'u1')).rejects.toMatchObject({ status: 503 });
  });
});
