import { asciiDigits, foldText } from '../../../lib/text/searchFold';
import type { HostedProfile, Me, Schemas } from '../../api/client';
import { billingGateOf } from '../../data/trialPrompt';
import type { NavModel } from '../nav/useNavSections';
import { navKindOf } from '../places';

/** MUT-2546 (ADR-765): what the search offers and where a result opens. Pure; what a person may find is the server's. */
export type SearchItem = Schemas['SearchItem'];
export type SearchKind = Schemas['SearchGroup']['kind'];
/** Each group is headed by the name of its place. */
export const GROUP_TITLE: { readonly [Kind in SearchKind]: string } = {
  customers: 'hosted.nav.places.customers',
  suppliers: 'hosted.nav.places.suppliers',
  quotes: 'hosted.nav.places.quotes',
  documents: 'hosted.documents.title',
  expenses: 'hosted.nav.places.expenses',
  bills: 'hosted.bills.tab',
  cheques: 'hosted.nav.places.cheques',
  projects: 'hosted.nav.places.projects',
  matters: 'hosted.nav.places.matters',
};
export type ClientMatch = Schemas['ClientSearchMatch'];

/** `q`'s most, and the least that asks the server (server/src/search/global-search.ts). */
export const MAX_QUERY = 80;
const MIN = 2;

export function searchReady(typed: string): boolean {
  const ascii = asciiDigits(typed.trim());
  if (/^[\d\s.,+()\-/]+$/.test(ascii)) return ascii.replace(/\D/g, '').length >= MIN;
  return foldText(typed).length >= MIN;
}

export type SearchScope = { kind: 'business'; profileId: string; name: string; names?: HostedProfile['names'] } | { kind: 'all' } | { kind: 'clients' };

/**
 * Where a search from this page can look, the first one chosen: the open profile, and every business of the person when
 * there is another one to look in. On the accountant's desk, their clients. A locked profile answers no reads.
 */
export function scopesOf(me: Me, profile: HostedProfile | null, desk: boolean, deskOpen: boolean): SearchScope[] {
  if (desk) return [{ kind: 'clients' }];
  const here = profile && billingGateOf(me, profile) !== 'locked' ? profile : null;
  const elsewhere = me.profiles.some((p) => p.id !== here?.id && navKindOf(p) !== 'personal' && navKindOf(p) !== 'you' && billingGateOf(me, p) !== 'locked');
  const scopes: SearchScope[] = [...(here ? [{ kind: 'business' as const, profileId: here.id, name: here.name, names: here.names }] : []), ...(elsewhere ? [{ kind: 'all' as const }] : [])];
  if (scopes.length > 0) return scopes;
  if (deskOpen) return [{ kind: 'clients' }];
  const first = profile === null ? me.profiles.find((p) => billingGateOf(me, p) !== 'locked') : undefined;
  return first ? [{ kind: 'business', profileId: first.id, name: first.name, names: first.names }] : [];
}

export interface PageMatch {
  id: string;
  label: string;
  to: string;
  search?: Record<string, string>;
}

/** The pages of the sidebar whose name holds what is typed, and Settings. */
export function pagesMatching(typed: string, model: NavModel, settings: { to: string; label: string }, t: (key: string) => string): PageMatch[] {
  const needle = foldText(typed);
  if (needle.length < MIN) return [];
  const pages: PageMatch[] = model.sections.flatMap((section) => section.items).map(({ id, to, search, label }) => ({ id, to, label: t(label), ...(search ? { search } : {}) }));
  return [...pages, { id: 'settings', ...settings }].filter((page) => foldText(page.label).includes(needle));
}

/** Records with a drawer of their own open over the page (`?found=`); the others are pages, and Back returns. */
export type FoundKind = 'expense' | 'bill' | 'cheque_in' | 'cheque_out' | 'document' | 'draft';
export type Target = { at: 'over'; found: string; page: string } | { at: 'page'; to: string; search?: Record<string, string> };

/** `page`: the list the drawer opens over when the record is another business's. */
export function targetOf(kind: SearchKind, item: Pick<SearchItem, 'id' | 'profileId' | 'draft' | 'direction'>): Target {
  const base = `/p/${item.profileId}`;
  const over = (found: FoundKind, page: string): Target => ({ at: 'over', found: `${found}:${item.id}`, page: `${base}${page}` });
  switch (kind) {
    case 'customers':
      return { at: 'page', to: `${base}/clients/${item.id}` };
    case 'suppliers':
      return { at: 'page', to: `${base}/vendors/${item.id}` };
    case 'projects':
      return { at: 'page', to: `${base}/projects/${item.id}` };
    case 'matters':
      return { at: 'page', to: `${base}/matters`, search: { matter: item.id } };
    case 'quotes':
      return over(item.draft ? 'draft' : 'document', '/quotes');
    case 'documents':
      return over('document', '/owed');
    case 'expenses':
      return over('expense', '/expenses');
    case 'bills':
      return over('bill', '/expenses');
    case 'cheques':
      return over(item.direction === 'ISSUED' ? 'cheque_out' : 'cheque_in', '/cheques');
  }
}

const FOUND_KINDS: readonly FoundKind[] = ['expense', 'bill', 'cheque_in', 'cheque_out', 'document', 'draft'];
export function parseFound(found: unknown): { kind: FoundKind; id: string } | null {
  if (typeof found !== 'string') return null;
  const [kind, id] = found.split(':');
  const known = FOUND_KINDS.find((k) => k === kind);
  return known && id ? { kind: known, id } : null;
}

/** `/` opens the search: the character, or the key that carries it on a Hebrew or an Arabic keyboard. */
export const isSearchKey = (event: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey'>): boolean =>
  !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === '/' || (event.code === 'Slash' && (event.key === '.' || event.key === 'ظ')));
