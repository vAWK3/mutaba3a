import { useEffect } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { api, ApiError } from '../../api/client';
import { Skeleton } from '../../components/QueryView';
import { useProfile } from '../../session/me';

/**
 * MUT-1457 (ADR-475, AC9): with projects_v2 on, `/expenses/groups` goes to Projects and `/expenses/groups/:groupId` to the
 * project that group became. The map is the server's own 410 answer to the group routes (`details.projects`, group id →
 * project id); a group it doesn't know goes to the list.
 */
export function GroupsGone({ groupId }: { groupId?: string }) {
  const profile = useProfile();
  const navigate = useNavigate();
  useEffect(() => {
    let cancelled = false;
    const go = (to: string) => {
      if (!cancelled) void navigate({ to, replace: true } as never);
    };
    const list = `/p/${profile.id}/projects`;
    if (!groupId) {
      go(list);
      return;
    }
    void api
      .expenseGroup(profile.id, groupId)
      .then(() => go(list))
      .catch((error) => {
        const map = error instanceof ApiError && error.code === 'GONE_USE_PROJECTS' ? (error.details as { projects?: Record<string, string> } | null)?.projects : undefined;
        const project = map?.[groupId];
        go(project ? `${list}/${project}` : list);
      });
    return () => {
      cancelled = true;
    };
  }, [groupId, navigate, profile.id]);
  return <Skeleton rows={2} />;
}
