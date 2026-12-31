import type { HostedProfile } from '../api/client';
import { isSubmitter, maySeeExpenseGroups, maySeeProjects } from '../data/roleAccess';
import { LEDGER_FEATURE } from '../data/ledgerFeature';
import { BUDGET_FEATURE } from '../pages/budget/budgetRules';
import { EXPENSE_EVENTS_FEATURE, PROJECTS_FEATURE, SAVINGS_GOALS_FEATURE } from '../session/features';

/**
 * The portal's places (MUT-2540, epic MUT-2445, ADR-757): what the sidebar lists, for whom, in which group, and which
 * place a page lights. Pure data and rules, so every role is a unit test; the shell only draws what `placesFor` says.
 *
 * To add a page: register it in `PLACES` (done for the whole approved design), put its segment in `PLACE_OF_SEGMENT`,
 * and turn its line in `PAGE_BUILT` to true once the route is in router.tsx. A place that is not built is left out.
 */

/**
 * The pages other tickets build. ONE LINE PER PLACE: `true` puts it in the sidebar. Until then the place is absent, or
 * shows today's page that does the same work (`TODAY`): today's address for Statements.
 */
export const PAGE_BUILT = {
  waiting: true,
  unassigned: true,
  quotes: true,
  cheques: true,
  statements: true,
  suppliers: true,
  goals: true,
  year: false,
} as const satisfies Partial<Record<PlaceId, boolean>>;

export type PlaceId =
  | 'home' | 'waiting' | 'books' | 'unassigned'
  | 'income' | 'quotes' | 'cheques' | 'expenses' | 'statements' | 'exchange'
  | 'customers' | 'suppliers'
  | 'goals' | 'year' | 'reports' | 'ledger' | 'budget' | 'matters' | 'projects' | 'events'
  | 'business';
export type PlaceGroup = 'top' | 'money' | 'people' | 'plan' | 'business';
/** Whose sidebar it is: a business, You (the person's own Personal, MUT-2455), another profile typed Personal, or a firm submitter. An accountant's desk has its own (`deskPlacesFor`). */
export type NavKind = 'business' | 'you' | 'personal' | 'submitter';
export type PlaceIcon =
  | 'home' | 'inbox' | 'missing' | 'income' | 'quote' | 'cheque' | 'expense' | 'statement' | 'convert' | 'people' | 'truck'
  | 'goal' | 'calendar' | 'insights' | 'ledger' | 'budget' | 'matter' | 'trip' | 'briefcase' | 'needsReview'
  | 'clientBooks' | 'messages' | 'fees' | 'employees' | 'books';

export interface Place<Id extends string = PlaceId> {
  id: Id;
  /** After `/p/:id` (a desk place: the whole address). */
  path: string;
  /** The key of its name in the dictionary. */
  label: string;
  icon: PlaceIcon;
}

const place = <Id extends PlaceId>(id: Id, path: string, icon: PlaceIcon): Place<Id> => ({ id, path, icon, label: `hosted.nav.places.${id}` });

export const PLACES: { readonly [Id in PlaceId]: Place<Id> } = {
  home: place('home', '', 'home'),
  waiting: place('waiting', '/waiting', 'inbox'),
  books: place('books', '/books', 'books'),
  unassigned: place('unassigned', '/unassigned', 'missing'),
  income: place('income', '/owed', 'income'),
  quotes: place('quotes', '/quotes', 'quote'),
  cheques: place('cheques', '/cheques', 'cheque'),
  expenses: place('expenses', '/expenses', 'expense'),
  statements: place('statements', '/statements', 'statement'),
  exchange: place('exchange', '/conversions', 'convert'),
  customers: place('customers', '/clients', 'people'),
  suppliers: place('suppliers', '/suppliers', 'truck'),
  goals: place('goals', '/goals', 'goal'),
  year: place('year', '/year', 'calendar'),
  reports: place('reports', '/reports', 'insights'),
  ledger: { ...place('ledger', '/ledger', 'ledger'), label: 'hosted.ledgerBooks.tab' },
  budget: place('budget', '/budget', 'budget'),
  matters: place('matters', '/matters', 'matter'),
  projects: place('projects', '/projects', 'matter'),
  events: place('events', '/events', 'trip'),
  business: place('business', '/business', 'briefcase'),
};

/** Today's page in a place whose own page is not built yet, so nothing reachable before the sidebar is lost. */
const TODAY: Partial<Record<PlaceId, Pick<Place, 'path' | 'label' | 'icon'>>> = {
  statements: { path: '/expenses/statements', label: PLACES.statements.label, icon: 'statement' },
};

const isBuilt = (id: PlaceId, built: Partial<Record<PlaceId, boolean>>): boolean => built[id] !== false;

/** The groups of each kind, in the design's order. A profile typed Personal that is not You keeps its pages. */
export const GROUPS: Record<NavKind, ReadonlyArray<{ group: PlaceGroup; places: readonly PlaceId[] }>> = {
  business: [
    { group: 'top', places: ['home', 'waiting', 'books', 'unassigned'] },
    { group: 'money', places: ['income', 'quotes', 'cheques', 'expenses', 'statements', 'exchange'] },
    { group: 'people', places: ['customers', 'suppliers'] },
    { group: 'plan', places: ['reports', 'ledger', 'budget', 'matters', 'projects', 'events'] },
    { group: 'business', places: ['business'] },
  ],
  you: [
    { group: 'top', places: ['home', 'waiting', 'books'] },
    { group: 'plan', places: ['goals', 'year', 'budget', 'events', 'projects', 'reports'] },
    { group: 'money', places: ['expenses', 'income', 'statements', 'exchange'] },
    { group: 'people', places: ['customers'] },
  ],
  personal: [
    { group: 'top', places: ['home', 'waiting', 'books'] },
    { group: 'plan', places: ['goals', 'year', 'reports', 'budget', 'matters', 'projects', 'events'] },
    { group: 'money', places: ['expenses', 'income', 'statements', 'exchange'] },
    { group: 'people', places: ['customers'] },
  ],
  submitter: [{ group: 'top', places: ['expenses', 'waiting'] }],
};

type NavProfile = Pick<HostedProfile, 'role' | 'type' | 'isPersonalDefault'> & Partial<Pick<HostedProfile, 'matters'>>;

export function navKindOf(profile: NavProfile): NavKind {
  if (isSubmitter(profile)) return 'submitter';
  if (profile.isPersonalDefault) return 'you';
  return profile.type === 'PERSONAL' ? 'personal' : 'business';
}

export interface YouRecords {
  customers: boolean;
  projects: boolean;
}

export interface PlaceFacts {
  profile: NavProfile;
  /** `/v1/me`'s features. */
  features: readonly string[];
  /** The profile is LOCKED: it has no pages but its own settings. */
  locked?: boolean;
  /** Statements are on for the profile (the server's answer). */
  statements?: boolean;
  /** You only: what it already holds. Customers and Projects show there only with records (Basel, 2026-12-25). */
  records?: YouRecords;
  /** MUT-2817: the server answers each month's steps for this profile. */
  books?: boolean;
  /** Tests only: which pages are built. */
  built?: Partial<Record<PlaceId, boolean>>;
}

/** The person's features and role decide; the server stays the authority. */
function allowed(id: PlaceId, { profile, features, statements = true, records, books = false, built = PAGE_BUILT }: PlaceFacts): boolean {
  const has = (feature: string) => features.includes(feature);
  if (navKindOf(profile) === 'you') {
    if (id === 'customers' && !records?.customers) return false;
    if (id === 'projects' && !records?.projects) return false;
    // Your year holds the budget once it is built
    if (id === 'budget' && isBuilt('year', built)) return false;
  }
  switch (id) {
    case 'books':
      return books;
    case 'statements':
      return statements;
    case 'unassigned':
      // Its files come through To review's inbox: without it the server has nothing to read
      return has('review_inbox');
    case 'quotes':
      return has('quotes');
    case 'cheques':
      return has('cheques');
    case 'goals':
      return navKindOf(profile) === 'you' && has(SAVINGS_GOALS_FEATURE);
    case 'year':
      return navKindOf(profile) === 'you';
    case 'budget':
      return has(BUDGET_FEATURE);
    case 'ledger':
      // MUT-1288: the firm's books are its Bookkeeper's; an owner is never shown them (ADR-564 G3)
      return profile.role === 'BOOKKEEPER' && has(LEDGER_FEATURE);
    case 'matters':
      // MUT-2612 (ADR-793): only where the server says the profile has Malafat's matters; anywhere else the word never shows
      return Boolean(profile.matters) && !isSubmitter(profile);
    case 'projects':
      return has(PROJECTS_FEATURE) && maySeeProjects(profile);
    case 'events':
      return maySeeExpenseGroups(profile) && (has(EXPENSE_EVENTS_FEATURE) || !has(PROJECTS_FEATURE));
    default:
      return true;
  }
}

export interface PlaceSection<Id extends string = PlaceId, Group extends string = PlaceGroup> {
  group: Group;
  places: Place<Id>[];
}

/** The sidebar of the open profile: only places this person can use and whose page exists; an empty group is dropped. */
export function placesFor(facts: PlaceFacts): PlaceSection[] {
  const built = facts.built ?? PAGE_BUILT;
  const kind = navKindOf(facts.profile);
  return GROUPS[kind].flatMap(({ group, places }) => {
    const shown = places.flatMap((id): Place[] => {
      if (facts.locked && kind !== 'you' && id !== 'business') return [];
      const done = isBuilt(id, built);
      const today = TODAY[id];
      if (!done && !today) return [];
      if (!allowed(id, facts)) return [];
      return [done ? PLACES[id] : { ...PLACES[id], ...today }];
    });
    return shown.length > 0 ? [{ group, places: shown }] : [];
  });
}

export const placePath = (profileId: string, target: Pick<Place, 'path'>): string => `/p/${profileId}${target.path}`;

/** The first segment after `/p/:id` and the place it sits in. */
const PLACE_OF_SEGMENT: Record<string, PlaceId> = {
  '': 'home',
  waiting: 'waiting',
  review: 'waiting',
  unassigned: 'unassigned',
  books: 'books',
  owed: 'income',
  receivables: 'income',
  payments: 'income',
  documents: 'income',
  quotes: 'quotes',
  cheques: 'cheques',
  expenses: 'expenses',
  // Books check is a tab of Expenses until Reports takes it
  check: 'expenses',
  statements: 'statements',
  conversions: 'exchange',
  clients: 'customers',
  suppliers: 'suppliers',
  vendors: 'suppliers',
  goals: 'goals',
  year: 'year',
  reports: 'reports',
  ledger: 'ledger',
  budget: 'budget',
  matters: 'matters',
  projects: 'projects',
  events: 'events',
  business: 'business',
  firm: 'business',
  'price-list': 'business',
};

/** Segments that deliberately light nothing: the person's own Settings. A route in neither fails the route-walking test. */
export const NO_PLACE: ReadonlySet<string> = new Set(['you', 'settings']);

/** The account-level Reports (every business together), outside a profile. */
const GLANCE_PATH = '/reports';

/** The place a page belongs to, or null (Settings, another profile's settings, a page outside any profile). */
export function placeOf(pathname: string, built: Partial<Record<PlaceId, boolean>> = PAGE_BUILT): PlaceId | null {
  const path = pathname.split(/[?#]/)[0].replace(/(.)\/+$/, '$1');
  if (path === GLANCE_PATH) return 'reports';
  const [, first, profileId, section = '', sub] = path.split('/');
  if (first !== 'p') return null;
  // A profile's own settings pages are Business's; another profile's belong to no place of this one
  if (section === 'profiles') return sub === profileId ? 'business' : null;
  if (section === 'expenses' && sub === 'statements') return 'statements';
  if (section === 'expenses' && sub === 'groups') return 'events';
  const id = Object.hasOwn(PLACE_OF_SEGMENT, section) ? PLACE_OF_SEGMENT[section] : null;
  // Until there is a list of suppliers, a supplier is opened from Expenses
  return id === 'suppliers' && !isBuilt('suppliers', built) ? 'expenses' : id;
}

/** ---------- The accountant's desk (outside any profile) ---------- */

export type DeskPlaceId = 'waiting' | 'clients' | 'messages' | 'fees' | 'reviews' | 'team';
export type DeskGroup = 'top' | 'office';

export interface DeskFacts {
  /** MUT-2542: false where the server has accountant access off, so the page would have nothing to read. */
  waiting: boolean;
  /** Accountant messages are on for this person. */
  messages: boolean;
  /** Client fees are on (an office member). */
  fees: boolean;
  reviewer: boolean;
  /** The accounting office whose Team page this person may open (an owner or a bookkeeper), else null. */
  teamOf: string | null;
}

const DESK = '/client-books';
const DESK_PLACES: { readonly [Id in Exclude<DeskPlaceId, 'team'>]: Place<Id> } = {
  waiting: { id: 'waiting', path: `${DESK}/waiting`, icon: 'inbox', label: 'hosted.nav.places.waiting' },
  clients: { id: 'clients', path: DESK, icon: 'clientBooks', label: 'hosted.nav.places.clients' },
  messages: { id: 'messages', path: `${DESK}?view=messages`, icon: 'messages', label: 'hosted.msg.title' },
  fees: { id: 'fees', path: `${DESK}?view=fees`, icon: 'fees', label: 'hosted.nav.places.fees' },
  reviews: { id: 'reviews', path: `${DESK}/reviews`, icon: 'needsReview', label: 'hosted.reviews.title' },
};

export function deskPlacesFor(facts: DeskFacts): PlaceSection<DeskPlaceId, DeskGroup>[] {
  const top: Place<DeskPlaceId>[] = [...(facts.waiting ? [DESK_PLACES.waiting] : []), DESK_PLACES.clients, ...(facts.messages ? [DESK_PLACES.messages] : [])];
  const office: Place<DeskPlaceId>[] = [
    ...(facts.fees ? [DESK_PLACES.fees] : []),
    ...(facts.reviewer ? [DESK_PLACES.reviews] : []),
    ...(facts.teamOf ? [{ id: 'team' as const, path: `/p/${facts.teamOf}/firm`, icon: 'employees' as const, label: 'hosted.firm.title' }] : []),
  ];
  return [{ group: 'top', places: top }, ...(office.length > 0 ? [{ group: 'office' as const, places: office }] : [])];
}

export const isDeskPath = (pathname: string): boolean => pathname === DESK || pathname.startsWith(`${DESK}/`);

export function deskPlaceOf(pathname: string, view: unknown): DeskPlaceId | null {
  if (!isDeskPath(pathname)) return null;
  if (pathname === `${DESK}/reviews`) return 'reviews';
  if (pathname === `${DESK}/waiting`) return 'waiting';
  if (pathname === DESK && (view === 'messages' || view === 'fees')) return view;
  return 'clients';
}
