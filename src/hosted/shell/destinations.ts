/**
 * The portal's destinations (MUT-424, ADR-192; MUT-1202, ADR-426): Home, Income, Expenses, Customers (MUT-1430, ADR-486). Every URL stays as it was (E1: the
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
  { key: 'expenses', path: '/expenses' },
  { key: 'customers', path: '/clients' },
] as const;

export type Destination = (typeof DESTINATIONS)[number]['key'];

/** The first segment after `/p/:id` (home is the bare path) → the destination it sits in or under. */
const DESTINATION_OF_SEGMENT: Record<string, Destination> = {
  '': 'home',
  owed: 'income',
  receivables: 'income',
  // MUT-1430: Received, To issue and Documents are Income's tabs
  payments: 'income',
  documents: 'income',
  expenses: 'expenses',
  // MUT-2550: Statements' own place, in the sidebar; the pill reaches the same list from Expenses
  statements: 'expenses',
  // MUT-2251: a supplier's page lights Expenses.
  vendors: 'expenses',
  // MUT-1062: Books check is a tab after Receipts, so Expenses stays lit
  check: 'expenses',
  // MUT-1491: To review is a tab beside Books check, so Expenses stays lit
  review: 'expenses',
  // MUT-2542: To review's page under the sidebar; without it the address leads to /review
  waiting: 'expenses',
  // MUT-2547: Unassigned's page, under the sidebar only; without it the address opens Home
  unassigned: 'expenses',
  clients: 'customers',
  // MUT-2217: the price list sits under Income
  'price-list': 'income',
};

/**
 * Pages that deliberately light no destination: Reports opens from its own icon (eng review R2, MUT-426), the You
 * page from the You island (MUT-425), Currency exchange, Projects (MUT-1457) and Events (MUT-2472) from the ✦ Special menu, Firm and a profile’s settings (MUT-1657) from the profile chip’s sheet (MUT-1430); Business (MUT-2540), Cheques (MUT-2549) and Suppliers (MUT-2551) from the new sidebar only. A route that is neither here nor mapped above fails the route-walking test.
 */
export const NO_DESTINATION: ReadonlySet<string> = new Set(['reports', 'ledger', 'budget', 'you', 'settings', 'conversions', 'firm', 'profiles', 'matters', 'projects', 'events', 'business', 'cheques', 'suppliers', 'quotes', 'goals', 'books']);

const PROFILE_SEGMENT = 'p';

/** The destination a portal path belongs to, or null outside a profile, on an exception, or on an unknown page. */
export function destinationOf(pathname: string): Destination | null {
  const [, first, , section = ''] = pathname.split(/[?#]/)[0].split('/');
  if (first !== PROFILE_SEGMENT) return null;
  return Object.hasOwn(DESTINATION_OF_SEGMENT, section) ? DESTINATION_OF_SEGMENT[section] : null;
}

/** MUT-2073 (ADR-603): Income's pill always opens `/owed`, which is Documents on a business profile; ADR-457 d7's Invoices-first target is gone. */
export function destinationPath(profileId: string, destination: Destination): string {
  const entry = DESTINATIONS.find((d) => d.key === destination);
  return `/p/${profileId}${entry?.path ?? ''}`;
}
