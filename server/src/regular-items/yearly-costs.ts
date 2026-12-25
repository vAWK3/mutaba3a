import type { UserLocale } from '../repositories/ports.js';

/**
 * MUT-2462: costs most people have once a year, offered to tick. Data: a country's list changes here and nowhere else. No
 * amounts, since any would be made up. The Arabic and Hebrew names are drafts until Basel approves them.
 */
export interface YearlyCost {
  key: string;
  name: Record<UserLocale, string>;
  /** ISO 3166-1; null = everywhere. */
  countries: readonly string[] | null;
}

export const YEARLY_COSTS: readonly YearlyCost[] = [
  { key: 'arnona', name: { en: 'Arnona', ar: 'أرنونا', he: 'ארנונה' }, countries: ['IL'] },
  { key: 'property_tax', name: { en: 'Property tax', ar: 'ضريبة الأملاك', he: 'מס רכוש' }, countries: ['PS', 'JO'] },
  { key: 'car', name: { en: 'Car insurance and test', ar: 'تأمين السيارة والفحص السنوي', he: 'ביטוח רכב וטסט' }, countries: null },
  { key: 'holidays', name: { en: 'Holidays', ar: 'الأعياد', he: 'חגים' }, countries: null },
  { key: 'school', name: { en: 'School', ar: 'المدرسة', he: 'בית ספר' }, countries: null },
];

/** A person's country isn't stored, so their time zone says which list they get; an unknown one gets the common costs. */
const COUNTRY_OF_ZONE: Readonly<Record<string, string>> = { 'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL', Israel: 'IL', 'Asia/Hebron': 'PS', 'Asia/Gaza': 'PS', 'Asia/Amman': 'JO' };

export function yearlyCostsFor(timezone: string): YearlyCost[] {
  const country = COUNTRY_OF_ZONE[timezone];
  return YEARLY_COSTS.filter((c) => c.countries === null || (country !== undefined && c.countries.includes(country)));
}

export const yearlyCostKey = (cost: Pick<YearlyCost, 'key'>): string => `yearly:${cost.key}`;
