import { useT } from '../../../lib/i18n/core';
import { CategoryReview } from '../../components/categoryPicker/CategoryReview';

/** MUT-2139 (pick A): "Your categories", right after "Your business" while CATEGORY_SETUP is on. Skip or Next, then on. */
export function SignupCategoriesStep({ profileId, onFinished }: { profileId: string; onFinished: () => void }) {
  const t = useT();
  return (
    <div className="hp-card hp-signin-card hp-signup-business">
      <h1>{t('hosted.categories.review.title')}</h1>
      <CategoryReview profileId={profileId} entry="signup" onFinished={onFinished} />
    </div>
  );
}
