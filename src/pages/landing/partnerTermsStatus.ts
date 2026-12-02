import { getLocale, type Language } from '../../lib/i18n';

/**
 * MUT-1065 (epic MUT-579): whether the partner terms are in force. The operator makes them final in the console with no
 * deploy, so /partner-terms asks the portal's public `GET /v1/partner-terms` on every visit (the way the landing asks
 * `/v1/self-service`, signupDoor.ts). The request stays CORS-simple (a GET, no credentials, no custom headers).
 *
 * Anything but a clear FINAL for this very version (no portal URL, an error, an odd body, a slow server, another
 * version) reads as DRAFT: the page never says "in force" by mistake.
 */
export const PARTNER_TERMS_STATUS_TIMEOUT_MS = 3000;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type PartnerTermsStatus = { state: 'DRAFT' } | { state: 'FINAL'; finalAt: string };

export const DRAFT_STATUS: PartnerTermsStatus = { state: 'DRAFT' };

export async function fetchPartnerTermsStatus(portalUrl: string, version: string, fetchFn: FetchLike = fetch): Promise<PartnerTermsStatus> {
  if (!portalUrl) return DRAFT_STATUS;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), PARTNER_TERMS_STATUS_TIMEOUT_MS);
  try {
    const res = await fetchFn(`${portalUrl}/v1/partner-terms`, { credentials: 'omit', cache: 'no-store', signal: abort.signal });
    if (!res.ok) return DRAFT_STATUS;
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) return DRAFT_STATUS;
    const status = body as { version?: unknown; state?: unknown; finalAt?: unknown };
    if (status.version !== version || status.state !== 'FINAL' || typeof status.finalAt !== 'string' || Number.isNaN(Date.parse(status.finalAt))) return DRAFT_STATUS;
    return { state: 'FINAL', finalAt: status.finalAt };
  } catch {
    return DRAFT_STATUS;
  } finally {
    clearTimeout(timer);
  }
}

/** The company's day: an instant (the time the operator made the terms final) reads as the date in Israel. */
const COMPANY_ZONE = 'Asia/Jerusalem';

/**
 * "2 كانون الأول 2026" / "December 2, 2026": Levantine months in Arabic (getLocale). A calendar date (the version) is read in
 * UTC so no zone moves it; an instant is the day in Israel.
 */
export function partnerTermsDay(value: string, language: Language): string {
  const calendar = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const date = new Date(calendar ? `${value}T00:00:00Z` : value);
  return new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'long', year: 'numeric', timeZone: calendar ? 'UTC' : COMPANY_ZONE }).format(date);
}
