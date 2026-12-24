import { trackPortal } from './portalAnalytics';

/** MUT-2540: a place opened from the sidebar, the narrow screen's bar or All places. Never the profile, its name or an id. */
export type NavLayout = 'sidebar' | 'bar' | 'all';

/** MUT-2541: the + menu was opened over a place. What is picked is `more_item_opened` with `entry_point: plus`. */
export const trackCreateMenuOpened = (place: string) => void trackPortal('create_menu_opened', { place });
export const trackNavPlaceOpened = (place: string, layout: NavLayout) => void trackPortal('nav_place_opened', { place, layout });
