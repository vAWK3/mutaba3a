import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useDirection, useLanguage } from '../../../lib/i18n';
import { LandingProviders, LANDING_DEFAULT_LANGUAGE } from '../LandingProviders';
import { chooseLanguage } from '../../../test/language';

function Probe() {
  const { language } = useLanguage();
  const direction = useDirection();
  return (
    <p data-testid="probe">
      {language} {direction}
    </p>
  );
}

/** The marketing site opens in Arabic whatever the system says, and leaves the app's language alone (MUT-202). */
describe('LandingProviders language', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.restoreAllMocks());

  it('defaults to Arabic', () => {
    expect(LANDING_DEFAULT_LANGUAGE).toBe('ar');
  });

  it('opens in Arabic, right to left, in an English browser with nothing stored, and stores nothing', () => {
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('en-US');
    render(
      <LandingProviders>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('ar rtl');
    expect(document.documentElement.lang).toBe('ar');
    expect(localStorage.getItem('mutaba3a-language')).toBeNull();
  });

  it('keeps a visitor\'s own choice', () => {
    chooseLanguage('en');
    render(
      <LandingProviders>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('en ltr');
  });

  it('opens in Arabic for a visitor whose English was only ever detected, by the app or by the landing before MUT-202', () => {
    localStorage.setItem('mutaba3a-language', 'en');
    render(
      <LandingProviders>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('ar rtl');
    expect(localStorage.getItem('mutaba3a-language')).toBe('en');
  });
});

/** MUT-691 D2: the URL names the language; it wins over a stored choice, is never stored, and follows a switch. */
describe('LandingProviders path language', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  function Switch({ to }: { to: 'ar' | 'en' | 'he' }) {
    const { setLanguage } = useLanguage();
    return <button onClick={() => setLanguage(to)}>switch</button>;
  }

  it('opens /en/privacy in English without storing it', () => {
    window.history.replaceState(null, '', '/en/privacy');
    render(
      <LandingProviders page={{ path: '/privacy', language: 'en' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('en ltr');
    expect(localStorage.getItem('mutaba3a-language')).toBeNull();
    expect(window.location.pathname).toBe('/en/privacy');
  });

  it('opens /en/privacy in English for a visitor who chose Arabic, and keeps their choice', () => {
    chooseLanguage('ar');
    window.history.replaceState(null, '', '/en/privacy');
    render(
      <LandingProviders page={{ path: '/privacy', language: 'en' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('en ltr');
    expect(localStorage.getItem('mutaba3a-language')).toBe('ar');
  });

  it('the root keeps a visitor\'s English choice and moves the address to the English page', async () => {
    chooseLanguage('en');
    window.history.replaceState(null, '', '/privacy');
    render(
      <LandingProviders page={{ path: '/privacy', language: 'ar' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('en ltr');
    await waitFor(() => expect(window.location.pathname).toBe('/en/privacy'));
  });

  it('the root opens in Arabic with nothing stored, as a crawler sees it', () => {
    render(
      <LandingProviders page={{ path: '/', language: 'ar' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('ar rtl');
    expect(window.location.pathname).toBe('/');
  });

  it('moving the address to the English page still lands on its #section (MUT-1218)', async () => {
    chooseLanguage('en');
    window.history.replaceState(null, '', '/#get-it');
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(
      <LandingProviders page={{ path: '/', language: 'ar' }}>
        <section id="get-it">get it</section>
      </LandingProviders>,
    );
    await waitFor(() => expect(`${window.location.pathname}${window.location.hash}`).toBe('/en/#get-it'));
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(scrolled.mock.contexts[0]).toBe(document.getElementById('get-it'));
  });

  it('waits for a #section that shows up after the address moved (a page loading its chunk)', async () => {
    chooseLanguage('en');
    window.history.replaceState(null, '', '/#get-it');
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(<LandingProviders page={{ path: '/', language: 'ar' }}>{null}</LandingProviders>);
    await waitFor(() => expect(window.location.pathname).toBe('/en/'));
    expect(scrolled).not.toHaveBeenCalled();
    const late = document.createElement('section');
    late.id = 'get-it';
    document.body.appendChild(late);
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
    expect(scrolled.mock.contexts[0]).toBe(late);
    late.remove();
  });

  it('a later switch does not jump back to the #section', async () => {
    window.history.replaceState(null, '', '/en/#get-it');
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    render(
      <LandingProviders page={{ path: '/', language: 'en' }}>
        <section id="get-it">get it</section>
        <Switch to="ar" />
      </LandingProviders>,
    );
    scrolled.mockClear();
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(window.location.pathname).toBe('/'));
    expect(scrolled).not.toHaveBeenCalled();
  });

  it('a switch moves the address to that language\'s page, keeping the query', async () => {
    window.history.replaceState(null, '', '/en/terms?lang=en');
    render(
      <LandingProviders page={{ path: '/terms', language: 'en' }}>
        <Probe />
        <Switch to="ar" />
      </LandingProviders>,
    );
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveTextContent('ar rtl'));
    expect(`${window.location.pathname}${window.location.search}`).toBe('/terms?lang=en');
  });

  // MUT-2262 (ADR-695): the home speaks Hebrew; the legal pages stay Arabic and English
  it('opens /he/ in Hebrew, right to left, without storing it', () => {
    window.history.replaceState(null, '', '/he/');
    render(
      <LandingProviders page={{ path: '/', language: 'he' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('he rtl');
    expect(document.documentElement.lang).toBe('he');
    expect(document.documentElement.dir).toBe('rtl');
    expect(localStorage.getItem('mutaba3a-language')).toBeNull();
    expect(window.location.pathname).toBe('/he/');
  });

  it('the root keeps a visitor\'s Hebrew choice and moves the address to /he/', async () => {
    chooseLanguage('he');
    window.history.replaceState(null, '', '/');
    render(
      <LandingProviders page={{ path: '/', language: 'ar' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('he rtl');
    await waitFor(() => expect(window.location.pathname).toBe('/he/'));
  });

  it('a visitor who chose Hebrew still reads /privacy in Arabic: there is no Hebrew legal page, and the address stays', async () => {
    chooseLanguage('he');
    window.history.replaceState(null, '', '/privacy');
    render(
      <LandingProviders page={{ path: '/privacy', language: 'ar' }}>
        <Probe />
      </LandingProviders>,
    );
    expect(screen.getByTestId('probe')).toHaveTextContent('ar rtl');
    expect(window.location.pathname).toBe('/privacy');
  });

  it('switching the home to Hebrew moves the address to /he/', async () => {
    window.history.replaceState(null, '', '/');
    render(
      <LandingProviders page={{ path: '/', language: 'ar' }}>
        <Probe />
        <Switch to="he" />
      </LandingProviders>,
    );
    fireEvent.click(screen.getByRole('button'));
    await waitFor(() => expect(window.location.pathname).toBe('/he/'));
  });
});
