import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { acceptInvite, accountantHarness, businessOf, inviteAccountant, inviteTokenFor, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/**
 * MUT-617 (ADR-483): the server events the phone cannot know offline reach the phone. The accountant accepted and the
 * accountant asked for receipts reach the owner; the owner's Done reaches the accountant. Same rules as the other pushes:
 * the accountant-notices switch, quiet hours, one push a day; the mails still go. No names or numbers on the lock screen.
 */
const KEY = '2026-B5';
const DAY = 86_400_000;

function pushHarness() {
  const store = new MemoryLedgerStore();
  const sender = new FakePushSender();
  const push = createPushService({ store, sender, logger: pino({ level: 'silent' }) });
  const h = accountantHarness({ store, push, vatPeriodReminders: true });
  return { h, sender, store };
}

async function phoneOf(h: AccountantHarness, p: Person, token: string) {
  const res = await h.app.request('/v1/push-devices', json({ platform: 'ios', token }, p.auth));
  expect(res.status).toBeLessThan(300);
}

describe('accountant accepted (MUT-617)', () => {
  it('pushes the owner’s phone once, with no name in it, and the mail still goes', async () => {
    const { h, sender } = pushHarness();
    const owner = await person(h, { displayName: 'Basel Sader' });
    const profileId = await businessOf(h, owner, 'Sader Studio');
    await phoneOf(h, owner, 'owner-token');
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    const acc = await person(h, { email: 'sami@books.ps', displayName: 'Sami Haddad' });
    expect((await acceptInvite(h, acc, inviteTokenFor(h, 'sami@books.ps'))).status).toBe(200);
    expect(sender.deliveries).toHaveLength(1);
    expect(sender.deliveries[0]).toMatchObject({ token: 'owner-token', body: 'Your accountant accepted the invite', data: { kind: 'accountant_accepted', profileId } });
    expect(JSON.stringify(sender.deliveries[0])).not.toContain('Sami');
    expect(h.transport.list({ to: owner.email }).some((m) => m.template === 'accountant-accepted')).toBe(true);
  });

  it('sends nothing when the owner turned accountant notices off, or has no phone', async () => {
    const { h, sender } = pushHarness();
    const owner = await person(h, { displayName: 'Basel Sader' });
    const profileId = await businessOf(h, owner, 'Sader Studio');
    await phoneOf(h, owner, 'owner-token');
    await h.store.users.setMailCategory(owner.userId, 'accountantNotices', true, h.now());
    await inviteAccountant(h, owner, profileId, 'sami@books.ps');
    await acceptInvite(h, await person(h, { email: 'sami@books.ps' }), inviteTokenFor(h, 'sami@books.ps'));
    expect(sender.deliveries).toEqual([]);
  });
});

describe('period ready and receipts asked (MUT-617)', () => {
  async function setup() {
    const ctx = pushHarness();
    const { h } = ctx;
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const profileId = await businessOf(h, owner, 'Sader Studio');
    const accountant = await shared(h, owner, profileId);
    await h.store.vatPeriods.announce({ organizationId: profileId, periodKey: KEY, at: h.now(), followUpDueAt: new Date(h.now().getTime() + 5 * DAY) });
    await phoneOf(h, owner, 'owner-token');
    await phoneOf(h, accountant, 'accountant-token');
    return { ...ctx, owner, profileId, accountant };
  }

  it('the owner’s Done reaches the accountant’s phone', async () => {
    const { h, sender, owner, profileId } = await setup();
    const res = await h.app.request(`/v1/profiles/${profileId}/vat-periods/${KEY}/done`, json({}, owner.auth));
    expect(res.status).toBe(200);
    expect(sender.deliveries).toHaveLength(1);
    expect(sender.deliveries[0]).toMatchObject({ token: 'accountant-token', data: { kind: 'period_ready', profileId, periodKey: KEY, replaces: 'period' } });
    expect(await read(await h.app.request(`/v1/profiles/${profileId}/vat-periods/current`, { headers: owner.auth }))).toMatchObject({ period: { state: 'CLIENT_DONE' } });
  });

  it('the accountant’s ask reaches the owner’s phone, once per ask', async () => {
    const { h, sender, accountant, profileId } = await setup();
    const ask = () => h.app.request(`/v1/clients/${profileId}/vat-periods/${KEY}/review`, json({ decision: 'MORE_NEEDED', note: 'October fuel' }, accountant.auth));
    expect((await ask()).status).toBe(200);
    expect(sender.deliveries).toHaveLength(1);
    expect(sender.deliveries[0]).toMatchObject({ token: 'owner-token', body: 'Your accountant asked for missing receipts', data: { kind: 'receipts_asked', profileId, periodKey: KEY } });
    expect(JSON.stringify(sender.deliveries[0])).not.toContain('fuel');
    // the second ask, 26 hours later, is its own event under the same day cap
    h.setNow(new Date(h.now().getTime() + 26 * 3_600_000));
    expect((await ask()).status).toBe(200);
    expect(sender.deliveries).toHaveLength(2);
  });

  it('a push never changes the answer: with no phone registered the Done still answers 200', async () => {
    const h = accountantHarness({ vatPeriodReminders: true });
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const profileId = await businessOf(h, owner);
    await shared(h, owner, profileId);
    await h.store.vatPeriods.announce({ organizationId: profileId, periodKey: KEY, at: h.now(), followUpDueAt: new Date(h.now().getTime() + 5 * DAY) });
    expect((await h.app.request(`/v1/profiles/${profileId}/vat-periods/${KEY}/done`, json({}, owner.auth))).status).toBe(200);
  });
});
