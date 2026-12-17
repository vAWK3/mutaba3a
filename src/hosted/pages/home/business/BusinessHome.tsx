import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import type { HostedProfile } from '../../../api/client';
import { useIssueFirstLead } from '../../../data/useIssueFirstLead';
import { useProfileHome } from '../../../data/profileHomeQueries';
import { useReceiptsAvailability } from '../../../data/receiptQueries';
import { useStatementsAvailability } from '../../../data/bankStatementQueries';
import { AddLane } from '../add/AddLane';
import { HomeNotices } from '../HomeTodo';
import { otherLines, useWaiting } from '../useWaiting';
import { LeadCard } from './LeadCard';
import { NeedsYou } from './NeedsYou';
import { RecentLists } from './RecentLists';
import { useHomeViewed } from './useHomeViewed';

/**
 * MUT-2145 (epic MUT-2131, layout A "Lane and page", Basel 2026-12-17): the business Home. The lane (Issue document, then
 * today's receipt and statement actions) stays in view beside the page: Needs you, then Recent documents and Recent
 * customers. In a phone browser it is one column and the space for This month sits below Needs you; the figures are
 * MUT-2146's, so that space is left and nothing is drawn in it. No amount anywhere on this page.
 */
export function BusinessHome({ profile, onAddIncome, heading }: { profile: HostedProfile; onAddIncome: (() => void) | undefined; heading?: RefObject<HTMLHeadingElement | null> }) {
  const { availability, toReview } = useReceiptsAvailability(profile.id);
  const statements = useStatementsAvailability(profile.id).availability === 'on';
  const first = useIssueFirstLead();
  const home = useProfileHome(profile.id, true);
  const w = useWaiting(profile, availability, toReview ?? 0);
  const cards = w.state === 'groups' ? (w.reviewCount > 0 ? 1 : 0) + otherLines(w) : 0;
  useHomeViewed(profile.team === true ? 'firm' : 'business', home, cards, w.state !== 'pending');
  const lead = first.lead || first.loading ? <LeadCard loading={first.loading} onRecord={onAddIncome ?? (() => {})} /> : undefined;
  return (
    <>
      <HomeNotices heading={heading} />
      <div className="hp-home-business">
        <StickyLane>
          <AddLane profile={profile} availability={availability} onAddIncome={onAddIncome} statements={statements} lead={lead} />
        </StickyLane>
        <div className="hp-home-page">
          {/* MUT-2146: This month, here on a desktop and below Needs you in a phone browser. Left empty on purpose. */}
          <div className="hp-home-figures-slot" data-slot="figures" />
          <NeedsYou profile={profile} w={w} />
          <div className="hp-home-figures-slot hp-home-figures-slot-phone" data-slot="figures-phone" />
          <RecentLists profileId={profile.id} home={home} />
        </div>
      </div>
    </>
  );
}

/**
 * The lane stays in view while the page scrolls (`ux.md` 3.1): sticky under the top bar, or, when it is taller than the
 * window, lower, so that its foot can always be reached. Its height goes to a CSS variable from a ResizeObserver, with no
 * React state; the stylesheet does the rest.
 */
function StickyLane({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const write = () => el.style.setProperty('--hp-lane-height', `${el.offsetHeight}px`);
    write();
    const observer = new ResizeObserver(write);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="hp-home-lane" ref={ref}>
      {children}
    </div>
  );
}
