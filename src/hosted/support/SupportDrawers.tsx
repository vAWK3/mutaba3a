import { useCallback } from 'react';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import type { ProfileDrawerSearch } from '../data/filters';
import { youPath } from '../shell/youRoutes';
import { AskDrawer } from './AskDrawer';
import { ThreadDrawer } from './ThreadDrawer';
import { useSupportEnabled } from './useSupport';
import { useSupportDrawers } from './useSupportDrawers';

/**
 * MUT-1384: the support drawers by their URL keys, mounted once by the shell's account drawers (the one hook the plan
 * names). Signed in they need the server's `support` feature; signed out only Ask opens, where a page offers it (the
 * sign-in page), and it posts over the network.
 */
export function SupportDrawers({ state, signedOutAsk = false }: { state: ProfileDrawerSearch; signedOutAsk?: boolean }) {
  const enabled = useSupportEnabled();
  const drawers = useSupportDrawers();
  const router = useRouter();
  const navigate = useNavigate();
  const profileId = useLocation({ select: (location) => /^\/p\/([\w-]+)/.exec(location.pathname)?.[1] ?? null });
  const toQuestions = useCallback(() => void navigate({ to: youPath(profileId, 'help'), replace: true }), [navigate, profileId]);

  if (state.thread && enabled) {
    return <ThreadDrawer key={state.thread} id={state.thread} onClose={drawers.close} onNotFound={toQuestions} onAskAgain={(category) => drawers.openAsk({ door: 'help', category }, true)} />;
  }
  if (state.ask && (enabled || signedOutAsk)) {
    return (
      <AskDrawer
        key={`${state.ask}|${state.askCategory ?? ''}|${state.askSubject ?? ''}`}
        door={state.ask}
        guideId={state.askGuide}
        feature={state.askFeature}
        errorRequestId={state.askError}
        subject={state.askSubject}
        category={state.askCategory ?? (state.ask === 'guide' ? 'how_to' : undefined)}
        signedOut={!enabled}
        onClose={drawers.close}
        onBack={state.ask === 'guide' || state.ask === 'page' ? () => router.history.back() : undefined}
      />
    );
  }
  return null;
}
