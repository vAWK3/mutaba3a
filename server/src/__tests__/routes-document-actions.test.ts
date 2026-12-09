import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createApp } from '../app.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { provisionUser } from './helpers/provision.js';

/** MUT-1589 (epic MUT-1584): DOCUMENT_ACTIONS names `document_actions` in /v1/me features; off (the default) names nothing. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = (res: Response): Promise<any> => res.json();
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const COOKIE = '__Host-mut_session';
const SAME_ORIGIN = { origin: 'http://localhost' };
const json = (body: unknown, headers: Record<string, string> = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

async function featuresWith(documentActions: boolean): Promise<string[]> {
  const app = createApp({
    store: new MemoryLedgerStore(),
    logger: pino({ level: 'silent' }),
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date('2026-12-09T09:00:00Z'),
    sessions: { pepper: 'session-pepper-with-at-least-32-chars!!', idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1 },
    ...(documentActions ? { documentActions: true } : {}),
  });
  const org = await read(await app.request('/admin/v1/organizations', json({ name: 'Studio', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, { 'x-admin-token': ADMIN_TOKEN })));
  const created = await provisionUser(app, { email: 'docs@studio.ps', displayName: 'Nour', organizationId: org.id });
  const res = await app.request('/v1/sessions', json({ email: 'docs@studio.ps', password: created.password }, SAME_ORIGIN));
  const token = new RegExp(`${COOKIE}=([^;]*)`).exec(res.headers.get('set-cookie') ?? '')?.[1] ?? '';
  const me = await read(await app.request('/v1/me', { headers: { cookie: `${COOKIE}=${token}`, ...SAME_ORIGIN } }));
  return me.user.features as string[];
}

describe('DOCUMENT_ACTIONS', () => {
  it('names nothing in /v1/me while off', async () => {
    expect(await featuresWith(false)).not.toContain('document_actions');
  });
  it('names document_actions in /v1/me while on', async () => {
    expect(await featuresWith(true)).toContain('document_actions');
  });
});
