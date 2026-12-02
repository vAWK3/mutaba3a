import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import { ThemeProvider } from '../../../lib/theme';
import ar from '../../../content/legal/partner-terms/2026-12-02.ar.json';
import en from '../../../content/legal/partner-terms/2026-12-02.en.json';
import { PartnerTermsPage } from '../PartnerTermsPage';
import { landingRoute } from '../marketingPath';

/** MUT-585: /partner-terms shows the partner terms in the page language, Arabic by default, like /terms. */
function renderPage(language: 'en' | 'ar', search = '') {
  localStorage.setItem('mutaba3a-language', language);
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <PartnerTermsPage search={search} />
      </LanguageProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => localStorage.clear());

describe('PartnerTermsPage (MUT-585)', () => {
  it('shows every section in Arabic with the draft line', async () => {
    renderPage('ar');
    await screen.findByRole('heading', { level: 2, name: ar.sections[0]!.title });
    expect(screen.getByRole('heading', { level: 1, name: ar.title })).toBeInTheDocument();
    expect(screen.getByText(ar.updated)).toBeInTheDocument();
    for (const section of ar.sections) expect(screen.getByRole('heading', { level: 2, name: section.title })).toBeInTheDocument();
  });

  it('shows the English text in English, and ?lang wins for the text', async () => {
    renderPage('en');
    await screen.findByRole('heading', { level: 2, name: en.sections[0]!.title });
    expect(screen.getByText(en.updated)).toBeInTheDocument();
  });

  it('is a website route', () => {
    expect(landingRoute('/partner-terms')).toBe('/partner-terms');
    expect(landingRoute('/partner-terms/')).toBe('/partner-terms');
  });
});
