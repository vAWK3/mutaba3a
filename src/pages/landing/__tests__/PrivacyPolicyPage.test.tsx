import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { LanguageProvider } from '../../../lib/i18n';
import { ThemeProvider } from '../../../lib/theme';
import en from '../../../lib/i18n/translations/en/landing.json';
import ar from '../../../lib/i18n/translations/ar/landing.json';
import { PrivacyPolicyPage } from '../PrivacyPolicyPage';

const policy = { en: en.landing.privacyPolicy, ar: ar.landing.privacyPolicy };

function renderPage(language: 'en' | 'ar', search = '') {
  localStorage.setItem('mutaba3a-language', language);
  return render(
    <ThemeProvider>
      <LanguageProvider>
        <PrivacyPolicyPage search={search} />
      </LanguageProvider>
    </ThemeProvider>
  );
}

const section = (name: string) => screen.getByRole('heading', { level: 2, name }).parentElement?.textContent ?? '';

/** Every string of the policy that is body text: a title, a paragraph or a list item. */
function texts(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  return Object.values(node as object).flatMap(texts);
}

beforeEach(() => {
  localStorage.clear();
});

describe('PrivacyPolicyPage: the short policy Basel approved on 2026-12-27', () => {
  it.each(['en', 'ar'] as const)('shows every sentence of the translation file, in order, with no raw key (%s)', (language) => {
    renderPage(language);
    const { title, updated } = policy[language];
    const sections = Object.values(policy[language]).filter((part) => typeof part !== 'string');
    const page = document.querySelector('.privacy-policy-container');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
    expect(page).toHaveTextContent(updated);
    const shown = [...(page?.querySelectorAll('section h2, section p, section li') ?? [])].map((el) => el.textContent);
    expect(shown).toEqual(texts(sections));
    expect(document.body.textContent).not.toMatch(/\blanding\.[a-zA-Z]/);
    expect(document.documentElement.dir).toBe(language === 'ar' ? 'rtl' : 'ltr');
  });

  it('says what the law asks a notice to say: who, what, why, who receives it, where, how long, and the rights', () => {
    renderPage('en');
    expect(section(policy.en.responsible.title)).toMatch(/Barmajiyat Ltd, 65 London Wall, UK.*info@mtb3a\.com/);
    expect(section(policy.en.purposes.title)).toMatch(/No law requires you/);
    expect(section(policy.en.purposes.title)).toMatch(/withdraw at any time/);
    expect(section(policy.en.location.title)).toMatch(/European Union, Israel, the United States/);
    expect(section(policy.en.yourRights.title)).toMatch(/Privacy Protection Authority in Israel, the Information Commission \(ICO\)/);
  });

  it.each(['en', 'ar'] as const)('names every provider that receives data (%s)', (language) => {
    renderPage(language);
    const recipients = section(policy[language].recipients.title);
    for (const name of ['Google', 'Apple', 'Cloudflare', 'Netlify', 'Upstash', 'Resend', 'Stripe', 'PostHog', 'Sentry', 'Microsoft', 'Akismet', 'Anthropic', 'data.gov.il']) expect(recipients).toContain(name);
  });

  it('never repeats the statements that were false: accountants only read, no camera, no IP address, no other company', () => {
    const all = texts(policy.en).join(' ');
    expect(all).not.toMatch(/can't add, change or delete|don't use your camera|never include your IP|no other company/);
    expect(all).toMatch(/your accountant, who can also record and change entries/);
    expect(all).toMatch(/IP address/);
    expect(all).toMatch(/camera/);
  });

  it('gives MTB3A’s own contact address, and never the old Malafat one (MUT-382, B2)', () => {
    renderPage('en');
    expect(document.querySelector('main')?.textContent).not.toContain('malafat.app');
  });

  it('links the terms of service from the footer (MUT-324)', () => {
    renderPage('en');
    expect(within(screen.getByRole('contentinfo')).getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/en/terms');
  });
});

/** MUT-356: a link from the phone or the portal names its language (`?lang`), as /terms does. */
describe('PrivacyPolicyPage ?lang', () => {
  /** The element that carries the text's own language and direction. */
  const textOf = (title: string) => screen.getByRole('heading', { level: 1, name: title }).parentElement;

  it('?lang=en shows the English policy on an Arabic site, left to right, and changes nothing stored', () => {
    renderPage('ar', '?lang=en');
    expect(textOf('Privacy Policy')).toHaveAttribute('lang', 'en');
    expect(textOf('Privacy Policy')).toHaveAttribute('dir', 'ltr');
    expect(screen.getByRole('heading', { level: 2, name: policy.en.retention.title })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(localStorage.getItem('mutaba3a-language')).toBe('ar');
  });

  it('?lang=ar shows the Arabic policy on an English site, right to left', () => {
    renderPage('en', '?lang=ar');
    expect(textOf('سياسة الخصوصية')).toHaveAttribute('lang', 'ar');
    expect(textOf('سياسة الخصوصية')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('heading', { level: 2, name: policy.ar.retention.title })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem('mutaba3a-language')).toBe('en');
  });

  it('an unknown ?lang falls back to the page language', () => {
    renderPage('ar', '?lang=fr');
    expect(textOf('سياسة الخصوصية')).not.toHaveAttribute('lang');
    expect(document.body.textContent).not.toMatch(/\blanding\.[a-zA-Z]/);
  });
});
