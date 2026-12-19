import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';

/**
 * MUT-1489 (epic MUT-1402) signed out. The server's To review routes run in the browser over the memory store with every
 * source closed (no receipts library, statements, invoice inbox or phone entries here), so the clients need no branch:
 * an empty list and zero counts.
 */
describe('To review signed out (local mode)', () => {
  it('answers an empty list and zero counts', async () => {
    const store = new MemoryLedgerStore();
    const now = () => new Date('2026-12-09T09:00:00.000Z');
    const { token } = await mintLocalSession(store, now, 'ar');
    const app = createLocalApp({ store, now });
    const headers = { Authorization: `Bearer ${token}` };
    const call = (path: string, extra: Record<string, string> = {}) => app.fetch(new Request(`http://local${path}`, { headers: { ...headers, ...extra } }));
    const me = (await (await call('/v1/me')).json()) as { profiles: Array<{ id: string; type: string | null }> };
    const profile = { 'X-Mutaba3a-Profile': me.profiles.find((p) => p.type === 'PERSONAL')!.id };
    const list = await call('/v1/review', profile);
    expect(list.status).toBe(200);
    expect(await list.json()).toEqual({ items: [], nextCursor: null });
    const counts = await call('/v1/review/counts', profile);
    expect(await counts.json()).toEqual({ total: 0, unknownDirection: 0, byDirection: { IN: 0, OUT: 0 }, fromAgent: 0 });
  });
});
