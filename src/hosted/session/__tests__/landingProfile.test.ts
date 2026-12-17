import { beforeEach, describe, expect, it } from 'vitest';
import { readLastProfile, rememberLastProfile, resolveLandingProfileId, type LandingMe } from '../landingProfile';

/** MUT-2124 (epic MUT-2120, ADR-638): the portal's form of the server's `resolveLandingProfile` cases (server/src/__tests__/profile-visibility.test.ts). */
const USER = 'user-1';
const p = (id: string, over: Partial<LandingMe['profiles'][number]> = {}) => ({ id, owned: true, isPersonalDefault: false, type: 'BUSINESS' as const, ...over });
const firm = p('firm', { owned: false, type: null });
const shop = p('shop');
const studio = p('studio');
const personal = p('personal', { isPersonalDefault: true, type: 'PERSONAL' });
const me = (profiles: LandingMe['profiles'], user: Partial<LandingMe['user']> = {}): LandingMe => ({ user: { defaultProfileId: null, personalHidden: false, ...user }, profiles });
const all = [firm, shop, studio, personal];

describe('resolveLandingProfileId', () => {
  it('takes a valid default first', () => {
    expect(resolveLandingProfileId(me(all, { defaultProfileId: 'studio' }), null)).toBe('studio');
  });
  it('then the profile opened last, when it is still among the person’s', () => {
    expect(resolveLandingProfileId(me(all), 'studio')).toBe('studio');
    expect(resolveLandingProfileId(me(all, { defaultProfileId: 'shop' }), 'studio')).toBe('shop');
  });
  it('skips a default or last-used profile that is gone or foreign', () => {
    expect(resolveLandingProfileId(me(all, { defaultProfileId: 'gone' }), 'also-gone')).toBe('shop');
  });
  it('skips a default or last-used on a hidden Personal', () => {
    expect(resolveLandingProfileId(me(all, { personalHidden: true, defaultProfileId: 'personal' }), 'personal')).toBe('shop');
  });
  it('prefers the first owned business to Personal, and to a firm the person only staffs', () => {
    expect(resolveLandingProfileId(me(all), null)).toBe('shop');
  });
  it('falls to Personal when it is the only profile', () => {
    expect(resolveLandingProfileId(me([personal]), null)).toBe('personal');
  });
  it('still returns a hidden Personal when nothing else exists', () => {
    expect(resolveLandingProfileId(me([personal], { personalHidden: true }), null)).toBe('personal');
  });
  it('falls to Personal before a firm the person only staffs', () => {
    expect(resolveLandingProfileId(me([firm, personal]), null)).toBe('personal');
  });
  it('falls to the first profile when there is no Personal and no owned business', () => {
    expect(resolveLandingProfileId(me([firm]), null)).toBe('firm');
  });
  it('is null for a person with no profile', () => {
    expect(resolveLandingProfileId(me([]), null)).toBeNull();
  });
  it('reads a signed-out portal (no fields) as nothing chosen', () => {
    expect(resolveLandingProfileId({ user: {}, profiles: [personal] }, null)).toBe('personal');
  });
});

describe('the last profile opened in this browser', () => {
  beforeEach(() => localStorage.clear());
  it('remembers per person and forgets for another account', () => {
    rememberLastProfile(USER, 'studio');
    expect(readLastProfile(USER)).toBe('studio');
    expect(readLastProfile('someone-else')).toBeNull();
  });
  it('reads nothing from a broken record', () => {
    localStorage.setItem('mutaba3a-portal-last-profile', '{nope');
    expect(readLastProfile(USER)).toBeNull();
  });
});
