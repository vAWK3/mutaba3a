/** MUT-2269: which official badge file a store and page language use (`public/badges/`). */
export type StoreId = 'ios' | 'android';
const FILE: Record<StoreId, string> = { ios: 'app-store', android: 'google-play' };
export const STORE_NAME: Record<StoreId, string> = { ios: 'App Store', android: 'Google Play' };

export function badgeSrc(store: StoreId, language: string): string {
  const lang = language === 'ar' || language === 'he' ? language : 'en';
  return `/badges/${FILE[store]}-${lang}.svg`;
}
