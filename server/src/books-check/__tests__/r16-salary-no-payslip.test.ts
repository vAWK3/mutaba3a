import { describe, expect, it } from 'vitest';
import { runBooksCheck } from '../engine.js';
import { expense, snapshot } from '../__fixtures__/build.js';
import { r16Findings } from '../rules/r16-salary-no-payslip.js';

/** MUT-1575 (R16, ADR-561): a Salaries expense no payslip proves asks for one; R4 stands aside for it. */

describe('R16: a Salaries expense with no payslip', () => {
  const salary = expense({ id: 'salary-1', occurredOn: '2026-11-28', amountMinor: 725000n });
  const rent = expense({ id: 'rent-1', occurredOn: '2026-11-28', amountMinor: 300000n });

  it('is one SUGGESTED finding per expense, with the expense and its month, and nothing for an expense the store did not name', () => {
    const findings = r16Findings([salary, rent], new Set(['salary-1']));
    expect(findings).toEqual([
      { rule: 'R16', confidence: 'SUGGESTED', subjectKey: 'R16:e:salary-1', subjectOn: '2026-11-28', refs: { receiptIds: [], expenseIds: ['salary-1'], candidates: [] }, action: 'ADD_PAYSLIP', actionArgs: { expenseId: 'salary-1', month: '2026-11' } },
    ]);
    expect(r16Findings([salary], new Set())).toEqual([]);
  });

  it('a bill payment\'s posted expense is left out (the bill is its record)', () => {
    expect(r16Findings([{ ...salary, billPosted: true }], new Set(['salary-1']))).toEqual([]);
  });

  it('R4 does not list it too: R16 is the one reminder, while another expense without a receipt still is an R4', () => {
    const base = snapshot({ expenses: [salary, rent] });
    const { findings } = runBooksCheck({ ...base, salaryNoPayslipIds: new Set(['salary-1']) });
    expect(findings.filter((f) => f.rule === 'R16').map((f) => f.subjectKey)).toEqual(['R16:e:salary-1']);
    expect(findings.filter((f) => f.rule === 'R4').map((f) => f.subjectKey)).toEqual(['R4:e:rent-1']);
    // Without the payroll read (PAYROLL off) R4 keeps both and there is no R16.
    const off = runBooksCheck(base).findings;
    expect(off.filter((f) => f.rule === 'R16')).toEqual([]);
    expect(off.filter((f) => f.rule === 'R4')).toHaveLength(2);
  });

  it('a dismissal holds until the expense changes', () => {
    const base = snapshot({ expenses: [salary] });
    const first = runBooksCheck({ ...base, salaryNoPayslipIds: new Set(['salary-1']) }).findings.find((f) => f.rule === 'R16')!;
    const dismissed = { ...base, salaryNoPayslipIds: new Set(['salary-1']), dismissals: new Map([[first.subjectKey, first.dataFingerprint]]) };
    expect(runBooksCheck(dismissed).findings.filter((f) => f.rule === 'R16')).toEqual([]);
    const edited = { ...dismissed, expenses: [{ ...salary, version: salary.version + 1 }] };
    expect(runBooksCheck(edited).findings.filter((f) => f.rule === 'R16')).toHaveLength(1);
  });
});
