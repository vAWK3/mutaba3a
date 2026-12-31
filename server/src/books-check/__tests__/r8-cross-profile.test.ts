import { describe, expect, it } from 'vitest';
import { countsOf, runBooksCheck } from '../engine.js';
import { expense, receipt, sha, snapshot } from '../__fixtures__/build.js';
import { FIX_ALL_RULES } from '../apply.js';
import { ENGINE_VERSION, RULES, type Finding, type SnapSibling, type Snapshot } from '../types.js';

/**
 * MUT-1364 (epic MUT-1362, ADR-502): R8, the same file or the same purchase in two of the person's own profiles. The
 * engine reads only what the snapshot's `siblings` carry (siblings.ts decides who they are; tested in the route tests).
 */
const r8 = (s: Snapshot): Finding[] => runBooksCheck(s).findings.filter((f) => f.rule === 'R8');
const FILE = sha('shufersal-2026-11-20.jpg');

const sibling = (profileId: string, parts: Partial<Omit<SnapSibling, 'profileId'>> = {}): SnapSibling => ({ profileId, receipts: parts.receipts ?? [], expenses: parts.expenses ?? [] });

describe('MUT-1364 R8: the rule is registered', () => {
  it('ENGINE_VERSION 11 (MUT-2560: R27; MUT-2819: R6 with pictures, R7 and the note), R8 between R7 and R9, never in Fix all', () => {
    expect(ENGINE_VERSION).toBe(11);
    expect(RULES.indexOf('R8')).toBe(RULES.indexOf('R7') + 1);
    expect(FIX_ALL_RULES.has('R8')).toBe(false);
    expect(countsOf([]).byRule.R8).toBe(0);
  });
});

describe('MUT-1364 R8: the same file in two profiles (EXACT)', () => {
  const here = receipt({ id: 'r-here', contentSha256: FILE, date: '2026-11-20' });
  const there = receipt({ id: 'r-there', contentSha256: FILE });

  it('pairs them under one key with the ids sorted, naming only this side in refs', () => {
    const [f, ...rest] = r8(snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [there] })] }));
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      confidence: 'EXACT',
      subjectKey: 'R8:r:r-here:r:r-there',
      subjectOn: '2026-11-20',
      action: 'KEEP_ONE_OF_PAIR',
      refs: { receiptIds: ['r-here'], expenseIds: [], candidates: [] },
      actionArgs: { otherProfileId: 'org-b', thisReceiptId: 'r-here', otherReceiptId: 'r-there' },
    });
  });

  it('the other profile’s run emits the same key and the same fingerprint', () => {
    const a = r8(snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [there] })] }))[0]!;
    const b = r8(snapshot({ receipts: [there], siblings: [sibling('org-a', { receipts: [here] })] }))[0]!;
    expect(b.subjectKey).toBe(a.subjectKey);
    expect(b.dataFingerprint).toBe(a.dataFingerprint);
  });

  it('a change on either side moves the fingerprint, so a dismissal re-opens', () => {
    const base = r8(snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [there] })] }))[0]!;
    const theirsMoved = r8(snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [{ ...there, version: 2 }] })] }))[0]!;
    const mineMoved = r8(snapshot({ receipts: [{ ...here, version: 2 }], siblings: [sibling('org-b', { receipts: [there] })] }))[0]!;
    expect(new Set([base.dataFingerprint, theirsMoved.dataFingerprint, mineMoved.dataFingerprint]).size).toBe(3);
    const dismissed = snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [there] })], dismissals: new Map([[base.subjectKey, base.dataFingerprint]]) });
    expect(r8(dismissed)).toEqual([]);
    expect(runBooksCheck(dismissed).suppressed).toBe(1);
    expect(r8({ ...dismissed, siblings: [sibling('org-b', { receipts: [{ ...there, version: 2 }] })] })).toHaveLength(1);
  });

  it('nothing with no sibling, a different file, or a file with no hash yet', () => {
    expect(r8(snapshot({ receipts: [here] }))).toEqual([]);
    expect(r8(snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [{ ...there, contentSha256: sha('other') }] })] }))).toEqual([]);
    expect(r8(snapshot({ receipts: [{ ...here, contentSha256: null }], siblings: [sibling('org-b', { receipts: [{ ...there, contentSha256: null }] })] }))).toEqual([]);
  });

  it('never a receipt filed to a bill, on either side', () => {
    expect(r8(snapshot({ receipts: [{ ...here, billId: 'b-1', filingStatus: 'FILED' }], siblings: [sibling('org-b', { receipts: [there] })] }))).toEqual([]);
    expect(r8(snapshot({ receipts: [here], siblings: [sibling('org-b', { receipts: [{ ...there, billId: 'b-2', filingStatus: 'FILED' }] })] }))).toEqual([]);
  });

  it('R1 goes first: a copy inside this profile is not paired again, only the one R1 keeps', () => {
    const older = receipt({ id: 'r-here-old', contentSha256: FILE, createdAt: '2026-11-01T10:00:00.000Z' });
    const findings = runBooksCheck(snapshot({ receipts: [older, here], siblings: [sibling('org-b', { receipts: [there] })] })).findings;
    expect(findings.filter((f) => f.rule === 'R1')).toHaveLength(1);
    expect(findings.filter((f) => f.rule === 'R8').map((f) => f.actionArgs.thisReceiptId)).toEqual(['r-here-old']);
  });

  it('three profiles holding one file: one pair per other profile', () => {
    const third = receipt({ id: 'r-third', contentSha256: FILE });
    const keys = r8(snapshot({ receipts: [here], siblings: [sibling('org-c', { receipts: [third] }), sibling('org-b', { receipts: [there] })] })).map((f) => f.subjectKey);
    expect(keys).toEqual(['R8:r:r-here:r:r-there', 'R8:r:r-here:r:r-third']);
  });
});

describe('MUT-1364 R8: the same purchase in two profiles (SUGGESTED)', () => {
  const mine = expense({ id: 'e-here', occurredOn: '2026-11-20', amountMinor: 4500n, vendor: 'Shufersal Deal' });
  const theirs = expense({ id: 'e-there', occurredOn: '2026-11-22', amountMinor: 4500n, vendor: 'Shufersal Deal' });

  it('same currency and amount, ≤ 3 days apart, a similar vendor', () => {
    const [f, ...rest] = r8(snapshot({ expenses: [mine], siblings: [sibling('org-b', { expenses: [theirs] })] }));
    expect(rest).toEqual([]);
    expect(f).toMatchObject({ confidence: 'SUGGESTED', subjectKey: 'R8:e:e-here:e:e-there', subjectOn: '2026-11-20', refs: { expenseIds: ['e-here'], receiptIds: [] }, actionArgs: { otherProfileId: 'org-b', thisExpenseId: 'e-here', otherExpenseId: 'e-there' } });
  });

  it('a date before this one counts the same as one after it', () => {
    expect(r8(snapshot({ expenses: [mine], siblings: [sibling('org-b', { expenses: [{ ...theirs, occurredOn: '2026-11-17' }] })] }))).toHaveLength(1);
    expect(r8(snapshot({ expenses: [mine], siblings: [sibling('org-b', { expenses: [{ ...theirs, occurredOn: '2026-11-16' }] })] }))).toEqual([]);
  });

  it('never across currencies, other amounts, different vendors, or more than 3 days', () => {
    const none = (other: typeof theirs) => expect(r8(snapshot({ expenses: [mine], siblings: [sibling('org-b', { expenses: [other] })] }))).toEqual([]);
    none({ ...theirs, currency: 'USD' });
    none({ ...theirs, amountMinor: 4501n });
    none({ ...theirs, vendor: 'Office Depot' });
    none({ ...theirs, occurredOn: '2026-11-24' });
  });

  it('never an expense a bill posted, and never a pair that both carry receipts', () => {
    expect(r8(snapshot({ expenses: [{ ...mine, billPosted: true }], siblings: [sibling('org-b', { expenses: [theirs] })] }))).toEqual([]);
    expect(r8(snapshot({ expenses: [mine], siblings: [sibling('org-b', { expenses: [{ ...theirs, billPosted: true }] })] }))).toEqual([]);
    expect(r8(snapshot({ expenses: [{ ...mine, receiptIds: ['r-1'] }], siblings: [sibling('org-b', { expenses: [{ ...theirs, receiptIds: ['r-2'] }] })] }))).toEqual([]);
    expect(r8(snapshot({ expenses: [{ ...mine, receiptIds: ['r-1'] }], siblings: [sibling('org-b', { expenses: [theirs] })] }))).toHaveLength(1);
  });

  it('dropped when the two are the expenses an R8 file pair is filed onto (the file pair covers them)', () => {
    const filedHere = receipt({ id: 'r-here', contentSha256: FILE, filingStatus: 'FILED', expenseId: 'e-here' });
    const filedThere = receipt({ id: 'r-there', contentSha256: FILE, filingStatus: 'FILED', expenseId: 'e-there' });
    const findings = r8(snapshot({ receipts: [filedHere], expenses: [{ ...mine, receiptIds: [] }], siblings: [sibling('org-b', { receipts: [filedThere], expenses: [theirs] })] }));
    expect(findings.map((f) => f.subjectKey)).toEqual(['R8:r:r-here:r:r-there']);
  });

  it('is deterministic whatever order the rows and siblings come in', () => {
    const other = expense({ id: 'e-there-2', occurredOn: '2026-11-21', amountMinor: 4500n, vendor: 'Shufersal Deal' });
    const third = { ...other, id: 'e-third' };
    const a = runBooksCheck(snapshot({ expenses: [mine], siblings: [sibling('org-b', { expenses: [theirs, other] }), sibling('org-c', { expenses: [third] })] }));
    const b = runBooksCheck(snapshot({ expenses: [mine], siblings: [sibling('org-c', { expenses: [third] }), sibling('org-b', { expenses: [other, theirs] })] }));
    expect(a.findings.filter((f) => f.rule === 'R8')).toHaveLength(3);
    expect(b).toEqual(a);
  });
});
