import { describe, expect, it } from 'vitest';
import { countsOf, runBooksCheck } from '../engine.js';
import { snapshot } from '../__fixtures__/build.js';
import { snapshotFromRows } from '../snapshot.js';
import { r9Findings } from '../rules/r9-tax-identity.js';

/** MUT-1409 (epic MUT-1400): R9, a business profile whose business type is Later or unasked. */
describe('R9 tax identity missing', () => {
  it('finds one SUGGESTED finding on a business profile with the type open, whose fix opens Business details', () => {
    const { findings } = runBooksCheck(snapshot({ business: true, taxIdentityOpen: true }));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ rule: 'R9', confidence: 'SUGGESTED', subjectKey: 'R9:tax-identity', action: 'OPEN_BUSINESS_DETAILS', subjectOn: null });
  });

  it('finds nothing once the profile answered, on a personal profile, or with the flag off (the snapshot says closed)', () => {
    expect(runBooksCheck(snapshot({ business: true, taxIdentityOpen: false })).findings).toEqual([]);
    expect(r9Findings({ business: false, taxIdentityOpen: true })).toEqual([]);
  });

  it('is held by a dismissal at its own fingerprint, and counted in the run', () => {
    const open = runBooksCheck(snapshot({ taxIdentityOpen: true }));
    const dismissed = runBooksCheck(snapshot({ taxIdentityOpen: true, dismissals: new Map([[open.findings[0]!.subjectKey, open.findings[0]!.dataFingerprint]]) }));
    expect(dismissed.findings).toEqual([]);
    expect(dismissed.suppressed).toBe(1);
    expect(countsOf(open.findings).byRule.R9).toBe(1);
  });

  it('is part of the snapshot the run layer builds (default closed)', () => {
    const org = { id: 'o1', type: 'BUSINESS', timezone: 'Asia/Jerusalem' } as never;
    const rows = { receipts: [], expenses: [], conversions: [], vendors: [], writtenOff: [] } as never;
    expect(snapshotFromRows(org, rows, '2026-12-08', []).taxIdentityOpen).toBe(false);
    expect(snapshotFromRows(org, rows, '2026-12-08', [], true).taxIdentityOpen).toBe(true);
  });
});
