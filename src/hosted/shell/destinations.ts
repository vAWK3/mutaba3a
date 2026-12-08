/**
 * The portal's destinations (MUT-424, ADR-192; MUT-1202, ADR-426): Income, Received, Spent, Clients. Every URL stays as it was (E1: the
 * phone's universal links, the mail and Stripe landings and bookmarks all point at them), so a destination is a map
 * from a path's first segment under `/p/:id`, not a URL prefix: `/receivables` lights Owed without being nested
 * under it. Pure, so every rule is a unit test; MUT-426's floating pill uses it.
 *
 * MUT-657 (E-1/E-2): home takes the bare path and is the pill's first item; Owed's overview moved to `/owed` (a bare
 * `?currency=` still redirects there, so no old link breaks).
 */

export const DESTINATIONS = [
  { key: 'home', path: '' },
  { key: 'income', path: '/owed' },
  { key: 'received', path: '/payments' },
  { key: 'spent', path: '/expenses' },
  { key: 'clients', path: '/clients' },
  // MUT-1130 (MUT-298 DR1): a firm's owner and bookkeeper only (data/roleAccess.ts `destinationsFor`)
  { key: 'firm', path: '/firm' },
] as const;

export type Destination = (typeof DESTINATIONS)[number]['key'];

/** The first segment after `/p/:id` (home is the bare path) → the destination it sits in or under. */
const DESTINATION_OF_SEGMENT: Record<string, Destination> = {
  '': 'home',
  owed: 'income',
  receivables: 'income',
  payments: 'received',
  conversions: 'received',
  expenses: 'spent',
  // MUT-1062: Books check is a tab after Receipts, so Spent stays lit
  check: 'spent',
  clients: 'clients',
  documents: 'clients',
  firm: 'firm',
};

/**
 * Pages that deliberately light no destination: Reports opens from its own icon (eng review R2, MUT-426), and the You
 * page from the You island (MUT-425). A route that is neither here nor mapped above fails the route-walking test.
 */
export const NO_DESTINATION: ReadonlySet<string> = new Set(['reports', 'you']);

const PROFILE_SEGMENT = 'p';

/** The destination a portal path belongs to, or null outside a profile, on an exception, or on an unknown page. */
export function destinationOf(pathname: string): Destination | null {
  const [, first, , section = ''] = pathname.split(/[?#]/)[0].split('/');
  if (first !== PROFILE_SEGMENT) return null;
  return Object.hasOwn(DESTINATION_OF_SEGMENT, section) ? DESTINATION_OF_SEGMENT[section] : null;
}

/** MUT-1296 (Q8): where Income opens while the profile issues its invoices elsewhere and the inbox serves it. */
const INCOME_FIRST_PATH = '/owed/invoices';

/** `incomeFirst` (MUT-1296): Income opens on its Invoices tab; `/owed` stays its Owed tab and both light Income. */
export function destinationPath(profileId: string, destination: Destination, options: { incomeFirst?: boolean } = {}): string {
  if (destination === 'income' && options.incomeFirst) return `/p/${profileId}${INCOME_FIRST_PATH}`;
  const entry = DESTINATIONS.find((d) => d.key === destination);
  return `/p/${profileId}${entry?.path ?? ''}`;
}
