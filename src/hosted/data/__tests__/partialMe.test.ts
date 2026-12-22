import { describe, expect, it } from 'vitest';
import { coOwnedPilotOf } from '../pilotEnd';
import { meQuery } from '../../session/me';
import type { Me } from '../../api/client';

/** MUT-2128: a `me` with no `profiles` reads as no profiles. */
describe('a partial me', () => {
  const partial = { user: { id: 'u1' } } as unknown as Me;

  it('has no shared pilot', () => {
    expect(coOwnedPilotOf(partial)).toBeNull();
  });

  it('reaches the portal with an empty list', () => {
    expect(meQuery.select?.(partial).profiles).toEqual([]);
  });
});
