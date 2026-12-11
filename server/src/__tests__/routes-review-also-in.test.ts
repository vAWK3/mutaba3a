import { describe, expect, it, vi } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import type { SuggestedField } from '../repositories/ports.js';
import { siblingProfiles, ownedSiblings } from '../books-check/siblings.js';
import { businessOf, issuingHarness, person, read, shared, type AccountantHarness, type Person } from './helpers/accountants.js';

/** MUT-1363 (epic MUT-1362): To review's "Also in" chip, `ReviewItem.alsoIn`, matched by the file's content hash across the person's own profiles. */

const field = <T>(value: T): SuggestedField<T> => ({ value, source: 'ocr', confidence: 0.9 });
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);

function harness() {
  return issuingHarness({
    attachments: new MemoryAttachmentStorage(),
    attachmentUrlTtlSeconds: 600,
    receiptUploadLimiter: new SlidingWindowRateLimiter(1_000),
    receiptsLibrary: true,
    receiptReading: { ocr: { read: async () => ({ engine: 'test', lines: [], pages: 1 }) }, dispatcher: { enqueue: async () => undefined } },
    invoiceInbox: { dispatcher: new InlineDispatcher(), forAll: true },
    reviewInbox: true,
  });
}

let minute = 0;
const at = () => new Date(Date.UTC(2026, 10, 6, 9, minute++));

/** A To-review receipt on a profile; READY unless `ready: false`, hashed unless `hash` is null. */
async function receiptOn(h: AccountantHarness, profileId: string, userId: string, hash: string | null, options: { ready?: boolean; vendor?: string; total?: string } = {}) {
  const suggested = { readerVersion: 't', date: field('2026-11-05'), totalMinor: field(options.total ?? '4500'), currency: field('ILS'), vendorName: field(options.vendor ?? 'Shufersal') };
  const created = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-06', suggested: suggested as never, uploadedByUserId: userId, requestId: null }, at());
  if (options.ready !== false) await h.store.expenseReceipts.complete(profileId, created.id, at());
  if (hash) await h.store.expenseReceipts.setContentHash(created.id, hash);
  return created.id;
}

const review = async (h: AccountantHarness, p: Person, profileId: string) => (await read(await h.app.request('/v1/review', { headers: p.on(profileId) }))).items as Array<{ id: string; alsoIn: { profileId: string; profileName: string } | null }>;
const alsoInOf = async (h: AccountantHarness, p: Person, profileId: string, receiptId: string) => (await review(h, p, profileId)).find((i) => i.id === `receipt:${receiptId}`)!.alsoIn;

async function setup() {
  const h = harness();
  const owner = await person(h);
  const studio = await businessOf(h, owner, 'Haddad Studio');
  return { h, owner, studio, personal: owner.personalId };
}

describe('To review: alsoIn', () => {
  it('names the other profile of the same person that holds the same file, with its id', async () => {
    const { h, owner, studio, personal } = await setup();
    await receiptOn(h, studio, owner.userId, HASH);
    const mine = await receiptOn(h, personal, owner.userId, HASH);
    expect(await alsoInOf(h, owner, personal, mine)).toEqual({ profileId: studio, profileName: 'Haddad Studio' });
  });

  it('is null when no other profile holds the file, and for a different file', async () => {
    const { h, owner, studio, personal } = await setup();
    await receiptOn(h, studio, owner.userId, OTHER_HASH);
    const mine = await receiptOn(h, personal, owner.userId, HASH);
    expect(await alsoInOf(h, owner, personal, mine)).toBeNull();
  });

  it('is null while the row\'s own hash is not stored yet', async () => {
    const { h, owner, studio, personal } = await setup();
    await receiptOn(h, studio, owner.userId, HASH);
    const mine = await receiptOn(h, personal, owner.userId, null);
    expect(await alsoInOf(h, owner, personal, mine)).toBeNull();
  });

  it('names the oldest holder when several profiles hold it', async () => {
    const { h, owner, studio, personal } = await setup();
    const second = await businessOf(h, owner, 'Second Shop');
    await receiptOn(h, studio, owner.userId, HASH);
    await receiptOn(h, second, owner.userId, HASH);
    const mine = await receiptOn(h, personal, owner.userId, HASH);
    expect((await alsoInOf(h, owner, personal, mine))?.profileName).toBe('Haddad Studio');
  });

  it('never matches the profile itself', async () => {
    const { h, owner, personal } = await setup();
    await receiptOn(h, personal, owner.userId, HASH);
    const second = await receiptOn(h, personal, owner.userId, HASH);
    expect(await alsoInOf(h, owner, personal, second)).toBeNull();
  });

  it('never matches a deleted receipt, or one still PENDING', async () => {
    const { h, owner, studio, personal } = await setup();
    const second = await businessOf(h, owner, 'Second Shop');
    const gone = await receiptOn(h, studio, owner.userId, HASH);
    await h.store.expenseReceipts.softDelete(studio, gone, at());
    await receiptOn(h, second, owner.userId, HASH, { ready: false });
    const mine = await receiptOn(h, personal, owner.userId, HASH);
    expect(await alsoInOf(h, owner, personal, mine)).toBeNull();
  });

  it('never matches another owner\'s profile, nor a client\'s books behind an accountant grant', async () => {
    const { h, owner, studio, personal } = await setup();
    const stranger = await person(h);
    const accountant = await shared(h, owner, studio);
    await receiptOn(h, stranger.personalId, stranger.userId, HASH);
    // The accountant holds the file in their own profile; the client's books they can reach hold it too.
    await receiptOn(h, studio, owner.userId, HASH);
    const mine = await receiptOn(h, personal, owner.userId, HASH);
    const theirs = await receiptOn(h, accountant.personalId, accountant.userId, HASH);
    // The owner sees only their own studio, not the stranger's profile; the accountant's personal profile has no sibling.
    expect((await alsoInOf(h, owner, personal, mine))?.profileName).toBe('Haddad Studio');
    expect(await alsoInOf(h, accountant, accountant.personalId, theirs)).toBeNull();
    expect(await siblingProfiles(h.store, { id: accountant.personalId, ownerUserId: accountant.userId, personalOwnerUserId: accountant.userId })).toEqual([]);
  });

  it('a co-owner of one profile never learns the creator\'s other profiles', async () => {
    const { h, owner, studio } = await setup();
    const second = await businessOf(h, owner, 'Second Shop');
    const partner = await person(h);
    await h.store.memberships.grantOwner(partner.userId, studio, h.now(), 3, { organizationId: studio, actorType: 'ADMIN', actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: partner.userId, requestId: 'test' });
    await receiptOn(h, second, owner.userId, HASH);
    const row = await receiptOn(h, studio, partner.userId, HASH);
    expect(await alsoInOf(h, partner, studio, row)).toBeNull();
    // The creator sees it.
    expect((await alsoInOf(h, owner, studio, row))?.profileName).toBe('Second Shop');
    const studioOrg = (await h.store.organizations.getById(studio))!;
    expect((await siblingProfiles(h.store, studioOrg)).map((o) => o.id).sort()).toEqual([owner.personalId, second].sort());
    expect(await ownedSiblings(h.store, studioOrg, partner.userId)).toEqual([]);
  });

  it('carries the other profile\'s name and id only: no amount, vendor or date', async () => {
    const { h, owner, studio, personal } = await setup();
    await receiptOn(h, studio, owner.userId, HASH, { vendor: 'Secret Vendor Ltd', total: '987654' });
    await receiptOn(h, personal, owner.userId, HASH, { vendor: 'Mine', total: '100' });
    const res = await h.app.request('/v1/review', { headers: owner.on(personal) });
    const body = await res.text();
    expect(body).not.toContain('Secret Vendor Ltd');
    expect(body).not.toContain('987654');
    const item = (JSON.parse(body).items as Array<{ alsoIn: Record<string, unknown> | null }>)[0]!;
    expect(Object.keys(item.alsoIn ?? {}).sort()).toEqual(['profileId', 'profileName']);
  });

  it('reads the siblings once per page, never per row', async () => {
    const { h, owner, studio, personal } = await setup();
    for (let i = 0; i < 3; i++) {
      const hash = String(i).repeat(64);
      await receiptOn(h, studio, owner.userId, hash);
      await receiptOn(h, personal, owner.userId, hash);
    }
    const spy = vi.spyOn(h.store.expenseReceipts, 'profilesHoldingHashes');
    const items = await review(h, owner, personal);
    expect(items.filter((i) => i.alsoIn)).toHaveLength(3);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('leaves every other row null: an invoice copy, a statement, an unsorted entry', async () => {
    const { h, owner, personal } = await setup();
    await h.store.inboxEntries.create({ userId: owner.userId, kind: 'EXPENSE', amountMinor: 1200n, currency: 'ILS', occurredOn: '2026-11-04', note: null, captureSource: null }, at());
    for (const item of await review(h, owner, personal)) expect(item.alsoIn).toBeNull();
  });
});
