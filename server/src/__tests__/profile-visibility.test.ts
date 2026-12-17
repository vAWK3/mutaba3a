import { describe, expect, it } from 'vitest';
import { canHidePersonal, isVisibleProfile, resolveLandingProfile, visibleOnly, visibleProfileIds, type VisibilityEntry, type VisibilityUser } from '../profile-visibility.js';
import type { MembershipRole, Organization } from '../repositories/ports.js';

/** MUT-2121: the one "is this profile visible to the person" check and the landing-profile resolver. */

const ME = 'user-me';
const org = (id: string, over: Partial<Organization> = {}): Organization =>
  ({ id, name: id, ownerUserId: ME, personalOwnerUserId: null, profileType: 'BUSINESS', memberSyncAt: null, ...over }) as Organization;
const entry = (organization: Organization, role: MembershipRole = 'OWNER'): VisibilityEntry => ({ organization, role });

const personal = org('personal', { personalOwnerUserId: ME, profileType: 'PERSONAL' });
const shop = org('shop');
const studio = org('studio');
const firm = org('firm', { ownerUserId: null }); // an operator firm the person belongs to
const coOwned = org('co', { ownerUserId: 'someone-else' }); // a business someone else made; OWNER member co-owns it
const shown: VisibilityUser = { id: ME, personalHidden: false, defaultProfileId: null };
const hidden: VisibilityUser = { id: ME, personalHidden: true, defaultProfileId: null };

describe('isVisibleProfile', () => {
  it('shows Personal while it is not hidden', () => {
    expect(isVisibleProfile(shown, personal)).toBe(true);
  });
  it('treats a user without the field as not hidden (signed-out snapshots)', () => {
    expect(isVisibleProfile({ id: ME }, personal)).toBe(true);
  });
  it('hides the person\'s own Personal when hidden', () => {
    expect(isVisibleProfile(hidden, personal)).toBe(false);
  });
  it('treats a Personal that has only the older ownerUserId stamp as Personal too', () => {
    const legacy = org('legacy', { ownerUserId: null, personalOwnerUserId: ME, profileType: null });
    expect(isVisibleProfile(hidden, legacy)).toBe(false);
  });
  it.each([
    ['an owned business', shop],
    ['a firm', firm],
    ['a co-owned business', coOwned],
  ])('keeps %s visible while Personal is hidden', (_name, profile) => {
    expect(isVisibleProfile(hidden, profile)).toBe(true);
  });
  it('never hides someone else\'s Personal profile (an accountant reading a client)', () => {
    expect(isVisibleProfile(hidden, org('client-personal', { ownerUserId: 'other', personalOwnerUserId: 'other', profileType: 'PERSONAL' }))).toBe(true);
  });
});

describe('canHidePersonal', () => {
  it('needs another profile the person owns', () => {
    expect(canHidePersonal(ME, [entry(personal)])).toBe(false);
    expect(canHidePersonal(ME, [entry(personal), entry(shop)])).toBe(true);
  });
  it('counts a co-owned business, not a firm the person only staffs', () => {
    expect(canHidePersonal(ME, [entry(personal), entry(coOwned, 'OWNER')])).toBe(true);
    expect(canHidePersonal(ME, [entry(personal), entry(firm, 'BOOKKEEPER')])).toBe(false);
  });
});

describe('resolveLandingProfile', () => {
  const all = [entry(firm, 'SUBMITTER'), entry(shop), entry(studio), entry(personal)];
  it('takes a valid default first', () => {
    expect(resolveLandingProfile({ ...shown, defaultProfileId: 'studio' }, all)).toBe('studio');
  });
  it('then the profile used last, when it is still among the person\'s', () => {
    expect(resolveLandingProfile(shown, all, 'studio')).toBe('studio');
    expect(resolveLandingProfile({ ...shown, defaultProfileId: 'shop' }, all, 'studio')).toBe('shop');
  });
  it('skips a default or last-used profile that is gone or foreign', () => {
    expect(resolveLandingProfile({ ...shown, defaultProfileId: 'gone' }, all, 'also-gone')).toBe('shop');
  });
  it('skips a default on a hidden Personal', () => {
    expect(resolveLandingProfile({ ...hidden, defaultProfileId: 'personal' }, all, 'personal')).toBe('shop');
  });
  it('prefers the first owned business to Personal, and to a firm the person only staffs', () => {
    expect(resolveLandingProfile(shown, all)).toBe('shop');
  });
  it('falls to Personal when it is the only profile', () => {
    expect(resolveLandingProfile(shown, [entry(personal)])).toBe('personal');
  });
  it('still returns a hidden Personal when nothing else exists (never a dead end)', () => {
    expect(resolveLandingProfile(hidden, [entry(personal)])).toBe('personal');
  });
  it('falls to Personal before a firm the person only staffs', () => {
    expect(resolveLandingProfile(shown, [entry(firm, 'BOOKKEEPER'), entry(personal)])).toBe('personal');
  });
  it('returns null for a person with no profile', () => {
    expect(resolveLandingProfile(shown, [])).toBeNull();
  });
});

describe('visibleOnly (MUT-2122)', () => {
  const rows = [entry(shop), entry(personal), entry(studio)];
  const of = (e: VisibilityEntry) => e.organization;
  it('keeps every profile while Personal is shown', () => {
    expect(visibleOnly(shown, rows, of)).toHaveLength(3);
  });
  it('drops the person\'s Personal when hidden', () => {
    expect(visibleOnly(hidden, rows, of).map((e) => e.organization.id)).toEqual(['shop', 'studio']);
  });
  it('keeps a hidden Personal when it is all that is left', () => {
    expect(visibleOnly(hidden, [entry(personal)], of)).toHaveLength(1);
  });
});

describe('visibleProfileIds (MUT-2122)', () => {
  const orgs = new Map([shop, personal, studio].map((o) => [o.id, o]));
  const reads: string[] = [];
  const store = { organizations: { getById: async (id: string) => (reads.push(id), orgs.get(id) ?? null) } } as never;
  it('reads nothing while Personal is shown', async () => {
    reads.length = 0;
    expect(await visibleProfileIds(store, shown, ['shop', 'personal'])).toEqual(['shop', 'personal']);
    expect(reads).toEqual([]);
  });
  it('drops the hidden Personal id', async () => {
    expect(await visibleProfileIds(store, hidden, ['shop', 'personal', 'studio'])).toEqual(['shop', 'studio']);
  });
  it('keeps it when nothing else is left', async () => {
    expect(await visibleProfileIds(store, hidden, ['personal'])).toEqual(['personal']);
  });
});
