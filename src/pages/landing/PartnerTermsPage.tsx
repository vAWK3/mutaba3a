import { useEffect, useState } from 'react';
import { landingLanguageOf, useLanguage, useT } from '../../lib/i18n';
import { legalLanguageOf } from '../../content/legal/language';
import { loadPartnerTerms } from '../../content/legal/partnerTerms';
import type { TermsText } from '../../content/legal/terms';
import { LegalPage } from './LegalPage';

type Shown = { key: string; text: TermsText | null } | null;

/**
 * /partner-terms (MUT-585): the partner program's terms in the page language, the terms page's layout. A portal or
 * phone link names the language it shows (`?lang`), which wins for the text only.
 */
export function PartnerTermsPage({ search = '' }: { search?: string }) {
  const t = useT();
  const { language } = useLanguage();
  const linked = legalLanguageOf(search);
  const textLanguage = linked ?? landingLanguageOf(language);
  const [shown, setShown] = useState<Shown>(null);

  useEffect(() => {
    let live = true;
    void loadPartnerTerms(textLanguage).then((text) => {
      if (live) setShown({ key: textLanguage, text });
    });
    return () => {
      live = false;
    };
  }, [textLanguage]);

  const current = shown && shown.key === textLanguage ? shown : null;
  if (!current) return <LegalPage title={t('landing.partnerTerms.title')} loading sections={[]} />;
  if (!current.text) return <LegalPage title={t('landing.partnerTerms.title')} sections={[]} />;
  const { text } = current;
  return <LegalPage title={text.title} textLanguage={linked ?? undefined} updated={text.updated} intro={text.intro} sections={text.sections.map((s) => ({ title: s.title, paragraphs: s.body }))} />;
}
