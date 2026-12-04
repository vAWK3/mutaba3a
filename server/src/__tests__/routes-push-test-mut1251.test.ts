import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakePushSender } from '../push/fake-sender.js';
import type { PushSendResult } from '../push/ports.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { ADMIN, accountantHarness, json, person, read, signedIn, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-1251: the operator's test push. `POST /admin/v1/users/{userId}/push-test` sends one fixed notification to every
 * live phone of a person, accountant or owner alike, through the real PushService, and answers per device without a
 * token. Admin token only, like every /admin/ write; audited; no analytics.
 */
const PUSH = '/v1/push-devices';
const pushTest = (userId: string) => `/admin/v1/users/${userId}/push-test`;

function harness(outcome?: (token: string) => PushSendResult['outcome'] | PushSendResult, withPush = true) {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender(outcome ? (d) => outcome(d.token) : undefined);
  const push = createPushService({ store, sender, logger: pino({ level: 'silent' }) });
  const h = accountantHarness({ store, accountantProvisioning: true, ...(withPush ? { push } : {}) });
  return { h, sender, store };
}

/** A second (third…) phone of the same person: a new device session, registering its own token. */
async function phone(h: AccountantHarness, p: Person, platform: 'ios' | 'android', token: string, environment: 'production' | 'sandbox' = 'production') {
  const session = await signedIn(h, p.email, p.password, p.userId, p.personalId);
  const res = await h.app.request(PUSH, json({ platform, token, environment }, session.auth));
  expect(res.status).toBe(204);
}

const send = (h: AccountantHarness, userId: string, headers: Record<string, string> = ADMIN) => h.app.request(pushTest(userId), { method: 'POST', headers });

describe('POST /admin/v1/users/{userId}/push-test (MUT-1251)', () => {
  it('refuses without the admin token, with a wrong one, and with a person\'s own session', async () => {
    const { h } = harness();
    const p = await person(h);
    await phone(h, p, 'ios', 'tok-1');
    expect((await send(h, p.userId, {})).status).toBe(401);
    expect((await send(h, p.userId, { 'x-admin-token': 'wrong-token-with-at-least-32-characters!!' })).status).toBe(401);
    expect((await send(h, p.userId, p.auth)).status).toBe(401);
  });

  it('answers 404 for an unknown person, and 404 NO_PUSH_DEVICE for a person with no phone registered', async () => {
    const { h, sender } = harness();
    expect((await send(h, '00000000-0000-4000-8000-000000001251')).status).toBe(404);
    const p = await person(h);
    const res = await send(h, p.userId);
    expect(res.status).toBe(404);
    expect((await read(res)).error).toMatchObject({ code: 'NOT_FOUND', message: 'No phone registered', details: { reason: 'NO_PUSH_DEVICE' } });
    expect(sender.deliveries).toHaveLength(0);
  });

  it('answers 409 PUSH_DISABLED when push is not configured, and sends nothing', async () => {
    const { h } = harness(undefined, false);
    const p = await person(h);
    const res = await send(h, p.userId);
    expect(res.status).toBe(409);
    expect((await read(res)).error).toMatchObject({ code: 'CONFLICT', details: { reason: 'PUSH_DISABLED' } });
  });

  it('sends to every phone of an accountant and answers per device: sent, failed with FCM\'s code, token gone and deleted', async () => {
    const outcomes: Record<string, PushSendResult> = {
      ok: { outcome: 'sent' },
      denied: { outcome: 'failed', errorCode: 'PERMISSION_DENIED' },
      gone: { outcome: 'invalid_token', errorCode: 'UNREGISTERED' },
    };
    const { h, sender, store } = harness((token) => outcomes[token] ?? 'sent');
    const accountant = await person(h, { sharing: false, locale: 'ar' });
    await store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
    await phone(h, accountant, 'ios', 'ok');
    await phone(h, accountant, 'android', 'denied');
    await phone(h, accountant, 'ios', 'gone', 'sandbox');

    const res = await send(h, accountant.userId);
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const token of ['ok', 'denied', 'gone']) expect(text).not.toContain(`"${token}"`);
    const body = JSON.parse(text) as { userId: string; sent: number; failed: number; removed: number; devices: unknown[] };
    expect(body).toMatchObject({ userId: accountant.userId, sent: 1, failed: 1, removed: 1 });
    // One row per phone; phones registered at the same instant come in no set order.
    expect(body.devices).toHaveLength(3);
    expect(body.devices).toEqual(expect.arrayContaining([
      { platform: 'ios', environment: 'production', result: 'sent' },
      { platform: 'android', environment: 'production', result: 'failed', errorCode: 'PERMISSION_DENIED' },
      { platform: 'ios', environment: 'sandbox', result: 'token_gone', errorCode: 'UNREGISTERED' },
    ]));
    expect(sender.deliveries.map((d) => [d.title, d.body, d.data.kind])).toEqual(Array(3).fill(['متابعة', 'إشعار تجريبي', 'test']));
    expect((await store.pushDevices.listLive(accountant.userId, h.now())).map((d) => d.token).sort()).toEqual(['denied', 'ok']);

    const audit = (await store.audit.list(accountant.personalId, {}, { limit: 50, cursor: null })).items.filter((e) => e.action === 'user.push_tested');
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ actorType: 'ADMIN', actorId: null, entityType: 'user', entityId: accountant.userId, metadata: { sent: 1, failed: 1, removed: 1 } });
    expect(JSON.stringify(audit[0]!.metadata)).not.toMatch(/"(ok|denied|gone)"/);
  });

  it('reaches an owner the same way, whatever their role, in their own language', async () => {
    const { h, sender } = harness();
    const owner = await person(h, { locale: 'en' });
    await phone(h, owner, 'android', 'owner-phone');
    const res = await send(h, owner.userId);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ sent: 1, failed: 0, removed: 0, devices: [{ platform: 'android', environment: 'production', result: 'sent' }] });
    expect(sender.deliveries).toMatchObject([{ token: 'owner-phone', title: 'MTB3A', body: 'Test notification', data: { kind: 'test' } }]);
  });
});
