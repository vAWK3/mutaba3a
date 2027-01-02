import { EMAIL_SHAPE } from '../pages/auth/selfService';

/** The longest address mail allows (RFC 5321). */
const LONGEST = 254;

interface LocationLike {
  pathname: string;
  search: string;
  hash: string;
}
interface HistoryLike {
  state: unknown;
  replaceState(data: unknown, unused: string, url?: string): void;
}

/** The address in `#email=…`, or null: anything that isn't plausibly one is ignored. */
function emailOf(hash: string): string | null {
  if (!hash.startsWith('#email=')) return null;
  let value: string;
  try {
    // Not URLSearchParams: it would read a `+` in the address as a space.
    value = decodeURIComponent(hash.slice('#email='.length)).trim();
  } catch {
    return null;
  }
  // Control characters are no part of an address.
  const plausible = value.length <= LONGEST && EMAIL_SHAPE.test(value) && !/\p{C}/u.test(value);
  return plausible ? value : null;
}

/**
 * MUT-2765 (Basel, 2027-01-02): the phone app opens `/recover#email=…` with what was typed at sign-in. Reads it and takes
 * the fragment off the address at once, whatever it holds. Call before anything else at the portal's start, so no router,
 * error report or count ever reads it; the value is only ever put in the field, never sent from here.
 */
export function takeLinkedEmail(location: LocationLike = window.location, history: HistoryLike = window.history): string | null {
  if (location.pathname.replace(/\/+$/, '') !== '/recover' || !location.hash) return null;
  const email = emailOf(location.hash);
  history.replaceState(history.state, '', `${location.pathname}${location.search}`);
  return email;
}
