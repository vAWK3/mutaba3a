import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ar from '../ar.json';
import en from '../en.json';
import he from '../he.json';

/** MUT-1959: a key used as text must hold a string. MUT-1909 turned `hosted.issue.notes` into an object while the issue drawer still used it as a label. */
type Tree = { [key: string]: string | Tree };
const HOSTED_ROOT = join(__dirname, '..', '..');
const LITERAL_KEY = /\bt\(\s*(['"])(hosted\.[A-Za-z0-9_.-]+|common\.[A-Za-z0-9_.-]+)\1/g;

const sourceFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'i18n' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

const usedKeys = (): Map<string, string> => {
  const keys = new Map<string, string>();
  for (const file of sourceFiles(HOSTED_ROOT)) {
    for (const match of readFileSync(file, 'utf8').matchAll(LITERAL_KEY)) keys.set(match[2]!, file.slice(HOSTED_ROOT.length + 1));
  }
  return keys;
};

const lookup = (tree: Tree, key: string): string | Tree | undefined =>
  key.split('.').reduce<string | Tree | undefined>((node, part) => (node && typeof node === 'object' ? node[part] : undefined), tree);

describe('literal t() keys in src/hosted', () => {
  const keys = usedKeys();

  it('finds the keys', () => {
    expect(keys.size).toBeGreaterThan(500);
  });

  for (const [name, dictionary] of [['ar', ar], ['en', en], ['he', he]] as const) {
    it(`never resolve to an object in ${name}`, () => {
      const objects = [...keys].filter(([key]) => {
        const value = lookup(dictionary as Tree, key);
        return value !== undefined && typeof value !== 'string';
      });
      expect(objects.map(([key, file]) => `${key} (${file})`)).toEqual([]);
    });
  }
});
