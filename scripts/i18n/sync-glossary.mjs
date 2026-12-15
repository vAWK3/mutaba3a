#!/usr/bin/env node
// MUT-2036: writes the vendored glossary copy a sibling repo checks its strings against.
// Usage: node scripts/i18n/sync-glossary.mjs <target dir>   (writes <dir>/glossary.json and <dir>/glossary.version)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { FAIL_SURFACES } from './glossary-lint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The slim copy: what the lint needs, the terms whose sweep is done (fail ids) and a version = a hash of the full glossary. */
export function vendoredGlossary(file = path.join(ROOT, 'docs/i18n/glossary.json')) {
  const raw = fs.readFileSync(file, 'utf8');
  const rows = JSON.parse(raw);
  const version = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12);
  const ofSurfaces = (list) => [...new Set(list.flatMap((s) => s.ids ?? []))];
  const failIds = ofSurfaces(FAIL_SURFACES.filter((s) => !s.path.includes('/business/')));
  // MUT-2035: the business profile's state words are a separate surface; a phone's business strings are checked against these.
  const businessFailIds = ofSurfaces(FAIL_SURFACES.filter((s) => s.path.includes('/business/')));
  return { version, failIds, businessFailIds, rows: rows.map(({ id, en, ar, he, register, replaces, avoid }) => ({ id, en, ar, he, register, replaces, avoid })) };
}

function main(argv) {
  const dir = path.resolve(argv[0] ?? '');
  if (!argv[0]) { console.error('usage: sync-glossary.mjs <target dir>'); process.exit(2); }
  const g = vendoredGlossary();
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'glossary.json'), `${JSON.stringify(g)}\n`);
  fs.writeFileSync(path.join(dir, 'glossary.version'), `${g.version}\n`);
  console.log(`glossary ${g.version}: ${g.rows.length} rows, ${g.failIds.length} swept terms -> ${dir}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
