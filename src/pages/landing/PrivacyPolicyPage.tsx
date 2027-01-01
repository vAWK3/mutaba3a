import { useTIn } from '../../lib/i18n';
import { legalLanguageOf } from '../../content/legal/language';
import { LegalPage } from './LegalPage';

/*
 * Authoring note: the policy is ordinary copy (landing.privacyPolicy.*), not a frozen, accepted text like the terms
 * (MUT-324), so a revision is an edit plus a new "Last updated" date. Legal wording is Basel's. He approved this short
 * text on 2026-12-27: only what the law requires a notice to say, and no promise the code doesn't keep. A number stays
 * only where code enforces it (issued documents: server/src/issuing/retention.ts; payroll: server/src/payroll/retention.ts;
 * closing an account: 30 days). The terms point here for providers, deletion and retention: keep those sections.
 */

/** Each section in order, with the keys of its list. */
const SECTIONS: readonly { key: string; body: boolean; items: readonly string[] }[] = [
  { key: 'responsible', body: true, items: ['business', 'us'] },
  { key: 'data', body: true, items: ['account', 'business', 'records', 'payroll', 'device', 'technical', 'errors', 'contact', 'links'] },
  { key: 'purposes', body: true, items: ['service', 'legal', 'interest', 'consent'] },
  { key: 'recipients', body: true, items: ['people', 'authorities', 'anthropic', 'providers', 'group', 'apps', 'staff'] },
  { key: 'location', body: true, items: [] },
  { key: 'retention', body: false, items: ['documents', 'payroll', 'account', 'rest'] },
  { key: 'yourRights', body: true, items: ['business', 'us', 'regulator'] },
  { key: 'browser', body: true, items: [] },
];

/**
 * The policy for every MTB3A app and the website. A link from the phone or the portal names its language (`?lang`,
 * MUT-356), which wins over the page language for the policy text only and is never stored, as on /terms.
 */
export function PrivacyPolicyPage({ search = '' }: { search?: string }) {
  const linked = legalLanguageOf(search);
  const t = useTIn(linked);
  return (
    <LegalPage
      textLanguage={linked ?? undefined}
      title={t('landing.privacyPolicy.title')}
      updated={t('landing.privacyPolicy.updated')}
      sections={SECTIONS.map(({ key, body, items }) => ({
        title: t(`landing.privacyPolicy.${key}.title`),
        paragraphs: body ? [t(`landing.privacyPolicy.${key}.body`)] : [],
        items: items.map((item) => t(`landing.privacyPolicy.${key}.items.${item}`)),
      }))}
    />
  );
}
