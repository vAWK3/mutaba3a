import type { ApiError } from '../errors.js';

/**
 * MUT-578 (ADR-248): where a refused form post goes back to. The portal's downloads post a top-level form, so a refusal
 * would leave the portal on raw JSON; with a valid `returnTo` the stream answers 303 to that page and a fragment the
 * page reads. Only a same-origin portal path is trusted: never an open redirect.
 */
const PORTAL_PREFIXES = ['/share', '/client-books', '/p/'] as const;
const RETURN_TO_MAX = 512;

/** The path when it is a portal page of ours, else null. No scheme, no host, no fragment, no control or space. */
export function safeReturnTo(value: string | undefined): string | null {
  if (!value || value.length > RETURN_TO_MAX || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  // Whitespace, any control character (code <= 0x1f or 0x7f), a backslash or a fragment mark: refused
  if (/[\s\\#]/u.test(value) || [...value].some((ch) => ch.charCodeAt(0) <= 0x1f || ch.charCodeAt(0) === 0x7f)) return null;
  const path = value.split('?')[0]!;
  if (path.includes(':')) return null;
  const portal = PORTAL_PREFIXES.some((prefix) => (prefix.endsWith('/') ? path.startsWith(prefix) : path === prefix || path.startsWith(`${prefix}/`)));
  return portal ? value : null;
}

/** The fragment the page reads: UNAVAILABLE (404), BUSY with the minutes to wait (429), FAILED (anything else). */
export function refusalFragment(error: ApiError): string {
  if (error.status === 404) return 'download-error=UNAVAILABLE';
  if (error.status === 429) {
    const seconds = (error.details as { retryAfterSeconds?: unknown } | undefined)?.retryAfterSeconds;
    return `download-error=BUSY&retry=${typeof seconds === 'number' && seconds > 0 ? Math.ceil(seconds / 60) : 1}`;
  }
  return 'download-error=FAILED';
}
