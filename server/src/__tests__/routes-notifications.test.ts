import { describe, expect, it } from 'vitest';
import { DAY, accountantHarness, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2083 (epic MUT-2041, ADR-631): GET /v1/me/notifications, POST …/{id}/read and `notificationsUnread` on /v1/me.
 * The harness's clock is 2026-11-06 09:00 UTC.
 */
const MONEY_KEYS = /amount|minor|total|sum|balance|gross|outstanding|currency|price/i;
const get = (h: AccountantHarness, who: Person) => h.app.request('/v1/me/notifications', { headers: who.auth });
const markRead = (h: AccountantHarness, who: Person, id: string) => h.app.request(`/v1/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', headers: who.auth });
const me = async (h: AccountantHarness, who: Person) => read(await h.app.request('/v1/me', { headers: who.auth }));
const itemsOf = async (h: AccountantHarness, who: Person) => (await read(await get(h, who))).items as Loose[];
const messagesOf = async (h: AccountantHarness, who: Person) => (await itemsOf(h, who)).filter((i) => i.kind === 'message');

function harness(over: Parameters<typeof accountantHarness>[0] = {}) {
  return accountantHarness({ businessHome: true, accountantMessages: true, accountantRequests: true, accountantProvisioning: true, ...over });
}

function verify(h: AccountantHarness, p: Person): Person {
  const people = (h.store as unknown as { people: Map<string, { emailVerifiedAt: Date | null }> }).people;
  people.get(p.userId)!.emailVerifiedAt = h.now();
  return p;
}

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = harness(over);
  const owner = verify(h, await person(h, { displayName: 'Samer Haddad' }));
  const profileId = await businessOf(h, owner, 'Café Nour');
  return { h, owner, profileId };
}

/** The accountant writes in the owner's accountant thread (the owner starts it first). */
async function accountantWrites(h: AccountantHarness, owner: Person, profileId: string, accountant: Person, body = 'Please send the receipts'): Promise<string> {
  const { startable } = await read(await h.app.request(`/v1/threads?profileId=${profileId}`, { headers: owner.auth }));
  const thread = await read(await h.app.request('/v1/threads', json({ profileId, grantId: startable[0].grantId }, { ...owner.auth, ...idem() })));
  const sent = await h.app.request(`/v1/clients/${profileId}/threads/${thread.id}/messages`, json({ body }, { ...accountant.auth, ...idem() }));
  expect(sent.status).toBe(201);
  return thread.id as string;
}

async function pendingRequestFor(h: AccountantHarness, target: Person): Promise<{ id: string; accountant: Person }> {
  const accountant = verify(h, await person(h, { sharing: false, displayName: 'Hadi Khatib' }));
  await h.store.provision.setApproval({ userId: accountant.userId, enabled: true, createLimitPerDay: null, lookupLimitPerDay: null, at: h.now() });
  const res = await h.app.request('/v1/clients/requests', json({ email: target.email, note: 'Please share your books' }, { ...accountant.auth, ...idem() }));
  expect(res.status).toBe(202);
  return { id: (await read(res)).id as string, accountant };
}

describe('GET /v1/me/notifications: access and flag', () => {
  it('404 on both routes while BUSINESS_HOME is off, and no notificationsUnread on /v1/me', async () => {
    const { h, owner } = await setup({ businessHome: false });
    expect((await get(h, owner)).status).toBe(404);
    expect((await markRead(h, owner, 'reminder:x')).status).toBe(404);
    expect(await me(h, owner)).not.toHaveProperty('notificationsUnread');
  });

  it('answers an empty list and notificationsUnread false while nothing is new; never cached', async () => {
    const { h, owner } = await setup();
    const res = await get(h, owner);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(await read(res)).toEqual({ items: [] });
    expect((await me(h, owner)).notificationsUnread).toBe(false);
  });

  it('needs a session', async () => {
    const { h } = await setup();
    expect((await h.app.request('/v1/me/notifications')).status).toBe(401);
  });
});

describe('messages', () => {
  it('an owner and a co-owner see the accountant’s message; opening it in Messages clears the bell', async () => {
    const { h, owner, profileId } = await setup();
    const coOwner = await person(h);
    await h.store.memberships.grant(coOwner.userId, profileId, h.now());
    await reroleMember(h.store, coOwner.userId, profileId, 'OWNER');
    const accountant = await shared(h, owner, profileId);
    const threadId = await accountantWrites(h, owner, profileId, accountant);
    for (const who of [owner, coOwner]) {
      expect(await messagesOf(h, who)).toEqual([
        { id: `message:${threadId}`, kind: 'message', reminderKind: null, profileId, profileName: 'Café Nour', subject: 'Hadi Accountant', at: '2026-11-06T09:00:00.000Z', read: false, target: { type: 'thread', threadId, profileId } },
      ]);
    }
    expect((await me(h, owner)).notificationsUnread).toBe(true);
    // Messages' own read (the thread's mark) clears the bell, for this person only.
    await h.store.support.markRead({ threadId, userId: owner.userId, at: new Date(h.now().getTime() + 1000) });
    expect((await messagesOf(h, owner))[0]!.read).toBe(true);
    // The accepted-invite reminder is still unopened for both.
    const [accepted] = (await itemsOf(h, owner)).filter((i) => i.reminderKind === 'accountant_accepted');
    expect((await markRead(h, owner, accepted!.id)).status).toBe(204);
    expect((await me(h, owner)).notificationsUnread).toBe(false);
    expect((await me(h, coOwner)).notificationsUnread).toBe(true);
  });

  it('POST read on a message writes the thread read; staff see no thread of the profile', async () => {
    const { h, owner, profileId } = await setup();
    const staff = await person(h);
    await h.store.memberships.grant(staff.userId, profileId, h.now());
    await reroleMember(h.store, staff.userId, profileId, 'BOOKKEEPER');
    const accountant = await shared(h, owner, profileId);
    const threadId = await accountantWrites(h, owner, profileId, accountant);
    expect(await itemsOf(h, staff)).toEqual([]);
    expect((await markRead(h, staff, `message:${threadId}`)).status).toBe(404);
    expect((await markRead(h, owner, `message:${threadId}`)).status).toBe(204);
    expect((await messagesOf(h, owner))[0]!.read).toBe(true);
  });
});

describe('requests', () => {
  it('lists a pending request by the accountant’s name, reads it on open, and a resend is unread again', async () => {
    const { h, owner } = await setup();
    const { id, accountant } = await pendingRequestFor(h, owner);
    const [item] = await itemsOf(h, owner);
    expect(item).toMatchObject({ id: `request:${id}`, kind: 'request', profileId: null, subject: 'Hadi Khatib', read: false, target: { type: 'request', requestId: id } });
    expect((await me(h, owner)).notificationsUnread).toBe(true);
    expect((await markRead(h, owner, `request:${id}`)).status).toBe(204);
    expect((await markRead(h, owner, `request:${id}`)).status).toBe(204);
    expect((await itemsOf(h, owner))[0]!.read).toBe(true);
    expect((await me(h, owner)).notificationsUnread).toBe(false);
    h.setNow(new Date(h.now().getTime() + DAY + 1000));
    const resent = await h.app.request(`/v1/clients/requests/${id}/resend`, json({}, accountant.auth));
    expect(resent.status).toBe(200);
    expect((await itemsOf(h, owner)).find((i) => i.id === `request:${id}`)!.read).toBe(false);
    expect((await me(h, owner)).notificationsUnread).toBe(true);
  });

  it('is the person’s own: another person neither sees it nor can open it', async () => {
    const { h, owner } = await setup();
    const { id } = await pendingRequestFor(h, owner);
    const other = await person(h);
    expect(await itemsOf(h, other)).toEqual([]);
    expect((await markRead(h, other, `request:${id}`)).status).toBe(404);
  });

  it('is left out while ACCOUNTANT_REQUESTS is off', async () => {
    const on = await setup();
    await pendingRequestFor(on.h, on.owner);
    const store = on.h.store;
    const off = accountantHarness({ store, businessHome: true, accountantRequests: false, accountantMessages: true });
    expect(await itemsOf(off, on.owner)).toEqual([]);
  });
});

describe('reminders', () => {
  it('lists the person’s own reminder events with the profile, opens one, and refuses another person’s', async () => {
    const { h, owner, profileId } = await setup();
    const other = await person(h);
    await h.store.notifications.record({ userId: owner.userId, profileId, kind: 'period_ready', eventKey: 'period-ready:1', subjectRef: '2026-10', at: h.now() });
    await h.store.notifications.record({ userId: owner.userId, profileId: null, kind: 'receipts_ready', eventKey: 'r1', subjectRef: null, at: new Date(h.now().getTime() - 1000) });
    const items = await itemsOf(h, owner);
    expect(items.map((i) => i.kind)).toEqual(['reminder', 'reminder']);
    expect(items[0]).toMatchObject({ reminderKind: 'period_ready', profileId, profileName: 'Café Nour', subject: '2026-10', read: false, target: { type: 'period', profileId, periodKey: '2026-10' } });
    expect(items[1]).toMatchObject({ reminderKind: 'receipts_ready', profileId: null, profileName: null, target: { type: 'receipts' } });
    expect(await itemsOf(h, other)).toEqual([]);
    expect((await markRead(h, other, items[0]!.id)).status).toBe(404);
    expect((await markRead(h, owner, items[0]!.id)).status).toBe(204);
    expect((await me(h, owner)).notificationsUnread).toBe(true);
    expect((await markRead(h, owner, items[1]!.id)).status).toBe(204);
    expect((await me(h, owner)).notificationsUnread).toBe(false);
  });

  it('a "Receipts read" row opens its receipt on its business, a batch the list, a deleted one says so (MUT-2606)', async () => {
    const { h, owner, profileId } = await setup();
    const batch = '00000000-0000-4000-8000-0000000026a6';
    const receipt = async (uploadBatchId: string | null = null) =>
      (await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-06', uploadedByUserId: owner.userId, requestId: null, uploadBatchId }, h.now())).id;
    // As the rows already in the bell were stored: the receipt's id, and no profile.
    let ago = 0;
    const stored = (eventKey: string) => h.store.notifications.record({ userId: owner.userId, profileId: null, kind: 'receipts_ready', eventKey, subjectRef: null, at: new Date(h.now().getTime() - 1000 * ++ago) });
    const alone = await receipt();
    const [first, second] = [await receipt(batch), await receipt(batch)];
    const deleted = await receipt();
    await h.store.expenseReceipts.softDelete(profileId, deleted, h.now());
    const removed = '00000000-0000-4000-8000-000000000000';
    for (const id of [alone, first, deleted, removed]) await stored(id);
    const items = await itemsOf(h, owner);
    expect(items.map((i) => i.target)).toEqual([
      { type: 'receipts', profileId, receiptId: alone },
      { type: 'receipts', profileId },
      { type: 'receipts', profileId, deleted: true },
      { type: 'receipts', deleted: true },
    ]);
    expect(items[0]).toMatchObject({ profileId, profileName: 'Café Nour' });
    await h.store.expenseReceipts.softDelete(profileId, second, h.now());
    expect((await itemsOf(h, owner))[1]!.target).toEqual({ type: 'receipts', profileId, receiptId: first });
  });

  it('leaves out a "Receipts read" row whose receipt is on a business the person cannot see (MUT-2606)', async () => {
    const { h, owner } = await setup();
    const stranger = await person(h);
    const foreign = await businessOf(h, stranger, 'Not mine');
    const { id } = await h.store.expenseReceipts.create({ organizationId: foreign, expenseId: null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-06', uploadedByUserId: owner.userId, requestId: null }, h.now());
    await h.store.notifications.record({ userId: owner.userId, profileId: null, kind: 'receipts_ready', eventKey: id, subjectRef: null, at: h.now() });
    expect(await itemsOf(h, owner)).toEqual([]);
  });

  it('names the accountant on an accepted invite (MUT-2084), looked up from the grant; left out once the grant is gone', async () => {
    const { h, owner, profileId } = await setup();
    await shared(h, owner, profileId);
    const accepted = () => itemsOf(h, owner).then((items) => items.filter((i) => i.reminderKind === 'accountant_accepted'));
    expect(await accepted()).toEqual([expect.objectContaining({ profileId, profileName: 'Café Nour', subject: 'Hadi Accountant', target: { type: 'accountant', profileId } })]);
    // A key that names no grant (or a grant on another profile) gives no name, so no row
    await h.store.notifications.record({ userId: owner.userId, profileId, kind: 'accountant_accepted', eventKey: 'grant-accepted:00000000-0000-4000-8000-000000000000', subjectRef: null, at: h.now() });
    await h.store.notifications.record({ userId: owner.userId, profileId, kind: 'accountant_accepted', eventKey: 'something-else', subjectRef: null, at: h.now() });
    expect(await accepted()).toHaveLength(1);
    const [grant] = await h.store.accountantGrants.listByOrganization(profileId);
    await h.store.accountantGrants.revoke({ organizationId: profileId, grantId: grant!.id, at: h.now(), auditFor: () => [] });
    expect(await accepted()).toEqual([]);
  });

  it('leaves out an event on a profile the person can no longer see, and older than 30 days', async () => {
    const { h, owner } = await setup();
    const stranger = await person(h);
    const foreign = await businessOf(h, stranger, 'Not mine');
    await h.store.notifications.record({ userId: owner.userId, profileId: foreign, kind: 'period_ready', eventKey: 'x', subjectRef: '2026-10', at: h.now() });
    await h.store.notifications.record({ userId: owner.userId, profileId: null, kind: 'receipts_ready', eventKey: 'old', subjectRef: null, at: new Date(h.now().getTime() - 31 * DAY) });
    expect(await itemsOf(h, owner)).toEqual([]);
    expect((await me(h, owner)).notificationsUnread).toBe(false);
  });

  it('an unknown or malformed id is 404', async () => {
    const { h, owner } = await setup();
    for (const id of ['nonsense', 'reminder:', 'reminder:00000000-0000-4000-8000-000000000000', 'thing:1']) expect((await markRead(h, owner, id)).status).toBe(404);
  });
});

describe('the list as a whole', () => {
  it('merges the sources newest first, caps at 50, and carries no money or text key', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    await accountantWrites(h, owner, profileId, accountant, 'Your amount of 500 ILS is late');
    await pendingRequestFor(h, owner);
    for (let i = 0; i < 55; i++) await h.store.notifications.record({ userId: owner.userId, profileId, kind: 'receipts_asked', eventKey: `k${i}`, subjectRef: '2026-10', at: new Date(h.now().getTime() - (i + 1) * 60_000) });
    const items = await itemsOf(h, owner);
    expect(items).toHaveLength(50);
    expect(items.map((i) => i.at)).toEqual([...items.map((i) => i.at)].sort().reverse());
    const keys = JSON.stringify(items).match(/"([^"]+)":/g) ?? [];
    expect(keys.filter((k) => MONEY_KEYS.test(k) || /body|text|note/i.test(k))).toEqual([]);
    expect(JSON.stringify(items)).not.toMatch(/500 ILS|send the receipts|share your books/);
  });
});
