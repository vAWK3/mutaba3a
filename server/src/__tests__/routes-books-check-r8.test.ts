import { describe, expect, it } from 'vitest';
import type { SuggestedField } from '../repositories/ports.js';
import { accountantHarness, ADMIN, businessOf, idem, json, person, read, shared, type AccountantHarness, type Loose, type Person } from './helpers/accountants.js';

/**
 * MUT-1364 (epic MUT-1362, ADR-502): R8 through the routes. One person's two profiles hold the same file or the same
 * purchase; each report shows the pair, names the other profile only to someone who owns it, and keeps one copy on the
 * side the person picks, deleting the other in whichever profile it is. "Both are right" holds in both profiles.
 */
const field = <T>(value: T): SuggestedField<T> => ({ value, source: 'ocr', confidence: 0.9 });
const FILE = 'c'.repeat(64);
const SECRET_VENDOR = 'Zzsecret Other Side Ltd';
let minute = 0;
const at = () => new Date(Date.UTC(2026, 10, 6, 8, minute++));

function harness() {
  return accountantHarness({ booksCheck: { fx: null }, receiptsLibrary: true });
}

async function paid(h: AccountantHarness, p: Person) {
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: p.userId, tier: 'BUSINESS', reason: 'MUT-1364 test' }, ADMIN))).status).toBe(201);
}

async function receiptOn(h: AccountantHarness, profileId: string, userId: string, hash: string | null, vendor = 'Shufersal') {
  const suggested = { readerVersion: 't', date: field('2026-11-05'), totalMinor: field('4500'), currency: field('ILS'), vendorName: field(vendor) };
  const created = await h.store.expenseReceipts.create({ organizationId: profileId, expenseId: null, filename: 'r.jpg', mimeType: 'image/jpeg', sizeBytes: 10, receivedOn: '2026-11-06', suggested: suggested as never, uploadedByUserId: userId, requestId: null }, at());
  await h.store.expenseReceipts.complete(profileId, created.id, at());
  if (hash) await h.store.expenseReceipts.setContentHash(created.id, hash);
  return created.id;
}

async function expenseOn(h: AccountantHarness, p: Person, profileId: string, vendor: string, occurredOn = '2026-11-03') {
  const res = await h.app.request('/v1/expenses', json({ amount: '45.00', currency: 'ILS', occurredOn, vendor }, { ...p.on(profileId), ...idem() }));
  expect(res.status).toBe(201);
  return (await read(res)).id as string;
}

/** A check now; the clock moves a minute first, so the newest run is the latest one (runs order by their start). */
async function run(h: AccountantHarness, p: Person, profileId: string) {
  h.setNow(new Date(h.now().getTime() + 60_000));
  expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: p.on(profileId) })).status).toBe(201);
}
const tick = (h: AccountantHarness) => h.setNow(new Date(h.now().getTime() + 60_000));
const latest = async (h: AccountantHarness, p: Person, profileId: string) => read(await h.app.request('/v1/books-check/latest', { headers: p.on(profileId) }));
const pairsOf = async (h: AccountantHarness, p: Person, profileId: string): Promise<Loose[]> => ((await latest(h, p, profileId)).findings as Loose[]).filter((f) => f.rule === 'R8');
const act = (h: AccountantHarness, p: Person, profileId: string, findingId: string, verb: string, body?: unknown) =>
  h.app.request(`/v1/books-check/findings/${findingId}/${verb}`, body === undefined ? { method: 'POST', headers: { ...p.on(profileId), ...idem() } } : json(body, { ...p.on(profileId), ...idem() }));
const liveReceipt = async (h: AccountantHarness, profileId: string, id: string) => (await h.store.booksCheck.versionsOf(profileId, [id], [])).length === 1;
const liveExpense = async (h: AccountantHarness, profileId: string, id: string) => (await h.store.booksCheck.versionsOf(profileId, [], [id])).length === 1;

async function twoProfiles() {
  const h = harness();
  const owner = await person(h);
  await paid(h, owner);
  const studio = await businessOf(h, owner, 'Haddad Studio');
  return { h, owner, studio, personal: owner.personalId };
}

async function filePair() {
  const s = await twoProfiles();
  const mine = await receiptOn(s.h, s.personal, s.owner.userId, FILE);
  const theirs = await receiptOn(s.h, s.studio, s.owner.userId, FILE, SECRET_VENDOR);
  await run(s.h, s.owner, s.personal);
  await run(s.h, s.owner, s.studio);
  return { ...s, mine, theirs };
}

describe('MUT-1364 R8 in the report', () => {
  it('shows the same file in both profiles’ reports, each naming the other, with the sides the owner may keep', async () => {
    const { h, owner, studio, personal, mine, theirs } = await filePair();
    const [here] = await pairsOf(h, owner, personal);
    expect(here).toMatchObject({ confidence: 'EXACT', action: 'KEEP_ONE_OF_PAIR', receiptIds: [mine], actionArgs: { otherProfileId: studio, thisReceiptId: mine, otherReceiptId: theirs } });
    expect(here.otherProfile).toEqual({ id: studio, name: 'Haddad Studio', keepIn: ['here', 'other'], actionable: true });
    const [there] = await pairsOf(h, owner, studio);
    expect(there.actionArgs).toMatchObject({ otherProfileId: personal, thisReceiptId: theirs, otherReceiptId: mine });
    expect(there.otherProfile.id).toBe(personal);
  });

  it('never carries the other record’s vendor, amount or date, and its subjects are this profile’s only', async () => {
    const { h, owner, personal, theirs } = await filePair();
    const body = JSON.stringify(await latest(h, owner, personal));
    expect(body).not.toContain(SECRET_VENDOR);
    expect(Object.keys((await latest(h, owner, personal)).subjects.receipts)).not.toContain(theirs);
  });

  it('counts R8 per rule, and a free plan sees only the count', async () => {
    const h = harness();
    const owner = await person(h);
    const studio = await businessOf(h, owner, 'Haddad Studio');
    await receiptOn(h, owner.personalId, owner.userId, FILE);
    await receiptOn(h, studio, owner.userId, FILE);
    await run(h, owner, owner.personalId);
    const report = await latest(h, owner, owner.personalId);
    expect(report.access).toBe('counts');
    expect(report.findings).toBeUndefined();
    expect(report.run.counts.byRule.R8).toBe(1);
  });

  it('never pairs with another person’s profile or a client’s books behind an accountant grant', async () => {
    const { h, owner, studio, personal } = await twoProfiles();
    const stranger = await person(h);
    await paid(h, stranger);
    const accountant = await shared(h, owner, studio);
    await paid(h, accountant);
    await receiptOn(h, personal, owner.userId, FILE);
    await receiptOn(h, stranger.personalId, stranger.userId, FILE);
    await receiptOn(h, accountant.personalId, accountant.userId, FILE);
    await run(h, owner, personal);
    await run(h, accountant, accountant.personalId);
    expect(await pairsOf(h, owner, personal)).toEqual([]);
    expect(await pairsOf(h, accountant, accountant.personalId)).toEqual([]);
  });

  it('an accountant on the client’s books sees the pair with no name and no side to keep, and cannot apply it', async () => {
    const { h, owner, studio, personal } = await twoProfiles();
    await receiptOn(h, personal, owner.userId, FILE);
    await receiptOn(h, studio, owner.userId, FILE);
    await run(h, owner, studio);
    const accountant = await shared(h, owner, studio);
    const [pair] = await pairsOf(h, accountant, studio);
    expect(pair.otherProfile).toEqual({ id: personal, name: null, keepIn: [], actionable: false });
    expect((await act(h, accountant, studio, pair.id, 'apply', { keepIn: 'other' })).status).toBe(403);
  });
});

describe('MUT-1364 R8 apply: keep one, delete the other wherever it is', () => {
  it('keepIn here deletes the other profile’s copy; Undo restores it there; both profiles audit it', async () => {
    const { h, owner, studio, personal, mine, theirs } = await filePair();
    const [pair] = await pairsOf(h, owner, personal);
    const res = await act(h, owner, personal, pair.id, 'apply', { keepIn: 'here' });
    expect(res.status).toBe(200);
    expect(await liveReceipt(h, studio, theirs)).toBe(false);
    expect(await liveReceipt(h, personal, mine)).toBe(true);
    for (const profileId of [personal, studio]) {
      const items = (await h.store.audit.listByOrganization(profileId, 100)) as Loose[];
      expect(items.some((r) => r.action === 'books_check.applied' && r.metadata?.rule === 'R8' && r.metadata?.keepIn === 'here')).toBe(true);
    }
    // The studio's own report finds the pair gone (its side was deleted): stale on apply.
    const [mirror] = await pairsOf(h, owner, studio);
    expect((await act(h, owner, studio, mirror.id, 'apply', { keepIn: 'here' })).status).toBe(409);

    const undo = await read(await act(h, owner, personal, pair.id, 'undo'));
    expect(undo).toEqual({ undone: true });
    expect(await liveReceipt(h, studio, theirs)).toBe(true);
  });

  it('keepIn other deletes this profile’s copy', async () => {
    const { h, owner, studio, personal, mine, theirs } = await filePair();
    const [pair] = await pairsOf(h, owner, personal);
    expect((await act(h, owner, personal, pair.id, 'apply', { keepIn: 'other' })).status).toBe(200);
    expect(await liveReceipt(h, personal, mine)).toBe(false);
    expect(await liveReceipt(h, studio, theirs)).toBe(true);
  });

  it('an expense pair: keepIn here deletes the other profile’s expense, Undo brings it back', async () => {
    const { h, owner, studio, personal } = await twoProfiles();
    const mine = await expenseOn(h, owner, personal, 'Shufersal Deal');
    const theirs = await expenseOn(h, owner, studio, 'Shufersal Deal', '2026-11-04');
    await run(h, owner, personal);
    const [pair] = await pairsOf(h, owner, personal);
    expect(pair).toMatchObject({ confidence: 'SUGGESTED', expenseIds: [mine], actionArgs: { otherExpenseId: theirs } });
    expect((await act(h, owner, personal, pair.id, 'apply', { keepIn: 'here' })).status).toBe(200);
    expect(await liveExpense(h, studio, theirs)).toBe(false);
    expect(await read(await act(h, owner, personal, pair.id, 'undo'))).toEqual({ undone: true });
    expect(await liveExpense(h, studio, theirs)).toBe(true);
  });

  it('needs a side, and refuses a side on any other finding', async () => {
    const { h, owner, personal } = await filePair();
    const report = await latest(h, owner, personal);
    const pair = (report.findings as Loose[]).find((f) => f.rule === 'R8');
    const res = await act(h, owner, personal, pair.id, 'apply');
    expect(res.status).toBe(422);
    expect((await read(res)).error.details.reason).toBe('KEEP_IN_REQUIRED');
    const other = (report.findings as Loose[]).find((f) => f.rule !== 'R8' && f.action !== 'KEEP_ONE_OF_PAIR');
    if (other) expect((await read(await act(h, owner, personal, other.id, 'apply', { keepIn: 'here' }))).error.details.reason).toBe('NOT_A_PAIR');
  });

  it('refuses when the other side changed or was deleted since the check (nothing written)', async () => {
    const { h, owner, studio, personal, mine, theirs } = await filePair();
    const [pair] = await pairsOf(h, owner, personal);
    await h.store.expenseReceipts.softDelete(studio, theirs, at());
    const res = await act(h, owner, personal, pair.id, 'apply', { keepIn: 'other' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('BOOKS_CHECK_STALE');
    expect(await liveReceipt(h, personal, mine)).toBe(true);
  });

  it('honours a closed month on the other side: 409 PERIOD_CLOSED, nothing deleted', async () => {
    const { h, owner, studio, personal } = await twoProfiles();
    await expenseOn(h, owner, personal, 'Shufersal Deal', '2026-11-01');
    const theirs = await expenseOn(h, owner, studio, 'Shufersal Deal', '2026-10-31');
    await run(h, owner, personal);
    const [pair] = await pairsOf(h, owner, personal);
    expect((await h.store.organizations.closeMonth(studio, '2026-10', null, at(), { actorId: null, requestId: null })).kind).toBe('closed');
    const res = await act(h, owner, personal, pair.id, 'apply', { keepIn: 'here' });
    expect(res.status).toBe(409);
    expect((await read(res)).error.code).toBe('PERIOD_CLOSED');
    expect(await liveExpense(h, studio, theirs)).toBe(true);
  });

  it('a co-owner of one profile only: no name, may keep the other side (deleting in the profile they own), never delete in the one they don’t', async () => {
    const { h, owner, studio, personal } = await twoProfiles();
    const partner = await person(h);
    await h.store.memberships.grantOwner(partner.userId, studio, h.now(), 3, { organizationId: studio, actorType: 'ADMIN', actorId: null, action: 'membership.owner_granted', entityType: 'membership', entityId: partner.userId, requestId: 'test' });
    const mine = await receiptOn(h, personal, owner.userId, FILE);
    const theirs = await receiptOn(h, studio, owner.userId, FILE);
    await run(h, partner, studio);
    const [pair] = await pairsOf(h, partner, studio);
    expect(pair.otherProfile).toEqual({ id: personal, name: null, keepIn: ['other'], actionable: true });
    const refused = await act(h, partner, studio, pair.id, 'apply', { keepIn: 'here' });
    expect(refused.status).toBe(403);
    expect((await read(refused)).error.details.reason).toBe('NOT_OWNER');
    expect(await liveReceipt(h, personal, mine)).toBe(true);
    expect((await act(h, partner, studio, pair.id, 'apply', { keepIn: 'other' })).status).toBe(200);
    expect(await liveReceipt(h, studio, theirs)).toBe(false);
  });

  it('never in Fix all: an R8 pair is left for the person', async () => {
    const { h, owner, personal, mine } = await filePair();
    const report = await latest(h, owner, personal);
    const res = await h.app.request(`/v1/books-check/runs/${report.run.id}/fix-all`, { method: 'POST', headers: { ...owner.on(personal), ...idem() } });
    expect(res.status).toBe(200);
    expect(((await read(res)).applied as Loose[]).some((a) => a.finding.rule === 'R8')).toBe(false);
    expect(await liveReceipt(h, personal, mine)).toBe(true);
  });
});

describe('MUT-1364 R8 “Both are right”', () => {
  it('is dismissed in both profiles, stays dismissed in the other’s next check, and Restore takes back both', async () => {
    const { h, owner, studio, personal } = await filePair();
    const [pair] = await pairsOf(h, owner, personal);
    expect((await act(h, owner, personal, pair.id, 'dismiss')).status).toBe(200);
    expect(await pairsOf(h, owner, studio)).toEqual([]);
    await run(h, owner, studio);
    expect(await pairsOf(h, owner, studio)).toEqual([]);
    expect(((await latest(h, owner, studio)).dismissed as Loose[]).filter((f) => f.rule === 'R8')).toHaveLength(1);

    tick(h);
    expect((await act(h, owner, personal, pair.id, 'restore')).status).toBe(200);
    expect(await pairsOf(h, owner, personal)).toHaveLength(1);
    expect(await pairsOf(h, owner, studio)).toHaveLength(1);
  });

  it('a change on either side re-opens it', async () => {
    const { h, owner, studio, personal, theirs } = await filePair();
    const [pair] = await pairsOf(h, owner, personal);
    await act(h, owner, personal, pair.id, 'dismiss');
    const current = (await h.store.expenseReceipts.getById(studio, theirs))!;
    await h.store.expenseReceipts.setSuggested(studio, theirs, current.version, { readerVersion: 't2', vendorName: field('Shufersal') });
    await run(h, owner, personal);
    expect(await pairsOf(h, owner, personal)).toHaveLength(1);
  });
});
