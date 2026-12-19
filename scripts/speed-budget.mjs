// MUT-2264: `node scripts/speed-budget.mjs <lighthouse-report.json>...` exits 1 when a report is over the budget
// (config/speed-budget.json). The reports come from Lighthouse's mobile profile on `vite preview` of the web build.
import { readFileSync } from 'node:fs';
import { budgetProblems } from './prerender/speedBudget.mjs';

const budget = JSON.parse(readFileSync(new URL('../config/speed-budget.json', import.meta.url), 'utf8'));
let failed = false;
for (const file of process.argv.slice(2)) {
  const problems = budgetProblems(JSON.parse(readFileSync(file, 'utf8')), budget);
  console.log(`${file}: ${problems.length === 0 ? 'within budget' : problems.join('; ')}`);
  failed ||= problems.length > 0;
}
process.exit(failed ? 1 : 0);
