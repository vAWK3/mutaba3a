import type { HostedProfile } from '../../api/client';
import { isSubmitter } from '../../data/roleAccess';
import { usePortalNav } from '../../session/features';

/** MUT-2551: the Suppliers page's address and who has it. */

export interface SuppliersSearch {
  q?: string;
  filter?: 'to-pay';
  category?: string;
  /** Add supplier is open (the + menu's way in). */
  newSupplier?: true;
}

export function parseSuppliers(raw: Record<string, unknown>): SuppliersSearch {
  const q = typeof raw.q === 'string' && raw.q !== '' ? raw.q : typeof raw.q === 'number' ? String(raw.q) : undefined;
  return {
    ...(q ? { q } : {}),
    ...(raw.filter === 'to-pay' ? { filter: 'to-pay' as const } : {}),
    ...(typeof raw.category === 'string' && raw.category !== '' ? { category: raw.category } : {}),
    ...(raw.newSupplier === true || raw.newSupplier === 1 || raw.newSupplier === '1' ? { newSupplier: true as const } : {}),
  };
}

/** The portal_nav switch, on a business the role sees whole. False = a supplier's page is reached and left as before. */
export function useSuppliersPlace(profile: Pick<HostedProfile, 'business' | 'role'>): boolean {
  return usePortalNav() && profile.business && !isSubmitter(profile);
}
