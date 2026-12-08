import { destinationOf } from '../shell/destinations';

/**
 * MUT-1226 (AC2, plan §1.6, ux.md §2): a moment never covers the first render of a deep-linked page. The page a tab
 * first lands on is a deep link unless it is Home; the visit lasts until the pathname changes (a drawer or a filter is
 * the same visit). Pure, so every branch is a unit test.
 */
export interface Landing {
  path: string;
  deep: boolean;
  /** The person has left the landing page: the slot is open again. */
  over: boolean;
}

export function landingOf(pathname: string): Landing {
  return { path: pathname, deep: destinationOf(pathname) !== 'home', over: false };
}

/** Record the person leaving the landing page for good. */
export function leftLanding(landing: Landing, pathname: string): Landing {
  return landing.over || pathname === landing.path ? landing : { ...landing, over: true };
}

/** True while the person is still on the deep-linked page they landed on. */
export function blockedByDeepLink(landing: Landing, pathname: string): boolean {
  return landing.deep && !landing.over && pathname === landing.path;
}

/** `entry` for the arbiter: `deeplink` on that first visit, `app` after. */
export function entryOf(landing: Landing, pathname: string): 'app' | 'deeplink' {
  return blockedByDeepLink(landing, pathname) ? 'deeplink' : 'app';
}
