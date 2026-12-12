import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', '..', '..');
// A raw <input type="date|month"> (the Input wrapper routes type="date" to DateInput), or any type="month".
const RAW_NATIVE = /<input\b[^>]*\btype=["'](?:date|month)["']/s;
const ANY_MONTH = /\btype=["']month["']/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name === '__tests__' || name === 'node_modules') continue;
    if (statSync(full).isDirectory()) walk(full, out);
    else if (full.endsWith('.tsx')) out.push(full);
  }
  return out;
}

describe('no native date or month input (MUT-588)', () => {
  it('every date and month field goes through DateField or DateInput', () => {
    const offenders = walk(SRC).filter((f) => {
      const text = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      return RAW_NATIVE.test(text) || ANY_MONTH.test(text);
    });
    expect(offenders.map((f) => f.slice(SRC.length))).toEqual([]);
  });
});
