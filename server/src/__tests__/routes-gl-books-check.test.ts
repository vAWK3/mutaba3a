import { beforeEach, describe, expect, it } from 'vitest';
import { enableMemoryPosting, memoryJournalOf } from '../repositories/memory-gl-posting.js';
import { accountantHarness, ADMIN, businessOf, idem, json, person, read, shared } from './helpers/accountants.js';

/** MUT-1284: books check against the books. Today is 2026-11-06. */
/** `posting` false: the journal reads the records but no write posts to it, which leaves the gap the check looks for. */
async function setup(posting = true) {
  const h = accountantHarness({ generalLedger: { activateWithoutReplay: true }, accountantWrite: true, booksCheck: { fx: null } });
  if (posting) enableMemoryPosting(h.store, { now: h.now });
  else h.store.generalLedger.journal = memoryJournalOf(h.store);
  const owner = await person(h);
  const me = await read(await h.app.request('/v1/me', { headers: owner.auth }));
  expect((await h.app.request('/admin/v1/billing/grants', json({ userId: me.user.id, tier: 'BUSINESS', reason: 'MUT-1284 test' }, ADMIN))).status).toBe(201);
  const profileId = await businessOf(h, owner);
  const call = (path: string, body?: unknown) => h.app.request(path, body === undefined ? { headers: owner.on(profileId) } : json(body, { ...owner.on(profileId), ...idem() }));
  const check = async () => {
    expect((await h.app.request('/v1/books-check/runs', { method: 'POST', headers: { ...owner.on(profileId), ...idem() } })).status).toBeLessThan(300);
    const report = await read(await call('/v1/books-check/latest'));
    return (report.findings as Array<{ id: string; rule: string; action: string; actionArgs: Record<string, string> }>).filter((f) => /^R2[2-6]$/.test(f.rule));
  };
  const expense = async (over: Record<string, unknown> = {}) => {
    const res = await call('/v1/expenses', { amount: '100.00', currency: 'ILS', occurredOn: '2026-11-02', vendor: 'Paz', ...over });
    expect(res.status).toBe(201);
  };
  const post = (path: string) => h.app.request(path, { method: 'POST', headers: { ...owner.on(profileId), ...idem() } });
  const accountant = await shared(h, owner, profileId);
  const grants = await read(await h.app.request(`/v1/profiles/${profileId}/accountants`, { headers: owner.auth }));
  expect((await h.app.request(`/v1/profiles/${profileId}/accountants/${(grants.items ?? grants)[0].id}/write`, json({ canWrite: true }, owner.auth, 'PUT'))).status).toBe(200);
  const openBooks = async () => expect((await h.app.request(`/v1/clients/${profileId}/ledger/books`, json({}, { ...accountant.auth, ...idem() }))).status).toBe(201);
  const entries = async () => (await read(await h.app.request(`/v1/clients/${profileId}/ledger/entries`, { headers: accountant.auth }))).items as unknown[];
  const on = () => owner.on(profileId);
  return { h, on, profileId, openBooks, entries, call, post, check, expense };
}

describe('books check against the books (MUT-1284)', () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    s = await setup();
  });

  it('says nothing before the books are open', async () => {
    await s.expense();
    expect(await s.check()).toEqual([]);
  });

  it('is silent on clean books', async () => {
    await s.openBooks();
    await s.expense();
    expect(await s.check()).toEqual([]);
  });

  it('finds a record the books missed, posts it once on apply, and offers no undo', async () => {
    s = await setup(false);
    await s.expense();
    await s.openBooks();
    const [finding, ...rest] = await s.check();
    expect(rest).toEqual([]);
    expect(finding).toMatchObject({ rule: 'R23', action: 'RESYNC_SOURCE', actionArgs: { sourceType: 'expense' } });
    const applied = await s.post(`/v1/books-check/findings/${finding!.id}/apply`);
    expect(applied.status).toBe(200);
    expect(await s.entries()).toHaveLength(1);
    expect((await read(await s.post(`/v1/books-check/findings/${finding!.id}/undo`))).undone).toBe(false);
    expect(await s.check()).toEqual([]);
  });

  it('finds a supplier balance the books miss, an entry whose record is gone, and a record with no rate', async () => {
    s = await setup(false);
    await s.openBooks();
    expect((await s.call('/v1/bills', { vendor: 'Paz', currency: 'ILS', amount: '50.00', issueDate: '2026-11-02', dueDate: '2026-11-20' })).status).toBe(201);
    await s.expense({ currency: 'USD' });
    const gaps = await s.check();
    expect(gaps.map((f) => f.rule)).toEqual(['R22', 'R23', 'R26']);
    expect(gaps[0]!.actionArgs).toEqual({ account: 'suppliers', currency: 'ILS' });
    expect(gaps[2]!.actionArgs).toMatchObject({ sourceType: 'expense', reason: 'NO_RATE' });

    await s.expense({ vendor: 'Gone', amount: '7.00' });
    const added = (await s.check()).filter((f) => f.rule === 'R23' && f.actionArgs.sourceType === 'expense')[0]!;
    expect((await s.post(`/v1/books-check/findings/${added.id}/apply`)).status).toBe(200);
    const id = added.actionArgs.sourceId!;
    const record = await read(await s.call(`/v1/expenses/${id}`));
    const removed = await s.h.app.request(`/v1/expenses/${id}`, { method: 'DELETE', headers: { ...s.on(), 'if-match': `"${record.version}"` } });
    expect(removed.status).toBeLessThan(300);
    expect((await s.check()).map((f) => f.rule)).toContain('R24');
  });
});
