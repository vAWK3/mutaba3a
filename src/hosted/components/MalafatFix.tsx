import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLinkIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { trackPortal } from '../analytics/portalAnalytics';
import type { IssuingSetup } from '../api/client';
import { fixUrlOf, requiredMissing, type MissingItem } from '../data/malafatFirm';
import { issuerKey, setupKey } from '../data/issuingQueries';

/**
 * MUT-727 (epic MUT-713, ux F1b): Fix in Malafat. The Partner's link opens Malafat on the field in a new tab; MTB3A stays
 * where it was, and re-reads the setup when the person comes back to the tab (no polling, no toast). The label names the
 * item for a screen reader; the server leaves `fixUrl` out for a Bookkeeper, so there is no link for them to render.
 */
export type FixPlace = 'setup' | 'drawer' | 'toast' | 'owed';

/** What the person left for Malafat with: how many required items were missing then. Module state, because the tab outlives any drawer. */
let leftWith: { before: number } | null = null;

export function noteFixOpened(item: MissingItem, items: readonly MissingItem[] | undefined, place: FixPlace): void {
  leftWith = { before: requiredMissing(items).length };
  void trackPortal('malafat_fix_opened', { item: itemName(item.item), source: item.source, place });
}

/** The contract's snake_case name of an item. */
const itemName = (item: MissingItem['item']): string => item.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export function MalafatFixLink({ item, items, place, label, variant = 'link' }: { item: MissingItem; items: readonly MissingItem[] | undefined; place: FixPlace; label?: string; variant?: 'link' | 'primary' }) {
  const t = useT();
  const href = fixUrlOf(item);
  if (!href) return null;
  const name = t(`hosted.malafat.item.${item.item}`);
  return (
    <a
      className={variant === 'primary' ? 'hp-link-button hp-mf-fix hp-mf-fix--primary' : 'hp-link hp-mf-fix'}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('hosted.malafat.fixAria', { item: name })}
      data-testid={`malafat-fix-${item.item}`}
      onClick={() => noteFixOpened(item, items, place)}
    >
      {label ?? t('hosted.malafat.fix')}
      <ExternalLinkIcon size={14} className="hp-mf-fix-icon" />
    </a>
  );
}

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
