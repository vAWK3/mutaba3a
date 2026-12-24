import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../en.json';

/**
 * A text the code names but the dictionary lacks is drawn as its key ("hosted.common.walkInCustomer"). Every key written
 * out in a `t('…')` or `tp('…')` call must exist. Keys built from parts are not seen here. en.json is enough: the other
 * languages must have the same keys as it.
 */
const ROOT = join(process.cwd(), 'src');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
const exists = (key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en) !== undefined;
const missingIn = (text: string) => [...text.matchAll(/\btp?\(\s*'([a-z]\w*(?:\.[\w-]+)+)'/g)].map((match) => match[1]!).filter((key) => !exists(key));

describe('the texts the portal names', () => {
  it('all exist', () => {
    const files = sources(join(ROOT, 'hosted'));
    expect(files.length).toBeGreaterThan(300);
    expect(files.flatMap((file) => missingIn(readFileSync(file, 'utf8')).map((key) => `${file.slice(ROOT.length + 1)}: ${key}`))).toEqual([]);
  });
  it('a missing one is found', () => {
    expect(missingIn("t('common.save'); t('hosted.nope.nothing')")).toEqual(['hosted.nope.nothing']);
  });
});
