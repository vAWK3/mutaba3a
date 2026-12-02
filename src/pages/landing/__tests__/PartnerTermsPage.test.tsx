import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import { ThemeProvider } from '../../../lib/theme';
import ar from '../../../content/legal/partner-terms/2026-12-02.ar.json';
import en from '../../../content/legal/partner-terms/2026-12-02.en.json';
import { PartnerTermsPage } from '../PartnerTermsPage';
import { landingRoute } from '../marketingPath';
import { fetchPartnerTermsStatus, partnerTermsDay } from '../partnerTermsStatus';

/**
 * MUT-585: /partner-terms shows the partner terms in the page language, Arabic by default, like /terms.
 * MUT-1065: the line under the title is the API's status, never the hashed text: the draft line until the operator makes
 * the version final, then "In force from <date>" (Levantine months in Arabic).
 */
const PORTAL = 'https://app.example.test';
const DRAFT_AR = 'مسودة بتاريخ 2 كانون الأول 2026 للمراجعة القانونية، غير سارية';
const DRAFT_EN = 'Draft of December 2, 2026, for legal review; not in force';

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

const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PartnerTermsPage (MUT-585)', () => {
  it('shows every section in Arabic with the draft line', async () => {
    renderPage('ar');
    await screen.findByRole('heading', { level: 2, name: ar.sections[0]!.title });
    expect(screen.getByRole('heading', { level: 1, name: ar.title })).toBeInTheDocument();
    expect(screen.getByText(DRAFT_AR)).toBeInTheDocument();
    for (const section of ar.sections) expect(screen.getByRole('heading', { level: 2, name: section.title })).toBeInTheDocument();
  });

  it('shows the English text in English with the draft line', async () => {
    renderPage('en');
    await screen.findByRole('heading', { level: 2, name: en.sections[0]!.title });
    expect(screen.getByText(DRAFT_EN)).toBeInTheDocument();
  });

  it('is a website route', () => {
    expect(landingRoute('/partner-terms')).toBe('/partner-terms');
    expect(landingRoute('/partner-terms/')).toBe('/partner-terms');
  });

  it('MUT-1065: the hashed texts carry no status line of their own', () => {
    expect('updated' in ar).toBe(false);
    expect('updated' in en).toBe(false);
  });
});

describe('PartnerTermsPage status (MUT-1065)', () => {
  it('FINAL: drops the draft line and shows "In force from <date>" in Arabic, Levantine month', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    const fetchFn = answer({ version: '2026-12-02', state: 'FINAL', finalAt: '2027-01-12T09:00:00.000Z' });
    vi.stubGlobal('fetch', fetchFn);
    renderPage('ar');
    expect(await screen.findByText('سارية اعتبارًا من 12 كانون الثاني 2027')).toBeInTheDocument();
    expect(screen.queryByText(DRAFT_AR)).toBeNull();
    expect(fetchFn).toHaveBeenCalledWith(`${PORTAL}/v1/partner-terms`, expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
  });

  it('FINAL in English', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ version: '2026-12-02', state: 'FINAL', finalAt: '2027-01-12T09:00:00.000Z' }));
    renderPage('en');
    expect(await screen.findByText('In force from January 12, 2027')).toBeInTheDocument();
    expect(screen.queryByText(DRAFT_EN)).toBeNull();
  });

  it('DRAFT from the API keeps the draft line', async () => {
    vi.stubGlobal('__PORTAL_URL__', PORTAL);
    vi.stubGlobal('fetch', answer({ version: '2026-12-02', state: 'DRAFT', finalAt: null }));
    renderPage('en');
    await screen.findByRole('heading', { level: 2, name: en.sections[0]!.title });
    expect(await screen.findByText(DRAFT_EN)).toBeInTheDocument();
  });
});

describe('fetchPartnerTermsStatus (MUT-1065)', () => {
  it('reads FINAL only for this very version with a date', async () => {
    expect(await fetchPartnerTermsStatus(PORTAL, '2026-12-02', answer({ version: '2026-12-02', state: 'FINAL', finalAt: '2027-01-12T09:00:00.000Z' }))).toEqual({ state: 'FINAL', finalAt: '2027-01-12T09:00:00.000Z' });
  });

  it.each([
    ['another version', answer({ version: '2027-03-01', state: 'FINAL', finalAt: '2027-03-02T09:00:00.000Z' })],
    ['no date', answer({ version: '2026-12-02', state: 'FINAL', finalAt: null })],
    ['an error', answer({ error: {} }, 500)],
    ['an odd body', answer('final')],
    ['a network failure', vi.fn(async () => Promise.reject(new TypeError('offline')))],
  ])('anything else reads as DRAFT: %s', async (_, fetchFn) => {
    expect(await fetchPartnerTermsStatus(PORTAL, '2026-12-02', fetchFn)).toEqual({ state: 'DRAFT' });
  });

  it('no portal URL: DRAFT without asking', async () => {
    const fetchFn = answer({});
    expect(await fetchPartnerTermsStatus('', '2026-12-02', fetchFn)).toEqual({ state: 'DRAFT' });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('formats the version day and the instant (Levantine in Arabic)', () => {
    expect(partnerTermsDay('2026-12-02', 'ar')).toBe('2 كانون الأول 2026');
    expect(partnerTermsDay('2026-12-02', 'en')).toBe('December 2, 2026');
    // 23:30 UTC on 1 Feb is already 2 Feb in Israel.
    expect(partnerTermsDay('2027-02-01T23:30:00.000Z', 'en')).toBe('February 2, 2027');
  });
});
