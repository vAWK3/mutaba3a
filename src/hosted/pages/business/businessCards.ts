import type { ProfilePageRow } from '../profile/profileSections';
import type { ProfileSection } from '../../shell/youRoutes';

/**
 * MUT-2540, redrawn by MUT-2617 (alternative A): the Business page's cards in groups. MUT-2507: Business, People and Money, as the shared
 * Barmajiyat business page has them, plus Data. Which ones a person has is the settings page's own rule (`profilePageRows`); this only says where each sits.
 * Pure. A section added there without a group fails the types, so nothing about a business can drop out of its page.
 */
export type BusinessGroup = 'business' | 'people' | 'money' | 'data';
export type BusinessCardId = ProfileSection | 'team' | 'bill' | 'priceList' | 'copies';

const GROUP_OF: Record<BusinessCardId, BusinessGroup> = {
  details: 'business',
  brand: 'business',
  papers: 'business',
  team: 'people',
  accountant: 'people',
  employees: 'people',
  invoicing: 'money',
  priceList: 'money',
  accounts: 'money',
  categories: 'money',
  bill: 'money',
  import: 'data',
  copies: 'data',
  export: 'data',
};
const ORDER = Object.keys(GROUP_OF) as BusinessCardId[];
export const BUSINESS_GROUPS: readonly BusinessGroup[] = ['business', 'people', 'money', 'data'];

export function businessCards(rows: readonly ProfilePageRow[], priceList: boolean, copies = false): Array<{ group: BusinessGroup; cards: BusinessCardId[] }> {
  const has = new Set<BusinessCardId>([...rows.map((row) => (row.kind === 'section' ? row.id : row.kind)), ...(priceList ? (['priceList'] as const) : []), ...(copies ? (['copies'] as const) : [])]);
  return BUSINESS_GROUPS.map((group) => ({ group, cards: ORDER.filter((id) => GROUP_OF[id] === group && has.has(id)) })).filter(({ cards }) => cards.length > 0);
}
