import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import type { UserLocale } from '../../repositories/ports.js';
import { FakePushSender } from '../fake-sender.js';
import { fcmMessage } from '../fcm-sender.js';
import { renderPush } from '../messages.js';
import type { PushKind, PushRequest } from '../ports.js';
import { PUSH_SOUND, pushChannelOf, pushGroupOf } from '../presentation.js';
import { createPushService } from '../service.js';

/** MUT-2514 (ADR-772): what makes a sound, which channel a push names, and what arrives as one. */
const KINDS = Object.keys(PUSH_SOUND) as PushKind[];
const PROFILE = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const AT = new Date('2026-12-25T09:00:00Z');

interface AppleMessage { apns: { headers: Record<string, string>; payload: { aps: Record<string, string> } } }
interface AndroidMessage { android: { collapse_key?: string; notification?: { tag?: string; channel_id?: string } } }

async function phone(channels: boolean) {
  const store = new MemoryLedgerStore();
  const org = await store.organizations.create({ name: 'Firm', slug: 'firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({
    email: 'a@firm.ps', displayName: 'A', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'en', organizationId: org.id,
    personal: { name: 'P', slug: 'p', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT,
  });
  const until = new Date(AT.getTime() + 864e5);
  const session = await store.sessions.create({ userId: user.id, tokenDigest: 'a'.repeat(64), kind: 'device', at: AT, idleExpiresAt: until, absoluteExpiresAt: until, userAgent: null });
  await store.pushDevices.register({ userId: user.id, sessionId: session.id, platform: 'android', token: 'tok', environment: 'production', channels, at: AT });
  const sender = new FakePushSender();
  const service = createPushService({ store, sender, logger: pino({ level: 'silent' }) });
  return async (kind: PushKind, data: Record<string, string> = {}, extra: Partial<PushRequest> = {}) => {
    await service.notifyUser(user.id, { kind, vars: {}, data, ...extra }, AT);
    return fcmMessage(sender.deliveries.at(-1)!) as unknown as AppleMessage & AndroidMessage;
  };
}

describe('sound and channel per kind (MUT-2514)', () => {
  it('a message, a question, an approval and a request sound; everything else is silent', () => {
    expect(KINDS.filter((kind) => PUSH_SOUND[kind]).sort()).toEqual([
      'accountant_message', 'accountant_request', 'accountant_thread_reply', 'approvals_waiting', 'document_inquiry',
      'document_request', 'document_sent_back',
      'expense_decided', 'receipts_asked', 'support_alert', 'support_reply', 'test',
    ]);
  });

  it.each(KINDS)('%s: the iPhone sound and the Android channel agree', async (kind) => {
    const message = await (await phone(true))(kind, { profileId: PROFILE });
    expect(message.apns.payload.aps.sound).toBe(PUSH_SOUND[kind] ? 'default' : undefined);
    expect(message.android.notification?.channel_id).toBe(PUSH_SOUND[kind] ? 'people' : 'reminders');
    expect(pushChannelOf(kind)).toBe(message.android.notification?.channel_id);
  });

  it('a phone that has not said it has the channels is sent none', async () => {
    const send = await phone(false);
    for (const kind of KINDS) expect((await send(kind)).android.notification).not.toHaveProperty('channel_id');
  });
});

describe('several of one kind arrive as one (MUT-2514)', () => {
  it('one kind and profile share a key on both platforms; another profile or kind does not', async () => {
    const send = await phone(true);
    const first = await send('quote_accepted', { profileId: PROFILE, documentId: 'd1' });
    const second = await send('quote_accepted', { profileId: PROFILE, documentId: 'd2' });
    const key = `quote_accepted:${PROFILE}`;
    for (const m of [first, second]) {
      expect(m.apns.headers['apns-collapse-id']).toBe(key);
      expect(m.apns.payload.aps['thread-id']).toBe(key);
      expect(m.android).toMatchObject({ collapse_key: key, notification: { tag: key } });
    }
    expect((await send('quote_accepted', { profileId: OTHER })).apns.headers['apns-collapse-id']).not.toBe(key);
    expect((await send('quote_changes_asked', { profileId: PROFILE })).apns.headers['apns-collapse-id']).not.toBe(key);
  });

  it('a push that names its own key keeps it, and still stacks with its kind', async () => {
    const message = await (await phone(true))('accountant_thread_reply', { profileId: PROFILE }, { collapseKey: 'thread:t1' });
    expect(message.apns.headers['apns-collapse-id']).toBe('thread:t1');
    expect(message.android.notification?.tag).toBe('thread:t1');
    expect(message.apns.payload.aps['thread-id']).toBe(`accountant_thread_reply:${PROFILE}`);
  });

  it('with no profile: by conversation, else by kind', () => {
    expect(pushGroupOf('support_alert', { threadId: 'a' })).not.toBe(pushGroupOf('support_alert', { threadId: 'b' }));
    expect(pushGroupOf('daily_checkin', {})).toBe('daily_checkin');
  });

  it.each(KINDS)('%s: the key fits APNs’ 64 bytes', (kind) => {
    expect(Buffer.byteLength(pushGroupOf(kind, { profileId: PROFILE }))).toBeLessThanOrEqual(64);
  });
});

describe('the lock screen shows no amounts (MUT-2514, ADR-548)', () => {
  const AMOUNT = 98765;
  const vars = { amount: AMOUNT, amountMinor: AMOUNT, total: AMOUNT, totalMinor: AMOUNT, count: 3, days: 7, number: 12, kind: 0, stage: 1, category: 0, variant: 1, waiting: 2, removingSoon: 1 };
  const names = { amount: '₪987.65', total: '₪987.65', sender: 'Nour', office: 'Khatib', client: 'Sader', profile: 'Studio', business: 'Studio', employee: 'Rana', kind: 'expense', date: '2026-12-01', number: '' };

  it.each(KINDS)('%s: no amount and no currency, in any language', (kind) => {
    for (const locale of ['ar', 'en', 'he'] as UserLocale[]) {
      for (const returned of [0, 1]) {
        const { title, body } = renderPush(kind, { ...vars, returned }, locale, names);
        expect(body.length).toBeGreaterThan(0);
        expect(`${title} ${body}`).not.toMatch(/98,?765|987\.65|[₪$€£]|\b(ILS|USD|EUR|JOD)\b|شيكل|شيقل|دينار|دولار|שקל|ש"ח/);
      }
    }
  });
});
