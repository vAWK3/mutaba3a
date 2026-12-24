/// <reference types="vite/client" />

// Vite environment variables
interface ImportMetaEnv {
  /** MUT-686: "true" shows Hebrew in the portal (picker, link, stored and account choices); the production portal build sets it (MUT-1033). */
  readonly VITE_HEBREW_UI?: string;
  /** MUT-1578: 'true' turns the business's details on in the portal's signed-out mode (the server's BUSINESS_DETAILS decides signed in). */
  readonly VITE_BUSINESS_DETAILS?: string;
  /** MUT-1853: tax details required in the signed-out portal; set with the server's TAX_DETAILS_REQUIRED. */
  readonly VITE_TAX_DETAILS_REQUIRED?: string;
  /** MUT-1415: 'true' turns cheques on in the portal's signed-out mode (typed details only; the server's CHEQUES decides signed in). */
  readonly VITE_CHEQUES?: string;
  /** MUT-1481: 'true' allows several payment lines on a receipt in the portal's signed-out mode (the server's PAYMENT_LINES decides signed in). */
  readonly VITE_PAYMENT_LINES?: string;
  /** MUT-1456: 'true' shows projects instead of expense groups in the portal's signed-out mode (the server's PROJECTS_V2 decides signed in). */
  readonly VITE_PROJECTS_V2?: string;
  /** MUT-1518: 'true' turns budgets on in the portal's signed-out mode (the server's BUDGET decides signed in). */
  readonly VITE_BUDGET?: string;
  /** MUT-2456: 'true' turns goals on in the portal's signed-out mode (the server's SAVINGS_GOALS decides signed in). */
  readonly VITE_SAVINGS_GOALS?: string;
  /** MUT-2452: 'true' turns Pay yourself on in the portal's signed-out mode (the server's OWN_WITHDRAWALS decides signed in). */
  readonly VITE_OWN_WITHDRAWALS?: string;
  /** MUT-1213: "israel" shows the privacy policy's staged me-west1 wording before the live switch flips (builds and QA only). */
  readonly VITE_PRIVACY_HOSTING?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// Build-time constants
declare const __APP_VERSION__: string;
/** The portal origin the landing's sign-in and signup links open (MUT-187, MUT-369). */
declare const __PORTAL_URL__: string;
/** The landing's public /hosted page, set by the hosted build only (MUT-188); absent elsewhere. */
declare const __HOSTED_OFFER_URL__: string;
/** BAR-38 (ADR-720): the Barmajiyat page's origin (`MUTABA3A_IDENTITY_PAGE_ORIGIN`); portal build only (typeof guard, ADR-076). */
declare const __IDENTITY_PAGE_ORIGIN__: string;
/** BAR-58 (ADR-720): the passkey service's base URL (`MUTABA3A_PASSKEY_URL`); "" = no in-place passkey, the Barmajiyat page is used. Typeof guard. */
declare const __PASSKEY_SERVICE_URL__: string;
/** BAR-58: the Barmajiyat Identity project's public web API key (`MUTABA3A_IDENTITY_API_KEY`), for the custom-token exchange. Typeof guard. */
declare const __IDENTITY_API_KEY__: string;
/** MUT-324: the landing's /terms; portal build only (read through a typeof guard, ADR-076). */
declare const __TERMS_URL__: string;
/** MUT-1419: the landing's /get page the ways-to-log QR points to; portal build only (typeof guard, ADR-076). */
declare const __GET_APP_URL__: string;
/** MUT-368: the portal's Turnstile site key (public); Cloudflare's always-pass test key outside production. */
declare const __TURNSTILE_SITE_KEY__: string;
/** MUT-115: the passkey relying-party ID (vite.config.ts passkeyRpId); "" = no passkeys; absent in Vitest. */
declare const __PASSKEY_RP_ID__: string;
/** MUT-291: the carry-over's origins (vite.config.ts carryOverBuild); read through src/lib/carryOver/build.ts, absent in Vitest. */
declare const __CARRY_OVER__: { sources: { portal?: string }; portalOrigin: string | null };
/** The PostHog project ingest key (ADR-090): "" when unset; absent in Vitest. */
declare const __POSTHOG_KEY__: string;
