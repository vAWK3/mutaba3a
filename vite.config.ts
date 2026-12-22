import { defineConfig, type HtmlTagDescriptor, type Plugin, type PluginOption, type UserConfig } from "vite";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import { SENTRY_INGEST_ORIGIN } from "./server/src/observability/sentry-ingest";
import { POSTHOG_HOST } from "./src/lib/analytics/posthogHost";
import react from "@vitejs/plugin-react";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pkg from "./package.json";
import { HOSTS, type ResolvedHosts } from "./config/hosts";
import ar from "./src/lib/i18n/translations/ar";
import en from "./src/lib/i18n/translations/en";
import {
  HONEYPOT_FIELD,
  HOSTED_REQUEST_FIELDS,
  HOSTED_REQUEST_FORM_NAME,
  MULTILINE_FIELDS,
  NETLIFY_FORMS_FILE,
} from "./src/pages/landing/hostedRequest";
import { HOSTED_OFFER_URL } from "./src/content/download-config";
import { TERMS_MANIFEST_FILE, termsManifest } from "./src/content/legal/termsManifest";
import { SITE_NAME, cardImageAlt, openGraph } from "./src/pages/landing/seo/head";
import { sitePages } from "./src/pages/landing/seo/pages";
import { LLMS_FILE, LLMS_FULL_FILE, NOT_FOUND_FILE, ROBOTS_FILE, SITEMAP_FILE, llmsFullTxt, llmsTxt, notFoundFile, notFoundHtml, robotsTxt, sitemapXml } from "./src/pages/landing/seo/seoFiles";
import { HELP_DRAFTS_ENV, helpCatalog, type HelpCatalog } from "./src/content/help/catalog";
import { answersCatalog, type AnswersCatalog } from "./src/content/answers/catalog";
import type { HelpReview } from "./src/content/help/types";
import { helpSeoPages } from "./src/pages/landing/help/helpSeo";
import { siteSeoPages } from "./src/pages/landing/site/siteSeo";
import { HELP_COPY, SUPPORT_EMAIL } from "./src/pages/landing/help/copy";
import { parseTelemetryFlag, TELEMETRY_FLAGS, telemetryBuildMode, type TelemetryGate, type TelemetryTool } from "./src/lib/telemetry/telemetryGate";

/** Dev-only default for where `vite --mode hosted` proxies `/v1`; override with MUTABA3A_API_ORIGIN. */
const DEFAULT_DEV_API_ORIGIN = "http://127.0.0.1:8787";
const HOSTED_DEV_PORT = 5175;

/**
 * The server's SPA fallback serves `index.html` (hosted-portal.md §9), while the
 * source entry is `hosted.html` so it can sit beside the app's `index.html`. In
 * dev, every page request gets `hosted.html` too, so `vite --mode hosted` never
 * serves the local app (and its IndexedDB) from the portal's origin.
 */
function emitHostedEntryAsIndex(): Plugin {
  return {
    name: "mutaba3a:hosted-index",
    enforce: "post",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const isPage = req.method === "GET" && (req.headers.accept ?? "").includes("text/html");
        if (isPage && !req.url?.startsWith("/v1/")) req.url = "/hosted.html";
        next();
      });
    },
    generateBundle(_options, bundle) {
      const entry = bundle["hosted.html"];
      if (entry?.type !== "asset") return;
      delete bundle["hosted.html"];
      this.emitFile({ type: "asset", fileName: "index.html", source: entry.source });
    },
  };
}

/**
 * Where the landing page is served; override with MUTABA3A_PUBLIC_ORIGIN (e.g. a
 * staging host). From config/hosts.json (MUT-326): the Netlify origin until a
 * domain is set there, then its apex. It feeds the link-preview tags, the /hosted
 * canonical and the portal's sign-in link (MUT-188), all of which must point at a
 * host that answers.
 */
export const DEFAULT_PUBLIC_ORIGIN = HOSTS.landingOrigin;

/**
 * Where the free web app's "Already have an account? Sign in" link goes: the
 * service that serves the portal, from config/hosts.json (MUT-326). Override with
 * MUTABA3A_PORTAL_URL (MUT-187).
 */
export const DEFAULT_PORTAL_URL = HOSTS.portalOrigin;

/** `value` without its trailing slash; throws, naming `envVar`, unless it is a bare https origin. */
function assertHttpsOrigin(envVar: string, value: string): string {
  if (!/^https:\/\/[^/\s]+\/?$/.test(value)) {
    throw new Error(`${envVar} must be an https origin, got ${JSON.stringify(value)}`);
  }
  return value.replace(/\/$/, "");
}

/**
 * The version the build reports (Settings › About, What's new). package.json's,
 * unless MUTABA3A_APP_VERSION names another x.y.z: QA builds use it to run as
 * the version release-notes.json describes before the release bump (MUT-24).
 */
export function appVersion(override: string | undefined): string {
  if (override === undefined) return pkg.version;
  if (!/^\d+\.\d+\.\d+$/.test(override)) {
    throw new Error(`MUTABA3A_APP_VERSION must be x.y.z, got ${JSON.stringify(override)}`);
  }
  return override;
}

/**
 * The PostHog project ingest key (ADR-090, MUT-154/155): "" when
 * MUTABA3A_POSTHOG_KEY is unset, which keeps every analytics call a no-op. Only
 * a `phc_` project key is accepted, so a personal API key (`phx_`) can never be
 * baked into a public bundle. Set it for production builds only.
 */
export function posthogKey(override: string | undefined): string {
  if (override === undefined || override === "") return "";
  if (!/^phc_[A-Za-z0-9]{20,}$/.test(override)) {
    throw new Error("MUTABA3A_POSTHOG_KEY must be a PostHog project key (phc_ followed by at least 20 letters or digits)");
  }
  return override;
}

/** A production build (ADR-236): `vite build`, outside Netlify or in Netlify's production context, never a deploy preview. */
export function isProductionBuild(command: "build" | "serve", env: NodeJS.ProcessEnv): boolean {
  return command === "build" && (env.CONTEXT === undefined || env.CONTEXT === "" || env.CONTEXT === "production");
}

/**
 * Release-only telemetry (ADR-236): each tool's mode for this build, from whether it is a production build, the
 * tool's SENTRY_ENABLED / POSTHOG_ENABLED override and whether it has a key, plus the one host the page counts as
 * production (config/hosts.json: the apex for the website, app.<apex> for the portal). The page reads it as
 * `__TELEMETRY__` and checks its own host; a tool that is off here is also compiled out with its key.
 */
export function telemetryGate(
  target: "web" | "hosted",
  command: "build" | "serve",
  env: NodeJS.ProcessEnv,
  keys: Record<TelemetryTool, string>,
  hosts: Pick<ResolvedHosts, "landingOrigin" | "portalOrigin"> = HOSTS,
): TelemetryGate {
  const productionBuild = isProductionBuild(command, env);
  const mode = (tool: TelemetryTool) =>
    telemetryBuildMode({ productionBuild, flag: parseTelemetryFlag(TELEMETRY_FLAGS[tool], env[TELEMETRY_FLAGS[tool]]), hasKey: keys[tool] !== "" });
  const origin = target === "web" ? hosts.landingOrigin : hosts.portalOrigin;
  return { productionBuild, sentry: mode("sentry"), posthog: mode("posthog"), productionHosts: [new URL(origin).hostname] };
}

/** Cloudflare's published always-pass Turnstile site key: the default outside production (MUT-368, MUT-197 D4). */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";

/**
 * The portal's Turnstile site key for /signup and /recover (MUT-368, D6). Unset, it is Cloudflare's always-pass test
 * key, so dev, tests, QA and test:bundles need nothing; deploy.sh refuses a test key once the server mails links.
 * Site keys are 24 characters (`0x` + 22); secrets are longer, so a secret pasted here fails the build, never ships.
 */
export function turnstileSiteKey(override: string | undefined): string {
  if (override === undefined || override === "") return TURNSTILE_TEST_SITE_KEY;
  if (!/^[0-3]x[0-9A-Za-z_-]{22}$/.test(override)) {
    throw new Error("MUTABA3A_TURNSTILE_SITE_KEY must be a Turnstile site key (0x followed by 22 letters, digits, - or _), never the secret");
  }
  return override;
}

/**
 * MUT-115 (ADR-190): the passkey relying-party ID the portal offers passkeys under, the same value Terraform gives the
 * server (`WEBAUTHN_RP_ID`, from config/hosts.json at stage live/redirect). "" = no passkeys in this build (stages
 * legacy/proxy). `MUTABA3A_PASSKEY_RP_ID` overrides it for local QA (`localhost`). The portal shows passkeys only on
 * a host under it, so the legacy run.app host never makes one that would be useless.
 */
export function passkeyRpId(hosts: Pick<ResolvedHosts, "stage" | "domain">, override: string | undefined): string {
  if (override !== undefined && override !== "") {
    if (!/^[a-z0-9.-]+$/.test(override)) throw new Error("MUTABA3A_PASSKEY_RP_ID must be a bare host name, e.g. localhost");
    return override;
  }
  return (hosts.stage === "live" || hosts.stage === "redirect") && hosts.domain ? hosts.domain : "";
}

/** The Sentry org and projects the browser surfaces report to, and where their source maps go (MUT-149/150, ADR-091). */
const SENTRY_ORG = "barmajiyat-ltd";
const SENTRY_PORTAL_PROJECT = "mutaba3a-web";
const SENTRY_LANDING_PROJECT = "mutaba3a-landing";
const SENTRY_EU_API = "https://de.sentry.io";
const SENTRY_HOSTED_MAPS = "dist-hosted/**/*.map";
const SENTRY_WEB_MAPS = "dist-web/**/*.map";

/**
 * A surface's Sentry DSN (MUT-149 D3): "" when unset, which compiles crash
 * reporting out of that build. Only a DSN on the org's EU ingest host is
 * accepted, the one origin PORTAL_CSP and check-bundles allow, so the build
 * fails rather than ship reports that would be blocked or leave the EU.
 */
export function sentryDsn(override: string | undefined, name = "MUTABA3A_SENTRY_DSN"): string {
  if (override === undefined || override === "") return "";
  const host = new URL(SENTRY_INGEST_ORIGIN).host.replace(/\./g, "\\.");
  if (!new RegExp(`^https://[0-9a-f]{32}@${host}/\\d+$`).test(override)) {
    throw new Error(`${name} must be a DSN on ${SENTRY_INGEST_ORIGIN} (the org's EU ingest host)`);
  }
  return override;
}

/** `mutaba3a-portal@<server version>+<sha>` from deploy.sh; the app version otherwise. */
export function sentryRelease(override: string | undefined): string {
  if (override === undefined || override === "") return `mutaba3a-portal@${pkg.version}`;
  if (!/^mutaba3a-portal@\S+$/.test(override)) throw new Error("MUTABA3A_SENTRY_RELEASE must be mutaba3a-portal@<version>");
  return override;
}

/** `mutaba3a-landing@<app version>+<short sha>` from Netlify's COMMIT_REF (MUT-150); the app version otherwise. */
export function landingSentryRelease(commitRef: string | undefined): string {
  if (commitRef === undefined || commitRef === "") return `mutaba3a-landing@${pkg.version}`;
  if (!/^[0-9a-f]{7,40}$/.test(commitRef)) throw new Error("COMMIT_REF must be a git commit sha");
  return `mutaba3a-landing@${pkg.version}+${commitRef.slice(0, 7)}`;
}

/** The environment events are filed under (deploy.sh ENVIRONMENT, Netlify CONTEXT); development otherwise. */
export function sentryEnvironment(override: string | undefined, name = "MUTABA3A_SENTRY_ENVIRONMENT"): string {
  if (override === undefined || override === "") return "development";
  if (!/^[a-z0-9-]{1,64}$/.test(override)) throw new Error(`${name} must be lowercase letters, digits or dashes`);
  return override;
}

interface SentryBuildTarget {
  project: string;
  dsn: string;
  release: string;
  mapsGlob: string;
  authToken: string | undefined;
}

/**
 * One browser surface's source maps (MUT-149 D6, MUT-150 eng D4): when a DSN
 * and an upload token are both set, hidden maps are uploaded to the surface's
 * project and then deleted, so no map is ever served. The token is read here
 * only, never defined into the bundle.
 */
function sentrySourceMaps(target: SentryBuildTarget): { sourcemap: "hidden" | false; plugins: PluginOption[] } {
  if (!target.dsn || !target.authToken) return { sourcemap: false, plugins: [] };
  return {
    sourcemap: "hidden",
    plugins: [
      sentryVitePlugin({
        org: SENTRY_ORG,
        project: target.project,
        url: SENTRY_EU_API,
        authToken: target.authToken,
        telemetry: false,
        release: { name: target.release, inject: false },
        sourcemaps: { filesToDeleteAfterUpload: [target.mapsGlob] },
        // A failed upload (revoked token, wrong scope) fails the build: the plugin only logs it otherwise
        errorHandler: (error) => {
          throw error;
        },
      }),
    ],
  };
}

/** The hosted build's crash reporting (MUT-149 D3, D6): the defines and the source maps. `dsn` is "" when the gate is off. */
function hostedSentry(env: NodeJS.ProcessEnv, dsn: string): { define: Record<string, string>; sourcemap: "hidden" | false; plugins: PluginOption[] } {
  const release = sentryRelease(env.MUTABA3A_SENTRY_RELEASE);
  const define = {
    __SENTRY_ENABLED__: JSON.stringify(dsn !== ""),
    __SENTRY_DSN__: JSON.stringify(dsn),
    __SENTRY_RELEASE__: JSON.stringify(release),
    __SENTRY_ENVIRONMENT__: JSON.stringify(sentryEnvironment(env.MUTABA3A_SENTRY_ENVIRONMENT)),
  };
  const maps = sentrySourceMaps({ project: SENTRY_PORTAL_PROJECT, dsn, release, mapsGlob: SENTRY_HOSTED_MAPS, authToken: env.SENTRY_AUTH_TOKEN });
  return { define, ...maps };
}

/**
 * The landing's error reports (MUT-150, ADR-091): the web build only, and only
 * with MUTABA3A_LANDING_SENTRY_DSN in a production build, which on Netlify is
 * the production context only (review D4, ADR-236: a DSN set for every context
 * by mistake must not send deploy previews' errors or spend the shared quota).
 * `dsn` is "" when the gate is off: the gate folds away and no SDK chunk is
 * emitted. A Netlify production build with a DSN but no upload token fails:
 * readable stacks are part of the feature, not optional.
 */
function landingSentry(env: NodeJS.ProcessEnv, dsn: string): { define: Record<string, string>; sourcemap: "hidden" | false; plugins: PluginOption[] } {
  // Release and environment are read only by the SDK chunk, which a build without a DSN never emits
  const release = dsn ? landingSentryRelease(env.COMMIT_REF) : "";
  const define = {
    __LANDING_SENTRY_ENABLED__: JSON.stringify(dsn !== ""),
    __LANDING_SENTRY_DSN__: JSON.stringify(dsn),
    __LANDING_SENTRY_RELEASE__: JSON.stringify(release),
    __LANDING_SENTRY_ENVIRONMENT__: JSON.stringify(dsn ? sentryEnvironment(env.CONTEXT, "CONTEXT") : ""),
  };
  if (dsn && env.CONTEXT === "production" && !env.SENTRY_AUTH_TOKEN) {
    throw new Error("SENTRY_AUTH_TOKEN must be set in Netlify's production context when MUTABA3A_LANDING_SENTRY_DSN is (source maps)");
  }
  const maps = sentrySourceMaps({ project: SENTRY_LANDING_PROJECT, dsn, release, mapsGlob: SENTRY_WEB_MAPS, authToken: env.SENTRY_AUTH_TOKEN });
  return { define, ...maps };
}

/** The portal origin the web build links to; a bad MUTABA3A_PORTAL_URL fails the build (MUT-187). */
export function portalUrl(override: string | undefined): string {
  return assertHttpsOrigin("MUTABA3A_PORTAL_URL", override ?? DEFAULT_PORTAL_URL);
}

/** What a build knows about the carry-over (MUT-291 §3.2): the old origins a receiver accepts, and where a sender sends. */
export interface CarryOverBuild {
  sources: { portal?: string };
  portalOrigin: string | null;
}

const LOOPBACK_ORIGIN = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

/**
 * An origin exactly as a browser reports `event.origin` (anything else would never match it, or would post to another
 * host: `https://x@host`). http on the loopback only for the QA dev servers: a release build refuses it.
 */
function carryOverOrigin(value: unknown, release: boolean): string {
  const canonical = typeof value === "string" && URL.canParse(value) && new URL(value).origin === value;
  const allowed = canonical && (value.startsWith("https://") || (!release && LOOPBACK_ORIGIN.test(value)));
  if (!allowed) {
    throw new Error(`MUTABA3A_CARRY_OVER origins must be https origins${release ? "" : ", or http on the loopback for QA"}; got ${JSON.stringify(value)}`);
  }
  return value;
}

/**
 * The carry-over's origins, baked into both the web and the portal build (MUT-291). From config/hosts.json:
 * off (no sources, no portal) until stage live, then the old run.app portal and the new one. The old landing host is
 * no source: the free web app it served is retired (MUT-445, TD-262). Origins are never read from a URL at run
 * time. MUTABA3A_CARRY_OVER (JSON `{ portal?, portalOrigin }`) replaces them for QA,
 * whose origins are loopback ports; `off` turns it off (a QA run of the app's own features on a built preview).
 */
export const CARRY_OVER_OFF: CarryOverBuild = { sources: {}, portalOrigin: null };

export function carryOverBuild(hosts: Pick<ResolvedHosts, "stage" | "legacy" | "portalOrigin">, override: string | undefined, options: { offByDefault?: boolean; release?: boolean } = {}): CarryOverBuild {
  const release = options.release ?? false;
  if (override === "off") return CARRY_OVER_OFF;
  if (override !== undefined && override !== "") {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(override) as Record<string, unknown>;
    } catch {
      throw new Error("MUTABA3A_CARRY_OVER must be JSON: { portal?, portalOrigin }");
    }
    return {
      sources: parsed.portal !== undefined ? { portal: carryOverOrigin(parsed.portal, release) } : {},
      portalOrigin: carryOverOrigin(parsed.portalOrigin, release),
    };
  }
  if (options.offByDefault || !hosts.legacy || (hosts.stage !== "live" && hosts.stage !== "redirect")) return CARRY_OVER_OFF;
  return { sources: { portal: hosts.legacy.portalOrigin }, portalOrigin: hosts.portalOrigin };
}

/** MUT-324: the landing's /terms, which the portal links to (versioned as /terms/<version>); a bad origin fails the build. */
export function termsUrl(override: string | undefined): string {
  return `${assertHttpsOrigin("MUTABA3A_PUBLIC_ORIGIN", override ?? DEFAULT_PUBLIC_ORIGIN)}/terms`;
}

/** MUT-1419: the landing's get-the-app page, the QR on an empty Expenses page; a bad origin fails the build. */
export function getAppUrl(override: string | undefined): string {
  return `${assertHttpsOrigin("MUTABA3A_PUBLIC_ORIGIN", override ?? DEFAULT_PUBLIC_ORIGIN)}/get`;
}

/** The public /hosted page the portal's sign-in links to; a bad MUTABA3A_PUBLIC_ORIGIN fails the build (MUT-188). */
export function hostedOfferUrl(override: string | undefined): string {
  return `${assertHttpsOrigin("MUTABA3A_PUBLIC_ORIGIN", override ?? DEFAULT_PUBLIC_ORIGIN)}${HOSTED_OFFER_URL}`;
}

/** A page with its own link preview: where it lives and what its card says. */
export interface SocialPage {
  path: string;
  title: string;
  description: string;
}

/** The site name on link previews (MUT-104). */
const SITE_NAME_AR = SITE_NAME.ar;

/** The landing page's card (MUT-104): the Arabic hero. */
const HOME_PAGE: SocialPage = {
  path: "/",
  title: `${ar.landing.hero.headlineLine1} ${ar.landing.hero.headlineLine2}`,
  description: ar.landing.hero.subheadline,
};

/**
 * Open Graph and Twitter tags for link previews (MUT-104). Crawlers run no
 * JavaScript, so the shell's card is Arabic, built from the landing
 * hero copy so the preview never drifts from the page (D4, D9). Each prerendered page replaces it with
 * its own language's tags (MUT-691, src/pages/landing/seo/head.ts builds both). Throws on an
 * origin that isn't https, so a bad MUTABA3A_PUBLIC_ORIGIN fails the build
 * instead of shipping broken cards. Vite escapes the attribute values.
 */
export function socialMetaTags(origin: string, page: SocialPage = HOME_PAGE): HtmlTagDescriptor[] {
  const base = assertHttpsOrigin("MUTABA3A_PUBLIC_ORIGIN", origin);
  const { og, twitter } = openGraph({
    origin: base,
    path: page.path,
    language: "ar",
    otherLanguages: ["en"],
    title: page.title,
    description: page.description,
    imageAlt: cardImageAlt(HOME_PAGE.title),
  });
  return [
    ...og.map(([property, content]) => ({ tag: "meta", attrs: { property, content }, injectTo: "head" as const })),
    ...twitter.map(([name, content]) => ({ tag: "meta", attrs: { name, content }, injectTo: "head" as const })),
  ];
}

/** Adds the link-preview tags to the landing page's HTML (web build). */
function socialMeta(): Plugin {
  const tags = socialMetaTags(process.env.MUTABA3A_PUBLIC_ORIGIN ?? DEFAULT_PUBLIC_ORIGIN);
  return { name: "mutaba3a:social-meta", transformIndexHtml: () => tags };
}

/**
 * The hidden static twin of /hosted's request form (MUT-186). Netlify registers
 * forms it finds in deployed HTML, and the real form is rendered by React, so
 * the twin names every field the page posts. Its own file, not index.html, so
 * no page carries it; noindex because it
 * is a bare form, not a page (D2).
 */
export function netlifyFormsHtml(): string {
  const fields = HOSTED_REQUEST_FIELDS.map((name) =>
    MULTILINE_FIELDS.has(name) ? `<textarea name="${name}"></textarea>` : `<input name="${name}">`,
  ).join("");
  return (
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">` +
    `<title>${HOSTED_REQUEST_FORM_NAME}</title></head><body>` +
    `<form name="${HOSTED_REQUEST_FORM_NAME}" data-netlify="true" netlify-honeypot="${HONEYPOT_FIELD}" hidden>${fields}</form>` +
    `</body></html>`
  );
}

/**
 * Dev only: Vite's HTML fallback serves `/hosted` from the portal's entry,
 * `hosted.html`, which sits beside `index.html`. Route the offer page to the
 * app shell instead, as Netlify's SPA fallback does in production, where the
 * web build has no hosted.html (MUT-186).
 */
function hostedOfferDevRoute(): Plugin {
  const pattern = new RegExp(`^${HOSTED_OFFER_URL}(?=$|\\?)`);
  return {
    name: "mutaba3a:hosted-offer-dev-route",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && pattern.test(req.url)) req.url = req.url.replace(pattern, "/index.html");
        next();
      });
    },
  };
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * `html` with its Open Graph / Twitter tags and its <title> replaced by
 * `tags` and `documentTitle`; everything else (the app's scripts) untouched.
 */
export function withPageMeta(html: string, tags: HtmlTagDescriptor[], documentTitle: string, canonicalUrl: string): string {
  const serialized = tags
    .map(({ attrs }) => {
      const pairs = Object.entries(attrs ?? {}).map(([key, value]) => `${key}="${escapeHtml(String(value))}"`);
      return `<meta ${pairs.join(" ")}>`;
    })
    .join("\n    ");
  const canonical = `<link rel="canonical" href="${escapeHtml(canonicalUrl)}">`;
  // Function replacers: a $ in the copy must be written literally, not read as a pattern
  return html
    .replace(/<meta\s+(?:property|name)="(?:og|twitter):[^"]*"\s+content="[^"]*"\s*\/?>\s*/g, "")
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(documentTitle)}</title>`)
    .replace("</head>", () => `    ${serialized}\n    ${canonical}\n  </head>`);
}

/**
 * MUT-324 (D11): `/legal/terms-versions.json`, every released terms version and the sha256 of its EN and AR
 * text, which the server release preflight checks before a server naming a new version is released. Web only.
 */
function legalTermsManifest(): Plugin {
  const dir = fileURLToPath(new URL("./src/content/legal/terms/", import.meta.url));
  const source = () => {
    // Files only: a folder in there (drafts/) is not a released text
    const files = readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(({ name }) => ({ name, bytes: readFileSync(`${dir}${name}`) }));
    return `${JSON.stringify(termsManifest(files), null, 2)}\n`;
  };
  return {
    name: "mutaba3a:legal-terms-manifest",
    // The dev server (release QA's web app) serves the same file, read fresh on each request
    configureServer(server) {
      server.middlewares.use(`/${TERMS_MANIFEST_FILE}`, (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(source());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: TERMS_MANIFEST_FILE, source: source() });
    },
  };
}

/** Emits the form twin at the path the page posts to. Web build only: Netlify serves only the web build. */
function netlifyForms(): Plugin {
  return {
    name: "mutaba3a:netlify-forms",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: NETLIFY_FORMS_FILE, source: netlifyFormsHtml() });
    },
  };
}

/**
 * MUT-545 (web release standard WX-4): the website's Content-Security-Policy. The pages run only their own bundle
 * (PostHog loads nothing external, `disable_external_dependency_loading`) and call only the portal's public reads
 * (signupDoor.ts, partnerTermsStatus.ts), PostHog EU and the Sentry EU ingest. Style attributes stay allowed: the
 * prerendered HTML carries React's inline styles. The other basic headers are static, in netlify.toml.
 */
export function websiteCsp(portalOrigin: string): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    `connect-src 'self' ${portalOrigin} ${POSTHOG_HOST} ${SENTRY_INGEST_ORIGIN}`,
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join("; ");
}

/** Netlify `_headers` (merged with netlify.toml's): the CSP on every page, built here because it names the portal host. */
export function websiteHeaders(portalOrigin: string): string {
  return `/*\n  Content-Security-Policy: ${websiteCsp(portalOrigin)}\n`;
}

function websiteSecurityHeaders(): Plugin {
  return {
    name: "mutaba3a:website-headers",
    apply: "build",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source: websiteHeaders(portalUrl(process.env.MUTABA3A_PORTAL_URL)) });
    },
  };
}

/**
 * The landing pages a visitor on the old Netlify host is sent on to the apex at stage
 * "redirect" (config/hosts.json; MUT-326, ADR-155 D5). Never the service worker: the
 * old host's /sw.js is what removes the retired free web app from browsers (MUT-445).
 */
export const LEGACY_LANDING_PATHS = ["/", "/download", "/privacy", "/terms", "/terms/*"] as const;

/** One Netlify `_redirects` line; `/*` paths carry the rest of the path over. 302 so a rollback is never stuck in a cache. */
function redirectLine(fromOrigin: string, path: string, toOrigin: string): string {
  const to = path.endsWith("/*") ? `${path.slice(0, -1)}:splat` : path;
  return `${fromOrigin}${path} ${toOrigin}${to} 302!`;
}

/**
 * Netlify `_redirects` for the domain move, or "" while there is nothing to redirect.
 * Host-scoped, so deploy previews are untouched.
 * - From stage "live": the apex serves the portal's apple-app-site-association (MUT-115, ADR-190) by a 200
 *   proxy rewrite, so iOS trusts the apex, the passkey RP ID, for `webcredentials`. One source of truth: the
 *   server's APPLE_TEAM_ID/APPLE_BUNDLE_ID; never a redirect, which Apple refuses.
 * - At stage "redirect": the old host's landing pages go on to the apex.
 */
export const APPLE_APP_SITE_ASSOCIATION_PATH = "/.well-known/apple-app-site-association";

export function netlifyRedirects(hosts: Pick<ResolvedHosts, "stage" | "legacy" | "frontDoor">): string {
  if (!hosts.legacy || !hosts.frontDoor || (hosts.stage !== "live" && hosts.stage !== "redirect")) return "";
  const apex = `https://${hosts.frontDoor.landingHost}`;
  const old = hosts.legacy.landingOrigin;
  const lines = [
    `${apex}${APPLE_APP_SITE_ASSOCIATION_PATH} https://${hosts.frontDoor.portalHost}${APPLE_APP_SITE_ASSOCIATION_PATH} 200!`,
    ...(hosts.stage === "redirect" ? LEGACY_LANDING_PATHS.map((path) => redirectLine(old, path, apex)) : []),
  ];
  return `${lines.join("\n")}\n`;
}

/** Emits `_redirects` (read before netlify.toml's rules) only when there is something to redirect. */
function domainMoveRedirects(): Plugin {
  const source = netlifyRedirects(HOSTS);
  return {
    name: "mutaba3a:domain-move-redirects",
    generateBundle() {
      if (source) this.emitFile({ type: "asset", fileName: "_redirects", source });
    },
  };
}

/**
 * MUT-691 (step 3): robots.txt, sitemap.xml and the 404 page, from the one page registry and the landing
 * origin in config/hosts.json. Web build only. The prerender (scripts/prerender-web.mjs) then writes each
 * registry page as real HTML. MUT-692: the help pages join the registry, and `/en/…` and `/he/…` get a 404 in
 * their own language (netlify.toml serves them), each linking the help centre and naming the support address.
 */
export function seoFileSources(
  origin: string,
  termsVersions: readonly string[],
  help: Pick<HelpCatalog, "pages" | "languages" | "lastReviewed" | "firstReviewed"> = { pages: [], languages: [], lastReviewed: () => null, firstReviewed: () => null },
  answers: Pick<AnswersCatalog, "built"> = { built: [] },
): Record<string, string> {
  const base = assertHttpsOrigin("MUTABA3A_PUBLIC_ORIGIN", origin);
  const pages = sitePages({ termsVersions, help: helpSeoPages(help), site: siteSeoPages({ answers }), answers });
  const helpLink = (language: "ar" | "en" | "he") =>
    help.languages.includes(language) ? [{ href: language === "ar" ? "/help" : `/${language}/help`, label: HELP_COPY[language].toHelp }] : [];
  const contact = (language: "ar" | "en" | "he") => `${HELP_COPY[language].contact} ${SUPPORT_EMAIL}`;
  const files: Record<string, string> = {
    [ROBOTS_FILE]: robotsTxt(base),
    [SITEMAP_FILE]: sitemapXml(pages, base),
    [LLMS_FILE]: llmsTxt(pages, base, { answers: answers.built.length > 0 }),
    [LLMS_FULL_FILE]: llmsFullTxt(pages, answers, base),
    [NOT_FOUND_FILE]: notFoundHtml(
      [
        { language: "ar", dir: "rtl", title: ar.landing.seo.notFound.title, home: ar.landing.seo.notFound.home, links: helpLink("ar"), contact: contact("ar") },
        { language: "en", dir: "ltr", title: en.landing.seo.notFound.title, home: en.landing.seo.notFound.home, links: helpLink("en"), contact: contact("en") },
      ],
      SITE_NAME_AR,
    ),
    [notFoundFile("en")]: notFoundHtml(
      [{ language: "en", dir: "ltr", title: en.landing.seo.notFound.title, home: en.landing.seo.notFound.home, links: helpLink("en"), contact: contact("en") }],
      SITE_NAME.en,
    ),
  };
  // MUT-2262: Hebrew has a home (/he/), so its 404 leads home and, once there is one, to the Hebrew help centre
  files[notFoundFile("he")] = notFoundHtml(
    [
      {
        language: "he",
        dir: "rtl",
        title: HELP_COPY.he.notFound,
        home: HELP_COPY.he.footer.home,
        links: helpLink("he"),
        contact: contact("he"),
      },
    ],
    SITE_NAME.he,
  );
  return files;
}

/** The help centre's pages and reviews (MUT-692), drafts only in the QA build (`VITE_HELP_DRAFTS=1`). */
function readHelpContent(): HelpCatalog {
  const dir = fileURLToPath(new URL("./src/content/help/", import.meta.url));
  const pagesDir = `${dir}pages/`;
  const files = existsSync(pagesDir)
    ? readdirSync(pagesDir)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => ({ name, json: JSON.parse(readFileSync(`${pagesDir}${name}`, "utf8")) as unknown }))
    : [];
  const guidesDir = fileURLToPath(new URL("./src/content/guides/", import.meta.url));
  const guides = readdirSync(guidesDir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => ({ name, json: JSON.parse(readFileSync(`${guidesDir}${name}`, "utf8")) as unknown }));
  const reviews = existsSync(`${dir}reviews.json`) ? (JSON.parse(readFileSync(`${dir}reviews.json`, "utf8")) as HelpReview[]) : [];
  const catalog = helpCatalog({ files, guides, reviews, includeDrafts: process.env[HELP_DRAFTS_ENV] === "1" });
  const problems = Object.entries(catalog.problems).flatMap(([name, list]) => list.map((problem) => `${name}: ${problem}`));
  if (problems.length > 0) throw new Error(`help pages:\n  - ${problems.join("\n  - ")}`);
  return catalog;
}

/** The answers bank (MUT-2254); a file with a problem fails the build, a draft is simply not built. */
function readAnswersContent(): AnswersCatalog {
  const dir = fileURLToPath(new URL("./src/content/answers/", import.meta.url));
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .sort()
        .map((name) => ({ name, json: JSON.parse(readFileSync(`${dir}${name}`, "utf8")) as unknown }))
    : [];
  const catalog = answersCatalog({ files });
  if (catalog.problems.length > 0) throw new Error(`answers:\n  - ${catalog.problems.join("\n  - ")}`);
  return catalog;
}

function seoFiles(): Plugin {
  const dir = fileURLToPath(new URL("./src/content/legal/terms/", import.meta.url));
  return {
    name: "mutaba3a:seo-files",
    apply: "build",
    generateBundle() {
      const files = readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map(({ name }) => ({ name, bytes: readFileSync(`${dir}${name}`) }));
      const versions = termsManifest(files).versions.map(({ version }) => version);
      const sources = seoFileSources(process.env.MUTABA3A_PUBLIC_ORIGIN ?? DEFAULT_PUBLIC_ORIGIN, versions, readHelpContent(), readAnswersContent());
      for (const [fileName, source] of Object.entries(sources)) this.emitFile({ type: "asset", fileName, source });
    },
  };
}

/** The web build's chunk for posthog-js (MUT-154): named, so check-bundles can find it. */
export const POSTHOG_CHUNK = "vendor-posthog";

/** The web build's chunk for @sentry/browser (MUT-150): named only when the landing DSN is set. */
export const SENTRY_CHUNK = "vendor-sentry";

/**
 * The server's route modules call `Buffer.from(…)` as a Node global (MUT-286).
 * In the portal's local chunk that name is bound, per module, to the slice of
 * Buffer they use (`src/hosted/local/platform/buffer-shim.ts`), never set on
 * `globalThis` (MUT-287): a global partial Buffer makes any library that
 * sniffs `typeof Buffer` take its Node path (jszip's did, and its records zip
 * broke in the browser). Runs after TypeScript is stripped, so only value
 * references to `Buffer` remain to be bound. The import goes at the end:
 * imports hoist, so every existing line and column stays where it was and the
 * module's source map needs no change (`map: null`).
 */
export function scopeServerBufferShim(): Plugin {
  const shim = fileURLToPath(new URL("./src/hosted/local/platform/buffer-shim.ts", import.meta.url));
  return {
    name: "mut-scope-server-buffer-shim",
    enforce: "post",
    transform(code, id) {
      if (!id.includes("/server/src/") || id.includes("/node_modules/") || !/\bBuffer\b/.test(code)) return null;
      return { code: `${code}\nimport { bufferShim as Buffer } from ${JSON.stringify(shim)};\n`, map: null };
    },
  };
}

/**
 * The hosted portal (MUT-43, hosted-portal.md §2, §7.5, §9): its own entry,
 * output and public dir, and no PWA plugin, so no service worker or offline
 * cache can ever hold firm figures. Same-origin with the API in dev through the
 * proxy, like the API service will serve it in production.
 */
function hostedConfig(command: "build" | "serve"): UserConfig {
  const configuredDsn = sentryDsn(process.env.MUTABA3A_SENTRY_DSN);
  const configuredPosthogKey = posthogKey(process.env.MUTABA3A_POSTHOG_KEY);
  const telemetry = telemetryGate("hosted", command, process.env, { sentry: configuredDsn, posthog: configuredPosthogKey });
  const sentry = hostedSentry(process.env, telemetry.sentry === "off" ? "" : configuredDsn);
  return {
    base: "/",
    publicDir: "src/hosted/public",
    resolve: {
      // Local mode (MUT-286) runs the server's own route modules in the page:
      // they touch exactly two Node built-ins (`node:crypto`'s synchronous
      // surface and `node:async_hooks`'s `AsyncLocalStorage`, the latter only
      // because `hono/context-storage` imports it). Aliased here, not in the
      // app's own `vite.config.ts` branch below, so the website build and
      // the server's own `tsc` build never see this redirection.
      alias: {
        "node:crypto": fileURLToPath(
          new URL("./src/hosted/local/platform/crypto.ts", import.meta.url),
        ),
        "node:async_hooks": fileURLToPath(
          new URL("./src/hosted/local/platform/async-hooks.ts", import.meta.url),
        ),
        // Imported by the server's app.ts for password hashing, which only ever runs on the server: a stub that throws,
        // so the build never needs the package's optional WASM browser entry (src/hosted/local/platform/argon2.ts).
        "@node-rs/argon2": fileURLToPath(
          new URL("./src/hosted/local/platform/argon2.ts", import.meta.url),
        ),
        // The portal reaches the lazy local chunk only through this alias
        // (src/hosted/session/localBackendContract.ts).
        "@mut/local-backend": fileURLToPath(
          new URL("./src/hosted/local/index.ts", import.meta.url),
        ),
        // MUT-325: the signed-in Download, a chunk of its own loaded on click
        // (src/hosted/session/recordsExportContract.ts).
        "@mut/records-export": fileURLToPath(
          new URL("./src/hosted/local/hostedExport.ts", import.meta.url),
        ),
      },
    },
    define: {
      __APP_VERSION__: JSON.stringify(appVersion(process.env.MUTABA3A_APP_VERSION)),
      // The sign-in page's "No account? Request one" link (MUT-188): the landing's /hosted page
      __HOSTED_OFFER_URL__: JSON.stringify(hostedOfferUrl(process.env.MUTABA3A_PUBLIC_ORIGIN)),
      // The Barmajiyat page the sign-in door sends people to (BAR-38, ADR-720); empty = id.brmajiyat.com
      __IDENTITY_PAGE_ORIGIN__: JSON.stringify(process.env.MUTABA3A_IDENTITY_PAGE_ORIGIN ?? ''),
      // The Barmajiyat passkey service and the Identity project's public API key (BAR-58); empty = the passkey runs on the Barmajiyat page
      __PASSKEY_SERVICE_URL__: JSON.stringify(process.env.MUTABA3A_PASSKEY_URL ?? ''),
      __IDENTITY_API_KEY__: JSON.stringify(process.env.MUTABA3A_IDENTITY_API_KEY ?? ''),
      // The terms the setup page, the Updated-terms step and the account menu link to (MUT-324)
      __TERMS_URL__: JSON.stringify(termsUrl(process.env.MUTABA3A_PUBLIC_ORIGIN)),
      // The get-the-app page the ways-to-log QR points to (MUT-1419); a define, so the bundle never carries config/hosts.json
      __GET_APP_URL__: JSON.stringify(getAppUrl(process.env.MUTABA3A_PUBLIC_ORIGIN)),
      // Opt-in, anonymous usage counts (MUT-155, ADR-090); "" turns analytics off, and so does the gate (ADR-236)
      __POSTHOG_KEY__: JSON.stringify(telemetry.posthog === "off" ? "" : configuredPosthogKey),
      // Release-only telemetry (ADR-236): each tool's mode and the production host the page checks
      __TELEMETRY__: JSON.stringify(telemetry),
      // The bot check on /signup and /recover (MUT-368); public, never the secret
      __TURNSTILE_SITE_KEY__: JSON.stringify(turnstileSiteKey(process.env.MUTABA3A_TURNSTILE_SITE_KEY)),
      // The passkey relying party (MUT-115); "" = no passkeys in this build
      __PASSKEY_RP_ID__: JSON.stringify(passkeyRpId(HOSTS, process.env.MUTABA3A_PASSKEY_RP_ID)),
      // The carry-over's origins (MUT-291): the receiver's accepted old origins and the new portal
      __CARRY_OVER__: JSON.stringify(carryOverBuild(HOSTS, process.env.MUTABA3A_CARRY_OVER, { release: command === "build" })),
      // Crash reports, signed in only (MUT-149, ADR-091 am.11); no DSN compiles them out
      ...sentry.define,
    },
    plugins: [react(), emitHostedEntryAsIndex(), scopeServerBufferShim(), ...sentry.plugins],
    clearScreen: false,
    server: {
      port: HOSTED_DEV_PORT,
      strictPort: true,
      host: "127.0.0.1",
      // Release-QA run in place writes traces into qa/runs/ (MUT-325): watching them reloaded pages mid-test.
      watch: { ignored: ["**/qa/runs/**"] },
      proxy: {
        "/v1": { target: process.env.MUTABA3A_API_ORIGIN ?? DEFAULT_DEV_API_ORIGIN },
        // MUT-396: a local API (ATTACHMENTS_DRIVER=local) signs upload/download URLs on the request's origin; this
        // keeps them same-origin for the portal, which PORTAL_CSP's connect-src 'self' requires.
        "/dev/attachments": { target: process.env.MUTABA3A_API_ORIGIN ?? DEFAULT_DEV_API_ORIGIN },
      },
    },
    build: {
      target: "esnext",
      outDir: "dist-hosted",
      // Maps only for the upload, and no sourceMappingURL comment (MUT-149 AC4)
      sourcemap: sentry.sourcemap,
      rollupOptions: {
        input: fileURLToPath(new URL("./hosted.html", import.meta.url)),
        output: {
          manualChunks: {
            "vendor-react": ["react", "react-dom", "react/jsx-runtime"],
            "vendor-router": ["@tanstack/react-router"],
            "vendor-query": ["@tanstack/react-query"],
          },
        },
      },
    },
  };
}

export default defineConfig(({ mode, command, isSsrBuild }) => {
  if (mode === "hosted") return hostedConfig(command);

  // The website: the landing page, the privacy policy and the terms. The free web app at /app and the
  // desktop apps are retired (MUT-445); public/sw.js removes the old app's service worker from browsers.
  const configuredDsn = sentryDsn(process.env.MUTABA3A_LANDING_SENTRY_DSN, "MUTABA3A_LANDING_SENTRY_DSN");
  const configuredPosthogKey = posthogKey(process.env.MUTABA3A_POSTHOG_KEY);
  const telemetry = telemetryGate("web", command, process.env, { sentry: configuredDsn, posthog: configuredPosthogKey });
  const sentry = landingSentry(process.env, telemetry.sentry === "off" ? "" : configuredDsn);

  return {
    base: "/",
    define: {
      __APP_VERSION__: JSON.stringify(appVersion(process.env.MUTABA3A_APP_VERSION)),
      // The portal origin the landing's sign-in and signup links open (MUT-187, MUT-369)
      __PORTAL_URL__: JSON.stringify(portalUrl(process.env.MUTABA3A_PORTAL_URL)),
      // The landing's cookieless visit counts (MUT-154, ADR-090), compiled out when the gate is off (ADR-236)
      __POSTHOG_KEY__: JSON.stringify(telemetry.posthog === "off" ? "" : configuredPosthogKey),
      // Release-only telemetry (ADR-236): each tool's mode and the production host the page checks
      __TELEMETRY__: JSON.stringify(telemetry),
      // The landing's error reports (MUT-150)
      ...sentry.define,
    },
    // MUT-1043: the prerender's server build (scripts/prerender-web.mjs) uploads no source maps
    plugins: [react(), socialMeta(), netlifyForms(), legalTermsManifest(), seoFiles(), domainMoveRedirects(), websiteSecurityHeaders(), hostedOfferDevRoute(), ...(isSsrBuild ? [] : sentry.plugins)],
    // Dev server only (MUT-150): pre-bundle the landing's SDK up front, or its first lazy load reloads the page
    ...(sentry.define.__LANDING_SENTRY_ENABLED__ === "true" ? { optimizeDeps: { include: ["@sentry/browser"] } } : {}),
    clearScreen: false,
    server: {
      port: 5173,
      strictPort: true,
      host: "127.0.0.1",
    },
    // MUT-1043: the prerender's server build renders each page with the client build's asset URLs; it writes
    // only to the folder the prerender names, and splits no chunks (React stays external)
    build: isSsrBuild ? { target: "node22" } : {
      target: "esnext",
      outDir: "dist-web",
      // Maps only for the upload, and no sourceMappingURL comment (MUT-150 AC5); off without a DSN and token
      ...(sentry.sourcemap ? { sourcemap: sentry.sourcemap } : {}),
      rollupOptions: {
        output: {
          manualChunks: {
            "vendor-react": ["react", "react-dom", "react/jsx-runtime"],
            [POSTHOG_CHUNK]: ["posthog-js"],
            // Named only when the landing reports: naming it would emit the chunk even unimported (eng O2)
            ...(sentry.define.__LANDING_SENTRY_ENABLED__ === "true" ? { [SENTRY_CHUNK]: ["@sentry/browser"] } : {}),
          },
        },
      },
    },
  };
});
