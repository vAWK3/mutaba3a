/**
 * MUT-2265 (epic MUT-2248, ADR-298): where a visit came from, as two enums and nothing else. The browser hands in the
 * referrer's host (never its path or query) and the `utm_source` value; the answer is `ref_kind` and, for an AI
 * assistant, `ai_source`. Cookieless, no raw referrer, URL or query ever leaves this function. Pure and
 * dependency-free (the landing and the portal's sign-up both read it, MUT-2266).
 */
export const REF_KINDS = ['search', 'ai', 'social', 'site', 'direct', 'other'] as const;
export type RefKind = (typeof REF_KINDS)[number];
export const AI_SOURCES = ['chatgpt', 'perplexity', 'gemini', 'copilot', 'claude', 'other'] as const;
export type AiSource = (typeof AI_SOURCES)[number];

export interface Referral {
  ref_kind: RefKind;
  ai_source?: AiSource;
}

/** Host or `utm_source` token → assistant. A suffix match, so `www.perplexity.ai` and `perplexity.ai` both hit. */
const AI_HOSTS: ReadonlyArray<readonly [string, AiSource]> = [
  ['chatgpt.com', 'chatgpt'],
  ['chat.openai.com', 'chatgpt'],
  ['perplexity.ai', 'perplexity'],
  ['gemini.google.com', 'gemini'],
  ['copilot.microsoft.com', 'copilot'],
  ['copilot.cloud.microsoft', 'copilot'],
  ['claude.ai', 'claude'],
  ['poe.com', 'other'],
  ['you.com', 'other'],
  ['chat.deepseek.com', 'other'],
  ['grok.com', 'other'],
  ['meta.ai', 'other'],
];
const AI_TOKENS: ReadonlyArray<readonly [string, AiSource]> = [
  ['chatgpt', 'chatgpt'],
  ['openai', 'chatgpt'],
  ['perplexity', 'perplexity'],
  ['gemini', 'gemini'],
  ['copilot', 'copilot'],
  ['claude', 'claude'],
];
const SEARCH_HOSTS = ['bing.com', 'duckduckgo.com', 'yahoo.com', 'ecosia.org', 'startpage.com', 'search.brave.com', 'yandex.com', 'yandex.ru', 'baidu.com', 'qwant.com'];
const SEARCH_TOKENS = ['google', 'bing', 'duckduckgo', 'yahoo', 'ecosia', 'brave', 'yandex'];
const SOCIAL_HOSTS = ['facebook.com', 'instagram.com', 'x.com', 'twitter.com', 't.co', 'linkedin.com', 'lnkd.in', 'wa.me', 'whatsapp.com', 't.me', 'telegram.org', 'youtube.com', 'tiktok.com', 'reddit.com'];
const SOCIAL_TOKENS = ['facebook', 'instagram', 'twitter', 'linkedin', 'whatsapp', 'telegram', 'youtube', 'tiktok', 'reddit'];
/** The site's own campaign slugs (`utm_source=site`, the store campaigns). */
const SITE_TOKENS = ['site', 'mutaba3a', 'mtb3a'];

const onHost = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`);
const apex = (host: string) => host.split('.').slice(-2).join('.');

function fromUtm(token: string): Referral | null {
  const ai = AI_TOKENS.find(([word]) => token.includes(word));
  if (ai) return { ref_kind: 'ai', ai_source: ai[1] };
  const host = AI_HOSTS.find(([domain]) => onHost(token, domain));
  if (host) return { ref_kind: 'ai', ai_source: host[1] };
  if (SITE_TOKENS.some((word) => token === word || token.startsWith(`${word}-`))) return { ref_kind: 'site' };
  if (SEARCH_TOKENS.some((word) => token.includes(word))) return { ref_kind: 'search' };
  if (SOCIAL_TOKENS.some((word) => token.includes(word))) return { ref_kind: 'social' };
  return null;
}

/**
 * `referrerHost`: the host of `document.referrer` (empty when there is none); `utmSource`: the `utm_source` query value
 * (empty when absent); `ownHost`: this site's host, so a click from the site's own pages (or its portal on a
 * subdomain) reads `site`. The campaign wins over the referrer: an assistant that strips the referrer still says who it is.
 */
export function classifyReferral({ referrerHost, utmSource, ownHost }: { referrerHost: string; utmSource: string; ownHost: string }): Referral {
  const utm = utmSource.trim().toLowerCase().slice(0, 64);
  const host = referrerHost.trim().toLowerCase().replace(/^www\./, '');
  const own = ownHost.trim().toLowerCase().replace(/^www\./, '');
  if (utm) {
    const byCampaign = fromUtm(utm);
    if (byCampaign) return byCampaign;
  }
  if (!host) return { ref_kind: utm ? 'other' : 'direct' };
  if (own && (host === own || (apex(host) === apex(own) && host.includes('.')))) return { ref_kind: 'site' };
  const ai = AI_HOSTS.find(([domain]) => onHost(host, domain));
  if (ai) return { ref_kind: 'ai', ai_source: ai[1] };
  if (host.startsWith('google.') || host.startsWith('google.co.') || onHost(host, 'google.com') || SEARCH_HOSTS.some((domain) => onHost(host, domain))) return { ref_kind: 'search' };
  if (SOCIAL_HOSTS.some((domain) => onHost(host, domain))) return { ref_kind: 'social' };
  return { ref_kind: 'other' };
}

/** The visit's referral from the browser: `document.referrer`'s host, `?utm_source=` and the page's own host. Nothing else is read. */
export function referralFromBrowser(doc: Pick<Document, 'referrer'>, location: Pick<Location, 'search' | 'hostname'>): Referral {
  let referrerHost = '';
  try {
    referrerHost = doc.referrer ? new URL(doc.referrer).hostname : '';
  } catch {
    referrerHost = '';
  }
  return classifyReferral({ referrerHost, utmSource: new URLSearchParams(location.search).get('utm_source') ?? '', ownHost: location.hostname });
}
