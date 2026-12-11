import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import type { ProfileDrawerSearch } from '../data/filters';
import { youPath } from '../shell/youRoutes';
import { useT } from '../../lib/i18n/core';
import { useToast } from '../components/Toast';
import { ConversationDrawer } from '../conversations/ConversationDrawer';
import { ConversationListDrawer } from '../conversations/ConversationListDrawer';
import { conversationsApi } from '../conversations/conversationsApi';
import { placeOf } from '../conversations/useConversationDrawers';
import { conversationKey, useConversationsOn } from '../conversations/useConversations';
import { AskDrawer } from './AskDrawer';
import type { SupportCategory } from './categories';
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
  const conversationsOn = useConversationsOn();
  const t = useT();
  const toast = useToast();
  const gone = (name: string | null) => toast(t('hosted.conv.gone', { name: name ?? '' }));
  const drawers = useSupportDrawers();
  const router = useRouter();
  const navigate = useNavigate();
  const profileId = useLocation({ select: (location) => /^\/p\/([\w-]+)/.exec(location.pathname)?.[1] ?? null });
  const toQuestions = useCallback(() => void navigate({ to: youPath(profileId, 'help'), replace: true }), [navigate, profileId]);

  // MUT-1712: with ACCOUNTANT_THREADS on, `?thread=<id>` may be an accountant conversation; its kind is resolved from the id.
  if (state.thread && conversationsOn) {
    return <ThreadByKind key={state.thread} id={state.thread} supportEnabled={enabled} onClose={drawers.close} onNotFound={toQuestions} onAskAgain={(category) => drawers.openAsk({ door: 'help', category }, true)} />;
  }
  if (state.talk && conversationsOn) {
    return <ConversationDrawer key={`talk|${state.talk}`} source={{ side: 'accountant', profileId: state.talk, place: placeOf(state.talk) as 'inbox' | 'client_books' | 'link' }} onClose={drawers.close} onNotFound={(name) => { gone(name); drawers.close(); }} />;
  }
  if (state.talks && conversationsOn) return <ConversationListDrawer key={`talks|${state.talks}`} profileId={state.talks} onClose={drawers.close} />;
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

/** The id of an accountant conversation opens the conversation drawer; any other id is a support thread (or goes to Your questions). */
function ThreadByKind({ id, supportEnabled, onClose, onNotFound, onAskAgain }: { id: string; supportEnabled: boolean; onClose: () => void; onNotFound: () => void; onAskAgain: (category: SupportCategory) => void }) {
  const query = useQuery({ queryKey: conversationKey(id), queryFn: ({ signal }) => conversationsApi.get(id, signal), retry: false });
  if (query.isPending) return null;
  if (query.data) return <ConversationDrawer source={{ side: 'client', id, place: placeOf(id) as 'list' | 'push' | 'email' | 'link' }} onClose={onClose} onNotFound={onNotFound} />;
  if (!supportEnabled) return null;
  return <ThreadDrawer id={id} onClose={onClose} onNotFound={onNotFound} onAskAgain={onAskAgain} />;
}
