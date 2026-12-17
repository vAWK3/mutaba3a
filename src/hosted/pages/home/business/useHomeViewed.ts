import { useEffect } from 'react';
import { trackPortal } from '../../../analytics/portalAnalytics';
import type { ProfileHome } from '../../../api/client';

export interface HomeRead {
  data: ProfileHome | undefined;
  isError: boolean;
  isPending: boolean;
  refetch: () => unknown;
}

/** `home_viewed` once per profile and read that arrives: how many things wait and whether a section failed. Counts only. */
export function useHomeViewed(profileKind: 'business' | 'firm', home: HomeRead, cards: number, ready: boolean): void {
  const arrived = home.data !== undefined;
  const partial = home.isError || (home.data ? [home.data.documents.status, home.data.received.status, home.data.customers.status].includes('error') : false);
  useEffect(() => {
    if (!ready || (!arrived && !home.isError)) return;
    void trackPortal('home_viewed', {
      profile_kind: profileKind,
      cards,
      nudges: 0,
      partial,
    });
    // once per arrival of the read; the counts it carries are the ones then on screen
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived, home.isError, ready]);
}
