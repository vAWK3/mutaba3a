// MUT-498 gap 1: the live QA harnesses boot server/ (`npm run dev`, `prisma migrate deploy`), so a fresh
// worktree failed with a stale Prisma client or a missing package (ERR_MODULE_NOT_FOUND) unless someone ran
// `npm ci` and `prisma generate` by hand. `ensureServerDeps` does both, and only when needed.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Whether `npm ci` has to run in `serverDir`: no node_modules, or package-lock.json newer than npm's own
 * install record. A node_modules that is a symlink (a worktree sharing the main checkout's install) is left
 * alone: `npm ci` would delete the folder it points to.
 */
export function needsInstall(serverDir) {
  const modules = path.join(serverDir, 'node_modules');
  if (!existsSync(modules)) return true;
  if (lstatSync(modules).isSymbolicLink()) return false;
  const record = path.join(modules, '.package-lock.json');
  if (!existsSync(record)) return true;
  return statSync(path.join(serverDir, 'package-lock.json')).mtimeMs > statSync(record).mtimeMs;
}

export function ensureServerDeps(root, log = console.log) {
  const serverDir = path.join(root, 'server');
  if (needsInstall(serverDir)) {
    log('[qa] server/ dependencies are missing or out of date: npm ci');
    execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { cwd: serverDir, stdio: 'inherit' });
  }
  // Always: a client generated from an older schema fails every query on a new column (PrismaClientValidationError).
  execFileSync('npx', ['prisma', 'generate'], { cwd: serverDir, stdio: 'inherit' });
}
