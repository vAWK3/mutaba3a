import { TokenBox } from '../../jurisdictions/index.js';
import { SENSITIVE_KEYS } from './fields.js';
import { getPath } from './rules.js';
import type { StoredForm101Child, StoredForm101Data } from './repository.js';
import type { Form101Child, Form101Data } from './types.js';

/**
 * MUT-1901 (ADR-396 d2, brief §4): Form 101's personal fields sealed one by one with the payroll PII key, under their
 * own context so a Form 101 seal opens nowhere else. Each sensitive path of `fields.ts` (`sensitive: true`) leaves the
 * plain JSON and goes into `sealed` under its path; each child's name, ID and birth date are sealed together on the
 * child's row. What stays plain is choices and flags (the review queue can filter on them). Never logged.
 */
export const FORM_101_PII_CONTEXT = 'mutaba3a/payroll-form101/v1';

const TOP_SENSITIVE = SENSITIVE_KEYS.filter((k) => !k.includes('[]'));
const CHILD_SENSITIVE = SENSITIVE_KEYS.filter((k) => k.startsWith('children[].')).map((k) => k.slice('children[].'.length));

function setPath(target: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split('.');
  let at = target;
  for (const part of parts.slice(0, -1)) {
    if (at[part] === null || typeof at[part] !== 'object') at[part] = {};
    at = at[part] as Record<string, unknown>;
  }
  at[parts.at(-1)!] = value;
}

function deletePath(target: Record<string, unknown>, path: string): void {
  const parts = path.split('.');
  let at: unknown = target;
  for (const part of parts.slice(0, -1)) {
    if (at === null || typeof at !== 'object') return;
    at = (at as Record<string, unknown>)[part];
  }
  if (at !== null && typeof at === 'object') delete (at as Record<string, unknown>)[parts.at(-1)!];
}

export class Form101Sealer {
  private readonly box: TokenBox;

  /** `secret`: PAYROLL_PII_KEY (or the dev fallback payroll uses). */
  constructor(secret: string) {
    this.box = new TokenBox(secret, FORM_101_PII_CONTEXT);
  }

  seal(data: Form101Data): { data: StoredForm101Data; children: StoredForm101Child[] } {
    const { children = [], ...rest } = structuredClone(data);
    const plain = rest as Record<string, unknown>;
    const sealed: Record<string, string> = {};
    for (const path of TOP_SENSITIVE) {
      const value = getPath(plain, path);
      if (value === undefined) continue;
      sealed[path] = this.box.seal(JSON.stringify(value));
      deletePath(plain, path);
    }
    const rows: StoredForm101Child[] = children.map((child, position) => {
      const secret: Record<string, unknown> = {};
      for (const key of CHILD_SENSITIVE) if (child[key as keyof Form101Child] !== undefined) secret[key] = child[key as keyof Form101Child];
      return { position, sealed: this.box.seal(JSON.stringify(secret)), inCustody: child.inCustody ?? null, childAllowance: child.childAllowance ?? null };
    });
    return { data: { plain, sealed }, children: rows };
  }

  /** MUT-1902: one value on its own (the invitation's mobile or e-mail). */
  sealValue(value: string): string {
    return this.box.seal(value);
  }

  openValue(sealed: string): string | null {
    return this.box.open(sealed);
  }

  /** The form as the employee filled it. A seal that doesn't open (a rotated key) drops that field, never throws. */
  open(data: StoredForm101Data, children: readonly StoredForm101Child[]): Form101Data {
    const out = structuredClone(data.plain);
    for (const [path, token] of Object.entries(data.sealed)) {
      const plain = this.box.open(token);
      if (plain !== null) setPath(out, path, JSON.parse(plain) as unknown);
    }
    const rows = [...children].sort((a, b) => a.position - b.position).map((row) => {
      const plain = this.box.open(row.sealed);
      const child: Form101Child = plain ? (JSON.parse(plain) as Form101Child) : {};
      if (row.inCustody !== null) child.inCustody = row.inCustody;
      if (row.childAllowance !== null) child.childAllowance = row.childAllowance;
      return child;
    });
    const form = out as Form101Data;
    if (rows.length > 0) form.children = rows;
    return form;
  }
}
