import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-1096: an env access by computed key makes Vite inline the whole env object (every VITE_* variable)
 * into the bundle. Env is read by its static name only.
 */
const SRC = resolve(__dirname, '../..');
const DYNAMIC = new RegExp('import\\.meta\\.env\\s*' + '\\[');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sources(path);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [path] : [];
  });
}

describe('static import.meta.env access', () => {
  it('has no computed-key env access in src/', () => {
    const offenders = sources(SRC)
      .filter((file) => file !== __filename)
      .filter((file) => DYNAMIC.test(readFileSync(file, 'utf8')))
      .map((file) => file.slice(SRC.length + 1));
    expect(offenders).toEqual([]);
  });
});
