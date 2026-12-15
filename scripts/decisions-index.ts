/**
 * `npm run decisions:index` rewrites the Decision Index of .claude/DECISIONS.md
 * from the ADRs themselves; `-- --check` exits 1 when the index is stale, a
 * number is used twice or an ADR has no Status line.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseAdrs, renderIndex, replaceIndex, indexProblems } from './decisions-index-core';

const DECISIONS_PATH = '.claude/DECISIONS.md';
const check = process.argv.includes('--check');

const markdown = readFileSync(DECISIONS_PATH, 'utf8');
const adrs = parseAdrs(markdown);
const next = replaceIndex(markdown, renderIndex(adrs));
const problems = indexProblems(adrs);

if (check) {
  if (next !== markdown) problems.unshift('the Decision Index is stale: run npm run decisions:index');
  if (problems.length) {
    console.error(problems.map((p) => `${DECISIONS_PATH}: ${p}`).join('\n'));
    process.exit(1);
  }
  console.log(`${DECISIONS_PATH}: index current, ${adrs.length} ADRs`);
} else {
  writeFileSync(DECISIONS_PATH, next);
  problems.forEach((p) => console.warn(`${DECISIONS_PATH}: ${p}`));
  console.log(`${DECISIONS_PATH}: index written, ${adrs.length} ADRs`);
}
