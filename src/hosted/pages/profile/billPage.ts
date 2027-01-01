import { trackPortal } from '../../analytics/portalAnalytics';

/** MUT-2507: a business on the Barmajiyat business page (barmajiyat-platform apps/business/README.md). Same tab: its Back returns to MTB3A. */
export const sharedPageUrl = (profileId: string, section: 'business' | 'apps' | 'subscription' = 'business'): string => `https://business.brmajiyat.com/?business=${encodeURIComponent(profileId)}&section=${section}&from=mtb3a`;

/** MUT-2706: its bill there. */
export const billPageUrl = (profileId: string): string => sharedPageUrl(profileId, 'subscription');

/** MUT-2630: the bill page opened on the plan to buy. */
export const buyPlanUrl = (profileId: string, interval: 'month' | 'year'): string => `${billPageUrl(profileId)}&line=mtb3a.solo&interval=${interval}`;

/** The one way the portal leaves for the bill page on its own; an object so a test can watch it. */
export const billNavigation = {
  assign: (url: string): void => window.location.assign(url),
};

export const trackBillOpened = () => void trackPortal('barmajiyat_bill_opened', {});
export const trackSharedPageOpened = (section: 'business' | 'apps') => void trackPortal('barmajiyat_page_opened', { section });
