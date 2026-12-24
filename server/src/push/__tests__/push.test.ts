import { generateKeyPairSync, createVerify } from 'node:crypto';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FcmPushSender, fcmErrorCode, fcmMessage, outcomeOfError, parseServiceAccount, signAssertion } from '../fcm-sender.js';
import { renderPush } from '../messages.js';
import { createPushService, DISABLED_PUSH } from '../service.js';
import { FakePushSender } from '../fake-sender.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';

const logger = pino({ level: 'silent' });

describe('renderPush (MUT-780)', () => {
  it('words the digest in English and Arabic, with the Arabic counted noun', () => {
    expect(renderPush('unclaimed_digest', { waiting: 1, removingSoon: 0 }, 'en')).toEqual({ title: 'MTB3A', body: '1 client hasn’t claimed their account' });
    expect(renderPush('unclaimed_digest', { waiting: 4, removingSoon: 2 }, 'en').body).toBe('4 clients haven’t claimed their accounts · 2 removed within a week');
    expect(renderPush('unclaimed_digest', { waiting: 1, removingSoon: 0 }, 'ar')).toEqual({ title: 'متابعة', body: 'عميل واحد لم يستلم حسابه' });
    expect(renderPush('unclaimed_digest', { waiting: 2, removingSoon: 0 }, 'ar').body).toBe('عميلان لم يستلما حسابيهما');
    expect(renderPush('unclaimed_digest', { waiting: 5, removingSoon: 1 }, 'ar').body).toBe('5 عملاء لم يستلموا حساباتهم · 1 تُحذف خلال أسبوع');
    expect(renderPush('unclaimed_digest', { waiting: 12, removingSoon: 0 }, 'ar').body).toBe('12 عميلًا لم يستلموا حساباتهم');
  });
});

describe('renderPush in Hebrew (MUT-684)', () => {
  it('words the digest in Hebrew with one, two and other counts', () => {
    expect(renderPush('unclaimed_digest', { waiting: 1, removingSoon: 0 }, 'he')).toEqual({ title: 'MTB3A', body: 'לקוח אחד עדיין לא קיבל את החשבון שלו' });
    expect(renderPush('unclaimed_digest', { waiting: 2, removingSoon: 0 }, 'he').body).toBe('שני לקוחות עדיין לא קיבלו את החשבון שלהם');
    expect(renderPush('unclaimed_digest', { waiting: 5, removingSoon: 1 }, 'he').body).toBe('5 לקוחות עדיין לא קיבלו את החשבון שלהם · 1 יוסרו בתוך שבוע');
  });
});

describe('renderPush for the operator test push (MUT-1251)', () => {
  it('words it in Arabic, English and Hebrew under the app name', () => {
    expect(renderPush('test', {}, 'ar')).toEqual({ title: 'متابعة', body: 'إشعار تجريبي' });
    expect(renderPush('test', {}, 'en')).toEqual({ title: 'MTB3A', body: 'Test notification' });
    expect(renderPush('test', {}, 'he')).toEqual({ title: 'MTB3A', body: 'התראת בדיקה' });
  });
});

describe('renderPush names the sender of an accountant message (MUT-1815)', () => {
  it('the client reads the office or accountant; the accountant reads the client; per locale', () => {
    const office = { sender: 'Khatib & Co' };
    expect(renderPush('accountant_message', {}, 'ar', office)).toEqual({ title: 'متابعة', body: 'رسالة جديدة من \u2068Khatib & Co\u2069' });
    expect(renderPush('accountant_message', {}, 'en', office)).toEqual({ title: 'MTB3A', body: 'New message from Khatib & Co' });
    expect(renderPush('accountant_message', {}, 'he', office)).toEqual({ title: 'MTB3A', body: 'הודעה חדשה מ-\u2068Khatib & Co\u2069' });
    const client = { sender: 'Sader Studio' };
    expect(renderPush('accountant_thread_reply', {}, 'ar', client).body).toBe('رسالة جديدة من \u2068Sader Studio\u2069');
    expect(renderPush('accountant_thread_reply', {}, 'en', client).body).toBe('New message from Sader Studio');
    expect(renderPush('accountant_thread_reply', {}, 'he', client).body).toBe('הודעה חדשה מ-\u2068Sader Studio\u2069');
  });

  it('no name (or only spaces): the generic line, never an empty «من»', () => {
    for (const names of [{}, { sender: '' }, { sender: '   ' }]) {
      expect(renderPush('accountant_message', {}, 'ar', names).body).toBe('رسالة جديدة من محاسبك');
      expect(renderPush('accountant_message', {}, 'en', names).body).toBe('New message from your accountant');
      expect(renderPush('accountant_message', {}, 'he', names).body).toBe('הודעה חדשה מרואה החשבון');
      expect(renderPush('accountant_thread_reply', {}, 'ar', names).body).toBe('رسالة جديدة من عميل');
      expect(renderPush('accountant_thread_reply', {}, 'en', names).body).toBe('New message from a client');
      expect(renderPush('accountant_thread_reply', {}, 'he', names).body).toBe('הודעה חדשה מלקוח');
    }
  });
});

describe('createPushService (MUT-780)', () => {
  async function seeded() {
    const store = new MemoryLedgerStore();
    const org = await store.organizations.create({ name: 'Firm', slug: 'firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const at = new Date('2026-11-28T09:00:00Z');
    const { user } = await store.users.create({
      email: 'a@firm.ps', displayName: 'A', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'ar', organizationId: org.id,
      personal: { name: 'P', slug: 'p', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at,
    });
    const session = (digest: string) =>
      store.sessions.create({ userId: user.id, tokenDigest: digest.padEnd(64, '0'), kind: 'device', at, idleExpiresAt: new Date(at.getTime() + 864e5), absoluteExpiresAt: new Date(at.getTime() + 864e5), userAgent: null });
    return { store, user, at, session };
  }

  it('sends to every live device, localised, with the kind added to the data', async () => {
    const { store, user, at, session } = await seeded();
    const s1 = await session('a');
    const s2 = await session('b');
    await store.pushDevices.register({ userId: user.id, sessionId: s1.id, platform: 'ios', token: 't1', environment: 'production', at });
    await store.pushDevices.register({ userId: user.id, sessionId: s2.id, platform: 'android', token: 't2', environment: 'production', at });
    const sender = new FakePushSender();
    const result = await createPushService({ store, sender, logger }).notifyUser(user.id, { kind: 'unclaimed_digest', vars: { waiting: 1, removingSoon: 0 }, data: { customerUserId: 'c1' } }, at);
    expect(result).toEqual({ sent: 2, failed: 0, removed: 0 });
    expect(sender.deliveries.map((d) => d.token).sort()).toEqual(['t1', 't2']);
    expect(sender.deliveries[0]).toMatchObject({ title: 'متابعة', data: { kind: 'unclaimed_digest', customerUserId: 'c1' } });
  });

  it('removes tokens the platform refuses for good, keeps the ones that failed, and survives a sender that throws', async () => {
    const { store, user, at, session } = await seeded();
    const [s1, s2, s3] = [await session('a'), await session('b'), await session('c')];
    for (const [s, token] of [[s1, 'gone'], [s2, 'flaky'], [s3, 'boom']] as const) await store.pushDevices.register({ userId: user.id, sessionId: s.id, platform: 'ios', token, environment: 'production', at });
    const sender = {
      send: async (d: { token: string }) => {
        if (d.token === 'boom') throw new Error('network');
        return { outcome: d.token === 'gone' ? ('invalid_token' as const) : ('failed' as const) };
      },
    };
    const result = await createPushService({ store, sender, logger }).notifyUser(user.id, { kind: 'unclaimed_digest', vars: { waiting: 1, removingSoon: 0 }, data: {} }, at);
    expect(result).toEqual({ sent: 0, failed: 2, removed: 1 });
    expect((await store.pushDevices.listLive(user.id, at)).map((d) => d.token).sort()).toEqual(['boom', 'flaky']);
  });

  it('does nothing for a person with no device or an unknown person, and the disabled service never sends', async () => {
    const { store, user, at } = await seeded();
    const sender = new FakePushSender();
    const service = createPushService({ store, sender, logger });
    expect(await service.notifyUser(user.id, { kind: 'unclaimed_digest', vars: {}, data: {} }, at)).toEqual({ sent: 0, failed: 0, removed: 0 });
    expect(await service.notifyUser('00000000-0000-4000-8000-000000000000', { kind: 'unclaimed_digest', vars: {}, data: {} }, at)).toEqual({ sent: 0, failed: 0, removed: 0 });
    expect(sender.deliveries).toHaveLength(0);
    expect(DISABLED_PUSH.enabled).toBe(false);
  });

  it('sendTest answers per device, with FCM\'s code, deletes a gone token, and never returns a token (MUT-1251)', async () => {
    const { store, user, at, session } = await seeded();
    const [s1, s2, s3, s4] = [await session('a'), await session('b'), await session('c'), await session('d')];
    await store.pushDevices.register({ userId: user.id, sessionId: s1.id, platform: 'ios', token: 'ok', environment: 'production', at });
    await store.pushDevices.register({ userId: user.id, sessionId: s2.id, platform: 'android', token: 'denied', environment: 'production', at });
    await store.pushDevices.register({ userId: user.id, sessionId: s3.id, platform: 'ios', token: 'gone', environment: 'sandbox', at });
    await store.pushDevices.register({ userId: user.id, sessionId: s4.id, platform: 'android', token: 'boom', environment: 'production', at });
    const sender = {
      deliveries: [] as Array<{ token: string; title: string; body: string; data: Readonly<Record<string, string>> }>,
      async send(d: { token: string; title: string; body: string; data: Readonly<Record<string, string>> }) {
        this.deliveries.push(d);
        if (d.token === 'boom') throw new Error('socket hang up');
        if (d.token === 'gone') return { outcome: 'invalid_token' as const, errorCode: 'UNREGISTERED' };
        if (d.token === 'denied') return { outcome: 'failed' as const, errorCode: 'PERMISSION_DENIED' };
        return { outcome: 'sent' as const };
      },
    };
    const results = await createPushService({ store, sender, logger }).sendTest(user.id, at);
    // One row per phone; phones registered at the same instant come in no set order.
    expect(results).toHaveLength(4);
    expect(results).toEqual(expect.arrayContaining([
      { platform: 'ios', environment: 'production', result: 'sent' },
      { platform: 'android', environment: 'production', result: 'failed', errorCode: 'PERMISSION_DENIED' },
      { platform: 'ios', environment: 'sandbox', result: 'token_gone', errorCode: 'UNREGISTERED' },
      { platform: 'android', environment: 'production', result: 'failed', errorCode: 'SEND_ERROR' },
    ]));
    expect(JSON.stringify(results)).not.toMatch(/"(ok|denied|gone|boom)"/);
    expect(sender.deliveries.every((d) => d.title === 'متابعة' && d.body === 'إشعار تجريبي' && d.data.kind === 'test')).toBe(true);
    expect((await store.pushDevices.listLive(user.id, at)).map((d) => d.token).sort()).toEqual(['boom', 'denied', 'ok']);
  });

  it('sendTest of a person with no device answers an empty list; the disabled service sends nothing', async () => {
    const { store, user, at } = await seeded();
    const sender = new FakePushSender();
    expect(await createPushService({ store, sender, logger }).sendTest(user.id, at)).toEqual([]);
    expect(await DISABLED_PUSH.sendTest(user.id, at)).toEqual([]);
    expect(sender.deliveries).toHaveLength(0);
  });
});

describe('notifyUser and the moments ledger (MUT-1247, ADR-441)', () => {
  async function phoned(devices = 2) {
    const store = new MemoryLedgerStore();
    const org = await store.organizations.create({ name: 'Firm', slug: 'firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    const at = new Date('2026-12-03T09:00:00Z');
    const { user } = await store.users.create({
      email: 'a@firm.ps', displayName: 'A', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'ar', organizationId: org.id,
      personal: { name: 'P', slug: 'p', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at,
    });
    for (let i = 0; i < devices; i++) {
      const session = await store.sessions.create({ userId: user.id, tokenDigest: `d${i}`.padEnd(64, '0'), kind: 'device', at, idleExpiresAt: new Date(at.getTime() + 864e5), absoluteExpiresAt: new Date(at.getTime() + 864e5), userAgent: null });
      await store.pushDevices.register({ userId: user.id, sessionId: session.id, platform: 'ios', token: `t${i}`, environment: 'production', at });
    }
    const ledger = () => store.moments.eventsOf(user.id, new Date(0));
    return { store, user, at, ledger };
  }
  const checkin = (eventKey?: string) => ({ kind: 'daily_checkin' as const, vars: { variant: 1 }, data: {}, momentId: 'push.daily_checkin', ...(eventKey ? { eventKey } : {}) });

  it('AC1: a send that reached a phone is one `sent` row on push_server, however many phones got it', async () => {
    const { store, user, at, ledger } = await phoned(2);
    const result = await createPushService({ store, sender: new FakePushSender(), logger }).notifyUser(user.id, checkin('2026-12-03'), at);
    expect(result.sent).toBe(2);
    const rows = await ledger();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ momentId: 'push.daily_checkin', class: 'service', kind: 'sent', channel: 'push_server', interrupting: false, at, meta: null });
    expect(rows[0]!.clientEventId.length).toBeLessThanOrEqual(64);
  });

  it('AC1/AC6: the same send again lands once (a sweep re-run); another key is another row', async () => {
    const { store, user, at, ledger } = await phoned(1);
    const service = createPushService({ store, sender: new FakePushSender(), logger });
    await service.notifyUser(user.id, checkin('2026-12-03'), at);
    await service.notifyUser(user.id, checkin('2026-12-03'), new Date(at.getTime() + 60_000));
    expect(await ledger()).toHaveLength(1);
    await service.notifyUser(user.id, checkin('2026-12-04'), new Date(at.getTime() + 12 * 3600_000));
    expect(await ledger()).toHaveLength(2);
  });

  it('with no key the day is the key (UTC)', async () => {
    const { store, user, at, ledger } = await phoned(1);
    const service = createPushService({ store, sender: new FakePushSender(), logger });
    await service.notifyUser(user.id, checkin(), at);
    await service.notifyUser(user.id, checkin(), new Date(at.getTime() + 3600_000));
    expect(await ledger()).toHaveLength(1);
  });

  it('writes no row when nothing reached a phone, when no moment is named, or when the moment is not in the catalog', async () => {
    const { store, user, at, ledger } = await phoned(1);
    const failing = createPushService({ store, sender: new FakePushSender(() => 'failed'), logger });
    expect((await failing.notifyUser(user.id, checkin('k1'), at)).failed).toBe(1);
    const sender = new FakePushSender();
    const service = createPushService({ store, sender, logger });
    expect((await service.notifyUser(user.id, { kind: 'pilot_end', vars: { days: 7 }, data: { stage: 'd7' } }, at)).sent).toBe(1);
    expect((await service.notifyUser(user.id, { ...checkin('k2'), momentId: 'push.nope' }, at)).sent).toBe(1);
    expect(await ledger()).toEqual([]);
    const none = await phoned(0);
    expect((await createPushService({ store: none.store, sender, logger }).notifyUser(none.user.id, checkin('k3'), none.at)).sent).toBe(0);
    expect(await none.ledger()).toEqual([]);
  });

  it('AC4: the budget never refuses a push; a full week still sends and still records', async () => {
    const { store, user, at, ledger } = await phoned(1);
    const service = createPushService({ store, sender: new FakePushSender(), logger });
    for (let day = 1; day <= 5; day++) {
      const sent = await service.notifyUser(user.id, checkin(`2026-12-0${day}`), new Date(at.getTime() + day * 3600_000));
      expect(sent.sent).toBe(1);
    }
    expect(await ledger()).toHaveLength(5);
  });
});

describe('FcmPushSender (MUT-780)', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
  const account = parseServiceAccount(JSON.stringify({ client_email: 'push@proj.iam.gserviceaccount.com', private_key: privateKey }));
  const delivery = { platform: 'ios' as const, token: 'tok', title: 'MTB3A', body: 'b', data: { kind: 'unclaimed_digest' }, sound: false, threadId: 'unclaimed_digest' };

  it('parses a service account and refuses a broken one without echoing it', () => {
    expect(account.tokenUri).toBe('https://oauth2.googleapis.com/token');
    expect(() => parseServiceAccount('{nope')).toThrow('not valid JSON');
    expect(() => parseServiceAccount('{"client_email":"x"}')).toThrow('needs client_email and private_key');
  });

  it('signs an RS256 assertion Google can verify', () => {
    const jwt = signAssertion(account, 1_700_000_000);
    const [h, c, s] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(h, 'base64url').toString())).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(JSON.parse(Buffer.from(c, 'base64url').toString())).toMatchObject({ iss: account.clientEmail, scope: 'https://www.googleapis.com/auth/firebase.messaging', iat: 1_700_000_000, exp: 1_700_003_600 });
    expect(createVerify('RSA-SHA256').update(`${h}.${c}`).verify(publicKey, Buffer.from(s, 'base64url'))).toBe(true);
  });

  function fakeFetch(answers: Array<{ status: number; body?: unknown }>) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const impl = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      const a = answers.shift() ?? { status: 500 };
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status });
    }) as unknown as typeof fetch;
    return { impl, calls };
  }

  it('exchanges the assertion once, reuses the access token, and posts the message to the project', async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body: { access_token: 'ya29.x', expires_in: 3600 } }, { status: 200 }, { status: 200 }]);
    const sender = new FcmPushSender({ projectId: 'proj', account, fetch: impl, now: () => new Date('2026-11-28T09:00:00Z') });
    expect(await sender.send(delivery)).toEqual({ outcome: 'sent' });
    expect(await sender.send(delivery)).toEqual({ outcome: 'sent' });
    expect(calls).toHaveLength(3);
    expect(calls[0]!.url).toBe('https://oauth2.googleapis.com/token');
    expect(calls[1]!.url).toBe('https://fcm.googleapis.com/v1/projects/proj/messages:send');
    expect((calls[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer ya29.x');
    expect(JSON.parse(calls[1]!.init.body as string)).toEqual({ message: fcmMessage(delivery) });
    expect(fcmMessage(delivery)).toMatchObject({ token: 'tok', notification: { title: 'MTB3A', body: 'b' }, data: { kind: 'unclaimed_digest' } });
    // MUT-1984: no collapse key, none in the message; with one, Android and iOS both collapse on it.
    expect(JSON.stringify(fcmMessage(delivery))).not.toContain('collapse');
    expect(fcmMessage({ ...delivery, collapseKey: 'thread:abc' })).toMatchObject({ android: { collapse_key: 'thread:abc', notification: { tag: 'thread:abc' } }, apns: { headers: { 'apns-collapse-id': 'thread:abc' } } });
  });

  it('maps the answers: unregistered is invalid, others keep the token, a failed token exchange is failed; each with FCM\'s error code (MUT-1251)', async () => {
    const unreg = fakeFetch([{ status: 200, body: { access_token: 'a', expires_in: 3600 } }, { status: 404, body: { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } } }]);
    expect(await new FcmPushSender({ projectId: 'p', account, fetch: unreg.impl }).send(delivery)).toEqual({ outcome: 'invalid_token', errorCode: 'UNREGISTERED' });
    const down = fakeFetch([{ status: 200, body: { access_token: 'a', expires_in: 3600 } }, { status: 503 }]);
    expect(await new FcmPushSender({ projectId: 'p', account, fetch: down.impl }).send(delivery)).toEqual({ outcome: 'failed', errorCode: 'HTTP_503' });
    const denied = fakeFetch([{ status: 200, body: { access_token: 'a', expires_in: 3600 } }, { status: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'Permission denied' } } }]);
    expect(await new FcmPushSender({ projectId: 'p', account, fetch: denied.impl }).send(delivery)).toEqual({ outcome: 'failed', errorCode: 'PERMISSION_DENIED' });
    const noAuth = fakeFetch([{ status: 401 }]);
    expect(await new FcmPushSender({ projectId: 'p', account, fetch: noAuth.impl }).send(delivery)).toEqual({ outcome: 'failed', errorCode: 'ACCESS_TOKEN_UNAVAILABLE' });
    expect(fcmErrorCode(400, JSON.stringify({ error: { status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'INVALID_ARGUMENT' }] } }))).toBe('INVALID_ARGUMENT');
    expect(fcmErrorCode(502, '<html>bad gateway</html>')).toBe('HTTP_502');
    expect(outcomeOfError(400, JSON.stringify({ error: { status: 'INVALID_ARGUMENT', details: [{ errorCode: 'INVALID_ARGUMENT' }] } }))).toBe('failed');
    expect(outcomeOfError(502, '<html>bad gateway</html>')).toBe('failed');
  });

  it('without a key it takes the runtime identity from the metadata server', async () => {
    const { impl, calls } = fakeFetch([{ status: 200, body: { access_token: 'adc-token', expires_in: 3000 } }, { status: 200 }]);
    const sender = new FcmPushSender({ projectId: 'mtb3a-barmajiyat', fetch: impl });
    expect(await sender.send(delivery)).toEqual({ outcome: 'sent' });
    expect(calls[0]!.url).toBe('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token');
    expect((calls[0]!.init.headers as Record<string, string>)['metadata-flavor']).toBe('Google');
    expect((calls[1]!.init.headers as Record<string, string>).authorization).toBe('Bearer adc-token');
    expect(calls[1]!.url).toContain('/projects/mtb3a-barmajiyat/');
  });

  it('asks Google for a new access token once the old one is about to end', async () => {
    let now = new Date('2026-11-28T09:00:00Z');
    const { impl, calls } = fakeFetch([{ status: 200, body: { access_token: 'one', expires_in: 3600 } }, { status: 200 }, { status: 200, body: { access_token: 'two', expires_in: 3600 } }, { status: 200 }]);
    const sender = new FcmPushSender({ projectId: 'p', account, fetch: impl, now: () => now });
    await sender.send(delivery);
    now = new Date(now.getTime() + 3600_000 - 30_000);
    await sender.send(delivery);
    expect(calls.map((c) => c.url.includes('oauth2'))).toEqual([true, false, true, false]);
  });
});
