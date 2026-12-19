// MUT-382: MTB3A runs on iOS, Android and the web; the desktop download constants are gone.

import storeLinks from '../../config/store-links.json' with { type: 'json' };

/**
 * Where the landing page sends visitors who want to use the app in the browser:
 * straight onto the Clients list of a sample business (MUT-78, ADR-042). A
 * browser that already holds the person's own data just opens on it.
 */
export const WEB_APP_URL = '/app/clients?sample=1';

/**
 * The hosted offer page and its request form (MUT-186). One constant so the
 * landing page's paid callout (MUT-172) and the free app's "Go hosted" card
 * (MUT-187) can link here once they are built.
 */
export const HOSTED_OFFER_URL = '/hosted';

/** The built page copy with /hosted's own link preview; netlify.toml serves it at HOSTED_OFFER_URL. */
export const HOSTED_OFFER_FILE = 'hosted-offer.html';

export interface MobileAppLink {
  /** Whether the app can be installed today. /hosted reads only this. */
  available: boolean;
  /** Store listing, for people who already have an account (MUT-173, welcome emails). */
  url: string | null;
}

/**
 * The phone apps. Both sign in with a hosted account only, so a page aimed at
 * people without one (/hosted) shows availability and never links a store:
 * installing first would end at a sign-in screen they cannot pass (MUT-186, 9A).
 */
export const MOBILE_APP_LINKS: Record<'ios' | 'android', MobileAppLink> = {
  ios: storeLinks.ios,
  android: storeLinks.android,
};

/**
 * The store listing a page may link, or null: only an available app with a real
 * https URL (MUT-173). A placeholder string, or a URL on an app that is not yet
 * available, never becomes a link, so / can't contradict /hosted or ship a dead one.
 */
/**
 * MUT-2267: the website page a store link sits on. The Play install referrer then reads `utm_source=site&utm_medium=<from>`,
 * which the phone's first open reports as `app_first_opened` install_source=site, install_from=<from>.
 */
export type InstallFrom = 'home' | 'tool' | 'feature' | 'blog' | 'answer';

export function storeLinkUrl(link: MobileAppLink, campaign?: StoreCampaign, from?: InstallFrom): string | null {
  if (!link.available || !link.url) return null;
  let url: URL;
  try {
    url = new URL(link.url);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (!campaign) return link.url;
  if (url.hostname === 'apps.apple.com') {
    url.searchParams.set('ct', campaign);
    if (APP_STORE_PROVIDER_TOKEN) url.searchParams.set('pt', APP_STORE_PROVIDER_TOKEN);
  } else if (url.hostname === 'play.google.com') {
    // URLSearchParams encodes the inner = and & (referrer=utm_source%3Dsite%26utm_medium%3Dtool…), as Play expects.
    url.searchParams.set('referrer', from ? `utm_source=site&utm_medium=${from}&utm_campaign=${campaign}` : `utm_source=mutaba3a&utm_medium=web&utm_campaign=${campaign}`);
  } else {
    return link.url;
  }
  return url.toString();
}

/** Where a store link was clicked, so the store consoles can attribute the install (MUT-154). */
export type StoreCampaign = 'mutaba3a-landing' | 'mutaba3a-portal' | 'mutaba3a-site-tool' | 'mutaba3a-site-feature' | 'mutaba3a-site-blog';

/**
 * App Store Connect's provider token (Analytics › Campaigns), which Apple
 * needs beside `ct` to report a campaign. Not known yet: set it here when
 * Basel copies it from App Store Connect (MUT-154, A6). MUT-2267: read from config/store-links.json.
 */
export const APP_STORE_PROVIDER_TOKEN: string | null = (storeLinks as { appStoreProviderToken?: string | null }).appStoreProviderToken ?? null;
