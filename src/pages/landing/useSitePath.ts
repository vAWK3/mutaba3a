import { useLanguage } from '../../lib/i18n';
import { localizedPath } from './seo/languages';

/**
 * A website page's address in the language on screen (MUT-691 D2): `/privacy` in Arabic, `/en/privacy` in
 * English. Links between website pages use it, so a crawler on an English page finds the English pages and a
 * reader keeps their language.
 */
export function useSitePath(): (path: string) => string {
  const { language } = useLanguage();
  return (path) => localizedPath(path, language);
}
