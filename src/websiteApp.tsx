import type { ComponentType } from "react";
import { LandingShell } from "./pages/landing/LandingShell";
import { HelpShell } from "./pages/landing/help/HelpShell";
import type { LandingPageAddress } from "./pages/landing/marketingPath";

/** Each website page's component: lazy in the browser, imported up front by the prerender (MUT-1043). */
export interface WebsitePages {
  LandingPage: ComponentType;
  PrivacyPolicyPage: ComponentType<{ search?: string }>;
  TermsPage: ComponentType<{ path: string; search?: string }>;
  PartnerTermsPage: ComponentType<{ search?: string }>;
  HelpIndexPage: ComponentType;
  HelpArticlePage: ComponentType<{ slug: string }>;
  /** MUT-2020, 2021, 2022: the tools, features and blog pages. */
  ToolsIndexPage: ComponentType;
  ToolPage: ComponentType<{ slug: string }>;
  FeaturesIndexPage: ComponentType;
  FeaturePage: ComponentType<{ slug: string }>;
  BlogIndexPage: ComponentType;
  BlogPostPage: ComponentType<{ slug: string }>;
}

/**
 * The website is the landing page, the privacy policy and the terms, in Arabic at the root and in English
 * under /en/ (MUT-691 D2), and the help centre at /help, /en/help and /he/help (MUT-692). The free web app at /app and the desktop apps are retired (MUT-445). Netlify
 * answers any other path with the 404 page (MUT-691 D3); reaching here anyway (a dev server) goes home.
 * `src/main.tsx` mounts it and `src/entry-web-server.tsx` prerenders it, so both render the same tree (MUT-1043).
 */
export function WebsiteApp({ address, pages, search }: { address: LandingPageAddress | null; pages: WebsitePages; search: string }) {
  if (!address) {
    window.location.replace("/");
    return null;
  }
  const { route, path, language } = address;
  const page = { path, language };
  const { LandingPage, PrivacyPolicyPage, TermsPage, PartnerTermsPage, HelpIndexPage, HelpArticlePage } = pages;
  const { ToolsIndexPage, ToolPage, FeaturesIndexPage, FeaturePage, BlogIndexPage, BlogPostPage } = pages;

  // MUT-692: help pages take their language from the URL alone (Hebrew included), outside the landing's providers
  if (route === "/help") return <HelpShell language={language}><HelpIndexPage /></HelpShell>;
  if (route === "/help/:slug") return <HelpShell language={language}><HelpArticlePage slug={path.slice("/help/".length)} /></HelpShell>;

  // MUT-2020, 2021, 2022: the same frame as help, the URL's language alone
  if (route === "/tools") return <HelpShell language={language}><ToolsIndexPage /></HelpShell>;
  if (route === "/tools/:slug") return <HelpShell language={language}><ToolPage slug={path.slice("/tools/".length)} /></HelpShell>;
  if (route === "/features") return <HelpShell language={language}><FeaturesIndexPage /></HelpShell>;
  if (route === "/features/:slug") return <HelpShell language={language}><FeaturePage slug={path.slice("/features/".length)} /></HelpShell>;
  if (route === "/blog") return <HelpShell language={language}><BlogIndexPage /></HelpShell>;
  if (route === "/blog/:slug") return <HelpShell language={language}><BlogPostPage slug={path.slice("/blog/".length)} /></HelpShell>;

  if (route === "/") return <LandingShell page={page}><LandingPage /></LandingShell>;
  if (route === "/privacy") return <LandingShell page={page}><PrivacyPolicyPage search={search} /></LandingShell>;
  // MUT-585: the partner program's terms
  if (route === "/partner-terms") return <LandingShell page={page}><PartnerTermsPage search={search} /></LandingShell>;
  // MUT-324: /terms is the latest terms, /terms/<version> each released version, frozen;
  // ?lang is the language the portal records for the reader
  return <LandingShell page={page}><TermsPage path={path} search={search} /></LandingShell>;
}
