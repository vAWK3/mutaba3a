import { useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { ErrorIcon } from '../../../components/icons/generated';
import { useLanguage } from '../../../lib/i18n/core';
import { trackPortal } from '../../analytics/portalAnalytics';
import { useAttemptKey } from '../../data/attemptKey';
import { useApplyCategoryOffers, useCategoryOffers } from '../../data/expenseQueries';

/**
 * MUT-2139: "Suggested" at the head of the Categories drawer: what the profile's own template has that it lacks (Employee
 * expenses for a profile from before it existed; an archived one comes back as a restore). One tap adds or restores
 * them all; nothing shows when there is nothing to offer.
 */
export function CategorySuggested({ profileId }: { profileId: string }) {
  const { t } = useLanguage();
  const offers = useCategoryOffers(profileId);
  const apply = useApplyCategoryOffers(profileId);
  const attempt = useAttemptKey();
  const [failed, setFailed] = useState(false);
  // The first template is the general one: what a business starts with (the drawer offers what is new there).
  const template = offers.data?.templates[0];
  const entries = [...(template?.add ?? []), ...(template?.restore ?? [])];
  if (!template || entries.length === 0) return null;

  const take = async () => {
    setFailed(false);
    try {
      const body = { entries: entries.map((e) => e.presetKey) };
      await apply.mutateAsync({ body, idempotencyKey: attempt.keyFor(body) });
      attempt.succeeded();
      void trackPortal('category_offer_applied', { template: template.key, count: entries.length, place: 'settings' });
    } catch {
      setFailed(true);
    }
  };

  return (
    <section className="hp-category-suggested" aria-label={t('hosted.categories.review.suggested')}>
      <h3 className="hp-category-group-title">{t('hosted.categories.review.suggested')}</h3>
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <ErrorIcon className="hp-banner-icon" />
          <span>{t('hosted.categories.errors.failed')}</span>
        </div>
      )}
      <ul className="hp-passkey-list hp-category-list">
        {entries.map((e) => (
          <li key={e.presetKey} className="hp-passkey-row">
            <span className="hp-passkey-name" dir="auto">
              {e.name}
            </span>
          </li>
        ))}
      </ul>
      <Button type="button" variant="secondary" disabled={apply.isPending} onClick={() => void take()}>
        {t('hosted.categories.review.add')}
      </Button>
    </section>
  );
}
