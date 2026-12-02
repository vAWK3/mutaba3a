/* eslint-disable react-refresh/only-export-components */
import { StrictMode, lazy, type ComponentType } from "react";
import { createRoot } from "react-dom/client";

// Theme tokens and the Brand v2 fonts (theme.css imports brand/fonts.css; MUT-102)
import "./styles/theme.css";
import "./index.css";

// The one place outside the website's pages that may import its error reports (MUT-150, ADR-024)
// eslint-disable-next-line no-restricted-imports
import { LANDING_SENTRY_ENABLED, startLandingErrorReporting } from "./pages/landing/observability/landingErrorReporting";
import { LandingShell } from "./pages/landing/LandingShell";
import { HelpShell } from "./pages/landing/help/HelpShell";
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

// The website's error reports (MUT-150, ADR-091), started before React renders
// so a crash at start-up is kept (eng O5). Only on the production host (ADR-236): the same
// build answers on the legacy Netlify host and on localhost previews, which send nothing.
startLandingErrorReporting({ enabled: LANDING_SENTRY_ENABLED && telemetryOn("sentry") });

// MUTABA3A-LANDING-3: a page or section file that won't load (a deploy replaced it) reloads the website once
installStaleChunkReload();

interface Pages {
  LandingPage: ComponentType;
  PrivacyPolicyPage: ComponentType<{ search?: string }>;
  TermsPage: ComponentType<{ path: string; search?: string }>;
  PartnerTermsPage: ComponentType<{ search?: string }>;
  HelpIndexPage: ComponentType;
  HelpArticlePage: ComponentType<{ slug: string }>;
}

const LAZY_PAGES: Pages = {
  LandingPage: lazy(loadLandingPage),
  PrivacyPolicyPage: lazy(loadPrivacyPolicyPage),
  TermsPage: lazy(loadTermsPage),
  PartnerTermsPage: lazy(loadPartnerTermsPage),
  HelpIndexPage: lazy(loadHelpIndexPage),
  HelpArticlePage: lazy(loadHelpArticlePage),
};

/**
 * The website is the landing page, the privacy policy and the terms, in Arabic at the root and in English
 * under /en/ (MUT-691 D2), and the help centre at /help, /en/help and /he/help (MUT-692). The free web app at /app and the desktop apps are retired (MUT-445). Netlify
 * answers any other path with the 404 page (MUT-691 D3); reaching here anyway (a dev server) goes home.
 */
function App({ address, pages }: { address: LandingPageAddress | null; pages: Pages }) {
  if (!address) {
    window.location.replace("/");
    return null;
  }
  const { route, path, language } = address;
  const page = { path, language };
  const { LandingPage, PrivacyPolicyPage, TermsPage, PartnerTermsPage, HelpIndexPage, HelpArticlePage } = pages;

  // MUT-692: help pages take their language from the URL alone (Hebrew included), outside the landing's providers
  if (route === "/help") return <HelpShell language={language}><HelpIndexPage /></HelpShell>;
  if (route === "/help/:slug") return <HelpShell language={language}><HelpArticlePage slug={path.slice("/help/".length)} /></HelpShell>;

  if (route === "/") return <LandingShell page={page}><LandingPage /></LandingShell>;
  if (route === "/privacy") return <LandingShell page={page}><PrivacyPolicyPage search={window.location.search} /></LandingShell>;
  // MUT-585: the partner program's terms
  if (route === "/partner-terms") return <LandingShell page={page}><PartnerTermsPage search={window.location.search} /></LandingShell>;
  // MUT-324: /terms is the latest terms, /terms/<version> each released version, frozen;
  // ?lang is the language the portal records for the reader
  return <LandingShell page={page}><TermsPage path={path} search={window.location.search} /></LandingShell>;
}

/**
 * A prerendered page (MUT-691) already shows its text. Rendering it through the lazy chunk would swap that
 * text for the splash until the chunk loads, so its chunk loads first and React mounts it directly.
 */
async function pagesFor(address: LandingPageAddress | null, root: HTMLElement): Promise<Pages> {
  if (!address || !root.hasAttribute("data-prerendered")) return LAZY_PAGES;
  try {
    if (address.route === "/") return { ...LAZY_PAGES, LandingPage: (await loadLandingPage()).default };
    if (address.route === "/privacy") return { ...LAZY_PAGES, PrivacyPolicyPage: (await loadPrivacyPolicyPage()).default };
    if (address.route === "/partner-terms") return { ...LAZY_PAGES, PartnerTermsPage: (await loadPartnerTermsPage()).default };
    if (address.route === "/help") return { ...LAZY_PAGES, HelpIndexPage: (await loadHelpIndexPage()).default };
    if (address.route === "/help/:slug") return { ...LAZY_PAGES, HelpArticlePage: (await loadHelpArticlePage()).default };
    return { ...LAZY_PAGES, TermsPage: (await loadTermsPage()).default };
  } catch {
    // The chunk didn't load (a deploy replaced it): the lazy path shows the splash and reloads once
    return LAZY_PAGES;
  }
}

const root = document.getElementById("root")!;
// The one list of website pages (MUT-150 eng D7, the MUT-691 registry): error reports start and send only on these
const address = landingPage(window.location.pathname);

void pagesFor(address, root).then((pages) =>
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary>
        <App address={address} pages={pages} />
      </ErrorBoundary>
    </StrictMode>,
  ),
);
