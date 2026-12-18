import type { HelpLanguage } from '../../../content/help/types.ts';

/**
 * MUT-2020: the calculators' number text, written by hand and not by Intl, so the prerender and every browser write
 * the same characters (the help centre's dates do the same). Latin digits in all three languages.
 */
export function formatShekels(agorot: number, language: HelpLanguage): string {
  const whole = Math.floor(agorot / 100);
  const cents = String(agorot % 100).padStart(2, '0');
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return language === 'en' ? `₪${grouped}.${cents}` : `${grouped}.${cents} ₪`;
}
