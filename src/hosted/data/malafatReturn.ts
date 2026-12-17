import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { trackPortal } from '../analytics/portalAnalytics';
import type { IssuingSetup } from '../api/client';
import { issuerKey, setupKey } from './issuingQueries';
import { fixedInMtb3a, requiredMissing, type MissingItem } from './malafatFirm';

/**
 * MUT-727 (ux F1b): leaving for Malafat and coming back. The link counts `malafat_fix_opened` and remembers how many required
 * items were missing (MUT-1883: a fix in MTB3A is counted too, with `fix_in`, and leaves nothing to come back from); when the tab regains focus the setup is read again (no polling, no toast).
 */
export type FixPlace = 'setup' | 'drawer' | 'toast' | 'owed';

/** What the person left for Malafat with: how many required items were missing then. Module state, because the tab outlives any drawer. */
let leftWith: { before: number } | null = null;

export function noteFixOpened(item: MissingItem, items: readonly MissingItem[] | undefined, place: FixPlace): void {
  // MUT-1883: an MTB3A fix opens a page of this portal in this tab, so there is no return from Malafat to count.
  const inMtb3a = fixedInMtb3a(item);
  if (!inMtb3a) leftWith = { before: requiredMissing(items).length };
  void trackPortal('malafat_fix_opened', { item: itemName(item.item), source: item.source, place, fix_in: inMtb3a ? 'mtb3a' : 'malafat' });
}

/** The contract's snake_case name of an item. */
const itemName = (item: MissingItem['item']): string => item.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);


/**
 * Re-read the setup (and the details it lists) when the person returns to this tab after opening a Malafat link, and
 * count how many items it still lacked. Mounted once per screen that shows missing items.
 */
export function useMalafatReturn(profileId: string, enabled: boolean): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const back = () => {
      if (document.visibilityState === 'hidden' || !leftWith) return;
      const { before } = leftWith;
      leftWith = null;
      void Promise.all([queryClient.refetchQueries({ queryKey: setupKey(profileId) }), queryClient.invalidateQueries({ queryKey: issuerKey(profileId) })]).then(() => {
        const after = requiredMissing(queryClient.getQueryData<IssuingSetup>(setupKey(profileId))?.missingItems).length;
        void trackPortal('malafat_setup_returned', { missing_before: before, missing_after: after });
      });
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      window.removeEventListener('focus', back);
      document.removeEventListener('visibilitychange', back);
    };
  }, [profileId, enabled, queryClient]);
}
