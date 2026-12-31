import { useLocation } from '@tanstack/react-router';
import type { HostedProfile } from '../../api/client';
import { useBooks } from '../../data/booksMonths';
import { useConversationsOn } from '../../conversations/useConversations';
import { useAccountantMessagesOn } from '../../data/accountantMessageQueries';
import { useStatementsAvailability } from '../../data/bankStatementQueries';
import { useClientBilling } from '../../data/clientFeesQueries';
import { useUnassignedCount } from '../../data/unassignedQueries';
import { useMoneyInOn } from '../../data/moneyIn';
import { useRegularItems } from '../../data/moneyInQueries';
import { useDeskWaitingList, useWaitingList } from '../../data/waitingQueries';
import { useYouRecords } from '../../data/youRecords';
import { billingGateOf } from '../../data/trialPrompt';
import { isAccountantRole } from '../../pages/client-books/clientBooksRules';
import { officeOf, onlySubmitsToOffice } from '../../pages/client-books/managerRules';
import { useUnreadConversations } from '../../pages/client-books/messages/useUnreadConversations';
import { useIsReviewer } from '../../reviews/useReviews';
import { usePortalNav } from '../../session/features';
import { useMe } from '../../session/me';
import { deskPlaceOf, deskPlacesFor, isDeskPath, navKindOf, placeOf, placePath, placesFor, type PlaceGroup, type PlaceIcon } from '../places';

/** One entry of the sidebar, ready to draw. */
export interface NavItem {
  id: string;
  to: string;
  search?: Record<string, string>;
  label: string;
  icon: PlaceIcon;
  count: number;
}
export interface NavSection {
  group: PlaceGroup | 'office';
  items: NavItem[];
}
export interface NavModel {
  sections: NavSection[];
  /** The entry the open page belongs to. */
  lit: string | null;
  /** The entries of the narrow screen's bar, in order; the rest are under All places. */
  bar: string[];
  desk: boolean;
}

/** The narrow bar: the design's picks per kind of person. Entries the person doesn't have are skipped. */
const BAR = { business: ['home', 'income', 'expenses'], you: ['home', 'goals', 'expenses'], personal: ['home', 'expenses', 'income'], submitter: ['expenses'], desk: ['clients', 'messages'] } as const;

/** The accountant's desk belongs to the role, or to a member of an accounting office. */
export function useDeskOpen(): boolean {
  const me = useMe();
  const nav = usePortalNav();
  if (nav && onlySubmitsToOffice(me)) return false;
  return isAccountantRole(me) || officeOf(me) !== null;
}

function useDeskSections(on: boolean): NavSection[] {
  const me = useMe();
  const office = officeOf(me);
  const messages = useAccountantMessagesOn(on && isAccountantRole(me)).data != null;
  const conversations = useConversationsOn();
  const unread = useUnreadConversations(on && messages);
  const billing = useClientBilling(on && office !== null).query.data != null;
  const reviewer = useIsReviewer();
  const waiting = useDeskWaitingList(on).data;
  if (!on) return [];
  const teamOf = office && office.role !== 'SUBMITTER' ? office.profileId : null;
  return deskPlacesFor({ waiting: waiting !== null, messages, fees: billing && office !== null, reviewer, teamOf }).map(({ group, places }) => ({
    group,
    items: places.map((place) => {
      const [to, query] = place.path.split('?');
      const search = query ? { ...Object.fromEntries(new URLSearchParams(query)), ...(place.id === 'messages' ? { tab: conversations ? 'conversations' : 'templates' } : {}) } : undefined;
      return { id: place.id, to, ...(search ? { search } : {}), label: place.label, icon: place.icon, count: place.id === 'messages' ? unread : place.id === 'waiting' ? (waiting?.total ?? 0) : 0 };
    }),
  }));
}

/** What the sidebar shows here: the desk's places on the desk, the open profile's otherwise. Counts come from reads the pages already share. */
export function useNavSections(profile: HostedProfile | null): NavModel {
  const me = useMe();
  const pathname = useLocation({ select: (location) => location.pathname });
  const view = useLocation({ select: (location) => (location.search as Record<string, unknown>).view });
  const desk = isDeskPath(pathname);
  const deskSections = useDeskSections(desk);
  const kind = profile ? navKindOf(profile) : null;
  const locked = profile !== null && billingGateOf(me, profile) === 'locked';
  const reads = !desk && profile !== null && !locked && kind !== 'submitter';
  const statements = useStatementsAvailability(profile?.id ?? '', reads).availability !== 'off';
  // MUT-2542: the page's own read, a submitter's included (what came back to them)
  const waiting = useWaitingList(profile?.id ?? '', !desk && profile !== null && !locked).data?.total ?? 0;
  const unassigned = useUnassignedCount(profile?.id ?? '', reads && kind === 'business');
  const records = useYouRecords(profile?.id ?? '', !desk && kind === 'you');
  // MUT-2622: You's Income reads Money in, and a month still asked about counts in Waiting for you.
  const moneyIn = useMoneyInOn(profile) && !desk;
  const asked = useRegularItems(profile?.id ?? '', moneyIn && !locked).data?.questions?.length ?? 0;
  // MUT-2817: the months and what is left in them
  const books = useBooks(desk ? null : profile);
  if (desk) return { sections: deskSections, lit: deskPlaceOf(pathname, view), bar: [...BAR.desk], desk };
  if (!profile || !kind) return { sections: [], lit: null, bar: [], desk };
  const sections = placesFor({ profile, features: me.user.features, locked, statements, records, books: books !== null }).map(({ group, places }) => ({
    group,
    items: places.map((place) => ({ id: place.id, to: placePath(profile.id, place), label: moneyIn && place.id === 'income' ? 'hosted.moneyIn.title' : place.label, icon: place.icon, count: place.id === 'waiting' ? waiting + asked : place.id === 'unassigned' ? unassigned : place.id === 'books' ? (books?.left ?? 0) : 0 })),
  }));
  // Without Goals, You's bar has Income in its place
  const has = (id: string) => sections.some((section) => section.items.some((item) => item.id === id));
  const bar = kind === 'you' ? BAR.you.map((id) => (id === 'goals' && !has(id) ? 'income' : id)) : locked ? ['business'] : [...BAR[kind]];
  return { sections, lit: placeOf(pathname), bar, desk };
}
