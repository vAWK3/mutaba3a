import { describe, expect, it } from 'vitest';
import type { ProfileMember } from '../../../api/client';
import { defaultScope, hasManagers, managedCounts, managerChoices, managerName, matchesScope, needsOfficeSetup, officeOf, officeOn, ownedBusinesses, seesClientBooks } from '../managerRules';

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

  it('Client books shows to the role, an office member and an invited accountant, and to nobody else (MUT-2892)', () => {
    const person = (over: Record<string, unknown> = {}) => ({ user: { roles: { business: true, accountant: false }, features: [] as string[], ...over } });
    expect(seesClientBooks(person({ roles: { business: false, accountant: true } }))).toBe(true);
    expect(seesClientBooks({ ...person(), office: { profileId: 'p', role: 'BOOKKEEPER' } })).toBe(true);
    expect(seesClientBooks(person({ features: ['client_books'] }))).toBe(true);
    expect(seesClientBooks(person())).toBe(false);
    // The server says so, never the list of clients.
    expect(seesClientBooks({ ...person(), clients: [{ status: 'active' }] })).toBe(false);
    expect(seesClientBooks(undefined)).toBe(false);
  });

  it('office set-up shows only for an approved accountant while the switch is on and no office exists (MUT-1551)', () => {
    expect(officeOn({})).toBe(false);
    expect(officeOn({ office: null })).toBe(true);
    expect(needsOfficeSetup({ office: null }, true)).toBe(true);
    expect(needsOfficeSetup({ office: null }, false)).toBe(false);
    expect(needsOfficeSetup({}, true)).toBe(false);
    expect(needsOfficeSetup({ office: { profileId: 'p', role: 'OWNER' } }, true)).toBe(false);
  });

  it('the offered profiles are the owned Business ones that are not an office yet', () => {
    expect(
      ownedBusinesses([
        { id: 'a', name: 'Studio', type: 'BUSINESS', owned: true },
        { id: 'b', name: 'Mine', type: 'PERSONAL', owned: true },
        { id: 'c', name: 'Theirs', type: 'BUSINESS', owned: false },
        { id: 'd', name: 'Office', type: 'BUSINESS', owned: true, accountantOffice: true },
      ]),
    ).toEqual([{ id: 'a', name: 'Studio' }]);
  });

  it('counts the clients each member manages', () => {
    const rows = [{ client: { managerUserId: 'u1' } }, { client: { managerUserId: 'u1' } }, { client: { managerUserId: null } }, { client: null }];
    expect(managedCounts(rows)).toEqual(new Map([['u1', 2]]));
  });
});
