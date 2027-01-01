import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { useMediaQuery } from '../../../../lib/motion/mediaQuery';
import type { HostedProfile } from '../../../api/client';
import { useIssueFirstLead } from '../../../data/useIssueFirstLead';
import { useProfileHome } from '../../../data/profileHomeQueries';
import { useReceiptsAvailability } from '../../../data/receiptQueries';
import { useStatementsAvailability } from '../../../data/bankStatementQueries';
import { AddLane } from '../add/AddLane';
import { HomeNotices } from '../HomeTodo';
import { otherLines, useWaiting } from '../useWaiting';
import { FiguresReveal } from './FiguresReveal';
import { LeadCard } from './LeadCard';
import { NeedsYou } from './NeedsYou';
import { YourAccountant } from '../YourAccountant';
import { RecentLists } from './RecentLists';
import { useHomeViewed } from './useHomeViewed';

/**
 * MUT-2145 (epic MUT-2131, layout A "Lane and page", Basel 2026-12-17): the business Home. The lane (Issue document, then
 * today's receipt and statement actions) stays in view beside the page: Needs you, then Recent documents and Recent
 * customers. In a phone browser it is one column and This month sits below Needs you, on a desktop above it (MUT-2146:
 * the figures are hidden until asked for, and are the only amounts on this page, ADR-641).
 */
/** Where the page is one column (hosted.css, `.hp-home-business`). */
const PHONE_BROWSER = '(max-width: 760px)';

export function BusinessHome({ profile, onAddIncome, heading }: { profile: HostedProfile; onAddIncome: (() => void) | undefined; heading?: RefObject<HTMLHeadingElement | null> }) {
  const { availability, toReview } = useReceiptsAvailability(profile.id);
  const statements = useStatementsAvailability(profile.id).availability === 'on';
  const first = useIssueFirstLead();
  const home = useProfileHome(profile.id, true);
  const w = useWaiting(profile, availability, toReview ?? 0);
  const cards = w.state === 'groups' ? (w.reviewCount > 0 ? 1 : 0) + otherLines(w) : 0;
  useHomeViewed(profile.team === true ? 'firm' : 'business', home, cards, w.state !== 'pending');
  const phone = useMediaQuery(PHONE_BROWSER);
  const figures = <FiguresReveal key={profile.id} profile={profile} home={home} />;
  const lead = first.lead || first.loading ? <LeadCard loading={first.loading} onRecord={onAddIncome ?? (() => {})} /> : undefined;
  return (
    <>
      <HomeNotices heading={heading} />
      <div className="hp-home-business">
        <StickyLane>
          <AddLane profile={profile} availability={availability} onAddIncome={onAddIncome} statements={statements} lead={lead} />
        </StickyLane>
        <div className="hp-home-page">
          <div className="hp-home-figures-slot" data-slot="figures">
            {!phone && figures}
          </div>
          <NeedsYou profile={profile} w={w} home={home.data?.needsYou} />
          <YourAccountant profile={profile} />
          <div className="hp-home-figures-slot hp-home-figures-slot-phone" data-slot="figures-phone">
            {phone && figures}
          </div>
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
