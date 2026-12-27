import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import type { SessionSettings } from '../auth/middleware.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ACCOUNTANT_INVITE_APPLINK, OWNER_INVITE_APPLINK, parseBaseUrl, runSmoke, type Fetch } from '../smoke.js';

const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const BASE = 'https://mutaba3a-api.example';
const SESSIONS: SessionSettings = { pepper: 'p'.repeat(64), idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 };

// A real deployment always bakes a portal build into the image (MUT-45), so
// every harness here gets one too, the same way scripts/deploy.sh does.
let portalDistDir: string;

beforeAll(async () => {
  portalDistDir = await mkdtemp(join(tmpdir(), 'mutaba3a-smoke-portal-'));
  await writeFile(join(portalDistDir, 'index.html'), '<!doctype html><html><body>portal shell</body></html>');
});

afterAll(async () => {
  await rm(portalDistDir, { recursive: true, force: true });
});

// Production's rule (MUT-2651), which the suite's bare-firm fixture turns off for everyone else.
function appFetch(version = '0.1.0-test', store = new MemoryLedgerStore(), requireFirmOwner = true): Fetch {
  const app = createApp({
    store,
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version,
    portal: { distDir: portalDistDir },
    requireFirmOwner,
  });
  return async (input, init) => app.request(input.slice(BASE.length), init);
}

describe('post-deploy smoke checks', () => {
  it('passes every unauthenticated check against a healthy deployment', async () => {
    const results = await runSmoke({ baseUrl: `${BASE}/`, fetch: appFetch(), expectVersion: '0.1.0-test' });
    expect(results.map((r) => [r.name, r.ok])).toEqual([
      ['GET /health', true],
      ['SERVICE_VERSION matches the deployed tag', true],
      ['GET / (hosted portal)', true],
      ['GET /ready (database reachable)', true],
      ['GET /openapi.json', true],
      ['GET /v1/integration without a key → 401 UNAUTHENTICATED', true],
      ['GET /v1/integration with a forged key → 401', true],
      ['POST /admin/v1/organizations without X-Admin-Token → 401', true],
    ]);
  });

  it('fails the portal check when the service has no portal configured (pre-MUT-45 shape)', async () => {
    const apiOnly = createApp({
      store: new MemoryLedgerStore(),
      logger: pino({ level: 'silent' }),
      rateLimiter: new SlidingWindowRateLimiter(1000),
      adminToken: ADMIN_TOKEN,
      keyEnvironment: 'test',
      version: '0.1.0-test',
    });
    const fetchApiOnly: Fetch = async (input, init) => apiOnly.request(input.slice(BASE.length), init);
    const results = await runSmoke({ baseUrl: BASE, fetch: fetchApiOnly });
    const portal = results.find((r) => r.name === 'GET / (hosted portal)');
    expect(portal?.ok).toBe(false);
  });

  describe('through the front door (MUT-2404)', () => {
    const FRONT_DOOR_TOKEN = 'front-door-token-with-at-least-32-characters';
    const closedNames = ['GET /openapi.json', 'POST /admin/v1/organizations', 'POST /jobs/v1/billing/monthly-summary-mail'].map((p) => `${p} is closed through the front door → 404`);
    /** The Worker adds its token to every request; `edgeClosed` false = a server that forgot the rule. */
    function frontDoorFetch(edgeClosed = true): Fetch {
      const app = createApp({
        store: new MemoryLedgerStore(),
        logger: pino({ level: 'silent' }),
        rateLimiter: new SlidingWindowRateLimiter(1000),
        adminToken: ADMIN_TOKEN,
        keyEnvironment: 'test',
        version: '0.1.0-test',
        portal: { distDir: portalDistDir },
        sessions: { ...SESSIONS, ...(edgeClosed ? { frontDoorToken: FRONT_DOOR_TOKEN } : {}) },
      });
      return async (input, init) => app.request(input.slice(BASE.length), { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), 'x-mutaba3a-front-door': FRONT_DOOR_TOKEN } });
    }

    it('passes with the operator paths closed, and skips the admin round trip even with a token', async () => {
      const results = await runSmoke({ baseUrl: BASE, fetch: frontDoorFetch(), frontDoor: true, adminToken: ADMIN_TOKEN });
      expect(results.filter((r) => !r.ok)).toEqual([]);
      expect(results.map((r) => r.name)).toEqual(expect.arrayContaining(closedNames));
      expect(results.some((r) => r.name.startsWith('admin:'))).toBe(false);
    });

    it('fails when one of them is reachable', async () => {
      const results = await runSmoke({ baseUrl: BASE, fetch: frontDoorFetch(false), frontDoor: true });
      expect(results.filter((r) => !r.ok).map((r) => r.name)).toEqual(closedNames);
    });
  });

  it('fails the version check when the deployed tag is not the expected one', async () => {
    const results = await runSmoke({ baseUrl: BASE, fetch: appFetch('abc1234'), expectVersion: 'def5678' });
    const version = results.find((r) => r.name === 'SERVICE_VERSION matches the deployed tag');
    expect(version?.ok).toBe(false);
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
  });

  it('checks error reporting only when asked, and fails when the deployed instance reports differently (MUT-148 D4)', async () => {
    const unasked = await runSmoke({ baseUrl: BASE, fetch: appFetch() });
    expect(unasked.some((r) => r.name === 'Error reporting matches the release')).toBe(false);

    const expectedOff = await runSmoke({ baseUrl: BASE, fetch: appFetch(), expectErrorReporting: 'off' });
    expect(expectedOff.find((r) => r.name === 'Error reporting matches the release')?.ok).toBe(true);

    const expectedOn = await runSmoke({ baseUrl: BASE, fetch: appFetch(), expectErrorReporting: 'on' });
    const check = expectedOn.find((r) => r.name === 'Error reporting matches the release');
    expect(check).toMatchObject({ ok: false, detail: 'off vs on' });
    expect(expectedOn.filter((r) => !r.ok)).toHaveLength(1);
  });

  it('with an admin token alone, proves a firm with no owner is refused and makes nothing', async () => {
    const store = new MemoryLedgerStore();
    const results = await runSmoke({ baseUrl: BASE, fetch: appFetch(undefined, store), adminToken: ADMIN_TOKEN });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.filter((r) => r.name.startsWith('admin:')).map((r) => [r.name, r.detail])).toEqual([['admin: a firm with no owner is refused → 422 OWNER_REQUIRED', '422 OWNER_REQUIRED']]);
    const lax = await runSmoke({ baseUrl: BASE, fetch: appFetch(undefined, undefined, false), adminToken: ADMIN_TOKEN });
    expect(lax.filter((r) => !r.ok).map((r) => r.name)).toEqual(['admin: a firm with no owner is refused → 422 OWNER_REQUIRED']);
  });

  it('asks a GET that got no answer again, at most three times, and never repeats a failed answer or a POST', async () => {
    const app = appFetch();
    const asked: string[] = [];
    const flaky = (path: string, losses: number): Fetch => async (input, init) => {
      asked.push(input.slice(BASE.length));
      if (input === `${BASE}${path}` && asked.filter((p) => p === path).length <= losses) throw new DOMException('timed out', 'TimeoutError');
      return app(input, init);
    };
    const results = await runSmoke({ baseUrl: BASE, fetch: flaky('/openapi.json', 2) });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(asked.filter((p) => p === '/openapi.json')).toHaveLength(3);
    asked.length = 0;
    await expect(runSmoke({ baseUrl: BASE, fetch: flaky('/openapi.json', 3) })).rejects.toThrow('timed out');
    asked.length = 0;
    await expect(runSmoke({ baseUrl: BASE, fetch: flaky('/admin/v1/organizations', 1) })).rejects.toThrow('timed out');
    expect(asked.filter((p) => p === '/admin/v1/organizations')).toHaveLength(1);
    asked.length = 0;
    await runSmoke({ baseUrl: BASE, fetch: async (input) => { asked.push(input); return new Response('{}', { status: 500 }); } });
    expect(asked.filter((u) => u.endsWith('/ready'))).toHaveLength(1);
  });

  it('with an owner too, provisions, validates, revokes and proves the revoked key is rejected', async () => {
    const lines: string[] = [];
    const store = new MemoryLedgerStore();
    await store.users.create({
      email: 'smoke-owner@example.com',
      displayName: 'Smoke Owner',
      passwordHash: null,
      locale: 'en',
      personal: { name: 'Smoke Owner', slug: 'smoke-owner', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
      at: new Date(),
    });
    const results = await runSmoke({ baseUrl: BASE, fetch: appFetch(undefined, store), adminToken: ADMIN_TOKEN, ownerEmail: 'smoke-owner@example.com', log: (l) => lines.push(l) });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    expect(results.map((r) => r.name)).toContain('revoked key → 401 API_KEY_REVOKED');
    // The secret is printed exactly once by provision.ts, never by the smoke run.
    expect(lines.join('\n')).not.toMatch(/mut_test_[a-z0-9]{8}_/i);
  });

  it('checks the AASA lists the accountant invite link only where the service serves one (MUT-558)', async () => {
    const name = `GET /.well-known/apple-app-site-association lists ${ACCOUNTANT_INVITE_APPLINK}`;
    const lines: string[] = [];
    const none = await runSmoke({ baseUrl: BASE, fetch: appFetch(), log: (l) => lines.push(l) });
    expect(none.some((r) => r.name === name)).toBe(false);
    expect(lines.join('\n')).toContain(`skip  ${name}`);

    const app = createApp({
      store: new MemoryLedgerStore(),
      logger: pino({ level: 'silent' }),
      rateLimiter: new SlidingWindowRateLimiter(1000),
      adminToken: ADMIN_TOKEN,
      keyEnvironment: 'test',
      version: '0.1.0-test',
      portal: { distDir: portalDistDir },
      appAssociation: { appleTeamId: 'TEAMID1234', appleBundleId: 'com.example.app', androidPackageName: 'com.example.app', androidSha256Fingerprints: ['AA:BB'] },
    });
    const served = await runSmoke({ baseUrl: BASE, fetch: async (input, init) => app.request(input.slice(BASE.length), init) });
    expect(served.find((r) => r.name === name)).toMatchObject({ ok: true });
    expect(served.filter((r) => !r.ok)).toEqual([]);

    const stale: Fetch = async (input, init) =>
      input.endsWith('/.well-known/apple-app-site-association')
        ? Response.json({ applinks: { details: [{ appID: 'TEAMID1234.com.example.app', paths: ['/capture*'] }] } })
        : appFetch()(input, init);
    const missing = await runSmoke({ baseUrl: BASE, fetch: stale });
    expect(missing.find((r) => r.name === name)).toMatchObject({ ok: false, detail: 'status 200, not listed' });
    // MUT-1098: the owner invite path is checked the same way, so a stale document fails both.
    expect(missing.find((r) => r.name === `GET /.well-known/apple-app-site-association lists ${OWNER_INVITE_APPLINK}`)).toMatchObject({ ok: false, detail: 'status 200, not listed' });
    expect(served.find((r) => r.name === `GET /.well-known/apple-app-site-association lists ${OWNER_INVITE_APPLINK}`)).toMatchObject({ ok: true });
    expect(missing.filter((r) => !r.ok)).toHaveLength(2);
  });

  it('reports a failure, not a crash, when the service is unreachable or not JSON', async () => {
    const broken: Fetch = async () => new Response('<html>502</html>', { status: 502 });
    const results = await runSmoke({ baseUrl: BASE, fetch: broken });
    expect(results.every((r) => !r.ok)).toBe(true);
    expect(results[0]?.detail).toContain('status 502');
  });

  it('stops the provisioning round trip after the first failed admin call', async () => {
    const wrongToken = await runSmoke({ baseUrl: BASE, fetch: appFetch(), adminToken: 'not-the-admin-token-not-the-admin-token-x' });
    const adminSteps = wrongToken.filter((r) => r.name.startsWith('admin:'));
    expect(adminSteps).toHaveLength(1);
    expect(adminSteps[0]?.ok).toBe(false);
  });
});

describe('parseBaseUrl (the --url argument of `npm run smoke`)', () => {
  it('accepts an absolute http(s) URL and strips trailing slashes', () => {
    expect(parseBaseUrl('https://service-abc.a.run.app/')).toBe('https://service-abc.a.run.app');
    expect(parseBaseUrl('http://localhost:8787')).toBe('http://localhost:8787');
  });

  it('rejects an empty value, which is what an unset shell variable expands to', () => {
    // deploy.sh and DEPLOYMENT.md §3 pass "$URL"; if `terraform output -raw service_url`
    // failed, that is "" and fetch would otherwise crash on "Failed to parse URL from /health".
    expect(() => parseBaseUrl('')).toThrow(/--url/);
    expect(() => parseBaseUrl('   ')).toThrow(/--url/);
  });

  it('rejects a relative path and a non-http scheme', () => {
    expect(() => parseBaseUrl('/health')).toThrow(/absolute http/);
    expect(() => parseBaseUrl('service.a.run.app')).toThrow(/absolute http/);
    expect(() => parseBaseUrl('ftp://service.a.run.app')).toThrow(/absolute http/);
  });
});
