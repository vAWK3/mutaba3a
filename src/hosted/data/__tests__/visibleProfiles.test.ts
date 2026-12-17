import { describe, expect, it } from 'vitest';
import { isVisibleProfile, visibleProfiles } from '../visibleProfiles';

/** MUT-2122: the portal's one "profile not hidden" check. */
const personal = { id: 'p', isPersonalDefault: true };
const shop = { id: 's', isPersonalDefault: false };
const hidden = { user: { personalHidden: true } };
const shown = { user: { personalHidden: false } };

describe('visibleProfiles', () => {
  it('keeps every profile while Personal is shown', () => {
    expect(visibleProfiles(shown, [shop, personal])).toEqual([shop, personal]);
  });
  it('drops the person\'s own Personal when hidden', () => {
    expect(visibleProfiles(hidden, [shop, personal])).toEqual([shop]);
    expect(isVisibleProfile(hidden, personal)).toBe(false);
    expect(isVisibleProfile(hidden, shop)).toBe(true);
  });
  it('keeps a hidden Personal when it is all there is', () => {
    expect(visibleProfiles(hidden, [personal])).toEqual([personal]);
  });
  it('shows everything without a flag (signed-out portal)', () => {
    expect(visibleProfiles({}, [shop, personal])).toEqual([shop, personal]);
    expect(visibleProfiles({ user: null }, [personal])).toEqual([personal]);
  });
});
