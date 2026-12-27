/**
 * Post-deploy smoke checks (scripts/deploy.sh step 5; `npm run smoke`).
 *
 * Pure over an injected `fetch`, so the same checks run against a live Cloud
 * Run URL and, in tests, against the in-memory app. Prints no secrets: the
 * provisioning round trip reports statuses and codes only.
 */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface SmokeOptions {
  baseUrl: string;
  fetch: Fetch;
  /** With a token the run also proves that a firm with no owner is refused (MUT-2651). */
  adminToken?: string | undefined;
  /** With a token and an active account's address: provisions an organization that account owns, validates its key and revokes it. It stays. */
  ownerEmail?: string | undefined;
  /** When set, /health must report exactly this SERVICE_VERSION. */
  expectVersion?: string | undefined;
  /** MUT-148 D4: when set, /health must report exactly this, which proves the DSN reached (or stayed off) the instance. */
  expectErrorReporting?: 'on' | 'off' | undefined;
  /**
   * MUT-2404: `baseUrl` is the public front door. Operators' and jobs' paths are closed there by design (MUT-2233), so
   * they must answer 404 and the admin round trip is skipped: it runs against the service URL.
   */
  frontDoor?: boolean | undefined;
  log?: ((line: string) => void) | undefined;
}

export interface SmokeResult {
  name: string;
  ok: boolean;
  detail: string;
}

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

const TIMEOUT_MS = 15_000;
const ATTEMPTS = 3;

const AASA_PATH = '/.well-known/apple-app-site-association';
/** MUT-575: the accountant invite path the phone app claims (routes/well-known.ts). */
export const ACCOUNTANT_INVITE_APPLINK = '/accountant-invite*';
/** MUT-1098: the co-owner invite path the phone app claims (routes/well-known.ts). */
export const OWNER_INVITE_APPLINK = '/owner-invite*';

/** MUT-2404: closed to the public through the front door; the paths of scripts/check-edge-closed.sh (http/edge-closed.ts). */
export const FRONT_DOOR_CLOSED: ReadonlyArray<{ method: 'GET' | 'POST'; path: string }> = [
  { method: 'GET', path: '/openapi.json' },
  { method: 'POST', path: '/admin/v1/organizations' },
  { method: 'POST', path: '/jobs/v1/billing/monthly-summary-mail' },
];

/** A syntactically valid key whose prefix no deployment has issued. */
export const FORGED_KEY = 'mut_test_00000000_notarealkeynotarealkeynotarealkeynotareal';

/**
 * Validates the service base URL before any request is made and returns it
 * without trailing slashes. Throws a one-line, operator-readable error instead
 * of letting fetch fail with "Failed to parse URL from /health": the usual
 * cause is `--url "$URL"` with URL empty because `terraform output -raw
 * service_url` failed (the Cloud Run service does not exist yet).
 */
export function parseBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new Error('--url is empty; pass the service URL (e.g. --url https://<service>.a.run.app). ' +
      'If it came from `terraform output -raw service_url`, the Cloud Run service has not been created yet: re-run scripts/deploy.sh.');
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`--url must be an absolute http(s) URL, got "${trimmed}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`--url must be an absolute http(s) URL, got "${trimmed}"`);
  }
  return trimmed.replace(/\/+$/, '');
}

export async function runSmoke(options: SmokeOptions): Promise<SmokeResult[]> {
  const ctx = new SmokeContext(options);
  await ctx.unauthenticatedChecks();
  if (options.adminToken && !options.frontDoor) {
    await ctx.ownerRuleCheck(options.adminToken);
    if (options.ownerEmail) await ctx.provisioningRoundTrip(options.adminToken, options.ownerEmail);
  }
  return ctx.results;
}

class SmokeContext {
  readonly results: SmokeResult[] = [];
  private readonly base: string;

  constructor(private readonly options: SmokeOptions) {
    this.base = parseBaseUrl(options.baseUrl);
  }

  private record(ok: boolean, name: string, detail: string): void {
    this.results.push({ name, ok, detail });
    this.options.log?.(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`);
  }

  private async request(path: string, init: RequestInit = {}): Promise<Reply> {
    const { res, text } = await this.answer(path, init);
    try {
      return { status: res.status, body: JSON.parse(text) as Record<string, unknown> };
    } catch {
      return { status: res.status, body: { raw: text.slice(0, 200) } };
    }
  }

  /** The whole answer. A GET that gets none (a slow or lost connection) is asked again twice; an answer never is. */
  private async answer(path: string, init: RequestInit): Promise<{ res: Response; text: string }> {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const res = await this.options.fetch(`${this.base}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
        return { res, text: await res.text() };
      } catch (error) {
        if (attempt === ATTEMPTS || (init.method ?? 'GET') !== 'GET') throw error;
        this.options.log?.(`retry ${path} — ${error instanceof Error ? error.name : 'no answer'}`);
      }
    }
  }

  async unauthenticatedChecks(): Promise<void> {
    const health = await this.request('/health');
    this.record(health.status === 200 && health.body.status === 'ok', 'GET /health', `status ${health.status}, version ${String(health.body.version)}`);
    if (this.options.expectVersion) {
      this.record(health.body.version === this.options.expectVersion, 'SERVICE_VERSION matches the deployed tag', `${String(health.body.version)} vs ${this.options.expectVersion}`);
    }
    if (this.options.expectErrorReporting) {
      const actual = String(health.body.errorReporting);
      this.record(actual === this.options.expectErrorReporting, 'Error reporting matches the release', `${actual} vs ${this.options.expectErrorReporting}`);
    }

    const { res: portal } = await this.answer('/', {});
    const portalContentType = portal.headers.get('content-type') ?? '';
    const portalCsp = portal.headers.get('content-security-policy');
    this.record(
      portal.status === 200 && portalContentType.includes('text/html') && Boolean(portalCsp),
      'GET / (hosted portal)',
      `status ${portal.status}, content-type ${portalContentType}, csp ${portalCsp ? 'present' : 'missing'}`,
    );

    const ready = await this.request('/ready');
    this.record(ready.status === 200 && ready.body.status === 'ready', 'GET /ready (database reachable)', `status ${ready.status}`);

    if (this.options.frontDoor) {
      for (const { method, path } of FRONT_DOOR_CLOSED) {
        const closed = await this.request(path, { method });
        this.record(closed.status === 404, `${method} ${path} is closed through the front door → 404`, `status ${closed.status}`);
      }
    } else {
      const contract = await this.request('/openapi.json');
      this.record(contract.status === 200 && typeof contract.body.openapi === 'string', 'GET /openapi.json', `openapi ${String(contract.body.openapi)}`);
    }

    await this.appLinksCheck();

    const noKey = await this.request('/v1/integration');
    this.record(noKey.status === 401 && errorCode(noKey) === 'UNAUTHENTICATED', 'GET /v1/integration without a key → 401 UNAUTHENTICATED', `${noKey.status} ${errorCode(noKey)}`);

    const forged = await this.request('/v1/integration', { headers: { authorization: `Bearer ${FORGED_KEY}` } });
    this.record(forged.status === 401, 'GET /v1/integration with a forged key → 401', `${forged.status} ${errorCode(forged)}`);

    if (this.options.frontDoor) return;
    const noAdmin = await this.request('/admin/v1/organizations', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    this.record(noAdmin.status === 401, 'POST /admin/v1/organizations without X-Admin-Token → 401', `${noAdmin.status} ${errorCode(noAdmin)}`);
  }

  /**
   * MUT-558 (MUT-575): an accountant's invite link opens the phone app only if the AASA document lists it. 404 = this
   * service serves no app association (apple_team_id unset), so there is nothing to check; any other answer must be
   * the document, listing `/accountant-invite*` and (MUT-1098) `/owner-invite*`, one check each. Apple's CDN caches the
   * file for up to a day after a change.
   */
  private async appLinksCheck(): Promise<void> {
    const aasa = await this.request(AASA_PATH);
    for (const path of [ACCOUNTANT_INVITE_APPLINK, OWNER_INVITE_APPLINK]) {
      const name = `GET ${AASA_PATH} lists ${path}`;
      if (aasa.status === 404) {
        this.options.log?.(`skip  ${name} (no app association on this service)`);
        continue;
      }
      const details = (aasa.body.applinks as { details?: Array<{ paths?: unknown }> } | undefined)?.details ?? [];
      const listed = details.some((d) => Array.isArray(d.paths) && d.paths.includes(path));
      this.record(aasa.status === 200 && listed, name, `status ${aasa.status}, ${listed ? 'listed' : 'not listed'}`);
    }
  }

  /** MUT-2651 (ADR-792): no firm without an owner. The 422 also proves the token is accepted, and nothing is made. */
  async ownerRuleCheck(token: string): Promise<void> {
    const reply = await this.request('/admin/v1/organizations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin-token': token },
      body: JSON.stringify({ name: 'smoke', slug: `smoke-${Date.now().toString(36)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }),
    });
    const reason = (reply.body.error as { details?: { reason?: string } } | undefined)?.details?.reason ?? '';
    this.record(reply.status === 422 && reason === 'OWNER_REQUIRED', 'admin: a firm with no owner is refused → 422 OWNER_REQUIRED', `${reply.status} ${reason}`);
  }

  async provisioningRoundTrip(token: string, ownerEmail: string): Promise<void> {
    const headers = { 'content-type': 'application/json', 'x-admin-token': token };
    const stamp = Date.now().toString(36);
    const org = await this.request('/admin/v1/organizations', {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: `smoke ${stamp}`, slug: `smoke-${stamp}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', ownerEmail }),
    });
    this.record(org.status === 201, 'admin: create a throwaway organization', `status ${org.status}`);
    const organizationId = typeof org.body.id === 'string' ? org.body.id : undefined;
    if (!organizationId) return;

    const key = await this.request(`/admin/v1/organizations/${organizationId}/api-keys`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: 'smoke', scopes: ['integration:read'] }),
    });
    this.record(key.status === 201, 'admin: issue an API key', `status ${key.status}`);
    const secret = typeof key.body.secret === 'string' ? key.body.secret : undefined;
    const keyId = (key.body.apiKey as { id?: string } | undefined)?.id;
    if (!secret || !keyId) return;

    const validate = await this.request('/v1/integration', { headers: { authorization: `Bearer ${secret}` } });
    const orgOnWire = (validate.body.organization as { id?: string } | undefined)?.id;
    this.record(validate.status === 200 && orgOnWire === organizationId, 'GET /v1/integration with the new key → 200 for its own organization', `status ${validate.status}`);

    const revoke = await this.request(`/admin/v1/api-keys/${keyId}/revoke`, { method: 'POST', headers, body: JSON.stringify({ reason: 'smoke test' }) });
    this.record(revoke.status === 200, 'admin: revoke the smoke key', `status ${revoke.status}`);

    const afterRevoke = await this.request('/v1/integration', { headers: { authorization: `Bearer ${secret}` } });
    this.record(afterRevoke.status === 401 && errorCode(afterRevoke) === 'API_KEY_REVOKED', 'revoked key → 401 API_KEY_REVOKED', `${afterRevoke.status} ${errorCode(afterRevoke)}`);
    this.options.log?.(`note: organization smoke-${stamp} (${organizationId}) remains; organizations are never deleted (audit retention).`);
  }
}

function errorCode(reply: Reply): string {
  const err = reply.body.error as { code?: string } | undefined;
  return err?.code ?? '';
}
