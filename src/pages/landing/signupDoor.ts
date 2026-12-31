import { useEffect, useState } from 'react';
import { hostedPortalUrl } from '../../lib/goHosted';
import { portalHandoffLanguage } from '../../lib/i18n/languages';
import type { Language } from '../../lib/i18n/types';
import { referralFromBrowser } from '../../lib/analytics/refKind';
import { withSiteAcquisition, type SiteFrom, type SiteLinkInput, type SiteTool } from '../../lib/analytics/siteAcquisition';

/**
 * MUT-369 (D1–D3, D17): whether the landing shows "Create an account" (and, MUT-731, describes the free Starter
 * plan). The server decides: the portal's `GET /v1/self-service` says `signup: true` only while signup is switched on
 * and mail really goes out (MUT-368), and `starterPlan: true` only while STARTER_PLAN is on, so neither can drift from
 * its switch and neither needs a web release. Closed is the default and today's page: no
 * portal URL (tests, desktop), an error, an odd body or a slow server all leave the request form as the way in.
 *
 * Landing code only: the local app never imports this (ADR-024).
 */

/** A slow server reads as closed after this long, so the page never waits on it. */
export const SIGNUP_DOOR_TIMEOUT_MS = 3000;

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** What the landing reads from the portal's doors: signup (MUT-369), the free Starter plan (MUT-731) and receipts by email for every paid account (MUT-1080, launch stage 3). */
export interface LandingDoors {
  signup: boolean;
  starterPlan: boolean;
  emailReceipts: boolean;
  /** MUT-1064: the books check is published (BOOKS_CHECK with BOOKS_CHECK_PUBLIC). */
  booksCheck: boolean;
  /** MUT-2421: MORE_CURRENCIES is on, so the currency answer names the four new ones. Absent while off. */
  newCurrencies?: true;
}

const CLOSED: LandingDoors = { signup: false, starterPlan: false, emailReceipts: false, booksCheck: false };

/**
 * Asks the portal which doors are open. Each is open only on a clear `true`; anything else reads as today's page.
 * The request must stay CORS-"simple" (a GET, no credentials, no custom headers): the server answers
 * `Access-Control-Allow-Origin: *` and no preflight. Adding Sentry tracing with the portal in `tracePropagationTargets`
 * would add headers, force a preflight, and keep this closed for good.
 */
export async function fetchDoors(portalUrl: string, fetchFn: FetchLike = fetch): Promise<LandingDoors> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), SIGNUP_DOOR_TIMEOUT_MS);
  try {
    const res = await fetchFn(`${portalUrl}/v1/self-service`, { credentials: 'omit', cache: 'no-store', signal: abort.signal });
    if (!res.ok) return CLOSED;
    const body: unknown = await res.json();
    if (typeof body !== 'object' || body === null) return CLOSED;
    const doors = body as { signup?: unknown; starterPlan?: unknown; emailReceipts?: unknown; booksCheck?: unknown; newCurrencies?: unknown };
    return { signup: doors.signup === true, starterPlan: doors.starterPlan === true, emailReceipts: doors.emailReceipts === true, booksCheck: doors.booksCheck === true, ...(doors.newCurrencies === true ? { newCurrencies: true as const } : {}) };
  } catch {
    return CLOSED;
  } finally {
    clearTimeout(timer);
  }
}

let asked: Promise<LandingDoors> | null = null;

/** One question per page load, shared by every part of the page. */
export function doorsOnce(portalUrl: string, fetchFn?: FetchLike): Promise<LandingDoors> {
  asked ??= fetchDoors(portalUrl, fetchFn);
  return asked;
}

export function resetSignupDoorForTests() {
  asked = null;
}

/** The portal's signup page in the page's language (MUT-369 AC1; the portal reads `?lang`, D5). */
export function signupHref(portalUrl: string, language: Language): string {
  // Hebrew only where the portal offers it (MUT-686 flag); otherwise the portal would drop it, so English is handed
  return `${portalUrl}/signup?lang=${portalHandoffLanguage(language)}`;
}

/** MUT-2266: the page a sign-up link sits on; the language is the page's own (Hebrew included). */
export interface SignupSource {
  from: SiteFrom;
  tool?: SiteTool;
  lang?: Language;
}

/**
 * MUT-2266 (ADR-703): what a site link into the portal says about this visit, from the browser only (the referrer's
 * host and `?utm_source` through MUT-2265's classifier, `?utm_campaign` when it is ours). Never the referrer, URL or query.
 */
export function siteLinkInput(source: SignupSource, language: Language): SiteLinkInput {
  const referral = typeof document === 'undefined' ? { ref_kind: 'direct' as const } : referralFromBrowser(document, window.location);
  const campaign = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('utm_campaign');
  return { from: source.from, lang: source.lang ?? language, referral, ...(source.tool ? { tool: source.tool } : {}), campaign };
}

/** A portal link with this visit's acquisition (MUT-2266); called only in the browser, after the doors answered. */
export function withVisitAcquisition(href: string, source: SignupSource, language: Language): string {
  return withSiteAcquisition(href, siteLinkInput(source, language));
}

/**
 * The signup link while signup is open, else null (today's page); whether the page describes the free Starter
 * plan, which it does only while someone could sign up for it; and whether it shows the receipts-by-email block,
 * which it does only once the server opens that feature to every paid account (stage 3), signup open or not.
 */
export function useLandingDoors(language: Language, source: SignupSource = { from: 'home' }): { signupUrl: string | null; starter: boolean; emailReceipts: boolean; booksCheck: boolean; newCurrencies?: true } {
  const portalUrl = hostedPortalUrl();
  const [doors, setDoors] = useState<LandingDoors>(CLOSED);

  useEffect(() => {
    if (!portalUrl) return;
    let live = true;
    void doorsOnce(portalUrl).then((answer) => {
      if (live && (answer.signup || answer.emailReceipts || answer.booksCheck || answer.newCurrencies)) setDoors(answer);
    });
    return () => {
      live = false;
    };
  }, [portalUrl]);

  const signupUrl = doors.signup && portalUrl ? withVisitAcquisition(signupHref(portalUrl, language), source, language) : null;
  return { signupUrl, starter: signupUrl !== null && doors.starterPlan, emailReceipts: doors.emailReceipts, booksCheck: doors.booksCheck, ...(doors.newCurrencies ? { newCurrencies: true as const } : {}) };
}
