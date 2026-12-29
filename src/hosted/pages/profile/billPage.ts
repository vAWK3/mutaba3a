import { trackPortal } from '../../analytics/portalAnalytics';

/** MUT-2706: a business's bill on the Barmajiyat business page (barmajiyat-platform apps/business/README.md). Same tab: its Back returns to MTB3A. */
export const billPageUrl = (profileId: string): string => `https://business.brmajiyat.com/?business=${encodeURIComponent(profileId)}&section=subscription&from=mtb3a`;

/** MUT-2630: the bill page opened on the plan to buy. */
export const buyPlanUrl = (profileId: string, interval: 'month' | 'year'): string => `${billPageUrl(profileId)}&line=mtb3a.solo&interval=${interval}`;

/** The one way the portal leaves for the bill page on its own; an object so a test can watch it. */
export const billNavigation = {
  assign: (url: string): void => window.location.assign(url),
};

export const trackBillOpened = () => void trackPortal('barmajiyat_bill_opened', {});
