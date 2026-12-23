import { describe, expect, it } from 'vitest';
import type { AppDependencies } from '../app.js';
import { nextAttemptAfter, WEBHOOK_POLICY, type PostWebhook } from '../platform/webhooks/deliver.js';
import { signatureOf, verifySignature } from '../platform/webhooks/sign.js';
import { ADMIN, accountantHarness, businessOf, JOB, json, person, read, type AccountantHarness } from './helpers/accountants.js';

/** MUT-1783 (ADR-519 d7): signed notices to connected apps: what is sent, when, how it is retried, and what never leaves. */
const TOKENS = { MTHOOL: 'mthool-service-token-with-at-least-32-chars', SONDOK: 'sondok-service-token-with-at-least-32-chars' };
const URL_OK = 'https://api.mthool.example/hooks/mtb3a';
const MINUTE = 60_000;
interface Sent { url: string; body: string; headers: Record<string, string> }

function make(over: Partial<AppDependencies> = {}) {
  const sent: Sent[] = [];
  let answer: Awaited<ReturnType<PostWebhook>> = { ok: true, status: 200 };
  const post: PostWebhook = async (url, body, headers) => {
    sent.push({ url, body, headers });
    return answer;
  };
  const h = accountantHarness({ entitlementsApi: true, partnerApps: true, partnerServiceTokens: TOKENS, partnerWebhooks: { on: true, post }, ...over });
  return { h, sent, answers: (a: typeof answer) => void (answer = a) };
}
type World = ReturnType<typeof make>;
async function connected(w: World, provider: keyof typeof TOKENS = 'MTHOOL') {
  const owner = await person(w.h);
  const profileId = await businessOf(w.h, owner, 'Haddad Studio');
  const integration = await w.h.store.integrations.connect({ organizationId: profileId, provider, externalTenantId: `t-${profileId}`, displayName: 'x', connectedByApiKeyId: null, at: w.h.now() });
  return { owner, profileId, integrationId: integration.id };
}
const register = (h: AccountantHarness, id: string, url = URL_OK) => h.app.request(`/admin/v1/integrations/${id}/webhook`, json({ url }, ADMIN));
const job = async (h: AccountantHarness) => read(await h.app.request('/jobs/v1/partner-events/deliver', { method: 'POST', headers: JOB }));
const later = (h: AccountantHarness, ms: number) => h.setNow(new Date(h.now().getTime() + ms));
const grant = (h: AccountantHarness, profileId: string, method: 'PUT' | 'DELETE' = 'PUT') => h.app.request(`/partner/v1/MTHOOL/profiles/${profileId}/entitlements/hr.work_hours`, method === 'PUT' ? json({ sourceRef: 's' }, { 'x-service-token': TOKENS.MTHOOL }, 'PUT') : { method, headers: { 'x-service-token': TOKENS.MTHOOL } });
const list = async (h: AccountantHarness, id: string, state: 'pending' | 'dead') => (await read(await h.app.request(`/admin/v1/integrations/${id}/events?state=${state}`, { headers: ADMIN }))).items as Array<{ id: string; attempts: number; lastError: string | null; lastStatus: number | null }>;
/** Registered, and its first reading already told. */
async function settled(w: World) {
  const c = await connected(w);
  const { secret } = await read(await register(w.h, c.integrationId));
  await job(w.h);
  w.sent.length = 0;
  return { ...c, secret: secret as string };
}
/** Lets the best-effort send that follows a write finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('the signature', () => {
  it('is what the contract tells an app to check: both secrets while one is replaced, the body, five minutes', () => {
    const at = new Date('2026-12-23T10:00:00Z');
    const header = signatureOf(['new', 'old'], '{"a":1}', at);
    expect(header).toMatch(/^t=1798020000,v1=[0-9a-f]{64},v1=[0-9a-f]{64}$/);
    for (const secret of ['new', 'old']) expect(verifySignature(header, secret, '{"a":1}', at)).toBe(true);
    expect(verifySignature(header, 'other', '{"a":1}', at)).toBe(false);
    expect(verifySignature(header, 'new', '{"a":2}', at)).toBe(false);
    expect(verifySignature(header, 'new', '{"a":1}', new Date(at.getTime() + 299_000))).toBe(true);
    expect(verifySignature(header, 'new', '{"a":1}', new Date(at.getTime() + 301_000))).toBe(false);
    expect(verifySignature('nonsense', 'new', '{"a":1}', at)).toBe(false);
  });

  it('is pinned: an app’s own check must reproduce it', () => {
    expect(signatureOf(['whs_test'], '{"id":"1"}', new Date(1_800_000_000_000))).toBe('t=1800000000,v1=c20efcb4975e69793c280887d5aeb7869843d2c671f026356415fbd5e1218e98');
  });
});

describe('a change reaches the app', () => {
  it('right after an app switches something on, signed, with ids and a version and nothing else', async () => {
    const w = make();
    const c = await settled(w);
    const res = await grant(w.h, c.profileId);
    const { version } = await read(res);
    await settle();
    expect(w.sent).toHaveLength(1);
    const [notice] = w.sent;
    expect(notice!.url).toBe(URL_OK);
    expect(verifySignature(notice!.headers['MTB3A-Signature']!, c.secret, notice!.body, w.h.now())).toBe(true);
    const body = JSON.parse(notice!.body);
    expect(body).toEqual({ id: expect.stringMatching(/^\d+$/), type: 'entitlements.changed', profileId: c.profileId, version, at: w.h.now().toISOString() });
    expect(notice!.body).not.toMatch(/Haddad|hr\.work_hours|MTHOOL/);
    expect((await job(w.h)).delivered).toBe(0);
  });

  it('within a minute when nobody wrote anything: a trial that ended is told by the next run', async () => {
    const w = make();
    const c = await settled(w);
    await w.h.store.entitlements.grant({ row: { id: crypto.randomUUID(), organizationId: c.profileId, key: 'hr.work_hours', limits: null, source: 'OPERATOR', sourceProvider: null, sourceRef: null, startsAt: w.h.now(), endsAt: new Date(w.h.now().getTime() + 30 * MINUTE), revokedAt: null, grantedBy: 't', createdAt: w.h.now() }, audit: [] });
    expect(await job(w.h)).toMatchObject({ profilesChanged: 1, delivered: 1 });
    later(w.h, 30 * MINUTE);
    expect(await job(w.h)).toMatchObject({ profilesChanged: 1, delivered: 1 });
    expect(w.sent.map((s) => JSON.parse(s.body).version)).toEqual([2, 3]);
    later(w.h, MINUTE);
    expect(await job(w.h)).toMatchObject({ profilesChanged: 0, delivered: 0 });
  });

  it('for the outbox’s other events too, and only to the app they are for', async () => {
    const w = make();
    const c = await settled(w);
    const sondok = await w.h.store.integrations.connect({ organizationId: c.profileId, provider: 'SONDOK', externalTenantId: 's', displayName: 'x', connectedByApiKeyId: null, at: w.h.now() });
    await w.h.store.businessBrand.changed(c.profileId, w.h.now());
    await job(w.h);
    expect(w.sent.map((s) => JSON.parse(s.body).type)).toEqual(['business_identity.changed']);
    // Sondok registered nothing: its events wait in its feed alone.
    expect(await list(w.h, sondok.id, 'pending')).toEqual([]);
  });

  it('nothing is sent before an address is registered, or for another profile', async () => {
    const w = make();
    const c = await connected(w);
    await grant(w.h, c.profileId);
    expect(await job(w.h)).toMatchObject({ profilesRead: 1, delivered: 0 });
    expect(w.sent).toEqual([]);
  });
});

describe('when the app does not answer', () => {
  it('waits 1, 5, 15 and 60 minutes, then every hour, for 72 hours', () => {
    const queued = new Date('2026-12-23T00:00:00Z');
    const waits = [1, 2, 3, 4, 5, 6].map((n) => (nextAttemptAfter(n, queued, queued)!.getTime() - queued.getTime()) / MINUTE);
    expect(waits).toEqual([1, 5, 15, 60, 60, 60]);
    expect(nextAttemptAfter(70, queued, new Date(queued.getTime() + 71 * 60 * MINUTE))).not.toBeNull();
    expect(nextAttemptAfter(70, queued, new Date(queued.getTime() + 71.5 * 60 * MINUTE))).toBeNull();
  });

  it('keeps trying, then gives up where the operator sees it and can send it again', async () => {
    const w = make();
    const c = await settled(w);
    w.answers({ ok: false, status: 500, reason: 'refused' });
    await grant(w.h, c.profileId);
    await settle();
    expect(await job(w.h)).toMatchObject({ delivered: 0, failed: 0 });
    later(w.h, MINUTE);
    expect(await job(w.h)).toMatchObject({ failed: 1 });
    expect(await list(w.h, c.integrationId, 'pending')).toMatchObject([{ attempts: 2, lastStatus: 500, lastError: 'refused' }]);
    let dead = 0;
    for (let i = 0; i < 80 && dead === 0; i++) {
      later(w.h, 60 * MINUTE);
      dead = (await job(w.h)).dead;
    }
    expect(dead).toBe(1);
    const [given] = await list(w.h, c.integrationId, 'dead');
    expect(await list(w.h, c.integrationId, 'pending')).toEqual([]);
    w.answers({ ok: true, status: 204 });
    later(w.h, 60 * MINUTE);
    expect((await job(w.h)).delivered).toBe(0);
    const retry = () => w.h.app.request(`/admin/v1/integrations/${c.integrationId}/events/${given!.id}/retry`, { method: 'POST', headers: ADMIN });
    expect((await retry()).status).toBe(202);
    expect((await job(w.h)).delivered).toBe(1);
    expect((await retry()).status).toBe(409);
  });

  it('a run that died is taken up by a later one; two runs at once send once', async () => {
    const w = make();
    const c = await settled(w);
    await w.h.store.businessBrand.changed(c.profileId, w.h.now());
    const claim = () => w.h.store.partnerEvents.claimDue({ at: w.h.now(), leaseUntil: new Date(w.h.now().getTime() + WEBHOOK_POLICY.leaseMs), limit: 10 });
    expect((await Promise.all([claim(), claim()])).map((d) => d.length).sort()).toEqual([0, 1]);
    expect((await job(w.h)).delivered).toBe(0);
    later(w.h, WEBHOOK_POLICY.leaseMs);
    expect((await job(w.h)).delivered).toBe(1);
  });

  it('sends nothing the app has already read in its feed', async () => {
    const w = make();
    const c = await settled(w);
    w.answers({ ok: false, status: null, reason: 'timeout' });
    await w.h.store.businessBrand.changed(c.profileId, w.h.now());
    await job(w.h);
    const events = await w.h.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 50, at: w.h.now() });
    await w.h.store.partnerEvents.feed('MTHOOL', { afterSeq: events.at(-1)!.seq, limit: 50, at: w.h.now() });
    w.answers({ ok: true, status: 200 });
    w.sent.length = 0;
    later(w.h, 60 * MINUTE);
    await job(w.h);
    expect(w.sent).toEqual([]);
  });
});

describe('registering an address', () => {
  it('takes an https domain name and nothing else', async () => {
    const w = make();
    const c = await connected(w);
    for (const url of ['http://api.mthool.example/x', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://10.0.0.8/x', 'https://2130706433/x', 'https://api.mthool.example:8443/x', 'https://user:pw@api.mthool.example/x', 'https://api.mthool.example/x#y', 'ftp://x.example/']) {
      const res = await register(w.h, c.integrationId, url);
      expect(res.status, url).toBe(422);
    }
    expect((await register(w.h, '00000000-0000-4000-8000-000000000001')).status).toBe(404);
    expect((await w.h.app.request(`/admin/v1/integrations/${c.integrationId}/webhook`, json({ url: URL_OK }))).status).toBe(401);
  });

  it('shows the secret once, keeps it sealed, and lets the one before it sign for a day', async () => {
    const w = make();
    const c = await settled(w);
    const second = await read(await register(w.h, c.integrationId));
    expect(second.previousSecretValidUntil).toBe(new Date(w.h.now().getTime() + 24 * 60 * MINUTE).toISOString());
    expect(second.secret).not.toBe(c.secret);
    const audit = JSON.stringify(await w.h.store.audit.listByOrganization(c.profileId, 50));
    const [row] = await (async () => { await w.h.store.businessBrand.changed(c.profileId, w.h.now()); return w.h.store.partnerEvents.claimDue({ at: w.h.now(), leaseUntil: w.h.now(), limit: 1 }); })();
    for (const text of [audit, JSON.stringify(row)]) for (const secret of [c.secret, second.secret]) expect(text).not.toContain(secret);
    await job(w.h);
    const signedBy = (s: Sent) => [c.secret, second.secret].map((secret) => verifySignature(s.headers['MTB3A-Signature']!, secret, s.body, w.h.now()));
    expect(signedBy(w.sent[0]!)).toEqual([true, true]);
    later(w.h, 24 * 60 * MINUTE);
    await w.h.store.businessBrand.changed(c.profileId, w.h.now());
    await job(w.h);
    expect(signedBy(w.sent.at(-1)!)).toEqual([false, true]);
  });

  it('stops when it is removed, and when the connection ends', async () => {
    const w = make();
    const c = await settled(w);
    w.answers({ ok: false, status: 503, reason: 'refused' });
    await w.h.store.businessBrand.changed(c.profileId, w.h.now());
    await job(w.h);
    expect((await w.h.app.request(`/admin/v1/integrations/${c.integrationId}/webhook`, { method: 'DELETE', headers: ADMIN })).status).toBe(204);
    w.sent.length = 0;
    later(w.h, 60 * MINUTE);
    await job(w.h);
    expect(w.sent).toEqual([]);

    const w2 = make();
    const d = await settled(w2);
    await w2.h.store.businessBrand.changed(d.profileId, w2.h.now());
    await w2.h.store.integrations.disconnect(d.integrationId, w2.h.now());
    expect(await job(w2.h)).toMatchObject({ delivered: 0, profilesRead: 0 });
    expect(await list(w2.h, d.integrationId, 'dead')).toMatchObject([{ lastError: 'disconnected' }]);
    expect(w2.sent).toEqual([]);
    expect((await register(w2.h, d.integrationId)).status).toBe(409);
  });
});

describe('PARTNER_WEBHOOKS off', () => {
  it('registers and sends nothing; the job answers zeros; the feed keeps every event', async () => {
    const w = make({ partnerWebhooks: { on: false } });
    const c = await connected(w);
    expect((await register(w.h, c.integrationId)).status).toBe(404);
    await grant(w.h, c.profileId);
    expect(await job(w.h)).toEqual({ profilesRead: 0, profilesChanged: 0, delivered: 0, failed: 0, dead: 0 });
    expect((await w.h.store.partnerEvents.feed('MTHOOL', { afterSeq: 0, limit: 10, at: w.h.now() })).map((e) => e.type)).toContain('entitlements.changed');
    expect((await w.h.app.request('/jobs/v1/partner-events/deliver', { method: 'POST' })).status).toBe(401);
  });
});
