import { parseArgs } from 'node:util';
import type { IntegrationProvider } from '../repositories/ports.js';
import { INTEGRATION_PROVIDERS, PARTNER_APPS } from '../platform/partner-apps.js';

/**
 * Operator CLI: create an organization and issue its first API key through
 * the admin API of a running service. Prints the secret once.
 *
 *   npm run provision -- --url https://<portal origin> --name "Sader Law Firm" \
 *       --owner nour@firm.ps --currency ILS --timezone Asia/Jerusalem --key-name "Malafat"
 *
 * MUT-2651: `--owner` is the email of the account that owns the new firm; make it first (`npm run provision:user`).
 *
 * `--no-key` creates the organization only (a firm that does not use Malafat
 * gets no live key printed to a terminal); `make create business` uses it.
 *
 * MUTABA3A_ADMIN_TOKEN is read from the environment, never from a flag, so it
 * does not land in shell history.
 */
const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'http://localhost:8787' },
    name: { type: 'string' },
    owner: { type: 'string' },
    slug: { type: 'string' },
    currency: { type: 'string', default: 'ILS' },
    timezone: { type: 'string', default: 'Asia/Jerusalem' },
    'key-name': { type: 'string', default: 'Malafat' },
    /** The partner app the key is for; its own scopes are the default. */
    provider: { type: 'string', default: 'MALAFAT' },
    scopes: { type: 'string' },
    'organization-id': { type: 'string' },
    'no-key': { type: 'boolean', default: false },
  },
});

const token = process.env.MUTABA3A_ADMIN_TOKEN;
if (!token) {
  console.error('MUTABA3A_ADMIN_TOKEN is not set');
  process.exit(1);
}

const headers = { 'content-type': 'application/json', 'x-admin-token': token };

async function call<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${values.url}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  const json = (await res.json()) as T & { error?: { code: string; message: string } };
  if (!res.ok) {
    console.error(`${path} → ${res.status} ${json.error?.code}: ${json.error?.message}`);
    process.exit(1);
  }
  return json;
}

let organizationId = values['organization-id'];
if (!organizationId) {
  if (!values.name) {
    console.error('--name is required when --organization-id is not given');
    process.exit(1);
  }
  if (!values.owner) {
    console.error('--owner <email> is required: every firm has one owner (make the account first with `npm run provision:user`)');
    process.exit(1);
  }
  const org = await call<{ id: string; slug: string }>('/admin/v1/organizations', {
    name: values.name,
    ownerEmail: values.owner,
    ...(values.slug ? { slug: values.slug } : {}),
    defaultCurrency: values.currency,
    timezone: values.timezone,
  });
  organizationId = org.id;
  console.log(`organization ${org.slug} = ${org.id}`);
}

if (values['no-key']) {
  if (values['organization-id']) {
    console.error('--no-key does nothing with --organization-id: there is nothing left to create');
    process.exit(1);
  }
  process.exit(0);
}

const provider = INTEGRATION_PROVIDERS.find((p): p is IntegrationProvider => p === values.provider);
if (!provider) {
  console.error(`--provider is one of ${INTEGRATION_PROVIDERS.join(', ')}`);
  process.exit(1);
}
const { required, optional } = PARTNER_APPS[provider].scopes;
const scopes = values.scopes?.split(',').map((s) => s.trim()) ?? [...required, ...optional];

const key = await call<{ secret: string; apiKey: { id: string; masked: string; scopes: string[] } }>(
  `/admin/v1/organizations/${organizationId}/api-keys`,
  { name: values['key-name'], provider, scopes },
);

console.log(`api key ${key.apiKey.id} (${key.apiKey.masked})`);
console.log(`scopes: ${key.apiKey.scopes.join(' ')}`);
console.log('');
console.log('Secret — shown once, hand it to the Partner over a secure channel:');
console.log(key.secret);
