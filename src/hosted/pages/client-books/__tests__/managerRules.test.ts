import { describe, expect, it } from 'vitest';
import type { ProfileMember } from '../../../api/client';
import { defaultScope, hasManagers, managerChoices, managerName, matchesScope, officeOf } from '../managerRules';

const member = (over: Partial<ProfileMember>): ProfileMember => ({ name: 'Omar', role: 'BOOKKEEPER', malafatRole: null, pending: false, you: false, kind: 'member', userId: 'u1', ...over });

describe('manager rules (MUT-1552)', () => {
  it('staff open on My clients, partners and everyone else on All clients', () => {
    expect(defaultScope('BOOKKEEPER')).toBe('mine');
    expect(defaultScope('OWNER')).toBe('all');
    expect(defaultScope(undefined)).toBe('all');
  });

  it('My clients keeps only the clients the person manages', () => {
    const row = (managerUserId: string | null | undefined) => ({ client: { managerUserId } });
    expect(matchesScope(row('u1'), 'mine', 'u1')).toBe(true);
    expect(matchesScope(row(null), 'mine', 'u1')).toBe(false);
    expect(matchesScope(row('u2'), 'mine', 'u1')).toBe(false);
    expect(matchesScope(row('u2'), 'all', 'u1')).toBe(true);
  });

  it('the manager controls show only when a client row carries managerUserId', () => {
    expect(hasManagers([{ client: { managerUserId: null } }])).toBe(true);
    expect(hasManagers([{ client: {} }, { client: null }])).toBe(false);
  });

  it('the choices are the joined owners and bookkeepers; invitations, pending seats and submitters are not', () => {
    const choices = managerChoices([
      member({ userId: 'u1', name: 'Omar' }),
      member({ userId: 'u2', name: 'Samer', role: 'OWNER' }),
      member({ userId: null, name: 'a@b.c', kind: 'invitation', pending: true }),
      member({ userId: 'u3', name: 'Lina', role: 'SUBMITTER' }),
      member({ userId: 'u4', name: 'Waiting', pending: true }),
    ]);
    expect(choices).toEqual([
      { userId: 'u1', name: 'Omar' },
      { userId: 'u2', name: 'Samer' },
    ]);
    expect(managerName(choices, 'u2')).toBe('Samer');
    expect(managerName(choices, null)).toBeNull();
  });

  it('reads the office from /v1/me', () => {
    expect(officeOf({ office: { profileId: 'p', role: 'OWNER' } })).toEqual({ profileId: 'p', role: 'OWNER' });
    expect(officeOf({ office: null })).toBeNull();
    expect(officeOf({})).toBeNull();
  });
});
