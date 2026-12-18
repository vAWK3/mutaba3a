import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';
import { migrate } from '../migrations/index.js';

/**
 * MUT-2136 (ADR-647) signed out: the category routes run in the browser, so categories carry the same groups and icons
 * as signed in. The snapshot moves to format 43 (a category's chosen `groupKey`); an older one gains null.
 */
type Category = { id: string; name: string; group: { key: string; order: number; name: string }; icon: string };

async function signedOut() {
  const store = new MemoryLedgerStore();
  const now = () => new Date('2026-12-18T09:00:00.000Z');
  const { token } = await mintLocalSession(store, now, 'ar');
  const app = createLocalApp({ store, now });
  let key = 0;
  let profile: Record<string, string> = {};
  const call = (path: string, init: { method?: string; body?: unknown } = {}) =>
    app.fetch(
      new Request(`http://local${path}`, {
        method: init.method ?? 'GET',
        headers: { Authorization: `Bearer ${token}`, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `categories-${++key}` } : {}) },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const personal = ((await (await call('/v1/me')).json()) as { profiles: Array<{ id: string; type: string | null }> }).profiles.find((p) => p.type === 'PERSONAL')!.id;
  profile = { 'X-Mutaba3a-Profile': personal };
  return { store, call };
}

describe('MUT-2136 signed out (local mode)', () => {
  it('categories carry their group and icon; a chosen group round-trips in the snapshot', async () => {
    const { store, call } = await signedOut();
    const items = ((await (await call('/v1/expense-categories')).json()) as { items: Category[] }).items;
    expect(items.at(-1)).toMatchObject({ group: { key: 'other', name: 'أخرى' }, icon: 'tag' });
    const added = (await (await call('/v1/expense-categories', { method: 'POST', body: { name: 'Feed', groupKey: 'animals' } })).json()) as Category;
    expect(added).toMatchObject({ group: { key: 'animals', name: 'المواشي' }, icon: 'animals' });
    expect(store.snapshot().maps.expCats.get(added.id)).toMatchObject({ groupKey: 'animals' });
  });

  it('a format 42 snapshot migrates to 43 with every category in its preset group', async () => {
    const { store, call } = await signedOut();
    await call('/v1/expense-categories');
    const current = store.snapshot();
    const older = new Map([...current.maps.expCats].map(([id, c]) => [id, Object.fromEntries(Object.entries(c).filter(([field]) => field !== 'groupKey'))]));
    const migrated = migrate({ formatVersion: 42, maps: { ...current.maps, expCats: older } as unknown as typeof current.maps });
    expect(migrated.formatVersion).toBe(43);
    expect([...migrated.maps.expCats.values()].every((c) => c.groupKey === null)).toBe(true);
  });

  it('offers and the review are a business profile’s: a personal profile is 404', async () => {
    const { call } = await signedOut();
    expect((await call('/v1/expense-categories/offers')).status).toBe(404);
  });
});
