import { useParams } from '@tanstack/react-router';
import { useLayoutEffect } from 'react';
import { setReviewersQuiet } from '../analytics/portalAnalytics';
import { isReviewersView } from '../analytics/reviewers';
import { useMe } from '../session/me';

/**
 * MUT-2860: silences analytics while the store reviewers are signed in, or their business is open. A layout effect, so it
 * is said before anything on the page counts itself. Renders nothing.
 */
export function ReviewersQuiet({ profileId }: { profileId: string | undefined }) {
  // A client's book names its business in the address, with no profile on the shell.
  const named = (useParams({ strict: false }) as { profileId?: string }).profileId;
  const quiet = isReviewersView(useMe().user.email, named ?? profileId);
  useLayoutEffect(() => {
    setReviewersQuiet(quiet);
    return () => setReviewersQuiet(false);
  }, [quiet]);
  return null;
}
