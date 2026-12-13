import type { IsoDate } from '../../dates.js';
import type { SnapForm101Missing } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R15 (MUT-1903, epic MUT-1884; rule ב.3.א): an employee works in the current tax year and has no accepted Form 101 for
 * it, so the form counts as defective (maximum tax deduction). One SUGGESTED finding per employee and year, from the
 * later of the year's start and the employee's start day; its fix opens the employee's Form 101. A status only when wrong:
 * the finding goes once a version is accepted. Names no record, so its fingerprint is the empty list.
 */
export function r15Findings(missing: readonly SnapForm101Missing[]): DraftFinding[] {
  return missing.map((m) => ({
    rule: 'R15',
    confidence: 'SUGGESTED',
    subjectKey: `R15:e:${m.employeeId}:${m.taxYear}`,
    subjectOn: m.from,
    refs: { receiptIds: [], expenseIds: [], candidates: [] },
    action: 'OPEN_FORM_101',
    actionArgs: { employeeId: m.employeeId, taxYear: m.taxYear, firstName: m.firstName, lastName: m.lastName },
  }));
}

/** Who needs a form this tax year (`today`'s): started by today, not ended before the year began, none accepted. */
export function form101MissingOf(employees: ReadonlyArray<{ id: string; firstName: string; lastName: string; startOn: string; endOn: string | null }>, accepted: ReadonlyArray<{ employeeId: string; taxYear: number }>, today: IsoDate): SnapForm101Missing[] {
  const taxYear = Number(today.slice(0, 4));
  const yearStart = `${taxYear}-01-01` as IsoDate;
  const covered = new Set(accepted.filter((a) => a.taxYear === taxYear).map((a) => a.employeeId));
  return employees
    .filter((e) => e.startOn <= today && (e.endOn === null || e.endOn >= yearStart) && !covered.has(e.id))
    .map((e) => ({ employeeId: e.id, firstName: e.firstName, lastName: e.lastName, taxYear, from: (e.startOn > yearStart ? e.startOn : yearStart) as IsoDate }))
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));
}
