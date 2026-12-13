import { FORM_101_FIELDS } from './fields.js';
import { getPath } from './rules.js';
import type { CarryOverPart, Form101Child, Form101Data } from './types.js';

/**
 * MUT-1901 (rule ב.2.ב): what a new year's draft may take from the employee's last ACCEPTED form, and nothing more.
 * ב: every field. ג: only children under 19 in the new tax year (taxYear − birth year ≤ 18), name, ID and birth date
 * only. ו: the spouse's ID or passport, names, birth date and aliyah date only. The fields come from the table's `carry`
 * column, so the rule lives in one place. Parts ד, ה, ח, ט, י are never carried. Pure.
 */
export interface CarryOverResult {
  data: Form101Data;
  /** The parts that arrived with data; each needs the employee's active confirmation before the next step. */
  carried: CarryOverPart[];
}

const CARRIED_KEYS = (part: CarryOverPart) => FORM_101_FIELDS.filter((f) => f.carry === part).map((f) => f.key);

function pick(source: unknown, keys: readonly string[], prefix: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    const leaf = key.slice(prefix.length);
    const value = getPath(source, leaf);
    if (value !== undefined && value !== null && value !== '') out[leaf] = structuredClone(value);
  }
  return out;
}

export function carryOver(previous: Form101Data, newTaxYear: number): CarryOverResult {
  const data: Form101Data = {};
  const carried: CarryOverPart[] = [];

  const employee = pick(previous.employee, CARRIED_KEYS('B'), 'employee.');
  if (Object.keys(employee).length > 0) {
    data.employee = employee;
    carried.push('B');
  }

  const childKeys = CARRIED_KEYS('C');
  const children = (previous.children ?? [])
    .filter((c) => typeof c.birthDate === 'string' && /^\d{4}-/.test(c.birthDate) && newTaxYear - Number(c.birthDate.slice(0, 4)) <= 18 && Number(c.birthDate.slice(0, 4)) <= newTaxYear)
    .map((c) => pick(c, childKeys, 'children[].') as Form101Child);
  if (children.length > 0) {
    data.children = children;
    carried.push('C');
  }

  const spouse = pick(previous.spouse, CARRIED_KEYS('F'), 'spouse.');
  if (Object.keys(spouse).length > 0) {
    data.spouse = spouse;
    carried.push('F');
  }
  return { data, carried };
}
