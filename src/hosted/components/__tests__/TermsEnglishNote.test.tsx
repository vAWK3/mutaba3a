import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { I18nProvider } from '../../../lib/i18n/core';
import type { Language } from '../../../lib/i18n/types';
import { termsHref, termsLanguageOf } from '../../terms';
import { TERMS_ENGLISH_ONLY_NOTE_HE, TermsEnglishNote } from '../TermsEnglishNote';

/** MUT-686 (D10, D14, D16): a Hebrew reader gets the English terms and one Hebrew line; ar and en never show it. */

function show(language: Language, note = '') {
  const dict = { hosted: { terms: { englishOnly: note } } };
  render(
    <I18nProvider translations={{ en: dict, ar: dict, he: dict }} language={language} setLanguage={() => {}}>
      <TermsEnglishNote />
    </I18nProvider>,
  );
}

afterEach(() => {
  cleanup();
  delete (globalThis as { __TERMS_URL__?: string }).__TERMS_URL__;
});

describe('TermsEnglishNote', () => {
  it('shows the Hebrew line in Hebrew, even while the dictionary carries it empty', () => {
    show('he');
    expect(screen.getByText('תנאי השירות זמינים באנגלית בלבד.')).toBeInTheDocument();
    expect(TERMS_ENGLISH_ONLY_NOTE_HE).toBe('תנאי השירות זמינים באנגלית בלבד.');
  });

  it('shows the dictionary’s sentence once he.json carries one', () => {
    show('he', 'תנאי השירות באנגלית בלבד.');
    expect(screen.getByText('תנאי השירות באנגלית בלבד.')).toBeInTheDocument();
  });

  it('never shows in Arabic or English', () => {
    show('ar');
    expect(document.body.textContent).toBe('');
    cleanup();
    show('en');
    expect(document.body.textContent).toBe('');
  });
});

describe('the terms link and the acceptance language for Hebrew', () => {
  it('opens the English terms, and the acceptance records en', () => {
    (globalThis as { __TERMS_URL__?: string }).__TERMS_URL__ = 'https://example.test/terms';
    expect(termsHref('he')).toBe('https://example.test/terms?lang=en');
    expect(termsHref('he', '2026-11-01')).toBe('https://example.test/terms/2026-11-01?lang=en');
    expect(termsHref('ar')).toBe('https://example.test/terms?lang=ar');
    expect(termsLanguageOf('he')).toBe('en');
    expect(termsLanguageOf('ar')).toBe('ar');
    expect(termsLanguageOf('en')).toBe('en');
  });
});
