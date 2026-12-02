import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useLanguage } from '../../../lib/i18n/core';
import { api } from '../../api/client';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY, setPortalSignedIn, useAdoptAccountLocale } from '../HostedLanguageProvider';

/**
 * MUT-686: the portal's opening-language rule with Hebrew. The flag is a build-time constant, so each case stubs it and
 * mounts the provider, which reads it at boot: a link, then this browser's choice, then the account's hint, then a browser whose FIRST language
 * is Hebrew (flag on), then Arabic. With the flag off a Hebrew link, choice, account or browser reads as absent.
 */

function load(flag: 'true' | undefined) {
  vi.stubEnv('VITE_HEBREW_UI', flag ?? '');
  return { useLanguage, HostedLanguageProvider, useAdoptAccountLocale, PORTAL_LANGUAGE_KEY, setPortalSignedIn, api };
}

function setBrowser(languages: string[]) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(languages[0] ?? '');
}

describe('HostedLanguageProvider with Hebrew (MUT-686)', () => {
  beforeEach(() => {
    localStorage.clear();
    setBrowser(['en-US']);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function mount(flag: 'true' | undefined, linkedLanguage: 'he' | 'en' | 'ar' | null = null) {
    const m = load(flag);
    function Probe() {
      const { language, direction, setLanguage } = m.useLanguage();
      const adopt = m.useAdoptAccountLocale();
      return (
        <div>
          <span data-testid="lang">{language}</span>
          <span data-testid="dir">{direction}</span>
          <button onClick={() => setLanguage('he')}>pick-he</button>
          <button onClick={() => setLanguage('en')}>pick-en</button>
          <button onClick={() => adopt('he')}>adopt-he</button>
          <button onClick={() => adopt('en')}>adopt-en</button>
        </div>
      );
    }
    render(
      <m.HostedLanguageProvider linkedLanguage={linkedLanguage}>
        <Probe />
      </m.HostedLanguageProvider>,
    );
    return m;
  }

  it('opens in Hebrew, right to left, in a browser whose first language is Hebrew, and stores nothing', () => {
    setBrowser(['he-IL', 'en-US']);
    const m = mount('true');
    expect(screen.getByTestId('lang')).toHaveTextContent('he');
    expect(screen.getByTestId('dir')).toHaveTextContent('rtl');
    expect(document.documentElement.lang).toBe('he');
    expect(localStorage.getItem(m.PORTAL_LANGUAGE_KEY)).toBeNull();
  });

  it('opens in Arabic when Hebrew is only the browser’s second language', () => {
    setBrowser(['ar-PS', 'he-IL']);
    mount('true');
    expect(screen.getByTestId('lang')).toHaveTextContent('ar');
  });

  it('opens in Arabic in a Hebrew browser while the flag is off', () => {
    setBrowser(['he-IL']);
    mount(undefined);
    expect(screen.getByTestId('lang')).toHaveTextContent('ar');
  });

  it('a stored choice beats the Hebrew browser, and so does the last account’s hint', () => {
    setBrowser(['he-IL']);
    localStorage.setItem('mutaba3a-portal-language', 'en');
    mount('true');
    expect(screen.getByTestId('lang')).toHaveTextContent('en');
    cleanup();
    localStorage.clear();
    localStorage.setItem('mutaba3a-portal-account-locale', 'ar');
    mount('true');
    expect(screen.getByTestId('lang')).toHaveTextContent('ar');
  });

  it('a link’s ?lang=he wins with the flag on, and reads as absent with it off', () => {
    localStorage.setItem('mutaba3a-portal-language', 'en');
    mount('true', 'he');
    expect(screen.getByTestId('lang')).toHaveTextContent('he');
    cleanup();
    mount(undefined, 'he');
    expect(screen.getByTestId('lang')).toHaveTextContent('en');
  });

  it('a stored he choice and a stored he hint read as absent while the flag is off', () => {
    localStorage.setItem('mutaba3a-portal-language', 'he');
    mount(undefined);
    expect(screen.getByTestId('lang')).toHaveTextContent('ar');
    cleanup();
    localStorage.clear();
    localStorage.setItem('mutaba3a-portal-account-locale', 'he');
    mount(undefined);
    expect(screen.getByTestId('lang')).toHaveTextContent('ar');
  });

  it('adopts an account’s he when there is no choice and the flag is on; ignores it when off', () => {
    mount('true');
    act(() => screen.getByText('adopt-he').click());
    expect(screen.getByTestId('lang')).toHaveTextContent('he');
    cleanup();
    localStorage.clear();
    mount(undefined);
    act(() => screen.getByText('adopt-he').click());
    expect(screen.getByTestId('lang')).toHaveTextContent('ar');
  });

  it('D18: a pick calls PATCH /v1/me/locale only while signed in, and a failed call keeps the device’s choice', () => {
    const m = mount('true');
    const change = vi.spyOn(m.api, 'changeLocale').mockResolvedValue({ locale: 'he' });
    act(() => screen.getByText('pick-he').click());
    expect(change).not.toHaveBeenCalled();
    expect(localStorage.getItem(m.PORTAL_LANGUAGE_KEY)).toBe('he');

    m.setPortalSignedIn(true);
    act(() => screen.getByText('pick-en').click());
    expect(change).toHaveBeenCalledWith('en');

    change.mockRejectedValue(new Error('offline'));
    act(() => screen.getByText('pick-he').click());
    expect(screen.getByTestId('lang')).toHaveTextContent('he');
    expect(localStorage.getItem(m.PORTAL_LANGUAGE_KEY)).toBe('he');
  });
});
