import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { WebsiteApp, type WebsitePages } from "./websiteApp";
import { landingPage } from "./pages/landing/marketingPath";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { LandingPage } from "./pages/landing/LandingPage";
import { PrivacyPolicyPage } from "./pages/landing/PrivacyPolicyPage";
import { TermsPage } from "./pages/landing/TermsPage";
import { PartnerTermsPage } from "./pages/landing/PartnerTermsPage";
import { HelpIndexPage } from "./pages/landing/help/HelpIndexPage";
import { HelpArticlePage } from "./pages/landing/help/HelpArticlePage";

import { BlogIndexPage, BlogPostPage, FeaturePage, FeaturesIndexPage, ToolPage, ToolsIndexPage } from "./pages/landing/site/SitePages";

const PAGES: WebsitePages = {
  LandingPage, PrivacyPolicyPage, TermsPage, PartnerTermsPage, HelpIndexPage, HelpArticlePage,
  ToolsIndexPage, ToolPage, FeaturesIndexPage, FeaturePage, BlogIndexPage, BlogPostPage,
};

/**
 * A website page's #root as React renders it on the server (MUT-1043), for scripts/prerender-web.mjs. The
 * browser hydrates this HTML with the same tree (`src/main.tsx`), so the page never re-renders from scratch.
 * The prerender has no query string, so legal pages render without a ?lang choice.
 */
export function renderWebsitePage(pathname: string): string {
  const address = landingPage(pathname);
  if (!address) throw new Error(`${pathname} is not a website page`);
  return renderToString(
    <StrictMode>
      <ErrorBoundary>
        <WebsiteApp address={address} pages={PAGES} search="" />
      </ErrorBoundary>
    </StrictMode>,
  );
}
