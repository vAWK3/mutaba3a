import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { FRONT_DOOR_CLIENT_IP_HEADER, FRONT_DOOR_HEADER } from '../auth/sessions.js';
import { FakeCheckoutGateway, FakePlanGateway, FakeStripeGateway } from '../billing/stripe/__tests__/fake.js';
import { createMailer } from '../email/mailer.js';
import { MemoryMailTransport } from '../email/transports/memory.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { MemoryLedgerStore } from '../repositories/memory.js';

/**
 * MUT-2233 (epic MUT-2232, AC3): repeated bad X-Admin-Token / X-Job-Token tries from one address are limited, also on
 * the direct run.app path; a valid token is never counted, and the real /jobs route still answers with a good token.
 */
const ADMIN_TOKEN = 'test-admin-token-with-at-least-32-characters';
const JOB_TOKEN = 'test-job-token-with-at-least-32-characters-long';
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const NOW = new Date('2026-12-01T12:00:00Z');
const JOB = '/jobs/v1/billing/monthly-summary-mail';
const ADMIN = '/admin/v1/organizations';
const LIMIT = 3;

function harness() {
  const store = new MemoryLedgerStore();
  const logger = pino({ level: 'silent' });
  const outbox = new MemoryMailTransport(() => NOW);
  const mailer = createMailer({ transport: outbox, store, logger, now: () => NOW, fromAddress: 'no-reply@mail.example.test', replyTo: null, limits: { daily: 500, securityReserve: 50, perRecipient: 3 } });
  const gateway = new FakeStripeGateway(() => NOW);
  let at = NOW.getTime();
  const app = createApp({
    store,
    logger,
    rateLimiter: new SlidingWindowRateLimiter(1_000_000),
    adminToken: ADMIN_TOKEN,
    keyEnvironment: 'test',
    version: '0.1.0-test',
    now: () => new Date(at),
    mailer,
    paymentsOpen: true,
    stripe: { webhookGateway: gateway, reconcileGateway: gateway, checkoutGateway: new FakeCheckoutGateway().withGaPrices(), planGateway: new FakePlanGateway() },
    jobToken: JOB_TOKEN,
    adminBadTokenLimit: LIMIT,
    sessions: { pepper: PEPPER, idleMinutes: 120, absoluteHours: 12, secureCookie: true, trustedProxyHops: 1, frontDoorToken: 'f'.repeat(48) },
  });
  const request = (path: string, headers: Record<string, string>) => app.request(`http://localhost${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({}) });
  return { request, advance: (ms: number) => (at += ms) };
}

const from = (ip: string) => ({ 'x-forwarded-for': ip });

describe('MUT-2233: failed admin and job tokens are limited per address', () => {
  it('refuses an address with 429 and Retry-After after too many bad admin tokens, a good one included', async () => {
    const h = harness();
    for (let i = 0; i < LIMIT; i++) expect((await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': 'wrong' })).status).toBe(401);
    const limited = await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': 'wrong' });
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(((await limited.json()) as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    expect((await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': ADMIN_TOKEN })).status).toBe(429);
  });

  it('limits bad job tokens the same way, apart from the admin budget', async () => {
    const h = harness();
    for (let i = 0; i < LIMIT; i++) expect((await h.request(JOB, { ...from('203.0.113.9'), 'x-job-token': 'wrong' })).status).toBe(401);
    expect((await h.request(JOB, { ...from('203.0.113.9'), 'x-job-token': 'wrong' })).status).toBe(429);
    expect((await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': 'wrong' })).status).toBe(401);
  });

  it('leaves another address alone', async () => {
    const h = harness();
    for (let i = 0; i <= LIMIT; i++) await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': 'wrong' });
    expect((await h.request(ADMIN, { ...from('198.51.100.7'), 'x-admin-token': 'wrong' })).status).toBe(401);
  });

  it('does not count a valid token, and the real /jobs route answers with it', async () => {
    const h = harness();
    for (let i = 0; i < LIMIT * 3; i++) expect((await h.request(JOB, { ...from('203.0.113.9'), 'x-job-token': JOB_TOKEN })).status).toBe(200);
    for (let i = 0; i < LIMIT * 3; i++) expect((await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': ADMIN_TOKEN })).status).not.toBe(429);
  });

  it('lets the address try again once the window has passed', async () => {
    const h = harness();
    for (let i = 0; i <= LIMIT; i++) await h.request(JOB, { ...from('203.0.113.9'), 'x-job-token': 'wrong' });
    h.advance(61_000);
    expect((await h.request(JOB, { ...from('203.0.113.9'), 'x-job-token': JOB_TOKEN })).status).toBe(200);
  });

  it('counts the direct run.app caller by its X-Forwarded-For, and a forged front-door header is no way around it', async () => {
    const h = harness();
    const forged = { ...from('203.0.113.9'), [FRONT_DOOR_HEADER]: 'forged', [FRONT_DOOR_CLIENT_IP_HEADER]: '198.51.100.99' };
    for (let i = 0; i < LIMIT; i++) await h.request(ADMIN, { ...forged, 'x-admin-token': 'wrong' });
    expect((await h.request(ADMIN, { ...from('203.0.113.9'), 'x-admin-token': 'wrong' })).status).toBe(429);
  });
});
