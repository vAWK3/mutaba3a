import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { PROJECTS_FEATURE } from '../session/features';
import { profileKey, useMe } from '../session/me';
import type { YouRecords } from '../shell/places';

const STALE_MS = 5 * 60_000;

/**
 * MUT-2455: whether You already holds customers or projects, archived ones included: its sidebar and + show them only
 * then. One row of each is asked for. The keys sit under the directories, so adding the first one shows its place.
 */
export function useYouRecords(profileId: string, enabled: boolean): YouRecords {
  const projectsOn = useMe().user.features.includes(PROJECTS_FEATURE);
  const customers = useQuery({ queryKey: profileKey(profileId, 'directory', 'customers', 'any'), queryFn: () => api.customers(profileId, { limit: 1 }), enabled, staleTime: STALE_MS });
  const projects = useQuery({ queryKey: profileKey(profileId, 'directory', 'projects', 'any'), queryFn: () => api.projects(profileId, { limit: 1, kind: 'all' }), enabled: enabled && projectsOn, staleTime: STALE_MS });
  return { customers: (customers.data?.items.length ?? 0) > 0, projects: (projects.data?.items.length ?? 0) > 0 };
}
