import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-980 storage contract (epic MUT-977): an accountant's message templates. Versions and languages, the optimistic
 * version check, archiving, ownership (someone else's template is not found), the office name, and the account purge.
 * Run against the memory store and Postgres.
 */
export function describeLedgerStoreAccountantMessageTemplatesContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 3, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const userInput = (): CreateUserInput => ({
    email: `acct-${unique()}@books.ps`,
    displayName: 'Hadi Accountant',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  const person = async (store: LedgerStore) => (await store.users.create(userInput())).user;

  describe(`${name}: accountant message templates`, () => {
    it('creates version 1 with its languages and lists it', async () => {
      const store = await makeStore();
      const me = await person(store);
      const created = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'Receipts', bodies: { ar: 'مرحبا {{clientName}}', en: 'Hi {{clientName}}' }, copiedFromStarter: 'receipts', at: T0 });
      expect(created).toMatchObject({ name: 'Receipts', currentVersion: 1, version: 1, bodies: { ar: 'مرحبا {{clientName}}', en: 'Hi {{clientName}}' }, copiedFromStarter: 'receipts', archivedAt: null });
      expect(created.bodies.he).toBeUndefined();
      const list = await store.accountantMessageTemplates.list(me.id);
      expect(list.map((t) => t.id)).toEqual([created.id]);
      expect(list[0]!.bodies).toEqual({ ar: 'مرحبا {{clientName}}', en: 'Hi {{clientName}}' });
    });

    it('an edit adds a version; the old version stays readable', async () => {
      const store = await makeStore();
      const me = await person(store);
      const t = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'A', bodies: { en: 'one' }, copiedFromStarter: null, at: T0 });
      const r = await store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, name: 'B', bodies: { en: 'two', he: 'שתיים' }, at: plus(1000) });
      expect(r.kind).toBe('updated');
      if (r.kind !== 'updated') return;
      expect(r.template).toMatchObject({ name: 'B', currentVersion: 2, version: 2, bodies: { en: 'two', he: 'שתיים' } });
      expect(await store.accountantMessageTemplates.get(me.id, t.id, 1)).toMatchObject({ version: 1, currentVersion: 2, bodies: { en: 'one' } });
      expect(await store.accountantMessageTemplates.get(me.id, t.id)).toMatchObject({ version: 2, bodies: { en: 'two', he: 'שתיים' } });
      expect(await store.accountantMessageTemplates.get(me.id, t.id, 3)).toBeNull();
    });

    it('a rename alone keeps the bodies in the new version', async () => {
      const store = await makeStore();
      const me = await person(store);
      const t = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'A', bodies: { ar: 'نص' }, copiedFromStarter: null, at: T0 });
      const r = await store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, name: 'Renamed', at: plus(1000) });
      expect(r.kind === 'updated' && r.template).toMatchObject({ name: 'Renamed', version: 2, bodies: { ar: 'نص' } });
    });

    it('a stale version is refused and changes nothing', async () => {
      const store = await makeStore();
      const me = await person(store);
      const t = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'A', bodies: { en: 'one' }, copiedFromStarter: null, at: T0 });
      await store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, bodies: { en: 'two' }, at: plus(1000) });
      expect(await store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, bodies: { en: 'three' }, at: plus(2000) })).toEqual({ kind: 'version_mismatch', currentVersion: 2 });
      expect((await store.accountantMessageTemplates.get(me.id, t.id))!.bodies).toEqual({ en: 'two' });
    });

    it('two edits of the same version: one wins', async () => {
      const store = await makeStore();
      const me = await person(store);
      const t = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'A', bodies: { en: 'one' }, copiedFromStarter: null, at: T0 });
      const results = await Promise.all([
        store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, bodies: { en: 'a' }, at: plus(1000) }),
        store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, bodies: { en: 'b' }, at: plus(1000) }),
      ]);
      expect(results.map((r) => r.kind).sort()).toEqual(['updated', 'version_mismatch']);
      expect((await store.accountantMessageTemplates.get(me.id, t.id))!.currentVersion).toBe(2);
    });

    it('someone else\'s template is not found, for every call', async () => {
      const store = await makeStore();
      const me = await person(store);
      const other = await person(store);
      const t = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'Mine', bodies: { en: 'x' }, copiedFromStarter: null, at: T0 });
      expect(await store.accountantMessageTemplates.get(other.id, t.id)).toBeNull();
      expect(await store.accountantMessageTemplates.list(other.id)).toEqual([]);
      expect(await store.accountantMessageTemplates.update({ accountantUserId: other.id, id: t.id, expectedVersion: 1, name: 'Stolen', at: plus(1) })).toEqual({ kind: 'not_found' });
      expect(await store.accountantMessageTemplates.archive({ accountantUserId: other.id, id: t.id, at: plus(2) })).toBe(false);
      expect(await store.accountantMessageTemplates.get(me.id, t.id)).toMatchObject({ name: 'Mine', archivedAt: null });
    });

    it('archiving hides it from the list, keeps it readable, refuses edits, and a repeat is fine', async () => {
      const store = await makeStore();
      const me = await person(store);
      const t = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'A', bodies: { en: 'x' }, copiedFromStarter: null, at: T0 });
      expect(await store.accountantMessageTemplates.archive({ accountantUserId: me.id, id: t.id, at: plus(1000) })).toBe(true);
      expect(await store.accountantMessageTemplates.archive({ accountantUserId: me.id, id: t.id, at: plus(2000) })).toBe(true);
      expect(await store.accountantMessageTemplates.list(me.id)).toEqual([]);
      expect((await store.accountantMessageTemplates.get(me.id, t.id))!.archivedAt).toEqual(plus(1000));
      expect(await store.accountantMessageTemplates.update({ accountantUserId: me.id, id: t.id, expectedVersion: 1, name: 'x', at: plus(3000) })).toEqual({ kind: 'not_found' });
    });

    it('lists the most recently edited first', async () => {
      const store = await makeStore();
      const me = await person(store);
      const a = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'A', bodies: { en: 'x' }, copiedFromStarter: null, at: T0 });
      const b = await store.accountantMessageTemplates.create({ id: randomUUID(), accountantUserId: me.id, name: 'B', bodies: { en: 'y' }, copiedFromStarter: null, at: plus(1000) });
      expect((await store.accountantMessageTemplates.list(me.id)).map((t) => t.id)).toEqual([b.id, a.id]);
      await store.accountantMessageTemplates.update({ accountantUserId: me.id, id: a.id, expectedVersion: 1, name: 'A2', at: plus(5000) });
      expect((await store.accountantMessageTemplates.list(me.id)).map((t) => t.id)).toEqual([a.id, b.id]);
    });

    it('the office name: none, set, changed, cleared', async () => {
      const store = await makeStore();
      const me = await person(store);
      expect(await store.accountantMessageTemplates.getOfficeName(me.id)).toBeNull();
      await store.accountantMessageTemplates.setOfficeName({ accountantUserId: me.id, officeName: 'Hadi & Co', at: T0 });
      expect(await store.accountantMessageTemplates.getOfficeName(me.id)).toBe('Hadi & Co');
      await store.accountantMessageTemplates.setOfficeName({ accountantUserId: me.id, officeName: 'Hadi Office', at: plus(1) });
      expect(await store.accountantMessageTemplates.getOfficeName(me.id)).toBe('Hadi Office');
      await store.accountantMessageTemplates.setOfficeName({ accountantUserId: me.id, officeName: null, at: plus(2) });
      expect(await store.accountantMessageTemplates.getOfficeName(me.id)).toBeNull();
    });
  });
}
