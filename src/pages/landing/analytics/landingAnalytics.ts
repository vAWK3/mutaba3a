import { useEffect, useRef } from 'react';
import type { PostHogConfig } from 'posthog-js';
import { APP_VERSION } from '../../../lib/appVersion';
import { POSTHOG_KEY } from '../../../lib/analytics/posthogKey';
import { referralFromBrowser, type Referral } from '../../../lib/analytics/refKind';
import { HOSTED_OFFER_URL } from '../../../content/download-config';
import { afterLoadIdle } from '../afterLoadIdle';

/**
 * The landing pages' cookieless visit counts (MUT-154, ADR-090, D1). Only the
 * lazily loaded landing page chunks call `useLandingAnalytics`; nothing in
 * `main.tsx` or `LandingProviders` may, because the local app shares them and
 * must never carry the SDK (ADR-024). posthog-js and the contract guard are
 * loaded with dynamic imports into their own chunks, after the page has loaded
 * and gone idle, and only when the build has a key, so a landing visit's first
 * paint carries none of it. Every event leaves through the guard (README rule 1).
 */

export type LandingCta = 'app_store' | 'play_store' | 'open_web_app' | 'hosted_offer' | 'malafat' | 'signup';

/**
 * A click on a link marked `data-cta="signup"` (the help centre's Create an account, MUT-693) is a `signup` CTA, and
 * one inside a `[data-help-page]` page also says it came from help, with that page's type and cluster (enums only,
 * never a slug or a path). Every other counted click says `from: home`.
 */
export function ctaEventProperties(anchor: Element, href: string, origin: string): Record<string, string> | null {
  const cta: LandingCta | null = anchor.getAttribute('data-cta') === 'signup' ? 'signup' : ctaForHref(href, origin);
  if (!cta) return null;
  // MUT-2248: a tool, feature or blog page says where the call to action was (`from`) and which slot (`placement`)
  const site = anchor.closest('[data-site-kind]');
  const siteKind = site?.getAttribute('data-site-kind');
  if (siteKind === 'tool' || siteKind === 'feature' || siteKind === 'blog') {
    const placement = anchor.closest('[data-cta-placement]')?.getAttribute('data-cta-placement');
    return { cta, from: siteKind, ...(placement ? { placement } : {}) };
  }
  const help = anchor.closest('[data-help-page]');
  if (!help) return { cta, from: 'home' };
  const page = help.getAttribute('data-help-page');
  const cluster = help.getAttribute('data-help-cluster');
  return { cta, from: 'help', ...(page ? { help_page: page } : {}), ...(cluster ? { help_cluster: cluster } : {}) };
}

/** The slice of posthog-js the landing uses, so tests can hand in a fake. */
export interface PostHogLike {
  init: (key: string, options: Partial<PostHogConfig>) => unknown;
  capture: (event: string, properties?: Record<string, unknown>, options?: { send_instantly?: boolean }) => unknown;
}

interface StartDeps {
  key: string;
  load: () => Promise<PostHogLike>;
  /** The contract guard and the init options, loaded with the SDK rather than with the page. */
  loadConfig?: () => Promise<typeof import('../../../lib/analytics/posthogConfig')>;
}

const loadPosthogConfig = () => import('../../../lib/analytics/posthogConfig');

const DEFAULT_DEPS = (): StartDeps => ({
  key: POSTHOG_KEY,
  load: () => import('posthog-js').then((module) => module.default as unknown as PostHogLike),
  loadConfig: loadPosthogConfig,
});

const isPath = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

/** Which counted call to action `href` is, or null for anything else (desktop downloads, sign-in, anchors). */
export function ctaForHref(href: string, origin: string): LandingCta | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  if (url.origin === origin) {
    if (isPath(url.pathname, '/app')) return 'open_web_app';
    if (isPath(url.pathname, HOSTED_OFFER_URL)) return 'hosted_offer';
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.hostname === 'apps.apple.com') return 'app_store';
  if (url.hostname === 'play.google.com') return 'play_store';
  if (url.hostname === 'malafat.app' || url.hostname.endsWith('.malafat.app')) return 'malafat';
  return null;
}

let started: Promise<PostHogLike | null> | null = null;

/**
 * MUT-2265: where this visit came from, as `ref_kind` and `ai_source` (never the referrer, URL or query), worked out
 * once per page load from `document.referrer`'s host, `?utm_source=` and the page's host.
 */
let referral: Referral | null = null;
function referralProperties(): Record<string, string> {
  if (typeof document === 'undefined') return {};
  referral ??= referralFromBrowser(document, window.location);
  return { ...referral };
}
let clickListener: ((event: MouseEvent) => void) | null = null;

function listenForCtas(posthog: PostHogLike) {
  clickListener = (event) => {
    const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
    const properties = anchor ? ctaEventProperties(anchor, anchor.getAttribute('href') ?? '', window.location.origin) : null;
    if (properties) posthog.capture('landing_cta_clicked', { ...properties, ...referralProperties() }, { send_instantly: true });
  };
  document.addEventListener('click', clickListener, { capture: true });
}

async function start(deps: StartDeps): Promise<PostHogLike | null> {
  if (!deps.key) return null;
  try {
    const [posthog, { documentLocale, posthogInitOptions }] = await Promise.all([deps.load(), (deps.loadConfig ?? loadPosthogConfig)()]);
    posthog.init(
      deps.key,
      posthogInitOptions(() => ({ surface: 'landing', appVersion: APP_VERSION, locale: documentLocale(), origin: window.location.origin })),
    );
    listenForCtas(posthog);
    flushDeferred(posthog);
    return posthog;
  } catch {
    // An ad blocker or a network failure must never break the page
    return null;
  }
}

/** Starts the landing's counting once per page load; a no-op without a key. */
export function startLandingAnalytics(deps: StartDeps = DEFAULT_DEPS()): Promise<PostHogLike | null> {
  started ??= start(deps);
  return started;
}

/** MUT-365: the pricing section's events. Counted only once counting has started (after load and idle); never starts it. */
export type LandingPricingEvent =
  | 'pricing_viewed'
  | 'pricing_period_switched'
  | 'pricing_plan_chosen'
  // MUT-2020, 2021, 2022 (epic MUT-2248): the tools, features and blog pages' lead funnel
  | 'landing_page_viewed'
  | 'landing_tool_viewed'
  | 'landing_tool_input_changed'
  | 'landing_tool_result_shown'
  | 'landing_tool_result_copied'
  | 'landing_tool_result_shared'
  | 'landing_app_cta_seen'
  | 'landing_store_tapped';

/** MUT-2265: the events that say where the visit came from (landing_cta_clicked gets it in its click listener). */
const REFERRAL_EVENTS: ReadonlySet<LandingPricingEvent> = new Set(['landing_page_viewed', 'landing_tool_result_shown', 'landing_store_tapped']);

const sendsInstantly = (event: LandingPricingEvent) => event === 'pricing_plan_chosen' || event === 'landing_store_tapped';

/**
 * MUT-2020, 2021, 2022: events a page raises as it mounts (the calculator's first answer, an app action already on
 * screen) come before counting has started. They wait here and go out, in order, once it has; the pricing events keep
 * their rule (counted only once counting has started, never before). Capped, and emptied on a start.
 */
const DEFERRED_EVENTS: ReadonlySet<LandingPricingEvent> = new Set(['landing_tool_result_shown', 'landing_app_cta_seen']);
const MAX_DEFERRED = 20;
let deferred: Array<{ event: LandingPricingEvent; properties: Record<string, string | boolean> }> = [];

function flushDeferred(posthog: PostHogLike) {
  const waiting = deferred;
  deferred = [];
  for (const { event, properties } of waiting) posthog.capture(event, properties, { send_instantly: sendsInstantly(event) });
}

export function captureLandingEvent(event: LandingPricingEvent, given: Record<string, string | boolean>) {
  const properties = REFERRAL_EVENTS.has(event) ? { ...given, ...referralProperties() } : given;
  if (!started) {
    if (DEFERRED_EVENTS.has(event) && deferred.length < MAX_DEFERRED) deferred.push({ event, properties });
    return;
  }
  void started.then((posthog) => posthog?.capture(event, properties, { send_instantly: sendsInstantly(event) }));
}

export function resetLandingAnalyticsForTests() {
  if (clickListener) document.removeEventListener('click', clickListener, { capture: true });
  clickListener = null;
  started = null;
  referral = null;
  deferred = [];
}

/** Waits for the page to finish loading (fonts and the hero first), then for idle, then starts counting. */
export function useLandingAnalytics(onStarted?: () => void) {
  const callback = useRef(onStarted);
  useEffect(() => {
    callback.current = onStarted;
  });
  useEffect(() => {
    if (!POSTHOG_KEY) return;
    // MUT-2248: a page's own first events (its view) go out once counting has started, never before it
    return afterLoadIdle(() => void startLandingAnalytics().then((posthog) => posthog && callback.current?.()));
  }, []);
}
