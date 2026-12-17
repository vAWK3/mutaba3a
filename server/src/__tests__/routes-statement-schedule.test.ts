import { describe, expect, it, vi } from 'vitest';
import { MemoryAttachmentStorage } from '../attachments/storage.js';
import type { OcrClient, OcrResult } from '../receipts/ocr-client.js';
import { InlineDispatcher } from '../receipts/reading/dispatcher.js';
import type { BankStatementReadRecord } from '../repositories/ports.js';
import { accountantHarness, businessOf, idem, json, person, read, type AccountantHarness, type Person } from './helpers/accountants.js';
import { reroleMember } from './helpers/roles.js';

/**
 * MUT-2088 (ADR-641, epic MUT-2085): GET /v1/bank-statements/schedule, PATCH statementDay and `statements` on the
 * business Home. The clock is set per test (Asia/Jerusalem profiles); reads are seeded straight into the memory store
 * so each test names the day, period and state it needs.
 */
class NoOcr implements OcrClient {
  async read(): Promise<OcrResult> {
    throw new Error('not used');
  }
}

function harness(over: Parameters<typeof accountantHarness>[0] = {}) {
  const dispatcher = new InlineDispatcher();
  const h = accountantHarness({
    businessHome: true,
    invoicingForAll: true,
    attachments: new MemoryAttachmentStorage(),
    receiptReading: { ocr: new NoOcr(), dispatcher: { enqueue: async () => undefined } },
    bankStatements: { dispatcher },
    ...over,
  });
  h.setNow(new Date('2026-12-17T09:00:00Z'));
  return h;
}

async function setup(over: Parameters<typeof accountantHarness>[0] = {}) {
  const h = harness(over);
  const owner = await person(h, { displayName: 'Samer Haddad' });
  const profileId = await businessOf(h, owner);
  return { h, owner, profileId, on: owner.on(profileId) };
}

const schedule = (h: AccountantHarness, headers: Record<string, string>) => h.app.request('/v1/bank-statements/schedule', { headers });
const home = (h: AccountantHarness, profileId: string, who: Person) => h.app.request(`/v1/profiles/${profileId}/home`, { headers: who.auth });

async function account(h: AccountantHarness, headers: Record<string, string>, body: Record<string, unknown>) {
  const res = await h.app.request('/v1/payment-accounts', json(body, { ...headers, ...idem() }));
  expect(res.status, await res.clone().text()).toBe(201);
  return (await read(res)) as { id: string; version: number };
}

let seq = 0;
type Seed = { status?: BankStatementReadRecord['status']; uploaded: string; periodTo?: string | null; accountId: string | null };
/** A statement read stored as it would be after the job (and Confirm), uploaded at local noon on `uploaded`. */
async function seedRead(h: AccountantHarness, organizationId: string, s: Seed): Promise<string> {
  seq += 1;
  const id = crypto.randomUUID();
  const created = await h.store.bankStatementReads.create({ id, organizationId, uploadedByUserId: null as unknown as string, storageKey: `k/${id}`, fileSha256: `${seq}`.padStart(64, '0'), mimeType: 'application/pdf', sizeBytes: 10, expiresAt: new Date('2027-03-01T00:00:00Z'), at: new Date(`${s.uploaded}T10:00:00Z`) });
  if (created.kind !== 'created') throw new Error('not created');
  const reading = { kind: 'bank', accountTail: null, statementDate: null, currency: 'ILS', transactions: [], unreadable: [], undecided: [], checks: [] } as never;
  await h.store.bankStatementReads.finish(id, created.record.version, { status: 'DONE', result: reading, pagesDone: 1, pagesTotal: 1 }, new Date(`${s.uploaded}T10:01:00Z`));
  if (s.accountId) await h.store.bankStatementReads.setPaymentAccount(organizationId, id, s.accountId, new Date(`${s.uploaded}T10:02:00Z`));
  const stored = (h.store as unknown as { statementReadMap: Map<string, BankStatementReadRecord> }).statementReadMap.get(id)!;
  Object.assign(stored, { status: s.status ?? 'CONFIRMED', periodTo: s.periodTo ?? null });
  return id;
}

describe('PATCH /v1/payment-accounts/{id}: statementDay', () => {
  it('chooses a day, shows it on GET, and null goes back to learning; 0, 29 and 1.5 are 422 naming the field', async () => {
    const { h, on } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417' });
    const patch = (version: number, body: Record<string, unknown>) => h.app.request(`/v1/payment-accounts/${card.id}`, json(body, { ...on, 'if-match': String(version) }, 'PATCH'));
    const set = await patch(1, { statementDay: 9 });
    expect(set.status).toBe(200);
    expect(await read(set)).toMatchObject({ statementDay: 9, version: 2 });
    for (const bad of [0, 29, 1.5, '5']) {
      const res = await patch(2, { statementDay: bad });
      expect(res.status, String(bad)).toBe(422);
      expect(JSON.stringify(await read(res))).toContain('statementDay');
    }
    const list = await read(await h.app.request('/v1/payment-accounts', { headers: on }));
    expect(list.items[0]).toMatchObject({ statementDay: 9 });
    const cleared = await patch(2, { statementDay: null });
    expect(await read(cleared)).toMatchObject({ statementDay: null, version: 3 });
  });

  it('is not accepted on create', async () => {
    const { h, on } = await setup();
    const res = await h.app.request('/v1/payment-accounts', json({ kind: 'CARD', tail: '4417', statementDay: 5 }, { ...on, ...idem() }));
    expect(res.status).toBe(422);
  });
});

describe('GET /v1/bank-statements/schedule', () => {
  it('an account that never had a statement is day 1, DEFAULT, DUE: never late', async () => {
    const { h, on } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417', label: 'Isracard', issuer: 'Isracard' });
    const body = await read(await schedule(h, on));
    expect(body.accounts).toEqual([{ paymentAccountId: card.id, kind: 'CARD', label: 'Isracard', issuer: 'Isracard', tail: '4417', expectedDay: 1, source: 'DEFAULT', state: 'DUE', dueOn: '2027-01-01', lastAddedOn: null, readId: null }]);
  });

  it('0 or 1 confirmed statements stay day 1; two from different months learn the day; a chosen day wins', async () => {
    const { h, on, profileId } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417' });
    await seedRead(h, profileId, { uploaded: '2026-10-12', accountId: card.id });
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ expectedDay: 1, source: 'DEFAULT' });
    await seedRead(h, profileId, { uploaded: '2026-10-14', accountId: card.id });
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ expectedDay: 1, source: 'DEFAULT' });
    await seedRead(h, profileId, { uploaded: '2026-11-14', accountId: card.id });
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ expectedDay: 14, source: 'LEARNED' });
    const chosen = await h.app.request(`/v1/payment-accounts/${card.id}`, json({ statementDay: 3 }, { ...on, 'if-match': '1' }, 'PATCH'));
    expect(chosen.status).toBe(200);
    await seedRead(h, profileId, { uploaded: '2026-12-02', accountId: card.id });
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ expectedDay: 3, source: 'CHOSEN' });
  });

  it('day 5 after the expected day is DUE, day 6 is LATE; a statement waiting for Confirm is TO_CONFIRM', async () => {
    const { h, on, profileId } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417' });
    expect((await h.app.request(`/v1/payment-accounts/${card.id}`, json({ statementDay: 12 }, { ...on, 'if-match': '1' }, 'PATCH'))).status).toBe(200);
    await seedRead(h, profileId, { uploaded: '2026-10-13', accountId: card.id });
    h.setNow(new Date('2026-12-17T09:00:00Z'));
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ state: 'DUE', dueOn: '2026-12-12' });
    h.setNow(new Date('2026-12-18T09:00:00Z'));
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ state: 'LATE', dueOn: '2026-12-12' });
    const waiting = await seedRead(h, profileId, { status: 'DONE', uploaded: '2026-12-18', periodTo: '2026-12-11', accountId: card.id });
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ state: 'TO_CONFIRM', readId: waiting });
  });

  it('Undo (back to REVIEW) and Delete change the answer on the next read', async () => {
    const { h, on, profileId } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417' });
    await seedRead(h, profileId, { uploaded: '2026-10-14', periodTo: '2026-10-13', accountId: card.id });
    const id = await seedRead(h, profileId, { uploaded: '2026-12-03', periodTo: '2026-11-30', accountId: card.id });
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ state: 'ADDED', lastAddedOn: '2026-12-03', expectedDay: 14, source: 'LEARNED' });
    const stored = (h.store as unknown as { statementReadMap: Map<string, BankStatementReadRecord> }).statementReadMap.get(id)!;
    stored.status = 'REVIEW';
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ state: 'TO_CONFIRM', readId: id });
    expect((await h.app.request(`/v1/bank-statements/reads/${id}`, { method: 'DELETE', headers: on })).status).toBe(204);
    expect((await read(await schedule(h, on))).accounts[0]).toMatchObject({ state: 'LATE', readId: null, lastAddedOn: '2026-10-14', source: 'DEFAULT' });
  });

  it('archived accounts are absent; reads with no account teach nothing; another profile never counts', async () => {
    const { h, owner, on, profileId } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417' });
    const old = await account(h, on, { kind: 'BANK', tail: '0042', bankCode: '12' });
    await seedRead(h, profileId, { uploaded: '2026-10-14', accountId: null });
    await seedRead(h, profileId, { uploaded: '2026-11-14', accountId: null });
    const otherProfile = await businessOf(h, owner, 'Second');
    const otherOn = owner.on(otherProfile);
    const theirs = await account(h, otherOn, { kind: 'CARD', tail: '4417' });
    await seedRead(h, otherProfile, { uploaded: '2026-10-14', accountId: theirs.id });
    await seedRead(h, otherProfile, { uploaded: '2026-11-14', accountId: theirs.id });
    expect((await h.app.request(`/v1/payment-accounts/${old.id}`, json({ archived: true }, { ...on, 'if-match': '1' }, 'PATCH'))).status).toBe(200);
    const mine = (await read(await schedule(h, on))).accounts;
    expect(mine.map((a: { paymentAccountId: string }) => a.paymentAccountId)).toEqual([card.id]);
    expect(mine[0]).toMatchObject({ source: 'DEFAULT', lastAddedOn: null });
    expect((await read(await schedule(h, otherOn))).accounts[0]).toMatchObject({ source: 'LEARNED', expectedDay: 14 });
  });

  it('orders LATE, TO_CONFIRM, DUE, ADDED', async () => {
    const { h, on, profileId } = await setup();
    const added = await account(h, on, { kind: 'CARD', tail: '1111' });
    const due = await account(h, on, { kind: 'CARD', tail: '2222' });
    const waiting = await account(h, on, { kind: 'CARD', tail: '3333' });
    const late = await account(h, on, { kind: 'CARD', tail: '4444' });
    for (const [a, day] of [[late, 5], [due, 17]] as const) expect((await h.app.request(`/v1/payment-accounts/${a.id}`, json({ statementDay: day }, { ...on, 'if-match': '1' }, 'PATCH'))).status).toBe(200);
    await seedRead(h, profileId, { uploaded: '2026-12-03', periodTo: '2026-11-30', accountId: added.id });
    await seedRead(h, profileId, { uploaded: '2026-11-04', periodTo: '2026-11-03', accountId: late.id });
    await seedRead(h, profileId, { uploaded: '2026-11-17', periodTo: '2026-11-16', accountId: due.id });
    await seedRead(h, profileId, { status: 'REVIEW', uploaded: '2026-12-05', periodTo: '2026-11-30', accountId: waiting.id });
    const states = (await read(await schedule(h, on))).accounts.map((a: { state: string }) => a.state);
    expect(states).toEqual(['LATE', 'TO_CONFIRM', 'DUE', 'ADDED']);
  });

  it('404 where statements are off; 403 for a firm submitter; an owner and a bookkeeper read it', async () => {
    const off = await setup({ attachments: undefined, bankStatements: undefined, receiptReading: undefined });
    expect((await schedule(off.h, off.on)).status).toBe(404);
    const { h, profileId } = await setup();
    const submitter = await person(h);
    await h.store.memberships.grant(submitter.userId, profileId, h.now());
    await reroleMember(h.store, submitter.userId, profileId, 'SUBMITTER');
    expect((await schedule(h, submitter.on(profileId))).status).toBe(403);
    const bookkeeper = await person(h);
    await h.store.memberships.grant(bookkeeper.userId, profileId, h.now());
    await reroleMember(h.store, bookkeeper.userId, profileId, 'BOOKKEEPER');
    expect((await schedule(h, bookkeeper.on(profileId))).status).toBe(200);
  });
});

describe('GET /v1/profiles/{id}/home: statements', () => {
  it('carries the same rows as the schedule route, and no amount', async () => {
    const { h, owner, profileId, on } = await setup();
    const card = await account(h, on, { kind: 'CARD', tail: '4417' });
    await seedRead(h, profileId, { uploaded: '2026-11-03', accountId: card.id });
    const body = await read(await home(h, profileId, owner));
    expect(body.statements.status).toBe('ok');
    expect(body.statements.accounts).toEqual((await read(await schedule(h, on))).accounts);
    expect(JSON.stringify(body.statements)).not.toMatch(/amount|minor|total|balance/i);
  });

  it('is null with no statement query where statements are off', async () => {
    const { h, owner, profileId } = await setup({ attachments: undefined, bankStatements: undefined, receiptReading: undefined });
    const spy = vi.spyOn(h.store.bankStatementReads, 'scheduleReads');
    const body = await read(await home(h, profileId, owner));
    expect(body.statements).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('a failing schedule leaves the other sections intact', async () => {
    const { h, owner, profileId } = await setup();
    vi.spyOn(h.store.bankStatementReads, 'scheduleReads').mockRejectedValue(new Error('down'));
    const res = await home(h, profileId, owner);
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(body.statements).toEqual({ status: 'error', accounts: [] });
    expect(body.needsYou.status).toBe('ok');
    expect(body.documents.status).toBe('ok');
  });
});
