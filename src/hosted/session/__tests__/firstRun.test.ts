import { describe, expect, it } from 'vitest';
import type { Me } from '../../api/client';
import { firstRunPath } from '../firstRun';

/** MUT-368 (D13): where a person lands after their first sign-in from a signup link. */

const profile = (id: string, isPersonalDefault: boolean) => ({ id, isPersonalDefault }) as Me['profiles'][number];
const me = (profiles: Me['profiles']) => ({ user: { status: 'ACTIVE' }, profiles }) as unknown as Me;

describe('firstRunPath', () => {
  it('is the personal profile’s Home', () => {
    expect(firstRunPath(me([profile('biz', false), profile('mine', true)]))).toEqual({ to: '/p/mine' });
  });

  it('falls back to Home, which picks a profile or offers to create one', () => {
    expect(firstRunPath(me([profile('biz', false)]))).toEqual({ to: '/' });
    expect(firstRunPath(me([]))).toEqual({ to: '/' });
  });
});
