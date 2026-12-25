import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api, type CreateProjectRequest, type Project, type ProjectEntriesRequest, type UpdateProjectRequest } from '../api/client';
import { trackPortal } from '../analytics/portalAnalytics';
import { everyPage } from './queries';
import { profileKey, useMeOrNull } from '../session/me';
import { PROJECTS_FEATURE } from '../session/features';
import { useAttemptKey } from './attemptKey';

/**
 * Adding a matter from the matter picker (MUT-318), as useCreateCustomer adds a client (MUT-286). The Idempotency-Key
 * follows the attempt: picking Add for the same matter again after a lost response replays the first create. On
 * success every matter list (each client's, and the drawers' all-clients one) and the summaries refetch.
 */
export function useCreateProject(profileId: string) {
  const queryClient = useQueryClient();
  const attempt = useAttemptKey();
  return useMutation({
    mutationFn: (body: CreateProjectRequest): Promise<Project> => api.createProject(profileId, body, attempt.keyFor(body)),
    onSuccess: () => {
      attempt.succeeded();
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'directory', 'projects') });
      void queryClient.invalidateQueries({ queryKey: profileKey(profileId, 'summary') });
    },
  });
}

/* ---- MUT-1457 (ADR-475): the projects pages. Every read sits under one key root so one invalidation refreshes them all. ---- */

const STALE_MS = 30_000;
const PROJECTS_ROOT = 'projects-v2';
const projectsKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, PROJECTS_ROOT, ...rest);

/** Everything entries and figures show: the projects pages, the directories, the lists and the summaries. */
export function invalidateProjects(queryClient: QueryClient, profileId: string) {
  for (const root of [PROJECTS_ROOT, 'directory', 'summary', 'expenses', 'receivables', 'payments']) {
    void queryClient.invalidateQueries({ queryKey: profileKey(profileId, root) });
  }
}

/** The projects list: every project of the profile (`kind=all`), active and archived. */
export function useProjectList(profileId: string, enabled = true) {
  return useQuery({
    queryKey: projectsKey(profileId, 'list'),
    queryFn: () => everyPage((cursor) => api.projects(profileId, { limit: 200, cursor, kind: 'all' })),
    staleTime: STALE_MS,
    enabled,
  });
}

/** MUT-2612: the Matters page's read, under the projects root so a save refreshes it too. */
export function useMatters(profileId: string, enabled = true) {
  return useQuery({ queryKey: projectsKey(profileId, 'matters'), queryFn: () => api.matters(profileId), staleTime: 0, enabled });
}

export function useProject(profileId: string, projectId: string) {
  return useQuery({ queryKey: projectsKey(profileId, 'one', projectId), queryFn: () => api.project(profileId, projectId), staleTime: STALE_MS });
}

export function useProjectFigures(profileId: string, projectId: string) {
  return useQuery({ queryKey: projectsKey(profileId, 'figures', projectId), queryFn: () => api.projectSummary(profileId, projectId), staleTime: STALE_MS });
}

/** New project / edit. Create is idempotent per attempt (the drawer's attempt key). */
export function useSaveProject(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { body: CreateProjectRequest; key: string } | { projectId: string; version: number; body: UpdateProjectRequest }): Promise<Project> =>
      'projectId' in input ? api.updateProject(profileId, input.projectId, input.body, input.version) : api.createProject(profileId, input.body, input.key),
    onSuccess: (saved, input) => {
      invalidateProjects(queryClient, profileId);
      if (!('projectId' in input)) void trackPortal('project_created', { has_buyer: saved.customerId !== null });
    },
  });
}

/** Archive, Bring back, Delete (an empty project). The caller shows the Undo toast. */
export function useProjectLifecycle(profileId: string) {
  const queryClient = useQueryClient();
  const done = () => invalidateProjects(queryClient, profileId);
  const archive = useMutation({ mutationFn: (id: string) => api.archiveProject(profileId, id, crypto.randomUUID()), onSuccess: done });
  const unarchive = useMutation({ mutationFn: (id: string) => api.unarchiveProject(profileId, id, crypto.randomUUID()), onSuccess: done });
  const remove = useMutation({ mutationFn: (id: string) => api.deleteProject(profileId, id), onSuccess: done });
  return { archive, unarchive, remove };
}

/** Put entries on a project; `moved` tells Undo where they came from. */
export function useAddProjectEntries(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, entries }: { projectId: string; entries: ProjectEntriesRequest; source?: 'bulk' | 'drawer' }) => api.addProjectEntries(profileId, projectId, entries),
    onSuccess: (added, { source }) => {
      invalidateProjects(queryClient, profileId);
      if (source && added.added > 0) void trackPortal('project_entry_added', { source, count: added.added });
    },
  });
}

export function useRemoveProjectEntries(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, entries }: { projectId: string; entries: ProjectEntriesRequest }) => api.removeProjectEntries(profileId, projectId, entries),
    onSuccess: () => invalidateProjects(queryClient, profileId),
  });
}

/**
 * MUT-1457: after a drawer saved an entry with a Project set (the Project field of Income, Expense or Payment), refresh the
 * project's lists and figures and, with `projects_v2` on, send `project_entry_added {source: drawer, count: 1}` (MUT-1456's contract).
 */
export function useDrawerEntrySaved(profileId: string) {
  const queryClient = useQueryClient();
  const on = useMeOrNull()?.user.features.includes(PROJECTS_FEATURE) === true;
  return (projectId: string | null | undefined) => {
    if (!projectId) return;
    void invalidateProjects(queryClient, profileId);
    if (on) void trackPortal('project_entry_added', { source: 'drawer', count: 1 });
  };
}
