#!/usr/bin/env node
/**
 * MUT-596 / MUT-597 QA: makes a local MTB3A API know the stub office's people (malafat-people.mjs), through the API
 * the way production gets there, never the database:
 *
 *   1. the firm: the operator creates it, its organization key binds it to the stub's tenant (MUT-594), and the
 *      member sync lists all three people as seats;
 *   2. `existing`: an MTB3A account with a password (EXISTING_PASSWORD), never connected to Malafat;
 *   3. `linked`: signed in with Malafat once, headlessly (start → stub authorize → callback → exchange → consent),
 *      which creates the account and claims the seat.
 * `new` is left as a seat only: their first Sign in with Malafat creates the account.
 *   4. Connected apps (MUT-593): the stub registered as Malafat's confidential client, the firm's delegation switch
 *      on, and `linked`'s live delegated grant (authorize → approve as rana → token with the stub's signed
 *      assertion). Skipped, with a note, when the API runs without MALAFAT_DELEGATION.
 *
 *   node qa/stubs/malafat-seed.mjs [--api http://localhost:8791] [--portal <portal origin>] [--admin-token …]
 *   node qa/stubs/malafat-seed.mjs --grant [--api …] [--admin-token …]
 *   node qa/stubs/malafat-seed.mjs --issuing [--api …] [--portal …]
 *   node qa/stubs/malafat-seed.mjs --fix-server <port> [--api …]
 *
 * `--issuing` (MUT-727, epic MUT-713): the same firm, set up the way Malafat sets up invoicing on a firm it manages, for the
 * portal's and the phone's issuing QA. Needs everything above plus an API started with MALAFAT_FIRM_ISSUING=true (the
 * portal-selfservice env starts it so with QA_MALAFAT_FIRM_ISSUING=true). On top of the three people it adds a Bookkeeper,
 * and creates the organization key with `firm:write`, `customers:write` and `projects:write`; registers a step-up key
 * (its private half goes to qa/.state/malafat-step-up-key.json); sets the delegation's return host; pushes the brand pack
 * (name and address in ar, he and en, contacts, logo; no stamp: the one optional item missing); has the Partner's
 * delegated token save the invoicing items (VAT file, dealer type) and the numbering answer; and syncs one client with one
 * matter. Result: rana@sader.law (Partner), bookkeeper@sader.law (Bookkeeper) and nadia@sader.law (Submitter) sign in with
 * Malafat; the firm is Ready to issue. `--missing numbering|address` leaves that item out so the setup lists it.
 *
 * `--grant` (MUT-597, for the Flutter repo's qa-malafat-grant-state.sh): on an already seeded database, signs
 * `linked` in with Malafat again and makes step 4 again: a live delegated grant for ios.settings.connected-apps,
 * which disconnects it every run. The stub's key pair lives only as long as the stub, so the confidential client
 * is registered again each time.
 *
 * The stub (malafat-oauth.mjs) must be running and the API started with MALAFAT_SIGN_IN=true and
 * MALAFAT_ORIGIN_TEMPLATE=http://{slug}.lvh.me:3939; for step 4 also MALAFAT_DELEGATION=true,
 * OAUTH_CLIENT_LOCAL_HTTP=true and OAUTH_DERIVE_KEY. `--portal` is the API's PORTAL_ORIGIN (default: the API's). Run once per fresh database: a second run finds the firm
 * there and stops.
 */
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { BOOKKEEPER, EXISTING_PASSWORD, OFFICE, PEOPLE, TENANT_SLUG } from './malafat-people.mjs';

const { values } = parseArgs({
  options: {
    api: { type: 'string', default: process.env.MALAFAT_SEED_API ?? 'http://localhost:8791' },
    portal: { type: 'string' },
    'admin-token': { type: 'string', default: process.env.MUTABA3A_ADMIN_TOKEN ?? 'qa-portal-selfservice-admin-token-0123456789' },
    grant: { type: 'boolean', default: false },
    issuing: { type: 'boolean', default: false },
    missing: { type: 'string' },
    'fix-server': { type: 'string' },
  },
});
const API = values.api.replace(/\/$/, '');
const ADMIN = { 'x-admin-token': values['admin-token'] };
/** PORTAL_ORIGIN: web sign-ins must come from it, and it is the OAuth issuer (resource `/v1`, token audience). */
const PORTAL_ORIGIN = (values.portal ?? API).replace(/\/$/, '');
const PORTAL = { origin: PORTAL_ORIGIN };
const STUB = `http://${TENANT_SLUG}.lvh.me:${process.env.MALAFAT_STUB_PORT ?? 3939}`;
const CURRENCY = 'ILS';
/** MUT-727: where the firm's Malafat lives (https only: the Tax Authority return and the brand pack's links). */
const RETURN_HOST = 'https://sader.malafat.app';
const TIMEZONE = 'Asia/Jerusalem';

async function call(method, path, { body, headers = {}, expect = [200, 201] } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    redirect: 'manual',
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!expect.includes(res.status)) throw Object.assign(new Error(`${method} ${path}: ${res.status} ${text}`), { status: res.status, json });
  return { res, json };
}

/** A redirect hop, manual so each Location can be checked; the stub hop names who it signs in as. */
async function hop(url, headers = {}) {
  const res = await fetch(url, { redirect: 'manual', headers });
  const location = res.headers.get('location');
  if (res.status !== 302 || !location) throw new Error(`${url}: expected a redirect, got ${res.status} ${await res.text()}`);
  return new URL(location, url).toString();
}

/** A run on a database an earlier run seeded: nothing left to make. */
function seeded(why) {
  console.log(`[malafat-seed] ${why}: this database is seeded`);
  process.exit(0);
}

/** The firm's organization key (Malafat's), kept for the issuing steps. */
let orgKey = '';

/** MUT-2651: every firm has one owner; this account owns the QA office and never signs in. */
const FIRM_OWNER_EMAIL = 'qa-firm-owner@malafat.qa';

async function firm() {
  // 409: a seeded database already has the account.
  await call('POST', '/admin/v1/users', { headers: ADMIN, body: { email: FIRM_OWNER_EMAIL, displayName: 'QA Firm Owner', defaultCurrency: CURRENCY, timezone: TIMEZONE, locale: 'ar' }, expect: [201, 409] });
  let org;
  try {
    org = await call('POST', '/admin/v1/organizations', { headers: ADMIN, body: { ownerEmail: FIRM_OWNER_EMAIL, name: OFFICE.tenant_name, defaultCurrency: CURRENCY, timezone: TIMEZONE } });
  } catch (error) {
    // MUT-2662: a second run stops here (the firm's slug is taken), before the bind below.
    if (error.status === 409) seeded(`${OFFICE.tenant_name} exists`);
    throw error;
  }
  const organizationId = org.json.id;
  const key = await call('POST', `/admin/v1/organizations/${organizationId}/api-keys`, { headers: ADMIN, body: { name: 'Malafat (QA stub)', scopes: values.issuing ? ['integration:write', 'customers:write', 'projects:write'] : ['integration:write'] } });
  const auth = { authorization: `Bearer ${key.json.secret}` };
  try {
    await call('POST', '/v1/integration/bind', { headers: { ...auth, 'idempotency-key': `qa-bind-${OFFICE.tenant_id}` }, body: { provider: 'MALAFAT', externalTenantId: OFFICE.tenant_id, displayName: OFFICE.tenant_name } });
  } catch (error) {
    if (error.status === 409) seeded(`${OFFICE.tenant_id} is already bound`);
    throw error;
  }
  orgKey = key.json.secret;
  const members = [...Object.values(PEOPLE), ...(values.issuing ? [BOOKKEEPER] : [])].map(({ sub, email, role }) => ({ subject: sub, email, role }));
  await call('PUT', '/v1/integration/members', { headers: { ...auth, 'idempotency-key': `qa-members-${Date.now()}` }, body: { members } });
  return organizationId;
}

async function existingAccount() {
  const person = PEOPLE.existing;
  const created = await call('POST', '/admin/v1/users', { headers: ADMIN, body: { email: person.email, displayName: person.name, defaultCurrency: CURRENCY, timezone: TIMEZONE, locale: person.locale } });
  const token = new URL(created.json.setupLink.url).hash.slice(1);
  const check = await call('POST', '/v1/account-setup/check', { headers: PORTAL, body: { token } });
  await call('POST', '/v1/account-setup', { headers: PORTAL, body: { token, password: EXISTING_PASSWORD, acceptedTermsVersion: check.json.termsVersion } });
}

async function linkedAccount(person = 'linked') {
  const qaPerson = typeof person === 'string' ? person : JSON.stringify(person);
  // The browser binding (MUT-596): /start's flow cookie goes back with the exchange, as a browser's would.
  const started = await fetch(`${API}/v1/auth/malafat/start?tenant=${TENANT_SLUG}&client=web`, { redirect: 'manual' });
  const flowCookie = started.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const toStub = new URL(started.headers.get('location') ?? '', API).toString();
  const toCallback = await hop(toStub, { 'x-qa-person': qaPerson });
  const back = await hop(toCallback);
  const result = new URLSearchParams(new URL(back).hash.slice(1)).get('result');
  if (!result) throw new Error(`the callback returned no result: ${back}`);
  const exchanged = await call('POST', '/v1/auth/malafat/exchange', { headers: { ...PORTAL, cookie: flowCookie }, body: { result } });
  if (exchanged.json.state !== 'needs_consent') throw new Error(`expected needs_consent for a new account, got ${exchanged.json.state}`);
  const consent = await call('POST', '/v1/auth/malafat/consent', { headers: PORTAL, body: { ticket: exchanged.json.ticket, defaultCurrency: CURRENCY, timezone: TIMEZONE } });
  return sessionCookieOf(consent.res);
}

/** The portal session the sign-in set, as a Cookie header. */
function sessionCookieOf(res) {
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  if (!cookie) throw new Error('the sign-in set no session cookie');
  return cookie;
}

async function connectedApp(organizationId, cookie) {
  const redirect = `${STUB}/mtb3a/callback`;
  let client;
  try {
    client = await call('POST', '/admin/v1/oauth/confidential-clients', { headers: ADMIN, body: { name: 'Malafat', redirectUris: [redirect], jwksUri: `${STUB}/.well-known/mtb3a-jwks.json` } });
  } catch (error) {
    if (error.status === 404 || error.status === 503 || error.status === 422) {
      console.log(`[malafat-seed] no Connected apps row: the API needs MALAFAT_DELEGATION=true, OAUTH_CLIENT_LOCAL_HTTP=true and OAUTH_DERIVE_KEY (${error.message})`);
      return false;
    }
    throw error;
  }
  const clientId = client.json.clientId;
  await call('POST', `/admin/v1/organizations/${organizationId}/malafat-delegation`, { headers: ADMIN, body: { enabled: true, ...(values.issuing ? { returnHosts: [RETURN_HOST] } : {}) } });
  const verifier = 'qa-malafat-delegated-verifier-0123456789-abcdefgh';
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const resource = `${PORTAL_ORIGIN}/v1`;
  const query = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', state: 'qa-seed', resource, malafat_tenant: OFFICE.tenant_id });
  const toConsent = await hop(`${API}/oauth/authorize?${query}`, { cookie });
  const requestId = new URL(toConsent).searchParams.get('request');
  if (!requestId) throw new Error(`authorize did not ask for consent: ${toConsent}`);
  const decided = await call('POST', `/v1/oauth/requests/${requestId}/decision`, { headers: { ...PORTAL, cookie }, body: { decision: 'approve' } });
  const code = new URL(decided.json.redirectTo).searchParams.get('code');
  const aud = `${PORTAL_ORIGIN}/oauth/token`;
  const signed = await fetch(`${STUB}/__qa/assertion`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId, aud }) }).then((r) => r.json());
  const token = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: redirect, resource, client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer', client_assertion: signed.assertion }),
  });
  if (!token.ok) throw new Error(`token: ${token.status} ${await token.text()}`);
  const tokens = await token.json();
  return { clientId, accessToken: tokens.access_token };
}

/** `--grant`: `linked`, already an account, signs in with Malafat (no consent step) and gets a live grant again. */
async function grantAgain() {
  const started = await fetch(`${API}/v1/auth/malafat/start?tenant=${TENANT_SLUG}&client=web`, { redirect: 'manual' });
  const flowCookie = started.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
  const toStub = new URL(started.headers.get('location') ?? '', API).toString();
  const back = await hop(await hop(toStub, { 'x-qa-person': 'linked' }));
  const result = new URLSearchParams(new URL(back).hash.slice(1)).get('result');
  if (!result) throw new Error(`the callback returned no result: ${back}`);
  const exchanged = await call('POST', '/v1/auth/malafat/exchange', { headers: { ...PORTAL, cookie: flowCookie }, body: { result } });
  if (exchanged.json.state !== 'signed_in') {
    throw new Error(`${PEOPLE.linked.email} is not a linked account here (got ${exchanged.json.state}); seed the database without --grant first`);
  }
  const firmProfile = exchanged.json.me.profiles.find((p) => p.managedInMalafat);
  if (!firmProfile) throw new Error(`${PEOPLE.linked.email} has no Malafat-managed firm profile`);
  if (!(await connectedApp(firmProfile.id, sessionCookieOf(exchanged.res)))) process.exit(1);
  console.log(`[malafat-seed] ${PEOPLE.linked.email}: a live Malafat grant on firm ${firmProfile.id} (Connected apps)`);
  process.exit(0);
}


/** An ES256 compact JWS over `claims` (what Malafat's step-up assertion is), signed with `privateKey`. */
function signStepUp(privateKey, kid, claims) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const input = `${part({ alg: 'ES256', kid, typ: 'JWT' })}.${part(claims)}`;
  return `${input}.${sign('sha256', Buffer.from(input), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

/** MUT-727: invoicing on the firm, the way Malafat sets it up (see the header). */
async function issuingSetup(organizationId, cookie, connected) {
  if (!connected) throw new Error('--issuing needs the delegated grant: start the API with MALAFAT_DELEGATION=true, OAUTH_CLIENT_LOCAL_HTTP=true and OAUTH_DERIVE_KEY');
  const org = { authorization: `Bearer ${orgKey}` };
  const idem = (name) => ({ 'idempotency-key': `qa-issuing-${name}-${OFFICE.tenant_id}` });
  // The step-up key: public half to MTB3A, private half to a file for any run that signs its own assertions.
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const kid = 'qa-step-up';
  const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig' };
  await call('PUT', '/v1/integration/step-up-key', { headers: org, body: { jwk } });
  mkdirSync(new URL('../.state/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../.state/malafat-step-up-key.json', import.meta.url), JSON.stringify({ kid, privateJwk: pair.privateKey.export({ format: 'jwk' }), clientId: connected.clientId, tenant: OFFICE.tenant_id }, null, 2));
  // MUT-1883: the brand pack is retired (410); branding is MTB3A's own record, so nothing is pushed.
  writeFileSync(new URL('../.state/malafat-org-key.json', import.meta.url), JSON.stringify({ orgKey, tenant: OFFICE.tenant_id }));
  // The invoicing items and the numbering answer, saved by the Partner from Malafat (delegated token + a fresh step-up each).
  const me = await call('GET', '/v1/me', { headers: { cookie } });
  const asPartner = () => {
    const now = Math.floor(Date.now() / 1000);
    const assertion = signStepUp(pair.privateKey, kid, { iss: connected.clientId, aud: 'mtb3a-issuing', sub: me.json.user.id, tid: OFFICE.tenant_id, amr: ['otp'], auth_time: now - 60, iat: now, exp: now + 120, jti: randomUUID() });
    return { authorization: `Bearer ${connected.accessToken}`, 'x-mutaba3a-profile': organizationId, 'x-malafat-step-up': assertion };
  };
  await call('PUT', '/v1/issuer', { headers: asPartner(), body: { vatId: '123456782', dealerType: 'COMPANY', legalName: 'Sader Law Office' } });
  // MUT-1883: identity and branding are MTB3A's (a Malafat token is refused), so the Partner's own session saves them.
  const brandHeaders = { ...PORTAL, cookie, 'x-mutaba3a-profile': organizationId };
  await putIssuerAsSession(brandHeaders, issuerBody(values.missing === 'address'));
  if (values.missing !== 'numbering') await call('PUT', '/v1/issuing/numbering', { headers: asPartner(), body: { alreadyIssuing: false } });
  // One client with one matter, synced as Malafat syncs them.
  const customer = await call('POST', '/v1/customers', { headers: { ...org, ...idem('customer') }, body: { name: 'Haddad', externalReference: { provider: 'MALAFAT', externalId: 'qa-client-haddad' } } });
  await call('POST', '/v1/projects', { headers: { ...org, ...idem('project') }, body: { customerId: customer.json.id, name: 'Haddad v. State', currency: CURRENCY, externalReference: { provider: 'MALAFAT', externalId: 'qa-matter-haddad' } } });
  // The Bookkeeper and the Submitter get their accounts by signing in with Malafat once, as their phones do.
  await linkedAccount(BOOKKEEPER);
  await linkedAccount(PEOPLE.new);
  console.log(`[malafat-seed] issuing: firm ${organizationId} ready${values.missing ? ` except ${values.missing}` : ''}; Partner ${PEOPLE.linked.email}, Bookkeeper ${BOOKKEEPER.email}, Submitter ${PEOPLE.new.email} (all Sign in with Malafat); client Haddad, matter "Haddad v. State"; step-up key in qa/.state/malafat-step-up-key.json`);
}

/** A session's save of the issuer carries the version it read (If-Match). */
async function putIssuerAsSession(headers, body) {
  const current = await call('GET', '/v1/issuer', { headers });
  const version = current.json.version ?? current.json.issuerVersion ?? 0;
  await call('PUT', '/v1/issuer', { headers: { ...headers, 'if-match': String(version) }, body });
}

/** The firm's issuer identity as the Partner saves it from Malafat (MUT-1883: the address is MTB3A's record now, saved by the Partner's token). */
function issuerBody(withoutAddress) {
  return { vatId: '123456782', dealerType: 'COMPANY', legalName: 'Sader Law Office', email: 'office@sader.law', phone: '0501234567', ...(withoutAddress ? {} : { address: 'Main St 1', city: 'Nazareth' }) };
}

/**
 * `--fix-server <port>` (the phone's issuing QA, MUT-728, MUT-1883): stands in for Malafat's own settings page on an already seeded
 * database. POST /fix/address completes the address the way the Partner does, POST /reset/address takes it away, POST /fix/numbering
 * answers the numbering question. Each call signs the Partner in headlessly, takes a delegated token and a fresh step-up, as the
 * seed does. Runs until stopped.
 */
async function fixServer(port) {
  const { createServer } = await import('node:http');
  const { readFileSync } = await import('node:fs');
  const { createPrivateKey } = await import('node:crypto');
  const stepUp = JSON.parse(readFileSync(new URL('../.state/malafat-step-up-key.json', import.meta.url), 'utf8'));
  const partnerSession = async () => {
    const started = await fetch(`${API}/v1/auth/malafat/start?tenant=${TENANT_SLUG}&client=web`, { redirect: 'manual' });
    const flowCookie = started.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const toStub = new URL(started.headers.get('location') ?? '', API).toString();
    const back = await hop(await hop(toStub, { 'x-qa-person': 'linked' }));
    const result = new URLSearchParams(new URL(back).hash.slice(1)).get('result');
    const exchanged = await call('POST', '/v1/auth/malafat/exchange', { headers: { ...PORTAL, cookie: flowCookie }, body: { result } });
    const profile = exchanged.json.me.profiles.find((p) => p.managedInMalafat);
    return { cookie: sessionCookieOf(exchanged.res), profileId: profile.id };
  };
  const partner = async () => {
    const { cookie, profileId } = await partnerSession();
    const profile = { id: profileId };
    const connected = await connectedApp(profile.id, cookie);
    const me = await call('GET', '/v1/me', { headers: { cookie } });
    const privateKey = createPrivateKey({ key: stepUp.privateJwk, format: 'jwk' });
    return () => {
      const now = Math.floor(Date.now() / 1000);
      const assertion = signStepUp(privateKey, stepUp.kid, { iss: connected.clientId, aud: 'mtb3a-issuing', sub: me.json.user.id, tid: OFFICE.tenant_id, amr: ['otp'], auth_time: now - 60, iat: now, exp: now + 120, jti: randomUUID() });
      return { authorization: `Bearer ${connected.accessToken}`, 'x-mutaba3a-profile': profile.id, 'x-malafat-step-up': assertion };
    };
  };
  createServer(async (req, res) => {
    res.setHeader('access-control-allow-origin', '*');
    try {
      if (req.url === '/health') {
        res.end('ok');
        return;
      }
      const action = req.method === 'POST' ? req.url : '';
      if (action === '/fix/address' || action === '/reset/address') {
        const { cookie, profileId } = await partnerSession();
        const body = action === '/fix/address' ? issuerBody(false) : { ...issuerBody(true), address: '', city: '' };
        await putIssuerAsSession({ ...PORTAL, cookie, 'x-mutaba3a-profile': profileId }, body);
      } else if (action === '/fix/numbering') {
        const asPartner = await partner();
        await call('PUT', '/v1/issuing/numbering', { headers: asPartner(), body: { alreadyIssuing: false } });
      } else {
        res.statusCode = 404;
        res.end('not found');
        return;
      }
      res.end('done');
    } catch (error) {
      res.statusCode = 500;
      res.end(String(error.message));
    }
  }).listen(Number(port), '127.0.0.1', () => console.log(`[malafat-seed] fix server on http://127.0.0.1:${port}`));
  await new Promise(() => {});
}

if (values['fix-server']) await fixServer(values['fix-server']);
if (values.grant) await grantAgain();

const organizationId = await firm();
await existingAccount();
const cookie = await linkedAccount();
const connected = await connectedApp(organizationId, cookie);
if (values.issuing) await issuingSetup(organizationId, cookie, connected);
console.log(`[malafat-seed] firm ${organizationId} (${OFFICE.tenant_id}); existing: ${PEOPLE.existing.email} / "${EXISTING_PASSWORD}"; linked: ${PEOPLE.linked.email}${connected ? ' (Malafat in Connected apps)' : ''}; new: ${PEOPLE.new.email} (seat only)`);
