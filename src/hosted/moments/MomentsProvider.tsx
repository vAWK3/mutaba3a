import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useLocation, useParams, useSearch } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { usePortalUsage } from '../analytics/portalAnalytics';
import { useSaveMomentActive } from '../components/SaveMoment/saveMomentStore';
import { registerAfterSave, registerSaveConfirmed } from '../components/SaveMoment/afterSaveSlot';
import { useDailyCheckin } from '../data/dailyCheckinQueries';
import { pickShellOverlay } from '../data/filters';
import { passkeySuggestionShows } from '../data/passkeyPrompt';
import { typePromptDue } from '../data/taxIdentityRules';
import { trialWelcomeDue } from '../data/trialPrompt';
import { passkeySupport } from '../passkeys/webauthn';
import { useMe, useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { trialWelcomeOfferPending } from '../session/trialWelcomeOffer';
import { destinationOf } from '../shell/destinations';
import { usePilotMilestones } from '../data/pilotMilestoneQueue';
import { pilotRecapSheetOf } from '../data/pilotEnd';
import { receiptAiAskIs } from '../data/receiptAi';
import { usePilot, usePilotStarter } from '../data/pilotQueries';
import { blockedByDeepLink, entryOf, landingOf, leftLanding } from './momentLanding';
import { recordNotSeen, recordShown } from './momentLedger';
import { MomentsOnContext } from './momentGate';
import { tabMomentUsed } from './momentSession';
import { MOMENT_TIMING, useMomentStore, type NextMoment } from './momentStore';
import { candidatesOf, exclusionsOf, renderableNow, type MomentSlot, type RenderFacts } from './portalMoments';
import { momentQuery, useMoment } from './useMoment';

/**
 * MUT-1226 (epic MUT-1222, ADR-441, ADR-443): the portal's arbiter client. The server chooses which moment and keeps the
 * budget (`GET /v1/me/moments/next`); this chooses when:
 *
 *   idle        Home, or any page a moment can draw on, with nothing on top for 1.5 s
 *   after_save  asked at the save confirmation's Confirm; a moment that arrives after Done's beat is dropped (plan §1.8)
 *   launch      required moments only, none of which the portal draws, so it is never asked
 *
 * At most one interrupting moment per tab (sessionStorage), never over a deep-linked page's first render, hidden while a
 * drawer is open. Each moved ask keeps its own component, rules and look: it draws only when it is the chosen moment
 * (`useMomentGate`). With `/v1/me` features lacking `moments` nothing here runs and every gate says yes: the portal
 * behaves exactly as before.
 */

function domDrawerOpen(): boolean {
  return document.querySelector('.drawer-overlay') !== null;
}

function subscribeDrawers(listener: () => void): () => void {
  const observer = new MutationObserver(listener);
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}

function usePageVisible(): boolean {
  return useSyncExternalStore(
    (listener) => {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    () => document.visibilityState === 'visible',
    () => true,
  );
}

/** After `ms` of the same value, the value; null meanwhile. */
function useSettled<T>(value: T, ms: number): T | null {
  const [settled, setSettled] = useState<T | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return settled === value ? value : null;
}

/** What each moment's own component says now, read once per render for the engine. */
function useRenderFacts(hasProfile: boolean): RenderFacts {
  const me = useMe();
  const local = useIsLocalMode();
  const pathname = useLocation({ select: (location) => location.pathname });
  const search = useSearch({ strict: false }) as Record<string, unknown>;
  const profileId = (useParams({ strict: false }) as { profileId?: string }).profileId ?? null;
  const onHome = destinationOf(pathname) === 'home';
  const urlOverlay = Object.keys(pickShellOverlay(search)).length > 0;
  const domOverlay = useSyncExternalStore(subscribeDrawers, domDrawerOpen, () => false);
  const usageAsk = usePortalUsage((state) => state.ask && state.owner !== null && state.choice !== 'unavailable');
  const checkin = useDailyCheckin(onHome && !local);
  const { billing } = usePilot();
  const starter = usePilotStarter(true, true);
  const pilotQueued = usePilotMilestones((state) => state.queue.length > 0);
  const saving = useSaveMomentActive();
  const now = new Date();
  return {
    onHome,
    profileId: local ? null : profileId,
    homeView: search.view === 'in-out' ? 'in-out' : 'todo',
    drawerOpen: urlOverlay || domOverlay,
    usageAsk: !local && usageAsk && onHome,
    passkeyDue: passkeySuggestionShows(me, { supported: passkeySupport(), local, now }),
    businessTypeDue: !local && typePromptDue(me, me.profiles.find((p) => p.id === profileId)),
    checkinOfferDue: !local && checkin.data?.enabled !== false && checkin.data?.offerDue === true,
    trialWelcomeDue: hasProfile && !local && trialWelcomeOfferPending() && trialWelcomeDue(me, now),
    pilotRecapDue: !local && pilotRecapSheetOf(billing, me, now) !== null,
    pilotStarterDue: !local && starter.sheet !== null,
    pilotQueued,
    saving,
    receiptAiStart: !local && receiptAiAskIs(me, 'start'),
    receiptAiHome: !local && receiptAiAskIs(me, 'home'),
  };
}

interface Pending {
  token: number;
  moment: NextMoment | null;
  ready: boolean;
}

function Engine({ hasProfile }: { hasProfile: boolean }) {
  const queryClient = useQueryClient();
  const facts = useRenderFacts(hasProfile);
  const pathname = useLocation({ select: (location) => location.pathname });
  const [landing, setLanding] = useState(() => landingOf(pathname));
  const live = leftLanding(landing, pathname);
  if (live !== landing) setLanding(live);
  const blocked = blockedByDeepLink(live, pathname);
  const entry = entryOf(live, pathname);

  const chosen = useMomentStore((state) => state.chosen);
  const spent = useMomentStore((state) => state.spent);
  const onScreen = useMomentStore((state) => (state.chosen ? state.onScreen.has(state.chosen.moment.id) : false));
  const shownPosted = useMomentStore((state) => state.shownPosted);
  const used = tabMomentUsed();
  const pageVisible = usePageVisible();

  const renderable = renderableNow(facts);
  const request = { candidates: candidatesOf(renderable), exclude: exclusionsOf(renderable, spent), entry, profileId: facts.profileId };
  const askKey = chosen || used || blocked || renderable.size === 0 ? null : `${request.candidates.join(',')}|${request.exclude.join(',')}|${entry}|${facts.profileId ?? ''}`;
  const settled = useSettled(askKey, MOMENT_TIMING.idleMs);
  const idle = useMoment('idle', request, settled !== null);

  useEffect(() => {
    useMomentStore.getState().setDrawerOpen(facts.drawerOpen);
  }, [facts.drawerOpen]);

  // The idle slot's answer becomes the tab's chosen moment, if this page can still draw it.
  useEffect(() => {
    const moment = idle.moment;
    if (!moment || settled === null || chosen || used || blocked || spent.has(moment.id) || !renderable.has(moment.id)) return;
    useMomentStore.getState().choose({ moment, slot: 'idle' });
  });

  // After a save: ask at Confirm, claim at Done's end, drop what arrives later.
  const latest = useRef({ facts, blocked, entry, spent });
  useEffect(() => {
    latest.current = { facts, blocked, entry, spent };
  });
  useEffect(() => {
    let pending: Pending | null = null;
    let token = 0;
    const stopConfirm = registerSaveConfirmed(() => {
      pending = null;
      const { facts: f, blocked: isBlocked, entry: e, spent: skipped } = latest.current;
      const store = useMomentStore.getState();
      if (isBlocked || tabMomentUsed() || store.chosen) return;
      const drawable = renderableNow(f, { ignoreDrawer: true, afterSave: true });
      if (drawable.size === 0) return;
      const mine: Pending = { token: ++token, moment: null, ready: false };
      pending = mine;
      const asked: MomentSlot = 'after_save';
      void queryClient
        .fetchQuery({ ...momentQuery(asked, { candidates: candidatesOf(drawable), exclude: exclusionsOf(drawable, skipped), entry: e, profileId: f.profileId }), staleTime: 0 })
        .then((answer) => {
          if (pending === mine) {
            mine.moment = answer.moment;
            mine.ready = true;
          }
        })
        .catch(() => undefined);
    });
    const stopDone = registerAfterSave(() => {
      const mine = pending;
      pending = null;
      if (!mine?.ready || !mine.moment) return;
      const store = useMomentStore.getState();
      if (store.chosen || tabMomentUsed() || store.spent.has(mine.moment.id)) return;
      store.choose({ moment: mine.moment, slot: 'after_save' });
    });
    return () => {
      stopConfirm();
      stopDone();
    };
  }, [queryClient]);

  // Shown: fully on screen for 1 s (the tab hidden or the card gone resets the count).
  useEffect(() => {
    if (!chosen || !onScreen || !pageVisible || shownPosted) return;
    const timer = window.setTimeout(() => void recordShown(chosen), MOMENT_TIMING.shownMs);
    return () => window.clearTimeout(timer);
  }, [chosen, onScreen, pageVisible, shownPosted]);

  // Left the screen within that second (and not just under a drawer): suppressed, spends nothing. A moment that never
  // reached the screen and can no longer be drawn is let go so another can be chosen.
  const wasOnScreen = useRef(false);
  const underDrawer = useRef(false);
  useEffect(() => {
    if (!chosen) {
      wasOnScreen.current = false;
      return;
    }
    // Read live: a card that comes back after a drawer closes mounts in this very commit, and its report is not in the hooks' values yet.
    const live = useMomentStore.getState();
    if (onScreen || live.onScreen.has(chosen.moment.id)) {
      wasOnScreen.current = true;
      return;
    }
    if (shownPosted) return;
    // Under a drawer: wait. The commit that sees it close is one before the moment draws again, so that one waits too.
    if (facts.drawerOpen || live.drawerOpen) {
      underDrawer.current = true;
      return;
    }
    if (underDrawer.current) {
      underDrawer.current = false;
      return;
    }
    if (wasOnScreen.current) {
      wasOnScreen.current = false;
      void recordNotSeen(chosen);
    } else if (!renderableNow(facts, { ignoreDrawer: true, afterSave: chosen.slot === 'after_save' }).has(chosen.moment.id)) {
      useMomentStore.getState().clear();
    }
  }, [chosen, onScreen, shownPosted, facts]);

  useEffect(() => () => useMomentStore.getState().reset(), []);
  return null;
}

/** Wraps the shell: runs the arbiter's client when the person has `features.moments`, never in the signed-out local portal. */
export function MomentsProvider({ hasProfile, children }: { hasProfile: boolean; children: ReactNode }) {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  const on = !local && me !== null && me.user.features.includes('moments');
  return (
    <MomentsOnContext.Provider value={on}>
      {on && <Engine hasProfile={hasProfile} />}
      {children}
    </MomentsOnContext.Provider>
  );
}
