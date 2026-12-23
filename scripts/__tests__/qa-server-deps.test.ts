import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs helper shared by the live QA harnesses
import { needsInstall } from '../../qa/support/server-deps.mjs';

// MUT-498 gap 1: when the live QA harnesses run `npm ci` in server/.
const made: string[] = [];
const dir = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'mut498-'));
  made.push(d);
  return d;
};
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const at = (file: string, secondsAgo: number) => {
  const t = new Date(Date.now() - secondsAgo * 1000);
  utimesSync(file, t, t);
};

describe('needsInstall', () => {
  it('installs when node_modules is missing', () => {
    const d = dir();
    writeFileSync(path.join(d, 'package-lock.json'), '{}');
    expect(needsInstall(d)).toBe(true);
  });

  it('installs when npm left no install record', () => {
    const d = dir();
    writeFileSync(path.join(d, 'package-lock.json'), '{}');
    mkdirSync(path.join(d, 'node_modules'));
    expect(needsInstall(d)).toBe(true);
  });

  it('installs when the lockfile is newer than the install record, not otherwise', () => {
    const d = dir();
    const lock = path.join(d, 'package-lock.json');
    const record = path.join(d, 'node_modules', '.package-lock.json');
    writeFileSync(lock, '{}');
    mkdirSync(path.dirname(record));
    writeFileSync(record, '{}');
    at(record, 100);
    at(lock, 10);
    expect(needsInstall(d)).toBe(true);
    at(lock, 200);
    expect(needsInstall(d)).toBe(false);
  });

  it('leaves a symlinked node_modules alone: npm ci would delete the folder it points to', () => {
    const d = dir();
    const shared = dir();
    writeFileSync(path.join(d, 'package-lock.json'), '{}');
    symlinkSync(shared, path.join(d, 'node_modules'));
    expect(needsInstall(d)).toBe(false);
  });
});
