import { useEffect, useState } from 'react';
import { hostedPortalUrl } from '../../lib/goHosted';
import { landingLanguageOf, useLanguage, useT, useTIn } from '../../lib/i18n';
import { legalLanguageOf } from '../../content/legal/language';
import { LATEST_PARTNER_TERMS_VERSION, loadPartnerTerms, type PartnerTermsText } from '../../content/legal/partnerTerms';
import { LegalPage } from './LegalPage';
import { DRAFT_STATUS, fetchPartnerTermsStatus, partnerTermsDay, type PartnerTermsStatus } from './partnerTermsStatus';

type Shown = { key: string; text: PartnerTermsText | null } | null;

/**
 * /partner-terms (MUT-585): the partner program's terms in the page language, the terms page's layout. A portal or
 * phone link names the language it shows (`?lang`), which wins for the text only.
 *
 * MUT-1065: the line under the title comes from the API's status, not the hashed text: the draft line until the
 * operator makes the version final, then "In force from <date>". Until the API answers (or if it can't), the draft line.
 */
export function PartnerTermsPage({ search = '' }: { search?: string }) {
  const t = useT();
  const { language } = useLanguage();
  const linked = legalLanguageOf(search);
  const textLanguage = linked ?? landingLanguageOf(language);
  const tText = useTIn(linked);
  const [shown, setShown] = useState<Shown>(null);
  const [status, setStatus] = useState<PartnerTermsStatus>(DRAFT_STATUS);

  useEffect(() => {
    let live = true;
    void loadPartnerTerms(textLanguage).then((text) => {
      if (live) setShown({ key: textLanguage, text });
    });
    return () => {
      live = false;
    };
  }, [textLanguage]);

  useEffect(() => {
    let live = true;
    void fetchPartnerTermsStatus(hostedPortalUrl(), LATEST_PARTNER_TERMS_VERSION).then((answer) => {
      if (live) setStatus(answer);
    });
    return () => {
      live = false;
    };
  }, []);

  const current = shown && shown.key === textLanguage ? shown : null;
  if (!current) return <LegalPage title={t('landing.partnerTerms.title')} loading sections={[]} />;
  if (!current.text) return <LegalPage title={t('landing.partnerTerms.title')} sections={[]} />;
  const { text } = current;
  const statusLine =
    status.state === 'FINAL'
      ? tText('landing.partnerTerms.inForce', { date: partnerTermsDay(status.finalAt, textLanguage) })
      : tText('landing.partnerTerms.draft', { date: partnerTermsDay(text.version, textLanguage) });
  return <LegalPage title={text.title} textLanguage={linked ?? undefined} updated={statusLine} intro={text.intro} sections={text.sections.map((s) => ({ title: s.title, paragraphs: s.body }))} />;
}
