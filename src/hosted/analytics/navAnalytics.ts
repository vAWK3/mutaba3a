import { trackPortal } from './portalAnalytics';

/** MUT-2540: a place opened from the sidebar, the narrow screen's bar or All places. Never the profile, its name or an id. */
export type NavLayout = 'sidebar' | 'bar' | 'all';

export const trackNavPlaceOpened = (place: string, layout: NavLayout) => void trackPortal('nav_place_opened', { place, layout });
