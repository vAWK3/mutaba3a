import { trackPortal } from '../../analytics/portalAnalytics';

/** MUT-2706: a business's bill on the Barmajiyat business page (barmajiyat-platform apps/business/README.md). Same tab: its Back returns to MTB3A. */
export const billPageUrl = (profileId: string): string => `https://business.brmajiyat.com/?business=${encodeURIComponent(profileId)}&section=subscription&from=mtb3a`;

export const trackBillOpened = () => void trackPortal('barmajiyat_bill_opened', {});
