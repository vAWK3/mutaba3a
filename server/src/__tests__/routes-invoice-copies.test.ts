import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { AppDependencies } from '../app.js';
import { COPIES_LOCAL_PATTERN, copiesLocalPartOf } from '../income-invoices/copies-address.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { InvoiceCopyEmailOutcome } from '../repositories/ports.js';
import type { MemoryLedgerStore } from '../repositories/memory.js';
import { REPLACES_PER_DAY } from '../routes/invoice-copies.js';
import { businessOf, DAY, idem, issuingHarness, json, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-1297 (ADR-458): the copies address's settings. The intake (mail to the address) is routes-invoice-copies-inbound.
 */

function harness(options: { copies?: boolean; inbox?: boolean; forAll?: boolean } = {}) {
  const deps: Partial<AppDependencies> = {
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    receiptReadVerifier: { verify: async () => true },
    ...(options.inbox === false ? {} : { invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: options.forAll ?? true } }),
    invoiceCopies: options.copies ?? true,
  };
  return issuingHarness(deps);
}

async function owned(h: AccountantHarness) {
  const owner = await person(h);
  const profileId = await businessOf(h, owner, 'Barmajiyat');
  return { owner, profileId, on: owner.on(profileId) };
}

const get = (h: AccountantHarness, on: Record<string, string>, path = '/v1/invoice-copies') => h.app.request(path, { headers: on });
const setEnabled = (h: AccountantHarness, on: Record<string, string>, enabled: boolean) => h.app.request('/v1/invoice-copies/enabled', json({ enabled }, on, 'PUT'));
const replace = (h: AccountantHarness, on: Record<string, string>, key = idem()) => h.app.request('/v1/invoice-copies/replace', json({}, { ...on, ...key }));
const features = async (h: AccountantHarness, who: Person): Promise<string[]> => (await read(await h.app.request('/v1/me', { headers: who.auth }))).user.features;
const copiesAudit = async (h: AccountantHarness, profileId: string) => (await h.store.audit.list(profileId, {}, { limit: 100, cursor: null })).items.filter((e) => e.action.startsWith('invoice_copies.'));

describe('the switches (ADR-458 decision 8)', () => {
  it('INVOICE_COPIES off: the routes are not there and /v1/me does not name invoice_copies', async () => {
    const h = harness({ copies: false });
    const { owner, on } = await owned(h);
    expect((await get(h, on)).status).toBe(404);
    expect((await get(h, on, '/v1/invoice-copies/emails')).status).toBe(404);
    expect(await features(h, owner)).toContain('invoice_inbox');
    expect(await features(h, owner)).not.toContain('invoice_copies');
  });

  it('INVOICE_INBOX off: the copies routes go with it', async () => {
    const h = harness({ inbox: false });
    const { owner, on } = await owned(h);
    expect((await get(h, on)).status).toBe(404);
    expect(await features(h, owner)).not.toContain('invoice_copies');
  });

  it('without INVOICE_INBOX_FOR_ALL the inbox grant opens them, and /v1/me names invoice_copies only with invoice_inbox', async () => {
    const h = harness({ forAll: false });
    const { owner, on } = await owned(h);
    expect((await get(h, on)).status).toBe(404);
    expect(await features(h, owner)).not.toContain('invoice_copies');
    await h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox', grantedBy: 'test', at: h.now(), audit: [] });
    expect((await get(h, on)).status).toBe(200);
    const named = await features(h, owner);
    expect(named).toContain('invoice_inbox');
    expect(named).toContain('invoice_copies');
  });
});

describe('the operator’s invoice_inbox_off deny (MUT-1339)', () => {
  it('with INVOICE_INBOX_FOR_ALL, a denied person gets 404 on the copies routes and no invoice_copies in /v1/me; removing the deny restores them', async () => {
    const h = harness({ forAll: true });
    const { owner, on } = await owned(h);
    expect((await get(h, on)).status).toBe(200);
    await h.store.features.grant({ userId: owner.userId, feature: 'invoice_inbox_off', grantedBy: 'test', at: h.now(), audit: [] });
    expect((await get(h, on)).status).toBe(404);
    expect(await features(h, owner)).not.toContain('invoice_copies');
    await h.store.features.revoke({ userId: owner.userId, feature: 'invoice_inbox_off', at: h.now(), audit: [] });
    expect((await get(h, on)).status).toBe(200);
    expect(await features(h, owner)).toContain('invoice_copies');
  });
});

describe('the address (ADR-458 decisions 1, 13, 14)', () => {
  it('the first read by a writer makes it, on, audited once; a second read and a co-owner see the same one', async () => {
    const h = harness();
    const { profileId, on } = await owned(h);
    const first = await read(await get(h, on));
    expect(first).toMatchObject({ enabled: true, lastReceivedAt: null });
    const local = copiesLocalPartOf(first.address);
    expect(local).toMatch(COPIES_LOCAL_PATTERN);
    expect(await read(await get(h, on))).toEqual(first);

    const coOwner = await person(h);
    await h.store.memberships.grant(coOwner.userId, profileId, h.now());
    expect(await read(await get(h, coOwner.on(profileId)))).toEqual(first);

    const audit = await copiesAudit(h, profileId);
    expect(audit.map((e) => e.action)).toEqual(['invoice_copies.created']);
    expect(audit[0]).toMatchObject({ entityType: 'invoice_copy_address', actorType: 'USER' });
    expect(JSON.stringify(audit)).not.toContain(local!);
  });

  it('a Personal profile is refused 403 PROFILE_KIND_NOT_ALLOWED', async () => {
    const h = harness();
    const owner = await person(h);
    const res = await get(h, owner.on(owner.personalId));
    expect(res.status).toBe(403);
    expect((await read(res)).error).toMatchObject({ code: 'PROFILE_KIND_NOT_ALLOWED' });
  });

  it('a member who does not own the profile and an accountant are refused', async () => {
    const h = harness();
    const { owner, profileId } = await owned(h);
    const member = await person(h);
    await h.store.memberships.grant(member.userId, profileId, h.now());
    await reroleMember(h.store as MemoryLedgerStore, member.userId, profileId, 'BOOKKEEPER');
    expect((await get(h, member.on(profileId))).status).toBe(403);
    const accountant = await shared(h, owner, profileId);
    for (const res of [await get(h, accountant.on(profileId)), await setEnabled(h, accountant.on(profileId), false), await replace(h, accountant.on(profileId))]) {
      expect(res.status).toBe(403);
    }
    expect(await features(h, accountant)).not.toContain('invoice_copies');
    expect(await h.store.invoiceCopies.liveAddress(profileId)).toBeNull();
  });

  it('turning it off and on: only a change is audited; before any address there is 409 NO_ADDRESS', async () => {
    const h = harness();
    const { profileId, on } = await owned(h);
    const none = await setEnabled(h, on, false);
    expect(none.status).toBe(409);
    expect((await read(none)).error).toMatchObject({ code: 'NO_ADDRESS' });

    const { address } = await read(await get(h, on));
    const off = await setEnabled(h, on, false);
    expect(off.status).toBe(200);
    expect(await read(off)).toMatchObject({ address, enabled: false });
    expect((await setEnabled(h, on, false)).status).toBe(200);
    expect(await read(await setEnabled(h, on, true))).toMatchObject({ address, enabled: true });
    expect((await h.app.request('/v1/invoice-copies/enabled', json({ enabled: 'yes' }, on, 'PUT'))).status).toBe(422);
    expect((await copiesAudit(h, profileId)).map((e) => e.action).sort()).toEqual(['invoice_copies.created', 'invoice_copies.turned_off', 'invoice_copies.turned_on']);
  });

  it(`replace makes a new address, on; a retry with the same key answers the same one; the ${REPLACES_PER_DAY + 1}th in a day is 429`, async () => {
    const h = harness();
    const { profileId, on } = await owned(h);
    expect((await replace(h, on)).status).toBe(409);
    const { address: before } = await read(await get(h, on));
    await setEnabled(h, on, false);

    const key = idem();
    const res = await replace(h, on, key);
    expect(res.status).toBe(200);
    const after = await read(res);
    expect(after).toMatchObject({ enabled: true });
    expect(after.address).not.toBe(before);
    expect(await read(await replace(h, on, key))).toEqual(after);
    expect(await h.store.invoiceCopies.addressByLocalPart(copiesLocalPartOf(before)!)).toMatchObject({ status: 'REPLACED' });

    for (let i = 1; i < REPLACES_PER_DAY; i++) expect((await replace(h, on)).status).toBe(200);
    const limited = await replace(h, on);
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('3600');
    expect((await read(limited)).error).toMatchObject({ code: 'RATE_LIMITED' });

    h.setNow(new Date(h.now().getTime() + DAY + 1));
    expect((await replace(h, on)).status).toBe(200);

    const replaced = (await copiesAudit(h, profileId)).filter((e) => e.action === 'invoice_copies.replaced');
    expect(replaced).toHaveLength(REPLACES_PER_DAY + 1);
    expect(Object.keys(replaced[0]!.metadata ?? {}).sort()).toEqual(['fromId', 'toId']);
  });
});

describe('recent emails (ADR-458 decision 12)', () => {
  async function email(h: AccountantHarness, profileId: string, outcome: InvoiceCopyEmailOutcome, minutesAgo: number, extra: { heldUntil?: Date } = {}) {
    const address = (await h.store.invoiceCopies.liveAddress(profileId))!;
    const { email: row } = await h.store.invoiceCopies.startEmail(
      { id: randomUUID(), organizationId: profileId, addressId: address.id, messageIdHash: randomUUID(), dedupe: true, subjectKey: 'user:x', outcome, subject: `Invoice ${minutesAgo}`, ignoredCount: 1, rawStorageKey: null, receivedAt: new Date(h.now().getTime() - minutesAgo * 60_000) },
      h.now(),
    );
    if (extra.heldUntil) await h.store.invoiceCopies.settle(row.id, { outcome, from: [outcome], heldUntil: extra.heldUntil }, h.now());
    return row;
  }

  it('newest first, each with what it became; a refused email carries no subject; a held one says until when', async () => {
    const h = harness();
    const { profileId, on } = await owned(h);
    await get(h, on);
    const held = new Date(h.now().getTime() + 31 * DAY);
    await email(h, profileId, 'NOT_ACCEPTED', 50);
    await email(h, profileId, 'OVER_CAP', 40, { heldUntil: held });
    await email(h, profileId, 'NO_ATTACHMENT', 30);
    await email(h, profileId, 'DUPLICATE', 20);
    await email(h, profileId, 'EXPIRED', 15);
    await email(h, profileId, 'RECEIVED', 10);
    const old = await email(h, profileId, 'FILED', 31 * 24 * 60);

    const { emails } = await read(await get(h, on, '/v1/invoice-copies/emails'));
    expect(emails.map((e: { outcome: string }) => e.outcome)).toEqual(['reading', 'not_added', 'duplicate', 'no_attachment', 'held', 'not_accepted']);
    expect(emails.find((e: { outcome: string }) => e.outcome === 'not_accepted')).toMatchObject({ subject: null, items: [] });
    expect(emails.find((e: { outcome: string }) => e.outcome === 'held')).toMatchObject({ heldUntil: held.toISOString(), notAdded: 1 });
    expect(emails.find((e: { outcome: string }) => e.outcome === 'reading')).toMatchObject({ subject: 'Invoice 10', heldUntil: null });
    expect(emails.map((e: { id: string }) => e.id)).not.toContain(old.id);

    const { lastReceivedAt } = await read(await get(h, on));
    expect(lastReceivedAt).toBe(new Date(h.now().getTime() - 10 * 60_000).toISOString());
  });
});
