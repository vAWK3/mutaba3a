import type { QueryClient } from '@tanstack/react-query';
import type { Me } from '../api/client';
import { ME_KEY } from '../session/me';
import { OAUTH_GRANTS_KEY } from './oauthQueries';

/**
 * MUT-1158: the server's answer to the Claude switch written into the cached person, so the Settings row and the drawer agree
 * at once; the connected-agents list is dropped (off emptied it, on starts a fresh one).
 */
export function setAgentAccessInMe(queryClient: QueryClient, on: boolean): void {
  queryClient.setQueryData<Me>(ME_KEY, (me) =>
    me ? { ...me, agentAccess: { on }, user: { ...me.user, features: [...me.user.features.filter((f) => f !== 'agent_access'), ...(on ? ['agent_access'] : [])].sort() } } : me,
  );
  void queryClient.invalidateQueries({ queryKey: OAUTH_GRANTS_KEY });
}
