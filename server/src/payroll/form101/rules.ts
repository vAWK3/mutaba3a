import { isValidIlId } from '../../pii/il-id.js';
import { FORM_101_ATTACHMENTS, FORM_101_FIELDS, FORM_101_GROUPS, type FieldSpec, type RuleContext } from './fields.js';
import type { Form101Data } from './types.js';

export type { RuleContext } from './fields.js';

/**
 * MUT-1901: Appendix A made executable (rules ב.2.ג, ב.2.ד). Pure: reads only the table in `fields.ts`. The server's
 * answer is the authority (a crafted request filling a forbidden field is refused there); the portal runs the same
 * function for instant feedback. Paths in the result are concrete (`children[0].name`).
 */
export interface ValidationResult {
  /** Mandatory fields with no value (rule ב.2.ג). */
  missing: string[];
  /** Fields the rules say may not be filled here ("אין לאפשר"). */
  forbidden: string[];
  /** Values outside the field's choices or format (a bad ID check digit, a date, a forced value). */
  invalid: string[];
  /** Required documents not attached (rule ב.2.ד): the kind, or `KIND:<row>` for a per-row one. */
  attachmentsMissing: string[];
}

export const isComplete = (r: ValidationResult): boolean => r.missing.length + r.forbidden.length + r.invalid.length + r.attachmentsMissing.length === 0;

const filled = (v: unknown): boolean => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
/** A group counts a boolean only when ticked. */
const counts = (v: unknown): boolean => (typeof v === 'boolean' ? v : filled(v));

export function getPath(data: unknown, path: string): unknown {
  let at: unknown = data;
  for (const part of path.split('.')) {
    if (at === null || typeof at !== 'object') return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
function isDate(v: unknown): boolean {
  if (typeof v !== 'string') return false;
  const m = DATE.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

const FORMATS: Record<FieldSpec['type'], (v: unknown, spec: FieldSpec) => boolean> = {
  boolean: (v) => typeof v === 'boolean',
  text: (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 200,
  date: isDate,
  'il-id': (v) => typeof v === 'string' && isValidIlId(v),
  passport: (v) => typeof v === 'string' && /^[A-Z0-9]{5,20}$/.test(v),
  email: (v) => typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
  phone: (v) => typeof v === 'string' && /^\+?[0-9]{7,15}$/.test(v),
  count: (v) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 366,
  amount: (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0,
  enum: (v, spec) => typeof v === 'string' && (spec.values ?? []).includes(v),
  'enum[]': (v, spec) => Array.isArray(v) && new Set(v).size === v.length && v.every((x) => typeof x === 'string' && (spec.values ?? []).includes(x)),
  rows: (v) => Array.isArray(v) && v.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x)),
};

function under19In(taxYear: number, birthDate: string): boolean {
  const year = Number(birthDate.slice(0, 4));
  return year <= taxYear && taxYear - year <= 18;
}

/** The concrete instances of a key: one for a plain key, one per row for `x[].y`. */
function instances(data: Form101Data, key: string): Array<{ path: string; value: unknown; row: number }> {
  const at = key.indexOf('[].');
  if (at < 0) return [{ path: key, value: getPath(data, key), row: 0 }];
  const rows = getPath(data, key.slice(0, at));
  if (!Array.isArray(rows)) return [];
  const rest = key.slice(at + 3);
  return rows.map((row, i) => ({ path: `${key.slice(0, at)}[${i}].${rest}`, value: getPath(row, rest), row: i }));
}

function checkField(spec: FieldSpec, data: Form101Data, ctx: RuleContext, out: ValidationResult): void {
  if (spec.atLock && ctx.stage !== 'lock') return;
  for (const { path, value, row } of instances(data, spec.key)) {
    const has = filled(value);
    if (spec.forbiddenWhen?.(data, ctx, row)) {
      if (has) out.forbidden.push(path);
      continue;
    }
    if (!has) {
      if (spec.presence === 'mandatory' || (spec.presence === 'conditional' && spec.mandatoryWhen?.(data, ctx, row))) out.missing.push(path);
      continue;
    }
    const valid = FORMATS[spec.type](value, spec) && !(spec.only?.when(data, ctx, row) && value !== spec.only.value) && !(spec.under19InYear && !under19In(ctx.taxYear, value as string));
    if (!valid) out.invalid.push(path);
  }
}

/** Keys the table does not know are refused too (a crafted body can't smuggle a field past the rules). */
const KNOWN = new Set(FORM_101_FIELDS.map((f) => f.key));
const ROW_PARENTS = new Set(FORM_101_FIELDS.filter((f) => f.type === 'rows').map((f) => f.key));
function unknownKeys(data: unknown, prefix: string, out: string[]): void {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return;
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (KNOWN.has(key) && !ROW_PARENTS.has(key)) continue;
    if (ROW_PARENTS.has(key)) {
      if (Array.isArray(v)) v.forEach((row, i) => unknownRow(row, key, i, out));
      continue;
    }
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && [...KNOWN].some((known) => known.startsWith(`${key}.`))) unknownKeys(v, key, out);
    else out.push(key);
  }
}
function unknownRow(row: unknown, parent: string, i: number, out: string[]): void {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return;
  for (const k of Object.keys(row as Record<string, unknown>)) if (!KNOWN.has(`${parent}[].${k}`)) out.push(`${parent}[${i}].${k}`);
}

export function validate(data: Form101Data, ctx: RuleContext): ValidationResult {
  const out: ValidationResult = { missing: [], forbidden: [], invalid: [], attachmentsMissing: [] };
  unknownKeys(data, '', out.forbidden);
  for (const spec of FORM_101_FIELDS) checkField(spec, data, ctx, out);
  for (const group of FORM_101_GROUPS) {
    if (group.when && !group.when(data, ctx, 0)) continue;
    if (!group.anyOf.some((key) => counts(getPath(data, key)))) out.missing.push(group.key);
  }
  for (const spec of FORM_101_ATTACHMENTS) {
    if (!spec.when(data, ctx, 0)) continue;
    if (spec.perRowOf) {
      const rows = getPath(data, spec.perRowOf);
      (Array.isArray(rows) ? rows : []).forEach((_, i) => {
        if (!ctx.attachments.has(`${spec.kind}:${i}`)) out.attachmentsMissing.push(`${spec.kind}:${i}`);
      });
    } else if (!ctx.attachments.has(spec.kind)) out.attachmentsMissing.push(spec.kind);
  }
  return out;
}

/**
 * The fields the system fills from others (`derivedFrom`): part ח item 1 (resident) from part ב. Returns a copy; the
 * employee never types these. Part א (`derivedFrom: 'profile'`) is the service's, from the business profile.
 */
export function applyDerived(data: Form101Data): Form101Data {
  const next: Form101Data = structuredClone(data);
  if (next.employee?.hasIlId === true && next.employee.ilResident === true) next.reliefs = { ...next.reliefs, r1Resident: true };
  else if (next.reliefs) delete next.reliefs.r1Resident;
  return next;
}
