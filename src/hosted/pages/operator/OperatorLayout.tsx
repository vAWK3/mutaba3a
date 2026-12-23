import type { ReactNode, RefObject } from 'react';
import { Link } from '@tanstack/react-router';
import { useT } from '../../../lib/i18n/core';
import { ErrorIcon } from '../../../components/icons/generated';
import { SectionTabs } from '../../components/SectionTabs';
import { useOperatorAccount, useOperatorSignups } from '../../data/operatorQueries';
import { useSupportAttention } from '../../data/operatorSupportQueries';
import { useReviewsAttention, useReviewsOn } from '../../reviews/useOperatorReviews';
import { OperatorStepUpProvider } from '../../operator/OperatorStepUp';
import { useMe } from '../../session/me';
import { useSelfServiceDoors } from '../../session/selfServiceDoors';

/**
 * MUT-460 (ADR-213, design 6A): the operator console's frame, under `/operator`, in the shell with no profile (the You
 * island is the way out). A title and one tab per part, each with what waits in it. MUT-461 adds Accounts. MUT-960 retired MUT-462's Firms tab (the firm request is gone).
 *
 * MUT-527: a fourth tab, Your settings (your passkeys, the step-up, your own features). And when you have no passkey,
 * every page says once, at the top, that operator changes need one and where to add it, rather than each action failing.
 */
export function OperatorLayout({ headingRef, children }: { headingRef: RefObject<HTMLHeadingElement | null>; children: ReactNode }) {
  const t = useT();
  const signups = useOperatorSignups();
  const waiting = signups.data?.data.length;
  // MUT-1385: the support desk, with how many threads are due soon or late.
  const attention = useSupportAttention();
  // MUT-737 (AC4): with open sign-up nothing waits for review, so Signups is a filter of Accounts, not a tab.
  const openSignup = useSelfServiceDoors().openSignup;
  // MUT-2271 (epic MUT-2250): the review desk, with how many items wait at Changes asked. The list answers 404 while the
  // desk's routes are off; the tab shows only when it answers.
  const reviewsOn = useReviewsOn();
  const reviewsWaiting = useReviewsAttention(reviewsOn);
  const tabs = [
    ...(openSignup ? [] : [{ to: '/operator/signups', label: waiting ? t('hosted.operator.tabs.signupsCount', { count: waiting }) : t('hosted.operator.tabs.signups') }]),
    { to: '/operator/support', label: attention ? t('hosted.operator.tabs.supportCount', { count: attention }) : t('hosted.operator.tabs.support') },
    ...(reviewsOn ? [{ to: '/operator/reviews', label: reviewsWaiting ? t('hosted.operator.tabs.reviewsCount', { count: reviewsWaiting }) : t('hosted.operator.tabs.reviews') }] : []),
    { to: '/operator/accounts', label: t('hosted.operator.tabs.accounts') },
    // MUT-735 (ADR-281): who uses what, on which plan.
    { to: '/operator/usage', label: t('hosted.operator.tabs.usage') },
    // MUT-1232 (epic MUT-1222): which moments work, with each one's switch.
    { to: '/operator/moments', label: t('hosted.operator.tabs.moments') },
    // MUT-1233 (epic MUT-1222): the monthly product-news issues.
    { to: '/operator/product-news', label: t('hosted.operator.tabs.productNews') },
    // MUT-2052 (epic MUT-2048): what each campaign mail did.
    { to: '/operator/mail', label: t('hosted.operator.tabs.mail') },
    // MUT-1020 (epic MUT-579): each accountant partner's funnel next to the organic baseline.
    { to: '/operator/partners', label: t('hosted.operator.tabs.partners') },
    // MUT-1108 (epic MUT-1101): who is ending their pilot, with the recap and a WhatsApp draft.
    { to: '/operator/pilot-ending', label: t('hosted.operator.tabs.pilotEnding') },
    { to: '/operator/you', label: t('hosted.operator.tabs.you') },
  ];
  return (
    <OperatorStepUpProvider>
      <div className="hp-operator">
        <header className="hp-page-header">
          <h1 ref={headingRef} tabIndex={-1}>
            {t('hosted.operator.title')}
          </h1>
        </header>
        <SectionTabs label={t('hosted.operator.title')} tabs={tabs} />
        <NoPasskeyBanner />
        {children}
      </div>
    </OperatorStepUpProvider>
  );
}

/** Read from your own account view (shared with Your settings); says nothing until it is known, or if it can't be read. */
function NoPasskeyBanner() {
  const t = useT();
  const own = useOperatorAccount(useMe().user.id);
  if (own.data?.account.passkeyCount !== 0) return null;
  return (
    <div className="hp-banner hp-banner-warning hp-operator-no-passkey" role="status">
      <ErrorIcon className="hp-banner-icon" />
      <span>
        {t('hosted.operator.noPasskey.banner')}{' '}
        <Link to="/settings/security" search={{ passkeys: true }}>
          {t('hosted.operator.noPasskey.link')}
        </Link>
      </span>
    </div>
  );
}
