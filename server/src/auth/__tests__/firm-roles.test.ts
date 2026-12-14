import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import {
  FIRM_ROLE_MATRIX,
  FIRM_ROLES,
  firmRoleOf,
  narrowByRole,
  ownRowsView,
  roleAllows,
  roleCell,
  roleStoreRefusal,
  SUBMITTER_OWN_WRITES,
  SUBMITTER_REFUSED_WRITES,
  type RoleCell,
} from '../firm-roles.js';
import { principalStoreGuard, STORE_ACCESS, type MethodAccess } from '../store-guard.js';
import { sessionAccessFor, sessionScopesFor, WRITABILITY_MATRIX, type Access } from '../writability.js';

/**
 * MUT-305 (ADR-099 decision 2: D1, D6, O7; `.claude/designs/mut-305-firm-roles.md`). The firm role matrix is the
 * code twin of the brief's table; it narrows the session column, and the route check, the store guard and /v1/me all
 * read it through the one derivation.
 */

const BRIEF = fileURLToPath(new URL('../../../../.claude/designs/firm-books.md', import.meta.url));

function briefMatrix(): Array<{ domain: string; OWNER: string; BOOKKEEPER: string; SUBMITTER: string }> {
  const text = readFileSync(BRIEF, 'utf8');
  const begin = text.indexOf('<!-- firm-role-matrix:begin -->');
  const end = text.indexOf('<!-- firm-role-matrix:end -->');
  expect(begin).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(begin);
  return text
    .slice(begin, end)
    .split('\n')
    .filter((line) => line.startsWith('|') && !line.startsWith('|---') && !line.startsWith('| Domain'))
    .map((line) => {
      const [domain, OWNER, BOOKKEEPER, SUBMITTER] = line.split('|').slice(1, -1).map((cell) => cell.trim());
      return { domain: domain!, OWNER: OWNER!, BOOKKEEPER: BOOKKEEPER!, SUBMITTER: SUBMITTER! };
    });
}

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
/** MUT-960: a team is the owner's `team_access` (carried as `ownerTeamAccess`), Malafat's roster, or an operator firm. */
const FIRM = { ownerUserId: OWNER_ID, personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null, ownerTeamAccess: true };
const MALAFAT_FIRM = { ownerUserId: null, personalOwnerUserId: null, memberSyncAt: new Date('2026-11-12T00:00:00Z') };
const PLAIN = { ownerUserId: OWNER_ID, personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null };
const OPERATOR_FIRM = { ownerUserId: null, personalOwnerUserId: null, profileType: null, memberSyncAt: null };

describe('FIRM_ROLE_MATRIX drift (firm-books-tests.md row 16)', () => {
  it('is the brief’s table between the firm-role-matrix markers, cell by cell and in order', () => {
    expect(FIRM_ROLE_MATRIX.map((r) => ({ domain: r.domain, OWNER: r.OWNER, BOOKKEEPER: r.BOOKKEEPER, SUBMITTER: r.SUBMITTER }))).toEqual(briefMatrix());
  });

  it('has a row for every writability domain, so a new domain can’t escape the roles (R2)', () => {
    const roleDomains = new Set(FIRM_ROLE_MATRIX.map((r) => r.domain));
    for (const row of WRITABILITY_MATRIX) expect(roleDomains.has(row.domain), row.domain).toBe(true);
  });
});

describe('firmRoleOf (R1)', () => {
  it('is the membership’s role on a firm, or on a firm whose members Malafat syncs', () => {
    for (const role of FIRM_ROLES) {
      expect(firmRoleOf(FIRM, role)).toBe(role);
      expect(firmRoleOf(MALAFAT_FIRM, role)).toBe(role);
    }
  });

  it('is null for an OWNER without team features and for an accountant; a BOOKKEEPER or SUBMITTER keeps theirs (MUT-959 D6, overrides firm-books-tests.md row 19)', () => {
    expect(firmRoleOf(PLAIN, 'OWNER')).toBeNull();
    expect(firmRoleOf(PLAIN, 'BOOKKEEPER')).toBe('BOOKKEEPER');
    expect(firmRoleOf(PLAIN, 'SUBMITTER')).toBe('SUBMITTER');
    expect(firmRoleOf(FIRM, null)).toBeNull();
  });

  it('is the membership’s role on an operator firm, which always has its team (MUT-960)', () => {
    for (const role of FIRM_ROLES) expect(firmRoleOf(OPERATOR_FIRM, role)).toBe(role);
  });
});

describe('narrowByRole', () => {
  const cases: Array<[Access, RoleCell, Access]> = [
    ['read-write', 'as session', 'read-write'],
    ['read', 'as session', 'read'],
    ['read-write', 'read-write', 'read-write'],
    ['read', 'read-write', 'read'],
    ['none', 'read-write', 'none'],
    ['read-write', 'read-write + approve', 'read-write'],
    ['read-write', 'read', 'read'],
    ['none', 'read', 'none'],
    ['read-write', 'own', 'read-write'],
    ['read', 'own', 'read'],
    ['read-write', 'none', 'none'],
  ];
  it.each(cases)('%s narrowed by "%s" is %s (a role never widens the profile)', (base, cell, expected) => {
    expect(narrowByRole(base, cell)).toBe(expected);
  });
});

describe('sessionAccessFor / sessionScopesFor with a role (D1, D6)', () => {
  it('a null role is exactly today’s answer, on every domain and profile', () => {
    for (const row of WRITABILITY_MATRIX) {
      for (const writer of [null, 'MALAFAT'] as const) expect(sessionAccessFor(row.domain, writer, null)).toBe(sessionAccessFor(row.domain, writer));
    }
    expect(sessionScopesFor(null, null)).toEqual(sessionScopesFor(null));
    expect(sessionScopesFor('MALAFAT', null)).toEqual(sessionScopesFor('MALAFAT'));
  });

  it('an OWNER on a firm with no Malafat link keeps every session scope (single-owner firms behave as before)', () => {
    expect(sessionScopesFor(null, 'OWNER')).toEqual(sessionScopesFor(null));
  });

  it('a SUBMITTER keeps expenses read-write (own) and customers/projects read; loses client money, summaries, attachments, conversions, capture and issuing', () => {
    const scopes = sessionScopesFor(null, 'SUBMITTER');
    expect(scopes).toEqual(expect.arrayContaining(['expenses:read', 'expenses:write', 'customers:read', 'projects:read']));
    for (const lost of ['customers:write', 'projects:write', 'payments:read', 'payments:write', 'agreements:read', 'attachments:read', 'summaries:read', 'conversions:read', 'conversions:write', 'capture:write', 'issuing:read', 'issuing:write']) {
      expect(scopes, lost).not.toContain(lost);
    }
  });

  it('a BOOKKEEPER issues like an OWNER (R2, Basel 2026-11-29)', () => {
    const scopes = sessionScopesFor(null, 'BOOKKEEPER');
    expect(scopes).toEqual(expect.arrayContaining(['issuing:read', 'issuing:write']));
    expect(scopes).toEqual(expect.arrayContaining(['payments:write', 'expenses:write', 'summaries:read', 'conversions:write']));
  });

  it('on a Malafat-fed firm a role never widens what the profile allows (payments stay read for the OWNER)', () => {
    expect(sessionAccessFor('payments', 'MALAFAT', 'OWNER')).toBe('read');
    expect(sessionAccessFor('payments', 'MALAFAT', 'SUBMITTER')).toBe('none');
  });

  it('every scope a role holds is exactly what its access map grants (/v1/me, requireScope and the guard agree, row 18)', () => {
    for (const role of FIRM_ROLES) {
      for (const writer of [null, 'MALAFAT'] as const) {
        const held = new Set(sessionScopesFor(writer, role));
        for (const row of WRITABILITY_MATRIX) {
          const access = sessionAccessFor(row.domain, writer, role);
          for (const scope of row.scopes) {
            const granted = access === 'read-write' || (access === 'read' && scope.endsWith(':read'));
            expect(held.has(scope as never), `${role} ${writer} ${scope}`).toBe(granted);
          }
        }
      }
    }
  });
});

describe('roleAllows (route-level reads of the same table)', () => {
  it('members: OWNER and BOOKKEEPER read, SUBMITTER none; only the OWNER writes', () => {
    expect(roleAllows('OWNER', 'members', 'write')).toBe(true);
    expect(roleAllows('BOOKKEEPER', 'members', 'read')).toBe(true);
    expect(roleAllows('BOOKKEEPER', 'members', 'write')).toBe(false);
    expect(roleAllows('SUBMITTER', 'members', 'read')).toBe(false);
  });

  it('a null role (roles don’t apply) allows everything the session already had', () => {
    expect(roleAllows(null, 'members', 'read')).toBe(true);
    expect(roleAllows(null, 'members', 'write')).toBe(true);
  });
});

describe('SUBMITTER_OWN_WRITES (§2.4)', () => {
  const expenseWrites = Object.entries(STORE_ACCESS).flatMap(([repo, methods]) =>
    Object.entries(methods as Record<string, MethodAccess>)
      .filter(([, access]) => typeof access === 'object' && 'write' in access && access.write === 'expenses')
      .map(([method]) => `${repo}.${method}`),
  );

  it('every expenses write method is classified for a submitter, allowed or refused, and none is both', () => {
    for (const m of expenseWrites) expect(SUBMITTER_OWN_WRITES.has(m) !== SUBMITTER_REFUSED_WRITES.has(m), m).toBe(true);
    for (const m of [...SUBMITTER_OWN_WRITES, ...SUBMITTER_REFUSED_WRITES]) expect(expenseWrites, m).toContain(m);
  });

  it('refuses the firm-wide tagging data and moves', () => {
    for (const m of ['expenseGroups.create', 'expenseGroups.setOverride', 'expenses.moveToProfile', 'expenseReceipts.moveToProfile', 'vendors.removeIfUnused']) {
      expect(SUBMITTER_REFUSED_WRITES.has(m), m).toBe(true);
    }
  });

  it('allows recording their own expenses and receipts, the vendor a name resolves to, the lazy category seed and category edits (MUT-964)', () => {
    for (const m of ['expenses.create', 'expenses.update', 'expenses.softDelete', 'expenseReceipts.create', 'expenseReceipts.fileAsExpense', 'inboxEntries.fileAsExpense', 'vendors.resolve', 'expenseCategories.seed', 'expenseCategories.create', 'expenseCategories.update']) {
      expect(SUBMITTER_OWN_WRITES.has(m), m).toBe(true);
    }
  });
});

describe('roleStoreRefusal and the role-aware store guard', () => {
  const codeOf = (fn: () => void): string | null => {
    try {
      fn();
      return null;
    } catch (err) {
      return err instanceof ApiError ? err.code : 'THREW';
    }
  };
  const submitter = principalStoreGuard('session', null, { role: 'SUBMITTER', userId: 'u-omar' });
  const bookkeeper = principalStoreGuard('session', null, { role: 'BOOKKEEPER', userId: 'u-lina' });
  const plain = principalStoreGuard('session', null);

  it('refuses a SUBMITTER’s payments read and write and a group write with ROLE_NOT_PERMITTED, naming domain and role', () => {
    expect(codeOf(() => submitter.assertCanCall('payments', 'create'))).toBe('ROLE_NOT_PERMITTED');
    expect(codeOf(() => submitter.assertCanCall('expenseGroups', 'create'))).toBe('ROLE_NOT_PERMITTED');
    const refusal = roleStoreRefusal('SUBMITTER', null, 'expenseGroups', 'create', { write: 'expenses' });
    expect(refusal?.details).toEqual({ domain: 'expenses', role: 'SUBMITTER' });
  });

  it('lets a SUBMITTER create and change their expenses and read tagging data', () => {
    for (const [repo, method] of [['expenses', 'create'], ['expenses', 'update'], ['expenses', 'list'], ['expenseCategories', 'list'], ['expenseCategories', 'create'], ['expenseCategories', 'update'], ['vendors', 'search'], ['expenseReceipts', 'create']] as const) {
      expect(codeOf(() => submitter.assertCanCall(repo, method)), `${repo}.${method}`).toBeNull();
    }
  });

  it('lets a BOOKKEEPER do everything on expenses, payments and issuing', () => {
    for (const [repo, method] of [['expenseGroups', 'create'], ['expenseCategories', 'create'], ['payments', 'create']] as const) {
      expect(codeOf(() => bookkeeper.assertCanCall(repo, method)), `${repo}.${method}`).toBeNull();
    }
    const issuingWrite = Object.entries(STORE_ACCESS.issuing).find(([, a]) => typeof a === 'object' && 'write' in a)![0];
    expect(codeOf(() => bookkeeper.assertCanCall('issuing', issuingWrite))).toBeNull();
    expect(codeOf(() => submitter.assertCanCall('issuing', issuingWrite))).toBe('ROLE_NOT_PERMITTED');
  });

  it('a guard without a role is today’s guard (no narrowing)', () => {
    expect(plain.narrow).toBeUndefined();
    expect(bookkeeper.narrow).toBeUndefined();
    expect(codeOf(() => plain.assertCanCall('expenseGroups', 'create'))).toBeNull();
  });

  it('a profile refusal wins over a role refusal (READ_ONLY_PROFILE on a Malafat-fed firm, §2.6)', () => {
    const guard = principalStoreGuard('session', 'MALAFAT', { role: 'SUBMITTER', userId: 'u-omar' });
    expect(codeOf(() => guard.assertCanCall('payments', 'create'))).toBe('READ_ONLY_PROFILE');
  });
});

describe('ownRowsView (O7: the narrowing a SUBMITTER’s reads and writes get)', () => {
  const view = ownRowsView('u-omar');
  const OWN = { createdByUserId: 'u-omar' };
  const UPLOADED = { uploadedByUserId: 'u-omar' };

  it('narrows expense list, totals and getById', () => {
    expect(view('expenses', 'list', ['org', { currency: 'ILS' }, { limit: 5, cursor: null }])).toEqual(['org', { currency: 'ILS', ...OWN }, { limit: 5, cursor: null }]);
    expect(view('expenses', 'totalsByCurrency', ['org', {}])).toEqual(['org', OWN]);
    // MUT-1990: the Suppliers list counts a submitter's own rows only.
    expect(view('expenses', 'supplierSummaries', ['org', {}, { limit: 5 }])).toEqual(['org', OWN, { limit: 5 }]);
    expect(view('expenses', 'getById', ['org', 'e1'])).toEqual(['org', 'e1', OWN]);
    expect(view('expenses', 'getById', ['org', 'e1', { withReceipt: true }])).toEqual(['org', 'e1', { withReceipt: true, ...OWN }]);
  });

  it('scopes the two expense writes', () => {
    const at = new Date();
    expect(view('expenses', 'update', ['org', 'e1', 3, { title: 'x' }, at])).toEqual(['org', 'e1', 3, { title: 'x' }, at, OWN]);
    expect(view('expenses', 'softDelete', ['org', 'e1', at, 'unlink'])).toEqual(['org', 'e1', at, 'unlink', OWN]);
  });

  it('narrows the receipts library, a receipt and the filing counts', () => {
    const at = new Date();
    expect(view('expenseReceipts', 'list', ['org', { filingStatus: 'TO_REVIEW' }, { limit: 5, cursor: null }])).toEqual(['org', { filingStatus: 'TO_REVIEW', ...UPLOADED }, { limit: 5, cursor: null }]);
    expect(view('expenseReceipts', 'getById', ['org', 'r1'])).toEqual(['org', 'r1', UPLOADED]);
    expect(view('expenseReceipts', 'countByFilingStatus', ['org'])).toEqual(['org', UPLOADED]);
    // The upload cap counts the profile's pending uploads, whoever started them: a limit, not a view.
    expect(view('expenseReceipts', 'countPendingSince', ['org', at])).toEqual(['org', at]);
  });

  it('leaves every other call as given', () => {
    expect(view('expenseCategories', 'list', ['org', {}])).toEqual(['org', {}]);
    expect(view('expenses', 'create', [{ title: 'x' }, 'at'])).toEqual([{ title: 'x' }, 'at']);
  });

  it('is the guard’s narrow for a SUBMITTER', () => {
    const guard = principalStoreGuard('session', null, { role: 'SUBMITTER', userId: 'u-omar' });
    expect(guard.narrow?.('expenses', 'getById', ['org', 'e1'])).toEqual(['org', 'e1', OWN]);
  });

  it('roleCell reads the table', () => {
    expect(roleCell('expenses', 'SUBMITTER')).toBe('own');
    expect(roleCell('summaries', 'SUBMITTER')).toBe('none');
    expect(roleCell('payments', 'BOOKKEEPER')).toBe('as session');
  });
});
