// MUT-2263: fetch the site as the search and AI bots and fail on a block or a challenge page.
//   node scripts/check-crawler-access.mjs https://mtb3a.com        (after a deploy, and after any WAF change: MUT-2096)
import { CRAWLED_PATHS, CRAWLER_AGENTS, crawlerProblems } from './prerender/crawlerCheck.mjs';

const origin = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^https?:\/\//.test(origin)) {
  console.error('usage: node scripts/check-crawler-access.mjs <origin>');
  process.exit(2);
}
const problems = [];
for (const { name, userAgent } of CRAWLER_AGENTS) {
  for (const { path, text } of CRAWLED_PATHS) {
    try {
      const response = await fetch(`${origin}${path}`, { headers: { 'user-agent': userAgent }, redirect: 'follow' });
      problems.push(...crawlerProblems({ agent: name, path, text }, { status: response.status, body: await response.text() }));
    } catch (error) {
      problems.push(`${name} ${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
if (problems.length > 0) {
  console.error(`crawler access:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(`crawler access: ${CRAWLER_AGENTS.length} agents x ${CRAWLED_PATHS.length} paths on ${origin}: all answered`);
