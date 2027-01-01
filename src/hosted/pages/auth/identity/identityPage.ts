/**
 * BAR-38 (ADR-720): the way to the Barmajiyat page (`id.brmajiyat.com`) and back. The contract is
 * `.claude/designs/bar-38-hosted-page-contract.md`: the page returns the Firebase ID token in the URL fragment, with the
 * `state` this module made. The fragment is read once and removed; the token lives in memory only.
 */

export const IDENTITY_RETURN_PATH = '/identity/return';
/** The page's address when a build sets none. */
export const DEFAULT_IDENTITY_PAGE_ORIGIN = 'https://id.brmajiyat.com';
const STATE_KEY = 'mtb3a.identity.pending';
const STATE_MIN_LENGTH = 16;
/** An unanswered redirect is forgotten after this long. */
const PENDING_TTL_MS = 30 * 60_000;

/** A build-time value read through a typeof guard (ADR-076): the test runner defines none. */
export function identityPageOrigin(): string {
  const set = typeof __IDENTITY_PAGE_ORIGIN__ !== 'undefined' ? __IDENTITY_PAGE_ORIGIN__ : '';
  return (set || DEFAULT_IDENTITY_PAGE_ORIGIN).replace(/\/+$/, '');
}

export type IdentityMode = 'signin' | 'manage' | 'confirm';
export type IdentityLocale = 'ar' | 'en' | 'he';

interface Pending {
  state: string;
  next?: string;
  /** Asked with a session open (the Barmajiyat door): the answer links that account and never starts one. */
  door?: true;
  /** MUT-2586: "Confirm it's you": the answer confirms the open session and signs nobody in. */
  confirm?: true;
  /** The account page (MUT-1784): the person goes back to where they were, whatever it answers. */
  manage?: true;
  at: number;
}

export function newState(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function identityPageUrl(opts: { mode: IdentityMode; locale: IdentityLocale; state: string; origin?: string; portalOrigin?: string; add?: 'passkey' }): string {
  const portal = opts.portalOrigin ?? window.location.origin;
  const url = new URL('/', opts.origin ?? identityPageOrigin());
  url.searchParams.set('app', 'mtb3a');
  url.searchParams.set('return', `${portal}${IDENTITY_RETURN_PATH}`);
  url.searchParams.set('state', opts.state);
  url.searchParams.set('mode', opts.mode);
  url.searchParams.set('locale', opts.locale);
  if (opts.add) url.searchParams.set('add', opts.add);
  return url.toString();
}

/** Remember what we asked for (one answer per state). */
function rememberState(next?: string, door?: boolean, mode?: IdentityMode): string {
  const state = newState();
  const pending: Pending = { state, at: Date.now(), ...(next ? { next } : {}), ...(door ? { door: true } : {}), ...(mode === 'confirm' ? { confirm: true } : {}), ...(mode === 'manage' ? { manage: true } : {}) };
  sessionStorage.setItem(STATE_KEY, JSON.stringify(pending));
  return state;
}

/**
 * BAR-58: an ID token got in place (the passkey ceremony run on this page) takes the same road as one the Barmajiyat
 * page returns: the fragment to `/identity/return`, with a state made here, so the link, start and second-step screens
 * are the one set. Returns the fragment (no leading `#`).
 */
export function handOffIdToken(idToken: string, next?: string): string {
  return new URLSearchParams({ idToken, state: rememberState(next) }).toString();
}

/** Remember what we asked for, then go. `next` is where the person was headed (a safe in-app path). */
export function goToIdentityPage(opts: { mode: IdentityMode; locale: IdentityLocale; next?: string | undefined; add?: 'passkey'; door?: boolean }): void {
  const state = rememberState(opts.mode === 'manage' ? (opts.next ?? `${window.location.pathname}${window.location.search}`) : opts.next, opts.door, opts.mode);
  window.location.assign(identityPageUrl({ mode: opts.mode, locale: opts.locale, state, ...(opts.add ? { add: opts.add } : {}) }));
}

const ANSWER_WITHIN_MS = 8_000;
/** Whether the Barmajiyat page answers at all (the reply itself is opaque). The server's PORTAL_CSP names its origin. */
export async function identityPageAnswers(): Promise<boolean> {
  try {
    await fetch(`${identityPageOrigin()}/`, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
    return true;
  } catch {
    return false;
  }
}

export type IdentityReturn =
  | { kind: 'token'; idToken: string; next?: string; door?: true; confirm?: true }
  | { kind: 'done'; what: 'passkey'; next?: string }
  /** Back from the account page with nothing to do here: a token in it may be another account's and is never returned. */
  | { kind: 'managed'; next?: string }
  | { kind: 'error'; error: 'cancelled' | 'failed' | 'state_invalid'; next?: string; door?: true; confirm?: true };

/**
 * Read the fragment the page sent back. The pending record is consumed either way: a state answers once. A missing,
 * short, expired or different state is `state_invalid` and the token in it is never returned.
 */
export function identityReturnOf(hash: string, now: number = Date.now()): IdentityReturn {
  const raw = sessionStorage.getItem(STATE_KEY);
  sessionStorage.removeItem(STATE_KEY);
  let pending: Pending | null = null;
  try {
    pending = raw ? (JSON.parse(raw) as Pending) : null;
  } catch {
    pending = null;
  }
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state = params.get('state');
  const valid = pending !== null && state !== null && state.length >= STATE_MIN_LENGTH && state === pending.state && now - pending.at <= PENDING_TTL_MS;
  // However long the account page stayed open: nothing it returns is used here.
  if (pending?.manage && !(valid && params.get('done') === 'passkey')) return { kind: 'managed', ...(pending.next ? { next: pending.next } : {}) };
  if (!valid || pending === null) return { kind: 'error', error: 'state_invalid' };
  const next = pending.next;
  const door = { ...(pending.door ? { door: true as const } : {}), ...(pending.confirm ? { confirm: true as const } : {}) };
  const idToken = params.get('idToken');
  if (idToken) return { kind: 'token', idToken, ...(next ? { next } : {}), ...door };
  if (params.get('done') === 'passkey') return { kind: 'done', what: 'passkey', ...(next ? { next } : {}) };
  return { kind: 'error', error: params.get('error') === 'cancelled' ? 'cancelled' : 'failed', ...((pending.door || pending.confirm) && next ? { next } : {}), ...door };
}

/** `a•••@studio.ps`: enough to recognise the address, not to read it out. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1) return email;
  return `${email[0]}•••${email.slice(at)}`;
}

/** ADR-720 d4: the passkey offer comes once after claiming, then at most twice more, 30 days apart. */
const OFFER_KEY = 'mtb3a.identity.passkey-offer';
const OFFER_MAX = 3;
const OFFER_GAP_MS = 30 * 24 * 3_600_000;
interface Offer {
  shown: number;
  lastAt: number;
}
function readOffer(): Offer {
  try {
    const parsed = JSON.parse(localStorage.getItem(OFFER_KEY) ?? 'null') as Offer | null;
    if (parsed && Number.isFinite(parsed.shown) && Number.isFinite(parsed.lastAt)) return parsed;
  } catch {
    /* unreadable: as never shown */
  }
  return { shown: 0, lastAt: 0 };
}
export const passkeyOffer = {
  due(now: number = Date.now()): boolean {
    const o = readOffer();
    return o.shown < OFFER_MAX && (o.shown === 0 || now - o.lastAt >= OFFER_GAP_MS);
  },
  shown(now: number = Date.now()): void {
    const o = readOffer();
    localStorage.setItem(OFFER_KEY, JSON.stringify({ shown: o.shown + 1, lastAt: now }));
  },
  /** Taken: never again. */
  done(): void {
    localStorage.setItem(OFFER_KEY, JSON.stringify({ shown: OFFER_MAX, lastAt: Date.now() }));
  },
};
