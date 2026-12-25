import type { BooksCheckRunRecord } from '../repositories/ports.js';
import type { Rule } from './types.js';

/**
 * MUT-2574: the findings that tell payroll: R15 names an employee with no Form 101, R16 a salary with no payslip. Someone
 * who may not open the client's payroll (payroll/access.ts) gets neither the findings nor their number.
 */
const PAYROLL_RULES: ReadonlySet<Rule> = new Set(['R15', 'R16']);

export const isPayrollFinding = (finding: { rule: Rule }): boolean => PAYROLL_RULES.has(finding.rule);

/** The run with those rules' counts taken out (both are always SUGGESTED). */
export function runWithoutPayroll(run: BooksCheckRunRecord): BooksCheckRunRecord {
  if (!run.counts) return run;
  const byRule = { ...run.counts.byRule };
  let hidden = 0;
  for (const rule of PAYROLL_RULES) {
    hidden += byRule[rule] ?? 0;
    byRule[rule] = 0;
  }
  return { ...run, counts: { ...run.counts, byRule, suggested: run.counts.suggested - hidden } };
}
