#!/usr/bin/env node
// @ts-check
/**
 * Fails when a vendored engine differs from what `pnpm vendor-engines` wrote (BAR-245). Copied into each engine's
 * folder, so an app runs it with plain Node and nothing from the platform repo: `node <path>/consent/check.mjs`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARK = 'VENDORED';
/** What `dart pub get` leaves in a Dart copy when someone runs it there: not part of the copy. */
const TOOL_OUTPUT = new Set(['.dart_tool', 'pubspec.lock']);

/** @param {string} file */
export const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/** @param {string} dir @returns {Record<string, string>} every file under `dir` but the mark, path to sha256, sorted */
export function hashFiles(dir) {
  /** @param {string} at @returns {string[]} */
  const walk = (at) => readdirSync(at, { withFileTypes: true }).filter((e) => !TOOL_OUTPUT.has(e.name)).flatMap((e) => (e.isDirectory() ? walk(join(at, e.name)) : [join(at, e.name)]));
  const names = walk(dir).map((file) => relative(dir, file).split(sep).join('/')).filter((name) => name !== MARK).sort();
  return Object.fromEntries(names.map((name) => [name, sha256(join(dir, name))]));
}

/** @param {Record<string, string>} files */
export const treeSha256 = (files) => createHash('sha256').update(Object.keys(files).sort().map((name) => `${files[name]}  ${name}\n`).join('')).digest('hex');

/** @param {string} dir the copy itself @returns {string[]} what differs from the record; empty when untouched */
export function checkCopy(dir) {
  if (!existsSync(join(dir, MARK))) return [`${dir} has no ${MARK} file`];
  /** @type {{ sha256?: string, files?: Record<string, string> }} */
  let mark;
  try {
    mark = JSON.parse(readFileSync(join(dir, MARK), 'utf8'));
  } catch {
    return [`${join(dir, MARK)} is not readable`];
  }
  const recorded = mark.files ?? {};
  if (Object.keys(recorded).length === 0) return [`${join(dir, MARK)} lists no files`];
  const present = hashFiles(dir);
  if (treeSha256(present) === mark.sha256) return [];
  const problems = [
    ...Object.entries(recorded).flatMap(([name, hash]) => (!(name in present) ? [`missing: ${name}`] : present[name] !== hash ? [`edited: ${name}`] : [])),
    ...Object.keys(present).filter((name) => !(name in recorded)).map((name) => `added: ${name}`),
  ];
  return problems.length ? problems : [`${join(dir, MARK)} was edited: its sha256 is not the files'`];
}

// Real paths: run through a symlinked folder, a comparison of the typed path would skip the check and exit 0.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkCopy(process.argv[2] ? resolve(process.argv[2]) : dirname(fileURLToPath(import.meta.url)));
  for (const p of problems) console.error(p);
  if (problems.length) process.exitCode = 1;
}
