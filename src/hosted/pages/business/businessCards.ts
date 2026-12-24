import type { ProfilePageRow } from '../profile/profileSections';
import type { ProfileSection } from '../../shell/youRoutes';

/**
 * MUT-2540: the Business page's cards, grouped as the approved design: People, The business, Issuing. Which ones a person
 * has is the settings page's own rule (`profilePageRows`); this only says where each sits. Pure. A section added there
 * without a group fails the test, so nothing about a business can drop out of its page.
 */
export type BusinessGroup = 'people' | 'business' | 'issuing';
export type BusinessCard = { id: ProfileSection | 'team' | 'priceList' | 'copies' };

const GROUP_OF: Record<BusinessCard['id'], BusinessGroup> = {
  employees: 'people',
  owners: 'people',
  accountant: 'people',
  team: 'people',
  members: 'people',
  details: 'business',
  business: 'business',
  papers: 'business',
  brand: 'business',
  accounts: 'business',
  categories: 'business',
  invoicing: 'issuing',
  priceList: 'issuing',
  copies: 'issuing',
  import: 'issuing',
  export: 'issuing',
};
const ORDER = Object.keys(GROUP_OF) as BusinessCard['id'][];
const GROUPS: readonly BusinessGroup[] = ['people', 'business', 'issuing'];

export function businessCards(rows: readonly ProfilePageRow[], priceList: boolean, copies = false): Array<{ group: BusinessGroup; cards: BusinessCard['id'][] }> {
  const has = new Set<BusinessCard['id']>([...rows.map((row) => (row.kind === 'team' ? ('team' as const) : row.id)), ...(priceList ? (['priceList'] as const) : []), ...(copies ? (['copies'] as const) : [])]);
  return GROUPS.map((group) => ({ group, cards: ORDER.filter((id) => GROUP_OF[id] === group && has.has(id)) })).filter(({ cards }) => cards.length > 0);
}
