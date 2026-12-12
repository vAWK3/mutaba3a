import { describe, expect, it } from 'vitest';
import { snapshot } from '../__fixtures__/build.js';
import { countsOf, runBooksCheck } from '../engine.js';
import { r14Findings } from '../rules/r14-written-off-invoiced.js';
import { snapshotFromRows } from '../snapshot.js';
import type { SnapWrittenOff } from '../types.js';

/** MUT-1662 (ADR-537): R14, an owed item written off while a tax invoice stands for it. */

const W = (over: Partial<SnapWrittenOff> = {}): SnapWrittenOff => ({ id: 'w-1', version: 3, currency: 'ILS', amountMinor: 250_000n, writtenOffOn: '2026-12-01', taxInvoiceNumber: 1038, customerName: 'Nadi Design', ...over });

describe('R14 written off with a tax invoice', () => {
  it('finds one SUGGESTED finding per item, dated the day of the write-off, that opens the item', () => {
    expect(r14Findings([W()])).toEqual([
      expect.objectContaining({ rule: 'R14', confidence: 'SUGGESTED', subjectKey: 'R14:w:w-1', subjectOn: '2026-12-01', action: 'OPEN_WRITTEN_OFF', actionArgs: { receivableId: 'w-1', amountMinor: '250000', currency: 'ILS', writtenOffOn: '2026-12-01', taxInvoiceNumber: 1038, customerName: 'Nadi Design' } }),
    ]);
  });

  it('runs in the engine, counts under R14, and holds a dismissal', () => {
    const { findings } = runBooksCheck(snapshot({ writtenOff: [W(), W({ id: 'w-2', taxInvoiceNumber: 1043 })] }));
    expect(findings.filter((f) => f.rule === 'R14').map((f) => f.subjectKey)).toEqual(['R14:w:w-1', 'R14:w:w-2']);
    expect(countsOf(findings).byRule.R14).toBe(2);
    const first = findings.find((f) => f.subjectKey === 'R14:w:w-1')!;
    const held = runBooksCheck(snapshot({ writtenOff: [W()], dismissals: new Map([[first.subjectKey, first.dataFingerprint]]) }));
    expect(held.findings.filter((f) => f.rule === 'R14')).toEqual([]);
    expect(held.suppressed).toBe(1);
  });

  it('finds nothing without written-off rows (the flag off, or none written off)', () => {
    expect(runBooksCheck(snapshot({})).findings.filter((f) => f.rule === 'R14')).toEqual([]);
  });

  it('the snapshot carries the rows as the engine reads them', () => {
    const org = { id: 'o', profileType: 'BUSINESS', personalOwnerUserId: null } as never;
    const snap = snapshotFromRows(org, { receipts: [], expenses: [], conversions: [], vendors: [], bills: [], writtenOff: [{ id: 'w-1', version: 3, currency: 'ILS', writtenOffMinor: 250_000n, writtenOffOn: '2026-12-01', taxInvoiceNumber: 1038, customerName: 'Nadi Design' }] }, '2026-12-03', []);
    expect(snap.writtenOff).toEqual([W()]);
  });
});
