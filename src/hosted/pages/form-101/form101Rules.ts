import { FORM_101_ATTACHMENTS, FORM_101_FIELDS, FORM_101_GROUPS, type AttachmentSpec, type FieldSpec, type RuleContext } from '../../../../server/src/payroll/form101/fields';
import { getPath, validate, type ValidationResult } from '../../../../server/src/payroll/form101/rules';
import type { Form101Data } from '../../../../server/src/payroll/form101/types';

/**
 * MUT-1904: the portal's thin adapter over the shared rules (MUT-1901: Appendix A as one table, `server/src/payroll/
 * form101/`). The page asks the table which steps a person sees, which fields a step draws and which of them are not
 * allowed ("אין לאפשר": not drawn at all), and runs the same `validate` the server runs for instant feedback. The
 * server stays authoritative. Pure: no React, no network.
 */
export type { Form101Data, FieldSpec, AttachmentSpec, RuleContext, ValidationResult };
export { FORM_101_FIELDS, FORM_101_GROUPS, FORM_101_ATTACHMENTS, getPath, validate };

/** A step of the stepper: one screen. ד and ה share one (ה is a block on ד's screen); J is the declaration. */
export type StepId = 'B' | 'C' | 'F' | 'DE' | 'H' | 'I' | 'J';

/** The Hebrew letter of each step, the form's official reference (muted beside the heading in every language). */
export const STEP_LETTER: Readonly<Record<StepId, string>> = { B: 'ב', C: 'ג', F: 'ו', DE: 'ד·ה', H: 'ח', I: 'ט', J: 'י' };

/** The server's parts a step saves, in order (a step with two parts saves both). */
export const STEP_PARTS: Readonly<Record<StepId, readonly ('B' | 'C' | 'D' | 'E' | 'F' | 'H' | 'I')[]>> = { B: ['B'], C: ['C'], F: ['F'], DE: ['D', 'E'], H: ['H'], I: ['I'], J: [] };

/** Where each part's answers sit in the form (part א is the server's, part י is the lock's). */
export const PART_KEY = { B: 'employee', C: 'children', D: 'income', E: 'otherIncome', F: 'spouse', H: 'reliefs', I: 'taxCoordination' } as const;

/** The steps this person sees: ג and ח only with an Israeli ID, ו only when married (a changed answer in ב moves the rail in place). */
export function stepsFor(data: Form101Data): StepId[] {
  const hasId = data.employee?.hasIlId === true;
  const married = data.employee?.maritalStatus === 'MARRIED';
  const steps: StepId[] = ['B'];
  if (hasId) steps.push('C');
  if (married) steps.push('F');
  steps.push('DE');
  if (hasId) steps.push('H');
  steps.push('I', 'J');
  return steps;
}

export const contextFor = (taxYear: number, attachments: ReadonlySet<string>, stage: RuleContext['stage'] = 'fill'): RuleContext => ({ taxYear, attachments, stage });

/** Is the field one the person fills at all (the table says "not allowed" → not drawn; derived fields are the system's)? */
export function isDrawn(spec: FieldSpec, data: Form101Data, ctx: RuleContext, row = 0): boolean {
  if (spec.derivedFrom) return false;
  if (spec.part === 'A' || spec.part === 'J') return false;
  return !spec.forbiddenWhen?.(data, ctx, row);
}

export const fieldsOfParts = (parts: readonly string[]): FieldSpec[] => FORM_101_FIELDS.filter((f) => (parts as readonly string[]).includes(f.part) && !f.derivedFrom);

/** Top-level specs of a part (a repeated part's own fields are its `rows` spec's children, by the `x[].y` key). */
export const rowFieldsOf = (parentKey: string): FieldSpec[] => FORM_101_FIELDS.filter((f) => f.key.startsWith(`${parentKey}[].`));

/** A concrete path (`children[0].name`) as its table key (`children[].name`) and row. */
export function specKey(path: string): { key: string; row: number | null } {
  const m = /^(.*)\[(\d+)\]\.(.*)$/.exec(path);
  return m ? { key: `${m[1]}[].${m[3]}`, row: toInt(m[2]!) } : { key: path, row: null };
}

/** Which of a result's problems belong to a set of parts (the paths and the groups the table puts in them). */
export function problemsOf(result: ValidationResult, parts: readonly string[]): { missing: string[]; invalid: string[]; forbidden: string[]; attachmentsMissing: string[]; groups: string[] } {
  const partOfKey = (key: string): string | undefined =>
    FORM_101_FIELDS.find((f) => f.key === key)?.part ?? FORM_101_GROUPS.find((g) => g.key === key)?.part;
  const inParts = (path: string) => {
    const { key } = specKey(path);
    const part = partOfKey(key);
    return part !== undefined && (parts as readonly string[]).includes(part);
  };
  const groupKeys = new Set(FORM_101_GROUPS.map((g) => g.key));
  const attachmentPart = (kindPath: string) => FORM_101_ATTACHMENTS.find((a) => a.kind === kindPath.split(':')[0])?.part;
  return {
    missing: result.missing.filter((p) => !groupKeys.has(p) && inParts(p)),
    invalid: result.invalid.filter(inParts),
    forbidden: result.forbidden.filter(inParts),
    attachmentsMissing: result.attachmentsMissing.filter((p) => parts.includes(attachmentPart(p) ?? '')),
    groups: result.missing.filter((p) => groupKeys.has(p) && inParts(p)),
  };
}

/** The attachment rows a step asks for now: one per kind, one per row for a per-row kind (`KIND:<row>` keys). */
export function attachmentSlots(parts: readonly string[], data: Form101Data, ctx: RuleContext): Array<{ kind: AttachmentSpec['kind']; row: number | null; key: string }> {
  const out: Array<{ kind: AttachmentSpec['kind']; row: number | null; key: string }> = [];
  for (const spec of FORM_101_ATTACHMENTS) {
    if (!(parts as readonly string[]).includes(spec.part) || !spec.when(data, ctx, 0)) continue;
    if (spec.perRowOf) {
      const rows = getPath(data, spec.perRowOf);
      (Array.isArray(rows) ? rows : []).forEach((_, row) => out.push({ kind: spec.kind, row, key: `${spec.kind}:${row}` }));
    } else {
      out.push({ kind: spec.kind, row: null, key: spec.kind });
    }
  }
  return out;
}

/** The attachments on the draft as the rules read them: the kind, or `KIND:<row>`. */
export const attachmentSet = (attachments: ReadonlyArray<{ kind: string; row: number | null }>): Set<string> => new Set(attachments.map((a) => (a.row === null ? a.kind : `${a.kind}:${a.row}`)));

/**
 * Drop what the table now forbids (a changed answer hides fields: they are dropped, never sent), so a save is always
 * one the server accepts. Works on a copy; rows are pruned row by row.
 */
export function prune(data: Form101Data, ctx: RuleContext): Form101Data {
  const next = structuredClone(data) as Record<string, unknown>;
  const drop = (path: string) => {
    const parts = path.split('.');
    let at: unknown = next;
    for (const part of parts.slice(0, -1)) {
      if (at === null || typeof at !== 'object') return;
      at = (at as Record<string, unknown>)[part];
    }
    if (at && typeof at === 'object') delete (at as Record<string, unknown>)[parts[parts.length - 1]!];
  };
  for (const spec of FORM_101_FIELDS) {
    if (spec.derivedFrom || spec.part === 'A' || spec.part === 'J' || !spec.forbiddenWhen) continue;
    const at = spec.key.indexOf('[].');
    if (at < 0) {
      if (spec.forbiddenWhen(data, ctx, 0)) drop(spec.key);
      continue;
    }
    const rows = getPath(next, spec.key.slice(0, at));
    if (!Array.isArray(rows)) continue;
    rows.forEach((row, i) => {
      if (spec.forbiddenWhen!(data, ctx, i) && row && typeof row === 'object') delete (row as Record<string, unknown>)[spec.key.slice(at + 3)];
    });
  }
  return next as Form101Data;
}

/** Set a value at a table path (`employee.firstName`), creating the objects on the way; `undefined` removes it. */
export function setAt(data: Form101Data, path: string, value: unknown): Form101Data {
  const next = structuredClone(data) as Record<string, unknown>;
  const parts = path.split('.');
  let at = next;
  for (const part of parts.slice(0, -1)) {
    const inner = at[part];
    if (inner === null || typeof inner !== 'object') at[part] = {};
    at = at[part] as Record<string, unknown>;
  }
  const last = parts[parts.length - 1]!;
  if (value === undefined || value === '') delete at[last];
  else at[last] = value;
  return next as Form101Data;
}

/** The value at a concrete path, rows included (`children[0].name`); the rules' own `getPath` knows no brackets. */
export function pathValue(data: unknown, path: string): unknown {
  let at: unknown = data;
  for (const part of path.replace(/\[(\d+)\]/g, '.$1').split('.')) {
    if (at === null || typeof at !== 'object') return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/*
 * Form 101's figures are the form's own: calendar parts, row numbers, counts and the part-ט incomes the Tax Authority's
 * table types as plain numbers (`count`, `amount` in fields.ts). None is a ledger amount in minor units (ADR-004), so
 * the portal's "amounts are decimal strings" rule does not apply to these three readers, and they are the only ones.
 */
/* eslint-disable no-restricted-syntax */
export const toInt = (text: string): number => parseInt(text, 10);
export const toNumber = (text: string): number => parseFloat(text);
/* eslint-enable no-restricted-syntax */
