import { describe, expect, it } from 'vitest';
import { payPageDay } from '../billing/checkout.js';
import { CURRENT_TERMS, termsLocaleFor } from '../legal.js';
// eslint-disable-next-line no-restricted-imports -- the Hebrew header names are the subject of this test, not the download
import { EXPENSE_COLUMNS, INCOME_COLUMNS, SHEET_NAMES, SOURCE_LABELS, SUMMARY_COLUMNS, SUMMARY_LABELS, VAT_TREATMENT_LABELS, headersOf } from '../period-pack/columns.js';
import { PERSONAL_PROFILE_NAME } from '../personal-profile.js';
import { preferredLanguage } from '../routes/shared.js';
import { termsAcceptanceOf } from '../terms-acceptance.js';
import { mailLocale } from '../email/templates/mail-locale.js';
import { renderMail } from '../email/templates/index.js';

/** MUT-684 (MUT-682 D7, D10, D12, D14): the server accepts and serves `he`. */
describe('Accept-Language', () => {
  it.each([
    ['he-IL', 'he'],
    ['he', 'he'],
    ['iw', 'he'],
    ['iw-IL,en;q=0.5', 'he'],
    ['en;q=0.4,he;q=0.9', 'he'],
    ['fr,en;q=0.5,he;q=0.4', 'en'],
    ['fr', null],
  ])('%s reads as %s', (header, expected) => {
    expect(preferredLanguage(header)).toBe(expected);
  });
});

describe('terms for a Hebrew person (D10, D14)', () => {
  it('maps he to the English text and records en', () => {
    expect(termsLocaleFor('he')).toBe('en');
    expect(termsLocaleFor('ar')).toBe('ar');
    const acceptance = termsAcceptanceOf(CURRENT_TERMS, 'he', 'device', undefined);
    expect(acceptance.locale).toBe('en');
    expect(acceptance.textSha256).toBe(CURRENT_TERMS.sha256.en);
  });
});

describe('mail for a Hebrew person (D12)', () => {
  it('reads English until MUT-685', () => {
    expect(mailLocale('he')).toBe('en');
    const vars = { link: 'https://app.example.com/setup#t', validHours: 24 };
    expect(renderMail('finish-signup', 'he', vars).subject).toBe(renderMail('finish-signup', 'en', vars).subject);
  });
});

describe('Hebrew words', () => {
  it('has a Hebrew header for every Excel column, sheet and label', () => {
    for (const columns of [EXPENSE_COLUMNS, INCOME_COLUMNS, SUMMARY_COLUMNS]) {
      for (const h of headersOf(columns, 'he')) expect(h.trim()).not.toBe('');
    }
    expect(Object.values(SHEET_NAMES).map((n) => n.he)).toEqual(['הוצאות', 'הכנסות', 'סיכום']);
    for (const w of [...Object.values(SUMMARY_LABELS), ...Object.values(VAT_TREATMENT_LABELS), ...Object.values(SOURCE_LABELS)]) expect(w.he.trim()).not.toBe('');
    for (const name of Object.values(SHEET_NAMES)) expect(name.he.length).toBeLessThanOrEqual(31);
  });

  it('names the personal profile and pay-page dates in Hebrew', () => {
    expect(PERSONAL_PROFILE_NAME.he).toBe('אישי');
    expect(payPageDay(new Date('2026-12-03T10:00:00Z'), 'he')).toBe('3 בדצמבר 2026');
  });
});
