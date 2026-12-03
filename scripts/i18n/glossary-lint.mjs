#!/usr/bin/env node
// MUT-683: fails on a ruled-out Hebrew synonym or a gendered pronoun in the Hebrew dictionaries.
// Usage: node scripts/i18n/glossary-lint.mjs [--arb <file>]... [--file <json|ts|arb>]...
// No dependencies, so it runs without node_modules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HEB = '\\u0590-\\u05FF';
const PREFIX = '[והבכלמ]{0,2}';

/** A Hebrew word (optionally with attached prefix letters) not inside a longer Hebrew word. */
function wordRegex(phrase) {
  const body = phrase.trim().split(/\s+/).map(escapeRe).join('\\s+');
  return new RegExp(`(?<![${HEB}])${PREFIX}${body}(?![${HEB}])`, 'u');
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Pronoun rule (D15): "אתה"/"אתם"/"אתן" anywhere, and "את" as the first word of a string unless it is the object marker before a definite noun. */
export function pronounHits(text) {
  const hits = [];
  if (new RegExp(`(?<![${HEB}])${PREFIX}(אתה|אתם|אתן)(?![${HEB}])`, 'u').test(text)) hits.push('אתה/אתם/אתן');
  const m = new RegExp(`^\\s*את(?![${HEB}])(?:\\s+(\\S+))?`,'u').exec(text);
  if (m && !(m[1] && /^ה/u.test(m[1]))) hits.push('את');
  return hits;
}

export function loadGlossary(file = path.join(ROOT, 'docs/i18n/he-glossary.json')) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Every Hebrew string in a file as [location, text]. */
export function hebrewStrings(file) {
  const raw = fs.readFileSync(file, 'utf8');
  const out = [];
  if (file.endsWith('.json') || file.endsWith('.arb')) {
    const walk = (v, key) => {
      if (typeof v === 'string') { if (!String(key).startsWith('@')) out.push([String(key), v]); }
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, key ? `${key}.${k}` : k);
    };
    walk(JSON.parse(raw), '');
  } else {
    raw.split('\n').forEach((line, i) => { if (new RegExp(`[${HEB}]`, 'u').test(line)) out.push([`line ${i + 1}`, line]); });
  }
  return out.filter(([, t]) => new RegExp(`[${HEB}]`, 'u').test(t));
}

export function lintFile(file, glossary) {
  const problems = [];
  const rules = glossary.flatMap((g) => g.ruledOut.map((w) => ({ w, term: g.term, he: g.he, re: wordRegex(w) })));
  for (const [loc, text] of hebrewStrings(file)) {
    // "בעלות" (ownership) is not "עלות" (cost) behind a prefix letter.
    const unowned = text.replace(new RegExp(`(?<![${HEB}])[והכלמ]{0,2}בעלות(?![${HEB}])`, 'gu'), ' ');
    for (const r of rules) {
      if ((r.w === 'עלות' ? r.re.test(unowned) : r.re.test(text))) problems.push(`${file}: ${loc}: "${r.w}" is ruled out; use "${r.he}" (${r.term})`);
    }
    for (const p of pronounHits(text)) problems.push(`${file}: ${loc}: gendered pronoun "${p}" (use action nouns or the plural imperative)`);
  }
  return problems;
}

function main(argv) {
  const files = [];
  for (let i = 0; i < argv.length; i++) if (argv[i] === '--arb' || argv[i] === '--file') files.push(path.resolve(argv[++i]));
  for (const rel of ['src/hosted/i18n/he.json', 'server/src/email/templates/copy.ts']) {
    const f = path.join(ROOT, rel);
    if (fs.existsSync(f)) files.push(f);
  }
  const glossary = loadGlossary();
  const problems = files.flatMap((f) => lintFile(f, glossary));
  console.log(`i18n:glossary scanned ${files.length} file(s)`);
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
