/**
 * MUT-1606 (epic MUT-566, plan mut-1580-1578): the Israeli bank codes a business's transfer details name, with each
 * bank's name in the portal's three languages. Pure data, no imports: the server, local mode, the portal and the PDF
 * (MUT-1607) read the same list (the portal through its ESLint allowance for `server/src/banking`, as the consent
 * catalog does; the server image is built from `server/` alone, so the shared copy lives here).
 *
 * A bank that isn't here (a Palestinian bank, a bank abroad, a code this list lacks) is typed as free text
 * (`bankName`); a code missing from this list is still accepted. Names are drafts for the Arabic copy pass.
 */

export interface IsraeliBank {
  /** Two digits, as the bank's cheques and statements print it. */
  code: string;
  names: { ar: string; en: string; he: string };
}

export const ISRAELI_BANKS: readonly IsraeliBank[] = [
  { code: '04', names: { ar: 'بنك يهاف', en: 'Bank Yahav', he: 'בנק יהב' } },
  { code: '09', names: { ar: 'بنك البريد', en: 'Postal Bank', he: 'בנק הדואר' } },
  { code: '10', names: { ar: 'بنك لئومي', en: 'Bank Leumi', he: 'בנק לאומי' } },
  { code: '11', names: { ar: 'بنك ديسكونت', en: 'Discount Bank', he: 'בנק דיסקונט' } },
  { code: '12', names: { ar: 'بنك هبوعليم', en: 'Bank Hapoalim', he: 'בנק הפועלים' } },
  { code: '14', names: { ar: 'بنك أوتسار هحيال', en: 'Otsar Ha-Hayal', he: 'בנק אוצר החייל' } },
  { code: '17', names: { ar: 'بنك مركنتيل ديسكونت', en: 'Mercantile Discount Bank', he: 'בנק מרכנתיל דיסקונט' } },
  { code: '18', names: { ar: 'وان زيرو', en: 'One Zero', he: 'וואן זירו' } },
  { code: '20', names: { ar: 'بنك مزراحي طفحوت', en: 'Mizrahi-Tefahot Bank', he: 'בנק מזרחי טפחות' } },
  { code: '22', names: { ar: 'سيتي بنك', en: 'Citibank', he: 'סיטיבנק' } },
  { code: '23', names: { ar: 'HSBC', en: 'HSBC', he: 'HSBC' } },
  { code: '31', names: { ar: 'البنك الدولي الأول', en: 'First International Bank', he: 'הבנק הבינלאומי' } },
  { code: '46', names: { ar: 'بنك مساد', en: 'Bank Massad', he: 'בנק מסד' } },
  { code: '52', names: { ar: 'بنك بوعالي أغودات يسرائيل', en: 'Poalei Agudat Israel Bank', he: 'בנק פועלי אגודת ישראל' } },
  { code: '54', names: { ar: 'بنك القدس', en: 'Bank of Jerusalem', he: 'בנק ירושלים' } },
];

/** The bank with this code ("12", "012" and "4" are found as 12 and 04), or null. */
export function israeliBankByCode(code: string | null | undefined): IsraeliBank | null {
  const digits = code?.trim() ?? '';
  if (!/^\d{1,3}$/.test(digits)) return null;
  const value = digits.replace(/^0+(?=\d)/, '');
  return ISRAELI_BANKS.find((bank) => bank.code.replace(/^0+(?=\d)/, '') === value) ?? null;
}
