import { describe, expect, it } from 'vitest';
import { addReturnHosts, type StoredSnapshot } from '../migrations/index.js';

/** MUT-726, 37 → 38: a device's Malafat integrations gain `returnHosts` (none: a device has no Malafat). */
describe('37 → 38 (MUT-726): return hosts', () => {
  it('adds an empty list to each integration and changes nothing else', () => {
    const snapshot = {
      formatVersion: 37,
      stateVersion: 1,
      savedAt: new Date('2026-12-11T08:00:00.000Z'),
      maps: { ints: new Map([['i1', { id: 'i1', provider: 'MALAFAT', status: 'CONNECTED' }]]), exps: new Map() },
    } as unknown as StoredSnapshot;
    const after = addReturnHosts(snapshot);
    expect(after.maps.ints.get('i1')).toMatchObject({ id: 'i1', status: 'CONNECTED', returnHosts: [] });
    expect(after.maps.exps).toBe(snapshot.maps.exps);
  });
});
