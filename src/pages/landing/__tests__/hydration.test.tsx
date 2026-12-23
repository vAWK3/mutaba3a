import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act } from '@testing-library/react';
import { hydrateRoot, type Root } from 'react-dom/client';
import { hydratesCleanly } from '../hydration';
import { landingPage, type LandingPageAddress } from '../marketingPath';
import { renderWebsitePage } from '../../../entry-web-server';
import { WebsiteApp, type WebsitePages } from '../../../websiteApp';
import { ErrorBoundary } from '../../../components/ui/ErrorBoundary';
import { LANGUAGE_CHOSEN_KEY, LANGUAGE_STORAGE_KEY } from '../../../lib/i18n';
import { LandingPage } from '../LandingPage';
import { PrivacyPolicyPage } from '../PrivacyPolicyPage';
import { TermsPage } from '../TermsPage';
import { PartnerTermsPage } from '../PartnerTermsPage';
import { HelpIndexPage } from '../help/HelpIndexPage';
import { HelpArticlePage } from '../help/HelpArticlePage';

import { BlogIndexPage, BlogPostPage, FeaturePage, FeaturesIndexPage, ToolPage, ToolsIndexPage } from '../site/SitePages';

const PAGES: WebsitePages = {
  LandingPage, PrivacyPolicyPage, TermsPage, PartnerTermsPage, HelpIndexPage, HelpArticlePage,
  ToolsIndexPage, ToolPage, FeaturesIndexPage, FeaturePage, BlogIndexPage, BlogPostPage,
};

function address(pathname: string): LandingPageAddress {
  const page = landingPage(pathname);
  if (!page) throw new Error(`${pathname} is not a website page`);
  return page;
}

/** MUT-1043: which visits hydrate the prerendered page and which mount fresh. */
describe('hydratesCleanly', () => {
  const arabic = () => 'ar' as const;
  const english = () => 'en' as const;

  it('hydrates a root page when the visitor opens in Arabic', () => {
    expect(hydratesCleanly(address('/'), '', arabic)).toBe(true);
    expect(hydratesCleanly(address('/privacy'), '', arabic)).toBe(true);
  });

  it('mounts fresh on a root page for a visitor who chose English', () => {
    expect(hydratesCleanly(address('/'), '', english)).toBe(false);
  });

  it('hydrates an /en/ page whatever the visitor chose: the URL wins', () => {
    expect(hydratesCleanly(address('/en/'), '', arabic)).toBe(true);
    expect(hydratesCleanly(address('/en/terms'), '', arabic)).toBe(true);
  });

  it('mounts fresh on a legal page opened with ?lang', () => {
    expect(hydratesCleanly(address('/terms'), '?lang=en', arabic)).toBe(false);
    expect(hydratesCleanly(address('/en/privacy'), '?lang=ar', arabic)).toBe(false);
    expect(hydratesCleanly(address('/partner-terms'), '?lang=en', arabic)).toBe(false);
  });

  it('ignores a query string that names no language', () => {
    expect(hydratesCleanly(address('/terms'), '?utm_source=x', arabic)).toBe(true);
  });

  it('hydrates help pages: their language is the URL alone', () => {
    expect(hydratesCleanly(address('/help'), '', english)).toBe(true);
    expect(hydratesCleanly(address('/he/help'), '?lang=en', english)).toBe(true);
  });

  it('reads the stored choice by default', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
    localStorage.setItem(LANGUAGE_CHOSEN_KEY, '1');
    try {
      expect(hydratesCleanly(address('/'), '')).toBe(false);
    } finally {
      localStorage.clear();
    }
  });
});

/** MUT-1043: the server render and the browser's first render are the same page, so hydration never rebuilds it. */
describe('the website hydrates its server render', () => {
  let root: Root | null = null;
  let container: HTMLDivElement;

  beforeEach(() => {
    localStorage.clear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    container.remove();
    vi.restoreAllMocks();
  });

  it.each(['/', '/en/', '/he/', '/privacy', '/en/terms', '/partner-terms', '/help', '/tools', '/tools/vat-calculator', '/en/tools/payment-due-date', '/he/blog', '/he/features'])('%s hydrates without a mismatch', async (pathname) => {
    container.innerHTML = renderWebsitePage(pathname);
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    const prerendered = container.firstElementChild;
    const onRecoverableError = vi.fn();

    await act(async () => {
      root = hydrateRoot(
        container,
        <StrictMode>
          <ErrorBoundary>
            <WebsiteApp address={address(pathname)} pages={PAGES} search="" />
          </ErrorBoundary>
        </StrictMode>,
        { onRecoverableError },
      );
    });

    expect(onRecoverableError).not.toHaveBeenCalled();
    // The same element still holds the page: React took it over instead of replacing it
    expect(container.firstElementChild).toBe(prerendered);
  });

  it('refuses a path that is not a website page', () => {
    expect(() => renderWebsitePage('/app')).toThrow('/app is not a website page');
  });
});
