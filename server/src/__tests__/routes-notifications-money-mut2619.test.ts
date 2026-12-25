import { describe, expect, it } from 'vitest';
import { sendReceiptsReady } from '../receipts/receipts-ready.js';
import type { ReceiptSuggestion } from '../repositories/ports.js';
import { accountantHarness, businessOf, expenseOn, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2619 (ADR-790): the money a bell row names, decided per reader when the list is read, and "Mark all read".
 * The harness's clock is 2026-11-06 09:00 UTC.
 */
const get = (h: AccountantHarness, who: Person, headers: Record<string, string> = {}) => h.app.request('/v1/me/notifications', { headers: { ...who.auth, ...headers } });
const itemsOf = async (h: AccountantHarness, who: Person, headers?: Record<string, string>) => (await read(await get(h, who, headers))).items as Loose[];
const markRead = (h: AccountantHarness, who: Person, id: string) => h.app.request(`/v1/me/notifications/${encodeURIComponent(id)}/read`, { method: 'POST', headers: who.auth });
const readAll = (h: AccountantHarness, who: Person) => h.app.request('/v1/me/notifications/read-all', { method: 'POST', headers: who.auth });
const unread = async (h: AccountantHarness, who: Person, headers: Record<string, string> = {}) => (await read(await h.app.request('/v1/me', { headers: { ...who.auth, ...headers } }))).notificationsUnread;

async function setup() {
  const h = accountantHarness({ businessHome: true, accountantMessages: true, accountantRequests: true, accountantProvisioning: true });
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner, 'Café Nour');
  return { h, owner, profileId };
}

async function member(h: AccountantHarness, profileId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER'): Promise<Person> {
  const who = await person(h);
  await h.store.memberships.grant(who.userId, profileId, h.now());
  await reroleMember(h.store, who.userId, profileId, role);
  return who;
}

const suggestion = (confidence: number, source: 'ocr' | 'pdf-text' = 'ocr'): ReceiptSuggestion => ({
  readerVersion: 't',
  totalMinor: { value: '500', source, confidence },
  currency: { value: 'ILS', source, confidence: 0.9 },
  vendorName: { value: 'Aroma', source, confidence: 0.9 },
});

interface Row {
  uploader: Person;
  expenseId?: string | null;
  suggested?: ReceiptSuggestion;
  batch?: string;
}

/** A read receipt and the bell row its push stored, `ago` seconds old. */
async function receiptRow(h: AccountantHarness, profileId: string, who: Person, input: Row, ago = 0): Promise<string> {
  const { id } = await h.store.expenseReceipts.create(
    { organizationId: profileId, expenseId: input.expenseId ?? null, filename: 'r.pdf', mimeType: 'application/pdf', sizeBytes: 10, receivedOn: '2026-11-06', uploadedByUserId: input.uploader.userId, requestId: null, suggested: input.suggested ?? null, ...(input.batch ? { uploadBatchId: input.batch } : {}) },
    h.now(),
  );
  await h.store.notifications.record({ userId: who.userId, profileId, kind: 'receipts_ready', eventKey: id, subjectRef: null, at: new Date(h.now().getTime() - ago * 1000) });
  return id;
}

const BATCH = '00000000-0000-4000-8000-000000002619';
const spent = { headline: 'SPENT', amountMinor: '1200', currency: 'ILS', party: null };

async function versionOf(h: AccountantHarness, who: Person, profileId: string, expenseId: string): Promise<number> {
  return (await read(await h.app.request(`/v1/expenses/${expenseId}`, { headers: who.on(profileId) }))).version as number;
}

describe('a "Receipts read" row names the money (MUT-2619)', () => {
  it('a recorded receipt states the expense as it is now: a corrected amount shows corrected', async () => {
    const { h, owner, profileId } = await setup();
    const expenseId = await expenseOn(h, owner, profileId, 'Coffee');
    await receiptRow(h, profileId, owner, { uploader: owner, expenseId });
    expect((await itemsOf(h, owner))[0]!.money).toEqual(spent);
    const res = await h.app.request(`/v1/expenses/${expenseId}`, { method: 'PATCH', headers: { ...owner.on(profileId), 'content-type': 'application/json', 'if-match': `"${await versionOf(h, owner, profileId, expenseId)}"` }, body: JSON.stringify({ amount: '7.50', vendor: 'Aroma' }) });
    expect(res.status).toBe(200);
    expect((await itemsOf(h, owner))[0]!.money).toEqual({ headline: 'SPENT', amountMinor: '750', currency: 'ILS', party: 'Aroma' });
  });

  it('a deleted entry is never stated', async () => {
    const { h, owner, profileId } = await setup();
    const expenseId = await expenseOn(h, owner, profileId, 'Coffee');
    await receiptRow(h, profileId, owner, { uploader: owner, expenseId });
    const res = await h.app.request(`/v1/expenses/${expenseId}`, { method: 'DELETE', headers: { ...owner.on(profileId), 'if-match': `"${await versionOf(h, owner, profileId, expenseId)}"` } });
    expect(res.status).toBeLessThan(300);
    const [item] = await itemsOf(h, owner);
    expect(item!.money?.headline).not.toBe('SPENT');
    expect(JSON.stringify(item)).not.toContain('1200');
  });

  it('one still to check says so; an unsure reading states no amount', async () => {
    const { h, owner, profileId } = await setup();
    await receiptRow(h, profileId, owner, { uploader: owner, suggested: suggestion(0.95) }, 1);
    await receiptRow(h, profileId, owner, { uploader: owner, suggested: suggestion(0.7) }, 2);
    await receiptRow(h, profileId, owner, { uploader: owner }, 3);
    expect((await itemsOf(h, owner)).map((i) => i.money)).toEqual([
      { headline: 'TO_CHECK', amountMinor: '500', currency: 'ILS', party: 'Aroma' },
      { headline: 'TO_CHECK', amountMinor: null, currency: null, party: 'Aroma' },
      { headline: 'TO_CHECK', amountMinor: null, currency: null, party: null },
    ]);
  });

  it('receipts read together are one row with a count and no amount; opening it reads them all', async () => {
    const { h, owner, profileId } = await setup();
    for (const ago of [1, 2, 3]) await receiptRow(h, profileId, owner, { uploader: owner, suggested: suggestion(0.95), batch: BATCH }, ago);
    const items = await itemsOf(h, owner);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ count: 3, read: false, money: { headline: 'TO_CHECK', amountMinor: null, party: null }, target: { type: 'receipts', profileId } });
    expect(items[0]!.target).not.toHaveProperty('receiptId');
    expect((await markRead(h, owner, items[0]!.id)).status).toBe(204);
    expect((await itemsOf(h, owner))[0]!.read).toBe(true);
    expect(await unread(h, owner)).toBe(false);
  });
});

describe('who may see an amount (MUT-2619)', () => {
  it('a submitter sees their own expense’s amount and never a colleague’s', async () => {
    const { h, owner, profileId } = await setup();
    const submitter = await member(h, profileId, 'SUBMITTER');
    const theirs = await expenseOn(h, owner, profileId, 'Rent');
    await receiptRow(h, profileId, submitter, { uploader: submitter, expenseId: theirs }, 2);
    const own = await h.store.expenses.getById(profileId, theirs);
    expect(own!.createdByUserId).toBe(owner.userId);
    expect((await itemsOf(h, submitter))[0]).not.toHaveProperty('money');
    expect(JSON.stringify(await itemsOf(h, submitter))).not.toContain('1200');
    await receiptRow(h, profileId, submitter, { uploader: submitter, expenseId: await expenseOn(h, submitter, profileId, 'Taxi') }, 1);
    expect((await itemsOf(h, submitter))[0]!.money).toMatchObject({ amountMinor: '1200' });
  });

  it('a submitter’s row about a colleague’s unchecked receipt says to check, with no amount and no name', async () => {
    const { h, owner, profileId } = await setup();
    const submitter = await member(h, profileId, 'SUBMITTER');
    await receiptRow(h, profileId, submitter, { uploader: owner, suggested: suggestion(0.95) });
    expect((await itemsOf(h, submitter))[0]!.money).toEqual({ headline: 'TO_CHECK', amountMinor: null, currency: null, party: null });
  });

  it('someone removed from the business sees no row; a bookkeeper sees the amount', async () => {
    const { h, owner, profileId } = await setup();
    const bookkeeper = await member(h, profileId, 'BOOKKEEPER');
    const expenseId = await expenseOn(h, owner, profileId, 'Rent');
    await receiptRow(h, profileId, bookkeeper, { uploader: bookkeeper, expenseId });
    expect((await itemsOf(h, bookkeeper))[0]!.money).toEqual(spent);
    await h.store.memberships.revoke(bookkeeper.userId, profileId);
    expect(await itemsOf(h, bookkeeper)).toEqual([]);
  });

  it('an accountant sees the amount while their grant is live, and no row once it is revoked', async () => {
    const { h, owner, profileId } = await setup();
    const accountant = await shared(h, owner, profileId);
    const expenseId = await expenseOn(h, owner, profileId, 'Rent');
    await receiptRow(h, profileId, accountant, { uploader: accountant, expenseId });
    expect((await itemsOf(h, accountant))[0]!.money).toEqual(spent);
    const [grant] = await h.store.accountantGrants.listByOrganization(profileId);
    await h.store.accountantGrants.revoke({ organizationId: profileId, grantId: grant!.id, at: h.now(), auditFor: () => [] });
    expect(await itemsOf(h, accountant)).toEqual([]);
  });
});

describe('money received (MUT-2619)', () => {
  async function pay(h: AccountantHarness, profileId: string, by: Person | null, amountMinor = 500n, customerName: string | null = 'Dana Levi') {
    const customerId = customerName ? (await h.store.customers.create({ organizationId: profileId, name: customerName, email: null, phone: null, notes: null }, h.now())).id : null;
    const { payment } = await h.store.payments.create(
      { organizationId: profileId, customerId, projectId: null, currency: 'ILS', amountMinor, receivedOn: '2026-11-06', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: by?.userId ?? null, origin: by ? 'CAPTURE' : 'INTEGRATION', captureSource: null, allocations: [] },
      h.now(),
    );
    return payment;
  }

  it('names who paid, for payments someone else recorded or Malafat did; never your own', async () => {
    const { h, owner, profileId } = await setup();
    const coOwner = await member(h, profileId, 'OWNER');
    await pay(h, profileId, owner);
    const theirs = await pay(h, profileId, coOwner);
    const malafat = await pay(h, profileId, null, 900n, null);
    const items = await itemsOf(h, owner);
    expect(items.map((i) => i.id).sort()).toEqual([`money:${theirs.id}`, `money:${malafat.id}`].sort());
    expect(items.find((i) => i.id === `money:${theirs.id}`)).toMatchObject({ reminderKind: 'money_received', profileName: 'Café Nour', read: false, money: { headline: 'RECEIVED', amountMinor: '500', currency: 'ILS', party: 'Dana Levi' }, target: { type: 'payment', profileId, paymentId: theirs.id } });
    expect(await unread(h, owner)).toBe(true);
    expect((await markRead(h, owner, `money:${theirs.id}`)).status).toBe(204);
    expect((await itemsOf(h, owner)).find((i) => i.id === `money:${theirs.id}`)!.read).toBe(true);
  });

  it('a submitter and an accountant get no money row and cannot mark one', async () => {
    const { h, owner, profileId } = await setup();
    const submitter = await member(h, profileId, 'SUBMITTER');
    const accountant = await shared(h, owner, profileId);
    const payment = await pay(h, profileId, null);
    for (const who of [submitter, accountant]) {
      expect((await itemsOf(h, who)).filter((i) => i.reminderKind === 'money_received')).toEqual([]);
      expect((await markRead(h, who, `money:${payment.id}`)).status).toBe(404);
    }
  });

  it('a reversed payment leaves the bell', async () => {
    const { h, owner, profileId } = await setup();
    const payment = await pay(h, profileId, null);
    expect(await itemsOf(h, owner)).toHaveLength(1);
    await h.store.payments.reverse(profileId, payment.id, 'mistake', h.now());
    expect(await itemsOf(h, owner)).toEqual([]);
  });

  it('an installed phone that cannot word the row gets none, and no dot for it', async () => {
    const { h, owner, profileId } = await setup();
    await pay(h, profileId, null);
    const phone = { 'x-app-platform': 'ios' };
    expect(await itemsOf(h, owner, phone)).toEqual([]);
    expect(await unread(h, owner, phone)).toBe(false);
    expect(await itemsOf(h, owner, { ...phone, 'x-mutaba3a-notices': 'money' })).toHaveLength(1);
  });
});

describe('POST /v1/me/notifications/read-all (MUT-2619)', () => {
  it('reads every source for the caller and leaves everyone else’s unread', async () => {
    const { h, owner, profileId } = await setup();
    const coOwner = await member(h, profileId, 'OWNER');
    const accountant = await shared(h, owner, profileId);
    const { startable } = await read(await h.app.request(`/v1/threads?profileId=${profileId}`, { headers: owner.auth }));
    const thread = await read(await h.app.request('/v1/threads', json({ profileId, grantId: startable[0].grantId }, { ...owner.auth, ...idem() })));
    expect((await h.app.request(`/v1/clients/${profileId}/threads/${thread.id}/messages`, json({ body: 'Receipts please' }, { ...accountant.auth, ...idem() }))).status).toBe(201);
    await h.store.notifications.record({ userId: coOwner.userId, profileId, kind: 'period_ready', eventKey: 'co', subjectRef: '2026-10', at: h.now() });
    await h.store.notifications.record({ userId: owner.userId, profileId, kind: 'period_ready', eventKey: 'mine', subjectRef: '2026-10', at: h.now() });
    await h.store.payments.create({ organizationId: profileId, customerId: null, projectId: null, currency: 'ILS', amountMinor: 500n, receivedOn: '2026-11-06', method: 'BANK', reference: null, receiptNumber: null, notes: null, replacesPaymentId: null, requestId: null, createdByUserId: null, origin: 'INTEGRATION', captureSource: null, allocations: [] }, h.now());

    expect((await readAll(h, owner)).status).toBe(204);
    expect((await readAll(h, owner)).status).toBe(204);
    expect((await itemsOf(h, owner)).map((i) => i.read)).not.toContain(false);
    expect(await unread(h, owner)).toBe(false);
    const others = await itemsOf(h, coOwner);
    expect(others.filter((i) => !i.read).map((i) => i.reminderKind ?? i.kind).sort()).toEqual(['accountant_accepted', 'message', 'money_received', 'period_ready']);
    expect(await unread(h, coOwner)).toBe(true);
  });

  it('needs a session, and is 404 while BUSINESS_HOME is off', async () => {
    const { h } = await setup();
    expect((await h.app.request('/v1/me/notifications/read-all', { method: 'POST' })).status).toBe(401);
    const off = accountantHarness({ businessHome: false });
    expect((await readAll(off, await person(off))).status).toBe(404);
  });
});

describe('the push carries no money (MUT-2619)', () => {
  it('sends the ids it sent before, and nothing of the amount or the supplier', async () => {
    const { h, owner, profileId } = await setup();
    const receiptId = await receiptRow(h, profileId, owner, { uploader: owner, suggested: suggestion(0.95) });
    const sent: unknown[] = [];
    await sendReceiptsReady({ store: h.store, eventPush: { send: async (...args) => (sent.push(args[2]), { status: 'sent' }) } }, { receiptId, organizationId: profileId, uploaderUserId: owner.userId }, h.now());
    expect(sent).toEqual([{ eventKey: receiptId, data: { screen: 'receipts', profileId, receiptId } }]);
  });
});
