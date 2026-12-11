// MUT-1043: the prerender's check that a server-rendered page uses only files the build has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MOUNT_ATTR, missingLocalUrls } from '../lib.mjs';

const has = (paths) => (path) => paths.includes(path);

test('a source path that the build does not have is reported', () => {
  const html = '<img src="/src/assets/brand/mark.svg" alt=""><link rel="preload" as="image" href="/src/assets/brand/mark.svg"/>';
  assert.deepEqual(missingLocalUrls(html, has([])), ['/src/assets/brand/mark.svg']);
});

test('built assets, page links, outside URLs and data URLs pass', () => {
  const html = [
    '<img src="/assets/mark-abc123.svg">',
    '<a href="/privacy">x</a><a href="/en/">y</a><a href="#get-it">z</a>',
    '<a href="https://app.example.com/signup">s</a><img src="//cdn.example.com/a.png">',
    '<img src="data:image/svg+xml;base64,AAAA">',
  ].join('');
  assert.deepEqual(missingLocalUrls(html, has(['/assets/mark-abc123.svg'])), []);
});

test('every srcset candidate is checked, query strings dropped', () => {
  const html = '<img srcset="/assets/a-1.png 1x, /assets/a-2.png?v=2 2x">';
  assert.deepEqual(missingLocalUrls(html, has(['/assets/a-1.png'])), ['/assets/a-2.png']);
});

test('the mount attribute matches the one main.tsx sets', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../../../src/pages/landing/hydration.ts', import.meta.url), 'utf8');
  assert.match(source, new RegExp(`export const MOUNT_ATTR = '${MOUNT_ATTR}'`));
});
