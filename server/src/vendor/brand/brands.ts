import { ART } from './art.gen.js';

export const LOCALES = ['ar', 'en', 'he'] as const;
export type Locale = (typeof LOCALES)[number];
/** The accent in each theme, and the text on it. The accent is also a link's colour on the page. */
export interface Accent { light: string; onLight: string; dark: string; onDark: string }
/** One drawing for each theme, as SVG text. */
export interface Drawing { light: string; dark: string }
/** A language with no wordmark shows the mark with the name in text. A wordmark without a mark is the whole logo. */
export interface Art { mark?: Drawing; wordmark?: Partial<Record<Locale, Drawing>> }
export interface Brand { key: string; name: Record<Locale, string>; accent: Accent; art: Art }

export const BRANDS = {
  mtb3a: {
    key: 'mtb3a', name: { ar: 'متابعة', en: 'MTB3A', he: 'MTB3A' },
    accent: { light: '#5e439e', onLight: '#ffffff', dark: '#bcabf1', onDark: '#1c1430' },
    art: { mark: ART['mtb3a-mark'], wordmark: { en: ART['mtb3a-wordmark'], he: ART['mtb3a-wordmark'] } },
  },
  malafat: {
    key: 'malafat', name: { ar: 'ملفات', en: 'Malafat', he: 'Malafat' },
    accent: { light: '#655066', onLight: '#ffffff', dark: '#c8b8c8', onDark: '#1e181f' },
    art: { wordmark: { ar: ART['malafat-logo-ar'], en: ART['malafat-logo-latin'], he: ART['malafat-logo-latin'] } },
  },
  mthool: {
    key: 'mthool', name: { ar: 'مثول', en: 'Mthool', he: 'מתול' },
    accent: { light: '#4b5825', onLight: '#ffffff', dark: '#b3c084', onDark: '#141512' },
    art: { mark: ART['mthool-mark'] },
  },
  makhzan: {
    key: 'makhzan', name: { ar: 'مخزن', en: 'Makhzan', he: 'מחסן' },
    accent: { light: '#574555', onLight: '#ffffff', dark: '#eadfe6', onDark: '#2a1f27' },
    art: { mark: ART['makhzan-mark'] },
  },
  barmajiyat: {
    key: 'barmajiyat', name: { ar: 'برمجيات', en: 'Barmajiyat', he: 'Barmajiyat' },
    accent: { light: '#0e3b43', onLight: '#ffffff', dark: '#7cc4ce', onDark: '#04181c' },
    art: { mark: ART['barmajiyat-mark'] },
  },
} as const satisfies Record<string, Brand>;
export type BrandKey = keyof typeof BRANDS;

/** The signature beside an app's logo. */
export const BY: Record<Locale, string> = { ar: 'من برمجيات', en: 'by Barmajiyat', he: 'מבית Barmajiyat' };

/** The sign-in page calls Makhzan `docs`. */
const ALIASES: Record<string, BrandKey> = { docs: 'makhzan' };

/** The brand of an app key from anywhere, a link included. Null for a key we don't know. */
export function brandOf(key: unknown): Brand | null {
  if (typeof key !== 'string') return null;
  const known = Object.hasOwn(ALIASES, key) ? ALIASES[key]! : key;
  return Object.hasOwn(BRANDS, known) ? BRANDS[known as BrandKey] : null;
}
