import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * `.hp-consent` is the consent ask's fixed side drawer (MUT-1115). The sign-up boxes and the connect-approval pages once
 * took the same class and were drawn as that drawer, over the side of the screen.
 */
const root = join(process.cwd(), 'src/hosted');
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return path.endsWith('.tsx') ? [path] : [];
  });

describe('the consent drawer class', () => {
  it('is used by the consent ask only', () => {
    const users = sources(root).filter((path) => /['" ]hp-consent['" ]/.test(readFileSync(path, 'utf8')));
    expect(users.map((path) => path.slice(root.length + 1))).toEqual(['consent/ConsentAsk.tsx']);
  });

  it('has one base rule', () => {
    const css = readFileSync(join(root, 'hosted.css'), 'utf8');
    expect(css.match(/^\.hp-consent \{/gm)).toHaveLength(1);
  });
});
