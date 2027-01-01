import { ANALYTICS_CONTRACT, eventSpecFor, isValidPropertyValue, type AnalyticsLocale, type AnalyticsSurface } from './contract';
import type { TelemetryEnvironment } from '../telemetry/telemetryGate';

/**
 * The required guard of `docs/analytics/README.md` rule 1 (ADR-090): every
 * event leaves through here, as posthog-js `before_send`. It drops anything the
 * contract does not list, keeps only the SDK fields each surface may send, and
 * stamps the shared properties, so nothing that could identify a person or
 * carry a figure reaches PostHog, whatever the calling code passes.
 */

/** The shape posthog-js hands `before_send` (its `CaptureResult`), kept structural so this file needs no SDK import. */
export interface AnalyticsCapture {
  uuid: string;
  event: string;
  properties: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
  $unset?: string[];
  timestamp?: Date;
}

export interface GuardContext {
  surface: AnalyticsSurface;
  appVersion: string;
  locale: AnalyticsLocale;
  /** ADR-236: the build and host the event came from, so anything that slips out of a dev or preview build can be filtered. */
  environment: TelemetryEnvironment;
  /** The page's own origin, to recognize a referrer from the local app (`/app`) on the landing. */
  origin?: string;
  /**
   * MUT-562 (ADR-250): the portal's public pages' own instance, counting before anyone signs in, the landing's
   * cookieless way. It may send only `COOKIELESS_PORTAL_EVENTS`, with the fields PostHog's daily hash reads.
   */
  cookieless?: boolean;
  /** MUT-1694: the pilot cohort of a pilot tester (the contract's `pilot_cohort`), stamped on every event; absent for everyone else. */
  pilotCohort?: string;
  /** MUT-2860: nothing is sent at all (the store reviewers). */
  silent?: boolean;
}

/**
 * The events the cookieless portal instance may send (MUT-562, ADR-250), the public pages'
 * counts: a share link opened, an accountant invite accepted, a link page's download, and (MUT-565) the invite page's
 * Accountant plan card shown and its Checkout started. Each carries enums, a currency code and a month count only;
 * never a token, PIN, email, name, amount or id.
 */
export const COOKIELESS_PORTAL_EVENTS: ReadonlySet<string> = new Set([
  'share_link_opened',
  'accountant_accepted',
  'period_downloaded',
  'accountant_plan_offer_shown',
  'billing_checkout_started',
  // MUT-618: the sign-in code, before anyone is signed in.
  'sign_in_code_requested',
  'sign_in_code_signed_in',
  'sign_in_code_refused',
  // MUT-582: a partner's /join page opened, and a sign-up completed (the person is still signed out). `referred` and the enums only.
  'partner_link_opened',
  'partner_signup_attributed',
  // MUT-365: the /signup plan picker (signed out). Enums, a currency code and a flag only.
  'pricing_viewed',
  'pricing_period_switched',
  'pricing_plan_chosen',
  // MUT-2319: the email-first sign-in's method buttons and the sign-up's Next (signed out; enums and a flag only).
  'sign_in_method_chosen',
  'signup_submitted',
]);
/** What PostHog's cookieless hash reads (README rule 9), and nothing that tells one browser or visit from another. */
const COOKIELESS_FIELDS = ['$cookieless_mode', '$raw_user_agent', '$host', '$current_url'];

/** Routing and identity fields the SDK needs on every event (README rule 1). */
const ROUTING_FIELDS = ['token', 'distinct_id', '$device_id', '$insert_id', '$time'];
/** Control properties every surface keeps. */
const CONTROL_FIELDS = ['$process_person_profile', '$lib', '$lib_version'];

/** Each surface's allowance of the SDK's own `$` properties (README rule 1). */
const SURFACE_FIELDS: Record<AnalyticsSurface, string[]> = {
  landing: [
    // The cookieless server hash reads these (ADR-090 rule 9): host, raw user agent and the mode marker
    '$cookieless_mode',
    '$raw_user_agent',
    '$host',
    '$current_url',
    '$pathname',
    '$referrer',
    '$referring_domain',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
    // Device type only: the published wording says PostHog keeps no browser details (review F3)
    '$device_type',
  ],
  portal: ['$browser', '$os', '$os_version', '$device_type'],
  ios: ['$os', '$os_version', '$device_type'],
  android: ['$os', '$os_version', '$device_type'],
};

/** True when `referrer` is a page of this site's local app, which must never reach PostHog (ADR-024). */
function isLocalAppReferrer(referrer: unknown, origin: string | undefined): boolean {
  if (typeof referrer !== 'string' || !origin) return false;
  try {
    const url = new URL(referrer);
    return url.origin === origin && (url.pathname === '/app' || url.pathname.startsWith('/app/'));
  } catch {
    return false;
  }
}

/** `url` with its query and fragment dropped; unparseable, nothing. */
function withoutQuery(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return undefined;
  }
}

function keptSdkFields(properties: Record<string, unknown>, ctx: GuardContext): Record<string, unknown> {
  const kept: Record<string, unknown> = {};
  const surfaceFields = ctx.cookieless ? COOKIELESS_FIELDS : SURFACE_FIELDS[ctx.surface];
  for (const key of [...ROUTING_FIELDS, ...CONTROL_FIELDS, ...surfaceFields]) {
    if (Object.hasOwn(properties, key)) kept[key] = properties[key];
  }
  // The welcome's count keeps the page, never its query or fragment (campaign ids, a `next=` address)
  if (ctx.cookieless && typeof kept.$current_url === 'string') kept.$current_url = withoutQuery(kept.$current_url);
  if (ctx.surface === 'landing' && isLocalAppReferrer(kept.$referrer, ctx.origin)) {
    delete kept.$referrer;
    delete kept.$referring_domain;
  }
  return kept;
}

/** `capture` reduced to what the contract and README rule 1 allow for `ctx.surface`, or null to send nothing. */
export function guardEvent(capture: AnalyticsCapture | null, ctx: GuardContext): AnalyticsCapture | null {
  if (!capture || ctx.silent) return null;
  if (ctx.cookieless && !COOKIELESS_PORTAL_EVENTS.has(capture.event)) return null;
  const spec = eventSpecFor(capture.event, ctx.surface);
  if (!spec) return null;

  const properties = keptSdkFields(capture.properties, ctx);
  for (const [name, propertySpec] of Object.entries(spec.properties ?? {})) {
    const value = capture.properties[name];
    if (isValidPropertyValue(propertySpec, value)) properties[name] = value;
  }
  properties.surface = ctx.surface;
  properties.app_version = ctx.appVersion;
  properties.locale = ctx.locale;
  properties.environment = ctx.environment;
  if (!ctx.cookieless && ctx.pilotCohort !== undefined && isValidPropertyValue(ANALYTICS_CONTRACT.sharedProperties.pilot_cohort, ctx.pilotCohort)) properties.pilot_cohort = ctx.pilotCohort;
  properties.$geoip_disable = true;

  const guarded: AnalyticsCapture = { uuid: capture.uuid, event: capture.event, properties };
  if (capture.timestamp) guarded.timestamp = capture.timestamp;
  return guarded;
}
