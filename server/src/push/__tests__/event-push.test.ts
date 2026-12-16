import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOMENTS_BUDGET } from '../../moments/budget.js';
import { MomentSwitchCache } from '../../moments/switches.js';
import { MOMENTS_OFF } from '../../moments/settings.js';
import { MemoryLedgerStore } from '../../repositories/memory.js';
import { createEventPush, insideBestTime, pushAccountantsOf, pushOwnersOf } from '../event-push.js';
import { FakePushSender } from '../fake-sender.js';
import { renderPush } from '../messages.js';
import { createPushService, DISABLED_PUSH } from '../service.js';

const logger = pino({ level: 'silent' });
/** Sunday 2026-12-13 12:00 in Asia/Jerusalem (UTC+2). */
const NOON = new Date('2026-12-13T10:00:00Z');
const hoursLater = (from: Date, h: number) => new Date(from.getTime() + h * 3_600_000);

async function seeded(options: { push?: boolean } = {}) {
  const store = new MemoryLedgerStore();
  const org = await store.organizations.create({ name: 'Firm', slug: 'firm', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
  const { user } = await store.users.create({
    email: 'a@firm.ps', displayName: 'A', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'en', organizationId: org.id,
    personal: { name: 'P', slug: 'p', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: NOON,
  });
  const session = await store.sessions.create({ userId: user.id, tokenDigest: 'a'.padEnd(64, '0'), kind: 'device', at: NOON, idleExpiresAt: hoursLater(NOON, 48), absoluteExpiresAt: hoursLater(NOON, 48), userAgent: null });
  await store.pushDevices.register({ userId: user.id, sessionId: session.id, platform: 'ios', token: 'tok', environment: 'production', at: NOON });
  const sender = new FakePushSender();
  const push = options.push === false ? DISABLED_PUSH : createPushService({ store, sender, logger });
  const switches = new MomentSwitchCache();
  const eventPush = createEventPush({ store, push, settings: { ...MOMENTS_OFF, budget: DEFAULT_MOMENTS_BUDGET }, switches, logger });
  return { store, user, sender, eventPush, switches };
}

describe('EventPush (MUT-617)', () => {
  it('sends an accountant event to every live phone with the kind and ids, and writes one sent row', async () => {
    const { store, user, sender, eventPush } = await seeded();
    const result = await eventPush.send(user.id, 'accountant_accepted', { eventKey: 'g1', data: { profileId: 'p1' } }, NOON);
    expect(result).toEqual({ status: 'sent' });
    expect(sender.deliveries).toHaveLength(1);
    expect(sender.deliveries[0]).toMatchObject({ title: 'MTB3A', body: 'Your accountant accepted the invite', data: { kind: 'accountant_accepted', profileId: 'p1' } });
    const rows = await store.moments.eventsOf(user.id, new Date(NOON.getTime() - 864e5));
    expect(rows.filter((r) => r.momentId === 'push.accountant_accepted' && r.kind === 'sent' && r.channel === 'push_server')).toHaveLength(1);
  });

  it('is silent in quiet hours (21:00–08:30 in the person’s zone), and sends again once they are over', async () => {
    const { user, sender, eventPush } = await seeded();
    expect(await eventPush.send(user.id, 'receipts_asked', { eventKey: 'a' }, new Date('2026-12-13T19:30:00Z'))).toEqual({ status: 'skipped', reason: 'quiet_hours' });
    expect(await eventPush.send(user.id, 'receipts_asked', { eventKey: 'b' }, new Date('2026-12-13T05:00:00Z'))).toEqual({ status: 'skipped', reason: 'quiet_hours' });
    expect(sender.deliveries).toHaveLength(0);
    expect(await eventPush.send(user.id, 'receipts_asked', { eventKey: 'c' }, new Date('2026-12-13T06:45:00Z'))).toEqual({ status: 'sent' });
  });

  it('holds the per-day push cap: a second event in 24 hours is skipped, a day later it goes', async () => {
    const { user, sender, eventPush } = await seeded();
    expect(await eventPush.send(user.id, 'period_ready', { eventKey: '1' }, NOON)).toEqual({ status: 'sent' });
    expect(await eventPush.send(user.id, 'receipts_asked', { eventKey: '2' }, hoursLater(NOON, 2))).toEqual({ status: 'skipped', reason: 'budget' });
    expect(sender.deliveries).toHaveLength(1);
    expect(await eventPush.send(user.id, 'receipts_asked', { eventKey: '3' }, hoursLater(NOON, 25))).toEqual({ status: 'sent' });
  });

  it('counts the phone’s own local reminders against the same cap', async () => {
    const { store, user, eventPush } = await seeded();
    await store.moments.record([
      { userId: user.id, profileId: null, momentId: 'push.reminder', class: 'service', kind: 'sent', channel: 'push_local', answer: null, interrupting: false, at: hoursLater(NOON, -3), clientEventId: 'local-1', meta: null },
    ]);
    expect(await eventPush.send(user.id, 'accountant_accepted', { eventKey: 'g' }, NOON)).toEqual({ status: 'skipped', reason: 'budget' });
  });

  it('follows the person’s own switches: receipts off, accountant notices off', async () => {
    const { store, user, eventPush } = await seeded();
    await store.reminders.updatePrefs({ userId: user.id, patch: { kinds: { receipts: false } }, at: NOON });
    expect(await eventPush.send(user.id, 'receipts_ready', { eventKey: 'r' }, NOON)).toEqual({ status: 'skipped', reason: 'switch_off' });
    await store.users.setMailCategory(user.id, 'accountantNotices', true, NOON);
    expect(await eventPush.send(user.id, 'period_ready', { eventKey: 'p' }, NOON)).toEqual({ status: 'skipped', reason: 'switch_off' });
  });

  it('holds a receipts nudge to the person’s days off and fixed best time, and tells the phone what it replaces', async () => {
    const { store, user, sender, eventPush } = await seeded();
    await store.reminders.updatePrefs({ userId: user.id, patch: { bestTime: 'evening', daysOff: ['sun'] }, at: NOON });
    expect(await eventPush.send(user.id, 'receipts_ready', { eventKey: 'r1' }, NOON)).toEqual({ status: 'skipped', reason: 'day_off' });
    await store.reminders.updatePrefs({ userId: user.id, patch: { daysOff: [] }, at: NOON });
    expect(await eventPush.send(user.id, 'receipts_ready', { eventKey: 'r2' }, NOON)).toEqual({ status: 'skipped', reason: 'outside_slot' });
    expect(await eventPush.send(user.id, 'receipts_ready', { eventKey: 'r3' }, new Date('2026-12-13T17:30:00Z'))).toEqual({ status: 'sent' });
    expect(sender.deliveries[0]!.data).toMatchObject({ kind: 'receipts_ready', replaces: 'receipts_read' });
  });

  it('is off when push is off, when the operator switched the moment off, and when the person has no phone', async () => {
    const dark = await seeded({ push: false });
    expect(await dark.eventPush.send(dark.user.id, 'accountant_accepted', { eventKey: 'g' }, NOON)).toEqual({ status: 'skipped', reason: 'off' });

    const { store, user, switches, eventPush } = await seeded();
    await store.moments.setSwitch({ momentId: 'push.period_ready', enabled: false, by: user.id, at: NOON });
    switches.invalidate();
    expect(await eventPush.send(user.id, 'period_ready', { eventKey: 'p' }, NOON)).toEqual({ status: 'skipped', reason: 'moment_off' });

    const bare = await seeded();
    await bare.store.pushDevices.removeByIds((await bare.store.pushDevices.listLive(bare.user.id, NOON)).map((d) => d.id));
    expect(await bare.eventPush.send(bare.user.id, 'accountant_accepted', { eventKey: 'g' }, NOON)).toEqual({ status: 'skipped', reason: 'no_device' });
  });

  it('a re-run of the same event writes one ledger row', async () => {
    const { store, user, eventPush } = await seeded();
    await eventPush.send(user.id, 'accountant_accepted', { eventKey: 'same' }, NOON);
    await eventPush.send(user.id, 'accountant_accepted', { eventKey: 'same' }, hoursLater(NOON, 30));
    const rows = await store.moments.eventsOf(user.id, new Date(NOON.getTime() - 864e5));
    expect(rows.filter((r) => r.momentId === 'push.accountant_accepted')).toHaveLength(1);
  });
});

describe('insideBestTime (MUT-617)', () => {
  it('reads the phone’s slots: morning on workdays, afternoon on Friday and Saturday, evening any day, learned hour when known', () => {
    expect(insideBestTime({ bestTime: 'morning' }, null, 'sun', 9 * 60 + 30)).toBe(true);
    expect(insideBestTime({ bestTime: 'morning' }, null, 'fri', 9 * 60 + 30)).toBe(false);
    expect(insideBestTime({ bestTime: 'afternoon' }, null, 'sat', 16 * 60)).toBe(true);
    expect(insideBestTime({ bestTime: 'evening' }, null, 'tue', 20 * 60)).toBe(false);
    expect(insideBestTime({ bestTime: 'learn' }, null, 'tue', 13 * 60)).toBe(true);
    expect(insideBestTime({ bestTime: 'learn' }, 18, 'tue', 18 * 60 + 40)).toBe(true);
    expect(insideBestTime({ bestTime: 'learn' }, 18, 'tue', 13 * 60)).toBe(false);
  });
});

describe('who hears it (MUT-617)', () => {
  it('pushes every owner of the profile, and every accountant with an active grant', async () => {
    const calls: Array<[string, string, string]> = [];
    const eventPush = { send: async (userId: string, kind: string, input: { eventKey: string }) => (calls.push([userId, kind, input.eventKey]), { status: 'sent' as const }) };
    const store = {
      memberships: { listOwnersOf: async () => [{ userId: 'o1' }, { userId: 'o2' }] },
      accountantGrants: { listByOrganization: async () => [{ status: 'ACTIVE', accountantUserId: 'a1' }, { status: 'PENDING', accountantUserId: null }, { status: 'REVOKED', accountantUserId: 'a2' }] },
    };
    await pushOwnersOf({ store: store as never, eventPush }, 'org', 'receipts_asked', { eventKey: 'k' }, NOON);
    await pushAccountantsOf({ store: store as never, eventPush }, 'org', 'period_ready', { eventKey: 'k' }, NOON);
    expect(calls).toEqual([['o1', 'receipts_asked', 'k:o1'], ['o2', 'receipts_asked', 'k:o2'], ['a1', 'period_ready', 'k:a1']]);
  });
});

describe('the four event push lines (MUT-617)', () => {
  it('say what happened and nothing else, in Arabic, English and Hebrew', () => {
    for (const kind of ['receipts_ready', 'accountant_accepted', 'receipts_asked', 'period_ready'] as const) {
      for (const locale of ['ar', 'en', 'he'] as const) {
        const { title, body } = renderPush(kind, {}, locale);
        expect(title.length).toBeGreaterThan(0);
        expect(body.length).toBeGreaterThan(0);
        expect(body).not.toMatch(/\d/);
      }
    }
  });
});

describe('accountant request pushes (MUT-2001, ADR-548)', () => {
  it('name the office to the client and the client to the accountant, never the note', () => {
    expect(renderPush('accountant_request', {}, 'en', { office: 'Haddad & Co' }).body).toBe('Connection request from Haddad & Co');
    expect(renderPush('accountant_request', {}, 'en').body).toBe('New connection request');
    expect(renderPush('accountant_request', {}, 'ar', { office: 'Haddad' }).body).toBe('طلب ربط من \u2068Haddad\u2069');
    expect(renderPush('accountant_request', {}, 'he', { office: 'Haddad' }).body).toBe('בקשת חיבור מ-\u2068Haddad\u2069');
    expect(renderPush('accountant_request_accepted', {}, 'en', { client: 'Lina' }).body).toBe('Lina shared their books with you');
    expect(renderPush('accountant_request_accepted', {}, 'ar', { client: 'Lina' }).body).toBe('شاركك \u2068Lina\u2069 دفاتره');
    expect(renderPush('accountant_request_accepted', {}, 'he').body).toBe('לקוח שיתף איתך את הספרים');
  });

  it('send through the event path with the office as a name and the request id as data', async () => {
    const { eventPush, sender, user } = await seeded();
    const result = await eventPush.send(user.id, 'accountant_request', { eventKey: 'r1', data: { requestId: 'req1' }, names: { office: 'Haddad' } }, NOON);
    expect(result).toEqual({ status: 'sent' });
    expect(sender.deliveries[0]).toMatchObject({ body: 'Connection request from Haddad', data: { kind: 'accountant_request', requestId: 'req1' } });
  });
});

describe('form101_sent copy (MUT-1995, ADR-563)', () => {
  it('prints the first name in each language, the generic line without one', () => {
    expect(renderPush('form101_sent', {}, 'en', { employee: 'Lina' }).body).toBe('Lina sent Form 101');
    expect(renderPush('form101_sent', {}, 'en').body).toBe('A new Form 101 arrived');
    expect(renderPush('form101_sent', {}, 'ar', { employee: 'لينا' }).body).toContain('لينا');
    expect(renderPush('form101_sent', {}, 'he', { employee: 'לינה' }).body).toContain('טופס 101');
    expect(renderPush('form101_sent', {}, 'he').body).toBe('התקבל טופס 101 חדש');
  });

  it('goes through the gate like the other event pushes: sent once with the name only in the line', async () => {
    const { user, sender, eventPush } = await seeded();
    const result = await eventPush.send(user.id, 'form101_sent', { eventKey: 'v1', data: { profileId: 'p', employeeId: 'e', versionId: 'v1' }, names: { employee: 'Lina' } }, NOON);
    expect(result).toEqual({ status: 'sent' });
    expect(sender.deliveries[0]).toMatchObject({ body: 'Lina sent Form 101', data: { kind: 'form101_sent', profileId: 'p', employeeId: 'e', versionId: 'v1' } });
    expect(Object.keys(sender.deliveries[0]!.data).sort()).toEqual(['employeeId', 'kind', 'profileId', 'versionId']);
  });
});

describe('EventPush stores the bell event (MUT-2083)', () => {
  it('stores each reminder kind once per key with its profile and period, whatever the push does', async () => {
    const { store, user, eventPush } = await seeded();
    await eventPush.send(user.id, 'period_ready', { eventKey: 'pr1', data: { profileId: '5b7c0000-0000-4000-8000-000000000001', periodKey: '2026-10' } }, NOON);
    await eventPush.send(user.id, 'period_ready', { eventKey: 'pr1', data: { profileId: '5b7c0000-0000-4000-8000-000000000001', periodKey: '2026-10' } }, NOON);
    // Quiet hours: skipped as a push, still in the bell.
    expect(await eventPush.send(user.id, 'receipts_asked', { eventKey: 'ra1' }, new Date('2026-12-13T19:30:00Z'))).toEqual({ status: 'skipped', reason: 'quiet_hours' });
    const rows = await store.notifications.recentOf(user.id, new Date(NOON.getTime() - 864e5 * 2), 10);
    expect(rows.map((r) => [r.kind, r.profileId, r.subjectRef]).sort()).toEqual([
      ['period_ready', '5b7c0000-0000-4000-8000-000000000001', '2026-10'],
      ['receipts_asked', null, null],
    ]);
  });

  it('stores nothing for a kind the bell lists elsewhere, and still stores while push is off', async () => {
    const { store, user, eventPush } = await seeded({ push: false });
    await eventPush.send(user.id, 'accountant_request', { eventKey: 'q1' }, NOON);
    await eventPush.send(user.id, 'form101_sent', { eventKey: 'f1' }, NOON);
    expect(await store.notifications.hasUnread(user.id, new Date(NOON.getTime() - 864e5))).toBe(false);
    await eventPush.send(user.id, 'accountant_accepted', { eventKey: 'g1', data: { profileId: 'p1' } }, NOON);
    expect(await store.notifications.hasUnread(user.id, new Date(NOON.getTime() - 864e5))).toBe(true);
  });
});

