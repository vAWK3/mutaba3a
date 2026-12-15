import { describe, expect, it } from 'vitest';
import type { AccountantGrantList, HostedProfile } from '../../../api/client';
import { profile } from '../../../__tests__/harness';
import { pickableProfiles, pickState, preticked, type PickState } from '../acceptRequestRules';

/** MUT-2002 (MUT-1425 R2): the accept drawer's rules. */
const grant = (email: string, status: AccountantGrantList['items'][number]['status']): AccountantGrantList['items'][number] => ({
  id: `${email}-${status}`, email, name: null, status, invitedAt: '2026-12-01T09:00:00.000Z', expiresAt: '2026-12-15T09:00:00.000Z', acceptedAt: null, lastViewedAt: null,
});
const list = (items: AccountantGrantList['items'], limit = 3): AccountantGrantList => ({ items, limit });

describe('which profiles the person can share', () => {
  const personal = profile({ id: 'p1', name: 'Personal', owned: true, isPersonalDefault: true, type: 'PERSONAL' });
  const bakery = profile({ id: 'p2', name: 'Bakery', owned: true, type: 'BUSINESS' });
  const studio = profile({ id: 'p3', name: 'Studio', owned: false, type: 'BUSINESS' });
  const cafe = profile({ id: 'p4', name: 'Cafe', owned: true, type: 'BUSINESS' });

  it('keeps only their own, businesses first and Personal last', () => {
    expect(pickableProfiles([personal, bakery, studio, cafe] as HostedProfile[]).map((p) => p.name)).toEqual(['Bakery', 'Cafe', 'Personal']);
  });
});

describe('a profile’s state for this accountant', () => {
  const email = 'rana@firm.ps';

  it('is open until its list is read', () => {
    expect(pickState(undefined, email)).toBe('open');
  });

  it('is shared when this accountant already has access, whatever the address case', () => {
    expect(pickState(list([grant('Rana@Firm.ps', 'active')]), email)).toBe('shared');
  });

  it('is full when it holds the most accountants and none is this one', () => {
    expect(pickState(list([grant('a@x.ps', 'active'), grant('b@x.ps', 'pending'), grant('c@x.ps', 'active')]), email)).toBe('full');
    expect(pickState(list([grant('a@x.ps', 'left'), grant('b@x.ps', 'expired'), grant('c@x.ps', 'declined')]), email)).toBe('open');
  });

  it('stays open when an invite to this address is already pending (it is used instead of a new grant)', () => {
    expect(pickState(list([grant(email, 'pending'), grant('b@x.ps', 'active'), grant('c@x.ps', 'active')]), email)).toBe('open');
  });
});

describe('what starts ticked', () => {
  const a = profile({ id: 'a', owned: true });
  const b = profile({ id: 'b', owned: true });
  const states = (entries: [string, PickState][]) => new Map(entries);

  it('one profile to choose from is ticked', () => {
    expect([...preticked([a], states([['a', 'open']]))]).toEqual(['a']);
    expect([...preticked([a, b], states([['a', 'shared'], ['b', 'open']]))]).toEqual(['b']);
  });

  it('two or more start empty', () => {
    expect(preticked([a, b], states([['a', 'open'], ['b', 'open']])).size).toBe(0);
  });

  it('nothing to choose from ticks nothing', () => {
    expect(preticked([a], states([['a', 'full']])).size).toBe(0);
  });
});
