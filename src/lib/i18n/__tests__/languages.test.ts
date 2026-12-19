import { describe, expect, it } from 'vitest';
import { getDirection, intlLocaleFor, ARABIC_LOCALE, HEBREW_LOCALE } from '../core';
import {
  LANDING_LANGUAGES,
  LEGAL_LANGUAGES,
  LANGUAGE_NAMES,
  LANGUAGE_SHORT_NAMES,
  browserPrefersHebrew,
  isLandingLanguage,
  isPortalLanguage,
  isRtlLanguage,
  landingLanguageOf,
  legalLanguageFor,
  portalHandoffLanguage,
  portalLanguagesFor,
  resolvePortalLanguage,
} from '../languages';

/** MUT-686: the languages each surface offers, the opening-language rule, direction and Intl locales. */

describe('which languages a surface offers', () => {
  it('the portal offers ar, he, en with the flag on and ar, en with it off; the website's home offers all three and its legal pages ar, en (ADR-695)', () => {
    expect(portalLanguagesFor(true)).toEqual(['ar', 'he', 'en']);
    expect(portalLanguagesFor(false)).toEqual(['ar', 'en']);
    expect(LANDING_LANGUAGES).toEqual(['ar', 'he', 'en']);
    expect(LEGAL_LANGUAGES).toEqual(['ar', 'en']);
  });

  it('a stored, linked or account he counts as absent while the flag is off', () => {
    expect(isPortalLanguage('he', true)).toBe(true);
    expect(isPortalLanguage('he', false)).toBe(false);
    expect(isPortalLanguage('en', false)).toBe(true);
    expect(isPortalLanguage('fr', true)).toBe(false);
    expect(isPortalLanguage(null, true)).toBe(false);
    expect(isLandingLanguage('he')).toBe(true);
    expect(isLandingLanguage('fr')).toBe(false);
  });

  it('the website home keeps Hebrew as Hebrew; the legal pages read it as English', () => {
    expect(landingLanguageOf('he')).toBe('he');
    expect(landingLanguageOf('ar')).toBe('ar');
    expect(landingLanguageOf('en')).toBe('en');
    expect(legalLanguageFor('he')).toBe('en');
    expect(legalLanguageFor('ar')).toBe('ar');
    expect(legalLanguageFor('en')).toBe('en');
  });

  it('the website hands the portal Hebrew only while the portal offers it', () => {
    expect(portalHandoffLanguage('he', true)).toBe('he');
    expect(portalHandoffLanguage('he', false)).toBe('en');
    expect(portalHandoffLanguage('ar', false)).toBe('ar');
    expect(portalHandoffLanguage('en', true)).toBe('en');
  });

  it('names every language in its own script, with the short labels the switch uses', () => {
    expect(LANGUAGE_NAMES).toEqual({ ar: 'العربية', he: 'עברית', en: 'English' });
    expect(LANGUAGE_SHORT_NAMES).toEqual({ ar: 'عربي', he: 'עברית', en: 'EN' });
  });
});

describe('browserPrefersHebrew: only the first language counts', () => {
  const nav = (languages: string[]) => ({ languages, language: languages[0] });
  it.each([
    [['he-IL', 'en-US'], true],
    [['he'], true],
    [['iw-IL'], true],
    [['HE'], true],
    [['ar-PS', 'he-IL'], false],
    [['en-US', 'he-IL'], false],
    [['en-US'], false],
    [[], false],
  ])('%j → %s', (languages, expected) => {
    expect(browserPrefersHebrew(nav(languages))).toBe(expected);
  });

  it('falls back to navigator.language when languages is empty or missing', () => {
    expect(browserPrefersHebrew({ languages: [], language: 'he-IL' })).toBe(true);
    expect(browserPrefersHebrew({ language: 'he-IL' } as Pick<Navigator, 'languages' | 'language'>)).toBe(true);
    expect(browserPrefersHebrew(undefined)).toBe(false);
  });
});

describe('resolvePortalLanguage: link, choice, account hint, Hebrew browser, Arabic', () => {
  it('a link wins over everything, then a choice, then the account hint', () => {
    expect(resolvePortalLanguage({ linked: 'en', choice: 'ar', account: 'he', browserHebrew: true }, true)).toBe('en');
    expect(resolvePortalLanguage({ choice: 'ar', account: 'he', browserHebrew: true }, true)).toBe('ar');
    expect(resolvePortalLanguage({ account: 'en', browserHebrew: true }, true)).toBe('en');
  });

  it('a Hebrew browser applies only when nothing else does', () => {
    expect(resolvePortalLanguage({ browserHebrew: true }, true)).toBe('he');
    expect(resolvePortalLanguage({ browserHebrew: false }, true)).toBe('ar');
    expect(resolvePortalLanguage({}, true)).toBe('ar');
  });

  it('with the flag off, a Hebrew link, choice, account and browser all read as absent', () => {
    expect(resolvePortalLanguage({ linked: 'he', browserHebrew: true }, false)).toBe('ar');
    expect(resolvePortalLanguage({ choice: 'he', account: 'en' }, false)).toBe('en');
    expect(resolvePortalLanguage({ account: 'he' }, false)).toBe('ar');
    expect(resolvePortalLanguage({ browserHebrew: true }, false)).toBe('ar');
  });
});

describe('direction and Intl locale', () => {
  it('Arabic and Hebrew are right to left; English is left to right', () => {
    expect(isRtlLanguage('ar')).toBe(true);
    expect(isRtlLanguage('he')).toBe(true);
    expect(isRtlLanguage('en')).toBe(false);
    expect(getDirection('he')).toBe('rtl');
    expect(getDirection('ar')).toBe('rtl');
    expect(getDirection('en')).toBe('ltr');
  });

  it('intlLocaleFor: Arabic is Levantine with Latin digits, Hebrew is he-IL, English is en-US', () => {
    expect(intlLocaleFor('ar')).toBe(ARABIC_LOCALE);
    expect(intlLocaleFor('he')).toBe(HEBREW_LOCALE);
    expect(HEBREW_LOCALE).toBe('he-IL');
    expect(intlLocaleFor('en')).toBe('en-US');
  });

  it('he-IL formats with Western digits and the shekel sign', () => {
    const money = new Intl.NumberFormat(intlLocaleFor('he'), { style: 'currency', currency: 'ILS' }).format(1500);
    expect(money).toContain('₪');
    expect(money).toMatch(/1,500\.00/);
    expect(money).not.toMatch(/[٠-٩]/);
    expect(new Intl.DateTimeFormat(intlLocaleFor('he'), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date('2026-11-30T00:00:00Z'))).toMatch(/2026/);
  });
});
