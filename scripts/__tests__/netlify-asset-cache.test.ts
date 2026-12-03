// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MUT-108: every file the website build emits under /assets/ carries a content hash, so the browser may keep it for a
 * year. Only /assets/*: index.html, sw.js, manifest.webmanifest and the prerendered pages keep Netlify's default
 * revalidation, so a new deploy is found on the next visit.
 */
const toml = readFileSync(resolve(__dirname, '..', '..', 'netlify.toml'), 'utf8');
const blocks = toml.split('[[headers]]').slice(1);
const forOf = (block: string) => /^\s*for\s*=\s*"([^"]+)"/m.exec(block)?.[1];
const cacheOf = (block: string) => /^\s*Cache-Control\s*=\s*"([^"]+)"/m.exec(block)?.[1];

describe('netlify.toml asset caching (MUT-108)', () => {
  it('/assets/* is public, a year, immutable', () => {
    const block = blocks.find((b) => forOf(b) === '/assets/*');
    expect(block).toBeDefined();
    expect(cacheOf(block!)).toBe('public, max-age=31536000, immutable');
  });

  it('no other rule sets a Cache-Control, so html, sw.js and the manifest keep the default', () => {
    const others = blocks.filter((b) => forOf(b) !== '/assets/*');
    expect(others.length).toBeGreaterThan(0);
    for (const block of others) expect(cacheOf(block)).toBeUndefined();
  });
});
