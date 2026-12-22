import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * BAR-38 / BAR-43 (census of real accounts): what both readers and the join share. The census is READ-ONLY and its detail
 * files hold personal data, so three guards live here: a SQL gate, an output-folder gate and one email normaliser.
 */

/** A read-only way to run SELECTs: the CLI wraps a `READ ONLY` transaction, the tests a fixture. */
export interface Reader {
  rows(sql: string): Promise<Array<Record<string, unknown>>>;
}

/** The statements the census may send: one SELECT, no write keyword outside a quoted identifier or string. */
export function assertReadOnly(sql: string): void {
  const bare = sql.replace(/"[^"]*"/g, '""').replace(/'[^']*'/g, "''").trim().replace(/;$/, '');
  if (!/^select\b/i.test(bare)) throw new Error(`census: only SELECT is allowed, got: ${bare.slice(0, 40)}`);
  if (bare.includes(';')) throw new Error('census: one statement at a time');
  const bad = bare.match(/\b(insert|update|delete|drop|alter|truncate|create|grant|revoke|merge|copy|call|do|set|vacuum|refresh)\b/i);
  if (bad) throw new Error(`census: "${bad[0]}" is not allowed in a census query`);
}

/** The reader every collector goes through: it refuses anything but a SELECT before it reaches the database. */
export function guarded(inner: Reader): Reader {
  return {
    rows: async (sql) => {
      assertReadOnly(sql);
      return inner.rows(sql);
    },
  };
}

/** The same normalisation MTB3A stores emails with (trim, NFKC, lower-case), so two apps' addresses compare. */
export function normaliseEmail(email: string): string {
  return email.normalize('NFKC').trim().toLowerCase();
}

/** Personal data never goes into a repository: refuse an output folder that sits inside a git working tree. */
export function assertOutsideRepo(dir: string): void {
  let at = resolve(dir);
  for (;;) {
    if (existsSync(resolve(at, '.git'))) throw new Error(`census: ${dir} is inside a git working tree (${at}); the detail files hold personal data. Pick a folder outside every repository.`);
    const up = dirname(at);
    if (up === at) return;
    at = up;
  }
}

export const num = (v: unknown): number => (typeof v === 'bigint' ? Number(v) : typeof v === 'number' ? v : Number(v ?? 0));
export const str = (v: unknown): string => (v == null ? '' : String(v));
export const bool = (v: unknown): boolean => v === true || v === 't' || v === 1;
export const iso = (v: unknown): string | null => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));
