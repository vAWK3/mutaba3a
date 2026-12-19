import type { StoreCampaign } from '../../../content/download-config';

/** MUT-2248: the pure half of the app call to action. */
export type SiteKind = 'tool' | 'feature' | 'blog' | 'home';
export type CtaPlacement = 'tool_result' | 'page_end' | 'home';

export const CAMPAIGN: Record<SiteKind, StoreCampaign> = { tool: 'mutaba3a-site-tool', feature: 'mutaba3a-site-feature', blog: 'mutaba3a-site-blog', home: 'mutaba3a-landing' };

export type Os = 'ios' | 'android' | null;

/** The phone's store from its user agent; null on a desktop or anything else. */
export function osOf(userAgent: string): Os {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  return null;
}

/** The get-the-app page (the QR's target), with the site's UTM; `/get` on the page's own origin until the build says otherwise. */
export function qrTarget(kind: SiteKind, base = typeof __GET_APP_URL__ !== 'undefined' && __GET_APP_URL__ ? __GET_APP_URL__ : '/get'): string {
  const url = new URL(base, 'https://site.invalid');
  url.searchParams.set('utm_source', 'site');
  url.searchParams.set('utm_content', kind);
  return base.startsWith('/') ? `${url.pathname}${url.search}` : url.toString();
}

