import { describe, expect, it } from 'vitest';
import { harness, TOKEN } from '../billing/engine/__tests__/harness.js';
import type { RunningBillingEngine } from '../billing/engine/start.js';
import { CATALOG } from '../platform/entitlements/catalog.js';
import { SUITE_CATALOG } from '../billing/engine/catalog.js';
import { lineName } from '../billing/engine/start.js';
import { isClosedToPublic } from '../http/edge-closed.js';
import { JOB, accountantHarness } from './helpers/accountants.js';

/** MUT-2571: the engine inside MTB3A's server, behind BILLING_ENGINE. */
const ORG = '/engine/v1/orgs/00000000-0000-4000-9000-000000000001/entitlements';
const running = (): RunningBillingEngine => {
  const h = harness('2027-03-10');
  return { routes: h.app, cardPageDone: async () => true, job: async () => ({ ...(await h.engine.job()), sent: 0, failed: 0 }) };
};

describe('BILLING_ENGINE', () => {
  it('off: every route and the job answer 404, whatever key is sent', async () => {
    const { app } = accountantHarness();
    expect((await app.request(ORG, { headers: { 'x-service-key': TOKEN } })).status).toBe(404);
    expect((await app.request('/jobs/v1/billing-engine', { method: 'POST', headers: JOB })).status).toBe(404);
  });
  it('on: the billing service gets answers with its key, and nobody without it', async () => {
    const { app } = accountantHarness({ billingEngine: running() });
    expect((await app.request(ORG)).status).toBe(401);
    const r = await app.request(ORG, { headers: { 'x-service-key': TOKEN } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ items: [] });
  });
  it('on: MTB3A’s own routes are asked for no key of the engine', async () => {
    const { app } = accountantHarness({ billingEngine: running() });
    const codeOf = async (a: typeof app) => ((await (await a.request('/v1/me')).json()) as { error: { code: string } }).error.code;
    expect(await codeOf(app)).toBe(await codeOf(accountantHarness().app));
  });
  it('the job needs its token and answers with counts', async () => {
    const { app } = accountantHarness({ billingEngine: running() });
    expect((await app.request('/jobs/v1/billing-engine', { method: 'POST' })).status).toBe(401);
    const r = await app.request('/jobs/v1/billing-engine', { method: 'POST', headers: JOB });
    expect(await r.json()).toEqual({ finished: 0, tried: 0, busy: 0, sent: 0, failed: 0 });
  });
  it('is closed at the public front door', () => {
    expect(isClosedToPublic(ORG)).toBe(true);
  });
});

describe('the suite’s catalog', () => {
  it('grants only keys MTB3A knows, each with limits it knows', () => {
    for (const g of SUITE_CATALOG.apps.flatMap((a) => a.lines).flatMap((l) => l.grants)) {
      const known = (CATALOG as Record<string, { limits: readonly string[] }>)[g.key];
      expect(known, g.key).toBeDefined();
      for (const name of Object.keys(g.limits ?? {})) expect(known!.limits, g.key).toContain(name);
    }
  });
  it('names a line for the invoice', () => {
    expect(lineName('makhzan.plus')).toBe('Makhzan Plus');
    expect(lineName('mtb3a.business')).toBe('MTB3A Business');
  });
});
