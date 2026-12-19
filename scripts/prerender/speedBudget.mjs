// MUT-2264: the speed budget's checker, pure so `node --test` loads it. A Lighthouse report's audits against
// `config/speed-budget.json`: every metric at or under its limit.
export function budgetProblems(report, budget) {
  const problems = [];
  for (const [id, limit] of Object.entries(budget.metrics)) {
    const value = report?.audits?.[id]?.numericValue;
    if (typeof value !== 'number') problems.push(`${id}: not in the report`);
    else if (value > limit) problems.push(`${id}: ${value} over ${limit}`);
  }
  return problems;
}
