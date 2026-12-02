import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useAcceptPartnerTerms } from '../../data/partnerQueries';
import { partnerTermsHref } from '../../terms';
import { monthYear } from './partnerRules';

/**
 * MUT-583 F1 (with MUT-585): the terms card replaces the tab's content until the partner accepts the current version.
 * `updated` is the new-version state (he accepted an older one): the link card stays hidden until he accepts again,
 * though his link keeps working for clients. One button; a failed save brings it back with a rose banner.
 * MUT-1065: while the operator hasn't made the terms final, no Accept: the card says they are not in force yet.
 */
export function PartnerTermsCard({ termsVersion, updated, final = true }: { termsVersion: string; updated: boolean; final?: boolean }) {
  const { t, language } = useLanguage();
  const accept = useAcceptPartnerTerms();
  const href = partnerTermsHref(language);
  return (
    <section className="hp-card hp-partner-terms" aria-labelledby="hp-partner-terms-title" data-testid="partner-terms">
      <h2 id="hp-partner-terms-title">{t(updated ? 'hosted.partner.terms.updated' : 'hosted.partner.terms.title')}</h2>
      <p className="hp-muted">{t('hosted.partner.terms.version', { month: monthYear(termsVersion, language) })}</p>
      {href && (
        <p>
          <a href={href} target="_blank" rel="noopener noreferrer">
            {t('hosted.partner.terms.read')}
          </a>
        </p>
      )}
      {accept.isError && (
        <p className="hp-banner hp-banner-error" role="alert">
          {t('hosted.partner.error.notSaved')}
        </p>
      )}
      {final ? (
        <Button type="button" onClick={() => accept.mutate(termsVersion)} isLoading={accept.isPending} keepLabelWhileLoading>
          {t('hosted.partner.terms.accept')}
        </Button>
      ) : (
        <p className="hp-muted" data-partner-terms-draft>
          {t('hosted.partner.terms.notFinal')}
        </p>
      )}
    </section>
  );
}
