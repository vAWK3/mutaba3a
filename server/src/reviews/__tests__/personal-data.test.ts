import { describe, expect, it } from 'vitest';
import { findPersonalData, isIban, isIsraeliId, isLuhn, personalDataIn } from '../personal-data.js';

/** MUT-2257 AC5: the guard refuses customer data and lets ordinary tax text through. */
describe('personal-data guard (MUT-2257)', () => {
  it.each([
    ['an e-mail', 'Ask rana.haddad@example.co.il about it', 'email'],
    ['a Hebrew e-mail sentence', 'כתובת: דנה@דוגמה.קום', 'email'],
    ['an Israeli mobile', 'התקשר ל-050-1234567 מחר', 'phone'],
    ['a mobile with spaces', '052 123 4567', 'phone'],
    ['an international number', 'Call +972 50 123 4567', 'phone'],
    ['a landline', 'المكتب 02-6234567', 'phone'],
    ['an Israeli ID', 'ת.ז. 123456782', 'israeli_id'],
    ['an Israeli ID in Arabic-Indic digits', 'رقم الهوية ١٢٣٤٥٦٧٨٢', 'israeli_id'],
    ['an IBAN', 'IBAN IL62 0108 0000 0009 9999 999', 'iban'],
    ['a card', 'card 4111 1111 1111 1111 expired', 'card'],
    ['a card with dashes', '5500-0000-0000-0004', 'card'],
  ])('refuses %s', (_name, text, kind) => {
    expect(personalDataIn(text)).toBe(kind);
  });

  it.each([
    ['an amount', 'A deposit of ₪18,000.00 returned after 12 months'],
    ['a percentage', 'VAT 18% from 2025, was 17%'],
    ['a date', 'Due on 2026-12-18, or 18/12/2026'],
    ['an Arabic sentence with numbers', 'هل تُسجَّل الوديعة 2,500 شيكل كدخل في 2027؟'],
    ['a Hebrew question with a section number', 'לפי סעיף 85 לפקודת מס הכנסה, טופס 856 עד 30.4'],
    ['an invoice number', 'Invoice 20261218 and receipt 300045'],
    ['an allocation number of 9 digits that fails the check', 'מספר הקצאה 123456789'],
    ['a year range', '2024-2025'],
    ['a plain help-page URL', 'See https://site.example/help/allocation-number'],
  ])('lets through %s', (_name, text) => {
    expect(personalDataIn(text)).toBeNull();
  });

  it('checks digits: Israeli ID, Luhn and IBAN mod 97', () => {
    expect(isIsraeliId('000000018')).toBe(true);
    expect(isIsraeliId('123456789')).toBe(false);
    expect(isIsraeliId('000000000')).toBe(false);
    expect(isLuhn('4111111111111111')).toBe(true);
    expect(isLuhn('4111111111111112')).toBe(false);
    expect(isLuhn('0000000000000000')).toBe(false);
    expect(isIban('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(isIban('GB82 WEST 1234 5698 7654 33')).toBe(false);
  });

  it('names the first field that carries it, never the value', () => {
    expect(findPersonalData([['title.he', 'שאלה'], ['body.ar', 'راسلني على a@b.io'], ['body.en', '050-1234567']])).toEqual({ field: 'body.ar', kind: 'email' });
    expect(findPersonalData([['title.en', 'Bounced cheque'], ['body.en', null]])).toBeNull();
  });
});
