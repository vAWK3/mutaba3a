import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = path.resolve(__dirname, '../gates-passed.sh');
let repo: string;
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' });
const write = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  writeFileSync(path.join(repo, file), text);
};
const commit = (file: string, text: string) => { write(file, text); git('add', '-A'); git('commit', '-qm', file); };
const run = (action: string, target = 'server', env: Record<string, string> = {}) => spawnSync('bash', [SCRIPT, action, target], { cwd: repo, encoding: 'utf8', env: { ...process.env, RERUN_GATES: '', ...env } }).status;
const MIGRATION = 'server/prisma/migrations/1_a/migration.sql';

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'gates-'));
  git('init', '-q');
  write('package.json', '{\n  "version": "1.0.0",\n  "dependencies": {}\n}\n');
  commit('server/package.json', '{\n  "version": "1.0.0",\n  "dependencies": {}\n}\n');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('gates-passed', () => {
  it('runs the gates until they have passed once, then keeps the pass', () => {
    expect(run('check')).toBe(1);
    run('save');
    expect(run('check')).toBe(0);
    expect(run('check', 'web')).toBe(1);
    expect(run('check', 'server', { RERUN_GATES: '1' })).toBe(1);
  });

  it.each([
    ['a migration', MIGRATION, '-- note\n', 0],
    ['a doc', 'docs/operations/a.md', 'x', 0],
    ['a version bump', 'server/package.json', '{\n  "version": "1.1.0",\n  "dependencies": {}\n}\n', 0],
    ['a new dependency', 'server/package.json', '{\n  "version": "1.1.0",\n  "dependencies": {"x": "1"}\n}\n', 1],
    ['server code', 'server/src/a.ts', 'x', 1],
    ['the schema', 'server/prisma/schema.prisma', 'x', 1],
    ['portal code', 'src/a.ts', 'x', 1],
  ])('after %s', (_name, file, text, status) => {
    run('save');
    commit(file, text);
    expect(run('check')).toBe(status);
  });

  it('runs them for the website after a migration, and always with uncommitted work', () => {
    run('save', 'web');
    commit(MIGRATION, '-- note\n');
    expect(run('check', 'web')).toBe(1);
    run('save');
    write('server/src/b.ts', 'x');
    expect(run('check')).toBe(1);
  });
});

describe('the Makefile', () => {
  it.each(['release-web', 'release-server'])('%s asks the release gate before the tests', (target) => {
    const makefile = readFileSync(path.resolve(__dirname, '../../Makefile'), 'utf8');
    const recipe = makefile.slice(makefile.indexOf(`\n${target}: `)).split('\n\n')[0]!;
    expect(recipe.indexOf('--dry-run')).toBeGreaterThan(0);
    expect(recipe.indexOf('--dry-run')).toBeLessThan(recipe.indexOf('gates-passed.sh check'));
  });
});
