/* eslint-disable react-refresh/only-export-components */
import { StrictMode, lazy, useEffect } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";

// Theme tokens and the Brand v2 fonts (theme.css imports brand/fonts.css; MUT-102)
import "./styles/theme.css";
import "./index.css";

// The one place outside the website's pages that may import its error reports (MUT-150, ADR-024)
// eslint-disable-next-line no-restricted-imports
import { LANDING_SENTRY_ENABLED, startLandingErrorReporting } from "./pages/landing/observability/landingErrorReporting";
import { WebsiteApp, type WebsitePages } from "./websiteApp";
import { MOUNT_ATTR, hydratesCleanly, type WebsiteMount } from "./pages/landing/hydration";
import { landingPage, type LandingPageAddress } from "./pages/landing/marketingPath";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { telemetryOn } from "./lib/telemetry/pageTelemetry";
import { installStaleChunkReload } from "./pages/landing/staleChunkReload";
import "./components/ui/ErrorBoundary.css";

// Each page's chunk, loaded on demand; a prerendered page loads its chunk before React mounts (below)
const loadLandingPage = () => import("./pages/landing/LandingPage").then((m) => ({ default: m.LandingPage }));
const loadPrivacyPolicyPage = () => import("./pages/landing/PrivacyPolicyPage").then((m) => ({ default: m.PrivacyPolicyPage }));
const loadTermsPage = () => import("./pages/landing/TermsPage").then((m) => ({ default: m.TermsPage }));
const loadPartnerTermsPage = () => import("./pages/landing/PartnerTermsPage").then((m) => ({ default: m.PartnerTermsPage }));
// MUT-692: the help centre's two templates, each its own chunk with the help content
const loadHelpIndexPage = () => import("./pages/landing/help/HelpIndexPage").then((m) => ({ default: m.HelpIndexPage }));
const loadHelpArticlePage = () => import("./pages/landing/help/HelpArticlePage").then((m) => ({ default: m.HelpArticlePage }));

// MUT-2020, 2021, 2022: the tools, features and blog pages share one chunk (their frame is help's)
const loadSitePages = () => import("./pages/landing/site/SitePages");

// The website's error reports (MUT-150, ADR-091), started before React renders
// so a crash at start-up is kept (eng O5). Only on the production host (ADR-236): the same
// build answers on the legacy Netlify host and on localhost previews, which send nothing.
startLandingErrorReporting({ enabled: LANDING_SENTRY_ENABLED && telemetryOn("sentry") });

// MUTABA3A-LANDING-3: a page or section file that won't load (a deploy replaced it) reloads the website once
installStaleChunkReload();

const LAZY_PAGES: WebsitePages = {
  LandingPage: lazy(loadLandingPage),
  PrivacyPolicyPage: lazy(loadPrivacyPolicyPage),
  TermsPage: lazy(loadTermsPage),
  PartnerTermsPage: lazy(loadPartnerTermsPage),
  HelpIndexPage: lazy(loadHelpIndexPage),
  HelpArticlePage: lazy(loadHelpArticlePage),
  ToolsIndexPage: lazy(() => loadSitePages().then((m) => ({ default: m.ToolsIndexPage }))),
  ToolPage: lazy(() => loadSitePages().then((m) => ({ default: m.ToolPage }))),
  FeaturesIndexPage: lazy(() => loadSitePages().then((m) => ({ default: m.FeaturesIndexPage }))),
  FeaturePage: lazy(() => loadSitePages().then((m) => ({ default: m.FeaturePage }))),
  BlogIndexPage: lazy(() => loadSitePages().then((m) => ({ default: m.BlogIndexPage }))),
  BlogPostPage: lazy(() => loadSitePages().then((m) => ({ default: m.BlogPostPage }))),
};

/**
 * A prerendered page (MUT-691) already shows its text. Rendering it through the lazy chunk would swap that
 * text for the splash until the chunk loads, so its chunk loads first and React hydrates it (MUT-1043).
 */
async function pagesFor(address: LandingPageAddress | null, root: HTMLElement): Promise<WebsitePages> {
  if (!address || !root.hasAttribute("data-prerendered")) return LAZY_PAGES;
  try {
    if (address.route === "/") return { ...LAZY_PAGES, LandingPage: (await loadLandingPage()).default };
    if (address.route === "/privacy") return { ...LAZY_PAGES, PrivacyPolicyPage: (await loadPrivacyPolicyPage()).default };
    if (address.route === "/partner-terms") return { ...LAZY_PAGES, PartnerTermsPage: (await loadPartnerTermsPage()).default };
    if (address.route === "/help") return { ...LAZY_PAGES, HelpIndexPage: (await loadHelpIndexPage()).default };
    if (address.route === "/help/:slug") return { ...LAZY_PAGES, HelpArticlePage: (await loadHelpArticlePage()).default };
    if (address.route.startsWith("/tools") || address.route.startsWith("/features") || address.route.startsWith("/blog")) {
      const site = await loadSitePages();
      return { ...LAZY_PAGES, ToolsIndexPage: site.ToolsIndexPage, ToolPage: site.ToolPage, FeaturesIndexPage: site.FeaturesIndexPage, FeaturePage: site.FeaturePage, BlogIndexPage: site.BlogIndexPage, BlogPostPage: site.BlogPostPage };
    }
    return { ...LAZY_PAGES, TermsPage: (await loadTermsPage()).default };
  } catch {
    // The chunk didn't load (a deploy replaced it): the lazy path shows the splash and reloads once
    return LAZY_PAGES;
  }
}

const root = document.getElementById("root")!;
// The one list of website pages (MUT-150 eng D7, the MUT-691 registry): error reports start and send only on these
const address = landingPage(window.location.pathname);
const search = window.location.search;

/** Marks the page hydrated once React has taken it over without re-rendering it (MUT-1043; the prerender checks it). */
function HydrationMark() {
  useEffect(() => {
    if (root.getAttribute(MOUNT_ATTR) !== "mismatch") root.setAttribute(MOUNT_ATTR, "hydrated" satisfies WebsiteMount);
  }, []);
  return null;
}

void pagesFor(address, root).then((pages) => {
  const app = <WebsiteApp address={address} pages={pages} search={search} />;
  // MUT-1043: a prerendered page whose first render matches is hydrated, not rebuilt; anything else mounts fresh
  if (address && pages !== LAZY_PAGES && hydratesCleanly(address, search)) {
    hydrateRoot(
      root,
      <StrictMode>
        <ErrorBoundary>
          {app}
          <HydrationMark />
        </ErrorBoundary>
      </StrictMode>,
      { onRecoverableError: () => root.setAttribute(MOUNT_ATTR, "mismatch" satisfies WebsiteMount) },
    );
    return;
  }
  root.setAttribute(MOUNT_ATTR, "rendered" satisfies WebsiteMount);
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>{app}</ErrorBoundary>
    </StrictMode>,
  );
});
