import { useT } from '../../../lib/i18n/core';
import { usePortalNav } from '../../session/features';
import { useProfile } from '../../session/me';
import { PLACES, placePath } from '../places';

/** MUT-2540: the way back on a page that opens from Business (the team, the price list); with the sidebar off, what the page had. */
export function useBusinessBack<Fallback>(fallback: Fallback): { to: string; label: string } | Fallback {
  const t = useT();
  const nav = usePortalNav();
  const profile = useProfile();
  return nav ? { to: placePath(profile.id, PLACES.business), label: t(PLACES.business.label) } : fallback;
}
