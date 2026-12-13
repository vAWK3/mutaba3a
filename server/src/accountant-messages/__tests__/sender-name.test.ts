import { describe, expect, it } from 'vitest';
import { accountantSenderName, capName, clientSenderName, SENDER_NAME_MAX } from '../sender-name.js';

type Grant = { officeOrganizationId: string | null };
interface Fixture {
  own?: Grant | null;
  viaOffice?: Grant | null;
  orgs?: Record<string, string>;
  officeSetting?: string | null;
  users?: Record<string, string>;
}

/** Only what the resolver reads. */
function fakeStore(f: Fixture) {
  return {
    accountantGrants: { findActive: async () => f.own ?? null, findActiveViaOffice: async () => (f.viaOffice ? { grant: f.viaOffice, role: 'BOOKKEEPER' } : null) },
    organizations: { getById: async (id: string) => (f.orgs?.[id] !== undefined ? { id, name: f.orgs[id] } : null) },
    accountantMessageTemplates: { getOfficeName: async () => f.officeSetting ?? null },
    users: { getById: async (id: string) => (f.users?.[id] !== undefined ? { id, displayName: f.users[id] } : null) },
  } as never;
}

describe('capName (MUT-1815)', () => {
  it('one trimmed line, cut with an ellipsis past the cap', () => {
    expect(capName('  Khatib \n & Co ')).toBe('Khatib & Co');
    expect(capName(null)).toBe('');
    const long = capName('x'.repeat(200));
    expect(long).toHaveLength(SENDER_NAME_MAX);
    expect(long.endsWith('…')).toBe(true);
  });
});

describe('accountantSenderName: what the client reads (MUT-1815)', () => {
  it('the office the grant runs through comes first', async () => {
    const store = fakeStore({ own: { officeOrganizationId: 'office' }, orgs: { office: 'Khatib & Co' }, officeSetting: 'Set name', users: { acct: 'Hadi Khatib' } });
    expect(await accountantSenderName(store, 'acct', 'book')).toBe('Khatib & Co');
  });

  it('a staff member writing through the office: the office', async () => {
    const store = fakeStore({ viaOffice: { officeOrganizationId: 'office' }, orgs: { office: 'Khatib & Co' }, users: { staff: 'Rana' } });
    expect(await accountantSenderName(store, 'staff', 'book')).toBe('Khatib & Co');
  });

  it('no office: the office name set for messages, else the accountant’s own name', async () => {
    expect(await accountantSenderName(fakeStore({ own: { officeOrganizationId: null }, officeSetting: 'Khatib Accounting', users: { acct: 'Hadi Khatib' } }), 'acct', 'book')).toBe('Khatib Accounting');
    expect(await accountantSenderName(fakeStore({ own: { officeOrganizationId: null }, users: { acct: 'Hadi Khatib' } }), 'acct', 'book')).toBe('Hadi Khatib');
  });

  it('no name anywhere: empty (the copy keeps its generic line)', async () => {
    expect(await accountantSenderName(fakeStore({ users: { acct: '  ' } }), 'acct', 'book')).toBe('');
  });
});

describe('clientSenderName: what the accountant reads (MUT-1815)', () => {
  it('the business name, else the name of the client who wrote', async () => {
    expect(await clientSenderName(fakeStore({ orgs: { book: 'Sader Studio' }, users: { owner: 'Samer' } }), 'book', 'owner')).toBe('Sader Studio');
    expect(await clientSenderName(fakeStore({ orgs: { book: ' ' }, users: { owner: 'Samer Sader' } }), 'book', 'owner')).toBe('Samer Sader');
    expect(await clientSenderName(fakeStore({ orgs: { book: '' } }), 'book', null)).toBe('');
  });
});
