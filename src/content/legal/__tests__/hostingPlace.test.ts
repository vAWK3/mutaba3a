import { describe, it, expect } from 'vitest';
import { hostingPlaceOf, LIVE_HOSTING_PLACE } from '../hostingPlace';

describe('hostingPlaceOf (MUT-1213)', () => {
  it('is europe while the move has not happened: the live text does not change before the cutover', () => {
    expect(LIVE_HOSTING_PLACE).toBe('europe');
    expect(hostingPlaceOf(undefined)).toBe('europe');
    expect(hostingPlaceOf('')).toBe('europe');
    expect(hostingPlaceOf('europe')).toBe('europe');
  });

  it('shows the staged wording only for the exact override "israel"', () => {
    expect(hostingPlaceOf('israel')).toBe('israel');
    expect(hostingPlaceOf('Israel')).toBe('europe');
  });
});
