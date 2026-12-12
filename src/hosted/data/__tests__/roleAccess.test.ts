import { describe, expect, it } from 'vitest';
import { DESTINATIONS } from '../../shell/destinations';
import { destinationsFor, isSubmitter, mayExportRecords, mayManageMembers, mayMoveReceiptsFrom, mayOpenPath, maySeeExpenseGroups, maySeeTeamPage, maySeeMembers, roleLandingPath } from '../roleAccess';
import { profile } from '../../__tests__/harness';

/**
 * MUT-305 (ADR-099 decision 2; firm-books plan DR2, approved 2026-10-19): the portal hides what a firm role can't do.
 * The server decides (`role` and `access` on GET /v1/me); these rules only read them. A null role is every profile
 * where roles don't apply, and nothing changes there.
 */
const submitter = profile({ firm: true, role: 'SUBMITTER' });
const bookkeeper = profile({ firm: true, role: 'BOOKKEEPER' });
const owner = profile({ firm: true, role: 'OWNER' });
const plain = profile();
const ALL = DESTINATIONS.map((d) => d.key);

describe('isSubmitter', () => {
  it('is the SUBMITTER role only', () => {
    expect(isSubmitter(submitter)).toBe(true);
    for (const p of [bookkeeper, owner, plain]) expect(isSubmitter(p)).toBe(false);
  });
});

describe('destinationsFor (DR2: a submitter’s nav is Expenses only)', () => {
  it('gives a submitter Expenses alone', () => {
    expect(destinationsFor(submitter).map((d) => d.key)).toEqual(['expenses']);
  });

  it('gives every other profile the four; Firm is in the chip sheet, not the pill (MUT-1430)', () => {
    for (const p of [plain, bookkeeper, owner]) expect(destinationsFor(p).map((d) => d.key)).toEqual(ALL);
    expect(ALL).toEqual(['home', 'income', 'expenses', 'customers']);
  });

  it('only an owner manages members; an owner and a bookkeeper see the Firm page', () => {
    expect([submitter, bookkeeper, owner, plain].map(mayManageMembers)).toEqual([false, false, true, false]);
    expect([submitter, bookkeeper, owner, plain].map(maySeeTeamPage)).toEqual([false, true, true, false]);
  });

  it('MUT-961: a Business owner with team access has the Team page where no role applies; without it, or as a co-owner who did not create it, not', () => {
    expect(maySeeTeamPage(profile({ role: null, team: true, owned: true }))).toBe(true);
    expect(maySeeTeamPage(profile({ role: null, team: false, owned: true }))).toBe(false);
    expect(maySeeTeamPage(profile({ role: null, team: true, owned: false }))).toBe(false);
  });
});

describe('mayOpenPath and roleLandingPath (DR2: the profile opens on Expenses)', () => {
  const id = submitter.id;

  it('lets a submitter open Expenses, its Receipts, the You page and a profile settings page (MUT-1657)', () => {
    for (const path of [`/p/${id}/expenses`, `/p/${id}/expenses/receipts`, `/p/${id}/expenses/receipts/r-1`, `/p/${id}/you`, `/p/${id}/you/account`, `/p/${id}/profiles/${id}`, `/p/${id}/profiles/${id}/details`]) {
      expect(mayOpenPath(submitter, path), path).toBe(true);
    }
  });

  it('keeps a submitter off home, client money, conversions, documents, reports and groups', () => {
    for (const path of [`/p/${id}`, `/p/${id}/`, `/p/${id}/owed`, `/p/${id}/receivables`, `/p/${id}/payments`, `/p/${id}/clients`, `/p/${id}/clients/c-1`, `/p/${id}/conversions`, `/p/${id}/documents`, `/p/${id}/reports`, `/p/${id}/expenses/groups`, `/p/${id}/expenses/groups/g-1`]) {
      expect(mayOpenPath(submitter, path), path).toBe(false);
    }
  });

  it('opens every page for every other role', () => {
    for (const p of [bookkeeper, owner, plain]) {
      for (const path of [`/p/${p.id}`, `/p/${p.id}/owed`, `/p/${p.id}/payments`, `/p/${p.id}/expenses/groups`, `/p/${p.id}/reports`]) expect(mayOpenPath(p, path), path).toBe(true);
    }
  });

  it('lands a submitter on the profile’s Expenses', () => {
    expect(roleLandingPath(submitter)).toBe(`/p/${id}/expenses`);
  });
});

describe('the firm actions a role keeps', () => {
  it('a submitter sees no groups, moves no receipts, lists no members and takes no records file', () => {
    expect(maySeeExpenseGroups(submitter)).toBe(false);
    expect(mayMoveReceiptsFrom(submitter)).toBe(false);
    expect(maySeeMembers(submitter)).toBe(false);
    expect(mayExportRecords(submitter)).toBe(false);
  });

  it('an owner and a bookkeeper keep all of them (R6: a bookkeeper exports too)', () => {
    for (const p of [owner, bookkeeper, plain]) {
      expect(maySeeExpenseGroups(p)).toBe(true);
      expect(mayMoveReceiptsFrom(p)).toBe(true);
      expect(maySeeMembers(p)).toBe(true);
      expect(mayExportRecords(p)).toBe(true);
    }
  });
});
