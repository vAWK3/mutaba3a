import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { TEAM_CONTRACT_VERSION, TeamClient } from '../team-client.js';
import { checkVendored, compareVersions, readVendored, stamp, vendorText, VECTORS_PATH, VENDORED_PATH } from '../../scripts/team-contract.js';

const vendored = readFileSync(VENDORED_PATH, 'utf8');
const vectors = readFileSync(VECTORS_PATH, 'utf8');
const spec = parse(readVendored(vendored).body) as {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, { required?: string[]; properties?: Record<string, unknown> }> };
};

describe('vendored Team contract (BAR-66)', () => {
  it('matches its stamp and the version team-client.ts is written against', () => {
    expect(checkVendored(vendored, vectors, TEAM_CONTRACT_VERSION)).toEqual([]);
  });

  it('notices a hand edit and a version the client was not written for', () => {
    expect(checkVendored(vendored.replace('Liveness', 'Alive'), vectors, TEAM_CONTRACT_VERSION)).toContain('the vendored body was edited: run team:vendor again');
    expect(checkVendored(vendored, vectors, '0.3.0')[0]).toMatch(/written against 0.3.0/);
    expect(checkVendored('openapi: 3.1.0\n', vectors, TEAM_CONTRACT_VERSION)).toEqual(['team-openapi.yaml has no vendored stamp']);
    expect(checkVendored(vendored, vectors.replace('"strong": false', '"strong": true'), TEAM_CONTRACT_VERSION)[0]).toMatch(/strong-sign-in.vectors.json was edited/);
  });

  it('refuses to vendor an older contract', () => {
    const older = 'openapi: 3.1.0\ninfo:\n  version: 0.3.0\n';
    expect(() => vendorText(older, vectors, 'abc', 'main', vendored)).toThrow(/0.33.0 is already vendored/);
    expect(vendorText(readVendored(vendored).body, vectors, 'abc', 'main', vendored)).toBe(stamp(readVendored(vendored).body, vectors, 'abc', 'main'));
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

describe('TeamClient, a business that started elsewhere (BAR-131)', () => {
  it('connects MTB3A with the owner’s token beside the service key, and reads what the business is', async () => {
    const sent: Array<{ method: string; url: string; authorization: string | null }> = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      sent.push({ method: init.method!, url: url.toString(), authorization: new Headers(init.headers).get('authorization') });
      return new Response('{"error":{"code":"ORG_NOT_FOUND"}}', { status: init.method === 'GET' ? 404 : 200 });
    }) as unknown as typeof globalThis.fetch;
    const client = new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch });
    await client.connectSelf('o1', 'person-token');
    expect(await client.organization('o1')).toBeNull();
    expect(sent).toEqual([{ method: 'PUT', url: 'https://team.example/v1/orgs/o1/apps/mtb3a', authorization: 'Bearer person-token' }, { method: 'GET', url: 'https://team.example/v1/orgs/o1', authorization: null }]);
    expect(spec.paths['/v1/orgs/{orgId}/apps/{app}']?.put).toBeDefined();
    expect(spec.components.schemas.Org?.required).toEqual(expect.arrayContaining(['orgId', 'name', 'ownerId', 'source', 'home', 'apps']));
  });
});

describe('TeamClient.changeOwner (BAR-241, BAR-46)', () => {
  const answering = (status: number, body: unknown) => {
    const sent: Array<{ method: string; url: string; body: unknown }> = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      sent.push({ method: init.method!, url: url.toString(), body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof globalThis.fetch;
    return { sent, client: new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch }) };
  };

  it('sends the new owner and the one it expects, on a route the contract has', async () => {
    const f = answering(200, { ownerId: 'uid-1', changed: true });
    expect(await f.client.changeOwner('o/1', 'uid-1', 'user-1')).toEqual({ ownerId: 'uid-1', changed: true });
    expect(f.sent).toEqual([{ method: 'PUT', url: 'https://team.example/v1/orgs/o%2F1/owner', body: { ownerId: 'uid-1', expectedOwnerId: 'user-1' } }]);
    expect(spec.paths['/v1/orgs/{orgId}/owner']?.put).toBeDefined();
  });

  it('throws the service’s code, so a refusal and a service without the call can be told apart', async () => {
    await expect(answering(409, { error: { code: 'OWNER_MISMATCH' } }).client.changeOwner('o1', 'a', 'b')).rejects.toMatchObject({ status: 409, code: 'OWNER_MISMATCH' });
    await expect(answering(404, { error: { code: 'NOT_FOUND' } }).client.changeOwner('o1', 'a', 'b')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});

describe('TeamClient names (MUT-2722)', () => {
  const sending = () => {
    const sent: unknown[] = [];
    const fetch = (async (url: URL, init: RequestInit) => { sent.push([init.method, url.pathname, JSON.parse(String(init.body))]); return new Response('{"created":false}', { status: 200 }); }) as unknown as typeof globalThis.fetch;
    return { sent, client: new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch }) };
  };
  it('a seed carries the name only when there is one, and a rename names the owner', async () => {
    const f = sending();
    await f.client.seed('o1', 'uid-1', []);
    await f.client.seed('o1', 'uid-1', [], 'Studio');
    await f.client.rename('o/1', 'uid-1', 'Studio');
    expect(f.sent).toEqual([['PUT', '/v1/orgs/o1/seed', { ownerId: 'uid-1', members: [] }], ['PUT', '/v1/orgs/o1/seed', { ownerId: 'uid-1', members: [], name: 'Studio' }], ['PUT', '/v1/orgs/o%2F1', { ownerId: 'uid-1', name: 'Studio' }]]);
  });
  it('is in the contract, with the length the client keeps to', () => {
    expect(spec.paths['/v1/orgs/{orgId}']?.put).toBeDefined();
    for (const body of ['OrgBody', 'SeedBody']) expect(spec.components.schemas[body]?.properties?.name).toMatchObject({ minLength: 1, maxLength: 200 });
  });
});

describe('TeamClient names by language and logo (MUT-2862)', () => {
  const calls = async () => {
    const sent: Array<{ method: string; path: string; type: string; body: unknown }> = [];
    const fetch = (async (url: URL, init: RequestInit) => {
      const body = init.body instanceof Blob ? [...new Uint8Array(await init.body.arrayBuffer())] : init.body === undefined ? undefined : JSON.parse(String(init.body));
      sent.push({ method: init.method!, path: url.pathname, type: (init.headers as Record<string, string>)['content-type']!, body });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    return { sent, client: new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch }) };
  };

  it('each goes to the business’s own org: the names as JSON, the logo as the file, the removal with no body', async () => {
    const { sent, client } = await calls();
    await client.setNames('org/1', { ar: 'زيتون', en: 'Zaytoun' });
    await client.setLogo('org/1', new Uint8Array([1, 2, 3]), 'image/png');
    await client.removeLogo('org/1');
    expect(sent).toEqual([
      { method: 'PUT', path: '/v1/orgs/org%2F1/details', type: 'application/json', body: { names: { ar: 'زيتون', en: 'Zaytoun' } } },
      { method: 'PUT', path: '/v1/orgs/org%2F1/logo', type: 'image/png', body: [1, 2, 3] },
      { method: 'DELETE', path: '/v1/orgs/org%2F1/logo', type: 'application/json', body: undefined },
    ]);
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
    expect(await fake(404, { error: { code: 'ORG_NOT_FOUND' } }).client.memberOf('o1', 'u1')).toBeNull();
    await expect(fake(503, {}).client.memberOf('o1', 'u1')).rejects.toMatchObject({ status: 503 });
  });

  it('a 404 that is not about the membership is thrown, so a wrong address never reads as "removed" or gets a team seeded', async () => {
    for (const body of [{}, { error: { code: 'NOT_FOUND' } }]) {
      await expect(fake(404, body).client.memberOf('o1', 'u1')).rejects.toMatchObject({ status: 404 });
      await expect(fake(404, body).client.state('o1')).rejects.toMatchObject({ status: 404 });
    }
    expect(await fake(404, { error: { code: 'ORG_NOT_FOUND' } }).client.state('o1')).toBeNull();
  });

  it('a call that never answers ends as an error, not a hung request', async () => {
    const fetch = ((_url: URL, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error)))) as unknown as typeof globalThis.fetch;
    await expect(new TeamClient({ baseUrl: 'https://team.example', app: 'mtb3a', secret: 's', fetch, timeoutMs: 5 }).memberOf('o1', 'u1')).rejects.toThrow();
  });
});
