#!/usr/bin/env node
/**
 * MUT-2413 QA: a stand-in for the Tax Authority's sign-in (SHAAM's `longtimetoken` OAuth), the half that connecting a
 * profile talks to, as server/src/jurisdictions/il/tax-authority/client.ts calls it:
 *
 *   GET  /longtimetoken/oauth2/authorize   signs in and consents at once, 302 back with ?code&state
 *   POST /longtimetoken/oauth2/token       a code (single use) or a refresh token → tokens
 *
 * It listens on 127.0.0.1:3941 (TAX_AUTHORITY_STUB_PORT). Point a local API at it, no real credentials:
 *
 *   TAX_AUTHORITY_ENV=sandbox
 *   TAX_AUTHORITY_BASE_URL=http://127.0.0.1:3941
 *   TAX_AUTHORITY_CLIENT_ID=qa-stub
 *   TAX_AUTHORITY_CLIENT_SECRET=qa-stub-secret
 *   TAX_AUTHORITY_REDIRECT_URI=http://127.0.0.1:8787/v1/issuing/tax-authority/callback
 *
 * How the next connects end: `POST /__qa/outcome {"outcome":"connected"|"refused"|"failed"}` (default connected).
 * `refused` answers access_denied, as an owner who does not consent; `failed` refuses the code at the token step.
 * `GET /__qa/outcome` reads it. The `plan` outcome is the API's own (the payer's plan), not the stub's.
 *
 * Allocation numbers and the file services are not here: they answer 404. Redirects go only to the API's callback on a
 * loopback host. A QA tool, never deployed: it keeps everything in memory.
 */
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import { assertPortFree } from '../support/port-check.mjs';

const PORT = Number(process.env.TAX_AUTHORITY_STUB_PORT ?? 3941);
const CLIENT_ID = 'qa-stub';
const CLIENT_SECRET = 'qa-stub-secret';
const CALLBACK_PATH = '/v1/issuing/tax-authority/callback';
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const OUTCOMES = ['connected', 'refused', 'failed'];
const CODE_TTL_MS = 60_000;
const ACCESS_SECONDS = 600;

let outcome = 'connected';
/** code → { redirectUri, expiresAt } */
const codes = new Map();
/** Live refresh tokens; each is single use, as the real ones. */
const refreshTokens = new Set();

const token = () => randomBytes(24).toString('base64url');

function send(res, status, body, headers = {}) {
  const json = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { ...(json ? { 'content-type': 'application/json' } : {}), 'cache-control': 'no-store', ...headers });
  res.end(json);
}

async function textOf(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

function allowedRedirect(uri) {
  if (!URL.canParse(uri)) return false;
  const url = new URL(uri);
  return url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname) && url.pathname === CALLBACK_PATH && !url.search && !url.hash;
}

function authorize(res, query) {
  const redirectUri = query.get('redirect_uri') ?? '';
  if (query.get('client_id') !== CLIENT_ID || query.get('response_type') !== 'code' || !allowedRedirect(redirectUri)) {
    return send(res, 400, { error: 'invalid_request', error_description: 'unknown client, response_type or redirect_uri' });
  }
  const back = new URL(redirectUri);
  if (query.has('state')) back.searchParams.set('state', query.get('state'));
  if (outcome === 'refused') {
    back.searchParams.set('error', 'access_denied');
  } else {
    const code = token();
    codes.set(code, { redirectUri, expiresAt: Date.now() + CODE_TTL_MS });
    back.searchParams.set('code', code);
  }
  console.log(`[tax-authority-stub] authorize: ${outcome}`);
  return send(res, 302, undefined, { location: back.toString() });
}

/** The code exchange sends Basic credentials; a refresh sends them in the form. */
function knownClient(req, form) {
  const basic = `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`;
  return req.headers.authorization === basic || (form.get('client_id') === CLIENT_ID && form.get('client_secret') === CLIENT_SECRET);
}

function grantAccepted(form) {
  if (form.get('grant_type') === 'refresh_token') return refreshTokens.delete(form.get('refresh_token'));
  if (form.get('grant_type') !== 'authorization_code' || outcome === 'failed') return false;
  const grant = codes.get(form.get('code'));
  codes.delete(form.get('code'));
  return Boolean(grant) && grant.expiresAt > Date.now() && grant.redirectUri === form.get('redirect_uri');
}

async function exchange(req, res) {
  const form = new URLSearchParams(await textOf(req));
  if (!knownClient(req, form)) return send(res, 401, { error: 'invalid_client' });
  if (!grantAccepted(form)) return send(res, 400, { error: 'invalid_grant' });
  const refresh = token();
  refreshTokens.add(refresh);
  return send(res, 200, { token_type: 'Bearer', access_token: token(), expires_in: ACCESS_SECONDS, refresh_token: refresh, consented_on: Math.floor(Date.now() / 1000), scope: form.get('scope') ?? '' });
}

async function setOutcome(req, res) {
  const { outcome: next } = JSON.parse((await textOf(req)) || '{}');
  if (!OUTCOMES.includes(next)) return send(res, 422, { error: `outcome must be one of ${OUTCOMES.join(', ')}` });
  outcome = next;
  return send(res, 200, { outcome });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://stub');
    const route = `${req.method} ${url.pathname}`;
    if (route === 'GET /longtimetoken/oauth2/authorize') return authorize(res, url.searchParams);
    if (route === 'POST /longtimetoken/oauth2/token') return await exchange(req, res);
    if (route === 'GET /__qa/outcome') return send(res, 200, { outcome });
    if (route === 'POST /__qa/outcome') return await setOutcome(req, res);
    return send(res, 404, { error: 'not_found' });
  } catch (error) {
    console.error('[tax-authority-stub]', error);
    return send(res, 500, { error: 'server_error' });
  }
});

await assertPortFree(PORT, 'tax-authority-stub');
server.listen(PORT, '127.0.0.1', () => {
  console.log(`[tax-authority-stub] the Tax Authority's sign-in at http://127.0.0.1:${PORT} (connects end: ${outcome})`);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)));
