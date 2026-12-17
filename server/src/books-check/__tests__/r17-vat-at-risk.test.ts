import { describe, expect, it } from 'vitest';
import { countsOf, runBooksCheck } from '../engine.js';
import { expense, snapshot } from '../__fixtures__/build.js';
import { r17Findings } from '../rules/r17-vat-at-risk.js';
import type { VatAtRisk } from '../../expenses/vat-at-risk.js';

/** MUT-1795 (R17, ADR-635): VAT at risk, one finding per profile and VAT period. */

const risk = (over: Partial<VatAtRisk> = {}): VatAtRisk => ({
  state: 'OK',
  period: { key: '2026-M11', start: '2026-11-01', end: '2026-11-30' },
  count: 2,
  expenseIds: ['e-1', 'e-2'],
  vatMinor: 3600n,
  recordedMinor: 1800n,
  estimatedMinor: 1800n,
  unknownCount: 0,
  fx: [],
  ...over,
});

const r17Of = (findings: ReturnType<typeof runBooksCheck>['findings']) => findings.filter((f) => f.rule === 'R17');

describe('R17: VAT at risk', () => {
  it('is one SUGGESTED finding for the period, naming the counted expenses, opening Needs receipt for the period', () => {
    const [f] = r17Findings({ vatAtRisk: risk() });
    expect(f).toMatchObject({
      rule: 'R17',
      confidence: 'SUGGESTED',
      subjectKey: 'R17:p:2026-M11',
      subjectOn: '2026-11-30',
      refs: { receiptIds: [], expenseIds: ['e-1', 'e-2'], candidates: [] },
      action: 'OPEN_NEEDS_RECEIPT',
      actionArgs: { periodKey: '2026-M11', from: '2026-11-01', to: '2026-11-30' },
    });
  });

  it('none at count 0, when off, when not registered or with no period; RATE_MISSING still raises it', () => {
    expect(r17Findings({ vatAtRisk: risk({ count: 0, expenseIds: [] }) })).toEqual([]);
    expect(r17Findings({ vatAtRisk: null })).toEqual([]);
    expect(r17Findings({})).toEqual([]);
    expect(r17Findings({ vatAtRisk: risk({ state: 'NOT_REGISTERED', period: null, count: 0 }) })).toEqual([]);
    expect(r17Findings({ vatAtRisk: risk({ state: 'NO_PERIOD', period: null, count: 0 }) })).toEqual([]);
    expect(r17Findings({ vatAtRisk: risk({ state: 'RATE_MISSING', vatMinor: null, recordedMinor: null, estimatedMinor: null }) })).toHaveLength(1);
  });

  it('runs in the engine and is counted under R17', () => {
    const { findings } = runBooksCheck({ ...snapshot({}), vatAtRisk: risk() });
    expect(r17Of(findings)).toHaveLength(1);
    expect(countsOf(findings).byRule.R17).toBe(1);
  });

  it('Later (a dismissal) holds while the same expenses are counted, even when one is edited', () => {
    const base = { ...snapshot({ expenses: [expense({ id: 'e-1', occurredOn: '2026-11-05', amountMinor: 11800n }), expense({ id: 'e-2', occurredOn: '2026-11-06', amountMinor: 11800n })] }), vatAtRisk: risk() };
    const first = r17Of(runBooksCheck(base).findings)[0]!;
    const dismissed = { ...base, dismissals: new Map([[first.subjectKey, first.dataFingerprint]]) };
    expect(r17Of(runBooksCheck(dismissed).findings)).toEqual([]);
    const edited = { ...dismissed, expenses: dismissed.expenses.map((e) => ({ ...e, version: e.version + 1 })) };
    expect(r17Of(runBooksCheck(edited).findings)).toEqual([]);
  });

  it('re-opens when an expense joins', () => {
    const base = { ...snapshot({}), vatAtRisk: risk() };
    const first = r17Of(runBooksCheck(base).findings)[0]!;
    const joined = { ...base, dismissals: new Map([[first.subjectKey, first.dataFingerprint]]), vatAtRisk: risk({ count: 3, expenseIds: ['e-1', 'e-2', 'e-3'] }) };
    expect(r17Of(runBooksCheck(joined).findings)).toHaveLength(1);
  });

  it('a new period is a new subject: the last period\'s dismissal does not hide it', () => {
    const base = { ...snapshot({}), vatAtRisk: risk() };
    const first = r17Of(runBooksCheck(base).findings)[0]!;
    const next = { ...base, dismissals: new Map([[first.subjectKey, first.dataFingerprint]]), vatAtRisk: risk({ period: { key: '2026-M12', start: '2026-12-01', end: '2026-12-31' } }) };
    expect(r17Of(runBooksCheck(next).findings).map((f) => f.subjectKey)).toEqual(['R17:p:2026-M12']);
  });
});
