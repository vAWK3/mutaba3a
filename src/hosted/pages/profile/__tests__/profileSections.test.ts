import { describe, expect, it } from 'vitest';
import type { HostedProfile, Me } from '../../../api/client';
import { markRepeatsName, profilePageRows, sectionIdsOf, type ProfileSectionGates } from '../profileSections';

const ALL = ['client_identity', 'accountant_access', 'payroll'];

function me(features: string[] = ALL): Me {
  return { user: { id: 'u1', features }, clients: [], profiles: [] } as unknown as Me;
}

function profile(patch: Partial<HostedProfile> = {}): HostedProfile {
  return { id: 'p1', name: 'Nal', type: 'BUSINESS', owned: true, isPersonalDefault: false, managedInMalafat: false, role: null, owners: [], ...patch } as unknown as HostedProfile;
}

const open: ProfileSectionGates = { writable: true, invoicing: true };
const rows = (p: HostedProfile, gates = open, m = me()) => profilePageRows(m, p, gates).map((row) => (row.kind === 'section' ? row.id : 'firm'));

describe('profilePageRows (MUT-1657, ux §1.2)', () => {
  it('a business owner sees every section that applies, Owners third', () => {
    const list = rows(profile());
    expect(list).toEqual(['details', 'business', 'owners', 'accountant', 'invoicing', 'employees', 'categories', 'accounts']);
    expect(list[2]).toBe('owners');
  });

  it('MUT-2224: Business papers follows Business details only where BUSINESS_PAPERS is on, for a business', () => {
    const on = me([...ALL, 'business_papers']);
    expect(rows(profile(), open, on).slice(0, 3)).toEqual(['details', 'business', 'papers']);
    expect(rows(profile())).not.toContain('papers');
    expect(rows(profile({ type: 'PERSONAL' }), open, on)).not.toContain('papers');
    expect(rows(profile({ owned: false, role: 'SUBMITTER' }), open, on)).toEqual(['details']);
  });

  it('a Personal profile has Details and Categories only', () => {
    expect(rows(profile({ type: 'PERSONAL' }))).toEqual(['details', 'categories']);
    expect(rows(profile({ type: 'PERSONAL', isPersonalDefault: true }))).toEqual(['details', 'categories']);
  });

  it('a firm member (bookkeeper) gets Details, Business details (Basel 2026-12-10) and Firm', () => {
    expect(rows(profile({ owned: false, role: 'BOOKKEEPER' }))).toEqual(['details', 'business', 'firm']);
  });

  it('an accountant with a grant on a business profile reaches Business details, and nothing owner-only', () => {
    expect(rows(profile({ owned: false, role: null }))).toEqual(['details', 'business']);
  });

  it('a firm submitter gets Details only', () => {
    expect(rows(profile({ owned: false, role: 'SUBMITTER' }))).toEqual(['details']);
  });

  it('MUT-2618: a firm owner Malafat manages sees one Team row, and no Members', () => {
    const list = rows(profile({ role: 'OWNER', managedInMalafat: true }));
    expect(list.slice(-1)).toEqual(['firm']);
    expect(list).not.toContain('members');
    expect(list).not.toContain('owners');
  });

  it('MUT-2618: whoever had Team or Members before has the one Team row', () => {
    for (const role of ['OWNER', 'BOOKKEEPER', 'SUBMITTER', null] as const)
      for (const owned of [true, false])
        for (const team of [true, false])
          for (const managedInMalafat of [true, false]) {
            const p = profile({ role, owned, team, managedInMalafat } as Partial<HostedProfile>);
            // The two rules as they stood: Team, and the read-only Members section of a Malafat firm
            const hadTeam = role === 'OWNER' || role === 'BOOKKEEPER' || (team && owned);
            const hadMembers = managedInMalafat && role !== 'SUBMITTER';
            expect(rows(p).filter((id) => id === 'firm'), JSON.stringify({ role, owned, team, managedInMalafat })).toHaveLength(hadTeam || hadMembers ? 1 : 0);
          }
  });

  it('hides what the server does not offer', () => {
    expect(rows(profile(), open, me([]))).toEqual(['details', 'owners', 'invoicing', 'categories', 'accounts']);
    expect(rows(profile(), { ...open, invoicing: false })).not.toContain('invoicing');
  });

  it('a lapsed profile has no Categories row', () => {
    expect(rows(profile(), { ...open, writable: false })).not.toContain('categories');
  });

  it('sectionIdsOf drops the Firm row', () => {
    expect(sectionIdsOf(profilePageRows(me(), profile({ owned: false, role: 'OWNER' }), open))).toEqual(['details', 'business']);
  });
});

describe('the Branding row (MUT-1883)', () => {
  const issuing: ProfileSectionGates = { ...open, issuing: true };
  const business = (patch: Partial<HostedProfile> = {}) => profile({ business: true, ...patch } as Partial<HostedProfile>);

  it('follows Business details for a business owner whose issuing answers', () => {
    expect(rows(business(), issuing).slice(0, 4)).toEqual(['details', 'business', 'brand', 'owners']);
  });

  it('is shown to a Malafat firm’s Partners and Bookkeepers, never its Submitters', () => {
    const firm = (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') => business({ owned: false, role, managedInMalafat: true, writerOfRecord: 'MALAFAT' } as Partial<HostedProfile>);
    expect(rows(firm('OWNER'), issuing)).toContain('brand');
    expect(rows(firm('BOOKKEEPER'), issuing)).toContain('brand');
    expect(rows(firm('SUBMITTER'), issuing)).not.toContain('brand');
  });

  it('is hidden while issuing does not answer, on a personal profile, and to an accountant', () => {
    expect(rows(business(), open)).not.toContain('brand');
    expect(rows(profile({ type: 'PERSONAL', business: false } as Partial<HostedProfile>), issuing)).not.toContain('brand');
    expect(rows(business({ owned: false, role: null }), issuing)).not.toContain('brand');
  });
});

describe('markRepeatsName', () => {
  it('hides «شخصي» beside a profile named «شخصي»', () => {
    expect(markRepeatsName('شخصي', 'شخصي')).toBe(true);
    expect(markRepeatsName('Nal', 'Yours')).toBe(false);
  });
});

describe('a firm Malafat syncs has no owner and so no type (null, business: true)', () => {
  const issuing: ProfileSectionGates = { ...open, issuing: true };
  const firm = (role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER') =>
    profile({ type: null, business: true, owned: role === 'OWNER', role, managedInMalafat: true, writerOfRecord: 'MALAFAT' } as Partial<HostedProfile>);

  it('opens Business details and Branding for its Partner, the way a typed business does', () => {
    expect(rows(firm('OWNER'), issuing).slice(0, 3)).toEqual(['details', 'business', 'brand']);
  });

  it('opens Business details for its Bookkeeper, never for a Submitter', () => {
    expect(rows(firm('BOOKKEEPER'), issuing)).toContain('business');
    expect(rows(firm('SUBMITTER'), issuing)).not.toContain('business');
  });

  it('keeps Business details closed on a person’s built-in Personal profile (type null, business: false)', () => {
    const builtIn = profile({ type: null, business: false, isPersonalDefault: true, owned: true } as Partial<HostedProfile>);
    expect(rows(builtIn, issuing)).not.toContain('business');
  });

  it('MUT-2222: Import from file and Export are two sections, each only with its own server flag', () => {
    expect(rows(profile())).not.toContain('import');
    expect(rows(profile())).not.toContain('export');
    expect(rows(profile(), open, me([...ALL, 'contact_import']))).toContain('import');
    expect(rows(profile(), open, me([...ALL, 'contact_import']))).not.toContain('export');
    expect(rows(profile(), open, me([...ALL, 'list_export']))).toContain('export');
    expect(rows(profile({ type: 'PERSONAL' }), open, me([...ALL, 'contact_import', 'list_export']))).not.toContain('export');
  });

});
