import { useCallback } from 'react';
import { useLanguage } from '../../lib/i18n/core';
import { api, ApiError, apiErrorReason, type Project } from '../api/client';
import { invalidateProjects, useProjectLifecycle } from '../data/projectQueries';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from './Toast';

/**
 * Archive, Bring back and Delete (an empty project) with an Undo toast and no confirm dialog (MUT-1457, ux.md §1.5.6).
 * A refusal says why in the toast and changes nothing. Delete's Undo opens the same project again (name, customer, dates).
 */
export function useProjectActions(profileId: string) {
  const { t } = useLanguage();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { archive, unarchive, remove } = useProjectLifecycle(profileId);

  const fail = useCallback(
    (error: unknown) => {
      const reason = error instanceof ApiError ? (apiErrorReason(error) ?? error.code) : '';
      const key = reason === 'PROJECT_HAS_OUTSTANDING' ? 'hasOutstanding' : reason === 'PROJECT_NOT_EMPTY' || reason === 'HAS_ENTRIES' ? 'notEmpty' : 'generic';
      toast(t(`hosted.projects.err.${key}`), { tone: 'error' });
    },
    [t, toast],
  );

  const doArchive = useCallback(
    async (project: Project) => {
      try {
        await archive.mutateAsync(project.id);
        toast(t('hosted.projects.archivedToast', { name: project.name }), {
          tone: 'info',
          motion: 'undo',
          action: { label: t('hosted.projects.undo'), onAction: () => void unarchive.mutateAsync(project.id).catch(fail) },
        });
      } catch (error) {
        fail(error);
      }
    },
    [archive, unarchive, fail, t, toast],
  );

  const doBringBack = useCallback(
    async (project: Project) => {
      try {
        await unarchive.mutateAsync(project.id);
        toast(t('hosted.projects.broughtBack', { name: project.name }), {
          tone: 'info',
          motion: 'undo',
          action: { label: t('hosted.projects.undo'), onAction: () => void archive.mutateAsync(project.id).catch(fail) },
        });
      } catch (error) {
        fail(error);
      }
    },
    [archive, unarchive, fail, t, toast],
  );

  const doDelete = useCallback(
    async (project: Project, onDeleted?: () => void) => {
      try {
        await remove.mutateAsync(project.id);
        onDeleted?.();
        toast(t('hosted.projects.deletedToast', { name: project.name }), {
          tone: 'info',
          motion: 'undo',
          action: {
            label: t('hosted.projects.undo'),
            onAction: () => {
              const body = { name: project.name, ...(project.customerId ? { customerId: project.customerId } : {}), ...(project.startOn ? { startOn: project.startOn } : {}), ...(project.endOn ? { endOn: project.endOn } : {}), ...(project.notes ? { notes: project.notes } : {}) };
              void api
                .createProject(profileId, body, crypto.randomUUID())
                .then(() => invalidateProjects(queryClient, profileId))
                .catch(fail);
            },
          },
        });
      } catch (error) {
        fail(error);
      }
    },
    [remove, fail, t, toast, profileId, queryClient],
  );

  return { archive: doArchive, bringBack: doBringBack, remove: doDelete, busy: archive.isPending || unarchive.isPending || remove.isPending };
}
