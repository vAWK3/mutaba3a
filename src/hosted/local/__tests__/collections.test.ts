import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';

/** MUT-2389 (MUT-2324 AC18): signed out, Collections is not offered; and its motion has a reduced-motion branch. */
describe('Collections signed out (local mode)', () => {
  it('has no collections feature and no collections route', async () => {
    const store = new MemoryLedgerStore();
    const now = () => new Date('2026-12-22T09:00:00.000Z');
    const { token } = await mintLocalSession(store, now, 'ar');
    const app = createLocalApp({ store, now });
    const get = (path: string, headers: Record<string, string> = {}) => app.fetch(new Request(`http://local${path}`, { headers: { Authorization: `Bearer ${token}`, ...headers } }));
    const me = (await (await get('/v1/me')).json()) as { user: { features: string[] }; profiles: Array<{ id: string }> };
    expect(me.user.features).not.toContain('collections');
    expect((await get('/v1/collections', { 'X-Mutaba3a-Profile': me.profiles[0]!.id })).status).toBe(404);
  });
});

describe('Collections under reduced motion', () => {
  it('only cross-fades the track, and the folds it uses do the same', () => {
    const rules = (file: string) => readFileSync(`src/hosted/${file}`, 'utf8').split('@media (prefers-reduced-motion: reduce)').slice(1).join('');
    expect(rules('components/collections/collections.css')).toMatch(/\.hp-coll-node \{ transition: opacity 150ms linear/);
    expect(rules('hosted.css')).toMatch(/\.hp-unfold \{[^}]*transition: opacity 150ms linear/);
  });
});
