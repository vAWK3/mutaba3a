// MUT-2263 (ADR-660 d4): the pure half of the crawler access check. The release gate's smoke list has no user-agent
// option, so `scripts/check-crawler-access.mjs` fetches the site as the AI and search bots and holds each answer to
// this: a 200 with the page's own content, never a firewall challenge.

/** The search and user-fetch bots a WAF in front of the site (MUT-2096) must let through, with their documented agent strings. */
export const CRAWLER_AGENTS = [
  { name: 'OAI-SearchBot', userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot' },
  { name: 'PerplexityBot', userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)' },
  { name: 'Claude-SearchBot', userAgent: 'Mozilla/5.0 (compatible; Claude-SearchBot/1.0; +https://www.anthropic.com)' },
  { name: 'Bingbot', userAgent: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36' },
];

/** What each crawled path must contain, so a challenge page that answers 200 still fails. */
export const CRAWLED_PATHS = [
  { path: '/', text: '<h1' },
  { path: '/en/', text: '<h1' },
  { path: '/he/tools', text: '<h1' },
  { path: '/llms.txt', text: '# MTB3A' },
  { path: '/robots.txt', text: 'Sitemap:' },
];

const CHALLENGE = /just a moment|attention required|cf-chl|cf-browser-verification|captcha|access denied|enable javascript and cookies/i;

/** Problems with one answer ([] when fine). */
export function crawlerProblems({ agent, path, text }, { status, body }) {
  const at = `${agent} ${path}`;
  if (status !== 200) return [`${at}: status ${status}, wants 200`];
  if (CHALLENGE.test(body) && !body.includes(text)) return [`${at}: a challenge page, not the site`];
  if (!body.includes(text)) return [`${at}: answers 200 without "${text}"`];
  return [];
}
